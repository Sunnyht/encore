import { h, clear, icon, pageHead, trackRow, progressLoading, loading, confirmDialog, toast, toastError, busy, plural, songKey, fmtTime } from '../ui.js';
import * as S from '../api.js';
import { getLiked, getOwnedPlaylists, getPlaylistTracks, onProgress, invalidate, backups, addBackup, dropBackup } from '../store.js';
import { SORTS, dedupe } from '../sources.js';

const ago = (ts) => {
  const d = Math.floor((Date.now() - new Date(ts)) / 86_400_000);
  return d < 1 ? 'today' : d < 60 ? `${d}d ago` : d < 730 ? `${Math.round(d / 30)}mo ago` : `${Math.round(d / 365)}y ago`;
};

/** Rewrites a playlist after saving a backup. Refuses playlists with local files. */
async function rewritePlaylist(pl, entries, newUris, label) {
  if (entries.some((e) => e.track.uri.startsWith('spotify:local'))) {
    throw new Error(`“${pl.name}” has local files, which Spotify won’t let apps re-add. Skipped to keep them safe.`);
  }
  addBackup({ kind: 'playlist', id: pl.id, name: pl.name, uris: entries.map((e) => e.track.uri), label });
  await S.replacePlaylist(pl.id, newUris);
  invalidate(`pl:${pl.id}`);
  invalidate('playlists');
}

export async function render(root) {
  const likedCard = h('div', { class: 'card' });
  const scanCard = h('div', { class: 'card' });
  const sortCard = h('div', { class: 'card' });
  const mergeCard = h('div', { class: 'card' });
  const undoCard = h('div', { class: 'card flat' });

  root.append(...pageHead('Library cleanup', 'Find duplicates, empty playlists and loose ends. Every change saves a backup you can undo from the bottom of this page.'),
    likedCard, scanCard, sortCard, mergeCard, undoCard);

  // ---------- 1. duplicate liked songs ----------
  async function drawLiked() {
    clear(likedCard, h('h2', {}, 'Duplicate liked songs'), progressLoading(onProgress, 'Loading liked songs'));
    const liked = await getLiked();
    const groups = new Map();
    for (const e of liked) {
      if (!e.track) continue;
      const k = songKey(e.track);
      groups.set(k, [...(groups.get(k) || []), e]);
    }
    const dupes = [...groups.values()].filter((g) => g.length > 1);
    if (!dupes.length) {
      clear(likedCard, h('h2', {}, 'Duplicate liked songs'), h('p', { class: 'muted' }, `No duplicates in your ${liked.length.toLocaleString()} liked songs. Nice.`));
      return;
    }
    const selected = new Set();
    const removeBtn = h('button', { class: 'btn danger' });
    const updateBtn = () => { removeBtn.textContent = `Remove ${plural(selected.size, 'selected song')}`; removeBtn.disabled = !selected.size; };
    const list = h('div', { class: 'list-scroll' }, dupes.map((g) => {
      // keep the one you liked first, tick the rest
      const sorted = [...g].sort((a, b) => new Date(a.added_at) - new Date(b.added_at));
      return h('div', { class: 'dupe-group' }, sorted.map((e, i) => {
        if (i > 0) selected.add(e.track.uri);
        const cb = h('input', { type: 'checkbox', checked: i > 0, onchange: () => { cb.checked ? selected.add(e.track.uri) : selected.delete(e.track.uri); updateBtn(); } });
        return trackRow(e.track, { aside: `${e.track.album?.name ? e.track.album.name.slice(0, 24) + ' · ' : ''}liked ${ago(e.added_at)}`, tools: [cb] });
      }));
    }));
    removeBtn.addEventListener('click', async () => {
      const uris = [...selected];
      const ok = await confirmDialog(`Remove ${plural(uris.length, 'song')} from Liked Songs?`,
        'These are extra copies (different releases of the same song). You can undo this below, but restored songs will show as liked today.', 'Remove', true);
      if (!ok) return;
      await busy(removeBtn, 'Removing…', async () => {
        addBackup({ kind: 'liked', uris, label: `Removed ${plural(uris.length, 'duplicate')} from Liked Songs` });
        await S.removeFromLibrary(uris);
        invalidate('liked');
        toast(`Removed ${plural(uris.length, 'song')}`);
        drawLiked(); drawUndo();
      });
    });
    updateBtn();
    clear(likedCard, h('h2', {}, 'Duplicate liked songs'),
      h('p', { class: 'sub' }, `${plural(dupes.length, 'song')} saved more than once (e.g. single and album versions). Ticked ones will be removed. By default the one you liked first is kept.`),
      list, h('div', { style: { marginTop: '12px' } }, removeBtn));
  }

  // ---------- 2. scan playlists ----------
  function drawScanIntro() {
    const btn = h('button', { class: 'btn primary', onclick: () => scan().catch(toastError) }, 'Scan my playlists');
    clear(scanCard, h('h2', {}, 'Playlist check-up'),
      h('p', { class: 'sub' }, 'Looks through every playlist you own for repeated songs and empty playlists, and finds liked songs that aren’t in any playlist.'), btn);
  }
  async function scan() {
    const status = h('span', {}, 'Starting…');
    const bar = h('i');
    clear(scanCard, h('h2', {}, 'Playlist check-up'), h('div', { class: 'loading' }, h('div', { class: 'spinner' }), status), h('div', { class: 'progress' }, bar));
    const owned = await getOwnedPlaylists();
    const results = [];
    for (let i = 0; i < owned.length; i++) {
      const p = owned[i];
      status.textContent = `Checking ${i + 1} of ${owned.length}: ${p.name}`;
      bar.style.width = `${((i + 1) / owned.length) * 100}%`;
      if (!S.playlistSize(p)) { results.push({ p, entries: [] }); continue; }
      try { results.push({ p, entries: await getPlaylistTracks(p.id) }); }
      catch (e) { results.push({ p, entries: [], error: e.message }); }
    }
    status.textContent = 'Checking liked songs…';
    const liked = await getLiked();

    const withDupes = results.map((r) => {
      const seen = new Set();
      const repeats = [];
      const keep = [];
      for (const e of r.entries) {
        const k = songKey(e.track);
        if (seen.has(e.track.uri) || seen.has(k)) repeats.push(e);
        else { keep.push(e); seen.add(e.track.uri); seen.add(k); }
      }
      return { ...r, repeats, keep };
    }).filter((r) => r.repeats.length);
    const empty = results.filter((r) => !r.error && !S.playlistSize(r.p) && !r.entries.length);
    const inPlaylists = new Set(results.flatMap((r) => r.entries.map((e) => e.track.id)));
    const loose = liked.filter((e) => e.track && !inPlaylists.has(e.track.id)).map((e) => e.track);

    // Repeats
    const dupeSection = h('div', {}, h('h3', {}, 'Repeated songs'),
      withDupes.length ? withDupes.map((r) => {
        const fix = h('button', { class: 'btn sm', onclick: async () => {
          const ok = await confirmDialog(`Clean up “${r.p.name}”?`, `Removes ${plural(r.repeats.length, 'repeated song')} and keeps the first copy of each. The playlist’s “date added” info will reset. You can undo this below.`, 'Clean up');
          if (!ok) return;
          await busy(fix, 'Fixing…', async () => {
            await rewritePlaylist(r.p, r.entries, r.keep.map((e) => e.track.uri), `Removed repeats from “${r.p.name}”`);
            fix.replaceWith(h('span', { class: 'small', style: { color: 'var(--good)' } }, 'Cleaned ✓'));
            drawUndo();
          });
        } }, 'Remove repeats');
        return h('details', { class: 'dupe-group' },
          h('summary', {}, h('span', { class: 'row between', style: { display: 'inline-flex', width: 'calc(100% - 20px)' } }, `${r.p.name}: ${plural(r.repeats.length, 'repeat')}`, fix)),
          h('div', { class: 'tracks' }, r.repeats.map((e) => trackRow(e.track, { aside: fmtTime(e.track.duration_ms) }))));
      }) : h('p', { class: 'muted small' }, 'No repeated songs in your playlists.'));

    // Empty playlists
    const emptySection = h('div', {}, h('h3', {}, 'Empty playlists'),
      empty.length ? h('div', {}, empty.map((r) => {
        const rm = h('button', { class: 'btn sm danger', onclick: async () => {
          if (!await confirmDialog(`Remove “${r.p.name}”?`, 'It’s empty. This removes it from your library (you can undo below).', 'Remove', true)) return;
          await busy(rm, '…', async () => {
            addBackup({ kind: 'follow', uris: [r.p.uri], label: `Removed empty playlist “${r.p.name}”` });
            await S.removeFromLibrary([r.p.uri]);
            invalidate('playlists');
            rm.closest('.row').remove();
            drawUndo();
          });
        } }, 'Remove');
        return h('div', { class: 'row between', style: { padding: '6px 0' } }, h('span', {}, r.p.name), rm);
      })) : h('p', { class: 'muted small' }, 'No empty playlists.'));

    // Liked songs not in any playlist
    const looseBtn = h('button', { class: 'btn sm', onclick: () => busy(looseBtn, 'Creating…', async () => {
      const pl = await S.createPlaylist('Unsorted likes', 'Liked songs that aren’t in any of my playlists. Made with Encore.', false);
      await S.addToPlaylist(pl.id, loose.map((t) => t.uri));
      invalidate('playlists');
      toast(`Created “Unsorted likes” with ${plural(loose.length, 'song')}`);
    }) }, icon('plus'), `Make an “Unsorted likes” playlist`);
    const looseSection = h('div', {}, h('h3', {}, 'Liked songs not in any playlist'),
      loose.length ? [h('p', { class: 'muted small' }, `${plural(loose.length, 'liked song')} aren’t in any playlist you own.`), looseBtn]
        : h('p', { class: 'muted small' }, 'Every liked song is in at least one of your playlists.'));

    const errors = results.filter((r) => r.error);
    clear(scanCard, h('div', { class: 'row between' }, h('h2', { style: { margin: 0 } }, 'Playlist check-up'),
      h('button', { class: 'btn sm ghost', onclick: () => { invalidate('pl:'); scan().catch(toastError); } }, 'Scan again')),
      h('p', { class: 'small muted' }, `Checked ${plural(results.length, 'playlist')} you own.`),
      dupeSection, h('hr'), emptySection, h('hr'), looseSection,
      errors.length > 0 && h('p', { class: 'small faint', style: { marginTop: '14px' } }, `Couldn’t read: ${errors.map((r) => r.p.name).join(', ')}`));
  }

  // ---------- 3. sort a playlist ----------
  async function drawSort() {
    clear(sortCard, h('h2', {}, 'Sort a playlist'), loading());
    const owned = await getOwnedPlaylists();
    const plSel = h('select', {}, h('option', { value: '' }, 'Choose a playlist…'), owned.filter((p) => S.playlistSize(p) > 1).map((p) => h('option', { value: p.id }, `${p.name} (${S.playlistSize(p)})`)));
    const keySel = h('select', {}, Object.entries(SORTS).map(([k, [label]]) => h('option', { value: k }, label)));
    const btn = h('button', { class: 'btn', onclick: async () => {
      const p = owned.find((x) => x.id === plSel.value);
      if (!p) return toast('Choose a playlist first', 'error');
      const [label, cmp] = SORTS[keySel.value];
      if (!await confirmDialog(`Sort “${p.name}”?`, `Reorders it: ${label}. The playlist’s “date added” info will reset. You can undo this below.`, 'Sort')) return;
      await busy(btn, 'Sorting…', async () => {
        const entries = await getPlaylistTracks(p.id);
        const sorted = [...entries].sort((a, b) => cmp(a.track, b.track));
        await rewritePlaylist(p, entries, sorted.map((e) => e.track.uri), `Sorted “${p.name}” (${label})`);
        toast(`Sorted “${p.name}”`);
        drawUndo();
      });
    } }, 'Sort it');
    clear(sortCard, h('h2', {}, 'Sort a playlist'), h('div', { class: 'grid two' }, plSel, keySel), h('div', { style: { marginTop: '12px' } }, btn));
  }

  // ---------- 4. merge playlists ----------
  async function drawMerge() {
    clear(mergeCard, h('h2', {}, 'Merge playlists'), loading());
    const owned = await getOwnedPlaylists();
    const picked = new Set();
    const name = h('input', { type: 'text', placeholder: 'Name for the merged playlist' });
    const btn = h('button', { class: 'btn', onclick: () => busy(btn, 'Merging…', async () => {
      if (picked.size < 2) return toast('Pick at least two playlists', 'error');
      const lists = await Promise.all([...picked].map((id) => getPlaylistTracks(id)));
      const uris = dedupe(lists.flat().map((e) => e.track)).map((t) => t.uri);
      const nm = name.value.trim() || 'Merged playlist';
      const pl = await S.createPlaylist(nm, 'Merged with Encore', false);
      await S.addToPlaylist(pl.id, uris);
      invalidate('playlists');
      toast(`Created “${nm}” with ${plural(uris.length, 'song')} (repeats removed)`);
    }) }, 'Merge into new playlist');
    clear(mergeCard, h('h2', {}, 'Merge playlists'),
      h('p', { class: 'sub' }, 'Combines playlists into a brand-new one without repeats. Your originals aren’t touched.'),
      h('div', { class: 'list-scroll', style: { maxHeight: '240px' } }, owned.map((p) => h('label', { class: 'check', style: { padding: '6px 0' } },
        h('input', { type: 'checkbox', onchange: (e) => e.target.checked ? picked.add(p.id) : picked.delete(p.id) }), `${p.name}`, h('span', { class: 'faint small' }, `(${S.playlistSize(p)})`)))),
      h('div', { class: 'row', style: { marginTop: '12px' } }, h('div', { style: { flex: 1, minWidth: '200px' } }, name), btn));
  }

  // ---------- undo ----------
  function drawUndo() {
    const list = backups();
    clear(undoCard, h('h2', {}, 'Undo history'),
      !list.length ? h('p', { class: 'muted small' }, 'Changes you make here will show up so you can undo them.')
        : list.map((b) => {
          const restore = h('button', { class: 'btn sm', onclick: async () => {
            if (!await confirmDialog('Undo this change?', b.label, 'Undo')) return;
            await busy(restore, 'Restoring…', async () => {
              if (b.kind === 'playlist') { await S.replacePlaylist(b.id, b.uris); invalidate(`pl:${b.id}`); }
              else { await S.saveToLibrary(b.uris); invalidate(b.kind === 'liked' ? 'liked' : 'playlists'); }
              dropBackup(b.at);
              toast('Restored');
              drawUndo();
            });
          } }, 'Undo');
          return h('div', { class: 'row between', style: { padding: '8px 0', borderTop: '1px solid var(--line)' } },
            h('div', {}, h('div', { style: { fontSize: '14px' } }, b.label), h('div', { class: 'small faint' }, new Date(b.at).toLocaleString())),
            h('div', { class: 'row' }, restore, h('button', { class: 'btn sm ghost', onclick: () => { dropBackup(b.at); drawUndo(); } }, 'Dismiss')));
        }));
  }

  drawScanIntro();
  drawUndo();
  drawSort().catch((e) => clear(sortCard, h('div', { class: 'notice warn' }, e.message)));
  drawMerge().catch((e) => clear(mergeCard, h('div', { class: 'notice warn' }, e.message)));
  drawLiked().catch((e) => clear(likedCard, h('div', { class: 'notice warn' }, e.message)));
}
