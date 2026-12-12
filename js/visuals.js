// Animated player backgrounds ("styles") and the look settings that shape them.
// Spotify no longer gives new apps audio analysis, so motion follows play/pause,
// song progress, your touch and the album's colours rather than the actual beat.

const TAU = Math.PI * 2;
const DEFAULT_PALETTE = [[139, 108, 255], [255, 122, 89], [62, 140, 255], [255, 92, 170]];

// ---------- colour helpers ----------
export const hexToRgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
export const rgbToHex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
const rgba = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const shade = (c, f) => c.map((v) => v * f);

export function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

function hsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2, d = max - min;
  return [d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1)), l];
}

/** Four vivid, distinct colours from an image. */
export async function extractPalette(url) {
  try {
    const img = await loadImage(url);
    const c = document.createElement('canvas');
    c.width = c.height = 40;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(img, 0, 0, 40, 40);
    const data = x.getImageData(0, 0, 40, 40).data;
    const buckets = new Map();
    for (let i = 0; i < data.length; i += 4) {
      const key = (data[i] >> 4) << 8 | (data[i + 1] >> 4) << 4 | (data[i + 2] >> 4);
      const b = buckets.get(key) || { n: 0, r: 0, g: 0, b: 0 };
      b.n++; b.r += data[i]; b.g += data[i + 1]; b.b += data[i + 2];
      buckets.set(key, b);
    }
    const scored = [...buckets.values()].map((b) => {
      const rgb = [b.r / b.n, b.g / b.n, b.b / b.n];
      const [s, l] = hsl(rgb);
      return { rgb, score: b.n * (0.15 + s) * (1 - Math.abs(l - 0.5) * 1.4) };
    }).sort((a, b) => b.score - a.score);
    const picked = [];
    for (const { rgb } of scored) {
      if (picked.every((p) => Math.hypot(p[0] - rgb[0], p[1] - rgb[1], p[2] - rgb[2]) > 70)) picked.push(rgb);
      if (picked.length === 4) break;
    }
    while (picked.length < 4) picked.push(DEFAULT_PALETTE[picked.length]);
    return picked.map((rgb) => {
      const [, l] = hsl(rgb);
      if (l >= 0.3) return rgb;
      const k = 0.3 / Math.max(l, 0.05);
      return rgb.map((v) => Math.min(255, v * k + 20));
    });
  } catch {
    return DEFAULT_PALETTE;
  }
}

// ---------- drawing helpers ----------
function background(ctx, w, h, p, f = 0.14) {
  const g = ctx.createLinearGradient(0, 0, w * 0.3, h);
  g.addColorStop(0, rgba(shade(p[0], f * 1.3)));
  g.addColorStop(1, rgba(shade(p[1], f * 0.5)));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

/** Draws `img` filling the box (like CSS object-fit: cover), zoomed by `zoom` and shifted by pan. */
function drawCover(ctx, img, x, y, w, h, zoom = 1, panX = 0, panY = 0) {
  const iw = img.width, ih = img.height;
  const scale = Math.max(w / iw, h / ih) * zoom;
  const dw = iw * scale, dh = ih * scale;
  ctx.drawImage(img, x + (w - dw) / 2 + panX, y + (h - dh) / 2 + panY, dw, dh);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

function drawCard(v, ctx, x, y, size, angle = 0, radius = 0.08) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.shadowColor = 'rgba(0,0,0,.45)';
  ctx.shadowBlur = v.mini ? 8 : 34;
  ctx.shadowOffsetY = v.mini ? 3 : 14;
  roundRect(ctx, -size / 2, -size / 2, size, size, size * radius);
  ctx.fillStyle = rgba(v.palette[0]);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  if (v.img) {
    ctx.clip();
    ctx.drawImage(v.img, -size / 2, -size / 2, size, size);
  }
  ctx.restore();
}

// ---------- styles ----------
// Each style: label, group, draw(v, ctx, w, h, palette, t, dt).
// ownsArt: the style draws the album cover itself (so the player hides its own).
// Interactive styles also get pointer events: down(v,x,y) returns true to "grab" the touch.

const aura = (v, ctx, w, h, p, t) => {
  background(ctx, w, h, p, 0.2);
  ctx.globalCompositeOperation = 'lighter';
  const big = Math.max(w, h);
  for (let i = 0; i < 5; i++) {
    const x = w * (0.5 + 0.38 * Math.sin(t * 0.21 * (1 + i * 0.37) + i * 1.7));
    const y = h * (0.5 + 0.38 * Math.cos(t * 0.17 * (1 + i * 0.29) + i * 2.3));
    const r = big * (0.38 + 0.12 * Math.sin(t * 0.5 + i)) * (1 + 0.22 * v.pulse);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rgba(p[i % 4], Math.min(0.85, 0.4 * v.intensity * (0.6 + 0.4 * v.energy) + 0.2 * v.pulse)));
    g.addColorStop(1, rgba(p[i % 4], 0));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.globalCompositeOperation = 'source-over';
};

function waveY(x, h, t, amp, base, k = 0) {
  return base + Math.sin(x * 0.0065 * (1 + k * 0.35) + t * (1.1 + k * 0.25) + k) * amp
    + Math.sin(x * 0.015 - t * 1.6 + k * 2) * amp * 0.35;
}

const waves = (v, ctx, w, h, p, t) => {
  background(ctx, w, h, p, 0.16);
  for (let i = 0; i < 5; i++) {
    const base = h * (0.42 + i * 0.1);
    const amp = h * (0.05 + 0.03 * i) * (0.4 + 0.6 * v.energy) * v.intensity * (1 + 0.7 * v.pulse);
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= w + 8; x += 8) ctx.lineTo(x, waveY(x, h, t, amp, base, i));
    ctx.lineTo(w, h);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, base - amp, 0, h);
    g.addColorStop(0, rgba(p[i % 4], 0.55));
    g.addColorStop(1, rgba(shade(p[i % 4], 0.3), 0.2));
    ctx.fillStyle = g;
    ctx.fill();
  }
};

const orbit = (v, ctx, w, h, p, t, dt) => {
  const s = v.state.orbit ||= {
    parts: Array.from({ length: v.mini ? 45 : 160 }, () => ({
      r: 0.08 + Math.random() * 0.45, a: Math.random() * TAU, s: (0.15 + Math.random() * 0.5) * (Math.random() < 0.5 ? -1 : 1),
      size: 0.6 + Math.random() * 2.2, ci: Math.floor(Math.random() * 4),
    })),
  };
  ctx.fillStyle = rgba(shade(p[0], 0.08), v.mini ? 0.35 : 0.16);
  ctx.fillRect(0, 0, w, h);
  const c = v.center();
  const R = Math.max(w, h) * 0.75;
  ctx.globalCompositeOperation = 'lighter';
  for (const pt of s.parts) {
    pt.a += pt.s * dt * v.energy * (1.4 - pt.r);
    const r = pt.r * R * (1 + 0.12 * v.pulse) + Math.sin(t * 2 + pt.a * 3) * 6;
    ctx.fillStyle = rgba(p[pt.ci], 0.85);
    ctx.beginPath();
    ctx.arc(c.x + Math.cos(pt.a) * r, c.y + Math.sin(pt.a) * r * 0.85, pt.size * (v.mini ? 0.7 : 1) * v.intensity, 0, TAU);
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
};

const pulse = (v, ctx, w, h, p, t) => {
  background(ctx, w, h, p, 0.18);
  const c = v.center();
  const n = v.mini ? 36 : 96;
  const inner = c.r * 1.08;
  ctx.save();
  ctx.translate(c.x, c.y);
  ctx.lineCap = 'round';
  ctx.lineWidth = v.mini ? 2 : Math.max(2.5, inner * 0.022);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU - Math.PI / 2;
    const val = 0.5 + 0.5 * Math.sin(t * 3.1 + i * 0.45) * Math.sin(t * 1.7 + i * 0.13) + 0.25 * Math.sin(t * 5.3 + i * 1.9);
    const len = inner * (0.06 + 0.32 * Math.max(0, val) * v.energy * v.intensity + 0.4 * v.pulse * (0.55 + 0.45 * Math.sin(i * 1.3 + t * 2)));
    ctx.strokeStyle = rgba(p[i % 4], 0.9);
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
    ctx.lineTo(Math.cos(a) * (inner + len), Math.sin(a) * (inner + len));
    ctx.stroke();
  }
  ctx.restore();
};

const warp = (v, ctx, w, h, p, t, dt) => {
  const s = v.state.warp ||= {
    stars: Array.from({ length: v.mini ? 70 : 260 }, () => ({ x: Math.random() * 2 - 1, y: Math.random() * 2 - 1, z: Math.random(), ci: Math.floor(Math.random() * 4) })),
  };
  ctx.fillStyle = rgba(shade(p[0], 0.07), 0.4);
  ctx.fillRect(0, 0, w, h);
  const cx = w / 2, cy = h * 0.45, k = Math.max(w, h) * 0.5;
  const speed = dt * (0.08 + 0.4 * v.energy) * v.intensity * (1 + 3 * v.pulse);
  ctx.lineCap = 'round';
  for (const st of s.stars) {
    const z0 = st.z;
    st.z -= speed;
    if (st.z <= 0.03) { st.x = Math.random() * 2 - 1; st.y = Math.random() * 2 - 1; st.z = 1; continue; }
    const x0 = cx + (st.x / z0) * k * 0.3, y0 = cy + (st.y / z0) * k * 0.3;
    const x1 = cx + (st.x / st.z) * k * 0.3, y1 = cy + (st.y / st.z) * k * 0.3;
    ctx.strokeStyle = rgba(p[st.ci], Math.min(1, (1 - st.z) * 1.4));
    ctx.lineWidth = (1 - st.z) * (v.mini ? 1.5 : 3);
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  }
};

const minimal = (v, ctx, w, h, p, t) => {
  const g = ctx.createLinearGradient(0, 0, w * (0.5 + 0.2 * Math.sin(t * 0.2)), h);
  g.addColorStop(0, rgba(shade(p[0], 0.45 + 0.25 * v.intensity)));
  g.addColorStop(1, rgba(shade(p[0], 0.1)));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  if (v.pulse > 0.02) {
    const c = v.center(), R = Math.max(w, h) * (0.4 + 0.3 * v.pulse);
    const f = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, R);
    f.addColorStop(0, rgba(p[1], 0.3 * v.pulse)); f.addColorStop(1, rgba(p[1], 0));
    ctx.fillStyle = f; ctx.fillRect(0, 0, w, h);
  }
};

// The cover glides all over the screen through ribbons of silk-like waves,
// leaving ghost echoes behind it. Each beat sends a ring out from the cover.
const drift = (v, ctx, w, h, p, t, dt) => {
  const s = v.state.drift ||= { trail: [], rings: [], acc: 0, px: null, py: null };
  ctx.fillStyle = rgba(shade(p[0], 0.1), v.mini ? 0.5 : 0.32);
  ctx.fillRect(0, 0, w, h);
  for (const [i, gx, gy] of [[1, 0.75 + 0.15 * Math.sin(t * 0.13), 0.2 + 0.1 * Math.cos(t * 0.09)], [0, 0.2 + 0.15 * Math.cos(t * 0.11), 0.6 + 0.12 * Math.sin(t * 0.07)]]) {
    const r = Math.max(w, h) * (0.55 + 0.15 * v.pulse);
    const glow = ctx.createRadialGradient(w * gx, h * gy, 0, w * gx, h * gy, r);
    glow.addColorStop(0, rgba(p[i], 0.16 * v.intensity));
    glow.addColorStop(1, rgba(p[i], 0));
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
  }
  // silk ribbons across the whole screen, each made of several thin strands
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  const ribbons = v.mini ? 4 : 6;
  for (let i = 0; i < ribbons; i++) {
    const base = h * (0.08 + (i / (ribbons - 1)) * 0.84);
    const amp = h * 0.06 * (0.6 + 0.4 * v.energy) * v.intensity * (1 + 0.9 * v.pulse);
    const tilt = Math.sin(t * 0.1 + i) * h * 0.12;
    for (let k = 0; k < (v.mini ? 3 : 5); k++) {
      ctx.beginPath();
      for (let x = -10; x <= w + 10; x += 10) {
        const u = x / w;
        const y = base + (u - 0.5) * tilt
          + Math.sin(x * 0.006 + t * (0.9 + i * 0.17) + i * 1.9 + k * 0.18) * amp
          + Math.sin(x * 0.017 - t * 1.4 + k * 0.5 + i) * amp * 0.3;
        x === -10 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.strokeStyle = rgba(p[(i + k) % 4], (0.1 + 0.06 * (k % 2)) * (0.7 + 0.6 * v.pulse));
      ctx.lineWidth = v.mini ? 1 : 1.2 + k * 0.5;
      ctx.stroke();
    }
  }
  ctx.globalCompositeOperation = 'source-over';

  // the cover's path: a wandering curve that covers the screen over the song
  const size = (v.mini ? Math.min(w, h) * 0.26 : Math.min(w * 0.3, h * 0.2, 190)) * (1 + 0.14 * v.pulse);
  const pr = v.progress * TAU;
  const tx = w * (0.5 + 0.36 * Math.sin(t * 0.29 + pr * 1.0) * Math.cos(t * 0.07));
  const ty = h * (0.45 + 0.3 * Math.sin(t * 0.41 + pr * 2.0 + 1.1));
  if (s.px == null) { s.px = tx; s.py = ty; }
  const vx = (tx - s.px) / Math.max(dt, 0.001), vy = (ty - s.py) / Math.max(dt, 0.001);
  s.px = tx; s.py = ty;
  const ang = Math.max(-0.5, Math.min(0.5, vx * 0.0015)) + Math.sin(t * 0.6) * 0.12;

  // ghost echoes
  s.acc += dt;
  if (s.acc > 0.07) { s.acc = 0; s.trail.push({ x: tx, y: ty, ang, size }); if (s.trail.length > 12) s.trail.shift(); }
  if (v.img) {
    s.trail.forEach((e, i) => {
      const a = (i / s.trail.length) * 0.22;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(e.x, e.y); ctx.rotate(e.ang);
      const sz = e.size * (0.55 + 0.45 * (i / s.trail.length));
      ctx.drawImage(v.img, -sz / 2, -sz / 2, sz, sz);
      ctx.restore();
    });
  }
  // beat rings from the cover
  if (v.onBeat) s.rings.push({ x: tx, y: ty, r: size * 0.6, a: 0.8 });
  ctx.lineWidth = v.mini ? 1 : 2;
  s.rings = s.rings.filter((r) => {
    r.r += dt * Math.max(w, h) * 0.9; r.a -= dt * 1.4;
    if (r.a <= 0) return false;
    ctx.strokeStyle = `rgba(255,255,255,${r.a * 0.5})`;
    roundRect(ctx, r.x - r.r, r.y - r.r, r.r * 2, r.r * 2, r.r * 0.25);
    ctx.stroke();
    return true;
  });
  drawCard(v, ctx, tx, ty, size, ang);
  void vy;
};

// The album cover is the whole background, slowly drifting and zooming.
const cover = (v, ctx, w, h, p, t) => {
  if (!v.img) return minimal(v, ctx, w, h, p, t);
  const k = v.intensity;
  drawCover(ctx, v.img, 0, 0, w, h, 1.12 + 0.06 * Math.sin(t * 0.15) * k + 0.05 * v.pulse, Math.sin(t * 0.07) * 0.04 * w * k, Math.cos(t * 0.05) * 0.04 * h * k);
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.75);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.45)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
};

// A soft, blurred version of the cover as the background.
const haze = (v, ctx, w, h, p, t) => {
  if (!v.tiny) return aura(v, ctx, w, h, p, t);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate(Math.sin(t * 0.05) * 0.15 * v.intensity);
  drawCover(ctx, v.tiny, -w, -h, w * 2, h * 2, 0.75 + 0.08 * Math.sin(t * 0.13));
  ctx.restore();
  ctx.fillStyle = `rgba(0,0,0,${Math.max(0.02, 0.22 - 0.2 * v.pulse)})`;
  ctx.fillRect(0, 0, w, h);
};

const vinyl = (v, ctx, w, h, p) => {
  const c = v.center();
  const g = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, Math.max(w, h));
  g.addColorStop(0, rgba(shade(p[0], 0.55)));
  g.addColorStop(1, rgba(shade(p[1], 0.1)));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  const R = c.r * 1.12;
  if (v.pulse > 0.02) {
    const gl = ctx.createRadialGradient(c.x, c.y, R * 0.9, c.x, c.y, R * (1.4 + 0.4 * v.pulse));
    gl.addColorStop(0, rgba(p[1], 0.5 * v.pulse)); gl.addColorStop(1, rgba(p[1], 0));
    ctx.fillStyle = gl; ctx.fillRect(0, 0, w, h);
  }
  ctx.save();
  ctx.translate(c.x, c.y);
  ctx.shadowColor = 'rgba(0,0,0,.55)';
  ctx.shadowBlur = v.mini ? 8 : 40;
  ctx.fillStyle = '#0b0b0d';
  ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.rotate(v.spin);
  ctx.lineWidth = 1;
  for (let r = R * 0.4; r < R * 0.97; r += v.mini ? 3 : 2.2) {
    ctx.strokeStyle = `rgba(255,255,255,${0.025 + 0.03 * Math.abs(Math.sin(r * 0.7))})`;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.stroke();
  }
  ctx.rotate(-v.spin);
  const sheen = ctx.createLinearGradient(-R, -R, R, R);
  sheen.addColorStop(0.35, 'rgba(255,255,255,0)');
  sheen.addColorStop(0.5, 'rgba(255,255,255,0.07)');
  sheen.addColorStop(0.65, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.fill();
  ctx.rotate(v.spin);
  const L = R * 0.36;
  ctx.save();
  ctx.beginPath(); ctx.arc(0, 0, L, 0, TAU); ctx.clip();
  if (v.img) ctx.drawImage(v.img, -L, -L, L * 2, L * 2);
  else { ctx.fillStyle = rgba(p[0]); ctx.fillRect(-L, -L, L * 2, L * 2); }
  ctx.restore();
  ctx.fillStyle = '#0b0b0d';
  ctx.beginPath(); ctx.arc(0, 0, Math.max(2, R * 0.025), 0, TAU); ctx.fill();
  ctx.restore();
};

// The cover split into tiles that breathe and shift.
const mosaic = (v, ctx, w, h, p, t) => {
  background(ctx, w, h, p, 0.12);
  const c = v.center();
  const n = v.mini ? 4 : 5;
  const size = Math.min(w * 0.86, h * 0.62, c.r * 2.6);
  const cell = size / n;
  const x0 = c.x - size / 2, y0 = c.y - size / 2;
  const gap = v.mini ? 1.5 : 3;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const ph = t * 1.4 + i * 0.9 + j * 0.55;
    const dx = Math.sin(ph) * cell * 0.08 * v.intensity * v.energy;
    const dy = Math.cos(ph * 0.8) * cell * 0.08 * v.intensity * v.energy;
    const sc = 1 - 0.1 * (0.5 + 0.5 * Math.sin(t * 1.7 + (i + j) * 0.6)) * v.intensity + 0.14 * v.pulse * (((i * 7 + j * 3) % 5) / 5);
    const cw = (cell - gap) * sc;
    const cx = x0 + i * cell + cell / 2 + dx, cy = y0 + j * cell + cell / 2 + dy;
    ctx.save();
    roundRect(ctx, cx - cw / 2, cy - cw / 2, cw, cw, cw * 0.08);
    ctx.clip();
    if (v.img) {
      const sw = v.img.width / n, sh = v.img.height / n;
      ctx.drawImage(v.img, i * sw, j * sh, sw, sh, cx - cw / 2, cy - cw / 2, cw, cw);
    } else { ctx.fillStyle = rgba(p[(i + j) % 4]); ctx.fill(); }
    ctx.restore();
  }
};

// ---------- interactive styles ----------

// Grab the cover and fling it around.
const float = {
  draw(v, ctx, w, h, p, t, dt) {
    const s = v.state.float ||= { x: w / 2, y: h * 0.42, vx: 30, vy: 18, ang: 0, va: 0, grab: null };
    const size = Math.min(w, h) * (v.mini ? 0.4 : 0.46);
    aura({ ...v, intensity: v.intensity * 0.6 }, ctx, w, h, p, t);
    if (!s.grab) {
      const drift = 14 * v.energy;
      s.vx += Math.sin(t * 0.31) * drift * dt;
      s.vy += Math.cos(t * 0.23) * drift * dt;
      const fr = Math.pow(0.55, dt);
      s.vx *= fr; s.vy *= fr;
      const minSpeed = 14 * v.energy;
      const sp = Math.hypot(s.vx, s.vy);
      if (sp < minSpeed && sp > 0) { s.vx *= minSpeed / sp; s.vy *= minSpeed / sp; }
      s.x += s.vx * dt; s.y += s.vy * dt;
      const half = size / 2;
      if (s.x < half) { s.x = half; s.vx = Math.abs(s.vx) * 0.8; s.va += 0.6; }
      if (s.x > w - half) { s.x = w - half; s.vx = -Math.abs(s.vx) * 0.8; s.va -= 0.6; }
      if (s.y < half) { s.y = half; s.vy = Math.abs(s.vy) * 0.8; }
      if (s.y > h * 0.78 - half) { s.y = h * 0.78 - half; s.vy = -Math.abs(s.vy) * 0.8; }
      s.va *= Math.pow(0.35, dt);
      s.ang += s.va * dt + (Math.sin(t * 0.6) * 0.06 - s.ang) * Math.min(1, dt * 1.2);
    }
    s.size = size;
    drawCard(v, ctx, s.x, s.y, size * (1 + 0.08 * v.pulse), s.ang);
  },
  down(v, x, y) {
    const s = v.state.float;
    if (!s || Math.hypot(x - s.x, y - s.y) > s.size * 0.65) return false;
    s.grab = { dx: s.x - x, dy: s.y - y, lx: x, ly: y, lt: performance.now() };
    s.vx = s.vy = 0;
    return true;
  },
  move(v, x, y) {
    const s = v.state.float;
    if (!s?.grab) return;
    const now = performance.now(), g = s.grab;
    const dtm = Math.max(1, now - g.lt) / 1000;
    s.vx = s.vx * 0.5 + ((x - g.lx) / dtm) * 0.5;
    s.vy = s.vy * 0.5 + ((y - g.ly) / dtm) * 0.5;
    g.lx = x; g.ly = y; g.lt = now;
    s.x = x + g.dx; s.y = y + g.dy;
  },
  up(v) {
    const s = v.state.float;
    if (!s?.grab) return;
    s.grab = null;
    const max = 2400;
    s.vx = Math.max(-max, Math.min(max, s.vx));
    s.vy = Math.max(-max, Math.min(max, s.vy));
    s.va = s.vx * 0.004;
  },
};

// Tap the water. Raindrops fall on their own while the music plays.
const ripple = {
  draw(v, ctx, w, h, p, t, dt) {
    const s = v.state.ripple ||= { rings: [], next: 0.3, last: null };
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, rgba(shade(p[0], 0.22)));
    g.addColorStop(1, rgba(shade(p[1], 0.08)));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    if (v.onBeat) { const c = v.center(); s.rings.push({ x: c.x, y: c.y, r: 0, max: Math.max(w, h) * 0.6, ci: Math.floor(Math.random() * 4), sp: 2.2 }); }
    s.next -= dt * v.energy;
    if (s.next <= 0) {
      s.rings.push({ x: Math.random() * w, y: Math.random() * h, r: 0, max: Math.min(w, h) * (0.15 + Math.random() * 0.2), ci: Math.floor(Math.random() * 4), sp: 1 });
      s.next = (0.4 + Math.random() * 1.2) / v.intensity;
    }
    const grow = v.mini ? 40 : 110;
    ctx.lineWidth = v.mini ? 1 : 2;
    s.rings = s.rings.filter((r) => {
      r.r += grow * r.sp * dt;
      const life = 1 - r.r / r.max;
      if (life <= 0) return false;
      for (const k of [1, 0.72, 0.45]) {
        if (r.r * k < 2) continue;
        ctx.strokeStyle = rgba(p[r.ci], life * (k === 1 ? 0.9 : 0.5));
        ctx.beginPath(); ctx.arc(r.x, r.y, r.r * k, 0, TAU); ctx.stroke();
      }
      const glow = ctx.createRadialGradient(r.x, r.y, 0, r.x, r.y, r.r);
      glow.addColorStop(0, rgba(p[r.ci], 0.12 * life));
      glow.addColorStop(1, rgba(p[r.ci], 0));
      ctx.fillStyle = glow;
      ctx.fillRect(r.x - r.r, r.y - r.r, r.r * 2, r.r * 2);
      return true;
    });
  },
  tap(v, x, y) {
    const s = v.state.ripple; if (!s) return;
    const m = Math.min(v.w, v.h);
    s.rings.push({ x, y, r: 0, max: m * 0.55, ci: Math.floor(Math.random() * 4), sp: 1.6 });
  },
  move(v, x, y, down) {
    const s = v.state.ripple; if (!s || !down) return;
    if (s.last && Math.hypot(x - s.last.x, y - s.last.y) < 36) return;
    s.last = { x, y };
    s.rings.push({ x, y, r: 0, max: Math.min(v.w, v.h) * 0.18, ci: Math.floor(Math.random() * 4), sp: 1.2 });
  },
  up(v) { if (v.state.ripple) v.state.ripple.last = null; },
};

// Particles flow like a current. Drag through them to stir.
const flow = {
  draw(v, ctx, w, h, p, t, dt) {
    const N = v.mini ? 140 : 520;
    const s = v.state.flow ||= { parts: [], touch: null };
    while (s.parts.length < N) s.parts.push({ x: Math.random() * w, y: Math.random() * h, ci: Math.floor(Math.random() * 4), life: Math.random() * 6 });
    ctx.fillStyle = rgba(shade(p[0], 0.06), v.mini ? 0.18 : 0.08);
    ctx.fillRect(0, 0, w, h);
    const speed = (v.mini ? 18 : 42) * (0.35 + v.energy) * (1 + 2.2 * v.pulse);
    const tc = s.touch;
    ctx.globalCompositeOperation = 'lighter';
    for (const q of s.parts) {
      const a = (Math.sin(q.x * 0.0035 + t * 0.35) + Math.cos(q.y * 0.004 - t * 0.27)) * Math.PI;
      let vx = Math.cos(a) * speed, vy = Math.sin(a) * speed;
      if (tc && performance.now() - tc.at < 1500) {
        const dx = q.x - tc.x, dy = q.y - tc.y, d = Math.hypot(dx, dy), R = 150;
        if (d < R && d > 0.1) {
          const f = (1 - d / R) * 260 * v.intensity;
          vx += (-dy / d) * f + tc.vx * (1 - d / R) * 0.6;
          vy += (dx / d) * f + tc.vy * (1 - d / R) * 0.6;
        }
      }
      q.x += vx * dt; q.y += vy * dt; q.life -= dt;
      if (q.life <= 0 || q.x < -10 || q.x > w + 10 || q.y < -10 || q.y > h + 10) {
        q.x = Math.random() * w; q.y = Math.random() * h; q.life = 3 + Math.random() * 5;
      }
      ctx.fillStyle = rgba(p[q.ci], 0.75);
      ctx.fillRect(q.x, q.y, v.mini ? 1.2 : 1.8 * v.intensity, v.mini ? 1.2 : 1.8 * v.intensity);
    }
    ctx.globalCompositeOperation = 'source-over';
  },
  move(v, x, y, down) {
    const s = v.state.flow; if (!s) return;
    const now = performance.now();
    const prev = s.touch;
    const dtm = prev ? Math.max(1, now - prev.at) / 1000 : 1;
    s.touch = { x, y, at: down || !prev ? now : prev.at, vx: prev ? (x - prev.x) / dtm * 0.15 : 0, vy: prev ? (y - prev.y) / dtm * 0.15 : 0 };
  },
  tap(v, x, y) { flow.move(v, x, y, true); },
};

// ---------- more abstract styles ----------

// Geometric shapes bloom out of the centre on every beat.
const bloom = (v, ctx, w, h, p, t, dt) => {
  const s = v.state.bloom ||= { shapes: [], next: 0 };
  ctx.fillStyle = rgba(shade(p[0], 0.06), v.mini ? 0.35 : 0.22);
  ctx.fillRect(0, 0, w, h);
  const c = v.center();
  const max = Math.hypot(w, h) * 0.6;
  const emit = (big) => {
    const types = ['ring', 'poly', 'star', 'poly', 'rect'];
    s.shapes.push({
      type: types[Math.floor(Math.random() * types.length)], sides: 3 + Math.floor(Math.random() * 5),
      r: c.r * 0.2, sp: max * (0.35 + Math.random() * 0.25) * (big ? 1.3 : 1), rot: Math.random() * TAU,
      vr: (Math.random() - 0.5) * 1.4, ci: Math.floor(Math.random() * 4), lw: (v.mini ? 1 : 2) + Math.random() * (v.mini ? 2 : 5) * v.intensity,
    });
  };
  if (v.onBeat) { emit(true); if (v.pulse > 0.8) emit(false); }
  else if (!v.hasBeat && v.playing) { s.next -= dt; if (s.next <= 0) { emit(false); s.next = 0.7 + Math.random() * 0.6; } }
  ctx.globalCompositeOperation = 'lighter';
  s.shapes = s.shapes.filter((sh) => {
    sh.r += sh.sp * dt; sh.rot += sh.vr * dt;
    const life = 1 - sh.r / max;
    if (life <= 0) return false;
    ctx.save();
    ctx.translate(c.x, c.y); ctx.rotate(sh.rot);
    ctx.strokeStyle = rgba(p[sh.ci], life * 0.9);
    ctx.lineWidth = sh.lw * (0.4 + life);
    ctx.beginPath();
    if (sh.type === 'ring') ctx.arc(0, 0, sh.r, 0, TAU);
    else if (sh.type === 'rect') ctx.rect(-sh.r, -sh.r, sh.r * 2, sh.r * 2);
    else {
      const n = sh.type === 'star' ? sh.sides * 2 : sh.sides;
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * TAU;
        const rr = sh.type === 'star' && i % 2 ? sh.r * 0.5 : sh.r;
        i ? ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
    }
    ctx.stroke();
    ctx.restore();
    return true;
  });
  const core = c.r * (0.25 + 0.35 * v.pulse + 0.05 * Math.sin(t * 2));
  const g = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, core * 2.5);
  g.addColorStop(0, rgba([255, 255, 255], 0.5 + 0.4 * v.pulse));
  g.addColorStop(0.25, rgba(p[0], 0.5));
  g.addColorStop(1, rgba(p[0], 0));
  ctx.fillStyle = g;
  ctx.fillRect(c.x - core * 2.5, c.y - core * 2.5, core * 5, core * 5);
  ctx.globalCompositeOperation = 'source-over';
};

// The album art folded into a turning kaleidoscope.
const kaleido = (v, ctx, w, h, p, t) => {
  const segs = 10;
  const cx = w / 2, cy = h * 0.45;
  const R = Math.hypot(w, h);
  const zoom = 1 + 0.25 * Math.sin(t * 0.19) + 0.3 * v.pulse;
  const size = Math.min(w, h) * 0.95 * zoom * v.intensity;
  ctx.fillStyle = rgba(shade(p[0], 0.15));
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < segs; i++) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(t * 0.12 + (i * TAU) / segs);
    if (i % 2) ctx.scale(1, -1);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, R, -TAU / segs / 2 - 0.005, TAU / segs / 2 + 0.005);
    ctx.closePath();
    ctx.clip();
    const ox = Math.sin(t * 0.31) * size * 0.25, oy = -size / 2 + Math.cos(t * 0.23) * size * 0.25;
    if (v.img) ctx.drawImage(v.img, ox, oy, size, size);
    else {
      const g = ctx.createLinearGradient(0, -size / 2, size, size / 2);
      g.addColorStop(0, rgba(p[1])); g.addColorStop(0.5, rgba(p[2])); g.addColorStop(1, rgba(p[3]));
      ctx.fillStyle = g; ctx.fillRect(0, -R, R, R * 2);
    }
    ctx.restore();
  }
  const vg = ctx.createRadialGradient(cx, cy, Math.min(w, h) * 0.2, cx, cy, Math.max(w, h) * 0.8);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.55)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, w, h);
};

// Lava lamp: blobs of colour that merge and split. Drag them around.
const lava = {
  draw(v, ctx, w, h, p, t, dt) {
    const gw = v.mini ? 44 : 84, gh = Math.max(20, Math.round(gw * h / w));
    const s = v.state.lava ||= { blobs: [], grab: null };
    if (!s.buf || s.buf.width !== gw || s.buf.height !== gh) {
      s.buf = document.createElement('canvas'); s.buf.width = gw; s.buf.height = gh;
      s.bctx = s.buf.getContext('2d'); s.img = s.bctx.createImageData(gw, gh);
    }
    while (s.blobs.length < 7) {
      s.blobs.push({ x: Math.random() * w, y: Math.random() * h, vx: (Math.random() - 0.5) * 40, vy: (Math.random() - 0.5) * 60, r: 0.12 + Math.random() * 0.1, ci: s.blobs.length % 4 });
    }
    const m = Math.min(w, h);
    for (const b of s.blobs) {
      if (b === s.grab?.blob) continue;
      b.vy += Math.sin(t * 0.4 + b.ci) * 12 * dt; // slow rise and fall
      b.x += b.vx * dt * v.energy; b.y += b.vy * dt * v.energy;
      const rr = b.r * m;
      if (b.x < rr * 0.3 || b.x > w - rr * 0.3) b.vx *= -1;
      if (b.y < rr * 0.3 || b.y > h - rr * 0.3) b.vy *= -1;
      b.x = Math.max(0, Math.min(w, b.x)); b.y = Math.max(0, Math.min(h, b.y));
    }
    const data = s.img.data;
    const sx = w / gw, sy = h / gh;
    const pulse = 1 + 0.18 * v.pulse;
    const bl = s.blobs.map((b) => ({ x: b.x, y: b.y, r2: (b.r * m * pulse * v.intensity) ** 2, c: p[b.ci] }));
    const bg = shade(p[0], 0.12);
    for (let gy = 0; gy < gh; gy++) {
      for (let gx = 0; gx < gw; gx++) {
        const x = gx * sx, y = gy * sy;
        let f = 0, r = 0, g = 0, bb = 0;
        for (const b of bl) {
          const d2 = (x - b.x) ** 2 + (y - b.y) ** 2 + 1;
          const k = b.r2 / d2;
          f += k; r += b.c[0] * k; g += b.c[1] * k; bb += b.c[2] * k;
        }
        const i = (gy * gw + gx) * 4;
        const inside = Math.min(1, Math.max(0, (f - 0.85) * 5));
        const glow = Math.min(1, f * 0.35) * 0.35;
        const a = Math.max(inside, glow);
        const light = inside ? 1 + 0.25 * Math.min(1, (f - 1) * 0.5) : 0.8;
        data[i] = bg[0] + ((r / f) * light - bg[0]) * a;
        data[i + 1] = bg[1] + ((g / f) * light - bg[1]) * a;
        data[i + 2] = bg[2] + ((bb / f) * light - bg[2]) * a;
        data[i + 3] = 255;
      }
    }
    s.bctx.putImageData(s.img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(s.buf, 0, 0, w, h);
  },
  down(v, x, y) {
    const s = v.state.lava; if (!s) return false;
    const m = Math.min(v.w, v.h);
    const blob = s.blobs.find((b) => Math.hypot(b.x - x, b.y - y) < b.r * m * 1.1);
    if (!blob) return false;
    s.grab = { blob, lx: x, ly: y, lt: performance.now() };
    return true;
  },
  move(v, x, y) {
    const g = v.state.lava?.grab; if (!g) return;
    const now = performance.now(), dts = Math.max(1, now - g.lt) / 1000;
    g.blob.vx = (x - g.lx) / dts * 0.5; g.blob.vy = (y - g.ly) / dts * 0.5;
    g.blob.x = x; g.blob.y = y; g.lx = x; g.ly = y; g.lt = now;
  },
  up(v) {
    const s = v.state.lava; if (!s?.grab) return;
    const b = s.grab.blob;
    b.vx = Math.max(-300, Math.min(300, b.vx)); b.vy = Math.max(-300, Math.min(300, b.vy));
    s.grab = null;
  },
};

// Paint glowing trails with your finger. Brushes wander on their own too.
const draw = {
  draw(v, ctx, w, h, p, t, dt) {
    const s = v.state.draw ||= {
      brushes: Array.from({ length: 3 }, (_, i) => ({ x: Math.random() * w, y: Math.random() * h, a: Math.random() * TAU, ci: i })),
      finger: null, ci: 0, dots: [],
    };
    ctx.fillStyle = rgba(shade(p[0], 0.05), v.mini ? 0.06 : 0.025);
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    const width = (v.mini ? 1.5 : 3) * v.intensity * (1 + 1.6 * v.pulse);
    for (const b of s.brushes) {
      const ox = b.x, oy = b.y;
      b.a += (Math.sin(t * 0.7 + b.ci * 2) + Math.sin(b.x * 0.01 + t * 0.2)) * dt * 1.4;
      const sp = (v.mini ? 30 : 90) * (0.3 + v.energy);
      b.x += Math.cos(b.a) * sp * dt; b.y += Math.sin(b.a) * sp * dt;
      if (b.x < 0 || b.x > w || b.y < 0 || b.y > h) { b.a += Math.PI; b.x = Math.max(0, Math.min(w, b.x)); b.y = Math.max(0, Math.min(h, b.y)); }
      stroke(ctx, ox, oy, b.x, b.y, p[b.ci], width);
    }
    s.dots = s.dots.filter((d) => {
      d.x += d.vx * dt; d.y += d.vy * dt; d.vx *= 0.96; d.vy *= 0.96; d.life -= dt;
      if (d.life <= 0) return false;
      ctx.fillStyle = rgba(p[d.ci], d.life);
      ctx.beginPath(); ctx.arc(d.x, d.y, 2.5, 0, TAU); ctx.fill();
      return true;
    });
    if (v.onBeat && !v.mini) for (const b of s.brushes) burst(s, b.x, b.y, 8);
    ctx.globalCompositeOperation = 'source-over';
  },
  down(v, x, y) { const s = v.state.draw; if (!s) return false; s.ci = (s.ci + 1) % 4; s.finger = { x, y }; return true; },
  move(v, x, y, down) {
    const s = v.state.draw; if (!s?.finger || !down) return;
    const w = 6 * v.intensity * (1 + v.pulse);
    v.ctx.globalCompositeOperation = 'lighter';
    stroke(v.ctx, s.finger.x, s.finger.y, x, y, v.palette[s.ci], w);
    v.ctx.globalCompositeOperation = 'source-over';
    s.finger = { x, y };
  },
  up(v) { const s = v.state.draw; if (s) s.finger = null; },
  tap(v, x, y) { const s = v.state.draw; if (s) burst(s, x, y, 26); },
};
function stroke(ctx, x0, y0, x1, y1, c, width) {
  ctx.strokeStyle = rgba(c, 0.12); ctx.lineWidth = width * 4;
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  ctx.strokeStyle = rgba(c, 0.9); ctx.lineWidth = width;
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
}
function burst(s, x, y, n) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU, sp = 60 + Math.random() * 260;
    s.dots.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.6 + Math.random() * 0.8, ci: Math.floor(Math.random() * 4) });
  }
}

// The cover breaks into shards when you tap it, then pulls itself back together.
const shatter = {
  draw(v, ctx, w, h, p, t, dt) {
    const n = v.mini ? 5 : 7;
    const s = v.state.shatter ||= {
      shards: Array.from({ length: n * n }, (_, k) => ({ i: k % n, j: Math.floor(k / n), x: 0, y: 0, vx: 0, vy: 0, a: 0, va: 0 })),
      idle: 0,
    };
    aura({ ...v, intensity: v.intensity * 0.5, pulse: v.pulse }, ctx, w, h, p, t);
    const c = v.center();
    const S = Math.min(w * 0.8, h * 0.5, c.r * 2.4);
    const cell = S / n;
    s.idle += dt;
    if (v.mini && s.idle > 3) { shatter.tap(v, c.x + (Math.random() - 0.5) * S * 0.5, c.y); }
    if (!v.mini && s.idle > 14 && v.playing) shatter.tap(v, c.x + (Math.random() - 0.5) * S * 0.6, c.y + (Math.random() - 0.5) * S * 0.6);
    for (const sh of s.shards) {
      if (v.onBeat) { sh.vx += (Math.random() - 0.5) * 120 * v.pulse; sh.vy += (Math.random() - 0.5) * 120 * v.pulse; sh.va += (Math.random() - 0.5) * 2 * v.pulse; }
      sh.vx += (-sh.x * 14 - sh.vx * 3.6) * dt;
      sh.vy += (-sh.y * 14 - sh.vy * 3.6) * dt;
      sh.va += (-sh.a * 14 - sh.va * 3.6) * dt;
      sh.x += sh.vx * dt; sh.y += sh.vy * dt; sh.a += sh.va * dt;
      const x = c.x - S / 2 + (sh.i + 0.5) * cell + sh.x;
      const y = c.y - S / 2 + (sh.j + 0.5) * cell + sh.y;
      ctx.save();
      ctx.translate(x, y); ctx.rotate(sh.a);
      const cw = cell - (v.mini ? 0.5 : 1);
      if (v.img) {
        const sw = v.img.width / n, shh = v.img.height / n;
        ctx.drawImage(v.img, sh.i * sw, sh.j * shh, sw, shh, -cw / 2, -cw / 2, cw, cw);
      } else { ctx.fillStyle = rgba(p[(sh.i + sh.j) % 4]); ctx.fillRect(-cw / 2, -cw / 2, cw, cw); }
      ctx.restore();
    }
  },
  tap(v, x, y) {
    const s = v.state.shatter; if (!s) return;
    s.idle = 0;
    const c = v.center();
    const n = Math.sqrt(s.shards.length);
    const S = Math.min(v.w * 0.8, v.h * 0.5, c.r * 2.4), cell = S / n;
    for (const sh of s.shards) {
      const sx = c.x - S / 2 + (sh.i + 0.5) * cell, sy = c.y - S / 2 + (sh.j + 0.5) * cell;
      const dx = sx - x, dy = sy - y, d = Math.hypot(dx, dy) + 1;
      const force = (v.mini ? 260 : 900) * v.intensity * (0.6 + Math.random() * 0.6) * Math.max(0.3, 1 - d / (S * 1.5));
      sh.vx += (dx / d) * force; sh.vy += (dy / d) * force; sh.va += (Math.random() - 0.5) * 14;
    }
  },
};

// Tilt your phone (or move the mouse) and layers of shapes slide at different depths.
const tilt = {
  draw(v, ctx, w, h, p, t, dt) {
    const s = v.state.tilt ||= (() => {
      const st = {
        tx: 0, ty: 0, gx: 0, gy: 0,
        shapes: Array.from({ length: v.mini ? 14 : 34 }, () => ({
          x: Math.random(), y: Math.random(), z: 0.2 + Math.random() * 1.4, size: 0.03 + Math.random() * 0.1,
          kind: Math.floor(Math.random() * 4), rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 0.6, ci: Math.floor(Math.random() * 4),
        })).sort((a, b) => a.z - b.z),
      };
      if (!v.mini) {
        const onTilt = (e) => {
          if (e.gamma == null) return;
          st.gx = Math.max(-1, Math.min(1, e.gamma / 30));
          st.gy = Math.max(-1, Math.min(1, (e.beta - 45) / 30));
          st.sensor = true;
        };
        window.addEventListener('deviceorientation', onTilt);
        v.cleanups.push(() => window.removeEventListener('deviceorientation', onTilt));
      }
      return st;
    })();
    if (v.mini) { s.gx = Math.sin(t * 0.8); s.gy = Math.cos(t * 0.6); }
    s.tx += (s.gx - s.tx) * Math.min(1, dt * 4);
    s.ty += (s.gy - s.ty) * Math.min(1, dt * 4);
    background(ctx, w, h, p, 0.16);
    const m = Math.min(w, h), shift = m * 0.12;
    const c = v.center();
    let cardDrawn = false;
    for (const sh of s.shapes) {
      if (!cardDrawn && sh.z > 1) { drawTiltCard(); cardDrawn = true; }
      sh.rot += sh.vr * dt;
      const x = sh.x * w + s.tx * shift * sh.z, y = sh.y * h + s.ty * shift * sh.z;
      const r = sh.size * m * sh.z * (1 + 0.25 * v.pulse * sh.z) * v.intensity;
      ctx.save();
      ctx.translate(x, y); ctx.rotate(sh.rot);
      ctx.globalAlpha = Math.min(0.9, 0.25 + sh.z * 0.35);
      ctx.fillStyle = rgba(p[sh.ci], 0.85);
      ctx.strokeStyle = rgba(p[sh.ci], 0.95);
      ctx.lineWidth = Math.max(1.5, r * 0.12);
      ctx.beginPath();
      if (sh.kind === 0) { ctx.arc(0, 0, r, 0, TAU); ctx.fill(); }
      else if (sh.kind === 1) { ctx.arc(0, 0, r, 0, TAU); ctx.stroke(); }
      else if (sh.kind === 2) { ctx.rect(-r, -r, r * 2, r * 2); ctx.stroke(); }
      else { ctx.moveTo(0, -r); ctx.lineTo(r * 0.87, r * 0.5); ctx.lineTo(-r * 0.87, r * 0.5); ctx.closePath(); ctx.fill(); }
      ctx.restore();
    }
    if (!cardDrawn) drawTiltCard();
    function drawTiltCard() {
      const size = c.r * 1.7 * (1 + 0.06 * v.pulse);
      drawCard(v, ctx, c.x + s.tx * shift, c.y + s.ty * shift, size, s.tx * 0.12);
    }
  },
  move(v, x, y) {
    const s = v.state.tilt;
    if (!s || s.sensor) return;
    s.gx = (x / v.w - 0.5) * 2; s.gy = (y / v.h - 0.5) * 2;
  },
  tap(v) {
    // iPhone asks permission for motion the first time you tap.
    const s = v.state.tilt;
    const D = window.DeviceOrientationEvent;
    if (s && !s.asked && D && typeof D.requestPermission === 'function') { s.asked = true; D.requestPermission().catch(() => {}); }
  },
};

export const STYLES = {
  drift: { label: 'Drift', group: 'cover', ownsArt: true, draw: drift, note: 'The cover glides through silk ribbons, leaving echoes' },
  cover: { label: 'Cover', group: 'cover', ownsArt: true, draw: cover, note: 'The album art is the background' },
  haze: { label: 'Haze', group: 'cover', draw: haze, note: 'A soft blur of the album art' },
  vinyl: { label: 'Vinyl', group: 'cover', ownsArt: true, draw: vinyl },
  mosaic: { label: 'Mosaic', group: 'cover', ownsArt: true, draw: mosaic },
  kaleido: { label: 'Kaleido', group: 'cover', ownsArt: true, draw: kaleido, note: 'The album art folded into a turning kaleidoscope' },
  bloom: { label: 'Bloom', group: 'ambient', draw: bloom, note: 'Shapes burst from the centre on every beat' },
  aura: { label: 'Aura', group: 'ambient', draw: aura },
  waves: { label: 'Waves', group: 'ambient', draw: waves },
  warp: { label: 'Warp', group: 'ambient', draw: warp },
  orbit: { label: 'Orbit', group: 'ambient', draw: orbit },
  pulse: { label: 'Pulse', group: 'ambient', draw: pulse },
  minimal: { label: 'Minimal', group: 'ambient', draw: minimal },
  float: { label: 'Float', group: 'interactive', ownsArt: true, ...float, note: 'Grab the cover and fling it' },
  ripple: { label: 'Ripple', group: 'interactive', ...ripple, note: 'Tap or drag to make ripples' },
  flow: { label: 'Flow', group: 'interactive', ...flow, note: 'Drag to stir the current' },
  lava: { label: 'Lava', group: 'interactive', ...lava, note: 'Drag the blobs; they merge and split' },
  draw: { label: 'Draw', group: 'interactive', ...draw, note: 'Paint glowing trails with your finger' },
  shatter: { label: 'Shatter', group: 'interactive', ownsArt: true, ...shatter, note: 'Tap the cover to break it apart' },
  tilt: { label: 'Tilt', group: 'interactive', ownsArt: true, ...tilt, note: 'Tilt your phone to move the layers' },
};
/** Mood: a layer on top of any look. speed/intensity multiply, brightness 0.5–1.4, warmth -1 (cool) … 1 (warm). */
export const NEUTRAL_MOOD = { speed: 1, intensity: 1, brightness: 1, warmth: 0, beat: 1 };
export const MOODS = {
  chill: { label: 'Chill', speed: 0.55, intensity: 0.8, brightness: 0.9, warmth: 0.3, beat: 0.6 },
  focus: { label: 'Focus', speed: 0.35, intensity: 0.55, brightness: 0.78, warmth: -0.2, beat: 0.3 },
  hype: { label: 'Hype', speed: 1.9, intensity: 1.5, brightness: 1.12, warmth: 0.15, beat: 1.5 },
  dreamy: { label: 'Dreamy', speed: 0.7, intensity: 1.25, brightness: 1.05, warmth: -0.5, beat: 0.8 },
  night: { label: 'Late night', speed: 0.5, intensity: 0.7, brightness: 0.62, warmth: -0.1, beat: 0.5 },
};
const WARM = [255, 140, 60], COOL = [70, 140, 255];

export const GROUPS = [['cover', 'Album cover'], ['ambient', 'Ambient'], ['interactive', 'Interactive']];

/** A "look" = a style plus how it's tuned. */
export function defaultLook(style = 'drift') {
  const st = STYLES[style] || STYLES.drift;
  return {
    id: 'builtin:' + style, name: st.label, style, colors: 'album', speed: 1, intensity: 1,
    cover: st.ownsArt ? 'hidden' : st.group === 'interactive' ? 'small' : 'large', controls: 'auto',
  };
}

export class Visualizer {
  constructor(canvas, { mini = false, look } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.mini = mini;
    this.albumPalette = DEFAULT_PALETTE;
    this.palette = DEFAULT_PALETTE.map((c) => [...c]);
    this.target = DEFAULT_PALETTE;
    this.mood = { ...NEUTRAL_MOOD };
    this.beat = mini ? { bpm: 112, offset: 0 } : null; // {bpm, offset} once known
    this.songMs = 0;
    this.kickEnv = 0;
    this.pulse = 0;      // 0…1, peaks on each beat
    this.onBeat = false; // true for the one frame a beat lands
    this.lastPhase = 0;
    this.cleanups = [];
    this.playing = !!mini;
    this.energy = mini ? 1 : 0.3;
    this.t = Math.random() * 100;
    this.spin = 0;
    this.progress = 0;
    this.img = null;
    this.tiny = null;
    this.anchor = null; // {x, y, r}: where the player's own album art sits
    this.state = {};
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.setLook(look || defaultLook());
    this.resize();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    this.last = performance.now();
    this.frame = this.frame.bind(this);
    this.raf = requestAnimationFrame(this.frame);
  }

  get style() { return STYLES[this.look.style] || STYLES.drift; }
  get speed() { return (this.look.speed ?? 1) * this.mood.speed; }
  get intensity() { return (this.look.intensity ?? 1) * this.mood.intensity; }

  setMood(m) {
    this.mood = { ...NEUTRAL_MOOD, ...m };
    this.retarget();
    const b = this.mood.brightness;
    this.canvas.style.filter = Math.abs(b - 1) < 0.01 ? '' : `brightness(${b}) saturate(${0.85 + b * 0.15})`;
  }
  /** Target colours = look colours (or album colours), tinted warmer/cooler by the mood. */
  retarget() {
    const base = Array.isArray(this.look.colors) ? this.look.colors.map(hexToRgb) : this.albumPalette;
    const w = this.mood.warmth || 0;
    const tint = w > 0 ? WARM : COOL, k = Math.abs(w) * 0.45;
    this.target = base.map((c) => c.map((v, i) => v + (tint[i] - v) * k));
  }

  resize() {
    const dpr = this.mini ? 1 : Math.min(devicePixelRatio || 1, 2);
    this.w = this.canvas.clientWidth || 300;
    this.h = this.canvas.clientHeight || 300;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.ctx.fillStyle = rgba(shade(this.palette[0], 0.12));
    this.ctx.fillRect(0, 0, this.w, this.h);
  }

  setLook(look) {
    const styleChanged = !this.look || this.look.style !== look.style;
    this.look = { ...defaultLook(look.style), ...look };
    this.retarget();
    if (styleChanged) { this.cleanups.splice(0).forEach((f) => f()); this.state = {}; if (this.w) this.resize(); }
  }
  setAlbumPalette(p) {
    this.albumPalette = p;
    this.retarget();
  }
  setPlaying(p) { this.playing = p; }
  setBeat(b) { this.beat = b && b.bpm ? b : null; }
  setSongMs(ms) { this.songMs = ms; }
  /** A live hit (from the microphone). */
  kick(strength = 1) { this.kickEnv = Math.max(this.kickEnv, strength); this.kicked = true; }
  get hasBeat() { return !!this.beat || this.kickEnv > 0.05; }
  setProgress(f) { this.progress = Math.max(0, Math.min(1, f || 0)); }
  async setImage(url) {
    if (!url) { this.img = this.tiny = null; return; }
    try { this.useImage(await loadImage(url)); } catch { this.img = this.tiny = null; }
  }
  useImage(img) {
    this.img = img;
    if (!img) { this.tiny = null; return; }
    const c = document.createElement('canvas');
    c.width = c.height = 20;
    c.getContext('2d').drawImage(img, 0, 0, 20, 20);
    this.tiny = c;
  }

  // Pointer input, in CSS pixels relative to the canvas.
  pointerDown(x, y) { return !!this.style.down?.(this, x, y); }
  pointerMove(x, y, down) { this.style.move?.(this, x, y, down); }
  pointerUp(x, y) { this.style.up?.(this, x, y); }
  tap(x, y) { this.style.tap?.(this, x, y); }

  frame(now) {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.energy += ((this.playing ? 1 : 0.18) - this.energy) * Math.min(1, dt * 2.5);
    const sp = (this.reduced ? 0.25 : 1) * this.speed;
    this.t += dt * this.energy * sp;
    this.spin += dt * this.energy * sp * 3.49; // 33⅓ rpm
    if (this.mini) { this.progress = (this.t * 0.05) % 1; this.songMs = now; }
    // Beat: from the saved tempo (synced to the song position) and/or live mic hits.
    this.kickEnv *= Math.pow(0.004, dt);
    let tempoEnv = 0;
    this.onBeat = !!this.kicked;
    this.kicked = false;
    if (this.beat && this.playing) {
      const period = 60000 / this.beat.bpm;
      const ph = ((((this.songMs - this.beat.offset) % period) + period) % period) / period;
      tempoEnv = Math.exp(-ph * 7);
      if (ph < this.lastPhase - 0.5) this.onBeat = true;
      this.lastPhase = ph;
    }
    this.pulse = Math.min(1.2, Math.max(this.kickEnv, tempoEnv)) * (this.mood.beat ?? 1) * (this.reduced ? 0.3 : 1);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
      this.palette[i][j] += (this.target[i][j] - this.palette[i][j]) * Math.min(1, dt * 1.5);
    }
    if (document.visibilityState === 'visible') {
      this.style.draw(this, this.ctx, this.w, this.h, this.palette, this.t, dt * sp);
    }
    this.raf = requestAnimationFrame(this.frame);
  }

  center() {
    return this.anchor || { x: this.w / 2, y: this.h * 0.42, r: Math.min(this.w, this.h) * 0.28 };
  }

  destroy() {
    this.cleanups.splice(0).forEach((f) => f());
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
  }
}
