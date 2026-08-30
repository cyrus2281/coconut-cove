// The pond's frogs as assets: three real species of the tropical Indo-Pacific,
// one body plan. A lofted body that runs snout → eye ridge → shoulder dip →
// sacral hump → rump (the hump and the raised head ARE the sitting pose — a
// frog at rest is its own sculpture), textured eyes with the horizontal pupil
// painted right around the equator, a throat sac on a jaw anchor so inflating
// it balloons down and forward, one-piece front legs on shoulder pivots, and
// the signature Z-folded hind legs built in their folded pose on a hip → knee
// → ankle chain, so rest is all-zeros and a hop is three rotations.
//
//   whitelip   Litoria infrafrenata — the white-lipped tree frog, largest
//              tree frog on earth, coastal New Guinea and its islands. Leaf
//              green over a crisp white lip stripe, huge amber eyes, round
//              toe pads. Clings to a reed and barks at dusk.
//   crabeater  Fejervarya cancrivora — the crab-eating frog, the one frog
//              that tolerates seawater; olive, dark saddles, ridged skin,
//              a conspicuous tympanum, fully webbed feet. Sits at the
//              waterline and rattles at night.
//   chubby     Kaloula pulchra — the banded bullfrog, a balloon of a frog
//              with caramel flank bands and a tiny head. Buries in litter by
//              day, waddles at night, puffs up when loomed over, and honks
//              like a lowing cow in the rain.
//
// frogs.js (in world/) owns the sit/hop/dive/puff brains and the chorus; the
// /components viewer drives the same pivots from buttons.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../core/rng.js';
import { tube } from './crab.js';

// ---------------------------------------------------------------- species
// Stations are [z, halfWidth, halfHeight, yCentre] in metres, snout at +z,
// with the sitting posture baked in: chest brushing the ground, head raised,
// sacral hump the high point, rump tucked low. Leg anchors are body-space
// points for the right side; the left is a mirrored copy.
export const FROG_SPECIES = {
  whitelip: {
    svl: 0.115,
    stations: [
      [0.058, 0.006, 0.005, 0.021],  // blunt snout tip
      [0.050, 0.013, 0.009, 0.020],  // nostrils
      [0.036, 0.023, 0.013, 0.019],  // the wide skull at the eyes
      [0.024, 0.024, 0.014, 0.017],  // tympanum line
      [0.010, 0.022, 0.014, 0.013],  // shoulder dip — chest brushing the ground
      [-0.008, 0.024, 0.016, 0.014], // trunk
      [-0.030, 0.020, 0.015, 0.018], // sacral hump, the high point
      [-0.046, 0.014, 0.011, 0.012], // hip taper
      [-0.057, 0.007, 0.006, 0.006], // vent, tucked to the ground
    ],
    eye: { r: 0.0068, x: 0.0165, y: 0.0285, z: 0.033, iris: '#c9861e', dark: '#3a2408' },
    sac: { r: 0.011, x: 0, y: 0.007, z: 0.027, color: '#e9f0d6' },
    arm: { sh: [0.017, 0.010, 0.008], el: [0.026, 0.004, 0.009], wr: [0.019, -0.0005, 0.017], toe: 0.011, pad: 0.0026 },
    hind: {
      // the hip anchor sits INSIDE the flank (body halfWidth there is
      // 0.014): a root on the surface leaves daylight between thigh and body
      hip: [0.009, 0.011, -0.045], knee: [0.036, 0.009, -0.016], heel: [0.040, 0.005, -0.050],
      toe: 0.030, pad: 0.0032, web: 0.45,
      thighR: 0.0058, shankR: 0.0042, footR: 0.0026,
    },
    mat: { rough: 0.36, coat: 0.5, coatRough: 0.35, bump: 0.0009 },
    limbBand: [0.62, 0.95], // limbs sample the green back, not the stripe
    paint: paintWhitelip,
  },
  crabeater: {
    svl: 0.075,
    stations: [
      [0.038, 0.004, 0.0035, 0.012], // pointed ranid snout
      [0.032, 0.010, 0.007, 0.012],
      [0.022, 0.016, 0.010, 0.012],  // eyes
      [0.013, 0.017, 0.010, 0.011],  // tympanum
      [0.003, 0.016, 0.011, 0.009],  // shoulder — chest resting ON the ground
      [-0.010, 0.018, 0.013, 0.009], // trunk
      [-0.022, 0.015, 0.012, 0.013], // sacral hump
      [-0.032, 0.010, 0.008, 0.009],
      [-0.038, 0.005, 0.004, 0.004],
    ],
    eye: { r: 0.0046, x: 0.0125, y: 0.019, z: 0.020, iris: '#a67b34', dark: '#241708' },
    sac: { r: 0.008, x: 0, y: 0.0045, z: 0.017, color: '#cfc19e' },
    arm: { sh: [0.013, 0.007, 0.002], el: [0.020, 0.003, 0.003], wr: [0.014, -0.0005, 0.010], toe: 0.008, pad: 0 },
    hind: {
      hip: [0.007, 0.008, -0.030], knee: [0.028, 0.007, -0.010], heel: [0.031, 0.0045, -0.034],
      toe: 0.026, pad: 0, web: 0.82,
      thighR: 0.0050, shankR: 0.0038, footR: 0.0022,
    },
    mat: { rough: 0.5, coat: 0.28, coatRough: 0.5, bump: 0.0012 },
    limbBand: [0.5, 0.95], // the saddles cross-bar the legs, as in life
    paint: paintCrabeater,
  },
  chubby: {
    svl: 0.068,
    stations: [
      [0.034, 0.0035, 0.003, 0.008], // barely a snout
      [0.028, 0.009, 0.006, 0.008],
      [0.022, 0.012, 0.008, 0.009],  // eyes on a tiny head
      [0.015, 0.016, 0.011, 0.009],  // the neck fold
      [0.004, 0.023, 0.016, 0.011],
      [-0.010, 0.026, 0.019, 0.012], // the balloon
      [-0.024, 0.020, 0.016, 0.011],
      [-0.034, 0.009, 0.008, 0.006],
    ],
    eye: { r: 0.0032, x: 0.0105, y: 0.0145, z: 0.023, iris: '#4a3018', dark: '#120b04' },
    sac: { r: 0.010, x: 0, y: 0.0035, z: 0.020, color: '#4a4a52' },
    arm: { sh: [0.013, 0.006, 0.012], el: [0.019, 0.002, 0.012], wr: [0.014, -0.0005, 0.017], toe: 0.007, pad: 0 },
    hind: {
      hip: [0.010, 0.009, -0.025], knee: [0.028, 0.007, -0.008], heel: [0.029, 0.005, -0.026],
      toe: 0.014, pad: 0, web: 0,
      thighR: 0.0052, shankR: 0.0038, footR: 0.0024,
    },
    mat: { rough: 0.78, coat: 0, coatRough: 0.5, bump: 0.0014 },
    limbBand: [0.3, 0.5], // chocolate flank tone down the little limbs
    paint: paintChubby,
  },
};

// ---------------------------------------------------------------- skins
// One canvas per frog, u snout (left) → vent (right), canvas top = spine,
// bottom = belly (the loft's v runs belly 0 → spine 1 and the upload flips
// rows, same convention as the gecko). The bump canvas rides along and
// carries granules, warts and ridges.
function skinCanvases(S) {
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const b = document.createElement('canvas');
  b.width = b.height = S;
  const bctx = b.getContext('2d');
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, S, S);
  return { c, ctx: c.getContext('2d'), b, bctx };
}

function granules(ctx, bctx, S, rand, y0, y1, n, light, dark) {
  for (let i = 0; i < n; i++) {
    const x = rand() * S, y = S * (y0 + rand() * (y1 - y0));
    const r = 0.7 + rand() * 1.6;
    ctx.fillStyle = rand() < 0.5 ? light : dark;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    bctx.fillStyle = rand() < 0.5 ? 'rgba(210,210,210,0.5)' : 'rgba(96,96,96,0.4)';
    bctx.beginPath();
    bctx.arc(x, y, r, 0, Math.PI * 2);
    bctx.fill();
  }
}

// the eardrum, painted: a disc behind the eye with a darker rim; the bump
// ring makes it read as set into the skin without costing a mesh
function tympanum(ctx, bctx, S, u, y, r, fill, rim, k = 1) {
  ctx.fillStyle = fill;
  ctx.globalAlpha = 0.55 * k;
  ctx.beginPath();
  ctx.arc(u * S, y * S, r * S, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 0.7 * k;
  ctx.strokeStyle = rim;
  ctx.lineWidth = Math.max(S * 0.008, 1);
  ctx.stroke();
  ctx.globalAlpha = 1;
  bctx.strokeStyle = 'rgba(70,70,70,0.7)';
  bctx.lineWidth = Math.max(S * 0.01, 1);
  bctx.beginPath();
  bctx.arc(u * S, y * S, r * S, 0, Math.PI * 2);
  bctx.stroke();
}

function nostrils(ctx, S, u, y) {
  ctx.fillStyle = 'rgba(20,16,10,0.75)';
  ctx.beginPath();
  ctx.arc(u * S, y * S, S * 0.009, 0, Math.PI * 2);
  ctx.fill();
}

// leaf green over the crisp white lip stripe; vermiculated back, granular
// cream belly. The stripe runs the whole flank (jaw to groin, as it really
// does) and brightens toward the head where it is the lip itself.
function paintWhitelip(ctx, bctx, S, rand) {
  const g = ctx.createLinearGradient(0, 0, 0, S);
  g.addColorStop(0, '#4fae3a');
  g.addColorStop(0.30, '#47a23a');
  g.addColorStop(0.54, '#3f9440');
  g.addColorStop(0.56, '#66a45a'); // flank going pale toward the stripe
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  // belly below the stripe: cream, warmer toward the throat
  const gb = ctx.createLinearGradient(0, S * 0.62, 0, S);
  gb.addColorStop(0, '#efe9d2');
  gb.addColorStop(1, '#e2d8bd');
  ctx.fillStyle = gb;
  ctx.fillRect(0, S * 0.62, S, S * 0.38);
  // the white stripe, slightly wavy so it doesn't read as a decal
  ctx.fillStyle = 'rgba(250,250,244,0.96)';
  for (let x = 0; x < S; x += 6) {
    const w = Math.sin(x * 0.06) * S * 0.006;
    ctx.fillRect(x, S * 0.555 + w, 7, S * 0.065);
  }
  // brighter and a touch wider along the jaw
  ctx.fillStyle = 'rgba(255,255,252,0.9)';
  ctx.fillRect(0, S * 0.545, S * 0.30, S * 0.085);
  // dark vermiculation over the back, low alpha, never near the stripe
  for (let i = 0; i < 42; i++) {
    const x = rand() * S, y = rand() * S * 0.44;
    ctx.fillStyle = `rgba(30,72,32,${0.08 + rand() * 0.1})`;
    ctx.beginPath();
    ctx.ellipse(x, y, 3 + rand() * 9, 2 + rand() * 4, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  // scattered pale flecks some individuals carry
  for (let i = 0; i < 26; i++) {
    const x = rand() * S, y = rand() * S * 0.4;
    ctx.fillStyle = `rgba(236,246,228,${0.18 + rand() * 0.2})`;
    ctx.beginPath();
    ctx.arc(x, y, 0.8 + rand() * 1.4, 0, Math.PI * 2);
    ctx.fill();
  }
  // the mouth seam, tucked under the white lip
  ctx.fillStyle = 'rgba(28,58,30,0.45)';
  ctx.fillRect(0, S * 0.645, S * 0.20, S * 0.010);
  granules(ctx, bctx, S, rand, 0.66, 1, 420, 'rgba(252,248,236,0.28)', 'rgba(150,138,110,0.16)');
  // smooth moist back: only the faintest pore noise
  for (let i = 0; i < 900; i++) {
    const x = rand() * S, y = rand() * S * 0.6;
    bctx.fillStyle = rand() < 0.5 ? 'rgba(140,140,140,0.25)' : 'rgba(118,118,118,0.25)';
    bctx.fillRect(x, y, 1, 1);
  }
  tympanum(ctx, bctx, S, 0.27, 0.44, 0.033, 'rgba(120,160,90,1)', 'rgba(46,90,40,1)', 0.6);
  nostrils(ctx, S, 0.05, 0.34);
}

// olive over dark saddles, the pale spine stripe most crab-eaters wear, the
// interrupted dorsolateral ridges (painted AND bumped, so they catch light),
// barred lips and a conspicuous tympanum.
function paintCrabeater(ctx, bctx, S, rand) {
  const g = ctx.createLinearGradient(0, 0, 0, S);
  g.addColorStop(0, '#87834f');
  g.addColorStop(0.34, '#6f6b42');
  g.addColorStop(0.58, '#605c3a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  const gb = ctx.createLinearGradient(0, S * 0.62, 0, S);
  gb.addColorStop(0, '#d8cfae');
  gb.addColorStop(1, '#cfc5a4');
  ctx.fillStyle = gb;
  ctx.fillRect(0, S * 0.62, S, S * 0.38);
  // dark saddles across the back
  for (let i = 0; i < 9; i++) {
    const x = S * (0.08 + i * 0.105) + (rand() - 0.5) * 8;
    const y = S * (0.06 + rand() * 0.3);
    ctx.fillStyle = `rgba(52,46,28,${0.34 + rand() * 0.24})`;
    ctx.beginPath();
    ctx.ellipse(x, y, 5 + rand() * 10, 4 + rand() * 7, rand() * 0.8, 0, Math.PI * 2);
    ctx.fill();
  }
  // pale vertebral stripe: not every individual carries one
  if (rand() < 0.6) {
    ctx.fillStyle = 'rgba(210,201,150,0.7)';
    ctx.fillRect(0, 0, S, S * 0.02);
  }
  // the wide ranid mouth seam along the jaw
  ctx.fillStyle = 'rgba(38,32,18,0.6)';
  ctx.fillRect(0, S * 0.615, S * 0.24, S * 0.012);
  // interrupted dorsolateral ridges, echoed bright in the bump so they stand
  for (const ry of [0.17, 0.30]) {
    let x = S * 0.14;
    while (x < S * 0.92) {
      const w = S * (0.05 + rand() * 0.06);
      ctx.fillStyle = 'rgba(198,190,138,0.55)';
      ctx.fillRect(x, S * ry, w, S * 0.016);
      bctx.fillStyle = 'rgba(214,214,214,0.85)';
      bctx.fillRect(x, S * ry, w, S * 0.016);
      x += w + S * (0.03 + rand() * 0.05);
    }
  }
  // barred lips at the head end
  for (let i = 0; i < 4; i++) {
    const x = S * (0.035 + i * 0.055);
    ctx.fillStyle = 'rgba(40,34,20,0.55)';
    ctx.fillRect(x, S * 0.50, S * 0.022, S * 0.12);
  }
  // dusky throat mottle (the males' calling skin)
  for (let i = 0; i < 26; i++) {
    const x = rand() * S * 0.3, y = S * (0.66 + rand() * 0.3);
    ctx.fillStyle = `rgba(90,82,60,${0.1 + rand() * 0.12})`;
    ctx.beginPath();
    ctx.arc(x, y, 2 + rand() * 4, 0, Math.PI * 2);
    ctx.fill();
  }
  granules(ctx, bctx, S, rand, 0.64, 1, 320, 'rgba(240,234,214,0.24)', 'rgba(120,110,84,0.18)');
  // warty back: pustules in paint and bump both
  for (let i = 0; i < 240; i++) {
    const x = rand() * S, y = rand() * S * 0.5;
    const r = 0.8 + rand() * 1.8;
    ctx.fillStyle = rand() < 0.5 ? 'rgba(160,152,104,0.3)' : 'rgba(56,50,30,0.22)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    bctx.fillStyle = 'rgba(200,200,200,0.6)';
    bctx.beginPath();
    bctx.arc(x, y, r, 0, Math.PI * 2);
    bctx.fill();
  }
  tympanum(ctx, bctx, S, 0.28, 0.42, 0.034, 'rgba(178,164,116,1)', 'rgba(58,50,30,1)', 1);
  nostrils(ctx, S, 0.05, 0.35);
}

// the banded bullfrog's livery: mocha back, caramel band with dark piping
// sweeping eye to groin, chocolate flank, pink-cream belly, warts everywhere.
function paintChubby(ctx, bctx, S, rand) {
  const g = ctx.createLinearGradient(0, 0, 0, S);
  g.addColorStop(0, '#84705a');
  g.addColorStop(0.24, '#79654e');
  g.addColorStop(0.26, '#2e2015');    // upper piping
  g.addColorStop(0.29, '#d9a869');    // the caramel band
  g.addColorStop(0.44, '#c99458');
  g.addColorStop(0.47, '#2a1c11');    // lower piping
  g.addColorStop(0.50, '#402c1b');    // chocolate flank
  g.addColorStop(0.70, '#382718');
  g.addColorStop(0.74, '#e6d2b8');    // belly
  g.addColorStop(1, '#dcc4a8');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  // grey wash mottling the back
  for (let i = 0; i < 30; i++) {
    const x = rand() * S, y = rand() * S * 0.24;
    ctx.fillStyle = `rgba(150,148,140,${0.08 + rand() * 0.1})`;
    ctx.beginPath();
    ctx.ellipse(x, y, 4 + rand() * 8, 3 + rand() * 5, rand(), 0, Math.PI * 2);
    ctx.fill();
  }
  // the caramel band is cleanest at the head and breaks up toward the groin
  for (let i = 0; i < 14; i++) {
    const x = S * (0.55 + rand() * 0.45), y = S * (0.28 + rand() * 0.18);
    ctx.fillStyle = `rgba(56,40,24,${0.15 + rand() * 0.2})`;
    ctx.beginPath();
    ctx.ellipse(x, y, 3 + rand() * 6, 2 + rand() * 4, rand(), 0, Math.PI * 2);
    ctx.fill();
  }
  // dusky marbling on the belly
  for (let i = 0; i < 40; i++) {
    const x = rand() * S, y = S * (0.76 + rand() * 0.24);
    ctx.fillStyle = `rgba(120,96,76,${0.08 + rand() * 0.1})`;
    ctx.beginPath();
    ctx.arc(x, y, 2 + rand() * 4, 0, Math.PI * 2);
    ctx.fill();
  }
  granules(ctx, bctx, S, rand, 0.74, 1, 380, 'rgba(246,236,220,0.26)', 'rgba(140,112,90,0.18)');
  // fine warts over everything: a dry, grainy little frog
  for (let i = 0; i < 520; i++) {
    const x = rand() * S, y = rand() * S * 0.72;
    const r = 0.6 + rand() * 1.5;
    bctx.fillStyle = 'rgba(206,206,206,0.55)';
    bctx.beginPath();
    bctx.arc(x, y, r, 0, Math.PI * 2);
    bctx.fill();
  }
  nostrils(ctx, S, 0.04, 0.35);
}

function frogTextures(cfg, seed) {
  const S = 192;
  const { c, ctx, b, bctx } = skinCanvases(S);
  cfg.paint(ctx, bctx, S, mulberry32(seed));
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const bump = new THREE.CanvasTexture(b);
  return { map, bump };
}

// the eye: iris colour with a darker limbal rim and metallic flecks, and the
// horizontal pupil painted clean around the equator, so it reads as the bar
// it should be from any bearing without aiming the eyeball
function eyeTexture(iris, dark) {
  const S = 48;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, S);
  g.addColorStop(0, dark);      // shaded under the brow
  g.addColorStop(0.32, iris);
  g.addColorStop(0.8, iris);
  g.addColorStop(1, dark);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  const rand = mulberry32(6281);
  for (let i = 0; i < 46; i++) {
    ctx.fillStyle = rand() < 0.5 ? 'rgba(255,232,170,0.28)' : 'rgba(40,24,8,0.3)';
    ctx.fillRect(rand() * S, S * (0.28 + rand() * 0.44), 1.6, 1.2);
  }
  ctx.fillStyle = '#0a0704';
  ctx.fillRect(0, S * 0.44, S, S * 0.15); // the pupil bar
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ------------------------------------------------------------- geometry
// Loft flattened elliptical rings along +z — the gecko's loft with a rounder
// ring. u runs snout → vent, v belly → spine; winding and end caps follow
// gecko.js exactly (the mirror of that order culls the frog away).
function loft(stations, ring = 12) {
  const pos = [], uv = [], idx = [];
  const rows = [];
  for (let i = 0; i < stations.length; i++) {
    const [z, w, h, y] = stations[i];
    const row = [];
    for (let k = 0; k <= ring; k++) {
      const a = (k / ring) * Math.PI * 2 - Math.PI / 2;
      row.push(pos.length / 3);
      pos.push(Math.cos(a) * w, y + Math.sin(a) * h, z);
      uv.push(i / (stations.length - 1), 1 - Math.abs(((k / ring) * 2) % 2 - 1));
    }
    rows.push(row);
  }
  for (let i = 0; i < rows.length - 1; i++) {
    for (let k = 0; k < ring; k++) {
      idx.push(rows[i][k], rows[i + 1][k], rows[i][k + 1]);
      idx.push(rows[i][k + 1], rows[i + 1][k], rows[i + 1][k + 1]);
    }
  }
  const cap = (row, st, u, facing) => {
    const c = pos.length / 3;
    pos.push(0, st[3], st[0]);
    uv.push(u, 0.5);
    for (let k = 0; k < ring; k++) {
      if (facing > 0) idx.push(c, row[k], row[k + 1]);
      else idx.push(c, row[k + 1], row[k]);
    }
  };
  cap(rows[0], stations[0], 0, 1);
  cap(rows[rows.length - 1], stations[stations.length - 1], 1, -1);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

// Limb tubes wrap their own cylinder UVs across the full canvas, which
// would dress an arm in the body's belly bands and lip stripe; squeeze
// their v into the species' chosen quiet band of the skin instead.
function bandUvs(geo, band) {
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) {
    uv.setY(i, band[0] + (uv.getY(i) % 1) * (band[1] - band[0]));
  }
  return geo;
}

// a two-sided membrane between two points fanning from an origin: the toe
// web. Faces are emitted twice with their own vertices (shared verts across
// reversed faces would average the normals to nothing).
function webGeometry(origin, pa, pb, uvY) {
  const m = new THREE.Vector3().addVectors(pa, pb).multiplyScalar(0.5)
    .lerp(origin, 0.14); // the web's free edge sags toward the palm
  const tri = (a, b, c) => [a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z];
  const pos = [
    ...tri(origin, pa, m), ...tri(origin, m, pb),
    ...tri(origin, m, pa), ...tri(origin, pb, m),
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const uv = [];
  for (let i = 0; i < 12; i++) uv.push(0.5, uvY);
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  // indexed (trivially) so it can merge with the indexed tube geometries
  geo.setIndex([...Array(12).keys()]);
  geo.computeVertexNormals();
  return geo;
}

// One front leg from the shoulder down, merged to a single mesh: upper arm,
// forearm, and a hand of four toes fanned forward and inward (a sitting
// frog's hands turn in). Built in shoulder-local coordinates so the pivot
// at the shoulder is the whole rig.
function armGeometry(cfg, side) {
  const a = cfg.arm;
  const S = (v) => new THREE.Vector3(v[0] * side, v[1], v[2]);
  const sh = S(a.sh), el = S(a.el).sub(sh), wr = S(a.wr).sub(sh);
  const parts = [
    tube(0, 0, 0, el.x, el.y, el.z, cfg.hind.thighR * 0.62, cfg.hind.shankR * 0.7, 6),
    new THREE.SphereGeometry(cfg.hind.shankR * 0.72, 6, 5).translate(el.x, el.y, el.z),
    tube(el.x, el.y, el.z, wr.x, wr.y, wr.z, cfg.hind.shankR * 0.66, cfg.hind.footR * 0.7, 6),
  ];
  for (let t = 0; t < 4; t++) {
    const ang = side * (-0.62 + t * 0.42); // fanned about +z, turned inward
    // nearly flat: the wrist already rests at the ground plane, and fingers
    // that slope any further simply disappear into it
    const dir = new THREE.Vector3(Math.sin(ang), -0.04, Math.cos(ang)).normalize();
    const tip = wr.clone().addScaledVector(dir, a.toe * (0.7 + 0.3 * (t === 2 ? 1 : 0.7)));
    parts.push(tube(wr.x, wr.y, wr.z, tip.x, tip.y, tip.z, 0.0013, 0.0007, 4));
    if (a.pad) {
      const pad = new THREE.SphereGeometry(a.pad, 6, 5);
      pad.scale(1, 0.55, 1);
      pad.translate(tip.x, tip.y, tip.z);
      parts.push(pad);
    }
  }
  return bandUvs(mergeGeometries(parts), cfg.limbBand);
}

// The hind leg's three segments, each in its own joint's local frame. Rest
// pose IS the fold: thigh forward along the flank, shank back to a heel by
// the vent, the long foot forward again under the thigh. frogs.js extends
// the chain by rotating the three pivots (poseHind below).
function hindGeometries(cfg, side) {
  const h = cfg.hind;
  const S = (v) => new THREE.Vector3(v[0] * side, v[1], v[2]);
  const hip = S(h.hip);
  const knee = S(h.knee).sub(hip);
  const heel = S(h.heel).sub(S(h.knee));

  // the ball at the origin is the hip joint itself: it rides the PIVOT, so
  // however far the extension swings the thigh, the root stays a covered
  // socket against the flank instead of an open tube end
  const thigh = bandUvs(mergeGeometries([
    new THREE.SphereGeometry(h.thighR * 1.15, 8, 6),
    tube(0, 0, 0, knee.x, knee.y, knee.z, h.thighR, h.thighR * 0.78, 7),
    new THREE.SphereGeometry(h.thighR * 0.8, 7, 6).translate(knee.x, knee.y, knee.z),
  ]), cfg.limbBand);
  const shank = bandUvs(mergeGeometries([
    tube(0, 0, 0, heel.x, heel.y, heel.z, h.shankR, h.shankR * 0.72, 6),
    new THREE.SphereGeometry(h.shankR * 0.74, 6, 5).translate(heel.x, heel.y, heel.z),
  ]), cfg.limbBand);

  // the foot: palm, five toes (the fourth the longest, as in life), pads
  // for the climbers, webs for the swimmers. The fan is nearly level — the
  // heel sits barely above the ground, so sloping toes bury their tips.
  const palmEnd = new THREE.Vector3(0.002 * side, -0.003, 0.010);
  const footParts = [tube(0, 0, 0, palmEnd.x, palmEnd.y, palmEnd.z, h.footR, h.footR * 0.9, 6)];
  const lens = [0.45, 0.62, 0.78, 1.0, 0.72];
  const tips = [];
  for (let t = 0; t < 5; t++) {
    const ang = side * (-0.62 + t * 0.32);
    const dir = new THREE.Vector3(Math.sin(ang), -0.05, Math.cos(ang)).normalize();
    const tip = palmEnd.clone().addScaledVector(dir, h.toe * lens[t]);
    tips.push(tip);
    footParts.push(tube(palmEnd.x, palmEnd.y, palmEnd.z, tip.x, tip.y, tip.z, 0.0015, 0.0007, 4));
    if (h.pad) {
      const pad = new THREE.SphereGeometry(h.pad, 6, 5);
      pad.scale(1, 0.55, 1);
      pad.translate(tip.x, tip.y, tip.z);
      footParts.push(pad);
    }
  }
  if (h.web) {
    for (let t = 0; t < 4; t++) {
      const pa = palmEnd.clone().lerp(tips[t], h.web);
      const pb = palmEnd.clone().lerp(tips[t + 1], h.web);
      footParts.push(webGeometry(palmEnd, pa, pb, 0.08));
    }
  }
  return { thigh, shank, foot: bandUvs(mergeGeometries(footParts), cfg.limbBand), knee, heel };
}

// -------------------------------------------------------------------- rig
// `seed` keys the skin's own detail stream so two frogs of a species are not
// twins; pass a stable per-frog value.
export function buildFrog(species = 'whitelip', seed = 1) {
  const cfg = FROG_SPECIES[species];
  const { map, bump } = frogTextures(cfg, 7900 + (seed * 131 | 0));
  const M = cfg.mat;
  const skin = M.coat
    ? new THREE.MeshPhysicalMaterial({
      map, bumpMap: bump, bumpScale: M.bump, roughness: M.rough,
      clearcoat: M.coat, clearcoatRoughness: M.coatRough,
    })
    : new THREE.MeshStandardMaterial({
      map, bumpMap: bump, bumpScale: M.bump, roughness: M.rough,
    });
  const eyeMat = new THREE.MeshStandardMaterial({
    map: eyeTexture(cfg.eye.iris, cfg.eye.dark), roughness: 0.14,
  });
  const sacMat = new THREE.MeshStandardMaterial({ color: cfg.sac.color, roughness: 0.55 });

  const group = new THREE.Group();

  // bodyG is what puffs: body, eyes and sac ride it, the legs stay put so a
  // ballooned bullfrog swells over its own stiff little limbs
  const bodyG = new THREE.Group();
  group.add(bodyG);
  const body = new THREE.Mesh(loft(cfg.stations), skin);
  body.castShadow = true;
  bodyG.add(body);

  // eyes: textured balls sunk into the skull; a blink is a vertical squash
  // (frogs retract their eyes rather than lidding them)
  const eyes = [];
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(cfg.eye.r, 10, 8), eyeMat);
    eye.position.set(cfg.eye.x * s, cfg.eye.y, cfg.eye.z);
    eye.rotation.y = s * 0.35; // pupil band tips slightly forward
    bodyG.add(eye);
    eyes.push(eye);
  }

  // the throat sac hangs off a jaw anchor; scaling the GROUP balloons it
  // down and forward from the chin instead of in place
  const sacG = new THREE.Group();
  sacG.position.set(cfg.sac.x, cfg.sac.y, cfg.sac.z);
  const sac = new THREE.Mesh(new THREE.SphereGeometry(cfg.sac.r, 10, 8), sacMat);
  sac.scale.set(1, 0.55, 0.85);
  sac.position.set(0, -cfg.sac.r * 0.55, cfg.sac.r * 0.45);
  sacG.add(sac);
  sacG.scale.setScalar(0.55);
  bodyG.add(sacG);

  // front legs on shoulder pivots
  const arms = [];
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(cfg.arm.sh[0] * s, cfg.arm.sh[1], cfg.arm.sh[2]);
    const mesh = new THREE.Mesh(armGeometry(cfg, s), skin);
    mesh.castShadow = true;
    pivot.add(mesh);
    group.add(pivot);
    arms.push({ pivot, side: s });
  }

  // hind legs: hip → knee → ankle chains, rest rotations all zero
  const hips = [];
  for (const s of [-1, 1]) {
    const g = hindGeometries(cfg, s);
    const hip = new THREE.Group();
    hip.position.set(cfg.hind.hip[0] * s, cfg.hind.hip[1], cfg.hind.hip[2]);
    const thigh = new THREE.Mesh(g.thigh, skin);
    thigh.castShadow = true;
    hip.add(thigh);
    const knee = new THREE.Group();
    knee.position.copy(g.knee);
    const shank = new THREE.Mesh(g.shank, skin);
    shank.castShadow = true;
    knee.add(shank);
    hip.add(knee);
    const ankle = new THREE.Group();
    ankle.position.copy(g.heel);
    const foot = new THREE.Mesh(g.foot, skin);
    foot.castShadow = true;
    ankle.add(foot);
    knee.add(ankle);
    group.add(hip);
    hips.push({ hip, knee, ankle, side: s });
  }

  return { group, bodyG, body, eyes, sacG, arms, hips, cfg, species };
}

// ------------------------------------------------------------------ poses
// The hop extension: 0 is the folded sit the geometry was built in, 1 is
// full launch — thigh swung back and down, shank unfolded, the long foot
// driven out behind. All three joints turn about their local Y (the fold of
// a frog's leg lives in the horizontal plane) plus a hip pitch for the push.
export function poseHind(parts, k) {
  for (const l of parts.hips) {
    l.hip.rotation.y = 2.1 * k * l.side;
    l.hip.rotation.x = -0.38 * k;
    l.knee.rotation.y = -1.85 * k * l.side;
    l.ankle.rotation.y = 2.35 * k * l.side;
  }
}

// arms sweep back along the body in flight
export function poseArms(parts, k) {
  for (const a of parts.arms) {
    a.pivot.rotation.x = -1.05 * k;
    a.pivot.rotation.z = 0.3 * k * a.side;
  }
}

// spread-eagled at the surface: legs half extended and lifted flat behind,
// arms reaching forward and out
export function poseFloat(parts, k) {
  poseHind(parts, 0.62 * k);
  for (const l of parts.hips) l.hip.rotation.x += 0.5 * k;
  for (const a of parts.arms) {
    a.pivot.rotation.x = 0.34 * k;
    a.pivot.rotation.z = -0.45 * k * a.side;
  }
}
