// The pond's frogs — three species, three stories, one chorus.
//
//   * White-lipped tree frogs cling to reed stems at the margin, one frog
//     one reed, and bark at dusk. Walk up and one swivels around its stem to
//     keep it between you, exactly the gecko's trick a hundred times smaller.
//   * Crab-eating frogs sit at the waterline or float spread-eagled with
//     their eyes out. Come close and they chain-hop in with a plop, glide
//     under the murk, and pop up somewhere else.
//   * Banded bullfrogs live off in the litter within earshot. Half-buried
//     by day, they emerge for night and rain, waddle in short hops, puff
//     into a ball when loomed over, and honk like cattle after a squall.
//
// The chorus is the brain's one shared idea: each species has an URGE (the
// tree frogs' is dusk, the crab-eaters' is night, the bullfrogs' is rain and
// the wet ground after it), each frog a duty threshold against it — the same
// stream-not-switch trick as the bats — and a call from one frog hurries its
// neighbours' timers, which is what makes a chorus antiphonal instead of a
// metronome. Any frog goes quiet with the player near; frogs are heard, not
// watched, and the silence that walks with you is the realism.
//
// Placement draws from this system's own subSeed('frogs') stream at build
// time only; everything at runtime rolls Math.random(), so none of this can
// disturb another system's seeded draws (and it stays gate-legal).

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';
import { uniforms } from '../core/env.js';
import {
  islandHeight, islandNormal, lagoonsInfo, lagoonDepth, biomeAt, caveNearBox,
} from './island.js';
import { MeshData } from './palms.js';
import { reedClump } from './scatter.js';
import { buildFrog, poseHind, poseArms, poseFloat } from '../creatures/frog.js';

const FAR = 85;        // pose work stops here; call SCHEDULING never does,
                       // so the chorus is audible before the pond is visible
const CALL_HUSH = 3.4; // frogs this close to the player do not sing
const SPOOK = 2.3;     // a crab-eater bolts for the water inside this
const LOOM = 1.9;      // a bullfrog puffs up inside this
const CALL_DUR = { whitelip: 0.55, crabeater: 0.5, chubby: 0.85 };
// one swim stroke: gather the legs, kick, then a long glide. The stroke
// clock drives the pose AND the speed, so the frog surges on the kick and
// bleeds way through the glide the way a real one does.
const KICK_FOLD = 0.30; // s spent drawing the legs up
const KICK_END = 0.45;  // the thrust ends here; the rest of the cycle glides

const _v1 = new THREE.Vector3();
const _P = new THREE.Vector3(), _T = new THREE.Vector3(), _R = new THREE.Vector3(),
  _right = new THREE.Vector3(), _fwd = new THREE.Vector3(),
  _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
const _X = new THREE.Vector3(1, 0, 0);

// A tree frog's perch: the ordinary reed clump the pond margin grows
// everywhere, plus one stout hand-drawn stem whose curve is KNOWN, so the
// frog can be clamped to the actual surface instead of hovering near it.
// The mesh is deliberately not windified — the frog cannot ride a
// vertex-shader sway, and a stem with a frog's weight on it is stilled.
export function buildPerch(rand, x, z, ground = islandHeight) {
  const data = new MeshData();
  reedClump(data, x, z, rand, ground);
  const y0 = ground(x, z) - 0.02;
  const hgt = 0.95 + rand() * 0.35;
  const lean = 0.14 + rand() * 0.12;
  const la = rand() * Math.PI * 2;
  const dirx = Math.cos(la) * lean, dirz = Math.sin(la) * lean;
  const w0 = 0.012;
  const SEGS = 5;
  for (const roll of [0, Math.PI / 2]) { // two crossed strips read as round
    const rows = [];
    const sa = Math.cos(la + Math.PI / 2 + roll), sb = Math.sin(la + Math.PI / 2 + roll);
    for (let s = 0; s <= SEGS; s++) {
      const tt = s / SEGS;
      const px = x + dirx * tt * tt * hgt, pz = z + dirz * tt * tt * hgt;
      const py = y0 + hgt * tt * (1 - lean * 0.3 * tt);
      const w = w0 * (1 - tt * 0.82);
      const col = [0.15 + tt * 0.24, 0.30 + tt * 0.2, 0.10 + tt * 0.07];
      rows.push([
        data.vert(_v1.set(px - sa * w, py, pz - sb * w), 0, tt, col, 0, 0),
        data.vert(_v1.set(px + sa * w, py, pz + sb * w), 1, tt, col, 0, 0),
      ]);
    }
    for (let s = 0; s < SEGS; s++) {
      data.quad(rows[s][0], rows[s][1], rows[s + 1][0], rows[s + 1][1]);
    }
  }
  const mesh = new THREE.Mesh(data.build(), new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.62, side: THREE.DoubleSide,
  }));
  mesh.castShadow = true;
  return {
    mesh, x, z,
    curve: (tt, out) => out.set(
      x + dirx * tt * tt * hgt,
      y0 + hgt * tt * (1 - lean * 0.3 * tt),
      z + dirz * tt * tt * hgt),
    tangent: (tt, out) => out.set(
      2 * tt * dirx * hgt, hgt * (1 - 0.6 * lean * tt), 2 * tt * dirz * hgt).normalize(),
    width: (tt) => w0 * (1 - tt * 0.82),
  };
}

export function buildFrogs(player, audio) {
  const group = new THREE.Group();
  group.name = 'frogs';
  const frogs = [];
  const lagoons = lagoonsInfo();
  if (!lagoons.length) {
    // no pond dug on this island: no fresh water, no frogs, and the audit
    // knows that is correct rather than a bug
    return {
      group, frogs, pond: null, update() {},
      chorus: () => 'no pond, no chorus', pos: () => [],
    };
  }
  const rand = mulberry32(subSeed('frogs'));

  // ---- placement samplers (seeded; build-time only) ----
  const margin = (L, fb0, fb1, r0, r1, tries = 40) => {
    for (let i = 0; i < tries; i++) {
      const a = rand() * Math.PI * 2;
      const rr = L.rW * (r0 + rand() * (r1 - r0));
      const x = L.x + Math.cos(a) * rr, z = L.z + Math.sin(a) * rr;
      const h = islandHeight(x, z);
      const fb = h - L.level;
      if (fb >= fb0 && fb <= fb1) return { x, z, h };
    }
    return null;
  };
  const inWater = (L) => {
    for (let i = 0; i < 30; i++) {
      const a = rand() * Math.PI * 2;
      const rr = L.rW * (0.2 + rand() * 0.45);
      const x = L.x + Math.cos(a) * rr, z = L.z + Math.sin(a) * rr;
      if (L.level - islandHeight(x, z) > 0.12) return { x, z };
    }
    return null;
  };
  const litter = (L) => {
    for (let i = 0; i < 60; i++) {
      const a = rand() * Math.PI * 2;
      const rr = L.rOuter * (1.15 + rand() * 0.95);
      const x = L.x + Math.cos(a) * rr, z = L.z + Math.sin(a) * rr;
      if (caveNearBox(x - 1, z - 1, x + 1, z + 1)) continue; // never over the cave's void
      const h = islandHeight(x, z);
      if (h < L.level + 0.08) continue;         // dry litter, above pond water
      if (islandNormal(x, z).y < 0.86) continue;
      const bio = biomeAt(x, z);
      if (bio.w.forest < 0.15 && bio.kind !== 'meadow') continue;
      if (bio.w.sand > 0.3) continue; // litter, never the beach fringe
      return { x, z, h };
    }
    return null;
  };

  function addFrog(species, L, seedIx) {
    const parts = buildFrog(species, seedIx);
    parts.group.scale.setScalar(0.88 + rand() * 0.28);
    group.add(parts.group);
    const f = {
      parts, species, pond: L,
      pos: parts.group.position, // live world position, for the audit
      p: new THREE.Vector3(), h: 0, yaw: rand() * Math.PI * 2,
      state: 'sit', timer: 1 + rand() * 4,
      ext: 0, squash: 0, puff: 0, emerge: 0,
      hopA: new THREE.Vector3(), hopB: { x: 0, z: 0, h: 0 }, hopK: 0, hopT: 0.42,
      fleeHops: 0, underT: 0, exit: null, kickPh: 0,
      calling: 0, callDur: CALL_DUR[species], callT: 2 + rand() * 6,
      duty: rand(), ph: rand() * Math.PI * 2,
      blinkT: 2 + rand() * 8, blink: 0,
      extras: null, vis: true,
    };
    frogs.push(f);
    return f;
  }

  lagoons.forEach((L, li) => {
    // tree frogs, one reed each; the sister pond keeps a smaller chorus
    const nTree = li ? 1 : 2 + (rand() < 0.5 ? 1 : 0);
    for (let i = 0; i < nTree; i++) {
      const spot = margin(L, -0.35, 0.12, 0.74, 1.2);
      if (!spot) continue;
      const perch = buildPerch(rand, spot.x, spot.z);
      group.add(perch.mesh);
      const f = addFrog('whitelip', L, li * 16 + i);
      f.state = 'cling';
      f.perch = perch;
      f.perchT = 0.52 + rand() * 0.14;
      // theta 0 faces the back landward: the side people walk on sees the
      // green frog, not a pale belly pressed to the stem
      f.thetaHome = (rand() - 0.5) * 1.1;
      f.theta = f.thetaHome;
      f.thetaT = f.thetaHome;
      f.press = 0;
      f.extras = [perch.mesh];
    }
    // crab-eaters at the waterline; some islands find them already afloat
    const nMarsh = li ? 2 : 3;
    for (let i = 0; i < nMarsh; i++) {
      const afloat = rand() < 0.38 ? inWater(L) : null;
      if (afloat) {
        const f = addFrog('crabeater', L, 32 + li * 16 + i);
        f.state = 'float';
        f.anchor = afloat;
        f.p.set(afloat.x, L.level, afloat.z);
        continue;
      }
      const spot = margin(L, 0.02, 0.3, 0.86, 1.5);
      if (!spot) continue;
      const f = addFrog('crabeater', L, 32 + li * 16 + i);
      f.p.set(spot.x, spot.h, spot.z);
      f.h = spot.h;
      f.home = { x: spot.x, z: spot.z };
    }
    // bullfrogs off in the litter, main pond only
    if (!li) {
      const nChub = 1 + (rand() < 0.4 ? 1 : 0);
      for (let i = 0; i < nChub; i++) {
        const spot = litter(L);
        if (!spot) continue;
        const f = addFrog('chubby', L, 64 + i);
        f.p.set(spot.x, spot.h, spot.z);
        f.h = spot.h;
        f.home = { x: spot.x, z: spot.z };
      }
    }
  });

  // ---- runtime helpers (Math.random from here on) ----
  const rnd = Math.random;

  // a short hop target near the frog, on ground its species accepts
  function hopSpot(f, ang, d0, d1) {
    for (let i = 0; i < 8; i++) {
      const a = ang + (rnd() - 0.5) * 1.6;
      const d = d0 + rnd() * (d1 - d0);
      const x = f.p.x + Math.sin(a) * d, z = f.p.z + Math.cos(a) * d;
      const h = islandHeight(x, z);
      if (f.species === 'chubby') {
        if (h < f.pond.level + 0.06) continue;
        if (Math.hypot(x - f.home.x, z - f.home.z) > 3.5) continue;
      } else {
        const fb = h - f.pond.level;
        if (fb < -0.02 || fb > 0.45) continue;
        if (Math.hypot(x - f.home.x, z - f.home.z) > 4.5) continue;
      }
      return { x, z, h, a };
    }
    return null;
  }

  // the first spot along a flee bearing deep enough to take a plunge —
  // hopSpot() can never land one (its freeboard floor is the waterline), so
  // without this a "dive" was only ever the blind fallback getting lucky
  function diveSpot(f, ang) {
    for (let s = 0.45; s <= 1.25; s += 0.1) {
      const x = f.p.x + Math.sin(ang) * s, z = f.p.z + Math.cos(ang) * s;
      const h = islandHeight(x, z);
      if (f.pond.level - h > 0.12) return { x, z, h };
    }
    return null;
  }

  function startHop(f, tgt, quick) {
    f.state = 'hop';
    f.hopA.copy(f.p);
    f.hopB = tgt;
    f.hopK = 0;
    f.hopT = quick ? 0.34 : 0.44;
    f.yaw = Math.atan2(tgt.x - f.p.x, tgt.z - f.p.z);
  }

  function placeGround(f, lift = 0) {
    f.parts.group.position.set(f.p.x, f.p.y + lift, f.p.z);
    f.parts.group.rotation.y = f.yaw;
  }

  // clamp the tree frog to its stem: up is the radial away from the stem's
  // core, forward the tangent up the stem, and theta walks it round
  function clingPlace(f) {
    const g = f.parts.group;
    f.perch.curve(f.perchT, _P);
    f.perch.tangent(f.perchT, _T);
    _R.set(f.perch.x - f.pond.x, 0, f.perch.z - f.pond.z).normalize();
    _R.addScaledVector(_T, -_R.dot(_T)).normalize(); // ⊥ the stem
    _q.setFromAxisAngle(_T, f.theta);
    _R.applyQuaternion(_q);
    const off = f.perch.width(f.perchT) + 0.0095 * g.scale.x * (1 - 0.35 * f.press);
    g.position.copy(_P).addScaledVector(_R, off);
    _right.crossVectors(_R, _T).normalize();
    _fwd.crossVectors(_right, _R).normalize();
    _m.makeBasis(_right, _R, _fwd);
    g.quaternion.setFromRotationMatrix(_m);
    // the head angles off the stem a little; pressed flat it does not
    _q.setFromAxisAngle(_X, -0.3 * (1 - f.press));
    g.quaternion.multiply(_q);
    f.p.copy(g.position);
  }
  for (const f of frogs) {
    if (f.state === 'cling') clingPlace(f);
    else if (f.state === 'float') {
      f.p.y = f.pond.level - 0.002;
      placeGround(f);
      poseFloat(f.parts, 1);
      f.parts.bodyG.rotation.x = -0.22;
    }
    else { f.p.y = f.h; placeGround(f); }
  }

  const shortWay = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

  function update(t, dt) {
    const nf = uniforms.uNightF.value;
    const rain = uniforms.uRain.value;
    const wet = uniforms.uRainWet.value;
    const storm = uniforms.uStorm.value;
    const dusk = THREE.MathUtils.smoothstep(nf, 0.04, 0.35);
    const urges = {
      whitelip: Math.min(1, dusk * (1 - storm * 0.35) + rain * 0.55),
      crabeater: Math.min(1, THREE.MathUtils.smoothstep(nf, 0.2, 0.7) * 0.85 + rain * 0.5),
      chubby: Math.min(1, rain * 1.3 + wet * 0.5),
    };
    const px = player.pos.x, pz = player.pos.z;

    for (const f of frogs) {
      const dx = px - f.pos.x, dz = pz - f.pos.z;
      const pd = Math.hypot(dx, dz);

      // ---- the chorus: scheduled whether or not anyone is looking ----
      const urge = urges[f.species];
      const mayCall =
        (f.species === 'whitelip' && f.press < 0.4) ||
        (f.species === 'crabeater' && (f.state === 'sit' || f.state === 'float')) ||
        (f.species === 'chubby' && f.emerge > 0.55 && f.state !== 'puff');
      if (f.calling > 0) {
        f.calling -= dt;
      } else if (f.callT > 0) {
        f.callT -= dt * (0.4 + urge); // waits melt faster as the urge climbs
      } else if ((urge > 0.12 + f.duty * 0.5 || f.force) && pd > CALL_HUSH && mayCall) {
        f.force = false;
        f.calling = f.callDur;
        f.callT = (2.2 + rnd() * 5.5) / Math.max(urge, 0.2);
        audio.croak(f.pos.x, f.pos.z, f.species);
        // a call hurries the neighbours: the antiphonal answer (most of the
        // time — an answer EVERY time locks the pond into a metronome)
        for (const o of frogs) {
          if (o !== f && o.species === f.species && o.callT > 1.8 && rnd() < 0.7) {
            o.callT = 0.7 + rnd() * 1.5;
          }
        }
      } else {
        f.callT = 0.4 + rnd() * 1.2; // urge too weak or hushed: check back soon
      }

      // ---- pose work only near the pond ----
      const vis = pd < FAR;
      if (vis !== f.vis) {
        f.vis = vis;
        f.parts.group.visible = vis;
        if (f.extras) for (const e of f.extras) e.visible = vis;
      }
      if (!vis) continue;

      f.timer -= dt;
      f.blinkT -= dt;
      if (f.blinkT <= 0) { f.blink = 0.16; f.blinkT = 5 + rnd() * 11; }
      if (f.blink > 0) f.blink -= dt;

      if (f.species === 'whitelip') {
        // shy of you, never leaving the reed: swivel to keep the stem between
        if (pd < 3.0) {
          const az = Math.atan2(f.perch.x - px, f.perch.z - pz); // away side
          _R.set(f.perch.x - f.pond.x, 0, f.perch.z - f.pond.z);
          const ref = Math.atan2(_R.x, _R.z);
          f.thetaT = shortWay(0, az - ref); // theta measured off the pond radial
        } else if (f.timer <= 0) {
          f.timer = 4 + rnd() * 9;
          if (rnd() < 0.5) f.thetaT = f.thetaHome + (rnd() - 0.5) * 0.8;
          if (rnd() < 0.25) f.perchT = THREE.MathUtils.clamp(f.perchT + (rnd() - 0.5) * 0.08, 0.5, 0.7);
        }
        const wantPress = pd < 1.3 ? 1 : 0;
        f.press += (wantPress - f.press) * Math.min(dt * 4, 1);
        const dth = shortWay(f.theta, f.thetaT);
        const step = dth * Math.min(dt * (pd < 3 ? 5 : 1.6), 1);
        if (Math.abs(step) > 1e-5 || Math.abs(f.press - (f.placedPress ?? -1)) > 1e-3) {
          f.theta += step;
          clingPlace(f);
          f.placedPress = f.press;
        }
        // a light grip pose, tightening as it presses
        poseHind(f.parts, 0.1 + 0.06 * f.press);
        for (const a of f.parts.arms) {
          a.pivot.rotation.x = -0.25 - 0.3 * f.press;
          a.pivot.rotation.z = 0.35 * a.side;
        }
      } else if (f.species === 'crabeater') {
        if (f.state === 'sit') {
          if (pd < SPOOK) {
            // bolt for the water, chaining hops until it is deep enough
            const toWater = Math.atan2(f.pond.x - f.p.x, f.pond.z - f.p.z);
            const tgt = diveSpot(f, toWater) || hopSpot(f, toWater, 0.5, 1.0)
              || { x: f.p.x + Math.sin(toWater) * 0.8, z: f.p.z + Math.cos(toWater) * 0.8, h: 0 };
            if (!tgt.h) tgt.h = islandHeight(tgt.x, tgt.z);
            f.fleeHops = 3;
            startHop(f, tgt, true);
          } else if (f.timer <= 0) {
            f.timer = 4 + rnd() * 8;
            const tgt = rnd() < 0.6 ? hopSpot(f, f.yaw, 0.3, 0.8) : null;
            if (tgt) startHop(f, tgt, false);
            else f.yaw += (rnd() - 0.5) * 0.7; // just resettle its facing
          }
          f.ext += (0 - f.ext) * Math.min(dt * 10, 1);
          f.p.y = f.h;
          placeGround(f);
        } else if (f.state === 'hop') {
          f.hopK += dt / f.hopT;
          const k = Math.min(f.hopK, 1);
          const e = THREE.MathUtils.smoothstep(k, 0.08, 1); // a beat of crouch first
          f.p.x = f.hopA.x + (f.hopB.x - f.hopA.x) * e;
          f.p.z = f.hopA.z + (f.hopB.z - f.hopA.z) * e;
          const gy = f.hopA.y + (f.hopB.h - f.hopA.y) * e;
          f.p.y = gy + Math.sin(Math.PI * e) * 0.14;
          f.ext = e < 0.3 ? e / 0.3 : 1 - (e - 0.3) * 0.9;
          placeGround(f);
          if (f.hopK >= 1) {
            f.h = f.hopB.h;
            f.squash = 1;
            const depth = f.pond.level - f.h;
            if (f.fleeHops > 0 && depth > 0.1) {
              // in it goes
              audio.plop(f.p.x, f.p.z, 0.6);
              f.state = 'under';
              f.underT = 4 + rnd() * 5;
              f.exit = null;
              f.fleeHops = 0;
            } else if (f.fleeHops > 0 && pd < SPOOK + 1.2 && --f.fleeHops > 0) {
              const toWater = Math.atan2(f.pond.x - f.p.x, f.pond.z - f.p.z);
              const tgt = diveSpot(f, toWater) || hopSpot(f, toWater, 0.5, 1.0);
              if (tgt) { startHop(f, tgt, true); } else { f.state = 'sit'; f.timer = 1; }
            } else {
              f.state = 'sit';
              f.fleeHops = 0;
              f.timer = 2 + rnd() * 6;
            }
          }
        } else if (f.state === 'float') {
          // spread-eagled with the head and back proud of the water: a frog
          // deeper than this is just pond (the sheet blends over it)
          f.p.x = f.anchor.x + Math.sin(t * 0.22 + f.ph) * 0.3;
          f.p.z = f.anchor.z + Math.cos(t * 0.17 + f.ph) * 0.3;
          f.p.y = f.pond.level - 0.002 + Math.sin(t * 1.6 + f.ph) * 0.0015;
          f.yaw += Math.sin(t * 0.11 + f.ph) * dt * 0.2;
          placeGround(f);
          poseFloat(f.parts, 1);
          f.parts.bodyG.rotation.x = -0.22; // nose and eyes riding out
          if (pd < 3.4) {
            audio.plop(f.p.x, f.p.z, 0.45);
            f.state = 'under';
            f.underT = 5 + rnd() * 5;
            f.exit = null;
          }
        } else if (f.state === 'under') {
          // a dark shape kicking and gliding under the murk. The route runs
          // through open water first and only then turns out to the bank:
          // the reed belt grows at rW 0.76-1.18, and a chord that hugs it
          // clips stem after stem, while a radial crossing is one body long.
          f.underT -= dt;
          if (!f.exit) {
            // the dry band between waterline and berm is a THIN ring, and the
            // player can stand over half of it: try hard for a distant bank,
            // then settle for a nearer one before giving up on land at all
            let ex = null;
            for (let i = 0; i < 24 && !ex; i++) {
              const a = rnd() * Math.PI * 2;
              const rr = f.pond.rW * (0.9 + rnd() * 0.55);
              const x = f.pond.x + Math.sin(a) * rr, z = f.pond.z + Math.cos(a) * rr;
              const h = islandHeight(x, z);
              const fb = h - f.pond.level;
              if (fb > 0.02 && fb < 0.45 && Math.hypot(x - px, z - pz) > (i < 12 ? 5 : 2.5)) {
                ex = { x, z, h, land: true };
              }
            }
            // no bank: it will surface mid-pond and float it out instead —
            // the old center fallback POPPED it onto the bed, a frog sitting
            // under eighty centimetres of water
            f.exit = ex
              || { x: f.pond.x, z: f.pond.z, h: islandHeight(f.pond.x, f.pond.z), land: false };
            // walk in off the bank until the water can hold a swimming frog:
            // that is where it surfaces. Gliding all the way to the LAND
            // point drove it through the rising bed like a mole.
            const cx = f.pond.x - f.exit.x, cz = f.pond.z - f.exit.z;
            const cl = Math.hypot(cx, cz) || 1;
            let sx = f.exit.x, sz = f.exit.z;
            for (let s = 0.12; s < 3.4; s += 0.12) {
              sx = f.exit.x + (cx / cl) * s;
              sz = f.exit.z + (cz / cl) * s;
              if (f.pond.level - islandHeight(sx, sz) > 0.07) break;
            }
            f.exitSwim = { x: sx, z: sz };
            const wr = f.pond.rW * 0.6;
            f.way = Math.hypot(sx - f.pond.x, sz - f.pond.z) > wr
              ? {
                x: f.pond.x + ((sx - f.pond.x) / Math.hypot(sx - f.pond.x, sz - f.pond.z)) * wr,
                z: f.pond.z + ((sz - f.pond.z) / Math.hypot(sx - f.pond.x, sz - f.pond.z)) * wr,
              }
              : null;
            f.kickPh = KICK_FOLD; // it hit the water mid-stroke: kick NOW
          }
          const tgt = f.way || f.exitSwim;
          const ddx = tgt.x - f.p.x, ddz = tgt.z - f.p.z;
          const d = Math.hypot(ddx, ddz);
          if (f.way && d < 0.3) f.way = null;
          // 0.32 clears the turn radius at full glide (spd/turn rate ≈ 0.31),
          // so an off-axis approach lands instead of orbiting the spot
          const arrived = !f.way && d <= 0.32;
          if (arrived) {
            // waiting out the scare tucked low in the shallows, legs gathered
            f.ext += (0.25 - f.ext) * Math.min(dt * 3, 1);
          } else {
            // the stroke clock: gather, kick, glide — legs and speed together
            const T = 1.05 + f.duty * 0.5;
            f.kickPh = (f.kickPh + dt) % T;
            const u = f.kickPh;
            let spd;
            if (u < KICK_FOLD) {
              const k = u / KICK_FOLD;
              f.ext = 0.95 - 0.8 * k;
              spd = 0.14;
            } else if (u < KICK_END) {
              const k = (u - KICK_FOLD) / (KICK_END - KICK_FOLD);
              f.ext = 0.15 + 0.85 * k;
              spd = 0.25 + 1.15 * k;
            } else {
              const k = (u - KICK_END) / (T - KICK_END);
              f.ext = 0.95;
              spd = 0.16 + 1.24 * (1 - k) * (1 - k);
            }
            // it swims where its nose points, and the nose comes round on a
            // damp, so the turn out of the dive is an arc rather than a snap
            f.yaw += shortWay(f.yaw, Math.atan2(ddx, ddz)) * Math.min(dt * 4.5, 1);
            const step = Math.min(spd * dt, d);
            f.p.x += Math.sin(f.yaw) * step;
            f.p.z += Math.cos(f.yaw) * step;
          }
          // cruise just under the sheet — a dark shape you can SEE streak
          // off — and climb the wall only at the shallow ends. Hugging the
          // bed hid it under a metre of murk, and on the dish's sloped walls
          // a 7cm body pivoting on its origin dipped its nose and heels into
          // the sand; up here the bed is never within reach. The ease turns
          // the dive and the climb-out into curves; the floor is hard.
          const bed = islandHeight(f.p.x, f.p.z);
          const cruise = Math.max(f.pond.level - 0.05, bed + 0.02);
          f.p.y += (cruise - f.p.y) * Math.min(dt * 6, 1);
          if (f.p.y < bed + 0.015) f.p.y = bed + 0.015;
          placeGround(f);
          poseHind(f.parts, f.ext);
          poseArms(f.parts, 0.35 + 0.35 * f.ext);
          f.parts.bodyG.rotation.x += (0.06 - f.parts.bodyG.rotation.x) * Math.min(dt * 5, 1);
          if (arrived && f.underT <= 0) {
            if (f.exit.land) {
              // pop out on the bank it was making for
              const ex = f.exit;
              f.p.set(ex.x, ex.h, ex.z);
              f.h = ex.h;
              f.home = { x: ex.x, z: ex.z };
              f.state = 'sit';
              f.timer = 2 + rnd() * 5;
              f.yaw = Math.atan2(f.pond.x - ex.x, f.pond.z - ex.z) + Math.PI; // facing away from open water
              audio.plop(f.p.x, f.p.z, 0.22);
              placeGround(f);
            } else {
              // up for air where it stands, eyes out, riding the sheet
              f.state = 'float';
              f.anchor = { x: f.p.x, z: f.p.z };
              f.p.y = f.pond.level - 0.002;
              audio.plop(f.p.x, f.p.z, 0.2);
            }
          }
        }
        if (f.state !== 'float' && f.state !== 'under') {
          poseHind(f.parts, f.ext);
          poseArms(f.parts, Math.max(0, f.ext - 0.25) * 1.2);
          f.parts.bodyG.rotation.x = 0;
        }
      } else { // chubby
        // day sinks it into the litter; night, rain and wet ground raise it
        const want = Math.min(1, Math.max(nf * 1.4, rain * 2.2, wet * 1.1, f.puff * 2));
        f.emerge += (want - f.emerge) * Math.min(dt * 0.5, 1);
        if (f.state === 'sit') {
          if (pd < LOOM) {
            f.state = 'puff';
          } else if (f.timer <= 0 && f.emerge > 0.7) {
            f.timer = 6 + rnd() * 9;
            const tgt = rnd() < 0.55 ? hopSpot(f, f.yaw + (rnd() - 0.5) * 2, 0.22, 0.5) : null;
            if (tgt) startHop(f, tgt, false);
          } else if (f.timer <= 0) {
            f.timer = 3 + rnd() * 5;
          }
          f.puff += (0 - f.puff) * Math.min(dt * 1.6, 1);
          f.ext += (0 - f.ext) * Math.min(dt * 10, 1);
        } else if (f.state === 'puff') {
          f.puff += (1 - f.puff) * Math.min(dt * 3, 1);
          if (pd > LOOM + 1.4) f.state = 'sit';
        } else if (f.state === 'hop') {
          f.hopK += dt / 0.5;
          const k = Math.min(f.hopK, 1);
          const e = THREE.MathUtils.smoothstep(k, 0.1, 1);
          f.p.x = f.hopA.x + (f.hopB.x - f.hopA.x) * e;
          f.p.z = f.hopA.z + (f.hopB.z - f.hopA.z) * e;
          const gy = f.hopA.y + (f.hopB.h - f.hopA.y) * e;
          f.p.y = gy + Math.sin(Math.PI * e) * 0.05; // a waddle-hop barely leaves the ground
          f.ext = (e < 0.35 ? e / 0.35 : 1 - (e - 0.35)) * 0.55;
          if (f.hopK >= 1) {
            f.h = f.hopB.h;
            f.state = 'sit';
            f.squash = 1;
            f.timer = 5 + rnd() * 8;
          }
        }
        if (f.state !== 'hop') f.p.y = f.h - 0.013 * (1 - f.emerge);
        placeGround(f, f.puff * 0.004);
        poseHind(f.parts, f.ext);
        for (const a of f.parts.arms) { // puffed up it stands tall on stiff arms
          a.pivot.rotation.x = -0.3 * f.puff;
          a.pivot.rotation.z = 0.2 * f.puff * a.side;
        }
      }

      // ---- shared dressing: sac, squash and puff, blink ----
      f.squash = Math.max(0, f.squash - dt * 6);
      const sacK = f.calling > 0 ? Math.sin(Math.PI * (1 - f.calling / f.callDur)) : 0;
      f.parts.sacG.scale.setScalar(0.55 + 1.25 * sacK);
      f.parts.bodyG.scale.set(
        1 + 0.2 * f.puff,
        (1 + 0.3 * f.puff) * (1 - 0.13 * f.squash) * (1 + 0.05 * sacK),
        1 + 0.12 * f.puff
      );
      const bk = f.blink > 0 ? 1 - Math.abs(1 - 2 * (1 - f.blink / 0.16)) : 0;
      for (const e of f.parts.eyes) e.scale.y = 1 - 0.85 * bk;
    }
  }

  return {
    group, update, frogs, pond: lagoons[0],
    // cue the whole chorus right now (whatever the hour or the weather)
    chorus() {
      frogs.forEach((f, i) => { f.force = true; f.calling = 0; f.callT = 0.05 + i * 0.3; });
      return frogs.length + ' frogs cued';
    },
    pos: () => frogs.map((f) => ({
      sp: f.species, state: f.state,
      at: [+f.pos.x.toFixed(1), +f.pos.z.toFixed(1)],
      calling: f.calling > 0,
    })),
  };
}
