// The parrot as an asset: one instanced flier for the whole flock, built the
// way the butterfly is — a painted card of a bird whose wings beat in the
// vertex shader, so a hop across a canopy gap costs one draw call and no CPU
// animation at all.
//
// You never get to study one. They cross gaps between kapok crowns at eight
// metres a second, twelve metres over your head, and what registers is the
// shape and the colour: scarlet body, green wing flashing to blue at the
// tip, a long tail streaming behind. parrots.js owns the roost-to-roost
// brain and the calling.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { uniforms } from '../core/env.js';

export const PARROT_SPAN = 0.36; // one wing, root to tip

// ------------------------------------------------------------------ skin
// One small canvas holding both liveries: the left half is a wing, painted
// root-to-tip green → yellow-green → blue with a dark trailing edge; the
// right half is the scarlet body, paler down the breast, with a black face
// patch parked in the corner for the head and beak to sample.
function parrotTexture() {
  const S = 64;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');

  // wing: u 0 (root) → 0.5 (tip)
  const w = ctx.createLinearGradient(0, 0, S * 0.5, 0);
  w.addColorStop(0, '#2f7a24');
  w.addColorStop(0.42, '#4aa62c');
  w.addColorStop(0.7, '#7cc23a');
  w.addColorStop(0.88, '#2f6ec4');
  w.addColorStop(1, '#1d3f86');
  ctx.fillStyle = w;
  ctx.fillRect(0, 0, S * 0.5, S);
  // dark trailing edge (v → 1) and a lit leading edge
  const tr = ctx.createLinearGradient(0, 0, 0, S);
  tr.addColorStop(0, 'rgba(255,255,224,0.22)');
  tr.addColorStop(0.55, 'rgba(0,0,0,0)');
  tr.addColorStop(1, 'rgba(12,26,10,0.5)');
  ctx.fillStyle = tr;
  ctx.fillRect(0, 0, S * 0.5, S);
  // primaries: a few darker slots across the outer wing
  ctx.strokeStyle = 'rgba(14,32,12,0.35)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 5; i++) {
    const x = S * (0.3 + i * 0.04);
    ctx.beginPath();
    ctx.moveTo(x, S * 0.35);
    ctx.lineTo(x - 2, S);
    ctx.stroke();
  }

  // body: u 0.5 → 1, scarlet over a paler breast
  const b = ctx.createLinearGradient(0, 0, 0, S);
  b.addColorStop(0, '#d42418');
  b.addColorStop(0.5, '#e8442a');
  b.addColorStop(1, '#a51810');
  ctx.fillStyle = b;
  ctx.fillRect(S * 0.5, 0, S * 0.5, S);
  // the face patch the head samples, bottom-right corner
  ctx.fillStyle = '#efe4d4';
  ctx.fillRect(S * 0.8, S * 0.78, S * 0.2, S * 0.22);
  ctx.fillStyle = '#1b1512';
  ctx.fillRect(S * 0.9, S * 0.86, S * 0.1, S * 0.14);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

// Park a whole primitive on one spot of the canvas, addressed in canvas
// pixels-as-fractions (the texture is flipped on upload, so a canvas row is
// 1 - v). Everything below quotes the paint where it was painted.
function parkUv(geo, cx, cy) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, cx, 1 - cy);
  return geo;
}

// aWing tags which vertices the flap moves: 1 out on the wings, 0 on the
// body, so the beat never squashes the bird itself
function wingFlag(geo, k) {
  const n = geo.attributes.position.count;
  geo.setAttribute('aWing', new THREE.BufferAttribute(new Float32Array(n).fill(k), 1));
  return geo;
}

export function buildParrotFlock(count, rand) {
  const SPAN = PARROT_SPAN;

  // ---- the wings: one swept quad each, hinged on the body's centreline
  const pos = [], uv = [], idx = [];
  const wing = (side) => {
    const base = pos.length / 3;
    // A pointed wing, swept back to a single tip: root front, mid front,
    // tip, mid rear, root rear. The tips ride high — a flat card goes
    // edge-on and disappears, a card with dihedral still reads as a bird.
    const pts = [
      [0, 0, 0.055],
      [SPAN * 0.55 * side, 0.030, 0.010],
      [SPAN * side, 0.062, -0.100],
      [SPAN * 0.5 * side, 0.028, -0.135],
      [0, 0, -0.075],
    ];
    for (const p of pts) pos.push(...p);
    // u runs root → tip across the green-to-blue ramp, v leading → trailing
    uv.push(0.02, 0.92, 0.28, 0.90, 0.47, 0.5, 0.26, 0.1, 0.02, 0.05);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3,
      base, base + 3, base + 4);
  };
  wing(1); wing(-1);
  const wings = new THREE.BufferGeometry();
  wings.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  wings.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  wings.setIndex(idx);
  wings.computeVertexNormals();
  wingFlag(wings, 1);

  // ---- the bird: a tapered body, a round head with a hooked bill, and the
  // long macaw tail streaming behind
  const body = new THREE.CapsuleGeometry(0.036, 0.12, 4, 10);
  body.rotateX(Math.PI / 2);
  body.scale(0.9, 1, 1);
  parkUv(body, 0.72, 0.45);

  const head = new THREE.SphereGeometry(0.036, 10, 8);
  head.translate(0, 0.012, 0.108);
  parkUv(head, 0.72, 0.2);   // the red crown

  const bill = new THREE.ConeGeometry(0.018, 0.042, 7);
  bill.rotateX(Math.PI / 2 + 0.35);
  bill.translate(0, 0.002, 0.14);
  parkUv(bill, 0.95, 0.93);  // the dark hooked bill

  // tail: a long flat wedge, wide at the vent and tapering to a point
  const tailPos = [
    -0.030, 0, -0.09, 0.030, 0, -0.09,
    0.012, -0.022, -0.30, -0.012, -0.022, -0.30,
  ];
  const tail = new THREE.BufferGeometry();
  tail.setAttribute('position', new THREE.Float32BufferAttribute(tailPos, 3));
  tail.setAttribute('uv', new THREE.Float32BufferAttribute(
    [0.55, 0.2, 0.68, 0.2, 0.68, 0.9, 0.55, 0.9], 2));
  tail.setIndex([0, 1, 2, 0, 2, 3]);
  tail.computeVertexNormals();

  for (const g of [body, head, bill, tail]) wingFlag(g, 0);

  const geo = mergeGeometries(
    [wings, body, head, bill, tail].map((g) => g.toNonIndexed()));

  // per-instance beat phase, beat-rate jitter, and the flap amplitude the
  // brain eases (1 crossing a gap, ~0 folded in the crown)
  const phases = new Float32Array(count), rates = new Float32Array(count);
  const flaps = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    phases[i] = rand() * Math.PI * 2;
    rates[i] = rand() * 4;
  }
  geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
  geo.setAttribute('aRate', new THREE.InstancedBufferAttribute(rates, 1));
  const flapAttr = new THREE.InstancedBufferAttribute(flaps, 1);
  flapAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aFlap', flapAttr);

  const mat = new THREE.MeshStandardMaterial({
    map: parrotTexture(),
    side: THREE.DoubleSide,
    roughness: 0.72,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.vertexShader = `
      uniform float uTime;
      attribute float aPhase;
      attribute float aRate;
      attribute float aFlap;
      attribute float aWing;
    ` + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      {
        // the beat: deep and fast crossing a gap, a folded droop at rest.
        // Only the wing vertices move, so the body keeps its shape.
        float beat = sin(uTime * (13.0 + aRate) + aPhase) * (0.15 + 0.95 * aFlap);
        float fold = mix(0.95, 0.16, aFlap); // wings tucked when perched
        float a = (beat - fold) * aWing;
        transformed.y += abs(transformed.x) * sin(a);
        transformed.x *= cos(a);
      }`
    );
  };
  mat.customProgramCacheKey = () => 'parrot-v1';

  return { geo, mat, flaps, flapAttr };
}
