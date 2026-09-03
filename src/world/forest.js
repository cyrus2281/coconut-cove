// The tropical forest: kapok giants and pagoda-tiered almonds for a canopy,
// banana clumps, tree ferns and big-leaf shrubs beneath. Every plant is a
// seeded procedural variant instanced in ~84m chunks (per species part per
// chunk — canopy species split each chunk across two variants of an
// eight-strong pool, understory keeps one mesh — frustum-culled with padded
// bounds; the forest is far too big for the reef's cull-nothing trick).
// Canopy foliage is clumps of tent-folded cards lit by ellipsoid crown
// normals, never lone flat quads: a flat card collapses to a paper edge
// side-on and lights like a chip, which is exactly how the old forest read.
// Wind rides the shared aFlex/aPhase convention; understory melts into the
// ground with distance so phones never draw ten thousand distant ferns.
// Like the palms, trees have no collision — the island stays a place you
// wander, not a maze.

import * as THREE from 'three';
import { mulberry32, Simplex2 } from '../core/rng.js';
import { uniforms } from '../core/env.js';
import { subSeed } from '../core/seed.js';
import {
  islandHeight, biomeAt, lagoonFreeboard, trailQuery, shoreRange, summitPos,
} from './island.js';
import { MeshData } from './palms.js';
import { figBase } from './fig.js';
import {
  kapokBarkTexture, kapokCanopyTexture, almondBarkTexture, almondCanopyTexture,
  bananaLeafTexture, bananaStemTexture, bigLeafTexture,
  fernFrondTexture, fernTrunkTexture,
} from '../core/textures.js';

const CHUNK = 84;
const UP = new THREE.Vector3(0, 1, 0);

// understory melt band (meters from the camera); retuned per quality tier
const FADE = { value: new THREE.Vector2(120, 155) };

// wind sway + (optionally) the distance melt, sharing palms.js's attribute
// convention: per-vertex aFlex, per-INSTANCE aPhase (the divisor lives on
// the buffer, so the GLSL is identical either way). Never declare
// instanceMatrix — three does.
//
// `leaf` marks a canopy-card material and buys it two extra graces:
//  - per-instance tint jitter hashed from aPhase, so two trees wearing the
//    same baked variant never wear the same green;
//  - the double-sided backface normal flip is undone, because canopy cards
//    carry hand-shaped crown-volume normals (see crownNormals) that already
//    choose their side — flipping them lights the two faces of one card as
//    if they hung on opposite sides of the tree.
function windMelt(mat, key, melt, leaf) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uWindDir = uniforms.uWindDir;
    shader.uniforms.uWindAmp = uniforms.uWindAmp;
    if (melt) shader.uniforms.uFade = FADE;
    shader.vertexShader = `
      uniform float uTime;
      uniform vec2 uWindDir;
      uniform float uWindAmp;
      ${melt ? 'uniform vec2 uFade;' : ''}
      attribute float aFlex;
      attribute float aPhase;
    ` + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        float sway = sin(uTime * 1.05 + aPhase) + 0.55 * sin(uTime * 1.93 + aPhase * 1.37);
        vec3 woff = vec3(uWindDir.x, 0.0, uWindDir.y) * sway * 0.5 * aFlex * uWindAmp;
        woff.y -= abs(sway) * 0.1 * aFlex * uWindAmp;
        float flut = sin(uTime * 6.3 + aPhase * 7.3) * 0.02 * aFlex * aFlex * uWindAmp;
        transformed += woff * 0.3 + objectNormal * flut;
        ${melt ? `
        #ifdef USE_INSTANCING
          vec3 iw = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          transformed *= 1.0 - smoothstep(uFade.x, uFade.y, distance(iw, cameraPosition));
        #endif` : ''}
      }`);
    if (leaf) {
      shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>', `#include <color_vertex>
      {
        float h1 = fract(sin(aPhase * 91.7) * 43758.5453);
        float h2 = fract(sin(aPhase * 57.3 + 1.7) * 24634.6345);
        vColor.rgb *= vec3(0.93 + 0.14 * h1, 0.95 + 0.10 * h2, 0.92 + 0.16 * h1 * h2);
      }`);
      shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>',
        `#include <normal_fragment_begin>
        normal = normalize( vNormal );
        nonPerturbedNormal = normal;`);
    }
  };
  mat.customProgramCacheKey = () => 'forest-' + key;
  return mat;
}

// a tapering tube along axis points; returns the ring rows it wrote
function loftTube(data, pts, radii, around, flexes, uWrap = 2, vWrap = 3, tint = [1, 1, 1]) {
  const rows = [];
  const tangent = new THREE.Vector3(), s1 = new THREE.Vector3(), s2 = new THREE.Vector3();
  const q = new THREE.Vector3();
  for (let i = 0; i < pts.length; i++) {
    const t = i / (pts.length - 1);
    tangent.copy(pts[Math.min(i + 1, pts.length - 1)]).sub(pts[Math.max(i - 1, 0)]).normalize();
    s1.crossVectors(tangent, UP);
    if (s1.lengthSq() < 0.01) s1.set(1, 0, 0);
    s1.normalize();
    s2.crossVectors(tangent, s1).normalize();
    const row = [];
    for (let k = 0; k <= around; k++) {
      const a = (k / around) * Math.PI * 2;
      q.copy(pts[i]).addScaledVector(s1, Math.cos(a) * radii[i]).addScaledVector(s2, Math.sin(a) * radii[i]);
      row.push(data.vert(q, (k / around) * uWrap, t * vWrap, tint, flexes[i], 0));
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

// a random 2×2-atlas cell as an addCard uv window
function atlasCell(rand) {
  const qx = rand() < 0.5 ? 0 : 0.5, qy = rand() < 0.5 ? 0 : 0.5;
  return [qx, qy, qx + 0.5, qy + 0.5];
}

// one folded-and-bowed leaf card: three columns across, the crease running
// along vb through the center and the outer columns dropped back along the
// card normal; three rows along, the middle one lifted so the spine arches
// outward and the tip row folding harder so the card cups. Edge-on a flat
// quad collapses to a line — the papery look this replaced — the fold keeps
// a third of its width from the worst angle, and the arch stops the two
// facets from reading as flat panes. 8 triangles to a quad's 2; on coarse
// pointers the arch row is skipped and the card stays a 4-triangle tent.
let CURVED = true; // set per build in buildForest — phones keep tent cards
function addCard(data, c, va, vb, nrm, fold, tint, flex, uvw = [0, 0, 1, 1]) {
  const [u0, v0, u1, v1] = uvw;
  const um = (u0 + u1) * 0.5, vm = (v0 + v1) * 0.5;
  const drop = fold * va.length();
  const arch = fold * 0.5 * vb.length();
  const rbs = CURVED ? [-1, 0, 1] : [-1, 1];
  const lift = CURVED ? [0, arch, 0] : [0, 0];
  const foldK = CURVED ? [0.85, 1, 1.3] : [1, 1];
  const p = new THREE.Vector3();
  const rows = [];
  for (let ri = 0; ri < rbs.length; ri++) {
    const rb = rbs[ri];
    const row = [];
    for (const ca of [-1, 0, 1]) {
      p.copy(c).addScaledVector(va, ca).addScaledVector(vb, rb);
      p.addScaledVector(nrm, lift[ri] - (ca !== 0 ? drop * foldK[ri] : 0));
      row.push(data.vert(p, ca < 0 ? u0 : ca > 0 ? u1 : um, rb < 0 ? v0 : rb > 0 ? v1 : vm, tint, flex, 0));
    }
    rows.push(row);
  }
  for (let ri = 0; ri < rows.length - 1; ri++) {
    data.quad(rows[ri][0], rows[ri][1], rows[ri + 1][0], rows[ri + 1][1]);
    data.quad(rows[ri][1], rows[ri][2], rows[ri + 1][1], rows[ri + 1][2]);
  }
}

// re-aim a leaf mesh's normals out of an ellipsoid around the crown (the
// classic foliage trick: light the volume, not the sheets). Each range is
// {start, end, x, y, z, ax, ay, az, up, maxUp}: vertex span, ellipsoid
// center, semi-axes, skyward bias, and a ceiling on how vertical a normal
// may go — a normal at (0,1,0) collects the sun, the fill and the sky
// hemisphere all at once and tone-maps to white paper. Runs AFTER build() —
// computeVertexNormals gave every card its papery face normal and this
// paints over it. The leaf material stops flipping backface normals to
// match (see windMelt).
function crownNormals(geo, ranges) {
  const pos = geo.getAttribute('position');
  const nrm = geo.getAttribute('normal');
  const v = new THREE.Vector3();
  for (const r of ranges) {
    const maxUp = r.maxUp ?? 0.95;
    for (let i = r.start; i < r.end; i++) {
      v.set(
        (pos.getX(i) - r.x) / (r.ax * r.ax),
        (pos.getY(i) - r.y) / (r.ay * r.ay),
        (pos.getZ(i) - r.z) / (r.az * r.az)
      );
      if (v.lengthSq() < 1e-8) v.set(0, 1, 0);
      v.normalize();
      v.y += r.up;
      v.normalize();
      if (v.y > maxUp) {
        v.y = 0;
        if (v.lengthSq() < 1e-8) v.set(pos.getX(i) - r.x, 0, pos.getZ(i) - r.z);
        if (v.lengthSq() < 1e-8) v.set(1, 0, 0);
        v.normalize().multiplyScalar(Math.sqrt(1 - maxUp * maxUp));
        v.y = maxUp;
      }
      nrm.setXYZ(i, v.x, v.y, v.z);
    }
  }
}

// bake a mirrored twin of a built variant geometry: flip X on positions and
// normals, reverse each triangle's winding. Doubles the variant pool for the
// price of two copied buffers — a mirrored tree keeps its chirality tell
// (lean, limb spiral) even after any yaw, where a rotation never can. uv,
// color, aFlex and aPhase are shared with the source by reference; only the
// flipped buffers are new. (Never mirror via a negative instance scale:
// three can't flip frontFace per instance, so the winding turns inside out.)
function mirrorGeo(src) {
  const g = new THREE.BufferGeometry();
  for (const name of ['position', 'normal']) {
    const a = src.getAttribute(name);
    const out = new Float32Array(a.array.length);
    out.set(a.array);
    for (let i = 0; i < out.length; i += 3) out[i] = -out[i];
    g.setAttribute(name, new THREE.BufferAttribute(out, 3));
  }
  for (const name of ['uv', 'color', 'aFlex', 'aPhase']) {
    g.setAttribute(name, src.getAttribute(name));
  }
  const si = src.getIndex();
  const idx = new si.array.constructor(si.array.length);
  for (let i = 0; i < idx.length; i += 3) {
    idx[i] = si.array[i]; idx[i + 1] = si.array[i + 2]; idx[i + 2] = si.array[i + 1];
  }
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

// a leaf clump: two tent-folded cards crossed at a shared anchor, sometimes
// three, the later ones smaller, tilted off the first and slid off-center so
// no clean X seam shows. From any direction at least one card holds near-full
// width — a lone card, folded or not, still has an angle it hides at. The
// card normals here only aim the fold; lighting normals are repainted by
// crownNormals afterwards.
const _ct1 = new THREE.Vector3(), _ct2 = new THREE.Vector3();
const _ce1 = new THREE.Vector3(), _ce2 = new THREE.Vector3();
const _cn2 = new THREE.Vector3(), _ccc = new THREE.Vector3();
const _cva = new THREE.Vector3(), _cvb = new THREE.Vector3();
function addClump(data, rand, c, n, s, fold, tint, flex, cellFn) {
  _ct1.crossVectors(n, UP);
  if (_ct1.lengthSq() < 0.01) _ct1.set(1, 0, 0);
  _ct1.normalize();
  _ct2.crossVectors(n, _ct1).normalize();
  const spin = rand() * Math.PI;
  _ce1.copy(_ct1).multiplyScalar(Math.cos(spin)).addScaledVector(_ct2, Math.sin(spin));
  _ce2.crossVectors(n, _ce1);
  const jt = () => 0.92 + rand() * 0.16;
  _cva.copy(_ce1).multiplyScalar(s);
  _cvb.copy(_ce2).multiplyScalar(s * (0.8 + rand() * 0.35));
  addCard(data, c, _cva, _cvb, n, fold,
    [tint[0] * jt(), tint[1] * jt(), tint[2] * jt()], flex, cellFn());
  const extras = 1 + (rand() < 0.35 ? 1 : 0);
  for (let x = 0; x < extras; x++) {
    const along = x === 0 ? _ce2 : _ce1; // slide off along the crease, then across
    const tiltIn = x === 0 ? _ce1 : _ce2;
    const sgn = rand() < 0.5 ? -1 : 1;
    _cn2.copy(tiltIn).multiplyScalar(sgn)
      .addScaledVector(n, (rand() - 0.5) * 0.8)
      .addScaledVector(along, (rand() - 0.5) * 0.5)
      .normalize();
    _ccc.copy(c).addScaledVector(along, s * (0.25 + rand() * 0.2) * sgn)
      .addScaledVector(n, s * 0.1 * (rand() - 0.5));
    const s2 = s * (x === 0 ? 0.7 : 0.55);
    _ct1.crossVectors(_cn2, UP);
    if (_ct1.lengthSq() < 0.01) _ct1.set(1, 0, 0);
    _ct1.normalize();
    _ct2.crossVectors(_cn2, _ct1).normalize();
    const sp2 = rand() * Math.PI;
    _cva.copy(_ct1).multiplyScalar(Math.cos(sp2)).addScaledVector(_ct2, Math.sin(sp2)).multiplyScalar(s2);
    _cvb.crossVectors(_cn2, _cva).normalize().multiplyScalar(s2 * (0.8 + rand() * 0.3));
    addCard(data, _ccc, _cva, _cvb, _cn2, fold * 1.15,
      [tint[0] * jt(), tint[1] * jt(), tint[2] * jt()], flex, cellFn());
  }
}

// ------------------------------------------------------------- species
// Each variant builds in LOCAL space, base at the origin; instances carry
// position/yaw/scale. Canopy species return {bark, leaf}; understory one geo.

function kapokVariant(rand) {
  const bark = new MeshData(), leaf = new MeshData();
  const H = 11 + rand() * 6;
  const K = H / 12; // proportion scale

  // trunk: a leaning, gently S-bent bole with one kink where the tree once
  // lost its leader, buttress-flanged at the foot. Fin count and depth vary
  // per variant — five identical fins was half of the "every kapok is the
  // same tree" tell.
  const leanA = rand() * Math.PI * 2;
  const lean = (rand() - 0.5) * 0.14;
  const bendA = rand() * Math.PI * 2;
  const bendAmp = H * (0.006 + rand() * 0.02);
  const bendPh = rand() * Math.PI * 2;
  const kinkT = 0.35 + rand() * 0.35;
  const kinkA = rand() * Math.PI * 2;
  const kinkAmp = H * (0.006 + rand() * 0.022);
  const fins = 4 + Math.floor(rand() * 3);
  const finDepth = 1.15 + rand() * 0.75;
  const ph = rand() * Math.PI * 2;
  const ph2 = rand() * Math.PI * 2;
  const boleT = 0.56 + rand() * 0.1; // how far up the bole runs
  const r0 = (0.34 + rand() * 0.08) * K;
  const AR = 12;
  const pts = [], radii = [];
  const N = 8;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const y = H * boleT * t;
    const sb = Math.sin(t * 5.2 + bendPh) * bendAmp * t; // S-bend, pinned at the roots
    const kk = Math.max(0, (t - kinkT) / (1 - kinkT)) * kinkAmp;
    pts.push(new THREE.Vector3(
      Math.cos(leanA) * lean * y + Math.cos(bendA) * sb + Math.cos(kinkA) * kk,
      y,
      Math.sin(leanA) * lean * y + Math.sin(bendA) * sb + Math.sin(kinkA) * kk
    ));
    radii.push(r0 * Math.pow(1 - t * 0.5, 0.9));
  }
  // hand-lofted so the base rings can wear the buttresses: sharp root fins,
  // a softer secondary swell, and a slow muscle wave up the bole
  {
    const rows = [];
    const q = new THREE.Vector3();
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const row = [];
      for (let k = 0; k <= AR; k++) {
        const a = (k / AR) * Math.PI * 2;
        const flange = 1
          + finDepth * Math.pow(Math.max(Math.cos(fins * a + ph), 0), 3.0) * Math.pow(Math.max(1 - t * 3.4, 0), 1.5)
          + 0.14 * Math.cos(9 * a + ph2) * Math.max(1 - t * 1.8, 0)
          + 0.05 * Math.sin(3 * a + t * 9 + ph);
        q.set(
          pts[i].x + Math.cos(a) * radii[i] * flange,
          pts[i].y,
          pts[i].z + Math.sin(a) * radii[i] * flange
        );
        row.push(bark.vert(q, (k / AR) * 3, t * 6, [1, 1, 1], 0.02 * t, 0));
      }
      rows.push(row);
    }
    for (let i = 0; i < rows.length - 1; i++) {
      for (let k = 0; k < AR; k++) {
        bark.quad(rows[i][k], rows[i][k + 1], rows[i + 1][k], rows[i + 1][k + 1]);
      }
    }
  }
  const boleAt = (t) => {
    const s = THREE.MathUtils.clamp(t, 0, 1) * N;
    const i = Math.min(Math.floor(s), N - 1);
    return pts[i].clone().lerp(pts[i + 1], s - i);
  };

  // limbs: a golden-angle spiral out of the bole top, each sagging through
  // its middle and finishing above the horizontal — the droop-then-ascend
  // gesture gravity and light give real limbs — with a sideways kink so no
  // two read as the same arc. Most fork once, some twice.
  const top = pts[N];
  const crownC = top.clone().add(new THREE.Vector3(0, H * 0.15, 0));
  const anchors = [crownC.clone()];
  const nLimbs = 3 + Math.floor(rand() * 3) + (rand() < 0.25 ? 1 : 0);
  const a0 = rand() * Math.PI * 2;
  for (let l = 0; l < nLimbs; l++) {
    const a = a0 + l * 2.39996 + (rand() - 0.5) * 0.8;
    const reach = H * (0.2 + rand() * 0.16);
    const sag = reach * (0.02 + rand() * 0.1);
    const tipUp = H * (0.08 + rand() * 0.15);
    const kk = (rand() - 0.5) * reach * 0.5;
    const ca = Math.cos(a), sa = Math.sin(a);
    const tip = new THREE.Vector3(top.x + ca * reach, top.y + tipUp, top.z + sa * reach);
    const p1 = top.clone().lerp(tip, 0.38);
    p1.y -= sag; p1.x += -sa * kk * 0.5; p1.z += ca * kk * 0.5;
    const p2 = top.clone().lerp(tip, 0.72);
    p2.y -= sag * 0.35; p2.x += -sa * kk; p2.z += ca * kk;
    const rl = (0.13 + rand() * 0.05) * K;
    loftTube(bark, [top.clone(), p1, p2, tip],
      [rl, rl * 0.62, rl * 0.38, rl * 0.2], 6, [0.03, 0.05, 0.08, 0.1], 2, 2);
    anchors.push(p2.clone(), tip);
    const forks = (rand() < 0.72 ? 1 : 0) + (rand() < 0.28 ? 1 : 0);
    for (let f = 0; f < forks; f++) {
      const fa = a + (rand() - 0.5) * 1.8;
      const from = f === 0 ? p1 : p2;
      const fr = reach * (0.4 + rand() * 0.25);
      const ftip = new THREE.Vector3(
        from.x + Math.cos(fa) * fr,
        from.y + H * (0.05 + rand() * 0.09),
        from.z + Math.sin(fa) * fr
      );
      const fmid = from.clone().lerp(ftip, 0.5);
      fmid.y -= fr * 0.05;
      loftTube(bark, [from.clone(), fmid, ftip], [rl * 0.5, rl * 0.3, rl * 0.12], 4, [0.05, 0.08, 0.12], 2, 1);
      anchors.push(ftip);
    }
  }
  // an old bare snag low on the bole, on some trees
  if (rand() < 0.2) {
    const sa2 = rand() * Math.PI * 2;
    const sr = H * (0.06 + rand() * 0.05);
    const b = boleAt(0.5 + rand() * 0.35);
    const stip = new THREE.Vector3(
      b.x + Math.cos(sa2) * sr, b.y + sr * (0.2 - rand() * 0.6), b.z + Math.sin(sa2) * sr);
    loftTube(bark, [b, stip], [0.06 * K, 0.012 * K], 4, [0.03, 0.06], 2, 1);
  }

  // the crown: folded-card clumps shingled over a dome — most on the shell,
  // the rest thickening the limbs so the mass hangs off real wood. The very
  // top of the dome is left out and a clamp re-tilts any near-flat clump, so
  // no lid of coplanar cards forms. Interior clumps run darker (radial AO)
  // and the underside darker again — the sky can't reach it.
  const clumps = 20 + Math.floor(rand() * 7);
  const nrm = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let i = 0; i < clumps; i++) {
    if (rand() < 0.58) {
      // on the dome shell around the crown centre
      const a = rand() * Math.PI * 2;
      const pol = Math.acos(0.82 - rand() * 1.32);
      const rr = H * (0.24 + rand() * 0.08);
      c.set(
        crownC.x + Math.sin(pol) * Math.cos(a) * rr,
        crownC.y + Math.cos(pol) * rr * 0.7,
        crownC.z + Math.sin(pol) * Math.sin(a) * rr
      );
    } else {
      // packed close around a limb anchor, reeled in under the dome so no
      // clump juts out of the silhouette
      const an = anchors[Math.floor(rand() * anchors.length)];
      const a = rand() * Math.PI * 2;
      const rr = H * 0.1 * Math.pow(rand(), 0.5);
      c.set(an.x + Math.cos(a) * rr, an.y + (rand() - 0.35) * H * 0.08, an.z + Math.sin(a) * rr);
      const dx = c.x - crownC.x, dz = c.z - crownC.z;
      const dh = Math.hypot(dx, dz), dMax = H * 0.28;
      if (dh > dMax) {
        c.x = crownC.x + (dx / dh) * dMax;
        c.z = crownC.z + (dz / dh) * dMax;
      }
    }
    const s = (1.7 + rand() * 0.8) * K;
    nrm.copy(c).sub(crownC);
    nrm.y = Math.abs(nrm.y) + H * 0.12;
    nrm.x += (rand() - 0.5) * H * 0.2;
    nrm.y += (rand() - 0.5) * H * 0.12;
    nrm.z += (rand() - 0.5) * H * 0.2;
    nrm.normalize();
    if (nrm.y > 0.92) {
      nrm.y = 0.92;
      const hxz = Math.hypot(nrm.x, nrm.z) || 1;
      const w = Math.sqrt(1 - 0.92 * 0.92) / hxz;
      nrm.x *= w; nrm.z *= w;
    }
    const depth = Math.min(c.distanceTo(crownC) / (H * 0.34), 1);
    const under = THREE.MathUtils.clamp((crownC.y - c.y) / (H * 0.22), 0, 1);
    // capped: the brightest rim clumps are the very cards crownNormals aims
    // at the sun, and an uncapped tint tail tone-maps them to white paper
    const g = Math.min((0.62 + 0.5 * depth) * (1 - 0.16 * under) * (0.9 + rand() * 0.24), 1.05);
    addClump(leaf, rand, c, nrm, s, 0.26 + rand() * 0.18,
      [g, g * (0.94 + rand() * 0.12), g * 0.9],
      0.1 + rand() * 0.1 + (c.y / H) * 0.06, () => atlasCell(rand));
  }
  const leafGeo = leaf.build();
  const Rc = H * 0.3;
  crownNormals(leafGeo, [{
    start: 0, end: leafGeo.getAttribute('position').count,
    x: crownC.x, y: crownC.y, z: crownC.z,
    ax: Rc, ay: Rc * 0.72, az: Rc, up: 0.18,
  }]);
  return { bark: bark.build(), leaf: leafGeo };
}

function almondVariant(rand) {
  const bark = new MeshData(), leaf = new MeshData();
  const H = 7.5 + rand() * 4;
  const K = H / 9;

  // the sea almond zig-zags: the trunk kinks a few degrees at every whorl
  // (real Terminalia grows exactly this way), the tiers pack closer going
  // up, and each tier keeps its own yaw — the pagoda must never read as one
  // lathe-turned pole.
  const tiers = 3 + (rand() < 0.55 ? 1 : 0) + (rand() < 0.2 ? 1 : 0);
  const y0 = H * (0.4 + rand() * 0.05);
  const shrink = 0.8 + rand() * 0.1;
  let gaps = 0;
  for (let i = 0; i < tiers - 1; i++) gaps += Math.pow(shrink, i);
  const tierYs = [y0];
  const g0 = tiers > 1 ? (H * 0.97 - y0) / gaps : 0;
  for (let i = 1; i < tiers; i++) tierYs.push(tierYs[i - 1] + g0 * Math.pow(shrink, i - 1));

  const leanA = rand() * Math.PI * 2;
  let hx = Math.cos(leanA) * (0.02 + rand() * 0.05);
  let hz = Math.sin(leanA) * (0.02 + rand() * 0.05);
  const pts = [new THREE.Vector3(0, 0, 0)], radii = [], flexes = [];
  let px = 0, pz = 0, py = 0;
  for (const ny of [...tierYs, H]) {
    px += hx * (ny - py); pz += hz * (ny - py); py = ny;
    pts.push(new THREE.Vector3(px, ny, pz));
    const ka = rand() * Math.PI * 2, kw = 0.02 + rand() * 0.055;
    hx += Math.cos(ka) * kw; hz += Math.sin(ka) * kw;
  }
  const r0 = 0.2 * K * (0.9 + rand() * 0.25);
  for (const p of pts) {
    const t = p.y / H;
    radii.push(Math.max(r0 * (1 - t * 0.68), 0.035 * K));
    flexes.push(0.02 + t * 0.06);
  }
  loftTube(bark, pts, radii, 9, flexes, 2, 8);
  const trunkAt = (y) => {
    for (let i = 0; i < pts.length - 1; i++) {
      if (y <= pts[i + 1].y || i === pts.length - 2) {
        const f = THREE.MathUtils.clamp((y - pts[i].y) / (pts[i + 1].y - pts[i].y), 0, 1);
        return pts[i].clone().lerp(pts[i + 1], f);
      }
    }
    return pts[pts.length - 1].clone();
  };

  // pagoda tiers of whorled branches, each dipping through its middle and
  // rising at the tip, wearing folded leaf cards along the outer half and a
  // crossed clump at the end where the real rosettes crowd. Per tier the
  // lighting normals come off a flat ellipsoid (crownNormals below): lit
  // plate on top, dark underside — the pagoda look is a lighting look.
  const va = new THREE.Vector3(), vb = new THREE.Vector3(), c = new THREE.Vector3();
  const along = new THREE.Vector3(), perp = new THREE.Vector3(), n = new THREE.Vector3();
  // the turning cell of the atlas shows up rarely, more often up top where
  // the oldest leaves go scarlet first
  const cellFor = (redChance) => {
    if (rand() < redChance) return [0.5, 0, 1, 0.5];
    const cells = [[0, 0.5, 0.5, 1], [0.5, 0.5, 1, 1], [0, 0, 0.5, 0.5]];
    return cells[Math.floor(rand() * 3)];
  };
  const normalRanges = [];
  // the branch polylines, tier by tier, handed out with the geometry: the
  // flying fox camp (flyingfoxes.js) hangs from these exact twigs. Pure
  // OUTPUT of coordinates the stream already drew — no rand() touched.
  const tiersMeta = [];
  for (let ti = 0; ti < tiers; ti++) {
    const t = ti / Math.max(tiers - 1, 1);
    const y = tierYs[ti];
    const tierR = H * 0.34 * (1 - t * 0.45) * (0.85 + rand() * 0.3);
    const o = trunkAt(y);
    const vStart = leaf.pos.n / 3;
    const nB = 4 + Math.floor(rand() * 3);
    const yaw0 = rand() * Math.PI * 2;
    const brMeta = [];
    tiersMeta.push({ y, r: tierR, br: brMeta });
    for (let b = 0; b < nB; b++) {
      if (rand() < 0.07) continue; // the odd missing branch
      const a = yaw0 + (b / nB) * Math.PI * 2 + (rand() - 0.5) * 0.6;
      const reach = tierR * (0.75 + rand() * 0.4);
      const dip = reach * (0.02 + rand() * 0.05);
      const rise = reach * (0.12 + rand() * 0.12);
      const kk = (rand() - 0.5) * reach * 0.34;
      const ca = Math.cos(a), sa = Math.sin(a);
      const tip = new THREE.Vector3(o.x + ca * reach, y + rise, o.z + sa * reach);
      const p1 = o.clone().lerp(tip, 0.45);
      p1.y = y - dip; p1.x += -sa * kk * 0.5; p1.z += ca * kk * 0.5;
      const p2 = o.clone().lerp(tip, 0.78);
      p2.y = y + rise * 0.3; p2.x += -sa * kk; p2.z += ca * kk;
      loftTube(bark, [o.clone(), p1, p2, tip],
        [0.05 * K, 0.034 * K, 0.02 * K, 0.011 * K], 4,
        [0.04 + t * 0.02, 0.07, 0.1, 0.14], 2, 1);
      brMeta.push({
        p: [[o.x, o.y, o.z], [p1.x, p1.y, p1.z], [p2.x, p2.y, p2.z], [tip.x, tip.y, tip.z]],
        r: [0.05 * K, 0.034 * K, 0.02 * K, 0.011 * K],
      });
      along.copy(tip).sub(o).normalize();
      perp.crossVectors(along, UP).normalize();
      const nC = 1 + (rand() < 0.6 ? 1 : 0);
      for (let ci = 0; ci < nC; ci++) {
        const tt = 0.5 + 0.28 * (ci + rand() * 0.7) / nC;
        c.copy(o).lerp(tip, tt);
        c.y += 0.1 * K;
        const s = (0.8 + rand() * 0.45) * K;
        n.set((rand() - 0.5) * 0.5, 1, (rand() - 0.5) * 0.5).normalize();
        va.copy(perp).multiplyScalar(s);
        va.y += s * (rand() - 0.5) * 0.3;
        vb.copy(along).multiplyScalar(s);
        vb.y += s * (0.1 + rand() * 0.2);
        const gg = (0.72 + 0.28 * tt) * (0.86 + 0.16 * t) * (0.92 + rand() * 0.3);
        addCard(leaf, c, va, vb, n, 0.2 + rand() * 0.2, [gg, gg, gg],
          0.1 + t * 0.08 + tt * 0.04, cellFor(0.05 + 0.08 * t));
      }
      c.copy(o).lerp(tip, 0.96);
      c.y += 0.12 * K;
      n.copy(along).multiplyScalar(0.35);
      n.y = 1;
      n.normalize();
      const gs = (0.9 + rand() * 0.22) * (0.86 + 0.14 * t);
      addClump(leaf, rand, c, n, (0.9 + rand() * 0.45) * K, 0.24 + rand() * 0.16,
        [gs, gs, gs], 0.12 + t * 0.08, () => cellFor(0.06 + 0.1 * t));
    }
    // the tier ellipsoid stays plump enough that only its true top faces the
    // sky — flatter, and every card's normal goes straight up, where the sun,
    // the fill and the hemisphere all pile on at once and the tier clips white
    normalRanges.push({
      start: vStart, end: leaf.pos.n / 3,
      x: o.x, y: y + 0.1 * K, z: o.z,
      ax: tierR, ay: Math.max(tierR * 0.6, 0.5), az: tierR, up: 0.12, maxUp: 0.82,
    });
  }
  // the crowning rosette on the leader
  {
    const vStart = leaf.pos.n / 3;
    const o = pts[pts.length - 1];
    n.set((rand() - 0.5) * 0.3, 1, (rand() - 0.5) * 0.3).normalize();
    const gt = 0.9 + rand() * 0.18;
    addClump(leaf, rand, c.copy(o).add(new THREE.Vector3(0, 0.12 * K, 0)), n,
      0.7 * K, 0.3, [gt, gt, gt], 0.16, () => cellFor(0.1));
    normalRanges.push({
      start: vStart, end: leaf.pos.n / 3,
      x: o.x, y: o.y, z: o.z,
      ax: K, ay: K * 0.7, az: K, up: 0.15, maxUp: 0.8,
    });
  }
  const leafGeo = leaf.build();
  crownNormals(leafGeo, normalRanges);
  return { bark: bark.build(), leaf: leafGeo, tiers: tiersMeta };
}

// the almond's branch metadata, mirrored the way mirrorGeo mirrors its mesh
function mirrorTiers(tiers) {
  return tiers.map((tier) => ({
    ...tier,
    br: tier.br.map((b) => ({ r: b.r, p: b.p.map(([x, y, z]) => [-x, y, z]) })),
  }));
}

function bananaVariant(rand) {
  const stem = new MeshData(), leafD = new MeshData();
  const H = 1.6 + rand() * 0.9;

  // pseudostem: rolled sheaths with a slight lean, fattest at the foot
  const leanA = rand() * Math.PI * 2;
  const lean = 0.04 + rand() * 0.10;
  const lx = Math.cos(leanA) * lean, lz = Math.sin(leanA) * lean;
  const r0 = 0.09 + H * 0.045;
  loftTube(stem,
    [new THREE.Vector3(0, -0.06, 0), new THREE.Vector3(lx * H * 0.5, H * 0.5, lz * H * 0.5),
      new THREE.Vector3(lx * H * 0.85, H * 0.85, lz * H * 0.85), new THREE.Vector3(lx * H, H, lz * H)],
    [r0, r0 * 0.9, r0 * 0.7, r0 * 0.42], 7, [0, 0.01, 0.04, 0.08], 2, Math.max(2, Math.round(H * 1.5)));
  const topX = lx * H, topZ = lz * H;

  // the blades: three verts across so each folds into the banana's V,
  // twisting and drooping over; the last one or two hang dead against
  // the stem
  const leaves = 8 + Math.floor(rand() * 3);
  const nDead = rand() < 0.7 ? 1 : 2;
  const p = new THREE.Vector3(), fwd = new THREE.Vector3(), side = new THREE.Vector3();
  for (let l = 0; l < leaves; l++) {
    const dead = l >= leaves - nDead;
    const a = (l / leaves) * Math.PI * 2 + rand() * 0.7;
    let len = H * (1.05 + rand() * 0.55);
    const w0 = len * (0.155 + rand() * 0.03);
    let pitch0 = 0.95 - rand() * 0.55;
    let droop = 0.55 + rand() * 0.5;
    let tint;
    if (dead) {
      // a spent blade folded down the stem
      pitch0 = -0.75 - rand() * 0.35;
      droop = 0.25;
      len *= 0.7;
      // the map is green; pushing red up and green down in the vertex tint
      // is what turns a blade paper-brown
      const d = 0.9 + rand() * 0.25;
      tint = [d * 1.7, d * 0.62, d * 0.3];
    } else {
      const g = 0.82 + rand() * 0.38;
      tint = [g * 0.94, g, g * 0.9];
    }
    const fold = 0.5 + rand() * 0.3;    // how hard the halves dip off the rib
    const roll = (rand() - 0.5) * 0.7;  // the tip's slow twist
    // blades unroll from the throat at staggered heights, not one point
    const launch = H * (dead ? 0.82 : 0.86 + rand() * 0.13);
    fwd.set(Math.cos(a), 0, Math.sin(a));
    side.set(-Math.sin(a), 0, Math.cos(a));
    const rows = [];
    const SEG = 5;
    for (let sI = 0; sI <= SEG; sI++) {
      const t = sI / SEG;
      const along = len * t;
      const rise = Math.sin(pitch0) * along - droop * t * t * len * 0.5;
      p.set(topX + fwd.x * Math.cos(pitch0) * along, launch + rise, topZ + fwd.z * Math.cos(pitch0) * along);
      const w = w0 * (Math.pow(Math.sin(Math.min(t * 1.3, 1) * Math.PI), 0.6) * 0.96 + 0.04);
      const dip = fold * w * (0.55 + 0.45 * t) * (dead ? 1.6 : 1);
      const tw = roll * t;
      const fl = (0.06 + t * t * 0.34) * (dead ? 1.3 : 1);
      const sx = side.x * Math.cos(tw), sz = side.z * Math.cos(tw);
      const sy = Math.sin(tw);
      rows.push([
        leafD.vert(new THREE.Vector3(p.x - sx * w, p.y - dip - sy * w, p.z - sz * w), 0, t, tint, fl, 0),
        leafD.vert(new THREE.Vector3(p.x, p.y + 0.015, p.z), 0.5, t, tint, fl * 0.85, 0),
        leafD.vert(new THREE.Vector3(p.x + sx * w, p.y - dip + sy * w, p.z + sz * w), 1, t, tint, fl, 0),
      ]);
    }
    for (let sI = 0; sI < SEG; sI++) {
      leafD.quad(rows[sI][0], rows[sI][1], rows[sI + 1][0], rows[sI + 1][1]);
      leafD.quad(rows[sI][1], rows[sI][2], rows[sI + 1][1], rows[sI + 1][2]);
    }
  }

  // half the clumps hang a flowering stalk: a maroon teardrop bud nodding
  // off the crown on its own curved stalk
  if (rand() < 0.5) {
    const a = rand() * Math.PI * 2;
    const bx = Math.cos(a), bz = Math.sin(a);
    const stalk = [
      new THREE.Vector3(topX, H - 0.02, topZ),
      new THREE.Vector3(topX + bx * 0.22, H + 0.02, topZ + bz * 0.22),
      new THREE.Vector3(topX + bx * 0.38, H - 0.16, topZ + bz * 0.38),
    ];
    loftTube(stem, stalk, [0.028, 0.024, 0.02], 4, [0.06, 0.1, 0.14], 2, 1, [0.55, 0.62, 0.4]);
    const tip = stalk[2];
    loftTube(stem, [
      tip.clone(), tip.clone().add(new THREE.Vector3(bx * 0.03, -0.09, bz * 0.03)),
      tip.clone().add(new THREE.Vector3(bx * 0.05, -0.2, bz * 0.05)),
      tip.clone().add(new THREE.Vector3(bx * 0.06, -0.27, bz * 0.06)),
    ], [0.022, 0.062, 0.045, 0.004], 5, [0.14, 0.15, 0.16, 0.17], 2, 1, [0.48, 0.2, 0.26]);
  }
  return { stem: stem.build(), leaf: leafD.build() };
}

function fernVariant(rand) {
  const barkD = new MeshData(), leafD = new MeshData();

  // the fibrous trunk every tree fern stands on — slender next to the
  // two-metre fronds it carries
  const T = 0.35 + rand() * 0.6;
  const leanA = rand() * Math.PI * 2;
  const lean = (rand() - 0.5) * 0.16;
  const lx = Math.cos(leanA) * lean, lz = Math.sin(leanA) * lean;
  loftTube(barkD,
    [new THREE.Vector3(0, -0.05, 0), new THREE.Vector3(lx * T * 0.6, T * 0.6, lz * T * 0.6),
      new THREE.Vector3(lx * T, T, lz * T)],
    [0.085, 0.072, 0.062], 8, [0, 0.02, 0.05], 2, Math.max(1, Math.round(T * 2.2)));
  const cx = lx * T, cz = lz * T;

  // green fronds arch from the crown; the texture carries the pinnae, so a
  // frond is just a ten-triangle ribbon
  const fronds = 10 + Math.floor(rand() * 4);
  const p = new THREE.Vector3(), side = new THREE.Vector3();
  const ribbon = (a, len, pitch, droop, tint, flexK, colU) => {
    side.set(-Math.sin(a), 0, Math.cos(a));
    const w = len * 0.145;
    const rows = [];
    const SEG = 5;
    for (let sI = 0; sI <= SEG; sI++) {
      const t = sI / SEG;
      const along = len * t;
      const rise = Math.sin(pitch) * along - droop * t * t * len * 0.55;
      p.set(cx + Math.cos(a) * Math.cos(pitch) * along, T + rise, cz + Math.sin(a) * Math.cos(pitch) * along);
      const fl = (0.05 + t * t * 0.3) * flexK;
      rows.push([
        leafD.vert(new THREE.Vector3(p.x - side.x * w, p.y, p.z - side.z * w), colU, t, tint, fl, 0),
        leafD.vert(new THREE.Vector3(p.x + side.x * w, p.y, p.z + side.z * w), colU + 0.5, t, tint, fl, 0),
      ]);
    }
    for (let sI = 0; sI < SEG; sI++) {
      leafD.quad(rows[sI][0], rows[sI][1], rows[sI + 1][0], rows[sI + 1][1]);
    }
  };
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * Math.PI * 2 + rand() * 0.5;
    const len = 1.15 + rand() * 0.65;
    const pitch = 1.15 - rand() * 0.55;
    const droop = 0.8 + rand() * 0.5;
    const g = 0.95 + rand() * 0.35;
    ribbon(a, len, pitch, droop, [g * 0.95, g, g * 0.88], 1, rand() < 0.5 ? 0 : 0.5);
  }
  // and the dead skirt hanging below the living crown
  const skirt = 2 + Math.floor(rand() * 2);
  for (let f = 0; f < skirt; f++) {
    const a = rand() * Math.PI * 2;
    const d = 0.85 + rand() * 0.2;
    ribbon(a, 0.7 + rand() * 0.35, -1.05 - rand() * 0.3, 0.15,
      [d * 1.6, d * 0.66, d * 0.32], 0.5, rand() < 0.5 ? 0 : 0.5);
  }
  return { bark: barkD.build(), leaf: leafD.build() };
}

function shrubVariant(rand) {
  const data = new MeshData();
  const leaves = 5 + Math.floor(rand() * 4);
  const p = new THREE.Vector3(), dir = new THREE.Vector3(), side = new THREE.Vector3();
  for (let i = 0; i < leaves; i++) {
    const a = (i / leaves) * Math.PI * 2 + rand() * 0.9;
    const lift = 0.26 + rand() * 0.3;   // stalk height
    const tilt = 0.75 + rand() * 0.45;  // blades held up like shallow bowls
    const s = 0.28 + rand() * 0.20;     // blade half-width
    const dBase = 0.05 + rand() * 0.1;
    const g = 0.8 + rand() * 0.42;
    const tint = [g * 0.94, g, g * 0.88];
    side.set(-Math.sin(a), 0, Math.cos(a));
    dir.set(Math.cos(a) * Math.cos(tilt), Math.sin(tilt), Math.sin(a) * Math.cos(tilt));

    // the petiole: a two-triangle ribbon sampling the texture's stalk strip
    const bx = Math.cos(a) * dBase, bz = Math.sin(a) * dBase;
    const tipX = bx + dir.x * lift * 0.4, tipY = lift, tipZ = bz + dir.z * lift * 0.4;
    const sw = 0.014;
    const s0 = data.vert(new THREE.Vector3(bx - side.x * sw, 0, bz - side.z * sw), 0.47, 0.0, tint, 0.02, 0);
    const s1 = data.vert(new THREE.Vector3(bx + side.x * sw, 0, bz + side.z * sw), 0.53, 0.0, tint, 0.02, 0);
    const s2 = data.vert(new THREE.Vector3(tipX - side.x * sw, tipY, tipZ - side.z * sw), 0.47, 0.2, tint, 0.07, 0);
    const s3 = data.vert(new THREE.Vector3(tipX + side.x * sw, tipY, tipZ + side.z * sw), 0.53, 0.2, tint, 0.07, 0);
    data.quad(s0, s1, s2, s3);

    // the blade: a bent card arcing up and over, cupped along the midrib so
    // it never reads as a flat plate edge-on
    const len = s * 2.1;
    const rows = [];
    for (let sI = 0; sI <= 2; sI++) {
      const t = sI / 2;
      const sag = t * t * len * 0.26;
      p.set(tipX + dir.x * len * t, tipY + dir.y * len * t * 0.8 - sag, tipZ + dir.z * len * t);
      const cup = s * (0.16 + t * 0.10); // edges fold down off the rib
      const fl = 0.08 + t * 0.08;
      rows.push([
        data.vert(new THREE.Vector3(p.x - side.x * s, p.y - cup, p.z - side.z * s), 0, 0.2 + t * 0.8, tint, fl, 0),
        data.vert(new THREE.Vector3(p.x, p.y, p.z), 0.5, 0.2 + t * 0.8, tint, fl * 0.9, 0),
        data.vert(new THREE.Vector3(p.x + side.x * s, p.y - cup, p.z + side.z * s), 1, 0.2 + t * 0.8, tint, fl, 0),
      ]);
    }
    for (let sI = 0; sI < 2; sI++) {
      data.quad(rows[sI][0], rows[sI][1], rows[sI + 1][0], rows[sI + 1][1]);
      data.quad(rows[sI][1], rows[sI][2], rows[sI + 1][1], rows[sI + 1][2]);
    }
  }
  return { leaf: data.build() };
}

// the forest's nine materials — shared across every chunk of a build
function forestMaterials() {
  const kapokBark = kapokBarkTexture();
  const almondBark = almondBarkTexture();
  const banana = bananaLeafTexture();
  const bigLeaf = bigLeafTexture();
  const fernTrunk = fernTrunkTexture();
  return {
    kapokBark: windMelt(new THREE.MeshStandardMaterial({
      map: kapokBark.map, normalMap: kapokBark.normalMap,
      normalScale: new THREE.Vector2(0.9, 0.9), roughness: 0.85,
    }), 'kapokbark', false),
    // crown normals align whole cards toward the sun, so canopy leaf
    // roughness runs high — at 0.6 every top card catches the same specular
    // bloom at once and the tree crowns with white fire
    kapokLeaf: windMelt(new THREE.MeshStandardMaterial({
      map: kapokCanopyTexture(), alphaTest: 0.38, side: THREE.DoubleSide,
      roughness: 0.82, vertexColors: true,
    }), 'kapokleaf', false, true),
    almondBark: windMelt(new THREE.MeshStandardMaterial({
      map: almondBark.map, normalMap: almondBark.normalMap,
      normalScale: new THREE.Vector2(1, 1), roughness: 0.9,
    }), 'almondbark', false),
    almondLeaf: windMelt(new THREE.MeshStandardMaterial({
      map: almondCanopyTexture(), alphaTest: 0.38, side: THREE.DoubleSide,
      roughness: 0.82, vertexColors: true,
    }), 'almondleaf', false, true),
    bananaStem: windMelt(new THREE.MeshStandardMaterial({
      map: bananaStemTexture(), roughness: 0.6, vertexColors: true,
    }), 'bananastem', true),
    banana: windMelt(new THREE.MeshStandardMaterial({
      map: banana.map, normalMap: banana.normalMap,
      normalScale: new THREE.Vector2(0.7, 0.7),
      alphaTest: 0.4, side: THREE.DoubleSide,
      roughness: 0.42, vertexColors: true,
    }), 'banana', true),
    fernTrunk: windMelt(new THREE.MeshStandardMaterial({
      map: fernTrunk.map, normalMap: fernTrunk.normalMap,
      normalScale: new THREE.Vector2(1, 1), roughness: 0.95,
    }), 'ferntrunk', true),
    fern: windMelt(new THREE.MeshStandardMaterial({
      map: fernFrondTexture(), alphaTest: 0.42, side: THREE.DoubleSide,
      roughness: 0.7, vertexColors: true,
    }), 'fern', true),
    shrub: windMelt(new THREE.MeshStandardMaterial({
      map: bigLeaf.map, normalMap: bigLeaf.normalMap,
      normalScale: new THREE.Vector2(0.8, 0.8),
      alphaTest: 0.4, side: THREE.DoubleSide,
      roughness: 0.5, vertexColors: true,
    }), 'shrub', true),
  };
}

const SPECIES_BUILDERS = {
  kapok: kapokVariant, almond: almondVariant,
  banana: bananaVariant, fern: fernVariant, shrub: shrubVariant,
};

// thin understory blades read translucent, so canopy shade would paint them
// near-black; they cast their look with baked tints instead of received shadow
const NO_SHADOW_RECEIVE = new Set(['banana:leaf', 'fern:leaf', 'shrub:leaf']);

// one plant standing at the origin — the /components studio uses this
// (a plain Mesh works against the instanced shader: aPhase is a per-vertex
// zero there, and the melt hides behind USE_INSTANCING)
export function buildForestPlant(species, rand) {
  const v = SPECIES_BUILDERS[species](rand);
  const mats = forestMaterials();
  const matFor = {
    kapok: { bark: 'kapokBark', leaf: 'kapokLeaf' },
    almond: { bark: 'almondBark', leaf: 'almondLeaf' },
    banana: { stem: 'bananaStem', leaf: 'banana' },
    fern: { bark: 'fernTrunk', leaf: 'fern' },
    shrub: { leaf: 'shrub' },
  }[species];
  const g = new THREE.Group();
  for (const part of Object.keys(matFor)) {
    if (!v[part]) continue;
    const mesh = new THREE.Mesh(v[part], mats[matFor[part]]);
    mesh.castShadow = true;
    mesh.receiveShadow = !NO_SHADOW_RECEIVE.has(`${species}:${part}`);
    g.add(mesh);
  }
  return g;
}

// share one variant's vertex data across chunks, each chunk carrying its
// own per-instance aPhase (instanced attributes live on the geometry, so
// chunks can't share one geometry object — but they CAN share the buffers)
function shareGeo(canon, count) {
  const g = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv', 'color', 'aFlex']) {
    g.setAttribute(name, canon.getAttribute(name));
  }
  g.setIndex(canon.getIndex());
  g.setAttribute('aPhase', new THREE.InstancedBufferAttribute(new Float32Array(count), 1));
  if (!canon.boundingSphere) canon.computeBoundingSphere();
  g.boundingSphere = canon.boundingSphere.clone();
  return g;
}

// deterministic bits from a tree's already-drawn coordinates — bucketing
// OUTPUT, never a rand() draw, so the placement streams stay untouched
function treeBits(x, z) {
  let h = (Math.imul(Math.round(x * 16), 374761393)
    ^ Math.imul(Math.round(z * 16), 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

function fnv(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619) >>> 0;
  return h >>> 0;
}

// ------------------------------------------------------------- the forest
export function buildForest() {
  const group = new THREE.Group();
  group.name = 'forest';

  const COARSE = typeof matchMedia !== 'undefined'
    && matchMedia('(pointer: coarse)').matches;
  const K = COARSE ? 0.55 : 1;
  FADE.value.set(COARSE ? 55 : 120, COARSE ? 80 : 155);
  CURVED = !COARSE; // phones keep the cheaper tent cards (set before variants build)

  // four authored skeletons per canopy species (the understory keeps three),
  // then a mirrored twin of each — eight kapok and eight almond silhouettes
  // for four builds' worth of forestGeo draws. Build order is part of the
  // stream: kapok, almond, banana, fern, shrub, mirrors last (mirrors draw
  // nothing).
  const geoRand = mulberry32(subSeed('forestGeo'));
  const mk = (build, n) => {
    const out = [];
    for (let i = 0; i < n; i++) out.push(build(geoRand));
    return out;
  };
  const variants = {
    kapok: mk(kapokVariant, 4),
    almond: mk(almondVariant, 4),
    banana: mk(bananaVariant, 3),
    fern: mk(fernVariant, 3),
    shrub: mk(shrubVariant, 3),
  };
  for (const species of ['kapok', 'almond']) {
    for (const v of variants[species].slice()) {
      const m = {};
      for (const part of Object.keys(v)) {
        m[part] = part === 'tiers' ? mirrorTiers(v.tiers) : mirrorGeo(v[part]);
      }
      variants[species].push(m);
    }
  }

  const mats = forestMaterials();

  const clearNoise = new Simplex2(subSeed('forestMask'));
  const R = shoreRange().max;
  const fig = figBase();
  const s = summitPos();

  // occupancy grids keep tiers from stacking on themselves
  const taken = { canopy: new Set(), under: new Set() };
  const cellOf = (x, z, size) => `${Math.floor(x / size)},${Math.floor(z / size)}`;

  const plants = [];
  const chunks = new Map(); // key -> { per-species arrays of instances }

  const place = (rand, species, tier, spacing, gates) => {
    const az = rand() * Math.PI * 2;
    const rr = Math.sqrt(rand()) * (R - 40);
    const roll = rand();
    const yaw = rand() * Math.PI * 2;
    const scale = 0.82 + rand() * 0.45;
    const phase = rand() * Math.PI * 2;
    const x = Math.cos(az) * rr, z = Math.sin(az) * rr;

    const bio = biomeAt(x, z);
    const clearing = 0.5 + 0.5 * clearNoise.fbm(x * 0.02, z * 0.02, 3);
    if (bio.w.forest * THREE.MathUtils.smoothstep(clearing, 0.28, 0.62) < roll * 0.85 + gates.need) return false;
    if (bio.slopeY < gates.slopeY) return false;
    if (lagoonFreeboard(x, z) < gates.freeboard) return false;
    const tq = trailQuery(x, z);
    if (tq && tq.d < gates.trail) return false;
    if (fig && Math.hypot(x - fig.x, z - fig.z) < gates.fig) return false;
    if (Math.hypot(x - s.x, z - s.z) < 14) return false; // the campsite glade
    const cell = cellOf(x, z, spacing);
    if (taken[tier].has(cell)) return false;
    taken[tier].add(cell);

    const key = `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;
    let ch = chunks.get(key);
    if (!ch) { ch = { cx: 0, cz: 0, n: 0 }; chunks.set(key, ch); }
    // ys stretches height against girth per instance — the strongest
    // silhouette differentiator after yaw — hashed from the drawn
    // coordinates so the placement stream draws nothing extra
    (ch[species] || (ch[species] = [])).push({
      x, y: islandHeight(x, z) - 0.06, z, yaw, scale, phase,
      ys: 0.9 + 0.2 * (((treeBits(x, z) >>> 3) & 1023) / 1023),
    });
    ch.cx += x; ch.cz += z; ch.n++;
    plants.push({ x, z, species });
    return true;
  };

  // canopy first (its clearings shape the light), then the understory
  {
    const cr = mulberry32(subSeed('forestCanopy'));
    const gates = { need: 0.06, slopeY: 0.72, freeboard: 0.6, trail: 4, fig: 10 };
    let kapok = 0, almond = 0;
    const wantK = Math.round(420 * K), wantA = Math.round(320 * K);
    for (let i = 0; i < 11000 && (kapok < wantK || almond < wantA); i++) {
      const pickKapok = kapok / wantK <= almond / wantA;
      if (place(cr, pickKapok ? 'kapok' : 'almond', 'canopy', 4.5, gates)) {
        if (pickKapok) kapok++; else almond++;
      }
    }
  }
  {
    const ur = mulberry32(subSeed('forestUnder'));
    const kinds = [
      { sp: 'banana', want: Math.round(300 * K), gates: { need: 0.03, slopeY: 0.62, freeboard: 0.3, trail: 1.9, fig: 7 } },
      { sp: 'fern', want: Math.round(500 * K), gates: { need: 0.0, slopeY: 0.58, freeboard: 0.25, trail: 1.2, fig: 5 } },
      { sp: 'shrub', want: Math.round(560 * K), gates: { need: 0.02, slopeY: 0.6, freeboard: 0.25, trail: 1.6, fig: 6 } },
    ];
    for (const k of kinds) {
      let got = 0;
      for (let i = 0; i < k.want * 14 && got < k.want; i++) {
        if (place(ur, k.sp, 'under', 1.7, k.gates)) got++;
      }
    }
  }

  // ---- chunks → InstancedMeshes ----
  const PARTS = {
    kapok: [['bark', 'kapokBark', true], ['leaf', 'kapokLeaf', true]],
    almond: [['bark', 'almondBark', true], ['leaf', 'almondLeaf', true]],
    banana: [['stem', 'bananaStem', false], ['leaf', 'banana', false]],
    fern: [['bark', 'fernTrunk', false], ['leaf', 'fern', false]],
    shrub: [['leaf', 'shrub', false]],
  };
  const underMeshes = [];
  const crowns = []; // where the kapok canopies actually sit — parrots.js
                     // perches in them, and only the chunk loop knows which
                     // variant (and so which crown height) each tree got
  const almonds = []; // and the almonds, each with its variant's branch
                      // polylines: the flying fox camp hangs from them
  const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), v4 = new THREE.Vector3(), s4 = new THREE.Vector3();
  for (const [key, ch] of chunks) {
    for (const species of Object.keys(PARTS)) {
      const list = ch[species];
      if (!list || !list.length) continue;
      const pool = variants[species];
      const h = fnv(key + ':' + species);
      // canopy chunks split across two pool variants by position hash: one
      // variant per 84m chunk turned variant identity into a low-frequency
      // spatial signal, the most legible repetition there is. The understory
      // melts with distance and keeps one bucket — its draw calls stay flat.
      let buckets;
      if (species === 'kapok' || species === 'almond') {
        const v1 = h % pool.length;
        const v2 = (v1 + 1 + ((h >>> 8) % (pool.length - 1))) % pool.length;
        const split = [[], []];
        for (const p of list) split[(treeBits(p.x, p.z) >>> 13) & 1].push(p);
        buckets = [[pool[v1], split[0]], [pool[v2], split[1]]].filter((b) => b[1].length);
      } else {
        buckets = [[pool[h % pool.length], list]];
      }
      for (const [variant, blist] of buckets) {
        if (species === 'kapok') {
          if (!variant.leaf.boundingBox) variant.leaf.computeBoundingBox();
          const bb = variant.leaf.boundingBox;
          const mid = (bb.min.y + bb.max.y) * 0.5;
          for (const p of blist) {
            crowns.push({
              x: p.x, z: p.z,
              y: p.y + mid * p.scale * p.ys,
              top: p.y + bb.max.y * p.scale * p.ys,
            });
          }
        } else if (species === 'almond') {
          if (!variant.leaf.boundingBox) variant.leaf.computeBoundingBox();
          const bb = variant.leaf.boundingBox;
          for (const p of blist) {
            almonds.push({
              x: p.x, y: p.y, z: p.z, yaw: p.yaw, scale: p.scale, ys: p.ys,
              top: p.y + bb.max.y * p.scale * p.ys,
              tiers: variant.tiers,
            });
          }
        }
        for (const [part, matName, canopy] of PARTS[species]) {
          const canonical = variant[part];
          if (!canonical) continue;
          const geo = shareGeo(canonical, blist.length);
          const inst = new THREE.InstancedMesh(geo, mats[matName], blist.length);
          const phases = geo.getAttribute('aPhase');
          for (let i = 0; i < blist.length; i++) {
            const p = blist[i];
            v4.set(p.x, p.y, p.z);
            q4.setFromAxisAngle(UP, p.yaw);
            s4.set(p.scale, p.scale * p.ys, p.scale);
            m4.compose(v4, q4, s4);
            inst.setMatrixAt(i, m4);
            phases.setX(i, p.phase);
          }
          inst.computeBoundingSphere();
          inst.boundingSphere.radius += 2.5; // wind sway never pops at the frustum edge
          inst.castShadow = canopy; // ferns don't need a shadow pass
          inst.receiveShadow = !NO_SHADOW_RECEIVE.has(`${species}:${part}`);
          group.add(inst);
          if (!canopy) {
            underMeshes.push({
              mesh: inst,
              cx: ch.cx / ch.n, cz: ch.cz / ch.n,
              r: CHUNK * 0.75,
            });
          }
        }
      }
    }
  }

  // distant understory chunks stop drawing entirely (the melt has already
  // shrunk them to nothing before this radius)
  let tick = 0;
  function update(player) {
    if ((tick++ & 15) !== 0 || !player) return;
    const px = player.pos.x, pz = player.pos.z;
    const reach = FADE.value.y + 10;
    for (const u of underMeshes) {
      u.mesh.visible = Math.hypot(u.cx - px, u.cz - pz) < reach + u.r;
    }
  }

  return { group, update, plants, crowns, almonds };
}
