// Bats, the dusk shift between the butterflies and the fireflies. At sunset a
// colony of 20-40 streams out of the CAVE and hawks insects over the pond and
// the dune grass: a steady clip broken by hard random jinks, silhouetted on the
// afterglow. As true night settles the colony thins to a few stragglers, and
// everyone is back hanging from the cave's deepest ceiling long before dawn.
// One instanced mesh, one draw call; the flap lives in the vertex shader
// exactly like the butterfly wings.
//
// By DAY the colony is asleep on its claws, and it is the one thing on this
// island you can walk up to. Get close enough in the dark and the whole roost
// goes off at once: they pour out of the mouth, ring the entrance in a loose
// panicked circuit that keeps clear of you, and will not settle until you have
// left them alone for a while. Then they file back in and hang up again.
//
// Three envelopes decide everything, and they never fight each other:
//   * envelope(tod) — how much of the colony the HOUR wants on the wing
//   * panic         — how much of it a person in the cave has put up
//   * forceT        — the debug burst (__beach.bats())
// The largest wins. Duty is per-bat against its own threshold, so every
// transition is a stream and never a switch.

import * as THREE from 'three';
import { mulberry32, Simplex2 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';
import { uniforms } from '../core/env.js';
import {
  islandHeight, islandHeightRaw, shoreRadius, lagoonInfo, primaryGap, caveInfo, caveRoom,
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

// How long the cave has to be left alone before a panicked colony believes it.
// "Circle around till you clear the area, then get back and sleep" is this
// number: long enough that backing off two steps does not settle them.
const PANIC_HOLD = 7;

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

  // ---- the roost: hanging from the cave's deepest ceiling ----
  // island.js already picked the anchors when it grew the cave (the deepest
  // chamber, back from the arch, well clear of the aven's daylight). The exit
  // heading is out along the entrance corridor, so the stream pours out of the
  // mouth rather than into a wall.
  const CV = caveInfo();
  const roost = {
    kind: `${CV.size} · ${CV.wall}`,
    x: CV.roost[0].x, z: CV.roost[0].z, y: CV.roost[0].y - 0.25,
    // the mouth's own bearing, reversed: out of the hill
    exitYaw: Math.atan2(-CV.mouth.inx, -CV.mouth.inz),
    // where the stream aims once it is clear of the arch
    outX: CV.mouth.x - CV.mouth.inx * 26,
    outZ: CV.mouth.z - CV.mouth.inz * 26,
    outY: CV.mouth.y,
  };
  // one hang point per bat, spread over the anchors the cave handed us, so a
  // sleeping colony is a crowd on the ceiling and not forty bats in one spot
  const hangs = [];
  {
    const room = {};
    // Must match cave.js buildShell's ceiling relief (same seed, same
    // octaves): the DRAWN ceiling rides this bulge above the analytic arch,
    // and a bat hung from the arch itself dangled with daylight over its
    // feet instead of gripping rock.
    const relief = new Simplex2(subSeed('caveNoise'));
    const drawnCeil = (x, z, ceil) => ceil
      + (0.5 + 0.5 * relief.fbm(x * 0.16, z * 0.16, 3)) * 0.42
      + (0.5 + 0.5 * relief.fbm(x * 0.55, z * 0.55, 2)) * 0.16;
    // A roost wants the LOW ceiling, not the high one: bats hang where the
    // rock comes down and the draught does not, and it is also the only way
    // the colony is something you can walk up and look at rather than a row
    // of specks nine metres over your head. Keep-best per bat.
    const WANT = 3.1;
    for (let i = 0; i < COUNT; i++) {
      let best = null, bestS = -Infinity;
      for (let k = 0; k < 14; k++) {
        const a = CV.roost[Math.floor(rand() * CV.roost.length)];
        const ang = rand() * Math.PI * 2;
        const rr = Math.sqrt(rand()) * 4.2;
        const x = a.x + Math.cos(ang) * rr, z = a.z + Math.sin(ang) * rr;
        const r = caveRoom(x, z, room);
        if (!r || r.headroom < 2.3) continue;
        // and never under thin roof: with less than ~2m of rock the shell
        // culls (a collapse trench, open to the sky), and a bat hung there
        // would dangle from mid-air
        if (islandHeightRaw(x, z) < r.ceil + 2.15) continue;
        // and no two of them on the same hook
        let apart = Infinity;
        for (const h of hangs) apart = Math.min(apart, Math.hypot(h.x - x, h.z - z));
        const sc = -Math.abs(r.headroom - WANT) * 1.4 + Math.min(apart, 1.2) * 2;
        if (sc > bestS) { bestS = sc; best = { x, z, y: drawnCeil(x, z, r.ceil) - 0.16 }; }
      }
      // an island whose cave is tight enough to reject everything still gets
      // its colony: they double up on the anchors themselves
      if (!best) {
        const a = CV.roost[i % CV.roost.length];
        const r2 = caveRoom(a.x, a.z, room);
        best = { x: a.x, z: a.z, y: r2 ? drawnCeil(a.x, a.z, r2.ceil) - 0.18 : a.y - 0.2 };
      }
      hangs.push(best);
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

  // ---- the way in and out ----
  // A bat leaving the roost cannot fly at the arch through thirty metres of
  // rock, so it flies the CORRIDOR: the cave's own spine, at mid-height, from
  // the back to the apron and out. Every trip in or out walks this polyline a
  // station at a time, which is both the shortest way through and the way a
  // real bat would take it.
  const path = [];
  {
    const room = {};
    for (let i = 0; i < CV.st.length - 2; i++) {
      const q = CV.st[i];
      const r = caveRoom(q.x, q.z, room);
      const f = r ? r.floor : q.f;
      const head = r ? r.headroom : q.h;
      path.push({ x: q.x, z: q.z, y: f + Math.min(Math.max(head * 0.55, 1.2), 2.6) });
    }
    // and one more, out in the open air past the arch, so the stream clears
    // the entrance before it fans out
    path.unshift({ x: roost.outX, z: roost.outZ, y: roost.outY + 3.5 });
  }
  const LAST = path.length - 1;
  // which station each hang point files back to
  const legOf = (x, z) => {
    let best = LAST, bd = Infinity;
    for (let i = 1; i <= LAST; i++) {
      const d = (path[i].x - x) ** 2 + (path[i].z - z) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  };

  // ---- the colony ----
  const bats = [];
  for (let i = 0; i < COUNT; i++) {
    // charcoal browns; the tint only warms or grays the painted membrane
    const gr = 0.72 + rand() * 0.3;
    mesh.setColorAt(i, new THREE.Color(gr, gr * (0.88 + rand() * 0.08), gr * 0.82));
    const hg = hangs[i];
    bats.push({
      state: 'roost', // roost | exit | out | enter | settle
      hang: hg,
      homeLeg: legOf(hg.x, hg.z),
      leg: 0,
      x: hg.x, y: hg.y, z: hg.z,
      yaw: roost.exitYaw, tYaw: roost.exitYaw,
      vy: 0, turn: 0,
      speed: 6.2 + rand() * 2.6,
      scale: 1.15 + rand() * 0.55,
      // duty threshold: the envelope crossing these one by one is what makes
      // the exodus a stream and the retreat a thinning-out
      thr: (i + 0.6) / (COUNT + 0.2),
      anchor: anchors[i % anchors.length],
      anchorT: 3 + rand() * 9,
      jinkT: rand() * 0.5,
      bandPh: rand() * Math.PI * 2,
      ringPh: (i / COUNT) * Math.PI * 2, // where it sits in the panic circuit
      settleT: 0, brake: 1,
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
  let idle = true;  // everyone folded away and nobody near: skip the update
  let chitT = 10;
  let panic = 0;    // 0 asleep → 1 the whole roost is up
  let clearT = 0;   // seconds the intruder has been gone
  let stormT = 0;   // the wing-roar's own clock

  // Re-roost the colony and stream it back out over the next few seconds,
  // whatever the clock says. Debug hook (__beach.bats()).
  function burst() {
    for (let i = 0; i < COUNT; i++) {
      const b = bats[i];
      b.state = 'roost';
      b.x = b.hang.x; b.y = b.hang.y; b.z = b.hang.z;
      b.vy = 0; b.fold = 1; b.leg = b.homeLeg;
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

  // How much of a fright a person in the cave is giving the colony right now.
  // Only counts from INSIDE: standing on the hill over their heads, or out on
  // the landing, is nothing to a bat.
  const _room = {};
  function intruder() {
    if (!player) return 0;
    const p = player.pos;
    const r = caveRoom(p.x, p.z, _room);
    if (!r || p.y - 1.66 > r.ceil) return 0;
    const d = Math.hypot(p.x - roost.x, p.z - roost.z);
    // The fright trips inside about five metres (where this crosses the 0.35
    // the update wants). Any wider and the colony went off the moment you set
    // foot in the chamber, and the whole point of a sleeping roost is that you
    // get to stand a little way off and look at it first.
    return 1 - sstep(3.0, 6.5, d);
  }

  function update(t, dt) {
    const tod = sky.getTod();
    const storm = uniforms.uStorm.value;
    let env = envelope(tod) * (1 - storm * 0.95); // a squall grounds the hunt

    // ---- the fright ----
    // Rises fast (a roost goes off all at once) and falls only once the cave
    // has been left alone for a good few seconds — "circle around till you
    // clear the area" is exactly this timer.
    const scare = intruder();
    if (scare > 0.35) {
      panic = Math.min(panic + dt * 3.5, 1);
      clearT = 0;
    } else {
      clearT += dt;
      if (clearT > PANIC_HOLD) panic = Math.max(panic - dt * 0.5, 0);
    }
    const panicking = panic > 0.02 && env < 0.5;

    if (forceT > 0) {
      forceT -= dt;
      // the ramp REPLACES the envelope so the burst streams out one bat
      // after another even at an hour when everyone would already be out
      env = Math.min((70 - forceT) / 12, 1);
    }
    // the hour and the fright do not fight: whichever wants more bats up, wins
    const call = Math.max(env, panic);

    // all home, nobody near, and nothing due: sleep through the day for free
    const near = !player || Math.hypot(player.pos.x - CV.x, player.pos.z - CV.z) < CV.rad + 34;
    if (call <= 0 && idle && !near) { lastTod = tod; mesh.visible = false; return; }

    // a clock jump (setTod, hammock sleep, warp) skips the commute — land
    // everyone straight in the state that hour calls for. Wrap-aware, so
    // the natural midnight rollover is not a jump.
    const dTod = Math.abs(tod - lastTod);
    const jumped = lastTod >= 0 && Math.min(dTod, 1 - dTod) > 0.02 && forceT <= 0;
    lastTod = tod;

    let anyVisible = false;
    let flying = 0;
    for (let i = 0; i < COUNT; i++) {
      const b = bats[i];
      // hysteresis keeps a flying bat out a little past its threshold, but
      // a dead call grounds everyone — the lowest thresholds would
      // otherwise dip below zero and those bats would never come home
      const duty = call > 0 && call > b.thr - (b.state === 'roost' ? 0 : 0.05);

      if (jumped) {
        if (duty && !panicking) {
          const a = b.anchor;
          const ang = Math.random() * Math.PI * 2;
          const rr = Math.sqrt(Math.random()) * a.r;
          b.x = a.x + Math.cos(ang) * rr;
          b.z = a.z + Math.sin(ang) * rr;
          b.y = groundAt(b.x, b.z) + 2 + Math.random() * 3;
          b.state = 'out';
          b.fold = 0;
          b.yaw = b.tYaw = Math.random() * Math.PI * 2;
        } else if (!duty) {
          b.state = 'roost';
          b.x = b.hang.x; b.y = b.hang.y; b.z = b.hang.z;
          b.leg = b.homeLeg;
          b.fold = 1;
        }
      }

      if (b.state === 'roost' && duty) {
        // let go of the ceiling and drop into the corridor, one behind another
        b.state = 'exit';
        b.leg = b.homeLeg;
        b.vy = -1.2 - Math.random() * 1.0;
        b.jinkT = 0.1;
      } else if ((b.state === 'out' || b.state === 'exit') && !duty) {
        b.state = b.state === 'exit' ? 'settle' : 'enter';
        if (b.state === 'settle') { b.leg = b.homeLeg; b.settleT = 0; b.brake = 1; }
        else b.leg = 0;
      }

      if (b.state !== 'roost') {
        if (b.state === 'exit' || b.state === 'enter') {
          // walking the corridor: aim at the next station, and step the leg on
          // once it is reached. The path is inside the void by construction, so
          // nothing in here consults the ground.
          const wp = path[b.leg];
          const dx = wp.x - b.x, dz = wp.z - b.z;
          const d = Math.hypot(dx, dz);
          const want = Math.atan2(dx, dz);
          const dy = Math.atan2(Math.sin(want - b.tYaw), Math.cos(want - b.tYaw));
          b.tYaw += dy * Math.min(dt * 5.5, 1);
          b.vy += ((wp.y - b.y) * 3.0 - b.vy) * Math.min(dt * 4, 1);
          if (d < 2.4) {
            if (b.state === 'exit') {
              if (b.leg <= 0) { b.state = 'out'; b.anchor = pickAnchor(b.x, b.z); b.anchorT = 4 + Math.random() * 8; }
              else b.leg--;
            } else if (b.leg >= b.homeLeg) { b.state = 'settle'; b.settleT = 0; b.brake = 1; }
            else b.leg++;
          }
        } else if (b.state === 'settle') {
          // The last few metres to its own patch of ceiling. A bat coming in
          // at hunting speed cannot hit a target the size of its own wingspan,
          // so it brakes on the approach — and the timer is the guarantee: a
          // bat that has been trying for four seconds is put on its hook,
          // because a colony that never lands is a colony that never sleeps.
          const dx = b.hang.x - b.x, dz = b.hang.z - b.z;
          const d = Math.hypot(dx, dz);
          const want = Math.atan2(dx, dz);
          const dy = Math.atan2(Math.sin(want - b.tYaw), Math.cos(want - b.tYaw));
          b.tYaw += dy * Math.min(dt * 6, 1);
          b.vy += ((b.hang.y - b.y) * 3.2 - b.vy) * Math.min(dt * 4, 1);
          b.brake = Math.min(Math.max(d / 5, 0.10), 1);
          b.settleT += dt;
          if ((d < 1.1 && Math.abs(b.y - b.hang.y) < 0.9) || b.settleT > 4) {
            b.state = 'roost';
            b.x = b.hang.x; b.y = b.hang.y; b.z = b.hang.z;
            b.vy = 0;
          }
        } else if (panicking) {
          // The panic circuit: a loose ring outside the mouth that every bat
          // rides at its own place on the wheel, deliberately kept clear of
          // whoever put them up. This is what "circle around" looks like.
          const ph = b.ringPh + t * 0.55;
          let cx = roost.outX + Math.cos(ph) * (14 + Math.sin(t * 0.7 + b.ringPh) * 4);
          let cz = roost.outZ + Math.sin(ph) * (14 + Math.cos(t * 0.6 + b.ringPh) * 4);
          if (player) {
            const px = cx - player.pos.x, pz = cz - player.pos.z;
            const pd = Math.hypot(px, pz);
            if (pd < 11) { cx += (px / (pd || 1)) * (11 - pd); cz += (pz / (pd || 1)) * (11 - pd); }
          }
          const want = Math.atan2(cx - b.x, cz - b.z);
          const dy = Math.atan2(Math.sin(want - b.tYaw), Math.cos(want - b.tYaw));
          b.tYaw += dy * Math.min(dt * 3.2, 1);
          // and they jink harder than they ever do hunting
          b.jinkT -= dt;
          if (b.jinkT <= 0) {
            b.jinkT = 0.10 + Math.random() * 0.22;
            b.tYaw += (Math.random() - 0.5) * 2.2;
            b.vy += (Math.random() - 0.5) * 5.5;
          }
          const g = groundAt(b.x, b.z);
          const wantY = Math.max(g + 4, roost.outY + 4) + Math.sin(t * 1.3 + b.bandPh) * 2.5;
          b.vy += ((wantY - b.y) * 1.8 - b.vy) * Math.min(dt * 2.4, 1);
        } else {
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
        }

        // turn toward the commanded heading at bat rates — the bank rides
        // the turn, so every jink reads as a flick of the wings
        let dyaw = Math.atan2(Math.sin(b.tYaw - b.yaw), Math.cos(b.tYaw - b.yaw));
        const step = Math.min(Math.abs(dyaw), 7.5 * dt) * Math.sign(dyaw);
        b.yaw += step;
        b.turn += (step / Math.max(dt, 1e-4) - b.turn) * Math.min(dt * 5, 1);

        const sp = b.speed
          * (b.state === 'enter' ? 1.15 : 1)
          * (panicking && b.state === 'out' ? 1.35 : 1)
          * (b.state === 'settle' ? b.brake : 1);
        b.x += Math.sin(b.yaw) * sp * dt;
        b.z += Math.cos(b.yaw) * sp * dt;
        b.y += b.vy * dt;
        // the ground only exists for bats out in the open: inside the cave the
        // corridor's own waypoints keep them off both floor and ceiling
        if (b.state === 'out') {
          const g = groundAt(b.x, b.z);
          if (b.y < g + 1.1) { b.y = g + 1.1; b.vy = Math.abs(b.vy) * 0.5; }
          if (b.y > g + 12) b.vy -= dt * 6;
        }
        flying++;
      }

      // ease the roost fold; a bat scales away into the notch as it wraps up
      b.fold += (((b.state === 'roost') ? 1 : 0) - b.fold) * Math.min(dt * 6, 1);
      folds[i] = b.fold;
      // a hanging bat is not invisible any more — the roost is a thing you can
      // walk in and look at — so only the fold's own scale-away is left here.
      // Hanging, it also wears a readability boost: a wrapped bat really is a
      // quarter of its flight silhouette, and at true scale the whole colony
      // read as specks of dirt on the ceiling. The hang point sits 16cm under
      // the analytic ceiling and the drawn rock only bulges UP from there, so
      // the bigger bundle keeps its feet on the rock instead of in it.
      const vis = b.state === 'roost' ? 1.45 : Math.max(1 - b.fold, 0.35);
      anyVisible = true;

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
    idle = flying === 0;

    // ---- the noise of it ----
    // A roost going off is a ROAR of wings, close and dry and completely
    // unlike the one chitter you half-hear at dusk. Both come out of the same
    // colony, so they are pitched against each other here: while the panic is
    // up the chitters come thick and fast, and the storm rides the fraction of
    // the colony actually on the wing.
    if (audio && player) {
      if (panicking && flying > 0) {
        stormT -= dt;
        if (stormT <= 0) {
          stormT = 0.32 + Math.random() * 0.22;
          audio.wingStorm(roost.outX, roost.outZ, Math.min(flying / COUNT, 1) * panic);
        }
      }
      chitT -= dt;
      if (chitT <= 0 && anyVisible) {
        chitT = panicking ? 0.25 + Math.random() * 0.5 : 14 + Math.random() * 22;
        let best = null, bd = (panicking ? 60 : 28) ** 2;
        for (const b of bats) {
          if (b.state === 'roost') continue;
          const dd = (b.x - player.pos.x) ** 2 + (b.z - player.pos.z) ** 2;
          if (dd < bd) { bd = dd; best = b; }
        }
        if (best) audio.chitter(best.x, best.z);
      }
    }
  }

  return {
    group, update, burst,
    count: COUNT,
    roost: { ...roost },
    colony: bats,
    // how far up the colony's fright is (0 asleep, 1 the whole roost on the
    // wing) — the debug hook reads it, and so does anything that wants to know
    // whether the cave is currently a quiet place
    panic: () => panic,
  };
}
