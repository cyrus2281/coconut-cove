// The garden eels: one to three colonies of spotted garden eels standing on
// the open sand lanes between the coral gardens, each colony thirty to eighty
// pencils a body-length or two apart, every one of them facing into the swell
// and bowing as it passes. The character is the retreat — swim toward a colony
// and it sinks into the sand in a wave, the nearest eels first, down to just
// the heads and then gone; hold still and it comes back up, the far rows
// first. The bodies, the skin and the shader that slides each eel down its
// own burrow live in src/creatures/gardeneel.js.
//
// Placement draws only from a fresh subSeed('gardenEels') stream, off the
// reef's already-drawn cluster, meadow, den and prop data (output, never its
// stream), so the gardens are byte-identical with or without the eels. Each
// site's footprint is probed for gentle, level sand before it is taken: the
// garden skirts and the drop-off are lips, and a colony on a lip reads as
// eels standing on a wall. The runtime draws no seeded rand() at all — every
// per-eel nudge is baked at build — which is what lets the update gate on the
// sealife bands (asleep past 90 m banking the skipped dt, quarter rate from
// 26 m out). One InstancedMesh per colony, all sharing one material, and the
// only thing ever written after build is the emergence attribute.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';
import { islandHeight, seabedHeight, shoreRadius, cayCenter } from './island.js';
import { primarySwell } from './water.js';
import {
  gardenEelAssets, eelColonyMesh, stepEmergence, eelTarget, EEL_FAR, HEAD_OUT,
} from '../creatures/gardeneel.js';

const FAR2 = 90 * 90, MID2 = 26 * 26; // the sealife gating bands
const STILL = 0.35;   // m/s: slower than this and the diver is holding still
const DEPTH_HI = -3.0, DEPTH_LO = -6.8; // a colony centre's water (m)…
const DEPTH_HI_RELAXED = -2.4;          // …and the shallowest the fallbacks accept

export function buildGardenEels(player, reef) {
  const group = new THREE.Group();
  group.name = 'gardeneels';
  const rand = mulberry32(subSeed('gardenEels'));

  const clusters = reef.clusters, meadows = reef.meadows, deep = reef.deep;
  const props = reef.props || [];
  const dens = reef.eelDens || [];
  const cay = cayCenter();
  // every eel faces into the oncoming swell: local +x (the head's way) onto
  // the world direction the primary wave comes FROM
  const sw = primarySwell();
  const facing = { x: -sw.dx, z: -sw.dz };
  const faceYaw = Math.atan2(sw.dz, -sw.dx);

  const nWant = 1 + Math.floor(rand() * 3); // 1..3 colonies
  const colonies = [];

  // ---- the footprint probe ----
  // Centre in the colony band (three metres of water or more, first), clear
  // of every garden's skirt (the lone corals' furniture is dodged eel by eel
  // below), the meadows, the deep garden, the morays' dens, the cay and the
  // other colonies; then the ellipse itself sounded at a rim ring and a half
  // ring for depth, grade and spread. `pass` relaxes the gates when a lobed
  // shore leaves no perfect lane.
  function siteOk(cx, cz, a, b, ang, pass) {
    const h = islandHeight(cx, cz);
    if (h > (pass === 0 ? DEPTH_HI : DEPTH_HI_RELAXED) || h < DEPTH_LO) return false;
    const clear = pass === 0 ? 3.0 : pass === 1 ? 1.8 : 1.0;
    for (const c of clusters) if (Math.hypot(cx - c.x, cz - c.z) < c.r + clear + a) return false;
    for (const m of meadows) if (Math.hypot(cx - m.x, cz - m.z) < m.r + 1.5 + b) return false;
    if (deep && Math.hypot(cx - deep.x, cz - deep.z) < deep.r + a) return false;
    for (const d of dens) if (Math.hypot(cx - d.x, cz - d.z) < 6 + a) return false;
    if (Math.hypot(cx - cay.x, cz - cay.z) < 16 + a) return false;
    for (const o of colonies) if (Math.hypot(cx - o.x, cz - o.z) < a + o.a + 10) return false;
    if (pass >= 2) return true;
    // the shelf between the gardens is itself a ramp of roughly 1 in 3, and
    // the real animal lives on sand SLOPES: what the probe refuses is a lip,
    // a grade past that anywhere on the footprint, or a fall across the lane
    // that would put its two ends in different water
    const maxGrade = pass === 0 ? 0.36 : 0.5, maxSpread = pass === 0 ? 2.0 : 2.8;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    let lo = h, hi = h;
    for (let k = 0; k < 16; k++) {
      const th = (k / 16) * Math.PI * 2, f = k & 1 ? 1 : 0.55;
      const lx = Math.cos(th) * a * f, lz = Math.sin(th) * b * f;
      const hh = islandHeight(cx + lx * ca - lz * sa, cz + lx * sa + lz * ca);
      if (hh > -2.0 || hh < -7.2) return false;
      if (Math.abs(hh - h) / Math.hypot(lx, lz) > maxGrade) return false;
      lo = Math.min(lo, hh); hi = Math.max(hi, hh);
    }
    return hi - lo <= maxSpread;
  }

  // ---- one colony's eels ----
  function growColony(cx, cz, a, b, ang, pass) {
    const want = 30 + Math.floor(rand() * 51); // 30..80
    const sp = 0.36 + rand() * 0.16;           // a body-length or two apart
    const cap = Math.floor((Math.PI * a * b) / (sp * sp * 1.15));
    const n = Math.min(want, cap);
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const h0 = islandHeight(cx, cz);
    // the coral furniture that could stand inside this ellipse
    const near = props.filter((p) => Math.hypot(p.x - cx, p.z - cz) < a + p.r + 1);
    const pts = [];
    for (let i = 0; i < n * 40 && pts.length < n; i++) {
      const th = rand() * Math.PI * 2, f = Math.pow(rand(), 0.62); // thicker at the heart
      const lx = Math.cos(th) * a * f, lz = Math.sin(th) * b * f;
      const x = cx + lx * ca - lz * sa, z = cz + lx * sa + lz * ca;
      const h = islandHeight(x, z);
      if (h > -1.9 || h < -7.4 || Math.abs(h - h0) > 1.2) continue;
      if (pts.some((p) => Math.hypot(x - p.x, z - p.z) < sp)) continue;
      if (near.some((p) => Math.hypot(x - p.x, z - p.z) < p.r + 0.3)) continue;
      pts.push({ x, z });
    }
    const eels = pts.map((p) => ({
      x: p.x - cx, y: seabedHeight(p.x, p.z), z: p.z - cz, // seated on the drawn sand
      yaw: faceYaw + (rand() - 0.5) * 0.3,
      lean: 0.04 + rand() * 0.16, // the whole body tilted a little into the current
      size: 0.82 + rand() * 0.36,
      u0: 0.2 + rand() * 0.25,   // the straight rise, as a share of the body
      phi: 0.85 + rand() * 0.7,  // the arc the rest bends through
      phase: rand() * Math.PI * 2,
      ampK: 0.7 + rand() * 0.6,
      up: 0.78 + rand() * 0.22,  // how far out it stands when nothing is about
      jit: (rand() - 0.5) * 0.1, // its own nudge to the retreat thresholds
      rate: 0.85 + rand() * 0.3, // …and to how briskly it moves
    }));
    return { x: cx, z: cz, h: h0, a, b, ang, pass, n: eels.length, eels };
  }

  for (let pass = 0; pass < 3 && colonies.length < nWant; pass++) {
    for (let i = 0; i < 160 && colonies.length < nWant; i++) {
      const az = rand() * Math.PI * 2;
      const d = 12 + rand() * 30;
      const rr = shoreRadius(az) + d;
      const cx = Math.cos(az) * rr, cz = Math.sin(az) * rr;
      const a0 = 3.2 + rand() * 2.2;
      const a = pass ? a0 * 0.8 : a0;
      // lanes run along the shore, and short across the slope: a colony
      // follows a depth contour the way the real ones do
      const b = a * (0.4 + rand() * 0.22);
      const ang = az + Math.PI / 2 + (rand() - 0.5) * 0.5;
      if (!siteOk(cx, cz, a, b, ang, pass)) continue;
      const col = growColony(cx, cz, a, b, ang, pass);
      if (col.n < 24) continue; // too little clear sand here: let it go
      colonies.push(col);
    }
  }

  // ---- the meshes: one per colony, one material for all ----
  const assets = gardenEelAssets();
  for (const C of colonies) {
    const built = eelColonyMesh(C.eels, assets, { name: 'gardeneels' });
    built.mesh.position.set(C.x, 0, C.z);
    group.add(built.mesh);
    Object.assign(C, {
      mesh: built.mesh, emerge: built.emerge, attr: built.attr,
      skip: 0, tick: 0, allUp: true, force: null,
    });
  }

  // ---- the retreat ----
  // The diver's speed, on the world clock, and the calm clock: holding still
  // earns the colony's trust, a kick spends all of it.
  let lastX = NaN, lastY = 0, lastZ = 0, speedS = 0, calm = 0;

  function stepColony(C, dt, far) {
    const p = player.pos;
    const em = C.emerge;
    let dirty = false, allUp = true;
    for (let i = 0; i < C.n; i++) {
      const E = C.eels[i];
      let target;
      if (C.force) target = C.force === 'up' ? 1 : C.force === 'heads' ? HEAD_OUT : 0;
      else {
        // the nearest point of the diver's body column, not just the eye: a
        // wader over a shallow lane has an eye a full standing height up
        const ex = C.x + E.x, ez = C.z + E.z, ey = E.y + 0.15;
        const yNear = THREE.MathUtils.clamp(ey, p.y - 1.66, p.y);
        target = Math.min(eelTarget(Math.hypot(p.x - ex, yNear - ey, p.z - ez), far, calm, E.jit), E.up);
      }
      const e = stepEmergence(em[i], target, dt, E.rate);
      if (e !== em[i]) { em[i] = e; dirty = true; }
      if (e < E.up) allUp = false;
    }
    C.allUp = allUp;
    if (dirty) C.attr.needsUpdate = true;
  }

  function update(t, dt) {
    const p = player.pos;
    if (Number.isFinite(lastX) && dt > 0) {
      const sp = Math.hypot(p.x - lastX, (p.y - lastY) * 0.5, p.z - lastZ) / dt;
      speedS += (sp - speedS) * Math.min(dt * 5, 1);
    }
    lastX = p.x; lastY = p.y; lastZ = p.z;
    // patience is earned in one place: a kick, or arriving from anywhere
    // else, starts the clock over
    if (speedS < STILL) calm += dt;
    else calm = 0;
    // a fast swimmer is felt from further out
    const far = EEL_FAR + 2.5 * Math.min(speedS / 1.2, 1);
    const sub = player.submerged;
    for (const C of colonies) {
      const dx = C.x - p.x, dz = C.z - p.z;
      const d2 = dx * dx + dz * dz;
      // the eye under, the colony past the sea fog's 90 m: nothing to draw
      // (the reef's own bucket cull, for a family outside reef.group)
      C.mesh.visible = !sub || d2 < (90 + C.a) * (90 + C.a);
      if (d2 > FAR2) { C.skip = Math.min(C.skip + dt, 2); continue; }
      if (d2 > MID2 && (C.tick = (C.tick + 1) & 3) !== 0) {
        C.skip = Math.min(C.skip + dt, 2);
        continue;
      }
      const step = dt + C.skip;
      C.skip = 0;
      // fully up and nobody near enough to change that: nothing to write
      if (C.allUp && !C.force && d2 > (far + C.a + 0.5) * (far + C.a + 0.5)) continue;
      stepColony(C, step, far);
    }
  }

  const state = (i = 0) => {
    const C = colonies[i % Math.max(colonies.length, 1)];
    if (!C) return null;
    let up = 0, heads = 0, gone = 0;
    for (let k = 0; k < C.n; k++) {
      const e = C.emerge[k];
      if (e > 0.7) up++;
      else if (e <= 0.04) gone++;
      else if (e <= HEAD_OUT + 0.04) heads++;
    }
    return {
      colony: [+C.x.toFixed(1), +C.z.toFixed(1)], depth: +(-C.h).toFixed(1),
      lane: [+C.a.toFixed(1), +C.b.toFixed(1)], pass: C.pass, eels: C.n,
      up, heads, gone, lowering: C.n - up - heads - gone,
      calm: +calm.toFixed(1), forced: C.force,
    };
  };

  return {
    group, update, colonies, facing, assets, state,
    // pose the nth colony by hand: 'up' | 'heads' | 'gone', or null to hand
    // it back to the diver's distance
    force(i = 0, mode = 'gone') {
      const C = colonies[i % Math.max(colonies.length, 1)];
      if (!C) return 'no garden eels on this island';
      C.force = mode;
      C.allUp = false;
      return state(i);
    },
    // world positions of the nth colony's eels (x, z, sand height, size)
    eels(i = 0) {
      const C = colonies[i % Math.max(colonies.length, 1)];
      if (!C) return [];
      return C.eels.map((E) => ({ x: C.x + E.x, z: C.z + E.z, y: E.y, size: E.size }));
    },
  };
}
