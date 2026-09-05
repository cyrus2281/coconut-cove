// The Bismarck ringed python (Bothrochilus boa) as an asset: the constrictor
// of New Britain, New Ireland and the Duke of Yorks, the snake of the
// lowland coconut plantations and the husk piles behind the villages. A
// metre and a half to two metres of slender python, a narrow head barely
// wider than the neck (nothing like the broad wedge of the big pythons),
// small eyes with a vertical slit of a pupil, a short tail. The adult is
// glossy blue-black to very dark brown with a paler cream-grey belly, and its
// signature is the IRIDESCENCE: smooth, tightly lacquered scales that throw a
// rainbow sheen wherever the light rakes them, each scale catching a slightly
// different hue, the way a sunbeam snake or a rainbow boa does. The juvenile
// is a different animal to look at: bright orange ringed in black from the
// nape to the tail, the rings widening and the orange dulling with every
// shed until the adult is nearly plain.
//
// The body is the krait's loft (krait.js buildSnake) fed a python's spec: a
// head-led Trail the brain pushes the head along, the body lying exactly
// where the head went, a low lateral wave for the crawl. The sheen is three's
// thin-film iridescence, driven by a painted map so it sits on the back and
// not the belly and varies scale by scale. The brain (world/python.js)
// decides; this file draws. Nose +x in the rest pose, origin at the snout.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { buildSnake, curve, nz, fbm, smoothstep, clamp } from './krait.js';

export const PYTHON_LEN = 1.7;       // nose to tail tip, metres, at size 1
const NS = 176, NR = 16;             // a long body wants more slices than the krait

// ------------------------------------------------------------- body profiles
// Fractions of the length. The head is narrow, widest just behind the eyes
// and only a fifth wider than the neck; the trunk swells slowly to a little
// over three per cent across around the middle (a 1.7 m animal 5.4 cm
// through) and tapers as slowly; the vent is at 86 per cent and the tail
// closes to a fine point.
const halfW = curve([[0, 0.0026], [0.008, 0.0078], [0.018, 0.0106], [0.030, 0.0118], [0.042, 0.0106],
  [0.056, 0.0094], [0.09, 0.0108], [0.20, 0.0142], [0.38, 0.0158], [0.56, 0.0160], [0.70, 0.0150],
  [0.80, 0.0132], [0.86, 0.0104], [0.90, 0.0074], [0.94, 0.0048], [0.975, 0.0026], [1, 0.0008]]);
const halfH = curve([[0, 0.0022], [0.008, 0.0062], [0.018, 0.0080], [0.030, 0.0086], [0.042, 0.0084],
  [0.056, 0.0082], [0.09, 0.0100], [0.20, 0.0146], [0.38, 0.0166], [0.56, 0.0168], [0.70, 0.0156],
  [0.80, 0.0136], [0.86, 0.0106], [0.90, 0.0074], [0.94, 0.0048], [0.975, 0.0026], [1, 0.0008]]);
// a flattish skull over a flat chin; a round trunk over the flat plates of
// the belly
const nTopC = curve([[0, 2.3], [0.03, 2.9], [0.07, 2.5], [0.2, 2.25], [1, 2.2]]);
const nBotC = curve([[0, 2.5], [0.03, 3.2], [0.10, 3.0], [0.3, 2.9], [0.86, 2.8], [1, 2.4]]);
// the crawl's lateral wave: the head stays put, the trunk carries the bends
const ampC = curve([[0, 0.003], [0.07, 0.006], [0.25, 0.018], [0.5, 0.028], [0.75, 0.034], [1, 0.032]]);

// ------------------------------------------------------------------ the hide
// Two colourways of the one animal. Each is [r, g, b] 0..255.
const WAYS = {
  adult: {
    back: [0x17, 0x12, 0x10], flank: [0x28, 0x1e, 0x18], low: [0x56, 0x44, 0x34],
    belly: [0xcf, 0xc2, 0xa4], mottle: [0x3a, 0x2c, 0x22], lip: [0x9a, 0x8a, 0x70],
    ring: [0x10, 0x0c, 0x0a], trace: [0x4e, 0x36, 0x24], iris: [0x3c, 0x2c, 0x1a],
  },
  juvenile: {
    back: [0xd4, 0x5e, 0x14], flank: [0xe2, 0x80, 0x34], low: [0xe8, 0xa8, 0x62],
    belly: [0xf0, 0xd8, 0xa4], mottle: [0x4a, 0x2e, 0x1c], lip: [0xe8, 0xb8, 0x74],
    ring: [0x15, 0x11, 0x10], iris: [0x7a, 0x52, 0x26],
  },
};
export const PYTHON_WAYS = Object.keys(WAYS);

const SKIN_W = 2048, SKIN_H = 256;
// scale cells: 6 px along, 50 rows around (the real animal's 45 to 55 small
// smooth dorsals), the belly one broad plate every second cell
const CELL_U = 6, ROWS = 50, BELLY_A = 0.055;
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// the lattice, shared by the albedo and the iridescence map so every scale
// that is painted is also a scale that catches its own hue: returns the
// seam darkening, the cell's own grain, and the plate seams on the belly
function lattice(u, v, a) {
  const sx = u * SKIN_W / CELL_U, sy = v * ROWS;
  const row = Math.floor(sy);
  const cx = sx + (row & 1) * 0.5;
  const cell = Math.floor(cx);
  const fx = cx - cell - 0.5, fy = sy - row - 0.5;
  const edge = Math.max(Math.abs(fx) * 0.9 + Math.abs(fy) * 1.1, Math.abs(fy) * 1.35);
  let seam = smoothstep(0.38, 0.5, edge);
  // the belly: wide ventral plates, one every two dorsal cells, the seam a
  // straight line right across
  const bellyK = 1 - smoothstep(BELLY_A - 0.012, BELLY_A + 0.012, a);
  if (bellyK > 0) {
    const px = u * SKIN_W / (CELL_U * 2.1);
    const pf = px - Math.floor(px) - 0.5;
    const pseam = smoothstep(0.40, 0.5, Math.abs(pf));
    seam = seam * (1 - bellyK) + pseam * bellyK;
  }
  const grain = nz(cell * 1.31 + 7.3, row * 2.17 + 3.1) - 0.5;
  return { seam, grain, cell, row };
}

function paintSkin(way) {
  const M = WAYS[way] || WAYS.adult;
  const juvenile = way === 'juvenile';
  const W = SKIN_W, H = SKIN_H;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(W, H), d = img.data;
  const rand = mulberry32(7109);

  // the rings: 34 to 38 of them from the nape to the tail, each about as
  // wide as the orange between, a hair different every time. The adult keeps
  // the same rings as faint traces of its youth, the way some real adults
  // do: the rings a shade blacker than the ground and the gaps between them
  // a shade warmer, the ghost of the orange, plainest low on the flank and
  // gone over the ridge.
  const NB = 36, U0 = 0.052, U1 = 0.985;
  const SP = (U1 - U0) / NB;
  const rings = [];
  for (let k = 0; k < NB; k++) {
    rings.push({
      c: U0 + SP * (k + 0.5) + (rand() - 0.5) * SP * 0.16,
      w: SP * (0.22 + rand() * 0.06),        // half-width: a ring about as wide as the gap
      ph: rand() * 40,
      belly: 0.55 + rand() * 0.35,     // how far round the belly this ring reaches
    });
  }
  const eyeU = 0.026, eyeA = 0.31;
  const jaw = 0.165;                   // the mouth line, in a

  let o = 0;
  for (let py = 0; py < H; py++) {
    const v = py / (H - 1);
    const a = v <= 0.5 ? v : 1 - v;           // 0 belly midline .. 0.5 dorsal ridge
    for (let px = 0; px < W; px++) {
      const u = px / W;
      const n = fbm(u * 480, v * 90);
      // ground tone by height on the body: belly, a lower flank that
      // lightens toward it, the dark of the back
      let col = a < 0.10 ? mix(M.belly, M.low, smoothstep(0.045, 0.10, a))
        : a < 0.2 ? mix(M.low, M.flank, smoothstep(0.10, 0.2, a))
          : mix(M.flank, M.back, smoothstep(0.2, 0.42, a));

      // ---- the rings ----
      let dark = 0;
      for (let k = 0; k < NB; k++) {
        const r = rings[k];
        if (Math.abs(u - r.c) > r.w * 1.5) continue;
        const wob = (nz(v * 44 + r.ph, u * 900) - 0.5) * 0.0024;
        // the ring narrows as it comes round the belly and gives out short of
        // the midline
        const down = 1 - smoothstep(0.0, 0.22, a);
        const hw = r.w * (1 - 0.5 * down) + wob;
        const e = smoothstep(hw + 0.0010, hw - 0.0010, Math.abs(u - r.c));
        const reach = smoothstep(0.22 * (1 - r.belly), 0.22 * (1 - r.belly) + 0.05, a);
        dark = Math.max(dark, e * reach);
      }
      if (juvenile) col = mix(col, M.ring, dark * 0.96);
      else {
        // the traces: on the flank only, fading toward the belly plates and
        // over the back, and only along the trunk (the neck and tail are plain)
        const flank = smoothstep(0.06, 0.16, a) * (1 - 0.7 * smoothstep(0.30, 0.46, a))
          * smoothstep(0.05, 0.14, u) * (1 - smoothstep(0.84, 0.94, u));
        col = mix(col, M.trace, (1 - dark) * 0.30 * flank);
        col = mix(col, M.ring, dark * 0.55 * flank);
      }
      // the adult's black is not one black: under flat light the scales read
      // blue-purple here, green-bronze there, the oily look the film then
      // sharpens where the light rakes it
      if (!juvenile && a > 0.08) {
        const { cell, row } = lattice(u, v, a);
        const hue = nz(cell * 0.53 + 11.1, row * 0.91 + 5.7);
        const tint = hue < 0.45 ? mix([0x1c, 0x16, 0x34], [0x14, 0x24, 0x26], hue / 0.45)
          : mix([0x14, 0x24, 0x26], [0x2a, 0x1c, 0x12], (hue - 0.45) / 0.55);
        col = mix(col, tint, 0.45 * smoothstep(0.08, 0.2, a));
      }

      // the belly's dark mottling: scattered dark ventral plates and smudges
      // along the seam with the flank, heavier on the adult
      if (a < 0.13) {
        const fleck = smoothstep(0.64, 0.72, nz(u * 700 + 13, v * 300)) * (0.5 + 0.5 * smoothstep(0.03, 0.12, a));
        col = mix(col, M.mottle, fleck * (juvenile ? 0.35 : 0.7));
      }

      // ---- the head: u < ~0.05 ----
      if (u < 0.075) {
        const neck = smoothstep(0.048, 0.072, u);
        let head = mix(M.flank, M.back, smoothstep(0.2, 0.42, a));
        if (juvenile) {
          // an orange head, a dark postocular streak from the eye back to
          // the angle of the jaw, and a dark crown patch
          head = mix(M.low, M.flank, smoothstep(0.15, 0.4, a));
          const t = clamp((u - eyeU) / (0.05 - eyeU), 0, 1);
          const streak = smoothstep(0.05, 0.03, Math.hypot((u - eyeU - 0.024 * t) * 0.7, (a - (eyeA - 0.07 * t)) * 1.6)) * smoothstep(-0.02, 0.1, t);
          head = mix(head, M.ring, streak * 0.85);
          head = mix(head, M.ring, 0.55 * smoothstep(0.36, 0.44, a) * smoothstep(0.012, 0.03, u));
        }
        // pale labials with dark sutures between the scales, a pale chin
        const lip = smoothstep(jaw - 0.03, jaw - 0.005, a) * (1 - smoothstep(jaw + 0.03, jaw + 0.06, a));
        const chin = 1 - smoothstep(0.07, 0.13, a);
        const sut = smoothstep(0.34, 0.5, Math.abs(((u * 150) % 1) - 0.5));
        head = mix(head, M.lip, Math.max(lip * (0.7 - 0.45 * (1 - sut)), chin * 0.85));
        // a dark ring where the eye sits
        const er = Math.hypot((u - eyeU) * 5.4, a - eyeA);
        head = mix(head, M.ring, smoothstep(0.028, 0.018, er) * 0.6);
        col = mix(head, col, neck);
      }
      // the tail tip darkens
      col = mix(col, M.ring, smoothstep(0.972, 0.996, u) * 0.5);

      // ---- the scales: sunken seams, a per-scale grain, the gloss the
      // material adds ----
      const { seam, grain } = lattice(u, v, a);
      const k = (1 + (n - 0.5) * 0.10 + grain * 0.10) * (1 - seam * 0.18);
      d[o++] = clamp(col[0] * k, 0, 255);
      d[o++] = clamp(col[1] * k, 0, 255);
      d[o++] = clamp(col[2] * k, 0, 255);
      d[o++] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

// The iridescence map: R is how much sheen (the back throws it, the belly
// plates hardly at all, and the seams between scales none), G is the film's
// thickness, one value per scale with a soft drift across it, so at a given
// angle neighbouring scales show neighbouring hues and the whole flank reads
// as a mosaic the way the real hide does.
function paintSheen() {
  const W = SKIN_W >> 1, H = SKIN_H;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(W, H), d = img.data;
  let o = 0;
  for (let py = 0; py < H; py++) {
    const v = py / (H - 1);
    const a = v <= 0.5 ? v : 1 - v;
    for (let px = 0; px < W; px++) {
      const u = px / W;
      const { seam, grain, cell, row } = lattice(u, v, a);
      const back = smoothstep(0.05, 0.16, a);
      const strength = (0.25 + 0.75 * back) * (1 - seam * 0.9);
      // thickness: a slow wander down the body, a per-scale offset, a tilt
      // across each scale
      const slow = nz(u * 60, v * 12);
      const th = clamp(0.5 + (slow - 0.5) * 0.5 + grain * 0.6 + (nz(cell * 0.37, row * 0.71) - 0.5) * 0.3, 0, 1);
      d[o++] = clamp(strength * 255, 0, 255);
      d[o++] = clamp(th * 255, 0, 255);
      d[o++] = 0;
      d[o++] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

// A tiling bump of small smooth scales: shallow domes and sunken seams, 8
// cells along by 6 around per tile, repeated to match the albedo's lattice.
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
      const g = 128 + 56 * (1 - smoothstep(0.16, 0.5, dist)) - 34 * smoothstep(0.42, 0.5, dist)
        + (nz(px * 0.7, py * 0.7) - 0.5) * 10;
      d[o++] = g; d[o++] = g; d[o++] = g; d[o++] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

// the eye: a dark bronze iris (the juvenile's a shade of copper), a black
// vertical slit at u = 0.5 (the side the rig turns outward), a dark limbal
// ring at the poles
function paintEye(way) {
  const M = WAYS[way] || WAYS.adult;
  const S = 64;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(S, S), d = img.data;
  let o = 0;
  for (let py = 0; py < S; py++) {
    const v = (py + 0.5) / S;
    for (let px = 0; px < S; px++) {
      const u = (px + 0.5) / S;
      const fl = nz(px * 1.7, py * 1.7) - 0.5;
      let col = mix(M.iris, [0x14, 0x0e, 0x0a], 0.3 + fl * 0.8);
      const pw = 0.05 + 0.03 * (1 - Math.abs(v - 0.5) * 2);
      const slit = smoothstep(pw + 0.02, pw - 0.01, Math.abs(u - 0.5)) * smoothstep(0.92, 0.8, Math.abs(v - 0.5) * 2);
      col = mix(col, [0x05, 0x04, 0x05], slit);
      const rim = smoothstep(0.7, 0.98, Math.abs(v - 0.5) * 2);
      const back = smoothstep(0.32, 0.5, Math.abs(u - 0.5));
      col = mix(col, [0x12, 0x0c, 0x0a], Math.max(rim, back * 0.85));
      d[o++] = clamp(col[0], 0, 255); d[o++] = clamp(col[1], 0, 255); d[o++] = clamp(col[2], 0, 255); d[o++] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

// ---------------------------------------------------------------- materials
// Painted once per colourway per session and shared (the textures are marked
// shared so no disposal sweep strips them; an island's python is one of two).
const _mats = new Map();
let _bump = null, _sheen = null;
export function pythonMaterials(way = 'adult') {
  let m = _mats.get(way);
  if (m) return m;
  const map = new THREE.CanvasTexture(paintSkin(way));
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;   // v wraps the girth: the belly seam must tile
  map.anisotropy = 8;
  map.userData.shared = true;
  if (!_bump) {
    _bump = new THREE.CanvasTexture(paintScaleBump());
    _bump.colorSpace = THREE.NoColorSpace;
    _bump.wrapS = _bump.wrapT = THREE.RepeatWrapping;
    _bump.repeat.set(SKIN_W / CELL_U / 8, ROWS / 6);
    _bump.anisotropy = 4;
    _bump.userData.shared = true;
    _sheen = new THREE.CanvasTexture(paintSheen());
    _sheen.colorSpace = THREE.NoColorSpace;
    _sheen.wrapS = THREE.ClampToEdgeWrapping;
    _sheen.wrapT = THREE.RepeatWrapping;
    _sheen.anisotropy = 4;
    _sheen.userData.shared = true;
  }
  const eyeMap = new THREE.CanvasTexture(paintEye(way));
  eyeMap.colorSpace = THREE.SRGBColorSpace;
  eyeMap.userData.shared = true;
  const juvenile = way === 'juvenile';
  m = {
    // a hard lacquer over the scales and the thin film that throws the
    // rainbow: the juvenile's orange is glossy but its film is thinner and
    // shows less
    body: new THREE.MeshPhysicalMaterial({
      map, bumpMap: _bump, bumpScale: 0.0016,
      roughness: juvenile ? 0.38 : 0.28, metalness: 0,
      clearcoat: juvenile ? 0.4 : 0.3, clearcoatRoughness: juvenile ? 0.35 : 0.25,
      iridescence: juvenile ? 0.5 : 1.0, iridescenceIOR: 1.8,
      iridescenceThicknessRange: juvenile ? [160, 480] : [120, 800],
      iridescenceMap: _sheen, iridescenceThicknessMap: _sheen,
    }),
    eye: new THREE.MeshPhysicalMaterial({
      map: eyeMap, roughness: 0.1, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.06,
    }),
    tongue: new THREE.MeshStandardMaterial({ color: 0x241420, roughness: 0.55 }),
  };
  _mats.set(way, m);
  return m;
}

// ------------------------------------------------------------------- the rig
// `size` scales the whole animal (1 is 1.7 m; a juvenile in its rings is
// 0.3 to 0.45). Same driver as the krait:
// rig.update(trail, { amp, waves, phase, lift, tongue, girth }).
export function buildPython(size = 1, way = 'adult') {
  return buildSnake(specFor(way), size);
}
const _specs = new Map();
function specFor(way) {
  let s = _specs.get(way);
  if (s) return s;
  s = {
    name: 'python', len: PYTHON_LEN, NS, NR,
    halfW, halfH, nTop: nTopC, nBot: nBotC, ampC, liftU: 0.14,
    mats: () => pythonMaterials(way),
    eye: { u: 0.026, r: 0.0026, ay: 0.38, az: 0.88, oriented: true },
    tongue: { len: 0.026, r: 0.0012, back: 0.002, drop: 0.2 },
    probeN: 200, extentU: 0.5,
  };
  _specs.set(way, s);
  return s;
}

// how wide and how tall the trunk is at this size, for coils and clearances
export const pythonWidth = (size = 1) => 2 * halfW(0.5) * PYTHON_LEN * size;
export const pythonHeight = (size = 1) => 2 * halfH(0.5) * PYTHON_LEN * size;

// The resting coil: a python heaps its coils rather than laying them flat, so
// this spiral climbs as it winds in, each turn a body's width tighter and
// half a body's height higher than the last, the inner turns lying up on the
// outer. The head walks in from the rim (entering on a tangent, the tail left
// along the approach) and ends at the centre, on top. `ground(x, z)` gives the
// belly's height on the outer turn; `R` is the half-height it lies at.
// Returns the points to push (or lay) and the coil's centre and radius.
export const pythonCoilR0 = (size = 1) => 0.15 * size; // the coil's outer radius
export function pythonCoil(x, z, yaw, size, ground, R, dir = 1) {
  const BW = pythonWidth(size), BH = pythonHeight(size);
  const R0 = pythonCoilR0(size), RMIN = 0.038 * size;
  const k = (0.86 * BW) / (Math.PI * 2);           // radius lost per radian
  const rise = (0.5 * BH) / (Math.PI * 2);         // height gained per radian
  const dirX = Math.cos(yaw), dirZ = -Math.sin(yaw);
  const px = -dirZ * dir, pz = dirX * dir;
  const cx = x + px * R0, cz = z + pz * R0;
  const th0 = Math.atan2(z - cz, x - cx);
  const y0 = ground(x, z) + R;
  let th = th0, r = R0;
  const pts = [];
  for (let guard = 0; r > RMIN && guard < 4000; guard++) {
    th += (0.01 / r) * dir;
    const sw = Math.abs(th - th0);
    r = R0 - k * sw;
    const qx = cx + Math.cos(th) * r, qz = cz + Math.sin(th) * r;
    // the first turn follows the ground; from there the coil is its own floor
    const gy = ground(qx, qz) + R;
    const climb = y0 + rise * sw;
    pts.push({ x: qx, z: qz, y: Math.max(gy, climb) });
  }
  return { pts, cx, cz, r: R0, top: y0 + rise * Math.abs(th - th0) };
}
