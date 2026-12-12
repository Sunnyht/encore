// Thin wrapper over the Spotify Web API, written for the 2026 "Personal tier" rules
// (playlist /items endpoints, /me/library for saving and removing, search limit 10).
import { getToken } from './auth.js';

const BASE = 'https://api.spotify.com/v1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class ApiError extends Error {
  constructor(status, message, reason) { super(message); this.status = status; this.reason = reason; }
}

export async function api(path, { method = 'GET', body, query } = {}) {
  const url = new URL(path.startsWith('http') ? path : BASE + path);
  if (query) for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null) url.searchParams.set(k, v);
  for (let attempt = 0; attempt < 5; attempt++) {
    const token = await getToken();
    if (!token) throw new ApiError(401, 'Not logged in');
    const res = await fetch(url, {
      method,
      headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 429) {
      const wait = Math.min(30, Number(res.headers.get('Retry-After')) || 2 ** attempt);
      await sleep(wait * 1000);
      continue;
    }
    if (res.status === 401 && attempt === 0) { await getToken(true); continue; }
    if (res.status === 204 || res.status === 202) return null;
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!res.ok) {
      const err = data?.error || {};
      throw new ApiError(res.status, err.message || res.statusText || `Request failed (${res.status})`, err.reason);
    }
    return data;
  }
  throw new ApiError(429, 'Spotify is rate limiting requests. Wait a minute and try again.');
}

/** Follows `next` links and returns every item. */
export async function pageAll(path, query = {}, onProgress) {
  const out = [];
  let data = await api(path, { query });
  while (data) {
    out.push(...(data.items || []));
    onProgress?.(out.length, data.total);
    data = data.next ? await api(data.next) : null;
  }
  return out;
}

const chunks = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

// ---------- User & library ----------
export const me = () => api('/me');
export const savedTracks = (onProgress) => pageAll('/me/tracks', { limit: 50 }, onProgress);
export const myPlaylists = (onProgress) => pageAll('/me/playlists', { limit: 50 }, onProgress);
export const playlistSize = (p) => p?.items?.total ?? p?.tracks?.total ?? 0;
export const topItems = (type, range) => api(`/me/top/${type}`, { query: { time_range: range, limit: 50 } }).then((d) => d.items || []);
export const recentlyPlayed = () => api('/me/player/recently-played', { query: { limit: 50 } }).then((d) => d.items || []);

/** Playlist entries as [{added_at, track}], whatever shape Spotify returns. */
export async function playlistTracks(id, onProgress) {
  let raw;
  try {
    raw = await pageAll(`/playlists/${id}/items`, { limit: 50 }, onProgress);
  } catch (e) {
    if (e.status !== 404) throw e;
    raw = await pageAll(`/playlists/${id}/tracks`, { limit: 50 }, onProgress); // older apps
  }
  return raw
    .map((e) => ({ added_at: e.added_at, track: e.item ?? e.track }))
    .filter((e) => e.track && e.track.uri);
}

export async function libraryContains(uris) {
  if (!uris.length) return [];
  return api('/me/library/contains', { query: { uris: uris.join(',') } });
}
export async function saveToLibrary(uris) {
  for (const c of chunks(uris, 40)) await api('/me/library', { method: 'PUT', query: { uris: c.join(',') } });
}
export async function removeFromLibrary(uris) {
  for (const c of chunks(uris, 40)) await api('/me/library', { method: 'DELETE', query: { uris: c.join(',') } });
}

// ---------- Playlists ----------
export const createPlaylist = (name, description = '', isPublic = false) =>
  api('/me/playlists', { method: 'POST', body: { name, description, public: isPublic } });

export async function addToPlaylist(id, uris) {
  for (const c of chunks(uris, 100)) await api(`/playlists/${id}/items`, { method: 'POST', body: { uris: c } });
}
/** Replaces everything in a playlist with `uris`, in order. */
export async function replacePlaylist(id, uris) {
  await api(`/playlists/${id}/items`, { method: 'PUT', body: { uris: uris.slice(0, 100) } });
  if (uris.length > 100) await addToPlaylist(id, uris.slice(100));
}

// ---------- Search ----------
export const searchTracks = (q, offset = 0) =>
  api('/search', { query: { q, type: 'track', limit: 10, offset } }).then((d) => d.tracks?.items || []);

// ---------- Player ----------
export const playerState = () => api('/me/player', { query: { additional_types: 'track,episode' } });
export const devices = () => api('/me/player/devices').then((d) => d?.devices || []);
export const queue = () => api('/me/player/queue');
export const play = (body = {}, device_id) => api('/me/player/play', { method: 'PUT', query: { device_id }, body });
export const pause = (device_id) => api('/me/player/pause', { method: 'PUT', query: { device_id } });
export const next = () => api('/me/player/next', { method: 'POST' });
export const previous = () => api('/me/player/previous', { method: 'POST' });
export const seek = (ms) => api('/me/player/seek', { method: 'PUT', query: { position_ms: Math.round(ms) } });
export const setShuffle = (state, device_id) => api('/me/player/shuffle', { method: 'PUT', query: { state, device_id } });
export const setRepeat = (state) => api('/me/player/repeat', { method: 'PUT', query: { state } });
export const setVolume = (pct) => api('/me/player/volume', { method: 'PUT', query: { volume_percent: Math.round(pct) } });
export const addToQueue = (uri, device_id) => api('/me/player/queue', { method: 'POST', query: { uri, device_id } });
export const transfer = (id, playNow = true) => api('/me/player', { method: 'PUT', body: { device_ids: [id], play: playNow } });

/** Turns player errors into plain-English messages. */
export function playerError(e) {
  if (e.status === 404 || e.reason === 'NO_ACTIVE_DEVICE') return 'No active device. Open Spotify on your phone or computer and play something first.';
  if (e.status === 403 && /premium/i.test(e.message + e.reason)) return 'Playback control needs Spotify Premium.';
  if (e.status === 403) return 'Spotify did not allow that on this device.';
  return e.message;
}
