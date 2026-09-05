// The island atlas: a hand-drawn parchment chart of the island you are
// standing on, painted onto a 2D canvas from the very data the world itself
// is grown from. Nothing here is authored art. The coastline IS
// shoreRadius(), the contours are marching squares over the baked height
// map, the washes are the baked biome mask, the dotted path is the real
// trail polyline, and every ink glyph sits on its landmark's true world
// position — walk to what the chart shows and it is there.
//
// drawAtlas(canvas, opts) is deliberately a plain renderer with no world
// state of its own: hand it a survey and a style and it paints. A future
// treasure map wants this same art aged and torn, so `aged` (0..1) and
// `torn` are style knobs rather than a second copy of the drawing code.
//
// Seeded streams: the chart draws its own paper grain and pen wobble from
// subSeedOf(seed, 'atlas*'), fresh names that no other system uses, so
// opening the atlas cannot move a single prop on the island.

import { Simplex2, mulberry32 } from '../core/rng.js';
import { getSeed, subSeedOf } from '../core/seed.js';
import {
  shoreRadius, shoreRange, coastInfo, cayCenter, peaks, summitPos,
  lagoonsInfo, trailInfo, islandHeight, hmapHalf, biomeAt,
} from './island.js';
import { cairnPos, wreckPos } from './scatter.js';
import { figBase } from './fig.js';

// where the sandbar cay's dome breaks the water: islandHeight lifts it with
// p = 0.38 - 3*(d/20)^2, so it is dry land inside this radius
const CAY_R = 20 * Math.sqrt(0.38 / 3);

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// ------------------------------------------------------------------ survey
// Everything the chart needs, in world units, gathered once. `maps` is the
// object bakeMaps() already returned at startup — reuse it and the survey
// costs nothing; without it the grid falls back to islandHeight directly.
export function surveyIsland({ maps = null, live = {}, seed = getSeed(), grid = 320 } = {}) {
  const range = shoreRange();
  const cay = cayCenter();
  const reefs = (live.reefs || []).map((c) => ({ x: c.x, z: c.z, r: c.r }));
  const deep = live.deepReef
    ? { x: live.deepReef.x, z: live.deepReef.z, r: live.deepReef.r }
    : null;
  const stones = live.stones
    ? { x: live.stones.x, z: live.stones.z, r: live.stones.r }
    : null;

  // the chart frames the island and everything it owns, with a hand's width
  // of open sea round the outside
  let ext = range.max + 6;
  ext = Math.max(ext, Math.hypot(cay.x, cay.z) + CAY_R + 12);
  for (const c of reefs) ext = Math.max(ext, Math.hypot(c.x, c.z) + c.r + 8);
  // the deep garden pulls the sheet out to the drop-off: a survey that
  // leaves its grandest find off the paper is not a survey
  if (deep) ext = Math.max(ext, Math.hypot(deep.x, deep.z) + deep.r + 8);
  if (stones) ext = Math.max(ext, Math.hypot(stones.x, stones.z) + stones.r + 8);
  ext = Math.min(ext * 1.02, hmapHalf());

  // ---- height + biome samplers, off the baked maps when we have them ----
  let heightAt = islandHeight;
  let biomeAtXZ = (x, z) => {
    const b = biomeAt(x, z);
    return [b.w.sand, b.w.rock, b.w.forest];
  };
  if (maps && maps.heights && maps.biome) {
    const HH = maps.half, N = maps.size, H = maps.heights, B = maps.biome;
    const toIdx = (v) => clamp((v / (2 * HH) + 0.5) * (N - 1), 0, N - 1.001);
    heightAt = (x, z) => {
      const u = toIdx(x), v = toIdx(z);
      const i = u | 0, j = v | 0, fu = u - i, fv = v - j;
      const r0 = j * N, r1 = r0 + N;
      return (H[r0 + i] * (1 - fu) + H[r0 + i + 1] * fu) * (1 - fv)
        + (H[r1 + i] * (1 - fu) + H[r1 + i + 1] * fu) * fv;
    };
    biomeAtXZ = (x, z) => {
      const k = (((toIdx(z) + 0.5) | 0) * N + ((toIdx(x) + 0.5) | 0)) * 4;
      return [B[k] / 255, B[k + 2] / 255, B[k + 3] / 255];
    };
  }

  // ---- the chart-space field: heights, slope and biome on one grid ----
  const G = grid;
  const gh = new Float32Array(G * G);
  const gs = new Float32Array(G * G);      // |grad h|, metres per metre
  const gsand = new Float32Array(G * G);
  const grock = new Float32Array(G * G);
  const gwood = new Float32Array(G * G);
  const step = (2 * ext) / (G - 1);
  for (let j = 0; j < G; j++) {
    const z = -ext + j * step;
    for (let i = 0; i < G; i++) {
      const x = -ext + i * step;
      const k = j * G + i;
      gh[k] = heightAt(x, z);
      const w = biomeAtXZ(x, z);
      gsand[k] = w[0]; grock[k] = w[1]; gwood[k] = w[2];
    }
  }
  let hMax = 0;
  for (let j = 0; j < G; j++) {
    for (let i = 0; i < G; i++) {
      const k = j * G + i;
      if (gh[k] > hMax) hMax = gh[k];
      const i0 = i > 0 ? i - 1 : i, i1 = i < G - 1 ? i + 1 : i;
      const j0 = j > 0 ? j - 1 : j, j1 = j < G - 1 ? j + 1 : j;
      const dx = (gh[j * G + i1] - gh[j * G + i0]) / ((i1 - i0) * step);
      const dz = (gh[j1 * G + i] - gh[j0 * G + i]) / ((j1 - j0) * step);
      gs[k] = Math.hypot(dx, dz);
    }
  }

  // ---- the coast, angle by angle, with its cliff character ----
  const NA = 720;
  const coast = new Array(NA);
  for (let i = 0; i < NA; i++) {
    const a = (i / NA) * Math.PI * 2;
    const r = shoreRadius(a);
    coast[i] = { a, r, x: Math.cos(a) * r, z: Math.sin(a) * r, cliff: coastInfo(a).cliffK };
  }

  // ---- landmarks. Everything with a fixed, seeded home earns a glyph ----
  const s = summitPos();
  const marks = [];
  const add = (kind, p, label, extra) => {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) return;
    marks.push({ kind, x: p.x, z: p.z, label: label || '', ...(extra || {}) });
  };
  add('summit', s, 'the summit');
  for (const p of peaks().slice(1)) add('peak', p, '');
  add('cairn', cairnPos(), 'the cairn');
  add('wreck', wreckPos(), 'old ribs');
  const fb = figBase();
  add('fig', fb ? { x: fb.x, z: fb.z } : null, 'the big fig');
  for (const f of live.fires || []) {
    add('camp', f, f.where === 'summit' ? 'summit camp' : 'beach camp');
  }
  const ponds = lagoonsInfo();
  ponds.forEach((L, i) => add('pond', L, i ? '' : 'fresh water', { rW: L.rW }));
  add('cay', cay, 'the cay');
  const ti = trailInfo();
  for (const l of ti.lookouts) {
    // the summit is a lookout too, and it already has a glyph of its own
    if (Math.hypot(l.x - s.x, l.z - s.z) < 12) continue;
    add('lookout', l, 'the lookout');
  }
  reefs.forEach((c, i) => add('reef', c, i === 0 ? 'coral' : '', { r: c.r }));
  if (deep) add('deepgarden', deep, 'the deep garden', { r: deep.r });
  // the cleaning station's bommie: a fixed, seeded pinnacle on the wall
  add('station', live.station, 'cleaning station');
  // the drowned stones: a survey marks a ruin, however quietly
  if (stones) add('stones', stones, 'old stones', { r: stones.r });
  // fauna, but only the ones whose home the seed actually fixes: the pod
  // works whatever bearing the sun is on, the terns and the nesting turtle
  // pick their beach on the night, so none of them belong on a chart.
  add('parrots', live.parrotRoost, 'parrots');
  add('flyingfoxes', live.foxCamp, 'flying fox camp');
  // the cave gets the glyph and the label; the bats' own mark is dropped,
  // because the roost IS the cave now and two glyphs on one spot is a mess
  if (live.cave) {
    add('cave', live.cave.mouth, `the ${live.cave.size === 'shelter' ? 'rock shelter' : live.cave.size}`);
    if (live.cave.aven) add('aven', live.cave.aven, 'sinkhole');
  }
  add('crab', live.crabDen, 'robber crab');
  add('gecko', live.geckoRock, 'lizard rock');
  add('monitor', live.monitorDen, 'monitor burrow');
  add('boa', live.boaDen, ''); // the glyph alone: the pond's corner is lettered enough
  add('python', live.pythonDen, 'husk pile');

  // where the path leaves the sand
  const first = ti.paths[0] && ti.paths[0].pts[0];
  if (first) add('trailhead', first, 'trailhead');

  return {
    seed: seed >>> 0,
    ext, step, G,
    gh, gs, gsand, grock, gwood, hMax,
    coast, cay: { ...cay, r: CAY_R }, deep, stones,
    ponds, trails: ti.paths, marks,
    range, summit: s,
  };
}

// ------------------------------------------------------------------ ink kit
// A pen that wobbles the same way every time: one coherent noise field in
// paper space, so a line displaced by it stays a line instead of fraying.
function inkPen(seed) {
  const n = new Simplex2(subSeedOf(seed, 'atlasInk'));
  return (px, py, amp, f = 0.011) => [
    px + n.noise(px * f, py * f) * amp,
    py + n.noise(px * f + 41.7, py * f - 17.3) * amp,
  ];
}

// stroke a polyline through midpoints, so the corners of a sampled curve
// round off the way a nib does
function strokeThrough(ctx, pts, close = false) {
  if (pts.length < 2) return;
  ctx.beginPath();
  if (close) {
    const m0 = [(pts[pts.length - 1][0] + pts[0][0]) / 2, (pts[pts.length - 1][1] + pts[0][1]) / 2];
    ctx.moveTo(m0[0], m0[1]);
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      ctx.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    }
    ctx.closePath();
  } else {
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      ctx.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    }
    const l = pts[pts.length - 1];
    ctx.lineTo(l[0], l[1]);
  }
  ctx.stroke();
}

// hand lettering: each glyph set down on its own, with the shake of a wrist
function letter(ctx, text, x, y, opts = {}) {
  const {
    size = 15, spacing = 1.2, align = 'center', alpha = 0.8,
    style = 'italic', rand = Math.random, ink = '58,45,26', shake = 1, halo = null,
  } = opts;
  ctx.save();
  ctx.font = `${style} ${size}px Georgia, 'Times New Roman', serif`;
  ctx.textBaseline = 'alphabetic';
  const widths = [];
  let total = 0;
  for (const ch of text) {
    const w = ctx.measureText(ch).width + spacing;
    widths.push(w);
    total += w;
  }
  let cx = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch !== ' ') {
      ctx.save();
      ctx.translate(cx + (rand() - 0.5) * 0.7 * shake, y + (rand() - 0.5) * 1.1 * shake);
      ctx.rotate((rand() - 0.5) * 0.035 * shake);
      if (halo) { // lift the line off whatever it has to be read over
        ctx.strokeStyle = halo;
        ctx.lineWidth = size * 0.3;
        ctx.lineJoin = 'round';
        ctx.strokeText(ch, 0, 0);
      }
      ctx.fillStyle = `rgba(${ink},${alpha * 0.22})`; // the bleed under the nib
      ctx.fillText(ch, 0.55, 0.7);
      ctx.fillStyle = `rgba(${ink},${alpha})`;
      ctx.fillText(ch, 0, 0);
      ctx.restore();
    }
    cx += widths[i];
  }
  ctx.restore();
  return total;
}

// ------------------------------------------------------------------ glyphs
// Tiny ink drawings, each centred on the origin and scaled by s. They are
// paths, not sprites: they redraw crisply at any chart size.
const GLYPH = {
  summit(ctx, s) {
    ctx.beginPath();
    ctx.moveTo(-s, s * 0.62);
    ctx.lineTo(-s * 0.18, -s * 0.95);
    ctx.lineTo(s * 0.24, -s * 0.1);
    ctx.lineTo(s * 0.52, -s * 0.5);
    ctx.lineTo(s * 1.05, s * 0.62);
    ctx.closePath();
    ctx.stroke();
    for (let i = 0; i < 5; i++) { // hachured shadow on the lee flank
      const u = 0.1 + i * 0.16;
      ctx.beginPath();
      ctx.moveTo(-s * 0.18 + s * 0.62 * u, -s * 0.95 + s * 1.57 * u);
      ctx.lineTo(-s * 0.18 + s * 0.28 * u, -s * 0.95 + s * 1.57 * u * 1.16);
      ctx.stroke();
    }
  },
  peak(ctx, s) {
    ctx.beginPath();
    ctx.moveTo(-s * 0.8, s * 0.5);
    ctx.lineTo(0, -s * 0.72);
    ctx.lineTo(s * 0.8, s * 0.5);
    ctx.closePath();
    ctx.stroke();
  },
  cairn(ctx, s) {
    const rows = [[0, 0.55, 0.85], [0, 0.06, 0.6], [0, -0.38, 0.4], [0, -0.74, 0.24]];
    for (const [cx, cy, r] of rows) {
      ctx.beginPath();
      ctx.ellipse(cx * s, cy * s, r * s, r * s * 0.66, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  },
  wreck(ctx, s) {
    ctx.beginPath(); // the keel, half buried
    ctx.moveTo(-s * 1.15, s * 0.42);
    ctx.quadraticCurveTo(0, s * 0.86, s * 1.1, s * 0.2);
    ctx.stroke();
    for (let i = 0; i < 5; i++) { // ribs standing out of the sand
      const u = -0.85 + i * 0.44;
      const base = s * (0.5 + 0.22 * Math.cos(u * 1.3));
      ctx.beginPath();
      ctx.moveTo(u * s, base);
      ctx.quadraticCurveTo(u * s + s * 0.22, base - s * 0.55, u * s + s * 0.1, base - s * 1.0);
      ctx.stroke();
    }
  },
  camp(ctx, s) {
    ctx.beginPath(); // the tent
    ctx.moveTo(-s * 1.0, s * 0.6);
    ctx.lineTo(-s * 0.22, -s * 0.75);
    ctx.lineTo(s * 0.1, s * 0.6);
    ctx.closePath();
    ctx.moveTo(-s * 0.22, -s * 0.75);
    ctx.lineTo(-s * 0.5, s * 0.6);
    ctx.stroke();
    ctx.beginPath(); // and the fire beside it
    ctx.moveTo(s * 0.4, s * 0.62);
    ctx.lineTo(s * 1.05, s * 0.42);
    ctx.moveTo(s * 0.45, s * 0.42);
    ctx.lineTo(s * 1.0, s * 0.62);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(s * 0.72, s * 0.34);
    ctx.quadraticCurveTo(s * 0.44, -s * 0.1, s * 0.76, -s * 0.52);
    ctx.quadraticCurveTo(s * 1.02, -s * 0.06, s * 0.72, s * 0.34);
    ctx.stroke();
  },
  fig(ctx, s) {
    ctx.beginPath(); // a wide, low crown
    ctx.moveTo(-s * 1.1, -s * 0.1);
    ctx.bezierCurveTo(-s * 1.2, -s * 1.0, s * 1.2, -s * 1.0, s * 1.1, -s * 0.1);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-s * 0.2, -s * 0.15);
    ctx.lineTo(-s * 0.16, s * 0.72);
    ctx.moveTo(s * 0.16, -s * 0.15);
    ctx.lineTo(s * 0.2, s * 0.72);
    ctx.stroke();
    for (let i = 0; i < 4; i++) { // the aerial roots she hangs
      const u = -0.78 + i * 0.52;
      ctx.beginPath();
      ctx.moveTo(u * s, -s * 0.22);
      ctx.lineTo(u * s + s * 0.06, s * 0.5);
      ctx.stroke();
    }
  },
  cay(ctx, s) {
    ctx.beginPath(); // one palm leaning off a sandbar
    ctx.moveTo(-s * 0.15, s * 0.7);
    ctx.quadraticCurveTo(s * 0.05, s * 0.05, s * 0.28, -s * 0.55);
    ctx.stroke();
    for (let i = 0; i < 5; i++) {
      const a = -2.5 + i * 0.72;
      ctx.beginPath();
      ctx.moveTo(s * 0.28, -s * 0.55);
      ctx.quadraticCurveTo(
        s * 0.28 + Math.cos(a) * s * 0.5, -s * 0.55 + Math.sin(a) * s * 0.42,
        s * 0.28 + Math.cos(a) * s * 0.95, -s * 0.55 + Math.sin(a) * s * 0.5 + s * 0.2,
      );
      ctx.stroke();
    }
  },
  cave(ctx, s) {
    // the hillside the mouth is bitten out of
    ctx.beginPath();
    ctx.moveTo(-s * 1.15, s * 0.72);
    ctx.bezierCurveTo(-s * 0.9, -s * 0.85, s * 0.9, -s * 0.85, s * 1.15, s * 0.72);
    ctx.stroke();
    // and the arch itself, filled solid: on a chart a cave is a hole
    ctx.beginPath();
    ctx.moveTo(-s * 0.52, s * 0.72);
    ctx.bezierCurveTo(-s * 0.5, -s * 0.18, s * 0.5, -s * 0.18, s * 0.52, s * 0.72);
    ctx.closePath();
    ctx.save();
    ctx.fillStyle = ctx.strokeStyle;
    ctx.globalAlpha = 0.55;
    ctx.fill();
    ctx.restore();
    ctx.stroke();
    // hachures on the slope above, the way a bank is drawn
    for (let i = 0; i < 4; i++) {
      const u = -0.85 + i * 0.57;
      ctx.beginPath();
      ctx.moveTo(u * s, -s * 0.55 + Math.abs(u) * s * 0.3);
      ctx.lineTo(u * s * 1.1, -s * 0.9 + Math.abs(u) * s * 0.3);
      ctx.stroke();
    }
  },
  aven(ctx, s) {
    // the sinkhole over the cave: a ring with its own hachures, falling in
    ctx.beginPath();
    ctx.ellipse(0, 0, s * 0.62, s * 0.44, 0, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * s * 0.62, Math.sin(a) * s * 0.44);
      ctx.lineTo(Math.cos(a) * s * 0.95, Math.sin(a) * s * 0.68);
      ctx.stroke();
    }
  },
  lookout(ctx, s) {
    ctx.beginPath();
    ctx.moveTo(-s * 0.1, s * 0.75);
    ctx.lineTo(-s * 0.1, -s * 0.8);
    ctx.lineTo(s * 0.85, -s * 0.45);
    ctx.lineTo(-s * 0.1, -s * 0.1);
    ctx.stroke();
  },
  reef(ctx, s) {
    for (let i = 0; i < 3; i++) {
      const u = (i - 1) * 0.55;
      ctx.beginPath();
      ctx.moveTo(u * s, s * 0.7);
      ctx.lineTo(u * s + s * 0.08, -s * 0.1);
      ctx.moveTo(u * s + s * 0.06, s * 0.2);
      ctx.lineTo(u * s - s * 0.34, -s * 0.3);
      ctx.moveTo(u * s + s * 0.07, s * 0.05);
      ctx.lineTo(u * s + s * 0.4, -s * 0.42);
      ctx.stroke();
    }
  },
  deepgarden(ctx, s) {
    // three tall kelp straps swaying one way, over a small coral tuft: the
    // reef glyph's grown-up sibling, so the two read as kin at a glance
    for (let i = 0; i < 3; i++) {
      const u = (i - 1) * 0.5;
      const h = 1.35 - Math.abs(i - 1) * 0.3;
      ctx.beginPath();
      ctx.moveTo(u * s, s * 0.75);
      ctx.bezierCurveTo(
        u * s - s * 0.18, s * 0.2,
        u * s + s * 0.3, -s * (h * 0.45),
        u * s + s * 0.12, -s * h);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(-s * 0.5, s * 0.75);
    ctx.lineTo(-s * 0.68, s * 0.38);
    ctx.moveTo(s * 0.5, s * 0.75);
    ctx.lineTo(s * 0.7, s * 0.42);
    ctx.stroke();
  },
  station(ctx, s) {
    // a lone pinnacle with a coral tuft on its crown, and the diamond of a
    // manta hanging over it: the station as a diver would sketch it
    ctx.beginPath();
    ctx.moveTo(-s * 0.55, s * 0.9);
    ctx.quadraticCurveTo(-s * 0.3, s * 0.4, -s * 0.22, -s * 0.05);
    ctx.lineTo(s * 0.2, -s * 0.05);
    ctx.quadraticCurveTo(s * 0.3, s * 0.4, s * 0.55, s * 0.9);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-s * 0.16, -s * 0.05);
    ctx.lineTo(-s * 0.2, -s * 0.24);
    ctx.moveTo(0, -s * 0.05);
    ctx.lineTo(s * 0.02, -s * 0.3);
    ctx.moveTo(s * 0.14, -s * 0.05);
    ctx.lineTo(s * 0.2, -s * 0.22);
    ctx.stroke();
    ctx.beginPath(); // the manta: wingtips out, a short tail behind
    ctx.moveTo(-s * 0.95, -s * 0.5);
    ctx.quadraticCurveTo(-s * 0.3, -s * 0.72, 0, -s * 0.9);
    ctx.quadraticCurveTo(s * 0.3, -s * 0.72, s * 0.95, -s * 0.5);
    ctx.quadraticCurveTo(s * 0.3, -s * 0.5, 0, -s * 0.42);
    ctx.quadraticCurveTo(-s * 0.3, -s * 0.5, -s * 0.95, -s * 0.5);
    ctx.moveTo(0, -s * 0.42);
    ctx.lineTo(s * 0.06, -s * 0.1);
    ctx.stroke();
  },
  stones(ctx, s) {
    // three standing stones, one of them leaning, and one lying at their
    // feet: the way a chart marks a ruin
    for (const [u, h, lean] of [[-0.5, 0.8, -0.05], [0.02, 1.05, 0.02], [0.52, 0.7, 0.16]]) {
      ctx.beginPath();
      ctx.moveTo(u * s - s * 0.15, s * 0.7);
      ctx.lineTo(u * s - s * 0.12 + lean * s, s * 0.7 - h * s * 0.85);
      ctx.quadraticCurveTo(u * s + lean * s * 1.2, s * 0.7 - h * s * 1.2,
        u * s + s * 0.12 + lean * s, s * 0.7 - h * s * 0.85);
      ctx.lineTo(u * s + s * 0.15, s * 0.7);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(-s * 0.85, s * 0.92);
    ctx.lineTo(-s * 0.05, s * 1.0);
    ctx.stroke();
  },
  parrots(ctx, s) {
    ctx.beginPath(); // the big head and deep chest, down to the tail root
    ctx.moveTo(-s * 0.12, -s * 0.52);
    ctx.quadraticCurveTo(s * 0.42, -s * 0.32, s * 0.24, s * 0.14);
    ctx.quadraticCurveTo(s * 0.14, s * 0.40, -s * 0.02, s * 0.50);
    ctx.stroke();
    ctx.beginPath(); // the stubby square tail — an eclectus, not a macaw
    ctx.moveTo(s * 0.10, s * 0.36);
    ctx.lineTo(s * 0.20, s * 0.66);
    ctx.lineTo(-s * 0.02, s * 0.74);
    ctx.lineTo(-s * 0.02, s * 0.50);
    ctx.stroke();
    ctx.beginPath(); // hooked beak
    ctx.moveTo(-s * 0.12, -s * 0.52);
    ctx.quadraticCurveTo(-s * 0.60, -s * 0.62, -s * 0.48, -s * 0.20);
    ctx.stroke();
    ctx.beginPath(); // one folded wing
    ctx.moveTo(0, -s * 0.16);
    ctx.quadraticCurveTo(s * 0.48, s * 0.06, s * 0.04, s * 0.42);
    ctx.stroke();
  },
  flyingfoxes(ctx, s) {
    // two shrouded pendants under a twig, the bigger one with its fox head
    // poking out of the bottom of the cocoon
    ctx.beginPath(); // the twig
    ctx.moveTo(-s * 1.05, -s * 0.66);
    ctx.quadraticCurveTo(0, -s * 0.8, s * 1.0, -s * 0.7);
    ctx.stroke();
    const pendant = (cx, k, head) => {
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.06 * k, -s * 0.7);
      ctx.quadraticCurveTo(cx - s * 0.46 * k, -s * 0.15 * k, cx - s * 0.2 * k, s * 0.42 * k);
      ctx.quadraticCurveTo(cx - s * 0.08 * k, s * 0.6 * k, cx, s * 0.62 * k);
      ctx.quadraticCurveTo(cx + s * 0.08 * k, s * 0.6 * k, cx + s * 0.2 * k, s * 0.42 * k);
      ctx.quadraticCurveTo(cx + s * 0.46 * k, -s * 0.15 * k, cx + s * 0.06 * k, -s * 0.7);
      ctx.stroke();
      if (head) {
        ctx.beginPath(); // the head, and two ear ticks
        ctx.ellipse(cx, s * 0.78 * k, s * 0.14 * k, s * 0.17 * k, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cx - s * 0.1 * k, s * 0.64 * k); ctx.lineTo(cx - s * 0.16 * k, s * 0.5 * k);
        ctx.moveTo(cx + s * 0.1 * k, s * 0.64 * k); ctx.lineTo(cx + s * 0.16 * k, s * 0.5 * k);
        ctx.stroke();
      }
    };
    pendant(s * 0.22, 1, true);
    pendant(-s * 0.58, 0.72, false);
  },
  bats(ctx, s) {
    ctx.beginPath();
    ctx.moveTo(-s * 1.15, -s * 0.35);
    ctx.quadraticCurveTo(-s * 0.72, s * 0.2, -s * 0.5, -s * 0.28);
    ctx.quadraticCurveTo(-s * 0.28, s * 0.24, -s * 0.1, -s * 0.12);
    ctx.quadraticCurveTo(0, -s * 0.4, s * 0.1, -s * 0.12);
    ctx.quadraticCurveTo(s * 0.28, s * 0.24, s * 0.5, -s * 0.28);
    ctx.quadraticCurveTo(s * 0.72, s * 0.2, s * 1.15, -s * 0.35);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-s * 0.1, -s * 0.12);
    ctx.lineTo(0, s * 0.28);
    ctx.lineTo(s * 0.1, -s * 0.12);
    ctx.stroke();
  },
  crab(ctx, s) {
    ctx.beginPath();
    ctx.ellipse(0, 0, s * 0.55, s * 0.4, 0, 0, Math.PI * 2);
    ctx.stroke();
    for (const sgn of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const y = -s * 0.18 + i * s * 0.24;
        ctx.beginPath();
        ctx.moveTo(sgn * s * 0.45, y);
        ctx.quadraticCurveTo(sgn * s * 0.85, y + s * 0.12, sgn * s * 0.95, y + s * 0.38);
        ctx.stroke();
      }
    }
    ctx.beginPath(); // the one outsized claw
    ctx.moveTo(-s * 0.4, -s * 0.3);
    ctx.lineTo(-s * 0.85, -s * 0.72);
    ctx.moveTo(-s * 0.85, -s * 0.72);
    ctx.lineTo(-s * 1.25, -s * 0.62);
    ctx.moveTo(-s * 0.85, -s * 0.72);
    ctx.lineTo(-s * 1.12, -s * 1.02);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(s * 0.4, -s * 0.3);
    ctx.lineTo(s * 0.72, -s * 0.6);
    ctx.stroke();
  },
  gecko(ctx, s) {
    ctx.beginPath(); // the boulder
    ctx.moveTo(-s * 1.0, s * 0.7);
    ctx.quadraticCurveTo(-s * 0.8, -s * 0.2, 0, -s * 0.3);
    ctx.quadraticCurveTo(s * 0.85, -s * 0.25, s * 1.0, s * 0.7);
    ctx.stroke();
    ctx.beginPath(); // and the lizard on its shoulder
    ctx.moveTo(-s * 0.55, -s * 0.42);
    ctx.quadraticCurveTo(0, -s * 0.75, s * 0.4, -s * 0.42);
    ctx.quadraticCurveTo(s * 0.8, -s * 0.2, s * 0.95, -s * 0.62);
    ctx.stroke();
    for (const u of [-0.4, 0.25]) {
      ctx.beginPath();
      ctx.moveTo(u * s, -s * 0.5);
      ctx.lineTo(u * s - s * 0.16, -s * 0.24);
      ctx.moveTo(u * s + s * 0.1, -s * 0.52);
      ctx.lineTo(u * s + s * 0.26, -s * 0.28);
      ctx.stroke();
    }
  },
  boa(ctx, s) {
    // a ground boa from above: a fat coil winding in, the head lifting off
    // the outer turn to look
    ctx.beginPath();
    for (let i = 0; i <= 60; i++) {
      const t = i / 60, th = t * Math.PI * 3.6, r = s * (0.3 + 0.6 * (1 - t));
      const x = Math.cos(th) * r, y = Math.sin(th) * r * 0.85;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.beginPath(); // the neck comes off the rim and ends in the wedge of the head
    ctx.moveTo(s * 0.9, 0);
    ctx.quadraticCurveTo(s * 1.18, -s * 0.12, s * 1.08, -s * 0.44);
    ctx.lineTo(s * 0.78, -s * 0.62);
    ctx.lineTo(s * 0.9, -s * 0.3);
    ctx.stroke();
  },
  python(ctx, s) {
    // a ringed python from above: a long slow S of a body drawn out of the
    // heap, the head a small oval at the end of it, and two split husks
    // lying beside the coil it came out of
    ctx.beginPath();
    ctx.moveTo(-s * 1.2, s * 0.55);
    ctx.bezierCurveTo(-s * 0.7, -s * 0.2, -s * 0.2, s * 0.9, s * 0.3, s * 0.15);
    ctx.bezierCurveTo(s * 0.6, -s * 0.3, s * 0.9, -s * 0.2, s * 1.1, -s * 0.5);
    ctx.stroke();
    ctx.beginPath(); // the head
    ctx.ellipse(s * 1.17, -s * 0.6, s * 0.13, s * 0.085, -0.9, 0, Math.PI * 2);
    ctx.stroke();
    for (const [hx, hy, rot] of [[-s * 0.95, -s * 0.5, 0.4], [-s * 0.45, -s * 0.72, -0.5]]) {
      ctx.beginPath(); // a split husk: half a bowl
      ctx.ellipse(hx, hy, s * 0.24, s * 0.15, rot, Math.PI, Math.PI * 2);
      ctx.closePath();
      ctx.stroke();
    }
  },
  trailhead(ctx, s) {
    ctx.beginPath();
    ctx.moveTo(-s * 0.55, s * 0.55);
    ctx.lineTo(0, -s * 0.55);
    ctx.lineTo(s * 0.55, s * 0.55);
    ctx.stroke();
  },
  monitor(ctx, s) {
    // a monitor from above: long neck, a stout body, a tail longer than
    // the rest of it curling away
    ctx.beginPath();
    ctx.ellipse(-s * 0.15, 0, s * 0.42, s * 0.24, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath(); // neck and the wedge of a head
    ctx.moveTo(-s * 0.55, -s * 0.06);
    ctx.lineTo(-s * 0.95, -s * 0.16);
    ctx.lineTo(-s * 1.25, -s * 0.1);
    ctx.lineTo(-s * 0.95, 0.02 * s);
    ctx.lineTo(-s * 0.55, s * 0.06);
    ctx.stroke();
    ctx.beginPath(); // the tail, sweeping off in an S
    ctx.moveTo(s * 0.26, 0);
    ctx.bezierCurveTo(s * 0.8, -s * 0.1, s * 0.75, s * 0.75, s * 1.35, s * 0.55);
    ctx.stroke();
    for (const [u, dir] of [[-0.42, -1], [0.1, 1]]) {
      for (const sgn of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(u * s, sgn * s * 0.2);
        ctx.lineTo(u * s + dir * s * 0.22, sgn * s * 0.5);
        ctx.lineTo(u * s + dir * s * 0.06, sgn * s * 0.66);
        ctx.stroke();
      }
    }
  },
};

// Where drawFrame() lays its two rules, as fractions of the sheet and of the
// margin. Named up here because the cartouche tucks up against the inner one,
// and a title block that drifted off the rule would read as a mistake.
const FRAME_M = 0.44;      // of pad, out to the outer rule
const FRAME_GAP = 0.008;   // of size, from that rule in to the second

// ------------------------------------------------------------------ paint
export function drawAtlas(canvas, opts = {}) {
  const seed = opts.seed === undefined ? getSeed() : opts.seed >>> 0;
  const chart = opts.chart || surveyIsland({ seed });
  const size = opts.size || 1100;
  const aged = clamp(opts.aged === undefined ? 0.35 : opts.aged, 0, 1);
  const torn = !!opts.torn;
  const title = opts.title === undefined ? `island #${seed}` : opts.title;
  const subtitle = opts.subtitle === undefined
    ? `${Math.round(chart.range.max * 2)} m shore to shore · summit ${Math.round(chart.summit.h)} m`
    : opts.subtitle;
  const footer = opts.footer || '';
  // Lettering and glyphs are sized as a fraction of the sheet, which is
  // right until the sheet is shown on a phone. typeScale lifts the hand
  // (and the drawings) so a small chart stays readable — fewer names fit,
  // and the crowded ones drop out of their own accord.
  const tk = clamp(opts.typeScale || 1, 1, 2);
  const ftk = 1 + (tk - 1) * 0.3;

  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  const rand = mulberry32(subSeedOf(seed, 'atlasPaper'));
  const pen = inkPen(seed);
  const grain = new Simplex2(subSeedOf(seed, 'atlasWash'));

  const pad = size * 0.082;
  const inner = size - pad * 2;
  const ext = chart.ext;
  const project = (x, z) => [pad + ((x + ext) / (2 * ext)) * inner, pad + ((z + ext) / (2 * ext)) * inner];
  const pxPerM = inner / (2 * ext);
  const INK = '52,40,24';
  const ink = (a) => `rgba(${INK},${a})`;

  // ---- 1. the paper ------------------------------------------------------
  // torn charts get a ragged deckle to clip against; a fresh one keeps its
  // square trim
  let sheet = null;
  if (torn) {
    sheet = new Path2D();
    const N = 84;
    const rim = [];
    for (let i = 0; i < N; i++) {
      const u = (i / N) * 4;
      const side = u | 0, t = u - side;
      const m = size * 0.012;
      let x, y;
      if (side === 0) { x = m + t * (size - 2 * m); y = m; }
      else if (side === 1) { x = size - m; y = m + t * (size - 2 * m); }
      else if (side === 2) { x = size - m - t * (size - 2 * m); y = size - m; }
      else { x = m; y = size - m - t * (size - 2 * m); }
      const j = size * 0.022;
      rim.push([x + (rand() - 0.5) * j, y + (rand() - 0.5) * j]);
    }
    sheet.moveTo((rim[N - 1][0] + rim[0][0]) / 2, (rim[N - 1][1] + rim[0][1]) / 2);
    for (let i = 0; i < N; i++) {
      const a = rim[i], b = rim[(i + 1) % N];
      sheet.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    }
    sheet.closePath();
  } else {
    sheet = new Path2D();
    sheet.rect(0, 0, size, size);
  }

  const base = ctx.createLinearGradient(0, 0, size * 0.35, size);
  const warm = 1 - aged * 0.45;
  base.addColorStop(0, `rgb(${Math.round(238 * warm + 12)},${Math.round(222 * warm + 8)},${Math.round(186 * warm)})`);
  base.addColorStop(0.55, `rgb(${Math.round(233 * warm + 12)},${Math.round(214 * warm + 8)},${Math.round(174 * warm)})`);
  base.addColorStop(1, `rgb(${Math.round(221 * warm + 12)},${Math.round(200 * warm + 8)},${Math.round(157 * warm)})`);
  ctx.fillStyle = base;
  ctx.fill(sheet);

  ctx.save();
  ctx.clip(sheet);

  // age blotches, heavier the older the sheet
  for (let i = 0, n = 16 + Math.round(aged * 26); i < n; i++) {
    const x = rand() * size, y = rand() * size, r = size * (0.03 + rand() * 0.14);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(122,92,52,${(0.015 + rand() * 0.05) * (0.6 + aged)})`);
    g.addColorStop(1, 'rgba(122,92,52,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // paper fibers
  ctx.strokeStyle = 'rgba(96,74,46,0.055)';
  ctx.lineWidth = 1;
  for (let i = 0, n = Math.round(size * 0.5); i < n; i++) {
    const x = rand() * size, y = rand() * size;
    const a = rand() * Math.PI, l = size * (0.003 + rand() * 0.011);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    ctx.stroke();
  }

  // ---- 2. the sea --------------------------------------------------------
  // a breath of blue-grey everywhere, then the shallow shelf picked out
  // paler over it, so the drop-off past the reef reads at a glance
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  const wash = document.createElement('canvas');
  const G = chart.G;
  wash.width = G; wash.height = G;
  const wctx = wash.getContext('2d');
  const img = wctx.createImageData(G, G);
  const D = img.data;
  const SAND = [216, 184, 124], WOOD = [124, 150, 96], ROCK = [162, 150, 134];
  const MEADOW = [190, 194, 142];   // the open ground the mask calls nothing
  const SHOAL = [136, 180, 188], DEEP = [104, 136, 158];
  for (let j = 0; j < G; j++) {
    for (let i = 0; i < G; i++) {
      const k = j * G + i;
      const h = chart.gh[k];
      // watercolour granulates: the pigment pools unevenly on the tooth
      const gr = 0.88 + 0.2 * (0.5 + 0.5 * grain.fbm(i * 0.09, j * 0.09, 3));
      let r = 255, g = 255, b = 255, a = 0;
      if (h > 0.02) {
        const wS = chart.gsand[k], wR = chart.grock[k], wW = chart.gwood[k];
        const wM = Math.max(0, 1 - (wS + wR + wW));
        const tot = wS + wR + wW + wM + 0.0001;
        r = (SAND[0] * wS + ROCK[0] * wR + WOOD[0] * wW + MEADOW[0] * wM) / tot;
        g = (SAND[1] * wS + ROCK[1] * wR + WOOD[1] * wW + MEADOW[1] * wM) / tot;
        b = (SAND[2] * wS + ROCK[2] * wR + WOOD[2] * wW + MEADOW[2] * wM) / tot;
        a = clamp(0.6 * gr, 0, 0.9);
      } else {
        // the turquoise shelf reads pale, the drop-off past it barely at all
        const d = -h;
        const t = sstep(2, 15, d);
        r = SHOAL[0] + (DEEP[0] - SHOAL[0]) * t;
        g = SHOAL[1] + (DEEP[1] - SHOAL[1]) * t;
        b = SHOAL[2] + (DEEP[2] - SHOAL[2]) * t;
        a = (0.06 + 0.19 * (1 - t)) * gr;
      }
      // ...and it fades out short of the margin, so the sea never ends in
      // a ruled rectangle the paper can't explain
      const eu = Math.min(i, G - 1 - i) / G, ev = Math.min(j, G - 1 - j) / G;
      a *= sstep(0.005, 0.055, Math.min(eu, ev));
      const o = k * 4;
      D[o] = r; D[o + 1] = g; D[o + 2] = b; D[o + 3] = Math.round(a * 255);
    }
  }
  wctx.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  // the colour never quite lands on the line: offset it a hair, the way a
  // brush laid down before the pen dried would
  ctx.drawImage(wash, pad + size * 0.0016, pad + size * 0.0022, inner, inner);
  ctx.restore();

  // ---- 3. contours -------------------------------------------------------
  // Marching squares over the baked heights, one line every 5 m. Where the
  // ground is steep the lines crowd until they read as a smear, so the
  // minor levels thin out with the slope (alternate levels give up first)
  // and only the 25 m index lines carry on over the really steep faces.
  const gstep = inner / (G - 1);
  const cellPx = (i, j) => [pad + i * gstep, pad + j * gstep];
  const disp = new Float32Array(G * G * 2);
  {
    const dn = new Simplex2(subSeedOf(seed, 'atlasContour'));
    const amp = size * 0.0011;
    for (let j = 0; j < G; j++) {
      for (let i = 0; i < G; i++) {
        disp[(j * G + i) * 2] = dn.noise(i * 0.14, j * 0.14) * amp;
        disp[(j * G + i) * 2 + 1] = dn.noise(i * 0.14 + 63.1, j * 0.14 - 22.5) * amp;
      }
    }
  }
  const ISO = 5;
  const nLevels = Math.floor(chart.hMax / ISO);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let li = 1; li <= nLevels; li++) {
    const L = li * ISO;
    const major = li % 5 === 0; // an index contour every 25 m
    ctx.strokeStyle = major ? 'rgba(96,66,32,0.6)' : 'rgba(96,66,32,0.36)';
    ctx.lineWidth = major ? size * 0.0016 : size * 0.001;
    ctx.beginPath();
    let drawn = 0;
    for (let j = 0; j < G - 1; j++) {
      for (let i = 0; i < G - 1; i++) {
        const k = j * G + i;
        const a = chart.gh[k], b = chart.gh[k + 1];
        const c = chart.gh[k + G + 1], d = chart.gh[k + G];
        const cs = (a > L ? 1 : 0) | (b > L ? 2 : 0) | (c > L ? 4 : 0) | (d > L ? 8 : 0);
        if (cs === 0 || cs === 15) continue;
        // crowded ground: keep the index lines, let the rest go
        const slope = chart.gs[k];
        if (!major && slope > 0.62 + (li % 2) * 0.22) continue;
        if (major && slope > 2.1) continue;
        const dx = disp[k * 2], dy = disp[k * 2 + 1];
        const top = () => { const p = cellPx(i + (L - a) / (b - a), j); return [p[0] + dx, p[1] + dy]; };
        const right = () => { const p = cellPx(i + 1, j + (L - b) / (c - b)); return [p[0] + dx, p[1] + dy]; };
        const bottom = () => { const p = cellPx(i + (L - d) / (c - d), j + 1); return [p[0] + dx, p[1] + dy]; };
        const left = () => { const p = cellPx(i, j + (L - a) / (d - a)); return [p[0] + dx, p[1] + dy]; };
        const seg = (p, q) => { ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); drawn++; };
        switch (cs) {
          case 1: case 14: seg(left(), top()); break;
          case 2: case 13: seg(top(), right()); break;
          case 3: case 12: seg(left(), right()); break;
          case 4: case 11: seg(right(), bottom()); break;
          case 6: case 9: seg(top(), bottom()); break;
          case 7: case 8: seg(left(), bottom()); break;
          case 5: seg(left(), top()); seg(right(), bottom()); break;
          case 10: seg(top(), right()); seg(left(), bottom()); break;
          default: break;
        }
      }
    }
    if (drawn) ctx.stroke();
  }

  // ---- 4. the coastline --------------------------------------------------
  const coastPx = chart.coast.map((c) => pen(...project(c.x, c.z), size * 0.0016));
  // a soft sepia under-stroke, then the confident line over it
  ctx.strokeStyle = 'rgba(96,66,34,0.16)';
  ctx.lineWidth = size * 0.0052;
  strokeThrough(ctx, coastPx, true);
  ctx.strokeStyle = ink(0.86);
  ctx.lineWidth = size * 0.0021;
  strokeThrough(ctx, coastPx, true);

  // surf fringe seaward of the sand, hachures inland of the cliffs
  ctx.lineWidth = size * 0.0009;
  const NA = chart.coast.length;
  for (let i = 0; i < NA; i += 2) {
    const c = chart.coast[i];
    const p = coastPx[i];
    // square to the shore, not to the compass: a lobed coast turns under the
    // pen, and radial ticks would lie flat against half of it
    const a = coastPx[(i - 3 + NA) % NA], b = coastPx[(i + 3) % NA];
    let nx = b[1] - a[1], ny = -(b[0] - a[0]);
    const nl = Math.hypot(nx, ny) || 1;
    nx /= nl; ny /= nl;
    if (nx * Math.cos(c.a) + ny * Math.sin(c.a) < 0) { nx = -nx; ny = -ny; }
    if (c.cliff < 0.35) {
      // three ranks of broken surf, shorter and fainter going out
      for (let r = 0; r < 3; r++) {
        if ((i / 2 + r * 2) % (2 + r) !== 0) continue;
        const off = (1.6 + r * 2.3) * size * 0.0022;
        const len = (1.5 - r * 0.34) * size * 0.0022;
        ctx.strokeStyle = ink(0.3 - r * 0.08);
        ctx.beginPath();
        ctx.moveTo(p[0] + nx * off, p[1] + ny * off);
        ctx.lineTo(p[0] + nx * (off + len), p[1] + ny * (off + len));
        ctx.stroke();
      }
    } else {
      // the standard cliff mark: ticks combed down the drop, inland
      const len = size * 0.005 * (0.55 + c.cliff * 0.75);
      ctx.strokeStyle = ink(0.45 * c.cliff);
      ctx.beginPath();
      ctx.moveTo(p[0], p[1]);
      ctx.lineTo(p[0] - nx * len, p[1] - ny * len);
      ctx.stroke();
    }
  }

  // the cay, its own little island of sand
  {
    const cp = [];
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      const r = chart.cay.r * (1 + 0.16 * Math.sin(3 * a + 1.2) + 0.09 * Math.sin(5 * a));
      cp.push(pen(...project(chart.cay.x + Math.cos(a) * r, chart.cay.z + Math.sin(a) * r), size * 0.0012));
    }
    ctx.fillStyle = 'rgba(214,186,132,0.5)';
    strokeThrough(ctx, cp, true);
    ctx.fill();
    ctx.strokeStyle = ink(0.7);
    ctx.lineWidth = size * 0.0016;
    strokeThrough(ctx, cp, true);
  }

  // the ponds: a wash of blue and a ringed bank
  for (const L of chart.ponds) {
    const pp = [];
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      const r = L.rW * (1 + 0.15 * Math.sin(3 * a + L.w1) + 0.08 * Math.sin(5 * a + L.w2));
      pp.push(pen(...project(L.x + Math.cos(a) * r, L.z + Math.sin(a) * r), size * 0.001));
    }
    ctx.fillStyle = 'rgba(126,164,176,0.42)';
    strokeThrough(ctx, pp, true);
    ctx.fill();
    ctx.strokeStyle = ink(0.6);
    ctx.lineWidth = size * 0.0015;
    strokeThrough(ctx, pp, true);
  }

  // the deep garden: a dashed ring out past the drop-off, washed faintly
  // green — engraved the way a real chart marks a shoal worth diving
  if (chart.deep) {
    const dp = [];
    for (let i = 0; i < 44; i++) {
      const a = (i / 44) * Math.PI * 2;
      const r = chart.deep.r * (1 + 0.13 * Math.sin(3 * a + 0.7) + 0.07 * Math.sin(6 * a + 2.1));
      dp.push(pen(...project(chart.deep.x + Math.cos(a) * r, chart.deep.z + Math.sin(a) * r), size * 0.0012));
    }
    ctx.fillStyle = 'rgba(96,150,132,0.14)';
    strokeThrough(ctx, dp, true);
    ctx.fill();
    ctx.save();
    ctx.setLineDash([size * 0.0042, size * 0.0052]);
    ctx.strokeStyle = ink(0.5);
    ctx.lineWidth = size * 0.0013;
    strokeThrough(ctx, dp, true);
    ctx.restore();
  }
  // the drowned stones: a smaller dashed ring, unwashed and a shade fainter,
  // the mark of something a survey noted and did not dwell on
  if (chart.stones) {
    const sp = [];
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * Math.PI * 2;
      const r = chart.stones.r * (1 + 0.1 * Math.sin(2 * a + 1.3) + 0.06 * Math.sin(5 * a + 0.4));
      sp.push(pen(...project(chart.stones.x + Math.cos(a) * r, chart.stones.z + Math.sin(a) * r), size * 0.001));
    }
    ctx.save();
    ctx.setLineDash([size * 0.003, size * 0.0048]);
    ctx.strokeStyle = ink(0.42);
    ctx.lineWidth = size * 0.0011;
    strokeThrough(ctx, sp, true);
    ctx.restore();
  }

  // ---- 5. the footpath ---------------------------------------------------
  ctx.save();
  ctx.lineCap = 'round';
  for (const path of chart.trails) {
    if (!path.pts || path.pts.length < 2) continue;
    const pp = path.pts.map((q) => pen(...project(q.x, q.z), size * 0.0013));
    ctx.setLineDash([size * 0.0019, size * 0.0055]);
    ctx.strokeStyle = ink(0.8);
    ctx.lineWidth = size * 0.0034;
    strokeThrough(ctx, pp, false);
  }
  ctx.setLineDash([]);
  ctx.restore();

  // ---- 6. the landmarks --------------------------------------------------
  // The cartouche and the rose are settled first, though they are inked
  // last: a name or a glyph must not be drawn where a pasted-on scrap is
  // about to cover it.
  // A cartouche is pasted over the chart, so it wants the corner with the
  // least coast under it — measured over the box it will actually cover,
  // not over a quarter of the sheet. The rose then takes the emptiest of
  // what is left.
  const howMuchLand = (x0, y0, x1, y1) => {
    const toI = (v) => clamp(Math.round(((v - pad) / inner) * (G - 1)), 0, G - 1);
    let land = 0, n = 0;
    for (let j = toI(y0); j <= toI(y1); j += 2) {
      for (let i = toI(x0); i <= toI(x1); i += 2) { n++; if (chart.gh[j * G + i] > 0) land++; }
    }
    return n ? land / n : 0;
  };
  // The title block is a note in the margin, not a second subject: it is
  // drawn small, and it rides the frame's inner rule rather than the map's
  // margin, so it sits out on the border instead of over the island's
  // shoulder. ck takes the scrap's own hand down with it.
  const ck = 0.78;
  const CART = { w: inner * 0.3 * ftk, h: inner * 0.134 * ftk, m: size * 0.009 };
  const ROSE = { r: inner * 0.086 * ftk, mx: inner * 0.048, my: inner * 0.058 };
  const rule = pad * FRAME_M + size * FRAME_GAP; // the frame's inner rule
  const boxes = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([cx, cy]) => {
    const bx = cx ? size - rule - CART.m - CART.w : rule + CART.m;
    const by = cy ? size - rule - CART.m - CART.h : rule + CART.m;
    const rx = cx ? pad + inner - ROSE.r - ROSE.mx : pad + ROSE.r + ROSE.mx;
    const ry = cy ? pad + inner - ROSE.r - ROSE.my : pad + ROSE.r + ROSE.my;
    return {
      cx, cy, bx, by, rx, ry,
      cart: howMuchLand(bx, by, bx + CART.w, by + CART.h),
      rose: howMuchLand(rx - ROSE.r * 1.35, ry - ROSE.r * 1.35, rx + ROSE.r * 1.35, ry + ROSE.r * 1.35),
    };
  });
  const cart = boxes.slice().sort((a, b) => a.cart - b.cart)[0];
  const rose = boxes.filter((c) => c !== cart).sort((a, b) => a.rose - b.rose)[0];

  const gs = size * 0.0115 * tk;             // one glyph's half-height
  // paper already claimed, by furniture, glyphs and names alike
  const taken = [
    [cart.bx, cart.by, cart.bx + CART.w, cart.by + CART.h],
    [rose.rx - ROSE.r * 1.3, rose.ry - ROSE.r * 1.3, rose.rx + ROSE.r * 1.3, rose.ry + ROSE.r * 1.42],
  ];
  const hits = (b) => taken.some((t) => !(b[2] < t[0] || b[0] > t[2] || b[3] < t[1] || b[1] > t[3]));
  const SCALED = {
    summit: 1.5, peak: 1.15, reef: 0.72, deepgarden: 1.05, cay: 1.0, pond: 0,
    trailhead: 0.6, cave: 1.25, aven: 0.85, stones: 0.95, station: 0.95,
  };
  // who gets to keep their true spot when two glyphs want the same paper
  const PRIORITY = [
    'summit', 'peak', 'cay', 'pond', 'cave', 'aven', 'camp', 'fig', 'cairn',
    'wreck', 'lookout', 'trailhead', 'parrots', 'flyingfoxes', 'bats', 'crab', 'gecko',
    'monitor', 'boa', 'python', 'stones', 'station', 'deepgarden', 'reef',
  ];
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const labelled = [];
  // the big landmarks are drawn where they stand; anything that would land
  // on top of one steps aside and keeps a hairline back to its true spot,
  // which is how a crowded corner of a real chart is engraved
  const ordered = chart.marks.slice().sort(
    (a, b) => PRIORITY.indexOf(a.kind) - PRIORITY.indexOf(b.kind),
  );
  for (const m of ordered) {
    const [tx, ty] = project(m.x, m.z);
    const draw = GLYPH[m.kind];
    // a pond is not a glyph: its own wash and bank are the drawing
    let k = SCALED[m.kind] === undefined ? 1 : SCALED[m.kind];
    // a coral glyph grows with its garden, within engraving manners
    if (m.kind === 'reef' && m.r) k *= clamp(m.r / 7.5, 0.85, 1.3);
    const r = gs * (k > 0 ? k : 1);
    let px = tx, py = ty, moved = false;
    if (draw && k > 0) {
      const box = (X, Y) => [X - r * 1.15, Y - r * 1.15, X + r * 1.15, Y + r * 1.15];
      if (hits(box(tx, ty))) {
        search:
        for (const d of [r * 2.1, r * 3.3, r * 4.7]) {
          for (let a = 0; a < 8; a++) {
            const ang = -Math.PI / 2 + (a / 8) * Math.PI * 2 + 0.22;
            const X = tx + Math.cos(ang) * d, Y = ty + Math.sin(ang) * d;
            if (X < pad * 0.6 || X > size - pad * 0.6 || Y < pad * 0.6 || Y > size - pad * 0.6) continue;
            if (hits(box(X, Y))) continue;
            px = X; py = Y; moved = true;
            break search;
          }
        }
      }
      if (moved) {
        const dx = tx - px, dy = ty - py, dl = Math.hypot(dx, dy) || 1;
        ctx.strokeStyle = ink(0.45);
        ctx.lineWidth = size * 0.0009;
        ctx.beginPath();
        ctx.moveTo(px + (dx / dl) * r * 0.95, py + (dy / dl) * r * 0.95);
        ctx.lineTo(tx, ty);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(tx, ty, size * 0.0016, 0, Math.PI * 2);
        ctx.fillStyle = ink(0.7);
        ctx.fill();
      }
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate((rand() - 0.5) * 0.16);
      ctx.strokeStyle = ink(0.78);
      ctx.lineWidth = size * 0.0017;
      draw(ctx, gs * k);
      ctx.restore();
      // no name may be lettered over a drawing
      taken.push([px - r, py - r, px + r, py + r]);
    }
    if (m.label) labelled.push({ m, px, py, r });
  }
  // labels last, so a name never lands under a glyph drawn after it
  for (const { m, px, py, r } of labelled) {
    const fs = size * 0.0158 * tk;
    ctx.font = `italic ${fs}px Georgia, 'Times New Roman', serif`;
    const w = ctx.measureText(m.label).width * 1.06;
    const dx = r + w / 2 + fs * 0.45, dy = r + fs;
    const cands = [
      [0, dy + fs * 0.15], [0, -dy + fs * 0.35], [dx, fs * 0.3], [-dx, fs * 0.3],
      [dx * 0.72, dy * 0.9], [-dx * 0.72, dy * 0.9],
      [dx * 0.72, -dy * 0.75], [-dx * 0.72, -dy * 0.75],
      [0, dy + fs * 1.25], [0, -dy - fs * 1.05],
      [dx * 1.25, fs * 0.3], [-dx * 1.25, fs * 0.3],
    ];
    let put = null;
    for (const [ox, oy] of cands) {
      const b = [px + ox - w / 2 - fs * 0.35, py + oy - fs * 1.05,
        px + ox + w / 2 + fs * 0.35, py + oy + fs * 0.45];
      if (b[0] < pad * 0.4 || b[2] > size - pad * 0.4 || b[1] < pad * 0.4 || b[3] > size - pad * 0.4) continue;
      if (hits(b)) continue;
      put = [px + ox, py + oy, b];
      break;
    }
    if (!put) continue; // too crowded to letter: the glyph speaks for itself
    taken.push(put[2]);
    letter(ctx, m.label, put[0], put[1], { size: fs, alpha: 0.74, rand, ink: INK });
  }

  // ---- 7. the furniture --------------------------------------------------
  drawFrame(ctx, size, pad, ink, rand);
  drawCartouche(ctx, {
    size, x: cart.bx, y: cart.by, w: CART.w, h: CART.h, title, subtitle, ink, rand, pxPerM, INK, tk, ck,
  });
  drawRose(ctx, { size, cx: rose.rx, cy: rose.ry, R: ROSE.r, ink, rand, INK, tk });

  if (footer) {
    letter(ctx, footer, size / 2, size - pad * 0.16, {
      size: size * 0.0145 * tk, alpha: 0.62, rand, ink: INK, shake: 0.7,
    });
  }

  // ---- 8. the sheet's own history ----------------------------------------
  // creases from being folded into a pocket, then the stained rim
  ctx.save();
  for (const [fx, vertical] of [[0.335, true], [0.668, true], [0.5, false]]) {
    const g = vertical
      ? ctx.createLinearGradient(size * fx - size * 0.02, 0, size * fx + size * 0.02, 0)
      : ctx.createLinearGradient(0, size * fx - size * 0.02, 0, size * fx + size * 0.02);
    g.addColorStop(0, 'rgba(255,250,236,0)');
    g.addColorStop(0.42, `rgba(255,250,236,${0.16 + aged * 0.1})`);
    g.addColorStop(0.5, `rgba(96,72,40,${0.09 + aged * 0.09})`);
    g.addColorStop(0.58, 'rgba(255,250,236,0.05)');
    g.addColorStop(1, 'rgba(255,250,236,0)');
    ctx.fillStyle = g;
    if (vertical) ctx.fillRect(size * fx - size * 0.02, 0, size * 0.04, size);
    else ctx.fillRect(0, size * fx - size * 0.02, size, size * 0.04);
  }
  ctx.restore();

  // stained, darkened edges
  const rim = ctx.createRadialGradient(size / 2, size / 2, size * 0.3, size / 2, size / 2, size * 0.78);
  rim.addColorStop(0, 'rgba(92,66,32,0)');
  rim.addColorStop(1, `rgba(92,66,32,${0.2 + aged * 0.3})`);
  ctx.fillStyle = rim;
  ctx.fillRect(0, 0, size, size);
  for (const [w, a] of [[size * 0.05, 0.05], [size * 0.026, 0.07], [size * 0.01, 0.11]]) {
    ctx.strokeStyle = `rgba(88,62,30,${a * (0.6 + aged)})`;
    ctx.lineWidth = w;
    ctx.stroke(sheet);
  }
  if (torn) {
    // a scorched, thin edge: the paper goes translucent at the tear
    ctx.save();
    ctx.globalCompositeOperation = 'destination-in';
    const inGrad = ctx.createRadialGradient(size / 2, size / 2, size * 0.44, size / 2, size / 2, size * 0.72);
    inGrad.addColorStop(0, 'rgba(0,0,0,1)');
    inGrad.addColorStop(1, 'rgba(0,0,0,0.82)');
    ctx.fillStyle = inGrad;
    ctx.fillRect(0, 0, size, size);
    ctx.restore();
  }

  ctx.restore(); // the sheet clip

  const view = { size, pad, inner, ext, project, pxPerM, seed, chart, ink, INK, rand, tk, taken };
  if (opts.here) drawHere(ctx, view, opts.here);
  return view;
}

// ------------------------------------------------------------------ furniture
function drawFrame(ctx, size, pad, ink, rand) {
  const m = pad * FRAME_M;
  ctx.save();
  ctx.strokeStyle = ink(0.55);
  ctx.lineWidth = size * 0.0022;
  ctx.strokeRect(m, m, size - 2 * m, size - 2 * m);
  ctx.strokeStyle = ink(0.32);
  ctx.lineWidth = size * 0.0011;
  const g = size * FRAME_GAP;
  ctx.strokeRect(m + g, m + g, size - 2 * m - 2 * g, size - 2 * m - 2 * g);
  // corner ticks, hand set and never quite square
  ctx.strokeStyle = ink(0.4);
  ctx.lineWidth = size * 0.0014;
  for (const [sx, sy] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
    const x = sx > 0 ? m : size - m, y = sy > 0 ? m : size - m;
    const l = size * 0.02 * (0.85 + rand() * 0.3);
    ctx.beginPath();
    ctx.moveTo(x + sx * l, y);
    ctx.lineTo(x, y);
    ctx.lineTo(x, y + sy * l);
    ctx.stroke();
  }
  ctx.restore();
}

// the title banner, with the scale bar tucked under it the way charts do
function drawCartouche(ctx, o) {
  const { size, x, y, w, h, title, subtitle, ink, rand, pxPerM, INK, tk = 1, ck = 1 } = o;
  ctx.save();
  // a scrap of paper laid over the chart, edges rolled
  ctx.beginPath();
  const r = size * 0.012 * ck;
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
  ctx.fillStyle = 'rgba(240,226,192,0.965)';
  ctx.fill();
  ctx.strokeStyle = ink(0.5);
  ctx.lineWidth = size * 0.0019;
  ctx.stroke();
  ctx.strokeStyle = ink(0.24);
  ctx.lineWidth = size * 0.001;
  const gi = size * 0.007 * ck;
  ctx.strokeRect(x + gi, y + gi, w - 2 * gi, h - 2 * gi);

  const cx = x + w / 2;
  // a long seed must not run off the scrap: measure, then take the hand down
  // until the line fits inside the rules
  const fit = (text, want, spacing, style = 'italic') => {
    ctx.font = `${style} ${want}px Georgia, 'Times New Roman', serif`;
    const need = ctx.measureText(text).width + spacing * text.length;
    return need > w * 0.86 ? want * ((w * 0.86) / need) : want;
  };
  const tSp = size * 0.0024 * tk * ck;
  letter(ctx, title, cx, y + h * 0.34, {
    size: fit(title, size * 0.033 * tk * ck, tSp), spacing: tSp, alpha: 0.88, rand, ink: INK,
  });
  // the little swell the notes use, so both hands read as the same one
  ctx.strokeStyle = ink(0.45);
  ctx.lineWidth = size * 0.0016;
  ctx.beginPath();
  for (let u = -w * 0.24; u <= w * 0.24; u += w * 0.012) {
    const yy = y + h * 0.44 + Math.sin(u * 0.14) * size * 0.0035 * ck;
    if (u <= -w * 0.24) ctx.moveTo(cx + u, yy); else ctx.lineTo(cx + u, yy);
  }
  ctx.stroke();
  if (subtitle) {
    letter(ctx, subtitle, cx, y + h * 0.6, {
      size: fit(subtitle, size * 0.0145 * tk * ck, 1.2), alpha: 0.6, rand, ink: INK, shake: 0.8,
    });
  }

  // ---- the scale bar: a round number of metres, measured in real pixels ----
  const want = w * 0.52 / pxPerM;             // metres that would fill the space
  const pow = Math.pow(10, Math.floor(Math.log10(want)));
  const unit = [1, 2, 5, 10].map((k) => k * pow).filter((v) => v <= want).pop() || pow;
  const barPx = unit * pxPerM;
  const bx = cx - barPx / 2, by = y + h * 0.7;
  const bh = size * 0.0075 * ck;
  ctx.strokeStyle = ink(0.7);
  ctx.lineWidth = size * 0.0014;
  for (let i = 0; i < 4; i++) {
    const seg = barPx / 4;
    ctx.beginPath();
    ctx.rect(bx + i * seg, by, seg, bh);
    if (i % 2 === 0) { ctx.fillStyle = ink(0.62); ctx.fill(); }
    ctx.stroke();
  }
  const numY = by + bh + size * 0.0135 * tk * ck;
  const numSize = size * 0.0115 * tk * ck;
  letter(ctx, '0', bx, numY, { size: numSize, alpha: 0.55, rand, ink: INK, shake: 0.6 });
  letter(ctx, `${unit} m`, bx + barPx, numY, {
    size: numSize, alpha: 0.55, rand, ink: INK, shake: 0.6,
  });
  ctx.restore();
}

// a compass rose. North is -z, which is up the chart.
function drawRose(ctx, o) {
  const { size, cx, cy, R, ink, rand, INK, tk = 1 } = o;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((rand() - 0.5) * 0.05);
  ctx.strokeStyle = ink(0.55);
  ctx.lineWidth = size * 0.0015;
  for (const k of [1, 0.86]) {
    ctx.beginPath();
    ctx.arc(0, 0, R * k, 0, Math.PI * 2);
    ctx.stroke();
  }
  // degree ticks round the rim
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const l = i % 6 === 0 ? R * 0.14 : R * 0.07;
    ctx.strokeStyle = ink(i % 6 === 0 ? 0.5 : 0.28);
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * R * 0.86, Math.sin(a) * R * 0.86);
    ctx.lineTo(Math.cos(a) * (R * 0.86 - l), Math.sin(a) * (R * 0.86 - l));
    ctx.stroke();
  }
  // eight points, the cardinals long and half of every point inked solid
  for (let i = 0; i < 8; i++) {
    const a = -Math.PI / 2 + (i / 8) * Math.PI * 2;
    const len = i % 2 === 0 ? R * 0.8 : R * 0.5;
    const wdt = i % 2 === 0 ? R * 0.16 : R * 0.12;
    const px = Math.cos(a) * len, py = Math.sin(a) * len;
    const qx = Math.cos(a + Math.PI / 2) * wdt, qy = Math.sin(a + Math.PI / 2) * wdt;
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(qx, qy); ctx.lineTo(px, py);
    ctx.closePath();
    ctx.fillStyle = ink(0.72);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(-qx, -qy); ctx.lineTo(px, py);
    ctx.closePath();
    ctx.strokeStyle = ink(0.6);
    ctx.stroke();
  }
  ctx.restore();
  for (const [lab, dx, dy] of [['N', 0, -1], ['S', 0, 1], ['E', 1, 0], ['W', -1, 0]]) {
    letter(ctx, lab, cx + dx * R * 1.22, cy + dy * R * 1.22 + size * 0.006 * tk, {
      size: size * 0.019 * tk, alpha: 0.72, rand, ink: INK, style: 'italic',
    });
  }
}

// ------------------------------------------------------------------ the fix
// "you are here". Kept separate from drawAtlas so an overlay can cache the
// chart once and stamp a moving fix over it every frame.
export function drawHere(ctx, view, here) {
  if (!here) return null;
  const { size } = view;
  const tk = view.tk || 1;
  const [px, py] = view.project(here.x, here.z);
  const rand = mulberry32(0x5eed1e); // the fix is drawn the same way every time
  const R = size * 0.013 * tk;
  ctx.save();
  ctx.lineCap = 'round';
  // a ring scribbled twice round, the way you would ring a spot in pen
  for (let pass = 0; pass < 2; pass++) {
    ctx.strokeStyle = `rgba(142,42,32,${pass ? 0.5 : 0.8})`;
    ctx.lineWidth = size * (pass ? 0.0016 : 0.0022);
    ctx.beginPath();
    for (let i = 0; i <= 34; i++) {
      const a = (i / 34) * Math.PI * 2 + pass * 0.4;
      const r = R * (1 + pass * 0.16) * (1 + 0.07 * Math.sin(a * 3 + pass));
      const x = px + Math.cos(a) * r, y = py + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // a cross in the middle, and the way you are looking
  ctx.strokeStyle = 'rgba(142,42,32,0.9)';
  ctx.lineWidth = size * 0.0022;
  ctx.beginPath();
  ctx.moveTo(px - R * 0.45, py - R * 0.45); ctx.lineTo(px + R * 0.45, py + R * 0.45);
  ctx.moveTo(px + R * 0.45, py - R * 0.45); ctx.lineTo(px - R * 0.45, py + R * 0.45);
  ctx.stroke();
  if (here.yaw !== undefined) {
    // the camera looks down (-sin yaw, -cos yaw) in world x/z, and the chart
    // lays x across and z down, so that vector IS the screen direction
    const fx = -Math.sin(here.yaw), fy = -Math.cos(here.yaw);
    const t0 = R * 1.5, t1 = R * 2.9;
    ctx.beginPath();
    ctx.moveTo(px + fx * t0, py + fy * t0);
    ctx.lineTo(px + fx * t1, py + fy * t1);
    ctx.stroke();
    const ax = -fy, ay = fx;
    ctx.beginPath();
    ctx.moveTo(px + fx * t1, py + fy * t1);
    ctx.lineTo(px + fx * (t1 - R * 0.7) + ax * R * 0.42, py + fy * (t1 - R * 0.7) + ay * R * 0.42);
    ctx.lineTo(px + fx * (t1 - R * 0.7) - ax * R * 0.42, py + fy * (t1 - R * 0.7) - ay * R * 0.42);
    ctx.closePath();
    ctx.fillStyle = 'rgba(142,42,32,0.85)';
    ctx.fill();
  }
  const fs = size * 0.0158 * tk;
  ctx.font = `italic ${fs}px Georgia, 'Times New Roman', serif`;
  const w = ctx.measureText('you are here').width;
  const taken = view.taken || [];
  const cands = [[0, R * 2.5], [0, -R * 1.9], [R + w / 2 + fs * 0.4, fs * 0.35],
    [-R - w / 2 - fs * 0.4, fs * 0.35], [0, R * 3.6]];
  let put = cands[0];
  for (const [ox, oy] of cands) {
    const bb = [px + ox - w / 2, py + oy - fs, px + ox + w / 2, py + oy + fs * 0.4];
    if (!taken.some((t) => !(bb[2] < t[0] || bb[0] > t[2] || bb[3] < t[1] || bb[1] > t[3]))) {
      put = [ox, oy];
      break;
    }
  }
  letter(ctx, 'you are here', px + put[0], py + put[1], {
    size: fs, alpha: 0.85, rand, ink: '142,42,32', shake: 0.9,
    halo: 'rgba(238,224,190,0.8)',
  });
  ctx.restore();
  return [px, py];
}

// ------------------------------------------------------------------ the fold-out
// The chart itself, as a thing you unfold: a dimmed overlay, the sheet
// swinging open, and the world held still while you read it (you cannot walk
// and read a chart at once, and it keeps the fix from sliding under the pen).
//
// The base chart is painted once per island and cached; only the fix is
// stamped over it, so opening the atlas a second time is a blit.
export function buildAtlas(player, deps) {
  const { seed, survey, here, onTouchUI } = deps;
  // how much of the window the unfolded sheet takes: the fold-away pill has
  // to fit under it on the shortest screen anyone brings
  const WIDE = 0.92, TALL = 0.84;

  const wrap = document.createElement('div');
  wrap.id = 'islandAtlas';
  Object.assign(wrap.style, {
    position: 'fixed', inset: 0, zIndex: 13, display: 'flex',
    flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
    gap: '14px', background: 'rgba(6,14,20,0.6)', backdropFilter: 'blur(6px)',
    opacity: 0, transition: 'opacity 0.32s ease', pointerEvents: 'none',
  });
  const holder = document.createElement('div');
  Object.assign(holder.style, {
    lineHeight: 0,
    filter: 'drop-shadow(0 22px 46px rgba(0,0,0,0.55))',
    transform: 'scale(0.82) rotate(-4deg)',
    transition: 'transform 0.42s cubic-bezier(0.22, 1.1, 0.36, 1)',
  });
  const sheet = document.createElement('canvas');
  Object.assign(sheet.style, {
    display: 'block', width: `min(${WIDE * 100}vw, ${TALL * 100}vh)`,
    height: 'auto', borderRadius: '2px',
  });
  holder.appendChild(sheet);
  const hint = document.createElement('div');
  Object.assign(hint.style, {
    fontFamily: 'ui-monospace, Menlo, monospace', fontSize: '12.5px',
    letterSpacing: '0.08em', color: 'rgba(255,255,255,0.72)',
    background: 'rgba(10,25,35,0.55)', border: '1px solid rgba(255,255,255,0.28)',
    borderRadius: '999px', padding: '9px 20px', cursor: 'pointer',
    userSelect: 'none', webkitUserSelect: 'none', touchAction: 'none',
  });
  const setHint = () => {
    hint.textContent = onTouchUI && onTouchUI() ? 'fold the map away' : 'tab · fold the map away';
  };
  hint.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); close(); }, { passive: false });
  hint.addEventListener('click', (e) => { e.stopPropagation(); close(); });
  wrap.appendChild(holder);
  wrap.appendChild(hint);
  wrap.addEventListener('click', () => close());
  wrap.addEventListener('touchstart', (e) => { e.preventDefault(); close(); }, { passive: false });
  document.body.appendChild(wrap);

  let open = false;
  let hadLock = false;
  let base = null;      // the painted chart, without the fix
  let baseKey = '';
  let view = null;
  let chart = null;     // the survey, kept for __beach.atlas()
  let lastPaintMs = 0;

  // The rule for "you are here": the chart is a survey, and a survey is
  // taken from the high ground. Stand on the summit once and the chart
  // learns where you are; until then it is a map of the island, not of you.
  function paint() {
    const s = seed();
    const fix = here();
    // the sheet is shown at min(WIDE vw, TALL vh) — match the canvas to that so
    // the ink lands on whole pixels, and lift the lettering on the sheets
    // too small to carry it at chart proportions
    const cssW = Math.min(window.innerWidth * WIDE, window.innerHeight * TALL);
    const px = Math.round(clamp(cssW * Math.min(window.devicePixelRatio || 1, 2), 760, 1600) / 40) * 40;
    const tk = +clamp(780 / Math.max(cssW, 1), 1, 1.7).toFixed(2);
    const key = `${s}|${fix ? 1 : 0}|${px}|${tk}`;
    if (base && key === baseKey) return;
    const t0 = performance.now();
    if (!chart || baseKey.split('|')[0] !== String(s)) chart = survey();
    base = base || document.createElement('canvas');
    view = drawAtlas(base, {
      chart, seed: s, size: px, aged: 0.34, typeScale: tk,
      footer: fix
        ? 'surveyed from the summit'
        : 'no fix yet · stand on the summit and the map will place you',
    });
    baseKey = key;
    lastPaintMs = Math.round(performance.now() - t0);
  }

  function compose() {
    paint();
    const fix = here();
    if (sheet.width !== base.width) { sheet.width = base.width; sheet.height = base.height; }
    const c = sheet.getContext('2d');
    c.clearRect(0, 0, sheet.width, sheet.height);
    c.drawImage(base, 0, 0);
    drawHere(c, view, fix);
  }

  function show() {
    if (open) return null;
    compose();
    open = true;
    setHint();
    wrap.style.opacity = 1;
    wrap.style.pointerEvents = 'auto';
    holder.style.transform = 'scale(1) rotate(-1.1deg)';
    hadLock = document.pointerLockElement != null;
    if (hadLock && document.exitPointerLock) document.exitPointerLock();
    player.enabled = false; // stand still while you read
    player.keys.clear();    // a key held as it opened must not keep you walking
    return report();
  }

  function close() {
    if (!open) return;
    open = false;
    wrap.style.opacity = 0;
    wrap.style.pointerEvents = 'none';
    holder.style.transform = 'scale(0.82) rotate(-4deg)';
    player.keys.clear();
    player.enabled = true;
    if (hadLock && !(onTouchUI && onTouchUI())) player.requestLock();
  }

  function report() {
    const fix = here();
    return {
      open,
      seed: seed(),
      extentM: chart ? Math.round(chart.ext * 2) : 0,
      marks: chart ? chart.marks.length : 0,
      contoursEvery: '5 m',
      // what the chart claims, in world coordinates: walk to one and check
      landmarks: chart ? chart.marks.map((m) => ({
        kind: m.kind, label: m.label, at: [+m.x.toFixed(1), +m.z.toFixed(1)],
      })) : [],
      youAreHere: fix ? [+fix.x.toFixed(1), +fix.z.toFixed(1)] : null,
      paintMs: lastPaintMs,
    };
  }

  return {
    canvas: sheet,
    isOpen: () => open,
    open: () => show() || report(),
    close,
    toggle() { return open ? (close(), report()) : (show() || report()); },
    report,
    // a fresh island wants a fresh survey
    invalidate() { base = null; baseKey = ''; chart = null; if (open) compose(); },
    // paste the unfolded chart into a 2D snapshot of the frame, so
    // __beach.snap() catches what the screen is actually showing
    composite(c, w, h) {
      if (!open || !base) return false;
      c.fillStyle = 'rgba(6,14,20,0.6)';
      c.fillRect(0, 0, w, h);
      const side = Math.min(w * WIDE, h * TALL);
      c.save();
      c.translate(w / 2, h / 2);
      c.rotate(-1.1 * Math.PI / 180);
      c.drawImage(sheet, -side / 2, -side / 2, side, side);
      c.restore();
      return true;
    },
    dispose() {
      wrap.remove();
    },
  };
}
