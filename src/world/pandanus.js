// Pandanus tectorius, the screw pine: the signature tree of every Pacific
// strand, and the one the island's beaches were bare of. A tepee of stilted
// prop roots lifts a short, ring-scarred trunk clear of the sand; a few
// crooked, upturned branches each end in a rosette of long, stiff, saw-edged
// strap leaves set in three ranks that step round the stem as they climb —
// the spiral phyllotaxis that gives the tree its name; dead leaves hang in
// a tan skirt under the living crown; and the female trees carry a
// pineapple-like ball of wedge-shaped keys under it. Real range: the whole
// tropical Indo-Pacific shore, New Guinea included.
//
// Built the way the palms are: every tree is unique geometry grown from its
// own seed into per-48m-cell MeshData triples (bark / leaf / fruit), routed
// by coordinates that are already drawn, so the trees cull as meshes while
// the whole strand compiles three programs. Wind rides the shared aFlex /
// aPhase convention through palms.js's windify. Placement draws only from
// subSeed('pandanus') and subSeed('pandanus<n>'); it reads the island but
// never touches another stream.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';
import {
  islandHeight, shoreRadius, isSandyShore, beachAz, biomeAt, lagoonFreeboard,
  trailQuery, caveSkipsTerrain,
} from './island.js';
import { ZONES } from './swash.js';
import { MeshData, windify } from './palms.js';
import { figBase } from './fig.js';
import { wreckPos, rocks } from './scatter.js';
import {
  pandanusBarkTexture, pandanusLeafTexture, pandanusFruitTexture,
} from '../core/textures.js';

const UP = new THREE.Vector3(0, 1, 0);
const X = new THREE.Vector3(1, 0, 0);
const BARK_TILE = 0.55; // metres of trunk per bark repeat: 12 leaf scars a tile
const LEAF_COL = 0.48;  // one atlas column of the leaf map, minus a bleed margin

const lerp = (a, b, t) => a + (b - a) * t;

// ------------------------------------------------------------------- tube
// A tapering tube lofted along `pts` under a parallel-transported frame (no
// twist between rings, so the bark's scar helix runs true). Radius, flex and
// tint per ring; v advances with real arc length so the leaf scars keep their
// spacing on every branch (`tile` shrinks it for the roots, whose bark is
// wrinkled finer than the trunk's scars). Returns the ring rows it wrote.
const _tT = new THREE.Vector3(), _tN = new THREE.Vector3(), _tB = new THREE.Vector3();
const _tq = new THREE.Vector3();
function tube(data, pts, radii, around, o) {
  const { flex, tint, phase, uWrap = 1, v0 = 0, tile = BARK_TILE } = o;
  const perRing = Array.isArray(tint[0]);
  const rows = [];
  let v = v0;
  for (let i = 0; i < pts.length; i++) {
    _tT.subVectors(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)]).normalize();
    if (i === 0) {
      _tN.crossVectors(_tT, Math.abs(_tT.y) < 0.9 ? UP : X).normalize();
    } else {
      v += pts[i].distanceTo(pts[i - 1]) / tile;
      _tN.addScaledVector(_tT, -_tN.dot(_tT));
      if (_tN.lengthSq() < 1e-6) _tN.crossVectors(_tT, Math.abs(_tT.y) < 0.9 ? UP : X);
      _tN.normalize();
    }
    _tB.crossVectors(_tT, _tN).normalize();
    const r = radii[i], fl = flex[i], tn = perRing ? tint[i] : tint;
    const row = [];
    for (let k = 0; k <= around; k++) {
      const a = (k / around) * Math.PI * 2;
      _tq.copy(pts[i]).addScaledVector(_tN, Math.cos(a) * r).addScaledVector(_tB, Math.sin(a) * r);
      row.push(data.vert(_tq, (k / around) * uWrap, v, tn, fl, phase));
    }
    rows.push(row);
  }
  for (let i = 0; i < rows.length - 1; i++) {
    for (let k = 0; k < around; k++) {
      data.quad(rows[i][k], rows[i][k + 1], rows[i + 1][k], rows[i + 1][k + 1]);
    }
  }
  return rows;
}

// cubic bezier point
function bezier(out, p0, c1, c2, p1, t) {
  const s = 1 - t;
  out.copy(p0).multiplyScalar(s * s * s);
  out.addScaledVector(c1, 3 * s * s * t);
  out.addScaledVector(c2, 3 * s * t * t);
  out.addScaledVector(p1, t * t * t);
  return out;
}

// ------------------------------------------------------------------- leaf
// One strap leaf: a 7-row, 3-across ribbon folded into the pandanus M — keel
// dropped, edges lifted — that leaves its base stiff, arches out, droops
// under its own weight toward the tip and twists as it goes. `side` is the
// blade's width direction at the base (transported along it, so a hanging
// dead leaf keeps a face); `col` picks the atlas column (0 live, 1 dead).
const _lp = new THREE.Vector3(), _ld = new THREE.Vector3(), _lS = new THREE.Vector3();
const _lN = new THREE.Vector3(), _lv = new THREE.Vector3(), _lS2 = new THREE.Vector3();
function strapLeaf(leaf, o) {
  const {
    origin, dir, side, len, halfW, droop, twist, col, tint, flex0, flex1, phase,
  } = o;
  const ROWS = 7;
  _lp.copy(origin);
  _ld.copy(dir).normalize();
  _lS.copy(side).addScaledVector(_ld, -side.dot(_ld)).normalize();
  const u0 = col * 0.5 + 0.01;
  const rows = [];
  for (let i = 0; i <= ROWS; i++) {
    const t = i / ROWS;
    if (i > 0) {
      const dt = 1 / ROWS;
      // gravity bends the blade harder toward the tip
      _ld.addScaledVector(UP, -droop * (0.35 + 5.0 * t * t) * dt).normalize();
      _lp.addScaledVector(_ld, len * dt);
      _lS.addScaledVector(_ld, -_lS.dot(_ld)).normalize(); // transport the width
    }
    _lN.crossVectors(_lS, _ld).normalize();
    // the blade rolls about its own axis, more toward the tip
    const roll = twist * t * t;
    const cr = Math.cos(roll), sr = Math.sin(roll);
    _lS2.copy(_lS).multiplyScalar(cr).addScaledVector(_lN, sr);
    _lN.multiplyScalar(cr).addScaledVector(_lS, -sr);
    const w = halfW * (0.35 + 0.65 * (1 - t * t));
    const lift = w * 0.42; // edges rise off the keel: the M
    const fl = flex0 + (flex1 - flex0) * Math.pow(t, 1.6);
    const a = leaf.vert(_lv.copy(_lp).addScaledVector(_lS2, -w).addScaledVector(_lN, lift), u0, t, tint, fl, phase);
    const b = leaf.vert(_lv.copy(_lp).addScaledVector(_lN, -w * 0.12), u0 + LEAF_COL * 0.5, t, tint, fl, phase);
    const c = leaf.vert(_lv.copy(_lp).addScaledVector(_lS2, w).addScaledVector(_lN, lift), u0 + LEAF_COL, t, tint, fl, phase);
    rows.push([a, b, c]);
  }
  for (let i = 0; i < ROWS; i++) {
    leaf.quad(rows[i][0], rows[i][1], rows[i + 1][0], rows[i + 1][1]);
    leaf.quad(rows[i][1], rows[i][2], rows[i + 1][1], rows[i + 1][2]);
  }
}

// ------------------------------------------------------------------ fruit
// The syncarp: a ball of wedge-shaped keys (phalanges) packed on a Fibonacci
// sphere, each a six-sided frustum with a domed apex — fewer and shorter
// around the stalk. Ripeness is a vertex tint: green through orange to red
// at the exposed tips, brown-green down in the crevices.
const _kn = new THREE.Vector3(), _ke1 = new THREE.Vector3(), _ke2 = new THREE.Vector3();
const _kp = new THREE.Vector3();
function syncarp(fruit, center, R, toStalk, ripe, flex, phase, rand) {
  const N = 44 + Math.floor(rand() * 26);
  const rk = 0.5 * R * Math.sqrt((4 * Math.PI) / N) * 0.98;
  const hK = R * (0.24 + rand() * 0.08);
  const body = [lerp(0.50, 0.95, ripe), lerp(0.60, 0.52, ripe), lerp(0.30, 0.16, ripe)];
  const apex = [lerp(0.64, 1.0, ripe), lerp(0.70, 0.40, ripe), lerp(0.36, 0.12, ripe)];
  const crev = [0.40, 0.36, 0.20];
  const GA = Math.PI * (3 - Math.sqrt(5));
  const spin = rand() * Math.PI * 2;
  for (let j = 0; j < N; j++) {
    const y = 1 - (2 * (j + 0.5)) / N;
    const rr = Math.sqrt(Math.max(0, 1 - y * y));
    const th = GA * j + spin;
    _kn.set(Math.cos(th) * rr, y, Math.sin(th) * rr);
    const up = _kn.dot(toStalk);
    if (up > 0.93) continue; // the stalk's socket
    const kh = hK * (up > 0.65 ? 0.6 : 1) * (0.9 + rand() * 0.2);
    _ke1.crossVectors(_kn, Math.abs(_kn.y) < 0.9 ? UP : X).normalize();
    _ke2.crossVectors(_kn, _ke1);
    const rot = rand() * Math.PI * 2;
    const jit = 0.94 + rand() * 0.12;
    const bodyJ = [body[0] * jit, body[1] * jit, body[2] * jit];
    const apexJ = [apex[0] * jit, apex[1] * jit, apex[2] * jit];
    const base = [], top = [], cap = [];
    for (let k = 0; k < 6; k++) {
      const a = rot + (k * Math.PI) / 3;
      const ca = Math.cos(a), sa = Math.sin(a);
      _kp.copy(center).addScaledVector(_kn, R * 0.84)
        .addScaledVector(_ke1, ca * rk * 1.1).addScaledVector(_ke2, sa * rk * 1.1);
      base.push(fruit.vert(_kp, k / 6, 0.03, crev, flex, phase));
      _kp.copy(center).addScaledVector(_kn, R + kh)
        .addScaledVector(_ke1, ca * rk * 0.78).addScaledVector(_ke2, sa * rk * 0.78);
      top.push(fruit.vert(_kp, k / 6, 0.26, bodyJ, flex, phase));
      cap.push(fruit.vert(_kp, 0.5 + 0.44 * ca, 0.5 + 0.44 * sa, bodyJ, flex, phase));
    }
    _kp.copy(center).addScaledVector(_kn, R + kh + R * 0.07);
    const tip = fruit.vert(_kp, 0.5, 0.5, apexJ, flex, phase);
    for (let k = 0; k < 6; k++) {
      const k1 = (k + 1) % 6;
      fruit.quad(base[k], base[k1], top[k], top[k1]);
      fruit.tri(cap[k], cap[k1], tip);
    }
  }
}

// ------------------------------------------------------------------- tree
// Writes one pandanus into the three shared buffers. The strand passes
// island coordinates and lets the height field find the sand under every
// root; the /components viewer passes a flat `ground`.
export function buildPandanusTree(bark, leaf, fruit, opts) {
  const {
    x, z, height, leanDir, leanAmount, seed, female = false, ground = islandHeight,
  } = opts;
  const rand = mulberry32(seed);
  const phase = rand() * Math.PI * 2;
  const gy = ground(x, z);
  const scale = height / 5; // dimensions below are authored for a 5m tree
  const lean = new THREE.Vector3(leanDir.x, 0, leanDir.y).normalize();
  const side = new THREE.Vector3().crossVectors(lean, UP);
  const warm = rand();
  const bg = 0.9 + rand() * 0.2;
  const barkTint = [bg * (0.95 + warm * 0.09), bg * (0.96 + warm * 0.02), bg * (0.99 - warm * 0.09)];
  const rootTint = [barkTint[0] * 1.08, barkTint[1] * 1.06, barkTint[2] * 1.0];

  // --- the stilted trunk: a short bole standing in the air on its roots ---
  const lift = (0.45 + rand() * 0.5) * (0.8 + scale * 0.25);
  const trunkH = Math.max(0.9, (height - lift - 1.1) * (0.36 + rand() * 0.12));
  const r0 = 0.085 + 0.02 * scale + rand() * 0.02;
  const base = new THREE.Vector3(x, gy + lift, z);
  const wob = rand() * Math.PI * 2, wobA = 0.03 + rand() * 0.05;
  const trunkAt = (t) => base.clone()
    .addScaledVector(UP, trunkH * t)
    .addScaledVector(lean, leanAmount * Math.pow(Math.max(t, 0), 1.5))
    .addScaledVector(side, Math.sin(t * Math.PI * 1.4 + wob) * wobA * Math.max(t, 0));
  {
    const SEGS = 9;
    const pts = [trunkAt(-0.16), trunkAt(-0.09)];
    const radii = [r0 * 0.22, r0 * 0.72];
    const flex = [0, 0];
    for (let i = 0; i <= SEGS; i++) {
      const t = i / SEGS;
      pts.push(trunkAt(t));
      radii.push(r0 * (1 - 0.16 * t) * (0.97 + rand() * 0.06));
      flex.push(0.03 * t);
    }
    // domed over: the fork must never show a hollow from below
    pts.push(trunkAt(1.03), trunkAt(1.05));
    radii.push(r0 * 0.5, r0 * 0.05);
    flex.push(0.03, 0.03);
    tube(bark, pts, radii, 9, { flex, tint: barkTint, phase, v0: rand() });
  }

  // --- prop roots: the tepee, springing from the butt and the lower trunk,
  // spreading further the higher they leave it ---
  const nRoots = Math.round((9 + rand() * 8) * (0.75 + scale * 0.3));
  const rad = new THREE.Vector3();
  for (let i = 0; i < nRoots; i++) {
    const a = i * 2.399963 + rand() * 0.6;
    const tE = -0.12 + Math.pow(rand(), 1.5) * Math.min(0.5, 1.3 / trunkH);
    const cE = trunkAt(tE);
    rad.set(Math.cos(a), 0, Math.sin(a));
    const rE = r0 * (tE < 0 ? 0.75 : 1 - 0.16 * tE);
    const P0 = cE.clone().addScaledVector(rad, rE * 0.85);
    const yE = P0.y - gy;
    const d = 0.32 + rand() * 0.4 + yE * (0.28 + rand() * 0.3);
    const fa = a + (rand() - 0.5) * 0.5;
    const fx = x + Math.cos(fa) * d, fz = z + Math.sin(fa) * d;
    const P1 = new THREE.Vector3(fx, ground(fx, fz) - 0.08, fz);
    const L = P0.distanceTo(P1);
    // bowed a little outward on the way down
    const C = P0.clone().lerp(P1, 0.42).addScaledVector(rad, L * (0.06 + rand() * 0.1)).addScaledVector(UP, L * 0.04);
    const rr = (0.021 + rand() * 0.018) * (0.8 + scale * 0.25);
    const N = 7, pts = [], radii = [], flex = [];
    for (let k = 0; k <= N; k++) {
      const t = k / N, s = 1 - t;
      pts.push(P0.clone().multiplyScalar(s * s).addScaledVector(C, 2 * s * t).addScaledVector(P1, t * t));
      radii.push(rr * (k === 0 ? 1.35 : 1.02 - 0.2 * t) * (0.96 + rand() * 0.08));
      flex.push(0);
    }
    tube(bark, pts, radii, 6, { flex, tint: rootTint, phase, v0: rand(), tile: BARK_TILE * 0.5 });
  }
  // aerial roots still on their way down, blunt pale caps a hand off the sand
  const nAir = rand() < 0.65 ? 1 + Math.floor(rand() * 2) : 0;
  for (let i = 0; i < nAir; i++) {
    const a = rand() * Math.PI * 2;
    const tE = 0.3 + rand() * 0.45;
    const cE = trunkAt(tE);
    rad.set(Math.cos(a), 0, Math.sin(a));
    const P0 = cE.clone().addScaledVector(rad, r0 * (1 - 0.16 * tE) * 0.85);
    const yE = P0.y - gy;
    const L = yE - (0.15 + rand() * 0.45);
    if (L < 0.35) continue;
    const D = rad.clone().multiplyScalar(0.45 + rand() * 0.3).addScaledVector(UP, -1).normalize();
    const P1 = P0.clone().addScaledVector(D, L);
    const C = P0.clone().lerp(P1, 0.5).addScaledVector(rad, L * 0.08);
    const rr = (0.02 + rand() * 0.014) * (0.8 + scale * 0.25);
    const N = 6, pts = [], radii = [], flex = [], tint = [];
    const capTint = [rootTint[0] * 1.22, rootTint[1] * 1.2, rootTint[2] * 1.14];
    for (let k = 0; k <= N; k++) {
      const t = k / N, s = 1 - t;
      pts.push(P0.clone().multiplyScalar(s * s).addScaledVector(C, 2 * s * t).addScaledVector(P1, t * t));
      radii.push(rr * (k === 0 ? 1.35 : 1.0 - 0.15 * t));
      flex.push(0.01 * t);
      tint.push(t > 0.8 ? capTint : rootTint);
    }
    pts.push(P1.clone().addScaledVector(D, rr * 0.7));
    radii.push(rr * 0.12); flex.push(0.01); tint.push(capTint);
    tube(bark, pts, radii, 6, { flex, tint, phase, v0: rand(), tile: BARK_TILE * 0.5 });
  }

  // --- crooked branches, each turning up to end in a head ---
  const forkP = trunkAt(1);
  const forkT = trunkAt(1).sub(trunkAt(0.88)).normalize();
  const heads = [];
  const nPrimary = height < 3.9 ? (rand() < 0.35 ? 1 : 2) : 2 + (rand() < 0.55 ? 1 : 0);
  const secondary = height > 4.4 && rand() < 0.7;
  const zone = Math.max(0.7, height - lift - trunkH - 1.0);
  const spin0 = rand() * Math.PI * 2;
  const branch = (P0, T0, r, L, tilt, az, flex0, depth) => {
    rad.set(Math.cos(az), 0, Math.sin(az));
    const D0 = T0.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(rad, Math.sin(tilt)).normalize();
    const Dend = D0.clone().multiplyScalar(0.35).addScaledVector(UP, 0.65).normalize();
    const kink = new THREE.Vector3().crossVectors(D0, UP).multiplyScalar((rand() - 0.5) * L * 0.35);
    const C1 = P0.clone().addScaledVector(D0, L * 0.4);
    const C2 = P0.clone().addScaledVector(D0, L * 0.5).addScaledVector(Dend, L * 0.22).add(kink);
    const P1 = C2.clone().addScaledVector(Dend, L * 0.32);
    const N = 6, pts = [], radii = [], flex = [];
    for (let k = 0; k <= N; k++) {
      const t = k / N;
      pts.push(bezier(new THREE.Vector3(), P0, C1, C2, P1, t));
      radii.push(r * (k === N ? 1.18 : 1 - 0.1 * t) * (0.97 + rand() * 0.06));
      flex.push(flex0 + 0.05 * t);
    }
    tube(bark, pts, radii, 7, { flex, tint: barkTint, phase, v0: rand() });
    const Tend = P1.clone().sub(pts[N - 1]).normalize();
    if (depth === 0 && secondary) {
      for (let j = 0; j < 2; j++) {
        branch(P1, Tend, r * 0.82, L * (0.6 + rand() * 0.2), 0.35 + rand() * 0.3,
          az + (j ? 1 : -1) * (0.9 + rand() * 0.7), flex0 + 0.04, 1);
      }
    } else {
      heads.push({ P: P1, A: Tend.multiplyScalar(0.55).addScaledVector(UP, 0.45).normalize(), r: r * 1.18, az });
    }
  };
  const L1 = zone * (secondary ? 0.62 : 1.0) * (0.95 + rand() * 0.3);
  for (let j = 0; j < nPrimary; j++) {
    const az = spin0 + (j * Math.PI * 2) / nPrimary + (rand() - 0.5) * 0.6;
    const tilt = nPrimary === 1 ? 0.15 + rand() * 0.2 : 0.55 + rand() * 0.45;
    branch(forkP, forkT, r0 * 0.84 * (0.72 + rand() * 0.1), L1 * (0.85 + rand() * 0.3), tilt, az, 0.03, 0);
  }

  // --- the heads: a stem sheathed in leaf bases, the living rosette climbing
  // it in three spiralling ranks, the dead skirt below, a fruit under it ---
  const ripe = Math.pow(rand(), 0.8);
  const crown = new THREE.Vector3();
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  const origin = new THREE.Vector3(), dir = new THREE.Vector3(), lside = new THREE.Vector3();
  const stemTint = [barkTint[0] * 0.9, barkTint[1] * 0.98, barkTint[2] * 0.82];
  let anyFruit = false;
  heads.forEach((hd, hi) => {
    const { P, A, r } = hd;
    crown.add(P);
    const hPhase = phase + hi * 0.9;
    const stemL = 0.42 * (0.85 + scale * 0.2);
    tube(bark, [
      P.clone(), P.clone().addScaledVector(A, stemL * 0.5),
      P.clone().addScaledVector(A, stemL), P.clone().addScaledVector(A, stemL + 0.04),
    ], [r, r * 1.06, r * 0.95, r * 0.18], 7, {
      flex: [0.08, 0.09, 0.1, 0.1], tint: stemTint, phase: hPhase, v0: rand(),
    });
    e1.crossVectors(A, Math.abs(A.y) < 0.9 ? UP : X).normalize();
    e2.crossVectors(A, e1);

    const N = 30 + Math.floor(rand() * 10);
    const twist = 0.13 + rand() * 0.1; // the screw: each rank steps on as it climbs
    const th0 = rand() * Math.PI * 2;
    const lenK = (1.0 + rand() * 0.3) * (0.8 + scale * 0.25);
    const halfW = 0.031 + rand() * 0.008; // real leaves run 5–7cm across
    const leafAt = (th, s, pitch, len, droop, tw, col, tint, fl0, fl1, rOff) => {
      rad.copy(e1).multiplyScalar(Math.cos(th)).addScaledVector(e2, Math.sin(th));
      origin.copy(P).addScaledVector(A, s).addScaledVector(rad, r * rOff);
      dir.copy(A).multiplyScalar(Math.cos(pitch)).addScaledVector(rad, Math.sin(pitch));
      lside.crossVectors(rad, A).normalize();
      strapLeaf(leaf, {
        origin, dir, side: lside, len, halfW: halfW * (col ? 0.9 : 1), droop, twist: tw, col, tint,
        flex0: fl0, flex1: fl1, phase: hPhase + rand() * 1.4,
      });
    };
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1); // 0 oldest and lowest → 1 the young centre
      const age = 1 - u;
      const th = th0 + i * (2.0943951 + twist);
      const s = 0.04 + (stemL - 0.06) * u;
      const pitch = 1.32 - 1.1 * Math.pow(u, 1.25) + (rand() - 0.5) * 0.14;
      const len = lenK * (0.85 + 0.35 * Math.pow(age, 0.6)) * (0.92 + rand() * 0.16);
      const droop = (0.25 + 0.9 * age) * (0.85 + rand() * 0.3);
      const tw = (rand() < 0.5 ? -1 : 1) * (0.3 + rand() * 0.9);
      const g = 0.9 + rand() * 0.2;
      leafAt(th, s, pitch, len, droop, tw, 0,
        [g * (1 + 0.14 * age), g * (1 - 0.03 * age), g * (0.92 - 0.06 * age)], 0.07, 0.48, 1.12 * (0.9 + 0.1 * age));
    }
    // the dead skirt: the spiral carried on below the living leaves
    const nDead = 7 + Math.floor(rand() * 7);
    for (let i = 0; i < nDead; i++) {
      const th = th0 - (i + 1) * (2.0943951 + twist) + (rand() - 0.5) * 0.3;
      const g = 0.85 + rand() * 0.2;
      leafAt(th, -0.02 - rand() * 0.1, 2.45 + rand() * 0.5, lenK * (0.6 + rand() * 0.35),
        0.3 + rand() * 0.3, (rand() - 0.5) * 1.6, 1, [g, g, g], 0.04, 0.26, 1.08);
    }
    // the syncarp, hung under the leaves on a short stout stalk
    if (female && (rand() < 0.62 || (hi === heads.length - 1 && !anyFruit))) {
      anyFruit = true;
      rad.set(Math.cos(hd.az), 0, Math.sin(hd.az));
      const sd = rad.clone().multiplyScalar(0.35).addScaledVector(UP, -0.85).addScaledVector(A, -0.15).normalize();
      const stalkL = (0.16 + rand() * 0.12) * (0.85 + scale * 0.2);
      const S0 = P.clone().addScaledVector(A, 0.02).addScaledVector(rad, r * 0.9);
      const S1 = S0.clone().addScaledVector(sd, stalkL);
      const sr = 0.014 * (0.85 + scale * 0.2);
      tube(bark, [S0, S0.clone().lerp(S1, 0.5), S1], [sr, sr * 0.95, sr * 0.9], 5, {
        flex: [0.08, 0.1, 0.12], tint: [0.72, 0.78, 0.56], phase: hPhase, v0: rand(),
      });
      const R = (0.075 + rand() * 0.035) * (0.85 + scale * 0.2);
      const center = S1.clone().addScaledVector(sd, R * 0.92);
      syncarp(fruit, center, R, sd.clone().negate(), ripe, 0.12, hPhase, rand);
    }
  });
  if (heads.length) crown.multiplyScalar(1 / heads.length);

  return {
    base: new THREE.Vector3(x, gy, z), crown, height, lift, female,
    heads: heads.map((h) => h.P.clone()),
  };
}

// The strand's three materials — bark (trunk, roots, branches, stems,
// stalks), the leaf atlas, and the fruit skin. One set dresses every tree on
// the island; the viewer builds its own per specimen.
export function pandanusMaterials() {
  const bark = pandanusBarkTexture();
  const leaf = pandanusLeafTexture();
  return {
    barkMat: windify(new THREE.MeshStandardMaterial({
      map: bark.map, normalMap: bark.normalMap, normalScale: new THREE.Vector2(0.9, 0.9),
      roughness: 0.92, vertexColors: true,
    }), 'pandbark'),
    leafMat: windify(new THREE.MeshStandardMaterial({
      map: leaf.map, normalMap: leaf.normalMap, normalScale: new THREE.Vector2(0.7, 0.7),
      alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.5, vertexColors: true,
    }), 'pandleaf'),
    fruitMat: windify(new THREE.MeshStandardMaterial({
      map: pandanusFruitTexture(), roughness: 0.6, vertexColors: true,
    }), 'pandfruit'),
  };
}

// ----------------------------------------------------------------- strand
// The beach hinterland: the back of the sandy aprons and the dune crests
// where the sand thins into scrub — 16 to 50m back from the water, above
// the swash, the turtles' nests and the campfire's band — singly and in
// small stands, the front trees leaning seaward. Draws only from its own
// streams; everything it reads (the palms, the wreck, the boulders, the
// fig, the trail, the pond) was already decided.
export function buildPandanus(palmTrees = []) {
  const rand = mulberry32(subSeed('pandanus'));
  const cellData = new Map();
  const dataFor = (x, z) => {
    const key = Math.floor(x / 48) + ':' + Math.floor(z / 48);
    let d = cellData.get(key);
    if (!d) {
      d = { bark: new MeshData(), leaf: new MeshData(), fruit: new MeshData() };
      cellData.set(key, d);
    }
    return d;
  };

  const fig = figBase();
  const wreck = wreckPos();
  const boulders = rocks();
  const spawnAz = ZONES[0].az + 0.08;
  const spawnR = shoreRadius(spawnAz) - 7.5;
  const spawn = { x: Math.cos(spawnAz) * spawnR, z: Math.sin(spawnAz) * spawnR };
  const along = (az, m) => az + m / shoreRadius(az);
  const placed = [];

  // -Infinity where a tree may not stand; otherwise higher for the sand/scrub
  // ecotone and for a dune crest over its surroundings
  const score = (x, z) => {
    const az = Math.atan2(z, x);
    if (!isSandyShore(az)) return -Infinity;
    const t = shoreRadius(az) - Math.hypot(x, z);
    if (t < 16 || t > 50) return -Infinity;
    const bio = biomeAt(x, z);
    if (bio.h < 2.9 || bio.h > 9.5) return -Infinity;
    if (bio.w.sand < 0.3 || bio.w.rock > 0.2 || bio.w.trail > 0.02) return -Infinity;
    if (bio.slopeY < 0.86) return -Infinity;
    if (lagoonFreeboard(x, z) < 1.0) return -Infinity;
    if (caveSkipsTerrain(x, z)) return -Infinity;
    const tq = trailQuery(x, z);
    if (tq && tq.d < 3.5) return -Infinity;
    if (fig && Math.hypot(x - fig.x, z - fig.z) < 9) return -Infinity;
    if (wreck && Math.hypot(x - wreck.x, z - wreck.z) < 6) return -Infinity;
    if (Math.hypot(x - spawn.x, z - spawn.z) < 7) return -Infinity;
    for (const b of boulders) if (Math.hypot(x - b.x, z - b.z) < b.size * 2 + 1.5) return -Infinity;
    for (const p of palmTrees) if (Math.hypot(x - p.base.x, z - p.base.z) < 4.5) return -Infinity;
    for (const p of placed) if (Math.hypot(x - p.x, z - p.z) < 2.8) return -Infinity;
    const relief = bio.h - 0.25 * (islandHeight(x + 5, z) + islandHeight(x - 5, z)
      + islandHeight(x, z + 5) + islandHeight(x, z - 5));
    return -Math.abs(bio.w.sand - 0.7) * 1.5 + Math.max(-0.6, Math.min(0.6, relief));
  };

  const trees = [];
  const nStands = 5 + Math.floor(rand() * 3);
  const anchors = [];
  for (let c = 0; c < nStands; c++) {
    const az0 = beachAz(rand, { avoid: anchors, sep: 0.4, margin: 0.1 });
    anchors.push(az0);
    const n = 1 + Math.floor(rand() * 3) + (rand() < 0.3 ? 1 : 0);
    const back = 22 + rand() * 18; // this stand's own line back from the water
    for (let i = 0; i < n; i++) {
      let best = null, bestS = -Infinity;
      for (let k = 0; k < 12; k++) {
        const az = along(az0, (rand() - 0.5) * 18);
        const t = back + (rand() - 0.5) * 12;
        const r = shoreRadius(az) - t;
        const x = Math.cos(az) * r, z = Math.sin(az) * r;
        const s = score(x, z);
        if (s > bestS) { bestS = s; best = { x, z, az, t }; }
      }
      if (bestS === -Infinity) continue;
      placed.push(best);
      // seaward lean, harder on the trees nearest the water
      const leanAmount = 0.15 + rand() * 0.55 + Math.max(0, 34 - best.t) * 0.02;
      const leanA = best.az + (rand() - 0.5) * 1.0;
      const female = rand() < 0.5;
      const d = dataFor(best.x, best.z);
      trees.push(buildPandanusTree(d.bark, d.leaf, d.fruit, {
        x: best.x, z: best.z, height: 3.2 + rand() * 2.4,
        leanDir: new THREE.Vector2(Math.cos(leanA), Math.sin(leanA)), leanAmount,
        female, seed: subSeed('pandanus' + trees.length),
      }));
    }
  }

  const { barkMat, leafMat, fruitMat } = pandanusMaterials();
  const group = new THREE.Group();
  group.name = 'pandanus';
  // one mesh per part per occupied cell; the three materials stay shared,
  // so the whole strand still compiles three programs
  for (const d of cellData.values()) {
    for (const [data, mat] of [[d.bark, barkMat], [d.leaf, leafMat], [d.fruit, fruitMat]]) {
      if (!data.pos.length) continue;
      const mesh = new THREE.Mesh(data.build(), mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  }
  return { group, trees };
}
