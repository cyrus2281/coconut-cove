// The dugong's brain. This file only decides; the body is built in
// src/creatures/dugong.js and can be inspected alone on the /components page.
//
// Most days, around a seeded hour, one dugong comes in from past the drop-off,
// settles over the biggest seagrass meadow and grazes for several minutes:
// nose down, rooting slowly along the grass on its flippers, flukes barely
// moving, a small cloud of sand and torn grass puffing off the muzzle, rising
// every minute or two to breathe at the surface with a snort and turning back
// down. Then it swims out the way it came and is gone until tomorrow.
//
// The calendar is the whale shark's (world/whaleshark.js): a lazy day-indexed
// walk of the 'dugong' sub-stream decides WHICH days it comes, and each visit
// day gets a stream of its own for the hour, the graze time, the approach
// bearing and the animal's size, so a given day's visit is the same visit
// however you arrive at it. Unlike the whale shark the visit is NOT closed
// form: a grazer has to answer to the diver. Crowd it and it does not bolt;
// it lifts off the meadow and drifts away slowly to another patch of grass,
// and if you keep pressing it, it leaves.
//
// Gate notes: the update body draws NO seeded rand() — the wander targets,
// the breath timing, the puffs all roll Math.random — so it is throttled by
// distance the way sealife.js gates its far systems, banking the skipped dt
// (capped) and handing it over on wake. Every integrator here is an eased
// approach or a rate-limited turn, so a full banked step is safe. Between
// visits the whole update is a floor, a map probe and two compares.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';
import { uniforms, DAY_CYCLE_SECONDS } from '../core/env.js';
import { islandHeight, shoreRadius } from './island.js';
import { holdUnder, swimBody, swimRoom, deeperDir } from './swim.js';
import { seaSurfaceY } from './water.js';
import { SUNRISE_TOD, SUNSET_TOD } from './sky.js';
import { buildDugongMesh, DUGONG_LEN } from '../creatures/dugong.js';
import { buildInkCloud } from '../creatures/octopus.js';

const ENTER_R = 100;    // it slides in from past the drop-off and the swim fence
const LEAVE_R = 108;    // and is gone into the haze past it
const CRUISE = 1.05;    // m/s travelling: a big animal in no hurry (it could do 3)
const GRAZE_SPD = 0.16; // m/s rooting along the meadow
const SHIFT_SPD = 0.6;  // m/s drifting off to another patch
const SHIFT_R = 45;     // another patch counts as near enough to drift to inside this
const GRAZE_MIN = 150, GRAZE_SPAN = 120;  // 2.5..4.5 minutes over the grass
const BREATH_MIN = 55, BREATH_SPAN = 60;  // 55..115 s between breaths
const SURFACE_T = 3.4;  // seconds spent awash at the surface
const CROWD_R = 3.0;    // a diver inside this (in 3D) wears on it, slowly
const TOUCH_R = 1.2;    // ...and this close lifts it off at once
const CALM_T = 10;      // seconds after lifting off before crowding counts again
const PRESSED = 3;      // the shift that would be the third is a leave instead
const T_IN_NOM = 95, T_OUT_NOM = 100; // nominal approach and exit, for the calendar
const MIN_WATER = 0.9;  // metres of water a graze spot needs at the live tide
const PUFF_RANGE = 45;  // the sand cloud is only fired for a diver who could see it
const NEAR2 = 40 * 40, MID2 = 95 * 95; // the sealife gating bands

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

// a stream of its own per visit day, mixed from the dugong sub-seed, so what
// a visit does never depends on how you arrived at it (volcano.js)
function daySeed(base, n) {
  let h = (base ^ Math.imul(n | 0, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 2246822519) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 3266489917) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

export function buildDugong(player, sky, audio, reef) {
  const group = new THREE.Group();
  group.name = 'dugong';
  group.visible = false;

  // the meadows, biggest first: the visit always opens on the biggest
  const meadows = (reef.meadows || []).slice().sort((a, b) => b.r - a.r);
  const none = () => ({ visiting: false, meadows: 0, len: DUGONG_LEN });
  if (!meadows.length) {
    return {
      group, update() {}, visit: () => 'no seagrass on this island', dismiss: none, state: none,
      breathe: none, meadow: () => null,
      center: () => ({ x: 0, y: 0, z: 0, mode: 'away' }),
    };
  }

  // `group` stays at the origin and holds two things: the posed animal, and
  // the sand clouds it stirs, which sit in world space beside it
  const rig = buildDugongMesh();
  const animal = new THREE.Group();
  animal.name = 'dugong-body';
  animal.add(rig.group);
  group.add(animal);
  // room over and under the spine: measured extents padded for the tail's
  // heave, plus how far off the sand it rides when there is room
  const body = swimBody(rig.extent.up, rig.extent.down, 0.22, 0.2);
  // up for air it rides awash on purpose, back and nostrils clear of the water
  const bodyUp = swimBody(0.16, rig.extent.down, 0.05, 0);

  // the sand it stirs: two of the octopus's clouds, retinted to the meadow's
  // sand and grass and alternated so a fresh puff never cuts the last one off
  const puffs = [buildInkCloud(0.5), buildInkCloud(0.5)];
  for (const q of puffs) {
    q.group.name = 'dugong-puff';
    q.group.children[0].material.uniforms.uTint.value.setHex(0xb9b092);
    group.add(q.group);
  }
  let puffIx = 0;

  // graze cells per meadow: a fixed polar sampling of each disc (no draws),
  // deepest first, so a spot can be picked live against the tide
  const sites = meadows.map((m) => {
    const cells = [];
    for (const [f, n] of [[0, 1], [0.28, 8], [0.55, 12], [0.78, 16]]) {
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + f * 1.7;
        const x = m.x + Math.cos(a) * m.r * f, z = m.z + Math.sin(a) * m.r * f;
        cells.push({ x, z, h: islandHeight(x, z) });
      }
    }
    cells.sort((a, b) => a.h - b.h);
    return { m, cells };
  });
  const liveCells = (site) => {
    const lim = uniforms.uTide.value - MIN_WATER;
    const ok = site.cells.filter((c) => c.h < lim);
    return ok.length ? ok : [site.cells[0]];
  };
  // the meadow a visit opens on: the biggest with water enough over it at
  // this hour's tide (a spring low can all but bare the biggest), else the
  // one whose deepest grass has the most
  const openingSite = () => {
    const lim = uniforms.uTide.value - MIN_WATER;
    return sites.find((s) => s.cells[0].h < lim)
      || sites.reduce((a, b) => (b.cells[0].h < a.cells[0].h ? b : a));
  };
  // the coral heads it steers round when travelling
  const heads = (reef.clusters || []).map((c) => ({ x: c.x, z: c.z, r: c.r + 2 }));

  // ---- the calendar ----
  const base = subSeed('dugong');
  const rand = mulberry32(base); // the walk that decides WHICH days it comes
  const marks = new Map();
  let cursor = 0;
  let nextMark = rand() < 0.7 ? 0 : 1;
  let hushed = -1;    // a day dismissed from the console
  let doneDay = -1;   // the day whose visit has run (or been slept through)
  let forceN = 0;

  function makePlan(day) {
    const r = mulberry32(daySeed(base, day));
    const grazeT = GRAZE_MIN + r() * GRAZE_SPAN;
    const T = T_IN_NOM + grazeT + T_OUT_NOM;
    // in daylight where the window allows, so a snorkeller can actually see it
    const span = Math.max(SUNSET_TOD - SUNRISE_TOD - T / DAY_CYCLE_SECONDS - 0.04, 0.05);
    return {
      startTod: SUNRISE_TOD + 0.02 + r() * span,
      grazeT, T,
      dAz: (r() - 0.5) * 0.9,        // the approach comes in off the meadow's bearing
      size: 0.9 + r() * 0.18,        // 2.5..3.0 m
      breathJ: 0.85 + r() * 0.3,     // this animal's breathing rhythm
    };
  }

  // Does day n get a visit? Deciding a day walks the gap schedule out to it
  // once and remembers, so asking again — or out of order — is free and
  // always answers the same. Most days: a one-day gap four times in five.
  function planFor(n) {
    if (n < 0 || n === hushed) return null;
    while (cursor <= n) {
      if (cursor === nextMark) {
        marks.set(cursor, makePlan(cursor));
        nextMark = cursor + (rand() < 0.8 ? 1 : 2);
      }
      cursor++;
    }
    return marks.get(n) ?? null;
  }

  // ---- the live visit ----
  let V = null;
  const _n = new THREE.Vector3(), deeper = new THREE.Vector2();
  const headingTo = (p, t) => Math.atan2(t.z - p.z, t.x - p.x);

  function pickCell(site, from, minD = 2.5) {
    const cells = liveCells(site);
    if (!from) return cells[Math.floor(Math.random() * cells.length)];
    // two candidates a decent step away; the one that asks the smaller turn
    let best = null, bestTurn = Infinity;
    for (let i = 0; i < 4; i++) {
      const c = cells[Math.floor(Math.random() * cells.length)];
      const d = Math.hypot(c.x - from.x, c.z - from.z);
      if (d < minD && cells.length > 1) continue;
      const turn = Math.abs(angDiff(headingTo(from, c), V ? V.hd : 0)) + (d < minD ? 2 : 0);
      if (turn < bestTurn) { bestTurn = turn; best = c; }
    }
    return best || cells[0];
  }

  function begin(plan, u, summoned) {
    const site = openingSite();
    const az = Math.atan2(site.m.z, site.m.x) + plan.dAz;
    const rs = shoreRadius(az) + ENTER_R;
    const sx = Math.cos(az) * rs, sz = Math.sin(az) * rs;
    const cell = pickCell(site, null);
    V = {
      plan, site, state: 'arrive', pos: new THREE.Vector3(sx, -3, sz),
      hd: 0, pitch: 0, roll: 0, speed: 0,
      beat: Math.random(), amp: 1, nod: 0, walk: 0, stroke: 0, chew: 0,
      target: { x: cell.x, z: cell.z },
      grazeLeft: plan.grazeT,
      breathIn: (BREATH_MIN + Math.random() * BREATH_SPAN) * plan.breathJ,
      surfT: 0, riseT: 0, snorts: 0, wary: 0, pressed: 0, puffIn: 2, calm: 0,
    };
    V.hd = headingTo(V.pos, V.target);
    // a summoned one starts partway in so it slides into view within half a
    // minute; a scheduled one found already under way is placed where the
    // approach would have carried it — on the grass, if it has been that long
    const dist = Math.hypot(sx - cell.x, sz - cell.z);
    let along = summoned ? Math.max(dist - 40, 0) : Math.min(u * CRUISE, dist - 4);
    if (!summoned && u > T_IN_NOM) {
      along = dist - 2.5;
      V.grazeLeft = Math.max(plan.grazeT - (u - T_IN_NOM), 20);
    }
    const k = along / dist;
    V.pos.x += (cell.x - sx) * k;
    V.pos.z += (cell.z - sz) * k;
    const g = islandHeight(V.pos.x, V.pos.z);
    V.pos.y = holdUnder(Math.max(g + 1.0, uniforms.uTide.value - 3.5), V.pos.x, V.pos.z, g, body, plan.size);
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
    V.state = 'leave';
  }

  // lift off and drift to another patch: the nearest other meadow with water
  // over it within a short drift (the meadows ring the island, and a patch
  // on the far side is a visit's worth of swimming), else the far side of
  // this one, as far from the diver as its grass goes
  function shift() {
    const p = V.pos;
    let dest = null, bestD = SHIFT_R;
    for (const s of sites) {
      if (s === V.site) continue;
      const cells = liveCells(s);
      const c = cells[Math.floor(Math.random() * cells.length)];
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      if (d < 8 || d > bestD) continue;
      bestD = d;
      dest = { site: s, cell: c };
    }
    if (!dest) {
      let far = null, fd = -1;
      for (const c of liveCells(V.site)) {
        const d = Math.hypot(c.x - player.pos.x, c.z - player.pos.z);
        if (d > fd) { fd = d; far = c; }
      }
      dest = { site: V.site, cell: far };
    }
    V.site = dest.site;
    V.target = { x: dest.cell.x, z: dest.cell.z };
    V.state = 'shift';
  }

  function snort() {
    V.snorts++;
    _n.copy(rig.nostril);
    animal.localToWorld(_n);
    if (audio && audio.dugongSnort) audio.dugongSnort(_n.x, _n.z, V.plan.size);
  }

  // steer round the coral heads when travelling: push off the side each one
  // is on, harder the closer it is and the more squarely it lies ahead
  function avoid(p, hd) {
    let push = 0;
    const hx = Math.cos(hd), hz = Math.sin(hd);
    for (const c of heads) {
      const dx = c.x - p.x, dz = c.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > c.r + 9) continue;
      if (dx * hx + dz * hz < -1) continue; // behind us
      const side = dz * hx - dx * hz;       // > 0: it lies on the heading's left
      const w = 1 - Math.max(d - c.r, 0) / 9;
      push -= (side >= 0 ? 1 : -1) * w * 0.9;
    }
    return clamp(push, -1.2, 1.2);
  }

  function step(dt) {
    const tide = uniforms.uTide.value;
    const p = V.pos, size = V.plan.size;
    let st = V.state;

    // ---- the diver: crowding wears on it ----
    // A snorkeller floating a few metres off is company, not a threat: only a
    // diver right down at the animal, in 3D, builds `wary`, and slowly. Once
    // it has lifted off it is given a calm spell in which only being chased
    // (touched again) counts, so one shift does not cascade into a leave.
    const pd = Math.hypot(player.pos.x - p.x, player.pos.y - p.y, player.pos.z - p.z);
    V.calm = Math.max(V.calm - dt, 0);
    if (pd < CROWD_R && V.calm <= 0) V.wary += dt * (0.12 + 0.5 * (1 - pd / CROWD_R));
    else V.wary = Math.max(V.wary - dt * 0.15, 0);
    const settled = st === 'graze' || st === 'sink' || st === 'rise' || st === 'breathe' || st === 'shift';
    // a touch counts again only once it has had three seconds to draw away
    const touched = pd < TOUCH_R && V.calm < CALM_T - 3;
    if (settled && (V.wary > 1 || touched)) {
      V.wary = 0;
      V.calm = CALM_T;
      V.pressed++;
      if (V.pressed >= PRESSED || st === 'shift') leave(); else shift();
      st = V.state;
    }

    // ---- timers and transitions ----
    const g = islandHeight(p.x, p.z);
    if (st === 'graze') {
      V.grazeLeft -= dt;
      V.breathIn -= dt;
      V.puffIn -= dt;
      if (V.grazeLeft <= 0) { leave(); st = V.state; }
      else if (V.breathIn <= 0) {
        V.state = st = 'rise';
        V.riseT = 0;
        V.target = { x: p.x + Math.cos(V.hd) * 6, z: p.z + Math.sin(V.hd) * 6 };
      } else if (V.puffIn <= 0) {
        V.puffIn = 3.5 + Math.random() * 4;
        if (pd < PUFF_RANGE) {
          _n.copy(rig.snout);
          animal.localToWorld(_n);
          puffs[puffIx].fire(_n.x, _n.y - 0.05, _n.z);
          puffIx ^= 1;
        }
      }
    } else if (st === 'rise') {
      V.riseT += dt;
      _n.copy(rig.nostril);
      animal.localToWorld(_n);
      if (_n.y > seaSurfaceY(_n.x, _n.z, g) + 0.01 || V.riseT > 14) {
        V.state = st = 'breathe';
        V.surfT = SURFACE_T * (0.8 + Math.random() * 0.4);
        V.snorts = 0;
        snort();
      }
    } else if (st === 'breathe') {
      V.surfT -= dt;
      // now and then a second, shorter blow before it goes down
      if (V.snorts === 1 && V.surfT < SURFACE_T * 0.45 && Math.random() < dt * 0.35) snort();
      if (V.surfT <= 0) {
        V.state = st = 'sink';
        V.breathIn = (BREATH_MIN + Math.random() * BREATH_SPAN) * V.plan.breathJ;
        const c = pickCell(V.site, p, 1.5);
        V.target = { x: c.x, z: c.z };
      }
    }

    // ---- the water column ----
    let wantY, b = body, vRate;
    switch (st) {
      case 'graze': wantY = -Infinity; vRate = 0.9; break;
      case 'sink': wantY = -Infinity; vRate = 0.6; break;
      case 'rise': wantY = Infinity; b = bodyUp; vRate = 0.55; break;
      case 'breathe': wantY = Infinity; b = bodyUp; vRate = 1.2; break;
      default: wantY = Math.max(g + 1.0, tide - 3.5); vRate = 0.7;
    }
    const held = holdUnder(wantY, p.x, p.z, g, b, size);
    const y0 = p.y;
    p.y += (held - p.y) * Math.min(dt * vRate, 1);
    // the easing lags: hold the eased height inside the water column too
    p.y = holdUnder(p.y, p.x, p.z, g, b, size);
    const vy = (p.y - y0) / Math.max(dt, 1e-4);
    if (st === 'sink' && p.y < held + 0.3) {
      V.state = st = 'graze';
      V.puffIn = 1 + Math.random() * 2;
    }

    // ---- heading and speed ----
    const spdT = st === 'graze' ? GRAZE_SPD : st === 'shift' ? SHIFT_SPD
      : st === 'breathe' ? 0.1 : st === 'rise' || st === 'sink' ? 0.3 : CRUISE;
    V.speed += (spdT - V.speed) * Math.min(dt * 0.6, 1);
    let want = headingTo(p, V.target);
    const travelling = st === 'arrive' || st === 'leave' || st === 'shift';
    if (travelling) want += avoid(p, V.hd);
    // water running out over it (the cay, a bar): turn down the slope
    if (swimRoom(p.x, p.z, g, body, size) < 0.3) {
      deeperDir(p.x, p.z, deeper);
      if (deeper.x || deeper.y) want = Math.atan2(deeper.y, deeper.x);
    }
    const turnMax = (st === 'graze' ? 0.5 : 0.7) * dt;
    const turn = clamp(angDiff(want, V.hd), -turnMax, turnMax);
    V.hd += turn;
    p.x += Math.cos(V.hd) * V.speed * dt;
    p.z += Math.sin(V.hd) * V.speed * dt;

    // ---- arrivals ----
    const dT = Math.hypot(V.target.x - p.x, V.target.z - p.z);
    if (st === 'arrive' && dT < 3) {
      V.state = st = 'graze';
      const c = pickCell(V.site, p);
      V.target = { x: c.x, z: c.z };
    } else if (st === 'shift' && dT < 2.5) {
      V.state = st = 'graze';
      const c = pickCell(V.site, p);
      V.target = { x: c.x, z: c.z };
    } else if (st === 'graze' && dT < 1) {
      const c = pickCell(V.site, p);
      V.target = { x: c.x, z: c.z };
    } else if ((st === 'rise' || st === 'breathe') && dT < 2) {
      V.target = { x: p.x + Math.cos(V.hd) * 6, z: p.z + Math.sin(V.hd) * 6 };
    } else if (st === 'leave') {
      const az = Math.atan2(p.z, p.x);
      if (Math.hypot(p.x, p.z) > shoreRadius(az) + LEAVE_R) { end(); return; }
    }

    // ---- attitude ----
    const pitchT = st === 'graze' ? -0.07 : st === 'rise' ? 0.26 : st === 'breathe' ? 0.16
      : st === 'sink' ? -0.22 : clamp(vy / Math.max(V.speed, 0.3), -0.35, 0.35);
    V.pitch += (pitchT - V.pitch) * Math.min(dt * 1.5, 1);
    const rollT = clamp((-turn / Math.max(dt, 1e-4)) * 0.35, -0.22, 0.22) * clamp(V.speed / CRUISE, 0, 1);
    V.roll += (rollT - V.roll) * Math.min(dt * 2, 1);

    // ---- the flex ----
    const spdK = clamp(V.speed / CRUISE, 0, 1);
    V.beat += dt * (0.25 + 0.5 * spdK);
    const ampT = st === 'graze' ? 0.12 : st === 'breathe' ? 0.25 : 0.35 + 0.65 * spdK;
    V.amp += (ampT - V.amp) * Math.min(dt * 1.2, 1);
    const nodT = st === 'graze' ? 1 : st === 'sink' ? 0.5 : 0;
    V.nod += (nodT - V.nod) * Math.min(dt * 0.9, 1);
    V.walk += ((st === 'graze' ? 1 : 0) - V.walk) * Math.min(dt, 1);
    if (V.walk > 0.05) V.stroke += dt * 0.45;
    V.chew += dt * 1.3;
    rig.update({
      beat: V.beat, amp: V.amp, nod: V.nod, walk: V.walk, stroke: V.stroke,
      chew: V.chew * (V.nod > 0.5 ? 1 : 0),
    });
  }

  const _q = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _qr = new THREE.Quaternion(),
    _up = new THREE.Vector3(0, 1, 0), _zAxis = new THREE.Vector3(0, 0, 1),
    _xAxis = new THREE.Vector3(1, 0, 0);

  function pose() {
    _q.setFromAxisAngle(_up, -V.hd);
    _q.multiply(_qp.setFromAxisAngle(_zAxis, V.pitch));
    _q.multiply(_qr.setFromAxisAngle(_xAxis, V.roll));
    animal.position.copy(V.pos);
    animal.quaternion.copy(_q);
    animal.scale.setScalar(V.plan.size);
    animal.updateMatrixWorld(true); // snout/nostril are read in world space this step
  }

  // ---- the update, gated the way sealife.js gates its far systems ----
  // Full rate for a diver in the water nearby; a quarter rate while they could
  // still make out the tail; an eighth from the dry land it is a smudge from.
  // Skipped time banks (capped) and is handed over on wake.
  let frame = 0, bank = 0;
  function update(t, dt) {
    frame++;
    resolveDue();
    for (const q of puffs) q.update(dt);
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
    for (let day = Math.floor(d); day < Math.floor(d) + 8; day++) {
      const p = planFor(day);
      if (p && day + p.startTod > d) {
        next = { day, tod: +p.startTod.toFixed(3), inDays: +(day + p.startTod - d).toFixed(2) };
        break;
      }
    }
    if (!V) return { visiting: false, next, len: DUGONG_LEN, meadows: sites.length };
    return {
      visiting: true,
      phase: V.state,
      at: [Math.round(V.pos.x), Math.round(V.pos.z)],
      depth: +(uniforms.uTide.value - V.pos.y).toFixed(1),
      meadow: sites.indexOf(V.site),
      grazeLeft: Math.round(V.grazeLeft),
      breathIn: Math.round(V.breathIn),
      wary: +V.wary.toFixed(2),
      pressed: V.pressed,
      sizeM: +(DUGONG_LEN * V.plan.size).toFixed(1),
      next,
    };
  }

  return {
    group,
    update,
    // Summon one now, whatever the calendar says: it starts forty metres out
    // on its approach, so it slides onto the meadow within a minute.
    visit() {
      if (V) end();
      begin(makePlan(100000 + forceN++), 0, true);
      hushed = -1;
      return state();
    },
    // and send it back past the drop-off (today's scheduled visit stands down)
    dismiss() {
      if (V) leave();
      hushed = Math.floor(sky.dayTime());
      return state();
    },
    state,
    // send a grazing one up for air right now (for watching the breath)
    breathe() {
      if (V && V.state === 'graze') V.breathIn = 0;
      return state();
    },
    // where it is (for the view helpers); mode 'away' between visits
    center() {
      if (V) return { x: V.pos.x, y: V.pos.y, z: V.pos.z, mode: 'here' };
      const m = openingSite().m;
      return { x: m.x, y: 0, z: m.z, mode: 'away' };
    },
    // the meadow it is grazing, or the one it will open on, with its deepest
    // graze cell (where a snorkeller can float over the grass)
    meadow() {
      const s = V ? V.site : openingSite();
      return { x: s.m.x, z: s.m.z, r: s.m.r, deep: { x: s.cells[0].x, z: s.cells[0].z, h: s.cells[0].h } };
    },
  };
}
