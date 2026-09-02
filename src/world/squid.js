// The bigfin reef squid's brain. One shoal per island, four to six animals,
// hanging in a line abreast a metre or two under the surface over one of the
// coral gardens, all facing the same way: station-keeping on rippling fins,
// drifting a little about their beat, turning as one to face a diver who
// comes within watching range, and running slow colour pulses down the line
// together. Come inside a few metres and the whole line jets BACKWARDS in a
// burst, mantle-first with the arms streamed out behind toward you, one or
// two of them leaving a puff of ink, then swims off and regroups further out
// over the garden, turned to watch you. Every so often the line cruises to
// another station on its beat.
//
// Placement (the garden, the beat stations, the count, each animal's size
// and slot) is paid from a fresh subSeed('squid') stream, so no other
// system's draws move. The update body draws NO seeded rand(): timers,
// which animal inks, the escape spread all roll Math.random, so the far-off
// gate can bank and hand over time the way sealife.js does. Body is
// src/creatures/squid.js; this file only decides.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';
import { uniforms } from '../core/env.js';
import { islandHeight, shoreRadius } from './island.js';
import { seaSurfaceY } from './water.js';
import { holdUnder, swimBody, swimCeiling } from './swim.js';
import { SWIM_MAX } from '../player.js';
import { buildSquidMesh, squidAssets } from '../creatures/squid.js';
import { buildInkCloud } from '../creatures/octopus.js';

const SPOOK_R = 3.2;       // a diver inside this sends the line off
const WATCH_R = 14;        // inside this the line turns to face the diver
const SLOT = 0.7;          // metres between neighbours in the line
const MIN_WATER = -2.6;    // the sand must be this far down for the line to hang over it
const FAR2 = 90 * 90, MID2 = 26 * 26; // the sealife gating bands

const _q = new THREE.Quaternion(), _qp = new THREE.Quaternion(),
  _up = new THREE.Vector3(0, 1, 0), _zAxis = new THREE.Vector3(0, 0, 1);
const _tmp = { x: 0, z: 0 };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export function buildSquid(player, reef) {
  const group = new THREE.Group();
  group.name = 'squid';
  const rand = mulberry32(subSeed('squid'));
  const list = [];
  const stations = [];
  const empty = {
    group, update() {}, list, stations, beat: null, shared: null,
    state: () => 'none', centre: () => null, pos: () => null,
    force: () => 'no squid on this island',
  };

  // inside the swim fence, with the soft current's margin to spare
  const inFence = (x, z) => Math.hypot(x, z) < shoreRadius(Math.atan2(z, x)) + SWIM_MAX - 12;

  // ---- the garden: water enough to hang under the surface at low tide and
  // still clear the coral below, so the deeper shelf gardens first ----
  const fenced = reef.clusters.filter((c) => c.h > -7.5 && inFence(c.x, c.z));
  const pool = [-4.2, -3.4, MIN_WATER].map((h) => fenced.filter((c) => c.h < h)).find((p) => p.length);
  if (!pool) return empty;
  const cl = pool[Math.floor(rand() * pool.length)];
  const n = 4 + Math.floor(rand() * 3);

  // ---- the beat: three stations over the garden, each over water enough ----
  for (let i = 0; i < 3; i++) {
    for (let k = 0; k < 14; k++) {
      const az = rand() * Math.PI * 2, rr = Math.sqrt(rand()) * cl.r * 0.75;
      const x = cl.x + Math.cos(az) * rr, z = cl.z + Math.sin(az) * rr;
      if (islandHeight(x, z) > MIN_WATER || !inFence(x, z)) continue;
      if (stations.some((s) => Math.hypot(s.x - x, s.z - z) < 3)) continue;
      stations.push({ x, z });
      break;
    }
  }
  if (!stations.length) stations.push({ x: cl.x, z: cl.z });
  const heading0 = rand() * Math.PI * 2;

  // ---- the animals ----
  const assets = squidAssets();
  const shared = { uPulse: { value: 0 }, uCloud: { value: 0 } };
  for (let i = 0; i < n; i++) {
    const size = 0.85 + rand() * 0.3;
    const slot = (i - (n - 1) / 2) * SLOT * (0.9 + rand() * 0.2);
    const stagger = (rand() - 0.5) * 0.4;
    const depthJ = (rand() - 0.5) * 0.35;
    const lag = 1.1 + rand() * 0.9; // how quickly it closes on its slot
    const ph = rand() * Math.PI * 2;
    const rig = buildSquidMesh(assets, shared);
    rig.group.scale.setScalar(size);
    rig.uniforms.uFinT.value = ph;
    group.add(rig.group);
    list.push({
      rig, size, slot, stagger, depthJ, lag, ph,
      body: swimBody(rig.extent.up, rig.extent.down, 1.2, 0.05),
      pos: new THREE.Vector3(), vel: new THREE.Vector3(),
      yaw: heading0, yawT: heading0, pitch: 0,
      pumps: [], jetDir: new THREE.Vector2(),
    });
  }
  const inks = [buildInkCloud(0.55), buildInkCloud(0.55)];
  for (const ink of inks) group.add(ink.group);

  // ---- the mind ----
  const A = { x: stations[0].x, z: stations[0].z }; // the anchor the line works from
  const C = { x: A.x, z: A.z };                     // the live centre of the line
  let H = heading0, HT = heading0;                  // the line's facing
  let st = 'hover';
  let stateT = 0;
  let turnT = 8 + Math.random() * 10;
  let roamT = 45 + Math.random() * 60;
  let cool = 0, forceT = 0;
  let cloud = 0, cloudT = 5 + Math.random() * 6;
  let stationIx = 0;

  // where a squid belongs in the line: abreast across the facing, with its
  // own small stagger along it
  const slotOf = (s, out) => {
    const cx = Math.cos(H), cz = -Math.sin(H); // local +x under yaw H
    out.x = C.x - cz * s.slot + cx * s.stagger;
    out.z = C.z + cx * s.slot + cz * s.stagger;
    return out;
  };
  // the height it wants: a metre or two under the live surface, clamped
  // between the sand and the swell by its own measured body
  const wantY = (s, t) => {
    const g = islandHeight(s.pos.x, s.pos.z);
    const depth = 1.3 + 0.3 * Math.sin(t * 0.05 + s.ph) + s.depthJ;
    return holdUnder(seaSurfaceY(s.pos.x, s.pos.z, g) - depth, s.pos.x, s.pos.z, g, s.body, s.size);
  };
  const faceDiver = () => Math.atan2(-(player.pos.z - C.z), player.pos.x - C.x);

  for (const s of list) {
    slotOf(s, _tmp);
    s.pos.set(_tmp.x, 0, _tmp.z);
    s.pos.y = wantY(s, 0);
    s.rig.posture('hover');
  }

  // an escape lane wants seven metres of water deep enough and inside the fence
  const lane = (x, z, cx, cz) => {
    for (let k = 1; k <= 7; k++) {
      const px = x + cx * k, pz = z + cz * k;
      if (islandHeight(px, pz) > -2.0 || !inFence(px, pz)) return false;
    }
    return true;
  };
  const LANES = [0, 0.5, -0.5, 1.0, -1.0, 1.6, -1.6, 2.2, -2.2, Math.PI];

  const enterJet = () => {
    st = 'jet';
    stateT = 0;
    cool = 5;
    // straight away from the diver, swung aside if that runs onto the flats
    const base = Math.atan2(C.z - player.pos.z, C.x - player.pos.x);
    let dx = Math.cos(base), dz = Math.sin(base);
    for (const off of LANES) {
      const cx = Math.cos(base + off), cz = Math.sin(base + off);
      if (lane(C.x, C.z, cx, cz)) { dx = cx; dz = cz; break; }
    }
    for (const s of list) {
      const spread = (Math.random() - 0.5) * 0.5;
      const c = Math.cos(spread), sn = Math.sin(spread);
      s.jetDir.set(dx * c - dz * sn, dx * sn + dz * c);
      // three pumps, each animal on its own beat
      s.pumps = [0.02 + Math.random() * 0.1, 0.5 + Math.random() * 0.15, 0.98 + Math.random() * 0.15];
      s.vel.set(0, 0, 0);
      s.rig.posture('jet', { finDir: -1 });
    }
    // one or two of them ink as they go
    const k = Math.floor(Math.random() * list.length);
    const s0 = list[k];
    inks[0].fire(s0.pos.x, s0.pos.y, s0.pos.z);
    if (Math.random() < 0.55 && list.length > 1) {
      const s1 = list[(k + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length];
      inks[1].fire(s1.pos.x, s1.pos.y, s1.pos.z);
    }
    // and the line regroups further off, down the lane if the lane allows,
    // else on the beat station furthest from the diver
    const reach = 7 + Math.random() * 3;
    const nx = C.x + dx * reach, nz = C.z + dz * reach;
    if (islandHeight(nx, nz) < MIN_WATER && inFence(nx, nz)) { A.x = nx; A.z = nz; }
    else {
      let best = stations[0], bd = -1;
      for (const s of stations) {
        const d = Math.hypot(s.x - player.pos.x, s.z - player.pos.z);
        if (d > bd) { bd = d; best = s; }
      }
      A.x = best.x; A.z = best.z;
    }
  };

  const goCruise = () => {
    if (stations.length < 2) return;
    stationIx = (stationIx + 1 + Math.floor(Math.random() * (stations.length - 1))) % stations.length;
    A.x = stations[stationIx].x; A.z = stations[stationIx].z;
    st = 'cruise';
    stateT = 0;
    for (const s of list) s.rig.posture('cruise', { finDir: 1 });
  };
  const settle = () => {
    st = 'hover';
    stateT = 0;
    roamT = 45 + Math.random() * 70;
    for (const s of list) s.rig.posture('hover', { finDir: 1 });
  };

  // ------------------------------------------------------------- the tick
  // Gated like the reef schools: asleep past 90m banking up to 2s, quarter
  // rate from 26m out, full rate close in. A spook can only fire close in, so
  // the banked handover only ever plays out idle choreography.
  let _skip = 0, _tick = 0;

  function update(t, dt) {
    const gx = C.x - player.pos.x, gz = C.z - player.pos.z;
    const d2 = gx * gx + gz * gz;
    group.visible = d2 < FAR2 * 1.3;
    if (d2 > FAR2) { _skip = Math.min(_skip + dt, 2); return; }
    if (d2 > MID2 && (_tick = (_tick + 1) & 3) !== 0) {
      _skip = Math.min(_skip + dt, 2);
      return;
    }
    const step = dt + _skip;
    _skip = 0;

    cool = Math.max(cool - step, 0);
    forceT = Math.max(forceT - step, 0);
    stateT += step;

    // ---- the shoal's colour, together ----
    // the passing cloud: one dark wave down every body at once, every ten
    // seconds or so at rest, more often with the nerves up
    shared.uPulse.value += step * 8.5;
    cloudT -= step;
    if (cloudT <= 0) {
      cloud = 1;
      cloudT = st === 'hover' && forceT <= 0 ? 7 + Math.random() * 9 : 2.5 + Math.random() * 3;
    }
    if (cloud > 0) {
      cloud = Math.max(cloud - step / 1.5, 0);
      shared.uCloud.value = (forceT > 0 ? 0.9 : 0.65) * Math.sin(Math.PI * (1 - cloud));
    } else shared.uCloud.value = 0;
    // at night the chromatophores relax and the animal goes ghost-pale
    const pale = THREE.MathUtils.clamp((uniforms.uNightF.value - 0.35) / 0.5, 0, 1) * 0.75;

    // ---- the fright ----
    if (st !== 'jet' && cool <= 0) {
      const fast = player.vel.lengthSq() > 5.8;
      for (const s of list) {
        const d = s.pos.distanceTo(player.pos);
        if (d < SPOOK_R || (fast && d < SPOOK_R * 1.8)) { enterJet(); break; }
      }
    }

    if (st === 'jet') {
      // the burst: three mantle pumps, each a kick down the lane, coasting
      // between; the line keeps its spread because every animal jets on a
      // near-parallel lane of its own
      for (const s of list) {
        while (s.pumps.length && s.pumps[0] <= stateT) {
          s.pumps.shift();
          const imp = 3.3 * Math.pow(s.size, 0.3);
          s.vel.x += s.jetDir.x * imp;
          s.vel.z += s.jetDir.y * imp;
          s.rig.breathPh = 0; // the mantle clenches on the pump
        }
        const k = Math.exp(-2.3 * step);
        s.vel.x *= k; s.vel.z *= k;
        s.pos.x += s.vel.x * step;
        s.pos.z += s.vel.z * step;
        const y = wantY(s, t);
        s.pos.y += (y - s.pos.y) * Math.min(step * 1.5, 1);
        // the surface is the one line it must never cross mid-burst
        const g = islandHeight(s.pos.x, s.pos.z);
        s.pos.y = Math.min(s.pos.y, swimCeiling(s.pos.x, s.pos.z, g, s.body, s.size));
        s.yawT = Math.atan2(-s.jetDir.y, s.jetDir.x) + Math.PI; // mantle leads
        s.pitch += (0.06 - s.pitch) * Math.min(step * 3, 1);
      }
      if (stateT > 1.6) {
        st = 'regroup';
        stateT = 0;
        let mx = 0, mz = 0;
        for (const s of list) { mx += s.pos.x; mz += s.pos.z; }
        C.x = mx / list.length; C.z = mz / list.length;
        HT = faceDiver();
        for (const s of list) s.rig.posture('cruise', { finDir: -1 });
      }
    } else {
      // ---- the centre: drifts about the anchor at rest, marches toward it
      // on a cruise (slow, arms-first) or a regroup (brisk, mantle-first) ----
      const spd = st === 'hover' ? 0 : st === 'cruise' ? 0.45 : 1.1;
      const ddx = A.x - C.x, ddz = A.z - C.z, dd = Math.hypot(ddx, ddz);
      if (spd > 0) {
        if (dd > 0.05) {
          const v = Math.min(spd * step, dd);
          C.x += (ddx / dd) * v;
          C.z += (ddz / dd) * v;
        }
        if (dd < 0.35 || stateT > 16) {
          const wasRegroup = st === 'regroup';
          settle();
          HT = wasRegroup ? faceDiver() : H;
        }
      } else {
        const wx = A.x + Math.cos(t * 0.05 + 1.0) * 0.9 + Math.sin(t * 0.021) * 0.5;
        const wz = A.z + Math.sin(t * 0.043 + 2.2) * 0.9 + Math.cos(t * 0.017) * 0.5;
        C.x += (wx - C.x) * Math.min(step * 0.4, 1);
        C.z += (wz - C.z) * Math.min(step * 0.4, 1);
      }

      // ---- the facing: a cruise looks where it is going; at rest the line
      // watches a diver inside WATCH_R, else wanders its heading slowly ----
      turnT -= step;
      if (st === 'cruise') HT = Math.atan2(-ddz, ddx);
      else if (st === 'hover') {
        if (d2 < WATCH_R * WATCH_R) HT = faceDiver();
        else if (turnT <= 0) {
          turnT = 10 + Math.random() * 14;
          HT = heading0 + (Math.random() - 0.5) * 1.4;
        }
      }
      H += wrap(HT - H) * Math.min(step * (st === 'regroup' ? 1.2 : 0.6), 1);

      // ---- now and then the line moves to another station on its beat ----
      if (st === 'hover' && forceT <= 0) {
        roamT -= step;
        if (roamT <= 0 && d2 > WATCH_R * WATCH_R) goCruise();
        else if (roamT <= 0) roamT = 20;
      }

      // ---- each animal closes on its slot ----
      for (const s of list) {
        slotOf(s, _tmp);
        const tx = _tmp.x - s.pos.x, tz = _tmp.z - s.pos.z;
        const td = Math.hypot(tx, tz);
        const rate = Math.min(step * s.lag * (st === 'regroup' ? 1.3 : 0.7), 1);
        s.pos.x += tx * rate;
        s.pos.z += tz * rate;
        const y = wantY(s, t) + Math.sin(t * 0.6 + s.ph) * 0.02;
        s.pos.y += (y - s.pos.y) * Math.min(step * 1.0, 1);
        // a regrouping squid swims mantle-first until it is nearly home
        s.yawT = st === 'regroup' && td > 0.6 ? Math.atan2(-tz, tx) + Math.PI : H;
        s.pitch += ((-0.04 + 0.05 * Math.sin(t * 0.37 + s.ph)) - s.pitch) * Math.min(step * 1.5, 1);
      }
    }

    // ---- carriage ----
    for (const s of list) {
      s.yaw += wrap(s.yawT - s.yaw) * Math.min(step * (st === 'jet' ? 5 : 2.2), 1);
      _q.setFromAxisAngle(_up, s.yaw);
      _qp.setFromAxisAngle(_zAxis, s.pitch);
      _q.multiply(_qp);
      s.rig.group.position.copy(s.pos);
      s.rig.group.quaternion.copy(_q);
      s.rig.set({ pale });
      s.rig.update(t, step);
    }
    for (const ink of inks) ink.update(step);
  }

  return {
    group, update, list, stations, shared,
    beat: { x: cl.x, z: cl.z, h: cl.h, r: cl.r },
    state: () => st,
    centre: () => ({ x: C.x, z: C.z, heading: H }),
    pos: (i = 0) => {
      const s = list[i % list.length];
      return {
        x: +s.pos.x.toFixed(2), y: +s.pos.y.toFixed(2), z: +s.pos.z.toFixed(2),
        state: st, under: +(uniforms.uTide.value - s.pos.y).toFixed(2),
        over: +(s.pos.y - islandHeight(s.pos.x, s.pos.z)).toFixed(2),
      };
    },
    // tooling: send the line off ('jet'), march it to the next station
    // ('cruise'), run the colour display ('flicker'), or settle it ('hover')
    force(kind = 'jet') {
      if (kind === 'jet') { cool = 0; enterJet(); }
      else if (kind === 'cruise') goCruise();
      else if (kind === 'flicker') {
        forceT = 25;
        cloudT = 0.5;
        for (const s of list) s.rig.posture('flicker');
      } else if (kind === 'hover') settle();
      return st;
    },
  };
}
