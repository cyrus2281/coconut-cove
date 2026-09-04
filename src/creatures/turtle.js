// The green turtle as an asset, in three builds: the beach nester (turtle.js
// drives her crutching crawl), the open-water swimmer (sealife.js drives the
// cruising), and the hatchlings her nest lets go two or three nights later
// (hatchlings.js drives the boil). The first two share one anatomy in two
// dress codes (shadows ashore, the underwater caustic patch at sea):
//
//   * a lofted heart-shaped carapace, low-domed and smooth, ending in a real
//     rim: the shell overhangs a narrower plastron and the bridge between
//     them is a sloped band, the way the flippers emerge from under a real
//     shell. The scutes are painted, not modelled (an adult green's shell is
//     smooth): five vertebrals down the spine, four costals a side, a ring
//     of marginals and the nuchal at the front, laid out in the shell's own
//     plan coordinates so the seams land on the rim wherever the rim is,
//     each scute with the radiating sunburst streaks that name the species;
//   * a lofted head, small for the body, blunt and rounded, in a mosaic of
//     large head scales with pale seams, two big prefrontals over the snout,
//     a dark beak line; the neck a short folded sleeve;
//   * lofted paddle flippers, long and tapered in front, broad and rounded
//     behind, cambered, scaled in big plates along the leading edge and a
//     fine reticulation elsewhere, with the single claw on each.
//
// Nose +x, origin under the shell's centre, like every swimmer here. The
// brains drive the parts by name: head.position.y, and rotation.z / .y of
// the four flipper pivots (frontL, frontR, backL, backR).

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../core/rng.js';
import { uniforms } from '../core/env.js';
import { uwPatch } from '../world/underwater.js';

export const TURTLE_CL = 1.0;        // carapace length, metres (a Kimbe green)
const CL = TURTLE_CL;
const WMAX = 0.40;                   // half-width at the widest
const HMAX = 0.19;                   // dome over the rim: most of the depth is shell
const DMAX = 0.055;                  // plastron under the bridge: nearly flat
const LIP = 0.035;                   // the bridge: rim to plastron edge
const PW = 0.86;                     // plastron half-width as a share of the rim's
const HL = 0.20;                     // head, nose to nape
const HEAD_W = 0.080, HEAD_H = 0.062, HEAD_D = 0.056, HEAD_N = 2.3;

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const frac = (x) => x - Math.floor(x);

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
    while (x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h;
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i]
      + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}

// a small integer hash, for per-scute and per-scale variation
function hash2(a, b) {
  let h = (a * 374761393 + b * 668265263 + 0x9e3779b1) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
// smooth value noise on the hash lattice, for the mottle under the scutes
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
}

// --------------------------------------------------------------- lofting
// A grid of NS+1 stations by NR+1 ring points (leatherback.js's loft): the
// winding is settled after the fact against an outward direction, so no
// loft here can come out inside out however its axes are laid.
const _p = new THREE.Vector3(), _o = new THREE.Vector3(), _n = new THREE.Vector3();
function loft(NS, NR, at, uv, outward) {
  const count = (NS + 1) * (NR + 1);
  const pos = new Float32Array(count * 3), uvs = new Float32Array(count * 2);
  const u2 = new THREE.Vector2();
  for (let i = 0; i <= NS; i++) {
    for (let k = 0; k <= NR; k++) {
      const vi = i * (NR + 1) + k;
      at(i, k, _p);
      pos[vi * 3] = _p.x; pos[vi * 3 + 1] = _p.y; pos[vi * 3 + 2] = _p.z;
      uv(i, k, u2);
      uvs[vi * 2] = u2.x; uvs[vi * 2 + 1] = u2.y;
    }
  }
  const nIdx = NS * NR * 6;
  const idx = count > 65535 ? new Uint32Array(nIdx) : new Uint16Array(nIdx);
  let w = 0;
  for (let i = 0; i < NS; i++) {
    for (let k = 0; k < NR; k++) {
      const a = i * (NR + 1) + k, b = a + 1, c = a + NR + 1, d = c + 1;
      idx[w++] = a; idx[w++] = c; idx[w++] = b;
      idx[w++] = b; idx[w++] = c; idx[w++] = d;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  if (outward) {
    const nrm = geo.attributes.normal;
    let dot = 0;
    for (let i = 0; i <= NS; i++) {
      for (let k = 0; k <= NR; k++) {
        const vi = i * (NR + 1) + k;
        _p.fromArray(pos, vi * 3);
        _n.fromArray(nrm.array, vi * 3);
        outward(_p, i, _o);
        dot += _n.dot(_o);
      }
    }
    if (dot < 0) {
      for (let f = 0; f < nIdx; f += 3) { const t = idx[f + 1]; idx[f + 1] = idx[f + 2]; idx[f + 2] = t; }
      geo.index.needsUpdate = true;
      geo.computeVertexNormals();
    }
  }
  return geo;
}

// ----------------------------------------------------------- the shell
// plan half-width, dome and plastron depth along the body, u = 0 at the
// nuchal edge, 1 at the rear. The front edge is a broad shallow arc (the
// first station is already half the width), the widest point sits just
// forward of the middle, and the rear rounds off: a heart seen from above
const wProf = curve([[0, 0], [0.015, 0.50], [0.05, 0.72], [0.14, 0.90], [0.30, 0.99], [0.42, 1.0], [0.58, 0.94], [0.74, 0.78], [0.86, 0.56], [0.95, 0.28], [1, 0]]);
// the nuchal edge sits up over the neck, and the plastron is already deep
// under the shoulders: between them is the opening the neck comes out of
const hProf = curve([[0, 0.18], [0.02, 0.36], [0.08, 0.56], [0.2, 0.82], [0.40, 1.0], [0.6, 0.93], [0.78, 0.70], [0.92, 0.38], [1, 0]]);
const dProf = curve([[0, 0.45], [0.04, 0.70], [0.12, 0.90], [0.35, 1.0], [0.6, 0.95], [0.8, 0.72], [0.93, 0.35], [1, 0]]);
const lipProf = curve([[0, 0], [0.05, 0.5], [0.15, 1], [0.85, 1], [0.95, 0.4], [1, 0]]);
const NS_B = 56, NR_B = 36;
// a low arch, flatter over the spine than an ellipse
const arch = (s) => (Math.sqrt(Math.max(1 - s * s, 0)) * (1 - 0.18 * (1 - s * s))) / 0.82;

function carapaceGeometry() {
  return loft(NS_B, NR_B, (i, k, out) => {
    const u = i / NS_B, s = -1 + 2 * (k / NR_B);
    const W = WMAX * wProf(u);
    out.set(CL * 0.5 - CL * u, HMAX * hProf(u) * arch(s), s * W);
  }, (i, k, out) => out.set(i / NS_B, k / NR_B),
  (p, i, out) => out.set(0, 1, 0));
}

// the underside: the bridge slopes in from the rim to a narrower plastron,
// which is nearly flat with a gentle belly
function plastronGeometry() {
  return loft(NS_B, NR_B, (i, k, out) => {
    const u = i / NS_B, s = -1 + 2 * (k / NR_B), a = Math.abs(s);
    const W = WMAX * wProf(u), lip = LIP * lipProf(u);
    let y;
    if (a > PW) y = -lip * (1 - (a - PW) / (1 - PW));
    else y = -lip - DMAX * dProf(u) * Math.pow(1 - (s / PW) * (s / PW), 0.45); // a flat floor, not a belly
    out.set(CL * 0.5 - CL * u, y, s * W);
  }, (i, k, out) => out.set(i / NS_B, k / NR_B),
  (p, i, out) => out.set(0, -1, 0));
}

// ----------------------------------------------------------- the head
// nose at t = 0, nape at t = 1: blunt and rounded, the snout drooping a
// little into the beak
// the profiles close to a point at t = 0: an open first ring is a hole in the
// beak the sky shows through
const hw = curve([[0, 0], [0.015, 0.26], [0.05, 0.48], [0.15, 0.72], [0.35, 0.90], [0.6, 1.0], [0.85, 0.98], [1, 0.92]]);
const hh = curve([[0, 0], [0.015, 0.30], [0.06, 0.50], [0.18, 0.72], [0.4, 0.92], [0.65, 1.0], [0.85, 0.97], [1, 0.90]]);
const hd = curve([[0, 0], [0.015, 0.28], [0.06, 0.55], [0.2, 0.80], [0.45, 0.96], [0.7, 1.0], [1, 0.90]]);
const NS_H = 32, NR_H = 28;
function headRing(t, th, out) {
  const w = HEAD_W * hw(t), h = HEAD_H * hh(t), d = HEAD_D * hd(t);
  const c = Math.cos(th), s = Math.sin(th), e = 2 / HEAD_N;
  const y = (c >= 0 ? h : d) * Math.sign(c) * Math.pow(Math.abs(c), e);
  const z = w * Math.sign(s) * Math.pow(Math.abs(s), e);
  return out.set(HL * (1 - t), y - 0.012 * Math.pow(1 - t, 3), z);
}
function headGeometry() {
  return loft(NS_H, NR_H, (i, k, out) => {
    headRing(i / NS_H, -Math.PI + 2 * Math.PI * (k / NR_H), out);
  }, (i, k, out) => out.set(i / NS_H, k / NR_H), // v 0.5 is the crown, 0 and 1 the throat
  (p, i, out) => out.set(0, p.y, p.z).normalize());
}

// the neck: a thick root buried in the shoulders easing onto the nape ring
const NS_N = 10, NR_N = 20;
function neckGeometry() {
  const x0 = -0.17, x1 = 0.004;
  const nape = new THREE.Vector3();
  return loft(NS_N, NR_N, (i, k, out) => {
    const t = i / NS_N, th = -Math.PI + (k / NR_N) * Math.PI * 2;
    const c = Math.cos(th), s = Math.sin(th), e = 2 / 2.2;
    const k2 = sstep(0, 1, t);
    const rw = 0.090 + (HEAD_W * hw(1) - 0.090) * k2;
    const rh = c >= 0 ? 0.064 + (HEAD_H * hh(1) - 0.064) * k2 : 0.058 + (HEAD_D * hd(1) - 0.058) * k2;
    headRing(1, th, nape);
    out.set(x0 + (x1 - x0) * t,
      rh * Math.sign(c) * Math.pow(Math.abs(c), e) - 0.012 * (1 - t),
      rw * Math.sign(s) * Math.pow(Math.abs(s), e));
    out.y += (nape.y - out.y) * Math.pow(k2, 4);
    out.z += (nape.z - out.z) * Math.pow(k2, 4);
  }, (i, k, out) => out.set(0.55 + 0.4 * (i / NS_N), k / NR_N),
  (p, i, out) => out.set(0, p.y, p.z).normalize());
}

function tailGeometry() {
  const NST = 6, NRT = 10, len = 0.16;
  return loft(NST, NRT, (i, k, out) => {
    const t = i / NST, th = (k / NRT) * Math.PI * 2;
    const r = 0.028 * Math.pow(1 - t, 0.8) + 0.002;
    out.set(-t * len, Math.cos(th) * r * 0.8 - t * 0.02, Math.sin(th) * r);
  }, (i, k, out) => out.set(0.1 + 0.3 * (i / NST), 0.5 + k / NRT),
  (p, i, out) => out.set(0, p.y, p.z).normalize());
}

// -------------------------------------------------------- the flippers
// Lofted paddles along +x (root to tip), +y up, +z aft; `m` mirrors the
// chord for the other side. The front is the long tapered oar of a green
// turtle, the rear its broad rounded rudder.
const FRONT = {
  len: 0.50, NS: 18, NR: 14,
  chord: curve([[0, 0.17], [0.12, 0.22], [0.3, 0.21], [0.5, 0.17], [0.7, 0.125], [0.86, 0.075], [0.95, 0.035], [1, 0.003]]),
  le: curve([[0, -0.06], [0.4, -0.07], [0.7, -0.04], [0.9, 0.01], [1, 0.05]]),
  th: curve([[0, 0.020], [0.3, 0.015], [0.6, 0.009], [0.9, 0.004], [1, 0.001]]),
};
const REAR = {
  len: 0.26, NS: 10, NR: 12,
  chord: curve([[0, 0.12], [0.2, 0.17], [0.5, 0.17], [0.75, 0.14], [0.9, 0.08], [1, 0.003]]),
  le: curve([[0, -0.05], [0.5, -0.07], [1, 0.01]]),
  th: curve([[0, 0.016], [0.5, 0.010], [1, 0.001]]),
};
function flipperGeometry(spec, m, camber) {
  const { len, NS, NR } = spec;
  return loft(NS, NR, (i, k, out) => {
    const s = i / NS, a = (k / NR) * Math.PI * 2;
    const cx = -Math.cos(a);                      // -1 leading edge, +1 trailing
    const taper = 0.18 + 0.82 * Math.pow((1 - cx) * 0.5, 0.6);
    const y = Math.sign(Math.sin(a)) * Math.pow(Math.abs(Math.sin(a)), 0.75) * spec.th(s) * taper;
    const z = (spec.le(s) + (cx + 1) * 0.5 * spec.chord(s)) * m;
    out.set(s * len, y - camber * s * s * len, z);
  }, (i, k, out) => out.set(i / NS, k / NR), (p, i, out) => out.set(0, p.y, p.z * m).normalize());
}

// --------------------------------------------------------------- hides
function canvas(W, H) {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  return [c, c.getContext('2d')];
}
function tex(c, srgb) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.flipY = false; // painted in uv space: canvas y grows with v
  t.anisotropy = 4;
  return t;
}

// the shell, painted in its own plan coordinates: u nose to tail, v left
// rim to right rim. Every pixel is classified into its scute (nuchal,
// vertebral, costal or marginal), coloured from that scute's own draw and
// streaked with the sunburst radiating from the scute's rear outer corner;
// the seams are pale lines with a groove in the bump map. A hard-shelled
// turtle's scutes are the pattern, so this is where the realism lives.
const UV = [0.07, 0.26, 0.45, 0.64, 0.82, 1.0];   // vertebral seams along u
const UC = [0.07, 0.31, 0.54, 0.77, 1.0];         // costal seams
const NMARG = 12;                                  // marginals a side
const MARG_S = 0.80;                               // costal/marginal boundary
function shellTextures(seed) {
  const W = 768, H = 384;
  const [c, ctx] = canvas(W, H);
  const [b, bctx] = canvas(W, H);
  const rand = mulberry32(seed);
  // this shell's palette: olive to brown to amber, with its own lean
  const lean = rand(), nz0 = rand() * 100;
  // one shell tone (olive to brown by this animal's lean), the scutes leaning
  // a little toward one of four casts of it
  const shellCol = [92 + lean * 22, 90 + lean * 6, 54];
  const casts = [
    [82, 98, 56],       // olive
    [110, 86, 50],      // brown
    [134, 112, 62],     // amber
    [66, 72, 46],       // dark olive
  ];
  const base = casts.map((c) => c.map((v, i) => shellCol[i] * 0.6 + v * 0.4));
  const img = ctx.createImageData(W, H), bimg = bctx.createImageData(W, H);
  const d = img.data, bd = bimg.data;
  // per-scute draws, keyed by (kind, index, side)
  const scute = (kind, ix, side) => {
    const h0 = hash2(seed + kind * 1000 + ix * 7, side + 3), h1 = hash2(seed + kind * 1000 + ix * 7, side + 11);
    const h2 = hash2(seed + kind * 1000 + ix * 7, side + 19), h3 = hash2(seed + kind * 1000 + ix * 7, side + 27);
    return { col: base[Math.floor(h0 * 3.999)], tone: 0.92 + h1 * 0.16, p1: h2 * 6.283, p2: h3 * 6.283 };
  };
  const svAt = (u) => { // the vertebral half-width scallops: hexagonal scutes
    let i = 0;
    while (i < UV.length - 2 && u > UV[i + 1]) i++;
    const f = clamp((u - UV[i]) / (UV[i + 1] - UV[i]), 0, 1);
    return 0.185 + 0.08 * Math.pow(1 - Math.abs(2 * f - 1), 0.85); // straight-edged hexagons
  };
  for (let y = 0; y < H; y++) {
    const v = (y + 0.5) / H, s = (v - 0.5) * 2, a = Math.abs(s), side = s < 0 ? 0 : 1;
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W;
      // ---- classify ----
      let kind, ix, u0, u1, s0, s1, dSeam;
      if (a > MARG_S) {
        kind = 3; ix = Math.min(Math.floor(u * NMARG), NMARG - 1);
        u0 = ix / NMARG; u1 = (ix + 1) / NMARG; s0 = MARG_S; s1 = 1.0;
        dSeam = Math.min((u - u0) * W, (u1 - u) * W, (a - s0) * H * 0.5);
      } else if (u < UV[0]) {
        kind = 0; ix = 0; u0 = 0; u1 = UV[0]; s0 = 0; s1 = MARG_S;
        dSeam = Math.min((u1 - u) * W, (s1 - a) * H * 0.5);
      } else if (a < svAt(u)) {
        kind = 1;
        ix = 0; while (ix < UV.length - 2 && u > UV[ix + 1]) ix++;
        u0 = UV[ix]; u1 = UV[ix + 1]; s0 = 0; s1 = svAt(u);
        dSeam = Math.min((u - u0) * W, (u1 - u) * W, (s1 - a) * H * 0.5);
      } else {
        kind = 2;
        ix = 0; while (ix < UC.length - 2 && u > UC[ix + 1]) ix++;
        u0 = UC[ix]; u1 = UC[ix + 1]; s0 = svAt(u); s1 = MARG_S;
        dSeam = Math.min((u - u0) * W, (u1 - u) * W, (a - s0) * H * 0.5, (s1 - a) * H * 0.5);
      }
      const sc = scute(kind, ix, kind === 1 || kind === 0 ? 0 : side);
      // ---- the sunburst: rays from the scute's rear outer corner ----
      const fu = u1 - (u1 - u0) * 0.12, fs = kind === 1 || kind === 0 ? 0.04 : s1 - (s1 - s0) * 0.18;
      const dx = (u - fu) * W, dy = (a - fs) * H * 0.5;
      const ang = Math.atan2(dy, dx), r = Math.hypot(dx, dy);
      // fine flame streaks, their widths wandering, broadening away from the
      // focus; a slow mottle under everything so no scute is a flat card
      const rays = clamp(0.55 * Math.sin(ang * 19 + sc.p1) + 0.30 * Math.sin(ang * 41 + sc.p2)
        + 0.25 * Math.sin(ang * 5 + sc.p1 * 2) - 0.30, 0, 1) * 1.4;
      const streak = Math.min(rays, 1) * sstep(2, 22, r) * (kind === 3 ? 0.55 : 1);
      const mottle = 0.6 * vnoise(u * 9 + nz0, a * 5 + nz0) + 0.4 * vnoise(u * 23 + nz0, a * 12);
      const fleck = clamp(Math.sin(ang * 7 + sc.p2) * Math.sin(r * 0.21 + sc.p1) - 0.74, 0, 1) * 2.5;
      const grain = (hash2(x, y) - 0.5) * 0.07;
      let k = sc.tone * (0.82 + 0.36 * mottle) * (1 - 0.42 * streak) * (1 + grain) + 0.16 * Math.min(fleck, 1);
      let rr = sc.col[0] * k, gg = sc.col[1] * k, bb = sc.col[2] * k;
      // ---- seams: a thin pale line, a faint worn edge beside it ----
      const seam = (1 - sstep(0.4, 1.5, dSeam)) * 0.62;
      const edge = (1 - sstep(1.5, 6, dSeam)) * 0.12;
      rr = rr * (1 - edge) * (1 - seam) + 202 * seam;
      gg = gg * (1 - edge) * (1 - seam) + 190 * seam;
      bb = bb * (1 - edge) * (1 - seam) + 150 * seam;
      // ---- the rim darkens toward the edge of the plan ----
      const rim = sstep(0.86, 1.0, a) * 0.35 + sstep(0.93, 1.0, u) * 0.3 + sstep(0.04, 0, u) * 0.3;
      rr *= 1 - rim; gg *= 1 - rim; bb *= 1 - rim;
      const o = (y * W + x) * 4;
      d[o] = rr; d[o + 1] = gg; d[o + 2] = bb; d[o + 3] = 255;
      // bump: each scute a shallow dome, the seams a groove, fine grain
      const bump = 112 + 34 * sstep(0, 7, dSeam) + grain * 60;
      bd[o] = bd[o + 1] = bd[o + 2] = bump; bd[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  bctx.putImageData(bimg, 0, 0);
  return { map: tex(c, true), bump: tex(b, false) };
}

// the plastron: cream-yellow, the paired plastral seams and the midline,
// and the bridge as a darker band with its four inframarginals
function plastronTexture(seed) {
  const W = 512, H = 256;
  const [c, ctx] = canvas(W, H);
  const rand = mulberry32(seed + 5);
  const g = ctx.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, '#d9cfa8');
  g.addColorStop(0.4, '#e6dcb4');
  g.addColorStop(1, '#d6caa0');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 60; i++) { // soft grey-olive blotching toward the edges
    const x = rand() * W, y = rand() < 0.5 ? rand() * H * 0.3 : H - rand() * H * 0.3;
    const r = 8 + rand() * 26;
    const sp = ctx.createRadialGradient(x, y, 0, x, y, r);
    sp.addColorStop(0, 'rgba(120,118,86,0.22)');
    sp.addColorStop(1, 'rgba(120,118,86,0)');
    ctx.fillStyle = sp;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // the bridge band each side, and its seams
  const bw = (1 - PW) * 0.5 * H;
  for (const [y0, y1] of [[0, bw], [H - bw, H]]) {
    ctx.fillStyle = 'rgba(178,164,116,0.9)';
    ctx.fillRect(0, y0, W, y1 - y0);
    ctx.strokeStyle = 'rgba(96,86,56,0.45)';
    ctx.lineWidth = 2;
    for (const u of [0.18, 0.36, 0.55, 0.74]) {
      ctx.beginPath(); ctx.moveTo(u * W, y0); ctx.lineTo(u * W, y1); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(0, y0 === 0 ? y1 : y0); ctx.lineTo(W, y0 === 0 ? y1 : y0); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(110,98,62,0.42)';
  ctx.lineWidth = 2;
  for (const u of [0.10, 0.25, 0.41, 0.57, 0.73, 0.87]) { // the six plastral seam pairs
    ctx.beginPath();
    ctx.moveTo(u * W, bw);
    ctx.quadraticCurveTo((u + 0.03) * W, H * 0.5, u * W, H - bw);
    ctx.stroke();
  }
  ctx.beginPath(); // midline
  ctx.moveTo(0, H * 0.5); ctx.lineTo(W, H * 0.5); ctx.stroke();
  return tex(c, true);
}

// A scale mosaic, per pixel: jittered cells with pale seams, the cell grid
// given in rows (so plates can be big along one edge and fine along the
// other) and wrapping in v where the surface does. `tone(u, v)` returns
// the base colour under the mosaic.
function mosaic(ctx, W, H, seed, rows, cols, seamW, tone, wrapV) {
  const img = ctx.createImageData(W, H), d = img.data;
  const nR = rows.length - 1;
  const rowOf = (v) => { let r = 0; while (r < nR - 1 && v > rows[r + 1]) r++; return r; };
  const seedOf = (r, cidx) => {
    // wrap rows if the surface wraps, clamp otherwise
    let rr = r, off = 0;
    if (wrapV) { if (rr < 0) { rr += nR; off = -1; } else if (rr >= nR) { rr -= nR; off = 1; } } else rr = clamp(rr, 0, nR - 1);
    const cc = ((cidx % cols) + cols) % cols;
    const jx = hash2(seed + rr * 31, cc * 17 + 1), jy = hash2(seed + rr * 31, cc * 17 + 5);
    const x = ((cc + 0.2 + 0.6 * jx) / cols) * W;
    const y = (rows[rr] + (rows[rr + 1] - rows[rr]) * (0.2 + 0.6 * jy) + off) * H;
    return [x, y, rr, cc];
  };
  for (let y = 0; y < H; y++) {
    const v = (y + 0.5) / H, r0 = rowOf(v);
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W, c0 = Math.floor(u * cols);
      let d1 = Infinity, d2 = Infinity, k1 = 0;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const [sx, sy, rr, cc] = seedOf(r0 + dr, c0 + dc);
          const dist = Math.hypot(x - sx, y - sy);
          if (dist < d1) { d2 = d1; d1 = dist; k1 = rr * 977 + cc; } else if (dist < d2) d2 = dist;
        }
      }
      const seam = 1 - sstep(seamW * 0.5, seamW * 1.5, d2 - d1);
      const cellK = 0.86 + 0.28 * hash2(seed + k1, 3);
      const grain = 1 + (hash2(x, y) - 0.5) * 0.08;
      const [tr, tg, tb] = tone(u, v);
      const o = (y * W + x) * 4;
      d[o] = (tr * cellK * grain) * (1 - seam) + 208 * seam;
      d[o + 1] = (tg * cellK * grain) * (1 - seam) + 198 * seam;
      d[o + 2] = (tb * cellK * grain) * (1 - seam) + 156 * seam;
      d[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

// the head: big scales over the crown and sides in a coarse mosaic, the two
// prefrontals over the snout, a pale throat, the dark beak line
function headTexture(seed) {
  const W = 512, H = 256;
  const [c, ctx] = canvas(W, H);
  const rows = [0, 0.09, 0.2, 0.32, 0.43, 0.5, 0.57, 0.68, 0.8, 0.91, 1];
  mosaic(ctx, W, H, seed + 9, rows, 9, 2.0, (u, v) => {
    const throat = sstep(0.32, 0.48, Math.abs(v - 0.5));
    const snout = sstep(0.3, 0.0, u) * 0.12;
    return [
      (96 + snout * 40) * (1 - throat) + 206 * throat,
      (104 + snout * 30) * (1 - throat) + 196 * throat,
      (70 + snout * 20) * (1 - throat) + 152 * throat,
    ];
  }, true);
  // the prefrontals: one pair of large scales on top of the snout, between
  // the eyes, and the beak line down each side to the corner of the mouth
  ctx.strokeStyle = 'rgba(214,204,168,0.85)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(W * 0.06, H * 0.5); ctx.lineTo(W * 0.40, H * 0.5);
  ctx.moveTo(W * 0.40, H * 0.36); ctx.lineTo(W * 0.40, H * 0.64);
  ctx.moveTo(W * 0.06, H * 0.40); ctx.quadraticCurveTo(W * 0.24, H * 0.30, W * 0.40, H * 0.36);
  ctx.moveTo(W * 0.06, H * 0.60); ctx.quadraticCurveTo(W * 0.24, H * 0.70, W * 0.40, H * 0.64);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(22,20,14,0.9)';
  ctx.lineWidth = 3;
  for (const sgn of [1, -1]) {
    ctx.beginPath();
    for (let i = 0; i <= 20; i++) {
      const t = (i / 20) * 0.42;
      const th = 1.55 + 0.45 * Math.pow(t / 0.42, 0.7) + 0.35 * (1 - t / 0.42) * (1 - t / 0.42);
      const x = t * W, y = (0.5 + sgn * th / (Math.PI * 2)) * H;
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.stroke();
  }
  // the tip of the snout is the loft's pole, where every mosaic seam meets:
  // paint it as one dark horn cap so no pale star sits on the beak
  const cap = ctx.createLinearGradient(0, 0, W * 0.05, 0);
  cap.addColorStop(0, 'rgba(70,74,50,1)');
  cap.addColorStop(0.6, 'rgba(70,74,50,0.85)');
  cap.addColorStop(1, 'rgba(70,74,50,0)');
  ctx.fillStyle = cap;
  ctx.fillRect(0, 0, W * 0.05, H);
  // nostrils: two dark pits just back from the tip of the snout
  ctx.fillStyle = 'rgba(20,18,12,0.9)';
  for (const sgn of [1, -1]) {
    ctx.beginPath();
    ctx.ellipse(W * 0.035, (0.5 + sgn * 0.045) * H, 3, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  return tex(c, true);
}

// the flipper: big plates along the leading edge (v 0 and 1) thinning to a
// fine reticulation toward the trailing edge, olive above, paler below
function flipperTexture(seed) {
  const W = 512, H = 256;
  const [c, ctx] = canvas(W, H);
  const rows = [0, 0.08, 0.17, 0.27, 0.36, 0.44, 0.5, 0.56, 0.64, 0.73, 0.83, 0.92, 1];
  mosaic(ctx, W, H, seed + 13, rows, 14, 1.6, (u, v) => {
    const under = sstep(0.5, 0.6, v) * (1 - sstep(0.9, 1.0, v));
    const tip = sstep(0.55, 1.0, u) * 0.12;
    return [
      (84 - tip * 30) * (1 - under) + 176 * under,
      (98 - tip * 30) * (1 - under) + 168 * under,
      (62 - tip * 20) * (1 - under) + 124 * under,
    ];
  }, true);
  // the single claw: a small dark horn on the leading edge (v 0 and 1),
  // a little past halfway out; the tiny cone it used to be stuck out of the
  // blade like a pin
  ctx.fillStyle = 'rgba(40,34,24,0.95)';
  for (const y of [0, H]) {
    ctx.beginPath();
    ctx.moveTo(W * 0.545, y - 5); ctx.lineTo(W * 0.575, y - 5); ctx.lineTo(W * 0.58, y); ctx.lineTo(W * 0.575, y + 5); ctx.lineTo(W * 0.545, y + 5);
    ctx.closePath(); ctx.fill();
  }
  // the trailing edge darkens
  const g = ctx.createLinearGradient(0, H * 0.35, 0, H * 0.5);
  g.addColorStop(0, 'rgba(26,30,16,0)');
  g.addColorStop(1, 'rgba(26,30,16,0.35)');
  ctx.fillStyle = g;
  ctx.fillRect(0, H * 0.35, W, H * 0.15);
  return tex(c, true);
}

// neck and tail skin: a fine reticulation over olive, with the throat pale
function skinTexture(seed) {
  const W = 256, H = 256;
  const [c, ctx] = canvas(W, H);
  const rows = []; for (let i = 0; i <= 12; i++) rows.push(i / 12);
  mosaic(ctx, W, H, seed + 21, rows, 12, 1.8, (u, v) => {
    const throat = sstep(0.3, 0.47, Math.abs(v - 0.5));
    return [92 * (1 - throat) + 200 * throat, 100 * (1 - throat) + 190 * throat, 68 * (1 - throat) + 148 * throat];
  }, true);
  // the neck folds: soft transverse creases
  ctx.strokeStyle = 'rgba(30,32,18,0.35)';
  for (let i = 0; i < 6; i++) {
    const x = W * (0.56 + 0.07 * i);
    ctx.lineWidth = 2 + (i % 2);
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.bezierCurveTo(x + 5, H * 0.3, x - 5, H * 0.7, x, H); ctx.stroke();
  }
  return tex(c, true);
}

// ------------------------------------------------------------ assembly
// One anatomy, two dress codes: the swimmer's materials take the
// underwater caustic patch, the nester's cast shadows on the sand.
function buildTurtleCore({ seed, swim }) {
  // one shader program per part across all turtles: the seed only changes
  // textures (uniforms), never the shader code, so the cache key stays flat
  const patch = swim ? (mat, name) => uwPatch(mat, name) : (mat) => mat;
  const shadows = !swim;

  const shell = shellTextures(seed);
  const wet = { metalness: 0, clearcoat: swim ? 0.3 : 0.18, clearcoatRoughness: 0.5 };
  const shellMat = patch(new THREE.MeshPhysicalMaterial({
    map: shell.map, bumpMap: shell.bump, bumpScale: 0.004, roughness: 0.48, ...wet,
  }), 'seaturtle-shell');
  const plastronMat = patch(new THREE.MeshPhysicalMaterial({
    map: plastronTexture(seed), roughness: 0.6, ...wet, clearcoat: 0.12,
  }), 'seaturtle-plastron');
  const headMat = patch(new THREE.MeshPhysicalMaterial({
    map: headTexture(seed), roughness: 0.62, ...wet, clearcoat: 0.15,
  }), 'seaturtle-head');
  const skinMat = patch(new THREE.MeshPhysicalMaterial({
    map: skinTexture(seed), roughness: 0.66, ...wet, clearcoat: 0.12,
  }), 'seaturtle-skin');
  const finMat = patch(new THREE.MeshPhysicalMaterial({
    map: flipperTexture(seed), roughness: 0.58, ...wet, clearcoat: 0.15, side: THREE.DoubleSide,
  }), 'seaturtle-fin');
  const eyeMat = patch(new THREE.MeshPhysicalMaterial({
    color: 0x0c0a08, roughness: 0.1, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05,
  }), 'seaturtle-eye');

  const g = new THREE.Group();
  // the brains read head.position.y as an absolute (0.02 at sea, 0.13 ashore),
  // so the body midline sits a centimetre under the head's rest height: ashore
  // that puts the plastron a hair above the sand she is placed on
  const headY = swim ? 0.02 : 0.13;
  // ashore she is placed 5.5 cm over the sand: the body midline sits so the
  // plastron rests a hair above it; at sea the midline is near the origin
  const bodyY = swim ? headY - 0.01 : headY - 0.05;

  const carapace = new THREE.Mesh(carapaceGeometry(), shellMat);
  carapace.position.y = bodyY;
  carapace.castShadow = shadows;
  g.add(carapace);
  const plastron = new THREE.Mesh(plastronGeometry(), plastronMat);
  plastron.position.y = bodyY;
  g.add(plastron);

  // The head is a group the brains drive through head.position.y: 0.02 at
  // sea and 0.13 ashore at rest, up to 8 cm more to breathe, 4 cm less to
  // freeze. That number used to translate a sphere on a stub; a real neck is
  // rooted inside the shell, so a translation would carry it up through the
  // carapace. The group therefore pivots at the front rim and turns the
  // brains' lift into a PITCH of the neck about that rim (updateMatrix below):
  // the nose rises, the buried root stays put. The neck itself hangs from
  // the opening between nuchal edge and plastron, below the rim.
  // the neck's axis hangs 2 cm under the body midline whatever the build
  const HEAD_PIVOT_X = 0.46, NAPE_X = 0.04, NECK_DROP = bodyY - 0.02 - headY;
  const head = new THREE.Group();
  head.position.set(HEAD_PIVOT_X, headY, 0);
  g.add(head);
  const _hp = new THREE.Vector3(), _hq = new THREE.Quaternion(), _hz = new THREE.Vector3(0, 0, 1);
  head.updateMatrix = function () {
    const lift = this.position.y - headY;
    _hp.set(HEAD_PIVOT_X, headY, 0);
    _hq.setFromAxisAngle(_hz, lift * 2.5);
    this.matrix.compose(_hp, _hq, this.scale);
    this.matrixWorldNeedsUpdate = true;
  };
  const skull = new THREE.Mesh(headGeometry(), headMat);
  skull.position.set(NAPE_X, NECK_DROP, 0);
  skull.castShadow = shadows;
  head.add(skull);
  const neck = new THREE.Mesh(neckGeometry(), skinMat);
  neck.position.set(NAPE_X, NECK_DROP, 0);
  neck.castShadow = shadows;
  head.add(neck);

  const eyeR = 0.016;
  for (const sgn of [1, -1]) {
    const at = new THREE.Vector3(), out = new THREE.Vector3();
    headRing(0.42, sgn * 1.05, at);
    out.set(0, at.y, at.z).normalize();
    at.x += NAPE_X; at.y += NECK_DROP;
    const eye = new THREE.Mesh(new THREE.SphereGeometry(eyeR, 12, 9), eyeMat);
    eye.position.copy(at).addScaledVector(out, -eyeR * 0.4);
    head.add(eye);
    const lid = new THREE.Mesh(new THREE.TorusGeometry(eyeR * 1.08, eyeR * 0.28, 6, 14), skinMat);
    lid.position.copy(at).addScaledVector(out, -eyeR * 0.3);
    lid.lookAt(lid.position.clone().add(out));
    lid.scale.set(1.15, 0.9, 1);
    head.add(lid);
  }

  const tail = new THREE.Mesh(tailGeometry(), skinMat);
  tail.position.set(-0.43, bodyY - 0.05, 0);
  tail.rotation.z = -0.2;
  g.add(tail);

  // the flippers: pivots in the bridge band at the shoulders and hips, where
  // a real flipper comes out of the skin pocket between rim and plastron,
  // each in a fleshy sleeve so the root reads as a limb leaving a body and
  // not a blade hung under a shell. Blades run along local +x so the
  // brains' rotation.z flaps and rotation.y sweeps them.
  const flipY = bodyY - LIP * 0.5;
  const camber = swim ? 0.08 : 0.12;
  const mk = (spec, px, pz, splay, m, sleeve) => {
    const pivot = new THREE.Group();
    pivot.position.set(px, flipY, pz);
    const f = new THREE.Mesh(flipperGeometry(spec, m, camber), finMat);
    f.castShadow = shadows;
    pivot.add(f);
    pivot.rotation.y = splay * m;
    g.add(pivot);
    const pocket = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), skinMat);
    pocket.scale.set(sleeve[0], sleeve[1], sleeve[2]);
    pocket.position.set(px, flipY + 0.004, pz * 0.96);
    pocket.castShadow = shadows;
    g.add(pocket);
    return pivot;
  };
  const frontL = mk(FRONT, 0.30, 0.335, -0.5, 1, [0.095, 0.04, 0.075]);
  const frontR = mk(FRONT, 0.30, -0.335, -0.5, -1, [0.095, 0.04, 0.075]);
  const backL = mk(REAR, -0.33, 0.20, -2.35, 1, [0.07, 0.034, 0.06]);
  const backR = mk(REAR, -0.33, -0.20, -2.35, -1, [0.07, 0.034, 0.06]);

  return { group: g, head, frontL, frontR, backL, backR };
}

// The beach nester. Casts shadows; sits on her plastron for the crawl.
export function buildTurtleMesh() {
  return buildTurtleCore({ seed: 77, swim: false });
}

// The open-water swimmer. Materials carry the underwater caustic patch.
export function buildSwimTurtleMesh(seed) {
  return buildTurtleCore({ seed, swim: true });
}

// ---------------------------------------------------------- the hatchlings
// A nest holds dozens of them and they all break out inside a minute, so the
// whole boil has to be one draw call: a single merged body-and-flippers
// geometry, instanced, with the paddling baked into the vertex shader. Each
// instance carries its own beat phase, stroke rate, and a land↔water blend —
// hatchlings crawl on an alternating diagonal gait and switch to the
// synchronous front-flipper frenzy the moment the surf takes them.
//
// The look is the hatchling look, not a shrunk adult: near-black keeled
// carapace, pale plastron, and the bright rim along the flipper edges that
// is the only part of them you can pick out on dark sand.

const HATCH_LEN = 0.095;   // carapace length, metres (a real one is ~0.05)

// three panels in one strip: carapace | skin+flipper | plastron
function hatchlingAtlas() {
  const W = 192, H = 64, P = 64; // one panel is 64 wide
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  const rand = mulberry32(0x4a17);

  // ---- panel 0: carapace. Near-black olive, faint scutes, three keels.
  const cg = ctx.createLinearGradient(0, 0, 0, H);
  cg.addColorStop(0, '#333a29');
  cg.addColorStop(0.5, '#414a34');
  cg.addColorStop(1, '#303726');
  ctx.fillStyle = cg;
  ctx.fillRect(0, 0, P, H);
  // scute seams: a coarse 4x3 grid, lighter tile inside a dark seam
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 4; col++) {
      const x = col * P / 4, y = row * H / 3;
      const k = 0.9 + rand() * 0.3;
      ctx.fillStyle = `rgba(${(64 * k) | 0},${(73 * k) | 0},${(50 * k) | 0},0.45)`;
      ctx.fillRect(x + 1.5, y + 1.5, P / 4 - 3, H / 3 - 3);
    }
  }
  // the three dorsal keels a green hatchling carries: pale ridge lines
  for (const v of [0.5, 0.24, 0.76]) {
    ctx.strokeStyle = v === 0.5 ? 'rgba(150,152,120,0.34)' : 'rgba(136,140,110,0.22)';
    ctx.lineWidth = v === 0.5 ? 2 : 1.5;
    ctx.beginPath();
    ctx.moveTo(2, H * v);
    ctx.lineTo(P - 2, H * v);
    ctx.stroke();
  }
  // pale carapace margin all the way round the rim
  ctx.strokeStyle = 'rgba(206,206,178,0.62)';
  ctx.lineWidth = 3;
  ctx.strokeRect(2.5, 2.5, P - 5, H - 5);

  // ---- panel 1: skin and flippers. Dark, with a bright margin at the tip
  // (u→1 within the panel), which is where the flipper UVs put the edge.
  const sg = ctx.createLinearGradient(P, 0, P * 2, 0);
  sg.addColorStop(0, '#39402f');
  sg.addColorStop(0.55, '#454d39');
  sg.addColorStop(1, '#525a43');
  ctx.fillStyle = sg;
  ctx.fillRect(P, 0, P, H);
  for (let i = 0; i < 130; i++) { // fine reticulation across the skin
    const x = P + 6 + rand() * (P - 12), y = 6 + rand() * (H - 12);
    ctx.strokeStyle = 'rgba(168,172,138,0.13)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.arc(x, y, 0.7 + rand() * 1.0, 0, Math.PI * 2);
    ctx.stroke();
  }
  // the pale margin, all the way round: the flipper UVs run root→tip in u
  // and edge→edge in v, so a border here rims the whole blade. The head and
  // neck sit in the middle of the panel and never touch it.
  for (const [w, a] of [[7, 0.28], [4.5, 0.5], [2, 0.8]]) {
    ctx.strokeStyle = `rgba(222,219,196,${a})`;
    ctx.lineWidth = w;
    ctx.strokeRect(P + w / 2, w / 2, P - w, H - w);
  }

  // ---- panel 2: plastron. Pale cream with the midline seam.
  const pg = ctx.createLinearGradient(P * 2, 0, P * 2, H);
  pg.addColorStop(0, '#ded9bd');
  pg.addColorStop(0.5, '#eae5cb');
  pg.addColorStop(1, '#d6d0b2');
  ctx.fillStyle = pg;
  ctx.fillRect(P * 2, 0, P, H);
  ctx.strokeStyle = 'rgba(140,132,100,0.35)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(P * 2 + 2, H / 2);
  ctx.lineTo(W - 2, H / 2);
  ctx.stroke();

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// squeeze a 0..1 uv into one third of the atlas, inset off the panel seams
function toPanel(u, v, panel) {
  const inset = 0.03;
  const uu = THREE.MathUtils.clamp(u, 0, 1) * (1 - inset * 2) + inset;
  return [(panel + uu) / 3, THREE.MathUtils.clamp(v, 0.02, 0.98)];
}

// the body: one squashed sphere, keeled along the spine. Its top half takes
// the carapace panel in plan projection (so the scute grid never pinches at
// the pole), its bottom half the plastron.
function hatchlingBody() {
  const geo = new THREE.SphereGeometry(1, 14, 9);
  const p = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const up = y > -0.02;
    // egg-shaped in plan: narrow at the shoulders, broad over the hips
    const taper = 1 - Math.max(x, 0) * 0.20 + Math.max(-x, 0) * 0.06;
    z *= taper;
    if (up) {
      // three keels: the spine ridge and a costal one either side of it
      const ridge = Math.exp(-Math.pow(z / 0.12, 2)) * 0.12
        + Math.exp(-Math.pow((Math.abs(z) - 0.52) / 0.14, 2)) * 0.07;
      const r = 1 + ridge;
      x *= r; y *= r; z *= r;
      y *= 1 - Math.pow(Math.abs(x), 3) * 0.25; // the rim tucks under, front and back
    } else {
      y *= 0.5;  // the plastron is nearly flat next to the dome
    }
    p.setXYZ(i, x, y, z);
    const [uu, vv] = toPanel(x * 0.5 + 0.5, z * 0.5 + 0.5, up ? 0 : 2);
    uv.setXY(i, uu, vv);
  }
  geo.computeVertexNormals();
  geo.scale(HATCH_LEN * 0.5, HATCH_LEN * 0.175, HATCH_LEN * 0.37);
  return geo;
}

// the head: a small tapered sphere on the skin panel
function hatchlingHead() {
  const geo = new THREE.SphereGeometry(1, 8, 6);
  const p = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const fw = Math.max(x, 0);
    y *= 1 - fw * 0.42; z *= 1 - fw * 0.46; y -= fw * fw * 0.18;
    p.setXYZ(i, x, y, z);
    // keep the head off the bright flipper margin: hold it in the dark half
    const [uu, vv] = toPanel(0.3 + (x * 0.5 + 0.5) * 0.3, 0.36 + (z * 0.5 + 0.5) * 0.28, 1);
    uv.setXY(i, uu, vv);
  }
  geo.computeVertexNormals();
  geo.scale(HATCH_LEN * 0.22, HATCH_LEN * 0.155, HATCH_LEN * 0.155);
  geo.translate(HATCH_LEN * 0.54, HATCH_LEN * 0.025, 0);
  return geo;
}

// the neck: a short sleeve bridging the shell rim to the skull, so the head
// reads as held out in front rather than glued on
function hatchlingNeck() {
  const geo = new THREE.CylinderGeometry(HATCH_LEN * 0.085, HATCH_LEN * 0.125, HATCH_LEN * 0.13, 7);
  geo.rotateZ(Math.PI / 2);
  geo.translate(HATCH_LEN * 0.43, HATCH_LEN * 0.015, 0);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const [uu, vv] = toPanel(0.18, 0.5, 1);
    uv.setXY(i, uu, vv);
  }
  return geo;
}

// a paddle: a flat pentagon fanned from the root, pale toward the tip
function hatchlingPaddle(len, wid, side, sweep) {
  const pts = [
    [0, -wid * 0.32], [len * 0.40, -wid * 0.5], [len * 0.78, -wid * 0.42],
    [len, -wid * 0.14], [len * 0.94, wid * 0.12], [len * 0.62, wid * 0.32],
    [len * 0.30, wid * 0.44], [0, wid * 0.28],
  ];
  const pos = [], uv = [], idx = [];
  for (const [px, pz] of pts) {
    // cambered: the blade droops toward the tip, so it catches light along
    // its length instead of reading as a flat cut-out
    pos.push(px, -Math.pow(px / len, 2) * len * 0.14, pz * side);
    const [uu, vv] = toPanel(px / len, pz / wid + 0.5, 1);
    uv.push(uu, vv);
  }
  for (let i = 1; i < pts.length - 1; i++) idx.push(0, i, i + 1);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  geo.rotateY(sweep * side);
  return geo;
}

// The hatchling asset: merged geometry + the paddling material. `count` sets
// the instance-attribute length; `rand` jitters each hatchling's beat.
export function buildHatchlingAsset(count, rand) {
  const L = HATCH_LEN;
  const parts = [];
  const limbs = [];   // {geo, limb, side, pivot}

  const body = hatchlingBody();
  parts.push({ geo: body, limb: 0, side: 1, pivot: [0, 0, 0] });
  parts.push({ geo: hatchlingHead(), limb: 0, side: 1, pivot: [0, 0, 0] });
  parts.push({ geo: hatchlingNeck(), limb: 0, side: 1, pivot: [0, 0, 0] });

  // tail: a stub cone off the back, on the skin panel
  const tail = new THREE.ConeGeometry(L * 0.035, L * 0.12, 5);
  tail.rotateZ(Math.PI / 2);
  tail.translate(-L * 0.55, -L * 0.02, 0);
  const tuv = tail.attributes.uv;
  for (let i = 0; i < tuv.count; i++) {
    const [uu, vv] = toPanel(0.2, 0.5, 1);
    tuv.setXY(i, uu, vv);
  }
  parts.push({ geo: tail, limb: 0, side: 1, pivot: [0, 0, 0] });

  // Four paddles, and the fronts are enormous on a hatchling: oars nearly
  // as long as the shell, hung off the shoulders so they clear its rim.
  for (const side of [1, -1]) {
    const px = L * 0.20, py = -L * 0.03, pz = L * 0.26 * side;
    const g = hatchlingPaddle(L * 0.74, L * 0.30, side, -0.62);
    g.translate(px, py, pz);
    limbs.push({ geo: g, limb: 1, side, pivot: [px, py, pz] });
  }
  for (const side of [1, -1]) {
    const px = -L * 0.36, py = -L * 0.03, pz = L * 0.20 * side;
    const g = hatchlingPaddle(L * 0.36, L * 0.24, side, -2.05);
    g.translate(px, py, pz);
    limbs.push({ geo: g, limb: 2, side, pivot: [px, py, pz] });
  }
  parts.push(...limbs);

  // stamp the per-vertex limb identity before merging, so the shader knows
  // which vertices swing and around what
  for (const part of parts) {
    const n = part.geo.attributes.position.count;
    const lim = new Float32Array(n).fill(part.limb);
    const sid = new Float32Array(n).fill(part.side);
    const piv = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      piv[i * 3] = part.pivot[0];
      piv[i * 3 + 1] = part.pivot[1];
      piv[i * 3 + 2] = part.pivot[2];
    }
    part.geo.setAttribute('aLimb', new THREE.Float32BufferAttribute(lim, 1));
    part.geo.setAttribute('aSide', new THREE.Float32BufferAttribute(sid, 1));
    part.geo.setAttribute('aPivot', new THREE.Float32BufferAttribute(piv, 3));
  }

  const geo = mergeGeometries(parts.map((p) => p.geo.toNonIndexed()));
  for (const p of parts) p.geo.dispose();

  // per-instance: beat phase, stroke rate jitter, and the land↔water blend
  const phase = new Float32Array(count), rate = new Float32Array(count);
  const swim = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    phase[i] = rand() * Math.PI * 2;
    rate[i] = rand() * 3.4;
  }
  geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phase, 1));
  geo.setAttribute('aRate', new THREE.InstancedBufferAttribute(rate, 1));
  const swimAttr = new THREE.InstancedBufferAttribute(swim, 1);
  swimAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aSwim', swimAttr);

  const mat = new THREE.MeshStandardMaterial({
    map: hatchlingAtlas(),
    roughness: 0.5,           // they come out of the sand wet and shiny
    metalness: 0,
    side: THREE.DoubleSide,   // the paddles are single-sided pentagons
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.vertexShader = `
      attribute float aLimb;
      attribute float aSide;
      attribute vec3 aPivot;
      attribute float aPhase;
      attribute float aRate;
      attribute float aSwim;
      uniform float uTime;
      // one stroke pair, reused by the normal and the position: sweep is the
      // fore-aft oar stroke, flap the dorso-ventral beat
      vec2 hStroke(void) {
        if (aLimb < 0.5) return vec2(0.0);
        float front = step(aLimb, 1.5);        // 1 front oar, 0 rear rudder
        // on sand they walk a diagonal: front-left swings with rear-right
        float diag = mod(step(aSide, 0.0) + (1.0 - front), 2.0) * 3.14159265;
        float ph = uTime * (7.0 + aRate) + aPhase;
        float land = sin(ph + diag);
        float sea = sin(ph * 1.25);            // in water both fronts beat as one
        return vec2(
          (1.0 - aSwim) * land * (front > 0.5 ? 0.62 : 0.34) * aSide,
          mix(max(land, 0.0) * 0.34, sea * (front > 0.5 ? 1.0 : 0.28), aSwim) * aSide);
      }
      vec3 hSwing(vec3 v, vec2 s) {
        float cs = cos(s.x), ss = sin(s.x);
        v = vec3(v.x * cs + v.z * ss, v.y, v.z * cs - v.x * ss);
        float cf = cos(s.y), sf = sin(s.y);
        return vec3(v.x, v.y * cf - v.z * sf, v.z * cf + v.y * sf);
      }
    ` + shader.vertexShader.replace(
      '#include <beginnormal_vertex>',
      `#include <beginnormal_vertex>
      vec2 hS = hStroke();
      if (aLimb > 0.5) objectNormal = hSwing(objectNormal, hS);`
    ).replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      if (aLimb > 0.5) transformed = aPivot + hSwing(transformed - aPivot, hS);`
    );
  };
  mat.customProgramCacheKey = () => 'hatchling-v1';

  return { geo, mat, swim, swimAttr, length: HATCH_LEN };
}
