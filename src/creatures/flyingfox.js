// The great flying fox (Pteropus neohibernicus: New Guinea and the Bismarcks,
// the largest bat alive) as an asset. Everything about it is the opposite of
// the cave's hawking microbats (bat.js), and the rig is built around those
// contrasts:
//
//   * a body the length of a forearm under a wingspan of a metre and a half,
//     with a fox's face on it: long muzzle, big dark eyes, small ears, and no
//     tail at all (the rump is a nub, the legs trail free behind the wing);
//   * a russet-gold mantle over the neck and shoulders against a dark brown
//     body and near-black wings, painted on one atlas the whole animal quotes;
//   * at roost it hangs by its feet SHROUDED in its own wings, a tapered
//     leather cocoon with the elbows as two angular points at the top and
//     the head poking out under a golden collar at the bottom, where a
//     microbat folds its wings into a bundle at the ribs and hangs face-clear;
//   * in the air it rows: a deep, slow beat near three a second, the hand
//     lagging the arm, the membrane billowing on every downstroke.
//
// The membrane is a card shaped like the real planform (root chord from
// shoulder to ankle, the broadest chord a third of the way out, a pointed
// tip), so the same (span, chord) fraction addresses the flat wing, the
// painted skin and the shroud. The beat and the shroud both live in the
// vertex shader: aBeat is the beat phase the brain integrates (so a fox can
// slow to a glide or a lazy fan without the phase popping), aFlap its
// amplitude and aFold the shroud. One merged instanced geometry, one atlas,
// one draw call for the whole camp. flyingfoxes.js owns the camp; the
// /components viewer poses the same asset by hand.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../core/rng.js';
import { tube } from './crab.js';

export const FOX_SPAN = 0.74;   // one wing, shoulder to tip (m): a 1.5 m span
export const FOX_LEN = 0.285;   // rump to nose (m)
const X0 = 0.03;                // where the membrane leaves the flank

// A hanging fox is head-down, hooked by the feet. Posers rotate the instance
// by FOX_HANG_PITCH about x and swing it about FOX_FOOT, where the claws
// close on the twig.
export const FOX_HANG_PITCH = Math.PI / 2;
export const FOX_FOOT = new THREE.Vector3(0, 0.004, -0.184);

// the planform, in body z (nose +z): leading edge and trailing edge by span
// fraction. The card, the skin and the shader all agree on these two lines.
const zLead = (s) => 0.055 - 0.085 * Math.pow(s, 1.3);
const zTrail = (s) => -0.178 + 0.143 * Math.pow(s, 1.8) - 0.09 * Math.pow(Math.sin(s * Math.PI), 1.5);

// ---------------------------------------------------------------- the atlas
// One map for the whole animal: the wing across the top half (it is long),
// the fur unrolled, an ear, a clawed foot and a swatch of bare dark skin.
const UV = {
  wing: [0.000, 0.50, 1.000, 1.00], // u0, v0, u1, v1
  fur: [0.000, 0.00, 0.500, 0.50],
  ear: [0.500, 0.25, 0.625, 0.50],
  foot: [0.625, 0.25, 0.750, 0.50],
  skin: [0.750, 0.25, 1.000, 0.50],
};
const GUTTER = 0.004;
const uvIn = (rect, u, v) => [
  rect[0] + GUTTER + (rect[2] - rect[0] - GUTTER * 2) * u,
  rect[1] + GUTTER + (rect[3] - rect[1] - GUTTER * 2) * v,
];

// Every skin the fox wears is painted three times over from one set of
// strokes: colour, height (baked to a normal map so the bones stand as
// ridges and the membrane sags and creases between them under real light)
// and roughness (bare skin over bone shinier than the panels, fur matte).
// The atlas is 2048 across because the wing IS the animal at a metre and a
// half, and the /components viewer puts it a hand's width from the lens.
function heightToNormal(src, W, H, k) {
  const d = src.getContext('2d').getImageData(0, 0, W, H).data;
  const out = document.createElement('canvas');
  out.width = W; out.height = H;
  const octx = out.getContext('2d');
  const img = octx.createImageData(W, H);
  const o = img.data;
  const at = (x, y) => d[(((y + H) % H) * W + ((x + W) % W)) * 4];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * (k / 255);
      const dy = (at(x, y + 1) - at(x, y - 1)) * (k / 255);
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const i = (y * W + x) * 4;
      o[i] = (-dx * inv * 0.5 + 0.5) * 255;
      o[i + 1] = (-dy * inv * 0.5 + 0.5) * 255;
      o[i + 2] = inv * 255;
      o[i + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  return out;
}

function foxTextures() {
  const W = 2048, H = 1024;
  const mk = (fill) => {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    if (fill) { ctx.fillStyle = fill; ctx.fillRect(0, 0, W, H); } else ctx.clearRect(0, 0, W, H);
    return [c, ctx];
  };
  const [cA, A] = mk(null);       // colour
  const [cH, Hh] = mk('#808080'); // height: mid grey is flat
  const [cR, R] = mk('#8a8a8a');  // roughness 0.54 everywhere it is not painted
  const rand = mulberry32(90211);

  // paint one cell of one canvas in its own pixel space. v runs up the rect
  // but canvases run down and the upload flips rows, so local y = 0 is the
  // rect's v1 edge: the wing's leading edge, the ear's tip, the spine.
  const cell = (ctx, rect, draw) => {
    const [u0, v0, u1, v1] = rect;
    const x = u0 * W, y = (1 - v1) * H, w = (u1 - u0) * W, h = (v1 - v0) * H;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.translate(x, y);
    draw(w, h);
    ctx.restore();
  };
  // a wrinkle is a shallow arc: a pair of hairlines offset either side of it
  const crease = (ctx, x, y, dx, dy, l, bow, off, col, wd) => {
    const nx = -dy, ny = dx;
    const cx = x + dx * l * 0.5 + nx * l * bow, cy = y + dy * l * 0.5 + ny * l * bow;
    ctx.strokeStyle = col; ctx.lineWidth = wd;
    ctx.beginPath(); ctx.moveTo(x + nx * off, y + ny * off);
    ctx.quadraticCurveTo(cx + nx * off, cy + ny * off, x + dx * l + nx * off, y + dy * l + ny * off);
    ctx.stroke();
  };
  const line = (ctx, x0, y0, x1, y1, col, wd) => {
    ctx.strokeStyle = col; ctx.lineWidth = wd;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  };
  const blob = (ctx, x, y, r, col0, col1) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, col0); g.addColorStop(1, col1);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  };

  // ---------------------------------------------------------- the membrane
  // Shoulder → tip along x, leading edge along the top, trailing edge along
  // the bottom: the wing unrolled onto its own card. One layout drives all
  // three canvases.
  const wing = (w, h) => {
    const X = (u) => u * w, Y = (v) => v * h;
    // the skeleton: upper arm to the elbow, forearm to the wrist, then the
    // fingers fanning from the wrist. 2 and 3 run out along the leading edge
    // to the tip, 4 back to the trailing edge, 5 back and a little inboard.
    // Each finger kinks a touch at its knuckles.
    const finger = (a, b, joints, w0, w1) => {
      const pts = [a];
      for (const f of joints) {
        const nx = -(b[1] - a[1]), nz = b[0] - a[0];
        const nl = Math.hypot(nx, nz) || 1;
        const k = (rand() - 0.5) * 0.014;
        pts.push([a[0] + (b[0] - a[0]) * f + (nx / nl) * k, a[1] + (b[1] - a[1]) * f + (nz / nl) * k]);
      }
      pts.push(b);
      return { pts, w0, w1, joints };
    };
    const wrist = [0.56, 0.045];
    const bones = [
      { pts: [[0.0, 0.07], [0.30, 0.035]], w0: 26, w1: 18, joints: [] },   // humerus
      { pts: [[0.30, 0.035], wrist], w0: 18, w1: 14, joints: [] },        // forearm
      finger([0.56, 0.04], [0.93, 0.085], [0.45], 7, 3),                  // 2
      finger(wrist, [0.995, 0.30], [0.38, 0.72], 12, 3.5),                // 3
      finger(wrist, [0.78, 0.975], [0.40, 0.74], 12, 4.5),                // 4
      finger(wrist, [0.49, 0.975], [0.42, 0.75], 11, 4.5),                // 5
    ];
    const tips = [[0, 0.975], [0.49, 0.975], [0.78, 0.975], [0.995, 0.30]];
    const panels = [[0.22, 0.58, 0.22], [0.64, 0.60, 0.13], [0.84, 0.50, 0.09]];

    // walk a polyline: callback(x, y, dirx, diry, frac, width) every `step` px
    const along = (b, step, fn) => {
      let total = 0;
      for (let i = 0; i < b.pts.length - 1; i++) total += Math.hypot(X(b.pts[i + 1][0]) - X(b.pts[i][0]), Y(b.pts[i + 1][1]) - Y(b.pts[i][1]));
      let acc = 0;
      for (let i = 0; i < b.pts.length - 1; i++) {
        const x0 = X(b.pts[i][0]), y0 = Y(b.pts[i][1]), x1 = X(b.pts[i + 1][0]), y1 = Y(b.pts[i + 1][1]);
        const L = Math.hypot(x1 - x0, y1 - y0);
        for (let s = 0; s < L; s += step) {
          const f = (acc + s) / total;
          fn(x0 + (x1 - x0) * s / L, y0 + (y1 - y0) * s / L, (x1 - x0) / L, (y1 - y0) / L, f, b.w0 + (b.w1 - b.w0) * f);
        }
        acc += L;
      }
    };
    const strokePoly = (ctx, b, col, wk, dy = 0) => {
      ctx.strokeStyle = col; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (let i = 0; i < b.pts.length - 1; i++) {
        const f = (i + 0.5) / (b.pts.length - 1);
        ctx.lineWidth = Math.max((b.w0 + (b.w1 - b.w0) * f) * wk, 0.6);
        ctx.beginPath();
        ctx.moveTo(X(b.pts[i][0]), Y(b.pts[i][1]) + dy);
        ctx.lineTo(X(b.pts[i + 1][0]), Y(b.pts[i + 1][1]) + dy);
        ctx.stroke();
      }
    };

    // the vessel network and the tension wrinkles are laid out once and
    // drawn onto every canvas, so colour and relief agree to the pixel
    const vessels = [];
    // a trunk leaves the bone, arcs across the panel and thins; short side
    // branches come off it at shallow angles and thin again. That is how the
    // blood gets to a membrane: a few long roads, many lanes, no cracks.
    const trunk = (x, y, dx, dy, len, wd) => {
      const bend = (rand() - 0.5) * 1.3;
      const cx = x + dx * len * 0.5 - dy * len * bend * 0.5;
      const cy = y + dy * len * 0.5 + dx * len * bend * 0.5;
      const ex = x + dx * len, ey = y + dy * len;
      vessels.push([x, y, cx, cy, ex, ey, wd, wd * 0.5]);
      const nb = 2 + Math.floor(rand() * 3);
      for (let i = 0; i < nb; i++) {
        const f = 0.2 + rand() * 0.7;
        // a point on the quadratic, and its tangent
        const px = (1 - f) * (1 - f) * x + 2 * (1 - f) * f * cx + f * f * ex;
        const py = (1 - f) * (1 - f) * y + 2 * (1 - f) * f * cy + f * f * ey;
        const tx = 2 * (1 - f) * (cx - x) + 2 * f * (ex - cx);
        const ty = 2 * (1 - f) * (cy - y) + 2 * f * (ey - cy);
        const tl = Math.hypot(tx, ty) || 1;
        const side = rand() < 0.5 ? 1 : -1;
        const a = side * (0.45 + rand() * 0.5);
        const bdx = (tx / tl) * Math.cos(a) - (ty / tl) * Math.sin(a);
        const bdy = (tx / tl) * Math.sin(a) + (ty / tl) * Math.cos(a);
        const bl = len * (0.22 + rand() * 0.22);
        const bw = wd * (0.45 + rand() * 0.15);
        const bcx = px + bdx * bl * 0.5 + (rand() - 0.5) * bl * 0.3;
        const bcy = py + bdy * bl * 0.5 + (rand() - 0.5) * bl * 0.3;
        vessels.push([px, py, bcx, bcy, px + bdx * bl, py + bdy * bl, bw, bw * 0.35]);
        if (rand() < 0.5) {
          const c2 = rand() < 0.5 ? 1 : -1;
          const a2 = c2 * (0.5 + rand() * 0.5);
          const ddx = bdx * Math.cos(a2) - bdy * Math.sin(a2), ddy = bdx * Math.sin(a2) + bdy * Math.cos(a2);
          const l2 = bl * 0.5;
          const sx = px + bdx * bl * 0.6, sy = py + bdy * bl * 0.6;
          vessels.push([sx, sy, sx + ddx * l2 * 0.5, sy + ddy * l2 * 0.5, sx + ddx * l2, sy + ddy * l2, bw * 0.55, bw * 0.25]);
        }
      }
    };
    for (const [bi, b] of bones.entries()) {
      if (bi === 2) continue; // the strip between fingers 2 and 3 is too narrow to matter
      along(b, 70 + rand() * 40, (x, y, dx, dy, f) => {
        if (f < 0.06 || f > 0.94) return;
        const sides = bi < 2 || bi === 3 ? [1] : [1, -1];
        for (const sd of sides) {
          let px = -dy * sd, py = dx * sd;
          if ((bi < 2 || bi === 3) && py < 0) { px = -px; py = -py; } // into the wing, toward the trailing edge
          const len = (bi < 2 ? 210 : 170) * (0.7 + rand() * 0.6);
          trunk(x + px * 9, y + py * 9, px, py, len, bi < 2 ? 3.2 : 2.6);
        }
      });
    }
    // the marginal vein along the trailing edge, back to the ankle
    for (let u = 0.02; u < 0.77; u += 0.012) {
      vessels.push([X(u), Y(0.93 + Math.sin(u * 40) * 0.006), X(u + 0.006), Y(0.93), X(u + 0.012), Y(0.93 + Math.sin((u + 0.012) * 40) * 0.006), 3.4, 3.4]);
    }
    const wrinkles = [];
    // tension lines fanning in from every finger tip and the ankle
    for (const t of tips) {
      const bx = X(wrist[0]) - X(t[0]), by = Y(wrist[1]) - Y(t[1]);
      const bl = Math.hypot(bx, by) || 1;
      for (let i = 0; i < 30; i++) {
        const a = Math.atan2(by, bx) + (rand() - 0.5) * 1.5;
        const l = 30 + rand() * 110;
        const s0 = 8 + rand() * 30;
        wrinkles.push([X(t[0]) + Math.cos(a) * s0, Y(t[1]) + Math.sin(a) * s0, Math.cos(a), Math.sin(a), l, rand() < 0.5 ? 1 : -1, 0.8 + rand() * 0.7, (rand() - 0.5) * 0.5]);
      }
    }
    // and along the fingers, where the membrane gathers against the bone
    for (const b of bones.slice(3)) {
      for (let i = 0; i < 16; i++) {
        const seg = Math.floor(rand() * (b.pts.length - 1));
        const p0 = b.pts[seg], p1 = b.pts[seg + 1];
        const dx = X(p1[0]) - X(p0[0]), dy = Y(p1[1]) - Y(p0[1]);
        const L = Math.hypot(dx, dy);
        const off = (rand() < 0.5 ? 1 : -1) * (10 + rand() * 44);
        const f0 = rand() * 0.6, f1 = f0 + 0.2 + rand() * 0.3;
        wrinkles.push([X(p0[0]) + dx * f0 + (-dy / L) * off, Y(p0[1]) + dy * f0 + (dx / L) * off, dx / L, dy / L, L * (f1 - f0), rand() < 0.5 ? 1 : -1, 0.7 + rand() * 0.6, (rand() - 0.5) * 0.3]);
      }
    }
    // fine leather grain everywhere
    for (let i = 0; i < 700; i++) {
      const a = rand() * Math.PI;
      wrinkles.push([rand() * w, rand() * h, Math.cos(a), Math.sin(a), 6 + rand() * 14, rand() < 0.5 ? 1 : -1, 0.5 + rand() * 0.5, (rand() - 0.5) * 0.6]);
    }
    const vessel = (x0, y0, cx, cy, x1, y1, w0, w1, draw) => {
      // drawn in three pieces so the vessel thins along its length
      for (let k = 0; k < 3; k++) {
        const f0 = k / 3, f1 = (k + 1) / 3;
        const q = (f) => [(1 - f) * (1 - f) * x0 + 2 * (1 - f) * f * cx + f * f * x1, (1 - f) * (1 - f) * y0 + 2 * (1 - f) * f * cy + f * f * y1];
        const [ax, ay] = q(f0), [bx, by] = q(f1), [mx, my] = q((f0 + f1) / 2);
        draw(ax, ay, 2 * mx - (ax + bx) / 2, 2 * my - (ay + by) / 2, bx, by, w0 + (w1 - w0) * (f0 + f1) / 2);
      }
    };
    const scallopPath = (ctx) => {
      const tt = [0, 0.49, 0.78, 1.0], depth = [0.05, 0.085, 0.08];
      ctx.beginPath();
      for (let seg = 0; seg < 3; seg++) {
        for (let i = 0; i <= 24; i++) {
          const f = i / 24;
          const u = tt[seg] + (tt[seg + 1] - tt[seg]) * f;
          const y = Y(1 - depth[seg] * Math.sin(f * Math.PI));
          if (seg === 0 && i === 0) ctx.moveTo(X(u), y); else ctx.lineTo(X(u), y);
        }
      }
    };

    // ---------------- colour
    {
      const ctx = A;
      const base = ctx.createLinearGradient(0, 0, w, 0);
      base.addColorStop(0, '#4a3b33');
      base.addColorStop(0.5, '#42342d');
      base.addColorStop(1, '#3a2d27');
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, w, h);
      // the panels between the bones are the thinnest skin: warmer, lighter
      for (const [px, py, r] of panels) blob(ctx, X(px), Y(py), r * w, 'rgba(150,112,86,0.40)', 'rgba(150,112,86,0)');
      // leather: soft mottling, warm and dark
      for (let i = 0; i < 260; i++) {
        const r = 10 + rand() * 60;
        const warm = rand() < 0.55;
        blob(ctx, rand() * w, rand() * h, r,
          warm ? `rgba(${120 + rand() * 50 | 0},${84 + rand() * 28 | 0},${60 + rand() * 22 | 0},${0.06 + rand() * 0.1})` : `rgba(14,9,7,${0.07 + rand() * 0.12})`,
          'rgba(0,0,0,0)');
      }
      // the grain of the skin
      for (let i = 0; i < 9000; i++) {
        ctx.fillStyle = rand() < 0.5 ? `rgba(172,138,114,${0.05 + rand() * 0.09})` : `rgba(8,6,5,${0.06 + rand() * 0.1})`;
        ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 2, 1 + rand() * 1.5);
      }
      // the tension wrinkles: paired light and dark hairlines read as folds
      ctx.lineCap = 'round';
      for (const [x, y, dx, dy, l, sgn, k, bow] of wrinkles) {
        crease(ctx, x, y, dx, dy, l, bow, 1.2, `rgba(184,150,126,${0.05 * k * (sgn > 0 ? 1.4 : 0.8)})`, 1.1 * k);
        crease(ctx, x, y, dx, dy, l, bow, -1.2, `rgba(10,6,5,${0.07 * k * (sgn > 0 ? 0.8 : 1.4)})`, 1.1 * k);
      }
      // the blood vessels: dark red-brown under the skin, softened by it (a
      // wide faint pass under a narrower one), with the skin over each
      // catching a thread of light
      for (const [x0, y0, cx, cy, x1, y1, w0, w1] of vessels) {
        vessel(x0, y0, cx, cy, x1, y1, w0, w1, (ax, ay, qx, qy, bx, by, wd) => {
          ctx.strokeStyle = 'rgba(70,28,20,0.10)'; ctx.lineWidth = wd * 3.4;
          ctx.beginPath(); ctx.moveTo(ax, ay); ctx.quadraticCurveTo(qx, qy, bx, by); ctx.stroke();
          ctx.strokeStyle = 'rgba(70,28,20,0.16)'; ctx.lineWidth = wd * 1.9;
          ctx.beginPath(); ctx.moveTo(ax, ay); ctx.quadraticCurveTo(qx, qy, bx, by); ctx.stroke();
          ctx.strokeStyle = `rgba(74,26,18,${Math.min(0.16 + wd * 0.06, 0.4)})`; ctx.lineWidth = wd;
          ctx.beginPath(); ctx.moveTo(ax, ay); ctx.quadraticCurveTo(qx, qy, bx, by); ctx.stroke();
          ctx.strokeStyle = 'rgba(200,160,136,0.08)'; ctx.lineWidth = wd * 0.6;
          ctx.beginPath(); ctx.moveTo(ax, ay - 1.4); ctx.quadraticCurveTo(qx, qy - 1.4, bx, by - 1.4); ctx.stroke();
        });
      }
      // the bones: skin stretched over bone is lighter and furred along the
      // arm, with a shadow under every ridge and a thread of light on top
      for (const b of bones) {
        strokePoly(ctx, b, 'rgba(6,4,3,0.6)', 2.0, 2.5);
        strokePoly(ctx, b, 'rgba(98,78,64,0.96)', 1.0);
        strokePoly(ctx, b, 'rgba(140,114,96,0.75)', 0.55, -0.8);
        strokePoly(ctx, b, 'rgba(200,170,146,0.35)', 0.18, -1.6);
        strokePoly(ctx, b, 'rgba(14,8,6,0.75)', 0.28, 1.6);
      }
      // knuckles: a swelling at every joint
      for (const b of bones.slice(2)) {
        for (let i = 1; i < b.pts.length - 1; i++) {
          const f = (i) / (b.pts.length - 1);
          const r = (b.w0 + (b.w1 - b.w0) * f) * 0.9;
          blob(ctx, X(b.pts[i][0]), Y(b.pts[i][1]), r * 1.6, 'rgba(130,104,86,0.9)', 'rgba(130,104,86,0)');
        }
      }
      blob(ctx, X(0.30), Y(0.035), 24, 'rgba(120,96,80,0.95)', 'rgba(120,96,80,0)'); // the elbow
      blob(ctx, X(0.56), Y(0.045), 22, 'rgba(120,96,80,0.95)', 'rgba(120,96,80,0)'); // the wrist
      // fur runs out onto the membrane from the flank and along the arm
      for (let i = 0; i < 1400; i++) {
        const onArm = rand() < 0.35;
        const x = onArm ? rand() * X(0.56) : rand() * X(0.17);
        const y = onArm ? Y(0.0) + rand() * Y(0.075) : Y(0.06) + rand() * Y(0.9);
        const fade = onArm ? 1 - y / Y(0.075) : 1 - x / X(0.17);
        if (fade <= 0) continue;
        const a = 0.05 + (rand() - 0.5) * 0.7;
        const l = 8 + rand() * 16;
        ctx.strokeStyle = rand() < 0.6 ? `rgba(122,94,72,${0.5 * fade})` : `rgba(20,12,9,${0.5 * fade})`;
        ctx.lineWidth = 1 + rand() * 1.2;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
      }
      // the thumb: a hooked claw off the wrist, up over the leading edge
      ctx.fillStyle = '#1a1310';
      ctx.beginPath();
      ctx.moveTo(X(0.553), Y(0.05));
      ctx.quadraticCurveTo(X(0.575), Y(-0.01), X(0.607), Y(0.0));
      ctx.quadraticCurveTo(X(0.586), Y(0.035), X(0.58), Y(0.07));
      ctx.closePath();
      ctx.fill();
      // the trailing edge: a thickened rim (the tendon) just inside it, then
      // the scallops between the finger tips carved out. Shallow: a Pteropus
      // wing is a smooth broad sail, nothing like a microbat's saw.
      ctx.save();
      scallopPath(ctx); ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(140,110,90,0.6)'; ctx.stroke();
      ctx.restore();
      ctx.globalCompositeOperation = 'destination-out';
      scallopPath(ctx);
      ctx.lineTo(w + 2, h + 2); ctx.lineTo(-2, h + 2); ctx.closePath();
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      ctx.save();
      scallopPath(ctx); ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(10,7,6,0.85)'; ctx.stroke();
      ctx.restore();
    }
    // ---------------- height
    {
      const ctx = Hh;
      // the membrane sags between the bones
      for (const [px, py, r] of panels) blob(ctx, X(px), Y(py), r * w * 1.15, 'rgba(0,0,0,0.42)', 'rgba(0,0,0,0)');
      for (let i = 0; i < 160; i++) {
        const r = 10 + rand() * 55;
        blob(ctx, rand() * w, rand() * h, r, rand() < 0.5 ? `rgba(255,255,255,${0.03 + rand() * 0.06})` : `rgba(0,0,0,${0.03 + rand() * 0.06})`, 'rgba(0,0,0,0)');
      }
      ctx.lineCap = 'round';
      for (const [x, y, dx, dy, l, sgn, k, bow] of wrinkles) {
        crease(ctx, x, y, dx, dy, l, bow, 1.2, `rgba(255,255,255,${0.18 * k})`, 1.3 * k);
        crease(ctx, x, y, dx, dy, l, bow, -1.2, `rgba(0,0,0,${0.18 * k})`, 1.3 * k);
      }
      for (const [x0, y0, cx, cy, x1, y1, w0, w1] of vessels) {
        vessel(x0, y0, cx, cy, x1, y1, w0, w1, (ax, ay, qx, qy, bx, by, wd) => {
          ctx.strokeStyle = 'rgba(255,255,255,0.10)'; ctx.lineWidth = wd * 2.2;
          ctx.beginPath(); ctx.moveTo(ax, ay); ctx.quadraticCurveTo(qx, qy, bx, by); ctx.stroke();
          ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = wd * 0.9;
          ctx.beginPath(); ctx.moveTo(ax, ay); ctx.quadraticCurveTo(qx, qy, bx, by); ctx.stroke();
        });
      }
      // the bones stand proud: a rounded ridge built from softer to sharper
      for (const b of bones) {
        strokePoly(ctx, b, 'rgba(255,255,255,0.22)', 2.4);
        strokePoly(ctx, b, 'rgba(255,255,255,0.32)', 1.7);
        strokePoly(ctx, b, 'rgba(255,255,255,0.48)', 1.1);
        strokePoly(ctx, b, 'rgba(255,255,255,0.7)', 0.55);
      }
      for (const b of bones.slice(2)) {
        for (let i = 1; i < b.pts.length - 1; i++) {
          const f = i / (b.pts.length - 1);
          blob(ctx, X(b.pts[i][0]), Y(b.pts[i][1]), (b.w0 + (b.w1 - b.w0) * f) * 1.6, 'rgba(255,255,255,0.6)', 'rgba(255,255,255,0)');
        }
      }
      blob(ctx, X(0.30), Y(0.035), 30, 'rgba(255,255,255,0.7)', 'rgba(255,255,255,0)');
      blob(ctx, X(0.56), Y(0.045), 28, 'rgba(255,255,255,0.7)', 'rgba(255,255,255,0)');
      ctx.save();
      scallopPath(ctx); ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.stroke();
      ctx.restore();
    }
    // ---------------- roughness: bone shinier, panels a shade glossier
    // than the base, fur matte
    {
      const ctx = R;
      for (const [px, py, r] of panels) blob(ctx, X(px), Y(py), r * w, 'rgba(104,104,104,0.6)', 'rgba(104,104,104,0)');
      for (const b of bones) strokePoly(ctx, b, 'rgba(70,70,70,0.9)', 1.3);
      const furG = ctx.createLinearGradient(0, 0, X(0.17), 0);
      furG.addColorStop(0, 'rgba(225,225,225,0.9)'); furG.addColorStop(1, 'rgba(225,225,225,0)');
      ctx.fillStyle = furG; ctx.fillRect(0, 0, X(0.17), h);
      const armG = ctx.createLinearGradient(0, 0, 0, Y(0.075));
      armG.addColorStop(0, 'rgba(220,220,220,0.8)'); armG.addColorStop(1, 'rgba(220,220,220,0)');
      ctx.fillStyle = armG; ctx.fillRect(0, 0, X(0.56), Y(0.075));
    }
  };
  cell(A, UV.wing, wing);

  // --------------------------------------------------------------- the fur
  // u runs rump (0) → nose (1), v runs belly (0) → spine (1): the body
  // unrolled, the ridge of the back along the top edge. The one mantle band
  // goes right round the neck; the one eye lands on both cheeks.
  cell(A, UV.fur, (w, h) => {
    const ctx = A;
    const X = (u) => u * w, Y = (v) => v * h;
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#2c1f17');   // the spine
    g.addColorStop(0.5, '#30231a'); // the flanks
    g.addColorStop(1, '#3c2c20');   // the belly, a shade paler and grizzled
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // the pelt: long strokes lying back down the body in loose locks, pale
    // tips catching on the belly and along the spine
    ctx.lineCap = 'round';
    for (let i = 0; i < 9000; i++) {
      const x = rand() * w * 0.74, y = rand() * h;
      const len = (0.014 + rand() * 0.04) * w;
      const belly = y / h;
      const lock = Math.sin(x * 0.05 + y * 0.03) * 0.25; // the fur parts into locks
      ctx.strokeStyle = rand() < 0.34 + belly * 0.25
        ? `rgba(132,102,76,${0.05 + rand() * 0.14})`
        : `rgba(12,8,6,${0.06 + rand() * 0.18})`;
      ctx.lineWidth = 1 + rand() * 1.8;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x - len * 0.5, y + (rand() - 0.5 + lock) * 8, x - len, y + (rand() - 0.5 + lock) * 14);
      ctx.stroke();
    }
    // the mantle: russet gold right round the neck and shoulders, richest
    // on the nape, tawnier under the throat, with soft edges into the dark
    const mantle = ctx.createLinearGradient(X(0.44), 0, X(0.74), 0);
    mantle.addColorStop(0, 'rgba(204,140,60,0)');
    mantle.addColorStop(0.18, 'rgba(204,140,60,0.92)');
    mantle.addColorStop(0.72, 'rgba(196,132,58,0.9)');
    mantle.addColorStop(1, 'rgba(180,120,54,0)');
    ctx.fillStyle = mantle;
    ctx.fillRect(X(0.44), 0, X(0.30), h);
    const nape = ctx.createLinearGradient(0, 0, 0, h);
    nape.addColorStop(0, 'rgba(236,196,120,0.55)');
    nape.addColorStop(0.45, 'rgba(236,196,120,0.10)');
    nape.addColorStop(1, 'rgba(120,80,40,0.30)');
    ctx.fillStyle = nape;
    ctx.fillRect(X(0.47), 0, X(0.24), h);
    for (let i = 0; i < 2600; i++) {
      const x = X(0.45 + rand() * 0.28), y = rand() * h;
      const len = (0.012 + rand() * 0.03) * w;
      ctx.strokeStyle = rand() < 0.55
        ? `rgba(248,216,142,${0.10 + rand() * 0.22})`
        : `rgba(118,68,26,${0.08 + rand() * 0.18})`;
      ctx.lineWidth = 1 + rand() * 1.4;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - len, y + (rand() - 0.5) * 12);
      ctx.stroke();
    }
    // and a warm wash up over the crown of the head, fading down the face
    const crown = ctx.createLinearGradient(X(0.72), 0, X(0.86), 0);
    crown.addColorStop(0, 'rgba(190,130,60,0.45)');
    crown.addColorStop(1, 'rgba(190,130,60,0)');
    ctx.fillStyle = crown;
    ctx.fillRect(X(0.72), 0, X(0.14), h * 0.55);
    // the head: dark, the fur shortening and darkening down the muzzle to a
    // leathery black nose
    const face = ctx.createLinearGradient(X(0.80), 0, X(1.0), 0);
    face.addColorStop(0, 'rgba(38,27,20,0)');
    face.addColorStop(0.5, 'rgba(34,24,18,0.75)');
    face.addColorStop(1, 'rgba(24,17,14,0.98)');
    ctx.fillStyle = face;
    ctx.fillRect(X(0.80), 0, X(0.20), h);
    for (let i = 0; i < 1800; i++) {
      const x = X(0.74 + rand() * 0.24), y = rand() * h;
      const len = (0.006 + rand() * 0.014) * w;
      ctx.strokeStyle = rand() < 0.4 ? `rgba(110,84,64,${0.05 + rand() * 0.1})` : `rgba(10,7,6,${0.08 + rand() * 0.14})`;
      ctx.lineWidth = 1 + rand();
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - len, y + (rand() - 0.5) * 6); ctx.stroke();
    }
    const chin = ctx.createLinearGradient(0, Y(0.7), 0, h);
    chin.addColorStop(0, 'rgba(90,70,55,0)');
    chin.addColorStop(1, 'rgba(90,70,55,0.35)');
    ctx.fillStyle = chin;
    ctx.fillRect(X(0.84), Y(0.7), X(0.13), h * 0.3);
    // the eye: big, round, dark and glossy, set high on the cheek. v mirrors
    // around the ring, so this one lands on both sides.
    const ex = X(0.815), ey = Y(0.40), rx = 0.023 * w, ry = 0.070 * h;
    ctx.fillStyle = 'rgba(16,10,8,0.7)';
    ctx.beginPath(); ctx.ellipse(ex, ey, rx * 1.5, ry * 1.4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#5a3a22';
    ctx.beginPath(); ctx.ellipse(ex, ey, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0a0706';
    ctx.beginPath(); ctx.ellipse(ex, ey, rx * 0.74, ry * 0.74, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(245,232,214,0.95)';
    ctx.beginPath(); ctx.ellipse(ex - rx * 0.28, ey - ry * 0.32, rx * 0.3, ry * 0.3, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(200,170,140,0.35)';
    ctx.beginPath(); ctx.ellipse(ex + rx * 0.3, ey + ry * 0.35, rx * 0.16, ry * 0.16, 0, 0, Math.PI * 2); ctx.fill();
    // the mouth line down the side of the muzzle, and the nostrils
    ctx.strokeStyle = 'rgba(10,7,6,0.8)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(X(0.905), Y(0.66));
    ctx.quadraticCurveTo(X(0.95), Y(0.70), X(0.985), Y(0.64));
    ctx.stroke();
    ctx.fillStyle = 'rgba(8,6,5,0.9)';
    for (const s of [1, -1]) {
      ctx.beginPath();
      ctx.ellipse(X(0.982), Y(0.5 + s * 0.08), 4, 8, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    const rump = ctx.createLinearGradient(0, 0, X(0.08), 0);
    rump.addColorStop(0, 'rgba(18,12,9,0.8)');
    rump.addColorStop(1, 'rgba(18,12,9,0)');
    ctx.fillStyle = rump;
    ctx.fillRect(0, 0, X(0.08), h);
  });
  // fur is matte, and its relief is a soft grain of hair
  cell(R, UV.fur, (w, h) => { R.fillStyle = '#e0e0e0'; R.fillRect(0, 0, w, h); });
  cell(Hh, UV.fur, (w, h) => {
    Hh.lineCap = 'round';
    for (let i = 0; i < 6000; i++) {
      const x = rand() * w, y = rand() * h;
      const len = (0.012 + rand() * 0.03) * w;
      Hh.strokeStyle = rand() < 0.5 ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.12)';
      Hh.lineWidth = 1 + rand() * 1.5;
      Hh.beginPath(); Hh.moveTo(x, y); Hh.lineTo(x - len, y + (rand() - 0.5) * 12); Hh.stroke();
    }
  });

  // --------------------------------------------------------------- the ear
  // Small, rounded-pointed, dark, a little translucent toward the rim.
  const leafPath = (w, h) => {
    const X = (u) => u * w, Y = (v) => v * h;
    const leaf = new Path2D();
    leaf.moveTo(X(0.5), Y(0.06));
    leaf.quadraticCurveTo(X(0.90), Y(0.32), X(0.84), Y(0.74));
    leaf.quadraticCurveTo(X(0.80), Y(0.94), X(0.66), Y(0.97));
    leaf.lineTo(X(0.30), Y(0.97));
    leaf.quadraticCurveTo(X(0.14), Y(0.80), X(0.18), Y(0.48));
    leaf.quadraticCurveTo(X(0.26), Y(0.20), X(0.5), Y(0.06));
    leaf.closePath();
    return leaf;
  };
  cell(A, UV.ear, (w, h) => {
    const ctx = A;
    const X = (u) => u * w, Y = (v) => v * h;
    const leaf = leafPath(w, h);
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#3a2c26');
    g.addColorStop(1, '#2a1e18');
    ctx.fillStyle = g;
    ctx.fill(leaf);
    ctx.save();
    ctx.clip(leaf);
    blob(ctx, X(0.5), Y(0.62), w * 0.34, 'rgba(110,74,62,0.5)', 'rgba(110,74,62,0)');
    // the ear's own veins
    ctx.strokeStyle = 'rgba(60,24,18,0.4)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 7; i++) {
      ctx.beginPath();
      ctx.moveTo(X(0.5), Y(0.95));
      ctx.quadraticCurveTo(X(0.3 + i * 0.07), Y(0.6), X(0.28 + i * 0.075), Y(0.2 + (i % 2) * 0.1));
      ctx.stroke();
    }
    for (let i = 0; i < 300; i++) {
      ctx.fillStyle = rand() < 0.5 ? 'rgba(120,90,76,0.12)' : 'rgba(8,6,5,0.16)';
      ctx.fillRect(rand() * w, rand() * h, 2, 2);
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(14,9,7,0.9)';
    ctx.lineWidth = 3;
    ctx.stroke(leaf);
  });
  cell(Hh, UV.ear, (w, h) => {
    const leaf = leafPath(w, h);
    Hh.save(); Hh.clip(leaf);
    blob(Hh, w * 0.5, h * 0.62, w * 0.36, 'rgba(0,0,0,0.35)', 'rgba(0,0,0,0)'); // the concha cups in
    Hh.restore();
    Hh.strokeStyle = 'rgba(255,255,255,0.5)'; Hh.lineWidth = 5; Hh.stroke(leaf); // the rolled rim
  });
  cell(R, UV.ear, (w, h) => { R.fillStyle = '#8a8a8a'; R.fillRect(0, 0, w, h); });

  // -------------------------------------------------------------- the foot
  // Ankle at the top, five hooked toes at the bottom.
  cell(A, UV.foot, (w, h) => {
    const ctx = A;
    const X = (u) => u * w, Y = (v) => v * h;
    ctx.fillStyle = '#231b18';
    ctx.beginPath();
    ctx.moveTo(X(0.38), Y(0.02));
    ctx.lineTo(X(0.62), Y(0.02));
    ctx.lineTo(X(0.72), Y(0.42));
    ctx.lineTo(X(0.28), Y(0.42));
    ctx.closePath();
    ctx.fill();
    ctx.lineCap = 'round';
    for (let i = 0; i < 5; i++) {
      const u = 0.18 + i * 0.16;
      ctx.strokeStyle = '#1c1512';
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.moveTo(X(0.5 + (u - 0.5) * 0.5), Y(0.40));
      ctx.quadraticCurveTo(X(u), Y(0.72), X(u + (u - 0.5) * 0.15), Y(0.86));
      ctx.stroke();
      ctx.strokeStyle = 'rgba(70,56,48,0.5)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(X(0.5 + (u - 0.5) * 0.5) - 2, Y(0.40));
      ctx.quadraticCurveTo(X(u) - 2, Y(0.72), X(u + (u - 0.5) * 0.15) - 2, Y(0.84));
      ctx.stroke();
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#0c0908';
      ctx.beginPath();
      ctx.moveTo(X(u + (u - 0.5) * 0.15), Y(0.86));
      ctx.quadraticCurveTo(X(u + (u - 0.5) * 0.25), Y(0.97), X(u - (u - 0.5) * 0.1), Y(0.99));
      ctx.stroke();
    }
  });
  cell(R, UV.foot, (w, h) => { R.fillStyle = '#8c8c8c'; R.fillRect(0, 0, w, h); });

  // -------------------------------------------------------------- the skin
  cell(A, UV.skin, (w, h) => {
    A.fillStyle = '#2b2320';
    A.fillRect(0, 0, w, h);
    for (let i = 0; i < 1400; i++) {
      A.fillStyle = rand() < 0.5 ? 'rgba(90,74,64,0.10)' : 'rgba(10,8,7,0.16)';
      A.fillRect(rand() * w, rand() * h, 2 + rand() * 4, 2 + rand() * 3);
    }
  });

  const wrap = (canvas, srgb) => {
    const t = new THREE.CanvasTexture(canvas);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.anisotropy = 4;
    return t;
  };
  return {
    map: wrap(cA, true),
    normalMap: wrap(heightToNormal(cH, W, H, 10), false),
    roughnessMap: wrap(cR, false),
  };
}

// ------------------------------------------------------------------ parts
// Every part is merged, so every part needs the same attribute set: a uv in
// some atlas rect and aWing = (membrane weight, chord). Weight 0 is a part
// the beat and the shroud never touch, which is everything but the membrane.
const SKIN = uvIn(UV.skin, 0.5, 0.5);
function plain(geo) {
  const n = geo.attributes.position.count;
  const uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { uv[i * 2] = SKIN[0]; uv[i * 2 + 1] = SKIN[1]; }
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('aWing', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
  return geo.toNonIndexed();
}

function gridIndex(ns, nc) {
  const idx = [];
  const row = nc + 1;
  for (let i = 0; i < ns; i++) {
    for (let k = 0; k < nc; k++) {
      const a = i * row + k, b = (i + 1) * row + k;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  return idx;
}

function finish(pos, uv, wing, idx) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aWing', new THREE.Float32BufferAttribute(wing, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g.toNonIndexed();
}

// The membrane: a card cut to the planform, gridded finely enough that the
// beat can billow it and the shroud can wrap it round the body without
// creasing. s runs shoulder → tip, c leading edge → trailing edge.
function wingCard(side) {
  const ns = 16, nc = 8;
  const pos = [], uv = [], wing = [];
  for (let i = 0; i <= ns; i++) {
    const s = i / ns;
    const xa = X0 + (FOX_SPAN - X0) * s;
    const zl = zLead(s), zt = zTrail(s);
    for (let k = 0; k <= nc; k++) {
      const c = k / nc;
      const z = zl + (zt - zl) * c;
      // the root rides a little up the flank; a shallow resting camber
      const y = 0.010 * (1 - s) + Math.sin(c * Math.PI) * 0.003 * (0.3 + 0.7 * s);
      pos.push(side * xa, y, z);
      uv.push(...uvIn(UV.wing, s, 1 - c));
      wing.push(1, c);
    }
  }
  return finish(pos, uv, wing, gridIndex(ns, nc));
}

// A small card from four corners (the ears, the feet).
function patch(corners, ns, nc, rect, warp, uvFn) {
  const pos = [], uv = [], wing = [];
  const [c00, c10, c11, c01] = corners;
  const v = new THREE.Vector3(), u2 = new THREE.Vector3();
  for (let i = 0; i <= ns; i++) {
    const s = i / ns;
    for (let k = 0; k <= nc; k++) {
      const c = k / nc;
      v.copy(c00).lerp(c10, s).lerp(u2.copy(c01).lerp(c11, s), c);
      if (warp) warp(v, s, c);
      pos.push(v.x, v.y, v.z);
      uv.push(...uvIn(rect, ...uvFn(s, c)));
      wing.push(0, 0);
    }
  }
  return finish(pos, uv, wing, gridIndex(ns, nc));
}

// Loft elliptical rings along z into the body. Stations are [z, halfWidth,
// halfHeight, yCentre]; u runs nose-ward along the fur cell by z-fraction
// and v runs belly (0) → spine (1) and back down, so the one painted eye
// lands on both cheeks and the mantle goes right round the neck.
function loft(stations, ring) {
  const pos = [], uv = [], idx = [], rows = [];
  const z0 = stations[0][0];
  const zn = stations[stations.length - 1][0];
  for (const [z, w, h, y] of stations) {
    const row = [];
    for (let k = 0; k <= ring; k++) {
      const a = (k / ring) * Math.PI * 2 - Math.PI / 2; // start at the belly
      row.push(pos.length / 3);
      pos.push(Math.cos(a) * w, y + Math.sin(a) * h, z);
      uv.push(...uvIn(UV.fur, (z - z0) / (zn - z0), 1 - Math.abs(((k / ring) * 2) % 2 - 1)));
    }
    rows.push(row);
  }
  for (let i = 0; i < rows.length - 1; i++) {
    for (let k = 0; k < ring; k++) {
      idx.push(rows[i][k], rows[i + 1][k], rows[i][k + 1]);
      idx.push(rows[i][k + 1], rows[i + 1][k], rows[i + 1][k + 1]);
    }
  }
  // Cap both ends. An open loft shows you the inside of the tube through the
  // end rings, and the two places you look straight at a fox are its nose
  // and, hanging, its rump. Each cap is a fan to a point pushed a little
  // past the ring, so the nose ends in a blunt leathery dome and the tail
  // nub in a rounded stump rather than a hole.
  const cap = (row, station, dz, u, flip) => {
    const c = pos.length / 3;
    pos.push(0, station[3], station[0] + dz);
    uv.push(...uvIn(UV.fur, u, 0.5));
    for (let k = 0; k < ring; k++) {
      if (flip) idx.push(c, row[k + 1], row[k]);
      else idx.push(c, row[k], row[k + 1]);
    }
  };
  cap(rows[0], stations[0], -0.005, 0, true);
  cap(rows[rows.length - 1], stations[stations.length - 1], 0.006, 1, false);
  const n = pos.length / 3;
  return finish(pos, uv, new Array(n * 2).fill(0), idx);
}

// ------------------------------------------------------------- the stations
// z runs rump (−) → nose (+); the wings leave the flanks at the shoulders.
const BODY = [
  [-0.135, 0.008, 0.008, -0.006], // the rump: a nub, no tail
  [-0.115, 0.024, 0.026, -0.006],
  [-0.090, 0.036, 0.038, -0.005], // hips
  [-0.055, 0.044, 0.046, -0.004], // belly
  [-0.015, 0.047, 0.049, -0.003], // chest
  [0.020, 0.043, 0.046, 0.000],   // shoulders, where the arms hinge
  [0.048, 0.031, 0.034, 0.004],   // the neck, thick under the mantle
  [0.072, 0.036, 0.037, 0.007],   // the skull, broad
  [0.095, 0.030, 0.030, 0.005],   // the cheeks, where the eyes sit
  [0.115, 0.021, 0.019, 0.001],   // a long muzzle
  [0.135, 0.014, 0.012, -0.003],
  [0.150, 0.009, 0.008, -0.005],  // the nose
];
const HIP = [0.022, -0.012, -0.095];
const KNEE = [0.036, -0.004, -0.130];
const ANKLE = [0.026, 0.004, -0.168];

export function buildFlyingFoxKit(count, rand) {
  const parts = [];

  for (const side of [1, -1]) parts.push(wingCard(side));
  parts.push(loft(BODY, 16));

  for (const side of [1, -1]) {
    // the ear: a small pointed leaf off the side of the skull, tipped back
    const bx = 0.020 * side, by = 0.026, bz = 0.074;
    parts.push(patch([
      new THREE.Vector3(bx - 0.004 * side, by, bz - 0.008),
      new THREE.Vector3(bx + 0.006 * side, by + 0.026, bz - 0.012),
      new THREE.Vector3(bx + 0.010 * side, by + 0.024, bz - 0.002),
      new THREE.Vector3(bx + 0.006 * side, by, bz + 0.004),
    ], 2, 2, UV.ear, (v, s, c) => {
      const cup = Math.sin(s * Math.PI) * Math.sin(c * Math.PI);
      v.x -= cup * 0.002 * side;
    }, (s, c) => [1 - c, s]));

    // the legs, out and back from the hips, bent at the knee
    parts.push(plain(tube(
      HIP[0] * side, HIP[1], HIP[2], KNEE[0] * side, KNEE[1], KNEE[2], 0.0075, 0.0055, 5
    )));
    parts.push(plain(tube(
      KNEE[0] * side, KNEE[1], KNEE[2], ANKLE[0] * side, ANKLE[1], ANKLE[2], 0.0055, 0.0038, 5
    )));

    // the foot: crossed cards carrying five painted hooked claws
    const a = new THREE.Vector3(ANKLE[0] * side, ANKLE[1], ANKLE[2]);
    const fw = 0.013, fl = 0.028;
    for (const axis of [0, 1]) {
      const ex = axis === 0 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
      const corners = [
        a.clone().addScaledVector(ex, -fw),
        a.clone().addScaledVector(ex, -fw * 0.8).add(new THREE.Vector3(0, 0, -fl)),
        a.clone().addScaledVector(ex, fw * 0.8).add(new THREE.Vector3(0, 0, -fl)),
        a.clone().addScaledVector(ex, fw),
      ];
      // c runs from the free end (c = 0) to the ankle (c = 1); the foot cell
      // paints the ankle at v = 1 and the hooked toes at v = 0, so v = c: the
      // toes sit at the far end, where the claws close on the twig
      parts.push(patch([corners[1], corners[2], corners[3], corners[0]], 1, 1, UV.foot, null,
        (s, c) => [s, c]));
    }
  }

  const geo = mergeGeometries(parts);

  // per-instance: the beat phase (integrated by the brain), its amplitude,
  // and the shroud, all eased on the CPU
  const beats = new Float32Array(count), flaps = new Float32Array(count),
    folds = new Float32Array(count);
  for (let i = 0; i < count; i++) { beats[i] = rand() * Math.PI * 2; folds[i] = 1; }
  const beatAttr = new THREE.InstancedBufferAttribute(beats, 1);
  const flapAttr = new THREE.InstancedBufferAttribute(flaps, 1);
  const foldAttr = new THREE.InstancedBufferAttribute(folds, 1);
  for (const a of [beatAttr, flapAttr, foldAttr]) a.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aBeat', beatAttr);
  geo.setAttribute('aFlap', flapAttr);
  geo.setAttribute('aFold', foldAttr);

  const skins = foxTextures();
  const mat = new THREE.MeshStandardMaterial({
    map: skins.map,
    normalMap: skins.normalMap,          // bone ridges, sag and creases
    normalScale: new THREE.Vector2(1, 1),
    roughnessMap: skins.roughnessMap,    // skin over bone shinier, fur matte
    roughness: 1,
    metalness: 0,
    side: THREE.DoubleSide, // the membrane, the ears and the feet are cards
    alphaTest: 0.5,         // clip the scallops, the ear leaf and the toes out
  });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = `
      attribute float aBeat;
      attribute float aFlap;
      attribute float aFold;
      attribute vec2 aWing; // x: membrane weight, y: chord, leading (0) → trailing (1)
      varying float vThin;
      vec3 ffPos;
    ` + shader.vertexShader.replace(
      '#include <beginnormal_vertex>',
      `#include <beginnormal_vertex>
      {
        vec3 p = position;
        vec3 n = objectNormal;
        if (aWing.x > 0.5) {
          float ch = aWing.y;
          float sx = position.x < 0.0 ? -1.0 : 1.0;
          float ax = abs(position.x);
          float s = clamp((ax - ${X0.toFixed(3)}) / ${(FOX_SPAN - X0).toFixed(3)}, 0.0, 1.0);
          // ---- on the wing: the rowing beat. The hand lags the arm, the
          // wing sweeps forward on the downstroke and the membrane bellies
          // up under the air it is pushing; the leading edge dips (pronates)
          // as it goes down. Gliding, the wing holds a shallow dihedral with
          // the tips curled up.
          float bt = aBeat - s * 0.45;
          float st = sin(bt), ct = cos(bt);
          float a = (st * 0.85 + 0.15) * aFlap + 0.15 * (1.0 - aFlap);
          float down = max(-ct, 0.0) * aFlap;
          float y = p.y
            + sin(ch * 3.1416) * down * 0.055 * (0.3 + 0.7 * s)
            - (ch - 0.5) * down * 0.06 * s
            + (1.0 - aFlap) * s * s * 0.06;
          vec3 flown = vec3(sx * ax * cos(a), y + ax * sin(a), p.z - ct * 0.10 * s * aFlap);
          vec3 nFlown = vec3(-sx * sin(a), cos(a), 0.0);
          // ---- in the roost: the shroud. The sheet wraps the body, chord
          // running round it (leading edge toward the spine, trailing edge
          // meeting its twin down the belly) and span running down it, from
          // the shoulder and the ankle at the top to the neck at the bottom,
          // where the head pokes out. The leading edge folds in a V on the
          // way: shoulder up to the elbow, elbow down to the wrist, so the
          // elbows stand as the two points at the top of the cocoon.
          float th = -1.45 + ch * 3.02;
          float zRoot = mix(0.020, -0.165, ch);
          float el = exp(-(s - 0.42) * (s - 0.42) / 0.02) * (1.0 - smoothstep(0.0, 0.40, ch));
          float z = mix(zRoot, 0.030, s) - el * 0.19;
          float R = 0.054 - 1.1 * (z + 0.03) * (z + 0.03) + el * 0.016
            + 0.0025 * sin(ch * 22.0) * (0.3 + 0.7 * s);
          R = max(R, 0.03);
          vec3 furl = vec3(sx * R * cos(th), -0.004 - R * sin(th), z);
          vec3 nFurl = vec3(sx * cos(th), -sin(th), 0.0);
          p = mix(flown, furl, aFold);
          n = normalize(mix(nFlown, nFurl, aFold));
        }
        ffPos = p;
        objectNormal = n;
        vThin = aWing.x;
      }`
    ).replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      transformed = ffPos;`
    );
  };
  // The membrane is thin skin: a wing between you and the sun glows the
  // warm brown of blood-lit membrane, brightest in the panels between the
  // bones where it is thinnest. Added per directional light, after the
  // shadow has already dimmed it, so a wing in the crown's shade stays dark.
  const onCompile = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader) => {
    onCompile(shader);
    shader.fragmentShader = `
      varying float vThin;
    ` + shader.fragmentShader.replace(
      'void main() {',
      `void ffTranslucent(const in IncidentLight light, const in vec3 n, const in vec3 albedo, inout ReflectedLight r) {
        float back = saturate(dot(-n, light.direction));
        vec3 tint = vec3(0.62, 0.30, 0.12) * (0.35 + 3.6 * albedo.r);
        r.directDiffuse += vThin * back * light.color * tint * 0.9;
      }
      void main() {`
    ).replaceAll(
      'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );',
      `RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
      ffTranslucent( directLight, nonPerturbedNormal, diffuseColor.rgb, reflectedLight );`
    );
  };
  mat.customProgramCacheKey = () => 'flyingfox-v6';

  return { geo, mat, beats, beatAttr, flaps, flapAttr, folds, foldAttr };
}
