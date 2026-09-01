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
import { holdUnder, swimBody, swimCeiling } from './swim.js';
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

// `tag` keys this animal's own seed stream (octopus 0 keeps the classic
// 'octopus' stream, so old islands keep their old resident); `clusterIdx`
// walks the garden size order so a colony of them never shares a den.
export function buildOctopus(player, reef, tag = '', clusterIdx = 1) {
  const group = new THREE.Group();
  group.name = 'octopus' + tag;
  const rand = mulberry32(subSeed('octopus' + tag));

  // ---- the den: among the boulders of a coral garden ----
  // The moray took the biggest cluster; the octopuses take the next ones
  // down when the island grew more than one, so every ambush is its own swim.
  const clusters = reef.clusters.length
    ? [...reef.clusters].sort((a, b) => b.r - a.r)
    : [{ x: shoreRadius(0) + 20, z: 0, r: 4, h: -3 }];
  const cl = clusters[Math.min(clusterIdx, clusters.length - 1)];

  // metres of open sand around (x, z) beyond the nearest coral prop's own
  // footprint: the corals are seed-frozen and cannot move out of the den's
  // way, so the den moves out of theirs
  const clearOf = (x, z) => {
    let worst = Infinity;
    for (const o of reef.props || []) {
      const d = Math.hypot(x - o.x, z - o.z) - o.r;
      if (d < worst) worst = d;
    }
    return worst;
  };

  // site the den on the garden's skirt, scored by clearance: the core mound
  // is crowded with the reef's own boulders, and a den planted into one of
  // them buries the animal inside rock
  let dx = cl.x + cl.r * 0.75, dz = cl.z, dh = islandHeight(dx, dz), dAz = 0;
  let bestC = -Infinity;
  for (let i = 0; i < 40; i++) {
    const az = rand() * Math.PI * 2;
    const rr = cl.r * (0.55 + rand() * 0.3);
    const x = cl.x + Math.cos(az) * rr, z = cl.z + Math.sin(az) * rr;
    const h = islandHeight(x, z);
    if (h > -1.3 || h < -6.5) continue;
    const c = clearOf(x, z);
    if (c > bestC) { bestC = c; dx = x; dz = z; dh = h; dAz = az; }
    if (c > 2.4) break;
  }
  const heading = dAz + Math.PI * (0.7 + rand() * 0.6);
  const den = { x: dx, z: dz, y: dh, heading };

  // three stones make the den: two flanks and a back wall, the dark slot
  // between them opening along `heading`. Offsets come from the boulder's
  // MEASURED reach, not guessed ones — the first den's stones were placed by
  // eye and swallowed the animal whole.
  const rockG = reefGeometry('rock');
  const rockMat = reefMaterial('rock');
  rockG.computeBoundingBox();
  const bb = rockG.boundingBox;
  const rockTopL = bb.max.y;
  const rockRadL = Math.max(bb.max.x, -bb.min.x, bb.max.z, -bb.min.z);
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
    obstacles.push({ x: ox, z: oz, r: rockRadL * s });
    return m;
  };
  const HALF_SLOT = 0.5; // half the slot's width: a coiled body plus a hand
  {
    const s1 = 0.6 + rand() * 0.1, y1 = 0.6 + rand() * 0.12;
    stone(dx + Math.cos(perp) * (rockRadL * s1 + HALF_SLOT) - Math.cos(heading) * 0.25,
      dz + Math.sin(perp) * (rockRadL * s1 + HALF_SLOT) - Math.sin(heading) * 0.25, s1, y1);
    const s2 = 0.52 + rand() * 0.08, y2 = 0.52 + rand() * 0.1;
    stone(dx - Math.cos(perp) * (rockRadL * s2 + HALF_SLOT) - Math.cos(heading) * 0.2,
      dz - Math.sin(perp) * (rockRadL * s2 + HALF_SLOT) - Math.sin(heading) * 0.2, s2, y2);
    const s3 = 0.5 + rand() * 0.08, y3 = 0.72 + rand() * 0.12;
    stone(dx - Math.cos(heading) * (rockRadL * s3 + 0.55),
      dz - Math.sin(heading) * (rockRadL * s3 + 0.55), s3, y3);
  }

  // ---- the hunt stations: two low rocks it works at night ----
  const stations = [];
  for (let n = 0; n < 2; n++) {
    let sx = dx + 3, sz = dz, sh = islandHeight(dx + 3, dz), ss = 0.6, sy = 0.5;
    let bestS = -Infinity;
    for (let i = 0; i < 24; i++) {
      const az = rand() * Math.PI * 2;
      const rr = cl.r * (0.45 + rand() * 0.45);
      const x = cl.x + Math.cos(az) * rr, z = cl.z + Math.sin(az) * rr;
      const h = islandHeight(x, z);
      if (h > -1.3) continue;
      if (Math.hypot(x - dx, z - dz) < 2.5) continue;
      if (stations.length && Math.hypot(x - stations[0].x, z - stations[0].z) < 2) continue;
      const c = clearOf(x, z);
      if (c > bestS) { bestS = c; sx = x; sz = z; sh = h; }
      if (c > 1.2) break;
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
    obstacles.push({ x: sx, z: sz, r: rockRadL * ss });
    stations.push({ x: sx, z: sz, y: sh - 0.15 + rockTopL * sy * ss });
  }
  // the moray's rock is furniture a jet must round too, and so are the
  // garden's own chunky corals: a burst through a brain coral reads as a bug
  for (const d of reef.eelDens || (reef.eelDen ? [reef.eelDen] : [])) {
    obstacles.push({ x: d.x, z: d.z, r: 1.5 });
  }
  const jetProps = (reef.props || []).filter((o) =>
    Math.hypot(o.x - cl.x, o.z - cl.z) < cl.r + 12);

  const size = 0.9 + rand() * 0.35;
  // where it actually sits when denned: proud at the slot's mouth, eyes out
  const mouthX = dx + Math.cos(heading) * 0.5;
  const mouthZ = dz + Math.sin(heading) * 0.5;
  // and where it withdraws to behind its own ink: deeper in the slot
  const holdX = dx - Math.cos(heading) * 0.1;
  const holdZ = dz - Math.sin(heading) * 0.1;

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
  let dwell = 0, probeT = 0, relT = 0, nerveT = 0;
  let forayT = 10 + Math.random() * 12; // the first daytime walkabout comes soon
  let hideT = 0, inkCool = 0, jetT = 0;
  let vx = 0, vz = 0, spd = 0;
  let target = null; // creep: { x, z, y, after }
  let stationIx = 0;

  rig.posture('den');
  rig.setMatch(0.45, TONES.boulder.c, TONES.boulder.rough);

  const night = () => uniforms.uNightF.value > 0.45;
  const groundAt = (x, z) => islandHeight(x, z) + 0.012 * size;
  // where it rests at (x, z): a hunt rock's top when it is stationed on one,
  // the sand anywhere else — matching must settle onto whatever is under it
  const restAt = (x, z) => {
    for (const s of stations) {
      if (Math.hypot(x - s.x, z - s.z) < 0.9) return s.y + 0.012 * size;
    }
    return groundAt(x, z);
  };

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
    nerveT = 0;
    const tone = substrate(X, Z);
    rig.posture('match');
    rig.setMatch(1, tone.c, tone.rough);
  };

  // a jet wants ~8m of open water; sample the path a metre at a time and
  // refuse any line that runs into rock or up onto the flats. Furniture the
  // animal is already sitting on does not count: a jet climbs, so it clears
  // its own rock, and a check that counted it could never say yes at all.
  // `sparing` also refuses the diver's own bubble, so the polite lanes are
  // tried first and a burst through the mask is the last resort, not the
  // first.
  const pathClear = (cx, cz, sparing) => {
    const near = (list, pad) => list.filter((o) => Math.hypot(X - o.x, Z - o.z) > o.r + pad);
    const obs = near(obstacles, 0.4);
    const corals = near(jetProps, 0.2);
    for (let k = 1; k <= 8; k++) {
      const px = X + cx * k, pz = Z + cz * k;
      if (islandHeight(px, pz) > -0.9) return false;
      for (const o of obs) {
        if (Math.hypot(px - o.x, pz - o.z) < o.r + 0.35) return false;
      }
      for (const o of corals) {
        if (Math.hypot(px - o.x, pz - o.z) < o.r + 0.2) return false;
      }
      if (sparing && k <= 3
        && Math.hypot(px - player.pos.x, pz - player.pos.z) < 0.75) return false;
    }
    return true;
  };

  const enterInk = () => {
    st = 'ink';
    ink.fire(X, Y + 0.2 * size, Z);
    inkCool = 10;
    // the retreat behind the cloud: deep into the slot, mantle-first. From
    // the den itself that is a short withdraw, not a dart — pace it by how
    // far there is to go, or a zero-length dart reads as a teleport.
    const hx = holdX - X;
    const hz = holdZ - Z;
    const d = Math.hypot(hx, hz) || 1e-4;
    vx = hx / d; vz = hz / d;
    spd = Math.min(2.6 + d * 1.4, 8);
    jetT = 0;
    yawT = Math.atan2(vz, -vx);
    rig.posture('jet');
    rig.setMatch(0);
  };

  // The candidate lanes sweep the WHOLE circle, nearest-to-away first: a
  // cornered animal whose only open water is out the den mouth, past the
  // diver's shoulder, takes it — the first den never jetted at all, because
  // every lane it was willing to try pointed into its own stones.
  const JET_OFFS = [0, 0.6, -0.6, 1.1, -1.1, 1.7, -1.7, 2.2, -2.2, 2.7, -2.7, Math.PI];
  const tryJet = () => {
    const ax = X - player.pos.x, az2 = Z - player.pos.z;
    const base = Math.atan2(az2, ax);
    for (const sparing of [true, false]) {
      for (const off of JET_OFFS) {
        const cx = Math.cos(base + off), cz = Math.sin(base + off);
        if (!pathClear(cx, cz, sparing)) continue;
        st = 'jet';
        vx = cx; vz = cz;
        spd = 13.5;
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
      // hiding after an ink it stays tucked deep in the slot; settled again,
      // it oozes slowly in and out of the mouth on a half-minute breath, so
      // a denned octopus is a living thing and not a prop
      const out = hideT > 0 ? -0.15 : 0.5 + Math.sin(t * 0.06) * 0.18;
      X += (den.x + Math.cos(heading) * out - X) * Math.min(step * 1.5, 1);
      Z += (den.z + Math.sin(heading) * out - Z) * Math.min(step * 1.5, 1);
      Y += (groundAt(X, Z) - Y) * Math.min(step * 3, 1);
      yawT = -heading;
      if (hideT <= 0 && pd < 6 && facing) enterMatch();
      else if (pd < 1.6) tryJet();
      else if (night() && hideT <= 0) goCreep(nextStationTgt());
      else if (hideT <= 0 && (forayT -= step) <= 0) {
        // a denned octopus is not glued in: every half minute or so it walks
        // out to a rock, picks it over briefly, and ambles home — the den is
        // a base, and an animal that never leaves it reads as furniture
        goCreep(nextStationTgt());
      }
    } else if (st === 'creep') {
      const tx = target.x - X, tz = target.z - Z;
      const d = Math.hypot(tx, tz);
      if (d < 0.3) {
        st = target.after;
        if (st === 'hunt') {
          rig.posture('hunt');
          rig.setMatch(0);
          // a night station is worked over properly; a daytime foray is a
          // quick pick-over before the amble home
          dwell = night() ? 20 + Math.random() * 25 : 7 + Math.random() * 8;
          probeT = 0;
        } else {
          rig.posture('den');
          rig.setMatch(0.45, TONES.boulder.c, TONES.boulder.rough);
          forayT = 25 + Math.random() * 45;
        }
      } else {
        yawT = Math.atan2(-tz, tx);
        const sp = 0.38 * size;
        X += Math.cos(yaw) * sp * step;
        Z += -Math.sin(yaw) * sp * step;
        const wantY = target.y !== null && d < 1.2 ? target.y : groundAt(X, Z);
        Y += (wantY - Y) * Math.min(step * 3, 1);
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
      else if (dwell <= 0) goCreep(night() ? nextStationTgt() : homeTgt());
    } else if (st === 'match') {
      // frozen mid-substrate; it holds while you close, and only lets go
      // once you have been gone a while. A jet hands over here mid-water, so
      // the freeze also settles the body onto whatever it landed by. And a
      // diver PARKED on top of it breaks its nerve after a few breaths — a
      // camouflage that is not working is abandoned, so the encounter always
      // ends in motion, never in an hour of staring at a statue.
      Y += (restAt(X, Z) - Y) * Math.min(step * 2, 1);
      if (pd < 3) nerveT += step;
      else nerveT = Math.max(nerveT - step, 0);
      if (pd < 1.6 || nerveT > 7) tryJet();
      else if (pd > 7.5) {
        relT += step;
        if (relT > 2.5) {
          rig.setMatch(0);
          if (night()) goCreep(nextStationTgt());
          else goCreep(homeTgt());
        }
      } else relT = 0;
    } else if (st === 'jet') {
      // the gather, then the burst: the first quarter second barely moves
      // while the arms fold into the trail and the mantle fills, so the
      // launch reads as a squeeze instead of a teleport
      jetT += step;
      const gather = Math.min(jetT / 0.24, 1);
      spd *= Math.exp(-1.7 * step);
      X += vx * spd * gather * step;
      Z += vz * spd * gather * step;
      const g = islandHeight(X, Z);
      // the floor lives in the EASED target: a launching octopus starts on
      // the sand, below the swim clamp's bed, and clamping Y itself pops it
      // 20cm into the water on the first frame. Only the ceiling is hard —
      // the surface is the one line it must never cross mid-burst.
      const wantY = holdUnder(g + 0.55 * size, X, Z, g, body);
      Y += (wantY - Y) * Math.min(step * 2.5, 1);
      Y = Math.min(Y, swimCeiling(X, Z, g, body));
      yawT = Math.atan2(vz, -vx);
      if (spd < 1.1 || jetT > 2.6) enterMatch(); // land, melt in somewhere new
    } else if (st === 'ink') {
      jetT += step;
      const gather = Math.min(jetT / 0.14, 1);
      spd *= Math.exp(-2.6 * step);
      X += vx * spd * gather * step;
      Z += vz * spd * gather * step;
      const g = islandHeight(X, Z);
      // floor in the target, ceiling hard: same reasoning as the jet above
      const wantY = holdUnder(g + 0.3 * size, X, Z, g, body);
      Y += (wantY - Y) * Math.min(step * 3, 1);
      Y = Math.min(Y, swimCeiling(X, Z, g, body));
      const hd = Math.hypot(holdX - X, holdZ - Z);
      if (hd < 0.22 || spd < 0.5) {
        st = 'den';
        hideT = 10;
        rig.posture('den');
        rig.setMatch(0.6, TONES.boulder.c, TONES.boulder.rough);
      }
    }

    let dy = yawT - yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    yaw += dy * Math.min(step * (st === 'jet' || st === 'ink' ? 4.5 : 2.5), 1);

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
    // furniture grown by later builders (the lobsters' den ledges) that a
    // jet must round too: positions only, so this moves no seeded draw
    addObstacles(list, r = 1.3) {
      for (const o of list || []) obstacles.push({ x: o.x, z: o.z, r });
    },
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
