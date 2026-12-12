// Animated backgrounds for the player. Colours come from the album art.
// Spotify no longer gives new apps audio analysis, so these move with play/pause
// and the song's palette rather than the actual beat.

export const THEMES = [
  ['aura', 'Aura'],
  ['waves', 'Waves'],
  ['orbit', 'Orbit'],
  ['vinyl', 'Vinyl'],
  ['pulse', 'Pulse'],
  ['minimal', 'Minimal'],
];

const DEFAULT_PALETTE = [[139, 108, 255], [255, 122, 89], [62, 140, 255], [255, 92, 170]];
const TAU = Math.PI * 2;

export function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

function rgbToHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  return [s, l];
}

/** Picks four vivid, distinct colours from an image. */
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
      const [s, l] = rgbToHsl(rgb);
      const score = b.n * (0.15 + s) * (1 - Math.abs(l - 0.5) * 1.4);
      return { rgb, score };
    }).sort((a, b) => b.score - a.score);
    const picked = [];
    for (const { rgb } of scored) {
      if (picked.every((p) => Math.hypot(p[0] - rgb[0], p[1] - rgb[1], p[2] - rgb[2]) > 70)) picked.push(rgb);
      if (picked.length === 4) break;
    }
    while (picked.length < 4) picked.push(DEFAULT_PALETTE[picked.length]);
    return picked.map(liftDark);
  } catch {
    return DEFAULT_PALETTE;
  }
}
function liftDark(rgb) {
  const [, l] = rgbToHsl(rgb);
  if (l >= 0.3) return rgb;
  const k = 0.3 / Math.max(l, 0.05);
  return rgb.map((v) => Math.min(255, v * k + 20));
}

const rgba = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const shade = (c, f) => c.map((v) => v * f);

export class Visualizer {
  constructor(canvas, { mini = false, theme = 'aura' } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.mini = mini;
    this.theme = theme;
    this.palette = DEFAULT_PALETTE.map((c) => [...c]);
    this.target = DEFAULT_PALETTE;
    this.playing = !!mini;
    this.energy = mini ? 1 : 0.3;
    this.t = Math.random() * 100;
    this.spin = 0;
    this.img = null;
    this.anchor = null; // {x, y, r} in CSS pixels: where album art sits
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.particles = Array.from({ length: mini ? 45 : 160 }, () => ({
      r: 0.08 + Math.random() * 0.45, a: Math.random() * TAU, s: (0.15 + Math.random() * 0.5) * (Math.random() < 0.5 ? -1 : 1),
      size: 0.6 + Math.random() * 2.2, ci: Math.floor(Math.random() * 4),
    }));
    this.resize();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    this.last = performance.now();
    this.frame = this.frame.bind(this);
    this.raf = requestAnimationFrame(this.frame);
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

  setTheme(t) { this.theme = t; this.resize(); }
  setPlaying(p) { this.playing = p; }
  setPalette(p) { this.target = p; }
  async setImage(url) {
    if (!url) { this.img = null; return; }
    try { this.img = await loadImage(url); } catch { this.img = null; }
  }

  frame(now) {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.energy += ((this.playing ? 1 : 0.18) - this.energy) * Math.min(1, dt * 2.5);
    const speed = this.reduced ? 0.25 : 1;
    this.t += dt * this.energy * speed;
    this.spin += dt * this.energy * speed * 3.49; // 33⅓ rpm
    for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
      this.palette[i][j] += (this.target[i][j] - this.palette[i][j]) * Math.min(1, dt * 1.5);
    }
    if (document.visibilityState === 'visible') {
      const draw = this[this.theme] || this.aura;
      draw.call(this, this.ctx, this.w, this.h, this.palette, this.t, dt * speed);
    }
    this.raf = requestAnimationFrame(this.frame);
  }

  center() {
    const a = this.anchor;
    return a ? a : { x: this.w / 2, y: this.h * 0.45, r: Math.min(this.w, this.h) * 0.28 };
  }

  background(ctx, w, h, p, f = 0.14) {
    const g = ctx.createLinearGradient(0, 0, w * 0.3, h);
    g.addColorStop(0, rgba(shade(p[0], f * 1.3)));
    g.addColorStop(1, rgba(shade(p[1], f * 0.5)));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  aura(ctx, w, h, p, t) {
    this.background(ctx, w, h, p, 0.2);
    ctx.globalCompositeOperation = 'lighter';
    const big = Math.max(w, h);
    for (let i = 0; i < 5; i++) {
      const x = w * (0.5 + 0.38 * Math.sin(t * 0.21 * (1 + i * 0.37) + i * 1.7));
      const y = h * (0.5 + 0.38 * Math.cos(t * 0.17 * (1 + i * 0.29) + i * 2.3));
      const r = big * (0.38 + 0.12 * Math.sin(t * 0.5 + i));
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, rgba(p[i % 4], 0.42 * (0.6 + 0.4 * this.energy)));
      g.addColorStop(1, rgba(p[i % 4], 0));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  waves(ctx, w, h, p, t) {
    this.background(ctx, w, h, p, 0.16);
    const layers = 5;
    for (let i = 0; i < layers; i++) {
      const base = h * (0.42 + i * 0.1);
      const amp = h * (0.05 + 0.03 * i) * (0.4 + 0.6 * this.energy);
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w + 8; x += 8) {
        const y = base
          + Math.sin(x * 0.005 * (1 + i * 0.35) + t * (1.1 + i * 0.25) + i) * amp
          + Math.sin(x * 0.013 - t * 1.7 + i * 2) * amp * 0.35;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      const g = ctx.createLinearGradient(0, base - amp, 0, h);
      g.addColorStop(0, rgba(p[i % 4], 0.55));
      g.addColorStop(1, rgba(shade(p[i % 4], 0.3), 0.2));
      ctx.fillStyle = g;
      ctx.fill();
    }
  }

  orbit(ctx, w, h, p, t, dt) {
    ctx.fillStyle = rgba(shade(p[0], 0.08), this.mini ? 0.35 : 0.16);
    ctx.fillRect(0, 0, w, h);
    const c = this.center();
    const R = Math.max(w, h) * 0.75;
    ctx.globalCompositeOperation = 'lighter';
    for (const pt of this.particles) {
      pt.a += pt.s * dt * this.energy * (1.4 - pt.r);
      const r = pt.r * R + Math.sin(t * 2 + pt.a * 3) * 6;
      const x = c.x + Math.cos(pt.a) * r;
      const y = c.y + Math.sin(pt.a) * r * 0.85;
      ctx.fillStyle = rgba(p[pt.ci], 0.85);
      ctx.beginPath();
      ctx.arc(x, y, pt.size * (this.mini ? 0.7 : 1), 0, TAU);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  vinyl(ctx, w, h, p) {
    const c = this.center();
    const g = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, Math.max(w, h));
    g.addColorStop(0, rgba(shade(p[0], 0.55)));
    g.addColorStop(1, rgba(shade(p[1], 0.1)));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const R = c.r * 1.12;
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.shadowColor = 'rgba(0,0,0,.55)';
    ctx.shadowBlur = this.mini ? 8 : 40;
    ctx.fillStyle = '#0b0b0d';
    ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.rotate(this.spin);
    ctx.lineWidth = 1;
    for (let r = R * 0.4; r < R * 0.97; r += this.mini ? 3 : 2.2) {
      ctx.strokeStyle = `rgba(255,255,255,${0.025 + 0.03 * Math.abs(Math.sin(r * 0.7))})`;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.stroke();
    }
    // light sheen
    const sheen = ctx.createLinearGradient(-R, -R, R, R);
    sheen.addColorStop(0.35, 'rgba(255,255,255,0)');
    sheen.addColorStop(0.5, 'rgba(255,255,255,0.07)');
    sheen.addColorStop(0.65, 'rgba(255,255,255,0)');
    ctx.rotate(-this.spin);
    ctx.fillStyle = sheen;
    ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.fill();
    ctx.rotate(this.spin);
    // label with album art
    const L = R * 0.36;
    ctx.save();
    ctx.beginPath(); ctx.arc(0, 0, L, 0, TAU); ctx.clip();
    if (this.img) ctx.drawImage(this.img, -L, -L, L * 2, L * 2);
    else { ctx.fillStyle = rgba(p[0]); ctx.fillRect(-L, -L, L * 2, L * 2); }
    ctx.restore();
    ctx.fillStyle = '#0b0b0d';
    ctx.beginPath(); ctx.arc(0, 0, Math.max(2, R * 0.025), 0, TAU); ctx.fill();
    ctx.restore();
  }

  pulse(ctx, w, h, p, t) {
    this.background(ctx, w, h, p, 0.18);
    const c = this.center();
    const n = this.mini ? 36 : 96;
    const inner = c.r * 1.08;
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.lineCap = 'round';
    ctx.lineWidth = this.mini ? 2 : Math.max(2.5, inner * 0.022);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU - Math.PI / 2;
      const v = 0.5 + 0.5 * Math.sin(t * 3.1 + i * 0.45) * Math.sin(t * 1.7 + i * 0.13) + 0.25 * Math.sin(t * 5.3 + i * 1.9);
      const len = inner * (0.06 + 0.32 * Math.max(0, v) * this.energy);
      ctx.strokeStyle = rgba(p[i % 4], 0.9);
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
      ctx.lineTo(Math.cos(a) * (inner + len), Math.sin(a) * (inner + len));
      ctx.stroke();
    }
    const glow = ctx.createRadialGradient(0, 0, inner * 0.6, 0, 0, inner * 2.2);
    glow.addColorStop(0, rgba(p[0], 0.25 * this.energy));
    glow.addColorStop(1, rgba(p[0], 0));
    ctx.fillStyle = glow;
    ctx.fillRect(-w, -h, w * 2, h * 2);
    ctx.restore();
  }

  minimal(ctx, w, h, p, t) {
    const g = ctx.createLinearGradient(0, 0, w * (0.5 + 0.2 * Math.sin(t * 0.2)), h);
    g.addColorStop(0, rgba(shade(p[0], 0.7)));
    g.addColorStop(1, rgba(shade(p[0], 0.12)));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
  }
}
