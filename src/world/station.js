// The cleaning station. One bommie on the drop-off's upper wall with a pair
// of bluestreak cleaner wrasse (Labroides dimidiatus) that keep it: they
// dance over the crown to advertise, and when a client hangs over the
// pinnacle (the reef manta, world/manta.js) they dart onto it and work its
// gills, belly and mouth in turns. The real reference is Gona Bara Bara in
// Milne Bay: a lone bommie five metres tall in nine of water off a beach,
// where the mantas queue.
//
// Siting draws only from subSeed('station') (its own stream, so every other
// stream regrows byte-identical whether or not this exists) and probes the
// footprint for level enough sand, well down the drop-off so the plateau
// stays under the whale shark's belly line, clear of the cay, the gardens,
// the deep garden, the drowned stones and the garden eels, with open water
// all the way round for the manta's circuit. The bommie is built from the
// reef's own boulder and coral language (creatures/bommie.js) and is NOT
// pushed into reef.clusters — every den, audit gate and teleport keeps
// reading the list it was written against.
//
// Gate notes: the wrasse update draws no seeded rand() — its jitter is
// Math.random — so it is throttled by distance like sealife.js's far
// systems, banking skipped dt (capped) and handing it over on wake. The
// furniture sleeps past 90 m while the eye is under water, the reef's own
// fog-proven cull, because it lives outside reef.group.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';
import { uniforms } from '../core/env.js';
import { islandHeight, seabedHeight, shoreRadius, cayCenter } from './island.js';
import { buildBommie } from '../creatures/bommie.js';
import { cleanerWrasseAsset } from '../creatures/species.js';
import { wigAttribute } from '../creatures/fishcraft.js';

const D_MIN = 54, D_SPAN = 7;        // metres past the shoreline: the drop-off's upper wall
const TOP_MIN = 5.4, TOP_SPAN = 0.5; // the plateau's depth under mean sea, metres
const FOOT_R = 2.5;                  // the footprint probed for level sand
const LOOP_R = 9.5;                  // the manta's circuit, probed for open water
const PLATEAU_K = 0.87;              // where the bommie's plateau sits, as a share of its height
const CULL_R = 90;                   // the fog's draw distance under water (reef.js)

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _qp = new THREE.Quaternion(),
  _v = new THREE.Vector3(), _s = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0),
  _zAxis = new THREE.Vector3(0, 0, 1), _t = new THREE.Vector3();

export function buildStation(reef, stones = null, eelColonies = []) {
  const group = new THREE.Group();
  group.name = 'station';
  const rand = mulberry32(subSeed('station'));
  const cay = cayCenter();
  const deep = reef.deep;
  const clusters = reef.clusters || [];

  // ---- the site ----
  let site = null, best = null, bestPen = Infinity;
  for (let i = 0; i < 240 && !site; i++) {
    const az = rand() * Math.PI * 2;
    const d = D_MIN + rand() * D_SPAN;
    const rr = shoreRadius(az) + d;
    const x = Math.cos(az) * rr, z = Math.sin(az) * rr;
    const topWant = -(TOP_MIN + rand() * TOP_SPAN);
    let hmin = Infinity, hmax = -Infinity;
    for (let k = 0; k <= 8; k++) {
      const a = (k / 8) * Math.PI * 2, r = k === 8 ? 0 : FOOT_R;
      const h = islandHeight(x + Math.cos(a) * r, z + Math.sin(a) * r);
      if (h < hmin) hmin = h;
      if (h > hmax) hmax = h;
    }
    let pen = 0;
    if (hmax - hmin > 2.3) pen += (hmax - hmin - 2.3) * 2;
    if (hmin > -8.4) pen += (hmin + 8.4) * 3;
    if (hmin < -10.6) pen += (-10.6 - hmin) * 3;
    const H = topWant - hmin;
    if (H < 3.8) pen += 3.8 - H;
    if (H > 5.8) pen += H - 5.8;
    const clear = (px, pz, need) => {
      const dd = Math.hypot(x - px, z - pz);
      if (dd < need) pen += (need - dd) * 0.5;
    };
    clear(cay.x, cay.z, 46);
    if (deep) clear(deep.x, deep.z, deep.r + 13);
    for (const c of clusters) clear(c.x, c.z, c.r + 10);
    if (stones) clear(stones.x, stones.z, stones.r + 10);
    for (const c of eelColonies) clear(c.x, c.z, Math.max(c.a || 0, c.b || 0) + 8);
    // the circuit, shifted a couple of metres seaward: open water all round
    const cx = x + Math.cos(az) * 2, cz = z + Math.sin(az) * 2;
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      const gh = islandHeight(cx + Math.cos(a) * LOOP_R, cz + Math.sin(a) * LOOP_R);
      if (gh > -4.6) pen += gh + 4.6;
    }
    const cand = { x, z, az, d, hmin, hmax, topWant, loop: { x: cx, z: cz, r: LOOP_R } };
    if (pen === 0) site = cand;
    else if (pen < bestPen) { bestPen = pen; best = cand; }
  }
  site = site || best;

  // ---- the bommie ----
  // its base sunk below the lowest sand of the footprint (and the drawn
  // triangles, whose 6 m cells misfit the analytic slope out here), the
  // pinnacle tall enough to bring the plateau to its depth
  const baseY = Math.min(site.hmin, seabedHeight(site.x, site.z)) - 0.45;
  const height = clamp((site.topWant - baseY) / PLATEAU_K, 3.8, 6.2);
  const bm = buildBommie(subSeed('stationRock'), { height, radius: 1.8 + rand() * 0.3 });
  bm.group.position.set(site.x, baseY, site.z);
  bm.group.rotation.y = rand() * Math.PI * 2;
  group.add(bm.group);
  bm.group.updateMatrixWorld(true);
  bm.group.traverse((o) => { o.matrixAutoUpdate = false; }); // it never moves
  site.top = baseY + bm.top;
  site.base = baseY;
  site.h = height;
  site.r = bm.r;
  site.rTop = bm.rTop;
  const top = { x: site.x, y: site.top, z: site.z };

  // ---- the cleaners ----
  const asset = cleanerWrasseAsset();
  const N = 2;
  const geo = wigAttribute(asset.geo.clone(), N, rand);
  const wig = geo.getAttribute('aWig');
  const inst = new THREE.InstancedMesh(geo, asset.mat, N);
  inst.name = 'cleanerWrasse';
  inst.frustumCulled = false;
  group.add(inst);
  const homes = [
    new THREE.Vector3(site.x + 0.45, site.top + 0.42, site.z + 0.25),
    new THREE.Vector3(site.x - 0.35, site.top + 0.62, site.z - 0.30),
  ];
  const list = homes.map((home, i) => ({
    i, home, pos: home.clone(), vel: new THREE.Vector3(),
    yaw: rand() * Math.PI * 2, pitch: 0, state: 'dance', t: rand() * 20, ph: rand() * Math.PI * 2,
    size: 1.05 + rand() * 0.2, target: new THREE.Vector3(), workT: 0, cli: null, pt: -1,
    holdT: 0, jit: rand() * 7,
  }));
  // clients: id → { pts: [Vector3 world, ...] }, written by whoever hangs
  // over the station (the manta brain) while it is being cleaned
  const clients = new Map();
  const taken = () => list.map((w) => (w.cli !== null ? `${w.cli}:${w.pt}` : ''));

  let playerPrev = null, stillT = 0, inspectCd = 20;

  function pickPoint(w) {
    const busy = taken();
    let bestC = null, bestI = -1, bestD = Infinity;
    for (const [id, c] of clients) {
      for (let i = 0; i < c.pts.length; i++) {
        if (busy.includes(`${id}:${i}`)) continue;
        // a little noise so the pair does not always take the same gill
        const d = w.pos.distanceTo(c.pts[i]) * (0.7 + Math.random() * 0.6);
        if (d < bestD) { bestD = d; bestC = id; bestI = i; }
      }
    }
    if (bestC === null) return false;
    w.cli = bestC; w.pt = bestI;
    w.state = 'go';
    return true;
  }

  function clientPoint(w) {
    const c = clients.get(w.cli);
    return c && c.pts[w.pt] ? c.pts[w.pt] : null;
  }

  function goHome(w) { w.cli = null; w.pt = -1; w.state = 'home'; }

  // move toward a target at a speed, easing in on arrival; returns the distance left
  function seek(w, target, speed, dt) {
    _t.subVectors(target, w.pos);
    const d = _t.length();
    if (d < 1e-4) return 0;
    const step = Math.min(speed * dt, d);
    _t.multiplyScalar(step / d);
    w.pos.add(_t);
    return d - step;
  }

  function stepWrasse(w, dt, t, player, tide) {
    const p0x = w.pos.x, p0y = w.pos.y, p0z = w.pos.z;
    const pd = player.pos.distanceTo(top);
    // is a client hanging over us?
    let clientNear = false;
    for (const c of clients.values()) { if (c.pts.length && c.pts[0].distanceTo(top) < 9) clientNear = true; }

    if (w.state === 'dance') {
      w.t += dt;
      // the advertising dance: a slow wander round the home perch and a
      // vertical bob, quick and deep when there is someone to dance for
      const eager = clientNear || pd < 6;
      const bobF = eager ? 2.3 : 0.7, bobA = eager ? 0.13 : 0.05;
      w.target.set(
        w.home.x + Math.sin(w.t * 0.45 + w.ph) * 0.35,
        w.home.y + Math.sin(w.t * bobF * Math.PI * 2) * bobA + Math.sin(w.t * 0.2 + w.ph) * 0.1,
        w.home.z + Math.cos(w.t * 0.31 + w.ph * 1.3) * 0.30,
      );
      w.pos.lerp(w.target, Math.min(dt * 3, 1));
      if (clients.size && Math.random() < dt * 0.8) pickPoint(w);
      // a diver who hangs still over the station gets inspected too: the
      // first wrasse darts out to look at their hand for a moment
      if (w.i === 0 && inspectCd <= 0 && player.swimming && pd < 6.5 && stillT > 3) {
        const cp = Math.cos(player.pitch);
        w.target.set(
          player.pos.x - Math.sin(player.yaw) * cp * 0.75,
          Math.min(player.pos.y + Math.sin(player.pitch) * 0.75 - 0.28, tide - 0.08),
          player.pos.z - Math.cos(player.yaw) * cp * 0.75,
        );
        const dAxis = Math.hypot(w.target.x - site.x, w.target.z - site.z);
        if (w.target.y > site.top + 0.05 || dAxis > site.r + 0.5) {
          w.state = 'inspect';
          w.holdT = 2.2 + Math.random() * 1.2;
          inspectCd = 25 + Math.random() * 20;
        }
      }
    } else if (w.state === 'go') {
      const pt = clientPoint(w);
      if (!pt) goHome(w);
      else if (seek(w, pt, 0.75, dt) < 0.05) { w.state = 'work'; w.workT = 3 + Math.random() * 5; }
    } else if (w.state === 'work') {
      const pt = clientPoint(w);
      if (!pt || pt.distanceTo(w.pos) > 1.6) goHome(w);
      else {
        w.workT -= dt;
        w.jit += dt;
        // nosed onto the skin, nibbling: a fine quick jitter on the point
        w.target.copy(pt);
        w.target.x += Math.sin(w.jit * 19) * 0.012;
        w.target.y += Math.sin(w.jit * 23 + 1) * 0.008;
        w.target.z += Math.cos(w.jit * 17) * 0.012;
        w.pos.lerp(w.target, Math.min(dt * 8, 1));
        if (w.workT <= 0) {
          const was = w.pt;
          if (Math.random() < 0.7 && pickPoint(w) && w.pt !== was) { /* on to the next spot */ }
          else goHome(w);
        }
      }
    } else if (w.state === 'home') {
      if (seek(w, w.home, 0.6, dt) < 0.15) { w.state = 'dance'; w.t = 0; }
    } else if (w.state === 'inspect') {
      const moving = playerPrev
        && Math.hypot(player.pos.x - playerPrev.x, player.pos.z - playerPrev.z) / Math.max(dt, 1e-3) > 0.7;
      if (moving || pd > 9) goHome(w);
      else if (seek(w, w.target, 0.8, dt) < 0.04) {
        w.holdT -= dt;
        w.jit += dt;
        w.pos.x += Math.sin(w.jit * 15) * 0.004;
        w.pos.y += Math.sin(w.jit * 21) * 0.003;
        if (w.holdT <= 0) goHome(w);
      }
    }
    // never above the water, never in the rock's plateau
    w.pos.y = Math.min(w.pos.y, tide - 0.08);
    if (Math.hypot(w.pos.x - site.x, w.pos.z - site.z) < site.rTop + 0.3) w.pos.y = Math.max(w.pos.y, site.top + 0.08);

    // heading from the motion, pitch from the climb (the dance is all pitch)
    const vx = w.pos.x - p0x, vy = w.pos.y - p0y, vz = w.pos.z - p0z;
    const sp = Math.hypot(vx, vz);
    if (sp > 1e-4) {
      const yawT = Math.atan2(-vz, vx);
      w.yaw += angDiff(yawT, w.yaw) * Math.min(dt * 6, 1);
    }
    const pitchT = w.state === 'work' ? -0.45
      : clamp(Math.atan2(vy, Math.max(sp, 0.02)), -0.6, 0.6);
    w.pitch += (pitchT - w.pitch) * Math.min(dt * 4, 1);

    // the tail beat: quick on the dart, a scull on the dance, near still at work
    const amp = w.state === 'go' || w.state === 'inspect' ? 1.4 : w.state === 'work' ? 0.25 : w.state === 'home' ? 1.1 : 0.9;
    const frq = w.state === 'go' || w.state === 'inspect' ? 1.8 : w.state === 'work' ? 0.9 : 1.3;
    wig.setY(w.i, amp);
    wig.setZ(w.i, frq);

    _q.setFromAxisAngle(_up, w.yaw);
    _q.multiply(_qp.setFromAxisAngle(_zAxis, w.pitch));
    _v.copy(w.pos);
    _s.setScalar(w.size);
    _m.compose(_v, _q, _s);
    inst.setMatrixAt(w.i, _m);
  }

  function stepAll(dt, t, player) {
    const tide = uniforms.uTide.value;
    // has the diver been holding still? (horizontally: a snorkeller at the
    // surface rides the swell up and down without going anywhere)
    if (playerPrev) {
      const sp = Math.hypot(player.pos.x - playerPrev.x, player.pos.z - playerPrev.z) / Math.max(dt, 1e-3);
      stillT = sp < 0.35 ? stillT + dt : 0;
    } else playerPrev = new THREE.Vector3();
    inspectCd -= dt;
    for (const w of list) stepWrasse(w, dt, t, player, tide);
    playerPrev.copy(player.pos);
    wig.needsUpdate = true;
    inst.instanceMatrix.needsUpdate = true;
  }
  stepAll(0.016, 0, { pos: new THREE.Vector3(0, 50, 0), swimming: false, yaw: 0, pitch: 0 });

  // ---- the update: the fog cull for the furniture, the gate for the fish ----
  let cullT = 0, cullOn = false, bank = 0, tick = 0;
  function update(t, dt, player) {
    const dx = site.x - player.pos.x, dz = site.z - player.pos.z;
    const d2 = dx * dx + dz * dz;
    cullT -= dt;
    if (cullT <= 0) {
      cullT = 0.25;
      const sub = player.submerged;
      if (sub || cullOn) {
        bm.group.visible = !sub || Math.sqrt(d2) < CULL_R + site.r + 6;
        cullOn = sub;
      }
    }
    if (d2 > CULL_R * CULL_R) { bank = Math.min(bank + dt, 2); return; }
    if (d2 > 676 && (tick = (tick + 1) & 3) !== 0) { bank = Math.min(bank + dt, 2); return; }
    const step = dt + bank;
    bank = 0;
    stepAll(step, t, player);
  }

  return {
    group, update, site, top, clients,
    bommie: bm,
    wrasse: { inst, list },
    // for the console: where the pair is and what each is doing
    state: () => ({
      at: [Math.round(site.x), Math.round(site.z)], offshoreM: Math.round(site.d),
      plateauDepth: +(uniforms.uTide.value - site.top).toFixed(1), sandDepth: +(-site.hmin).toFixed(1),
      bommieM: +site.h.toFixed(1), clients: [...clients.keys()],
      wrasse: list.map((w) => ({ state: w.state, at: [+w.pos.x.toFixed(1), +w.pos.y.toFixed(1), +w.pos.z.toFixed(1)] })),
    }),
  };
}
