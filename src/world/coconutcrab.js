// The coconut crab: one enormous robber crab living in the deep shade, at
// the patch of forest floor closest to where the palms drop their nuts. It
// keeps a couple of nuts it has already hauled home, and it patrols its
// den on slow stilted legs — pausing, feelers working the air — until a
// nut is worth attending to, at which point it squares up, hugs the husk
// between both chelipeds and turns it, chipping away as robber crabs do.
//
// Come within a few metres and it stops being a moving thing entirely: legs
// down, claws still, a purple boulder in the leaf litter. Back off and it
// picks up exactly where it left off.
//
// It works loose beach nuts too — boot a coconut into the trees and it will
// walk over and take an interest.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';
import { uniforms } from '../core/env.js';
import {
  islandHeight, islandNormal, islandNormalInto, lagoonFreeboard, trailQuery,
} from './island.js';
import { nutMesh } from './coconuts.js';
import { buildCoconutCrab as buildCoconutCrabMesh } from '../creatures/coconutcrab.js';

const _stepN = new THREE.Vector3(); // roam-check normal scratch
const PATROL = 7.5;   // how far from the den it will wander
const REACH = 18;     // how far it will walk to a nut worth turning
const NUT_GAP = 0.30; // where it plants itself relative to the nut it works
const SHY = 4.0;      // freeze inside this
const CALM = 6.5;     // and only unfreeze back outside this
const WALK = 0.45;    // m/s: unhurried, but going somewhere
const FAR = 130;      // beyond this it stops animating entirely

const UP = new THREE.Vector3(0, 1, 0);

export function buildCoconutCrabs(player, coconuts, forest) {
  const group = new THREE.Group();
  group.name = 'coconutcrab';
  const rand = mulberry32(subSeed('coconutCrab'));

  const nuts = coconuts ? coconuts.nuts : [];
  const nutDist = (x, z) => {
    let best = Infinity;
    for (const n of nuts) {
      best = Math.min(best, Math.hypot(n.mesh.position.x - x, n.mesh.position.z - z));
    }
    return best;
  };

  // ---- the den. A robber crab wants closed canopy, so the search runs over
  // the forest's own trunks rather than over open ground: a big tree with at
  // least CROWDED neighbours inside 15 m is genuinely interior shade, not an
  // edge tree leaning over the sand. Of those, it takes the one nearest the
  // fallen nuts — the deepest shade that is still within a crab's walk of
  // where the palms drop them.
  const CROWDED = 8;
  const canopy = (forest ? forest.plants : [])
    .filter((p) => p.species === 'kapok' || p.species === 'almond');
  let den = null, denD = Infinity, denTree = null;
  for (const p of canopy) {
    if (islandNormal(p.x, p.z).y < 0.84) continue;  // it wants flat litter
    if (lagoonFreeboard(p.x, p.z) < 0.8) continue;
    const tq = trailQuery(p.x, p.z);
    if (tq && tq.d < 6) continue;                   // well back from the path
    const d = nutDist(p.x, p.z);
    if (d >= denD) continue;                        // no better than what we have
    let near = 0;
    for (const q of canopy) {
      if (q !== p && Math.hypot(q.x - p.x, q.z - p.z) < 15 && ++near >= CROWDED) break;
    }
    if (near < CROWDED) continue;
    denD = d;
    denTree = p;
  }
  if (denTree) {
    // out from under the buttresses and into open litter: a crab this wide
    // does not den inside a tree fern, so the offset is tried until it finds
    // a clear patch (and takes the last one if the shade is that thick)
    const plants = forest ? forest.plants : [];
    for (let i = 0; i < 12; i++) {
      const a = rand() * Math.PI * 2;
      const d = 2.2 + rand() * 1.6;
      den = { x: denTree.x + Math.cos(a) * d, z: denTree.z + Math.sin(a) * d };
      let clear = true;
      for (const q of plants) {
        if (Math.hypot(q.x - den.x, q.z - den.z) < 1.3) { clear = false; break; }
      }
      if (clear) break;
    }
  } else {
    // no closed canopy on this island: sit down 25 m inland of a fallen nut
    const n = nuts[0];
    const bx = n ? n.mesh.position.x : 0, bz = n ? n.mesh.position.z : 0;
    const l = Math.hypot(bx, bz) || 1;
    den = { x: bx - (bx / l) * 25, z: bz - (bz / l) * 25 };
    denD = nutDist(den.x, den.z);
  }

  // ---- the larder: the nuts it has already dragged home
  const larder = [];
  for (let i = 0; i < 2; i++) {
    const a = rand() * Math.PI * 2;
    const d = 0.5 + rand() * 1.4;
    const x = den.x + Math.cos(a) * d, z = den.z + Math.sin(a) * d;
    const { mesh, r } = nutMesh(rand);
    mesh.position.set(x, islandHeight(x, z) + r * 0.8, z);
    mesh.receiveShadow = true;
    group.add(mesh);
    larder.push({ mesh, r });
  }

  // ---- the crab
  const tint = new THREE.Color().setHSL(
    0.70 + rand() * 0.06, 0.30 + rand() * 0.16, 0.30 + rand() * 0.08);
  const parts = buildCoconutCrabMesh(tint);
  group.add(parts.group);

  const c = {
    ...parts,
    pos: new THREE.Vector2(den.x, den.z),
    h: islandHeight(den.x, den.z),
    dir: new THREE.Vector2(1, 0),
    chir: rand() < 0.5 ? 1 : -1,
    speed: 0,
    yaw: rand() * Math.PI * 2,
    state: 'pause',
    resume: 'pause',   // what it was doing before it went stiff
    timer: 1 + rand() * 3,
    gait: 0,
    bob: 0,
    hug: 0,            // 0 arms out, 1 wrapped round a nut
    frozen: 0,         // eased 0..1 stiffness
    spin: 0,           // how fast the worked nut is turning
    nut: null,
  };

  function nutFor() {
    // the nearest nut inside its beat, larder first (they are right there)
    let best = null, bd = REACH;
    for (const n of [...larder, ...nuts]) {
      const p = n.mesh.position;
      if (Math.hypot(p.x - den.x, p.z - den.z) > REACH) continue;
      const d = Math.hypot(p.x - c.pos.x, p.z - c.pos.y);
      if (d < bd) { bd = d; best = n; }
    }
    return best;
  }

  function patrolPoint() {
    for (let i = 0; i < 12; i++) {
      const a = rand() * Math.PI * 2;
      const d = 1.5 + rand() * PATROL;
      const x = den.x + Math.cos(a) * d, z = den.z + Math.sin(a) * d;
      if (islandHeight(x, z) < uniforms.uTide.value + 0.4) continue;
      if (islandNormal(x, z).y < 0.8) continue;
      if (lagoonFreeboard(x, z) < 0.4) continue;
      const tq = trailQuery(x, z);
      if (tq && tq.d < 2) continue;
      return { x, z };
    }
    return null;
  }

  function steer(tx, tz, speed) {
    c.dir.set(tx - c.pos.x, tz - c.pos.y);
    if (c.dir.lengthSq() < 1e-8) c.dir.set(1, 0);
    c.dir.normalize();
    c.speed = speed;
  }

  // where it stands to work a nut: NUT_GAP short of it, on the side it is
  // already coming from
  function workStation(n) {
    const p = n.mesh.position;
    let dx = c.pos.x - p.x, dz = c.pos.y - p.z;
    const l = Math.hypot(dx, dz);
    if (l < 1e-4) { dx = 1; dz = 0; } else { dx /= l; dz /= l; }
    return { x: p.x + dx * NUT_GAP, z: p.z + dz * NUT_GAP };
  }

  function update(t, dt) {
    const pd = Math.hypot(player.pos.x - c.pos.x, player.pos.z - c.pos.y);
    group.visible = pd < FAR;
    if (!group.visible) return;

    // ---- freeze: the whole point of a crab this size is that you walk
    // past it. Hysteresis, or it flickers at the threshold.
    if (c.state !== 'still' && pd < SHY) {
      c.resume = c.state === 'work' ? 'work' : 'pause';
      c.state = 'still';
      c.speed = 0;
    } else if (c.state === 'still' && pd > CALM) {
      c.state = c.resume;
      c.timer = c.resume === 'work' ? 3 + rand() * 5 : 0.5 + rand() * 2;
    }
    c.frozen += ((c.state === 'still' ? 1 : 0) - c.frozen) * Math.min(dt * 4, 1);
    const live = 1 - c.frozen;

    if (c.state !== 'still') {
      c.timer -= dt;
      if (c.timer <= 0) {
        if (c.state === 'walk') {
          c.state = 'pause';
          c.speed = 0;
          c.timer = 0.8 + rand() * 2.2;
        } else if (c.state === 'toNut') {
          // gave up on the approach
          c.nut = null;
          c.state = 'pause';
          c.speed = 0;
          c.timer = 1 + rand() * 2;
        } else if (c.state === 'work') {
          c.nut = null;
          c.state = 'pause';
          c.speed = 0;
          c.timer = 1.5 + rand() * 2.5;
        } else {
          const n = rand() < 0.45 ? nutFor() : null;
          if (n) {
            c.nut = n;
            const st = workStation(n);
            steer(st.x, st.z, WALK * 1.15);
            c.state = 'toNut';
            c.timer = 12;
          } else {
            const p = patrolPoint();
            if (p) {
              steer(p.x, p.z, WALK);
              c.state = 'walk';
              // sized to the leg, so it actually arrives instead of the
              // timer cutting the walk off a stride in
              c.timer = Math.hypot(p.x - c.pos.x, p.z - c.pos.y) / WALK + 0.5;
            } else {
              c.timer = 1;
            }
          }
        }
      }

      // arrived at the nut?
      if (c.state === 'toNut' && c.nut) {
        const p = c.nut.mesh.position;
        if (Math.hypot(p.x - c.pos.x, p.z - c.pos.y) < NUT_GAP + 0.12) {
          c.state = 'work';
          c.speed = 0;
          c.timer = 7 + rand() * 9;
        }
      }
    }

    // ---- walk, refusing anything wet, steep or off its patch
    if (c.speed > 0 && c.state !== 'still') {
      const nx = c.pos.x + c.dir.x * c.speed * dt;
      const nz = c.pos.y + c.dir.y * c.speed * dt;
      const nh = islandHeight(nx, nz);
      const ok = nh > uniforms.uTide.value + 0.3
        && islandNormalInto(nx, nz, _stepN).y > 0.7
        && lagoonFreeboard(nx, nz) > 0.3;
      if (ok) {
        c.pos.set(nx, nz);
        c.h = nh;
      } else {
        c.timer = 0; // walked into water or a wall — pick a new plan
        c.speed = 0;
      }
    }

    // ---- carriage: it sidles as it travels and squares up to work
    let targetYaw = c.yaw;
    if (c.state === 'work' && c.nut) {
      const p = c.nut.mesh.position;
      targetYaw = Math.atan2(p.x - c.pos.x, p.z - c.pos.y);
    } else if (c.speed > 0.01) {
      targetYaw = Math.atan2(c.dir.x, c.dir.y) + c.chir * 1.15;
    }
    const dYaw = Math.atan2(Math.sin(targetYaw - c.yaw), Math.cos(targetYaw - c.yaw));
    c.yaw += dYaw * Math.min(dt * 2.4 * live, 1);

    // ---- gait
    const stride = c.speed > 0.01 ? 1 : 0;
    c.gait += dt * (4 + c.speed * 16) * stride * live;
    c.bob = THREE.MathUtils.lerp(c.bob, stride * live, dt * 4);
    for (const l of c.legs) {
      const amp = l.small ? 0.1 : 0.26;
      l.hip.rotation.z = Math.sin(c.gait + l.phase) * amp * c.bob;
    }

    // ---- claws: out and swaying, or wrapped round the husk
    const working = c.state === 'work' || (c.state === 'still' && c.resume === 'work');
    c.hug += ((working ? 1 : 0) - c.hug) * Math.min(dt * 2.4, 1);
    const chew = working ? Math.sin(t * 2.6) * 0.5 + 0.5 : 0;
    for (let i = 0; i < c.claws.length; i++) {
      const pv = c.claws[i];
      const sign = pv.userData.sign;
      const idleY = pv.userData.baseYaw;
      const sway = Math.sin(t * 0.8 + i * 2.3) * 0.08 * live;
      pv.rotation.y = idleY - 0.52 * sign * c.hug + sway * (1 - c.hug);
      const raise = -0.18 + 0.26 * c.hug + Math.sin(t * 0.9 + i * 1.7) * 0.05 * live * (1 - c.hug);
      pv.rotation.x = THREE.MathUtils.lerp(pv.rotation.x, raise, Math.min(dt * 3, 1));
      // idling: a slow gape. Working: a bite that closes on the beat.
      const gape = working ? -0.06 - chew * 0.3 * live
        : -0.14 + Math.sin(t * 0.7 + i * 3.1) * 0.06 * live;
      pv.userData.jaw.rotation.x = THREE.MathUtils.lerp(
        pv.userData.jaw.rotation.x, gape, Math.min(dt * 3, 1));
    }

    // ---- feelers: always tasting the air, dead still when it is
    for (let i = 0; i < c.feelers.length; i++) {
      const f = c.feelers[i];
      f.rotation.x = Math.sin(t * 2.3 + i * 1.9) * 0.22 * live;
      f.rotation.y = Math.sin(t * 1.7 + i * 3.4) * 0.3 * live;
    }

    // ---- the nut it is working turns under the claws
    c.spin += (((working ? 1 : 0) * live * (0.5 + chew)) - c.spin) * Math.min(dt * 2, 1);
    if (c.nut && c.spin > 0.01) {
      c.nut.mesh.rotateOnWorldAxis(UP, c.spin * 0.55 * dt);
      c.nut.mesh.rotation.z += Math.sin(t * 2.6) * 0.004 * c.spin;
    }

    const g = c.group;
    g.position.set(
      c.pos.x,
      c.h + c.standY + Math.abs(Math.sin(c.gait * 0.5)) * 0.012 * c.bob,
      c.pos.y
    );
    g.rotation.y = c.yaw;
    g.rotation.z = Math.sin(c.gait * 0.5) * 0.035 * c.bob;
    // hunched over the husk
    g.rotation.x = THREE.MathUtils.lerp(g.rotation.x, c.hug * 0.14, Math.min(dt * 2, 1));
  }

  return {
    group, update, crab: c, den, larder,
    denToNut: denD,
    pos: () => ({ x: c.pos.x, z: c.pos.y, h: c.h, state: c.state }),
  };
}
