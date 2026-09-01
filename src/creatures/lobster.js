// The spiny lobster (Panulirus) as an asset, built the way the photographs
// insist: no claws anywhere — the whole animal is armour and feelers. A
// subcylindrical carapace bristling with forward-raked spines and two stout
// supraorbital horns hooked forward over the eyes; six telescoping abdominal
// segments whose pleura hang down in points, ending in a fanned telson and
// four uropod blades; ten slender banded walking legs; a pair of short forked
// antennules; and the read of the animal, the pair of spiny antennae LONGER
// than the body, thick and thorned at the base, sweeping out and back in a
// gentle bow. The skin is the painted spiny lobster's (Panulirus versicolor,
// the showpiece of these reefs): canvas-painted blue-green chitin with a
// matching bump map (the crab/fishcraft painter recipe), white pinstripes
// running the LENGTH of the deep blue legs, long white antennal whips, and
// the black-fenced white band every abdominal segment wears along its
// trailing edge. No eyespots anywhere: those belong to P. argus, an ocean
// and a hemisphere away.
//
// world/lobster.js owns the den/emerge/retreat/tail-flip brain and drives the
// hip matrices, the antenna pivots and the tail curl; the /components viewer
// drives the same handles from buttons. Everything articulated hangs off
// named handles: legs are ONE 10-instance mesh posed by poseLegs (the hermit
// trick), the abdomen is a chain of six pivots curl() folds under, and each
// antenna rides a base pivot the brain aims.
//
// The seeded stream pays a fixed allowance — 56 draws, harvested up front and
// spent on horn/whip/spine jitter — so whatever the caller places after this
// call still lands where it always did.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../core/rng.js';
import { tube } from './crab.js';
import { uwPatch } from '../world/underwater.js';

export const LOBSTER_LEN = 0.37; // horn tips to telson, antennae not counted

// ------------------------------------------------------------------ the atlas
// One 512² canvas + its bump twin: the carapace unrolled across the top, the
// abdomen as six per-segment strips, the tail-fan blade, and a swatch the
// spines and horns sample (pale tips, rusty bases). [u0, v0, u1, v1].
const UV = {
  skin: [0.00, 0.50, 1.00, 1.00], // u: front → rear, v: spine → belly, mirrored
  abd: [0.00, 0.25, 1.00, 0.50],  // u: 6 strips front → tail, v as skin
  fan: [0.00, 0.00, 0.72, 0.25],  // u: blade tip → root, v across the blade
  spike: [0.75, 0.00, 1.00, 0.25], // v: spine base (0) → pale tip (1)
};
const GUTTER = 0.006;
const uvIn = (rect, u, v) => [
  rect[0] + GUTTER + (rect[2] - rect[0] - GUTTER * 2) * u,
  rect[1] + GUTTER + (rect[3] - rect[1] - GUTTER * 2) * v,
];

function css(c) { return '#' + c.getHexString(); }

function lobsterAtlas(tint) {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const b = document.createElement('canvas');
  b.width = b.height = S;
  const bctx = b.getContext('2d');
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, S, S);
  // Panulirus, Latreille's genus year + a bit; the genus survives the
  // versicolor repaint, so the seed stays where it always was
  const rand = mulberry32(17681);

  // the key palette, pulled toward this animal's own tint so two lobsters on
  // one reef read as kin rather than copies
  const spine = new THREE.Color(0x12403a).lerp(tint, 0.22);
  const upper = new THREE.Color(0x1e5c4e).lerp(tint, 0.25);
  const flank = new THREE.Color(0x2f7a64).lerp(tint, 0.25);
  const belly = new THREE.Color(0xb9d6c4).lerp(tint, 0.12);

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

  // shared paint: the mottled chitin ground every armour cell starts from.
  // Local y: 0 = spine → 1 = belly (the lofts mirror v so both flanks match).
  const chitinBase = (g, bg) => {
    const base = g.createLinearGradient(0, 0, 0, 1);
    base.addColorStop(0, css(spine));
    base.addColorStop(0.30, css(upper));
    base.addColorStop(0.62, css(flank));
    base.addColorStop(1, css(belly));
    g.fillStyle = base;
    g.fillRect(0, 0, 1, 1);
    // broad mottle: blue-black shadows, turquoise flares, a few sea-grass
    // washes — the marbling versicolor lays over the blue-green ground
    const blotch = (col, a0, a1, r0, r1, n, yBias) => {
      for (let i = 0; i < n; i++) {
        const x = rand(), y = Math.pow(rand(), yBias);
        const r = r0 + rand() * (r1 - r0);
        const m = g.createRadialGradient(x, y, 0, x, y, r);
        m.addColorStop(0, `rgba(${col},${a0 + rand() * (a1 - a0)})`);
        m.addColorStop(1, `rgba(${col},0)`);
        g.fillStyle = m;
        g.fillRect(x - r, y - r, r * 2, r * 2);
      }
    };
    blotch('8,26,30', 0.20, 0.42, 0.05, 0.15, 26, 1.4);
    blotch('54,148,126', 0.12, 0.30, 0.04, 0.12, 20, 1.0);
    blotch('70,112,86', 0.09, 0.20, 0.04, 0.10, 10, 0.8);
    // leopard freckling: little clusters of dark spots over the back
    for (let i = 0; i < 44; i++) {
      const x = rand(), y = Math.pow(rand(), 1.5) * 0.7;
      for (let j = 0; j < 3; j++) {
        g.fillStyle = `rgba(6,22,24,${0.22 + rand() * 0.2})`;
        g.beginPath();
        g.arc(x + (rand() - 0.5) * 0.024, y + (rand() - 0.5) * 0.024,
          0.002 + rand() * 0.004, 0, Math.PI * 2);
        g.fill();
      }
    }
    // pale aqua flecks, thick on the flanks the way the mottle breaks up there
    for (let i = 0; i < 90; i++) {
      const y = 0.1 + rand() * 0.75;
      g.fillStyle = `rgba(222,244,236,${0.08 + rand() * 0.16})`;
      g.beginPath();
      g.arc(rand(), y, 0.003 + rand() * 0.007, 0, Math.PI * 2);
      g.fill();
    }
    // fine granule grain, echoed into the bump so the shell reads pebbled
    for (let i = 0; i < 1100; i++) {
      const x = rand(), y = rand();
      const a = 0.05 + rand() * 0.10;
      g.fillStyle = rand() < 0.5 ? `rgba(8,24,26,${a})` : `rgba(216,240,230,${a})`;
      g.fillRect(x, y, 0.005, 0.0035);
      bg.fillStyle = rand() < 0.5 ? 'rgba(88,88,88,0.4)' : 'rgba(178,178,178,0.4)';
      bg.fillRect(x, y, 0.005, 0.0035);
    }
    // a wet sheen down the spine
    const sheen = g.createLinearGradient(0, 0, 0, 0.16);
    sheen.addColorStop(0, 'rgba(228,250,244,0.14)');
    sheen.addColorStop(1, 'rgba(228,250,244,0)');
    g.fillStyle = sheen;
    g.fillRect(0, 0, 1, 0.16);
  };

  // ------------------------------------------------------------ the carapace
  cell(UV.skin, (g, bg) => {
    chitinBase(g, bg);
    // the cervical groove: one transverse crease behind the head third
    for (const [c2, col, w] of [[g, 'rgba(8,24,26,0.45)', 0.012], [bg, 'rgba(52,52,52,0.85)', 0.014]]) {
      c2.strokeStyle = col;
      c2.lineWidth = w;
      c2.beginPath();
      c2.moveTo(0.40, 0.02);
      c2.quadraticCurveTo(0.445, 0.45, 0.40, 0.86);
      c2.stroke();
    }
    bg.strokeStyle = 'rgba(190,190,190,0.5)';
    bg.lineWidth = 0.010;
    bg.beginPath();
    bg.moveTo(0.415, 0.02);
    bg.quadraticCurveTo(0.46, 0.45, 0.415, 0.86);
    bg.stroke();
    // spine-base rosettes along the two dorsal rows and the flank row: a
    // white dot ringed blue-black under every cone the geometry plants
    const rosette = (x, y, r) => {
      g.fillStyle = 'rgba(6,22,24,0.6)';
      g.beginPath(); g.arc(x, y, r * 1.5, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(238,250,244,0.85)';
      g.beginPath(); g.arc(x, y, r * 0.8, 0, Math.PI * 2); g.fill();
      bg.fillStyle = 'rgba(215,215,215,0.8)';
      bg.beginPath(); bg.arc(x, y, r * 1.2, 0, Math.PI * 2); bg.fill();
    };
    for (let i = 0; i < 6; i++) rosette(0.16 + i * 0.13, 0.055 + (i % 2) * 0.012, 0.011);
    for (let i = 0; i < 5; i++) rosette(0.20 + i * 0.14, 0.30 + (i % 2) * 0.02, 0.009);
    // the pale scrawl: versicolor's thin white lines wandering back over the
    // carapace, broken and rejoining, brightest across the cheeks
    for (let i = 0; i < 9; i++) {
      const y0 = 0.10 + rand() * 0.78;
      g.strokeStyle = `rgba(226,246,238,${0.16 + rand() * 0.18})`;
      g.lineWidth = 0.005 + rand() * 0.004;
      g.beginPath();
      let px = 0.05 + rand() * 0.25, py = y0;
      g.moveTo(px, py);
      for (let s2 = 0; s2 < 3; s2++) {
        const nx2 = px + 0.10 + rand() * 0.14;
        const ny2 = py + (rand() - 0.5) * 0.14;
        g.quadraticCurveTo((px + nx2) / 2 + (rand() - 0.5) * 0.05,
          py + (rand() - 0.5) * 0.10, nx2, ny2);
        px = nx2; py = ny2;
      }
      g.stroke();
    }
    // the head end is darker and busier: orbital shadow, frontal grain
    const head = g.createLinearGradient(0, 0, 0.16, 0);
    head.addColorStop(0, 'rgba(6,20,24,0.4)');
    head.addColorStop(1, 'rgba(6,20,24,0)');
    g.fillStyle = head;
    g.fillRect(0, 0, 0.16, 1);
    // the posterior rim: a pale margin then dark, where segment one tucks in
    g.fillStyle = 'rgba(222,242,234,0.55)';
    g.fillRect(0.965, 0, 0.035, 1);
    g.fillStyle = 'rgba(6,20,22,0.5)';
    g.fillRect(0.955, 0, 0.012, 1);
    bg.fillStyle = 'rgba(60,60,60,0.8)';
    bg.fillRect(0.955, 0, 0.012, 1);
  });

  // ------------------------------------------------------------- the abdomen
  // Six strips, one per segment, so segments can differ: every strip gets the
  // pale leading membrane and the dark trailing groove of telescoping shell,
  // and every strip carries the black-fenced white band versicolor draws
  // along its trailing edge — the whole abdominal signature (no eyespots).
  cell(UV.abd, (g, bg) => {
    chitinBase(g, bg);
    for (let i = 0; i < 6; i++) {
      const u0 = i / 6, u1 = (i + 1) / 6;
      // leading edge: the soft articular membrane showing under the lip
      const lead = g.createLinearGradient(u0, 0, u0 + 0.04, 0);
      lead.addColorStop(0, 'rgba(226,200,150,0.45)');
      lead.addColorStop(1, 'rgba(226,200,150,0)');
      g.fillStyle = lead;
      g.fillRect(u0, 0, 0.04, 1);
      // trailing groove: the hard rim every segment ends in
      g.fillStyle = 'rgba(36,18,6,0.5)';
      g.fillRect(u1 - 0.012, 0, 0.012, 1);
      bg.fillStyle = 'rgba(48,48,48,0.9)';
      bg.fillRect(u1 - 0.014, 0, 0.014, 1);
      bg.fillStyle = 'rgba(200,200,200,0.6)';
      bg.fillRect(u1 - 0.030, 0, 0.014, 1);
      // a low transverse ridge across the middle of the tergite
      bg.fillStyle = 'rgba(178,178,178,0.45)';
      bg.fillRect(u0 + 0.075, 0.04, 0.012, 0.8);
      // the versicolor band: a clean white stripe hard against the trailing
      // groove, fenced in blue-black both sides, ringing the whole segment
      // (v mirrors, so one paint wraps both flanks and the back in one go)
      g.fillStyle = 'rgba(6,12,14,0.88)';
      g.fillRect(u1 - 0.062, 0, 0.018, 1);
      g.fillStyle = 'rgba(240,248,244,0.94)';
      g.fillRect(u1 - 0.044, 0, 0.026, 1);
      g.fillStyle = 'rgba(6,12,14,0.88)';
      g.fillRect(u1 - 0.018, 0, 0.006, 1);
      bg.fillStyle = 'rgba(206,206,206,0.55)'; // the band rides a hair proud
      bg.fillRect(u1 - 0.044, 0, 0.026, 1);
      // pleural tips darken toward the point
      const tip = g.createLinearGradient(0, 0.72, 0, 0.98);
      tip.addColorStop(0, 'rgba(8,22,22,0)');
      tip.addColorStop(1, 'rgba(8,22,22,0.4)');
      g.fillStyle = tip;
      g.fillRect(u0, 0.72, 1 / 6, 0.26);
    }
  });

  // ------------------------------------------------------------- the tail fan
  // One blade, tip at u = 0: a pale aqua trailing edge, a blue-black
  // submarginal band, then mottled sea-green ribbed with rays — telson and
  // uropods all sample it.
  cell(UV.fan, (g, bg) => {
    const base = g.createLinearGradient(0, 0, 1, 0);
    base.addColorStop(0, 'rgba(216,240,230,1)');
    base.addColorStop(0.10, 'rgba(216,240,230,1)');
    base.addColorStop(0.13, 'rgba(6,20,26,1)');
    base.addColorStop(0.24, 'rgba(10,32,36,1)');
    base.addColorStop(0.30, css(flank));
    base.addColorStop(1, css(upper));
    g.fillStyle = base;
    g.fillRect(0, 0, 1, 1);
    for (let i = 0; i < 26; i++) {
      g.fillStyle = rand() < 0.5 ? 'rgba(8,26,28,0.22)' : 'rgba(214,240,230,0.2)';
      g.beginPath();
      g.arc(0.3 + rand() * 0.7, rand(), 0.008 + rand() * 0.03, 0, Math.PI * 2);
      g.fill();
    }
    // the rays, fanning slightly as they run for the edge
    for (let i = 0; i < 13; i++) {
      const y = 0.06 + (i / 12) * 0.88;
      for (const [c2, col, w] of [
        [g, `rgba(10,28,30,${0.28 + rand() * 0.14})`, 0.016],
        [bg, 'rgba(70,70,70,0.55)', 0.02],
      ]) {
        c2.strokeStyle = col;
        c2.lineWidth = w;
        c2.beginPath();
        c2.moveTo(0.99, 0.5 + (y - 0.5) * 0.55);
        c2.quadraticCurveTo(0.5, 0.5 + (y - 0.5) * 0.8, 0.10, y);
        c2.stroke();
      }
    }
  });

  // ----------------------------------------------- the spine + horn swatch
  // v runs base (0) → tip (1): teal at the root, white at the point, the
  // way Panulirus spines are always pale-tipped.
  cell(UV.spike, (g, bg) => {
    const base = g.createLinearGradient(0, 1, 0, 0);
    base.addColorStop(0, css(upper.clone().multiplyScalar(0.82)));
    base.addColorStop(0.5, css(flank));
    base.addColorStop(0.82, '#dcefe4');
    base.addColorStop(1, '#f7fcf6');
    g.fillStyle = base;
    g.fillRect(0, 0, 1, 1);
    for (let i = 0; i < 120; i++) {
      g.fillStyle = rand() < 0.5 ? 'rgba(10,28,28,0.16)' : 'rgba(240,250,244,0.16)';
      g.fillRect(rand(), rand(), 0.02, 0.012);
    }
    bg.fillStyle = 'rgba(150,150,150,0.4)';
    bg.fillRect(0, 0, 1, 0.1);
  });

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const bump = new THREE.CanvasTexture(b);
  return { map, bump };
}

// legs: versicolor's deep blue shell pinstriped white ALONG the leg. u wraps
// each tube's girth, so a stripe at fixed u runs the length of every segment
// — the lengthwise livery the real animal wears (never rings).
function limbTexture(tint) {
  const S = 64;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const rand = mulberry32(6913);
  const lo = new THREE.Color(0x16294f).lerp(tint, 0.14);
  const hi = new THREE.Color(0x223f74).lerp(tint, 0.14);
  const g = ctx.createLinearGradient(0, 0, 0, S);
  g.addColorStop(0, css(lo));
  g.addColorStop(0.5, css(hi));
  g.addColorStop(1, css(lo.clone().multiplyScalar(0.92)));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  // the pinstripes: white lines down the length, each edged near-black so
  // it stays crisp against the blue
  for (const [x0, w] of [[0.10, 0.085], [0.44, 0.10], [0.76, 0.085]]) {
    ctx.fillStyle = 'rgba(4,10,24,0.55)';
    ctx.fillRect(S * (x0 - 0.030), 0, S * 0.032, S);
    ctx.fillRect(S * (x0 + w), 0, S * 0.032, S);
    ctx.fillStyle = 'rgba(238,246,248,0.9)';
    ctx.fillRect(S * x0, 0, S * w, S);
  }
  for (let i = 0; i < 300; i++) {
    ctx.fillStyle = rand() < 0.5 ? 'rgba(6,12,28,0.15)' : 'rgba(226,238,246,0.15)';
    ctx.fillRect(rand() * S, rand() * S, 1.2, 1.2);
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

// the whips: versicolor's long WHITE antennae — softly annulated ivory, so
// the loft's tiled v still reads as hundreds of tiny segments while the two
// bows stay the brightest thing on a blue-green animal
function whipTexture(tint) {
  const S = 64;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const rand = mulberry32(4519);
  const base = new THREE.Color(0xe8e0d6).lerp(tint, 0.06);
  ctx.fillStyle = css(base);
  ctx.fillRect(0, 0, S, S);
  const N = 6;
  for (let i = 0; i < N; i++) {
    const y = ((i + 0.5) / N) * S;
    ctx.fillStyle = 'rgba(148,138,126,0.30)';
    ctx.fillRect(0, y - S * 0.05, S, S * 0.025);
    ctx.fillStyle = 'rgba(255,255,252,0.55)';
    ctx.fillRect(0, y - S * 0.025, S, S * 0.04);
  }
  for (let i = 0; i < 160; i++) {
    ctx.fillStyle = rand() < 0.5 ? 'rgba(150,140,128,0.2)' : 'rgba(255,255,250,0.18)';
    ctx.fillRect(rand() * S, rand() * S, 1.4, 1);
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  return map;
}

// -------------------------------------------------------------- geometry kit
// A closed armour band lofted along -x: an arched back, tucked belly, and —
// where pleuraK asks for them — the two down-hanging pleural points of an
// abdominal segment. u runs front → rear inside [u0, u1] of `rect`; v wraps
// the girth spine → belly and back, mirrored so both flanks share the paint.
// Both ends are capped: telescoped shell must stay watertight when the tail
// curls it open to view.
function shellBand(len, w, h, {
  rect = UV.skin, u0 = 0, u1 = 1, ring = 16,
  stations = [
    [0, 0.90, 0], [0.16, 1.0, 0.85], [0.45, 1.0, 1.0],
    [0.72, 0.97, 0.7], [1, 0.90, 0],
  ], // [t, radiusK, pleuraK]
  pleura = 0,
} = {}) {
  const pos = [], uv = [], idx = [], rows = [];
  const sect = (a, pk) => {
    let py = Math.sin(a), pz = Math.cos(a);
    if (py < 0) py *= 0.62; // the belly tucks
    // pleural points: a bulge window low on both sides, pulled down to a tip
    const wnd = Math.exp(-Math.pow((Math.abs(pz) - 0.86) / 0.30, 2)) * Math.max(-Math.sin(a), 0);
    py -= pk * wnd * 1.15;
    pz *= 1 + pk * wnd * 0.08;
    return [pz, py];
  };
  for (let i = 0; i < stations.length; i++) {
    const [t, rk, pk] = stations[i];
    const row = [];
    for (let k = 0; k <= ring; k++) {
      const a = (k / ring) * Math.PI * 2 - Math.PI / 2; // k = 0 at the belly
      const [pz, py] = sect(a, pk * pleura);
      row.push(pos.length / 3);
      pos.push(-t * len, py * h * rk, pz * w * rk);
      uv.push(...uvIn(rect, u0 + (u1 - u0) * t,
        1 - Math.abs(((k / ring) * 2) % 2 - 1)));
    }
    rows.push(row);
  }
  for (let i = 0; i < rows.length - 1; i++) {
    for (let k = 0; k < ring; k++) {
      idx.push(rows[i][k], rows[i][k + 1], rows[i + 1][k]);
      idx.push(rows[i][k + 1], rows[i + 1][k + 1], rows[i + 1][k]);
    }
  }
  const cap = (row, t, facing) => {
    const cIx = pos.length / 3;
    pos.push(-t * len, 0, 0);
    uv.push(...uvIn(rect, u0 + (u1 - u0) * t, 0.5));
    for (let k = 0; k < ring; k++) {
      if (facing > 0) idx.push(cIx, row[k + 1], row[k]);
      else idx.push(cIx, row[k], row[k + 1]);
    }
  };
  cap(rows[0], stations[0][0], 1);
  cap(rows[rows.length - 1], stations[stations.length - 1][0], -1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// a spine: a low cone leaning along `dir`, uv remapped up the swatch so the
// base is rusty and the point is cream
function spike(x, y, z, dir, r, len, seg = 6) {
  const g = new THREE.ConeGeometry(r, len, seg);
  g.translate(0, len / 2, 0);
  const uvA = g.attributes.uv;
  for (let i = 0; i < uvA.count; i++) {
    const [uu, vv] = uvIn(UV.spike, 0.2 + uvA.getX(i) * 0.6, uvA.getY(i));
    uvA.setXY(i, uu, vv);
  }
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0), dir.clone().normalize()));
  g.translate(x, y, z);
  return g;
}

// a supraorbital horn: a stout curved sweep of cone sections hooked forward,
// with the same pale-tipped swatch paint as the spines
function horn(base, mid, tip, r0) {
  const pts = [new THREE.Vector3(...base), new THREE.Vector3(...mid), new THREE.Vector3(...tip)];
  const curve = new THREE.CatmullRomCurve3(pts);
  const segs = 7, ring = 7;
  const pos = [], uv = [], idx = [];
  const frames = curve.computeFrenetFrames(segs, false);
  for (let i = 0; i <= segs; i++) {
    const k = i / segs;
    const p = curve.getPointAt(k);
    const N = frames.normals[i], B = frames.binormals[i];
    const r = r0 * Math.pow(1 - k, 0.85) + 0.0006;
    for (let j = 0; j <= ring; j++) {
      const a = (j / ring) * Math.PI * 2;
      const nx = Math.cos(a), ny = Math.sin(a);
      pos.push(
        p.x + (N.x * nx + B.x * ny) * r,
        p.y + (N.y * nx + B.y * ny) * r,
        p.z + (N.z * nx + B.z * ny) * r);
      uv.push(...uvIn(UV.spike, 0.2 + (j / ring) * 0.6, k));
    }
  }
  const stride = ring + 1;
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < ring; j++) {
      const a = i * stride + j, b2 = a + 1, cc = a + stride, d = cc + 1;
      idx.push(a, b2, cc, b2, d, cc);
    }
  }
  // the point, capped
  const tipIx = pos.length / 3;
  const tp = curve.getPointAt(1);
  pos.push(tp.x, tp.y, tp.z);
  uv.push(...uvIn(UV.spike, 0.5, 1));
  const last = segs * stride;
  for (let j = 0; j < ring; j++) idx.push(tipIx, last + j, last + j + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// the antenna whip: a hand-lofted taper along a gentle bow, v tiled so the
// annulation texture rings it all the way out, tip capped
function whipGeometry(pts, r0, r1, tile = 8) {
  const curve = new THREE.CatmullRomCurve3(pts);
  const segs = 30, ring = 6;
  const pos = [], uv = [], idx = [];
  const frames = curve.computeFrenetFrames(segs, false);
  for (let i = 0; i <= segs; i++) {
    const k = i / segs;
    const p = curve.getPointAt(k);
    const N = frames.normals[i], B = frames.binormals[i];
    const r = r0 + (r1 - r0) * Math.pow(k, 0.8);
    for (let j = 0; j <= ring; j++) {
      const a = (j / ring) * Math.PI * 2;
      const nx = Math.cos(a), ny = Math.sin(a);
      pos.push(
        p.x + (N.x * nx + B.x * ny) * r,
        p.y + (N.y * nx + B.y * ny) * r,
        p.z + (N.z * nx + B.z * ny) * r);
      uv.push(j / ring, k * tile);
    }
  }
  const stride = ring + 1;
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < ring; j++) {
      const a = i * stride + j, b2 = a + 1, cc = a + stride, d = cc + 1;
      idx.push(a, b2, cc, b2, d, cc);
    }
  }
  const tipIx = pos.length / 3;
  const tp = curve.getPointAt(1);
  pos.push(tp.x, tp.y, tp.z);
  uv.push(0.5, tile);
  const last = segs * stride;
  for (let j = 0; j < ring; j++) idx.push(tipIx, last + j, last + j + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// one walking leg, along +x in its hip's frame: coxa, rising merus, carpus
// elbow, long propodus down and a dactyl point into the sand. Knuckle
// spheres seal every bend (the crab craft: tubes read as one shell).
function legGeometry() {
  return mergeGeometries([
    tube(0, 0, 0, 0.016, 0.010, 0.001, 0.0046, 0.0040, 7),
    new THREE.SphereGeometry(0.0039, 7, 6).translate(0.016, 0.010, 0.001),
    tube(0.016, 0.010, 0.001, 0.044, 0.034, 0.003, 0.0038, 0.0030, 7),
    new THREE.SphereGeometry(0.0029, 7, 6).translate(0.044, 0.034, 0.003),
    tube(0.044, 0.034, 0.003, 0.062, 0.022, 0.005, 0.0028, 0.0023, 7),
    new THREE.SphereGeometry(0.0022, 7, 6).translate(0.062, 0.022, 0.005),
    tube(0.062, 0.022, 0.005, 0.079, -0.026, 0.007, 0.0022, 0.0015, 7),
    new THREE.SphereGeometry(0.0015, 6, 5).translate(0.079, -0.026, 0.007),
    tube(0.079, -0.026, 0.007, 0.086, -0.070, 0.008, 0.0014, 0.0005, 6),
  ]);
}

// the fan blades, extruded paper-thin and remapped into the fan cell:
// tip toward -x (the shape is drawn tailward), root at the origin
function bladeGeometry(L, w) {
  const s = new THREE.Shape();
  s.moveTo(0, w * 0.35);
  s.quadraticCurveTo(-L * 0.5, w * 1.02, -L * 0.86, w * 0.72);
  s.quadraticCurveTo(-L * 1.04, 0, -L * 0.86, -w * 0.72);
  s.quadraticCurveTo(-L * 0.5, -w * 1.02, 0, -w * 0.35);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.0018, bevelEnabled: false, curveSegments: 7 });
  g.translate(0, 0, -0.0009);
  // remap the bbox into the fan cell: min x (the tip) lands at u = 0
  g.computeBoundingBox();
  const bb = g.boundingBox;
  const uvA = g.attributes.uv, pA = g.attributes.position;
  for (let i = 0; i < uvA.count; i++) {
    const u = (pA.getX(i) - bb.min.x) / (bb.max.x - bb.min.x || 1);
    const v = (pA.getY(i) - bb.min.y) / (bb.max.y - bb.min.y || 1);
    uvA.setXY(i, ...uvIn(UV.fan, u, v));
  }
  g.rotateX(Math.PI / 2); // flat in xz, thickness in y
  return g;
}

// ----------------------------------------------------------------- the build
// `rand` jitters horns, whips and the spine scatter; `tint` keys the paint.
export function buildLobster(rand = Math.random, tint = new THREE.Color(0x2e6f60)) {
  // the whole seeded allowance up front: exactly 56 draws, so the caller's
  // stream is advanced the same amount whatever this individual looks like
  const R = new Float32Array(56);
  for (let i = 0; i < 56; i++) R[i] = rand();
  let ri = 0;
  const draw = () => R[(ri++) % 56];

  const { map, bump } = lobsterAtlas(tint);
  const shellMat = uwPatch(new THREE.MeshPhysicalMaterial({
    map, bumpMap: bump, bumpScale: 0.003,
    roughness: 0.52, metalness: 0,
    clearcoat: 0.32, clearcoatRoughness: 0.55,
  }), 'lobsterShell');
  const limbMat = uwPatch(new THREE.MeshStandardMaterial({
    map: limbTexture(tint), roughness: 0.52,
  }), 'lobsterLimb');
  const whipMat = uwPatch(new THREE.MeshStandardMaterial({
    map: whipTexture(tint), roughness: 0.58,
  }), 'lobsterWhip');
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x140f0a, roughness: 0.14 });

  const group = new THREE.Group();
  const STAND = 0.064; // hip plane this far over the sand: a low, sprawled walk
  // everything that IS the animal (not the legs, which pose in group space)
  // hangs under `body`, so a pitch for picking or a flip carries it whole
  const body = new THREE.Group();
  group.add(body);

  // ---- the carapace, spines, horns, plate and eye stalks: one merged shell
  const W = 0.040, H = 0.042, CY = 0.026;
  const caraStations = [
    [0, 0.20, 0], [0.03, 0.48, 0], [0.10, 0.72, 0], [0.22, 0.88, 0],
    [0.40, 0.98, 0], [0.60, 1.0, 0], [0.80, 0.985, 0], [0.93, 0.955, 0], [1, 0.98, 0],
  ];
  const caraLen = 0.150, caraFront = 0.168;
  const shellParts = [
    shellBand(caraLen, W, H, { rect: UV.skin, stations: caraStations, ring: 18 })
      .translate(caraFront, CY, 0),
  ];
  // carapace radius at body-x, for planting spines exactly on the shell
  const caraK = (x) => {
    const t = THREE.MathUtils.clamp((caraFront - x) / caraLen, 0, 1);
    for (let i = 0; i < caraStations.length - 1; i++) {
      const a = caraStations[i], b = caraStations[i + 1];
      if (t >= a[0] && t <= b[0]) {
        return a[1] + (b[1] - a[1]) * ((t - a[0]) / (b[0] - a[0] || 1));
      }
    }
    return 1;
  };
  const caraSurf = (x, zf) => {
    const k = caraK(x);
    const a = Math.asin(THREE.MathUtils.clamp(zf, -1, 1));
    return { x, y: CY + Math.cos(a) * H * k, z: Math.sin(a) * W * k };
  };
  // two dorsal spine rows, a flank row each side, the front-rim fringe and a
  // seeded scatter — all raked forward the way Panulirus wears them
  const lean = (zs) => new THREE.Vector3(0.85, 0.5, zs * 0.22);
  for (const zs of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const x = 0.148 - i * 0.021;
      const p = caraSurf(x, zs * 0.22);
      shellParts.push(spike(p.x, p.y - 0.001, p.z, lean(zs),
        0.0042 - i * 0.0003, 0.012 - i * 0.0008));
    }
    for (let i = 0; i < 5; i++) {
      const x = 0.138 - i * 0.024;
      const p = caraSurf(x, zs * 0.62);
      shellParts.push(spike(p.x, p.y - 0.001, p.z, lean(zs), 0.0032, 0.0085));
    }
    // the fringe along the anterior margin, marching down the cheek
    for (let i = 0; i < 4; i++) {
      const p = caraSurf(0.157 - i * 0.003, zs * (0.36 + i * 0.16));
      shellParts.push(spike(p.x, p.y, p.z, new THREE.Vector3(0.95, 0.28, zs * 0.3),
        0.0026, 0.0075));
    }
  }
  for (let i = 0; i < 8; i++) {
    const zs = i % 2 ? 1 : -1;
    const x = 0.045 + draw() * 0.095;
    const p = caraSurf(x, zs * (0.30 + draw() * 0.35));
    shellParts.push(spike(p.x, p.y - 0.001, p.z, lean(zs), 0.0024, 0.006 + draw() * 0.003));
  }
  // the supraorbital horns: stout, hooked forward over each eye
  for (const zs of [-1, 1]) {
    const j = (draw() - 0.5) * 0.004;
    shellParts.push(horn(
      [0.138, 0.055, zs * 0.0165],
      [0.158, 0.068 + j, zs * 0.019],
      [0.182 + draw() * 0.006, 0.071 + j, zs * 0.022],
      0.0082));
    // and the pair of smaller rostral spines between them
    shellParts.push(spike(0.155, 0.048, zs * 0.006,
      new THREE.Vector3(0.9, 0.42, zs * 0.1), 0.0022, 0.008));
  }
  // the antennular plate spines under the face
  for (const zs of [-1, 1]) {
    shellParts.push(spike(0.163, 0.024, zs * 0.0075,
      new THREE.Vector3(1, 0.15, zs * 0.12), 0.0018, 0.0062));
  }
  body.add(new THREE.Mesh(mergeGeometries(shellParts), shellMat));

  // ---- eyes: dark stalked beads tucked under the horns
  const stalkGeo = [], eyeGeo = [];
  for (const zs of [-1, 1]) {
    const st = new THREE.CylinderGeometry(0.0032, 0.0040, 0.012, 7);
    st.rotateX(zs * 0.25);
    st.rotateZ(-0.9);
    st.translate(0.152, 0.034, zs * 0.0145);
    stalkGeo.push(st);
    const eye = new THREE.SphereGeometry(0.0058, 9, 8);
    eye.scale(1.2, 1, 1.05);
    eye.translate(0.159, 0.0315, zs * 0.0175);
    eyeGeo.push(eye);
  }
  body.add(new THREE.Mesh(mergeGeometries(stalkGeo), limbMat));
  body.add(new THREE.Mesh(mergeGeometries(eyeGeo), eyeMat));
  for (const zs of [-1, 1]) {
    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.0014, 5, 4),
      new THREE.MeshBasicMaterial({ color: 0xf6ecd8 }));
    glint.position.set(0.1635, 0.034, zs * 0.019);
    body.add(glint);
  }

  // ---- the abdomen: six telescoping bands on a pivot chain, pleura hanging
  // in points, each segment wearing its own strip of the abdomen cell
  const tailSegs = [];
  let parent = body;
  const SEG = 0.030, STEP = 0.024;
  for (let i = 0; i < 6; i++) {
    const piv = new THREE.Group();
    if (i === 0) piv.position.set(0.020, 0.022, 0);
    else piv.position.set(-STEP, -0.0012, 0);
    const k = Math.pow(0.93, i);
    const band = shellBand(SEG, 0.037 * k, 0.0305 * k, {
      rect: UV.abd, u0: i / 6, u1: (i + 1) / 6, pleura: 1, ring: 16,
    });
    piv.add(new THREE.Mesh(band, shellMat));
    parent.add(piv);
    tailSegs.push(piv);
    parent = piv;
  }

  // ---- the tail fan on the last segment: telson over four uropod blades,
  // splayed and stacked so the overlaps read
  const fan = new THREE.Group();
  fan.position.set(-STEP - 0.004, -0.004, 0);
  fan.rotation.z = -0.08;
  {
    const fanParts = [];
    const telson = bladeGeometry(0.064, 0.0145);
    fanParts.push(telson);
    for (const zs of [-1, 1]) {
      const inner = bladeGeometry(0.058, 0.0135);
      inner.rotateY(zs * 0.30);
      inner.translate(0.002, -0.0012, 0);
      fanParts.push(inner);
      const outer = bladeGeometry(0.056, 0.0128);
      outer.rotateY(zs * 0.58);
      outer.translate(0.003, -0.0024, 0);
      fanParts.push(outer);
    }
    fan.add(new THREE.Mesh(mergeGeometries(fanParts), shellMat));
  }
  tailSegs[5].add(fan);

  // ---- ten walking legs as ONE instanced mesh (the hermit trick): the
  // brain writes a matrix per hip each frame, so the ripple costs one draw
  const legGeo = legGeometry();
  const legInst = new THREE.InstancedMesh(legGeo, limbMat, 10);
  legInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  legInst.frustumCulled = false;
  const legs = [];
  const hipX = [0.132, 0.106, 0.080, 0.052, 0.026];
  const fanA = [0.62, 0.30, 0.02, -0.26, -0.55];
  const pairK = [0.90, 1.00, 1.04, 1.00, 0.90];
  for (const side of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      legs.push({
        pos: new THREE.Vector3(hipX[i], -0.002, side * 0.024),
        // rotation.y maps the leg's +x onto its bearing: -side·π/2 is
        // straight out; the fan rakes the front pairs toward the bow and
        // the rear pairs toward the stern
        yaw: -side * (Math.PI / 2 - fanA[i]),
        phase: i * 0.85 + (side > 0 ? 0 : Math.PI * 0.5),
        k: pairK[i] * (0.96 + draw() * 0.08),
        side, i,
      });
    }
  }
  group.add(legInst);

  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(),
    _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3();

  // Pose the legs. `swing` is the gait clock, `amp` the stride, `lift` how
  // high the stepping leg comes off the sand, `pawK` blends the front two
  // pairs into the quick alternating picking of a lobster working substrate,
  // and `fold` (0 sprawled → 1 denned) draws the legs back along the flanks
  // the way a lobster stands them in a crevice.
  function poseLegs(swing, amp, lift = 0.5, pawK = 0, fold = 0) {
    for (let i = 0; i < legs.length; i++) {
      const l = legs[i];
      let sw = Math.sin(swing + l.phase) * amp * 0.42;
      // every leg carries a resting flex (the low sprawl), and a leg lifts
      // while it swings forward, plants while it drives back
      let lf = 0.10 + Math.max(Math.sin(swing + l.phase + Math.PI / 2), 0) * amp * lift * 0.30;
      if (pawK > 0 && l.i < 2) {
        sw += Math.sin(swing * 2.6 + l.phase * 2 + l.side) * 0.22 * pawK;
        lf += Math.max(Math.sin(swing * 2.6 + l.phase * 2 + l.side), 0) * 0.16 * pawK;
      }
      lf += fold * 0.30; // knees hug in
      _e.set(0, l.yaw + (sw - fold * 0.50) * l.side, lf); // folded: raked aft
      _q.setFromEuler(_e);
      _v.copy(l.pos);
      // a scaled leg keeps its feet on the sand: the hip drops to make up
      // whatever the scale took off the 0.070 the geometry reaches down
      _v.y += (1 - l.k) * 0.068;
      _s.setScalar(l.k);
      _m.compose(_v, _q, _s);
      legInst.setMatrixAt(i, _m);
    }
    legInst.instanceMatrix.needsUpdate = true;
  }
  poseLegs(0, 0);

  // ---- the antennules: short forked feelers between the antenna bases
  const antennules = [];
  for (const zs of [-1, 1]) {
    const piv = new THREE.Group();
    piv.position.set(0.162, 0.030, zs * 0.0085);
    piv.add(new THREE.Mesh(mergeGeometries([
      tube(0, 0, 0, 0.020, 0.010, zs * 0.002, 0.0018, 0.0013, 6),
      new THREE.SphereGeometry(0.00125, 6, 5).translate(0.020, 0.010, zs * 0.002),
      tube(0.020, 0.010, zs * 0.002, 0.044, 0.024, zs * 0.004, 0.0011, 0.0003, 5),
      tube(0.020, 0.010, zs * 0.002, 0.046, 0.014, zs * 0.007, 0.0011, 0.0003, 5),
    ]), limbMat));
    body.add(piv);
    antennules.push({ pivot: piv, side: zs });
  }

  // ---- the antennae: the read of the animal. Each rides one base pivot the
  // brain aims; on it, two stout thorned peduncle segments and then the whip,
  // longer than the body, bowing out and easing back at the tip.
  const antennae = [];
  for (const zs of [-1, 1]) {
    const piv = new THREE.Group();
    piv.position.set(0.148, 0.026, zs * 0.020);
    const pedParts = [
      tube(0, 0, 0, 0.026, 0.006, zs * 0.010, 0.0078, 0.0066, 8),
      new THREE.SphereGeometry(0.0063, 8, 6).translate(0.026, 0.006, zs * 0.010),
      tube(0.026, 0.006, zs * 0.010, 0.058, 0.014, zs * 0.022, 0.0060, 0.0047, 8),
    ];
    // the thorns every peduncle carries, raked up the segment
    for (let i = 0; i < 5; i++) {
      const t = i / 4;
      pedParts.push(spike(
        0.004 + t * 0.050, 0.010 + t * 0.008 + (i % 2) * 0.003,
        zs * (0.004 + t * 0.017),
        new THREE.Vector3(0.7, 0.6, zs * 0.25), 0.0021, 0.0068 - t * 0.0012));
    }
    piv.add(new THREE.Mesh(mergeGeometries(pedParts), limbMat));

    const j1 = (draw() - 0.5) * 0.02, j2 = (draw() - 0.5) * 0.03, j3 = draw() * 0.02;
    const whip = new THREE.Mesh(whipGeometry([
      new THREE.Vector3(0.058, 0.014, zs * 0.022),
      new THREE.Vector3(0.150, 0.026 + j1, zs * (0.052 + j2 * 0.4)),
      new THREE.Vector3(0.260, 0.034 + j1, zs * (0.086 + j2)),
      new THREE.Vector3(0.360, 0.030, zs * (0.100 + j2)),
      new THREE.Vector3(0.448 + j3, 0.020, zs * 0.082),
    ], 0.0050, 0.0007, 8), whipMat);
    piv.add(whip);
    body.add(piv);
    antennae.push({ pivot: piv, side: zs });
  }

  // ---- the mouthparts: a hint of the third maxillipeds working under the face
  const palps = [];
  for (const zs of [-1, 1]) {
    const palp = new THREE.Mesh(mergeGeometries([
      tube(0, 0, 0, 0.010, -0.012, zs * 0.002, 0.0018, 0.0013, 5),
      tube(0.010, -0.012, zs * 0.002, 0.022, -0.008, zs * 0.003, 0.0012, 0.0004, 5),
    ]), limbMat);
    palp.position.set(0.160, 0.012, zs * 0.006);
    body.add(palp);
    palps.push(palp);
  }

  // Fold the abdomen: 0 lies flat with the gentle standing arch, 1 is the
  // full under-snap of a tail flip. The fan flares as the tail comes under.
  function curl(k) {
    for (let i = 0; i < 6; i++) {
      tailSegs[i].rotation.z = 0.018 + k * (0.30 + i * 0.075);
    }
    fan.rotation.z = -0.08 + k * 0.55;
    fan.scale.z = 1 + k * 0.18;
  }
  curl(0);

  return {
    group, body, legs, legInst, poseLegs, antennae, antennules, palps,
    tailSegs, fan, curl, standY: STAND,
    dispose: [shellMat, limbMat, whipMat, eyeMat],
  };
}
