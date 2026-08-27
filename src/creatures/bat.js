// The bat as an asset. Flying, a bat is a silhouette going past at speed, so
// the wings carry the whole read: a pair of swept cards whose alpha-tested
// texture carves the finger-scalloped membrane. Hanging, it is the opposite
// — a still thing you can look straight at — so the body is built out: a
// lofted trunk that runs hips → chest → skull → muzzle, two big ridged ears,
// legs bent out at the knee to clawed feet, and the tail web slung between
// them. All of it merges into one instanced geometry on one atlas, so a
// colony of forty is still a single draw call.
//
// The flap lives in the vertex shader with the same per-instance phase/rate
// scheme as the butterfly wings, plus a fold attribute (eased on the CPU)
// that packs the wings away into the roosting bat's folded bundle. Only the
// membrane moves: aWing gates the whole thing, so the body, ears and legs
// stay rigid and keep the hanging silhouette honest. bats.js owns the dusk
// brain, and the /components viewer poses the same asset by hand.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { uniforms } from '../core/env.js';
import { batTexture, BAT_UV } from '../core/textures.js';
import { tube } from './crab.js';

export const BAT_SPAN = 0.21; // one wing, metres

// A hanging bat is head-down, hooked by the feet. Posers (bats.js, the
// /components viewer) rotate the instance by BAT_HANG_PITCH about x and
// swing it about BAT_FOOT, which is where the claws close on the perch.
export const BAT_HANG_PITCH = Math.PI / 2;
export const BAT_FOOT = new THREE.Vector3(0, 0.003, -0.059);

// ---------------------------------------------------------------- helpers
// Map a 0..1 pair into one of the atlas rects, holding a few texels clear of
// the rect's edge: sample right on a cell boundary and the bilinear filter
// reaches into the neighbouring cell, which hangs a thread of opaque fur off
// the end of every wingtip.
const GUTTER = 0.008; // ~4 texels of the 512 atlas
const uvIn = (rect, u, v) => [
  rect[0] + GUTTER + (rect[2] - rect[0] - GUTTER * 2) * u,
  rect[1] + GUTTER + (rect[3] - rect[1] - GUTTER * 2) * v,
];

// Every part is merged, so every part needs the same attribute set: a uv in
// some atlas rect, and aWing = (membrane weight, chord). Weight 0 is a part
// the flap never touches, which is everything but the membrane.
//
// A limb needs no painting of its own: park its whole surface in the middle
// of the atlas's bare-skin swatch and let the merge take it.
const SKIN = uvIn(BAT_UV.skin, 0.5, 0.5);
function plain(geo) {
  const n = geo.attributes.position.count;
  const uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { uv[i * 2] = SKIN[0]; uv[i * 2 + 1] = SKIN[1]; }
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('aWing', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
  return geo.toNonIndexed();
}

// A card built from a grid of corner-interpolated stations, so the membrane
// and the tail web have enough vertices to curve instead of creasing.
const CHORD_UV = (s, c) => [s, 1 - c]; // span across u, leading edge at v = 1
function patch(corners, ns, nc, rect, weight, warp, uvFn = CHORD_UV) {
  const pos = [], uv = [], wing = [], idx = [];
  const [c00, c10, c11, c01] = corners; // s0c0, s1c0, s1c1, s0c1
  for (let i = 0; i <= ns; i++) {
    const s = i / ns;
    for (let k = 0; k <= nc; k++) {
      const c = k / nc;
      const v = new THREE.Vector3()
        .copy(c00).lerp(c10, s)
        .lerp(new THREE.Vector3().copy(c01).lerp(c11, s), c);
      if (warp) warp(v, s, c);
      pos.push(v.x, v.y, v.z);
      uv.push(...uvIn(rect, ...uvFn(s, c)));
      wing.push(weight, c);
    }
  }
  const row = nc + 1;
  for (let i = 0; i < ns; i++) {
    for (let k = 0; k < nc; k++) {
      const a = i * row + k, b = (i + 1) * row + k;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aWing', new THREE.Float32BufferAttribute(wing, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g.toNonIndexed();
}

// Loft elliptical rings along z into a body. Stations are [z, halfWidth,
// halfHeight, yCentre]; u runs nose-ward along the atlas's fur cell and v
// runs belly (0) → spine (1) and back down, so the one painted eye lands on
// both cheeks and the paler paint on the spine lands on the spine.
function loft(stations, ring) {
  const pos = [], uv = [], idx = [], rows = [];
  const z0 = stations[0][0];
  const zn = stations[stations.length - 1][0];
  for (const [z, w, h, y] of stations) {
    const row = [];
    for (let k = 0; k <= ring; k++) {
      const a = (k / ring) * Math.PI * 2 - Math.PI / 2; // start at the belly
      row.push(pos.length / 3);
      pos.push(Math.cos(a) * w, y + Math.sin(a) * h, z);
      uv.push(...uvIn(BAT_UV.fur, (z - z0) / (zn - z0), 1 - Math.abs(((k / ring) * 2) % 2 - 1)));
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
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const n = g.attributes.position.count;
  g.setAttribute('aWing', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
  return g.toNonIndexed();
}

// ------------------------------------------------------------- the stations
// z runs tail (−) → nose (+); the wings leave the flanks at the chest.
const BODY = [
  [-0.056, 0.0026, 0.0026, -0.0040], // the tail, poking clear of the web
  [-0.042, 0.0062, 0.0068, -0.0040],
  [-0.028, 0.0100, 0.0112, -0.0040], // hips
  [-0.010, 0.0132, 0.0146, -0.0040], // belly
  [0.008, 0.0142, 0.0152, -0.0030],  // chest, where the arms hinge
  [0.019, 0.0102, 0.0114, 0.0010],   // the neck, pinched
  [0.029, 0.0122, 0.0130, 0.0030],   // the skull, broader than the neck
  [0.038, 0.0108, 0.0104, 0.0015],   // cheeks
  [0.047, 0.0062, 0.0058, -0.0015],  // a short muzzle
  [0.054, 0.0022, 0.0022, -0.0035],  // the nose, tipped down
];
const HIP = [0.0090, -0.010, -0.024];
const KNEE = [0.0160, -0.005, -0.036];
const ANKLE = [0.0125, 0.003, -0.049];

export function buildBatWings(count, rand) {
  const SPAN = BAT_SPAN;
  const parts = [];

  // ---- the wings: the same swept card as ever, subdivided so the fold can
  // pack it into a bundle instead of creasing it into a plate ----
  for (const side of [1, -1]) {
    // shoulder leading, tip leading, tip trailing, shoulder trailing —
    // local +z is the direction of travel; the texture's alpha does the
    // sweeping, the card only gives it room and a hint of dihedral
    const corners = [
      new THREE.Vector3(0.008 * side, 0, 0.040),
      new THREE.Vector3(SPAN * side, 0.010, 0.012),
      new THREE.Vector3(SPAN * side, 0.010, -0.078),
      new THREE.Vector3(0.008 * side, 0, -0.062),
    ];
    parts.push(patch(corners, 4, 3, BAT_UV.wing, 1, (v, s, c) => {
      // a shallow camber, so a flying wing bows like a wing and not a shingle
      v.y += Math.sin(c * Math.PI) * 0.004 * (0.25 + 0.75 * s);
    }));
  }

  // ---- the body, the ears, the legs, the feet, the tail web ----
  parts.push(loft(BODY, 9));

  for (const side of [1, -1]) {
    // the ear: a tall leaf off the skull, cupped by a mid row that leans
    // back. Raked forward and splayed wide, so a hanging bat wears its ears
    // down beside its face instead of straight out sideways.
    const bx = 0.0074 * side, by = 0.0120, bz = 0.0290;
    const corners = [
      new THREE.Vector3(bx - 0.0066 * side, by, bz - 0.0072),  // base, back
      new THREE.Vector3(bx + 0.0122 * side, by + 0.0262, bz + 0.0060), // tip, back
      new THREE.Vector3(bx + 0.0170 * side, by + 0.0250, bz + 0.0158), // tip, front
      new THREE.Vector3(bx + 0.0068 * side, by, bz + 0.0090),  // base, front
    ];
    // s climbs the ear and c crosses it, so the leaf wants v = height and
    // u = width with the tragus (painted at u = 0) on the forward edge
    parts.push(patch(corners, 2, 2, BAT_UV.ear, 0, (v, s, c) => {
      // the concha cups forward, deepest halfway up
      const cup = Math.sin(s * Math.PI) * Math.sin(c * Math.PI);
      v.z -= cup * 0.0030;
      v.x += cup * 0.0016 * side;
    }, (s, c) => [1 - c, s]));

    // the legs, bent out at the knee the way a hanging bat's are
    parts.push(plain(tube(
      HIP[0] * side, HIP[1], HIP[2], KNEE[0] * side, KNEE[1], KNEE[2], 0.0030, 0.0022, 4
    )));
    parts.push(plain(tube(
      KNEE[0] * side, KNEE[1], KNEE[2], ANKLE[0] * side, ANKLE[1], ANKLE[2], 0.0022, 0.0016, 4
    )));

    // the foot: crossed cards carrying a painted set of hooked claws, so it
    // reads from any angle for the price of four triangles
    const a = new THREE.Vector3(ANKLE[0] * side, ANKLE[1], ANKLE[2]);
    const fw = 0.0072, fl = 0.0150;
    for (const axis of [0, 1]) {
      const ex = axis === 0 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
      const corners = [
        a.clone().addScaledVector(ex, -fw),
        a.clone().addScaledVector(ex, -fw * 0.75).add(new THREE.Vector3(0, 0, -fl)),
        a.clone().addScaledVector(ex, fw * 0.75).add(new THREE.Vector3(0, 0, -fl)),
        a.clone().addScaledVector(ex, fw),
      ];
      // v = 1 is the claw end, so the card runs ankle → toes up the cell
      parts.push(patch([corners[1], corners[2], corners[3], corners[0]], 1, 1, BAT_UV.foot, 0));
    }
  }

  // the tail web, slung hip to hip and back to the ankles, sagging in the
  // middle. Hips along v = 1, the free trailing edge along v = 0.
  parts.push(patch([
    new THREE.Vector3(-HIP[0], HIP[1], HIP[2]),
    new THREE.Vector3(HIP[0], HIP[1], HIP[2]),
    new THREE.Vector3(ANKLE[0], ANKLE[1], ANKLE[2]),
    new THREE.Vector3(-ANKLE[0], ANKLE[1], ANKLE[2]),
  ], 2, 2, BAT_UV.tail, 0, (v, s, c) => {
    v.y -= Math.sin(s * Math.PI) * Math.sin(c * Math.PI) * 0.0045;
  }));

  const geo = mergeGeometries(parts);

  // per-instance flap phase + rate jitter + roost-fold (eased on the CPU)
  const phases = new Float32Array(count), rates = new Float32Array(count);
  const folds = new Float32Array(count);
  for (let i = 0; i < count; i++) { phases[i] = rand() * Math.PI * 2; rates[i] = rand() * 5; }
  geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
  geo.setAttribute('aRate', new THREE.InstancedBufferAttribute(rates, 1));
  const foldAttr = new THREE.InstancedBufferAttribute(folds, 1);
  foldAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aFold', foldAttr);

  const mat = new THREE.MeshBasicMaterial({
    map: batTexture(),
    side: THREE.DoubleSide, // the membrane, the ears and the feet are cards
    transparent: true,
    alphaTest: 0.4,   // clip the crescent, the ear leaf and the toes out
    depthWrite: true, // there is a solid body under the membrane now, and it
                      // has to sort against itself: without this the far
                      // flank draws over the near one and the far wing over
                      // the face. Alpha-tested fragments never reach the
                      // depth buffer, so the clear corners still punch no
                      // holes in the sky.
    opacity: 1,
  });
  // double-sided + transparent renders back/front in two passes by default;
  // depth already resolves the order within the one mesh, and this keeps the
  // whole colony at a single draw call
  mat.forceSinglePass = true;
  const flapUniform = { value: 1 }; // 1 hawking, eased down for a glide
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uFlapAmp = flapUniform;
    shader.vertexShader = `
      uniform float uTime;
      uniform float uFlapAmp;
      attribute float aPhase;
      attribute float aRate;
      attribute float aFold;
      attribute vec2 aWing; // x: membrane weight, y: chord, arm (0) → free edge (1)
    ` + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      {
        float w = aWing.x;
        float ax = abs(transformed.x);
        float sx = sign(transformed.x);
        // ---- on the wing: the hawking beat. The hand section beats deeper
        // than the arm, so the tip whips.
        float fly = sin(uTime * (24.0 + aRate * 3.0) + aPhase) * (0.06 + 0.66 * uFlapAmp) + 0.12;
        float handK = 0.45 + 0.55 * smoothstep(0.02, 0.19, ax);
        float a = fly * handK * w;
        vec3 flown = vec3(
          transformed.x * cos(a),
          transformed.y + ax * sin(a),
          transformed.z
        );
        // ---- in the roost: the wing folds shut. These are hawking bats,
        // not flying foxes: they do not shroud themselves, they fold the
        // wing into a bundle at the ribs and hang with the face clear.
        // The arm reaches down as far as the wrist and the hand folds back
        // on it, so the fingertips come to rest up by the elbow again and
        // the tip never trails below the muzzle. The bat hangs head-down,
        // so +z is the way down.
        float s = ax / ${SPAN.toFixed(3)};
        float ch = aWing.y;
        float reach = s < 0.58 ? s / 0.58 : 1.0 - (s - 0.58) * 1.45;
        float pleat = sin(ch * 6.2832) * 0.16;        // it creases as it packs
        float wrap = 0.12 + 1.30 * ch + pleat;        // cupping the flank
        float rad = 0.0128 + 0.0044 * reach;          // pressed to the ribs
        float stir = sin(uTime * 1.1 + aPhase) * 0.003 * reach;
        vec3 furl = vec3(
          sx * (rad * cos(wrap) + 0.0068),
          -0.0030 - rad * sin(wrap) * 1.10 - 0.0030 * reach,
          0.002 + 0.044 * reach - 0.008 * ch + stir
        );
        transformed = mix(flown, mix(transformed, furl, w), aFold);
      }`
    );
  };
  mat.customProgramCacheKey = () => 'bat-v3';

  return { geo, mat, folds, foldAttr, flapUniform };
}
