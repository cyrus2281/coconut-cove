// The bigfin reef squid (Sepioteuthis lessoniana), the loliginid of every
// Indo-Pacific reef flat, and the one squid a snorkeller actually meets: a
// line of them hangs a metre or two under the surface over the coral,
// all facing the same way. The tell that it is a bigfin and not a generic
// squid is the fin: an undulating skirt that runs the WHOLE length of the
// mantle and closes on the tip, so the outline reads as an oval and the
// animal as half a cuttlefish. The rest of the field marks: a stout,
// bluntly tapered mantle in translucent olive-bronze scattered with
// reddish-brown chromatophores and iridescent flecks (with the species' pair
// of iridescent transverse spots on the back), a broad head with two very
// large forward-set eyes wearing a teal-green shine, eight stout arms plus
// the two feeding tentacles bunched ahead to a loose point.
//
// The rig is cheap on purpose: a shoal is four to six of these, so nothing
// is rewritten on the CPU. The fin ripple, the arm sway and bunching, the
// mantle's breathing and the jet's contraction all ride the vertex shader off
// a handful of uniforms; the skin's chromatophore flicker, the shoal-wide
// passing-cloud pulse and the alarm banding ride the fragment shader off a
// few more (the octopus's uMatch idea, turned from "match the rock" into
// "the shoal changes colour together"). world/squid.js is the brain; the
// /components page shows a trio alone.
//
// Local space: arms point up +x, the mantle tip lies at -x, origin at the
// mantle's front edge on the body's midline. A jet travels mantle-first, so
// the brain aims local -x down the travel.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../core/rng.js';
import {
  uwAttach, uwPatch, UW_VERT_DECL, UW_WPOS_VERT, UW_FRAG_DECL, UW_CAUSTIC_FRAG,
} from '../world/underwater.js';

export const SQUID_MANTLE = 0.222;   // mantle length, metres at scale 1
const ML = SQUID_MANTLE;
const HEAD_X = 0.062;                // where the head ends and the arms begin
const FIN_MAX = 0.052;               // the skirt's widest reach off the flank

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

// monotone cubic hermite through [[x, y], ...] (the lionfish's profile curve)
function curve(pts) {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), n = xs.length, m = new Array(n);
  for (let i = 0; i < n; i++) {
    if (i === 0) m[i] = (ys[1] - ys[0]) / (xs[1] - xs[0]);
    else if (i === n - 1) m[i] = (ys[n - 1] - ys[n - 2]) / (xs[n - 1] - xs[n - 2]);
    else m[i] = (ys[i + 1] - ys[i - 1]) / (xs[i + 1] - xs[i - 1]);
  }
  for (let i = 0; i < n - 1; i++) {
    const d = (ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]);
    if (d === 0) { m[i] = 0; m[i + 1] = 0; } else {
      const a = m[i] / d, b = m[i + 1] / d, s = Math.hypot(a, b);
      if (s > 3) { m[i] = (3 * a / s) * d; m[i + 1] = (3 * b / s) * d; }
    }
  }
  return function (x) {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (i < n - 2 && x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], s = (x - xs[i]) / h, s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * ys[i] + (s3 - 2 * s2 + s) * h * m[i]
      + (-2 * s3 + 3 * s2) * ys[i + 1] + (s3 - s2) * h * m[i + 1];
  };
}

// ------------------------------------------------------------------ the atlas
// One 1024x512 canvas: the body cell (head + mantle, u front -> tip, v belly
// -> back and mirrored so both flanks share one paint), the fin cell (u along
// the mantle, v root -> edge) and the arm cell (u root -> tip, v oral face ->
// aboral back). [u0, v0, u1, v1].
const UV = {
  body: [0.00, 0.50, 1.00, 1.00],
  fin: [0.00, 0.25, 1.00, 0.50],
  arm: [0.00, 0.00, 1.00, 0.25],
};
const GUTTER = 0.006;
const uvIn = (rect, u, v) => [
  rect[0] + GUTTER + (rect[2] - rect[0] - GUTTER * 2) * u,
  rect[1] + GUTTER + (rect[3] - rect[1] - GUTTER * 2) * v,
];

function squidAtlas() {
  const W = 1024, H = 512;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  const rand = mulberry32(5177);

  // clip to a cell and hand the painter 0..1 local coords (local y runs DOWN
  // the canvas: y = 0 is the top of the cell, v = v1)
  const cell = (rect, draw) => {
    const [u0, v0, u1, v1] = rect;
    const x = u0 * W, y = (1 - v1) * H, w = (u1 - u0) * W, h = (v1 - v0) * H;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.translate(x, y);
    ctx.scale(w, h);
    draw(ctx, w, h);
    ctx.restore();
  };
  const dot = (g, x, y, r, col, a) => {
    g.fillStyle = `rgba(${col},${a})`;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  };
  const blob = (g, x, y, r, col, a) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(${col},${a})`);
    gr.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  };
  // the iridophore flecks: pale cyan-green with the odd pink one. The
  // shader finds them again as the only pixels bluer than they are red and
  // makes them glint with the view, so keep them the only cool paint here.
  const fleck = (g, x, y, r, a) => {
    dot(g, x, y, r, rand() < 0.8 ? '150,235,222' : '226,184,236', a);
  };
  // the chromatophores: reddish-brown pigment dots, a couple of sizes
  const chrom = (g, x, y, r, a) => dot(g, x, y, r, rand() < 0.6 ? '112,58,30' : '84,52,36', a);

  // ---- the body: y 0 = the back (v = 1), y 1 = the belly (v = 0) ----
  // x 0 = the arm crown, x ~0.25 = the mantle's front edge, x 1 = the tip
  cell(UV.body, (g, w, h) => {
    const px = 1 / w, py = 1 / h;
    const base = g.createLinearGradient(0, 0, 0, 1);
    base.addColorStop(0, '#8a865a');    // the back: olive-bronze
    base.addColorStop(0.25, '#a39c6a');
    base.addColorStop(0.55, '#c2bb8e');  // the flank
    base.addColorStop(0.82, '#dcd7b2');
    base.addColorStop(1, '#e8e4c6');     // the belly: pale, nearly clear
    g.fillStyle = base;
    g.fillRect(0, 0, 1, 1);
    // the visceral mass and the ink sac showing through the translucent
    // back: a soft dark olive-brown core down the dorsal midline, strongest
    // over the front two thirds of the mantle, gone by the tip
    {
      const core = g.createLinearGradient(0, 0, 0, 0.3);
      core.addColorStop(0, 'rgba(62,50,26,0.72)');
      core.addColorStop(0.45, 'rgba(62,50,26,0.42)');
      core.addColorStop(1, 'rgba(62,50,26,0)');
      g.fillStyle = core;
      g.fillRect(0.24, 0, 0.5, 0.3);
      const fade = g.createLinearGradient(0.6, 0, 0.98, 0);
      fade.addColorStop(0, 'rgba(112,106,62,0)');
      fade.addColorStop(1, 'rgba(112,106,62,0.7)');
      g.fillStyle = fade;
      g.fillRect(0.6, 0, 0.4, 0.32);
      // the head is a shade paler than the mantle, and a faint ring of
      // darker skin sits around each eye socket on the flank
      g.fillStyle = 'rgba(214,208,170,0.28)';
      g.fillRect(0, 0, 0.24, 1);
      g.strokeStyle = 'rgba(96,84,52,0.35)';
      g.lineWidth = 0.012;
      g.beginPath();
      g.ellipse(0.12, 0.5, 0.05, 0.13, 0, 0, Math.PI * 2);
      g.stroke();
    }
    // the pair of iridescent transverse spots the species carries on the
    // dorsal mantle: one either side of the midline (v mirrors, so painting
    // one spot on this side of the seam puts one on each flank)
    {
      const x = 0.46, y = 0.12;
      const gr = g.createRadialGradient(x, y, 0, x, y, 0.036);
      gr.addColorStop(0, 'rgba(190,245,232,0.85)');
      gr.addColorStop(0.55, 'rgba(150,225,215,0.45)');
      gr.addColorStop(1, 'rgba(150,225,215,0)');
      g.fillStyle = gr;
      g.save();
      g.translate(x, y);
      g.scale(1, 0.55);
      g.beginPath();
      g.arc(0, 0, 0.036, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    // big soft mottle, then the chromatophore field: dense on the back,
    // sparse on the belly
    for (let i = 0; i < 70; i++) {
      const x = rand(), y = Math.pow(rand(), 1.6);
      const r = 0.02 + rand() * 0.06;
      if (rand() < 0.6) blob(g, x, y, r, '92,66,34', 0.1 + rand() * 0.16);
      else blob(g, x, y, r, '206,198,150', 0.08 + rand() * 0.14);
    }
    for (let i = 0; i < 3200; i++) {
      const x = rand(), y = Math.pow(rand(), 1.9);
      chrom(g, x, y, (1.1 + rand() * 2.2) * px, 0.3 + rand() * 0.45);
    }
    for (let i = 0; i < 220; i++) {
      const x = rand(), y = Math.pow(rand(), 2.2);
      chrom(g, x, y, (3 + rand() * 3) * px, 0.14 + rand() * 0.2);
    }
    for (let i = 0; i < 460; i++) {
      const x = rand(), y = Math.pow(rand(), 1.4);
      fleck(g, x, y, (1.1 + rand() * 1.3) * px, 0.55 + rand() * 0.45);
    }
    // faint muscle sheen lines along the mantle, bump-free version
    for (let i = 0; i < 30; i++) {
      const y = rand();
      g.strokeStyle = `rgba(${rand() < 0.5 ? '70,60,36' : '230,224,190'},0.08)`;
      g.lineWidth = 2 * py;
      g.beginPath();
      g.moveTo(0.25, y);
      g.quadraticCurveTo(0.6, y + (rand() - 0.5) * 0.06, 1, y + (rand() - 0.5) * 0.05);
      g.stroke();
    }
  });

  // ---- the fin: y 0 = the free edge (v = 1), y 1 = the root (v = 0) ----
  cell(UV.fin, (g, w, h) => {
    const px = 1 / w;
    const base = g.createLinearGradient(0, 0, 0, 1);
    base.addColorStop(0, '#d0cba4');    // the edge: pale, translucent
    base.addColorStop(0.5, '#b0a97c');
    base.addColorStop(0.85, '#918a58');
    base.addColorStop(1, '#7e7a4b');    // the root, meeting the mantle's tone
    g.fillStyle = base;
    g.fillRect(0, 0, 1, 1);
    // the fin line: the darker seam where the skirt leaves the body
    const seam = g.createLinearGradient(0, 0.86, 0, 1);
    seam.addColorStop(0, 'rgba(78,64,36,0)');
    seam.addColorStop(1, 'rgba(78,64,36,0.55)');
    g.fillStyle = seam;
    g.fillRect(0, 0.86, 1, 0.14);
    // radial muscle striations, root to edge
    for (let i = 0; i < 140; i++) {
      const x = i / 140 + (rand() - 0.5) * 0.004;
      g.strokeStyle = `rgba(${rand() < 0.5 ? '120,108,66' : '236,232,204'},${0.1 + rand() * 0.14})`;
      g.lineWidth = (0.8 + rand() * 1.2) * px;
      g.beginPath();
      g.moveTo(x, 1);
      g.lineTo(x + (rand() - 0.5) * 0.02, 0.02 + rand() * 0.1);
      g.stroke();
    }
    // sparse chromatophores, thickest near the root, and a few flecks
    for (let i = 0; i < 1600; i++) {
      const x = rand(), y = 1 - Math.pow(rand(), 1.5);
      chrom(g, x, y, (1.0 + rand() * 2.0) * px, 0.22 + rand() * 0.4);
    }
    for (let i = 0; i < 90; i++) fleck(g, rand(), 0.4 + rand() * 0.6, (0.6 + rand()) * px, 0.5);
  });

  // ---- the arm: y 0 = the aboral back (v = 1), y 1 = the oral face (v = 0) ----
  cell(UV.arm, (g, w, h) => {
    const px = 1 / w;
    const base = g.createLinearGradient(0, 0, 0, 1);
    base.addColorStop(0, '#7d7646');
    base.addColorStop(0.45, '#a89f6c');
    base.addColorStop(0.7, '#cfc79c');
    base.addColorStop(1, '#e4dfbf');    // the sucker face, pale cream
    g.fillStyle = base;
    g.fillRect(0, 0, 1, 1);
    for (let i = 0; i < 900; i++) {
      const x = rand(), y = Math.pow(rand(), 1.6) * 0.72;
      chrom(g, x, y, (0.6 + rand() * 1.2) * px, 0.25 + rand() * 0.45);
    }
    for (let i = 0; i < 90; i++) fleck(g, rand(), rand() * 0.6, (0.6 + rand()) * px, 0.55);
    // two rows of suckers down the oral face, shrinking with the taper
    let u = 0.03, k = 0;
    while (u < 0.94) {
      const t = u;
      const sr = 0.05 * (1 - t * 0.78) + 0.008;
      const y = 0.9 + (k % 2 ? 0.045 : -0.045) * (1 - t * 0.4);
      g.fillStyle = `rgba(240,232,206,${0.85 - t * 0.3})`;
      g.beginPath(); g.ellipse(u, y, sr * 0.16, sr, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = `rgba(138,96,58,${0.5 - t * 0.25})`;
      g.lineWidth = 1.2 * px;
      g.beginPath(); g.ellipse(u, y, sr * 0.16, sr, 0, 0, Math.PI * 2); g.stroke();
      g.fillStyle = `rgba(110,72,44,${0.35 - t * 0.15})`;
      g.beginPath(); g.ellipse(u, y, sr * 0.06, sr * 0.4, 0, 0, Math.PI * 2); g.fill();
      u += 0.035 * (1 - t * 0.7) + 0.005;
      k++;
    }
    // the tip goes clean, as on the octopus: a 2mm tube wraps a few pixels
    const tipG = g.createLinearGradient(0.9, 0, 1, 0);
    tipG.addColorStop(0, 'rgba(176,168,120,0)');
    tipG.addColorStop(1, 'rgba(176,168,120,0.9)');
    g.fillStyle = tipG;
    g.fillRect(0.9, 0, 0.1, 1);
  });

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

// the eye: a sphere whose +y pole faces out of the head. Pupil at the pole,
// then the iris ring in teal-green, then the silvery iridophore rim that
// gives a squid's eye its shine. Emissive too (same paint), so the ring
// keeps a glow in the underwater gloom.
function eyeTexture() {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const rand = mulberry32(9013);
  const grad = g.createLinearGradient(0, 0, 0, S);
  grad.addColorStop(0.00, '#04060a');   // the pupil
  grad.addColorStop(0.17, '#04060a');
  grad.addColorStop(0.20, '#0b3a33');
  grad.addColorStop(0.24, '#1d8a72');   // the iris: teal-green
  grad.addColorStop(0.31, '#4fc9a2');
  grad.addColorStop(0.37, '#2f9c86');
  grad.addColorStop(0.41, '#c6ece4');   // the iridophore rim: silver-cyan
  grad.addColorStop(0.47, '#e8f4f0');
  grad.addColorStop(0.52, '#8aa8a0');
  grad.addColorStop(0.6, '#3a4038');    // into the socket
  grad.addColorStop(1, '#2a2c26');
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);
  // radial sparkle in the iris and the rim
  for (let i = 0; i < 260; i++) {
    const x = rand() * S, y = S * (0.22 + rand() * 0.28);
    g.fillStyle = `rgba(${rand() < 0.5 ? '190,255,230' : '40,120,100'},${0.15 + rand() * 0.3})`;
    g.fillRect(x, y, 1 + rand() * 2, 3 + rand() * 9);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// The paint a shoal shares: painted once per shoal (the brain) or per view
// (the /components page), never marked shared, so any disposal sweep may
// take it with the group.
export function squidAssets() {
  return { map: squidAtlas(), eye: eyeTexture() };
}

// ------------------------------------------------------------------ the skin
// One physical material for the body (mantle, head, arms) and its
// translucent twin for the fins: the same program, so a shoal is two
// programs. Vertex side: the arms sway and bunch, the mantle breathes and
// contracts, the fins ripple and fold. Fragment side: the chromatophore
// flicker, the passing-cloud pulse the whole shoal shares (uPulse + uCloud
// are handed in by the brain), the alarm bars, the night paleness, and the
// iridophore glints that shift with the view.
const SKIN_VERT = /* glsl */ `
  attribute vec4 aArm;   // arms: (spine y, spine z, s along the arm, phase)
  attribute vec4 aFin;   // fins: (k across the fin, u along the mantle, z reach off the root, 0)
  uniform float uTime;
  uniform float uBunch;
  uniform float uSway;
  uniform float uBreath;
  uniform float uFinT;
  uniform float uFinAmp;
  uniform float uFold;
  varying vec3 vLocal;
  varying float vFinK;
`;
const SKIN_VERT_BODY = /* glsl */ `
  {
    vLocal = position;
    vFinK = aFin.x;
    // the arms: bunched to a point (uBunch 1) or splayed (uBunch < 0)
    float s = aArm.z;
    float ss = smoothstep(0.0, 0.7, s);
    float bk = 1.0 - 0.62 * uBunch * ss;
    transformed.yz += aArm.xy * (bk - 1.0);
    // and a slow feel of the water at the tips
    float sw = s * s * 0.0075 * uSway;
    transformed.y += sin(uTime * 1.7 + aArm.w - s * 3.0) * sw;
    transformed.z += cos(uTime * 1.3 + aArm.w * 1.3 - s * 2.6) * sw;
    // the mantle breathes (uBreath signed: a pump contracts it)
    float mant = smoothstep(0.0, -0.03, position.x) * (1.0 - smoothstep(-0.19, -0.222, position.x));
    transformed.yz *= 1.0 + uBreath * mant;
    // the fin skirt: a wave running along the margin, strongest at the edge
    float k = aFin.x;
    float ripple = sin(uFinT - aFin.y * 10.5) * pow(k, 1.5) * uFinAmp
      + sin(uFinT * 1.7 - aFin.y * 17.0 + 1.3) * pow(k, 2.0) * uFinAmp * 0.22;
    transformed.y += ripple;
    // folded for a jet: pulled in against the flank and down
    transformed.z -= aFin.z * uFold * 0.72;
    transformed.y -= abs(aFin.z) * uFold * 0.5;
  }
`;
const SKIN_FRAG = /* glsl */ `
  uniform float uFlicker;
  uniform float uAlarm;
  uniform float uPale;
  uniform float uCloud;
  uniform float uPulse;
  varying vec3 vLocal;
  varying float vFinK;
`;
const SKIN_FRAG_MAP = /* glsl */ `
  float sqFleck = 0.0;
  {
    vec3 base = diffuseColor.rgb;
    // the iridophores: the only cool pixels in the paint
    sqFleck = smoothstep(0.05, 0.22, base.b - base.r);
    // at night the animal goes ghost-pale: chromatophores relaxed
    base = mix(base, vec3(0.88, 0.89, 0.80), uPale * 0.55);
    // chromatophore flicker: two drifting speckle fields, thresholded
    vec3 q = vLocal * vec3(140.0, 175.0, 175.0);
    float n1 = sin(q.x + uTime * 1.9) * sin(q.y * 1.13 - uTime * 1.4) * sin(q.z * 0.91 + uTime * 2.3);
    float n2 = sin(q.x * 1.71 - uTime * 2.6 + 1.7) * sin(q.y * 1.53 + uTime * 1.1) * sin(q.z * 1.37 - uTime * 1.7);
    float chromK = smoothstep(0.62 - 0.36 * uFlicker - 0.3 * uAlarm, 0.92, n1 * 0.6 + n2 * 0.4);
    // the passing cloud: dark waves rolling down the body, shoal-wide (two
    // bands to a mantle, broad and soft, so they read from a few metres)
    float cloud = uCloud * smoothstep(-0.1, 0.75, sin(vLocal.x * 36.0 + uPulse));
    // alarm: the zebra bars across the mantle
    float bars = uAlarm * smoothstep(0.05, 0.6, sin(vLocal.x * 78.0 + 0.4)) * smoothstep(0.08, -0.02, vLocal.x);
    float dark = clamp(chromK * (0.42 + 0.4 * uAlarm) + cloud + bars * 0.6 + uAlarm * 0.12, 0.0, 0.88);
    dark *= 1.0 - 0.7 * uPale;
    vec3 brown = vec3(0.23, 0.12, 0.06);
    diffuseColor.rgb = mix(base, brown, dark);
  }
`;
const SKIN_FRAG_EMIT = /* glsl */ `
  {
    vec3 vd = normalize(vViewPosition);
    float ndv = abs(dot(normal, vd));
    float rim = pow(1.0 - ndv, 2.5);
    // light through the thin skin at the edges: what makes it read translucent
    totalEmissiveRadiance += diffuseColor.rgb * rim * (RIM_K + 0.3 * uPale) * (0.3 + 0.7 * uSunI);
    // the iridophore glints walk their hue with the view
    vec3 irid = vec3(0.45 + 0.4 * sin(ndv * 9.0), 0.85, 0.72 + 0.28 * cos(ndv * 7.0));
    totalEmissiveRadiance += irid * sqFleck * (0.3 + 0.6 * rim) * (0.2 + 0.8 * uSunI) * (1.0 - uAlarm * 0.5);
  }
`;

function skinMaterial(map, u, fin) {
  const mat = new THREE.MeshPhysicalMaterial({
    map,
    roughness: fin ? 0.5 : 0.4,
    metalness: 0,
    clearcoat: fin ? 0.25 : 0.55,
    clearcoatRoughness: 0.35,
    side: fin ? THREE.DoubleSide : THREE.FrontSide,
    transparent: fin,
    depthWrite: !fin,
    emissive: 0x0b0c08,
    emissiveIntensity: 0.25,
  });
  mat.onBeforeCompile = (shader) => {
    uwAttach(shader);
    for (const k of ['uBunch', 'uSway', 'uBreath', 'uFinT', 'uFinAmp', 'uFold',
      'uFlicker', 'uAlarm', 'uPale', 'uCloud', 'uPulse']) {
      shader.uniforms[k] = u[k];
    }
    shader.vertexShader = (SKIN_VERT + UW_VERT_DECL + shader.vertexShader)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      ${SKIN_VERT_BODY}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
      ${UW_WPOS_VERT}`);
    shader.fragmentShader = (SKIN_FRAG + UW_FRAG_DECL + shader.fragmentShader)
      .replace('#include <map_fragment>', `#include <map_fragment>
      ${SKIN_FRAG_MAP}
      ${fin ? 'diffuseColor.a = mix(0.98, 0.78, vFinK) * (1.0 - 0.25 * uPale);' : ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      ${SKIN_FRAG_EMIT.replace('RIM_K', fin ? '0.12' : '0.3')}
      ${UW_CAUSTIC_FRAG}`);
  };
  mat.customProgramCacheKey = () => (fin ? 'cove-squid-fin-v1' : 'cove-squid-skin-v1');
  return mat;
}

// ------------------------------------------------------------- the geometry
// The mantle's profile: half-width and half-height against x (0 at the front
// edge, -ML at the tip). Stout and bluntly tapered, widest a third back.
const halfWd = curve([
  [0.0, 0.045], [0.03, 0.049], [0.07, 0.0505], [0.11, 0.048], [0.145, 0.042],
  [0.175, 0.032], [0.2, 0.019], [0.214, 0.009], [ML, 0.0015],
]);
const halfW = (x) => halfWd(-x);
const halfH = (x) => halfW(x) * 0.88;

// station loft along x: rows of [x, w, h, yc], ring segments, uv rect with
// u from uFn(x), v belly (0) -> back (1) mirrored across the flanks
function loftX(stations, ring, rect, uFn, { capFront = false, capBack = false, orbit = null } = {}) {
  const pos = [], uv = [], idx = [];
  const rows = [];
  for (const [x, w, h, yc] of stations) {
    const row = [];
    for (let k = 0; k <= ring; k++) {
      const beta = (k / ring) * Math.PI * 2;
      const cy = -Math.cos(beta), sz = Math.sin(beta);
      let bulge = 1;
      if (orbit) {
        const du = (x - orbit.x) / orbit.sx;
        for (const m of [1, -1]) {
          const target = Math.atan2(m, orbit.up); // on the flank, a shade above the midline
          let da = Math.atan2(sz, cy) - target;
          da = Math.atan2(Math.sin(da), Math.cos(da)) / orbit.sa;
          bulge += orbit.k * Math.exp(-(du * du + da * da));
        }
      }
      row.push(pos.length / 3);
      pos.push(x, yc + cy * h * bulge, sz * w * bulge);
      uv.push(...uvIn(rect, uFn(x), 1 - Math.abs((k / ring) * 2 - 1)));
    }
    rows.push(row);
  }
  for (let i = 0; i < rows.length - 1; i++) {
    for (let k = 0; k < ring; k++) {
      idx.push(rows[i][k], rows[i][k + 1], rows[i + 1][k]);
      idx.push(rows[i][k + 1], rows[i + 1][k + 1], rows[i + 1][k]);
    }
  }
  const cap = (row, st, facing) => {
    const cI = pos.length / 3;
    pos.push(st[0] + 0.003 * facing, st[3], 0);
    uv.push(...uvIn(rect, uFn(st[0]), 0.5));
    for (let k = 0; k < ring; k++) {
      if (facing > 0) idx.push(cI, row[k + 1], row[k]);
      else idx.push(cI, row[k], row[k + 1]);
    }
  };
  if (capFront) cap(rows[0], stations[0], 1);
  if (capBack) cap(rows[rows.length - 1], stations[stations.length - 1], -1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// every part carries both rig attributes so the parts can merge: zeros
// where the shader should leave a vertex alone
function withRigAttrs(geo, arm = null, fin = null) {
  const n = geo.attributes.position.count;
  geo.setAttribute('aArm', new THREE.BufferAttribute(arm || new Float32Array(n * 4), 4));
  geo.setAttribute('aFin', new THREE.BufferAttribute(fin || new Float32Array(n * 4), 4));
  return geo;
}

// u along the body cell: the arm crown at 0, the mantle tip at 1
const bodyU = (x) => (HEAD_X - x) / (HEAD_X + ML);

function mantleGeo() {
  const N = 22, RING = 20;
  // the collar: the free front edge rolls in a little over the neck, so the
  // opening reads as a rim the head sits in rather than a pipe's flat end
  const st = [[0.007, halfW(0) * 0.93, halfH(0) * 0.93, 0]];
  for (let i = 0; i <= N; i++) {
    const u = Math.pow(i / N, 0.9);
    const x = -ML * u;
    st.push([x, halfW(x), halfH(x), 0]);
  }
  return withRigAttrs(loftX(st, RING, UV.body, bodyU, { capBack: true }));
}

function headGeo() {
  // stations run front to back like the mantle's: loftX winds its faces
  // for decreasing x, and a head listed the other way is inside out
  const st = [
    [HEAD_X, 0.02, 0.019, 0],
    [0.058, 0.026, 0.024, 0],
    [0.05, 0.032, 0.029, 0],
    [0.038, 0.037, 0.033, 0],
    [0.022, 0.04, 0.0355, 0],
    [0.006, 0.042, 0.037, 0],
    [-0.014, 0.043, 0.038, 0],
  ];
  // the orbits: the eyes sit on soft turrets on the flank, a shade above
  // the midline, where a squid wears them
  return withRigAttrs(loftX(st, 20, UV.body, bodyU, {
    capFront: true, orbit: { x: 0.03, sx: 0.02, sa: 0.62, k: 0.14, up: 0.28 },
  }));
}

// the fin skirt: two sheets rooted dorsolaterally along the mantle, each
// reaching FIN_MAX at ~58% back and closing to nothing on the tip. aFin
// carries (k across, u along, signed z reach) for the shader's ripple and fold.
const FIN_N = 26, FIN_K = 5;
const finReach = (u) => {
  const uu = 0.035 + 0.965 * u;
  return FIN_MAX * Math.pow(Math.max(Math.sin(Math.PI * Math.pow(uu, 1.25)), 0), 0.85);
};
const FIN_B = 0.22; // radians above the midline where the fin leaves the flank
function finGeo(side) {
  const pos = [], uv = [], idx = [], fin = [];
  const x0 = -0.008, x1 = -ML + 0.0015;
  for (let i = 0; i <= FIN_N; i++) {
    const u = i / FIN_N;
    const x = x0 + (x1 - x0) * u;
    const w = halfW(x), h = halfH(x);
    const rootY = h * Math.sin(FIN_B);
    const rootZ = side * w * Math.cos(FIN_B) * 0.97;
    const reach = finReach(u);
    for (let j = 0; j <= FIN_K; j++) {
      const k = j / FIN_K;
      const zr = side * reach * k;
      // a gentle droop toward the free edge, a touch more at the widest
      pos.push(x, rootY - reach * k * (0.1 + 0.08 * k), rootZ + zr);
      uv.push(...uvIn(UV.fin, u, k));
      fin.push(k, u, zr, 0);
    }
  }
  const stride = FIN_K + 1;
  for (let i = 0; i < FIN_N; i++) {
    for (let j = 0; j < FIN_K; j++) {
      const a = i * stride + j, b = a + 1, c = a + stride, d = c + 1;
      if (side > 0) idx.push(a, c, b, b, c, d);
      else idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return withRigAttrs(g, null, new Float32Array(fin));
}

// the arms: eight around the crown (dorsal pair shortest, ventral pair
// longest) plus the two tentacles tucked between the ventral pairs, every
// one a tapered tube on a spine that bows out and closes on the axis. aArm
// carries the spine's own offset so the shader can bunch or splay them
// without thinning the tubes.
const ARM_N = 9, ARM_RING = 7, ARM_RW = ARM_RING + 1;
const ARMS = [
  { az: 0.38, L: 0.104, ph: 0.0 }, { az: -0.38, L: 0.104, ph: 2.1 },
  { az: 1.08, L: 0.118, ph: 4.4 }, { az: -1.08, L: 0.118, ph: 1.3 },
  { az: 1.95, L: 0.134, ph: 3.5 }, { az: -1.95, L: 0.134, ph: 5.2 },
  { az: 2.65, L: 0.13, ph: 0.9 }, { az: -2.65, L: 0.13, ph: 2.9 },
  { az: 2.32, L: 0.15, ph: 1.7, tentacle: true }, { az: -2.32, L: 0.15, ph: 4.0, tentacle: true },
];
function armsGeo() {
  const parts = [];
  const P = [], T = [], U = [], S = [];
  for (let i = 0; i <= ARM_N; i++) {
    P.push(new THREE.Vector3()); T.push(new THREE.Vector3());
    U.push(new THREE.Vector3()); S.push(new THREE.Vector3());
  }
  for (const a of ARMS) {
    const r0 = a.tentacle ? 0.011 : 0.019;
    const ca = Math.cos(a.az), sa = Math.sin(a.az);
    const pos = [], uv = [], idx = [], arm = [];
    for (let i = 0; i <= ARM_N; i++) {
      const s = i / ARM_N;
      const x = HEAD_X - 0.006 + a.L * s * (1 - 0.08 * s);
      const rho = r0 + 0.011 * Math.sin(Math.PI * s) * (1 - 0.3 * s) - (r0 - 0.0035) * Math.pow(s, 1.7);
      P[i].set(x, rho * ca, rho * sa);
    }
    for (let i = 0; i <= ARM_N; i++) {
      T[i].subVectors(P[Math.min(i + 1, ARM_N)], P[Math.max(i - 1, 0)]).normalize();
    }
    // frame: U points out from the axis (the aboral back), S across
    U[0].set(0, ca, sa).addScaledVector(T[0], -T[0].dot(new THREE.Vector3(0, ca, sa))).normalize();
    S[0].crossVectors(T[0], U[0]);
    for (let i = 1; i <= ARM_N; i++) {
      U[i].copy(U[i - 1]).addScaledVector(T[i], -U[i - 1].dot(T[i]));
      if (U[i].lengthSq() < 1e-8) U[i].crossVectors(S[i - 1], T[i]);
      U[i].normalize();
      S[i].crossVectors(T[i], U[i]);
    }
    for (let i = 0; i <= ARM_N; i++) {
      const s = i / ARM_N;
      let r = a.tentacle
        ? 0.0038 * (1 - 0.5 * s) + (s > 0.78 ? 0.0024 * Math.sin(Math.PI * (s - 0.78) / 0.22) : 0)
        : 0.0068 * (1 - 0.82 * Math.pow(s, 1.15)) + 0.0009;
      for (let k = 0; k <= ARM_RING; k++) {
        const beta = (k / ARM_RING) * Math.PI * 2 + Math.PI; // k = 0 faces the axis: the oral side
        let cu = Math.cos(beta), cs = Math.sin(beta);
        if (cu < 0) { cs *= 1 + 0.15 * -cu; cu *= 0.72; } // the flat sucker face
        pos.push(
          P[i].x + (U[i].x * cu + S[i].x * cs) * r,
          P[i].y + (U[i].y * cu + S[i].y * cs) * r,
          P[i].z + (U[i].z * cu + S[i].z * cs) * r);
        uv.push(...uvIn(UV.arm, s * 0.985, 1 - Math.abs((k / ARM_RING) * 2 - 1)));
        arm.push(P[i].y, P[i].z, s, a.ph);
      }
    }
    for (let i = 0; i < ARM_N; i++) {
      for (let k = 0; k < ARM_RING; k++) {
        const q = i * ARM_RW + k;
        idx.push(q, q + ARM_RW, q + 1, q + 1, q + ARM_RW, q + ARM_RW + 1);
      }
    }
    // the tip
    const tip = pos.length / 3;
    pos.push(P[ARM_N].x + T[ARM_N].x * 0.002, P[ARM_N].y + T[ARM_N].y * 0.002, P[ARM_N].z + T[ARM_N].z * 0.002);
    uv.push(...uvIn(UV.arm, 0.995, 0.5));
    arm.push(P[ARM_N].y, P[ARM_N].z, 1, a.ph);
    const lr = ARM_N * ARM_RW;
    for (let k = 0; k < ARM_RING; k++) idx.push(tip, lr + k, lr + k + 1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    parts.push(withRigAttrs(g, new Float32Array(arm)));
  }
  return mergeGeometries(parts);
}

// ------------------------------------------------------------------ the rig
// `assets` from squidAssets() (a shoal shares one paint); `shared` is the
// pair of uniforms a shoal pulses together: { uPulse, uCloud }. Without one
// the rig makes its own pair and the caller drives them.
export function buildSquidMesh(assets = squidAssets(), shared = null) {
  const u = {
    uBunch: { value: 0.15 },
    uSway: { value: 1 },
    uBreath: { value: 0 },
    uFinT: { value: 0 },
    uFinAmp: { value: 0.006 },
    uFold: { value: 0 },
    uFlicker: { value: 0.4 },
    uAlarm: { value: 0 },
    uPale: { value: 0 },
    uCloud: shared ? shared.uCloud : { value: 0 },
    uPulse: shared ? shared.uPulse : { value: 0 },
  };
  const skin = skinMaterial(assets.map, u, false);
  const finMat = skinMaterial(assets.map, u, true);

  const group = new THREE.Group();
  group.name = 'squid';

  const bodyGeo = mergeGeometries([mantleGeo(), headGeo(), armsGeo()]);
  bodyGeo.computeBoundingSphere();
  bodyGeo.boundingSphere.radius += 0.03; // the arms splay, the mantle breathes
  const body = new THREE.Mesh(bodyGeo, skin);
  group.add(body);

  const finG = mergeGeometries([finGeo(1), finGeo(-1)]);
  finG.computeBoundingSphere();
  finG.boundingSphere.radius += 0.03;
  const fins = new THREE.Mesh(finG, finMat);
  fins.renderOrder = 1; // after the body it is seen against
  group.add(fins);

  // the eyes: big, bulging, set a shade above the midline and looking
  // forward as much as out
  const eyeMat = uwPatch(new THREE.MeshPhysicalMaterial({
    map: assets.eye, emissiveMap: assets.eye, emissive: 0xffffff, emissiveIntensity: 0.22,
    roughness: 0.12, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.06,
  }), 'squid-eye');
  const eyes = [];
  for (const m of [1, -1]) {
    const eg = new THREE.SphereGeometry(0.0165, 20, 14);
    eg.rotateX(m * Math.PI / 2);       // the pole out of the head
    eg.rotateY(-m * 0.42);             // and swung forward
    const eye = new THREE.Mesh(eg, eyeMat);
    eye.position.set(0.03, 0.0055, m * 0.0315);
    group.add(eye);
    eyes.push(eye);
  }

  // ---- the drive ----
  // every named pose is targets only; update() eases the live values, so a
  // transition is a stream and never a switch
  const pose = { fin: 0.5, finSpeed: 1, finDir: 1, fold: 0, bunch: 0.15, sway: 1, alarm: 0, flicker: 0.4, pale: 0, jet: 0 };
  const target = { ...pose };
  const rig = {
    group, body, fins, eyes, skin, finMat, uniforms: u, pose, target,
    breathPh: Math.random() * 6.28,
    mode: 'hover',
  };
  const POSES = {
    // station-keeping under the surface: fins rippling, arms loosely bunched
    hover: { fin: 0.5, finSpeed: 1, fold: 0, bunch: 0.15, sway: 1, alarm: 0, flicker: 0.4, jet: 0 },
    // a slow swim between stations, mantle-first, fins driving
    cruise: { fin: 0.85, finSpeed: 1.6, fold: 0, bunch: 0.35, sway: 0.6, alarm: 0.15, flicker: 0.5, jet: 0 },
    // the escape: fins clamped, arms streamed to a point, zebra bars up
    jet: { fin: 0.15, finSpeed: 2.5, fold: 1, bunch: 1, sway: 0.2, alarm: 1, flicker: 0.9, jet: 1 },
    // curious: arms splayed a little, colour running
    flicker: { fin: 0.55, finSpeed: 1.1, fold: 0, bunch: -0.25, sway: 1, alarm: 0.25, flicker: 1, jet: 0 },
  };
  rig.posture = (name, extra = null) => {
    rig.mode = name;
    Object.assign(target, POSES[name] || POSES.hover);
    if (extra) Object.assign(target, extra);
  };
  // fine control on top of a posture (the brain sets pale from the hour,
  // finDir from which way it is swimming)
  rig.set = (extra) => Object.assign(target, extra);

  rig.update = (t, dt) => {
    const e = Math.min(dt * 3.2, 1);
    for (const k of ['fin', 'finSpeed', 'bunch', 'sway', 'alarm', 'flicker', 'pale']) {
      pose[k] += (target[k] - pose[k]) * e;
    }
    pose.fold += (target.fold - pose.fold) * Math.min(dt * 6, 1);
    pose.jet += (target.jet - pose.jet) * Math.min(dt * 5, 1);
    pose.finDir += (target.finDir - pose.finDir) * Math.min(dt * 2.5, 1);
    rig.breathPh += dt * (1.3 + pose.jet * 4.5);
    u.uFinT.value += dt * (4.2 + 4.5 * pose.finSpeed) * pose.finDir;
    u.uFinAmp.value = 0.004 + 0.011 * pose.fin;
    u.uFold.value = pose.fold;
    u.uBunch.value = pose.bunch;
    u.uSway.value = pose.sway;
    // resting respiration is a whisper; a jet clenches the mantle hard on
    // each pump and lets it refill between
    const pump = Math.max(Math.sin(rig.breathPh), 0);
    u.uBreath.value = 0.018 * Math.sin(rig.breathPh) * (1 - pose.jet) - 0.075 * pose.jet * pump;
    u.uFlicker.value = pose.flicker;
    u.uAlarm.value = pose.alarm;
    u.uPale.value = pose.pale;
  };

  rig.update(0, 0.1);
  // measured reach over and under the origin, for the swim clamps
  const box = new THREE.Box3().setFromObject(group);
  rig.extent = { up: box.max.y, down: -box.min.y, fore: box.max.x, aft: -box.min.x };
  return rig;
}
