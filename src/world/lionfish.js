// The red lionfish's brain. One (sometimes two) per island, each denned
// under a big table coral on a coral garden's skirt, with a boulder for a
// back wall: by day it hangs head-down under the plate, sculling its
// pectorals in a slow drift; at dusk it cruises a few metres of the sandy
// apron and comes home at dawn. The character is what it does NOT do: it
// never flees. Swim inside four and a half metres and it turns to face you,
// flares its pectoral fans into a cape and raises the thirteen dorsal spines
// at you, quivering; press inside two metres and it backs slowly deeper
// under its ledge, still squared up, and stops at the back wall.
//
// The body is built in src/creatures/lionfish.js; this is the brain. Every
// seeded value comes from a fresh subSeed('lionfish') stream — garden,
// site, heading, furniture, size, temperament — so no other system on the
// island moves. The runtime rolls Math.random() for wander targets and
// timers, so the update body draws no seeded rand() and is safe to gate
// (the sealife.js pattern: a far-off fish banks its skipped dt and hands it
// over on wake).

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';
import { uniforms } from '../core/env.js';
import { islandHeight } from './island.js';
import { reefGeometry, reefMaterial } from './reef.js';
import { holdUnder, swimBody } from './swim.js';
import { buildLionfishMesh } from '../creatures/lionfish.js';

const DISPLAY_R = 4.5;  // squares up to the diver inside this
const PRESS_R = 1.9;    // backs deeper under the ledge inside this
const RELAX_R = 6.5;    // stands down once the diver is back out past this
const CRUISE = 0.14;    // m/s of dusk patrol
const BACK = 0.08;      // m/s of backing up
const FAR2 = 90 * 90, MID2 = 26 * 26; // the sealife gating bands

// The table coral (reef.js tableGeo) at unit scale: the plate's top sits at
// 0.30, its rim reaches out about 0.45, and the underside thickens from
// nothing at the rim to 0.10 at the stem, which is ~0.12 across. The den
// scales the asset so a spread lionfish fits under the outer half of it.
const PLATE_TOP = 0.30, PLATE_R = 0.45;
const plateUnder = (u) => PLATE_TOP - 0.10 * Math.pow(1 - Math.min(u, 1), 1.3) - 0.015;
const HOVER_PITCH = -0.62;   // head-down under the ledge
const DISPLAY_PITCH = -0.32; // spines presented, eye on you

const _q = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _qr = new THREE.Quaternion(),
  _up = new THREE.Vector3(0, 1, 0), _zAxis = new THREE.Vector3(0, 0, 1),
  _xAxis = new THREE.Vector3(1, 0, 0);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export function buildLionfish(player, reef, avoid = []) {
  const group = new THREE.Group();
  group.name = 'lionfish';
  const rand = mulberry32(subSeed('lionfish'));
  const fish = [];
  const dens = [];
  const empty = {
    group, update() {}, list: fish, dens,
    pos: () => null, force: () => 'no lionfish on this island',
  };

  const nWant = rand() < 0.35 ? 2 : 1;

  // the gardens: the biggest is the moray's, so with a choice the lionfish
  // take the rest; a table with a fish under it wants 2.4m of water so the
  // plate stays well under at low tide
  const sorted = [...reef.clusters].sort((a, b) => b.r - a.r);
  const pool0 = sorted.length > 1 ? sorted.slice(1) : sorted;
  const deep = pool0.filter((c) => c.h < -2.2 && c.h > -6.2);
  const pool = deep.length ? deep : pool0;
  if (!pool.length) return empty;

  // metres of open sand around (x, z) past the nearest coral's footprint:
  // the corals are seed-frozen, so the den moves out of their way
  const clearOf = (x, z) => {
    let worst = Infinity;
    for (const o of reef.props || []) {
      const d = Math.hypot(x - o.x, z - o.z) - o.r;
      if (d < worst) worst = d;
    }
    return worst;
  };
  const avoidOk = (x, z, r) => avoid.every((o) => Math.hypot(x - o.x, z - o.z) > (o.r || 1) + r);

  const tableGeo = reefGeometry('table'), tableMat = reefMaterial('table');
  const rockGeo = reefGeometry('rock'), rockMat = reefMaterial('rock');
  rockGeo.computeBoundingBox();
  const rbb = rockGeo.boundingBox;
  const rockTop = rbb.max.y;
  const rockRad = Math.max(rbb.max.x, -rbb.min.x, rbb.max.z, -rbb.min.z);

  for (let i = 0; i < nWant; i++) {
    // the animal first: its size decides how big a table it needs, and the
    // table's reach is what the site has to be flat across
    const size = 0.9 + rand() * 0.25;
    const boldness = rand();
    const phase = rand() * Math.PI * 2;
    const rig = buildLionfishMesh();
    rig.group.scale.setScalar(size);
    const exH = rig.extents(HOVER_PITCH), exD = rig.extents(DISPLAY_PITCH);
    const rise = Math.max(exH.up, exD.up), sink = Math.max(exH.down, exD.down);
    const body = swimBody(rise, sink, 0.25, 0.04);
    // headroom under the outer half of the plate: the fish, a hand over and
    // under, and the asset's own thickness there. The floor is set by the
    // diver, not the fish: a swimmer's eye rides more than half a metre off
    // the sand, and a plate lower than that hides what hangs under it.
    const s = THREE.MathUtils.clamp(((rise + sink) * size * 1.1 + 0.30) / plateUnder(0.6), 2.7, 3.1);
    const Rp = PLATE_R * s;

    // a garden not already taken, two swims from the last den
    let cl = null;
    for (let k = 0; k < 8 && !cl; k++) {
      const cand = pool[Math.floor(rand() * pool.length)];
      if (dens.every((d) => Math.hypot(cand.x - d.x, cand.z - d.z) > 30)) cl = cand;
    }
    if (!cl) { rig.group.traverse((o) => o.geometry && o.geometry.dispose()); break; }
    // site the table on the garden's skirt, scored by clearance. The skirt
    // can be the lip of the drop-off, and a seat under the plate's rim over
    // a floor metres below it is a fish hanging in open water, so the ground
    // has to run level across the plate's whole reach.
    let best = null, bestC = -Infinity;
    const probe = 0.75 * Rp;
    for (let k = 0; k < 40; k++) {
      const az = rand() * Math.PI * 2;
      const rr = cl.r * (0.35 + rand() * 0.45);
      const x = cl.x + Math.cos(az) * rr, z = cl.z + Math.sin(az) * rr;
      const h = islandHeight(x, z);
      if (h > -2.4 || h < -6.5) continue;
      if (!avoidOk(x, z, 1.4)) continue;
      let level = true;
      for (let q = 0; q < 6 && level; q++) {
        const a = (q / 6) * Math.PI * 2;
        if (Math.abs(islandHeight(x + Math.cos(a) * probe, z + Math.sin(a) * probe) - h) > 0.4) level = false;
      }
      if (!level) continue;
      const c = clearOf(x, z);
      if (c > bestC) { bestC = c; best = { x, z, h, az }; }
    }
    if (!best) { rig.group.traverse((o) => o.geometry && o.geometry.dispose()); continue; }
    group.add(rig.group);
    // the mouth looks OUTWARD over the sandy apron, like the lobsters' dens:
    // the thicket grows inward of the skirt
    const heading = best.az + (rand() - 0.5) * 0.7;
    const side = rand() < 0.5 ? 1 : -1;
    const tableYaw = rand() * Math.PI * 2, rockYaw = rand() * Math.PI * 2;

    const { x, z, h } = best;
    const dx = Math.cos(heading), dz = Math.sin(heading);
    const px = -dz * side, pz = dx * side; // across the mouth, to the fish's side
    const table = new THREE.Mesh(tableGeo, tableMat);
    table.scale.setScalar(s);
    table.position.set(x, h - 0.02, z);
    table.rotation.y = tableYaw;
    table.updateMatrix();
    table.matrixAutoUpdate = false;
    group.add(table);
    // the back wall: a boulder shouldering the plate's inner rim, its top
    // kept under the plate
    const rs = (0.45 * Rp) / rockRad;
    const rsy = Math.min(rs, (plateUnder(0.85) * s + 0.10) / rockTop);
    const rock = new THREE.Mesh(rockGeo, rockMat);
    rock.scale.set(rs, rsy, rs * 0.9);
    const rx = x - dx * 0.85 * Rp, rz = z - dz * 0.85 * Rp;
    rock.position.set(rx, islandHeight(rx, rz) - 0.12, rz);
    rock.rotation.y = rockYaw;
    rock.updateMatrix();
    rock.matrixAutoUpdate = false;
    group.add(rock);

    // the two seats under the plate, off to one side of the stem: S0 out
    // under the rim on the mouth side where a diver can see it, S1 pressed
    // back toward the boulder
    const seat = (along) => {
      const sx = x + px * 0.5 * Rp + dx * along * Rp, sz = z + pz * 0.5 * Rp + dz * along * Rp;
      return { x: sx, z: sz, g: islandHeight(sx, sz), u: Math.hypot(0.5, along) };
    };
    const S0 = seat(0.34), S1 = seat(-0.4);
    const den = {
      x, z, y: h, heading, dx, dz, px, pz, s, r: Rp, S0, S1, rock: { x: rx, z: rz, r: rockRad * rs },
      cluster: cl, plateY: h - 0.02,
    };
    dens.push(den);

    fish.push({
      rig, den, size, boldness, phase, body,
      pos: new THREE.Vector3(S0.x, S0.g + 0.3, S0.z),
      yaw: heading, pitch: HOVER_PITCH, roll: 0,
      state: 'hover', out: 0, target: null,
      timer: 8 + boldness * 6, relaxT: 0, forceT: 0, forceState: null,
      hold: new THREE.Vector3(),
      pose: { spread: 0.65, erect: 0.7, fin: 0.5, swim: 0.15, quiver: 0, gape: 0.05 },
      skip: 0, tick: 0,
    });
  }
  if (!fish.length) return empty;

  // the ceiling at a den seat: the plate's underside less the animal's reach
  const ceilAt = (F, u) => F.den.plateY + plateUnder(u) * F.den.s - F.body.rise * F.size - 0.03;
  const seatY = (F, S) => {
    const bed = S.g + F.body.sink * F.size + 0.03;
    const ceil = ceilAt(F, S.u);
    // hang high under the plate, a hand off it: that is where the animal
    // reads as under a ledge rather than resting on the sand
    const y = ceil <= bed ? (bed + ceil) / 2 : ceil - Math.min(0.08, (ceil - bed) * 0.3);
    return Math.min(holdUnder(y, S.x, S.z, S.g, F.body, F.size), Math.max(ceil, bed));
  };

  function pickTarget(F) {
    const d = F.den;
    const roam = Math.min(d.cluster.r * 0.8 + 2, 6);
    const tide = uniforms.uTide.value;
    for (let k = 0; k < 8; k++) {
      // the open apron the mouth looks over, never back through the table
      const a = d.heading + (Math.random() - 0.5) * 2.6;
      const r = d.r + 0.6 + Math.random() * (roam - 0.6);
      const x = d.x + Math.cos(a) * r, z = d.z + Math.sin(a) * r;
      if (islandHeight(x, z) > tide - 1.0) continue;
      if (clearOf(x, z) < 0.3) continue;
      return { x, z };
    }
    return { x: d.x + d.dx * (d.r + 1.5), z: d.z + d.dz * (d.r + 1.5) };
  }

  const _dir = new THREE.Vector3();
  function stepFish(F, t, dt) {
    const d = F.den, p = F.pos;
    const night = uniforms.uNightF.value;
    F.timer -= dt;
    F.forceT = Math.max(F.forceT - dt, 0);
    if (F.forceT <= 0) F.forceState = null;

    const pd = Math.hypot(player.pos.x - p.x, player.pos.y - p.y, player.pos.z - p.z);
    const displaying = F.state === 'display' || F.state === 'back';
    const forced = F.forceState === 'display';

    // ---- the challenge: anything inside the circle gets faced, not fled
    if (!displaying && (pd < DISPLAY_R || forced)) {
      F.state = 'display';
      F.hold.copy(p);
      F.relaxT = 0;
    }
    if (displaying) {
      if (pd > RELAX_R && !forced) {
        F.relaxT += dt;
        if (F.relaxT > 3) {
          const home = Math.hypot(p.x - d.S0.x, p.z - d.S0.z) < 1.0;
          F.state = home ? 'hover' : 'return';
          F.timer = 6 + Math.random() * 8;
        }
      } else F.relaxT = 0;
      // face the diver
      const fx = player.pos.x - p.x, fz = player.pos.z - p.z;
      F.yaw += wrap(Math.atan2(-fz, fx) - F.yaw) * Math.min(dt * 1.8, 1);
      F.pitch += (DISPLAY_PITCH - F.pitch) * Math.min(dt * 1.5, 1);
      Object.assign(F.pose, { spread: 1, erect: 1, fin: 0.9, swim: 0.1, quiver: 1, gape: 0.14 });
      if (F.state === 'display') {
        if (pd < PRESS_R) F.state = 'back';
        // hold station, breathing in place
        p.x += (F.hold.x - p.x) * Math.min(dt * 1.5, 1);
        p.z += (F.hold.z - p.z) * Math.min(dt * 1.5, 1);
      }
      if (F.state === 'back') {
        if (pd > PRESS_R + 0.5) { F.state = 'display'; F.hold.copy(p); }
        // deeper under the ledge, tail first, still squared up; the back
        // wall is where it stops and holds
        const S = d.S1;
        const bx = S.x - p.x, bz = S.z - p.z, bd = Math.hypot(bx, bz);
        if (bd > 0.08) {
          const v = Math.min(BACK * dt, bd);
          p.x += (bx / bd) * v;
          p.z += (bz / bd) * v;
        }
        F.hold.copy(p);
      }
      // height: under the plate when it is under the plate, otherwise the
      // water column it is in
      const g = islandHeight(p.x, p.z);
      const uPlate = Math.hypot(p.x - d.x, p.z - d.z) / d.r;
      let wantY = holdUnder(p.y, p.x, p.z, g, F.body, F.size);
      if (uPlate < 1) wantY = Math.min(wantY, Math.max(ceilAt(F, uPlate), g + F.body.sink * F.size));
      p.y += (wantY - p.y) * Math.min(dt * 1.5, 1);
    } else if (F.state === 'hover') {
      // head-down under the plate, a slow finning drift about the seat
      const S = d.S0;
      const drift = 0.05 * Math.sin(t * 0.7 + F.phase);
      const tx = S.x + d.px * drift, tz = S.z + d.pz * drift;
      p.x += (tx - p.x) * Math.min(dt * 0.9, 1);
      p.z += (tz - p.z) * Math.min(dt * 0.9, 1);
      const ty = seatY(F, S) + 0.02 * Math.sin(t * 0.5 + F.phase * 2);
      p.y += (ty - p.y) * Math.min(dt * 0.9, 1);
      F.yaw += wrap(d.heading + 0.3 * Math.sin(t * 0.21 + F.phase) - F.yaw) * Math.min(dt * 0.8, 1);
      F.pitch += (HOVER_PITCH - F.pitch) * Math.min(dt * 0.8, 1);
      Object.assign(F.pose, { spread: 0.65, erect: 0.7, fin: 0.5, swim: 0.12, quiver: 0, gape: 0.05 });
      if (F.timer <= 0) {
        F.timer = 6 + Math.random() * 8;
        // the dusk patrol: the bold one leaves as the light goes, the shy
        // one waits for dark
        if (night > 0.55 - F.boldness * 0.25 || F.forceState === 'cruise') {
          F.state = 'cruise';
          F.target = pickTarget(F);
        }
      }
    } else if (F.state === 'cruise' || F.state === 'return') {
      const home = F.state === 'return';
      const tx = home ? d.S0.x : F.target.x, tz = home ? d.S0.z : F.target.z;
      const ddx = tx - p.x, ddz = tz - p.z, dist = Math.hypot(ddx, ddz);
      if (dist > 0.12) {
        F.yaw += wrap(Math.atan2(-ddz, ddx) - F.yaw) * Math.min(dt * 1.4, 1);
        const v = Math.min(CRUISE * F.size * dt, dist);
        // nose first: it only makes ground along its own heading
        const cy = Math.cos(F.yaw), sy = -Math.sin(F.yaw);
        const align = Math.max((ddx * cy + ddz * sy) / dist, 0);
        p.x += cy * v * align;
        p.z += sy * v * align;
        const g = islandHeight(p.x, p.z);
        let wantY = g + 0.35 + 0.12 * Math.sin(t * 0.4 + F.phase);
        if (home) {
          const uPlate = Math.hypot(p.x - d.x, p.z - d.z) / d.r;
          if (uPlate < 1.1) wantY = seatY(F, d.S0);
        }
        wantY = holdUnder(wantY, p.x, p.z, g, F.body, F.size);
        const dy = wantY - p.y;
        p.y += dy * Math.min(dt * 0.8, 1);
        F.pitch += (THREE.MathUtils.clamp(dy * 1.2, -0.3, 0.3) - F.pitch) * Math.min(dt * 1.5, 1);
        Object.assign(F.pose, { spread: 0.55, erect: 0.65, fin: 0.7, swim: 0.7, quiver: 0, gape: 0.05 });
      } else if (home) {
        F.state = 'hover';
        F.timer = 10 + Math.random() * 10;
      } else {
        F.state = 'pause';
        F.timer = 3 + Math.random() * 6;
      }
      if (!home && night < 0.3 && F.forceState !== 'cruise') F.state = 'return';
    } else if (F.state === 'pause') {
      // hanging over the sand between legs, sculling
      const g = islandHeight(p.x, p.z);
      const wantY = holdUnder(g + 0.35 + 0.05 * Math.sin(t * 0.6 + F.phase), p.x, p.z, g, F.body, F.size);
      p.y += (wantY - p.y) * Math.min(dt * 0.8, 1);
      F.pitch += (-0.3 - F.pitch) * Math.min(dt * 0.8, 1);
      F.yaw += 0.12 * dt * Math.sin(t * 0.3 + F.phase);
      Object.assign(F.pose, { spread: 0.7, erect: 0.7, fin: 0.55, swim: 0.15, quiver: 0, gape: 0.05 });
      if (F.timer <= 0) {
        if (night < 0.3 && F.forceState !== 'cruise') F.state = 'return';
        else { F.state = 'cruise'; F.target = pickTarget(F); }
      }
    }

    // ---- carriage
    F.roll += (0 - F.roll) * Math.min(dt * 2, 1);
    _q.setFromAxisAngle(_up, F.yaw);
    _qp.setFromAxisAngle(_zAxis, F.pitch);
    _q.multiply(_qp);
    if (F.roll) { _qr.setFromAxisAngle(_xAxis, F.roll); _q.multiply(_qr); }
    const g = F.rig.group;
    g.position.copy(p);
    g.quaternion.copy(_q);
    F.rig.update(t, dt, F.pose);
  }

  function update(t, dt) {
    for (const F of fish) {
      // the sealife gate: asleep past 90 m banking the time, quarter rate in
      // the 26-90 m band, full rate close in. The update body above draws no
      // seeded rand(), so gating changes nothing but far-off choreography.
      const ddx = F.den.x - player.pos.x, ddz = F.den.z - player.pos.z;
      const d2 = ddx * ddx + ddz * ddz;
      F.rig.group.visible = d2 < FAR2 * 1.3;
      if (d2 > FAR2) { F.skip = Math.min(F.skip + dt, 2); continue; }
      if (d2 > MID2 && (F.tick = (F.tick + 1) & 3) !== 0) {
        F.skip = Math.min(F.skip + dt, 2);
        continue;
      }
      const step = dt + F.skip;
      F.skip = 0;
      stepFish(F, t, step);
    }
  }

  return {
    group, update, list: fish, dens,
    pos: (i = 0) => {
      const F = fish[i % fish.length];
      return {
        x: +F.pos.x.toFixed(2), y: +F.pos.y.toFixed(2), z: +F.pos.z.toFixed(2),
        state: F.state, depth: +(-F.den.S0.g).toFixed(1),
        spread: +F.rig.state.spread.toFixed(2), erect: +F.rig.state.erect.toFixed(2),
      };
    },
    // tooling: hold the nth fish in a state for a while whatever the hour or
    // the diver's distance ('display' | 'cruise' | 'hover')
    force(i = 0, kind = 'display') {
      const F = fish[i % fish.length];
      F.forceT = 40;
      F.forceState = kind;
      if (kind === 'cruise' && (F.state === 'hover' || F.state === 'display' || F.state === 'back')) {
        F.state = 'cruise';
        F.target = pickTarget(F);
      } else if (kind === 'hover') {
        F.forceState = null;
        F.state = 'return';
      }
      return { state: F.state, forcedSeconds: F.forceT };
    },
  };
}
