// Restless nights on the volcano.
//
// The cone five kilometres out mostly just smokes — the cove sits in one of
// the volcanic arcs off New Guinea, where a smoking stratovolcano across the
// water is simply part of the view. But the seed picks one night in five to
// eight and makes that one eventful: the crater glow lifts
// off its usual smoulder and starts pulsing irregularly, the smoke column
// thickens, and every pulse underlights the base of the plume red.
//
// Then, a long moment later, you hear it. Sound crosses that water at 343
// m/s, so the swell from a pulse you watched reaches the beach about fifteen
// seconds after the light of it has already faded. The delay is the feature:
// nothing announces it, and the players who notice are the ones who work out
// that the two belong together. The morning after, ash hangs over the cove
// and burns that evening's dusk down into coppers.
//
// Nothing here owns geometry. The director writes two shared channels and
// the rest of the world reads them: uVent (0 calm → 1 at the top of a pulse)
// is what horizon.js works the plume and crater glow with, and uAsh (0..1)
// is what sky.js reddens the dusk with. The schedule is a pure function of
// the island seed and the night counter, so a given seed always rumbles on
// exactly the same nights, and any night can be evaluated from scratch —
// warp the clock, sleep through a day, reload, and it still holds.

import { uniforms, DAY_CYCLE_SECONDS } from '../core/env.js';
import { mulberry32 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';
import { SUNRISE_TOD, SUNSET_TOD } from './sky.js';

const SOUND = 343;          // m/s through warm sea air — the whole point
const GAP_MIN = 5, GAP_SPAN = 4;    // 5..8 quiet nights between restless ones
const FIRST_MIN = 2, FIRST_SPAN = 5; // the first one lands within a few nights

// how long the dark lasts, in seconds of world clock (sunset to sunrise)
const NIGHT_LEN = (1 - SUNSET_TOD + SUNRISE_TOD) * DAY_CYCLE_SECONDS;
// pulses keep to the properly dark middle of it, clear of both twilights
const PULSE_FROM = 40, PULSE_TO = NIGHT_LEN - 30;

// one pulse: a fast swell in the throat, then a slow sink back
const RISE = 0.7, TAU = 2.4, PULSE_LIFE = 9;

const sstep = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

// the shape of a single flare, `d` seconds after it began
const flare = (d) => (d < 0 || d > PULSE_LIFE
  ? 0
  : sstep(0, RISE, d) * Math.exp(-Math.max(d - RISE, 0) / TAU));

// A night belongs to the day it ENDS on: the clock wraps at tod 1.0 in the
// middle of the dark, so shift by the sunset hour before flooring and both
// halves of one night carry the same number. During the following daylight
// the count still names the night just gone, which is what the ash sunset
// is keyed off.
const nightIndex = (dayTime) => Math.floor(dayTime + (1 - SUNSET_TOD));
// where night n's dusk falls on the running clock
const duskOf = (n) => n - 1 + SUNSET_TOD;

// A stream of its own per night, mixed from the island's volcano sub-seed,
// so what a night DOES never depends on how you arrived at it.
function nightSeed(base, n) {
  let h = (base ^ Math.imul(n | 0, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 2246822519) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 3266489917) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

// What one restless night gets up to: how worked up it is overall, and the
// flares it throws, spaced unevenly enough that you can't count them out.
function makePlan(base, n) {
  const r = mulberry32(nightSeed(base, n));
  const pulses = [];
  let at = PULSE_FROM + r() * 25;
  while (at < PULSE_TO) {
    pulses.push({ at, size: 0.55 + r() * 0.45 });
    at += 18 + r() * 26;
  }
  return { night: n, intensity: 0.6 + r() * 0.4, phase: r() * 9, pulses };
}

// The unrest a plan is showing `u` seconds after its dusk. `extra` is for
// flares thrown in by hand from the console: they light the crater exactly
// as the scheduled ones do, or forcing one would rumble at nothing.
function ventOf(plan, u, t, extra) {
  const win = sstep(-8, 26, u) * (1 - sstep(NIGHT_LEN - 26, NIGHT_LEN + 18, u));
  if (win <= 0) return 0;
  const breathe = 0.6 * Math.sin(t * 0.31 + plan.phase) + 0.4 * Math.sin(t * 0.83 + 1.7);
  let pulse = 0;
  for (const p of plan.pulses) pulse += p.size * flare(u - p.at);
  for (const p of extra) pulse += p.size * flare(u - p.at);
  return Math.min(win * plan.intensity * (0.17 + 0.07 * breathe + pulse), 1);
}

// The ash sunset, `u` DAYS after the dusk that follows the restless night:
// the haze thickens through the afternoon, peaks over the sunset itself and
// is gone again by the middle of that night.
const ashCurve = (u) => sstep(-0.20, -0.06, u) * (1 - sstep(0.02, 0.17, u));

// The waveform, borrowed by the component viewer's restless-night pose. Same
// shape as a real night, on a tighter cadence: two flare trains beating
// against each other so a pulse lands every few seconds and never twice on
// the same beat, instead of the half-minute the island makes you wait.
export function demoVent(t) {
  const breathe = 0.6 * Math.sin(t * 0.31) + 0.4 * Math.sin(t * 0.83 + 1.7);
  const pulse = 0.85 * flare(t % 8.5) + 0.6 * flare((t % 13.7) - 3);
  return Math.min(0.17 + 0.07 * breathe + pulse, 1);
}

export function buildVolcano(sky, audio) {
  let base = 0;
  let rand = null;         // the walk that decides WHICH nights are restless
  let marks = new Map();   // night index → plan, for every night decided so far
  let cursor = 0;          // …and every night below this one has been
  let nextMark = 0;
  let dist = 5000;         // metres to the cone, straight off the horizon build
  let forced = null, forcedPlan = null, hushed = null;
  let extra = [];          // flares the debug hooks inject into tonight
  let prevNight = null, prevSince = 0;

  const V = { vent: 0, unrest: 0, ash: 0, heard: null };

  // Where the clock stands right now, in nights. Read live rather than off
  // the last frame, so the debug hooks still answer for the hour you just
  // warped to even if no frame has run since.
  function clock() {
    const d = sky.dayTime();
    const n = nightIndex(d);
    return { d, n, since: (d - duskOf(n)) * DAY_CYCLE_SECONDS };
  }

  // Roll the schedule for this island. Its own sub-stream, drawn nowhere
  // near the horizon's, so the skyline regrows byte-identical either way.
  function reseed(volcano) {
    base = subSeed('volcano');
    rand = mulberry32(base);
    marks = new Map();
    cursor = 0;
    nextMark = FIRST_MIN + Math.floor(rand() * FIRST_SPAN);
    forced = forcedPlan = hushed = null;
    extra = [];
    prevNight = null;
    if (volcano) dist = Math.max(Math.hypot(volcano.x, volcano.z), 1);
    uniforms.uVent.value = 0;
    uniforms.uAsh.value = 0;
  }

  // Is night n restless, and if so what does it do? Deciding a night walks
  // the schedule out to it once and remembers, so asking again is free and
  // asking out of order gives the same answer.
  function planFor(n) {
    if (n === hushed) return null;
    if (n === forced) return forcedPlan;
    if (n < 0) return null;
    while (cursor <= n) {
      if (cursor === nextMark) {
        marks.set(cursor, makePlan(base, cursor));
        nextMark = cursor + GAP_MIN + Math.floor(rand() * GAP_SPAN);
      }
      cursor++;
    }
    return marks.get(n) ?? null;
  }

  function nextRestless(from) {
    for (let n = Math.max(from, 0); n < from + 60; n++) if (planFor(n)) return n;
    return null;
  }

  // the low swell of one flare, leaving now, arriving when it arrives
  function heard(size, intensity) {
    const delay = dist / SOUND;
    if (audio) audio.rumble(delay, size * intensity);
    V.heard = { delay: +delay.toFixed(1), size: +size.toFixed(2) };
    return delay;
  }

  function update(dt, t) {
    const { d, n, since } = clock();
    const plan = planFor(n);

    // ---- act one: the crater works itself up ----
    const unrest = plan ? ventOf(plan, since, t, extra) : 0;
    // …but only after dark. A restless night is a night thing; by day the
    // column just smokes the way it always does.
    V.unrest = unrest;
    V.vent = unrest * uniforms.uNightF.value;
    uniforms.uVent.value = V.vent;

    // ---- act two: the sound of it, five kilometres behind the light ----
    // Fire on the crossing, not on proximity, so every flare rumbles exactly
    // once. A jump in the clock (a sleep, a warp) is resynced, not replayed:
    // that sound left hours ago.
    if (plan && n === prevNight && since > prevSince && since - prevSince < 4) {
      for (const p of plan.pulses) {
        if (p.at > prevSince && p.at <= since) heard(p.size, plan.intensity);
      }
      for (const p of extra) {
        if (p.at > prevSince && p.at <= since) heard(p.size, plan.intensity);
      }
    }
    if (n !== prevNight) extra = [];
    else if (extra.length) extra = extra.filter((p) => since - p.at < PULSE_LIFE);
    prevNight = n;
    prevSince = since;

    // ---- act three: the morning after ----
    // Ash from a restless night hangs over the cove through the next day and
    // burns that evening down. The dusk it colors opens the night AFTER the
    // restless one, so both the night just gone and the one before it get a
    // look in; they are never both restless, five nights apart at the least.
    let ash = 0;
    for (const m of [n - 1, n]) {
      const pl = planFor(m);
      if (pl) ash = Math.max(ash, pl.intensity * ashCurve(d - (m + SUNSET_TOD)));
    }
    uniforms.uAsh.value = V.ash = ash;
  }

  return {
    update,
    reseed,
    // debug: make tonight restless and throw a flare right now, so the pulse
    // is in front of you and its rumble is on its way
    rumble() {
      const { n, since } = clock();
      hushed = null;
      if (!planFor(n)) {
        forced = n;
        forcedPlan = makePlan(base, n);
      }
      const plan = planFor(n);
      extra.push({ at: since + 0.2, size: 0.85 });
      return {
        night: n,
        rumbleIn: +(dist / SOUND).toFixed(1) + 's',
        dist: Math.round(dist) + 'm',
        dark: +uniforms.uNightF.value.toFixed(2),
        intensity: +plan.intensity.toFixed(2),
      };
    },
    // debug: settle the mountain back down for tonight
    calm() {
      const { n } = clock();
      hushed = n;
      forced = forcedPlan = null;
      extra = [];
      uniforms.uVent.value = V.vent = V.unrest = 0;
      return { night: n, restless: false };
    },
    state() {
      const { n, since } = clock();
      const plan = planFor(n);
      // during the day the count still names the night just gone, so the
      // one to look forward to is the next one along
      const next = nextRestless(since > NIGHT_LEN ? n + 1 : n);
      return {
        night: n,
        restless: !!plan && since <= NIGHT_LEN,
        // where you are in the night: 0 at sunset, ~245 at sunrise
        sinceDusk: +since.toFixed(1),
        vent: +V.vent.toFixed(3),
        ash: +V.ash.toFixed(3),
        pulses: plan ? plan.pulses.length : 0,
        intensity: plan ? +plan.intensity.toFixed(2) : 0,
        rumbleDelay: +(dist / SOUND).toFixed(1),
        distM: Math.round(dist),
        nextRestless: next,
        nightsAway: next === null ? null : next - n,
        lastHeard: V.heard,
      };
    },
  };
}
