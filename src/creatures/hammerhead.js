// The scalloped hammerhead (Sphyrna lewini) as an asset. The body plan is the
// blacktip's — superelliptic ribs lofted along the spine, seven foil fins,
// a painted countershaded hide — but built the way the dolphin is built
// rather than the way the blacktip is: the whole animal is ONE geometry
// (hull, cephalofoil, fins and eyes merged) that flexes in the vertex shader,
// so a school of eight is one InstancedMesh, one material and one draw
// call. A blacktip rig rewrites nine thousand vertices on the CPU per animal
// per frame, which two can afford and eight circling in the fog cannot.
//
// The cephalofoil is the whole point, and it comes out of the loft itself:
// the first ribs are wide, thin blades (a lens in section, thicker in the
// middle than at the tips) rather than a converging nose, and every rib
// point in the head is sheared back along the spine by a function of how
// far out along the blade it sits — the overall arch that sets the tips
// behind the centre, the deep median notch, and the two shallower lateral
// indentations either side of it. That front edge IS the scallop. The eyes
// are lacquered balls on the tips, the nostrils and their prenarial grooves
// sit just inside them on the underside, and the mouth is a broad arch well
// back under the head.
//
// Nose +x, origin at mid-length, like every fish here. Sizes are fractions
// of the total length so the school can carry 2.5 to 3.5 m animals off one
// buffer. world/hammerheads.js drives the school; the /components page shows
// one alone (cruise / turn / scan).

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../core/rng.js';
import {
  uwAttach, UW_WPOS_VERT, UW_FRAG_DECL, UW_CAUSTIC_FRAG,
} from '../world/underwater.js';

export const HAMMERHEAD_LEN = 3.0;          // nose to tail tip, metres, at scale 1
const L = HAMMERHEAD_LEN;
const NS = 150, NR = 56, RW = NR + 1;       // spine slices, girth ring
const TC = 0.725;                           // the peduncle: both caudal lobes root here
// The hull owns the top of the skin; the fin and eye patches sit in the
// strip under it (see PATCH below).
const BODY_V = 0.88;

const AX_X = new THREE.Vector3(1, 0, 0), AX_Y = new THREE.Vector3(0, 1, 0),
  AX_Z = new THREE.Vector3(0, 0, 1);

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
function smoothstep(a, b, x) { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }

// monotone cubic hermite through [[x,y],...]: profile curves that never
// overshoot between the stations they are given
function curve(pts) {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), n = xs.length, m = new Array(n);
  for (let i = 0; i < n; i++) {
    if (i === 0) m[i] = (ys[1] - ys[0]) / (xs[1] - xs[0]);
    else if (i === n - 1) m[i] = (ys[n - 1] - ys[n - 2]) / (xs[n - 1] - xs[n - 2]);
    else m[i] = (ys[i + 1] - ys[i - 1]) / (xs[i + 1] - xs[i - 1]);
  }
  for (let i = 0; i < n - 1; i++) {
    const d = (ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]);
    if (d === 0) { m[i] = 0; m[i + 1] = 0; } else {
      const a = m[i] / d, b = m[i + 1] / d, s = Math.hypot(a, b);
      if (s > 3) { m[i] = (3 * a / s) * d; m[i + 1] = (3 * b / s) * d; }
    }
  }
  return function (x) {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (i < n - 2 && x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], s = (x - xs[i]) / h, s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * ys[i] + (s3 - 2 * s2 + s) * h * m[i]
      + (-2 * s3 + 3 * s2) * ys[i + 1] + (s3 - s2) * h * m[i + 1];
  };
}

// seeded value noise, period 256 on both axes so the girth wrap has no seam
const GN = 256, grid = new Float32Array(GN * GN);
{
  const rnd = mulberry32(5521);
  for (let i = 0; i < grid.length; i++) grid[i] = rnd();
}
function nz(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const g = (a, b) => grid[((b & 255) << 8) + (a & 255)];
  const a = g(xi, yi), b = g(xi + 1, yi), c = g(xi, yi + 1), d = g(xi + 1, yi + 1);
  const top = a + (b - a) * u;
  return top + ((c + (d - c) * u) - top) * v;
}
const fbm = (x, y) => 0.58 * nz(x, y) + 0.28 * nz(x * 2, y * 2) + 0.14 * nz(x * 4, y * 4);

// ------------------------------------------------------------- body profiles
// Every value is a fraction of the total length; t runs 0 at the front of the
// head to 1 at the tip of the upper caudal lobe. Compagno gives the head 24
// to 30% of the length across (mode 27%), a slender trunk next to a reef
// shark's, a peduncle at about three quarters and an upper caudal lobe near
// 28% of the length; these tables are that animal.
//
// The head plateaus at full width from the front edge back to t = 0.08 and
// then sweeps in to the neck by 0.14: that collapse of the width IS the
// posterior margin of the cephalofoil, and the shear below sets its angle.
const halfW = curve([[0, 0.132], [0.02, 0.135], [0.05, 0.135], [0.08, 0.132], [0.10, 0.118],
  [0.12, 0.088], [0.14, 0.064], [0.17, 0.056], [0.22, 0.060], [0.30, 0.067], [0.38, 0.066],
  [0.46, 0.060], [0.54, 0.051], [0.62, 0.040], [0.68, 0.030], [0.725, 0.020], [0.78, 0.012],
  [0.85, 0.007], [0.92, 0.0038], [0.97, 0.0016], [1, 0.0004]]);
// the head is a blade: a hair thick at the front margin, six centimetres at
// the eyes, thickening steadily into the trunk behind the neck
const halfH = curve([[0, 0.0008], [0.006, 0.006], [0.015, 0.011], [0.03, 0.016], [0.06, 0.023],
  [0.09, 0.030], [0.12, 0.040], [0.15, 0.050], [0.20, 0.062], [0.28, 0.075], [0.36, 0.078],
  [0.44, 0.073], [0.52, 0.064], [0.60, 0.053], [0.67, 0.041], [0.725, 0.028], [0.78, 0.018],
  [0.85, 0.010], [0.92, 0.005], [0.97, 0.002], [1, 0.0005]]);
// the spine's rest line: the head hangs a touch below the trunk's axis, and
// past the peduncle the hull climbs the upper caudal lobe at 25 degrees
const ycC = curve([[0, -0.012], [0.05, -0.010], [0.12, -0.004], [0.25, 0.004], [0.45, 0.005],
  [0.60, 0.003], [0.70, 0], [0.725, 0], [0.80, 0.034], [0.90, 0.081], [1, 0.127]]);
// superellipse exponents: the blade of the head is a flat lens (thickest in
// the middle, thinning to the tips), the trunk a keeled oval over a rounder
// belly
const nTopC = curve([[0, 2.6], [0.10, 2.6], [0.16, 2.35], [0.3, 2.25], [0.7, 2.2], [1, 2.1]]);
const nBotC = curve([[0, 2.6], [0.10, 2.7], [0.16, 2.6], [0.3, 2.45], [0.7, 2.35], [1, 2.2]]);

// The cephalofoil's front margin, as how far back (fraction of L) a rib point
// at lateral fraction zn (0 centre, ±1 the tips) is sheared: the broad arch
// that sets the tips behind the centre, the deep median indentation, and the
// two shallower indentations either side that give the species its name.
function scallop(zn) {
  const a = Math.abs(zn);
  const arch = 0.048 * Math.pow(a, 2.0);
  const notch = 0.014 * Math.exp(-(zn * zn) / (0.075 * 0.075));
  const lat = 0.009 * Math.exp(-((a - 0.40) * (a - 0.40)) / (0.08 * 0.08));
  return arch + notch + lat;
}
// how much of that shear a rib at station t still carries: all of it at the
// front edge, none by the neck, so the head behind the margin stays solid
const shearK = (t) => 1 - smoothstep(0, 0.10, t);

// countershading boundary, as a circumferential position: 0 is the dorsal
// ridge, 0.5 the belly midline. Over the head it sits on the blade's edge
// (u = 0.25 is the lateral extreme of a rib), then rides the flank.
const bnd = curve([[0, 0.255], [0.08, 0.258], [0.11, 0.29], [0.16, 0.34], [0.25, 0.365],
  [0.45, 0.385], [0.65, 0.405], [0.85, 0.43], [1, 0.46]]);

// ---------------------------------------------------------------- the skin
// One hide for the school (the reef fish get 512x256; the shark family gets
// 512x1024): grey-bronze over white, the boundary riding the flank, five
// gill slits, the arched mouth under the head, nostrils and prenarial
// grooves on the front margin, ampullae stippling the whole underside of the
// cephalofoil, and a denticle bump map under it all. The strip below the body
// holds the fin patches (a dorsal tone, the pectoral underside with its dusky
// tip, a pale ventral tone) and the eye.
const SKIN_W = 512, SKIN_H = 1024;
const PATCH_V0 = 0.905, PATCH_V1 = 0.995;
const PATCH = {
  finTop: [0.01, 0.19],   // grey-bronze, darkening to the trailing edge
  pectBot: [0.21, 0.39],  // white with the dusky tip
  pale: [0.41, 0.59],     // cream, for the undersides
  eye: [0.81, 0.99],      // pole (v = 1) is the pupil
};

function hammerheadSkin() {
  const W = SKIN_W, H = SKIN_H, SK = W / 1024;
  const HB = Math.round(H * BODY_V);        // the body's rows
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(W, H), d = img.data;
  const cTop = [0x54, 0x52, 0x46], cMid = [0x7f, 0x79, 0x68], cLow = [0x9f, 0x98, 0x87];
  const cBrd = [0xd3, 0xcf, 0xc3], cBel = [0xf1, 0xee, 0xe6];
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  let o = 0;
  for (let py = 0; py < HB; py++) {
    const v = py / (HB - 1), b = bnd(v);
    // the front margin of the head reads a shade darker and more olive from
    // above, the way the blade's edge does in every photograph
    const edgeK = 1 - 0.16 * (1 - smoothstep(0, 0.012, v));
    for (let px = 0; px < W; px++) {
      const u = px / W, a = u <= 0.5 ? u : 1 - u;
      const n = fbm(u * 256, v * 512), nf = nz(u * W, v * H);
      const q = Math.min(1, a / b);
      let col = q < 0.6 ? mix(cTop, cMid, q / 0.6) : mix(cMid, cLow, (q - 0.6) / 0.4);
      const qb = clamp((a - b) / (0.5 - b), 0, 1);
      const ven = mix(cBrd, cBel, smoothstep(0, 0.5, qb));
      const m = smoothstep(b - 0.02, b + 0.012, a);
      col = mix(col, ven, m);
      const k = (1 + (n - 0.5) * 0.15 * (1 - m * 0.75)) * (1 + (nf - 0.5) * 0.05)
        * (1 - (1 - edgeK) * (1 - m));
      d[o++] = clamp(col[0] * k, 0, 255);
      d[o++] = clamp(col[1] * k, 0, 255);
      d[o++] = clamp(col[2] * k, 0, 255);
      d[o++] = 255;
    }
  }
  // the patch strip: filled below, once the pixel pass is down
  for (; o < d.length; o += 4) { d[o] = 0x7a; d[o + 1] = 0x74; d[o + 2] = 0x64; d[o + 3] = 255; }
  ctx.putImageData(img, 0, 0);

  // features are drawn once on the left flank, then mirrored across the girth
  const fx = document.createElement('canvas');
  fx.width = W; fx.height = H;
  const f = fx.getContext('2d');
  const rand = mulberry32(9127);
  const Y = (t) => t * BODY_V * H; // a station on the body, in canvas rows
  f.lineCap = 'round';
  // five gill slits with pale lips, the last two over the pectoral base
  const gv = [0.150, 0.166, 0.181, 0.196, 0.210], gl = [1, 0.98, 0.95, 0.88, 0.80];
  for (let i = 0; i < 5; i++) {
    const y = Y(gv[i]), a0 = 0.200, a1 = a0 + 0.082 * gl[i];
    f.beginPath();
    f.moveTo(a0 * W, y - 0.0016 * H);
    f.bezierCurveTo((a0 + 0.028) * W, y + 0.0014 * H, (a1 - 0.024) * W, y + 0.0044 * H, a1 * W, y + 0.0066 * H);
    f.strokeStyle = 'rgba(44,41,35,.82)'; f.lineWidth = 4.2 * SK; f.stroke();
    f.beginPath();
    f.moveTo(a0 * W, y + 0.0020 * H);
    f.bezierCurveTo((a0 + 0.028) * W, y + 0.0050 * H, (a1 - 0.024) * W, y + 0.0080 * H, a1 * W, y + 0.0102 * H);
    f.strokeStyle = 'rgba(224,218,204,.28)'; f.lineWidth = 2.8 * SK; f.stroke();
  }
  // the mouth: a broad arch under the head, its corners well back and set
  // about 40% of the way out along the blade
  {
    const ya = Y(0.068), yc = Y(0.106), uc = 0.378;
    f.beginPath();
    f.moveTo(0.5 * W, ya);
    f.bezierCurveTo(0.455 * W, ya + 0.0015 * H, (uc + 0.022) * W, yc - 0.012 * H, uc * W, yc);
    f.lineTo((uc + 0.008) * W, yc + 0.0035 * H);
    f.bezierCurveTo((uc + 0.030) * W, yc - 0.0065 * H, 0.462 * W, ya + 0.0072 * H, 0.5 * W, ya + 0.0062 * H);
    f.closePath();
    f.fillStyle = 'rgba(36,31,26,.92)'; f.fill();
    f.beginPath();
    f.moveTo(0.5 * W, ya - 0.0008 * H);
    f.bezierCurveTo(0.455 * W, ya + 0.0007 * H, (uc + 0.022) * W, yc - 0.013 * H, uc * W, yc - 0.001 * H);
    f.strokeStyle = 'rgba(226,220,206,.32)'; f.lineWidth = 2 * SK; f.stroke();
    // labial furrow at the corner
    f.beginPath(); f.moveTo(uc * W, yc + 0.001 * H); f.lineTo((uc - 0.006) * W, yc + 0.006 * H);
    f.strokeStyle = 'rgba(70,63,54,.5)'; f.lineWidth = 2.4 * SK; f.stroke();
  }
  // the nostril: a slit on the underside just in from the tip, with the long
  // prenarial groove running inward along the front margin
  f.beginPath();
  f.moveTo(0.280 * W, Y(0.008)); f.quadraticCurveTo(0.293 * W, Y(0.013), 0.306 * W, Y(0.011));
  f.strokeStyle = 'rgba(40,36,30,.85)'; f.lineWidth = 4 * SK; f.stroke();
  f.beginPath();
  f.moveTo(0.308 * W, Y(0.008)); f.quadraticCurveTo(0.34 * W, Y(0.006), 0.372 * W, Y(0.0065));
  f.strokeStyle = 'rgba(72,66,56,.42)'; f.lineWidth = 2.2 * SK; f.stroke();
  // the eye's socket shading on the blade's tip, top and bottom (the ball
  // itself is geometry, on the strip below)
  for (const uy of [0.25]) {
    f.save();
    f.translate(uy * W, Y(0.055)); f.scale(1.0, 1.6);
    const eg = f.createRadialGradient(0, 0, 2 * SK, 0, 0, 0.026 * W);
    eg.addColorStop(0, 'rgba(40,36,30,.55)');
    eg.addColorStop(0.6, 'rgba(60,55,47,.22)');
    eg.addColorStop(1, 'rgba(60,55,47,0)');
    f.fillStyle = eg;
    f.beginPath(); f.arc(0, 0, 0.026 * W, 0, Math.PI * 2); f.fill();
    f.restore();
  }
  // ampullae of Lorenzini: the whole underside of the cephalofoil is
  // stippled with them, densest along the front margin, and a scatter along
  // the top of the margin too
  for (let i = 0; i < 900; i++) {
    const t = Math.pow(rand(), 1.6) * 0.105, u = 0.26 + rand() * 0.24;
    const w = Math.max(0.55, (0.6 + rand() * 1.5) * SK);
    f.fillStyle = `rgba(62,56,48,${0.10 + 0.24 * rand()})`;
    f.beginPath(); f.arc(u * W, Y(t), w, 0, Math.PI * 2); f.fill();
  }
  for (let i = 0; i < 220; i++) {
    const t = Math.pow(rand(), 2.2) * 0.03, u = rand() * 0.25;
    const w = Math.max(0.5, (0.5 + rand() * 1.2) * SK);
    f.fillStyle = `rgba(40,38,32,${0.08 + 0.18 * rand()})`;
    f.beginPath(); f.arc(u * W, Y(t), w, 0, Math.PI * 2); f.fill();
  }
  // lateral line, riding just below the countershading break
  f.strokeStyle = 'rgba(92,86,74,.26)'; f.lineWidth = 2 * SK;
  f.beginPath();
  for (let i = 0; i <= 120; i++) {
    const t = 0.17 + 0.55 * i / 120, x = (bnd(t) - 0.055) * W, y = Y(t);
    if (i === 0) f.moveTo(x, y); else f.lineTo(x, y);
  }
  f.stroke();
  // cloaca
  f.fillStyle = 'rgba(60,53,45,.55)';
  f.beginPath(); f.ellipse(0.489 * W, Y(0.585), 0.006 * W, 0.004 * H, 0, 0, Math.PI * 2); f.fill();

  ctx.drawImage(fx, 0, 0);
  ctx.save(); ctx.translate(W, 0); ctx.scale(-1, 1); ctx.drawImage(fx, 0, 0); ctx.restore();

  // ---- the patch strip ----
  const pv0 = PATCH_V0 * H, ph = (PATCH_V1 - PATCH_V0) * H;
  const px = (p) => [p[0] * W, (p[1] - p[0]) * W];
  const rough = document.createElement('canvas');           // roughness, green channel
  rough.width = W >> 1; rough.height = H >> 1;
  const rx = rough.getContext('2d');
  // body roughness: a touch glossier on the belly than the back
  {
    const g = rx.createLinearGradient(0, 0, rough.width, 0);
    g.addColorStop(0, '#858585'); g.addColorStop(0.5, '#767676'); g.addColorStop(1, '#858585');
    rx.fillStyle = g; rx.fillRect(0, 0, rough.width, rough.height);
  }
  // finTop: the dorsal tone, a shade darker than the flank, darkening again
  // toward the trailing edge (v) and paling a little at the root (u = 0)
  {
    const [x0, w] = px(PATCH.finTop);
    ctx.fillStyle = '#6e6a5c'; ctx.fillRect(x0, pv0, w, ph);
    const te = ctx.createLinearGradient(0, pv0, 0, pv0 + ph);
    te.addColorStop(0, 'rgba(120,114,100,0.35)'); te.addColorStop(0.55, 'rgba(120,114,100,0)');
    te.addColorStop(1, 'rgba(30,30,28,0.40)');
    ctx.fillStyle = te; ctx.fillRect(x0, pv0, w, ph);
    const rt = ctx.createLinearGradient(x0, 0, x0 + w, 0);
    rt.addColorStop(0, 'rgba(140,133,116,0.45)'); rt.addColorStop(0.25, 'rgba(140,133,116,0)');
    rt.addColorStop(1, 'rgba(140,133,116,0)');
    ctx.fillStyle = rt; ctx.fillRect(x0, pv0, w, ph);
    rx.fillStyle = '#8e8e8e'; rx.fillRect(x0 / 2, pv0 / 2, w / 2, ph / 2);
  }
  // pectBot: white underside, the outer quarter of the span dusky to black —
  // the one marking an adult carries
  {
    const [x0, w] = px(PATCH.pectBot);
    const g = ctx.createLinearGradient(x0, 0, x0 + w, 0);
    g.addColorStop(0, '#ece8de'); g.addColorStop(0.66, '#e6e1d6'); g.addColorStop(0.78, '#8e8a80');
    g.addColorStop(0.9, '#3c3b39'); g.addColorStop(1, '#2a2a29');
    ctx.fillStyle = g; ctx.fillRect(x0, pv0, w, ph);
    rx.fillStyle = '#7e7e7e'; rx.fillRect(x0 / 2, pv0 / 2, w / 2, ph / 2);
  }
  // pale: the cream of the pelvic and anal undersides, a grey trailing edge
  {
    const [x0, w] = px(PATCH.pale);
    ctx.fillStyle = '#e9e5da'; ctx.fillRect(x0, pv0, w, ph);
    const te = ctx.createLinearGradient(0, pv0, 0, pv0 + ph);
    te.addColorStop(0.6, 'rgba(90,88,82,0)'); te.addColorStop(1, 'rgba(90,88,82,0.35)');
    ctx.fillStyle = te; ctx.fillRect(x0, pv0, w, ph);
    rx.fillStyle = '#7e7e7e'; rx.fillRect(x0 / 2, pv0 / 2, w / 2, ph / 2);
  }
  // eye: rows run from the inner pole (v = 0, buried in the head) to the
  // outer pole (v = 1, the pupil): skin, a dark rim, the black of the eye
  // with a dim amber iris ring around the pupil
  {
    const [x0, w] = px(PATCH.eye);
    // flipY is off, so v = 1 is the LAST canvas row: the pupil sits at the
    // bottom of the patch and the gradient runs up from it
    const g = ctx.createLinearGradient(0, pv0 + ph, 0, pv0);
    g.addColorStop(0, '#0b0c0f');    // v = 1: pupil
    g.addColorStop(0.08, '#0b0c0f');
    g.addColorStop(0.10, '#5c4c2e');  // iris ring
    g.addColorStop(0.17, '#4a3d26');
    g.addColorStop(0.19, '#0e0f12');  // the dark of the eye
    g.addColorStop(0.36, '#101114');
    g.addColorStop(0.40, '#3a3831');  // rim
    g.addColorStop(0.46, '#6e6a5c');  // skin
    g.addColorStop(1, '#6e6a5c');
    ctx.fillStyle = g; ctx.fillRect(x0, pv0, w, ph);
    const rg = rx.createLinearGradient(0, (pv0 + ph) / 2, 0, pv0 / 2);
    rg.addColorStop(0, '#141414'); rg.addColorStop(0.38, '#141414'); rg.addColorStop(0.46, '#7e7e7e');
    rg.addColorStop(1, '#7e7e7e');
    rx.fillStyle = rg; rx.fillRect(x0 / 2, pv0 / 2, w / 2, ph / 2);
  }

  // bump map: denticle grain with the grooves pressed into it
  const bw = W >> 1, bh = H >> 1;
  const bcv = document.createElement('canvas');
  bcv.width = bw; bcv.height = bh;
  const bx = bcv.getContext('2d');
  const bimg = bx.createImageData(bw, bh), bd = bimg.data;
  let p = 0;
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const u = x / bw, v = y / bh;
      const g = 128 + (nz(u * bw * 2, v * bh * 2) - 0.5) * 70 + (fbm(u * 256, v * 512) - 0.5) * 24;
      bd[p++] = g; bd[p++] = g; bd[p++] = g; bd[p++] = 255;
    }
  }
  bx.putImageData(bimg, 0, 0);
  bx.globalAlpha = 0.55;
  bx.drawImage(fx, 0, 0, bw, bh);
  bx.save(); bx.translate(bw, 0); bx.scale(-1, 1); bx.drawImage(fx, 0, 0, bw, bh); bx.restore();

  const mk = (c, srgb) => {
    const t = new THREE.CanvasTexture(c);
    t.flipY = false;                        // v runs nose -> tail down the canvas
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 8;
    return t;
  };
  return { map: mk(cv, true), bump: mk(bcv, false), rough: mk(rough, false) };
}

// ---------------------------------------------------------------- material
// The flex, shared by the school. Two motions live in the vertex shader:
//
//  * the tail beat — a lateral travelling wave, small at the head and
//    growing steeply toward the tail (a hammerhead's trunk is stiff; the
//    stroke lives behind the first dorsal), each vertex swung onto the
//    spine's local tangent so the fins pick up their angle of attack from
//    the curve and the normals turn with it (the dolphin's trick, on its
//    side);
//  * the scan — the cephalofoil yawing about a vertical axis through the
//    neck, the weight blending in over the gill region so the neck twists
//    and the head swings as one plate. The brain drives it; a hammerhead
//    sweeps its head as it cruises, and that sweep is what the eyes on the
//    tips are for.
//
// Both ride one per-instance vec4, aPose = (beat phase, beat amplitude, head
// yaw, unused), so the whole school is one geometry and one program.
const WAVE_K = 3.4;      // radians of travelling-wave phase across the body
const HEAD_AMP = 0.004;  // sway at the head, as a fraction of the length
const TAIL_SPAN = 0.070; // and how much more the tail gets
const TAIL_POW = 2.3;
const NECK_X = (0.5 - 0.14) * L;                    // the scan's pivot
const NECK_B0 = (0.5 - 0.21) * L, NECK_B1 = (0.5 - 0.08) * L; // blend: gills to blade

const FLEX_GLSL = /* glsl */ `
// The beat at this vertex's station: (lateral spine offset, tangent angle).
vec2 hhFlex(vec3 p) {
  float u = clamp((${(L / 2).toFixed(4)} - p.x) / ${L.toFixed(4)}, 0.0, 1.0);
  float ph = aPose.x - u * ${WAVE_K.toFixed(2)};
  float env = ${HEAD_AMP.toFixed(4)} + pow(u, ${TAIL_POW.toFixed(2)}) * ${TAIL_SPAN.toFixed(3)};
  float dEnv = ${TAIL_POW.toFixed(2)} * pow(u, ${(TAIL_POW - 1).toFixed(2)}) * ${TAIL_SPAN.toFixed(3)};
  float amp = aPose.y * ${L.toFixed(4)};
  float h = sin(ph) * env * amp;
  // du/dx is -1/LEN, so the slope along the body flips sign with the chain
  float dh = -(sin(ph) * dEnv - cos(ph) * ${WAVE_K.toFixed(2)} * env) * amp / ${L.toFixed(4)};
  return vec2(h, atan(dh));
}
// how much of the head yaw this vertex takes: none behind the gills, all of
// it out on the blade
float hhHead(vec3 p) {
  return smoothstep(${NECK_B0.toFixed(4)}, ${NECK_B1.toFixed(4)}, p.x) * aPose.z;
}
`;

let _mat = null;
export function hammerheadMaterial() {
  if (_mat) return _mat;
  const { map, bump, rough } = hammerheadSkin();
  const mat = new THREE.MeshPhysicalMaterial({
    map, bumpMap: bump, bumpScale: 0.004,
    roughnessMap: rough, roughness: 1, metalness: 0,
    clearcoat: 0.45, clearcoatRoughness: 0.5,
  });
  mat.onBeforeCompile = (shader) => {
    uwAttach(shader);
    shader.vertexShader = `
      attribute vec4 aPose;   // x = beat phase (rad), y = beat amplitude, z = head yaw (rad)
      varying vec3 vWPos;
      ${FLEX_GLSL}
    ` + shader.vertexShader
      .replace('#include <beginnormal_vertex>', `
      vec2 hhF = hhFlex(position);
      float hhY = hhHead(position);
      float hyc = cos(hhY), hys = sin(hhY);
      float hfc = cos(hhF.y), hfs = sin(hhF.y);
      #include <beginnormal_vertex>
      {
        objectNormal = vec3(objectNormal.x * hyc + objectNormal.z * hys, objectNormal.y,
                            -objectNormal.x * hys + objectNormal.z * hyc);
        objectNormal = vec3(objectNormal.x * hfc - objectNormal.z * hfs, objectNormal.y,
                            objectNormal.x * hfs + objectNormal.z * hfc);
      }`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        float hdx = transformed.x - ${NECK_X.toFixed(4)};
        transformed = vec3(${NECK_X.toFixed(4)} + hdx * hyc + transformed.z * hys, transformed.y,
                           -hdx * hys + transformed.z * hyc);
        transformed = vec3(transformed.x - transformed.z * hfs, transformed.y,
                           hhF.x + transformed.z * hfc);
      }`)
      .replace('#include <project_vertex>', `#include <project_vertex>
      ${UW_WPOS_VERT}`);
    shader.fragmentShader = UW_FRAG_DECL + shader.fragmentShader
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      ${UW_CAUSTIC_FRAG}`);
  };
  mat.customProgramCacheKey = () => 'hammerhead';
  _mat = mat;
  return mat;
}

// per-instance pose for a school of `count`: (beat phase, beat amplitude,
// head yaw, 0), rewritten every frame by the brain
export function poseAttribute(geo, count) {
  const a = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) { a[i * 4] = 0; a[i * 4 + 1] = 1; a[i * 4 + 2] = 0; a[i * 4 + 3] = 0; }
  const attr = new THREE.InstancedBufferAttribute(a, 4);
  attr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aPose', attr);
  return attr;
}

// ------------------------------------------------------------------ the fins
// Lofted NACA-ish foils like the blacktip's, but built as two open strips
// (suction and pressure face) so each face can read its own patch of the
// skin: that is how the pectoral wears white with a dusky tip underneath and
// grey-bronze on top. The faces meet exactly at the leading and trailing
// edges (the foil thickness is zero at both), and each is wound so its
// normal faces out.
const rawFoil = (c) => 0.2969 * Math.sqrt(c) - 0.1260 * c - 0.3516 * c * c
  + 0.2843 * c * c * c - 0.1015 * c * c * c * c;
const F1 = rawFoil(1);
let FMAX = 0;
for (let i = 0; i <= 200; i++) { const c = i / 200, v = rawFoil(c) - c * F1; if (v > FMAX) FMAX = v; }
const foil = (c) => (rawFoil(c) - c * F1) / FMAX;

function foilGeometry(spec, mirror) {
  const S = spec.stations;
  const cLe = curve(S.map((s) => [s.y, s.le])), cTe = curve(S.map((s) => [s.y, s.te]));
  const cTh = curve(S.map((s) => [s.y, s.th])), cOf = curve(S.map((s) => [s.y, s.off || 0]));
  const SP = spec.spanSeg || 16, CH = spec.chordSeg || 12, ms = mirror ? -1 : 1;
  const ymax = S[S.length - 1].y;
  const rowW = CH + 1, half = (SP + 1) * rowW;
  const pos = new Float32Array(half * 2 * 3), uv = new Float32Array(half * 2 * 2);
  const pTop = PATCH[spec.top || 'finTop'], pBot = PATCH[spec.bot || spec.top || 'finTop'];
  let o = 0, q = 0;
  for (const sg of [1, -1]) {
    // the +thickness face is the one the roll below turns into the underside
    // on the paired fins, so it reads the `bot` patch
    const patch = sg > 0 ? pBot : pTop;
    for (let i = 0; i <= SP; i++) {
      const sf = i / SP, y = ymax * sf;
      const le = cLe(y), of = cOf(y), th = Math.max(0, cTh(y));
      // hold the chord open: a trailing edge that crosses the leading edge
      // folds the blade inside out (see the dolphin's foilGeometry)
      const te = Math.max(cTe(y), le + 1e-4);
      for (let k = 0; k <= CH; k++) {
        const cf = k / CH;
        const x = le + (te - le) * cf, z = sg * th * foil(cf) + of;
        pos[o++] = -x * L; pos[o++] = y * L; pos[o++] = ms * z * L;
        uv[q++] = patch[0] + (patch[1] - patch[0]) * (0.03 + 0.94 * sf);
        uv[q++] = PATCH_V0 + (PATCH_V1 - PATCH_V0) * (0.04 + 0.92 * cf);
      }
    }
  }
  const nIdx = SP * CH * 6;
  const idx = new Uint16Array(nIdx * 2);
  let ii = 0;
  for (let h = 0; h < 2; h++) {
    const base = h * half;
    // face 0 (sg > 0) sits on +z before the mirror and is wound to face +z
    // as built; face 1 and any mirrored face are wound the other way
    const flip = (h === 1) !== mirror;
    for (let i = 0; i < SP; i++) {
      for (let k = 0; k < CH; k++) {
        const a = base + i * rowW + k, b = base + (i + 1) * rowW + k;
        if (flip) {
          idx[ii++] = a; idx[ii++] = b + 1; idx[ii++] = b;
          idx[ii++] = a; idx[ii++] = a + 1; idx[ii++] = b + 1;
        } else {
          idx[ii++] = a; idx[ii++] = b; idx[ii++] = b + 1;
          idx[ii++] = a; idx[ii++] = b + 1; idx[ii++] = a + 1;
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  return g;
}

// t is the spine station the fin roots at; ay/az lift it off the spine in
// fractions of the local half-height/half-width; roll/pitch/yaw are degrees.
// Compagno's scalloped hammerhead: a tall, slightly falcate first dorsal
// over the pectoral insertion with its free tip well ahead of the pelvics;
// a low second dorsal with an inner margin twice its height that all but
// reaches the caudal; short pectorals; pelvics with a straight rear margin;
// an anal fin bigger than the second dorsal with a deeply notched rear
// margin; a long upper caudal lobe with a subterminal notch, and a
// well-developed lower one.
const FINS = [
  { name: 'dorsal1', t: 0.245, ay: 0.80, az: 0, spanSeg: 20,
    stations: [{ y: 0, le: 0, te: 0.150, th: 0.015 }, { y: 0.030, le: 0.013, te: 0.130, th: 0.013 },
      { y: 0.060, le: 0.031, te: 0.118, th: 0.011 }, { y: 0.090, le: 0.053, te: 0.110, th: 0.008 },
      { y: 0.115, le: 0.077, te: 0.106, th: 0.0055 }, { y: 0.135, le: 0.100, te: 0.107, th: 0.003 },
      { y: 0.148, le: 0.116, te: 0.118, th: 0 }] },
  // the back falls toward the tail here (7 degrees), the belly rises (9):
  // the two small rear fins are pitched to lie along the skin, or the rear
  // ends of their roots stand proud of it
  { name: 'dorsal2', t: 0.665, ay: 0.85, az: 0, pitch: 7.5, spanSeg: 8,
    stations: [{ y: 0, le: 0, te: 0.078, th: 0.008 }, { y: 0.010, le: 0.004, te: 0.056, th: 0.0065 },
      { y: 0.020, le: 0.012, te: 0.040, th: 0.0045 }, { y: 0.030, le: 0.023, te: 0.034, th: 0.002 },
      { y: 0.036, le: 0.032, te: 0.036, th: 0 }] },
  { name: 'pectoral', t: 0.205, ay: -0.40, az: 0.82, pair: true, roll: 102, yaw: -10,
    top: 'finTop', bot: 'pectBot',
    stations: [{ y: 0, le: 0, te: 0.110, th: 0.012, off: 0 }, { y: 0.040, le: 0.014, te: 0.098, th: 0.0095, off: 0.001 },
      { y: 0.080, le: 0.032, te: 0.088, th: 0.007, off: 0.003 }, { y: 0.115, le: 0.052, te: 0.084, th: 0.0045, off: 0.006 },
      { y: 0.140, le: 0.070, te: 0.084, th: 0.0025, off: 0.010 }, { y: 0.155, le: 0.084, te: 0.086, th: 0, off: 0.014 }] },
  { name: 'pelvic', t: 0.50, ay: -0.74, az: 0.42, pair: true, roll: 145, spanSeg: 8,
    top: 'finTop', bot: 'pale',
    stations: [{ y: 0, le: 0, te: 0.066, th: 0.007 }, { y: 0.018, le: 0.005, te: 0.056, th: 0.0055 },
      { y: 0.038, le: 0.016, te: 0.048, th: 0.0035 }, { y: 0.052, le: 0.028, te: 0.044, th: 0.0015 },
      { y: 0.058, le: 0.036, te: 0.042, th: 0 }] },
  { name: 'anal', t: 0.610, ay: -0.90, az: 0, roll: 180, pitch: -9, spanSeg: 10, top: 'pale',
    stations: [{ y: 0, le: 0, te: 0.090, th: 0.007 }, { y: 0.008, le: 0.003, te: 0.050, th: 0.006 },
      { y: 0.020, le: 0.010, te: 0.040, th: 0.0045 }, { y: 0.035, le: 0.020, te: 0.037, th: 0.0025 },
      { y: 0.046, le: 0.030, te: 0.036, th: 0 }] },
  { name: 'caudalUpper', t: TC, ay: 0, az: 0, pitch: 25, spanSeg: 28,
    stations: [{ y: 0, le: -0.022, te: 0.085, th: 0.015 }, { y: 0.050, le: -0.019, te: 0.076, th: 0.012 },
      { y: 0.100, le: -0.015, te: 0.064, th: 0.0095 }, { y: 0.150, le: -0.011, te: 0.050, th: 0.007 },
      { y: 0.200, le: -0.007, te: 0.036, th: 0.005 }, { y: 0.230, le: -0.005, te: 0.027, th: 0.0038 },
      { y: 0.250, le: -0.003, te: 0.023, th: 0.003 }, { y: 0.268, le: -0.001, te: 0.027, th: 0.0022 },
      { y: 0.285, le: 0.002, te: 0.021, th: 0.0012 }, { y: 0.300, le: 0.007, te: 0.009, th: 0 }] },
  { name: 'caudalLower', t: TC, ay: 0, az: 0, roll: 180, pitch: -35, spanSeg: 12,
    stations: [{ y: 0, le: 0, te: 0.072, th: 0.012 }, { y: 0.030, le: 0.005, te: 0.060, th: 0.009 },
      { y: 0.060, le: 0.014, te: 0.046, th: 0.006 }, { y: 0.090, le: 0.026, te: 0.034, th: 0.003 },
      { y: 0.115, le: 0.038, te: 0.040, th: 0 }] },
];

// ------------------------------------------------------------------- the rig
// The whole animal as one geometry in its own space (nose +x, mid-length at
// the origin), with the room it takes above and below its spine at scale 1
// (the brains hold their swimming height between the surface and the sand,
// see world/swim.js, and a shark's position is its spine). Built fresh on
// each call — the loft is a few milliseconds, and a cached buffer would be
// disposed out from under the next island by the reseed teardown. The hide
// and the material ARE shared: they are the expensive half.
export function hammerheadGeometry() {
  const TS = new Float32Array(NS + 1);
  for (let i = 0; i <= NS; i++) TS[i] = i / NS;

  // ---- the rest spine and its frames (F noseward, U up, S to +z) ----
  const P = [], F = [], U = [], S = [];
  for (let i = 0; i <= NS; i++) {
    const t = TS[i];
    P.push(new THREE.Vector3((0.5 - t) * L, ycC(t) * L, 0));
    F.push(new THREE.Vector3()); U.push(new THREE.Vector3()); S.push(new THREE.Vector3());
  }
  const tmp = new THREE.Vector3();
  for (let i = 0; i <= NS; i++) {
    tmp.copy(P[Math.min(NS, i + 1)]).sub(P[Math.max(0, i - 1)]);
    F[i].copy(tmp).multiplyScalar(-1).normalize();
    S[i].crossVectors(F[i], AX_Y);
    if (S[i].lengthSq() < 1e-9) S[i].set(0, 0, 1);
    S[i].normalize();
    U[i].crossVectors(S[i], F[i]).normalize();
  }

  // ---- the hull: superelliptic ribs, the head ones sheared into the scallop ----
  const V = (NS + 1) * RW;
  const pos = new Float32Array(V * 3), uv = new Float32Array(V * 2);
  let o = 0, q = 0;
  for (let i = 0; i <= NS; i++) {
    const t = TS[i], w = halfW(t) * L, h = halfH(t) * L, nT = nTopC(t), nB = nBotC(t);
    const sk = shearK(t);
    // Over the head the ring is re-spaced so its points sit evenly ACROSS the
    // blade instead of crowding the tips (a superellipse's natural parameter
    // does that), or the notch and the indentations of the front margin fall
    // between vertices and the scallop comes out as a staircase. The warp
    // fades back to the plain angle by the gills.
    const warpK = 1 - smoothstep(0.08, 0.20, t);
    for (let j = 0; j < RW; j++) {
      const f = j / NR;
      let th = f * Math.PI * 2;
      if (warpK > 0 && j > 0 && j < NR) {
        const qd = Math.min(Math.floor(f * 4), 3), sq = f * 4 - qd;
        const eq = 2 / (qd === 0 || qd === 3 ? nT : nB);
        const inward = qd === 1 || qd === 3;            // toward an axis point
        const zn = inward ? 1 - sq : sq;
        const a = Math.asin(Math.min(1, Math.pow(zn, 1 / eq)));
        const thW = qd === 0 ? a : qd === 1 ? Math.PI - a : qd === 2 ? Math.PI + a : Math.PI * 2 - a;
        th += (thW - th) * warpK;
      }
      const c = Math.cos(th), s = Math.sin(th);
      const e = 2 / (c >= 0 ? nT : nB);
      const y = h * Math.sign(c) * Math.pow(Math.abs(c), e);
      const z = w * Math.sign(s) * Math.pow(Math.abs(s), e);
      const back = sk > 0 ? scallop(z / w) * sk * L : 0;
      pos[o++] = P[i].x + U[i].x * y + S[i].x * z - F[i].x * back;
      pos[o++] = P[i].y + U[i].y * y + S[i].y * z - F[i].y * back;
      pos[o++] = P[i].z + U[i].z * y + S[i].z * z - F[i].z * back;
      uv[q++] = j / NR;
      uv[q++] = t * BODY_V;
    }
  }
  const index = new Uint32Array(NS * NR * 6);
  let ii = 0;
  for (let i = 0; i < NS; i++) {
    for (let j = 0; j < NR; j++) {
      const a = i * RW + j, b = (i + 1) * RW + j, c = (i + 1) * RW + j + 1, d = i * RW + j + 1;
      index[ii++] = a; index[ii++] = b; index[ii++] = c;
      index[ii++] = a; index[ii++] = c; index[ii++] = d;
    }
  }
  const hull = new THREE.BufferGeometry();
  hull.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  hull.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  hull.setIndex(new THREE.BufferAttribute(index, 1));
  hull.computeVertexNormals();
  // weld the normals across the dorsal seam (j = 0 and j = NR share a spot)
  {
    const n = hull.attributes.normal.array;
    for (let i = 0; i <= NS; i++) {
      const a = (i * RW) * 3, b = (i * RW + NR) * 3;
      const x = n[a] + n[b], y = n[a + 1] + n[b + 1], z = n[a + 2] + n[b + 2];
      const m = Math.hypot(x, y, z) || 1;
      n[a] = n[b] = x / m; n[a + 1] = n[b + 1] = y / m; n[a + 2] = n[b + 2] = z / m;
    }
  }

  // ---- the caps: the loft is an open tube, so the front margin of the
  // head and the tip of the tail are closed with a plane each ----
  // A strip zigzagging between the upper and lower halves of the ring (the
  // head ring is re-spaced so point j above sits over point NR/2 - j below,
  // at the same set-back), not a fan from the centre: a fan would tent the
  // cap across the scallop.
  const parts = [hull];
  const capRing = (i, outward) => {
    const n = RW;
    const cp = new Float32Array(n * 3), cn = new Float32Array(n * 3), cu = new Float32Array(n * 2);
    for (let j = 0; j < n; j++) {
      const v = i * RW + j;
      cp[j * 3] = pos[v * 3]; cp[j * 3 + 1] = pos[v * 3 + 1]; cp[j * 3 + 2] = pos[v * 3 + 2];
      cn[j * 3] = outward.x; cn[j * 3 + 1] = outward.y; cn[j * 3 + 2] = outward.z;
      // the plane wears the back's skin all over: a lower-half point reads
      // the u of the upper point it is paired with, or the white of the
      // belly climbs onto the margin as a pale stripe
      const jt = j > NR / 4 && j <= NR / 2 ? NR / 2 - j : j > NR / 2 && j < NR * 3 / 4 ? NR * 3 / 2 - j : j;
      cu[j * 2] = uv[(i * RW + jt) * 2]; cu[j * 2 + 1] = uv[v * 2 + 1];
    }
    const tri = [];
    const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
    const push = (a, b, c) => {
      // wound to face `outward`, whichever way the ring happens to run
      A.fromArray(cp, a * 3); B.fromArray(cp, b * 3); C.fromArray(cp, c * 3);
      B.sub(A); C.sub(A);
      if (B.cross(C).dot(outward) >= 0) tri.push(a, b, c); else tri.push(a, c, b);
    };
    const Q = NR / 4;
    for (let j = 0; j < Q; j++) {
      // the +z half: top j with bottom NR/2 - j
      push(j, j + 1, NR / 2 - j - 1); push(j, NR / 2 - j - 1, NR / 2 - j);
      // the -z half: bottom NR/2 + j with top NR - j
      const b0 = NR / 2 + j, t0 = NR - j;
      push(b0, b0 + 1, t0 - 1); push(b0, t0 - 1, t0);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(cp, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(cn, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(cu, 2));
    g.setIndex(tri);
    return g;
  };
  parts.push(capRing(0, F[0].clone()), capRing(NS, F[NS].clone().negate()));

  // ---- the fins, rooted on the rest frames ----
  const mB = new THREE.Matrix4(), qB = new THREE.Quaternion(), qF = new THREE.Quaternion(),
    vR = new THREE.Vector3(), mT = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1);
  const rad = Math.PI / 180;
  for (const spec of FINS) {
    for (const sd of spec.pair ? [1, -1] : [0]) {
      const g = foilGeometry(spec, sd < 0);
      const sgn = sd < 0 ? -1 : 1, i = Math.round(spec.t * NS);
      qF.setFromAxisAngle(AX_Y, (spec.yaw || 0) * rad * sgn)
        .multiply(new THREE.Quaternion().setFromAxisAngle(AX_Z, (spec.pitch || 0) * rad))
        .multiply(new THREE.Quaternion().setFromAxisAngle(AX_X, (spec.roll || 0) * rad * sgn));
      vR.copy(P[i])
        .addScaledVector(U[i], (spec.ay || 0) * halfH(spec.t) * L)
        .addScaledVector(S[i], (spec.az || 0) * (sd === 0 ? 1 : sgn) * halfW(spec.t) * L);
      mB.makeBasis(F[i], U[i], S[i]);
      qB.setFromRotationMatrix(mB).multiply(qF);
      mT.compose(vR, qB, one);
      g.applyMatrix4(mT);
      parts.push(g);
    }
  }

  // ---- the eyes: lacquered balls on the tips of the blade ----
  {
    const et = 0.055, ei = Math.round(et * NS), r = 0.0105 * L;
    for (const sd of [1, -1]) {
      const g = new THREE.SphereGeometry(r, 16, 10);
      // pole axis outward, so the sphere's v = 1 pole is the pupil
      g.rotateX(sd > 0 ? Math.PI / 2 : -Math.PI / 2);
      const a = g.attributes.uv.array;
      const [u0, u1] = PATCH.eye;
      for (let k = 0; k < a.length; k += 2) {
        a[k] = u0 + (u1 - u0) * (0.1 + 0.8 * a[k]);
        a[k + 1] = PATCH_V0 + (PATCH_V1 - PATCH_V0) * a[k + 1];
      }
      const zTip = halfW(et) * L * 0.935;
      // the shear sets the tip back, and the eye goes with it
      const back = scallop(sd * 0.935) * shearK(et) * L;
      g.translate(P[ei].x - back, P[ei].y + 0.001 * L, sd * zTip);
      parts.push(g);
    }
  }

  const geo = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  geo.computeBoundingBox();
  const box = geo.boundingBox;
  // the hull is rewritten in the shader, so pin a bound generous enough to
  // cover any pose instead of trusting the rest one
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), L * 0.62);
  return { geo, extent: { up: box.max.y, down: -box.min.y } };
}

// how far the animal reaches sideways at scale 1: the blade's half-width
export const HAMMERHEAD_HALF_SPAN = 0.135 * L;
