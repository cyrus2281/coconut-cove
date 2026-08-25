// The bottlenose dolphin as an asset. A fusiform hull lofted from super-
// elliptic ribs along the nose-to-fluke axis, with four lofted foils merged
// into the same buffer (the sickle dorsal, a pair of pectorals, the two
// horizontal fluke blades) so the whole animal is ONE instanced geometry and
// the pod costs one draw call. Nose +x, origin at mid-length, like every
// other body here.
//
// Where the shark flexes its spine on the CPU — it can afford to, there are
// only ever one or two — the pod flexes in the vertex shader, the way the
// reef fish do in fishcraft.js. Two differences from a fish: a cetacean beats
// dorsoventrally, so the travelling wave heaves the spine in Y rather than
// swinging it in Z; and each vertex is swung onto the spine's local tangent
// instead of sheared, which is what gives the fluke its angle of attack for
// free (and lets the normals be rotated with it, so the flex shades right).
// The stroke phase is a per-instance attribute rather than a clock, so
// world/dolphins.js can lock the beat to the leap.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../core/rng.js';
import {
  uwAttach, UW_WPOS_VERT, UW_FRAG_DECL, UW_CAUSTIC_FRAG,
} from '../world/underwater.js';

export const DOLPHIN_LEN = 2.8;            // rostrum to fluke notch, metres
const L = DOLPHIN_LEN;
const NS = 56, NR = 20, RW = NR + 1;       // spine slices, girth ring
// The body owns the top of the skin; the foils sample the strip under it.
const BODY_V = 0.90, FIN_V0 = 0.925, FIN_V1 = 0.995;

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

// ------------------------------------------------------------- body profiles
// every value is a fraction of the total length; t runs 0 at the rostrum tip
// to 1 at the fluke notch. The short beak, the melon swelling behind it and
// the laterally-flattened tail stock are all in here.
// The tail stock carries the whole animal's thrust and is built like it: at
// the fluke insertion this is ~20 cm deep and ~11 cm wide on a 2.8 m animal,
// which is life size. It used to taper away to a 4 cm needle, and a dolphin
// with a rat's tail reads wrong at any distance.
const halfH = curve([[0, 0.005], [0.02, 0.015], [0.05, 0.022], [0.08, 0.029],
  [0.12, 0.053], [0.18, 0.077], [0.26, 0.094], [0.35, 0.100], [0.45, 0.097],
  [0.55, 0.087], [0.65, 0.074], [0.75, 0.060], [0.84, 0.045], [0.90, 0.035],
  [0.95, 0.023], [0.98, 0.013], [1, 0.004]]);
const halfW = curve([[0, 0.004], [0.02, 0.013], [0.05, 0.018], [0.08, 0.023],
  [0.12, 0.044], [0.18, 0.063], [0.26, 0.078], [0.35, 0.083], [0.45, 0.079],
  [0.55, 0.068], [0.65, 0.055], [0.75, 0.041], [0.84, 0.028], [0.90, 0.020],
  [0.95, 0.013], [0.98, 0.007], [1, 0.003]]);
// the rest camber: the beak hangs a little below the body's axis, the back
// carries a shallow rise through the dorsal
const camb = curve([[0, -0.011], [0.06, -0.013], [0.12, -0.004], [0.3, 0.004],
  [0.5, 0.004], [0.7, 0.002], [0.9, 0], [1, 0]]);
// superellipse exponents: near-circular sections, the belly a touch fuller
// than the back, flattening out along the peduncle
const nTopC = curve([[0, 2.05], [0.2, 2.15], [0.5, 2.2], [0.8, 2.3], [1, 2.4]]);
const nBotC = curve([[0, 2.1], [0.2, 2.3], [0.5, 2.35], [0.8, 2.3], [1, 2.4]]);

// The cape's lower edge, as a circumferential position: 0 is the dorsal
// ridge, 0.5 the belly midline. It pinches to a peak behind the blowhole and
// sweeps down over the flank, the way a bottlenose's does.
const cape = curve([[0, 0.35], [0.05, 0.31], [0.13, 0.235], [0.22, 0.30],
  [0.35, 0.335], [0.5, 0.345], [0.7, 0.35], [0.85, 0.365], [1, 0.41]]);

// ------------------------------------------------------------------ the hide
// Countershaded slate over cream: the dark cape, a pale flank wash under it,
// a near-white belly, the blowhole, the eye and the mouth line, and the pale
// rake scars every wild dolphin wears. Painted once and shared by the pod.
const SKIN_W = 512, SKIN_H = 1024;

// seeded value noise, period 256 on both axes so the girth wrap has no seam
const GN = 256, grid = new Float32Array(GN * GN);
{
  const rnd = mulberry32(4409);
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
const fbm = (x, y) => 0.6 * nz(x, y) + 0.27 * nz(x * 2, y * 2) + 0.13 * nz(x * 4, y * 4);

function dolphinSkin() {
  const W = SKIN_W, H = SKIN_H, SK = W / 512;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(W, H), d = img.data;
  const cCape = [0x3c, 0x44, 0x4d], cCape2 = [0x52, 0x5b, 0x64];
  const cFlank = [0x84, 0x8c, 0x92], cFlank2 = [0xb2, 0xb7, 0xb7];
  const cBelly = [0xe7, 0xe1, 0xda], cBlush = [0xef, 0xdd, 0xd6];
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  let o = 0;
  for (let py = 0; py < H; py++) {
    const vc = py / (H - 1);
    // the body region, then the foil strip: both countershade off `a`, so a
    // blade sampling the strip picks up a back or a belly tone by where it
    // reads across the girth
    const inBody = vc <= BODY_V;
    const v = inBody ? vc / BODY_V : 0.5;
    const b = inBody ? cape(v) : 0.30;
    for (let px = 0; px < W; px++) {
      const u = px / W, a = u <= 0.5 ? u : 1 - u;
      const n = fbm(u * 256, v * 420), nf = nz(u * W, py);
      // cape: darkest along the ridge, easing out to its edge
      let col = mix(cCape, cCape2, smoothstep(0, 1, a / b));
      // then the flank wash, then the belly
      col = mix(col, mix(cFlank, cFlank2, smoothstep(0, 0.55, (a - b) / 0.1)),
        smoothstep(b - 0.012, b + 0.014, a));
      const bel = b + 0.085 + (inBody ? 0.02 * smoothstep(0.6, 1, v) : 0);
      col = mix(col, mix(cBelly, cBlush, smoothstep(0.25, 0.5, a)),
        smoothstep(bel - 0.01, bel + 0.03, a));
      // a faint spinal blaze and a whole-body mottle keep it off flat gray
      const k = (1 + (n - 0.5) * 0.10) * (1 + (nf - 0.5) * 0.03)
        * (1 - 0.05 * Math.exp(-Math.pow(a / 0.05, 2)));
      d[o++] = clamp(col[0] * k, 0, 255);
      d[o++] = clamp(col[1] * k, 0, 255);
      d[o++] = clamp(col[2] * k, 0, 255);
      d[o++] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // features go on one flank and are mirrored across the girth. A feature
  // drawn at a = 0 (the blowhole) lands half on each edge of the canvas and
  // the mirror completes it, which the wrapped u then stitches back up.
  const fx = document.createElement('canvas');
  fx.width = W; fx.height = H;
  const f = fx.getContext('2d');
  const rand = mulberry32(3187);
  f.lineCap = 'round';
  const A = (a) => a * W, V = (v) => v * BODY_V * H;

  // the blowhole: a crescent on the ridge, lipped forward
  f.beginPath();
  f.arc(A(0), V(0.118), 0.018 * W, -0.55, 0.55);
  f.strokeStyle = 'rgba(24,27,31,.85)'; f.lineWidth = 5 * SK; f.stroke();
  f.beginPath();
  f.arc(A(0), V(0.108), 0.019 * W, -0.5, 0.5);
  f.strokeStyle = 'rgba(150,155,158,.35)'; f.lineWidth = 2.4 * SK; f.stroke();

  // the mouth: the long gape line back to a corner set below the eye, with
  // the upward hook that reads as the smile
  f.beginPath();
  f.moveTo(A(0.455), V(0.006));
  f.bezierCurveTo(A(0.40), V(0.042), A(0.345), V(0.088), A(0.302), V(0.128));
  f.strokeStyle = 'rgba(38,40,44,.8)'; f.lineWidth = 3.4 * SK; f.stroke();
  f.beginPath();
  f.moveTo(A(0.302), V(0.128));
  f.quadraticCurveTo(A(0.288), V(0.136), A(0.276), V(0.132));
  f.strokeStyle = 'rgba(38,40,44,.7)'; f.lineWidth = 3 * SK; f.stroke();
  // the pale lower lip just under it
  f.beginPath();
  f.moveTo(A(0.468), V(0.008));
  f.bezierCurveTo(A(0.415), V(0.046), A(0.360), V(0.092), A(0.316), V(0.131));
  f.strokeStyle = 'rgba(232,226,216,.35)'; f.lineWidth = 2.4 * SK; f.stroke();

  // the eye, and the dark bridle stripe that runs from it to the flipper
  {
    const cx = A(0.212), cy = V(0.152), R = 0.016 * W;
    let g = f.createRadialGradient(cx, cy, R * 0.8, cx, cy, R * 3);
    g.addColorStop(0, 'rgba(30,33,37,.55)');
    g.addColorStop(0.5, 'rgba(30,33,37,.16)');
    g.addColorStop(1, 'rgba(30,33,37,0)');
    f.fillStyle = g;
    f.beginPath(); f.arc(cx, cy, R * 3, 0, Math.PI * 2); f.fill();
    f.fillStyle = '#0b0d10';
    f.save(); f.translate(cx, cy); f.scale(1, 1.15);
    f.beginPath(); f.arc(0, 0, R, 0, Math.PI * 2); f.fill();
    f.restore();
    f.fillStyle = 'rgba(255,255,255,.85)';
    f.beginPath(); f.arc(cx - R * 0.32, cy - R * 0.34, R * 0.26, 0, Math.PI * 2); f.fill();
    f.fillStyle = 'rgba(255,255,255,.3)';
    f.beginPath(); f.arc(cx + R * 0.3, cy + R * 0.3, R * 0.13, 0, Math.PI * 2); f.fill();
    // bridle
    f.beginPath();
    f.moveTo(cx + R * 1.4, cy + R * 1.2);
    f.quadraticCurveTo(A(0.255), V(0.185), A(0.295), V(0.215));
    f.strokeStyle = 'rgba(58,64,70,.4)'; f.lineWidth = 7 * SK; f.stroke();
    // and the faint blaze forward of the eye, up over the melon
    f.beginPath();
    f.moveTo(cx - R * 1.6, cy - R * 0.8);
    f.quadraticCurveTo(A(0.155), V(0.105), A(0.13), V(0.062));
    f.strokeStyle = 'rgba(206,210,212,.16)'; f.lineWidth = 6 * SK; f.stroke();
  }

  // rake scars: pale parallel scratches from another dolphin's teeth, in
  // little sets across the flank and the tail stock
  for (let i = 0; i < 13; i++) {
    const v0 = 0.20 + rand() * 0.68;
    const a0 = 0.07 + rand() * 0.30;
    const len = 0.02 + rand() * 0.05, lean = (rand() - 0.5) * 0.5;
    const n = 3 + Math.floor(rand() * 3);
    for (let k = 0; k < n; k++) {
      const off = (k - (n - 1) / 2) * 0.011;
      f.beginPath();
      f.moveTo(A(a0 + off), V(v0));
      f.lineTo(A(a0 + off + lean * len), V(v0 + len));
      f.strokeStyle = `rgba(232,230,226,${0.10 + rand() * 0.13})`;
      f.lineWidth = (1 + rand()) * SK;
      f.stroke();
    }
  }
  // the umbilical scar, on the belly midline
  f.fillStyle = 'rgba(150,140,134,.35)';
  f.beginPath(); f.ellipse(A(0.5), V(0.44), 0.004 * W, 0.006 * H * BODY_V, 0, 0, Math.PI * 2); f.fill();

  ctx.drawImage(fx, 0, 0);
  ctx.save(); ctx.translate(W, 0); ctx.scale(-1, 1); ctx.drawImage(fx, 0, 0); ctx.restore();

  // The foil strip, drawn straight onto the base: a chordwise shade so a
  // blade thins toward its trailing edge, and a pale rim along it.
  {
    const y0 = FIN_V0 * H, y1 = FIN_V1 * H;
    const g = ctx.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, 'rgba(18,20,24,0.22)');
    g.addColorStop(0.55, 'rgba(18,20,24,0)');
    g.addColorStop(1, 'rgba(18,20,24,0.16)');
    ctx.fillStyle = g;
    ctx.fillRect(0, y0, W, y1 - y0);
  }

  // bump: dolphin skin is glassy, so this is almost nothing — the mouth
  // groove, the blowhole and the rakes, over a whisper of grain
  const bw = W >> 1, bh = H >> 1;
  const bcv = document.createElement('canvas');
  bcv.width = bw; bcv.height = bh;
  const bx = bcv.getContext('2d');
  const bimg = bx.createImageData(bw, bh), bd = bimg.data;
  let p = 0;
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const g = 128 + (nz(x * 2, y * 2) - 0.5) * 16;
      bd[p++] = g; bd[p++] = g; bd[p++] = g; bd[p++] = 255;
    }
  }
  bx.putImageData(bimg, 0, 0);
  bx.globalAlpha = 0.5;
  bx.drawImage(fx, 0, 0, bw, bh);
  bx.save(); bx.translate(bw, 0); bx.scale(-1, 1); bx.drawImage(fx, 0, 0, bw, bh); bx.restore();

  const mk = (c, srgb) => {
    const t = new THREE.CanvasTexture(c);
    t.flipY = false;                      // v runs rostrum -> fluke down the canvas
    t.wrapS = THREE.RepeatWrapping;       // u wraps the girth
    t.wrapT = THREE.ClampToEdgeWrapping;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 8;
    return t;
  };
  return { map: mk(cv, true), bump: mk(bcv, false) };
}

// ------------------------------------------------------------------ material
// The flex, and the shared caustic light through the uw patch. HEAD_AMP is
// tiny and TAIL_POW steep: a dolphin's thorax is stiff and all of the stroke
// lives in the peduncle.
const WAVE_K = 2.0;      // radians of travelling-wave phase across the body
const HEAD_AMP = 0.006;  // heave at the rostrum, as a fraction of the length
const TAIL_SPAN = 0.100; // and how much more the fluke gets
const TAIL_POW = 2.6;

const FLEX_GLSL = /* glsl */ `
// The stroke at this vertex's station: (spine heave, spine tangent angle).
// The caller swings both the vertex and its normal onto that frame, so the
// fluke picks up its angle of attack from the curve rather than a fudge.
vec2 dolphinFlex(vec3 p) {
  float u = clamp((${(L / 2).toFixed(4)} - p.x) / ${L.toFixed(4)}, 0.0, 1.0);
  float ph = aBeat.x - u * ${WAVE_K.toFixed(2)};
  float env = ${HEAD_AMP.toFixed(4)} + pow(u, ${TAIL_POW.toFixed(2)}) * ${TAIL_SPAN.toFixed(3)};
  float dEnv = ${TAIL_POW.toFixed(2)} * pow(u, ${(TAIL_POW - 1).toFixed(2)}) * ${TAIL_SPAN.toFixed(3)};
  float amp = aBeat.y * ${L.toFixed(4)};
  float h = sin(ph) * env * amp;
  // du/dx is -1/LEN, so the slope along the body flips sign with the chain
  float dh = -(sin(ph) * dEnv - cos(ph) * ${WAVE_K.toFixed(2)} * env) * amp / ${L.toFixed(4)};
  return vec2(h, atan(dh));
}
`;

let _mat = null;
export function dolphinMaterial() {
  if (_mat) return _mat;
  const { map, bump } = dolphinSkin();
  const mat = new THREE.MeshPhysicalMaterial({
    map, bumpMap: bump, bumpScale: 0.0016,
    roughness: 0.30, metalness: 0,
    // wet rubber straight out of the sea: a hard, tight clearcoat is what
    // catches the low sun and makes a surfacing back glisten
    clearcoat: 0.95, clearcoatRoughness: 0.10,
  });
  mat.onBeforeCompile = (shader) => {
    uwAttach(shader);
    shader.vertexShader = `
      attribute vec2 aBeat;   // x = stroke phase (rad), y = stroke amplitude
      varying vec3 vWPos;
      ${FLEX_GLSL}
    ` + shader.vertexShader
      .replace('#include <beginnormal_vertex>', `
      vec2 dFlex = dolphinFlex(position);
      #include <beginnormal_vertex>
      {
        float fc = cos(dFlex.y), fs = sin(dFlex.y);
        objectNormal = vec3(objectNormal.x * fc - objectNormal.y * fs,
                            objectNormal.x * fs + objectNormal.y * fc,
                            objectNormal.z);
      }`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        float fc = cos(dFlex.y), fs = sin(dFlex.y);
        transformed = vec3(transformed.x - transformed.y * fs,
                           dFlex.x + transformed.y * fc,
                           transformed.z);
      }`)
      .replace('#include <project_vertex>', `#include <project_vertex>
      ${UW_WPOS_VERT}`);
    shader.fragmentShader = UW_FRAG_DECL + shader.fragmentShader
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      ${UW_CAUSTIC_FRAG}`);
  };
  mat.customProgramCacheKey = () => 'dolphin';
  _mat = mat;
  return mat;
}

// per-instance stroke for a pod of `count`: (phase, amplitude), rewritten
// every frame by the brain
export function beatAttribute(geo, count) {
  const a = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) { a[i * 2] = 0; a[i * 2 + 1] = 1; }
  const attr = new THREE.InstancedBufferAttribute(a, 2);
  geo.setAttribute('aBeat', attr);
  return attr;
}

// ------------------------------------------------------------------ the foils
// Each is a lofted symmetric foil: leading and trailing edge, half-thickness
// and lateral offset per span station, all in fractions of the length. The
// same loft builds the dorsal, the pectorals and the two fluke blades.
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
  const SP = spec.spanSeg || 14, CH = spec.chordSeg || 12, ring = CH * 2, ms = mirror ? -1 : 1;
  const ymax = S[S.length - 1].y;
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= SP; i++) {
    const sf = i / SP, y = ymax * sf;
    const le = cLe(y), of = cOf(y);
    const th = Math.max(0, cTh(y));
    // A trailing edge that crosses forward of the leading edge does not make a
    // narrow blade, it makes an inside-out one: the chord goes negative, the
    // foil runs backwards and the surface folds through itself with its
    // normals flipped, which reads as a twisted sliver hanging off the tip.
    // The station tables are hand written, so hold the chord open here rather
    // than trusting them.
    const te = Math.max(cTe(y), le + 1e-4);
    for (let k = 0; k < ring; k++) {
      const kk = k <= CH ? k : ring - k, c = kk / CH, sg = k <= CH ? 1 : -1;
      const x = le + (te - le) * c, z = sg * th * foil(c) + of;
      pos.push(-x * L, y * L, ms * z * L);
      // the strip: each face of the blade reads its own girth position, so
      // one picks up a cape tone and the other a belly tone. uPos is the
      // +thickness face, and the ±90-odd degrees of roll below turn that one
      // into the UNDERSIDE on the flippers and the flukes — which is why
      // those two hand it the pale value. The dorsal has no roll and is dark
      // on both cheeks anyway.
      uv.push(sg > 0 ? spec.uPos ?? 0.10 : spec.uNeg ?? 0.40,
        FIN_V0 + (FIN_V1 - FIN_V0) * (0.12 + 0.8 * c));
    }
  }
  for (let i = 0; i < SP; i++) {
    for (let k = 0; k < ring; k++) {
      const k2 = (k + 1) % ring;
      const a = i * ring + k, b = (i + 1) * ring + k, c = (i + 1) * ring + k2, d = i * ring + k2;
      if (mirror) { idx.push(a, c, b, a, d, c); } else { idx.push(a, b, c, a, c, d); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// t is the station the foil roots at; ay/az lift it off the axis in fractions
// of the local half-height / half-width; roll/pitch/yaw are degrees
const FOILS = [
  // the sickle dorsal: swept leading edge, concave trailing edge, tip over
  // the aft third of its base
  { name: 'dorsal', t: 0.44, ay: 0.80, az: 0, uPos: 0.06, uNeg: 0.10,
    stations: [{ y: 0, le: 0, te: 0.145, th: 0.016 }, { y: 0.022, le: 0.010, te: 0.135, th: 0.014 },
      { y: 0.048, le: 0.026, te: 0.120, th: 0.011 }, { y: 0.074, le: 0.048, te: 0.104, th: 0.008 },
      { y: 0.100, le: 0.078, te: 0.094, th: 0.005 }, { y: 0.122, le: 0.098, te: 0.100, th: 0 }] },
  // Pectorals, hung off the lower flank and swept back. About 35 cm of span
  // on a 2.8 m animal with a 16 cm root chord, which is life size; the chord
  // shrinks the whole way out to a trailing tip, and it has to — see the
  // chord guard in foilGeometry for what a table that lets the trailing edge
  // cross the leading edge does to the loft.
  { name: 'pectoral', t: 0.215, ay: -0.46, az: 0.84, pair: true, roll: 100, yaw: -12,
    uPos: 0.40, uNeg: 0.09,
    stations: [{ y: 0, le: 0, te: 0.058, th: 0.010 }, { y: 0.032, le: 0.007, te: 0.055, th: 0.0085 },
      { y: 0.064, le: 0.018, te: 0.050, th: 0.0065 }, { y: 0.092, le: 0.032, te: 0.052, th: 0.0045 },
      { y: 0.113, le: 0.046, te: 0.058, th: 0.0025 }, { y: 0.125, le: 0.058, te: 0.066, th: 0 }] },
  // The fluke: two horizontal blades off the tail stock, the notch between
  // them falling out of the way each one rakes forward from its root.
  //
  // It inserts at 90% of the length, which is where a real one does, and that
  // matters for more than proportion: rooted further aft (this was 0.955) the
  // hull's own closing taper ran on PAST the blades and left a thin spike
  // sitting in the fluke notch, which no cetacean has. At 0.90 the blades
  // trail a few centimetres beyond the hull's tip instead, so the body ends
  // where the flukes take over.
  { name: 'fluke', t: 0.90, ay: 0, az: 0, pair: true, roll: 90, spanSeg: 16,
    uPos: 0.34, uNeg: 0.07,
    stations: [{ y: 0, le: 0, te: 0.115, th: 0.017 }, { y: 0.032, le: 0.008, te: 0.108, th: 0.015 },
      { y: 0.064, le: 0.020, te: 0.098, th: 0.012 }, { y: 0.092, le: 0.038, te: 0.086, th: 0.008 },
      { y: 0.113, le: 0.060, te: 0.078, th: 0.004 }, { y: 0.125, le: 0.078, te: 0.086, th: 0 }] },
];

// -------------------------------------------------------------------- the rig
// The whole animal as one geometry, in its own space (nose +x, mid-length at
// the origin). Built fresh on each call — the loft is a millisecond, and a
// shared-and-cached buffer would be disposed out from under the next island
// by the reseed teardown. The hide and the material ARE shared: they are the
// expensive half, and the pod is all one skin.
export function dolphinGeometry() {
  // ---- the hull: superelliptic ribs from rostrum (+x) to fluke (-x) ----
  const V = (NS + 1) * RW;
  const pos = new Float32Array(V * 3), uv = new Float32Array(V * 2);
  for (let i = 0; i <= NS; i++) {
    const t = i / NS;
    const x = (0.5 - t) * L, cy = camb(t) * L;
    const h = halfH(t) * L, w = halfW(t) * L, nT = nTopC(t), nB = nBotC(t);
    for (let j = 0; j < RW; j++) {
      const th = (j / NR) * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
      const e = 2 / (c >= 0 ? nT : nB), k = i * RW + j;
      pos[k * 3] = x;
      pos[k * 3 + 1] = cy + h * Math.sign(c) * Math.pow(Math.abs(c), e);
      pos[k * 3 + 2] = w * Math.sign(s) * Math.pow(Math.abs(s), e);
      uv[k * 2] = j / NR;            // u wraps the girth, 0 = dorsal ridge
      uv[k * 2 + 1] = t * BODY_V;    // v runs rostrum -> fluke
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
  const body = new THREE.BufferGeometry();
  body.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  body.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  body.setIndex(new THREE.BufferAttribute(index, 1));
  body.computeVertexNormals();

  // ---- the foils, welded onto the hull ----
  const parts = [body];
  const q = new THREE.Quaternion(), qq = new THREE.Quaternion(), m = new THREE.Matrix4();
  for (const spec of FOILS) {
    for (const sd of spec.pair ? [1, -1] : [0]) {
      const g = foilGeometry(spec, sd < 0);
      const sgn = sd < 0 ? -1 : 1, rad = Math.PI / 180;
      q.setFromAxisAngle(AX_Y, (spec.yaw || 0) * rad * sgn)
        .multiply(qq.setFromAxisAngle(AX_Z, (spec.pitch || 0) * rad))
        .multiply(qq.setFromAxisAngle(AX_X, (spec.roll || 0) * rad * sgn));
      const t = spec.t;
      m.makeRotationFromQuaternion(q);
      m.setPosition(
        (0.5 - t) * L,
        camb(t) * L + (spec.ay || 0) * halfH(t) * L,
        (spec.az || 0) * (sd === 0 ? 1 : sgn) * halfW(t) * L
      );
      g.applyMatrix4(m);
      parts.push(g);
    }
  }

  const geo = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  // the flex rewrites every vertex, so pin a bound generous enough for any
  // stroke rather than letting three cull off the rest pose
  geo.boundingSphere.radius = L * 0.62;
  return geo;
}

// How far the stroke throws the fluke past the rest pose, in metres at scale
// 1: what the swimming clamps have to spare above and below the spine.
export const DOLPHIN_FLEX = (HEAD_AMP + TAIL_SPAN) * L;
