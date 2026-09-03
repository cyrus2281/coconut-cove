// Pacific reef herons. One (now and then two) solitary stalkers of the wet
// sand and the reef flats, with no fixed home: each works a stretch of sandy
// shore with the slow high-stepping wade of a heron hunting, freezes, reaches
// its neck out over the water and strikes where the silverside schools are,
// rests hunched on one leg through the high water, and flies a short low hop
// along the coast to another beach when the fishing or the company is poor.
// Hunting follows the tide - the flats bare at low water and that is when the
// heron is busiest - and it reads the real prey: fish.js's schools drift
// along the coast at a comfortable depth, so the heron wades out to the
// tarsus-deep line on a school's bearing and takes the fish that stray into
// reach, scattering the rest. Come within a few metres and it croaks off to
// the next beach. The asset owns the animation set; this file decides which
// clip each behaviour calls for and where the feet go.
//
// Placement draws only from subSeed('heron'); everything at runtime rolls
// Math.random(), so the update is gate-legal and can never disturb another
// system's seeded draws.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';
import { uniforms } from '../core/env.js';
import {
  islandHeight, standHeight, terrainHeight, shoreRadius, isSandyShore, beachAz, primaryGap,
} from './island.js';
import { TIDE } from './swash.js';
import { buildHeron as buildHeronRig, heronAssets } from '../creatures/heron.js';

const WADE_SPEED = 0.22;  // m/s: the deliberate hunting wade
const TURN_RATE = 1.5;    // rad/s: a pivot on the spot
const FLY_SPEED = 7.5;    // m/s: a low unhurried hop along the shore
const SHY = 5.5;          // m: closer than this and it flushes
const WADE_DEPTH = 0.17;  // m: the deepest water it will stand in (the water at its thighs)
const LUNGE = 0.10;       // m: how far the body drives forward over the strike
const DRY_MAX = 0.45;     // m above the water: the wet sand it keeps to
const REST_LO = 0.22, REST_HI = 0.7; // where it dozes, above the swash
const SCHOOL_AWAKE2 = 78 * 78; // fish.js sleeps a school past 80 m of the player
const STRIKE_HIT = 0.46;  // the strike phase at which the bill is in the water
const STRIKE_S = 0.85;    // seconds a strike takes, windup to recoil (heron.js)

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// Where the feet go. standHeight is the island's rule (over the cave there
// are two grounds and it picks), but the terrain draws flat triangles that
// depart from the smooth field by centimetres, which would sink a heron's
// toes; so wherever standHeight IS the smooth field, stand on the drawn
// triangles. The same footing() the monitor uses.
function footing(x, z, feetY) {
  const s = standHeight(x, z, feetY);
  return s === islandHeight(x, z) ? terrainHeight(x, z) : s;
}

// a spot on the sandy shore near an azimuth whose ground sits lo..hi metres
// about the live waterline (negative = wading), found scanning in from the
// water so the first hit is the seaward edge of the band. The mean shoreline
// is not the waterline: on a spring tide the sea draws twenty metres down
// the beach and back, so the window scanned slides with the tide (the
// apron runs about 1 in 22).
const TIDE_RUN = 24; // m of beach the waterline moves per metre of tide
function shorePoint(az, spread, rnd, lo, hi) {
  const tide = uniforms.uTide.value;
  for (let tries = 0; tries < 14; tries++) {
    const a = az + (rnd() - 0.5) * spread;
    if (!isSandyShore(a)) continue;
    const ca = Math.cos(a), sa = Math.sin(a);
    const r0 = shoreRadius(a) - tide * TIDE_RUN;
    for (let r = r0 + 10; r > r0 - 34; r -= 0.4) {
      const x = ca * r, z = sa * r;
      // measured on the ground the feet will stand on, not the smooth field:
      // the two differ by centimetres, enough to put a target past the band
      const rel = footing(x, z, 0) - tide;
      if (rel >= lo && rel <= hi) return { x, z };
      if (rel > hi + 0.6) break;   // well past the band and climbing: give up this bearing
    }
  }
  return null;
}

export function buildHeron(player, audio, fish) {
  const group = new THREE.Group();
  group.name = 'herons';
  const rand = mulberry32(subSeed('heron'));
  const kit = heronAssets();   // textures and geometry, shared by both birds if there are two
  const schools = fish && fish.schools ? fish.schools : [];

  const list = [];
  const azs = [];
  const N = 1 + (rand() < 0.3 ? 1 : 0);
  for (let i = 0; i < N; i++) {
    // its own stretch of sandy shore, well apart from the other's
    const az = beachAz(rand, { avoid: azs, sep: 1.3, margin: 0.15 });
    azs.push(az);
    const parts = buildHeronRig(kit, rand);
    const fbR = shoreRadius(az) - 2;
    const spot = shorePoint(az, 0.16, rand, -0.04, 0.3)
      || { x: Math.cos(az) * fbR, z: Math.sin(az) * fbR };
    const h = {
      parts,
      group: parts.group,
      pos: new THREE.Vector3(spot.x, 0, spot.z),
      yaw: rand() * Math.PI * 2, pitch: 0, bank: 0,
      state: 'freeze',
      stateT: 2 + rand() * 4,
      target: new THREE.Vector2(),
      wantRest: false,
      from: new THREE.Vector3(), ctrl: new THREE.Vector3(), dest: new THREE.Vector3(),
      dur: 1, k: 0,
      relocT: 90 + rand() * 150,  // a wanderer: it moves beaches on its own, too
      flushT: 0,
      tideT: 0,
      legT: 0,
      prevPhase: -1,
    };
    h.pos.y = footing(spot.x, spot.z, 0) + parts.standY;
    group.add(parts.group);
    list.push(h);
  }

  // ---- runtime helpers (Math.random from here on) ----
  const rnd = Math.random;
  const _a = new THREE.Vector2();

  // ease the heading the short way round, so a heron pivots on the spot
  // instead of snapping to face its next few steps
  function turnTo(h, heading, dt, rate) {
    const d = wrap(heading - h.yaw);
    h.yaw += THREE.MathUtils.clamp(d, -rate * dt, rate * dt);
  }

  // where the tide is in its range: -1 dead low, +1 high water. Hunting is a
  // low-water business.
  const tideK = () => THREE.MathUtils.clamp(uniforms.uTide.value / Math.max(TIDE.amp, 0.05), -1, 1);
  const huntK = () => 0.5 - 0.5 * tideK();

  const schoolAnchor = (s, out) => out.set(Math.cos(s.azC) * s.r, Math.sin(s.azC) * s.r);
  // fish.js only moves a school's fish while the player is within 80 m of
  // it; beyond that the positions are stale and no fish is anywhere
  function schoolAwake(s) {
    schoolAnchor(s, _a);
    const dx = _a.x - player.pos.x, dz = _a.y - player.pos.z;
    return dx * dx + dz * dz < SCHOOL_AWAKE2;
  }
  // the school worth a wade: the nearest one within a short walk
  function nearSchool(h) {
    let best = -1, bd = 40;
    for (let i = 0; i < schools.length; i++) {
      schoolAnchor(schools[i], _a);
      const d = Math.hypot(_a.x - h.pos.x, _a.y - h.pos.z);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }
  // where to stand to fish a school: the tarsus-deep line on its bearing
  const fishingSpot = (s) => shorePoint(s.azC, 0.06, rnd, -WADE_DEPTH * 0.85, -0.03);
  // the nearest fish of an awake school to a point, within r
  function nearestFish(x, z, r) {
    let best = null, bd = r;
    for (const s of schools) {
      if (!schoolAwake(s)) continue;
      for (const f of s.fish) {
        const d = Math.hypot(f.px - x, f.pz - z);
        if (d < bd) { bd = d; best = f; }
      }
    }
    return best;
  }
  // the bill hits the water: every silverside near it bursts away
  function scatter(x, z) {
    for (const s of schools) {
      if (!schoolAwake(s)) continue;
      for (const f of s.fish) {
        const dx = f.px - x, dz = f.pz - z;
        const d = Math.hypot(dx, dz);
        if (d < 0.7 && d > 1e-3) {
          const k = 3.2 * (1 - d / 0.7);
          f.flee.x += (dx / d) * k;
          f.flee.y += (dz / d) * k;
        }
      }
    }
  }

  // the next thing to do on this beach: doze above the swash (mostly at high
  // water), wade out to where a school is, or potter a few metres along
  function pickTarget(h) {
    const az = Math.atan2(h.pos.z, h.pos.x);
    if (rnd() < 0.06 + 0.5 * (1 - huntK())) {
      const p = shorePoint(az, 0.05, rnd, REST_LO, REST_HI);
      if (p) { h.target.set(p.x, p.z); h.wantRest = true; return true; }
    }
    h.wantRest = false;
    const si = nearSchool(h);
    if (si >= 0 && rnd() < 0.7) {
      const p = fishingSpot(schools[si]);
      if (p) {
        // a stretch of the wading line off the school, never one exact spot
        h.target.set(p.x + (rnd() - 0.5) * 2.5, p.z + (rnd() - 0.5) * 2.5);
        return true;
      }
    }
    // a few metres along the wet sand (0.01 rad is ~2.5 m of coast out here),
    // never a walk so long the tide has moved the water before it arrives
    const p = shorePoint(az + (rnd() - 0.5) * 0.024, 0, rnd, -WADE_DEPTH * 0.7, DRY_MAX * 0.6);
    if (p) { h.target.set(p.x + (rnd() - 0.5), p.z + (rnd() - 0.5)); return true; }
    return false;
  }

  // Up and along the shore to another beach: a stretch of sandy coast a few
  // hundred metres round, or the one a school is working. A low curved
  // flight, the control point pushed out over the water, so it rounds
  // whatever stands between rather than climbing it.
  function takeOff(h, why, dest = null) {
    const az0 = Math.atan2(h.pos.z, h.pos.x);
    // on a rising tide the water can climb twenty centimetres during the
    // flight, so land on the dry side of where it is going, not on its edge
    const rising = Math.sin(uniforms.uTideAng.value) < 0;
    const lo = rising ? 0.22 : -0.05, hi = rising ? 0.55 : 0.3;
    if (!dest && schools.length && rnd() < 0.5) {
      const s = schools[Math.floor(rnd() * schools.length)];
      const d = Math.abs(wrap(s.azC - az0));
      if (d > 0.12 && d < 0.8 && isSandyShore(s.azC)) {
        dest = shorePoint(s.azC, 0.08, rnd, lo, hi);
      }
    }
    for (let tries = 0; !dest && tries < 10; tries++) {
      const a = az0 + (rnd() < 0.5 ? 1 : -1) * (0.25 + rnd() * 0.45);
      dest = shorePoint(a, 0.12, rnd, lo, hi);
    }
    if (!dest) return false;
    h.state = 'flush';
    h.from.copy(h.pos);
    h.dest.set(dest.x, footing(dest.x, dest.z, 0) + h.parts.standY, dest.z);
    const dist = h.from.distanceTo(h.dest);
    h.dur = Math.max(dist / FLY_SPEED, 3.2);
    h.k = 0;
    // The coast is a circle and a chord between two beaches cuts inland: over
    // a 0.7 rad hop the middle of it lies twenty metres up the dunes. Push the
    // control point out over the water by that sag and a margin, so the curve
    // follows the waterline round instead of climbing the island.
    const mx = (h.from.x + h.dest.x) / 2, mz = (h.from.z + h.dest.z) / 2;
    const azM = Math.atan2(mz, mx);
    const dAz = Math.abs(wrap(Math.atan2(h.dest.z, h.dest.x) - az0));
    const sag = Math.hypot(mx, mz) * (1 - Math.cos(dAz / 2)) / Math.max(Math.cos(dAz / 2), 0.5);
    const out = 12 + sag * 2.2;
    h.ctrl.set(
      mx + Math.cos(azM) * out,
      Math.max(h.from.y, h.dest.y) + 3 + Math.min(dist, 60) * 0.03,
      mz + Math.sin(azM) * out
    );
    h.wantRest = false;
    h.relocT = 120 + rnd() * 180;
    // the flush is always announced; a move of its own, sometimes
    if (audio && (why === 'flush' || rnd() < 0.4)) audio.heronCroak(h.pos.x, h.pos.z);
    return true;
  }

  // Where to go when the water has come up its legs: the new waterline on
  // its own bearing if the beach still has one, else along the coast, else
  // any dry sand above the water, and as a last resort the main beach. A
  // spring high tide can put the sea against the dune face, where the narrow
  // wet-sand band this bird likes simply does not exist.
  function escapeSpot(h) {
    const az = Math.atan2(h.pos.z, h.pos.x);
    let p = shorePoint(az, 0.04, rnd, 0.0, 0.4) || shorePoint(az, 0.10, rnd, 0.0, 1.5);
    for (let tries = 0; !p && tries < 12; tries++) {
      p = shorePoint(az + (rnd() < 0.5 ? 1 : -1) * (0.15 + rnd() * 1.0), 0.12, rnd, 0.0, 1.5);
    }
    if (!p) p = shorePoint(primaryGap().center, 0.2, rnd, 0.0, 2.0);
    return p;
  }

  function update(t, dt) {
    const tide = uniforms.uTide.value;
    for (const h of list) {
      const P = h.parts;
      h.stateT -= dt;
      h.flushT -= dt;
      h.tideT -= dt;

      if (h.state !== 'flush') {
        const pd = Math.hypot(player.pos.x - h.pos.x, player.pos.z - h.pos.z);
        const rel = footing(h.pos.x, h.pos.z, h.pos.y - P.standY) - tide;
        if (pd < SHY && h.flushT <= 0) {
          if (!takeOff(h, 'flush')) h.flushT = 3; // nowhere to fly to: try again shortly
        } else if (rel < -WADE_DEPTH - 0.10 && h.state !== 'strike' && h.tideT <= 0) {
          // the tide has beaten it: on a spring flood the water climbs the
          // beach twice as fast as a heron can walk up it, so it flies to dry
          // ground rather than wading on with the sea at its belly
          if (!takeOff(h, 'tide', escapeSpot(h))) h.tideT = 4;
        } else if (rel < -WADE_DEPTH - 0.04 && h.state !== 'stalk' && h.tideT <= 0) {
          // the tide has come up its legs: walk up the beach if the dry sand is
          // a few steps away, fly to it if it is not
          const p = escapeSpot(h);
          if (p && Math.hypot(p.x - h.pos.x, p.z - h.pos.z) < 8) {
            h.target.set(p.x, p.z); h.wantRest = false; h.state = 'stalk'; h.legT = 0;
          } else if (!takeOff(h, 'tide', p)) {
            h.tideT = 4;
          }
        } else if (h.state !== 'strike') {
          h.relocT -= dt;
          if (h.relocT <= 0 && !takeOff(h, 'wander')) h.relocT = 30;
        }
      }

      if (h.state === 'flush') {
        h.k = Math.min(h.k + dt / h.dur, 1);
        const s = h.k;
        const a1x = THREE.MathUtils.lerp(h.from.x, h.ctrl.x, s);
        const a1y = THREE.MathUtils.lerp(h.from.y, h.ctrl.y, s);
        const a1z = THREE.MathUtils.lerp(h.from.z, h.ctrl.z, s);
        const a2x = THREE.MathUtils.lerp(h.ctrl.x, h.dest.x, s);
        const a2y = THREE.MathUtils.lerp(h.ctrl.y, h.dest.y, s);
        const a2z = THREE.MathUtils.lerp(h.ctrl.z, h.dest.z, s);
        const nx = THREE.MathUtils.lerp(a1x, a2x, s);
        const nz = THREE.MathUtils.lerp(a1z, a2z, s);
        // low, but never through a dune or into the water: a clearance that
        // comes in over the first two seconds off the sand and lets go only on
        // the flare, so the last of it is the landing
        const tIn = s * h.dur, tOut = (1 - s) * h.dur;
        const clear = THREE.MathUtils.smoothstep(tIn, 0, 2.0) * THREE.MathUtils.smoothstep(tOut, 0, 2.2);
        const ny = Math.max(THREE.MathUtils.lerp(a1y, a2y, s),
          islandHeight(nx, nz) + clear, tide + clear * 0.9);
        const dx = nx - h.pos.x, dz = nz - h.pos.z;
        if (dx * dx + dz * dz > 1e-8) h.yaw = Math.atan2(dx, dz);
        h.pos.set(nx, ny, nz);
        // nose up off the sand, level along the shore, flaring onto the feet
        const want = tIn < 1.5 ? 0.20 : tOut > 2.5 ? 0.0 : 0.15;
        h.pitch += (want - h.pitch) * Math.min(dt * 2.5, 1);
        h.bank *= 0.95;
        // slow deep beats the whole way, then a glide down onto reaching legs
        if (tOut > 2.5) { P.play('fly'); P.update(dt, { rate: tIn < 2 ? 1.25 : 1 }); }
        else { P.play('glide'); P.update(dt, { gear: 1 - THREE.MathUtils.smoothstep(tOut, 0.3, 2.2) }); }
        if (s >= 1) {
          h.state = 'freeze';
          h.stateT = 2 + rnd() * 3;
          h.pos.copy(h.dest);
          h.pitch = 0;
        }
      } else if (h.state === 'stalk') {
        // on a twelve-minute day the waterline outwalks a heron: a target
        // picked at one tide is dry sand a dozen seconds later, so no leg runs
        // longer than that before the bird stops and looks again
        h.legT += dt;
        if (h.legT > 12) {
          h.legT = 0;
          h.state = 'freeze';
          h.stateT = 0.8 + rnd() * 1.2;
          h.wantRest = false;
        }
        const dx = h.target.x - h.pos.x, dz = h.target.y - h.pos.z;
        const dist = Math.hypot(dx, dz);
        const heading = Math.atan2(dx, dz);
        turnTo(h, heading, dt, TURN_RATE);
        // only make ground once it is roughly pointed the right way
        const aligned = Math.abs(wrap(heading - h.yaw)) < 0.3;
        const step = aligned ? WADE_SPEED * dt : 0;
        if (dist <= step || dist < 0.05) {
          h.state = h.wantRest ? 'rest' : 'freeze';
          h.stateT = h.wantRest ? 25 + rnd() * 45 : 2 + rnd() * 5;
        } else if (step > 0) {
          const nx = h.pos.x + (dx / dist) * step, nz = h.pos.z + (dz / dist) * step;
          const nh = footing(nx, nz, h.pos.y - P.standY);
          const rel = nh - tide, relCur = footing(h.pos.x, h.pos.z, h.pos.y - P.standY) - tide;
          const inBand = rel > -WADE_DEPTH - 0.02 && rel < DRY_MAX + 0.4;
          // never wall it in: when the tide has risen round its legs (or left
          // it high) any step that improves matters is allowed, the crabs' rule
          const escaping = (relCur <= -WADE_DEPTH - 0.02 && rel > relCur)
            || (relCur >= DRY_MAX + 0.4 && rel < relCur);
          if (inBand || escaping) {
            h.pos.set(nx, nh + P.standY, nz);
          } else {
            // the band ran out under it: stop and think again
            h.state = 'freeze';
            h.stateT = 1 + rnd() * 2;
            h.wantRest = false;
          }
        }
        // a fish within reach on the way: stop and take it
        if (nearestFish(h.pos.x, h.pos.z, P.reach + 0.12)) {
          h.state = 'freeze';
          h.stateT = 0.6 + rnd() * 0.8;
        }
        P.play('stalk');
        P.update(dt, { speed: aligned ? WADE_SPEED : 0.04 });
      } else if (h.state === 'freeze') {
        // watching the water: a fish in reach is faced and struck, one a
        // little out of reach is stepped toward, and nothing at all means a
        // strike at a glint now and then, or moving on
        let acted = false;
        const f = nearestFish(h.pos.x, h.pos.z, 1.4);
        if (f) {
          const fdx = f.px - h.pos.x, fdz = f.pz - h.pos.z, fd = Math.hypot(fdx, fdz);
          const heading = Math.atan2(fdx, fdz);
          if (fd <= P.reach + 0.12) {
            turnTo(h, heading, dt, TURN_RATE * 1.4);
            if (Math.abs(wrap(heading - h.yaw)) < 0.12 && h.stateT < 4) {
              P.strike();
              h.state = 'strike';
              h.prevPhase = 0;
            }
            acted = true;
          } else if (h.stateT <= 0) {
            // close the last step, stopping a reach short of the fish, if the
            // water there is no deeper than it will wade; else hold and watch
            const go = fd - P.reach + 0.05;
            const tx = h.pos.x + (fdx / fd) * go, tz = h.pos.z + (fdz / fd) * go;
            if (footing(tx, tz, h.pos.y - P.standY) - tide > -WADE_DEPTH) {
              h.target.set(tx, tz);
              h.wantRest = false;
              h.state = 'stalk'; h.legT = 0;
            } else {
              turnTo(h, heading, dt, TURN_RATE);
              h.stateT = 1 + rnd() * 2;
            }
            acted = true;
          }
        }
        if (!acted && h.stateT <= 0) {
          if (rnd() < 0.18 * huntK()) {
            P.strike();
            h.state = 'strike';
            h.prevPhase = 0;
          } else if (pickTarget(h)) {
            h.state = 'stalk'; h.legT = 0;
          } else {
            h.stateT = 3;
          }
        }
        P.play('freeze');
        P.update(dt);
      } else if (h.state === 'strike') {
        const ph = P.strikePhase();
        if (ph > 0.28 && ph < STRIKE_HIT) {
          // the lunge carries the whole bird forward, feet and all
          const step = LUNGE * dt / (STRIKE_S * (STRIKE_HIT - 0.28));
          const nx = h.pos.x + Math.sin(h.yaw) * step, nz = h.pos.z + Math.cos(h.yaw) * step;
          const nh = footing(nx, nz, h.pos.y - P.standY);
          if (nh - tide > -WADE_DEPTH - 0.04) h.pos.set(nx, nh + P.standY, nz);
        }
        if (h.prevPhase < STRIKE_HIT && ph >= STRIKE_HIT) {
          // the bill goes in: the school bursts away from it
          const sx = h.pos.x + Math.sin(h.yaw) * P.reach, sz = h.pos.z + Math.cos(h.yaw) * P.reach;
          scatter(sx, sz);
          if (audio && footing(sx, sz, h.pos.y - P.standY) < tide) audio.plop(sx, sz, 0.45);
        }
        h.prevPhase = ph;
        if (ph < 0) {
          h.state = 'freeze';
          h.stateT = 1.5 + rnd() * 4;
        }
        P.play('freeze');   // the strike rides on the watching pose
        P.update(dt);
      } else if (h.state === 'rest') {
        if (h.stateT <= 0) {
          h.state = 'freeze';
          h.stateT = 1 + rnd() * 2;
        }
        P.play('rest');
        P.update(dt);
      }

      h.group.position.copy(h.pos);
      h.group.rotation.set(h.pitch, h.yaw, h.bank);
    }
  }

  return { group, update, list };
}
