// The Bismarck ringed python's brain. One Bothrochilus boa per island, denned
// in the palm grove: the field guides' "often found in piles of coconut
// husks" taken literally, a heap of split husks and old nuts under the palms
// at the most nut-littered patch of grove floor, sited off a fresh
// subSeed('python') stream so nothing the palms, the nuts, the camp or the
// hammock drew ever moves.
//
// The character is patience. By day it lies coiled in the pocket of the husk
// pile, the heap hiding most of it: a glimpse of dark coils between the
// husks and a head held up out of the middle. After dusk it comes out and
// works the grove floor and the forest edge in a slow lateral crawl, going
// nut to fallen nut, pausing over each with its tongue going, and every so
// often stopping to raise its head and hold it dead still to test the air.
// Before dawn it crawls home and coils. Shy in the placid python way: walk
// up and it freezes; press it and it withdraws unhurriedly into the husks,
// coiling in head-last, the head watching you and going down last. It never
// strikes and never chases: there are no venomous land snakes on these
// islands and this one relies on not being seen.
//
// Placement draws only from the seeded stream at build. Everything at
// runtime (where next, when, how long) rolls Math.random(), so the update is
// gate-legal and can never disturb another system's seeded draws. It lies on
// standHeight (the cave's two grounds), on the terrain's drawn triangles
// where that is the smooth field, the krait's footing. The body is
// src/creatures/python.js; this file only decides.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';
import { uniforms, DAY_CYCLE_SECONDS } from '../core/env.js';
import {
  islandHeight, islandNormal, standHeight, terrainHeight, trailQuery, caveNearBox, lagoonFreeboard, biomeAt,
} from './island.js';
import { SUNRISE_TOD } from './sky.js';
import { MeshData } from './palms.js';
import { huskTexture } from '../core/textures.js';
import { buildPython, pythonCoil, pythonCoilR0 } from '../creatures/python.js';
import { Trail } from '../creatures/krait.js';

const CRAWL = 0.13;      // m/s: a body length every twelve seconds
const FREEZE = 3.6;      // it stops being a moving thing inside this
const PRESS = 2.0;       // pressed this close it withdraws
const CALM = 1.6;        // hysteresis on the way back out of each ring
const PATIENCE = 7;      // seconds frozen before it gives up and withdraws
const ROAM = 16;         // how far from the den a night's work reaches
const DRY = 1.7;         // the den's ground stands at least this high (spring tide + swash)
const WET = 0.3;         // it never crawls where the ground is this close to the water
const FAR = 80, NEAR = 30; // the gate: asleep past FAR, quarter rate past NEAR
const POSE_FAR = 40;     // past this the mesh is not rewritten every step
const SUB = 0.05;        // banked time is handed back in steps this size
const DAWN_MARGIN = 0.03; // of a day: home and coiled this long before sunrise

const wrapAng = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const _v = new THREE.Vector3();
const _e = new THREE.Euler();

// where its belly goes: standHeight is the ground the island's rules stand
// on, but the terrain draws flat triangles between its samples, and a body
// five centimetres thick is swallowed by the difference; wherever
// standHeight IS the smooth field, lie on the drawn triangles instead
function footing(x, z, feetY) {
  const s = standHeight(x, z, feetY);
  return s === islandHeight(x, z) ? terrainHeight(x, z) : s;
}

// ------------------------------------------------------------ the husk pile
// A heap of split coconut husks round a pocket the snake coils in: an inner
// ring of halves leaning outward off the coil so their raised inner rims roof
// the outer turns, an outer ring on the ground round them, loose halves and
// a few old whole nuts scattered about. Each half is two sheets (a weathered
// outside, a fibrous inside) so the cups read hollow. `R0` is the coil's
// outer radius the pocket is cut for. Shared with the /components viewer,
// which feeds it a flat ground.
export function huskPile(rand, x, z, ground, R0 = 0.15) {
  const data = new MeshData();
  const NLAT = 5, NLON = 10;
  // a half husk: dome axis local +y, open side -y, centre c, tipped by the
  // euler (pitch about the axis toward the pile's centre, yaw, roll)
  const husk = (cx, cz, cy, r, pitch, yaw, roll, cupUp) => {
    _e.set(pitch, yaw, roll + (cupUp ? Math.PI : 0), 'YXZ');
    // weathered grey-brown outside, the fibre inside gone pale and dry
    const grey = rand() * 0.35, warm = rand() * 0.12;
    const cOut = [0.62 + grey + warm, 0.60 + grey * 0.9, 0.55 + grey * 0.8 - warm * 0.5];
    const cIn = [1.05 + warm, 0.92 + warm * 0.4, 0.68];
    // a half husk is longer than it is wide, and its torn rim is ragged
    const ex = 1.28 + rand() * 0.14, ez = 0.84 + rand() * 0.1;
    const rag = [];
    for (let j = 0; j <= NLON; j++) rag.push(j === NLON ? rag[0] : (rand() - 0.5) * 0.22);
    const sheet = (rr, col, flip) => {
      const rows = [];
      for (let i = 0; i <= NLAT; i++) {
        const ph = (i / NLAT) * Math.PI * 0.5;          // 0 at the rim, pi/2 at the pole
        const row = [];
        for (let j = 0; j <= NLON; j++) {
          const th = (j / NLON) * Math.PI * 2;
          const wob = 1 + (j === NLON ? 0 : (rand() - 0.5) * 0.03);
          // the rim torn: its height wanders round the piece
          const py = Math.sin(ph) * rr * 0.64 + (1 - i / NLAT) * rag[j] * rr;
          _v.set(Math.cos(th) * Math.cos(ph) * rr * wob * ex, py, Math.sin(th) * Math.cos(ph) * rr * wob * ez);
          _v.applyEuler(_e);
          _v.x += cx; _v.y += cy; _v.z += cz;
          // the uv window keeps off the nut's painted face (its three pores
          // sit at u 0.47..0.53, v 0.25..0.33 of the husk sheet)
          row.push(data.vert(_v, 0.55 + (j / NLON) * 0.85, 0.45 + (i / NLAT) * 0.5, col, 0, 0));
        }
        rows.push(row);
      }
      for (let i = 0; i < NLAT; i++) {
        for (let j = 0; j < NLON; j++) {
          const a = rows[i][j], b = rows[i][j + 1], c = rows[i + 1][j], d = rows[i + 1][j + 1];
          if (flip) data.quad(a, c, b, d); else data.quad(a, b, c, d);
        }
      }
      return rows[0];
    };
    const rimO = sheet(r, cOut, false);
    const rimI = sheet(r * 0.9, cIn, true);
    // the rim: a band of husk fibre between the two sheets
    for (let j = 0; j < NLON; j++) data.quad(rimO[j], rimI[j], rimO[j + 1], rimI[j + 1]);
  };
  // an old whole nut, half sunk, the husk gone grey
  const nut = (cx, cz, r) => {
    const g = 0.28 + rand() * 0.14;
    const col = [g + 0.08, g + 0.02, g - 0.06];
    const cy = ground(cx, cz) + r * 0.55;
    _e.set(rand() * 6.3, rand() * 6.3, 0, 'YXZ');
    const rows = [];
    for (let i = 0; i <= 6; i++) {
      const ph = (i / 6) * Math.PI - Math.PI / 2;
      const row = [];
      for (let j = 0; j <= NLON; j++) {
        const th = (j / NLON) * Math.PI * 2;
        _v.set(Math.cos(th) * Math.cos(ph) * r, Math.sin(ph) * r * 0.86, Math.sin(th) * Math.cos(ph) * r);
        _v.applyEuler(_e);
        _v.x += cx; _v.y += cy; _v.z += cz;
        row.push(data.vert(_v, (j / NLON) * 0.9 + 0.55, i / 6, col, 0, 0));
      }
      rows.push(row);
    }
    for (let i = 0; i < 6; i++) for (let j = 0; j < NLON; j++) data.quad(rows[i][j], rows[i][j + 1], rows[i + 1][j], rows[i + 1][j + 1]);
  };

  // the inner ring: up on the coil's shoulder, tipped outward so the inner
  // rims lift into a roof over the outer turns and the middle stays open;
  // one gap left in it, the way in
  const n2 = 4 + Math.floor(rand() * 2);
  const a2 = rand() * Math.PI * 2, gap = Math.floor(rand() * n2);
  for (let i = 0; i < n2; i++) {
    if (i === gap) continue;
    const a = a2 + (i / n2) * Math.PI * 2 + (rand() - 0.5) * 0.5;
    const rc = R0 * 1.05 + rand() * 0.05;
    const cx = x + Math.cos(a) * rc, cz = z + Math.sin(a) * rc;
    const r = 0.092 + rand() * 0.02;
    husk(cx, cz, ground(cx, cz) + 0.07 + rand() * 0.03, r, 0.7 + rand() * 0.35, Math.PI / 2 - a + (rand() - 0.5) * 0.6, (rand() - 0.5) * 0.4, false);
  }
  // the outer ring, on the ground, thrown down any way up
  const n1 = 7 + Math.floor(rand() * 2);
  const a1 = rand() * Math.PI * 2;
  for (let i = 0; i < n1; i++) {
    const a = a1 + (i / n1) * Math.PI * 2 + (rand() - 0.5) * 0.5;
    const rc = R0 * 1.75 + rand() * 0.10;
    const cx = x + Math.cos(a) * rc, cz = z + Math.sin(a) * rc;
    const r = 0.092 + rand() * 0.03;
    const cup = rand() < 0.4;
    husk(cx, cz, ground(cx, cz) + (cup ? 0.015 : 0.02 + rand() * 0.02), r,
      cup ? (rand() - 0.5) * 0.5 : -0.2 + rand() * 0.9, Math.PI / 2 - a + (rand() - 0.5) * 1.2, (rand() - 0.5) * 0.5, cup);
  }
  // the litter round the heap: loose halves and old nuts
  const nl = 4 + Math.floor(rand() * 3);
  for (let i = 0; i < nl; i++) {
    const a = rand() * Math.PI * 2, d = R0 * 2.6 + rand() * 0.45;
    const cx = x + Math.cos(a) * d, cz = z + Math.sin(a) * d;
    const cup = rand() < 0.4;
    husk(cx, cz, ground(cx, cz) + 0.015, 0.085 + rand() * 0.035, (rand() - 0.5) * 0.5, rand() * 6.3, (rand() - 0.5) * 0.5, cup);
  }
  const nn = 2 + Math.floor(rand() * 2);
  for (let i = 0; i < nn; i++) {
    const a = rand() * Math.PI * 2, d = R0 * 2.2 + rand() * 0.5;
    nut(x + Math.cos(a) * d, z + Math.sin(a) * d, 0.10 + rand() * 0.03);
  }
  const mesh = new THREE.Mesh(data.build(), new THREE.MeshStandardMaterial({
    map: huskTexture(), vertexColors: true, roughness: 0.92, side: THREE.DoubleSide,
  }));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = 'huskpile';
  return mesh;
}

// `palms` is the grove ({ trees }), `coconuts` the loose nuts ({ nuts }), `sky`
// the day clock; `keep` names what the den stays clear of: the fires, the
// hammock, the robber crab's den, the forest's trunks.
export function buildRingedPython(player, palms, coconuts, sky, keep = {}) {
  const group = new THREE.Group();
  group.name = 'python';
  const trees = palms && palms.trees ? palms.trees : [];
  const nuts = coconuts && coconuts.nuts ? coconuts.nuts : [];
  if (!trees.length) {
    return { group, den: null, size: 0, update() {}, pos: () => null, state: () => 'none', force: () => 'no palms' };
  }
  const rand = mulberry32(subSeed('python'));
  const fires = keep.fires || [];
  const hammock = keep.hammock && keep.hammock.sited ? keep.hammock.mid : null;
  const crabDen = keep.crabDen || null;
  const plants = keep.forest && keep.forest.plants ? keep.forest.plants : [];

  const nutsNear = (x, z, r) => {
    let n = 0;
    for (const nt of nuts) if (Math.hypot(nt.mesh.position.x - x, nt.mesh.position.z - z) < r) n++;
    return n;
  };
  const palmsNear = (x, z, r) => {
    let n = 0;
    for (const t of trees) if (Math.hypot(t.base.x - x, t.base.z - z) < r) n++;
    return n;
  };
  const trunkDist = (x, z) => {
    let d = Infinity;
    for (const t of trees) d = Math.min(d, Math.hypot(t.base.x - x, t.base.z - z));
    return d;
  };
  // the ground rules everything it does on land obeys: dry, level, off the
  // path, out of the cave's void, clear of the pond
  const walkable = (x, z, tide) => islandHeight(x, z) > tide + WET
    && islandNormal(x, z).y > 0.78 && lagoonFreeboard(x, z) > 0.25
    && !caveNearBox(x - 0.6, z - 0.6, x + 0.6, z + 0.6);

  // ---- the den: under the palms, on the most husk-littered patch of level
  // floor that stands clear of the spring tide, the footpath, the camp, the
  // hammock, the robber crab and every trunk
  let den = null;
  for (let i = 0; i < 180; i++) {
    const t = trees[Math.floor(rand() * trees.length)];
    const a = rand() * Math.PI * 2, d = 1.5 + rand() * 2.2, jit = rand();
    const x = t.base.x + Math.cos(a) * d, z = t.base.z + Math.sin(a) * d;
    const h = islandHeight(x, z);
    if (h < DRY) continue;
    if (islandNormal(x, z).y < 0.9) continue;
    if (lagoonFreeboard(x, z) < 0.6) continue;
    if (caveNearBox(x - 2, z - 2, x + 2, z + 2)) continue;
    const tq = trailQuery(x, z);
    if (tq && tq.d < 3) continue;
    if (trunkDist(x, z) < 1.2) continue;
    let ok = true;
    for (const f of fires) if (Math.hypot(f.pos.x - x, f.pos.z - z) < 5) { ok = false; break; }
    if (ok && hammock && Math.hypot(hammock.x - x, hammock.z - z) < 4.5) ok = false;
    if (ok && crabDen && Math.hypot(crabDen.x - x, crabDen.z - z) < 7) ok = false;
    if (ok) for (const p of plants) if (Math.hypot(p.x - x, p.z - z) < 1.2) { ok = false; break; }
    if (!ok) continue;
    const nn = nutsNear(x, z, 6), pn = palmsNear(x, z, 9);
    const score = Math.min(nn, 5) + Math.min(pn - 1, 4) * 0.5 + jit * 0.4;
    if (!den || score > den.score) den = { x, z, h, score, nuts: nn, palms: pn };
  }
  if (!den) {
    // a grove that leaves no room: sit down two metres off the first trunk
    const t = trees[0];
    const x = t.base.x + 2, z = t.base.z;
    den = { x, z, h: islandHeight(x, z), score: 0, nuts: nutsNear(x, z, 6), palms: palmsNear(x, z, 9) };
  }
  den.toTrunk = trunkDist(den.x, den.z);
  // it lies facing into the grove: toward the middle of the palms round it
  {
    let mx = 0, mz = 0, n = 0;
    for (const t of trees) {
      if (Math.hypot(t.base.x - den.x, t.base.z - den.z) < 14) { mx += t.base.x; mz += t.base.z; n++; }
    }
    den.yaw = n ? Math.atan2(-(mz / n - den.z), mx / n - den.x) : rand() * Math.PI * 2;
  }

  // ---- the animal
  const size = 0.92 + rand() * 0.2;           // 1.56 to 1.9 m of snake
  const rig = buildPython(size, 'adult');
  rig.body.castShadow = true;
  group.add(rig.group);
  const R0 = pythonCoilR0(size);
  group.add(huskPile(rand, den.x, den.z, terrainHeight, R0));
  const trail = new Trail(300);
  const R = rig.extent.down;                  // spine to belly
  const groundAt = (x, z, feetY) => footing(x, z, feetY);

  const K = {
    st: 'rest', prev: 'rest',
    x: den.x, y: 0, z: den.z, yaw: den.yaw, spd: 0,
    path: null, spot: null, atDen: true, hiding: false, homing: false,
    spiral: null, spiralI: 0,
    restT: 1e9, holdT: 0, pauseT: 0, pathT: 0, freezeT: 0, hideT: 0, forceShift: false,
    wave: { amp: 0, waves: 1.3, phase: Math.random() * 6, lift: 0, tongue: 0, girth: 1 },
    ampK: 0, liftK: 0, look: 0, bob: Math.random() * 6,
    tongueT: 3 + Math.random() * 5, flick: 0, flicks: 0,
    shifts: 0, hides: 0, tests: 0, nutsSeen: 0, wasNight: false, holdLift: 0,
  };

  // the coil lies where it is asked to, centre first: the head walks in from
  // the rim, so the rim point is where the walk starts
  function coilAround(cx, cz, yaw, feetY) {
    const dir = Math.random() < 0.5 ? 1 : -1;
    const px = Math.sin(yaw) * dir, pz = Math.cos(yaw) * dir;
    return pythonCoil(cx - px * R0, cz - pz * R0, yaw, size, (x, z) => groundAt(x, z, feetY), R, dir);
  }
  // lay it coiled in the pocket from the first frame
  {
    K.y = groundAt(den.x, den.z, den.h) + R;
    const c = coilAround(den.x, den.z, den.yaw, K.y);
    const p0 = c.pts[0];
    trail.reset(p0.x, p0.y, p0.z, Math.cos(den.yaw), 0, -Math.sin(den.yaw), rig.len);
    trail.lay(c.pts);
    const a = c.pts[c.pts.length - 2], b = c.pts[c.pts.length - 1];
    K.x = b.x; K.y = b.y; K.z = b.z;
    K.yaw = Math.atan2(-(b.z - a.z), b.x - a.x);
    K.liftK = 0.03 * size;
    K.wave.lift = K.liftK;
    rig.update(trail, K.wave);
  }

  // ---- the night's work: a spot to go to, and the way there ----
  // a fallen nut inside its beat (never one you are standing by), a patch of
  // grove floor by a trunk, or the forest's edge where the sand gives out
  function pickSpot() {
    const tide = uniforms.uTide.value;
    const roll = Math.random();
    const okSpot = (x, z) => {
      if (Math.hypot(x - den.x, z - den.z) > ROAM) return false;
      if (Math.hypot(x - K.x, z - K.z) < 1.2) return false;
      if (Math.hypot(x - player.pos.x, z - player.pos.z) < 6) return false;
      if (!walkable(x, z, tide) || islandHeight(x, z) < tide + WET + 0.3) return false;
      const tq = trailQuery(x, z);
      if (tq && tq.d < 2.5) return false;
      for (const f of fires) if (Math.hypot(f.pos.x - x, f.pos.z - z) < 4) return false;
      return true;
    };
    if (roll < 0.55) {
      const cands = [];
      for (const nt of nuts) {
        const p = nt.mesh.position;
        if (nt === K.lastNut) continue;
        if (okSpot(p.x, p.z) && trunkDist(p.x, p.z) > 0.5) cands.push(nt);
      }
      if (cands.length) {
        const nt = cands[Math.floor(Math.random() * cands.length)];
        const p = nt.mesh.position;
        // stop a little short, on the side it is coming from
        const dx = K.x - p.x, dz = K.z - p.z, l = Math.hypot(dx, dz) || 1;
        return { x: p.x + dx / l * 0.28, z: p.z + dz / l * 0.28, kind: 'nut', nut: nt };
      }
    }
    if (roll < 0.8) {
      for (let i = 0; i < 14; i++) {
        const t = trees[Math.floor(Math.random() * trees.length)];
        if (Math.hypot(t.base.x - den.x, t.base.z - den.z) > ROAM) continue;
        const a = Math.random() * Math.PI * 2, d = 1.2 + Math.random() * 2.2;
        const x = t.base.x + Math.cos(a) * d, z = t.base.z + Math.sin(a) * d;
        if (okSpot(x, z) && trunkDist(x, z) > 0.9) return { x, z, kind: 'floor' };
      }
    }
    // the forest edge: where the trees begin, at the roam's rim
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2, d = 7 + Math.random() * (ROAM - 7);
      const x = den.x + Math.cos(a) * d, z = den.z + Math.sin(a) * d;
      if (!okSpot(x, z) || trunkDist(x, z) < 0.9) continue;
      const fw = biomeAt(x, z).w.forest;
      if (fw < 0.3 || fw > 0.8) continue;
      let clear = true;
      for (const p of plants) if (Math.hypot(p.x - x, p.z - z) < 1.0) { clear = false; break; }
      if (clear) return { x, z, kind: 'edge' };
    }
    // nothing tonight: a patch of floor near home
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2, d = 2 + Math.random() * 5;
      const x = den.x + Math.cos(a) * d, z = den.z + Math.sin(a) * d;
      if (okSpot(x, z) && trunkDist(x, z) > 0.9) return { x, z, kind: 'floor' };
    }
    return null;
  }
  const denSpot = () => ({ x: den.x, z: den.z, kind: 'den', den: true });
  function setOut(spot, home) {
    K.path = [spot];
    K.spot = spot;
    K.atDen = false;
    K.homing = !!spot.den;
    K.st = home ? 'withdraw' : 'crawl';
    K.pathT = Math.hypot(spot.x - K.x, spot.z - K.z) / CRAWL * 1.8 + 25;
    K.pauseT = 14 + Math.random() * 22;
    K.shifts++;
  }

  // how the head's yaw is bent by what is ahead: trunks, the water's edge
  // and steep ground (it turns for home rather than into them), and you,
  // when it is going home past where you stand
  function steer(wantYaw) {
    const ax = K.x + Math.cos(K.yaw) * 0.45, az = K.z - Math.sin(K.yaw) * 0.45;
    for (const t of trees) {
      const dx = ax - t.base.x, dz = az - t.base.z, d = Math.hypot(dx, dz);
      if (d < 1.4 && d > 1e-3) {
        const cross = Math.cos(K.yaw) * (-dz) - (-Math.sin(K.yaw)) * (-dx);
        wantYaw += (cross > 0 ? -1 : 1) * 1.6 * (1 - d / 1.4);
      }
    }
    {
      const dx = ax - player.pos.x, dz = az - player.pos.z, d = Math.hypot(dx, dz);
      if (d < 2.4 && d > 1e-3) {
        const cross = Math.cos(K.yaw) * (-dz) - (-Math.sin(K.yaw)) * (-dx);
        wantYaw += (cross > 0 ? -1 : 1) * 1.2 * (1 - d / 2.4);
      }
    }
    if (!walkable(ax, az, uniforms.uTide.value)) {
      const home = Math.atan2(-(den.z - az), den.x - ax);
      wantYaw += clamp(wrapAng(home - wantYaw), -1.4, 1.4) * 0.9;
    }
    return wantYaw;
  }

  // seconds of night left before it wants to be home and coiled
  const toDawn = () => {
    const tod = sky ? sky.getTod() : 0.5;
    return ((SUNRISE_TOD - DAWN_MARGIN - tod) % 1 + 1) % 1 * DAY_CYCLE_SECONDS;
  };
  const homeNeed = () => Math.hypot(K.x - den.x, K.z - den.z) / CRAWL + 45;

  // ------------------------------------------------------------ one tick
  function tick(h, nf) {
    const pd = Math.hypot(K.x - player.pos.x, K.z - player.pos.z);
    const night = nf > 0.55;

    // ---- the shy rule, over every quiet state (a withdrawal in progress is
    // already its answer to you, and is not interrupted) ----
    const quiet = K.st === 'crawl' || K.st === 'inspect' || K.st === 'test' || (K.st === 'settle' && !K.hiding);
    if (quiet && pd < FREEZE) { K.prev = K.st; K.st = 'freeze'; K.freezeT = 0; K.holdLift = K.liftK; }
    if (K.st === 'rest' && pd < FREEZE) {
      // in its pocket the head simply goes down; lying up out in the grove
      // it freezes like anything else, and withdraws home if pressed
      if (K.atDen) { K.st = 'hide'; K.hideT = 0; K.hides++; } else { K.prev = 'rest'; K.st = 'freeze'; K.freezeT = 0; K.holdLift = K.liftK; }
    }
    // nightfall starts the clock on the first shift of the night
    if (night && !K.wasNight) K.restT = Math.min(K.restT, 25 + Math.random() * 70);
    K.wasNight = night;
    // the dawn rule: whatever it is doing out there, it is home before first
    // light (and by day it is never out at all)
    if (!K.atDen && !K.homing && (K.st === 'rest' || K.st === 'crawl' || K.st === 'inspect' || K.st === 'test')
      && (toDawn() < homeNeed() || !night)) {
      setOut(denSpot(), false);
    }

    let wantYaw = K.yaw, wantSpd = 0, amp = 0, waves = 1.3, lift = 0, tongueOK = true, tongueRate = 1;
    const restLift = (night ? 0.06 : 0.03) * size;
    // head up a little to look when someone is in the middle distance
    K.look += ((pd < 8 && pd > FREEZE ? 1 : 0) - K.look) * Math.min(h * 1.2, 1);
    K.bob += h;

    if (K.st === 'rest') {
      lift = restLift + 0.025 * size * K.look + Math.sin(K.bob * 0.25) * 0.002;
      K.restT -= h;
      if ((night || K.forceShift) && K.restT <= 0 && (K.forceShift || toDawn() > homeNeed() + 60)) {
        K.forceShift = false;
        const s = pickSpot();
        if (s) setOut(s, false);
        else K.restT = 30 + Math.random() * 30;
      }
    } else if (K.st === 'crawl' || K.st === 'withdraw') {
      const tgt = K.path[0];
      const td = Math.hypot(tgt.x - K.x, tgt.z - K.z);
      wantYaw = Math.atan2(-(tgt.z - K.z), tgt.x - K.x);
      wantSpd = CRAWL * (K.st === 'withdraw' ? 0.85 : 1);
      amp = 0.75; waves = 1.3;
      lift = 0.014 * size + 0.012 * K.look;
      tongueRate = 1.6;
      K.pathT -= h;
      K.pauseT -= h;
      if (K.pauseT <= 0 && K.st === 'crawl' && !K.homing && td > 1.5) {
        // stop and test the air, then carry on
        K.prev = 'crawl'; K.st = 'test'; K.holdT = 3 + Math.random() * 4; K.tests++;
        K.pauseT = 14 + Math.random() * 22;
      } else if (td < 0.12 || K.pathT <= 0) {
        K.path = null;
        if (K.spot.den || K.pathT <= 0) {
          // home (or lost its way): coil where it stands
          K.spiral = pythonCoil(K.x, K.z, K.yaw, size, (x, z) => groundAt(x, z, K.y), R, Math.random() < 0.5 ? 1 : -1);
          K.spiralI = 0;
          K.st = 'settle';
          K.atDen = !!K.spot.den && Math.hypot(K.x - den.x, K.z - den.z) < 0.6;
        } else if (K.spot.kind === 'nut') {
          K.prev = null; K.st = 'inspect'; K.holdT = 6 + Math.random() * 7; K.lastNut = K.spot.nut; K.nutsSeen++;
        } else {
          K.prev = null; K.st = 'test'; K.holdT = 3 + Math.random() * 4; K.tests++;
        }
      }
    } else if (K.st === 'inspect') {
      // over the nut: head low and nosing up and down, the tongue going
      lift = 0.010 * size + 0.02 * size * (0.5 + 0.5 * Math.sin(K.bob * 1.1));
      tongueRate = 3;
      K.holdT -= h;
      if (K.holdT <= 0) { K.st = 'test'; K.holdT = 3 + Math.random() * 3; K.tests++; K.prev = null; }
    } else if (K.st === 'test') {
      // the head raised and held dead still, a flick or two of the tongue
      lift = 0.10 * size + 0.01 * K.look;
      tongueRate = 0.8;
      K.holdT -= h;
      if (K.holdT <= 0) {
        if (K.prev === 'crawl' && K.path) K.st = 'crawl';
        else if (Math.random() < 0.3 && toDawn() > homeNeed() + 120) {
          // lie up out here a while before the next nut
          K.spiral = pythonCoil(K.x, K.z, K.yaw, size, (x, z) => groundAt(x, z, K.y), R, Math.random() < 0.5 ? 1 : -1);
          K.spiralI = 0;
          K.st = 'settle';
          K.atDen = false;
        } else {
          const s = pickSpot();
          if (s) setOut(s, false); else setOut(denSpot(), false);
        }
        K.prev = null;
      }
    } else if (K.st === 'settle') {
      // walk the spiral, laying the body down behind the head
      const pts = K.spiral.pts;
      const p = pts[Math.min(K.spiralI, pts.length - 1)];
      wantYaw = Math.atan2(-(p.z - K.z), p.x - K.x);
      wantSpd = CRAWL * 0.9;
      amp = 0.35 * (1 - K.spiralI / pts.length); waves = 1.5;
      lift = 0.006 + restLift * clamp(K.spiralI / pts.length - 0.65, 0, 0.35) * 2.8;
      if (Math.hypot(p.x - K.x, p.z - K.z) < 0.012) K.spiralI++;
      if (K.spiralI >= pts.length) {
        K.spiral = null;
        K.homing = false;
        if (K.hiding) { K.st = 'hide'; K.hideT = 0; } else {
          K.st = 'rest';
          K.restT = night ? (K.atDen ? 40 + Math.random() * 100 : 30 + Math.random() * 60) : 1e9;
        }
      }
    } else if (K.st === 'freeze') {
      // a stone: nothing moves, not even the tongue
      tongueOK = false;
      lift = K.holdLift;
      K.freezeT += h;
      if (pd > FREEZE + CALM) {
        K.st = K.prev;
        if (K.st === 'crawl' && !K.path) { K.st = 'test'; K.holdT = 2; }
      } else if (pd < PRESS || K.freezeT > PATIENCE) {
        K.hides++;
        K.hiding = true;
        if (K.prev === 'settle') K.st = 'settle';                // finish coiling, then go down
        else if (K.atDen) { K.st = 'hide'; K.hideT = 0; }
        else setOut(denSpot(), true);
      }
    } else if (K.st === 'hide') {
      // withdrawn into the husks: the coil stays, the head goes down last
      tongueOK = false;
      lift = 0;
      K.hideT += h;
      if (pd > FREEZE + CALM + 1 && K.hideT > 8) {
        K.st = 'rest'; K.hiding = false;
        K.restT = night ? 20 + Math.random() * 60 : 1e9;
      }
    }

    // ---- move the head ----
    const moving = K.st === 'crawl' || K.st === 'withdraw' || K.st === 'settle';
    if (moving) {
      if (K.st !== 'settle') wantYaw = steer(wantYaw);
      const turn = K.st === 'settle' ? 6 : 1.2;
      K.yaw += clamp(wrapAng(wantYaw - K.yaw), -turn * h, turn * h);
    }
    K.spd += (wantSpd - K.spd) * Math.min(h * 2.0, 1);
    if (!moving) K.spd = 0;
    const step = K.spd * h;
    if (step > 0) {
      K.x += Math.cos(K.yaw) * step;
      K.z += -Math.sin(K.yaw) * step;
      K.y = groundAt(K.x, K.z, K.y) + R;
      trail.push(K.x, K.y, K.z);
    }

    // ---- the wave, the neck, the tongue ----
    K.ampK += (amp - K.ampK) * Math.min(h * 1.5, 1);
    const liftRate = K.st === 'hide' ? 0.5 : K.st === 'test' ? 1.4 : 2.2;
    K.liftK += (lift - K.liftK) * Math.min(h * liftRate, 1);
    K.wave.phase += h * (Math.PI * 2 * waves * K.spd * 1.9 / rig.len);
    K.wave.amp = K.ampK;
    K.wave.waves += (waves - K.wave.waves) * Math.min(h * 1.5, 1);
    K.wave.lift = K.liftK;
    // tongue: flicks in twos and threes, oftener on the move and over a nut
    K.tongueT -= h;
    if (K.tongueT <= 0 && K.flicks <= 0 && tongueOK) {
      K.flicks = 1 + Math.floor(Math.random() * 3);
      K.flick = 0;
      K.tongueT = (K.st === 'rest' ? 6 : 2.2) / tongueRate + Math.random() * 6 / tongueRate;
    }
    if (!tongueOK) { K.flicks = 0; K.wave.tongue = 0; }
    else if (K.flicks > 0) {
      K.flick += h / 0.45;
      if (K.flick >= 1) { K.flick = 0; K.flicks--; }
      K.wave.tongue = K.flicks > 0 ? Math.sin(K.flick * Math.PI) : 0;
    } else K.wave.tongue = 0;
  }

  // Gated on the ground boa's pattern: asleep past 80 m banking up to 2 s,
  // quarter rate from 30 m out, full rate close in, the banked time handed
  // back in 50 ms steps. The update draws no seeded randoms, so a sleep only
  // ever moves the timing of a far-off shift.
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
    group, update, den, size, rig, trail,
    pos: () => ({
      x: K.x, y: K.y, z: K.z, state: K.st, atDen: K.atDen, homing: K.homing,
      lift: +K.liftK.toFixed(3), shifts: K.shifts, tests: K.tests, nuts: K.nutsSeen, hides: K.hides,
      toDawn: Math.round(toDawn()),
    }),
    state: () => K.st,
    // tooling: push it along without waiting for the night or walking up
    force(kind) {
      if (kind === 'shift') { K.forceShift = true; K.restT = 0; if (K.st === 'hide') K.st = 'rest'; }
      else if (kind === 'home') { if (!K.atDen || K.st !== 'rest') { K.hiding = false; setOut(denSpot(), false); } }
      else if (kind === 'freeze') { if (K.st === 'crawl' || K.st === 'inspect' || K.st === 'test' || K.st === 'settle') { K.prev = K.st; K.st = 'freeze'; K.freezeT = 0; K.holdLift = K.liftK; } }
      else if (kind === 'test') { if (K.st === 'rest' || K.st === 'crawl' || K.st === 'inspect') { K.prev = K.st === 'crawl' ? 'crawl' : null; K.st = 'test'; K.holdT = 6; K.tests++; } }
      else if (kind === 'hide') { if (K.atDen) { K.st = 'hide'; K.hideT = 0; } else { K.hiding = true; setOut(denSpot(), true); } }
      else if (kind === 'rest') { K.st = 'rest'; K.restT = 1e9; }
      return K.st;
    },
  };
}
