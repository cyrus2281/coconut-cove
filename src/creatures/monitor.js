// The mangrove monitor as an asset: Varanus indicus, the big beachcombing
// lizard of Melanesian strand forests and mangroves, from coastal New Guinea
// out through the Solomons and the Carolines. About a metre of animal and
// most of it tail: a dark olive-black hide finely peppered with small
// cream-yellow ocelli that line up loosely in cross-rows over the back and
// tighten into pale rings down the tail; a long neck under a flat,
// wedge-shaped skull with a pointed snout; a pale, dark-flecked throat and a
// cream belly; sturdy limbs ending in five long-clawed toes; and a laterally
// compressed tail carrying a double keel along its top. The tongue is a dark
// forked purple, and it is out a lot.
//
// Field reference, for checking the build against a photograph:
//   total length 1.0-1.2 m, snout to vent about 0.4 m, tail ~1.5x that; the
//   tail base round, the rest compressed with a double dorsal keel; ocelli
//   2-4 mm, yellow to cream, densest on the flanks and limbs, finer on the
//   head; nostril nearer the snout tip than the eye; ear opening behind the
//   jaw hinge; belly and throat cream-yellow, the throat speckled grey;
//   claws dark; tongue purplish; round dark pupil.
//
// Rig: ONE lofted skin from snout to tail tip on a chain of twelve bones, so
// the spine really bends (the swinging monitor gait is a flexing spine, not
// four legs under a log), four legs on hip / knee / ankle groups, a tongue
// on the head bone, and bead eyes. monitor.js (in world/) owns the
// patrol / bask / freeze / flee brain and drives poseMonitor(); the
// /components viewer drives the same function from buttons.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../core/rng.js';
import { tube } from './crab.js';

export const MONITOR_LENGTH = 1.05; // snout to tail tip, m
const SNOUT_Z = 0.42;               // the snout tip's z in the body frame (vent at 0)
const uOf = (z) => (SNOUT_Z - z) / MONITOR_LENGTH; // texture u along the body

// ---------------------------------------------------------------- shape
// Stations are [z, halfWidth, halfHeight, yCentre, topK, botK, keel]: snout
// at +z, the body axis at y = 0. topK/botK flatten the top or deepen the
// underside of a ring (the skull is flat-topped, the throat pouches, the
// belly is flatter than the back); keel pinches the ring's crown into the
// tail's ridge. The head's jawline runs level while its top slopes down to
// the snout, which is what makes a monitor's head a wedge and not a cone.
const STATIONS = [
  [0.420, 0.0055, 0.0060, -0.0060, 1, 1, 0],   // snout tip
  [0.408, 0.0120, 0.0100, -0.0030, 0.9, 1, 0], // nostrils
  [0.390, 0.0180, 0.0135, 0.0000, 0.85, 1, 0],
  [0.368, 0.0245, 0.0165, 0.0030, 0.85, 1, 0], // in front of the eyes
  [0.345, 0.0285, 0.0195, 0.0060, 0.82, 1, 0], // the eyes: a flat-topped skull,
  [0.322, 0.0305, 0.0215, 0.0075, 0.85, 1, 0], // deep through the temples
  [0.300, 0.0285, 0.0220, 0.0070, 0.9, 1, 0],  // the ear, back of the skull
  [0.280, 0.0235, 0.0225, 0.0040, 0.95, 1.15, 0], // jaw hinge, the throat starts
  [0.255, 0.0220, 0.0255, 0.0010, 1, 1.2, 0],  // neck, round, the gular pouch under it
  [0.225, 0.0260, 0.0290, 0.0000, 1, 1.15, 0],
  [0.195, 0.0330, 0.0330, 0.0000, 1, 1.05, 0], // neck meets the shoulders
  [0.165, 0.0460, 0.0390, 0.0000, 1, 0.92, 0], // shoulders: the forelegs hang here
  [0.130, 0.0530, 0.0420, 0.0000, 1, 0.85, 0],
  [0.090, 0.0570, 0.0450, 0.0000, 1, 0.85, 0], // mid trunk, the broadest point
  [0.050, 0.0570, 0.0450, 0.0000, 1, 0.85, 0],
  [0.015, 0.0520, 0.0420, 0.0000, 1, 0.88, 0], // pelvis: the hind legs
  [-0.025, 0.0400, 0.0380, 0.0020, 1, 1, 0.1],  // the vent, tail base still round
  [-0.075, 0.0290, 0.0380, 0.0060, 1, 1, 0.45], // compressed now, the keel rising
  [-0.145, 0.0220, 0.0350, 0.0090, 1, 1, 0.7],
  [-0.225, 0.0170, 0.0300, 0.0090, 1, 1, 0.75],
  [-0.315, 0.0130, 0.0240, 0.0080, 1, 1, 0.75],
  [-0.405, 0.0090, 0.0170, 0.0060, 1, 1, 0.7],
  [-0.495, 0.0060, 0.0110, 0.0040, 1, 1, 0.6],
  [-0.575, 0.0035, 0.0060, 0.0020, 1, 1, 0.4],
  [-0.630, 0.0012, 0.0018, 0.0000, 1, 1, 0],    // the whip's tip
];

// the spine, head to tail tip; the trunk bone is the root the rest hang off
const BONE_Z = [0.345, 0.275, 0.215, 0.165, 0.090, 0.015, -0.060, -0.150, -0.250, -0.360, -0.470, -0.580];
const ROOT = 4;

// Loft flattened rings along +z into one skinned tube. u runs snout → tip, v
// belly (0) → spine (1) and back down the far side, so the skin mirrors:
// paint one flank and both are done, and a single ridge painted just off the
// spine comes out as the tail's DOUBLE keel. Every vertex is weighted to the
// two bones its z falls between, so a bent bone bends the skin smoothly.
function loftSkinned(stations, ring, boneZ) {
  const pos = [], uv = [], idx = [], si = [], sw = [];
  const n = boneZ.length;
  const weigh = (z) => {
    if (z >= boneZ[0]) return [0, 0, 1, 0];
    if (z <= boneZ[n - 1]) return [n - 1, 0, 1, 0];
    for (let i = 0; i < n - 1; i++) {
      if (z <= boneZ[i] && z > boneZ[i + 1]) {
        const t = (boneZ[i] - z) / (boneZ[i] - boneZ[i + 1]);
        const s = t * t * (3 - 2 * t);
        return [i, i + 1, 1 - s, s];
      }
    }
    return [n - 1, 0, 1, 0];
  };
  const rows = [];
  for (let i = 0; i < stations.length; i++) {
    const [z, w, h, yC, topK = 1, botK = 1, keel = 0] = stations[i];
    const [b0, b1, w0, w1] = weigh(z);
    const row = [];
    for (let k = 0; k <= ring; k++) {
      const a = (k / ring) * Math.PI * 2 - Math.PI / 2; // start at the belly
      const s = Math.sin(a), c = Math.cos(a);
      const up = Math.max(s, 0);
      row.push(pos.length / 3);
      pos.push(
        c * w * (1 - keel * Math.pow(up, 1.6) * 0.82),
        yC + s * h * (s < 0 ? botK : topK),
        z,
      );
      uv.push(uOf(z), 1 - Math.abs(((k / ring) * 2) % 2 - 1));
      si.push(b0, b1, 0, 0);
      sw.push(w0, w1, 0, 0);
    }
    rows.push(row);
  }
  // winding: rings run counterclockwise seen from +z while the stations march
  // toward -z (see the gecko's loft for the long version of why this order)
  for (let i = 0; i < rows.length - 1; i++) {
    for (let k = 0; k < ring; k++) {
      idx.push(rows[i][k], rows[i + 1][k], rows[i][k + 1]);
      idx.push(rows[i][k + 1], rows[i + 1][k], rows[i + 1][k + 1]);
    }
  }
  const cap = (row, st, facing) => {
    const [b0, b1, w0, w1] = weigh(st[0]);
    const c = pos.length / 3;
    pos.push(0, st[3], st[0]);
    uv.push(uOf(st[0]), 0.5);
    si.push(b0, b1, 0, 0);
    sw.push(w0, w1, 0, 0);
    for (let k = 0; k < ring; k++) {
      if (facing > 0) idx.push(c, row[k], row[k + 1]);
      else idx.push(c, row[k + 1], row[k]);
    }
  };
  cap(rows[0], stations[0], 1);
  cap(rows[rows.length - 1], stations[stations.length - 1], -1);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

// ---------------------------------------------------------------- skins
// One canvas for the whole body, u snout (left) → tail tip (right), canvas
// top = spine (v = 1), bottom = belly (v = 0; the upload flips rows, same as
// the gecko and the frogs). The bump canvas rides along at half size.
function ocellus(rand, warm) {
  // cream to yellow, warmer islands yellower
  const h = 46 + rand() * 8, sat = 42 + warm * 30 + rand() * 10, l = 66 + rand() * 12;
  return `hsla(${h},${sat}%,${l}%,${0.82 + rand() * 0.18})`;
}

function bodyTextures(warm) {
  const W = 2048, H = 512;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  const BW = 1024, BH = 256;
  const b = document.createElement('canvas');
  b.width = BW; b.height = BH;
  const bctx = b.getContext('2d');
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, BW, BH);
  const rand = mulberry32(4433);
  const ys = (v) => (1 - v) * H;      // canvas y of a loft v
  const xs = (u) => u * W;            // canvas x of a loft u
  const U_HEAD = uOf(0.285), U_NECK = uOf(0.19), U_TAIL = uOf(-0.03);

  // ground: olive-black over the back, a hair browner low on the flank, then
  // a short grey transition into the cream-yellow belly
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, warm > 0.5 ? '#232a1a' : '#1f251c');
  g.addColorStop(0.40, '#272e1f');
  g.addColorStop(0.56, '#33382a');
  g.addColorStop(0.63, '#6b6b56');
  g.addColorStop(0.71, '#cfc48f');
  g.addColorStop(1, '#e2d8a4');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // broad soft mottling over the dark hide so it is not one flat colour
  for (let i = 0; i < 140; i++) {
    const x = rand() * W, y = rand() * H * 0.62, r = 18 + rand() * 60;
    const m = ctx.createRadialGradient(x, y, 0, x, y, r);
    m.addColorStop(0, rand() < 0.5 ? 'rgba(52,64,36,0.16)' : 'rgba(14,16,10,0.2)');
    m.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = m;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  const dot = (x, y, r, fill) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };
  const bdot = (x, y, r, fill) => {
    bctx.fillStyle = fill;
    bctx.beginPath();
    bctx.arc(x * 0.5, y * 0.5, r * 0.5, 0, Math.PI * 2);
    bctx.fill();
  };

  // ---- the ocelli. Cross-rows of small cream spots from the neck to the
  // tail, staggered row to row and thinned at random so they read as loose
  // rows rather than a grid; each spot is one raised scale in the bump.
  // Down the tail the rows tighten and a pale wash behind every other row
  // grows into the rings of the distal third.
  let u = U_HEAD + 0.004;
  let row = 0;
  while (u < 0.985) {
    const tailK = THREE.MathUtils.clamp((u - U_TAIL) / (1 - U_TAIL), 0, 1); // 0 trunk → 1 tip
    const onTail = u > U_TAIL;
    const du = onTail ? 0.0105 - 0.004 * tailK : (u < U_NECK ? 0.0085 : 0.0105);
    const rMax = onTail ? 3.6 - 1.9 * tailK : (u < U_NECK ? 2.7 : 3.7);
    if (onTail && row % 2 === 0 && tailK > 0.2) {
      // the band the spots sit on; by the tip it is the marking
      const a = 0.06 + 0.5 * Math.pow(tailK, 2.2);
      ctx.fillStyle = `rgba(214,204,150,${a})`;
      ctx.fillRect(xs(u) - 3 - 3 * tailK, 0, 7 + 6 * tailK, ys(0.36));
    }
    const dv = onTail ? 0.05 + 0.05 * tailK : 0.046;
    const v0 = 0.30 + (row % 2) * dv * 0.5;
    for (let v = v0; v <= 1.0; v += dv) {
      if (rand() < (onTail ? 0.22 + 0.4 * tailK : 0.3)) continue;
      // the flanks carry the most and the biggest spots
      const flank = 1 - Math.abs(v - 0.52) * 1.4;
      const r = rMax * (0.68 + 0.32 * flank) * (0.75 + rand() * 0.35);
      const x = xs(u) + (rand() - 0.5) * du * W * 0.45;
      const y = ys(v) + (rand() - 0.5) * dv * H * 0.4;
      // a dark halo, then the scale itself
      dot(x, y, r * 1.35, 'rgba(10,12,8,0.35)');
      dot(x, y, r, ocellus(rand, warm));
      bdot(x, y, r * 1.1, 'rgba(226,226,226,0.7)');
      bdot(x, y + r * 1.4, r * 0.9, 'rgba(64,64,64,0.35)');
    }
    u += du;
    row++;
  }
  // low on the flank the ocelli break up into the belly's grey reticulation
  for (let i = 0; i < 900; i++) {
    const x = xs(U_HEAD) + rand() * (W - xs(U_HEAD));
    const y = ys(0.42) + rand() * (ys(0.2) - ys(0.42));
    const r = 1.2 + rand() * 2.4;
    dot(x, y, r, rand() < 0.55 ? 'rgba(70,74,56,0.35)' : 'rgba(228,220,170,0.35)');
  }

  // ---- the head: finer flecks, a dark mouth line with pale lips, the
  // nostril near the snout, the ear behind the jaw hinge, a lid ring where
  // the eye bead sits
  for (let i = 0; i < 700; i++) {
    const x = rand() * xs(U_HEAD), y = rand() * ys(0.34);
    const r = 1.0 + rand() * 1.5;
    dot(x, y, r * 1.3, 'rgba(10,12,8,0.3)');
    dot(x, y, r, ocellus(rand, warm));
    bdot(x, y, r, 'rgba(210,210,210,0.6)');
  }
  const jawU = uOf(0.285);
  ctx.strokeStyle = 'rgba(12,10,8,0.85)';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, ys(0.44));
  ctx.quadraticCurveTo(xs(jawU) * 0.5, ys(0.455), xs(jawU), ys(0.47));
  ctx.stroke();
  bctx.strokeStyle = 'rgba(40,40,40,0.9)';
  bctx.lineWidth = 2;
  bctx.beginPath();
  bctx.moveTo(0, ys(0.44) * 0.5);
  bctx.quadraticCurveTo(xs(jawU) * 0.25, ys(0.455) * 0.5, xs(jawU) * 0.5, ys(0.47) * 0.5);
  bctx.stroke();
  // supralabials: pale scales in a row along the lip, barred dark
  for (let i = 0; i < 26; i++) {
    const x = xs(jawU) * (i + 0.5) / 26;
    ctx.fillStyle = `rgba(216,206,160,${0.5 + rand() * 0.3})`;
    ctx.fillRect(x - 2.6, ys(0.44) - 11, 5.2, 8);
    ctx.fillStyle = 'rgba(214,204,160,0.55)';
    ctx.fillRect(x - 2.6, ys(0.44) + 4, 5.2, 8);
  }
  // nostril
  ctx.fillStyle = '#08070a';
  ctx.beginPath();
  ctx.ellipse(xs(uOf(0.404)), ys(0.74), 5, 3.4, 0.3, 0, Math.PI * 2);
  ctx.fill();
  bdot(xs(uOf(0.404)), ys(0.74), 5, 'rgba(30,30,30,0.9)');
  // ear opening
  ctx.fillStyle = '#0a0908';
  ctx.beginPath();
  ctx.ellipse(xs(uOf(0.298)), ys(0.5), 6, 14, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(200,190,150,0.35)';
  ctx.lineWidth = 2;
  ctx.stroke();
  bdot(xs(uOf(0.298)), ys(0.5), 12, 'rgba(36,36,36,0.9)');
  // lid ring round the eye
  ctx.strokeStyle = 'rgba(160,150,110,0.45)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(xs(uOf(0.345)), ys(0.72), 17, 12, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(8,8,6,0.8)';
  ctx.beginPath();
  ctx.ellipse(xs(uOf(0.345)), ys(0.72), 14, 9, 0, 0, Math.PI * 2);
  ctx.fill();

  // ---- the underside: throat speckled grey, belly scales in cross-rows
  for (let i = 0; i < 520; i++) {
    const x = xs(0.03) + rand() * xs(U_NECK + 0.03);
    const y = ys(0.3) + rand() * (H - ys(0.3));
    dot(x, y, 1.4 + rand() * 2.4, `rgba(62,64,58,${0.25 + rand() * 0.35})`);
  }
  ctx.strokeStyle = 'rgba(90,84,60,0.13)';
  ctx.lineWidth = 1;
  for (let x = 0; x < W; x += 6 + rand() * 3) {
    ctx.beginPath();
    ctx.moveTo(x, ys(0.3));
    ctx.lineTo(x + (rand() - 0.5) * 3, H);
    ctx.stroke();
  }
  // the gular fold: loose skin under the neck
  ctx.strokeStyle = 'rgba(60,58,44,0.25)';
  ctx.lineWidth = 2;
  for (const uu of [uOf(0.262), uOf(0.245), uOf(0.228)]) {
    ctx.beginPath();
    ctx.moveTo(xs(uu), ys(0.26));
    ctx.quadraticCurveTo(xs(uu) - 8, ys(0.12), xs(uu) + 2, ys(0.0));
    ctx.stroke();
  }

  // ---- fine grain everywhere, scales in the bump
  for (let i = 0; i < 6000; i++) {
    const x = rand() * W, y = rand() * H;
    ctx.fillStyle = rand() < 0.5 ? 'rgba(8,10,6,0.07)' : 'rgba(230,224,190,0.05)';
    ctx.fillRect(x, y, 1.6, 1.6);
  }
  for (let i = 0; i < 14000; i++) {
    const x = rand() * BW, y = rand() * BH;
    bctx.fillStyle = rand() < 0.5 ? 'rgba(96,96,96,0.35)' : 'rgba(176,176,176,0.35)';
    bctx.fillRect(x, y, 1.2, 1.2);
  }
  // the tail's keel: one ridge painted just off the spine, mirrored into two
  // by the loft, with the groove between them along the spine itself
  bctx.strokeStyle = 'rgba(236,236,236,0.95)';
  bctx.lineWidth = 2.2;
  bctx.beginPath();
  bctx.moveTo(xs(U_TAIL + 0.02) * 0.5, ys(0.955) * 0.5);
  bctx.lineTo(BW, ys(0.955) * 0.5);
  bctx.stroke();
  bctx.strokeStyle = 'rgba(52,52,52,0.9)';
  bctx.lineWidth = 1.6;
  bctx.beginPath();
  bctx.moveTo(xs(U_TAIL + 0.02) * 0.5, 0.6);
  bctx.lineTo(BW, 0.6);
  bctx.stroke();
  ctx.strokeStyle = 'rgba(160,150,100,0.18)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(xs(U_TAIL + 0.02), ys(0.955));
  ctx.lineTo(W, ys(0.955));
  ctx.stroke();

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const bump = new THREE.CanvasTexture(b);
  return { map, bump };
}

// limbs: the same hide, ocelli packed tighter (a monitor's legs are its most
// spotted part), u round the tube and v along it
function limbTextures(warm) {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const b = document.createElement('canvas');
  b.width = b.height = S;
  const bctx = b.getContext('2d');
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, S, S);
  const rand = mulberry32(5171);
  ctx.fillStyle = warm > 0.5 ? '#242a1c' : '#20261c';
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 40; i++) {
    const x = rand() * S, y = rand() * S, r = 12 + rand() * 30;
    const m = ctx.createRadialGradient(x, y, 0, x, y, r);
    m.addColorStop(0, rand() < 0.5 ? 'rgba(50,62,36,0.18)' : 'rgba(12,14,8,0.22)');
    m.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = m;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let row = 0; row < 17; row++) {
    const y0 = row * 15 + 6;
    for (let k = 0; k < 16; k++) {
      if (rand() < 0.28) continue;
      const x = k * 16 + (row % 2) * 8 + (rand() - 0.5) * 6;
      const y = y0 + (rand() - 0.5) * 6;
      const r = 3.2 + rand() * 1.8;
      ctx.fillStyle = 'rgba(10,12,8,0.35)';
      ctx.beginPath(); ctx.arc(x, y, r * 1.35, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = ocellus(rand, warm);
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      bctx.fillStyle = 'rgba(224,224,224,0.7)';
      bctx.beginPath(); bctx.arc(x, y, r * 1.1, 0, Math.PI * 2); bctx.fill();
    }
  }
  for (let i = 0; i < 1800; i++) {
    const x = rand() * S, y = rand() * S;
    ctx.fillStyle = rand() < 0.5 ? 'rgba(8,10,6,0.08)' : 'rgba(230,224,190,0.05)';
    ctx.fillRect(x, y, 1.3, 1.3);
    bctx.fillStyle = rand() < 0.5 ? 'rgba(96,96,96,0.4)' : 'rgba(176,176,176,0.4)';
    bctx.fillRect(x, y, 1.3, 1.3);
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  const bump = new THREE.CanvasTexture(b);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  return { map, bump };
}

// ------------------------------------------------------------- limbs
// One leg in three pieces, laid out along +x from the hip: the humerus (or
// femur) out to a knee, the forearm (or shin) down to an ankle, and the foot
// with its five toes and claws. The hip on the far side is placed by a half
// turn, and a half turn is a rotation, not a mirror, so every fore-aft
// offset and the toe fan carry the side's chirality `f` (the gecko's fix).
function legKit(front, side) {
  const f = side;
  const K = front ? 1 : 1.12;
  const Lu = front ? 0.058 : 0.064, Ll = front ? 0.062 : 0.072;
  const ru = [0.0165 * K, 0.0118 * K], rl = [0.0118 * K, 0.0084 * K];
  const knee = [Lu * 0.985, -0.012, (front ? -0.010 : 0.012) * f];
  const upper = mergeGeometries([
    new THREE.SphereGeometry(ru[0] * 1.15, 10, 8).scale(0.9, 0.85, 1.15),
    tube(0, 0, 0, knee[0], knee[1], knee[2], ru[0], ru[1], 9),
    new THREE.SphereGeometry(ru[1] * 1.1, 9, 7).translate(knee[0], knee[1], knee[2]),
  ]);
  const ankle = [-0.004, -Ll, 0];
  const lower = mergeGeometries([
    tube(0, 0, 0, ankle[0], ankle[1], ankle[2], rl[0], rl[1], 8),
    new THREE.SphereGeometry(rl[1] * 1.15, 8, 6).translate(ankle[0], ankle[1], ankle[2]),
  ]);
  // the foot: a flat pad and five toes fanned round forward, the fourth the
  // longest as in every varanid, each ending in a hooked claw
  const tk = front ? 1 : 1.18;
  const footParts = [
    new THREE.SphereGeometry(front ? 0.011 : 0.013, 9, 7).scale(1.15, 0.42, 1.35)
      .translate(0, -0.003, 0.005 * f),
  ];
  const clawParts = [];
  const toeLen = [0.017, 0.023, 0.028, 0.031, 0.021];
  for (let t = 0; t < 5; t++) {
    const ang = (t - 2) * 0.32 + (t === 4 ? 0.14 : 0);
    const dx = Math.sin(ang), dz = Math.cos(ang) * f; // inner toes at -x, toes forward
    const L = toeLen[t] * tk;
    const x0 = dx * 0.006, y0 = -0.0045, z0 = 0.007 * f + dz * 0.004;
    const x1 = x0 + dx * L, y1 = -0.0068, z1 = z0 + dz * L;
    footParts.push(tube(x0, y0, z0, x1, y1, z1, 0.0034 * tk, 0.0021 * tk, 6));
    footParts.push(new THREE.SphereGeometry(0.0026 * tk, 6, 5)
      .translate((x0 + x1) * 0.5, (y0 + y1) * 0.5 + 0.0006, (z0 + z1) * 0.5));
    clawParts.push(tube(x1, y1, z1, x1 + dx * 0.0065, y1 - 0.0048, z1 + dz * 0.0065,
      0.0017 * tk, 0.0003, 5));
  }
  return {
    upper, lower,
    foot: mergeGeometries(footParts), claws: mergeGeometries(clawParts),
    knee, ankle,
  };
}

// -------------------------------------------------------------------- rig
export function buildMonitor(warm = 0.5) {
  const { map, bump } = bodyTextures(warm);
  const skin = new THREE.MeshStandardMaterial({
    map, bumpMap: bump, bumpScale: 0.0022, roughness: 0.56,
  });
  const lt = limbTextures(warm);
  const limbMat = new THREE.MeshStandardMaterial({
    map: lt.map, bumpMap: lt.bump, bumpScale: 0.0012, roughness: 0.6,
  });
  const clawMat = new THREE.MeshStandardMaterial({ color: 0x17120e, roughness: 0.32 });
  const tongueMat = new THREE.MeshStandardMaterial({ color: 0x4a2850, roughness: 0.42 });
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x2a1708, roughness: 0.16 });
  const pupilMat = new THREE.MeshStandardMaterial({ color: 0x030202, roughness: 0.06 });

  const group = new THREE.Group();
  const body = new THREE.Group(); // the brain sets group; the pose sets this
  group.add(body);

  // ---- the spine
  const bones = BONE_Z.map(() => new THREE.Bone());
  bones[ROOT].position.set(0, 0, BONE_Z[ROOT]);
  for (let i = ROOT - 1; i >= 0; i--) {
    bones[i + 1].add(bones[i]);
    bones[i].position.set(0, 0, BONE_Z[i] - BONE_Z[i + 1]);
  }
  for (let i = ROOT + 1; i < bones.length; i++) {
    bones[i - 1].add(bones[i]);
    bones[i].position.set(0, 0, BONE_Z[i] - BONE_Z[i - 1]);
  }
  const mesh = new THREE.SkinnedMesh(loftSkinned(STATIONS, 18, BONE_Z), skin);
  mesh.add(bones[ROOT]);
  mesh.bind(new THREE.Skeleton(bones));
  mesh.castShadow = true;
  // the cull sphere is taken in the bind pose; a raised head or a swung tail
  // must not put the animal outside it
  mesh.computeBoundingSphere();
  mesh.boundingSphere.radius *= 1.3;
  body.add(mesh);
  const head = bones[0];

  // ---- eyes: a dark amber bead with a round black pupil, set into the
  // skull where the skin paints the lid ring
  const eyes = [];
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.0064, 12, 9), eyeMat);
    eye.position.set(0.0235 * s, 0.0125, 0.0);
    head.add(eye);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.0036, 8, 7), pupilMat);
    pupil.scale.set(1, 1, 0.55);
    pupil.position.set(0.0056 * s, 0.0026, 0.0008);
    pupil.rotation.y = s * 1.05;
    eye.add(pupil);
    eyes.push(eye);
  }

  // ---- the tongue, on the head bone, out of the mouth at the snout tip;
  // scaled along z to flick, so retracted it is a nub inside the snout
  const tongue = new THREE.Group();
  tongue.position.set(0, -0.0088, SNOUT_Z - BONE_Z[0] - 0.004);
  const tongueGeo = mergeGeometries([
    tube(0, 0, 0, 0, 0.0008, 0.058, 0.0027, 0.0018, 7),
    tube(0, 0.0008, 0.058, 0.0062, 0.001, 0.078, 0.0015, 0.0004, 5),
    tube(0, 0.0008, 0.058, -0.0062, 0.001, 0.078, 0.0015, 0.0004, 5),
  ]);
  const tongueMesh = new THREE.Mesh(tongueGeo, tongueMat);
  tongue.add(tongueMesh);
  tongue.scale.z = 0.02;
  tongue.visible = false;
  head.add(tongue);

  // ---- legs, hung off the girdle bones so the girdles' swing carries them
  const legs = [];
  const mounts = [
    { front: true, bone: bones[3], x: 0.040, y: -0.010, z: 0.0, baseRoll: -0.15 },
    { front: false, bone: bones[5], x: 0.044, y: -0.008, z: 0.004, baseRoll: 0.0 },
  ];
  for (const m of mounts) {
    for (const side of [1, -1]) {
      const kit = legKit(m.front, side);
      const hip = new THREE.Group();
      hip.position.set(m.x * side, m.y, m.z);
      const baseYaw = side > 0 ? 0 : Math.PI;
      hip.rotation.set(0, baseYaw, m.baseRoll);
      const upper = new THREE.Mesh(kit.upper, limbMat);
      upper.castShadow = true;
      hip.add(upper);
      const knee = new THREE.Group();
      knee.position.set(kit.knee[0], kit.knee[1], kit.knee[2]);
      const lower = new THREE.Mesh(kit.lower, limbMat);
      lower.castShadow = true;
      knee.add(lower);
      hip.add(knee);
      const ankle = new THREE.Group();
      ankle.position.set(kit.ankle[0], kit.ankle[1], kit.ankle[2]);
      const foot = new THREE.Mesh(kit.foot, limbMat);
      foot.castShadow = true;
      ankle.add(foot);
      ankle.add(new THREE.Mesh(kit.claws, clawMat));
      knee.add(ankle);
      m.bone.add(hip);
      // diagonal couplets: a foreleg swings with the OPPOSITE hind leg, the
      // hind a beat behind it, which is the lateral-sequence walk every
      // lizard uses
      const phase = m.front ? (side > 0 ? 0 : Math.PI) : (side > 0 ? Math.PI : 0) + 0.35;
      legs.push({ hip, knee, ankle, front: m.front, side, baseYaw, baseRoll: m.baseRoll, phase });
    }
  }

  return {
    group, body, mesh, eyes, tongue, legs,
    bones: {
      head, neck: [bones[1], bones[2]], chest: bones[3], root: bones[4],
      pelvis: bones[5], tail: bones.slice(6),
    },
    standY: 0.098, // body axis over the ground on its feet
    flatY: 0.046,  // and with the belly on the sand
  };
}

// ------------------------------------------------------------------ pose
// The animation state both drivers keep. The brain writes the `want`
// fields and speed; poseMonitor eases the rest toward them and runs the
// gait, the tongue and the blinks. Everything random in here is
// Math.random(): the pose never touches a seeded stream.
export function monitorState() {
  return {
    speed: 0,           // m/s over the ground
    gait: Math.random() * Math.PI * 2,
    stride: 0,          // 0 standing, 1 walking (eased)
    flat: 0, wantFlat: 0,     // 1 = belly on the sand
    alert: 0, wantAlert: 0,   // 1 = head up on a stretched neck
    look: 0, wantLook: 0,     // head yaw off the body line
    pitch: 0, wantPitch: 0,   // head pitch on top of the carriage
    live: 1,            // 0 = frozen mid-anything
    flickRate: 0.6,     // tongue flicks per second
    tongueT: -1,        // clock of the current flick, -1 idle
    blinkT: 3 + Math.random() * 5, blink: 0,
  };
}

const smooth = (x) => { const t = THREE.MathUtils.clamp(x, 0, 1); return t * t * (3 - 2 * t); };

export function poseMonitor(parts, s, t, dt) {
  const ease = (cur, to, rate) => cur + (to - cur) * Math.min(dt * rate, 1);
  const live = s.live;
  const moving = s.speed > 0.02;
  // a frozen monitor holds whatever stride it was in; the head still comes up
  s.stride = ease(s.stride, moving ? 1 : 0, 6 * live);
  s.flat = ease(s.flat, s.wantFlat, 1.8);
  s.alert = ease(s.alert, s.wantAlert, 3);
  s.look = ease(s.look, s.wantLook, 2.5);
  s.pitch = ease(s.pitch, s.wantPitch, 2.5);

  // ---- the gait clock, paced so a planted foot roughly keeps still on the
  // ground: the hip swings A each way about a foot ~8.5 cm out from it
  const runK = THREE.MathUtils.clamp((s.speed - 0.45) / 0.9, 0, 1);
  const A = 0.6 + 0.3 * runK;
  if (moving) s.gait += dt * live * s.speed * Math.PI / (2 * A * 0.085);
  const st = s.stride * (1 - s.flat);
  const F = Math.cos(s.gait); // +1: the +x foreleg is fully forward
  const B = parts.bones;

  // ---- lateral flex. The side with its foreleg forward and hind leg back
  // is the long side, so the trunk bows OUT toward it and the head and the
  // tail base swing the other way (the head swings away from the reaching
  // foreleg); the tail trails the wave a bone at a time. Checked from above
  // in the viewer: the sign here is the one that makes that true.
  const kF = st * (0.11 + 0.05 * runK);
  const scan = Math.sin(t * 0.37) * 0.22 * (1 - st) * live * (1 - s.flat * 0.5);
  B.chest.rotation.y = kF * F;
  B.neck[1].rotation.y = kF * 0.8 * F;
  B.neck[0].rotation.y = kF * 0.7 * F;
  B.head.rotation.y = kF * 0.4 * F + s.look + scan;
  B.pelvis.rotation.y = -kF * 0.9 * F;
  const kT = st * (0.11 + 0.06 * runK);
  for (let i = 0; i < B.tail.length; i++) {
    const idle = Math.sin(t * 0.6 - i * 0.7) * 0.035 * (1 - st) * live * (1 - 0.7 * s.flat);
    B.tail[i].rotation.y = -kT * Math.cos(s.gait - 0.6 * (i + 1)) * (0.7 + 0.12 * i) + idle;
    // running, the tail comes up off the sand
    B.tail[i].rotation.x = 0.07 * runK * st * (i < 2 ? 1 : 0.25);
  }

  // ---- carriage: head up on the neck when alert, level and a little proud
  // of the back when walking, chin down when it lies flat
  const raise = THREE.MathUtils.clamp(s.alert + (1 - s.flat) * 0.35, 0, 1);
  const nod = Math.sin(s.gait * 2) * 0.025 * st;
  B.chest.rotation.x = -0.05 * raise;
  B.neck[1].rotation.x = -0.24 * raise;
  B.neck[0].rotation.x = -0.30 * raise + nod;
  B.head.rotation.x = 0.50 * raise - 0.05 * (1 - s.flat) + s.pitch;

  // ---- legs
  for (const l of parts.legs) {
    const f = l.side;
    const ph = s.gait + l.phase;
    const prot = A * Math.cos(ph);                              // + forward
    const lift = Math.pow(Math.max(0, -Math.sin(ph)), 1.4) * st; // the swing
    const flat = s.flat;
    // protraction about the vertical; lying flat the limbs trail back
    l.hip.rotation.y = l.baseYaw - f * (prot * st - 0.65 * flat);
    // roll: down for a high run, up to lift the swinging foot, and down onto
    // the sand when the belly is
    const roll = l.baseRoll - 0.32 * runK * st + lift * 0.5 + (-0.22 - l.baseRoll) * flat;
    l.hip.rotation.z = roll;
    l.knee.rotation.z = -roll * (1 - flat);          // the shin stays vertical
    l.knee.rotation.x = -f * 0.85 * lift + f * 1.45 * flat; // tuck, or fold back flat
    l.ankle.rotation.y = f * prot * st * 0.85;       // toes keep pointing forward
    l.ankle.rotation.x = -f * 1.2 * flat;
  }

  // ---- the tongue: out fast, two waggles, back in
  if (s.tongueT < 0) {
    if (live > 0.5 && s.flickRate > 0 && Math.random() < dt * s.flickRate) s.tongueT = 0;
  } else {
    s.tongueT += dt * live;
    if (s.tongueT > 0.5) s.tongueT = -1;
  }
  let k = 0, wag = 0;
  if (s.tongueT >= 0) {
    const T = s.tongueT;
    k = T < 0.1 ? smooth(T / 0.1) : T < 0.36 ? 1 : 1 - smooth((T - 0.36) / 0.14);
    wag = T > 0.08 && T < 0.4 ? Math.sin((T - 0.08) * 42) * 0.3 : 0;
  }
  parts.tongue.visible = k > 0.03;
  parts.tongue.scale.z = 0.02 + 0.98 * k;
  parts.tongue.rotation.x = -0.12 * k + wag;

  // ---- blinks
  s.blinkT -= dt;
  if (s.blinkT <= 0) { s.blink = 0.14; s.blinkT = 4 + Math.random() * 8; }
  if (s.blink > 0) s.blink -= dt;
  const lid = s.blink > 0 ? 0.18 : 1;
  for (const e of parts.eyes) e.scale.y = lid;

  // ---- the body over the ground: up on its legs, higher at a run, down on
  // the sand to bask, and a small two-beat bob to the walk
  parts.body.position.y = parts.standY + (parts.flatY - parts.standY) * s.flat
    + 0.016 * runK * st + Math.abs(Math.sin(s.gait)) * 0.004 * st;
  parts.body.rotation.z = Math.sin(s.gait) * 0.03 * st;
}
