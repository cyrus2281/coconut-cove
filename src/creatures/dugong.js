// The dugong as an asset — the grazer of the seagrass meadows the reef already
// grows, and the sharpest western-Pacific statement in the cove (the
// Caribbean would have a manatee). Built on the whale shark's rig
// (whaleshark.js): superelliptic ribs swept along a spine flexed on the CPU,
// so the flippers, the eyes and above all the MUZZLE ride the moving frames.
// What makes it a dugong and not a manatee, in the order a diver checks:
//
//   * the tail is a whale's: two horizontal FLUKES with a notch between them,
//     pointed tips swept back, a concave trailing edge — never a round paddle;
//   * no dorsal fin at all; a rotund, smooth grey-brown body 2.5-3 m long that
//     tapers at both ends, thick-skinned, creased and scarred;
//   * short paddle flippers with no nails, set low behind the head — it walks
//     on them when it grazes;
//   * the head: a SHORT snout bent sharply DOWN through 80 degrees (the
//     sharply down-turned premaxilla of the skull) ending in the bristled
//     horseshoe pad of the upper lip, which faces the sand; the nostril
//     valves set well back and high on the snout, level with the eyes, not
//     out on its tip; tiny eyes; ear pinholes and no pinnae.
//
// The spine's rest line does the bend: the loft's frames follow it, so the
// last stations tilt down to about 80 degrees and the pad — a domed fan cap
// sealing the first ring — faces the sea floor. `nod` pitches it further for
// rooting. The
// tail beats DORSOVENTRALLY (heave in the up axis, like the dolphin's), and
// the stations past the fluke insertion swing as one rigid block.
//
// Nose +x, origin at mid-length, like every animal here. Hide and materials
// are painted once and shared; the geometry is per animal. world/dugong.js
// drives the visits; the /components page shows one alone.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { uwPatch } from '../world/underwater.js';

export const DUGONG_LEN = 2.8;            // snout pad to fluke notch, metres
const L = DUGONG_LEN;
const NS = 120, NR = 40, RW = NR + 1;     // spine slices, girth ring
const IC = Math.round(0.90 * NS);         // past here the tail stock is a rigid block
const TC = IC / NS;
const KC = 4;                             // rings in the muzzle pad's dome
const DOME = 0.016 * L;                   // how far the pad bulges past its rim

const AX_X = new THREE.Vector3(1, 0, 0), AX_Y = new THREE.Vector3(0, 1, 0),
  AX_Z = new THREE.Vector3(0, 0, 1);

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
function smoothstep(a, b, x) { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }

// monotone cubic hermite through [[x,y],...] (shark.js's curve helper)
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
  const rnd = mulberry32(8123);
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
// every value is a fraction of the total length; t = 0 at the pad's rim, 1 at
// the fluke notch. The body is a rotund cylinder tapering at both ends, its
// deepest girth just ahead of the midpoint; the head narrows to the pad, and
// the tail stock flattens side to side ahead of the flukes.
// (a dugong is BROAD: seen from above or head-on it is a barrel, wider than
// it is deep through the middle, not the round-sectioned tube a cetacean is.
// Both profiles also FLARE at the very front: the muzzle waists in behind the
// disc and swells back out to it, so the pad is a broad flared face rather
// than the end of a pipe.)
const halfW = curve([[0, 0.072], [0.012, 0.065], [0.03, 0.068], [0.05, 0.078], [0.09, 0.092],
  [0.15, 0.105], [0.25, 0.121], [0.35, 0.130], [0.45, 0.132], [0.55, 0.127],
  [0.65, 0.113], [0.74, 0.090], [0.82, 0.062], [0.88, 0.041], [0.92, 0.026],
  [0.96, 0.013], [1, 0.003]]);
const halfH = curve([[0, 0.058], [0.012, 0.050], [0.03, 0.055], [0.05, 0.065], [0.09, 0.078],
  [0.15, 0.093], [0.25, 0.110], [0.35, 0.119], [0.45, 0.121], [0.55, 0.116],
  [0.65, 0.103], [0.74, 0.083], [0.82, 0.060], [0.88, 0.043], [0.92, 0.030],
  [0.96, 0.015], [1, 0.004]]);
// The rest spine, and the whole reason the face reads as a dugong's rather
// than a manatee's: level through the body, then a SHORT, sharply hooked
// snout. The bend is spent inside the first tenth of the length, and hangs
// only about 26 cm below the axis on a 2.8 m animal — the muzzle is a stub,
// not a trunk; the stretch below the lowest painted snout crease (v = 0.018,
// so t = 0.018) is barely 13 cm of it — turning through 80 degrees, so the
// muzzle pad at
// t = 0 faces all but straight DOWN at the sea floor, the way the sharply
// down-turned premaxilla carries it. A gentler bend spread over a longer
// snout is exactly what a manatee has, and reads as one however the rest of
// the animal is built. Steep as it is, the turn's radius stays around 0.8 m,
// well clear of the body's own half-height, so the inside of the bend (the
// throat) never folds through itself.
const ycC = curve([[0, -0.093], [0.005, -0.065], [0.014, -0.042], [0.030, -0.021],
  [0.056, -0.007], [0.105, -0.001], [0.18, 0.002], [0.5, 0.004], [0.75, 0.002],
  [0.9, 0], [1, 0]]);
// The extra droop when it roots (scaled by `nod`). The rest pose already has
// the pad on the sand, so this is a small nose-down pitch of the whole head
// rather than more hook: piling another bend on this one pinches the throat.
const nodC = curve([[0, -0.034], [0.06, -0.024], [0.12, -0.013], [0.2, -0.004],
  [0.3, 0]]);
// the dorsoventral tail beat: nothing at the head, all of it in the flukes
const ampC = curve([[0, 0], [0.2, 0.002], [0.4, 0.006], [0.55, 0.014],
  [0.7, 0.028], [0.85, 0.048], [1, 0.068]]);
// superellipse exponents: a slightly flattened crown on the head, a full belly
const nTopC = curve([[0, 2.4], [0.1, 2.4], [0.3, 2.3], [0.6, 2.25], [1, 2.2]]);
const nBotC = curve([[0, 2.2], [0.1, 2.3], [0.3, 2.4], [0.6, 2.35], [1, 2.2]]);

// ------------------------------------------------------------------- the hide
// Brownish grey over a paler belly with no hard boundary — the countershading
// is a slow ramp round the girth — broadly mottled, then creased and scarred:
// the pale rake scratches (paired, from other dugongs' tusks) every adult
// wears along its back, a few healed round marks, the neck fold behind the
// head, the creases radiating from the flipper insertions, a network of fine
// wrinkles over the face. Nostrils on top of the snout tip, the eye sockets,
// the ear pinholes and the genital slit are painted in place.
const SKIN_W = 640, SKIN_H = 1280;
// Where the face's features sit: t along the body, a round the girth (0 the
// dorsal midline, 0.5 the belly). The nostrils are the ones worth getting
// right, and they want a station, not a region: not out on the tip of the
// snout (a manatee's look), and not back on the flat crown of the head
// either. They belong on the SLOPING front face of the bend, a third of the
// way down it, level with the eyes and looking forward-up — which is why a
// surfacing dugong shows only a slice of snout and nothing else.
// The eye is a painted socket AND a bead of geometry, so it is given a
// lattice point rather than a pair of fractions: the paint reads (t, a)
// straight off the same station and girth index the bead is hung on, and the
// rig looks the bead's offsets up in the section table instead of guessing
// them off halfH/halfW. Two hand-written fractions for one feature is how
// the bead ends up outside its own socket.
const EYE_I = 13, EYE_J = 8;              // spine station, girth index
const EYE_T = EYE_I / NS, EYE_A = EYE_J / NR;
const EAR_T = 0.155, EAR_A = 0.17;
export const NOSTRIL_T = 0.043;
const NOSTRIL_A = 0.030;

function dugongSkin() {
  const W = SKIN_W, H = SKIN_H;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(W, H), d = img.data;
  const cTop = [0x67, 0x64, 0x5c], cMid = [0x84, 0x7f, 0x75], cLow = [0x9f, 0x98, 0x8c],
    cBel = [0xbe, 0xb6, 0xa8], cAlg = [0x66, 0x6c, 0x54];
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  let o = 0;
  for (let py = 0; py < H; py++) {
    const v = py / (H - 1);
    for (let px = 0; px < W; px++) {
      const u = px / W, a = u <= 0.5 ? u : 1 - u;
      const q = a / 0.5; // 0 dorsal midline -> 1 belly line
      const n = fbm(u * 256, v * 512), nf = nz(u * W * 0.7, v * H * 0.7);
      const nb = fbm(u * 64 + 17, v * 128 + 9);
      let col = q < 0.4 ? mix(cTop, cMid, q / 0.4)
        : q < 0.75 ? mix(cMid, cLow, (q - 0.4) / 0.35) : mix(cLow, cBel, (q - 0.75) / 0.25);
      // a film of algae over the back and shoulders, patchy
      col = mix(col, cAlg, 0.28 * (1 - smoothstep(0.1, 0.5, q)) * smoothstep(0.45, 0.75, nb) * smoothstep(0.12, 0.3, v));
      // broad tonal mottling of the hide, then the fine grain of its skin
      const k = (1 + (n - 0.5) * 0.22) * (1 + (nf - 0.5) * 0.06);
      d[o++] = clamp(col[0] * k, 0, 255);
      d[o++] = clamp(col[1] * k, 0, 255);
      d[o++] = clamp(col[2] * k, 0, 255);
      d[o++] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // features are drawn once on the left flank, then mirrored across the girth
  const fx = document.createElement('canvas');
  fx.width = W; fx.height = H;
  const f = fx.getContext('2d');
  const rand = mulberry32(2812);
  f.lineCap = 'round';

  // the rake scars: pale scratches along the back and upper flank, mostly
  // running with the body, in pairs and threes a tusk's width apart
  for (let i = 0; i < 34; i++) {
    const a = Math.pow(rand(), 1.4) * 0.30, v = 0.14 + rand() * 0.72;
    const len = (20 + rand() * 110) * (1 - 0.5 * v);
    const ang = Math.PI / 2 + (rand() - 0.5) * 0.7;
    const nLines = rand() < 0.55 ? 2 : rand() < 0.5 ? 3 : 1;
    const alpha = 0.2 + rand() * 0.3;
    for (let l = 0; l < nLines; l++) {
      const off = (l - (nLines - 1) / 2) * (5 + rand() * 3);
      const x0 = a * W + Math.cos(ang + Math.PI / 2) * off, y0 = v * H + Math.sin(ang + Math.PI / 2) * off;
      f.strokeStyle = `rgba(206,200,188,${alpha * (0.8 + rand() * 0.3)})`;
      f.lineWidth = 1.4 + rand() * 1.6;
      f.beginPath();
      f.moveTo(x0, y0);
      f.quadraticCurveTo(
        x0 + Math.cos(ang) * len * 0.5 + (rand() - 0.5) * 8, y0 + Math.sin(ang) * len * 0.5,
        x0 + Math.cos(ang) * len, y0 + Math.sin(ang) * len);
      f.stroke();
    }
  }
  // healed round marks (a bite, a boat) and a few darker weathered patches
  for (let i = 0; i < 7; i++) {
    const x = Math.pow(rand(), 1.3) * 0.34 * W, y = (0.18 + rand() * 0.66) * H, r = 4 + rand() * 6;
    const g = f.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(214,206,194,${0.3 + rand() * 0.2})`);
    g.addColorStop(0.7, 'rgba(214,206,194,0.16)');
    g.addColorStop(1, 'rgba(214,206,194,0)');
    f.fillStyle = g;
    f.beginPath(); f.arc(x, y, r, 0, Math.PI * 2); f.fill();
  }
  for (let i = 0; i < 6; i++) {
    const x = rand() * 0.4 * W, y = (0.2 + rand() * 0.6) * H, r = 10 + rand() * 18;
    const g = f.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(58,56,50,0.16)');
    g.addColorStop(1, 'rgba(58,56,50,0)');
    f.fillStyle = g;
    f.beginPath(); f.arc(x, y, r, 0, Math.PI * 2); f.fill();
  }

  // the neck fold: a soft dark crease right round behind the head, a lit
  // ridge under it, the way the thick skin bunches when the head drops
  for (const [dy, col, w] of [[0, 'rgba(40,38,34,0.22)', 6], [5, 'rgba(190,184,172,0.10)', 4]]) {
    f.strokeStyle = col; f.lineWidth = w;
    f.beginPath();
    f.moveTo(0, 0.168 * H + dy);
    f.bezierCurveTo(0.15 * W, 0.164 * H + dy, 0.3 * W, 0.172 * H + dy, 0.5 * W, 0.18 * H + dy);
    f.stroke();
  }
  // creases radiating from the flipper insertion
  {
    const cx = 0.33 * W, cy = 0.235 * H;
    for (let i = 0; i < 9; i++) {
      const ang = -0.4 + i * 0.28 + (rand() - 0.5) * 0.15, len = 14 + rand() * 22;
      f.strokeStyle = `rgba(44,42,38,${0.10 + rand() * 0.09})`;
      f.lineWidth = 1.5 + rand();
      f.beginPath();
      f.moveTo(cx + Math.cos(ang) * 10, cy + Math.sin(ang) * 10);
      f.lineTo(cx + Math.cos(ang) * (10 + len), cy + Math.sin(ang) * (10 + len));
      f.stroke();
    }
  }
  // the face is wrinkled all over: a fine crease network over the head
  for (let i = 0; i < 160; i++) {
    const x = rand() * 0.5 * W, y = rand() * 0.14 * H;
    const ang = rand() * Math.PI, len = 4 + rand() * 12;
    f.strokeStyle = `rgba(40,38,34,${0.07 + rand() * 0.09})`;
    f.lineWidth = 1 + rand() * 0.8;
    f.beginPath();
    f.moveTo(x, y); f.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    f.stroke();
  }
  // and a few deeper folds curving across the short snout behind the pad
  for (let i = 0; i < 4; i++) {
    const y = (0.018 + i * 0.016) * H;
    f.strokeStyle = 'rgba(40,38,34,0.16)'; f.lineWidth = 2.5;
    f.beginPath();
    f.moveTo(0.08 * W, y - 4); f.quadraticCurveTo(0.26 * W, y + 6, 0.44 * W, y - 2);
    f.stroke();
  }

  // The nostrils: a crescent valve slit set high on the snout, back level
  // with the eye, in a slightly raised pale pad of its own (mirrored to its
  // pair across the dorsal midline). Valves, not holes: a raised lip on the
  // forward edge, a crease behind.
  {
    const nx = NOSTRIL_A * W, ny = NOSTRIL_T * H;
    const g = f.createRadialGradient(nx, ny, 3, nx, ny, 30);
    g.addColorStop(0, 'rgba(158,152,142,0.4)');
    g.addColorStop(1, 'rgba(158,152,142,0)');
    f.fillStyle = g;
    f.beginPath(); f.arc(nx, ny, 30, 0, Math.PI * 2); f.fill();
    f.fillStyle = 'rgba(12,11,10,0.95)';
    f.beginPath(); f.ellipse(nx, ny, 5.4, 9.5, 0.18, 0, Math.PI * 2); f.fill();
    f.strokeStyle = 'rgba(192,184,172,0.45)'; f.lineWidth = 2.5;
    f.beginPath(); f.ellipse(nx - 5, ny, 7, 11.5, 0.18, Math.PI * 0.5, Math.PI * 1.5); f.stroke();
    f.strokeStyle = 'rgba(38,36,32,0.4)'; f.lineWidth = 2.5;
    f.beginPath(); f.ellipse(nx + 6, ny, 7.5, 12.5, 0.18, -Math.PI * 0.5, Math.PI * 0.5); f.stroke();
  }
  // the eye: a small socket, shaded, with a pale wrinkled rim
  {
    const ex = EYE_A * W, ey = EYE_T * H;
    const eg = f.createRadialGradient(ex, ey, 2, ex, ey, 15);
    eg.addColorStop(0, 'rgba(24,23,21,0.7)');
    eg.addColorStop(0.5, 'rgba(24,23,21,0.28)');
    eg.addColorStop(1, 'rgba(24,23,21,0)');
    f.fillStyle = eg;
    f.beginPath(); f.arc(ex, ey, 15, 0, Math.PI * 2); f.fill();
    f.strokeStyle = 'rgba(178,172,160,0.22)'; f.lineWidth = 2;
    f.beginPath(); f.ellipse(ex, ey, 9, 7, 0.3, 0, Math.PI * 2); f.stroke();
  }
  // the ear: a pinhole, no pinna
  f.fillStyle = 'rgba(14,13,12,0.85)';
  f.beginPath(); f.arc(EAR_A * W, EAR_T * H, 2.2, 0, Math.PI * 2); f.fill();
  // the mouth line where the lower lip meets the pad, on the underside of the
  // head, and the paler chin under it
  {
    const my = 0.012 * H;
    const cg = f.createLinearGradient(0, my, 0, my + 0.035 * H);
    cg.addColorStop(0, 'rgba(180,172,160,0.30)');
    cg.addColorStop(1, 'rgba(180,172,160,0)');
    f.fillStyle = cg;
    f.fillRect(0.36 * W, my, 0.14 * W, 0.035 * H);
    f.strokeStyle = 'rgba(30,28,26,0.6)'; f.lineWidth = 3;
    f.beginPath(); f.moveTo(0.38 * W, my + 7); f.quadraticCurveTo(0.45 * W, my - 2, 0.5 * W, my - 1); f.stroke();
  }
  // the genital slit, on the belly line
  f.strokeStyle = 'rgba(70,64,58,0.5)'; f.lineWidth = 3;
  f.beginPath(); f.moveTo(0.5 * W, 0.615 * H); f.lineTo(0.5 * W, 0.64 * H); f.stroke();
  f.fillStyle = 'rgba(70,64,58,0.45)';
  f.beginPath(); f.ellipse(0.5 * W, 0.70 * H, 3, 4, 0, 0, Math.PI * 2); f.fill();

  ctx.drawImage(fx, 0, 0);
  ctx.save(); ctx.translate(W, 0); ctx.scale(-1, 1); ctx.drawImage(fx, 0, 0); ctx.restore();

  // bump map: skin grain, sparse stubble, the creases grooved in, the scars
  // as the slight ridges healed skin leaves, the nostril pits
  const bw = W >> 1, bh = H >> 1;
  const bcv = document.createElement('canvas');
  bcv.width = bw; bcv.height = bh;
  const bx = bcv.getContext('2d');
  const bimg = bx.createImageData(bw, bh), bd = bimg.data;
  let p = 0;
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const u = x / bw, v = y / bh;
      let g = 128 + (nz(u * bw * 2.2, v * bh * 2.2) - 0.5) * 46 + (fbm(u * 256, v * 512) - 0.5) * 30;
      // creases: a wrinkle network that tightens over the head and the neck
      const cr = nz(u * bw * 0.9 + 40, v * bh * 0.9 + 70);
      const wr = smoothstep(0.62, 0.7, cr) * (0.35 + 0.65 * (1 - smoothstep(0.1, 0.3, v)));
      g -= wr * 34;
      bd[p++] = g; bd[p++] = g; bd[p++] = g; bd[p++] = 255;
    }
  }
  bx.putImageData(bimg, 0, 0);
  bx.globalAlpha = 0.45;
  bx.drawImage(fx, 0, 0, bw, bh);
  bx.save(); bx.translate(bw, 0); bx.scale(-1, 1); bx.drawImage(fx, 0, 0, bw, bh); bx.restore();
  bx.globalAlpha = 1;
  // the sparse short body hair: bright specks
  const hr = mulberry32(919);
  bx.fillStyle = 'rgba(255,255,255,0.35)';
  for (let i = 0; i < 1400; i++) {
    bx.fillRect(hr() * bw, (0.1 + hr() * 0.85) * bh, 1, 1 + hr() * 1.5);
  }

  const mk = (c, srgb) => {
    const t = new THREE.CanvasTexture(c);
    t.flipY = false;                        // v runs snout -> tail down the canvas
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 8;
    t.userData.shared = true;               // one for the session: no sweep may take it
    return t;
  };
  return { map: mk(cv, true), bump: mk(bcv, false) };
}

// The muzzle pad: the horseshoe of the upper lip, seen face-on. The canvas is
// the pad's own disc (up = toward the nostrils and the forehead): dense stiff
// bristles fill a thick U over the top and sides, the lip margin is a deep
// crease along the U's outline, and the mouth is the dark slit low in the
// gap of the horseshoe with the smoother lower lip under it.
function muzzleSkin() {
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const c = cv.getContext('2d');
  const img = c.createImageData(S, S), d = img.data;
  let o = 0;
  for (let py = 0; py < S; py++) {
    for (let px = 0; px < S; px++) {
      const n = fbm(px * 0.3, py * 0.3), nf = nz(px * 1.7, py * 1.7);
      const dx = (px - S / 2) / (S / 2), dy = (py - S / 2) / (S / 2);
      const r = Math.hypot(dx, dy);
      // the pad's skin: a shade darker than the body and pinker at the lip
      const k = (1 + (n - 0.5) * 0.18) * (1 + (nf - 0.5) * 0.08);
      const lip = smoothstep(0.55, 0.95, dy) * (1 - smoothstep(0.7, 1, r));
      d[o++] = clamp((0x72 + 0x1a * lip) * k, 0, 255);
      d[o++] = clamp((0x6c + 0x0c * lip) * k, 0, 255);
      d[o++] = clamp((0x62 + 0x08 * lip) * k, 0, 255);
      d[o++] = 255;
    }
  }
  c.putImageData(img, 0, 0);
  const rand = mulberry32(4471);
  const cx = S / 2, cy = S / 2;
  // the bristles: short pale stubs, densest over the top and the sides of the
  // U, leaning outward, each with a shadow
  c.lineCap = 'round';
  for (let i = 0; i < 1100; i++) {
    const phi = (rand() - 0.5) * 2 * 2.55;          // radians from straight up; the gap is the mouth
    const rho = (0.22 + Math.pow(rand(), 0.7) * 0.74) * (S / 2);
    const x = cx + Math.sin(phi) * rho, y = cy - Math.cos(phi) * rho;
    const len = 2.5 + rand() * 4.5, ang = phi - Math.PI / 2 + (rand() - 0.5) * 1.4;
    const dxl = Math.cos(ang) * len, dyl = Math.sin(ang) * len;
    c.strokeStyle = `rgba(28,26,23,${0.25 + rand() * 0.25})`; c.lineWidth = 1.4;
    c.beginPath(); c.moveTo(x + 0.7, y + 0.9); c.lineTo(x + dxl + 0.7, y + dyl + 0.9); c.stroke();
    c.strokeStyle = `rgba(214,206,192,${0.45 + rand() * 0.4})`; c.lineWidth = 1.1;
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + dxl, y + dyl); c.stroke();
  }
  // the lip margin: the crease outlining the horseshoe
  c.strokeStyle = 'rgba(26,24,22,0.55)'; c.lineWidth = 4;
  c.beginPath();
  c.arc(cx, cy, 0.66 * (S / 2), Math.PI * 0.5 + 0.55, Math.PI * 2.5 - 0.55);
  c.stroke();
  c.strokeStyle = 'rgba(170,162,150,0.18)'; c.lineWidth = 2;
  c.beginPath();
  c.arc(cx, cy, 0.66 * (S / 2) + 4, Math.PI * 0.5 + 0.55, Math.PI * 2.5 - 0.55);
  c.stroke();
  // the mouth: a dark slit across the gap of the horseshoe, drawn down at the
  // corners, with a soft shadow under the pad's lower edge
  {
    const my = cy + 0.44 * (S / 2);
    const sg = c.createLinearGradient(0, my - 14, 0, my + 6);
    sg.addColorStop(0, 'rgba(20,18,16,0)');
    sg.addColorStop(1, 'rgba(20,18,16,0.45)');
    c.fillStyle = sg;
    c.fillRect(cx - 0.55 * (S / 2), my - 14, 1.1 * (S / 2), 20);
    c.strokeStyle = 'rgba(12,11,10,0.92)'; c.lineWidth = 5;
    c.beginPath();
    c.moveTo(cx - 0.50 * (S / 2), my + 7);
    c.quadraticCurveTo(cx, my - 9, cx + 0.50 * (S / 2), my + 7);
    c.stroke();
    c.strokeStyle = 'rgba(150,140,130,0.25)'; c.lineWidth = 2;
    c.beginPath();
    c.moveTo(cx - 0.48 * (S / 2), my + 12);
    c.quadraticCurveTo(cx, my - 3, cx + 0.48 * (S / 2), my + 12);
    c.stroke();
  }
  // the whole disc darkens toward its rim, where it turns away into the hull
  const rg = c.createRadialGradient(cx, cy, 0.55 * S / 2, cx, cy, S / 2);
  rg.addColorStop(0, 'rgba(0,0,0,0)');
  rg.addColorStop(1, 'rgba(0,0,0,0.16)');
  c.fillStyle = rg;
  c.fillRect(0, 0, S, S);

  // bump: the stubble and the mouth groove
  const bcv = document.createElement('canvas');
  bcv.width = bcv.height = S;
  const b = bcv.getContext('2d');
  const bimg = b.createImageData(S, S), bd = bimg.data;
  let q = 0;
  for (let i = 0; i < S * S; i++) {
    const g = 128 + (nz((i % S) * 1.9, Math.floor(i / S) * 1.9) - 0.5) * 70;
    bd[q++] = g; bd[q++] = g; bd[q++] = g; bd[q++] = 255;
  }
  b.putImageData(bimg, 0, 0);
  b.globalAlpha = 0.6;
  b.drawImage(cv, 0, 0);

  const mk = (cnv, srgb) => {
    const t = new THREE.CanvasTexture(cnv);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 4;
    t.userData.shared = true;
    return t;
  };
  return { map: mk(cv, true), bump: mk(bcv, false) };
}

// the flippers and flukes wear the hide's mid tone with the skin folds a
// paddle has along its span (u = span root -> tip, v = chord leading ->
// trailing edge), darkening a little toward the edges
function finSkin() {
  const W = 256, H = 256;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  const rand = mulberry32(70281);
  const img = c.createImageData(W, H), d = img.data;
  let o = 0;
  for (let py = 0; py < H; py++) {
    for (let px = 0; px < W; px++) {
      const u = px / W, v = py / H;
      const n = fbm(u * 40, v * 40), nf = nz(px * 0.8, py * 0.8);
      const edge = smoothstep(0.6, 1, u) * 0.18 + smoothstep(0.75, 1, v) * 0.14;
      const k = (1 + (n - 0.5) * 0.2) * (1 + (nf - 0.5) * 0.06) * (1 - edge);
      d[o++] = clamp(0x7c * k, 0, 255); d[o++] = clamp(0x78 * k, 0, 255); d[o++] = clamp(0x6f * k, 0, 255); d[o++] = 255;
    }
  }
  c.putImageData(img, 0, 0);
  c.lineCap = 'round';
  for (let i = 0; i < 14; i++) {
    const v = 0.1 + rand() * 0.8, u0 = rand() * 0.2, u1 = 0.5 + rand() * 0.45;
    c.strokeStyle = `rgba(40,38,34,${0.08 + rand() * 0.1})`; c.lineWidth = 1.5 + rand() * 1.5;
    c.beginPath();
    c.moveTo(u0 * W, v * H);
    c.quadraticCurveTo((u0 + u1) / 2 * W, (v + (rand() - 0.5) * 0.08) * H, u1 * W, (v + (rand() - 0.5) * 0.05) * H);
    c.stroke();
  }
  for (let i = 0; i < 5; i++) { // the odd pale nick on a fluke's edge
    const u = 0.3 + rand() * 0.65, v = rand() < 0.5 ? 0.04 : 0.94;
    c.strokeStyle = 'rgba(200,194,182,0.35)'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(u * W, v * H); c.lineTo((u + 0.04) * W, (v + (rand() - 0.5) * 0.03) * H); c.stroke();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.userData.shared = true;
  return t;
}

// ---------------------------------------------------------------- materials
// Shared across the session (the /components entry is marked shared so the
// viewer never disposes them). Thick wet skin: matte with a soft sheen, no
// lacquer — a dugong's back shows dull even when it breaks the surface.
let _mats = null;
function dugongMaterials() {
  if (_mats) return _mats;
  const { map, bump } = dugongSkin();
  const mz = muzzleSkin();
  _mats = {
    body: uwPatch(new THREE.MeshPhysicalMaterial({
      map, bumpMap: bump, bumpScale: 0.009,
      roughness: 0.58, metalness: 0, clearcoat: 0.28, clearcoatRoughness: 0.6,
    }), 'dugong'),
    fin: uwPatch(new THREE.MeshPhysicalMaterial({
      map: finSkin(), roughness: 0.6, metalness: 0,
      clearcoat: 0.25, clearcoatRoughness: 0.6, side: THREE.DoubleSide,
    }), 'dugong-fin'),
    finUnder: uwPatch(new THREE.MeshPhysicalMaterial({
      color: 0x8a847a, roughness: 0.62, metalness: 0,
      clearcoat: 0.2, clearcoatRoughness: 0.65, side: THREE.DoubleSide,
    }), 'dugong-finunder'),
    muzzle: uwPatch(new THREE.MeshPhysicalMaterial({
      map: mz.map, bumpMap: mz.bump, bumpScale: 0.006,
      roughness: 0.72, metalness: 0, clearcoat: 0.15, clearcoatRoughness: 0.7,
      side: THREE.DoubleSide,
    }), 'dugong-muzzle'),
    eye: uwPatch(new THREE.MeshPhysicalMaterial({
      color: 0x0b0a09, roughness: 0.1, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05,
    }), 'dugong-eye'),
  };
  return _mats;
}

// ------------------------------------------------------------------ the fins
// Lofted foils built as two open strips (suction and pressure face), like the
// whale shark's, so the underside of a flipper is its own material group and
// can wear the paler ventral tone. DoubleSide shading makes winding moot.
const rawFoil = (c) => 0.2969 * Math.sqrt(c) - 0.1260 * c - 0.3516 * c * c
  + 0.2843 * c * c * c - 0.1015 * c * c * c * c;
const F1 = rawFoil(1);
let FMAX = 0;
for (let i = 0; i <= 200; i++) { const c = i / 200, v = rawFoil(c) - c * F1; if (v > FMAX) FMAX = v; }
const foil = (c) => (rawFoil(c) - c * F1) / FMAX;

function finGeometry(spec, mirror) {
  const S = spec.stations;
  const cLe = curve(S.map((s) => [s.y, s.le])), cTe = curve(S.map((s) => [s.y, s.te]));
  const cTh = curve(S.map((s) => [s.y, s.th])), cOf = curve(S.map((s) => [s.y, s.off || 0]));
  const SP = spec.spanSeg || 20, CH = spec.chordSeg || 14, ms = mirror ? -1 : 1;
  const ymax = S[S.length - 1].y;
  const rowW = CH + 1, half = (SP + 1) * rowW;
  const pos = new Float32Array(half * 2 * 3), uv = new Float32Array(half * 2 * 2);
  let o = 0, q = 0;
  for (const sg of [1, -1]) {
    for (let i = 0; i <= SP; i++) {
      const sf = i / SP, y = ymax * sf;
      const le = cLe(y), te = cTe(y), th = Math.max(0, cTh(y)), of = cOf(y);
      for (let k = 0; k <= CH; k++) {
        const cf = k / CH;
        const x = le + (te - le) * cf, z = sg * th * foil(cf) + of;
        pos[o++] = -x * L; pos[o++] = y * L; pos[o++] = ms * z * L;
        uv[q++] = 0.03 + sf * 0.94;
        uv[q++] = 0.03 + cf * 0.94;
      }
    }
  }
  const nIdx = SP * CH * 6;
  const idx = new Uint16Array(nIdx * 2);
  let ii = 0;
  for (let h = 0; h < 2; h++) {
    const base = h * half;
    for (let i = 0; i < SP; i++) {
      for (let k = 0; k < CH; k++) {
        const a = base + i * rowW + k, b = base + (i + 1) * rowW + k;
        idx[ii++] = a; idx[ii++] = b; idx[ii++] = b + 1;
        idx[ii++] = a; idx[ii++] = b + 1; idx[ii++] = a + 1;
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.addGroup(0, nIdx, 0);
  g.addGroup(nIdx, nIdx, spec.paleUnder ? 1 : 0);
  g.computeVertexNormals();
  return g;
}

// t is the spine station the fin roots at; ay/az lift it off the spine in
// fractions of the local half-height/half-width; roll/pitch/yaw are degrees,
// roll measured from straight up (90 = horizontal, more = hanging down).
const FINS = [
  // the flippers: short paddles, about 15% of the length, rounded and
  // nail-less, set low on the chest just behind the head and carried angled
  // down and out (`walk` swings them further down, onto the sand)
  { name: 'flipper', t: 0.235, ay: -0.50, az: 0.82, pair: true, roll: 118, yaw: -14, pitch: 6,
    paleUnder: true, spanSeg: 18, chordSeg: 12,
    stations: [{ y: 0, le: 0, te: 0.060, th: 0.013, off: 0 },
      { y: 0.035, le: -0.006, te: 0.070, th: 0.011, off: 0.002 },
      { y: 0.075, le: -0.002, te: 0.075, th: 0.0085, off: 0.005 },
      { y: 0.110, le: 0.012, te: 0.070, th: 0.006, off: 0.008 },
      { y: 0.135, le: 0.030, te: 0.060, th: 0.0035, off: 0.010 },
      { y: 0.150, le: 0.046, te: 0.048, th: 0, off: 0.011 }] },
  // the flukes: two horizontal blades off the tail stock, pointed tips swept
  // back, the trailing edge concave between them. Rooted at 90% so the hull's
  // own closing taper ends INSIDE the root chord: that tip is the notch.
  { name: 'fluke', t: TC, ay: 0, az: 0, pair: true, roll: 90, spanSeg: 22, chordSeg: 14,
    stations: [{ y: 0, le: -0.012, te: 0.105, th: 0.014 },
      { y: 0.035, le: -0.006, te: 0.098, th: 0.012 },
      { y: 0.070, le: 0.008, te: 0.088, th: 0.009 },
      { y: 0.105, le: 0.030, te: 0.078, th: 0.006 },
      { y: 0.135, le: 0.058, te: 0.076, th: 0.003 },
      { y: 0.155, le: 0.080, te: 0.086, th: 0 }] },
];

// ------------------------------------------------------------- shared arrays
// Cross-sections, uv/index layout, rest normals and the rigid-tail bindings
// depend only on the profiles, so they are computed once; position/normal
// buffers are per animal.
let _shared = null;

const _tmpV = new THREE.Vector3();
const TS = new Float32Array(NS + 1);
for (let i = 0; i <= NS; i++) TS[i] = i / NS;

function spineEval(t, ph, amp, nod, out) {
  return out.set((0.5 - t) * L,
    (ycC(t) + nod * nodC(t)) * L + ampC(t) * L * amp * Math.sin(Math.PI * 2 * (0.8 * t - ph)),
    0);
}

function buildFrames(P, F, U, S, ph, amp, nod) {
  for (let i = 0; i <= NS; i++) spineEval(TS[i], ph, amp, nod, P[i]);
  for (let i = 0; i <= NS; i++) {
    _tmpV.copy(P[Math.min(NS, i + 1)]).sub(P[Math.max(0, i - 1)]);
    F[i].copy(_tmpV).multiplyScalar(-1).normalize();
    S[i].crossVectors(F[i], AX_Y);
    if (S[i].lengthSq() < 1e-9) S[i].set(0, 0, 1);
    S[i].normalize();
    U[i].crossVectors(S[i], F[i]).normalize();
  }
}

function writeBody(pa, na, P, F, U, S, secY, secZ, nLoc) {
  let o = 0;
  for (let i = 0; i <= NS; i++) {
    const p = P[i], u = U[i], s = S[i];
    for (let j = 0; j < RW; j++) {
      const k = i * RW + j, y = secY[k], z = secZ[k];
      pa[o] = p.x + u.x * y + s.x * z;
      pa[o + 1] = p.y + u.y * y + s.y * z;
      pa[o + 2] = p.z + u.z * y + s.z * z;
      if (na) {
        const f = F[i], a = nLoc[o], b = nLoc[o + 1], c = nLoc[o + 2];
        na[o] = f.x * a + u.x * b + s.x * c;
        na[o + 1] = f.y * a + u.y * b + s.y * c;
        na[o + 2] = f.z * a + u.z * b + s.z * c;
      }
      o += 3;
    }
  }
}

function sharedParts() {
  if (_shared) return _shared;
  const V = (NS + 1) * RW;

  // superelliptic ribs in local (up, side) coordinates
  const secY = new Float32Array(V), secZ = new Float32Array(V);
  for (let i = 0; i <= NS; i++) {
    const t = TS[i], w = halfW(t) * L, h = halfH(t) * L, nT = nTopC(t), nB = nBotC(t);
    for (let j = 0; j < RW; j++) {
      const th = (j / NR) * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
      const e = 2 / (c >= 0 ? nT : nB), k = i * RW + j;
      secY[k] = h * Math.sign(c) * Math.pow(Math.abs(c), e);
      secZ[k] = w * Math.sign(s) * Math.pow(Math.abs(s), e);
    }
  }

  // u wraps the girth (0 = dorsal midline), v runs snout to tail
  const uv = new Float32Array(V * 2);
  for (let i = 0; i <= NS; i++) {
    for (let j = 0; j < RW; j++) { const k = (i * RW + j) * 2; uv[k] = j / NR; uv[k + 1] = TS[i]; }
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

  // rest-pose smooth normals, decomposed into each rib's own frame so the
  // flexed spine can rebuild them by hand
  const restP = [], restF = [], restU = [], restS = [];
  for (let i = 0; i <= NS; i++) {
    restP.push(new THREE.Vector3()); restF.push(new THREE.Vector3());
    restU.push(new THREE.Vector3()); restS.push(new THREE.Vector3());
  }
  buildFrames(restP, restF, restU, restS, 0, 0, 0);
  const restPos = new Float32Array(V * 3);
  writeBody(restPos, null, restP, restF, restU, restS, secY, secZ, null);
  const probe = new THREE.BufferGeometry();
  probe.setAttribute('position', new THREE.BufferAttribute(restPos, 3));
  probe.setIndex(new THREE.BufferAttribute(index.slice(), 1));
  probe.computeVertexNormals();
  const nSmooth = probe.attributes.normal.array;
  const nLoc = new Float32Array(V * 3);
  for (let i = 0; i <= NS; i++) {
    const F = restF[i], U = restU[i], S = restS[i];
    for (let j = 0; j < RW; j++) {
      const o = (i * RW + j) * 3, x = nSmooth[o], y = nSmooth[o + 1], z = nSmooth[o + 2];
      nLoc[o] = x * F.x + y * F.y + z * F.z;
      nLoc[o + 1] = x * U.x + y * U.y + z * U.z;
      nLoc[o + 2] = x * S.x + y * S.y + z * S.z;
    }
  }
  probe.dispose();

  // the tail stock past IC keeps its shape and swings on that one frame
  const rel = new Array(NS + 1).fill(null);
  {
    const F = restF[IC], U = restU[IC], S = restS[IC], org = restP[IC];
    const dec = (v) => ({ a: v.dot(F), b: v.dot(U), c: v.dot(S) });
    for (let i = IC + 1; i <= NS; i++) {
      const d = new THREE.Vector3().subVectors(restP[i], org);
      rel[i] = { p: dec(d), f: dec(restF[i]), u: dec(restU[i]), s: dec(restS[i]) };
    }
  }

  // the muzzle pad's dome: rings shrinking from the rim to a pinprick centre
  // (never a single point, so no triangle degenerates and the per-frame
  // normals stay finite), each bulged ahead of the rim plane
  const padR = new Float32Array(KC + 1), padD = new Float32Array(KC + 1);
  for (let k = 0; k <= KC; k++) {
    const r = k < KC ? Math.cos((k / KC) * Math.PI * 0.5) : 0.02;
    padR[k] = r;
    padD[k] = 1 - r * r;
  }
  const padUv = new Float32Array((KC + 1) * RW * 2);
  {
    let q = 0;
    for (let k = 0; k <= KC; k++) {
      for (let j = 0; j < RW; j++) {
        const th = (j / NR) * Math.PI * 2;
        padUv[q++] = 0.5 + 0.48 * padR[k] * Math.sin(th);
        padUv[q++] = 0.5 + 0.48 * padR[k] * Math.cos(th);
      }
    }
  }
  const padIdx = new Uint16Array(KC * NR * 6);
  {
    let pi = 0;
    for (let k = 0; k < KC; k++) {
      for (let j = 0; j < NR; j++) {
        const a = k * RW + j, b = (k + 1) * RW + j, c = (k + 1) * RW + j + 1, d = k * RW + j + 1;
        padIdx[pi++] = a; padIdx[pi++] = c; padIdx[pi++] = b;
        padIdx[pi++] = a; padIdx[pi++] = d; padIdx[pi++] = c;
      }
    }
  }

  _shared = { V, secY, secZ, uv, index, nLoc, rel, padR, padD, padUv, padIdx };
  return _shared;
}

// ------------------------------------------------------------------- the rig
// Returns the dugong in its own space (nose +x, mid-length at the origin) plus
// the flex driver. `update(pose)` takes:
//   beat    tail-beat phase in cycles (world/dugong.js runs it slow: ~0.5 Hz)
//   amp     stroke amplitude 0..1 — grazing it barely moves
//   nod     0..1 extra droop of the head, for rooting the pad into the grass
//   walk    0..1 how much the flippers walk the sand (antiphase strokes)
//   stroke  the flippers' walking phase in cycles
//   chew    a phase in cycles for the lip working (nothing at 0)
// `extent` is how far it reaches above and below its spine at rest, measured
// off the hull, pad and flukes only — the flippers hang below the belly and
// are meant to touch the sand — and `snout`/`nostril` are LIVE points in rig
// space (the pad's centre; the top of the snout tip), rewritten each update.
const NI = Math.round(NOSTRIL_T * NS);    // the nostrils' spine station

export function buildDugongMesh() {
  const { V, secY, secZ, uv, index, nLoc, rel, padR, padD, padUv, padIdx } = sharedParts();
  const mats = dugongMaterials();
  const group = new THREE.Group();
  group.name = 'dugong-rig';

  const posArr = new Float32Array(V * 3), nrmArr = new Float32Array(V * 3);
  const bodyGeo = new THREE.BufferGeometry();
  bodyGeo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  bodyGeo.setAttribute('normal', new THREE.BufferAttribute(nrmArr, 3));
  bodyGeo.setAttribute('uv', new THREE.BufferAttribute(uv.slice(), 2));
  bodyGeo.setIndex(new THREE.BufferAttribute(index.slice(), 1));
  // rewritten every frame: pin a bound generous enough for any pose
  bodyGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), L * 0.62);
  const bodyMesh = new THREE.Mesh(bodyGeo, mats.body);
  group.add(bodyMesh);

  // the muzzle pad: a domed fan cap over the first ring, rebuilt from the
  // hull's own rim each frame so the join is watertight whatever the head does
  const padPos = new Float32Array((KC + 1) * RW * 3);
  const padGeo = new THREE.BufferGeometry();
  padGeo.setAttribute('position', new THREE.BufferAttribute(padPos, 3));
  padGeo.setAttribute('uv', new THREE.BufferAttribute(padUv.slice(), 2));
  padGeo.setIndex(new THREE.BufferAttribute(padIdx.slice(), 1));
  padGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(L * 0.5, -0.1 * L, 0), L * 0.16);
  const padMesh = new THREE.Mesh(padGeo, mats.muzzle);
  group.add(padMesh);

  const P = [], F = [], U = [], S = [];
  for (let i = 0; i <= NS; i++) {
    P.push(new THREE.Vector3()); F.push(new THREE.Vector3());
    U.push(new THREE.Vector3()); S.push(new THREE.Vector3());
  }

  const finObjs = [];
  for (const spec of FINS) {
    for (const sd of spec.pair ? [1, -1] : [0]) {
      const mesh = new THREE.Mesh(
        finGeometry(spec, sd < 0),
        spec.paleUnder ? [mats.fin, mats.finUnder] : [mats.fin, mats.fin]);
      mesh.name = spec.name;
      group.add(mesh);
      const sgn = sd < 0 ? -1 : 1, rad = Math.PI / 180;
      const q = new THREE.Quaternion()
        .setFromAxisAngle(AX_Y, (spec.yaw || 0) * rad * sgn)
        .multiply(new THREE.Quaternion().setFromAxisAngle(AX_Z, (spec.pitch || 0) * rad))
        .multiply(new THREE.Quaternion().setFromAxisAngle(AX_X, (spec.roll || 0) * rad * sgn));
      finObjs.push({
        mesh, i: Math.round(spec.t * NS), q, sgn, flipper: spec.name === 'flipper',
        ay: (spec.ay || 0) * halfH(spec.t) * L,
        az: (spec.az || 0) * (sd === 0 ? 1 : sgn) * halfW(spec.t) * L,
      });
    }
  }

  // The eyes: tiny dark beads, set into the painted sockets on the sides of
  // the head. Their offsets come from the section table at the socket's own
  // lattice point, so the bead sits exactly where the paint puts the socket
  // whatever the profiles do; it is then sunk half a radius along the
  // outward direction so it reads as an eye IN a socket rather than a pearl
  // stuck on the cheek.
  const eyeObjs = [];
  {
    const R = 0.0052 * L, k = EYE_I * RW + EYE_J;
    const sy = secY[k], sz = secZ[k], m = Math.hypot(sy, sz) || 1;
    const ballGeo = new THREE.SphereGeometry(R, 14, 10);
    for (const sd of [1, -1]) {
      const ball = new THREE.Mesh(sd > 0 ? ballGeo : ballGeo.clone(), mats.eye);
      group.add(ball);
      eyeObjs.push({
        g: ball, i: EYE_I,
        ay: sy - (sy / m) * R * 0.5,
        az: sd * (sz - (sz / m) * R * 0.5),
      });
    }
  }

  const snout = new THREE.Vector3(), nostril = new THREE.Vector3();
  const mB = new THREE.Matrix4(), qB = new THREE.Quaternion(),
    qX = new THREE.Quaternion(), qZ = new THREE.Quaternion(), vP = new THREE.Vector3();

  function update({ beat = 0, amp = 1, nod = 0, walk = 0, stroke = 0, chew = 0 } = {}) {
    buildFrames(P, F, U, S, beat, amp, nod);
    // swing the rigid tail stock off the peduncle frame
    const f0 = F[IC], u0 = U[IC], s0 = S[IC], p0 = P[IC];
    for (let i = IC + 1; i <= NS; i++) {
      const r = rel[i];
      P[i].copy(p0).addScaledVector(f0, r.p.a).addScaledVector(u0, r.p.b).addScaledVector(s0, r.p.c);
      F[i].set(0, 0, 0).addScaledVector(f0, r.f.a).addScaledVector(u0, r.f.b).addScaledVector(s0, r.f.c);
      U[i].set(0, 0, 0).addScaledVector(f0, r.u.a).addScaledVector(u0, r.u.b).addScaledVector(s0, r.u.c);
      S[i].set(0, 0, 0).addScaledVector(f0, r.s.a).addScaledVector(u0, r.s.b).addScaledVector(s0, r.s.c);
    }
    writeBody(posArr, nrmArr, P, F, U, S, secY, secZ, nLoc);
    bodyGeo.attributes.position.needsUpdate = true;
    bodyGeo.attributes.normal.needsUpdate = true;

    // the pad: shrink the rim ring toward the spine point and bulge it ahead
    // along the head's own forward; the lip works as a slow swell of the dome
    const dome = DOME * (1 + 0.35 * Math.sin(chew * Math.PI * 2));
    const C = P[0], Fh = F[0];
    for (let k = 0; k <= KC; k++) {
      const r = padR[k], dk = padD[k] * dome;
      for (let j = 0; j < RW; j++) {
        const o = (k * RW + j) * 3, s = j * 3;
        padPos[o] = C.x + (posArr[s] - C.x) * r + Fh.x * dk;
        padPos[o + 1] = C.y + (posArr[s + 1] - C.y) * r + Fh.y * dk;
        padPos[o + 2] = C.z + (posArr[s + 2] - C.z) * r + Fh.z * dk;
      }
    }
    padGeo.attributes.position.needsUpdate = true;
    padGeo.computeVertexNormals();
    snout.copy(C).addScaledVector(Fh, dome);
    // the breathing point: the painted nostril's own station, on the crown of
    // the snout (j = 0 is the dorsal midline), so the brain lifts THAT clear
    // of the water rather than the tip of the muzzle
    nostril.copy(P[NI]).addScaledVector(U[NI], secY[NI * RW]);

    for (const fo of finObjs) {
      const i = fo.i;
      vP.copy(P[i]).addScaledVector(U[i], fo.ay).addScaledVector(S[i], fo.az);
      fo.mesh.position.copy(vP);
      mB.makeBasis(F[i], U[i], S[i]);
      qB.setFromRotationMatrix(mB);
      fo.mesh.quaternion.copy(qB).multiply(fo.q);
      if (fo.flipper) {
        // swimming: a gentle in-phase flutter about the chord. Walking: the
        // pair alternates, each sweeping back through the power stroke with
        // the blade pressed down, then lifting and reaching forward
        const ph = stroke * Math.PI * 2 + (fo.sgn < 0 ? Math.PI : 0);
        const sweep = Math.sin(ph) * 0.42 * walk;
        const lift = (0.3 - 0.25 * Math.cos(ph)) * walk;
        const flap = Math.sin(beat * Math.PI * 2 + fo.sgn * 0.3) * 0.07 * amp * (1 - walk);
        qZ.setFromAxisAngle(AX_Z, sweep);
        qX.setFromAxisAngle(AX_X, (flap + lift) * fo.sgn);
        fo.mesh.quaternion.multiply(qZ).multiply(qX);
      }
    }
    for (const eo of eyeObjs) {
      const i = eo.i;
      vP.copy(P[i]).addScaledVector(U[i], eo.ay).addScaledVector(S[i], eo.az);
      eo.g.position.copy(vP);
      mB.makeBasis(F[i], U[i], S[i]);
      eo.g.quaternion.setFromRotationMatrix(mB);
    }
  }

  update();
  // how far it reaches above and below its spine at rest, off the hull, the
  // pad and the flukes (the flippers are left out on purpose: they hang below
  // the belly and are supposed to touch the sand when it grazes)
  const box = new THREE.Box3();
  box.expandByObject(bodyMesh);
  box.expandByObject(padMesh);
  for (const fo of finObjs) if (!fo.flipper) box.expandByObject(fo.mesh);
  const extent = { up: box.max.y, down: -box.min.y };
  bodyGeo.boundingBox = null; // measured off the rest pose: do not let it cache
  return { group, update, extent, snout, nostril };
}
