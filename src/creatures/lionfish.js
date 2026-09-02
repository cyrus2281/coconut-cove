// The red lionfish (Pterois volitans) as an asset. Infamous as a Caribbean
// invader, but this is its home water: it is native from here across the
// whole tropical western Pacific, and hangs head-down under table corals on
// exactly these reefs. It is mostly ornament, which is why it cannot be one
// of the fishcraft spindles (species.js): those carry a fin as one extruded
// plate painted from a plain strip, and the lionfish is a fan of THIRTEEN
// long venomous dorsal spines with tattered membrane, two enormous pectoral
// fans whose fourteen banded rays stand free of the webbing for their outer
// half, fleshy tentacles over the eyes, and maroon-and-cream zebra banding
// over body and fins alike. So it has a rig of its own, shark.js style: a
// superelliptic hull lofted along a CPU-flexed spine (barely — a lionfish
// sculls with its pectorals and only waves its tail), and every fin built as
// a fan of tubular rays with a membrane that is rewritten each frame from
// the current ray angles, so the fans can fold against the flank and spread
// into the threat display. Nose +x, origin at mid-length, like every fish
// here. The skin and materials are painted once and shared; geometry is per
// animal because each carries its own pose. world/lionfish.js is the brain;
// the /components page shows one alone.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { uwPatch } from '../world/underwater.js';

export const LIONFISH_LEN = 0.30;          // snout to tail root, metres
const L = LIONFISH_LEN;
const NS = 60, NR = 28, RW = NR + 1;       // spine slices, girth ring

const AX_X = new THREE.Vector3(1, 0, 0), AX_Y = new THREE.Vector3(0, 1, 0),
  AX_Z = new THREE.Vector3(0, 0, 1);

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
function smoothstep(a, b, x) { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }

// monotone cubic hermite through [[x,y],...] (the shark's profile curve)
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
  const rnd = mulberry32(51023);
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
// fractions of the length. A deep, compressed body, deepest over the
// pectoral root, with the steep forehead and upturned mouth of a scorpionfish.
const halfH = curve([[0, 0.012], [0.02, 0.056], [0.06, 0.094], [0.11, 0.118], [0.17, 0.138],
  [0.24, 0.152], [0.32, 0.158], [0.40, 0.152], [0.48, 0.140], [0.56, 0.122], [0.64, 0.103],
  [0.72, 0.085], [0.80, 0.068], [0.88, 0.055], [0.95, 0.050], [1, 0.048]]);
const halfW = curve([[0, 0.007], [0.02, 0.032], [0.06, 0.050], [0.11, 0.062], [0.17, 0.070],
  [0.25, 0.074], [0.33, 0.072], [0.42, 0.064], [0.52, 0.054], [0.62, 0.044], [0.72, 0.034],
  [0.82, 0.025], [0.92, 0.017], [1, 0.012]]);
const ycC = curve([[0, 0.030], [0.06, 0.022], [0.14, 0.012], [0.3, 0.004], [0.5, 0], [0.7, 0.004],
  [0.85, 0.012], [1, 0.018]]);
// the tail waves, the head does not
const ampC = curve([[0, 0.003], [0.35, 0.002], [0.6, 0.008], [0.8, 0.02], [1, 0.04]]);
// superellipse exponents: a ridged skull and keeled back over a rounder belly
const nTopC = curve([[0, 2.4], [0.15, 2.7], [0.4, 2.4], [1, 2.2]]);
const nBotC = curve([[0, 2.2], [0.3, 2.5], [1, 2.2]]);

// --------------------------------------------------------------------- skins
// The hide: maroon zebra bands over cream, the pale interbands the thinner,
// thin cream pinstripes down the middle of every other dark band, bands
// radiating from the eye over the head, a paler belly. u wraps the girth
// (0 = dorsal ridge, 0.5 = belly), v runs nose to tail; the left flank is
// drawn and mirrored across u = 0.5.
const SKIN_W = 512, SKIN_H = 512;
const cDark0 = [0x4c, 0x18, 0x13], cDark1 = [0x80, 0x34, 0x28];
const cPale0 = [0xe8, 0xd8, 0xc2], cPale1 = [0xf6, 0xee, 0xe2], cRust = [0xc2, 0x7a, 0x5a];
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// the band field: how dark the skin is at (girth a, station v), 0 pale, 1 dark
function bandK(a, v) {
  let p, dark;
  if (v < 0.215) {
    // the head: bands fan out from the eye like the spokes of a wheel
    const ev = 0.13, ea = 0.28;
    const ang = Math.atan2((a - ea) * 1.35, v - ev);
    p = (ang / (Math.PI * 2)) * 9 + (fbm(a * 60, v * 90) - 0.5) * 0.5;
    const fr = p - Math.floor(p);
    dark = smoothstep(0, 0.04, fr) * (1 - smoothstep(0.52, 0.56, fr));
    // socket ring
    const rr = Math.hypot((a - ea) * 1.5, v - ev);
    dark = Math.max(dark, smoothstep(0.045, 0.055, rr) * (1 - smoothstep(0.068, 0.08, rr)));
    return dark;
  }
  // the body: thirteen dark bands nape to peduncle, slanting a little
  // forward toward the belly and wobbling with the skin
  p = ((v - 0.215) / 0.735) * 13 + (a - 0.25) * 0.55 + (fbm(a * 40, v * 60) - 0.5) * 0.7;
  const bi = Math.floor(p), fr = p - bi;
  const edge = 0.03;
  dark = smoothstep(0, edge, fr) * (1 - smoothstep(0.62 - edge, 0.62, fr));
  // the pinstripe: a thin cream line down the middle of every other band
  if ((bi & 1) === 0) {
    const pin = smoothstep(0.24, 0.27, fr) * (1 - smoothstep(0.31, 0.34, fr));
    dark *= 1 - pin * 0.75;
  }
  // the peduncle pales
  dark *= 1 - smoothstep(0.93, 1.0, v) * 0.45;
  return dark;
}

function lionSkin() {
  const W = SKIN_W, H = SKIN_H;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(W, H), d = img.data;
  let o = 0;
  for (let py = 0; py < H; py++) {
    const v = py / (H - 1);
    for (let px = 0; px < W; px++) {
      const u = px / W, a = u <= 0.5 ? u : 1 - u;
      const n = fbm(u * 128, v * 256), nf = nz(u * W * 0.9, v * H * 0.9);
      let k = bandK(a, v);
      // the belly shows its bands faintly, and the ridge runs darker
      k *= 1 - smoothstep(0.34, 0.5, a) * 0.6;
      const dark = mix3(cDark0, cDark1, n), pale = mix3(cPale0, cPale1, n);
      let col = mix3(pale, dark, k);
      // a rusty flush where band meets interband
      const rust = smoothstep(0.15, 0.5, k) * (1 - smoothstep(0.5, 0.85, k));
      col = mix3(col, cRust, rust * 0.35);
      const ridge = 1 - (1 - smoothstep(0.0, 0.05, a)) * 0.22;
      const grain = (1 + (n - 0.5) * 0.10) * (1 + (nf - 0.5) * 0.07) * ridge;
      d[o++] = clamp(col[0] * grain, 0, 255);
      d[o++] = clamp(col[1] * grain, 0, 255);
      d[o++] = clamp(col[2] * grain, 0, 255);
      d[o++] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // features on the left flank, mirrored across the girth
  const fx = document.createElement('canvas');
  fx.width = W; fx.height = H;
  const f = fx.getContext('2d');
  f.lineCap = 'round';
  // the gill cover: a bony edge curving from the nape to the throat
  f.beginPath();
  f.moveTo(0.05 * W, 0.255 * H);
  f.bezierCurveTo(0.16 * W, 0.275 * H, 0.32 * W, 0.30 * H, 0.44 * W, 0.275 * H);
  f.strokeStyle = 'rgba(48,16,12,.55)'; f.lineWidth = 3.2; f.stroke();
  f.beginPath();
  f.moveTo(0.05 * W, 0.262 * H);
  f.bezierCurveTo(0.16 * W, 0.282 * H, 0.32 * W, 0.307 * H, 0.44 * W, 0.282 * H);
  f.strokeStyle = 'rgba(240,226,206,.30)'; f.lineWidth = 2; f.stroke();
  // the preopercular ridge under the eye
  f.beginPath();
  f.moveTo(0.30 * W, 0.16 * H);
  f.quadraticCurveTo(0.36 * W, 0.20 * H, 0.40 * W, 0.245 * H);
  f.strokeStyle = 'rgba(48,16,12,.42)'; f.lineWidth = 2.2; f.stroke();
  // the mouth: from the snout tip back along the lower head to its corner
  f.beginPath();
  f.moveTo(0.5 * W, 0.002 * H);
  f.bezierCurveTo(0.46 * W, 0.03 * H, 0.42 * W, 0.08 * H, 0.395 * W, 0.135 * H);
  f.strokeStyle = 'rgba(30,10,8,.9)'; f.lineWidth = 3.4; f.stroke();
  f.beginPath();
  f.moveTo(0.5 * W, 0.010 * H);
  f.bezierCurveTo(0.462 * W, 0.036 * H, 0.424 * W, 0.086 * H, 0.40 * W, 0.14 * H);
  f.strokeStyle = 'rgba(236,220,200,.35)'; f.lineWidth = 1.6; f.stroke();
  // nostrils
  f.fillStyle = 'rgba(30,10,8,.8)';
  f.beginPath(); f.ellipse(0.215 * W, 0.075 * H, 3.2, 2.2, 0.4, 0, Math.PI * 2); f.fill();
  // the lateral line: faint, arcing along the upper flank
  f.strokeStyle = 'rgba(60,24,18,.22)'; f.lineWidth = 2;
  f.beginPath();
  for (let i = 0; i <= 60; i++) {
    const v = 0.29 + 0.68 * i / 60, x = (0.19 + 0.02 * Math.sin(v * 5)) * W, y = v * H;
    if (i === 0) f.moveTo(x, y); else f.lineTo(x, y);
  }
  f.stroke();
  ctx.drawImage(fx, 0, 0);
  ctx.save(); ctx.translate(W, 0); ctx.scale(-1, 1); ctx.drawImage(fx, 0, 0); ctx.restore();

  // bump: fine ctenoid grain, the band edges pressed in a touch, and the
  // gill and mouth grooves
  const bw = W >> 1, bh = H >> 1;
  const bcv = document.createElement('canvas');
  bcv.width = bw; bcv.height = bh;
  const bx = bcv.getContext('2d');
  const bimg = bx.createImageData(bw, bh), bd = bimg.data;
  let p = 0;
  for (let y = 0; y < bh; y++) {
    const v = y / bh;
    for (let x = 0; x < bw; x++) {
      const u = x / bw, a = u <= 0.5 ? u : 1 - u;
      const g = 128 + (nz(u * bw * 2.2, v * bh * 2.2) - 0.5) * 60
        + (fbm(u * 128, v * 256) - 0.5) * 22 + (bandK(a, v) - 0.5) * 10;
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

// the fin membrane: a translucent cream web with rows of maroon spots
// running across the rays (u = root -> tip along the ray, v = across the fan),
// fading out through a ragged edge at the tip
function webSkin() {
  const W = 256, H = 256;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  const img = c.createImageData(W, H), d = img.data;
  const rand = mulberry32(3311);
  let o = 0;
  for (let py = 0; py < H; py++) {
    const v = py / H;
    for (let px = 0; px < W; px++) {
      const u = px / W;
      const n = fbm(u * 40, v * 40);
      const rag = 0.86 + (n - 0.5) * 0.12;
      const a = (0.80 - u * 0.16) * (1 - smoothstep(rag, rag + 0.10, u));
      // a faint maroon wash in bands between the spot rows
      const band = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 7 + 1.2);
      const col = mix3([0xec, 0xdc, 0xc6], [0x9a, 0x58, 0x4c], band * 0.5);
      d[o++] = col[0]; d[o++] = col[1]; d[o++] = col[2];
      d[o++] = clamp(a * 255, 0, 255);
    }
  }
  c.putImageData(img, 0, 0);
  // the spots: rows at fixed fractions of the ray, staggered, shrinking tipward
  for (let row = 0; row < 7; row++) {
    const u = 0.10 + row * 0.13;
    for (let v = (row % 2) * 0.055; v < 1.02; v += 0.11) {
      if (rand() < 0.1) continue;
      const r = (8.0 - u * 4.0) * (0.85 + rand() * 0.3);
      const x = (u + (rand() - 0.5) * 0.02) * W, y = (v + (rand() - 0.5) * 0.02) * H;
      c.fillStyle = 'rgba(70,22,18,0.92)';
      c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
      // wrap the row across the v seam
      if (y > H - r) { c.beginPath(); c.arc(x, y - H, r, 0, Math.PI * 2); c.fill(); }
      if (y < r) { c.beginPath(); c.arc(x, y + H, r, 0, Math.PI * 2); c.fill(); }
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

// the banded membrane for the dorsal spines' fillets and flags and the eye
// tentacles: maroon and cream bands along u, ragged along the free edges
// (the tip at u = 1, and the trailing edge at v = 1)
function bandSkin() {
  const W = 256, H = 64;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  const img = c.createImageData(W, H), d = img.data;
  let o = 0;
  for (let py = 0; py < H; py++) {
    const v = py / H;
    for (let px = 0; px < W; px++) {
      const u = px / W;
      const n = fbm(u * 30, v * 30);
      const p = u * 9 + (n - 0.5) * 0.4, fr = p - Math.floor(p);
      const k = smoothstep(0, 0.05, fr) * (1 - smoothstep(0.55, 0.60, fr));
      const col = mix3(mix3(cPale0, cPale1, n), mix3(cDark0, cDark1, n), k);
      const ragU = 0.88 + (n - 0.5) * 0.14, ragV = 0.70 + (n - 0.5) * 0.36;
      const a = 0.92 * (1 - smoothstep(ragU, ragU + 0.08, u)) * (1 - smoothstep(ragV, ragV + 0.16, v));
      d[o++] = col[0]; d[o++] = col[1]; d[o++] = col[2];
      d[o++] = clamp(a * 255, 0, 255);
    }
  }
  c.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = 4;
  return t;
}

// the eye: black pupil at the pole, an amber iris cut by dark spokes, a
// dark limbal ring, and the head's own maroon over the back of the ball
function eyeSkin() {
  const W = 64, H = 64;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  const img = c.createImageData(W, H), d = img.data;
  let o = 0;
  for (let py = 0; py < H; py++) {
    const v = py / (H - 1);
    for (let px = 0; px < W; px++) {
      const u = px / W;
      let col;
      if (v < 0.27) col = [10, 8, 8];
      else if (v < 0.60) {
        const spoke = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 11);
        const ring = smoothstep(0.27, 0.31, v);
        col = mix3([0xd6, 0x92, 0x3c], [0x6a, 0x2a, 0x1c], smoothstep(0.55, 0.9, spoke) * 0.7);
        col = mix3([40, 20, 14], col, ring);
        col = mix3(col, [0xf0, 0xc0, 0x70], (1 - smoothstep(0.31, 0.40, v)) * ring * 0.4);
      } else if (v < 0.66) col = [36, 14, 12];
      else col = mix3(cDark0, cDark1, nz(u * 40, v * 40));
      d[o++] = col[0]; d[o++] = col[1]; d[o++] = col[2]; d[o++] = 255;
    }
  }
  c.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------------------------------------------------------------- materials
// Shared across every lionfish in the session (and never disposed by the
// components viewer, which is why its entry is marked shared).
let _mats = null;
function lionMaterials() {
  if (_mats) return _mats;
  const { map, bump } = lionSkin();
  const webMap = webSkin(), bandMap = bandSkin();
  _mats = {
    body: uwPatch(new THREE.MeshPhysicalMaterial({
      map, bumpMap: bump, bumpScale: 0.0025,
      roughness: 0.55, metalness: 0, clearcoat: 0.45, clearcoatRoughness: 0.5,
    }), 'lionfish'),
    web: uwPatch(new THREE.MeshPhysicalMaterial({
      map: webMap, transparent: true, alphaTest: 0.08, side: THREE.DoubleSide,
      roughness: 0.5, metalness: 0, clearcoat: 0.3, clearcoatRoughness: 0.5,
    }), 'lionfish-web'),
    band: uwPatch(new THREE.MeshPhysicalMaterial({
      map: bandMap, transparent: true, alphaTest: 0.08, side: THREE.DoubleSide,
      roughness: 0.55, metalness: 0, clearcoat: 0.3, clearcoatRoughness: 0.5,
    }), 'lionfish-band'),
    ray: uwPatch(new THREE.MeshPhysicalMaterial({
      vertexColors: true, roughness: 0.42, metalness: 0,
      clearcoat: 0.5, clearcoatRoughness: 0.4,
    }), 'lionfish-ray'),
    eye: uwPatch(new THREE.MeshPhysicalMaterial({
      map: eyeSkin(), roughness: 0.08, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.04,
    }), 'lionfish-eye'),
    mouth: uwPatch(new THREE.MeshStandardMaterial({ color: 0x2a0c0a, roughness: 0.9 }), 'lionfish-mouth'),
  };
  return _mats;
}

// ------------------------------------------------------------------- the fan
// Every fin is a fan of rays in its own plane: ray i roots at `root`, points
// along angle `a` from the fan's +x (interpolated a0 -> a1 by `spread`),
// runs `len`, and is webbed to its neighbour for the first `web` of that
// length with a concave free edge between them. Rays are four-sided tubes
// painted with bands by vertex colour; the web is a textured strip. Both
// are rewritten every frame, so the fan can fold, spread, bow (`sag`, along
// `sagDir` in the plane) and ripple (an out-of-plane wave travelling across
// the rays: the lionfish's pectoral scull). `flags` hangs a ragged ribbon
// off each ray's trailing side — the dorsal spines' tattered membrane.
const _rp = new THREE.Vector3(), _rq = new THREE.Vector3();
const cRayDark = new THREE.Color(0x5a1e18), cRayPale = new THREE.Color(0xefe0cc),
  cRayRoot = new THREE.Color(0x7a3428);

function makeFan(spec) {
  const {
    rays, stations: S = 8, cols: M = 2, rBase = 0.0016, rTip = 0.0005,
    sagDir = [1, 0], sag = 0.1, scallop = 0.25, web = true, flags = null,
    webMat, rayMat, band = 9, waveK = 2.4,
  } = spec;
  const N = rays.length;
  const R = rays.map((r, i) => ({
    rx: r.root[0], ry: r.root[1], a0: r.a0, a1: r.a1 ?? r.a0, len: r.len,
    web: r.web ?? 0.95, tilt: r.tilt || 0, ph: r.ph ?? i * 0.55, ang: r.a0,
  }));
  const group = new THREE.Group();
  const sdx = sagDir[0], sdy = sagDir[1];
  let waveAmp = 0, waveT = 0;

  function rayPoint(i, f, out) {
    const r = R[i], c = Math.cos(r.ang), s = Math.sin(r.ang), al = f * r.len;
    const sg = sag * f * f * r.len;
    out.x = r.rx + c * al + sdx * sg;
    out.y = r.ry + s * al + sdy * sg;
    out.z = r.tilt * al + waveAmp * f * f * r.len * Math.sin(waveT - waveK * f + r.ph);
    return out;
  }

  // ---- the rays
  const PV = S + 1, rayV = N * PV * 4;
  const rPos = new Float32Array(rayV * 3), rNrm = new Float32Array(rayV * 3),
    rCol = new Float32Array(rayV * 3);
  const rIdx = new (rayV > 65535 ? Uint32Array : Uint16Array)(N * S * 4 * 6);
  {
    let ii = 0;
    for (let i = 0; i < N; i++) {
      for (let k = 0; k <= S; k++) {
        const f = k / S, base = (i * PV + k) * 4;
        const bi = Math.floor(f * band + (i & 1) * 0.5);
        const col = f > 0.92 ? cRayPale : f < 0.05 ? cRayRoot : (bi & 1) ? cRayPale : cRayDark;
        for (let q = 0; q < 4; q++) {
          rCol[(base + q) * 3] = col.r; rCol[(base + q) * 3 + 1] = col.g; rCol[(base + q) * 3 + 2] = col.b;
        }
        if (k < S) {
          for (let q = 0; q < 4; q++) {
            const a = base + q, b = base + ((q + 1) & 3), c = a + 4, d = b + 4;
            rIdx[ii++] = a; rIdx[ii++] = c; rIdx[ii++] = b;
            rIdx[ii++] = b; rIdx[ii++] = c; rIdx[ii++] = d;
          }
        }
      }
    }
  }
  const rayGeo = new THREE.BufferGeometry();
  rayGeo.setAttribute('position', new THREE.BufferAttribute(rPos, 3));
  rayGeo.setAttribute('normal', new THREE.BufferAttribute(rNrm, 3));
  rayGeo.setAttribute('color', new THREE.BufferAttribute(rCol, 3));
  rayGeo.setIndex(new THREE.BufferAttribute(rIdx, 1));
  const rayMesh = new THREE.Mesh(rayGeo, rayMat);
  rayMesh.frustumCulled = false;
  group.add(rayMesh);

  // ---- the web between neighbouring rays
  let webGeo = null, wPos = null;
  const gaps = N - 1, cols = M + 1;
  if (web && gaps > 0) {
    const webV = gaps * cols * PV;
    wPos = new Float32Array(webV * 3);
    const wUv = new Float32Array(webV * 2);
    const wIdx = new (webV > 65535 ? Uint32Array : Uint16Array)(gaps * M * S * 6);
    let ii = 0;
    for (let g = 0; g < gaps; g++) {
      for (let c = 0; c < cols; c++) {
        const v = c / M;
        const E = lerp(R[g].web, R[g + 1].web, v) * (1 - scallop * Math.sin(Math.PI * v));
        for (let k = 0; k <= S; k++) {
          const idx = (g * cols + c) * PV + k;
          wUv[idx * 2] = (k / S) * E;
          wUv[idx * 2 + 1] = (g + v) * 0.35;
          if (c < M && k < S) {
            const a = idx, b = idx + PV, cc = idx + 1, dd = idx + PV + 1;
            wIdx[ii++] = a; wIdx[ii++] = b; wIdx[ii++] = cc;
            wIdx[ii++] = b; wIdx[ii++] = dd; wIdx[ii++] = cc;
          }
        }
      }
    }
    webGeo = new THREE.BufferGeometry();
    webGeo.setAttribute('position', new THREE.BufferAttribute(wPos, 3));
    webGeo.setAttribute('uv', new THREE.BufferAttribute(wUv, 2));
    webGeo.setIndex(new THREE.BufferAttribute(wIdx, 1));
    const webMesh = new THREE.Mesh(webGeo, webMat);
    webMesh.frustumCulled = false;
    group.add(webMesh);
  }

  // ---- the flags: a ribbon down the trailing side of each ray
  let flagGeo = null, fPos = null;
  if (flags) {
    const flagV = N * PV * 2;
    fPos = new Float32Array(flagV * 3);
    const fUv = new Float32Array(flagV * 2);
    const fIdx = new Uint16Array(N * S * 6);
    let ii = 0;
    for (let i = 0; i < N; i++) {
      for (let k = 0; k <= S; k++) {
        const f = lerp(flags.f0, flags.f1, k / S);
        for (let c = 0; c < 2; c++) {
          const idx = (i * PV + k) * 2 + c;
          fUv[idx * 2] = f; fUv[idx * 2 + 1] = c;
        }
        if (k < S) {
          const a = (i * PV + k) * 2, b = a + 1, cc = a + 2, dd = a + 3;
          fIdx[ii++] = a; fIdx[ii++] = cc; fIdx[ii++] = b;
          fIdx[ii++] = b; fIdx[ii++] = cc; fIdx[ii++] = dd;
        }
      }
    }
    flagGeo = new THREE.BufferGeometry();
    flagGeo.setAttribute('position', new THREE.BufferAttribute(fPos, 3));
    flagGeo.setAttribute('uv', new THREE.BufferAttribute(fUv, 2));
    flagGeo.setIndex(new THREE.BufferAttribute(fIdx, 1));
    const flagMesh = new THREE.Mesh(flagGeo, webMat);
    flagMesh.frustumCulled = false;
    group.add(flagMesh);
  }

  // rewrite everything for the current spread / ripple / quiver
  function pose(spread, t, wave = 0, quiver = 0) {
    waveAmp = wave;
    waveT = t;
    for (let i = 0; i < N; i++) {
      const r = R[i];
      r.ang = r.a0 + (r.a1 - r.a0) * spread + quiver * Math.sin(t * 7.3 + i * 1.7) * 0.02;
    }
    for (let i = 0; i < N; i++) {
      const r = R[i], nx = -Math.sin(r.ang), ny = Math.cos(r.ang);
      for (let k = 0; k <= S; k++) {
        const f = k / S, rr = lerp(rBase, rTip, f);
        rayPoint(i, f, _rp);
        const base = (i * PV + k) * 4;
        // around: +n, +z, -n, -z
        let o = base * 3;
        rPos[o] = _rp.x + nx * rr; rPos[o + 1] = _rp.y + ny * rr; rPos[o + 2] = _rp.z;
        rNrm[o] = nx; rNrm[o + 1] = ny; rNrm[o + 2] = 0;
        o += 3;
        rPos[o] = _rp.x; rPos[o + 1] = _rp.y; rPos[o + 2] = _rp.z + rr;
        rNrm[o] = 0; rNrm[o + 1] = 0; rNrm[o + 2] = 1;
        o += 3;
        rPos[o] = _rp.x - nx * rr; rPos[o + 1] = _rp.y - ny * rr; rPos[o + 2] = _rp.z;
        rNrm[o] = -nx; rNrm[o + 1] = -ny; rNrm[o + 2] = 0;
        o += 3;
        rPos[o] = _rp.x; rPos[o + 1] = _rp.y; rPos[o + 2] = _rp.z - rr;
        rNrm[o] = 0; rNrm[o + 1] = 0; rNrm[o + 2] = -1;
      }
    }
    rayGeo.attributes.position.needsUpdate = true;
    rayGeo.attributes.normal.needsUpdate = true;

    if (webGeo) {
      for (let g = 0; g < gaps; g++) {
        for (let c = 0; c < cols; c++) {
          const v = c / M;
          const E = lerp(R[g].web, R[g + 1].web, v) * (1 - scallop * Math.sin(Math.PI * v));
          for (let k = 0; k <= S; k++) {
            const f = (k / S) * E;
            rayPoint(g, f, _rp);
            rayPoint(g + 1, f, _rq);
            const o = ((g * cols + c) * PV + k) * 3;
            wPos[o] = _rp.x + (_rq.x - _rp.x) * v;
            wPos[o + 1] = _rp.y + (_rq.y - _rp.y) * v;
            wPos[o + 2] = _rp.z + (_rq.z - _rp.z) * v;
          }
        }
      }
      webGeo.attributes.position.needsUpdate = true;
      webGeo.computeVertexNormals();
    }
    if (flagGeo) {
      for (let i = 0; i < N; i++) {
        const r = R[i], nx = -Math.sin(r.ang), ny = Math.cos(r.ang);
        for (let k = 0; k <= S; k++) {
          const s = k / S, f = lerp(flags.f0, flags.f1, s);
          rayPoint(i, f, _rp);
          const w = flags.w * Math.pow(Math.sin(Math.PI * s), 0.55)
            * (0.7 + 0.3 * Math.sin(i * 2.3 + s * 9));
          const o = ((i * PV + k) * 2) * 3;
          fPos[o] = _rp.x; fPos[o + 1] = _rp.y; fPos[o + 2] = _rp.z;
          fPos[o + 3] = _rp.x + nx * w; fPos[o + 4] = _rp.y + ny * w;
          fPos[o + 5] = _rp.z + Math.sin(t * 1.3 + i) * w * 0.25;
        }
      }
      flagGeo.attributes.position.needsUpdate = true;
      flagGeo.computeVertexNormals();
    }
  }

  return { group, pose };
}

// a fleshy leaf: the supraocular tentacle (and the chin tabs), a two-column
// strip widening then tapering, bowed a little along its length
function makeLeaf(len, wMax, mat, bow = 0.25) {
  const S = 7;
  const pos = new Float32Array((S + 1) * 2 * 3), uv = new Float32Array((S + 1) * 2 * 2);
  const idx = new Uint16Array(S * 6);
  let ii = 0;
  for (let k = 0; k <= S; k++) {
    const f = k / S, w = wMax * Math.pow(Math.sin(Math.PI * Math.min(f * 0.85 + 0.08, 1)), 0.8);
    const x = f * len, z = bow * f * f * len;
    for (let c = 0; c < 2; c++) {
      const i = (k * 2 + c);
      pos[i * 3] = x; pos[i * 3 + 1] = (c - 0.5) * w; pos[i * 3 + 2] = z;
      uv[i * 2] = f; uv[i * 2 + 1] = c * 0.6;
    }
    if (k < S) {
      const a = k * 2, b = a + 1, c2 = a + 2, d = a + 3;
      idx[ii++] = a; idx[ii++] = c2; idx[ii++] = b;
      idx[ii++] = b; idx[ii++] = c2; idx[ii++] = d;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false;
  return m;
}

// ------------------------------------------------------------- shared arrays
let _shared = null;
const _tmpV = new THREE.Vector3();
const TS = new Float32Array(NS + 1);
for (let i = 0; i <= NS; i++) TS[i] = i / NS;

function spineEval(t, ph, amp, out) {
  return out.set((0.5 - t) * L, ycC(t) * L,
    ampC(t) * L * amp * Math.sin(Math.PI * 2 * (1.2 * t - ph)));
}

// forward/up/side frames along the swimming spine (F points tailward)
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
  const secY = new Float32Array(V), secZ = new Float32Array(V);
  for (let i = 0; i <= NS; i++) {
    const t = TS[i], w = halfW(t) * L, h = halfH(t) * L, nT = nTopC(t), nB = nBotC(t);
    for (let j = 0; j < RW; j++) {
      const th = (j / NR) * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
      const e = 2 / (c >= 0 ? nT : nB), k = i * RW + j;
      secY[k] = h * Math.sign(c) * Math.pow(Math.abs(c), e);
      secZ[k] = w * Math.sign(s) * Math.pow(Math.abs(s), e);
    }
  }
  const uv = new Float32Array(V * 2);
  for (let i = 0; i <= NS; i++) {
    for (let j = 0; j < RW; j++) { const k = (i * RW + j) * 2; uv[k] = j / NR; uv[k + 1] = TS[i]; }
  }
  const index = new Uint16Array(NS * NR * 6);
  let ii = 0;
  for (let i = 0; i < NS; i++) {
    for (let j = 0; j < NR; j++) {
      const a = i * RW + j, b = (i + 1) * RW + j, c = (i + 1) * RW + j + 1, d = i * RW + j + 1;
      index[ii++] = a; index[ii++] = b; index[ii++] = c;
      index[ii++] = a; index[ii++] = c; index[ii++] = d;
    }
  }
  // rest-pose smooth normals, decomposed into each rib's frame so a flexed
  // spine can rebuild them without a per-frame computeVertexNormals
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
  _shared = { V, secY, secZ, uv, index, nLoc };
  return _shared;
}

// the lower jaw: a flattened superelliptic loft from the hinge to the chin,
// skinned from the throat of the hide so its colour matches the head
function jawGeometry() {
  const S = 8, R = 12, RW2 = R + 1;
  const len = 0.135 * L;
  const pos = new Float32Array((S + 1) * RW2 * 3), uv = new Float32Array((S + 1) * RW2 * 2);
  const idx = new Uint16Array(S * R * 6);
  let ii = 0;
  for (let i = 0; i <= S; i++) {
    const f = i / S, x = f * len;
    const hw = 0.052 * L * Math.pow(1 - f * 0.92, 0.55), hh = 0.022 * L * Math.pow(1 - f * 0.9, 0.7);
    const y = f * f * 0.012 * L; // the chin curls up toward the snout
    for (let j = 0; j <= R; j++) {
      const th = (j / R) * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
      const e = 2 / 2.6;
      const k = i * RW2 + j;
      pos[k * 3] = x;
      pos[k * 3 + 1] = y - hh * Math.sign(c) * Math.pow(Math.abs(c), e) * (c > 0 ? 0.35 : 1);
      pos[k * 3 + 2] = hw * Math.sign(s) * Math.pow(Math.abs(s), e);
      uv[k * 2] = 0.5 + (j / R - 0.5) * 0.16;
      uv[k * 2 + 1] = 0.14 - f * 0.13;
      if (i < S && j < R) {
        const a = k, b = k + RW2, cc = k + RW2 + 1, d = k + 1;
        idx[ii++] = a; idx[ii++] = cc; idx[ii++] = b;
        idx[ii++] = a; idx[ii++] = d; idx[ii++] = cc;
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  return g;
}

// ------------------------------------------------------------------- the rig
// Returns the lionfish in its own space plus the pose driver. update(t, dt,
// pose) eases toward pose = { spread (pectorals 0 folded -> 1 flared), erect
// (dorsal spines 0 lowered -> 1 raised), fin (pectoral ripple 0..1), swim
// (tail wave 0..1), quiver (the display tremble), gape } and rewrites every
// moving part. extents(pitch) measures how far the animal reaches above and
// below its origin when pitched by `pitch` radians, fins spread, so the brain
// can keep it under its ledge and off the sand.
export function buildLionfishMesh() {
  const { V, secY, secZ, uv, index, nLoc } = sharedParts();
  const mats = lionMaterials();
  const group = new THREE.Group();
  group.name = 'lionfish';

  const posArr = new Float32Array(V * 3), nrmArr = new Float32Array(V * 3);
  const bodyGeo = new THREE.BufferGeometry();
  bodyGeo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  bodyGeo.setAttribute('normal', new THREE.BufferAttribute(nrmArr, 3));
  bodyGeo.setAttribute('uv', new THREE.BufferAttribute(uv.slice(), 2));
  bodyGeo.setIndex(new THREE.BufferAttribute(index.slice(), 1));
  bodyGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), L * 0.6);
  const bodyMesh = new THREE.Mesh(bodyGeo, mats.body);
  group.add(bodyMesh);

  const P = [], F = [], U = [], S = [];
  for (let i = 0; i <= NS; i++) {
    P.push(new THREE.Vector3()); F.push(new THREE.Vector3());
    U.push(new THREE.Vector3()); S.push(new THREE.Vector3());
  }
  const rest = { P: [], F: [], U: [], S: [] };
  for (let i = 0; i <= NS; i++) {
    rest.P.push(new THREE.Vector3()); rest.F.push(new THREE.Vector3());
    rest.U.push(new THREE.Vector3()); rest.S.push(new THREE.Vector3());
  }
  buildFrames(rest.P, rest.F, rest.U, rest.S, 0, 0);

  // everything that rides a spine station: { obj, i, ay, az, q }
  const riders = [];
  const ride = (obj, t, ay, az, q) => {
    group.add(obj);
    riders.push({ obj, i: Math.round(t * NS), ay: ay * halfH(t) * L, az: az * halfW(t) * L, q });
    return obj;
  };
  const basisQ = (ex, ey) => {
    const ez = new THREE.Vector3().crossVectors(ex, ey);
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(ex, ey, ez));
  };
  // the dorsal ridge and keel in body space at station t
  const ridgeY = (t) => (ycC(t) + halfH(t)) * L;
  const keelY = (t) => (ycC(t) - halfH(t)) * L;
  const bodyX = (t) => (0.5 - t) * L;

  const fans = [];

  // ---- the pectoral fans: fourteen rays each, banded, the outer half
  // free of the web. Folded they lie back along the flank; spread they
  // open into a near-semicircle turned out from the body like a cape.
  const pectLens = [0.40, 0.50, 0.56, 0.58, 0.58, 0.56, 0.53, 0.50, 0.46, 0.42, 0.38, 0.34, 0.30, 0.26];
  const pectWebs = [0.50, 0.52, 0.55, 0.58, 0.62, 0.66, 0.70, 0.74, 0.78, 0.82, 0.85, 0.88, 0.90, 0.92];
  const pects = [];
  for (const m of [1, -1]) {
    const rays = pectLens.map((len, i) => {
      const k = i / (pectLens.length - 1);
      return {
        root: [0, 0], len: len * L, web: pectWebs[i],
        a0: lerp(0.32, -0.55, k), a1: lerp(1.25, -1.62, k),
        tilt: (k - 0.5) * 0.06, ph: i * 0.5,
      };
    });
    const fan = makeFan({
      rays, stations: 10, rBase: 0.0024, rTip: 0.0006, sagDir: [0.98, -0.2], sag: 0.16,
      scallop: 0.3, webMat: mats.web, rayMat: mats.ray, band: 9,
    });
    // the fan's +x is tailward, +y up; the plane yaws out from the flank as
    // it spreads. Both quaternions are built once; update slerps between.
    const q0 = new THREE.Quaternion().setFromAxisAngle(AX_Y, Math.PI)
      .premultiply(new THREE.Quaternion().setFromAxisAngle(AX_Y, m * 0.16));
    const q1 = new THREE.Quaternion().setFromAxisAngle(AX_Y, Math.PI)
      .premultiply(new THREE.Quaternion().setFromAxisAngle(AX_X, -m * 0.28))
      .premultiply(new THREE.Quaternion().setFromAxisAngle(AX_Y, m * 1.0));
    const q = q0.clone();
    ride(fan.group, 0.31, -0.05, m * 0.9, q);
    pects.push({ fan, q0, q1, q });
    fans.push(fan);
  }

  // ---- the pelvic fans: six rays under the breast, dark and spotted
  const pelvs = [];
  for (const m of [1, -1]) {
    const lens = [0.27, 0.31, 0.33, 0.31, 0.27, 0.22];
    const rays = lens.map((len, i) => {
      const k = i / (lens.length - 1);
      return { root: [0, 0], len: len * L, web: 0.9, a0: lerp(-0.05, 0.45, k), a1: lerp(-0.35, 0.65, k), ph: i * 0.6 };
    });
    const fan = makeFan({
      rays, stations: 7, rBase: 0.0016, rTip: 0.0005, sagDir: [0.4, 0.9], sag: 0.12,
      scallop: 0.2, webMat: mats.web, rayMat: mats.ray, band: 8,
    });
    // +x down, +y tailward; rolled out from the keel as it spreads
    const qB = basisQ(new THREE.Vector3(0, -1, 0), new THREE.Vector3(-1, 0, 0));
    const q0 = qB.clone().premultiply(new THREE.Quaternion().setFromAxisAngle(AX_X, -m * 0.2));
    const q1 = qB.clone().premultiply(new THREE.Quaternion().setFromAxisAngle(AX_X, -m * 0.55));
    const q = q0.clone();
    ride(fan.group, 0.36, -0.9, m * 0.35, q);
    pelvs.push({ fan, q0, q1, q });
    fans.push(fan);
  }

  // ---- the dorsal spines: thirteen long banded spines from nape to
  // mid-back, webbed only at their roots, each trailing a tattered flag.
  // The fan's +x is up and +y tailward, so an angle is the sweep back from
  // vertical: raised they stand near-upright, lowered they lie back.
  const spineLens = [0.30, 0.38, 0.46, 0.50, 0.52, 0.52, 0.50, 0.47, 0.43, 0.39, 0.34, 0.28, 0.21];
  const T_SP = 0.43;
  const spineOrg = [bodyX(T_SP), ridgeY(T_SP)];
  const spineRays = spineLens.map((len, i) => {
    const t = 0.235 + i * 0.0325;
    return {
      root: [ridgeY(t) - spineOrg[1] - 0.004, -(bodyX(t) - spineOrg[0])],
      len: len * L, web: 0.34, a0: 1.05, a1: 0.40, tilt: (i & 1 ? 1 : -1) * 0.05, ph: i * 0.9,
    };
  });
  const dorsalFan = makeFan({
    rays: spineRays, stations: 10, rBase: 0.0026, rTip: 0.0006, sagDir: [0, 1], sag: 0.06,
    scallop: 0.45, webMat: mats.band, rayMat: mats.ray, band: 10,
    flags: { f0: 0.30, f1: 0.92, w: 0.042 * L },
  });
  ride(dorsalFan.group, T_SP, 1.0, 0, new THREE.Quaternion().setFromAxisAngle(AX_Z, Math.PI / 2));
  fans.push(dorsalFan);

  // ---- the soft dorsal, anal and caudal: conventional webbed fins, spotted
  const softDorsal = (() => {
    const T0 = 0.74, org = [bodyX(T0), ridgeY(T0)];
    const lens = [0.20, 0.22, 0.22, 0.21, 0.19, 0.17, 0.15, 0.13, 0.115, 0.10, 0.09];
    const rays = lens.map((len, i) => {
      const t = 0.655 + i * 0.017;
      return {
        root: [ridgeY(t) - org[1] - 0.003, -(bodyX(t) - org[0])],
        len: len * L, web: 0.97, a0: lerp(0.7, 1.05, i / 10), ph: i * 0.4,
      };
    });
    const fan = makeFan({
      rays, stations: 6, rBase: 0.0013, rTip: 0.0004, sagDir: [0, 1], sag: 0.08, scallop: 0.05,
      webMat: mats.web, rayMat: mats.ray, band: 6,
    });
    ride(fan.group, T0, 1.0, 0, new THREE.Quaternion().setFromAxisAngle(AX_Z, Math.PI / 2));
    return fan;
  })();
  fans.push(softDorsal);
  const analFan = (() => {
    const T0 = 0.74, org = [bodyX(T0), keelY(T0)];
    const lens = [0.19, 0.20, 0.19, 0.175, 0.16, 0.14, 0.125, 0.11, 0.10];
    const rays = lens.map((len, i) => {
      const t = 0.665 + i * 0.019;
      return {
        root: [-(keelY(t) - org[1]) - 0.003, -(bodyX(t) - org[0])],
        len: len * L, web: 0.97, a0: lerp(0.75, 1.05, i / 8), ph: i * 0.4,
      };
    });
    const fan = makeFan({
      rays, stations: 6, rBase: 0.0013, rTip: 0.0004, sagDir: [0, 1], sag: 0.08, scallop: 0.05,
      webMat: mats.web, rayMat: mats.ray, band: 6,
    });
    ride(fan.group, T0, -1.0, 0, basisQ(new THREE.Vector3(0, -1, 0), new THREE.Vector3(-1, 0, 0)));
    return fan;
  })();
  fans.push(analFan);
  const caudalFan = (() => {
    const n = 15, hh = halfH(1) * L;
    const rays = [];
    for (let i = 0; i < n; i++) {
      const k = i / (n - 1);
      rays.push({
        root: [0, (0.5 - k) * 2 * hh * 0.92],
        len: (0.27 - 0.05 * Math.pow((k - 0.5) * 2, 2)) * L, web: 0.97,
        a0: (0.5 - k) * 1.15, ph: i * 0.3,
      });
    }
    const fan = makeFan({
      rays, stations: 6, rBase: 0.0014, rTip: 0.0004, sagDir: [1, 0], sag: 0.04, scallop: 0.04,
      webMat: mats.web, rayMat: mats.ray, band: 7,
    });
    ride(fan.group, 1.0, 0, 0, basisQ(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 1, 0)));
    return fan;
  })();
  fans.push(caudalFan);

  // ---- the head: eyes set high with the fleshy tentacles over them, the
  // hinged lower jaw, the dark of the mouth behind it, two chin tabs
  const eyeR = 0.028 * L;
  for (const m of [1, -1]) {
    const g = new THREE.SphereGeometry(eyeR, 18, 14);
    g.rotateX(m * Math.PI / 2);   // the pupil pole looks out of the head…
    g.rotateY(m * 0.35);          // …and a little forward
    const eye = new THREE.Mesh(g, mats.eye);
    eye.scale.set(1, 1.05, 0.8);
    ride(eye, 0.13, 0.60, m * 0.92, new THREE.Quaternion());
    // the supraocular tentacle, banded, leaning up and back
    const leaf = makeLeaf(0.17 * L, 0.035 * L, mats.band, 0.3);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(m * 0.35, m * -0.45, 1.05, 'XYZ'));
    ride(leaf, 0.115, 1.0, m * 0.55, q);
    // a small tab at the chin
    const tab = makeLeaf(0.05 * L, 0.014 * L, mats.band, 0.4);
    const qt = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, m * 0.5, -1.35, 'XYZ'));
    ride(tab, 0.07, -0.9, m * 0.35, qt);
  }
  const jawPivot = new THREE.Group();
  const jaw = new THREE.Mesh(jawGeometry(), mats.body);
  jawPivot.add(jaw);
  ride(jawPivot, 0.145, -0.72, 0, new THREE.Quaternion());
  const mouth = new THREE.Mesh(new THREE.SphereGeometry(0.03 * L, 10, 8), mats.mouth);
  mouth.scale.set(1.6, 0.5, 0.9);
  ride(mouth, 0.05, -0.55, 0, new THREE.Quaternion());

  // ---- the driver
  const mB = new THREE.Matrix4(), qB = new THREE.Quaternion(), vP = new THREE.Vector3();
  const state = { spread: 0.5, erect: 0.7, fin: 0.5, swim: 0.3, quiver: 0, gape: 0.05, beat: 0, wave: 0 };

  function place() {
    for (const r of riders) {
      const i = r.i;
      vP.copy(P[i]).addScaledVector(U[i], r.ay).addScaledVector(S[i], r.az);
      r.obj.position.copy(vP);
      mB.makeBasis(F[i], U[i], S[i]);
      qB.setFromRotationMatrix(mB);
      r.obj.quaternion.copy(qB).multiply(r.q);
    }
  }

  function update(t, dt, pose = {}) {
    const k = Math.min(dt * 2.2, 1), kq = Math.min(dt * 4, 1);
    if (pose.spread !== undefined) state.spread += (pose.spread - state.spread) * k;
    if (pose.erect !== undefined) state.erect += (pose.erect - state.erect) * k;
    if (pose.fin !== undefined) state.fin += (pose.fin - state.fin) * kq;
    if (pose.swim !== undefined) state.swim += (pose.swim - state.swim) * kq;
    if (pose.quiver !== undefined) state.quiver += (pose.quiver - state.quiver) * kq;
    if (pose.gape !== undefined) state.gape += (pose.gape - state.gape) * kq;
    state.beat += dt * (0.35 + state.swim * 0.9);
    state.wave += dt * (1.6 + state.fin * 2.6);

    buildFrames(P, F, U, S, state.beat, 0.25 + state.swim);
    writeBody(posArr, nrmArr, P, F, U, S, secY, secZ, nLoc);
    bodyGeo.attributes.position.needsUpdate = true;
    bodyGeo.attributes.normal.needsUpdate = true;

    for (const p of pects) p.q.slerpQuaternions(p.q0, p.q1, state.spread);
    for (const p of pelvs) p.q.slerpQuaternions(p.q0, p.q1, Math.min(state.spread * 1.2, 1));
    place();
    // the mouth works slowly, the way a resting scorpionfish breathes
    jawPivot.rotation.z = -(state.gape + 0.03 * (0.5 + 0.5 * Math.sin(t * 1.9)));

    const ripple = 0.05 + state.fin * 0.10;
    for (const p of pects) p.fan.pose(state.spread, state.wave, ripple, 0);
    for (const p of pelvs) p.fan.pose(Math.min(state.spread * 1.2, 1), state.wave * 0.8, ripple * 0.5, 0);
    dorsalFan.pose(state.erect, t, 0.012, state.quiver);
    softDorsal.pose(0, state.wave * 0.9, 0.06 + state.swim * 0.04, 0);
    analFan.pose(0, state.wave * 0.9 + 1, 0.06 + state.swim * 0.04, 0);
    caudalFan.pose(0, state.beat * Math.PI * 2, 0.05 + state.swim * 0.08, 0);
  }

  // measure the animal at a pitch (about z, nose down negative), fins spread
  const _box = new THREE.Box3();
  function extents(pitch = 0) {
    const keep = { ...state };
    Object.assign(state, { spread: 1, erect: 1 });
    update(0, 0, {});
    group.rotation.set(0, 0, pitch);
    group.updateMatrixWorld(true);
    _box.setFromObject(group);
    group.rotation.set(0, 0, 0);
    Object.assign(state, keep);
    update(0, 0, {});
    return { up: _box.max.y, down: -_box.min.y, fore: _box.max.x, aft: -_box.min.x, side: Math.max(_box.max.z, -_box.min.z) };
  }

  update(0, 0, {});
  const extent = extents(0);
  bodyGeo.boundingBox = null;
  return { group, update, extents, extent, state };
}
