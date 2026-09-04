// The brand you carry: a burning stick pulled from a fire (E at a campfire,
// or at the cave's hearth once it is lit), drawn as flame.js's shared rig at
// a hand's scale and held out ahead and to the right of the eye. Heat is the
// whole of its state, 0 (out) to 1 (fresh): it burns down on its own over two
// thirds of a day, the rain beats it down and drains it wherever nothing is
// overhead, spray in the swash sheet costs it, and water past the knee (or a
// swim) snuffs it outright with a hiss. Its sparks are born moving with the
// hand and hang in the air behind you as you run.
//
// Inside the cave the flame tip feeds the rock material's second warm slot,
// so the baked dark breathes back around you with no light in the scene —
// which is the cave's contract: a light would recompile every material on
// the island. At the cave's cold ring, E lights the hearth.
//
// Session-lifetime, like the weather: built once in boot(), it reads the
// live island through a getter and is dropped (heat 0) when the island is
// regrown. It draws no seeded rand() — everything here is Math.random() or
// the player — so it can never disturb another system's stream.

import * as THREE from 'three';
import { uniforms, DAY_CYCLE_SECONDS } from '../core/env.js';
import { barkTexture, huskTexture } from '../core/textures.js';
import { standHeight, waterLevelAt, caveCeil } from './island.js';
import { runupNow } from './swash.js';
import { flameRig } from './flame.js';
import { promptRow, onTouchUI } from '../promptpill.js';
import { EYE } from '../player.js';

const REACH = 2.3;      // how close to a fire E reaches
const BURN = DAY_CYCLE_SECONDS * 2 / 3; // world seconds a fresh brand lasts: two thirds of a day
const KNEE = 0.55;      // water this deep over the ground puts it out
const SHAFT = 0.44;     // the driftwood shaft, hand to the head's foot
const HEAD_H = 0.13;    // the wrapped head, and how far it stands above the shaft
const STICK = SHAFT + HEAD_H - 0.02; // hand to the top of the head
const LEAN = 0.62;      // how far the stick leans ahead of the hand (rad)
// where the hand holds it, from the eye: ahead, right, and below. Low enough
// that the flame sits in the lower third of the view rather than on the
// horizon, where it would fight everything you look at.
const HOLD = { fwd: 0.66, right: 0.40, down: 0.64 };
const LAMP_REACH = 22;  // how far the borrowed point light reaches from the hand

export function buildTorch(player, audio, getWorld) {
  const root = new THREE.Group();
  root.name = 'torch';

  // ---- the torch: a driftwood shaft, a head of coconut fibre bound on with
  // cord, and a charred cap the flame comes off ----
  const hand = new THREE.Group(); // the hand: sprung toward where it should be
  hand.rotation.order = 'YXZ';
  // the shaft tapers toward the hand and is not quite round: a branch, not a
  // dowel (Math.random — this is a session prop, no seed stream is touched)
  const shaftGeo = new THREE.CylinderGeometry(0.019, 0.015, SHAFT, 9, 5);
  {
    const pa = shaftGeo.attributes.position;
    for (let i = 0; i < pa.count; i++) {
      const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
      const a = Math.atan2(z, x);
      const r = 1 + 0.09 * Math.sin(a * 3 + y * 7) + 0.05 * Math.sin(a * 5 - y * 11);
      pa.setXYZ(i, x * r + Math.sin(y * 6) * 0.004, y, z * r + Math.cos(y * 5) * 0.004);
    }
    shaftGeo.computeVertexNormals();
  }
  shaftGeo.translate(0, SHAFT / 2, 0);
  const shaft = new THREE.Mesh(shaftGeo, new THREE.MeshStandardMaterial({
    map: barkTexture(true), roughness: 0.95, color: 0x6b5a49,
  }));
  shaft.receiveShadow = true; // same program as the fires' logs
  // the head: a bundle of husk fibre, fatter than the shaft, charred toward
  // the top where the fire has been at it
  const headGeo = new THREE.CylinderGeometry(0.030, 0.036, HEAD_H, 10, 3, true);
  {
    const pa = headGeo.attributes.position;
    const col = new Float32Array(pa.count * 3);
    for (let i = 0; i < pa.count; i++) {
      const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
      const a = Math.atan2(z, x);
      const r = 1 + 0.08 * Math.sin(a * 4 + y * 30) + 0.04 * Math.sin(a * 7);
      pa.setXYZ(i, x * r, y, z * r);
      // vertex colour: husk brown at the foot, burnt black at the crown
      const u = (y / HEAD_H + 0.5);
      const burn = THREE.MathUtils.smoothstep(u, 0.35, 1.0);
      col[i * 3] = 1 - burn * 0.82; col[i * 3 + 1] = 1 - burn * 0.86; col[i * 3 + 2] = 1 - burn * 0.88;
    }
    headGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    headGeo.computeVertexNormals();
  }
  headGeo.translate(0, SHAFT - 0.02 + HEAD_H / 2, 0);
  const head = new THREE.Mesh(headGeo, new THREE.MeshStandardMaterial({
    map: huskTexture(), color: 0x8a6a48, roughness: 1.0, vertexColors: true,
  }));
  head.receiveShadow = true;
  // the cap: the burning crown, a shallow dome of char that glows with the fire
  const headMat = new THREE.MeshStandardMaterial({
    color: 0x1a1412, roughness: 1.0, emissive: 0xff5a10, emissiveIntensity: 0,
  });
  const capGeo = new THREE.SphereGeometry(0.031, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2);
  capGeo.scale(1, 0.55, 1);
  capGeo.translate(0, STICK - 0.004, 0);
  const cap = new THREE.Mesh(capGeo, headMat);
  // three turns of cord binding the bundle to the shaft
  const cordMat = new THREE.MeshStandardMaterial({ color: 0x4a3a2a, roughness: 0.9 });
  const cords = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const g = new THREE.TorusGeometry(0.036 - i * 0.0015, 0.0035, 6, 18);
    g.rotateX(Math.PI / 2);
    g.rotateZ((i - 1) * 0.12);
    g.translate(0, SHAFT + 0.005 + i * 0.026, 0);
    cords.add(new THREE.Mesh(g, cordMat));
  }
  hand.add(shaft, head, cap, cords);

  // ---- the flame: the shared rig at a hand's scale, no smoke in your face ----
  const rig = flameRig({ scale: 0.30, embers: 16, smoke: 0, slim: 0.68, base: 0.7 });
  rig.flames.rotation.order = 'YXZ';
  root.add(hand, rig.flames, rig.embers);
  root.visible = false;

  // ---- state ----
  let heat = 0;   // 0 out → 1 fresh
  let k = 0;      // drawn flame: heat shaped, beaten down by rain, flickering
  let wetK = 0;   // rain reaching the brand, smoothed
  let yawS = 0;   // the hand's yaw, lagging the eye's
  let lamp = null; // { fire, light }: the campfire whose point light is in hand
  const target = new THREE.Vector3();
  const tip = new THREE.Vector3();   // the charred head, world space
  const heart = new THREE.Vector3(); // the flame's heart: sunk into the head
  const vel = new THREE.Vector3();   // the tip's velocity (for the sparks)
  const lastTip = new THREE.Vector3();
  const _f = new THREE.Vector3(), _r = new THREE.Vector3();
  let touch = false;

  // the ear's fire entry: in your hand, so while it burns it is the one heard
  const fireEntry = { pos: tip, where: 'hand', fireK: () => k * 0.55 };
  if (audio && audio.attachBrand) audio.attachBrand(fireEntry);

  // ---- the prompt pill: keycap hint on desktop, tap target on touch ----
  const row = promptRow('torchHint');
  const pill = row.pill({ tap: () => tryInteract() });

  // every fire on the island the brand can be taken from or put back into
  // (and the cave's hearth, which starts cold)
  function fires() {
    const w = getWorld();
    if (!w || !w.campfire) return [];
    const list = w.campfire.fires.slice();
    if (w.cave && w.cave.hearth) list.push(w.cave.hearth);
    return list;
  }
  function nearestFire() {
    let best = null, bd = Infinity;
    for (const f of fires()) {
      const d = Math.hypot(f.pos.x - player.pos.x, f.pos.z - player.pos.z);
      if (d < bd) { bd = d; best = f; }
    }
    return best ? { fire: best, d: bd } : null;
  }
  const cold = (f) => f.where === 'cave' && !f.lit();

  // E at a fire: take a brand, or put the one you carry back. At the cold
  // hearth with a brand in hand: light it. A fire beaten down to embers has
  // nothing to give. Returns true when the key was used.
  function tryInteract() {
    if (!player.enabled || player.resting || player.swimming) return false;
    const n = nearestFire();
    if (!n || n.d > REACH) return false;
    if (cold(n.fire)) {
      if (heat <= 0) return false;
      n.fire.light();
      return true;
    }
    if (heat > 0) { out(false); return true; }
    if (n.fire.fireK() < 0.3) return false;
    heat = 1;
    wetK = 0;
    return true;
  }

  function out(hissing) {
    if (hissing && heat > 0 && audio) audio.hiss(Math.min(0.4 + heat, 1));
    heat = 0;
    k = 0;
    giveBack();
  }

  // ---- the lamp: a campfire's point light, borrowed ----
  // The scene has exactly the lights it booted with (a new one recompiles
  // every material), so the brand lights the world with the point light of
  // whichever campfire is FARTHEST from you: the two stand an island apart,
  // so that one is always far past its own 16m reach, and its lamp is not
  // missed. Crossing the midpoint hands the lamp from one fire to the other
  // in the same place at the same brightness, so nothing is seen to swap.
  function borrow(w) {
    let far = null, fd = -1;
    for (const f of w.campfire.fires) {
      const d = Math.hypot(f.pos.x - player.pos.x, f.pos.z - player.pos.z);
      if (d > fd) { fd = d; far = f; }
    }
    if (!far || fd < 40) { giveBack(); return null; }
    if (lamp && lamp.fire !== far) giveBack();
    if (!lamp) lamp = { fire: far, light: far.lend() };
    return lamp.light;
  }
  function giveBack() {
    if (!lamp) return;
    lamp.fire.reclaim();
    lamp = null;
  }

  function update(t, dt) {
    const p = player;
    const w = getWorld();
    touch = onTouchUI();
    row.lift(touch);

    // ---- the prompt ----
    if (p.enabled && !p.resting && !p.swimming) {
      const n = nearestFire();
      let text = '';
      if (n && n.d <= REACH) {
        if (cold(n.fire)) text = heat > 0 ? 'light the hearth' : '';
        else if (heat > 0) text = 'put the brand back';
        else if (n.fire.fireK() >= 0.3) text = 'take a brand';
      }
      pill.set(touch ? text : 'E  ' + text, !!text);
    } else {
      pill.hide();
    }

    // ---- lying down or swimming: it is set down, or it is in the sea ----
    if (heat > 0 && p.resting) out(false);
    if (heat > 0 && (p.swimming || p.submerged)) out(true);

    if (heat <= 0) {
      root.visible = false;
      giveBack();
      if (w && w.cave) w.cave.setWarm(0, -999, 0, 0);
      return;
    }

    // ---- the water underfoot ----
    const feet = p.pos.y - EYE;
    const ground = standHeight(p.pos.x, p.pos.z, feet);
    const still = waterLevelAt(p.pos.x, p.pos.z);
    if (still - ground > KNEE) { out(true); root.visible = false; return; }
    if (p.grounded) {
      // spray: standing in the swash sheet as it runs past
      const tide = uniforms.uTide.value;
      const rel = ground - tide;
      if (rel > -0.6 && rel < runupNow(Math.atan2(p.pos.z, p.pos.x), uniforms.uTime.value)) {
        heat -= dt * 0.28;
      }
    }

    // ---- the rain, wherever nothing is overhead ----
    const rain = caveCeil(p.pos.x, p.pos.z, feet) === Infinity ? uniforms.uRain.value : 0;
    wetK += (rain - wetK) * Math.min(dt * 0.8, 1);
    heat -= dt * wetK * 0.05;

    // ---- and its own life ----
    heat -= dt / BURN;
    if (heat <= 0) { out(wetK > 0.3); root.visible = false; return; }

    // ---- the drawn flame: steady most of its life, guttering at the end ----
    const shape = Math.min(1, heat * 6) * (0.6 + 0.4 * Math.min(heat * 1.6, 1));
    const fl = 0.78 + 0.22 * Math.sin(t * 11.3 + Math.sin(t * 7.1) * 2.2)
      + 0.08 * Math.sin(t * 23.7);
    k = shape * (1 - wetK * 0.8) * fl;
    headMat.emissiveIntensity = k * 0.5;

    // ---- where the hand is ----
    // forward (-sy, 0, -cy) and right (cy, 0, -sy) of the eye; the hand
    // follows the gaze a little, so looking down brings the flame up into view
    const sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
    const pk = THREE.MathUtils.clamp(p.pitch, -0.9, 0.9) * 0.55;
    _f.set(-sy * Math.cos(pk), Math.sin(pk), -cy * Math.cos(pk));
    _r.set(cy, 0, -sy);
    target.set(p.pos.x, p.pos.y + p.bob - HOLD.down, p.pos.z)
      .addScaledVector(_f, HOLD.fwd).addScaledVector(_r, HOLD.right);
    const wasOut = !root.visible;
    if (wasOut) { hand.position.copy(target); yawS = p.yaw; }
    const spring = 1 - Math.exp(-dt * 14);
    hand.position.lerp(target, spring);
    let dyaw = p.yaw - yawS;
    dyaw -= Math.round(dyaw / (Math.PI * 2)) * Math.PI * 2;
    yawS += dyaw * (1 - Math.exp(-dt * 12));
    hand.rotation.set(-LEAN, yawS, 0.12); // leans ahead, a touch outward
    hand.updateMatrixWorld(true);
    tip.set(0, STICK, 0).applyMatrix4(hand.matrixWorld);
    // the flame grows out of the head, not off its top: its heart is sunk a
    // little way down the stick, and it leans part of the way with it (fire
    // rises, but the tongues come off the wood at the wood's angle)
    heart.set(0, STICK - 0.05, 0).applyMatrix4(hand.matrixWorld);
    rig.flames.position.copy(heart);
    rig.flames.rotation.set(-LEAN * 0.4, yawS, 0.12 * 0.4);
    if (wasOut) lastTip.copy(tip);
    vel.subVectors(tip, lastTip).divideScalar(Math.max(dt, 1e-3));
    lastTip.copy(tip);
    root.visible = true;

    rig.update(t, dt, k, tip, { vel });

    // ---- the light on the rock: warm slot 1, zero included ----
    if (w && w.cave) w.cave.setWarm(tip.x, tip.y + 0.12, tip.z, k * 1.0);

    // ---- and on everything else: the borrowed lamp, brighter as night falls
    // (the campfires' own curve) — a hand's fire, so less than a bed of logs
    const light = w && w.campfire ? borrow(w) : null;
    if (light) {
      light.position.set(tip.x, tip.y + 0.08, tip.z);
      light.distance = LAMP_REACH;
      light.intensity = k * (2.0 + uniforms.uNightF.value * 9.0);
    }
  }

  return {
    group: root,
    update,
    tryInteract,
    // the island is being regrown: the fire stays on the old one
    drop() { out(false); root.visible = false; },
    fireEntry,
    lit: () => heat > 0,
    heat: () => heat,
    // tooling: light or quench it from anywhere (__beach.brand)
    set(h) { heat = THREE.MathUtils.clamp(h, 0, 1); if (heat <= 0) out(false); },
    state: () => ({ heat: +heat.toFixed(3), k: +k.toFixed(3), wet: +wetK.toFixed(3),
      tip: [+tip.x.toFixed(2), +tip.y.toFixed(2), +tip.z.toFixed(2)] }),
  };
}
