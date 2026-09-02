// The reef octopus. The most complex rig on the island: eight arms lofted as
// tapering swept-chord tubes around spines that are re-derived every frame —
// each arm bends off a small parameter row (lift, curl, tip curl, side,
// reach, wave) instead of an IK chain, so a whole posture is eight rows of
// numbers — with the interbrachial web stretched live between neighbouring
// arms, a soft mantle that breathes, a working siphon, and gold eyes on
// raised orbits wearing the horizontal slit pupil that makes an octopus an
// octopus. The skin is canvas-painted (warm rust over tan mottle, the sucker
// rows pressed into the bump map along the arm undersides) and carries two
// extra uniforms: uMatch pulls the albedo and the roughness toward a sampled
// substrate tone over about a second, and uPap raises small vertex-displaced
// papillae as it does, so the camouflage reads as the skin changing texture,
// not a tint fading in. world/octopus.js is the brain; the /components page
// shows one alone.
//
// Local space: crown centre at the origin on the sand, the front arm pair
// straddling +x (the eyes look up +x), the mantle rising behind toward -x.
// The brain lays the group on the sea floor and yaws it; a jet travels
// mantle-first, so the brain aims local -x along the travel and the arms
// stream out behind.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import {
  uwAttach, uwPatch, UW_VERT_DECL, UW_WPOS_VERT, UW_FRAG_DECL, UW_CAUSTIC_FRAG,
} from '../world/underwater.js';

export const OCTO_ARM = 0.62;         // one arm, root to tip, metres at scale 1

// ------------------------------------------------------------------ the atlas
// One 1024x512 canvas plus its bump twin, painted in lockstep: the body cell
// (mantle + head + every parked patch), the arm cell (u root -> tip, v
// underside -> back, so one painted sucker row mirrors into the two real
// ones), the web, and a plain swatch for the siphon. [u0, v0, u1, v1].
const UV = {
  body: [0.00, 0.50, 1.00, 1.00],
  arm: [0.00, 0.14, 1.00, 0.50],
  web: [0.00, 0.00, 0.72, 0.14],
  siph: [0.72, 0.00, 1.00, 0.14],
};
const GUTTER = 0.006;
const uvIn = (rect, u, v) => [
  rect[0] + GUTTER + (rect[2] - rect[0] - GUTTER * 2) * u,
  rect[1] + GUTTER + (rect[3] - rect[1] - GUTTER * 2) * v,
];

function octoAtlas() {
  const W = 1024, H = 512;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  const b = document.createElement('canvas');
  b.width = W; b.height = H;
  const bctx = b.getContext('2d');
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, W, H);
  const rand = mulberry32(8261);

  // clip both canvases to a cell and hand the painter 0..1 local coords
  // (local y runs down the canvas: y = 0 is the TOP of the cell, v = v1)
  const cell = (rect, draw) => {
    for (const cc of [ctx, bctx]) {
      const [u0, v0, u1, v1] = rect;
      const x = u0 * W, y = (1 - v1) * H, w = (u1 - u0) * W, h = (v1 - v0) * H;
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
  // soft radial blob, the mottle brush
  const blob = (g, x, y, r, col, a) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(${col},${a})`);
    gr.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  };

  // ---- the body: local y 0 = the back (v = 1), y 1 = the belly (v = 0) ----
  cell(UV.body, (g, bg) => {
    const base = g.createLinearGradient(0, 0, 0, 1);
    base.addColorStop(0, '#84421f');   // the back, deep rust
    base.addColorStop(0.45, '#a25a33');
    base.addColorStop(0.8, '#c08a58');
    base.addColorStop(1, '#d3ab79');   // the belly, warm tan
    g.fillStyle = base;
    g.fillRect(0, 0, 1, 1);
    // big mottle first: dark maroon blotches crowding the back, pale patches
    // between them, then fine grain over the lot
    for (let i = 0; i < 110; i++) {
      const x = rand(), y = Math.pow(rand(), 1.5);
      const r = 0.02 + rand() * 0.075;
      if (rand() < 0.58) blob(g, x, y, r, '74,32,16', 0.18 + rand() * 0.3);
      else blob(g, x, y, r, '226,190,142', 0.12 + rand() * 0.22);
      bg.strokeStyle = `rgba(${rand() < 0.5 ? '96,96,96' : '168,168,168'},0.25)`;
      bg.lineWidth = 0.003;
      bg.beginPath();
      bg.arc(x, y, r * 0.8, 0, Math.PI * 2);
      bg.stroke();
    }
    // a few pale ocelli rings, the reef-octopus jewellery
    for (let i = 0; i < 7; i++) {
      const x = rand(), y = rand() * 0.6;
      g.strokeStyle = `rgba(232,206,160,${0.25 + rand() * 0.2})`;
      g.lineWidth = 0.006 + rand() * 0.004;
      g.beginPath();
      g.arc(x, y, 0.018 + rand() * 0.02, 0, Math.PI * 2);
      g.stroke();
    }
    for (let i = 0; i < 1300; i++) {
      const x = rand(), y = rand();
      g.fillStyle = rand() < 0.5
        ? `rgba(70,30,14,${0.06 + rand() * 0.12})`
        : `rgba(235,205,160,${0.05 + rand() * 0.11})`;
      g.beginPath();
      g.arc(x, y, 0.0012 + rand() * 0.0035, 0, Math.PI * 2);
      g.fill();
    }
    // papillae freckles: raised in the bump, a fleck of light in the colour,
    // thickest over the back where the real animal wears them
    for (let i = 0; i < 520; i++) {
      const x = rand(), y = Math.pow(rand(), 2.1);
      const r = 0.0025 + rand() * 0.0045;
      g.fillStyle = `rgba(228,186,132,${0.10 + rand() * 0.14})`;
      g.beginPath(); g.arc(x, y, r * 0.7, 0, Math.PI * 2); g.fill();
      bg.fillStyle = `rgba(214,214,214,${0.4 + rand() * 0.4})`;
      bg.beginPath(); bg.arc(x, y, r, 0, Math.PI * 2); bg.fill();
      bg.fillStyle = 'rgba(80,80,80,0.35)';
      bg.beginPath(); bg.arc(x + r * 0.7, y + r * 0.7, r * 0.6, 0, Math.PI * 2); bg.fill();
    }
    // long soft skin wrinkles down the mantle, bump-only
    for (let i = 0; i < 44; i++) {
      const y = rand();
      bg.strokeStyle = `rgba(${rand() < 0.5 ? '104,104,104' : '160,160,160'},0.3)`;
      bg.lineWidth = 0.004 + rand() * 0.004;
      bg.beginPath();
      bg.moveTo(0, y);
      bg.quadraticCurveTo(0.5, y + (rand() - 0.5) * 0.12, 1, y + (rand() - 0.5) * 0.1);
      bg.stroke();
    }
  });

  // ---- the arm: local y 0 = the back of the arm (v = 1), y 1 = underside ----
  cell(UV.arm, (g, bg) => {
    const base = g.createLinearGradient(0, 0, 0, 1);
    base.addColorStop(0, '#8d4823');   // the top, matching the mantle
    base.addColorStop(0.52, '#ab6438');
    base.addColorStop(0.72, '#c99a68');
    base.addColorStop(1, '#e2c393');   // the sucker face, pale cream
    g.fillStyle = base;
    g.fillRect(0, 0, 1, 1);
    // mottle only on the upper 60%: the underside is working skin
    for (let i = 0; i < 90; i++) {
      const x = rand(), y = rand() * 0.58;
      const r = 0.015 + rand() * 0.05;
      if (rand() < 0.6) blob(g, x, y, r, '72,30,15', 0.16 + rand() * 0.26);
      else blob(g, x, y, r, '224,188,140', 0.1 + rand() * 0.2);
    }
    for (let i = 0; i < 700; i++) {
      const x = rand(), y = rand() * 0.75;
      g.fillStyle = rand() < 0.5
        ? `rgba(70,30,14,${0.05 + rand() * 0.1})`
        : `rgba(235,205,160,${0.05 + rand() * 0.1})`;
      g.beginPath();
      g.arc(x, y, 0.0015 + rand() * 0.003, 0, Math.PI * 2);
      g.fill();
    }
    // the sucker row: painted once near the underside seam, so the mirrored
    // v wrap wears it as the two real rows. Spacing and size shrink with the
    // taper; a zig-zag jitter staggers them the way the double row really
    // sits. Bump: a raised rim around a cupped centre.
    let u = 0.015, k = 0;
    while (u < 0.92) {
      const t = u; // 0 root -> 1 tip
      const sr = 0.055 * (1 - t * 0.8) + 0.006;      // disc radius, cell units
      const y = 0.90 + (k % 2 ? 0.035 : -0.02) * (1 - t * 0.5);
      // colour: a pale disc, a warm rim, a dot of shadow in the cup
      g.fillStyle = `rgba(238,220,188,${0.85 - t * 0.25})`;
      g.beginPath(); g.ellipse(u, y, sr * 0.16, sr, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = `rgba(150,96,58,${0.5 - t * 0.2})`;
      g.lineWidth = 0.003;
      g.beginPath(); g.ellipse(u, y, sr * 0.16, sr, 0, 0, Math.PI * 2); g.stroke();
      g.fillStyle = `rgba(120,70,40,${0.4 - t * 0.15})`;
      g.beginPath(); g.ellipse(u, y, sr * 0.055, sr * 0.4, 0, 0, Math.PI * 2); g.fill();
      // bump: bright raised rim, dark cupped middle
      bg.strokeStyle = 'rgba(230,230,230,0.85)';
      bg.lineWidth = 0.004;
      bg.beginPath(); bg.ellipse(u, y, sr * 0.14, sr * 0.9, 0, 0, Math.PI * 2); bg.stroke();
      bg.fillStyle = 'rgba(60,60,60,0.7)';
      bg.beginPath(); bg.ellipse(u, y, sr * 0.06, sr * 0.42, 0, 0, Math.PI * 2); bg.fill();
      u += 0.03 * (1 - t * 0.72) + 0.004;
      k++;
    }
    // fine cross-wrinkles where the arm flexes, bump-only
    for (let i = 0; i < 60; i++) {
      const x = rand();
      bg.strokeStyle = 'rgba(110,110,110,0.28)';
      bg.lineWidth = 0.0035;
      bg.beginPath();
      bg.moveTo(x, rand() * 0.3);
      bg.quadraticCurveTo(x + 0.01, 0.4, x + (rand() - 0.5) * 0.02, 0.72);
      bg.stroke();
    }
    // the tip goes clean: on a 4mm tube the whole cell height wraps a few
    // pixels of screen, and any leftover sucker rims average into a dark
    // crust, so the last stretch is painted back to one quiet mid-rust
    const tipG = g.createLinearGradient(0.88, 0, 1, 0);
    tipG.addColorStop(0, 'rgba(176,106,60,0)');
    tipG.addColorStop(1, 'rgba(176,106,60,0.92)');
    g.fillStyle = tipG;
    g.fillRect(0.88, 0, 0.12, 1);
    const tipB = bg.createLinearGradient(0.88, 0, 1, 0);
    tipB.addColorStop(0, 'rgba(128,128,128,0)');
    tipB.addColorStop(1, 'rgba(128,128,128,0.95)');
    bg.fillStyle = tipB;
    bg.fillRect(0.88, 0, 0.12, 1);
  });

  // ---- the web: u along the arm, v across the span ----
  cell(UV.web, (g, bg) => {
    const base = g.createLinearGradient(0, 0, 1, 0);
    base.addColorStop(0, '#c99763');
    base.addColorStop(1, '#b57d4d');
    g.fillStyle = base;
    g.fillRect(0, 0, 1, 1);
    // radial muscle veins fanning arm-ward, echoed as grooves in the bump
    for (let i = 0; i < 26; i++) {
      const y = (i + 0.5) / 26 + (rand() - 0.5) * 0.02;
      g.strokeStyle = `rgba(122,64,32,${0.12 + rand() * 0.14})`;
      g.lineWidth = 0.008 + rand() * 0.008;
      g.beginPath();
      g.moveTo(0.02, y);
      g.quadraticCurveTo(0.5, y + (rand() - 0.5) * 0.1, 0.98, y);
      g.stroke();
      bg.strokeStyle = 'rgba(96,96,96,0.3)';
      bg.lineWidth = 0.008;
      bg.beginPath();
      bg.moveTo(0.02, y);
      bg.quadraticCurveTo(0.5, y + (rand() - 0.5) * 0.1, 0.98, y);
      bg.stroke();
    }
    for (let i = 0; i < 240; i++) {
      g.fillStyle = `rgba(80,38,18,${0.05 + rand() * 0.09})`;
      g.beginPath();
      g.arc(rand(), rand(), 0.003 + rand() * 0.006, 0, Math.PI * 2);
      g.fill();
    }
  });

  // ---- the siphon swatch: smooth muscle, darkening into the bore ----
  cell(UV.siph, (g) => {
    const base = g.createLinearGradient(0, 0, 1, 0);
    base.addColorStop(0, '#9c5a30');
    base.addColorStop(0.8, '#7d4423');
    base.addColorStop(1, '#4a2413');
    g.fillStyle = base;
    g.fillRect(0, 0, 1, 1);
    for (let i = 0; i < 90; i++) {
      g.fillStyle = `rgba(220,170,120,${0.05 + rand() * 0.08})`;
      g.fillRect(rand(), rand(), 0.02, 0.06);
    }
  });

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const bump = new THREE.CanvasTexture(b);
  return { map, bump };
}

// ------------------------------------------------------------------ the skin
// One physical material for everything soft (arms, web, mantle, head), so a
// posture is one program. On top of the shared underwater caustics it takes
// the camouflage pair: uMatch fades albedo and roughness toward uMatchTone /
// uMatchRough, and uPap raises small procedural papillae along the vertex
// normal. The papillae field is a function of local position, so it crawls
// if the skin moves while raised; the animal only raises it frozen, which is
// the point of the trick.
function skinMaterial(map, bump, u) {
  const mat = new THREE.MeshPhysicalMaterial({
    map,
    bumpMap: bump,
    bumpScale: 0.0058,
    roughness: 0.5,
    metalness: 0,
    clearcoat: 0.38,
    clearcoatRoughness: 0.5,
    side: THREE.DoubleSide, // the web is a sheet the diver sees both sides of
    emissive: 0x180b06,
    emissiveIntensity: 0.32,
  });
  mat.onBeforeCompile = (shader) => {
    uwAttach(shader);
    shader.uniforms.uMatch = u.uMatch;
    shader.uniforms.uPap = u.uPap;
    shader.uniforms.uMatchTone = u.uMatchTone;
    shader.uniforms.uMatchRough = u.uMatchRough;
    shader.vertexShader = ('uniform float uPap;\nvarying float vPap;\n' + UW_VERT_DECL + shader.vertexShader)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        vec3 pq = transformed * vec3(147.0, 159.0, 151.0);
        float p1 = sin(pq.x) * sin(pq.y) * sin(pq.z);
        float p2 = sin(pq.x * 2.7 + 1.3) * sin(pq.y * 2.3 + 2.1) * sin(pq.z * 2.9 + 0.7);
        float papf = pow(max(p1, 0.0), 3.0) + 0.55 * pow(max(p2, 0.0), 3.0);
        transformed += objectNormal * papf * uPap * 0.014;
        vPap = papf * uPap;
      }`)
      .replace('#include <project_vertex>', `#include <project_vertex>
      ${UW_WPOS_VERT}`);
    shader.fragmentShader = ('uniform float uMatch;\nuniform vec3 uMatchTone;\nuniform float uMatchRough;\nvarying float vPap;\n'
      + UW_FRAG_DECL + shader.fragmentShader)
      .replace('#include <map_fragment>', `#include <map_fragment>
      {
        // keep the mottle's structure while the hue walks to the substrate:
        // the sampled luminance keeps modulating the borrowed tone
        float mLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        diffuseColor.rgb = mix(diffuseColor.rgb, uMatchTone * (0.55 + mLum * 0.95), uMatch);
        // and the raised papillae shade themselves: displacement alone is
        // invisible off the silhouette, so the peaks catch light here
        diffuseColor.rgb *= 0.88 + vPap * 0.34;
      }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = mix(roughnessFactor, uMatchRough, uMatch);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      ${UW_CAUSTIC_FRAG}`);
  };
  mat.customProgramCacheKey = () => 'cove-octopus-skin-v1';
  return mat;
}

// ------------------------------------------------------------- the geometry
const NS = 26, RING = 10, RW = RING + 1;   // arm stations, girth ring
const VA = (NS + 1) * RW + 1;              // ring verts + the tip cap
const R0 = 0.055, ROOT_Y = 0.045;          // the crown the arms radiate from
const rAt = (s) => 0.0032 + 0.0345 * Math.pow(1 - s, 1.35);
const WEB_N = 8, WEB_C = 4;                // web reaches station 8 (~30%)

// arm azimuths: the front pair straddles +x, where the eyes look
const AZ = [];
for (let a = 0; a < 8; a++) AZ.push(-Math.PI + (a + 0.5) * (Math.PI / 4));
const FRONT = [3, 4];
// fixed per-arm character: length jitter and gait phase offsets
const LJ = [1.02, 0.97, 1.04, 1.0, 0.99, 1.03, 0.96, 1.01];
const PHO = [0.0, 2.4, 4.8, 0.9, 3.9, 1.6, 5.5, 3.1];

// module scratch: rigs update one at a time, so these are safe to share
const _P = [], _T = [], _U = [], _S = [];
for (let i = 0; i <= NS; i++) {
  _P.push(new THREE.Vector3()); _T.push(new THREE.Vector3());
  _U.push(new THREE.Vector3()); _S.push(new THREE.Vector3());
}
// station loft along +x for the head and the mantle: [x, halfW, halfH, yC],
// v wraps belly (0) -> back (1) and mirrors, orbits bulge the head over the
// eyes so the eyeballs sit on raised turrets rather than flush in the skin
function loftX(stations, ring, capFront, capBack, orbit) {
  const pos = [], uv = [], idx = [];
  const x0 = stations[0][0], xn = stations[stations.length - 1][0];
  const rows = [];
  for (let i = 0; i < stations.length; i++) {
    const [x, w, h, yc] = stations[i];
    const row = [];
    for (let k = 0; k <= ring; k++) {
      const beta = (k / ring) * Math.PI * 2;
      let cy = -Math.cos(beta), sz = Math.sin(beta);
      let bulge = 1;
      if (orbit) {
        // one gaussian per flank, up near the crown of the head
        const du = (x - orbit.x) / orbit.sx;
        for (const m of [1, -1]) {
          const target = Math.atan2(m * 0.78, 0.62); // up-and-out on the girth
          const cur = Math.atan2(sz, cy);
          let da = cur - target;
          da = Math.atan2(Math.sin(da), Math.cos(da)) / orbit.sa;
          bulge += orbit.k * Math.exp(-(du * du + da * da));
        }
      }
      row.push(pos.length / 3);
      pos.push(0 + x, yc + cy * h * bulge, sz * w * bulge);
      uv.push(...uvIn(UV.body, (x0 - x) / (x0 - xn), 1 - Math.abs((k / ring) * 2 - 1)));
    }
    rows.push(row);
  }
  for (let i = 0; i < rows.length - 1; i++) {
    for (let k = 0; k < ring; k++) {
      idx.push(rows[i][k], rows[i][k + 1], rows[i + 1][k]);
      idx.push(rows[i][k + 1], rows[i + 1][k + 1], rows[i + 1][k]);
    }
  }
  const cap = (row, st, u, facing) => {
    const cI = pos.length / 3;
    pos.push(st[0] + 0.004 * facing, st[3], 0);
    uv.push(...uvIn(UV.body, u, 0.5));
    for (let k = 0; k < ring; k++) {
      if (facing > 0) idx.push(cI, row[k + 1], row[k]);
      else idx.push(cI, row[k], row[k + 1]);
    }
  };
  if (capFront) cap(rows[0], stations[0], 0, 1);
  if (capBack) cap(rows[rows.length - 1], stations[stations.length - 1], 1, -1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// park a whole geometry's uvs on one spot of the atlas (brows, the crown pad)
function parkUV(geo, rect, u, v) {
  const a = geo.attributes.uv;
  const [uu, vv] = uvIn(rect, u, v);
  for (let i = 0; i < a.count; i++) a.setXY(i, uu, vv);
  return geo;
}

// ------------------------------------------------------------- the postures
// Every named pose is targets only; update() eases the live parameters toward
// them, so every transition is a stream and never a switch. `fore` is +1 on
// the leading arms and -1 on the trailing ones, which is how a crawl leads
// with its arms without any arm being special-cased.
// A grounded arm at rest lays its last third in a flat spiral ON the sand —
// that is `sideTip`, the tip-weighted lateral coil, and it is what a parked
// octopus arm actually does. Vertical coil energy is poison here: curled
// down it presses into the floor clamp and irons into a straight rod, and
// curled up on every arm at once it reads as a candelabra, so only a crawl's
// leading arms lift their tips, feeling the water ahead.
const POSTURES = {
  den: {
    arm: (a, fore) => (FRONT.includes(a)
      ? { lift: 0.1, curl: 0.42, curlTip: -0.35, side: 0, sideTip: a % 2 ? 0.7 : -0.7, reach: 0.62, waveAmp: 0.05 }
      : { lift: 0.2, curl: 0.5, curlTip: -0.08, side: a % 2 ? 0.5 : -0.5, sideTip: a % 2 ? 2.3 : -2.3, reach: 0.72, waveAmp: 0.03 }),
    tilt: -0.1, gait: 0.4, agility: 2.0, breath: 0.55, siphon: 0, bundle: 0, grounded: 1,
  },
  creep: {
    arm: (a, fore) => ({
      lift: 0.22 + 0.1 * fore, curl: 0.6 - 0.13 * fore,
      curlTip: fore > 0 ? -0.5 : -0.12,
      side: 0, sideTip: fore > 0 ? (a % 2 ? 0.35 : -0.35) : (a % 2 ? 1.1 : -1.1),
      reach: 0.96 + 0.06 * fore, waveAmp: 0.34,
    }),
    tilt: -0.34, gait: 2.6, agility: 3.0, breath: 1.0, siphon: 0.15, bundle: 0, grounded: 1,
  },
  hunt: {
    arm: (a) => ({
      lift: 0.15, curl: 0.78, curlTip: -0.15,
      side: a % 2 ? 0.4 : -0.4, sideTip: a % 2 ? 1.9 : -1.9,
      reach: 0.9, waveAmp: 0.07,
    }),
    tilt: -0.42, gait: 0.8, agility: 2.6, breath: 1.1, siphon: 0.1, bundle: 0, grounded: 1,
  },
  match: {
    arm: (a) => ({
      lift: 0.04, curl: 0.48, curlTip: -0.08,
      side: a % 2 ? 0.3 : -0.3, sideTip: a % 2 ? 1.6 : -1.6,
      reach: 1.0, waveAmp: 0.012,
    }),
    tilt: -0.06, gait: 0.25, agility: 3.2, breath: 0.35, siphon: 0, bundle: 0, grounded: 1,
  },
  jet: {
    arm: () => ({ lift: 0.02, curl: 0.1, curlTip: 0.3, side: 0, sideTip: 0, reach: 1.04, waveAmp: 0.1 }),
    tilt: -0.02, gait: 5.0, agility: 7.0, breath: 0.2, siphon: 1, bundle: 1, grounded: 0,
  },
};

// ------------------------------------------------------------------ the rig
export function buildOctopusMesh() {
  const { map, bump } = octoAtlas();
  const u = {
    uMatch: { value: 0 },
    uPap: { value: 0 },
    uMatchTone: { value: new THREE.Color(0.55, 0.5, 0.46) },
    uMatchRough: { value: 0.85 },
  };
  const skin = skinMaterial(map, bump, u);

  const group = new THREE.Group();
  group.name = 'octopus';

  // ---- the arms: one dynamic geometry, rewritten every update ----
  const V = 8 * VA;
  const posArr = new Float32Array(V * 3);
  const nrmArr = new Float32Array(V * 3);
  const uvArr = new Float32Array(V * 2);
  const idx = new Uint16Array(8 * (NS * RING * 6 + RING * 3));
  {
    let ii = 0;
    for (let a = 0; a < 8; a++) {
      const base = a * VA;
      for (let i = 0; i <= NS; i++) {
        for (let k = 0; k <= RING; k++) {
          const o = (base + i * RW + k) * 2;
          const [uu, vv] = uvIn(UV.arm, (i / NS) * 0.985, 1 - Math.abs((k / RING) * 2 - 1));
          uvArr[o] = uu; uvArr[o + 1] = vv;
        }
      }
      const tip = base + (NS + 1) * RW;
      const to = tip * 2;
      const [tu, tv] = uvIn(UV.arm, 0.995, 0.5);
      uvArr[to] = tu; uvArr[to + 1] = tv;
      for (let i = 0; i < NS; i++) {
        for (let k = 0; k < RING; k++) {
          const q = base + i * RW + k;
          idx[ii++] = q; idx[ii++] = q + RW; idx[ii++] = q + 1;
          idx[ii++] = q + 1; idx[ii++] = q + RW; idx[ii++] = q + RW + 1;
        }
      }
      const lr = base + NS * RW;
      for (let k = 0; k < RING; k++) {
        idx[ii++] = tip; idx[ii++] = lr + k; idx[ii++] = lr + k + 1;
      }
    }
  }
  const armGeo = new THREE.BufferGeometry();
  armGeo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  armGeo.setAttribute('normal', new THREE.BufferAttribute(nrmArr, 3));
  armGeo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
  armGeo.setIndex(new THREE.BufferAttribute(idx, 1));
  // rewritten every frame: pin a bound generous enough for any posture
  armGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.15, 0), OCTO_ARM * 1.2);
  const armMesh = new THREE.Mesh(armGeo, skin);
  group.add(armMesh);

  // ---- the web: stretched between neighbouring arms out to station 8 ----
  const WV = 8 * (WEB_N + 1) * (WEB_C + 1);
  const webPos = new Float32Array(WV * 3);
  const webUv = new Float32Array(WV * 2);
  const webIdx = new Uint16Array(8 * WEB_N * WEB_C * 6);
  {
    let ii = 0, uo = 0;
    for (let p = 0; p < 8; p++) {
      const base = p * (WEB_N + 1) * (WEB_C + 1);
      for (let i = 0; i <= WEB_N; i++) {
        for (let j = 0; j <= WEB_C; j++) {
          const [uu, vv] = uvIn(UV.web, i / WEB_N, j / WEB_C);
          webUv[uo++] = uu; webUv[uo++] = vv;
        }
      }
      for (let i = 0; i < WEB_N; i++) {
        for (let j = 0; j < WEB_C; j++) {
          const q = base + i * (WEB_C + 1) + j;
          webIdx[ii++] = q; webIdx[ii++] = q + WEB_C + 1; webIdx[ii++] = q + 1;
          webIdx[ii++] = q + 1; webIdx[ii++] = q + WEB_C + 1; webIdx[ii++] = q + WEB_C + 2;
        }
      }
    }
  }
  const webGeo = new THREE.BufferGeometry();
  webGeo.setAttribute('position', new THREE.BufferAttribute(webPos, 3));
  webGeo.setAttribute('uv', new THREE.BufferAttribute(webUv, 2));
  webGeo.setIndex(new THREE.BufferAttribute(webIdx, 1));
  webGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.1, 0), OCTO_ARM * 0.6);
  const webMesh = new THREE.Mesh(webGeo, skin);
  group.add(webMesh);

  // ---- the body: head with orbit turrets, then the mantle that breathes ----
  const body = new THREE.Group();
  body.position.set(0, 0.085, 0);
  group.add(body);
  const headGeo = loftX([
    [0.095, 0.02, 0.018, -0.006],
    [0.078, 0.036, 0.032, 0.0],
    [0.058, 0.048, 0.044, 0.006],
    [0.034, 0.056, 0.052, 0.01],
    [0.008, 0.06, 0.058, 0.012],
    [-0.012, 0.061, 0.062, 0.012],
  ], 16, true, false, { x: 0.032, sx: 0.026, sa: 0.55, k: 0.32 });
  body.add(new THREE.Mesh(headGeo, skin));

  const mantleG = new THREE.Group();
  mantleG.position.set(-0.01, 0, 0);
  body.add(mantleG);
  const mantleGeo = loftX([
    [0.0, 0.062, 0.066, 0.01],
    [-0.03, 0.075, 0.08, 0.016],
    [-0.075, 0.083, 0.089, 0.022],
    [-0.125, 0.084, 0.09, 0.026],
    [-0.175, 0.078, 0.083, 0.028],
    [-0.215, 0.066, 0.07, 0.026],
    [-0.25, 0.05, 0.053, 0.022],
    [-0.275, 0.032, 0.034, 0.018],
    [-0.29, 0.012, 0.013, 0.014],
  ], 14, false, true, null);
  mantleG.add(new THREE.Mesh(mantleGeo, skin));

  // the crown pad fills the underside between the arm roots
  const pad = new THREE.Mesh(parkUV(new THREE.SphereGeometry(0.055, 12, 9), UV.body, 0.5, 0.12), skin);
  pad.scale.set(1.2, 0.55, 1.2);
  pad.position.set(0, 0.042, 0);
  group.add(pad);

  // ---- the eyes: gold balls on the orbit turrets, slit pupils lying flat ----
  const irisMat = uwPatch(new THREE.MeshPhysicalMaterial({
    color: 0xc19a4a, roughness: 0.22, metalness: 0,
    clearcoat: 1, clearcoatRoughness: 0.08,
    emissive: 0x33230b, emissiveIntensity: 0.55,
  }), 'octo-iris');
  const pupilMat = uwPatch(new THREE.MeshStandardMaterial({
    color: 0x08080b, roughness: 0.3,
  }), 'octo-pupil');
  const eyeGeo = new THREE.SphereGeometry(0.022, 18, 12);
  const pupilGeo = new THREE.SphereGeometry(0.008, 12, 8);
  const browGeo = parkUV(new THREE.SphereGeometry(0.02, 10, 7), UV.body, 0.32, 0.78);
  for (const m of [1, -1]) {
    const eye = new THREE.Mesh(m > 0 ? eyeGeo : eyeGeo.clone(), irisMat);
    eye.position.set(0.032, 0.058, 0.054 * m);
    body.add(eye);
    // the horizontal slit: long fore-aft, thin top-to-bottom, riding proud
    const pupil = new THREE.Mesh(m > 0 ? pupilGeo : pupilGeo.clone(), pupilMat);
    pupil.scale.set(2.2, 0.5, 1.05);
    pupil.position.set(0.032, 0.059, (0.054 + 0.018) * m);
    body.add(pupil);
    // a narrow hood of skin along the top-rear of the ball: the orbit's lid,
    // behind the gold so it shades the eye without ever covering it
    const brow = new THREE.Mesh(m > 0 ? browGeo : browGeo.clone(), skin);
    brow.scale.set(1.3, 0.55, 0.9);
    brow.position.set(0.027, 0.077, 0.048 * m);
    brow.rotation.x = -0.25 * m;
    body.add(brow);
  }

  // ---- the siphon: a bent tube under the mantle's right flank ----
  const siphon = new THREE.Group();
  siphon.position.set(-0.035, -0.052, 0.04);
  mantleG.add(siphon);
  {
    const segs = 6, ring = 8;
    const a0 = new THREE.Vector3(0, 0, 0);
    const c0 = new THREE.Vector3(-0.02, -0.028, 0.014);
    const b0 = new THREE.Vector3(-0.082, -0.03, 0.032);
    const pos = [], uvA = [], idc = [];
    const pt = (t, out) => out.set(
      (1 - t) * (1 - t) * a0.x + 2 * (1 - t) * t * c0.x + t * t * b0.x,
      (1 - t) * (1 - t) * a0.y + 2 * (1 - t) * t * c0.y + t * t * b0.y,
      (1 - t) * (1 - t) * a0.z + 2 * (1 - t) * t * c0.z + t * t * b0.z);
    const pv = new THREE.Vector3(), tv = new THREE.Vector3(),
      uu = new THREE.Vector3(0, 1, 0), sv = new THREE.Vector3();
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      pt(t, pv);
      pt(Math.min(t + 0.01, 1), tv).sub(pv).normalize();
      uu.set(0, 1, 0).addScaledVector(tv, -tv.y).normalize();
      sv.crossVectors(tv, uu);
      const r = 0.016 - 0.006 * t;
      for (let k = 0; k <= ring; k++) {
        const b2 = (k / ring) * Math.PI * 2;
        pos.push(
          pv.x + (uu.x * Math.cos(b2) + sv.x * Math.sin(b2)) * r,
          pv.y + (uu.y * Math.cos(b2) + sv.y * Math.sin(b2)) * r,
          pv.z + (uu.z * Math.cos(b2) + sv.z * Math.sin(b2)) * r);
        uvA.push(...uvIn(UV.siph, t, k / ring));
      }
    }
    for (let i = 0; i < segs; i++) {
      for (let k = 0; k < ring; k++) {
        const q = i * (ring + 1) + k;
        idc.push(q, q + ring + 1, q + 1, q + 1, q + ring + 1, q + ring + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvA, 2));
    g.setIndex(idc);
    g.computeVertexNormals();
    siphon.add(new THREE.Mesh(g, skin));
    // the bore: a dark disc set just inside the open end
    const boreMat = uwPatch(new THREE.MeshStandardMaterial({ color: 0x241009, roughness: 0.9 }), 'octo-bore');
    const bore = new THREE.Mesh(new THREE.CircleGeometry(0.0085, 10), boreMat);
    pt(0.97, pv);
    bore.position.copy(pv);
    pt(1, tv).sub(pv).normalize();
    bore.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), tv);
    siphon.add(bore);
  }

  // ---- the drive ----
  // per-arm live parameters and their targets; POSTURES writes targets only
  const arms = [], targets = [];
  for (let a = 0; a < 8; a++) {
    arms.push({ lift: 0.18, curl: 0.75, curlTip: 0.9, side: 0, sideTip: 0, reach: 1, waveAmp: 0 });
    targets.push({ lift: 0.18, curl: 0.75, curlTip: 0.9, side: 0, sideTip: 0, reach: 1, waveAmp: 0 });
  }
  const glob = { tilt: -0.25, gait: 0.5, agility: 2.5, breath: 0.8, siphon: 0, bundle: 0, grounded: 1 };
  const globT = { ...glob };
  const rig = {
    group, body, mantleG, siphon, skin, uniforms: u,
    mode: 'match',
    probe: { arm: -1, ph: 0 },       // hunt: which arm is feeling into a crack
    gaitPh: 0,
    breathPh: 0,
    matchT: 0,
    toneT: new THREE.Color(0.55, 0.5, 0.46),
    roughT: 0.85,
  };

  rig.posture = (name) => {
    const p = POSTURES[name] || POSTURES.match;
    rig.mode = name;
    for (let a = 0; a < 8; a++) {
      const fore = Math.cos(AZ[a]);
      Object.assign(targets[a], p.arm(a, fore));
    }
    Object.assign(globT, {
      tilt: p.tilt, gait: p.gait, agility: p.agility,
      breath: p.breath, siphon: p.siphon, bundle: p.bundle, grounded: p.grounded,
    });
  };

  // the camouflage: k is how matched, tone/rough what it is matching to.
  // update() walks uMatch there over ~1.2s, the papillae riding on top.
  rig.setMatch = (k, tone, rough) => {
    rig.matchT = k;
    if (tone !== undefined) rig.toneT.set(tone);
    if (rough !== undefined) rig.roughT = rough;
  };
  rig.matchK = () => u.uMatch.value;

  // arm station scratch shared with the web pass
  const armPts = new Float32Array(8 * (NS + 1) * 3);
  // rest-pose normals, decomposed into each station's frame (shark trick):
  // rebuilt frames recompose them, so the taper's tilt survives any curl
  const nl = new Float32Array(V * 3);
  const framesRest = new Float32Array(8 * (NS + 1) * 9);

  function evalArm(a, A, keepFrames) {
    const L = OCTO_ARM * LJ[a] * A.reach;
    const ds = L / NS;
    const azEff = AZ[a] * (1 - 0.82 * glob.bundle);
    _P[0].set(Math.cos(AZ[a]) * R0, ROOT_Y, Math.sin(AZ[a]) * R0);
    for (let i = 1; i <= NS; i++) {
      const s = (i - 0.5) / NS;
      const we = Math.min(s * 2.4, 1) * A.waveAmp;
      const th = A.lift - A.curl * s - A.curlTip * 2.2 * s * s * s
        + Math.sin(rig.gaitPh - s * 6.8 + PHO[a]) * we;
      const phl = azEff + A.side * s + A.sideTip * 2.2 * s * s * s
        + Math.cos(rig.gaitPh * 0.83 - s * 4.6 + PHO[a] * 1.31) * we * 0.55;
      const ct = Math.cos(th);
      _P[i].set(
        _P[i - 1].x + Math.cos(phl) * ct * ds,
        _P[i - 1].y + Math.sin(th) * ds,
        _P[i - 1].z + Math.sin(phl) * ct * ds);
      // grounded, an arc that dives under the sand is pressed onto it instead
      const fl = 0.006 + rAt(s) * 0.7;
      if (_P[i].y < fl) _P[i].y = fl + (_P[i].y - fl) * (1 - 0.88 * glob.grounded);
    }
    for (let i = 0; i <= NS; i++) {
      _T[i].subVectors(_P[Math.min(i + 1, NS)], _P[Math.max(i - 1, 0)]).normalize();
    }
    // parallel transport, so a coiled tip never flips its sucker face
    _U[0].set(0, 1, 0).addScaledVector(_T[0], -_T[0].y);
    if (_U[0].lengthSq() < 1e-8) _U[0].set(0, 0, 1);
    _U[0].normalize();
    _S[0].crossVectors(_T[0], _U[0]);
    for (let i = 1; i <= NS; i++) {
      _U[i].copy(_U[i - 1]).addScaledVector(_T[i], -_U[i - 1].dot(_T[i]));
      if (_U[i].lengthSq() < 1e-8) _U[i].crossVectors(_S[i - 1], _T[i]);
      _U[i].normalize();
      _S[i].crossVectors(_T[i], _U[i]);
    }
    for (let i = 0; i <= NS; i++) {
      const o = (a * (NS + 1) + i) * 3;
      armPts[o] = _P[i].x; armPts[o + 1] = _P[i].y; armPts[o + 2] = _P[i].z;
      if (keepFrames) {
        const f = (a * (NS + 1) + i) * 9;
        framesRest[f] = _T[i].x; framesRest[f + 1] = _T[i].y; framesRest[f + 2] = _T[i].z;
        framesRest[f + 3] = _U[i].x; framesRest[f + 4] = _U[i].y; framesRest[f + 5] = _U[i].z;
        framesRest[f + 6] = _S[i].x; framesRest[f + 7] = _S[i].y; framesRest[f + 8] = _S[i].z;
      }
    }
  }

  function writeArm(a, withNormals) {
    const base = a * VA;
    for (let i = 0; i <= NS; i++) {
      const r = rAt(i / NS);
      const P = _P[i], T = _T[i], Uv = _U[i], Sv = _S[i];
      for (let k = 0; k <= RING; k++) {
        const beta = (k / RING) * Math.PI * 2 + Math.PI; // k = 0 on the underside
        let cy = Math.cos(beta), sz = Math.sin(beta);
        if (cy < 0) { sz *= 1 + 0.12 * -cy; cy *= 0.7; } // the flat sucker face
        const o = (base + i * RW + k) * 3;
        posArr[o] = P.x + (Uv.x * cy + Sv.x * sz) * r;
        posArr[o + 1] = P.y + (Uv.y * cy + Sv.y * sz) * r;
        posArr[o + 2] = P.z + (Uv.z * cy + Sv.z * sz) * r;
        if (withNormals) {
          const na = nl[o], nb = nl[o + 1], nc = nl[o + 2];
          nrmArr[o] = T.x * na + Uv.x * nb + Sv.x * nc;
          nrmArr[o + 1] = T.y * na + Uv.y * nb + Sv.y * nc;
          nrmArr[o + 2] = T.z * na + Uv.z * nb + Sv.z * nc;
        }
      }
    }
    const to = (base + (NS + 1) * RW) * 3;
    const Pt = _P[NS], Tt = _T[NS];
    const rt = rAt(1);
    posArr[to] = Pt.x + Tt.x * rt * 0.9;
    posArr[to + 1] = Pt.y + Tt.y * rt * 0.9;
    posArr[to + 2] = Pt.z + Tt.z * rt * 0.9;
    if (withNormals) {
      const na = nl[to], nb = nl[to + 1], nc = nl[to + 2];
      nrmArr[to] = Tt.x * na + _U[NS].x * nb + _S[NS].x * nc;
      nrmArr[to + 1] = Tt.y * na + _U[NS].y * nb + _S[NS].y * nc;
      nrmArr[to + 2] = Tt.z * na + _U[NS].z * nb + _S[NS].z * nc;
    }
  }

  function writeWeb() {
    let o = 0;
    for (let p = 0; p < 8; p++) {
      const a = p, b2 = (p + 1) % 8;
      for (let i = 0; i <= WEB_N; i++) {
        const oa = (a * (NS + 1) + i) * 3, ob = (b2 * (NS + 1) + i) * 3;
        const sw = i / WEB_N;
        for (let j = 0; j <= WEB_C; j++) {
          const f = j / WEB_C;
          const dip = Math.sin(Math.PI * f) * (0.01 + 0.042 * sw);
          let x = armPts[oa] + (armPts[ob] - armPts[oa]) * f;
          let y = armPts[oa + 1] + (armPts[ob + 1] - armPts[oa + 1]) * f - dip;
          let z = armPts[oa + 2] + (armPts[ob + 2] - armPts[oa + 2]) * f;
          if (glob.grounded > 0.5 && y < 0.004) y = 0.004 + (y - 0.004) * 0.2;
          webPos[o++] = x; webPos[o++] = y; webPos[o++] = z;
        }
      }
    }
    webGeo.attributes.position.needsUpdate = true;
    webGeo.computeVertexNormals();
  }

  // ---- the rest pose bakes the normal frames, once ----
  {
    for (let a = 0; a < 8; a++) {
      evalArm(a, { lift: 0.18, curl: 0.75, curlTip: 0.9, side: 0, sideTip: 0, reach: 1, waveAmp: 0 }, true);
      writeArm(a, false);
    }
    const probe = new THREE.BufferGeometry();
    probe.setAttribute('position', new THREE.BufferAttribute(posArr.slice(), 3));
    probe.setIndex(new THREE.BufferAttribute(idx.slice(), 1));
    probe.computeVertexNormals();
    const ns = probe.attributes.normal.array;
    // the girth seam is two vertices: average their normals so it never shades
    for (let a = 0; a < 8; a++) {
      const base = a * VA;
      for (let i = 0; i <= NS; i++) {
        const o0 = (base + i * RW) * 3, o1 = (base + i * RW + RING) * 3;
        for (let d = 0; d < 3; d++) {
          const m = (ns[o0 + d] + ns[o1 + d]) / 2;
          ns[o0 + d] = m; ns[o1 + d] = m;
        }
      }
    }
    for (let a = 0; a < 8; a++) {
      const base = a * VA;
      for (let i = 0; i <= NS; i++) {
        const f = (a * (NS + 1) + i) * 9;
        for (let k = 0; k <= RING; k++) {
          const o = (base + i * RW + k) * 3;
          const nx = ns[o], ny2 = ns[o + 1], nz = ns[o + 2];
          nl[o] = nx * framesRest[f] + ny2 * framesRest[f + 1] + nz * framesRest[f + 2];
          nl[o + 1] = nx * framesRest[f + 3] + ny2 * framesRest[f + 4] + nz * framesRest[f + 5];
          nl[o + 2] = nx * framesRest[f + 6] + ny2 * framesRest[f + 7] + nz * framesRest[f + 8];
        }
      }
      const f = (a * (NS + 1) + NS) * 9;
      const to = (base + (NS + 1) * RW) * 3;
      const nx = ns[to], ny2 = ns[to + 1], nz = ns[to + 2];
      nl[to] = nx * framesRest[f] + ny2 * framesRest[f + 1] + nz * framesRest[f + 2];
      nl[to + 1] = nx * framesRest[f + 3] + ny2 * framesRest[f + 4] + nz * framesRest[f + 5];
      nl[to + 2] = nx * framesRest[f + 6] + ny2 * framesRest[f + 7] + nz * framesRest[f + 8];
    }
    probe.dispose();
  }

  rig.posture('match');

  // ---- the tick ----
  rig.update = (t, dt) => {
    // hunt: the probing arm's own targets cycle while it feels into the rock
    if (rig.mode === 'hunt' && rig.probe.arm >= 0) {
      rig.probe.ph += dt * 0.9;
      const pa = targets[rig.probe.arm];
      const pp = rig.probe.ph;
      pa.lift = 0.12;
      pa.curl = 0.3 + 0.2 * Math.sin(pp * 0.7);
      pa.curlTip = 0.35 + 0.75 * Math.sin(pp * 1.7);
      pa.reach = 1.02 + 0.06 * Math.sin(pp * 0.9);
      pa.waveAmp = 0.18;
      pa.side = 0.35 * Math.sin(pp * 0.53);
      pa.sideTip = 0.4 * Math.sin(pp * 0.91);
    }
    // denned, the two showing tips keep stirring: the tell you came to find
    if (rig.mode === 'den') {
      targets[FRONT[0]].curlTip = -0.45 + 0.22 * Math.sin(t * 0.7);
      targets[FRONT[1]].curlTip = -0.45 + 0.22 * Math.sin(t * 0.7 + 1.9);
    }
    const ease = Math.min(dt * glob.agility, 1);
    for (let a = 0; a < 8; a++) {
      const A = arms[a], T2 = targets[a];
      A.lift += (T2.lift - A.lift) * ease;
      A.curl += (T2.curl - A.curl) * ease;
      A.curlTip += (T2.curlTip - A.curlTip) * ease;
      A.side += (T2.side - A.side) * ease;
      A.sideTip += (T2.sideTip - A.sideTip) * ease;
      A.reach += (T2.reach - A.reach) * ease;
      A.waveAmp += (T2.waveAmp - A.waveAmp) * ease;
    }
    const ge = Math.min(dt * 2.5, 1);
    glob.tilt += (globT.tilt - glob.tilt) * ge;
    glob.gait += (globT.gait - glob.gait) * ge;
    glob.agility += (globT.agility - glob.agility) * ge;
    glob.breath += (globT.breath - glob.breath) * ge;
    glob.siphon += (globT.siphon - glob.siphon) * Math.min(dt * 5, 1);
    glob.bundle += (globT.bundle - glob.bundle) * Math.min(dt * 4, 1);
    glob.grounded += (globT.grounded - glob.grounded) * Math.min(dt * 4, 1);
    rig.gaitPh += glob.gait * dt;
    rig.breathPh += glob.breath * 1.15 * dt;

    // the mantle breathes; jetting, the siphon flares with each pump instead
    const br = Math.sin(rig.breathPh);
    const bk = 0.045 * Math.min(glob.breath, 1.2);
    mantleG.scale.set(1 + br * bk * 0.35, 1 + br * bk, 1 + br * bk);
    body.rotation.z = glob.tilt;
    body.position.y = 0.085 + Math.sin(rig.gaitPh * 0.5) * 0.004 * Math.min(glob.gait, 2);
    const sf = 1 + glob.siphon * (0.22 + 0.3 * Math.max(Math.sin(t * 9), 0));
    siphon.scale.setScalar(sf);

    // camouflage walks in over ~1.2s, and lets go about twice as fast
    const um = u.uMatch;
    const d = rig.matchT - um.value;
    um.value += Math.sign(d) * Math.min(Math.abs(d), dt / (d > 0 ? 1.2 : 0.6));
    const tl = Math.min(dt / 1.2, 1);
    u.uMatchTone.value.lerp(rig.toneT, tl);
    u.uMatchRough.value += (rig.roughT - u.uMatchRough.value) * tl;
    u.uPap.value = Math.pow(um.value, 1.4);

    for (let a = 0; a < 8; a++) {
      evalArm(a, arms[a], false);
      writeArm(a, true);
    }
    armGeo.attributes.position.needsUpdate = true;
    armGeo.attributes.normal.needsUpdate = true;
    writeWeb();
  };

  rig.update(0, 0.1);
  // measured reach over and under the origin, for the swim clamps
  const box = new THREE.Box3().setFromObject(group);
  rig.extent = { up: box.max.y, down: -box.min.y };
  armGeo.boundingBox = null; // measured off one pose: do not let it cache
  webGeo.boundingBox = null;
  return rig;
}

// ---------------------------------------------------------------- the ink
// A short-lived cloud: a handful of billboard puffs breathing out from one
// point, their alpha eaten away by a noise threshold that climbs with age so
// the cloud dissolves from its thin edges inward. The texture is painted
// here and belongs to this cloud alone — never shared() — so any disposal
// sweep may take it with the group.
function inkTexture() {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const rand = mulberry32(6553);
  g.fillStyle = '#000';
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 90; i++) {
    const a = rand() * Math.PI * 2;
    const rr = Math.pow(rand(), 1.6) * S * 0.34;
    const x = S / 2 + Math.cos(a) * rr, y = S / 2 + Math.sin(a) * rr;
    const r = 6 + rand() * 26;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(255,255,255,${0.25 + rand() * 0.5})`);
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

// `size` scales the puffs (their billboard size is set in view space, so
// a scaled group alone would only pull the centres in): 1 is the octopus's
// cloud, the bigfin squid puffs about half of it
export function buildInkCloud(size = 1) {
  const texture = inkTexture();
  const PUFFS = 7;
  const pos = new Float32Array(PUFFS * 4 * 3);
  const uv = new Float32Array(PUFFS * 4 * 2);
  const ctr = new Float32Array(PUFFS * 4 * 3);
  const rnd = new Float32Array(PUFFS * 4 * 4);
  const idx = new Uint16Array(PUFFS * 6);
  const corners = [[-0.5, -0.5, 0, 0], [0.5, -0.5, 1, 0], [0.5, 0.5, 1, 1], [-0.5, 0.5, 0, 1]];
  for (let p = 0; p < PUFFS; p++) {
    for (let k = 0; k < 4; k++) {
      const v = p * 4 + k;
      pos[v * 3] = corners[k][0]; pos[v * 3 + 1] = corners[k][1];
      uv[v * 2] = corners[k][2]; uv[v * 2 + 1] = corners[k][3];
    }
    const q = p * 4;
    idx[p * 6] = q; idx[p * 6 + 1] = q + 1; idx[p * 6 + 2] = q + 2;
    idx[p * 6 + 3] = q; idx[p * 6 + 4] = q + 2; idx[p * 6 + 5] = q + 3;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const aCtr = new THREE.BufferAttribute(ctr, 3).setUsage(THREE.DynamicDrawUsage);
  const aRnd = new THREE.BufferAttribute(rnd, 4).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aCtr', aCtr);
  geo.setAttribute('aRnd', aRnd);
  geo.setIndex(new THREE.BufferAttribute(idx, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      { uProg: { value: 1 }, uTint: { value: new THREE.Color(0x0b0d16) }, uSize: { value: size } },
    ]),
    vertexShader: `
      attribute vec3 aCtr;
      attribute vec4 aRnd;
      uniform float uProg;
      uniform float uSize;
      varying vec2 vUv;
      varying float vA;
      varying float vPg;
      #include <fog_pars_vertex>
      void main() {
        float pg = clamp((uProg - aRnd.w * 0.22) / (1.0 - aRnd.w * 0.22), 0.0, 1.0);
        float grow = pow(pg, 0.55);
        vec3 c3 = aCtr * (0.25 + 1.6 * grow) * uSize;
        c3.y += pg * pg * 0.5 * uSize;
        float size = (0.1 + 0.62 * grow) * aRnd.z * uSize;
        float ang = aRnd.x + aRnd.y * pg * 2.2;
        vec2 rc = vec2(
          position.x * cos(ang) - position.y * sin(ang),
          position.x * sin(ang) + position.y * cos(ang));
        vec4 mvPosition = modelViewMatrix * vec4(c3, 1.0);
        mvPosition.xy += rc * size;
        gl_Position = projectionMatrix * mvPosition;
        vUv = uv;
        vA = (1.0 - smoothstep(0.55, 1.0, pg)) * smoothstep(0.0, 0.06, pg);
        vPg = pg;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform sampler2D uInkTex;
      uniform vec3 uTint;
      varying vec2 vUv;
      varying float vA;
      varying float vPg;
      #include <fog_pars_fragment>
      void main() {
        float n = texture2D(uInkTex, vUv).r;
        float th = 0.14 + vPg * 0.8;
        float a = smoothstep(th, th + 0.34, n) * vA;
        float rad = length(vUv - 0.5) * 2.0;
        a *= 1.0 - smoothstep(0.7, 1.0, rad); // no quad edge survives
        if (a < 0.004) discard;
        gl_FragColor = vec4(uTint, a * 0.6);
        #include <fog_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    fog: true,
  });
  mat.uniforms.uInkTex = { value: texture };

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.visible = false;
  const group = new THREE.Group();
  group.name = 'octo-ink';
  group.add(mesh);

  const fire = (x, y, z) => {
    group.position.set(x, y, z);
    for (let p = 0; p < PUFFS; p++) {
      const a = Math.random() * Math.PI * 2;
      const rr = 0.06 + Math.random() * 0.24;
      const cx = Math.cos(a) * rr, cy = (Math.random() - 0.3) * 0.16, cz = Math.sin(a) * rr;
      const r0 = Math.random() * Math.PI * 2, spin = (Math.random() - 0.5) * 2,
        sc = 0.75 + Math.random() * 0.6, dl = Math.random();
      for (let k = 0; k < 4; k++) {
        const v = p * 4 + k;
        ctr[v * 3] = cx; ctr[v * 3 + 1] = cy; ctr[v * 3 + 2] = cz;
        rnd[v * 4] = r0; rnd[v * 4 + 1] = spin; rnd[v * 4 + 2] = sc; rnd[v * 4 + 3] = dl;
      }
    }
    aCtr.needsUpdate = true;
    aRnd.needsUpdate = true;
    mat.uniforms.uProg.value = 0;
    mesh.visible = true;
  };
  const update = (dt) => {
    if (!mesh.visible) return false;
    mat.uniforms.uProg.value += dt / 2.8;
    if (mat.uniforms.uProg.value >= 1) mesh.visible = false;
    return mesh.visible;
  };
  return { group, texture, fire, update, active: () => mesh.visible };
}
