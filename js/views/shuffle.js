import { h, clear, icon, pageHead, trackRow, fmtTime, loading, progressLoading, toast, busy, plural, sheet } from '../ui.js';
import * as S from '../api.js';
import { getPlaylists, getTop, getRecent, getLiked, onProgress, invalidate, pref, setPref } from '../store.js';
import { dedupe, likedTracks, playlistTrackList, topTracks, weightedOrder, spreadOut } from '../sources.js';

const MODES = {
  spread: ['Spread out', 'Random, but the same artist never plays twice in a row or close together.'],
  rediscover: ['Rediscover', 'Favours songs you saved long ago and haven’t played lately.'],
  favorites: ['Favourites-heavy', 'Leans toward your current top songs, with the rest mixed in.'],
  fresh: ['Fresh first', 'Leans toward songs you liked most recently.'],
};
const DAY = 86_400_000;

export async function render(root) {
  const opts = { source: 'liked', mode: 'spread', gap: 4, skipRecent: true, length: 100, ...pref('shuffle', {}) };
  const persist = () => setPref('shuffle', opts);
  let result = [];

  const sourceSel = h('select', {}, h('option', { value: 'liked' }, 'Liked songs'), h('option', { value: 'top' }, 'My top songs (all ranges)'));
  getPlaylists().then((pls) => {
    sourceSel.append(h('optgroup', { label: 'My playlists' }, pls.filter(Boolean).map((p) => h('option', { value: 'pl:' + p.id }, `${p.name} (${S.playlistSize(p)})`))));
    sourceSel.value = opts.source;
  }).catch(() => {});
  sourceSel.value = opts.source;
  sourceSel.addEventListener('change', () => { opts.source = sourceSel.value; persist(); });

  const modesEl = h('div', { class: 'modes' });
  const drawModes = () => clear(modesEl, Object.entries(MODES).map(([k, [name, desc]]) =>
    h('button', { class: `mode ${opts.mode === k ? 'on' : ''}`, onclick: () => { opts.mode = k; persist(); drawModes(); } }, h('b', {}, name), h('span', {}, desc))));
  drawModes();

  const gapLabel = h('span', {}, '');
  const gap = h('input', { type: 'range', min: 1, max: 10, value: opts.gap, oninput: () => { opts.gap = Number(gap.value); gapLabel.textContent = `${opts.gap} songs`; persist(); } });
  gapLabel.textContent = `${opts.gap} songs`;
  const lenSel = h('select', { style: { width: 'auto' }, onchange: (e) => { opts.length = Number(e.target.value); persist(); } },
    [25, 50, 100, 200].map((n) => h('option', { value: n }, `${n} songs`)));
  lenSel.value = String(opts.length);
  const skip = h('input', { type: 'checkbox', checked: opts.skipRecent, onchange: (e) => { opts.skipRecent = e.target.checked; persist(); } });

  const outEl = h('div');
  const goBtn = h('button', { class: 'btn primary', onclick: () => busy(goBtn, 'Shuffling…', build) }, icon('shuffle'), 'Shuffle');

  root.append(...pageHead('Smart shuffle', 'A better shuffle than the built-in one: you pick the rules, Encore orders the songs and plays them on your device.'),
    h('div', { class: 'card' },
      h('div', { class: 'stack' },
        h('label', { class: 'field' }, 'Shuffle from', sourceSel),
        h('div', { class: 'field' }, h('span', { class: 'small muted', style: { fontWeight: 600 } }, 'Style'), modesEl),
        h('label', { class: 'field' }, h('div', { class: 'row between' }, 'Keep the same artist apart by at least', gapLabel), gap),
        h('div', { class: 'row between' },
          h('label', { class: 'check' }, skip, 'Skip songs I played recently'),
          h('label', { class: 'row small muted' }, 'Length', lenSel)),
        h('div', {}, goBtn))),
    outEl);

  async function build() {
    clear(outEl, progressLoading(onProgress, 'Loading songs'));
    let pool, addedAt = new Map();
    if (opts.source === 'liked') {
      const liked = await getLiked();
      pool = liked.map((e) => e.track);
      liked.forEach((e) => e.track && addedAt.set(e.track.id, new Date(e.added_at).getTime()));
    } else if (opts.source === 'top') {
      pool = dedupe([...(await topTracks('short_term')), ...(await topTracks('medium_term')), ...(await topTracks('long_term'))]);
    } else {
      pool = await playlistTrackList(opts.source.slice(3));
    }
    pool = dedupe(pool.filter(Boolean));
    if (!pool.length) { clear(outEl, h('div', { class: 'empty' }, 'No songs found in that source.')); return; }

    const [recent, top] = await Promise.all([
      getRecent().catch(() => []),
      Promise.all(['short_term', 'medium_term'].map((r) => getTop('tracks', r).catch(() => []))).then((x) => x.flat()),
    ]);
    const recentIds = new Set(recent.map((r) => r.track?.id));
    const topRank = new Map();
    top.forEach((t, i) => topRank.set(t.id, Math.max(topRank.get(t.id) || 0, 50 - (i % 50))));

    if (opts.skipRecent && pool.length - recentIds.size > 20) pool = pool.filter((t) => !recentIds.has(t.id));

    const now = Date.now();
    const weight = {
      spread: () => 1,
      rediscover: (t) => {
        const ageDays = addedAt.has(t.id) ? (now - addedAt.get(t.id)) / DAY : 365;
        return (topRank.has(t.id) ? 0.25 : 1) * (0.5 + Math.min(ageDays, 1500) / 300);
      },
      favorites: (t) => 1 + (topRank.get(t.id) || 0) / 6,
      fresh: (t) => {
        const ageDays = addedAt.has(t.id) ? (now - addedAt.get(t.id)) / DAY : 365;
        return 1 + 12 / (1 + ageDays / 14);
      },
    }[opts.mode];

    result = spreadOut(weightedOrder(pool, weight), opts.gap).slice(0, opts.length);
    drawResult(pool.length);
  }

  function drawResult(poolSize) {
    const playBtn = h('button', { class: 'btn primary', onclick: () => busy(playBtn, 'Starting…', () => playNow()) }, icon('play'), 'Play now');
    const queueBtn = h('button', { class: 'btn', onclick: () => busy(queueBtn, 'Queuing…', queueNext) }, icon('queue'), 'Add 20 to queue');
    const saveBtn = h('button', { class: 'btn', onclick: () => busy(saveBtn, 'Saving…', saveAsPlaylist) }, icon('plus'), 'Save as playlist');
    clear(outEl, h('div', { class: 'card' },
      h('div', { class: 'row between' },
        h('div', {}, h('h2', { style: { margin: 0 } }, 'Your shuffle'), h('div', { class: 'small muted' }, `${plural(result.length, 'song')} picked from ${poolSize.toLocaleString()}`)),
        h('button', { class: 'btn sm ghost', onclick: () => busy(goBtn, 'Shuffling…', build) }, 'Reshuffle')),
      h('div', { class: 'row', style: { margin: '14px 0' } }, playBtn, queueBtn, saveBtn),
      h('div', { class: 'tracks list-scroll' }, result.map((t, i) => trackRow(t, { num: i + 1, aside: fmtTime(t.duration_ms) })))));
  }

  async function playNow(deviceId) {
    try {
      // Turn off Spotify's own shuffle so our order is kept.
      await S.setShuffle(false, deviceId).catch(() => {});
      await S.play({ uris: result.map((t) => t.uri) }, deviceId);
      toast('Playing your smart shuffle');
    } catch (e) {
      if (e.status === 404 || e.reason === 'NO_ACTIVE_DEVICE') return chooseDevice();
      throw new Error(S.playerError(e));
    }
  }
  async function chooseDevice() {
    const list = await S.devices();
    if (!list.length) { toast('Open Spotify on your phone or computer first, then try again.', 'error'); return; }
    const close = sheet('Play on which device?', h('div', {}, list.map((d) =>
      h('div', { class: 'device', onclick: async () => { close(); await playNow(d.id).catch((e) => toast(e.message, 'error')); } },
        icon(/smartphone/i.test(d.type) ? 'phone' : /computer/i.test(d.type) ? 'laptop' : 'speaker'), h('div', {}, d.name)))));
  }
  async function queueNext() {
    const batch = result.slice(0, 20);
    try {
      for (const t of batch) await S.addToQueue(t.uri);
      toast(`Added ${plural(batch.length, 'song')} to your queue`);
    } catch (e) { throw new Error(S.playerError(e)); }
  }
  async function saveAsPlaylist() {
    const name = `Smart shuffle · ${new Date().toLocaleDateString()}`;
    const pl = await S.createPlaylist(name, `Made with Encore (${MODES[opts.mode][0]})`, false);
    await S.addToPlaylist(pl.id, result.map((t) => t.uri));
    invalidate('playlists');
    toast(`Saved “${name}”`);
  }
}
