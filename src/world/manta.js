// The reef mantas' brains. Bodies are built in src/creatures/manta.js and
// can be inspected alone on the /components page; this file only decides.
//
// Most days, around a seeded hour, one reef manta comes in from past the
// drop-off feeding as it comes (mouth wide, cephalic lobes unrolled into a
// funnel, the odd barrel roll through a patch of plankton), banks into slow
// loops round the cleaning station's bommie (world/station.js), then settles
// over the plateau and hangs there with its mouth open and its lobes half
// curled while the cleaner wrasse work its gills and belly, drifting a slow
// small circle for a minute or two. One more loop and it leaves the way it
// came. Some visits a second manta comes in behind the first and queues,
// circling wide until the station is free. Each manta wears its own ventral
// spot pattern (the ID pattern, drawn from the manta stream at build); on
// rare seeds one is the black morph.
//
// It is unbothered by a diver. There are no reaction states here at all:
// hold still at the surface and three and a half metres of it passes right
// over you, which is the whole point of building one.
//
// The calendar is the dugong's (world/dugong.js): a lazy day-indexed walk of
// the 'manta' sub-stream decides WHICH days, and every visit day gets a
// stream of its own for the hour, the loops, the hover, the second animal
// and the approach bearing, so a given day's visit is the same however you
// arrive at it. Gate notes: the update body draws NO seeded rand() (glides,
// rolls and hover jitter roll Math.random), so it is throttled by distance
// like sealife.js's far systems, banking skipped dt (capped) and handing it
// over on wake; every integrator here is an eased approach or a rate-limited
// turn, so a full banked step is safe.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';
import { uniforms, DAY_CYCLE_SECONDS } from '../core/env.js';
import { islandHeight, shoreRadius } from './island.js';
import { holdUnder, swimBody } from './swim.js';
import { SUNRISE_TOD, SUNSET_TOD } from './sky.js';
import { buildMantaMesh, MANTA_SPAN, MANTA_CLEAN_POINTS } from '../creatures/manta.js';

const ENTER_R = 105;     // it slides in from past the drop-off and the swim fence
const LEAVE_R = 112;     // and is gone into the haze past it
const CRUISE = 1.15;     // m/s travelling: slow deep beats and long glides
const LOOP_SPD = 0.9;    // m/s round the station
const HOVER_SPD = 0.30;  // m/s drifting over the plateau while it is cleaned
const HOVER_R = 1.2;     // the drift circle over the plateau
const QUEUE_ADD = 4.5;   // the second manta circles this much wider until its turn
const ARRIVE_DEPTH = 5.5; // metres under the sea, coming in over the deep floor
const T_IN_NOM = 95, T_OUT_NOM = 100;
const SPIN_T = 5.5;      // seconds a barrel roll takes
const NEAR2 = 40 * 40, MID2 = 95 * 95;

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

function daySeed(base, n) {
  let h = (base ^ Math.imul(n | 0, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 2246822519) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 3266489917) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

export function buildMantas(player, sky, station) {
  const group = new THREE.Group();
  group.name = 'mantas';
  group.visible = false;
  const site = station.site, top = station.top, loop = site.loop;

  // ---- the animals: two, each its own pattern, drawn from the manta stream ----
  const base = subSeed('manta');
  const rand = mulberry32(base);
  const M = [];
  for (let i = 0; i < 2; i++) {
    const patternSeed = Math.floor(rand() * 4294967296) >>> 0;
    const size = 0.86 + rand() * 0.26;      // 3.1 to 4.0 m across
    const morph = rand() < 0.08;            // the black form, on rare seeds
    const rig = buildMantaMesh({ patternSeed, morph });
    const animal = new THREE.Group();
    animal.name = 'manta' + (i ? '2' : '');
    animal.add(rig.group);
    animal.visible = false;
    group.add(animal);
    M.push({
      id: 'manta' + i, rig, animal, size, morph, patternSeed,
      // the beat carries the tips a metre past the rest pose: pad for it
      body: swimBody(rig.extent.up, rig.extent.down, 0.5, 1.0),
      active: false, pos: new THREE.Vector3(), hd: 0, pitch: 0, roll: 0, spin: 0, spinT: 0,
      speed: 0, beat: Math.random(), amp: 1, curl: 0.9, gape: 0.1, state: 'away',
      target: new THREE.Vector3(), loopR: 9, loopsLeft: 0, loopAcc: 0, lastAng: 0,
      hoverLeft: 0, hAng: 0, glideIn: 10, glideT: 0, rollIn: 0, rolls: 0, done: false,
      delay: 0, plan: null, pts: MANTA_CLEAN_POINTS.map(() => new THREE.Vector3()),
    });
  }

  // ---- the calendar ----
  const marks = new Map();
  let cursor = 0;
  let nextMark = rand() < 0.7 ? 0 : 1;
  let hushed = -1;
  let doneDay = -1;
  let forceN = 0;

  function makePlan(day) {
    const r = mulberry32(daySeed(base, day));
    const loopR = 8 + r() * 2.5;
    const loops = 1 + Math.floor(r() * 2);
    const hoverT = 70 + r() * 70;
    const loopT = (Math.PI * 2 * loopR) / LOOP_SPD;
    const T = T_IN_NOM + loops * loopT + hoverT + loopT + T_OUT_NOM;
    // in daylight where the window allows, so a snorkeller can see it
    const span = Math.max(SUNSET_TOD - SUNRISE_TOD - T / DAY_CYCLE_SECONDS - 0.04, 0.05);
    return {
      startTod: SUNRISE_TOD + 0.02 + r() * span,
      T, loopR, loops, hoverT, loopT,
      dir: r() < 0.5 ? 1 : -1,               // which way round it circles
      depth: 2.8 + r() * 1.4,                // the loops' depth under the sea
      rolls: r() < 0.55 ? 1 + Math.floor(r() * 2) : 0, // barrel rolls on the way in
      second: r() < 0.38,                    // a second animal queues behind
      delay2: 40 + r() * 40,
      dAz: (r() - 0.5) * 1.3,                // the approach comes in off the station's bearing
    };
  }

  // Does day n get a visit? Most days: a one-day gap three times in four.
  function planFor(n) {
    if (n < 0 || n === hushed) return null;
    while (cursor <= n) {
      if (cursor === nextMark) {
        marks.set(cursor, makePlan(cursor));
        nextMark = cursor + (rand() < 0.75 ? 1 : 2);
      }
      cursor++;
    }
    return marks.get(n) ?? null;
  }

  // ---- a visit ----
  const headingTo = (p, t) => Math.atan2(t.z - p.z, t.x - p.x);

  // where an approach begins: past the fence on the station's bearing, the
  // second animal a little round from the first
  function entry(plan, second) {
    const az = Math.atan2(site.z, site.x) + plan.dAz + (second ? 0.35 : 0);
    const rs = shoreRadius(az) + ENTER_R;
    const sx = Math.cos(az) * rs, sz = Math.sin(az) * rs;
    return { sx, sz, dist: Math.hypot(sx - loop.x, sz - loop.z) };
  }

  function start(m, plan, along, second) {
    const { sx, sz, dist } = entry(plan, second);
    m.plan = plan;
    m.active = true;
    m.done = false;
    m.state = 'arrive';
    m.loopR = plan.loopR + (second ? QUEUE_ADD : 0);
    m.loopsLeft = plan.loops;
    m.loopAcc = 0;
    m.hoverLeft = plan.hoverT * (second ? 0.8 : 1);
    m.rolls = plan.rolls;
    m.rollIn = 8 + Math.random() * 14;
    m.glideIn = 4 + Math.random() * 6;
    m.glideT = 0;
    m.spin = 0; m.spinT = 0;
    m.speed = CRUISE * 0.8;
    m.curl = 0.35; m.gape = 0.5; m.amp = 1;
    m.pos.set(sx, -ARRIVE_DEPTH, sz);
    m.hd = headingTo(m.pos, loop);
    // carry it up its approach: a summoned one starts forty-five metres off
    // the loop so it slides into view within a minute
    const k = clamp(along / dist, 0, 0.92);
    m.pos.x += (loop.x - sx) * k;
    m.pos.z += (loop.z - sz) * k;
    const g = islandHeight(m.pos.x, m.pos.z);
    m.pos.y = holdUnder(uniforms.uTide.value - ARRIVE_DEPTH, m.pos.x, m.pos.z, g, m.body, m.size);
    m.pitch = 0; m.roll = 0;
    pose(m);
  }

  function begin(plan, u, summoned, pair) {
    const m0 = M[0], m1 = M[1];
    const { dist } = entry(plan, false);
    let along = summoned ? Math.max(dist - 45, 0) : Math.min(u * CRUISE, dist - 6);
    let late = false;
    if (!summoned && u > T_IN_NOM) { along = dist - 6; late = true; }
    start(m0, plan, along, false);
    if (late) {
      // found already under way: it is on its loops, one left before the hover
      m0.loopsLeft = 1;
      m0.hoverLeft = Math.max(plan.hoverT - Math.max(u - T_IN_NOM - plan.loopT * plan.loops, 0), 25);
    }
    if (plan.second || pair) {
      m1.delay = summoned ? 25 : Math.max(plan.delay2 - u, 0);
      m1.pending = plan;
    } else {
      m1.pending = null;
    }
  }

  function end(m) {
    m.active = false;
    m.state = 'away';
    m.animal.visible = false;
    station.clients.delete(m.id);
  }

  function resolveDue() {
    if (M[0].active || M[1].active || M[1].pending) return;
    const d = sky.dayTime();
    const day = Math.floor(d);
    if (day === doneDay || day === hushed) return;
    const p = planFor(day);
    if (!p) return;
    const u = (d - day - p.startTod) * DAY_CYCLE_SECONDS;
    if (u < 0) return;
    doneDay = day;
    if (u < p.T - T_OUT_NOM) begin(p, u, false, false);
  }

  const busy = () => M.some((o) => o.active && o.state === 'hover');

  function leave(m) {
    const az = Math.atan2(m.pos.z, m.pos.x);
    const r = shoreRadius(az) + LEAVE_R + 8;
    m.target.set(Math.cos(az) * r, 0, Math.sin(az) * r);
    m.state = 'leave';
    station.clients.delete(m.id);
  }

  const _q = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _qr = new THREE.Quaternion(),
    _up = new THREE.Vector3(0, 1, 0), _zAxis = new THREE.Vector3(0, 0, 1),
    _xAxis = new THREE.Vector3(1, 0, 0);

  function pose(m) {
    _q.setFromAxisAngle(_up, -m.hd);
    _q.multiply(_qp.setFromAxisAngle(_zAxis, m.pitch));
    _q.multiply(_qr.setFromAxisAngle(_xAxis, m.roll + m.spin));
    m.animal.position.copy(m.pos);
    m.animal.quaternion.copy(_q);
    m.animal.scale.setScalar(m.size);
  }

  function step(m, dt, t) {
    const tide = uniforms.uTide.value;
    const p = m.pos, plan = m.plan;
    let st = m.state;
    const dLoop = Math.hypot(loop.x - p.x, loop.z - p.z);
    const dTop = Math.hypot(top.x - p.x, top.z - p.z);

    // ---- transitions ----
    if (st === 'arrive') {
      m.target.set(loop.x, 0, loop.z);
      if (dLoop < m.loopR * 1.15) {
        m.state = st = 'circle';
        m.loopAcc = 0;
        m.lastAng = Math.atan2(p.z - loop.z, p.x - loop.x);
      }
    }
    if (st === 'circle' || st === 'queue') {
      const ang = Math.atan2(p.z - loop.z, p.x - loop.x);
      m.loopAcc += Math.abs(angDiff(ang, m.lastAng));
      m.lastAng = ang;
      const ta = ang + plan.dir * 0.55;
      m.target.set(loop.x + Math.cos(ta) * m.loopR, 0, loop.z + Math.sin(ta) * m.loopR);
      if (m.loopAcc >= m.loopsLeft * Math.PI * 2) {
        if (m.done) { leave(m); st = m.state; }
        else if (!busy()) {
          m.state = st = 'hover';
          m.hAng = Math.atan2(p.z - top.z, p.x - top.x);
        } else if (st === 'circle') {
          // the station is taken: circle wide until it is free
          m.state = st = 'queue';
          m.loopR = plan.loopR + QUEUE_ADD;
          m.loopsLeft = 1;
          m.loopAcc = 0;
        } else { m.loopAcc = 0; }
      }
    }
    if (st === 'hover') {
      m.hoverLeft -= dt;
      m.hAng += (plan.dir * HOVER_SPD / HOVER_R) * dt;
      const ta = m.hAng + plan.dir * 0.9;
      m.target.set(top.x + Math.cos(ta) * HOVER_R, 0, top.z + Math.sin(ta) * HOVER_R);
      if (m.hoverLeft <= 0) {
        m.done = true;
        m.state = st = 'circle';
        m.loopR = plan.loopR;
        m.loopsLeft = 1;
        m.loopAcc = 0;
        m.lastAng = Math.atan2(p.z - loop.z, p.x - loop.x);
        station.clients.delete(m.id);
      }
    }

    // ---- the water column ----
    const g = islandHeight(p.x, p.z);
    let wantY, vRate = 0.5;
    if (st === 'arrive') {
      wantY = tide - (plan.depth + (ARRIVE_DEPTH - plan.depth) * sstep(m.loopR * 1.3, m.loopR * 1.3 + 40, dLoop));
    } else if (st === 'leave') {
      const az = Math.atan2(p.z, p.x);
      const out = Math.hypot(p.x, p.z) - shoreRadius(az);
      wantY = tide - (plan.depth + 3.0 * sstep(site.d + 10, site.d + 50, out));
    } else if (st === 'hover') {
      // belly a good metre and a half over the plateau: clear of the whips
      // and rosettes on the crown, the cleaners working in the gap
      wantY = top.y + 1.45 + 0.25 * m.size;
      vRate = 0.7;
    } else {
      wantY = tide - plan.depth + Math.sin(t * 0.05 + m.beat * 0.3) * 0.4 - (st === 'queue' ? -0.8 : 0);
    }
    const held = holdUnder(wantY, p.x, p.z, g, m.body, m.size);
    const y0 = p.y;
    p.y += (held - p.y) * Math.min(dt * vRate, 1);
    p.y = holdUnder(p.y, p.x, p.z, g, m.body, m.size);
    const vy = (p.y - y0) / Math.max(dt, 1e-4);

    // ---- heading and speed ----
    const spdT = st === 'hover' ? HOVER_SPD : st === 'circle' || st === 'queue' ? LOOP_SPD : CRUISE;
    m.speed += (spdT - m.speed) * Math.min(dt * 0.5, 1);
    const want = headingTo(p, m.target);
    const turnMax = (st === 'hover' ? 0.45 : 0.6) * dt;
    const turn = clamp(angDiff(want, m.hd), -turnMax, turnMax);
    m.hd += turn;
    p.x += Math.cos(m.hd) * m.speed * dt;
    p.z += Math.sin(m.hd) * m.speed * dt;

    if (st === 'leave') {
      const az = Math.atan2(p.z, p.x);
      if (Math.hypot(p.x, p.z) > shoreRadius(az) + LEAVE_R) { end(m); return; }
    }

    // ---- barrel rolls: through the plankton on the way in and out, never
    // over the bommie ----
    if (m.spinT > 0) {
      m.spinT -= dt;
      const k = clamp(1 - m.spinT / SPIN_T, 0, 1);
      m.spin = Math.PI * 2 * k * k * (3 - 2 * k);
      if (m.spinT <= 0) m.spin = 0;
    } else if (m.rolls > 0 && (st === 'arrive' || st === 'leave') && dTop > 16) {
      m.rollIn -= dt;
      if (m.rollIn <= 0) {
        m.rolls--;
        m.spinT = SPIN_T;
        m.rollIn = 14 + Math.random() * 16;
      }
    }

    // ---- attitude ----
    const pitchT = clamp(vy / Math.max(m.speed, 0.25), -0.35, 0.35) + (st === 'hover' ? -0.04 : 0);
    m.pitch += (pitchT - m.pitch) * Math.min(dt * 1.5, 1);
    // bank into the turn: the inside wing drops, harder the faster it goes
    const rollT = clamp((turn / Math.max(dt, 1e-4)) * 1.4, -0.65, 0.65) * clamp(m.speed / CRUISE, 0.15, 1);
    m.roll += (rollT - m.roll) * Math.min(dt * 1.6, 1);

    // ---- the wings ----
    // slow deep beats and long glides travelling, a lazier stroke round the
    // station, a slow shallow one over the plateau
    const rate = st === 'hover' ? 0.17 : st === 'circle' || st === 'queue' ? 0.24 : 0.30;
    m.beat += dt * rate;
    let ampT = st === 'hover' ? 0.42 : st === 'circle' || st === 'queue' ? 0.8 : 1.0;
    if (st !== 'hover') {
      m.glideIn -= dt;
      if (m.glideT > 0) { m.glideT -= dt; ampT = 0.08; }
      else if (m.glideIn <= 0) { m.glideT = 3 + Math.random() * 3; m.glideIn = 9 + Math.random() * 10; }
    }
    if (m.spinT > 0) ampT = Math.max(ampT, 0.7);
    m.amp += (ampT - m.amp) * Math.min(dt * 1.2, 1);
    // the lobes and the mouth: a funnel feeding on the way in, horns round
    // the loops, half curled with the mouth held open for the cleaners
    const feeding = st === 'arrive' || st === 'leave';
    const curlT = m.spinT > 0 ? 0 : st === 'hover' ? 0.55 : feeding ? 0.3 : 0.9;
    const gapeT = m.spinT > 0 ? 1 : st === 'hover' ? 0.55 + 0.1 * Math.sin(t * 0.4) : feeding ? 0.55 : 0.12;
    m.curl += (curlT - m.curl) * Math.min(dt * 0.7, 1);
    m.gape += (gapeT - m.gape) * Math.min(dt * 1.2, 1);
    m.rig.update({ beat: m.beat, amp: m.amp, curl: m.curl, gape: m.gape });

    pose(m);
    // hand the cleaners this animal's skin while it hangs over them
    if (st === 'hover') {
      m.animal.updateMatrixWorld(true);
      for (let i = 0; i < MANTA_CLEAN_POINTS.length; i++) {
        const c = MANTA_CLEAN_POINTS[i];
        m.pts[i].set(c[0], c[1], c[2]).applyMatrix4(m.animal.matrixWorld);
      }
      station.clients.set(m.id, { pts: m.pts });
    }
  }

  // ---- the update, gated the way sealife.js gates its far systems ----
  let frame = 0, bank = 0;
  function update(t, dt) {
    frame++;
    resolveDue();
    const m1 = M[1];
    if (m1.pending) {
      m1.delay -= dt;
      if (m1.delay <= 0 && !m1.active) {
        const plan = m1.pending;
        m1.pending = null;
        start(m1, plan, Math.max(entry(plan, true).dist - 45, 0), true);
      }
    }
    const any = M.some((m) => m.active);
    if (!any) { if (group.visible) group.visible = false; return; }
    bank = Math.min(bank + dt, 0.6);
    let d2 = Infinity;
    for (const m of M) {
      if (!m.active) continue;
      const dx = m.pos.x - player.pos.x, dz = m.pos.z - player.pos.z;
      d2 = Math.min(d2, dx * dx + dz * dz);
    }
    const near = player.swimming && d2 < NEAR2;
    if (!(near || (frame & (d2 < MID2 ? 3 : 7)) === 0)) return;
    const h = bank;
    bank = 0;
    for (const m of M) {
      if (!m.active) continue;
      step(m, h, t);
      if (m.active && !m.animal.visible) m.animal.visible = true; // posed first: no frame piled on the origin
    }
    if (!group.visible) group.visible = true;
  }

  function state() {
    const d = sky.dayTime();
    let next = null;
    for (let day = Math.floor(d); day < Math.floor(d) + 8; day++) {
      const p = planFor(day);
      if (p && day + p.startTod > d) {
        next = { day, tod: +p.startTod.toFixed(3), inDays: +(day + p.startTod - d).toFixed(2), pair: p.second };
        break;
      }
    }
    const mantas = M.filter((m) => m.active).map((m) => ({
      id: m.id, phase: m.state, at: [Math.round(m.pos.x), Math.round(m.pos.z)],
      depth: +(uniforms.uTide.value - m.pos.y).toFixed(1),
      spanM: +(MANTA_SPAN * m.size).toFixed(1), morph: m.morph,
      hoverLeft: m.state === 'hover' ? Math.round(m.hoverLeft) : undefined,
      rolling: m.spinT > 0,
    }));
    return {
      visiting: mantas.length > 0, mantas, next,
      queued: !!M[1].pending,
      station: { at: [Math.round(site.x), Math.round(site.z)], plateauDepth: +(uniforms.uTide.value - top.y).toFixed(1) },
      patterns: M.map((m) => ({ seed: m.patternSeed, morph: m.morph, spanM: +(MANTA_SPAN * m.size).toFixed(1) })),
    };
  }

  return {
    group, update, list: M,
    // Summon one now (visit(2) a pair, the second queuing), whatever the
    // calendar says: it starts forty-five metres off its loops, so it slides
    // into view within a minute.
    visit(n = 1) {
      for (const m of M) if (m.active) end(m);
      M[1].pending = null;
      begin(makePlan(100000 + forceN++), 0, true, n >= 2);
      hushed = -1;
      return state();
    },
    // and send them back past the drop-off (today's scheduled visit stands down)
    dismiss() {
      for (const m of M) if (m.active) leave(m);
      M[1].pending = null;
      hushed = Math.floor(sky.dayTime());
      return state();
    },
    state,
    // where the nearest one is (for the view helpers); the station between visits
    center() {
      const m = M.find((o) => o.active);
      if (m) return { x: m.pos.x, y: m.pos.y, z: m.pos.z, mode: 'here' };
      return { x: top.x, y: top.y, z: top.z, mode: 'away' };
    },
    // every animal in the water right now (the journal's spotter reads this)
    centers() { return M.filter((m) => m.active).map((m) => m.pos); },
  };
}
