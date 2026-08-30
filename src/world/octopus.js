// The reef octopus's brain. One animal, denned among the coral-garden
// boulders (sited off the reef's already-drawn cluster data, the way the
// moray's den is, but paid for from a fresh subSeed('octopus') stream so the
// reef's own draws are untouched). By day it is a pair of gold eyes and two
// stirring arm tips in a crevice; by night it creeps between rocks and
// stations itself on one, feeling into cracks one arm at a time. Come at it
// looking and it freezes and matches the substrate — you have to already
// know it is there — crowd it and it jets away mantle-first, or inks and
// slips home when the water it wanted is full of rock.
//
// The update body draws NO seeded rand(): every layout decision below is
// paid at build, and runtime whimsy (which arm probes next, dwell times)
// rides Math.random, so the far-off gate can bank and hand over time without
// moving anything another system will ever read. Body is src/creatures/
// octopus.js; this file only decides.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';
import { uniforms } from '../core/env.js';
import { islandHeight, shoreRadius } from './island.js';
import { holdUnder, swimBody } from './swim.js';
import { reefGeometry, reefMaterial } from './reef.js';
import { buildOctopusMesh, buildInkCloud } from '../creatures/octopus.js';

const _q = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0);

// what the skin borrows when it matches: boulder pink-grey over the rocks,
// seagrass green in a meadow, bare sand anywhere else
const TONES = {
  boulder: { c: 0x8f8078, rough: 0.9 },
  grass: { c: 0x597a3c, rough: 0.72 },
  sand: { c: 0xd1b184, rough: 0.85 },
};

export function buildOctopus(player, reef) {
  const group = new THREE.Group();
  group.name = 'octopus';
  const rand = mulberry32(subSeed('octopus'));

  // ---- the den: among the boulders of a coral garden ----
  // The moray took the biggest cluster; the octopus takes the next one down
  // when the island grew more than one, so the two ambushes are two swims.
  const clusters = reef.clusters.length
    ? [...reef.clusters].sort((a, b) => b.r - a.r)
    : [{ x: shoreRadius(0) + 20, z: 0, r: 4, h: -3 }];
  const cl = clusters[Math.min(1, clusters.length - 1)];

  let dx = cl.x, dz = cl.z, dh = cl.h, dAz = 0;
  for (let i = 0; i < 24; i++) {
    const az = rand() * Math.PI * 2;
    const rr = cl.r * (0.35 + rand() * 0.25);
    const x = cl.x + Math.cos(az) * rr, z = cl.z + Math.sin(az) * rr;
    const h = islandHeight(x, z);
    dx = x; dz = z; dh = h; dAz = az;
    if (h < -1.3 && h > -6.5) break;
  }
  const heading = dAz + Math.PI * (0.7 + rand() * 0.6);
  const den = { x: dx, z: dz, y: dh, heading };

  // two stones leaning apart, the dark gap between them facing `heading`;
  // the same weathered boulder the reef grows, so the den is of its garden
  const rockG = reefGeometry('rock');
  const rockMat = reefMaterial('rock');
  rockG.computeBoundingBox();
  const rockTopL = rockG.boundingBox.max.y;
  const obstacles = []; // { x, z, r } — what a jet must not fly through
  const perp = heading + Math.PI / 2;
  const stone = (ox, oz, s, ys) => {
    const m = new THREE.Mesh(rockG, rockMat);
    m.position.set(ox, islandHeight(ox, oz) - 0.18, oz);
    m.scale.set(s, ys, s);
    m.rotation.y = rand() * Math.PI * 2;
    m.updateMatrix();
    m.matrixAutoUpdate = false;
    group.add(m);
    obstacles.push({ x: ox, z: oz, r: s * 1.05 });
    return m;
  };
  // the stones are unit-radius boulders before scale, so the offsets below
  // leave a walkable dark slot about a body wide between their surfaces
  stone(dx + Math.cos(perp) * 1.0 - Math.cos(heading) * 0.3,
    dz + Math.sin(perp) * 1.0 - Math.sin(heading) * 0.3,
    0.78 + rand() * 0.14, 0.62 + rand() * 0.14);
  stone(dx - Math.cos(perp) * 0.95 - Math.cos(heading) * 0.24,
    dz - Math.sin(perp) * 0.95 - Math.sin(heading) * 0.24,
    0.66 + rand() * 0.12, 0.55 + rand() * 0.12);

  // ---- the hunt stations: two low rocks it works at night ----
  const stations = [];
  for (let n = 0; n < 2; n++) {
    let sx = dx, sz = dz, sh = dh, ss = 0.6, sy = 0.5;
    for (let i = 0; i < 16; i++) {
      const az = rand() * Math.PI * 2;
      const rr = cl.r * (0.45 + rand() * 0.45);
      const x = cl.x + Math.cos(az) * rr, z = cl.z + Math.sin(az) * rr;
      const h = islandHeight(x, z);
      sx = x; sz = z; sh = h;
      if (h < -1.3 && Math.hypot(x - dx, z - dz) > 2.5) break;
    }
    ss = 0.55 + rand() * 0.2;
    sy = 0.42 + rand() * 0.16;
    const m = new THREE.Mesh(rockG, rockMat);
    m.position.set(sx, sh - 0.15, sz);
    m.scale.set(ss, sy, ss);
    m.rotation.y = rand() * Math.PI * 2;
    m.updateMatrix();
    m.matrixAutoUpdate = false;
    group.add(m);
    obstacles.push({ x: sx, z: sz, r: ss * 1.0 });
    stations.push({ x: sx, z: sz, y: sh - 0.15 + rockTopL * sy * ss });
  }
  // the moray's rock is furniture a jet must round too
  if (reef.eelDen) obstacles.push({ x: reef.eelDen.x, z: reef.eelDen.z, r: 1.5 });

  const size = 0.9 + rand() * 0.35;
  // where it actually sits when denned: at the slot's mouth, eyes out
  const mouthX = dx + Math.cos(heading) * 0.35;
  const mouthZ = dz + Math.sin(heading) * 0.35;

  // ---- the body ----
  const rig = buildOctopusMesh();
  rig.group.scale.setScalar(size);
  group.add(rig.group);
  const ink = buildInkCloud();
  group.add(ink.group);
  const body = swimBody(rig.extent.up * size, rig.extent.down * size, 0.1, 0.05);

  // ---- the mind ----
  let st = 'den';
  let X = mouthX, Z = mouthZ;
  let Y = islandHeight(X, Z) + 0.012 * size;
  let yaw = -heading;
  let yawT = yaw;
  let dwell = 0, probeT = 0, relT = 0;
  let hideT = 0, inkCool = 0, jetT = 0;
  let vx = 0, vz = 0, spd = 0;
  let target = null; // creep: { x, z, y, after }
  let stationIx = 0;

  rig.posture('den');
  rig.setMatch(0.45, TONES.boulder.c, TONES.boulder.rough);

  const night = () => uniforms.uNightF.value > 0.45;
  const groundAt = (x, z) => islandHeight(x, z) + 0.012 * size;

  const substrate = (x, z) => {
    for (const o of obstacles) {
      if (Math.hypot(x - o.x, z - o.z) < o.r + 0.55) return TONES.boulder;
    }
    for (const m of reef.meadows) {
      if (Math.hypot(x - m.x, z - m.z) < m.r) return TONES.grass;
    }
    return TONES.sand;
  };

  const enterMatch = () => {
    st = 'match';
    relT = 0;
    const tone = substrate(X, Z);
    rig.posture('match');
    rig.setMatch(1, tone.c, tone.rough);
  };

  // a jet wants ~8m of open water; sample the path a metre at a time and
  // refuse any line that runs into rock or up onto the flats. Furniture the
  // animal is already sitting on does not count: a jet climbs, so it clears
  // its own rock, and a check that counted it could never say yes at all.
  const pathClear = (cx, cz) => {
    const obs = obstacles.filter((o) => Math.hypot(X - o.x, Z - o.z) > o.r + 0.4);
    for (let k = 1; k <= 8; k++) {
      const px = X + cx * k, pz = Z + cz * k;
      if (islandHeight(px, pz) > -0.9) return false;
      for (const o of obs) {
        if (Math.hypot(px - o.x, pz - o.z) < o.r + 0.5) return false;
      }
    }
    return true;
  };

  const enterInk = () => {
    st = 'ink';
    ink.fire(X, Y + 0.2 * size, Z);
    inkCool = 25;
    // the dart home: mantle-first at the crevice
    const hx = mouthX - X;
    const hz = mouthZ - Z;
    const d = Math.hypot(hx, hz) || 1e-4;
    vx = hx / d; vz = hz / d;
    spd = 10;
    yawT = Math.atan2(vz, -vx);
    rig.posture('jet');
    rig.setMatch(0);
  };

  const tryJet = () => {
    const ax = X - player.pos.x, az2 = Z - player.pos.z;
    const base = Math.atan2(az2, ax);
    for (const off of [0, 0.6, -0.6, 1.1, -1.1, 1.7, -1.7]) {
      const cx = Math.cos(base + off), cz = Math.sin(base + off);
      if (pathClear(cx, cz)) {
        st = 'jet';
        vx = cx; vz = cz;
        spd = 20;
        jetT = 0;
        yawT = Math.atan2(cz, -cx); // mantle leads: local -x down the travel
        rig.posture('jet');
        rig.setMatch(0);
        return;
      }
    }
    if (inkCool <= 0) enterInk();
    // ink still settling from last time: hold the freeze instead
  };

  const goCreep = (tgt) => {
    st = 'creep';
    target = tgt;
    rig.posture('creep');
    rig.setMatch(0);
  };

  const homeTgt = () => ({ x: mouthX, z: mouthZ, y: null, after: 'den' });
  const nextStationTgt = () => {
    stationIx = (stationIx + 1 + (Math.random() < 0.3 ? 1 : 0)) % stations.length;
    const s = stations[stationIx];
    return { x: s.x, z: s.z, y: s.y + 0.012 * size, after: 'hunt' };
  };

  // ------------------------------------------------------------- the tick
  // Gated like the reef schools: asleep past 90m banking up to 2s, quarter
  // rate from 26m out, full rate close in. Threats can only fire close in,
  // so the banked handover only ever plays out idle choreography.
  let _skip = 0, _tick = 0;

  function update(t, dt) {
    const ddx = den.x - player.pos.x, ddz = den.z - player.pos.z;
    const d2 = ddx * ddx + ddz * ddz;
    if (d2 > 8100) { _skip = Math.min(_skip + dt, 2); return; }
    if (d2 > 676 && (_tick = (_tick + 1) & 3) !== 0) {
      _skip = Math.min(_skip + dt, 2);
      return;
    }
    const step = dt + _skip;
    _skip = 0;

    inkCool = Math.max(inkCool - step, 0);
    hideT = Math.max(hideT - step, 0);

    const pdx = X - player.pos.x, pdy = Y - player.pos.y, pdz = Z - player.pos.z;
    const pd = Math.sqrt(pdx * pdx + pdy * pdy + pdz * pdz);
    // is the diver looking at it? (their forward, against the line to it)
    const cp = Math.cos(player.pitch);
    const lx = -Math.sin(player.yaw) * cp, ly = Math.sin(player.pitch),
      lz = -Math.cos(player.yaw) * cp;
    const facing = pd > 0.01
      && (lx * pdx + ly * pdy + lz * pdz) / pd > 0.55;

    if (st === 'den') {
      X += (mouthX - X) * Math.min(step * 2, 1);
      Z += (mouthZ - Z) * Math.min(step * 2, 1);
      Y += (groundAt(X, Z) - Y) * Math.min(step * 3, 1);
      yawT = -heading;
      if (pd < 6 && facing) enterMatch();
      else if (pd < 1.6) tryJet();
      else if (night() && hideT <= 0) goCreep(nextStationTgt());
    } else if (st === 'creep') {
      const tx = target.x - X, tz = target.z - Z;
      const d = Math.hypot(tx, tz);
      if (d < 0.3) {
        st = target.after;
        if (st === 'hunt') {
          rig.posture('hunt');
          rig.setMatch(0);
          dwell = 20 + Math.random() * 25;
          probeT = 0;
        } else {
          rig.posture('den');
          rig.setMatch(0.45, TONES.boulder.c, TONES.boulder.rough);
        }
      } else {
        yawT = Math.atan2(-tz, tx);
        const sp = 0.3 * size;
        X += Math.cos(yaw) * sp * step;
        Z += -Math.sin(yaw) * sp * step;
        const wantY = target.y !== null && d < 1.2 ? target.y : groundAt(X, Z);
        Y += (wantY - Y) * Math.min(step * 3, 1);
        if (!night() && target.after === 'hunt') target = homeTgt();
      }
      if (pd < 6 && facing) enterMatch();
      else if (pd < 1.6) tryJet();
    } else if (st === 'hunt') {
      const s = stations[stationIx];
      X += (s.x - X) * Math.min(step * 2, 1);
      Z += (s.z - Z) * Math.min(step * 2, 1);
      Y += (s.y + 0.012 * size - Y) * Math.min(step * 3, 1);
      probeT -= step;
      if (probeT <= 0) {
        rig.posture('hunt'); // hands the last probing arm its targets back
        rig.probe.arm = 1 + Math.floor(Math.random() * 6);
        rig.probe.ph = Math.random() * 3;
        probeT = 5 + Math.random() * 4;
        yawT = yaw + (Math.random() - 0.5) * 0.7; // shuffle round the rock
      }
      dwell -= step;
      if (pd < 6 && facing) enterMatch();
      else if (pd < 1.6) tryJet();
      else if (!night()) goCreep(homeTgt());
      else if (dwell <= 0) goCreep(nextStationTgt());
    } else if (st === 'match') {
      // frozen mid-substrate; it holds while you close, and only lets go
      // once you have been gone a while
      if (pd < 1.6) tryJet();
      else if (pd > 7.5) {
        relT += step;
        if (relT > 2.5) {
          rig.setMatch(0);
          if (night()) goCreep(nextStationTgt());
          else goCreep(homeTgt());
        }
      } else relT = 0;
    } else if (st === 'jet') {
      jetT += step;
      spd *= Math.exp(-2.5 * step);
      X += vx * spd * step;
      Z += vz * spd * step;
      const g = islandHeight(X, Z);
      const wantY = g + 0.55 * size;
      Y += (wantY - Y) * Math.min(step * 3, 1);
      Y = holdUnder(Y, X, Z, g, body);
      yawT = Math.atan2(vz, -vx);
      if (spd < 1.4 || jetT > 2.2) {
        Y = groundAt(X, Z);
        enterMatch(); // land and melt into somewhere new
      }
    } else if (st === 'ink') {
      spd *= Math.exp(-3.2 * step);
      X += vx * spd * step;
      Z += vz * spd * step;
      const g = islandHeight(X, Z);
      Y += (g + 0.3 * size - Y) * Math.min(step * 4, 1);
      Y = holdUnder(Y, X, Z, g, body);
      const hd = Math.hypot(mouthX - X, mouthZ - Z);
      if (hd < 0.35 || spd < 0.9) {
        st = 'den';
        hideT = 14;
        rig.posture('den');
        rig.setMatch(0.6, TONES.boulder.c, TONES.boulder.rough);
      }
    }

    let dy = yawT - yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    yaw += dy * Math.min(step * (st === 'jet' || st === 'ink' ? 6 : 2.5), 1);

    rig.group.position.set(X, Y, Z);
    _q.setFromAxisAngle(_up, yaw);
    rig.group.quaternion.copy(_q);
    rig.update(t, step);
    ink.update(step);
  }

  return {
    group, update, den, stations, rig, ink,
    state: () => st,
    matchK: () => rig.matchK(),
    pos: () => ({ x: X, y: Y, z: Z, state: st }),
    // tooling: push it into a state without swimming up to it
    force(kind) {
      if (kind === 'match') enterMatch();
      else if (kind === 'jet') tryJet();
      else if (kind === 'ink') { inkCool = 0; enterInk(); }
      else if (kind === 'hunt') {
        st = 'hunt';
        rig.posture('hunt');
        rig.setMatch(0);
        dwell = 30;
        probeT = 0;
      } else if (kind === 'den') {
        st = 'den';
        hideT = 0;
        rig.posture('den');
        rig.setMatch(0.45, TONES.boulder.c, TONES.boulder.rough);
      } else if (kind === 'creep') goCreep(nextStationTgt());
      return st;
    },
  };
}
