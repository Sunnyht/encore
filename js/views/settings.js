import { h, pageHead, confirmDialog, toast } from '../ui.js';
import { getClientId, setClientId, logout, redirectUri, clientIdBuiltIn } from '../auth.js';
import { getMe, invalidate } from '../store.js';

export async function render(root) {
  const me = await getMe().catch(() => null);
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  root.append(
    ...pageHead('Settings'),
    h('div', { class: 'card' },
      h('h2', {}, 'Account'),
      h('p', { class: 'muted' }, me ? `Logged in as ${me.display_name || me.id}` : 'Logged in'),
      h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: () => { invalidate(); toast('Cache cleared. Data will reload.'); } }, 'Refresh my data'),
        h('button', { class: 'btn danger', onclick: async () => {
          if (await confirmDialog('Log out?', 'You can log back in any time.', 'Log out', true)) { logout(); location.hash = ''; location.reload(); }
        } }, 'Log out'))),
    h('div', { class: 'card' },
      h('h2', {}, 'Put Encore on your phone'),
      h('p', { class: 'muted small' }, 'Encore works like an app once it is on your home screen. It needs to be hosted at an https:// address first (see README.md in your project folder).'),
      h('ol', { class: 'steps' }, isIOS
        ? [h('li', {}, 'Open this page in ', h('strong', {}, 'Safari'), '.'), h('li', {}, 'Tap the ', h('strong', {}, 'Share'), ' button, then ', h('strong', {}, 'Add to Home Screen'), '.')]
        : [h('li', {}, 'Open this page in ', h('strong', {}, 'Chrome'), '.'), h('li', {}, 'Tap the ', h('strong', {}, '⋮'), ' menu, then ', h('strong', {}, 'Add to Home screen'), ' or ', h('strong', {}, 'Install app'), '.')])),
    h('div', { class: 'card' },
      h('h2', {}, 'Developer app'),
      h('p', { class: 'muted small' }, 'Client ID: ', h('code', {}, getClientId())),
      h('p', { class: 'muted small' }, 'Redirect URI for this address: ', h('code', {}, redirectUri())),
      !clientIdBuiltIn() && h('button', { class: 'btn', onclick: async () => {
        if (await confirmDialog('Change Client ID?', 'You will need to log in again.', 'Change')) { setClientId(''); logout(); location.hash = ''; location.reload(); }
      } }, 'Change Client ID')),
    h('p', { class: 'small faint' }, 'Music data and artwork from Spotify. Encore is a personal project and is not made by or affiliated with Spotify.'));
}
