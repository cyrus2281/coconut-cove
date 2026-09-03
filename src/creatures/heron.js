// The Pacific reef heron (Egretta sacra) as an asset, in the dark morph that
// owns the New Guinea coast: a hunched slate-grey heron with a heavy straight
// horn-and-yellow bill, a pale yellow eye, a short shaggy nape plume and,
// for a heron, notably SHORT thick greenish-yellow legs, so it stands low and
// crouched over its feet. The torso is a swept superelliptical loft under a
// painted skin; the neck and head are a second loft skinned along a chain of
// five neck bones and a head bone, so the neck folds into the hunched S and
// snaps straight for the strike. Ten primaries and sixteen secondaries grow
// feather by feather over a two-bone wing that morphs between spread and
// folded, twelve short square rectrices make the tail, and the legs are a
// feathered tibia over a bare tarsus with four long unwebbed toes that stand,
// high-step, tuck up and trail. heron.js owns the animation set - stalk,
// freeze, strike, rest, fly and glide; world/heron.js picks the clip that
// fits the behaviour and the /components viewer picks it from buttons.
//
// Egretta sacra: 57 to 66 cm long, 90 to 110 cm across the wings, ~400 g.
// Coasts and reef flats from the Bay of Bengal through Indonesia, New
// Guinea, northern Australia and Polynesia; the dark morph predominates in
// New Guinea and Melanesia, the white morph on coral atolls further east.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';

// --------------------------------------------------------------- helpers
const D = Math.PI / 180;
const AX_X = new THREE.Vector3(1, 0, 0);
const AX_Y = new THREE.Vector3(0, 1, 0);
const AX_Z = new THREE.Vector3(0, 0, 1);
const clamp = THREE.MathUtils.clamp;
const sstep = THREE.MathUtils.smoothstep;   // (x, min, max)
const lerp = THREE.MathUtils.lerp;

// monotone cubic through the control points: profiles that never overshoot
// between the numbers they were given, so a width curve can never go negative
function curve(pts) {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const n = xs.length, m = new Array(n);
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

// value noise on a seeded 256x256 lattice: the same grain every session
const GRID = new Float32Array(65536);
{
  const r = mulberry32(0x5ac3a11e);
  for (let i = 0; i < GRID.length; i++) GRID[i] = r();
}
function nz(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const g = (a, b) => GRID[((b & 255) << 8) + (a & 255)];
  const a = g(xi, yi), b = g(xi + 1, yi), c = g(xi, yi + 1), d = g(xi + 1, yi + 1);
  const t1 = a + (b - a) * u, t2 = c + (d - c) * u;
  return t1 + (t2 - t1) * v;
}
const fbm = (x, y) => 0.55 * nz(x, y) + 0.28 * nz(x * 2, y * 2) + 0.17 * nz(x * 4, y * 4);

// plumage palette (colour management linearises these on construction, so
// they drop straight into vertex colours). Slate throughout - the dark morph
// is one grey from crown to tail, a shade browner over the wings and a shade
// paler under - the bill horn over yellow, the bare leg a greenish yellow.
const PAL = {
  slate: new THREE.Color(0x565d66), slateDk: new THREE.Color(0x474d55),
  slateBn: new THREE.Color(0x565755), under: new THREE.Color(0x6e767d),
  shaft: new THREE.Color(0x7d848a), coal: new THREE.Color(0x373c42),
  billTop: new THREE.Color(0x3e3a33), billSide: new THREE.Color(0x7d6d47),
  billLow: new THREE.Color(0xa8944c), billTip: new THREE.Color(0x2e2c27),
  skin: new THREE.Color(0x8b9152), foot: new THREE.Color(0xb9b648),
  claw: new THREE.Color(0x3a3a34),
};

// sample a [position, colour] ramp along a feather
function bandColor(stops, s, out) {
  if (s <= stops[0][0]) return out.copy(stops[0][1]);
  const n = stops.length;
  if (s >= stops[n - 1][0]) return out.copy(stops[n - 1][1]);
  let i = 0;
  while (i < n - 2 && s > stops[i + 1][0]) i++;
  const k = (s - stops[i][0]) / (stops[i + 1][0] - stops[i][0]);
  return out.copy(stops[i][1]).lerp(stops[i + 1][1], k);
}

// ---------------------------------------------------------------- skins
// one vane: barbs running out from a pale shaft, with the odd split where
// the barbs part. Greyscale - the slate comes from vertex colour.
function featherTexture() {
  const W = 160, H = 384;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(W, H), d = img.data;
  let o = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = x / W, v = y / H, dd = Math.abs(u - 0.5) * 2;
      let val = 0.935 + 0.065 * Math.cos(Math.PI * 2 * (v * 58 + dd * 8.5));
      val *= 1 - 0.10 * Math.pow(dd, 3);
      const split = Math.pow(Math.max(0, Math.sin(Math.PI * 2 * (v * 5.7 + 0.31))), 14);
      val *= 1 - 0.14 * split * dd;
      if (dd < 0.05) val = val * 1.08 + 0.05;   // the shaft reads paler on a dark vane
      val *= 0.98 + 0.04 * nz(u * 160, v * 384);
      const g = clamp(val * 255, 0, 255);
      d[o++] = g; d[o++] = g; d[o++] = g; d[o++] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.flipY = false;
  return t;
}

// ------------------------------------------------------------- plumage
// Rows of overlapping contour feathers, painted onto both the colour canvas
// and a height canvas: each tip is an arc, a hair paler along its edge with
// the shadow it throws on the feather beneath, so the skin reads as feathers
// under a light instead of as a dyed sock. u wraps the girth (0 = spine), v
// runs front to back, and every tip points aft (+v).
function scallops(ctx, bctx, W, H, o) {
  const cols = o.cols, uMin = o.uMin ?? 0, uMax = o.uMax ?? 1;
  const fw = (uMax - uMin) / cols;
  const edge = o.edge ?? 0.16, shade = o.shade ?? 0.22, jitter = o.jitter ?? 0.6;
  // soft edges: a feather's tip is a fringe of barbs, not a drawn line
  if ('filter' in ctx) ctx.filter = 'blur(' + (o.blur ?? 0.7) + 'px)';
  if (bctx && 'filter' in bctx) bctx.filter = 'blur(' + ((o.blur ?? 0.7) + 0.5) + 'px)';
  let row = 0;
  for (let v = o.v0; v < o.v1; v += o.rowH * (0.85 + 0.3 * nz(row * 5.3, 2)), row++) {
    const off = (row % 2) * 0.5 + (nz(row * 2.1, 7) - 0.5) * 0.4;
    for (let k = -1; k <= cols; k++) {
      const u = uMin + (k + off) * fw + (nz(k * 7.1 + 3, row * 3.3 + 11) - 0.5) * fw * jitter;
      if (u < uMin - fw || u > uMax + fw) continue;
      const r = fw * W * (0.48 + 0.24 * nz(k * 1.7 + row, row * 0.9 + 5));
      const cx = u * W, cy = (v + o.rowH * 0.15) * H - 0.35 * r;
      const e = edge * (0.7 + 0.6 * nz(k * 2.3, row * 1.7 + 3));
      ctx.strokeStyle = 'rgba(190,198,206,' + e + ')';
      ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0.22 * Math.PI, 0.78 * Math.PI); ctx.stroke();
      ctx.strokeStyle = 'rgba(12,16,22,' + shade * (0.7 + 0.6 * nz(k * 1.3, row * 2.9)) + ')';
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(cx, cy + 2.4, r, 0.24 * Math.PI, 0.76 * Math.PI); ctx.stroke();
      if (bctx) {
        bctx.strokeStyle = 'rgb(190,190,190)';
        bctx.lineWidth = 2.2;
        bctx.beginPath(); bctx.arc(cx, cy, r, 0.22 * Math.PI, 0.78 * Math.PI); bctx.stroke();
        bctx.strokeStyle = 'rgb(78,78,78)';
        bctx.lineWidth = 1.8;
        bctx.beginPath(); bctx.arc(cx, cy + 2.8, r, 0.24 * Math.PI, 0.76 * Math.PI); bctx.stroke();
      }
    }
  }
  if ('filter' in ctx) ctx.filter = 'none';
  if (bctx && 'filter' in bctx) bctx.filter = 'none';
}

// the fine streaking of lanceolate feathers, running along v: thin wavering
// lines, pale and dark by turns, the way a heron's neck and breast are drawn
function streaks(ctx, bctx, W, H, o) {
  const n = o.n, uMin = o.uMin ?? 0, uMax = o.uMax ?? 1, alpha = o.alpha ?? 0.10;
  const wave = o.wave ?? 0.006, seg = o.seg ?? 16;
  if ('filter' in ctx) ctx.filter = 'blur(0.6px)';
  if (bctx && 'filter' in bctx) bctx.filter = 'blur(1px)';
  for (let k = 0; k < n; k++) {
    const u0 = uMin + ((k + 0.5 + (nz(k * 4.3, 9) - 0.5) * 0.7) / n) * (uMax - uMin);
    const pale = k % 2 === 0;
    const path = (c) => {
      c.beginPath();
      for (let i = 0; i <= seg; i++) {
        const v = o.v0 + (o.v1 - o.v0) * (i / seg);
        const u = u0 + (nz(k * 3.7 + 1, v * 40 + k) - 0.5) * wave * 2;
        if (i === 0) c.moveTo(u * W, v * H); else c.lineTo(u * W, v * H);
      }
      c.stroke();
    };
    ctx.strokeStyle = pale ? 'rgba(182,190,198,' + alpha + ')' : 'rgba(14,18,24,' + alpha * 1.4 + ')';
    ctx.lineWidth = pale ? 1.0 : 1.5;
    path(ctx);
    if (bctx && pale) { bctx.strokeStyle = 'rgb(160,160,160)'; bctx.lineWidth = 1.2; path(bctx); }
  }
  if ('filter' in ctx) ctx.filter = 'none';
  if (bctx && 'filter' in bctx) bctx.filter = 'none';
}

function skinTexture(cv, repeatU) {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = false;
  t.wrapS = repeatU ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = 8;
  return t;
}
function bumpTexture(cv) {
  const t = new THREE.CanvasTexture(cv);
  t.flipY = false;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = 4;
  return t;
}

// the torso: slate over the back and mantle in broad scalloped contour
// feathers, a shade browner where the folded wing lies, the breast and belly
// paler and softer - streaked plumes on the breast, small close feathers on
// the belly - and the rump closing in small feathers under the tail. u wraps
// the girth (0 = spine), v runs chest (0) to tail (1). Returns the colour
// map and a height map painted from the same feathers.
function bodyTexture() {
  const W = 512, H = 640;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const bcv = document.createElement('canvas');
  bcv.width = W; bcv.height = H;
  const bctx = bcv.getContext('2d');
  bctx.fillStyle = 'rgb(128,128,128)';
  bctx.fillRect(0, 0, W, H);
  const img = ctx.createImageData(W, H), d = img.data;
  const back = [82, 89, 97], flank = [84, 86, 86], breast = [104, 110, 116], belly = [112, 118, 124];
  let o = 0;
  let n = 0, nf = 0;
  for (let y = 0; y < H; y++) {
    const v = y / (H - 1);
    for (let x = 0; x < W; x++) {
      const u = x / W, a = u <= 0.5 ? u : 1 - u;   // 0 spine .. 0.5 keel
      if ((x & 1) === 0) { n = fbm(u * 256, v * 512); nf = nz(u * 512, v * 768); }
      // grain at three scales: the barbs, the feathers, and the soft blotching
      // of a plumage that is never one flat tone
      const k = (1 + (n - 0.5) * 0.08) * (1 + (nf - 0.5) * 0.05) * (1 + (nz(u * 7 + 2, v * 12) - 0.5) * 0.10);
      const wing = sstep(a, 0.10, 0.20) * (1 - sstep(a, 0.27, 0.36)) * (1 - sstep(v, 0.72, 0.95));
      const low = sstep(a, 0.30, 0.42);
      const front = 1 - sstep(v, 0.25, 0.45);
      let r = back[0], g = back[1], b = back[2];
      r += (flank[0] - r) * wing; g += (flank[1] - g) * wing; b += (flank[2] - b) * wing;
      const pr = breast[0] + (belly[0] - breast[0]) * (1 - front);
      const pg = breast[1] + (belly[1] - breast[1]) * (1 - front);
      const pb = breast[2] + (belly[2] - breast[2]) * (1 - front);
      r += (pr - r) * low; g += (pg - g) * low; b += (pb - b) * low;
      d[o++] = clamp(r * k, 0, 255);
      d[o++] = clamp(g * k, 0, 255);
      d[o++] = clamp(b * k, 0, 255);
      d[o++] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  // the mantle and back: broad feathers either side of the spine seam
  for (const [uMin, uMax] of [[-0.06, 0.20], [0.80, 1.06]]) {
    scallops(ctx, bctx, W, H, { v0: 0.04, v1: 0.72, cols: 7, rowH: 0.038, uMin, uMax, edge: 0.12, shade: 0.17 });
  }
  // the flank under the wing panel, larger and flatter
  for (const [uMin, uMax] of [[0.18, 0.36], [0.64, 0.82]]) {
    scallops(ctx, bctx, W, H, { v0: 0.06, v1: 0.78, cols: 4, rowH: 0.05, uMin, uMax, edge: 0.08, shade: 0.12 });
  }
  // the breast: soft streaked plumes
  streaks(ctx, bctx, W, H, { v0: 0.02, v1: 0.42, n: 26, uMin: 0.33, uMax: 0.67, alpha: 0.07, wave: 0.010 });
  // the belly: small close feathers
  scallops(ctx, bctx, W, H, { v0: 0.38, v1: 0.90, cols: 9, rowH: 0.03, uMin: 0.34, uMax: 0.66, edge: 0.07, shade: 0.10, blur: 1.0 });
  // the rump and vent close in small feathers all round
  scallops(ctx, bctx, W, H, { v0: 0.72, v1: 0.99, cols: 26, rowH: 0.025, edge: 0.09, shade: 0.12 });
  return { map: skinTexture(cv, true), bump: bumpTexture(bcv) };
}

// the neck and head skin. u wraps the girth (0 = nape / crown), v runs neck
// base (0) to bill base (1); NECK_T is where the skull starts along v. The
// neck is drawn in the fine streaks of its long loose feathers, the bib at
// its base in small scallops, the head in tiny close feathers under a darker
// crown, with the narrow white chin streak of the dark morph and the bare
// greenish-yellow lores between eye and bill.
const NECK_LEN = 0.150;               // neck base to skull
const HEAD_LEN = 0.065;               // skull to bill base
const NECK_TOTAL = NECK_LEN + HEAD_LEN;
const NECK_T = NECK_LEN / NECK_TOTAL;
function neckTexture() {
  const W = 320, H = 560;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const bcv = document.createElement('canvas');
  bcv.width = W; bcv.height = H;
  const bctx = bcv.getContext('2d');
  bctx.fillStyle = 'rgb(128,128,128)';
  bctx.fillRect(0, 0, W, H);
  const img = ctx.createImageData(W, H), d = img.data;
  const nape = [80, 87, 95], front = [102, 108, 114], crown = [66, 72, 79];
  const chin = [222, 224, 218], lore = [118, 130, 76];
  let o = 0;
  let n = 0, nf = 0;
  for (let y = 0; y < H; y++) {
    const v = y / (H - 1);
    const head = sstep(v, NECK_T - 0.04, NECK_T + 0.03);
    for (let x = 0; x < W; x++) {
      const u = x / W, a = u <= 0.5 ? u : 1 - u;   // 0 nape .. 0.5 throat
      if ((x & 1) === 0) { n = fbm(u * 192, v * 512); nf = nz(u * 384, v * 768); }
      const k = (1 + (n - 0.5) * 0.07) * (1 + (nf - 0.5) * 0.05) * (1 + (nz(u * 5 + 4, v * 9) - 0.5) * 0.08);
      const fr = sstep(a, 0.22, 0.44) * (1 - head * 0.6);
      let r = nape[0] + (front[0] - nape[0]) * fr;
      let g = nape[1] + (front[1] - nape[1]) * fr;
      let b = nape[2] + (front[2] - nape[2]) * fr;
      const cr = head * (1 - sstep(a, 0.10, 0.24));
      r += (crown[0] - r) * cr; g += (crown[1] - g) * cr; b += (crown[2] - b) * cr;
      const ch = sstep(v, 0.86, 0.90) * sstep(a, 0.452 + 0.01 * nf, 0.484) * (1 - sstep(v, 0.995, 1));
      r += (chin[0] - r) * ch; g += (chin[1] - g) * ch; b += (chin[2] - b) * ch;
      const lo = sstep(v, 0.905, 0.94) * sstep(a, 0.17, 0.22) * (1 - sstep(a, 0.30, 0.36));
      r += (lore[0] - r) * lo; g += (lore[1] - g) * lo; b += (lore[2] - b) * lo;
      const kk = lo > 0.5 ? 1 : k;
      d[o++] = clamp(r * kk, 0, 255);
      d[o++] = clamp(g * kk, 0, 255);
      d[o++] = clamp(b * kk, 0, 255);
      d[o++] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  // the bib where the neck grows out of the breast
  scallops(ctx, bctx, W, H, { v0: 0.0, v1: 0.16, cols: 14, rowH: 0.032, edge: 0.09, shade: 0.13 });
  // the neck: long loose feathers, streaked
  streaks(ctx, bctx, W, H, { v0: 0.10, v1: NECK_T + 0.02, n: 30, alpha: 0.075, wave: 0.009, seg: 22 });
  // the head: tiny close feathers, the crown a touch rougher
  scallops(ctx, bctx, W, H, { v0: NECK_T + 0.01, v1: 0.90, cols: 30, rowH: 0.018, edge: 0.05, shade: 0.07, jitter: 0.7, blur: 1.0 });
  return { map: skinTexture(cv, true), bump: bumpTexture(bcv) };
}

// -------------------------------------------------------------- body loft
// sweep a superelliptical rib along a plane spine curve. nT/nB are the
// squareness exponents above and below the spine, so the back can be rounder
// than the keel.
function sweptBody(o) {
  const NS = o.NS, NR = o.NR, RW = NR + 1;
  const pos = [], uvs = [], cols = [], idx = [], frames = [], P = [];
  for (let i = 0; i <= NS; i++) {
    const t = i / NS;
    P.push(new THREE.Vector3(o.px(t), o.py(t), 0));
  }
  for (let i = 0; i <= NS; i++) {
    const a = P[Math.max(0, i - 1)], b = P[Math.min(NS, i + 1)];
    // the spine runs nose-first, so the frame's forward axis looks aft
    const F = new THREE.Vector3().subVectors(b, a).multiplyScalar(-1).normalize();
    const S = new THREE.Vector3().crossVectors(F, AX_Y).normalize();
    const U = new THREE.Vector3().crossVectors(S, F).normalize();
    frames.push({ p: P[i], F, U, S });
  }
  const tc = new THREE.Color();
  for (let i = 0; i <= NS; i++) {
    const t = i / NS, fr = frames[i];
    const w = o.hw(t), hu = o.hUp(t), hl = o.hLo ? o.hLo(t) : hu;
    const nT = o.nT(t), nB = o.nB(t);
    for (let j = 0; j < RW; j++) {
      const th = (j / NR) * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
      const e = 2 / (c >= 0 ? nT : nB), h = c >= 0 ? hu : hl;
      const ly = h * Math.sign(c) * Math.pow(Math.abs(c), e);
      const lz = w * Math.sign(s) * Math.pow(Math.abs(s), e);
      pos.push(fr.p.x + fr.U.x * ly + fr.S.x * lz,
        fr.p.y + fr.U.y * ly + fr.S.y * lz,
        fr.p.z + fr.U.z * ly + fr.S.z * lz);
      if (o.uv) uvs.push(j / NR, o.vFlip ? 1 - t : t);
      if (o.color) { o.color(t, th, tc); cols.push(tc.r, tc.g, tc.b); }
    }
  }
  for (let i = 0; i < NS; i++) {
    for (let j = 0; j < NR; j++) {
      const a = i * RW + j, b = (i + 1) * RW + j, c = (i + 1) * RW + j + 1, dd = i * RW + j + 1;
      idx.push(a, b, c, a, c, dd);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (o.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  if (o.color) g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return { geom: g, frames };
}

// the torso: t0 = the breast front, t1 = the tail root. A heron's body is
// deeper than it is wide - a broad high breast the neck grows out of, a deep
// keel under the wings, the back rising to the shoulders and easing down to
// a rump that lifts toward the tail. Both ends run to (almost) a point: an
// open loft end is a hole with the sky showing through it.
const NS_BODY = 90, NR_BODY = 28;
const bodyX = curve([[0, 0.119], [0.06, 0.113], [0.15, 0.092], [0.28, 0.062], [0.42, 0.026],
  [0.56, -0.011], [0.70, -0.048], [0.84, -0.088], [1, -0.132]]);
const bodyY = curve([[0, 0.027], [0.06, 0.025], [0.15, 0.018], [0.28, 0.010], [0.42, 0.004],
  [0.56, 0.005], [0.70, 0.011], [0.84, 0.020], [1, 0.032]]);
const bodyW = curve([[0, 0.0001], [0.02, 0.016], [0.05, 0.025], [0.10, 0.032], [0.18, 0.035], [0.30, 0.038],
  [0.45, 0.038], [0.60, 0.035], [0.75, 0.029], [0.88, 0.019], [0.96, 0.008], [1, 0.0001]]);
const bodyH = curve([[0, 0.0001], [0.02, 0.025], [0.05, 0.038], [0.10, 0.044], [0.18, 0.047], [0.30, 0.049],
  [0.45, 0.049], [0.60, 0.044], [0.75, 0.036], [0.88, 0.023], [0.96, 0.010], [1, 0.0001]]);
const bodyLo = curve([[0, 0.0001], [0.02, 0.027], [0.05, 0.043], [0.10, 0.052], [0.18, 0.058], [0.30, 0.059],
  [0.45, 0.057], [0.60, 0.048], [0.75, 0.035], [0.88, 0.021], [0.96, 0.008], [1, 0.0001]]);
const bodyNT = curve([[0, 2.2], [0.3, 2.3], [1, 2.3]]);
const bodyNB = curve([[0, 2.2], [0.3, 2.4], [1, 2.3]]);

// where along the spine a given nose-tail station sits (bodyX is monotone)
function tAtX(x) {
  let lo = 0, hi = 1;
  for (let i = 0; i < 22; i++) {
    const m = (lo + hi) / 2;
    if (bodyX(m) > x) lo = m; else hi = m;
  }
  return (lo + hi) / 2;
}
// the flank's half-width at a station and height - solves the superellipse,
// so folded feathers can be laid just clear of the body instead of inside it
function flankZ(x, y) {
  if (x > bodyX(0) || x < bodyX(1)) return 0;
  const t = tAtX(x);
  const py = bodyY(t), hw = bodyW(t);
  const h = y >= py ? bodyH(t) : bodyLo(t);
  const n = y >= py ? bodyNT(t) : bodyNB(t);
  const c = Math.min(Math.abs(y - py) / Math.max(h, 1e-5), 1);
  return hw * Math.pow(Math.max(0, 1 - Math.pow(c, n)), 1 / n);
}
// the clearance a feather needs: the widest the flank gets under its length
function clearZ(x0, y0, dx, dy, len, clear) {
  let z = 0;
  for (let i = 0; i <= 6; i++) {
    const s = (i / 6) * len;
    z = Math.max(z, flankZ(x0 + dx * s, y0 + dy * s));
  }
  return z + clear;
}

// the neck and head: one loft on a STRAIGHT spine in the bind pose, rising
// forward out of the breast at NECK_DEG; every curve the living neck makes is
// bone rotation. The base sits inside the upper breast, so the neck grows out
// of the front of the chest the way a heron's does and the lowest bend of the
// hunched S is buried in the breast feathers. t0 = neck base, NECK_T = the
// back of the skull, t1 = the bill base.
const NECK_DEG = 60;
const NECK_BASE = new THREE.Vector3(0.086, -0.016, 0);
const NECK_DIR = new THREE.Vector3(Math.cos(NECK_DEG * D), Math.sin(NECK_DEG * D), 0);
const N_BONES = 5;                    // neck bones; the head bone follows
const NECK_SEG = NECK_LEN / N_BONES;
const NS_NECK = 72, NR_NECK = 22;
// a thick bib at the base thinning to a slim neck just behind the skull,
// which swells round again, deep at the eye, and closes onto the bill
const neckW = curve([[0, 0.031], [0.20, 0.030], [0.40, 0.027], [0.55, 0.023], [0.66, 0.0185],
  [0.73, 0.022], [0.79, 0.030], [0.87, 0.029], [0.94, 0.020], [1, 0.0105]]);
const neckUp = curve([[0, 0.031], [0.20, 0.030], [0.40, 0.027], [0.55, 0.023], [0.66, 0.019],
  [0.73, 0.026], [0.79, 0.033], [0.87, 0.030], [0.94, 0.019], [1, 0.010]]);
const neckLo = curve([[0, 0.034], [0.20, 0.032], [0.40, 0.029], [0.55, 0.025], [0.66, 0.020],
  [0.73, 0.021], [0.79, 0.023], [0.87, 0.021], [0.94, 0.013], [1, 0.0095]]);

// ---------------------------------------------------------------- vanes
const rawFoil = (c) => 0.2969 * Math.sqrt(c) - 0.1260 * c - 0.3516 * c * c
  + 0.2843 * c * c * c - 0.1015 * c * c * c * c;
const FO1 = rawFoil(1);
let FOMAX = 0;
for (let i = 0; i <= 200; i++) {
  const v = rawFoil(i / 200) - (i / 200) * FO1;
  if (v > FOMAX) FOMAX = v;
}
const foil = (c) => (rawFoil(c) - c * FO1) / FOMAX;

function Acc() { return { p: [], c: [], u: [], i: [], n: 0 }; }
function accToGeom(a) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(a.p, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(a.c, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(a.u, 2));
  g.setIndex(a.i);
  g.computeVertexNormals();
  return g;
}

const _v = new THREE.Vector3(), _c = new THREE.Color(), _c2 = new THREE.Color();
const NC = 5, MID = 2;           // columns across a vane; MID is the shaft
// one feather: a cambered blade with a leading and trailing vane width
// profile, drooped and bent along its length, skinned top and bottom so the
// underside can be paler. f: {len, wl, wt, droop, bend, camber, stops, pale, seg}
function emitFeather(acc, f, mat) {
  const SG = f.seg || 8;
  const start = acc.n;
  for (let skin = 0; skin < 2; skin++) {
    const sgn = skin === 0 ? 1 : -1;
    for (let i = 0; i <= SG; i++) {
      const s = i / SG;
      const wl = f.wl(s) * f.len, wt = f.wt(s) * f.len;
      const rx = f.len * s;
      const ry = f.len * (f.droop || 0) * Math.pow(s, 1.6);
      const rz = f.len * (f.bend || 0) * s * s;
      bandColor(f.stops, s, _c);
      _c2.copy(_c).lerp(PAL.under, f.pale ?? 0.5);
      for (let k = 0; k < NC; k++) {
        let across, fr;
        if (k <= MID) { fr = (MID - k) / MID; across = -wl * fr; } else { fr = (k - MID) / MID; across = wt * fr; }
        const cy = -(f.camber ?? 0.10) * Math.abs(across) * fr;
        _v.set(rx, ry + cy + sgn * 0.00035, rz + across);
        _v.applyMatrix4(mat);
        acc.p.push(_v.x, _v.y, _v.z);
        acc.u.push(k / (NC - 1), s);
        const cc = skin === 0 ? _c : _c2;
        acc.c.push(cc.r, cc.g, cc.b);
      }
    }
  }
  const per = (SG + 1) * NC;
  for (let skin = 0; skin < 2; skin++) {
    const b0 = start + skin * per;
    for (let i = 0; i < SG; i++) {
      for (let k = 0; k < NC - 1; k++) {
        const a = b0 + i * NC + k, b = b0 + (i + 1) * NC + k;
        const c = b0 + (i + 1) * NC + k + 1, d = b0 + i * NC + k + 1;
        if (skin === 0) acc.i.push(a, c, b, a, d, c); else acc.i.push(a, b, c, a, c, d);
      }
    }
  }
  acc.n += per * 2;
}

// the wing's arm and hand as a thin aerofoil spar: span along +x, chord along
// z. The barb texture is sampled off-shaft so the skin reads as feathered.
const LOFT_CH = 8, LOFT_N = 12;
function emitLoft(acc, stations, cTop, cBot) {
  const ring = LOFT_CH * 2, start = acc.n;
  const cle = curve(stations.map((s) => [s.x, s.le]));
  const cte = curve(stations.map((s) => [s.x, s.te]));
  const cth = curve(stations.map((s) => [s.x, s.th]));
  const cy = curve(stations.map((s) => [s.x, s.y || 0]));
  const x0 = stations[0].x, x1 = stations[stations.length - 1].x;
  const tc = new THREE.Color();
  for (let i = 0; i <= LOFT_N; i++) {
    const x = x0 + (x1 - x0) * (i / LOFT_N);
    const le = cle(x), te = cte(x), th = cth(x), yo = cy(x);
    for (let k = 0; k < ring; k++) {
      const kk = k <= LOFT_CH ? k : ring - k, c = kk / LOFT_CH, sg = k <= LOFT_CH ? 1 : -1;
      acc.p.push(x, yo + (sg > 0 ? 0.62 : -0.38) * th * foil(c), le + (te - le) * c);
      acc.u.push(0.86 + 0.06 * c, (x - x0) / (x1 - x0));
      tc.copy(sg > 0 ? cTop : cBot);
      if (c < 0.16) tc.lerp(sg > 0 ? cBot : cTop, (1 - c / 0.16) * 0.35);
      acc.c.push(tc.r, tc.g, tc.b);
    }
  }
  for (let i = 0; i < LOFT_N; i++) {
    for (let k = 0; k < ring; k++) {
      const k2 = (k + 1) % ring;
      const a = start + i * ring + k, b = start + (i + 1) * ring + k;
      const c = start + (i + 1) * ring + k2, d = start + i * ring + k2;
      acc.i.push(a, b, c, a, c, d);
    }
  }
  acc.n += (LOFT_N + 1) * ring;
}

// vane width profiles: leading web, trailing web. Broad webs throughout - a
// heron's wing is a wide rounded paddle, nothing of the tern's blade.
const W_PRIM_L = curve([[0, 0], [0.10, 0.030], [0.25, 0.036], [0.58, 0.036], [0.72, 0.028], [0.90, 0.014], [1, 0]]);
const W_PRIM_T = curve([[0, 0], [0.10, 0.060], [0.35, 0.082], [0.65, 0.076], [0.88, 0.040], [1, 0]]);
const W_SEC_L = curve([[0, 0], [0.12, 0.10], [0.35, 0.13], [0.75, 0.12], [0.92, 0.07], [1, 0]]);
const W_SEC_T = curve([[0, 0], [0.12, 0.14], [0.38, 0.19], [0.78, 0.17], [0.94, 0.08], [1, 0]]);
const W_COV_L = curve([[0, 0], [0.18, 0.17], [0.5, 0.22], [0.85, 0.15], [1, 0]]);
const W_COV_T = curve([[0, 0], [0.18, 0.22], [0.5, 0.27], [0.85, 0.18], [1, 0]]);
const W_TAIL_L = curve([[0, 0], [0.12, 0.085], [0.4, 0.105], [0.88, 0.100], [1, 0]]);
const W_TAIL_T = curve([[0, 0], [0.12, 0.095], [0.4, 0.115], [0.88, 0.110], [1, 0]]);
const W_CREST_L = curve([[0, 0], [0.2, 0.06], [0.6, 0.08], [1, 0]]);
const W_CREST_T = curve([[0, 0], [0.2, 0.08], [0.6, 0.10], [1, 0]]);

// band patterns: the dark morph is one slate, the flight feathers a shade
// darker than the coverts, every vane running a touch darker to its tip
const SL = PAL.slate, SD = PAL.slateDk, SB = PAL.slateBn, CO = PAL.coal;
const PRIM_ST = [[0, SD], [0.55, SD], [0.85, CO], [1, CO]];
const SEC_ST = [[0, SL], [0.70, SD], [1, SD]];
const TER_ST = [[0, SL], [0.75, SD], [1, SD]];
const COV_ST = [[0, SB], [0.80, SL], [1, SD]];
const LESS_ST = [[0, SB], [0.85, SB], [1, SL]];
const PC_ST = [[0, SD], [0.75, SD], [1, CO]];
const TAIL_ST = [[0, SL], [0.5, SD], [1, SD]];
const SCAP_ST = [[0, SB], [0.80, SL], [1, SL]];
const CREST_ST = [[0, SD], [0.7, SD], [1, CO]];

// ----------------------------------------------------------------- wings
// the shoulder joint, on the upper flank just behind the chest
const WING_ROOT = new THREE.Vector3(0.056, 0.036, 0.028);
const ARM_LEN = 0.210;
// the pose the bones hold when the wing is shut. The arm telescopes as it
// folds (one rigid bone standing in for humerus plus forearm), which lands
// the wrist mid-flank where the primary bundle starts.
const FOLD_SH = { flap: -0.05, sweep: -1.50, twist: -0.12 };
const FOLD_WR = { flap: 0.00, sweep: -0.06, twist: -0.06 };
const FOLD_WRIST_K = 0.52;

// spread: a deep chord on the arm, the whole wing a broad paddle
const ARM_ST = [{ x: -0.030, le: -0.030, te: 0.062, th: 0.030, y: -0.002 },
  { x: 0.030, le: -0.034, te: 0.052, th: 0.027, y: 0.002 },
  { x: 0.100, le: -0.033, te: 0.038, th: 0.020, y: 0.003 },
  { x: 0.160, le: -0.028, te: 0.028, th: 0.014, y: 0.002 },
  { x: 0.210, le: -0.020, te: 0.020, th: 0.009, y: 0 }];
const HAND_ST = [{ x: -0.016, le: -0.022, te: 0.022, th: 0.010, y: 0 },
  { x: 0.040, le: -0.021, te: 0.017, th: 0.008, y: 0.001 },
  { x: 0.090, le: -0.016, te: 0.012, th: 0.006, y: 0.001 },
  { x: 0.125, le: -0.010, te: 0.006, th: 0.0035, y: 0 },
  { x: 0.140, le: -0.004, te: 0.002, th: 0.0015, y: 0 }];
// shut, the spars shrink to slivers and pull in against the ribs, where the
// covert stack and the flank hide them completely
const ARM_ST_FOLD = [{ x: 0.000, le: 0.026, te: 0.036, th: 0.008, y: 0.000 },
  { x: 0.035, le: 0.026, te: 0.035, th: 0.007, y: -0.003 },
  { x: 0.070, le: 0.027, te: 0.034, th: 0.006, y: -0.006 },
  { x: 0.105, le: 0.027, te: 0.034, th: 0.006, y: -0.009 },
  { x: 0.130, le: 0.028, te: 0.033, th: 0.005, y: -0.011 }];
const HAND_ST_FOLD = [{ x: -0.006, le: 0.026, te: 0.036, th: 0.007, y: 0.000 },
  { x: 0.016, le: 0.026, te: 0.035, th: 0.006, y: -0.002 },
  { x: 0.035, le: 0.027, te: 0.034, th: 0.005, y: -0.004 },
  { x: 0.054, le: 0.027, te: 0.034, th: 0.004, y: -0.006 },
  { x: 0.068, le: 0.028, te: 0.033, th: 0.002, y: -0.008 }];

// P1 sits on the wrist pivot itself: any gap between the last secondary and
// the first primary would open and shut as the hand flexed. The hand is
// short and the sweep gentle - the seventh primary is the longest and the
// outer ones fall away again, which is what rounds a heron's wingtip.
const P_X = [0.000, 0.016, 0.032, 0.048, 0.064, 0.080, 0.096, 0.111, 0.126, 0.140];
const P_SW = [82, 78, 73, 68, 63, 58, 53, 48, 44, 40];
const P_LEN = [0.149, 0.160, 0.172, 0.186, 0.200, 0.210, 0.216, 0.214, 0.203, 0.186];

// spread: place a feather in the wing group's own frame, swept back from the
// spar and rolled a few degrees out of the wing plane
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const ONE = new THREE.Vector3(1, 1, 1), _p = new THREE.Vector3();
function spread(x, y, z, sweep, roll) {
  _e.set(roll * D, -sweep * D, 0, 'YXZ');
  _q.setFromEuler(_e);
  _p.set(x, y, z);
  return _m.compose(_p, _q, ONE);
}
// shut: place a feather in body space - aft at yaw 0, tip lifted by pitch,
// vane rolled toward vertical - then pull it back into the group's frame.
// z comes from the flank profile so the stack lies just clear of the body.
const _mb = new THREE.Matrix4();
function shut(inv, x, y, len, yaw, pitch, roll, clear) {
  const dx = -Math.cos(pitch * D) * Math.cos(yaw * D), dy = Math.sin(pitch * D);
  const z = clearZ(x, y, dx, dy, len, clear);
  _e.set(roll * D, Math.PI + yaw * D, pitch * D, 'YZX');
  _q.setFromEuler(_e);
  _p.set(x, y, z);
  _mb.compose(_p, _q, ONE);
  return _m.multiplyMatrices(inv, _mb);
}

function boneQuat(flap, sweep, twist, ms, out) {
  const a = new THREE.Quaternion().setFromAxisAngle(AX_Z, flap);
  const b = new THREE.Quaternion().setFromAxisAngle(AX_Y, sweep * ms);
  const c = new THREE.Quaternion().setFromAxisAngle(AX_X, twist * ms);
  return (out || new THREE.Quaternion()).copy(a).multiply(b).multiply(c);
}

// arm group: secondaries, tertials and three rows of coverts over the spar
function emitArm(acc, shutMode, inv) {
  emitLoft(acc, shutMode ? ARM_ST_FOLD : ARM_ST, PAL.slate, PAL.under);
  for (let j = 0; j < 16; j++) {              // secondaries, j0 nearest wrist
    const len = 0.155 + j * 0.0036;
    emitFeather(acc, { len, wl: W_SEC_L, wt: W_SEC_T, droop: -0.045, bend: 0.03,
      camber: 0.12, stops: SEC_ST, pale: 0.35, seg: 6 },
    shutMode ? shut(inv, 0.021 + 0.0035 * j, 0.029 + 0.0005 * j, len,
      -1 - 0.04 * j, -20 + 0.25 * j, -66 + 0.3 * j, 0.007 - 0.0002 * j)
      : spread(0.200 - j * 0.0125, -0.0015, 0.016, 84 + j * 0.45, -3 - 0.2 * j));
  }
  for (let j = 0; j < 3; j++) {               // tertials
    const len = 0.205 - 0.008 * j;
    emitFeather(acc, { len, wl: W_SEC_L, wt: W_SEC_T, droop: -0.05, bend: 0.04,
      camber: 0.12, stops: TER_ST, pale: 0.3, seg: 7 },
    shutMode ? shut(inv, 0.079 - 0.011 * j, 0.041 - 0.002 * j, len, -1.5, -16 - j, -50 - 3 * j, 0.009)
      : spread(0.045 - 0.017 * j, 0.001, 0.012, 92 + 4 * j, -4));
  }
  for (let j = 0; j < 14; j++) {              // greater coverts
    emitFeather(acc, { len: 0.095, wl: W_COV_L, wt: W_COV_T, droop: -0.05, bend: 0.02,
      camber: 0.14, stops: COV_ST, pale: 0.3, seg: 5 },
    shutMode ? shut(inv, 0.035 + 0.0035 * j, 0.038 + 0.0004 * j, 0.095, -1, -22, -58, 0.010)
      : spread(0.203 - j * 0.0135, 0.0065, 0.004, 82 + j * 0.35, -5));
  }
  for (let j = 0; j < 12; j++) {              // median coverts
    emitFeather(acc, { len: 0.066, wl: W_COV_L, wt: W_COV_T, droop: -0.05, bend: 0.02,
      camber: 0.14, stops: COV_ST, pale: 0.3, seg: 5 },
    shutMode ? shut(inv, 0.048 + 0.0034 * j, 0.045 + 0.0003 * j, 0.066, -1, -25, -48, 0.011)
      : spread(0.185 - j * 0.0145, 0.0105, -0.008, 79 + j * 0.4, -6));
  }
  for (let j = 0; j < 10; j++) {              // lesser coverts along the leading edge
    emitFeather(acc, { len: 0.038, wl: W_COV_L, wt: W_COV_T, droop: -0.04, bend: 0.02,
      camber: 0.14, stops: LESS_ST, pale: 0.3, seg: 4 },
    shutMode ? shut(inv, 0.058 + 0.0034 * j, 0.050, 0.038, -1, -30, -40, 0.012)
      : spread(0.170 - j * 0.016, 0.0135, -0.019, 72 + j * 0.4, -7));
  }
  return acc;
}

// hand group: primaries, their coverts and the alula
function emitHand(acc, shutMode, inv) {
  emitLoft(acc, shutMode ? HAND_ST_FOLD : HAND_ST, PAL.slateDk, PAL.under);
  for (let i = 0; i < 10; i++) {
    emitFeather(acc, { len: P_LEN[i], wl: W_PRIM_L, wt: W_PRIM_T,
      droop: 0.040 + 0.012 * i, bend: 0.03, camber: 0.085,
      stops: PRIM_ST, pale: 0.35, seg: 10 },
    shutMode ? shut(inv, 0.011 - 0.0026 * i, 0.027 - 0.0009 * i, P_LEN[i],
      -(0.6 + 0.22 * i), -7 - 0.35 * i, -76 - 0.4 * i, 0.008 + 0.0005 * i)
      : spread(P_X[i], 0.0012 + 0.0013 * i, 0.010 - 0.0040 * (i / 9), P_SW[i], -(3 + 0.9 * i)));
  }
  for (let j = 0; j < 9; j++) {               // primary coverts
    const len = 0.072 + 0.0020 * j;
    emitFeather(acc, { len, wl: W_COV_L, wt: W_COV_T, droop: 0.02, bend: 0.02,
      camber: 0.13, stops: PC_ST, pale: 0.3, seg: 5 },
    shutMode ? shut(inv, 0.012 - 0.0035 * j, 0.031 - 0.0007 * j, len, -1, -16, -64, 0.009)
      : spread(-0.004 + j * 0.0148, 0.0058 + 0.0006 * j, 0.003, 76 - 3.2 * j, -5));
  }
  for (let j = 0; j < 3; j++) {               // alula
    const len = 0.048 - 0.005 * j;
    emitFeather(acc, { len, wl: W_COV_L, wt: W_COV_T, droop: 0.02, bend: 0.03,
      camber: 0.12, stops: PC_ST, pale: 0.3, seg: 5 },
    shutMode ? shut(inv, 0.026 + 0.0035 * j, 0.031, len, -1, -18, -66, 0.007)
      : spread(0.006 + j * 0.006, 0.0055, -0.014 + j * 0.002, 55 + j * 4, -8));
  }
  return acc;
}

// twelve short rectrices off the rump, near enough one length - a heron's
// tail is a square stub the folded wingtips cross over. fan 1 = spread for
// the glide and the flare, fan 0.3 = shut to a narrow stub.
function emitTail(acc, fan) {
  for (let k = 0; k < 12; k++) {
    const side = k < 6 ? 1 : -1, j = k < 6 ? k : 11 - k;   // j0 = central pair
    const phi = (2.0 + j * 5.0) * D * side * fan;
    const len = 0.082 - 0.0015 * j;
    _e.set((-1.5 - 1.6 * j) * D * side * (0.35 + 0.65 * fan), phi - Math.PI, 0, 'YXZ');
    _q.setFromEuler(_e);
    _p.set(0.004, 0.004 - 0.0008 * j, side * 0.004 * fan);
    emitFeather(acc, { len, wl: W_TAIL_L, wt: W_TAIL_T, droop: -0.025, bend: 0.02,
      camber: 0.09, stops: TAIL_ST, pale: 0.3, seg: 7 }, _m.compose(_p, _q, ONE));
  }
  return acc;
}

// scapulars: five per side lying back over the shoulder joint, hiding the
// seam where the wing meets the mantle whether it is open or shut
function emitScapulars(acc) {
  for (const sd of [1, -1]) {
    for (let k = 0; k < 5; k++) {
      const len = 0.105 - 0.009 * k;
      _e.set(sd * (12 + 4 * k) * D, (Math.PI - (16 + 7 * k) * D) * (sd > 0 ? 1 : -1), 0, 'YXZ');
      _q.setFromEuler(_e);
      _p.set(0.070 - 0.014 * k, 0.050 - 0.004 * k, sd * (0.024 + 0.003 * k));
      emitFeather(acc, { len, wl: W_SEC_L, wt: W_SEC_T, droop: -0.05, bend: 0.03,
        camber: 0.11, stops: SCAP_ST, pale: 0.3, seg: 6 }, _m.compose(_p, _q, ONE));
    }
  }
  return acc;
}

// ------------------------------------------------------------------ legs
// hip inside the belly, a tibia feathered for its upper half and bare below,
// the tarsus under the ankle, four long toes on the end. Angles are about z:
// negative swings aft. Short for a heron: the tarsus is barely longer than
// the bill, which is why the bird stands so low and hunched.
const LEG = {
  hip: new THREE.Vector3(0.009, -0.036, 0.024),
  tibia: 0.090, tarsus: 0.082,
  stand: { hip: -0.42, ankle: 0.55 },   // the tibia angled back, the tarsus near upright
  trail: { hip: -1.55, ankle: 0.15 },   // streamed aft under the tail in flight
  tuck: { hip: 0.75, ankle: -2.85 },    // the rest pose's drawn-up leg, folded under the belly
};
// how far the feet fall below the hip for a given pair of joint angles
function footDrop(hipA, ankA) {
  return LEG.tibia * Math.cos(hipA) + LEG.tarsus * Math.cos(hipA + ankA);
}
// how far the body rides above the sand when the heron is on its feet
const STAND_Y = -LEG.hip.y + footDrop(LEG.stand.hip, LEG.stand.ankle);
// the horizontal reach of the bill tip at the bottom of a strike, ahead of
// the body's origin - what the brain stands off a fish by
const STRIKE_REACH = 0.30;

// positions + normals + index of several small geometries into one
function weld(list) {
  const pos = [], nor = [], idx = [];
  let off = 0;
  for (const g of list) {
    const p = g.attributes.position, n = g.attributes.normal, ix = g.index;
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nor.push(n.getX(i), n.getY(i), n.getZ(i));
    }
    for (let i = 0; i < ix.count; i++) idx.push(ix.getX(i) + off);
    off += p.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setIndex(idx);
  return out;
}

// one foot: three long toes fanned forward, a shorter one aft, each a pair of
// capped tapering tubes with a hooked claw on the end, lying on the ground
// (y = 0 is the sand). The foot's origin is the base of the tarsus.
function footGeometry() {
  const parts = [];
  const toe = (angDeg, len) => {
    const a = angDeg * D, ca = Math.cos(a), sa = Math.sin(a);
    const l1 = len * 0.58, l2 = len * 0.42;
    const r0 = 0.0038, r1 = 0.0030, r2 = 0.0022;
    const seg = (r_a, r_b, L, x0, y0, dip) => {
      const c = new THREE.CylinderGeometry(r_b, r_a, L, 7);
      c.rotateZ(-Math.PI / 2);               // along +x
      c.rotateZ(-dip);                       // the distal joint dips toward the sand
      c.translate(L / 2 * Math.cos(dip), y0 - L / 2 * Math.sin(dip), 0);
      c.translate(x0, 0, 0);
      c.rotateY(-a);                         // fan the toe out about the foot
      return c;
    };
    parts.push(seg(r0, r1, l1, 0.004, r0 + 0.0008, 0.0));
    parts.push(seg(r1, r2, l2, 0.004 + l1, r0 + 0.0008, 0.04));
    const claw = new THREE.ConeGeometry(0.0017, 0.0085, 6);
    claw.rotateZ(-Math.PI / 2);
    claw.rotateZ(-0.55);
    claw.translate(0.004 + l1 + l2 + 0.003, r2 * 0.5, 0);
    claw.rotateY(-a);
    parts.push(claw);
    void ca; void sa;
  };
  toe(-24, 0.052);
  toe(0, 0.062);
  toe(26, 0.050);
  toe(180, 0.030);
  // the ankle pad the toes spring from
  const pad = new THREE.SphereGeometry(0.0062, 10, 7);
  pad.scale(1.1, 0.75, 1);
  pad.translate(0.002, 0.0048, 0);
  parts.push(pad);
  return weld(parts);
}

// --------------------------------------------------------------- the kit
// Textures, geometry and materials for one heron, shared by every heron on
// the island: buildHeron() only ever adds groups and bones on top. The
// /components viewer builds its own kit per view so it can dispose it.
const T_TORSO = 0.45, T_TAIL = 0.90;   // the torso and tail bones' stations

export function heronAssets() {
  // ---- torso, skinned to the torso bone with the rump on the tail bone
  const B = sweptBody({ NS: NS_BODY, NR: NR_BODY, px: bodyX, py: bodyY,
    hw: bodyW, hUp: bodyH, hLo: bodyLo, nT: bodyNT, nB: bodyNB, uv: true });
  {
    const RW = NR_BODY + 1, si = [], sw = [];
    for (let i = 0; i <= NS_BODY; i++) {
      const k = sstep(i / NS_BODY, 0.66, 0.94);
      for (let j = 0; j < RW; j++) { si.push(0, 1, 0, 0); sw.push(1 - k, k, 0, 0); }
    }
    B.geom.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    B.geom.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  }
  const spine = {
    torso: new THREE.Vector3(bodyX(T_TORSO), bodyY(T_TORSO), 0),
    tail: new THREE.Vector3(bodyX(T_TAIL), bodyY(T_TAIL), 0),
    neck: [],
    head: NECK_BASE.clone().addScaledVector(NECK_DIR, NECK_LEN),
  };
  for (let i = 0; i < N_BONES; i++) spine.neck.push(NECK_BASE.clone().addScaledVector(NECK_DIR, NECK_SEG * i));

  // ---- neck and head: one loft, bill base first so the frames look toward
  // the bill, skinned along the neck chain by arc length
  const billBase = NECK_BASE.clone().addScaledVector(NECK_DIR, NECK_TOTAL);
  const N = sweptBody({ NS: NS_NECK, NR: NR_NECK,
    px: (t) => billBase.x - NECK_DIR.x * NECK_TOTAL * t,
    py: (t) => billBase.y - NECK_DIR.y * NECK_TOTAL * t,
    hw: (t) => neckW(1 - t), hUp: (t) => neckUp(1 - t), hLo: (t) => neckLo(1 - t),
    nT: () => 2.0, nB: () => 2.0, uv: true, vFlip: true });
  {
    const RW = NR_NECK + 1, si = [], sw = [];
    for (let i = 0; i <= NS_NECK; i++) {
      const s = (1 - i / NS_NECK) * NECK_TOTAL;   // arc length from the neck base
      let a = 7, b = 7, wa = 1, wb = 0;             // bone 7 is the head
      if (s < NECK_LEN) {
        const k = Math.min(Math.floor(s / NECK_SEG), N_BONES - 1);
        const f = s / NECK_SEG - k;
        a = 2 + k; b = 2 + k + 1; wa = 1 - f; wb = f;
      }
      for (let j = 0; j < RW; j++) { si.push(a, b, 0, 0); sw.push(wa, wb, 0, 0); }
    }
    N.geom.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    N.geom.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  }
  const nframe = (t) => N.frames[Math.round(clamp(t, 0, 1) * NS_NECK)];
  // arc length from the neck base -> loft station
  const tAtS = (s) => 1 - s / NECK_TOTAL;

  // ---- bill: heavy, straight, a dagger deep at the base with the faintest
  // droop at the tip. Dark horn along the culmen, yellow-horn on the sides,
  // yellow under, the tip darkening.
  const billLen = 0.088;
  const billFr = nframe(0);
  const billQuat = new THREE.Quaternion()
    .setFromRotationMatrix(new THREE.Matrix4().makeBasis(billFr.F, billFr.U, billFr.S));
  const bhw = curve([[0, 0.0009], [0.1, 0.0028], [0.3, 0.0055], [0.6, 0.0082], [0.85, 0.0098], [1, 0.0106]]);
  const bhu = curve([[0, 0.0011], [0.12, 0.0032], [0.3, 0.0058], [0.6, 0.0085], [0.85, 0.0100], [1, 0.0108]]);
  const bhl = curve([[0, 0.0010], [0.1, 0.0030], [0.25, 0.0050], [0.5, 0.0072], [0.8, 0.0090], [1, 0.0100]]);
  const billGeo = sweptBody({ NS: 26, NR: 18,
    px: (t) => billLen * (1 - t),
    py: (t) => -0.0025 * Math.pow(clamp((0.25 - t) / 0.25, 0, 1), 1.8),
    hw: bhw, hUp: bhu, hLo: bhl, nT: () => 2.4, nB: () => 2.2,
    color: (t, th, out) => {
      const side = Math.abs(Math.sin(th)), low = Math.max(0, -Math.cos(th));
      out.copy(PAL.billTop).lerp(PAL.billSide, sstep(side, 0.25, 0.8));
      out.lerp(PAL.billLow, sstep(low, 0.3, 0.9));
      out.lerp(PAL.billTip, 0.7 * (1 - sstep(t, 0.06, 0.22)));
      // the nostril slit, a dark groove either side near the base
      const nos = Math.exp(-Math.pow((t - 0.80) / 0.07, 2))
        * Math.exp(-Math.pow(Math.min(Math.abs(th - 1.15), Math.abs(th - (Math.PI * 2 - 1.15))) / 0.16, 2));
      out.lerp(PAL.coal, clamp(nos * 0.85, 0, 1));
    } }).geom;

  // ---- eyes: pale yellow iris, black pupil, a thin dark orbital ring, both
  // sides baked into one geometry in head-bone space
  const eyeT = tAtS(NECK_LEN + 0.021);
  const eyeFr = nframe(eyeT);
  const eyeQ = new THREE.Quaternion()
    .setFromRotationMatrix(new THREE.Matrix4().makeBasis(eyeFr.F, eyeFr.U, eyeFr.S));
  const eyeParts = { iris: [], pupil: [], ring: [] };
  for (const sd of [1, -1]) {
    const at = new THREE.Vector3().copy(eyeFr.p)
      .addScaledVector(eyeFr.U, 0.30 * neckUp(1 - eyeT))
      .addScaledVector(eyeFr.S, sd * 0.90 * neckW(1 - eyeT))
      .sub(spine.head);
    const base = new THREE.Matrix4().compose(at, eyeQ, ONE);
    const iris = new THREE.SphereGeometry(0.0062, 12, 9);
    iris.scale(1, 1, 0.85);
    eyeParts.iris.push(iris.applyMatrix4(base));
    const pup = new THREE.SphereGeometry(0.0034, 10, 7);
    pup.translate(0, 0, sd * 0.0034);
    eyeParts.pupil.push(pup.applyMatrix4(base));
    const ring = new THREE.TorusGeometry(0.0064, 0.0007, 5, 16);
    ring.translate(0, 0, sd * 0.0012);
    eyeParts.ring.push(ring.applyMatrix4(base));
  }

  // ---- the nape plume: a short shaggy tuft of lanceolate feathers off the
  // hindcrown, draped back down the nape in head-bone space so they ride
  // every turn of the head
  const crestAcc = Acc();
  {
    const CREST = [
      // [arc length past the skull base, lift, yaw deg, pitch deg, length]
      [0.004, 0.0020, 0, 4, 0.022],
      [0.010, 0.0018, 10, 0, 0.027],
      [0.010, 0.0018, -10, 0, 0.027],
      [0.017, 0.0013, 4, -8, 0.032],
      [0.017, 0.0013, -4, -8, 0.032],
      [0.024, 0.0008, 13, -14, 0.030],
      [0.024, 0.0008, -13, -14, 0.030],
      [0.031, 0.0005, 0, -20, 0.028],
    ];
    const hq = new THREE.Quaternion();
    for (const [ds, lift, yawD, pitD, len] of CREST) {
      const tt = tAtS(NECK_LEN + ds);
      const fr = nframe(tt);
      _p.copy(fr.p).addScaledVector(fr.U, neckUp(1 - tt) + lift).sub(spine.head);
      hq.setFromRotationMatrix(new THREE.Matrix4().makeBasis(fr.F, fr.U, fr.S));
      _e.set(0, Math.PI + yawD * D, pitD * D, 'YZX');
      _q.setFromEuler(_e);
      hq.multiply(_q);
      emitFeather(crestAcc, { len, wl: W_CREST_L, wt: W_CREST_T, droop: -0.12,
        bend: 0.015, camber: 0.10, stops: CREST_ST, pale: 0.15, seg: 5 },
      _m.compose(_p, hq, ONE));
    }
  }
  const crestGeo = accToGeom(crestAcc);

  // ---- wings: one geometry per group, spread as the base shape and shut as
  // a morph target, so the fold is a continuous blend with no popping
  const rootQ = new THREE.Quaternion().setFromAxisAngle(AX_Y, -90 * D);
  const mRoot = new THREE.Matrix4().compose(WING_ROOT, rootQ, ONE);
  const mSh = mRoot.clone().multiply(new THREE.Matrix4()
    .makeRotationFromQuaternion(boneQuat(FOLD_SH.flap, FOLD_SH.sweep, FOLD_SH.twist, 1)));
  const mWr = mSh.clone()
    .multiply(new THREE.Matrix4().makeTranslation(ARM_LEN * FOLD_WRIST_K, 0, 0))
    .multiply(new THREE.Matrix4()
      .makeRotationFromQuaternion(boneQuat(FOLD_WR.flap, FOLD_WR.sweep, FOLD_WR.twist, 1)));
  const invSh = mSh.clone().invert(), invWr = mWr.clone().invert();

  const morphed = (openAcc, shutAcc) => {
    const g = accToGeom(openAcc), s = accToGeom(shutAcc);
    g.morphAttributes.position = [s.attributes.position];
    g.morphAttributes.normal = [s.attributes.normal];
    return g;
  };
  const armGeo = morphed(emitArm(Acc(), false, null), emitArm(Acc(), true, invSh));
  const handGeo = morphed(emitHand(Acc(), false, null), emitHand(Acc(), true, invWr));
  const tailGeo = morphed(emitTail(Acc(), 1), emitTail(Acc(), 0.3));
  const scapGeo = accToGeom(emitScapulars(Acc()));

  // ---- materials
  const featherMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: featherTexture(),
    side: THREE.DoubleSide, roughness: 0.80, metalness: 0 });
  const bodySkin = bodyTexture(), neckSkin = neckTexture();
  const bodyMat = new THREE.MeshStandardMaterial({ map: bodySkin.map, bumpMap: bodySkin.bump,
    bumpScale: 0.0007, roughness: 0.82, metalness: 0 });
  const neckMat = new THREE.MeshStandardMaterial({ map: neckSkin.map, bumpMap: neckSkin.bump,
    bumpScale: 0.0005, roughness: 0.82, metalness: 0 });
  const billMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.02 });
  const irisMat = new THREE.MeshPhysicalMaterial({ color: 0xe8d052, roughness: 0.22,
    clearcoat: 1, clearcoatRoughness: 0.05 });
  const pupilMat = new THREE.MeshPhysicalMaterial({ color: 0x0b0b0e, roughness: 0.05, clearcoat: 1 });
  const ringMat = new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: 0.45 });
  const thighMat = new THREE.MeshStandardMaterial({ color: 0x626a72, roughness: 0.95 });
  const legMat = new THREE.MeshStandardMaterial({ color: 0x8b9152, roughness: 0.62 });
  const footMat = new THREE.MeshStandardMaterial({ color: 0xb9b648, roughness: 0.58 });

  // the feathered upper tibia, the bare lower tibia, the tarsus, the ankle knob
  const thighGeo = new THREE.CylinderGeometry(0.0135, 0.0085, 0.034, 8);
  thighGeo.translate(0, -0.017, 0);
  const shinGeo = new THREE.CylinderGeometry(0.0070, 0.0058, LEG.tibia - 0.032, 7);
  shinGeo.translate(0, -0.032 - (LEG.tibia - 0.032) / 2, 0);
  const ankleGeo = new THREE.SphereGeometry(0.0068, 9, 7);
  ankleGeo.scale(1.1, 1, 0.9);
  const tarsusGeo = new THREE.CylinderGeometry(0.0050, 0.0057, LEG.tarsus, 7);
  tarsusGeo.translate(0, -LEG.tarsus / 2, 0);

  return {
    bodyGeo: B.geom, neckGeo: N.geom, billGeo, armGeo, handGeo, tailGeo, scapGeo, crestGeo,
    irisGeo: weld(eyeParts.iris), pupilGeo: weld(eyeParts.pupil), ringGeo: weld(eyeParts.ring),
    thighGeo, shinGeo, ankleGeo, tarsusGeo, footGeo: footGeometry(),
    mats: { body: bodyMat, neck: neckMat, feather: featherMat, bill: billMat, iris: irisMat,
      pupil: pupilMat, ring: ringMat, thigh: thighMat, leg: legMat, foot: footMat },
    spine,
    bill: { pos: billBase.clone().sub(spine.head), quat: billQuat },
    tailRoot: B.frames[NS_BODY].p.clone().sub(spine.tail),
  };
}

// ------------------------------------------------------------------- rig
const _b1 = new THREE.Quaternion(), _b2 = new THREE.Quaternion(), _b3 = new THREE.Quaternion();
function setBone(gr, flap, sweep, twist, ms) {
  _b1.setFromAxisAngle(AX_Z, flap);
  _b2.setFromAxisAngle(AX_Y, sweep * ms);
  _b3.setFromAxisAngle(AX_X, twist * ms);
  gr.quaternion.copy(_b1).multiply(_b2).multiply(_b3);
}

// the neck's key shapes, as degrees of bend at each of the five neck bones
// (positive folds the chain back toward vertical) and a pitch for the head.
// SUNK is the tight S a heron carries whenever it is not striking: out of the
// breast front and up, folding back over itself so the folded neck hangs as a
// thick bib under a head sat back on the shoulders, bill level. FWD is the
// neck reaching straight ahead; UP the periscope of a bird that has seen you;
// DOWN the strike, driving down at the water.
const NK_SUNK = [-35, 45, 45, -5, -55], NK_SUNK_H = -8;
const NK_FWD = [-10, -5, -10, -15, -12], NK_FWD_H = 0;
const NK_UP = [0, 20, 5, -15, -25], NK_UP_H = -8;
const NK_DOWN = [-45, -20, -15, -10, -5], NK_DOWN_H = -38;

const ANIMS = [
  { id: 'stalk', label: 'stalk' },
  { id: 'freeze', label: 'freeze' },
  { id: 'strike', label: 'strike' },
  { id: 'rest', label: 'rest · one leg' },
  { id: 'fly', label: 'fly' },
  { id: 'glide', label: 'glide' },
];
const ANIM_IDS = new Set(ANIMS.map((a) => a.id));
const STRIKE_S = 0.85;   // seconds, windup to recoil
// a standing heron carries its body well off level, shoulders up and tail
// down toward the sand; the head stays level over it, which is the neck's job
const BODY_TILT = 0.35;

// One heron on the shared kit: groups, bones and the animation state. The
// model noses along +x, so a rotation puts it nose-first down +z, which is
// the heading convention the world's brains use.
export function buildHeron(kit = heronAssets(), rand = Math.random) {
  const g = new THREE.Group();
  // yaw, then pitch, then roll: a heading can be set without the bank and
  // the climb angle fighting each other
  g.rotation.order = 'YXZ';
  const forward = new THREE.Group();
  forward.rotation.y = -Math.PI / 2;
  g.add(forward);
  const carriage = new THREE.Group();   // everything the legs do not carry
  forward.add(carriage);

  // ---- bones: torso and tail for the body, five neck bones and a head for
  // the neck loft. Bind pose is all-identity, so attachments are offsets.
  const torso = new THREE.Bone(), tailB = new THREE.Bone();
  torso.position.copy(kit.spine.torso);
  tailB.position.copy(kit.spine.tail).sub(kit.spine.torso);
  torso.add(tailB);
  const necks = [];
  let parent = torso, prevP = kit.spine.torso;
  for (let i = 0; i < N_BONES; i++) {
    const b = new THREE.Bone();
    b.position.copy(kit.spine.neck[i]).sub(prevP);
    parent.add(b);
    necks.push(b);
    parent = b;
    prevP = kit.spine.neck[i];
  }
  const head = new THREE.Bone();
  head.position.copy(kit.spine.head).sub(prevP);
  head.rotation.order = 'ZYX';
  parent.add(head);
  carriage.add(torso);
  // the bones live under the carriage, not under either mesh, so both lofts
  // can share one skeleton: their world matrices must be real before the
  // inverses are taken
  g.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton([torso, tailB, ...necks, head]);

  const body = new THREE.SkinnedMesh(kit.bodyGeo, kit.mats.body);
  body.castShadow = true;
  carriage.add(body);
  body.bind(skeleton);
  const neck = new THREE.SkinnedMesh(kit.neckGeo, kit.mats.neck);
  neck.castShadow = true;
  carriage.add(neck);
  neck.bind(skeleton);

  const bill = new THREE.Mesh(kit.billGeo, kit.mats.bill);
  bill.position.copy(kit.bill.pos);
  bill.quaternion.copy(kit.bill.quat);
  bill.castShadow = true;
  head.add(bill);
  head.add(new THREE.Mesh(kit.irisGeo, kit.mats.iris));
  head.add(new THREE.Mesh(kit.pupilGeo, kit.mats.pupil));
  head.add(new THREE.Mesh(kit.ringGeo, kit.mats.ring));
  head.add(new THREE.Mesh(kit.crestGeo, kit.mats.feather));

  const scap = new THREE.Mesh(kit.scapGeo, kit.mats.feather);
  scap.castShadow = true;
  carriage.add(scap);

  const tailGrp = new THREE.Group();
  tailGrp.position.copy(kit.tailRoot);
  tailB.add(tailGrp);
  const tailMesh = new THREE.Mesh(kit.tailGeo, kit.mats.feather);
  tailMesh.castShadow = true;
  tailGrp.add(tailMesh);

  // ---- wings. One geometry serves both sides: the far side is the same
  // buffer mirrored, which is exactly what the root frame expects.
  const wings = [];
  for (const sd of [1, -1]) {
    const root = new THREE.Group();
    root.position.set(WING_ROOT.x, WING_ROOT.y, sd * WING_ROOT.z);
    root.quaternion.setFromAxisAngle(AX_Y, (sd < 0 ? 90 : -90) * D);
    carriage.add(root);
    const shoulder = new THREE.Group();
    root.add(shoulder);
    const wrist = new THREE.Group();
    wrist.position.x = ARM_LEN;
    shoulder.add(wrist);
    const armMesh = new THREE.Mesh(kit.armGeo, kit.mats.feather);
    const handMesh = new THREE.Mesh(kit.handGeo, kit.mats.feather);
    if (sd < 0) { armMesh.scale.z = -1; handMesh.scale.z = -1; }
    armMesh.castShadow = handMesh.castShadow = true;
    shoulder.add(armMesh);
    wrist.add(handMesh);
    wings.push({ ms: sd, shoulder, wrist, armMesh, handMesh });
  }

  // ---- legs, hung off the unpitched frame so a lean into the strike cannot
  // lift the feet off the sand
  const legs = [];
  for (const sd of [1, -1]) {
    const hip = new THREE.Group();
    hip.position.set(LEG.hip.x, LEG.hip.y, sd * LEG.hip.z);
    forward.add(hip);
    hip.add(new THREE.Mesh(kit.thighGeo, kit.mats.thigh));
    const shin = new THREE.Mesh(kit.shinGeo, kit.mats.leg);
    shin.castShadow = true;
    hip.add(shin);
    const ankle = new THREE.Group();
    ankle.position.y = -LEG.tibia;
    hip.add(ankle);
    ankle.add(new THREE.Mesh(kit.ankleGeo, kit.mats.leg));
    const tarsus = new THREE.Mesh(kit.tarsusGeo, kit.mats.leg);
    tarsus.castShadow = true;
    ankle.add(tarsus);
    const toe = new THREE.Group();
    toe.position.y = -LEG.tarsus;
    ankle.add(toe);
    toe.add(new THREE.Mesh(kit.footGeo, kit.mats.foot));
    legs.push({ sd, hip, ankle, toe, phase: sd > 0 ? 0 : 0.5 });
  }

  // ------------------------------------------------------------ animation
  const st = {
    clip: 'stalk', amb: rand() * 40, beat: rand(), beatAmp: 0,
    fold: 1, gear: 1, fan: 0.12, stride: rand(), strideAmt: 0,
    ext: 0.10, aim: -0.25, lean: 0.06, crouch: 0.05, oneLeg: 0,
    look: 0, lookTo: 0, lookT: 2 + rand() * 3,
    strikeK: -1, strikeRest: 0,
  };
  const HOLD_DROP = footDrop(LEG.stand.hip, LEG.stand.ankle);

  // standing about: the odd slow glance around
  function idle(dt, rate = 1.6) {
    st.lookT -= dt;
    if (st.lookT <= 0) { st.lookTo = (rand() - 0.5) * 1.5; st.lookT = 3 + rand() * 5; }
    st.look += (st.lookTo - st.look) * Math.min(dt * rate, 1);
  }

  // a pace is one stride length of ground, so the feet keep up with the wade
  const STRIDE_LEN = 0.15;
  function walking(dt, speed) {
    st.stride += dt * (Math.max(speed, 0.02) / STRIDE_LEN);
  }

  // the bend at every neck bone for the current extension and aim
  const rots = new Array(N_BONES).fill(0);
  function neckShape() {
    const a = st.aim, e = st.ext;
    let hp;
    for (let i = 0; i < N_BONES; i++) {
      const out = a >= 0 ? lerp(NK_FWD[i], NK_UP[i], a) : lerp(NK_FWD[i], NK_DOWN[i], -a);
      rots[i] = lerp(NK_SUNK[i], out, e);
    }
    hp = lerp(NK_SUNK_H, a >= 0 ? lerp(NK_FWD_H, NK_UP_H, a) : lerp(NK_FWD_H, NK_DOWN_H, -a), e);
    return hp;
  }

  function pose() {
    const fold = st.fold, amp = st.beatAmp, a = st.beat * Math.PI * 2;
    // wings held out on a glide, with a slow ambient breathe
    const d = Math.sin(st.amb * 0.6) * 0.03;
    let sF = 0.12 + d, sS = -0.04, sT = -0.06;
    let wF = -0.05 - d * 0.5, wS = -0.10, wT = 0.03;
    let bob = 0.004 * Math.sin(st.amb * 0.6), pitch = 0.0, tailP = -0.02;
    if (amp > 0.002) {                       // ...blended toward the deep wingbeat
      const up = Math.max(0, Math.cos(a - 0.25));
      sF = lerp(sF, 0.12 + 0.72 * Math.sin(a), amp);
      sS = lerp(sS, -0.05 + 0.08 * Math.sin(a + 1.35), amp);
      sT = lerp(sT, -0.03 + 0.22 * Math.cos(a - 0.40), amp);
      wF = lerp(wF, -0.04 + 0.30 * up, amp);
      wS = lerp(wS, -0.08 - 0.35 * up, amp);
      wT = lerp(wT, 0.05 + 0.30 * Math.cos(a - 0.75), amp);
      bob = lerp(bob, 0.014 * Math.sin(a + 0.55), amp);
      pitch = lerp(pitch, 0.04 * Math.sin(a - 0.35), amp);
      tailP = lerp(tailP, -0.05 + 0.05 * Math.sin(a - 0.5), amp);
    }
    // ...and then toward the shut wing, the body carried near level
    sF = lerp(sF, FOLD_SH.flap, fold);
    sS = lerp(sS, FOLD_SH.sweep, fold);
    sT = lerp(sT, FOLD_SH.twist, fold);
    wF = lerp(wF, FOLD_WR.flap, fold);
    wS = lerp(wS, FOLD_WR.sweep, fold);
    wT = lerp(wT, FOLD_WR.twist, fold);
    pitch = lerp(pitch, BODY_TILT, fold);
    tailP = lerp(tailP, 0.40, fold);
    bob = lerp(bob, 0, fold);

    for (const w of wings) {
      setBone(w.shoulder, sF, sS, sT, w.ms);
      setBone(w.wrist, wF, wS, wT, w.ms);
      w.wrist.position.x = ARM_LEN * (1 - (1 - FOLD_WRIST_K) * fold);
      w.armMesh.morphTargetInfluences[0] = fold;
      w.handMesh.morphTargetInfluences[0] = fold;
    }
    tailMesh.morphTargetInfluences[0] = 1 - st.fan;
    tailB.rotation.z = tailP * 0.35;
    tailGrp.rotation.z = tailP * 0.65;

    // the legs: a crouch flexes both joints and lowers the body onto them,
    // the wade swings and lifts each foot in turn, the rest tucks one up,
    // and flight streams both aft
    const cK = st.crouch;
    const hip0 = LEG.stand.hip - 0.55 * cK, ank0 = LEG.stand.ankle + 1.10 * cK;
    const drop = HOLD_DROP - footDrop(hip0, ank0);
    const gear = st.gear;
    for (const L of legs) {
      const ph = (st.stride + L.phase) * Math.PI * 2;
      const swing = Math.sin(ph) * st.strideAmt;
      const lift = Math.pow(Math.max(0, Math.sin(ph - 0.35)), 1.4) * st.strideAmt;
      let hipA = hip0 + 0.50 * swing;
      let ankA = ank0 + 1.15 * lift;
      let toeA = -(hipA + ankA) * (1 - 0.85 * lift) - 0.55 * lift;
      if (L.sd < 0) {   // the left leg is the one that comes up at rest
        hipA = lerp(hipA, LEG.tuck.hip, st.oneLeg);
        ankA = lerp(ankA, LEG.tuck.ankle, st.oneLeg);
        toeA = lerp(toeA, -1.2, st.oneLeg);
      }
      L.hip.rotation.z = lerp(LEG.trail.hip, hipA, gear);
      L.ankle.rotation.z = lerp(LEG.trail.ankle, ankA, gear);
      L.toe.rotation.z = lerp(0.05, toeA, gear);
      L.hip.rotation.x = 0.06 * L.sd * gear;
      L.hip.position.y = LEG.hip.y - drop * gear;
    }

    // the body rides the legs: down into a crouch, a hair of sway in the wade,
    // and the lean into a strike pitches it over the feet
    const sw = Math.sin(st.stride * Math.PI * 2) * st.strideAmt;
    carriage.position.y = bob - drop * gear - 0.002 * st.strideAmt * Math.abs(Math.cos(st.stride * Math.PI * 2));
    carriage.rotation.z = pitch - st.lean;
    carriage.rotation.x = 0.035 * sw;

    // the neck: the S, the reach, the aim, and the head kept level over it
    const hp = neckShape();
    let sum = 0;
    for (let i = 0; i < N_BONES; i++) {
      necks[i].rotation.z = rots[i] * D;
      sum += rots[i];
    }
    // the head bone's bind axis runs up the neck; level it, then pitch it
    head.rotation.z = (-(NECK_DEG + sum) + hp) * D + st.lean - BODY_TILT * fold;
    // a glance turns the upper neck as well as the head
    necks[N_BONES - 1].rotation.y = 0.35 * st.look;
    head.rotation.y = 0.65 * st.look;
  }

  // the strike, phased 0..1: a coil, the lunge, a beat with the bill in the
  // water, the recoil with the head up. Targets are set here; the eased
  // parameters chase them, fast in the lunge and slower either side of it.
  function strikeTargets(k, T) {
    if (k < 0.28) { T.ext = 0.12; T.aim = -0.35; T.lean = -0.06; T.crouch = 0.25; T.rate = 6; }
    else if (k < 0.46) { T.ext = 1.0; T.aim = -1.0; T.lean = 0.58; T.crouch = 0.8; T.rate = 30; }
    else if (k < 0.62) { T.ext = 1.0; T.aim = -1.0; T.lean = 0.58; T.crouch = 0.8; T.rate = 10; }
    else { T.ext = 0.30; T.aim = 0.35; T.lean = -0.02; T.crouch = 0.05; T.rate = 7; }
  }
  const T = { ext: 0, aim: 0, lean: 0, crouch: 0, rate: 4 };

  // dt seconds. opts.gear forces the legs down (a landing reach), opts.speed
  // sets the wading pace, opts.rate scales the wingbeat.
  function update(dt, opts = {}) {
    st.amb += dt;
    let foldT = 1, gearT = 1, fanT = 0.12, beatT = 0, strideT = 0, oneLegT = 0;
    T.rate = 4;
    let hz = 2.3 * (opts.rate ?? 1);
    switch (st.clip) {
      case 'freeze':
        T.ext = 0.14; T.aim = 0.30; T.lean = 0; T.crouch = 0;
        idle(dt);
        break;
      case 'strike':
        T.ext = 0.25; T.aim = -0.3; T.lean = 0.02; T.crouch = 0.1;
        // held on the button, the strike replays itself every couple of seconds
        if (st.strikeK < 0) {
          st.strikeRest += dt;
          if (st.strikeRest > 1.8) { st.strikeRest = 0; st.strikeK = 0; }
        }
        break;
      case 'rest':
        T.ext = 0.0; T.aim = 0.1; T.lean = -0.02; T.crouch = 0.1; oneLegT = 1; fanT = 0.08;
        idle(dt, 0.9);
        break;
      case 'fly':
        foldT = 0; gearT = 0; fanT = 0.55; beatT = 1;
        T.ext = 0.04; T.aim = 0.05; T.lean = 0; T.crouch = 0;
        break;
      case 'glide':
        foldT = 0; gearT = 0; fanT = 0.70;
        T.ext = 0.04; T.aim = 0.05; T.lean = 0; T.crouch = 0;
        break;
      default:  // stalk: the slow high-stepping wade, neck folded, eyes on the water
        strideT = 1; fanT = 0.12;
        T.ext = 0.10; T.aim = -0.25; T.lean = 0.06; T.crouch = 0.05;
        walking(dt, opts.speed ?? 0.18);
    }
    if (st.strikeK >= 0) {
      st.strikeK += dt / STRIKE_S;
      if (st.strikeK >= 1) st.strikeK = -1; else strikeTargets(st.strikeK, T);
    }
    if (st.clip !== 'freeze' && st.clip !== 'rest') st.look += (0 - st.look) * Math.min(dt * 2.2, 1);
    if (opts.gear != null) gearT = Math.max(gearT, opts.gear);
    st.beat += dt * hz;
    const kR = Math.min(dt * T.rate, 1);
    st.ext += (T.ext - st.ext) * kR;
    st.aim += (T.aim - st.aim) * kR;
    st.lean += (T.lean - st.lean) * kR;
    st.crouch += (T.crouch - st.crouch) * kR;
    st.fold += (foldT - st.fold) * Math.min(dt * 3.0, 1);
    st.gear += (gearT - st.gear) * Math.min(dt * 3.5, 1);
    st.fan += (fanT - st.fan) * Math.min(dt * 2.5, 1);
    st.beatAmp += (beatT - st.beatAmp) * Math.min(dt * 3, 1);
    st.strideAmt += (strideT - st.strideAmt) * Math.min(dt * 5, 1);
    st.oneLeg += (oneLegT - st.oneLeg) * Math.min(dt * 2.5, 1);
    pose();
  }

  update(0);
  return {
    group: g,
    standY: STAND_Y,
    reach: STRIKE_REACH,
    anims: ANIMS,
    anim() { return st.clip; },
    play(name) {
      if (!ANIM_IDS.has(name) || name === st.clip) return;
      st.clip = name;
      if (name === 'strike') { st.strikeK = 0; st.strikeRest = 0; }
    },
    // fire one strike from whatever the bird is doing (the brain's way in)
    strike() { if (st.strikeK < 0) st.strikeK = 0; },
    // 0..1 while a strike runs (the bill is in the water around 0.46), -1 otherwise
    strikePhase() { return st.strikeK; },
    update,
  };
}
