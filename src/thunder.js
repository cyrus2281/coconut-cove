// The sound of a lightning strike, built the way the sound is actually made.
//
// A stroke heats a crooked channel kilometres long. Every segment of it
// explodes at once, but each segment is a different distance away, so what
// reaches you is one shock front followed by a long, ragged queue of late
// arrivals — smeared further by reflections off cloud, ground and terrain,
// and darkened by the air itself, which eats treble far faster than bass.
//
//   1. crack     the shock front: fast, torn, bright
//   2. crackle   branch and leader discharges sizzling around it
//   3. boom      the low chest hit of the near channel
//   4. roll      irregular sub-claps from farther channel segments
//   5. rumble    the long random-walk tail, sinking toward 60 Hz
//   6. air+space one lowpass for distance, one convolver for the sky
//
// audio.js owns when a strike lands and which way it is panned; this file
// owns what it sounds like. It is handed `dist` — 0 for a bolt overhead, 1
// for one miles off — worked out from where the bolt actually fell, and rolls
// a fresh channel shape under it, so no two strikes are the same.

const R = (a, b) => a + Math.random() * (b - a);

// Several megabytes of noise, identical for every strike: built once and held
// for as long as the audio context that owns them lives.
let CACHE = null;
function cache(ctx) {
  if (!CACHE || CACHE.ctx !== ctx) CACHE = { ctx };
  return CACHE;
}

// Brown noise: -6 dB/oct. The whole low end of thunder lives here.
function brown(ctx) {
  const c = cache(ctx);
  if (c.brown) return c.brown;
  const sr = ctx.sampleRate, n = Math.floor(sr * 10);
  const b = ctx.createBuffer(2, n, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    let last = 0, peak = 0;
    for (let i = 0; i < n; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      d[i] = last;
      const a = Math.abs(last);
      if (a > peak) peak = a;
    }
    const g = 0.95 / (peak || 1);
    for (let i = 0; i < n; i++) d[i] *= g;
  }
  return (c.brown = b);
}

// White noise for the shock front and the sizzle.
function white(ctx) {
  const c = cache(ctx);
  if (c.white) return c.white;
  const sr = ctx.sampleRate, n = Math.floor(sr * 4);
  const b = ctx.createBuffer(2, n, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * 0.9;
  }
  return (c.white = b);
}

// Impulse response: a diffuse tail that darkens as it decays, plus sparse
// early reflections — the slap off hillsides and buildings.
function ir(ctx) {
  const c = cache(ctx);
  if (c.ir) return c.ir;
  const sr = ctx.sampleRate, n = Math.floor(sr * 4.5);
  const b = ctx.createBuffer(2, n, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const a = 0.28 - 0.24 * Math.min(1, t / 3);   // tail gets darker
      lp += a * ((Math.random() * 2 - 1) - lp);
      d[i] = lp * Math.exp(-t * 1.35) * (1 - Math.exp(-t * 14));
    }
    for (let k = 0; k < 16; k++) {                  // early reflections
      const at = 0.02 + Math.random() * 1.1;
      const idx = Math.floor(sr * at);
      if (idx < n) d[idx] += (Math.random() * 2 - 1) * 0.5 * Math.exp(-at * 1.2);
    }
  }
  return (c.ir = b);
}

// tanh curve: soft knee, hard ceiling at 1. Thunder is loud enough to
// compress the air; this is that, and it keeps us under the meter line.
function softCurve(ctx) {
  const c = cache(ctx);
  if (c.curve) return c.curve;
  const n = 4096, curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(1.9 * x) / Math.tanh(1.9);
  }
  return (c.curve = curve);
}

function loopSrc(ctx, buf, rate) {
  const s = ctx.createBufferSource();
  s.buffer = buf;
  s.loop = true;
  s.playbackRate.value = rate || 1;
  return s;
}

// Generating the beds is tens of milliseconds of noise, and the frame a bolt
// lands on is the worst one in the run to spend it. weather.js calls this as
// the sky turns thundery, minutes ahead of the first strike. A no-op after.
export function primeThunder(ctx) {
  const c = cache(ctx);
  if (c.ready) return;
  brown(ctx);
  white(ctx);
  ir(ctx);
  softCurve(ctx);
  c.ready = true;
}

// One strike, into `out`. `at` is when it lands (the sound has already spent
// its seconds crossing the water by then), `dist` how far off it read, `amp`
// how hard it hit.
export function thunderStrike(ctx, out, opts = {}) {
  const amp = opts.amp ?? 1;
  const t0 = opts.at ?? ctx.currentTime + 0.04;
  const dist = Math.min(Math.max(opts.dist ?? R(0.05, 0.62), 0), 0.95);
  const near = 1 - dist;
  const W = white(ctx), B = brown(ctx);

  // --- the sky: dry + convolved, then air absorption, then the ceiling
  const hp = ctx.createBiquadFilter();          // nothing subsonic escapes
  hp.type = 'highpass';
  hp.frequency.value = 24;
  const air = ctx.createBiquadFilter();
  air.type = 'lowpass';
  air.frequency.value = 500 + 15000 * Math.pow(near, 2.2);
  air.Q.value = 0.4;
  const shaper = ctx.createWaveShaper();
  shaper.curve = softCurve(ctx);
  shaper.oversample = '4x';
  const level = ctx.createGain();
  level.gain.value = 0.28 * amp;
  hp.connect(air).connect(shaper).connect(level).connect(out);

  const dry = ctx.createGain();
  dry.gain.value = 0.85;
  const conv = ctx.createConvolver();
  conv.buffer = ir(ctx);
  const wet = ctx.createGain();
  wet.gain.value = 0.32 + 0.4 * dist;
  dry.connect(hp);
  conv.connect(wet).connect(hp);
  const mix = (node, send) => {
    node.connect(dry);
    const s = ctx.createGain();
    s.gain.value = send;
    node.connect(s).connect(conv);
  };

  // --- 1. the shock front
  {
    const dur = 0.18 + 0.5 * dist;
    const s = loopSrc(ctx, W, R(0.9, 1.1));
    const cut = ctx.createBiquadFilter();
    cut.type = 'highpass';
    cut.frequency.value = 180;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 0.55;
    const f0 = 900 + 3800 * near, f1 = 200 + 480 * near;
    bp.frequency.setValueAtTime(f0, t0);
    bp.frequency.exponentialRampToValueAtTime(f1, t0 + dur * 1.6);
    const g = ctx.createGain();
    g.gain.value = 0;
    s.connect(cut).connect(bp).connect(g);
    mix(g, 0.35 + 0.5 * dist);
    const pk = 0.95 * near + 0.12;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(pk, t0 + 0.004 + 0.02 * dist);
    g.gain.exponentialRampToValueAtTime(pk * 0.25, t0 + 0.09);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur + 0.5);
    s.start(t0, R(0, 3));
    s.stop(t0 + dur + 0.8);
  }

  // --- 2. branch discharges: the sizzle riding on the front
  const sparks = Math.round(5 + 15 * near);
  for (let i = 0; i < sparks; i++) {
    const at = t0 + Math.pow(Math.random(), 1.6) * 0.42;
    const d = R(0.004, 0.032);
    const s = loopSrc(ctx, W, R(0.8, 1.3));
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = R(1100, 7200) * (0.35 + 0.65 * near);
    bp.Q.value = R(0.8, 3.2);
    const g = ctx.createGain();
    g.gain.value = 0;
    s.connect(bp).connect(g);
    mix(g, 0.4);
    const pk = R(0.05, 0.5) * near;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(pk, at + 0.0012);
    g.gain.exponentialRampToValueAtTime(0.0005, at + d);
    s.start(at, R(0, 3));
    s.stop(at + d + 0.05);
  }

  // --- 3. the boom you feel in the sternum
  {
    const at = t0 + 0.008 + dist * 0.06;
    const s = loopSrc(ctx, B, 1);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 1.2;
    lp.frequency.setValueAtTime(720 - 420 * dist, at);
    lp.frequency.exponentialRampToValueAtTime(90, at + 1.6);
    const bump = ctx.createBiquadFilter();
    bump.type = 'peaking';
    bump.frequency.value = R(44, 70);
    bump.Q.value = 1.1;
    bump.gain.value = 7;
    const g = ctx.createGain();
    g.gain.value = 0;
    s.connect(lp).connect(bump).connect(g);
    mix(g, 0.6);
    const pk = 0.55 + 0.35 * near;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(pk, at + 0.012 + 0.07 * dist);
    g.gain.exponentialRampToValueAtTime(pk * 0.3, at + 0.5);
    g.gain.exponentialRampToValueAtTime(0.0008, at + 2.2);
    s.start(at, R(0, 6));
    s.stop(at + 2.6);
  }

  // --- 4. the roll: farther channel segments, arriving out of step
  {
    const n = Math.round(R(4, 8));
    let at = t0 + 0.32 + dist * R(0.4, 1.7);
    for (let i = 0; i < n; i++) {
      const k = n > 1 ? i / (n - 1) : 0;            // 0..1 through the roll
      const d = R(0.25, 1.1) * (1 + k);
      const s = loopSrc(ctx, B, R(0.85, 1.2));
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = R(0.7, 1.6);
      const c0 = Math.max(130, (900 - 480 * dist) * (1 - 0.6 * k));
      lp.frequency.setValueAtTime(c0, at);
      lp.frequency.exponentialRampToValueAtTime(Math.max(70, c0 * 0.35), at + d);
      const g = ctx.createGain();
      g.gain.value = 0;
      s.connect(lp).connect(g);
      mix(g, 0.8 + 0.6 * k);
      const pk = R(0.25, 0.72) * (1 - 0.5 * k);
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(pk, at + R(0.012, 0.12) * (0.4 + k));
      g.gain.exponentialRampToValueAtTime(0.0008, at + d + R(0.3, 1.0));
      s.start(at, R(0, 6));
      s.stop(at + d + 1.4);
      at += R(0.18, 0.9) * (0.6 + k);
    }
  }

  // --- 5. the tail: a random walk that sinks and will not quite stop
  {
    const at = t0 + 0.25;
    const dur = 4.5 + 4 * Math.random() + 3 * dist;
    const s = loopSrc(ctx, B, R(0.7, 0.95));
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.8;
    lp.frequency.setValueAtTime(430 - 210 * dist, at);
    lp.frequency.exponentialRampToValueAtTime(62, at + dur);
    const g = ctx.createGain();
    g.gain.value = 0;
    s.connect(lp).connect(g);
    mix(g, 1.1);
    const N = 240, env = new Float32Array(N);
    let v = 0.5;
    for (let i = 0; i < N; i++) {
      v = Math.min(1, Math.max(0.08, v + (Math.random() - 0.48) * 0.42));
      const t = i / (N - 1);
      env[i] = v * Math.pow(1 - t, 1.7) * Math.min(1, t * 10) * 0.52;
    }
    env[N - 1] = 0;
    g.gain.setValueCurveAtTime(env, at, dur);
    s.start(at, R(0, 6));
    s.stop(at + dur + 0.2);
  }
}
