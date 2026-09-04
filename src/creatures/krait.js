// The banded sea krait (Laticauda colubrina), the yellow-lipped sea snake of
// every Indo-Pacific reef, as an asset. A metre and a bit of slender snake:
// bluish-grey with evenly spaced black bands the whole way down, a cream
// belly on a slightly wider ventral scale row (the row that lets it climb
// onto land), a small head that is black on top with a yellow snout, yellow
// upper lip and a yellow bar over each eye, and a laterally flattened paddle
// of a tail that drives its swimming.
//
// Unlike the fish, whose tails whip in a vertex shader, and unlike the shark,
// whose spine is a travelling wave flexed on the CPU, a snake has to bend
// through REAL turns: round a boulder, up a rock, into a coil. So the body is
// lofted every frame along a Trail: the head's own recorded path, sampled by
// arc length, so the body lies exactly where the head went. The swimming (or
// crawling) undulation is a travelling lateral wave laid over that path. The
// brains (world/kraits.js) move the head and set the wave; the /components
// viewer drives the same rig from buttons. Nose +x in the rest pose, origin at
// the snout; the group is parked at the head each frame so shadow tracking
// sees it move.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { uwPatch } from '../world/underwater.js';

export const KRAIT_LEN = 1.3;              // nose to tail tip, metres, at size 1
const NS = 128, NR = 14;                   // spine slices, girth ring
const AX_UP = new THREE.Vector3(0, 1, 0);

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
function smoothstep(a, b, x) { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }

// monotone cubic hermite through [[x,y],...] (the shark's profile curves)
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

// seeded value noise, period 256 both ways so the girth wrap has no seam
const GN = 256, grid = new Float32Array(GN * GN);
{
  const rnd = mulberry32(5121);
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
// Fractions of the total length. A krait is slender (a 1.3 m animal is barely
// 4 cm through), the head is only a little wider than the neck, and the last
// eighth is the paddle: narrow, and half again as tall as the trunk.
const halfW = curve([[0, 0.0030], [0.010, 0.0092], [0.028, 0.0130], [0.052, 0.0112],
  [0.10, 0.0140], [0.26, 0.0156], [0.56, 0.0156], [0.74, 0.0142], [0.84, 0.0112],
  [0.885, 0.0060], [0.94, 0.0038], [0.98, 0.0028], [1, 0.0010]]);
const halfH = curve([[0, 0.0026], [0.010, 0.0078], [0.028, 0.0106], [0.052, 0.0106],
  [0.10, 0.0142], [0.26, 0.0164], [0.56, 0.0164], [0.74, 0.0152], [0.84, 0.0158],
  [0.885, 0.0215], [0.94, 0.0255], [0.975, 0.0225], [0.992, 0.0130], [1, 0.0030]]);
// superellipse exponents: a rounded back over a flatter belly (the wide
// ventral scale row), boxier across the flat little skull
const nTopC = curve([[0, 2.3], [0.03, 2.7], [0.09, 2.3], [1, 2.2]]);
const nBotC = curve([[0, 2.5], [0.04, 3.1], [0.20, 2.95], [0.84, 2.8], [1, 2.3]]);
// where the lateral wave is allowed to live: the head barely moves, the paddle
// throws itself. Fractions of the length, scaled by the wave amplitude.
const ampC = curve([[0, 0.007], [0.08, 0.010], [0.3, 0.024], [0.6, 0.038], [0.84, 0.050], [1, 0.058]]);

// ------------------------------------------------------------------- the hide
// u runs snout (0) to tail tip (1) along the canvas; v wraps the girth with the
// belly midline at both edges and the spine down the middle, so the left flank
// is painted once and mirrored. Everything is drawn from measurements of the
// real animal's pattern: 35 to 45 bands on the trunk, each about as wide as
// the pale space between, narrowing and paling over the belly; the black head
// cap with the yellow snout, lip and brow bars meeting a yellowish first ring
// on the neck; a keeled, slightly laterally-bulged look to the paddle.
const SKIN_W = 2048, SKIN_H = 256;

function paintSkin() {
  const W = SKIN_W, H = SKIN_H;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(W, H), d = img.data;
  const rand = mulberry32(2237);

  // the ground: slate blue-grey down the back, paler flanks, cream belly
  const cBack = [0x7c, 0x93, 0xa2], cFlank = [0xa6, 0xb8, 0xc2], cBelly = [0xe8, 0xdf, 0xb8];
  const cBand = [0x14, 0x17, 0x1c], cBandBelly = [0x4a, 0x4d, 0x50];
  const cYellow = [0xe6, 0xc3, 0x3c], cChin = [0xe9, 0xdc, 0xa8];
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

  // the bands: centres and half-widths in u, jittered a hair so no two are
  // the same, with the trunk's spacing widening slightly toward the tail
  const NB = 40, U0 = 0.092;
  const bands = [];
  for (let k = 0; k < NB; k++) {
    const f = (k + 0.5) / NB;
    const c = U0 + (1 - U0) * (f + 0.06 * f * f) / 1.06;
    const sp = (1 - U0) / NB * (1 + 0.12 * f);
    bands.push({ c: c + (rand() - 0.5) * sp * 0.12, w: sp * (0.24 + rand() * 0.05), ph: rand() * 40 });
  }
  const eyeU = 0.030, eyeV = 0.305;

  let o = 0;
  for (let py = 0; py < H; py++) {
    const v = py / (H - 1);
    const a = v <= 0.5 ? v : 1 - v;         // 0 belly midline .. 0.5 dorsal ridge
    for (let px = 0; px < W; px++) {
      const u = px / W;
      const n = fbm(u * 512, v * 96);
      // ground tone by height on the body
      let col = a < 0.17 ? mix(cBelly, cFlank, smoothstep(0.05, 0.17, a))
        : mix(cFlank, cBack, smoothstep(0.17, 0.42, a));
      // bands, as a dark mask with wavy edges, narrower + greyer on the belly
      let dark = 0;
      for (let k = 0; k < NB; k++) {
        const b = bands[k];
        if (Math.abs(u - b.c) > b.w * 1.4) continue;
        const wobble = (nz(v * 40 + b.ph, u * 900) - 0.5) * 0.0018;
        const belly = 1 - smoothstep(0.02, 0.19, a);        // 1 at the midline
        const hw = b.w * (1 - 0.45 * belly) + wobble;
        const e = smoothstep(hw + 0.0009, hw - 0.0009, Math.abs(u - b.c));
        dark = Math.max(dark, e * (1 - 0.55 * belly * belly));
      }
      const bandCol = mix(cBand, cBandBelly, 1 - smoothstep(0.0, 0.12, a));
      col = mix(col, bandCol, dark);

      // ---- the head: u < ~0.085 ----
      if (u < 0.10) {
        const neck = smoothstep(0.070, 0.092, u);           // fades into the neck ring
        const jaw = 0.19;                                    // the mouth line, in v
        let head = [...col];
        // start from a black head, cream throat
        const throat = 1 - smoothstep(0.09, 0.14, a);
        head = mix(cBand, cChin, throat);
        // the yellow: snout tip all round, upper lip bar, brow bar
        const snout = 1 - smoothstep(0.011, 0.016, u);
        const lip = smoothstep(jaw - 0.02, jaw, a) * (1 - smoothstep(0.240, 0.252, a)) * (1 - smoothstep(0.060, 0.070, u));
        const brow = smoothstep(0.352, 0.362, a) * (1 - smoothstep(0.402, 0.412, a)) * (1 - smoothstep(0.070, 0.082, u));
        // the two bars join behind the eye
        const join = smoothstep(0.054, 0.060, u) * smoothstep(0.245, 0.255, a) * (1 - smoothstep(0.355, 0.365, a)) * (1 - smoothstep(0.070, 0.082, u));
        const y = clamp(snout + lip + brow + join, 0, 1) * (1 - throat * 0.3);
        head = mix(head, cYellow, y);
        // the neck ring the bars run into is pale yellow rather than white
        const ring = smoothstep(0.070, 0.092, u) * (1 - smoothstep(0.092, 0.10, u));
        col = mix(head, mix(col, cYellow, 0.35 * (1 - a * 1.4)), neck);
        col = mix(col, mix(col, cYellow, 0.3), ring * 0.6);
        // the eye: a dark disc in the black patch, with a faint pale rim
        const ex = (u - eyeU) * (W / H) * 2.0, ey = (a - eyeV);
        const er = Math.hypot(ex * 0.5, ey);
        col = mix(col, [0x6a, 0x66, 0x52], smoothstep(0.014, 0.011, er) * (1 - smoothstep(0.0095, 0.0075, er)) * 0.7);
        col = mix(col, [0x0a, 0x0b, 0x0f], smoothstep(0.0100, 0.0080, er));
      }
      // the paddle: a darker tip, and the keel line reads a shade lighter
      const tip = smoothstep(0.975, 0.995, u);
      col = mix(col, cBand, tip * 0.7);

      // scale lattice: rows of diamond scales, offset every other row, drawn
      // as a faint darkening of the cell edges. Cells run ~8 px along and
      // ~11 px around, the real animal's 21-25 rows of dorsals.
      const sx = u * W / 8.2, sy = v * H / 10.7;
      const row = Math.floor(sy);
      const cx = sx + (row & 1) * 0.5;
      const fx = cx - Math.floor(cx) - 0.5, fy = sy - row - 0.5;
      const edge = Math.max(Math.abs(fx) * 0.85 + Math.abs(fy) * 1.15, Math.abs(fy) * 1.3);
      const seam = smoothstep(0.40, 0.50, edge);
      // mottle over the ground, grain everywhere
      const k = (1 + (n - 0.5) * 0.16 * (1 - dark * 0.7)) * (1 - seam * 0.07);
      d[o++] = clamp(col[0] * k, 0, 255);
      d[o++] = clamp(col[1] * k, 0, 255);
      d[o++] = clamp(col[2] * k, 0, 255);
      d[o++] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

// A tiling bump of the scale lattice: raised diamonds with sunken seams, 8
// cells along by 6 around per tile, repeated 31 times down the body and 4
// round it (the ventral row is a touch wider, which the flatter belly does
// already, so the lattice can be even).
function paintScaleBump() {
  const S = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(S, S), d = img.data;
  const CX = 8, CY = 6;
  let o = 0;
  for (let py = 0; py < S; py++) {
    for (let px = 0; px < S; px++) {
      const sx = (px + 0.5) / S * CX, sy = (py + 0.5) / S * CY;
      const row = Math.floor(sy);
      const cx = sx + (row & 1) * 0.5;
      const fx = cx - Math.floor(cx) - 0.5, fy = sy - row - 0.5;
      const dist = Math.abs(fx) * 0.9 + Math.abs(fy) * 1.1;
      // a gentle dome per scale, dropping into the seam at the edge
      const g = 128 + 60 * (1 - smoothstep(0.18, 0.5, dist)) - 30 * smoothstep(0.42, 0.5, dist)
        + (nz(px * 0.7, py * 0.7) - 0.5) * 14;
      d[o++] = g; d[o++] = g; d[o++] = g; d[o++] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

// ---------------------------------------------------------------- materials
// Painted once and shared by every krait in the session (and never disposed
// by the components viewer, whose entry is marked shared).
let _mats = null;
export function kraitMaterials() {
  if (_mats) return _mats;
  const map = new THREE.CanvasTexture(paintSkin());
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;   // v wraps the girth: the belly seam must tile
  map.anisotropy = 8;
  const bump = new THREE.CanvasTexture(paintScaleBump());
  bump.colorSpace = THREE.NoColorSpace;
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(31, 4);
  bump.anisotropy = 4;
  _mats = {
    body: uwPatch(new THREE.MeshPhysicalMaterial({
      map, bumpMap: bump, bumpScale: 0.0016,
      roughness: 0.42, metalness: 0, clearcoat: 0.45, clearcoatRoughness: 0.4,
    }), 'krait'),
    eye: uwPatch(new THREE.MeshPhysicalMaterial({
      color: 0x0a0b0e, roughness: 0.08, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05,
    }), 'krait-eye'),
    tongue: new THREE.MeshStandardMaterial({ color: 0x3a2030, roughness: 0.5 }),
  };
  return _mats;
}

// ------------------------------------------------------------------- the trail
// The head's recorded path, one sample every DS metres, newest first, kept in a
// ring. sample(s) returns the point s metres back along the path from the head.
// The body is lofted along it, so wherever the head went the body follows: a
// turn round a boulder, a climb up a rock, a spiral into a coil. reset() lays a
// straight tail behind a freshly placed head; the brain calls push() with the
// head's new position every tick.
const DS = 0.012;
export class Trail {
  constructor(n = 320) {
    this.n = n;
    this.buf = new Float32Array(n * 3);
    this.top = 0;       // ring index of the newest sample
    this.count = 0;
    this.head = new THREE.Vector3();
    this._s0 = new THREE.Vector3();
    this._a = new THREE.Vector3();
    this._b = new THREE.Vector3();
  }
  _at(k, out) {
    // the k-th sample back from the newest (k < count)
    const i = (((this.top - k) % this.n) + this.n) % this.n;
    return out.set(this.buf[i * 3], this.buf[i * 3 + 1], this.buf[i * 3 + 2]);
  }
  _add(x, y, z) {
    this.top = (this.top + 1) % this.n;
    this.buf[this.top * 3] = x; this.buf[this.top * 3 + 1] = y; this.buf[this.top * 3 + 2] = z;
    this.count = Math.min(this.count + 1, this.n);
  }
  // put the head at (x, y, z) with the whole body laid straight out behind it
  // along -dir (a unit vector), `len` metres of it
  reset(x, y, z, dx, dy, dz, len) {
    this.count = 0;
    const steps = Math.min(this.n - 1, Math.ceil(len / DS) + 2);
    for (let k = steps; k >= 1; k--) this._add(x - dx * DS * k, y - dy * DS * k, z - dz * DS * k);
    this.head.set(x, y, z);
  }
  // lay a whole path at once (a coil): points are visited in order, the last
  // one becomes the head
  lay(points) {
    for (const p of points) this.push(p.x, p.y, p.z);
  }
  push(x, y, z) {
    if (!this.count) { this._add(x, y, z); this.head.set(x, y, z); return; }
    const s0 = this._at(0, this._s0);
    let dx = x - s0.x, dy = y - s0.y, dz = z - s0.z;
    let d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    // walk from the newest sample toward the new head a sample at a time
    let guard = 0;
    while (d >= DS && guard++ < 400) {
      const t = DS / d;
      this._add(s0.x + dx * t, s0.y + dy * t, s0.z + dz * t);
      this._at(0, s0);
      dx = x - s0.x; dy = y - s0.y; dz = z - s0.z;
      d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    }
    this.head.set(x, y, z);
  }
  // the point `s` metres back from the head along the path
  sample(s, out) {
    if (!this.count) return out.copy(this.head);
    const s0 = this._at(0, this._s0);
    const p = this.head.distanceTo(s0);
    if (s <= p) {
      return p > 1e-9 ? out.copy(this.head).lerp(s0, s / p) : out.copy(this.head);
    }
    const s2 = s - p;
    let k = Math.floor(s2 / DS);
    const f = s2 / DS - k;
    if (k >= this.count - 1) return this._at(this.count - 1, out);
    this._at(k, this._a);
    this._at(k + 1, this._b);
    return out.copy(this._a).lerp(this._b, f);
  }
}

// ------------------------------------------------------------------ the loft
// Everything from here down is species-blind. A SPEC names a body: its length
// at size 1, how many slices and rings, the four profile curves, the lateral
// wave's envelope and how far back the head lift reaches, its materials, and
// where the eyes and the tongue go. buildSnake lofts that body along a Trail.
// The krait's spec is at the bottom of this file; the ground boa (boa.js) is
// short and thick and brings its own, and shares every line below.
//
//   name    the group's name (the body mesh is name + 'Body')
//   len     nose to tail tip at size 1, metres
//   NS, NR  spine slices and girth ring segments
//   halfW, halfH, nTop, nBot   profile curves over u (0 snout, 1 tail tip)
//   ampC    lateral wave envelope over u, as a fraction of the length
//   liftU   the head lift fades to nothing by this u
//   mats    () => { body, eye, tongue }
//   eye     { u, r, ay, az, oriented }: where on the skull, radius as a
//           fraction of the length, height and side as fractions of the
//           skull's half-height and half-width; `oriented` turns the ball so
//           its texture's u = 0.5 faces outward and its poles run up (a
//           painted pupil then reads as a vertical slit)
//   tongue  { len, r, back, drop } as fractions of the length (drop of the
//           snout's half-height)
//   probeN  how many trail samples the rest-pose probe lays (default 64)
//   extentU where along the body extent.halfW is read (default 0.4)

// forward/up/side frames for a spine P (F points tailward, S horizontal)
const _tmpV = new THREE.Vector3();
function buildFrames(P, F, U, S, NS) {
  for (let i = 0; i <= NS; i++) {
    _tmpV.copy(P[Math.min(NS, i + 1)]).sub(P[Math.max(0, i - 1)]);
    if (_tmpV.lengthSq() < 1e-12) _tmpV.set(-1, 0, 0);
    F[i].copy(_tmpV).normalize();
    S[i].crossVectors(F[i], AX_UP);
    if (S[i].lengthSq() < 1e-9) S[i].set(0, 0, -1);
    S[i].normalize();
    U[i].crossVectors(S[i], F[i]).normalize();
  }
}

// gk scales every rib (a snake puffing itself up); 1 leaves the body exact
function writeBody(pa, na, P, F, U, S, secY, secZ, nLoc, NS, RW, gk) {
  let o = 0;
  for (let i = 0; i <= NS; i++) {
    const p = P[i], u = U[i], s = S[i];
    for (let j = 0; j < RW; j++) {
      const k = i * RW + j, y = secY[k] * gk, z = secZ[k] * gk;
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

// the per-spec shared parts: ribs, uvs, index and rest-pose normals, built
// once per species per session
const _parts = new Map();
function partsFor(spec) {
  let parts = _parts.get(spec);
  if (parts) return parts;
  const { NS, NR, len } = spec, RW = NR + 1;
  const TS = new Float32Array(NS + 1);
  for (let i = 0; i <= NS; i++) TS[i] = i / NS;
  const V = (NS + 1) * RW;
  // superelliptic ribs at size 1 (local up, side), belly at j = 0
  const secY = new Float32Array(V), secZ = new Float32Array(V);
  for (let i = 0; i <= NS; i++) {
    const t = TS[i], w = spec.halfW(t) * len, h = spec.halfH(t) * len, nT = spec.nTop(t), nB = spec.nBot(t);
    for (let j = 0; j < RW; j++) {
      const th = (j / NR) * Math.PI * 2 + Math.PI, c = Math.cos(th), s = Math.sin(th);
      const e = 2 / (c >= 0 ? nT : nB), k = i * RW + j;
      secY[k] = h * Math.sign(c) * Math.pow(Math.abs(c), e);
      secZ[k] = w * Math.sign(s) * Math.pow(Math.abs(s), e);
    }
  }
  // u runs snout to tail, v wraps the girth from the belly seam. Two extra
  // vertices close the tube: a snout cap (the tip is one colour all round, so
  // any v will do) and a tail cap, each fanned to its end ring, so neither
  // end is a hole you can see into.
  const CAP_S = V, CAP_T = V + 1;
  const uv = new Float32Array((V + 2) * 2);
  for (let i = 0; i <= NS; i++) {
    for (let j = 0; j < RW; j++) { const k = (i * RW + j) * 2; uv[k] = TS[i]; uv[k + 1] = j / NR; }
  }
  uv[CAP_S * 2] = 0; uv[CAP_S * 2 + 1] = 0.25;
  uv[CAP_T * 2] = 1; uv[CAP_T * 2 + 1] = 0.25;
  // the index width setIndex would have picked for this many vertices
  const IndexArray = V + 2 > 65535 ? Uint32Array : Uint16Array;
  const index = new IndexArray(NS * NR * 6 + NR * 6);
  let ii = 0;
  for (let i = 0; i < NS; i++) {
    for (let j = 0; j < NR; j++) {
      const a = i * RW + j, b = (i + 1) * RW + j, c = (i + 1) * RW + j + 1, d = i * RW + j + 1;
      index[ii++] = a; index[ii++] = c; index[ii++] = b;
      index[ii++] = a; index[ii++] = d; index[ii++] = c;
    }
  }
  // the fans wind like a quad whose far ring has collapsed to the cap point
  for (let j = 0; j < NR; j++) {
    index[ii++] = CAP_S; index[ii++] = j + 1; index[ii++] = j;
    const a = NS * RW + j, d = NS * RW + j + 1;
    index[ii++] = a; index[ii++] = d; index[ii++] = CAP_T;
  }
  // rest pose (straight, nose +x, snout at the origin): its smooth normals
  // decomposed into each rib's frame, so a bent spine can rebuild them
  const restP = [], restF = [], restU = [], restS = [];
  for (let i = 0; i <= NS; i++) {
    restP.push(new THREE.Vector3(-TS[i] * len, 0, 0)); restF.push(new THREE.Vector3());
    restU.push(new THREE.Vector3()); restS.push(new THREE.Vector3());
  }
  buildFrames(restP, restF, restU, restS, NS);
  const restPos = new Float32Array(V * 3);
  writeBody(restPos, null, restP, restF, restU, restS, secY, secZ, null, NS, RW, 1);
  const probe = new THREE.BufferGeometry();
  probe.setAttribute('position', new THREE.BufferAttribute(restPos, 3));
  // the ring normals are what the frames rebuild; the caps are set by hand
  probe.setIndex(new THREE.BufferAttribute(index.slice(0, NS * NR * 6), 1));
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
  parts = { V, secY, secZ, uv, index, nLoc, CAP_S, CAP_T, TS, RW };
  _parts.set(spec, parts);
  return parts;
}

// ------------------------------------------------------------------- the rig
// `size` scales the whole animal. Returns the group (parked at the head every
// update), the driver, and what it reaches above/below its spine for the
// swim clamps. update(trail, wave) lofts the body along the trail;
// wave = { amp, waves, phase, lift, tongue, girth }:
//   amp    lateral wave gain (1 swimming, ~1.5 crawling, 0 coiled still)
//   waves  wavelengths along the body (1.1 swimming, 1.6 crawling)
//   phase  the travelling wave's phase, in radians (the brain advances it)
//   lift   how far the head and neck are raised off the path, metres
//   tongue 0..1, how far the tongue is out
//   girth  rib scale (1 at rest; a boa puffing itself up runs to ~1.3)
export function buildSnake(spec, size = 1) {
  const { V, secY, secZ, uv, index, nLoc, CAP_S, CAP_T, TS, RW } = partsFor(spec);
  const NS = spec.NS;
  const mats = spec.mats();
  const L = spec.len * size;
  const group = new THREE.Group();
  group.name = spec.name;

  const posArr = new Float32Array((V + 2) * 3), nrmArr = new Float32Array((V + 2) * 3);
  const bodyGeo = new THREE.BufferGeometry();
  bodyGeo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  bodyGeo.setAttribute('normal', new THREE.BufferAttribute(nrmArr, 3));
  bodyGeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  bodyGeo.setIndex(new THREE.BufferAttribute(index, 1));
  // rewritten every frame: pin a bound that covers any pose behind the head
  bodyGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), L * 1.06);
  const body = new THREE.Mesh(bodyGeo, mats.body);
  body.name = spec.name + 'Body';
  group.add(body);

  // the ribs at this size
  const sY = new Float32Array(V), sZ = new Float32Array(V);
  for (let k = 0; k < V; k++) { sY[k] = secY[k] * size; sZ[k] = secZ[k] * size; }

  const P = [], F = [], U = [], S = [], T = [];
  for (let i = 0; i <= NS; i++) {
    P.push(new THREE.Vector3()); F.push(new THREE.Vector3());
    U.push(new THREE.Vector3()); S.push(new THREE.Vector3()); T.push(new THREE.Vector3());
  }

  // the eyes: small lacquered balls on the sides of the skull
  const EU = spec.eye.u, EI = Math.round(EU * NS);
  const eyes = [];
  {
    const geo = new THREE.SphereGeometry(spec.eye.r * L, 12, 9);
    for (const sd of [1, -1]) {
      const m = new THREE.Mesh(sd > 0 ? geo : geo.clone(), mats.eye);
      group.add(m);
      eyes.push({ m, sd, ay: spec.eye.ay * spec.halfH(EU) * L, az: sd * spec.eye.az * spec.halfW(EU) * L });
    }
  }
  // the tongue: a dark fork that flicks out of the snout, scaled 0..1 along x
  const tongue = new THREE.Group();
  {
    const len = spec.tongue.len * L, r = spec.tongue.r * L;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.2, len * 0.6, 6), mats.tongue);
    stem.rotation.z = Math.PI / 2;
    stem.position.x = -len * 0.3;
    tongue.add(stem);
    for (const sd of [1, -1]) {
      const tine = new THREE.Mesh(new THREE.ConeGeometry(r * 0.9, len * 0.5, 5), mats.tongue);
      tine.rotation.z = Math.PI / 2;
      tine.rotation.y = sd * 0.35;
      tine.position.set(-len * 0.6 - len * 0.22, 0, sd * len * 0.09);
      tongue.add(tine);
    }
    tongue.visible = false;
    group.add(tongue);
  }

  const mB = new THREE.Matrix4(), qB = new THREE.Quaternion(), vP = new THREE.Vector3();
  const _side = new THREE.Vector3(), _ex = new THREE.Vector3(), _ez = new THREE.Vector3();
  const liftU = spec.liftU || 0.16;

  function update(trail, wave) {
    const head = trail.head;
    group.position.copy(head);
    // the path, in the group's frame
    for (let i = 0; i <= NS; i++) {
      trail.sample(TS[i] * L, P[i]).sub(head);
    }
    // path tangents, then the lateral wave laid across them
    for (let i = 0; i <= NS; i++) {
      T[i].copy(P[Math.min(NS, i + 1)]).sub(P[Math.max(0, i - 1)]);
      if (T[i].lengthSq() < 1e-12) T[i].set(-1, 0, 0);
      T[i].normalize();
    }
    const amp = wave.amp || 0, waves = wave.waves || 1.1, ph = wave.phase || 0, lift = wave.lift || 0;
    for (let i = 0; i <= NS; i++) {
      const u = TS[i];
      _side.crossVectors(AX_UP, T[i]);
      if (_side.lengthSq() < 1e-9) _side.set(0, 0, 1);
      _side.normalize();
      const off = spec.ampC(u) * L * amp * Math.sin(Math.PI * 2 * waves * u - ph);
      P[i].addScaledVector(_side, off);
      if (lift) P[i].y += lift * (1 - smoothstep(0.0, liftU, u));
    }
    buildFrames(P, F, U, S, NS);
    writeBody(posArr, nrmArr, P, F, U, S, sY, sZ, nLoc, NS, RW, wave.girth || 1);
    // the caps: flat discs in the plane of the end rings (a cap pushed ahead
    // of its ring fans into a cone and reads as a beak)
    {
      const o = CAP_S * 3, f = F[0];
      posArr[o] = P[0].x; posArr[o + 1] = P[0].y; posArr[o + 2] = P[0].z;
      nrmArr[o] = -f.x; nrmArr[o + 1] = -f.y; nrmArr[o + 2] = -f.z;
      const q = CAP_T * 3, g = F[NS];
      posArr[q] = P[NS].x; posArr[q + 1] = P[NS].y; posArr[q + 2] = P[NS].z;
      nrmArr[q] = g.x; nrmArr[q + 1] = g.y; nrmArr[q + 2] = g.z;
    }
    bodyGeo.attributes.position.needsUpdate = true;
    bodyGeo.attributes.normal.needsUpdate = true;

    const gk = wave.girth || 1;
    for (const e of eyes) {
      vP.copy(P[EI]).addScaledVector(U[EI], e.ay * gk).addScaledVector(S[EI], e.az * gk);
      e.m.position.copy(vP);
      if (spec.eye.oriented) {
        // texture u = 0.5 looks outward along the side, the poles run up
        _ex.copy(S[EI]).multiplyScalar(e.sd);
        _ez.crossVectors(_ex, U[EI]);
        mB.makeBasis(_ex, U[EI], _ez);
        e.m.quaternion.setFromRotationMatrix(mB);
      }
    }
    const tk = wave.tongue || 0;
    tongue.visible = tk > 0.02;
    if (tongue.visible) {
      // out of the snout: the head frame's -F, a hair below the spine line
      vP.copy(P[0]).addScaledVector(F[0], -spec.tongue.back * L)
        .addScaledVector(U[0], -spec.tongue.drop * spec.halfH(0.004) * L);
      tongue.position.copy(vP);
      mB.makeBasis(F[0], U[0], S[0]);
      qB.setFromRotationMatrix(mB);
      tongue.quaternion.copy(qB);
      tongue.scale.set(tk, 1, 1);
    }
  }

  // a straight rest pose to measure against and to open on
  const t0 = new Trail(spec.probeN || 64);
  t0.reset(0, 0, 0, 1, 0, 0, L);
  update(t0, { amp: 0, phase: 0 });
  const box = new THREE.Box3().setFromObject(group);
  const extent = { up: box.max.y, down: -box.min.y, halfW: spec.halfW(spec.extentU || 0.4) * L };
  bodyGeo.boundingBox = null;
  return { group, update, extent, len: L, body, eyes: eyes.map((e) => e.m), tongue };
}

// the helpers another snake's hide is painted with
export { curve, nz, fbm, smoothstep, clamp };

// ------------------------------------------------------------------ the krait
const KRAIT = {
  name: 'krait', len: KRAIT_LEN, NS, NR,
  halfW, halfH, nTop: nTopC, nBot: nBotC, ampC, liftU: 0.16,
  mats: kraitMaterials,
  eye: { u: 0.030, r: 0.0034, ay: 0.30, az: 0.93 },
  tongue: { len: 0.022, r: 0.0011, back: 0.002, drop: 0.15 },
};

// `size` scales the whole animal (1 is 1.3 m)
export function buildKrait(size = 1) {
  return buildSnake(KRAIT, size);
}
