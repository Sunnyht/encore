import { h, clear, icon, fmtTime, artistNames, trackImage, sheet, toast, toastError, loading, trackRow, chips } from '../ui.js';
import * as S from '../api.js';
import { pref, setPref } from '../store.js';
import { Visualizer, STYLES, GROUPS, MOODS, NEUTRAL_MOOD, defaultLook, extractPalette, rgbToHex } from '../visuals.js';
import * as L from '../looks.js';
import { tapTempo, listenForBeat } from '../beat.js';

const deviceIcon = (type = '') => /smartphone|tablet/i.test(type) ? 'phone' : /computer/i.test(type) ? 'laptop' : 'speaker';
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
const waitFor = (cond, ms) => new Promise((resolve) => {
  const start = performance.now();
  (function check() { if (cond() || performance.now() - start > ms) resolve(); else setTimeout(check, 60); })();
});

export function render(root) {
  root.className = 'view full';
  let state = null;          // last /me/player response
  let fetchedAt = 0;
  let trackId = null;
  let artistId = null;
  let seeking = null;        // fraction while dragging the seek bar
  let liked = null;
  let wasPlaying = false;
  let destroyed = false;
  let pollTimer = null;
  let baseLook = L.currentLook(); // your chosen look
  let look = baseLook;            // the look showing right now (may be an artist's look)

  // ---------- DOM ----------
  const canvas = h('canvas', { class: 'vis' });
  const stage = h('div', { class: 'p-stage' });
  const art = h('img', { class: 'p-art', alt: '', draggable: 'false' });
  const title = h('div', { class: 'p-title' }, ' ');
  const artist = h('div', { class: 'p-artist' }, ' ');
  const heart = h('button', { class: 'p-icon heart p-fade', title: 'Save to Liked Songs', onclick: toggleLike }, icon('heart'));
  const info = h('div', { class: 'p-info' }, h('div', { class: 'meta' }, title, artist), heart);
  const fill = h('div', { class: 'fill' });
  const knob = h('div', { class: 'knob' });
  const bar = h('div', { class: 'bar' }, fill, knob);
  const tNow = h('span', {}, '0:00');
  const tEnd = h('span', {}, '0:00');
  const btnShuffle = h('button', { class: 'small off', title: 'Shuffle', onclick: () => { const want = !state?.shuffle_state; act(() => S.setShuffle(want), (s) => { s.shuffle_state = want; }); } }, icon('shuffle'));
  const btnPrev = h('button', { title: 'Previous', onclick: () => swipe('prev') }, icon('prev'));
  const btnPlay = h('button', { class: 'play', title: 'Play', onclick: togglePlay }, icon('play'));
  const btnNext = h('button', { title: 'Next', onclick: () => swipe('next') }, icon('next'));
  const btnRepeat = h('button', { class: 'small off', title: 'Repeat', onclick: cycleRepeat }, icon('repeat'));
  const deviceBtn = h('button', { class: 'p-device', onclick: openDevices }, icon('speaker'), h('span', {}, 'Devices'));
  // Full screen (web). Phones added to the home screen are already full screen.
  const docEl = document.documentElement;
  const canFullscreen = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
  const isFullscreen = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  const fsBtn = h('button', { class: 'p-icon', title: 'Full screen (F)', style: { display: canFullscreen ? '' : 'none' }, onclick: () => toggleFullscreen() }, icon('expand'));
  function toggleFullscreen() {
    if (!canFullscreen) return;
    if (isFullscreen()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    else (docEl.requestFullscreen || docEl.webkitRequestFullscreen).call(docEl)?.catch?.(() => {});
  }
  const onFs = () => {
    document.body.classList.toggle('fullscreen', isFullscreen());
    clear(fsBtn, icon(isFullscreen() ? 'shrink' : 'expand'));
    fsBtn.title = isFullscreen() ? 'Exit full screen (F)' : 'Full screen (F)';
  };
  document.addEventListener('fullscreenchange', onFs);
  document.addEventListener('webkitfullscreenchange', onFs);
  const idle = h('div', { class: 'p-idle', style: { display: 'none' } }, h('div', {},
    h('h2', {}, 'Nothing playing'),
    h('p', { class: 'sub', style: { color: 'rgba(255,255,255,.75)' } }, 'Start a song in Spotify on any device, or pick a device to play on.'),
    h('div', { class: 'row', style: { justifyContent: 'center' } },
      h('button', { class: 'btn primary', onclick: openDevices }, 'Pick a device'),
      h('a', { class: 'btn', href: 'https://open.spotify.com', target: '_blank', rel: 'noopener' }, 'Open Spotify'))));
  const layout = h('div', { class: 'p-layout' },
    h('div', { class: 'p-top p-fade' }, deviceBtn,
      h('div', { class: 'icons' },
        h('button', { class: 'p-icon', title: 'Up next', onclick: openQueue }, icon('queue')),
        h('button', { class: 'p-icon', title: 'Mood mixer', onclick: () => toggleMixer() }, icon('sliders')),
        h('button', { class: 'p-icon', title: 'Looks', onclick: openLooks }, icon('palette')),
        fsBtn,
        h('a', { class: 'p-icon', href: '#/settings', title: 'Settings' }, icon('gear')))),
    h('div', { class: 'p-center' }, art),
    h('div', { class: 'p-bottom' }, info,
      h('div', { class: 'p-seek' }, bar, h('div', { class: 'times' }, tNow, tEnd)),
      h('div', { class: 'p-controls p-fade' }, btnShuffle, btnPrev, btnPlay, btnNext, btnRepeat)));
  const el = h('div', { class: 'player ui' }, canvas, h('div', { class: 'scrim' }), stage, layout, idle);
  root.append(el);

  const vis = new Visualizer(canvas, { look });

  // ---------- mood mixer ----------
  // Equalizer-style faders that shape the visuals. Saved for everything, an artist or one song.
  let mood = { ...NEUTRAL_MOOD };
  let moodScope = 'all';
  let mixerOpen = false;
  const FADERS = [
    ['speed', 'Speed', 0.2, 2.5, (v) => `${v.toFixed(1)}×`],
    ['intensity', 'Energy', 0.3, 1.8, (v) => `${Math.round(v * 100)}%`],
    ['brightness', 'Light', 0.5, 1.4, (v) => `${Math.round(v * 100)}%`],
    ['warmth', 'Warmth', -1, 1, (v) => (Math.abs(v) < 0.08 ? 'Neutral' : v > 0 ? 'Warm' : 'Cool')],
    ['beat', 'Beat', 0, 1.5, (v) => (v < 0.05 ? 'Off' : `${Math.round(v * 100)}%`)],
  ];
  const faderSetters = {};
  function fader([key, label, min, max, fmt]) {
    const fillEl = h('i'), knobEl = h('b'), valEl = h('span', { class: 'fv' });
    const track = h('div', { class: 'fader-track' }, fillEl, knobEl);
    const set = (v) => {
      const f = (v - min) / (max - min);
      fillEl.style.height = `${f * 100}%`;
      knobEl.style.bottom = `calc(${f * 100}% - 9px)`;
      valEl.textContent = fmt(v);
    };
    const fromEvent = (e) => {
      const r = track.getBoundingClientRect();
      const f = Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height));
      let v = min + f * (max - min);
      if (key !== 'warmth' && Math.abs(v - 1) < (max - min) * 0.03) v = 1; // snap to normal
      if (key === 'beat' && v < 0.05) v = 0;
      if (key === 'warmth' && Math.abs(v) < 0.06) v = 0;
      setMoodValue(key, v);
    };
    let dragging = false;
    track.addEventListener('pointerdown', (e) => { dragging = true; try { track.setPointerCapture(e.pointerId); } catch {} fromEvent(e); });
    track.addEventListener('pointermove', (e) => dragging && fromEvent(e));
    track.addEventListener('pointerup', () => { dragging = false; persistMood(); });
    track.addEventListener('pointercancel', () => { dragging = false; });
    track.addEventListener('dblclick', () => { setMoodValue(key, NEUTRAL_MOOD[key]); persistMood(); });
    faderSetters[key] = set;
    return h('div', { class: 'fader' }, valEl, track, h('label', {}, label));
  }
  // Beat: tap along, or let the microphone listen. Saved per song.
  const beatStatus = h('span', { class: 'beat-status' });
  let tapper = tapTempo();
  let listening = null;
  const tapBtn = h('button', { class: 'chip', onclick: () => {
    const r = tapper(songPosition());
    if (r.bpm) {
      const b = { bpm: r.bpm, offset: r.offset };
      vis.setBeat(b); vis.kick(0.9);
      if (trackId) L.saveBeat(trackId, b);
      beatStatus.textContent = `${Math.round(r.bpm)} BPM · keep tapping to adjust`;
    } else { vis.kick(0.9); beatStatus.textContent = `Tap ${4 - r.count} more…`; }
  } }, 'Tap');
  const listenBtn = h('button', { class: 'chip', onclick: () => listen() }, 'Listen');
  const clearBtn = h('button', { class: 'chip', onclick: () => { if (trackId) L.clearBeat(trackId); vis.setBeat(null); drawBeat(); } }, 'Clear');
  const beatRow = h('div', { class: 'beat-row' }, h('span', { class: 'beat-label' }, 'Beat'), beatStatus, h('div', { class: 'chips' }, tapBtn, listenBtn, clearBtn));
  function drawBeat() {
    if (listening) return;
    const b = vis.beat;
    beatStatus.textContent = b ? `${Math.round(b.bpm)} BPM` : 'Not set for this song';
    clearBtn.style.display = b ? '' : 'none';
  }
  async function listen() {
    if (listening) { listening.abort(); return; }
    if (!navigator.mediaDevices?.getUserMedia) return toast('This browser can’t use the microphone.', 'error');
    listening = new AbortController();
    listenBtn.textContent = 'Stop';
    listenBtn.classList.add('on');
    beatStatus.textContent = 'Listening…';
    try {
      const result = await listenForBeat({
        seconds: 12, signal: listening.signal, getSongMs: songPosition,
        onKick: (k) => vis.kick(k),
        onProgress: (f, hits) => { beatStatus.textContent = `Listening… ${Math.round(f * 100)}% · ${hits} hits`; },
      });
      listening = null;
      if (result) {
        vis.setBeat(result);
        if (trackId) L.saveBeat(trackId, result);
        toast(`Found the beat: ${Math.round(result.bpm)} BPM`);
      } else toast('Couldn’t find a steady beat. Try turning it up, or use Tap.', 'error');
    } catch (e) {
      listening = null;
      toast(e.name === 'NotAllowedError' ? 'Microphone access was blocked. Allow it in your browser settings, or use Tap.' : e.message, 'error');
    }
    listenBtn.textContent = 'Listen';
    listenBtn.classList.remove('on');
    drawBeat();
  }

  const presetRow = h('div', { class: 'chips' });
  const scopeRow = h('div', { class: 'chips' });
  const scopeNote = h('span', { class: 'mixer-note' });
  const mixer = h('div', { class: 'p-mixer', style: { display: 'none' } },
    h('div', { class: 'row between' }, h('div', {}, h('strong', {}, 'Mood'), scopeNote), h('button', { class: 'p-icon', title: 'Close', onclick: () => toggleMixer(false) }, icon('x'))),
    presetRow,
    h('div', { class: 'faders' }, FADERS.map(fader)),
    beatRow,
    h('div', { class: 'mixer-save' }, h('span', {}, 'Save for'), scopeRow));
  ['pointerdown', 'pointermove', 'pointerup'].forEach((t) => mixer.addEventListener(t, (e) => e.stopPropagation()));

  const sameMood = (a, b) => ['speed', 'intensity', 'brightness', 'warmth', 'beat'].every((k) => Math.abs((a[k] ?? 0) - (b[k] ?? 0)) < 0.02);
  function drawMixer() {
    for (const [key] of FADERS) faderSetters[key](mood[key] ?? NEUTRAL_MOOD[key]);
    drawBeat();
    const presets = [['neutral', 'Normal', NEUTRAL_MOOD], ...Object.entries(MOODS).map(([k, m]) => [k, m.label, m])];
    clear(presetRow, presets.map(([k, label, m]) => h('button', { class: `chip ${sameMood(m, mood) ? 'on' : ''}`, onclick: () => {
      mood = { speed: m.speed, intensity: m.intensity, brightness: m.brightness, warmth: m.warmth, beat: m.beat };
      vis.setMood(mood); persistMood(); drawMixer();
    } }, label)));
    const artistName = state?.item?.artists?.[0]?.name;
    const scopes = [['all', 'Everything'], artistId && ['artist', artistName || 'This artist'], trackId && ['song', 'This song']].filter(Boolean);
    clear(scopeRow, scopes.map(([k, label]) => h('button', { class: `chip ${moodScope === k ? 'on' : ''}`, onclick: () => {
      if (moodScope === k && k !== 'all') { // tap again to stop saving it there
        L.clearMood(k, k === 'song' ? trackId : artistId);
        const next = L.moodFor(trackId, artistId);
        mood = next.mood; moodScope = next.scope; vis.setMood(mood);
        toast(`Mood no longer saved for ${k === 'song' ? 'this song' : label}`);
      } else {
        moodScope = k; persistMood();
        toast(k === 'all' ? 'This is now your everyday mood' : `Mood saved for ${k === 'song' ? 'this song' : label}`);
      }
      drawMixer();
    } }, label)));
    scopeNote.textContent = moodScope === 'song' ? ' · this song' : moodScope === 'artist' ? ` · ${artistName || 'artist'}` : '';
  }
  function setMoodValue(key, v) {
    mood = { ...mood, [key]: v };
    vis.setMood(mood);
    faderSetters[key](v);
    presetRow.querySelectorAll('.chip').forEach((c) => c.classList.remove('on'));
  }
  function persistMood() {
    L.saveMood(moodScope, moodScope === 'song' ? trackId : artistId, mood);
    drawMixer();
  }
  function toggleMixer(force) {
    mixerOpen = force ?? !mixerOpen;
    mixer.style.display = mixerOpen ? '' : 'none';
    if (mixerOpen) { drawMixer(); setUI(true); clearTimeout(uiTimer); } else scheduleHide();
  }
  function loadMoodForTrack() {
    vis.setBeat(L.beatFor(trackId));
    tapper = tapTempo();
    const m = L.moodFor(trackId, artistId);
    mood = { ...NEUTRAL_MOOD, ...m.mood };
    moodScope = m.scope;
    vis.setMood(mood);
    if (mixerOpen) drawMixer();
  }
  loadMoodForTrack();
  el.append(mixer);

  // ---------- looks ----------
  const isInteractive = () => STYLES[look.style]?.group === 'interactive';
  function applyLook(l, { persist = false } = {}) {
    look = { ...defaultLook(l.style), ...l };
    vis.setLook(look);
    const owns = STYLES[look.style]?.ownsArt;
    art.classList.toggle('hidden', owns || look.cover === 'hidden');
    art.classList.toggle('small', !owns && look.cover === 'small');
    if (persist) { L.setCurrentLook(look); baseLook = look; }
    requestAnimationFrame(updateAnchor);
    setTimeout(updateAnchor, 400);
    scheduleHide();
  }

  function updateAnchor() {
    const c = canvas.getBoundingClientRect();
    const a = art.getBoundingClientRect();
    if (!a.width || art.classList.contains('hidden') || !state?.item) {
      // Styles that draw their own cover still centre it where the art would be.
      const center = layout.querySelector('.p-center').getBoundingClientRect();
      vis.anchor = center.height ? { x: center.left - c.left + center.width / 2, y: center.top - c.top + center.height / 2, r: Math.min(center.width, center.height) * 0.36 } : null;
      return;
    }
    vis.anchor = { x: a.left - c.left + a.width / 2, y: a.top - c.top + a.height / 2, r: a.width / 2 };
  }
  const ro = new ResizeObserver(updateAnchor);
  ro.observe(el);

  // ---------- controls that fade away ----------
  let uiTimer;
  function setUI(on) {
    el.classList.toggle('ui', on);
    document.body.classList.toggle('immersive', !on);
  }
  function scheduleHide() {
    clearTimeout(uiTimer);
    if (look.controls === 'always' || mixerOpen) return setUI(true);
    uiTimer = setTimeout(() => { if (state?.item && state.is_playing && look.controls !== 'always' && !mixerOpen) setUI(false); }, 4000);
  }
  function showUI() { setUI(true); scheduleHide(); }
  layout.addEventListener('pointerdown', () => { if (el.classList.contains('ui')) scheduleHide(); });

  // ---------- gestures ----------
  // swipe ←/→ skip · swipe ↑ looks · swipe ↓ hide controls · tap controls · double-tap play/pause
  let g = null, lastTap = 0, tapTimer;
  const rel = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  function dragFeedback(dx, snap) {
    for (const node of [art, info]) {
      node.style.transition = snap ? 'transform .25s ease' : 'none';
      node.style.transform = dx ? `translateX(${dx}px)${node === art ? ` rotate(${dx * 0.02}deg)` : ''}` : '';
    }
  }
  stage.addEventListener('pointerdown', (e) => {
    try { stage.setPointerCapture(e.pointerId); } catch {}
    const [x, y] = rel(e);
    g = { x0: e.clientX, y0: e.clientY, t0: performance.now(), grabbed: vis.pointerDown(x, y), moved: false, horiz: false };
    vis.pointerMove(x, y, true);
  });
  stage.addEventListener('pointermove', (e) => {
    const [x, y] = rel(e);
    vis.pointerMove(x, y, !!g);
    if (!g) return;
    const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
    if (!g.moved && Math.hypot(dx, dy) > 10) { g.moved = true; g.horiz = Math.abs(dx) > Math.abs(dy); }
    if (g.grabbed) return;
    if (g.moved && g.horiz && !isInteractive() && state?.item) dragFeedback(dx * 0.9);
  });
  stage.addEventListener('pointerup', (e) => {
    const [x, y] = rel(e);
    vis.pointerUp(x, y);
    if (!g) return;
    const gg = g; g = null;
    const dx = e.clientX - gg.x0, dy = e.clientY - gg.y0, dt = Math.max(1, performance.now() - gg.t0);
    if (gg.grabbed) { if (!gg.moved && dt < 400) onTap(x, y); return; }
    const fast = Math.abs(dx) / dt > 0.5;
    if (gg.moved && gg.horiz && state?.item) {
      const enough = isInteractive() ? Math.abs(dx) > 110 && fast : Math.abs(dx) > 80 || (fast && Math.abs(dx) > 40);
      if (enough) return swipe(dx < 0 ? 'next' : 'prev');
      return dragFeedback(0, true);
    }
    if (gg.moved && dy < -70) return openLooks();
    if (gg.moved && dy > 90) { if (mixerOpen) return toggleMixer(false); if (look.controls !== 'always') return setUI(false); return; }
    if (!gg.moved && dt < 400) onTap(x, y);
  });
  stage.addEventListener('pointercancel', () => { g = null; dragFeedback(0, true); });

  function onTap(x, y) {
    vis.tap(x, y);
    const now = performance.now();
    if (now - lastTap < 300) { // double tap
      clearTimeout(tapTimer); lastTap = 0;
      togglePlay(); showUI();
      return;
    }
    lastTap = now;
    tapTimer = setTimeout(() => {
      if (isInteractive() || !el.classList.contains('ui')) showUI();
      else if (look.controls !== 'always') setUI(false);
    }, 300);
  }

  async function swipe(dir) {
    if (!state?.item) return;
    const sign = dir === 'next' ? -1 : 1;
    for (const node of [art, info]) { node.style.transition = 'transform .2s ease-in, opacity .2s ease-in'; node.style.transform = `translateX(${sign * 110}vw)`; node.style.opacity = '0'; }
    navigator.vibrate?.(8);
    const before = trackId;
    act(dir === 'next' ? S.next : S.previous);
    await waitFor(() => trackId !== before, 1300);
    for (const node of [art, info]) { node.style.transition = 'none'; node.style.transform = `translateX(${-sign * 50}vw)`; }
    await nextFrame();
    for (const node of [art, info]) { node.style.transition = 'transform .32s cubic-bezier(.2,.8,.2,1), opacity .32s'; node.style.transform = ''; node.style.opacity = ''; }
  }

  const onKey = (e) => {
    if (e.target.closest?.('input, textarea, select') || document.querySelector('.sheet')) return;
    if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
    else if (e.key === 'ArrowRight') swipe('next');
    else if (e.key === 'ArrowLeft') swipe('prev');
    else if (e.key.toLowerCase() === 'l') openLooks();
    else if (e.key.toLowerCase() === 'm') toggleMixer();
    else if (e.key.toLowerCase() === 'f') toggleFullscreen();
  };
  document.addEventListener('keydown', onKey);

  if (!pref('playerHint', false)) {
    const hint = h('div', { class: 'p-hint' }, 'Swipe ← → to skip', h('br'), 'Double-tap to play or pause', h('br'), 'Swipe ↑ to change the look', h('br'), 'Tap to show or hide controls');
    el.append(hint);
    setTimeout(() => { hint.style.opacity = '0'; setTimeout(() => hint.remove(), 600); }, 5000);
    setPref('playerHint', true);
  }

  // ---------- polling ----------
  async function poll() {
    clearTimeout(pollTimer);
    try {
      const s = await S.playerState();
      if (destroyed) return;
      state = s && (s.item || s.device) ? s : null;
      fetchedAt = performance.now();
      draw();
    } catch (e) {
      if (e.status !== 429) console.warn(e);
    }
    if (destroyed) return;
    let delay = document.visibilityState === 'visible' ? 3000 : 15000;
    if (state?.is_playing && state.item) {
      const left = state.item.duration_ms - state.progress_ms;
      if (left < delay) delay = Math.max(400, left + 300);
    }
    pollTimer = setTimeout(poll, delay);
  }
  const onVis = () => document.visibilityState === 'visible' && poll();
  document.addEventListener('visibilitychange', onVis);

  function draw() {
    const item = state?.item;
    idle.style.display = item ? 'none' : '';
    layout.style.display = item ? '' : 'none';
    vis.setPlaying(!!state?.is_playing);
    if (!item) { setUI(true); return; }
    if (item.id !== trackId) {
      trackId = item.id;
      const big = trackImage(item, 'large');
      art.src = big;
      title.textContent = item.name;
      artist.textContent = artistNames(item);
      tEnd.textContent = fmtTime(item.duration_ms);
      extractPalette(big).then((p) => vis.setAlbumPalette(p));
      vis.setImage(big);
      checkLiked(item);
      const a = item.artists?.[0]?.id || null;
      if (a !== artistId) {
        artistId = a;
        const special = a && L.artistLooks()[a];
        const want = special || baseLook;
        if (want.id !== look.id || JSON.stringify(want) !== JSON.stringify(look)) applyLook(want);
      }
      loadMoodForTrack();
      requestAnimationFrame(updateAnchor);
    }
    clear(btnPlay, icon(state.is_playing ? 'pause' : 'play'));
    btnPlay.title = state.is_playing ? 'Pause' : 'Play';
    art.classList.toggle('paused', !state.is_playing);
    btnShuffle.className = `small ${state.shuffle_state ? 'on' : 'off'}`;
    btnRepeat.className = `small ${state.repeat_state !== 'off' ? 'on' : 'off'}`;
    clear(btnRepeat, icon(state.repeat_state === 'track' ? 'repeat1' : 'repeat'));
    clear(deviceBtn, icon(deviceIcon(state.device?.type)), h('span', {}, state.device?.name || 'Devices'));
    // Paused: keep controls up. Just started playing: start the fade-away timer once.
    if (!state.is_playing) { clearTimeout(uiTimer); setUI(true); }
    else if (!wasPlaying && el.classList.contains('ui')) scheduleHide();
    wasPlaying = state.is_playing;
  }

  function songPosition() { return progress(); }
  function progress() {
    if (!state?.item) return 0;
    let p = state.progress_ms;
    if (state.is_playing) p += performance.now() - fetchedAt;
    return Math.min(p, state.item.duration_ms);
  }

  let raf;
  (function tick() {
    if (destroyed) return;
    if (state?.item) {
      const dur = state.item.duration_ms;
      const frac = seeking ?? progress() / dur;
      fill.style.width = `${frac * 100}%`;
      knob.style.left = `${frac * 100}%`;
      tNow.textContent = fmtTime(frac * dur);
      vis.setProgress(frac);
      vis.setSongMs(frac * dur);
    }
    raf = requestAnimationFrame(tick);
  })();

  // ---------- seeking ----------
  const fracAt = (e) => { const r = bar.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); };
  bar.addEventListener('pointerdown', (e) => { if (!state?.item) return; try { bar.setPointerCapture(e.pointerId); } catch {} seeking = fracAt(e); showUI(); });
  bar.addEventListener('pointermove', (e) => { if (seeking !== null) seeking = fracAt(e); });
  bar.addEventListener('pointerup', () => {
    if (seeking === null) return;
    const ms = seeking * state.item.duration_ms;
    seeking = null;
    act(() => S.seek(ms), (s) => { s.progress_ms = ms; });
  });

  // ---------- actions ----------
  async function act(fn, optimistic) {
    if (!state) return openDevices();
    if (optimistic) { state.progress_ms = progress(); fetchedAt = performance.now(); optimistic(state); draw(); }
    try { await fn(); }
    catch (e) { toast(S.playerError(e), 'error'); }
    setTimeout(poll, 450);
  }
  function togglePlay() {
    if (!state) return openDevices();
    const playing = state.is_playing;
    act(() => (playing ? S.pause() : S.play()), (s) => { s.is_playing = !playing; });
  }
  function cycleRepeat() {
    const nextState = { off: 'context', context: 'track', track: 'off' }[state?.repeat_state || 'off'];
    act(() => S.setRepeat(nextState), (s) => { s.repeat_state = nextState; });
  }
  async function checkLiked(item) {
    liked = null;
    heart.classList.remove('on');
    heart.style.display = item.type === 'track' ? '' : 'none';
    try {
      const [is] = await S.libraryContains([item.uri]);
      if (item.id === trackId) { liked = !!is; heart.classList.toggle('on', liked); }
    } catch { /* not critical */ }
  }
  async function toggleLike() {
    const item = state?.item;
    if (!item) return;
    const want = !liked;
    heart.classList.toggle('on', want);
    try {
      await (want ? S.saveToLibrary([item.uri]) : S.removeFromLibrary([item.uri]));
      liked = want;
      toast(want ? 'Added to Liked Songs' : 'Removed from Liked Songs');
    } catch (e) { heart.classList.toggle('on', liked); toastError(e); }
  }

  // ---------- looks tray ----------
  function openLooks() {
    const minis = [];
    const tiles = [];
    const mapped = artistId && L.artistLooks()[artistId];
    const tile = (l) => {
      const c = h('canvas');
      const t = h('button', { class: `look-tile ${l.id === look.id ? 'on' : ''}`, onclick: () => {
        if (artistId && L.artistLooks()[artistId]) { L.setArtistLook(artistId, l); applyLook(l); }
        else applyLook(l, { persist: true });
        tiles.forEach((x) => x.classList.toggle('on', x === t));
      } }, c, h('span', {}, l.name));
      tiles.push(t);
      requestAnimationFrame(() => {
        if (!c.isConnected) return;
        const m = new Visualizer(c, { mini: true, look: l });
        m.setAlbumPalette(vis.albumPalette);
        m.useImage(vis.img);
        minis.push(m);
      });
      return t;
    };
    const saved = L.savedLooks();
    const artistName = state?.item?.artists?.[0]?.name;
    const artistToggle = artistId && h('label', { class: 'check', style: { marginTop: '14px' } },
      h('input', { type: 'checkbox', checked: !!mapped, onchange: (e) => {
        L.setArtistLook(artistId, e.target.checked ? look : null);
        if (!e.target.checked) applyLook(baseLook);
        toast(e.target.checked ? `This look will show for ${artistName}` : `${artistName} will use your usual look`);
      } }),
      `Always use this look for ${artistName}`);
    const close = sheet('Looks', h('div', {},
      saved.length > 0 && [h('h4', {}, 'Your looks'), h('div', { class: 'looks-row' }, saved.map(tile))],
      GROUPS.map(([g, label]) => [h('h4', {}, label), h('div', { class: 'looks-row' }, L.builtinLooks().filter((l) => STYLES[l.style].group === g).map(tile))]),
      artistToggle,
      h('div', { class: 'row', style: { marginTop: '14px' } },
        h('button', { class: 'btn primary', onclick: () => { close(); openEditor(); } }, 'Customize this look'))),
    () => minis.forEach((m) => m.destroy()), { clear: true });
  }

  // ---------- look editor ----------
  function openEditor() {
    const original = look;
    let saved = false;
    const draft = { ...look, colors: Array.isArray(look.colors) ? [...look.colors] : 'album' };
    const isCustom = draft.id.startsWith('custom:');
    if (!isCustom) draft.name = `My ${STYLES[draft.style].label}`;
    const body = h('div');
    const live = () => applyLook(draft);

    function drawEditor() {
      const st = STYLES[draft.style];
      const styleSel = h('select', { onchange: (e) => { draft.style = e.target.value; live(); drawEditor(); } },
        GROUPS.map(([g, label]) => h('optgroup', { label }, Object.entries(STYLES).filter(([, s]) => s.group === g).map(([k, s]) => h('option', { value: k }, s.label)))));
      styleSel.value = draft.style;
      const custom = Array.isArray(draft.colors);
      const swatches = custom && h('div', { class: 'swatches' }, draft.colors.map((c, i) =>
        h('input', { type: 'color', value: c, oninput: (e) => { draft.colors[i] = e.target.value; live(); } })));
      const slider = (key, min, max, label) => h('div', { class: 'slider-row' }, label,
        h('input', { type: 'range', min, max, step: 0.05, value: draft[key], oninput: (e) => { draft[key] = Number(e.target.value); live(); } }));
      clear(body,
        h('label', { class: 'field' }, 'Name', h('input', { type: 'text', value: draft.name, oninput: (e) => { draft.name = e.target.value; } })),
        h('h4', {}, 'Style'), styleSel,
        st.note && h('p', { class: 'small faint', style: { margin: '6px 0 0' } }, st.note),
        h('h4', {}, 'Colours'),
        chips([['album', 'From the album'], ['custom', 'Pick my own']], custom ? 'custom' : 'album', (v) => {
          draft.colors = v === 'custom' ? vis.albumPalette.map(rgbToHex) : 'album';
          live(); drawEditor();
        }),
        swatches && h('div', { style: { marginTop: '10px' } }, swatches),
        h('h4', {}, 'Motion'),
        slider('speed', 0.2, 2.5, 'Speed'),
        slider('intensity', 0.3, 1.6, 'Intensity'),
        h('h4', {}, 'Album cover'),
        st.ownsArt ? h('p', { class: 'small muted', style: { margin: 0 } }, 'This style draws the cover itself.')
          : chips([['large', 'Large'], ['small', 'Small'], ['hidden', 'Hidden']], draft.cover, (v) => { draft.cover = v; live(); }),
        h('h4', {}, 'Controls'),
        chips([['auto', 'Fade away while playing'], ['always', 'Always show']], draft.controls, (v) => { draft.controls = v; live(); }),
        h('div', { class: 'row', style: { marginTop: '18px' } },
          h('button', { class: 'btn primary', onclick: () => {
            const l = L.saveLook({ ...draft, id: isCustom ? draft.id : undefined, name: draft.name.trim() || 'My look' });
            saved = true;
            if (artistId && L.artistLooks()[artistId]) { L.setArtistLook(artistId, l); applyLook(l); } else applyLook(l, { persist: true });
            toast(isCustom ? 'Look updated' : 'Look saved');
            closeSheet();
          } }, isCustom ? 'Save changes' : 'Save as new look'),
          isCustom && h('button', { class: 'btn danger', onclick: () => {
            L.deleteLook(draft.id);
            saved = true;
            applyLook(defaultLook('drift'), { persist: true });
            toast('Look deleted');
            closeSheet();
          } }, 'Delete')));
    }
    drawEditor();
    const closeSheet = sheet('Customize look', body, () => { if (!saved) applyLook(original); }, { clear: true });
  }

  // ---------- devices & queue ----------
  async function openDevices() {
    const body = h('div', {}, loading('Looking for devices…'));
    sheet('Play on', body);
    try {
      const list = await S.devices();
      if (!list.length) {
        clear(body, h('p', { class: 'muted' }, 'No devices found. Open the Spotify app on your phone, computer or speaker. It will show up here within a few seconds.'));
        return;
      }
      clear(body, list.map((d) => h('div', { class: `device ${d.is_active ? 'on' : ''}`, onclick: async () => {
        try { await S.transfer(d.id, true); toast(`Playing on ${d.name}`); setTimeout(poll, 700); }
        catch (e) { toast(S.playerError(e), 'error'); }
      } }, icon(deviceIcon(d.type)), h('div', { class: 'meta' }, h('div', { class: 'title' }, d.name), h('div', { class: 'small muted' }, d.type, d.is_active ? ' · playing' : '')))));
    } catch (e) { clear(body, h('p', { class: 'muted' }, e.message)); }
  }

  async function openQueue() {
    const body = h('div', {}, loading());
    sheet('Up next', body);
    try {
      const q = await S.queue();
      const items = (q?.queue || []).slice(0, 25);
      clear(body, items.length
        ? h('div', { class: 'tracks' }, items.map((t, i) => trackRow(t, { num: i + 1, aside: fmtTime(t.duration_ms) })))
        : h('p', { class: 'muted' }, 'The queue is empty.'));
    } catch (e) { clear(body, h('p', { class: 'muted' }, S.playerError(e))); }
  }

  applyLook(look);
  poll();

  return {
    destroy() {
      destroyed = true;
      listening?.abort();
      clearTimeout(pollTimer);
      clearTimeout(uiTimer);
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', onVis);
      document.removeEventListener('keydown', onKey);
      document.body.classList.remove('immersive', 'fullscreen');
      document.removeEventListener('fullscreenchange', onFs);
      document.removeEventListener('webkitfullscreenchange', onFs);
      if (isFullscreen()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      ro.disconnect();
      vis.destroy();
    },
  };
}
