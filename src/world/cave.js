// The cave: everything about it that is a MESH rather than a height.
//
// island.js owns the cave's shape (see the long note beside reseedCave there)
// and carves the ground down onto its floor, so the floor you walk on is real
// terrain. What a height field cannot hold is the rock over your head, and
// that is this file's whole job: a shell whose underside is the ceiling and
// the walls, and whose topside is the untouched hill (terrainHeightRaw) laid
// back over the pit the carve left. The two surfaces are built on ONE lattice
// and simply STOP wherever the hill drops below the arch — there the void is
// open to the sky, and that cull boundary is exactly the mouth outline and
// the aven's oculus, with the rim strip as the cut's visible brow. Neither
// opening is special-cased anywhere.
//
// Everything else here is what makes it a place rather than a hole: the
// limestone dressing (stalactites, stalagmites, flowstone, breakdown), the
// guano under the roost, the glowworm colonies that are also the only light in
// the back, a still pool with a blind olm in it, cave crickets on the walls, a
// pale crab working the floor, drips, light shafts, and the cold fire ring
// somebody left a long time ago.
//
// The dark is baked, not lit: every cave surface carries an aDark vertex
// attribute (0 at the arch, 1 deep in) that its material reads. No new lights
// enter the scene — one would recompile every material on the island.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, Simplex2 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';
import { uniforms } from '../core/env.js';
import {
  caveInfo, caveRoom, islandHeight, terrainHeight, terrainHeightRaw,
} from './island.js';
import {
  caveRockTextures, glowDotTexture, foamTexture, bigLeafTexture, fernFrondTexture,
} from '../core/textures.js';
import { tube, buildCrab } from '../creatures/crab.js';
import { flameRig } from './flame.js';
import { buildOlmMesh } from '../creatures/olm.js';
import { buildCricketMesh } from '../creatures/cricket.js';

const LIP = 1.5;    // must match island.js CAVE_LIP: the flat apron past the wall
const LAYERED = 2.0; // must match island.js CAVE_LAYERED: under less rock than
                    // this the COLLISION already calls the spot open sky, so
                    // nothing may be DRAWN there either — a lid you fall
                    // through is exactly the bug the cull exists to prevent
const SEAM = 3.6;   // how far the shell's top laps over the untouched hill.
                    // The terrain draws FLAT triangles between 1.5m samples, so
                    // a cell straddling the carve boundary dives toward the pit
                    // — the lap has to reach past that dive, and it wins by
                    // 2cm of lift rather than by any clever seam.
// The shell's lattice pitch, and it is 1.5/2 ON PURPOSE: the terrain's fine
// grid is 1.5m, so every second shell lattice line falls exactly on a terrain
// one, and the ones between land exactly on the terrain's own flat triangles.
// The shell's bottom sheet can then reproduce the DRAWN terrain surface to the
// last decimal wherever it has to hide it — a pitch that does not divide 1.5
// leaves windows under the wall you can see the bright hillside through.
const CELL = 0.75;
const DARK_RUN = 15; // metres past the arch before the dark is total

// mergeGeometries needs every part to agree about indexing; some of three's
// primitives (icosahedron) come non-indexed already and warn if asked twice
const flat = (g) => (g.index ? g.toNonIndexed() : g);

// Jitter a rock's vertices WELDED. Icosahedrons come as triangle soup — every
// face owns private copies of its corners — so jittering by vertex moved each
// copy its own way and tore the faces apart: every boulder was a shell of
// separated triangles you could see the daylight through. Hashing the CORNER
// gives all of its copies the same offset, so the rock stays watertight, and
// the per-rock phase keeps two rocks from wearing the same lumps.
function jitterRock(geo, phase, base, amp, sx, sy, sz) {
  const pos = geo.attributes.position;
  for (let v = 0; v < pos.count; v++) {
    const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v);
    const h = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + phase) * 43758.5453;
    const jj = base + (h - Math.floor(h)) * amp;
    pos.setXYZ(v, x * sx * jj, y * sy * jj, z * sz * jj);
  }
  geo.computeVertexNormals();
}

const sstep = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

// ------------------------------------------------------------------ the plan
// Signed distance to the cave's void in plan (negative inside), plus the floor
// and the along-spine depth at the nearest point. caveRoom() answers the same
// question authoritatively but only INSIDE the carve; the shell needs numbers
// out in the lap band too, so it carries its own scan.
function probe(C, x, z, o) {
  let best = Infinity, f = 0, s = 0;
  const st = C.st;
  for (let i = 0; i < st.length - 1; i++) {
    const a = st[i], b = st[i + 1];
    const abx = b.x - a.x, abz = b.z - a.z;
    const len2 = Math.max(abx * abx + abz * abz, 1e-6);
    let t = ((x - a.x) * abx + (z - a.z) * abz) / len2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const d = Math.hypot(x - (a.x + abx * t), z - (a.z + abz * t))
      - (a.w + (b.w - a.w) * t);
    if (d < best) {
      best = d;
      f = a.f + (b.f - a.f) * t;
      s = a.s + (b.s - a.s) * t;
    }
  }
  if (C.aven) {
    const d = Math.hypot(x - C.aven.x, z - C.aven.z) - C.aven.r;
    if (d < best) { best = d; f = C.aven.f; s = C.aven.s; }
  }
  o.d = best; o.f = f; o.s = s;
  return o;
}

// How deep in the dark a point is, 0..1. Distance past the arch does the work;
// the aven's oculus lets a column of daylight back in around itself, and that
// column brightens with HEIGHT — near the oculus the rock is all but outdoors,
// on the floor beneath it there is a pool of daylight and no more.
const _dkRoom = {};
function darkness(C, x, y, z, s) {
  let k = sstep(1.2, DARK_RUN, s - C.st[2].s);
  // The drip-line shadow: the sky's ambient cannot be occluded, so without
  // this the first metres inside the arch render exactly as bright as the
  // sunlit apron and the mouth reads as a decal instead of a hole. Any spot
  // under real rock starts a third of the way into the dark.
  const r = caveRoom(x, z, _dkRoom);
  if (r && r.ceil > r.floor + 0.3 && terrainHeightRaw(x, z) > r.ceil + LAYERED) {
    k = Math.max(k, 0.34);
  }
  const A = C.aven;
  if (A) {
    const d = Math.hypot(x - A.x, z - A.z);
    const up = Math.min(Math.max((y - A.f) / Math.max(A.top - A.f, 1), 0), 1);
    const lit = (1 - sstep(A.r * 0.7, A.r + 8, d)) * (0.32 + 0.68 * up * up);
    k *= 1 - 0.9 * lit;
  }
  return k;
}

// The daylight tint: out in the open the cave's pale limestone reads as snow,
// so everything of the cave's that stands in the sun — the defile's floor and
// walls, the portal rubble, the brow — is pulled toward the hillside's own
// rock tone, and lets go of it over the first steps into the dark.
const _dayTint = { r: 0.70, g: 0.645, b: 0.575 };
const _c3 = new Float32Array(3);
function dayTint(col, i3, dk, tint) {
  const w = sstep(0.04, 0.30, dk);
  col[i3] = (tint ? tint.r : 1) * (_dayTint.r + (1 - _dayTint.r) * w);
  col[i3 + 1] = (tint ? tint.g : 1) * (_dayTint.g + (1 - _dayTint.g) * w);
  col[i3 + 2] = (tint ? tint.b : 1) * (_dayTint.b + (1 - _dayTint.b) * w);
}

// Is there rock over (x, z) at all? The plan reaches out past the arch and up
// through the aven, where the void is open to the SKY — nothing that belongs
// under a ceiling may be placed there, or it hangs in mid-air off the cliff.
// terrainHeightRaw, not islandHeightRaw, because what has to be over it is the
// hill as DRAWN — and the margin is LAYERED, because that is where the shell's
// cull (and the collision) draw the line between roof and open trench.
function roofed(x, z, ceil) {
  return terrainHeightRaw(x, z) > ceil + LAYERED + 0.12;
}

// Where the DRAWN ceiling actually is. buildShell hangs its relief bulge
// above the analytic arch (this exact formula — the two must stay identical),
// so anything rooted on the arch itself dangled with daylight between it and
// the rock. Everything that passes roofed() has 2m+ of cover, which is past
// the bulge's fade-in, so the full bulge applies wherever this is called.
// bats.js carries its own copy (same must-match warning there).
function drawnCeil(noise, x, z, ceil) {
  return ceil
    + (0.5 + 0.5 * noise.fbm(x * 0.16, z * 0.16, 3)) * 0.42
    + (0.5 + 0.5 * noise.fbm(x * 0.55, z * 0.55, 2)) * 0.16;
}

// ------------------------------------------------------------- the materials
// One limestone material for every cave surface. aDark dims the albedo (so the
// shape still reads under the sky's ambient instead of going flat black) and
// adds the faintest cool self-glow, and uCaveGlow pours the glowworms' light
// onto whatever is near them. uWarm is the same lamp model in fire's colour,
// two slots: the hearth (0) and the brand you carry (1) — the cave's only
// light that MOVES, and it moves with no light in the scene (one would
// recompile every material on the island). Vertex colours carry the local
// staining: guano under the roost, wet dark around the pool.
function caveRockMaterial() {
  const { map, normalMap, roughnessMap } = caveRockTextures();
  const mat = new THREE.MeshStandardMaterial({
    map, normalMap, roughnessMap,
    normalScale: new THREE.Vector2(1.45, 1.45),
    roughness: 1.0, // the map carries it: wet flowstone glints, dry rock does not
    metalness: 0,
    vertexColors: true,
    // DoubleSide, and it is load-bearing. The shell's underside is a HEIGHT
    // FIELD: the ceiling faces down, but where it climbs the wall it turns
    // near-vertical, and a downward-facing normal on a vertical surface points
    // straight OUT of the cave. Single-sided, every cave wall was a backface
    // from inside it, and the carve's own terrain wall showed through instead.
    // (It also caps the open ends of the dripstone tubes for free.)
    side: THREE.DoubleSide,
  });
  const glow = { value: new THREE.Vector4(0, -999, 0, 0) };
  const warm = { value: [new THREE.Vector4(0, -999, 0, 0), new THREE.Vector4(0, -999, 0, 0)] };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uCaveGlow = glow;
    shader.uniforms.uWarm = warm;
    shader.uniforms.uNightF = uniforms.uNightF;
    shader.vertexShader = `
      attribute float aDark;
      varying float vDark;
      varying vec3 vCaveW;
    ` + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       vDark = aDark;
       vCaveW = (modelMatrix * vec4(transformed, 1.0)).xyz;`
    );
    shader.fragmentShader = `
      uniform vec4 uCaveGlow;
      uniform vec4 uWarm[2];
      uniform float uNightF;
      varying float vDark;
      varying vec3 vCaveW;
      vec3 caveAlbedo;
      vec3 caveTriBlend;
      // Triplanar sampling, because the shell is a HEIGHT FIELD: a planar
      // (x, z) uv smears into floor-to-brow streaks the moment its sheet
      // turns into a wall — and the walls are exactly where a cave is looked
      // at. A high blend power makes steep rock commit to its side
      // projections early; without it every overhang (the aven's dome, the
      // arch's soffit) sat in the y-projection and smeared anyway.
      vec4 caveTri(sampler2D tx, float tile) {
        vec3 p = vCaveW / tile;
        vec4 cx = texture2D(tx, p.zy);
        vec4 cy = texture2D(tx, p.xz);
        vec4 cz = texture2D(tx, p.xy);
        return cx * caveTriBlend.x + cy * caveTriBlend.y + cz * caveTriBlend.z;
      }
    ` + shader.fragmentShader
      .replace(
        '#include <map_fragment>',
        `{
           vec3 tn = normalize(vNormal);
           caveTriBlend = pow(abs(tn), vec3(6.0));
           caveTriBlend /= caveTriBlend.x + caveTriBlend.y + caveTriBlend.z;
           diffuseColor *= caveTri(map, 3.2);
         }
         caveAlbedo = diffuseColor.rgb;
         // the dark is a property of the ROCK, not of the lights: deep stone
         // reflects almost nothing of the little that reaches it
         diffuseColor.rgb *= mix(1.0, 0.075, vDark);`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = roughness * caveTri(roughnessMap, 3.2).g;`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `{
           // triplanar normal perturbation (UDN blend): each projection nudges
           // the geometric normal in its own tangent plane, weighted like the
           // colour taps, so the relief never smears down a wall either
           vec3 gN = inverseTransformDirection(normal, viewMatrix);
           vec3 p = vCaveW / 3.2;
           vec3 tnx = texture2D(normalMap, p.zy).xyz * 2.0 - 1.0;
           vec3 tny = texture2D(normalMap, p.xz).xyz * 2.0 - 1.0;
           vec3 tnz = texture2D(normalMap, p.xy).xyz * 2.0 - 1.0;
           tnx.xy *= normalScale; tny.xy *= normalScale; tnz.xy *= normalScale;
           vec3 wNrm = normalize(gN
             + vec3(0.0, tnx.y, tnx.x) * caveTriBlend.x
             + vec3(tny.x, 0.0, tny.y) * caveTriBlend.y
             + vec3(tnz.x, tnz.y, 0.0) * caveTriBlend.z);
           normal = normalize((viewMatrix * vec4(wNrm, 0.0)).xyz);
         }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         #ifdef USE_COLOR
         caveAlbedo *= vColor;
         #endif`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         {
           // The dark is baked, but eyes ADAPT: a minute inside, a cave reads
           // as dim rock, not black felt. Three shaped fills — a cool skylight
           // memory on up-facing rock, a warmer floor bounce on the undersides,
           // and a whisper of camera fill — keep the relief modelling in the
           // deep dark, and every one carries the albedo so limestone stays
           // limestone-coloured instead of going flat blue.
           vec3 wN = inverseTransformDirection(normal, viewMatrix);
           float upK = clamp(wN.y * 0.5 + 0.5, 0.0, 1.0);
           float camK = clamp(normal.z, 0.0, 1.0);
           vec3 fill = vec3(0.30, 0.35, 0.44) * (0.18 + 0.82 * upK)
             + vec3(0.11, 0.095, 0.075) * (1.0 - upK)
             + vec3(0.20, 0.21, 0.24) * camK * camK;
           totalEmissiveRadiance += caveAlbedo * fill * 0.30 * vDark;
           // and the glowworm colony lights the rock the way a lamp would:
           // with distance AND facing, so it sculpts the chamber's relief
           // instead of washing over it
           vec3 gv = uCaveGlow.xyz - vCaveW;
           float gd = length(gv);
           float gk = 1.0 - smoothstep(0.0, 7.5, gd);
           float gLam = 0.25 + 0.75 * clamp(dot(wN, gv / max(gd, 1e-3)), 0.0, 1.0);
           totalEmissiveRadiance += vec3(0.18, 0.60, 0.53) * uCaveGlow.w
             * gk * gk * gLam * (0.25 + 0.75 * vDark) * (0.35 + 0.65 * caveAlbedo);
           // fire: the hearth (0) and the carried brand (1), the same lamp in
           // fire's own colour. A brand reaches less far than a colony on the
           // ceiling; and the dark weighting lifts at NIGHT as well as in the
           // deep, so a torch carried up to the mouth lights the arch rather
           // than dying where the baked dark runs out.
           float warmDark = 0.25 + 0.75 * max(vDark, uNightF);
           for (int i = 0; i < 2; i++) {
             vec3 wv = uWarm[i].xyz - vCaveW;
             float wd = length(wv);
             float wk = 1.0 - smoothstep(0.0, i == 0 ? 7.5 : 7.0, wd);
             float wLam = 0.25 + 0.75 * clamp(dot(wN, wv / max(wd, 1e-3)), 0.0, 1.0);
             totalEmissiveRadiance += vec3(1.0, 0.50, 0.17) * uWarm[i].w
               * wk * wk * wLam * warmDark * (0.35 + 0.65 * caveAlbedo);
           }
         }`
      );
  };
  mat.customProgramCacheKey = () => 'cove-caverock-v3';
  return { mat, glow, warm };
}

// A geometry joins the cave's dark by carrying aDark and a white vertex colour.
function markDark(geo, C, tint) {
  const p = geo.attributes.position;
  const n = p.count;
  const dark = new Float32Array(n);
  const col = new Float32Array(n * 3);
  const o = { d: 0, f: 0, s: 0 };
  for (let i = 0; i < n; i++) {
    const x = p.getX(i), z = p.getZ(i);
    probe(C, x, z, o);
    dark[i] = darkness(C, x, p.getY(i), z, o.s);
    dayTint(col, i * 3, dark[i], tint);
  }
  geo.setAttribute('aDark', new THREE.BufferAttribute(dark, 1));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

// ------------------------------------------------------------------ the shell
// One lattice, two surfaces. The top is the hill put back (lifted 2cm so it
// wins the lap over the terrain it covers), the bottom is the ceiling where
// there is a void and a buried slab where there is not — which is what turns
// the arch's closing dome into the cave's walls without any wall code. Where
// the arch climbs past the hill the void is open to the sky and BOTH sheets
// are culled: that opening is the mouth (and the oculus), and the rim strip
// below walls the cut face.
function buildShell(C, noise, rockMat) {
  // the lattice, snapped out so the same cave always meshes the same way
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  const reach = LIP + SEAM + CELL;
  for (const q of C.st) {
    x0 = Math.min(x0, q.x - q.w - reach); x1 = Math.max(x1, q.x + q.w + reach);
    z0 = Math.min(z0, q.z - q.w - reach); z1 = Math.max(z1, q.z + q.w + reach);
  }
  if (C.aven) {
    x0 = Math.min(x0, C.aven.x - C.aven.r - reach);
    x1 = Math.max(x1, C.aven.x + C.aven.r + reach);
    z0 = Math.min(z0, C.aven.z - C.aven.r - reach);
    z1 = Math.max(z1, C.aven.z + C.aven.r + reach);
  }
  x0 = Math.floor(x0 / CELL) * CELL; z0 = Math.floor(z0 / CELL) * CELL;
  const nx = Math.ceil((x1 - x0) / CELL) + 1;
  const nz = Math.ceil((z1 - z0) / CELL) + 1;

  const N = nx * nz;
  const px = new Float32Array(N), pz = new Float32Array(N);
  const top = new Float32Array(N), bot = new Float32Array(N);
  const dk = new Float32Array(N);
  const inS = new Uint8Array(N);
  const open = new Uint8Array(N);
  const o = { d: 0, f: 0, s: 0 };
  const room = {};
  for (let j = 0; j < nz; j++) {
    const z = z0 + j * CELL;
    for (let i = 0; i < nx; i++) {
      const x = x0 + i * CELL;
      const k = j * nx + i;
      px[k] = x; pz[k] = z;
      probe(C, x, z, o);
      if (o.d > LIP + SEAM) continue;
      inS[k] = 1;
      const t = terrainHeightRaw(x, z) + 0.02;
      const r = caveRoom(x, z, room);
      // Where the hill holds less than LAYERED of rock over the arch, the
      // COLLISION already calls the spot open sky (standHeight puts feet on
      // the cave floor, caveFits stops fencing) — so the shell must not draw
      // rock there either. Culling only where the arch poked past the hill
      // left a band of lid that LOOKED like hillside but held nobody up: the
      // sand path walked onto it and dropped straight into the cave. The cut
      // therefore follows the same 2m-cover contour the collision uses
      // (a hair wider, so drawn rock is always solid rock), which opens the
      // mouth, the entrance defile, the oculus, and any corridor stretch too
      // thin to hold a roof — a collapse trench, which is what thin karst
      // roof does in real ground. Cells are culled when ANY corner is open
      // (never leaving lens-thin slivers), and the rim strip below walls the
      // cut, so every brow is a real face of rock.
      if (r && r.ceil > r.floor + 0.25 && r.ceil > t - (LAYERED + 0.08)) open[k] = 1;
      let b = r ? r.ceil : -Infinity;
      // the ceiling wears its own relief; it only ever bulges UP, so the void
      // the player collides against is always a subset of the one drawn
      if (r && r.ceil > r.floor + 0.5) {
        const thin = sstep(0.2, 2.0, t - r.ceil); // no relief where it pinches
        b += ((0.5 + 0.5 * noise.fbm(x * 0.16, z * 0.16, 3)) * 0.42
          + (0.5 + 0.5 * noise.fbm(x * 0.55, z * 0.55, 2)) * 0.16) * thin;
      }
      // Past the wall the arch has shut, and what stands there is the CARVE's
      // own wall — terrain, lit like open hillside and facing straight into the
      // cave. The shell's underside therefore rides 7cm above the DRAWN ground
      // the whole way: over the floor where the arch has closed, and up the
      // wall to where the hill surface takes over and the two pinch out. Cave
      // walls are cave rock, floor to brow. (terrainHeight, not islandHeight:
      // the wall as drawn is flat triangles, and the lattice above is pitched
      // to land on them exactly, so this offset never opens a window.)
      // The wall climbs metres inside single cells, and riding those triangles
      // exactly reproduces their accordion creases — razor V-notches that
      // catch the light. The ride is therefore the MAX of the point and a
      // small neighbourhood: notches fill into rounded flutes, ridges and the
      // smooth ground stay exactly where they were, and the sheet still never
      // dips below the drawn surface anywhere.
      const g0 = terrainHeight(x, z);
      const gs = Math.max(
        g0,
        (terrainHeight(x + 0.42, z) + terrainHeight(x - 0.42, z)
          + terrainHeight(x, z + 0.42) + terrainHeight(x, z - 0.42)) * 0.25
      );
      b = Math.max(b, gs + 0.07);
      top[k] = t;
      bot[k] = Math.min(b, t - 0.02);
      dk[k] = darkness(C, x, bot[k], z, o.s);
    }
  }

  // ---- the two sheets ----
  const build = (heights, up, darkAttr) => {
    const pos = [], nrm = [], uv = [], dark = [], col = [], idx = [];
    const vi = new Int32Array(N).fill(-1);
    let vc = 0;
    for (let k = 0; k < N; k++) {
      if (!inS[k]) continue;
      vi[k] = vc++;
      const i = k % nx, j = (k - i) / nx;
      const hx = (heights[inS[k + 1] ? k + 1 : k] - heights[inS[k - 1] && i > 0 ? k - 1 : k]);
      const hz = (heights[inS[k + nx] ? k + nx : k] - heights[inS[k - nx] && j > 0 ? k - nx : k]);
      const gx = hx / (2 * CELL), gz = hz / (2 * CELL);
      const inv = (up ? 1 : -1) / Math.sqrt(gx * gx + gz * gz + 1);
      pos.push(px[k], heights[k], pz[k]);
      nrm.push(-gx * inv, inv, -gz * inv);
      // world-space, like the terrain's: the top sheet SHARES the terrain
      // material, so its tiling has to be the terrain's exactly or the outcrop
      // above the cave would not match the hill around it. The underside is
      // cave rock and takes a tighter tile, since it is looked at from a metre.
      uv.push(px[k] / (up ? 5.2 : 3.2), pz[k] / (up ? 5.2 : 3.2));
      const dkv = darkAttr ? dk[k] : 0;
      dark.push(dkv);
      if (darkAttr) {
        dayTint(_c3, 0, dkv, null);
        col.push(_c3[0], _c3[1], _c3[2]);
      } else {
        col.push(1, 1, 1);
      }
    }
    for (let j = 0; j < nz - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
        if (!inS[a] || !inS[b] || !inS[c] || !inS[d]) continue;
        if (open[a] || open[b] || open[c] || open[d]) continue;
        const A = vi[a], B = vi[b], Cc = vi[c], D = vi[d];
        if (up) { idx.push(A, Cc, B, B, Cc, D); } else { idx.push(A, B, Cc, B, D, Cc); }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('aDark', new THREE.Float32BufferAttribute(dark, 1));
    g.setIndex(idx);
    g.computeBoundingSphere();
    return g;
  };

  const gTop = build(top, true, false);
  const gBot = build(bot, false, true);

  // ---- the rim: a curtain from top edge down to bottom edge along every
  // boundary of the two sheets. Around the lattice's outer edge it is buried
  // inside the hill, there so no view can ever find a crack to the sky; along
  // the aperture cuts it is the mouth's own BROW — the visible face of rock
  // between the hillside above and the arch below — so it carries the real
  // baked darkness of its spot rather than a flat black.
  {
    const pos = [], uv = [], dark = [], col = [], idx = [];
    const solid = (k) => !!(inS[k] && !open[k]);
    // A tall cut face is not left as one flat slab: the strip bows OUTWARD
    // between its sealed hems, so the mouth's brow and jambs read as
    // weathered rock rather than poured formwork. The bulge direction is
    // accumulated PER LATTICE POINT across every strip that meets there —
    // two strips rounding a staircase corner then push the shared column to
    // the same place, and the face stays watertight where a per-strip axis
    // opened wedge gaps at every corner of the cut.
    const runs = [];
    const outX = new Float32Array(N), outZ = new Float32Array(N);
    const addRun = (kA, kB, ox, oz) => {
      runs.push([kA, kB, ox, oz]);
      outX[kA] += ox; outZ[kA] += oz;
      outX[kB] += ox; outZ[kB] += oz;
    };
    for (let j = 0; j < nz - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
        const full = solid(a) && solid(b) && solid(c) && solid(d);
        if (!full) continue;
        if (j === 0 || !(solid(a - nx) && solid(b - nx))) addRun(a, b, 0, -1);
        if (j === nz - 2 || !(solid(c + nx) && solid(d + nx))) addRun(d, c, 0, 1);
        if (i === 0 || !(solid(a - 1) && solid(c - 1))) addRun(c, a, -1, 0);
        if (i === nx - 2 || !(solid(b + 1) && solid(d + 1))) addRun(b, d, 1, 0);
      }
    }
    const bulgeAt = (k) => {
      const H = top[k] - bot[k];
      if (H < 0.3) return 0;
      return Math.min(0.24 + H * 0.24, 0.9)
        * (0.72 + 0.56 * (0.5 + 0.5 * noise.fbm(px[k] * 0.53, pz[k] * 0.53, 2)));
    };
    for (const [kA, kB] of runs) {
      const base = pos.length / 3;
      const rows = [[0, 0], [0.34, 1], [0.7, 0.55], [1, 0]];
      for (const [v, offK] of rows) {
        for (const kk of [kA, kB]) {
          const ol = Math.hypot(outX[kk], outZ[kk]) || 1;
          const off = bulgeAt(kk) * offK;
          pos.push(
            px[kk] + (outX[kk] / ol) * off,
            top[kk] + (bot[kk] - top[kk]) * v,
            pz[kk] + (outZ[kk] / ol) * off
          );
          uv.push(px[kk] / 3.2, (top[kk] + (bot[kk] - top[kk]) * v) / 3.2);
          dark.push(dk[kk]);
          dayTint(_c3, 0, dk[kk], null);
          col.push(_c3[0], _c3[1], _c3[2]);
        }
      }
      for (let r = 0; r < rows.length - 1; r++) {
        const q = base + r * 2;
        idx.push(q, q + 1, q + 3, q, q + 3, q + 2);
      }
    }
    if (idx.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setAttribute('aDark', new THREE.Float32BufferAttribute(dark, 1));
      g.setIndex(idx);
      g.computeVertexNormals();
      g.computeBoundingSphere();
      const rim = new THREE.Mesh(g, rockMat);
      rim.name = 'caveRim';
      rim.matrixAutoUpdate = false;
      rim.updateMatrix();
      return { gTop, gBot, rim };
    }
  }
  return { gTop, gBot, rim: null };
}

// -------------------------------------------------------------- the dressing
// Stalactites, stalagmites, the columns where a pair has met, flowstone drapes
// down the walls, and the breakdown blocks that fell off the roof — all merged
// into one geometry on the one limestone material. Everything that HANGS is
// rooted in the DRAWN ceiling (drawnCeil), not the analytic arch: the shell
// rides its relief bulge above the arch, and a stalactite rooted on the arch
// itself dangled with daylight between it and the rock.
function buildDressing(C, rand, noise) {
  const parts = [];
  const room = {};
  // A dripstone is not a cone: it is a stack of rings that swells and waists
  // as the drip rate changed over a few thousand years, and it leans a little
  // because the drip did. `down` hangs it from a ceiling instead of standing
  // it on a floor.
  const dripstone = (x, y, z, r, len, down, rnd) => {
    const RINGS = 5, SEG = 7;
    const pos = [], idx = [];
    const lean = (rnd() - 0.5) * 0.22;
    const leanA = rnd() * Math.PI * 2;
    const lx = Math.cos(leanA) * lean, lz = Math.sin(leanA) * lean;
    const swell = 0.7 + rnd() * 0.7;
    const phase = rnd() * Math.PI * 2;
    const uv = [];
    for (let i = 0; i <= RINGS; i++) {
      const u = i / RINGS;                    // 0 at the rock, 1 at the tip
      // the taper, with a bulge or a waist a third of the way down. A
      // stalactite ends in a drip-fed needle; a stalagmite ends where the
      // splash lands, in a DOME — pointed cones on the floor read as a field
      // of party hats.
      const rr = r * Math.max(
        (1 - Math.pow(u, down ? 1.5 : 1.25)) * (1 + 0.22 * swell * Math.sin(u * 5 + phase)),
        down ? 0.02 : 0.24
      );
      const cy = y + (down ? -1 : 1) * len * u;
      const cx = x + lx * len * u * u, cz = z + lz * len * u * u;
      for (let k = 0; k <= SEG; k++) {
        const a = (k / SEG) * Math.PI * 2;
        // the rings are not round either
        const wob = 1 + 0.16 * Math.sin(a * 3 + phase + u * 2);
        pos.push(cx + Math.cos(a) * rr * wob, cy, cz + Math.sin(a) * rr * wob);
        // the limestone runs DOWN a dripstone, so v follows its length —
        // and every part of the dressing has to carry a uv or mergeGeometries
        // quietly drops the whole family
        uv.push(k / SEG * 1.6, cy / 3.2);
      }
    }
    for (let i = 0; i < RINGS; i++) {
      for (let k = 0; k < SEG; k++) {
        const a = i * (SEG + 1) + k, b = a + SEG + 1;
        if (down) idx.push(a, a + 1, b, a + 1, b + 1, b);
        else idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };

  // a point somewhere in the void, weighted to the chambers
  const pick = () => {
    for (let tries = 0; tries < 24; tries++) {
      let x, z;
      if (rand() < 0.62 || C.st.length < 6) {
        const ch = C.chambers[Math.floor(rand() * C.chambers.length)];
        const a = rand() * Math.PI * 2;
        const rr = Math.sqrt(rand()) * ch.r * 0.94;
        x = ch.x + Math.cos(a) * rr; z = ch.z + Math.sin(a) * rr;
      } else {
        const i = 2 + Math.floor(rand() * (C.st.length - 4));
        const a = C.st[i], b = C.st[i + 1];
        const t = rand();
        const w = a.w + (b.w - a.w) * t;
        const dx = b.x - a.x, dz = b.z - a.z;
        const dl = Math.hypot(dx, dz) || 1;
        const off = (rand() - 0.5) * 1.7 * w;
        x = a.x + dx * t - (dz / dl) * off;
        z = a.z + dz * t + (dx / dl) * off;
      }
      const r = caveRoom(x, z, room);
      if (r && r.headroom > 1.6 && roofed(x, z, r.ceil)) {
        return { x, z, floor: r.floor, ceil: r.ceil, head: r.headroom };
      }
    }
    return null;
  };

  const NP = C.size === 'shelter' ? 22 : C.size === 'cave' ? 42 : 68;

  // stalactites: thickest and longest under the deepest ceilings
  for (let i = 0; i < NP; i++) {
    const p = pick();
    if (!p) continue;
    const maxLen = Math.min(p.head - 1.95, 2.4);
    if (maxLen < 0.14) continue;
    // most are stubs; the long ones are rare, which is what makes them read
    const len = 0.12 + Math.pow(rand(), 2.4) * maxLen;
    const r = 0.035 + len * (0.09 + rand() * 0.10);
    // rooted a hand INSIDE the drawn rock; the tip stays where the clearance
    // math put it
    const top = drawnCeil(noise, p.x, p.z, p.ceil) + 0.12;
    parts.push(dripstone(p.x, top, p.z, r, len + (top - p.ceil), true, rand));
    // the drip below it has been building its own for as long
    if (rand() < 0.35) {
      const sl = Math.min(0.12 + Math.pow(rand(), 2) * len, p.head - len - 1.9);
      if (sl > 0.10) {
        parts.push(dripstone(p.x + (rand() - 0.5) * 0.22, p.floor - 0.05,
          p.z + (rand() - 0.5) * 0.22, r * (1.2 + rand() * 0.6), sl, false, rand));
      }
    }
  }

  // stalagmites on their own, and the odd full column
  for (let i = 0; i < Math.round(NP * 0.5); i++) {
    const p = pick();
    if (!p) continue;
    if (rand() < 0.10 && p.head < 5.5) {
      // a column: the pair finally met, and thickened at the join
      const r = 0.13 + rand() * 0.16;
      parts.push(dripstone(p.x, p.floor - 0.1, p.z, r * 1.6, p.head * 0.62, false, rand));
      const cTop = drawnCeil(noise, p.x, p.z, p.ceil) + 0.12;
      parts.push(dripstone(p.x, cTop, p.z, r * 1.6,
        p.head * 0.55 + (cTop - (p.ceil + 0.1)), true, rand));
      continue;
    }
    const len = 0.12 + Math.pow(rand(), 2.2) * Math.min(p.head - 1.9, 1.7);
    if (len < 0.11) continue;
    parts.push(dripstone(p.x, p.floor - 0.06, p.z, 0.055 + len * 0.30, len, false, rand));
  }

  // flowstone: broad shallow drapes hung on the walls, where the arch is
  // steepest. Built as a curved card, thickened by a second offset face so it
  // never reads as paper from the other side.
  for (let i = 0; i < Math.round(NP * 0.30); i++) {
    const p = pick();
    if (!p) continue;
    // walk outward from the axis until the ceiling comes down to head height:
    // that is the wall
    const a = rand() * Math.PI * 2;
    let wx = p.x, wz = p.z, found = false;
    for (let k = 1; k <= 14; k++) {
      const x = p.x + Math.cos(a) * k * 0.45, z = p.z + Math.sin(a) * k * 0.45;
      const r = caveRoom(x, z, room);
      if (!r || r.headroom < 1.5) { found = k > 2; break; }
      wx = x; wz = z;
    }
    if (!found) continue;
    const r = caveRoom(wx, wz, room);
    if (!r || !roofed(wx, wz, r.ceil)) continue;
    // A flowstone curtain is a sheet of lobes, each one a column of limestone
    // the water built where it ran fastest, and the hem between them scallops.
    // Built as a strip so it can be wavy in plan AND ragged along the bottom;
    // a partial cylinder read as a flat plate leaning on the wall.
    const h = Math.min(r.headroom * 0.85, 1.4 + rand() * 2.4);
    const arc = 0.9 + rand() * 1.3;                 // how far round the wall
    const rad = 0.45 + rand() * 0.9;
    const a0 = rand() * Math.PI * 2;
    const NS = 11, NV = 5;
    const lobes = 2 + Math.floor(rand() * 3);
    const lph = rand() * Math.PI * 2;
    const pos = [], uvv = [], idx = [];
    for (let i = 0; i <= NS; i++) {
      const u = i / NS;
      const ang = a0 + (u - 0.5) * arc;
      const lobe = Math.sin(u * lobes * Math.PI * 2 + lph);
      // the hem hangs lowest at the middle of each lobe
      const hemK = 0.55 + 0.45 * (0.5 + 0.5 * lobe);
      for (let k = 0; k <= NV; k++) {
        const v = k / NV;                            // 0 at the rock, 1 at the hem
        const bulge = rad * (1 + 0.30 * lobe) * (0.30 + 0.70 * v);
        pos.push(
          wx + Math.cos(ang) * bulge,
          r.floor + h * (1 - v * hemK),
          wz + Math.sin(ang) * bulge
        );
        uvv.push(u * 1.4, v * h / 2.2);
      }
    }
    for (let i = 0; i < NS; i++) {
      for (let k = 0; k < NV; k++) {
        const a = i * (NV + 1) + k, b2 = a + NV + 1;
        idx.push(a, b2, a + 1, a + 1, b2, b2 + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    parts.push(g);
  }

  // breakdown: the blocks that came off the roof, lying where they landed
  for (let i = 0; i < Math.round(NP * 0.45); i++) {
    const p = pick();
    if (!p) continue;
    // A block off the roof, not a shard: one subdivision and a squat aspect,
    // jittered welded (see jitterRock) so the faces stay joined.
    const sz = 0.16 + Math.pow(rand(), 1.6) * 0.7;
    const g = new THREE.IcosahedronGeometry(sz, 1);
    const sx = 0.85 + rand() * 0.4, sy = 0.55 + rand() * 0.35, sz2 = 0.85 + rand() * 0.4;
    jitterRock(g, rand() * 87.3, 0.86, 0.28, sx, sy, sz2);
    g.rotateY(rand() * 6.28);
    g.rotateX((rand() - 0.5) * 0.5);
    g.translate(p.x, p.floor + sz * sy * 0.55, p.z);
    parts.push(g);
  }

  if (!parts.length) return null;
  const merged = mergeGeometries(parts.map(flat));
  // mergeGeometries returns null when the parts disagree about their
  // attributes, and says so only in a dev build: a whole cave with no
  // dripstone in it is not a failure anyone should have to notice by eye
  if (!merged) console.warn('[cave] dripstone merge failed: attribute mismatch');
  return merged;
}

// ------------------------------------------------------------------ the portal
// Breakdown at the drip line. A cave mouth in a real hillside is ringed by the
// blocks that came off its own brow, and they are half of what makes an
// entrance read as an ENTRANCE from across the valley: sunlit rubble flanking
// a dark hole. Placed OUTSIDE the arch, clear of the walk line down the
// middle, sitting on whatever the defile floor is doing — and in their own
// mesh, because unlike the dressing inside they stand in the sun and have to
// CAST shadow.
function buildPortal(C, rand) {
  const parts = [];
  const M = C.mouth;
  const w2 = C.st[2].w;
  const n = 6 + Math.floor(rand() * 4);
  for (let i = 0; i < n; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    const along = -(0.4 + rand() * 5.5);
    const across = side * w2 * (0.55 + rand() * 0.8);
    const x = M.x + M.inx * along - M.inz * across;
    const z = M.z + M.inz * along + M.inx * across;
    const y = terrainHeight(x, z);
    const sz = 0.26 + Math.pow(rand(), 1.4) * 0.9;
    const g = new THREE.IcosahedronGeometry(sz, 1);
    const sx = 0.85 + rand() * 0.5, sy = 0.6 + rand() * 0.4, sz2 = 0.85 + rand() * 0.5;
    jitterRock(g, rand() * 87.3, 0.86, 0.28, sx, sy, sz2);
    g.rotateY(rand() * 6.28);
    g.translate(x, y + sz * sy * 0.5, z);
    parts.push(g);
  }
  if (!parts.length) return null;
  const merged = mergeGeometries(parts.map(flat));
  if (!merged) console.warn('[cave] portal merge failed: attribute mismatch');
  return merged;
}

// ------------------------------------------------------------------ the floor
// A skin of limestone laid a couple of centimetres over the carved terrain, so
// the cave floor is cave rock in the dark rather than hillside in the light,
// and so the guano under the roost and the wet ring round the pool have
// somewhere to be painted. It follows terrainHeight exactly, whatever the carve
// and the pool's dish are doing, so it can never sink through the ground.
function buildFloor(C, noise) {
  const pos = [], nrm = [], uv = [], dark = [], col = [], idx = [];
  const P = 0.7;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  const pad = LIP + 1.2;
  for (const q of C.st) {
    x0 = Math.min(x0, q.x - q.w - pad); x1 = Math.max(x1, q.x + q.w + pad);
    z0 = Math.min(z0, q.z - q.w - pad); z1 = Math.max(z1, q.z + q.w + pad);
  }
  if (C.aven) {
    x0 = Math.min(x0, C.aven.x - C.aven.r - pad); x1 = Math.max(x1, C.aven.x + C.aven.r + pad);
    z0 = Math.min(z0, C.aven.z - C.aven.r - pad); z1 = Math.max(z1, C.aven.z + C.aven.r + pad);
  }
  const nx = Math.ceil((x1 - x0) / P) + 1, nz = Math.ceil((z1 - z0) / P) + 1;
  const N = nx * nz;
  const hs = new Float32Array(N), inF = new Uint8Array(N);
  const o = { d: 0, f: 0, s: 0 };
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      const x = x0 + i * P, z = z0 + j * P;
      probe(C, x, z, o);
      // out past the wall as far as the terrain's hole goes: the skin is the
      // floor, the wall's foot, and the only cave rock the hole has
      if (o.d > LIP + 0.5) continue;
      inF[k] = 1;
      hs[k] = terrainHeight(x, z) + 0.03; // the DRAWN ground, flat triangles and all
    }
  }
  const vi = new Int32Array(N).fill(-1);
  let vc = 0;
  const guanoC = new THREE.Color(0.86, 0.84, 0.71);
  const wetC = new THREE.Color(0.42, 0.44, 0.42);
  const dryC = new THREE.Color(1, 1, 1);
  const c = new THREE.Color();
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      if (!inF[k]) continue;
      vi[k] = vc++;
      const x = x0 + i * P, z = z0 + j * P;
      const gx = ((inF[k + 1] ? hs[k + 1] : hs[k]) - (i > 0 && inF[k - 1] ? hs[k - 1] : hs[k])) / (2 * P);
      const gz = ((inF[k + nx] ? hs[k + nx] : hs[k]) - (j > 0 && inF[k - nx] ? hs[k - nx] : hs[k])) / (2 * P);
      const inv = 1 / Math.sqrt(gx * gx + gz * gz + 1);
      pos.push(x, hs[k], z);
      nrm.push(-gx * inv, inv, -gz * inv);
      uv.push(x / 3.4, z / 3.4);
      probe(C, x, z, o);
      const dkv = darkness(C, x, hs[k], z, o.s);
      dark.push(dkv);
      // guano heaps under wherever the colony hangs, and wet rock at the pool
      let g = 0;
      for (const rp of C.roost) {
        g = Math.max(g, 1 - sstep(1.6, 5.2, Math.hypot(x - rp.x, z - rp.z)));
      }
      c.copy(dryC).lerp(guanoC, g * (0.55 + 0.45 * noise.fbm(x * 0.7, z * 0.7, 2)));
      if (C.pool) {
        const w = 1 - sstep(C.pool.r * 0.9, C.pool.r * 1.8, Math.hypot(x - C.pool.x, z - C.pool.z));
        c.lerp(wetC, w);
      }
      // and out in the daylight the skin wears the hillside's tone
      const dw = sstep(0.04, 0.30, dkv);
      c.r *= _dayTint.r + (1 - _dayTint.r) * dw;
      c.g *= _dayTint.g + (1 - _dayTint.g) * dw;
      c.b *= _dayTint.b + (1 - _dayTint.b) * dw;
      col.push(c.r, c.g, c.b);
    }
  }
  for (let j = 0; j < nz - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, cc = a + nx, d = cc + 1;
      if (!inF[a] || !inF[b] || !inF[cc] || !inF[d]) continue;
      idx.push(vi[a], vi[cc], vi[b], vi[b], vi[cc], vi[d]);
    }
  }
  if (!idx.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aDark', new THREE.Float32BufferAttribute(dark, 1));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

// ------------------------------------------------------------------ the pool
// Still water on the chamber floor: nearly black, barely moving, no sky to
// mirror. Depth is baked per vertex off the dish the carve scooped, so the
// waterline needs no guessing.
const POOL_FRAG = /* glsl */`
uniform float uTime;
uniform sampler2D uRipple;
uniform float uPing;
uniform vec2 uPingAt;
varying float vDepth;
varying vec3 vWPos;
void main() {
  if (vDepth <= 0.004) discard;
  vec2 p = vWPos.xz;
  float a = texture2D(uRipple, p * 0.9 + vec2(uTime * 0.009, uTime * 0.006)).r;
  float b = texture2D(uRipple, p * 1.7 - vec2(uTime * 0.007, uTime * 0.011)).r;
  // the ring a drip just set going, spreading and dying
  float rd = length(p - uPingAt);
  float ring = sin((rd - uPing * 1.4) * 16.0) * exp(-rd * 0.55)
    * exp(-uPing * 1.6) * step(0.001, uPing);
  float n = (a + b - 1.0) * 0.5 + ring * 0.35;
  vec3 nrm = normalize(vec3(-n * 1.6, 1.0, -n * 1.6));
  float fres = pow(1.0 - max(dot(nrm, normalize(cameraPosition - vWPos)), 0.0), 4.0);
  vec3 water = mix(vec3(0.020, 0.038, 0.040), vec3(0.006, 0.014, 0.018),
    clamp(vDepth * 1.4, 0.0, 1.0));
  // it has nothing to reflect but dark rock, so even the grazing sheen stays
  // faint: a strong fresnel here turned the whole pool into a pale slab the
  // moment you saw it from across the chamber
  water += vec3(0.030, 0.042, 0.042) * fres;
  water += vec3(0.02, 0.07, 0.06) * max(ring, 0.0);
  gl_FragColor = vec4(water, 0.82 + fres * 0.18);
  #include <colorspace_fragment>
}
`;

function poolMaterial() {
  const ripple = foamTexture();
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */`
      attribute float aDepth;
      varying float vDepth;
      varying vec3 vWPos;
      void main() {
        vDepth = aDepth;
        vWPos = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWPos, 1.0);
      }
    `,
    fragmentShader: POOL_FRAG,
    uniforms: {
      uTime: uniforms.uTime,
      uRipple: { value: ripple },
      uPing: { value: 9 },
      uPingAt: { value: new THREE.Vector2() },
    },
  });
}

function poolGeometry(P) {
  const RINGS = 16, SEGS = 40;
  const pos = [], depth = [], idx = [];
  for (let i = 0; i <= RINGS; i++) {
    const rr = P.r * Math.pow(i / RINGS, 0.85);
    for (let j = 0; j <= SEGS; j++) {
      const a = (j / SEGS) * Math.PI * 2;
      const x = P.x + Math.cos(a) * rr, z = P.z + Math.sin(a) * rr;
      pos.push(x, P.level, z);
      depth.push(P.level - terrainHeight(x, z));
    }
  }
  for (let i = 0; i < RINGS; i++) {
    for (let j = 0; j < SEGS; j++) {
      const a = i * (SEGS + 1) + j, b = a + SEGS + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aDepth', new THREE.Float32BufferAttribute(depth, 1));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

// ------------------------------------------------------------------- the cave
export function buildCave(terrainMat, audio) {
  const group = new THREE.Group();
  group.name = 'cave';
  const C = caveInfo();
  if (!C) return { group, update() {}, info: null, insideness: () => 0, setWarm() {}, hearth: null };

  const rand = mulberry32(subSeed('cave'));
  const noise = new Simplex2(subSeed('caveNoise'));
  const { mat: rockMat, glow, warm } = caveRockMaterial();

  // ---- the shell ----
  const { gTop, gBot, rim } = buildShell(C, noise, rockMat);
  const shellTop = new THREE.Mesh(gTop, terrainMat);
  shellTop.name = 'caveShellTop';
  shellTop.castShadow = true;    // this is what puts the cave in shadow
  shellTop.receiveShadow = true;
  const shellIn = new THREE.Mesh(gBot, rockMat);
  shellIn.name = 'caveCeiling';
  shellIn.receiveShadow = true;
  group.add(shellTop, shellIn);
  if (rim) group.add(rim);

  // ---- the floor skin ----
  const gFloor = buildFloor(C, noise);
  if (gFloor) {
    const floor = new THREE.Mesh(gFloor, rockMat);
    floor.name = 'caveFloor';
    floor.receiveShadow = true;
    group.add(floor);
  }

  // ---- dripstone, flowstone, breakdown ----
  const gDress = buildDressing(C, rand, noise);
  if (gDress) {
    markDark(gDress, C, null);
    const dress = new THREE.Mesh(gDress, rockMat);
    dress.name = 'caveDripstone';
    dress.castShadow = false; // all of it is already inside a shadow
    dress.receiveShadow = true;
    group.add(dress);
  }

  // ---- the portal rubble outside the arch ----
  const gPortal = buildPortal(C, rand);
  if (gPortal) {
    markDark(gPortal, C, null);
    const portal = new THREE.Mesh(gPortal, rockMat);
    portal.name = 'cavePortal';
    portal.castShadow = true; // these stand in the sun
    portal.receiveShadow = true;
    group.add(portal);
  }

  // ---- the pool ----
  let pool = null;
  if (C.pool) {
    const mat = poolMaterial();
    const mesh = new THREE.Mesh(poolGeometry(C.pool), mat);
    mesh.name = 'cavePool';
    mesh.renderOrder = 1;
    group.add(mesh);
    pool = { mesh, mat, ...C.pool };
  }

  // ---- glowworms: colonies on the deepest ceilings. Additive points with a
  // hanging silk line each; they douse when something walks under them, and
  // relight once it has gone by. They are also the only light in the back of a
  // cavern, so the rock material reads their brightest colony through uCaveGlow.
  const worms = [];
  const colonies = [];
  {
    const room = {};
    const nCol = C.size === 'shelter' ? 1 : C.size === 'cave' ? 2 : 3;
    for (let i = 0; i < nCol; i++) {
      const ch = C.chambers[Math.min(i, C.chambers.length - 1)];
      for (let tries = 0; tries < 30; tries++) {
        const a = rand() * Math.PI * 2;
        const rr = Math.sqrt(rand()) * ch.r * 0.7;
        const x = ch.x + Math.cos(a) * rr, z = ch.z + Math.sin(a) * rr;
        const r = caveRoom(x, z, room);
        if (!r || r.headroom < 2.4 || !roofed(x, z, r.ceil)) continue;
        colonies.push({
          x, z, y: drawnCeil(noise, x, z, r.ceil) - 0.08,
          floor: r.floor, lit: 1, k: 1,
        });
        break;
      }
    }
    const per = 34;
    const pos = [], col = [], size = [];
    const lPos = [], lCol = [];
    for (const co of colonies) {
      for (let i = 0; i < per; i++) {
        const a = rand() * Math.PI * 2;
        const rr = Math.sqrt(rand()) * (1.6 + rand() * 1.4);
        const x = co.x + Math.cos(a) * rr, z = co.z + Math.sin(a) * rr;
        const r = caveRoom(x, z, room);
        if (!r || r.headroom < 2.0 || !roofed(x, z, r.ceil)) continue;
        // stuck to the DRAWN rock, not the arch it bulges away from
        const y = drawnCeil(noise, x, z, r.ceil) - 0.05 - rand() * 0.10;
        worms.push({
          co, x, y, z,
          ph: rand() * Math.PI * 2,
          rate: 0.25 + rand() * 0.55,
          base: 0.55 + rand() * 0.45,
        });
        pos.push(x, y, z);
        col.push(0.35, 1.0, 0.85);
        size.push(0.09 + rand() * 0.07);
        // the silk line it fishes with
        const len = 0.18 + rand() * 0.7;
        lPos.push(x, y, z, x, y - len, z);
        lCol.push(0.16, 0.42, 0.38, 0.02, 0.06, 0.06);
      }
    }
    if (pos.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setAttribute('aSize', new THREE.Float32BufferAttribute(size, 1));
      const m = new THREE.PointsMaterial({
        size: 0.14, map: glowDotTexture(), transparent: true,
        blending: THREE.AdditiveBlending, depthWrite: false,
        vertexColors: true, sizeAttenuation: true,
      });
      const pts = new THREE.Points(g, m);
      pts.name = 'caveGlowworms';
      pts.frustumCulled = false;
      group.add(pts);
      worms.forEach((w, i) => { w.i = i; });
      worms.colorAttr = g.attributes.color;
      worms.pts = pts;

      const lg = new THREE.BufferGeometry();
      lg.setAttribute('position', new THREE.Float32BufferAttribute(lPos, 3));
      lg.setAttribute('color', new THREE.Float32BufferAttribute(lCol, 3));
      const lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({
        vertexColors: true, transparent: true, opacity: 0.5,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      lines.name = 'caveGlowSilk';
      lines.frustumCulled = false;
      group.add(lines);
      worms.lines = lines;
    }
  }

  // ---- light shafts: the daylight standing in the mouth, and the column
  // dropping through the aven. Additive cards, billboarded about Y.
  const shafts = [];
  {
    const shaftTex = (() => {
      const c = document.createElement('canvas');
      c.width = 32; c.height = 128;
      const x = c.getContext('2d');
      const g = x.createLinearGradient(0, 0, 0, 128);
      g.addColorStop(0, 'rgba(255,252,236,0.55)');
      g.addColorStop(1, 'rgba(255,250,230,0)');
      x.fillStyle = g;
      x.fillRect(0, 0, 32, 128);
      // feather the sides so the card has no edge
      const s = x.createLinearGradient(0, 0, 32, 0);
      s.addColorStop(0, 'rgba(0,0,0,1)');
      s.addColorStop(0.5, 'rgba(0,0,0,0)');
      s.addColorStop(1, 'rgba(0,0,0,1)');
      x.globalCompositeOperation = 'destination-out';
      x.fillStyle = s;
      x.fillRect(0, 0, 32, 128);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    })();
    const mkShaft = (geo, x, y, z, billboard, near) => {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
        map: shaftTex, transparent: true, blending: THREE.AdditiveBlending,
        depthWrite: false, side: THREE.DoubleSide, opacity: 0,
      }));
      m.position.set(x, y, z);
      m.renderOrder = 3;
      m.name = 'caveShaft';
      group.add(m);
      shafts.push({ mesh: m, billboard, near, x, z });
      return m;
    };
    if (C.aven) {
      // The aven's column of daylight is a CONE, not a card, and it is drawn
      // strictly inside the aven's own void — narrowing upward exactly as the
      // shaft does. A card here poked out through the chamber's rock and read
      // as a bright shard hanging in the dark.
      const h = C.aven.top - C.aven.f;
      const geo = new THREE.CylinderGeometry(
        C.aven.r * 0.78, C.aven.r * 0.34, h, 14, 1, true
      );
      // the texture runs bright at the top (the sky end) down to nothing
      geo.rotateX(Math.PI);
      mkShaft(geo, C.aven.x, C.aven.f + h * 0.5, C.aven.z, false, C.aven.r + 9);
    }
    // and the daylight standing in the mouth, seen from inside: a card across
    // the arch, well inside the aperture so it has no rock to cut through
    const mh = Math.max(C.st[2].h * 0.9, 2.2);
    mkShaft(new THREE.PlaneGeometry(C.st[2].w * 1.5, mh),
      C.mouth.x + C.mouth.inx * 2.2, C.mouth.y + mh * 0.42,
      C.mouth.z + C.mouth.inz * 2.2, true, 26);
  }

  // ---- the drips: water coming off the ceiling all day, every day ----
  const drips = [];
  {
    const room = {};
    const pos = [];
    for (let i = 0; i < 16; i++) {
      for (let tries = 0; tries < 20; tries++) {
        const ch = C.chambers[Math.floor(rand() * C.chambers.length)];
        const a = rand() * Math.PI * 2;
        const rr = Math.sqrt(rand()) * ch.r * 0.85;
        const x = ch.x + Math.cos(a) * rr, z = ch.z + Math.sin(a) * rr;
        const r = caveRoom(x, z, room);
        if (!r || r.headroom < 2.2 || !roofed(x, z, r.ceil)) continue;
        const ct = drawnCeil(noise, x, z, r.ceil) - 0.06;
        drips.push({
          x, z, top: ct, floor: r.floor,
          y: ct, v: 0, wait: rand() * 4.5, period: 1.6 + rand() * 5,
        });
        pos.push(x, ct, z);
        break;
      }
    }
    if (pos.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      const m = new THREE.PointsMaterial({
        size: 0.05, color: 0xcfe4e6, map: glowDotTexture(),
        transparent: true, opacity: 0.75, depthWrite: false,
        blending: THREE.AdditiveBlending, sizeAttenuation: true,
      });
      const pts = new THREE.Points(g, m);
      pts.name = 'caveDrips';
      pts.frustumCulled = false;
      group.add(pts);
      drips.attr = g.attributes.position;
      drips.pts = pts;
    }
  }

  // ---- the green lip of the arch, and the people who came before ----
  buildThreshold(C, rand, group, noise);
  const traces = buildTraces(C, rand, group, rockMat, noise);

  // ---- the hearth: the cold ring, waiting for somebody to carry fire in ----
  // Lit from a brand (torch.js), it burns for the rest of the island: the
  // shared flame rig at four-fifths size, no light in the scene, its glow on
  // the rock through warm slot 0. Sparks die at the ceiling and the smoke
  // pools under it; there is no wind in here to lean either.
  let hearth = null;
  if (traces) {
    const rig = flameRig({ scale: 0.8, embers: 28, smoke: 4 });
    const heart = new THREE.Vector3(traces.x, traces.floor + 0.02, traces.z);
    rig.flames.position.copy(heart);
    rig.flames.name = 'caveHearthFlames';
    rig.embers.name = 'caveHearthEmbers';
    rig.smokes.name = 'caveHearthSmoke';
    rig.flames.visible = rig.embers.visible = rig.smokes.visible = false;
    group.add(rig.flames, rig.embers, rig.smokes);
    hearth = {
      heart, rig,
      ceil: drawnCeil(noise, traces.x, traces.z, traces.ceil),
      heat: 0, // 0 cold → 1 burning (set by light(), never decays)
      k: 0,    // drawn: catches over a second, then holds
    };
  }

  // ---- the life ----
  const crickets = buildCrickets(C, rand);
  if (crickets) group.add(crickets.mesh);
  const crab = buildPaleCrab(C, rand);
  if (crab) group.add(crab.group);
  const olm = pool ? buildOlm(pool, rand) : null;
  if (olm) group.add(olm.group);

  // --------------------------------------------------------------- the tick
  const _v = new THREE.Vector3();
  let camIn = 0;          // 0 outside → 1 deep in, smoothed
  const room = {};
  let dripPing = 9;
  let dripHush = 0;       // seconds until the next plink is allowed to speak

  function update(t, dt, player, camera) {
    // how far into the cave the eye is: everything below is gated on it, and
    // out on the beach the whole cave costs one distance check
    const p = player.pos;
    const near = Math.hypot(p.x - C.x, p.z - C.z) < C.rad + 26;
    let want = 0;
    if (near) {
      const r = caveRoom(p.x, p.z, room);
      if (r && p.y - 1.66 < r.ceil) {
        probe(C, p.x, p.z, _probe);
        want = darkness(C, p.x, p.y - 1.66, p.z, _probe.s);
      }
    }
    camIn += (want - camIn) * Math.min(dt * 2.2, 1);
    const active = near || camIn > 0.01;

    // the shafts: only there while the sun is up, and only worth drawing when
    // somebody is close enough to stand in one
    const sun = uniforms.uSunI.value;
    for (const s of shafts) {
      const d = Math.hypot(p.x - s.x, p.z - s.z);
      // the mouth's standing daylight is what the arch looks like from WITHIN;
      // from outside the same card reads as a pane of glass in the doorway
      const inOnly = s.billboard && camIn < 0.12;
      s.mesh.visible = active && sun > 0.05 && d < s.near && !inOnly;
      if (!s.mesh.visible) continue;
      // faint: a shaft of light is dust in the air, not a lamp
      s.mesh.material.opacity = 0.11 * Math.min(sun * 1.4, 1)
        * (1 - sstep(s.near * 0.6, s.near, d));
      if (s.billboard && camera) {
        s.mesh.rotation.y = Math.atan2(camera.position.x - s.mesh.position.x,
          camera.position.z - s.mesh.position.z);
      }
    }

    if (!active) {
      if (worms.pts) worms.pts.visible = false;
      if (worms.lines) worms.lines.visible = false;
      if (drips.pts) drips.pts.visible = false;
      if (crickets) crickets.mesh.visible = false;
      if (crab) crab.group.visible = false;
      if (olm) olm.group.visible = false;
      if (hearth) hearth.rig.flames.visible = hearth.rig.embers.visible = hearth.rig.smokes.visible = false;
      glow.value.w = 0;
      return;
    }
    if (worms.pts) worms.pts.visible = true;
    if (worms.lines) worms.lines.visible = true;
    if (drips.pts) drips.pts.visible = true;
    if (crickets) crickets.mesh.visible = true;
    if (crab) crab.group.visible = true;
    if (olm) olm.group.visible = true;

    // ---- glowworms ----
    if (worms.colorAttr) {
      let bright = 0, bx = 0, by = 0, bz = 0;
      for (const co of colonies) {
        // a colony douses when something big walks under it
        const d = Math.hypot(p.x - co.x, p.z - co.z);
        const scare = 1 - sstep(2.2, 6.5, d);
        co.k += ((1 - scare) - co.k) * Math.min(dt * (scare > 0.5 ? 5 : 0.35), 1);
        if (co.k > bright) { bright = co.k; bx = co.x; by = co.y; bz = co.z; }
      }
      const arr = worms.colorAttr.array;
      for (const w of worms) {
        // each larva breathes at its own rate; the colony gate rides on top
        const b = w.base * (0.55 + 0.45 * Math.sin(t * w.rate + w.ph)) * w.co.k;
        arr[w.i * 3] = 0.30 * b;
        arr[w.i * 3 + 1] = 1.00 * b;
        arr[w.i * 3 + 2] = 0.86 * b;
      }
      worms.colorAttr.needsUpdate = true;
      worms.lines.material.opacity = 0.42 * bright;
      glow.value.set(bx, by - 0.6, bz, 0.30 * bright);
    }

    // ---- the hearth ----
    if (hearth) {
      const h = hearth;
      h.k += (h.heat - h.k) * Math.min(dt * 1.2, 1);
      const on = h.k > 0.02;
      h.rig.flames.visible = h.rig.embers.visible = h.rig.smokes.visible = on;
      if (on) {
        // the campfires' flicker, so the two fires you can stand at agree
        const fl = 0.72 + 0.28 * Math.sin(t * 11.3 + Math.sin(t * 7.1) * 2.2)
          + 0.12 * Math.sin(t * 23.7);
        h.rig.update(t, dt, h.k, h.heart, {
          ceil: h.ceil, wind: 0, smokeGate: Math.min(h.k * 6, 1),
        });
        warm.value[0].set(h.heart.x, h.heart.y + 0.45, h.heart.z, h.k * fl * 0.9);
      } else {
        warm.value[0].w = 0;
      }
    }

    // ---- drips ----
    if (drips.attr) {
      const arr = drips.attr.array;
      dripPing += dt;
      dripHush -= dt;
      for (let i = 0; i < drips.length; i++) {
        const d = drips[i];
        if (d.wait > 0) {
          d.wait -= dt;
          arr[i * 3 + 1] = d.top; // beading, still on the rock
          continue;
        }
        d.v += 9.8 * dt;
        d.y -= d.v * dt;
        if (d.y <= d.floor + 0.02) {
          d.y = d.top; d.v = 0; d.wait = d.period;
          const inPool = pool && Math.hypot(d.x - pool.x, d.z - pool.z) < pool.r;
          if (inPool) {
            pool.mat.uniforms.uPing.value = 0;
            pool.mat.uniforms.uPingAt.value.set(d.x, d.z);
          }
          // The plink, and the chamber answering it — but not every landing:
          // sixteen drips on short periods played four plinks a second, which
          // is a metronome, not a cave. A shared hush keeps the sound down to
          // an occasional answer out of the dark (every drop still FALLS —
          // only the sound is rationed; a landing in the pool always speaks,
          // since its ring is watched for).
          if (audio && dripHush <= 0 && (inPool || Math.random() < 0.55)) {
            audio.drip(d.x, d.z, inPool ? 0.7 : 0.32,
              Math.min((d.top - d.floor) / 9, 1) * 0.6 + 0.4);
            dripHush = 4 + Math.random() * 5;
          }
        }
        arr[i * 3] = d.x;
        arr[i * 3 + 1] = d.y;
        arr[i * 3 + 2] = d.z;
      }
      drips.attr.needsUpdate = true;
    }
    if (pool) pool.mat.uniforms.uPing.value += dt;

    if (crickets) crickets.update(t, dt, player, audio);
    if (crab) crab.update(t, dt, player);
    if (olm) olm.update(t, dt, player);
  }
  const _probe = { d: 0, f: 0, s: 0 };

  return {
    group, update,
    info: C,
    // how deep in the dark the player is standing (0 outside): the bats read
    // it, and so does the chart's "you are here"
    insideness: () => camIn,
    colonies,
    // the brand's light on the rock (warm slot 1): world position + 0..1.
    // torch.js writes it every frame, zero included — a slot left set keeps
    // glowing after the brand is out
    setWarm(x, y, z, k) { warm.value[1].set(x, y, z, k); },
    // the cold ring as a fire the brand can light and, once lit, be taken
    // from: the same shape the campfires expose (pos, fireK, where), so the
    // ear's fire list and the brand's reach test take it as one of them
    hearth: hearth ? {
      pos: hearth.heart,
      where: 'cave',
      fireK: () => hearth.k,
      lit: () => hearth.heat > 0.5,
      light() { hearth.heat = 1; },
    } : null,
  };
}

// -------------------------------------------------------------------- the life
// Cave crickets: a colony on the damp rock, sitting still until something big
// comes past, then all of them at once in every direction. Instanced, so forty
// of them cost one draw call, and the antennae wave in the vertex shader.
function buildCrickets(C, rand) {
  const room = {};
  // Seeded headcount per cave size. The colony once looked far thinner than
  // these numbers: half the bugs were parked behind the drawn wall (see the
  // perch hunt below) — with every bug actually visible, this is plenty.
  const COUNT = (C.size === 'shelter' ? 12 : C.size === 'cave' ? 20 : 29)
    + Math.floor(rand() * (C.size === 'shelter' ? 6 : C.size === 'cave' ? 9 : 11));
  const { geo, mat } = buildCricketMesh(COUNT, rand);
  const mesh = new THREE.InstancedMesh(geo, mat, COUNT);
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.name = 'caveCrickets';

  // They perch toward the walls, not the middle of the floor — the hunt walks
  // outward from the axis until the headroom runs low, then steps BACK a
  // stride. The stop line is the ANALYTIC void, and the drawn wall folds up
  // to ~0.75m either side of it (the shell rides the terrain's 1.5m
  // triangles), so a bug parked at the analytic edge stood behind the
  // visible rock in roughly every other cell.
  const bugs = [];
  let guard = 0;
  while (bugs.length < COUNT && guard++ < COUNT * 20) {
    const ch = C.chambers[Math.floor(rand() * C.chambers.length)];
    const a = rand() * Math.PI * 2;
    let bx = ch.x, bz = ch.z, px = ch.x, pz = ch.z, ok = false;
    for (let k = 1; k <= 26; k++) {
      const x = ch.x + Math.cos(a) * k * 0.4, z = ch.z + Math.sin(a) * k * 0.4;
      const r = caveRoom(x, z, room);
      if (!r || r.headroom < 1.6) { ok = k > 3; break; }
      px = bx; pz = bz;
      bx = x; bz = z;
    }
    if (!ok) continue;
    const r = caveRoom(px, pz, room);
    if (!r || !roofed(px, pz, r.ceil)) continue;
    bugs.push({
      // low on the rock: the floor, the rubble, the first reach of the wall.
      // Perches a metre up read fine at the analytic edge but float in
      // mid-air a stride inside it.
      x: px, z: pz, y: r.floor + 0.01 + rand() * rand() * Math.min(r.headroom * 0.25, 0.6),
      yaw: rand() * Math.PI * 2,
      scale: 0.8 + rand() * 0.5,
      hop: 0, hx: 0, hz: 0, hy: 0, sx: px, sz: pz, rest: rand() * 6,
      floor: r.floor, ceil: r.ceil,
    });
  }
  mesh.count = bugs.length;

  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion();
  const _e = new THREE.Euler(0, 0, 0, 'YXZ'), _v = new THREE.Vector3(), _s = new THREE.Vector3();
  const place = () => {
    for (let i = 0; i < bugs.length; i++) {
      const b = bugs[i];
      _e.set(0, b.yaw, 0);
      _q.setFromEuler(_e);
      _v.set(b.x, b.y + b.hy, b.z);
      _s.setScalar(b.scale);
      _m.compose(_v, _q, _s);
      mesh.setMatrixAt(i, _m);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  place();

  function update(t, dt, player, audio) {
    const px = player.pos.x, pz = player.pos.z;
    let moved = false;
    for (const b of bugs) {
      if (b.hop > 0) {
        // mid-hop: a flat ballistic arc, and it lands facing the way it went
        b.hop -= dt;
        const u = 1 - Math.max(b.hop, 0) / 0.42;
        b.x += b.hx * dt;
        b.z += b.hz * dt;
        b.hy = Math.sin(Math.min(u, 1) * Math.PI) * 0.22;
        if (b.hop <= 0) {
          b.hy = 0;
          const r = caveRoom(b.x, b.z, room);
          if (!r || r.headroom < 1.4 || !roofed(b.x, b.z, r.ceil)) {
            // the backstop for a hop the launch check somehow let through:
            // back to the takeoff spot, facing the other way
            b.x = b.sx; b.z = b.sz;
            b.yaw += Math.PI;
          } else {
            b.y = Math.min(Math.max(b.y, r.floor + 0.01), r.ceil - 0.05);
          }
        }
        moved = true;
        continue;
      }
      const d2 = (b.x - px) ** 2 + (b.z - pz) ** 2;
      if (d2 < 3.0 * 3.0 && b.rest <= 0) {
        // Away from whatever that was, and no two of them agree on where —
        // but a hop is only taken if its LANDING and its midpoint both sit
        // well inside the void. Landing-only checks (and before that, no
        // check at all) sent bugs arcing straight through the drawn wall:
        // the analytic void reaches ~0.75m past the visible rock, so a
        // clear-looking target can still be behind stone. A bug with no
        // clear line just cowers where it is.
        const base = Math.atan2(b.z - pz, b.x - px);
        let launched = false;
        for (let tries = 0; tries < 5 && !launched; tries++) {
          const away = base + (Math.random() - 0.5) * (2.2 + tries * 1.0);
          const sp = 1.7 + Math.random() * 1.8;
          const tx = b.x + Math.cos(away) * sp * 0.42;
          const tz = b.z + Math.sin(away) * sp * 0.42;
          const rT = caveRoom(tx, tz, room);
          if (!rT || rT.headroom < 1.5 || !roofed(tx, tz, rT.ceil)) continue;
          const rM = caveRoom((b.x + tx) * 0.5, (b.z + tz) * 0.5, room);
          if (!rM || rM.headroom < 1.2) continue;
          b.sx = b.x; b.sz = b.z;
          b.hx = Math.cos(away) * sp;
          b.hz = Math.sin(away) * sp;
          b.yaw = Math.atan2(b.hx, b.hz);
          b.hop = 0.42;
          launched = true;
        }
        b.rest = launched ? 1.2 + Math.random() * 2.5 : 0.5 + Math.random();
        moved = true;
        // per-bug chirp odds shrink as the colony grows, so a scatter of a
        // hundred is the same chorus a scatter of thirty was, not a wall
        if (audio && launched && Math.random() < Math.min(0.45, 16 / COUNT)) audio.cricket(b.x, b.z);
      } else if (b.rest > 0) {
        b.rest -= dt;
      }
    }
    if (moved) place();
  }

  return { mesh, update, count: bugs.length };
}

// The pale crab: the same crab that works the beach, minus every scrap of
// colour, picking over the guano under the roost. It never leaves the floor
// and it never leaves the dark, and it backs off if you come at it.
function buildPaleCrab(C, rand) {
  const room = {};
  const ch = C.chambers[C.chambers.length - 1];
  let home = null;
  for (let tries = 0; tries < 30; tries++) {
    const a = rand() * Math.PI * 2;
    const rr = Math.sqrt(rand()) * ch.r * 0.8;
    const x = ch.x + Math.cos(a) * rr, z = ch.z + Math.sin(a) * rr;
    const r = caveRoom(x, z, room);
    if (!r || r.headroom < 1.6 || !roofed(x, z, r.ceil)) continue;
    home = { x, z };
    break;
  }
  if (!home) return null;

  const parts = buildCrab(new THREE.Color(0xe8e0d6));
  const g = parts.group;
  g.name = 'caveCrab';
  g.scale.setScalar(1.15);
  const st = {
    x: home.x, z: home.z, yaw: rand() * Math.PI * 2,
    vx: 0, vz: 0, gait: 0, target: 0, wait: 0,
  };

  function update(t, dt, player) {
    const px = player.pos.x, pz = player.pos.z;
    const d = Math.hypot(st.x - px, st.z - pz);
    let sp = 0;
    if (d < 2.6) {
      // sideways and away, the way a crab does it
      const away = Math.atan2(st.z - pz, st.x - px);
      st.yaw += Math.atan2(Math.sin(away + Math.PI / 2 - st.yaw),
        Math.cos(away + Math.PI / 2 - st.yaw)) * Math.min(dt * 4, 1);
      sp = 0.5;
    } else {
      st.wait -= dt;
      if (st.wait <= 0) {
        st.wait = 1.5 + Math.random() * 4;
        st.target = Math.random() * Math.PI * 2;
      }
      st.yaw += Math.atan2(Math.sin(st.target - st.yaw),
        Math.cos(st.target - st.yaw)) * Math.min(dt * 1.2, 1);
      sp = st.wait > 1 ? 0.16 : 0;
    }
    // never out of the chamber, and never up a wall
    const nx = st.x + Math.cos(st.yaw) * sp * dt * 3;
    const nz = st.z + Math.sin(st.yaw) * sp * dt * 3;
    const r = caveRoom(nx, nz, room);
    if (r && r.headroom > 1.5) { st.x = nx; st.z = nz; }
    else st.target = st.yaw + Math.PI;
    st.gait += sp * dt * 26;
    g.position.set(st.x, terrainHeight(st.x, st.z) + 0.075, st.z);
    g.rotation.y = st.yaw;
    // the same hip-pivot gait the beach crabs walk on
    for (const l of parts.legs) {
      l.hip.rotation.z = Math.sin(st.gait + l.phase) * 0.26 * (sp > 0 ? 1 : 0.08);
    }
  }

  return { group: g, update };
}

// The olm, drifting in the pool. Nothing in here is in a hurry: it holds
// station, sculls a metre, holds again, and flares its gills every so often
// because that is how it breathes. Come near and it slides under the far bank.
function buildOlm(pool, rand) {
  const o = buildOlmMesh(rand);
  const g = o.group;
  g.name = 'caveOlm';
  g.scale.setScalar(1.0);
  const st = {
    x: pool.x, z: pool.z, yaw: rand() * Math.PI * 2, sp: 0,
    wait: rand() * 4, tYaw: 0, y: pool.level - 0.12,
  };

  function update(t, dt, player) {
    const d = Math.hypot(player.pos.x - st.x, player.pos.z - st.z);
    st.wait -= dt;
    if (st.wait <= 0) {
      st.wait = 2.5 + Math.random() * 6;
      st.tYaw = Math.random() * Math.PI * 2;
      st.sp = 0.10 + Math.random() * 0.16;
    }
    if (d < 2.2) {
      // for the far side of the pool, and quicker than it ever moves otherwise
      const away = Math.atan2(st.z - player.pos.z, st.x - player.pos.x);
      st.tYaw = away;
      st.sp = 0.34;
      st.wait = Math.max(st.wait, 1.2);
    }
    st.yaw += Math.atan2(Math.sin(st.tYaw - st.yaw), Math.cos(st.tYaw - st.yaw))
      * Math.min(dt * 1.6, 1);
    st.sp *= 1 - Math.min(dt * 0.8, 0.6);
    let nx = st.x + Math.cos(st.yaw) * st.sp * dt * 6;
    let nz = st.z + Math.sin(st.yaw) * st.sp * dt * 6;
    // the pool's rim is the whole world
    const rr = Math.hypot(nx - pool.x, nz - pool.z);
    if (rr > pool.r * 0.72) {
      st.tYaw = Math.atan2(pool.z - st.z, pool.x - st.x) + (Math.random() - 0.5) * 1.4;
      nx = st.x; nz = st.z;
    }
    st.x = nx; st.z = nz;
    // it lies just under the surface, rocking with its own sculling
    const floor = terrainHeight(st.x, st.z);
    st.y = Math.max(floor + 0.035, pool.level - 0.055 - Math.sin(t * 0.5) * 0.012);
    g.position.set(st.x, st.y, st.z);
    g.rotation.set(0, -st.yaw + Math.PI / 2, Math.sin(t * 2.2) * 0.06 * (0.3 + st.sp * 3));
    // the body sculls IN the skin: effort feeds the shader's traveling wave,
    // and the animal itself only whispers a yaw — swinging the whole olm
    // left and right read as a toy on a stick
    o.swim.value += (Math.min(st.sp * 3.2, 1) - o.swim.value) * Math.min(dt * 3, 1);
    o.body.rotation.y = Math.sin(t * 2.4) * 0.03 * (0.5 + o.swim.value);
    // and the gills flare, slowly, on their own clock
    const flare = 0.5 + 0.5 * Math.sin(t * 0.42);
    o.ruff.scale.setScalar(0.9 + flare * 0.24);
  }

  return { group: g, update };
}

// ---------------------------------------------------------------- the threshold
// The one band of a cave that is neither cave nor hillside: the last two metres
// of daylight, where the rock stays wet and nothing dries out. Moss on the
// stone, ferns in every crack, and a few broad leaves reaching back out for the
// light. It is what makes the arch read as a mouth rather than a hole — a cave
// with a green lip on it looks lived in, and a bare one looks like a doorway in
// a wall.
function buildThreshold(C, rand, group, noise) {
  const room = {};
  const cards = [];
  const fernTex = fernFrondTexture();
  const leaf = bigLeafTexture(); // { map, normalMap }, not a bare texture
  // Moss on wet stone. A flat disc lying on the rock reads as a decal whatever
  // colour it is, so each patch is a shallow DOME instead — it catches the
  // light on top and falls away at the rim, which is what a cushion of moss
  // does. The limestone's own map gives it grain; the tint is a real moss green
  // rather than the near-black a dark tint times a grey map comes out as.
  const mossMat = new THREE.MeshStandardMaterial({
    map: caveRockTextures().map,
    color: 0x7f9a54, roughness: 0.94,
    vertexColors: true,
  });

  // moss: flat patches lying on the rock, brightest at the arch and gone a few
  // metres in (it needs the light as much as the wet)
  {
    const parts = [];
    for (let i = 0; i < 34; i++) {
      // somewhere within a few metres of the arch, inside the plan
      const along = (rand() - 0.35) * 9;
      const across = (rand() - 0.5) * 8;
      const x = C.mouth.x + C.mouth.inx * along - C.mouth.inz * across;
      const z = C.mouth.z + C.mouth.inz * along + C.mouth.inx * across;
      const r = caveRoom(x, z, room);
      if (!r) continue;
      const rr = 0.16 + rand() * 0.34;
      // a shallow cap of a sphere: a cushion, not a coin
      const g = new THREE.SphereGeometry(rr, 9, 3, 0, Math.PI * 2, 0, Math.PI * 0.44);
      const gp = g.attributes.position;
      for (let v = 0; v < gp.count; v++) {
        const j = 0.75 + rand() * 0.5;
        gp.setXYZ(v, gp.getX(v) * j, gp.getY(v) * 0.30, gp.getZ(v) * j);
      }
      g.computeVertexNormals();
      g.rotateY(rand() * 6.28);
      const uv = g.attributes.uv;
      for (let v = 0; v < uv.count; v++) {
        uv.setXY(v, (x + gp.getX(v)) / 1.4, (z + gp.getZ(v)) / 1.4);
      }
      g.translate(x, terrainHeight(x, z) - rr * 0.12, z);
      const n = gp.count;
      const col = new Float32Array(n * 3);
      // moss needs the light as much as the wet: it thins out as the light does
      const lit = 1 - sstep(0, 6, Math.max(along, 0));
      for (let v = 0; v < n; v++) {
        const k = (0.72 + lit * 0.45) * (0.88 + noise.fbm(x * 1.7 + v, z * 1.7, 2) * 0.24);
        // gray-green, not billiard felt: moss on limestone is half stone dust
        col[v * 3] = k * 0.96;
        col[v * 3 + 1] = k * 1.03;
        col[v * 3 + 2] = k * 0.82;
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      parts.push(flat(g));
    }
    if (parts.length) {
      const moss = new THREE.Mesh(mergeGeometries(parts), mossMat);
      moss.name = 'caveMoss';
      moss.receiveShadow = true;
      group.add(moss);
    }
  }

  // ferns and broad leaves: alpha-tested cards, crossed in pairs so they read
  // from any bearing, standing in the wet at the lip of the arch
  const plantMat = (map, normalMap) => new THREE.MeshStandardMaterial({
    map, normalMap, transparent: true, alphaTest: 0.45, side: THREE.DoubleSide,
    roughness: 0.72, color: 0x9fbf78,
  });
  const fernM = plantMat(fernTex, null);
  const leafM = plantMat(leaf.map, leaf.normalMap);
  const plants = new THREE.Group();
  plants.name = 'caveThresholdPlants';
  for (let i = 0; i < 26; i++) {
    const along = (rand() - 0.55) * 8;
    const across = (rand() - 0.5) * 7.5;
    const x = C.mouth.x + C.mouth.inx * along - C.mouth.inz * across;
    const z = C.mouth.z + C.mouth.inz * along + C.mouth.inx * across;
    const r = caveRoom(x, z, room);
    if (!r) continue;
    // nothing grows in the dark: three metres past the arch is the end of it
    if (along > 3.2) continue;
    const fern = rand() < 0.65;
    const h = fern ? 0.30 + rand() * 0.34 : 0.22 + rand() * 0.24;
    const y = terrainHeight(x, z);
    const g = new THREE.Group();
    for (const a of [0, Math.PI / 2]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(h * 1.5, h), fern ? fernM : leafM);
      m.rotation.y = a;
      m.position.y = h * 0.5;
      g.add(m);
    }
    g.position.set(x, y, z);
    g.rotation.y = rand() * 6.28;
    g.rotation.z = (rand() - 0.5) * 0.3;
    plants.add(g);
  }
  if (plants.children.length) group.add(plants);
}

// -------------------------------------------------------------- human traces
// Sparse and old: a ring of fire-blacked stones with cold charcoal in it.
// Somebody sheltered here once. Nothing says who.
function buildTraces(C, rand, group, rockMat, noise) {
  const ch = C.chambers[0];
  const room = {};
  // a spot back from the arch but still within sight of it
  let site = null;
  for (let tries = 0; tries < 24; tries++) {
    const a = rand() * Math.PI * 2;
    const rr = Math.sqrt(rand()) * ch.r * 0.7;
    const x = ch.x + Math.cos(a) * rr, z = ch.z + Math.sin(a) * rr;
    const r = caveRoom(x, z, room);
    if (!r || r.headroom < 2.1 || !roofed(x, z, r.ceil)) continue;
    if (C.pool && Math.hypot(x - C.pool.x, z - C.pool.z) < C.pool.r + 1.2) continue;
    site = { x, z, floor: r.floor, ceil: r.ceil };
    break;
  }
  if (!site) return null;

  // the fire ring
  {
    const parts = [];
    const n = 7 + Math.floor(rand() * 4);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rand() * 0.2;
      const rr = 0.42 + rand() * 0.09;
      const s = 0.10 + rand() * 0.09;
      const g = new THREE.IcosahedronGeometry(s, 0);
      jitterRock(g, rand() * 87.3, 0.7, 0.5,
        0.8 + rand() * 0.4, 0.6 + rand() * 0.4, 0.8 + rand() * 0.4);
      g.translate(site.x + Math.cos(a) * rr, site.floor + s * 0.5, site.z + Math.sin(a) * rr);
      parts.push(flat(g));
    }
    const geo = mergeGeometries(parts);
    markDark(geo, C, new THREE.Color(0.62, 0.58, 0.55));
    const ring = new THREE.Mesh(geo, rockMat);
    ring.name = 'caveFireRing';
    ring.receiveShadow = true;
    group.add(ring);

    // cold charcoal and ash in the middle of it
    const ash = new THREE.Mesh(
      new THREE.CircleGeometry(0.36, 16),
      new THREE.MeshStandardMaterial({ color: 0x1b1815, roughness: 0.95 })
    );
    ash.rotation.x = -Math.PI / 2;
    ash.position.set(site.x, site.floor + 0.03, site.z);
    group.add(ash);
    const sticks = [];
    for (let i = 0; i < 5; i++) {
      const a = rand() * Math.PI * 2;
      const l = 0.14 + rand() * 0.2;
      sticks.push(tube(
        site.x + Math.cos(a) * 0.05, site.floor + 0.04, site.z + Math.sin(a) * 0.05,
        site.x + Math.cos(a) * (0.05 + l), site.floor + 0.05 + rand() * 0.03,
        site.z + Math.sin(a) * (0.05 + l), 0.018, 0.013, 5
      ));
    }
    const cg = mergeGeometries(sticks.map(flat));
    const char = new THREE.Mesh(cg, new THREE.MeshStandardMaterial({
      color: 0x231f1b, roughness: 0.98,
    }));
    char.name = 'caveCharcoal';
    group.add(char);
  }
  return site;
}

// -------------------------------------------------------- the /components bench
// The cave dresses itself off its own geometry — every stalactite knows how
// high the ceiling was where it grew — so a specimen cannot be built out of
// thin air. Instead the bench regrows islands until one hands over a chamber
// worth looking at, lifts the piece out of it, and slides it to the studio
// origin. Same builders, same numbers, same rock: what you judge here is what
// is hanging out there.
export function caveSpecimens(rand, reseedWorld, kind) {
  const group = new THREE.Group();
  group.name = 'caveSpecimen';
  let C = null, ch = null;
  for (let i = 0; i < 24 && !ch; i++) {
    reseedWorld(rand);
    C = caveInfo();
    if (!C) continue;
    // a chamber with standing room and rock over it, or keep rolling
    ch = C.chambers.find((q) => {
      const r = caveRoom(q.x, q.z);
      return r && r.headroom > 2.8 && roofed(q.x, q.z, r.ceil);
    }) || null;
  }
  if (!ch) return { group, setDark() {}, tick() {} };

  const noise = new Simplex2(subSeed('caveNoise'));
  const { mat: rockMat, glow, warm } = caveRockMaterial();
  const room = caveRoom(ch.x, ch.z);
  // everything is built where the cave really put it, then slid to the origin
  const slide = new THREE.Group();
  slide.position.set(-ch.x, -room.floor, -ch.z);
  group.add(slide);

  let darkAttrs = [];
  const tick = () => {};

  if (kind === 'dripstone') {
    const g = buildDressing(C, rand, noise);
    if (g) {
      markDark(g, C, null);
      const m = new THREE.Mesh(g, rockMat);
      slide.add(m);
      darkAttrs.push(g.getAttribute('aDark'));
    }
    // and the floor under it, so the stalagmites are standing on something
    const fg = buildFloor(C, noise);
    if (fg) {
      slide.add(new THREE.Mesh(fg, rockMat));
      darkAttrs.push(fg.getAttribute('aDark'));
    }
    // the ceiling they hang from
    const { gBot } = buildShell(C, noise, rockMat);
    slide.add(new THREE.Mesh(gBot, rockMat));
    darkAttrs.push(gBot.getAttribute('aDark'));
    const base = darkAttrs.map((a) => Float32Array.from(a.array));
    return {
      group,
      // the bench's two poses are the two ends of the cave's own dark ramp
      setDark(k) {
        for (let i = 0; i < darkAttrs.length; i++) {
          const a = darkAttrs[i], b = base[i];
          for (let v = 0; v < a.count; v++) a.array[v] = k > 0.5 ? Math.max(b[v], 0.92) : Math.min(b[v], 0.12);
          a.needsUpdate = true;
        }
      },
      tick,
    };
  }

  if (kind === 'glowworms') {
    // one colony, its silk, and the piece of ceiling it is stuck to
    const { gBot } = buildShell(C, noise, rockMat);
    slide.add(new THREE.Mesh(gBot, rockMat));
    const pts = [], cols = [], lPos = [], lCol = [], worms = [];
    for (let i = 0; i < 46; i++) {
      const a = rand() * Math.PI * 2;
      const rr = Math.sqrt(rand()) * 2.2;
      const x = ch.x + Math.cos(a) * rr, z = ch.z + Math.sin(a) * rr;
      const r = caveRoom(x, z);
      if (!r || r.headroom < 2.2) continue;
      const y = drawnCeil(noise, x, z, r.ceil) - 0.05 - rand() * 0.10;
      worms.push({ i: worms.length, ph: rand() * Math.PI * 2, rate: 0.25 + rand() * 0.55,
        base: 0.55 + rand() * 0.45 });
      pts.push(x, y, z);
      cols.push(0.3, 1, 0.86);
      const len = 0.18 + rand() * 0.7;
      lPos.push(x, y, z, x, y - len, z);
      lCol.push(0.16, 0.42, 0.38, 0.02, 0.06, 0.06);
    }
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    pg.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    const p = new THREE.Points(pg, new THREE.PointsMaterial({
      size: 0.14, map: glowDotTexture(), transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false,
      vertexColors: true, sizeAttenuation: true,
    }));
    p.frustumCulled = false;
    slide.add(p);
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(lPos, 3));
    lg.setAttribute('color', new THREE.Float32BufferAttribute(lCol, 3));
    const lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, opacity: 0.45,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    lines.frustumCulled = false;
    slide.add(lines);
    const col = pg.attributes.color;
    let lit = 1;
    return {
      group,
      setDark() {},
      tick(t, dt, want) {
        lit += ((want ?? 1) - lit) * Math.min(dt * (want ? 0.6 : 5), 1);
        for (const w of worms) {
          const b = w.base * (0.55 + 0.45 * Math.sin(t * w.rate + w.ph)) * lit;
          col.array[w.i * 3] = 0.3 * b;
          col.array[w.i * 3 + 1] = 1.0 * b;
          col.array[w.i * 3 + 2] = 0.86 * b;
        }
        col.needsUpdate = true;
        lines.material.opacity = 0.45 * lit;
        glow.value.set(ch.x, room.ceil - 0.6, ch.z, 0.3 * lit);
      },
    };
  }

  // the pool: it needs a dish in the floor, so the bench keeps rolling until
  // an island grows one
  let P = C.pool;
  for (let i = 0; i < 24 && !P; i++) {
    reseedWorld(rand);
    C = caveInfo();
    P = C && C.pool;
  }
  if (!P) return { group, setDark() {}, tick() {} };
  slide.position.set(-P.x, -P.level, -P.z);
  const fg = buildFloor(C, noise);
  if (fg) slide.add(new THREE.Mesh(fg, rockMat));
  const mat = poolMaterial();
  const mesh = new THREE.Mesh(poolGeometry(P), mat);
  mesh.renderOrder = 1;
  slide.add(mesh);
  let ping = 9;
  return {
    group,
    setDark() {},
    tick(t, dt, dripping) {
      ping += dt;
      if (dripping && ping > 2.4) {
        ping = 0;
        mat.uniforms.uPingAt.value.set(
          P.x + (Math.random() - 0.5) * P.r,
          P.z + (Math.random() - 0.5) * P.r
        );
      }
      mat.uniforms.uPing.value = ping;
    },
  };
}
