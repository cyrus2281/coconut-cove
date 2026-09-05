// The New Guinea ground boa (Candoia aspera) as an asset: the anti-python.
// Sixty to ninety centimetres of snake and nearly all of it girth, a body as
// thick as a wrist on an animal you could hold in one hand; a broad, flat,
// angular head set off from a thin neck; small eyes with a vertical slit of a
// pupil; a tail so short it is over almost before it starts; and a hide of
// heavily keeled scales that reads rough and dull where the krait's reads
// lacquered. The colour runs by animal from brick red and orange-brown to
// grey and chocolate, a run of darker saddles down the back that join into a
// ragged zigzag, smaller blotches on the lower flank, a pale speckled belly,
// a dark streak from the eye back to the angle of the jaw and pale lips.
//
// The body is the krait's loft (krait.js buildSnake) fed a boa's spec: a
// head-led Trail the brain pushes the head along, the body lying exactly
// where the head went, a low lateral wave for the crawl and a `girth` the
// puff inflates. The brain (world/groundboa.js) decides; this file draws.
// Nose +x in the rest pose, origin at the snout.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { buildSnake, curve, nz, fbm, smoothstep, clamp } from './krait.js';

export const BOA_LEN = 0.8;          // nose to tail tip, metres, at size 1
const NS = 96, NR = 18;              // fewer slices than the krait (it is short), more ring for the girth

// ------------------------------------------------------------- body profiles
// Fractions of the length. Head widest a third of the way back, nearly
// twice the neck's width; the trunk swells gradually to a little over five
// per cent of the length across (a 0.8 m animal 4.5 cm through) around the
// middle and tapers as gradually away; the tail is the last tenth, closing
// to a blunt tip.
const halfW = curve([[0, 0.004], [0.008, 0.012], [0.022, 0.017], [0.040, 0.019], [0.056, 0.0168],
  [0.072, 0.0108], [0.11, 0.0125], [0.20, 0.019], [0.34, 0.0255], [0.50, 0.028], [0.62, 0.0275],
  [0.74, 0.024], [0.84, 0.018], [0.90, 0.0125], [0.95, 0.0078], [0.985, 0.0038], [1, 0.0015]]);
const halfH = curve([[0, 0.0035], [0.008, 0.008], [0.022, 0.0105], [0.040, 0.0115], [0.056, 0.0112],
  [0.072, 0.0100], [0.11, 0.0122], [0.20, 0.018], [0.34, 0.024], [0.50, 0.0265], [0.62, 0.026],
  [0.74, 0.023], [0.84, 0.0172], [0.90, 0.012], [0.95, 0.0074], [0.985, 0.0036], [1, 0.0015]]);
// a flat-topped, squarish skull over a flat belly; the trunk rounder on top
const nTopC = curve([[0, 2.4], [0.03, 3.2], [0.06, 3.0], [0.10, 2.4], [0.3, 2.3], [1, 2.2]]);
const nBotC = curve([[0, 2.6], [0.04, 3.4], [0.10, 3.0], [0.3, 3.2], [0.85, 3.0], [1, 2.4]]);
// the crawl's lateral wave lives in the trunk; head and tail barely move
const ampC = curve([[0, 0.004], [0.1, 0.008], [0.4, 0.02], [0.7, 0.024], [1, 0.02]]);

// ------------------------------------------------------------------ the hide
// Four colour morphs of the real animal. Each is [r, g, b] 0..255.
const MORPHS = {
  brick: {
    ground: [0x9c, 0x48, 0x2e], back: [0x86, 0x38, 0x24], saddle: [0x3c, 0x1a, 0x12],
    edge: [0xc8, 0x88, 0x5a], belly: [0xdc, 0xc8, 0xa0], speck: [0x4a, 0x30, 0x26], iris: [0xb2, 0x7c, 0x3e],
  },
  orange: {
    ground: [0xb6, 0x66, 0x30], back: [0xa2, 0x54, 0x26], saddle: [0x4e, 0x26, 0x16],
    edge: [0xdc, 0xa4, 0x70], belly: [0xe2, 0xd2, 0xa8], speck: [0x56, 0x36, 0x28], iris: [0xc0, 0x8a, 0x44],
  },
  grey: {
    ground: [0x7c, 0x72, 0x66], back: [0x68, 0x5e, 0x54], saddle: [0x2a, 0x24, 0x20],
    edge: [0xa8, 0x9e, 0x8c], belly: [0xcf, 0xc6, 0xb0], speck: [0x3a, 0x34, 0x30], iris: [0x8c, 0x84, 0x62],
  },
  chocolate: {
    ground: [0x5e, 0x3e, 0x2c], back: [0x4e, 0x32, 0x22], saddle: [0x22, 0x14, 0x10],
    edge: [0x90, 0x6c, 0x4c], belly: [0xc8, 0xb0, 0x8a], speck: [0x3a, 0x26, 0x1e], iris: [0x9a, 0x74, 0x46],
  },
};
export const BOA_MORPHS = Object.keys(MORPHS);

const SKIN_W = 1536, SKIN_H = 256;
// scale cells: 8 px along, 36 rows around (the real animal's 30 to 45 dorsals)
const CELL_U = 8, ROWS = 36;
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function paintSkin(morph) {
  const M = MORPHS[morph] || MORPHS.brick;
  const W = SKIN_W, H = SKIN_H;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(W, H), d = img.data;
  const rand = mulberry32(6127);

  // the dorsal zigzag: a dark band whose centre swings from one flank to
  // the other every spacing, swelling into a blotch at each turn (the
  // saddles), its amplitude and width different at every turn and the band
  // thinning to nothing now and then, so no two stretches match
  const NB = 31, U0 = 0.078, U1 = 0.975;
  const SP = (U1 - U0) / NB;
  const turns = [];
  for (let k = 0; k <= NB; k++) {
    turns.push({
      amp: 0.075 + rand() * 0.075,       // how far off the ridge this turn reaches, in v
      bulge: 0.02 + rand() * 0.045,      // how much the band swells there
      shift: (rand() - 0.5) * SP * 0.3,  // where along u the turn actually sits
      gap: rand() < 0.22,                // the band breaks before this turn
    });
  }
  const bandAt = (u) => {
    // which half-period we are in, and how far through it
    const f = (u - U0) / SP;
    const k = Math.floor(f), t = f - k;
    const t0 = turns[clamp(k, 0, NB)], t1 = turns[clamp(k + 1, 0, NB)];
    const side0 = k & 1 ? 1 : -1;
    const ts = clamp(t + (t0.shift - t1.shift) / SP * 0.5, 0, 1);
    const sm = ts * ts * (3 - 2 * ts);
    const cv = 0.5 + side0 * t0.amp * (1 - sm) - side0 * t1.amp * sm;
    const near = Math.abs(ts - 0.5) * 2;               // 1 at a turn, 0 between
    const hw = 0.038 + (t0.bulge * (1 - sm) + t1.bulge * sm) * Math.pow(near, 2.2);
    const thin = t1.gap ? smoothstep(0.35, 0.65, ts) * (1 - smoothstep(0.85, 1.0, ts)) : 0;
    return { cv, hw: hw * (1 - thin), k };
  };
  // lower-flank blotches between the turns, most of the gaps, small and round
  const blots = [];
  for (let k = 0; k < NB; k++) {
    if (rand() < 0.4) continue;
    blots.push({
      u: U0 + SP * (k + 0.5) + (rand() - 0.5) * SP * 0.4,
      a: 0.18 + rand() * 0.08, side: k & 1 ? -1 : 1,
      rU: 0.0045 + rand() * 0.004, rA: 0.028 + rand() * 0.022,
    });
  }
  // the crown's own blotches
  const crown = [];
  for (let k = 0; k < 5; k++) crown.push({ u: 0.018 + rand() * 0.05, a: 0.36 + rand() * 0.13, r: 0.012 + rand() * 0.01 });
  const eyeU = 0.030, eyeA = 0.305;

  let o = 0;
  for (let py = 0; py < H; py++) {
    const v = py / (H - 1);
    const a = v <= 0.5 ? v : 1 - v;           // 0 belly midline .. 0.5 dorsal ridge
    const sideV = v <= 0.5 ? -1 : 1;          // which flank this is
    for (let px = 0; px < W; px++) {
      const u = px / W;
      const n = fbm(u * 420, v * 90);
      // ground tone by height on the body
      let col = a < 0.15 ? mix(M.belly, M.ground, smoothstep(0.06, 0.15, a))
        : mix(M.ground, M.back, smoothstep(0.15, 0.42, a));

      // ---- the pattern: the zigzag band and its saddles, the flank blotches ----
      let dark = 0, rim = 0;
      if (u > U0 - 0.01 && u < U1 + 0.01) {
        const bnd = bandAt(clamp(u, U0, U1));
        const wob = (nz(u * 520, v * 60) - 0.5) * 0.028 + (nz(u * 1400, v * 160) - 0.5) * 0.008;
        const dv = Math.abs(v - bnd.cv) + wob;
        const ends = smoothstep(U0 - 0.01, U0 + 0.01, u) * (1 - smoothstep(U1 - 0.01, U1 + 0.01, u));
        dark = smoothstep(bnd.hw + 0.008, bnd.hw - 0.005, dv) * ends;
        rim = smoothstep(bnd.hw + 0.03, bnd.hw + 0.006, dv) * (1 - dark) * ends;
      }
      for (const b of blots) {
        if (sideV !== b.side) continue;
        const du = (u - b.u) / b.rU, da = (a - b.a) / b.rA;
        const r = Math.sqrt(du * du + da * da) + (nz(u * 800, v * 70) - 0.5) * 0.35;
        dark = Math.max(dark, smoothstep(1.0, 0.78, r) * 0.85);
      }
      const saddleCol = mix(M.saddle, M.speck, 1 - smoothstep(0.1, 0.3, a)); // greyer low on the flank
      col = mix(col, M.edge, rim * 0.55);
      col = mix(col, saddleCol, dark);
      // belly speckling: dark flecks on the cream, thickest toward the flank
      if (a < 0.17) {
        const fleck = smoothstep(0.66, 0.74, nz(u * 1100, v * 420)) * (0.35 + 0.65 * smoothstep(0.02, 0.15, a));
        col = mix(col, M.speck, fleck * 0.75 * (1 - dark));
      }

      // ---- the head: u < ~0.078 ----
      if (u < 0.10) {
        const neck = smoothstep(0.070, 0.095, u);
        let head = mix(M.ground, M.back, smoothstep(0.2, 0.45, a));
        // a darker crown with a few blotches of its own
        head = mix(head, M.saddle, 0.35 * smoothstep(0.30, 0.42, a));
        for (const c of crown) {
          const r = Math.hypot((u - c.u) * 3.2, a - c.a) / c.r;
          head = mix(head, M.saddle, smoothstep(1.0, 0.7, r) * 0.8);
        }
        // pale lips with dark sutures between the labial scales, a pale throat
        const lip = smoothstep(0.14, 0.17, a) * (1 - smoothstep(0.215, 0.235, a));
        const throat = 1 - smoothstep(0.10, 0.15, a);
        const sut = smoothstep(0.35, 0.5, Math.abs(((u * 130) % 1) - 0.5)) ;
        head = mix(head, M.belly, Math.max(lip * (0.75 - 0.5 * (1 - sut)), throat * 0.9));
        // the postocular streak, eye to the angle of the jaw
        const t = clamp((u - eyeU) / (0.072 - eyeU), 0, 1);
        const streakA = eyeA - 0.075 * t;
        const streak = smoothstep(0.052, 0.036, Math.hypot((u - eyeU - 0.042 * t) * 0.6, (a - streakA) * 1.6)) * smoothstep(-0.02, 0.05, t);
        head = mix(head, M.saddle, streak * 0.9);
        // a dark ring where the eye sits
        const er = Math.hypot((u - eyeU) * 5.2, a - eyeA);
        head = mix(head, M.saddle, smoothstep(0.030, 0.020, er) * 0.6);
        col = mix(head, col, neck);
      }
      // the stub of a tail darkens to the tip
      col = mix(col, M.saddle, smoothstep(0.965, 0.995, u) * 0.6);

      // ---- keeled scales: a bright keel down each, sunken seams, per-scale grain ----
      const sx = u * W / CELL_U, sy = v * ROWS;
      const row = Math.floor(sy);
      const cx = sx + (row & 1) * 0.5;
      const cell = Math.floor(cx);
      const fx = cx - cell - 0.5, fy = sy - row - 0.5;
      const edge = Math.max(Math.abs(fx) * 0.9 + Math.abs(fy) * 1.1, Math.abs(fy) * 1.35);
      const seam = smoothstep(0.38, 0.5, edge);
      const keel = (1 - smoothstep(0.0, 0.13, Math.abs(fy))) * (1 - smoothstep(0.28, 0.46, Math.abs(fx)));
      const grainCell = nz(cell * 1.31 + 7.3, row * 2.17 + 3.1) - 0.5;
      const k = (1 + (n - 0.5) * 0.14 + grainCell * 0.12) * (1 - seam * 0.16) * (1 + keel * 0.10);
      d[o++] = clamp(col[0] * k, 0, 255);
      d[o++] = clamp(col[1] * k, 0, 255);
      d[o++] = clamp(col[2] * k, 0, 255);
      d[o++] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

// A tiling bump of keeled scales: each a low dome with a sharp ridge along
// it and a deep seam round it. 8 cells along by 6 around per tile, repeated
// to match the albedo's lattice.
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
      const keel = (1 - smoothstep(0.0, 0.12, Math.abs(fy))) * (1 - smoothstep(0.3, 0.48, Math.abs(fx)));
      const g = 118 + 38 * (1 - smoothstep(0.18, 0.5, dist)) + 52 * keel - 40 * smoothstep(0.40, 0.5, dist)
        + (nz(px * 0.9, py * 0.9) - 0.5) * 12;
      d[o++] = g; d[o++] = g; d[o++] = g; d[o++] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

// the eye: a coppery iris flecked dark, a black vertical slit of a pupil at
// u = 0.5 (the side the rig turns outward), a dark limbal ring at the poles
function paintEye(morph) {
  const M = MORPHS[morph] || MORPHS.brick;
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
      let col = mix(M.iris, [0x2a, 0x1c, 0x12], 0.22 + fl * 0.9);
      // the slit: tall and thin, a soft edge, widest at the equator
      const pw = 0.055 + 0.03 * (1 - Math.abs(v - 0.5) * 2);
      const slit = smoothstep(pw + 0.02, pw - 0.01, Math.abs(u - 0.5)) * smoothstep(0.92, 0.8, Math.abs(v - 0.5) * 2);
      col = mix(col, [0x06, 0x05, 0x06], slit);
      // the rim toward the poles and a darker back of the ball
      const rim = smoothstep(0.7, 0.98, Math.abs(v - 0.5) * 2);
      const back = smoothstep(0.32, 0.5, Math.abs(u - 0.5));
      col = mix(col, [0x1a, 0x12, 0x0e], Math.max(rim, back * 0.85));
      d[o++] = clamp(col[0], 0, 255); d[o++] = clamp(col[1], 0, 255); d[o++] = clamp(col[2], 0, 255); d[o++] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

// ---------------------------------------------------------------- materials
// Painted once per morph per session and shared (the textures are marked
// shared so no disposal sweep strips them; an island's boa is one of four).
const _mats = new Map();
let _bump = null;
export function boaMaterials(morph = 'brick') {
  let m = _mats.get(morph);
  if (m) return m;
  const map = new THREE.CanvasTexture(paintSkin(morph));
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
  }
  const eyeMap = new THREE.CanvasTexture(paintEye(morph));
  eyeMap.colorSpace = THREE.SRGBColorSpace;
  eyeMap.userData.shared = true;
  m = {
    body: new THREE.MeshPhysicalMaterial({
      map, bumpMap: _bump, bumpScale: 0.0024,
      roughness: 0.74, metalness: 0, clearcoat: 0.10, clearcoatRoughness: 0.75,
    }),
    eye: new THREE.MeshPhysicalMaterial({
      map: eyeMap, roughness: 0.1, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.06,
    }),
    tongue: new THREE.MeshStandardMaterial({ color: 0x2a1820, roughness: 0.55 }),
  };
  _mats.set(morph, m);
  return m;
}

// ------------------------------------------------------------------- the rig
// `size` scales the whole animal (1 is 0.8 m). Same driver as the krait:
// rig.update(trail, { amp, waves, phase, lift, tongue, girth }).
export function buildBoa(size = 1, morph = 'brick') {
  const spec = specFor(morph);
  return buildSnake(spec, size);
}
const _specs = new Map();
function specFor(morph) {
  let s = _specs.get(morph);
  if (s) return s;
  s = {
    name: 'groundboa', len: BOA_LEN, NS, NR,
    halfW, halfH, nTop: nTopC, nBot: nBotC, ampC, liftU: 0.22,
    mats: () => boaMaterials(morph),
    eye: { u: 0.030, r: 0.0032, ay: 0.42, az: 0.90, oriented: true },
    tongue: { len: 0.030, r: 0.0016, back: 0.002, drop: 0.2 },
    probeN: 96, extentU: 0.5,
  };
  _specs.set(morph, s);
  return s;
}

// how wide the trunk is at this size, for coils and clearances
export const boaWidth = (size = 1) => 2 * halfW(0.5) * BOA_LEN * size;

// The resting coil: a flat spiral the head walks inward from where it stands,
// entering on a tangent, each turn a body's width tighter than the last so
// the coils touch, the head ending at the centre where it rests up on them.
// `ground(x, z)` gives the belly's height; `R` is the half-height it lies at.
// Returns the points to push (or lay) and the coil's centre and radius.
export const boaCoilR0 = (size = 1) => 0.115 * size; // the coil's outer radius
export function boaCoil(x, z, yaw, size, ground, R, dir = 1) {
  const BW = boaWidth(size);
  const R0 = boaCoilR0(size), RMIN = 0.042 * size, k = (0.88 * BW) / (Math.PI * 2);
  const dirX = Math.cos(yaw), dirZ = -Math.sin(yaw);
  const px = -dirZ * dir, pz = dirX * dir;
  const cx = x + px * R0, cz = z + pz * R0;
  const th0 = Math.atan2(z - cz, x - cx);
  let th = th0, r = R0;
  const pts = [];
  for (let guard = 0; r > RMIN && guard < 4000; guard++) {
    th += (0.01 / r) * dir;
    r = R0 - k * Math.abs(th - th0);
    const qx = cx + Math.cos(th) * r, qz = cz + Math.sin(th) * r;
    pts.push({ x: qx, z: qz, y: ground(qx, qz) + R });
  }
  return { pts, cx, cz, r: R0 };
}
