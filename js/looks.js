// Saved player looks: built-in ones (one per style), your own custom ones,
// and which look to use automatically for particular artists.
import { pref, setPref } from './store.js';
import { STYLES, defaultLook } from './visuals.js';

export const builtinLooks = () => Object.keys(STYLES).map((s) => defaultLook(s));
export const savedLooks = () => pref('looks', []);

export function currentLook() {
  const saved = pref('look', null);
  if (saved && STYLES[saved.style]) return saved;
  const legacy = pref('theme', null); // from the first version of the player
  return defaultLook(STYLES[legacy] ? legacy : 'drift');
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

export const artistLooks = () => pref('artistLooks', {});
export function setArtistLook(artistId, look) {
  const map = artistLooks();
  if (look) map[artistId] = look; else delete map[artistId];
  setPref('artistLooks', map);
}
