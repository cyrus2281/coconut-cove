// Procedural coconut palms. Each tree: a curved, ring-scarred trunk, a crown
// of fronds where every individual leaflet is real geometry, a few dead
// hanging fronds, and a cluster of coconuts. Per-vertex flex/phase attributes
// drive wind sway in the vertex shader. All trees share three merged meshes
// (bark / leaves / husks) so the whole grove costs three draw calls.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { uniforms } from '../core/env.js';
import { subSeed } from '../core/seed.js';
import {
  islandHeight, shoreRadius, lagoonFreeboard, isSandyShore, beachAz, trailQuery,
} from './island.js';
import { ZONES } from './swash.js';
import { barkTexture, leafletTexture, huskTexture } from '../core/textures.js';

const UP = new THREE.Vector3(0, 1, 0);

// A growable typed store behind MeshData: the same verts that used to land
// in plain JS arrays one push at a time (~¾ of a million pushes for the
// grass alone) now land straight in the Float32Array the attribute will
// keep. `length` mirrors the element count so callers' emptiness checks
// (`!data.pos.length`) keep reading true.
class GrowArray {
  constructor(Type, cap) { this.a = new Type(cap); this.n = 0; }
  get length() { return this.n; }
  room(k) {
    if (this.n + k <= this.a.length) return;
    const b = new this.a.constructor(Math.max(this.a.length * 2, this.n + k));
    b.set(this.a.subarray(0, this.n));
    this.a = b;
  }
  out() { return this.a.length === this.n ? this.a : this.a.slice(0, this.n); }
}

export class MeshData {
  constructor() {
    this.pos = new GrowArray(Float32Array, 3 * 256);
    this.uv = new GrowArray(Float32Array, 2 * 256);
    this.col = new GrowArray(Float32Array, 3 * 256);
    this.flex = new GrowArray(Float32Array, 256);
    this.phase = new GrowArray(Float32Array, 256);
    this.idx = new GrowArray(Uint32Array, 6 * 256);
  }
  vert(p, u, v, tint, flex, phase) {
    const P = this.pos; P.room(3);
    P.a[P.n++] = p.x; P.a[P.n++] = p.y; P.a[P.n++] = p.z;
    const U = this.uv; U.room(2);
    U.a[U.n++] = u; U.a[U.n++] = v;
    const C = this.col; C.room(3);
    C.a[C.n++] = tint.r ?? tint[0]; C.a[C.n++] = tint.g ?? tint[1]; C.a[C.n++] = tint.b ?? tint[2];
    const F = this.flex; F.room(1); F.a[F.n++] = flex;
    const H = this.phase; H.room(1); H.a[H.n++] = phase;
    return P.n / 3 - 1;
  }
  quad(a, b, c, d) {
    const I = this.idx; I.room(6);
    I.a[I.n++] = a; I.a[I.n++] = b; I.a[I.n++] = c;
    I.a[I.n++] = b; I.a[I.n++] = d; I.a[I.n++] = c;
  }
  tri(a, b, c) {
    const I = this.idx; I.room(3);
    I.a[I.n++] = a; I.a[I.n++] = b; I.a[I.n++] = c;
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.out(), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(this.uv.out(), 2));
    g.setAttribute('color', new THREE.BufferAttribute(this.col.out(), 3));
    g.setAttribute('aFlex', new THREE.BufferAttribute(this.flex.out(), 1));
    g.setAttribute('aPhase', new THREE.BufferAttribute(this.phase.out(), 1));
    // index width picked the way setIndex(array) would have
    const IndexType = this.pos.n / 3 > 65536 ? Uint32Array : Uint16Array;
    const idx = new IndexType(this.idx.n);
    idx.set(this.idx.a.subarray(0, this.idx.n));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeVertexNormals();
    return g;
  }
}

// Adds wind sway driven by aFlex/aPhase to a standard material.
export function windify(mat, key) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uWindDir = uniforms.uWindDir;
    shader.uniforms.uWindAmp = uniforms.uWindAmp;
    shader.vertexShader = `
      uniform float uTime;
      uniform vec2 uWindDir;
      uniform float uWindAmp;
      attribute float aFlex;
      attribute float aPhase;
    ` + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      {
        float sway = sin(uTime * 1.05 + aPhase) + 0.55 * sin(uTime * 1.93 + aPhase * 1.37);
        vec3 woff = vec3(uWindDir.x, 0.0, uWindDir.y) * sway * 0.5 * aFlex * uWindAmp;
        woff.y -= abs(sway) * 0.1 * aFlex * uWindAmp;
        float flut = sin(uTime * 6.3 + aPhase * 7.3) * 0.02 * aFlex * aFlex * uWindAmp;
        transformed += woff * 0.3 + objectNormal * flut;
      }`
    );
  };
  mat.customProgramCacheKey = () => 'wind-' + key;
  return mat;
}

// ------------------------------------------------------------------ frond
export function buildFrond(leaf, opts) {
  const {
    origin, crownUp, azimuth, pitch, length, rand, tint,
    droopRate = 1.0, flexBase = 0.35, phase = 0, dead = false, floor = null,
  } = opts;

  // A frond droops hard toward its tip, which is right for one hanging off a
  // crown and wrong for one lying on the sand: the back half of that one
  // would sink out of sight. `floor(x, z)` gives the lowest a vertex may go,
  // so a fallen frond settles onto the ground and splays instead.
  const settle = floor
    ? (v) => { const gy = floor(v.x, v.z); if (v.y < gy) v.y = gy; return v; }
    : (v) => v;

  // frame around the crown axis
  const s1 = new THREE.Vector3().crossVectors(crownUp, new THREE.Vector3(0.31, 0.05, 0.95).normalize()).normalize();
  const s2 = new THREE.Vector3().crossVectors(crownUp, s1).normalize();
  const radial = s1.clone().multiplyScalar(Math.cos(azimuth)).addScaledVector(s2, Math.sin(azimuth));

  let dir = crownUp.clone().multiplyScalar(Math.cos(pitch)).addScaledVector(radial, Math.sin(pitch)).normalize();

  const STEPS = 14;
  const stepLen = length / STEPS;
  const pts = [origin.clone()];
  const dirs = [dir.clone()];
  const p = origin.clone();
  for (let i = 0; i < STEPS; i++) {
    const t = i / STEPS;
    // gravity droop accelerates toward the tip
    dir = dir.clone().addScaledVector(UP, -droopRate * (0.055 + 0.34 * t * t)).normalize();
    p.addScaledVector(dir, stepLen);
    pts.push(p.clone());
    dirs.push(dir.clone());
  }

  // rachis: tapered strip using the rib zone of the leaflet texture
  const rachisIdx = [];
  for (let i = 0; i <= STEPS; i++) {
    const t = i / STEPS;
    const T = dirs[i];
    const side = new THREE.Vector3().crossVectors(T, UP).normalize();
    if (side.lengthSq() < 0.1) side.set(1, 0, 0);
    const w = 0.055 * (1 - t * 0.8);
    const fl = flexBase * (0.45 + 0.85 * t);
    const a = leaf.vert(settle(pts[i].clone().addScaledVector(side, -w)), 0.46, t * 3, tint, fl, phase);
    const b = leaf.vert(settle(pts[i].clone().addScaledVector(side, w)), 0.54, t * 3, tint, fl, phase);
    rachisIdx.push([a, b]);
  }
  for (let i = 0; i < STEPS; i++) {
    leaf.quad(rachisIdx[i][0], rachisIdx[i][1], rachisIdx[i + 1][0], rachisIdx[i + 1][1]);
  }

  // leaflets: two rows of individually modeled leaves
  const N_LEAF = 30;
  for (let li = 2; li <= N_LEAF; li++) {
    const t = li / N_LEAF;
    const station = Math.min(Math.floor(t * STEPS), STEPS - 1);
    const frac = t * STEPS - station;
    const base = pts[station].clone().lerp(pts[station + 1], frac);
    const T = dirs[station].clone().lerp(dirs[station + 1], frac).normalize();
    const S = new THREE.Vector3().crossVectors(T, UP).normalize();
    if (S.lengthSq() < 0.1) S.set(1, 0, 0);
    const U = new THREE.Vector3().crossVectors(S, T).normalize();

    for (const sgn of [-1, 1]) {
      const spread = (1.18 - 0.42 * t) + (rand() - 0.5) * 0.24; // angle off the rachis
      const vFold = (dead ? 0.9 : 0.52) + (rand() - 0.5) * 0.2 + t * 0.25;
      let ldir = T.clone().multiplyScalar(Math.cos(spread)).addScaledVector(S, Math.sin(spread) * sgn);
      ldir = ldir.multiplyScalar(Math.cos(vFold)).addScaledVector(U, -Math.sin(vFold)).normalize();

      const llen = (0.34 + 0.66 * Math.sin(Math.PI * (0.10 + 0.82 * t))) * length * 0.30
        * (0.9 + rand() * 0.2);
      const lw = 0.043 * (0.75 + 0.5 * Math.sin(Math.PI * t)) * (dead ? 0.7 : 1);
      const droopLeaf = (dead ? 1.5 : 0.65) + rand() * 0.45;
      const lphase = phase + rand() * 2.4;

      // 4 cross-sections x 3 verts (edge / raised rib / edge) => creased blade
      const rows = [];
      const lp = base.clone();
      let ld = ldir.clone();
      const SEG = [0, 0.38, 0.72, 1.0];
      for (let si = 0; si < SEG.length; si++) {
        const s = SEG[si];
        if (si > 0) {
          const ds = SEG[si] - SEG[si - 1];
          ld = ld.clone().addScaledVector(UP, -droopLeaf * s * ds * 1.6).normalize();
          lp.addScaledVector(ld, llen * ds);
        }
        const wS = lw * Math.pow(1 - s, 0.55);
        const eS = new THREE.Vector3().crossVectors(ld, U).normalize();
        const fl = flexBase * (0.5 + 0.9 * t) + s * 0.4;
        const dip = wS * 0.5; // edges fold down from the rib
        const va = leaf.vert(settle(lp.clone().addScaledVector(eS, -wS).addScaledVector(U, -dip)), 0.02, s, tint, fl, lphase);
        const vb = leaf.vert(settle(lp.clone().addScaledVector(U, dip * 0.4)), 0.5, s, tint, fl, lphase);
        const vc = leaf.vert(settle(lp.clone().addScaledVector(eS, wS).addScaledVector(U, -dip)), 0.98, s, tint, fl, lphase);
        rows.push([va, vb, vc]);
      }
      for (let si = 0; si < rows.length - 1; si++) {
        leaf.quad(rows[si][0], rows[si][1], rows[si + 1][0], rows[si + 1][1]);
        leaf.quad(rows[si][1], rows[si][2], rows[si + 1][1], rows[si + 1][2]);
      }
    }
  }
}

// ------------------------------------------------------------------ tree
// Writes one palm into the three shared mesh buffers. The grove passes
// island coordinates and lets the height field find the ground; the
// /components viewer passes baseY directly to stand a tree on flat floor.
export function buildPalm(bark, leaf, husk, opts) {
  const { x, z, height, leanDir, leanAmount, seed, baseY: baseYOpt } = opts;
  const rand = mulberry32(seed);
  const baseY = baseYOpt ?? islandHeight(x, z) - 0.22;
  const base = new THREE.Vector3(x, baseY, z);
  const treePhase = rand() * Math.PI * 2;

  // --- trunk centerline ---
  const SEGS = 20, RADIAL = 9;
  const lean = new THREE.Vector3(leanDir.x, 0, leanDir.y).normalize();
  const pts = [], tangents = [];
  const wob = rand() * Math.PI * 2;
  for (let i = 0; i <= SEGS; i++) {
    const t = i / SEGS;
    const wiggle = Math.sin(t * Math.PI * 1.7 + wob) * 0.10 * (1 - t * 0.4);
    const side = new THREE.Vector3().crossVectors(lean, UP);
    pts.push(base.clone()
      .addScaledVector(UP, height * t)
      .addScaledVector(lean, leanAmount * Math.pow(t, 1.7))
      .addScaledVector(side, wiggle));
  }
  for (let i = 0; i <= SEGS; i++) {
    const a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, SEGS)];
    tangents.push(b.clone().sub(a).normalize());
  }

  const rings = [];
  for (let i = 0; i <= SEGS; i++) {
    const t = i / SEGS;
    const T = tangents[i];
    const s1 = new THREE.Vector3().crossVectors(T, new THREE.Vector3(0.2, 0.1, 0.97).normalize()).normalize();
    const s2 = new THREE.Vector3().crossVectors(T, s1).normalize();
    let r = 0.145 + 0.09 * Math.pow(1 - t, 2.4);
    if (t < 0.08) r += 0.09 * Math.pow((0.08 - t) / 0.08, 1.6); // root flare
    r *= 0.96 + rand() * 0.08;
    const fl = 0.16 * t * t;
    const row = [];
    for (let k = 0; k <= RADIAL; k++) {
      const a = (k / RADIAL) * Math.PI * 2;
      const pnt = pts[i].clone()
        .addScaledVector(s1, Math.cos(a) * r)
        .addScaledVector(s2, Math.sin(a) * r);
      row.push(bark.vert(pnt, k / RADIAL, (height * t) / 5.8, [1, 1, 1], fl, treePhase));
    }
    rings.push(row);
  }
  for (let i = 0; i < SEGS; i++) {
    for (let k = 0; k < RADIAL; k++) {
      bark.quad(rings[i][k], rings[i][k + 1], rings[i + 1][k], rings[i + 1][k + 1]);
    }
  }

  // --- crown ---
  const crown = pts[SEGS].clone();
  const crownUp = tangents[SEGS].clone().lerp(UP, 0.35).normalize();
  const frondCount = 14 + Math.floor(rand() * 3);
  const scale = height / 8;

  for (let j = 0; j < frondCount; j++) {
    const az = j * 2.399963 + rand() * 0.5;
    const pitchMix = (j * 0.618034 + rand() * 0.15) % 1;
    const pitch = 0.42 + 1.25 * pitchMix;
    const g = 0.85 + rand() * 0.3;
    const tint = [0.75 * g + pitchMix * 0.4, 0.95 * g, 0.55 * g];
    buildFrond(leaf, {
      origin: crown.clone().addScaledVector(crownUp, 0.05),
      crownUp, azimuth: az, pitch,
      length: (2.5 + rand() * 0.7) * scale,
      rand, tint,
      droopRate: 0.75 + pitchMix * 0.8 + rand() * 0.3,
      flexBase: 0.4, phase: treePhase + j * 0.7,
    });
  }
  // dead hanging fronds
  for (let j = 0; j < 2; j++) {
    buildFrond(leaf, {
      origin: crown.clone().addScaledVector(crownUp, -0.06),
      crownUp, azimuth: rand() * Math.PI * 2, pitch: 2.35 + rand() * 0.3,
      length: 2.0 * scale, rand,
      tint: [0.62, 0.45, 0.24],
      droopRate: 1.3, flexBase: 0.22, phase: treePhase + 9, dead: true,
    });
  }

  // --- coconuts ---
  const nutCount = 4 + Math.floor(rand() * 3);
  for (let j = 0; j < nutCount; j++) {
    const a = rand() * Math.PI * 2;
    const off = 0.16 + rand() * 0.16;
    const c = crown.clone()
      .addScaledVector(crownUp, -0.26 - rand() * 0.16)
      .add(new THREE.Vector3(Math.cos(a) * off, 0, Math.sin(a) * off));
    const tints = [[0.62, 0.66, 0.34], [0.72, 0.58, 0.34], [1.0, 0.92, 0.8]];
    addCoconut(husk, c, 0.15 + rand() * 0.04, tints[Math.floor(rand() * 3)], 0.3, treePhase, rand);
  }

  return { crown, base, height };
}

function addCoconut(husk, center, radius, tint, flex, phase, rand) {
  const sph = new THREE.SphereGeometry(radius, 12, 9);
  sph.scale(1, 0.94, 1);
  sph.rotateX(rand() * 0.8 - 0.4);
  sph.rotateZ(rand() * 0.8 - 0.4);
  const posA = sph.attributes.position, uvA = sph.attributes.uv;
  const map = [];
  for (let i = 0; i < posA.count; i++) {
    const p = new THREE.Vector3().fromBufferAttribute(posA, i).add(center);
    map.push(husk.vert(p, uvA.getX(i), uvA.getY(i), tint, flex, phase));
  }
  const index = sph.index.array;
  for (let i = 0; i < index.length; i += 3) {
    husk.tri(map[index[i]], map[index[i + 1]], map[index[i + 2]]);
  }
  sph.dispose();
}

// The grove's three materials: bark, leaflets, husks. One set dresses every
// palm on the island; the viewer builds its own set per specimen.
export function palmMaterials() {
  return {
    barkMat: windify(new THREE.MeshStandardMaterial({
      map: barkTexture(), roughness: 0.92, bumpMap: barkTexture(), bumpScale: 0.35,
    }), 'bark'),
    leafMat: windify(new THREE.MeshStandardMaterial({
      map: leafletTexture(), roughness: 0.55, side: THREE.DoubleSide, vertexColors: true,
    }), 'leaf'),
    huskMat: windify(new THREE.MeshStandardMaterial({
      map: huskTexture(), roughness: 0.85, vertexColors: true,
    }), 'husk'),
  };
}

// ------------------------------------------------------------------ grove
export function buildPalms() {
  // One island-spanning merged mesh per part meant one island-spanning
  // bounding sphere: the whole grove (~200k triangles of frond alone) was
  // submitted from every viewpoint, main pass and shadow pass alike. Trees
  // now write into a MeshData triple per 48m cell, chosen from a position
  // that is already decided when the tree is grown — no rand() is drawn by
  // the routing, so the grove is byte-identical, just split into meshes
  // that can actually cull.
  const cellData = new Map();
  const dataFor = (x, z) => {
    const key = Math.floor(x / 48) + ':' + Math.floor(z / 48);
    let d = cellData.get(key);
    if (!d) {
      d = { bark: new MeshData(), leaf: new MeshData(), husk: new MeshData() };
      cellData.set(key, d);
    }
    return d;
  };
  const rand = mulberry32(subSeed('palms'));

  // grow the grove from the seed: a hero palm leaning out over the water by
  // the spawn (surge) beach, a cluster beside it, a pair down the shore,
  // and a loner on the dunes. Offsets are in meters of coastline (the old
  // radian offsets were tuned to a 47m island; at this scale they'd be a
  // hundred meters of beach), and every anchor that drifts onto a cliff
  // sector redraws itself onto sand.
  const along = (az, meters) => az + meters / shoreRadius(az);
  const sandyOr = (az) => (isSandyShore(az) ? az : beachAz(rand, { margin: 0.15 }));
  const heroAz = ZONES[0].az + 0.08;
  const spots = [
    { az: heroAz, d: -3.2, height: 6.8 + rand() * 1.6, lean: 2.9 + rand() * 0.8, leanOut: true },
  ];
  const clusterAz = sandyOr(along(heroAz, -(14 + rand() * 10)));
  const nCluster = 3 + (rand() < 0.4 ? 1 : 0);
  for (let i = 0; i < nCluster; i++) {
    spots.push({
      az: along(clusterAz, (rand() - 0.5) * 20),
      d: -(8 + rand() * 9),
      height: 5.6 + rand() * 3.2,
      lean: 0.5 + rand() * 0.9,
    });
  }
  const pairAz = sandyOr(along(heroAz, 40 + rand() * 45));
  for (let i = 0; i < 2; i++) {
    spots.push({
      az: along(pairAz, i * (9 + rand() * 5)),
      d: -(9 + rand() * 6),
      height: 5.8 + rand() * 3.1,
      lean: 0.9 + rand() * 0.7,
    });
  }
  spots.push({
    az: sandyOr(along(pairAz, 28 + rand() * 20)),
    d: -(16 + rand() * 5),
    height: 6.4 + rand() * 1.4,
    lean: 0.4 + rand() * 0.4,
  });

  // a matched pair ~4.2m apart on its own stretch of beach: every island
  // gets somewhere to sling the hammock
  const hamPair = [];
  {
    const hamAz = sandyOr(along(pairAz, 60 + rand() * 50));
    const hamD = -(5.5 + rand() * 2);
    const hamR = Math.max(shoreRadius(hamAz) + hamD, 18);
    const half = 2.1 / hamR; // ~4.2m along the shore between the two trunks
    for (const s of [-1, 1]) {
      const spot = {
        az: hamAz + half * s,
        d: hamD,
        height: 5.9 + rand() * 1.6,
        lean: 0.45 + rand() * 0.5,
        pair: hamPair,
      };
      hamPair.push(spot);
      spots.push(spot);
    }
  }

  // walk a spot out of a pond or off the footpath, toward the beach
  const walkBack = (az, r0) => {
    let r = r0;
    for (let g = 0; g < 12; g++) {
      const x = Math.cos(az) * r, z = Math.sin(az) * r;
      const tq = trailQuery(x, z);
      if (lagoonFreeboard(x, z) >= 0.7 && (!tq || tq.d > 2.5)) break;
      r += 2.0;
    }
    return r;
  };

  const trees = [];
  const buildSpot = (s, i) => {
    const x = Math.cos(s.az) * s.r, z = Math.sin(s.az) * s.r;
    const leanA = s.leanOut
      ? Math.atan2(Math.sin(s.az), Math.cos(s.az))
      : rand() * Math.PI * 2;
    const leanDir = new THREE.Vector2(Math.cos(leanA), Math.sin(leanA));
    if (s.leanOut) leanDir.set(Math.cos(s.az), Math.sin(s.az)); // out toward the sea
    const d = dataFor(x, z);
    trees.push(buildPalm(d.bark, d.leaf, d.husk, {
      x, z, height: s.height, leanDir, leanAmount: s.lean, seed: subSeed('palm' + i),
    }));
  };
  for (const s of spots) {
    if (s.pair) continue; // the hammock pair moves as one, below
    s.r = walkBack(s.az, shoreRadius(s.az) + s.d);
  }
  // pair-aware walk-back: nudge both hammock trunks by the same amount so
  // their 4.2m spacing (the hammock guarantee) survives any pond dodge
  {
    const midAz = (hamPair[0].az + hamPair[1].az) / 2;
    const r0 = shoreRadius(midAz) + hamPair[0].d;
    const dr = walkBack(midAz, r0) - r0;
    for (const s of hamPair) s.r = shoreRadius(s.az) + s.d + dr;
  }
  for (let i = 0; i < spots.length; i++) buildSpot(spots[i], i);

  // fallen dead fronds on the sand
  for (let i = 0; i < 3; i++) {
    const t = trees[[1, 4, 3][i]];
    const a = rand() * Math.PI * 2;
    const gp = t.base.clone().add(new THREE.Vector3(Math.cos(a) * 3, 0, Math.sin(a) * 3));
    gp.y = islandHeight(gp.x, gp.z) + 0.1;
    buildFrond(dataFor(gp.x, gp.z).leaf, {
      origin: gp,
      crownUp: new THREE.Vector3(Math.cos(a + 1), 2.2, Math.sin(a + 1)).normalize(),
      azimuth: rand() * 6.28, pitch: 1.45,
      length: 2.2, rand,
      tint: [0.55, 0.4, 0.22],
      droopRate: 0.5, flexBase: 0.02, phase: 0, dead: true,
      floor: (fx, fz) => islandHeight(fx, fz) + 0.02,
    });
  }

  // extra clusters strewn along the other sandy stretches — six times the
  // coastline deserves more than one grove (own stream, so the original
  // grove's draws stay untouched)
  {
    const xr = mulberry32(subSeed('palmsExtra'));
    const nExtra = 2 + (xr() < 0.5 ? 1 : 0);
    const anchors = [ZONES[0].az];
    for (let c = 0; c < nExtra; c++) {
      const az0 = beachAz(xr, { avoid: anchors, sep: 0.5, margin: 0.15 });
      anchors.push(az0);
      const n = 2 + (xr() < 0.5 ? 1 : 0);
      for (let i = 0; i < n; i++) {
        const az = along(az0, (xr() - 0.5) * 24);
        const r = walkBack(az, shoreRadius(az) - (5 + xr() * 12));
        const leanA = xr() * Math.PI * 2;
        const px = Math.cos(az) * r, pz = Math.sin(az) * r;
        const d = dataFor(px, pz);
        trees.push(buildPalm(d.bark, d.leaf, d.husk, {
          x: px, z: pz,
          height: 5.4 + xr() * 3.4,
          leanDir: new THREE.Vector2(Math.cos(leanA), Math.sin(leanA)),
          leanAmount: 0.4 + xr() * 1.0,
          seed: subSeed('palm' + trees.length),
        }));
      }
    }
  }

  // (No baked fallen coconuts here: every nut on the ground is a live
  // physics nut from coconuts.js, so they're all kickable. Only the
  // clusters up in the crowns stay merged into the static husk mesh.)

  const { barkMat, leafMat, huskMat } = palmMaterials();

  const group = new THREE.Group();
  group.name = 'palms';
  // one mesh per part per occupied cell; the three materials stay shared,
  // so the whole grove still compiles the same three programs
  for (const d of cellData.values()) {
    for (const [data, mat] of [[d.bark, barkMat], [d.leaf, leafMat], [d.husk, huskMat]]) {
      if (!data.pos.length) continue;
      const mesh = new THREE.Mesh(data.build(), mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  }
  return { group, trees };
}
