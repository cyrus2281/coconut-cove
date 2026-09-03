// The spotted garden eel (Heteroconger hassi), the signature animal of every
// Indo-Pacific sand slope with a current over it, built the way the island
// meets it: never one eel, always a colony of pencils standing out of the
// sand, all facing the same way, bowing together as each swell passes over.
//
// The real animal: up to 40 cm long and 14 mm through, the head no wider
// than the body, a white ground peppered with hundreds of small black spots
// and three big black blotches — one over the gill opening and the minute
// pectoral fins, one around the vent near mid-body, a third down toward the
// tail that is almost always still in the burrow. A large dark eye high on
// the head, a small mouth at the very tip of the snout, held into the
// current to pick plankton out of it. About a third to two thirds of the
// body stands out of the burrow; the tail never leaves it, and an approach
// sends the eel straight back down, head last.
//
// One geometry serves every eel. Its vertices carry (arc position from the
// burrow mouth, ring angle, radius) rather than a shape, and the vertex
// shader rebuilds the body every frame from a per-instance path — a straight
// rise out of the sand into a forward arc — then slides the body DOWN that
// path by the instance's emergence attribute: a retreating eel disappears
// into its own hole, head last, texture riding with it, instead of ducking
// straight through the sand beside the hole. The sway is the swell itself:
// the shader reads the primary Gerstner wave's direction, wavenumber and
// phase speed from water.js and bows each eel downstream of the flow under
// the crest passing over its own burrow, so a colony ripples in a travelling
// wave the way the surface does above it. A small burrow-mouth decal rides in
// the same mesh, static, so a colony that has gone to ground is still a field
// of little dark holes.
//
// Nothing in here draws from a seeded stream: the skin paints on a fixed
// seed and the placement rolls belong to world/gardeneels.js.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { uniforms } from '../core/env.js';
import { uwAttach, UW_VERT_DECL, UW_WPOS_VERT, UW_FRAG_DECL, UW_CAUSTIC_FRAG }
  from '../world/underwater.js';
import { primarySwell } from '../world/water.js';

export const GARDEN_EEL = {
  total: 0.40,  // total length at size 1 (m)
  out: 0.68,    // the share of it standing out of the sand when fully up
  radius: 0.007, // 14 mm through
};
// the emerged length in local units — the geometry's u runs 0 (sand) .. LEN (snout)
export const EEL_LEN = GARDEN_EEL.total * GARDEN_EEL.out;
export const HEAD_OUT = 0.12; // emergence with just the head showing
export const EEL_NEAR = 2.4;  // metres: inside this a moving diver sends them under
export const EEL_FAR = 7.0;   // …and from here in they begin to sink

const SINK = 0.9;   // emergence units per second going down (gone in ~1.1 s)
const RISE = 0.22;  // …and coming back up (the full rise takes ~7 s)
const SWAY_AMP = 0.03; // the head end's bow under a passing crest (m, local)
const BODY_U = 0.935;  // the skin's body share; the burrow decal takes the rest

// ------------------------------------------------------------------ the skin
// 1024x256. u runs snout (0) -> buried end (BODY_U); v wraps the girth with
// the seam at the BELLY (v 0 and 1) and the back at 0.5, so the one place the
// paint meets itself faces the sand. Texels are 0.28 mm along the body and
// 0.17 mm around it, which is why every round spot is drawn as an ellipse
// 0.6 as wide as it is tall. The decal lives in the last 5.5% of u.
export function gardenEelSkin() {
  const W = 1024, H = 256, K = W / 512; // K: pixel measures below were drawn at 512
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const rand = mulberry32(1959); // Klausewitz & Eibl-Eibesfeldt name the eel
  const BW = Math.floor(W * 0.945);
  const L = EEL_LEN;
  // s metres back from the snout -> texture x
  const sx = (s) => (s / L) * W * BODY_U;

  // ground: a warm white belly, a shade greyer over the back
  const grd = g.createLinearGradient(0, 0, 0, H);
  grd.addColorStop(0, '#f3f0e8');
  grd.addColorStop(0.5, '#d6d4cc');
  grd.addColorStop(1, '#f3f0e8');
  g.fillStyle = grd;
  g.fillRect(0, 0, BW, H);
  // soft grey mottle so the ground is not one flat tone
  for (let i = 0; i < 110; i++) {
    const x = rand() * BW, y = rand() * H, r = (6 + rand() * 16) * K;
    const rg = g.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, rand() < 0.6
      ? `rgba(150,148,140,${0.06 + rand() * 0.08})`
      : `rgba(255,252,242,${0.08 + rand() * 0.1})`);
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = rg;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // the low dorsal fin's root: a hair of shadow down the back
  g.fillStyle = 'rgba(112,110,102,0.26)';
  g.fillRect(sx(0.03), H / 2 - K, BW - sx(0.03), 2 * K);

  // the pepper: hundreds of small black spots, dense over the back and the
  // flanks, thinning to a scatter on the belly, none on the snout tip
  const backness = (y) => 1 - Math.abs(y - H / 2) / (H / 2);
  for (let i = 0; i < 7600; i++) {
    const x = rand() * BW, y = rand() * H;
    if (x < sx(0.006)) continue;
    if (rand() > 0.22 + 0.78 * backness(y)) continue;
    const r = (0.7 + rand() * 1.0) * K;
    g.fillStyle = `rgba(16,13,13,${0.6 + rand() * 0.4})`;
    g.beginPath();
    g.ellipse(x, y, r * 0.62, r, 0, 0, Math.PI * 2);
    g.fill();
  }

  // the three blotches: gill (9% of the length), vent (38%), tail (62%) —
  // solid black saddles over back and flanks, ragged at the edges, leaving
  // the belly seam pale
  const blotch = (s, len) => {
    const x0 = sx(s), lw = sx(len) - sx(0);
    g.fillStyle = 'rgba(10,9,9,0.94)';
    g.beginPath();
    g.ellipse(x0, H / 2, lw * 0.42, H * 0.37, 0, 0, Math.PI * 2);
    g.fill();
    for (let k = 0; k < 26; k++) {
      const a = rand() * Math.PI * 2;
      const ex = x0 + Math.cos(a) * lw * 0.38, ey = H / 2 + Math.sin(a) * H * 0.34;
      const rr = (1.5 + rand() * 4) * K;
      g.fillStyle = `rgba(10,9,9,${0.5 + rand() * 0.45})`;
      g.beginPath();
      g.ellipse(ex, ey, rr * 0.62, rr, 0, 0, Math.PI * 2);
      g.fill();
    }
  };
  blotch(0.09 * GARDEN_EEL.total, 0.024);
  blotch(0.38 * GARDEN_EEL.total, 0.026);
  blotch(0.62 * GARDEN_EEL.total, 0.026);

  // the eyes: large for the head, set high on it, one each side
  for (const yy of [H * 0.35, H * 0.65]) {
    const ex = sx(0.0125);
    g.fillStyle = 'rgba(236,228,200,0.92)'; // the pale rim
    g.beginPath(); g.ellipse(ex, yy, 4.3 * K, 7.0 * K, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#6e6448'; // a dark gold iris
    g.beginPath(); g.ellipse(ex, yy, 3.6 * K, 5.9 * K, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#0a0908';
    g.beginPath(); g.ellipse(ex, yy, 2.5 * K, 4.1 * K, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.75)';
    g.beginPath(); g.ellipse(ex - 0.9 * K, yy - 1.8 * K, 0.8 * K, 1.3 * K, 0, 0, Math.PI * 2); g.fill();
  }
  // the mouth: a short dark cleft along the belly seam back from the tip,
  // with a pale lip over it — small, terminal, tipped up to the current
  g.fillStyle = 'rgba(236,230,214,0.9)';
  g.fillRect(0, 0, sx(0.012), 6 * K);
  g.fillRect(0, H - 6 * K, sx(0.012), 6 * K);
  g.fillStyle = 'rgba(46,32,32,0.92)';
  g.fillRect(0, 0, sx(0.0105), 3 * K);
  g.fillRect(0, H - 3 * K, sx(0.0105), 3 * K);

  // the burrow mouth: a dark hole fading to nothing, painted radially into
  // the tall decal rect (the disc's uv fills it, so the ellipse is a circle)
  g.clearRect(BW, 0, W - BW, H);
  const cx = W * (BODY_U + 1) / 2 + 2.5 * K, cy = H / 2;
  g.save();
  g.translate(cx, cy);
  g.scale((W - BW) / 2 - K, H / 2 - K);
  const hole = g.createRadialGradient(0, 0, 0, 0, 0, 1);
  hole.addColorStop(0, 'rgba(44,39,34,1)');
  hole.addColorStop(0.3, 'rgba(58,52,45,0.98)');
  hole.addColorStop(0.55, 'rgba(92,86,76,0.72)');
  hole.addColorStop(1, 'rgba(118,112,100,0)');
  g.fillStyle = hole;
  g.fillRect(-1, -1, 2, 2);
  g.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping; // the girth wraps at the belly seam
  tex.anisotropy = 4;
  return tex;
}

// --------------------------------------------------------------- the path
// The body's path in local space, in the fully emerged pose: straight up out
// of the sand for u0, then a circular arc of radius R bending toward +x (the
// current). Mirrored by the vertex shader below; the JS twin only lays down
// the canonical `position` attribute the bounding volumes read.
function pathAt(u, u0, R, out) {
  if (u <= u0) { out.px = 0; out.py = u; out.tx = 0; out.ty = 1; return out; }
  const ph = (u - u0) / R;
  out.px = R * (1 - Math.cos(ph));
  out.py = u0 + R * Math.sin(ph);
  out.tx = Math.sin(ph);
  out.ty = Math.cos(ph);
  return out;
}

// --------------------------------------------------------------- geometry
// Rings every 12 mm up the body, every 2.5 mm through the head, `segs` around
// (an octagon at 14 mm reads round from the distance an emerged eel lets you
// come). aBody = (u from the burrow mouth, ring angle, radius,
// flag), flag 1 marking the burrow decal's vertices, which the shader leaves
// where they are. Indices are a preallocated Uint16Array (~260 vertices).
export function gardenEelGeometry({ segs = 8 } = {}) {
  const L = EEL_LEN;
  const HEAD = 0.034, TIP = 0.0025;
  const rings = [];
  for (let u = 0; u < L - HEAD - 1e-6; u += 0.012) rings.push(u);
  for (let u = L - HEAD; u < L - 1e-6; u += 0.0025) rings.push(u);
  rings.push(L);             // the snout: a blunt rounded end, 6 mm across…
  rings.push(L + TIP * 0.6); // …domed over…
  rings.push(L + TIP);       // …to a point just past it
  const radiusAt = (u) => {
    const s = L - u; // back from the snout
    if (s < 0) return GARDEN_EEL.radius * 0.4 * Math.sqrt(Math.max(1 - (-s / TIP) ** 2, 0));
    let r = GARDEN_EEL.radius - 0.0006 * (1 - u / L); // a hair thinner toward the tail
    // the head: a touch deeper than the body through the cheeks and the jaw,
    // then rounding down over the last centimetre and a half to a blunt snout
    if (s < 0.03) r *= 1 + 0.09 * Math.sin(Math.PI * Math.min(s / 0.03, 1));
    if (s < 0.016) {
      const q = (0.016 - s) / 0.016;
      r *= 0.4 + 0.6 * Math.sqrt(Math.max(1 - q * q, 0));
    }
    return r;
  };

  const nR = rings.length, stride = segs + 1;
  const nBody = nR * stride;
  const nDecal = segs + 2; // centre + rim (+1 seam)
  const nV = nBody + nDecal;
  const pos = new Float32Array(nV * 3), nrm = new Float32Array(nV * 3);
  const uv = new Float32Array(nV * 2), body = new Float32Array(nV * 4);
  const idx = new Uint16Array((nR - 1) * segs * 6 + (segs + 1) * 3);
  const P = { px: 0, py: 0, tx: 0, ty: 1 };
  const U0 = 0.45 * L, R0 = (L - U0) / 1.5; // the canonical pose
  let v = 0;
  for (let i = 0; i < nR; i++) {
    const u = rings[i], r = radiusAt(u);
    pathAt(u, U0, R0, P);
    for (let j = 0; j <= segs; j++, v++) {
      const ang = (j / segs) * Math.PI * 2;
      const n1x = P.ty, n1y = -P.tx; // in-plane normal, +x at the base
      const nx = n1x * Math.cos(ang), ny = n1y * Math.cos(ang), nz = Math.sin(ang);
      pos[v * 3] = P.px + nx * r; pos[v * 3 + 1] = P.py + ny * r; pos[v * 3 + 2] = nz * r;
      nrm[v * 3] = nx; nrm[v * 3 + 1] = ny; nrm[v * 3 + 2] = nz;
      uv[v * 2] = Math.max(1 - u / L, 0) * BODY_U; uv[v * 2 + 1] = j / segs;
      body[v * 4] = u; body[v * 4 + 1] = ang; body[v * 4 + 2] = r; body[v * 4 + 3] = 0;
    }
  }
  // the burrow decal: a disc a hair over the sand
  const DR = 0.016, DY = 0.003;
  const dc = v;
  pos[v * 3] = 0; pos[v * 3 + 1] = DY; pos[v * 3 + 2] = 0;
  nrm[v * 3 + 1] = 1;
  uv[v * 2] = (BODY_U + 1) / 2 + 0.005; uv[v * 2 + 1] = 0.5;
  body[v * 4 + 3] = 1;
  v++;
  for (let j = 0; j <= segs; j++, v++) {
    const a = (j / segs) * Math.PI * 2;
    const cx = Math.cos(a), cz = Math.sin(a);
    pos[v * 3] = cx * DR; pos[v * 3 + 1] = DY; pos[v * 3 + 2] = cz * DR;
    nrm[v * 3 + 1] = 1;
    uv[v * 2] = (BODY_U + 1) / 2 + 0.005 + cx * (1 - BODY_U) / 2 * 0.92;
    uv[v * 2 + 1] = 0.5 + cz * 0.46;
    body[v * 4 + 3] = 1;
  }
  let k = 0;
  for (let i = 0; i < nR - 1; i++) {
    for (let j = 0; j < segs; j++) {
      const a = i * stride + j, b = a + 1, c = a + stride, d = c + 1;
      idx[k++] = a; idx[k++] = c; idx[k++] = b; // wound outward
      idx[k++] = b; idx[k++] = c; idx[k++] = d;
    }
  }
  for (let j = 0; j <= segs; j++) {
    idx[k++] = dc; idx[k++] = dc + 1 + ((j + 1) % (segs + 1)); idx[k++] = dc + 1 + j;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('aBody', new THREE.BufferAttribute(body, 4));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  // the sway and the arc can carry a head anywhere in this
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0.06, 0.14, 0), 0.24);
  geo.boundingBox = new THREE.Box3(new THREE.Vector3(-0.05, -0.01, -0.06),
    new THREE.Vector3(0.2, L + TIP + 0.01, 0.06));
  return geo;
}

// --------------------------------------------------------------- material
// The vertex program shared by the lit material and its depth twin: rebuild
// the ring vertex on the instance's path at (u - the retreat), collapse
// anything below the sand onto the burrow mouth, bow the upper body with the
// swell passing over the instance's own world position.
function eelVertexChunk(withNormal) {
  return /* glsl */ `
  vec3 eelPos = vec3(0.0);
  {
    float eelD = (1.0 - aEmerge) * ${EEL_LEN.toFixed(4)};
    float eelU = aBody.x - eelD;
    float eelAbove = step(0.0, eelU);
    float uu = max(eelU, 0.0);
    float r = aBody.z * eelAbove;
    float u0 = aShape.y, R = aShape.x;
    vec2 P, T;
    if (uu <= u0) { P = vec2(0.0, uu); T = vec2(0.0, 1.0); }
    else {
      float ph = (uu - u0) / R;
      float sp = sin(ph), cp = cos(ph);
      P = vec2(R * (1.0 - cp), u0 + R * sp);
      T = vec2(sp, cp);
    }
    vec3 n1 = vec3(T.y, -T.x, 0.0);
    vec3 eelN = n1 * cos(aBody.y) + vec3(0.0, 0.0, sin(aBody.y));
    eelPos = vec3(P, 0.0) + eelN * r;
    // the swell: flow under a crest runs downstream, and the body bows with
    // it from the sand up — the head end most, the burrow mouth not at all
    vec3 eelBase = vec3(0.0);
    #ifdef USE_INSTANCING
      eelBase = instanceMatrix[3].xyz;
    #endif
    vec2 wxz = (modelMatrix * vec4(eelBase, 1.0)).xz;
    float wave = sin(uSwell.z * dot(uSwell.xy, wxz) - uSwell.w * uTime + aShape.z * 0.35);
    float bend = uu / ${EEL_LEN.toFixed(4)};
    bend *= bend;
    eelPos.x -= wave * bend * ${SWAY_AMP.toFixed(3)} * aShape.w;
    eelPos.z += sin(uTime * 0.83 + aShape.z) * bend * ${(SWAY_AMP * 0.4).toFixed(3)} * aShape.w;
    // the buried rings: a point a hair under the sand at the burrow mouth
    eelPos.y -= (1.0 - eelAbove) * 0.004;
    if (aBody.w > 0.5) { eelPos = position; eelN = normal; }
    ${withNormal ? 'objectNormal = eelN;' : ''}
  }`;
}

const EEL_DECL = /* glsl */ `
attribute vec4 aBody;
attribute vec4 aShape;
attribute float aEmerge;
uniform float uTime;
uniform vec4 uSwell;
`;

export function gardenEelMaterial(map, { name = 'gardeneel', swell = primarySwell() } = {}) {
  // (unit direction, wavenumber, angular frequency) of the primary swell
  const uSwell = { value: new THREE.Vector4(swell.dx, swell.dz, swell.k, swell.k * swell.c) };
  const mat = new THREE.MeshStandardMaterial({
    map, roughness: 0.5, metalness: 0.0, alphaTest: 0.45,
  });
  mat.onBeforeCompile = (shader) => {
    uwAttach(shader);
    shader.uniforms.uSwell = uSwell;
    shader.vertexShader = EEL_DECL + UW_VERT_DECL + shader.vertexShader
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        ${eelVertexChunk(true)}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed = eelPos;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        ${UW_WPOS_VERT}`);
    shader.fragmentShader = UW_FRAG_DECL + shader.fragmentShader
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        ${UW_CAUSTIC_FRAG}`);
  };
  mat.customProgramCacheKey = () => 'gardeneel-' + name;
  // the depth twin, so a shadow (the viewer's studio casts one) sinks with
  // the body instead of standing there fully up
  const depth = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.45,
  });
  depth.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uSwell = uSwell;
    shader.vertexShader = EEL_DECL + shader.vertexShader
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        ${eelVertexChunk(false)}
        transformed = eelPos;`);
  };
  depth.customProgramCacheKey = () => 'gardeneel-depth-' + name;
  return { mat, depth, uSwell };
}

// everything a colony mesh needs, built fresh per island (disposed with it)
export function gardenEelAssets(opts = {}) {
  const map = gardenEelSkin();
  const geo = gardenEelGeometry(opts);
  const { mat, depth, uSwell } = gardenEelMaterial(map, opts);
  return { map, geo, mat, depth, uSwell };
}

// ----------------------------------------------------------------- colony
// One InstancedMesh for a colony. `eels` are { x, y, z, yaw, lean, size, u0,
// phi, phase, ampK } in the mesh's own frame: lean the whole body's tilt into
// the current (radians), u0 the share of the emerged length that rises
// straight, phi the arc the rest bends through (radians), phase and ampK the
// sway's per-eel offset and weight. Returns the mesh and the
// live emergence array (1 fully up, HEAD_OUT head showing, 0 gone), which the
// caller writes and flags through `attr`.
export function eelColonyMesh(eels, assets, { name = 'gardeneels' } = {}) {
  const n = eels.length;
  const geo = assets.geo.clone(); // the instanced attributes are per colony
  const shape = new Float32Array(n * 4);
  const emerge = new Float32Array(n).fill(1);
  const attr = new THREE.InstancedBufferAttribute(emerge, 1);
  attr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aShape', new THREE.InstancedBufferAttribute(shape, 4));
  geo.setAttribute('aEmerge', attr);
  const mesh = new THREE.InstancedMesh(geo, assets.mat, n);
  mesh.name = name;
  mesh.customDepthMaterial = assets.depth;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(),
    e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const E = eels[i];
    // yaw to face the current, then lean the whole body a little into it
    // (Euler XYZ applies the z tilt first, in the eel's own frame)
    e.set(0, E.yaw, -(E.lean || 0), 'XYZ');
    q.setFromEuler(e);
    v.set(E.x, E.y, E.z);
    s.setScalar(E.size);
    mesh.setMatrixAt(i, m.compose(v, q, s));
    const u0 = E.u0 * EEL_LEN;
    shape[i * 4] = (EEL_LEN - u0) / E.phi; // arc radius
    shape[i * 4 + 1] = u0;
    shape[i * 4 + 2] = E.phase;
    shape[i * 4 + 3] = E.ampK;
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.boundingSphere.radius += 0.3;
  return { mesh, emerge, attr, n };
}

// the retreat and the rise, one step: down fast, up slow and easing out as
// the last of the body shows. `k` scales both for per-eel temperament.
export function stepEmergence(e, target, dt, k = 1) {
  if (target < e) return Math.max(target, e - SINK * k * dt);
  if (target > e) return Math.min(target, e + RISE * k * (0.45 + 0.55 * (1 - e)) * dt);
  return e;
}

const smooth = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

// How far up an eel wants to be, given the distance to the diver, how far
// out the alarm reaches today (a fast swimmer is felt from further) and how
// long the diver has held still. Three plateaus — up, head out, gone — with
// ramps between, and the trust a still diver earns comes to the far rows
// first: their delay is shortest and their threat smallest. `jit` is the
// eel's own nudge to the thresholds, so a wave through the colony is ragged.
export function eelTarget(dist, far, calm, jit = 0) {
  const th = 1 - smooth(EEL_NEAR, far, dist);
  const forgive = Math.min(Math.max((calm - (2.5 + 6 * th)) / 18, 0), 1);
  const eff = th * (1 - 0.75 * forgive) + jit;
  if (eff <= 0.08) return 1;
  if (eff >= 0.72) return 0;
  if (eff >= 0.40) return HEAD_OUT;
  return 1 - ((eff - 0.08) / 0.32) * (1 - HEAD_OUT);
}
