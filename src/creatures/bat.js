// The bat as an asset: an instanced wing-pair (two swept quad cards whose
// alpha-tested texture carves the finger-scalloped membrane), a slip of a
// body and two pricked ears. The flap lives in the vertex shader with the
// same per-instance phase/rate scheme as the butterfly wings, plus a fold
// attribute (eased on the CPU) that wraps the wings shut for the hanging
// roost pose. bats.js owns the dusk brain.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { uniforms } from '../core/env.js';
import { batWingTexture } from '../core/textures.js';

export const BAT_SPAN = 0.21; // one wing, metres

export function buildBatWings(count, rand) {
  const SPAN = BAT_SPAN;
  // ---- wing-pair geometry: two cards meeting at the shoulder line ----
  const pos = [], uv = [], idx = [];
  const wing = (side) => {
    const base = pos.length / 3;
    // shoulder leading, tip leading, tip trailing, shoulder trailing —
    // local +z is the direction of travel; the texture's alpha does the
    // sweeping, the quad only gives it room and a hint of dihedral
    const pts = [
      [0.008 * side, 0, 0.040],
      [SPAN * side, 0.010, 0.012],
      [SPAN * side, 0.010, -0.078],
      [0.008 * side, 0, -0.062],
    ];
    for (const p of pts) pos.push(...p);
    uv.push(0, 1, 1, 1, 1, 0, 0, 0);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  wing(1); wing(-1);

  const wingsGeo = new THREE.BufferGeometry();
  wingsGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  wingsGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  wingsGeo.setIndex(idx);
  wingsGeo.computeVertexNormals();

  // the body: a slim capsule on the shoulder line, head toward +z, with two
  // pricked ear cones — UVs parked in the dark membrane so they read as fur
  const body = new THREE.CapsuleGeometry(0.011, 0.05, 3, 8);
  body.rotateX(Math.PI / 2);
  body.translate(0, -0.006, -0.006);
  const parts = [wingsGeo.toNonIndexed(), body.toNonIndexed()];
  for (const side of [1, -1]) {
    const ear = new THREE.ConeGeometry(0.0055, 0.020, 4);
    ear.rotateZ(-side * 0.5);
    ear.rotateX(-0.25);
    ear.translate(0.009 * side, 0.012, 0.020);
    parts.push(ear.toNonIndexed());
  }
  for (let i = 1; i < parts.length; i++) {
    const pUv = parts[i].attributes.uv;
    for (let k = 0; k < pUv.count; k++) pUv.setXY(k, 0.05, 0.5);
  }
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
    map: batWingTexture(),
    side: THREE.DoubleSide,
    transparent: true,
    alphaTest: 0.08,   // clip the crescent + finger scallops out of the card
    depthWrite: false, // so the clear corners never punch holes in the sky
    opacity: 1,
  });
  // double-sided + transparent renders back/front in two passes by default;
  // a near-black alpha-tested silhouette gains nothing from the second one,
  // and this keeps the whole colony at a single draw call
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
    ` + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      {
        // two continuous oscillators blended by aFold: the fast hawking
        // beat, and the wrapped-shut shroud of a bat hanging in the roost
        float fly = sin(uTime * (24.0 + aRate * 3.0) + aPhase) * (0.06 + 0.66 * uFlapAmp) + 0.12;
        float hang = 1.5 + sin(uTime * 1.7 + aPhase) * 0.05;
        float flap = mix(fly, hang, aFold);
        // the hand section beats deeper than the arm, so the tip whips
        float handK = 0.45 + 0.55 * smoothstep(0.02, 0.19, abs(transformed.x));
        transformed.y += abs(transformed.x) * sin(flap * handK);
        transformed.x *= cos(flap * handK);
      }`
    );
  };
  mat.customProgramCacheKey = () => 'bat-v2';

  return { geo, mat, folds, foldAttr, flapUniform };
}
