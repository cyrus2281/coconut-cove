// One gecko, and one boulder. It spends the day pressed flat to the sunny
// shoulder of the biggest dry rock on the shore, so still you walk past it.
// Close to three metres and it is simply gone: a hard skitter round the
// curve of the rock, out of sight on the far side. Give it a moment and the
// head comes back round the shoulder to look at you.
//
// It never leaves the boulder. Everything it does is expressed as a point on
// that rock's own surface — a bearing round it and how far down the flank —
// which scatter.js can evaluate exactly, so the gecko clings to the real
// stone rather than hovering near it.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';
import { islandNormal } from './island.js';
import { rocks } from './scatter.js';
import { buildGecko } from '../creatures/gecko.js';

const SPOOK = 3.0;    // it bolts inside this
const SETTLE = 7.0;   // and only comes back out past this
const BASK_PHI = 0.42; // where on the dome it suns itself (0 = the crown)
const HIDE_PHI = 1.05; // and how far down the flank it hides
const PEEK_PHI = 0.86; // where it stops to look back
const FAR = 90;

export function buildGeckos(player) {
  const group = new THREE.Group();
  group.name = 'gecko';
  const rand = mulberry32(subSeed('gecko'));

  // ---- its rock. A basking gecko wants sun, a dry retreat and a rock you
  // could walk up to: the biggest boulder sitting on level ground above the
  // swash, never one of the outcrop's stones wading off a sea cliff. Each
  // test is relaxed in turn if the island has nothing that good.
  const all = rocks();
  const pick = (dry, level) => {
    let best = null;
    for (const r of all) {
      if (r.size < 0.45) continue;
      if (dry && r.ground < 0.9) continue;
      if (level && islandNormal(r.x, r.z).y < 0.9) continue;
      if (!best || r.size > best.size) best = r;
    }
    return best;
  };
  let rock = pick(true, true) || pick(true, false) || pick(false, false);
  if (!rock) for (const r of all) if (!rock || r.size > rock.size) rock = r;
  if (!rock) {
    return { group, rock: null, update() {}, pos: () => null };
  }

  // basalt-coloured on purpose: it is invisible on the rock until it moves
  const tint = new THREE.Color().setHSL(
    0.09 + rand() * 0.04, 0.10 + rand() * 0.12, 0.30 + rand() * 0.08);
  const parts = buildGecko(tint);
  parts.group.scale.setScalar(0.9 + rand() * 0.35);
  group.add(parts.group);

  const g = {
    ...parts,
    theta: rand() * Math.PI * 2, // bearing round the rock
    phi: BASK_PHI,               // 0 at the crown, π/2 at the equator
    tTheta: 0,
    tPhi: BASK_PHI,
    baskTheta: 0,                // the sunny shoulder it calls home
    state: 'bask',
    timer: 0,
    gait: 0,
    speed: 0,
    look: 0,       // how far the head is craned back over its shoulder
    placedLook: -1, // the look place() last posed with (-1 forces the first)
    flat: 1,       // 1 pressed to the rock, 0 up on its legs
    heading: 0,    // sign of the way it last ran round the rock
  };
  g.tTheta = g.theta;
  g.baskTheta = g.theta;

  const _dir = new THREE.Vector3(), _p = new THREE.Vector3(), _n = new THREE.Vector3();
  const _pa = new THREE.Vector3(), _na = new THREE.Vector3();
  const _fwd = new THREE.Vector3(), _right = new THREE.Vector3();
  const _m = new THREE.Matrix4(), _nm = new THREE.Matrix3();
  const _peek = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0);
  const _ray = new THREE.Raycaster(), _org = new THREE.Vector3(),
    _in = new THREE.Vector3();
  rock.mesh.updateWorldMatrix(true, false); // static: computed once, then cast against

  // The surface point (and its outward normal) at a bearing and a droop,
  // read off the boulder's ACTUAL triangles by raycast. The smooth
  // displacement function those triangles sampled is not the surface you
  // see: between vertices the polygons run flat while the function curves,
  // and standing on the function buried the gecko wherever a facet bulged
  // proud of it. theta lives in the boulder's own frame, so it comes back
  // through the rock's spin to aim the ray.
  function surfaceAt(theta, phi, outP, outN) {
    const wt = theta - rock.yaw;
    const sp = Math.sin(phi);
    _dir.set(sp * Math.cos(wt), Math.cos(phi), sp * Math.sin(wt));
    _org.set(rock.x, rock.y, rock.z).addScaledVector(_dir, rock.size * 3);
    _ray.set(_org, _in.copy(_dir).negate());
    const hit = _ray.intersectObject(rock.mesh, false)[0];
    if (hit) {
      outP.copy(hit.point);
      _nm.getNormalMatrix(rock.mesh.matrixWorld);
      outN.copy(hit.face.normal).applyMatrix3(_nm).normalize();
    } else {
      // the ray aims at the centre of a watertight rock, so this is only a
      // numerical grazing miss: settle for the sphere's own skin
      outP.set(rock.x, rock.y, rock.z).addScaledVector(_dir, rock.size);
      outN.copy(_dir);
    }
  }

  // The bearing of the rock's far side from where the player is standing.
  // theta lives in the boulder's own frame, and the boulder was spun by
  // rock.yaw when it was placed, so a world bearing has to come back through
  // that spin: world = theta - yaw, hence theta = world + yaw.
  function awayTheta() {
    return Math.atan2(player.pos.z - rock.z, player.pos.x - rock.x)
      + Math.PI + rock.yaw;
  }

  function shortWay(from, to) {
    return Math.atan2(Math.sin(to - from), Math.cos(to - from));
  }

  // Stand it on the rock at wherever (theta, phi) currently is: up is the
  // surface normal, forward the tangent it is running along.
  function place() {
    surfaceAt(g.theta, g.phi, _p, _n);
    surfaceAt(g.theta + 0.06 * (g.heading || 1), g.phi, _pa, _na);
    _fwd.subVectors(_pa, _p);
    _fwd.addScaledVector(_n, -_fwd.dot(_n)); // flatten onto the surface
    if (_fwd.lengthSq() < 1e-10) _fwd.set(0, 0, 1);
    _fwd.normalize();
    _right.crossVectors(_n, _fwd).normalize();
    // model faces +z with +y up: basis is (right, up, forward)
    _m.makeBasis(_right, _n, _fwd);
    parts.group.quaternion.setFromRotationMatrix(_m);
    // peeking, the whole animal angles back the way it came (a gecko has no
    // neck to speak of, and turning the head alone would leave the eyes)
    _peek.setFromAxisAngle(_up, -g.look * g.heading * 0.7);
    parts.group.quaternion.multiply(_peek);
    // it lies ON the stone, not in it
    parts.group.position.copy(_p).addScaledVector(_n, 0.008 * parts.group.scale.x);
  }
  place(); // on its rock from the first frame, whether or not anyone looks

  function update(t, dt) {
    const pd = Math.hypot(player.pos.x - rock.x, player.pos.z - rock.z);
    group.visible = pd < FAR;
    if (!group.visible) return;

    g.timer -= dt;

    if (pd < SPOOK && (g.state === 'bask' || g.state === 'return')) {
      // gone. Round the curve the short way, which is always the way that
      // puts the stone between the two of you
      const away = awayTheta();
      const d = shortWay(g.theta, away);
      g.heading = Math.sign(d) || 1;
      g.tTheta = g.theta + d;
      g.tPhi = HIDE_PHI;
      g.state = 'dart';
      g.timer = 0.42 + rand() * 0.16;
    } else if (g.state === 'dart' && g.timer <= 0) {
      g.state = 'peek';
      g.tPhi = PEEK_PHI;
      // back off a little the way it came, so the head clears the shoulder
      g.tTheta = g.theta - g.heading * (0.4 + rand() * 0.25);
      g.timer = 1.2 + rand() * 1.6;
    } else if (g.state === 'peek' && g.timer <= 0) {
      if (pd > SETTLE) {
        // back to its own shoulder of the rock, the long way if need be
        g.state = 'return';
        g.tTheta = g.theta + shortWay(g.theta, g.baskTheta);
        g.tPhi = BASK_PHI;
        g.timer = 3;
      } else {
        // still there: duck back down and wait it out
        g.tPhi = HIDE_PHI - 0.12;
        g.tTheta = g.theta + g.heading * (0.3 + rand() * 0.3);
        g.timer = 1.4 + rand() * 2.2;
        g.state = 'peek';
      }
    } else if (g.state === 'return' && g.timer <= 0) {
      g.state = 'bask';
      g.timer = 2 + rand() * 4;
    } else if (g.state === 'bask' && g.timer <= 0) {
      // a basking gecko shuffles a few centimetres now and then, no more
      g.timer = 4 + rand() * 9;
      if (rand() < 0.5) {
        g.tTheta = g.baskTheta + (rand() - 0.5) * 0.5;
        g.tPhi = BASK_PHI + (rand() - 0.5) * 0.2;
      }
    }

    // ---- move: a bolt is nearly instant, a shuffle is barely a move
    const rate = g.state === 'dart' ? 7.5 : g.state === 'peek' ? 3.4
      : g.state === 'return' ? 1.5 : 0.9;
    const dTheta = shortWay(g.theta, g.tTheta);
    const stepT = THREE.MathUtils.clamp(dTheta * rate * dt, -Math.abs(dTheta), Math.abs(dTheta));
    const stepP = (g.tPhi - g.phi) * Math.min(rate * dt, 1);
    g.theta += stepT;
    g.phi += stepP;
    // how fast it is actually travelling over the stone, for the gait
    g.speed = Math.hypot(stepT * rock.size * Math.sin(Math.max(g.phi, 0.1)), stepP * rock.size) / Math.max(dt, 1e-4);

    // place() costs two raycasts against the boulder's triangles; a gecko
    // that has not moved and is not mid-peek would land in the same pose,
    // so the last one stands
    if (Math.abs(stepT) > 1e-5 || Math.abs(stepP) > 1e-5
      || Math.abs(g.look - g.placedLook) > 1e-4) {
      place();
      g.placedLook = g.look;
    }

    // ---- pose
    const running = g.speed > 0.05;
    g.gait += dt * (running ? 22 + g.speed * 26 : 0);
    g.flat += ((g.state === 'bask' ? 1 : running ? 0 : 0.55) - g.flat) * Math.min(dt * 7, 1);
    for (const l of g.legs) {
      const swing = running ? Math.sin(g.gait + l.phase) * 0.62 : 0;
      l.hip.rotation.z = swing;
      // basking, the legs splay flat and the belly goes down; running, they
      // gather under the body
      l.hip.rotation.x = -0.15 * g.flat + (running ? Math.cos(g.gait + l.phase) * 0.16 : 0);
    }
    // the tail whips behind the run and lies straight out while basking
    const whip = running ? Math.sin(g.gait * 0.5) : Math.sin(t * 0.6) * 0.15;
    g.tail[0].rotation.y = whip * 0.45;
    g.tail[1].rotation.y = whip * 0.55;
    g.tail[0].rotation.x = -0.05 * (1 - g.flat);

    // ---- peeking: eased here, applied by place() on the next frame
    const wantLook = g.state === 'peek' ? 1 : 0;
    g.look += (wantLook - g.look) * Math.min(dt * 4, 1);
  }

  return {
    group, update, gecko: g, rock,
    pos: () => ({
      x: parts.group.position.x, y: parts.group.position.y, z: parts.group.position.z,
      state: g.state, rock: [+rock.x.toFixed(1), +rock.z.toFixed(1)], size: rock.size,
    }),
    // shove it round the rock right now, without walking up to it (debug)
    spook() {
      g.state = 'bask';
      g.timer = 0;
      const away = awayTheta();
      const d = shortWay(g.theta, away);
      g.heading = Math.sign(d) || 1;
      g.tTheta = g.theta + d;
      g.tPhi = HIDE_PHI;
      g.state = 'dart';
      g.timer = 0.5;
      return 'gone';
    },
  };
}
