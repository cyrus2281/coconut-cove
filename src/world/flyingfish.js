// Flying fish. Sprint along the surface over deep water and a handful of
// them erupt ahead of you: a short leap out of a swell, wings snapping open,
// then a long flat glide about a metre over the water, the odd tail-tap on a
// crest to buy another few metres, and a splash back in. Then nothing for
// three quarters of a minute, because the whole point is that it surprises
// you. Rarely one flushes off the sloop's bow with nobody there to see it.
//
// There is no physics here. Every fish is a closed form: an arc through the
// water plane (a bearing that drifts at a constant rate per metre), a speed
// model whose integral is written down rather than stepped, and a height
// profile measured NOT in world y but in metres above whatever the Gerstner
// surface is doing under it — so riding the swell costs nothing and the
// glide can never clip through a crest or hang over a trough. The one thing
// solved at spawn is the glide duration, and that is one division:
//
//   distance over the glide = T * (0.85 * vGlide + Σ boost * (1 - tapFrac))
//
// because the speed decay is written as a fixed fraction of the glide, not
// a fixed rate. Pick the length you want, divide, done.
//
// One InstancedMesh, one material, one draw call — and none at all while the
// school is down (the mesh hides between bursts). The school is a single
// pool: the sloop's flush yields to yours, since yours is the one with an
// audience.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';
import { uniforms } from '../core/env.js';
import { islandHeight } from './island.js';
import { seaSurfaceY } from './water.js';
import { boatBow } from './boat.js';
import { flyingFishAsset, flightAttribute } from '../creatures/flyingfish.js';
import { wigAttribute } from '../creatures/fishcraft.js';

const MAX = 12;            // the pool, and the biggest a burst can be
const COOLDOWN = 45;       // seconds between player bursts: a delight, not wallpaper
const MIN_DEPTH = 3.0;     // metres of water the school needs under it
const LAUNCH_DEPTH = 2.0;  // ...and under each individual launch point
const RUN_DEPTH = 1.6;     // shallower than this ahead and the glide ends early
const SPRINT = 3.8;        // m/s: Shift-swimming (SWIM_FAST is 4.7, cruise 2.7)
const ARM = 1.1;           // seconds of sustained sprint before they go up

const PRE = 0.9;           // seconds of underwater approach before the leap
const RISE = 0.30;         // the leap itself
const DIVE = 0.34;         // nose-down re-entry
const SINK = 0.55;         // back under, wings folding
const SUB_H = -0.32;       // metres under the surface while still swimming

const BOAT_COOLDOWN = 150; // the sloop's own quiet spell
const BOAT_CHANCE = 0.045; // ...then this per 4s check: roughly one per 4 min
const TAU = Math.PI * 2;

// how much sea stands over (x, z). The tide, not waterLevelAt: the interior
// lagoon is nobody's flyway, and its ~1.5m dish fails MIN_DEPTH on its own.
function seaDepth(x, z) {
  return uniforms.uTide.value - islandHeight(x, z);
}

// ---------------------------------------------------------------- the arcs
// Where a fish is after `s` metres along its own gently curving path.
function arcPoint(f, s, out) {
  if (Math.abs(f.turn) < 1e-5) {
    out.x = f.x0 + Math.cos(f.th0) * s;
    out.z = f.z0 + Math.sin(f.th0) * s;
    out.th = f.th0;
    return out;
  }
  const th = f.th0 + f.turn * s;
  out.x = f.x0 + (Math.sin(th) - Math.sin(f.th0)) / f.turn;
  out.z = f.z0 - (Math.cos(th) - Math.cos(f.th0)) / f.turn;
  out.th = th;
  return out;
}

// Metres travelled `tau` seconds after the leap (negative while still under).
function arcLen(f, tau) {
  if (tau < 0) return f.vSub * tau;
  if (tau < RISE) return f.vSub * tau + (f.vG - f.vSub) * tau * tau / (2 * RISE);
  const sR = f.vSub * RISE + (f.vG - f.vSub) * RISE * 0.5;
  const u = tau - RISE;
  if (u <= f.T) return sR + glideLen(f, u);
  const sG = sR + glideLen(f, f.T);
  const w = u - f.T;
  if (w < DIVE) return sG + f.vEnd * w;
  return sG + f.vEnd * DIVE + f.vEnd * 0.45 * Math.min(w - DIVE, SINK);
}

// The glide: a slow bleed of speed, stepped back up by each tail-tap.
function glideLen(f, u) {
  let s = f.vG * (u - f.kd * u * u * 0.5);
  for (let i = 0; i < f.taps.length; i++) {
    const tp = f.taps[i];
    if (u > tp.u) s += tp.b * (u - tp.u);
  }
  return s;
}

// The glide's own height, kept as its own function so the dive can start
// from wherever the glide actually left off. The undulation and the tap dips
// fade in over the first quarter second, so the top of the leap hands over to
// the glide without a step — on a short glide a tap can otherwise land close
// enough to the leap to snap the fish down by a body's depth in one frame.
//
// A tap is a swoop, not a stutter. Bottoming out at TAP_LOW puts the body a
// hand's width off the water, which is where the lower caudal lobe reaches it
// — but taken over a tenth of a second that is a 9 m/s plunge on a fish making
// 11 m/s forward, a 40-degree dive in the middle of what is supposed to be a
// flat glide. Spread over TAP_W it comes out around 20 degrees: a swoop down
// to scull and back up, which is the thing itself.
const TAP_W = 0.18, TAP_LOW = 0.15;
function glideH(f, u) {
  const mod = Math.min(u / 0.28, 1);
  let y = f.hMax + 0.09 * Math.sin(u * 4.1 + f.undPh) * mod;
  for (let i = 0; i < f.taps.length; i++) {
    const d = (u - f.taps[i].u) / TAP_W;
    y -= (f.hMax - TAP_LOW) * Math.exp(-d * d) * mod;
  }
  return y;
}

// Height above the sea surface — whatever the surface happens to be doing.
function height(f, tau) {
  if (tau < 0) return SUB_H - 0.25 * Math.min(-tau, 1); // rising from below
  if (tau < RISE) {
    const p = tau / RISE;
    return SUB_H + (f.hMax - SUB_H) * (1 - (1 - p) * (1 - p)); // arrives flat
  }
  const u = tau - RISE;
  if (u <= f.T) return glideH(f, u);
  const w = u - f.T;
  if (w < DIVE) return glideH(f, f.T) * Math.pow(1 - w / DIVE, 1.7);
  const p = Math.min((w - DIVE) / SINK, 1);
  return -0.8 * (1 - (1 - p) * (1 - p));
}

// Wings: folded in the water, thrown open on the way up, folded again as it
// puts its nose back in.
function flightK(f, tau) {
  if (tau <= 0) return 0;
  if (tau < RISE) return THREE.MathUtils.smoothstep(tau / RISE, 0, 0.55);
  const w = tau - RISE - f.T;
  if (w <= 0) return 1;
  return 1 - THREE.MathUtils.smoothstep(w / DIVE, 0.3, 1);
}

// Tail amplitude: swimming, then hammering out of the water, then still for
// the glide apart from the taps, then thrashing on re-entry. The beat does
// not stop the instant the tail clears the water, it runs down over a fifth
// of a second, which is also what keeps this continuous at the handovers.
function wigK(f, tau) {
  if (tau <= 0) return 1;
  if (tau < RISE) return 2.0;
  const u = tau - RISE;
  if (u <= f.T) {
    let a = 0.06 + 1.94 * Math.max(1 - u / 0.18, 0);
    for (let i = 0; i < f.taps.length; i++) {
      const d = (u - f.taps[i].u) / TAP_W;
      a += 1.7 * Math.exp(-d * d);
    }
    return a;
  }
  return 0.06 + 1.14 * Math.min((u - f.T) / (DIVE * 0.6), 1);
}

export function buildFlyingFish(player, audio) {
  const group = new THREE.Group();
  group.name = 'flyingfish';

  // the island's own stream: wing tremble phases and tail rates
  const seedRand = mulberry32(subSeed('flyingfish'));
  const asset = flyingFishAsset();
  wigAttribute(asset.geo, MAX, seedRand);
  const wig = asset.geo.getAttribute('aWig');
  wig.setUsage(THREE.DynamicDrawUsage);
  const { flight, attr: flightAttr } = flightAttribute(asset.geo, MAX);

  const mesh = new THREE.InstancedMesh(asset.geo, asset.mat, MAX);
  // The school casts nothing: a shadow on open water is invisible, so it also
  // carries no asset.depth twin — that would be one more compiled program for
  // every rebuildWorld() to leave behind. The /components studio does light
  // one, and disposes its own copy.
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.count = 0;
  group.add(mesh);

  // one stream for the shape of every burst, another for the sloop's dice,
  // so the islands stay comparable however long you swim
  const burstRand = mulberry32(subSeed('flyingfishBurst'));
  const diceRand = mulberry32(subSeed('flyingfishBoat'));

  const school = { active: false, where: '', start: 0, n: 0, life: 0, fish: [] };
  // boatCheck opens with a grace period: the sloop is not allowed to spend
  // the surprise in the first minute and a half of a session
  let armed = 0, lastPlayer = -1e9, lastBoat = -1e9, boatCheck = 90;
  let bursts = 0;

  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(),
    _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
  const _p = { x: 0, z: 0, th: 0 }, _p2 = { x: 0, z: 0, th: 0 };

  // a splash you can actually hear from here, or none at all
  function plop(x, z, base, reach) {
    if (!audio) return;
    const d = Math.hypot(x - player.pos.x, z - player.pos.z);
    if (d > reach) return;
    audio.splash(base * (1 - d / reach));
  }

  // Where a burst can start, looking out along `th`: the first deep water
  // ahead, or failing that the deepest bearing on a 70m ring. Sprinting at
  // the surface you are already standing in the answer (d = 0).
  function launchSite(fromX, fromZ, th) {
    for (let d = 0; d <= 140; d += 6) {
      const x = fromX + Math.cos(th) * d, z = fromZ + Math.sin(th) * d;
      if (seaDepth(x, z) >= MIN_DEPTH) return { x, z, th };
    }
    let best = null;
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * TAU;
      const x = fromX + Math.cos(a) * 70, z = fromZ + Math.sin(a) * 70;
      const dp = seaDepth(x, z);
      if (!best || dp > best.dp) best = { x, z, th: a, dp };
    }
    return best && best.dp >= MIN_DEPTH ? best : null;
  }

  function fire(t, where, site, opts) {
    const r = burstRand;
    const want = 5 + Math.floor(r() * 8); // 5-12
    const fan = opts.fan, near = opts.near, far = opts.far;
    const fish = [];
    for (let i = 0; i < want; i++) {
      const spread = want > 1 ? (i / (want - 1) - 0.5) * 2 : 0;
      const bear = site.th + spread * fan + (r() - 0.5) * 0.22;
      // biased toward the near end: a flush you watch from arm's length is
      // worth more than one that starts already shrinking
      let ahead = near + far * Math.pow(r(), 1.6);
      // a launch point wants water under it; walk it back in if it hasn't got any
      let x0 = 0, z0 = 0, ok = false;
      for (let k = 0; k < 5; k++) {
        x0 = site.x + Math.cos(bear) * ahead;
        z0 = site.z + Math.sin(bear) * ahead;
        if (seaDepth(x0, z0) >= LAUNCH_DEPTH) { ok = true; break; }
        ahead = Math.max(ahead - 2.5, 1.5);
      }
      if (!ok) continue;

      // the school parts around whatever startled it: the wings of the fan
      // carry on outward, so half of them cross the view instead of
      // shrinking away down the middle of it
      const th0 = bear + spread * 0.45 + (r() - 0.5) * 0.25;
      const turn = (r() - 0.5) * 0.010; // radians per metre: a whisper of curve
      const vG = 9 + r() * 4;
      const nTap = r() < 0.42 ? (r() < 0.35 ? 2 : 1) : 0;
      const fr = [], bo = [];
      for (let j = 0; j < nTap; j++) {
        fr.push(Math.min(0.24 + j * 0.38 + (r() - 0.5) * 0.14, 0.84));
        bo.push(1.4 + r() * 1.2);
      }
      let sumW = 0;
      for (let j = 0; j < nTap; j++) sumW += bo[j] * (1 - fr[j]);

      // 10-20m of glide, cut short if it would run up onto a shoal
      let L = 10 + r() * 10;
      for (let d = 4; d <= L; d += 3) {
        arcPoint({ x0, z0, th0, turn }, d, _p);
        if (seaDepth(_p.x, _p.z) < RUN_DEPTH) { L = Math.max(d - 3, 4); break; }
      }

      const T = L / (0.85 * vG + sumW);
      const kd = 0.3 / T; // 30% of the glide speed bled away over the glide
      const taps = [];
      for (let j = 0; j < nTap; j++) taps.push({ u: fr[j] * T, b: bo[j] });
      let sumB = 0;
      for (let j = 0; j < nTap; j++) sumB += bo[j];

      fish.push({
        x0, z0, th0, turn, taps, T, kd,
        vSub: 1.8 + r() * 0.9,
        vG,
        vEnd: vG * (1 - kd * T) + sumB,
        hMax: 0.75 + r() * 0.55,
        undPh: r() * TAU,
        size: 0.85 + r() * 0.5,
        lead: i * 0.055 + r() * 0.22,
        life: RISE + T + DIVE + SINK,
        glide: L,
        saidTap: false, saidEntry: false,
      });
    }
    if (fish.length < 3) return false;

    school.active = true;
    school.where = where;
    school.start = t;
    school.n = fish.length;
    school.fish = fish;
    school.life = 0;
    for (const f of fish) school.life = Math.max(school.life, f.lead + f.life);
    mesh.count = fish.length;
    mesh.visible = true;
    bursts++;
    // the flush itself: one ragged burst of water, not twelve
    plop(site.x, site.z, 0.30 + fish.length * 0.02, 70);
    // pose them now. The mesh is visible from this instant, and a fresh
    // InstancedMesh holds nothing but identities — twelve fish stacked at the
    // island's centre for one frame, if anything got to draw first.
    animate(t);
    return true;
  }

  function firePlayer(t) {
    const th = Math.atan2(-Math.cos(player.yaw), -Math.sin(player.yaw));
    const site = launchSite(player.pos.x, player.pos.z, th);
    if (!site) return false;
    return fire(t, 'player', site, { near: 3, far: 9, fan: 0.85 });
  }

  // The sloop's stem, read straight off her analytic lap (see boat.js) rather
  // than off whatever her group happened to be set to this frame — so this
  // does not care whether boat.update() has run yet.
  const _bowP = new THREE.Vector3(), _bowD = new THREE.Vector3();
  function fireBoat(t) {
    boatBow(t, _bowP, _bowD);
    return fire(t, 'boat',
      { x: _bowP.x + _bowD.x * 6, z: _bowP.z + _bowD.z * 6, th: Math.atan2(_bowD.z, _bowD.x) },
      { near: 4, far: 16, fan: 0.7 });
  }

  function animate(t) {
    for (let i = 0; i < school.n; i++) {
      const f = school.fish[i];
      const tau = t - school.start - f.lead;
      if (tau < -PRE || tau > f.life) {
        // not yet in the story, or done with it: nothing to draw
        _m.compose(_v.set(0, -60, 0), _q.identity(), _s.setScalar(0));
        mesh.setMatrixAt(i, _m);
        continue;
      }

      arcPoint(f, arcLen(f, tau), _p);
      const ground = islandHeight(_p.x, _p.z);
      const y = seaSurfaceY(_p.x, _p.z, ground) + height(f, tau);

      // attitude from where the same arc is a heartbeat later. The ground is
      // reused for both samples: 40cm apart, the sea floor has not moved.
      arcPoint(f, arcLen(f, tau + 0.05), _p2);
      const y1 = seaSurfaceY(_p2.x, _p2.z, ground) + height(f, tau + 0.05);
      const run = Math.hypot(_p2.x - _p.x, _p2.z - _p.z);
      const pitch = THREE.MathUtils.clamp(Math.atan2(y1 - y, Math.max(run, 1e-3)), -1.1, 1.1);
      const v = run / 0.05;
      const bank = Math.atan((v * v * f.turn) / 9.8);
      const air = flightK(f, tau);
      const roll = -bank + Math.sin(tau * 2.4 + f.undPh) * 0.07 * air;

      flight[i] = air;
      wig.setY(i, wigK(f, tau));

      // the tail sculling a crest, and the nose going back in
      const u = tau - RISE;
      if (!f.saidTap && f.taps.length && u >= f.taps[0].u) {
        f.saidTap = true;
        plop(_p.x, _p.z, 0.02, 22);
      }
      if (!f.saidEntry && u >= f.T + DIVE * 0.8) {
        f.saidEntry = true;
        plop(_p.x, _p.z, 0.06 + 0.1 * f.size, 55);
      }

      _e.set(roll, -_p.th, pitch); // model nose +x: yaw about y, pitch about z
      _q.setFromEuler(_e);
      _m.compose(_v.set(_p.x, y, _p.z), _q, _s.setScalar(f.size));
      mesh.setMatrixAt(i, _m);
    }
    mesh.instanceMatrix.needsUpdate = true;
    flightAttr.needsUpdate = true;
    wig.needsUpdate = true;

    if (t - school.start > school.life + 0.05) {
      school.active = false;
      mesh.visible = false;
      mesh.count = 0;
    }
  }

  function update(t, dt) {
    if (school.active) animate(t);

    // a sprint at the surface, held, over water with room under it
    const fast = player.swimming && !player.submerged
      && Math.hypot(player.vel.x, player.vel.z) > SPRINT;
    armed = fast && seaDepth(player.pos.x, player.pos.z) > MIN_DEPTH
      ? armed + dt
      : Math.max(armed - dt * 2, 0);
    // the sloop's flush gives way: this one has somebody watching it
    const free = !school.active || school.where === 'boat';
    if (armed > ARM && free && t - lastPlayer > COOLDOWN && firePlayer(t)) {
      lastPlayer = t;
      armed = 0;
    }

    // and once in a long while, nobody watching at all
    boatCheck -= dt;
    if (boatCheck <= 0) {
      boatCheck = 4;
      if (!school.active && t - lastBoat > BOAT_COOLDOWN
        && diceRand() < BOAT_CHANCE && fireBoat(t)) {
        lastBoat = t;
      }
    }
  }

  // __beach.flyingfish() — put a school up right now, cooldown and all
  function force(where = 'player') {
    const t = uniforms.uTime.value;
    const ok = where === 'boat' ? fireBoat(t) : firePlayer(t);
    if (!ok) return where === 'boat' ? 'no sloop to flush' : 'no deep water within reach';
    if (where === 'boat') lastBoat = t; else lastPlayer = t;
    armed = 0;
    const f = school.fish;
    return {
      where: school.where,
      count: school.n,
      at: [+f[0].x0.toFixed(1), +f[0].z0.toFixed(1)],
      glideM: [+Math.min(...f.map((q) => q.glide)).toFixed(1),
        +Math.max(...f.map((q) => q.glide)).toFixed(1)],
      taps: f.reduce((a, q) => a + q.taps.length, 0),
      seconds: +school.life.toFixed(2),
    };
  }

  return {
    group,
    update,
    force,
    school,
    ready: () => ({
      airborne: school.active,
      armed: +armed.toFixed(2),
      cooldown: Math.max(0, +(COOLDOWN - (uniforms.uTime.value - lastPlayer)).toFixed(1)),
      bursts,
    }),
  };
}
