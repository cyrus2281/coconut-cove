// Procedural, positional ocean ambience with Web Audio — no audio files.
// The two surf layers sit on their surge beaches (stereo-panned by where you
// face, louder as you approach the waterline), a gentle lap rides the shore
// everywhere, wind swells on the dune tops and in squalls, palms hiss when
// you stand under a crown, rain drums during a squall, and crested terns cry
// from wherever they actually are, eclectus parrots squawk out of the kapok
// canopy, and
// thunder (synthesized next door in thunder.js) rolls in late from wherever
// the bolt landed.

import { islandHeight, shoreRadius } from './world/island.js';
import { ZONES } from './world/swash.js';
import { uniforms } from './core/env.js';
import { primeThunder, thunderStrike } from './thunder.js';

export class OceanAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.layers = [];
    this.muted = false;
    this.volume = 0.4;
    this.player = null;
    this.crowns = [];
    this.fires = [];
    this.brand = null;
    this._ctlT = -1e9; // last control-rate update (see update())
  }

  attachWorld(player, crowns) {
    this.player = player;
    this.crowns = crowns || [];
  }

  // the island's campfires: where each one burns + its live intensity
  // (0..1). They stand an island apart, so only the nearest is ever audible.
  attachFires(fires) {
    this.fires = fires || [];
  }

  // a single fire, for the /components audio bench
  attachFire(pos, fireK) {
    this.fires = pos ? [{ pos, fireK: fireK || (() => 1) }] : [];
  }

  // the brand you carry (torch.js): the same shape as a fire, but it is in
  // your hand, so while it burns it is the fire you hear
  attachBrand(brand) {
    this.brand = brand || null;
  }

  // the fire you are standing at is the one you hear — a burning one: a cold
  // hearth two steps away must not silence the campfire on the beach
  _nearestFire() {
    if (this.brand && this.brand.fireK() > 0.01) return this.brand;
    if (this.fires.length < 2 || !this.player) return this.fires[0];
    let best = this.fires[0], bd = Infinity;
    for (const f of this.fires) {
      if (f.fireK() <= 0.01) continue;
      const d = Math.hypot(f.pos.x - this.player.pos.x, f.pos.z - this.player.pos.z);
      if (d < bd) { bd = d; best = f; }
    }
    return best;
  }

  start(immediate = false) {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    // The context must be born inside the user's gesture to be allowed to
    // sound, but the graph under it is thousands of samples of noise shaping
    // the click has no reason to wait for: build it on the next tick, once
    // the title has started its fade. The /components bench asks for the
    // graph `immediate`ly instead: the same gesture goes on to solo a layer
    // and tap `lp` for its meter, and neither exists until the build runs.
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.ctx = ctx;
    if (immediate) this._buildGraph(ctx);
    else setTimeout(() => this._buildGraph(ctx), 0);
  }

  _buildGraph(ctx) {
    // 4s loop of pink-ish noise
    const len = ctx.sampleRate * 4;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + 0.029 * w;
      b1 = 0.985 * b1 + 0.032 * w;
      b2 = 0.95 * b2 + 0.048 * w;
      d[i] = (b0 * 3.5 + b1 * 1.8 + b2 * 0.8 + w * 0.05) * 0.24;
    }

    this.master = ctx.createGain();
    this.master.gain.value = 0;
    // one lowpass between the world and your ears: wide open in the air,
    // slammed down to a muffled thud with your head under the water
    this.lp = ctx.createBiquadFilter();
    this.lp.type = 'lowpass';
    this.lp.frequency.value = 19500;
    this.lp.Q.value = 0.4;
    this.master.connect(this.lp).connect(ctx.destination);

    // every one-shot (tern, thock, splash, bubble, the fire pops) rides this
    // bus instead of going straight to master, so solo() can hold them back
    // while a single bed is being auditioned in the component viewer
    this.fx = ctx.createGain();
    this.fx.connect(this.master);

    const mkLayer = (opts) => {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.playbackRate.value = opts.rate || 0.9 + Math.random() * 0.2;
      const filter = ctx.createBiquadFilter();
      filter.type = opts.type || 'lowpass';
      filter.frequency.value = opts.freq;
      filter.Q.value = opts.q;
      const g = ctx.createGain();
      g.gain.value = 0;
      // unity unless solo() pulls it down: the island always runs the full
      // mix, the component viewer listens to one layer at a time
      const solo = ctx.createGain();
      const pan = ctx.createStereoPanner();
      src.connect(filter).connect(g).connect(solo).connect(pan).connect(this.master);
      src.start();
      const layer = { ...opts, src, filter, g, solo, pan, baseFreq: opts.freq };
      this.layers.push(layer);
      return layer;
    };

    // surf on the two surge beaches, phased so the crash lands with the bore
    mkLayer({ id: 'surf-a', kind: 'zone', az: ZONES[0].az, freq: 650, q: 0.6, period: 13.0, phase: 0.44, gainMax: 0.8, pow: 2.6 });
    mkLayer({ id: 'surf-b', kind: 'zone', az: ZONES[1].az, freq: 950, q: 0.7, period: 17.0, phase: -1.96, gainMax: 0.6, pow: 3.0 });
    // the everywhere-lap at the waterline
    mkLayer({ id: 'lap', kind: 'lap', freq: 540, q: 0.5, period: 7.0, phase: 2.1, gainMax: 0.3, pow: 1.8 });
    // wind bed
    mkLayer({ id: 'wind', kind: 'wind', freq: 320, q: 0.4, period: 31, phase: 7, gainMax: 0.16, pow: 1 });
    // palm-frond hiss (gain fully driven in update)
    mkLayer({ id: 'rustle', kind: 'rustle', type: 'bandpass', freq: 1750, q: 0.9, rate: 1.9 });

    // rain: bright patter + low wash, silent until a squall
    this.rainHi = mkLayer({ id: 'rain-hi', kind: 'rain', type: 'bandpass', freq: 3200, q: 0.8, rate: 1.7 });
    this.rainLo = mkLayer({ id: 'rain-lo', kind: 'rain', freq: 420, q: 0.5, rate: 1.7 });

    // campfire: a low rushing bed; the pops are scheduled in update()
    this.fireBed = mkLayer({ id: 'fire', kind: 'fire', type: 'bandpass', freq: 820, q: 0.5, rate: 1.35 });
    // the underwater bed: a slow deep wash, silent until you submerge
    this.uwBed = mkLayer({ id: 'uw', kind: 'uw', freq: 210, q: 0.7, rate: 0.62 });
    this.uwK = 0;
    this.noiseBuf = buf;
    // and one second of white noise for the splash: the pink bed above is too
    // dark for droplets and spray, whose whole character is the top end
    const wlen = ctx.sampleRate;
    const wbuf = ctx.createBuffer(1, wlen, ctx.sampleRate);
    const wd = wbuf.getChannelData(0);
    for (let i = 0; i < wlen; i++) wd[i] = Math.random() * 2 - 1;
    this.whiteBuf = wbuf;
    this._nextPop = 0;

    this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, ctx.currentTime, 1.2);
  }

  // stereo pan of a world point relative to where the player faces
  _spatial(x, z) {
    const p = this.player;
    if (!p) return { pan: 0, dist: 20 };
    const dx = x - p.pos.x, dz = z - p.pos.z;
    const dist = Math.hypot(dx, dz) || 1e-4;
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    const rx = -fz, rz = fx; // screen-right in world space
    const pan = ((dx * rx + dz * rz) / dist) * Math.min(dist / 22, 1);
    return { pan: Math.max(-1, Math.min(1, pan)), dist };
  }

  update(t) {
    if (!this.master) return;
    // Every write below is a setTargetAtTime ramp smoothed over 0.12-0.5s;
    // sixty control writes a second cannot resolve through that. ~12Hz is
    // audibly identical and drops ~1500 automation events a second (and the
    // nearest-palm scan and terrain query that ride along) to a couple
    // hundred. The one-shots (splash, tern, thock…) are separate methods
    // and stay instant.
    if (t - this._ctlT < 0.083) return;
    this._ctlT = t;
    const now = this.ctx.currentTime;
    const p = this.player;
    const storm = uniforms.uStorm.value;
    const windAmp = uniforms.uWindAmp.value;

    let hRel = 0.4;
    if (p) {
      hRel = Math.max(islandHeight(p.pos.x, p.pos.z) - uniforms.uTide.value, 0);
    }
    const beach = 1 / (1 + hRel * 0.5); // 1 at the waterline, fades up-dune

    // campfire bed + crackle pops, from where the fire actually burns
    if (this.fires.length && this.fireBed) {
      const fire = this._nearestFire();
      const k = fire.fireK();
      const { pan, dist } = this._spatial(fire.pos.x, fire.pos.z);
      const prox = 1 / (1 + Math.max(dist - 2.5, 0) * 0.45);
      this.fireBed.pan.pan.setTargetAtTime(pan, now, 0.3);
      const crackleBed = 0.4 + 0.6 * Math.min(1, Math.abs(Math.sin(t * 1.7) + Math.sin(t * 2.9)) * 0.6);
      this.fireBed.g.gain.setTargetAtTime(k * prox * 0.30 * crackleBed, now, 0.2);
      // pops: sharp little bursts of high noise, denser up close
      if (!this.muted && k > 0.15 && dist < 20 && t > this._nextPop) {
        this._nextPop = t + 0.05 + Math.random() * 0.3 / Math.max(k, 0.2);
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        src.playbackRate.value = 1.4 + Math.random() * 1.2;
        const hp = this.ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 1800 + Math.random() * 2600;
        const pg = this.ctx.createGain();
        const amp = (0.10 + Math.random() * 0.22) * k * prox;
        pg.gain.setValueAtTime(amp, now);
        pg.gain.exponentialRampToValueAtTime(0.001, now + 0.03 + Math.random() * 0.05);
        const pp = this.ctx.createStereoPanner();
        pp.pan.value = pan;
        src.connect(hp).connect(pg).connect(pp).connect(this.fx);
        src.start(now, Math.random() * 3.5, 0.09);
      }
    }

    // underwater: the lowpass clamps down and the deep wash swells up
    if (this.lp) {
      const uw = this.uwK;
      this.lp.frequency.setTargetAtTime(19500 - (19500 - 460) * uw, now, 0.12);
      const wash = 0.55 + 0.45 * Math.sin(t * 0.5) * Math.sin(t * 0.23 + 1.7);
      this.uwBed.g.gain.setTargetAtTime(uw * 0.34 * (0.6 + 0.4 * wash), now, 0.25);
      this.uwBed.filter.frequency.setTargetAtTime(180 + 90 * wash, now, 0.4);
    }

    for (const l of this.layers) {
      if (l.kind === 'rain') continue; // driven by setRain
      if (l.kind === 'fire') continue; // driven above
      if (l.kind === 'uw') continue;   // driven above
      const s = 0.5 + 0.5 * Math.sin((t / (l.period || 10)) * Math.PI * 2 + (l.phase || 0));
      const swell = Math.pow(s, l.pow || 1);

      if (l.kind === 'zone') {
        // the emitter is the nearest point of the surge beach's ARC, not a
        // single spot — walking the beach keeps the surf beside you — and
        // the falloff is steep enough that the far shore goes quiet on an
        // island this size
        let azE = l.az;
        if (p) {
          const pAz = Math.atan2(p.pos.z, p.pos.x);
          const dAz = Math.atan2(Math.sin(pAz - l.az), Math.cos(pAz - l.az));
          const w = l.width || 0.55;
          azE = l.az + Math.max(-w, Math.min(w, dAz));
        }
        const zr = shoreRadius(azE);
        const zx = Math.cos(azE) * zr, zz = Math.sin(azE) * zr;
        const { pan, dist } = this._spatial(zx, zz);
        const prox = 1 / (1 + Math.max(dist - 12, 0) * 0.14);
        l.pan.pan.setTargetAtTime(pan, now, 0.4);
        l.g.gain.setTargetAtTime((0.05 + swell * l.gainMax) * prox * (1 + 0.5 * storm), now, 0.25);
        l.filter.frequency.setTargetAtTime(l.baseFreq * (0.6 + swell * 1.5), now, 0.3);
      } else if (l.kind === 'lap') {
        // near the waterline AND near the shore — a summit at 60m used to
        // keep a faint shorebreak in its ears
        let lapK = beach;
        if (p) {
          const pAz = Math.atan2(p.pos.z, p.pos.x);
          const shoreDist = Math.abs(shoreRadius(pAz) - Math.hypot(p.pos.x, p.pos.z));
          lapK = beach / (1 + Math.max(shoreDist - 8, 0) * 0.05);
        }
        l.g.gain.setTargetAtTime((0.05 + swell * l.gainMax) * lapK, now, 0.3);
        l.filter.frequency.setTargetAtTime(l.baseFreq * (0.7 + swell * 1.2), now, 0.3);
      } else if (l.kind === 'wind') {
        // keyed to the actual wind, so a fresh breeze roars under a blue sky
        // and a windless mist goes hushed; the squall's gloom stacks on top
        const g = (0.06 + swell * l.gainMax)
          * (0.25 + 0.75 * windAmp + hRel * 0.22 + storm * 1.2);
        l.g.gain.setTargetAtTime(g, now, 0.5);
      } else if (l.kind === 'rustle') {
        let prox = 0, best = null;
        if (p) {
          let bd = 1e9;
          for (const c of this.crowns) {
            const dd = Math.hypot(c.x - p.pos.x, c.z - p.pos.z);
            if (dd < bd) { bd = dd; best = c; }
          }
          prox = Math.pow(Math.max(1 - bd / 9, 0), 2);
        }
        const flutter = 0.55 + 0.45 * Math.sin(t * 2.1 + Math.sin(t * 3.3) * 1.4);
        l.g.gain.setTargetAtTime(prox * flutter * (0.04 + 0.1 * windAmp), now, 0.25);
        if (best) {
          const { pan } = this._spatial(best.x, best.z);
          l.pan.pan.setTargetAtTime(pan * 0.7, now, 0.3);
        }
      }
    }
  }

  // the crested tern's "kerrak" from a world position: a clipped onset, then
  // a longer grating syllable, both torn up by a hard square-wave tremolo on
  // the gain. Raucous and crow-like, nearly flat in pitch — nothing rings
  // the way a gull's kee-yah did.
  ternCry(x, z) {
    if (!this.master || this.muted) return;
    const { pan, dist } = this._spatial(x, z);
    if (dist > 95) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const amp = 0.26 / (1 + dist * 0.045);
    const out = ctx.createStereoPanner();
    out.pan.value = pan;
    out.connect(this.fx);
    const syllables = [
      [0, 1150, 900, 0.13],     // ke
      [0.17, 980, 720, 0.32],   // rraak
    ];
    for (const [at, f0, f1, dur] of syllables) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = (f0 + f1) * 0.72;
      bp.Q.value = 1.8;
      const og = ctx.createGain();
      og.gain.value = 0;
      o.connect(bp).connect(og).connect(out);
      o.frequency.setValueAtTime(f0, now + at);
      o.frequency.exponentialRampToValueAtTime(f1, now + at + dur);
      og.gain.setValueAtTime(0, now + at);
      og.gain.linearRampToValueAtTime(amp, now + at + 0.03);
      og.gain.setValueAtTime(amp * 0.9, now + at + dur - 0.08);
      og.gain.linearRampToValueAtTime(0, now + at + dur);
      // the grate: the tremolo rides the same gain node, so it dies with
      // the tone instead of buzzing on alone
      const rasp = ctx.createOscillator();
      rasp.type = 'square';
      rasp.frequency.value = 96 + Math.random() * 34;
      const rg = ctx.createGain();
      rg.gain.setValueAtTime(0, now + at);
      rg.gain.linearRampToValueAtTime(amp * 0.5, now + at + 0.04);
      rg.gain.linearRampToValueAtTime(0, now + at + dur);
      rasp.connect(rg).connect(og.gain);
      o.start(now + at);
      o.stop(now + at + dur + 0.05);
      rasp.start(now + at);
      rasp.stop(now + at + dur + 0.05);
    }
  }

  // the reef heron flushing: one to three hoarse guttural "kraak"s, low and
  // torn, with none of the tern's ring. A sawtooth pair a few cents apart
  // tears up and slurs down through two throaty formants, a hard slow square
  // tremolo on the gain gravels it, and a puff of breath fronts each attack.
  // Positional like the tern, so the croak comes off the bird as it lifts.
  heronCroak(x, z) {
    if (!this.master || this.muted) return;
    const { pan, dist } = this._spatial(x, z);
    if (dist > 110) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const amp = 0.30 / (1 + dist * 0.045);
    const out = ctx.createStereoPanner();
    out.pan.value = pan;
    out.connect(this.fx);
    const n = 1 + (Math.random() < 0.6 ? 1 : 0) + (Math.random() < 0.3 ? 1 : 0);
    let at = 0;
    for (let i = 0; i < n; i++) {
      const dur = 0.30 + Math.random() * 0.12;
      const f0 = 330 + Math.random() * 90;   // hoarse and low
      const t0 = now + at, t1 = t0 + dur;
      const og = ctx.createGain();
      og.gain.value = 0;
      og.connect(out);
      // the throat: a chest band and a nasal edge off one feed
      const feed = ctx.createGain();
      feed.gain.value = 0.35;
      for (const [fc, q, lv] of [[900 + Math.random() * 250, 1.1, 1.0], [1900 + Math.random() * 300, 3, 0.6]]) {
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = fc;
        bp.Q.value = q;
        const bg = ctx.createGain();
        bg.gain.value = lv;
        feed.connect(bp).connect(bg).connect(og);
      }
      for (const det of [0, 9 + Math.random() * 10]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.detune.value = det;
        o.frequency.setValueAtTime(f0 * 0.85, t0);
        o.frequency.exponentialRampToValueAtTime(f0 * 1.05, t0 + 0.06);
        o.frequency.exponentialRampToValueAtTime(f0 * 0.72, t1);
        o.connect(feed);
        o.start(t0);
        o.stop(t1 + 0.05);
      }
      og.gain.setValueAtTime(0, t0);
      og.gain.linearRampToValueAtTime(amp, t0 + 0.025);
      og.gain.setValueAtTime(amp * 0.85, t0 + dur * 0.6);
      og.gain.linearRampToValueAtTime(0, t1);
      // the gravel: a hard low tremolo on the gain, slower than the tern's
      // rasp and slowing as the syllable runs down
      const rasp = ctx.createOscillator();
      rasp.type = 'square';
      rasp.frequency.setValueAtTime(58 + Math.random() * 18, t0);
      rasp.frequency.linearRampToValueAtTime(42 + Math.random() * 10, t1);
      const rg = ctx.createGain();
      rg.gain.setValueAtTime(0, t0);
      rg.gain.linearRampToValueAtTime(amp * 0.55, t0 + 0.04);
      rg.gain.linearRampToValueAtTime(0, t1);
      rasp.connect(rg).connect(og.gain);
      rasp.start(t0);
      rasp.stop(t1 + 0.05);
      // the breath on the attack
      const nb = ctx.createBufferSource();
      nb.buffer = this.noiseBuf;
      nb.playbackRate.value = 1.6;
      const nf = ctx.createBiquadFilter();
      nf.type = 'bandpass';
      nf.frequency.value = 2200;
      nf.Q.value = 0.8;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0, t0);
      ng.gain.linearRampToValueAtTime(amp * 0.35, t0 + 0.02);
      ng.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.14);
      nb.connect(nf).connect(ng).connect(out);
      nb.start(t0);
      nb.stop(t0 + 0.2);
      at += dur + 0.10 + Math.random() * 0.12;
    }
  }

  // a bat's social chitter: a fast run of tiny down-slurred squeaks, right
  // at the top of the mix and very quiet — half-heard once, at dusk
  chitter(x, z) {
    if (!this.master || this.muted) return;
    const { pan, dist } = this._spatial(x, z);
    if (dist > 26) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const amp = 0.03 / (1 + dist * 0.12);
    const out = ctx.createStereoPanner();
    out.pan.value = pan;
    out.connect(this.fx);
    const n = 4 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      const at = now + i * (0.03 + Math.random() * 0.016);
      const o = ctx.createOscillator();
      o.type = 'triangle';
      const f0 = 5400 + Math.random() * 1900;
      o.frequency.setValueAtTime(f0, at);
      o.frequency.exponentialRampToValueAtTime(f0 * 0.55, at + 0.02);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(amp * (0.7 + Math.random() * 0.3), at + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.026);
      o.connect(g).connect(out);
      o.start(at);
      o.stop(at + 0.032);
    }
  }

  // The flying fox camp's voice: a harsh nasal squabble, three to seven quick
  // syllables that each tear in, rasp and slur down, the neighbours joining
  // in a beat later. k scales it: 1 is a full squabble on the twig beside
  // you, 0.3 the murmur a camp keeps up all day. Positional, like the tern.
  foxChatter(x, z, k = 1) {
    if (!this.master || this.muted) return;
    const { pan, dist } = this._spatial(x, z);
    if (dist > 95) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const amp = 0.13 * Math.min(k, 1) / (1 + dist * 0.045);
    if (amp < 0.001) return;
    const out = ctx.createStereoPanner();
    out.pan.value = pan;
    out.connect(this.fx);
    // the throat: a chest band and a nasal formant pair over the raw buzz
    const feed = ctx.createGain();
    feed.gain.value = 0.32;
    for (const [fc, q, lv] of [
      [820, 1.4, 0.8],
      [2300 + Math.random() * 300, 4.5, 1.4],
      [3600 + Math.random() * 300, 5, 0.6],
    ]) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = fc;
      bp.Q.value = q;
      const bg = ctx.createGain();
      bg.gain.value = lv;
      feed.connect(bp).connect(bg).connect(out);
    }
    const n = 3 + Math.floor(Math.random() * (k > 0.6 ? 5 : 3));
    const f0 = 1450 + Math.random() * 500; // this animal's register
    let at = 0;
    for (let i = 0; i < n; i++) {
      const dur = 0.05 + Math.random() * 0.07;
      const t0 = now + at, t1 = t0 + dur;
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      const fs = f0 * (0.9 + Math.random() * 0.25);
      o.frequency.setValueAtTime(fs, t0);
      o.frequency.exponentialRampToValueAtTime(fs * 0.55, t1);
      // the rasp: a fast tremolo at 60-110 Hz, never the same speed twice
      const trem = ctx.createGain();
      trem.gain.value = 0.6;
      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 60 + Math.random() * 50;
      const lg = ctx.createGain();
      lg.gain.value = 0.4;
      lfo.connect(lg).connect(trem.gain);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(amp, t0 + 0.008);
      g.gain.setValueAtTime(amp, Math.max(t0 + 0.009, t1 - 0.015));
      g.gain.linearRampToValueAtTime(0, t1);
      o.connect(trem).connect(g).connect(feed);
      // and a hiss of breath in every syllable
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      const hp = ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.value = 2800;
      hp.Q.value = 1;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0, t0);
      ng.gain.linearRampToValueAtTime(amp * 0.5, t0 + 0.01);
      ng.gain.linearRampToValueAtTime(0, t1);
      src.connect(hp).connect(ng).connect(out);
      o.start(t0); o.stop(t1 + 0.01);
      lfo.start(t0); lfo.stop(t1 + 0.01);
      src.start(t0); src.stop(t1 + 0.01);
      at += dur + 0.04 + Math.random() * 0.07;
    }
  }

  // one beat of a metre-and-a-half wing going over: a soft leathery whup,
  // low and close, gone in a tenth of a second
  foxWing(x, z) {
    if (!this.master || this.muted) return;
    const { pan, dist } = this._spatial(x, z);
    if (dist > 18) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const amp = 0.06 / (1 + dist * 0.3);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    src.playbackRate.value = 0.7 + Math.random() * 0.3;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 380;
    lp.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(amp, now + 0.025);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
    const out = ctx.createStereoPanner();
    out.pan.value = pan;
    src.connect(lp).connect(g).connect(out);
    out.connect(this.fx);
    src.start(now);
    src.stop(now + 0.15);
  }

  // A whole roost going off at once: not a chitter but a ROAR of wings, dozens
  // of leathery beats an inch apart, dry and close and rushing. Built as
  // filtered noise gated by a fast tremolo at wingbeat rate (the beats are what
  // make it wings rather than wind), with a breath of higher air over the top.
  // Called in short overlapping bursts while the panic lasts, so it swells and
  // thins with how much of the colony is actually up.
  wingStorm(x, z, k = 1) {
    if (!this.master || this.muted) return;
    const { pan, dist } = this._spatial(x, z);
    if (dist > 70) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const amp = 0.16 * Math.min(k, 1) / (1 + dist * 0.05);
    if (amp < 0.0015) return;
    const dur = 0.42;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    src.playbackRate.value = 0.85 + Math.random() * 0.3;

    // the body of it: a broad mid band, since a wing is a big soft thing
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 700 + Math.random() * 400;
    bp.Q.value = 0.7;

    // the beats. ~9Hz is a small bat's wingbeat; the colony is not in step, so
    // the tremolo is deliberately shallow and the bursts overlap into a churn.
    const trem = ctx.createGain();
    trem.gain.value = 1;
    const lfo = ctx.createOscillator();
    lfo.type = 'sawtooth';
    lfo.frequency.value = 8 + Math.random() * 5;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.42;
    lfo.connect(lfoGain).connect(trem.gain);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(amp, now + 0.06);
    env.gain.linearRampToValueAtTime(0.0001, now + dur);

    const out = ctx.createStereoPanner();
    out.pan.value = pan;
    src.connect(bp).connect(trem).connect(env).connect(out);
    out.connect(this.fx);

    // and the thin high hiss of air off the membranes
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 3200;
    const hg = ctx.createGain();
    hg.gain.setValueAtTime(0.0001, now);
    hg.gain.linearRampToValueAtTime(amp * 0.35, now + 0.08);
    hg.gain.linearRampToValueAtTime(0.0001, now + dur);
    src.connect(hp).connect(hg).connect(out);

    lfo.start(now);
    src.start(now);
    src.stop(now + dur + 0.05);
    lfo.stop(now + dur + 0.05);
  }

  // One drip finding the pool, thirty metres inside a hill: a short wet plink
  // with the ring of the chamber behind it. The pitch is the drop's size and
  // the ring's length is the cave's, so a big cavern plinks lower and longer.
  drip(x, z, size = 0.5, room = 0.5) {
    if (!this.master || this.muted) return;
    const { pan, dist } = this._spatial(x, z);
    if (dist > 26) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const amp = 0.09 / (1 + dist * 0.22);
    const out = ctx.createStereoPanner();
    out.pan.value = pan;
    out.connect(this.fx);

    // the plink: a sine whose pitch RISES, which is what a drop into standing
    // water does (the bubble it traps shrinks as it collapses)
    const f0 = 1500 - size * 700;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f0, now);
    o.frequency.exponentialRampToValueAtTime(f0 * 1.9, now + 0.055);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(amp, now + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
    o.connect(g).connect(out);
    o.start(now);
    o.stop(now + 0.16);

    // the chamber answering: two soft delayed copies, quieter and duller
    for (let i = 1; i <= 2; i++) {
      const at = now + (0.09 + room * 0.16) * i;
      const e = ctx.createOscillator();
      e.type = 'sine';
      e.frequency.setValueAtTime(f0 * 0.94, at);
      e.frequency.exponentialRampToValueAtTime(f0 * 1.6, at + 0.06);
      const eg = ctx.createGain();
      eg.gain.setValueAtTime(0.0001, at);
      eg.gain.exponentialRampToValueAtTime(amp * (0.3 / i), at + 0.006);
      eg.gain.exponentialRampToValueAtTime(0.0001, at + 0.15);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2400;
      e.connect(eg).connect(lp).connect(out);
      e.start(at);
      e.stop(at + 0.2);
    }
  }

  // A cave cricket, somewhere on the wall behind you: a dry rasping tick, two
  // or three of them, and nothing else for a while.
  cricket(x, z) {
    if (!this.master || this.muted) return;
    const { pan, dist } = this._spatial(x, z);
    if (dist > 18) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const amp = 0.045 / (1 + dist * 0.3);
    const out = ctx.createStereoPanner();
    out.pan.value = pan;
    out.connect(this.fx);
    const n = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      const at = now + i * (0.055 + Math.random() * 0.03);
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.playbackRate.value = 1.4 + Math.random() * 0.5;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 5200 + Math.random() * 2600;
      bp.Q.value = 6;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(amp, at + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.022);
      src.connect(bp).connect(g).connect(out);
      src.start(at);
      src.stop(at + 0.05);
    }
  }

  // The pond's three frog voices, by species. The white-lipped tree frog
  // barks — two to four downward 'wark's with a coarse rasp buzzing through
  // them; the crab-eating frog rattles — a run of dry clicks that hurries as
  // it goes; the banded bullfrog lows like a distant cow horn, one long
  // swelling honk with a slow wobble. Positional like the tern, and long
  // legged: a chorus should reach you before the pond does.
  croak(x, z, voice = 'whitelip') {
    if (!this.master || this.muted) return;
    const { pan, dist } = this._spatial(x, z);
    if (dist > 75) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const out = ctx.createStereoPanner();
    out.pan.value = pan;
    out.connect(this.fx);

    if (voice === 'whitelip') {
      const amp = 0.2 / (1 + dist * 0.07);
      const n = 2 + Math.floor(Math.random() * 3);
      let at = 0;
      for (let i = 0; i < n; i++) {
        const dur = 0.085 + Math.random() * 0.03;
        const f0 = 460 + Math.random() * 90;
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(f0, now + at);
        o.frequency.exponentialRampToValueAtTime(f0 * 0.68, now + at + dur);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 950;
        bp.Q.value = 1.1;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, now + at);
        g.gain.exponentialRampToValueAtTime(amp, now + at + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, now + at + dur);
        // the rasp that makes it a bark and not a beep
        const rasp = ctx.createOscillator();
        rasp.type = 'square';
        rasp.frequency.value = 74 + Math.random() * 26;
        const rg = ctx.createGain();
        rg.gain.setValueAtTime(0, now + at);
        rg.gain.linearRampToValueAtTime(amp * 0.5, now + at + 0.02);
        rg.gain.linearRampToValueAtTime(0, now + at + dur);
        rasp.connect(rg).connect(g.gain);
        o.connect(bp).connect(g).connect(out);
        o.start(now + at);
        o.stop(now + at + dur + 0.03);
        rasp.start(now + at);
        rasp.stop(now + at + dur + 0.03);
        at += dur + 0.06 + Math.random() * 0.04;
      }
    } else if (voice === 'crabeater') {
      const amp = 0.11 / (1 + dist * 0.09);
      const n = 6 + Math.floor(Math.random() * 4);
      let at = 0, gap = 0.046;
      for (let i = 0; i < n; i++) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        const f0 = 1120 + Math.random() * 160;
        o.frequency.setValueAtTime(f0, now + at);
        o.frequency.exponentialRampToValueAtTime(f0 * 0.8, now + at + 0.03);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1650;
        bp.Q.value = 2.2;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, now + at);
        g.gain.exponentialRampToValueAtTime(amp, now + at + 0.003);
        g.gain.exponentialRampToValueAtTime(0.0001, now + at + 0.03);
        o.connect(bp).connect(g).connect(out);
        o.start(now + at);
        o.stop(now + at + 0.05);
        // a dry tick of noise on each pulse
        const s = ctx.createBufferSource();
        s.buffer = this.noiseBuf;
        s.playbackRate.value = 1.3 + Math.random() * 0.4;
        const hp = ctx.createBiquadFilter();
        hp.type = 'bandpass';
        hp.frequency.value = 3400 + Math.random() * 900;
        hp.Q.value = 4;
        const sg = ctx.createGain();
        sg.gain.setValueAtTime(0.0001, now + at);
        sg.gain.exponentialRampToValueAtTime(amp * 0.5, now + at + 0.002);
        sg.gain.exponentialRampToValueAtTime(0.0001, now + at + 0.018);
        s.connect(hp).connect(sg).connect(out);
        s.start(now + at, Math.random() * 3, 0.03);
        at += gap;
        gap *= 0.96; // the rattle hurries toward its end
      }
    } else { // chubby: the lowing honk
      const amp = 0.17 / (1 + dist * 0.07);
      const dur = 0.55 + Math.random() * 0.2;
      const f0 = 225 + Math.random() * 35;
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(f0, now);
      o.frequency.exponentialRampToValueAtTime(f0 * 0.8, now + dur);
      const o2 = ctx.createOscillator(); // the chest under the tone
      o2.type = 'sawtooth';
      o2.frequency.setValueAtTime(f0 * 0.5, now);
      o2.frequency.exponentialRampToValueAtTime(f0 * 0.41, now + dur);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 540;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(amp, now + 0.06);
      g.gain.setValueAtTime(amp, now + dur - 0.16);
      g.gain.linearRampToValueAtTime(0.0001, now + dur);
      // the slow wobble that makes it cattle and not a foghorn
      const trem = ctx.createOscillator();
      trem.type = 'sine';
      trem.frequency.value = 21 + Math.random() * 6;
      const tg = ctx.createGain();
      tg.gain.value = amp * 0.3;
      trem.connect(tg).connect(g.gain);
      const g2 = ctx.createGain();
      g2.gain.value = 0.4;
      o2.connect(g2).connect(lp);
      o.connect(lp).connect(g).connect(out);
      o.start(now);
      o.stop(now + dur + 0.05);
      o2.start(now);
      o2.stop(now + dur + 0.05);
      trem.start(now);
      trem.stop(now + dur + 0.05);
    }
  }

  // A frog-sized body taking the pond: a soft knuckle of noise closing over,
  // with the little rising blip a trapped bubble makes. Much smaller and
  // A brand going out in water: the hiss of steam off a hot coal. White
  // noise (the pink bed has no top end) through a lowpass that falls from
  // bright to dull as the coal cools, a fast attack and a long tail, and a
  // second, smaller sputter behind it. Not positional: it is in your hand.
  hiss(k = 1) {
    if (!this.master || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const burst = (at, amp, dur, f0, f1) => {
      const s = ctx.createBufferSource();
      s.buffer = this.whiteBuf;
      s.loop = true;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 0.6;
      lp.frequency.setValueAtTime(f0, at);
      lp.frequency.exponentialRampToValueAtTime(f1, at + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(amp, at + 0.012);
      g.gain.exponentialRampToValueAtTime(amp * 0.35, at + dur * 0.35);
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      s.connect(lp).connect(g).connect(this.fx);
      s.start(at, Math.random() * 0.8);
      s.stop(at + dur + 0.05);
    };
    burst(now, 0.13 * k, 0.9, 7200, 700);
    burst(now + 0.16, 0.05 * k, 0.5, 3800, 500);
  }

  // A ground boa's hiss: one long breathy exhale, nothing like the brand's
  // steam. White noise through a bandpass parked in the 2 to 5 kHz a snake's
  // glottis makes, swelling over a third of a second and dying over a full
  // one; positional like the frogs and short-legged, it carries ten metres.
  hissAt(x, z, k = 1) {
    if (!this.master || this.muted) return;
    const { pan, dist } = this._spatial(x, z);
    if (dist > 14) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const amp = 0.09 * k / (1 + dist * 0.35);
    const dur = 1.1 + Math.random() * 0.5;
    const s = ctx.createBufferSource();
    s.buffer = this.whiteBuf;
    s.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 0.9;
    bp.frequency.setValueAtTime(2600, now);
    bp.frequency.linearRampToValueAtTime(4200, now + dur * 0.35);
    bp.frequency.exponentialRampToValueAtTime(1900, now + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(amp, now + dur * 0.3);
    g.gain.setValueAtTime(amp, now + dur * 0.55);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    const out = ctx.createStereoPanner();
    out.pan.value = pan;
    s.connect(bp).connect(g).connect(out).connect(this.fx);
    s.start(now, Math.random() * 0.8);
    s.stop(now + dur + 0.05);
  }

  // rounder than splash(), and positional where splash() is not.
  plop(x, z, size = 0.5) {
    if (!this.master || this.muted) return;
    const { pan, dist } = this._spatial(x, z);
    if (dist > 30) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const amp = (0.05 + size * 0.09) / (1 + dist * 0.25);
    const out = ctx.createStereoPanner();
    out.pan.value = pan;
    out.connect(this.fx);
    const s = ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    s.playbackRate.value = 0.9 + Math.random() * 0.3;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1050, now);
    bp.frequency.exponentialRampToValueAtTime(340, now + 0.12);
    bp.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(amp, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    s.connect(bp).connect(g).connect(out);
    s.start(now, Math.random() * 3, 0.2);
    // the bubble: a sine whose pitch rises as it collapses
    const f0 = 520 - size * 180;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f0, now + 0.02);
    o.frequency.exponentialRampToValueAtTime(f0 * 1.7, now + 0.07);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, now + 0.02);
    og.gain.exponentialRampToValueAtTime(amp * 0.7, now + 0.028);
    og.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
    o.connect(og).connect(out);
    o.start(now + 0.02);
    o.stop(now + 0.13);
  }

  // An eclectus's screech out of the canopy: one to four harsh, nasal
  // "kraach"es that slow as the series runs down. Two sawtooths a drifting
  // handful of cents apart make the growl; the throat is three parallel
  // bands — a chest band riding the fundamental under fixed formants near
  // 1.05 and 2.4 kHz — so the color holds still while the pitch tears up
  // and slurs down through it. The gravel is a tremolo whose own rate
  // slides across the syllable, roughed up by a wobble of sub-audio noise,
  // never one locked buzz; a hiss of breath fronts each attack and frays
  // the tail. Positional, like the tern, so a call places itself in the
  // trees around you.
  eclectusSquawk(x, z) {
    if (!this.master || this.muted) return;
    const { pan, dist } = this._spatial(x, z);
    if (dist > 130) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const amp = 0.3 / (1 + dist * 0.05);
    const out = ctx.createStereoPanner();
    out.pan.value = pan;
    out.connect(this.fx);
    const n = 1 + (Math.random() < 0.65 ? 1 : 0) + (Math.random() < 0.4 ? 1 : 0)
      + (Math.random() < 0.25 ? 1 : 0);
    let at = 0, gap = 0.08; // the gap grows: the series runs itself down
    const fBase = 440 + Math.random() * 180; // this bird's register today
    for (let i = 0; i < n; i++) {
      const dur = 0.21 + Math.random() * 0.14;
      const f0 = fBase * (0.96 + Math.random() * 0.08) * (1 - i * 0.02);
      const t0 = now + at, t1 = t0 + dur;
      // the syllable's gain, then the throat: three parallel bands off one
      // feed, so the color stays put while the pitch moves through it
      const og = ctx.createGain();
      og.gain.value = 0;
      og.connect(out);
      const feed = ctx.createGain();
      feed.gain.value = 0.3;
      for (const [fc, q, lv] of [
        [f0 * 1.1, 1.2, 0.75],                 // the chest under it all
        [1050 + Math.random() * 90, 5, 1.5],   // the honk
        [2400 + Math.random() * 250, 6, 1.3],  // the nasal edge
      ]) {
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = fc;
        bp.Q.value = q;
        const bg = ctx.createGain();
        bg.gain.value = lv;
        feed.connect(bp).connect(bg).connect(og);
      }
      // the kraach contour: a quick tear upward, then a long slur down with
      // a kink at the middle. Each oscillator rolls its own corners, so the
      // pair drifts apart and back — the growl, not a chorus effect.
      const kraach = (osc) => {
        osc.frequency.setValueAtTime(f0 * (0.8 + Math.random() * 0.06), t0);
        osc.frequency.exponentialRampToValueAtTime(
          f0 * (1.08 + Math.random() * 0.08), t0 + 0.04 + Math.random() * 0.02);
        osc.frequency.exponentialRampToValueAtTime(
          f0 * (0.88 + Math.random() * 0.06), t0 + dur * 0.55);
        osc.frequency.exponentialRampToValueAtTime(
          f0 * (0.6 + Math.random() * 0.07), t1);
      };
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      kraach(o);
      const o2 = ctx.createOscillator();
      o2.type = 'sawtooth';
      kraach(o2);
      o2.detune.setValueAtTime(6 + Math.random() * 14, t0);
      o2.detune.linearRampToValueAtTime(20 + Math.random() * 28, t1);
      o.connect(feed);
      o2.connect(feed);
      // torn onset, hornlike middle, frayed decay
      og.gain.setValueAtTime(0, t0);
      og.gain.linearRampToValueAtTime(amp * 0.5, t0 + 0.018);
      og.gain.linearRampToValueAtTime(amp * 0.62, t0 + dur * 0.45);
      og.gain.linearRampToValueAtTime(amp * 0.3, t1 - 0.05);
      og.gain.linearRampToValueAtTime(0, t1);
      // the gravel: a tremolo whose rate is itself ramped through the
      // syllable, deepest toward the fray — never the same speed twice
      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      const r1 = 26 + Math.random() * 19;
      lfo.frequency.setValueAtTime(21 + Math.random() * 12, t0);
      lfo.frequency.linearRampToValueAtTime(r1, t0 + dur * 0.6);
      lfo.frequency.linearRampToValueAtTime(r1 * (0.75 + Math.random() * 0.5), t1);
      const lg = ctx.createGain();
      lg.gain.setValueAtTime(0, t0);
      lg.gain.linearRampToValueAtTime(amp * 0.2, t0 + 0.05);
      lg.gain.linearRampToValueAtTime(amp * 0.28, t1 - 0.04);
      lg.gain.linearRampToValueAtTime(0, t1);
      lfo.connect(lg).connect(og.gain);
      // and a wobble of near-DC noise on the same gain, so the tremolo's
      // cycles never quite repeat
      const wob = ctx.createBufferSource();
      wob.buffer = this.noiseBuf;
      wob.loop = true;
      wob.playbackRate.value = 0.5; // drag the pink bed toward sub-audio
      const wf = ctx.createBiquadFilter();
      wf.type = 'bandpass';
      wf.frequency.value = 30;
      wf.Q.value = 0.6;
      const wg = ctx.createGain();
      wg.gain.setValueAtTime(0, t0);
      wg.gain.linearRampToValueAtTime(amp * 1.2, t0 + 0.05);
      wg.gain.linearRampToValueAtTime(0, t1);
      wob.connect(wf).connect(wg).connect(og.gain);
      // the breath: a hiss torn open at the onset, a whisper of it back at
      // the tail (the pink bed is run fast to drag its spectrum up to air)
      const br = ctx.createBufferSource();
      br.buffer = this.noiseBuf;
      br.loop = true;
      br.playbackRate.value = 2.4 + Math.random() * 0.8;
      const bf = ctx.createBiquadFilter();
      bf.type = 'bandpass';
      bf.frequency.value = 2500 + Math.random() * 700;
      bf.Q.value = 1.1;
      const bg = ctx.createGain();
      bg.gain.setValueAtTime(0, t0);
      bg.gain.linearRampToValueAtTime(amp * 0.5, t0 + 0.012);
      bg.gain.exponentialRampToValueAtTime(amp * 0.05, t0 + 0.09);
      bg.gain.linearRampToValueAtTime(amp * 0.12, t1 - 0.03);
      bg.gain.linearRampToValueAtTime(0, t1);
      br.connect(bf).connect(bg).connect(out);
      const tEnd = t1 + 0.06;
      o.start(t0); o.stop(tEnd);
      o2.start(t0); o2.stop(tEnd);
      lfo.start(t0); lfo.stop(tEnd);
      wob.start(t0, Math.random() * 3); wob.stop(tEnd);
      br.start(t0, Math.random() * 3); br.stop(tEnd);
      at += dur + gap + Math.random() * 0.04;
      gap += 0.04;
    }
  }

  // the hollow knock of a booted coconut
  thock(x, z) {
    if (!this.master || this.muted) return;
    const { pan, dist } = this._spatial(x, z);
    if (dist > 30) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const amp = 0.5 / (1 + dist * 0.2);
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(210 + Math.random() * 40, now);
    o.frequency.exponentialRampToValueAtTime(70, now + 0.09);
    const g = ctx.createGain();
    g.gain.setValueAtTime(amp, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    o.connect(g).connect(p).connect(this.fx);
    o.start(now);
    o.stop(now + 0.13);
  }

  // A dolphin vocalizing at the top of its leap: an echolocation click
  // train, a rising-then-falling FM whistle, and the soft slap of the tail
  // settling back in. Replaces the old blowhole chuff, which read as a
  // breath rather than an animal calling out.
  //
  // The click train runs the shared pink bed at 2.1-2.6x through a highpass
  // and a narrow bandpass, the way the old chuff dragged the same bed up to
  // build its own breath — pink noise has almost nothing above a kilohertz
  // at rest, so it has to be resampled fast to leave anything for the filter
  // to pass. The whistle is one FM sine (vibrato riding its own frequency)
  // swept up then down, and the tail is a short lowpass-swept noise burst,
  // quieter and darker than the clicks. Positional, and falls off the way
  // chuff did: a call carries a long way over flat water, which is exactly
  // the range the pod is heard from.
  dolphinCall(x, z, k = 1) {
    if (!this.master || this.muted) return;
    const { pan, dist } = this._spatial(x, z);
    if (dist > 180) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const amp = (0.58 + 0.3 * k) / (1 + dist * 0.016);
    const out = ctx.createStereoPanner();
    out.pan.value = pan;
    out.connect(this.fx);
    const noiseBuf = this.noiseBuf;
    const rand = (a, b) => a + Math.random() * (b - a);
    const floor = (v) => Math.max(v, 0.0002);

    // the click train (echolocation transient)
    const clickCount = 3 + Math.floor(Math.random() * 3);
    const clickPeak = floor(0.08 * amp);
    let ct = now;
    for (let i = 0; i < clickCount; i++) {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      src.playbackRate.value = rand(2.1, 2.6);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = rand(2600, 3800);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = rand(4200, 6800);
      bp.Q.value = 1.1;
      const g = ctx.createGain();
      const dur = 0.004 + Math.random() * 0.003;
      g.gain.setValueAtTime(0.0001, ct);
      g.gain.exponentialRampToValueAtTime(clickPeak, ct + 0.0008);
      g.gain.exponentialRampToValueAtTime(0.001, ct + dur);
      const offset = Math.random() * 3;
      src.connect(hp).connect(bp).connect(g).connect(out);
      src.start(ct, offset, dur + 0.01);
      src.stop(ct + dur + 0.02);
      ct += rand(0.014, 0.032);
    }

    // the whistle body: an FM sine sweep, up then down, with vibrato
    const wStart = now + 0.015;
    const wDur = rand(0.34, 0.52);
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const baseFreq = rand(1500, 2100);
    const peakFreq = baseFreq * rand(1.9, 2.5);
    const endFreq = Math.max(baseFreq * rand(0.65, 0.85), 60);
    osc.frequency.setValueAtTime(baseFreq, wStart);
    osc.frequency.exponentialRampToValueAtTime(peakFreq, wStart + wDur * 0.38);
    osc.frequency.exponentialRampToValueAtTime(endFreq, wStart + wDur);
    const vibrato = ctx.createOscillator();
    vibrato.type = 'sine';
    vibrato.frequency.value = rand(16, 26);
    const vibratoGain = ctx.createGain();
    vibratoGain.gain.value = rand(25, 55);
    vibrato.connect(vibratoGain).connect(osc.frequency);
    const wPeak = floor(0.12 * amp);
    const wGain = ctx.createGain();
    wGain.gain.setValueAtTime(0.0001, wStart);
    wGain.gain.exponentialRampToValueAtTime(wPeak, wStart + 0.025);
    wGain.gain.exponentialRampToValueAtTime(floor(wPeak * 0.55), wStart + wDur * 0.55);
    wGain.gain.exponentialRampToValueAtTime(0.001, wStart + wDur);
    osc.connect(wGain).connect(out);
    osc.start(wStart);
    osc.stop(wStart + wDur + 0.02);
    vibrato.start(wStart);
    vibrato.stop(wStart + wDur + 0.02);

    // the tail, settling back onto the water after the call
    const tStart = wStart + wDur * 0.55;
    const tDur = rand(0.22, 0.36);
    const tSrc = ctx.createBufferSource();
    tSrc.buffer = noiseBuf;
    tSrc.playbackRate.value = rand(1.4, 1.8);
    const tHP = ctx.createBiquadFilter();
    tHP.type = 'highpass';
    tHP.frequency.value = 700;
    const tLP = ctx.createBiquadFilter();
    tLP.type = 'lowpass';
    tLP.frequency.setValueAtTime(3800, tStart);
    tLP.frequency.exponentialRampToValueAtTime(850, tStart + tDur);
    const tPeak = floor(0.05 * amp);
    const tGain = ctx.createGain();
    tGain.gain.setValueAtTime(0.0001, tStart);
    tGain.gain.exponentialRampToValueAtTime(tPeak, tStart + 0.02);
    tGain.gain.exponentialRampToValueAtTime(0.001, tStart + tDur);
    const tOffset = Math.random() * 3;
    tSrc.connect(tHP).connect(tLP).connect(tGain).connect(out);
    tSrc.start(tStart, tOffset, tDur + 0.01);
    tSrc.stop(tStart + tDur + 0.02);
  }

  // A dugong's breath at the surface: the nostril valves open and it blows
  // in one short, hollow snort — two nostril tubes' worth of air, "pfah",
  // with a lick of water thrown off the snout — then draws the next breath
  // in a quieter half-second hiss before the valves shut again. The blow is
  // the shared pink bed resampled up (it has nothing above a kilohertz at
  // rest) through a lowpass that falls from 2.4 kHz to 450 Hz in a quarter
  // second, the way a burst out of a tube darkens as the pressure drops,
  // with a peaking boost near 700 Hz for the tube; the spatter is a short
  // brighter burst riding its front; the inhale is highpassed noise under a
  // lowpass that opens as the chest fills. Positional like the dolphin's
  // call but shorter-legged: a snort carries across the lagoon, not the bay.
  dugongSnort(x, z, k = 1) {
    if (!this.master || this.muted) return;
    const { pan, dist } = this._spatial(x, z);
    if (dist > 90) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const amp = (0.30 + 0.22 * k) / (1 + dist * 0.045);
    const out = ctx.createStereoPanner();
    out.pan.value = pan;
    out.connect(this.fx);
    const noiseBuf = this.noiseBuf;
    const rand = (a, b) => a + Math.random() * (b - a);
    const floor = (v) => Math.max(v, 0.0002);

    // the blow
    const bDur = rand(0.22, 0.32);
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.playbackRate.value = rand(1.6, 2.2);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.8;
    lp.frequency.setValueAtTime(rand(2200, 2700), now);
    lp.frequency.exponentialRampToValueAtTime(rand(380, 520), now + bDur);
    const pk = ctx.createBiquadFilter();
    pk.type = 'peaking';
    pk.frequency.value = rand(620, 820);
    pk.Q.value = 1.6;
    pk.gain.value = 7;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(floor(amp), now + 0.012);
    g.gain.exponentialRampToValueAtTime(floor(amp * 0.5), now + bDur * 0.45);
    g.gain.exponentialRampToValueAtTime(0.0005, now + bDur);
    src.connect(lp).connect(pk).connect(g).connect(out);
    src.start(now, Math.random() * 3, bDur + 0.02);
    src.stop(now + bDur + 0.03);

    // the water off the snout: a shorter, brighter spatter on the blow's front
    const sDur = 0.09;
    const s2 = ctx.createBufferSource();
    s2.buffer = noiseBuf;
    s2.playbackRate.value = rand(3, 4);
    const hp2 = ctx.createBiquadFilter();
    hp2.type = 'highpass';
    hp2.frequency.value = 1800;
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, now + 0.005);
    g2.gain.exponentialRampToValueAtTime(floor(amp * 0.28), now + 0.02);
    g2.gain.exponentialRampToValueAtTime(0.0003, now + 0.005 + sDur);
    s2.connect(hp2).connect(g2).connect(out);
    s2.start(now + 0.005, Math.random() * 3, sDur + 0.02);
    s2.stop(now + sDur + 0.04);

    // the inhale: quieter and longer, the tube opening upward as the chest fills
    const iStart = now + bDur + rand(0.05, 0.12), iDur = rand(0.35, 0.5);
    const s3 = ctx.createBufferSource();
    s3.buffer = noiseBuf;
    s3.playbackRate.value = rand(1.4, 1.8);
    const hp3 = ctx.createBiquadFilter();
    hp3.type = 'highpass';
    hp3.frequency.value = 500;
    const lp3 = ctx.createBiquadFilter();
    lp3.type = 'lowpass';
    lp3.Q.value = 1.2;
    lp3.frequency.setValueAtTime(900, iStart);
    lp3.frequency.exponentialRampToValueAtTime(2400, iStart + iDur * 0.7);
    lp3.frequency.exponentialRampToValueAtTime(700, iStart + iDur);
    const g3 = ctx.createGain();
    g3.gain.setValueAtTime(0.0001, iStart);
    g3.gain.exponentialRampToValueAtTime(floor(amp * 0.22), iStart + iDur * 0.35);
    g3.gain.exponentialRampToValueAtTime(0.0003, iStart + iDur);
    s3.connect(hp3).connect(lp3).connect(g3).connect(out);
    s3.start(iStart, Math.random() * 3, iDur + 0.02);
    s3.stop(iStart + iDur + 0.03);
  }

  // A leatherback's breath at the surface: a big animal blowing a lungful
  // out through a wide throat in one long, hollow "hhhaaah" (three quarters of
  // a second, far longer than the dugong's snort), then a gasped intake nearly
  // as long before the head goes back under. The blow is the pink bed
  // resampled up under a lowpass falling from 1.9 kHz to 320 Hz over its
  // length (a chest emptying, the throat closing) with a broad low peak for
  // the airway; the intake is highpassed noise under a lowpass that opens as
  // the lungs fill and shuts as they close. Loud: it carries across the bay.
  leatherbackBlow(x, z, k = 1) {
    if (!this.master || this.muted) return;
    const { pan, dist } = this._spatial(x, z);
    if (dist > 140) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const amp = (0.34 + 0.24 * k) / (1 + dist * 0.03);
    const out = ctx.createStereoPanner();
    out.pan.value = pan;
    out.connect(this.fx);
    const noiseBuf = this.noiseBuf;
    const rand = (a, b) => a + Math.random() * (b - a);
    const floor = (v) => Math.max(v, 0.0002);

    // the blow
    const bDur = rand(0.62, 0.84);
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.playbackRate.value = rand(1.3, 1.7);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.7;
    lp.frequency.setValueAtTime(rand(1700, 2100), now);
    lp.frequency.exponentialRampToValueAtTime(rand(280, 360), now + bDur);
    const pk = ctx.createBiquadFilter();
    pk.type = 'peaking';
    pk.frequency.value = rand(380, 520);
    pk.Q.value = 1.1;
    pk.gain.value = 6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(floor(amp), now + 0.05);
    g.gain.exponentialRampToValueAtTime(floor(amp * 0.7), now + bDur * 0.4);
    g.gain.exponentialRampToValueAtTime(floor(amp * 0.3), now + bDur * 0.8);
    g.gain.exponentialRampToValueAtTime(0.0004, now + bDur);
    src.connect(lp).connect(pk).connect(g).connect(out);
    src.start(now, Math.random() * 3, bDur + 0.02);
    src.stop(now + bDur + 0.03);

    // water off the head as it breaks the surface: a bright spatter in front
    const sDur = 0.14;
    const s2 = ctx.createBufferSource();
    s2.buffer = noiseBuf;
    s2.playbackRate.value = rand(2.6, 3.4);
    const hp2 = ctx.createBiquadFilter();
    hp2.type = 'highpass';
    hp2.frequency.value = 1500;
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, now);
    g2.gain.exponentialRampToValueAtTime(floor(amp * 0.3), now + 0.02);
    g2.gain.exponentialRampToValueAtTime(0.0003, now + sDur);
    s2.connect(hp2).connect(g2).connect(out);
    s2.start(now, Math.random() * 3, sDur + 0.02);
    s2.stop(now + sDur + 0.03);

    // the gasp in: nearly as long, the airway opening then shutting
    const iStart = now + bDur + rand(0.08, 0.16), iDur = rand(0.5, 0.7);
    const s3 = ctx.createBufferSource();
    s3.buffer = noiseBuf;
    s3.playbackRate.value = rand(1.2, 1.6);
    const hp3 = ctx.createBiquadFilter();
    hp3.type = 'highpass';
    hp3.frequency.value = 380;
    const lp3 = ctx.createBiquadFilter();
    lp3.type = 'lowpass';
    lp3.Q.value = 1.0;
    lp3.frequency.setValueAtTime(700, iStart);
    lp3.frequency.exponentialRampToValueAtTime(2200, iStart + iDur * 0.6);
    lp3.frequency.exponentialRampToValueAtTime(500, iStart + iDur);
    const g3 = ctx.createGain();
    g3.gain.setValueAtTime(0.0001, iStart);
    g3.gain.exponentialRampToValueAtTime(floor(amp * 0.28), iStart + iDur * 0.4);
    g3.gain.exponentialRampToValueAtTime(0.0003, iStart + iDur);
    s3.connect(hp3).connect(lp3).connect(g3).connect(out);
    s3.start(iStart, Math.random() * 3, iDur + 0.02);
    s3.stop(iStart + iDur + 0.03);
  }

  // how far under the player's head is (0 air → 1 submerged, pre-smoothed)
  setUnderwater(k) {
    this.uwK = k;
  }

  // A body hitting the water, built from a recording of one. A single swept
  // noise burst never had the shape; a real splash has four parts:
  //  1. the impact: a broadband burst that pushes in over ~12 ms rather than
  //     clicking, humped at 1 kHz and falling about 5 dB an octave either
  //     side, down to a whisper by 90 ms and closing toward 950 Hz as the
  //     water folds over the hole (the recording's centroid drops to ~600 Hz
  //     seventy milliseconds in, where the thump is most of what is left);
  //  2. the thump under it: the body's own low band, 50 to 180 Hz, peaking a
  //     good 60 ms after the burst and outlasting it by as much again;
  //  3. the spray: a spatter humped near 1.5 kHz that fades over half a
  //     second, pricked with a scatter of droplet ticks, four or five to the
  //     hundred milliseconds, each well above the bed it lands on — past half
  //     a second the ticks are all that is left of the splash;
  //  4. the bubbles: the cavity itself ringing near 900 Hz as it closes, then
  //     a chorus of soft sine chirps between 400 Hz and 1.1 kHz, each rising
  //     a quarter to a half in pitch over 25 to 70 ms as it necks off, in the
  //     window 50 to 550 ms after impact. These are what make it read as
  //     water at all.
  // The recording rolls off about 5 dB an octave above 1 kHz in every window,
  // impact and spray alike, so one shelf over the whole event carries most of
  // that rather than each layer's filter fighting for it.
  // `intensity` is the size of the body: a toe in the shallows is short, high
  // and thin; a dive is long, low and heavy. Not positional: every caller is
  // the player's own body or something at the player's ear.
  splash(intensity = 0.6) {
    if (!this.master || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const k = Math.max(0, Math.min(1, intensity));
    const hit = 0.28 + 0.55 * k; // the impact's gain; every other layer hangs off it
    const white = this.whiteBuf;
    const R = (a, b) => a + Math.random() * (b - a);
    // the shared voicing: the recording's tilt, then an air lowpass (white
    // noise has a top octave a recording of water does not)
    const out = ctx.createBiquadFilter();
    out.type = 'highshelf';
    out.frequency.value = 1500;
    out.gain.value = -7;
    const air = ctx.createBiquadFilter();
    air.type = 'lowpass';
    air.frequency.value = 10000;
    air.Q.value = 0.5;
    out.connect(air).connect(this.fx);
    // a noise voice: white through one bandpass (and an optional lowpass on
    // its upper skirt) into one gain, running from t0 to t1
    const voice = (freq, q, t0, t1, lp = 0) => {
      const s = ctx.createBufferSource();
      s.buffer = white;
      s.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = 0;
      let tail = s.connect(f);
      if (lp) {
        const l = ctx.createBiquadFilter();
        l.type = 'lowpass';
        l.frequency.value = lp;
        l.Q.value = 0.6;
        tail = tail.connect(l);
      }
      tail.connect(g).connect(out);
      s.start(t0, Math.random() * white.duration);
      s.stop(t1);
      return { f, g };
    };
    // a bubble: a sine whose pitch climbs as the bubble necks off and closes
    const chirp = (at, f0, rise, d, a) => {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(f0, at);
      o.frequency.exponentialRampToValueAtTime(f0 * rise, at + d);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(a, at + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, at + d + 0.02);
      o.connect(g).connect(out);
      o.start(at);
      o.stop(at + d + 0.03);
    };

    // 1. the impact, its band closing down as the water folds over
    {
      const v = voice(1150 - 100 * k, 1.0, now, now + 0.45);
      v.f.frequency.setValueAtTime(1150 - 100 * k, now + 0.05);
      v.f.frequency.exponentialRampToValueAtTime(950, now + 0.085);
      v.g.gain.setValueAtTime(0, now);
      v.g.gain.linearRampToValueAtTime(hit, now + 0.012);
      v.g.gain.setValueAtTime(hit, now + 0.046);
      v.g.gain.exponentialRampToValueAtTime(hit * 0.5, now + 0.064);
      v.g.gain.exponentialRampToValueAtTime(hit * 0.15, now + 0.098);
      v.g.gain.exponentialRampToValueAtTime(hit * 0.03, now + 0.20);
      v.g.gain.exponentialRampToValueAtTime(0.0001, now + 0.40);
      // the cavity ringing as it closes
      chirp(now + 0.004, R(780, 950) * (1.1 - 0.25 * k), 1.12, 0.035, hit * 0.04);
    }

    // 2. the thump: a narrow low band needs a big gain to carry any energy,
    // and a lowpass on its skirt so that gain does not leak into the mids
    {
      const v = voice(90 + 30 * (1 - k), 0.9, now, now + 0.21, 180);
      const a = hit * (0.45 + 0.9 * k);
      v.g.gain.setValueAtTime(0, now + 0.012);
      v.g.gain.linearRampToValueAtTime(a * 0.6, now + 0.035);
      v.g.gain.linearRampToValueAtTime(a, now + 0.07);
      v.g.gain.setValueAtTime(a, now + 0.085);
      v.g.gain.exponentialRampToValueAtTime(a * 0.16, now + 0.12);
      v.g.gain.exponentialRampToValueAtTime(a * 0.1, now + 0.14);
      v.g.gain.exponentialRampToValueAtTime(0.0001, now + 0.20);
    }

    // 3. the spray
    const len = 0.35 + 0.35 * k; // how long the droplets keep landing
    {
      const t0 = now + 0.03, t1 = now + len + 0.3;
      const v = voice(1800, 0.6, t0, t1 + 0.05);
      v.f.frequency.setValueAtTime(1800, t0);
      v.f.frequency.exponentialRampToValueAtTime(1200, t1);
      const a = hit * 0.2;
      v.g.gain.setValueAtTime(0, t0);
      v.g.gain.linearRampToValueAtTime(a, now + 0.09);
      v.g.gain.setValueAtTime(a, now + 0.17);
      v.g.gain.exponentialRampToValueAtTime(a * 0.3, now + 0.3);
      v.g.gain.exponentialRampToValueAtTime(a * 0.1, now + len);
      v.g.gain.exponentialRampToValueAtTime(0.0001, t1);
      // a little near-DC noise on the spray's gain so it never sits still
      const wob = ctx.createBufferSource();
      wob.buffer = this.noiseBuf;
      wob.loop = true;
      wob.playbackRate.value = 0.5;
      const wf = ctx.createBiquadFilter();
      wf.type = 'bandpass';
      wf.frequency.value = 25;
      wf.Q.value = 0.5;
      const wg = ctx.createGain();
      wg.gain.setValueAtTime(0, t0);
      wg.gain.linearRampToValueAtTime(a * 1.5, now + 0.15);
      wg.gain.exponentialRampToValueAtTime(a * 0.2, now + len);
      wg.gain.linearRampToValueAtTime(0, t1);
      wob.connect(wf).connect(wg).connect(v.g.gain);
      wob.start(t0, Math.random() * 3);
      wob.stop(t1);
      // the droplets: three tick voices, one per brightness, each with a
      // time-sorted schedule so one gain param carries every tick in it
      const voices = [2400, 3400, 5000].map((fc) => voice(fc * R(0.9, 1.1), 2.5, t0, t1));
      const last = [t0, t0, t0];
      const times = [];
      const n = Math.round(12 + 18 * k);
      for (let i = 0; i < n; i++) times.push(0.03 + Math.random() * (len + 0.1));
      times.sort((p, q) => p - q);
      for (const tt of times) {
        const vi = Math.floor(Math.random() * 3);
        const at = Math.max(now + tt, last[vi] + 0.003);
        const fall = Math.exp(-tt / (0.2 + 0.2 * k)); // the spatter thins
        const ta = a * R(1.5, 4.5) * fall;
        const d = R(0.004, 0.012);
        const g = voices[vi].g.gain;
        g.setValueAtTime(0.0001, at);
        g.linearRampToValueAtTime(ta, at + 0.0015);
        g.exponentialRampToValueAtTime(0.0001, at + d);
        last[vi] = at + d;
      }
    }

    // 4. the bubbles: many and soft; the big ones ring lower, longer and
    // a little softer still
    {
      const n = 10 + Math.round(10 * k + Math.random());
      for (let i = 0; i < n; i++) {
        const f0 = R(450, 1100) * (1.1 - 0.2 * k);
        const d = R(0.025, 0.05) * Math.pow(700 / f0, 0.7);
        const a = hit * R(0.018, 0.033) * Math.sqrt(f0 / 700);
        chirp(now + 0.05 + Math.random() * (0.2 + 0.3 * k), f0, R(1.15, 1.5), d, a);
      }
    }
  }

  // one exhaled bubble: a tiny sine blip curling upward in pitch
  bubble() {
    if (!this.master || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sine';
    const f0 = 260 + Math.random() * 240;
    o.frequency.setValueAtTime(f0, now);
    o.frequency.exponentialRampToValueAtTime(f0 * (2.1 + Math.random()), now + 0.09);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.05 + Math.random() * 0.05, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    o.connect(g).connect(this.fx);
    o.start(now);
    o.stop(now + 0.12);
  }

  setRain(k) {
    if (!this.rainHi) return;
    const now = this.ctx.currentTime;
    this.rainHi.g.gain.setTargetAtTime(k * 0.5, now, 0.8);
    this.rainLo.g.gain.setTargetAtTime(k * 0.28, now, 0.8);
  }

  // A thunderclap, `delay` seconds after its flash (distance / 343 m/s, which
  // the caller works out). thunder.js builds the sound; what happens here is
  // the geometry of it: how far off the bolt read, and which way to point it.
  // `from` (the strike point) pans the whole thing to that bearing.
  thunder(delay = 1, intensity = 1, from = null) {
    if (!this.master || this.muted) return;
    const ctx = this.ctx;

    let out = this.fx;
    if (from) {
      const { pan } = this._spatial(from.x, from.z);
      out = ctx.createStereoPanner();
      out.pan.value = pan;
      out.connect(this.fx);
    }

    // How far off the bolt read: 0 for one overhead, 0.85 for one out past
    // two kilometres. Flatter than the delay itself, because the air only
    // starts eating the crack in earnest past the first few hundred metres —
    // a strike 400 m out is still sharp, one at 2.4 km is all boom.
    const far = Math.min(Math.max(delay, 0) / 7, 1);
    const dist = 0.85 * Math.pow(far, 0.75);
    // The synth carries distance in its own voice — a far bolt arrives
    // duller, slacker and more smeared — so leaning on the caller's
    // inverse-distance law at full strength on top of that thins the far ones
    // twice over and loses them under the rain. Take the edge off it. The 3 is
    // a ceiling rather than a gain: every strike is hard-limited on its way
    // out, and one in the shallows simply sits on that ceiling.
    const clap = 3 * Math.pow(Math.min(Math.max(intensity, 0), 1.4), 0.8);
    thunderStrike(ctx, out, {
      at: ctx.currentTime + Math.max(delay, 0.04),
      dist,
      amp: clap,
    });
  }

  // Thunder's noise beds are megabytes of it and cost tens of milliseconds to
  // generate, and only a thunderstorm ever wants them. weather.js primes them
  // as the sky turns rather than letting the first bolt pay mid-flash.
  warmThunder() {
    if (this.ctx) primeThunder(this.ctx);
  }

  // The volcano clearing its throat, five kilometres out. `delay` is the time
  // the sound spends crossing that water (~14.6 s at 343 m/s), so this is
  // fired the instant you see the pulse and simply arrives late. Sub-100 Hz
  // noise swelling in over a couple of seconds and sinking away over five or
  // six, under a near-infrasonic sine — deliberately quiet, more a pressure
  // in the room than a sound, and easy to miss if you aren't listening.
  rumble(delay = 14.6, intensity = 1) {
    if (!this.master || this.muted) return 0;
    const ctx = this.ctx;
    const at = ctx.currentTime + Math.max(delay, 0);
    const amp = 0.16 * Math.min(Math.max(intensity, 0), 1.4);
    const swell = 1.6 + Math.random() * 1.2;
    const fade = 5.5 + Math.random() * 3;
    const ends = at + swell + fade;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    src.playbackRate.value = 0.26 + Math.random() * 0.12; // drag the noise down
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(95, at);
    lp.frequency.exponentialRampToValueAtTime(38, ends);  // and darker as it goes
    lp.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(Math.max(amp, 0.001), at + swell);
    g.gain.exponentialRampToValueAtTime(0.0001, ends);
    src.connect(lp).connect(g).connect(this.fx);
    src.start(at, Math.random() * 3);
    src.stop(ends + 0.2);

    // the half you feel rather than hear
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(34 + Math.random() * 8, at);
    o.frequency.exponentialRampToValueAtTime(21, ends);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, at);
    og.gain.exponentialRampToValueAtTime(Math.max(amp * 0.7, 0.001), at + swell * 0.8);
    og.gain.exponentialRampToValueAtTime(0.0001, ends);
    o.connect(og).connect(this.fx);
    o.start(at);
    o.stop(ends + 0.2);
    return delay;
  }

  // Listen to one thing at a time. `null` is the island's full mix; a layer
  // id ('surf-a', 'wind', 'uw'...) is that bed alone; 'fx' is the one-shots
  // alone; `false` is silence. Only the component viewer ever calls this.
  solo(sel = null) {
    if (!this.master) return;
    const now = this.ctx.currentTime;
    const all = sel === null || sel === undefined;
    for (const l of this.layers) {
      l.solo.gain.setTargetAtTime(all || l.id === sel ? 1 : 0, now, 0.08);
    }
    this.fx.gain.setTargetAtTime(all || sel === 'fx' ? 1 : 0, now, 0.08);
  }

  setVolume(v) {
    this.volume = v;
    if (this.ctx && this.master && !this.muted) {
      this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.15);
    }
  }

  // The two surf layers pan to their surge beaches, but they read the zone
  // bearings once at start() and reseedSwash() swaps those objects out from
  // under them on every new island. Re-point them at the current coast.
  refreshZones() {
    for (const l of this.layers) {
      if (l.kind !== 'zone') continue;
      const z = ZONES[l.id === 'surf-a' ? 0 : 1];
      l.az = z.az;
      l.width = z.width; // the arc the emitter slides along
    }
  }

  setMuted(m) {
    this.muted = m;
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, 0.4);
    }
  }
}
