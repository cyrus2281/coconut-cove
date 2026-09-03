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

function foxTexture() {
  const W = 1024, H = 512;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, W, H);
  const rand = mulberry32(90211);

  // paint one cell in its own pixel space. v runs up the rect but canvases
  // run down and the upload flips rows, so local y = 0 is the rect's v1
  // edge: the wing's leading edge, the ear's tip, the spine of the body.
  const cell = (rect, draw) => {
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

  // ---------------------------------------------------------- the membrane
  // Shoulder → tip along x, leading edge along the top, the trailing edge
  // along the bottom: the wing unrolled onto its own card.
  cell(UV.wing, (w, h) => {
    const X = (u) => u * w, Y = (v) => v * h;
    const base = ctx.createLinearGradient(0, 0, w, 0);
    base.addColorStop(0, '#26201c');
    base.addColorStop(0.5, '#201a17');
    base.addColorStop(1, '#1a1513');
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    // the panels between the bones let a little light through: warmer,
    // a shade lighter mid-panel, dark again along every bone
    for (const [px, py, r] of [[0.24, 0.56, 0.26], [0.63, 0.5, 0.2], [0.87, 0.42, 0.12]]) {
      const rg = ctx.createRadialGradient(X(px), Y(py), 0, X(px), Y(py), r * w);
      rg.addColorStop(0, 'rgba(92,66,50,0.30)');
      rg.addColorStop(1, 'rgba(92,66,50,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, w, h);
    }
    // the fine grain of skin
    for (let i = 0; i < 2400; i++) {
      const x = rand() * w, y = rand() * h;
      ctx.fillStyle = rand() < 0.5 ? 'rgba(120,96,80,0.07)' : 'rgba(8,6,5,0.12)';
      ctx.fillRect(x, y, 1 + rand() * 2, 1 + rand());
    }
    // the trailing edge, scalloped between the finger tips (shallowly: a
    // Pteropus wing is a smooth broad sail, nothing like a microbat's saw)
    const tips = [0, 0.49, 0.78, 1.0], depth = [0.05, 0.085, 0.08];
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.moveTo(-2, h + 2);
    for (let seg = 0; seg < 3; seg++) {
      for (let i = 0; i <= 24; i++) {
        const f = i / 24;
        const u = tips[seg] + (tips[seg + 1] - tips[seg]) * f;
        ctx.lineTo(X(u), Y(1 - depth[seg] * Math.sin(f * Math.PI)));
      }
    }
    ctx.lineTo(w + 2, h + 2);
    ctx.closePath();
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    // a dark rim along that edge, so the sail keeps a crisp line up close
    ctx.strokeStyle = 'rgba(10,7,6,0.8)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let seg = 0; seg < 3; seg++) {
      for (let i = 0; i <= 24; i++) {
        const f = i / 24;
        const u = tips[seg] + (tips[seg + 1] - tips[seg]) * f;
        const y = Y(1 - depth[seg] * Math.sin(f * Math.PI)) - 1;
        if (seg === 0 && i === 0) ctx.moveTo(X(u), y); else ctx.lineTo(X(u), y);
      }
    }
    ctx.stroke();

    // the bones read as ridges: a dark line with a thread of light above it
    const bone = (pts, w0, w1) => {
      for (const [col, dy, k] of [['rgba(9,6,5,0.92)', 0, 1], ['rgba(88,70,58,0.55)', -1.6, 0.42]]) {
        ctx.strokeStyle = col;
        ctx.lineCap = 'round';
        for (let i = 0; i < pts.length - 1; i++) {
          const f = i / (pts.length - 1);
          ctx.lineWidth = (w0 + (w1 - w0) * f) * k;
          ctx.beginPath();
          ctx.moveTo(X(pts[i][0]), Y(pts[i][1]) + dy);
          ctx.lineTo(X(pts[i + 1][0]), Y(pts[i + 1][1]) + dy);
          ctx.stroke();
        }
      }
    };
    const arm = (a, b, n) => {
      const out = [];
      for (let i = 0; i <= n; i++) out.push([a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n]);
      return out;
    };
    // upper arm to the elbow, forearm to the wrist, along the leading edge
    bone(arm([0.0, 0.07], [0.30, 0.035], 4), 9, 7);
    bone(arm([0.30, 0.035], [0.56, 0.045], 4), 7, 6);
    // the fingers fan from the wrist: 2 and 3 out along the leading edge to
    // the tip, 4 back to the trailing edge, 5 back and a little inboard
    bone(arm([0.56, 0.045], [0.995, 0.30], 6), 5.5, 2);
    bone(arm([0.56, 0.04], [0.93, 0.085], 5), 3.5, 1.5);
    bone(arm([0.56, 0.045], [0.78, 0.975], 6), 5.5, 2.2);
    bone(arm([0.56, 0.045], [0.49, 0.975], 6), 5, 2.2);
    // the knuckles
    ctx.fillStyle = 'rgba(12,8,7,0.9)';
    for (const [u, v, r] of [[0.30, 0.035, 5], [0.56, 0.045, 6.5]]) {
      ctx.beginPath(); ctx.arc(X(u), Y(v), r, 0, Math.PI * 2); ctx.fill();
    }
    // the thumb: a hooked claw off the wrist, up over the leading edge
    ctx.fillStyle = '#17110f';
    ctx.beginPath();
    ctx.moveTo(X(0.555), Y(0.05));
    ctx.quadraticCurveTo(X(0.575), Y(-0.01), X(0.605), Y(0.0));
    ctx.quadraticCurveTo(X(0.585), Y(0.035), X(0.58), Y(0.07));
    ctx.closePath();
    ctx.fill();
    // veins: fine dark threads fanning from the bones toward the free edge
    ctx.strokeStyle = 'rgba(8,6,5,0.30)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 46; i++) {
      const u0 = 0.04 + rand() * 0.9;
      const along = u0 < 0.56 ? 0.05 + (u0 / 0.56) * 0.02 : 0.05 + (u0 - 0.56) * 0.5;
      const v0 = along + rand() * 0.15;
      const v1 = 0.55 + rand() * 0.4;
      const u1 = u0 + (rand() - 0.5) * 0.12 - (u0 > 0.6 ? (u0 - 0.6) * 0.25 : 0);
      ctx.beginPath();
      ctx.moveTo(X(u0), Y(v0));
      ctx.quadraticCurveTo(X((u0 + u1) / 2 + (rand() - 0.5) * 0.04), Y((v0 + v1) / 2), X(u1), Y(v1));
      ctx.stroke();
    }
  });

  // --------------------------------------------------------------- the fur
  // u runs rump (0) → nose (1), v runs belly (0) → spine (1): the body
  // unrolled, the ridge of the back along the top edge. The one mantle band
  // goes right round the neck; the one eye lands on both cheeks.
  cell(UV.fur, (w, h) => {
    const X = (u) => u * w, Y = (v) => v * h;
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#2b1e16');   // the spine
    g.addColorStop(0.5, '#2e2119'); // the flanks
    g.addColorStop(1, '#3a2a1f');   // the belly, a shade paler and grizzled
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // fur: short strokes lying back down the body, pale tips on the belly
    ctx.lineCap = 'round';
    for (let i = 0; i < 2600; i++) {
      const x = rand() * w * 0.72, y = rand() * h;
      const len = (0.012 + rand() * 0.03) * w;
      const belly = y / h;
      ctx.strokeStyle = rand() < 0.36 + belly * 0.25
        ? `rgba(126,98,72,${0.05 + rand() * 0.12})`
        : `rgba(14,9,7,${0.06 + rand() * 0.16})`;
      ctx.lineWidth = 1 + rand() * 1.6;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x - len * 0.5, y + (rand() - 0.5) * 6, x - len, y + (rand() - 0.5) * 10);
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
    // gold hairs over it
    for (let i = 0; i < 900; i++) {
      const x = X(0.46 + rand() * 0.26), y = rand() * h;
      const len = (0.01 + rand() * 0.025) * w;
      ctx.strokeStyle = rand() < 0.55
        ? `rgba(246,214,140,${0.10 + rand() * 0.2})`
        : `rgba(120,70,28,${0.08 + rand() * 0.16})`;
      ctx.lineWidth = 1 + rand();
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - len, y + (rand() - 0.5) * 8);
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
    // the chin and throat under the muzzle, a touch paler
    const chin = ctx.createLinearGradient(0, Y(0.7), 0, h);
    chin.addColorStop(0, 'rgba(90,70,55,0)');
    chin.addColorStop(1, 'rgba(90,70,55,0.35)');
    ctx.fillStyle = chin;
    ctx.fillRect(X(0.84), Y(0.7), X(0.13), h * 0.3);

    // the eye: big, round, dark and glossy, set high on the cheek. v mirrors
    // around the ring, so this one lands on both sides.
    const ex = X(0.815), ey = Y(0.40), rx = 0.023 * w, ry = 0.070 * h;
    ctx.fillStyle = 'rgba(120,92,62,0.55)'; // the paler fur ring round the eye
    ctx.beginPath(); ctx.ellipse(ex, ey, rx * 1.6, ry * 1.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#6a4626'; // a rim of warm brown iris, lit from the front
    ctx.beginPath(); ctx.ellipse(ex, ey, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0a0706';
    ctx.beginPath(); ctx.ellipse(ex, ey, rx * 0.7, ry * 0.7, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(245,236,220,0.95)'; // the catchlight, glossy
    ctx.beginPath(); ctx.ellipse(ex - rx * 0.28, ey - ry * 0.3, rx * 0.3, ry * 0.3, 0, 0, Math.PI * 2); ctx.fill();

    // the mouth line down the side of the muzzle, and the nostrils
    ctx.strokeStyle = 'rgba(10,7,6,0.8)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(X(0.905), Y(0.66));
    ctx.quadraticCurveTo(X(0.95), Y(0.70), X(0.985), Y(0.64));
    ctx.stroke();
    ctx.fillStyle = 'rgba(8,6,5,0.9)';
    for (const s of [1, -1]) {
      ctx.beginPath();
      ctx.ellipse(X(0.982), Y(0.5 + s * 0.08), 2.2, 4, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // the rump: a tailless nub, darkest of all
    const rump = ctx.createLinearGradient(0, 0, X(0.08), 0);
    rump.addColorStop(0, 'rgba(18,12,9,0.8)');
    rump.addColorStop(1, 'rgba(18,12,9,0)');
    ctx.fillStyle = rump;
    ctx.fillRect(0, 0, X(0.08), h);
  });

  // --------------------------------------------------------------- the ear
  // Small, rounded-pointed, dark, a little translucent toward the rim.
  cell(UV.ear, (w, h) => {
    const X = (u) => u * w, Y = (v) => v * h;
    const leaf = new Path2D();
    leaf.moveTo(X(0.5), Y(0.06));
    leaf.quadraticCurveTo(X(0.90), Y(0.32), X(0.84), Y(0.74));
    leaf.quadraticCurveTo(X(0.80), Y(0.94), X(0.66), Y(0.97));
    leaf.lineTo(X(0.30), Y(0.97));
    leaf.quadraticCurveTo(X(0.14), Y(0.80), X(0.18), Y(0.48));
    leaf.quadraticCurveTo(X(0.26), Y(0.20), X(0.5), Y(0.06));
    leaf.closePath();
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#3a2c26');
    g.addColorStop(1, '#2a1e18');
    ctx.fillStyle = g;
    ctx.fill(leaf);
    ctx.save();
    ctx.clip(leaf);
    const inner = ctx.createRadialGradient(X(0.5), Y(0.62), 0, X(0.5), Y(0.62), w * 0.34);
    inner.addColorStop(0, 'rgba(96,66,56,0.5)');
    inner.addColorStop(1, 'rgba(96,66,56,0)');
    ctx.fillStyle = inner;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
    ctx.strokeStyle = 'rgba(14,9,7,0.9)';
    ctx.lineWidth = 2;
    ctx.stroke(leaf);
  });

  // -------------------------------------------------------------- the foot
  // Ankle at the top, five hooked toes at the bottom.
  cell(UV.foot, (w, h) => {
    const X = (u) => u * w, Y = (v) => v * h;
    ctx.fillStyle = '#231b18';
    ctx.beginPath();
    ctx.moveTo(X(0.38), Y(0.02));
    ctx.lineTo(X(0.62), Y(0.02));
    ctx.lineTo(X(0.72), Y(0.42));
    ctx.lineTo(X(0.28), Y(0.42));
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#1c1512';
    ctx.lineCap = 'round';
    for (let i = 0; i < 5; i++) {
      const u = 0.18 + i * 0.16;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(X(0.5 + (u - 0.5) * 0.5), Y(0.40));
      ctx.quadraticCurveTo(X(u), Y(0.72), X(u + (u - 0.5) * 0.15), Y(0.86));
      ctx.stroke();
      // the claw, hooking back in
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#0c0908';
      ctx.beginPath();
      ctx.moveTo(X(u + (u - 0.5) * 0.15), Y(0.86));
      ctx.quadraticCurveTo(X(u + (u - 0.5) * 0.25), Y(0.97), X(u - (u - 0.5) * 0.1), Y(0.99));
      ctx.stroke();
      ctx.strokeStyle = '#1c1512';
    }
  });

  // -------------------------------------------------------------- the skin
  cell(UV.skin, (w, h) => {
    ctx.fillStyle = '#2b2320';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 400; i++) {
      ctx.fillStyle = rand() < 0.5 ? 'rgba(90,74,64,0.10)' : 'rgba(10,8,7,0.16)';
      ctx.fillRect(rand() * w, rand() * h, 2 + rand() * 3, 2 + rand() * 2);
    }
  });

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  return tex;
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
      parts.push(patch([corners[1], corners[2], corners[3], corners[0]], 1, 1, UV.foot, null,
        (s, c) => [s, 1 - c]));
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

  const mat = new THREE.MeshStandardMaterial({
    map: foxTexture(),
    side: THREE.DoubleSide, // the membrane, the ears and the feet are cards
    alphaTest: 0.5,         // clip the scallops, the ear leaf and the toes out
    roughness: 0.78,
    metalness: 0,
  });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = `
      attribute float aBeat;
      attribute float aFlap;
      attribute float aFold;
      attribute vec2 aWing; // x: membrane weight, y: chord, leading (0) → trailing (1)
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
          float th = -1.32 + ch * 2.89;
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
      }`
    ).replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      transformed = ffPos;`
    );
  };
  mat.customProgramCacheKey = () => 'flyingfox-v2';

  return { geo, mat, beats, beatAttr, flaps, flapAttr, folds, foldAttr };
}
