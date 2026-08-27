// Bats, the dusk shift between the butterflies and the fireflies. At sunset
// a colony of 20-40 streams out of one seeded roost (a notch in the tallest
// sea-cliff arc, or the deep forest canopy on islands that grew no real
// cliff) and hawks insects over the pond and the dune grass: a steady clip
// broken by hard random jinks, silhouetted on the afterglow. As true night
// settles the colony thins to a few stragglers, and everyone is back hanging
// in the roost long before dawn. One instanced mesh, one draw call; the flap
// lives in the vertex shader exactly like the butterfly wings.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';
import { uniforms } from '../core/env.js';
import {
  islandHeight, shoreRadius, coastInfo, lagoonInfo, primaryGap, biomeAt,
} from './island.js';
import { SUNSET_TOD } from './sky.js';
import { buildBatWings, BAT_HANG_PITCH } from '../creatures/bat.js';

// The whole twilight ramp is ~20s of a 12-minute day, so the window opens
// well BEFORE sunset: the colony streams out in the last warm light, owns
// the real dusk, and hands the dark over to the fireflies.
const OUT0 = SUNSET_TOD - 0.055;  // first bats loose the roost in gold light
const OUT1 = SUNSET_TOD - 0.030;  // the whole colony airborne by peak sunset
const THIN0 = SUNSET_TOD + 0.025; // night settles: most start heading home
const THIN1 = SUNSET_TOD + 0.085; // down to the stragglers
const STRAGGLE = 0.12;            // the fraction that keeps hawking late
const HOME0 = 0.88, HOME1 = 0.93; // last stragglers roost long before dawn

const sstep = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

// How much of the colony wants to be on the wing at this hour (0..1). A pure
// function of tod, so a clock jump (setTod, hammock sleep, warp) always has
// one right answer.
function envelope(tod) {
  if (tod < OUT0 || tod >= HOME1) return 0;
  const up = sstep(OUT0, OUT1, tod);
  const thin = 1 - (1 - STRAGGLE) * sstep(THIN0, THIN1, tod);
  const home = 1 - sstep(HOME0, HOME1, tod);
  return up * thin * home;
}

export function buildBats(player, audio, sky) {
  const group = new THREE.Group();
  group.name = 'bats';
  const rand = mulberry32(subSeed('bats'));

  const COUNT = 20 + Math.floor(rand() * 21); // 20-40, the seed decides

  const { geo, mat, folds, foldAttr } = buildBatWings(COUNT, rand);
  const mesh = new THREE.InstancedMesh(geo, mat, COUNT);
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(mesh);

  const L = lagoonInfo();

  // ---- the roost: a notch in the biggest sea cliff, else the deep forest ----
  let roost;
  {
    let bestAz = 0, bestK = -1;
    for (let i = 0; i < 128; i++) {
      const a = (i / 128) * Math.PI * 2;
      const k = coastInfo(a).cliffK;
      if (k > bestK) { bestK = k; bestAz = a; }
    }
    if (bestK > 0.75) {
      // a notch a couple of metres below the brow of the cliff face, hanging
      // just off the rock so the stream pours out over the sea
      const az = bestAz + (rand() - 0.5) * 0.15;
      const c = coastInfo(az);
      const r = shoreRadius(az) - c.riseW * 0.5;
      const x = Math.cos(az) * r, z = Math.sin(az) * r;
      roost = {
        kind: 'cliff notch',
        x: x + Math.cos(az) * 2.0,
        z: z + Math.sin(az) * 2.0,
        y: Math.max(islandHeight(x, z) - 2.2, 4),
        exitYaw: Math.atan2(Math.cos(az), Math.sin(az)), // out over the water
      };
    } else {
      // keep-best hunt for deep forest: high canopy weight, well inland
      let bx = 0, bz = 0, bScore = -Infinity;
      for (let i = 0; i < 220; i++) {
        const a = rand() * Math.PI * 2;
        const rr = Math.sqrt(rand()) * Math.max(shoreRadius(a) - 40, 20);
        const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
        const inland = shoreRadius(Math.atan2(z, x)) - Math.hypot(x, z);
        const s = biomeAt(x, z).w.forest * 2 + Math.min(inland, 90) / 90;
        if (s > bScore) { bScore = s; bx = x; bz = z; }
      }
      // exit toward the pond when there is one, else toward the spawn beach
      const g = primaryGap();
      const tx = L ? L.x : Math.cos(g.center) * shoreRadius(g.center) * 0.6;
      const tz = L ? L.z : Math.sin(g.center) * shoreRadius(g.center) * 0.6;
      roost = {
        kind: 'forest canopy',
        x: bx, z: bz,
        y: islandHeight(bx, bz) + 6.5,
        exitYaw: Math.atan2(tx - bx, tz - bz),
      };
    }
  }

  // ---- the hunting grounds: the pond, the dune grass, the roost's own air ----
  const anchors = [];
  if (L) anchors.push({ x: L.x, z: L.z, r: Math.max(L.rOuter * 1.5, 14), pond: true, worth: 55 });
  {
    const g = primaryGap();
    for (const k of [-0.35, 0.05, 0.4]) {
      const az = g.center + k * g.half;
      const rr = shoreRadius(az) - 14 - rand() * 10;
      anchors.push({ x: Math.cos(az) * rr, z: Math.sin(az) * rr, r: 15, pond: false, worth: 25 });
    }
  }
  anchors.push({ x: roost.x * 0.85, z: roost.z * 0.85, r: 18, pond: false, worth: 8 });

  // Where to hunt next: the pond is worth the flight from anywhere, the
  // dune grass close behind, the roost's own air a fallback — with only a
  // mild distance penalty (the island is one long commute at bat speed)
  // and enough noise that the colony fans out over every beat.
  function pickAnchor(x, z) {
    let best = anchors[0], bestS = -Infinity;
    for (const a of anchors) {
      const s = a.worth - Math.hypot(a.x - x, a.z - z) * 0.08 + Math.random() * 50;
      if (s > bestS) { bestS = s; best = a; }
    }
    return best;
  }

  // ground for the flight floor: terrain, but never under the tide line or
  // the pond surface (a low pass over the water is the whole point)
  function groundAt(x, z) {
    let g = Math.max(islandHeight(x, z), uniforms.uTide.value);
    if (L && Math.hypot(x - L.x, z - L.z) < L.rOuter) g = Math.max(g, L.level);
    return g;
  }

  // ---- the colony ----
  const bats = [];
  for (let i = 0; i < COUNT; i++) {
    // charcoal browns; the tint only warms or grays the painted membrane
    const gr = 0.72 + rand() * 0.3;
    mesh.setColorAt(i, new THREE.Color(gr, gr * (0.88 + rand() * 0.08), gr * 0.82));
    bats.push({
      state: 'roost', // roost | out | home
      x: roost.x, y: roost.y, z: roost.z,
      yaw: roost.exitYaw, tYaw: roost.exitYaw,
      vy: 0, turn: 0,
      speed: 6.2 + rand() * 2.6,
      scale: 0.95 + rand() * 0.5,
      // duty threshold: the envelope crossing these one by one is what makes
      // the exodus a stream and the retreat a thinning-out
      thr: (i + 0.6) / (COUNT + 0.2),
      anchor: anchors[i % anchors.length],
      anchorT: 3 + rand() * 9,
      jinkT: rand() * 0.5,
      bandPh: rand() * Math.PI * 2,
      fold: 1,
    });
    folds[i] = 1;
  }
  mesh.count = COUNT;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(),
    // YXZ: the heading turns about the world's up and the pitch follows it,
    // so a bat still folded into the hang stands on its head rather than
    // lying over on the diagonal
    _e = new THREE.Euler(0, 0, 0, 'YXZ'),
    _v = new THREE.Vector3(), _s = new THREE.Vector3();

  let forceT = 0;   // __beach.bats(): replay the roost-burst right now
  let lastTod = -1;
  let idle = true;  // everyone folded away: skip the whole update by day
  let chitT = 10;

  // Re-roost the colony and stream it back out over the next few seconds,
  // whatever the clock says. Debug hook (__beach.bats()).
  function burst() {
    for (let i = 0; i < COUNT; i++) {
      const b = bats[i];
      b.state = 'roost';
      b.x = roost.x; b.y = roost.y; b.z = roost.z;
      b.vy = 0; b.fold = 1;
      folds[i] = 1;
    }
    forceT = 70; // the stream, a long hawk, then they pour back home
    idle = false;
    return {
      count: COUNT,
      roost: {
        kind: roost.kind,
        x: +roost.x.toFixed(1), y: +roost.y.toFixed(1), z: +roost.z.toFixed(1),
      },
    };
  }

  function update(t, dt) {
    const tod = sky.getTod();
    const storm = uniforms.uStorm.value;
    let env = envelope(tod) * (1 - storm * 0.95); // a squall grounds the hunt
    if (forceT > 0) {
      forceT -= dt;
      // the ramp REPLACES the envelope so the burst streams out one bat
      // after another even at an hour when everyone would already be out
      env = Math.min((70 - forceT) / 12, 1);
    }

    // all home and nothing due: sleep through the day for free
    if (env <= 0 && idle) { lastTod = tod; mesh.visible = false; return; }

    // a clock jump (setTod, hammock sleep, warp) skips the commute — land
    // everyone straight in the state that hour calls for. Wrap-aware, so
    // the natural midnight rollover is not a jump.
    const dTod = Math.abs(tod - lastTod);
    const jumped = lastTod >= 0 && Math.min(dTod, 1 - dTod) > 0.02 && forceT <= 0;
    lastTod = tod;

    let anyVisible = false;
    for (let i = 0; i < COUNT; i++) {
      const b = bats[i];
      // hysteresis keeps a flying bat out a little past its threshold, but
      // a dead envelope grounds everyone — the lowest thresholds would
      // otherwise dip below zero and those bats would never come home
      const duty = env > 0 && env > b.thr - (b.state === 'roost' ? 0 : 0.05);

      if (jumped) {
        if (duty) {
          const a = b.anchor;
          const ang = Math.random() * Math.PI * 2;
          const rr = Math.sqrt(Math.random()) * a.r;
          b.x = a.x + Math.cos(ang) * rr;
          b.z = a.z + Math.sin(ang) * rr;
          b.y = groundAt(b.x, b.z) + 2 + Math.random() * 3;
          b.state = 'out';
          b.fold = 0;
          b.yaw = b.tYaw = Math.random() * Math.PI * 2;
        } else {
          b.state = 'roost';
          b.x = roost.x; b.y = roost.y; b.z = roost.z;
          b.fold = 1;
        }
      }

      if (b.state === 'roost' && duty) {
        // loose the notch: drop out and away, one bat behind another
        b.state = 'out';
        b.x = roost.x + (Math.random() - 0.5) * 0.8;
        b.y = roost.y + (Math.random() - 0.5) * 0.5;
        b.z = roost.z + (Math.random() - 0.5) * 0.8;
        b.yaw = b.tYaw = roost.exitYaw + (Math.random() - 0.5) * 0.7;
        b.vy = -1.2 - Math.random() * 1.6;
        b.anchor = pickAnchor(b.x, b.z);
        b.anchorT = 4 + Math.random() * 8;
        b.jinkT = 0.1;
      } else if (b.state === 'out' && !duty) {
        b.state = 'home';
      }

      if (b.state !== 'roost') {
        if (b.state === 'out') {
          // hawking: hold a steady clip, jink hard and often — visibly not
          // a bird. The jinks command a heading; the fast turn to it is the
          // flicker you see against the sky.
          b.jinkT -= dt;
          if (b.jinkT <= 0) {
            b.jinkT = 0.18 + Math.random() * 0.45;
            b.tYaw += (Math.random() - 0.5) * (Math.random() < 0.22 ? 3.4 : 1.5);
            b.vy += (Math.random() - 0.5) * 4.2;
          }
          // wander between beats: the pond crowd, the dune grass, the roost
          // air. The clock only really runs while hunting ON the beat, so a
          // long commute is committed to, not abandoned halfway across
          const a = b.anchor;
          const dx = a.x - b.x, dz = a.z - b.z;
          const d = Math.hypot(dx, dz);
          b.anchorT -= dt * (d < a.r + 12 ? 1 : 0.1);
          if (b.anchorT <= 0) {
            b.anchor = pickAnchor(b.x, b.z);
            b.anchorT = 10 + Math.random() * 14;
          }
          if (d > a.r) {
            const want = Math.atan2(dx, dz);
            let dy = Math.atan2(Math.sin(want - b.tYaw), Math.cos(want - b.tYaw));
            b.tYaw += dy * Math.min(dt * (0.6 + (d - a.r) * 0.12), 0.5);
          }
          // hunt height: a low bobbing pass over the grass (or the water)
          const g = groundAt(b.x, b.z);
          const wantY = g + 2.4 + Math.sin(t * 0.9 + b.bandPh) * 1.4;
          b.vy += ((wantY - b.y) * 1.5 - b.vy) * Math.min(dt * 2.0, 1);
        } else {
          // home: make straight for the roost and come in level
          const dx = roost.x - b.x, dz = roost.z - b.z;
          const d = Math.hypot(dx, dz);
          const want = Math.atan2(dx, dz);
          let dy = Math.atan2(Math.sin(want - b.tYaw), Math.cos(want - b.tYaw));
          b.tYaw += dy * Math.min(dt * 3.2, 1);
          const wantY = d > 18 ? Math.max(groundAt(b.x, b.z) + 3.2, roost.y) : roost.y;
          b.vy += ((wantY - b.y) * 2.2 - b.vy) * Math.min(dt * 2.5, 1);
          if (d < 2.2 && Math.abs(b.y - roost.y) < 1.6) b.state = 'roost';
        }

        // turn toward the commanded heading at bat rates — the bank rides
        // the turn, so every jink reads as a flick of the wings
        let dyaw = Math.atan2(Math.sin(b.tYaw - b.yaw), Math.cos(b.tYaw - b.yaw));
        const step = Math.min(Math.abs(dyaw), 7.5 * dt) * Math.sign(dyaw);
        b.yaw += step;
        b.turn += (step / Math.max(dt, 1e-4) - b.turn) * Math.min(dt * 5, 1);

        const sp = b.speed * (b.state === 'home' ? 1.15 : 1);
        b.x += Math.sin(b.yaw) * sp * dt;
        b.z += Math.cos(b.yaw) * sp * dt;
        b.y += b.vy * dt;
        const g = groundAt(b.x, b.z);
        if (b.y < g + 1.1) { b.y = g + 1.1; b.vy = Math.abs(b.vy) * 0.5; }
        if (b.y > g + 12) b.vy -= dt * 6;
      }

      // ease the roost fold; a bat scales away into the notch as it wraps up
      b.fold += (((b.state === 'roost') ? 1 : 0) - b.fold) * Math.min(dt * 6, 1);
      folds[i] = b.fold;
      const vis = 1 - b.fold;
      if (vis > 0.01) anyVisible = true;

      const roll = THREE.MathUtils.clamp(b.turn * 0.09, -0.7, 0.7);
      const pitch = THREE.MathUtils.clamp(-Math.atan2(b.vy, b.speed) * 0.6, -0.6, 0.6);
      // the fold also swings the bat head-down: what you catch at the notch
      // is a bat letting go of its grip and rolling out of the hang, not one
      // fading in already flying
      _e.set(
        pitch * (1 - b.fold) + BAT_HANG_PITCH * b.fold,
        b.yaw,
        roll * (1 - b.fold)
      );
      _q.setFromEuler(_e);
      _v.set(b.x, b.y, b.z);
      _s.setScalar(Math.max(b.scale * vis, 0.001));
      _m.compose(_v, _q, _s);
      mesh.setMatrixAt(i, _m);
    }
    foldAttr.needsUpdate = true;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.visible = anyVisible;
    idle = !anyVisible;

    // once in a long while, one of the crowd overhead lets out a tiny
    // chitter — quiet enough that you wonder whether you heard it
    chitT -= dt;
    if (audio && player && chitT <= 0 && anyVisible) {
      chitT = 14 + Math.random() * 22;
      let best = null, bd = 28 * 28;
      for (const b of bats) {
        if (b.state !== 'out') continue;
        const dd = (b.x - player.pos.x) ** 2 + (b.z - player.pos.z) ** 2;
        if (dd < bd) { bd = dd; best = b; }
      }
      if (best) audio.chitter(best.x, best.z);
    }
  }

  return {
    group, update, burst,
    count: COUNT,
    roost: { ...roost },
    colony: bats,
  };
}
