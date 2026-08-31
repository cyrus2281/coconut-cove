// The whale shark as an asset — nine metres of it, on the blacktip's rig
// (shark.js): superelliptic ribs swept along a travelling-wave spine flexed
// on the CPU, so the fins, the eyes and above all the MOUTH can ride the
// moving frames. What makes it a whale shark and not a scaled blacktip:
//
//   * the head is broad and flattened, and the loft does not taper to a nose
//     point — it ends at t = 0 in a lip-line ring, the TERMINAL mouth. A
//     gullet scoop seals that ring from inside (painted: pale floor, gill
//     arches, dark throat), and the rig's `gape` input drops the lower lip
//     (the first stations' sections lerp between a closed and an open table)
//     so the slot slowly works as it filter-feeds;
//   * the eyes are small and set far down on the corners of that head;
//   * three longitudinal ridges run down each flank — real geometry, a swell
//     of the rib radius at fixed girth stations, the lowest hardening into
//     the caudal keel — echoed again in the bump map;
//   * the caudal fin is the tall sweeping semilunate crescent;
//   * and the hide is the checkerboard: rows of pale spots following the
//     flank with bars between the rows on the back, over deep blue-grey.
//
// Nose +x, origin at mid-length, like every fish here. The hide is painted
// once and shared; the geometry is per animal. world/whaleshark.js drives
// the rare visit; the /components page shows one alone.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { uwPatch } from '../world/underwater.js';

export const WHALESHARK_LEN = 9.0;         // nose to tail tip, metres
const L = WHALESHARK_LEN;
const NS = 200, NR = 56, RW = NR + 1;      // spine slices, girth ring
const IC = Math.round(0.86 * NS);          // past here the tail is a rigid block
const TC = IC / NS;
const MI = Math.round(0.10 * NS);          // the gape reaches back to here
const SD = 5;                              // gullet scoop depth, rings

const AX_X = new THREE.Vector3(1, 0, 0), AX_Y = new THREE.Vector3(0, 1, 0),
  AX_Z = new THREE.Vector3(0, 0, 1);

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
function smoothstep(a, b, x) { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }

// monotone cubic hermite through [[x,y],...] (shark.js's curve helper)
function curve(pts) {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), n = xs.length, m = new Array(n);
  for (let i = 0; i < n; i++) {
    if (i === 0) m[i] = (ys[1] - ys[0]) / (xs[1] - xs[0]);
    else if (i === n - 1) m[i] = (ys[n - 1] - ys[n - 2]) / (xs[n - 1] - xs[n - 2]);
    else m[i] = (ys[i + 1] - ys[i - 1]) / (xs[i + 1] - xs[i - 1]);
  }
  for (let i = 0; i < n - 1; i++) {
    const d = (ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]);
    if (d === 0) { m[i] = 0; m[i + 1] = 0; } else {
      const a = m[i] / d, b = m[i + 1] / d, s = Math.hypot(a, b);
      if (s > 3) { m[i] = (3 * a / s) * d; m[i + 1] = (3 * b / s) * d; }
    }
  }
  return function (x) {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (i < n - 2 && x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], s = (x - xs[i]) / h, s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * ys[i] + (s3 - 2 * s2 + s) * h * m[i]
      + (-2 * s3 + 3 * s2) * ys[i + 1] + (s3 - s2) * h * m[i + 1];
  };
}

// seeded value noise, period 256 on both axes so the girth wrap has no seam
const GN = 256, grid = new Float32Array(GN * GN);
{
  const rnd = mulberry32(30281);
  for (let i = 0; i < grid.length; i++) grid[i] = rnd();
}
function nz(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const g = (a, b) => grid[((b & 255) << 8) + (a & 255)];
  const a = g(xi, yi), b = g(xi + 1, yi), c = g(xi, yi + 1), d = g(xi + 1, yi + 1);
  const top = a + (b - a) * u;
  return top + ((c + (d - c) * u) - top) * v;
}
const fbm = (x, y) => 0.58 * nz(x, y) + 0.28 * nz(x * 2, y * 2) + 0.14 * nz(x * 4, y * 4);

// ------------------------------------------------------------- body profiles
// every value is a fraction of the total length. halfH(0) is the CLOSED
// mouth slot: the loft opens at the nose instead of tapering shut, and the
// gullet scoop below caps the ring.
const halfW = curve([[0, 0.052], [0.02, 0.062], [0.05, 0.070], [0.10, 0.077],
  [0.18, 0.082], [0.28, 0.086], [0.38, 0.085], [0.50, 0.077], [0.62, 0.063],
  [0.72, 0.048], [0.80, 0.034], [0.86, 0.022], [0.92, 0.013], [0.97, 0.005], [1, 0.0008]]);
const halfH = curve([[0, 0.003], [0.01, 0.032], [0.03, 0.052], [0.06, 0.061],
  [0.10, 0.068], [0.15, 0.074], [0.22, 0.080], [0.30, 0.086], [0.40, 0.088],
  [0.52, 0.082], [0.62, 0.070], [0.72, 0.055], [0.80, 0.040], [0.86, 0.028],
  [0.92, 0.017], [0.97, 0.007], [1, 0.001]]);
// resting spine line (the mouth sits low on the head's blunt front wall, and
// the chin line sweeps up to meet it) and the sweep amplitude: the head near
// still, the work all in the tail
const ycC = curve([[0, -0.018], [0.04, -0.010], [0.10, -0.003], [0.25, 0.003],
  [0.5, 0.003], [0.72, 0.001], [0.86, 0], [0.91, 0.012], [0.95, 0.030], [1, 0.060]]);
const ampC = curve([[0, 0.004], [0.15, 0.0045], [0.3, 0.008], [0.5, 0.018],
  [0.7, 0.034], [0.85, 0.048], [1, 0.062]]);
// superellipse exponents: the flat-topped back over a rounder belly
const nTopC = curve([[0, 3.8], [0.10, 3.7], [0.25, 3.1], [0.45, 2.7], [0.7, 2.4], [1, 2.1]]);
const nBotC = curve([[0, 2.6], [0.10, 2.6], [0.3, 2.5], [0.7, 2.3], [1, 2.1]]);

// countershading boundary, circumferential: 0 dorsal midline, 0.5 belly line
const bnd = curve([[0, 0.30], [0.08, 0.32], [0.2, 0.345], [0.4, 0.365],
  [0.6, 0.375], [0.8, 0.39], [1, 0.42]]);

// the three flank ridges (plus the dorsal midline's own low crest): a
// gaussian swell of the rib radius at fixed girth stations, waking behind
// the head; the lowest hardens into the caudal keel at the peduncle
const RIDGES = [
  { a: 0.0, w: 0.016, k: 0.045 },              // dorsal midline crest
  { a: 0.085, w: 0.018, k: 0.085 },            // upper, shoulder of the back
  { a: 0.165, w: 0.020, k: 0.095 },            // mid-flank
  { a: 0.255, w: 0.022, k: 0.075, keel: true },  // lower — becomes the keel
];
function ridgeK(t, a) {
  const on = smoothstep(0.13, 0.25, t) * (1 - smoothstep(0.80, 0.92, t));
  let k = 0;
  for (const r of RIDGES) {
    let amp = r.k * on;
    if (r.keel) amp += 0.075 * Math.exp(-Math.pow((t - 0.86) / 0.05, 2));
    k += amp * Math.exp(-Math.pow((a - r.a) / r.w, 2));
  }
  return 1 + k;
}

// ------------------------------------------------------------------- the hide
// The checkerboard. Rows of pale spots at fixed girth stations, so they
// follow the flank nose to tail; girth-direction bars lace the rows together
// over the back; the spots shrink toward the belly and the tail and crowd
// small over the head; all of it on deep blue-grey over a pale belly, with
// the five giant gill slits and the ridge lines pressed into the bump map.
const SKIN_W = 768, SKIN_H = 1536;

function whaleSharkSkin() {
  const W = SKIN_W, H = SKIN_H;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(W, H), d = img.data;
  const cTop = [0x28, 0x33, 0x3c], cMid = [0x36, 0x45, 0x50], cLow = [0x4a, 0x5a, 0x63];
  const cBrd = [0xb9, 0xc4, 0xc2], cBel = [0xe6, 0xeb, 0xe8];
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  let o = 0;
  for (let py = 0; py < H; py++) {
    const v = py / (H - 1), b = bnd(v);
    for (let px = 0; px < W; px++) {
      const u = px / W, a = u <= 0.5 ? u : 1 - u;
      const n = fbm(u * 256, v * 512), nf = nz(u * W * 0.7, v * H * 0.7);
      const q = Math.min(1, a / b);
      let col = q < 0.6 ? mix(cTop, cMid, q / 0.6) : mix(cMid, cLow, (q - 0.6) / 0.4);
      const qb = clamp((a - b) / (0.5 - b), 0, 1);
      const ven = mix(cBrd, cBel, smoothstep(0, 0.5, qb));
      const m = smoothstep(b - 0.02, b + 0.014, a);
      col = mix(col, ven, m);
      // broad tonal patchiness of the ground, then fine denticle speckle
      const k = (1 + (n - 0.5) * 0.16 * (1 - m * 0.7)) * (1 + (nf - 0.5) * 0.05);
      d[o++] = clamp(col[0] * k, 0, 255);
      d[o++] = clamp(col[1] * k, 0, 255);
      d[o++] = clamp(col[2] * k, 0, 255);
      d[o++] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // features are drawn once on the left flank, then mirrored across the girth
  const fx = document.createElement('canvas');
  fx.width = W; fx.height = H;
  const f = fx.getContext('2d');
  const rand = mulberry32(52281);
  f.lineCap = 'round';

  // ridge echoes under the pattern: a lit crest and a soft shadow alongside
  for (const r of RIDGES) {
    if (r.a === 0) continue; // the midline crest reads off the geometry alone
    const x = r.a * W;
    for (const [dx, col, w] of [
      [3.5, 'rgba(16,22,27,0.20)', 5],
      [0, 'rgba(214,224,224,0.14)', 3.5],
    ]) {
      f.strokeStyle = col; f.lineWidth = w;
      f.beginPath();
      f.moveTo(x + dx, 0.16 * H);
      f.lineTo(x + dx, (r.keel ? 0.90 : 0.86) * H);
      f.stroke();
    }
  }

  // one spot: a soft halo under a bright core, tone jittered per spot
  const spot = (x, y, r, k = 1) => {
    const tt = rand();
    const core = tt < 0.5 ? '223,233,230' : tt < 0.85 ? '232,240,238' : '214,228,229';
    f.fillStyle = `rgba(${core},${0.16 * k})`;
    f.beginPath(); f.arc(x, y, r * 1.5, 0, Math.PI * 2); f.fill();
    f.fillStyle = `rgba(${core},${0.82 * k})`;
    f.beginPath(); f.arc(x, y, r, 0, Math.PI * 2); f.fill();
  };

  // the rows. Fixed girth stations follow the flank; alternate rows shift by
  // half a step so the lattice checkers; spots shrink toward belly and tail.
  const ROWS = [
    { a: 0.030, r: 8.5 }, { a: 0.072, r: 10.5 }, { a: 0.115, r: 11.5 },
    { a: 0.158, r: 11.5 }, { a: 0.200, r: 10.5 }, { a: 0.244, r: 9.5 },
    { a: 0.288, r: 8 }, { a: 0.328, r: 6 },
  ];
  const V0 = 0.145, DV0 = 0.0175; // rows start behind the head; base spacing
  const cols = []; // per row: spot centres, for the bars below
  for (let ri = 0; ri < ROWS.length; ri++) {
    const row = ROWS[ri];
    const pts = [];
    let v = V0 + (ri % 2) * DV0 * 0.5;
    while (v < 0.965) {
      const taper = 1 - 0.45 * v;
      if (row.a < bnd(v) - 0.035 && rand() > 0.06) { // the odd gap is real
        const x = (row.a + (rand() - 0.5) * 0.012) * W;
        const y = (v + (rand() - 0.5) * 0.004) * H;
        pts.push({ x, y, r: row.r * taper * (0.82 + rand() * 0.32) });
        spot(x, y, pts[pts.length - 1].r);
      }
      v += DV0 * (1 - 0.38 * v) * (0.92 + rand() * 0.16);
    }
    cols.push(pts);
  }
  // the bars: girth-direction rungs between the first rows' spots — the
  // lattice that makes the back read as a checkerboard
  f.lineCap = 'butt';
  for (let ri = 0; ri < 4; ri++) {
    const a0 = ri ? ROWS[ri].a : 0.004, a1 = ROWS[ri + 1].a;
    const pts = cols[ri];
    for (let i = 0; i + 1 < pts.length; i++) {
      if (rand() < 0.2) continue;
      const y = (pts[i].y + pts[i + 1].y) / 2;
      const wBar = pts[i].r * (0.85 + rand() * 0.4);
      f.fillStyle = `rgba(216,228,226,${0.4 + rand() * 0.16})`;
      f.fillRect((a0 + 0.012) * W, y - wBar / 2, (a1 - a0 - 0.024) * W, wBar);
    }
  }
  f.lineCap = 'round';
  // the head is dusted with smaller spots, densest over the flat crown and
  // running right down to the lip margin the way the real pattern does
  for (let i = 0; i < 260; i++) {
    const a = Math.pow(rand(), 1.5) * 0.30;
    const v = 0.008 + rand() * 0.14;
    if (a > bnd(v) - 0.04) continue;
    spot(a * W, v * H, (2.6 + rand() * 3.4) * (0.7 + v * 2), 0.9);
  }
  for (let i = 0; i < 70; i++) { // the lip's own fine dusting
    const a = rand() * 0.30;
    const v = 0.006 + rand() * 0.024;
    spot(a * W, v * H, 1.6 + rand() * 1.8, 0.8);
  }
  // and the tail keeps checkering right down the caudal wedge, finer
  for (let i = 0; i < 90; i++) {
    const a = rand() * 0.28;
    const v = 0.90 + rand() * 0.075;
    if (a > bnd(v) - 0.04) continue;
    spot(a * W, v * H, 2.2 + rand() * 2.6, 0.8);
  }

  // five giant gill slits, tall on the flank, raked back toward the belly
  const gv = [0.175, 0.198, 0.221, 0.243, 0.264], gl = [0.72, 0.84, 0.94, 1, 0.9];
  for (let i = 0; i < 5; i++) {
    const y0 = gv[i] * H, a0 = 0.06, a1 = a0 + 0.24 * gl[i];
    const lean = 0.016 * H;
    f.beginPath();
    f.moveTo(a0 * W, y0 - lean * 0.4);
    f.bezierCurveTo((a0 + 0.06) * W, y0 + lean * 0.2, (a1 - 0.05) * W, y0 + lean * 0.7, a1 * W, y0 + lean);
    f.strokeStyle = 'rgba(14,19,23,0.82)'; f.lineWidth = 6.5; f.stroke();
    f.beginPath();
    f.moveTo(a0 * W, y0 - lean * 0.4 + 5);
    f.bezierCurveTo((a0 + 0.06) * W, y0 + lean * 0.2 + 5, (a1 - 0.05) * W, y0 + lean * 0.7 + 5, a1 * W, y0 + lean + 5);
    f.strokeStyle = 'rgba(206,218,218,0.22)'; f.lineWidth = 3; f.stroke();
  }

  // the eye's socket shading: the ball itself is a mesh on the head's corner
  {
    const ex = 0.315 * W, ey = 0.058 * H;
    const eg = f.createRadialGradient(ex, ey, 2, ex, ey, 16);
    eg.addColorStop(0, 'rgba(24,28,31,0.6)');
    eg.addColorStop(0.6, 'rgba(24,28,31,0.22)');
    eg.addColorStop(1, 'rgba(24,28,31,0)');
    f.fillStyle = eg;
    f.beginPath(); f.arc(ex, ey, 16, 0, Math.PI * 2); f.fill();
  }
  // the lip: the loft's first rows ARE the mouth rim, so darken them, and
  // fold a short labial crease back from the corner
  const lip = f.createLinearGradient(0, 0, 0, 0.012 * H);
  lip.addColorStop(0, 'rgba(16,21,25,0.85)');
  lip.addColorStop(1, 'rgba(16,21,25,0)');
  f.fillStyle = lip;
  f.fillRect(0, 0, W, 0.012 * H);
  f.beginPath(); f.moveTo(0.245 * W, 0.004 * H); f.lineTo(0.258 * W, 0.020 * H);
  f.strokeStyle = 'rgba(30,38,43,0.5)'; f.lineWidth = 4; f.stroke();
  // nostril dashes on the upper lip margin
  f.beginPath(); f.moveTo(0.055 * W, 0.006 * H); f.lineTo(0.075 * W, 0.008 * H);
  f.strokeStyle = 'rgba(20,26,30,0.6)'; f.lineWidth = 4; f.stroke();
  // cloaca
  f.fillStyle = 'rgba(70,76,74,0.5)';
  f.beginPath(); f.ellipse(0.49 * W, 0.615 * H, 5, 3.4, 0, 0, Math.PI * 2); f.fill();

  ctx.drawImage(fx, 0, 0);
  ctx.save(); ctx.translate(W, 0); ctx.scale(-1, 1); ctx.drawImage(fx, 0, 0); ctx.restore();

  // bump map: denticle grain, the ridge crests raised, the gills grooved in
  const bw = W >> 1, bh = H >> 1;
  const bcv = document.createElement('canvas');
  bcv.width = bw; bcv.height = bh;
  const bx = bcv.getContext('2d');
  const bimg = bx.createImageData(bw, bh), bd = bimg.data;
  let p = 0;
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const u = x / bw, v = y / bh, a = u <= 0.5 ? u : 1 - u;
      let g = 128 + (nz(u * bw * 2, v * bh * 2) - 0.5) * 58 + (fbm(u * 256, v * 512) - 0.5) * 22;
      // the ridges again, as relief this time
      const t = v;
      for (const r of RIDGES) {
        if (r.a === 0) continue;
        let amp = 60 * smoothstep(0.13, 0.25, t) * (1 - smoothstep(0.80, 0.92, t));
        if (r.keel) amp += 46 * Math.exp(-Math.pow((t - 0.86) / 0.05, 2));
        g += amp * Math.exp(-Math.pow((a - r.a) / (r.w * 0.8), 2));
      }
      bd[p++] = g; bd[p++] = g; bd[p++] = g; bd[p++] = 255;
    }
  }
  bx.putImageData(bimg, 0, 0);
  bx.globalAlpha = 0.5;
  bx.drawImage(fx, 0, 0, bw, bh);
  bx.save(); bx.translate(bw, 0); bx.scale(-1, 1); bx.drawImage(fx, 0, 0, bw, bh); bx.restore();

  const mk = (c, srgb) => {
    const t = new THREE.CanvasTexture(c);
    t.flipY = false;                        // v runs nose -> tail down the canvas
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 8;
    return t;
  };
  return { map: mk(cv, true), bump: mk(bcv, false) };
}

// the inside of the mouth, seen whenever the gape parts: pale wet tissue on
// the floor, a dimmer roof, and the ring of gill arches standing dark in
// front of the throat — the filter, which is the whole reason the mouth is
// open in the first place. u wraps the rim (0 roof centre, 0.5 floor
// centre), v runs rim to throat.
function mouthSkin() {
  const W = 256, H = 128;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  const img = c.createImageData(W, H), d = img.data;
  let o = 0;
  for (let py = 0; py < H; py++) {
    const v = py / (H - 1);
    for (let px = 0; px < W; px++) {
      const u = px / W;
      const floorK = 0.5 - 0.5 * Math.cos(u * Math.PI * 2); // 1 at the floor centre
      // pale tissue, brighter on the floor, dimming into the dark throat.
      // The first stretch behind the rim stays DARK lip tissue on both jaws:
      // a mouth carried barely parted then reads as a seam, and the pale
      // floor only shows once a real gape exposes the deeper rings.
      let g = 120 + 62 * floorK;
      g *= 0.22 + 0.78 * smoothstep(0.12, 0.30, v);
      const throat = smoothstep(0.62, 0.97, v);
      const n = nz(u * 96, v * 48);
      g *= (1 - 0.82 * throat) * (0.94 + 0.12 * n);
      d[o++] = g * 1.02; d[o++] = g * 0.97; d[o++] = g * 0.95; d[o++] = 255;
    }
  }
  c.putImageData(img, 0, 0);
  // the gill arches: paired dark bars with pale filter pads between, wrapped
  // around the back of the cavity, strongest on the sides the way the real
  // basket reads through an open mouth
  for (let b = 0; b < 10; b++) {
    const u = (b + 0.5) / 10;
    const k = Math.pow(Math.abs(Math.sin(u * Math.PI * 2)), 0.7);
    if (k < 0.1) continue;
    const x = u * W;
    const grad = c.createLinearGradient(0, 0.38 * H, 0, 0.95 * H);
    grad.addColorStop(0, 'rgba(52,50,48,0)');
    grad.addColorStop(0.35, `rgba(52,50,48,${0.55 * k})`);
    grad.addColorStop(1, `rgba(30,30,30,${0.7 * k})`);
    c.fillStyle = grad;
    c.fillRect(x - 4.5, 0.38 * H, 9, 0.57 * H);
    c.fillStyle = `rgba(226,220,210,${0.20 * k})`;
    c.fillRect(x + 7, 0.44 * H, 4, 0.42 * H);
    c.fillRect(x - 11, 0.44 * H, 4, 0.42 * H);
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// the fins carry the pattern too (the first dorsal most of all), painted on
// a small shared sheet: dark ground, spots shrinking toward the tip (u = span
// root -> tip, v = chord leading -> trailing edge)
function finSkin() {
  const W = 256, H = 256;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  const rand = mulberry32(70921);
  const g = c.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, '#46545e');
  g.addColorStop(1, '#38454f');
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  // pale leading-edge margin, darker membrane toward the trailing edge
  const le = c.createLinearGradient(0, 0, 0, H);
  le.addColorStop(0, 'rgba(215,226,226,0.28)');
  le.addColorStop(0.10, 'rgba(215,226,226,0)');
  le.addColorStop(0.78, 'rgba(12,17,21,0)');
  le.addColorStop(1, 'rgba(12,17,21,0.30)');
  c.fillStyle = le;
  c.fillRect(0, 0, W, H);
  for (let row = 0; row < 6; row++) {
    const v = 0.16 + row * 0.13;
    for (let u = 0.05 + (row % 2) * 0.05; u < 0.97; u += 0.105) {
      if (rand() < 0.14) continue;
      const r = (7.5 - u * 4.5) * (0.8 + rand() * 0.35);
      const x = (u + (rand() - 0.5) * 0.02) * W, y = (v + (rand() - 0.5) * 0.03) * H;
      c.fillStyle = 'rgba(222,232,230,0.18)';
      c.beginPath(); c.arc(x, y, r * 1.5, 0, Math.PI * 2); c.fill();
      c.fillStyle = 'rgba(222,232,230,0.8)';
      c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ---------------------------------------------------------------- materials
// Shared across the session (and never disposed by the components viewer,
// which is why its entry is marked shared). The skin is matte next to the
// blacktip's lacquer: big filter feeders wear their water dully.
let _mats = null;
function whaleSharkMaterials() {
  if (_mats) return _mats;
  const { map, bump } = whaleSharkSkin();
  _mats = {
    body: uwPatch(new THREE.MeshPhysicalMaterial({
      map, bumpMap: bump, bumpScale: 0.010,
      roughness: 0.60, metalness: 0, clearcoat: 0.30, clearcoatRoughness: 0.6,
    }), 'whaleshark'),
    fin: uwPatch(new THREE.MeshPhysicalMaterial({
      map: finSkin(), roughness: 0.62, metalness: 0,
      clearcoat: 0.25, clearcoatRoughness: 0.6, side: THREE.DoubleSide,
    }), 'whaleshark-fin'),
    finPale: uwPatch(new THREE.MeshPhysicalMaterial({
      color: 0xcdd6d4, roughness: 0.62, metalness: 0,
      clearcoat: 0.25, clearcoatRoughness: 0.6, side: THREE.DoubleSide,
    }), 'whaleshark-finpale'),
    mouth: uwPatch(new THREE.MeshPhysicalMaterial({
      map: mouthSkin(), roughness: 0.72, metalness: 0,
      clearcoat: 0.35, clearcoatRoughness: 0.4, side: THREE.DoubleSide,
    }), 'whaleshark-mouth'),
    eye: uwPatch(new THREE.MeshPhysicalMaterial({
      color: 0x0a0c0e, roughness: 0.08, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.04,
    }), 'whaleshark-eye'),
  };
  return _mats;
}

// ------------------------------------------------------------------ the fins
// Lofted foils like the blacktip's, but built as two open strips (suction
// and pressure face) instead of one welded ring: the underside of a paired
// fin is then its own material group, so the pectorals and pelvics can wear
// the pale ventral tone under the spotted top. DoubleSide shading makes the
// winding immaterial.
const rawFoil = (c) => 0.2969 * Math.sqrt(c) - 0.1260 * c - 0.3516 * c * c
  + 0.2843 * c * c * c - 0.1015 * c * c * c * c;
const F1 = rawFoil(1);
let FMAX = 0;
for (let i = 0; i <= 200; i++) { const c = i / 200, v = rawFoil(c) - c * F1; if (v > FMAX) FMAX = v; }
const foil = (c) => (rawFoil(c) - c * F1) / FMAX;

function finGeometry(spec, mirror) {
  const S = spec.stations;
  const cLe = curve(S.map((s) => [s.y, s.le])), cTe = curve(S.map((s) => [s.y, s.te]));
  const cTh = curve(S.map((s) => [s.y, s.th])), cOf = curve(S.map((s) => [s.y, s.off || 0]));
  const SP = spec.spanSeg || 24, CH = spec.chordSeg || 16, ms = mirror ? -1 : 1;
  const ymax = S[S.length - 1].y;
  const rowW = CH + 1, half = (SP + 1) * rowW;
  const pos = new Float32Array(half * 2 * 3), uv = new Float32Array(half * 2 * 2);
  let o = 0, q = 0;
  for (const sg of [1, -1]) {
    for (let i = 0; i <= SP; i++) {
      const sf = i / SP, y = ymax * sf;
      const le = cLe(y), te = cTe(y), th = Math.max(0, cTh(y)), of = cOf(y);
      for (let k = 0; k <= CH; k++) {
        const cf = k / CH;
        const x = le + (te - le) * cf, z = sg * th * foil(cf) + of;
        pos[o++] = -x * L; pos[o++] = y * L; pos[o++] = ms * z * L;
        uv[q++] = 0.03 + sf * 0.94;
        uv[q++] = 0.03 + cf * 0.94;
      }
    }
  }
  const nIdx = SP * CH * 6;
  const idx = new Uint16Array(nIdx * 2);
  let ii = 0;
  for (let h = 0; h < 2; h++) {
    const base = h * half;
    for (let i = 0; i < SP; i++) {
      for (let k = 0; k < CH; k++) {
        const a = base + i * rowW + k, b = base + (i + 1) * rowW + k;
        idx[ii++] = a; idx[ii++] = b; idx[ii++] = b + 1;
        idx[ii++] = a; idx[ii++] = b + 1; idx[ii++] = a + 1;
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.addGroup(0, nIdx, 0);
  g.addGroup(nIdx, nIdx, spec.paleUnder ? 1 : 0);
  g.computeVertexNormals();
  return g;
}

// t is the spine station the fin roots at; ay/az lift it off the spine in
// fractions of the local half-height/half-width; roll/pitch/yaw are degrees.
// The first dorsal is set far back and the caudal is the tall crescent.
const FINS = [
  { name: 'dorsal1', t: 0.50, ay: 0.82, az: 0,
    stations: [{ y: 0, le: 0, te: 0.130, th: 0.016 }, { y: 0.022, le: 0.010, te: 0.118, th: 0.014 },
      { y: 0.048, le: 0.030, te: 0.104, th: 0.011 }, { y: 0.072, le: 0.052, te: 0.094, th: 0.008 },
      { y: 0.092, le: 0.072, te: 0.089, th: 0.005 }, { y: 0.105, le: 0.086, te: 0.087, th: 0 }] },
  { name: 'dorsal2', t: 0.755, ay: 0.80, az: 0,
    stations: [{ y: 0, le: 0, te: 0.055, th: 0.009 }, { y: 0.015, le: 0.005, te: 0.049, th: 0.007 },
      { y: 0.030, le: 0.015, te: 0.043, th: 0.004 }, { y: 0.042, le: 0.028, te: 0.040, th: 0 }] },
  { name: 'pectoral', t: 0.225, ay: -0.55, az: 0.78, pair: true, roll: 72, yaw: -14,
    flutter: 0.03, paleUnder: true,
    stations: [{ y: 0, le: 0, te: 0.095, th: 0.013, off: 0 }, { y: 0.035, le: 0.012, te: 0.078, th: 0.010, off: 0.001 },
      { y: 0.070, le: 0.028, te: 0.064, th: 0.0075, off: 0.004 }, { y: 0.105, le: 0.050, te: 0.058, th: 0.005, off: 0.008 },
      { y: 0.135, le: 0.074, te: 0.064, th: 0.003, off: 0.013 }, { y: 0.160, le: 0.096, te: 0.099, th: 0, off: 0.018 }] },
  { name: 'pelvic', t: 0.575, ay: -0.75, az: 0.45, pair: true, roll: 142,
    stations: [{ y: 0, le: 0, te: 0.052, th: 0.007 }, { y: 0.016, le: 0.005, te: 0.046, th: 0.0055 },
      { y: 0.034, le: 0.015, te: 0.038, th: 0.0035 }, { y: 0.048, le: 0.026, te: 0.034, th: 0 }] },
  { name: 'anal', t: 0.775, ay: -0.82, az: 0, roll: 180,
    stations: [{ y: 0, le: 0, te: 0.050, th: 0.007 }, { y: 0.015, le: 0.005, te: 0.044, th: 0.0055 },
      { y: 0.030, le: 0.014, te: 0.036, th: 0.0035 }, { y: 0.042, le: 0.024, te: 0.032, th: 0 }] },
  { name: 'caudalUpper', t: TC, ay: 0, az: 0, pitch: 40, spanSeg: 30,
    stations: [{ y: 0, le: -0.020, te: 0.075, th: 0.016 }, { y: 0.04, le: -0.018, te: 0.070, th: 0.013 },
      { y: 0.08, le: -0.015, te: 0.062, th: 0.010 }, { y: 0.12, le: -0.011, te: 0.050, th: 0.007 },
      { y: 0.16, le: -0.006, te: 0.036, th: 0.0045 }, { y: 0.20, le: 0.000, te: 0.020, th: 0.002 },
      { y: 0.225, le: 0.006, te: 0.012, th: 0 }] },
  { name: 'caudalLower', t: TC, ay: 0, az: 0, roll: 180, pitch: -38,
    stations: [{ y: 0, le: 0, te: 0.062, th: 0.013 }, { y: 0.03, le: 0.004, te: 0.052, th: 0.009 },
      { y: 0.06, le: 0.011, te: 0.040, th: 0.006 }, { y: 0.09, le: 0.021, te: 0.028, th: 0.003 },
      { y: 0.115, le: 0.030, te: 0.033, th: 0 }] },
];

// ------------------------------------------------------------- shared arrays
// Cross-sections, uv/index layout, rest normals, the rigid-tail bindings and
// the mouth-drop table depend only on the profiles, so they are computed
// once. Position/normal buffers, and the working section table the gape
// lerps into, are per animal.
let _shared = null;

const _tmpV = new THREE.Vector3();
const TS = new Float32Array(NS + 1);
for (let i = 0; i <= NS; i++) TS[i] = i / NS;

function spineEval(t, ph, amp, out) {
  return out.set((0.5 - t) * L, ycC(t) * L,
    ampC(t) * L * amp * Math.sin(Math.PI * 2 * (0.8 * t - ph)));
}

function buildFrames(P, F, U, S, ph, amp) {
  for (let i = 0; i <= NS; i++) spineEval(TS[i], ph, amp, P[i]);
  for (let i = 0; i <= NS; i++) {
    _tmpV.copy(P[Math.min(NS, i + 1)]).sub(P[Math.max(0, i - 1)]);
    F[i].copy(_tmpV).multiplyScalar(-1).normalize();
    S[i].crossVectors(F[i], AX_Y);
    if (S[i].lengthSq() < 1e-9) S[i].set(0, 0, 1);
    S[i].normalize();
    U[i].crossVectors(S[i], F[i]).normalize();
  }
}

function writeBody(pa, na, P, F, U, S, secY, secZ, nLoc) {
  let o = 0;
  for (let i = 0; i <= NS; i++) {
    const p = P[i], u = U[i], s = S[i];
    for (let j = 0; j < RW; j++) {
      const k = i * RW + j, y = secY[k], z = secZ[k];
      pa[o] = p.x + u.x * y + s.x * z;
      pa[o + 1] = p.y + u.y * y + s.y * z;
      pa[o + 2] = p.z + u.z * y + s.z * z;
      if (na) {
        const f = F[i], a = nLoc[o], b = nLoc[o + 1], c = nLoc[o + 2];
        na[o] = f.x * a + u.x * b + s.x * c;
        na[o + 1] = f.y * a + u.y * b + s.y * c;
        na[o + 2] = f.z * a + u.z * b + s.z * c;
      }
      o += 3;
    }
  }
}

function sharedParts() {
  if (_shared) return _shared;
  const V = (NS + 1) * RW;

  // superelliptic ribs in local (up, side) coordinates, ridge swell applied
  const secY = new Float32Array(V), secZ = new Float32Array(V);
  for (let i = 0; i <= NS; i++) {
    const t = TS[i], w = halfW(t) * L, h = halfH(t) * L, nT = nTopC(t), nB = nBotC(t);
    for (let j = 0; j < RW; j++) {
      const th = (j / NR) * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
      const a = (j <= NR / 2 ? j : NR - j) / NR; // girth fraction, 0 dorsal
      const e = 2 / (c >= 0 ? nT : nB), k = i * RW + j, rk = ridgeK(t, a);
      secY[k] = h * Math.sign(c) * Math.pow(Math.abs(c), e) * rk;
      secZ[k] = w * Math.sign(s) * Math.pow(Math.abs(s), e) * rk;
    }
  }

  // how far each mouth-station point swings when the jaw drops. The rim is
  // authored SHUT — a thin lip line, the way the animal actually carries it —
  // so the closed mouth is a seam, not a hole; the gape then drops the lower
  // lip (hardest at the bottom centre, nothing at the corners), lifts the
  // upper a whisker, and hinges the whole thing out by MI.
  const mouthDrop = new Float32Array((MI + 1) * RW);
  for (let i = 0; i <= MI; i++) {
    const env = Math.pow(1 - i / (MI + 1), 1.6);
    for (let j = 0; j < RW; j++) {
      const c = Math.cos((j / NR) * Math.PI * 2);
      const k = i * RW + j;
      if (c < -0.04) mouthDrop[k] = -Math.pow(-c, 1.15) * 0.027 * L * env;
      else if (c > 0.04) mouthDrop[k] = Math.pow(c, 1.2) * 0.005 * L * env;
    }
  }

  // u wraps the girth (0 = dorsal midline), v runs nose to tail
  const uv = new Float32Array(V * 2);
  for (let i = 0; i <= NS; i++) {
    for (let j = 0; j < RW; j++) { const k = (i * RW + j) * 2; uv[k] = j / NR; uv[k + 1] = TS[i]; }
  }
  const index = new Uint32Array(NS * NR * 6);
  let ii = 0;
  for (let i = 0; i < NS; i++) {
    for (let j = 0; j < NR; j++) {
      const a = i * RW + j, b = (i + 1) * RW + j, c = (i + 1) * RW + j + 1, d = i * RW + j + 1;
      index[ii++] = a; index[ii++] = b; index[ii++] = c;
      index[ii++] = a; index[ii++] = c; index[ii++] = d;
    }
  }

  // rest-pose smooth normals, decomposed into each rib's own frame so the
  // flexed spine can rebuild them by hand (mouth closed: the gape's shading
  // error hides inside its own shadow)
  const restP = [], restF = [], restU = [], restS = [];
  for (let i = 0; i <= NS; i++) {
    restP.push(new THREE.Vector3()); restF.push(new THREE.Vector3());
    restU.push(new THREE.Vector3()); restS.push(new THREE.Vector3());
  }
  buildFrames(restP, restF, restU, restS, 0, 0);
  const restPos = new Float32Array(V * 3);
  writeBody(restPos, null, restP, restF, restU, restS, secY, secZ, null);
  const probe = new THREE.BufferGeometry();
  probe.setAttribute('position', new THREE.BufferAttribute(restPos, 3));
  probe.setIndex(new THREE.BufferAttribute(index.slice(), 1));
  probe.computeVertexNormals();
  const nSmooth = probe.attributes.normal.array;
  const nLoc = new Float32Array(V * 3);
  for (let i = 0; i <= NS; i++) {
    const F = restF[i], U = restU[i], S = restS[i];
    for (let j = 0; j < RW; j++) {
      const o = (i * RW + j) * 3, x = nSmooth[o], y = nSmooth[o + 1], z = nSmooth[o + 2];
      nLoc[o] = x * F.x + y * F.y + z * F.z;
      nLoc[o + 1] = x * U.x + y * U.y + z * U.z;
      nLoc[o + 2] = x * S.x + y * S.y + z * S.z;
    }
  }

  // the tail block past IC keeps its shape and swings on that one frame
  const rel = new Array(NS + 1).fill(null);
  {
    const F = restF[IC], U = restU[IC], S = restS[IC], org = restP[IC];
    const dec = (v) => ({ a: v.dot(F), b: v.dot(U), c: v.dot(S) });
    for (let i = IC + 1; i <= NS; i++) {
      const d = new THREE.Vector3().subVectors(restP[i], org);
      rel[i] = { p: dec(d), f: dec(restF[i]), u: dec(restU[i]), s: dec(restS[i]) };
    }
  }

  _shared = { V, secY, secZ, mouthDrop, uv, index, nLoc, rel };
  return _shared;
}

// ------------------------------------------------------------------- the rig
// Returns the whale shark in its own space (nose +x, mid-length at the
// origin) plus the flex driver: `beat` is the tail-beat phase in cycles —
// world/whaleshark.js runs it at about a quarter of the blacktip's rate —
// `amp` scales the sweep, and `gape` (0..1) works the mouth.
export function buildWhaleSharkMesh() {
  const { V, secY, secZ, mouthDrop, uv, index, nLoc, rel } = sharedParts();
  const mats = whaleSharkMaterials();
  const group = new THREE.Group();
  group.name = 'whaleshark-rig';

  // per-animal working section table: the gape lerps the mouth stations
  // between the closed table and closed + drop
  const secYw = secY.slice();

  const posArr = new Float32Array(V * 3), nrmArr = new Float32Array(V * 3);
  const bodyGeo = new THREE.BufferGeometry();
  bodyGeo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  bodyGeo.setAttribute('normal', new THREE.BufferAttribute(nrmArr, 3));
  bodyGeo.setAttribute('uv', new THREE.BufferAttribute(uv.slice(), 2));
  bodyGeo.setIndex(new THREE.BufferAttribute(index.slice(), 1));
  // rewritten every frame: pin a bound generous enough for any pose
  bodyGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), L * 0.62);
  const bodyMesh = new THREE.Mesh(bodyGeo, mats.body);
  group.add(bodyMesh);

  // the gullet: a scoop sealing the mouth from inside, wearing the painted
  // interior (pale floor, gill arches, dark throat). Its rim IS the hull's
  // first ring (copied after each writeBody), its throat hangs on the frame
  // at MI, and the last ring stops short of the throat point so no triangle
  // ever degenerates.
  const scoopPos = new Float32Array((SD + 1) * RW * 3);
  const scoopGeo = new THREE.BufferGeometry();
  scoopGeo.setAttribute('position', new THREE.BufferAttribute(scoopPos, 3));
  {
    // u wraps the rim in step with the hull's girth, v runs rim -> throat;
    // the positions deform every frame but this mapping never does
    const suv = new Float32Array((SD + 1) * RW * 2);
    let q = 0;
    for (let k = 0; k <= SD; k++) {
      for (let j = 0; j < RW; j++) { suv[q++] = j / NR; suv[q++] = k / SD; }
    }
    scoopGeo.setAttribute('uv', new THREE.BufferAttribute(suv, 2));
  }
  {
    const sIdx = new Uint16Array(SD * NR * 6);
    let si = 0;
    for (let k = 0; k < SD; k++) {
      for (let j = 0; j < NR; j++) {
        const a = k * RW + j, b = (k + 1) * RW + j, c = (k + 1) * RW + j + 1, d = k * RW + j + 1;
        sIdx[si++] = a; sIdx[si++] = c; sIdx[si++] = b;
        sIdx[si++] = a; sIdx[si++] = d; sIdx[si++] = c;
      }
    }
    scoopGeo.setIndex(new THREE.BufferAttribute(sIdx, 1));
  }
  scoopGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(L * 0.44, 0, 0), L * 0.2);
  const scoopMesh = new THREE.Mesh(scoopGeo, mats.mouth);
  group.add(scoopMesh);

  const P = [], F = [], U = [], S = [];
  for (let i = 0; i <= NS; i++) {
    P.push(new THREE.Vector3()); F.push(new THREE.Vector3());
    U.push(new THREE.Vector3()); S.push(new THREE.Vector3());
  }

  const finObjs = [];
  for (const spec of FINS) {
    for (const sd of spec.pair ? [1, -1] : [0]) {
      const mesh = new THREE.Mesh(
        finGeometry(spec, sd < 0),
        spec.paleUnder ? [mats.fin, mats.finPale] : [mats.fin, mats.fin]);
      group.add(mesh);
      const sgn = sd < 0 ? -1 : 1, rad = Math.PI / 180;
      const q = new THREE.Quaternion()
        .setFromAxisAngle(AX_Y, (spec.yaw || 0) * rad * sgn)
        .multiply(new THREE.Quaternion().setFromAxisAngle(AX_Z, (spec.pitch || 0) * rad))
        .multiply(new THREE.Quaternion().setFromAxisAngle(AX_X, (spec.roll || 0) * rad * sgn));
      finObjs.push({
        mesh, i: Math.round(spec.t * NS), q,
        ay: (spec.ay || 0) * halfH(spec.t) * L,
        az: (spec.az || 0) * (sd === 0 ? 1 : sgn) * halfW(spec.t) * L,
        flutter: spec.flutter || 0, ph: sd < 0 ? Math.PI * 0.15 : 0,
      });
    }
  }

  // the eyes: small dark beads set far down on the corners of the head
  const eyeObjs = [];
  {
    const et = 0.058, ei = Math.round(et * NS);
    const ballGeo = new THREE.SphereGeometry(0.0042 * L, 16, 12);
    for (const sd of [1, -1]) {
      const ball = new THREE.Mesh(sd > 0 ? ballGeo : ballGeo.clone(), mats.eye);
      ball.scale.set(1, 1.05, 0.8);
      group.add(ball);
      eyeObjs.push({
        g: ball, i: ei,
        ay: -0.30 * halfH(et) * L,
        az: sd * 0.98 * halfW(et) * L,
      });
    }
  }

  const mB = new THREE.Matrix4(), qB = new THREE.Quaternion(),
    qX = new THREE.Quaternion(), vT = new THREE.Vector3(), vP = new THREE.Vector3();

  function update(beat, amp = 1, gape = 0) {
    // work the mouth: only the first MI stations' up-coordinates move
    const gk = clamp(gape, 0, 1);
    for (let k = 0; k < (MI + 1) * RW; k++) secYw[k] = secY[k] + mouthDrop[k] * gk;

    buildFrames(P, F, U, S, beat, amp);
    // swing the rigid tail block off the peduncle frame
    const f0 = F[IC], u0 = U[IC], s0 = S[IC], p0 = P[IC];
    for (let i = IC + 1; i <= NS; i++) {
      const r = rel[i];
      P[i].copy(p0).addScaledVector(f0, r.p.a).addScaledVector(u0, r.p.b).addScaledVector(s0, r.p.c);
      F[i].set(0, 0, 0).addScaledVector(f0, r.f.a).addScaledVector(u0, r.f.b).addScaledVector(s0, r.f.c);
      U[i].set(0, 0, 0).addScaledVector(f0, r.u.a).addScaledVector(u0, r.u.b).addScaledVector(s0, r.u.c);
      S[i].set(0, 0, 0).addScaledVector(f0, r.s.a).addScaledVector(u0, r.s.b).addScaledVector(s0, r.s.c);
    }
    writeBody(posArr, nrmArr, P, F, U, S, secYw, secZ, nLoc);
    bodyGeo.attributes.position.needsUpdate = true;
    bodyGeo.attributes.normal.needsUpdate = true;

    // reseal the gullet against the rim the hull just took. The throat sits
    // at the MOUTH LINE's own height (ycC(0) is a station and a half below
    // the frame at MI), so a shut mouth collapses the whole scoop into a
    // flat dark sliver: nothing pale peeks through the seam, and an open
    // one looks across its floor to the arches instead of up a lit ramp.
    vT.copy(P[MI]).addScaledVector(U[MI], -0.016 * L);
    for (let k = 0; k <= SD; k++) {
      const e = Math.pow(k / SD, 1.2) * 0.96;
      for (let j = 0; j < RW; j++) {
        const o = (k * RW + j) * 3, r = j * 3;
        scoopPos[o] = posArr[r] + (vT.x - posArr[r]) * e;
        scoopPos[o + 1] = posArr[r + 1] + (vT.y - posArr[r + 1]) * e;
        scoopPos[o + 2] = posArr[r + 2] + (vT.z - posArr[r + 2]) * e;
      }
    }
    scoopGeo.attributes.position.needsUpdate = true;
    scoopGeo.computeVertexNormals();

    for (const fo of finObjs) {
      const i = fo.i;
      vP.copy(P[i]).addScaledVector(U[i], fo.ay).addScaledVector(S[i], fo.az);
      fo.mesh.position.copy(vP);
      mB.makeBasis(F[i], U[i], S[i]);
      qB.setFromRotationMatrix(mB);
      fo.mesh.quaternion.copy(qB).multiply(fo.q);
      if (fo.flutter) {
        qX.setFromAxisAngle(AX_X, Math.sin(beat * Math.PI * 2 + fo.ph) * fo.flutter);
        fo.mesh.quaternion.multiply(qX);
      }
    }
    for (const eo of eyeObjs) {
      const i = eo.i;
      vP.copy(P[i]).addScaledVector(U[i], eo.ay).addScaledVector(S[i], eo.az);
      eo.g.position.copy(vP);
      mB.makeBasis(F[i], U[i], S[i]);
      eo.g.quaternion.setFromRotationMatrix(mB);
    }
  }

  update(0, 1, 0);
  // how far it reaches above and below its spine at rest (mouth closed),
  // measured rather than written down so it follows the fins: the brain's
  // swim clamps hold the spine between the swell and the sand with this
  const box = new THREE.Box3().setFromObject(group);
  const extent = { up: box.max.y, down: -box.min.y };
  bodyGeo.boundingBox = null; // measured off the rest pose: do not let it cache
  return { group, update, extent };
}
