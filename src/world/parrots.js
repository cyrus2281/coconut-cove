// Eclectus parrots in the kapok canopy: two or three pairs living in one
// stand of giants deep in the interior. They are mostly a sound — a deep
// resonant squawk that comes down out of the leaves from somewhere you
// can't quite place. What you see of them is the crossing: a pair leaves
// one crown, beats across the open gap in a second and a half and vanishes
// into the next — and because no parrot is dimorphic like an eclectus, the
// crossing is literally a flash of green (him) and scarlet (her) over the
// gap and gone.
//
// Each hop is a seeded quadratic spline from crown to crown, arced high
// enough to clear the canopy; the hen flies the same curve a beat behind
// and a little to one side, the way they actually go.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';
import { uniforms } from '../core/env.js';
import { buildEclectusFlock } from '../creatures/eclectus.js';

const ROOST_R = 46;    // how far apart the crowns of one roost may stand
const HOP_SPEED = 8.5; // m/s across a gap: too quick to study
const FAR = 260;       // past this nobody is looking, so nobody flies

export function buildParrots(player, audio, forest) {
  const group = new THREE.Group();
  group.name = 'parrots';
  const rand = mulberry32(subSeed('parrots'));

  // ---- the roost: the tightest knot of kapok crowns on the island, so
  // every hop is a short one and the pair is always crossing a real gap
  const crowns = (forest && forest.crowns) ? forest.crowns : [];
  let roost = [];
  if (crowns.length) {
    let bestN = -1, bestI = 0;
    // sampled, not exhaustive: 420 kapoks squared is a lot of hypots for a
    // decision this soft
    for (let s = 0; s < 60; s++) {
      const i = Math.floor(rand() * crowns.length);
      const c = crowns[i];
      let n = 0;
      for (const q of crowns) {
        if (Math.hypot(q.x - c.x, q.z - c.z) < ROOST_R) n++;
      }
      if (n > bestN) { bestN = n; bestI = i; }
    }
    const c0 = crowns[bestI];
    roost = crowns
      .filter((q) => Math.hypot(q.x - c0.x, q.z - c0.z) < ROOST_R)
      .slice(0, 9);
  }
  if (roost.length < 2) {
    // no kapoks worth roosting in: skip the whole system rather than fake it
    return {
      group, roost, pairs: [], birds: [],
      update() {}, squawk() {}, center: null,
    };
  }

  const center = roost.reduce((a, c) => ({ x: a.x + c.x / roost.length, z: a.z + c.z / roost.length }),
    { x: 0, z: 0 });

  // ---- the flock: one instanced mesh per sex, cocks on one, hens on the
  // other, a pair holding matching slots on each
  const nPairs = 2 + (rand() < 0.5 ? 1 : 0);
  const COUNT = nPairs * 2;
  const flock = buildEclectusFlock(COUNT, rand);
  const kits = [flock.male, flock.female];
  for (const kit of kits) {
    kit.mesh = new THREE.InstancedMesh(kit.geo, kit.mat, nPairs);
    kit.mesh.frustumCulled = false;
    kit.mesh.castShadow = true;
    group.add(kit.mesh);
  }

  // a perch inside a crown: in the leaves, off the trunk, never the same
  // twig twice
  const perchIn = (crown) => {
    const a = rand() * Math.PI * 2;
    const d = 1.2 + rand() * 2.8;
    return new THREE.Vector3(
      crown.x + Math.cos(a) * d,
      crown.y + (rand() - 0.3) * 1.4,
      crown.z + Math.sin(a) * d
    );
  };

  const pairs = [];
  const birds = [];
  for (let p = 0; p < nPairs; p++) {
    const tree = roost[Math.floor(rand() * roost.length)];
    const pair = {
      tree,
      from: perchIn(tree),
      to: new THREE.Vector3(),
      ctrl: new THREE.Vector3(),
      t: 0,
      dur: 1,
      state: 'perch',
      timer: 1 + rand() * 9,
      birds: [],
    };
    // until the first hop, "where this pair is going" is where it already is
    pair.to.copy(pair.from);
    pair.ctrl.copy(pair.from);
    for (let b = 0; b < 2; b++) {
      const bird = {
        i: birds.length,
        kit: kits[b],  // b0 the green cock, b1 the scarlet hen
        slot: p,
        pair,
        lag: b === 0 ? 0 : 0.10 + rand() * 0.10, // the hen flies a beat behind
        lat: (b === 0 ? -1 : 1) * (0.5 + rand() * 0.9),
        // its own twig, so a settled pair sits beside each other
        perch: new THREE.Vector3(
          (rand() - 0.5) * 1.1, (rand() - 0.5) * 0.5, (rand() - 0.5) * 1.1),
        rise: (rand() - 0.5) * 0.5,
        scale: 0.9 + rand() * 0.25,
        pos: pair.from.clone(),
        prev: pair.from.clone(),
        yaw: rand() * Math.PI * 2,
        pitch: 0,
        roll: 0,
        flap: 0,
      };
      pair.birds.push(bird);
      birds.push(bird);
    }
    pairs.push(pair);
  }

  let callT = 3 + rand() * 8;

  function squawk(bird) {
    const b = bird || birds[Math.floor(rand() * birds.length)];
    if (audio && audio.eclectusSquawk) audio.eclectusSquawk(b.pos.x, b.pos.z);
    return { at: [+b.pos.x.toFixed(1), +b.pos.z.toFixed(1)] };
  }

  // launch a pair at a crown it isn't already sitting in
  function launch(pair) {
    const prev = pair.tree;
    let tree = pair.tree;
    for (let i = 0; i < 8 && tree === pair.tree; i++) {
      tree = roost[Math.floor(rand() * roost.length)];
    }
    pair.tree = tree;
    pair.from.copy(pair.birds[0].pos);
    pair.to.copy(perchIn(tree));
    const d = pair.from.distanceTo(pair.to);
    // Arc it clear over the canopy, not through it: the control point rides
    // above the TOP of the taller of the two crowns, so the crossing happens
    // against the sky in the gap and not somewhere inside the leaves.
    pair.ctrl.copy(pair.from).lerp(pair.to, 0.5);
    pair.ctrl.y = Math.max(prev.top, tree.top) + 1.6 + d * 0.1;
    pair.dur = THREE.MathUtils.clamp(d / HOP_SPEED, 0.8, 3.2);
    pair.t = 0;
    pair.state = 'hop';
    if (rand() < 0.8) squawk(pair.birds[0]); // they announce themselves
  }

  const _a = new THREE.Vector3(), _b = new THREE.Vector3();
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(),
    _e = new THREE.Euler(), _s = new THREE.Vector3();

  // quadratic bezier, into `out`
  function curve(pair, u, out) {
    const iu = 1 - u;
    out.copy(pair.from).multiplyScalar(iu * iu)
      .addScaledVector(pair.ctrl, 2 * iu * u)
      .addScaledVector(pair.to, u * u);
    return out;
  }

  function update(t, dt) {
    const pd = Math.hypot(player.pos.x - center.x, player.pos.z - center.z);
    group.visible = pd < FAR;
    if (!group.visible) return;

    // the calling, which is most of what they are
    callT -= dt;
    if (callT <= 0) {
      callT = 7 + rand() * 18;
      squawk();
    }

    // squalls put them down: nobody crosses a gap in a downpour
    const storm = uniforms.uStorm.value;
    const night = uniforms.uNightF.value;
    const grounded = storm > 0.45 || night > 0.35;

    for (const pair of pairs) {
      if (pair.state === 'perch') {
        pair.timer -= dt;
        if (pair.timer <= 0 && !grounded) launch(pair);
        else if (pair.timer <= 0) pair.timer = 2 + rand() * 4;
      } else {
        pair.t += dt / pair.dur;
        const maxLag = pair.birds[pair.birds.length - 1].lag;
        if (pair.t >= 1 + maxLag) {
          pair.state = 'perch';
          pair.timer = 5 + rand() * 14;
          if (rand() < 0.35) squawk(pair.birds[0]);
        }
      }

      for (const bird of pair.birds) {
        bird.prev.copy(bird.pos);
        if (pair.state === 'hop') {
          const u = THREE.MathUtils.clamp(pair.t - bird.lag, 0, 1);
          // ease out of the crown and settle into the next one
          const e = u * u * (3 - 2 * u);
          curve(pair, e, bird.pos);
          // the mate holds a little off the line, and each rides its own height
          const off = Math.sin(Math.PI * u);
          bird.pos.x += bird.lat * off * 0.6;
          bird.pos.z += bird.lat * off * 0.6;
          bird.pos.y += bird.rise * off;
          bird.flap += ((u > 0.02 && u < 0.99 ? 1 : 0.25) - bird.flap) * Math.min(dt * 6, 1);
        } else {
          // perched: a slow sway in the crown, wings folded
          curve(pair, 1, _a).add(bird.perch);
          bird.pos.lerp(_a, Math.min(dt * 3, 1));
          bird.pos.y += Math.sin(t * 0.9 + bird.i) * 0.004;
          bird.flap += (0 - bird.flap) * Math.min(dt * 2.5, 1);
        }

        // heading from where it actually went
        _b.subVectors(bird.pos, bird.prev);
        const sp = Math.hypot(_b.x, _b.z);
        if (sp > 1e-4) {
          const yaw = Math.atan2(_b.x, _b.z);
          let dy = yaw - bird.yaw;
          dy = Math.atan2(Math.sin(dy), Math.cos(dy));
          bird.yaw += dy * Math.min(dt * 8, 1);
          bird.pitch += (THREE.MathUtils.clamp(-_b.y / (sp + 1e-4), -0.6, 0.6) - bird.pitch)
            * Math.min(dt * 6, 1);
          // bank into the turn
          bird.roll += (THREE.MathUtils.clamp(dy / Math.max(dt, 1e-3) * 0.12, -0.7, 0.7) - bird.roll)
            * Math.min(dt * 5, 1);
        } else {
          bird.roll += (0 - bird.roll) * Math.min(dt * 3, 1);
        }

        bird.kit.flaps[bird.slot] = bird.flap;
        _e.set(bird.pitch, bird.yaw, bird.roll, 'YXZ');
        _q.setFromEuler(_e);
        _s.setScalar(bird.scale);
        _m.compose(bird.pos, _q, _s);
        bird.kit.mesh.setMatrixAt(bird.slot, _m);
      }
    }
    for (const kit of kits) {
      kit.flapAttr.needsUpdate = true;
      kit.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  return {
    group, update, squawk, pairs, birds, roost, center,
    // send every pair across a gap right now (debug hook)
    flush() {
      for (const pair of pairs) if (pair.state === 'perch') launch(pair);
      return pairs.length;
    },
  };
}
