// Finding a song's beat. Spotify no longer gives new apps tempo data, so Encore learns it:
// - Tap: tap along a few times.
// - Listen: the microphone hears the music for a few seconds and works the beat out.
// Either way the result is a tempo (BPM) plus where the beats fall in the song.

/** Returns a function to call on each tap with the song position (ms). */
export function tapTempo() {
  const taps = [];
  return (songMs) => {
    const now = performance.now();
    if (taps.length && now - taps[taps.length - 1].t > 2200) taps.length = 0;
    taps.push({ t: now, song: songMs });
    if (taps.length > 12) taps.shift();
    if (taps.length < 4) return { count: taps.length };
    const gaps = taps.slice(1).map((x, i) => x.t - taps[i].t);
    const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    const bpm = Math.round((60000 / avg) * 10) / 10;
    const period = 60000 / bpm;
    return { count: taps.length, bpm, offset: ((songMs % period) + period) % period };
  };
}

/**
 * Listens through the microphone for `seconds` and estimates the beat.
 * onKick(strength) fires on each detected hit so the visuals can react live.
 * Resolves to {bpm, offset, confidence} or null if it couldn't find a steady beat.
 */
export async function listenForBeat({ seconds = 12, getSongMs, onKick, onProgress, signal } = {}) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  const AC = window.AudioContext || window.webkitAudioContext;
  const ac = new AC();
  const src = ac.createMediaStreamSource(stream);
  const lowpass = ac.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.value = 160; // kick drum and bass
  const analyser = ac.createAnalyser();
  analyser.fftSize = 1024;
  src.connect(lowpass);
  lowpass.connect(analyser);
  const buf = new Float32Array(analyser.fftSize);
  const onsets = [];
  let avg = 0, last = 0;
  const start = performance.now();

  const stop = () => { stream.getTracks().forEach((t) => t.stop()); ac.close().catch(() => {}); };
  return new Promise((resolve) => {
    const iv = setInterval(() => {
      if (signal?.aborted) { clearInterval(iv); stop(); resolve(null); return; }
      analyser.getFloatTimeDomainData(buf);
      let e = 0;
      for (const x of buf) e += x * x;
      e = Math.sqrt(e / buf.length);
      const now = performance.now();
      avg = avg ? avg * 0.94 + e * 0.06 : e;
      if (e > avg * 1.4 && e > 0.004 && now - last > 270) {
        last = now;
        onsets.push({ t: now, song: getSongMs?.() });
        onKick?.(Math.min(1, (e / avg - 1) * 1.2));
      }
      onProgress?.(Math.min(1, (now - start) / (seconds * 1000)), onsets.length);
      if (now - start > seconds * 1000) { clearInterval(iv); stop(); resolve(estimate(onsets)); }
    }, 16);
  });
}

function estimate(onsets) {
  if (onsets.length < 8) return null;
  const hist = new Map();
  const add = (k, v) => hist.set(k, (hist.get(k) || 0) + v);
  for (let i = 0; i < onsets.length; i++) {
    for (let j = i + 1; j < Math.min(onsets.length, i + 5); j++) {
      let bpm = 60000 / (onsets[j].t - onsets[i].t);
      while (bpm < 70) bpm *= 2;
      while (bpm > 180) bpm /= 2;
      const k = Math.round(bpm);
      add(k, 1); add(k - 1, 0.5); add(k + 1, 0.5);
    }
  }
  const [bpm, score] = [...hist].sort((a, b) => b[1] - a[1])[0];
  const period = 60000 / bpm;
  // Where the beats fall: circular average of hit positions within one beat.
  let sx = 0, sy = 0;
  for (const o of onsets) {
    if (o.song == null) continue;
    const a = ((o.song % period) / period) * Math.PI * 2;
    sx += Math.cos(a); sy += Math.sin(a);
  }
  const offset = (((Math.atan2(sy, sx) / (Math.PI * 2)) + 1) % 1) * period;
  return { bpm, offset, confidence: Math.min(1, score / onsets.length) };
}
