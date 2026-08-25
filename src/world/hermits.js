// Hermit crabs on the drift line. Each one wears a real shell — the same
// spiral geometry, material and tint palette the beach scatter litters the
// wrack with — and its whole behaviour hangs off that borrowed armour:
//
//   * it ambles the drift line far slower than a ghost crab, because it is
//     carrying a house;
//   * when you get close it TUCKS. Legs, claws and body fold away, the
//     shell beds into the sand, rocks, and goes dead still. At that point
//     it is indistinguishable from the shells around it. The tell is that
//     it gets up again once you step back;
//   * and on a seeded schedule a larger empty shell washes up near one of
//     them. The hermit goes over, circles it, taps it, tries the opening,
//     backs off a pace, and then moves house: a hurried, naked,
//     abdomen-out dash between the two shells. The shell it walked out of
//     stays where it dropped it, bedded and laid on its side and tinted
//     from the drift palette: from then on it is just another beach shell.
//
// Structure follows crabs.js: seeded homes on sandy bearings, a per-crab
// rand stream, a state machine ticked from main.js. Everything seeded is
// drawn from subSeed('hermit*') sub-streams, so the island is untouched.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { uniforms } from '../core/env.js';
import { islandHeight, shoreRadius, beachAz, isSandyShore } from './island.js';
import { runupNow, angFall, ZONES, AMBIENT } from './swash.js';
import { subSeed } from '../core/seed.js';
import {
  buildHermitAssets, buildHermit, shellExtentY, HERMIT_SHELL_TINTS,
} from '../creatures/hermit.js';

const LOOSE_MAX = 12;        // slots in the loose-shell instance buffer
const TUCK_IN = 1.9;         // how close you have to get
const TUCK_OUT = 2.8;        // and how far back off before it trusts you
const TRUST_SECS = 1.4;      // ...for this long
const DRIFT = [0.12, 0.58];  // the wrack band, measured above the peak run-up
const SHELL_CAP = 0.19;      // no shell on this beach is roomier than this
// The move itself, paced to be watchable. A real hermit flips between two
// shells held aperture to aperture and it is over in a blink; here it
// backs off a clear pace, hesitates once it is out, crosses at three
// times its walking speed, and fumbles itself into the new whorl.
const BRACE = 1.15;          // how far it backs off before stepping out, in m
const BRACE_WALK = 0.4;      // and how fast it backs off
const BARE_PAUSE = 0.5;      // the beat of hesitation once it is out
const NAKED_RUN = 0.62;      // and how fast it crosses, bare, in m/s
const WRIGGLE = 0.7;         // working the abdomen into the new whorl
// How much of a loose shell's height beds into the sand. A shell that has
// been lying there settles; one the last tide delivered sits proud.
const SINK_SETTLED = 0.2;
const SINK_FRESH = 0.1;

// The highest the surge ever reaches on a bearing. swashShape tops out at
// 1, so the peak is just the tallest channel there — no sweep over time
// needed. This is the line the wrack piles on, and the reason the drift
// line is where it is: above the swash, below the dune.
function runupPeak(az) {
  let m = AMBIENT.height;
  for (const z of ZONES) m = Math.max(m, z.height * angFall(az, z.az, z.width));
  return m;
}

// A point on the drift line near an azimuth: clear of the run-up, still
// down among the wrack. The band is measured above the live water, so the
// whole population migrates up and down the beach with the tide.
function driftPoint(homeAz, spread, rand, hMin = DRIFT[0], hMax = DRIFT[1], overRunup = true) {
  const tide = uniforms.uTide.value;
  for (let tries = 0; tries < 14; tries++) {
    const az = homeAz + (rand() - 0.5) * spread;
    if (!isSandyShore(az)) continue;
    const floor = overRunup ? runupPeak(az) : 0;
    for (let r = shoreRadius(az) + 1; r > shoreRadius(az) - 16; r -= 0.5) {
      const x = Math.cos(az) * r, z = Math.sin(az) * r;
      const h = islandHeight(x, z);
      if (h < 0.1) continue;
      const rel = h - tide - floor;
      if (rel >= hMin && rel <= hMax) return { x, z, h };
    }
  }
  return null;
}

export function buildHermits(player, footprints) {
  const group = new THREE.Group();
  group.name = 'hermits';

  const assets = buildHermitAssets();

  // ---- the loose shells: everything on the sand that nobody is wearing.
  // One instanced mesh, using the drift line's own geometry, material and
  // tint palette and laid on its side the same way, so an abandoned shell
  // IS a beach shell. The one thing it does not copy is placeShells' own
  // bedding: that sinks a shell by a fraction of its SIZE measured from
  // the geometry origin, and since the spiral is authored around its
  // aperture rather than its centre, most of the coil ends up underground
  // (about three quarters of it, and worse the bigger the shell). These
  // bed by their measured underside instead, so you can see them.
  const loose = new THREE.InstancedMesh(assets.shellGeo, assets.shellMat, LOOSE_MAX);
  loose.name = 'hermitShells';
  loose.castShadow = true;
  loose.receiveShadow = true;
  loose.count = 0;
  loose.frustumCulled = false;
  group.add(loose);
  const looseList = []; // { x, z, h, size, tint, pitch, yaw, roll, offer, age }
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(),
    _e = new THREE.Euler(), _v = new THREE.Vector3(), _sc = new THREE.Vector3();
  const GONE = -9999;

  function writeLoose(i) {
    const s = looseList[i];
    _e.set(s.pitch, s.yaw, s.roll);
    _q.setFromEuler(_e);
    // bed it by its measured underside, not by its origin: the spiral is
    // authored around its aperture, so dropping one at h - size * k sinks
    // most of the coil out of sight (and the bigger the shell, the more
    // of it goes under)
    _v.set(s.x, s.h - s.sink - s.lo, s.z);
    _sc.setScalar(s.size / 0.5);
    _m.compose(_v, _q, _sc);
    loose.setMatrixAt(i, _m);
    loose.setColorAt(i, s.tint);
    loose.instanceMatrix.needsUpdate = true;
    if (loose.instanceColor) loose.instanceColor.needsUpdate = true;
  }

  // Work out how this one lies before it goes in the buffer.
  function bed(rec) {
    const k = rec.size / 0.5;
    const ext = shellExtentY(assets.shellGeo, _e.set(rec.pitch, rec.yaw, rec.roll));
    rec.lo = ext.lo * k;
    rec.sink = ext.height * k * (rec.offer ? SINK_FRESH : SINK_SETTLED);
    return rec;
  }

  function addLoose(rec) {
    bed(rec);
    // reuse a vacated slot first, then grow, then tidy the oldest shell
    // nobody is walking toward
    let slot = looseList.findIndex((s) => s.h === GONE);
    if (slot < 0) slot = looseList.length;
    if (slot >= LOOSE_MAX) {
      let age = Infinity;
      slot = 0;
      for (let i = 0; i < looseList.length; i++) {
        if (!looseList[i].offer && looseList[i].age < age) { age = looseList[i].age; slot = i; }
      }
    }
    looseList[slot] = rec;
    loose.count = Math.max(loose.count, slot + 1);
    writeLoose(slot);
    return looseList[slot];
  }

  // Vacate a slot without moving the array around: live records keep their
  // index, so a hermit walking toward one never loses track of it.
  function clearLoose(rec) {
    const i = looseList.indexOf(rec);
    if (i < 0) return;
    looseList[i] = {
      x: 0, z: 0, h: GONE, size: 0.0001, tint: rec.tint,
      pitch: 0, yaw: 0, roll: 0, offer: false, age: -1, lo: 0, sink: 0,
    };
    writeLoose(i);
  }

  // ---- the population ---------------------------------------------------
  const tintRand = mulberry32(subSeed('hermitTints'));
  const nRand = mulberry32(subSeed('hermitCount'));
  const n = 1 + (nRand() < 0.66 ? 1 : 0) + (nRand() < 0.4 ? 1 : 0);
  const azs = [];
  for (let i = 0; i < n; i++) {
    azs.push(beachAz(nRand, { avoid: azs.slice(), sep: 0.5, margin: 0.14 }));
  }

  const hermits = [];
  for (let i = 0; i < n; i++) {
    const rand = mulberry32(subSeed('hermit' + i));
    // red-legged, as land hermits are, with the seed choosing how rusty
    const tint = new THREE.Color().setHSL(
      0.02 + tintRand() * 0.035, 0.42 + tintRand() * 0.24, 0.44 + tintRand() * 0.12);
    const shellTint = HERMIT_SHELL_TINTS[Math.floor(tintRand() * HERMIT_SHELL_TINTS.length)];
    const size = 0.105 + rand() * 0.032;
    const parts = buildHermit(assets, tint, shellTint, size);
    const az = azs[i];
    const fbR = shoreRadius(az) - 4;
    const start = driftPoint(az, 0.08, rand) || {
      x: Math.cos(az) * fbR, z: Math.sin(az) * fbR,
      h: islandHeight(Math.cos(az) * fbR, Math.sin(az) * fbR),
    };
    parts.group.position.set(start.x, start.h + 0.03, start.z);
    group.add(parts.group);
    hermits.push({
      ...parts,
      rand,
      homeAz: az,
      pos: new THREE.Vector2(start.x, start.z),
      h: start.h,
      dir: new THREE.Vector2(0, 1),
      speed: 0,
      walkSpeed: 0.17 + rand() * 0.08,
      shellTint: shellTint.clone(),
      size,
      state: 'pause',
      timer: 1 + rand() * 3,
      yaw: rand() * Math.PI * 2,
      gait: 0,
      stride: 0,
      tuckK: 0,
      trust: 9,                    // nobody is near at build time
      rock: 0,
      rockPh: rand() * 6,
      lie: (rand() - 0.5) * 0.5,   // how this one's shell settles when it hides
      offer: null,                 // the shell it is moving toward
      brace: null,                 // where it stands to step out of the old one
      insT: 0,
      nakT: 0,
      wriggle: 0,
      orbit: 0,
      tap: 0,
      probe: 0,
      stepped: false,
      trailAcc: 0,
      trailSide: 0,
    });
  }

  // ---- the swap schedule ------------------------------------------------
  // Seeded: when the sea delivers the next upgrade, and to whom.
  const swapRand = mulberry32(subSeed('hermitSwap'));
  let nextSwap = 100 + swapRand() * 150;
  let clock = 0;

  function faceTarget(hc, tx, tz, speed) {
    hc.dir.set(tx - hc.pos.x, tz - hc.pos.y);
    if (hc.dir.lengthSq() > 1e-8) hc.dir.normalize();
    hc.speed = speed;
  }

  const claimed = (rec) => hermits.some((c) => c.offer === rec);
  // a hermit already in the roomiest shell the beach has to offer has
  // nothing to gain, and the sea stops bothering it
  const canOffer = (hc) => hc && !hc.offer && hc.size * 1.18 <= SHELL_CAP;

  // Wash a bigger empty shell up on the drift line near one hermit. The
  // schedule picks who; the console hook passes whoever you are standing
  // next to and asks for it close by.
  function offerShell(hc, minD = 2.4, maxD = 6) {
    if (!canOffer(hc)) return null;
    const R = Math.max(shoreRadius(hc.homeAz), 1);
    const side = swapRand() < 0.5 ? 1 : -1;
    const here = Math.atan2(hc.pos.y, hc.pos.x);
    let p = null;
    for (let k = 0; k < 6 && !p; k++) {
      const d = minD + (maxD - minD) * (k / 5);
      p = driftPoint(here + (side * d) / R, 0.02, swapRand);
    }
    if (!p) return null;
    const rec = addLoose({
      x: p.x, z: p.z, h: p.h,
      // strictly roomier than the one it is in: that is why it bothers
      size: Math.min(hc.size * (1.22 + swapRand() * 0.2), SHELL_CAP),
      tint: HERMIT_SHELL_TINTS[Math.floor(swapRand() * HERMIT_SHELL_TINTS.length)].clone(),
      pitch: Math.PI / 2 + (swapRand() - 0.5) * 0.5,
      yaw: swapRand() * Math.PI * 2,
      roll: (swapRand() - 0.5) * 0.3,
      offer: true,
      age: clock,
    });
    hc.offer = rec;
    if (hc.state !== 'tuck') { hc.state = 'seek'; hc.timer = 45; }
    return rec;
  }

  // Step out. The old shell drops where it stands and becomes scenery.
  function beginNaked(hc) {
    addLoose({
      x: hc.pos.x, z: hc.pos.y, h: hc.h,
      size: hc.size,
      tint: hc.shellTint.clone(),
      pitch: Math.PI / 2 + hc.lie * 0.6,
      yaw: hc.yaw + 0.4,
      roll: hc.lie * 0.5,
      offer: false,
      age: clock,
    });
    hc.shell.visible = false;
    hc.abdomen.visible = true;
    hc.brace = null;
    hc.state = 'naked';
    hc.nakT = 0;
    hc.wriggle = 0;
    hc.timer = 9;
  }

  function moveIn(hc) {
    const o = hc.offer;
    if (o) {
      hc.size = o.size;
      hc.shellTint.copy(o.tint);
      hc.setShell(o.tint, o.size);
      clearLoose(o);
    }
    hc.shell.visible = true;
    hc.abdomen.visible = false;
    hc.offer = null;
    hc.state = 'settle';
    hc.timer = 1.4;
    hc.rock = 0.75;   // a couple of shrugs to seat it
  }

  function giveUp(hc) {
    hc.offer = null;
    hc.brace = null;
    hc.state = 'pause';
    hc.timer = 1.5;
  }

  function update(t, dt) {
    clock += dt;
    const tide = uniforms.uTide.value;

    // the sea delivers on its own schedule
    if (clock > nextSwap) {
      nextSwap = clock + 260 + swapRand() * 300;
      const able = hermits.filter(canOffer);
      if (able.length) offerShell(able[Math.floor(swapRand() * able.length)]);
    }

    for (const hc of hermits) {
      const az = Math.atan2(hc.pos.y, hc.pos.x);
      const pd = Math.hypot(player.pos.x - hc.pos.x, player.pos.z - hc.pos.y);
      const naked = hc.state === 'naked';
      hc.timer -= dt;
      if (hc.state !== 'inspect') { hc.tap = 0; hc.probe = 0; }

      // ---- withdraw / come back out
      // A shell has nowhere to hide, so a naked hermit only runs faster.
      if (!naked) {
        if (pd < TUCK_IN) hc.trust = 0;
        else if (pd > TUCK_OUT) hc.trust += dt;
        const wantTuck = hc.trust < TRUST_SECS;
        if (wantTuck && hc.state !== 'tuck') {
          hc.state = 'tuck';
          hc.speed = 0;
          hc.rock = 1;              // the shell drops and wobbles
          hc.rockPh = 0;
        } else if (!wantTuck && hc.state === 'tuck') {
          // pick the story back up where it left off
          hc.state = hc.offer ? 'seek' : 'pause';
          hc.timer = hc.offer ? 45 : 0.5 + hc.rand() * 1.2;
          hc.insT = 0;
        }
      }
      hc.tuckK += ((hc.state === 'tuck' ? 1 : 0) - hc.tuckK) * Math.min(dt * 3.4, 1);

      // ---- an incoming surge outranks everything but hiding
      const runup = Math.max(runupNow(az, t), runupNow(az, t + 1.2));
      if (hc.state !== 'tuck' && !naked && hc.h - tide < runup + 0.03) {
        const up = driftPoint(az, 0.05, hc.rand, runup + 0.25, runup + 0.95, false);
        if (up) faceTarget(hc, up.x, up.z, 0.42);
        else { hc.dir.set(-Math.cos(az), -Math.sin(az)); hc.speed = 0.42; }
        hc.state = 'climb';
        hc.timer = 3;
      }

      // ---- the story
      if (hc.state === 'seek') {
        const o = hc.offer;
        if (!o || o.h === GONE) giveUp(hc);
        else {
          const ring = 0.16 + o.size;
          if (Math.hypot(o.x - hc.pos.x, o.z - hc.pos.y) > ring) {
            faceTarget(hc, o.x, o.z, hc.walkSpeed * 1.5);
          } else {
            hc.state = 'inspect';
            hc.insT = 0;
            hc.orbit = Math.atan2(hc.pos.y - o.z, hc.pos.x - o.x);
            hc.speed = 0;
          }
          if (hc.timer <= 0) giveUp(hc);
        }
      } else if (hc.state === 'inspect') {
        const o = hc.offer;
        hc.insT += dt;
        const ring = 0.15 + o.size;
        if (hc.insT < 2.8) {
          // circle it, always facing in
          hc.orbit += dt * 1.05;
          const tx = o.x + Math.cos(hc.orbit) * ring, tz = o.z + Math.sin(hc.orbit) * ring;
          hc.pos.set(tx, tz);
          hc.h = islandHeight(tx, tz);
          hc.dir.set(o.x - tx, o.z - tz).normalize();
          hc.speed = 0.2;      // for the gait only: the orbit already moved it
          hc.stepped = true;
        } else if (hc.insT < 4.0) {
          // stop at the aperture and knock on it, twice
          hc.speed = 0;
          hc.tap = Math.max(0, Math.sin((hc.insT - 2.8) * 5.6));
        } else if (hc.insT < 5.3) {
          // try the opening: lean in over the mouth, antennae all over it
          hc.speed = 0;
          hc.probe = Math.min((hc.insT - 4.0) * 1.4, 1);
        } else {
          // sold. back off a pace, turn round, and get ready to bolt
          const d = Math.hypot(hc.pos.x - o.x, hc.pos.y - o.z) || 1;
          hc.brace = {
            x: o.x + ((hc.pos.x - o.x) / d) * BRACE,
            z: o.z + ((hc.pos.y - o.z) / d) * BRACE,
          };
          hc.state = 'back';
          hc.timer = 5;
        }
      } else if (hc.state === 'back') {
        const b = hc.brace;
        if (!b) beginNaked(hc);
        else if (Math.hypot(b.x - hc.pos.x, b.z - hc.pos.y) < 0.07 || hc.timer <= 0) {
          beginNaked(hc);
        } else faceTarget(hc, b.x, b.z, BRACE_WALK);
      } else if (naked) {
        const o = hc.offer;
        hc.nakT += dt;
        if (!o || o.h === GONE) moveIn(hc);
        else if (hc.nakT < BARE_PAUSE) {
          // out of its shell on open sand, and it plainly knows it: one
          // beat hunched over its own bare abdomen before it commits
          hc.speed = 0;
        } else if (hc.wriggle > 0) {
          // arrived: working the abdomen down into the new whorl
          hc.speed = 0;
          hc.wriggle -= dt;
          if (hc.wriggle <= 0) moveIn(hc);
        } else {
          // the crossing, at three times its walking speed
          faceTarget(hc, o.x, o.z, pd < 3 ? NAKED_RUN * 1.3 : NAKED_RUN);
          if (Math.hypot(o.x - hc.pos.x, o.z - hc.pos.y) < 0.1 || hc.timer <= 0) {
            hc.speed = 0;
            hc.wriggle = WRIGGLE;
          }
        }
      } else if (hc.state === 'settle') {
        hc.speed = 0;
        if (hc.timer <= 0) { hc.state = 'pause'; hc.timer = 0.4; }
      } else if (hc.state !== 'tuck' && hc.timer <= 0) {
        if (hc.state === 'walk' || hc.state === 'climb') {
          hc.state = 'pause';
          hc.speed = 0;
          hc.timer = 1.4 + hc.rand() * 3.4;   // hermits loiter
        } else {
          const p = driftPoint(hc.homeAz, 0.11, hc.rand);
          if (p) {
            faceTarget(hc, p.x, p.z, hc.walkSpeed);
            hc.state = 'walk';
            hc.timer = 2 + hc.rand() * 3;
          } else hc.timer = 1.2;
        }
      }

      // Back on its feet with an errand outstanding? Pick it up again — a
      // surge or a scare interrupts the story, it does not end it. Failing
      // that, look around: a spare house may have been dropped in its lap.
      if (hc.state === 'walk' || hc.state === 'pause') {
        if (hc.offer && hc.offer.h !== GONE) { hc.state = 'seek'; hc.timer = 45; }
        else {
          hc.offer = null;
          for (const s of looseList) {
            if (!s.offer || s.size <= hc.size * 1.05 || claimed(s)) continue;
            if (Math.hypot(s.x - hc.pos.x, s.z - hc.pos.y) < 7) {
              hc.offer = s; hc.state = 'seek'; hc.timer = 45; break;
            }
          }
        }
      }

      // ---- integrate, staying on the beach band (a tucked shell never moves)
      if (hc.speed > 0 && hc.state !== 'tuck' && !hc.stepped) {
        const nx = hc.pos.x + hc.dir.x * hc.speed * dt;
        const nz = hc.pos.y + hc.dir.y * hc.speed * dt;
        const nh = islandHeight(nx, nz);
        const rel = nh - tide, cur = hc.h - tide;
        const escaping = (cur <= 0.02 && rel > cur) || (cur >= 1.6 && rel < cur);
        if ((rel > 0.02 && rel < 1.6) || escaping) {
          hc.pos.set(nx, nz);
          hc.h = nh;
          // a hermit drags: one small print, and more of them when it runs
          hc.trailAcc += hc.speed * dt;
          if (footprints && hc.trailAcc > (naked ? 0.1 : 0.2)) {
            hc.trailAcc = 0;
            hc.trailSide = 1 - hc.trailSide;
            footprints.stamp(nx, nz, nh, hc.dir.x, hc.dir.y, hc.trailSide, 1, naked ? 0.4 : 0.55);
          }
        } else if (naked) {
          moveIn(hc);                  // cannot reach it: squeeze in from here
        } else if (hc.state === 'back') {
          beginNaked(hc);              // no room to back off: go from here
        } else if (hc.state === 'seek') {
          giveUp(hc);                  // the sea put it somewhere it cannot go
        } else {
          hc.timer = 0;                // off the band — pick a new plan
        }
      }
      hc.stepped = false;

      // ---- facing: hermits walk forward, unlike their ghost cousins
      if (hc.speed > 0.01 && hc.state !== 'tuck') {
        const want = Math.atan2(hc.dir.x, hc.dir.y);
        let d = want - hc.yaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        hc.yaw += d * Math.min(dt * (naked ? 8 : 4), 1);
      }

      // ---- gait
      const moving = hc.speed > 0.01 && hc.tuckK < 0.5 ? 1 : 0;
      hc.gait += dt * (6 + hc.speed * 30) * moving;
      hc.stride = THREE.MathUtils.lerp(hc.stride, moving, dt * 5);
      const out = 1 - THREE.MathUtils.smoothstep(hc.tuckK, 0.05, 0.92);
      const jitter = naked && hc.speed < 0.01 ? Math.abs(Math.sin(t * 11)) * 0.05 : 0;
      hc.poseLegs(hc.gait, 0.30 * hc.stride + 0.04 + jitter, out);

      // claws: held out front, pressed onto the shell to knock, and thrown
      // across the mouth as it withdraws (the big claw is the door)
      for (let i = 0; i < hc.claws.length; i++) {
        const pv = hc.claws[i];
        const rest = pv.userData.rest;
        const knock = i === 0 ? hc.tap : 0;   // it knocks with the big one
        const tx = rest.x + knock * 0.44 + hc.probe * 0.26 - hc.tuckK * 0.8;
        const ty = rest.y * (1 - knock * 0.45 - hc.probe * 0.3);
        pv.rotation.x = THREE.MathUtils.lerp(pv.rotation.x, tx, Math.min(dt * 9, 1));
        pv.rotation.y = THREE.MathUtils.lerp(pv.rotation.y, ty, Math.min(dt * 9, 1));
        pv.scale.setScalar(Math.max(1 - THREE.MathUtils.smoothstep(hc.tuckK, 0.25, 0.95), 0.001));
        pv.visible = hc.tuckK < 0.98;
      }
      // head, eyes and antennae go in together: nothing is ever left
      // floating over a shell that is supposed to look empty
      hc.head.scale.setScalar(1 - 0.55 * hc.tuckK);
      hc.head.position.set(0, 0.016 - 0.006 * hc.tuckK, -0.032 * hc.tuckK);
      hc.head.visible = hc.tuckK < 0.98;
      for (const a of hc.antennae) {
        const sweep = hc.probe ? 3.2 : 1.1;
        a.pivot.rotation.x = -0.1 + Math.sin(t * sweep + a.side) * 0.16 - hc.probe * 0.34;
        a.pivot.rotation.y = Math.sin(t * sweep * 0.7 + a.side * 2) * 0.22;
        a.pivot.scale.setScalar(Math.max(1 - hc.tuckK * 1.25, 0.001));
      }
      // the bare abdomen trails back and flexes with the scramble, and
      // shivers while it stands there with nothing over it
      const bare = naked
        ? (hc.speed > 0.01 ? Math.sin(hc.gait * 0.5) * 0.09 : Math.sin(t * 9) * 0.05)
        : 0;
      hc.abdomen.rotation.x = naked ? -0.04 + bare : 0;

      // ---- the shell: a settled one beds into the sand and rocks itself out
      hc.rock *= Math.exp(-dt * 2.3);
      hc.rockPh += dt * 10.5;
      const wob = Math.sin(hc.rockPh) * hc.rock;
      // Walking, the legs stand on the sand and the shell's underside just
      // clears it. Hidden, the whole thing settles until the shell is
      // bedded the way a loose one on the beach is, measured off the coil
      // rather than off the crab so it holds at any shell size.
      const drop = hc.tuckK
        * (0.03 + hc.shellHeight() * SINK_SETTLED + hc.shellFloor());
      hc.group.position.set(
        hc.pos.x,
        hc.h + 0.03 - drop + Math.abs(Math.sin(hc.gait * 0.5)) * 0.004 * hc.stride,
        hc.pos.y
      );
      hc.group.rotation.y = hc.yaw + hc.tuckK * hc.lie * 0.7;
      hc.group.rotation.z = wob * 0.3 + Math.sin(hc.gait * 0.5) * 0.03 * hc.stride
        + hc.tuckK * hc.lie * 0.55;
      // hunched over the bare abdomen while it stands there exposed
      hc.group.rotation.x = wob * 0.16 + hc.probe * 0.16 + hc.tuckK * 0.1
        + (naked && hc.speed < 0.01 ? 0.07 : 0);
      // walking, the shell sways on its back; hidden, it holds dead still
      hc.shellPivot.rotation.z = Math.sin(hc.gait * 0.5 + 1) * 0.05 * hc.stride * (1 - hc.tuckK);
      hc.shellPivot.rotation.x = -hc.tuckK * 0.12;
    }
  }

  return {
    group,
    update,
    hermits,
    // ---- console hooks
    // stage the swap next to whoever you are standing closest to
    swap(which) {
      let hc = typeof which === 'number' ? hermits[which] : null;
      if (!hc) {
        let best = Infinity;
        for (const c of hermits) {
          if (!canOffer(c)) continue;
          const d = Math.hypot(player.pos.x - c.pos.x, player.pos.z - c.pos.y);
          if (d < best) { best = d; hc = c; }
        }
      }
      if (!hermits.length) return 'no hermits on this island';
      if (!hc) return 'every hermit here already has the roomiest shell going';
      if (hc.offer) return 'that one is already moving house';
      if (hc.state === 'tuck') { hc.trust = TRUST_SECS; hc.state = 'pause'; }
      const rec = offerShell(hc, 1.6, 3);
      if (!rec) return 'no room on the drift line for a spare shell';
      nextSwap = clock + 300;
      return {
        hermit: hermits.indexOf(hc),
        wearing: +hc.size.toFixed(3),
        offered: +rec.size.toFixed(3),
        at: [+rec.x.toFixed(1), +rec.z.toFixed(1)],
        walk: +Math.hypot(rec.x - hc.pos.x, rec.z - hc.pos.y).toFixed(1),
      };
    },
    list: () => hermits.map((c, i) => ({
      i,
      at: [+c.pos.x.toFixed(1), +c.pos.y.toFixed(1)],
      h: +c.h.toFixed(2),
      state: c.state,
      shell: +c.size.toFixed(3),
      tucked: +c.tuckK.toFixed(2),
    })),
    shells: () => looseList.filter((s) => s.h !== GONE).map((s) => ({
      at: [+s.x.toFixed(1), +s.z.toFixed(1)], size: +s.size.toFixed(3), offer: s.offer,
    })),
  };
}
