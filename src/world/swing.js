// The grandmother fig's rope swing, and what it is like to ride one.
//
// swingRig() is the hardware: two ropes and a plank seat, built in the frame
// of the limb they hang from so the whole assembly can be rocked about it.
// swingMotion() is the physics: one honest damped pendulum, driven either by
// a rider's lean or, with nobody aboard, by the wind. rideSwing() is the
// ride: E to sit, W/S to pump, space to let go and fly.
//
// The arc runs tangential to the limb (the two ropes are tied to the branch
// a plank's width apart, the way you would actually tie them), so however
// long the rope came out it always sweeps clear of the grandmother's trunk.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';
import { uniforms } from '../core/env.js';
import { islandHeight } from './island.js';
import { barkTexture } from '../core/textures.js';
import { MeshData, windify } from './palms.js';
import { GRAVITY, EYE } from '../player.js';
import { promptRow, onTouchUI } from '../promptpill.js';

// ---- the rig ----
const ROPE_R = 0.016;    // rope thickness
const ROPE_GAP = 0.28;   // half the spacing of the two ropes along the limb
const ROPE_SEGS = 6;
const SEAT_HALF = 0.42, SEAT_DEEP = 0.15, SEAT_THICK = 0.05;

// ---- the ride ----
const THETA_MAX = 1.32;  // ~76°: the rope stays a rope, it never wraps the limb
const PUMP_ARM = 0.85;   // metres of body shift a lean is worth (long ropes pump harder)
const DAMP_RIDDEN = 0.12;
const DAMP_EMPTY = 0.50; // nobody pumping: an abandoned arc dies out
const SIT_EYE = 0.78;    // eye above the plank, sitting
const LOW_AMP = 0.22;    // below this arc you can step off
const GRACE = 0.55;      // seconds after mounting before a key can tip you out
const PUSH = 1.9;        // shove off the seat, along the way you were going
const STAND = 0.8;       // ...and the bit of it that is straight up
const BODY_TILT = 0.30;  // how much of the arc the rider's spine takes
const ROLL = 0.03;       // and the horizon's lean into the motion

const _v = new THREE.Vector3();

export function swingRig({ pivot, out, drop }) {
  const rand = mulberry32(subSeed('figSwing'));
  const group = new THREE.Group();
  group.name = 'figSwing';
  const L = drop;

  // Which way the arc runs: across the limb, either way round. Take the way
  // whose ground falls off, for the longer flight and the softer landing.
  const perp = new THREE.Vector3(out.z, 0, -out.x);
  const groundOut = (s) => islandHeight(pivot.x + perp.x * s * L * 1.3, pivot.z + perp.z * s * L * 1.3);
  const dir = groundOut(1) <= groundOut(-1) ? perp.clone() : perp.clone().negate();
  // local +X is the line the two ropes hang from; rocking about it swings
  // the seat along ±dir
  const axis = new THREE.Vector3(-dir.z, 0, dir.x);
  const yaw = Math.atan2(dir.x, -dir.z);
  // stepping off means stepping out of the arc, on the side away from the trunk
  const offDir = axis.dot(out) >= 0 ? axis.clone() : axis.clone().negate();

  const arm = new THREE.Group();
  arm.position.copy(pivot);
  arm.rotation.order = 'YXZ'; // yaw the frame, then rock about its X
  arm.rotation.y = -yaw;
  group.add(arm);

  // one rope came out a centimetre longer than the other, so the plank has
  // hung a hair off level ever since
  const list = (rand() - 0.5) * 0.02;

  const ropes = new MeshData();
  for (const side of [-1, 1]) {
    const x = side * ROPE_GAP;
    const len = L - 0.02 - side * list;
    let prev = null;
    for (let i = 0; i <= ROPE_SEGS; i++) {
      const t = i / ROPE_SEGS;
      const y = -len * t;
      const ring = [];
      // the ropes only shiver on the wind now: the arc is the pivot's job
      const flex = 0.02 + t * 0.06;
      for (let k = 0; k <= 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        ring.push(ropes.vert(
          _v.set(x + Math.cos(a) * ROPE_R, y, Math.sin(a) * ROPE_R),
          k / 5, t * 4, [0.72, 0.62, 0.45], flex, 1.7));
      }
      if (prev) for (let k = 0; k < 5; k++) ropes.quad(prev[k], prev[k + 1], ring[k], ring[k + 1]);
      prev = ring;
    }
  }

  // plank seat, hung from the ropes and free to tip under a rider
  const seat = new THREE.Group();
  seat.position.y = -L;
  seat.rotation.z = list / ROPE_GAP;
  const plank = new MeshData();
  const corners = [
    [-SEAT_HALF, -SEAT_DEEP], [SEAT_HALF, -SEAT_DEEP],
    [-SEAT_HALF, SEAT_DEEP], [SEAT_HALF, SEAT_DEEP],
  ];
  const cv = corners.map(([x, z], i) =>
    plank.vert(_v.set(x, 0, z), i % 2, Math.floor(i / 2), [0.65, 0.5, 0.34], 0.05, 1.7));
  plank.quad(cv[0], cv[1], cv[2], cv[3]);
  const cvB = corners.map(([x, z], i) =>
    plank.vert(_v.set(x, -SEAT_THICK, z), i % 2, Math.floor(i / 2), [0.5, 0.38, 0.26], 0.05, 1.7));
  plank.quad(cvB[1], cvB[0], cvB[3], cvB[2]);

  const mat = windify(new THREE.MeshStandardMaterial({
    map: barkTexture(true),
    roughness: 0.95,
    vertexColors: true,
  }), 'swing');
  const ropeMesh = new THREE.Mesh(ropes.build(), mat);
  const plankMesh = new THREE.Mesh(plank.build(), mat);
  for (const m of [ropeMesh, plankMesh]) {
    m.castShadow = true;
    m.receiveShadow = true;
  }
  arm.add(ropeMesh);
  seat.add(plankMesh);
  arm.add(seat);

  let reach = L;
  // One frame of the swing: the angle off vertical, and how the rope and the
  // plank answer to whoever is sitting on it.
  function setPose({ theta = 0, load = 0, lean = 0, omega = 0 } = {}) {
    // a loaded rope stretches, hardest at the bottom of the arc where weight
    // and swing pull down the same line
    const pull = Math.cos(theta) + (omega * omega * L) / GRAVITY;
    const stretch = 1 + load * 0.011 * Math.max(pull, 0);
    reach = L * stretch;
    arm.rotation.x = theta;
    ropeMesh.scale.y = stretch;
    seat.position.y = -reach;
    // the plank tips into the lean, and lags a beat behind the arc
    seat.rotation.x = -load * (lean * 0.13 + omega * 0.03);
    return reach;
  }
  setPose();

  return {
    group, arm, seat, setPose,
    P: pivot.clone(), dir, axis, offDir, L,
    phase: rand() * Math.PI * 2,
    get reach() { return reach; },
  };
}

// The pendulum: one angle off vertical, one angular velocity, and the three
// things that push on it. Gravity and drag are honest; the third is either
// the rider's lean or the wind on an empty seat.
export function swingMotion(L, phase = 0) {
  const gL = GRAVITY / L;
  const pump = (GRAVITY * PUMP_ARM) / (L * L); // a lean is worth less on a long rope
  return {
    theta: 0,
    omega: 0,
    L,
    w0: Math.sqrt(gL),
    // the arc this swing is carrying, whichever part of it is speed
    get amp() { return Math.hypot(this.theta, this.omega / this.w0); },
    // signed speed of the seat along its arc
    get speed() { return this.omega * L; },

    step(dt, { t = 0, lean = 0, ridden = false } = {}) {
      // The lean is a torque, so the work it does is its sign against the way
      // you are already going: lean with the swing and the arc grows, lean
      // against it and the arc dies. Amplitude comes from rhythm, not from
      // holding a key down, and from a standstill either lean just shoves the
      // seat off its mark. (A mistimed lean costs a shade less than a timed
      // one pays, which is the one kindness in here.)
      const timed = lean * this.omega >= 0;
      // ...and no amount of pumping takes the rope up over the limb
      const room = 1 - THREE.MathUtils.smoothstep(Math.abs(this.theta), THETA_MAX - 0.3, THETA_MAX);
      const lift = ridden ? lean * pump * (timed ? 1 : 0.8) * room : 0;
      // the wind walks an empty seat about; a loaded one hardly notices it
      const w = uniforms.uWindAmp.value;
      const gust = (0.04 + w * 0.12) * (ridden ? 0.15 : 1)
        * (Math.sin(t * 0.8 + phase) + 0.4 * Math.sin(t * 1.73 + phase * 1.6));
      const damp = ridden ? DAMP_RIDDEN : DAMP_EMPTY;

      const n = Math.max(1, Math.ceil(dt * 120));
      const h = dt / n;
      for (let i = 0; i < n; i++) {
        this.omega += (-gL * Math.sin(this.theta) - damp * this.omega + lift + gust) * h;
        this.theta += this.omega * h;
      }
      if (Math.abs(this.theta) > THETA_MAX) {
        this.theta = Math.sign(this.theta) * THETA_MAX;
        this.omega *= -0.2; // the rope snubs it back
      }
    },
  };
}

// Riding it. Walk up, press E to sit, and you become the pendulum: W/S lean
// you into the arc, space lets go with whatever tangential speed you had
// (the player's own fall physics take the flight from there), and once the
// arc has died down any movement key steps you off into the grass.
export function rideSwing(rig, player, camera) {
  if (!rig) {
    return {
      update() {}, riding: () => false, dispose() {},
      board: () => 'this island hung no swing',
    };
  }

  const motion = swingMotion(rig.L, rig.phase);
  const { P, dir } = rig;
  let riding = false;
  let rideT = 0;
  let loadK = 0;      // eased 0→1 weight in the seat, so the rope doesn't pop
  let letGoWas = false;

  const row = promptRow('swingHint');
  const mainPill = row.pill({ tap: () => tryToggle() });
  const offPill = row.pill({ tap: () => { if (riding && canStepOff()) stepOff(); } });

  const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD',
    'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];

  // a point r metres down the rope, at the arc angle theta
  function ride(theta, r, into) {
    const s = Math.sin(theta) * r;
    return into.set(P.x + dir.x * s, P.y - Math.cos(theta) * r, P.z + dir.z * s);
  }

  function leanInput() {
    const k = player.keys;
    let lean = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    lean += -player.touchMove.y;
    return THREE.MathUtils.clamp(lean, -1, 1);
  }

  const canStepOff = () => rideT > GRACE && motion.amp < LOW_AMP;

  function mount() {
    riding = true;
    rideT = 0;
    player.resting = true;
    player.ballistic = false;
    player.vel.set(0, 0, 0);
    player.bob = 0;
    player.yaw = Math.atan2(-dir.x, -dir.z); // sitting up, facing along the arc
    player.pitch = 0.04;
    // one scuff of the heels to start it: back a step, and away you go
    motion.theta = -0.20;
    motion.omega = 0.50;
    mainPill.hide();
  }

  // Step down off a swing that has nearly stopped, out of the arc's way.
  function stepOff() {
    riding = false;
    player.resting = false;
    player.ballistic = false;
    const px = P.x + rig.offDir.x * 0.95, pz = P.z + rig.offDir.z * 0.95;
    player.pos.set(px, islandHeight(px, pz) + EYE, pz);
    player.vel.set(0, 0, 0);
    player.grounded = true;
    player.pitch = -0.06;
    motion.omega *= 0.5; // you steady it on the way down
  }

  // Let go: you leave on the tangent, carrying the speed you had built, and
  // the player's jump-and-fall physics own you until you land.
  function letGo() {
    const reach = rig.reach;
    ride(motion.theta, reach - SIT_EYE, player.pos);
    const c = Math.cos(motion.theta), s = Math.sin(motion.theta);
    // a shove off the plank, but only if there was somewhere to shove to
    const shove = Math.abs(motion.omega) > 0.15 ? Math.sign(motion.omega) * PUSH : 0;
    const v = motion.speed + shove;
    player.vel.set(dir.x * c * v, s * v + STAND, dir.z * c * v);
    riding = false;
    player.resting = false;
    player.grounded = false;
    player.ballistic = true; // no steering in the air: this is a flight
    player.strideAcc = 0.45; // land mid-stride
    motion.omega *= 0.9;     // the empty seat swings on without you
    mainPill.hide();
    offPill.hide();
  }

  // The one action key. Walk up and press E to sit; press it again once the
  // arc has died down to step off. Mid-arc, space is the way out.
  function tryToggle() {
    if (riding) {
      if (canStepOff()) stepOff();
      return true;
    }
    if (!nearSeat()) return false;
    mount();
    return true;
  }

  // Close enough to sit down, and on your feet to do it: mid-flight off this
  // very swing you are inside its two metres, and grabbing it back out of the
  // air is not the deal.
  function nearSeat() {
    if (!player.enabled || !player.grounded || player.swimming) return false;
    const seat = ride(motion.theta, rig.L, _v);
    return Math.hypot(player.pos.x - seat.x, player.pos.z - seat.z) < 2.2;
  }

  // Board from the console (__beach.swing()), however far off you were.
  function board() {
    if (!riding) mount();
    return {
      rope: +rig.L.toFixed(2),
      at: [+P.x.toFixed(1), +P.z.toFixed(1)],
      facing: [+dir.x.toFixed(2), +dir.z.toFixed(2)],
    };
  }

  function update(t, dt) {
    const touch = onTouchUI();
    row.lift(touch);
    const lean = riding ? leanInput() : 0;

    motion.step(dt, { t, lean, ridden: riding });
    loadK += ((riding ? 1 : 0) - loadK) * Math.min(dt * 5, 1);
    const reach = rig.setPose({ theta: motion.theta, load: loadK, lean, omega: motion.omega });

    // space (or the LET GO thumb) fires on the press, not on the hold
    const wants = player.keys.has('Space') || player.touchLetGo;
    const pressed = wants && !letGoWas;
    letGoWas = wants;

    if (riding) {
      rideT += dt;
      // the eye rides the same pendulum, a little way up the rope from the
      // seat, and the spine takes some of the arc with it
      ride(motion.theta, reach - SIT_EYE, player.pos);
      camera.position.copy(player.pos);
      camera.rotation.set(
        player.pitch + motion.theta * BODY_TILT,
        player.yaw,
        motion.omega * ROLL
      );
      if (pressed) letGo();
      else if (canStepOff()) {
        // gone quiet: any movement key steps you off. On touch the stick is
        // the lean, so only a sideways shove of it counts.
        for (const code of MOVE_KEYS) {
          if (player.keys.has(code)) { stepOff(); break; }
        }
        if (riding && Math.abs(player.touchMove.x) > 0.55) stepOff();
      }
    }

    // still aboard (letting go and stepping off both fall through to the
    // proximity prompt below, which is what you want the moment you are off)
    if (riding) {
      mainPill.set(touch ? 'push the stick to pump' : 'W/S pump · space to let go', true);
      offPill.set(touch ? 'step off' : 'E  step off', canStepOff());
      return;
    }

    // proximity prompt: a tap target on touch, a keycap hint on desktop
    mainPill.set(touch ? 'ride the swing' : 'E  ride the swing', nearSeat());
    offPill.hide();
  }

  return {
    update, tryToggle, board, stepOff, dispose: row.remove,
    riding: () => riding,
    motion, rig, // the live pendulum and its hardware, for the console
  };
}
