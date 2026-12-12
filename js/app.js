import { h, clear, icon, toastError, loading } from './ui.js';
import { getClientId, setClientId, isLoggedIn, login, handleCallback, redirectUri, clientIdBuiltIn } from './auth.js';

const ROUTES = {
  player: { label: 'Player', icon: 'player', load: () => import('./views/player.js') },
  maker: { label: 'Make', icon: 'maker', load: () => import('./views/maker.js') },
  shuffle: { label: 'Shuffle', icon: 'shuffle', load: () => import('./views/shuffle.js') },
  stats: { label: 'Stats', icon: 'stats', load: () => import('./views/stats.js') },
  cleanup: { label: 'Clean up', icon: 'broom', load: () => import('./views/cleanup.js') },
  settings: { label: 'Settings', icon: 'gear', load: () => import('./views/settings.js'), hidden: true },
};

const viewEl = document.getElementById('view');
const navEl = document.getElementById('nav');
const tabEl = document.getElementById('tabbar');
let current = null;

const brand = () => h('div', { class: 'brand' }, h('div', { class: 'brand-mark' }, icon('logo')), 'Encore');

function drawNav(active) {
  const link = (key, r) => h('a', { href: `#/${key}`, class: key === active ? 'active' : '' }, icon(r.icon), h('span', {}, r.label));
  const main = Object.entries(ROUTES).filter(([, r]) => !r.hidden);
  clear(navEl, brand(), main.map(([k, r]) => link(k, r)), h('div', { class: 'spacer' }), link('settings', ROUTES.settings));
  clear(tabEl, main.map(([k, r]) => link(k, r)));
}

function showChrome(on) {
  navEl.style.display = on ? '' : 'none';
  tabEl.style.display = on ? '' : 'none';
}

async function route() {
  if (!getClientId()) return renderSetup();
  if (!isLoggedIn()) return renderLogin();
  showChrome(true);
  const key = (location.hash.replace(/^#\/?/, '').split('?')[0]) || 'player';
  const r = ROUTES[key] || ROUTES.player;
  drawNav(key in ROUTES ? key : 'player');
  try { current?.destroy?.(); } catch {}
  current = null;
  viewEl.className = 'view';
  clear(viewEl, loading());
  try {
    const mod = await r.load();
    clear(viewEl);
    current = (await mod.render(viewEl)) || mod;
  } catch (e) {
    toastError(e);
    clear(viewEl, h('div', { class: 'empty' }, 'Something went wrong loading this screen. ', e.message));
  }
  window.scrollTo(0, 0);
}

function renderSetup() {
  showChrome(false);
  viewEl.className = 'view';
  const input = h('input', { type: 'text', placeholder: 'Paste your Client ID', autocomplete: 'off', spellcheck: false });
  const uri = redirectUri();
  clear(viewEl, h('div', { class: 'hero' },
    brand(),
    h('h1', {}, 'One-time setup'),
    h('p', { class: 'sub' }, 'Encore talks to your Spotify account through a free developer app that only you own. It takes about two minutes.'),
    h('div', { class: 'card' },
      h('ol', { class: 'steps' },
        h('li', {}, 'Go to ', h('a', { href: 'https://developer.spotify.com/dashboard', target: '_blank', rel: 'noopener' }, 'developer.spotify.com/dashboard'), ' and log in with your Spotify account.'),
        h('li', {}, 'Click ', h('strong', {}, 'Create app'), '. Any name works (e.g. “Encore”). Tick ', h('strong', {}, 'Web API'), '.'),
        h('li', {}, 'Under ', h('strong', {}, 'Redirect URIs'), ' add exactly this address, then save:', h('div', { style: { marginTop: '6px' } }, h('code', {}, uri))),
        h('li', {}, 'Open the app’s ', h('strong', {}, 'Settings'), ', copy the ', h('strong', {}, 'Client ID'), ' and paste it below.')),
      h('div', { class: 'stack' },
        input,
        h('button', { class: 'btn primary', onclick: () => {
          const v = input.value.trim();
          if (!/^[0-9a-f]{32}$/i.test(v)) return toastError(new Error('That doesn’t look like a Client ID (32 letters and numbers).'));
          setClientId(v);
          route();
        } }, 'Continue'))),
    h('p', { class: 'small faint' }, 'Your Client ID and login stay in this browser only. Nothing is sent anywhere except Spotify.')));
}

function renderLogin() {
  showChrome(false);
  viewEl.className = 'view';
  clear(viewEl, h('div', { class: 'hero' },
    brand(),
    h('h1', {}, 'Connect Spotify'),
    h('p', { class: 'sub' }, 'Log in to use your custom player, playlist maker, stats, smart shuffle and library cleanup.'),
    h('button', { class: 'btn primary', onclick: () => login().catch(toastError) }, 'Log in with Spotify'),
    !clientIdBuiltIn() && h('p', { class: 'small faint', style: { marginTop: '18px' } },
      'Wrong Client ID? ', h('a', { href: '#', onclick: (e) => { e.preventDefault(); setClientId(''); route(); } }, 'Change it'))));
}

async function start() {
  // Ask the browser not to clear Encore's saved login when the phone is low on space.
  navigator.storage?.persist?.().catch(() => {});
  try { await handleCallback(); } catch (e) { toastError(e); }
  window.addEventListener('hashchange', route);
  route();
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

start();
