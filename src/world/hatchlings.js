// The other half of the turtle's night. She digs a nest and slips away
// (turtle.js); this file remembers where, and two or three days later, in the
// minutes around sunset, lets the clutch go.
//
// A boil runs on a clock, not on the player: first the sand over the chamber
// slumps into a dimple as they dig up from below, then they break out in
// pulses over a staggered minute, 30-60 of them, and scramble downslope with
// individually wiggling headings until the swash takes them. In the water the
// gait switches to the frenzy stroke and they swim out until the shelf drops
// away. Gulls hear it and come wheel over the nest, but this is menace and
// nothing more: every hatchling makes the water.
//
// The clutch is one instanced draw call however many of them are out (see
// buildHatchlingAsset in creatures/turtle.js), and nothing at all on the days
// no nest is going off; this file only decides where each one is going.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';
import { uniforms } from '../core/env.js';
import { islandNormal, islandNormalInto, shoreRadius, terrainHeight } from './island.js';
import { SUNSET_TOD } from './sky.js';
import { buildHatchlingAsset } from '../creatures/turtle.js';

const MAX_HATCH = 64;      // the instance budget; a clutch runs 30-60
const DIMPLE_S = 9;        // sand slumping before the first one is out
const BOIL_S = 62;         // the staggered minute they emerge over
// A 12-minute day spends its whole twilight in about twenty seconds, so the
// window opens well before the sun is down: the sand slumps in the last gold,
// the boil straddles sunset, and the stragglers cross the swash under the
// first stars — which is when a real clutch goes, the sand having cooled.
const DUSK_FROM = -0.058; // ~42 s before sunset…
const DUSK_SPAN = 0.028;   // …through ~22 s before it
const EMERGE_S = 1.15;     // pushing up through the last of the sand
const LATE_GRACE = 0.06;   // days late a nest may still fire (~43 s of clock)
const TRACK_EVERY = 6;     // only this fraction of them stitch tracks
const TRACK_STEP = 0.62;   // metres between stitches
// How high the body rides over the drawn ground. The plastron sits 8mm under
// the model origin and the flipper tips ~13mm, so this leaves the shell
// clearly proud of the sand with the oar tips just brushing it, which is what
// a crawling hatchling looks like. It is measured against terrainHeight(), not
// islandHeight() — on the smooth field the triangles swallow them whole.
const RIDE = 0.016;
const _steerN = new THREE.Vector3(); // per-steer normal scratch

// the slumped sand over the chamber: a lit-looking bowl painted into a decal
function dimpleTexture() {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const rand = mulberry32(0x5e57);
  // the bowl: shadowed floor easing out to nothing well before the rim, so
  // it never draws a hard circle on the sand
  const g = ctx.createRadialGradient(S * 0.5, S * 0.5, 2, S * 0.5, S * 0.5, S * 0.5);
  g.addColorStop(0, 'rgba(48,40,29,0.62)');
  g.addColorStop(0.3, 'rgba(56,47,35,0.44)');
  g.addColorStop(0.6, 'rgba(78,68,52,0.18)');
  g.addColorStop(0.85, 'rgba(96,84,64,0.04)');
  g.addColorStop(1, 'rgba(96,84,64,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  // the far wall of the pit catches what light is left
  const lit = ctx.createRadialGradient(S * 0.5, S * 0.32, 2, S * 0.5, S * 0.5, S * 0.44);
  lit.addColorStop(0, 'rgba(206,190,158,0.16)');
  lit.addColorStop(0.5, 'rgba(206,190,158,0.03)');
  lit.addColorStop(1, 'rgba(206,190,158,0)');
  ctx.fillStyle = lit;
  ctx.fillRect(0, 0, S, S);
  // sand thrown out over the lip: a soft, ragged halo, never a drawn ring
  for (let i = 0; i < 90; i++) {
    const a = rand() * Math.PI * 2;
    const rr = S * (0.3 + rand() * 0.18);
    const rad = 3 + rand() * 8;
    const spot = ctx.createRadialGradient(
      S * 0.5 + Math.cos(a) * rr, S * 0.5 + Math.sin(a) * rr, 0,
      S * 0.5 + Math.cos(a) * rr, S * 0.5 + Math.sin(a) * rr, rad);
    spot.addColorStop(0, 'rgba(202,188,156,0.085)');
    spot.addColorStop(1, 'rgba(202,188,156,0)');
    ctx.fillStyle = spot;
    ctx.fillRect(0, 0, S, S);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// grains kicked loose as each one breaks the surface
function buildGrains() {
  const N = 54;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(N * 3);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({
    color: 0xc9bd9c, size: 0.022, transparent: true, opacity: 0.9, depthWrite: false,
  });
  const pts = new THREE.Points(geo, mat);
  pts.visible = false;
  pts.frustumCulled = false;
  return { pts, pos, vel: new Float32Array(N * 3), life: new Float32Array(N).fill(-1), N };
}

export function buildHatchlings(footprints, birds, sky) {
  // its own sub-stream: adding the hatchery never shifts a draw the island
  // was already grown from
  const rand = mulberry32(subSeed('hatchlings'));

  const asset = buildHatchlingAsset(MAX_HATCH, rand);
  const inst = new THREE.InstancedMesh(asset.geo, asset.mat, MAX_HATCH);
  inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  inst.frustumCulled = false;
  inst.name = 'hatchlings';
  // between boils there is nothing to draw: the whole clutch costs one call
  // for the ~90 seconds a nest is going off, and nothing at all otherwise
  inst.visible = false;
  inst.count = 0;

  const dimple = new THREE.Mesh(
    new THREE.CircleGeometry(0.46, 22),
    new THREE.MeshBasicMaterial({
      map: dimpleTexture(), transparent: true, depthWrite: false, opacity: 0,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    })
  );
  dimple.geometry.rotateX(-Math.PI / 2);
  dimple.visible = false;
  dimple.renderOrder = 1;
  // A metre-wide disc laid flat on a beach buries half its rim, so every
  // vertex is dropped onto the drawn ground when a nest goes off. The flat
  // footprint is kept to re-conform from, since the geometry is reused.
  const dimpleFlat = Float32Array.from(dimple.geometry.attributes.position.array);
  function conformDimple(cx, cz, y0) {
    const pos = dimple.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = dimpleFlat[i * 3], vz = dimpleFlat[i * 3 + 2];
      pos.setY(i, terrainHeight(cx + vx, cz + vz) - y0 + 0.012);
    }
    pos.needsUpdate = true;
    dimple.geometry.computeBoundingSphere();
  }

  const grains = buildGrains();

  const group = new THREE.Group();
  group.name = 'hatchery';
  group.add(inst, dimple, grains.pts);

  // ---------------------------------------------------------------- state
  const nests = [];
  let nestId = 0;

  const babies = [];
  for (let i = 0; i < MAX_HATCH; i++) {
    babies.push({
      st: 'off', t0: 0, x: 0, y: 0, z: 0, az: 0, yaw: 0,
      wob: 0, wobRate: 0, speed: 0, swim: 0, k: 0, bias: 0,
      steerT: 0, sx: 1, sz: 0, nx: 0, ny: 1, nz: 0,
      trail: 0, side: 0, tracks: false,
    });
  }

  const boil = { on: false, nest: null, t: 0, n: 0, out: 0, tail: 0, last: null };

  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(),
    _s = new THREE.Vector3(), _e = new THREE.Euler(), _tilt = new THREE.Quaternion(),
    _up = new THREE.Vector3(0, 1, 0), _gn = new THREE.Vector3(),
    _zero = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < MAX_HATCH; i++) inst.setMatrixAt(i, _zero);
  inst.instanceMatrix.needsUpdate = true;

  // ----------------------------------------------------------- the clutch
  // She lays at night; they come up at dusk on the second or third day after.
  // the hour a clutch comes up: dusk, jittered inside the window
  function duskOn(day) {
    return day + SUNSET_TOD + DUSK_FROM + rand() * DUSK_SPAN;
  }

  function record(x, y, z, az) {
    const nest = {
      id: ++nestId, x, y, z, az,
      dug: sky.dayTime(),
      hatchOn: 0,
      hatched: false,
    };
    const delay = 2 + (rand() < 0.5 ? 1 : 0);
    nest.hatchOn = duskOn(Math.floor(nest.dug) + delay);
    nests.push(nest);
    if (nests.length > 6) nests.shift(); // only the recent seasons are kept
    return nest;
  }

  // stagger the emergences into pulses, then stretch the pulses to fill the
  // minute however many of them there are
  function schedule(n) {
    let acc = 0, i = 0;
    while (i < n) {
      const burst = Math.min(n - i, 3 + Math.floor(rand() * 9));
      for (let k = 0; k < burst; k++) babies[i++].t0 = acc + rand() * 2.4;
      acc += 4 + rand() * 9;
    }
    const scale = BOIL_S / Math.max(acc, 1);
    for (let k = 0; k < n; k++) babies[k].t0 = DIMPLE_S + babies[k].t0 * scale;
  }

  function erupt(nest) {
    if (!nest) return null;
    boil.on = true;
    boil.nest = nest;
    boil.t = 0;
    boil.n = 30 + Math.floor(rand() * 31); // 30-60, one clutch
    boil.out = 0;
    boil.tail = 0;
    nest.hatched = true;

    for (let i = 0; i < MAX_HATCH; i++) {
      const b = babies[i];
      b.st = i < boil.n ? 'wait' : 'off';
      b.swim = 0;
      b.trail = 0;
      b.tracks = i % TRACK_EVERY === 0;
      b.wob = rand() * Math.PI * 2;
      b.wobRate = 0.7 + rand() * 1.1;
      // a bearing each of its own, held the whole way down: without it the
      // clutch runs one shared fall line and arrives as a single blob
      b.bias = (rand() - 0.5) * 0.85;
      b.speed = 0.42 + rand() * 0.18;  // they sprint; nothing about this is casual
      b.steerT = rand() * 0.4;
      // Every slot starts hidden, not just the ones past the clutch size: a
      // hatchling still waiting its turn would otherwise be drawn in the pose
      // it held at the end of the last boil, stuck half in the sand out on
      // the beach until its own moment came round.
      inst.setMatrixAt(i, _zero);
    }
    schedule(boil.n);
    inst.count = boil.n;
    inst.visible = true;
    inst.instanceMatrix.needsUpdate = true;

    const y0 = terrainHeight(nest.x, nest.z);
    dimple.position.set(nest.x, y0, nest.z);
    conformDimple(nest.x, nest.z, y0);
    dimple.material.opacity = 0;
    dimple.visible = true;

    // the gulls hear it long before the first one is out
    if (birds && birds.mob) birds.mob(nest.x, nest.z, DIMPLE_S + BOIL_S + 55);
    return nest;
  }

  function endBoil() {
    boil.last = { clutch: boil.n, nest: boil.nest ? boil.nest.id : 0 };
    boil.on = false;
    boil.nest = null;
    for (let i = 0; i < MAX_HATCH; i++) {
      babies[i].st = 'off';
      inst.setMatrixAt(i, _zero);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.visible = false;
    inst.count = 0;
    dimple.visible = false;
  }

  // ------------------------------------------------------------- particles
  function puff(x, y, z, n) {
    let made = 0;
    for (let i = 0; i < grains.N && made < n; i++) {
      if (grains.life[i] > 0) continue;
      grains.life[i] = 0.45 + rand() * 0.3;
      grains.pos[i * 3] = x + (rand() - 0.5) * 0.05;
      grains.pos[i * 3 + 1] = y;
      grains.pos[i * 3 + 2] = z + (rand() - 0.5) * 0.05;
      grains.vel[i * 3] = (rand() - 0.5) * 0.5;
      grains.vel[i * 3 + 1] = 0.5 + rand() * 0.55;
      grains.vel[i * 3 + 2] = (rand() - 0.5) * 0.5;
      made++;
    }
    grains.pts.visible = true;
  }

  function updateGrains(dt) {
    let any = false;
    for (let i = 0; i < grains.N; i++) {
      if (grains.life[i] <= 0) continue;
      grains.life[i] -= dt;
      grains.vel[i * 3 + 1] -= 6.5 * dt;
      grains.pos[i * 3] += grains.vel[i * 3] * dt;
      grains.pos[i * 3 + 1] += grains.vel[i * 3 + 1] * dt;
      grains.pos[i * 3 + 2] += grains.vel[i * 3 + 2] * dt;
      any = true;
    }
    if (any) grains.pts.geometry.attributes.position.needsUpdate = true;
    else grains.pts.visible = false;
  }

  // --------------------------------------------------------------- the run
  // Head for the sea the way they really do: mostly straight down the fall
  // line, corrected outward so a dune hollow never traps one, and never in a
  // straight line — every hatchling wanders around its own bearing.
  function steer(b, dt) {
    b.steerT -= dt;
    if (b.steerT > 0) return;
    b.steerT = 0.35 + rand() * 0.25;
    const n = islandNormalInto(b.x, b.z, _steerN, 0.8);
    b.nx = n.x; b.ny = n.y; b.nz = n.z; // the shell sits on the sand it is on
    // the normal is (-dh/dx, 1, -dh/dz), so its xz *is* the downhill bearing
    let dx = n.x, dz = n.z;
    const dl = Math.hypot(dx, dz);
    const ox = Math.cos(b.az), oz = Math.sin(b.az);
    if (dl > 1e-4) { dx /= dl; dz /= dl; } else { dx = ox; dz = oz; }
    // the fall line leads, the radial keeps them honest about which sea
    let bx = dx * 0.5 + ox * 0.5;
    let bz = dz * 0.5 + oz * 0.5;
    const l = Math.hypot(bx, bz) || 1;
    bx /= l; bz /= l;
    const cb = Math.cos(b.bias), sb = Math.sin(b.bias);
    b.sx = bx * cb - bz * sb;
    b.sz = bz * cb + bx * sb;
  }

  function launch(b, nest) {
    // out of the chamber at a jittered spot, all of them from the one hole
    const a = rand() * Math.PI * 2;
    const r = Math.pow(rand(), 0.7) * 0.24;
    b.x = nest.x + Math.cos(a) * r;
    b.z = nest.z + Math.sin(a) * r;
    b.y = terrainHeight(b.x, b.z) - 0.085;
    b.az = nest.az + (rand() - 0.5); // its own read of where the sea is
    b.yaw = b.az;
    b.sx = Math.cos(b.az); b.sz = Math.sin(b.az);
    const n0 = islandNormal(b.x, b.z, 0.8);
    b.nx = n0.x; b.ny = n0.y; b.nz = n0.z;
    b.k = 0;
    b.st = 'emerge';
    boil.out++;
    puff(b.x, terrainHeight(b.x, b.z) + 0.02, b.z, 4);
  }

  function update(t, dt) {
    // any nest whose night has come, whether or not anyone is watching
    if (!boil.on) {
      const now = sky.dayTime();
      for (const nest of nests) {
        if (nest.hatched || now < nest.hatchOn) continue;
        // A sleep in the hammock (or a debug warp) can jump the clock clean
        // over the window. Rather than boil a nest at midnight, the clutch
        // holds another day and comes up at the next dusk.
        if (now - nest.hatchOn > LATE_GRACE) {
          nest.hatchOn = duskOn(Math.floor(now));
          if (nest.hatchOn <= now) nest.hatchOn = duskOn(Math.floor(now) + 1);
          continue;
        }
        erupt(nest);
        break;
      }
    }
    updateGrains(dt);
    if (!boil.on) return;

    boil.t += dt;
    const nest = boil.nest;
    const tide = uniforms.uTide.value;

    // the sand slumps in over the chamber, then holds while they come up
    const sink = Math.min(boil.t / DIMPLE_S, 1);
    // it deepens by darkening, never by scaling: the vertices are pinned to
    // the ground under them, and scaling would lift the rim off it
    dimple.material.opacity = sink * 0.9 * (1 - Math.min(boil.tail / 45, 1));
    if (boil.t < DIMPLE_S && rand() < dt * 3.5) {
      const px = nest.x + (rand() - 0.5) * 0.3, pz = nest.z + (rand() - 0.5) * 0.3;
      puff(px, terrainHeight(px, pz) + 0.02, pz, 2);
    }

    let alive = 0;
    _s.setScalar(1); // they are all built at true size; only the pose varies
    for (let i = 0; i < boil.n; i++) {
      const b = babies[i];
      if (b.st === 'off') continue;
      if (b.st === 'wait') {
        if (boil.t >= b.t0) launch(b, nest);
        else { alive++; continue; }
      }
      alive++;

      // exactly one height sample each per frame, taken after they move
      if (b.st === 'emerge') {
        const ground = terrainHeight(b.x, b.z);
        b.k += dt / EMERGE_S;
        b.y = ground - 0.085 + Math.min(b.k, 1) * (0.085 + RIDE);
        // scrabbling free: a hard yaw shake, the way they lever out
        b.yaw = b.az + Math.sin(b.k * 26) * 0.35 * (1 - b.k);
        if (b.k >= 1) { b.st = 'scramble'; b.k = 0; }
      } else if (b.st === 'scramble') {
        steer(b, dt);
        // its own wander around the bearing: they never run a straight line
        b.wob += dt * b.wobRate;
        const wig = Math.sin(b.wob) * 0.42 + Math.sin(b.wob * 2.3 + 1.1) * 0.16;
        const hx = b.sx * Math.cos(wig) - b.sz * Math.sin(wig);
        const hz = b.sz * Math.cos(wig) + b.sx * Math.sin(wig);
        const step = b.speed * dt;
        b.x += hx * step;
        b.z += hz * step;
        b.yaw = Math.atan2(hz, hx);
        const ground = terrainHeight(b.x, b.z);
        b.y = ground + RIDE;
        if (b.tracks) {
          b.trail += step;
          if (b.trail > TRACK_STEP) {
            b.trail = 0;
            b.side = 1 - b.side;
            footprints.stamp(b.x, b.z, ground, hx, hz, b.side, 2, 0.34);
          }
        }
        if (ground - tide < 0.02) { b.st = 'swim'; b.k = 0; }
      } else if (b.st === 'swim') {
        b.k += dt;
        b.swim = Math.min(b.k / 1.2, 1);
        b.wob += dt * b.wobRate * 0.6;
        const wig = Math.sin(b.wob) * 0.12;
        const hx = Math.cos(b.az + wig), hz = Math.sin(b.az + wig);
        const spd = 0.42 + b.swim * 0.34;
        b.x += hx * spd * dt;
        b.z += hz * spd * dt;
        b.yaw = Math.atan2(hz, hx);
        // riding out through the swash, then settling just under the surface
        const depth = tide - terrainHeight(b.x, b.z);
        const sink2 = THREE.MathUtils.clamp((depth - 0.3) / 1.6, 0, 1);
        b.y = tide - 0.03 - sink2 * 0.30 + Math.sin(t * 2.4 + b.wob) * 0.025 * (1 - sink2);
        const r = Math.hypot(b.x, b.z);
        if (r > shoreRadius(b.az) + 30 || depth > 2.6) {
          b.st = 'off';
          inst.setMatrixAt(i, _zero);
          alive--;
        }
      }

      if (b.st !== 'off') {
        _e.set(0, -b.yaw, Math.sin(b.wob * 2.1) * (b.st === 'swim' ? 0.22 : 0.1));
        _q.setFromEuler(_e);
        if (b.st !== 'swim') {
          _gn.set(b.nx, b.ny, b.nz);
          _q.premultiply(_tilt.setFromUnitVectors(_up, _gn));
        }
        _v.set(b.x, b.y, b.z);
        _m.compose(_v, _q, _s);
        inst.setMatrixAt(i, _m);
        asset.swim[i] = b.swim;
      }
    }
    inst.instanceMatrix.needsUpdate = true;
    asset.swimAttr.needsUpdate = true;

    // the beach empties; the dimple stays a while, then weathers over
    if (alive === 0 && boil.t > DIMPLE_S) {
      boil.tail += dt;
      if (boil.tail > 45) endBoil();
    }
  }

  function report() {
    const now = sky.dayTime();
    return {
      nests: nests.map((n) => ({
        at: [+n.x.toFixed(1), +n.z.toFixed(1)],
        dugOnDay: +n.dug.toFixed(2),
        hatchOnDay: +n.hatchOn.toFixed(2),
        daysLeft: n.hatched ? 0 : +(n.hatchOn - now).toFixed(2),
        hatched: n.hatched,
      })),
      today: +now.toFixed(2),
      boiling: boil.on,
      clutch: boil.on ? boil.n : 0,
      outSoFar: boil.on ? boil.out : 0,
      elapsed: boil.on ? +boil.t.toFixed(1) : 0,
      lastClutch: boil.last ? boil.last.clutch : 0,
    };
  }

  return {
    group, update, record, erupt, report, nests,
    boiling: () => boil.on,
    // force the next clutch out now, whatever the hour
    hatchNow(nest) {
      const pick = nest || nests.find((n) => !n.hatched) || nests[nests.length - 1];
      if (!pick) return null;
      pick.hatched = false;
      return erupt(pick);
    },
  };
}
