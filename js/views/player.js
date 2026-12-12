import { h, clear, icon, fmtTime, artistNames, trackImage, sheet, toast, toastError, loading, trackRow } from '../ui.js';
import * as S from '../api.js';
import { pref, setPref } from '../store.js';
import { Visualizer, THEMES, extractPalette } from '../visuals.js';

const deviceIcon = (type = '') => /smartphone|tablet/i.test(type) ? 'phone' : /computer/i.test(type) ? 'laptop' : 'speaker';

export function render(root) {
  root.className = 'view full';
  let state = null;          // last /me/player response
  let fetchedAt = 0;
  let trackId = null;
  let seeking = null;        // fraction while dragging
  let liked = null;
  let destroyed = false;
  let pollTimer = null;

  const canvas = h('canvas', { class: 'vis' });
  const art = h('img', { class: 'p-art', alt: '' });
  const title = h('div', { class: 'p-title' }, ' ');
  const artist = h('div', { class: 'p-artist' }, ' ');
  const heart = h('button', { class: 'iconbtn heart', title: 'Save to Liked Songs', style: { color: 'white' }, onclick: toggleLike }, icon('heart'));
  const fill = h('div', { class: 'fill' });
  const knob = h('div', { class: 'knob' });
  const bar = h('div', { class: 'bar' }, fill, knob);
  const tNow = h('span', {}, '0:00');
  const tEnd = h('span', {}, '0:00');
  const btnShuffle = h('button', { class: 'small off', title: 'Shuffle', onclick: () => { const want = !state?.shuffle_state; act(() => S.setShuffle(want), (s) => { s.shuffle_state = want; }); } }, icon('shuffle'));
  const btnPrev = h('button', { title: 'Previous', onclick: () => act(S.previous) }, icon('prev'));
  const btnPlay = h('button', { class: 'play', title: 'Play', onclick: togglePlay }, icon('play'));
  const btnNext = h('button', { title: 'Next', onclick: () => act(S.next) }, icon('next'));
  const btnRepeat = h('button', { class: 'small off', title: 'Repeat', onclick: cycleRepeat }, icon('repeat'));
  const devicePill = h('button', { class: 'pill glass', onclick: openDevices }, icon('speaker'), h('span', {}, 'Devices'));
  const idle = h('div', { class: 'p-idle', style: { display: 'none' } },
    h('h2', {}, 'Nothing playing'),
    h('p', { class: 'sub', style: { color: 'rgba(255,255,255,.75)' } }, 'Start a song in Spotify on any device, or pick a device to play on.'),
    h('div', { class: 'row', style: { justifyContent: 'center' } },
      h('button', { class: 'btn primary', onclick: openDevices }, 'Pick a device'),
      h('a', { class: 'btn', href: 'https://open.spotify.com', target: '_blank', rel: 'noopener' }, 'Open Spotify')));
  const main = h('div', { class: 'p-main' },
    art,
    h('div', { class: 'p-info' }, h('div', { class: 'meta' }, title, artist), heart),
    h('div', { class: 'p-seek' }, bar, h('div', { class: 'times' }, tNow, tEnd)),
    h('div', { class: 'p-controls' }, btnShuffle, btnPrev, btnPlay, btnNext, btnRepeat),
    h('div', { class: 'p-bottom' },
      devicePill,
      h('div', { class: 'row', style: { gap: '8px' } },
        h('button', { class: 'pill glass', onclick: openQueue }, icon('queue'), 'Up next'),
        h('button', { class: 'pill glass', onclick: openThemes }, icon('palette'), 'Look'))));
  const el = h('div', { class: 'player' },
    canvas, h('div', { class: 'scrim' }),
    h('div', { class: 'p-top' }, h('div', { style: { fontWeight: 700, fontSize: '13px', letterSpacing: '.08em', textTransform: 'uppercase', color: 'rgba(255,255,255,.7)' } }, 'Now playing'),
      h('a', { class: 'icon-link', href: '#/settings', style: { color: 'white' }, title: 'Settings' }, icon('gear'))),
    idle, main);
  root.append(el);

  const vis = new Visualizer(canvas, { theme: pref('theme', 'aura') });
  applyTheme(vis.theme);

  // ---------- layout helpers ----------
  function updateAnchor() {
    const a = art.getBoundingClientRect();
    const c = canvas.getBoundingClientRect();
    if (!a.width || main.style.display === 'none') { vis.anchor = null; return; }
    vis.anchor = { x: a.left - c.left + a.width / 2, y: a.top - c.top + a.height / 2, r: a.width / 2 };
  }
  const ro = new ResizeObserver(updateAnchor);
  ro.observe(el);
  function applyTheme(t) {
    vis.setTheme(t);
    art.classList.toggle('hide', t === 'vinyl');
    art.style.borderRadius = t === 'pulse' ? '50%' : '';
    requestAnimationFrame(updateAnchor);
  }

  // ---------- polling ----------
  async function poll() {
    clearTimeout(pollTimer);
    try {
      const s = await S.playerState();
      if (destroyed) return;
      state = s && s.item ? s : (s && s.device ? s : null);
      fetchedAt = performance.now();
      draw();
    } catch (e) {
      if (e.status !== 429) console.warn(e);
    }
    if (destroyed) return;
    let delay = document.visibilityState === 'visible' ? 3000 : 15000;
    if (state?.is_playing && state.item) {
      const left = state.item.duration_ms - state.progress_ms;
      if (left < delay) delay = Math.max(400, left + 300);
    }
    pollTimer = setTimeout(poll, delay);
  }
  const onVis = () => document.visibilityState === 'visible' && poll();
  document.addEventListener('visibilitychange', onVis);

  function draw() {
    const item = state?.item;
    idle.style.display = item ? 'none' : '';
    main.style.display = item ? '' : 'none';
    vis.setPlaying(!!state?.is_playing);
    if (!item) { vis.anchor = null; return; }
    if (item.id !== trackId) {
      trackId = item.id;
      const big = trackImage(item, 'large');
      art.src = big;
      title.textContent = item.name;
      artist.textContent = artistNames(item);
      tEnd.textContent = fmtTime(item.duration_ms);
      extractPalette(big).then((p) => vis.setPalette(p));
      vis.setImage(big);
      checkLiked(item);
      requestAnimationFrame(updateAnchor);
    }
    clear(btnPlay, icon(state.is_playing ? 'pause' : 'play'));
    btnPlay.title = state.is_playing ? 'Pause' : 'Play';
    art.classList.toggle('paused', !state.is_playing);
    btnShuffle.className = `small ${state.shuffle_state ? 'on' : 'off'}`;
    btnRepeat.className = `small ${state.repeat_state !== 'off' ? 'on' : 'off'}`;
    clear(btnRepeat, icon(state.repeat_state === 'track' ? 'repeat1' : 'repeat'));
    const d = state.device;
    clear(devicePill, icon(deviceIcon(d?.type)), h('span', {}, d?.name || 'Devices'));
  }

  function progress() {
    if (!state?.item) return 0;
    let p = state.progress_ms;
    if (state.is_playing) p += performance.now() - fetchedAt;
    return Math.min(p, state.item.duration_ms);
  }

  let raf;
  (function tick() {
    if (destroyed) return;
    if (state?.item) {
      const dur = state.item.duration_ms;
      const frac = seeking ?? progress() / dur;
      fill.style.width = `${frac * 100}%`;
      knob.style.left = `${frac * 100}%`;
      tNow.textContent = fmtTime(frac * dur);
    }
    raf = requestAnimationFrame(tick);
  })();

  // ---------- seeking ----------
  const fracAt = (e) => { const r = bar.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); };
  bar.addEventListener('pointerdown', (e) => { if (!state?.item) return; bar.setPointerCapture(e.pointerId); seeking = fracAt(e); });
  bar.addEventListener('pointermove', (e) => { if (seeking !== null) seeking = fracAt(e); });
  bar.addEventListener('pointerup', () => {
    if (seeking === null) return;
    const ms = seeking * state.item.duration_ms;
    seeking = null;
    act(() => S.seek(ms), (s) => { s.progress_ms = ms; });
  });

  // ---------- actions ----------
  async function act(fn, optimistic) {
    if (!state) return openDevices();
    if (optimistic) { optimistic(state); state.progress_ms = progress(); fetchedAt = performance.now(); draw(); }
    try { await fn(); }
    catch (e) { toast(S.playerError(e), 'error'); }
    setTimeout(poll, 450);
  }
  function togglePlay() {
    if (!state) return openDevices();
    const playing = state.is_playing;
    act(() => (playing ? S.pause() : S.play()), (s) => { s.progress_ms = progress(); s.is_playing = !playing; });
  }
  function cycleRepeat() {
    const nextState = { off: 'context', context: 'track', track: 'off' }[state?.repeat_state || 'off'];
    act(() => S.setRepeat(nextState), (s) => { s.repeat_state = nextState; });
  }
  async function checkLiked(item) {
    liked = null;
    heart.classList.remove('on');
    heart.style.display = item.type === 'track' ? '' : 'none';
    try {
      const [is] = await S.libraryContains([item.uri]);
      if (item.id === trackId) { liked = !!is; heart.classList.toggle('on', liked); }
    } catch { /* not critical */ }
  }
  async function toggleLike() {
    const item = state?.item;
    if (!item) return;
    const want = !liked;
    heart.classList.toggle('on', want);
    try {
      await (want ? S.saveToLibrary([item.uri]) : S.removeFromLibrary([item.uri]));
      liked = want;
      toast(want ? 'Added to Liked Songs' : 'Removed from Liked Songs');
    } catch (e) { heart.classList.toggle('on', liked); toastError(e); }
  }

  // ---------- sheets ----------
  async function openDevices() {
    const body = h('div', {}, loading('Looking for devices…'));
    sheet('Play on', body);
    try {
      const list = await S.devices();
      if (!list.length) {
        clear(body, h('p', { class: 'muted' }, 'No devices found. Open the Spotify app on your phone, computer or speaker. It will show up here within a few seconds.'));
        return;
      }
      clear(body, list.map((d) => h('div', { class: `device ${d.is_active ? 'on' : ''}`, onclick: async () => {
        try { await S.transfer(d.id, true); toast(`Playing on ${d.name}`); setTimeout(poll, 700); }
        catch (e) { toast(S.playerError(e), 'error'); }
      } }, icon(deviceIcon(d.type)), h('div', { class: 'meta' }, h('div', { class: 'title' }, d.name), h('div', { class: 'small muted' }, d.type, d.is_active ? ' · playing' : '')))));
    } catch (e) { clear(body, h('p', { class: 'muted' }, e.message)); }
  }

  async function openQueue() {
    const body = h('div', {}, loading());
    sheet('Up next', body);
    try {
      const q = await S.queue();
      const items = (q?.queue || []).slice(0, 25);
      clear(body, items.length
        ? h('div', { class: 'tracks' }, items.map((t, i) => trackRow(t, { num: i + 1, aside: fmtTime(t.duration_ms) })))
        : h('p', { class: 'muted' }, 'The queue is empty.'));
    } catch (e) { clear(body, h('p', { class: 'muted' }, S.playerError(e))); }
  }

  function openThemes() {
    const minis = [];
    const grid = h('div', { class: 'theme-grid' });
    const drawGrid = () => clear(grid, THEMES.map(([key, label]) => {
      const c = h('canvas');
      const opt = h('button', { class: `theme-opt ${vis.theme === key ? 'on' : ''}`, onclick: () => {
        setPref('theme', key); applyTheme(key);
        grid.querySelectorAll('.theme-opt').forEach((o) => o.classList.remove('on'));
        opt.classList.add('on');
      } }, c, h('span', {}, label));
      requestAnimationFrame(() => {
        const m = new Visualizer(c, { mini: true, theme: key });
        m.setPalette(vis.target);
        if (vis.img) m.img = vis.img;
        minis.push(m);
      });
      return opt;
    }));
    drawGrid();
    sheet('Player look', h('div', {}, grid,
      h('p', { class: 'small faint', style: { marginTop: '14px' } }, 'Colours come from the album art. Animations follow play and pause, not the beat, because Spotify no longer gives new apps audio analysis.')),
    () => minis.forEach((m) => m.destroy()));
  }

  poll();

  return {
    destroy() {
      destroyed = true;
      clearTimeout(pollTimer);
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', onVis);
      ro.disconnect();
      vis.destroy();
    },
  };
}
