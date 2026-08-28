// The olm (Proteus anguinus), built like the photographs: the blind cave
// salamander that never grew up. Everything about it is what a few million
// years of dark does to an amphibian. The skin has no pigment left, so it is
// the warm ivory-pink of the blood under it, translucent enough that the
// belly carries the shadow of what it ate. The head is a flat spatulate
// wedge, blunt at the snout, with a straight little mouth underneath and two
// eyes that sank beneath the skin and stayed there — two dark specks in the
// paint, not bumps, because that is all that is left of them. Behind the head
// it keeps its larval gills for life: three rami a side, crimson with blood,
// each a stalk wearing two vanes of feathery filaments. The trunk is a long
// near-cylinder scored by costal grooves, the legs are thread-thin
// afterthoughts — three toes in front, two behind, nothing else on Earth has
// that count — and the last third is a laterally flattened paddle tail with
// a translucent fin fold over its edge, which is the part that does all the
// work.
//
// One group with named parts, because there is exactly one of them. cave.js
// (and the /components bench) drive `body` for the scull and `ruff` for the
// gill flare, so everything that belongs to the animal — fin, legs, gills —
// hangs UNDER `body` and comes along; the first olm left its fin and ruff
// outside the scull and swam away from its own gills. A vertex-shader wave
// keeps the tail rowing gently even when the brain holds still; it fades to
// nothing ahead of the hips so the legs never shear off the trunk.
//
// The seeded stream pays for exactly what the first olm paid — sixty draws,
// harvested up front and spent on the gill jitter — so everything the cave
// places after this call still lands where it always did.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../core/rng.js';
import { uniforms } from '../core/env.js';

export const OLM_LEN = 0.21;

// ------------------------------------------------------------------ the atlas
// One 512² canvas: the skin unrolled across the top, the tail fin's
// translucent strip, the gill filament vanes with their alpha, and an opaque
// swatch for the gill stalks. [u0, v0, u1, v1].
const UV = {
  skin: [0.00, 0.50, 1.00, 1.00], // u: snout → tail tip, v: belly → spine
  fin: [0.00, 0.25, 1.00, 0.50],  // u: along the tail, v: root → free edge
  gill: [0.00, 0.00, 0.75, 0.25], // u: root → ramus tip, v: seam → filament tips
  stalk: [0.75, 0.00, 1.00, 0.25],
};
const GUTTER = 0.008;
const uvIn = (rect, u, v) => [
  rect[0] + GUTTER + (rect[2] - rect[0] - GUTTER * 2) * u,
  rect[1] + GUTTER + (rect[3] - rect[1] - GUTTER * 2) * v,
];

// Landmarks along the skin cell's u. The loft maps u by z-FRACTION of the
// body (snout 0 → tail 1), not by station index — indexes shift every time
// a station is added and quietly slide the eyes off the head. u for a
// feature at z is (0.105 - z) / 0.209.
const U_EYE = 0.048, U_GILL = 0.20, U_SHOULDER = 0.26, U_HIP = 0.64, U_VENT = 0.66;

function olmAtlas() {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, S, S); // the fin and gill cells need real alpha
  const b = document.createElement('canvas');
  b.width = b.height = S;
  const bctx = b.getContext('2d');
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, S, S);
  const rand = mulberry32(19685); // the year the Postojna aquarium got one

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

  // --------------------------------------------------------------- the skin
  // Local x: snout (0) → tail (1). Local y: spine (0) → belly (1).
  cell(UV.skin, (g, bg) => {
    // unpigmented skin: not white — the warm ivory of skin with blood in it,
    // a shade dustier along the spine, brightest and pinkest underneath
    const base = g.createLinearGradient(0, 0, 0, 1);
    base.addColorStop(0, '#d6b5a4');    // the spine, dusky warm ivory
    base.addColorStop(0.35, '#eac9b6');
    base.addColorStop(0.70, '#f4d8c5');
    base.addColorStop(1, '#f9e2d1');    // the belly, nearly translucent
    g.fillStyle = base;
    g.fillRect(0, 0, 1, 1);

    // the blood shows where the skin is thinnest: a flush around the gill
    // roots, another at the vent, a faint one down the belly midline
    const flush = (x, y, r, a) => {
      const f = g.createRadialGradient(x, y, 0, x, y, r);
      f.addColorStop(0, `rgba(214,120,116,${a})`);
      f.addColorStop(1, 'rgba(214,120,116,0)');
      g.fillStyle = f;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    };
    flush(U_GILL, 0.42, 0.10, 0.42);
    flush(U_GILL, 0.75, 0.09, 0.30);
    flush(U_VENT, 0.88, 0.06, 0.38);
    flush(0.04, 0.80, 0.05, 0.22);      // the lip
    const mid = g.createLinearGradient(U_SHOULDER, 0, U_HIP, 0);
    mid.addColorStop(0, 'rgba(206,128,122,0.16)');
    mid.addColorStop(1, 'rgba(206,128,122,0.10)');
    g.fillStyle = mid;
    g.fillRect(U_SHOULDER, 0.86, U_HIP - U_SHOULDER, 0.14);

    // the organs, read through the belly wall: one long dusky rose shadow
    // (the liver and the gut) that stops at the hips. The gradient is laid
    // down inside the stretch transform, so its circle paints as the long
    // low ellipse the belly wants.
    g.save();
    g.scale(2.6, 1);
    const orgC = (U_SHOULDER + U_HIP) / 2 / 2.6;
    const org = g.createRadialGradient(orgC, 0.92, 0.01, orgC, 0.92, 0.085);
    org.addColorStop(0, 'rgba(150,84,92,0.32)');
    org.addColorStop(1, 'rgba(150,84,92,0)');
    g.fillStyle = org;
    g.fillRect(0, 0.7, 1, 0.3);
    g.restore();

    // the costal grooves: ~24 faint vertical creases between the shoulders
    // and the hips. Real geometry at this scale is a bump map's job.
    const N_GROOVE = 24;
    for (let i = 0; i < N_GROOVE; i++) {
      const x = U_SHOULDER + ((i + 0.5) / N_GROOVE) * (U_HIP - U_SHOULDER);
      // barely there in the colour — a groove is a crease, not a stripe
      g.strokeStyle = `rgba(148,100,96,${0.045 + rand() * 0.035})`;
      g.lineWidth = 0.004;
      g.beginPath();
      g.moveTo(x, 0.14);
      g.quadraticCurveTo(x + 0.008, 0.5, x, 0.84);
      g.stroke();
      bg.strokeStyle = 'rgba(96,96,96,0.32)';
      bg.lineWidth = 0.0045;
      bg.beginPath();
      bg.moveTo(x, 0.14);
      bg.quadraticCurveTo(x + 0.008, 0.5, x, 0.84);
      bg.stroke();
      bg.strokeStyle = 'rgba(168,168,168,0.24)';
      bg.beginPath();
      bg.moveTo(x + 0.006, 0.14);
      bg.quadraticCurveTo(x + 0.014, 0.5, x + 0.006, 0.84);
      bg.stroke();
    }

    // the eye that sank: one dark speck under the skin per flank (v is
    // mirrored, so one dorsolateral mark paints both cheeks), a soft halo of
    // skin over it. A speck, not a sphere — there is nothing left to bulge.
    {
      const ex = U_EYE, ey = 0.34; // dorsolateral: above the flank midline
      const halo = g.createRadialGradient(ex, ey, 0, ex, ey, 0.032);
      halo.addColorStop(0, 'rgba(94,74,88,0.5)');
      halo.addColorStop(0.5, 'rgba(120,96,104,0.22)');
      halo.addColorStop(1, 'rgba(120,96,104,0)');
      g.fillStyle = halo;
      g.beginPath();
      g.arc(ex, ey, 0.032, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(38,26,38,0.85)';
      g.beginPath();
      g.ellipse(ex, ey, 0.011, 0.013, 0, 0, Math.PI * 2);
      g.fill();
    }

    // the mouth: a soft seam under the snout's rim, and a pinprick
    // nostril up near the tip (painted once, mirrored onto both sides).
    // Kept faint — a crisp dark line on a translucent animal reads as a cut.
    g.strokeStyle = 'rgba(158,98,94,0.28)';
    g.lineWidth = 0.0045;
    g.beginPath();
    g.moveTo(0.005, 0.86);
    g.quadraticCurveTo(0.05, 0.90, 0.105, 0.87);
    g.stroke();
    g.fillStyle = 'rgba(120,70,70,0.6)';
    g.beginPath();
    g.arc(0.022, 0.20, 0.004, 0, Math.PI * 2);
    g.fill();

    // sparse melanophore dust: an olm that has seen any light at all wears a
    // faint scatter of dusky freckles, thickest along the spine
    for (let i = 0; i < 340; i++) {
      const x = rand(), y = Math.pow(rand(), 1.8) * 0.6;
      g.fillStyle = `rgba(96,74,84,${0.05 + rand() * 0.10})`;
      g.beginPath();
      g.arc(x, y, 0.0016 + rand() * 0.0026, 0, Math.PI * 2);
      g.fill();
    }
    // fine skin wrinkle, echoed in the bump: the loose sleeve it lives in
    for (let i = 0; i < 900; i++) {
      const x = rand(), y = rand();
      g.fillStyle = rand() < 0.5
        ? `rgba(150,110,104,${0.03 + rand() * 0.05})`
        : `rgba(255,240,232,${0.03 + rand() * 0.06})`;
      g.fillRect(x, y, 0.004, 0.0018);
      bg.fillStyle = rand() < 0.5 ? 'rgba(112,112,112,0.35)' : 'rgba(166,166,166,0.35)';
      bg.fillRect(x, y, 0.004, 0.0018);
    }
    // a wet sheen down the spine
    const sheen = g.createLinearGradient(0, 0.02, 0, 0.22);
    sheen.addColorStop(0, 'rgba(255,246,240,0.20)');
    sheen.addColorStop(1, 'rgba(255,246,240,0)');
    g.fillStyle = sheen;
    g.fillRect(0, 0.02, 1, 0.2);
  });

  // ---------------------------------------------------------------- the fin
  // The tail fold: skin stretched over nothing. Ivory-pink going glassy at
  // the free edge, scored by faint rays, alpha thinning so the rim melts
  // into the water instead of ending in a line.
  cell(UV.fin, (g) => {
    const base = g.createLinearGradient(0, 1, 0, 0);
    base.addColorStop(0, 'rgba(240,208,194,0.98)');  // the root, real skin
    base.addColorStop(0.45, 'rgba(243,210,200,0.88)');
    base.addColorStop(0.85, 'rgba(248,220,212,0.62)');
    base.addColorStop(1, 'rgba(252,230,224,0.32)');  // the rim, water
    g.fillStyle = base;
    g.fillRect(0, 0, 1, 1);
    for (let i = 0; i < 34; i++) {
      const x = 0.02 + (i / 34) * 0.96 + (rand() - 0.5) * 0.01;
      g.strokeStyle = `rgba(198,136,128,${0.10 + rand() * 0.12})`;
      g.lineWidth = 0.006 + rand() * 0.006;
      g.beginPath();
      g.moveTo(x, 0.98);
      g.quadraticCurveTo(x + 0.02, 0.5, x + 0.05, 0.04);
      g.stroke();
    }
  });

  // -------------------------------------------------------------- the gills
  // One vane of one ramus: filaments rooted on the seam (v = 0), reaching to
  // v = 1. Dense crimson at the seam, thinning to single pink threads with
  // clear water between them — the alpha does the feathering.
  cell(UV.gill, (g) => {
    // a blood-dense bed along the seam so the vane never shows a bald root
    const bed = g.createLinearGradient(0, 1, 0, 0.55);
    bed.addColorStop(0, 'rgba(178,44,48,0.95)');
    bed.addColorStop(1, 'rgba(190,60,62,0)');
    g.fillStyle = bed;
    g.fillRect(0, 0.55, 1, 0.45);
    for (let i = 0; i < 150; i++) {
      const x = 0.015 + (i / 150) * 0.97 + (rand() - 0.5) * 0.008;
      const reach = (0.62 + rand() * 0.38) * (1 - Math.pow(Math.max(x - 0.72, 0) / 0.28, 1.6));
      const lean = (rand() - 0.5) * 0.16 + 0.10; // combed slightly tip-ward
      const r = 210 + Math.floor(rand() * 40);
      const gr = 40 + Math.floor(rand() * 50);
      g.strokeStyle = `rgba(${r},${gr},${gr + 14},${0.55 + rand() * 0.45})`;
      g.lineWidth = 0.006 + rand() * 0.007;
      g.beginPath();
      g.moveTo(x, 1);
      g.quadraticCurveTo(x + lean * 0.5, 1 - reach * 0.55, x + lean, 1 - reach);
      g.stroke();
      // a pale tip on the longest threads: oxygen-bright
      if (reach > 0.8) {
        g.strokeStyle = `rgba(255,${150 + Math.floor(rand() * 40)},150,0.7)`;
        g.lineWidth = 0.005;
        g.beginPath();
        g.moveTo(x + lean * 0.9, 1 - reach * 0.92);
        g.lineTo(x + lean, 1 - reach);
        g.stroke();
      }
    }
  });

  // the stalk swatch: the rachis the vanes hang off, opaque muscle-red
  cell(UV.stalk, (g) => {
    const base = g.createLinearGradient(0, 0, 1, 0);
    base.addColorStop(0, '#b24b4e');
    base.addColorStop(1, '#8e3038');
    g.fillStyle = base;
    g.fillRect(0, 0, 1, 1);
    for (let i = 0; i < 60; i++) {
      g.fillStyle = `rgba(255,160,150,${0.08 + rand() * 0.12})`;
      g.fillRect(rand(), rand(), 0.02, 0.1);
    }
  });

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const bump = new THREE.CanvasTexture(b);
  return { map, bump };
}

// -------------------------------------------------------------- geometry kit
// Loft flattened elliptical rings along stations [z, halfW, halfH, yCentre],
// snout first, both ends capped. u follows the stations into the skin cell,
// v runs belly → spine and back, so both flanks wear the same paint.
function loft(stations, ring) {
  const pos = [], uv = [], idx = [], rows = [];
  const z0 = stations[0][0], zn = stations[stations.length - 1][0];
  for (let i = 0; i < stations.length; i++) {
    const [z, w, h, y] = stations[i];
    const row = [];
    for (let k = 0; k <= ring; k++) {
      const a = (k / ring) * Math.PI * 2 - Math.PI / 2;
      row.push(pos.length / 3);
      pos.push(Math.cos(a) * w, y + Math.sin(a) * h, z);
      // u by z-fraction, so the painted landmarks stay put when a station
      // is added (see the U_ constants above)
      uv.push(...uvIn(UV.skin, (z0 - z) / (z0 - zn),
        1 - Math.abs(((k / ring) * 2) % 2 - 1)));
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
    uv.push(...uvIn(UV.skin, u, 0.5));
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
  return g;
}

// A capped tapered tube, UVs parked at one spot of a cell (the limbs live
// on a plain patch of belly skin; the stalks on the stalk swatch). Capped
// because two open tubes meeting at a bent elbow show the viewer straight
// down one bore, and that hole reads as skin turned inside out.
function pole(a, b, r0, r1, seg, rect, u, v) {
  const g = new THREE.CylinderGeometry(r1, r0, 1, seg, 1, false);
  const dir = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = dir.length();
  g.scale(1, len, 1);
  g.translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion()
    .setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  g.translate(a[0], a[1], a[2]);
  const uvA = g.attributes.uv;
  const [uu, vv] = uvIn(rect, u, v);
  for (let i = 0; i < uvA.count; i++) uvA.setXY(i, uu, vv);
  return g;
}

// ------------------------------------------------------------- the stations
// z runs snout (+) → tail (−); OLM_LEN nose to tail. The head is a flat
// spatulate wedge, the trunk a bare cylinder, the last third pressed flat
// into the paddle. yCentre lifts the tail a hair so the paddle rides level.
const BODY = [
  [0.105, 0.0017, 0.0013, 0.0011],  // the snout: blunt, not a blade
  [0.1035, 0.0031, 0.0019, 0.0011],
  [0.100, 0.0042, 0.0024, 0.0010],
  [0.093, 0.0060, 0.0032, 0.0009],  // eye specks over these cheeks
  [0.085, 0.0070, 0.0042, 0.0007],  // the temples, widest of the head
  [0.077, 0.0067, 0.0048, 0.0005],
  [0.070, 0.0057, 0.0050, 0.0003],  // the gular pinch
  [0.062, 0.0063, 0.0060, 0.0001],  // the gill roots ride here
  [0.050, 0.0076, 0.0074, 0],
  [0.032, 0.0084, 0.0082, 0],
  [0.010, 0.0087, 0.0086, 0],       // mid-trunk
  [-0.012, 0.0086, 0.0084, 0],
  [-0.028, 0.0080, 0.0080, 0],      // the hips; the shader wave wakes aft
  [-0.044, 0.0063, 0.0078, 0.0004],
  [-0.060, 0.0046, 0.0076, 0.0008],
  [-0.076, 0.0032, 0.0066, 0.0010], // the paddle, deeper than it is wide
  [-0.090, 0.0020, 0.0048, 0.0010],
  [-0.104, 0.0007, 0.0016, 0.0008], // the rounded tip
];

// station lookup by z, for gluing the fin fold onto the loft's edge
function stationAt(z) {
  for (let i = 0; i < BODY.length - 1; i++) {
    const a = BODY[i], b = BODY[i + 1];
    if ((z <= a[0] && z >= b[0])) {
      const t = (a[0] - z) / (a[0] - b[0] || 1e-9);
      return {
        w: a[1] + (b[1] - a[1]) * t,
        h: a[2] + (b[2] - a[2]) * t,
        y: a[3] + (b[3] - a[3]) * t,
      };
    }
  }
  const e = BODY[BODY.length - 1];
  return { w: e[1], h: e[2], y: e[3] };
}

// The swimming, done where swimming happens: in the spine. A traveling wave
// runs down the body in the vertex shader; uSwim (0 drifting → 1 sculling)
// is the effort, driven by whoever owns the animal. Drifting, only the tail
// stirs; swimming, the wave reaches up to the shoulders and deepens, which
// is how an anguilliform swimmer actually moves — the old rig yawed the
// whole animal rigidly and it read as a toy on a stick.
//
// Only the amplitude and envelope ride on uSwim. The temporal frequency
// stays fixed: scale time by a uniform and every change of effort teleports
// the phase (t is minutes old by then), which pops the tail sideways.
const WAVE = `
  {
    float rampHip = clamp((-0.026 - transformed.z) / 0.080, 0.0, 1.0);
    float rampBody = clamp((0.045 - transformed.z) / 0.150, 0.0, 1.0);
    float w = mix(rampHip * rampHip, rampBody * rampBody, uSwim);
    transformed.x += sin(transformed.z * 72.0 - uTime * 3.0) * w
      * (0.0026 + 0.0110 * uSwim);
  }`;
const addWave = (mat, key, swim) => {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uSwim = swim;
    shader.vertexShader = 'uniform float uTime;\nuniform float uSwim;\n'
      + shader.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>' + WAVE);
  };
  mat.customProgramCacheKey = () => key;
  return mat;
};

// ----------------------------------------------------------------- the build
export function buildOlmMesh(rand = Math.random) {
  // the whole seeded allowance, taken up front: exactly the sixty draws the
  // first olm took, so the stream downstream of this call never moves
  const R = new Float32Array(60);
  for (let i = 0; i < 60; i++) R[i] = rand();
  let ri = 0;
  const draw = () => R[(ri++) % 60];

  const { map, bump } = olmAtlas();

  // the swim effort, shared by every material the wave runs through
  const swim = { value: 0 };

  // wet unpigmented skin: low roughness under a clearcoat, and a whisper of
  // emissive so a pale thing in black water stays a pale thing
  const skin = addWave(new THREE.MeshPhysicalMaterial({
    map,
    bumpMap: bump,
    bumpScale: 0.0006,
    roughness: 0.34,
    metalness: 0,
    clearcoat: 0.55,
    clearcoatRoughness: 0.35,
    emissive: 0x2a1416,
    emissiveIntensity: 0.30,
  }), 'cove-olm-skin-v3', swim);

  const finMat = addWave(new THREE.MeshStandardMaterial({
    map,
    roughness: 0.30,
    metalness: 0,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    emissive: 0x2a1114,
    emissiveIntensity: 0.38,
  }), 'cove-olm-fin-v3', swim);

  const gills = new THREE.MeshStandardMaterial({
    map,
    roughness: 0.42,
    metalness: 0,
    alphaTest: 0.32,
    side: THREE.DoubleSide,
    emissive: 0x3a0b0d,
    emissiveIntensity: 0.5,
  });
  // the filaments never sit dead still in the water: each vane's free edge
  // stirs on its own clock, driven by how far out along the vane it is
  gills.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.vertexShader = `
      uniform float uTime;
      attribute float aFlut;
    ` + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      {
        float st = sin(uTime * 2.3 + transformed.x * 300.0 + transformed.z * 260.0);
        transformed += objectNormal * st * aFlut * 0.0009;
      }`
    );
  };
  gills.customProgramCacheKey = () => 'cove-olm-gill-v2';

  const group = new THREE.Group();
  // everything that IS the animal hangs under `body`, so the brain's scull
  // (body.rotation.y) moves the fin, the legs and the gills with the trunk
  const body = new THREE.Group();
  group.add(body);

  body.add(new THREE.Mesh(loft(BODY, 12), skin));

  // ---- the tail's fin fold: a translucent ribbon over the paddle's edge,
  // deepest at mid-tail, plus the shorter keel underneath. Root row glued to
  // the loft, a mid row so the shader wave bends it, alpha melting the rim.
  {
    const ribbon = (z0, z1, hMax, top) => {
      const N = 10;
      const pos = [], uv = [], idx = [];
      for (let i = 0; i <= N; i++) {
        const t = i / N;
        const z = z0 + (z1 - z0) * t;
        const st = stationAt(z);
        const yRoot = st.y + (top ? st.h * 0.86 : -st.h * 0.86);
        const hf = hMax * Math.pow(Math.sin(Math.PI * Math.min(t * 1.12, 1)), 0.8);
        const dir = top ? 1 : -1;
        pos.push(0, yRoot - dir * 0.0004, z);
        pos.push(0, yRoot + dir * hf * 0.55, z - hf * 0.06);
        pos.push(0, yRoot + dir * hf, z - hf * 0.14); // a hint of aft rake
        for (const vv of [0, 0.55, 1]) uv.push(...uvIn(UV.fin, t, vv));
      }
      for (let i = 0; i < N; i++) {
        const a = i * 3, b2 = (i + 1) * 3;
        idx.push(a, b2, a + 1, a + 1, b2, b2 + 1);
        idx.push(a + 1, b2 + 1, a + 2, a + 2, b2 + 1, b2 + 2);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    };
    // a LOW ridge, closing before the tip: taller and it renders as a smoky
    // balloon over the tail instead of a fold of skin
    const fin = new THREE.Mesh(mergeGeometries([
      ribbon(-0.030, -0.098, 0.0038, true).toNonIndexed(),
      ribbon(-0.046, -0.094, 0.0026, false).toNonIndexed(),
    ]), finMat);
    body.add(fin);
  }

  // ---- the legs: thread-thin and half forgotten, three toes forward and
  // two aft — the one count in the animal kingdom that means "olm". Jointed
  // the way a sprawler is jointed: the elbow points BACKWARD and the forearm
  // reaches ahead of it, the knee points FORWARD and the shin trails behind
  // — run both segments the same way and the whole arm bends backwards.
  // They share the skin material, so the swim wave carries them exactly as
  // far as it carries the trunk at the same z — glued, never sheared.
  {
    const parts = [];
    const legUV = [0.55, 0.06]; // a plain patch of pale belly skin
    for (const side of [1, -1]) {
      for (const front of [true, false]) {
        // the forelegs sit clear behind the gill fan, or the vanes eat them
        const hz = front ? 0.046 : -0.020;
        const jx = draw() * 0.0008, jy = draw() * 0.0006;
        const hip = [0.0060 * side, -0.0034, hz];
        // the joint swings well aft of the shoulder but well ahead of the
        // hip — the bend has to be unmistakable from above, or the eye
        // reads the strong shin sweep as the joint and calls it backwards
        const knee = [(front ? 0.0108 + jx : 0.0098 + jx) * side, -0.0074 - jy,
          hz + (front ? -0.0050 : 0.0056)];
        // ...and the foot comes back past it the other way
        const foot = [(front ? 0.0126 : 0.0136) * side, -0.0122,
          hz + (front ? 0.0028 : -0.0036)];
        parts.push(pole(hip, knee, 0.00150, 0.00110, 5, UV.skin, ...legUV));
        parts.push(pole(knee, foot, 0.00110, 0.00080, 5, UV.skin, ...legUV));
        // toes fan the way the foot faces: ahead in front, trailing behind
        const toes = front ? 3 : 2;
        const a0 = Math.atan2(0.42 * side, front ? 1 : -1);
        for (let d = 0; d < toes; d++) {
          const az = a0 + (d - (toes - 1) / 2) * 0.5 * side;
          parts.push(pole(foot,
            [foot[0] + Math.sin(az) * 0.0034, foot[1] - 0.0009,
              foot[2] + Math.cos(az) * 0.0034],
            0.00055, 0.00022, 4, UV.skin, ...legUV));
        }
      }
    }
    body.add(new THREE.Mesh(mergeGeometries(parts), skin));
  }

  // ---- the gill ruff: three rami a side on one pivot AT the neck, so the
  // flare the brain drives (ruff.scale) blooms them in place instead of
  // sliding them off the head. Each ramus: a rachis and two feathered vanes.
  const ruff = new THREE.Group();
  const RUFF_AT = new THREE.Vector3(0, 0.0026, 0.0635);
  ruff.position.copy(RUFF_AT);
  {
    const parts = [];
    const _n = new THREE.Vector3(), _u = new THREE.Vector3(), _w = new THREE.Vector3();
    for (const side of [1, -1]) {
      for (let i = 0; i < 3; i++) {
        // fanned back and out: the top ramus rides high and forward, the
        // low one sweeps back along the shoulder — jitter off the allowance
        const root = new THREE.Vector3(
          (0.0026 + i * 0.0007) * side,
          0.0018 - i * 0.0026,
          0.0008 - i * 0.0016);
        // a ruff, not a mane: mostly lateral, only leaning back — swept any
        // further they lie down over the shoulders and swallow the forelegs
        const dir = new THREE.Vector3(
          (0.82 + (draw() - 0.5) * 0.14) * side,
          0.30 - i * 0.26 + (draw() - 0.5) * 0.10,
          -0.14 - i * 0.24 + (draw() - 0.5) * 0.12).normalize();
        const len = 0.0130 + (i === 1 ? 0.0038 : 0.0012) + draw() * 0.0026;
        const tip = root.clone().addScaledVector(dir, len);

        // the rachis: one straight tapered spine — jointing it put a kink
        // and a dark crease in the middle of every ramus
        parts.push(pole([root.x, root.y, root.z], [tip.x, tip.y, tip.z],
          0.00115, 0.00040, 5, UV.stalk, 0.5, 0.5).toNonIndexed());

        // two vanes in a shallow V off the rachis, each a curved strip whose
        // paint reaches PAST its edge — the alpha ends the filaments, not
        // the geometry
        _n.copy(dir);
        _u.set(0, 1, 0).addScaledVector(_n, -_n.y).normalize(); // up, squared off the rachis
        for (const vk of [1, -1]) {
          const ang = vk * (1.05 + draw() * 0.25);
          _w.copy(_u).multiplyScalar(Math.cos(ang))
            .addScaledVector(new THREE.Vector3().crossVectors(_n, _u), Math.sin(ang));
          const NS = 4, NC = 2;
          const pos = [], uvA = [], flut = [], idx = [];
          const vane = 0.0078 + draw() * 0.0018; // filament reach
          for (let sI = 0; sI <= NS; sI++) {
            const t = sI / NS;
            const on = root.clone().addScaledVector(dir, len * (0.08 + 0.98 * t));
            on.y += Math.sin(t * Math.PI) * 0.0005;
            const reach = vane * (0.55 + 0.45 * Math.sin(Math.min(t * 1.35, 1) * Math.PI));
            for (let cI = 0; cI <= NC; cI++) {
              const cc = cI / NC;
              // the vane bows: filaments sag off the rachis like wet feather
              const p = on.clone().addScaledVector(_w, reach * cc)
                .addScaledVector(_u, -reach * cc * cc * 0.35);
              pos.push(p.x, p.y, p.z);
              uvA.push(...uvIn(UV.gill, t, cc));
              flut.push(cc * cc);
            }
          }
          const row = NC + 1;
          for (let sI = 0; sI < NS; sI++) {
            for (let cI = 0; cI < NC; cI++) {
              const a = sI * row + cI, b2 = (sI + 1) * row + cI;
              idx.push(a, b2, a + 1, a + 1, b2, b2 + 1);
            }
          }
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
          g.setAttribute('uv', new THREE.Float32BufferAttribute(uvA, 2));
          g.setAttribute('aFlut', new THREE.Float32BufferAttribute(flut, 1));
          g.setIndex(idx);
          g.computeVertexNormals();
          parts.push(g.toNonIndexed());
        }
      }
    }
    // the rachis poles carry no aFlut of their own — still the same mesh
    for (const g of parts) {
      if (!g.attributes.aFlut) {
        g.setAttribute('aFlut',
          new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count), 1));
      }
    }
    ruff.add(new THREE.Mesh(mergeGeometries(parts), gills));
  }
  body.add(ruff);

  // swim: 0 = drifting (the tail stirs), 1 = full scull (the wave reaches
  // the shoulders). body is still here for the whisper of yaw and the roll.
  return { group, body, ruff, skin, gills, swim };
}
