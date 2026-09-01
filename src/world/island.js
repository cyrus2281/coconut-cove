// The island: analytic height field + terrain mesh + sand material.
// One height function is the single source of truth — it shapes the mesh,
// drives player collision, places props, and is baked to a texture that the
// water shader samples for depth (foam, color, wave damping).
//
// World v2: the island is ~5-6x wider than it used to be. The first ~32m
// inland of every sandy shore keeps the original beach profile (so the whole
// shore ecosystem — crabs, shells, palms, wet sand — carries over untouched),
// then the interior climbs into rolling hills and 2-3 real mountains. Seeded
// coast arcs turn stretches of shoreline into sea cliffs; the sandy gaps
// between them are where the beaches (and the swash zones) live.

import * as THREE from 'three';
import { Simplex2, mulberry32 } from '../core/rng.js';
import { uniforms } from '../core/env.js';
import { getSeed, subSeedOf } from '../core/seed.js';
import { swashUniforms, SWASH_GLSL } from './swash.js';
import {
  sandTextures, causticTexture, foamTexture, forestFloorTexture, rockTexture,
} from '../core/textures.js';

// Everything that defines this island's shape lives in one swappable state
// object, regrown from the master seed by reseedIsland(). The live island
// sits in S; peekIslandShape() briefly swaps in a foreign seed's shape (the
// message bottles read other islands' geography through it) and puts the
// live island back untouched.
const blankShape = () => ({
  noise: null,
  BASE_R: 0,
  LOBES: [],
  CAY_POS: { x: 0, z: 0 },
  LAGOONS: [],  // 1-2 interior freshwater ponds (sometimes the hunt fails)
  ARCS: [],     // sea-cliff coast sectors: { az, half, cliffH, riseW }
  CAVE: null,   // the one cave: spine stations + chambers (see reseedCave)
  PEAKS: [],    // mountains, summit first: { x, z, h, rx, rz, cosA, sinA, shelfR, bb }
  GAPS: [],     // sandy coast gaps between cliff arcs: { center, half }
  SHORE_RANGE: { min: 0, max: 0 },
  HMAP_HALF: 360, // world half-extent the baked maps cover (per island)
});
let S = blankShape();

const sstep = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};
const wrapAng = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const angDist = (a, b) => Math.abs(wrapAng(a - b));

// Lobed shoreline: nominal water's-edge radius for a given angle.
export function shoreRadius(theta) {
  let k = 1;
  for (const l of S.LOBES) k += l.a * Math.sin(l.n * theta + l.ph);
  return S.BASE_R * k;
}

export function cayCenter() { return { ...S.CAY_POS }; }

// ------------------------------------------------------------------ coast
// How cliff-y the coast is at an azimuth (0 = sandy beach, 1 = full sea
// cliff). Arcs never overlap (placement keeps them >1.15 rad apart), so the
// dominant arc's face height/width ride along in module scratch.
let _cH = 18, _cW = 12; // dominant arc params, set by cliffK()
function cliffK(theta) {
  let k = 0;
  for (const a of S.ARCS) {
    const f = 1 - sstep(a.half * 0.62, a.half, angDist(theta, a.az));
    if (f > k) { k = f; _cH = a.cliffH; _cW = a.riseW; }
  }
  return k;
}

export function coastInfo(az) {
  const k = cliffK(az);
  return { cliffK: k, sandy: k < 0.35, cliffH: _cH, riseW: _cW };
}

export function isSandyShore(az) { return cliffK(az) < 0.35; }

// The sea-cliff coast sectors themselves, as data ({ az, half, cliffH,
// riseW }) — the bottle notes describe foreign coasts with them.
export function coastArcs() { return S.ARCS.map((a) => ({ ...a })); }

// The sandy gaps between cliff arcs, widest first.
function computeGaps() {
  if (!S.ARCS.length) {
    S.GAPS = [{ center: 0, half: Math.PI }];
    return;
  }
  const sorted = [...S.ARCS].sort((a, b) => a.az - b.az);
  S.GAPS = [];
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i];
    const b = sorted[(i + 1) % sorted.length];
    const start = a.az + a.half;
    let span = (b.az - b.half) - start;
    if (i === sorted.length - 1) span += Math.PI * 2;
    if (span <= 0.05) continue;
    S.GAPS.push({ center: wrapAng(start + span / 2), half: span / 2 });
  }
  S.GAPS.sort((a, b) => b.half - a.half);
  if (!S.GAPS.length) S.GAPS = [{ center: 0, half: Math.PI }]; // can't happen, but never strand callers
}

// Widest sandy stretch of coast — where the spawn beach and swash zones live.
export function primaryGap() { return { ...S.GAPS[0] }; }

// A seeded azimuth guaranteed (keep-best) to land on sandy coast, as far as
// possible from cliff arcs and from any azimuths the caller wants avoided.
export function beachAz(rand, opts = {}) {
  const { avoid = [], sep = 0, margin = 0.12 } = opts;
  let best = 0, bestScore = -Infinity;
  for (let i = 0; i < 40; i++) {
    const az = rand() * Math.PI * 2;
    let clr = Infinity;
    for (const a of S.ARCS) clr = Math.min(clr, angDist(az, a.az) - a.half);
    let sepD = Infinity;
    for (const v of avoid) sepD = Math.min(sepD, angDist(az, v));
    const score = Math.min(clr - margin, sepD - sep);
    if (score > bestScore) { bestScore = score; best = az; }
  }
  return best;
}

// ------------------------------------------------------------------ peaks
export function peaks() { return S.PEAKS.map((p) => ({ ...p })); }

export function summitPos() {
  const P = S.PEAKS[0];
  return { x: P.x, z: P.z, h: P.h };
}

export function shoreRange() { return { ...S.SHORE_RANGE }; }
export function hmapHalf() { return S.HMAP_HALF; }

// ------------------------------------------------------------------ trails
// One seeded footpath crosses the island: beach trailhead → forest →
// (pond bank) → clifftop lookout → switchbacks up the mountain flank →
// the summit shelf. The polyline's height profile is grade-relaxed to
// ≤ ~16°, and islandHeight blends the ground onto it inside a ~3.6m
// ribbon — the path is CARVED, so it is walkable by construction.
let TRAILS = { paths: [], lookouts: [], trailheadAz: 0 };
let TRAILGRID = null; // { cell, half, cols, bins, segs } — null while growing
const MAX_GRADE = Math.tan((16 * Math.PI) / 180); // ≈ 0.287
const CARVE_IN = 1.7, CARVE_OUT = 3.6;            // bench half-widths
let _tqD = 0, _tqY = 0;                            // trailQueryFast scratch

function trailQueryFast(x, z) {
  const g = TRAILGRID;
  if (!g) return false;
  const ci = Math.floor((x + g.half) / g.cell);
  const cj = Math.floor((z + g.half) / g.cell);
  if (ci < 0 || cj < 0 || ci >= g.cols || cj >= g.cols) return false;
  const bin = g.bins[cj * g.cols + ci];
  if (!bin) return false;
  // nearest segment wins outright: ON any leg's centerline the path height
  // IS that leg's height, which is what keeps the walked grade equal to the
  // relaxed profile's. (A distance-weighted blend across nearby switchback
  // legs was tried and sawtoothed every hairpin.)
  let bestD2 = Infinity, bestY = 0;
  for (let k = 0; k < bin.length; k++) {
    const s = g.segs[bin[k]];
    const abx = s.bx - s.ax, abz = s.bz - s.az;
    let t = ((x - s.ax) * abx + (z - s.az) * abz) / s.len2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dx = x - (s.ax + abx * t), dz = z - (s.az + abz * t);
    const d2 = dx * dx + dz * dz;
    if (d2 < bestD2) { bestD2 = d2; bestY = s.ay + (s.by - s.ay) * t; }
  }
  if (bestD2 > 81) return false; // 9m: the widest a deep cut can flare
  _tqD = Math.sqrt(bestD2);
  _tqY = bestY;
  return true;
}

export function trailInfo() {
  return {
    paths: TRAILS.paths.map((p) => ({ kind: p.kind, pts: p.pts.map((q) => ({ ...q })) })),
    lookouts: TRAILS.lookouts.map((l) => ({ ...l })),
    trailheadAz: TRAILS.trailheadAz,
  };
}

// Distance to the nearest trail centerline + the path height there, or
// null when out of reach. Placement code keeps props off the path with it.
export function trailQuery(x, z) {
  return trailQueryFast(x, z) ? { d: _tqD, y: _tqY } : null;
}

// 1 at the trodden centerline → 0 at the ribbon edge (dirt for the shader).
export function trailMask(x, z) {
  if (!trailQueryFast(x, z)) return 0;
  const t = Math.min(Math.max((_tqD - 1.1) / (2.4 - 1.1), 0), 1);
  return 1 - t * t * (3 - 2 * t);
}

// Catmull-Rom through the waypoints, resampled to ~6m spacing.
function catmullChain(pts, step = 6) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(i - 1, 0)], p1 = pts[i];
    const p2 = pts[i + 1], p3 = pts[Math.min(i + 2, pts.length - 1)];
    const dist = Math.hypot(p2.x - p1.x, p2.z - p1.z);
    const n = Math.max(Math.ceil(dist / step), 1);
    for (let k = 0; k < n; k++) {
      const u = k / n, u2 = u * u, u3 = u2 * u;
      out.push({
        x: 0.5 * ((2 * p1.x) + (-p0.x + p2.x) * u
          + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * u2
          + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * u3),
        z: 0.5 * ((2 * p1.z) + (-p0.z + p2.z) * u
          + (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * u2
          + (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * u3),
      });
    }
  }
  out.push({ x: pts[pts.length - 1].x, z: pts[pts.length - 1].z });
  return out;
}

// Resample a polyline at a fixed spacing WITHOUT smoothing it. Catmull-Rom
// through a hairpin blows its tangents up and throws the curve hundreds of
// metres off the island, so a route that zigzags on purpose gets this instead
// and lets the contour slide do the rounding.
function linearChain(pts, step = 6) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const n = Math.max(Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / step), 1);
    for (let k = 0; k < n; k++) {
      const u = k / n;
      out.push({ x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u });
    }
  }
  out.push({ x: pts[pts.length - 1].x, z: pts[pts.length - 1].z });
  return out;
}

// A route from A to B long enough to be WALKED: when the climb needs more
// horizontal run than the direct line has, the line zigzags across the slope
// until it does. `need` is that run; n hairpins of lateral amplitude A give
// n * hypot(L/n, 2A) of path, which is solved for A here. The contour slide
// and the grade relax downstream then turn it into a real bench.
function paddedRoute(from, to, need, tr) {
  const dx = to.x - from.x, dz = to.z - from.z;
  const L = Math.hypot(dx, dz);
  const pts = [{ x: from.x, z: from.z }];
  if (L > 1 && need > L * 1.06) {
    // more hairpins, not wider ones: an amplitude much bigger than the
    // forward step per leg is a corner no bench can turn
    const n = Math.min(Math.max(Math.ceil(need / Math.max(L, 8)) + 1, 2), 12);
    const A = Math.min(
      Math.sqrt(Math.max((need / n) ** 2 - (L / n) ** 2, 0)) / 2,
      (L / n) * 1.6
    );
    const ux = dx / L, uz = dz / L;
    const flip = tr() < 0.5 ? -1 : 1;
    for (let i = 1; i < n; i++) {
      const u = i / n;
      const side = (i % 2 ? 1 : -1) * flip * A;
      pts.push({
        x: from.x + dx * u - uz * side,
        z: from.z + dz * u + ux * side,
      });
    }
  }
  pts.push({ x: to.x, z: to.z });
  return pts;
}

// Slide every bend sideways onto ground that matches its neighbours' height,
// so a route curls around a hillock instead of demanding a cutting through
// it. Shared by the lowland track and the cave spur.
function contourSlide(pts, reach = 8, iters = 3) {
  for (let it = 0; it < iters; it++) {
    for (let i = 1; i < pts.length - 1; i++) {
      const prev = pts[i - 1], next = pts[i + 1], p = pts[i];
      const tx = next.x - prev.x, tz = next.z - prev.z;
      const tl = Math.hypot(tx, tz) || 1;
      const nx = -tz / tl, nz = tx / tl;
      const hMid = (islandHeight(prev.x, prev.z) + islandHeight(next.x, next.z)) / 2;
      let bestOff = 0;
      let bestCost = Math.abs(islandHeight(p.x, p.z) - hMid);
      for (const off of [-reach, reach]) {
        const c = Math.abs(islandHeight(p.x + nx * off, p.z + nz * off) - hMid) + 0.35;
        if (c < bestCost) { bestCost = c; bestOff = off; }
      }
      p.x += nx * bestOff;
      p.z += nz * bestOff;
    }
  }
  return pts;
}

// Push a route point clear of the cave's footprint. Inside the cave's plan the
// CAVE carve outranks the trail's (see islandHeight), so a path that crosses it
// keeps its profile while the ground under it drops away to the cave floor —
// which is a cliff in the middle of a footpath. The cave spur is the one route
// that is allowed in, and it stops relaxing before it gets there.
function pushOffCave(p) {
  const C = S.CAVE;
  if (!C || !caveAt(p.x, p.z)) return p;
  // The shortest way out of the PLAN, not out of the bounding disc: a disc big
  // enough to hold a cavern is 70m across, and shoving a footpath that far
  // bends it into something worse than what it was avoiding. Four bearings are
  // tried together — away from the cave's centre and the two ways across it —
  // because a point deep in a long corridor is nearest the side, not the end.
  const dx = p.x - C.cx, dz = p.z - C.cz;
  const d = Math.hypot(dx, dz) || 1;
  const ux = dx / d, uz = dz / d;
  const bearings = [[ux, uz], [-uz, ux], [uz, -ux], [-ux, -uz]];
  for (let k = 1; k <= 20; k++) {
    for (const [bx, bz] of bearings) {
      const x = p.x + bx * 1.5 * k, z = p.z + bz * 1.5 * k;
      if (!caveAt(x, z)) { p.x = x; p.z = z; return p; }
    }
  }
  // A point deep in a long corridor can be thirty metres from every edge along
  // all four of those. The bounding disc always clears it, and a route that has
  // to swing that wide around a cavern is still a route — a route with a cliff
  // across it is not.
  const need = C.rad + 4;
  p.x = C.cx + ux * need;
  p.z = C.cz + uz * need;
  return p;
}

// Relax a route's height profile to the grade bound, both ends pinned. The
// summit track runs its own version with the shelf floor folded in.
function relaxProfile(pts, passes = 6) {
  const y0 = pts[0].y, yN = pts[pts.length - 1].y;
  for (let pass = 0; pass < passes; pass++) {
    pts[0].y = y0;
    for (let i = 1; i < pts.length; i++) {
      const ds = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
      const lim = MAX_GRADE * Math.max(ds, 0.5);
      pts[i].y = Math.min(Math.max(pts[i].y, pts[i - 1].y - lim), pts[i - 1].y + lim);
    }
    pts[pts.length - 1].y = yN;
    for (let i = pts.length - 2; i >= 0; i--) {
      const ds = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].z - pts[i].z);
      const lim = MAX_GRADE * Math.max(ds, 0.5);
      pts[i].y = Math.min(Math.max(pts[i].y, pts[i + 1].y - lim), pts[i + 1].y + lim);
    }
  }
  return pts;
}

// The elliptical radius of a peak's footprint along a world-space bearing.
function peakEdgeRadius(P, worldAng) {
  const ca = Math.cos(worldAng - Math.atan2(P.sinA, P.cosA));
  const sa = Math.sin(worldAng - Math.atan2(P.sinA, P.cosA));
  return 1 / Math.sqrt((ca / P.rx) ** 2 + (sa / P.rz) ** 2);
}

function reseedTrails() {
  TRAILGRID = null; // islandHeight must run un-carved while we route
  TRAILS = { paths: [], lookouts: [], trailheadAz: 0 };
  const tr = mulberry32(subSeedOf(getSeed(), 'trail'));
  const P = S.PEAKS[0];
  const ridge = Math.atan2(P.sinA, P.cosA);

  // --- waypoints across the lowlands ---
  const gap = S.GAPS[0];
  const thAz = gap.center + (tr() - 0.5) * gap.half * 0.5;
  TRAILS.trailheadAz = thAz;
  const thR = shoreRadius(thAz) - 12;
  const TH = { x: Math.cos(thAz) * thR, z: Math.sin(thAz) * thR };

  // the clifftop lookout sits on the widest cliff arc's headland shelf —
  // slid along the arc away from the summit crown when the peak leans so
  // hard into its cliff that the headland IS the upper flank (a lookout
  // inside the shelf ring makes the approach trench against the crown)
  const arc = S.ARCS.reduce((w, a) => (a.half > w.half ? a : w), S.ARCS[0]);
  let LO = null, loBest = -Infinity;
  for (let k = -2; k <= 2; k++) {
    const az = arc.az + k * arc.half * 0.35;
    const r0 = shoreRadius(az) - (arc.riseW + 8);
    const cx = Math.cos(az) * r0, cz = Math.sin(az) * r0;
    const dP = Math.hypot(cx - P.x, cz - P.z);
    if (dP > loBest) { loBest = dP; LO = { x: cx, z: cz }; }
  }
  const loMin = P.shelfR + 13;
  if (loBest < loMin) {
    // the whole headland hugs the crown: the lookout becomes the crown's
    // seaward brink, just off the shelf
    const a = Math.atan2(LO.z - P.z, LO.x - P.x);
    LO = { x: P.x + Math.cos(a) * loMin, z: P.z + Math.sin(a) * loMin };
  }

  // the switchback ladder climbs straight from the lookout: the peak leans
  // into its cliff arc, so the headland usually sits ON the flank — any
  // separate "mountain base" bearing ends up radial to the lookout and the
  // route tunnels through the flank it's about to climb
  const toBase = Math.atan2(LO.z - P.z, LO.x - P.x);
  const BASE = {
    x: LO.x - Math.cos(toBase) * 6,
    z: LO.z - Math.sin(toBase) * 6,
  };

  const way = [TH];
  // a forest bend partway in, pushed sideways so the path snakes
  {
    const mx = TH.x + (LO.x - TH.x) * 0.45, mz = TH.z + (LO.z - TH.z) * 0.45;
    const px = -(LO.z - TH.z), pz = LO.x - TH.x;
    const pl = Math.hypot(px, pz) || 1;
    const off = (tr() - 0.5) * 90;
    way.push({ x: mx + (px / pl) * off, z: mz + (pz / pl) * off });
  }
  // the pond bank, when a pond exists and isn't a silly detour
  if (S.LAGOONS.length) {
    const L = S.LAGOONS[0];
    const direct = Math.hypot(LO.x - TH.x, LO.z - TH.z);
    const viaPond = Math.hypot(L.x - TH.x, L.z - TH.z) + Math.hypot(LO.x - L.x, LO.z - L.z);
    if (viaPond < direct * 1.75) {
      // the bank on the lookout side, so the path skirts the water
      const away = Math.atan2(L.z - LO.z, L.x - LO.x);
      way.push({
        x: L.x - Math.cos(away) * (L.rOuter + 3.5),
        z: L.z - Math.sin(away) * (L.rOuter + 3.5),
      });
    }
  }
  way.push(LO, BASE);

  // route around the mountains: a leg whose middle passes over a peak's
  // core detours around the foot instead — the relax would otherwise carve
  // a canyon across the crown (legs that merely END near a peak, like the
  // lookout approach, are the climb's business and stay)
  for (let pass = 0; pass < 2; pass++) {
    for (const PK of S.PEAKS) {
      const clearR = ((PK.rx + PK.rz) / 2) * 0.8;
      for (let i = 0; i < way.length - 1; i++) {
        const a = way[i], b = way[i + 1];
        const abx = b.x - a.x, abz = b.z - a.z;
        const len2 = abx * abx + abz * abz;
        if (len2 < 1) continue;
        let t = ((PK.x - a.x) * abx + (PK.z - a.z) * abz) / len2;
        t = Math.max(0, Math.min(1, t));
        const cx = a.x + abx * t, cz = a.z + abz * t;
        const d = Math.hypot(cx - PK.x, cz - PK.z);
        if (d >= clearR * 0.72 || t <= 0.03 || t >= 0.97) continue;
        const dEnds = Math.min(Math.hypot(a.x - PK.x, a.z - PK.z), Math.hypot(b.x - PK.x, b.z - PK.z));
        if (dEnds < d + 6) continue; // the leg only grazes as far as its ends do
        const ox = (cx - PK.x) / Math.max(d, 1), oz = (cz - PK.z) / Math.max(d, 1);
        way.splice(i + 1, 0, { x: PK.x + ox * clearR, z: PK.z + oz * clearR });
        i++;
      }
    }
  }

  for (const w of way) pushOffCave(w);
  const pts = catmullChain(way, 6);
  // never let a lowland bend stray onto the wet sand
  for (const p of pts) {
    const r = Math.hypot(p.x, p.z);
    const sr = shoreRadius(Math.atan2(p.z, p.x));
    if (r > sr - 7) {
      const k = (sr - 7) / r;
      p.x *= k; p.z *= k;
    }
  }
  // paths follow contours, so the route curls around hillocks instead of
  // demanding a 10m cutting straight through them
  contourSlide(pts, 8, 3);
  // and clear of the cave, whose carve outranks theirs
  for (const p of pts) pushOffCave(p);

  // --- switchbacks up the flank, grade-true by construction ---
  const climb = [];
  {
    const hBase = Math.max(islandHeight(BASE.x, BASE.z), 2);
    const hTop = P.h - 2.2; // stop below the crown: the shelf takes it home
    const window = 0.55 + tr() * 0.25;   // half-width of the flank we zigzag
    // the ladder's window centers on where the lookout ACTUALLY sits in the
    // ellipse frame (the axes scale differently, so a bare bearing is off)
    const bx = ((BASE.x - P.x) * P.cosA + (BASE.z - P.z) * P.sinA) / P.rx;
    const bz = (-(BASE.x - P.x) * P.sinA + (BASE.z - P.z) * P.cosA) / P.rz;
    const phiC = Math.atan2(bz, bx);
    let phi = phiC;                      // first rung starts right at the lookout
    let dirPhi = tr() < 0.5 ? -1 : 1;
    let h = hBase;
    let guard = 400;
    let spiral = 0; // near the crown the contour is too tight to zigzag
    let landing = 0; // level steps after each hairpin — the legs beside a
    // turn then sit at matching heights, so the carve's nearest-leg pick
    // can't build a step wall across the bend
    while (h < hTop && guard-- > 0) {
      // ellipse-frame point at the current height's iso-contour
      const u = Math.sqrt(Math.max(1 - Math.sqrt(h / P.h), 0.02));
      const ex = P.rx * u * Math.cos(phi), ez = P.rz * u * Math.sin(phi);
      const rHere = Math.max(Math.hypot(ex, ez), 8);
      // never orbit into the summit shelf's influence: in there the flat
      // crown owns the ground, and a rung dragging its lower schedule
      // height through would carve walls against it — the relax spreads
      // whatever climb remains over the rungs below instead
      if (rHere < P.shelfR + 9) break;
      climb.push(pushOffCave({
        x: P.x + ex * P.cosA - ez * P.sinA,
        z: P.z + ex * P.sinA + ez * P.cosA,
        y: h,
      }));
      if (spiral || rHere < 22) spiral++;
      if (spiral > 60) break; // never lap over the ladder below
      phi += (6 / rHere) * dirPhi;          // ~6m of arc sideways…
      if (landing > 0) landing--;
      else h += 6 * MAX_GRADE * 0.92;       // …for ~1.6m of climb
      if (!spiral) {
        if (phi > phiC + window) { phi = phiC + window; dirPhi = -1; landing = 2; }
        else if (phi < phiC - window) { phi = phiC - window; dirPhi = 1; landing = 2; }
      }
    }
    // finish at the shelf edge, on the bearing we arrived from — the shelf
    // itself is flat and carved by nothing
    const last = climb[climb.length - 1] || BASE;
    const inA = Math.atan2(last.z - P.z, last.x - P.x);
    climb.push({
      x: P.x + Math.cos(inA) * (P.shelfR - 0.5),
      z: P.z + Math.sin(inA) * (P.shelfR - 0.5),
      y: P.h,
    });
  }

  // --- one profile over the whole route, relaxed to the grade bound ---
  const all = pts.map((p) => ({ x: p.x, z: p.z, y: islandHeight(p.x, p.z) }));
  for (const c of climb) all.push(c);
  // Pushing the route's POINTS clear of the cave is not enough: a six-metre
  // stride between two points that are both outside the plan can still cut the
  // corner between them, and the ground under that stride drops to the cave
  // floor. So any segment whose middle is inside gets a point of its own,
  // pushed out, and the route bends around instead of over.
  // --- the cave is an obstacle the route goes AROUND, not over ---
  // Inside the cave's plan the CAVE carve outranks the trail's, so the ground
  // under a path that crosses it drops thirty metres to the cave floor. Nudging
  // the crossing points aside does not settle it: two points on opposite sides
  // of a corridor still have a corridor between them, whatever you do to the
  // ones in the middle. So the route is taken around the cave's bounding DISC
  // instead — every point pushed out onto the circle, and every chord that
  // still dips inside replaced by an arc along it. A chord between two points
  // on a circle never re-enters it, so this cannot fail however the plan is
  // shaped, and the extra length only ever helps the grade.
  if (S.CAVE) {
    const C = S.CAVE;
    const R = C.rad + 4;
    const clampShore = (p) => {
      const r = Math.hypot(p.x, p.z);
      const sr = shoreRadius(Math.atan2(p.z, p.x));
      if (r > sr - 7) { const k = (sr - 7) / r; p.x *= k; p.z *= k; }
      return p;
    };
    // the two ends stay put: the trailhead is on its beach and the last point
    // is the summit shelf's edge (the cave is kept well clear of both)
    for (let i = 1; i < all.length - 1; i++) {
      const p = all[i];
      const dx = p.x - C.cx, dz = p.z - C.cz;
      const d = Math.hypot(dx, dz);
      if (d >= R) continue;
      const k = R / (d || 1);
      p.x = C.cx + dx * k;
      p.z = C.cz + dz * k;
      clampShore(p);
      p.y = islandHeight(p.x, p.z);
    }
    for (let i = 0; i < all.length - 1; i++) {
      const a = all[i], b = all[i + 1];
      const abx = b.x - a.x, abz = b.z - a.z;
      const len2 = abx * abx + abz * abz;
      if (len2 < 1e-6) continue;
      let t = ((C.cx - a.x) * abx + (C.cz - a.z) * abz) / len2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const nx = a.x + abx * t, nz = a.z + abz * t;
      if (Math.hypot(nx - C.cx, nz - C.cz) >= R - 0.02) continue;
      const a0 = Math.atan2(a.z - C.cz, a.x - C.cx);
      const a1 = Math.atan2(b.z - C.cz, b.x - C.cx);
      const sweep = wrapAng(a1 - a0); // the short way round
      const n = Math.max(Math.ceil((Math.abs(sweep) * R) / 6), 2);
      const add = [];
      for (let k = 1; k < n; k++) {
        const ang = a0 + sweep * (k / n);
        const q = clampShore({ x: C.cx + Math.cos(ang) * R, z: C.cz + Math.sin(ang) * R, y: 0 });
        q.y = islandHeight(q.x, q.z);
        add.push(q);
      }
      all.splice(i + 1, 0, ...add);
      i += add.length;
    }
  }
  // the summit shelf is immovable ground (the carve yields to it), so the
  // profile must never dive beneath it — floor each point inside every pass
  // and let the grade clamps spread the difference back down the route
  const shelfFloor = (x, z) => {
    const d = Math.hypot(x - P.x, z - P.z);
    if (d >= P.shelfR + 6) return -Infinity;
    return P.h * (1 - sstep(P.shelfR, P.shelfR + 6, d));
  };
  const y0 = all[0].y, yN = all[all.length - 1].y;
  for (let pass = 0; pass < 6; pass++) {
    all[0].y = y0;
    for (let i = 1; i < all.length; i++) {
      const ds = Math.hypot(all[i].x - all[i - 1].x, all[i].z - all[i - 1].z);
      const lim = MAX_GRADE * Math.max(ds, 0.5);
      all[i].y = Math.min(Math.max(all[i].y, all[i - 1].y - lim), all[i - 1].y + lim);
      all[i].y = Math.max(all[i].y, shelfFloor(all[i].x, all[i].z));
    }
    all[all.length - 1].y = yN;
    for (let i = all.length - 2; i >= 0; i--) {
      const ds = Math.hypot(all[i + 1].x - all[i].x, all[i + 1].z - all[i].z);
      const lim = MAX_GRADE * Math.max(ds, 0.5);
      all[i].y = Math.min(Math.max(all[i].y, all[i + 1].y - lim), all[i + 1].y + lim);
      all[i].y = Math.max(all[i].y, shelfFloor(all[i].x, all[i].z));
    }
  }

  TRAILS.paths.push({ kind: 'summit-track', pts: all });

  // --- the cave spur: however high in the face the cave sits, you can walk
  // to it. The spur leaves the summit track at whichever of its points is
  // nearest the cave's apron, and if the climb needs more run than the
  // direct line has, it zigzags until it does — then the same contour slide
  // and grade relax the main route gets makes it a bench.
  if (S.CAVE) {
    const A = S.CAVE.approach;
    // Where the spur leaves the main track is chosen by WALKING cost, not by
    // distance: the summit track passes through every height on the island, so
    // the point that is nearest in metres is usually the wrong one, and the
    // one that is nearest in climbing is a short easy spur instead of a
    // switchback ladder up a face.
    let J = all[0], bd = Infinity, bDist = Infinity;
    for (const q of all) {
      const d = Math.hypot(q.x - A.x, q.z - A.z);
      const cost = d + Math.abs(q.y - A.y) / MAX_GRADE;
      if (cost < bd) { bd = cost; J = q; bDist = d; }
    }
    if (bDist > 9) {
      const need = (Math.abs(S.CAVE.mouth.y - J.y) / MAX_GRADE) * 1.45;
      const way = paddedRoute(J, A, need, tr);
      // never let a bend stray off the island while it traverses the face
      for (const q of way) {
        const r = Math.hypot(q.x, q.z);
        const sr = shoreRadius(Math.atan2(q.z, q.x));
        if (r > sr - 6) { const k = (sr - 6) / r; q.x *= k; q.z *= k; }
      }
      const sp = linearChain(way, 6).map((q) => ({ x: q.x, z: q.z, y: islandHeight(q.x, q.z) }));
      // the traverse is free to curl onto the contours, but only as far as the
      // landing: past that it must run down the entrance ravine's own axis,
      // because a bench cut through the ravine's WALL is a step, not a path
      contourSlide(sp, 7, 2);
      for (const q of sp) {
        // the slide is free to move a bend, but never off the island
        const r = Math.hypot(q.x, q.z);
        const sr = shoreRadius(Math.atan2(q.z, q.x));
        if (r > sr - 6) { const k = (sr - 6) / r; q.x *= k; q.z *= k; }
        q.y = islandHeight(q.x, q.z);
      }
      // The traverse is relaxed as far as the landing, and no further. Past
      // that the path runs down the entrance ravine, whose floor the CAVE
      // carve owns outright — a trail profile in there would be a bench
      // hanging in mid-air over the ravine's own grade. The ravine is already
      // graded to be walked (see reseedCave), so its points simply take the
      // ground as it is.
      sp[0].y = J.y;
      sp[sp.length - 1].y = A.y;
      relaxProfile(sp, 8);
      const MO = S.CAVE.mouth;
      for (let k = 1; k <= 5; k++) {
        const u = 1 - k / 5;
        const x = MO.x + (A.x - MO.x) * u, z = MO.z + (A.z - MO.z) * u;
        sp.push({ x, z, y: islandHeight(x, z) });
      }
      TRAILS.paths.push({ kind: 'cave-spur', pts: sp });
    }
  }
  TRAILS.lookouts.push(
    { x: LO.x, z: LO.z, y: all.length ? islandHeight(LO.x, LO.z) : 0, name: 'clifftop' },
    { x: P.x, z: P.z, y: P.h, name: 'summit' },
  );

  // --- spatial grid so islandHeight can ask "am I on the path?" cheaply ---
  const cell = 8;
  const half = Math.ceil(S.SHORE_RANGE.max + 8);
  const cols = Math.ceil((2 * half) / cell);
  const bins = new Array(cols * cols);
  const segs = [];
  for (const path of TRAILS.paths) {
    const p = path.pts;
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[i], b = p[i + 1];
      const len2 = (b.x - a.x) ** 2 + (b.z - a.z) ** 2;
      if (len2 < 1e-6) continue;
      const si = segs.length;
      segs.push({ ax: a.x, az: a.z, ay: a.y, bx: b.x, bz: b.z, by: b.y, len2 });
      const pad = 9.5; // must reach as far as the widest cut flare
      const i0 = Math.max(Math.floor((Math.min(a.x, b.x) - pad + half) / cell), 0);
      const i1 = Math.min(Math.floor((Math.max(a.x, b.x) + pad + half) / cell), cols - 1);
      const j0 = Math.max(Math.floor((Math.min(a.z, b.z) - pad + half) / cell), 0);
      const j1 = Math.min(Math.floor((Math.max(a.z, b.z) + pad + half) / cell), cols - 1);
      for (let j = j0; j <= j1; j++) {
        for (let ii = i0; ii <= i1; ii++) {
          const bi = j * cols + ii;
          (bins[bi] || (bins[bi] = [])).push(si);
        }
      }
    }
  }
  TRAILGRID = { cell, half, cols, bins, segs };
}

// Grow shoreline lobes, coast sectors, mountains, terrain noise and the
// offshore cay for `seed`, into whatever shape object S currently points at
// (assumed blank, with TRAILGRID already nulled). The cay is a bare dome
// ~38m past the shoreline whose crown pokes ~0.35m above mean sea level:
// low tide bares a walkable islet, high tide drowns it back to a shimmer
// of shallows.
function deriveShape(seed) {
  S.noise = new Simplex2(subSeedOf(seed, 'terrain'));
  const r = mulberry32(subSeedOf(seed, 'shore'));
  S.BASE_R = 240 + r() * 40;
  S.LOBES = [
    { n: 2, a: 0.10 + r() * 0.06, ph: r() * Math.PI * 2 },
    { n: 3, a: 0.05 + r() * 0.04, ph: r() * Math.PI * 2 },
    { n: 5, a: 0.025 + r() * 0.025, ph: r() * Math.PI * 2 },
    { n: 7, a: 0.012 + r() * 0.013, ph: r() * Math.PI * 2 },
  ];

  // sea-cliff coast arcs: 1-3, kept far enough apart that at least two wide
  // sandy gaps always survive between them
  {
    const cr = mulberry32(subSeedOf(seed, 'coast'));
    const nArc = 1 + (cr() < 0.55 ? 1 : 0) + (cr() < 0.2 ? 1 : 0);
    for (let a = 0; a < nArc; a++) {
      const half = 0.35 + cr() * 0.5;
      const cliffH = 15 + cr() * 14;
      const riseW = 9 + cr() * 6;
      if (!S.ARCS.length) {
        S.ARCS.push({ az: cr() * Math.PI * 2, half, cliffH, riseW });
        continue;
      }
      let bAz = 0, bGap = -Infinity;
      for (let i = 0; i < 40; i++) {
        const az = cr() * Math.PI * 2;
        let gap = Infinity;
        for (const arc of S.ARCS) gap = Math.min(gap, angDist(az, arc.az) - half - arc.half);
        if (gap > bGap) { bGap = gap; bAz = az; }
      }
      // an arc that can't keep a real beach between itself and its
      // neighbours simply doesn't grow on this island
      if (bGap >= 1.15) S.ARCS.push({ az: bAz, half, cliffH, riseW });
    }
    computeGaps();
  }

  // the cay prefers water off a sandy shore (its reef gardens follow it)
  let cayAz = 0, cayScore = -Infinity;
  for (let i = 0; i < 30; i++) {
    const a = r() * Math.PI * 2;
    const s = -cliffK(a);
    if (s > cayScore) { cayScore = s; cayAz = a; }
  }
  const cayR = shoreRadius(cayAz) + 35 + r() * 6;
  S.CAY_POS = { x: Math.cos(cayAz) * cayR, z: Math.sin(cayAz) * cayR };

  reseedPeaks(seed);

  // world extents for the baked maps + ocean bands
  let mn = Infinity, mx = 0;
  for (let i = 0; i < 720; i++) {
    const s = shoreRadius((i / 720) * Math.PI * 2);
    if (s < mn) mn = s;
    if (s > mx) mx = s;
  }
  S.SHORE_RANGE = { min: mn, max: mx };
  S.HMAP_HALF = Math.ceil(mx + 100);

  reseedCave(seed);    // before the ponds: no pond is dug into the cave floor
  reseedLagoons(seed);
}

// The interior ponds feed the sand/pond shaders through shared uniforms —
// live island only, never a peeked one.
function syncLagoonUniforms() {
  const A = S.LAGOONS[0], B = S.LAGOONS[1];
  uniforms.uLagoon.value.set(A ? A.x : 0, A ? A.z : 0, A ? A.rOuter : 0, A ? A.level : 0);
  uniforms.uLagoon2.value.set(B ? B.x : 0, B ? B.z : 0, B ? B.rOuter : 0, B ? B.level : 0);
}

// Regrow the live island from the master seed.
export function reseedIsland() {
  // the OLD island's trail carve must not deform a single height sample of
  // the new one (the lagoon hunt reads islandHeight before reseedTrails
  // runs — with a stale grid live, the pond, and then the whole route,
  // depended on which island you regrew FROM)
  TRAILGRID = null;
  S = blankShape();
  deriveShape(getSeed());
  syncLagoonUniforms();
  reseedTrails(); // after the ponds: the route reads their banks
}

// Pure look at ANOTHER island: grow `seed`'s shape off to the side, hand the
// caller the normal read API (peaks(), lagoonsInfo(), coastArcs(),
// cayCenter(), shoreRadius(), islandHeight()… all answer for the foreign
// island inside the callback), then put the live island back byte-identical.
// No uniforms, no trails, no meshes — just the analytic derivations, so the
// message bottles can tell the truth about the islands their notes name.
export function peekIslandShape(seed, reader) {
  const liveS = S, liveGrid = TRAILGRID;
  S = blankShape();
  TRAILGRID = null; // the live trail carve must not dent the foreign island
  try {
    deriveShape(seed >>> 0);
    return reader();
  } finally {
    S = liveS;
    TRAILGRID = liveGrid;
  }
}

// Mountains. The primary peak leans into the widest cliff arc so the range
// meets the sea in rock; every candidate is scored by how much sandy-shore
// clearance it leaves (keep-best, never unplaced), so the beaches and their
// forest fringe always fit between mountain foot and sand.
function reseedPeaks(seed) {
  const pr = mulberry32(subSeedOf(seed, 'peaks'));
  const n = 2 + (pr() < 0.5 ? 1 : 0);

  const sandyClearance = (px, pz) => {
    let clear = Infinity;
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      if (cliffK(a) > 0.3) continue;
      const sr = shoreRadius(a);
      const dx = px - Math.cos(a) * sr, dz = pz - Math.sin(a) * sr;
      const dd = Math.hypot(dx, dz);
      if (dd < clear) clear = dd;
    }
    return clear;
  };

  const finishPeak = (x, z, h, rx, rz, ang, shelfR) => ({
    x, z, h, rx, rz,
    ridgeAng: ang,
    cosA: Math.cos(ang), sinA: Math.sin(ang),
    shelfR,
    bb: Math.max(rx, rz) * 1.02,
  });

  // primary: tallest, aimed at the widest cliff arc
  const hP = 55 + pr() * 20;
  const rxP = (1.35 + pr() * 0.65) * hP;
  const rzP = (0.70 + pr() * 0.25) * rxP;
  const arc = S.ARCS.reduce((w, a) => (a.half > w.half ? a : w), S.ARCS[0]);
  let bx = 0, bz = 0, bAng = arc.az, bScore = -Infinity;
  for (let i = 0; i < 40; i++) {
    const azC = arc.az + (pr() - 0.5) * arc.half * 1.2;
    const rr = shoreRadius(azC) - (0.55 + pr() * 0.35) * rxP;
    const px = Math.cos(azC) * rr, pz = Math.sin(azC) * rr;
    const score = Math.min(
      sandyClearance(px, pz) - (rxP * 0.75 + 35), // room for beach + forest fringe
      rr - rxP * 0.2                              // don't drift past the far shore
    );
    if (score > bScore) { bScore = score; bx = px; bz = pz; bAng = azC; }
  }
  const ridgeAng = bAng + (pr() - 0.5) * 0.6;
  S.PEAKS.push(finishPeak(bx, bz, hP, rxP, rzP, ridgeAng, 7));

  // secondary: shoulders off along the ridge, toward the interior
  {
    const h2 = hP * (0.55 + pr() * 0.2);
    const rx2 = (1.4 + pr() * 0.5) * h2;
    const rz2 = (0.7 + pr() * 0.25) * rx2;
    const dist = (rxP + rx2) * 0.55;
    // walk the ridge in whichever direction heads inland
    const ca = Math.cos(ridgeAng), sa = Math.sin(ridgeAng);
    const sgn = Math.hypot(bx + ca * dist, bz + sa * dist)
      < Math.hypot(bx - ca * dist, bz - sa * dist) ? 1 : -1;
    S.PEAKS.push(finishPeak(
      bx + ca * dist * sgn, bz + sa * dist * sgn,
      h2, rx2, rz2, ridgeAng + (pr() - 0.5) * 0.5, 0
    ));
  }

  // an optional third hill-mountain, free-placed where it crowds nothing
  if (n > 2) {
    const h3 = hP * (0.35 + pr() * 0.15);
    const rx3 = (1.4 + pr() * 0.5) * h3;
    const rz3 = (0.75 + pr() * 0.2) * rx3;
    let tx = 0, tz = 0, tAng = 0, tScore = -Infinity;
    for (let i = 0; i < 40; i++) {
      const a = pr() * Math.PI * 2;
      const rr = (0.30 + pr() * 0.35) * S.BASE_R;
      const px = Math.cos(a) * rr, pz = Math.sin(a) * rr;
      let crowd = Infinity;
      for (const P of S.PEAKS) {
        crowd = Math.min(crowd, Math.hypot(px - P.x, pz - P.z) - (P.rx + rx3) * 0.55);
      }
      const score = Math.min(crowd, sandyClearance(px, pz) - (rx3 * 0.75 + 30));
      if (score > tScore) { tScore = score; tx = px; tz = pz; tAng = a; }
    }
    S.PEAKS.push(finishPeak(tx, tz, h3, rx3, rz3, tAng + Math.PI / 2, 0));
  }
}

// -------------------------------------------------------------------- the cave
// One cave per island, and it is the bat roost. Its whole shape is a SPINE:
// a chain of stations biting into a rock face and snaking in, each carrying a
// floor height, a half-width and an arch height. Two analytic surfaces fall
// out of that — the floor F, and a ceiling C that arches over it as a half
// ellipse and shuts back down onto the floor at the walls — and the void you
// walk in is everything between them.
//
// A height field holds exactly ONE surface per (x, z), so the cave is split
// between two owners, and the split is exact:
//
//   * islandHeight carves the ground down onto F. The cave FLOOR is therefore
//     real terrain: it collides, it bakes, it paints, it keeps props out, all
//     for free, with no second system to keep in step.
//   * cave.js draws the shell over the top: the ceiling and walls underneath,
//     the untouched hill (islandHeightRaw) above. Rock over your head is the
//     one thing a height field cannot be, so it is the only thing that had to
//     become a mesh.
//
// The two meet on a curve neither of them has to be told about. The carve
// eases to exactly zero at the plan boundary (a fixed CAVE_LIP past the wall,
// a distance and not a height, so the boundary is a clean outline), and where
// the hill surface drops BELOW the arch the shell pinches shut and stops.
// That pinch is the mouth — and, on the big caves, the skylight rim — and it
// needs no special case anywhere in either owner.
//
// Everything here draws from its own 'cave' stream, so no other family's
// draw order moved when the cave arrived.
const CAVE_LIP = 1.5;   // metres of floor kept flat past the wall: it buries
                        // the shell's wall foot, and it is what makes the
                        // carve boundary an outline instead of a contour

// Cave scratch, filled by caveAt(): the floor under (x, z), the ceiling over
// it, the plan weight (1 inside the void, 0 at the carve boundary) and how
// many metres into the dark the point lies.
let _cvF = 0, _cvC = 0, _cvK = 0, _cvS = 0, _cvFdry = 0;

// The cave's plan at (x, z), into the scratch above. false when the point is
// outside the plan entirely, in which case the scratch is stale — every
// caller checks the return first.
function caveAt(x, z) {
  const C = S.CAVE;
  if (!C) return false;
  const dx = x - C.cx, dz = z - C.cz;
  if (dx * dx + dz * dz > C.rad2) return false;
  const st = C.st;
  // The floor is BLENDED across the segments, not taken from the nearest one.
  // Picking a winner is discontinuous, and the spine has a deliberate kink in
  // it (the entrance ravine aims at the landing, the corridor aims inland), so
  // the switch there put a metre-and-a-half step across the cave's doorway —
  // a wall in the one place the player has to walk through. A weighted mean,
  // weighted by how far inside each segment's own cross-section the point sits,
  // is continuous everywhere and turns every kink into a short ramp.
  let k = 0, ceil = -Infinity, wSum = 0, fSum = 0, sSum = 0;
  for (let i = 0; i < st.length - 1; i++) {
    const a = st[i], b = st[i + 1];
    let t = ((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z)) / a.len2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = a.x + (b.x - a.x) * t, pz = a.z + (b.z - a.z) * t;
    const d = Math.hypot(x - px, z - pz);
    const w = a.w + (b.w - a.w) * t;
    if (d > w + CAVE_LIP) continue;
    const f = a.f + (b.f - a.f) * t;
    const kk = 1 - sstep(w, w + CAVE_LIP, d);
    if (kk > k) k = kk;
    // the void's cross-section: a half ellipse standing on the floor, shut
    // at the wall (u = 1), so wall and ceiling are one surface. A max of
    // domes is continuous wherever they overlap, so this one needs no blend.
    if (w > 0.02) {
      const u = d / w;
      if (u < 1) {
        const c = f + (a.h + (b.h - a.h) * t) * Math.sqrt(1 - u * u);
        if (c > ceil) ceil = c;
      }
    }
    const wt = (w + CAVE_LIP - d) ** 2 + 1e-4;
    wSum += wt;
    fSum += f * wt;
    sSum += (a.s + (b.s - a.s) * t) * wt;
  }
  // the aven: a chimney standing on one chamber, its own little dome rather
  // than a station on the chain (a chain has to be CONNECTED — a stub bolted
  // onto the end of the spine would carve a swath across the rock between)
  const A = C.aven;
  if (A) {
    const ad = Math.hypot(x - A.x, z - A.z);
    if (ad < A.r + CAVE_LIP) {
      const kk = 1 - sstep(A.r, A.r + CAVE_LIP, ad);
      if (kk > k) k = kk;
      if (ad < A.r) {
        const u = ad / A.r;
        const c = A.f + A.h * Math.sqrt(1 - u * u);
        if (c > ceil) ceil = c;
      }
      const wt = (A.r + CAVE_LIP - ad) ** 2 + 1e-4;
      wSum += wt;
      fSum += A.f * wt;
      sSum += A.s * wt;
    }
  }
  if (k <= 0 || wSum <= 0) return false;
  let floor = fSum / wSum;
  const sAt = sSum / wSum;
  // rubble and flowstone: the carve lands the floor on exactly this value
  // inside the void, so whatever roughness a cave floor has, it has here
  floor += S.noise.fbm(x * 0.30, z * 0.30, 3) * 0.10
    + S.noise.fbm(x * 0.11, z * 0.11, 2) * 0.15;
  _cvC = ceil < floor ? floor : ceil; // the lip band is solid rock, not a void
  _cvFdry = floor;
  // the pool's dish, scooped after the arch is measured so the ceiling does
  // not dip with it. Flat-topped at the rim, so the bank has no crease.
  if (C.pool) {
    const u = Math.hypot(x - C.pool.x, z - C.pool.z) / C.pool.r;
    if (u < 1) {
      const b = 1 - u * u;
      floor -= C.pool.depth * b * b;
    }
  }
  _cvK = k;
  _cvF = floor;
  _cvS = sAt;
  return true;
}

// islandHeight's last word inside the plan: the ground drops onto the cave
// floor, full weight inside the void and easing to nothing exactly at the
// boundary. Out in front of the mouth the floor stands ABOVE the ground, and
// there is nothing to carve — which is also what opens the mouth.
function caveCarve(x, z, h) {
  if (!caveAt(x, z)) return h;
  if (_cvF >= h) return h;
  return h + (_cvF - h) * _cvK;
}

// The cave as data: what cave.js draws, what bats.js roosts in, what the
// chart marks. A copy, so no caller can reshape the island by editing it.
export function caveInfo() {
  const C = S.CAVE;
  if (!C) return null;
  return {
    size: C.size, depth: C.depth, wall: C.wall,
    mouth: { ...C.mouth },
    approach: { ...C.approach },
    st: C.st.map((s) => ({ ...s })),
    chambers: C.chambers.map((c) => ({ ...c })),
    aven: C.aven ? { ...C.aven } : null,
    pool: C.pool ? { ...C.pool } : null,
    roost: C.roost.map((r) => ({ ...r })),
    x: C.cx, z: C.cz, rad: C.rad,
  };
}

// The void over (x, z): floor, ceiling, headroom and how deep into the dark,
// or null outside the plan. The player's collision, the bats' panic radius
// and cave.js's dressing all ask through this.
export function caveRoom(x, z, out) {
  if (!caveAt(x, z)) return null;
  const o = out || {};
  o.floor = _cvF;
  o.dry = _cvFdry;
  o.ceil = _cvC;
  o.headroom = _cvC - _cvF;
  o.depth = _cvS;
  o.k = _cvK;
  return o;
}

// Over a cave the ground is TWO surfaces — the carved floor inside it, and the
// untouched hill on its roof — and this decides which one a pair of feet at
// feetY belongs to. The split is the midpoint between the ceiling and the roof
// (never the ceiling itself: at the walls the arch closes down ONTO the floor,
// and a walker standing on that floor would read as being above the ceiling
// and get snapped up onto the hill). Halfway up the rock, both grounds are
// unambiguously on their own side of the line, so the answer cannot flicker.
// Returns -Infinity where there is only one ground: outside the plan, and
// wherever the hill has dropped below the arch — the mouth, and the aven you
// fall through.
// How much rock has to stand over a spot before it counts as ROOFED. A person
// is 1.85m tall, and this has to be at least that: the entrance ravine is
// carved a metre below the un-carved hill, and with a small margin here that
// ravine read as being under rock — which made every step along it a step into
// stone, and walled the player into the cave's own doorway.
const CAVE_LAYERED = 2.0;
function caveRoofAt(x, z, feetY) {
  const ceil = _cvC;
  const roof = islandHeightRaw(x, z);
  if (roof <= ceil + CAVE_LAYERED) return -Infinity;
  return feetY > (ceil + roof) * 0.5 ? roof : -Infinity;
}

// The surface holding you up at (x, z) — the one place on this island where
// that is not a function of (x, z) alone.
export function standHeight(x, z, feetY) {
  const h = islandHeight(x, z);
  if (!caveAt(x, z)) return h;
  const roof = caveRoofAt(x, z, feetY);
  return roof === -Infinity ? h : roof;
}

// Can a person's body be at (x, z) with their feet at feetY? Under rock the
// walls are the void's own cross-section — the arch shuts down onto the floor,
// and anywhere it leaves less than standing room is rock. Nothing outside the
// cave, and nothing up on its roof, is ever constrained by this.
export function caveFits(x, z, feetY) {
  if (!caveAt(x, z)) return true;
  if (islandHeightRaw(x, z) <= _cvC + CAVE_LAYERED) return true; // open sky here
  if (caveRoofAt(x, z, feetY) !== -Infinity) return true;        // up on the roof
  return _cvC - _cvF > 1.85;
}

// Where the terrain mesh must not draw. Inside the cave's carve the ground is
// a WALL — it climbs thirty metres inside one 1.5m cell — and a wall drawn by
// the terrain is lit like open hillside and faces straight into the cave. No
// amount of tracing it with the cave's own shell is reliable, because the two
// meshes fold their cells differently and the fold is metres deep on a slope
// that steep. So the terrain simply leaves the hole, and cave.js's shell (which
// laps 3.6m past this boundary, top and bottom both) is what fills it.
export function caveSkipsTerrain(x, z) {
  return caveAt(x, z);
}

// Does the cave come anywhere near this box? The terrain's cell-by-cell skip
// test is only worth running for the handful of chunks it can possibly touch.
export function caveNearBox(x0, z0, x1, z1) {
  const C = S.CAVE;
  if (!C) return false;
  const dx = Math.max(x0 - C.cx, 0, C.cx - x1);
  const dz = Math.max(z0 - C.cz, 0, C.cz - z1);
  return dx * dx + dz * dz < C.rad2;
}

// The rock over your head at (x, z), or Infinity under open sky. Keeps a jump
// inside the cave under the ceiling instead of through it.
export function caveCeil(x, z, feetY) {
  if (!caveAt(x, z)) return Infinity;
  if (islandHeightRaw(x, z) <= _cvC + CAVE_LAYERED) return Infinity;
  return caveRoofAt(x, z, feetY) === -Infinity ? _cvC : Infinity;
}

// Grow this island's cave. The mouth wants a real rock face with a hill
// standing behind it, so the hunt scores candidates on how steep the ground
// is, how much rock a corridor driven inland would have over it, and how
// close it stays to the widest cliff arc (where the primary peak leans into
// the sea, and where the footpath already goes — the spur off it is then a
// short one). Keep-best over a fixed number of tries, so a cave is never
// simply missing.
function reseedCave(seed) {
  const cr = mulberry32(subSeedOf(seed, 'cave'));
  S.CAVE = null;

  // how big a cave this island grew. A shelter is a bite out of the face you
  // can see the back of from the mouth; a cavern is worth exploring.
  const roll = cr();
  const size = roll < 0.22 ? 'shelter' : roll < 0.66 ? 'cave' : 'cavern';
  const DEPTH = size === 'shelter' ? 13 + cr() * 7
    : size === 'cave' ? 26 + cr() * 12
      : 44 + cr() * 22;
  const CORR_W = size === 'shelter' ? 2.9 + cr() * 1.1 : 2.4 + cr() * 1.2;
  const CORR_H = 3.0 + cr() * 1.3;

  const arc = S.ARCS.reduce((w, a) => (a.half > w.half ? a : w), S.ARCS[0]);
  const P = S.PEAKS[0];
  // How far off the primary peak's centre the cave has to stay. The crown is
  // immovable ground (the summit shelf outranks every carve) and the footpath's
  // switchback LADDER zigzags up the flank inside it — and a ladder and a cave
  // in the same rock means a bench with a thirty-metre wall across it. The
  // trail is built after the cave and can only bend so far around, so the
  // separation is settled here, once, by not putting them together.
  const PEAK_KEEP = Math.max(P.shelfR + 20, Math.min(P.rx * 0.55, 58));

  // Two things the seed decides before the hunt starts, because they are what
  // makes one island's cave a different PLACE from another's: roughly how high
  // up its mouth wants to be, and whether it is a hole in the sea cliff or a
  // hole in the mountain. Without them every hunt converges on the same spot
  // — the foot of the biggest cliff, which scores best on every other term.
  const hWant = 5 + cr() * 32;
  const wantCliff = cr() < 0.55;

  // ---- candidate mouths, best first ----
  // Scored, not gated, on everything that is a matter of degree, and kept as a
  // SHORTLIST rather than a winner: whether a mouth really works is only known
  // once its corridor has been driven, so the shortlist is walked in order
  // until one of them turns into a cave with a roof on it.
  const shortlist = [];
  const consider = (c) => {
    for (let i = 0; i <= shortlist.length; i++) {
      if (i === shortlist.length || c.score > shortlist[i].score) {
        shortlist.splice(i, 0, c);
        break;
      }
    }
    if (shortlist.length > 8) shortlist.length = 8;
  };
  for (let i = 0; i < 340; i++) {
    // most tries look where this island's cave wants to be, the rest keep an
    // eye on the other kind of ground, so the hunt is never stranded
    let x, z;
    if (cr() < (wantCliff ? 0.78 : 0.24)) {
      const az = arc.az + (cr() - 0.5) * arc.half * 1.7;
      const rr = shoreRadius(az) - (2 + cr() * 26);
      x = Math.cos(az) * rr; z = Math.sin(az) * rr;
    } else {
      const a = cr() * Math.PI * 2;
      const rr = (0.35 + cr() * 0.6) * Math.max(P.rx, P.rz);
      x = P.x + Math.cos(a) * rr; z = P.z + Math.sin(a) * rr;
    }
    const h = islandHeight(x, z);
    if (h < 5.5 || h > 46) continue;      // not drowned, and still climbable to
    const sy = islandSlopeY(x, z, 1.3);
    if (sy > 0.80) continue;              // a cave wants a face, not a lawn
    // uphill is into the hill: the corridor starts up the fall line
    const gx = islandHeight(x + 1.3, z) - islandHeight(x - 1.3, z);
    const gz = islandHeight(x, z + 1.3) - islandHeight(x, z - 1.3);
    const gl = Math.hypot(gx, gz);
    if (gl < 0.5) continue;
    const inx = gx / gl, inz = gz / gl;
    // never bore through the summit shelf: that crown is immovable ground
    if (Math.hypot(x - P.x, z - P.z) < Math.max(PEAK_KEEP, DEPTH * 0.5)) continue;
    // How much rock stands over the FIRST stretch of a corridor driven this
    // way — only the near part has to hold, since the spine walk hunts its own
    // way inland from here and a cave that runs out of hill early is a shorter
    // cave, not a failed one.
    const reach = Math.min(DEPTH * 0.45, 20);
    let cover = 0, ok = true;
    for (let k = 1; k <= 5; k++) {
      const f = (k / 5) * reach;
      const px = x + inx * f, pz = z + inz * f;
      if (Math.hypot(px, pz) > shoreRadius(Math.atan2(pz, px)) - 4) { ok = false; break; }
      // the cover that matters is how thick the hill GETS, not how thin it is
      // at the arch — right at the mouth it is zero by definition
      cover = islandHeight(px, pz) - h;
    }
    if (!ok || cover < CORR_H + 6) continue;
    // how far the ground has fallen away 6m out in front. A sheer face is
    // allowed — the spur builds its own ledge across it — but a natural bench
    // is worth a lot more than one that has to be carved.
    const drop = h - islandHeight(x - inx * 6, z - inz * 6);
    if (drop > 8) continue;               // a cave, not a hole in mid-air
    const azH = Math.atan2(z, x);
    const cK = cliffK(azH);
    const score = Math.min(cover, 34) * 1.2 + (1 - sy) * 22
      - Math.abs(h - hWant) * 1.35
      - Math.max(drop - 3, 0) * 1.1
      + (wantCliff
        ? cK * 12 - Math.max(angDist(azH, arc.az) - arc.half, 0) * 6
        : (1 - cK) * 8);
    consider({ x, z, y: h, inx, inz, cover, score });
  }
  // Every island has a cave, because every island's bats have to roost
  // somewhere. If the hunt came up short, the mountain always has more rock
  // behind it than a cave needs: walk in toward the summit from the flank.
  if (shortlist.length < 3) {
    for (let i = 0; i < 200; i++) {
      const a = cr() * Math.PI * 2;
      const rr = (0.30 + cr() * 0.55) * Math.max(P.rx, P.rz);
      const x = P.x + Math.cos(a) * rr, z = P.z + Math.sin(a) * rr;
      const h = islandHeight(x, z);
      if (h < 4 || Math.hypot(x - P.x, z - P.z) < PEAK_KEEP) continue;
      const ix = P.x - x, iz = P.z - z;
      const il = Math.hypot(ix, iz) || 1;
      const inx = ix / il, inz = iz / il;
      const f = Math.min(DEPTH * 0.45, 20);
      const cover = islandHeight(x + inx * f, z + inz * f) - h;
      if (cover < CORR_H + 4) continue;
      consider({ x, z, y: h, inx, inz, cover, score: cover });
    }
  }
  if (!shortlist.length) return; // an island with no hill anywhere: impossible

  // ---- drive a corridor from a candidate mouth ----
  // Returns the whole shape, plus how many metres of it end up with real rock
  // overhead, which is the only test of a cave that matters.
  function growSpine(M) {
    // The landing: straight out in front of a cave in a sea-cliff face is thin
    // air, so the apron is HUNTED for — a ring around the mouth, scored on
    // standing at the mouth's own height, on flat-enough ground, on the open
    // side. That is the ledge the footpath's spur traverses the face to reach.
    let approach = null, aScore = -Infinity;
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      const out = -(Math.cos(a) * M.inx + Math.sin(a) * M.inz); // 1 = dead ahead
      // Roughly in FRONT of the arch, not just anywhere outside it. The ravine
      // runs from here to the mouth, so a landing off to one side puts the
      // arch round a bend: you walk into a defile and cannot see what it leads
      // to until you are in it. Within about 70° of dead ahead keeps the mouth
      // in view from the moment the footpath drops you off.
      if (out < 0.34) continue;
      for (const rr of [6.5, 10, 14]) {
        const x = M.x + Math.cos(a) * rr, z = M.z + Math.sin(a) * rr;
        if (Math.hypot(x, z) > shoreRadius(Math.atan2(z, x)) - 5) continue;
        const h = islandHeight(x, z);
        // a ravine can only ever CUT, so a landing below the mouth leaves a
        // sheer step the cave cannot fix — uphill of the arch is worth a lot
        const sc = -Math.abs(h - M.y) * 1.2 - Math.max(M.y - h, 0) * 5
          + out * 9 + islandSlopeY(x, z, 1.1) * 9 - rr * 0.2;
        if (sc > aScore) { aScore = sc; approach = { x, z, y: h }; }
      }
    }
    if (!approach) approach = { x: M.x - M.inx * 7, z: M.z - M.inz * 7, y: M.y };
    // How far below the arch the best standing room in front of it lies. The
    // ravine can only CUT, and the spur can only build a bench on ground that
    // exists, so a mouth whose whole apron is thin air over the sea is not a
    // cave anybody can reach — and the shortlist has more candidates.
    const landDrop = M.y - islandHeight(approach.x, approach.z);

    const st = [];
    const chambers = [];
    const push = (x, z, f, w, h) => st.push({ x, z, f, w, h });

    // The entrance ravine runs from the landing down to the arch, and the cave
    // cuts it itself: a defile at a grade you can walk, aimed at the landing
    // rather than straight down the fall line (in a sea-cliff face the fall
    // line points at thin air). The footpath's spur therefore only ever has to
    // reach ordinary ground — the last stretch in is the cave's own work.
    const aL = Math.max(Math.hypot(approach.x - M.x, approach.z - M.z), 5);
    const aox = (approach.x - M.x) / aL, aoz = (approach.z - M.z) / aL;
    const rampUp = Math.min(Math.max(approach.y - M.y, 0), aL * 0.25);
    approach = { x: M.x + aox * aL, z: M.z + aoz * aL, y: M.y + rampUp };
    // The entrance FLARES: an arch the size of the passage behind it is a
    // hole you have to be told about, while a mouth half again as wide and
    // half again as tall reads as a cave from across the valley — which is
    // also what water does to an entrance over a few thousand years.
    push(M.x + aox * (aL + 3.0), M.z + aoz * (aL + 3.0), M.y + rampUp + 0.5,
      0.3, Math.max(CORR_H * 0.7, 2.2));
    push(M.x + aox * aL * 0.55, M.z + aoz * aL * 0.55, M.y + rampUp * 0.55,
      CORR_W * 1.65, CORR_H * 1.35);
    push(M.x, M.z, M.y, CORR_W * 1.5, CORR_H * 1.45);

    // where along the spine the chambers open out
    const nCham = size === 'shelter' ? 1 : size === 'cave' ? 1 + (cr() < 0.5 ? 1 : 0) : 2;
    const chamAt = [];
    for (let i = 0; i < nCham; i++) {
      chamAt.push(DEPTH * (nCham === 1 ? 0.82 : 0.46 + i * 0.42) + (cr() - 0.5) * 4);
    }

    let cx = M.x, cz = M.z, cf = M.y;
    let dir = Math.atan2(M.inz, M.inx);
    let s = 0;
    const STEP = 4.0;
    const MAXDROP = STEP * 0.26; // the floor never steps more than a walk can
                                 // take back: a bigger drop is a one-way trip
    const bendAmp = size === 'shelter' ? 0.10 : 0.30;
    const FAN = [0, 0.30, -0.30, 0.62, -0.62, 1.00, -1.00];
    let thin = 0;   // consecutive steps with too little rock overhead
    let guard = 60;
    while (s < DEPTH && guard-- > 0) {
      s += STEP;
      // The corridor snakes, but it never leaves itself without rock overhead.
      // It holds its line while the hill allows, bears uphill when the cover
      // thins, and buys the last of its headroom by diving — which is what
      // water does, and what puts the roost properly in the dark.
      const wob = (cr() - 0.5) * bendAmp;
      let nf = cf - Math.min(STEP * (0.035 + cr() * 0.055), MAXDROP);
      let bDir = null, bRoom = -Infinity;
      for (let k = 0; k < FAN.length; k++) {
        const d2 = dir + wob + FAN[k];
        const px = cx + Math.cos(d2) * STEP, pz = cz + Math.sin(d2) * STEP;
        if (Math.hypot(px, pz) > shoreRadius(Math.atan2(pz, px)) - 6) continue;
        // The corridor bears UPHILL by design, and on a flank that means at
        // the summit — where the crown and the switchback ladder both are.
        if (Math.hypot(px - P.x, pz - P.z) < PEAK_KEEP) continue;
        const room = islandHeight(px, pz) - nf;
        if (k === 0 && room >= CORR_H + 3.0) { bDir = d2; bRoom = room; break; }
        if (room > bRoom) { bRoom = room; bDir = d2; }
      }
      // every heading walked off the island or into the summit's keep-out:
      // there is nowhere left to drive, and the corridor stops HERE. (Carrying
      // on with the fallback heading is what once let a corridor bore straight
      // through the crown while every candidate step was being rejected.)
      if (bDir === null) break;
      if (bRoom < CORR_H + 2.4) {
        const dive = Math.max(Math.min(CORR_H + 3.0 - bRoom, MAXDROP - (cf - nf)), 0);
        if (nf - dive < 2.6) break;       // the floor has come down to the sea
        nf -= dive;
        bRoom += dive;
        // A thin step is not a failure. The first stretch in has thin rock
        // over it BY DEFINITION — that is the entrance defile, open to the
        // sky — so the walk keeps going while the hill is still thickening,
        // and only gives up once it plainly is not.
        if (bRoom < CORR_H + 2.4 && ++thin > 4) break;
      } else thin = 0;
      dir = bDir;
      cf = nf;
      cx += Math.cos(dir) * STEP;
      cz += Math.sin(dir) * STEP;

      // a chamber, when the spine reaches one of its marks
      const ci = chamAt.findIndex((mk) => Math.abs(mk - s) < STEP * 0.5);
      if (ci >= 0 && size !== 'shelter') {
        const cover = islandHeight(cx, cz) - cf;
        const rW = Math.min(
          (size === 'cavern' ? 6.5 + cr() * 4.5 : 5.0 + cr() * 2.5),
          Math.max(cover * 0.9, CORR_W + 1)
        );
        const rH = Math.max(
          Math.min(CORR_H + 1.6 + cr() * (size === 'cavern' ? 4.2 : 2.0), cover - 2.2),
          CORR_H * 0.92
        );
        push(cx, cz, cf, rW, rH);
        chambers.push({ x: cx, z: cz, r: rW, floor: cf, arch: cf + rH, s, cover });
        continue;
      }
      push(cx, cz, cf, CORR_W * (0.9 + cr() * 0.3), CORR_H * (0.92 + cr() * 0.2));
    }

    // the shelter's one chamber is the end of its own short corridor
    if (!chambers.length) {
      const last = st[st.length - 1];
      const cover = islandHeight(last.x, last.z) - last.f;
      last.w = Math.min(CORR_W + 1.6 + cr() * 1.4, Math.max(cover * 0.9, CORR_W + 1));
      last.h = Math.max(Math.min(CORR_H + 1.0 + cr() * 1.2, cover - 2.0), CORR_H * 0.92);
      chambers.push({
        x: last.x, z: last.z, r: last.w, floor: last.f, arch: last.f + last.h,
        s, cover,
      });
    }

    // shut the far end: the arch narrows to nothing over the last few metres
    {
      const last = st[st.length - 1];
      const bx = Math.cos(dir), bz = Math.sin(dir);
      push(last.x + bx * 2.6, last.z + bz * 2.6, last.f - 0.1,
        last.w * 0.45, Math.max(last.h * 0.55, 2.0));
      push(last.x + bx * 4.4, last.z + bz * 4.4, last.f - 0.15, 0.3, 0.15);
    }

    // how much of this corridor ends up with real rock over it — the one test
    // of a cave that matters, and the reason the shortlist exists
    let roofed = 0;
    for (let i = 1; i < st.length - 2; i++) {
      const a = st[i], b = st[i + 1];
      const L = Math.hypot(b.x - a.x, b.z - a.z);
      const n = Math.max(Math.ceil(L / 2), 1);
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
        const f = a.f + (b.f - a.f) * t, hh = a.h + (b.h - a.h) * t;
        if (islandHeightRaw(x, z) > f + hh + 0.4) roofed += L / n;
      }
    }
    return { st, chambers, approach, M, roofed, dir, landDrop };
  }

  // walk the shortlist until one of them is a cave; keep the deepest tried
  // A cave has to be two things at once: roofed, and reachable. Score both,
  // and stop at the first candidate that is plainly both.
  const grade = (g) => Math.min(g.roofed, 40) - Math.max(g.landDrop - 2, 0) * 6;
  let best = null;
  for (const c of shortlist) {
    const g = growSpine(c);
    if (!best || grade(g) > grade(best)) best = g;
    if (g.roofed >= (size === 'shelter' ? 9 : 14) && g.landDrop <= 3.5) break;
  }
  const { st, chambers, approach, M, dir } = best;

  // ---- an aven, on the caverns only: a chimney out of the biggest chamber.
  // It is nothing but a tall narrow dome stacked on that chamber — its arch
  // simply reaches past the hill surface, and the shell opens where it does,
  // so both the shaft's walls and its oculus come out of the same one rule as
  // the mouth. It has to be its own dome rather than a station on the chain,
  // because a chain is CONNECTED: a stub bolted onto the end of the spine
  // would carve a swath through the rock in between.
  let aven = null;
  if (size === 'cavern') {
    const big = chambers.reduce((a, b) => (b.cover < a.cover ? b : a));
    const ax = big.x + (cr() - 0.5) * big.r * 0.5;
    const az2 = big.z + (cr() - 0.5) * big.r * 0.5;
    const rise = islandHeightRaw(ax, az2) - big.floor;
    if (rise > 9 && rise < 44) {
      const r = 4.4 + cr() * 1.8;
      aven = {
        x: ax, z: az2, r, f: big.floor,
        h: rise + 3.6,          // reaches past the hill: the shell opens itself
        s: big.s,               // as deep in the dark as its chamber
        top: islandHeightRaw(ax, az2),
      };
    }
  }

  // ---- a still pool on the floor of one chamber, on the bigger caves.
  // 85% of non-shelters, so with the size roll above about two islands in
  // three grow a pool (and the olm that lives in it). The threshold moved
  // once already (0.72 → 0.85): the cr() draw itself must stay exactly here
  // either way, or every later draw in this stream shifts.
  let pool = null;
  if (size !== 'shelter' && cr() < 0.85) {
    const c = chambers[chambers.length - 1];
    const r = Math.min(c.r * (0.34 + cr() * 0.2), 3.6);
    pool = {
      x: c.x + (cr() - 0.5) * c.r * 0.4,
      z: c.z + (cr() - 0.5) * c.r * 0.4,
      r, depth: 0.62 + cr() * 0.30,
    };
  }

  // ---- segment cache + the plan's bounding disc ----
  let sAcc = 0;
  for (let i = 0; i < st.length; i++) {
    st[i].s = sAcc;
    if (i < st.length - 1) {
      const dx = st[i + 1].x - st[i].x, dz = st[i + 1].z - st[i].z;
      st[i].len2 = Math.max(dx * dx + dz * dz, 1e-6);
      sAcc += Math.hypot(dx, dz);
    } else {
      st[i].len2 = 1;
    }
  }
  let cX = 0, cZ = 0;
  for (const q of st) { cX += q.x; cZ += q.z; }
  cX /= st.length; cZ /= st.length;
  let rad = 0;
  for (const q of st) rad = Math.max(rad, Math.hypot(q.x - cX, q.z - cZ) + q.w + CAVE_LIP);
  if (aven) rad = Math.max(rad, Math.hypot(aven.x - cX, aven.z - cZ) + aven.r + CAVE_LIP);

  // a hole in the sea cliff, or a hole in the mountain: cliffK answers for a
  // BEARING, so the face band has to be checked too, or every inland site on
  // a cliff arc's azimuth would call itself a sea cave
  const azM = Math.atan2(M.z, M.x);
  const ci = coastInfo(azM);
  const seaCliff = ci.cliffK > 0.5
    && shoreRadius(azM) - Math.hypot(M.x, M.z) < ci.riseW + 14;

  // ---- where the colony hangs: the deepest chamber's ceiling ----
  const roostCham = chambers[chambers.length - 1];
  const roost = [];
  for (let i = 0; i < 3; i++) {
    const a = cr() * Math.PI * 2;
    const rr = roostCham.r * (0.15 + cr() * 0.45);
    roost.push({ x: roostCham.x + Math.cos(a) * rr, z: roostCham.z + Math.sin(a) * rr });
  }

  S.CAVE = {
    size, st, chambers, aven, pool, roost,
    depth: sAcc,
    wall: seaCliff ? 'sea cliff' : 'mountain flank',
    mouth: { x: M.x, z: M.z, y: M.y, inx: M.inx, inz: M.inz },
    approach: { ...approach },
    cx: cX, cz: cZ, rad, rad2: rad * rad,
  };

  // the roost anchors and the pool both want the FINISHED ground, so they are
  // measured with the carve already in force
  for (const rp of S.CAVE.roost) {
    const room = caveRoom(rp.x, rp.z);
    rp.y = room ? room.ceil - 0.18 : roostCham.arch - 0.18;
    rp.floor = room ? room.floor : roostCham.floor;
  }
  if (S.CAVE.pool) {
    // the surface sits just under the dry floor around it, so the bank is
    // bank and the dish holds real depth (the carve lands the floor on the
    // analytic value, roughness and all, so this is exact)
    const p = S.CAVE.pool;
    caveAt(p.x, p.z);
    p.level = _cvFdry - 0.05;
  }
}

// Freshwater ponds in the island's interior valleys: each one a dish scooped
// out of a low hollow, ringed by a low berm. The hunt samples the whole
// interior and keeps the lowest qualifying spot — never a mountain flank,
// never inside a peak's footprint.
function reseedLagoons(seed) {
  // islandHeight() must run un-carved while we scout for sites (S.LAGOONS
  // starts empty in the blank shape)
  const lr = mulberry32(subSeedOf(seed, 'lagoon'));

  const hunt = (rOuter) => {
    let best = null;
    for (let i = 0; i < 420; i++) {
      const az = lr() * Math.PI * 2;
      const rr = Math.sqrt(lr()) * Math.max(shoreRadius(az) - 45, 20);
      const x = Math.cos(az) * rr, z = Math.sin(az) * rr;
      const inland = shoreRadius(Math.atan2(z, x)) - Math.hypot(x, z);
      if (inland < rOuter + 10) continue;
      if (S.LAGOONS.some((P) => Math.hypot(x - P.x, z - P.z) < P.rOuter + rOuter + 7)) continue;
      // never scoop a basin out of the cave's pit (its floor is the lowest
      // ground for a long way, so the hunt would head straight for it)
      if (S.CAVE && Math.hypot(x - S.CAVE.cx, z - S.CAVE.cz) < S.CAVE.rad + rOuter + 8) continue;
      let nearPeak = false;
      for (const P of S.PEAKS) {
        if (Math.hypot(x - P.x, z - P.z) < Math.max(P.rx, P.rz) * 1.05) { nearPeak = true; break; }
      }
      if (nearPeak) continue;
      const h = islandHeight(x, z);
      if (h < 2.6) continue;  // needs elevation to hold water above the sea
      if (h > 14) continue;   // a pond lives in a valley, not on a shoulder
      if (!best || h < best.h) best = { x, z, h };
    }
    return best;
  };

  const dig = (rW, depth, w1, w2) => {
    const rOuter = rW * 1.75;         // dish + berm footprint
    const best = hunt(rOuter);
    if (!best) return false;
    S.LAGOONS.push({
      x: best.x, z: best.z, rW, rOuter,
      level: best.h - 0.05,
      depth, w1, w2,
      rBerm: rW * 1.35,
      wBerm: rW * 0.7,
      hBerm: 0.55 + lr() * 0.3,
    });
    return true;
  };

  // the main pond (draw order preserved from v1)
  dig(6.4 + lr() * 2.4, 0.8 + lr() * 0.28, lr() * Math.PI * 2, lr() * Math.PI * 2);
  // a smaller sister pond, some islands only
  if (lr() < 0.45) {
    dig(4.0 + lr() * 1.8, 0.55 + lr() * 0.25, lr() * Math.PI * 2, lr() * Math.PI * 2);
  }
}
reseedIsland();

// The primary pond — { x, z, rW, rOuter, level, depth } or null. The fig
// and the debug pondside view anchor to this one.
export function lagoonInfo() {
  return S.LAGOONS.length ? { ...S.LAGOONS[0] } : null;
}

// Every pond on this island (possibly empty).
export function lagoonsInfo() {
  return S.LAGOONS.map((L) => ({ ...L }));
}

// Depth of standing fresh water at (x, z) — 0 outside every pond.
export function lagoonDepth(x, z) {
  let d = 0;
  for (const L of S.LAGOONS) {
    if (Math.hypot(x - L.x, z - L.z) > L.rOuter) continue;
    d = Math.max(d, L.level - islandHeight(x, z));
  }
  return d;
}

// How far (x, z) stands above the nearest pond surface — negative under
// water, +Infinity outside every basin. Prop placement uses this to stay
// out of the ponds (or, for reeds, to hug their margins).
export function lagoonFreeboard(x, z) {
  let fb = Infinity;
  for (const L of S.LAGOONS) {
    if (Math.hypot(x - L.x, z - L.z) > L.rOuter) continue;
    fb = Math.min(fb, islandHeight(x, z) - L.level);
  }
  return fb;
}

// Height of whatever water surface stands over (x, z): the tidal sea, or a
// pond where it sits higher. Player physics and footprints use this so the
// ponds wade and block exactly like the sea does.
export function waterLevelAt(x, z) {
  let level = uniforms.uTide.value;
  for (const L of S.LAGOONS) {
    if (Math.hypot(x - L.x, z - L.z) > L.rOuter) continue;
    level = Math.max(level, L.level);
  }
  const C = S.CAVE;
  if (C && C.pool && Math.hypot(x - C.pool.x, z - C.pool.z) < C.pool.r) {
    level = Math.max(level, C.pool.level);
  }
  return level;
}

// polynomial smooth-max (mirror of the usual smin)
function smax(a, b, k) {
  const t = Math.min(Math.max(0.5 + (0.5 * (b - a)) / k, 0), 1);
  return a * (1 - t) + b * t + k * t * (1 - t);
}
// hoisted like smax: reseedIsland() runs at module load, and the lagoon
// hunt + trail routing sample islandHeight before this line would run
function smin(a, b, k) { return -smax(-a, -b, k); }

// Rolling hills + mountains — the island interior, past the beach apron.
function interiorField(x, z) {
  const noise = S.noise;
  const H01 = 0.5 + 0.5 * noise.fbm(x * 0.010, z * 0.010, 4);
  let h = 3.2 + 12.5 * Math.pow(Math.max(H01, 0), 1.35)
    + 1.6 * noise.fbm(x * 0.045, z * 0.045, 3);
  for (let i = 0; i < S.PEAKS.length; i++) {
    const P = S.PEAKS[i];
    const dx = x - P.x, dz = z - P.z;
    if (Math.abs(dx) > P.bb || Math.abs(dz) > P.bb) continue;
    const xr = (dx * P.cosA + dz * P.sinA) / P.rx;
    const zr = (-dx * P.sinA + dz * P.cosA) / P.rz;
    const u2 = xr * xr + zr * zr;
    if (u2 >= 1) continue;
    const s = 1 - u2;
    // the fbm wobble scales with u so the apex is exactly P.h — the summit
    // shelf blend below then has nothing steep to fight
    const m = P.h * s * s * (1 + 0.22 * Math.sqrt(u2) * noise.fbm(x * 0.02, z * 0.02, 3));
    h = smax(h, m, 10);
  }
  return h;
}

// World-space terrain height (y) at (x, z). Water level is y = 0. This is the
// ground the whole island is built on, cave floor included: islandHeightRaw
// is the same field with the cave carve left out, which is what the shell
// cave.js hangs over the pit needs for its top surface.
export function islandHeight(x, z) {
  return caveCarve(x, z, islandHeightRaw(x, z));
}

export function islandHeightRaw(x, z) {
  const noise = S.noise;
  const r = Math.hypot(x, z);
  const theta = Math.atan2(z, x);
  const d = r - shoreRadius(theta); // signed dist to shoreline: - inland, + offshore

  let h;
  let fineK = 1; // fine-detail gain (the summit shelf and trails calm it)
  if (d >= 0) {
    // offshore stays byte-identical to v1: gentle turquoise shelf, then a
    // drop-off to the sea floor — every reef/sealife depth gate depends on it
    const shelf = Math.min(d, 80) * 0.055;
    const drop = 10.0 * THREE.MathUtils.smoothstep(d, 30, 78);
    h = -(shelf + drop);
    // subtle offshore sand bars
    h += Math.exp(-((d - 13) ** 2) / 90) * 0.28 * Math.sin(d * 0.7 + theta * 3.0);
  } else {
    const t = -d; // meters inland
    const cK = cliffK(theta); // sets _cH/_cW for the dominant arc

    // sandy profile: the original beach apron, blending into the interior
    const wIn = t <= 32 ? 0 : t >= 70 ? 1 : sstep(32, 70, t);
    let hBeach = 0;
    if (wIn < 1) {
      // beach climbing into a low dune plateau — EXACT v1 formula
      hBeach = 4.6 * Math.tanh((t * 0.085) / 4.6 * 3.2);
      const duneAmp = Math.min(t / 16, 1) * 1.35;
      hBeach += duneAmp * noise.fbm(x * 0.045, z * 0.045, 4);
    }
    let hInt = 0;
    let hasInt = false;
    if (wIn > 0) { hInt = interiorField(x, z); hasInt = true; }
    h = hBeach + (hInt - hBeach) * wIn;

    // cliff profile: no apron — rock climbs straight out of the sea onto a
    // headland shelf that hands over to the interior
    if (cK > 0.002) {
      if (!hasInt) hInt = interiorField(x, z);
      const face = _cH * Math.pow(sstep(0, _cW, t + 1.5), 0.8)
        + 0.9 * noise.fbm(x * 0.11, z * 0.11, 3) * sstep(2, _cW, t);
      const top = smax(hInt, _cH * (1 - sstep(_cW, _cW + 60, t)), 5);
      const hCliff = face + (top - face) * sstep(_cW * 0.8, _cW + 8, t);
      h += (hCliff - h) * cK;
    }
  }

  // the sandbar cay rises smoothly out of the shelf
  const dc = Math.hypot(x - S.CAY_POS.x, z - S.CAY_POS.z);
  if (dc < 26) {
    const p = 0.38 - 3.0 * (dc / 20) * (dc / 20);
    h = smax(h, p, 0.5);
  }

  // the interior ponds: dishes scooped out with smooth-min so their banks
  // blend into the ground instead of cutting crater lips
  for (let li = 0; li < S.LAGOONS.length; li++) {
    const L = S.LAGOONS[li];
    const dx = x - L.x, dz = z - L.z;
    const dl = Math.hypot(dx, dz);
    if (dl < L.rOuter * 1.8) {
      const ang = Math.atan2(dz, dx);
      // wobble the radius so the pond is kidney-shaped, not a bullseye
      const rW = L.rW
        * (1 + 0.15 * Math.sin(3 * ang + L.w1) + 0.08 * Math.sin(5 * ang + L.w2));
      const u = dl / rW;
      const out = Math.max(0, u - 1);
      const bowl = L.level - L.depth + L.depth * u * u + 2.6 * out * out;
      h = smin(h, bowl, 1.1);

      // low berm just outside the waterline, wobbled so it isn't a donut.
      // smax means it only shows up where the ground is already too low.
      const t = (dl - L.rBerm) / L.wBerm;
      const berm = L.level + L.hBerm * (1 + 0.4 * Math.sin(3 * ang + L.w2))
        - 1.8 * t * t;
      h = smax(h, berm, 0.9);
    }
  }

  // the summit shelf: a guaranteed-flat crown on the tallest peak, so the
  // cairn and campfire always have level ground with a view
  let shelfM = 0;
  if (S.PEAKS.length) {
    const P = S.PEAKS[0];
    const dx = x - P.x, dz = z - P.z;
    const d2 = dx * dx + dz * dz;
    const rOut = P.shelfR + 6;
    if (d2 < rOut * rOut) {
      shelfM = 1 - sstep(P.shelfR, rOut, Math.sqrt(d2));
      h += (P.h - h) * shelfM;
      fineK *= 1 - 0.85 * shelfM;
    }
  }

  // the footpath: blend the ground onto the grade-relaxed trail profile —
  // a bench cut into slopes, a causeway over dips, walkable end to end.
  // Deep cuts widen their mouth so a crossing reads as a ravine with
  // shouldered sides, never a vertical slot. The summit shelf outranks the
  // carve: the trail arrives at its edge and the flat crown takes over.
  if (TRAILGRID && shelfM < 0.999 && trailQueryFast(x, z)) {
    const cut = Math.abs(_tqY - h);
    const out = Math.min(Math.max(CARVE_OUT, cut * 0.85), 9);
    const m = (1 - sstep(CARVE_IN, out, _tqD)) * (1 - shelfM);
    if (m > 0) {
      h += (_tqY - h) * m;
      fineK *= 1 - 0.7 * m;
    }
  }

  // fine surface detail everywhere (fades in deep water)
  const fine = noise.fbm(x * 0.35, z * 0.35, 3) * 0.11
    + noise.fbm(x * 0.09, z * 0.09, 3) * 0.22;
  h += fine * THREE.MathUtils.clamp(1 - (-h - 4) / 6, 0.25, 1) * fineK;

  return h;
}

// The height of the ground you can actually stand on. The chunk mesh samples
// islandHeight on a lattice and draws FLAT TRIANGLES between those samples, so
// the drawn surface departs from the smooth field by several centimetres
// wherever the ground curves inside one cell — measured at +7.5cm / -9.8cm
// along one stretch of beach. Anything tall enough not to care can keep using
// islandHeight; anything small enough for that to swallow it (a turtle
// hatchling is 9.5cm nose to tail) has to be placed on the triangles instead.
//
// Reproduces chunkGeometry's fine grid exactly: vertices every CHUNK/32, each
// cell split a→c→b / b→c→d, i.e. along the anti-diagonal. Coarse offshore
// chunks use a 6m pitch, but nothing that needs this is ever out there.
export function terrainHeight(x, z) {
  return drawnHeight(x, z, islandHeight);
}

// The same drawn surface for the UN-carved field. The cave shell's top sheet
// is built on this, not on islandHeightRaw: it puts the shell exactly in the
// plane of the terrain triangles it has to meet, so the seam around the cave
// closes to the last bit no matter what lattice the shell itself uses.
export function terrainHeightRaw(x, z) {
  return drawnHeight(x, z, islandHeightRaw);
}

// The drawn SEABED: the same triangle surface, but on the pitch buildTerrain
// actually laid down at this spot — fine 1.5m inshore, coarse 6m past the
// 35m line (terrainHeight above hard-codes the fine grid; nothing ashore
// needs more). On the drop-off the coarse triangles can bow a hand's width
// off the analytic field, which is a whole sea urchin: hand-sized reef props
// (urchins, sea stars, anemones, the clams' seats) sit on THIS, exactly the
// way hatchlings sit on terrainHeight.
export function seabedHeight(x, z) {
  const fine = chunkClass(Math.floor(x / CHUNK) * CHUNK, Math.floor(z / CHUNK) * CHUNK).fine;
  return drawnHeight(x, z, islandHeight, fine ? CHUNK / 32 : CHUNK / 8);
}

function drawnHeight(x, z, hf, pitch = CHUNK / 32) {
  // CHUNK is declared further down the file; only called after module init
  const x0 = Math.floor(x / pitch) * pitch;
  const z0 = Math.floor(z / pitch) * pitch;
  const u = (x - x0) / pitch, v = (z - z0) / pitch;
  const hA = hf(x0, z0);
  const hB = hf(x0 + pitch, z0);
  const hC = hf(x0, z0 + pitch);
  if (u + v <= 1) return hA + u * (hB - hA) + v * (hC - hA);
  const hD = hf(x0 + pitch, z0 + pitch);
  return hD + (1 - u) * (hC - hD) + (1 - v) * (hB - hD);
}

export function islandNormal(x, z, eps = 0.35) {
  return islandNormalInto(x, z, new THREE.Vector3(), eps);
}

// The same normal into a caller-owned vector: the per-frame callers (nuts,
// prints, the stranded bottle, the nesting turtle) were allocating a fresh
// Vector3 apiece every frame through the one above.
export function islandNormalInto(x, z, out, eps = 0.35) {
  const hx = islandHeight(x + eps, z) - islandHeight(x - eps, z);
  const hz = islandHeight(x, z + eps) - islandHeight(x, z - eps);
  return out.set(-hx / (2 * eps), 1, -hz / (2 * eps)).normalize();
}

// Allocation-free normal.y — the gate hot placement loops and the player's
// slope rule actually need (1 = flat, 0 = vertical).
export function islandSlopeY(x, z, eps = 0.6) {
  const gx = (islandHeight(x + eps, z) - islandHeight(x - eps, z)) / (2 * eps);
  const gz = (islandHeight(x, z + eps) - islandHeight(x, z - eps)) / (2 * eps);
  return 1 / Math.sqrt(gx * gx + gz * gz + 1);
}

// ------------------------------------------------------------------ biomes
// One classification shared by the CPU (placement, footprints, audio) and
// the baked mask the ground shader samples — they can never disagree.
function classifyWeights(x, z, h, slopeY, out) {
  const r = Math.hypot(x, z);
  const theta = Math.atan2(z, x);
  const t = shoreRadius(theta) - r; // + inland
  const cK = cliffK(theta);

  let sand;
  if (t <= 0) {
    sand = 1; // seafloor and the water's edge are always sand
  } else {
    sand = (1 - sstep(28, 55, t)) * (1 - cK * 0.85);
  }
  for (const L of S.LAGOONS) {
    const dl = Math.hypot(x - L.x, z - L.z);
    if (dl < L.rOuter * 1.35) {
      sand = Math.max(sand, 1 - sstep(L.rOuter * 0.95, L.rOuter * 1.35, dl));
    }
  }
  const dc = Math.hypot(x - S.CAY_POS.x, z - S.CAY_POS.z);
  if (dc < 26) sand = Math.max(sand, 1 - sstep(14, 24, dc));

  // the cave: bare rock, floor to brow. The shell cave.js draws over the pit
  // samples this very mask for its top surface, so the outcrop above the cave
  // and the hill around it are one continuous piece of ground.
  const caveW = caveAt(x, z) ? _cvK : 0;

  // the dirt ribbon paints the walkable bench, not its cut walls
  const trail = trailMask(x, z) * (1 - sstep(0.35, 0.55, 1 - slopeY)) * (1 - caveW);
  const steep = sstep(0.13, 0.34, 1 - slopeY);                 // rock from ~30°
  // the cliff-face band goes full rock only where the ground actually
  // tilts — the flat headland shelf keeps a heathy mix
  const face = cK * sstep(2, 8, t) * (1 - sstep(_cW + 20, _cW + 60, t))
    * (0.4 + 0.6 * sstep(0.05, 0.18, 1 - slopeY));
  const alt = sstep(26, 34, h) * (0.55 + 0.45 * sstep(0.04, 0.15, 1 - slopeY));
  const rock = Math.min(Math.max(Math.max(steep, Math.max(face, alt)), caveW), 1) * (1 - trail);

  const forest = sstep(38, 58, t)
    * sstep(3.0, 5.0, h) * (1 - sstep(22, 28, h))
    * (1 - sstep(0.10, 0.20, 1 - slopeY))
    * (1 - rock) * (1 - Math.min(sand, 1)) * (1 - trail);

  out.sand = Math.max(sand * (1 - rock) * (1 - trail), 0);
  out.trail = trail;
  out.rock = rock;
  out.forest = Math.max(forest, 0);
  out.t = t;
  out.cliffK = cK;
  return out;
}

// Cheap biome classification at a point. Pass pre.h / pre.slopeY when the
// caller already knows them (the bake does) to skip the height samples.
export function biomeAt(x, z, pre) {
  const h = pre && pre.h !== undefined ? pre.h : islandHeight(x, z);
  const slopeY = pre && pre.slopeY !== undefined ? pre.slopeY : islandSlopeY(x, z);
  const w = classifyWeights(x, z, h, slopeY, {
    sand: 0, trail: 0, rock: 0, forest: 0, t: 0, cliffK: 0,
  });
  let kind = 'meadow';
  if (w.t <= 0) kind = 'seafloor';
  else if (w.trail > 0.5) kind = 'trail';
  else if (w.rock >= Math.max(w.sand, w.forest, 0.45)) kind = 'rock';
  else if (w.sand >= Math.max(w.forest, 0.45)) kind = 'beach';
  else if (w.forest > 0.35) kind = 'forest';
  return {
    kind,
    w: { sand: w.sand, trail: w.trail, rock: w.rock, forest: w.forest },
    t: w.t, cliffK: w.cliffK, slopeY, h,
  };
}

// ------------------------------------------------------------------ baked maps
// One pass of islandHeight feeds two textures: the half-float heightmap the
// water shader samples for depth, and an RGBA biome mask (R sand, G trail,
// B rock, A forest) the ground shader blends by. Both cover ±hmapHalf().
//
// The CPU-side arrays ride along in the result: the parchment atlas traces
// its contours and biome washes straight out of them, so opening the chart
// never re-bakes a million height samples. `biome` is the very array the
// biome texture holds, so only `heights` costs anything to keep around.
// The synchronous bake: drains the generator in one breath. Tooling and the
// live reseed path (auditMany) still call this.
export function bakeMaps(size = 1024) {
  const g = bakeMapsGen(size);
  let r = g.next();
  while (!r.done) r = g.next();
  return r.value;
}

// The same bake as a generator: it yields its progress (0..1) every 64 rows
// so the boot can breathe between slices and paint a loading bar. Row order
// is identical to the drained version, so both produce the same island bit
// for bit — islandHeight is a pure function of the seed, never of timing.
export function* bakeMapsGen(size = 1024) {
  const HH = S.HMAP_HALF;
  const hs = new Float32Array(size * size);
  const hdata = new Uint16Array(size * size);
  for (let j = 0; j < size; j++) {
    const z = (j / (size - 1) - 0.5) * 2 * HH;
    for (let i = 0; i < size; i++) {
      const x = (i / (size - 1) - 0.5) * 2 * HH;
      const h = islandHeight(x, z);
      hs[j * size + i] = h;
      hdata[j * size + i] = THREE.DataUtils.toHalfFloat(h);
    }
    if ((j & 63) === 63) yield (j + 1) / (2 * size);
  }
  const heightTex = new THREE.DataTexture(hdata, size, size, THREE.RedFormat, THREE.HalfFloatType);
  heightTex.magFilter = heightTex.minFilter = THREE.LinearFilter;
  heightTex.wrapS = heightTex.wrapT = THREE.ClampToEdgeWrapping;
  heightTex.generateMipmaps = false;
  heightTex.needsUpdate = true;

  // biome mask from the heights already in hand — zero extra islandHeight calls
  const bdata = new Uint8Array(size * size * 4);
  const texel = (2 * HH) / (size - 1);
  const W = { sand: 0, trail: 0, rock: 0, forest: 0, t: 0, cliffK: 0 };
  for (let j = 0; j < size; j++) {
    const z = (j / (size - 1) - 0.5) * 2 * HH;
    const j0 = Math.max(j - 1, 0) * size, j1 = Math.min(j + 1, size - 1) * size;
    for (let i = 0; i < size; i++) {
      const x = (i / (size - 1) - 0.5) * 2 * HH;
      const idx = j * size + i;
      const i0 = Math.max(i - 1, 0), i1 = Math.min(i + 1, size - 1);
      const gx = (hs[j * size + i1] - hs[j * size + i0]) / ((i1 - i0) * texel);
      const gz = (hs[j1 + i] - hs[j0 + i]) / (((j1 - j0) / size) * texel);
      const slopeY = 1 / Math.sqrt(gx * gx + gz * gz + 1);
      classifyWeights(x, z, hs[idx], slopeY, W);
      const k = idx * 4;
      bdata[k] = Math.round(W.sand * 255);
      bdata[k + 1] = Math.round(W.trail * 255);
      bdata[k + 2] = Math.round(W.rock * 255);
      bdata[k + 3] = Math.round(W.forest * 255);
    }
    if ((j & 63) === 63) yield (size + j + 1) / (2 * size);
  }
  const biomeTex = new THREE.DataTexture(bdata, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  biomeTex.magFilter = biomeTex.minFilter = THREE.LinearFilter;
  biomeTex.wrapS = biomeTex.wrapT = THREE.ClampToEdgeWrapping;
  biomeTex.generateMipmaps = false;
  biomeTex.needsUpdate = true;

  return { heightTex, biomeTex, half: HH, size, heights: hs, biome: bdata };
}

// ------------------------------------------------------------------ terrain mesh
// The ground is a grid of world-space chunk meshes sharing one material:
// fine (1.5m) over the island and its nearshore, coarse (6m) across the
// outer seabed, skipped entirely once the deep floor flattens out. Chunks
// frustum-cull individually — a mountain island can't be one giant mesh.
const CHUNK = 48;

// One chunk's grid class, from a coarse lattice of signed shore distances:
// fine 1.5m cells inshore and on the cay's islet, coarse 6m out to sea.
// Shared by buildTerrain and seabedHeight — the two MUST read the same
// answer, or props seated on the drawn floor reproduce the wrong triangles.
function chunkClass(x0, z0) {
  let dMin = Infinity;
  for (let j = 0; j <= 4; j++) {
    for (let i = 0; i <= 4; i++) {
      const x = x0 + (i / 4) * CHUNK, z = z0 + (j / 4) * CHUNK;
      const d = Math.hypot(x, z) - shoreRadius(Math.atan2(z, x));
      if (d < dMin) dMin = d;
    }
  }
  // the cay is a walkable islet — keep it on the fine grid
  const ccx = x0 + CHUNK / 2 - S.CAY_POS.x, ccz = z0 + CHUNK / 2 - S.CAY_POS.z;
  const nearCay = Math.hypot(ccx, ccz) < 26 + CHUNK * 0.75;
  return { dMin, fine: dMin < 35 || nearCay };
}

function chunkGeometry(x0, z0, segs, skirt) {
  const pitch = CHUNK / segs;
  const n = segs + 1;
  // the cave's hole: only the few chunks it reaches pay for the test
  const hole = caveNearBox(x0 - pitch, z0 - pitch, x0 + CHUNK + pitch, z0 + CHUNK + pitch);
  // sample a lattice one ring wider than the chunk for seam-exact normals
  const ln = segs + 3;
  const lat = new Float32Array(ln * ln);
  for (let j = 0; j < ln; j++) {
    const z = z0 + (j - 1) * pitch;
    for (let i = 0; i < ln; i++) {
      lat[j * ln + i] = islandHeight(x0 + (i - 1) * pitch, z);
    }
  }

  const skirtVerts = skirt ? 4 * n : 0;
  const pos = new Float32Array((n * n + skirtVerts) * 3);
  const nrm = new Float32Array((n * n + skirtVerts) * 3);
  const uv = new Float32Array((n * n + skirtVerts) * 2);
  // exact size, computed up front: a fine chunk used to push ~14k indices
  // into a plain array one at a time, ~1M pushes across the whole ground.
  // Width picked the way setIndex(array) would have, so buffers match.
  const IndexType = n * n + skirtVerts > 65536 ? Uint32Array : Uint16Array;
  const idx = new IndexType(segs * segs * 6 + (skirt ? 4 * (n - 1) * 6 : 0));
  let ic = 0;
  const TILE = 5.2;

  for (let j = 0; j < n; j++) {
    const z = z0 + j * pitch;
    for (let i = 0; i < n; i++) {
      const x = x0 + i * pitch;
      const v = j * n + i;
      const li = (j + 1) * ln + (i + 1);
      pos[v * 3] = x;
      pos[v * 3 + 1] = lat[li];
      pos[v * 3 + 2] = z;
      const hx = (lat[li + 1] - lat[li - 1]) / (2 * pitch);
      const hz = (lat[li + ln] - lat[li - ln]) / (2 * pitch);
      const inv = 1 / Math.sqrt(hx * hx + hz * hz + 1);
      nrm[v * 3] = -hx * inv;
      nrm[v * 3 + 1] = inv;
      nrm[v * 3 + 2] = -hz * inv;
      uv[v * 2] = x / TILE;
      uv[v * 2 + 1] = z / TILE;
    }
  }
  for (let j = 0; j < segs; j++) {
    for (let i = 0; i < segs; i++) {
      const a = j * n + i, b = a + 1, c = a + n, dd = c + 1;
      if (hole) {
        // a cell with ANY corner inside the cave's carve is left out: the hole
        // is generous by up to a cell, and the shell's lap is wider than that
        const px0 = x0 + i * pitch, pz0 = z0 + j * pitch;
        if (caveSkipsTerrain(px0, pz0) || caveSkipsTerrain(px0 + pitch, pz0)
          || caveSkipsTerrain(px0, pz0 + pitch)
          || caveSkipsTerrain(px0 + pitch, pz0 + pitch)) continue;
      }
      // wound to face +Y
      idx[ic++] = a; idx[ic++] = c; idx[ic++] = b;
      idx[ic++] = b; idx[ic++] = c; idx[ic++] = dd;
    }
  }

  // skirt: the rim ring extruded 1.2m down, hiding fine/coarse T-junction
  // cracks along the deep-water band
  if (skirt) {
    const edges = [
      { walk: (k) => k, out: [0, -1] },                    // -z edge, left→right
      { walk: (k) => (n - 1) * n + (n - 1 - k), out: [0, 1] }, // +z edge, right→left
      { walk: (k) => (n - 1 - k) * n, out: [-1, 0] },      // -x edge, far→near
      { walk: (k) => k * n + (n - 1), out: [1, 0] },       // +x edge, near→far
    ];
    let sv = n * n;
    for (const e of edges) {
      const base = sv;
      for (let k = 0; k < n; k++) {
        const rim = e.walk(k);
        pos[sv * 3] = pos[rim * 3];
        pos[sv * 3 + 1] = pos[rim * 3 + 1] - 1.2;
        pos[sv * 3 + 2] = pos[rim * 3 + 2];
        nrm[sv * 3] = e.out[0];
        nrm[sv * 3 + 1] = 0;
        nrm[sv * 3 + 2] = e.out[1];
        uv[sv * 2] = pos[rim * 3] / TILE;
        uv[sv * 2 + 1] = pos[rim * 3 + 2] / TILE;
        sv++;
      }
      for (let k = 0; k < n - 1; k++) {
        const r0 = e.walk(k), r1 = e.walk(k + 1);
        const s0 = base + k, s1 = base + k + 1;
        // each edge walks with the chunk on its LEFT, so rim→skirt quads
        // wound this way face outward
        idx[ic++] = r0; idx[ic++] = r1; idx[ic++] = s0;
        idx[ic++] = r1; idx[ic++] = s1; idx[ic++] = s0;
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  // the cave's hole leaves the tail of the index buffer unwritten; a chunk that
  // skipped nothing hands over the whole array, as it always did
  geo.setIndex(new THREE.BufferAttribute(ic === idx.length ? idx : idx.subarray(0, ic), 1));
  geo.computeBoundingSphere();
  return geo;
}

export function buildTerrain(maps) {
  const mat = buildTerrainMaterial(maps);
  const group = new THREE.Group();
  group.name = 'terrain';

  // Last chunk ring: seabed flattening out. Rides the swim fence (SWIM_MAX in
  // player.js, 85m) plus 20m so a swimmer pinned on the line still sees drawn
  // floor to the fog, never the torn edge of the world. (Not imported: player
  // already imports this module, and 20m of margin outlives a cycle.)
  const reach = S.SHORE_RANGE.max + 105;
  const half = Math.ceil(reach / CHUNK);
  for (let cj = -half; cj < half; cj++) {
    for (let ci = -half; ci < half; ci++) {
      const x0 = ci * CHUNK, z0 = cj * CHUNK;
      const { dMin, fine } = chunkClass(x0, z0);
      if (dMin > 105) continue; // flat deep floor: the ocean covers it

      const geo = chunkGeometry(x0, z0, fine ? 32 : 8, !fine);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      // only ground that can throw a real shadow (hills, mountains) joins
      // the shadow pass — beach chunks would just burn fill rate
      let maxH = -Infinity;
      const p = geo.attributes.position;
      for (let i = 1; i < p.count * 3; i += 3) if (p.array[i] > maxH) maxH = p.array[i];
      mesh.castShadow = maxH > 12;
      group.add(mesh);
    }
  }
  return group;
}

// The terrain's detail maps carry no seed: every one of them is painted from
// a fixed RNG, so the same four canvases come out for every island. They also
// live only inside the shader closure below, where the rebuild's disposeDeep
// walk can't reach them — so bake them once and lend them to each new island.
let _detail = null;
function detailMaps() {
  if (!_detail) {
    _detail = {
      caustics: causticTexture(),
      breakup: foamTexture(), // reused as a generic tileable noise mask
      grassMap: forestFloorTexture(),
      rockMap: rockTexture(),
    };
  }
  return _detail;
}

function buildTerrainMaterial(maps) {
  const { map, normalMap } = sandTextures();
  const TILE = 5.2; // meters per texture repeat
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  map.repeat.set(1, 1); // chunk UVs are world-space (x/TILE, z/TILE) already
  normalMap.repeat.set(1, 1);

  const mat = new THREE.MeshStandardMaterial({
    map,
    normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.88,
    metalness: 0.0,
  });

  const { caustics, breakup, grassMap, rockMap } = detailMaps();

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uSunI = uniforms.uSunI;
    shader.uniforms.uBio = uniforms.uBio;
    shader.uniforms.uTide = uniforms.uTide;
    shader.uniforms.uTideAng = uniforms.uTideAng;
    shader.uniforms.uRainWet = uniforms.uRainWet;
    shader.uniforms.uLagoon = uniforms.uLagoon;
    shader.uniforms.uLagoon2 = uniforms.uLagoon2;
    shader.uniforms.uCaustic = { value: caustics };
    shader.uniforms.uBreakup = { value: breakup };
    shader.uniforms.uGrassMap = { value: grassMap };
    shader.uniforms.uRockMap = { value: rockMap };
    shader.uniforms.uBiome = { value: maps.biomeTex };
    shader.uniforms.uBiomeHalf = { value: maps.half };
    Object.assign(shader.uniforms, swashUniforms);

    shader.vertexShader = `
      varying vec3 vWPos;
      varying vec3 vNrmW;
    ` + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
       vNrmW = normalize(mat3(modelMatrix) * objectNormal);`
    );

    shader.fragmentShader = `
      uniform float uTime;
      uniform float uSunI;
      uniform float uBio;
      uniform float uTide;
      uniform float uTideAng;
      uniform float uRainWet;
      uniform vec4 uLagoon;
      uniform vec4 uLagoon2;
      uniform sampler2D uCaustic;
      uniform sampler2D uBreakup;
      uniform sampler2D uGrassMap;
      uniform sampler2D uRockMap;
      uniform sampler2D uBiome;
      uniform float uBiomeHalf;
      uniform vec4 uZone1;
      uniform float uZone1Ph;
      uniform vec4 uZone2;
      uniform float uZone2Ph;
      uniform vec2 uAmbient;
      uniform float uDrySecs;
      varying vec3 vWPos;
      varying vec3 vNrmW;
      float bhash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      ${SWASH_GLSL}
    ` + shader.fragmentShader
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          // large-scale tonal variation to break texture tiling
          float macro = texture2D(uBreakup, vWPos.xz * 0.012).r;
          float macro2 = texture2D(uBreakup, vWPos.xz * 0.05 + 17.3).r;
          diffuseColor.rgb *= mix(vec3(0.90, 0.87, 0.80), vec3(1.10, 1.06, 0.99), macro);
          diffuseColor.rgb *= mix(1.0, 0.90, smoothstep(0.62, 0.9, macro2));

          // --- biome blend: sand → forest floor → rock → trail dirt ---
          // weights come from the baked mask (R sand, G trail, B rock,
          // A forest); slope-rock is sharpened per-fragment off the real
          // normal so cliff faces stay crisp between mask texels.
          vec2 buv = (vWPos.xz + uBiomeHalf) / (2.0 * uBiomeHalf);
          vec4 bio = texture2D(uBiome, buv);
          vec3 nrmW = normalize(vNrmW);
          float slopeRock = smoothstep(0.16, 0.34, 1.0 - nrmW.y);
          float rockW = min(max(bio.b, slopeRock) * (1.0 - bio.g), 1.0);
          float trailW = bio.g;
          float forestW = bio.a * (1.0 - rockW) * (1.0 - trailW);
          float sandW = clamp(bio.r * (1.0 - rockW) * (1.0 - trailW), 0.0, 1.0);
          // whatever's left inland reads as dry meadow grass
          float meadowW = clamp(1.0 - sandW - rockW - trailW - forestW, 0.0, 1.0);

          vec3 grassC = texture2D(uGrassMap, vWPos.xz / 7.5).rgb;
          // rock: strata band in a vertical plane on faces, flat map on tops
          // (a pure vertical projection smears one texel row across level
          // ground as streaks)
          vec2 ruv = (abs(nrmW.x) > abs(nrmW.z) ? vWPos.zy : vWPos.xy) / 9.0;
          vec3 rockV = texture2D(uRockMap, ruv).rgb;
          vec3 rockH = texture2D(uRockMap, vWPos.xz / 9.0).rgb;
          vec3 rockC = mix(rockV, rockH, smoothstep(0.5, 0.8, nrmW.y));
          vec3 meadowC = mix(grassC, vec3(0.62, 0.58, 0.34), 0.45); // sun-dried grass

          vec3 ground = diffuseColor.rgb;
          ground = mix(ground, meadowC * (0.8 + 0.4 * macro), meadowW);
          ground = mix(ground, grassC * (0.82 + 0.36 * macro), forestW);
          ground = mix(ground, rockC * (0.88 + 0.24 * macro), rockW);
          ground = mix(ground, diffuseColor.rgb * vec3(0.72, 0.60, 0.48), trailW);
          diffuseColor.rgb = ground;
          vSandW = sandW;

          // --- wet sand from the shared swash model ---
          // ragged wet line: jitter the effective height with noise.
          // hAbs is absolute; hEff is height above the *current* waterline.
          float hAbs = vWPos.y + (macro2 - 0.5) * 0.16;
          float hEff = hAbs - uTide;
          float az = atan(vWPos.z, vWPos.x);
          float H1 = uZone1.z * sw_angFall(az, uZone1.x, uZone1.y);
          float H2 = uZone2.z * sw_angFall(az, uZone2.x, uZone2.y);
          float lc = sw_lastCover(hEff, uAmbient.x, uAmbient.y, 0.0, uTime);
          lc = max(lc, sw_lastCover(hEff, H1, uZone1.w, uZone1Ph, uTime));
          lc = max(lc, sw_lastCover(hEff, H2, uZone2.w, uZone2Ph, uTime));
          float since = max(uTime - lc, 0.0);
          float wet = pow(exp(-since / uDrySecs), 0.72); // stays dark, then lets go
          // the ebbing tide leaves broad flats that dry much more slowly
          float sinceTide = sw_tideSince(hAbs, uAmbient.x * 0.7, uTideAng);
          wet = max(wet, pow(exp(-sinceTide / (uDrySecs * 3.2)), 0.72));
          wet = max(wet, 1.0 - smoothstep(0.0, 0.15, hEff)); // saturated fringe
          // rain soaks the whole island; uRainWet decays slowly after a squall
          wet = max(wet, uRainWet * (0.72 + 0.28 * macro));

          // the interior ponds have their own, permanently wet shorelines
          float lmask = 0.0, lsub = 0.0;
          for (int li = 0; li < 2; li++) {
            vec4 L = li == 0 ? uLagoon : uLagoon2;
            if (L.z <= 0.0) continue;
            float dl = length(vWPos.xz - L.xy);
            float m = 1.0 - smoothstep(L.z * 0.95, L.z * 1.3, dl);
            float ls = L.w - hAbs;             // + = under fresh water
            wet = max(wet, m * smoothstep(-0.25, 0.0, ls));
            lmask = max(lmask, m);
            lsub = max(lsub, m * max(0.0, ls));
          }
          wet = clamp(wet, 0.0, 1.0);

          // wet sand: much darker, slightly warm, water-saturated
          diffuseColor.rgb *= mix(vec3(1.0), vec3(0.44, 0.415, 0.39), wet);

          // fizzing foam residue left just behind a retreating wave
          float fpB = texture2D(uBreakup, vWPos.xz * 0.55).r;
          float resid = exp(-since / 2.4) * (1.0 - step(hEff, 0.02));
          if (resid > 0.01) {
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.91, 0.94, 0.93),
              smoothstep(0.55, 0.85, fpB) * resid * 0.55);
          }
          // bioluminescent film: a glowing strip chasing the retreating swash
          // (rises just after a spot is uncovered, gone ~2s later)
          vBio = smoothstep(0.03, 0.35, since) * exp(-since / 1.1)
            * (1.0 - step(hEff, 0.01))
            * (0.25 + 0.75 * smoothstep(0.45, 0.85, fpB));

          // underwater absorption tint (sea, or a pond standing over it);
          // lsub already carries its pond's margin mask
          float sub = max(max(0.0, uTide - vWPos.y), lsub);
          diffuseColor.rgb *= pow(vec3(0.66, 0.80, 0.84), vec3(min(sub * 0.55, 4.0)));
          vWetness = wet;
          vSub = sub;
          vLagMask = lmask;
        }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.10, vWetness);`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          // fake caustics dancing on the submerged sand (sea floor or pond bed)
          float sub = vSub;
          float cmask = smoothstep(0.05, 0.5, sub) * (1.0 - smoothstep(1.5, 7.0, sub));
          if (cmask > 0.001) {
            // sea-scale cells are metres wide and read as debris in a pond,
            // so fresh water gets a much finer, gentler pattern
            vec2 cuv = vWPos.xz * mix(0.09, 0.36, vLagMask);
            float ca = texture2D(uCaustic, cuv + uTime * vec2(0.014, 0.021)).r;
            float cb = texture2D(uCaustic, cuv * 1.37 - uTime * vec2(0.019, 0.012)).r;
            float cstr = mix(1.9, 0.8, vLagMask);
            totalEmissiveRadiance += vec3(1.0, 0.97, 0.86) * (ca * cb * cstr) * cmask * uSunI;
          }
          // sand sparkle: sparse micro-facets that glint as the view moves
          // (humus and rock barely glint — the beach keeps the glitter)
          vec3 vdir = normalize(vViewPosition);
          vec2 cell = floor(vWPos.xz * 240.0);
          float g = bhash(cell + floor(vdir.xy * 7.0));
          float glint = smoothstep(0.9975, 1.0, g) * (0.15 + 0.85 * vSandW);
          totalEmissiveRadiance += vec3(1.0, 0.98, 0.9) * glint * (0.22 + vWetness * 0.5) * uSunI;
          // night bioluminescence traces the retreating swash line, and
          // the darker the moon the further up the beach you can see it
          totalEmissiveRadiance += vec3(0.10, 1.55, 1.28) * vBio * uBio;
        }`
      );

    // declare the bridge variables once, at the top of main()
    shader.fragmentShader = shader.fragmentShader.replace(
      'void main() {',
      'float vWetness = 0.0;\nfloat vBio = 0.0;\nfloat vSub = 0.0;\nfloat vLagMask = 0.0;\nfloat vSandW = 1.0;\nvoid main() {'
    );
  };
  mat.customProgramCacheKey = () => 'cove-terrain-v8';

  return mat;
}
