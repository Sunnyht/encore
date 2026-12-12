import { h, clear, pageHead, trackRow, chips, loading, progressLoading, fmtHours, fmtTime, plural } from '../ui.js';
import { getLiked, getPlaylists, getTop, getRecent, onProgress } from '../store.js';
import { decadeOf } from '../sources.js';

const RANGES = [['short_term', '4 weeks'], ['medium_term', '6 months'], ['long_term', 'All time']];

// ---------- tiny chart helpers (single series, accent hue, hover tooltips) ----------
let tipEl;
function withTip(el, text) {
  const show = (e) => {
    tipEl ||= document.body.appendChild(h('div', { class: 'tip' }));
    tipEl.textContent = text;
    tipEl.style.display = 'block';
    const x = (e.touches?.[0] || e).clientX, y = (e.touches?.[0] || e).clientY;
    tipEl.style.left = `${Math.min(innerWidth - tipEl.offsetWidth - 8, x + 12)}px`;
    tipEl.style.top = `${y - 34}px`;
  };
  el.addEventListener('pointermove', show);
  el.addEventListener('pointerenter', show);
  el.addEventListener('pointerleave', () => { if (tipEl) tipEl.style.display = 'none'; });
  el.setAttribute('aria-label', text);
  return el;
}

function columns(data, { labelEvery = 1, fmt = (v) => v } = {}) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return h('div', {},
    h('div', { class: 'cols', role: 'img' }, data.map((d) => withTip(
      h('div', { class: 'c' }, h('i', { style: { height: `${(d.value / max) * 100}%` } })), `${d.tip || d.label}: ${fmt(d.value)}`))),
    h('div', { class: 'cols-x' }, data.map((d, i) => h('span', {}, i % labelEvery === 0 ? d.label : ''))));
}

function hbars(data, fmt = (v) => v.toLocaleString()) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return h('div', { class: 'bars' }, data.map((d) => withTip(h('div', { class: 'hbar' },
    h('div', { class: 'lbl' }, d.label),
    h('div', { class: 'track-bg' }, h('div', { class: 'val', style: { width: `${(d.value / max) * 100}%` } })),
    h('div', { class: 'num' }, fmt(d.value))), `${d.label}: ${fmt(d.value)}`)));
}

const tile = (k, v, d) => h('div', { class: 'tile' }, h('div', { class: 'k' }, k), h('div', { class: 'v' }, v), d && h('div', { class: 'd' }, d));

export async function render(root) {
  let range = 'short_term';
  const tilesEl = h('div', { class: 'grid tiles', style: { marginBottom: '16px' } }, progressLoading(onProgress, 'Loading liked songs'));
  const topEl = h('div');
  const libEl = h('div', { class: 'grid two' });
  const shiftEl = h('div');

  root.append(...pageHead('Your stats', 'What you play, what you save and how your taste is shifting.'),
    tilesEl,
    h('div', { class: 'row between', style: { marginBottom: '12px' } }, h('h2', { style: { margin: 0 } }, 'Top picks'),
      chips(RANGES, range, (v) => { range = v; drawTop(); })),
    topEl, libEl, shiftEl,
    h('p', { class: 'small faint' }, 'Top artists and songs are worked out by Spotify from your listening. Play counts and minutes listened are not available to personal apps.'));

  // ---------- top artists / songs / genres ----------
  async function drawTop() {
    const mine = ++drawTop.n;
    clear(topEl, loading());
    const [artists, tracks] = await Promise.all([getTop('artists', range), getTop('tracks', range)]);
    if (mine !== drawTop.n) return;
    let showAllA = false, showAllT = false;
    const aGrid = h('div', { class: 'artists' });
    const tList = h('div', { class: 'tracks' });
    const drawA = () => clear(aGrid, artists.slice(0, showAllA ? 50 : 12).map((a, i) => h('a', { class: 'artist-card', href: a.external_urls?.spotify, target: '_blank', rel: 'noopener' },
      a.images?.length ? h('img', { src: (a.images[1] || a.images[0]).url, alt: '', loading: 'lazy' }) : h('div', { class: 'ph' }),
      h('div', { class: 'n' }, a.name), h('div', { class: 'r' }, `#${i + 1}`))));
    const drawT = () => clear(tList, tracks.slice(0, showAllT ? 50 : 10).map((t, i) => trackRow(t, { num: i + 1, aside: fmtTime(t.duration_ms) })));
    drawA(); drawT();

    // Genres, weighted by artist rank (if Spotify still returns them).
    const g = new Map();
    artists.forEach((a, i) => (a.genres || []).forEach((name) => g.set(name, (g.get(name) || 0) + (50 - i))));
    const genres = [...g.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
    const total = genres.reduce((s, [, v]) => s + v, 0);

    clear(topEl,
      h('div', { class: 'card' }, h('div', { class: 'row between' }, h('h3', {}, 'Top artists'),
        artists.length > 12 && h('button', { class: 'btn sm ghost', onclick: (e) => { showAllA = !showAllA; e.target.textContent = showAllA ? 'Show less' : `Show all ${artists.length}`; drawA(); } }, `Show all ${artists.length}`)),
        artists.length ? aGrid : h('div', { class: 'empty' }, 'Not enough listening yet for this time range.')),
      h('div', { class: 'grid two' },
        h('div', { class: 'card' }, h('div', { class: 'row between' }, h('h3', {}, 'Top songs'),
          tracks.length > 10 && h('button', { class: 'btn sm ghost', onclick: (e) => { showAllT = !showAllT; e.target.textContent = showAllT ? 'Show less' : `Show all ${tracks.length}`; drawT(); } }, `Show all ${tracks.length}`)),
          tracks.length ? tList : h('div', { class: 'empty' }, 'Nothing here yet.')),
        genres.length > 0 && h('div', { class: 'card' }, h('h3', {}, 'Top genres'),
          hbars(genres.map(([label, v]) => ({ label, value: Math.round((v / total) * 100) })), (v) => `${v}%`))));
  }
  drawTop.n = 0;
  drawTop().catch((e) => clear(topEl, h('div', { class: 'notice warn' }, e.message)));

  // ---------- library ----------
  const [liked, playlists, recent] = await Promise.all([getLiked(), getPlaylists(), getRecent().catch(() => [])]);
  const tracks = liked.map((e) => e.track).filter(Boolean);
  const totalMs = tracks.reduce((s, t) => s + (t.duration_ms || 0), 0);
  const artistSet = new Set(tracks.flatMap((t) => (t.artists || []).map((a) => a.id)));
  const explicitPct = tracks.length ? Math.round((tracks.filter((t) => t.explicit).length / tracks.length) * 100) : 0;
  const now = new Date();
  const thisYear = liked.filter((e) => new Date(e.added_at).getFullYear() === now.getFullYear()).length;

  clear(tilesEl,
    tile('Liked songs', tracks.length.toLocaleString(), `${thisYear.toLocaleString()} added this year`),
    tile('Hours of liked music', fmtHours(totalMs), 'to play them all back to back'),
    tile('Artists you’ve liked', artistSet.size.toLocaleString()),
    tile('Playlists', playlists.length.toLocaleString(), 'in your library'),
    tile('Average song', fmtTime(tracks.length ? totalMs / tracks.length : 0)),
    tile('Explicit', `${explicitPct}%`, 'of liked songs'));

  // Liked songs added per month, last 24 months.
  const months = [];
  for (let i = 23; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push({ y: d.getFullYear(), m: d.getMonth(), value: 0,
      label: d.getMonth() === 0 ? `’${String(d.getFullYear()).slice(2)}` : d.toLocaleString(undefined, { month: 'narrow' }),
      tip: d.toLocaleString(undefined, { month: 'short', year: 'numeric' }) });
  }
  for (const e of liked) {
    const d = new Date(e.added_at);
    const m = months.find((x) => x.y === d.getFullYear() && x.m === d.getMonth());
    if (m) m.value++;
  }

  const decades = new Map();
  for (const t of tracks) { const d = decadeOf(t); if (d) decades.set(d, (decades.get(d) || 0) + 1); }

  const hours = Array.from({ length: 24 }, (_, i) => ({ label: i % 6 === 0 ? `${(i % 12) || 12}${i < 12 ? 'a' : 'p'}` : '', tip: `${(i % 12) || 12}${i < 12 ? 'am' : 'pm'}`, value: 0 }));
  for (const r of recent) hours[new Date(r.played_at).getHours()].value++;

  clear(libEl,
    h('div', { class: 'card' }, h('h3', {}, 'Songs liked per month'), h('p', { class: 'small muted', style: { marginTop: 0 } }, 'Last 24 months'),
      columns(months, { fmt: (v) => plural(v, 'song') })),
    h('div', { class: 'card' }, h('h3', {}, 'Your liked songs by decade'), h('p', { class: 'small muted', style: { marginTop: 0 } }, 'By release year'),
      hbars([...decades.entries()].sort((a, b) => a[0] - b[0]).map(([d, n]) => ({ label: `${d}s`, value: n })))),
    recent.length > 0 && h('div', { class: 'card' }, h('h3', {}, 'When you listen'), h('p', { class: 'small muted', style: { marginTop: 0 } }, `Your last ${recent.length} plays, by hour of day`),
      columns(hours, { fmt: (v) => plural(v, 'play') })));

  // ---------- taste shift ----------
  const [shortA, longA] = await Promise.all([getTop('artists', 'short_term'), getTop('artists', 'long_term')]);
  const longIds = new Set(longA.map((a) => a.id));
  const shortIds = new Set(shortA.map((a) => a.id));
  const rising = shortA.filter((a) => !longIds.has(a.id)).slice(0, 8);
  const fading = longA.filter((a) => !shortIds.has(a.id)).slice(0, 8);
  if (rising.length || fading.length) {
    clear(shiftEl, h('div', { class: 'card' }, h('h3', {}, 'Taste shift'),
      h('p', { class: 'small muted', style: { marginTop: 0 } }, 'Your top artists right now compared with your all-time top artists.'),
      h('div', { class: 'shift' },
        h('div', {}, h('div', { class: 'small muted', style: { fontWeight: 700, marginBottom: '6px' } }, 'New obsessions'), h('ul', {}, rising.map((a) => h('li', {}, a.name)), !rising.length && h('li', { class: 'faint' }, 'None'))),
        h('div', {}, h('div', { class: 'small muted', style: { fontWeight: 700, marginBottom: '6px' } }, 'Haven’t played lately'), h('ul', {}, fading.map((a) => h('li', {}, a.name)), !fading.length && h('li', { class: 'faint' }, 'None'))))));
  }
}
