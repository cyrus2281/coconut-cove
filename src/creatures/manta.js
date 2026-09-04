// The reef manta (Mobula alfredi) as an asset: a closed diamond shell lofted
// from the real planform, with the wingbeat, the wingtip curl, the mouth's
// gape and the tail's trail all in the vertex shader, and the two cephalic
// lobes rolled on the CPU between an open funnel and a pair of curled horns.
//
// What makes it a manta and not a big ray:
//
//   * the disc is far wider than it is long (3.6 m tip to tip against 1.9 m
//     nose to tail root), the leading edge sweeps back at about 37 degrees to
//     a POINTED tip and the trailing edge runs concave from the tip back to a
//     narrow tail root — a diamond, not the bluespotted ray's oval;
//   * the head is broad and flat and the mouth TERMINAL: a wide slot right
//     across the front, with a pale scoop behind it (alfredi's mouth is pale;
//     the oceanic manta's is dark), and the lips part on `gape`;
//   * two cephalic lobes at the mouth corners, paddles that unroll to funnel
//     plankton and roll into forward-pointing horns when it cruises;
//   * the eyes sit on the sides of the head at the lobe roots, looking out;
//   * a short whip tail with no sting, and a small dorsal fin at its root;
//   * dorsal charcoal to black with alfredi's soft pale shoulder patches
//     meeting in a Y, ventral white with dark trailing margins, five gill
//     slits a side and the spots between and behind them — the ID pattern,
//     drawn from a seed so every manta wears its own. `morph` paints the
//     black form: black above, black below but for a pale ventral blaze.
//
// Nose +x, origin at the disc's centre, like every fish here. world/manta.js
// drives the visits; the /components page shows one alone.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { uwAttach, UW_WPOS_VERT, UW_FRAG_DECL, UW_CAUSTIC_FRAG } from '../world/underwater.js';

export const MANTA_SPAN = 3.6;    // wingtip to wingtip, metres, at scale 1
const HW = MANTA_SPAN / 2;
const XF = 0.95;                  // the mouth line, metres ahead of the origin
const XT = -0.95;                 // the tail root
const TAIL_L = 1.35;
const XMIN = -1.05, XMAX = 1.42;  // the skin's planar projection, tail root to lobe tips
const TH = 0.19;                  // half-width of the head (span fraction)
const TS = 0.26;                  // the shoulder: where the wing's leading edge begins, behind the head
const TR = 0.08;                  // half-width of the body's rear lobe at the tail root
const TA = 0.24;                  // the axil: where the wing's trailing edge meets the body
const LOBE_L = 0.52, LOBE_W0 = 0.16, LOBE_T0 = 0.034;
const LOBE_ROOT = [0.76, -0.01, 0.30];

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ------------------------------------------------------------- the planform
// t is the span fraction (0 midline, 1 tip); the edges are x positions.
// The head is a broad block that stands ahead of the wings: its front is the
// mouth, its sides run back to the shoulders where the wings' leading edges
// begin and sweep to the tips. Behind, each wing's trailing edge curves
// forward into the body in a concave axil, and the body's own rear lobe
// (the pelvic region) runs on back to the tail root.
// Seen from above the wing is falcate: a near-straight leading edge swept
// back to a tip standing at 72% of the disc's length, and a trailing edge
// that bows FORWARD (concave) all the way from the axil to the tip, so the
// wing narrows into a sickle instead of a bat's triangle.
function xLE(t) {
  if (t <= TH) return XF - 0.14 * Math.pow(t / TH, 3);
  if (t <= TS) return 0.81 - 0.21 * sstep(TH, TS, t);
  const q = (t - TS) / (1 - TS);
  return 0.60 - 1.02 * q + 0.03 * Math.sin(Math.PI * q);
}
function xTE(t) {
  if (t <= TR) return XT + 0.12 * Math.pow(t / TR, 2);
  if (t <= TA) return -0.83 + 0.11 * Math.sqrt((t - TR) / (TA - TR)); // the concave axil
  const q = (t - TA) / (1 - TA);
  return -0.72 + 0.30 * q + 0.10 * Math.sin(Math.PI * q);
}
// half-thickness across the span: the body core, then a thin wing
const halfH = (t) => 0.20 * (1 - sstep(0.10, 0.40, t)) + 0.075 * Math.pow(1 - t, 1.3);
// chord section, 1 at its thickest (near 30% chord), 0 at both edges
const FOIL_N = Math.pow(0.29, 0.45) * Math.pow(0.71, 1.1);
const foil = (c) => (Math.pow(c, 0.45) * Math.pow(1 - c, 1.1)) / FOIL_N;
// the back is humped, the belly flatter, over the body only
const kTop = (t) => 1 + 0.15 * (1 - sstep(0.1, 0.45, t));
const kBot = (t) => 1 - 0.22 * (1 - sstep(0.1, 0.45, t));
const yTopAt = (x, t) => {
  const le = xLE(t), te = xTE(t);
  return halfH(t) * foil(clamp((le - x) / Math.max(le - te, 1e-4), 0, 1)) * kTop(t);
};

// the skin's planar projection: u across the span, v down the body, dorsal in
// the upper half of the sheet, ventral in the lower
const uvU = (z) => z / MANTA_SPAN + 0.5;
const uvV = (x, bottom) => (bottom ? 0.5 : 1) - 0.5 * ((XMAX - x) / (XMAX - XMIN));

// ------------------------------------------------------------ the geometry
// shell + fin + tail + eyes in one buffer; aWing = (span t, chord c, sheet)
// tells the shader how each vertex rides the beat (sheet ±1 is a lip)
const NT = 36, NC = 20;
function bodyGeometry() {
  const P = [], UV = [], WG = [], I = [];
  let base = 0;
  const push = (x, y, z, u, v, t, c, sh) => { P.push(x, y, z); UV.push(u, v); WG.push(t, c, sh); return base++; };

  // the shell, two sheets
  const rows = 2 * NT + 1, cols = NC + 1;
  for (const sheet of [0, 1]) {
    const first = base;
    for (let i = 0; i < rows; i++) {
      const s = -1 + i / NT, t = Math.abs(s), z = s * HW;
      const le = xLE(t), te = xTE(t), hh = halfH(t);
      for (let k = 0; k <= NC; k++) {
        const c = k / NC, x = le - (le - te) * c;
        const h = hh * foil(c);
        const y = sheet ? -h * kBot(t) : h * kTop(t);
        push(x, y, z, uvU(z), uvV(x, sheet), t, c, sheet ? -1 : 1);
      }
    }
    for (let i = 0; i < rows - 1; i++) {
      for (let k = 0; k < NC; k++) {
        const a = first + i * cols + k, b = a + 1, c2 = a + cols, d = c2 + 1;
        if (sheet) I.push(a, c2, b, b, c2, d);
        else I.push(a, b, c2, b, d, c2);
      }
    }
  }

  // the dorsal fin: a small swept triangle at the tail root, two faces
  {
    const y0 = yTopAt(-0.60, 0) - 0.004, y1 = yTopAt(-0.90, 0) - 0.004;
    for (const sd of [1, -1]) {
      const zo = sd * 0.007;
      const a = push(-0.60, y0, zo, 0.5, uvV(-0.60), 0, 0.85, 0);
      const b = push(-0.90, y1, zo, 0.5, uvV(-0.90), 0, 0.98, 0);
      const c = push(-0.83, 0.20, zo * 0.3, 0.5, uvV(-0.80), 0, 0.92, 0);
      if (sd > 0) I.push(a, c, b); else I.push(a, b, c);
    }
  }

  // the tail: a tapering whip trailing off the peduncle, drooping a little
  {
    const NS = 12, SIDES = 7;
    const first = base;
    for (let j = 0; j <= NS; j++) {
      const k = j / NS;
      const x = XT + 0.09 - k * TAIL_L;
      const r = 0.022 - 0.017 * k;
      const y = -0.01 - 0.03 * k - 0.10 * k * k;
      for (let m = 0; m <= SIDES; m++) {
        const th = (m / SIDES) * Math.PI * 2;
        push(x, y + r * Math.cos(th), r * Math.sin(th),
          0.002 + 0.011 * (m / SIDES), 0.55 + 0.4 * k, 0, 1, 0);
      }
    }
    for (let j = 0; j < NS; j++) {
      for (let m = 0; m < SIDES; m++) {
        const a = first + j * (SIDES + 1) + m, b = a + 1, c = a + SIDES + 1, d = c + 1;
        I.push(a, c, b, b, c, d);
      }
    }
  }

  // the eyes: dark beads at the head's front corners, at the lobe roots,
  // standing proud of the edge so they show from ahead and from the side;
  // they ride the head's own flap (their skin is a black patch on the sheet)
  {
    const R = 0.046;
    for (const sd of [1, -1]) {
      const cz = sd * 0.385, cx = xLE(Math.abs(cz) / HW) + 0.012, cy = -0.006;
      const first = base;
      const NR = 10, NSg = 8;
      for (let a = 0; a <= NR; a++) {
        const ph = (a / NR) * Math.PI;
        for (let b = 0; b <= NSg; b++) {
          const th = (b / NSg) * Math.PI * 2;
          push(cx + R * Math.sin(ph) * Math.cos(th), cy + R * 0.9 * Math.cos(ph),
            cz + R * 0.8 * Math.sin(ph) * Math.sin(th), 0.025, 0.555, 0.22, 0.03, 0);
        }
      }
      for (let a = 0; a < NR; a++) {
        for (let b = 0; b < NSg; b++) {
          const p = first + a * (NSg + 1) + b, q = p + 1, r = p + NSg + 1, s = r + 1;
          I.push(p, r, q, q, r, s);
        }
      }
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  g.setAttribute('aWing', new THREE.Float32BufferAttribute(WG, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  g.boundingSphere.radius += 1.2; // the beat carries the tips past the rest pose
  return g;
}

// the mouth: a pocket lining the inside of the head from lip to throat. Its
// rim sits exactly on the lip line (where the shell's two sheets meet), and
// it carries aWing like the shell so the same shader parts it with the lips:
// the roof rises with the upper lip, the floor drops with the lower, the
// throat stays. Across the mouth it is a slot, deepest at the middle and
// pinching shut at the corners under the lobe roots.
function mouthGeometry() {
  const NZ = 22, NA = 16, ZW = 0.355, DEPTH = 0.5;
  const P = [], UV = [], WG = [], I = [];
  for (let i = 0; i <= NZ; i++) {
    const z = -ZW + (i / NZ) * 2 * ZW;
    const t = Math.abs(z) / HW;
    const le = xLE(t), te = xTE(t);
    const open = Math.sqrt(Math.max(1 - (z / ZW) ** 2, 0));
    for (let k = 0; k <= NA; k++) {
      const th = (k / NA) * Math.PI;
      const x = le - Math.pow(Math.sin(th), 0.75) * DEPTH * open;
      const c = clamp((le - x) / Math.max(le - te, 1e-4), 0, 1);
      const h = halfH(t) * foil(c);
      const inset = 0.012 * Math.min(c * 30, 1); // flush at the rim, inside the sheets behind it
      const yT = h * kTop(t) - inset, yB = -h * kBot(t) + inset;
      const f = (1 - Math.cos(th)) / 2;
      P.push(x, yT + (yB - yT) * f, z);
      UV.push(k / NA, i / NZ);
      WG.push(t, c, clamp(Math.cos(th) * 1.5, -1, 1));
    }
  }
  for (let i = 0; i < NZ; i++) {
    for (let k = 0; k < NA; k++) {
      const a = i * (NA + 1) + k, b = a + 1, c = a + NA + 1, d = c + 1;
      I.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  g.setAttribute('aWing', new THREE.Float32BufferAttribute(WG, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0.7, 0, 0), 0.7);
  return g;
}

// ------------------------------------------------------------- the lobes
// Both lobes in one buffer, each a closed loft: a fleshy paddle, broad and
// thick where it grows out of the head's corner, thinning to a rounded tip,
// with a lens section so its edges are fine and its middle has meat. Its
// outer face wears the back's dark skin, its inner face the belly's white.
// lobeWrite poses it for a given curl: 0 is the feeding funnel (paddles
// held forward and down, faces to each other, curving in a little toward
// the tip), 1 rolls each into the forward-pointing horn of a cruising
// manta, the scroll tightening from an open trough at the root to a cone
// at the tip.
const LA = 14, LM = 12;
const _d = new THREE.Vector3(), _e1 = new THREE.Vector3(), _e2 = new THREE.Vector3(),
  _n = new THREE.Vector3(), _o = new THREE.Vector3(), _c = new THREE.Vector3(), _dir = new THREE.Vector3();
// half-width along the paddle: broad root, gentle taper, an elliptical tip
function lobeW(a) {
  const tip = a < 0.7 ? 1 : Math.sqrt(Math.max(1 - ((a - 0.7) / 0.3) ** 2, 0));
  return LOBE_W0 * (1 - 0.18 * a) * Math.max(tip, 0.03);
}
const lobeT = (a) => LOBE_T0 * Math.pow(1 - a, 0.9) + 0.005; // half-thickness

function lobeGeometry() {
  const ring = LM + 1, V = 2 * (LA + 1) * ring;
  const P = new Float32Array(V * 3), UV = [], WG = [], I = [];
  let base = 0;
  for (const sd of [1, -1]) {
    const first = base;
    for (let ia = 0; ia <= LA; ia++) {
      const a = ia / LA;
      // skin: sampled ahead of the lip line, so no lip paint crosses the lobe
      const x = LOBE_ROOT[0] + 0.14 + LOBE_L * a;
      for (let im = 0; im <= LM; im++) {
        const phi = (im / LM) * Math.PI * 2;
        const inward = Math.sin(phi) > 1e-6 || (im === LM);
        const z = sd * (LOBE_ROOT[2] + Math.cos(phi) * lobeW(a) * 0.35);
        UV.push(uvU(z), uvV(x, inward));
        WG.push(0.17, 0, 0);
        base++;
      }
    }
    for (let ia = 0; ia < LA; ia++) {
      for (let im = 0; im < LM; im++) {
        const p = first + ia * ring + im, q = p + 1, r = p + ring, s2 = r + 1;
        I.push(p, r, q, q, r, s2);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  g.setAttribute('aWing', new THREE.Float32BufferAttribute(WG, 3));
  g.setIndex(I);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(1.0, 0, 0), 1.0);
  return g;
}

function lobeWrite(geo, curl) {
  const P = geo.attributes.position.array;
  const k = clamp(curl, 0, 1);
  const step = LOBE_L / LA;
  let o = 0;
  for (const sd of [1, -1]) {
    // the root frame: the funnel paddle points forward and down and flares a
    // little outward; the horn points forward, level, converging slightly
    _d.set(1, -0.55 + 0.63 * k, sd * (0.18 - 0.22 * k)).normalize();
    // the paddle's width runs up, canted a touch when it is open
    _e1.set(0, 1, -sd * 0.25 * (1 - k));
    _e1.addScaledVector(_d, -_e1.dot(_d)).normalize();
    _e2.crossVectors(_d, _e1).multiplyScalar(-sd); // toward the mouth
    _c.set(LOBE_ROOT[0], LOBE_ROOT[1], sd * LOBE_ROOT[2]);
    for (let ia = 0; ia <= LA; ia++) {
      const a = ia / LA;
      // the open paddle curves in toward the funnel's centre along its length
      const bend = (1 - k) * 0.42 * a * a;
      _dir.copy(_d).multiplyScalar(Math.cos(bend)).addScaledVector(_e2, Math.sin(bend));
      if (ia) _c.addScaledVector(_dir, step);
      const w = lobeW(a), th = lobeT(a);
      // the scroll: an open trough at the root, a cone by the tip
      const kc = k * (0.7 + 0.95 * a);
      for (let im = 0; im <= LM; im++) {
        const phi = (im / LM) * Math.PI * 2;
        const b = Math.cos(phi);
        const lens = Math.sin(phi) * th * (1 - 0.35 * Math.abs(b));
        if (kc < 0.02) {
          _o.copy(_e1).multiplyScalar(w * b);
          _n.copy(_e2);
        } else {
          const thr = b * Math.PI * kc;
          const R = (w / (Math.PI * kc)) * (1 - 0.16 * Math.abs(thr) / Math.PI);
          _o.copy(_e1).multiplyScalar(R * Math.sin(thr)).addScaledVector(_e2, R * (1 - Math.cos(thr)));
          _n.copy(_e1).multiplyScalar(-Math.sin(thr)).addScaledVector(_e2, Math.cos(thr));
        }
        P[o++] = _c.x + _o.x + _n.x * lens;
        P[o++] = _c.y + _o.y + _n.y * lens;
        P[o++] = _c.z + _o.z + _n.z * lens;
      }
    }
  }
  geo.attributes.position.needsUpdate = true;
  geo.computeVertexNormals();
}

// ------------------------------------------------------------------ skins
// seeded value noise for the mottle; one small tile per skin
function noiseTile(rand, S = 128) {
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S), d = img.data;
  const G = 16, grid = new Float32Array(G * G);
  for (let i = 0; i < grid.length; i++) grid[i] = rand();
  const g = (a, b) => grid[((b % G + G) % G) * G + ((a % G + G) % G)];
  let o = 0;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      let v = 0, amp = 0.6, f = G / S;
      for (let oc = 0; oc < 3; oc++) {
        const fx = x * f, fy = y * f, xi = Math.floor(fx), yi = Math.floor(fy);
        const u = fx - xi, w = fy - yi, su = u * u * (3 - 2 * u), sw = w * w * (3 - 2 * w);
        const top = g(xi, yi) + (g(xi + 1, yi) - g(xi, yi)) * su;
        const bot = g(xi, yi + 1) + (g(xi + 1, yi + 1) - g(xi, yi + 1)) * su;
        v += (top + (bot - top) * sw) * amp;
        amp *= 0.5; f *= 2;
      }
      const k = Math.round(clamp(v / 1.05, 0, 1) * 255);
      d[o++] = k; d[o++] = k; d[o++] = k; d[o++] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

// the denticle grain, one tile for every manta of the session
let _grain = null;
function grainTexture() {
  if (_grain) return _grain;
  const c = noiseTile(mulberry32(90411), 256);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(9, 9);
  t.colorSpace = THREE.NoColorSpace;
  t.userData.shared = true;
  _grain = t;
  return t;
}

// The skin, painted in body metres: (x, z) → the dorsal or ventral half of a
// 1024 sheet. Every mark below is placed off the reference photos; the spots
// are this animal's own (patternSeed), the shape of the pale blaze on a black
// morph likewise.
export function mantaSkin(patternSeed, morph = false) {
  const S = 1024, HS = 512;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d');
  const rand = mulberry32(patternSeed);
  const px = (z) => (z / MANTA_SPAN + 0.5) * S;
  const py = (x, hf) => hf * HS + ((XMAX - x) / (XMAX - XMIN)) * HS;
  const M = S / MANTA_SPAN; // pixels per metre across, near enough down
  const tile = noiseTile(rand);

  // ---- dorsal: charcoal, mottled ----
  ctx.fillStyle = morph ? '#121517' : '#262c30';
  ctx.fillRect(0, 0, S, HS);
  ctx.globalAlpha = morph ? 0.14 : 0.24;
  ctx.globalCompositeOperation = 'overlay';
  for (let y = 0; y < HS; y += 256) for (let x = 0; x < S; x += 256) ctx.drawImage(tile, x, y, 256, 256);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  if (!morph) {
    // alfredi's shoulder patches: two soft pale sweeps from behind the eyes
    // back and out over the wing roots, their fronts meeting on the midline
    // in a shallow Y that fades toward the tail
    ctx.save();
    ctx.filter = 'blur(22px)'; // dust, not paint: no edge anywhere on the patch
    for (const sd of [1, -1]) {
      // a soft wedge: broad over the wing root, drawn to a point behind the eye
      ctx.fillStyle = 'rgba(146,156,160,0.5)';
      ctx.beginPath();
      ctx.moveTo(px(sd * 0.12), py(0.70, 0));
      ctx.quadraticCurveTo(px(sd * 0.42), py(0.30, 0), px(sd * 0.92), py(-0.12, 0));
      ctx.lineTo(px(sd * 0.86), py(-0.38, 0));
      ctx.quadraticCurveTo(px(sd * 0.40), py(0.02, 0), px(sd * 0.16), py(0.28, 0));
      ctx.closePath();
      ctx.fill();
    }
    // the stem of the Y, fading back along the midline
    const yg = ctx.createLinearGradient(0, py(0.72, 0), 0, py(0.0, 0));
    yg.addColorStop(0, 'rgba(146,156,160,0.55)');
    yg.addColorStop(1, 'rgba(146,156,160,0)');
    ctx.fillStyle = yg;
    ctx.fillRect(px(-0.09), py(0.72, 0), px(0.09) - px(-0.09), py(0.0, 0) - py(0.72, 0));
    ctx.restore(); // drops the blur filter with the rest
    // the white underside wraps a hair over the leading edge
    ctx.lineCap = 'butt';
    ctx.strokeStyle = 'rgba(205,212,212,0.42)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    for (let i = 0; i <= 40; i++) {
      const t = TH + (i / 40) * (1 - TH);
      const X = px(HW * t), Y = py(xLE(t), 0);
      if (i) ctx.lineTo(X, Y); else ctx.moveTo(X, Y);
    }
    ctx.moveTo(0, 0);
    for (let i = 0; i <= 40; i++) {
      const t = TH + (i / 40) * (1 - TH);
      const X = px(-HW * t), Y = py(xLE(t), 0);
      if (i) ctx.lineTo(X, Y); else ctx.moveTo(X, Y);
    }
    ctx.stroke();
  }
  // the eyes' patch (the beads read their colour from here)
  ctx.fillStyle = '#07090b';
  ctx.fillRect(0.018 * S, (1 - 0.565) * S, 0.016 * S, 0.02 * S);
  // the tail's strip
  ctx.fillStyle = morph ? '#101315' : '#2b3236';
  ctx.fillRect(0, (1 - 0.96) * S, 0.016 * S, 0.42 * S);

  // ---- ventral ----
  ctx.fillStyle = morph ? '#15181a' : '#eceee8';
  ctx.fillRect(0, HS, S, HS);
  ctx.globalAlpha = 0.16;
  ctx.globalCompositeOperation = 'overlay';
  for (let y = HS; y < S; y += 256) for (let x = 0; x < S; x += 256) ctx.drawImage(tile, x, y, 256, 256);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;

  // the trailing margins of the wings are charcoal underneath, widest toward
  // the tips, and the tips themselves are smudged dark
  const dark = morph ? 'rgba(6,7,8,' : 'rgba(48,54,58,';
  const margin = (alpha, widen) => {
    ctx.fillStyle = dark + alpha + ')';
    for (const sd of [1, -1]) {
      ctx.beginPath();
      for (let i = 0; i <= 40; i++) {
        const t = TA + (i / 40) * (1 - TA);
        const X = px(sd * HW * t), Y = py(xTE(t), 1);
        if (i) ctx.lineTo(X, Y); else ctx.moveTo(X, Y);
      }
      for (let i = 40; i >= 0; i--) {
        const t = TA + (i / 40) * (1 - TA), q = (t - TA) / (1 - TA);
        const w = widen * (0.05 + 0.13 * q) * (1 - Math.pow(q, 6));
        ctx.lineTo(px(sd * HW * t), py(xTE(t) + w, 1));
      }
      ctx.closePath();
      ctx.fill();
    }
  };
  if (!morph) {
    margin(0.3, 1.8);
    margin(0.85, 1.0);
    for (const sd of [1, -1]) {
      const g = ctx.createRadialGradient(px(sd * 1.72), py(-0.45, 1), 0, px(sd * 1.72), py(-0.45, 1), 0.5 * M);
      g.addColorStop(0, 'rgba(48,54,58,0.55)');
      g.addColorStop(1, 'rgba(48,54,58,0)');
      ctx.fillStyle = g;
      ctx.fillRect(px(sd * 1.72) - 0.5 * M, py(-0.45, 1) - 0.5 * M, M, M);
    }
  }

  // black morph: a pale blaze down the middle of the belly, its extent this
  // animal's own, and the gills and spots drawn dark over it
  let blaze = null;
  if (morph) {
    const k = 0.7 + rand() * 0.5, k2 = 0.5 + rand() * 1.1;
    blaze = { k, k2 };
    ctx.save();
    ctx.shadowColor = 'rgba(232,234,226,0.8)';
    ctx.shadowBlur = 14;
    ctx.fillStyle = '#e4e6df';
    ctx.beginPath();
    ctx.moveTo(px(0), py(0.94, 1));
    ctx.lineTo(px(0.26 * k), py(0.72, 1));
    ctx.lineTo(px(0.22 * k), py(0.25, 1));
    ctx.lineTo(px(0.11), py(-0.22 * k2, 1));
    ctx.lineTo(px(0), py(-0.36 * k2, 1));
    ctx.lineTo(px(-0.11), py(-0.22 * k2, 1));
    ctx.lineTo(px(-0.22 * k), py(0.25, 1));
    ctx.lineTo(px(-0.26 * k), py(0.72, 1));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // five gill slits a side, curving back and out from the throat
  ctx.lineCap = 'round';
  for (const sd of [1, -1]) {
    [0.50, 0.37, 0.24, 0.12, 0.01].forEach((x, i) => {
      const len = 0.19 + 0.02 * Math.sin(i * 1.3);
      ctx.strokeStyle = 'rgba(26,30,34,0.92)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(px(sd * 0.09), py(x, 1));
      ctx.quadraticCurveTo(px(sd * (0.09 + len * 0.55)), py(x - 0.015, 1), px(sd * (0.09 + len)), py(x - 0.055, 1));
      ctx.stroke();
      ctx.strokeStyle = morph ? 'rgba(90,96,100,0.35)' : 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px(sd * 0.09), py(x + 0.012, 1));
      ctx.quadraticCurveTo(px(sd * (0.09 + len * 0.55)), py(x - 0.003, 1), px(sd * (0.09 + len)), py(x - 0.043, 1));
      ctx.stroke();
    });
  }

  // the spots: the ID pattern. Between and behind the gill slits mostly, a
  // cluster on the lower belly, a few strays out on the wings; round ones,
  // ovals, the odd smudge
  const nSpots = morph ? 4 + Math.floor(rand() * 6) : 20 + Math.floor(rand() * 34);
  for (let i = 0; i < nSpots; i++) {
    const pick = rand();
    let x, z;
    if (morph) {
      x = -0.25 * blaze.k2 + rand() * 0.95;
      z = (rand() - 0.5) * 0.36 * blaze.k;
    } else if (pick < 0.55) {
      x = -0.15 + rand() * 0.63;
      z = (rand() < 0.5 ? -1 : 1) * (0.04 + rand() * 0.36);
    } else if (pick < 0.85) {
      x = -0.85 + rand() * 0.70;
      z = (rand() - 0.5) * 0.56;
    } else {
      const t = 0.3 + rand() * 0.55, sd = rand() < 0.5 ? -1 : 1;
      z = sd * HW * t;
      x = xTE(t) + 0.15 + rand() * Math.max(xLE(t) - xTE(t) - 0.25, 0.05);
    }
    const r = (0.012 + Math.pow(rand(), 1.6) * 0.055) * M;
    const asp = 0.55 + rand() * 0.45, rot = rand() * Math.PI;
    const smudge = rand() < 0.2;
    ctx.save();
    ctx.translate(px(z), py(x, 1));
    ctx.rotate(rot);
    if (smudge) { ctx.shadowColor = 'rgba(34,40,44,0.9)'; ctx.shadowBlur = r * 1.2; }
    ctx.fillStyle = `rgba(30,36,40,${smudge ? 0.45 : 0.72 + rand() * 0.24})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, r, r * asp, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // the upper lip: the belly's white wraps a hair over the mouth's edge
  // (alfredi's mouth is pale, birostris's is dark), no more than a hair
  ctx.strokeStyle = morph ? 'rgba(120,124,120,0.4)' : 'rgba(214,216,208,0.6)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (let i = 0; i <= 24; i++) {
    const t = -TH + (i / 24) * 2 * TH;
    const X = px(HW * t), Y = py(xLE(Math.abs(t)), 0) + 1;
    if (i) ctx.lineTo(X, Y); else ctx.moveTo(X, Y);
  }
  ctx.stroke();

  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// the inside of the mouth (u runs upper lip → throat → lower lip, v across):
// pale wet tissue at both lips, the roof a shade darker than the floor, a
// dark throat, and the gill arches standing in it as five soft bars a side
function mouthSkin(morph) {
  const W = 256, H = 128;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, W, 0);
  const k = morph ? 0.62 : 1;
  const col = (r, gg, b) => `rgb(${Math.round(r * k)},${Math.round(gg * k)},${Math.round(b * k)})`;
  g.addColorStop(0, col(205, 209, 202));
  g.addColorStop(0.18, col(150, 154, 150));
  g.addColorStop(0.42, col(72, 76, 76));
  g.addColorStop(0.58, col(72, 76, 76));
  g.addColorStop(0.82, col(176, 180, 172));
  g.addColorStop(1, col(210, 214, 206));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // the corners close in shadow
  for (const [x0, x1] of [[0, H * 0.22], [H, H * 0.78]]) {
    const cg = ctx.createLinearGradient(0, x0, 0, x1);
    cg.addColorStop(0, 'rgba(20,22,22,0.55)');
    cg.addColorStop(1, 'rgba(20,22,22,0)');
    ctx.fillStyle = cg;
    ctx.fillRect(0, Math.min(x0, x1), W, Math.abs(x1 - x0));
  }
  // the arches: bars from roof to floor, a side each, bowing toward the middle
  ctx.lineCap = 'round';
  for (const sd of [1, -1]) {
    for (let j = 0; j < 5; j++) {
      const v = H * (0.5 + sd * (0.11 + j * 0.075));
      const bow = sd * (6 + j * 2);
      ctx.strokeStyle = 'rgba(28,31,31,0.55)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(W * 0.30, v);
      ctx.quadraticCurveTo(W * 0.5, v - bow, W * 0.70, v);
      ctx.stroke();
      ctx.strokeStyle = `rgba(${Math.round(150 * k)},${Math.round(154 * k)},${Math.round(150 * k)},0.7)`;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(W * 0.31, v + sd);
      ctx.quadraticCurveTo(W * 0.5, v - bow + sd, W * 0.69, v + sd);
      ctx.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ------------------------------------------------------------- materials
// the beat, the tip curl, the lips and the tail all live in the vertex
// shader; the spanwise slope of the beat is applied to the normal too, so a
// bent wing shades as a bent wing
const DEFORM_GLSL = /* glsl */ `
uniform float uBeat;
uniform float uAmp;
uniform float uGape;
attribute vec3 aWing;
void mantaDeform(in vec3 p, in vec3 w, out vec3 d, out float gz) {
  float t = w.x, c = w.y;
  float sgn = p.z < 0.0 ? -1.0 : 1.0;
  float tt = max(t, 1e-4);
  // a wave travelling out along the span and back along the chord
  float ph = uBeat - 0.55 * t - 0.5 * c;
  float s = sin(ph), cs = cos(ph);
  float env = pow(tt, 1.65) * 0.92 * uAmp;
  float dy = env * s;
  // the tips curl up and fold in at the top of the upstroke
  float up = max(sin(ph + 0.35), 0.0);
  float tipK = pow(tt, 5.0) * up * uAmp;
  dy += tipK * 0.28;
  float dz = -sgn * tipK * 0.14;
  float dEdt = 1.65 * pow(tt, 0.65) * 0.92 * uAmp * s - env * cs * 0.55
    + 5.0 * pow(tt, 4.0) * up * uAmp * 0.28;
  gz = dEdt * sgn / ${HW.toFixed(3)};
  // the lips part
  float lip = smoothstep(0.55, 0.9, p.x) * (1.0 - smoothstep(0.29, 0.345, abs(p.z)));
  dy += w.z * uGape * 0.12 * lip;
  // the tail trails the beat
  if (p.x < ${XT.toFixed(3)}) {
    float k = (${XT.toFixed(3)} - p.x) / ${TAIL_L.toFixed(3)};
    dz += 0.06 * k * k * sin(uBeat * 1.15 + k * 3.0);
    dy -= 0.03 * k * k * sin(uBeat * 0.7 + 1.0);
  }
  d = vec3(0.0, dy, dz);
}
`;

function bodyMaterial(map, U, { bump = true, roughness = 0.58 } = {}) {
  const mat = new THREE.MeshPhysicalMaterial({
    map, bumpMap: bump ? grainTexture() : null, bumpScale: 0.0035,
    roughness, metalness: 0, clearcoat: 0.28, clearcoatRoughness: 0.55,
    // a thin shell: the parted lips look into it and the lobes are sheets
    side: THREE.DoubleSide,
  });
  mat.onBeforeCompile = (shader) => {
    uwAttach(shader);
    shader.uniforms.uBeat = U.uBeat;
    shader.uniforms.uAmp = U.uAmp;
    shader.uniforms.uGape = U.uGape;
    shader.vertexShader = 'varying vec3 vWPos;\n' + DEFORM_GLSL + shader.vertexShader
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
      { vec3 md; float mg; mantaDeform(position, aWing, md, mg);
        objectNormal = normalize(objectNormal - vec3(0.0, 0.0, mg) * objectNormal.y); }`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      { vec3 md; float mg; mantaDeform(position, aWing, md, mg); transformed += md; }`)
      .replace('#include <project_vertex>', `#include <project_vertex>
      ${UW_WPOS_VERT}`);
    shader.fragmentShader = UW_FRAG_DECL + shader.fragmentShader
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      ${UW_CAUSTIC_FRAG}`);
  };
  mat.customProgramCacheKey = () => 'uw-manta-body';
  return mat;
}

// the clean points: where a cleaner wrasse works a hovering manta, in the
// animal's own space (the brain carries them into the world). Gills and
// throat on the belly, the mouth corners, the wing roots on the back.
export const MANTA_CLEAN_POINTS = [
  [0.25, -0.13, 0.22], [0.25, -0.13, -0.22], [0.12, -0.13, 0.28], [0.12, -0.13, -0.28],
  [0.55, -0.10, 0.12], [0.55, -0.10, -0.12], [-0.30, -0.12, 0.0],
  [0.90, -0.02, 0.22], [0.90, -0.02, -0.22], [0.10, 0.19, 0.38], [0.10, 0.19, -0.38],
];

// ------------------------------------------------------------------ the rig
// Returns the manta in its own space plus the drive: `beat` is the wingbeat
// phase in cycles, `amp` the stroke (1 full, ~0 a glide), `curl` rolls the
// lobes (0 funnel, 1 horns), `gape` parts the mouth (0..1).
export function buildMantaMesh({ patternSeed = 2281, morph = false } = {}) {
  const group = new THREE.Group();
  group.name = 'manta-rig';
  const U = { uBeat: { value: 0 }, uAmp: { value: 1 }, uGape: { value: 0 } };
  const skin = mantaSkin(patternSeed, morph);
  const body = bodyMaterial(skin, U);

  const shell = new THREE.Mesh(bodyGeometry(), body);
  shell.name = 'manta-body';
  group.add(shell);

  const lobeGeo = lobeGeometry();
  let curlNow = -1;
  const lobes = new THREE.Mesh(lobeGeo, body);
  lobes.name = 'manta-lobes';
  group.add(lobes);

  // the lining rides the same shader as the shell so its rim stays on the lips
  const mouth = new THREE.Mesh(mouthGeometry(), bodyMaterial(mouthSkin(morph), U, { bump: false, roughness: 0.7 }));
  mouth.name = 'manta-mouth';
  group.add(mouth);

  function update({ beat = 0, amp = 1, curl = 0.9, gape = 0 } = {}) {
    U.uBeat.value = beat * Math.PI * 2;
    U.uAmp.value = amp;
    U.uGape.value = clamp(gape, 0, 1);
    if (Math.abs(curl - curlNow) > 0.004) {
      curlNow = curl;
      lobeWrite(lobeGeo, curl);
    }
  }

  update({ beat: 0, amp: 1, curl: 0.9, gape: 0 });
  // how far it reaches above and below its centre at rest, wings flat: the
  // brain pads this for the beat before handing it to the swim clamps
  const box = new THREE.Box3().setFromObject(group);
  const extent = { up: box.max.y, down: -box.min.y };
  return { group, update, extent, morph, materials: { body } };
}
