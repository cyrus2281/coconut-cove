// The cave cricket: the thing you notice second, after the bats. A humped
// amber body the size of a thumbnail, hind legs folded up over its own back
// like a drawn bow, and antennae twice its own length that it waves at the
// dark because there is nothing to see with. Dozens of them sit on the walls
// where the drips keep the rock damp, and when something walks past they all
// go off at once in different directions.
//
// One instanced geometry for the whole colony: body, legs and both antennae
// are merged, so a wall of forty is a single draw call. The antennae sweep in
// the vertex shader off a per-instance phase, the same trick the butterfly
// wings and the bat membrane use — nothing about a cricket's pose has to come
// back to the CPU except where it is and which way it faces.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { uniforms } from '../core/env.js';
import { tube } from './crab.js';

export const CRICKET_LEN = 0.026; // body, metres

// aWave = (how much this vertex belongs to an antenna, how far along it)
function waveAttr(geo, weight, chord) {
  const n = geo.attributes.position.count;
  const a = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { a[i * 2] = weight; a[i * 2 + 1] = chord; }
  geo.setAttribute('aWave', new THREE.Float32BufferAttribute(a, 2));
  return geo;
}

export function buildCricketMesh(count, rand) {
  const L = CRICKET_LEN;
  const parts = [];

  // the body: a high-backed hump, head low and forward (+z is forward)
  {
    const g = new THREE.SphereGeometry(L * 0.42, 9, 7);
    g.scale(0.72, 0.92, 1.35);
    g.translate(0, L * 0.40, -L * 0.06);
    parts.push(waveAttr(g.toNonIndexed(), 0, 0));
  }
  {
    // the head, tucked under the hump
    const g = new THREE.SphereGeometry(L * 0.22, 8, 6);
    g.scale(0.9, 0.85, 1.0);
    g.translate(0, L * 0.30, L * 0.42);
    parts.push(waveAttr(g.toNonIndexed(), 0, 0));
  }

  // six legs. The front two pairs are thin and splayed; the hind pair folds
  // up over the back, which is the whole silhouette of a cricket.
  for (const side of [1, -1]) {
    const rig = [
      [L * 0.20, L * 0.34, L * 0.26, L * 0.42, L * 0.34, L * 0.05],  // fore
      [L * 0.22, L * 0.32, L * 0.02, L * 0.46, L * 0.30, -L * 0.12], // mid
    ];
    for (const [hx, hy, hz, kx, ky, kz] of rig) {
      parts.push(waveAttr(tube(hx * side, hy, hz, kx * side, ky, kz,
        L * 0.045, L * 0.030, 4).toNonIndexed(), 0, 0));
      parts.push(waveAttr(tube(kx * side, ky, kz, kx * side * 1.15, L * 0.02, kz - L * 0.10,
        L * 0.030, L * 0.016, 4).toNonIndexed(), 0, 0));
    }
    // the hind leg: femur up and back over the hump, tibia down to the rock
    const fx = L * 0.20 * side, fy = L * 0.30, fz = -L * 0.26;
    const jx = L * 0.30 * side, jy = L * 0.82, jz = -L * 0.62;
    parts.push(waveAttr(tube(fx, fy, fz, jx, jy, jz, L * 0.085, L * 0.045, 5).toNonIndexed(), 0, 0));
    parts.push(waveAttr(tube(jx, jy, jz, L * 0.34 * side, L * 0.02, -L * 0.30,
      L * 0.040, L * 0.018, 4).toNonIndexed(), 0, 0));
  }

  // the antennae: long, fine, and the only sense organ that matters. Built as
  // a chain of segments so the vertex sweep can bend rather than shear them.
  for (const side of [1, -1]) {
    const SEG = 6;
    const total = L * 2.4;
    let x = L * 0.06 * side, y = L * 0.36, z = L * 0.50;
    for (let i = 0; i < SEG; i++) {
      const t0 = i / SEG, t1 = (i + 1) / SEG;
      const spread = 0.30 + t1 * 0.55;
      const nx = L * 0.06 * side + Math.sin(spread) * total * t1 * side;
      const ny = L * 0.36 + total * t1 * 0.22;
      const nz = L * 0.50 + Math.cos(spread) * total * t1;
      const r0 = L * 0.026 * (1 - t0 * 0.75);
      const r1 = L * 0.026 * (1 - t1 * 0.75);
      const g = tube(x, y, z, nx, ny, nz, r0, r1, 4).toNonIndexed();
      // weight 1 = the sweep owns it; chord = how far out along the antenna
      const n = g.attributes.position.count;
      const a = new Float32Array(n * 2);
      for (let k = 0; k < n; k++) { a[k * 2] = 1; a[k * 2 + 1] = (t0 + t1) * 0.5; }
      g.setAttribute('aWave', new THREE.Float32BufferAttribute(a, 2));
      parts.push(g);
      x = nx; y = ny; z = nz;
    }
  }

  const geo = mergeGeometries(parts);

  const phases = new Float32Array(count), rates = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    phases[i] = rand() * Math.PI * 2;
    rates[i] = 0.7 + rand() * 1.1;
  }
  geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
  geo.setAttribute('aRate', new THREE.InstancedBufferAttribute(rates, 1));

  const mat = new THREE.MeshStandardMaterial({
    color: 0xb08a5a,
    roughness: 0.42,
    metalness: 0,
    vertexColors: false,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.vertexShader = `
      uniform float uTime;
      attribute float aPhase;
      attribute float aRate;
      attribute vec2 aWave; // x: antenna weight, y: distance out along it
    ` + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      {
        // the antennae sweep, and the far end sweeps furthest — a cricket in
        // the dark never stops asking the air what is in front of it
        float w = aWave.x * aWave.y * aWave.y;
        float s = sin(uTime * (1.6 + aRate) + aPhase);
        float c = cos(uTime * (1.1 + aRate * 0.7) + aPhase * 1.7);
        transformed.x += s * w * ${(CRICKET_LEN * 1.5).toFixed(4)};
        transformed.y += c * w * ${(CRICKET_LEN * 0.6).toFixed(4)};
      }`
    );
  };
  mat.customProgramCacheKey = () => 'cove-cricket-v1';

  return { geo, mat };
}
