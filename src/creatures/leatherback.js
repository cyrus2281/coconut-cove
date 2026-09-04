// The leatherback turtle as an asset: Dermochelys coriacea, the largest
// turtle alive and the only one without a hard shell. The body is built here
// and driven by world/leatherback.js (the jelly visits); the /components page
// shows one alone. What makes it a leatherback and not a scaled green turtle:
//
//   * no scutes and no shell. The carapace is a leathery, tar-black hide over
//     a mosaic of small bones, drawn tight over SEVEN longitudinal ridges
//     (keels) that run from the nuchal edge to a pointed caudal peak, with
//     the surfaces between them gently fluted. The ridges are real geometry:
//     a dome scalloped between fixed lateral stations, converging with the
//     teardrop plan to the tail point. The outermost pair is the sharp edge
//     where the dome meets the plastron, so the body is one closed hide with
//     a keel for a rim, not a lid on a box;
//   * the colour is black with pale pink-white spotting, densest along the
//     ridges (the seven dotted lines are how you know one from the air), a
//     blotched pink-white plastron, and the pink blaze on the crown of the
//     head (the pineal spot, unique to each animal);
//   * the front flippers are enormous and clawless: wing-like foils longer
//     than half the carapace, spanning well over two metres on a two-metre
//     animal, lofted as lens sections and flexed on the CPU so the tips lag
//     the stroke the way a wing's do;
//   * the upper jaw is deeply notched: two cusps flanking a central notch,
//     the W of the profile, with the lower jaw's hooked tip nesting in the
//     notch. The head is lofted and split along that lip line into a skull
//     and a hinged jaw, so the mouth can open on a jelly.
//
// Nose +x, origin at the carapace centre, like every swimmer here. The hides
// are painted once and shared for the session; the geometry is per animal.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { uwPatch } from '../world/underwater.js';

export const LEATHERBACK_CL = 1.55;   // carapace length, nuchal edge to caudal peak, metres
const CL = LEATHERBACK_CL;
const XF = CL * 0.5 + 0.06;           // the front of the body cap (shoulders)
const XB = -CL * 0.5;                 // the caudal peak
const WMAX = 0.42;                    // half-width at the widest
const HMAX = 0.23;                    // dome height over the midline
const DMAX = 0.15;                    // plastron depth under it
const RIDGES = [-1, -0.72, -0.38, 0, 0.38, 0.72, 1]; // lateral stations of the seven keels
const HL = 0.29;                      // head, nose to nape
const FRONT_LEN = 1.06;               // a front flipper, shoulder to tip
const REAR_LEN = 0.44;
export const LEATHERBACK_SPAN = 2 * FRONT_LEN + 0.66;

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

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

// --------------------------------------------------------------- lofting
// A grid of NS+1 stations by NR+1 ring points, positions from `at(i, k, out)`
// and uvs from `uv(i, k, out)`. Winding is settled AFTER the fact against an
// outward direction (`outward(pos, i, out)`): if the mean normal points the
// wrong way the triangles are flipped, so no loft here can come out inside
// out however its axes are laid.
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

// the seven-keel section: a full arch scalloped between fixed lateral
// stations, so the keels are where the scallops meet. `flute` is the depth of
// the scallop at mid-span, as a fraction of the arch height
function keeled(s, h, flute, stations) {
  const arch = h * Math.pow(Math.max(1 - s * s, 0), 0.6);
  let i = 0;
  while (i < stations.length - 2 && s > stations[i + 1]) i++;
  const a = stations[i], b = stations[i + 1];
  const f = clamp((s - a) / (b - a), 0, 1);
  // the outermost bays are steep already: shallower scallops there
  const outer = (i === 0 || i === stations.length - 2) ? 0.55 : 1;
  return arch - flute * h * outer * Math.pow(Math.sin(Math.PI * f), 1.15);
}

// ----------------------------------------------------------- the body
// plan half-width, dome height and plastron depth along the body, u = 0 at
// the front of the shoulder cap, 1 at the caudal peak. The nuchal edge is a
// broad arc, the widest point sits at the front third, and everything
// converges on the tail point: the teardrop
const wProf = curve([[0, 0], [0.02, 0.36], [0.06, 0.66], [0.14, 0.88], [0.32, 1.0], [0.55, 0.92], [0.74, 0.68], [0.88, 0.40], [0.96, 0.16], [1, 0]]);
const hProf = curve([[0, 0], [0.02, 0.34], [0.06, 0.64], [0.15, 0.88], [0.32, 1.0], [0.55, 0.94], [0.74, 0.72], [0.88, 0.44], [0.96, 0.18], [1, 0]]);
const dProf = curve([[0, 0], [0.02, 0.5], [0.06, 0.8], [0.15, 0.92], [0.35, 1.0], [0.6, 0.92], [0.78, 0.66], [0.9, 0.36], [0.97, 0.12], [1, 0]]);
const NS_B = 72, NR_B = 40;

function bodyGeometry(dorsal) {
  const bx = (u) => XF + (XB - XF) * u;
  return loft(NS_B, NR_B, (i, k, out) => {
    const u = i / NS_B, s = -1 + 2 * (k / NR_B);
    const W = WMAX * wProf(u);
    let y;
    if (dorsal) y = keeled(s, HMAX * hProf(u), 0.19, RIDGES);
    else y = -keeled(s, DMAX * dProf(u), 0.06, [-1, -0.5, 0, 0.5, 1]) * Math.pow(Math.max(1 - s * s, 0), 0.12);
    out.set(bx(u), y, s * W);
  }, (i, k, out) => out.set(i / NS_B, k / NR_B),
  (p, i, out) => out.set(0, dorsal ? 1 : -1, 0));
}

// ----------------------------------------------------------- the head
// nose at t = 0, nape at t = 1. Broad, blunt and domed; the jaw line runs
// from the notch at the tip down round the cusps and back to the corner
const hw = curve([[0, 0.04], [0.04, 0.32], [0.10, 0.56], [0.2, 0.76], [0.4, 0.92], [0.62, 1.0], [0.85, 0.97], [1, 0.9]]);
const hh = curve([[0, 0.16], [0.05, 0.50], [0.16, 0.74], [0.38, 0.93], [0.62, 1.0], [0.85, 0.97], [1, 0.9]]);
const hd = curve([[0, 0.16], [0.05, 0.62], [0.18, 0.84], [0.42, 0.96], [0.7, 1.0], [1, 0.92]]);
// the lip line as a ring angle (0 = crown, pi = throat): small at the tip so
// the jaw's hook rises into the notch, deepest at the cusps, easing back up
// to the mouth corner and closing under the throat behind it
const lipAng = curve([[0, 0.9], [0.03, 1.5], [0.07, 2.3], [0.09, 2.55], [0.11, 2.42], [0.2, 2.22], [0.34, 2.08], [0.45, 2.0], [0.53, Math.PI]]);
// the mandible sits a little inside the skull's line, so the cusps overhang
// it and the lip reads as a ledge, not a seam
const JAW_INSET = 0.955;
const JAW_T = 0.53;   // the jaw piece ends here
const HEAD_W = 0.12, HEAD_H = 0.105, HEAD_D = 0.09, HEAD_N = 2.5;
const NS_H = 40, NR_H = 36, NS_J = 24, NR_J = 20;

function headRing(t, th, out) {
  const w = HEAD_W * hw(t), h = HEAD_H * hh(t), d = HEAD_D * hd(t);
  const c = Math.cos(th), s = Math.sin(th);
  const e = 2 / HEAD_N;
  const y = (c >= 0 ? h : d) * Math.sign(c) * Math.pow(Math.abs(c), e);
  const z = w * Math.sign(s) * Math.pow(Math.abs(s), e);
  return out.set(HL * (1 - t), y, z);
}
const headUV = (t, th) => [t * 0.56, 0.5 + th / (Math.PI * 2)];

function skullGeometry() {
  return loft(NS_H, NR_H, (i, k, out) => {
    const t = i / NS_H;
    const half = t < JAW_T ? lipAng(t) : Math.PI;
    headRing(t, -half + 2 * half * (k / NR_H), out);
  }, (i, k, out) => {
    const t = i / NS_H, half = t < JAW_T ? lipAng(t) : Math.PI;
    const [uu, vv] = headUV(t, -half + 2 * half * (k / NR_H));
    out.set(uu, vv);
  }, (p, i, out) => out.set(0, p.y, p.z).normalize());
}

function jawGeometry() {
  const tMax = JAW_T - 0.005;
  return loft(NS_J, NR_J, (i, k, out) => {
    const t = (i / NS_J) * tMax;
    const half = lipAng(t);
    headRing(t, half + (2 * Math.PI - 2 * half) * (k / NR_J), out);
    out.y *= JAW_INSET; out.z *= JAW_INSET;
  }, (i, k, out) => {
    const t = (i / NS_J) * tMax, half = lipAng(t);
    const th = half + (2 * Math.PI - 2 * half) * (k / NR_J);
    out.set(t * 0.56, 0.5 + th / (Math.PI * 2)); // runs on past 1: the hide wraps
  }, (p, i, out) => out.set(0, p.y, p.z).normalize());
}

// the roof of the mouth and the floor of the jaw: strips across the open
// side of each piece, bulged away from the lip plane so they never touch
function mouthStrip(floor) {
  const NSM = 24, NRM = 6, tMax = JAW_T - 0.005;
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  return loft(NSM, NRM, (i, k, out) => {
    const t = (i / NSM) * tMax, half = lipAng(t), q = k / NRM;
    headRing(t, -half, a);
    headRing(t, half, b);
    out.lerpVectors(a, b, q);
    if (floor) { out.y *= JAW_INSET; out.z *= JAW_INSET; }
    // the bulge dies with the wedge toward the mouth corner, so neither strip
    // shows through the jaw where it thins to nothing
    const bulge = HEAD_D * hd(t) * 0.22 * Math.sin(Math.PI * q) * clamp((Math.PI - half) / 1.1, 0, 1);
    out.y += floor ? -bulge : bulge;
  }, (i, k, out) => out.set(0.93 + 0.06 * (k / NRM), 0.62 + 0.3 * (i / NSM)),
  (p, i, out) => out.set(0, floor ? 1 : -1, 0));
}

// ----------------------------------------------------------- the neck
const NS_N = 12, NR_N = 24;
function neckGeometry() {
  // from a thick root buried in the shoulders to the skull's own nape ring,
  // so the two meet without a step
  const x0 = -0.25, x1 = 0.004;
  const nape = new THREE.Vector3();
  return loft(NS_N, NR_N, (i, k, out) => {
    const t = i / NS_N, th = (k / NR_N) * Math.PI * 2;
    const c = Math.cos(th), s = Math.sin(th), e = 2 / 2.3;
    const k2 = sstep(0, 1, t);
    const rw = 0.135 + (HEAD_W * hw(1) - 0.135) * k2;
    const rh = (c >= 0 ? 0.125 + (HEAD_H * hh(1) - 0.125) * k2 : 0.105 + (HEAD_D * hd(1) - 0.105) * k2);
    headRing(1, th, nape);
    out.set(x0 + (x1 - x0) * t,
      rh * Math.sign(c) * Math.pow(Math.abs(c), e) - 0.012 * (1 - t),
      rw * Math.sign(s) * Math.pow(Math.abs(s), e));
    // the last stations settle exactly onto the nape ring
    out.y += (nape.y - out.y) * Math.pow(k2, 4);
    out.z += (nape.z - out.z) * Math.pow(k2, 4);
  }, (i, k, out) => out.set(0.6 + 0.18 * (i / NS_N), 0.5 + k / NR_N), // crown at v 0.5, like the head
  (p, i, out) => out.set(0, p.y, p.z).normalize());
}

// ------------------------------------------------------------ the tail
function tailGeometry() {
  const NST = 8, NRT = 12, len = 0.24; // a third of it is buried in the hips
  return loft(NST, NRT, (i, k, out) => {
    const t = i / NST, th = (k / NRT) * Math.PI * 2;
    const r = 0.038 * Math.pow(1 - t, 0.75) + 0.002;
    out.set(-t * len, Math.cos(th) * r * 0.85 - t * 0.015, Math.sin(th) * r);
  }, (i, k, out) => out.set(0.81 + 0.08 * (i / NST), 0.5 + k / NRT),
  (p, i, out) => out.set(0, p.y, p.z).normalize());
}

// -------------------------------------------------------- the flippers
// Lofted foils along +x (root to tip), +y the dorsal face, +z aft. The
// rest geometry is kept station by station so flex() can bend the span and
// twist the blade on the CPU each frame; `m` mirrors the chord for the
// other side.
const FRONT = {
  len: FRONT_LEN, NS: 22, NR: 16,
  chord: curve([[0, 0.24], [0.08, 0.29], [0.25, 0.30], [0.45, 0.28], [0.65, 0.22], [0.82, 0.14], [0.93, 0.06], [1, 0.004]]),
  le: curve([[0, -0.09], [0.3, -0.11], [0.6, -0.07], [0.85, 0.0], [1, 0.09]]),
  th: curve([[0, 0.038], [0.15, 0.030], [0.4, 0.021], [0.7, 0.012], [0.9, 0.006], [1, 0.001]]),
  camber: 0.06,
};
const REAR = {
  len: REAR_LEN, NS: 12, NR: 14,
  chord: curve([[0, 0.16], [0.15, 0.24], [0.45, 0.27], [0.7, 0.24], [0.88, 0.15], [0.96, 0.06], [1, 0.004]]),
  le: curve([[0, -0.07], [0.5, -0.10], [1, 0.02]]),
  th: curve([[0, 0.024], [0.5, 0.014], [1, 0.001]]),
  camber: 0.05,
};

function flipperRest(spec, m) {
  const { len, NS, NR } = spec;
  const geo = loft(NS, NR, (i, k, out) => {
    const s = i / NS, a = (k / NR) * Math.PI * 2;
    const cx = -Math.cos(a);                      // -1 leading edge, +1 trailing
    const taper = 0.15 + 0.85 * Math.pow((1 - cx) * 0.5, 0.6); // thin toward the trailing edge
    const y = Math.sign(Math.sin(a)) * Math.pow(Math.abs(Math.sin(a)), 0.75) * spec.th(s) * taper;
    const z = (spec.le(s) + (cx + 1) * 0.5 * spec.chord(s)) * m;
    out.set(s * len, y - spec.camber * s * s * len, z);
  }, (i, k, out) => out.set(i / NS, k / NR), (p, i, out) => out.set(0, p.y, p.z * m).normalize());
  return geo;
}

class Flipper {
  constructor(spec, m) {
    this.spec = spec;
    this.geo = flipperRest(spec, m);
    const pos = this.geo.attributes.position.array, nrm = this.geo.attributes.normal.array;
    this.rest = Float32Array.from(pos);
    this.restN = Float32Array.from(nrm);
    this.bend = 0; this.twist = 0;
    this._bend = NaN; this._twist = NaN;
  }
  // bend: radians of tip deflection (positive up); twist: radians of
  // feathering at the tip about the span
  flex(bend, twist) {
    if (Math.abs(bend - this._bend) < 1e-4 && Math.abs(twist - this._twist) < 1e-4) return;
    this._bend = bend; this._twist = twist;
    const { NS, NR, len } = this.spec;
    const pos = this.geo.attributes.position.array, nrm = this.geo.attributes.normal.array;
    const rest = this.rest, restN = this.restN;
    let px = 0, py = 0, prevPhi = 0;
    for (let i = 0; i <= NS; i++) {
      const s = i / NS;
      const phi = bend * Math.pow(s, 1.8);
      if (i > 0) {
        const ds = len / NS, mid = (phi + prevPhi) * 0.5;
        px += Math.cos(mid) * ds; py += Math.sin(mid) * ds;
      }
      prevPhi = phi;
      const cphi = Math.cos(phi), sphi = Math.sin(phi);
      const psi = twist * s, cpsi = Math.cos(psi), spsi = Math.sin(psi);
      for (let k = 0; k <= NR; k++) {
        const vi = (i * (NR + 1) + k) * 3;
        // the station's own offsets (x is the spine, dropped): twist about
        // the span, then the bent frame T = (cphi, sphi), N = (-sphi, cphi)
        const ry = rest[vi + 1], rz = rest[vi + 2];
        const ty = ry * cpsi - rz * spsi, tz = rz * cpsi + ry * spsi;
        pos[vi] = px - ty * sphi;
        pos[vi + 1] = py + ty * cphi;
        pos[vi + 2] = tz;
        const nx = restN[vi], ny0 = restN[vi + 1], nz0 = restN[vi + 2];
        const ny = ny0 * cpsi - nz0 * spsi, nz = nz0 * cpsi + ny0 * spsi;
        nrm[vi] = nx * cphi - ny * sphi;
        nrm[vi + 1] = nx * sphi + ny * cphi;
        nrm[vi + 2] = nz;
      }
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.normal.needsUpdate = true;
    this.geo.computeBoundingSphere();
  }
}

// --------------------------------------------------------------- hides
// One painter for the pale spotting: soft irregular blobs, pink-white, the
// odd one flushed pinker. `wrapV` repeats a blob at y ± H for periodic hides.
function spots(ctx, rand, W, H, n, x0, x1, y0, y1, rMin, rMax, alpha = 0.85, wrapV = false) {
  for (let i = 0; i < n; i++) {
    const x = x0 + rand() * (x1 - x0), y = y0 + rand() * (y1 - y0);
    const r = rMin + rand() * (rMax - rMin);
    const pink = rand() < 0.22;
    const col = pink ? `rgba(240,196,200,${alpha * 0.9})` : `rgba(238,228,226,${alpha})`;
    for (const dy of wrapV ? [0, -H, H] : [0]) {
      // two or three overlapping discs make a blob, not a coin
      const nb = 2 + (rand() < 0.5 ? 1 : 0);
      ctx.fillStyle = col;
      for (let b = 0; b < nb; b++) {
        const ox = (rand() - 0.5) * r * 0.9, oy = (rand() - 0.5) * r * 0.9;
        ctx.beginPath();
        ctx.ellipse(x + ox, y + dy + oy, r * (0.7 + rand() * 0.5), r * (0.6 + rand() * 0.5), rand() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}

// the black hide's ground: near-black blue-grey with a slow mottle
function darkGround(ctx, rand, W, H, wrapV = false) {
  ctx.fillStyle = '#1b1e23';
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 70; i++) {
    const x = rand() * W, y = rand() * H, r = 30 + rand() * 90;
    const k = rand();
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, k < 0.5 ? 'rgba(40,46,54,0.35)' : 'rgba(12,14,17,0.38)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    for (const dy of wrapV ? [0, -H, H] : [0]) ctx.fillRect(x - r, y + dy - r, r * 2, r * 2);
  }
}

// leather grain for the bump maps: mid grey worked over with fine pits
function grain(bctx, rand, W, H, n, amp = 22) {
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, W, H);
  for (let i = 0; i < n; i++) {
    const x = rand() * W, y = rand() * H, r = 1 + rand() * 2.2;
    const v = 128 + (rand() - 0.5) * amp * 2;
    bctx.fillStyle = `rgb(${v | 0},${v | 0},${v | 0})`;
    bctx.beginPath();
    bctx.arc(x, y, r, 0, Math.PI * 2);
    bctx.fill();
  }
}

function tex(c, srgb) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.flipY = false; // canvas y grows with v: the hides are painted in uv space
  t.anisotropy = 4;
  t.userData.shared = true; // one for the session: no sweep may take it
  return t;
}

function canvas(W, H) {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  return [c, c.getContext('2d')];
}

// the carapace: u runs nose to tail, v left rim to right rim; the seven
// keels sit at fixed v and carry their dotted lines
function shellHide() {
  const W = 1024, H = 512;
  const [c, ctx] = canvas(W, H);
  const [b, bctx] = canvas(W, H);
  const rand = mulberry32(0xd3c0);
  darkGround(ctx, rand, W, H);
  grain(bctx, rand, W, H, 9000, 16);
  // the keels: a faint lit crest and, along it, the dotted line of spots.
  // The dots thin toward the tail where the ridges crowd together
  for (const s of RIDGES) {
    const y = (0.5 + s * 0.5) * H;
    const g = ctx.createLinearGradient(0, y - 9, 0, y + 9);
    g.addColorStop(0, 'rgba(70,74,84,0)');
    g.addColorStop(0.5, 'rgba(70,74,84,0.35)');
    g.addColorStop(1, 'rgba(70,74,84,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, y - 9, W, 18);
    const bg = bctx.createLinearGradient(0, y - 7, 0, y + 7);
    bg.addColorStop(0, 'rgba(255,255,255,0)');
    bg.addColorStop(0.5, 'rgba(255,255,255,0.35)');
    bg.addColorStop(1, 'rgba(255,255,255,0)');
    bctx.fillStyle = bg;
    bctx.fillRect(0, y - 7, W, 14);
    let x = 30 + rand() * 20;
    while (x < W * 0.985) {
      const tail = x / W;
      if (rand() < 0.85) {
        const r = (2.6 + rand() * 3.2) * (1 - 0.35 * tail);
        spots(ctx, rand, W, H, 1, x, x + 1, y - 3, y + 3, r, r + 1, 0.9);
      }
      x += 9 + rand() * 12 + tail * 8;
    }
  }
  // sparse spotting over the bays, denser toward the shoulders
  spots(ctx, rand, W, H, 260, 0, W * 0.55, 6, H - 6, 1.6, 4.2, 0.6);
  spots(ctx, rand, W, H, 110, W * 0.55, W, 6, H - 6, 1.4, 3.4, 0.55);
  // a pinkish flush along the rims, where the hide thins over the edge
  for (const y of [0, H]) {
    const g = ctx.createLinearGradient(0, y - 26, 0, y + 26);
    g.addColorStop(0, 'rgba(120,90,96,0)');
    g.addColorStop(0.5, 'rgba(120,90,96,0.28)');
    g.addColorStop(1, 'rgba(120,90,96,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, y - 26, W, 52);
  }
  return { map: tex(c, true), bump: tex(b, false) };
}

// the plastron: pink-white, blotched black, five faint ridges
function bellyHide() {
  const W = 512, H = 256;
  const [c, ctx] = canvas(W, H);
  const rand = mulberry32(0xb311);
  ctx.fillStyle = '#d9cbc6';
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 40; i++) {
    const x = rand() * W, y = rand() * H, r = 20 + rand() * 60;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rand() < 0.5 ? 'rgba(236,214,212,0.5)' : 'rgba(198,182,180,0.45)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // black blotches, heavier toward the rims and the shoulders
  for (let i = 0; i < 210; i++) {
    const edge = rand();
    const y = edge < 0.5 ? rand() * H * 0.3 : H - rand() * H * 0.3;
    const yy = rand() < 0.35 ? rand() * H : y;
    const x = rand() * W;
    const r = 4 + rand() * 16;
    ctx.fillStyle = `rgba(22,24,28,${0.55 + rand() * 0.35})`;
    ctx.beginPath();
    ctx.ellipse(x, yy, r * (0.6 + rand() * 0.8), r * (0.5 + rand() * 0.7), rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const s of [-1, -0.5, 0, 0.5, 1]) {
    const y = (0.5 + s * 0.5) * H;
    ctx.strokeStyle = 'rgba(90,80,82,0.35)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }
  return { map: tex(c, true) };
}

// the head, neck, tail and the inside of the mouth, in one atlas that wraps
// in v: head u 0..0.56 (nose left), neck 0.6..0.78, tail 0.81..0.89, mouth
// 0.93..0.99. v = 0.5 is the crown, 0 and 1 the throat.
function hideAtlas() {
  const W = 1024, H = 512;
  const [c, ctx] = canvas(W, H);
  const [b, bctx] = canvas(W, H);
  const rand = mulberry32(0x7ead);
  darkGround(ctx, rand, W, H, true);
  grain(bctx, rand, W, H, 9000, 18);
  const wrap = (fn) => { for (const dy of [0, -H, H]) fn(dy); };
  // the throat and the lower jaw: pale pink-grey mottled with black, over
  // the bottom third of the ring (v near 0 and 1)
  wrap((dy) => {
    for (const [y0, y1] of [[-H * 0.2, H * 0.2], [H * 0.8, H * 1.2]]) {
      const g = ctx.createLinearGradient(0, y0 + dy, 0, y1 + dy);
      g.addColorStop(0, 'rgba(206,182,180,0)');
      g.addColorStop(0.5, 'rgba(206,182,180,0.92)');
      g.addColorStop(1, 'rgba(206,182,180,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, y0 + dy, W * 0.8, y1 - y0);
    }
  });
  for (let i = 0; i < 160; i++) {
    const x = rand() * W * 0.8;
    const y = (rand() < 0.5 ? rand() * H * 0.16 : H - rand() * H * 0.16);
    const r = 3 + rand() * 9;
    ctx.fillStyle = `rgba(24,26,30,${0.5 + rand() * 0.4})`;
    wrap((dy) => {
      ctx.beginPath();
      ctx.ellipse(x, y + dy, r * (0.6 + rand() * 0.8), r * (0.5 + rand() * 0.6), rand() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    });
  }
  // the mandible: pale pink-grey right up to the lip line, so the W is a
  // border between dark and pale as well as a ledge (the jaw piece samples
  // exactly the ring angles below the lip)
  wrap((dy) => {
    for (const sgn of [1, -1]) {
      ctx.beginPath();
      ctx.moveTo(0, (0.5 + sgn * 0.5) * H + dy);
      for (let i = 0; i <= 40; i++) {
        const t = (i / 40) * JAW_T;
        const th = sgn * (t < JAW_T ? lipAng(t) : Math.PI);
        ctx.lineTo(t * 0.56 * W, (0.5 + th / (Math.PI * 2)) * H + dy);
      }
      ctx.lineTo(JAW_T * 0.56 * W, (0.5 + sgn * 0.5) * H + dy);
      ctx.closePath();
      ctx.fillStyle = 'rgba(184,160,160,0.9)';
      ctx.fill();
    }
  });
  for (let i = 0; i < 70; i++) { // its dark blotching
    const t = rand() * JAW_T, sgn = rand() < 0.5 ? 1 : -1;
    const th = lipAng(t) + rand() * (Math.PI - lipAng(t));
    const x = t * 0.56 * W, y = (0.5 + sgn * th / (Math.PI * 2)) * H;
    const r = 2 + rand() * 6;
    ctx.fillStyle = `rgba(24,26,30,${0.4 + rand() * 0.4})`;
    wrap((dy) => {
      ctx.beginPath();
      ctx.ellipse(x, y + dy, r * (0.6 + rand() * 0.8), r * (0.5 + rand() * 0.6), rand() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    });
  }
  // the pale spotting on the dark of the head and neck, densest on the
  // sides of the head and up over the crown
  spots(ctx, rand, W, H, 420, 0, W * 0.56, H * 0.2, H * 0.8, 1.8, 4.6, 0.8, true);
  spots(ctx, rand, W, H, 160, W * 0.6, W * 0.78, H * 0.15, H * 0.85, 1.6, 4.2, 0.7, true);
  spots(ctx, rand, W, H, 30, W * 0.81, W * 0.89, 0, H, 1.4, 3, 0.6, true);
  // the pineal blaze: an irregular pink-white patch on the crown, behind
  // the line of the eyes, the mark that names each animal
  {
    const cx = W * 0.56 * 0.62, cy = H * 0.5;
    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, 34);
    g.addColorStop(0, 'rgba(246,196,200,0.96)');
    g.addColorStop(0.55, 'rgba(240,186,192,0.9)');
    g.addColorStop(0.8, 'rgba(232,180,186,0.45)');
    g.addColorStop(1, 'rgba(232,180,186,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    for (let i = 0; i <= 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      const r = 34 * (0.72 + 0.28 * Math.sin(a * 3 + 0.7) * Math.cos(a * 2));
      const x = cx + Math.cos(a) * r * 1.35, y = cy + Math.sin(a) * r * 0.85;
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    // a few white specks in it
    ctx.fillStyle = 'rgba(252,240,240,0.9)';
    for (let i = 0; i < 9; i++) {
      ctx.beginPath();
      ctx.arc(cx + (rand() - 0.5) * 52, cy + (rand() - 0.5) * 34, 1.2 + rand() * 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // the lip line: a dark seam along the jaw, drawn at the ring angle the lip
  // takes at each station (both pieces sample the same texel)
  wrap((dy) => {
    for (const sgn of [1, -1]) {
      // a horn-pale band on the upper jaw's cutting edge, then the dark lip
      for (const [w, col, off] of [[8, 'rgba(150,132,128,0.5)', -4 * sgn], [4, 'rgba(6,6,8,0.95)', 0]]) {
        ctx.strokeStyle = col;
        ctx.lineWidth = w;
        ctx.beginPath();
        for (let i = 0; i <= 40; i++) {
          const t = (i / 40) * JAW_T;
          const th = sgn * (t < JAW_T ? lipAng(t) : Math.PI);
          const x = t * 0.56 * W, y = (0.5 + th / (Math.PI * 2)) * H + dy + off;
          if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        }
        ctx.stroke();
      }
    }
  });
  // neck folds: transverse creases across the neck band
  for (let i = 0; i < 7; i++) {
    const x = W * (0.61 + 0.16 * (i / 7) + rand() * 0.012);
    ctx.strokeStyle = 'rgba(8,9,12,0.5)';
    ctx.lineWidth = 2 + rand() * 2;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.bezierCurveTo(x + 8, H * 0.3, x - 8, H * 0.7, x, H);
    ctx.stroke();
    bctx.strokeStyle = 'rgba(40,40,40,0.7)';
    bctx.lineWidth = 3;
    bctx.beginPath();
    bctx.moveTo(x, 0);
    bctx.bezierCurveTo(x + 8, H * 0.3, x - 8, H * 0.7, x, H);
    bctx.stroke();
  }
  // the inside of the mouth: dark pink-grey, and flat for the bump
  ctx.fillStyle = '#5a3a40';
  ctx.fillRect(W * 0.92, 0, W * 0.08, H);
  bctx.fillStyle = '#808080';
  bctx.fillRect(W * 0.92, 0, W * 0.08, H);
  return { map: tex(c, true), bump: tex(b, false) };
}

// the flippers: u root to tip, v round the section (0 and 1 the leading
// edge, 0.5 the trailing edge; the upper face in between on the low half).
// Black over the top with the dotted margin along the leading edge; the
// underside paler, pink-grey and blotched
function flipperHide() {
  const W = 512, H = 256;
  const [c, ctx] = canvas(W, H);
  const rand = mulberry32(0xf11e);
  darkGround(ctx, rand, W, H, true);
  // the underside (v 0.5..1): lighter, mottled
  const g = ctx.createLinearGradient(0, H * 0.5, 0, H);
  g.addColorStop(0, 'rgba(120,104,106,0)');
  g.addColorStop(0.15, 'rgba(150,132,134,0.7)');
  g.addColorStop(0.85, 'rgba(160,140,142,0.75)');
  g.addColorStop(1, 'rgba(120,104,106,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, H * 0.5, W, H * 0.5);
  for (let i = 0; i < 120; i++) {
    const x = rand() * W, y = H * 0.55 + rand() * H * 0.4, r = 3 + rand() * 9;
    ctx.fillStyle = `rgba(24,26,30,${0.45 + rand() * 0.4})`;
    ctx.beginPath();
    ctx.ellipse(x, y, r * (0.6 + rand() * 0.8), r * (0.5 + rand() * 0.6), rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  // the leading edge margin: a dotted line of pale spots the length of the
  // blade, on both faces (the edge itself is v = 0 / 1)
  let x = 10;
  while (x < W - 6) {
    const r = 2.2 + rand() * 2.6;
    spots(ctx, rand, W, H, 1, x, x + 1, -3, 3, r, r + 0.5, 0.9, true);
    x += 7 + rand() * 9;
  }
  // scattered spots over the top face, thinning toward the tip
  spots(ctx, rand, W, H, 150, 0, W * 0.6, H * 0.06, H * 0.46, 1.6, 4.0, 0.7);
  spots(ctx, rand, W, H, 60, W * 0.6, W, H * 0.06, H * 0.46, 1.4, 3.2, 0.6);
  return { map: tex(c, true) };
}

// ----------------------------------------------------------- materials
// Painted once per session and shared by every leatherback (and the viewer):
// the world's disposal sweep skips `userData.shared` textures, and a disposed
// material simply recompiles.
let _kit = null;
function kit() {
  if (_kit) return _kit;
  const shell = shellHide(), belly = bellyHide(), hide = hideAtlas(), fin = flipperHide();
  const wet = { roughness: 0.55, metalness: 0, clearcoat: 0.22, clearcoatRoughness: 0.5 };
  _kit = {
    shell: uwPatch(new THREE.MeshPhysicalMaterial({
      map: shell.map, bumpMap: shell.bump, bumpScale: 0.006, ...wet,
    }), 'leatherback-shell'),
    belly: uwPatch(new THREE.MeshPhysicalMaterial({
      map: belly.map, ...wet, roughness: 0.56, clearcoat: 0.25,
    }), 'leatherback-belly'),
    hide: uwPatch(new THREE.MeshPhysicalMaterial({
      map: hide.map, bumpMap: hide.bump, bumpScale: 0.004, ...wet, roughness: 0.54,
    }), 'leatherback-hide'),
    fin: uwPatch(new THREE.MeshPhysicalMaterial({
      map: fin.map, ...wet, roughness: 0.52, side: THREE.DoubleSide,
    }), 'leatherback-fin'),
    eye: uwPatch(new THREE.MeshPhysicalMaterial({
      color: 0x0a0908, roughness: 0.08, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.04,
    }), 'leatherback-eye'),
  };
  return _kit;
}

// ------------------------------------------------------------- assembly
// Returns the posed group and the handles the brains drive:
//   head  — a group at the base of the neck; rotation.z lifts the head
//   jaw   — the lower jaw's hinge; update() drives it from `gape`
//   fins  — { frontL, frontR, backL, backR } pivots, flexed by update()
//   update({ stroke, power, gape, lift }) — one pose from the stroke phase
//   extent — how far the body reaches over and under the origin at rest
//   mouth, nostril — points on the head (head-local) for bites and breaths
export function buildLeatherbackMesh() {
  const M = kit();
  const group = new THREE.Group();
  group.name = 'leatherback-rig';

  const shell = new THREE.Mesh(bodyGeometry(true), M.shell);
  shell.name = 'leatherback-shell';
  shell.castShadow = true;
  group.add(shell);
  const belly = new THREE.Mesh(bodyGeometry(false), M.belly);
  belly.name = 'leatherback-belly';
  group.add(belly);

  // the head hangs off the neck's root, low at the front of the shoulders;
  // lifting it (rotation.z) swings the neck with it
  const head = new THREE.Group();
  head.name = 'leatherback-head';
  head.position.set(0.82, -0.005, 0);
  group.add(head);
  const skull = new THREE.Mesh(skullGeometry(), M.hide);
  skull.castShadow = true;
  head.add(skull);
  head.add(new THREE.Mesh(mouthStrip(false), M.hide));
  const neck = new THREE.Mesh(neckGeometry(), M.hide);
  neck.castShadow = true;
  head.add(neck);

  // the jaw hinges at the mouth corner; both pieces sample the same lip
  // texel so the seam reads as the lip line
  const jaw = new THREE.Group();
  jaw.name = 'leatherback-jaw';
  const hinge = new THREE.Vector3();
  headRing(0.45, 2.0, hinge);
  jaw.position.set(hinge.x, hinge.y, 0);
  head.add(jaw);
  const mandible = new THREE.Mesh(jawGeometry(), M.hide);
  mandible.position.set(-hinge.x, -hinge.y, 0);
  jaw.add(mandible);
  const floor = new THREE.Mesh(mouthStrip(true), M.hide);
  floor.position.copy(mandible.position);
  jaw.add(floor);

  // eyes: large, dark, high on the sides of the head, set in a lid fold
  const eyeR = 0.024;
  for (const sgn of [1, -1]) {
    const at = new THREE.Vector3(), out = new THREE.Vector3();
    headRing(0.40, sgn * 1.05, at);
    out.set(0, at.y, at.z).normalize();
    const eye = new THREE.Mesh(new THREE.SphereGeometry(eyeR, 14, 10), M.eye);
    eye.position.copy(at).addScaledVector(out, -eyeR * 0.42);
    head.add(eye);
    const lid = new THREE.Mesh(new THREE.TorusGeometry(eyeR * 1.06, eyeR * 0.3, 7, 16), M.hide);
    lid.position.copy(at).addScaledVector(out, -eyeR * 0.34);
    lid.lookAt(lid.position.clone().add(out));
    lid.scale.set(1.15, 0.95, 1);
    head.add(lid);
  }

  // the tail: rooted inside the hips where the body still has depth, so it
  // emerges from under the caudal peak rather than hanging beneath it
  const tail = new THREE.Mesh(tailGeometry(), M.hide);
  tail.position.set(-0.60, -0.012, 0);
  tail.rotation.z = -0.22;
  group.add(tail);

  // the flippers: pivots at the shoulders and hips, blades flexed on the CPU
  const fins = {};
  const blades = [];
  const mkFin = (spec, key, px, py, pz, splay, m) => {
    const pivot = new THREE.Group();
    pivot.name = 'leatherback-' + key;
    pivot.position.set(px, py, pz);
    pivot.rotation.y = splay;
    const blade = new Flipper(spec, m);
    const mesh = new THREE.Mesh(blade.geo, M.fin);
    mesh.castShadow = true;
    mesh.frustumCulled = false; // the bend moves the tips well past the rest bounds
    pivot.add(mesh);
    pivot.userData.splay = splay;
    pivot.userData.blade = blade;
    fins[key] = pivot;
    blades.push({ pivot, blade, m, front: spec === FRONT });
    group.add(pivot);
    return pivot;
  };
  // the left blade (+z) points along local +x rotated to +z; the right is
  // the mirror, its chord flipped so the leading edge still leads
  mkFin(FRONT, 'frontL', 0.40, -0.04, 0.30, -Math.PI / 2 + 0.28, 1);
  mkFin(FRONT, 'frontR', 0.40, -0.04, -0.30, Math.PI / 2 - 0.28, -1);
  mkFin(REAR, 'backL', -0.50, -0.02, 0.19, -2.25, 1);
  mkFin(REAR, 'backR', -0.50, -0.02, -0.19, 2.25, -1);

  // the body's reach over and under its origin at rest (the flippers are
  // left out: a stroke carries the tips through the surface, as it should)
  const box = new THREE.Box3().setFromObject(shell);
  box.union(new THREE.Box3().setFromObject(belly));
  const extent = { up: box.max.y, down: -box.min.y };

  const mouth = new THREE.Vector3(HL * 0.97, -0.02, 0);      // head-local
  const nostril = new THREE.Vector3(HL * 0.94, HEAD_H * 0.42, 0);

  // One pose from the stroke. `stroke` is the phase in radians (continuous;
  // 2π is one beat); `power` 0..1 scales the beat from an idle scull to a
  // full flying stroke; `gape` 0..1 opens the jaw; `lift` pitches the head
  // (radians, positive up). Both fronts beat as one: the leatherback flies.
  const state = { stroke: NaN, power: NaN, gape: NaN, lift: NaN };
  function update({ stroke = 0, power = 1, gape = 0, lift = 0 } = {}) {
    if (stroke === state.stroke && power === state.power && gape === state.gape && lift === state.lift) return;
    state.stroke = stroke; state.power = power; state.gape = gape; state.lift = lift;
    // the downstroke is the power stroke: it runs faster than the recovery
    const ph = stroke + 0.38 * Math.sin(stroke);
    const A = 0.30 + 0.42 * power;
    const flap = Math.sin(ph) * A;
    // feathering leads the flap by a quarter beat; the tips lag it
    const feather = -Math.cos(ph) * (0.16 + 0.26 * power);
    const lag = -Math.sin(ph - 0.95) * A * 0.55;
    const sweep = Math.sin(ph - 0.6) * 0.10 * power;
    for (const { pivot, blade, m, front } of blades) {
      if (front) {
        pivot.rotation.z = flap * m;
        pivot.rotation.y = pivot.userData.splay + sweep * m;
        blade.flex(lag, feather);
      } else {
        // the hind flippers steer: held as rudders, a slow trailing wag
        pivot.rotation.z = (0.10 + 0.08 * Math.sin(stroke * 0.5 + 1.1)) * m;
        blade.flex(0.12 * Math.sin(stroke * 0.5 + 0.6), 0);
      }
    }
    jaw.rotation.z = -0.46 * gape;
    head.rotation.z = lift;
  }
  update({});

  return { group, head, jaw, fins, update, extent, mouth, nostril, shell, belly };
}
