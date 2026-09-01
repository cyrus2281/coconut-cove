// The sea cucumber, built like the animal actually is: a loaf of muscle and
// water lying on the sand, and that is the whole joke — it does almost
// nothing, so everything here is spent on how convincingly it does it. The
// body is a superellipse loft: a round crown over a flat sole that splays a
// little where the flesh meets the ground, blunt sphere-rounded ends that
// melt onto the sand, a spine that SAGS — every vertex takes the measured
// height of the ground under it, so the sole pours over dips and humps and
// the animal reads as heavy, never as a rigid capsule someone dropped. Big
// conical papillae march down the back in broken rows as real geometry with
// pale baked tips; a canvas hide (three of them — the pinkfish's rose-bellied
// charcoal, the lollyfish's sand-dusted jet, the black teatfish's pale-dusted
// coal — so a garden's worth never reads as clones) carries the blotches, the
// girth wrinkles, the tube-feet rows peeking from under the sole, and a
// strong bump map of warts the geometry is too coarse to hold.
// Contact shadow is baked into vertex color at the sole rim, which is what
// keeps a static body from floating over the sand it is supposed to press.
//
// At the mouth end, a crown of short dendritic feeding tentacles. The crown
// is ONE mesh wearing two baked poses — spread, and curled into the mouth —
// and a vertex shader blends per tentacle: uFeed walks a slow pulse around
// the ring so one tentacle at a time licks into the mouth, and uCurl pulls
// the whole crown in when the animal packs itself. The blend runs base-first
// with the tip following through, which is what makes a straight morph read
// as a curl.
//
// The seeded stream pays a fixed allowance — 96 draws, harvested up front —
// so whatever the body spends, everything placed after this call still lands
// where it always did.

import * as THREE from 'three';
import { mulberry32, Simplex2 } from '../core/rng.js';
import { uwPatch, uwAttach, UW_WPOS_VERT, UW_FRAG_DECL, UW_CAUSTIC_FRAG }
  from '../world/underwater.js';

const sm = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a || 1e-9), 0), 1);
  return t * t * (3 - 2 * t);
};
const lerp = THREE.MathUtils.lerp;

// ---------------------------------------------------------------- variants
// rgb triplets 0-255, each coat anchored on an Indo-Pacific Holothuria of
// these very reef flats. lenK/girthK reshape the loaf so the variants differ
// in build as well as coat: the lollyfish runs long and lean, the teatfish
// squat.
export const CUCUMBER_VARIANTS = [
  { // the pinkfish (H. edulis): charcoal-black back over a dusky rose belly
    back: [24, 17, 21], flank: [112, 58, 60], sole: [204, 130, 126],
    blotch: [174, 106, 102], mottle: [16, 10, 12], wart: [220, 144, 132],
    tent: [0.24, 0.11, 0.11], tentTip: [0.64, 0.42, 0.38],
    lenK: 1.0, girthK: 1.05,
  },
  { // the lollyfish (H. atra): jet black under a dusting of the sand it wears
    back: [17, 16, 15], flank: [31, 29, 26], sole: [38, 35, 30],
    blotch: [178, 162, 126], mottle: [6, 6, 7], wart: [150, 140, 114],
    tent: [0.09, 0.085, 0.08], tentTip: [0.32, 0.29, 0.24],
    lenK: 1.16, girthK: 0.86,
  },
  { // the black teatfish (H. whitmaei): a coal loaf under a pale sand film
    back: [25, 23, 22], flank: [46, 42, 37], sole: [72, 65, 54],
    blotch: [194, 180, 148], mottle: [8, 8, 9], wart: [208, 194, 160],
    tent: [0.12, 0.11, 0.10], tentTip: [0.46, 0.42, 0.34],
    lenK: 0.86, girthK: 1.14,
  },
];

// ------------------------------------------------------------------ the hide
// One 512x256 canvas per variant plus its bump twin. u runs mouth -> vent;
// v wraps the girth with the seam at the SOLE CENTRE (v 0 and 1), so the one
// line where the paint meets itself is pressed into the sand. The wart list
// is generated once and painted into both canvases, so every pale-ringed
// papilla in the color sits exactly on a cone in the bump.
export function cucumberSkin(variant) {
  const V = CUCUMBER_VARIANTS[variant % CUCUMBER_VARIANTS.length];
  const W = 512, H = 256;
  // 1767: Linnaeus names Holothuria. One fixed seed per coat, so the hide is
  // the same on every island and the seeded stream never pays for it.
  const rand = mulberry32(1767 + variant * 977);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const b = document.createElement('canvas');
  b.width = W; b.height = H;
  const bg = b.getContext('2d');
  bg.fillStyle = '#808080';
  bg.fillRect(0, 0, W, H);

  const Y = (v) => (1 - v) * H; // uv v -> canvas row (CanvasTexture flips Y)
  const rgb = (t, a) => `rgba(${t[0]},${t[1]},${t[2]},${a})`;

  // base: sole pale at both canvas edges (the v seam), back darkest mid
  {
    const grad = g.createLinearGradient(0, 0, 0, H);
    const dim = V.sole.map((q) => Math.round(q * 0.86));
    for (const [v, tint] of [
      [0.0, dim], [0.07, dim], [0.13, V.flank], [0.36, V.flank],
      [0.5, V.back], [0.64, V.flank], [0.87, V.flank], [0.93, dim], [1.0, dim],
    ]) {
      grad.addColorStop(1 - v, `rgb(${tint[0]},${tint[1]},${tint[2]})`);
    }
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);
  }

  // mottle clouds: dusky smears stretched along the body, a few pale ones
  for (let i = 0; i < 46; i++) {
    const x = rand() * W;
    const v = 0.17 + rand() * 0.66;
    const rw = (18 + rand() * 52), rh = rw * (0.28 + rand() * 0.3);
    g.fillStyle = rand() < 0.72
      ? rgb(V.mottle, 0.05 + rand() * 0.10)
      : rgb(V.blotch, 0.04 + rand() * 0.06);
    g.beginPath();
    g.ellipse(x, Y(v), rw, rh, (rand() - 0.5) * 0.4, 0, Math.PI * 2);
    g.fill();
  }

  // the blotches: big pale patches, each a drift of overlapping ellipses so
  // the edges stay ragged, with half a darker rim where the pigment pools
  const nBlotch = 8 + Math.floor(rand() * 4);
  for (let i = 0; i < nBlotch; i++) {
    const x = W * (0.07 + rand() * 0.86);
    const v = 0.20 + rand() * 0.60;
    const size = 11 + rand() * 19;
    for (let jj = 0; jj < 5; jj++) {
      const ox = (rand() - 0.5) * size * 1.7, oy = (rand() - 0.5) * size * 0.9;
      g.fillStyle = rgb(V.blotch, 0.09 + rand() * 0.09);
      g.beginPath();
      g.ellipse(x + ox, Y(v) + oy, size * (0.4 + rand() * 0.5),
        size * (0.26 + rand() * 0.3), (rand() - 0.5) * 0.6, 0, Math.PI * 2);
      g.fill();
      bg.fillStyle = `rgba(150,150,150,0.2)`; // blotches ride a hair proud
      bg.beginPath();
      bg.ellipse(x + ox, Y(v) + oy, size * 0.45, size * 0.26, 0, 0, Math.PI * 2);
      bg.fill();
    }
    // dark freckles inside, so a blotch is skin gone pale and not paint
    for (let jj = 0; jj < 7; jj++) {
      g.fillStyle = rgb(V.mottle, 0.12 + rand() * 0.14);
      g.beginPath();
      g.arc(x + (rand() - 0.5) * size * 1.6, Y(v) + (rand() - 0.5) * size,
        0.7 + rand() * 1.6, 0, Math.PI * 2);
      g.fill();
    }
    g.strokeStyle = rgb(V.mottle, 0.16);
    g.lineWidth = 1.3;
    g.beginPath();
    g.arc(x, Y(v), size * 0.85, rand() * 6, rand() * 6 + 1.4 + rand() * 1.8);
    g.stroke();
  }

  // ---- the warts, one list painted into both canvases ----
  // Loose longitudinal rows on the back and dorsolateral lines, ragged on
  // purpose: real papillae keep to their ambulacra about as well as a crowd
  // keeps to a queue. The bump is the strong half of the effect.
  const warts = [];
  for (const [vRow, big] of [
    [0.50, 1], [0.415, 0.9], [0.585, 0.9], [0.33, 0.7], [0.67, 0.7],
  ]) {
    for (let x = W * 0.06; x < W * 0.94; x += W * (0.035 + rand() * 0.045)) {
      if (rand() < 0.24) continue; // gaps in the row
      warts.push({
        x: x + (rand() - 0.5) * 14,
        y: Y(vRow + (rand() - 0.5) * 0.045),
        r: (2.6 + rand() * 3.6) * big,
      });
    }
  }
  for (let i = 0; i < 40; i++) { // stragglers between the rows
    warts.push({
      x: W * (0.05 + rand() * 0.9),
      y: Y(0.22 + rand() * 0.56),
      r: 1.4 + rand() * 2.2,
    });
  }
  for (const w of warts) {
    // color: a dark areola under a pale tip, so the cone reads at distance
    g.fillStyle = rgb(V.mottle, 0.22);
    g.beginPath(); g.arc(w.x, w.y, w.r * 1.5, 0, Math.PI * 2); g.fill();
    g.fillStyle = rgb(V.wart, 0.15 + rand() * 0.15);
    g.beginPath(); g.arc(w.x, w.y - w.r * 0.15, w.r * 0.5, 0, Math.PI * 2); g.fill();
    // bump: bright cone over a darker moat
    const moat = bg.createRadialGradient(w.x, w.y, w.r * 0.8, w.x, w.y, w.r * 1.8);
    moat.addColorStop(0, 'rgba(52,52,52,0.6)');
    moat.addColorStop(1, 'rgba(52,52,52,0)');
    bg.fillStyle = moat;
    bg.beginPath(); bg.arc(w.x, w.y, w.r * 1.8, 0, Math.PI * 2); bg.fill();
    const cone = bg.createRadialGradient(w.x, w.y, 0, w.x, w.y, w.r);
    cone.addColorStop(0, 'rgba(255,255,255,0.98)');
    cone.addColorStop(0.7, 'rgba(190,190,190,0.8)');
    cone.addColorStop(1, 'rgba(140,140,140,0)');
    bg.fillStyle = cone;
    bg.beginPath(); bg.arc(w.x, w.y, w.r, 0, Math.PI * 2); bg.fill();
  }

  // tube-feet rows along the sole: paired dotted lines each side, the feet
  // little dark suckers with a wet fleck, dimpled into the bump
  for (const vRow of [0.045, 0.095, 0.905, 0.955]) {
    for (let x = W * 0.05; x < W * 0.95; x += W * (0.016 + rand() * 0.012)) {
      const xx = x + (rand() - 0.5) * 4, yy = Y(vRow + (rand() - 0.5) * 0.014);
      const r = 1.3 + rand() * 1.1;
      g.fillStyle = rgb(V.mottle, 0.5);
      g.beginPath(); g.arc(xx, yy, r, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(255,250,240,0.30)';
      g.beginPath(); g.arc(xx - r * 0.3, yy - r * 0.35, r * 0.4, 0, Math.PI * 2); g.fill();
      bg.fillStyle = 'rgba(235,235,235,0.9)';
      bg.beginPath(); bg.arc(xx, yy, r * 1.1, 0, Math.PI * 2); bg.fill();
    }
  }

  // transverse flesh creases: soft wavering girth lines, mostly in the bump
  for (let i = 0; i < 13; i++) {
    const x = W * (0.06 + rand() * 0.88);
    const wob = (rand() - 0.5) * 18;
    for (const [cc, wdt, col] of [
      [g, 2 + rand() * 2.5, rgb(V.mottle, 0.05 + rand() * 0.05)],
      [bg, 3 + rand() * 3, 'rgba(78,78,78,0.55)'],
    ]) {
      cc.strokeStyle = col;
      cc.lineWidth = wdt;
      cc.beginPath();
      cc.moveTo(x, Y(0.08));
      cc.bezierCurveTo(x + wob, Y(0.35), x - wob, Y(0.65), x + wob * 0.5, Y(0.92));
      cc.stroke();
    }
    bg.strokeStyle = 'rgba(192,192,192,0.5)'; // the fold's lit shoulder
    bg.beginPath();
    bg.moveTo(x + 3, Y(0.08));
    bg.bezierCurveTo(x + wob + 3, Y(0.35), x - wob + 3, Y(0.65), x + wob * 0.5 + 3, Y(0.92));
    bg.stroke();
  }

  // leathery micro-wrinkle, run around the girth (tall marks, not wide)
  for (let i = 0; i < 750; i++) {
    const x = rand() * W, y = rand() * H;
    g.fillStyle = rand() < 0.5 ? rgb(V.mottle, 0.04 + rand() * 0.05)
      : 'rgba(255,246,230,0.035)';
    g.fillRect(x, y, 1 + rand() * 1.4, 2.5 + rand() * 3);
    bg.fillStyle = rand() < 0.5 ? 'rgba(96,96,96,0.5)' : 'rgba(205,205,205,0.5)';
    bg.fillRect(x, y, 1 + rand() * 1.4, 2.5 + rand() * 3);
  }

  // the ends: ambient dark at nose and vent, like anything tucked to the sand
  for (const [x0, x1] of [[0, W * 0.07], [W, W * 0.93]]) {
    const eg = g.createLinearGradient(x0, 0, x1, 0);
    eg.addColorStop(0, 'rgba(8,6,4,0.30)');
    eg.addColorStop(1, 'rgba(8,6,4,0)');
    g.fillStyle = eg;
    g.fillRect(Math.min(x0, x1), 0, Math.abs(x1 - x0), H);
  }
  // the mouth pucker (u ~ 0.012) and the cloaca (u ~ 0.988): dark centres
  // with radiating creases, where the cap fans park their uvs
  for (const [ux, rr] of [[0.012, 13], [0.988, 11]]) {
    const cx = ux * W, cy = Y(0.5);
    const mg = g.createRadialGradient(cx, cy, 0, cx, cy, rr);
    mg.addColorStop(0, 'rgba(10,6,4,0.9)');
    mg.addColorStop(0.6, 'rgba(16,10,8,0.45)');
    mg.addColorStop(1, 'rgba(16,10,8,0)');
    g.fillStyle = mg;
    g.beginPath(); g.arc(cx, cy, rr, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(12,8,6,0.5)';
    g.lineWidth = 1;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + rand();
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * rr * 0.3, cy + Math.sin(a) * rr * 0.3);
      g.lineTo(cx + Math.cos(a) * rr * 1.1, cy + Math.sin(a) * rr * 1.1);
      g.stroke();
    }
    bg.fillStyle = 'rgba(60,60,60,0.7)';
    bg.beginPath(); bg.arc(cx, cy, rr * 0.7, 0, Math.PI * 2); bg.fill();
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const bump = new THREE.CanvasTexture(b);
  return { map, bump };
}

// One material per coat, shared by every animal wearing it. The program is
// keyed once ('cukeskin') so three coats still compile a single shader.
export function cucumberAssets(variant) {
  const { map, bump } = cucumberSkin(variant);
  const mat = uwPatch(new THREE.MeshStandardMaterial({
    map,
    bumpMap: bump,
    // bump works on per-pixel height DELTAS, so it wants O(1) scale and a
    // crisp canvas — the tiny world-unit values the eye expects do nothing
    bumpScale: 1.35,
    vertexColors: true,
    roughness: 0.78, // leather, not lacquer
    metalness: 0,
  }), 'cukeskin');
  return { mat };
}

// ---------------------------------------------------------------- the body
// Superellipse loft along +x (mouth forward). Section: an ellipse crown over
// a boxier bottom half whose flat run is the sole and whose splayed corners
// are the flesh bulging at the ground; both halves scale along u with
// sphere-rounded ends. groundAt(lx, lz) is the measured height of the sand
// under a LOCAL point: the sole takes it verbatim and the crown takes the
// spine's average, which is exactly how a soft full sack settles.
function bodyGeo(draw, { len, W, Htop, groundAt, noise }) {
  const N = 34, M = 40;         // stations x ring segments
  const CY = 0.44;              // the widest line, as a fraction of height
  const END = 0.085;            // sphere-rounded over the last 8.5% each end
  const rings = N - 1;          // stations 1..N-1 emit rings; 0 and N are tips
  const vertCount = rings * (M + 1) + 2;
  const pos = new Float32Array(vertCount * 3);
  const uv = new Float32Array(vertCount * 2);
  const col = new Float32Array(vertCount * 3);
  const idx = new Uint16Array((rings - 1) * M * 6 + 2 * M * 3);

  const gEnd = (u) => {
    const e = Math.min(u, 1 - u);
    if (e >= END) return 1;
    const q = (END - e) / END;
    return Math.sqrt(Math.max(1 - q * q, 0));
  };
  const gz = (u) => Math.pow(Math.max(4 * u * (1 - u), 0), 0.20) * gEnd(u);
  const gy = (u) => Math.pow(Math.max(4 * u * (1 - u), 0), 0.26) * gEnd(u);
  const sag = (u) => 1 - 0.07 * Math.pow(Math.sin(Math.PI * u), 2);

  // the papillae: 18 cones, ragged dorsal rows. (u, s, size) per wart with s
  // the ring angle from the crown; the sole weight below kills the strays.
  const rowsS = [0, -0.55, 0.55, -1.1, 1.1];
  const warts = [];
  for (let i = 0; i < 18; i++) {
    warts.push({
      u: 0.10 + draw() * 0.80,
      s: rowsS[i % rowsS.length] + (draw() - 0.5) * 0.5,
      amp: (0.008 + draw() * 0.008) * (len / 0.34),
    });
  }
  const ph1 = draw() * 40, ph2 = draw() * 40;
  const foldPh = draw() * Math.PI * 2;
  const foldN = 2.6 + draw() * 1.3;
  const maxAmp = 0.016 * (len / 0.34);

  let vi = 0, ui = 0, ci = 0;
  const emit = (x, y, z, uT, vT, r, gCol, bCol) => {
    pos[vi++] = x; pos[vi++] = y; pos[vi++] = z;
    uv[ui++] = uT; uv[ui++] = vT;
    col[ci++] = r; col[ci++] = gCol; col[ci++] = bCol;
  };

  for (let i = 1; i < N; i++) {
    const u = 0.5 - 0.5 * Math.cos(Math.PI * (i / N)); // stations crowd the ends
    const x = len / 2 - u * len;
    const Hu = Htop * gy(u) * sag(u);
    // a touch fuller at the shoulders, leaner toward the vent
    const Wu = W * gz(u) * (1.04 - 0.09 * u);
    const cy = CY * Hu;
    const gSpine = groundAt(x, 0);
    // one girth-wide fold pinch per station, felt by the flanks not the sole
    const fold = 1 + 0.030 * Math.sin(u * foldN * Math.PI * 2 + foldPh)
      * sm(0.1, 0.6, u) * sm(0.9, 0.4, u);
    for (let k = 0; k <= M; k++) {
      const s = -Math.PI + (k / M) * Math.PI * 2; // 0 = crown, ±π = sole seam
      const dz = Math.sin(s), dy = Math.cos(s);
      const top = dy >= 0;
      const A = Math.max((top ? Wu : Wu * 1.04) * fold, 1e-5);
      const B = Math.max(top ? Hu - cy : cy, 1e-5);
      const p = top ? 2.1 : 3.1; // boxy below: flat sole, bulged corners
      const rr = Math.pow(
        Math.pow(Math.abs(dz) / A, p) + Math.pow(Math.abs(dy) / B, p), -1 / p);
      // soft lumps and the wart cones ride the radius, fading out at the
      // sole so the ground contact stays a clean pressed line
      const up = sm(-0.35, 0.3, dy);
      const lump = noise.fbm(u * 2.7 + ph1, s * 0.42 + ph2, 3) * 0.055;
      let wart = 0;
      for (const w2 of warts) {
        const du = (u - w2.u) * len;
        const ds = (s - w2.s) * Math.max(rr, 0.01);
        const d = Math.hypot(du, ds) / (w2.amp * 3.2);
        if (d < 1) wart += w2.amp * Math.pow(1 - d, 1.5);
      }
      const r = rr * (1 + lump * up) + wart * up;
      let z = dz * r;
      let y = Math.max(cy + dy * r, 0);
      const yLocal = y;
      // settle onto the measured sand
      const wSpine = sm(0, 0.55 * Htop, yLocal);
      y += gSpine * wSpine + groundAt(x, z) * (1 - wSpine);
      // baked light: contact shadow at the sole rim, sky on the crown, a
      // pale tip on every papilla, a breath of tonal drift
      const ao = 0.42 + 0.58 * sm(0.003, 0.24 * Htop, yLocal);
      const dorsal = 0.90 + 0.10 * Math.max(dy, 0);
      const drift = 1 + noise.fbm(u * 5.1 + ph2, s * 1.1, 2) * 0.12;
      const endK = 0.86 + 0.14 * sm(0, 0.05, Math.min(u, 1 - u));
      const pale = (wart / maxAmp) * up * 0.5;
      const shade = ao * dorsal * drift * endK;
      // papilla tips run pale and a touch warm, like sun-worn leather
      emit(x, y, z, 0.025 + 0.955 * u, k / M,
        shade + pale, shade + pale * 0.92, shade + pale * 0.78);
    }
  }
  // the tips: true end points at sole level, dark (the pucker paint sits here)
  const tip = (u, uT) => {
    const x = len / 2 - u * len;
    emit(x, groundAt(x, 0) + 0.0015, 0, uT, 0.5, 0.40, 0.40, 0.40);
  };
  tip(0, 0.012);
  tip(1, 0.988);

  let t2 = 0;
  const row = M + 1;
  for (let i = 0; i < rings - 1; i++) {
    for (let k = 0; k < M; k++) {
      const a = i * row + k, b2 = (i + 1) * row + k;
      idx[t2++] = a; idx[t2++] = b2; idx[t2++] = a + 1;
      idx[t2++] = a + 1; idx[t2++] = b2; idx[t2++] = b2 + 1;
    }
  }
  const mouthC = rings * row, ventC = mouthC + 1;
  for (let k = 0; k < M; k++) { // mouth fan (+x, first ring)
    idx[t2++] = mouthC; idx[t2++] = k; idx[t2++] = k + 1;
  }
  const last = (rings - 1) * row;
  for (let k = 0; k < M; k++) { // vent fan (-x, last ring)
    idx[t2++] = ventC; idx[t2++] = last + k + 1; idx[t2++] = last + k;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  return geo;
}

// ---------------------------------------------------------------- the crown
// All the tentacles in one mesh, each vertex carrying its SPREAD position,
// its CURLED position (aPosB), its tentacle index and how far out along the
// tentacle it sits. The material's vertex stage does the acting.
function crownGeo(draw, { len, nTent, tent, tentTip }) {
  // the palette is authored in sRGB terms; vertex colors feed the shader
  // LINEAR, so square them here or the crown renders chalk-pale
  tent = tent.map((c) => c * c);
  tentTip = tentTip.map((c) => c * c);
  const L0 = len * (0.10 + draw() * 0.035);
  const rBase = len * 0.026;
  const SEG = 5, RAD = 5;       // stalk rings x radial
  const BSEG = 3, BRAD = 4, NB = 7; // branchlets
  const perT = SEG * RAD + 1 + NB * (BSEG * BRAD + 1);
  const vertCount = perT * nTent;
  const pos = new Float32Array(vertCount * 3);
  const posB = new Float32Array(vertCount * 3);
  const col = new Float32Array(vertCount * 3);
  const aTent = new Float32Array(vertCount);
  const aAlong = new Float32Array(vertCount);
  const triCount = nTent * ((SEG - 1) * RAD * 2 + RAD + NB * ((BSEG - 1) * BRAD * 2 + BRAD));
  const idx = new Uint16Array(triCount * 3);

  let vi = 0, ii = 0;
  const _t = new THREE.Vector3(), _n = new THREE.Vector3(), _bn = new THREE.Vector3();

  // sweep one tube for BOTH poses at once: same topology, two center lines
  const tube = (centsA, centsB, radii, segs, radial, tI, along0, along1, c0, c1) => {
    const base = vi;
    for (const [cents, arr] of [[centsA, pos], [centsB, posB]]) {
      let vj = base;
      for (let j = 0; j < segs; j++) {
        const a = cents[Math.max(j - 1, 0)], b2 = cents[Math.min(j + 1, segs - 1)];
        _t.subVectors(b2, a).normalize();
        _n.set(-_t.y, _t.x, 0);
        if (_n.lengthSq() < 1e-6) _n.set(0, -_t.z, _t.y);
        _n.normalize();
        _bn.crossVectors(_t, _n);
        for (let k = 0; k < radial; k++) {
          const th = (k / radial) * Math.PI * 2;
          const ca = Math.cos(th), sa = Math.sin(th);
          const r = radii[j];
          arr[vj * 3] = cents[j].x + (_n.x * ca + _bn.x * sa) * r;
          arr[vj * 3 + 1] = cents[j].y + (_n.y * ca + _bn.y * sa) * r;
          arr[vj * 3 + 2] = cents[j].z + (_n.z * ca + _bn.z * sa) * r;
          vj++;
        }
      }
      // the tip cap
      const tipC = cents[segs - 1];
      arr[vj * 3] = tipC.x + _t.x * radii[segs - 1] * 0.9;
      arr[vj * 3 + 1] = tipC.y + _t.y * radii[segs - 1] * 0.9;
      arr[vj * 3 + 2] = tipC.z + _t.z * radii[segs - 1] * 0.9;
    }
    for (let j = 0; j < segs; j++) {
      const k1 = along0 + (along1 - along0) * (j / (segs - 1));
      for (let k = 0; k < radial; k++) {
        const v3 = base + j * radial + k;
        aTent[v3] = tI;
        aAlong[v3] = k1;
        col[v3 * 3] = lerp(c0[0], c1[0], j / (segs - 1));
        col[v3 * 3 + 1] = lerp(c0[1], c1[1], j / (segs - 1));
        col[v3 * 3 + 2] = lerp(c0[2], c1[2], j / (segs - 1));
      }
    }
    const tipV = base + segs * radial;
    aTent[tipV] = tI;
    aAlong[tipV] = along1;
    col[tipV * 3] = c1[0]; col[tipV * 3 + 1] = c1[1]; col[tipV * 3 + 2] = c1[2];
    for (let j = 0; j < segs - 1; j++) {
      for (let k = 0; k < radial; k++) {
        const a = base + j * radial + k;
        const a1 = base + j * radial + ((k + 1) % radial);
        const b2 = base + (j + 1) * radial + k;
        const b1 = base + (j + 1) * radial + ((k + 1) % radial);
        idx[ii++] = a; idx[ii++] = b2; idx[ii++] = a1;
        idx[ii++] = a1; idx[ii++] = b2; idx[ii++] = b1;
      }
    }
    const lastR = base + (segs - 1) * radial;
    for (let k = 0; k < radial; k++) {
      idx[ii++] = tipV; idx[ii++] = lastR + k; idx[ii++] = lastR + (k + 1) % radial;
    }
    vi += segs * radial + 1;
  };

  // spine of one tentacle: fwd is +x, o the outward radial. The spread pose
  // blooms out off the axis like a crocus — the upper tentacles arch tall,
  // the lower ones stay short and plant themselves near the sand instead of
  // stabbing into it. The curled pose sweeps back through the axis so the
  // tip ends hovering over the mouth, shortened a little — a finger licking
  // in, not a stick falling over.
  const spine = (o, jL, flare, curl) => {
    const cents = [];
    const Lt = L0 * jL * (curl ? 0.74 : 1);
    const p = new THREE.Vector3(0.001, o.y * rBase * 0.85, o.z * rBase);
    if (curl) { p.y *= 0.55; p.z *= 0.55; }
    const step = Lt / (SEG - 1);
    for (let j = 0; j < SEG; j++) {
      cents.push(p.clone());
      const t3 = j / (SEG - 1);
      const al = curl ? 0.25 - 1.75 * Math.pow(t3, 1.35)
        : (0.30 + (0.55 + flare * 0.4) * t3 * t3);
      const dir = new THREE.Vector3(Math.cos(al), o.y * Math.sin(al), o.z * Math.sin(al));
      p.addScaledVector(dir.normalize(), step);
    }
    return cents;
  };

  for (let i = 0; i < nTent; i++) {
    const beta = (i / nTent) * Math.PI * 2 + (draw() - 0.5) * 0.35;
    const o = new THREE.Vector3(0, Math.cos(beta), Math.sin(beta));
    // the sand is just under the lower rim: those tentacles stay short
    const duck = Math.max(-o.y, 0);
    const jL = (0.82 + draw() * 0.4) * (1 - 0.30 * duck);
    const flare = draw() - 0.5 - 0.5 * duck;
    const cA = spine(o, jL, flare, false);
    const cB = spine(o, jL, flare, true);
    const radii = [];
    for (let j = 0; j < SEG; j++) {
      radii.push(len * 0.0125 * (1 - 0.55 * (j / (SEG - 1))) * (0.85 + jL * 0.2));
    }
    tube(cA, cB, radii, SEG, RAD, i, 0, 0.62, tent, [
      lerp(tent[0], tentTip[0], 0.45), lerp(tent[1], tentTip[1], 0.45),
      lerp(tent[2], tentTip[2], 0.45)]);

    // the whisk: a tuft crowded onto the outer reach, folded tight when
    // curled — branch too low on the stalk and the crown tangles into brush
    for (let b2 = 0; b2 < NB; b2++) {
      const tAt = 0.62 + (0.38 / NB) * b2;
      const jj = Math.min(Math.floor(tAt * (SEG - 1)), SEG - 2);
      const fr = tAt * (SEG - 1) - jj;
      const rootA = cA[jj].clone().lerp(cA[jj + 1], fr);
      const rootB = cB[jj].clone().lerp(cB[jj + 1], fr);
      const dirA = cA[jj + 1].clone().sub(cA[jj]).normalize();
      const dirB = cB[jj + 1].clone().sub(cB[jj]).normalize();
      const phi = (b2 / NB) * Math.PI * 2 + draw() * 2;
      const gamma = 0.42 + draw() * 0.38;
      const bl = L0 * (0.17 + draw() * 0.10) * jL;
      const off = new THREE.Vector3(Math.cos(phi) * 0.6, Math.sin(phi), Math.cos(phi + 1.3))
        .normalize();
      const bCentsA = [], bCentsB = [];
      for (let j = 0; j < BSEG; j++) {
        const t3 = j / (BSEG - 1);
        const bow = Math.sin(t3 * Math.PI * 0.5);
        bCentsA.push(rootA.clone()
          .addScaledVector(dirA, bl * t3 * Math.cos(gamma))
          .addScaledVector(off, bl * bow * Math.sin(gamma)));
        bCentsB.push(rootB.clone()
          .addScaledVector(dirB, bl * 0.75 * t3 * Math.cos(gamma * 0.25))
          .addScaledVector(off, bl * 0.75 * bow * Math.sin(gamma * 0.25)));
      }
      const bRad = [];
      for (let j = 0; j < BSEG; j++) {
        const t3 = j / (BSEG - 1);
        // a knob at the tip: these are feeding pads, not thorns
        bRad.push(len * 0.0048 * (1 - 0.4 * t3) * (t3 > 0.7 ? 1.55 : 1));
      }
      tube(bCentsA, bCentsB, bRad, BSEG, BRAD, i, 0.62, 1, [
        lerp(tent[0], tentTip[0], 0.35), lerp(tent[1], tentTip[1], 0.35),
        lerp(tent[2], tentTip[2], 0.35)], [
        lerp(tent[0], tentTip[0], 0.72), lerp(tent[1], tentTip[1], 0.72),
        lerp(tent[2], tentTip[2], 0.72)]);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aPosB', new THREE.BufferAttribute(posB, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aTent', new THREE.BufferAttribute(aTent, 1));
  geo.setAttribute('aAlong', new THREE.BufferAttribute(aAlong, 1));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  return geo;
}

// crown material: per-animal uniforms, one shared program. uFeed walks the
// slow lick around the ring; uCurl packs the whole crown into the mouth.
function crownMaterial() {
  const uFeed = { value: 0 };
  const uCurl = { value: 0 };
  const uTentN = { value: 9 };
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.7, metalness: 0,
  });
  mat.onBeforeCompile = (shader) => {
    uwAttach(shader);
    shader.uniforms.uFeed = uFeed;
    shader.uniforms.uCurl = uCurl;
    shader.uniforms.uTentN = uTentN;
    shader.vertexShader = `
      attribute vec3 aPosB;
      attribute float aTent;
      attribute float aAlong;
      uniform float uFeed;
      uniform float uCurl;
      uniform float uTentN;
      uniform float uTime;
      varying vec3 vWPos;
    ` + shader.vertexShader
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        float d = abs(mod(aTent - uFeed + uTentN * 0.5, uTentN) - uTentN * 0.5);
        float feedK = smoothstep(0.95, 0.15, d);
        // base first, tip following through: that lag is the curl
        float k = clamp(max(feedK, uCurl) * 1.45 - aAlong * 0.45, 0.0, 1.0);
        k = k * k * (3.0 - 2.0 * k);
        transformed = mix(transformed, aPosB, k);
        // the free tips never sit dead still in the water
        transformed += objectNormal
          * sin(uTime * 1.7 + aTent * 2.3 + aAlong * 5.0)
          * aAlong * aAlong * 0.0016 * (1.0 - uCurl);
      }`)
      .replace('#include <project_vertex>', `#include <project_vertex>
      ${UW_WPOS_VERT}`);
    shader.fragmentShader = UW_FRAG_DECL + shader.fragmentShader
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      ${UW_CAUSTIC_FRAG}`);
  };
  mat.customProgramCacheKey = () => 'cove-cuke-crown-v1';
  return { mat, uFeed, uCurl, uTentN };
}

// ----------------------------------------------------------------- the build
// groundAt(lx, lz): height of the sand under a local point, relative to the
// group origin (the sole plane at the body's centre). The world brain hands
// in the island's own height field; the /components bench hands in its dish.
export function buildSeaCucumber(rand = Math.random, {
  variant = 0, size = 1, assets = null, groundAt = () => 0,
} = {}) {
  // the whole seeded allowance, taken up front: exactly 96 draws, so the
  // stream downstream of this animal never moves
  const R = new Float32Array(96);
  for (let i = 0; i < 96; i++) R[i] = rand();
  let ri = 0;
  const draw = () => R[(ri++) % 96];

  const V = CUCUMBER_VARIANTS[variant % CUCUMBER_VARIANTS.length];
  const len = 0.34 * V.lenK * size;
  const W = len * 0.185 * V.girthK;
  const Htop = W * 1.42;
  const noise = new Simplex2(Math.floor(draw() * 0xffffffff));

  const { mat } = assets || cucumberAssets(variant);

  const group = new THREE.Group();
  const body = new THREE.Mesh(bodyGeo(draw, { len, W, Htop, groundAt, noise }), mat);
  group.add(body);

  // the crown, hung just inside the mouth so the stalk roots grow out of
  // flesh, pitched down toward the sand the animal is actually eating
  const nTent = 8 + Math.floor(draw() * 3);
  const cm = crownMaterial();
  cm.uTentN.value = nTent;
  cm.uFeed.value = draw() * nTent;
  const crownMesh = new THREE.Mesh(
    crownGeo(draw, { len, nTent, tent: V.tent, tentTip: V.tentTip }), cm.mat);
  const crown = new THREE.Group();
  const mouth = new THREE.Vector3(len * 0.478, groundAt(len * 0.478, 0) + Htop * 0.15, 0);
  crown.position.copy(mouth);
  crown.rotation.z = -0.30; // nosing down at the sand
  crown.add(crownMesh);
  group.add(crown);

  return {
    group, body, crown, nTent,
    uniforms: { uFeed: cm.uFeed, uCurl: cm.uCurl },
    len, height: Htop,
    // the one thing the body does: shorten and fatten. k 0..1; breathe is
    // the slow standing swell of a resting animal (a couple of percent).
    pose(k, breathe = 0) {
      body.scale.set(1 - 0.15 * k, 1 + 0.10 * k + breathe, 1 + 0.07 * k + breathe * 0.6);
      // the crown rides the shortening mouth and tucks a little inside it
      crown.position.set((mouth.x - len * 0.016 * k) * body.scale.x,
        mouth.y * body.scale.y, 0);
      crown.scale.setScalar(1 - 0.45 * k);
    },
  };
}
