// The New Guinea ground boa's brain. One Candoia aspera per island, denned at
// the main pond's margin where the frogs it eats live: a hollow in the leaf
// litter just above the reed belt, with a reed clump of its own for cover,
// sited off a fresh subSeed('groundboa') stream so nothing the pond, the
// reeds or the frogs drew ever moves.
//
// The character is stillness. By day it lies coiled in the litter, half
// hidden, a red-brown coil among the leaves whose tell is the pattern. After
// dark it shifts its ambush along the bank in a slow, heavy crawl, tongue
// flicking, and settles again, by preference near where the frogs are
// calling (it reads the chorus, it never touches it). Walk up and it freezes;
// keep coming and it swells and hisses; press it and it withdraws slowly into
// its cover, body first, the head watching you and going down last. It never
// strikes and it never hurries: the real animal is harmless and relies on
// not being noticed.
//
// Placement draws only from the seeded stream at build. Everything at
// runtime (where next, when, how long) rolls Math.random(), so the update is
// gate-legal and can never disturb another system's seeded draws. It stands
// on standHeight (the cave's two grounds), on the terrain's drawn triangles
// where that is the smooth field, the krait's footing. The body is
// src/creatures/boa.js; this file only decides.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';
import { uniforms } from '../core/env.js';
import {
  islandHeight, islandNormal, standHeight, terrainHeight, lagoonsInfo, caveNearBox, trailQuery, biomeAt,
} from './island.js';
import { figBase } from './fig.js';
import { MeshData } from './palms.js';
import { reedClump, reedMaterial } from './scatter.js';
import { buildBoa, boaCoil, boaCoilR0 } from '../creatures/boa.js';
import { Trail } from '../creatures/krait.js';

const CRAWL = 0.08;     // m/s: a heavy animal in no hurry
const FREEZE = 4.2;     // it stops being a moving thing inside this
const PUFF = 2.1;       // and swells up inside this
const PRESS = 1.05;     // pressed this close it withdraws
const CALM = 1.6;       // hysteresis on the way back out of each ring
const PUFF_PATIENCE = 12; // seconds puffed before it gives up and withdraws
const FAR = 70, NEAR = 30; // the gate: asleep past FAR, quarter rate past NEAR
const POSE_FAR = 40;    // past this the mesh is not rewritten every step
const SUB = 0.05;       // banked time is handed back in steps this size
const HEARD = 25;       // seconds a frog's call stays in its memory

const wrapAng = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const _v = new THREE.Vector3();

// where its belly goes: standHeight is the ground the island's rules stand
// on, but the terrain draws flat triangles between its samples, and a body
// five centimetres thick is swallowed by the difference; wherever
// standHeight IS the smooth field, lie on the drawn triangles instead
function footing(x, z, feetY) {
  const s = standHeight(x, z, feetY);
  return s === islandHeight(x, z) ? terrainHeight(x, z) : s;
}

// A patch of fallen leaves round a spot: flat brown diamonds a hair proud of
// the drawn ground. The coil lies in the middle of it and reads as a hollow.
// Shared with the /components viewer, which feeds it a flat ground.
export function boaLitter(rand, x, z, ground, r = 0.5, n = 56) {
  const data = new MeshData();
  for (let i = 0; i < n; i++) {
    const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * r;
    const lx = x + Math.cos(a) * d, lz = z + Math.sin(a) * d;
    const len = 0.045 + rand() * 0.06, wid = len * (0.3 + rand() * 0.2);
    const rot = rand() * Math.PI * 2;
    // dark brown through red-brown to dry tan
    const tone = rand(), warm = rand();
    const col = [0.14 + tone * 0.34 + warm * 0.08, 0.09 + tone * 0.22, 0.04 + tone * 0.08 - warm * 0.02];
    const ux = Math.cos(rot), uz = Math.sin(rot), vx = -uz, vz = ux;
    const lift = 0.004 + rand() * 0.006;
    const P = (px, pz, u, v) => data.vert(_v.set(px, ground(px, pz) + lift, pz), u, v, col, 0, 0);
    // a leaf: pointed at both ends, widest a third of the way from the stem
    const s0 = P(lx - ux * len * 0.5, lz - uz * len * 0.5, 0, 0.5);
    const l1 = P(lx - ux * len * 0.17 - vx * wid * 0.5, lz - uz * len * 0.17 - vz * wid * 0.5, 0.33, 0);
    const r1 = P(lx - ux * len * 0.17 + vx * wid * 0.5, lz - uz * len * 0.17 + vz * wid * 0.5, 0.33, 1);
    const l2 = P(lx + ux * len * 0.2 - vx * wid * 0.32, lz + uz * len * 0.2 - vz * wid * 0.32, 0.7, 0);
    const r2 = P(lx + ux * len * 0.2 + vx * wid * 0.32, lz + uz * len * 0.2 + vz * wid * 0.32, 0.7, 1);
    const s1 = P(lx + ux * len * 0.5, lz + uz * len * 0.5, 1, 0.5);
    data.tri(s0, l1, r1);
    data.quad(r1, l1, r2, l2); // wound with the two end triangles, so the normals agree
    data.tri(l2, s1, r2);
  }
  const mesh = new THREE.Mesh(data.build(), new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.92, side: THREE.DoubleSide,
  }));
  mesh.receiveShadow = true;
  mesh.name = 'litter';
  return mesh;
}

export function buildGroundBoa(player, frogs, audio) {
  const group = new THREE.Group();
  group.name = 'groundboa';
  const lagoons = lagoonsInfo();
  if (!lagoons.length) {
    // no pond, no frogs, no frog-eater: the audit knows that is correct
    return { group, den: null, morph: null, size: 0, update() {}, pos: () => null, state: () => 'none', force: () => 'no pond' };
  }
  const L = lagoons[0];
  const rand = mulberry32(subSeed('groundboa'));
  const fig = figBase();
  const frogSpots = (frogs && frogs.frogs ? frogs.frogs : []).map((f) => ({ x: f.pos.x, z: f.pos.z }));

  // ---- the den: a hollow in the litter on the bank, just above the reed
  // belt (the reeds stop at 14 cm of freeboard), on level ground, clear of the
  // cave's void, the footpath, the fig's buttresses and the frogs' own perches,
  // and by preference in the forest litter rather than out on open sand
  const denAt = (fb0, fb1, keep, tries) => {
    let best = null;
    for (let i = 0; i < tries; i++) {
      const a = rand() * Math.PI * 2;
      const rr = L.rW * (1.02 + rand() * 0.42);
      const jit = rand();
      const x = L.x + Math.cos(a) * rr, z = L.z + Math.sin(a) * rr;
      const h = islandHeight(x, z), fb = h - L.level;
      if (fb < fb0 || fb > fb1) continue;
      if (islandNormal(x, z).y < 0.88) continue;
      if (caveNearBox(x - 1.5, z - 1.5, x + 1.5, z + 1.5)) continue;
      const tq = trailQuery(x, z);
      if (tq && tq.d < 3) continue;
      if (fig && Math.hypot(x - fig.x, z - fig.z) < 4.5) continue;
      let clear = Infinity;
      for (const p of frogSpots) clear = Math.min(clear, Math.hypot(x - p.x, z - p.z));
      if (clear < keep) continue;
      const bio = biomeAt(x, z);
      const score = Math.min(clear, 3) * 0.3 + bio.w.forest - bio.w.sand * 1.5 + jit * 0.3;
      if (!best || score > best.score) best = { x, z, h, fb, score };
    }
    return best;
  };
  let den = denAt(0.10, 0.45, 1.0, 80) || denAt(0.03, 0.8, 0.4, 80);
  if (!den) {
    const x = L.x + L.rW * 1.2, z = L.z;
    den = { x, z, h: islandHeight(x, z), fb: islandHeight(x, z) - L.level, score: 0 };
  }
  // it lies facing the water
  den.yaw = Math.atan2(-(L.z - den.z), L.x - den.x);
  den.heading = Math.atan2(L.z - den.z, L.x - den.x);

  // ---- the cover: a reed clump on the water side, a smaller one beside,
  // and the litter the coil lies in
  {
    const data = new MeshData();
    const rx = den.x + Math.cos(den.heading) * 0.34, rz = den.z + Math.sin(den.heading) * 0.34;
    reedClump(data, rx, rz, rand);
    const sa = den.heading + (rand() < 0.5 ? 1 : -1) * (1.2 + rand() * 0.5);
    reedClump(data, den.x + Math.cos(sa) * 0.36, den.z + Math.sin(sa) * 0.36, rand);
    const reeds = new THREE.Mesh(data.build(), reedMaterial());
    reeds.castShadow = true;
    reeds.receiveShadow = true;
    reeds.name = 'boaReeds';
    group.add(reeds);
    group.add(boaLitter(rand, den.x, den.z, terrainHeight, 0.5));
  }

  // ---- the animal
  const pick = rand();
  const morph = pick < 0.4 ? 'brick' : pick < 0.65 ? 'orange' : pick < 0.85 ? 'grey' : 'chocolate';
  const size = 0.85 + rand() * 0.3;         // 0.68 to 0.92 m of snake
  const rig = buildBoa(size, morph);
  rig.body.castShadow = true;
  group.add(rig.group);
  const trail = new Trail(220);
  const R = rig.extent.down;                // spine to belly
  const groundAt = (x, z, feetY) => footing(x, z, feetY);

  const K = {
    st: 'rest', prev: 'rest',
    x: den.x, y: 0, z: den.z, yaw: den.yaw, spd: 0,
    path: null, spot: den, atDen: true, hiding: false,
    spiral: null, spiralI: 0, coil: null,
    restT: 30 + Math.random() * 60, forceShift: false,
    wave: { amp: 0, waves: 1.5, phase: Math.random() * 6, lift: 0, tongue: 0, girth: 1 },
    ampK: 0, liftK: 0, girthK: 1, look: 0,
    tongueT: 4 + Math.random() * 6, flick: 0, flicks: 0,
    puffT: 0, hissT: 0, hisses: 0, shifts: 0, holdLift: 0, wasNight: false,
  };
  const heard = new Map(); // frog -> seconds its last call stays remembered

  // the coil lies where it is asked to, centre first: the head walks in from
  // the rim, so the rim point is where the walk starts
  function coilAround(cx, cz, yaw, feetY) {
    const dir = Math.random() < 0.5 ? 1 : -1;
    const R0 = boaCoilR0(size);
    const px = Math.sin(yaw) * dir, pz = Math.cos(yaw) * dir;
    return boaCoil(cx - px * R0, cz - pz * R0, yaw, size, (x, z) => groundAt(x, z, feetY), R, dir);
  }
  // lay it coiled at the den from the first frame, whether or not anyone looks
  {
    K.y = groundAt(den.x, den.z, den.h) + R;
    const c = coilAround(den.x, den.z, den.yaw, K.y);
    const p0 = c.pts[0];
    trail.reset(p0.x, p0.y, p0.z, Math.cos(den.yaw), 0, -Math.sin(den.yaw), rig.len);
    trail.lay(c.pts);
    const a = c.pts[c.pts.length - 2], b = c.pts[c.pts.length - 1];
    K.x = b.x; K.y = b.y; K.z = b.z;
    K.yaw = Math.atan2(-(b.z - a.z), b.x - a.x);
    K.coil = c;
    K.liftK = 2 * R * 0.9;
    K.wave.lift = K.liftK;
    rig.update(trail, K.wave);
  }

  // ---- the bank: a spot on it, and the way there ----
  // a bank point near bearing `a` from the pond's centre with a little dry
  // ground under it, scanning outward from the reeds' edge
  function bankPoint(a, r0 = 0.98, r1 = 1.45) {
    for (let k = 0; k < 14; k++) {
      const rr = L.rW * (r0 + (r1 - r0) * k / 13);
      const x = L.x + Math.cos(a) * rr, z = L.z + Math.sin(a) * rr;
      const fb = islandHeight(x, z) - L.level;
      if (fb >= 0.06 && fb <= 0.45 && islandNormal(x, z).y > 0.84
        && !caveNearBox(x - 1, z - 1, x + 1, z + 1)) return { x, z, a };
    }
    return null;
  }
  // the ambush spots the night offers, weighted toward the frogs it has
  // heard calling lately (and a little toward any frog at all)
  function pickSpot() {
    const a0 = Math.atan2(den.z - L.z, den.x - L.x);
    const cands = [];
    for (let i = 0; i < 18; i++) {
      const a = a0 + (Math.random() - 0.5) * 2.6;
      const p = bankPoint(a, 0.98 + Math.random() * 0.2, 1.45);
      if (!p) continue;
      const tq = trailQuery(p.x, p.z);
      if (tq && tq.d < 2.5) continue;
      if (fig && Math.hypot(p.x - fig.x, p.z - fig.z) < 3.5) continue;
      if (Math.hypot(p.x - K.x, p.z - K.z) < 1.0) continue;
      if (Math.hypot(p.x - player.pos.x, p.z - player.pos.z) < 6) continue; // never toward you
      let w = 0.3;
      for (const f of frogs.frogs) {
        const d = Math.hypot(f.pos.x - p.x, f.pos.z - p.z);
        if (d > 5) continue;
        w += ((heard.get(f) || 0) > 0 ? 1.4 : 0.25) / (1 + d);
      }
      cands.push({ ...p, w });
    }
    if (!cands.length) return null;
    let sum = 0;
    for (const c of cands) sum += c.w;
    let r = Math.random() * sum;
    for (const c of cands) { r -= c.w; if (r <= 0) return c; }
    return cands[cands.length - 1];
  }
  // the way along the bank: a straight crawl to a near spot, else waypoints
  // round the shore every 0.4 rad, so it never wades the pond to get there
  function pathTo(spot) {
    const a0 = Math.atan2(K.z - L.z, K.x - L.x);
    const da = wrapAng(spot.a - a0);
    const pts = [];
    const n = Math.floor(Math.abs(da) / 0.4);
    for (let k = 1; k <= n; k++) {
      const p = bankPoint(a0 + Math.sign(da) * 0.4 * k, 1.04, 1.4);
      if (p) pts.push(p);
    }
    pts.push(spot);
    return pts;
  }
  function setOut(spot, home) {
    K.path = pathTo(spot);
    K.spot = spot;
    K.atDen = false;
    K.hiding = false;
    K.st = home ? 'withdraw' : 'crawl';
    K.shifts++;
  }
  const denSpot = () => ({ x: den.x, z: den.z, a: Math.atan2(den.z - L.z, den.x - L.x), den: true });

  // how the head's yaw is bent by what is ahead: the water (it turns along
  // the bank rather than into the pond), the berm behind, the fig's trunk
  function steer(wantYaw) {
    const ax = K.x + Math.cos(K.yaw) * 0.3, az = K.z - Math.sin(K.yaw) * 0.3;
    const fbA = islandHeight(ax, az) - L.level;
    const out = Math.atan2(-(az - L.z), ax - L.x);
    if (fbA < 0.03) wantYaw += clamp(wrapAng(out - wantYaw), -1.2, 1.2) * 0.9;
    else if (fbA > 0.7) wantYaw += clamp(wrapAng(out + Math.PI - wantYaw), -1.2, 1.2) * 0.6;
    if (fig) {
      const dx = ax - fig.x, dz = az - fig.z, d = Math.hypot(dx, dz);
      if (d < 1.9 && d > 1e-3) {
        const cross = Math.cos(K.yaw) * (-dz) - (-Math.sin(K.yaw)) * (-dx);
        wantYaw += (cross > 0 ? -1 : 1) * 1.4 * (1 - d / 1.9);
      }
    }
    return wantYaw;
  }

  const hiss = () => {
    K.hisses++;
    if (audio && audio.hissAt) audio.hissAt(K.x, K.z, 0.7);
  };

  // ------------------------------------------------------------ one tick
  function tick(h, nf) {
    const pd = Math.hypot(K.x - player.pos.x, K.z - player.pos.z);
    const night = nf > 0.55;

    // what it has heard lately (the chorus is read, never touched)
    for (const f of frogs.frogs) {
      if (f.calling > 0) heard.set(f, HEARD);
      else { const t = heard.get(f); if (t > 0) heard.set(f, t - h); }
    }

    // ---- the shy rule, over every quiet state (a withdrawal in progress is
    // already its answer to you, and is not interrupted) ----
    const quiet = K.st === 'rest' || K.st === 'crawl' || (K.st === 'settle' && !K.hiding);
    if (quiet && pd < FREEZE) { K.prev = K.st; K.st = 'freeze'; K.holdLift = K.liftK; }
    // nightfall starts the clock on the first shift of the night
    if (night && !K.wasNight) K.restT = Math.min(K.restT, 20 + Math.random() * 90);
    K.wasNight = night;

    let wantYaw = K.yaw, wantSpd = 0, amp = 0, waves = 1.5, lift = 0, girth = 1, tongueOK = true;
    const coilLift = 2 * R * 0.9;
    // head up a little to look when someone is in the middle distance
    K.look += ((pd < 7 && pd > FREEZE ? 1 : 0) - K.look) * Math.min(h * 1.2, 1);

    if (K.st === 'rest') {
      lift = coilLift + 0.02 * size * K.look + Math.sin(K.wave.phase * 0.25) * 0.002;
      K.restT -= h;
      if ((night || K.forceShift) && K.restT <= 0) {
        K.forceShift = false;
        const s = pickSpot();
        if (s) setOut(s, false);
        else K.restT = 30 + Math.random() * 30;
      } else if (!night && nf < 0.3 && !K.atDen && K.restT <= 0) {
        setOut(denSpot(), false);
      }
    } else if (K.st === 'crawl' || K.st === 'withdraw') {
      const tgt = K.path[0];
      const td = Math.hypot(tgt.x - K.x, tgt.z - K.z);
      wantYaw = Math.atan2(-(tgt.z - K.z), tgt.x - K.x);
      const slow = K.st === 'withdraw' ? 0.8 : 1;
      wantSpd = CRAWL * slow;
      amp = 0.6; waves = 1.5;
      lift = 0.012 * size + 0.01 * K.look;
      girth = K.st === 'withdraw' ? 1.08 : 1;
      if (td < (K.path.length > 1 ? 0.35 : 0.10)) {
        K.path.shift();
        if (!K.path.length) {
          // the coil starts under the head and winds in beside it
          K.path = null;
          K.spiral = boaCoil(K.x, K.z, K.yaw, size, (x, z) => groundAt(x, z, K.y), R, Math.random() < 0.5 ? 1 : -1);
          K.spiralI = 0;
          K.st = 'settle';
          K.atDen = !!K.spot.den;
        }
      }
    } else if (K.st === 'settle') {
      // walk the spiral, laying the body down behind the head
      const pts = K.spiral.pts;
      const p = pts[Math.min(K.spiralI, pts.length - 1)];
      wantYaw = Math.atan2(-(p.z - K.z), p.x - K.x);
      wantSpd = CRAWL * 0.9;
      amp = 0.35 * (1 - K.spiralI / pts.length); waves = 1.6;
      lift = 0.008 + coilLift * clamp(K.spiralI / pts.length - 0.6, 0, 0.4) * 2.5;
      girth = K.hiding ? 1.05 : 1;
      if (Math.hypot(p.x - K.x, p.z - K.z) < 0.012) K.spiralI++;
      if (K.spiralI >= pts.length) {
        K.coil = K.spiral;
        K.spiral = null;
        if (K.hiding) { K.st = 'hide'; }
        else {
          // by night the next shift is an hour or two of frog time away; by
          // day it stays put at the den, or heads home if it is not there
          K.st = 'rest';
          K.restT = night ? 50 + Math.random() * 110 : (K.atDen ? 1e9 : 40 + Math.random() * 80);
        }
      }
    } else if (K.st === 'freeze') {
      // a stone: nothing moves, not even the tongue
      tongueOK = false;
      lift = K.holdLift;
      if (pd < PUFF) { K.st = 'puff'; K.puffT = 0; K.hissT = 0.4; }
      else if (pd > FREEZE + CALM) {
        K.st = K.prev;
        if (K.st === 'rest' && K.restT < 1e8) K.restT = Math.max(K.restT, 8);
      }
    } else if (K.st === 'puff') {
      // swollen, head up and back a little, hissing at you every so often
      tongueOK = false;
      girth = 1.3;
      lift = K.holdLift + 0.02 * size;
      K.puffT += h;
      K.hissT -= h;
      if (K.hissT <= 0) { hiss(); K.hissT = 5 + Math.random() * 5; }
      if (pd > PUFF + CALM) K.st = 'freeze';
      else if (pd < PRESS || K.puffT > PUFF_PATIENCE) {
        if (K.atDen && !K.path) { K.st = 'hide'; }
        else { K.hiding = true; setOut(denSpot(), true); }
      }
    } else if (K.st === 'hide') {
      // withdrawn into its cover: the coil stays, the head goes down last
      tongueOK = false;
      lift = 0;
      girth = 1.04;
      if (pd > FREEZE + CALM + 1) {
        K.st = 'rest'; K.hiding = false;
        K.restT = 30 + Math.random() * 60;
      }
    }

    // ---- move the head ----
    const moving = K.st === 'crawl' || K.st === 'withdraw' || K.st === 'settle';
    if (moving) {
      if (K.st !== 'settle') wantYaw = steer(wantYaw);
      const turn = K.st === 'settle' ? 6 : 1.4;
      K.yaw += clamp(wrapAng(wantYaw - K.yaw), -turn * h, turn * h);
    }
    K.spd += (wantSpd - K.spd) * Math.min(h * 2.5, 1);
    if (!moving) K.spd = 0;
    const step = K.spd * h;
    if (step > 0) {
      K.x += Math.cos(K.yaw) * step;
      K.z += -Math.sin(K.yaw) * step;
      K.y = groundAt(K.x, K.z, K.y) + R;
      trail.push(K.x, K.y, K.z);
    }

    // ---- the wave, the neck, the girth, the tongue ----
    K.ampK += (amp - K.ampK) * Math.min(h * 1.5, 1);
    const liftRate = K.st === 'hide' ? 0.6 : 2.0;
    K.liftK += (lift - K.liftK) * Math.min(h * liftRate, 1);
    K.girthK += (girth - K.girthK) * Math.min(h * (girth > K.girthK ? 1.6 : 0.7), 1);
    K.wave.phase += h * (Math.PI * 2 * waves * K.spd * 1.9 / rig.len);
    K.wave.amp = K.ampK;
    K.wave.waves += (waves - K.wave.waves) * Math.min(h * 1.5, 1);
    K.wave.lift = K.liftK;
    K.wave.girth = K.girthK;
    // tongue: flicks in twos and threes, oftener on the move and at night
    K.tongueT -= h;
    if (K.tongueT <= 0 && K.flicks <= 0 && tongueOK) {
      K.flicks = 1 + Math.floor(Math.random() * 3);
      K.flick = 0;
      K.tongueT = moving ? 1.5 + Math.random() * 3 : (night ? 4 : 7) + Math.random() * 8;
    }
    if (!tongueOK) { K.flicks = 0; K.wave.tongue = 0; }
    else if (K.flicks > 0) {
      K.flick += h / 0.5;
      if (K.flick >= 1) { K.flick = 0; K.flicks--; }
      K.wave.tongue = K.flicks > 0 ? Math.sin(K.flick * Math.PI) : 0;
    } else K.wave.tongue = 0;
  }

  // Gated like the pond's other animals, on the sea kraits' pattern: asleep
  // past 70 m banking up to 2 s, quarter rate from 30 m out, full rate close
  // in, the banked time handed back in 50 ms steps. The update draws no
  // seeded randoms, so a sleep only ever moves the timing of a far-off shift.
  let _skip = 0, _tick = 0, _pose = 0;
  function update(t, dt) {
    const ddx = K.x - player.pos.x, ddz = K.z - player.pos.z;
    const d2 = ddx * ddx + ddz * ddz;
    if (d2 > FAR * FAR) { _skip = Math.min(_skip + dt, 2); return; }
    if (d2 > NEAR * NEAR && (_tick = (_tick + 1) & 3) !== 0) {
      _skip = Math.min(_skip + dt, 2);
      return;
    }
    let step = dt + _skip;
    _skip = 0;
    const nf = uniforms.uNightF.value;
    while (step > 1e-6) {
      const h = Math.min(step, SUB);
      tick(h, nf);
      step -= h;
    }
    if (d2 < POSE_FAR * POSE_FAR || (_pose++ & 7) === 0) rig.update(trail, K.wave);
  }

  return {
    group, update, den, morph, size, rig, trail, pond: L,
    pos: () => ({
      x: K.x, y: K.y, z: K.z, state: K.st, morph, atDen: K.atDen,
      girth: +K.girthK.toFixed(2), lift: +K.liftK.toFixed(3), shifts: K.shifts, hisses: K.hisses,
    }),
    state: () => K.st,
    // tooling: push it along without waiting for the night or walking up
    force(kind) {
      if (kind === 'shift') { K.forceShift = true; K.restT = 0; if (K.st === 'hide') K.st = 'rest'; }
      else if (kind === 'home') { if (!K.atDen || K.st !== 'rest') { K.hiding = false; setOut(denSpot(), false); } }
      else if (kind === 'freeze') { if (K.st === 'rest' || K.st === 'crawl' || K.st === 'settle') { K.prev = K.st; K.st = 'freeze'; K.holdLift = K.liftK; } }
      else if (kind === 'puff') { if (K.st !== 'puff') { if (K.st !== 'freeze') { K.prev = K.st; K.holdLift = K.liftK; } K.st = 'puff'; K.puffT = 0; K.hissT = 0.2; } }
      else if (kind === 'hide') { if (K.atDen) K.st = 'hide'; else { K.hiding = true; setOut(denSpot(), true); } }
      else if (kind === 'rest') { K.st = 'rest'; K.restT = 1e9; }
      return K.st;
    },
  };
}
