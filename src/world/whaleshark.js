// A whale shark for the cove — the rarest sight in it, and the one animal
// that does not care that you are there. This file is the brains only; the
// body is built in src/creatures/whaleshark.js and can be inspected alone on
// the /components page.
//
// On a seeded calendar (one or two visits per lunation, the volcano's
// restless-nights bookkeeping wearing a wetsuit) a nine-metre whale shark
// comes up the drop-off past the reef, cruises a slow banked circuit along
// the deep-water contour at six to twelve metres for a few minutes with its
// letterbox mouth working, then carries on out past the swim limit and is
// gone. Unlike everything else that swims here there is no steering in it at
// all: the whole visit is a closed-form function of the day clock — the
// dolphins' analytic-arc idea taken to its conclusion — so the animal is
// wherever the schedule says it is. Warp the clock, sleep through the
// afternoon, stand on the beach with your back turned: the visit still
// happened. That is also why it can ignore you. There are no reaction states
// to trigger; every other animal on the island answers to the player
// somehow, and swimming beside nine indifferent metres that hold their
// course is the point of building one.
//
// Gate notes: the update never draws a seeded rand() per frame — the visit
// plans come off a lazy day-indexed walk of the 'whaleshark' sub-stream
// (deterministic however you arrive at a day, exactly like the volcano's
// nights) — and because the pose is a pure function of the clock, a skipped
// frame is free: waking evaluates the same pose the ungated update would
// have reached, with no banked dt to hand over. Between visits the whole
// update is a floor, a map probe and two compares.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';
import { uniforms, DAY_CYCLE_SECONDS } from '../core/env.js';
import { islandHeight, shoreRadius } from './island.js';
import { holdUnder, swimBody } from './swim.js';
import { SUNRISE_TOD, SUNSET_TOD } from './sky.js';
import { buildWhaleSharkMesh, WHALESHARK_LEN } from '../creatures/whaleshark.js';

// The lane: the drop-off itself. The shelf slides from about two metres of
// water 30 m past the shoreline to the 14 m sea floor at 78 m, so this band
// holds the eight to twelve metres a whale shark wants — past the reef
// gardens (9-43 m out), inside the swim fence (85 m): you can go and swim
// beside it, which is the entire point of where the lane sits.
const LANE_IN = 54, LANE_OUT = 66;
const ENTER_R = 150;   // it slides in from open water, this far outside the lane
const LEAVE_R = 190;   // and leaves past the swim limit, into the haze
const T_IN = 55, T_OUT = 70;  // seconds spent arriving and leaving
const SPEED = 1.8;     // m/s along the lane: a very big fish in no hurry
const BEAT = 0.16;     // tail-beat rate, cycles/s — a quarter of the blacktip's
const GAP_MIN = 4, GAP_SPAN = 5;    // 4..8 quiet days between visits
const FIRST_MIN = 1, FIRST_SPAN = 4; // the first lands within a few days

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

// a stream of its own per visit day, mixed from the whaleshark sub-seed, so
// what a visit does never depends on how you arrived at it (volcano.js)
function daySeed(base, n) {
  let h = (base ^ Math.imul(n | 0, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 2246822519) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 3266489917) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

export function buildWhaleShark(player, sky) {
  const group = new THREE.Group();
  group.name = 'whaleshark';
  group.visible = false;

  const rig = buildWhaleSharkMesh();
  group.add(rig.group);
  // room over and under the spine: measured extents padded for the bank and
  // the tail's flex, plus how far off the bottom it likes to ride
  const body = swimBody(rig.extent.up, rig.extent.down, 0.6, 0.3);

  // ---- the calendar ----
  const base = subSeed('whaleshark');
  const rand = mulberry32(base); // the walk that decides WHICH days it comes
  const marks = new Map();       // day index -> plan, for every day decided
  let cursor = 0;                // ...and every day below this one has been
  let nextMark = FIRST_MIN + Math.floor(rand() * FIRST_SPAN);
  let forced = null;             // a visit summoned from the console
  let forceN = 0;
  let hushed = -1;               // a day dismissed from the console
  let frame = 0;

  // Everything one visit is, drawn once from its day's own stream. The
  // circuit's geometry is all here: entry bearing, sweep, lane, depth line,
  // the wobble it banks on, the mouth's rhythm, this animal's size. And
  // because the circuit is closed-form with no steering in it, the shallows
  // are dodged HERE, once: candidate entry bearings are drawn until the
  // whole track — approach and exit ramps included — stays over deep ground.
  // The offshore cay is the usual offender; a track across its mound would
  // hand the depth clamp a sandbar and surface the animal. All of this is a
  // pure function of (seed, day) and the island's own shape, so a given
  // day's visit is the same visit however and whenever it is asked for.
  const _pt = new THREE.Vector3();
  function makePlan(day) {
    const r = mulberry32(daySeed(base, day));
    const dir = r() < 0.5 ? 1 : -1;
    const lane = LANE_IN + r() * (LANE_OUT - LANE_IN);
    const wobA = 4 + r() * 4, wobF = 0.05 + r() * 0.025, wobPh = r() * Math.PI * 2;
    const depth = 6 + r() * 4, dPh = r() * Math.PI * 2;
    let plan = null, best = null, bestWorst = Infinity;
    for (let tries = 0; tries < 36 && !plan; tries++) {
      const az0 = r() * Math.PI * 2;
      // a stubborn coast gets shorter arcs to place, and failing everything
      // the least-bad arc runs anyway with the clamp carrying the error
      const sweep = (1.1 + r() * 0.8) * (tries < 18 ? 1 : 0.75);
      const om = SPEED / (shoreRadius(az0) + lane); // rad/s along the contour
      const Tcruise = sweep / om;
      const cand = {
        az0, dir, om, lane, sweep, Tcruise,
        T: T_IN + Tcruise + T_OUT, wobA, wobF, wobPh, depth, dPh,
      };
      let worst = -Infinity;
      for (let i = 0; i <= 48; i++) {
        pathAt(cand, (i / 48) * cand.T, _pt);
        const gh = islandHeight(_pt.x, _pt.z);
        if (gh > worst) worst = gh;
        if (worst > -8) break; // the lane wobble needs a couple of metres in hand
      }
      if (worst <= -8) plan = cand;
      else if (worst < bestWorst) { bestWorst = worst; best = cand; }
    }
    plan = plan || best;
    // start in daylight where the window allows, so a player who goes
    // looking can actually see it down there
    const span = Math.max(SUNSET_TOD - SUNRISE_TOD - plan.T / DAY_CYCLE_SECONDS - 0.04, 0.05);
    plan.startTod = SUNRISE_TOD + 0.02 + r() * span;
    plan.gapeP = 9 + r() * 5;
    plan.gapePh = r() * Math.PI * 2;
    plan.beatJ = 0.92 + r() * 0.16;
    plan.beatPh = r();
    plan.size = 0.92 + r() * 0.15;
    return plan;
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

  // ---- the circuit, closed-form in u (seconds since the visit began) ----
  // The along-track progression eases in quadratically over the approach so
  // the heading has no kink where the entry ramp hands over to the lane.
  const prog = (u) => (u < T_IN ? (u * u) / (2 * T_IN) : u - T_IN / 2);

  function pathAt(plan, u, out) {
    const uu = clamp(u, 0, plan.T);
    const az = plan.az0 + plan.dir * plan.om * prog(uu);
    let rOff = plan.lane + Math.sin(uu * plan.wobF + plan.wobPh) * plan.wobA;
    let depth = plan.depth + Math.sin(uu * 0.045 + plan.dPh) * 1.6;
    // it arrives deep from open water and sinks away again on the far side
    const inK = 1 - sstep(0, T_IN, uu);
    const outK = sstep(0, T_OUT, uu - (T_IN + plan.Tcruise));
    rOff += ENTER_R * inK + LEAVE_R * outK;
    depth += 3.5 * inK + 3.5 * outK;
    const r = shoreRadius(az) + rOff;
    out.x = Math.cos(az) * r;
    out.z = Math.sin(az) * r;
    out.y = -depth; // metres under mean sea; the swim clamp meets the swell
    return out;
  }

  // which plan owns this moment, and how far into it we are
  function resolve() {
    const d = sky.dayTime();
    if (forced) {
      const u = (d - forced.start) * DAY_CYCLE_SECONDS;
      if (u >= 0 && u <= forced.plan.T) return { plan: forced.plan, u, d };
    }
    const day = Math.floor(d);
    const p = planFor(day);
    if (p) {
      const u = (d - day - p.startTod) * DAY_CYCLE_SECONDS;
      if (u >= 0 && u <= p.T) return { plan: p, u, d };
    }
    return null;
  }

  const _p0 = new THREE.Vector3(), _p1 = new THREE.Vector3(), _p2 = new THREE.Vector3();
  const _q = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _qr = new THREE.Quaternion(),
    _up = new THREE.Vector3(0, 1, 0), _zAxis = new THREE.Vector3(0, 0, 1),
    _xAxis = new THREE.Vector3(1, 0, 0);

  function update(t, dt) {
    frame++;
    const live = resolve();
    if (!live) {
      if (forced && (sky.dayTime() - forced.start) * DAY_CYCLE_SECONDS > forced.plan.T) forced = null;
      if (group.visible) group.visible = false;
      return;
    }
    const { plan, u } = live;

    // the pose is three samples of the same pure curve: where it is, where
    // it is headed a moment on (yaw and pitch), and how the heading is
    // turning (the bank)
    pathAt(plan, u, _p0);
    pathAt(plan, u + 1.5, _p1);
    pathAt(plan, u + 3.0, _p2);
    const yaw = Math.atan2(-(_p1.z - _p0.z), _p1.x - _p0.x);
    const yaw2 = Math.atan2(-(_p2.z - _p1.z), _p2.x - _p1.x);
    const run = Math.hypot(_p1.x - _p0.x, _p1.z - _p0.z) / 1.5;
    const pitch = clamp(Math.atan2((_p1.y - _p0.y) / 1.5, Math.max(run, 0.3)), -0.30, 0.30);
    const roll = clamp((angDiff(yaw2, yaw) / 1.5) * 20, -0.30, 0.30);

    const g = islandHeight(_p0.x, _p0.z);
    const y = holdUnder(uniforms.uTide.value + _p0.y, _p0.x, _p0.z, g, body, plan.size);

    _q.setFromAxisAngle(_up, yaw);
    _q.multiply(_qp.setFromAxisAngle(_zAxis, pitch));
    _q.multiply(_qr.setFromAxisAngle(_xAxis, roll));
    group.position.set(_p0.x, y, _p0.z);
    group.quaternion.copy(_q);
    group.scale.setScalar(plan.size);
    // pose before visible: nobody gets one frame of it piled on the origin
    if (!group.visible) group.visible = true;

    // ---- the flex, gated the way sealife.js gates its far systems ----
    // Full rate only for a diver actually in the water nearby; a quarter
    // rate while they could still make out the tail beat; an eighth from
    // the dry land it cannot be seen from anyway. The beat phase rides u,
    // so a woken flex lands exactly where an ungated one would have.
    const pdx = _p0.x - player.pos.x, pdz = _p0.z - player.pos.z;
    const pd2 = pdx * pdx + pdz * pdz;
    const near = player.swimming && pd2 < 1600;  // 40 m
    const mid = player.swimming && pd2 < 9025;   // 95 m
    if (near || (frame & (mid ? 3 : 7)) === 0) {
      // the mouth works the lane and shuts for the travelling legs
      const feedK = sstep(T_IN * 0.6, T_IN * 1.4, u)
        * (1 - sstep(-30, 20, u - (T_IN + plan.Tcruise)));
      const gape = 0.06 + feedK
        * (0.38 + 0.34 * Math.sin((u * Math.PI * 2) / plan.gapeP + plan.gapePh));
      const beat = plan.beatPh + u * BEAT * plan.beatJ;
      rig.update(beat, 1 + 0.25 * sstep(0, T_OUT, u - (T_IN + plan.Tcruise)), gape);
    }
  }

  function state() {
    const live = resolve();
    const d = sky.dayTime();
    // when is it next due? walk the calendar a couple of lunations out
    let next = null;
    for (let day = Math.floor(d); day < Math.floor(d) + 20; day++) {
      const p = planFor(day);
      if (p && day + p.startTod > d) {
        next = { day, tod: +p.startTod.toFixed(3), inDays: +(day + p.startTod - d).toFixed(2) };
        break;
      }
    }
    if (!live) return { visiting: false, next, len: WHALESHARK_LEN };
    const { plan, u } = live;
    pathAt(plan, u, _p0);
    const az = Math.atan2(_p0.z, _p0.x);
    return {
      visiting: true,
      phase: u < T_IN ? 'arriving' : u > T_IN + plan.Tcruise ? 'leaving' : 'cruising',
      at: [Math.round(_p0.x), Math.round(_p0.z)],
      bearingDeg: Math.round((((az * 180) / Math.PI) + 360) % 360),
      offshore: Math.round(Math.hypot(_p0.x, _p0.z) - shoreRadius(az)),
      depth: group.visible
        ? +(uniforms.uTide.value - group.position.y).toFixed(1)
        : +(-_p0.y).toFixed(1),
      sizeM: +(WHALESHARK_LEN * plan.size).toFixed(1),
      secondsLeft: Math.round(plan.T - u),
      next,
    };
  }

  return {
    group,
    update,
    // Summon one now, whatever the calendar says: it starts partway up the
    // approach so it slides into view within half a minute.
    visit() {
      forced = {
        start: sky.dayTime() - (T_IN * 0.55) / DAY_CYCLE_SECONDS,
        plan: makePlan(100000 + forceN++),
      };
      hushed = -1;
      return state();
    },
    // and send it back to the deep (today's scheduled visit stands down too)
    dismiss() {
      forced = null;
      hushed = Math.floor(sky.dayTime());
      return state();
    },
    state,
    // where it is (for the view helpers); mode 'away' when the lane is empty
    center() {
      const live = resolve();
      return live
        ? { x: group.position.x, y: group.position.y, z: group.position.z, mode: 'here' }
        : { x: 0, y: 0, z: 0, mode: 'away' };
    },
  };
}
