// The banded sea kraits' brains. One or two Laticauda colubrina per island,
// each with a home crevice among the boulders of a coral garden (sited off the
// reef's already-drawn cluster data, paid for from a fresh subSeed('kraits')
// stream so nothing the reef drew ever moves). In the water a krait hunts the
// way the real one does: threading slowly along the garden low over the sand,
// pushing its head into the crevices under boulders and coral bases (the
// moray's rock included), rising to the surface every so often to hang there
// and breathe, then sliding down again. And it comes ASHORE, especially toward
// evening and after dark: it swims to a shore boulder, the cay or a beach,
// hauls out, crawls up, winds itself into a flat coil and lies there a good
// long while digesting, then slips back into the sea and swims home.
//
// The character is placidity. A krait does not flee a diver and it does not
// threaten one; it carries on, at most bending its course a little to keep a
// couple of metres of water between you. Ashore it lifts its head to look.
//
// Placement draws only from the seeded stream at build. Everything at runtime
// (which crevice next, when to breathe, where to haul out, how long to rest)
// rolls Math.random(), so the update is gate-legal and can never disturb
// another system's seeded draws. On land it stands on standHeight, never
// islandHeight (the cave's two grounds), and on a boulder it stands on the
// boulder's own triangles by raycast, the gecko's trick. Body is
// src/creatures/krait.js; this file only decides.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';
import { uniforms } from '../core/env.js';
import {
  islandHeight, standHeight, terrainHeight, shoreRadius, isSandyShore, cayCenter,
} from './island.js';
import { holdUnder, swimBody, swimBed } from './swim.js';
import { seaSurfaceY } from './water.js';
import { TIDE } from './swash.js';
import { rocks } from './scatter.js';
import { reefGeometry, reefMaterial } from './reef.js';
import { SUNSET_TOD, SUNRISE_TOD } from './sky.js';
import { buildKrait, Trail } from '../creatures/krait.js';

const SWIM = 0.36;      // m/s: threading the garden
const CRUISE = 0.7;     // m/s: the swim to shore and home again
const REACH = 220;      // the longest swim it will make for a haul-out, metres
const CRAWL = 0.13;     // m/s: out of its element
const ROOM = 2.3;       // the water it likes to keep between itself and a diver
const FAR = 150, NEAR = 40; // the gate: asleep past FAR, quarter rate past NEAR (it roams further than the schools)
const POSE_FAR = 60;    // past this the mesh is not rewritten: 4 cm of snake in the haze
const SUB = 0.05;       // banked time is handed back in steps this size

const wrapAng = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

// Where its belly goes on land. standHeight is the ground the island's rules
// stand on (over the cave there are two); but the terrain draws flat triangles
// between its samples and departs from the smooth field by centimetres inside
// a cell, which swallows an animal four centimetres thick. So wherever
// standHeight IS the smooth field, lie on the drawn triangles (the monitor's
// footing).
function footing(x, z, feetY) {
  const s = standHeight(x, z, feetY);
  return s === islandHeight(x, z) ? terrainHeight(x, z) : s;
}

// evening and night are haul-out hours; the middle of the day is for hunting
function hauloutAppetite(tod) {
  const dusk = SUNSET_TOD - 0.06;
  if (tod > dusk || tod < SUNRISE_TOD + 0.02) return 1;
  if (tod > dusk - 0.08) return 0.6;
  return 0.22;
}

export function buildKraits(player, reef, footprints, sky, avoid = []) {
  const group = new THREE.Group();
  group.name = 'kraits';
  const rand = mulberry32(subSeed('kraits'));

  const clusters = reef.clusters.length
    ? reef.clusters
    : [{ x: shoreRadius(0) + 20, z: 0, r: 4, h: -3 }];
  const props = reef.props || [];
  const eelDens = reef.eelDens || (reef.eelDen ? [reef.eelDen] : []);
  const n = 1 + (rand() < 0.45 ? 1 : 0);

  // the crevice stones: the reef's own boulder, two per krait, a slot between
  const rockG = reefGeometry('rock');
  const rockMat = reefMaterial('rock');
  rockG.computeBoundingBox();
  const bb = rockG.boundingBox;
  const rockRadL = Math.max(bb.max.x, -bb.min.x, bb.max.z, -bb.min.z);

  // metres of open sand around (x, z) beyond the nearest piece of furniture
  const clearOf = (x, z) => {
    let worst = Infinity;
    for (const o of props) worst = Math.min(worst, Math.hypot(x - o.x, z - o.z) - o.r);
    for (const o of avoid) worst = Math.min(worst, Math.hypot(x - o.x, z - o.z) - (o.r || 2));
    return worst;
  };

  // ---- the haul-out sites the island offers (data only, no draws) ----
  // Shore boulders whose crowns stay dry at any tide (the outcrop under the
  // sea cliff, the half-buried loner, the inland pair if they are near the
  // water) are read off scatter's rock records, crown height by raycast. The
  // cay and the beaches are chosen at haul-out time against the live tide.
  const _ray = new THREE.Raycaster(), _org = new THREE.Vector3(), _down = new THREE.Vector3(0, -1, 0);
  const rockTop = (meshes, x, z) => {
    _org.set(x, 12, z);
    _ray.set(_org, _down);
    const hits = _ray.intersectObjects(meshes, false);
    return hits.length ? hits[0].point.y : null;
  };
  const allRocks = rocks();
  for (const r of allRocks) r.mesh.updateWorldMatrix(true, false);
  const rockSites = [];
  for (const r of allRocks) {
    if (r.size < 0.6 || r.ground > 1.6) continue;
    const kin = allRocks.filter((o) => Math.hypot(o.x - r.x, o.z - r.z) < 7).map((o) => o.mesh);
    const crown = rockTop(kin, r.x, r.z);
    if (crown === null || crown < TIDE.spring * 0.7) continue;
    rockSites.push({ kind: 'rock', x: r.x, z: r.z, crown, size: r.size, meshes: kin });
  }

  const list = [];
  const dens = [];

  for (let k = 0; k < n; k++) {
    // a garden of its own (the second at least a long swim from the first),
    // and by preference one with somewhere to haul out within reach: a sandy
    // shore on its bearing or a shore boulder a swim away. A krait under a
    // sheer sea cliff with no islet in reach would never leave the water.
    let cl = null, fallback = null;
    for (let i = 0; i < 12 && !cl; i++) {
      const cand = clusters[Math.floor(rand() * clusters.length)];
      if (dens.length && Math.hypot(cand.x - dens[0].x, cand.z - dens[0].z) <= 35) continue;
      fallback = fallback || cand;
      const sandy = isSandyShore(Math.atan2(cand.z, cand.x));
      const rocky = rockSites.some((r) => Math.hypot(r.x - cand.x, r.z - cand.z) < REACH * 0.6);
      if (sandy || rocky) cl = cand;
    }
    cl = cl || fallback;
    if (!cl) break;
    // the crevice: on the garden's skirt, scored by clearance from the coral
    // furniture and every den dug before it
    let dx = cl.x + cl.r * 0.7, dz = cl.z, dh = islandHeight(dx, dz), dAz = 0, bestC = -Infinity;
    for (let i = 0; i < 40; i++) {
      const az = rand() * Math.PI * 2;
      const rr = cl.r * (0.5 + rand() * 0.4);
      const x = cl.x + Math.cos(az) * rr, z = cl.z + Math.sin(az) * rr;
      const h = islandHeight(x, z);
      if (h > -1.3 || h < -6.2) continue;
      const c = clearOf(x, z);
      if (c > bestC) { bestC = c; dx = x; dz = z; dh = h; dAz = az; }
      if (c > 2.0) break;
    }
    // the slot opens outward, onto the open sand
    const heading = dAz + (rand() - 0.5) * 1.2;
    const perp = heading + Math.PI / 2;
    const HALF_SLOT = 0.2;
    for (const sd of [1, -1]) {
      const s = 0.5 + rand() * 0.14, ys = 0.5 + rand() * 0.14;
      const ox = dx + sd * Math.cos(perp) * (rockRadL * s + HALF_SLOT) - Math.cos(heading) * 0.15;
      const oz = dz + sd * Math.sin(perp) * (rockRadL * s + HALF_SLOT) - Math.sin(heading) * 0.15;
      const m = new THREE.Mesh(rockG, rockMat);
      m.position.set(ox, islandHeight(ox, oz) - 0.16, oz);
      m.scale.set(s, ys, s);
      m.rotation.y = rand() * Math.PI * 2;
      m.updateMatrix();
      m.matrixAutoUpdate = false;
      m.name = 'kraitStone';
      group.add(m);
    }
    const den = { x: dx, z: dz, y: dh, heading, garden: clusters.indexOf(cl), cluster: cl };
    dens.push(den);
    const size = 0.85 + rand() * 0.3;      // 1.1 to 1.5 m of snake
    const mood = rand();                   // how keen it is on dry land
    list.push(makeKrait(den, size, mood, k));
  }

  // -------------------------------------------------------------- one animal
  function makeKrait(den, size, mood, index) {
    const rig = buildKrait(size);
    rig.body.castShadow = true; // it lies on sunlit rock and sand
    group.add(rig.group);
    const trail = new Trail(320);
    const R = rig.extent.halfW;              // half the trunk's width
    const body = swimBody(rig.extent.up, rig.extent.down, 0.12, 0.02);
    const cl = den.cluster;

    // its own poke targets: the boulders and coral bases of its garden, and
    // the moray's rock if that is within a reasonable swim
    const cracks = props.filter((o) => o.r >= 0.45
      && Math.hypot(o.x - cl.x, o.z - cl.z) < cl.r + 2.5);
    for (const d of eelDens) {
      if (Math.hypot(d.x - cl.x, d.z - cl.z) > cl.r + 45) continue;
      // the den record is the eel's mouth; its rock stands 0.9 m behind it
      cracks.push({
        x: d.x - Math.cos(d.heading) * 0.9, z: d.z - Math.sin(d.heading) * 0.9,
        r: rockRadL * 1.3 + 0.05, heading: d.heading, eel: true,
      });
    }
    // and what a swimming head steers round: everything chunky nearby
    const furniture = [...props, ...avoid.map((o) => ({ x: o.x, z: o.z, r: o.r || 1.5 }))];

    // ---- the mind ----
    const K = {
      st: 'hunt',
      x: den.x + Math.cos(den.heading) * 0.35, y: 0, z: den.z + Math.sin(den.heading) * 0.35,
      yaw: -den.heading, spd: 0, land: 0,
      target: null, after: 'hunt',
      hold: 0, breathIn: 40 + Math.random() * 60, hauloutIn: 90 + Math.random() * 150,
      site: null, spiral: null, spiralI: 0, coilC: null,
      wave: { amp: 1, waves: 1.1, phase: Math.random() * 6, lift: 0, tongue: 0 },
      ampK: 1, liftK: 0, tongueT: 3 + Math.random() * 5, flick: 0, flicks: 0,
      trailAcc: 0, side: 0, look: 0, stamps: 0, strand: 0, pending: null,
      navT: 0, coasting: false,
    };
    K.y = islandHeight(K.x, K.z) + R + 0.01;
    trail.reset(K.x, K.y, K.z, Math.cos(K.yaw), 0, -Math.sin(K.yaw), rig.len);
    K.target = huntTarget();

    const surfaceOf = (x, z) => seaSurfaceY(x, z, islandHeight(x, z));
    // the ground under a belly: the site's boulders by raycast, else the sand
    const groundAt = (x, z, feetY) => {
      const s = K.site;
      if (s && s.kind === 'rock' && Math.hypot(x - s.x, z - s.z) < s.size * 2.2) {
        const y = rockTop(s.meshes, x, z);
        if (y !== null) return Math.max(y, footing(x, z, feetY));
      }
      return footing(x, z, feetY);
    };

    function huntTarget() {
      if (cracks.length && Math.random() < 0.38) {
        const c = cracks[Math.floor(Math.random() * cracks.length)];
        // the crevice at the foot of the boulder, approached from where it is;
        // the moray's own mouth is left to the moray: its rock's far side
        let ax = K.x - c.x, az = K.z - c.z;
        if (c.eel) { ax = -Math.cos(c.heading || 0); az = -Math.sin(c.heading || 0); }
        const d = Math.hypot(ax, az) || 1;
        const x = c.x + (ax / d) * c.r * 0.92, z = c.z + (az / d) * c.r * 0.92;
        return { x, z, y: islandHeight(x, z) + R + 0.01, poke: c };
      }
      for (let i = 0; i < 8; i++) {
        const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * cl.r * 1.05;
        const x = cl.x + Math.cos(a) * rr, z = cl.z + Math.sin(a) * rr;
        const g = islandHeight(x, z);
        if (g > -1.0) continue;
        return { x, z, y: g + 0.08 + Math.random() * 0.45, poke: null };
      }
      return { x: cl.x, z: cl.z, y: cl.h + 0.3, poke: null };
    }

    // ---- haul-out sites, judged against the live tide ----
    // the water's edge along a ray from (x, z) outward: where 35 cm of water
    // stands right now, so the crawl starts where the swimming has to stop
    const entryFor = (x, z, tide) => {
      const az = Math.atan2(z, x);
      for (let d = 0.5; d < 70; d += 0.75) {
        const ex = x + Math.cos(az) * d, ez = z + Math.sin(az) * d;
        if (islandHeight(ex, ez) < tide - 0.3) return { x: ex, z: ez };
      }
      return null;
    };
    // does the swim there keep to the sea? Shallows are fine (it wriggles
    // through centimetres of water), dry land across the line is not, except
    // for the last stretch up whatever it is hauling out onto
    const swimClear = (tx, tz, tide) => {
      const d = Math.hypot(tx - K.x, tz - K.z);
      const steps = Math.ceil(d / 3);
      for (let i = 1; i < steps; i++) {
        const u = i / steps;
        if (d * (1 - u) < 10) break;
        if (islandHeight(K.x + (tx - K.x) * u, K.z + (tz - K.z) * u) > tide + 0.05) return false;
      }
      return true;
    };
    // the nearest sandy bearing to a spot, scanning out from its own
    const sandyAzNear = (az0) => {
      for (const off of [0, 0.12, -0.12, 0.25, -0.25, 0.4, -0.4, 0.6, -0.6, 0.85, -0.85, 1.15, -1.15, 1.5, -1.5]) {
        if (isSandyShore(az0 + off)) return az0 + off;
      }
      return null;
    };
    function pickSite() {
      const tide = uniforms.uTide.value;
      const cands = [];
      for (const s of rockSites) {
        const e = entryFor(s.x, s.z, tide);
        if (!e) continue;
        const d = Math.hypot(s.x - K.x, s.z - K.z);
        if (d > REACH || !swimClear(e.x, e.z, tide)) continue;
        const rest = { x: s.x + (Math.random() - 0.5) * s.size * 0.3, z: s.z + (Math.random() - 0.5) * s.size * 0.3 };
        cands.push({ ...s, entry: e, rest, w: 3 / (1 + d / 60) });
      }
      {
        const c = cayCenter();
        const a = Math.random() * Math.PI * 2, rr = Math.random() * 2.5;
        const rest = { x: c.x + Math.cos(a) * rr, z: c.z + Math.sin(a) * rr };
        if (islandHeight(rest.x, rest.z) > tide + 0.12) {
          // the cay's edge is wherever the water is 35 cm deep on the way home
          const ang = Math.atan2(den.z - c.z, den.x - c.x);
          let e = null;
          for (let d = 2; d < 30 && !e; d += 0.75) {
            const ex = c.x + Math.cos(ang) * d, ez = c.z + Math.sin(ang) * d;
            if (islandHeight(ex, ez) < tide - 0.35) e = { x: ex, z: ez };
          }
          const d = Math.hypot(rest.x - K.x, rest.z - K.z);
          if (e && d < REACH && swimClear(e.x, e.z, tide)) cands.push({ kind: 'cay', entry: e, rest, w: 1.4 / (1 + d / 60) });
        }
      }
      {
        // the nearest sandy beach to home (a garden under a cliff coast looks
        // sideways along the shore for one), a little way along it at random
        const az0 = sandyAzNear(Math.atan2(den.z, den.x));
        const az = az0 === null ? null : az0 + (Math.random() - 0.5) * 0.12;
        // up the beach to where the sand stands well clear of the wet line
        let rest = null;
        if (az !== null && isSandyShore(az)) {
          for (let r = shoreRadius(az) + 10; r > shoreRadius(az) - 30; r -= 0.5) {
            const x = Math.cos(az) * r, z = Math.sin(az) * r;
            if (islandHeight(x, z) > tide + 0.75) { rest = { x, z }; break; }
          }
        }
        if (rest) {
          const e = entryFor(rest.x, rest.z, tide);
          const d = Math.hypot(rest.x - K.x, rest.z - K.z);
          if (e && d < REACH && swimClear(e.x, e.z, tide)) cands.push({ kind: 'beach', entry: e, rest, w: 1.2 / (1 + d / 60) });
        }
      }
      if (!cands.length) return null;
      let sum = 0;
      for (const c of cands) sum += c.w;
      let pick = Math.random() * sum;
      for (const c of cands) { pick -= c.w; if (pick <= 0) return c; }
      return cands[cands.length - 1];
    }

    // the coil: a flat spiral from where the head arrives, tangent to its
    // heading, tightening by a body's width a turn, laid on the ground
    function makeSpiral() {
      const s = Math.random() < 0.5 ? 1 : -1;
      const R0 = 0.17 * size, RMIN = 0.055 * size, k = (0.05 * size) / (Math.PI * 2);
      const dirX = Math.cos(K.yaw), dirZ = -Math.sin(K.yaw);
      // perpendicular toward the coil's centre, so the head enters on a tangent
      const px = -dirZ * s, pz = dirX * s;
      const cx = K.x + px * R0, cz = K.z + pz * R0;
      const th0 = Math.atan2(K.z - cz, K.x - cx);
      let th = th0, r = R0;
      const pts = [];
      for (let guard = 0; r > RMIN && guard < 4000; guard++) {
        th += (0.01 / r) * s;                 // a centimetre of path at a time
        r = R0 - k * Math.abs(th - th0);      // a body's width tighter per turn
        const x = cx + Math.cos(th) * r, z = cz + Math.sin(th) * r;
        pts.push({ x, z, y: groundAt(x, z, K.y) + R });
      }
      K.coilC = { x: cx, z: cz, r: R0 };
      return pts;
    }

    // how the head's yaw is bent by what is ahead: a diver's bubble, and the
    // coral furniture it would otherwise thread straight through
    function steer(wantYaw, h) {
      if (K.land > 0.5) return wantYaw;
      const pdx = K.x - player.pos.x, pdz = K.z - player.pos.z, pdy = K.y - player.pos.y;
      const pd = Math.sqrt(pdx * pdx + pdz * pdz + pdy * pdy);
      if (pd < ROOM && pd > 1e-3) {
        const away = Math.atan2(-pdz, pdx);
        const d = wrapAng(away - wantYaw);
        wantYaw += clamp(d, -0.8, 0.8) * (1 - pd / ROOM);
      }
      const ax = K.x + Math.cos(K.yaw) * 0.7, az = K.z - Math.sin(K.yaw) * 0.7;
      const skip = K.target && K.target.poke;
      for (const o of furniture) {
        if (skip && o === skip) continue;
        const dx = ax - o.x, dz = az - o.z;
        const d = Math.hypot(dx, dz);
        const keep = o.r + 0.18;
        if (d < keep && d > 1e-3) {
          // which side of the heading is the obstacle on? bend the other way
          const cross = Math.cos(K.yaw) * (-dz) - (-Math.sin(K.yaw)) * (-dx);
          wantYaw += (cross > 0 ? -1 : 1) * 1.6 * (1 - d / keep) * h * 8;
        }
      }
      return wantYaw;
    }

    const goHunt = () => { K.st = 'hunt'; K.target = huntTarget(); };

    // ------------------------------------------------------------ one tick
    function tick(h, tod) {
      const tide = uniforms.uTide.value;
      const g = islandHeight(K.x, K.z);
      const surf = surfaceOf(K.x, K.z);
      K.breathIn -= h;
      K.hauloutIn -= h * (0.6 + 1.4 * hauloutAppetite(tod)) * (0.7 + 0.6 * mood);

      // ---- what it wants ----
      let wantYaw = K.yaw, wantSpd = 0, wantY = null, ceiling = true, amp = 1, waves = 1.1, lift = 0;
      const tgt = K.target;
      const td = tgt ? Math.hypot(tgt.x - K.x, tgt.z - K.z) : 0;
      if (tgt) wantYaw = Math.atan2(-(tgt.z - K.z), tgt.x - K.x);

      if (K.st === 'hunt') {
        wantSpd = SWIM * (tgt.poke && td < 0.6 ? 0.45 : 1);
        wantY = tgt.y;
        if (td < (tgt.poke ? 0.10 : 0.35)) {
          if (tgt.poke) { K.st = 'poke'; K.hold = 3 + Math.random() * 5; } else K.target = huntTarget();
        }
        if (K.breathIn <= 0 && K.land < 0.3) { K.st = 'surface'; K.after = 'hunt'; }
        else if (K.hauloutIn <= 0 && K.y < surf - 0.4) {
          const site = pickSite();
          if (site) { K.site = site; K.st = 'toShore'; K.target = { x: site.entry.x, z: site.entry.z, y: null }; }
          else K.hauloutIn = 60 + Math.random() * 60;
        }
      } else if (K.st === 'poke') {
        // nose in the crack: the head noses about, the body ripples slowly
        wantSpd = 0.02;
        wantY = tgt.y - 0.01 + Math.sin(K.wave.phase * 0.7) * 0.012;
        wantYaw = K.yaw + Math.sin(K.wave.phase * 0.5) * 0.02;
        amp = 0.3;
        K.hold -= h;
        if (K.hold <= 0) goHunt();
      } else if (K.st === 'surface') {
        // up at a lean, nostrils to the air; the ceiling clamp stands aside
        wantSpd = SWIM * 0.9;
        wantY = surf + 0.006;
        ceiling = false;
        if (!tgt || td < 1) K.target = { x: K.x + Math.cos(K.yaw) * 4, z: K.z - Math.sin(K.yaw) * 4, y: null };
        if (K.y > surf - 0.03) { K.st = 'breathe'; K.hold = 3 + Math.random() * 3; }
      } else if (K.st === 'breathe') {
        wantSpd = 0.04;
        wantY = surf + 0.006;
        ceiling = false;
        amp = 0.35;
        waves = 0.9;
        K.hold -= h;
        if (K.hold <= 0) {
          K.breathIn = 50 + Math.random() * 70;
          if (K.after === 'toShore' && K.site) { K.st = 'toShore'; K.target = { x: K.site.entry.x, z: K.site.entry.z, y: null }; }
          else if (K.after === 'home') { K.st = 'home'; K.target = { x: den.x + Math.cos(den.heading) * 0.5, z: den.z + Math.sin(den.heading) * 0.5, y: null }; }
          else goHunt();
        }
      } else if (K.st === 'toShore' || K.st === 'home') {
        wantSpd = CRUISE;
        wantY = g + 0.3;
        // a long swim keeps to the sea: when the straight line to the target
        // crosses land (a headland between here and there), it swims round
        // the coast instead, along the shelf, until the line is clear again.
        // The line is re-sounded every couple of seconds, not every tick.
        K.navT -= h;
        if (K.navT <= 0) {
          K.navT = 2;
          K.coasting = td > 12 && !swimClear(tgt.x, tgt.z, tide);
        }
        if (K.coasting) {
          const a0 = Math.atan2(K.z, K.x), a1 = Math.atan2(tgt.z, tgt.x);
          const dir = wrapAng(a1 - a0) >= 0 ? 1 : -1;
          const az = a0 + dir * 0.1;
          const rr = shoreRadius(az) + 28;
          wantYaw = Math.atan2(-(Math.sin(az) * rr - K.z), Math.cos(az) * rr - K.x);
        }
        if (K.breathIn <= 0 && K.land < 0.3) { K.after = K.st; K.st = 'surface'; }
        else if (td < 0.7) {
          if (K.st === 'toShore') { K.st = 'haul'; K.target = { x: K.site.rest.x, z: K.site.rest.z, y: null }; }
          else { K.hauloutIn = (140 + Math.random() * 260) / (0.7 + 0.6 * mood); goHunt(); }
        }
      } else if (K.st === 'haul') {
        // through the shallows and up: the water runs out under it and the
        // swim becomes a crawl, slower and looser
        wantSpd = CRUISE * 0.7 + (CRAWL - CRUISE * 0.7) * K.land;
        wantY = g + 0.2;
        amp = 1 + 0.5 * K.land;
        waves = 1.1 + 0.5 * K.land;
        lift = 0.012 * K.land;
        if (td < 0.14) { K.spiral = makeSpiral(); K.spiralI = 0; K.st = 'coil'; }
      } else if (K.st === 'coil') {
        // walk the spiral, laying the body down behind the head
        const p = K.spiral[Math.min(K.spiralI, K.spiral.length - 1)];
        wantYaw = Math.atan2(-(p.z - K.z), p.x - K.x);
        wantSpd = CRAWL * 0.8;
        amp = 0.6 * (1 - K.spiralI / K.spiral.length);
        waves = 1.6;
        lift = 0.008;
        if (Math.hypot(p.x - K.x, p.z - K.z) < 0.012) K.spiralI++;
        if (K.spiralI >= K.spiral.length) {
          K.st = 'rest';
          const night = hauloutAppetite(tod) >= 1;
          K.hold = (night ? 150 : 70) + Math.random() * (night ? 160 : 90);
        }
      } else if (K.st === 'rest') {
        wantSpd = 0;
        amp = 0;
        // head up on the coil, a little higher to look when someone is close
        const pd = Math.hypot(K.x - player.pos.x, K.z - player.pos.z);
        K.look += ((pd < 3.5 ? 1 : 0) - K.look) * Math.min(h * 1.5, 1);
        lift = 0.02 + 0.045 * K.look + Math.sin(K.wave.phase * 0.3) * 0.004;
        K.hold -= h;
        // the tide reaching its rock, or its time up, sends it back
        if (surfaceOf(K.x, K.z) > K.y - R * 0.5 || K.hold <= 0) {
          K.st = 'toWater';
          K.target = { x: K.site.entry.x, z: K.site.entry.z, y: null };
        }
      } else if (K.st === 'toWater') {
        wantSpd = CRAWL + (CRUISE * 0.7 - CRAWL) * (1 - K.land);
        wantY = g + 0.2;
        amp = 1 + 0.5 * K.land;
        waves = 1.1 + 0.5 * K.land;
        // the neck rides over the coils on the way out of them
        const cc = K.coilC;
        const inCoil = cc && Math.hypot(K.x - cc.x, K.z - cc.z) < cc.r + 0.05;
        lift = inCoil ? R * 2.6 : 0.012 * K.land;
        if (td < 0.8) {
          if (K.land < 0.3) {
            K.site = null; K.coilC = null;
            if (K.pending) {
              // a haul-out asked for while it lay ashore: back in, then off to it
              K.site = K.pending; K.pending = null;
              K.st = 'toShore';
              K.target = { x: K.site.entry.x, z: K.site.entry.z, y: null };
            } else {
              K.st = 'home';
              K.target = { x: den.x + Math.cos(den.heading) * 0.5, z: den.z + Math.sin(den.heading) * 0.5, y: null };
            }
          } else {
            // the tide fell while it rested and the water's edge is further out
            // now: keep going down the beach until it finds it
            const az = Math.atan2(K.z, K.x);
            K.target = { x: K.target.x + Math.cos(az) * 3, z: K.target.z + Math.sin(az) * 3, y: null };
          }
        }
      }

      // insurance: a swimming state that finds itself high and dry (a bar the
      // straight line did not know about) turns downhill until it is wet again
      const swimming = K.st === 'hunt' || K.st === 'toShore' || K.st === 'home' || K.st === 'surface' || K.st === 'breathe';
      if (swimming && K.land > 0.9) K.strand += h; else K.strand = 0;
      if (K.strand > 3) {
        const g1 = islandHeight(K.x, K.z);
        const gx = islandHeight(K.x + 2, K.z) - islandHeight(K.x - 2, K.z);
        const gz = islandHeight(K.x, K.z + 2) - islandHeight(K.x, K.z - 2);
        if (Math.hypot(gx, gz) > 1e-6) wantYaw = Math.atan2(gz, -gx);
        wantSpd = CRAWL * 1.5;
        if (g1 < tide - 0.3) K.strand = 0;
      }

      // ---- move the head ----
      wantYaw = steer(wantYaw, h);
      const turn = K.st === 'coil' ? 6 : K.land > 0.5 ? 1.6 : 2.4;
      K.yaw += clamp(wrapAng(wantYaw - K.yaw), -turn * h, turn * h);
      K.spd += (wantSpd - K.spd) * Math.min(h * 2.5, 1);
      const step = K.spd * h;
      K.x += Math.cos(K.yaw) * step;
      K.z += -Math.sin(K.yaw) * step;

      const g2 = islandHeight(K.x, K.z);
      const onLand = K.st === 'coil' || K.st === 'rest';
      let y = K.y;
      if (!onLand) {
        const wy = wantY === null ? g2 + 0.3 : wantY;
        // climb or dive no steeper than about 40 degrees of the way it swims
        const vmax = Math.max(K.spd, 0.05) * 0.85 * h + 0.002;
        y += clamp(wy - y, -vmax, vmax);
        if (ceiling) y = holdUnder(y, K.x, K.z, g2, body);
        else y = Math.max(y, swimBed(g2, body));
      }
      // the ground: sand, or the boulder it is climbing
      const groundY = groundAt(K.x, K.z, K.y) + R;
      if (onLand) y = groundY;
      else if (y < groundY) y = groundY;
      K.y = y;
      // out of its element when the water no longer covers it
      const landT = groundY > surfaceOf(K.x, K.z) - R * 0.6 ? 1 : 0;
      K.land += (landT - K.land) * Math.min(h * 3, 1);

      trail.push(K.x, K.y, K.z);

      // a sinuous track where it crosses wet sand
      if (footprints && K.land > 0.7 && K.st !== 'rest' && K.st !== 'coil'
        && (!K.site || K.site.kind !== 'rock' || Math.hypot(K.x - K.site.x, K.z - K.site.z) > K.site.size * 1.3)) {
        K.trailAcc += step;
        const rel = g2 - tide;
        const trackSize = 1.1 * size;
        if (K.trailAcc > 0.3 * trackSize && rel > 0 && rel < 1.6) {
          K.trailAcc = 0;
          K.side = 1 - K.side;
          footprints.stamp(K.x, K.z, g2, Math.cos(K.yaw), -Math.sin(K.yaw), K.side, 3, trackSize);
          K.stamps++;
        }
      } else K.trailAcc = 0;

      // ---- the wave, the neck, the tongue ----
      K.ampK += (amp - K.ampK) * Math.min(h * 1.5, 1);
      K.liftK += (lift - K.liftK) * Math.min(h * 2.5, 1);
      const idle = K.land > 0.5 ? 0 : 0.35;
      K.wave.phase += h * (Math.PI * 2 * waves * K.spd * 1.9 / rig.len + idle);
      K.wave.amp = K.ampK;
      K.wave.waves += (waves - K.wave.waves) * Math.min(h * 1.5, 1);
      K.wave.lift = K.liftK;
      // tongue: flicks come in twos and threes when it is poking or resting
      K.tongueT -= h;
      if (K.tongueT <= 0 && K.flicks <= 0 && (K.st === 'poke' || K.st === 'rest' || K.st === 'breathe' || K.land > 0.5)) {
        K.flicks = 1 + Math.floor(Math.random() * 3);
        K.flick = 0;
        K.tongueT = 2.5 + Math.random() * 6;
      }
      if (K.flicks > 0) {
        K.flick += h / 0.42;
        if (K.flick >= 1) { K.flick = 0; K.flicks--; }
        K.wave.tongue = K.flicks > 0 ? Math.sin(K.flick * Math.PI) : 0;
      } else K.wave.tongue = 0;
    }

    // Gated like the reef schools, on a longer leash because it roams from the
    // garden to the shore: asleep past 150 m banking up to 2 s, quarter rate
    // from 40 m out, full rate close in, the banked time handed back in 50 ms
    // steps so the integrator never sees a step bigger than a frame's. The
    // update draws no seeded randoms, so the far-off choreography's timing is
    // all a sleep ever moves.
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
      const tod = sky.getTod();
      while (step > 1e-6) {
        const h = Math.min(step, SUB);
        tick(h, tod);
        step -= h;
      }
      // the mesh is rewritten every step close in; further out (a speck on a
      // far beach) only now and then, so it is never seen frozen mid-crawl
      if (d2 < POSE_FAR * POSE_FAR || (_pose++ & 7) === 0) rig.update(trail, K.wave);
    }

    return {
      update, rig, trail, den, size, index,
      pos: () => ({
        x: K.x, y: K.y, z: K.z, state: K.st, land: +K.land.toFixed(2),
        site: K.site ? K.site.kind : null, garden: den.garden, stamps: K.stamps,
      }),
      state: () => K.st,
      ashore: () => K.land > 0.5,
      // tooling: push it into a state without waiting for it
      force(kind) {
        if (kind === 'haul') { K.hauloutIn = 0; if (K.st === 'rest') K.hold = 0; }
        else if (kind === 'breathe') K.breathIn = 0;
        else if (kind === 'rest') { if (K.st === 'rest') K.hold = 9999; }
        else if (kind === 'leave') { if (K.st === 'rest') K.hold = 0; }
        else if (kind === 'home') {
          K.site = null; K.coilC = null; K.st = 'home';
          K.target = { x: den.x + Math.cos(den.heading) * 0.5, z: den.z + Math.sin(den.heading) * 0.5, y: null };
        } else if (kind === 'rock' || kind === 'cay' || kind === 'beach') {
          // a haul-out of a named kind, the nearest of them, whatever the swim
          const tide = uniforms.uTide.value;
          let best = null;
          if (kind === 'rock') {
            for (const s of rockSites) {
              const e = entryFor(s.x, s.z, tide);
              if (!e) continue;
              const d = Math.hypot(s.x - K.x, s.z - K.z);
              if (!best || d < best.d) best = { ...s, entry: e, rest: { x: s.x, z: s.z }, d };
            }
          } else {
            for (let i = 0; i < 20 && !best; i++) {
              const c = pickSite();
              if (c && c.kind === kind) best = c;
            }
          }
          if (best && K.land > 0.5) {
            // ashore already: down to the water first, then off to it
            K.pending = best;
            if (K.st === 'rest') K.hold = 0;
            else if (K.st !== 'toWater' && K.st !== 'coil') {
              K.st = 'toWater';
              K.target = K.site ? { x: K.site.entry.x, z: K.site.entry.z, y: null } : { x: K.x + Math.cos(Math.atan2(K.z, K.x)) * 6, z: K.z + Math.sin(Math.atan2(K.z, K.x)) * 6, y: null };
              K.site = K.site || best;
            }
          } else if (best) { K.site = best; K.st = 'toShore'; K.target = { x: best.entry.x, z: best.entry.z, y: null }; }
        } else if (kind === 'poke') {
          const c = cracks.length ? cracks[Math.floor(Math.random() * cracks.length)] : null;
          if (c) { K.st = 'hunt'; K.target = huntTarget(); K.target.poke = c; }
        }
        return K.st;
      },
    };
  }

  function update(t, dt) {
    for (const k of list) k.update(t, dt);
  }

  return {
    group, update, list, dens,
    pos: (i = 0) => list.length ? list[i % list.length].pos() : null,
    force: (i, kind) => list.length ? list[i % list.length].force(kind) : null,
    sites: () => rockSites.map((s) => ({ x: +s.x.toFixed(1), z: +s.z.toFixed(1), crown: +s.crown.toFixed(2), size: s.size })),
  };
}
