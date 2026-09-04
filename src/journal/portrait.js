// The journal's plates: a field sketch of each animal, drawn from its own
// mesh. The /components registry builds the creature in a small studio scene
// of its own, the island's renderer paints it once into an offscreen target,
// and a 2D pass turns the render into ink: the tones posterized into a few
// washes, a Sobel pass for the pen line, hatching in the shadows, all of it
// over transparency so the page's paper shows through. Nothing here is
// authored art, and the treatment forgives the low-poly edges a photograph
// would show off.
//
// Plates are drawn lazily, the first time a page is turned to, while the
// notebook is open and the player is parked: the one frame it costs is
// invisible there, which is what keeps this off the boot path and out of
// mid-game hitches. The registry itself is a dynamic import, so the main
// bundle never carries the viewer's props and dioramas.
//
// Seed-safe: the creature is built from a private stream hashed off its id,
// and the render never touches a seeded world stream.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { uniforms } from '../core/env.js';

const RENDER = 1024;  // the offscreen render, oversampled...
const PLATE = 512;    // ...and resolved down into the plate

// ink and washes
const INK = [44, 36, 32];

// a stable stream per registry id (djb2), so the same plate every session
function hashId(id) {
  let h = 5381;
  for (let i = 0; i < id.length; i++) h = ((h << 5) + h + id.charCodeAt(i)) >>> 0;
  return h;
}

const srgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);

// the render target reads back linear; build a 0..255 → 0..1 sRGB table once
const TO_SRGB = new Float32Array(256);
for (let i = 0; i < 256; i++) TO_SRGB[i] = srgb(i / 255);

export function buildPortraits(renderer) {
  let studio = null;
  let creatures = null;
  const cache = new Map();   // registry id → data URL
  const pending = new Map(); // registry id → promise
  let pixels = null;

  async function registry() {
    if (!creatures) {
      const mod = await import('../viewer/registry.js');
      creatures = mod.CREATURES;
    }
    return creatures;
  }

  function ensureStudio() {
    if (studio) return studio;
    const scene = new THREE.Scene();
    const stage = new THREE.Group();
    scene.add(stage);
    // the viewer's studio light, without the shadow: a plate wants form,
    // and the ink pass draws its own shadows
    const key = new THREE.DirectionalLight(0xfff1da, 2.4);
    key.position.set(4, 6, 3);
    const rim = new THREE.DirectionalLight(0xcfe4f2, 0.9);
    rim.position.set(-4, 3, -4);
    const hemi = new THREE.HemisphereLight(0xbfd9ea, 0xd9c9a3, 0.85);
    scene.add(key, rim, hemi);
    const camera = new THREE.PerspectiveCamera(34, 1, 0.01, 200);
    const rt = new THREE.WebGLRenderTarget(RENDER, RENDER, {
      depthBuffer: true, stencilBuffer: false, samples: 4,
    });
    studio = { scene, stage, camera, rt };
    return studio;
  }

  function frame(camera, object) {
    const box = new THREE.Box3().setFromObject(object);
    if (box.isEmpty()) return 1;
    const center = box.getCenter(new THREE.Vector3());
    const r = Math.max(box.getBoundingSphere(new THREE.Sphere()).radius, 0.05);
    // three-quarter view from the front right, a little above: the plate
    // angle of every field guide
    const dir = new THREE.Vector3(0.62, 0.30, 1).normalize();
    camera.position.copy(center).addScaledVector(dir, r * 2.55 + 0.08);
    camera.near = Math.max(r / 50, 0.004);
    camera.far = Math.max(200, r * 60);
    camera.lookAt(center);
    camera.updateProjectionMatrix();
    return r;
  }

  // the creature's own buffers go; shared species materials stay
  function dispose(object, shared) {
    object.traverse((o) => {
      if (!o.isMesh && !o.isPoints && !o.isLine) return;
      if (o.geometry) o.geometry.dispose();
      if (o.material && !shared) {
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          for (const k in m) {
            const v = m[k];
            if (v && v.isTexture && !(v.userData && v.userData.shared)) v.dispose();
          }
          m.dispose();
        }
      }
    });
  }

  function renderEntry(entry) {
    const st = ensureStudio();
    const rand = mulberry32(hashId(entry.id));
    const view = entry.build(rand);
    st.stage.add(view.object);
    // let the pose settle the way the viewer does before a screenshot
    const t0 = uniforms.uTime.value;
    for (let i = 0; i < 24; i++) view.tick(t0 + i * 0.1, 0.1);
    st.stage.updateMatrixWorld(true);
    frame(st.camera, view.focus ?? view.object);

    const prevTarget = renderer.getRenderTarget();
    const prevColor = new THREE.Color();
    renderer.getClearColor(prevColor);
    const prevAlpha = renderer.getClearAlpha();
    renderer.setRenderTarget(st.rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(st.scene, st.camera);
    pixels = pixels || new Uint8Array(RENDER * RENDER * 4);
    renderer.readRenderTargetPixels(st.rt, 0, 0, RENDER, RENDER, pixels);
    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(prevColor, prevAlpha);

    st.stage.remove(view.object);
    dispose(view.object, !!entry.shared);
    return ink(pixels);
  }

  // ---- the ink pass ----
  function ink(px) {
    // GL rows come back bottom-up: flip while lifting into an ImageData
    const big = document.createElement('canvas');
    big.width = RENDER; big.height = RENDER;
    const bctx = big.getContext('2d');
    const img = bctx.createImageData(RENDER, RENDER);
    const row = RENDER * 4;
    for (let y = 0; y < RENDER; y++) {
      img.data.set(px.subarray((RENDER - 1 - y) * row, (RENDER - y) * row), y * row);
    }
    bctx.putImageData(img, 0, 0);

    const c = document.createElement('canvas');
    c.width = PLATE; c.height = PLATE;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(big, 0, 0, PLATE, PLATE);
    const data = ctx.getImageData(0, 0, PLATE, PLATE);
    const d = data.data;
    const N = PLATE * PLATE;

    // luminance in sRGB and coverage, then the field the pen sees: the
    // animal's tones over white paper, so the silhouette is an edge too
    const L = new Float32Array(N), A = new Float32Array(N), F = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const r = TO_SRGB[d[i * 4]], g = TO_SRGB[d[i * 4 + 1]], b = TO_SRGB[d[i * 4 + 2]];
      const a = d[i * 4 + 3] / 255;
      const l = Math.min(1, (0.2126 * r + 0.7152 * g + 0.0722 * b) * 1.15);
      L[i] = l; A[i] = a; F[i] = l * a + (1 - a);
    }

    const grain = mulberry32(0x5eed);
    const W = PLATE;
    for (let y = 0; y < PLATE; y++) {
      for (let x = 0; x < PLATE; x++) {
        const i = y * W + x;
        const a = A[i];
        // Sobel on the paper field
        let e = 0;
        if (x > 0 && y > 0 && x < W - 1 && y < W - 1) {
          const gx = -F[i - W - 1] - 2 * F[i - 1] - F[i + W - 1] + F[i - W + 1] + 2 * F[i + 1] + F[i + W + 1];
          const gy = -F[i - W - 1] - 2 * F[i - W] - F[i - W + 1] + F[i + W - 1] + 2 * F[i + W] + F[i + W + 1];
          e = Math.min(1, Math.max(0, (Math.hypot(gx, gy) - 0.10) * 3.2));
        }
        // washes: four tones of ink, and hatching where the shadow deepens
        const l = L[i];
        let wash = l < 0.2 ? 0.86 : l < 0.38 ? 0.6 : l < 0.6 ? 0.34 : l < 0.82 ? 0.14 : 0.04;
        if (wash >= 0.6 && (x + y) % 5 === 0) wash += 0.18;
        if (wash >= 0.86 && (x - y) % 5 === 0) wash += 0.18;
        let ink = a * Math.min(1, wash * 0.8) + e * 0.9;
        ink *= 0.86 + grain() * 0.14; // pencil grain
        ink = Math.min(1, ink);
        d[i * 4] = INK[0]; d[i * 4 + 1] = INK[1]; d[i * 4 + 2] = INK[2];
        d[i * 4 + 3] = Math.round(ink * 255);
      }
    }
    ctx.putImageData(data, 0, 0);
    return c.toDataURL('image/png');
  }

  return {
    // the plate for a registry entry, as a data URL (null if unknown)
    draw(id) {
      if (cache.has(id)) return Promise.resolve(cache.get(id));
      if (pending.has(id)) return pending.get(id);
      const p = (async () => {
        const list = await registry();
        const entry = list.find((e) => e.id === id);
        if (!entry) return null;
        const url = renderEntry(entry);
        cache.set(id, url);
        return url;
      })().finally(() => pending.delete(id));
      pending.set(id, p);
      return p;
    },
    has: (id) => cache.has(id),
    forget: (id) => (id ? cache.delete(id) : cache.clear()),
  };
}
