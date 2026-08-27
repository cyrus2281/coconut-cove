// The olm: the blind salamander that lives in the cave pool. Everything about
// it is what a few million years of dark does to an amphibian — no pigment, so
// the skin is the pale pink of the blood under it; no eyes worth the name, just
// two dimples where they went under the skin; and external gills it never grew
// out of, three feathery fronds a side, carried like a red ruff behind the
// head. Two spindly pairs of legs it barely uses, and a paddle tail it does
// everything with.
//
// One group with named parts, because there is exactly one of them: the tail
// and the gills are posed on the CPU (see cave.js). Twenty centimetres nose to
// tail, so it reads as a small pale thing in black water, which is the point.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { tube } from './crab.js';

const flat = (g) => (g.index ? g.toNonIndexed() : g);

export const OLM_LEN = 0.21;

// Skin with no pigment in it: a warm translucent white that lets the blood
// show. Subsurface is out of reach here, so the look is carried by a very low
// roughness (wet), a warm colour, and a touch of emissive so it stays visible
// in water that is nearly black.
function olmSkin() {
  return new THREE.MeshStandardMaterial({
    color: 0xf0d9d2,
    roughness: 0.22,
    metalness: 0,
    emissive: 0x2a1416,
    emissiveIntensity: 0.35,
  });
}

function gillSkin() {
  return new THREE.MeshStandardMaterial({
    color: 0xc8514f,
    roughness: 0.35,
    emissive: 0x2a0a0c,
    emissiveIntensity: 0.5,
  });
}

// Loft elliptical rings along z into a body. Stations are [z, halfW, halfH, y].
function loft(stations, ring = 8) {
  const pos = [], idx = [], rows = [];
  for (const [z, w, h, y] of stations) {
    const row = [];
    for (let k = 0; k <= ring; k++) {
      const a = (k / ring) * Math.PI * 2 - Math.PI / 2;
      row.push(pos.length / 3);
      pos.push(Math.cos(a) * w, y + Math.sin(a) * h, z);
    }
    rows.push(row);
  }
  for (let i = 0; i < rows.length - 1; i++) {
    for (let k = 0; k < ring; k++) {
      idx.push(rows[i][k], rows[i + 1][k], rows[i][k + 1]);
      idx.push(rows[i][k + 1], rows[i + 1][k], rows[i + 1][k + 1]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// z runs tail (−) → snout (+). The trunk is near-cylindrical, which is what
// makes an olm read as an eel with legs rather than as a newt.
const BODY = [
  [-0.104, 0.0016, 0.0030, 0],   // the tail's trailing edge
  [-0.088, 0.0030, 0.0092, 0],   // the paddle, taller than it is wide
  [-0.068, 0.0044, 0.0104, 0],
  [-0.046, 0.0062, 0.0092, 0],
  [-0.022, 0.0084, 0.0084, 0],   // hips
  [0.006, 0.0092, 0.0088, 0],    // the trunk, barely tapering
  [0.030, 0.0090, 0.0086, 0],
  [0.050, 0.0084, 0.0082, 0],    // shoulders
  [0.066, 0.0078, 0.0066, 0.0004],
  [0.080, 0.0072, 0.0052, 0.0006], // the flat head
  [0.092, 0.0052, 0.0040, 0.0004],
  [0.102, 0.0026, 0.0026, 0],     // the blunt snout
];

// One gill frond: a stalk with a row of filaments off each side of it.
function frond(sign, i, rand) {
  const parts = [];
  const bx = 0.0062 * sign, by = 0.0026, bz = 0.052;
  const lean = 0.5 + i * 0.42;                    // they fan backward
  const len = 0.020 + (1 - Math.abs(i - 1) * 0.35) * 0.010;
  const tipX = bx + Math.cos(lean) * 0.006 * sign + 0.010 * sign;
  const tipY = by + 0.004 - i * 0.004;
  const tipZ = bz - Math.sin(lean) * len - 0.004;
  parts.push(tube(bx, by, bz, tipX, tipY, tipZ, 0.0018, 0.0011, 5));
  for (let k = 0; k < 5; k++) {
    const t = 0.25 + k * 0.18;
    const sx = bx + (tipX - bx) * t, sy = by + (tipY - by) * t, sz = bz + (tipZ - bz) * t;
    const out = 0.0055 + rand() * 0.0030;
    const up = (k % 2 ? 1 : -1) * (0.0030 + rand() * 0.0022);
    parts.push(tube(sx, sy, sz, sx + out * sign * 0.5, sy + up, sz - out, 0.0011, 0.0004, 4));
  }
  return mergeGeometries(parts.map(flat));
}

export function buildOlmMesh(rand = Math.random) {
  const g = new THREE.Group();
  const skin = olmSkin();
  const gills = gillSkin();

  const body = new THREE.Mesh(loft(BODY, 9), skin);
  g.add(body);

  // the paddle tail's fin, a low card standing on the last third
  {
    const fin = new THREE.Mesh(new THREE.PlaneGeometry(0.052, 0.020), skin);
    fin.rotation.y = Math.PI / 2;
    fin.position.set(0, 0.008, -0.076);
    fin.material.side = THREE.DoubleSide;
    g.add(fin);
  }

  // Two pairs of legs, three toes apiece. They are almost vestigial — an olm
  // swims, it does not walk — so they are short, tucked UNDER the body and
  // trailing back, not held out sideways like an eft's.
  const legParts = [];
  for (const side of [1, -1]) {
    for (const [hz, back] of [[0.044, -0.014], [-0.018, -0.014]]) {
      const hx = 0.0068 * side, hy = -0.0050;
      const kx = hx + 0.0042 * side, ky = hy - 0.0042, kz = hz + back * 0.5;
      const fx = kx + 0.0022 * side, fy = ky - 0.0040, fz = hz + back;
      legParts.push(tube(hx, hy, hz, kx, ky, kz, 0.0021, 0.0015, 4));
      legParts.push(tube(kx, ky, kz, fx, fy, fz, 0.0015, 0.0010, 4));
      for (let d = -1; d <= 1; d++) {
        legParts.push(tube(fx, fy, fz,
          fx + 0.0014 * side + d * 0.0012, fy - 0.0010, fz - 0.0028 + d * 0.0010,
          0.0008, 0.0004, 3));
      }
    }
  }
  const legs = new THREE.Mesh(mergeGeometries(legParts.map(flat)), skin);
  g.add(legs);

  // the gill ruff: three fronds a side, on their own pivot so they can flare
  const ruff = new THREE.Group();
  for (const side of [1, -1]) {
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(frond(side, i, rand), gills);
      ruff.add(m);
    }
  }
  g.add(ruff);

  // the eyes it does not use: two dimples under the skin, barely darker
  for (const side of [1, -1]) {
    const e = new THREE.Mesh(
      new THREE.SphereGeometry(0.0022, 6, 5),
      new THREE.MeshStandardMaterial({ color: 0xd8b8b4, roughness: 0.5 })
    );
    e.position.set(0.0040 * side, 0.0022, 0.084);
    e.scale.set(1, 0.7, 0.7);
    g.add(e);
  }

  return { group: g, body, ruff, skin, gills };
}
