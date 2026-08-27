// Sandcastles: yours to build, the sea's to take back.
//
// Hold B (or the on-screen button) on dry sand down by the water, above the
// run-up line, and one grows a couple of steps in front of you, where you
// can see your own hands work, over ~6 s in three visible passes: a packed
// mound, then the curtain wall and its keep, then the corner towers and a
// scooped moat.
// Nothing is stored but a recipe and two numbers, how far built (grow) and
// how far gone (decay), and the geometry is regenerated from those, so one
// generator draws the finished castle, the half-built one you walked away
// from, and every stage of its ruin.
//
// The ruining is the shared swash model doing its job: runupNow() says how
// far up the beach the water reaches, and every time the run-up climbs over
// a castle's foot that counts as one soaking. Four soakings finish it (edges
// slump, walls collapse, a smoothed lump, gone), and a bore that swamps the
// whole thing counts double. Left alone on dry sand it still crumbles, over
// about ten minutes. Three castles stand at a time; a fourth recycles the
// oldest.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';
import { uniforms } from '../core/env.js';
import {
  islandHeight, islandSlopeY, biomeAt, waterLevelAt, shoreRadius,
} from './island.js';
import { runupNow, DRY_SECONDS } from './swash.js';
import { sandTextures } from '../core/textures.js';
import { promptRow, onTouchUI, ROW_TWO } from '../promptpill.js';

export const BUILD_SECONDS = 6;          // hands-on time for a full castle
export const CRUMBLE_SECONDS = 600;      // dry sand alone finishes it in ~10 min
export const MAX_CASTLES = 3;
const SOAK_STAGES = 4;                   // soakings from fresh to gone
const STAGE_RATE = 0.30;                 // how fast a stage's slump plays out
const DRY_MARGIN = 0.06;                 // clearance wanted over the run-up line
// How far inland a castle still makes sense. Sand alone is no test: the
// biome runs 40 m up onto the dune plateau, and a castle up there is one
// the sea can never come for, which is the whole point of building one.
// Measured off the NOMINAL shoreline (islandHeight's own `d`, which is mean
// water level on a sandy coast) rather than the moving edge: one cheap call,
// and a spring low tide hands you the drained flats instead of taking the
// beach away. It has to clear the wet end of the band too — a spring high
// tide with the biggest bore on it only dries out ~12 m in.
const SEA_REACH = 18;
// Two steps out: far enough that the whole castle is in frame at a natural
// downward glance instead of hidden under your own feet, close enough that
// you are plainly the one building it.
const ARM = 2.0;
const AIM_SNAP = 1.0;                    // how far off your aim a castle may sit
const REACH = 3.2;                       // walk further than this and you stop building
const STILL = 1.2;                       // m/s: you can't pat sand on the move

// Metres per sand-grain repeat. The beach tiles the same maps every 5.2 m,
// which is right for ground you see from eye height; a castle you crouch
// over wants the grain five times finer.
const TILE = 1.05;

// packed-sand profile constants (metres above the sand)
const MOUND_H = 0.115;   // top of the packed apron the works stand on
const MOAT_D = 0.115;    // how deep the moat is scooped out of it
const MOAT_FLOOR = 0.014; // trough floor, kept just clear of the terrain
const BERM_H = 0.075;    // the spoil piled outside the moat
const LUMP_H = 0.095;    // the smoothed lump a ruined castle ends up as
const CRENEL = 0.55;     // a crenel's share of the merlon's height

// dry-packed sand, and the same sand straight out of the water. The wet end
// is the multiplier the ground shader darkens soaked beach by, so a soaked
// castle sits in its own wet patch instead of glowing out of it.
const DRY_TINT = new THREE.Color(0.95, 0.93, 0.90);
const WET_TINT = new THREE.Color(0.44, 0.415, 0.39);

const SM = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};
const bump = (u, c, w) => { const t = (u - c) / w; return Math.exp(-t * t); };

// ------------------------------------------------------------------ sculptor
// Positions, UVs and a grey per-vertex tint (damp sand is darker than dry,
// and one vertex-coloured mesh is one draw call for the whole castle).
class Sculpt {
  constructor() { this.pos = []; this.uv = []; this.col = []; this.idx = []; }

  v(x, y, z, u, w, tint) {
    this.pos.push(x, y, z);
    this.uv.push(u, w);
    this.col.push(tint, tint, tint);
    return this.pos.length / 3 - 1;
  }

  // top surfaces take the flat grain projection the beach itself uses
  vp(x, y, z, tint) { return this.v(x, y, z, x / TILE, z / TILE, tint); }

  quad(a, b, c, d) { this.idx.push(a, b, c, a, c, d); }
  tri(a, b, c) { this.idx.push(a, b, c); }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

// ------------------------------------------------------------------- recipe
// One roll decides what this castle wants to be. Everything after that is a
// pure function of the recipe plus (grow, decay), so a castle needs no
// memory of its own shape.
export function castleRecipe(rand) {
  const sides = 4 + Math.floor(rand() * 3);
  return {
    R: 0.90 + rand() * 0.14,             // outer radius, spoil berm included
    spin: rand() * Math.PI * 2,
    sides,
    // circumradius of the curtain wall: the corner towers stand on it, so
    // sizing by this (not the inradius) keeps them clear of the moat for a
    // square, a pentagon or a hexagon alike
    workR: 0.42 + rand() * 0.05,
    wallT: 0.062 + rand() * 0.024,
    wallH: 0.15 + rand() * 0.045,
    cells: 5 + 2 * Math.floor(rand() * 2), // merlon cells per side, always odd
    gate: Math.floor(rand() * sides),      // one side opens as a gateway
    keepR: 0.135 + rand() * 0.03,
    keepH: 0.30 + rand() * 0.09,
    towR: 0.072 + rand() * 0.022,
    towH: 0.24 + rand() * 0.08,
    flute: 7 + Math.floor(rand() * 5),   // ridges the bucket left behind
    // the rim of hand-packed sand is never a circle
    lobes: [
      { k: 3, a: 0.030 + rand() * 0.030, p: rand() * 6.283 },
      { k: 5, a: 0.018 + rand() * 0.022, p: rand() * 6.283 },
      { k: 8, a: 0.008 + rand() * 0.012, p: rand() * 6.283 },
    ],
    hn: [rand() * 6.283, rand() * 6.283],
  };
}

// how far along its life the castle is, unpacked into the stage weights
// every part reads
function stages(grow, decay) {
  return {
    rise: SM(0.00, 0.34, grow),   // the packed mound
    wall: SM(0.32, 0.70, grow),   // curtain wall + keep
    tow: SM(0.66, 1.00, grow),    // corner towers
    moat: SM(0.70, 1.00, grow),   // the scooped moat
    melt: SM(0.02, 0.26, decay),  // soaking 1: edges slump
    // the walls are half down by the end of their soaking and only finish
    // sinking as the lump takes over
    coll: SM(0.26, 0.70, decay),  // soaking 2: walls collapse
    lump: SM(0.50, 0.74, decay),  // soaking 3: a smoothed lump
    gone: SM(0.78, 1.00, decay),  // soaking 4: nothing left
  };
}

// Radial height profile of the packed works: a flat-topped platform for the
// castle to stand on, the moat and its spoil berm scooped out of the skirt,
// and everything smoothing back into a lump as the sea works on it. `bridge`
// (0..1) fills the trough back in, which is how the gate gets its causeway.
function apronH(rc, u, k, bridge = 0) {
  const dome = MOUND_H * (1 - SM(0.45, 1.0, u));
  const grooved = Math.max(
    dome - MOAT_D * (1 - 0.94 * bridge) * bump(u, 0.72, 0.12)
      + BERM_H * bump(u, 0.89, 0.085),
    MOAT_FLOOR
  );
  let y = dome + (grooved - dome) * k.moat;
  y += 0.030 * k.coll * (1 - u * u);   // what the walls slumped into
  const lump = LUMP_H * (1 - u * u);
  y += (lump - y) * k.lump;
  y = Math.max(y, 0) * (1 - SM(0.90, 1.0, u)) * k.rise * (1 - k.gone);
  return y - 0.024 * SM(0.90, 1.02, u); // outer rim tucks under the sand
}

// -------------------------------------------------------------- the geometry
// ground(x, z) is the sand the castle stands on (the island's height field
// out on the beach, a flat studio floor in /components). Everything is
// emitted in the castle's own frame, so foot = ground under its centre.
export function castleGeometry(rc, {
  grow = 1, decay = 0, cx = 0, cz = 0, ground = islandHeight, foot = null,
} = {}) {
  const k = stages(
    Math.min(Math.max(grow, 0), 1),
    Math.min(Math.max(decay, 0), 1)
  );
  const y0 = foot === null ? ground(cx, cz) : foot;
  const s = new Sculpt();
  // slumped sand spreads out as it goes
  const Rout = rc.R * (1 + 0.10 * k.coll + 0.16 * k.lump);
  const wob = (th) => {
    let w = 1;
    for (const l of rc.lobes) w += l.a * (1 + k.coll * 0.8) * Math.sin(l.k * th + l.p);
    return w;
  };
  // sand relaxes into ripples and pockmarks as it dries and gets washed
  const hn = (th, u) => (1 + 2.0 * k.melt) * (
    0.006 * Math.sin(3 * th + rc.hn[0]) * Math.sin(5.5 * u + rc.hn[1])
    + 0.004 * Math.sin(7 * th + rc.hn[1]) * Math.sin(11 * u + rc.hn[0]));
  // a hand's width of sand left unexcavated in front of the gate
  const gateAz = rc.spin + ((rc.gate + 0.5) / rc.sides) * Math.PI * 2;
  const bridgeAt = (th) => {
    let d = th - gateAz;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    return (1 - SM(0.10, 0.30, Math.abs(d))) * (1 - k.lump);
  };
  const tintOf = (y) => 0.66 + 0.30 * SM(0.005, 0.055, y);
  const gy = (x, z) => ground(cx + x, cz + z) - y0;
  // how high the packed platform stands at a given radius: what the walls,
  // towers and keep are seated into
  const platY = (radius) => apronH(rc, radius / Rout, k);

  apron(s, rc, k, { Rout, wob, hn, tintOf, gy, bridgeAt });
  const standing = (1 - k.coll) * (1 - k.gone);
  if (standing > 0.02 && k.wall + k.tow > 0) {
    works(s, rc, k, { standing, gy, platY });
  }
  return s.build();
}

// the packed apron, its moat and its spoil berm: one radial grid, sampled on
// the real height field so the whole thing beds into the slope of the beach
const RING_U = [
  0.10, 0.20, 0.30, 0.40, 0.48, 0.55, 0.61, 0.66, 0.70, 0.74,
  0.78, 0.815, 0.85, 0.885, 0.92, 0.955, 1.0, 1.06,
];
const SECT = 26;

function apron(s, rc, k, env) {
  const { Rout, wob, hn, tintOf, gy, bridgeAt } = env;
  const rings = [];
  for (let j = 0; j < RING_U.length; j++) {
    const u = RING_U[j];
    const last = j === RING_U.length - 1;
    const ring = [];
    for (let i = 0; i < SECT; i++) {
      const th = (i / SECT) * Math.PI * 2 + rc.spin;
      const r = u * Rout * wob(th);
      const x = Math.cos(th) * r, z = Math.sin(th) * r;
      // the tuck ring dives under the sand and closes the seam
      const h = last ? -0.06
        : apronH(rc, u, k, bridgeAt(th)) + hn(th, u) * k.rise;
      ring.push(s.vp(x, gy(x, z) + h, z, tintOf(h)));
    }
    rings.push(ring);
  }
  // centre fan
  const hc = apronH(rc, 0, k);
  const c0 = s.vp(0, gy(0, 0) + hc, 0, tintOf(hc));
  for (let i = 0; i < SECT; i++) {
    s.tri(c0, rings[0][(i + 1) % SECT], rings[0][i]);
  }
  for (let j = 0; j < rings.length - 1; j++) {
    for (let i = 0; i < SECT; i++) {
      const n = (i + 1) % SECT;
      s.quad(rings[j][i], rings[j][n], rings[j + 1][n], rings[j + 1][i]);
    }
  }
}

// curtain wall, corner towers and the keep
function works(s, rc, k, env) {
  const { standing, gy, platY } = env;
  const sides = rc.sides;
  const Rc = rc.workR;                             // corners of the polygon
  const inR = Rc * Math.cos(Math.PI / sides);      // where the wall faces run
  const corner = (i) => {
    const th = rc.spin + (i / sides) * Math.PI * 2;
    return [Math.cos(th) * Rc, Math.sin(th) * Rc];
  };

  // ---- curtain wall, cell by crenellated cell ----
  const wallH = rc.wallH * k.wall * standing;
  const thick = rc.wallT * (1 + 1.9 * k.coll);
  const crenel = 1 - (1 - CRENEL) * k.melt; // merlons slump into the crenels
  if (wallH > 0.008) {
    const gateCell = Math.floor(rc.cells / 2); // one side opens as a gateway
    const yWall = platY(inR) - 0.012;
    for (let sd = 0; sd < sides; sd++) {
      const [ax, az] = corner(sd);
      const [bx, bz] = corner((sd + 1) % sides);
      const dx = bx - ax, dz = bz - az;
      const len = Math.hypot(dx, dz);
      const ux = dx / len, uz = dz / len;
      const nx = uz, nz = -ux; // outward normal of the polygon edge
      for (let c = 0; c < rc.cells; c++) {
        if (sd === rc.gate && c === gateCell) continue;
        const t0 = c / rc.cells, t1 = (c + 1) / rc.cells;
        wallCell(s, {
          ax, az, ux, uz, nx, nz, len, t0, t1, thick, gy, plat: yWall,
          top: wallH * (c % 2 ? CRENEL : crenel),
        });
      }
    }
  }

  // ---- corner towers ----
  const towH = rc.towH * k.tow * standing;
  if (towH > 0.01) {
    for (let i = 0; i < sides; i++) {
      const [tx, tz] = corner(i);
      drum(s, {
        x: tx, z: tz, r: rc.towR, h: towH, seg: 10, taper: 0.20,
        crown: 0.042 * (1 - k.melt) * k.tow, flute: rc.flute, k, gy,
        plat: platY(Rc) - 0.012,
      });
    }
  }

  // ---- the keep: the big bucket, stamped in the middle of the bailey ----
  const keepH = rc.keepH * k.wall * standing;
  if (keepH > 0.01) {
    drum(s, {
      x: 0, z: 0, r: rc.keepR, h: keepH, seg: 14, taper: 0.22,
      crown: 0.046 * (1 - k.melt) * k.wall, flute: rc.flute, k, gy,
      lip: 1.14, plat: platY(0) - 0.015,
    });
  }
}

// one crenellation-width block of curtain wall
function wallCell(s, o) {
  const { ax, az, ux, uz, nx, nz, len, t0, t1, thick, top, gy, plat } = o;
  const ht = thick * 0.5;
  const at = (t, side) => {
    const px = ax + ux * len * t + nx * ht * side;
    const pz = az + uz * len * t + nz * ht * side;
    return [px, pz];
  };
  const [xi0, zi0] = at(t0, -1), [xi1, zi1] = at(t1, -1);
  const [xo0, zo0] = at(t0, 1), [xo1, zo1] = at(t1, 1);
  // the block sits on the packed platform, following the sand under it
  const yb = gy((xi0 + xo1) * 0.5, (zi0 + zo1) * 0.5) + plat;
  const yt = yb + top;
  const arc = (t) => (len * t) / TILE;
  const tb = 0.80, tt = 0.80 + 0.14 * Math.min(top / 0.16, 1); // tops dry paler
  // outer face, inner face, top, and the two crenel ends
  const bo0 = s.v(xo0, yb, zo0, arc(t0), yb / TILE, tb);
  const to0 = s.v(xo0, yt, zo0, arc(t0), yt / TILE, tt);
  const to1 = s.v(xo1, yt, zo1, arc(t1), yt / TILE, tt);
  const bo1 = s.v(xo1, yb, zo1, arc(t1), yb / TILE, tb);
  s.quad(bo0, to0, to1, bo1);
  const bi0 = s.v(xi0, yb, zi0, arc(t0), yb / TILE, tb);
  const bi1 = s.v(xi1, yb, zi1, arc(t1), yb / TILE, tb);
  const ti1 = s.v(xi1, yt, zi1, arc(t1), yt / TILE, tt);
  const ti0 = s.v(xi0, yt, zi0, arc(t0), yt / TILE, tt);
  s.quad(bi0, bi1, ti1, ti0);
  s.quad(s.vp(xi0, yt, zi0, tt), s.vp(xi1, yt, zi1, tt),
    s.vp(xo1, yt, zo1, tt), s.vp(xo0, yt, zo0, tt));
  const e = (x, z, y, side) => s.v(x, y, z, (side * thick) / TILE, y / TILE, tb);
  s.quad(e(xi1, zi1, yb, 0), e(xo1, zo1, yb, 1), e(xo1, zo1, yt, 1), e(xi1, zi1, yt, 0));
  s.quad(e(xo0, zo0, yb, 1), e(xi0, zi0, yb, 0), e(xi0, zi0, yt, 0), e(xo0, zo0, yt, 1));
}

// A bucket-stamped tower: a fluted, tapered drum with a scalloped crown.
// Slumping widens the foot and drops the crown until it is just a nub.
function drum(s, o) {
  const { x, z, r, h, seg, taper, crown, flute, k, gy, plat } = o;
  const base = gy(x, z) + plat;
  const slump = 1 + 1.5 * k.coll;
  const rings = [0, 0.42, 0.76, 1.0];
  const rAt = (v, th) => r * (1 - taper * v)
    * (1 + 0.05 * Math.sin(flute * th))
    * (1 + (slump - 1) * (1 - v));
  const lip = o.lip || 1.12; // the parapet the bucket's rim leaves proud
  const grid = rings.map((v) => {
    const row = [];
    for (let i = 0; i < seg; i++) {
      const th = (i / seg) * Math.PI * 2;
      const rr = rAt(v, th) * (v === 1 ? lip : 1);
      const merlon = v === 1 && i % 2 === 0 ? crown : 0;
      const px = x + Math.cos(th) * rr, pz = z + Math.sin(th) * rr;
      const py = base + h * v + merlon;
      const tint = 0.80 + 0.14 * v;
      row.push(s.v(px, py, pz, (th * rr) / TILE, py / TILE, tint));
    }
    return row;
  });
  for (let j = 0; j < rings.length - 1; j++) {
    for (let i = 0; i < seg; i++) {
      const n = (i + 1) % seg;
      s.quad(grid[j][i], grid[j + 1][i], grid[j + 1][n], grid[j][n]);
    }
  }
  // the cap: a fan up to a slightly domed centre, so the scalloped crown
  // reads as sand merlons rather than a flat lid
  const capY = base + h + 0.012;
  const cap = s.vp(x, capY, z, 0.94);
  const rim = [];
  for (let i = 0; i < seg; i++) {
    const th = (i / seg) * Math.PI * 2;
    const rr = rAt(1, th) * lip;
    const merlon = i % 2 === 0 ? crown : 0;
    rim.push(s.vp(x + Math.cos(th) * rr, base + h + merlon, z + Math.sin(th) * rr, 0.92));
  }
  for (let i = 0; i < seg; i++) s.tri(cap, rim[(i + 1) % seg], rim[i]);
}

// ----------------------------------------------------------------- material
// The beach's own sand maps, tiled finer and mixed a touch darker: castle
// sand is packed wet out of a bucket, not dry drift.
let SAND = null;
function castleSand() {
  if (!SAND) SAND = sandTextures();
  return SAND;
}

// How damp the sand reads: 0 dry-packed out of the bucket, 1 straight out
// of the water. The world drives this off each castle's last soaking; the
// /components diorama drives it off the pose.
export function castleDamp(mat, wet) {
  mat.color.copy(DRY_TINT).lerp(WET_TINT, Math.min(Math.max(wet, 0), 1));
}

export function castleMaterial() {
  const { map, normalMap } = castleSand();
  return new THREE.MeshStandardMaterial({
    map,
    normalMap,
    normalScale: new THREE.Vector2(1.45, 1.45),
    roughness: 0.84,
    metalness: 0,
    vertexColors: true,
    color: DRY_TINT.clone(),
  });
}

// ------------------------------------------------------------------- system
export function buildSandcastles(player) {
  const group = new THREE.Group();
  group.name = 'sandcastles';
  const rand = mulberry32(subSeed('sandcastle'));
  castleSand(); // paint the maps now, while applyAnisotropy can still reach them

  const list = [];
  let building = null;

  // ---- the prompt: a keycap hint on desktop, a hold button on touch ----
  // (holdable with a mouse too, so clicking the hint does what it says)
  const row = promptRow('castleHint', ROW_TWO); // above the hammock's row
  let holdBtn = false;
  let wasTouch = false;
  const pill = row.pill({
    press: () => { holdBtn = true; },
    release: () => { holdBtn = false; },
  });

  // Where the castle goes: a couple of steps along your own line of sight,
  // so you are crouched at the edge of it and not staring down at your feet.
  function aim() {
    return [
      player.pos.x - Math.sin(player.yaw) * ARM,
      player.pos.z - Math.cos(player.yaw) * ARM,
    ];
  }

  // is this spot buildable? Sandy, flat, down by the water, and clear of the
  // water the swash model says is coming.
  function siteAt(x, z, t) {
    const h = islandHeight(x, z);
    const az = Math.atan2(z, x);
    const sand = biomeAt(x, z, { h }).w.sand > 0.5;
    const flat = islandSlopeY(x, z) > 0.90;
    const inland = shoreRadius(az) - Math.hypot(x, z);
    const near = inland < SEA_REACH;
    const ru = runupNow(az, t);
    const dry = h - uniforms.uTide.value > ru + DRY_MARGIN
      && h > waterLevelAt(x, z) + 0.05;
    return {
      h, az, sand, flat, inland, near, dry, ok: sand && flat && near && dry,
    };
  }

  function regen(c) {
    if (c.mesh.geometry) c.mesh.geometry.dispose();
    c.mesh.geometry = castleGeometry(c.rc, {
      grow: c.grow, decay: c.decay, cx: c.x, cz: c.z, foot: c.h,
    });
  }

  function drop(c) {
    group.remove(c.mesh);
    c.mesh.geometry.dispose();
    c.mesh.material.dispose();
    if (building === c) building = null;
    const i = list.indexOf(c);
    if (i >= 0) list.splice(i, 1);
  }

  function start(x, z, site) {
    if (list.length >= MAX_CASTLES) drop(list[0]); // recycle the oldest
    const rc = castleRecipe(rand);
    const c = {
      rc, x, z, h: site.h, az: site.az,
      grow: 0, decay: 0, soaks: 0, creep: 0, wet: 0.55, armed: true, key: -1,
      height: MOUND_H + rc.keepH,
      mesh: new THREE.Mesh(new THREE.BufferGeometry(), castleMaterial()),
    };
    c.mesh.castShadow = true;
    c.mesh.receiveShadow = true;
    c.mesh.position.set(x, site.h, z);
    c.mesh.name = 'sandcastle';
    group.add(c.mesh);
    list.push(c);
    regen(c);
    return c;
  }

  // Your hands land on the castle you are looking at, if it is one of
  // yours and within reach: unfinished ones get finished, finished ones get
  // shored up (patting sand on undoes dry crumble). Once the sea has had a
  // go at one, though, it is the sea's.
  function resume(ax, az) {
    for (const c of list) {
      if (c.soaks === 0
        && Math.hypot(c.x - ax, c.z - az) < AIM_SNAP
        && Math.hypot(c.x - player.pos.x, c.z - player.pos.z) < REACH) return c;
    }
    return null;
  }

  // The nearest castle close enough that a new one would grow through it:
  // two aprons of radius R overlap inside 2R, so leave most of that clear.
  function crowding(x, z) {
    for (const c of list) {
      if (Math.hypot(c.x - x, c.z - z) < c.rc.R * 1.7) return c;
    }
    return null;
  }

  function stageWord(grow) {
    if (grow < 0.34) return 'packing the mound';
    if (grow < 0.70) return 'walls and keep';
    if (grow < 1) return 'towers and moat';
    return 'a fine castle';
  }

  // patting sand back on holds the dry crumble off; nothing the sea has
  // taken comes back
  function tend(c, dt) {
    c.grow = Math.min(1, c.grow + dt / BUILD_SECONDS);
    c.creep = 0;
    c.decay = Math.max(0, c.decay - dt * 0.3);
  }

  let _site = null;   // last sampled site, re-read every 4th idle frame
  let _siteTick = 0;
  let _ax = 0, _az = 0;

  function update(t, dt) {
    const touch = onTouchUI();
    row.lift(touch);
    // the thumb controls going away takes any held button with them (a
    // button that never hears its release would stay held forever)
    if (wasTouch && !touch) holdBtn = false;
    wasTouch = touch;

    // ---- your hands ----
    const held = player.enabled && !player.resting && !player.swimming
      && (player.keys.has('KeyB') || holdBtn);
    // crouching over the sand, not being carried along by a bore
    const still = Math.hypot(player.vel.x, player.vel.z) < STILL;
    // Every check that costs nothing goes first: while swimming, resting,
    // running, or on the title screen there is no prompt to offer and no
    // reason to sample the ground. siteAt (a handful of terrain queries)
    // only runs when its answer could matter, and while merely standing
    // around it re-reads every 4th frame — the pill is a per-second signal.
    const able = player.enabled && !player.resting && !player.swimming
      && player.grounded && still;
    let site = _site, mine = null, crowded = false, canBuild = false;
    if (held || able) {
      const [ax, az] = aim();
      _ax = ax; _az = az;
      if (held || !site || (_siteTick = (_siteTick + 1) & 3) === 0) {
        site = _site = siteAt(ax, az, t);
      }
      mine = resume(ax, az);
      crowded = !mine && crowding(ax, az);
      canBuild = able && site.ok && !crowded;
    } else {
      _site = null;
    }

    if (held && canBuild) {
      if (!building) building = mine || start(_ax, _az, site);
      if (Math.hypot(building.x - player.pos.x, building.z - player.pos.z) > REACH) {
        building = null; // walked out of arm's reach: it keeps what it has
      } else {
        tend(building, dt);
      }
    } else {
      building = null;
    }

    // The prompt only ever offers what you can actually do. Somewhere you
    // can't build, it simply isn't there: a pill explaining why the sand
    // under your feet is wrong is noise you'd read once and then resent.
    if (building) pill.set(stageWord(building.grow), true);
    else if (canBuild) {
      const verb = mine
        ? (mine.grow < 1 ? 'finish the castle' : 'shore up the castle')
        : 'build a sandcastle';
      pill.set(touch ? verb : 'B  ' + verb, true);
    } else pill.hide();

    // ---- the sea, and time ----
    const tide = uniforms.uTide.value;
    for (let i = list.length - 1; i >= 0; i--) {
      const c = list[i];
      const rel = c.h - tide;                   // foot above the still waterline
      const over = runupNow(c.az, t) - rel;     // + = the water is on it now
      if (c.armed && over > 0.015) {
        c.armed = false;
        // a bore that swamps the whole castle costs it two stages (a bare
        // mound still needs a real wave over it, not a lick)
        c.soaks += over > Math.max(c.height * c.grow, MOUND_H) * 0.8 ? 2 : 1;
      } else if (!c.armed && over < -0.02) {
        c.armed = true;
      }
      if (over > 0) c.wet = 1;
      else c.wet *= Math.exp(-dt / (DRY_SECONDS * 0.5));

      // drowned outright (the tide came over the top): it just melts
      if (rel < 0) c.creep += dt * 0.3;
      else if (c !== building) c.creep += dt / CRUMBLE_SECONDS;
      const target = Math.max(
        Math.min(c.soaks, SOAK_STAGES) / SOAK_STAGES,
        Math.min(c.creep, 1)
      );
      if (c.decay < target) c.decay = Math.min(target, c.decay + STAGE_RATE * dt);
      if (c.decay >= 1) { drop(c); continue; }

      // The shape is a pure function of (grow, decay), so it only has to be
      // rebuilt when one of them moves a visible notch. That caps a slumping
      // castle at ~12 rebuilds a second (0.8 ms each) instead of 60.
      const key = Math.round(c.grow * 28) * 64 + Math.round(c.decay * 40);
      if (key !== c.key) { c.key = key; regen(c); }
      castleDamp(c.mesh.material, c.wet);
    }
  }

  // build one where you are looking, fully grown by default. The debug hook
  // skips the dry-sand rule on purpose: putting a castle in the surf is the
  // whole point of watching one erode.
  function place(grow = 1) {
    const [x, z] = aim();
    const site = siteAt(x, z, uniforms.uTime.value);
    const c = start(x, z, site);
    c.grow = Math.min(Math.max(grow, 0.02), 1);
    c.key = -1;
    regen(c);
    return state(c);
  }

  function state(c) {
    return {
      at: [+c.x.toFixed(1), +c.z.toFixed(1)],
      foot: +c.h.toFixed(2),
      grow: +c.grow.toFixed(2),
      decay: +c.decay.toFixed(2),
      soaks: c.soaks,
      stage: ['fresh', 'edges slumped', 'walls down', 'a lump', 'gone'][
        Math.min(Math.floor(c.decay * SOAK_STAGES + 1e-6), SOAK_STAGES)
      ],
    };
  }

  function clear() {
    for (let i = list.length - 1; i >= 0; i--) drop(list[i]);
    building = null;
  }

  return {
    group, update, clear, place,
    castles: list,
    states: () => list.map(state),
    building: () => !!building,
    // why a spot will or won't take a castle (the debug console reads this);
    // with no arguments, the spot you are aiming at
    site(x, z) {
      const [ax, az] = x === undefined || z === undefined ? aim() : [x, z];
      return siteAt(ax, az, uniforms.uTime.value);
    },
    aim,
    dispose() { row.remove(); },
  };
}
