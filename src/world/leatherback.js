// The leatherback's brain. This file only decides; the body is built in
// src/creatures/leatherback.js and can be inspected alone on the /components
// page.
//
// The Huon coast is the western Pacific's second-largest leatherback rookery
// and they nest on islands in Kimbe Bay itself; the rest of the year they are
// out past the reef, eating jellies. So: a few times a lunation, on a seeded
// calendar, a leatherback comes in from past the swim fence, cruises just
// under the surface over the shallows where the moon jellies drift, and eats
// them one at a time: the jaw opens on the bell, the jelly slides into the
// mouth and is gone (sealife.js owns the drift and does the swallowing). Every
// minute or two it rises, breaks the surface with the head up and blows a
// long loud breath, hangs a few seconds, and goes down for the next. When it
// has had its fill, or the shallows are emptied, it heads back out.
//
// It does not care that you are there. A leatherback in life is famously
// unbothered by swimmers; this one steers round you the way it steers round
// a coral head and nothing more. Get in its way and you get a close look.
//
// The calendar is the whale shark's (world/whaleshark.js): a lazy
// day-indexed walk of the 'leatherback' sub-stream decides WHICH days it
// comes, and each visit day gets a stream of its own for the hour, the
// appetite, the entry bearing and the animal's size, so a day's visit is the
// same visit however you arrive at it. Unlike the whale shark the visit is
// not closed form: a hunter has to steer for its food.
//
// Gate notes: the update body draws NO seeded rand() (the little jitters roll
// Math.random), so it is throttled by distance the way sealife.js gates its
// far systems, banking the skipped dt (capped) and handing it over on wake.
// Every integrator is an eased approach or a rate-limited turn, so a full
// banked step is safe. Between visits the whole update is a floor, a map
// probe and two compares.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';
import { uniforms, DAY_CYCLE_SECONDS } from '../core/env.js';
import { islandHeight, shoreRadius } from './island.js';
import { holdUnder, swimBody, swimRoom, deeperDir } from './swim.js';
import { seaSurfaceY } from './water.js';
import { SUNRISE_TOD, SUNSET_TOD } from './sky.js';
import { buildLeatherbackMesh, LEATHERBACK_CL, LEATHERBACK_SPAN } from '../creatures/leatherback.js';

const ENTER_R = 130;    // in from past the swim fence, this far off the shore
const LEAVE_R = 140;    // and gone into the haze past it
const CRUISE = 1.0;     // m/s travelling; a leatherback holds 0.6-0.8 for days
const HUNT = 0.7;       // m/s closing on a jelly
const BITE_R = 0.6;     // a jelly within this of the mouth is taken
const BITE_T = 2.4;     // seconds a bite takes: gape, draw in, swallow
const SEARCH_R = 160;   // a jelly this far off is worth going for (the drift rings the coast)
const BREATH_MIN = 70, BREATH_SPAN = 60;  // 70..130 s between breaths
const SURFACE_T = 4.2;  // seconds awash, head up
const HUNT_DEPTH = 1.2; // metres under the surface between jellies
const GAP_MIN = 2, GAP_SPAN = 3;    // 2..4 quiet days: a few visits per 8-day lunation
const T_IN_NOM = 130, T_OUT_NOM = 140; // nominal approach and exit, for the calendar
const NEAR2 = 40 * 40, MID2 = 95 * 95; // the sealife gating bands

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

// a stream of its own per visit day, mixed from the leatherback sub-seed, so
// what a visit does never depends on how you arrived at it (volcano.js)
function daySeed(base, n) {
  let h = (base ^ Math.imul(n | 0, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 2246822519) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 3266489917) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

export function buildLeatherback(player, sky, audio, sealife, reef) {
  const group = new THREE.Group();
  group.name = 'leatherback';
  group.visible = false;

  const rig = buildLeatherbackMesh();
  const animal = new THREE.Group();
  animal.name = 'leatherback-body';
  animal.add(rig.group);
  group.add(animal);
  // room over and under the spine: the body's measured reach plus the stroke
  // (the flipper tips are left out: they break the surface, as they should)
  const body = swimBody(rig.extent.up, rig.extent.down + 0.12, 0.5, 0.1);
  // up for air it rides awash on purpose, the head and the ridge line clear
  const bodyUp = swimBody(0.10, rig.extent.down + 0.12, 0.05, 0);

  // the coral heads it steers round when travelling
  const heads = (reef.clusters || []).map((c) => ({ x: c.x, z: c.z, r: c.r + 2 }));
  const fields = () => sealife.jellyFields || [];

  // ---- the calendar ----
  const base = subSeed('leatherback');
  const rand = mulberry32(base); // the walk that decides WHICH days it comes
  const marks = new Map();
  let cursor = 0;
  let nextMark = Math.floor(rand() * 3);   // the first lands within a few days
  let hushed = -1;    // a day dismissed from the console
  let doneDay = -1;   // the day whose visit has run (or been slept through)
  let forceN = 0;

  function makePlan(day) {
    const r = mulberry32(daySeed(base, day));
    const meals = 3 + Math.floor(r() * 4);           // 3..6 jellies
    const T = T_IN_NOM + meals * 100 + T_OUT_NOM;     // a rough length, for the window
    // in daylight where the window allows, so a snorkeller can actually see it
    const span = Math.max(SUNSET_TOD - SUNRISE_TOD - T / DAY_CYCLE_SECONDS - 0.04, 0.05);
    return {
      startTod: SUNRISE_TOD + 0.02 + r() * span,
      meals, T,
      az0: r() * Math.PI * 2,          // the side of the island it comes to
      size: 0.92 + r() * 0.16,         // a 1.4..1.7 m carapace
      breathJ: 0.85 + r() * 0.3,       // this animal's breathing rhythm
      deep: r() < 0.45,                // will it dive for the deep garden's drift?
    };
  }

  // Does day n get a visit? Deciding a day walks the gap schedule out to it
  // once and remembers, so asking again — or out of order — is free and
  // always answers the same.
  function planFor(n) {
    if (n < 0 || n === hushed) return null;
    while (cursor <= n) {
      if (cursor === nextMark) {
        marks.set(cursor, makePlan(cursor));
        nextMark = cursor + GAP_MIN + Math.floor(rand() * GAP_SPAN);
      }
      cursor++;
    }
    return marks.get(n) ?? null;
  }

  // ---- the larder ----
  // every jelly still drifting, across the fields the plan allows
  function* alive(plan) {
    const fs = fields();
    for (let f = 0; f < fs.length; f++) {
      if (f > 0 && !plan.deep) break;
      const field = fs[f];
      for (let i = 0; i < field.jellies.length; i++) {
        const j = field.jellies[i];
        if (j.eat === 0 && j.gone === 0) yield { field, i, j };
      }
    }
  }
  // the nearest jelly worth turning for: distance, plus a penalty for the
  // ones behind so it works a drift through rather than doubling back
  function pickJelly(plan, from, hd) {
    let best = null, bestD = SEARCH_R;
    for (const c of alive(plan)) {
      const dx = c.j.x - from.x, dz = c.j.z - from.z;
      const d = Math.hypot(dx, dz);
      if (d > SEARCH_R) continue;
      const turn = hd === null ? 0 : Math.abs(angDiff(Math.atan2(dz, dx), hd));
      const cost = d + turn * 4;
      if (cost < bestD) { bestD = cost; best = c; }
    }
    return best;
  }
  // the jelly nearest the plan's bearing: where the visit opens
  function firstJelly(plan) {
    let best = null, bestA = Infinity;
    for (const c of alive(plan)) {
      const a = Math.abs(angDiff(Math.atan2(c.j.z, c.j.x), plan.az0));
      if (a < bestA) { bestA = a; best = c; }
    }
    return best;
  }

  // ---- the live visit ----
  let V = null;
  const _n = new THREE.Vector3(), deeper = new THREE.Vector2();
  const headingTo = (p, t) => Math.atan2(t.z - p.z, t.x - p.x);

  function begin(plan, u, summoned) {
    const first = firstJelly(plan);
    // no jellies at all (every site eaten out): it still comes, cruises the
    // bearing and goes; the drift will have restocked by the next visit
    const az = first ? Math.atan2(first.j.z, first.j.x) : plan.az0;
    const rs = shoreRadius(az) + ENTER_R;
    const sx = Math.cos(az) * rs, sz = Math.sin(az) * rs;
    const tgt = first ? { x: first.j.x, z: first.j.z } : { x: Math.cos(az) * (shoreRadius(az) + 20), z: Math.sin(az) * (shoreRadius(az) + 20) };
    V = {
      plan, state: 'arrive', pos: new THREE.Vector3(sx, -2, sz),
      hd: 0, pitch: 0, roll: 0, speed: 0,
      stroke: Math.random() * 6.28, power: 1, gape: 0, lift: 0,
      target: tgt, jelly: first, eaten: 0, misses: 0,
      breathIn: (BREATH_MIN + Math.random() * BREATH_SPAN) * plan.breathJ,
      surfT: 0, riseT: 0, biteT: 0, blows: 0,
      mouth: new THREE.Vector3(), nostril: new THREE.Vector3(),
    };
    V.hd = headingTo(V.pos, V.target);
    // a summoned one starts partway in so it slides into view within a
    // minute; a scheduled one found already under way is placed where the
    // approach would have carried it
    const dist = Math.hypot(sx - tgt.x, sz - tgt.z);
    const along = summoned ? Math.max(dist - 50, 0) : clamp(u * CRUISE, 0, dist - 6);
    const k = along / Math.max(dist, 1e-3);
    V.pos.x += (tgt.x - sx) * k;
    V.pos.z += (tgt.z - sz) * k;
    const g = islandHeight(V.pos.x, V.pos.z);
    V.pos.y = holdUnder(uniforms.uTide.value - HUNT_DEPTH, V.pos.x, V.pos.z, g, body, plan.size);
    pose();
  }

  function end() {
    V = null;
    group.visible = false;
  }

  // which plan is due, and start it. Deciding a day is deterministic, so a
  // day slept through is simply marked and never shown.
  function resolveDue() {
    if (V) return;
    const d = sky.dayTime();
    const day = Math.floor(d);
    if (day === doneDay || day === hushed) return;
    const p = planFor(day);
    if (!p) return;
    const u = (d - day - p.startTod) * DAY_CYCLE_SECONDS;
    if (u < 0) return;
    doneDay = day;
    if (u < p.T - T_OUT_NOM) begin(p, u, false);
  }

  function leave() {
    const az = Math.atan2(V.pos.z, V.pos.x);
    const r = shoreRadius(az) + LEAVE_R + 6;
    V.target = { x: Math.cos(az) * r, z: Math.sin(az) * r };
    V.jelly = null;
    V.state = 'leave';
  }

  // the next jelly, or home
  function nextMeal() {
    if (V.eaten >= V.plan.meals) { leave(); return; }
    const c = pickJelly(V.plan, V.pos, V.hd);
    if (!c) { leave(); return; }
    V.jelly = c;
    V.target = { x: c.j.x, z: c.j.z };
    V.state = 'hunt';
  }

  function blow() {
    V.blows++;
    if (audio && audio.leatherbackBlow) audio.leatherbackBlow(V.nostril.x, V.nostril.z, V.plan.size);
  }

  // steer round the coral heads (and the diver) when travelling: push off
  // the side each one is on, harder the closer it is and the more squarely
  // it lies ahead. A head the target sits in is not an obstacle.
  function avoid(p, hd, tgt) {
    let push = 0;
    const hx = Math.cos(hd), hz = Math.sin(hd);
    const consider = (cx, cz, cr, w0, reach) => {
      const dx = cx - p.x, dz = cz - p.z;
      const d = Math.hypot(dx, dz);
      if (d > cr + reach) return;
      if (dx * hx + dz * hz < -1) return; // behind us
      const side = dz * hx - dx * hz;      // > 0: it lies on the heading's left
      const w = 1 - Math.max(d - cr, 0) / reach;
      push -= (side >= 0 ? 1 : -1) * w * w0;
    };
    for (const c of heads) {
      if (tgt && Math.hypot(tgt.x - c.x, tgt.z - c.z) < c.r) continue;
      consider(c.x, c.z, c.r, 0.9, 9);
    }
    // the diver: a body's width of berth and no more, never a fright. A
    // wider one would keep it off a jelly you happened to float beside.
    if (player.swimming) consider(player.pos.x, player.pos.z, 1.4, 0.9, 3);
    return clamp(push, -1.2, 1.2);
  }

  function step(dt) {
    const tide = uniforms.uTide.value;
    const p = V.pos, size = V.plan.size;
    let st = V.state;
    const g = islandHeight(p.x, p.z);

    // ---- timers and transitions ----
    if (st === 'hunt' || st === 'bite') V.breathIn -= dt;
    if (st === 'hunt') {
      const c = V.jelly;
      if (!c || c.j.eat > 0 || c.j.gone > 0) { nextMeal(); st = V.state; }
      else {
        V.target = { x: c.j.x, z: c.j.z };
        const dm = Math.hypot(V.mouth.x - c.j.x, V.mouth.y - c.j.y, V.mouth.z - c.j.z);
        if (dm < BITE_R * size) {
          if (c.field.eat(c.i, V.mouth)) {
            V.state = st = 'bite';
            V.biteT = BITE_T;
          } else { nextMeal(); st = V.state; }
        } else if (V.breathIn <= 0 && dm > 6) {
          V.state = st = 'rise';
          V.riseT = 0;
        }
      }
    } else if (st === 'bite') {
      V.biteT -= dt;
      if (V.biteT <= 0) {
        V.eaten++;
        if (V.breathIn <= 0) { V.state = st = 'rise'; V.riseT = 0; }
        else { nextMeal(); st = V.state; }
      }
    } else if (st === 'rise') {
      V.riseT += dt;
      if (V.nostril.y > seaSurfaceY(V.nostril.x, V.nostril.z, g) + 0.01 || V.riseT > 16) {
        V.state = st = 'breathe';
        V.surfT = SURFACE_T * (0.85 + Math.random() * 0.3);
        V.blows = 0;
        blow();
      }
    } else if (st === 'breathe') {
      V.surfT -= dt;
      // a big animal takes two or three breaths at the surface
      if (V.blows < 3 && V.surfT < SURFACE_T * (0.62 - 0.28 * (V.blows - 1)) && Math.random() < dt * 0.9) blow();
      if (V.surfT <= 0) {
        V.state = st = 'sink';
        V.breathIn = (BREATH_MIN + Math.random() * BREATH_SPAN) * V.plan.breathJ;
      }
    }

    // ---- the water column ----
    let wantY, b = body, vRate;
    switch (st) {
      case 'hunt': wantY = V.jelly ? V.jelly.j.y - (V.mouth.y - p.y) : tide - HUNT_DEPTH; vRate = 0.8; break;
      case 'bite': wantY = p.y; vRate = 0.5; break;
      case 'rise': wantY = Infinity; b = bodyUp; vRate = 0.55; break;
      case 'breathe': wantY = Infinity; b = bodyUp; vRate = 1.2; break;
      case 'sink': wantY = tide - HUNT_DEPTH - 0.6; vRate = 0.7; break;
      default: wantY = tide - HUNT_DEPTH - 0.8; vRate = 0.6;   // arrive, leave
    }
    const held = holdUnder(wantY, p.x, p.z, g, b, size);
    const y0 = p.y;
    p.y += (held - p.y) * Math.min(dt * vRate, 1);
    // the easing lags: hold the eased height inside the water column too
    p.y = holdUnder(p.y, p.x, p.z, g, b, size);
    const vy = (p.y - y0) / Math.max(dt, 1e-4);
    if (st === 'sink' && p.y < held + 0.3) { nextMeal(); st = V.state; }

    // ---- heading and speed ----
    // between jellies it cruises; closing on one it slows to hunting speed
    const dTgt = Math.hypot(V.target.x - p.x, V.target.z - p.z);
    const spdT = st === 'hunt' ? (dTgt > 14 ? CRUISE : HUNT) : st === 'bite' ? 0.12 : st === 'breathe' ? 0.15
      : st === 'rise' || st === 'sink' ? 0.35 : CRUISE;
    V.speed += (spdT - V.speed) * Math.min(dt * 0.7, 1);
    let want = headingTo(p, V.target);
    const travelling = st === 'arrive' || st === 'leave' || st === 'hunt';
    if (travelling) want += avoid(p, V.hd, V.jelly ? V.target : null);
    // water running out over it (the cay, a bar): turn down the slope
    if (swimRoom(p.x, p.z, g, body, size) < 0.3) {
      deeperDir(p.x, p.z, deeper);
      if (deeper.x || deeper.y) want = Math.atan2(deeper.y, deeper.x);
    }
    const turnMax = (st === 'bite' ? 0.15 : 0.6) * dt;
    const turn = clamp(angDiff(want, V.hd), -turnMax, turnMax);
    V.hd += turn;
    p.x += Math.cos(V.hd) * V.speed * dt;
    p.z += Math.sin(V.hd) * V.speed * dt;

    // ---- arrivals ----
    const dT = Math.hypot(V.target.x - p.x, V.target.z - p.z);
    if (st === 'arrive' && (dT < 4 || !V.jelly)) {
      if (!V.jelly && dT < 4) { leave(); return; }
      if (dT < 4) { V.state = st = 'hunt'; }
    } else if (st === 'hunt' && dT < 0.25 && V.jelly) {
      // right over it and the mouth never met the bell: swing out and come
      // round again, and after a couple of tries let it go
      if (++V.misses > 2) { V.misses = 0; V.eaten++; nextMeal(); st = V.state; }
      else V.target = { x: p.x + Math.cos(V.hd) * 5, z: p.z + Math.sin(V.hd) * 5 };
    } else if ((st === 'rise' || st === 'breathe' || st === 'sink') && dT < 2) {
      V.target = { x: p.x + Math.cos(V.hd) * 6, z: p.z + Math.sin(V.hd) * 6 };
    } else if (st === 'leave') {
      const az = Math.atan2(p.z, p.x);
      if (Math.hypot(p.x, p.z) > shoreRadius(az) + LEAVE_R) { end(); return; }
    }

    // ---- attitude ----
    const pitchT = st === 'rise' ? 0.28 : st === 'breathe' ? 0.14 : st === 'sink' ? -0.24
      : st === 'bite' ? -0.05 : clamp(vy / Math.max(V.speed, 0.3), -0.35, 0.35);
    V.pitch += (pitchT - V.pitch) * Math.min(dt * 1.5, 1);
    const rollT = clamp((-turn / Math.max(dt, 1e-4)) * 0.4, -0.25, 0.25) * clamp(V.speed / CRUISE, 0, 1);
    V.roll += (rollT - V.roll) * Math.min(dt * 2, 1);

    // ---- the stroke ----
    const spdK = clamp(V.speed / CRUISE, 0, 1);
    const powerT = st === 'bite' ? 0.2 : st === 'breathe' ? 0.35 : 0.3 + 0.7 * spdK;
    V.power += (powerT - V.power) * Math.min(dt * 1.2, 1);
    V.stroke += dt * (0.9 + 1.5 * spdK);
    const gapeT = st === 'bite' ? (V.biteT > BITE_T * 0.35 ? 1 : 0.15) : 0;
    V.gape += (gapeT - V.gape) * Math.min(dt * 4, 1);
    const liftT = st === 'breathe' ? 0.45 : st === 'rise' ? 0.2 : st === 'bite' ? -0.1 : 0;
    V.lift += (liftT - V.lift) * Math.min(dt * 2, 1);
    rig.update({ stroke: V.stroke, power: V.power, gape: V.gape, lift: V.lift });
  }

  const _q = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _qr = new THREE.Quaternion(),
    _up = new THREE.Vector3(0, 1, 0), _zAxis = new THREE.Vector3(0, 0, 1),
    _xAxis = new THREE.Vector3(1, 0, 0);

  function pose() {
    _q.setFromAxisAngle(_up, -V.hd);
    _q.multiply(_qp.setFromAxisAngle(_zAxis, V.pitch));
    _q.multiply(_qr.setFromAxisAngle(_xAxis, V.roll));
    animal.position.copy(V.pos);
    // the body surges and lifts on the downstroke, the way a wing-beat does
    const ph = V.stroke + 0.38 * Math.sin(V.stroke);
    animal.position.y += Math.sin(ph - 1.2) * 0.035 * V.power;
    animal.quaternion.copy(_q);
    animal.scale.setScalar(V.plan.size);
    animal.updateMatrixWorld(true); // mouth and nostril are read in world space this step
    V.mouth.copy(rig.mouth);
    rig.head.localToWorld(V.mouth);
    V.nostril.copy(rig.nostril);
    rig.head.localToWorld(V.nostril);
  }

  // ---- the update, gated the way sealife.js gates its far systems ----
  // Full rate for a diver in the water nearby; a quarter rate while they could
  // still make out the stroke; an eighth from the dry land it is a smudge
  // from. Skipped time banks (capped) and is handed over on wake.
  let frame = 0, bank = 0;
  function update(t, dt) {
    frame++;
    resolveDue();
    if (!V) {
      if (group.visible) group.visible = false;
      return;
    }
    bank = Math.min(bank + dt, 0.6);
    const pdx = V.pos.x - player.pos.x, pdz = V.pos.z - player.pos.z;
    const d2 = pdx * pdx + pdz * pdz;
    const near = player.swimming && d2 < NEAR2;
    if (!(near || (frame & (d2 < MID2 ? 3 : 7)) === 0)) return;
    const h = bank;
    bank = 0;
    step(h);
    if (!V) return; // it left this step
    pose();
    // pose before visible: nobody gets one frame of it piled on the origin
    if (!group.visible) group.visible = true;
  }

  function state() {
    const d = sky.dayTime();
    let next = null;
    for (let day = Math.floor(d); day < Math.floor(d) + 12; day++) {
      const p = planFor(day);
      if (p && day + p.startTod > d) {
        next = { day, tod: +p.startTod.toFixed(3), inDays: +(day + p.startTod - d).toFixed(2), meals: p.meals };
        break;
      }
    }
    let drifting = 0;
    for (const f of fields()) for (const j of f.jellies) if (j.eat === 0 && j.gone === 0) drifting++;
    if (!V) return { visiting: false, next, jellies: drifting, carapaceM: LEATHERBACK_CL, spanM: LEATHERBACK_SPAN };
    return {
      visiting: true,
      phase: V.state,
      at: [Math.round(V.pos.x), Math.round(V.pos.z)],
      depth: +(uniforms.uTide.value - V.pos.y).toFixed(1),
      eaten: V.eaten,
      meals: V.plan.meals,
      jellies: drifting,
      target: V.jelly ? [Math.round(V.jelly.j.x), Math.round(V.jelly.j.z)] : null,
      breathIn: Math.round(V.breathIn),
      deep: V.plan.deep,
      carapaceM: +(LEATHERBACK_CL * V.plan.size).toFixed(2),
      spanM: +(LEATHERBACK_SPAN * V.plan.size).toFixed(1),
      next,
    };
  }

  return {
    group,
    update,
    // Summon one now, whatever the calendar says: it starts fifty metres out
    // on its approach, so it is on the first jelly within a minute.
    visit() {
      if (V) end();
      begin(makePlan(100000 + forceN++), 0, true);
      hushed = -1;
      return state();
    },
    // and send it back past the fence (today's scheduled visit stands down)
    dismiss() {
      if (V) leave();
      hushed = Math.floor(sky.dayTime());
      return state();
    },
    state,
    // send a hunting one up for air right now (for watching the breath)
    breathe() {
      if (V && (V.state === 'hunt' || V.state === 'bite')) V.breathIn = 0;
      return state();
    },
    // where it is (for the view helpers and the journal); mode 'away' between visits
    center() {
      if (V) return { x: V.pos.x, y: V.pos.y, z: V.pos.z, mode: 'here', hd: V.hd };
      return { x: 0, y: 0, z: 0, mode: 'away' };
    },
    // the jelly it is closing on, if any (for the view helpers)
    prey: () => (V && V.jelly ? { x: V.jelly.j.x, y: V.jelly.j.y, z: V.jelly.j.z } : null),
  };
}
