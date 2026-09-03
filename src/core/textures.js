// Runtime-painted procedural textures. No files are downloaded — every map
// (sand grain, bark, leaflets, husk, shells, foam, water normals, caustics,
// clouds) is generated on <canvas> at startup, seeded and tileable.

import * as THREE from 'three';
import { mulberry32 } from './rng.js';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  // no willReadFrequently: it forced every painter into software raster,
  // and each of these canvases is read back at most once (normal-map bakes)
  return [c, c.getContext('2d')];
}

// Tileable value-noise field, arbitrary octaves. Returns Float32Array in [0,1].
function noiseField(size, seed, octaves = 4, baseCells = 4, gain = 0.55) {
  const rand = mulberry32(seed);
  const out = new Float32Array(size * size);
  let amp = 1, norm = 0, cells = baseCells;
  for (let o = 0; o < octaves; o++) {
    const grid = new Float32Array(cells * cells);
    for (let i = 0; i < grid.length; i++) grid[i] = rand();
    const cw = size / cells;
    for (let y = 0; y < size; y++) {
      const gy = y / cw;
      const y0 = Math.floor(gy) % cells;
      const y1 = (y0 + 1) % cells;
      let ty = gy - Math.floor(gy);
      ty = ty * ty * (3 - 2 * ty);
      for (let x = 0; x < size; x++) {
        const gx = x / cw;
        const x0 = Math.floor(gx) % cells;
        const x1 = (x0 + 1) % cells;
        let tx = gx - Math.floor(gx);
        tx = tx * tx * (3 - 2 * tx);
        const a = grid[y0 * cells + x0], b = grid[y0 * cells + x1];
        const c = grid[y1 * cells + x0], d = grid[y1 * cells + x1];
        const v = (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
        out[y * size + x] += v * amp;
      }
    }
    norm += amp; amp *= gain; cells *= 2;
  }
  for (let i = 0; i < out.length; i++) out[i] /= norm;
  return out;
}

function fieldToNormalCanvas(field, w, h = w, strength = 2.0) {
  const [c, ctx] = makeCanvas(w, h);
  const img = ctx.createImageData(w, h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const xm = (x - 1 + w) % w, xp = (x + 1) % w;
      const ym = (y - 1 + h) % h, yp = (y + 1) % h;
      const dx = (field[y * w + xp] - field[y * w + xm]) * strength;
      const dy = (field[yp * w + x] - field[ym * w + x]) * strength;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const i = (y * w + x) * 4;
      d[i] = (-dx * inv * 0.5 + 0.5) * 255;
      d[i + 1] = (-dy * inv * 0.5 + 0.5) * 255;
      d[i + 2] = inv * 255;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

// Read a grey-painted height canvas back as a field and emit its normal map.
// Painting height with the same feature lists as the albedo keeps every
// groove, vein and thorn in agreement between the two maps.
function canvasToNormal(canvas, strength = 2.0) {
  const w = canvas.width, h = canvas.height;
  const d = canvas.getContext('2d').getImageData(0, 0, w, h).data;
  const f = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) f[i] = d[i * 4] / 255;
  return fieldToNormalCanvas(f, w, h, strength);
}

function tex(canvas, { srgb = true, repeat = true } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

// Every painted map wants the renderer's anisotropy, but the first ones are
// baked before there is a renderer to ask. Those few wait in `pending` for the
// retro-fit; from the first applyAnisotropy call onward the figure is known and
// each new texture is stamped at birth, so nothing needs remembering and no
// island reroll re-uploads a map that was already right. Textures that die
// before the renderer speaks (the /components bench swaps its props and never
// asks at all) drop themselves off the list rather than pinning their canvas.
let maxAniso = null;
const pending = new Set();
function track(t) {
  if (maxAniso === null) {
    pending.add(t);
    t.addEventListener('dispose', () => pending.delete(t));
  } else {
    t.anisotropy = maxAniso;
  }
  return t;
}
export function applyAnisotropy(renderer) {
  maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  for (const t of pending) { t.anisotropy = maxAniso; t.needsUpdate = true; }
  pending.clear();
}

// ------------------------------------------------------------- shared maps
// A handful of maps are asked for over and over — bark alone ten times an
// island, four of those as map/bumpMap pairs passing the same painter twice.
// Paint each once and hand every asker the same CanvasTexture: one paint,
// one GPU copy, one upload. They are marked shared so disposal sweeps
// (disposeDeep, a bottle's despawn) leave them alive for the next island.
// No consumer mutates repeat/offset/rotation on these; one that must would
// have to paint its own copy instead of sharing.
const _shared = new Map();
function shared(key, make) {
  let t = _shared.get(key);
  if (!t) {
    t = make();
    t.userData.shared = true;
    _shared.set(key, t);
  }
  return t;
}
export const barkTexture = (desaturated = false) => shared('bark:' + !!desaturated, () => paintBarkTexture(desaturated));
export const figBarkTexture = () => shared('figbark', paintFigBarkTexture);
export const huskTexture = () => shared('husk', paintHuskTexture);
export const foamTexture = () => shared('foam', paintFoamTexture);
export const waterNormalTexture = () => shared('waternrm', paintWaterNormalTexture);
export const causticTexture = () => shared('caustic', paintCausticTexture);
export const cloudTexture = (seed = 71) => shared('cloud:' + seed, () => paintCloudTexture(seed));
// The cave's own limestone, and the wet flowstone that runs down it. Session
// shared: the same rock serves every island's cave, and the sweep leaves them.
// Three maps from ONE painter pass (albedo, height→normal, roughness), so
// every scallop the colour shows is also a dent the light rakes and a hollow
// the wet sits in.
let _caveRock = null;
export const caveRockTextures = () => {
  if (!_caveRock) {
    _caveRock = paintCaveRock();
    _caveRock.map.userData.shared = true;
    _caveRock.normalMap.userData.shared = true;
    _caveRock.roughnessMap.userData.shared = true;
  }
  return _caveRock;
};
export const guanoTexture = () => shared('guano', paintGuanoTexture);

// ---------------------------------------------------------------- sand
export function sandTextures() {
  const S = 512;
  const rand = mulberry32(41);
  const macro = noiseField(S, 42, 5, 4);
  const [c, ctx] = makeCanvas(S, S);

  // base with large-scale tonal drift
  const img = ctx.createImageData(S, S);
  for (let i = 0; i < S * S; i++) {
    const m = macro[i];
    img.data[i * 4] = 214 + m * 26 - 13;
    img.data[i * 4 + 1] = 196 + m * 24 - 12;
    img.data[i * 4 + 2] = 158 + m * 22 - 11;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  // individual grains: tens of thousands of tinted specks
  const palettes = [
    ['#b3925f', 0.38, 11000], // amber quartz
    ['#8a6f4a', 0.32, 5200],  // darker mineral
    ['#f7ecd4', 0.4, 6800],   // bleached shell/coral
    ['#c9c2b4', 0.3, 3400],   // gray quartz
    ['#4a3c2c', 0.4, 950],    // basalt flecks
    ['#e8b9a0', 0.32, 900],   // coral pink
    ['#ffffff', 0.5, 700],    // bright glints
  ];
  for (const [col, alpha, count] of palettes) {
    ctx.fillStyle = col;
    for (let i = 0; i < count; i++) {
      ctx.globalAlpha = alpha * (0.5 + rand() * 0.5);
      const s = rand() < 0.85 ? 1 : 2;
      ctx.fillRect(rand() * S, rand() * S, s, s);
    }
  }
  // a few larger shell-hash fragments
  ctx.globalAlpha = 0.55;
  for (let i = 0; i < 260; i++) {
    ctx.fillStyle = rand() < 0.5 ? '#f4ead2' : '#d9c39a';
    ctx.beginPath();
    ctx.ellipse(rand() * S, rand() * S, 1 + rand() * 1.6, 0.7 + rand(), rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // height field for the normal map: micro noise + grain bumps + faint wind ripples
  const h = noiseField(S, 43, 5, 8, 0.6);
  const ripple = noiseField(S, 44, 3, 4);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      const warp = ripple[i] * 78;
      const band = Math.sin(((y + warp) / S) * Math.PI * 2 * 11) * 0.18 + 0.5;
      h[i] = h[i] * 0.76 + band * 0.24;
    }
  }
  const grand = mulberry32(45);
  for (let i = 0; i < 26000; i++) {
    const x = Math.floor(grand() * S), y = Math.floor(grand() * S);
    h[y * S + x] = Math.min(1, h[y * S + x] + 0.35 * grand());
  }

  return {
    map: track(tex(c)),
    normalMap: track(tex(fieldToNormalCanvas(h, S, S, 2.6), { srgb: false })),
  };
}

// ---------------------------------------------------------------- forest floor
// Humus and leaf litter for the island interior: dark earth with moss
// blotches, a season's worth of fallen-leaf flecks and a few twigs.
export function forestFloorTexture() {
  const S = 512;
  const rand = mulberry32(61);
  const macro = noiseField(S, 62, 5, 4);
  const moss = noiseField(S, 63, 4, 6);
  const [c, ctx] = makeCanvas(S, S);

  const img = ctx.createImageData(S, S);
  for (let i = 0; i < S * S; i++) {
    const m = macro[i];
    const g = Math.max(moss[i] - 0.55, 0) * 2.2; // mossy patches
    img.data[i * 4] = 74 + m * 30 - 15 - g * 22;
    img.data[i * 4 + 1] = 62 + m * 26 - 13 + g * 26;
    img.data[i * 4 + 2] = 44 + m * 20 - 10 - g * 10;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  // leaf litter: small tinted ellipses, brown through fresh-fallen green
  const leaves = [
    ['#7a5a32', 0.5, 2600],
    ['#5c4526', 0.5, 2200],
    ['#96703a', 0.42, 1500],
    ['#4f5b28', 0.4, 900],
    ['#77803a', 0.35, 600],
    ['#2e2418', 0.5, 800],
  ];
  for (const [col, alpha, count] of leaves) {
    ctx.fillStyle = col;
    for (let i = 0; i < count; i++) {
      ctx.globalAlpha = alpha * (0.5 + rand() * 0.5);
      ctx.beginPath();
      ctx.ellipse(rand() * S, rand() * S, 1.2 + rand() * 2.4, 0.8 + rand() * 1.2, rand() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // twigs
  ctx.strokeStyle = '#3a2c1c';
  ctx.lineWidth = 1;
  for (let i = 0; i < 140; i++) {
    ctx.globalAlpha = 0.35 + rand() * 0.3;
    const x = rand() * S, y = rand() * S, a = rand() * Math.PI, l = 4 + rand() * 10;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  return track(tex(c));
}

// ---------------------------------------------------------------- rock
// Cliff and mountain stone: gray-brown strata bands warped by noise, dark
// cracks wandering through, pale lichen freckles.
export function rockTexture() {
  const S = 512;
  const rand = mulberry32(66);
  const macro = noiseField(S, 67, 5, 4);
  const warp = noiseField(S, 68, 3, 4);
  const [c, ctx] = makeCanvas(S, S);

  const img = ctx.createImageData(S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      const m = macro[i];
      // horizontal strata, wobbled so the bands read as bedding planes
      const band = Math.sin(((y + warp[i] * 150) / S) * Math.PI * 2 * 9);
      const tone = 134 + m * 44 - 22 + band * 7;
      img.data[i * 4] = tone;
      img.data[i * 4 + 1] = tone * 0.94;
      img.data[i * 4 + 2] = tone * 0.86;
      img.data[i * 4 + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // cracks: dark random walks, mostly downhill like joints in the face
  ctx.strokeStyle = '#2c2620';
  for (let i = 0; i < 110; i++) {
    ctx.globalAlpha = 0.28 + rand() * 0.3;
    ctx.lineWidth = 0.7 + rand() * 0.9;
    let x = rand() * S, y = rand() * S;
    ctx.beginPath();
    ctx.moveTo(x, y);
    const steps = 4 + Math.floor(rand() * 7);
    for (let sgm = 0; sgm < steps; sgm++) {
      x += (rand() - 0.5) * 26;
      y += 6 + rand() * 22;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // lichen freckles
  for (let i = 0; i < 900; i++) {
    ctx.globalAlpha = 0.16 + rand() * 0.2;
    ctx.fillStyle = rand() < 0.6 ? '#9aa06a' : '#c9c4a4';
    const s = 1 + rand() * 2;
    ctx.fillRect(rand() * S, rand() * S, s, s);
  }
  ctx.globalAlpha = 1;
  return track(tex(c));
}

// ------------------------------------------------------------------- the cave
// Cave limestone. What makes real cave walls read as cave walls, in rough
// order of how loudly they say it: solution scallops (nested spoon-shaped
// hollows dissolved by flowing water, each with a sharp cusp on its downstream
// lip), bedding seams (dark partings where the limestone was laid down, with a
// pale calcite stringer above), wet flowstone ribbons running straight down,
// popcorn (fields of knobbly calcite), vugs (small black solution holes), and
// rust/manganese washes. Every feature is placed ONCE and painted three ways —
// albedo, height and roughness — so the colour, the raking light and the wet
// sheen all agree about where each hollow is.
const CAVE_SEED = 311;
function paintCaveRock() {
  const S = 512;
  const rand = mulberry32(CAVE_SEED);
  const macro = noiseField(S, CAVE_SEED + 1, 5, 4);      // broad tonal drift
  const grain = noiseField(S, CAVE_SEED + 2, 4, 24);     // fine granular tooth
  const warp = noiseField(S, CAVE_SEED + 3, 3, 3);       // bends the bedding
  const [cA, xA] = makeCanvas(S, S); // albedo
  const [cH, xH] = makeCanvas(S, S); // height (gray, becomes the normal map)
  const [cR, xR] = makeCanvas(S, S); // roughness (gray, green channel read)

  // ---- base fields ----
  const imgA = xA.createImageData(S, S);
  const imgH = xH.createImageData(S, S);
  const imgR = xR.createImageData(S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      // bedding: near-horizontal beds that dip with the warp field. Integer
      // cycle count so the seam tiles; the warp field tiles on its own.
      const bed = Math.sin(((y + warp[i] * 150) / S) * Math.PI * 2 * 4);
      const t = 121 + (macro[i] - 0.5) * 88 + bed * 3.5 + (grain[i] - 0.5) * 26;
      // warm buff limestone, cooler in the dips
      imgA.data[i * 4] = t * 1.07;
      imgA.data[i * 4 + 1] = t * 0.985;
      imgA.data[i * 4 + 2] = t * 0.86;
      imgA.data[i * 4 + 3] = 255;
      const h = 128 + (macro[i] - 0.5) * 64 + bed * 2.5 + (grain[i] - 0.5) * 34;
      imgH.data[i * 4] = imgH.data[i * 4 + 1] = imgH.data[i * 4 + 2] = h;
      imgH.data[i * 4 + 3] = 255;
      const r = 225 - (macro[i] - 0.5) * 26; // dry rock, a shade glossier low
      imgR.data[i * 4] = imgR.data[i * 4 + 1] = imgR.data[i * 4 + 2] = r;
      imgR.data[i * 4 + 3] = 255;
    }
  }
  xA.putImageData(imgA, 0, 0);
  xH.putImageData(imgH, 0, 0);
  xR.putImageData(imgR, 0, 0);

  // Stamp a feature at every wrapped position that touches the canvas, so
  // the tile has no bare seam through its feature work.
  const stamp = (x, y, m, draw) => {
    for (let ox = -S; ox <= S; ox += S) {
      for (let oy = -S; oy <= S; oy += S) {
        const px = x + ox, py = y + oy;
        if (px > -m && px < S + m && py > -m && py < S + m) draw(px, py);
      }
    }
  };

  // ---- bedding seams: a dark parting with a pale calcite stringer above.
  // Integer sine cycles plus a tiling noise row keep both ends meeting, and
  // a seam near the top or bottom edge is drawn again one tile over.
  for (let s = 0; s < 5; s++) {
    const y0 = rand() * S;
    const amp = 6 + rand() * 14;
    const k = 1 + Math.floor(rand() * 2);    // integer cycles → tiles
    const ph = rand() * Math.PI * 2;
    const w = 1.5 + rand() * 2.5;
    const a = 0.11 + rand() * 0.10;
    const row = Math.floor(rand() * S);
    const seamY = (x) => {
      const xi = ((Math.round(x) % S) + S) % S;
      return y0 + Math.sin((x / S) * Math.PI * 2 * k + ph) * amp
        + (warp[row * S + xi] - 0.5) * 10;
    };
    for (const [ctx2, col, alpha, lw, lift] of [
      [xA, '#57493a', a, w, 0],
      [xA, '#ded2b8', a * 0.28, w * 0.6, -w - 1],
      [xH, '#4c4c4c', 0.28, w, 0],
      [xH, '#b4b4b4', 0.22, w * 0.6, -w - 1],
      [xR, '#c8c8c8', 0.35, w, 0],
    ]) {
      ctx2.globalAlpha = alpha;
      ctx2.strokeStyle = col;
      ctx2.lineWidth = lw;
      for (const oy of [-S, 0, S]) {
        const band = y0 + oy;
        if (band < -amp - 24 || band > S + amp + 24) continue;
        ctx2.beginPath();
        ctx2.moveTo(-8, seamY(-8) + oy + lift);
        for (let x = 0; x <= S + 8; x += 8) ctx2.lineTo(x, seamY(x) + oy + lift);
        ctx2.stroke();
      }
      ctx2.globalAlpha = 1;
    }
  }

  // ---- solution scallops: the signature of a wall water ran over. Nested
  // spoon hollows; each is a soft bowl with a crisp bright cusp along its
  // lower lip. Clustered, because dissolution worked seam by seam.
  for (let cl = 0; cl < 26; cl++) {
    const cx = rand() * S, cy = rand() * S;
    const cr = 26 + rand() * 60;
    const n = 8 + Math.floor(rand() * 16);
    for (let i = 0; i < n; i++) {
      const a2 = rand() * Math.PI * 2;
      const rr2 = Math.sqrt(rand()) * cr;
      const x = cx + Math.cos(a2) * rr2, y = cy + Math.sin(a2) * rr2;
      const r = 5 + rand() * 15;
      const ry = r * (0.55 + rand() * 0.35);
      const tilt = (rand() - 0.5) * 0.9;
      stamp(x, y, r + 4, (px, py) => {
        // the bowl: darker and deeper toward its upper half
        const g = xA.createRadialGradient(px, py - ry * 0.25, r * 0.1, px, py, r);
        g.addColorStop(0, 'rgba(70,60,48,0.34)');
        g.addColorStop(1, 'rgba(70,60,48,0)');
        xA.fillStyle = g;
        xA.beginPath();
        xA.ellipse(px, py, r, ry, tilt, 0, Math.PI * 2);
        xA.fill();
        const gh = xH.createRadialGradient(px, py - ry * 0.25, r * 0.1, px, py, r);
        gh.addColorStop(0, 'rgba(38,38,38,0.55)');
        gh.addColorStop(1, 'rgba(38,38,38,0)');
        xH.fillStyle = gh;
        xH.beginPath();
        xH.ellipse(px, py, r, ry, tilt, 0, Math.PI * 2);
        xH.fill();
        // the cusp: a bright arc along the lower lip, where the next spoon
        // begins — in height it is a ridge, in the light a catch-line. It
        // fades on the bigger spoons: a heavy loop that size reads as string.
        const cuspK = Math.max(1 - (r - 6) / 12, 0.25);
        for (const [ctx2, col, alpha] of [
          [xA, '#cfc2a8', 0.17 * cuspK], [xH, '#e2e2e2', 0.55], [xR, '#a8a8a8', 0.3],
        ]) {
          ctx2.globalAlpha = alpha;
          ctx2.strokeStyle = col;
          ctx2.lineWidth = 1.0 + r * 0.04;
          ctx2.beginPath();
          ctx2.ellipse(px, py, r * 0.96, ry * 0.96, tilt, Math.PI * 0.15, Math.PI * 0.85);
          ctx2.stroke();
          ctx2.globalAlpha = 1;
        }
        // the bowl sits a touch smoother than the rock around it
        const gr = xR.createRadialGradient(px, py, 0, px, py, r);
        gr.addColorStop(0, 'rgba(150,150,150,0.4)');
        gr.addColorStop(1, 'rgba(150,150,150,0)');
        xR.fillStyle = gr;
        xR.beginPath();
        xR.ellipse(px, py, r, ry, tilt, 0, Math.PI * 2);
        xR.fill();
      });
    }
  }

  // ---- vugs: small black solution holes, rimmed with a fleck of calcite ----
  for (let i = 0; i < 150; i++) {
    const x = rand() * S, y = rand() * S;
    const r = 0.8 + rand() * 2.6;
    stamp(x, y, r + 2, (px, py) => {
      xA.globalAlpha = 0.5 + rand() * 0.3;
      xA.fillStyle = '#241f19';
      xA.beginPath(); xA.ellipse(px, py, r, r * 0.8, rand() * Math.PI, 0, Math.PI * 2); xA.fill();
      xH.globalAlpha = 0.7;
      xH.fillStyle = '#1c1c1c';
      xH.beginPath(); xH.arc(px, py, r, 0, Math.PI * 2); xH.fill();
      xA.globalAlpha = xH.globalAlpha = 1;
    });
  }

  // ---- calcite veins: thin pale stringers, standing a hair proud ----
  for (let v = 0; v < 2; v++) {
    let x = rand() * S, y = rand() * S;
    const dir = rand() * Math.PI;
    const steps = 10 + Math.floor(rand() * 14);
    const ptsX = [x], ptsY = [y];
    for (let sgm = 0; sgm < steps; sgm++) {
      x += Math.cos(dir) * (10 + rand() * 16) + (rand() - 0.5) * 8;
      y += Math.sin(dir) * (10 + rand() * 16) + (rand() - 0.5) * 8;
      ptsX.push(x); ptsY.push(y);
    }
    for (const [ctx2, col, alpha, lw] of [
      [xA, '#dbcfb6', 0.26, 1.2], [xH, '#d8d8d8', 0.6, 1.6], [xR, '#a8a8a8', 0.35, 1.6],
    ]) {
      ctx2.globalAlpha = alpha;
      ctx2.strokeStyle = col;
      ctx2.lineWidth = lw;
      ctx2.beginPath();
      ctx2.moveTo(ptsX[0], ptsY[0]);
      for (let i2 = 1; i2 < ptsX.length; i2++) ctx2.lineTo(ptsX[i2], ptsY[i2]);
      ctx2.stroke();
      ctx2.globalAlpha = 1;
    }
  }

  // (No painted flowstone ribbons: tiled in world space they landed on every
  // floor as chalk squiggles. The REAL flowstone — the 3D drapes the dressing
  // builds down the walls — is the flowstone this cave shows.)

  // ---- popcorn: fields of knobbly calcite, each knob a bright grain ----
  for (let f = 0; f < 9; f++) {
    const cx = rand() * S, cy = rand() * S, cr = 14 + rand() * 30;
    const n = 24 + Math.floor(rand() * 40);
    for (let i = 0; i < n; i++) {
      const a2 = rand() * Math.PI * 2;
      const rr2 = Math.sqrt(rand()) * cr;
      const x = cx + Math.cos(a2) * rr2, y = cy + Math.sin(a2) * rr2;
      const r = 0.8 + rand() * 1.8;
      stamp(x, y, 3, (px, py) => {
        xA.globalAlpha = 0.3;
        xA.fillStyle = rand() < 0.5 ? '#cdc2a8' : '#baaa8c';
        xA.beginPath(); xA.arc(px, py, r, 0, Math.PI * 2); xA.fill();
        xH.globalAlpha = 0.6;
        xH.fillStyle = '#efefef';
        xH.beginPath(); xH.arc(px, py, r, 0, Math.PI * 2); xH.fill();
        xR.globalAlpha = 0.4;
        xR.fillStyle = '#f2f2f2';
        xR.beginPath(); xR.arc(px, py, r + 0.6, 0, Math.PI * 2); xR.fill();
        xA.globalAlpha = xH.globalAlpha = xR.globalAlpha = 1;
      });
    }
  }

  // ---- mineral washes: rust where iron bled, manganese soot in the backs ----
  for (let i = 0; i < 46; i++) {
    const rust = rand() < 0.55;
    const x = rand() * S, y = rand() * S, r = 12 + rand() * 55;
    const ry = r * (0.3 + rand() * 0.6), rot = rand() * Math.PI;
    const al = 0.05 + rand() * 0.10;
    stamp(x, y, r + 4, (px, py) => {
      xA.globalAlpha = al;
      xA.fillStyle = rust ? '#77502c' : '#2b2724';
      xA.beginPath(); xA.ellipse(px, py, r, ry, rot, 0, Math.PI * 2); xA.fill();
      xA.globalAlpha = 1;
      if (!rust) { // manganese crust is dull
        xR.globalAlpha = al * 1.6;
        xR.fillStyle = '#f0f0f0';
        xR.beginPath(); xR.ellipse(px, py, r, ry, rot, 0, Math.PI * 2); xR.fill();
        xR.globalAlpha = 1;
      }
    });
  }

  return {
    map: track(tex(cA)),
    normalMap: track(tex(canvasToNormal(cH, 3.4), { srgb: false })),
    roughnessMap: track(tex(cR, { srgb: false })),
  };
}

// Guano: the pale crusted floor under a roost, granular and streaked.
function paintGuanoTexture() {
  const S = 256;
  const rand = mulberry32(CAVE_SEED + 7);
  const macro = noiseField(S, CAVE_SEED + 8, 4, 5);
  const [c, ctx] = makeCanvas(S, S);
  const img = ctx.createImageData(S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      const t = 128 + macro[i] * 90 - 30;
      img.data[i * 4] = t * 1.03;
      img.data[i * 4 + 1] = t * 0.99;
      img.data[i * 4 + 2] = t * 0.86;
      img.data[i * 4 + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  for (let i = 0; i < 2600; i++) {
    ctx.globalAlpha = 0.2 + rand() * 0.5;
    ctx.fillStyle = rand() < 0.5 ? '#efe6cd' : '#7a6f58';
    const s = 0.8 + rand() * 2.2;
    ctx.fillRect(rand() * S, rand() * S, s, s);
  }
  ctx.globalAlpha = 1;
  return track(tex(c));
}

// ---------------------------------------------------------------- forest flora
// Kapok bark: pale gray-green, horizontal lenticel dashes, faint thorn studs.
// Kapok (ceiba) bark: smooth grey-green skin over faint vertical muscling,
// horizontal lenticel bands, lichen discs, and the conical thorn studs young
// ceibas wear. One feature list is rendered twice — albedo and height — so
// the normal map agrees with every thorn and groove.
export function kapokBarkTexture() {
  const S = 512;
  const rand = mulberry32(73);
  const macro = noiseField(S, 74, 5, 4);

  const streaks = [];
  for (let i = 0; i < 64; i++) {
    streaks.push({
      x: rand() * S, w: 4 + rand() * 15, light: rand() < 0.45,
      a: 0.05 + rand() * 0.10, d1: rand() * 36 - 18, d2: rand() * 36 - 18,
    });
  }
  const bands = [];
  for (let y = 10 + rand() * 22; y < S; y += 30 + rand() * 46) {
    bands.push({ y, a: 0.06 + rand() * 0.10, amp: 1.5 + rand() * 3, ph: rand() * 7 });
  }
  const lichens = [];
  for (let i = 0; i < 30; i++) {
    lichens.push({
      x: rand() * S, y: rand() * S, rx: 6 + rand() * 24, ry: 4 + rand() * 15,
      rot: rand() * 3.2, a: 0.08 + rand() * 0.13, pale: rand() < 0.72,
    });
  }
  const thorns = [];
  for (let i = 0; i < 42; i++) {
    thorns.push({ x: rand() * S, y: rand() * S, r: 6 + rand() * 9 });
  }

  // ---- albedo ----
  const [c, ctx] = makeCanvas(S, S);
  const img = ctx.createImageData(S, S);
  for (let i = 0; i < S * S; i++) {
    const m = macro[i];
    img.data[i * 4] = 116 + m * 36 - 18;
    img.data[i * 4 + 1] = 121 + m * 36 - 18;
    img.data[i * 4 + 2] = 101 + m * 30 - 15;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  for (const s of streaks) {
    ctx.strokeStyle = s.light ? `rgba(168,174,150,${s.a})` : `rgba(74,78,62,${s.a})`;
    ctx.lineWidth = s.w;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(s.x, -12);
    ctx.bezierCurveTo(s.x + s.d1, S * 0.33, s.x + s.d2, S * 0.66, s.x + s.d1 * 0.5, S + 12);
    ctx.stroke();
  }
  for (const b of bands) {
    ctx.strokeStyle = `rgba(62,66,52,${b.a})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let x = 0; x <= S; x += 10) {
      const yy = b.y + Math.sin((x / S) * Math.PI * 2 + b.ph) * b.amp;
      x === 0 ? ctx.moveTo(x, yy) : ctx.lineTo(x, yy);
    }
    ctx.stroke();
  }
  for (const l of lichens) {
    ctx.fillStyle = l.pale
      ? `rgba(${178 + rand() * 30},${186 + rand() * 25},${162 + rand() * 22},${l.a})`
      : `rgba(${96 + rand() * 20},${118 + rand() * 20},${86 + rand() * 16},${l.a})`;
    ctx.beginPath();
    ctx.ellipse(l.x, l.y, l.rx, l.ry, l.rot, 0, 6.3);
    ctx.fill();
  }
  // thorns: sun from top-left — lit flank, dark flank, cast shadow, hot tip
  for (const t of thorns) {
    ctx.fillStyle = 'rgba(40,40,30,0.30)';
    ctx.beginPath();
    ctx.ellipse(t.x + t.r * 0.45, t.y + t.r * 0.5, t.r * 0.9, t.r * 0.5, 0.6, 0, 6.3);
    ctx.fill();
    const base = ctx.createRadialGradient(t.x, t.y, t.r * 0.1, t.x, t.y, t.r);
    base.addColorStop(0, 'rgba(150,146,120,0.95)');
    base.addColorStop(0.75, 'rgba(112,112,92,0.85)');
    base.addColorStop(1, 'rgba(100,104,86,0)');
    ctx.fillStyle = base;
    ctx.beginPath(); ctx.arc(t.x, t.y, t.r, 0, 6.3); ctx.fill();
    const lit = ctx.createRadialGradient(
      t.x - t.r * 0.3, t.y - t.r * 0.3, 0, t.x - t.r * 0.3, t.y - t.r * 0.3, t.r * 0.7);
    lit.addColorStop(0, 'rgba(226,220,190,0.9)');
    lit.addColorStop(1, 'rgba(200,196,164,0)');
    ctx.fillStyle = lit;
    ctx.beginPath(); ctx.arc(t.x, t.y, t.r, 0, 6.3); ctx.fill();
    ctx.fillStyle = 'rgba(58,58,44,0.55)';
    ctx.beginPath();
    ctx.ellipse(t.x + t.r * 0.34, t.y + t.r * 0.34, t.r * 0.42, t.r * 0.3, 0.8, 0, 6.3);
    ctx.fill();
  }

  // ---- height ----
  const [hc, hctx] = makeCanvas(S, S);
  const him = hctx.createImageData(S, S);
  for (let i = 0; i < S * S; i++) {
    const v = 118 + (macro[i] - 0.5) * 52;
    him.data[i * 4] = v; him.data[i * 4 + 1] = v; him.data[i * 4 + 2] = v;
    him.data[i * 4 + 3] = 255;
  }
  hctx.putImageData(him, 0, 0);
  hctx.lineCap = 'round';
  for (const s of streaks) {
    hctx.strokeStyle = s.light ? `rgba(190,190,190,${s.a * 2})` : `rgba(60,60,60,${s.a * 2})`;
    hctx.lineWidth = s.w;
    hctx.beginPath();
    hctx.moveTo(s.x, -12);
    hctx.bezierCurveTo(s.x + s.d1, S * 0.33, s.x + s.d2, S * 0.66, s.x + s.d1 * 0.5, S + 12);
    hctx.stroke();
  }
  for (const b of bands) {
    hctx.strokeStyle = `rgba(70,70,70,${b.a * 2.4})`;
    hctx.lineWidth = 2;
    hctx.beginPath();
    for (let x = 0; x <= S; x += 10) {
      const yy = b.y + Math.sin((x / S) * Math.PI * 2 + b.ph) * b.amp;
      x === 0 ? hctx.moveTo(x, yy) : hctx.lineTo(x, yy);
    }
    hctx.stroke();
  }
  for (const l of lichens) {
    hctx.fillStyle = `rgba(170,170,170,${l.a * 1.4})`;
    hctx.beginPath();
    hctx.ellipse(l.x, l.y, l.rx, l.ry, l.rot, 0, 6.3);
    hctx.fill();
  }
  for (const t of thorns) {
    const g = hctx.createRadialGradient(t.x, t.y, 0, t.x, t.y, t.r);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.55, 'rgba(200,200,200,0.7)');
    g.addColorStop(1, 'rgba(118,118,118,0)');
    hctx.fillStyle = g;
    hctx.beginPath(); hctx.arc(t.x, t.y, t.r, 0, 6.3); hctx.fill();
  }

  return {
    map: track(tex(c)),
    normalMap: track(tex(canvasToNormal(hc, 3.0), { srgb: false })),
  };
}

// Tropical-almond bark: grey-brown, shallowly fissured into flat vertical
// plates — flakier and drier than the kapok's smooth skin.
export function almondBarkTexture() {
  const S = 256;
  const rand = mulberry32(91);
  const macro = noiseField(S, 92, 5, 5);

  const fissures = [];
  for (let i = 0; i < 22; i++) {
    fissures.push({
      x: rand() * S, w: 1.6 + rand() * 3.4, a: 0.28 + rand() * 0.3,
      d1: rand() * 26 - 13, d2: rand() * 26 - 13,
    });
  }
  const cracks = [];
  for (let i = 0; i < 16; i++) {
    cracks.push({
      x: rand() * S, y: rand() * S, len: 10 + rand() * 30,
      ang: (rand() - 0.5) * 0.8, a: 0.2 + rand() * 0.25,
    });
  }
  const plates = [];
  for (let i = 0; i < 26; i++) {
    plates.push({
      x: rand() * S, y: rand() * S, rx: 8 + rand() * 20, ry: 14 + rand() * 34,
      a: 0.06 + rand() * 0.09, light: rand() < 0.6,
    });
  }

  const [c, ctx] = makeCanvas(S, S);
  const img = ctx.createImageData(S, S);
  for (let i = 0; i < S * S; i++) {
    const m = macro[i];
    img.data[i * 4] = 128 + m * 40 - 20;
    img.data[i * 4 + 1] = 118 + m * 38 - 19;
    img.data[i * 4 + 2] = 104 + m * 34 - 17;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  for (const p of plates) {
    ctx.fillStyle = p.light ? `rgba(168,158,142,${p.a})` : `rgba(82,74,64,${p.a})`;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, p.rx, p.ry, 0, 0, 6.3);
    ctx.fill();
  }
  ctx.lineCap = 'round';
  for (const f of fissures) {
    // groove, with a lit right lip
    ctx.strokeStyle = `rgba(48,42,36,${f.a})`;
    ctx.lineWidth = f.w;
    ctx.beginPath();
    ctx.moveTo(f.x, -10);
    ctx.bezierCurveTo(f.x + f.d1, S * 0.33, f.x + f.d2, S * 0.66, f.x + f.d1 * 0.4, S + 10);
    ctx.stroke();
    ctx.strokeStyle = `rgba(178,168,150,${f.a * 0.5})`;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(f.x + f.w * 0.8, -10);
    ctx.bezierCurveTo(f.x + f.d1 + f.w * 0.8, S * 0.33, f.x + f.d2 + f.w * 0.8, S * 0.66,
      f.x + f.d1 * 0.4 + f.w * 0.8, S + 10);
    ctx.stroke();
  }
  for (const k of cracks) {
    ctx.strokeStyle = `rgba(52,46,40,${k.a})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(k.x - Math.cos(k.ang) * k.len / 2, k.y - Math.sin(k.ang) * k.len / 2);
    ctx.lineTo(k.x + Math.cos(k.ang) * k.len / 2, k.y + Math.sin(k.ang) * k.len / 2);
    ctx.stroke();
  }

  const [hc, hctx] = makeCanvas(S, S);
  const him = hctx.createImageData(S, S);
  for (let i = 0; i < S * S; i++) {
    const v = 128 + (macro[i] - 0.5) * 60;
    him.data[i * 4] = v; him.data[i * 4 + 1] = v; him.data[i * 4 + 2] = v;
    him.data[i * 4 + 3] = 255;
  }
  hctx.putImageData(him, 0, 0);
  hctx.lineCap = 'round';
  for (const p of plates) {
    hctx.fillStyle = p.light ? `rgba(178,178,178,${p.a * 1.6})` : `rgba(84,84,84,${p.a * 1.6})`;
    hctx.beginPath();
    hctx.ellipse(p.x, p.y, p.rx, p.ry, 0, 0, 6.3);
    hctx.fill();
  }
  for (const f of fissures) {
    hctx.strokeStyle = `rgba(30,30,30,${Math.min(f.a * 1.9, 1)})`;
    hctx.lineWidth = f.w + 1;
    hctx.beginPath();
    hctx.moveTo(f.x, -10);
    hctx.bezierCurveTo(f.x + f.d1, S * 0.33, f.x + f.d2, S * 0.66, f.x + f.d1 * 0.4, S + 10);
    hctx.stroke();
  }
  for (const k of cracks) {
    hctx.strokeStyle = `rgba(40,40,40,${k.a * 1.6})`;
    hctx.lineWidth = 1.6;
    hctx.beginPath();
    hctx.moveTo(k.x - Math.cos(k.ang) * k.len / 2, k.y - Math.sin(k.ang) * k.len / 2);
    hctx.lineTo(k.x + Math.cos(k.ang) * k.len / 2, k.y + Math.sin(k.ang) * k.len / 2);
    hctx.stroke();
  }

  return {
    map: track(tex(c)),
    normalMap: track(tex(canvasToNormal(hc, 2.6), { srgb: false })),
  };
}

// Kapok crown cards: a 2×2 atlas of foliage clusters, each a mass of the
// ceiba's palmately-compound leaves (5–7 lanceolate leaflets fanned from a
// stalk point). Painted in depth layers — shadowed interior first, then lit
// mid leaves, then bright fringe with a sun glaze — so a flat card reads as
// a metre of canopy.
export function kapokCanopyTexture() {
  const S = 512, CELL = 256;
  const rand = mulberry32(76);
  const [c, ctx] = makeCanvas(S, S);
  ctx.clearRect(0, 0, S, S);

  const leaflet = (len, wid, r, g, b, veinA) => {
    const grad = ctx.createLinearGradient(0, 0, 0, -len);
    grad.addColorStop(0, `rgb(${Math.round(r * 0.62)},${Math.round(g * 0.62)},${Math.round(b * 0.62)})`);
    grad.addColorStop(1, `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(wid, -len * 0.3, wid * 0.72, -len * 0.75, 0, -len);
    ctx.bezierCurveTo(-wid * 0.72, -len * 0.75, -wid, -len * 0.3, 0, 0);
    ctx.fill();
    ctx.strokeStyle = `rgba(${Math.round(r * 1.5 + 40)},${Math.round(g * 1.35 + 40)},${Math.round(b + 30)},${veinA})`;
    ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.moveTo(0, -2); ctx.lineTo(0, -len + 3); ctx.stroke();
  };

  // one palmate leaf: 5–7 leaflets fanned around the petiole point
  const palmate = (x, y, size, ang, shade, warm) => {
    const nL = 5 + Math.floor(rand() * 3);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    for (let j = 0; j < nL; j++) {
      const f = nL === 1 ? 0.5 : j / (nL - 1);
      const spread = (f - 0.5) * 2.6 + (rand() - 0.5) * 0.16;
      const len = size * (0.7 + 0.4 * Math.sin(f * Math.PI)) * (0.92 + rand() * 0.16);
      ctx.save();
      ctx.rotate(spread);
      const r = (38 + warm * 26) * shade, g = (88 + warm * 20) * shade, b = (32 + warm * 6) * shade;
      leaflet(len, size * 0.24, r, g, b, 0.3 * shade);
      ctx.restore();
    }
    ctx.restore();
  };

  for (let cy = 0; cy < 2; cy++) {
    for (let cx = 0; cx < 2; cx++) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(cx * CELL, cy * CELL, CELL, CELL);
      ctx.clip();
      ctx.translate(cx * CELL + CELL / 2, cy * CELL + CELL / 2);

      // back / mid / front leaf passes, dark to bright; the reach keeps
      // every leaflet tip inside the cell so no cluster gets clipped into a
      // straight hedge-trimmed edge
      for (const [count, rMax, shade0, shade1] of [
        [14, 0.26, 0.45, 0.66], [16, 0.30, 0.74, 1.0], [13, 0.32, 1.02, 1.32],
      ]) {
        for (let i = 0; i < count; i++) {
          const a = rand() * Math.PI * 2;
          const rr = Math.pow(rand(), 0.58) * CELL * rMax;
          const shade = shade0 + rand() * (shade1 - shade0);
          palmate(Math.cos(a) * rr, Math.sin(a) * rr,
            22 + rand() * 16, a + Math.PI / 2 + (rand() - 0.5) * 1.4,
            shade, rand() * 0.7);
        }
      }

      // shade + sun, painted onto the leaves only so no halo survives the
      // alpha test: ambient darkening toward the cluster's heart, then a
      // glaze from the upper left
      ctx.globalCompositeOperation = 'source-atop';
      const ao = ctx.createRadialGradient(0, 6, 0, 0, 6, CELL * 0.46);
      ao.addColorStop(0, 'rgba(8,18,6,0.5)');
      ao.addColorStop(0.55, 'rgba(8,18,6,0.22)');
      ao.addColorStop(1, 'rgba(8,18,6,0)');
      ctx.fillStyle = ao;
      ctx.fillRect(-CELL / 2, -CELL / 2, CELL, CELL);
      const sun = ctx.createRadialGradient(-CELL * 0.2, -CELL * 0.24, 0, -CELL * 0.2, -CELL * 0.24, CELL * 0.6);
      sun.addColorStop(0, 'rgba(255,250,205,0.18)');
      sun.addColorStop(1, 'rgba(255,250,205,0)');
      ctx.fillStyle = sun;
      ctx.fillRect(-CELL / 2, -CELL / 2, CELL, CELL);
      ctx.globalCompositeOperation = 'source-over';
      ctx.restore();
    }
  }
  return track(tex(c, { repeat: false }));
}

// Tropical-almond crown cards: a 2×2 atlas of the tree's big obovate leaves
// in the flat rosette whorls it holds at branch tips. The fourth cell is the
// turning cluster — scarlet and copper leaves an almond sheds year-round.
export function almondCanopyTexture() {
  const S = 512, CELL = 256;
  const rand = mulberry32(83);
  const [c, ctx] = makeCanvas(S, S);
  ctx.clearRect(0, 0, S, S);

  // one obovate leaf drawn base-at-origin, tip up
  const leaf = (x, y, len, wid, ang, rgb, shade, veinA) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    const [r, g, b] = rgb;
    const grad = ctx.createLinearGradient(0, 0, 0, -len);
    grad.addColorStop(0, `rgb(${Math.round(r * 0.55 * shade)},${Math.round(g * 0.55 * shade)},${Math.round(b * 0.55 * shade)})`);
    grad.addColorStop(0.75, `rgb(${Math.round(r * shade)},${Math.round(g * shade)},${Math.round(b * shade)})`);
    grad.addColorStop(1, `rgb(${Math.round(r * 1.08 * shade)},${Math.round(g * 1.06 * shade)},${Math.round(b * shade)})`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    // obovate: broadest past the middle, rounded tip, tapered base
    ctx.bezierCurveTo(wid * 0.4, -len * 0.3, wid, -len * 0.72, wid * 0.42, -len * 0.94);
    ctx.quadraticCurveTo(0, -len * 1.04, -wid * 0.42, -len * 0.94);
    ctx.bezierCurveTo(-wid, -len * 0.72, -wid * 0.4, -len * 0.3, 0, 0);
    ctx.fill();
    // midrib + pinnate veins
    ctx.strokeStyle = `rgba(${Math.round(r * 0.8 + 90)},${Math.round(g * 0.75 + 80)},${Math.round(b * 0.6 + 50)},${veinA})`;
    ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(0, -2); ctx.lineTo(0, -len * 0.97); ctx.stroke();
    ctx.lineWidth = 0.7;
    for (let v = 1; v <= 5; v++) {
      const t = v / 6;
      ctx.beginPath();
      ctx.moveTo(0, -len * t);
      ctx.quadraticCurveTo(wid * 0.5, -len * (t + 0.1), wid * 0.72, -len * (t + 0.16));
      ctx.moveTo(0, -len * t);
      ctx.quadraticCurveTo(-wid * 0.5, -len * (t + 0.1), -wid * 0.72, -len * (t + 0.16));
      ctx.stroke();
    }
    ctx.restore();
  };

  const GREEN = [66, 104, 38], RED = [168, 62, 26], COPPER = [178, 110, 34];
  for (let cy = 0; cy < 2; cy++) {
    for (let cx = 0; cx < 2; cx++) {
      const turning = cx === 1 && cy === 1;
      ctx.save();
      ctx.beginPath();
      ctx.rect(cx * CELL, cy * CELL, CELL, CELL);
      ctx.clip();
      ctx.translate(cx * CELL + CELL / 2, cy * CELL + CELL / 2);

      // two rosette rings: a shadowed lower whorl, then the lit crown; leaf
      // tips stay inside the cell so no rosette is clipped square
      for (const [count, r0, r1, shade0, shade1] of [
        [12, 0.07, 0.13, 0.56, 0.82], [15, 0.02, 0.09, 0.95, 1.3],
      ]) {
        for (let i = 0; i < count; i++) {
          const a = (i / count) * Math.PI * 2 + rand() * 0.8;
          const rr = CELL * (r0 + rand() * (r1 - r0));
          const redRoll = rand();
          const rgb = turning
            ? (redRoll < 0.55 ? RED : redRoll < 0.8 ? COPPER : GREEN)
            : (redRoll < 0.07 ? COPPER : GREEN);
          leaf(Math.cos(a) * rr, Math.sin(a) * rr,
            CELL * (0.24 + rand() * 0.10), CELL * (0.095 + rand() * 0.035),
            a + Math.PI / 2 + (rand() - 0.5) * 0.5,
            rgb, shade0 + rand() * (shade1 - shade0), 0.4);
        }
      }

      ctx.globalCompositeOperation = 'source-atop';
      const ao = ctx.createRadialGradient(0, 0, 0, 0, 0, CELL * 0.4);
      ao.addColorStop(0, 'rgba(12,18,6,0.45)');
      ao.addColorStop(1, 'rgba(12,18,6,0)');
      ctx.fillStyle = ao;
      ctx.fillRect(-CELL / 2, -CELL / 2, CELL, CELL);
      const sun = ctx.createRadialGradient(-CELL * 0.18, -CELL * 0.2, 0, -CELL * 0.18, -CELL * 0.2, CELL * 0.55);
      sun.addColorStop(0, 'rgba(255,246,200,0.17)');
      sun.addColorStop(1, 'rgba(255,246,200,0)');
      ctx.fillStyle = sun;
      ctx.fillRect(-CELL / 2, -CELL / 2, CELL, CELL);
      ctx.globalCompositeOperation = 'source-over';
      ctx.restore();
    }
  }
  return track(tex(c, { repeat: false }));
}

// One banana blade, base at the canvas bottom: rounded paddle, glossy
// alternating vein bands sweeping toward the tip, wind splits torn to the
// midrib with dried brown edges, and a pale channelled midrib. The height
// pass bakes the rib and vein corrugation into a normal map.
export function bananaLeafTexture() {
  const W = 256, H = 512;
  const rand = mulberry32(79);
  const [c, ctx] = makeCanvas(W, H);
  ctx.clearRect(0, 0, W, H);

  const Y0 = 6, Y1 = H - 6;
  // s runs 0 at the tip (canvas top) → 1 at the base
  const half = (s) => W * 0.47
    * Math.pow(Math.sin(Math.PI / 2 * Math.min((1 - s) * 2.4, 1)), 0.75)
    * Math.pow(Math.sin(Math.PI / 2 * Math.min(s * 2.1, 1)), 0.55);

  // silhouette
  ctx.beginPath();
  ctx.moveTo(W / 2, Y0);
  for (let i = 0; i <= 40; i++) {
    const s = i / 40;
    const y = Y0 + s * (Y1 - Y0);
    ctx.lineTo(W / 2 + half(s) + Math.sin(s * 40 + 1.7) * 1.5, y);
  }
  for (let i = 40; i >= 0; i--) {
    const s = i / 40;
    const y = Y0 + s * (Y1 - Y0);
    ctx.lineTo(W / 2 - half(s) - Math.sin(s * 43) * 1.5, y);
  }
  ctx.closePath();
  const g = ctx.createLinearGradient(0, Y0, 0, Y1);
  g.addColorStop(0, '#3c7524');
  g.addColorStop(0.5, '#356b20');
  g.addColorStop(1, '#2b5a1c');
  ctx.fillStyle = g;
  ctx.fill();

  ctx.save();
  ctx.clip();
  // vein bands: glossy corrugation sweeping up toward the tip
  const VSLOPE = 58; // px of rise across the half-blade
  for (let y = Y0 - VSLOPE; y < Y1 + 20; y += 7) {
    const lightBand = ((y / 7) | 0) % 2 === 0;
    for (const side of [1, -1]) {
      ctx.strokeStyle = lightBand
        ? `rgba(190,220,120,${0.10 + rand() * 0.06})`
        : `rgba(14,36,10,${0.12 + rand() * 0.06})`;
      ctx.lineWidth = 4.6;
      ctx.beginPath();
      ctx.moveTo(W / 2, y);
      ctx.lineTo(W / 2 + side * W * 0.55, y - VSLOPE);
      ctx.stroke();
    }
  }
  // sharper vein lines every few bands
  for (let y = Y0; y < Y1 + 20; y += 21) {
    for (const side of [1, -1]) {
      ctx.strokeStyle = `rgba(210,235,150,${0.16 + rand() * 0.10})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(W / 2, y);
      ctx.lineTo(W / 2 + side * W * 0.55, y - VSLOPE);
      ctx.stroke();
    }
  }
  // broad sheen along the left blade
  const sheen = ctx.createLinearGradient(0, 0, W, H * 0.4);
  sheen.addColorStop(0.15, 'rgba(235,255,190,0.12)');
  sheen.addColorStop(0.45, 'rgba(235,255,190,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  // wind splits: torn along the vein angle, then edged in dried brown
  const splits = [];
  for (let i = 0; i < 9; i++) {
    const s = 0.12 + rand() * 0.66;
    const side = rand() < 0.5 ? 1 : -1;
    splits.push({ s, side, depth: 0.35 + rand() * 0.6, w: 1.6 + rand() * 2.6 });
  }
  for (const sp of splits) {
    const y = Y0 + sp.s * (Y1 - Y0);
    const hx = half(sp.s);
    const x0 = W / 2 + sp.side * (hx + 4);
    const x1 = W / 2 + sp.side * hx * (1 - sp.depth);
    const y1 = y + (hx * sp.depth / (W * 0.55)) * VSLOPE;
    ctx.globalCompositeOperation = 'destination-out';
    ctx.lineWidth = sp.w;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x0, y - 4); ctx.lineTo(x1, y1 - 4); ctx.stroke();
    ctx.globalCompositeOperation = 'source-atop';
    ctx.strokeStyle = 'rgba(122,96,44,0.6)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x0, y - 4 - sp.w * 0.8); ctx.lineTo(x1, y1 - 4 - sp.w * 0.8);
    ctx.moveTo(x0, y - 4 + sp.w * 0.8); ctx.lineTo(x1, y1 - 4 + sp.w * 0.8);
    ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
  }

  // dried margins: tip scorch and a few edge patches
  ctx.globalCompositeOperation = 'source-atop';
  const tipDry = ctx.createLinearGradient(0, Y0, 0, Y0 + 40);
  tipDry.addColorStop(0, 'rgba(150,118,52,0.7)');
  tipDry.addColorStop(1, 'rgba(150,118,52,0)');
  ctx.fillStyle = tipDry;
  ctx.fillRect(0, Y0, W, 44);
  for (let i = 0; i < 6; i++) {
    const s = 0.15 + rand() * 0.7;
    const side = rand() < 0.5 ? 1 : -1;
    const x = W / 2 + side * half(s);
    const y = Y0 + s * (Y1 - Y0);
    const r = 6 + rand() * 14;
    const dry = ctx.createRadialGradient(x, y, 0, x, y, r);
    dry.addColorStop(0, `rgba(${140 + rand() * 30},${108 + rand() * 20},48,0.55)`);
    dry.addColorStop(1, 'rgba(140,108,48,0)');
    ctx.fillStyle = dry;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 6.3); ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';

  // midrib: dark seams flanking a pale channelled rib, tapering to the tip
  for (const [wScale, style] of [
    [1.9, 'rgba(20,44,12,0.9)'], [1.0, 'rgba(196,214,120,0.95)'], [0.32, 'rgba(240,248,190,0.9)'],
  ]) {
    ctx.beginPath();
    ctx.moveTo(W / 2 - 4.5 * wScale, Y1);
    ctx.lineTo(W / 2 - 0.7 * wScale, Y0 + 3);
    ctx.lineTo(W / 2 + 0.7 * wScale, Y0 + 3);
    ctx.lineTo(W / 2 + 4.5 * wScale, Y1);
    ctx.closePath();
    ctx.fillStyle = style;
    ctx.fill();
  }

  // ---- height: midrib ridge + vein corrugation ----
  const [hc, hctx] = makeCanvas(W, H);
  hctx.fillStyle = 'rgb(128,128,128)';
  hctx.fillRect(0, 0, W, H);
  for (let y = Y0 - VSLOPE; y < Y1 + 20; y += 7) {
    const lightBand = ((y / 7) | 0) % 2 === 0;
    for (const side of [1, -1]) {
      hctx.strokeStyle = lightBand ? 'rgba(180,180,180,0.5)' : 'rgba(76,76,76,0.5)';
      hctx.lineWidth = 4.6;
      hctx.beginPath();
      hctx.moveTo(W / 2, y);
      hctx.lineTo(W / 2 + side * W * 0.55, y - VSLOPE);
      hctx.stroke();
    }
  }
  hctx.fillStyle = 'rgb(230,230,230)';
  hctx.beginPath();
  hctx.moveTo(W / 2 - 8, Y1); hctx.lineTo(W / 2 - 1.2, Y0 + 3);
  hctx.lineTo(W / 2 + 1.2, Y0 + 3); hctx.lineTo(W / 2 + 8, Y1);
  hctx.closePath(); hctx.fill();

  return {
    map: track(tex(c, { repeat: false })),
    normalMap: track(tex(canvasToNormal(hc, 1.6), { repeat: false, srgb: false })),
  };
}

// Banana pseudostem: tightly rolled leaf sheaths — waxy pale green wraps
// crossing at shallow angles, cream where a sheath edge catches light and
// papery brown where the outer ones have dried.
export function bananaStemTexture() {
  const W = 128, H = 256;
  const rand = mulberry32(85);
  const [c, ctx] = makeCanvas(W, H);

  const g = ctx.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, '#8fae74');
  g.addColorStop(0.45, '#a9c48b');
  g.addColorStop(1, '#87a56c');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // sheath wraps: shallow diagonal bands, each with a shadowed edge and a
  // cream lit lip above it
  let y = -20;
  while (y < H + 20) {
    const drop = 14 + rand() * 26;
    const slope = (rand() - 0.35) * 30;
    const tone = rand();
    ctx.fillStyle = tone < 0.6
      ? `rgba(${142 + rand() * 30},${168 + rand() * 26},${112 + rand() * 22},0.5)`
      : `rgba(${196 + rand() * 30},${198 + rand() * 26},${150 + rand() * 20},0.42)`;
    ctx.beginPath();
    ctx.moveTo(-4, y);
    ctx.lineTo(W + 4, y + slope);
    ctx.lineTo(W + 4, y + slope + drop);
    ctx.lineTo(-4, y + drop);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(52,66,38,0.5)';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-4, y + drop); ctx.lineTo(W + 4, y + slope + drop); ctx.stroke();
    ctx.strokeStyle = 'rgba(228,238,196,0.55)';
    ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(-4, y + drop + 1.6); ctx.lineTo(W + 4, y + slope + drop + 1.6); ctx.stroke();
    // a dried papery patch riding some wraps
    if (rand() < 0.4) {
      const px = rand() * W;
      const dry = ctx.createRadialGradient(px, y + drop * 0.5, 0, px, y + drop * 0.5, 12 + rand() * 18);
      dry.addColorStop(0, `rgba(${150 + rand() * 30},${120 + rand() * 24},70,0.5)`);
      dry.addColorStop(1, 'rgba(150,120,70,0)');
      ctx.fillStyle = dry;
      ctx.fillRect(0, 0, W, H);
    }
    y += drop;
  }
  // fine vertical fibre streaks
  for (let i = 0; i < 90; i++) {
    const x = rand() * W;
    const light = rand() < 0.5;
    ctx.strokeStyle = light ? 'rgba(220,236,180,0.10)' : 'rgba(64,84,48,0.10)';
    ctx.lineWidth = 0.7 + rand();
    ctx.beginPath();
    ctx.moveTo(x, 0); ctx.lineTo(x + rand() * 4 - 2, H);
    ctx.stroke();
  }
  return track(tex(c));
}

// A taro/elephant-ear blade for the big-leaf shrub: heart lobes at the base,
// drip tip above, radiating pale veins off a peltate junction, waxy sheen.
// Drawn base-at-bottom so a bent card strip maps straight onto it; a green
// petiole stub under the base gives stalk ribbons an opaque strip to sample.
export function bigLeafTexture() {
  const S = 256;
  const rand = mulberry32(82);
  const [c, ctx] = makeCanvas(S, S);
  ctx.clearRect(0, 0, S, S);

  // blade silhouette: tip at top, two rounded lobes at the bottom, margins
  // gently scalloped
  ctx.beginPath();
  ctx.moveTo(S / 2, S * 0.04); // drip tip
  ctx.bezierCurveTo(S * 0.86, S * 0.18, S * 0.97, S * 0.52, S * 0.78, S * 0.76);
  ctx.bezierCurveTo(S * 0.66, S * 0.90, S * 0.56, S * 0.88, S * 0.53, S * 0.80);
  ctx.quadraticCurveTo(S * 0.5, S * 0.74, S * 0.47, S * 0.80);
  ctx.bezierCurveTo(S * 0.44, S * 0.88, S * 0.34, S * 0.90, S * 0.22, S * 0.76);
  ctx.bezierCurveTo(S * 0.03, S * 0.52, S * 0.14, S * 0.18, S / 2, S * 0.04);
  ctx.closePath();
  const g = ctx.createLinearGradient(0, 0, S * 0.3, S);
  g.addColorStop(0, '#356e26');
  g.addColorStop(0.55, '#2a5c1f');
  g.addColorStop(1, '#1f4a1a');
  ctx.fillStyle = g;
  ctx.fill();

  ctx.save();
  ctx.clip();
  // per-pixel chlorophyll mottle
  const n = noiseField(S, 84, 4, 5);
  const img = ctx.getImageData(0, 0, S, S);
  for (let i = 0; i < S * S; i++) {
    if (img.data[i * 4 + 3] === 0) continue;
    const v = (n[i] - 0.5) * 26;
    img.data[i * 4] += v * 0.6;
    img.data[i * 4 + 1] += v;
    img.data[i * 4 + 2] += v * 0.4;
  }
  ctx.putImageData(img, 0, 0);

  // veins radiate from the peltate junction a third of the way down
  const jx = S / 2, jy = S * 0.62;
  ctx.strokeStyle = 'rgba(178,214,140,0.6)';
  ctx.lineWidth = 2.6;
  ctx.beginPath(); ctx.moveTo(jx, jy + S * 0.16); ctx.lineTo(S / 2, S * 0.06); ctx.stroke();
  const spokes = [
    [0.13, 0.16], [0.30, 0.20], [0.52, 0.30], [0.74, 0.52],
  ];
  for (const side of [1, -1]) {
    for (const [fx, fy] of spokes) {
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(jx, jy);
      ctx.quadraticCurveTo(
        jx + side * S * fx * 0.6, jy - S * (0.62 - fy) * 0.75,
        jx + side * S * fx * 0.62 + side * S * 0.16, S * fy);
      ctx.stroke();
    }
    // the lobe veins run downward
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(jx, jy);
    ctx.quadraticCurveTo(jx + side * S * 0.14, jy + S * 0.10, jx + side * S * 0.22, S * 0.82);
    ctx.stroke();
  }
  // secondary net, faint
  ctx.strokeStyle = 'rgba(150,190,120,0.16)';
  ctx.lineWidth = 0.8;
  for (let i = 0; i < 26; i++) {
    const a = rand() * Math.PI * 2;
    const r0 = S * (0.08 + rand() * 0.16), r1 = r0 + S * (0.1 + rand() * 0.14);
    ctx.beginPath();
    ctx.moveTo(jx + Math.cos(a) * r0, jy - S * 0.1 + Math.sin(a) * r0 * 0.9);
    ctx.lineTo(jx + Math.cos(a) * r1, jy - S * 0.1 + Math.sin(a) * r1 * 0.9);
    ctx.stroke();
  }
  // waxy sheen band
  const sheen = ctx.createLinearGradient(S * 0.1, 0, S * 0.7, S * 0.8);
  sheen.addColorStop(0.25, 'rgba(226,246,200,0)');
  sheen.addColorStop(0.42, 'rgba(226,246,200,0.14)');
  sheen.addColorStop(0.6, 'rgba(226,246,200,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, S, S);
  // pale rim
  ctx.strokeStyle = 'rgba(190,220,150,0.35)';
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.restore();

  // petiole stub under the notch: stalk ribbons sample this strip
  ctx.fillStyle = '#4e7a34';
  ctx.fillRect(S * 0.47, S * 0.78, S * 0.06, S * 0.22);
  ctx.strokeStyle = 'rgba(30,52,20,0.5)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(S * 0.485, S * 0.8); ctx.lineTo(S * 0.485, S);
  ctx.moveTo(S * 0.515, S * 0.8); ctx.lineTo(S * 0.515, S);
  ctx.stroke();

  // ---- height: recessed veins on a domed blade ----
  const [hc, hctx] = makeCanvas(S, S);
  hctx.fillStyle = 'rgb(128,128,128)';
  hctx.fillRect(0, 0, S, S);
  const dome = hctx.createRadialGradient(jx, jy - S * 0.14, 0, jx, jy - S * 0.14, S * 0.45);
  dome.addColorStop(0, 'rgba(185,185,185,0.9)');
  dome.addColorStop(1, 'rgba(110,110,110,0.9)');
  hctx.fillStyle = dome;
  hctx.fillRect(0, 0, S, S);
  hctx.strokeStyle = 'rgba(60,60,60,0.85)';
  hctx.lineWidth = 3;
  hctx.beginPath(); hctx.moveTo(jx, jy + S * 0.16); hctx.lineTo(S / 2, S * 0.06); hctx.stroke();
  for (const side of [1, -1]) {
    for (const [fx, fy] of spokes) {
      hctx.lineWidth = 2.2;
      hctx.beginPath();
      hctx.moveTo(jx, jy);
      hctx.quadraticCurveTo(
        jx + side * S * fx * 0.6, jy - S * (0.62 - fy) * 0.75,
        jx + side * S * fx * 0.62 + side * S * 0.16, S * fy);
      hctx.stroke();
    }
  }
  return {
    map: track(tex(c, { repeat: false })),
    normalMap: track(tex(canvasToNormal(hc, 2.2), { repeat: false, srgb: false })),
  };
}

// Two tree-fern fronds side by side (a 2-column atlas): a curving rachis
// with ~18 pinna pairs, each pinna a run of tiny serrate leaflets, olive at
// the base brightening to yellow-green at the tip. Alpha does the shaping —
// a 10-triangle ribbon wears this and reads as a metre-long frond.
export function fernFrondTexture() {
  const W = 256, H = 512, COL = 128;
  const rand = mulberry32(88);
  const [c, ctx] = makeCanvas(W, H);
  ctx.clearRect(0, 0, W, H);

  const frond = (x0, sway) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, 0, COL, H);
    ctx.clip();
    const cx = (t) => x0 + COL / 2 + Math.sin(t * Math.PI) * sway; // rachis curve
    const cy = (t) => (H - 8) - t * (H - 20);                      // base at bottom

    // rachis
    ctx.strokeStyle = '#5a4a2c';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx(0), cy(0));
    for (let i = 1; i <= 24; i++) ctx.lineTo(cx(i / 24), cy(i / 24));
    ctx.stroke();

    const PAIRS = 23;
    for (let p = 0; p < PAIRS; p++) {
      const t = 0.05 + (p / (PAIRS - 1)) * 0.93;
      // fronds taper toward both ends, longest a third of the way up
      const lenK = Math.pow(Math.sin(Math.pow(t, 0.72) * Math.PI), 0.8);
      const pLen = (COL * 0.48) * (0.28 + 0.72 * lenK);
      const px = cx(t), py = cy(t);
      for (const side of [1, -1]) {
        // one solid pinna blade: a tapered strip whose edges are cut into
        // leaflet teeth, brightening base to tip. Wide enough that
        // neighbouring pinnae almost touch — a frond is a surface, not a
        // fishbone.
        const ex = side * pLen, ey = -pLen * (0.34 + t * 0.12);
        const nx = -ey / pLen, ny = ex / pLen; // unit normal to the pinna axis
        const w0 = (6.5 + lenK * 5.5);
        const TEETH = 9 + Math.floor(lenK * 4);
        const bright = 0.62 + t * 0.3;
        const grad = ctx.createLinearGradient(px, py, px + ex, py + ey);
        grad.addColorStop(0, `rgb(${Math.round(40 * bright)},${Math.round(82 * bright)},${Math.round(26 * bright)})`);
        grad.addColorStop(1, `rgb(${Math.round(66 * bright)},${Math.round(126 * bright)},${Math.round(42 * bright)})`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(px, py);
        for (let sI = 0; sI <= TEETH; sI++) {
          const st = sI / TEETH;
          const w = w0 * (1 - st * 0.82);
          const jag = (sI % 2 ? 1.0 : 0.45) + (rand() - 0.5) * 0.2;
          ctx.lineTo(px + ex * st + nx * w * jag, py + ey * st + ny * w * jag);
        }
        for (let sI = TEETH; sI >= 0; sI--) {
          const st = sI / TEETH;
          const w = w0 * (1 - st * 0.82);
          const jag = (sI % 2 ? 1.0 : 0.45) + (rand() - 0.5) * 0.2;
          ctx.lineTo(px + ex * st - nx * w * jag, py + ey * st - ny * w * jag);
        }
        ctx.closePath();
        ctx.fill();
        // pinna midrib
        ctx.strokeStyle = `rgba(${Math.round(120 * bright)},${Math.round(150 * bright)},${Math.round(70 * bright)},0.55)`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + ex * 0.96, py + ey * 0.96);
        ctx.stroke();
      }
    }
    ctx.restore();
  };
  frond(0, 7);
  frond(COL, -9);
  return track(tex(c, { repeat: false }));
}

// Tree-fern trunk: the dark fibrous mat of old leaf bases — dense red-brown
// hair streaks studded with oval frond scars in a loose spiral.
export function fernTrunkTexture() {
  const W = 128, H = 256;
  const rand = mulberry32(94);
  const [c, ctx] = makeCanvas(W, H);
  ctx.fillStyle = '#4d3a2b';
  ctx.fillRect(0, 0, W, H);

  const scars = [];
  for (let i = 0; i < 7; i++) {
    scars.push({ x: rand() * W, y: rand() * H, rx: 7 + rand() * 6, ry: 5 + rand() * 4 });
  }

  // fibre streaks, dark and light
  for (let i = 0; i < 420; i++) {
    const x = rand() * W;
    const warm = rand();
    ctx.strokeStyle = warm < 0.5
      ? `rgba(${30 + rand() * 22},${20 + rand() * 14},${13 + rand() * 9},${0.18 + rand() * 0.22})`
      : `rgba(${128 + rand() * 62},${90 + rand() * 38},${54 + rand() * 22},${0.12 + rand() * 0.18})`;
    ctx.lineWidth = 0.6 + rand() * 1.1;
    const y0 = rand() * H - 30;
    ctx.beginPath();
    ctx.moveTo(x, y0);
    ctx.bezierCurveTo(x + rand() * 5 - 2.5, y0 + 30, x + rand() * 5 - 2.5, y0 + 60, x + rand() * 4 - 2, y0 + 90);
    ctx.stroke();
  }
  // frond scars: raised oval rim, sunken dark centre
  for (const s of scars) {
    ctx.fillStyle = 'rgba(140,104,64,0.75)';
    ctx.beginPath(); ctx.ellipse(s.x, s.y, s.rx, s.ry, 0, 0, 6.3); ctx.fill();
    ctx.fillStyle = 'rgba(20,12,8,0.9)';
    ctx.beginPath(); ctx.ellipse(s.x, s.y, s.rx * 0.6, s.ry * 0.55, 0, 0, 6.3); ctx.fill();
  }

  // height: fibre ridges + scar bosses
  const [hc, hctx] = makeCanvas(W, H);
  hctx.fillStyle = 'rgb(128,128,128)';
  hctx.fillRect(0, 0, W, H);
  const rand2 = mulberry32(95);
  for (let i = 0; i < 300; i++) {
    const x = rand2() * W;
    const y0 = rand2() * H - 30;
    hctx.strokeStyle = rand2() < 0.5 ? 'rgba(80,80,80,0.35)' : 'rgba(180,180,180,0.3)';
    hctx.lineWidth = 0.8 + rand2() * 1.2;
    hctx.beginPath();
    hctx.moveTo(x, y0);
    hctx.lineTo(x + rand2() * 4 - 2, y0 + 80);
    hctx.stroke();
  }
  for (const s of scars) {
    hctx.fillStyle = 'rgba(210,210,210,0.9)';
    hctx.beginPath(); hctx.ellipse(s.x, s.y, s.rx, s.ry, 0, 0, 6.3); hctx.fill();
    hctx.fillStyle = 'rgba(70,70,70,0.9)';
    hctx.beginPath(); hctx.ellipse(s.x, s.y, s.rx * 0.6, s.ry * 0.55, 0, 0, 6.3); hctx.fill();
  }
  return {
    map: track(tex(c)),
    normalMap: track(tex(canvasToNormal(hc, 2.4), { srgb: false })),
  };
}

// ------------------------------------------------------------ pandanus bark
// Pandanus tectorius trunk and prop roots. Grey-brown corky bark ringed with
// the close-set leaf scars of a screw pine — on the real tree those scars
// climb the trunk as one continuous helix (the spiral phyllotaxis, written
// on the wood), so each ring here drops exactly one pitch across the tile
// and the helix survives the wrap. Studded with the small pale warts and
// lenticels the bark carries, blotched with lichen where it stands in the
// salt wind. Roots share the map with a paler vertex tint.
export function pandanusBarkTexture() {
  const S = 256;
  const rand = mulberry32(151);
  const macro = noiseField(S, 152, 5, 4);
  const fine = noiseField(S, 153, 3, 24, 0.6);
  const RINGS = 12; // leaf scars per repeat: ~4.5cm apart on the 0.55m tile
  const P = S / RINGS;

  const [c, ctx] = makeCanvas(S, S);
  const img = ctx.createImageData(S, S);
  for (let i = 0; i < S * S; i++) {
    const m = macro[i] - 0.5, f = fine[i] - 0.5;
    const lichen = Math.max(0, m - 0.13) * 2.4; // pale grey-green crusts on the crests
    img.data[i * 4] = 120 + m * 46 + f * 24 + lichen * 26;
    img.data[i * 4 + 1] = 109 + m * 42 + f * 20 + lichen * 34;
    img.data[i * 4 + 2] = 95 + m * 36 + f * 16 + lichen * 26;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  // the scar helix: a groove under a lit lip, wavering a little, periodic in
  // x so the wave itself tiles
  const helix = (g, y0, style, w, dy) => {
    g.strokeStyle = style;
    g.lineWidth = w;
    g.beginPath();
    for (let k = 0; k <= 32; k++) {
      const u = k / 32;
      const x = u * S;
      const y = y0 - u * P + dy + Math.sin(u * Math.PI * 4 + y0 * 0.2) * 0.9;
      if (k === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.stroke();
  };
  const off = 5;
  for (let k = 0; k <= RINGS; k++) {
    const y = k * P + off;
    helix(ctx, y, 'rgba(46,38,30,0.62)', 2.6, 0);      // the groove
    helix(ctx, y, 'rgba(180,170,152,0.40)', 1.3, -2.1); // the lip catching light
    helix(ctx, y, 'rgba(70,60,50,0.22)', 3.5, 3.4);    // the shade below it
  }

  // warts and lenticels
  const warts = [];
  for (let i = 0; i < 150; i++) {
    warts.push({ x: rand() * S, y: rand() * S, r: 1.2 + rand() * 1.9, a: 0.35 + rand() * 0.4 });
  }
  for (const w of warts) {
    ctx.fillStyle = `rgba(52,42,34,${w.a * 0.7})`;
    ctx.beginPath(); ctx.ellipse(w.x, w.y + w.r * 0.7, w.r * 1.15, w.r * 0.8, 0, 0, 6.3); ctx.fill();
    ctx.fillStyle = `rgba(190,178,158,${w.a})`;
    ctx.beginPath(); ctx.ellipse(w.x, w.y, w.r, w.r * 0.85, 0, 0, 6.3); ctx.fill();
  }
  // faint vertical fissures in the cork
  ctx.lineCap = 'round';
  for (let i = 0; i < 14; i++) {
    const x = rand() * S, y = rand() * S, len = 14 + rand() * 40;
    ctx.strokeStyle = `rgba(48,40,32,${0.14 + rand() * 0.16})`;
    ctx.lineWidth = 0.8 + rand() * 0.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + (rand() - 0.5) * 4, y + len * 0.5, x + (rand() - 0.5) * 3, y + len);
    ctx.stroke();
  }

  // ---- height: grooved scars, raised warts, gentle cork relief ----
  const [hc, hctx] = makeCanvas(S, S);
  const him = hctx.createImageData(S, S);
  for (let i = 0; i < S * S; i++) {
    const v = 128 + (macro[i] - 0.5) * 34 + (fine[i] - 0.5) * 18;
    him.data[i * 4] = v; him.data[i * 4 + 1] = v; him.data[i * 4 + 2] = v;
    him.data[i * 4 + 3] = 255;
  }
  hctx.putImageData(him, 0, 0);
  for (let k = 0; k <= RINGS; k++) {
    const y = k * P + off;
    helix(hctx, y, 'rgba(40,40,40,0.9)', 3.0, 0);
    helix(hctx, y, 'rgba(210,210,210,0.7)', 1.6, -2.3);
  }
  for (const w of warts) {
    hctx.fillStyle = `rgba(225,225,225,${Math.min(1, w.a * 1.5)})`;
    hctx.beginPath(); hctx.ellipse(w.x, w.y, w.r, w.r * 0.85, 0, 0, 6.3); hctx.fill();
  }

  return {
    map: track(tex(c)),
    normalMap: track(tex(canvasToNormal(hc, 2.3), { srgb: false })),
  };
}

// ------------------------------------------------------------ pandanus leaf
// One screw-pine strap leaf, tip at the top, in two columns: live on the
// left, dead on the right, so the same material hangs the brown skirt under
// the living crown. Long, narrow, tapering to a fine point, with the
// margins cut into the forward-pointing saw teeth pandanus is armed with;
// glaucous green striped with fine parallel veins, a channelled midrib
// keel and the two pleat ridges of its M-shaped cross-section. The dead
// column bleaches to tan and grey, blotched and torn. The height map
// carries the keel, the pleats and the veins.
export function pandanusLeafTexture() {
  const W = 256, H = 512, COL = 128;
  const rand = mulberry32(157);
  const [c, ctx] = makeCanvas(W, H);
  ctx.clearRect(0, 0, W, H);
  const [hc, hctx] = makeCanvas(W, H);
  hctx.fillStyle = 'rgb(128,128,128)';
  hctx.fillRect(0, 0, W, H);

  const Y0 = 3, Y1 = H - 3;
  // s runs 0 at the base (canvas bottom) → 1 at the tip. Widest in the
  // lower third, then a long gradual taper to a point.
  const half = (s) => COL * 0.45 * Math.pow(Math.max(1 - s, 0), 0.42) * (0.9 + 0.1 * Math.min(1, s * 4));
  const yOf = (s) => Y1 - s * (Y1 - Y0);

  const outline = (x0, dead) => {
    // marginal teeth: a sawtooth that ramps out toward the tip and snaps
    // back — bigger and more ragged on a dead leaf
    const period = dead ? 7 : 5.5, tooth = dead ? 3.2 : 2.4;
    ctx.beginPath();
    hctx.beginPath();
    const pt = (x, y, first) => { if (first) { ctx.moveTo(x, y); hctx.moveTo(x, y); } else { ctx.lineTo(x, y); hctx.lineTo(x, y); } };
    let first = true;
    for (let y = Y1; y >= Y0; y -= 1) {
      const s = (Y1 - y) / (Y1 - Y0);
      const ph = ((Y1 - y) % period) / period;
      const rag = dead ? (rand() - 0.5) * 1.2 : 0;
      const hw = half(s) + tooth * ph * Math.min(1, s * 6) + rag;
      pt(x0 + COL / 2 + hw, y, first); first = false;
    }
    for (let y = Y0; y <= Y1; y += 1) {
      const s = (Y1 - y) / (Y1 - Y0);
      const ph = ((Y1 - y + period * 0.5) % period) / period;
      const rag = dead ? (rand() - 0.5) * 1.2 : 0;
      const hw = half(s) + tooth * ph * Math.min(1, s * 6) + rag;
      pt(x0 + COL / 2 - hw, y, false);
    }
    ctx.closePath();
    hctx.closePath();
  };

  const veins = (x0, dead) => {
    const cx = x0 + COL / 2;
    // fine parallel veins converging on the tip
    for (let i = 0; i < 26; i++) {
      const f = -0.94 + (i / 25) * 1.88 + (rand() - 0.5) * 0.04;
      if (Math.abs(f) < 0.05) continue;
      const light = i % 2 === 0;
      ctx.strokeStyle = dead
        ? (light ? `rgba(222,204,160,${0.16 + rand() * 0.1})` : `rgba(74,54,34,${0.18 + rand() * 0.12})`)
        : (light ? `rgba(176,210,128,${0.14 + rand() * 0.1})` : `rgba(26,58,30,${0.16 + rand() * 0.12})`);
      ctx.lineWidth = 0.8 + rand() * 0.5;
      ctx.beginPath();
      for (let k = 0; k <= 24; k++) {
        const s = k / 24;
        const x = cx + f * half(s), y = yOf(s);
        if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      hctx.strokeStyle = light ? 'rgba(160,160,160,0.35)' : 'rgba(96,96,96,0.35)';
      hctx.lineWidth = 1;
      hctx.beginPath();
      for (let k = 0; k <= 24; k++) {
        const s = k / 24;
        const x = cx + f * half(s), y = yOf(s);
        if (k === 0) hctx.moveTo(x, y); else hctx.lineTo(x, y);
      }
      hctx.stroke();
    }
    // the two pleat ridges of the M, and the channelled keel between them
    const ridge = (f, style, w, hStyle, hw) => {
      ctx.strokeStyle = style; ctx.lineWidth = w;
      ctx.beginPath();
      for (let k = 0; k <= 24; k++) {
        const s = k / 24;
        const x = cx + f * half(s), y = yOf(s);
        if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      hctx.strokeStyle = hStyle; hctx.lineWidth = hw;
      hctx.beginPath();
      for (let k = 0; k <= 24; k++) {
        const s = k / 24;
        const x = cx + f * half(s), y = yOf(s);
        if (k === 0) hctx.moveTo(x, y); else hctx.lineTo(x, y);
      }
      hctx.stroke();
    };
    for (const side of [-1, 1]) {
      ridge(side * 0.5, dead ? 'rgba(232,214,170,0.32)' : 'rgba(196,224,150,0.34)', 1.7, 'rgba(205,205,205,0.9)', 3.2);
      ridge(side * 0.5 + side * 0.05, dead ? 'rgba(70,52,34,0.3)' : 'rgba(22,50,26,0.36)', 1.1, 'rgba(90,90,90,0.6)', 1.6);
    }
    ridge(0, dead ? 'rgba(66,48,30,0.8)' : 'rgba(22,46,22,0.85)', 3.4, 'rgba(60,60,60,0.9)', 4.5);
    ridge(0, dead ? 'rgba(214,190,140,0.7)' : 'rgba(206,226,156,0.72)', 1.1, 'rgba(232,232,232,0.9)', 1.5);
  };

  // ---- live leaf ----
  outline(0, false);
  {
    const g = ctx.createLinearGradient(0, Y1, 0, Y0);
    g.addColorStop(0, '#9aa862');    // the pale sheathing base
    g.addColorStop(0.07, '#4e7a44');
    g.addColorStop(0.45, '#467340'); // glaucous mid-green
    g.addColorStop(0.82, '#5c8040');
    g.addColorStop(0.95, '#9a8a48'); // yellowing toward the tip
    g.addColorStop(1, '#7a5a30');   // scorched point
    ctx.fillStyle = g;
    ctx.fill();
    hctx.fillStyle = 'rgb(128,128,128)';
    hctx.fill();
  }
  ctx.save(); ctx.clip();
  hctx.save(); hctx.clip();
  veins(0, false);
  // a waxy sheen across the blade
  {
    const sheen = ctx.createLinearGradient(0, 0, COL, H * 0.5);
    sheen.addColorStop(0.2, 'rgba(225,245,200,0.10)');
    sheen.addColorStop(0.5, 'rgba(225,245,200,0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, COL, H);
  }
  // sun scorch and insect flecks
  for (let i = 0; i < 7; i++) {
    const s = 0.2 + rand() * 0.72, side = rand() < 0.5 ? -1 : 1;
    const x = COL / 2 + side * half(s) * (0.5 + rand() * 0.5), y = yOf(s);
    const r = 2 + rand() * 4;
    const dry = ctx.createRadialGradient(x, y, 0, x, y, r);
    dry.addColorStop(0, `rgba(${130 + rand() * 40},${100 + rand() * 20},48,0.6)`);
    dry.addColorStop(1, 'rgba(130,100,48,0)');
    ctx.fillStyle = dry;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 6.3); ctx.fill();
  }
  ctx.restore();
  hctx.restore();

  // ---- dead leaf ----
  outline(COL, true);
  {
    const g = ctx.createLinearGradient(0, Y1, 0, Y0);
    g.addColorStop(0, '#a89474');
    g.addColorStop(0.3, '#9c8460');
    g.addColorStop(0.7, '#8a7252');
    g.addColorStop(1, '#5e4a34');
    ctx.fillStyle = g;
    ctx.fill();
    hctx.fillStyle = 'rgb(128,128,128)';
    hctx.fill();
  }
  ctx.save(); ctx.clip();
  hctx.save(); hctx.clip();
  veins(COL, true);
  // fungal blotches and mildew-grey patches
  for (let i = 0; i < 16; i++) {
    const s = rand(), x = COL * 1.5 + (rand() - 0.5) * half(s) * 1.6, y = yOf(s);
    const r = 3 + rand() * 9, grey = rand() < 0.4;
    const b = ctx.createRadialGradient(x, y, 0, x, y, r);
    b.addColorStop(0, grey ? 'rgba(150,148,138,0.42)' : 'rgba(58,44,30,0.45)');
    b.addColorStop(1, grey ? 'rgba(150,148,138,0)' : 'rgba(58,44,30,0)');
    ctx.fillStyle = b;
    ctx.beginPath(); ctx.ellipse(x, y, r * 0.7, r * 1.6, 0, 0, 6.3); ctx.fill();
  }
  // lengthwise splits, torn open
  ctx.globalCompositeOperation = 'destination-out';
  ctx.lineCap = 'round';
  for (let i = 0; i < 4; i++) {
    const s0 = 0.25 + rand() * 0.6, f = (rand() - 0.5) * 1.4;
    const x = COL * 1.5 + f * half(s0);
    ctx.lineWidth = 1 + rand() * 1.4;
    ctx.beginPath(); ctx.moveTo(x, yOf(s0)); ctx.lineTo(x + (rand() - 0.5) * 3, yOf(Math.min(1, s0 + 0.05 + rand() * 0.14))); ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.restore();
  hctx.restore();

  return {
    map: track(tex(c, { repeat: false })),
    normalMap: track(tex(canvasToNormal(hc, 1.5), { repeat: false, srgb: false })),
  };
}

// ----------------------------------------------------------- pandanus fruit
// The skin of one key (phalange) of the screw pine's pineapple-like
// syncarp: a neutral warm cream with fine speckle, the ripe colour arriving
// by vertex tint so one map serves green and orange fruit alike. The dark
// dimple at the centre is the old stigma on the key's domed apex; the sides
// of a key sample the plain lower strip.
export function pandanusFruitTexture() {
  const S = 128;
  const rand = mulberry32(163);
  const n = noiseField(S, 164, 3, 8, 0.6);
  const [c, ctx] = makeCanvas(S, S);
  const img = ctx.createImageData(S, S);
  for (let i = 0; i < S * S; i++) {
    const v = (n[i] - 0.5) * 34;
    img.data[i * 4] = 232 + v;
    img.data[i * 4 + 1] = 222 + v * 0.9;
    img.data[i * 4 + 2] = 200 + v * 0.7;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  for (let i = 0; i < 260; i++) {
    ctx.fillStyle = rand() < 0.5 ? 'rgba(120,90,60,0.22)' : 'rgba(255,250,235,0.3)';
    ctx.beginPath(); ctx.arc(rand() * S, rand() * S, 0.5 + rand() * 0.9, 0, 6.3); ctx.fill();
  }
  // the stigma dimple, with a faint darker ring where the facets meet
  const dimple = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, 13);
  dimple.addColorStop(0, 'rgba(60,40,24,0.85)');
  dimple.addColorStop(0.35, 'rgba(90,64,38,0.5)');
  dimple.addColorStop(1, 'rgba(90,64,38,0)');
  ctx.fillStyle = dimple;
  ctx.fillRect(0, 0, S, S);
  ctx.strokeStyle = 'rgba(110,80,50,0.25)';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(S / 2, S / 2, 46, 0, 6.3); ctx.stroke();
  return track(tex(c, { repeat: false }));
}

// ---------------------------------------------------------------- footprints
// Track decal atlas, three cells side by side: bare foot | crab stitches |
// turtle crawl. R-channel mask + a normal map with pressed-in marks and a
// slightly raised rim of displaced sand. Marks are painted toward canvas
// bottom = the direction of travel after the decal quad's rotateX.
export function footprintTextures() {
  const CW = 128, CH = 192, CELLS = 4;
  const W = CW * CELLS, H = CH;

  const painters = [
    (ctx, ell) => { // bare foot (right; the left is a mirrored instance)
      ell(64, 46, 19, 24);          // heel
      ell(59, 92, 15, 27, 0.08);    // arch (narrow, shifted inward)
      ell(66, 133, 26, 23, -0.06);  // ball
      ell(41, 165, 9, 10);          // toes, big toe inboard
      ell(58, 171, 6.6, 7);
      ell(73, 172, 5.6, 6);
      ell(86, 170, 5, 5.4);
      ell(98, 166, 4.4, 4.8);
    },
    (ctx, ell) => { // crab: rows of leg pricks flanking the travel axis
      for (const side of [-1, 1]) {
        for (let i = 0; i < 4; i++) {
          const y = 40 + i * 34;
          ell(64 + side * (26 + (i % 2) * 12), y, 8.5, 12, side * 0.5);
        }
      }
      ell(48, 20, 7, 15, 0.15);    // claw ticks out front
      ell(80, 20, 7, 15, -0.15);
    },
    (ctx, ell) => { // turtle: paired flipper gouges + broad body drag
      ell(26, 58, 15, 25, 0.5);
      ell(102, 58, 15, 25, -0.5);
      ell(22, 142, 12, 21, 0.62);
      ell(106, 142, 12, 21, -0.62);
      ctx.globalAlpha = 0.45;
      ell(64, 96, 22, 86);
      ctx.globalAlpha = 1;
    },
    (ctx, ell) => { // sea krait: half a wave of sinuous groove, top to bottom.
      // Stamped end to end with alternate stamps mirrored, consecutive cells
      // join into one continuous sine two cells long (see world/kraits.js).
      for (let i = 0; i <= 40; i++) {
        const t = i / 40;
        const x = 64 - 30 * Math.cos(Math.PI * t), y = 192 * t;
        ell(x, y, 8.5 + 1.5 * Math.sin(Math.PI * t), 9);
      }
    },
  ];

  const renderField = (scale, blur) => {
    const [c, ctx] = makeCanvas(W, H);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    ctx.filter = `blur(${blur}px)`;
    const ell = (x, y, rx, ry, rot = 0) => {
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
      ctx.fill();
    };
    for (let cell = 0; cell < CELLS; cell++) {
      ctx.save();
      ctx.translate(cell * CW + CW / 2, CH / 2);
      ctx.scale(scale, scale);
      ctx.translate(-CW / 2, -CH / 2);
      ctx.fillStyle = '#fff';
      painters[cell](ctx, ell);
      ctx.restore();
    }
    ctx.filter = 'none';
    const data = ctx.getImageData(0, 0, W, H).data;
    const f = new Float32Array(W * H);
    for (let i = 0; i < f.length; i++) f[i] = data[i * 4] / 255;
    return { canvas: c, field: f };
  };

  const inner = renderField(1.0, 2.5);
  const outer = renderField(1.24, 5);

  // height: pressed-down marks + pushed-up rim of sand around them
  const height = new Float32Array(W * H);
  for (let i = 0; i < height.length; i++) {
    const rim = Math.max(outer.field[i] - inner.field[i], 0);
    height[i] = 0.5 - inner.field[i] * 0.42 + rim * 0.3;
  }

  // mask: marks plus a faint rim presence so the bump reads at grazing light
  const [mc, mctx] = makeCanvas(W, H);
  const img = mctx.createImageData(W, H);
  for (let i = 0; i < W * H; i++) {
    const m = Math.min(1, inner.field[i] + Math.max(outer.field[i] - inner.field[i], 0) * 0.45);
    img.data[i * 4] = inner.field[i] * 255;
    img.data[i * 4 + 1] = m * 255;
    img.data[i * 4 + 2] = 0;
    img.data[i * 4 + 3] = 255;
  }
  mctx.putImageData(img, 0, 0);

  const clampTex = (canvas) => {
    const t = tex(canvas, { srgb: false, repeat: false });
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  };
  return {
    mask: clampTex(mc),
    normal: clampTex(fieldToNormalCanvas(height, W, H, 3.2)),
  };
}

// ---------------------------------------------------------------- palm bark
function paintBarkTexture(desaturated = false) {
  const W = 256, H = 512;
  const rand = mulberry32(desaturated ? 77 : 7);
  const [c, ctx] = makeCanvas(W, H);
  ctx.fillStyle = desaturated ? '#9b948a' : '#9d8b72';
  ctx.fillRect(0, 0, W, H);

  // vertical fiber streaks
  for (let i = 0; i < 520; i++) {
    const x = rand() * W;
    const grey = 110 + rand() * 90;
    ctx.strokeStyle = desaturated
      ? `rgba(${grey},${grey},${grey - 6},${0.05 + rand() * 0.07})`
      : `rgba(${grey},${grey * 0.88},${grey * 0.66},${0.05 + rand() * 0.08})`;
    ctx.lineWidth = 0.6 + rand() * 1.4;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.bezierCurveTo(x + rand() * 8 - 4, H * 0.33, x + rand() * 8 - 4, H * 0.66, x + rand() * 6 - 3, H);
    ctx.stroke();
  }
  // leaf-scar rings (coconut trunks keep ridged ring scars)
  let y = 6 + rand() * 10;
  while (y < H) {
    const hgt = 3 + rand() * 6;
    const dark = rand() < 0.75;
    ctx.fillStyle = dark
      ? (desaturated ? 'rgba(70,66,60,0.42)' : 'rgba(84,70,52,0.45)')
      : (desaturated ? 'rgba(210,205,196,0.30)' : 'rgba(214,198,170,0.32)');
    ctx.beginPath();
    for (let x = 0; x <= W; x += 8) {
      const yy = y + Math.sin((x / W) * Math.PI * 2 + rand() * 6) * 1.5 + rand() * 1.2;
      x === 0 ? ctx.moveTo(x, yy) : ctx.lineTo(x, yy);
    }
    for (let x = W; x >= 0; x -= 8) ctx.lineTo(x, y + hgt + rand() * 1.5);
    ctx.fill();
    y += 16 + rand() * 14;
  }
  // mottle
  for (let i = 0; i < 900; i++) {
    const g = 60 + rand() * 140;
    ctx.fillStyle = `rgba(${g},${g * 0.9},${g * 0.72},${0.05 + rand() * 0.05})`;
    ctx.fillRect(rand() * W, rand() * H, 1 + rand() * 3, 1 + rand() * 2);
  }
  return track(tex(c));
}

// ---------------------------------------------------------------- palm leaflet
export function leafletTexture() {
  const W = 128, H = 256;
  const rand = mulberry32(9);
  const [c, ctx] = makeCanvas(W, H);

  // blade gradient: darker at base, brighter toward tip
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#3f6120');
  g.addColorStop(0.55, '#4d7526');
  g.addColorStop(1, '#688c33');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // per-pixel chlorophyll noise
  const n = noiseField(W, 10, 4, 4);
  const img = ctx.getImageData(0, 0, W, H);
  for (let yy = 0; yy < H; yy++) {
    for (let xx = 0; xx < W; xx++) {
      const i = (yy * W + xx) * 4;
      const v = (n[(yy % W) * W + xx] - 0.5) * 34;
      img.data[i] += v * 0.7;
      img.data[i + 1] += v;
      img.data[i + 2] += v * 0.4;
    }
  }
  ctx.putImageData(img, 0, 0);

  // lengthwise veins
  for (let i = 0; i < 46; i++) {
    const x = rand() * W;
    ctx.strokeStyle = `rgba(${30 + rand() * 40},${70 + rand() * 50},${20 + rand() * 20},${0.10 + rand() * 0.10})`;
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + rand() * 6 - 3, H);
    ctx.stroke();
  }
  // central rib: shadow + highlight (leaflet UV puts the fold at u=0.5)
  ctx.fillStyle = 'rgba(28,46,12,0.85)';
  ctx.fillRect(W / 2 - 2.5, 0, 5, H);
  ctx.fillStyle = 'rgba(196,214,120,0.75)';
  ctx.fillRect(W / 2 - 0.8, 0, 1.6, H);

  // dried tip
  const tipG = ctx.createLinearGradient(0, H * 0.82, 0, H);
  tipG.addColorStop(0, 'rgba(140,120,58,0)');
  tipG.addColorStop(1, 'rgba(150,118,52,0.85)');
  ctx.fillStyle = tipG;
  ctx.fillRect(0, H * 0.8, W, H * 0.2);

  return track(tex(c));
}

// ---------------------------------------------------------------- fig bark
// Smooth pale-gray banyan/fig bark: soft vertical streaks and faint mottle,
// nothing like the palm's ring scars.
function paintFigBarkTexture() {
  const W = 256, H = 512;
  const rand = mulberry32(41);
  const [c, ctx] = makeCanvas(W, H);
  ctx.fillStyle = '#918a7c';
  ctx.fillRect(0, 0, W, H);

  const n = noiseField(W, 8, 4, 4);
  const img = ctx.getImageData(0, 0, W, H);
  for (let yy = 0; yy < H; yy++) {
    for (let xx = 0; xx < W; xx++) {
      const i = (yy * W + xx) * 4;
      const v = (n[(yy % W) * W + xx] - 0.5) * 26;
      img.data[i] += v; img.data[i + 1] += v; img.data[i + 2] += v * 0.92;
    }
  }
  ctx.putImageData(img, 0, 0);

  // long smooth streaks where the trunk muscles
  for (let i = 0; i < 42; i++) {
    const x = rand() * W;
    const light = rand() < 0.5;
    ctx.strokeStyle = light
      ? `rgba(178,172,158,${0.08 + rand() * 0.10})`
      : `rgba(96,90,80,${0.08 + rand() * 0.12})`;
    ctx.lineWidth = 2 + rand() * 7;
    ctx.beginPath();
    ctx.moveTo(x, -10);
    ctx.bezierCurveTo(x + rand() * 14 - 7, H * 0.33, x + rand() * 14 - 7, H * 0.66, x + rand() * 20 - 10, H + 10);
    ctx.stroke();
  }
  // lichen blotches
  for (let i = 0; i < 26; i++) {
    ctx.fillStyle = `rgba(${150 + rand() * 30},${160 + rand() * 25},${130 + rand() * 25},${0.05 + rand() * 0.08})`;
    ctx.beginPath();
    ctx.ellipse(rand() * W, rand() * H, 4 + rand() * 16, 3 + rand() * 10, rand() * 3, 0, 6.3);
    ctx.fill();
  }
  return track(tex(c));
}

// ---------------------------------------------------------------- fig foliage
// A cluster-card of overlapping glossy leaves on transparent ground; canopy
// quads sample it with alphaTest so a few hundred cards read as dense foliage.
export function leafClusterTexture() {
  const S = 256;
  const rand = mulberry32(43);
  const [c, ctx] = makeCanvas(S, S);
  ctx.clearRect(0, 0, S, S);

  const leaf = (cx, cy, len, wid, ang, shade) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    const g = ctx.createLinearGradient(0, -len / 2, 0, len / 2);
    g.addColorStop(0, `rgb(${26 + shade * 14},${52 + shade * 26},${20 + shade * 10})`);
    g.addColorStop(1, `rgb(${40 + shade * 18},${78 + shade * 30},${28 + shade * 12})`);
    ctx.fillStyle = g;
    // pointed oval
    ctx.beginPath();
    ctx.moveTo(0, -len / 2);
    ctx.bezierCurveTo(wid, -len * 0.18, wid, len * 0.22, 0, len / 2);
    ctx.bezierCurveTo(-wid, len * 0.22, -wid, -len * 0.18, 0, -len / 2);
    ctx.fill();
    // midrib
    ctx.strokeStyle = `rgba(190,210,130,${0.35 + shade * 0.25})`;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(0, -len / 2 + 2);
    ctx.lineTo(0, len / 2 - 2);
    ctx.stroke();
    ctx.restore();
  };

  // leaves radiate loosely from the card centre, denser in the middle
  for (let i = 0; i < 58; i++) {
    const a = rand() * Math.PI * 2;
    const r = Math.pow(rand(), 0.6) * S * 0.36;
    const cx = S / 2 + Math.cos(a) * r, cy = S / 2 + Math.sin(a) * r;
    const ang = a + Math.PI / 2 + (rand() - 0.5) * 1.1;
    leaf(cx, cy, 34 + rand() * 40, 9 + rand() * 7, ang, rand());
  }
  return track(tex(c));
}

// ---------------------------------------------------------------- hammock cloth
// Sun-faded woven stripes for the hammock: teal / cream / coral bands with
// a touch of thread noise.
export function hammockTexture() {
  const W = 128, H = 256;
  const rand = mulberry32(29);
  const [c, ctx] = makeCanvas(W, H);
  const bands = ['#7fb2a6', '#e8dfc8', '#cf8570', '#e8dfc8', '#5f8f96', '#e0d3b8'];
  const bh = H / 14;
  for (let i = 0; i < 14; i++) {
    ctx.fillStyle = bands[i % bands.length];
    ctx.fillRect(0, i * bh, W, bh + 1);
  }
  // weave: fine alternating warp lines + wear speckle
  for (let x = 0; x < W; x += 2) {
    ctx.fillStyle = `rgba(60,50,40,${0.05 + (x % 4 === 0 ? 0.05 : 0)})`;
    ctx.fillRect(x, 0, 1, H);
  }
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = `rgba(255,250,235,${0.04 + rand() * 0.09})`;
    ctx.fillRect(rand() * W, rand() * H, 1.5, 1.5);
  }
  return track(tex(c));
}

// ---------------------------------------------------------------- coconut husk
function paintHuskTexture() {
  const S = 256;
  const rand = mulberry32(13);
  const [c, ctx] = makeCanvas(S, S);
  ctx.fillStyle = '#6f5233';
  ctx.fillRect(0, 0, S, S);

  const blotch = noiseField(S, 14, 4, 4);
  const img = ctx.getImageData(0, 0, S, S);
  for (let i = 0; i < S * S; i++) {
    const v = (blotch[i] - 0.5) * 46;
    img.data[i * 4] += v;
    img.data[i * 4 + 1] += v * 0.85;
    img.data[i * 4 + 2] += v * 0.6;
  }
  ctx.putImageData(img, 0, 0);

  // coir fibers
  for (let i = 0; i < 1400; i++) {
    const x = rand() * S, y = rand() * S;
    const len = 6 + rand() * 22;
    const a = -0.4 + rand() * 0.8; // mostly "vertical" fibers
    const bright = rand() < 0.5;
    ctx.strokeStyle = bright
      ? `rgba(168,130,86,${0.10 + rand() * 0.12})`
      : `rgba(58,40,24,${0.12 + rand() * 0.14})`;
    ctx.lineWidth = 0.6 + rand() * 0.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + Math.sin(a) * len * 0.5 + rand() * 3 - 1.5, y + len * 0.5, x + Math.sin(a) * len, y + len);
    ctx.stroke();
  }
  // The three germination pores — the coconut's face. A real nut wears them
  // in a tight triangle on one end, so they are drawn as one cluster rather
  // than spread evenly around the pole. Off the pole the sphere's UVs barely
  // pinch, so each pore stays round instead of smearing the way one drawn
  // over the pole does. Radii are angles on the nut turned into pixels: the
  // sheet spans 2*pi across u and only pi down v, so a pore is half as wide
  // as it is tall, divided again by its latitude's foreshortening.
  const EYES = [
    { u: 0.5, v: 0.25, a: 0.082 },    // the soft eye, the one that sprouts
    { u: 0.4715, v: 0.33, a: 0.072 },
    { u: 0.5285, v: 0.33, a: 0.072 },
  ];

  // the face is balder and a shade darker than the rest of the husk
  ctx.save();
  ctx.translate(0.5 * S, 0.3 * S);
  ctx.scale(0.6, 1); // the same u squeeze the pores get
  const face = ctx.createRadialGradient(0, 0, 0, 0, 0, 0.15 * S);
  face.addColorStop(0, 'rgba(46,31,18,0.42)');
  face.addColorStop(1, 'rgba(46,31,18,0)');
  ctx.fillStyle = face;
  ctx.fillRect(-0.2 * S, -0.2 * S, 0.4 * S, 0.4 * S);
  ctx.restore();

  for (const { u, v, a } of EYES) {
    const x = u * S, y = v * S;
    const ry = (a / Math.PI) * S;
    const rx = ry / (2 * Math.sin(Math.PI * v));
    const pore = (k, fill) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.ellipse(x, y, rx * k, ry * k, 0, 0, Math.PI * 2);
      ctx.fill();
    };
    pore(1.55, 'rgba(126,96,60,0.5)');   // callused ring around the pit
    pore(1.18, 'rgba(166,132,86,0.55)'); // raised pale lip
    pore(1.0, 'rgba(30,20,11,0.95)');    // the pit itself
    pore(0.55, 'rgba(12,8,4,0.95)');     // and its dark floor
    // a sliver of light on the lip's upper edge
    ctx.strokeStyle = 'rgba(214,182,132,0.4)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(x, y, rx * 1.1, ry * 1.1, 0, Math.PI * 0.9, Math.PI * 1.9);
    ctx.stroke();
  }
  return track(tex(c));
}

// ---------------------------------------------------------------- sea shell
export function shellTexture() {
  const S = 256;
  const rand = mulberry32(21);
  const [c, ctx] = makeCanvas(S, S);
  ctx.fillStyle = '#efe4cf';
  ctx.fillRect(0, 0, S, S);

  // growth bands sweeping across V
  for (let i = 0; i < 26; i++) {
    const y = (i / 26) * S + rand() * 6;
    ctx.fillStyle = `rgba(${150 + rand() * 60},${105 + rand() * 45},${62 + rand() * 30},${0.10 + rand() * 0.16})`;
    ctx.fillRect(0, y, S, 2 + rand() * 7);
  }
  // mottled blotches
  for (let i = 0; i < 150; i++) {
    ctx.fillStyle = `rgba(${140 + rand() * 50},${90 + rand() * 40},${55 + rand() * 25},${0.14 + rand() * 0.2})`;
    ctx.beginPath();
    ctx.ellipse(rand() * S, rand() * S, 2 + rand() * 9, 1.5 + rand() * 5, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  // fine radial ridge lines along U
  for (let x = 0; x < S; x += 3) {
    ctx.strokeStyle = `rgba(120,95,70,${0.05 + rand() * 0.06})`;
    ctx.beginPath();
    ctx.moveTo(x + rand() * 2, 0);
    ctx.lineTo(x + rand() * 2, S);
    ctx.stroke();
  }
  return track(tex(c));
}

// ---------------------------------------------------------------- foam mask
function paintFoamTexture() {
  const S = 256;
  const n = noiseField(S, 31, 5, 6, 0.62);
  const n2 = noiseField(S, 32, 4, 12, 0.5);
  const [c, ctx] = makeCanvas(S, S);
  const img = ctx.createImageData(S, S);
  for (let i = 0; i < S * S; i++) {
    const v = n[i] * 0.68 + n2[i] * 0.32;
    const holes = Math.max(0, Math.min(1, (v - 0.42) * 3.4));
    const g = Math.pow(holes, 1.25) * 255;
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = g;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return track(tex(c, { srgb: false }));
}

// ---------------------------------------------------------------- water detail normals
function paintWaterNormalTexture() {
  const S = 256;
  const f = noiseField(S, 51, 5, 5, 0.58);
  return track(tex(fieldToNormalCanvas(f, S, S, 3.2), { srgb: false }));
}

// ---------------------------------------------------------------- caustics (tileable voronoi web)
function paintCausticTexture() {
  const S = 256, N = 26;
  const rand = mulberry32(61);
  const pts = [];
  for (let i = 0; i < N; i++) pts.push([rand() * S, rand() * S]);
  const [c, ctx] = makeCanvas(S, S);
  const img = ctx.createImageData(S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      let d1 = 1e9, d2 = 1e9;
      for (const [px, py] of pts) {
        // torus distance for tileability
        let dx = Math.abs(x - px); if (dx > S / 2) dx = S - dx;
        let dy = Math.abs(y - py); if (dy > S / 2) dy = S - dy;
        const d = dx * dx + dy * dy;
        if (d < d1) { d2 = d1; d1 = d; }
        else if (d < d2) d2 = d;
      }
      const edge = Math.sqrt(d2) - Math.sqrt(d1);
      const v = Math.pow(Math.max(0, 1 - edge / 9), 2.6);
      const i = (y * S + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return track(tex(c, { srgb: false }));
}

// ---------------------------------------------------------------- butterfly wing
// One wing pair (fore + hind) of one side, drawn body→tip along U. The
// membrane is near-white so per-instance tints stay saturated; the alpha
// channel carves the scalloped silhouette out of the trapezoid quad.
// There is no body geometry and no painted body strip (a full-height bar
// at the quad root reads as a harsh stick when the wings fold) — the
// silhouette runs to the quad's inner edge and its dark basal shading is
// all the "body" a butterfly this size needs.
export function butterflyWingTexture() {
  const S = 256;
  const rand = mulberry32(83);
  const [c, ctx] = makeCanvas(S, S);
  ctx.clearRect(0, 0, S, S);

  // wing silhouette: forewing sweep, a notch, then the hindwing lobe
  const P = [
    [0.008, 0.28], [0.45, 0.13], [0.82, 0.05], [0.965, 0.10], // leading edge
    [0.90, 0.30], [0.86, 0.44],                               // forewing tip edge
    [0.66, 0.50], [0.58, 0.53],                               // notch
    [0.74, 0.66], [0.70, 0.82],                               // hindwing bulge
    [0.52, 0.93], [0.34, 0.97], [0.20, 0.90],                 // scalloped trail
    [0.008, 0.80],
  ];
  const path = new Path2D();
  path.moveTo(P[0][0] * S, P[0][1] * S);
  for (let i = 1; i < P.length; i++) {
    const [x0, y0] = P[i - 1], [x1, y1] = P[i];
    // soft scallops: bow each segment outward a touch
    const mx = ((x0 + x1) / 2 + (y1 - y0) * 0.10) * S;
    const my = ((y0 + y1) / 2 - (x1 - x0) * 0.10) * S;
    path.quadraticCurveTo(mx, my, x1 * S, y1 * S);
  }
  path.closePath();

  // membrane: warm near-white, dimming a little toward the outer edge
  const mg = ctx.createRadialGradient(S * 0.08, S * 0.5, S * 0.05, S * 0.08, S * 0.5, S * 1.05);
  mg.addColorStop(0, '#fdf6e6');
  mg.addColorStop(0.55, '#f4ecd8');
  mg.addColorStop(1, '#ddd2ba');
  ctx.fillStyle = mg;
  ctx.fill(path);

  ctx.save();
  ctx.clip(path);

  // dark basal region where the wing roots meet in the middle
  const base = ctx.createRadialGradient(S * 0.008, S * 0.5, 0, S * 0.008, S * 0.5, S * 0.34);
  base.addColorStop(0, 'rgba(46,32,22,0.95)');
  base.addColorStop(0.45, 'rgba(46,32,22,0.4)');
  base.addColorStop(1, 'rgba(46,32,22,0)');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, S, S);

  // veins fanning from the base, with a slight arc
  ctx.strokeStyle = 'rgba(52,38,26,0.5)';
  ctx.lineWidth = 2.2;
  for (const [tx, ty] of [
    [0.94, 0.12], [0.90, 0.26], [0.86, 0.40], [0.62, 0.51],
    [0.72, 0.64], [0.68, 0.79], [0.50, 0.91], [0.32, 0.95],
  ]) {
    ctx.beginPath();
    ctx.moveTo(S * 0.06, S * 0.5);
    ctx.quadraticCurveTo(S * (tx * 0.5 + 0.06), S * (ty * 0.62 + 0.17), S * tx, S * ty);
    ctx.stroke();
  }
  // fine cross-veins near the margin
  ctx.strokeStyle = 'rgba(52,38,26,0.28)';
  ctx.lineWidth = 1.3;
  for (let i = 0; i < 9; i++) {
    const a0 = 0.12 + i * 0.095 + rand() * 0.03;
    ctx.beginPath();
    ctx.moveTo(S * (0.60 + rand() * 0.12), S * a0);
    ctx.lineTo(S * (0.74 + rand() * 0.16), S * (a0 + 0.05));
    ctx.stroke();
  }

  // eyespots: one bold on the hindwing, one small on the forewing
  const spot = (x, y, r) => {
    ctx.fillStyle = 'rgba(40,28,20,0.92)';
    ctx.beginPath(); ctx.arc(S * x, S * y, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(228,206,150,0.9)';
    ctx.beginPath(); ctx.arc(S * x, S * y, r * 0.55, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(35,25,18,0.95)';
    ctx.beginPath(); ctx.arc(S * x, S * y, r * 0.30, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,252,240,0.95)';
    ctx.beginPath(); ctx.arc(S * (x - 0.012), S * (y - 0.014), r * 0.13, 0, Math.PI * 2); ctx.fill();
  };
  spot(0.60, 0.70, S * 0.062);
  spot(0.78, 0.24, S * 0.034);

  // dark margin band just inside the edge, with pale accent dots
  ctx.strokeStyle = 'rgba(38,28,22,0.85)';
  ctx.lineWidth = S * 0.055;
  ctx.stroke(path);
  ctx.fillStyle = 'rgba(250,244,226,0.85)';
  for (const [dx, dy] of [[0.90, 0.145], [0.865, 0.315], [0.71, 0.60], [0.63, 0.855], [0.43, 0.935]]) {
    ctx.beginPath();
    ctx.arc(S * dx, S * dy, S * 0.011, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // crisp dark rim (drawn unclipped so it plumps the silhouette slightly)
  ctx.strokeStyle = 'rgba(30,22,17,0.9)';
  ctx.lineWidth = 2.5;
  ctx.stroke(path);

  const t = tex(c, { repeat: false });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return track(t);
}

// ---------------------------------------------------------------- bat atlas
// One map for the whole bat, so a colony of forty still costs a single draw
// call: the wing membrane, the fur of the body, an ear, the tail web, a
// clawed foot and a patch of bare skin, each parked in its own corner.
//
// Bats are dusk silhouettes, so every cell is painted near-black warm brown
// (per-instance tints only nudge it warmer or grayer) and the alpha channel
// carves the cards — the finger scallops out of the wing, the leaf out of
// the ear, the toes out of the foot. The rects below are the contract with
// bat.js, which maps each part's UVs into one of them.
export const BAT_UV = {
  wing: [0.00, 0.50, 0.50, 1.00], // u0, v0, u1, v1
  fur: [0.50, 0.50, 1.00, 1.00],
  ear: [0.50, 0.00, 1.00, 0.50],
  tail: [0.00, 0.25, 0.25, 0.50],
  foot: [0.25, 0.25, 0.50, 0.50],
  skin: [0.00, 0.00, 0.25, 0.25],
};

export function batTexture() {
  const S = 512;
  const [c, ctx] = makeCanvas(S, S);
  ctx.clearRect(0, 0, S, S);

  // paint one cell in 0..1 local coords. v runs up the rect but canvases
  // run down and the upload flips rows, so local y = 0 is the rect's v1
  // edge: the wing's leading edge, the ear's tip, the spine of the body.
  const cell = (rect, draw) => {
    const [u0, v0, u1, v1] = rect;
    const x = u0 * S, y = (1 - v1) * S, w = (u1 - u0) * S, h = (v1 - v0) * S;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.translate(x, y);
    ctx.scale(w, h);
    draw(w);
    ctx.restore();
  };

  // ---------------------------------------------------------- the membrane
  // Shoulder → tip along u, leading edge along the top. The darker still
  // lines are the arm and the fingers the membrane stretches between.
  cell(BAT_UV.wing, () => {
    const tips = [[0.985, 0.34], [0.76, 0.64], [0.52, 0.82], [0.30, 0.90]];
    const path = new Path2D();
    path.moveTo(0, 0.12);
    path.quadraticCurveTo(0.28, -0.02, 0.60, 0.045);          // the arm
    path.quadraticCurveTo(0.85, 0.10, tips[0][0], tips[0][1]); // the hand, to the tip
    let prev = tips[0];
    for (let i = 1; i < tips.length; i++) {
      const tp = tips[i];
      // scallop: the membrane bows toward the leading edge between fingers
      path.quadraticCurveTo(
        (prev[0] + tp[0]) / 2 - 0.02,
        (prev[1] + tp[1]) / 2 - 0.15,
        tp[0], tp[1]
      );
      prev = tp;
    }
    path.quadraticCurveTo(0.16, 0.97, 0, 0.985); // home to the ankle
    path.closePath();

    // membrane: near-black warm brown, faintly lighter mid-panel where dusk
    // light would leak through the skin
    const mg = ctx.createRadialGradient(0.42, 0.5, 0.06, 0.42, 0.5, 0.85);
    mg.addColorStop(0, '#2e241c');
    mg.addColorStop(0.5, '#241c16');
    mg.addColorStop(1, '#191310');
    ctx.fillStyle = mg;
    ctx.fill(path);

    ctx.save();
    ctx.clip(path);
    // the arm bone along the leading edge, elbow at mid-span
    ctx.strokeStyle = 'rgba(12,9,7,0.9)';
    ctx.lineWidth = 0.05;
    ctx.beginPath();
    ctx.moveTo(0, 0.14);
    ctx.quadraticCurveTo(0.30, 0.035, 0.60, 0.075);
    ctx.stroke();
    // fingers fanning from the wrist to each membrane point
    ctx.lineWidth = 0.022;
    for (const [tx, ty] of tips) {
      ctx.beginPath();
      ctx.moveTo(0.60, 0.075);
      ctx.quadraticCurveTo(0.60 + (tx - 0.60) * 0.5, ty * 0.55, tx, ty);
      ctx.stroke();
    }
    // the fine veining the membrane is webbed with, fanning off the fingers
    ctx.strokeStyle = 'rgba(10,7,6,0.32)';
    ctx.lineWidth = 0.006;
    for (let i = 0; i < 26; i++) {
      const s = 0.18 + (i / 25) * 0.78;
      const t = 0.10 + ((i * 7) % 11) / 11 * 0.5;
      ctx.beginPath();
      ctx.moveTo(s, t);
      ctx.quadraticCurveTo(s + 0.06, t + 0.16, s - 0.02, t + 0.34);
      ctx.stroke();
    }
    // a soft sheen between the outer fingers, the backlit patch
    const sheen = ctx.createRadialGradient(0.62, 0.42, 0, 0.62, 0.42, 0.30);
    sheen.addColorStop(0, 'rgba(112,86,62,0.20)');
    sheen.addColorStop(1, 'rgba(112,86,62,0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, 1, 1);
    ctx.restore();

    // crisp dark rim, so the wrapped wing keeps a clean edge up close
    ctx.strokeStyle = 'rgba(14,10,8,0.85)';
    ctx.lineWidth = 0.012;
    ctx.stroke(path);

    // the thumb: a claw hooked up off the wrist, the one a folded wing shows
    ctx.fillStyle = '#241b15';
    ctx.beginPath();
    ctx.moveTo(0.575, 0.075);
    ctx.quadraticCurveTo(0.60, 0.012, 0.655, 0.004);
    ctx.quadraticCurveTo(0.625, 0.045, 0.615, 0.082);
    ctx.closePath();
    ctx.fill();
  });

  // --------------------------------------------------------------- the fur
  // u runs tail (0) → nose (1), v runs belly (0) → spine (1), so this cell
  // is the body unrolled: the top edge is the ridge of the back and the
  // bottom edge the line of the belly. The head end goes to bare skin.
  cell(BAT_UV.fur, (px) => {
    const g = ctx.createLinearGradient(0, 0, 0, 1);
    g.addColorStop(0, '#443327');   // the spine, catching what light is left
    g.addColorStop(0.42, '#2e2219');
    g.addColorStop(0.78, '#241a14');
    g.addColorStop(1, '#1f1711');   // the belly, in its own shadow
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1, 1);

    const rand = mulberry32(4409);
    // fur: short strokes lying backward down the body, pale tips on the back
    ctx.lineCap = 'round';
    for (let i = 0; i < 900; i++) {
      const x = rand() * 0.80, y = rand();
      const len = 0.02 + rand() * 0.045;
      const lift = 1 - Math.abs(y - 0.5) * 1.4; // the back and flanks catch it
      ctx.strokeStyle = rand() < 0.42 + lift * 0.2
        ? `rgba(126,102,78,${0.05 + rand() * 0.13})`
        : `rgba(18,13,10,${0.06 + rand() * 0.16})`;
      ctx.lineWidth = 0.004 + rand() * 0.005;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x - len * 0.5, y + (rand() - 0.5) * 0.03, x - len, y + (rand() - 0.5) * 0.05);
      ctx.stroke();
    }
    // the collar many bats wear: a paler ruff where the neck meets the back
    const ruff = ctx.createLinearGradient(0.60, 0, 0.72, 0);
    ruff.addColorStop(0, 'rgba(150,120,90,0)');
    ruff.addColorStop(0.5, 'rgba(150,120,90,0.16)');
    ruff.addColorStop(1, 'rgba(150,120,90,0)');
    ctx.fillStyle = ruff;
    ctx.fillRect(0.58, 0, 0.16, 0.7);

    // the head: fur gives way to bare skin, grayer and smoother
    const skin = ctx.createLinearGradient(0.72, 0, 0.86, 0);
    skin.addColorStop(0, 'rgba(50,40,34,0)');
    skin.addColorStop(1, 'rgba(50,40,34,0.85)');
    ctx.fillStyle = skin;
    ctx.fillRect(0.72, 0, 0.28, 1);
    ctx.fillStyle = 'rgba(44,35,30,0.9)';
    ctx.fillRect(0.86, 0, 0.14, 1);

    // the eye: one dot, but v mirrors around the ring, so it lands on both
    // cheeks. Beady and set high, the way a bat's is.
    for (const s of [1, -1]) {
      const ey = 0.5 + s * 0.15;
      ctx.fillStyle = '#0b0908';
      ctx.beginPath();
      ctx.ellipse(0.797, ey, 0.020, 0.026, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(214,178,120,0.55)'; // the catchlight off the afterglow
      ctx.beginPath();
      ctx.ellipse(0.791, ey - s * 0.008, 0.007, 0.008, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // the muzzle: a dark lip line and the nostril leaf at the tip
    ctx.strokeStyle = 'rgba(16,12,10,0.75)';
    ctx.lineWidth = 0.012;
    ctx.beginPath();
    ctx.moveTo(0.855, 0.86);
    ctx.quadraticCurveTo(0.915, 0.90, 0.965, 0.84);
    ctx.stroke();
    ctx.fillStyle = 'rgba(20,15,13,0.8)';
    for (const s of [1, -1]) {
      ctx.beginPath();
      ctx.ellipse(0.955, 0.5 + s * 0.06, 0.010, 0.012, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // pores and grain across the bare skin, so the face is not a flat wash
    for (let i = 0; i < 260; i++) {
      const x = 0.74 + rand() * 0.26, y = rand();
      ctx.fillStyle = rand() < 0.5 ? 'rgba(96,80,68,0.10)' : 'rgba(14,10,9,0.14)';
      ctx.beginPath();
      ctx.arc(x, y, 0.004 + rand() * 0.006, 0, Math.PI * 2);
      ctx.fill();
    }
    void px;
  });

  // --------------------------------------------------------------- the ear
  // Tip at the top, base along the bottom, with the tragus — the spear of
  // skin standing in the ear's mouth — carved in on the inner side.
  cell(BAT_UV.ear, () => {
    const leaf = new Path2D();
    leaf.moveTo(0.50, 0.045);                          // the tip
    leaf.quadraticCurveTo(0.86, 0.30, 0.88, 0.72);     // the outer edge, bowed
    leaf.quadraticCurveTo(0.88, 0.92, 0.72, 0.965);
    leaf.lineTo(0.20, 0.965);                          // the base
    leaf.quadraticCurveTo(0.13, 0.72, 0.20, 0.44);     // the inner edge, hollowed
    leaf.quadraticCurveTo(0.30, 0.19, 0.50, 0.045);
    leaf.closePath();
    const tragus = new Path2D();                       // the inner spear
    tragus.moveTo(0.245, 0.44);
    tragus.quadraticCurveTo(0.31, 0.60, 0.30, 0.965);
    tragus.lineTo(0.15, 0.965);
    tragus.quadraticCurveTo(0.16, 0.62, 0.245, 0.44);
    tragus.closePath();

    const eg = ctx.createLinearGradient(0.1, 0, 0.9, 0);
    eg.addColorStop(0, '#3b2d23');
    eg.addColorStop(0.45, '#2a2019');
    eg.addColorStop(1, '#1d1610');
    ctx.fillStyle = eg;
    ctx.fill(leaf);

    ctx.save();
    ctx.clip(leaf);
    // the concha: the cupped inner surface, paler, ridged across
    const cup = ctx.createRadialGradient(0.44, 0.62, 0.04, 0.44, 0.62, 0.46);
    cup.addColorStop(0, 'rgba(128,102,78,0.30)');
    cup.addColorStop(1, 'rgba(128,102,78,0)');
    ctx.fillStyle = cup;
    ctx.fillRect(0, 0, 1, 1);
    ctx.strokeStyle = 'rgba(18,13,10,0.34)';
    ctx.lineWidth = 0.017;
    for (let i = 0; i < 7; i++) {
      const y = 0.20 + i * 0.105;
      ctx.beginPath();
      ctx.moveTo(0.24 + (1 - y) * 0.16, y);
      ctx.quadraticCurveTo(0.55, y + 0.055, 0.84 - (1 - y) * 0.22, y);
      ctx.stroke();
    }
    ctx.restore();

    ctx.fillStyle = '#241b14';
    ctx.fill(tragus);
    ctx.strokeStyle = 'rgba(12,9,7,0.85)';
    ctx.lineWidth = 0.016;
    ctx.stroke(leaf);
    ctx.lineWidth = 0.010;
    ctx.stroke(tragus);
    // a fringe of fine hairs off the outer rim, the way an ear catches light
    ctx.strokeStyle = 'rgba(120,96,72,0.22)';
    ctx.lineWidth = 0.008;
    for (let i = 0; i < 12; i++) {
      const t = 0.12 + i * 0.068;
      const x = 0.5 + Math.sin(t * Math.PI) * 0.36, y = 0.05 + t * 0.9;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 0.05, y + 0.02);
      ctx.stroke();
    }
  });

  // ---------------------------------------------------------- the tail web
  // The uropatagium: the membrane slung between the legs, hips along the
  // top edge, ankles at the bottom, the tail bone running down the middle.
  cell(BAT_UV.tail, () => {
    const web = new Path2D();
    web.moveTo(0.02, 0.02);
    web.lineTo(0.98, 0.02);
    web.quadraticCurveTo(0.90, 0.55, 0.82, 0.93);
    web.quadraticCurveTo(0.50, 0.80, 0.18, 0.93);   // the trailing edge, slack
    web.quadraticCurveTo(0.10, 0.55, 0.02, 0.02);
    web.closePath();
    const wg = ctx.createLinearGradient(0, 0, 0, 1);
    wg.addColorStop(0, '#2b2119');
    wg.addColorStop(1, '#1a1410');
    ctx.fillStyle = wg;
    ctx.fill(web);
    ctx.save();
    ctx.clip(web);
    ctx.strokeStyle = 'rgba(12,9,7,0.55)';
    ctx.lineWidth = 0.05;
    ctx.beginPath();                                  // the tail itself
    ctx.moveTo(0.50, 0);
    ctx.quadraticCurveTo(0.50, 0.5, 0.50, 0.88);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(12,9,7,0.28)';
    ctx.lineWidth = 0.013;                            // the ribs it stretches on
    for (const k of [0.22, 0.34, 0.66, 0.78]) {
      ctx.beginPath();
      ctx.moveTo(0.5, 0.06);
      ctx.quadraticCurveTo(k, 0.5, k * 0.9 + 0.05, 0.9);
      ctx.stroke();
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(14,10,8,0.8)';
    ctx.lineWidth = 0.016;
    ctx.stroke(web);
  });

  // -------------------------------------------------------------- the foot
  // Claws at the top, ankle at the bottom: the hook a bat spends its day
  // hanging from. Five toes, splayed, each finished with a black hook.
  cell(BAT_UV.foot, () => {
    ctx.strokeStyle = '#2b2119';
    ctx.lineCap = 'round';
    ctx.lineWidth = 0.15;
    ctx.beginPath();                                  // the last of the shin
    ctx.moveTo(0.50, 0.99);
    ctx.lineTo(0.50, 0.74);
    ctx.stroke();
    const toes = [-0.40, -0.20, 0.0, 0.20, 0.40];
    for (const t of toes) {
      const tipx = 0.5 + t * 0.92, tipy = 0.22 + Math.abs(t) * 0.24;
      ctx.strokeStyle = '#332720';
      ctx.lineWidth = 0.085;
      ctx.beginPath();
      ctx.moveTo(0.5, 0.68);
      ctx.quadraticCurveTo(0.5 + t * 0.8, 0.46, tipx, tipy);
      ctx.stroke();
      // the claw: a black hook curling back on itself
      ctx.strokeStyle = '#0d0a08';
      ctx.lineWidth = 0.055;
      ctx.beginPath();
      ctx.moveTo(tipx, tipy);
      ctx.quadraticCurveTo(tipx + t * 0.26, tipy - 0.16, tipx + t * 0.06, tipy - 0.20);
      ctx.stroke();
    }
    // a little fur over the ankle so the leg does not end in a stump
    ctx.strokeStyle = 'rgba(120,96,72,0.20)';
    ctx.lineWidth = 0.02;
    for (let i = 0; i < 10; i++) {
      const y = 0.72 + i * 0.026;
      ctx.beginPath();
      ctx.moveTo(0.44, y);
      ctx.lineTo(0.56, y + 0.01);
      ctx.stroke();
    }
  });

  // -------------------------------------------------------------- the skin
  // A flat opaque swatch of bare forearm skin. The legs and the caps of the
  // body loft park their UVs in the middle of it.
  cell(BAT_UV.skin, () => {
    ctx.fillStyle = '#2a201a';
    ctx.fillRect(0, 0, 1, 1);
    const rand = mulberry32(881);
    for (let i = 0; i < 300; i++) {
      ctx.fillStyle = rand() < 0.5 ? 'rgba(104,84,66,0.12)' : 'rgba(16,12,10,0.16)';
      ctx.beginPath();
      ctx.arc(rand(), rand(), 0.008 + rand() * 0.02, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  const t = tex(c, { repeat: false });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return track(t);
}

// ---------------------------------------------------------------- soft glow dot
// Round radial glow for point sprites: firefly lanterns, the volcano's
// crater ember. White core so material/vertex colors do the tinting.
export function glowDotTexture() {
  const S = 64;
  const [c, ctx] = makeCanvas(S, S);
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.13)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  const t = tex(c, { repeat: false });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return track(t);
}

// ---------------------------------------------------------------- cloud puff sprite
function paintCloudTexture(seed = 71) {
  const S = 256;
  const rand = mulberry32(seed);
  const [c, ctx] = makeCanvas(S, S);
  ctx.clearRect(0, 0, S, S);
  const blobs = 12 + Math.floor(rand() * 8);
  for (let i = 0; i < blobs; i++) {
    const cx = S * 0.5 + (rand() - 0.5) * S * 0.55;
    const cy = S * 0.52 + (rand() - 0.5) * S * 0.26;
    const r = S * (0.10 + rand() * 0.15);
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    const warm = 244 + rand() * 11;
    g.addColorStop(0, `rgba(255,${warm},${warm - 8},${0.5 + rand() * 0.3})`);
    g.addColorStop(1, 'rgba(255,250,244,0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  }
  const t = tex(c, { repeat: false });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return track(t);
}

