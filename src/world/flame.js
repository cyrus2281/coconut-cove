// One burning thing, drawn: two crossed noise quads for the tongues (plus a
// smaller hot core), a pool of additive ember points moved on the CPU, and
// soft smoke sprites cycling upward. The campfires, the cave's hearth and the
// brand you carry are all this rig at different sizes; what makes each of
// them a FIRE — where it stands, what the rain does to it, whether it is lit
// at all — belongs to the caller, which hands `k` (0 out → 1 roaring) and the
// heart's world position to update() every frame.
//
// The flames group is positioned by the caller (its local origin is the
// heart), while the embers and smoke live in WORLD space and are never
// parented to anything that moves: a spark shed from a brand carried at a run
// has to hang in the air where it was shed, not ride along in the hand.
//
// Every rig shares one flame program and one ember program: the shader
// source is identical across sizes (size rides the uScale uniform), so a new
// fire never compiles anything.

import * as THREE from 'three';
import { uniforms } from '../core/env.js';
import { foamTexture, cloudTexture } from '../core/textures.js';

const FLAME_VERT = /* glsl */`
uniform float uTime;
uniform float uScale;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec3 p = position;
  // tongues lean and lick sideways more toward their tips
  p.x += sin(uTime * 9.0 + p.y * 5.0) * 0.05 * uv.y * uScale;
  p.z += sin(uTime * 7.3 + p.y * 4.0 + 1.7) * 0.04 * uv.y * uScale;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

const FLAME_FRAG = /* glsl */`
uniform float uTime;
uniform float uFireK;
uniform float uBase;
uniform sampler2D uNoise;
varying vec2 vUv;
void main() {
  if (uFireK <= 0.02) discard;
  vec2 uv = vUv;
  float n1 = texture2D(uNoise, vec2(uv.x * 1.7, uv.y * 1.1 - uTime * 0.55)).r;
  float n2 = texture2D(uNoise, vec2(uv.x * 2.9 + 0.37, uv.y * 2.1 - uTime * 0.93)).r;
  float m = n1 * 0.7 + n2 * 0.55;
  float xd = abs(uv.x - 0.5) * 2.0;
  // tongue mask: wide at the base, pinched and raggedy at the top; the hard
  // top fade keeps strong noise from spawning orphan wisps at the quad rim
  float flame = m * 1.45 - xd * (0.5 + uv.y * 1.7) - uv.y * 0.32 - 0.18;
  float topFade = 1.0 - smoothstep(0.55, 0.92, uv.y);
  // the base: a campfire's tongues come off a bed of logs, so its base is
  // the flat bottom of the quad (uBase 0). A brand's wrap a round head, so
  // its base is the head's own arc — lowest at the centre, climbing at the
  // sides — and the head sits inside the fire instead of under a flat line.
  float arc = uBase * 0.24 * (1.0 - sqrt(max(1.0 - xd * xd, 0.0)));
  float baseFade = smoothstep(arc - 0.02, arc + 0.07, uv.y);
  flame = clamp(flame * 1.7, 0.0, 1.0) * topFade * baseFade * uFireK;
  if (flame < 0.02) discard;
  vec3 col = mix(vec3(1.0, 0.23, 0.02), vec3(1.0, 0.88, 0.42), pow(flame, 1.7));
  gl_FragColor = vec4(col * flame * 2.4, flame);
}
`;

// scale: 1 is a campfire. embers/smoke: pool sizes (0 for none). slim: the
// tongues' width against their height — a campfire's come off a bed of logs
// (1), a brand's off a single charred head (about half). base: 0 for a flat
// base hidden in the logs, 1 for one that wraps a round head.
export function flameRig({
  scale = 1, embers: N_EMB = 42, smoke: N_SMOKE = 4, slim = 1, base = 0,
} = {}) {
  // ---- flames: two crossed quads + a smaller hot core ----
  const noiseTex = foamTexture();
  noiseTex.wrapS = noiseTex.wrapT = THREE.RepeatWrapping;
  const material = new THREE.ShaderMaterial({
    vertexShader: FLAME_VERT,
    fragmentShader: FLAME_FRAG,
    uniforms: {
      uTime: uniforms.uTime,
      uFireK: { value: 1 },
      uScale: { value: scale },
      uBase: { value: base },
      uNoise: { value: noiseTex },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const flames = new THREE.Group();
  const quad = (w, h, yaw) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w * scale * slim, h * scale, 1, 6), material);
    m.position.set(0, (h / 2 + 0.1) * scale, 0);
    m.rotation.y = yaw;
    flames.add(m);
  };
  quad(0.95, 1.25, 0);
  quad(0.95, 1.25, Math.PI / 2);
  quad(0.6, 0.85, Math.PI / 4);

  // ---- embers: a small pool of additive points, moved on the CPU ----
  const embGeo = new THREE.BufferGeometry();
  const embPos = new Float32Array(Math.max(N_EMB, 1) * 3);
  const embCol = new Float32Array(Math.max(N_EMB, 1) * 3);
  embGeo.setAttribute('position', new THREE.BufferAttribute(embPos, 3));
  embGeo.setAttribute('color', new THREE.BufferAttribute(embCol, 3));
  const emberList = [];
  for (let i = 0; i < N_EMB; i++) {
    emberList.push({ age: 1e9, life: 1, vx: 0, vy: 0, vz: 0, x: 0, y: -999, z: 0 });
    embPos[i * 3 + 1] = -999;
  }
  const embers = new THREE.Points(embGeo, new THREE.PointsMaterial({
    size: 2.6,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  }));
  embers.frustumCulled = false;
  embers.visible = N_EMB > 0;

  // ---- smoke: soft sprites cycling upward ----
  const smokes = new THREE.Group();
  const smokeList = [];
  if (N_SMOKE > 0) {
    const smokeTex = cloudTexture(73);
    for (let i = 0; i < N_SMOKE; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: smokeTex,
        color: 0x777777,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      }));
      sp.position.set(0, -999, 0);
      scaleSprite(sp, 0.5 * scale);
      smokes.add(sp);
      smokeList.push({ sprite: sp, age: i * 1.1, life: 4.2 });
    }
  }
  function scaleSprite(sp, s) { sp.scale.set(s, s, 1); }

  // k: 0 out → 1 roaring (drives the tongues, the spark rate, the smoke).
  // heart: the fire's world position (where sparks and smoke are born).
  // near: sparks are centimetres — the far fire keeps its flames and smoke but
  //   stops simulating and re-uploading two particle buffers a frame.
  // vel: the heart's own velocity (a carried brand): sparks are born moving
  //   with the hand and drag to a stop in the air, so they trail a runner.
  // ceil: rock overhead (the hearth): sparks die at it, smoke pools under it.
  // wind: how much of the island's wind reaches this fire (0 in a cave).
  // smokeGate: 0..1 on the smoke's opacity (a cold hearth must not smoke).
  function update(t, dt, k, heart, {
    near = true, vel = null, ceil = Infinity, wind = 1, smokeGate = 1,
  } = {}) {
    material.uniforms.uFireK.value = k;
    if (near && N_EMB > 0) updateEmbers(dt, k, heart, vel, ceil, wind);
    if (N_SMOKE > 0) updateSmoke(dt, k, heart, ceil, wind, smokeGate);
  }

  function updateEmbers(dt, k, heart, vel, ceil, wind) {
    const wdir = uniforms.uWindDir.value, windAmp = uniforms.uWindAmp.value * wind;
    const rise = 0.45 + 0.55 * scale;
    const drag = vel ? Math.max(1 - dt * 1.6, 0) : 1;
    for (const e of emberList) {
      e.age += dt;
      if (e.age > e.life) {
        if (k > 0.3 && Math.random() < 0.5) {
          e.age = 0;
          e.life = (0.9 + Math.random() * 1.4) * (0.6 + 0.4 * scale);
          e.x = heart.x + (Math.random() - 0.5) * 0.3 * scale;
          e.y = heart.y + (0.25 + Math.random() * 0.3) * scale;
          e.z = heart.z + (Math.random() - 0.5) * 0.3 * scale;
          e.vx = (Math.random() - 0.5) * 0.4;
          e.vy = (0.9 + Math.random() * 0.9) * rise;
          e.vz = (Math.random() - 0.5) * 0.4;
          if (vel) { e.vx += vel.x * 0.55; e.vz += vel.z * 0.55; }
        } else {
          continue;
        }
      }
      e.vx += wdir.x * windAmp * dt * 0.9 + (Math.random() - 0.5) * dt * 2.4;
      e.vz += wdir.y * windAmp * dt * 0.9 + (Math.random() - 0.5) * dt * 2.4;
      e.vx *= drag; e.vz *= drag;
      e.vy -= dt * 0.35; // embers slow as they cool
      e.x += e.vx * dt; e.y += e.vy * dt; e.z += e.vz * dt;
      if (e.y > ceil - 0.05) e.age = e.life; // met the rock
    }
    for (let i = 0; i < N_EMB; i++) {
      const e = emberList[i];
      const alive = e.age < e.life;
      embPos[i * 3] = e.x; embPos[i * 3 + 1] = e.y; embPos[i * 3 + 2] = e.z;
      const c = alive ? Math.pow(1 - e.age / e.life, 1.4) * k : 0;
      embCol[i * 3] = c; embCol[i * 3 + 1] = c * 0.42; embCol[i * 3 + 2] = c * 0.08;
    }
    embGeo.attributes.position.needsUpdate = true;
    embGeo.attributes.color.needsUpdate = true;
  }

  // smoke runs regardless of distance: a rising column off the other camp
  // is visible from across the bay in a way a spark never is
  function updateSmoke(dt, k, heart, ceil, wind, smokeGate) {
    const storm = uniforms.uStorm.value;
    const wdir = uniforms.uWindDir.value, windAmp = uniforms.uWindAmp.value * wind;
    // smoke: thicker while rain is quenching the fire
    const smokeK = (0.10 + (1 - k) * 0.16 + storm * 0.06 * wind) * smokeGate;
    const lid = ceil - 0.3 * scale;
    for (const s of smokeList) {
      s.age += dt;
      if (s.age > s.life) {
        s.age = 0;
        s.life = 3.6 + Math.random() * 1.6;
        s.sprite.position.set(heart.x, heart.y + 0.5 * scale, heart.z);
      }
      const u = s.age / s.life;
      const p = s.sprite.position;
      if (p.y < -500) p.set(heart.x, heart.y + 0.5 * scale, heart.z); // first breath
      p.y = Math.min(p.y + dt * (0.55 - u * 0.2) * (0.6 + 0.4 * scale), lid);
      p.x += wdir.x * windAmp * dt * 0.5;
      p.z += wdir.y * windAmp * dt * 0.5;
      scaleSprite(s.sprite, (0.5 + u * 2.4) * scale);
      s.sprite.material.opacity = Math.sin(Math.min(u, 1) * Math.PI) * smokeK;
    }
  }

  return { flames, embers, smokes, material, update };
}
