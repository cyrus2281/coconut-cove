// The painted spiny lobsters (Panulirus versicolor): one or two denned under
// boulder ledges by the coral gardens, placed against the reef's own cluster
// data the way the moray's den is. The den is a real pocket — sheltered sand under a
// flat-bottomed slab in front of the boulder's measured face — so the animal
// is never sunk inside solid rock: by day it crouches at the back wall,
// silhouetted against the crevice dark, antennae sweeping out and swinging
// onto your bearing when you swim inside six metres. At night it walks the
// garden apron on a slow leg-ripple, stopping to pick at the substrate.
// Come inside a couple of metres and it backs in antennae-last; press right
// up to it in the open and you get the one move the whole animal is built
// around: a single fast backwards tail-flip, a body length or two, then home.
//
// The body is built in src/creatures/lobster.js; this file is the brain.
// All seeded values come from a fresh subSeed('lobster') stream — placement
// first, then each rig's fixed 56-draw allowance — so nothing else on the
// island moves. The runtime never touches that stream: wander targets and
// timers come from a per-lobster counter hash, which keeps the update body
// free of seeded rand() and therefore safe to gate (the sealife.js pattern:
// far-off lobsters bank their skipped dt and hand it over on wake).

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';
import { uniforms } from '../core/env.js';
import { islandHeight } from './island.js';
import { reefGeometry, reefMaterial } from './reef.js';
import { buildLobster } from '../creatures/lobster.js';

const TRACK_R = 6;    // antennae swing onto the diver inside this
const SHY_R = 2.5;    // backs into the den inside this
const FLIP_R = 1.3;   // tail-flips inside this
const WALK = 0.13;    // m/s of unhurried garden floor
const RETREAT = 0.34; // m/s of backing up
const FLIP_V = 2.9;   // the opening speed of the flip pulse
const SLIDE = 0.42;   // the den run: back wall of the pocket to the threshold
const FAR2 = 90 * 90, MID2 = 26 * 26; // the sealife gating bands

export function buildLobsters(player, reef) {
  const group = new THREE.Group();
  group.name = 'lobsters';
  const rand = mulberry32(subSeed('lobster'));

  const nWant = 4 + Math.floor(rand() * 5); // a colony of 4-8, gardens allowing

  // den sites: against the gardens, deep enough to stay wet at any tide,
  // and never on the moray's doorstep. The biggest cluster is the eel's, so
  // the lobsters take the next ones down (or share it on a one-garden reef).
  const sorted = [...reef.clusters].sort((a, b) => b.r - a.r);
  const homes = sorted.filter((c) => c.h < -1.6);
  const pool = homes.length ? homes : sorted;
  // one den per garden at most: the modulo walk below never doubles up
  // while the colony fits the pool
  const n = Math.min(nWant, pool.length);

  // one shared boulder body for every den (scaled apart per site), and a
  // ledge cut from the same rock: the boulder clone keeps its lumpy top but
  // has its underside planed flat, so the slab can roof the pocket the
  // lobster actually sits in without its lumps stabbing down through the
  // animal — the den is a real recess, never a body sunk inside solid rock
  const rockGeo = pool.length ? reefGeometry('rock') : null;
  const rockMat = pool.length ? reefMaterial('rock') : null;
  let roofGeo = null;
  if (rockGeo) {
    roofGeo = rockGeo.clone();
    const pA = roofGeo.attributes.position;
    for (let v = 0; v < pA.count; v++) {
      if (pA.getY(v) < -0.55) pA.setY(v, -0.55);
    }
    roofGeo.computeVertexNormals();
  }
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x0a0705, roughness: 1 });

  const lobsters = [];
  const dens = [];
  for (let i = 0; i < n && pool.length; i++) {
    const cl = pool.length > 1 ? pool[(i + 1) % pool.length] : pool[0];

    // the crevice: an extra boulder pair on the cluster with a dark gap
    // under the big one's overhang. The angle is drawn once; if the spot is
    // too shallow or too close to the eel, it walks the rim by golden-angle
    // steps (no further draws, so the stream stays fixed-width per lobster).
    let a = rand() * Math.PI * 2 + (pool.length > 1 ? 0 : i * Math.PI);
    let x = 0, z = 0, y = 0;
    for (let k = 0; k < 12; k++) {
      x = cl.x + Math.cos(a) * cl.r * 0.6;
      z = cl.z + Math.sin(a) * cl.r * 0.6;
      y = islandHeight(x, z);
      const eelClear = (reef.eelDens || (reef.eelDen ? [reef.eelDen] : []))
        .every((d) => Math.hypot(x - d.x, z - d.z) > 3.5);
      if (y < -1.3 && eelClear) break;
      a += 2.399963; // the golden angle
    }
    // the mouth looks OUTWARD, over the sandy apron the garden stands in:
    // the thicket grows inward of the den, and a crevice facing into it
    // opens onto staghorn, not water. Out here the antennae read against
    // open sand, and the night walk crosses ground a lobster can walk.
    const heading = a + (rand() - 0.5) * 0.9;
    const dx = Math.cos(heading), dz = Math.sin(heading);

    const rockYaw = rand() * Math.PI * 2;
    const rj1 = rand() * 0.25, rj2 = rand() * 0.2;
    const rock = new THREE.Mesh(rockGeo, rockMat);
    rock.scale.set(1.35 + rj1, 0.66 + rj2, 1.15 + rj1 * 0.5);
    rock.position.set(x, y - 0.16, z);
    rock.rotation.y = rockYaw;
    group.add(rock);

    // Where the boulder's face actually is on the mouth bearing, measured on
    // the vertices: the fbm rock is anything but round, and a lobe swung
    // across the bearing by the random yaw once swallowed mouth, dark gap and
    // antennae whole — a den with nothing showing at all. rotation.y = ψ maps
    // local (lx, lz) to world (lx cosψ + lz sinψ, -lx sinψ + lz cosψ), so a
    // scaled vertex's projection onto the world bearing h collapses to
    // sx·lx·cos(ψ+h) + sz·lz·sin(ψ+h).
    let reach = 0;
    {
      const pA = rockGeo.attributes.position;
      const pc = Math.cos(rockYaw + heading), ps = Math.sin(rockYaw + heading);
      for (let v = 0; v < pA.count; v++) {
        reach = Math.max(reach,
          rock.scale.x * pA.getX(v) * pc + rock.scale.z * pA.getZ(v) * ps);
      }
    }

    // The pocket: half a metre of sheltered sand in front of the face, under
    // the ledge. The animal LIVES here — tucked at the back wall when denned,
    // sliding out over the threshold to walk — and no part of it ever shares
    // space with a rock. The mouth is the threshold at the drip line.
    const mouth = { x: x + dx * (reach + 0.72), z: z + dz * (reach + 0.72) };
    mouth.y = islandHeight(mouth.x, mouth.z);

    // the ledge: flat ceiling 17cm over the sand (a crouched lobster stands
    // 14cm to its horn tips), lumpy rock above, heeled back into the boulder
    const roof = new THREE.Mesh(roofGeo, rockMat);
    roof.scale.set(0.58, 0.34, 0.52);
    roof.position.set(
      x + dx * (reach - 0.10), mouth.y + 0.175 + 0.55 * 0.34,
      z + dz * (reach - 0.10));
    roof.rotation.y = Math.PI / 2 - heading; // widest lobes lie across the mouth
    group.add(roof);

    // a smaller stone shoulders the pocket on one side, clear of the tail's
    // turning circle
    const stone = new THREE.Mesh(rockGeo, rockMat);
    stone.scale.set(0.5, 0.38, 0.45);
    stone.position.set(
      x - dz * 0.85 + dx * (reach + 0.05), y - 0.10,
      z + dx * 0.85 + dz * (reach + 0.05));
    stone.rotation.y = rockYaw + 1.35;
    group.add(stone);

    // the dark of the crevice: a thin black lens plastered over the boulder
    // face at the back of the pocket, so the recess reads bottomless and the
    // denned body sits silhouetted in front of it, not inside it
    const gap = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), darkMat);
    gap.scale.set(0.07, 0.15, 0.34);
    gap.position.set(x + dx * (reach - 0.02), mouth.y + 0.10, z + dz * (reach - 0.02));
    gap.rotation.y = -heading;
    group.add(gap);

    const den = { x, z, y, heading, dx, dz, mouth, reach, cluster: cl };
    dens.push(den);

    // the animal, its size and temperament off the same stream
    const size = 0.88 + rand() * 0.3;
    const boldness = rand();
    const phase = rand() * Math.PI * 2;
    // versicolor's sea-green, jittered the same two draws as ever so the
    // seeded stream never moves
    const tint = new THREE.Color(0x2e6f60);
    tint.offsetHSL((rand() - 0.5) * 0.04, 0, (rand() - 0.5) * 0.06);
    const rig = buildLobster(rand, tint);
    rig.group.scale.setScalar(size);
    group.add(rig.group);

    lobsters.push({
      rig, den, size, boldness, phase,
      state: 'den', out: 0,
      pos: new THREE.Vector2(mouth.x - dx * SLIDE, mouth.z - dz * SLIDE),
      yaw: heading, target: null,
      gait: 0, gaitAmp: 0, pawK: 0, pitch: 0,
      curlK: 0, curlTarget: 0, flipT: 0, flipVx: 0, flipVz: 0, flipY: 0,
      twoPulse: false,
      antK: 0, timer: 2 + boldness * 3, fright: 0, forceOut: 0,
      seq: 0, // the counter behind the runtime hash
      skip: 0, tick: 0, // gate state
    });
  }

  // runtime variety without seeded draws: a counter hash per lobster, so the
  // update body stays gate-safe (see the header note)
  const hash = (L, k) => {
    const s = Math.sin((L.seq + k) * 127.1 + L.phase * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };

  // where the body sits while denned, emerging or backing in: on the den
  // axis under the ledge, `out` of the way out (0 tucked at the pocket's
  // back wall, 1 on the threshold) — always on sand, never inside rock
  function seatPos(L) {
    const d = L.den;
    L.pos.set(d.mouth.x - d.dx * SLIDE * (1 - L.out),
      d.mouth.z - d.dz * SLIDE * (1 - L.out));
  }

  function pickTarget(L) {
    const d = L.den;
    const roam = Math.min(d.cluster.r * 0.9 + 2, 7);
    const tide = uniforms.uTide.value;
    for (let k = 0; k < 6; k++) {
      L.seq++;
      // forage the open apron the mouth looks over, not the thicket behind
      const a = d.heading + (hash(L, 0.3) - 0.5) * 2.4;
      const r = 1.3 + hash(L, 0.7) * (roam - 1.3);
      const x = d.mouth.x + Math.cos(a) * r, z = d.mouth.z + Math.sin(a) * r;
      if (islandHeight(x, z) > tide - 0.6) continue;         // stays under water
      if (Math.hypot(x - d.x, z - d.z) < d.reach + 0.5) continue; // clear of the pile
      return { x, z };
    }
    return { x: d.mouth.x + d.dx * 1.2, z: d.mouth.z + d.dz * 1.2 };
  }

  function stepLobster(L, t, dt) {
    const d = L.den;
    const g = L.rig.group;
    const night = uniforms.uNightF.value;
    const tide = uniforms.uTide.value;
    const h = islandHeight(L.pos.x, L.pos.y);
    const bodyY = h + L.rig.standY * L.size;
    const pd = Math.hypot(player.pos.x - L.pos.x,
      player.pos.y - bodyY, player.pos.z - L.pos.y);

    L.fright = Math.max(L.fright - dt, 0);
    L.forceOut = Math.max(L.forceOut - dt, 0); // rouse() holds the day gate open
    L.timer -= dt;

    // ---- the states
    if (L.state === 'den') {
      L.out += (0 - L.out) * Math.min(dt * 2.5, 1);
      seatPos(L);
      L.yaw = d.heading;
      if (L.timer <= 0) {
        L.seq++;
        L.timer = 4 + hash(L, 0.1) * 5;
        // nocturnal bias: the bolder animal stirs at dusk, the shy one waits
        // for full dark, and neither comes out with the diver at the door
        if ((night > 0.62 - L.boldness * 0.22 || L.forceOut > 0)
          && L.fright <= 0 && pd > TRACK_R + 0.5) {
          L.state = 'emerge';
        }
      }
    } else if (L.state === 'emerge') {
      L.out = Math.min(L.out + dt / 2.2, 1);
      seatPos(L);
      L.gait += dt * 5;
      if (pd < SHY_R) { L.state = 'denning'; L.fright = 18; }
      else if (L.out >= 1) { L.state = 'walk'; L.target = pickTarget(L); }
    } else if (L.state === 'walk' || L.state === 'return') {
      const home = L.state === 'return';
      const tx = home ? d.mouth.x : L.target.x;
      const tz = home ? d.mouth.z : L.target.z;
      const ddx = tx - L.pos.x, ddz = tz - L.pos.y;
      const dist = Math.hypot(ddx, ddz);
      const speed = (home ? RETREAT : WALK) * L.size;
      if (dist > 0.14) {
        const targetYaw = Math.atan2(-ddz, ddx);
        let dy = targetYaw - L.yaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        L.yaw += dy * Math.min(dt * 2.2, 1);
        const nx = L.pos.x + (ddx / dist) * speed * dt;
        const nz = L.pos.y + (ddz / dist) * speed * dt;
        if (islandHeight(nx, nz) > tide - 0.45) {
          L.target = pickTarget(L); // wandered toward the dry: turn back in
        } else {
          L.pos.set(nx, nz);
        }
        L.gait += dt * (5 + speed * 26);
      } else if (home) {
        L.state = 'denning';
      } else {
        L.seq++;
        L.state = 'pick';
        L.timer = 4 + hash(L, 0.5) * 5;
      }
      if (!home && night < 0.35 && !L.forceOut) L.state = 'return'; // dawn: go home
      if (pd < FLIP_R) startFlip(L);
      else if (!home && pd < SHY_R) L.state = 'retreat';
    } else if (L.state === 'pick') {
      L.gait += dt * 2.4;
      if (L.timer <= 0) {
        if (night < 0.35 && !L.forceOut) L.state = 'return';
        else { L.state = 'walk'; L.target = pickTarget(L); }
      }
      if (pd < FLIP_R) startFlip(L);
      else if (pd < SHY_R) L.state = 'retreat';
    } else if (L.state === 'retreat') {
      // backing toward the mouth, face and antennae held on the diver
      const ddx = d.mouth.x - L.pos.x, ddz = d.mouth.z - L.pos.y;
      const dist = Math.hypot(ddx, ddz);
      const face = Math.atan2(-(player.pos.z - L.pos.y), player.pos.x - L.pos.x);
      let dy = face - L.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      L.yaw += dy * Math.min(dt * 3, 1);
      if (dist > 0.10) {
        L.pos.x += (ddx / dist) * RETREAT * L.size * dt;
        L.pos.y += (ddz / dist) * RETREAT * L.size * dt;
        L.gait -= dt * 10; // the legs row the other way
      } else {
        L.state = 'denning';
        L.fright = 20;
      }
      if (pd < FLIP_R) startFlip(L);
      else if (pd > TRACK_R && night > 0.4) { L.state = 'walk'; L.target = pickTarget(L); }
    } else if (L.state === 'flip') {
      L.flipT += dt;
      // the pulse: everything at once, then water drag takes it all back
      L.pos.x += L.flipVx * dt;
      L.pos.y += L.flipVz * dt;
      const drag = Math.exp(-dt * 6);
      L.flipVx *= drag;
      L.flipVz *= drag;
      L.flipY = Math.sin(Math.min(L.flipT / 0.55, 1) * Math.PI) * 0.07;
      L.curlTarget = L.flipT < 0.16 ? 1
        : L.flipT < 0.30 ? 0.25
          : (L.twoPulse && L.flipT < 0.44) ? 1 : 0;
      if (islandHeight(L.pos.x, L.pos.y) > tide - 0.45
        || Math.hypot(L.pos.x - d.x, L.pos.y - d.z) < d.reach + 0.35) {
        L.flipVx = 0;
        L.flipVz = 0; // fetched up against the shallows or its own pile
      }
      if (L.flipT > 0.75) {
        L.flipY = 0;
        L.state = 'return';
        L.fright = 30;
      }
    } else if (L.state === 'denning') {
      // antennae-last: the body slides in facing out, whips still in the water
      let dy = d.heading - L.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      L.yaw += dy * Math.min(dt * 2.5, 1);
      L.out = Math.max(L.out - dt / 1.6, 0);
      seatPos(L);
      L.gait -= dt * 7;
      if (L.out <= 0.02) {
        L.state = 'den';
        L.seq++;
        L.timer = 5 + hash(L, 0.9) * 6;
      }
    }

    function startFlip(L2) {
      L2.state = 'flip';
      L2.flipT = 0;
      L2.seq++;
      L2.twoPulse = hash(L2, 0.2) < 0.5;
      // a tail flip goes where the tail points: straight backwards
      L2.flipVx = -Math.cos(L2.yaw) * FLIP_V * L2.size;
      L2.flipVz = Math.sin(L2.yaw) * FLIP_V * L2.size;
      L2.fright = 30;
    }

    // ---- carriage
    const walking = L.state === 'walk' || L.state === 'return' || L.state === 'retreat'
      || L.state === 'emerge' || L.state === 'denning';
    L.gaitAmp += ((walking ? 1 : L.state === 'pick' ? 0.15 : 0) - L.gaitAmp)
      * Math.min(dt * 4, 1);
    L.pawK += ((L.state === 'pick' ? 1 : 0) - L.pawK) * Math.min(dt * 3, 1);
    L.pitch += ((L.state === 'pick' ? -0.09 : L.state === 'flip' ? 0.10 : 0) - L.pitch)
      * Math.min(dt * 3, 1);
    L.curlK += ((L.state === 'flip' ? L.curlTarget : 0) - L.curlK)
      * Math.min(dt * (L.state === 'flip' ? 16 : 5), 1);

    L.rig.poseLegs(L.gait, L.gaitAmp, 0.55, L.pawK, 1 - L.out);
    L.rig.curl(L.curlK);
    L.rig.body.rotation.z = L.pitch;

    const gh = islandHeight(L.pos.x, L.pos.y);
    // denned it crouches, hips low over the sand, well under the ledge
    const crouch = 1 - (1 - L.out) * 0.22;
    g.position.set(
      L.pos.x,
      gh + L.rig.standY * L.size * crouch
        + Math.abs(Math.sin(L.gait * 0.5)) * 0.006 * L.gaitAmp + L.flipY,
      L.pos.y
    );
    g.rotation.y = L.yaw;

    // ---- the antennae: the part of the animal that is always awake.
    // Denned they sweep the water slowly; inside six metres they swing onto
    // the diver's bearing and hold it; threatened they aim like lances.
    const denned = L.state === 'den' || L.state === 'denning' || L.state === 'emerge';
    const threat = L.state === 'retreat' || L.state === 'flip';
    const track = pd < TRACK_R && !threat ? 1 : 0;
    L.antK += ((track || threat ? 1 : 0) - L.antK) * Math.min(dt * 2.2, 1);
    // the diver's bearing in the body's own frame (+x forward)
    const cy = Math.cos(L.yaw), sy = Math.sin(L.yaw);
    const wx = player.pos.x - L.pos.x, wz = player.pos.z - L.pos.y;
    const lx = wx * cy - wz * sy, lz = wx * sy + wz * cy;
    const psi = THREE.MathUtils.clamp(Math.atan2(-lz, lx), -1.05, 1.05);
    const spread = denned ? 0.14 : threat ? 0.10 : 0.30;
    const rate = denned ? 0.55 : 0.4;
    for (let k = 0; k < L.rig.antennae.length; k++) {
      const ant = L.rig.antennae[k];
      const sweep = Math.sin(t * rate + L.phase + k * Math.PI) * (denned ? 0.17 : 0.11);
      const base = -ant.side * spread + sweep * (1 - L.antK);
      const aimed = psi - ant.side * 0.12 + sweep * 0.25;
      ant.pivot.rotation.y = base + (aimed - base) * L.antK;
      ant.pivot.rotation.z = (threat ? -0.10 : 0.02)
        + Math.sin(t * 0.9 + L.phase + k * 2.4) * 0.035;
    }
    for (let k = 0; k < L.rig.antennules.length; k++) {
      L.rig.antennules[k].pivot.rotation.z = Math.sin(t * 3.3 + L.phase + k * 2.1) * 0.1;
    }
    for (let k = 0; k < L.rig.palps.length; k++) {
      L.rig.palps[k].rotation.z = (L.pawK + 0.25) * Math.sin(t * 5.1 + k * 2.6) * 0.12;
    }
  }

  function update(t, dt) {
    for (const L of lobsters) {
      // the sealife gate: asleep past 90 m banking the time, quarter rate in
      // the 26-90 m band, full rate close in. The update body above draws no
      // seeded rand(), so gating changes nothing but far-off choreography.
      const ddx = L.den.x - player.pos.x, ddz = L.den.z - player.pos.z;
      const d2 = ddx * ddx + ddz * ddz;
      L.rig.group.visible = d2 < FAR2 * 1.3;
      if (d2 > FAR2) { L.skip = Math.min(L.skip + dt, 2); continue; }
      if (d2 > MID2 && (L.tick = (L.tick + 1) & 3) !== 0) {
        L.skip = Math.min(L.skip + dt, 2);
        continue;
      }
      const step = dt + L.skip;
      L.skip = 0;
      stepLobster(L, t, step);
    }
  }

  return {
    group, update, lobsters, dens,
    // send the nth lobster out right now, whatever the hour (the bats'
    // roost-burst convention): fright cleared, the day gate held open for a
    // while. It still backs in if you press inside 2.5 m.
    rouse(i = 0) {
      const L = lobsters[i % Math.max(lobsters.length, 1)];
      if (!L) return 'no lobster on this island';
      L.fright = 0;
      L.forceOut = 50;
      if (L.state === 'den' || L.state === 'denning') L.state = 'emerge';
      return { state: L.state, out: +L.out.toFixed(2), forcedSeconds: 50 };
    },
    pos: (i = 0) => {
      const L = lobsters[i % Math.max(lobsters.length, 1)];
      if (!L) return null;
      return {
        x: L.pos.x, z: L.pos.y, state: L.state,
        out: +L.out.toFixed(2), depth: +(-L.den.mouth.y).toFixed(1),
      };
    },
  };
}
