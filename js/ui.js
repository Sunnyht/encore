// Tiny DOM helpers and shared UI pieces.

/** h('div', {class:'x', onclick}, child, ...) */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') continue;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k in el && k !== 'list' && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, children);
  if (attrs && attrs.value !== undefined && attrs.value !== null) el.value = attrs.value;
  return el;
}
function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}
export const clear = (el, ...children) => { el.replaceChildren(); append(el, children); return el; };

// ---------- Icons (inline SVG, stroke = currentColor) ----------
const P = {
  play: '<path d="M7 4.5v15l13-7.5z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="6" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none"/>',
  next: '<path d="M5 5l10 7-10 7z" fill="currentColor" stroke="none"/><rect x="16.5" y="5" width="2.5" height="14" rx="1" fill="currentColor" stroke="none"/>',
  prev: '<path d="M19 5L9 12l10 7z" fill="currentColor" stroke="none"/><rect x="5" y="5" width="2.5" height="14" rx="1" fill="currentColor" stroke="none"/>',
  shuffle: '<path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/>',
  repeat: '<path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/>',
  repeat1: '<path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/><path d="M11 10h1v5"/>',
  heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/>',
  player: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/>',
  maker: '<path d="M3 6h12M3 12h12M3 18h7M18 14v7M14.5 17.5h7"/>',
  stats: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  broom: '<path d="M14 4l6 6M9.5 8.5l6 6M4 20l5.5-5.5M8 11l5 5-3 4H4v-6z"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  sliders: '<path d="M6 3v18M12 3v18M18 3v18"/><rect x="3.5" y="13" width="5" height="3" rx="1" fill="currentColor"/><rect x="9.5" y="6" width="5" height="3" rx="1" fill="currentColor"/><rect x="15.5" y="10" width="5" height="3" rx="1" fill="currentColor"/>',
  expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  shrink: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  up: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  down: '<path d="M12 5v14M19 12l-7 7-7-7"/>',
  speaker: '<rect x="5" y="2" width="14" height="20" rx="2"/><circle cx="12" cy="14" r="4"/><circle cx="12" cy="6" r="1"/>',
  phone: '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M11 18h2"/>',
  laptop: '<rect x="4" y="4" width="16" height="11" rx="1"/><path d="M2 19h20"/>',
  palette: '<circle cx="13.5" cy="6.5" r="1.2"/><circle cx="17.5" cy="10.5" r="1.2"/><circle cx="8.5" cy="7.5" r="1.2"/><circle cx="6.5" cy="12.5" r="1.2"/><path d="M12 2a10 10 0 0 0 0 20c.9 0 1.7-.8 1.7-1.7 0-.4-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1 0-.9.8-1.7 1.7-1.7h2A5.6 5.6 0 0 0 22 11c0-5-4.5-9-10-9z"/>',
  queue: '<path d="M3 6h13M3 12h13M3 18h9M17 15l5 3-5 3z"/>',
  open: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  logo: '<path d="M9 18V6l11-2v12" /><circle cx="6.5" cy="18" r="2.5" fill="currentColor"/><circle cx="17.5" cy="16" r="2.5" fill="currentColor"/>',
};
export function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('fill', 'none');
  s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '2');
  s.setAttribute('stroke-linecap', 'round');
  s.setAttribute('stroke-linejoin', 'round');
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = P[name] || '';
  return s;
}

// ---------- Formatting ----------
export const fmtTime = (ms) => {
  const s = Math.max(0, Math.floor((ms || 0) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
export const fmtHours = (ms) => {
  const h = ms / 3_600_000;
  return h >= 10 ? Math.round(h).toLocaleString() : h.toFixed(1);
};
export const artistNames = (t) => (t?.artists || t?.show && [t.show] || []).map((a) => a.name).join(', ');
export const trackImage = (t, size = 'small') => {
  const imgs = t?.album?.images || t?.images || t?.show?.images || [];
  if (!imgs.length) return '';
  return size === 'large' ? imgs[0].url : (imgs[imgs.length - 2] || imgs[imgs.length - 1] || imgs[0]).url;
};
export const releaseYear = (t) => Number((t?.album?.release_date || '').slice(0, 4)) || null;
export const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;

// ---------- Shared pieces ----------
export function trackRow(t, { num, aside, tools = [], onclick } = {}) {
  return h('div', { class: 'track', onclick },
    num !== undefined && h('div', { class: 'num' }, num),
    h('img', { class: 'art', src: trackImage(t), alt: '', loading: 'lazy' }),
    h('div', { class: 'meta' },
      h('div', { class: 'title' }, t.explicit && h('span', { class: 'explicit' }, 'E'), t.name),
      h('div', { class: 'artist' }, artistNames(t))),
    aside !== undefined && h('div', { class: 'aside' }, aside),
    tools.length > 0 && h('div', { class: 'tools' }, tools));
}

export function iconButton(name, title, onclick) {
  return h('button', { class: 'iconbtn', title, 'aria-label': title, onclick: (e) => { e.stopPropagation(); onclick(e); } }, icon(name));
}

export function loading(text = 'Loading…') {
  return h('div', { class: 'loading' }, h('div', { class: 'spinner' }), h('span', {}, text));
}

/** Loading indicator that shows "Loading liked songs 350 / 2,100". */
export function progressLoading(onProgress, text = 'Loading…') {
  const label = h('span', {}, text);
  const bar = h('i');
  const el = h('div', { class: 'stack', style: { padding: '20px 4px' } },
    h('div', { class: 'loading', style: { padding: 0 } }, h('div', { class: 'spinner' }), label),
    h('div', { class: 'progress' }, bar));
  const off = onProgress((what, done, total) => {
    if (!el.isConnected) return off();
    label.textContent = total ? `${what}… ${done.toLocaleString()} / ${total.toLocaleString()}` : `${what}…`;
    if (total) bar.style.width = `${Math.round((done / total) * 100)}%`;
  });
  return el;
}

export function toast(msg, kind = '') {
  const t = h('div', { class: `toast ${kind}` }, msg);
  document.getElementById('toasts').append(t);
  setTimeout(() => t.remove(), kind === 'error' ? 6000 : 3200);
}
export const toastError = (e) => { console.error(e); toast(e?.message || String(e), 'error'); };

export function confirmDialog(title, body, okText = 'Confirm', danger = false) {
  return new Promise((resolve) => {
    const done = (v) => { back.remove(); resolve(v); };
    const back = h('div', { class: 'modal-back', onclick: (e) => e.target === back && done(false) },
      h('div', { class: 'modal', role: 'dialog' },
        h('h2', {}, title),
        typeof body === 'string' ? h('p', {}, body) : body,
        h('div', { class: 'row' },
          h('button', { class: 'btn ghost', onclick: () => done(false) }, 'Cancel'),
          h('button', { class: `btn ${danger ? 'danger' : 'primary'}`, onclick: () => done(true) }, okText))));
    document.body.append(back);
  });
}

export function sheet(title, content, onClose, { clear: clearBack = false } = {}) {
  const back = h('div', { class: `modal-back ${clearBack ? 'clear' : ''}`, style: { placeItems: 'end' }, onclick: (e) => e.target === back && close() });
  const s = h('div', { class: `sheet ${clearBack ? 'glassy' : ''}` }, h('div', { class: 'row between', style: { marginBottom: '12px' } }, h('h2', { style: { margin: 0 } }, title), iconButton('x', 'Close', () => close())), content);
  let closed = false;
  function close() { if (closed) return; closed = true; back.remove(); s.remove(); onClose?.(); }
  document.body.append(back, s);
  return close;
}

/** Runs an async action with the button disabled and a spinner label. */
export async function busy(btn, text, fn) {
  const old = [...btn.childNodes];
  btn.disabled = true;
  btn.replaceChildren(h('div', { class: 'spinner', style: { width: '16px', height: '16px', borderWidth: '2px' } }), text);
  try { return await fn(); }
  catch (e) { toastError(e); }
  finally { btn.disabled = false; btn.replaceChildren(...old); }
}

export function chips(options, value, onChange) {
  const wrap = h('div', { class: 'chips' });
  const draw = () => clear(wrap, options.map(([v, label]) =>
    h('button', { class: `chip ${v === value ? 'on' : ''}`, onclick: () => { value = v; draw(); onChange(v); } }, label)));
  draw();
  return wrap;
}

export function pageHead(title, sub, right) {
  return [h('div', { class: 'page-head' }, h('h1', {}, title), right), sub && h('p', { class: 'sub' }, sub)];
}

// ---------- Text normalising for duplicate detection ----------
export function normTitle(name = '') {
  return name.toLowerCase()
    .replace(/\s*[-–(\[]\s*(\d{4}\s*)?(remaster(ed)?|digital(ly)? remaster(ed)?|remix(ed)? \d{4}|mono|stereo|\d{4} (version|mix))[^)\]]*[)\]]?/g, '')
    .replace(/\s*[(\[](feat|ft|with)\.? [^)\]]*[)\]]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}
export const songKey = (t) => `${normTitle(t.name)}|${(t.artists?.[0]?.name || '').toLowerCase()}`;
