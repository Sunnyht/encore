import { h, clear, icon, pageHead, trackRow, iconButton, loading, progressLoading, chips, toast, toastError, busy, sheet, fmtTime, fmtHours, plural, releaseYear, artistNames } from '../ui.js';
import * as S from '../api.js';
import { getPlaylists, getLiked, onProgress, invalidate } from '../store.js';
import { slim, dedupe, likedTracks, topTracks, recentTracks, playlistTrackList, forgottenFavorites, recentLikes, decadeOf, weightedOrder, spreadOut, SORTS } from '../sources.js';

const DRAFT_KEY = 'encore.draft';

function loadDraft() {
  try { return { tracks: [], name: '', desc: '', isPublic: false, ...JSON.parse(localStorage.getItem(DRAFT_KEY)) }; }
  catch { return { tracks: [], name: '', desc: '', isPublic: false }; }
}

export function render(root) {
  const draft = loadDraft();
  const save = () => { try { localStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); } catch {} };

  // ---------- draft helpers ----------
  function add(tracks, label) {
    const before = draft.tracks.length;
    draft.tracks = dedupe([...draft.tracks, ...tracks.filter(Boolean).map(slim)]);
    const n = draft.tracks.length - before;
    toast(n ? `Added ${plural(n, 'song')}${label ? ` from ${label}` : ''}` : 'Those songs are already in your playlist');
    save(); drawDraft();
  }
  function setTracks(tracks, name) {
    draft.tracks = dedupe(tracks.filter(Boolean).map(slim));
    if (name && !draft.name) draft.name = name;
    save(); drawDraft(); drawCreate();
    toast(`Playlist started with ${plural(draft.tracks.length, 'song')}`);
    draftCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // ---------- quick starts ----------
  const recipes = [
    ['On repeat', 'Your top 50 from the last 4 weeks', async () => setTracks(await topTracks('short_term'), 'On Repeat')],
    ['All-time favourites', 'Your top 50 across all time', async () => setTracks(await topTracks('long_term'), 'All-Time Favourites')],
    ['Forgotten favourites', 'Liked 6+ months ago, not played lately', async () => {
      const f = await forgottenFavorites();
      if (!f.length) return toast('No forgotten favourites found, so you’ve been listening to everything!');
      setTracks(spreadOut(weightedOrder(f)).slice(0, 60), 'Forgotten Favourites');
    }],
    ['Fresh likes', 'Everything you liked in the last 30 days', async () => {
      const f = await recentLikes(30);
      if (!f.length) return toast('No songs liked in the last 30 days.');
      setTracks(f, 'Fresh Likes');
    }],
    ['Decade mix', 'Liked songs from one decade', pickDecade],
    ['Artist spotlight', 'All your liked songs by one artist', pickArtist],
    ['Quick mix', '50 random liked songs, artists spread out', async () => setTracks(spreadOut(weightedOrder(await likedTracks())).slice(0, 50), 'Quick Mix')],
  ];
  const recipeCard = h('div', { class: 'card' },
    h('h2', {}, 'Quick starts'),
    h('div', { class: 'modes' }, recipes.map(([name, desc, fn]) => {
      const b = h('button', { class: 'mode', onclick: () => busy(b, 'Building…', fn) }, h('b', {}, name), h('span', {}, desc));
      return b;
    })));

  async function pickDecade() {
    const body = h('div', {}, progressLoading(onProgress, 'Loading liked songs'));
    sheet('Pick a decade', body);
    const liked = await likedTracks();
    const counts = new Map();
    for (const t of liked) { const d = decadeOf(t); if (d) counts.set(d, (counts.get(d) || 0) + 1); }
    clear(body, h('div', { class: 'stack' }, [...counts.entries()].sort((a, b) => b[0] - a[0]).map(([d, n]) =>
      h('button', { class: 'btn', style: { justifyContent: 'space-between' }, onclick: () => {
        document.querySelector('.sheet .iconbtn')?.click();
        setTracks(spreadOut(weightedOrder(liked.filter((t) => decadeOf(t) === d))), `${String(d).slice(2)}s Mix`);
      } }, h('span', {}, `${d}s`), h('span', { class: 'muted' }, plural(n, 'song'))))));
  }
  async function pickArtist() {
    const body = h('div', {}, progressLoading(onProgress, 'Loading liked songs'));
    sheet('Pick an artist', body);
    const liked = await likedTracks();
    const counts = new Map();
    for (const t of liked) for (const a of t.artists || []) {
      const c = counts.get(a.id) || { name: a.name, n: 0 };
      c.n++; counts.set(a.id, c);
    }
    const sorted = [...counts.entries()].filter(([, c]) => c.n >= 2).sort((a, b) => b[1].n - a[1].n);
    const filter = h('input', { type: 'search', placeholder: 'Filter artists' });
    const list = h('div', { class: 'stack', style: { marginTop: '10px' } });
    const drawList = () => clear(list, sorted.filter(([, c]) => c.name.toLowerCase().includes(filter.value.toLowerCase())).slice(0, 60).map(([id, c]) =>
      h('button', { class: 'btn', style: { justifyContent: 'space-between' }, onclick: () => {
        document.querySelector('.sheet .iconbtn')?.click();
        setTracks(liked.filter((t) => t.artists?.some((a) => a.id === id)), `${c.name} Spotlight`);
      } }, h('span', {}, c.name), h('span', { class: 'muted' }, plural(c.n, 'song')))));
    filter.addEventListener('input', drawList);
    clear(body, filter, list);
    drawList();
  }

  // ---------- add songs browser ----------
  let source = 'search';
  const browseBody = h('div', { style: { marginTop: '14px' } });
  const browseCard = h('div', { class: 'card' },
    h('h2', {}, 'Add songs'),
    chips([['search', 'Search'], ['liked', 'Liked songs'], ['top', 'Top songs'], ['recent', 'Recently played'], ['playlists', 'My playlists']], source, (v) => { source = v; drawBrowse(); }),
    browseBody);

  const addBtn = (t) => iconButton('plus', 'Add to playlist', () => add([t]));
  const listOf = (tracks, max = 100) => h('div', { class: 'tracks list-scroll' }, tracks.slice(0, max).map((t) => trackRow(t, { aside: fmtTime(t.duration_ms), tools: [addBtn(t)] })));

  async function drawBrowse() {
    const mine = ++drawBrowse.n;
    const stale = () => mine !== drawBrowse.n;
    if (source === 'search') {
      const q = h('input', { type: 'search', placeholder: 'Search songs, artists, albums…', autofocus: true });
      const results = h('div', { style: { marginTop: '10px' } });
      let timer, offset = 0, lastQ = '';
      const more = h('button', { class: 'btn sm', style: { display: 'none', marginTop: '8px' } }, 'More results');
      const run = async (append) => {
        const term = q.value.trim();
        if (!term) { clear(results); more.style.display = 'none'; return; }
        if (!append) { offset = 0; lastQ = term; clear(results, loading('Searching…')); }
        try {
          const items = await S.searchTracks(lastQ, offset);
          if (!append) clear(results);
          results.append(...items.map((t) => trackRow(t, { aside: fmtTime(t.duration_ms), tools: [addBtn(t)] })));
          offset += items.length;
          more.style.display = items.length === 10 ? '' : 'none';
          if (!results.childElementCount) results.append(h('div', { class: 'empty' }, 'No results'));
        } catch (e) { toastError(e); }
      };
      q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => run(false), 350); });
      more.addEventListener('click', () => run(true));
      clear(browseBody, q, h('div', { class: 'tracks' }, results), more);
      return;
    }
    clear(browseBody, source === 'liked' ? progressLoading(onProgress, 'Loading liked songs') : loading());
    try {
      if (source === 'liked') {
        const all = await likedTracks();
        if (stale()) return;
        const f = h('input', { type: 'search', placeholder: `Filter ${all.length.toLocaleString()} liked songs by title, artist or album` });
        const out = h('div', { style: { marginTop: '10px' } });
        const addAll = h('button', { class: 'btn sm' });
        let shown = all;
        const redraw = () => {
          const term = f.value.trim().toLowerCase();
          shown = term ? all.filter((t) => `${t.name} ${artistNames(t)} ${t.album?.name}`.toLowerCase().includes(term)) : all;
          addAll.textContent = `Add all ${shown.length.toLocaleString()}`;
          clear(out, listOf(shown), shown.length > 100 && h('p', { class: 'small faint' }, `Showing 100 of ${shown.length.toLocaleString()}. Filter to narrow down.`));
        };
        addAll.addEventListener('click', () => add(shown, 'liked songs'));
        f.addEventListener('input', redraw);
        clear(browseBody, h('div', { class: 'row' }, h('div', { style: { flex: 1 } }, f), addAll), out);
        redraw();
      } else if (source === 'top') {
        let range = 'short_term';
        const out = h('div', { style: { marginTop: '10px' } });
        const draw = async () => {
          clear(out, loading());
          const tracks = await topTracks(range);
          clear(out, h('button', { class: 'btn sm', onclick: () => add(tracks, 'top songs') }, `Add all ${tracks.length}`), listOf(tracks));
        };
        clear(browseBody, chips([['short_term', '4 weeks'], ['medium_term', '6 months'], ['long_term', 'All time']], range, (v) => { range = v; draw(); }), out);
        await draw();
      } else if (source === 'recent') {
        const tracks = await recentTracks();
        if (stale()) return;
        clear(browseBody, h('button', { class: 'btn sm', onclick: () => add(tracks, 'recently played') }, `Add all ${tracks.length}`), listOf(tracks));
      } else if (source === 'playlists') {
        const pls = (await getPlaylists()).filter(Boolean);
        if (stale()) return;
        const sel = h('select', {}, h('option', { value: '' }, 'Choose a playlist…'), pls.map((p) => h('option', { value: p.id }, `${p.name} (${S.playlistSize(p)})`)));
        const out = h('div', { style: { marginTop: '10px' } });
        sel.addEventListener('change', async () => {
          if (!sel.value) return clear(out);
          clear(out, progressLoading(onProgress, 'Loading playlist'));
          try {
            const tracks = await playlistTrackList(sel.value);
            const name = pls.find((p) => p.id === sel.value)?.name;
            clear(out, h('button', { class: 'btn sm', onclick: () => add(tracks, name) }, `Add all ${tracks.length}`), listOf(tracks));
          } catch (e) {
            clear(out, h('div', { class: 'notice warn' }, e.status === 403 || e.status === 404
              ? 'Spotify only lets personal apps read songs in playlists you own or collaborate on.' : e.message));
          }
        });
        clear(browseBody, sel, out);
      }
    } catch (e) { if (!stale()) clear(browseBody, h('div', { class: 'notice warn' }, e.message)); }
  }
  drawBrowse.n = 0;

  // ---------- draft ----------
  const draftCard = h('div', { class: 'card' });
  function move(i, d) {
    const j = i + d;
    if (j < 0 || j >= draft.tracks.length) return;
    [draft.tracks[i], draft.tracks[j]] = [draft.tracks[j], draft.tracks[i]];
    save(); drawDraft();
  }
  function tidy(fn, msg) {
    const before = draft.tracks.length;
    draft.tracks = fn(draft.tracks);
    save(); drawDraft();
    const removed = before - draft.tracks.length;
    toast(msg || (removed ? `Removed ${plural(removed, 'song')}` : 'Done'));
  }
  function drawDraft() {
    const ts = draft.tracks;
    const total = ts.reduce((s, t) => s + (t.duration_ms || 0), 0);
    const years = ts.map(releaseYear).filter(Boolean);
    const yFrom = h('input', { type: 'number', placeholder: years.length ? Math.min(...years) : 'From', style: { width: '90px' } });
    const yTo = h('input', { type: 'number', placeholder: years.length ? Math.max(...years) : 'To', style: { width: '90px' } });
    const maxPer = h('input', { type: 'number', min: 1, placeholder: '2', style: { width: '70px' } });
    const maxLen = h('input', { type: 'number', min: 1, placeholder: '6', style: { width: '70px' } });
    const sortSel = h('select', { style: { width: 'auto' } }, h('option', { value: '' }, 'Sort by…'), Object.entries(SORTS).map(([k, [label]]) => h('option', { value: k }, label)));
    sortSel.addEventListener('change', () => { if (sortSel.value) tidy((t) => [...t].sort(SORTS[sortSel.value][1]), `Sorted: ${SORTS[sortSel.value][0]}`); });

    clear(draftCard,
      h('div', { class: 'row between' },
        h('div', {}, h('h2', { style: { margin: 0 } }, 'Your playlist'),
          h('div', { class: 'small muted' }, ts.length ? `${plural(ts.length, 'song')} · ${fmtHours(total)} hr` : 'Empty. Add songs above or use a quick start.')),
        ts.length > 0 && h('button', { class: 'btn sm ghost', onclick: () => { draft.tracks = []; save(); drawDraft(); } }, 'Clear')),
      ts.length > 0 && h('details', { style: { margin: '12px 0' } },
        h('summary', {}, 'Tidy up tools'),
        h('div', { class: 'stack', style: { marginTop: '10px' } },
          h('div', { class: 'row' }, sortSel,
            h('button', { class: 'btn sm', onclick: () => tidy((t) => spreadOut(weightedOrder(t)), 'Shuffled with artists spread out') }, icon('shuffle'), 'Smart shuffle'),
            h('button', { class: 'btn sm', onclick: () => tidy((t) => [...t].reverse(), 'Reversed') }, 'Reverse')),
          h('div', { class: 'row' }, h('span', { class: 'small muted' }, 'Years'), yFrom, h('span', { class: 'faint' }, 'to'), yTo,
            h('button', { class: 'btn sm', onclick: () => {
              const a = Number(yFrom.value) || -Infinity, b = Number(yTo.value) || Infinity;
              tidy((t) => t.filter((x) => { const y = releaseYear(x); return !y || (y >= a && y <= b); }));
            } }, 'Keep only these years')),
          h('div', { class: 'row' }, h('span', { class: 'small muted' }, 'Max songs per artist'), maxPer,
            h('button', { class: 'btn sm', onclick: () => {
              const n = Number(maxPer.value) || 2; const c = new Map();
              tidy((t) => t.filter((x) => { const k = x.artists?.[0]?.name; c.set(k, (c.get(k) || 0) + 1); return c.get(k) <= n; }));
            } }, 'Apply')),
          h('div', { class: 'row' }, h('span', { class: 'small muted' }, 'Remove songs longer than'), maxLen, h('span', { class: 'small muted' }, 'min'),
            h('button', { class: 'btn sm', onclick: () => { const m = (Number(maxLen.value) || 6) * 60000; tidy((t) => t.filter((x) => x.duration_ms <= m)); } }, 'Apply')),
          h('div', { class: 'row' },
            h('button', { class: 'btn sm', onclick: () => tidy((t) => t.filter((x) => !x.explicit)) }, 'Remove explicit songs')))),
      h('div', { class: 'tracks list-scroll', style: { maxHeight: '520px' } }, ts.map((t, i) => trackRow(t, {
        num: i + 1,
        aside: fmtTime(t.duration_ms),
        tools: [
          iconButton('up', 'Move up', () => move(i, -1)),
          iconButton('down', 'Move down', () => move(i, 1)),
          iconButton('x', 'Remove', () => { draft.tracks.splice(i, 1); save(); drawDraft(); }),
        ],
      }))));
    drawCreate();
  }

  // ---------- create ----------
  const createCard = h('div', { class: 'card' });
  function drawCreate() {
    const name = h('input', { type: 'text', placeholder: 'Playlist name', value: draft.name, oninput: (e) => { draft.name = e.target.value; save(); } });
    const desc = h('textarea', { rows: 2, placeholder: 'Description (optional)', value: draft.desc, oninput: (e) => { draft.desc = e.target.value; save(); } });
    const pub = h('input', { type: 'checkbox', checked: draft.isPublic, onchange: (e) => { draft.isPublic = e.target.checked; save(); } });
    const result = h('div');
    const btn = h('button', { class: 'btn primary', disabled: !draft.tracks.length, onclick: () => busy(btn, 'Creating…', async () => {
      const nm = draft.name.trim() || `Encore mix ${new Date().toLocaleDateString()}`;
      const pl = await S.createPlaylist(nm, draft.desc.trim(), draft.isPublic);
      await S.addToPlaylist(pl.id, draft.tracks.map((t) => t.uri));
      invalidate('playlists');
      const url = pl.external_urls?.spotify;
      clear(result, h('div', { class: 'notice', style: { marginTop: '12px' } },
        `“${nm}” is in your Spotify library with ${plural(draft.tracks.length, 'song')}. `,
        url && h('a', { href: url, target: '_blank', rel: 'noopener' }, 'Open in Spotify')));
      toast('Playlist created');
      draft.tracks = []; draft.name = ''; draft.desc = '';
      save(); drawDraft();
      createCard.append(result);
    }) }, icon('plus'), 'Create playlist');
    clear(createCard, h('h2', {}, 'Save to Spotify'),
      h('div', { class: 'stack' }, name, desc,
        h('label', { class: 'check' }, pub, 'Show on my profile (public)'),
        h('div', {}, btn)), result);
  }

  root.append(...pageHead('Playlist maker', 'Build a playlist from your liked songs, top tracks, playlists or search, tidy it up, then save it to Spotify.'),
    recipeCard, browseCard, draftCard, createCard);
  drawBrowse();
  drawDraft();
}
