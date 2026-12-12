// Shared song sources and ordering logic used by the maker and smart shuffle.
import { getLiked, getTop, getRecent, getPlaylistTracks } from './store.js';
import { releaseYear } from './ui.js';

const DAY = 86_400_000;

/** Keep only the fields we use, so drafts stay small in storage. */
export const slim = (t) => ({
  id: t.id, uri: t.uri, name: t.name, explicit: t.explicit, duration_ms: t.duration_ms, type: t.type,
  artists: (t.artists || []).map((a) => ({ id: a.id, name: a.name })),
  album: t.album && { name: t.album.name, release_date: t.album.release_date, images: (t.album.images || []).slice(-2) },
});

export function dedupe(tracks) {
  const seen = new Set();
  return tracks.filter((t) => t?.uri && !t.uri.startsWith('spotify:local') && !seen.has(t.uri) && seen.add(t.uri));
}

export const likedTracks = async () => (await getLiked()).map((e) => e.track).filter(Boolean);
export const topTracks = (range) => getTop('tracks', range);
export const recentTracks = async () => dedupe((await getRecent()).map((e) => e.track));
export const playlistTrackList = async (id) => (await getPlaylistTracks(id)).map((e) => e.track);

/** Liked songs you saved a long time ago and haven't had on rotation lately. */
export async function forgottenFavorites(minAgeDays = 180) {
  const [liked, shortTop, midTop, recent] = await Promise.all([
    getLiked(), getTop('tracks', 'short_term'), getTop('tracks', 'medium_term'), getRecent(),
  ]);
  const hot = new Set([...shortTop, ...midTop, ...recent.map((r) => r.track)].filter(Boolean).map((t) => t.id));
  const cutoff = Date.now() - minAgeDays * DAY;
  return liked.filter((e) => e.track && new Date(e.added_at).getTime() < cutoff && !hot.has(e.track.id)).map((e) => e.track);
}

export async function recentLikes(days = 30) {
  const cutoff = Date.now() - days * DAY;
  return (await getLiked()).filter((e) => new Date(e.added_at).getTime() > cutoff).map((e) => e.track);
}

export const decadeOf = (t) => { const y = releaseYear(t); return y ? Math.floor(y / 10) * 10 : null; };

// ---------- Ordering ----------

/** Weighted random order (higher weight = earlier on average). */
export function weightedOrder(tracks, weight = () => 1) {
  return tracks
    .map((t) => ({ t, k: Math.pow(Math.random(), 1 / Math.max(0.01, weight(t))) }))
    .sort((a, b) => b.k - a.k)
    .map((x) => x.t);
}

/**
 * Reorders so the same artist (and album) don't play close together.
 * Greedy: takes the earliest song in `ordered` whose artist wasn't in the last `gap` picks.
 */
export function spreadOut(ordered, gap = 4, albumGap = 3) {
  const pool = [...ordered];
  const out = [];
  const lastArtists = [];
  const lastAlbums = [];
  while (pool.length) {
    let idx = pool.findIndex((t) => {
      const a = t.artists?.[0]?.id || t.artists?.[0]?.name;
      const al = t.album?.name;
      return !lastArtists.includes(a) && !(al && lastAlbums.includes(al));
    });
    if (idx === -1) idx = pool.findIndex((t) => !lastArtists.includes(t.artists?.[0]?.id || t.artists?.[0]?.name));
    if (idx === -1) idx = 0;
    const [t] = pool.splice(idx, 1);
    out.push(t);
    lastArtists.push(t.artists?.[0]?.id || t.artists?.[0]?.name);
    if (lastArtists.length > gap) lastArtists.shift();
    if (t.album?.name) { lastAlbums.push(t.album.name); if (lastAlbums.length > albumGap) lastAlbums.shift(); }
  }
  return out;
}

export const SORTS = {
  title: ['Title A–Z', (a, b) => a.name.localeCompare(b.name)],
  artist: ['Artist A–Z', (a, b) => (a.artists?.[0]?.name || '').localeCompare(b.artists?.[0]?.name || '') || (a.album?.release_date || '').localeCompare(b.album?.release_date || '')],
  newest: ['Newest releases first', (a, b) => (b.album?.release_date || '').localeCompare(a.album?.release_date || '')],
  oldest: ['Oldest releases first', (a, b) => (a.album?.release_date || '').localeCompare(b.album?.release_date || '')],
  shortest: ['Shortest first', (a, b) => a.duration_ms - b.duration_ms],
  longest: ['Longest first', (a, b) => b.duration_ms - a.duration_ms],
};
