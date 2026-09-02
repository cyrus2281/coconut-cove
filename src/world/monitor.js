// The mangrove monitor: one big Varanus indicus per island, denned in a
// burrow where the strand forest meets a sandy shore. By day it works its
// stretch of coast the way the real animal does — a deliberate, swinging
// patrol along the drift line and the tree line, tongue out every second
// or two, long stands with the head up, and flat spells basking on the warm
// sand above the wrack. Come within nine metres and it stops dead, head
// raised; keep coming and it turns and strides for the undergrowth, into
// its burrow behind the shrubs, where it stays until you have gone. At night
// it is in the burrow whatever you do; monitors are creatures of the sun.
//
// Placement draws only from subSeed('monitor') at build; everything at
// runtime rolls Math.random(), so the update is gate-legal and can never
// disturb another system's seeded draws (the frogs' rule). It stands on
// standHeight, never islandHeight: over the cave there are two grounds.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';
import { uniforms } from '../core/env.js';
import {
  islandHeight, islandNormal, islandNormalInto, standHeight, terrainHeight, shoreRadius,
  isSandyShore, primaryGap, biomeAt, lagoonFreeboard, trailQuery,
} from './island.js';
import { ZONES, AMBIENT, angFall } from './swash.js';
import { wreckPos } from './scatter.js';
import { buildMonitor as buildMonitorMesh, monitorState, poseMonitor } from '../creatures/monitor.js';

const WALK = 0.36;   // m/s: the deliberate patrol
const RUN = 1.35;    // m/s: into the undergrowth
const SHY = 9;       // it freezes with you inside this
const BOLT = 5.5;    // and runs inside this (or when the freeze runs out)
const CALM = 15;     // out here it forgets you
const RANGE = 32;    // how far along the shore it works from the burrow
const FAR = 120;     // pose work stops past this; the brain never does
const TRUNK = 0.55;  // it walks round canopy trunks, through everything else

const _n = new THREE.Vector3();

// Where its feet go. standHeight is the ground the island's rules stand on
// (over the cave there are two, and this is the one that picks); but the
// terrain draws flat triangles between its samples and departs from the
// smooth field by up to ten centimetres inside a cell, which swallows a
// lizard nine centimetres thick lying flat (the hatchlings' problem). So
// wherever standHeight IS the smooth field, stand on the drawn triangles.
function footing(x, z, feetY) {
  const s = standHeight(x, z, feetY);
  return s === islandHeight(x, z) ? terrainHeight(x, z) : s;
}

// The spoil fan: a fan of rings over the ground, crest at the centre, ra
// along `dir` and rb across it, with world-xz uvs on the terrain's sand tile
// so the terrain material paints it as whatever ground it lies on.
const SAND_TILE = 5.2;
function spoilMound(cx, cz, dir, ra, rb, hMax) {
  const RINGS = 5, SEGS = 28;
  const n = 1 + RINGS * SEGS;
  const pos = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  const at = (i, u, th) => {
    const lx = Math.cos(th) * ra * u, lz = Math.sin(th) * rb * u;
    const x = cx + lx * dir.x - lz * dir.z, z = cz + lx * dir.z + lz * dir.x;
    // on the drawn triangles, or the rim floats or sinks where the mesh bows
    const y = terrainHeight(x, z) + hMax * Math.pow(1 - u, 1.6) - 0.02 * Math.max(0, (u - 0.7) / 0.3);
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    uv[i * 2] = x / SAND_TILE; uv[i * 2 + 1] = z / SAND_TILE;
  };
  at(0, 0, 0);
  for (let r = 1; r <= RINGS; r++) {
    for (let s = 0; s < SEGS; s++) at(1 + (r - 1) * SEGS + s, r / RINGS, (s / SEGS) * Math.PI * 2);
  }
  const idx = new Uint16Array((SEGS + (RINGS - 1) * SEGS * 2) * 3);
  let w = 0;
  const tri = (a, b, c) => { idx[w++] = a; idx[w++] = b; idx[w++] = c; };
  for (let s = 0; s < SEGS; s++) tri(0, 1 + ((s + 1) % SEGS), 1 + s);
  for (let r = 0; r < RINGS - 1; r++) {
    const a0 = 1 + r * SEGS, b0 = 1 + (r + 1) * SEGS;
    for (let s = 0; s < SEGS; s++) {
      const s1 = (s + 1) % SEGS;
      tri(a0 + s, b0 + s1, b0 + s);
      tri(a0 + s, a0 + s1, b0 + s1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  return geo;
}

// the highest the surge ever reaches on a bearing: the drift line sits just
// above it (the hermits' rule, kept here so the two never disagree)
function runupPeak(az) {
  let m = AMBIENT.height;
  for (const z of ZONES) m = Math.max(m, z.height * angFall(az, z.az, z.width));
  return m;
}

// `groundMat` is the terrain's own material, lent for the burrow's spoil fan.
export function buildMonitor(player, forest, fires = [], crabDen = null, groundMat = null) {
  const group = new THREE.Group();
  group.name = 'monitor';
  const rand = mulberry32(subSeed('monitor'));
  const tide = uniforms.uTide.value;
  const plants = forest ? forest.plants : [];
  const under = plants.filter((p) => p.species === 'fern' || p.species === 'shrub' || p.species === 'banana');
  const canopy = plants.filter((p) => p.species === 'kapok' || p.species === 'almond');
  const wreck = wreckPos();
  const camp = fires.find((f) => f.where === 'beach');

  // the plants on a 5 m grid, so "how many trees stand within 4.5 m of here"
  // is a nine-cell count and not a walk of the whole forest per sample
  const CELL = 5;
  const grid = new Map();
  for (const p of plants) {
    const k = `${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`;
    let cell = grid.get(k);
    if (!cell) grid.set(k, cell = []);
    cell.push(p);
  }
  const plantsNear = (x, z, r) => {
    let n = 0;
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const cell = grid.get(`${cx + i},${cz + j}`);
        if (cell) for (const p of cell) if (Math.hypot(p.x - x, p.z - z) < r) n++;
      }
    }
    return n;
  };

  // ---- the site. Walk every sandy bearing inland from the water: past the
  // drift line, on to where the trees actually stand (two plants inside
  // 4.5 m: the biome weight alone crosses its threshold metres before the
  // first trunk, and a burrow dug there sat out on open sand). The best
  // beach has its tree line about nine metres behind the wrack (room to
  // patrol, a short dash home), shrubs at the edge to vanish into, level
  // ground, and none of the island's other business — the path, the beach
  // camp, the wreck, the robber crab — on top of it.
  const N = 240;
  let best = null, bestScore = -Infinity;
  const stats = { sandy: 0, drift: 0, edge: 0, ranged: 0 }; // how the survey went (debug)
  for (let i = 0; i < N; i++) {
    const az = (i / N) * Math.PI * 2;
    const jitter = rand() * 0.5; // drawn every bearing, so the stream is fixed
    if (!isSandyShore(az)) continue;
    stats.sandy++;
    const ca = Math.cos(az), sa = Math.sin(az);
    const r0 = shoreRadius(az);
    const floor = runupPeak(az);
    let drift = null, edge = null;
    for (let r = r0 + 1; r > r0 - 80; r -= 0.5) {
      const x = ca * r, z = sa * r;
      const h = islandHeight(x, z);
      if (!drift) {
        // the first dry step above the run-up is the wrack line (a steep
        // beach can climb straight past the band in one step, so "above"
        // rather than "inside" it)
        if (h - tide - floor >= 0.15) drift = { x, z, r };
        continue;
      }
      if (plantsNear(x, z, 4.5) >= 2 && biomeAt(x, z).w.forest > 0.3) { edge = { x, z, r }; break; }
    }
    if (!drift) continue;
    stats.drift++;
    if (!edge) continue;
    stats.edge++;
    const dEdge = drift.r - edge.r; // metres of beach between wrack and trees
    if (dEdge < 3 || dEdge > 60) continue;
    stats.ranged++;
    // the beaches here run 25 to 50 m deep before the forest closes, so the
    // nearest trees win, with anything inside ten metres as good as it gets
    let score = 10 - Math.max(0, dEdge - 10) * 0.35 + jitter;
    let cover = 0;
    for (const p of under) if (Math.hypot(p.x - edge.x, p.z - edge.z) < 7 && ++cover >= 3) break;
    score += cover * 2.5;
    if (islandNormal(edge.x, edge.z).y < 0.85) score -= 15;
    if (lagoonFreeboard(edge.x, edge.z) < 1) score -= 30;
    const tq = trailQuery(edge.x, edge.z);
    if (tq && tq.d < 10) score -= 20;
    if (camp && Math.hypot(camp.pos.x - edge.x, camp.pos.z - edge.z) < 22) score -= 30;
    if (wreck && Math.hypot(wreck.x - edge.x, wreck.z - edge.z) < 12) score -= 10;
    if (crabDen && Math.hypot(crabDen.x - edge.x, crabDen.z - edge.z) < 25) score -= 10;
    // a shy animal is a find, not a doorstep: nudge it off the spawn beach
    if (player && Math.hypot(player.pos.x - edge.x, player.pos.z - edge.z) < 25) score -= 6;
    if (score > bestScore) { bestScore = score; best = { az, drift, edge, dEdge }; }
  }
  if (!best) {
    // no beach with a forest behind it: den in the primary gap, 30 m inland
    const az = primaryGap().center;
    const r0 = shoreRadius(az);
    best = {
      az,
      drift: { x: Math.cos(az) * (r0 - 3), z: Math.sin(az) * (r0 - 3), r: r0 - 3 },
      edge: { x: Math.cos(az) * (r0 - 30), z: Math.sin(az) * (r0 - 30), r: r0 - 30 },
      dEdge: 27,
    };
  }
  const homeAz = best.az;
  const inland = { x: -Math.cos(homeAz), z: -Math.sin(homeAz) };

  // ---- the burrow: a couple of metres inside the tree line, in a clear
  // patch between the trunks, behind the nearest shrub it can find. The
  // tree-line point itself is kept clear of trunks too: the animal stands
  // there, and a stand inside a trunk's radius was a stand it could never
  // step out of.
  const trunkClear = (x, z, r) => {
    for (const q of canopy) if (Math.hypot(q.x - x, q.z - z) < r) return false;
    return true;
  };
  let den = null;
  for (let i = 0; i < 12; i++) {
    const back = 2.2 + rand() * 1.6, side = (rand() - 0.5) * 3;
    const x = best.edge.x + inland.x * back - inland.z * side;
    const z = best.edge.z + inland.z * back + inland.x * side;
    den = { x, z };
    if (lagoonFreeboard(x, z) > 0.6 && islandNormal(x, z).y > 0.8 && trunkClear(x, z, 1.4)) break;
  }
  den.h = terrainHeight(den.x, den.z);
  for (let i = 0; i < 12 && !trunkClear(best.edge.x, best.edge.z, 1.0); i++) {
    const a = rand() * Math.PI * 2;
    best.edge = { ...best.edge, x: best.edge.x + Math.cos(a) * 1.2, z: best.edge.z + Math.sin(a) * 1.2 };
  }
  let cover = null, cd = 6;
  for (const p of under) {
    const d = Math.hypot(p.x - den.x, p.z - den.z);
    // between the burrow and the beach, or beside it: never behind it
    const seaward = (p.x - den.x) * -inland.x + (p.z - den.z) * -inland.z;
    if (d < cd && d > 0.8 && seaward > -0.5) { cd = d; cover = { x: p.x, z: p.z }; }
  }
  const edge = { x: best.edge.x, z: best.edge.z };
  const trunks = canopy.filter((p) => Math.hypot(p.x - den.x, p.z - den.z) < RANGE + 30);

  // the burrow itself: the spoil a digging lizard kicks out behind it, a low
  // fan on the beach side of the hole, drawn with the TERRAIN's own material
  // (world-xz uvs on its 5.2 m tile, the sculptures' trick) so it is forest
  // floor or sand in every respect but its shape; and the mouth, a dark
  // ellipse let into the fan's inland slope, tilted so it reads as a tunnel
  // going down into the bank
  const moundC = { x: den.x - inland.x * 0.25, z: den.z - inland.z * 0.25 };
  const moundH = (x, z) => {
    // the same profile spoilMound() draws, so the mouth can sit exactly on it
    const lx = (x - moundC.x) * -inland.x + (z - moundC.z) * -inland.z;
    const lz = (x - moundC.x) * -inland.z - (z - moundC.z) * -inland.x;
    const u = Math.min(1, Math.hypot(lx / 0.95, lz / 0.72));
    return 0.085 * Math.pow(1 - u, 1.6);
  };
  const mound = new THREE.Mesh(
    spoilMound(moundC.x, moundC.z, { x: -inland.x, z: -inland.z }, 0.95, 0.72, 0.085),
    groundMat || new THREE.MeshStandardMaterial({ color: 0x8a7d5e, roughness: 1 }),
  );
  mound.receiveShadow = true;
  group.add(mound);
  const hole = new THREE.Mesh(
    new THREE.CircleGeometry(0.16, 20),
    new THREE.MeshStandardMaterial({ color: 0x0b0906, roughness: 1 }),
  );
  hole.scale.set(1.3, 1, 1);
  // lie flat, then tip the far edge down into the bank, then face the beach
  hole.rotation.order = 'YXZ';
  hole.rotation.set(-Math.PI / 2 + 0.55, Math.atan2(-inland.x, -inland.z), 0);
  const holeH = den.h + moundH(den.x, den.z) + 0.006;
  hole.position.set(den.x, holeH, den.z);
  group.add(hole);
  den.mouthY = holeH;

  // ---- the animal
  const parts = buildMonitorMesh(rand());
  group.add(parts.group);
  const s = monitorState();

  const rnd = Math.random; // runtime only, from here on
  const c = {
    pos: new THREE.Vector2(edge.x, edge.z),
    h: footing(edge.x, edge.z, den.h),
    dir: new THREE.Vector2(-inland.x, -inland.z),
    yaw: Math.atan2(-inland.x, -inland.z),
    pitch: 0,
    state: 'stand',
    goal: 'patrol',
    route: [],
    target: null,
    speed: 0,
    timer: 1,
    headT: 0,
    frozen: 0,
    enterK: 0,
    alt: 0,     // alternates drift line / tree line patrols
    hidden: false,
  };

  // ---- runtime helpers ----
  const azSpan = RANGE / Math.max(shoreRadius(homeAz), 40);
  const nearAz = () => homeAz + (rnd() - 0.5) * 2 * azSpan;

  // a point down among the wrack, near home
  function driftPoint() {
    const tide = uniforms.uTide.value;
    for (let i = 0; i < 10; i++) {
      const az = nearAz();
      if (!isSandyShore(az)) continue;
      const floor = runupPeak(az), r0 = shoreRadius(az);
      for (let r = r0 + 1; r > r0 - 26; r -= 0.5) {
        const x = Math.cos(az) * r, z = Math.sin(az) * r;
        const rel = islandHeight(x, z) - tide - floor;
        if (rel >= 0.15 && rel <= 0.9) return { x, z };
      }
    }
    return null;
  }
  // a point along the tree line, near home
  function edgePoint() {
    for (let i = 0; i < 10; i++) {
      const az = nearAz();
      if (!isSandyShore(az)) continue;
      const r0 = shoreRadius(az);
      for (let r = r0 - 2; r > r0 - 44; r -= 0.6) {
        const x = Math.cos(az) * r, z = Math.sin(az) * r;
        if (plantsNear(x, z, 4.5) < 2) continue;
        if (biomeAt(x, z).w.forest > 0.75) break;
        if (lagoonFreeboard(x, z) < 0.5) break;
        const tq = trailQuery(x, z);
        if (tq && tq.d < 3) break;
        if (trunkAt(x, z, 1e6, 1e6)) continue;
        return { x, z };
      }
    }
    return null;
  }
  // open dry sand above the wrack, level, in the sun
  function baskSpot() {
    const tide = uniforms.uTide.value;
    for (let i = 0; i < 10; i++) {
      const az = nearAz();
      if (!isSandyShore(az)) continue;
      const floor = runupPeak(az), r0 = shoreRadius(az);
      for (let r = r0 - 1; r > r0 - 26; r -= 0.5) {
        const x = Math.cos(az) * r, z = Math.sin(az) * r;
        const rel = islandHeight(x, z) - tide - floor;
        if (rel < 0.8 || rel > 2.4) continue;
        if (biomeAt(x, z).w.sand < 0.6) continue;
        if (islandNormal(x, z).y < 0.9) continue;
        return { x, z };
      }
    }
    return null;
  }
  // a step is refused only if it goes INTO a trunk: closer than TRUNK and
  // closer than it already was, so a spot that is somehow inside the radius
  // can always be walked out of
  function trunkAt(x, z, ox, oz) {
    for (const q of trunks) {
      const d = Math.hypot(q.x - x, q.z - z);
      if (d < TRUNK && d < Math.hypot(q.x - ox, q.z - oz)) return true;
    }
    return false;
  }
  function go(target, speed, goal) {
    c.target = target;
    c.speed = speed;
    c.goal = goal;
    c.state = 'walk';
    c.timer = Math.hypot(target.x - c.pos.x, target.z - c.pos.y) / speed + 4;
  }
  function stand(t0 = 2, t1 = 6) {
    c.state = 'stand';
    c.speed = 0;
    c.target = null;
    c.timer = t0 + rnd() * (t1 - t0);
    s.wantLook = (rnd() - 0.5) * 1.2;
  }
  // the dash home: round the shrub first if there is one to go round, unless
  // you are standing in the way of it
  function flee() {
    c.state = 'flee';
    c.speed = RUN;
    let viaCover = !!cover;
    if (viaCover) {
      const ax = cover.x - c.pos.x, az = cover.z - c.pos.y;
      const bx = player.pos.x - c.pos.x, bz = player.pos.z - c.pos.y;
      const cosA = (ax * bx + az * bz) / (Math.hypot(ax, az) * Math.hypot(bx, bz) || 1);
      if (cosA > 0.75) viaCover = false;
    }
    c.route = viaCover ? [cover, den] : [den];
    c.target = c.route.shift();
    c.timer = 14;
  }
  // into the burrow: nose first, heading inland, the pose sinks it
  function enter(speed) {
    c.state = 'enter';
    c.speed = speed;
    c.enterK = 0;
    c.dir.set(inland.x, inland.z);
  }
  function plan(night) {
    if (night) {
      const p = cover || den;
      go(p, WALK, 'den');
      return;
    }
    const roll = rnd();
    if (roll < 0.55) {
      c.alt ^= 1;
      const p = (c.alt ? driftPoint() : edgePoint()) || edgePoint() || driftPoint();
      if (p) { go(p, WALK, 'patrol'); return; }
    } else if (roll < 0.75 && uniforms.uSunDir.value.y > 0.15) {
      const p = baskSpot();
      if (p) { go(p, WALK, 'bask'); return; }
    }
    stand();
  }
  function hide() {
    c.state = 'hide';
    c.hidden = true;
    c.speed = 0;
    c.target = null;
    c.timer = 25 + rnd() * 35;
    parts.group.visible = false;
  }
  function peek() {
    c.state = 'peek';
    c.hidden = false;
    c.speed = 0;
    c.timer = 3 + rnd() * 5;
    // head out of the hole, body still down the burrow
    c.pos.set(den.x + inland.x * 0.45, den.z + inland.z * 0.45);
    c.h = den.h;
    c.dir.set(-inland.x, -inland.z);
    c.yaw = Math.atan2(c.dir.x, c.dir.y);
    c.enterK = 0.55;
    parts.group.visible = true;
  }

  function update(t, dt) {
    const px = player.pos.x, pz = player.pos.z;
    const pd = Math.hypot(px - c.pos.x, pz - c.pos.y);
    const pdDen = Math.hypot(px - den.x, pz - den.z);
    const night = uniforms.uSunDir.value.y < -0.02;
    c.timer -= dt;

    // ---- the fright, with hysteresis so it never flickers on the line
    const out = c.state === 'stand' || c.state === 'walk' || c.state === 'bask';
    if (c.tame) {
      // debug: a monitor that has never learned to fear you
    } else if (out && pd < SHY) {
      c.state = 'freeze';
      c.speed = 0;
      c.timer = 1.2 + rnd() * 1.4;
      s.wantLook = 0;
    } else if (c.state === 'freeze') {
      if (pd < BOLT || (c.timer <= 0 && pd < SHY)) flee();
      else if (pd > CALM) stand(1, 3);
    } else if (c.state === 'peek' && pd < BOLT + 1) {
      hide();
    } else if (c.state === 'emerge' && pd < SHY) {
      enter(RUN * 0.6);
    }
    c.frozen += ((c.state === 'freeze' ? 1 : 0) - c.frozen) * Math.min(dt * 5, 1);
    s.live = 1 - c.frozen;

    // ---- the plan
    switch (c.state) {
      case 'stand':
        if (c.timer <= 0) plan(night);
        break;
      case 'walk':
        if (c.timer <= 0) stand(1, 3); // never got there: think again
        break;
      case 'bask':
        // a basking monitor lifts its head now and then to look about
        c.headT -= dt;
        if (c.headT <= 0) {
          s.wantAlert = s.wantAlert > 0.3 ? 0.1 : 0.7;
          c.headT = s.wantAlert > 0.3 ? 2 + rnd() * 3 : 6 + rnd() * 10;
          if (s.wantAlert > 0.3) s.wantLook = (rnd() - 0.5) * 1.4;
        }
        if (c.timer <= 0 || night) stand(2, 4);
        break;
      case 'hide':
        if (c.timer <= 0) {
          if (night || pdDen < 7) c.timer = 4 + rnd() * 4;
          else peek();
        }
        break;
      case 'peek':
        if (c.timer <= 0) {
          if (pd > CALM && !night) { c.state = 'emerge'; c.timer = 1.4; c.enterK = 0.55; }
          else { hide(); c.timer = 10 + rnd() * 15; }
        }
        break;
      case 'emerge':
        // climbs out of the hole onto the mound over the timer, then walks
        c.enterK = Math.max(0, c.enterK - dt / 1.4 * 0.55);
        c.pos.set(den.x + inland.x * 0.45 * (c.enterK / 0.55), den.z + inland.z * 0.45 * (c.enterK / 0.55));
        if (c.timer <= 0) { c.enterK = 0; c.pos.set(den.x, den.z); stand(1.5, 4); }
        break;
      case 'enter':
        // in it goes, sliding down out of sight, tail last
        c.enterK = Math.min(1, c.enterK + dt / 0.9);
        if (c.enterK >= 1) hide();
        break;
      default:
        break;
    }

    // ---- walking, refusing anything wet, steep or a trunk
    if (c.speed > 0 && (c.state === 'enter' || (c.target && (c.state === 'walk' || c.state === 'flee')))) {
      const dx = c.target ? c.target.x - c.pos.x : 0, dz = c.target ? c.target.z - c.pos.y : 0;
      const d = Math.hypot(dx, dz);
      if (c.state !== 'enter' && d < 0.3) {
        if (c.state === 'flee') {
          if (c.route.length) c.target = c.route.shift();
          else enter(RUN * 0.6);
        } else if (c.goal === 'bask') {
          c.state = 'bask';
          c.speed = 0;
          c.timer = 25 + rnd() * 45;
          c.headT = 3 + rnd() * 4;
          s.wantFlat = 1;
          s.wantAlert = 0.1;
        } else if (c.goal === 'den') {
          if (c.target === cover) go(den, WALK, 'den');
          else enter(WALK);
        } else stand(1.5, 5);
      } else {
        const turn = Math.min(dt * (c.state === 'flee' ? 7 : 4), 1);
        if (c.state !== 'enter' && d > 1e-4) {
          c.dir.x += (dx / d - c.dir.x) * turn;
          c.dir.y += (dz / d - c.dir.y) * turn;
          if (c.dir.lengthSq() < 1e-8) c.dir.set(dx / d, dz / d);
          c.dir.normalize();
        }
        const step = c.speed * dt;
        const nx = c.pos.x + c.dir.x * step, nz = c.pos.y + c.dir.y * step;
        const nh = footing(nx, nz, c.h);
        const ok = c.state === 'enter' || (nh > uniforms.uTide.value + 0.2
          && islandNormalInto(nx, nz, _n).y > 0.62
          && lagoonFreeboard(nx, nz) > 0.3
          && !trunkAt(nx, nz, c.pos.x, c.pos.y));
        if (ok) {
          c.pos.set(nx, nz);
          c.h = nh;
        } else if (c.state === 'flee') {
          // shoulder round it: swing the heading and keep going
          const a = Math.atan2(c.dir.y, c.dir.x) + (rnd() < 0.5 ? 1 : -1) * 1.1;
          c.dir.set(Math.cos(a), Math.sin(a));
        } else {
          c.timer = 0; // water, a wall or a tree: pick a new plan
          c.speed = 0;
        }
      }
    }

    // ---- what the pose is asked for
    if (c.state === 'walk' || c.state === 'flee' || c.state === 'enter' || c.state === 'emerge') {
      s.wantFlat = 0;
      s.wantAlert = c.state === 'flee' ? 0 : c.state === 'emerge' ? 0.8 : 0.1;
      s.flickRate = c.state === 'flee' ? 0.25 : 0.9;
      s.wantLook = 0;
      s.wantPitch = c.state === 'emerge' ? -0.2 : 0;
    } else if (c.state === 'stand') {
      s.wantFlat = 0;
      s.wantAlert = 0.75;
      s.flickRate = 0.55;
      s.wantPitch = 0;
    } else if (c.state === 'freeze') {
      s.wantFlat = 0;
      s.wantAlert = 1;
      s.wantPitch = 0.05;
    } else if (c.state === 'peek') {
      s.wantFlat = 0;
      s.wantAlert = 1;
      s.flickRate = 0.6;
      s.wantPitch = -0.15;
      s.wantLook = Math.sin(t * 0.8) * 0.5;
    } else if (c.state === 'bask') {
      s.flickRate = 0.12;
    }
    s.speed = c.state === 'walk' || c.state === 'flee' || c.state === 'enter' ? c.speed : 0;

    // ---- pose work only where it can be seen
    if (c.hidden) return;
    const vis = pd < FAR;
    if (parts.group.visible !== vis) parts.group.visible = vis;
    if (!vis) return;

    // heading, and the body laid along the ground's slope
    const targetYaw = Math.atan2(c.dir.x, c.dir.y);
    const dYaw = Math.atan2(Math.sin(targetYaw - c.yaw), Math.cos(targetYaw - c.yaw));
    c.yaw += dYaw * Math.min(dt * (c.state === 'flee' ? 6 : 3.2) * s.live, 1);
    const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
    const hN = footing(c.pos.x + fx * 0.3, c.pos.y + fz * 0.3, c.h);
    const hT = footing(c.pos.x - fx * 0.3, c.pos.y - fz * 0.3, c.h);
    const pitch = Math.atan2(hN - hT, 0.6);
    c.pitch += (pitch - c.pitch) * Math.min(dt * 4, 1);

    poseMonitor(parts, s, t, dt);

    // down the burrow: the body sinks as it goes in and rises as it comes out
    const k = c.enterK > 0 ? c.enterK : 0;
    const sink = k * k * (3 - 2 * k) * 0.34;
    const g = parts.group;
    const inHole = c.state === 'peek' || c.state === 'emerge' || c.state === 'enter';
    g.position.set(c.pos.x, c.h - sink + (inHole ? 0.06 * Math.min(1, k / 0.3) : 0), c.pos.y);
    // nose up climbing out, nose down going in
    const tilt = c.state === 'peek' || c.state === 'emerge' ? 0.55 * Math.min(1, k / 0.55)
      : c.state === 'enter' ? -0.3 * k : 0;
    g.rotation.set(-c.pitch - tilt, c.yaw, 0);
  }

  return {
    group, update, monitor: c, anim: s, den, cover, edge, homeAz,
    edgeToShore: best.dEdge, stats, sited: bestScore > -Infinity,
    pos: () => ({ x: c.pos.x, z: c.pos.y, h: c.h, state: c.state, hidden: c.hidden }),
    // send it running for the burrow right now (debug)
    spook() { if (!c.hidden) flee(); return c.state; },
    // switch the fright off, so you can walk up and look at it (debug)
    tame(on = true) { c.tame = !!on; return c.tame; },
    // lay it down to bask where it stands (debug)
    bask() {
      if (c.hidden) this.summon();
      c.state = 'bask';
      c.speed = 0;
      c.target = null;
      c.timer = 40;
      c.headT = 3;
      s.wantFlat = 1;
      s.wantAlert = 0.1;
      return c.state;
    },
    // bring it out of the burrow onto the beach right now (debug)
    summon() {
      c.hidden = false;
      c.enterK = 0;
      parts.group.visible = true;
      c.pos.set(edge.x, edge.z);
      c.h = footing(edge.x, edge.z, den.h);
      c.dir.set(-inland.x, -inland.z);
      c.yaw = Math.atan2(c.dir.x, c.dir.y);
      stand(2, 4);
      return c.state;
    },
  };
}
