// The green turtle as an asset, in three builds: the beach nester (turtle.js
// drives her crutching crawl), the open-water swimmer (sealife.js drives the
// cruising), and the hatchlings her nest lets go two or three nights later
// (hatchlings.js drives the boil). The first two share one anatomy: a carapace whose scutes are real
// geometry ridges aligned with the painted shell (growth rings, seams, a
// matching bump map), a seamed plastron, a reticulated head with lidded
// eyes, and swept flipper paddles skinned with leading-edge plates.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../core/rng.js';
import { uniforms } from '../core/env.js';
import { uwPatch } from '../world/underwater.js';

const COLS = 5, ROWS = 4; // the scute grid, shared by paint and geometry

// smooth per-cell plateau: 1 mid-scute, 0 in the seams
function scuteMask(u, v) {
  const cu = (u * COLS) % 1, cv = (v * ROWS) % 1;
  const du = Math.min(cu, 1 - cu) * 2, dv = Math.min(cv, 1 - cv) * 2;
  const s = (x) => THREE.MathUtils.smoothstep(x, 0.14, 0.5);
  return s(du) * s(dv);
}

// ---------------------------------------------------------------- skins
function shellTextures(seed) {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const b = document.createElement('canvas');
  b.width = b.height = S;
  const bctx = b.getContext('2d');
  const rand = mulberry32(seed);

  // seam bed: dark olive under everything
  ctx.fillStyle = '#2a3a20';
  ctx.fillRect(0, 0, S, S);
  bctx.fillStyle = '#585858';
  bctx.fillRect(0, 0, S, S);

  const cw = S / COLS, ch = S / ROWS;
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const cx = (col + 0.5) * cw, cy = (row + 0.5) * ch;
      const rx = cw * 0.46, ry = ch * 0.46;
      // each scute: an octagon filling its cell (seams stay on the grid,
      // so the geometry ridges line up), radial olive gradient
      const base = 74 + rand() * 30, gr = 92 + rand() * 26, bl = 50 + rand() * 18;
      const g = ctx.createRadialGradient(cx - rx * 0.2, cy - ry * 0.25, 2, cx, cy, Math.max(rx, ry) * 1.2);
      g.addColorStop(0, `rgb(${(base * 1.25) | 0},${(gr * 1.2) | 0},${(bl * 1.15) | 0})`);
      g.addColorStop(0.7, `rgb(${base | 0},${gr | 0},${bl | 0})`);
      g.addColorStop(1, `rgb(${(base * 0.62) | 0},${(gr * 0.66) | 0},${(bl * 0.6) | 0})`);
      const poly = (ctx2, k) => {
        ctx2.beginPath();
        for (let i = 0; i <= 8; i++) {
          const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
          const wob = 0.92 + 0.08 * Math.cos(a * 2);
          const x = cx + Math.cos(a) * rx * k * wob;
          const y = cy + Math.sin(a) * ry * k * wob;
          if (i) ctx2.lineTo(x, y); else ctx2.moveTo(x, y);
        }
        ctx2.closePath();
      };
      ctx.fillStyle = g;
      poly(ctx, 1);
      ctx.fill();
      // growth rings
      ctx.lineWidth = 1.6;
      for (let ring = 0.82; ring > 0.2; ring -= 0.17) {
        ctx.strokeStyle = `rgba(20,30,14,${0.16 + (0.82 - ring) * 0.1})`;
        poly(ctx, ring);
        ctx.stroke();
      }
      // radiating streaks (green turtles carry a sunburst per scute)
      ctx.strokeStyle = 'rgba(210,190,120,0.14)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 7; i++) {
        const a = rand() * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * rx * 0.15, cy + Math.sin(a) * ry * 0.15);
        ctx.lineTo(cx + Math.cos(a) * rx * 0.85, cy + Math.sin(a) * ry * 0.85);
        ctx.stroke();
      }
      // bump plateau
      const bg = bctx.createRadialGradient(cx, cy, 2, cx, cy, Math.max(rx, ry) * 1.15);
      bg.addColorStop(0, '#e8e8e8');
      bg.addColorStop(0.75, '#c8c8c8');
      bg.addColorStop(1, '#3a3a3a');
      bctx.fillStyle = bg;
      poly(bctx, 1);
      bctx.fill();
    }
  }
  // ambient rim darkening toward the shell edge (the UVs are a plan
  // projection, so the edge is the circle inscribed in the canvas)
  const rim = ctx.createRadialGradient(S / 2, S / 2, S * 0.3, S / 2, S / 2, S * 0.52);
  rim.addColorStop(0, 'rgba(14,20,10,0)');
  rim.addColorStop(0.72, 'rgba(14,20,10,0.12)');
  rim.addColorStop(1, 'rgba(14,20,10,0.6)');
  ctx.fillStyle = rim;
  ctx.fillRect(0, 0, S, S);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;
  const bump = new THREE.CanvasTexture(b);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  return { map, bump };
}

// skin: olive field broken into plated scales by pale seams
function skinTexture(seed, tone = [95, 108, 72]) {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const rand = mulberry32(seed);
  ctx.fillStyle = `rgb(${tone[0]},${tone[1]},${tone[2]})`;
  ctx.fillRect(0, 0, S, S);
  // plated scales: jittered rounded tiles with cream seams
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const cx = (x + 0.5 + (rand() - 0.5) * 0.3) * S / 8;
      const cy = (y + 0.5 + (rand() - 0.5) * 0.3) * S / 8;
      const r = S / 8 * (0.38 + rand() * 0.14);
      const k = 0.82 + rand() * 0.35;
      ctx.fillStyle = `rgba(${(tone[0] * k) | 0},${(tone[1] * k) | 0},${(tone[2] * k) | 0},0.9)`;
      ctx.beginPath();
      for (let i = 0; i <= 6; i++) {
        const a = (i / 6) * Math.PI * 2 + (x + y) * 0.5;
        if (i) ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.9);
        else ctx.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.9);
      }
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(214,206,160,0.35)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// plastron: pale cream with the transverse seam pairs
function plastronTexture() {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, S);
  g.addColorStop(0, '#e8dfb8');
  g.addColorStop(0.5, '#efe7c6');
  g.addColorStop(1, '#dfd4ac');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  ctx.strokeStyle = 'rgba(120,104,64,0.4)';
  ctx.lineWidth = 2;
  for (const y of [0.2, 0.38, 0.56, 0.74]) {
    ctx.beginPath();
    ctx.moveTo(0, S * y);
    ctx.quadraticCurveTo(S * 0.5, S * (y + 0.05), S, S * y);
    ctx.stroke();
  }
  ctx.beginPath(); // midline seam
  ctx.moveTo(S * 0.5, 0);
  ctx.lineTo(S * 0.5, S);
  ctx.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// flipper: reticulated field with a row of big plates on the leading edge
function flipperTexture(seed, tone = [82, 96, 62]) {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const rand = mulberry32(seed);
  ctx.fillStyle = `rgb(${tone[0]},${tone[1]},${tone[2]})`;
  ctx.fillRect(0, 0, S, S);
  // fine reticulation
  for (let i = 0; i < 90; i++) {
    const x = rand() * S, y = rand() * S, r = 3 + rand() * 6;
    ctx.strokeStyle = 'rgba(206,198,150,0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  // large plates along the leading edge (v = 0 edge)
  for (let i = 0; i < 6; i++) {
    const x = (i + 0.5) * S / 6;
    ctx.fillStyle = `rgba(${tone[0] * 1.2 | 0},${tone[1] * 1.15 | 0},${tone[2] * 1.1 | 0},0.85)`;
    ctx.strokeStyle = 'rgba(214,206,160,0.5)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(x, S * 0.12, S / 6 * 0.42, S * 0.1, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  // darker trailing edge
  const g = ctx.createLinearGradient(0, 0, 0, S);
  g.addColorStop(0, 'rgba(20,26,12,0)');
  g.addColorStop(0.75, 'rgba(20,26,12,0)');
  g.addColorStop(1, 'rgba(20,26,12,0.4)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ------------------------------------------------------------- geometry
// carapace: a dome seen in plan — the UVs project straight down, so the
// painted scute grid never pinches at the pole and the displaced plateaus
// line up exactly (central scutes run the spine, costals flank them)
function carapaceGeometry() {
  const geo = new THREE.SphereGeometry(1, 44, 26);
  const p = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const u = x * 0.5 + 0.5, v = z * 0.5 + 0.5; // plan projection
    const mask = y > -0.05 ? scuteMask(u, v) : 0; // only the dome is scuted
    const r = 1 + mask * 0.055;
    x *= r; y *= r; z *= r;
    // flare the rim just above the equator, tuck below
    const flare = Math.exp(-Math.pow((y - 0.06) / 0.16, 2)) * 0.05;
    x *= 1 + flare; z *= 1 + flare;
    p.setXYZ(i, x, y, z);
    uv.setXY(i, u, v);
  }
  geo.computeVertexNormals();
  return geo;
}

// head: a sphere pulled into a snout with a beak line
function headGeometry() {
  const geo = new THREE.SphereGeometry(1, 18, 14);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    // +x is forward: taper the snout and drop it into a beak
    const fw = Math.max(x, 0);
    y *= 1 - fw * 0.28;
    z *= 1 - fw * 0.34;
    y -= fw * fw * 0.14;
    p.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

// flipper planform (shared): swept paddle, cambered toward the tip.
// m mirrors for the other side; camber differs beach vs sea.
function flipperGeo(len, wid, rear, m, camber) {
  const s = new THREE.Shape();
  const L = len, W = wid * m;
  s.moveTo(0.02, -W * 0.30);
  if (rear) {
    s.bezierCurveTo(L * 0.35, -W * 0.62, L * 0.85, -W * 0.55, L * 1.0, -W * 0.05);
    s.bezierCurveTo(L * 0.95, W * 0.42, L * 0.45, W * 0.52, 0.02, W * 0.30);
  } else {
    s.bezierCurveTo(L * 0.30, -W * 0.55, L * 0.72, -W * 0.48, L * 1.0, -W * 0.10);
    s.bezierCurveTo(L * 0.88, W * 0.18, L * 0.60, W * 0.36, L * 0.30, W * 0.44);
    s.bezierCurveTo(L * 0.16, W * 0.47, L * 0.05, W * 0.36, 0.02, W * 0.28);
  }
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.016, bevelEnabled: false, curveSegments: 7 });
  // remap the shape's UVs to 0..1 so the flipper skin lands right:
  // u along the limb, v leading edge (0) → trailing edge (1)
  const uvA = geo.attributes.uv;
  let mnU = Infinity, mxU = -Infinity, mnV = Infinity, mxV = -Infinity;
  for (let i = 0; i < uvA.count; i++) {
    mnU = Math.min(mnU, uvA.getX(i)); mxU = Math.max(mxU, uvA.getX(i));
    mnV = Math.min(mnV, uvA.getY(i)); mxV = Math.max(mxV, uvA.getY(i));
  }
  for (let i = 0; i < uvA.count; i++) {
    uvA.setXY(i,
      (uvA.getX(i) - mnU) / Math.max(mxU - mnU, 1e-6),
      (uvA.getY(i) - mnV) / Math.max(mxV - mnV, 1e-6));
  }
  geo.rotateX(Math.PI / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = p.getX(i) / len;
    p.setY(i, p.getY(i) - k * k * len * camber);
  }
  geo.computeVertexNormals();
  return geo;
}

// ------------------------------------------------------------ assembly
// One anatomy, two dress codes: the swimmer's materials take the
// underwater caustic patch, the nester's cast shadows on the sand.
function buildTurtleCore({ seed, swim }) {
  // one shader program per part across all turtles: the seed only changes
  // textures (uniforms), never the shader code, so the cache key stays flat
  const patch = swim
    ? (mat, name) => uwPatch(mat, name)
    : (mat) => mat;
  const shadows = !swim;

  const { map: shellMap, bump: shellBump } = shellTextures(seed);
  const shellMat = patch(new THREE.MeshStandardMaterial({
    map: shellMap, bumpMap: shellBump, bumpScale: 0.02, roughness: 0.46,
  }), 'seaturtle-shell');
  const skinMat = patch(new THREE.MeshStandardMaterial({
    map: skinTexture(seed + 7), roughness: 0.72,
  }), 'seaturtle-skin');
  const plastronMat = patch(new THREE.MeshStandardMaterial({
    map: plastronTexture(), roughness: 0.6,
  }), 'seaturtle-plastron');
  const flipMat = patch(new THREE.MeshStandardMaterial({
    map: flipperTexture(seed + 13), roughness: 0.62, side: THREE.DoubleSide,
  }), 'seaturtle-flip');
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x14100c, roughness: 0.2 });

  const g = new THREE.Group();
  const shellY = swim ? 0.05 : 0.17;
  const beltY = swim ? -0.03 : 0.09;

  const shell = new THREE.Mesh(carapaceGeometry(), shellMat);
  shell.scale.set(swim ? 0.5 : 0.48, swim ? 0.18 : 0.17, swim ? 0.4 : 0.38);
  shell.position.y = shellY;
  shell.castShadow = shadows;
  g.add(shell);

  const belly = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), plastronMat);
  belly.scale.set(swim ? 0.44 : 0.42, swim ? 0.11 : 0.1, swim ? 0.35 : 0.33);
  belly.position.y = beltY;
  g.add(belly);

  const headY = swim ? 0.02 : 0.13;
  // the head is a group so the eyes and lids duck with it when the brains
  // lower it (freeze, breathe)
  const head = new THREE.Group();
  head.position.set(swim ? 0.58 : 0.56, headY, 0);
  g.add(head);
  const skull = new THREE.Mesh(headGeometry(), skinMat);
  skull.scale.set((swim ? 0.115 : 0.11) * 1.35, swim ? 0.115 : 0.11, swim ? 0.115 : 0.11);
  skull.castShadow = shadows;
  head.add(skull);

  // neck: a short skin sleeve from the shell mouth to the skull
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 0.16, 12), skinMat);
  neck.rotation.z = Math.PI / 2 - 0.12;
  neck.position.set(swim ? -0.12 : -0.12, -0.005, 0);
  head.add(neck);

  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.019, 8, 7), eyeMat);
    eye.position.set(0.075, 0.028, 0.077 * s);
    head.add(eye);
    // lid ridge over each eye
    const lid = new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.005, 5, 8, Math.PI), skinMat);
    lid.position.set(0.075, 0.032, 0.077 * s);
    lid.rotation.set(Math.PI / 2 + s * 0.5, 0, 0.2);
    head.add(lid);
    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.004, 5, 4),
      new THREE.MeshBasicMaterial({ color: 0xfff4dc }));
    glint.position.set(0.083, 0.034, 0.083 * s);
    head.add(glint);
  }

  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.16, 8), skinMat);
  tail.rotation.z = Math.PI / 2;
  tail.position.set(swim ? -0.52 : -0.5, swim ? -0.01 : 0.1, 0);
  g.add(tail);

  const flipY = swim ? -0.02 : 0.09;
  const camber = swim ? 0.1 : 0.16;
  const mk = (px, pz, splay, rear, m) => {
    const pivot = new THREE.Group();
    pivot.position.set(px, flipY, pz);
    const f = new THREE.Mesh(
      flipperGeo(rear ? (swim ? 0.26 : 0.24) : (swim ? 0.52 : 0.46), swim ? 0.32 : 0.30, rear, m, camber),
      flipMat);
    f.castShadow = shadows;
    pivot.add(f);
    pivot.rotation.y = splay * m;
    g.add(pivot);
    return pivot;
  };
  const frontX = swim ? 0.3 : 0.30, frontZ = swim ? 0.32 : 0.30;
  const backX = swim ? -0.4 : -0.38, backZ = swim ? 0.24 : 0.22;
  const frontL = mk(frontX, frontZ, swim ? -0.5 : -0.55, false, 1);
  const frontR = mk(frontX, -frontZ, swim ? -0.5 : -0.55, false, -1);
  const backL = mk(backX, backZ, -2.35, true, 1);
  const backR = mk(backX, -backZ, -2.35, true, -1);

  return { group: g, head, frontL, frontR, backL, backR };
}

// The beach nester. Casts shadows; sits tall on her plastron for the crawl.
export function buildTurtleMesh() {
  return buildTurtleCore({ seed: 77, swim: false });
}

// The open-water swimmer. Materials carry the underwater caustic patch.
export function buildSwimTurtleMesh(seed) {
  return buildTurtleCore({ seed, swim: true });
}

// ---------------------------------------------------------- the hatchlings
// A nest holds dozens of them and they all break out inside a minute, so the
// whole boil has to be one draw call: a single merged body-and-flippers
// geometry, instanced, with the paddling baked into the vertex shader. Each
// instance carries its own beat phase, stroke rate, and a land↔water blend —
// hatchlings crawl on an alternating diagonal gait and switch to the
// synchronous front-flipper frenzy the moment the surf takes them.
//
// The look is the hatchling look, not a shrunk adult: near-black keeled
// carapace, pale plastron, and the bright rim along the flipper edges that
// is the only part of them you can pick out on dark sand.

const HATCH_LEN = 0.095;   // carapace length, metres (a real one is ~0.05)

// three panels in one strip: carapace | skin+flipper | plastron
function hatchlingAtlas() {
  const W = 192, H = 64, P = 64; // one panel is 64 wide
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  const rand = mulberry32(0x4a17);

  // ---- panel 0: carapace. Near-black olive, faint scutes, three keels.
  const cg = ctx.createLinearGradient(0, 0, 0, H);
  cg.addColorStop(0, '#333a29');
  cg.addColorStop(0.5, '#414a34');
  cg.addColorStop(1, '#303726');
  ctx.fillStyle = cg;
  ctx.fillRect(0, 0, P, H);
  // scute seams: a coarse 4x3 grid, lighter tile inside a dark seam
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 4; col++) {
      const x = col * P / 4, y = row * H / 3;
      const k = 0.9 + rand() * 0.3;
      ctx.fillStyle = `rgba(${(64 * k) | 0},${(73 * k) | 0},${(50 * k) | 0},0.45)`;
      ctx.fillRect(x + 1.5, y + 1.5, P / 4 - 3, H / 3 - 3);
    }
  }
  // the three dorsal keels a green hatchling carries: pale ridge lines
  for (const v of [0.5, 0.24, 0.76]) {
    ctx.strokeStyle = v === 0.5 ? 'rgba(150,152,120,0.34)' : 'rgba(136,140,110,0.22)';
    ctx.lineWidth = v === 0.5 ? 2 : 1.5;
    ctx.beginPath();
    ctx.moveTo(2, H * v);
    ctx.lineTo(P - 2, H * v);
    ctx.stroke();
  }
  // pale carapace margin all the way round the rim
  ctx.strokeStyle = 'rgba(206,206,178,0.62)';
  ctx.lineWidth = 3;
  ctx.strokeRect(2.5, 2.5, P - 5, H - 5);

  // ---- panel 1: skin and flippers. Dark, with a bright margin at the tip
  // (u→1 within the panel), which is where the flipper UVs put the edge.
  const sg = ctx.createLinearGradient(P, 0, P * 2, 0);
  sg.addColorStop(0, '#39402f');
  sg.addColorStop(0.55, '#454d39');
  sg.addColorStop(1, '#525a43');
  ctx.fillStyle = sg;
  ctx.fillRect(P, 0, P, H);
  for (let i = 0; i < 130; i++) { // fine reticulation across the skin
    const x = P + 6 + rand() * (P - 12), y = 6 + rand() * (H - 12);
    ctx.strokeStyle = 'rgba(168,172,138,0.13)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.arc(x, y, 0.7 + rand() * 1.0, 0, Math.PI * 2);
    ctx.stroke();
  }
  // the pale margin, all the way round: the flipper UVs run root→tip in u
  // and edge→edge in v, so a border here rims the whole blade. The head and
  // neck sit in the middle of the panel and never touch it.
  for (const [w, a] of [[7, 0.28], [4.5, 0.5], [2, 0.8]]) {
    ctx.strokeStyle = `rgba(222,219,196,${a})`;
    ctx.lineWidth = w;
    ctx.strokeRect(P + w / 2, w / 2, P - w, H - w);
  }

  // ---- panel 2: plastron. Pale cream with the midline seam.
  const pg = ctx.createLinearGradient(P * 2, 0, P * 2, H);
  pg.addColorStop(0, '#ded9bd');
  pg.addColorStop(0.5, '#eae5cb');
  pg.addColorStop(1, '#d6d0b2');
  ctx.fillStyle = pg;
  ctx.fillRect(P * 2, 0, P, H);
  ctx.strokeStyle = 'rgba(140,132,100,0.35)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(P * 2 + 2, H / 2);
  ctx.lineTo(W - 2, H / 2);
  ctx.stroke();

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// squeeze a 0..1 uv into one third of the atlas, inset off the panel seams
function toPanel(u, v, panel) {
  const inset = 0.03;
  const uu = THREE.MathUtils.clamp(u, 0, 1) * (1 - inset * 2) + inset;
  return [(panel + uu) / 3, THREE.MathUtils.clamp(v, 0.02, 0.98)];
}

// the body: one squashed sphere, keeled along the spine. Its top half takes
// the carapace panel in plan projection (so the scute grid never pinches at
// the pole), its bottom half the plastron.
function hatchlingBody() {
  const geo = new THREE.SphereGeometry(1, 14, 9);
  const p = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const up = y > -0.02;
    // egg-shaped in plan: narrow at the shoulders, broad over the hips
    const taper = 1 - Math.max(x, 0) * 0.20 + Math.max(-x, 0) * 0.06;
    z *= taper;
    if (up) {
      // three keels: the spine ridge and a costal one either side of it
      const ridge = Math.exp(-Math.pow(z / 0.12, 2)) * 0.12
        + Math.exp(-Math.pow((Math.abs(z) - 0.52) / 0.14, 2)) * 0.07;
      const r = 1 + ridge;
      x *= r; y *= r; z *= r;
      y *= 1 - Math.pow(Math.abs(x), 3) * 0.25; // the rim tucks under, front and back
    } else {
      y *= 0.5;  // the plastron is nearly flat next to the dome
    }
    p.setXYZ(i, x, y, z);
    const [uu, vv] = toPanel(x * 0.5 + 0.5, z * 0.5 + 0.5, up ? 0 : 2);
    uv.setXY(i, uu, vv);
  }
  geo.computeVertexNormals();
  geo.scale(HATCH_LEN * 0.5, HATCH_LEN * 0.175, HATCH_LEN * 0.37);
  return geo;
}

// the head: a small tapered sphere on the skin panel
function hatchlingHead() {
  const geo = new THREE.SphereGeometry(1, 8, 6);
  const p = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const fw = Math.max(x, 0);
    y *= 1 - fw * 0.42; z *= 1 - fw * 0.46; y -= fw * fw * 0.18;
    p.setXYZ(i, x, y, z);
    // keep the head off the bright flipper margin: hold it in the dark half
    const [uu, vv] = toPanel(0.3 + (x * 0.5 + 0.5) * 0.3, 0.36 + (z * 0.5 + 0.5) * 0.28, 1);
    uv.setXY(i, uu, vv);
  }
  geo.computeVertexNormals();
  geo.scale(HATCH_LEN * 0.22, HATCH_LEN * 0.155, HATCH_LEN * 0.155);
  geo.translate(HATCH_LEN * 0.54, HATCH_LEN * 0.025, 0);
  return geo;
}

// the neck: a short sleeve bridging the shell rim to the skull, so the head
// reads as held out in front rather than glued on
function hatchlingNeck() {
  const geo = new THREE.CylinderGeometry(HATCH_LEN * 0.085, HATCH_LEN * 0.125, HATCH_LEN * 0.13, 7);
  geo.rotateZ(Math.PI / 2);
  geo.translate(HATCH_LEN * 0.43, HATCH_LEN * 0.015, 0);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const [uu, vv] = toPanel(0.18, 0.5, 1);
    uv.setXY(i, uu, vv);
  }
  return geo;
}

// a paddle: a flat pentagon fanned from the root, pale toward the tip
function hatchlingPaddle(len, wid, side, sweep) {
  const pts = [
    [0, -wid * 0.32], [len * 0.40, -wid * 0.5], [len * 0.78, -wid * 0.42],
    [len, -wid * 0.14], [len * 0.94, wid * 0.12], [len * 0.62, wid * 0.32],
    [len * 0.30, wid * 0.44], [0, wid * 0.28],
  ];
  const pos = [], uv = [], idx = [];
  for (const [px, pz] of pts) {
    // cambered: the blade droops toward the tip, so it catches light along
    // its length instead of reading as a flat cut-out
    pos.push(px, -Math.pow(px / len, 2) * len * 0.14, pz * side);
    const [uu, vv] = toPanel(px / len, pz / wid + 0.5, 1);
    uv.push(uu, vv);
  }
  for (let i = 1; i < pts.length - 1; i++) idx.push(0, i, i + 1);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  geo.rotateY(sweep * side);
  return geo;
}

// The hatchling asset: merged geometry + the paddling material. `count` sets
// the instance-attribute length; `rand` jitters each hatchling's beat.
export function buildHatchlingAsset(count, rand) {
  const L = HATCH_LEN;
  const parts = [];
  const limbs = [];   // {geo, limb, side, pivot}

  const body = hatchlingBody();
  parts.push({ geo: body, limb: 0, side: 1, pivot: [0, 0, 0] });
  parts.push({ geo: hatchlingHead(), limb: 0, side: 1, pivot: [0, 0, 0] });
  parts.push({ geo: hatchlingNeck(), limb: 0, side: 1, pivot: [0, 0, 0] });

  // tail: a stub cone off the back, on the skin panel
  const tail = new THREE.ConeGeometry(L * 0.035, L * 0.12, 5);
  tail.rotateZ(Math.PI / 2);
  tail.translate(-L * 0.55, -L * 0.02, 0);
  const tuv = tail.attributes.uv;
  for (let i = 0; i < tuv.count; i++) {
    const [uu, vv] = toPanel(0.2, 0.5, 1);
    tuv.setXY(i, uu, vv);
  }
  parts.push({ geo: tail, limb: 0, side: 1, pivot: [0, 0, 0] });

  // Four paddles, and the fronts are enormous on a hatchling: oars nearly
  // as long as the shell, hung off the shoulders so they clear its rim.
  for (const side of [1, -1]) {
    const px = L * 0.20, py = -L * 0.03, pz = L * 0.26 * side;
    const g = hatchlingPaddle(L * 0.74, L * 0.30, side, -0.62);
    g.translate(px, py, pz);
    limbs.push({ geo: g, limb: 1, side, pivot: [px, py, pz] });
  }
  for (const side of [1, -1]) {
    const px = -L * 0.36, py = -L * 0.03, pz = L * 0.20 * side;
    const g = hatchlingPaddle(L * 0.36, L * 0.24, side, -2.05);
    g.translate(px, py, pz);
    limbs.push({ geo: g, limb: 2, side, pivot: [px, py, pz] });
  }
  parts.push(...limbs);

  // stamp the per-vertex limb identity before merging, so the shader knows
  // which vertices swing and around what
  for (const part of parts) {
    const n = part.geo.attributes.position.count;
    const lim = new Float32Array(n).fill(part.limb);
    const sid = new Float32Array(n).fill(part.side);
    const piv = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      piv[i * 3] = part.pivot[0];
      piv[i * 3 + 1] = part.pivot[1];
      piv[i * 3 + 2] = part.pivot[2];
    }
    part.geo.setAttribute('aLimb', new THREE.Float32BufferAttribute(lim, 1));
    part.geo.setAttribute('aSide', new THREE.Float32BufferAttribute(sid, 1));
    part.geo.setAttribute('aPivot', new THREE.Float32BufferAttribute(piv, 3));
  }

  const geo = mergeGeometries(parts.map((p) => p.geo.toNonIndexed()));
  for (const p of parts) p.geo.dispose();

  // per-instance: beat phase, stroke rate jitter, and the land↔water blend
  const phase = new Float32Array(count), rate = new Float32Array(count);
  const swim = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    phase[i] = rand() * Math.PI * 2;
    rate[i] = rand() * 3.4;
  }
  geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phase, 1));
  geo.setAttribute('aRate', new THREE.InstancedBufferAttribute(rate, 1));
  const swimAttr = new THREE.InstancedBufferAttribute(swim, 1);
  swimAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aSwim', swimAttr);

  const mat = new THREE.MeshStandardMaterial({
    map: hatchlingAtlas(),
    roughness: 0.5,           // they come out of the sand wet and shiny
    metalness: 0,
    side: THREE.DoubleSide,   // the paddles are single-sided pentagons
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.vertexShader = `
      attribute float aLimb;
      attribute float aSide;
      attribute vec3 aPivot;
      attribute float aPhase;
      attribute float aRate;
      attribute float aSwim;
      uniform float uTime;
      // one stroke pair, reused by the normal and the position: sweep is the
      // fore-aft oar stroke, flap the dorso-ventral beat
      vec2 hStroke(void) {
        if (aLimb < 0.5) return vec2(0.0);
        float front = step(aLimb, 1.5);        // 1 front oar, 0 rear rudder
        // on sand they walk a diagonal: front-left swings with rear-right
        float diag = mod(step(aSide, 0.0) + (1.0 - front), 2.0) * 3.14159265;
        float ph = uTime * (7.0 + aRate) + aPhase;
        float land = sin(ph + diag);
        float sea = sin(ph * 1.25);            // in water both fronts beat as one
        return vec2(
          (1.0 - aSwim) * land * (front > 0.5 ? 0.62 : 0.34) * aSide,
          mix(max(land, 0.0) * 0.34, sea * (front > 0.5 ? 1.0 : 0.28), aSwim) * aSide);
      }
      vec3 hSwing(vec3 v, vec2 s) {
        float cs = cos(s.x), ss = sin(s.x);
        v = vec3(v.x * cs + v.z * ss, v.y, v.z * cs - v.x * ss);
        float cf = cos(s.y), sf = sin(s.y);
        return vec3(v.x, v.y * cf - v.z * sf, v.z * cf + v.y * sf);
      }
    ` + shader.vertexShader.replace(
      '#include <beginnormal_vertex>',
      `#include <beginnormal_vertex>
      vec2 hS = hStroke();
      if (aLimb > 0.5) objectNormal = hSwing(objectNormal, hS);`
    ).replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      if (aLimb > 0.5) transformed = aPivot + hSwing(transformed - aPivot, hS);`
    );
  };
  mat.customProgramCacheKey = () => 'hatchling-v1';

  return { geo, mat, swim, swimAttr, length: HATCH_LEN };
}
