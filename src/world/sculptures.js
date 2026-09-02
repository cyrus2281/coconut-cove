// The drowned stones: a small group of weathered carved figures on the deep
// floor down the drop-off, the island's quietest discovery. Somebody set them
// up long ago, the sea took the ground they stood on, and nothing announces
// them now: they loom out of the sea fog as silhouettes, faces turned up to
// the light, some standing, some leaning, one or two toppled and half-buried
// in the sand. Kin to the wreck's ribs, the walker's cairn and the cold
// hearth in the cave, they are a human trace, not a landmark.
//
// The carving is INVENTED and near-abstract on purpose (no living culture's
// iconography): a tapering slab of a body with two low arm-ridges curving
// down to cup a spiral cut into the belly, a waist groove, and an egg of a
// head tilted back, with a brow shelf over two hollow eyes and a slot of a
// mouth. Every figure is carved from the same recipe with its own numbers,
// then aged the way the reef ages everything (rockGeo in reef.js): grey
// limestone under patches of coralline pink crust, olive algae film pooled
// in every hollow, pale sand dusting the up-facing shoulders, and the sand
// drifted against the bases as a skirt baked into the same mesh.
//
// Placement draws only from subSeed('sculptures') and touches no other
// stream: the layout is drawn first (count, ring or line, every figure's
// numbers), then a site is found on the deep floor near, but clear of, the
// deep garden, inside the swim fence. The whole site is ONE mesh (every
// figure is unique geometry, so instancing buys nothing) plus two tiny
// instanced meshes for the sponges and anemones riding shoulders. Nothing
// here moves: no shadow trackers, no seeded runtime draws; the update only
// runs the submerged-eye cull the reef's buckets run (see bucketMeshes in
// reef.js), because a family outside reef.group must bring its own.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, Simplex2 } from '../core/rng.js';
import { subSeed, subSeedOf } from '../core/seed.js';
import { islandHeight, seabedHeight, shoreRadius, cayCenter } from './island.js';
import {
  uwAttach, UW_VERT_DECL, UW_WPOS_VERT, UW_FRAG_DECL, UW_CAUSTIC_FRAG,
} from './underwater.js';
import { reefGeometry, reefMaterial, SPONGE_TINTS, ANEM_TINTS } from './reef.js';

const sm = (x) => { x = x < 0 ? 0 : x > 1 ? 1 : x; return x * x * (3 - 2 * x); };
const lerp = THREE.MathUtils.lerp;
const clamp = THREE.MathUtils.clamp;
const gauss = (x) => Math.exp(-x * x);

// ------------------------------------------------------------------ census
// The first two draws of the stream decide how many figures and whether they
// stand in a ring or a line. They are split out so a bottle note (bottles.js)
// can count another island's stones off that island's seed without growing
// its reef: the site itself needs the deep garden, the census does not.
function census(r) {
  const n = 5 + Math.floor(r() * 5);
  return { n, ring: r() < 0.55 };
}
export function sculptureCensus(seed) {
  return census(mulberry32(subSeedOf(seed >>> 0, 'sculptures')));
}

// ------------------------------------------------------------------ loft
// A closed loft up +Y: `rings` rings of `segs` vertices (plus a duplicated
// seam vertex so the uv can run 0..1 without smearing), a pole vertex at each
// end. surf(k, th, out) places a ring vertex, axis(k, out) the ring's centre
// (the poles). Ring k never reaches 0 or 1, so no ring degenerates.
function loft(rings, segs, surf, axis) {
  const cols = segs + 1;
  const n = 2 + rings * cols;
  const pos = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  const o = new THREE.Vector3();
  axis(0, o); pos[0] = o.x; pos[1] = o.y; pos[2] = o.z; uv[0] = 0.5; uv[1] = 0;
  const top = n - 1;
  axis(1, o); pos[top * 3] = o.x; pos[top * 3 + 1] = o.y; pos[top * 3 + 2] = o.z;
  uv[top * 2] = 0.5; uv[top * 2 + 1] = 1;
  const kOf = new Float32Array(n), thOf = new Float32Array(n);
  kOf[top] = 1;
  for (let j = 0; j < rings; j++) {
    const k = (j + 0.5) / rings;
    for (let s = 0; s <= segs; s++) {
      const th = (s / segs) * Math.PI * 2;
      const i = 1 + j * cols + s;
      surf(k, th, o);
      pos[i * 3] = o.x; pos[i * 3 + 1] = o.y; pos[i * 3 + 2] = o.z;
      uv[i * 2] = s / segs; uv[i * 2 + 1] = k;
      kOf[i] = k; thOf[i] = th;
    }
  }
  const tris = segs * 2 + (rings - 1) * segs * 2;
  const idx = new (n > 65535 ? Uint32Array : Uint16Array)(tris * 3);
  let w = 0;
  const tri = (a, b, c) => { idx[w++] = a; idx[w++] = b; idx[w++] = c; };
  for (let s = 0; s < segs; s++) tri(0, 1 + s + 1, 1 + s);
  for (let j = 0; j < rings - 1; j++) {
    const a0 = 1 + j * cols, b0 = 1 + (j + 1) * cols;
    for (let s = 0; s < segs; s++) {
      tri(a0 + s, a0 + s + 1, b0 + s);
      tri(a0 + s + 1, b0 + s + 1, b0 + s);
    }
  }
  const l0 = 1 + (rings - 1) * cols;
  for (let s = 0; s < segs; s++) tri(l0 + s, l0 + s + 1, top);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.userData.loft = { rings, segs, kOf, thOf };
  smoothNormals(geo);
  // winding check: the middle ring's first vertex must shade outward
  const mid = 1 + Math.floor(rings / 2) * cols;
  const nr = geo.attributes.normal;
  axis(kOf[mid], o);
  const px = pos[mid * 3] - o.x, py = pos[mid * 3 + 1] - o.y, pz = pos[mid * 3 + 2] - o.z;
  if (nr.getX(mid) * px + nr.getY(mid) * py + nr.getZ(mid) * pz < 0) {
    for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
    smoothNormals(geo);
  }
  return geo;
}

// computeVertexNormals, then weld the seam pair's normals so the duplicated
// column shades as one vertex
function smoothNormals(geo) {
  geo.computeVertexNormals();
  const L = geo.userData.loft;
  if (!L) return;
  const nr = geo.attributes.normal;
  const cols = L.segs + 1;
  for (let j = 0; j < L.rings; j++) {
    const a = 1 + j * cols, b = a + L.segs;
    const x = nr.getX(a) + nr.getX(b), y = nr.getY(a) + nr.getY(b), z = nr.getZ(a) + nr.getZ(b);
    const il = 1 / (Math.hypot(x, y, z) || 1);
    nr.setXYZ(a, x * il, y * il, z * il);
    nr.setXYZ(b, x * il, y * il, z * il);
  }
}

// push every vertex along its smooth normal by disp(i, p, n) and reshade
function displace(geo, disp) {
  const p = geo.attributes.position, nr = geo.attributes.normal;
  const v = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    n.fromBufferAttribute(nr, i);
    const d = disp(i, v, n);
    p.setXYZ(i, v.x + n.x * d, v.y + n.y * d, v.z + n.z * d);
  }
  smoothNormals(geo);
}

// a rounded-square cross-section: |c|^(2/e) keeps the corners of a carved
// block where a plain ellipse would turn it on a lathe
const superE = (c, e) => Math.sign(c) * Math.pow(Math.abs(c), 2 / e);

// cheap 3D-ish fbm: two 2D slices folded by height and averaged (the reef
// folds one; on a tall slab a single fold reads as horizontal strata)
const n3 = (noise, x, y, z, oct = 3) => 0.5 * (
  noise.fbm(x + y * 0.71, z - y * 0.71, oct) + noise.fbm(z + y * 0.53 + 13.7, x - y * 0.61 - 5.3, oct));

// ------------------------------------------------------------------ carving
// Unit height, +Y up, the face toward +Z, the feet at the origin. The body
// runs 0..BODY_H, the head sits on the neck from HEAD_Y and tilts back. The
// cross-sections are rounded squares (superE), the FRONT of both flatter
// still: a carver works a face into a plane, and relief only reads on one.
const BODY_H = 0.74, HEAD_Y = 0.70, HEAD_H = 0.31;
const wK = (k) => 0.15 + 0.075 * sm((k - 0.1) / 0.72) - 0.135 * sm((k - 0.86) / 0.14);
const dK = (k) => 0.11 + 0.03 * sm((k - 0.15) / 0.6) - 0.055 * sm((k - 0.86) / 0.14);
const spineZ = (k) => 0.012 * Math.sin(Math.PI * k);
const BODY_E = 3.4, HEAD_E = 2.4, FACE_E = 5.0;
// the head as a rounded block: near-straight cheeks, a flat face, the crown
// domed and a touch wider than the jaw
const eggR = (k) => Math.pow(Math.max(Math.sin(Math.PI * k), 0), 0.42) * (0.88 + 0.2 * k);
const HEAD_RX = 0.145, HEAD_RZ_FRONT = 0.125, HEAD_RZ_BACK = 0.15;

// one figure's own numbers, all drawn from the caller's stream in a fixed order
export function figureSpec(rand) {
  return {
    tilt: 0.2 + rand() * 0.32,          // how far back the head looks up (rad)
    eyeR: 0.044 + rand() * 0.012,
    eyeDepth: 0.05 + rand() * 0.02,
    eyeX: 0.06 + rand() * 0.012,
    brow: 0.035 + rand() * 0.015,
    nose: rand() < 0.5 ? 0.012 + rand() * 0.006 : 0,
    mouth: 0.03 + rand() * 0.012,
    notch: rand() < 0.35,               // a v-cut in the crown
    arm: 0.04 + rand() * 0.015,
    spiral: 0.022 + rand() * 0.008,
    waist: rand() < 0.7 ? 0.014 + rand() * 0.006 : 0,
    weather: 0.7 + rand() * 0.7,        // how far gone the surface is
    chips: Array.from({ length: 1 + Math.floor(rand() * 2) }, () => ({
      th: rand() * Math.PI * 2, k: 0.55 + rand() * 0.45,
      r: 0.05 + rand() * 0.05, d: 0.025 + rand() * 0.03,
    })),
    ph: rand() * 50,
  };
}

// distance from (x, y) to a quadratic bezier, sampled (the arm ridges)
function bezDist(x, y, ax, ay, cx, cy, bx, by) {
  let best = Infinity;
  for (let i = 0; i <= 20; i++) {
    const t = i / 20, u = 1 - t;
    const px = u * u * ax + 2 * u * t * cx + t * t * bx;
    const py = u * u * ay + 2 * u * t * cy + t * t * by;
    const d = Math.hypot(px - x, py - y);
    if (d < best) best = d;
  }
  return best;
}

// The body: a tapering slab, shoulders at four fifths, the neck pinched in.
// Returns the geometry plus the carve depth per vertex (negative in grooves
// and hollows), which the paint later floods with algae.
function carveBody(spec, noise) {
  const geo = loft(72, 48,
    (k, th, o) => {
      const s = Math.sin(th);
      o.set(wK(k) * superE(Math.cos(th), BODY_E), k * BODY_H,
        dK(k) * superE(s, s > 0 ? FACE_E : BODY_E) + spineZ(k));
    },
    (k, o) => o.set(0, k * BODY_H, spineZ(k)));
  // the detail map wants square texels: the loft's u runs once round, v
  // once up, so remember how long each is (unit scale; paintStone finishes
  // the job once the figure has its metres)
  geo.userData.uvUnit = { u: 2 * Math.PI * (wK(0.5) + dK(0.5)) * 0.5, v: BODY_H };
  const carve = new Float32Array(geo.attributes.position.count);
  displace(geo, (i, p, n) => {
    const k = p.y / BODY_H;
    const fw = sm((p.z - spineZ(k)) / (dK(k) * 0.6)); // 1 on the face of the slab
    let c = 0;
    // arm ridges: shoulder to belly, the hands cupping the spiral
    const armL = bezDist(p.x, p.y, -0.175, 0.60, -0.21, 0.42, -0.085, 0.36);
    const armR = bezDist(p.x, p.y, 0.175, 0.60, 0.21, 0.42, 0.085, 0.36);
    const arm = 1 - sm(Math.min(armL, armR) / 0.05);
    c += spec.arm * arm * fw * sm((k - 0.38) / 0.05) * sm((0.9 - k) / 0.05);
    // the spiral cut into the belly, two and a half turns out from the navel
    {
      const dx = p.x, dy = p.y - 0.275;
      const rr = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx) + Math.PI; // 0..2π
      let g = 0;
      for (let m = 0; m < 3; m++) {
        const rs = 0.014 + 0.03 * (ang / (Math.PI * 2) + m);
        if (rs > 0.088) break;
        g = Math.max(g, 1 - sm((Math.abs(rr - rs) - 0.004) / 0.011));
      }
      c -= spec.spiral * g * fw;
    }
    // the belt groove, right round, under the belly
    if (spec.waist) c -= spec.waist * gauss((k - 0.22) / 0.02);
    carve[i] = c;
    return c + weather(spec, noise, p, n, k);
  });
  return { geo, carve };
}

// The head, in its own frame (bottom pole at the origin, face +Z), carved
// before it is tilted back onto the neck.
function carveHead(spec, noise) {
  const geo = loft(40, 44,
    (k, th, o) => {
      const e = eggR(k);
      const s = Math.sin(th);
      o.set(HEAD_RX * e * superE(Math.cos(th), HEAD_E), k * HEAD_H,
        (s > 0 ? HEAD_RZ_FRONT * superE(s, FACE_E) : HEAD_RZ_BACK * superE(s, HEAD_E)) * e);
    },
    (k, o) => o.set(0, k * HEAD_H, 0));
  geo.userData.uvUnit = { u: 2 * Math.PI * (HEAD_RX + HEAD_RZ_BACK) * 0.5, v: HEAD_H };
  const carve = new Float32Array(geo.attributes.position.count);
  const yBrow = 0.63 * HEAD_H, yEye = 0.50 * HEAD_H, yMouth = 0.26 * HEAD_H;
  displace(geo, (i, p, n) => {
    const k = p.y / HEAD_H;
    const fw = sm(p.z / (HEAD_RZ_FRONT * 0.5));
    let c = 0;
    // the brow: a shelf across the face
    c += spec.brow * gauss((p.y - yBrow) / 0.014) * (1 - sm((Math.abs(p.x) - 0.105) / 0.035)) * fw;
    // two hollow eyes under it: sockets with a rim, not dimples
    const eL = Math.hypot(p.x + spec.eyeX, p.y - yEye), eR = Math.hypot(p.x - spec.eyeX, p.y - yEye);
    const bowl = (d) => 1 - sm((d - spec.eyeR * 0.35) / (spec.eyeR * 0.85));
    c -= spec.eyeDepth * (bowl(eL) + bowl(eR)) * fw;
    // a faint nose ridge on some
    if (spec.nose) c += spec.nose * gauss(p.x / 0.014) * sm((p.y - 0.32 * HEAD_H) / 0.03) * sm((yBrow - 0.01 - p.y) / 0.03) * fw;
    // the mouth: one slot
    c -= spec.mouth * gauss((p.y - yMouth) / 0.011) * gauss(p.x / 0.055) * fw;
    // the crown notch
    if (spec.notch) c -= 0.03 * gauss(p.x / 0.03) * sm((k - 0.88) / 0.08);
    carve[i] = c;
    return c + weather(spec, noise, p, n, 0.7 + k * 0.3);
  });
  // tilt back to look up, then seat on the neck
  geo.applyMatrix4(new THREE.Matrix4().makeRotationX(-spec.tilt));
  geo.translate(0, HEAD_Y, -0.012);
  return { geo, carve };
}

// The sea's work: a slow warp of the whole surface and a chip or two knocked
// off the shoulders. Local, unit scale. Pitting is deliberately NOT here: a
// millimetre of high-frequency displacement tilts the normals into streaky
// shading that shouts over the carving, so pits live in the paint and in the
// detail normal map instead.
function weather(spec, noise, p, n, k) {
  const ph = spec.ph;
  const lump = n3(noise, p.x * 2.5 + ph, p.y * 2.5, p.z * 2.5, 2) * 0.005;
  let chip = 0;
  for (const ch of spec.chips) {
    // a dent aimed at (th, k) on the body's surface, read as an angle round
    // the spine and a height
    const a = Math.atan2(p.z, p.x);
    let da = Math.abs(a - ch.th); if (da > Math.PI) da = Math.PI * 2 - da;
    const dk = (k - ch.k) * 0.6;
    const d = Math.hypot(da * 0.11, dk);
    chip -= ch.d * gauss(d / ch.r);
  }
  return lump * spec.weather + chip;
}

// ------------------------------------------------------------------ paint
// Vertex colours in WORLD space, after the figure has been set down, because
// the sea dusts whatever faces up now, toppled or standing. `carve` is the
// local carve depth per vertex; hollows flood with algae and read as shadow.
const _c = new THREE.Vector3(), _n = new THREE.Vector3();
const DETAIL_TILE = 0.7; // metres per repeat of the pitted-stone normal map
function paintStone(geo, carve, noise, ph, scale) {
  const p = geo.attributes.position, nr = geo.attributes.normal;
  const cnt = p.count;
  // square the detail texels: whole repeats round (so the seam column
  // wraps clean) and metres up
  const uvu = geo.userData.uvUnit;
  if (uvu) {
    const uv = geo.attributes.uv;
    const ru = Math.max(Math.round(uvu.u * scale / DETAIL_TILE), 1), rv = uvu.v * scale / DETAIL_TILE;
    for (let i = 0; i < cnt; i++) uv.setXY(i, uv.getX(i) * ru, uv.getY(i) * rv);
    delete geo.userData.uvUnit;
  }
  const col = new Float32Array(cnt * 3);
  for (let i = 0; i < cnt; i++) {
    _c.fromBufferAttribute(p, i);
    _n.fromBufferAttribute(nr, i);
    const x = _c.x / scale, y = _c.y / scale, z = _c.z / scale; // metres → a stone's own scale
    const cv = carve ? carve[i] : 0;
    const grain = n3(noise, x * 3 + ph, y * 3, z * 3, 2);
    const crust = n3(noise, x * 1.9 + ph * 2, y * 1.6, z * 1.9, 3) - Math.max(-cv, 0) * 9;
    let r = 0.33 + grain * 0.02, g = 0.32 + grain * 0.018, b = 0.29 + grain * 0.016;
    if (crust > 0.28) {                   // coralline pink crust, in patches
      const k = sm((crust - 0.28) / 0.14) * 0.6;
      r = lerp(r, 0.44, k); g = lerp(g, 0.26, k); b = lerp(b, 0.31, k);
    }
    // olive algae film: pooled in every carved hollow, and in the shade
    const hollow = clamp(-cv / 0.02, 0, 1);
    const film = Math.max(hollow * 0.92, crust < -0.30 ? sm((-crust - 0.30) / 0.14) * 0.5 : 0);
    r = lerp(r, 0.11, film); g = lerp(g, 0.20, film); b = lerp(b, 0.09, film);
    // pale sand dust settles on whatever really faces up, and the raised
    // work (brow, arms, nose) is scoured pale where everything else has
    // gone dark: relief reads by its edges, which is how a carving survives
    const dust = clamp((_n.y - 0.7) * 1.8, 0, 0.4) * (1 - hollow);
    const ridge = clamp(cv / 0.02, 0, 1) * 0.22;
    r = lerp(r, 0.58, Math.max(dust, ridge)); g = lerp(g, 0.53, Math.max(dust, ridge)); b = lerp(b, 0.42, Math.max(dust, ridge));
    // borings and pits: sparse dark specks (colour only, see weather())
    const speck = Math.pow(Math.max(-n3(noise, x * 17 - ph, y * 17, z * 17, 2), 0), 2) * 0.35;
    // hollows read as shadow, tops catch the light
    const shade = (0.8 + 0.2 * clamp(_n.y + 0.5, 0, 1)) * Math.max(1 + cv * 14, 0.42) * (1 - speck);
    col[i * 3] = r * shade; col[i * 3 + 1] = g * shade; col[i * 3 + 2] = b * shade;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

// Sand drifted against a base: a low mound following the DRAWN seabed, its
// outer rim tucked a hair under the terrain so the seam never shows, pushed
// to the lee of the current. The skirts are drawn with the TERRAIN's own
// material (the cave hangs its shell with the same trick): world-xz uvs on
// the terrain's 5.2m sand tile, and the shader does the rest, wet gloss,
// glitter, biome, absorption, so a mound is seabed in every respect but its
// shape. ra runs along `dir`, rb across it.
const SAND_TILE = 5.2;
function sandSkirt(cx, cz, dir, ra, rb, hMax, lee, noise, ground) {
  const RINGS = 5, SEGS = 36;
  const n = 1 + RINGS * SEGS;
  const pos = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  const dx = dir.x, dz = dir.y;
  const at = (i, u, th) => {
    // the mound's crest slides toward the lee
    const ox = lee.x * ra * 0.28 * (1 - u), oz = lee.y * ra * 0.28 * (1 - u);
    const lx = Math.cos(th) * ra * u, lz = Math.sin(th) * rb * u;
    const x = cx + lx * dx - lz * dz + ox, z = cz + lx * dz + lz * dx + oz;
    const ripple = 1 + 0.35 * noise.fbm(x * 1.7, z * 1.7, 2);
    const mound = hMax * Math.pow(1 - u, 1.6) * ripple;
    const y = ground(x, z) + mound - 0.03 * sm((u - 0.7) / 0.3);
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    uv[i * 2] = x / SAND_TILE; uv[i * 2 + 1] = z / SAND_TILE;
  };
  at(0, 0, 0);
  for (let r = 1; r <= RINGS; r++) {
    for (let s = 0; s < SEGS; s++) at(1 + (r - 1) * SEGS + s, r / RINGS, (s / SEGS) * Math.PI * 2);
  }
  const idx = new Uint16Array((SEGS + (RINGS - 1) * SEGS * 2) * 3);
  let w = 0;
  const tri = (a, b, c) => { idx[w++] = a; idx[w++] = b; idx[w++] = c; };
  for (let s = 0; s < SEGS; s++) tri(0, 1 + ((s + 1) % SEGS), 1 + s);
  for (let r = 0; r < RINGS - 1; r++) {
    const a0 = 1 + r * SEGS, b0 = 1 + (r + 1) * SEGS;
    for (let s = 0; s < SEGS; s++) {
      const s1 = (s + 1) % SEGS;
      tri(a0 + s, b0 + s1, b0 + s);
      tri(a0 + s, a0 + s1, b0 + s1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  // the fan must face up whichever way the terrain leans
  if (geo.attributes.normal.getY(0) < 0) {
    for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
    geo.computeVertexNormals();
  }
  return geo;
}

// ------------------------------------------------------------------ material
// Fine pitted limestone, tiled small for the close look: random solution
// pits with a few hairline cracks, painted once per session (the reef paints
// its brain-coral stipple the same way) and marked shared so the disposal
// sweeps leave it for the next island.
let _stoneNormal = null;
function stoneDetailNormal() {
  if (_stoneNormal) return _stoneNormal;
  const S = 128;
  const rand = mulberry32(2281 * 7);
  const field = new Float32Array(S * S).fill(0.5);
  for (let i = 0; i < 420; i++) {
    const x = rand() * S, y = rand() * S, r = 1.2 + rand() * 3.2, d = 0.25 + rand() * 0.45;
    const ri = Math.ceil(r);
    for (let dy = -ri; dy <= ri; dy++) {
      for (let dx = -ri; dx <= ri; dx++) {
        const q = Math.hypot(dx, dy) / r;
        if (q > 1) continue;
        const xi = (Math.round(x) + dx + S) % S, yi = (Math.round(y) + dy + S) % S;
        field[yi * S + xi] -= d * (1 - q * q);
      }
    }
  }
  for (let i = 0; i < 14; i++) { // hairline cracks wandering down
    let x = rand() * S, y = rand() * S;
    for (let s = 0; s < 40; s++) {
      x += (rand() - 0.5) * 3; y += 1 + rand() * 2;
      const xi = (Math.round(x) + S) % S, yi = (Math.round(y) + S) % S;
      field[yi * S + xi] -= 0.35;
    }
  }
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S);
  const d = img.data;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const xm = (x - 1 + S) % S, xp = (x + 1) % S, ym = (y - 1 + S) % S, yp = (y + 1) % S;
      const gx = (field[y * S + xp] - field[y * S + xm]) * 2.2;
      const gy = (field[yp * S + x] - field[ym * S + x]) * 2.2;
      const inv = 1 / Math.sqrt(gx * gx + gy * gy + 1);
      const i = (y * S + x) * 4;
      d[i] = (-gx * inv * 0.5 + 0.5) * 255;
      d[i + 1] = (-gy * inv * 0.5 + 0.5) * 255;
      d[i + 2] = inv * 255;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.userData.shared = true;
  _stoneNormal = t;
  return t;
}

// Vertex-coloured stone under the sea: the reef's caustic treatment, plus
// half of the terrain's depth-absorption tint, enough for the stone to read
// as drowned beside the seabed (which takes all of it) without muddying the
// crust the way the full tint would.
export function sculptureMaterial() {
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.93, metalness: 0,
    normalMap: stoneDetailNormal(), normalScale: new THREE.Vector2(0.24, 0.24),
  });
  mat.onBeforeCompile = (shader) => {
    uwAttach(shader);
    shader.vertexShader = UW_VERT_DECL + shader.vertexShader
      .replace('#include <project_vertex>', `#include <project_vertex>
        ${UW_WPOS_VERT}`);
    shader.fragmentShader = UW_FRAG_DECL + shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float uwDeep = max(uTide - vWPos.y, 0.0);
          diffuseColor.rgb *= pow(vec3(0.66, 0.80, 0.84), vec3(min(uwDeep * 0.55, 4.0) * 0.5));
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        ${UW_CAUSTIC_FRAG}`);
  };
  mat.customProgramCacheKey = () => 'uw-sculpture';
  return mat;
}

// ------------------------------------------------------------------ figures
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(),
  _v = new THREE.Vector3(), _s = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);

// A whole figure carved and painted in its local frame, standing at the
// origin, `height` metres tall: what the /components bench shows. Nothing
// here draws from a seeded world stream; the caller's `rand` is its own.
export function figureMesh(rand, { height = 2.4, headless = false, noise = null } = {}) {
  noise = noise || new Simplex2((rand() * 0xffffffff) >>> 0);
  const spec = figureSpec(rand);
  const parts = [];
  const body = carveBody(spec, noise);
  parts.push(body);
  if (!headless) parts.push(carveHead(spec, noise));
  const geos = parts.map(({ geo, carve }) => {
    geo.scale(height, height, height);
    return paintStone(geo, carve, noise, spec.ph, height);
  });
  const geo = geos.length > 1 ? mergeGeometries(geos) : geos[0];
  for (const g of geos) if (g !== geo) g.dispose();
  const mesh = new THREE.Mesh(geo, sculptureMaterial());
  mesh.name = 'sculpture';
  return mesh;
}

// ------------------------------------------------------------------ the site
// `terrainMat` is the terrain's own material, lent for the sand skirts (see
// sandSkirt); main.js hands it over the way it hands it to the cave. Without
// one the skirts fall back to the stone's material.
export function buildSculptures(reef, terrainMat = null) {
  const group = new THREE.Group();
  group.name = 'sculptures';
  const rand = mulberry32(subSeed('sculptures'));
  const noise = new Simplex2(subSeed('sculptures'));

  // ---- the layout, in the site's own frame (x east, z south, metres) ----
  const { n, ring } = census(rand);
  const figs = [];
  if (ring) {
    // one elder in the middle, the rest round it, every face turned inward
    const RR = 3.4 + rand() * 1.6;
    figs.push({ lx: 0, lz: 0, h: 2.7 + rand() * 0.5, yaw: rand() * Math.PI * 2, center: true });
    const a0 = rand() * Math.PI * 2;
    for (let i = 0; i < n - 1; i++) {
      const a = a0 + ((i + (rand() - 0.5) * 0.45) / (n - 1)) * Math.PI * 2;
      const r = RR * (0.86 + rand() * 0.28);
      const lx = Math.cos(a) * r, lz = Math.sin(a) * r;
      figs.push({
        lx, lz, h: 1.6 + rand() * 1.0,
        yaw: Math.atan2(-lx, -lz) + (rand() - 0.5) * 0.4,
        out: [Math.cos(a), Math.sin(a)],
      });
    }
    figs.r = RR * 1.14 + 1.6;
  } else {
    // a procession along the contour, the tallest leading, all facing the way
    // they walk; the line wanders a little the way a path does
    const spacing = 2.3 + rand() * 0.7;
    const ph = rand() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const s = (i - (n - 1) / 2) * spacing;
      const lat = Math.sin(s * 0.33 + ph) * 1.1;
      figs.push({
        s, lat, hdJit: (rand() - 0.5) * 0.3,
        h: lerp(1.6, 2.7, Math.pow(i / (n - 1), 0.8)) + (rand() - 0.5) * 0.3,
        center: i === n - 1,
      });
    }
    figs.r = ((n - 1) * spacing) / 2 + 1.8;
    figs.hd = 0; // the heading is set against the site's own bearing below
  }
  // states: one or two toppled (never the elder), two leaning, the rest
  // standing; maybe one of the standers has lost its head
  const others = figs.map((_, i) => i).filter((i) => !figs[i].center);
  const pickOut = () => others.splice(Math.floor(rand() * others.length), 1)[0];
  const nTop = 1 + (rand() < 0.45 && n > 5 ? 1 : 0);
  for (let i = 0; i < nTop; i++) figs[pickOut()].state = 'toppled';
  for (let i = 0; i < 2 && others.length; i++) figs[pickOut()].state = 'leaning';
  for (const f of figs) f.state ??= 'standing';
  const headlessAt = rand() < 0.6 && others.length ? pickOut() : -1;
  for (let i = 0; i < figs.length; i++) {
    const f = figs[i];
    f.headless = i === headlessAt;
    f.spec = figureSpec(rand);
    f.lean = f.state === 'leaning' ? 0.18 + rand() * 0.24 : (rand() - 0.5) * 0.10;
    f.leanDir = rand() * Math.PI * 2;
    f.sink = f.state === 'leaning' ? 0.16 + rand() * 0.12 : 0.10 + rand() * 0.10;
    f.fall = rand();       // how the toppled one fell
    f.roll = rand();       // ...and which way its face ended up
    f.rider = rand();      // a sponge on the shoulder?
    f.riderSide = rand() < 0.5 ? -1 : 1;
    f.riderS = 0.42 + rand() * 0.3;
    f.riderTint = Math.floor(rand() * 8);
    f.headDir = rand() * Math.PI * 2;
    f.headDist = 0.9 + rand() * 0.7;
    f.headRoll = 0.5 + rand() * 0.8;
  }
  const lee = rand() * Math.PI * 2; // the current: sand piles on this side
  const wantAnem = rand();

  // ---- the site: the deep floor, near but clear of the deep garden ----
  // Centred 61-66m out (10-12m of water, down the fall but every figure
  // inside the swim fence), clear of the deep garden by a swim's width so the
  // kelp forest and the stones read as two finds, and off the cay's slope.
  const deep = reef && reef.deep;
  const cay = cayCenter();
  const R = figs.r;
  let site = null;
  for (let i = 0; i < 160 && !site; i++) {
    const az = rand() * Math.PI * 2;
    const d = 61 + rand() * 5;
    const rr = shoreRadius(az) + d;
    const x = Math.cos(az) * rr, z = Math.sin(az) * rr;
    const h = islandHeight(x, z);
    if (h > -9.5 || h < -13.2) continue;
    if (deep && Math.hypot(x - deep.x, z - deep.z) < deep.r + R + 8) continue;
    if (Math.hypot(x - cay.x, z - cay.z) < 46) continue;
    site = { x, z, r: R, h, az, d, n, ring };
  }
  if (!site) {
    // every bearing failed: the slope opposite the deep garden (or the cay)
    const from = deep || cay;
    const az = Math.atan2(from.z, from.x) + Math.PI;
    const rr = shoreRadius(az) + 63;
    const x = Math.cos(az) * rr, z = Math.sin(az) * rr;
    site = { x, z, r: R, h: islandHeight(x, z), az, d: 63, n, ring };
  }
  // the line walks the depth contour, so no end of it runs off the fence
  if (!ring) figs.hd = site.az + Math.PI / 2 + (rand() - 0.5) * 0.9;
  const leeV = new THREE.Vector2(Math.cos(lee), Math.sin(lee));

  // ---- set every figure down ----
  const geos = [], skirts = [];
  const figures = [];
  const riders = { sponge: [], anemone: [] };
  const hd = figs.hd;
  for (const f of figs) {
    // where it stands
    let lx, lz, yaw;
    if (ring) {
      lx = f.lx; lz = f.lz; yaw = f.yaw;
    } else {
      const hx = Math.cos(hd), hz = Math.sin(hd);
      lx = hx * f.s - hz * f.lat; lz = hz * f.s + hx * f.lat;
      yaw = Math.atan2(hx, hz) + f.hdJit;
      f.out = [-hz, hx];
    }
    const x = site.x + lx, z = site.z + lz;
    const H = f.h;
    const body = carveBody(f.spec, noise);
    const head = f.headless ? null : carveHead(f.spec, noise);
    const parts = head ? [body, head] : [body];

    if (f.state === 'toppled') {
      // fell over: mostly outward (a ring) or sideways (a line), and lies
      // along the seabed's own slope, sunk half its thickness into the sand
      let ax = f.out[0], az = f.out[1];
      if (ring) {
        const rot = (f.fall - 0.5) * 1.4;
        const c = Math.cos(rot), s = Math.sin(rot);
        ax = f.out[0] * c - f.out[1] * s; az = f.out[0] * s + f.out[1] * c;
      } else if (f.fall < 0.5) { ax = -ax; az = -az; }
      const y0 = seabedHeight(x, z), y1 = seabedHeight(x + ax * H, z + az * H);
      const dir3 = new THREE.Vector3(ax * H, y1 - y0, az * H).normalize();
      // the face ends up looking up (it fell on its back) or half on its side
      const roll = f.roll < 0.6 ? (f.roll - 0.3) * 0.5 : (f.roll < 0.8 ? 1 : -1) * (0.7 + f.roll);
      yaw = Math.atan2(-ax, -az) + roll;
      _q.setFromAxisAngle(_up, yaw);
      _q2.setFromUnitVectors(_up, dir3);
      _q2.multiply(_q);
      const halfD = dK(0.45) * H;
      const sink = halfD * 0.9;
      _m.compose(_v.set(x, y0 + halfD - sink, z), _q2, _s.setScalar(H));
      for (const p of parts) p.geo.applyMatrix4(_m);
      skirts.push(sandSkirt(x + ax * H * 0.5, z + az * H * 0.5, new THREE.Vector2(ax, az),
        H * 0.66, H * 0.34, 0.14, leeV, noise, seabedHeight));
      figures.push({ x, z, y: y0, h: H, state: f.state, yaw, headless: f.headless, dir: [ax, az] });
      // an anemone on the flank that faces up
      if (wantAnem > 0.25) {
        // local +Z (the face) or -Z is up after the roll; probe both
        const cand = [[0, 0.45 * BODY_H, dK(0.45) + 0.005], [0, 0.45 * BODY_H, -dK(0.45) - 0.005]];
        let best = null, bestY = -Infinity;
        for (const c of cand) {
          const pw = new THREE.Vector3(...c).applyMatrix4(_m);
          if (pw.y > bestY) { bestY = pw.y; best = pw; }
        }
        riders.anemone.push({ x: best.x, y: best.y - 0.01, z: best.z, s: 0.7 + f.rider * 0.4, tint: f.riderTint });
      }
    } else {
      // standing or leaning: feet sunk into the sand, the lean about a random
      // horizontal axis, plus a third of the slope so the stone reads as
      // having settled with the ground and not as pinned upright
      const y0 = seabedHeight(x, z);
      const e = 0.6;
      const gx = (islandHeight(x + e, z) - islandHeight(x - e, z)) / (2 * e);
      const gz = (islandHeight(x, z + e) - islandHeight(x, z - e)) / (2 * e);
      const slopeN = new THREE.Vector3(-gx, 1, -gz).normalize();
      _q.setFromAxisAngle(_up, yaw);
      const leanAxis = new THREE.Vector3(Math.cos(f.leanDir), 0, Math.sin(f.leanDir));
      _q2.setFromAxisAngle(leanAxis, f.lean);
      const qSlope = new THREE.Quaternion().setFromUnitVectors(_up, slopeN);
      qSlope.slerp(new THREE.Quaternion(), 0.65); // a third of the way to the slope
      _q2.multiply(qSlope).multiply(_q);
      _m.compose(_v.set(x, y0 - f.sink, z), _q2, _s.setScalar(H));
      for (const p of parts) p.geo.applyMatrix4(_m);
      const baseR = wK(0.02) * H;
      skirts.push(sandSkirt(x, z, new THREE.Vector2(1, 0), baseR * 2.6, baseR * 2.4,
        0.12 + f.sink * 0.9, leeV, noise, seabedHeight));
      figures.push({ x, z, y: y0, h: H, state: f.state, yaw, headless: f.headless });
      // a sponge riding a shoulder, now and then
      if (f.rider < 0.42 && riders.sponge.length < 4) {
        const sh = new THREE.Vector3(f.riderSide * 0.19, 0.60 * BODY_H + 0.02, 0.0).applyMatrix4(_m);
        const upW = new THREE.Vector3(0, 1, 0).applyQuaternion(_q2);
        riders.sponge.push({ x: sh.x, y: sh.y - 0.02, z: sh.z, up: upW, s: f.riderS, tint: f.riderTint });
      }
      // the lost head lies in the sand a stride away, half on its side
      if (f.headless) {
        const hx = x + Math.cos(f.headDir) * (baseR + f.headDist);
        const hz = z + Math.sin(f.headDir) * (baseR + f.headDist);
        const hh = carveHead(f.spec, noise);
        // undo the seating on the neck: back to the head's own frame
        hh.geo.translate(0, -HEAD_Y, 0.012);
        hh.geo.applyMatrix4(new THREE.Matrix4().makeRotationX(f.spec.tilt));
        const hy = seabedHeight(hx, hz);
        const lieDir = _v.set(Math.cos(f.headDir + 1.3), 0, Math.sin(f.headDir + 1.3)).normalize();
        const q = new THREE.Quaternion().setFromAxisAngle(_up, Math.atan2(-lieDir.x, -lieDir.z) + f.headRoll);
        const q2 = new THREE.Quaternion().setFromUnitVectors(_up, lieDir).multiply(q);
        const halfH = HEAD_RX * H;
        _m.compose(new THREE.Vector3(hx, hy + halfH - halfH * 0.8, hz), q2, _s.setScalar(H));
        hh.geo.applyMatrix4(_m);
        parts.push(hh);
        skirts.push(sandSkirt(hx + lieDir.x * HEAD_H * H * 0.5, hz + lieDir.z * HEAD_H * H * 0.5,
          new THREE.Vector2(lieDir.x, lieDir.z), HEAD_H * H * 0.75, halfH * 2.2, 0.07, leeV, noise, seabedHeight));
        figures.push({ x: hx, z: hz, y: hy, h: HEAD_H * H, state: 'head', yaw: 0 });
      }
    }
    for (const p of parts) geos.push(paintStone(p.geo, p.carve, noise, f.spec.ph, H));
  }

  const geo = mergeGeometries(geos);
  for (const g of geos) g.dispose();
  geo.computeBoundingSphere();
  const stone = new THREE.Mesh(geo, sculptureMaterial());
  stone.name = 'sculptures';
  stone.receiveShadow = false;
  stone.castShadow = false;
  group.add(stone);
  const meshes = [stone];
  // the drifts, in one mesh wearing the seabed's own material
  {
    const sg = mergeGeometries(skirts);
    for (const g of skirts) g.dispose();
    sg.computeBoundingSphere();
    const drift = new THREE.Mesh(sg, terrainMat || stone.material);
    drift.name = 'sculpture-sand';
    drift.receiveShadow = true;
    group.add(drift);
    meshes.push(drift);
  }

  // ---- the riders: the reef's own sponges and anemones, a few of each.
  // New materials, but the same program (same cache key), so nothing
  // recompiles; their instance beds are the reef's, one kind per draw.
  const col = new THREE.Color();
  const emit = (kind, list, tints) => {
    if (!list.length) return;
    const inst = new THREE.InstancedMesh(reefGeometry(kind), reefMaterial(kind), list.length);
    inst.name = 'sculpture-' + kind;
    list.forEach((r, i) => {
      _q.identity();
      if (r.up) _q.setFromUnitVectors(_up, r.up);
      _q2.setFromAxisAngle(_up, (r.tint * 0.87) % (Math.PI * 2));
      _q.multiply(_q2);
      _m.compose(_v.set(r.x, r.y, r.z), _q, _s.setScalar(r.s));
      inst.setMatrixAt(i, _m);
      const t = tints[r.tint % tints.length];
      inst.setColorAt(i, col.setRGB(t[0], t[1], t[2]));
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();
    inst.boundingSphere.radius += 1; // room for the underwater sway
    group.add(inst);
    meshes.push(inst);
  };
  emit('sponge', riders.sponge, SPONGE_TINTS);
  emit('anemone', riders.anemone, ANEM_TINTS);

  // the spheres the cull reads: world space, since nothing here has a
  // transform of its own
  const spheres = meshes.map((m) => {
    const s = m.isInstancedMesh ? m.boundingSphere : m.geometry.boundingSphere;
    return { m, cx: s.center.x, cz: s.center.z, r: s.radius };
  });

  // The same rule as the reef's buckets: under the surface the sea fog has
  // eaten everything past 90m, so the stones sleep out there; above it they
  // wake, because no fog vouches for a cull from the cliff tops.
  let cullT = 0, cullOn = false;
  function update(t, dt, player) {
    cullT -= dt;
    if (cullT > 0) return;
    cullT = 0.25;
    const sub = player.submerged;
    if (!sub && !cullOn) return;
    for (const s of spheres) {
      s.m.visible = !sub || Math.hypot(s.cx - player.pos.x, s.cz - player.pos.z) < 90 + s.r;
    }
    cullOn = sub;
  }

  return { group, update, site, figures, meshes };
}
