// The flying fox camp: a colony of 15-30 great flying foxes (Pteropus
// neohibernicus, THE Pacific island mammal) roosting in one big tropical
// almond crown deep in the forest. This is a separate system from the cave's
// hawking microbats (bats.js) and deliberately the opposite of them in every
// way that shows: they hang in a tree, shrouded in their own wings; they eat
// fruit, not insects; and they fly slow, straight and heavy, on deep rowing
// wingbeats, never a jink.
//
// By DAY the camp hangs and fidgets: foxes fan their wings in the heat,
// scratch, shuffle round on their feet, peek out of the shroud, squabble
// (a squabble ripples through the neighbours) and now and then let go for a
// short flap to another twig in the crown. Around SUNSET they leave in a
// stream, a few at a time, and disperse over the forest to feed in the
// banana groves and the other almonds, hanging in a fruit tree for a while
// and moving on. Through the NIGHT singles pass overhead, silhouetted on the
// sky and the moon; some come back to the camp and leave again. Before dawn
// everyone is home.
//
// Placement draws only from subSeed('flyingfoxes') at build; everything at
// runtime rolls Math.random(), so the update is gate-legal and can never
// disturb another system's seeded draws. One instanced mesh, one draw call;
// the beat and the shroud live in the vertex shader (creatures/flyingfox.js).

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';
import { uniforms } from '../core/env.js';
import { islandHeight, lagoonInfo, summitPos } from './island.js';
import { figBase } from './fig.js';
import { SUNSET_TOD } from './sky.js';
import { buildFlyingFoxKit, FOX_HANG_PITCH, FOX_FOOT } from '../creatures/flyingfox.js';

// The whole twilight ramp is ~20s of a 12-minute day, so the window opens
// BEFORE sunset: the first foxes leave in the last gold light and the stream
// runs on into the afterglow. Flying foxes leave later than the microbats,
// which own the first minutes of dusk over the pond.
const OUT0 = SUNSET_TOD - 0.040;  // the first foxes let go in gold light
const OUT1 = SUNSET_TOD + 0.012;  // the whole camp streaming by full dusk
const THIN0 = SUNSET_TOD + 0.03;  // through the night the camp is never
const THIN1 = SUNSET_TOD + 0.08;  // quite empty: a share stays home
const NIGHT = 0.85;               // the share of the colony the night keeps out
const HOME0 = 0.93, HOME1 = 0.985; // everyone back well before the sky pales

const FAR = 130;          // asleep and this far from the player: skip the update
const CRUISE = 26;        // cruising height over the ground, clear of the crowns
const TURN = 0.9;         // rad/s: a heavy animal turns slowly
const FORCE = 75;         // seconds the debug burst runs for
const BEAT_FLY = 19.5;    // rad/s: a beat every third of a second
const _tmp = { x: 0, y: 0, z: 0, r: 0 };

const sstep = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// How much of the camp wants to be out feeding at this hour (0..1). A pure
// function of tod, so a clock jump always has one right answer.
function envelope(tod) {
  if (tod < OUT0 || tod >= HOME1) return 0;
  const up = sstep(OUT0, OUT1, tod);
  const thin = 1 - (1 - NIGHT) * sstep(THIN0, THIN1, tod);
  const home = 1 - sstep(HOME0, HOME1, tod);
  return up * thin * home;
}

// A point along one of an almond's branch polylines (forest.js records the
// four stations and radii of every branch), in world space, with the branch
// radius there: instance yaw, scale and the per-tree height stretch applied
// exactly the way the chunk loop composed the tree.
function branchPoint(tree, br, t, out) {
  const u = t * 3;
  const i = Math.min(Math.floor(u), 2), f = u - i;
  const a = br.p[i], b = br.p[i + 1];
  const lx = a[0] + (b[0] - a[0]) * f, ly = a[1] + (b[1] - a[1]) * f, lz = a[2] + (b[2] - a[2]) * f;
  const c = Math.cos(tree.yaw), s = Math.sin(tree.yaw);
  out.x = tree.x + (lx * c + lz * s) * tree.scale;
  out.y = tree.y + ly * tree.scale * tree.ys;
  out.z = tree.z + (-lx * s + lz * c) * tree.scale;
  out.r = (br.r[i] + (br.r[i + 1] - br.r[i]) * f) * tree.scale;
  return out;
}

// Hang points under a tree's twigs: the outer half of every branch, where
// the real animals hang, and never so low that a fox would dangle in reach.
function hangsOf(tree, rand, out, perBranch, camp) {
  for (const tier of tree.tiers) {
    for (const br of tier.br) {
      for (let j = 0; j < perBranch; j++) {
        const t = 0.45 + ((j + rand()) / perBranch) * 0.52;
        const p = branchPoint(tree, br, t, _tmp);
        const g = islandHeight(p.x, p.z);
        if (p.y - p.r - g < 3.2) continue;
        out.push({ x: p.x, y: p.y - p.r, z: p.z, yaw: rand() * Math.PI * 2, tree, camp, tier: tree.tiers.indexOf(tier), t, used: false });
      }
    }
  }
  return out;
}

export function buildFlyingFoxes(player, audio, sky, forest, parrotCenter = null) {
  const group = new THREE.Group();
  group.name = 'flyingfoxes';
  const rand = mulberry32(subSeed('flyingfoxes'));

  const almonds = (forest && forest.almonds) ? forest.almonds : [];
  const plants = (forest && forest.plants) ? forest.plants : [];
  if (!almonds.length) {
    // no almonds to camp in: skip the whole system rather than fake it
    return { group, update() {}, burst() { return null; }, count: 0, camp: null, colony: [], hangs: [], anchors: [] };
  }

  const COUNT = 15 + Math.floor(rand() * 16); // 15-30, the seed decides

  // ---- the camp tree: a big almond, deep in the forest, away from the
  // parrots' kapok stand, the grandmother fig and the summit glade. Sampled,
  // not exhaustive, like the parrots' pick: the decision is soft.
  const fig = figBase();
  const summit = summitPos();
  const L = lagoonInfo();
  const clearOf = (t) =>
    (!fig || Math.hypot(t.x - fig.x, t.z - fig.z) > 26)
    && (!parrotCenter || Math.hypot(t.x - parrotCenter.x, t.z - parrotCenter.z) > 45)
    && Math.hypot(t.x - summit.x, t.z - summit.z) > 30
    && t.y > 2.5;
  let best = null, bestS = -Infinity;
  for (let k = 0; k < 70; k++) {
    const t = almonds[Math.floor(rand() * almonds.length)];
    const roll = rand();
    if (!clearOf(t)) continue;
    let stand = 0;
    for (const q of almonds) if (Math.hypot(q.x - t.x, q.z - t.z) < 10) stand++;
    const sc = t.scale * t.ys * 2.2 + Math.min(stand, 4) * 0.12 + roll * 0.5;
    if (sc > bestS) { bestS = sc; best = t; }
  }
  if (!best) best = almonds[0];
  // the camp spills into the neighbouring crowns, as a real one does
  const campTrees = [best];
  for (const q of almonds) {
    if (q === best || campTrees.length >= 4) continue;
    if (Math.hypot(q.x - best.x, q.z - best.z) < 10) campTrees.push(q);
  }

  // ---- hang points, and a home for every fox ----
  const campHangs = [];
  for (const t of campTrees) hangsOf(t, rand, campHangs, 3, true);
  // A camp packs together: the colony hangs shoulder to shoulder along a few
  // neighbouring twigs high in the crown, not one fox per branch over the
  // whole tree. Seed the cluster on the best twig (high tier, well out along
  // the branch), then grow it a twig at a time toward its own centre, never
  // closer than a body's width to a twig already taken.
  const homes = [];
  {
    // high in the crown and well out toward the twig ends, where a fox
    // hangs below the leaves against the sky instead of inside them
    for (const h of campHangs) h.score = h.tier * 0.6 + (h.t - 0.5) * 1.6 + rand() * 0.4 + (h.tree === best ? 0.3 : 0);
    let seed = null;
    for (const h of campHangs) if (!seed || h.score > seed.score) seed = h;
    if (seed) { seed.used = true; homes.push(seed); }
    let cx0 = seed ? seed.x : best.x, cz0 = seed ? seed.z : best.z, cy0 = seed ? seed.y : best.top;
    for (const minD of [0.34, 0.2, 0]) {
      while (homes.length < COUNT) {
        let pick = null, pickS = Infinity;
        for (const h of campHangs) {
          if (h.used) continue;
          let ok = true;
          for (const o of homes) {
            if (Math.hypot(o.x - h.x, o.z - h.z) < minD && Math.abs(o.y - h.y) < 0.35) { ok = false; break; }
          }
          if (!ok) continue;
          const sc = Math.hypot(h.x - cx0, h.z - cz0) + Math.abs(h.y - cy0) * 0.6 - h.score * 0.5;
          if (sc < pickS) { pickS = sc; pick = h; }
        }
        if (!pick) break;
        pick.used = true;
        homes.push(pick);
        cx0 += (pick.x - cx0) / homes.length; cz0 += (pick.z - cz0) / homes.length; cy0 += (pick.y - cy0) / homes.length;
      }
      if (homes.length >= COUNT) break;
    }
  }
  // a tree tight enough to reject everything still gets its camp: double up
  while (homes.length < COUNT) {
    const h = campHangs.length ? campHangs[homes.length % campHangs.length]
      : { x: best.x, y: best.top - 1.5, z: best.z, yaw: rand() * Math.PI * 2, tree: best, camp: true, used: true };
    homes.push({ ...h, used: true, camp: true });
    if (!campHangs.length) campHangs.push(homes[homes.length - 1]);
  }

  let cx = 0, cz = 0, cy = 0;
  for (const h of homes) { cx += h.x; cz += h.z; cy += h.y; }
  const camp = {
    x: cx / homes.length, z: cz / homes.length, y: cy / homes.length,
    top: best.top, tree: { x: best.x, z: best.z, top: best.top }, trees: campTrees.length,
  };

  // ---- the feeding grounds: banana groves and other almonds ----
  // Flying foxes are fruit eaters, and the island grows two real flying-fox
  // foods. The bananas are clustered into groves; the almonds are sampled
  // for a spread of big trees a good flight from the camp.
  const anchors = [];
  {
    const groves = [];
    for (const p of plants) {
      if (p.species !== 'banana') continue;
      let g = null;
      for (const q of groves) if (Math.hypot(q.x / q.n - p.x, q.z / q.n - p.z) < 11) { g = q; break; }
      if (g) { g.x += p.x; g.z += p.z; g.n++; g.members.push(p); }
      else groves.push({ x: p.x, z: p.z, n: 1, members: [p] });
    }
    groves.sort((a, b) => b.n - a.n);
    for (const g of groves.slice(0, 7)) {
      if (g.n < 4) break;
      const ax = g.x / g.n, az = g.z / g.n;
      const hangs = [];
      for (let j = 0; j < 4; j++) {
        const m = g.members[Math.floor(rand() * g.members.length)];
        const hx = m.x + (rand() - 0.5) * 0.8, hz = m.z + (rand() - 0.5) * 0.8;
        hangs.push({ x: hx, y: islandHeight(hx, hz) + 2.6 + rand() * 0.5, z: hz, yaw: rand() * Math.PI * 2, camp: false, used: false });
      }
      anchors.push({ x: ax, z: az, kind: 'banana', n: g.n, hangs });
    }
  }
  {
    const picked = [];
    for (let k = 0; k < 60 && picked.length < 8; k++) {
      const t = almonds[Math.floor(rand() * almonds.length)];
      if (campTrees.includes(t)) continue;
      if (Math.hypot(t.x - camp.x, t.z - camp.z) < 28) continue;
      let apart = true;
      for (const q of picked) if (Math.hypot(q.x - t.x, q.z - t.z) < 26) { apart = false; break; }
      if (!apart) continue;
      const hangs = hangsOf(t, rand, [], 1, false).slice(0, 6);
      if (hangs.length < 2) continue;
      picked.push(t);
      anchors.push({ x: t.x, z: t.z, kind: 'almond', hangs });
    }
  }
  if (!anchors.length) {
    // an island with nothing to eat: they still leave at dusk, and hang out
    // the night in the camp's own air
    anchors.push({ x: camp.x, z: camp.z, kind: 'camp', hangs: campHangs.filter((h) => !h.used).slice(0, 8) });
  }

  // ---- the colony ----
  const kit = buildFlyingFoxKit(COUNT, rand);
  const mesh = new THREE.InstancedMesh(kit.geo, kit.mat, COUNT);
  mesh.frustumCulled = false; // by night they are all over the island
  mesh.receiveShadow = true;  // the crown's dapple falls on the shrouds
  // No shadow of their own: by day a shroud's shadow is lost in the leaf
  // shadow it hangs in, and by night there is no sun. That also keeps the
  // family out of rebuildShadowTrackers (it moves, but it does not cast).
  mesh.castShadow = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(mesh);

  const foxes = [];
  for (let i = 0; i < COUNT; i++) {
    // "wide variation in colour": darker and paler animals, warmer and grayer
    const tint = 0.82 + rand() * 0.26;
    mesh.setColorAt(i, new THREE.Color(tint, tint * (0.95 + rand() * 0.07), tint * (0.90 + rand() * 0.08)));
    const home = homes[i];
    foxes.push({
      state: 'roost', // roost | leave | cruise | land | feed
      home, hang: home, dest: null,
      x: home.x, y: home.y - 0.25, z: home.z,
      yaw: home.yaw, hangYaw: home.yaw, turn: 0,
      vy: 0, speed: 0,
      speed0: 6.3 + rand() * 1.6, cruise: 7,
      alt: rand() * 6,
      // the top of the real range: a great flying fox spans 1.5 to 1.8 m
      scale: 1.02 + rand() * 0.16,
      thr: (i + 0.6) / (COUNT + 0.2), // duty threshold: the exodus is a stream
      beat: rand() * Math.PI * 2, beatW: 0, flap: 0, fold: 1,
      ph: rand() * Math.PI * 2,
      fidget: null, fidgetT: 4 + rand() * 30, jit: 0,
      squabbleIn: 0, rippleD: 0,
      restT: 0, hopT: 40 + rand() * 160,
      wps: [], wpI: 0, leaveT: 0, landT: 0, beatK: 0,
    });
  }
  mesh.count = COUNT;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(),
    // YXZ: the heading turns about the world's up and the pitch follows it,
    // so a shrouded fox hangs head-down rather than lying over on a diagonal
    _e = new THREE.Euler(0, 0, 0, 'YXZ'),
    _v = new THREE.Vector3(), _s = new THREE.Vector3(), _foot = new THREE.Vector3();

  let forceT = 0;
  let lastTod = -1;
  let airborne = 0;
  let chatT = 8;

  // ground for the flight floor: terrain, never under the tide or the pond
  function groundAt(x, z) {
    let g = Math.max(islandHeight(x, z), uniforms.uTide.value);
    if (L && Math.hypot(x - L.x, z - L.z) < L.rOuter) g = Math.max(g, L.level);
    return g;
  }
  const cruiseY = (b, x, z) => groundAt(x, z) + CRUISE + b.alt;

  function release(h) { if (h) h.used = false; }

  // where to feed next: a grove or a big almond a good flight away, with a
  // free twig in it, and enough noise that the colony fans out
  function pickHang(b) {
    let bestA = null, bestS = -Infinity;
    for (const a of anchors) {
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      if (b.hang && !b.hang.camp && Math.hypot(a.x - b.hang.x, a.z - b.hang.z) < 4) continue;
      const free = a.hangs.some((h) => !h.used);
      const s = (a.kind === 'banana' ? 12 : 0) - Math.abs(d - 90) * 0.12 + Math.random() * 60 + (free ? 0 : -30);
      if (s > bestS) { bestS = s; bestA = a; }
    }
    const a = bestA || anchors[0];
    const free = a.hangs.filter((h) => !h.used);
    if (free.length) return free[Math.floor(Math.random() * free.length)];
    // every twig in the tree taken: hang a little off one of them
    const h = a.hangs[Math.floor(Math.random() * a.hangs.length)];
    return { x: h.x + (Math.random() - 0.5) * 1.2, y: h.y - Math.random() * 0.3, z: h.z + (Math.random() - 0.5) * 1.2, yaw: Math.random() * Math.PI * 2, camp: false, used: false, loose: true };
  }

  // a free twig in the camp for a short repositioning flap
  function freeCampHang(b, maxD) {
    let pick = null, n = 0;
    for (const h of campHangs) {
      if (h.used || h === b.home) continue;
      if (Math.hypot(h.x - b.x, h.z - b.z) > maxD) continue;
      n++;
      if (Math.random() * n < 1) pick = h;
    }
    return pick;
  }

  // Let go of the twig and route to a destination twig: a climb out on the
  // current facing, a cruise waypoint at height for long flights, sometimes
  // a pass over the player's head (against the moon, if it is up), then an
  // approach point short of and above the destination.
  function depart(b, dest, hop = false) {
    // a feeding twig is given back; the home twig stays this fox's own for
    // the night unless it is moving house within the camp
    if (b.hang && b.hang !== dest && (!b.hang.camp || hop)) release(b.hang);
    b.dest = dest;
    dest.used = true;
    b.wps = [];
    if (hop) {
      b.wps.push({ x: (b.x + dest.x) / 2, y: Math.max(b.y, dest.y) + 1.6, z: (b.z + dest.z) / 2 });
      b.cruise = 4.2;
    } else {
      b.cruise = b.speed0;
      const fx = Math.sin(b.yaw), fz = Math.cos(b.yaw);
      const d = Math.hypot(dest.x - b.x, dest.z - b.z);
      b.wps.push({ x: b.x + fx * 16, z: b.z + fz * 16, y: b.y + 5 });
      if (player && Math.random() < 0.38 && Math.hypot(player.pos.x - b.x, player.pos.z - b.z) < 170) {
        const moon = uniforms.uSunDir.value; // by night the light IS the moon
        if (uniforms.uNightF.value > 0.6 && moon.y > 0.18) {
          // on the line from the player's eye to the moon: the silhouette
          // crosses the disc
          const Lm = 32;
          const wx = player.pos.x + moon.x * Lm, wz = player.pos.z + moon.z * Lm;
          b.wps.push({ x: wx, z: wz, y: Math.max(player.pos.y + moon.y * Lm, groundAt(wx, wz) + 9) });
        } else {
          const wx = player.pos.x + (Math.random() - 0.5) * 8, wz = player.pos.z + (Math.random() - 0.5) * 8;
          b.wps.push({ x: wx, z: wz, y: player.pos.y + 11 + Math.random() * 7 });
        }
      } else if (d > 60) {
        const mx = (b.x + dest.x) / 2, mz = (b.z + dest.z) / 2;
        b.wps.push({ x: mx, z: mz, y: cruiseY(b, mx, mz) });
      }
      const last = b.wps[b.wps.length - 1];
      const ax = dest.x - last.x, az = dest.z - last.z;
      const al = Math.hypot(ax, az) || 1;
      b.wps.push({ x: dest.x - (ax / al) * 7, z: dest.z - (az / al) * 7, y: dest.y + 3.2 });
    }
    b.wpI = 0;
    b.state = 'leave';
    b.leaveT = 0;
    b.speed = 1.4;
    b.vy = -1.6;
    b.yaw = b.hangYaw;
    b.fidget = null;
    b.jit = 0;
  }

  // the claws close: on a home twig that is the roost, anywhere else a feed
  function settle(b) {
    b.hang = b.dest;
    b.dest = null;
    b.state = b.hang.camp ? 'roost' : 'feed';
    if (b.hang.camp) b.home = b.hang;
    b.restT = b.state === 'feed' ? 45 + Math.random() * 110 : 25 + Math.random() * 70;
    b.hangYaw = b.yaw;
    b.vy = 0; b.speed = 0; b.turn = 0;
    b.fidgetT = 1 + Math.random() * 6;
  }

  // a clock jump (setTod, hammock sleep, warp) skips the commute: land the
  // fox straight in the state the hour calls for
  function place(b, duty) {
    if (b.hang && b.hang !== b.home) release(b.hang);
    if (duty) {
      const h = pickHang(b);
      if (Math.random() < 0.55) {
        b.dest = h; h.used = true;
        b.yaw = Math.random() * Math.PI * 2;
        settle(b);
        b.fold = 0.72;
      } else {
        b.x = b.home.x; b.z = b.home.z; b.y = b.home.y;
        depart(b, h);
        b.state = 'cruise';
        b.wpI = b.wps.length - 1;
        const wp = b.wps[b.wpI];
        const f = Math.random();
        b.x = b.home.x + (wp.x - b.home.x) * f;
        b.z = b.home.z + (wp.z - b.home.z) * f;
        b.y = cruiseY(b, b.x, b.z);
        b.yaw = Math.atan2(wp.x - b.x, wp.z - b.z);
        b.speed = b.cruise; b.vy = 0; b.fold = 0; b.flap = 1; b.beatW = BEAT_FLY;
      }
    } else {
      b.dest = b.home; b.home.used = true;
      b.yaw = b.home.yaw;
      settle(b);
      b.fold = 1;
      // a fox that has hung all day owes the dusk no rest: the exodus is
      // paced by the thresholds alone, not by a timer the jump just reset
      b.restT = 0;
    }
  }

  function startSquabble(b, depth) {
    b.fidget = { kind: 'squabble', t: 0, dur: 1.3 + Math.random() * 1.3 };
    if (audio && audio.foxChatter) audio.foxChatter(b.x, b.z, 0.6 + Math.random() * 0.4);
    if (depth >= 4) return;
    // it ripples: the neighbours on the next twigs take it up a beat later
    for (const n of foxes) {
      if (n === b || (n.state !== 'roost' && n.state !== 'feed') || n.fidget || n.squabbleIn > 0) continue;
      if (Math.hypot(n.x - b.x, n.z - b.z) > 1.7 || Math.abs(n.y - b.y) > 1.2) continue;
      if (Math.random() < 0.65 * Math.pow(0.7, depth)) {
        n.squabbleIn = 0.12 + Math.random() * 0.45;
        n.rippleD = depth + 1;
      }
    }
  }

  // the roost life: what a hanging fox does with its time
  function fidget(b, dt, heat, t) {
    if (b.squabbleIn > 0) {
      b.squabbleIn -= dt;
      if (b.squabbleIn <= 0 && !b.fidget) startSquabble(b, b.rippleD);
    }
    if (b.fidget) {
      b.fidget.t += dt;
      if (b.fidget.t >= b.fidget.dur) b.fidget = null;
    } else {
      b.fidgetT -= dt;
      if (b.fidgetT <= 0) {
        const feeding = b.state === 'feed';
        const r = Math.random();
        if (!feeding && r < 0.20 + 0.5 * heat) b.fidget = { kind: 'fan', t: 0, dur: 3 + Math.random() * 4 };
        else if (r < 0.50) b.fidget = { kind: 'scratch', t: 0, dur: 1.2 + Math.random() * 1.0 };
        else if (r < 0.68) b.fidget = { kind: 'shuffle', t: 0, dur: 2.2, yaw: b.hangYaw + (Math.random() - 0.5) * 3 };
        else if (r < 0.82) b.fidget = { kind: 'peek', t: 0, dur: 2 + Math.random() * 3 };
        else startSquabble(b, 0);
        b.fidgetT = feeding ? 4 + Math.random() * 12 : 14 + Math.random() * 46;
      }
    }
    let fold = b.state === 'feed' ? 0.72 : 1, flap = 0, beatW = 0, jit = 0;
    const f = b.fidget;
    if (f) {
      if (f.kind === 'fan') { fold = 0.52; flap = 0.5; beatW = 9; }
      else if (f.kind === 'scratch') { fold = 0.8; jit = Math.sin(t * 36 + b.ph) * 0.14; }
      else if (f.kind === 'shuffle') b.hangYaw += wrapAngle(f.yaw - b.hangYaw) * Math.min(dt * 1.6, 1);
      else if (f.kind === 'squabble') { fold = 0.3; flap = 0.9; beatW = 21; jit = Math.sin(t * 25 + b.ph) * 0.22; }
      else if (f.kind === 'peek') fold = 0.88;
    }
    b.jit = jit;
    b.fold += (fold - b.fold) * Math.min(dt * 3.5, 1);
    b.flap += (flap - b.flap) * Math.min(dt * 4, 1);
    b.beatW += (beatW - b.beatW) * Math.min(dt * 4, 1);
  }

  // turn toward a point at a heavy animal's rate; ease the climb toward it
  function steer(b, wp, dt) {
    const want = Math.atan2(wp.x - b.x, wp.z - b.z);
    const dy = wrapAngle(want - b.yaw);
    const step = Math.max(-TURN * dt, Math.min(TURN * dt, dy));
    b.yaw += step;
    b.turn += (step / Math.max(dt, 1e-4) - b.turn) * Math.min(dt * 4, 1);
    const wantVy = Math.max(-2.8, Math.min(2.6, (wp.y - b.y) * 0.6));
    b.vy += (wantVy - b.vy) * Math.min(dt * 1.6, 1);
  }

  // Re-roost the camp and stream it out over the next quarter minute, feed a
  // while and come home, whatever the clock says. Debug hook (__beach.foxes()).
  function burst() {
    for (const b of foxes) {
      if (b.hang && b.hang !== b.home) release(b.hang);
      b.dest = b.home; b.home.used = true;
      b.yaw = b.home.yaw;
      settle(b);
      b.fold = 1; b.restT = 0;
    }
    forceT = FORCE;
    return {
      count: COUNT, trees: campTrees.length, hangs: campHangs.length, anchors: anchors.length,
      camp: { x: +camp.x.toFixed(1), y: +camp.y.toFixed(1), z: +camp.z.toFixed(1) },
    };
  }

  function update(t, dt) {
    const tod = sky.getTod();
    const storm = uniforms.uStorm.value;
    let env = envelope(tod) * (1 - storm * 0.9); // a squall grounds the camp
    if (forceT > 0) {
      forceT -= dt;
      // the ramp REPLACES the envelope: out one after another, then home
      env = forceT > 28 ? Math.min((FORCE - forceT) / 14, 1) : 0;
    }
    const call = env;
    const sun = sky.sunNow();
    const heat = sstep(0.32, 0.62, sun.elev) * (1 - storm); // midday, clear
    const near = !player || Math.hypot(player.pos.x - camp.x, player.pos.z - camp.z) < FAR;

    const dTod = Math.abs(tod - lastTod);
    const jumped = lastTod >= 0 && Math.min(dTod, 1 - dTod) > 0.02 && forceT <= 0;
    lastTod = tod;

    // all hanging, nobody near, nothing due: sleep through the day for free
    if (call <= 0 && airborne === 0 && !near && !jumped) return;

    airborne = 0;
    for (let i = 0; i < COUNT; i++) {
      const b = foxes[i];
      // hysteresis keeps a flying fox out a little past its threshold; a
      // dead call grounds everyone
      const duty = call > 0 && call > b.thr - (b.state === 'roost' ? 0 : 0.05);
      if (jumped) place(b, duty);

      if (b.state === 'roost' || b.state === 'feed') {
        b.restT -= dt;
        if (b.state === 'roost') {
          if (duty && b.restT <= 0) depart(b, pickHang(b));
          else if (!duty && call <= 0 && storm < 0.5) {
            // the short repositioning flap within the crown
            b.hopT -= dt;
            if (b.hopT <= 0) {
              b.hopT = 60 + Math.random() * 180;
              const h = freeCampHang(b, 8);
              if (h) depart(b, h, true);
            }
          }
        } else if (!duty || b.restT <= 0) {
          depart(b, duty && Math.random() < 0.6 ? pickHang(b) : b.home);
        }
      }

      if (b.state === 'roost' || b.state === 'feed') {
        fidget(b, dt, heat, t);
        b.beat += b.beatW * dt;
        // hanging: swing about the claws, so the grip stays on the twig
        const sway = Math.sin(t * 0.7 + b.ph) * 0.04 * (1 + uniforms.uWindAmp.value * 0.4);
        _e.set(FOX_HANG_PITCH + sway * 0.5, b.hangYaw + b.jit, sway * 0.8);
        _q.setFromEuler(_e);
        _foot.copy(FOX_FOOT).multiplyScalar(b.scale).applyQuaternion(_q);
        b.x = b.hang.x - _foot.x; b.y = b.hang.y - _foot.y; b.z = b.hang.z - _foot.z;
        _v.set(b.x, b.y, b.z);
      } else {
        // ---- on the wing ----
        if (b.state === 'leave') {
          // let go, drop, open, and beat away on the current facing
          b.leaveT += dt;
          b.speed = Math.min(b.speed + dt * 4.5, b.cruise);
          b.vy += ((-1.6 + b.leaveT * 3.2) - b.vy) * Math.min(dt * 3, 1);
          if (b.leaveT > 0.45) steer(b, b.wps[0], dt);
          if (b.leaveT > 1.0) b.state = 'cruise';
        } else if (b.state === 'cruise') {
          const wp = b.wps[b.wpI];
          steer(b, wp, dt);
          b.speed += (b.cruise - b.speed) * Math.min(dt * 1.5, 1);
          if (Math.hypot(wp.x - b.x, wp.z - b.z) < 3.5) {
            b.wpI++;
            if (b.wpI >= b.wps.length) { b.state = 'land'; b.landT = 0; }
          }
        } else if (b.state === 'land') {
          // the last metres to the twig: brake on the approach, flare, and
          // grab. The timer is the guarantee: a fox that has been trying for
          // six seconds is put on its twig.
          const h = b.dest;
          const tx = h.x, ty = h.y - 0.22, tz = h.z;
          const d3 = Math.hypot(tx - b.x, ty - b.y, tz - b.z);
          steer(b, { x: tx, y: ty, z: tz }, dt);
          b.vy += ((ty - b.y) * 1.6 - b.vy) * Math.min(dt * 3, 1);
          b.speed = b.cruise * Math.max(Math.min(d3 / 4, 1), 0.16);
          b.landT += dt;
          if (d3 < 0.4 || b.landT > 6) settle(b);
        }

        if (b.state !== 'roost' && b.state !== 'feed') {
          // the beat: a steady row, easing to a glide on a long descent
          const gliding = b.state === 'cruise' && b.vy < -0.9;
          const flap = b.state === 'land' ? 1 : gliding ? 0.12 : 1;
          b.flap += (flap - b.flap) * Math.min(dt * 2.5, 1);
          b.beatW += ((b.state === 'land' ? 22 : BEAT_FLY * (0.3 + 0.7 * b.flap)) - b.beatW) * Math.min(dt * 3, 1);
          b.beat += b.beatW * dt;
          b.fold += (0 - b.fold) * Math.min(dt * 3.5, 1);

          b.x += Math.sin(b.yaw) * b.speed * dt;
          b.z += Math.cos(b.yaw) * b.speed * dt;
          b.y += b.vy * dt;
          // never into the ground, never through the canopy floor of a
          // flight it is not landing from
          const g = groundAt(b.x, b.z);
          if (b.y < g + 2.2) { b.y = g + 2.2; b.vy = Math.max(b.vy, 0.6); }
          airborne++;

          // a big wing going over is a sound: a soft leathery whup a beat
          if (audio && audio.foxWing && player && b.flap > 0.5) {
            const k = Math.floor(b.beat / (Math.PI * 2));
            if (k !== b.beatK) {
              b.beatK = k;
              if (Math.hypot(b.x - player.pos.x, b.z - player.pos.z) < 16) audio.foxWing(b.x, b.z);
            }
          }
        }
        const heave = Math.sin(b.beat) * 0.03 * b.flap;
        const pitch = Math.max(-0.7, Math.min(0.7, -Math.atan2(b.vy, Math.max(b.speed, 0.5)) * 0.7));
        const roll = Math.max(-0.55, Math.min(0.55, -b.turn * 0.4));
        _e.set(pitch * (1 - b.fold) + FOX_HANG_PITCH * b.fold, b.yaw, roll * (1 - b.fold));
        _q.setFromEuler(_e);
        _v.set(b.x, b.y + heave, b.z);
      }

      kit.folds[i] = b.fold;
      kit.flaps[i] = b.flap;
      kit.beats[i] = b.beat;
      _s.setScalar(b.scale);
      _m.compose(_v, _q, _s);
      mesh.setMatrixAt(i, _m);
    }
    kit.foldAttr.needsUpdate = true;
    kit.flapAttr.needsUpdate = true;
    kit.beatAttr.needsUpdate = true;
    mesh.instanceMatrix.needsUpdate = true;

    // ---- the murmur of the camp ----
    // A camp is never silent: somebody is always complaining about the
    // neighbour. Soft, from a hanging fox, when you are near enough.
    if (audio && audio.foxChatter && player) {
      chatT -= dt;
      if (chatT <= 0) {
        chatT = 6 + Math.random() * 16;
        let best = null, bd = 90 * 90;
        for (const b of foxes) {
          if (b.state !== 'roost' && b.state !== 'feed') continue;
          const dd = (b.x - player.pos.x) ** 2 + (b.z - player.pos.z) ** 2;
          if (dd < bd && Math.random() < 0.5) { bd = dd; best = b; }
        }
        if (best) audio.foxChatter(best.x, best.z, 0.32 + Math.random() * 0.2);
      }
    }
  }

  return {
    group, update, burst,
    count: COUNT,
    camp,
    colony: foxes,
    hangs: campHangs,
    anchors,
    // how much of the camp the hour wants out (0..1)
    call: () => envelope(sky.getTod()),
  };
}
