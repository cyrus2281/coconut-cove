// A school of scalloped hammerheads for the blue past the drop-off. This
// file is the brains only; the body is built in src/creatures/hammerhead.js
// and can be inspected alone on the /components page.
//
// In Kimbe Bay the scalloped hammerheads are the sharks of the seamounts:
// seen regularly at Inglis Shoal and commonly at North Emma, coming up out
// of deep water in schools to circle the pinnacle by day and dispersing at
// dusk to hunt offshore. The cove has no seamount, but it has the foot of
// its drop-off: the 14 m floor just inside the swim fence, where the sea
// fog eats everything past thirty metres. So on most days, from first light
// to dusk, four to eight hammerheads circle a slow loop there — a loop sized
// to the fog, so that a diver who swims out to the edge meets them the way
// a diver really does: dark shapes at the limit of the visibility first,
// each one resolving as it comes round toward you (the wide head, the tall
// dorsal cutting the water) and dissolving again as it turns away. The
// underwater fog (underwater.js) owns that look; this file only keeps the
// loop's near side inside it and its far side beyond it.
//
// They are wary, not aggressive. The school keeps a steady distance from
// the diver: come inside its standoff and the whole loop slides away from
// you, out along the bearing and then along the contour once it reaches the
// torn edge of the floor, and no individual ever comes inside a few metres
// (a per-shark keep-out handles the sprinter). You can never quite reach
// them; that is the experience.
//
// Seed notes: which days the school is in, when it arrives and leaves, how
// many come and which way they circle all come off a lazy day-indexed walk
// of the 'hammerheads' sub-stream (deterministic however you arrive at a
// day, exactly like the whale shark's calendar); the loop's home bearing
// and each animal's size and station come off the same stream at build.
// Everything at runtime rolls Math.random() or nothing at all, so the
// update is gate-legal: it banks skipped dt when the diver is out of the
// water and far off, and hands it over on wake.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';
import { uniforms, DAY_CYCLE_SECONDS } from '../core/env.js';
import { islandHeight, shoreRadius } from './island.js';
import { holdUnder, swimBody } from './swim.js';
import { SUNRISE_TOD, SUNSET_TOD } from './sky.js';
import {
  hammerheadGeometry, hammerheadMaterial, poseAttribute, HAMMERHEAD_LEN,
} from '../creatures/hammerhead.js';

const MAX_N = 8;          // the buffer holds a full school; the day picks how many swim
const HOME_D = 74;        // the loop's centre, metres past the shoreline: the 14 m floor
const LOOP_R = 11;        // the loop's radius, sized to the sea fog (see above)
const STANDOFF = 24;      // the school slides off when the diver is this close to its centre
const MIN_D = 60, MAX_D = 98; // the centre keeps between the drop-off and the floor's torn edge
const SLIDE = 1.9;        // m/s the loop eases away at (a swimmer's pace)
const BURST = 7.0;        // and the pace it bolts at with a diver deep inside the standoff
const HOMING = 0.35;      // m/s it drifts back home at once the pressure is off
const CRUISE = 1.35;      // m/s around the loop: a stiff, purposeful cruise
const BEAT = 0.50;        // tail-beat cycles/s at that cruise
const KEEP = 6.0;         // metres no shark comes inside of the diver
const FAR_OFF = 70;       // arriving and leaving, the loop slides this far out along the bearing
const T_IN = 50, T_OUT = 50; // seconds spent sliding in and out
const SCHOOL_P = 0.72;    // share of days the school comes in at all
const FLOOR_MIN = -10.5;  // the loop wants at least this much water under it (the cay says no)

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// a stream of its own per day, mixed from the sub-seed, so what a day does
// never depends on how you arrived at it (whaleshark.js, volcano.js)
function daySeed(base, n) {
  let h = (base ^ Math.imul(n | 0, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 2246822519) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 3266489917) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

// `obstacles` are the discs the loop must keep clear of on the drop-off (the
// deep garden, the drowned stones): { x, z, r }.
export function buildHammerheads(player, sky, obstacles = []) {
  const group = new THREE.Group();
  group.name = 'hammerheads';
  group.visible = false;

  const { geo, extent } = hammerheadGeometry();
  const pose = poseAttribute(geo, MAX_N);
  const inst = new THREE.InstancedMesh(geo, hammerheadMaterial(), MAX_N);
  inst.name = 'hammerheadSchool';
  inst.frustumCulled = false; // the loop is 25 m wide; visibility is by distance below
  group.add(inst);
  // room over and under the spine: measured extents padded for the bank and
  // the tail's flex, plus how far off the bottom it likes to ride
  const body = swimBody(extent.up, extent.down, 0.5, 0.3);

  // ---- the stream: the home bearing, and every animal's own numbers ----
  const base = subSeed('hammerheads');
  const rand = mulberry32(base);
  const ringClear = (az) => {
    // deep water under the whole loop, and clear of the gardens and stones
    const sr = shoreRadius(az);
    const cx = Math.cos(az) * (sr + HOME_D), cz = Math.sin(az) * (sr + HOME_D);
    let worst = -Infinity;
    for (let k = 0; k <= 16; k++) {
      const a = (k / 16) * Math.PI * 2, rr = k === 16 ? 0 : LOOP_R * 1.25;
      const h = islandHeight(cx + Math.cos(a) * rr, cz + Math.sin(a) * rr);
      if (h > worst) worst = h;
    }
    for (const ob of obstacles) {
      if (!ob) continue;
      if (Math.hypot(cx - ob.x, cz - ob.z) < (ob.r || 0) + LOOP_R * 1.25 + 4) worst = 1e9;
    }
    return worst;
  };
  let homeAz = 0, bestWorst = Infinity;
  for (let i = 0; i < 48; i++) {
    const az = rand() * Math.PI * 2;
    const worst = ringClear(az);
    if (worst < bestWorst) { bestWorst = worst; homeAz = az; }
    if (worst <= FLOOR_MIN) break;
  }
  const sharks = [];
  for (let i = 0; i < MAX_N; i++) {
    sharks.push({
      rr: 0.82 + rand() * 0.36,          // its own radius on the loop
      dz: (rand() - 0.5) * 2.2,           // its own depth line
      bobPh: rand() * Math.PI * 2,
      headPh: rand() * Math.PI * 2,
      headAmp: 0.09 + rand() * 0.05,      // radians of head swing
      headF: 0.15 + rand() * 0.07,        // swings per second
      rate: 0.92 + rand() * 0.16,         // tail-beat rate against the school's
      size: 0.85 + rand() * 0.30,         // 2.55 to 3.45 m of shark
      phi: (i / MAX_N) * Math.PI * 2 + (rand() - 0.5) * 0.3,
      beat: rand() * Math.PI * 2,
      kx: 0, kz: 0,                       // the keep-out shove
      y: null, yaw: 0, pitch: 0, roll: 0,
      px: 0, py: 0, pz: 0, fresh: true,
      pos: new THREE.Vector3(),
    });
  }

  // ---- the calendar ----
  const marks = new Map();
  let forced = null, forceN = 0, hushed = -1;
  function makePlan(day, always = false) {
    const r = mulberry32(daySeed(base, day));
    const school = r() < SCHOOL_P || always;
    // in at first light, out around sunset: the real animal's day at a seamount
    const startTod = SUNRISE_TOD - 0.012 + r() * 0.05;
    const endTod = SUNSET_TOD - 0.025 + r() * 0.03;
    const count = 4 + Math.floor(r() * 5);
    const dir = r() < 0.5 ? 1 : -1;
    const azJit = (r() - 0.5) * 0.5;
    return { school, startTod, T: (endTod - startTod) * DAY_CYCLE_SECONDS, count, dir, azJit };
  }
  function planFor(n) {
    if (n < 0 || n === hushed) return null;
    if (!marks.has(n)) marks.set(n, makePlan(n));
    const p = marks.get(n);
    return p.school ? p : null;
  }
  // which plan owns this moment, and how far into it we are
  function resolve() {
    const d = sky.dayTime();
    if (forced) {
      const u = (d - forced.start) * DAY_CYCLE_SECONDS;
      if (u >= 0 && u <= forced.plan.T) return { plan: forced.plan, u };
      forced = null;
    }
    const day = Math.floor(d);
    const p = planFor(day);
    if (p) {
      const u = (d - day - p.startTod) * DAY_CYCLE_SECONDS;
      if (u >= 0 && u <= p.T) return { plan: p, u };
    }
    return null;
  }

  // ---- the loop's centre ----
  const off = new THREE.Vector2();   // where the diver has pushed the loop to
  // the live centre, seeded on the home loop so the readers and the view
  // helper have somewhere sensible to point before the first update runs
  const C = new THREE.Vector3(
    Math.cos(homeAz) * (shoreRadius(homeAz) + HOME_D), 0,
    Math.sin(homeAz) * (shoreRadius(homeAz) + HOME_D));
  let frame = 0, bank = 0;
  const _q = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _qr = new THREE.Quaternion(),
    _up = new THREE.Vector3(0, 1, 0), _zAxis = new THREE.Vector3(0, 0, 1),
    _xAxis = new THREE.Vector3(1, 0, 0), _m = new THREE.Matrix4(), _s = new THREE.Vector3();

  function update(t, dt) {
    frame++;
    const live = resolve();
    if (!live) {
      if (group.visible) group.visible = false;
      return;
    }
    const { plan, u } = live;
    const az = homeAz + plan.azJit;
    const sr = shoreRadius(az);
    const ox = Math.cos(az), oz = Math.sin(az);   // outward along the bearing
    const tx = -oz, tz = ox;                        // and along the contour

    // arriving and leaving: the whole loop slides in from the deep along the
    // bearing and back out again, its depth line sinking with it
    const inK = 1 - sstep(0, T_IN, u), outK = sstep(plan.T - T_OUT, plan.T, u);
    const dOff = FAR_OFF * (inK + outK);

    // ---- wary: the loop slides away from the diver ----
    // measured on the LIVE centre, ramps and all: wherever the loop is, a
    // diver inside its standoff pushes it away
    const lx = ox * (sr + HOME_D + dOff) + off.x, lz = oz * (sr + HOME_D + dOff) + off.y;
    const pdx = lx - player.pos.x, pdz = lz - player.pos.z;
    const pd = Math.hypot(pdx, pdz);
    // the gate: out of the water and far off, tick every eighth frame on the
    // banked time (nothing here draws a seeded rand)
    const awake = player.swimming || pd < 120;
    if (!awake) {
      bank += dt;
      if (frame & 7) return;
      dt = Math.min(bank, 0.5);
      bank = 0;
    }
    // Tuned so a swimmer at cruise pace (2.7 m/s) is held about 18 m from
    // the centre (the near side of the loop 7 m off) and a sprinter (4.7)
    // about 15 m, where the per-shark keep-out below takes over: hang at the
    // standoff and the near sharks resolve out of the fog, the far ones stay
    // in it.
    const press = 1 - sstep(STANDOFF - 8, STANDOFF + 2, pd);
    if (press > 0) {
      // at the edge of the standoff the loop just eases off; a diver who
      // swims on into it startles the school into a burst no swimmer keeps
      // up with (a spooked hammerhead leaves at several body lengths a second)
      const burst = 1 - sstep(10, STANDOFF - 2, pd);
      const k = (SLIDE + (BURST - SLIDE) * burst) * press * dt;
      // straight away from the diver; a diver ON the centre is sent seaward
      const nx = pd > 1 ? pdx / pd : ox, nz = pd > 1 ? pdz / pd : oz;
      off.x += nx * k;
      off.y += nz * k;
    } else if (off.lengthSq() > 1e-6) {
      // the pressure is off: drift home at a walk
      const m = off.length(), back = Math.min(HOMING * dt, m);
      off.multiplyScalar((m - back) / m);
    }
    // keep the centre on the floor, between the drop-off and the torn edge of
    // the modelled sea bed; pressed against the outer limit, slide along the
    // contour instead, away from the diver's side of it
    const hx = ox * (sr + HOME_D) + off.x, hz = oz * (sr + HOME_D) + off.y;
    const azC = Math.atan2(hz, hx);
    const dC = Math.hypot(hx, hz) - shoreRadius(azC);
    if (dC > MAX_D || dC < MIN_D) {
      const fix = (dC > MAX_D ? MAX_D : MIN_D) - dC;
      off.x += Math.cos(azC) * fix; off.y += Math.sin(azC) * fix;
      if (dC > MAX_D && press > 0) {
        const side = Math.sign(pdx * tx + pdz * tz) || plan.dir;
        off.x += tx * side * SLIDE * press * dt;
        off.y += tz * side * SLIDE * press * dt;
      }
    }
    C.set(ox * (sr + HOME_D + dOff) + off.x, 0, oz * (sr + HOME_D + dOff) + off.y);

    // ---- visibility: by distance, and only what the fog leaves ----
    const cd = Math.hypot(C.x - player.pos.x, C.z - player.pos.z);
    inst.visible = cd < (player.submerged ? 80 : 170);
    inst.count = plan.count;
    if (!group.visible) group.visible = true;

    // ---- the school ----
    const tide = uniforms.uTide.value;
    const om = (CRUISE / LOOP_R) * plan.dir; // one angular speed: nobody overtakes
    for (let i = 0; i < plan.count; i++) {
      const s = sharks[i];
      s.phi += om * dt;
      const R = LOOP_R * s.rr;
      let x = C.x + Math.cos(s.phi) * R + s.kx;
      let z = C.z + Math.sin(s.phi) * R + s.kz;

      // the keep-out: a sprinter who catches the loop still gets no closer
      // than a few metres to any one animal
      const kdx = x - player.pos.x, kdz = z - player.pos.z;
      const kd = Math.hypot(kdx, kdz);
      if (kd < KEEP + 4 && kd > 1e-3) {
        const k = (1 - kd / (KEEP + 4)) * 7 * dt;
        s.kx += (kdx / kd) * k; s.kz += (kdz / kd) * k;
        x += (kdx / kd) * k; z += (kdz / kd) * k;
      }
      const relax = Math.exp(-dt * 0.6);
      s.kx *= relax; s.kz *= relax;

      // depth: a couple of metres off the floor on its own line, breathing a
      // little, hugging the bottom on the way in and out, never up into the
      // light (deep water is where these belong)
      const g = islandHeight(x, z);
      let want = g + 2.4 + s.dz + Math.sin(t * 0.35 + s.bobPh) * 0.35 - 1.5 * (inK + outK);
      want = Math.min(want, tide - 6);
      let y = holdUnder(want, x, z, g, body, s.size);
      if (s.y === null) s.y = y;
      s.y += (y - s.y) * Math.min(dt * 0.8, 1);
      // the easing lags the target: clamp the eased height too
      s.y = holdUnder(s.y, x, z, g, body, s.size);

      if (s.fresh) {
        // first frame: face along the loop rather than at the origin
        s.fresh = false;
        s.px = x + Math.sin(s.phi) * plan.dir * 0.05;
        s.pz = z - Math.cos(s.phi) * plan.dir * 0.05;
        s.py = s.y;
        s.yaw = Math.atan2(-(z - s.pz), x - s.px);
      }
      const mvx = x - s.px, mvz = z - s.pz, mvy = s.y - s.py;
      const mvh = Math.hypot(mvx, mvz);
      const yaw0 = s.yaw;
      if (mvh > 1e-5) {
        const targetYaw = Math.atan2(-mvz, mvx);
        let d = targetYaw - s.yaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        s.yaw += d * Math.min(dt * 2.5, 1);
        s.pitch += (clamp(Math.atan2(mvy, mvh), -0.25, 0.25) - s.pitch) * Math.min(dt * 2, 1);
      }
      // bank into the turn, off the heading's actual rate of change (the loop
      // is one long turn, so this settles to a steady lean toward its centre)
      const dYaw = Math.atan2(Math.sin(s.yaw - yaw0), Math.cos(s.yaw - yaw0));
      const yawRate = dt > 1e-4 ? dYaw / dt : 0;
      s.roll += (clamp(-yawRate * 2.2, -0.35, 0.35) - s.roll) * Math.min(dt * 1.5, 1);
      s.px = x; s.py = s.y; s.pz = z;
      s.pos.set(x, s.y, z);

      _q.setFromAxisAngle(_up, s.yaw);
      _q.multiply(_qp.setFromAxisAngle(_zAxis, s.pitch));
      _q.multiply(_qr.setFromAxisAngle(_xAxis, s.roll));
      _s.setScalar(s.size);
      _m.compose(s.pos, _q, _s);
      inst.setMatrixAt(i, _m);

      // the tail beats at whatever pace it is making ground at (the slide
      // away from you reads as the school quickening), and the head sweeps
      // as it scans, leaning a touch into the turn
      const spd = dt > 1e-4 ? mvh / dt : CRUISE;
      const gait = clamp(spd / CRUISE, 0.5, 2.0);
      s.beat += Math.PI * 2 * BEAT * s.rate * gait * dt;
      const head = s.headAmp * Math.sin(Math.PI * 2 * s.headF * t + s.headPh) - plan.dir * 0.03;
      pose.setXYZW(i, s.beat, 0.75 + 0.3 * gait, head, 0);
    }
    inst.instanceMatrix.needsUpdate = true;
    pose.needsUpdate = true;
  }

  function nextVisit(d) {
    for (let day = Math.floor(d); day < Math.floor(d) + 20; day++) {
      const p = planFor(day);
      if (p && day + p.startTod > d) {
        return { day, tod: +p.startTod.toFixed(3), inDays: +(day + p.startTod - d).toFixed(2) };
      }
    }
    return null;
  }

  function state() {
    const live = resolve();
    const d = sky.dayTime();
    const next = nextVisit(d);
    const home = { bearingDeg: Math.round((((homeAz * 180) / Math.PI) + 360) % 360), offshore: HOME_D };
    if (!live) return { present: false, home, next, lenM: HAMMERHEAD_LEN };
    const { plan, u } = live;
    const az = Math.atan2(C.z, C.x);
    let nearest = Infinity;
    for (let i = 0; i < plan.count; i++) {
      nearest = Math.min(nearest, sharks[i].pos.distanceTo(player.pos));
    }
    return {
      present: true,
      phase: u < T_IN ? 'arriving' : u > plan.T - T_OUT ? 'leaving' : 'circling',
      count: plan.count,
      circling: plan.dir > 0 ? 'clockwise' : 'anticlockwise', // seen from above, north up
      at: [Math.round(C.x), Math.round(C.z)],
      bearingDeg: Math.round((((az * 180) / Math.PI) + 360) % 360),
      offshore: Math.round(Math.hypot(C.x, C.z) - shoreRadius(az)),
      loopR: LOOP_R,
      depth: sharks[0].y === null ? null : +(uniforms.uTide.value - sharks[0].y).toFixed(1),
      nearestM: Number.isFinite(nearest) ? +nearest.toFixed(1) : null,
      sizesM: sharks.slice(0, plan.count).map((s) => +(HAMMERHEAD_LEN * s.size).toFixed(1)),
      secondsLeft: Math.round(plan.T - u),
      home, next,
    };
  }

  return {
    group,
    update,
    // the live animals (the journal's spotter walks these)
    get list() {
      const live = resolve();
      return live ? sharks.slice(0, live.plan.count) : [];
    },
    // Summon the school now, whatever the calendar says: it starts partway in
    // along the bearing so the first silhouettes show within half a minute,
    // and stays about eight minutes.
    visit() {
      const plan = makePlan(100000 + forceN++, true);
      plan.T = 480 + T_OUT;
      forced = { start: sky.dayTime() - (T_IN * 0.55) / DAY_CYCLE_SECONDS, plan };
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
    // where the loop's centre is (for the view helpers); 'away' between visits
    center() {
      const live = resolve();
      const y = sharks[0].y === null ? uniforms.uTide.value - 11 : sharks[0].y;
      return live
        ? { x: C.x, y, z: C.z, mode: 'here' }
        : { x: 0, y: 0, z: 0, mode: 'away' };
    },
  };
}
