// Saved player looks: built-in ones (one per style), your own custom ones,
// and which look to use automatically for particular artists.
import { pref, setPref } from './store.js';
import { STYLES, RENAMED, defaultLook, NEUTRAL_MOOD } from './visuals.js';

/** Moves a saved look off a style that was removed or merged. */
function migrate(look) {
  if (!look || STYLES[look.style]) return look;
  const style = RENAMED[look.style] || 'drift';
  const fresh = defaultLook(style);
  return { ...look, style, cover: fresh.cover, name: look.id?.startsWith('builtin:') ? fresh.name : look.name, id: look.id?.startsWith('builtin:') ? fresh.id : look.id };
}

export const builtinLooks = () => Object.keys(STYLES).map((s) => defaultLook(s));
export const savedLooks = () => pref('looks', []).map(migrate);

export function currentLook() {
  const saved = migrate(pref('look', null));
  if (saved) return saved;
  const legacy = pref('theme', null); // from the first version of the player
  return defaultLook(STYLES[legacy] ? legacy : RENAMED[legacy] || 'drift');
}
export const setCurrentLook = (look) => setPref('look', look);

export function saveLook(look) {
  const list = savedLooks().filter((l) => l.id !== look.id);
  const saved = { ...look, id: look.id?.startsWith('custom:') ? look.id : 'custom:' + Date.now().toString(36) };
  setPref('looks', [saved, ...list]);
  return saved;
}
export function deleteLook(id) {
  setPref('looks', savedLooks().filter((l) => l.id !== id));
  const map = artistLooks();
  for (const [a, l] of Object.entries(map)) if (l.id === id) delete map[a];
  setPref('artistLooks', map);
}

export const artistLooks = () => Object.fromEntries(Object.entries(pref('artistLooks', {})).map(([a, l]) => [a, migrate(l)]));
export function setArtistLook(artistId, look) {
  const map = artistLooks();
  if (look) map[artistId] = look; else delete map[artistId];
  setPref('artistLooks', map);
}

// ---------- Moods (the mixer) ----------
const MOODS_KEY = 'moods';
const moodStore = () => ({ songs: {}, artists: {}, ...pref(MOODS_KEY, {}) });

/** The mood to use for a song: song's own, else its artist's, else your everyday one. */
export function moodFor(trackId, artistId) {
  const m = moodStore();
  if (trackId && m.songs[trackId]) return { mood: m.songs[trackId], scope: 'song' };
  if (artistId && m.artists[artistId]) return { mood: m.artists[artistId], scope: 'artist' };
  return { mood: pref('mood', NEUTRAL_MOOD), scope: 'all' };
}
export function saveMood(scope, id, mood) {
  if (scope === 'all' || !id) return setPref('mood', mood);
  const m = moodStore();
  const bucket = scope === 'song' ? m.songs : m.artists;
  delete bucket[id];
  bucket[id] = mood;
  const keys = Object.keys(bucket);
  for (const k of keys.slice(0, Math.max(0, keys.length - 500))) delete bucket[k]; // keep the newest 500
  setPref(MOODS_KEY, m);
}
export function clearMood(scope, id) {
  if (scope === 'all') return setPref('mood', NEUTRAL_MOOD);
  const m = moodStore();
  delete (scope === 'song' ? m.songs : m.artists)[id];
  setPref(MOODS_KEY, m);
}

// ---------- Beats (tempo learned per song) ----------
const beats = () => pref('beats', {});
export const beatFor = (trackId) => (trackId && beats()[trackId]) || null;
export function saveBeat(trackId, beat) {
  const b = beats();
  delete b[trackId];
  b[trackId] = { bpm: beat.bpm, offset: Math.round(beat.offset) };
  const keys = Object.keys(b);
  for (const k of keys.slice(0, Math.max(0, keys.length - 1000))) delete b[k];
  setPref('beats', b);
}
export function clearBeat(trackId) { const b = beats(); delete b[trackId]; setPref('beats', b); }
