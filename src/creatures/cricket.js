// The cave cricket, built like it would photograph: a camel cricket
// (Rhaphidophoridae), which is not the meadow insect the word suggests but a
// humpbacked, wingless, honey-glazed thing the size of a thumbnail. The body
// is one continuous arch — the smooth saddle of the pronotum rising over the
// tucked-down head, then eight overlapping abdominal plates telescoping down
// to the tip. The hind legs are the silhouette: drumstick femora cocked up
// over the back, knees above the hump, shins twice as long dropping to the
// rock behind it. And the antennae, longer than everything else put together,
// because in the dark they are the animal's entire idea of the world.
//
// One instanced geometry for the whole colony, every part merged onto one
// painted atlas, so a wall of forty is a single draw call. The antennae (and,
// faintly, the palps) sweep in the vertex shader off a per-instance phase —
// the butterfly-wing trick — and a per-instance tint keys each bug a shade
// lighter or darker so the wall never reads as a print of one cricket.
//
// cave.js owns the perch-and-scatter brain; the /components viewer poses the
// same asset from buttons. Nothing here draws from the seeded stream except
// the per-instance phase/rate pair — exactly two draws per instance, the same
// two the first cricket drew, so every placement decided after this call
// still lands where it always did.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../core/rng.js';
import { uniforms } from '../core/env.js';

export const CRICKET_LEN = 0.026; // body, metres

// ------------------------------------------------------------------ the atlas
// One 512² canvas, five cells. u/v rects as [u0, v0, u1, v1]; every part maps
// its UVs into one of them.
const UV = {
  body: [0.00, 0.50, 1.00, 1.00],  // u: collar → abdomen tip, v: belly → spine
  head: [0.00, 0.25, 0.34, 0.50],  // the face, painted straight on
  leg: [0.34, 0.25, 1.00, 0.50],   // u: base → claw, for the thin legs
  femur: [0.25, 0.00, 1.00, 0.25], // u: hip → knee, the hind drumstick
  plain: [0.00, 0.00, 0.25, 0.25], // antennae, palps, cerci, spurs
};
const GUTTER = 0.008; // keep clear of cell seams or the filter bleeds across
const uvIn = (rect, u, v) => [
  rect[0] + GUTTER + (rect[2] - rect[0] - GUTTER * 2) * u,
  rect[1] + GUTTER + (rect[3] - rect[1] - GUTTER * 2) * v,
];

// Paint the colour and bump canvases. Everything is keyed off one fixed local
// seed — the paint never touches the world's seeded stream.
function cricketAtlas() {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const b = document.createElement('canvas');
  b.width = b.height = S;
  const bctx = b.getContext('2d');
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, S, S);
  const rand = mulberry32(28281);

  // paint one cell in 0..1 local coords, on both canvases at once. Canvas y
  // runs down while v runs up, so local y = 0 is the cell's v1 edge.
  const cell = (rect, draw) => {
    for (const cc of [ctx, bctx]) {
      const [u0, v0, u1, v1] = rect;
      const x = u0 * S, y = (1 - v1) * S, w = (u1 - u0) * S, h = (v1 - v0) * S;
      cc.save();
      cc.beginPath();
      cc.rect(x, y, w, h);
      cc.clip();
      cc.translate(x, y);
      cc.scale(w, h);
    }
    draw(ctx, bctx);
    ctx.restore();
    bctx.restore();
  };

  // -------------------------------------------------------------- the trunk
  // Local x: collar (0) → abdomen tip (1). Local y: spine (0) → belly (1).
  cell(UV.body, (g, bg) => {
    // base chitin: dark toffee on the spine, honey down the flanks, pale
    // waxy amber under the belly — the whole animal is backlit tea
    const base = g.createLinearGradient(0, 0, 0, 1);
    base.addColorStop(0, '#5d3c1e');
    base.addColorStop(0.30, '#8a5c2c');
    base.addColorStop(0.62, '#b0813f');
    base.addColorStop(1, '#d8bb80');
    g.fillStyle = base;
    g.fillRect(0, 0, 1, 1);

    // the pronotum: x 0..0.36, a smooth polished saddle. Slightly darker
    // than the abdomen, with a pale rolled rim at its rear edge.
    const pro = g.createLinearGradient(0, 0, 0.36, 0);
    pro.addColorStop(0, 'rgba(56,32,12,0.55)');
    pro.addColorStop(0.55, 'rgba(74,44,16,0.30)');
    pro.addColorStop(1, 'rgba(40,24,10,0.42)');
    g.fillStyle = pro;
    g.fillRect(0, 0, 0.36, 0.80);
    g.fillStyle = 'rgba(226,196,138,0.34)'; // the rim highlight
    g.fillRect(0.345, 0, 0.022, 0.72);
    bg.fillStyle = 'rgba(212,212,212,0.6)';
    bg.fillRect(0.345, 0, 0.022, 0.72);

    // the tergites: seven plates from behind the pronotum to the tip, each
    // one a darker leading edge and a lighter trailing sliver where the
    // plate behind slides under it. They chevron toward the tail.
    for (let i = 0; i < 7; i++) {
      const x0 = 0.38 + i * 0.088;
      const lean = 0.012 + i * 0.004;
      const edge = (off, wdt, col, bcol) => {
        g.fillStyle = col;
        g.beginPath();
        g.moveTo(x0 + off, 0);
        g.quadraticCurveTo(x0 + off + lean, 0.42, x0 + off, 0.86);
        g.lineTo(x0 + off + wdt, 0.86);
        g.quadraticCurveTo(x0 + off + wdt + lean, 0.42, x0 + off + wdt, 0);
        g.closePath();
        g.fill();
        if (bcol) {
          bg.fillStyle = bcol;
          bg.beginPath();
          bg.moveTo(x0 + off, 0);
          bg.quadraticCurveTo(x0 + off + lean, 0.42, x0 + off, 0.86);
          bg.lineTo(x0 + off + wdt, 0.86);
          bg.quadraticCurveTo(x0 + off + wdt + lean, 0.42, x0 + off + wdt, 0);
          bg.closePath();
          bg.fill();
        }
      };
      edge(0, 0.030, `rgba(42,24,9,${0.24 + rand() * 0.10})`, 'rgba(58,58,58,0.8)');
      edge(0.030, 0.012, 'rgba(232,200,142,0.15)', 'rgba(196,196,196,0.7)');
      // a spiracle low on the flank of each segment
      g.fillStyle = 'rgba(30,17,7,0.5)';
      g.beginPath();
      g.ellipse(x0 + 0.05, 0.66, 0.006, 0.010, 0, 0, Math.PI * 2);
      g.fill();
    }
    // the tip goes plainly dark — bands wrapped onto the cone of the tail
    // end read as a circus tent
    const tipg = g.createLinearGradient(0.94, 0, 1, 0);
    tipg.addColorStop(0, 'rgba(52,32,13,0)');
    tipg.addColorStop(1, 'rgba(52,32,13,0.7)');
    g.fillStyle = tipg;
    g.fillRect(0.94, 0, 0.06, 1);

    // mottle drawn OVER the plates: stains and wear breaking every clean
    // line — a striped bug is a toy, a stained one is an animal
    for (let i = 0; i < 90; i++) {
      const x = rand(), y = Math.pow(rand(), 1.4) * 0.72, r = 0.015 + rand() * 0.06;
      const m = g.createRadialGradient(x, y, 0, x, y, r);
      const dark = rand() < 0.62;
      m.addColorStop(0, dark
        ? `rgba(48,28,10,${0.10 + rand() * 0.16})`
        : `rgba(214,178,120,${0.08 + rand() * 0.12})`);
      m.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = m;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // fine granular chitin, echoed in the bump
    for (let i = 0; i < 2200; i++) {
      const x = rand(), y = rand();
      g.fillStyle = rand() < 0.5
        ? `rgba(38,22,9,${0.05 + rand() * 0.08})`
        : `rgba(238,212,160,${0.04 + rand() * 0.08})`;
      g.fillRect(x, y, 0.003, 0.003);
      bg.fillStyle = rand() < 0.5 ? 'rgba(96,96,96,0.35)' : 'rgba(180,180,180,0.35)';
      bg.fillRect(x, y, 0.003, 0.003);
    }
    // the sheen: a long pale streak just off the spine, where a wet hump
    // catches whatever light there is
    const sh = g.createLinearGradient(0, 0.04, 0, 0.30);
    sh.addColorStop(0, 'rgba(255,236,196,0.16)');
    sh.addColorStop(1, 'rgba(255,236,196,0)');
    g.fillStyle = sh;
    g.fillRect(0.05, 0.04, 0.9, 0.26);
  });

  // --------------------------------------------------------------- the face
  // Painted straight on: local x wraps around the head (0 and 1 meet at the
  // back), y = 0 is the crown. The eyes land on the sides, the pale
  // mouth-parts at the bottom, and the crown goes dark.
  cell(UV.head, (g, bg) => {
    const base = g.createLinearGradient(0, 0, 0, 1);
    base.addColorStop(0, '#4e3115');
    base.addColorStop(0.45, '#96682f');
    base.addColorStop(1, '#d3b177');
    g.fillStyle = base;
    g.fillRect(0, 0, 1, 1);
    // two big compound eyes, one on each cheek: near-black, domed, each with
    // a painted glint — at this size a specular dot in the paint reads
    // better than any real highlight the renderer could land there
    for (const ex of [0.30, 0.70]) {
      const e = g.createRadialGradient(ex, 0.40, 0.01, ex, 0.40, 0.11);
      e.addColorStop(0, '#241608');
      e.addColorStop(0.7, '#120a04');
      e.addColorStop(1, 'rgba(18,10,4,0)');
      g.fillStyle = e;
      g.beginPath();
      g.ellipse(ex, 0.40, 0.115, 0.16, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(255,244,220,0.75)';
      g.beginPath();
      g.ellipse(ex - 0.028, 0.34, 0.020, 0.030, -0.4, 0, Math.PI * 2);
      g.fill();
      bg.fillStyle = 'rgba(230,230,230,0.9)'; // the dome, raised
      bg.beginPath();
      bg.ellipse(ex, 0.40, 0.115, 0.16, 0, 0, Math.PI * 2);
      bg.fill();
    }
    // the pale clypeus and mandibles under the face
    g.fillStyle = 'rgba(228,204,158,0.55)';
    g.beginPath();
    g.ellipse(0.5, 0.86, 0.16, 0.13, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(70,44,18,0.5)'; // the mouth's shadow line
    g.fillRect(0.40, 0.905, 0.2, 0.012);
    // fine bristle speckle
    for (let i = 0; i < 240; i++) {
      g.fillStyle = `rgba(40,24,10,${0.08 + rand() * 0.1})`;
      g.fillRect(rand(), rand(), 0.006, 0.006);
    }
  });

  // ---------------------------------------------------- the thin legs' strip
  // x: base (0) → claw (1). Banded the way the real shin is: honey at the
  // base, a dark knee, warming again down the shin, dark at the tarsus.
  cell(UV.leg, (g, bg) => {
    const base = g.createLinearGradient(0, 0, 1, 0);
    base.addColorStop(0, '#a67a3e');
    base.addColorStop(0.30, '#3f2810');
    base.addColorStop(0.42, '#96682f');
    base.addColorStop(0.80, '#7c5526');
    base.addColorStop(1, '#33200d');
    g.fillStyle = base;
    g.fillRect(0, 0, 1, 1);
    // freckles and faint rings
    for (let i = 0; i < 90; i++) {
      const x = rand();
      g.fillStyle = `rgba(36,22,9,${0.12 + rand() * 0.2})`;
      g.fillRect(x, rand(), 0.008 + rand() * 0.012, 0.05 + rand() * 0.12);
      bg.fillStyle = 'rgba(110,110,110,0.5)';
      bg.fillRect(x, rand(), 0.01, 0.08);
    }
    // the spine serration along one edge — the geometry only models the two
    // big spurs, the paint carries the rest of the row
    for (let i = 0; i < 14; i++) {
      const x = 0.42 + i * 0.04;
      g.fillStyle = 'rgba(30,18,7,0.8)';
      g.beginPath();
      g.moveTo(x, 0.06);
      g.lineTo(x + 0.012, 0.06);
      g.lineTo(x + 0.004, 0.0);
      g.closePath();
      g.fill();
    }
  });

  // -------------------------------------------------------- the hind femur
  // x: hip (0) → knee (1). Real camel-cricket femora wear a herringbone of
  // dark chevrons over honey — it is the most patterned patch on the animal.
  cell(UV.femur, (g, bg) => {
    const base = g.createLinearGradient(0, 0, 1, 0);
    base.addColorStop(0, '#b28749');
    base.addColorStop(0.62, '#9a6c33');
    base.addColorStop(0.88, '#4a2f13');
    base.addColorStop(1, '#33200d');
    g.fillStyle = base;
    g.fillRect(0, 0, 1, 1);
    for (let i = 0; i < 11; i++) {
      const x = 0.06 + i * 0.075;
      // faint chevrons — bold ones read as woodgrain, not banding
      g.strokeStyle = `rgba(46,28,11,${0.18 + rand() * 0.12})`;
      g.lineWidth = 0.014 + rand() * 0.008;
      g.beginPath();
      g.moveTo(x, 0.06);
      g.quadraticCurveTo(x + 0.055, 0.5, x, 0.94);
      g.stroke();
      bg.strokeStyle = 'rgba(88,88,88,0.5)';
      bg.lineWidth = 0.016;
      bg.beginPath();
      bg.moveTo(x, 0.06);
      bg.quadraticCurveTo(x + 0.055, 0.5, x, 0.94);
      bg.stroke();
    }
    // stains over the chevrons, breaking the print
    for (let i = 0; i < 26; i++) {
      const x = rand(), y = rand(), r = 0.03 + rand() * 0.09;
      const m = g.createRadialGradient(x, y, 0, x, y, r);
      m.addColorStop(0, rand() < 0.6
        ? `rgba(48,30,12,${0.08 + rand() * 0.12})`
        : `rgba(224,192,138,${0.06 + rand() * 0.10})`);
      m.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = m;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    for (let i = 0; i < 300; i++) {
      g.fillStyle = rand() < 0.5
        ? `rgba(40,25,10,${0.06 + rand() * 0.1})`
        : `rgba(232,206,156,${0.05 + rand() * 0.09})`;
      g.fillRect(rand(), rand(), 0.006, 0.006);
    }
  });

  // -------------------------------------- the plain swatch: whip and bristle
  // x: base (0) → tip (1) for anything parked here as a strip. Antennae go
  // darker toward the tip, which is what sells their length in the dark.
  cell(UV.plain, (g) => {
    const base = g.createLinearGradient(0, 0, 1, 0);
    base.addColorStop(0, '#8f6531');
    base.addColorStop(0.6, '#6d4a20');
    base.addColorStop(1, '#3a2610');
    g.fillStyle = base;
    g.fillRect(0, 0, 1, 1);
    for (let i = 0; i < 40; i++) {
      g.fillStyle = `rgba(30,18,7,${0.2 + rand() * 0.25})`;
      g.fillRect(rand(), 0, 0.01, 1); // annulation: an antenna is rings
    }
  });

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const bump = new THREE.CanvasTexture(b);
  return { map, bump };
}

// -------------------------------------------------------------- geometry kit
// Every part carries position/normal/uv/aWave and merges into one buffer.
const setWave = (geo, w, chord) => {
  const n = geo.attributes.position.count;
  const a = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { a[i * 2] = w; a[i * 2 + 1] = chord; }
  geo.setAttribute('aWave', new THREE.Float32BufferAttribute(a, 2));
  return geo;
};

// Loft flattened elliptical rings along a run of stations
// [z, halfW, halfH, yCentre]; u walks the stations, v runs belly → spine and
// back down, so both flanks wear the same paint. Both ends capped — an open
// loft is a tube you can see the sky through.
function loft(stations, ring, rect) {
  const pos = [], uv = [], idx = [], rows = [];
  for (let i = 0; i < stations.length; i++) {
    const [z, w, h, y] = stations[i];
    const row = [];
    for (let k = 0; k <= ring; k++) {
      const a = (k / ring) * Math.PI * 2 - Math.PI / 2; // start at the belly
      row.push(pos.length / 3);
      pos.push(Math.cos(a) * w, y + Math.sin(a) * h, z);
      uv.push(...uvIn(rect, i / (stations.length - 1),
        1 - Math.abs(((k / ring) * 2) % 2 - 1)));
    }
    rows.push(row);
  }
  // wound for outward faces with stations marching toward -z (see gecko.js)
  for (let i = 0; i < rows.length - 1; i++) {
    for (let k = 0; k < ring; k++) {
      idx.push(rows[i][k], rows[i + 1][k], rows[i][k + 1]);
      idx.push(rows[i][k + 1], rows[i + 1][k], rows[i + 1][k + 1]);
    }
  }
  const cap = (row, st, u, facing) => {
    const c = pos.length / 3;
    pos.push(0, st[3], st[0]);
    uv.push(...uvIn(rect, u, 0.5));
    for (let k = 0; k < ring; k++) {
      if (facing > 0) idx.push(c, row[k], row[k + 1]);
      else idx.push(c, row[k + 1], row[k]);
    }
  };
  cap(rows[0], stations[0], 0, 1);
  cap(rows[rows.length - 1], stations[stations.length - 1], 1, -1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return setWave(g.toNonIndexed(), 0, 0);
}

// A tapered tube from a to b — the workhorse for legs and whips. Its UVs
// are a strip laid into `rect`: u runs u0 → u1 along the length, v sits in
// a thin band, so a banded cell paints bands across the limb.
//
// Limb segments stay CAPPED: two open tubes meeting at a bent knee show the
// viewer straight down one bore, and a hole rimmed with backfaces reads as
// skin turned inside out. Only the antenna segments run open (cap = false)
// — hair-thin, gently bent, the bore is smaller than a pixel ever gets.
//
// aWave is written PER VERTEX, the chord interpolated c0 → c1 along the
// axis. A chain of segments sharing endpoints must agree about the chord at
// the joint — give each segment one flat chord and the sweep tears the whip
// into dashes at every seam.
function pole(a, b, r0, r1, seg, rect, u0, u1, wv = 0, c0 = 0, c1 = 0, cap = true) {
  const g = new THREE.CylinderGeometry(r1, r0, 1, seg, 1, !cap);
  const dir = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = dir.length();
  g.scale(1, len, 1);
  g.translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion()
    .setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  g.translate(a[0], a[1], a[2]);
  // strip UVs and the chord by axial projection — no guessing at cylinder
  // UV conventions
  const p = g.attributes.position, uv = g.attributes.uv;
  const n = p.count;
  const wave = new Float32Array(n * 2);
  const o = new THREE.Vector3(a[0], a[1], a[2]);
  const _v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const t = _v.set(p.getX(i), p.getY(i), p.getZ(i)).sub(o).dot(dir) / len;
    const [uu, vv] = uvIn(rect, u0 + (u1 - u0) * t, 0.30 + (uv.getX(i) % 1) * 0.4);
    uv.setXY(i, uu, vv);
    wave[i * 2] = wv;
    wave[i * 2 + 1] = c0 + (c1 - c0) * t;
  }
  g.setAttribute('aWave', new THREE.Float32BufferAttribute(wave, 2));
  // everything merges non-indexed (mergeGeometries refuses a mixed batch)
  return g.toNonIndexed();
}

// a claw or spur: a squat cone pressed onto the surface at `at`, leaning
// along `dir`
function spur(at, dir, len, r, rect) {
  const g = new THREE.ConeGeometry(r, len, 4);
  g.translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion()
    .setFromUnitVectors(new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(...dir).normalize()));
  g.translate(...at);
  const uv = g.attributes.uv;
  const [uu, vv] = uvIn(rect, 0.94, 0.5);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uu, vv);
  return setWave(g.toNonIndexed(), 0, 0);
}

// ----------------------------------------------------------------- the build
export function buildCricketMesh(count, rand) {
  const L = CRICKET_LEN;
  const s = (arr) => arr.map((st) => [st[0] * L, st[1] * L, st[2] * L, st[3] * L]);
  const jig = mulberry32(2828); // local jitter only — never the world stream
  const parts = [];

  // ---- the trunk: one arch, collar to tip. The peak sits over the front of
  // the abdomen and the tip tucks down and under, which is the whole camel.
  // Ring 14 and the extra stations are for the silhouette: the hump is the
  // one curve the eye follows, and it must not read as a polygon.
  parts.push(loft(s([
    [0.44, 0.088, 0.080, 0.305],   // the collar, hooding the head
    [0.37, 0.130, 0.126, 0.340],   // pronotum front rim
    [0.30, 0.168, 0.164, 0.380],
    [0.24, 0.195, 0.192, 0.415],   // the saddle rising
    [0.16, 0.226, 0.220, 0.450],
    [0.08, 0.252, 0.243, 0.480],
    [-0.04, 0.285, 0.268, 0.508],  // the peak of the hump
    [-0.18, 0.278, 0.255, 0.488],
    [-0.31, 0.248, 0.228, 0.438],  // the plates stepping down
    [-0.42, 0.205, 0.185, 0.375],
    [-0.51, 0.150, 0.132, 0.305],
    [-0.58, 0.085, 0.075, 0.245],
    [-0.62, 0.032, 0.030, 0.222],  // the tip, where the cerci hang
  ]), 14, UV.body));

  // ---- the head: a small vertical-faced loft slung under the collar, so
  // the animal looks down at the rock it stands on. Lofted along z but only
  // a few millimetres of it — the face cell paints the eyes onto its cheeks.
  {
    const g = loft(s([
      [0.60, 0.020, 0.020, 0.180],  // the mouth end, low
      [0.585, 0.075, 0.095, 0.205],
      [0.555, 0.108, 0.130, 0.235], // the cheeks, where the eyes sit
      [0.505, 0.108, 0.128, 0.258],
      [0.455, 0.072, 0.092, 0.272], // into the collar's shadow
      [0.425, 0.030, 0.040, 0.272],
    ]), 12, UV.head);
    // the loft's u runs face → nape, but the face cell is painted straight
    // on: remap by azimuth around the head's own axis, so the eyes land on
    // the cheeks once each instead of striping through to the nape, and by
    // height for mouth → crown
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) / L, y = p.getY(i) / L, z = p.getZ(i) / L;
      const az = Math.atan2(x, z - 0.505); // 0 = straight out the face
      const [uu, vv] = uvIn(UV.head,
        0.5 + az / (Math.PI * 2),
        THREE.MathUtils.clamp((y - 0.10) / 0.28, 0.02, 0.98));
      uv.setXY(i, uu, vv);
    }
    parts.push(g);
  }

  // ---- the palps: two short feelers drooping off the mouth, forever
  // patting the rock. A whisper of the antenna sweep keeps them moving.
  for (const side of [1, -1]) {
    const m = [0.045 * side * L, 0.165 * L, 0.585 * L];
    const k = [0.092 * side * L, 0.068 * L, 0.638 * L];
    const t = [0.112 * side * L, 0.006 * L, 0.656 * L]; // hanging, not horns
    parts.push(pole(m, k, 0.018 * L, 0.013 * L, 4, UV.plain, 0.1, 0.5, 0.15, 0, 0.55));
    parts.push(pole(k, t, 0.012 * L, 0.006 * L, 4, UV.plain, 0.5, 0.9, 0.15, 0.55, 1));
  }

  // ---- six legs. Fore and mid pairs are slender and splayed; the hind pair
  // is the landmark, so it gets real anatomy: a drumstick femur cocked above
  // the hump, a shin half again its length dropping to the rock, a tarsus
  // lying flat, and the two apical spurs every camel cricket carries.
  for (const side of [1, -1]) {
    const S2 = (v) => v.map((x, i) => (i === 0 ? x * side * L : x * L));
    // fore + mid: hip → knee → foot → toe-tip, thin poles on the leg strip
    const thin = [
      // [hip, knee, foot, toe]
      [[0.13, 0.30, 0.34], [0.33, 0.40, 0.46], [0.44, 0.02, 0.55], [0.52, 0.005, 0.62]],
      [[0.15, 0.30, 0.04], [0.41, 0.44, -0.04], [0.55, 0.02, -0.13], [0.64, 0.005, -0.05]],
    ];
    for (const [hip, knee, foot, toe] of thin) {
      parts.push(pole(S2(hip), S2(knee), 0.034 * L, 0.026 * L, 5, UV.leg, 0.0, 0.30));
      parts.push(pole(S2(knee), S2(foot), 0.024 * L, 0.013 * L, 5, UV.leg, 0.30, 0.82));
      parts.push(pole(S2(foot), S2(toe), 0.011 * L, 0.005 * L, 4, UV.leg, 0.82, 1.0));
    }

    // the hind femur: an elliptical loft along its own axis, deep like a
    // drumstick at the base and pinched at the knee, leaning out as it rises
    {
      const hip = new THREE.Vector3(...S2([0.17, 0.34, -0.16]));
      const knee = new THREE.Vector3(...S2([0.34, 0.86, -0.64]));
      const axis = knee.clone().sub(hip);
      const lenF = axis.length();
      axis.normalize();
      // the blade stands in the sagittal plane: deep across `up`, thin
      // across `out`
      const out = new THREE.Vector3().crossVectors(axis, new THREE.Vector3(0, 0, 1))
        .normalize();
      const up = new THREE.Vector3().crossVectors(out, axis).normalize();
      const prof = [
        // [t along, halfThin, halfDeep]
        [0.00, 0.040, 0.052],
        [0.10, 0.054, 0.082],
        [0.22, 0.065, 0.108],
        [0.38, 0.068, 0.118],  // the meat of the drumstick
        [0.54, 0.061, 0.100],
        [0.70, 0.048, 0.072],
        [0.85, 0.037, 0.050],
        [1.00, 0.028, 0.034],  // the knee
      ];
      const pos = [], uv = [], idx = [], rows = [];
      const RING = 12; // the drumstick is the second-biggest surface on the
                       // bug; at 8 the silhouette reads as a nut, not a limb
      for (const [t, w, h] of prof) {
        const cpt = hip.clone().addScaledVector(axis, lenF * t);
        const row = [];
        for (let k = 0; k <= RING; k++) {
          const a = (k / RING) * Math.PI * 2;
          const v = cpt.clone()
            .addScaledVector(out, Math.cos(a) * w * L)
            .addScaledVector(up, Math.sin(a) * h * L);
          row.push(pos.length / 3);
          pos.push(v.x, v.y, v.z);
          uv.push(...uvIn(UV.femur, t, 1 - Math.abs(((k / RING) * 2) % 2 - 1)));
        }
        rows.push(row);
      }
      // same winding as loft(): the ring runs clockwise seen from the knee
      // and the stations march toward it, which cancels out to the body's
      // CCW-ring-marching-away — flip either one alone and the femur turns
      // inside out
      for (let i = 0; i < rows.length - 1; i++) {
        for (let k = 0; k < RING; k++) {
          idx.push(rows[i][k], rows[i + 1][k], rows[i][k + 1]);
          idx.push(rows[i][k + 1], rows[i + 1][k], rows[i + 1][k + 1]);
        }
      }
      const cap = (row, cpt, facing) => {
        const c = pos.length / 3;
        pos.push(cpt.x, cpt.y, cpt.z);
        uv.push(...uvIn(UV.femur, facing > 0 ? 0 : 1, 0.5));
        for (let k = 0; k < RING; k++) {
          if (facing > 0) idx.push(c, row[k], row[k + 1]);
          else idx.push(c, row[k + 1], row[k]);
        }
      };
      cap(rows[0], hip, 1);
      cap(rows[rows.length - 1], knee, -1);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      parts.push(setWave(g.toNonIndexed(), 0, 0));
    }

    // the shin: long, straight, dropping past the body to the rock behind,
    // with the paint's spine row facing aft and two real spurs at the ankle
    const knee = S2([0.34, 0.86, -0.64]);
    const ankle = S2([0.43, 0.035, -1.02]);
    const tars1 = S2([0.45, 0.012, -0.78]);
    const tars2 = S2([0.46, 0.008, -0.60]);
    parts.push(pole(knee, ankle, 0.030 * L, 0.016 * L, 5, UV.leg, 0.30, 0.82));
    parts.push(pole(ankle, tars1, 0.014 * L, 0.009 * L, 4, UV.leg, 0.82, 0.94));
    parts.push(pole(tars1, tars2, 0.009 * L, 0.004 * L, 4, UV.leg, 0.94, 1.0));
    for (const d of [-1, 1]) {
      parts.push(spur(
        [ankle[0], ankle[1] + 0.02 * L, ankle[2] - 0.01 * L],
        [0.35 * d * side, 0.75, -0.6], 0.065 * L, 0.012 * L, UV.leg));
    }
    // a short row of shin spines, leaning down the shin's back edge
    for (let i = 1; i <= 3; i++) {
      const t = i / 4;
      parts.push(spur(
        [knee[0] + (ankle[0] - knee[0]) * t,
          knee[1] + (ankle[1] - knee[1]) * t,
          knee[2] + (ankle[2] - knee[2]) * t],
        [0.2 * side, -0.35, -1], 0.045 * L, 0.009 * L, UV.leg));
    }
  }

  // ---- the cerci: two soft spikes off the abdomen tip
  for (const side of [1, -1]) {
    parts.push(pole(
      [0.045 * side * L, 0.215 * L, -0.615 * L],
      [0.16 * side * L, 0.13 * L, -0.86 * L],
      0.024 * L, 0.005 * L, 4, UV.plain, 0.3, 1.0));
  }

  // ---- the antennae: whips two and a half bodies long, hair-fine by the
  // end, arcing up, out and back down. Chained segments so the shader sweep
  // BENDS them — weight climbs with the square of the chord, so the base
  // holds still and the tip asks the whole room.
  for (const side of [1, -1]) {
    const SEG = 10;
    const total = L * 2.9;
    let prev = [0.045 * side * L, 0.315 * L, 0.585 * L];
    for (let i = 0; i < SEG; i++) {
      const t0 = i / SEG, t1 = (i + 1) / SEG;
      // a long shallow bow — up off the face, out, and settling back down.
      // Curl it harder and a frozen frame reads as a snapped whip.
      const swing = 0.26 + t1 * 0.52 + (jig() - 0.5) * 0.05;
      const nx = 0.045 * side * L + Math.sin(swing) * total * t1 * 0.66 * side;
      const ny = 0.315 * L + Math.sin(Math.min(t1 * 2.1, Math.PI)) * L * 0.66
        - t1 * t1 * L * 0.34;
      const nz = 0.585 * L + Math.cos(swing * 0.7) * total * t1 * 0.92;
      parts.push(pole(prev, [nx, ny, nz],
        0.020 * L * (1 - t0 * 0.82), 0.020 * L * (1 - t1 * 0.82),
        4, UV.plain, t0, t1, 1, t0, t1, false));
      prev = [nx, ny, nz];
    }
  }

  const geo = mergeGeometries(parts);

  // ---- per-instance: phase and rate, the SAME two seeded draws per bug the
  // first cricket made (placements decided downstream depend on it), plus a
  // tint keyed off the index — free variation, no draws.
  const phases = new Float32Array(count), rates = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    phases[i] = rand() * Math.PI * 2;
    rates[i] = 0.7 + rand() * 1.1;
  }
  const tints = new Float32Array(count);
  for (let i = 0; i < count; i++) tints[i] = ((i * 2654435761) % 997) / 997;
  geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
  geo.setAttribute('aRate', new THREE.InstancedBufferAttribute(rates, 1));
  geo.setAttribute('aTint', new THREE.InstancedBufferAttribute(tints, 1));

  // ---- the skin: glossy chitin over the painted atlas
  const { map, bump } = cricketAtlas();
  const mat = new THREE.MeshStandardMaterial({
    map,
    bumpMap: bump,
    bumpScale: 0.0009,
    roughness: 0.38,
    metalness: 0,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.vertexShader = `
      uniform float uTime;
      attribute float aPhase;
      attribute float aRate;
      attribute float aTint;
      attribute vec2 aWave; // x: sweep weight, y: distance out along the whip
      varying float vTint;
    ` + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      {
        vTint = aTint;
        // the antennae sweep, and the far end sweeps furthest — a cricket in
        // the dark never stops asking the air what is in front of it
        float w = aWave.x * aWave.y * aWave.y;
        float s = sin(uTime * (1.6 + aRate) + aPhase);
        float c = cos(uTime * (1.1 + aRate * 0.7) + aPhase * 1.7);
        transformed.x += s * w * ${(CRICKET_LEN * 1.35).toFixed(4)};
        transformed.y += c * w * ${(CRICKET_LEN * 0.55).toFixed(4)};
        transformed.z -= abs(s) * w * ${(CRICKET_LEN * 0.40).toFixed(4)};
      }`
    );
    shader.fragmentShader = `
      varying float vTint;
    ` + shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      // no two bugs on a wall are the same shade of tea
      diffuseColor.rgb *= mix(vec3(1.09, 1.05, 0.99), vec3(0.78, 0.70, 0.62), vTint);`
    );
  };
  mat.customProgramCacheKey = () => 'cove-cricket-v2';

  return { geo, mat };
}
