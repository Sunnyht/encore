// In-memory cache of library data so screens don't refetch everything each visit.
import * as S from './api.js';

const cache = new Map();
const listeners = new Set();

function cached(key, loader) {
  if (!cache.has(key)) {
    const p = loader().catch((e) => { cache.delete(key); throw e; });
    cache.set(key, p);
  }
  return cache.get(key);
}

export const onProgress = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const report = (label) => (done, total) => listeners.forEach((fn) => fn(label, done, total));

export const getMe = () => cached('me', S.me);
export const getLiked = () => cached('liked', () => S.savedTracks(report('Loading liked songs')));
export const getPlaylists = () => cached('playlists', () => S.myPlaylists(report('Loading playlists')));
export const getTop = (type, range) => cached(`top:${type}:${range}`, () => S.topItems(type, range));
export const getRecent = () => cached('recent', S.recentlyPlayed);
export const getPlaylistTracks = (id) => cached(`pl:${id}`, () => S.playlistTracks(id, report('Loading playlist')));

export async function getOwnedPlaylists() {
  const [me, pls] = await Promise.all([getMe(), getPlaylists()]);
  return pls.filter((p) => p && (p.owner?.id === me.id || p.collaborative));
}

/** Forget cached data, all of it or keys starting with a prefix. */
export function invalidate(prefix) {
  for (const k of [...cache.keys()]) if (!prefix || k.startsWith(prefix)) cache.delete(k);
}

// ---------- Small persistent settings ----------
export function pref(key, fallback) {
  try { const v = localStorage.getItem('encore.pref.' + key); return v === null ? fallback : JSON.parse(v); } catch { return fallback; }
}
export function setPref(key, value) { localStorage.setItem('encore.pref.' + key, JSON.stringify(value)); }

// ---------- Undo backups for library changes ----------
const BACKUP_KEY = 'encore.backups';
export function backups() { try { return JSON.parse(localStorage.getItem(BACKUP_KEY)) || []; } catch { return []; } }
export function addBackup(entry) {
  const list = [{ ...entry, at: Date.now() }, ...backups()].slice(0, 15);
  try { localStorage.setItem(BACKUP_KEY, JSON.stringify(list)); }
  catch { localStorage.setItem(BACKUP_KEY, JSON.stringify(list.slice(0, 3))); }
}
export function dropBackup(at) { localStorage.setItem(BACKUP_KEY, JSON.stringify(backups().filter((b) => b.at !== at))); }
