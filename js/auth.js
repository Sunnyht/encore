// Spotify login using Authorization Code with PKCE (no server or secret needed).
import { CLIENT_ID } from './config.js';
const AUTH_KEY = 'encore.auth';
const CLIENT_KEY = 'encore.clientId';
const PKCE_KEY = 'encore.pkce';

export const SCOPES = [
  'user-read-private',
  'user-top-read',
  'user-read-recently-played',
  'user-library-read',
  'user-library-modify',
  'playlist-read-private',
  'playlist-read-collaborative',
  'playlist-modify-public',
  'playlist-modify-private',
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-read-currently-playing',
].join(' ');

export function redirectUri() {
  // The app's own folder URL, e.g. http://127.0.0.1:8888/ or https://you.github.io/encore/
  return new URL('./', location.href).href;
}

export const getClientId = () => localStorage.getItem(CLIENT_KEY) || CLIENT_ID;
export const clientIdBuiltIn = () => !!CLIENT_ID;
export const setClientId = (id) => (id.trim() ? localStorage.setItem(CLIENT_KEY, id.trim()) : localStorage.removeItem(CLIENT_KEY));

function getAuth() {
  try { return JSON.parse(localStorage.getItem(AUTH_KEY)); } catch { return null; }
}
function saveAuth(a) { localStorage.setItem(AUTH_KEY, JSON.stringify(a)); }
export const isLoggedIn = () => !!getAuth()?.refresh;
export function logout() { localStorage.removeItem(AUTH_KEY); }

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const randomBytes = (n) => crypto.getRandomValues(new Uint8Array(n));

export async function login() {
  const verifier = b64url(randomBytes(64));
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const state = b64url(randomBytes(16));
  // localStorage (not sessionStorage) so it survives the hop out to Spotify on phones.
  localStorage.setItem(PKCE_KEY, JSON.stringify({ verifier, state, hash: location.hash }));
  const params = new URLSearchParams({
    client_id: getClientId(),
    response_type: 'code',
    redirect_uri: redirectUri(),
    code_challenge_method: 'S256',
    code_challenge: challenge,
    scope: SCOPES,
    state,
  });
  location.href = 'https://accounts.spotify.com/authorize?' + params;
}

async function tokenRequest(body) {
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: getClientId(), ...body }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error_description || data.error || `Login failed (${res.status})`);
    // Only these mean the saved login is truly dead. Anything else is temporary.
    err.revoked = data.error === 'invalid_grant' || data.error === 'invalid_client';
    throw err;
  }
  const prev = getAuth() || {};
  const auth = {
    access: data.access_token,
    refresh: data.refresh_token || prev.refresh,
    exp: Date.now() + (data.expires_in - 60) * 1000,
    scope: data.scope,
  };
  saveAuth(auth);
  return auth;
}

/** Finishes login if Spotify just redirected back here. Returns true if it did. */
export async function handleCallback() {
  const q = new URLSearchParams(location.search);
  if (!q.has('code') && !q.has('error')) return false;
  const saved = JSON.parse(localStorage.getItem(PKCE_KEY) || 'null');
  localStorage.removeItem(PKCE_KEY);
  history.replaceState(null, '', redirectUri() + (saved?.hash || ''));
  if (q.has('error')) throw new Error(q.get('error') === 'access_denied' ? 'Login was cancelled.' : q.get('error'));
  if (!saved || saved.state !== q.get('state')) {
    throw new Error('Login could not be verified. Please try again (start and finish login in the same browser or app).');
  }
  await tokenRequest({
    grant_type: 'authorization_code',
    code: q.get('code'),
    redirect_uri: redirectUri(),
    code_verifier: saved.verifier,
  });
  return true;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function refresh(auth) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await tokenRequest({ grant_type: 'refresh_token', refresh_token: auth.refresh });
    } catch (e) {
      if (e.revoked) {
        // Another open copy of the app may have just refreshed and replaced the token.
        const latest = getAuth();
        if (latest?.refresh && latest.refresh !== auth.refresh) {
          if (Date.now() < latest.exp) return latest;
          auth = latest;
          continue;
        }
        logout();
        throw new Error('Your Spotify login expired. Please log in again.');
      }
      // Network trouble (e.g. the phone just woke up): wait and retry, but keep the login.
      if (attempt >= 3) throw new Error('Can’t reach Spotify right now. Check your connection and try again.');
      await sleep(1000 * 2 ** attempt);
    }
  }
}

let refreshing = null;
export async function getToken(force = false) {
  const auth = getAuth();
  if (!auth?.refresh) return null;
  if (!force && auth.access && Date.now() < auth.exp) return auth.access;
  refreshing ||= refresh(auth).finally(() => { refreshing = null; });
  return (await refreshing).access;
}
