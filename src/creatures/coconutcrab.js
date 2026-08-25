// The coconut crab as an asset: the biggest land crustacean there is, built
// out of the same shell primitives as the ghost crab (crab.js) at four times
// the size and none of the delicacy. A high-domed carapace painted the
// blue-violet of a robber crab, two enormous chelipeds — the major one heavy
// enough to open a nut — three pairs of stilt walking legs plus the little
// tucked fourth pair, short stubby eye stalks and a pair of feeler whips.
//
// coconutcrab.js (in world/) owns the patrol/work/freeze brain and drives the
// hips, the claw pivots, the pincer hinges and the feelers; the /components
// viewer drives the same handles from buttons.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../core/rng.js';
import { tube, clawLimb, tubercles, unband } from './crab.js';

// the tint the world uses when it doesn't ask for one: deep indigo-violet
export const COCONUT_CRAB_TINT = new THREE.Color(0x4a3f86);

function cssColor(c) { return '#' + c.getHexString(); }

// ---------------------------------------------------------------- skins
// carapace: violet shell, paler over the crown, with the two branchial
// grooves running down the flanks, warm rust highlights on the tubercles
// and a coarse granular bump — a robber crab's shell is knuckled, not smooth
function carapaceTextures(tint) {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const b = document.createElement('canvas');
  b.width = b.height = S;
  const bctx = b.getContext('2d');
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, S, S);
  const rand = mulberry32(9041);

  // The shell is squat, so its whole top rides the canvas above the halfway
  // line and the rim of the carapace lands right on it. v runs crown (0) →
  // rim (0.5) → belly (1).
  const crown = tint.clone().lerp(new THREE.Color(0x9a8fd6), 0.14);
  const rim = tint.clone().multiplyScalar(0.66);
  const belly = tint.clone().lerp(new THREE.Color(0x241c38), 0.55);
  const g = ctx.createLinearGradient(0, 0, 0, S);
  g.addColorStop(0, cssColor(crown));
  g.addColorStop(0.26, cssColor(tint));
  g.addColorStop(0.46, cssColor(tint.clone().multiplyScalar(0.86)));
  g.addColorStop(0.53, cssColor(rim));       // the shell's own hard edge
  g.addColorStop(0.66, cssColor(tint.clone().multiplyScalar(0.74)));
  g.addColorStop(1, cssColor(belly));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);

  // broad mottling: indigo blotches against a bluer wash
  for (let i = 0; i < 54; i++) {
    const x = rand() * S, y = rand() * S, r = 10 + rand() * 32;
    const m = ctx.createRadialGradient(x, y, 0, x, y, r);
    const cool = rand() < 0.5;
    m.addColorStop(0, cool ? 'rgba(72,96,180,0.24)' : 'rgba(36,18,54,0.28)');
    m.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = m;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // the branchial grooves: two meridians down the flanks, dark in the map
  // and deep in the bump
  for (const u of [0.27, 0.73]) {
    for (const [ctx2, col, w] of [[ctx, 'rgba(38,24,58,0.42)', 5], [bctx, 'rgba(46,46,46,0.9)', 5]]) {
      ctx2.strokeStyle = col;
      ctx2.lineWidth = w;
      ctx2.lineCap = 'round';
      ctx2.beginPath();
      ctx2.moveTo(S * u, S * 0.16);
      ctx2.quadraticCurveTo(S * (u + (u < 0.5 ? 0.05 : -0.05)), S * 0.44, S * u, S * 0.72);
      ctx2.stroke();
      ctx2.lineCap = 'butt';
    }
  }
  // the cervical groove: one ring across the crown, behind the eyes
  ctx.strokeStyle = 'rgba(40,26,60,0.3)';
  bctx.strokeStyle = 'rgba(52,52,52,0.8)';
  for (const ctx2 of [ctx, bctx]) {
    ctx2.lineWidth = 4;
    ctx2.beginPath();
    ctx2.moveTo(0, S * 0.2);
    ctx2.bezierCurveTo(S * 0.3, S * 0.26, S * 0.7, S * 0.26, S, S * 0.2);
    ctx2.stroke();
  }

  // knuckled granules: a coarse scatter of raised bumps, each catching a
  // rust highlight on its crown and a shadow under it
  for (let i = 0; i < 900; i++) {
    const x = rand() * S, y = rand() * S, r = 1.4 + rand() * 2.6;
    const warm = rand() < 0.32;
    ctx.fillStyle = warm ? `rgba(196,116,64,${0.10 + rand() * 0.16})`
      : `rgba(178,168,224,${0.08 + rand() * 0.14})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(26,16,40,0.16)';
    ctx.beginPath();
    ctx.arc(x, y + r * 0.7, r * 0.8, 0, Math.PI * 2);
    ctx.fill();
    bctx.fillStyle = 'rgba(222,222,222,0.55)';
    bctx.beginPath();
    bctx.arc(x, y, r, 0, Math.PI * 2);
    bctx.fill();
    bctx.fillStyle = 'rgba(48,48,48,0.4)';
    bctx.beginPath();
    bctx.arc(x, y + r * 1.1, r * 0.7, 0, Math.PI * 2);
    bctx.fill();
  }
  // fine grain over everything
  for (let i = 0; i < 2200; i++) {
    const x = rand() * S, y = rand() * S;
    const a = 0.04 + rand() * 0.07;
    ctx.fillStyle = rand() < 0.5 ? `rgba(24,16,38,${a})` : `rgba(198,196,240,${a})`;
    ctx.fillRect(x, y, 1.3, 1.3);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const bump = new THREE.CanvasTexture(b);
  return { map, bump };
}

// limbs and claws: violet shell with pale joint bands, a warm rust cast
// along the mid-segment and a spiny grain
function limbTexture() {
  const S = 64;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const rand = mulberry32(3319);
  const g = ctx.createLinearGradient(0, 0, 0, S);
  g.addColorStop(0, '#584a92');
  g.addColorStop(0.45, '#6d5da8');
  g.addColorStop(0.75, '#8a6a96');
  g.addColorStop(1, '#4c3f7e');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  // joint bands at both ends of every segment (v runs along the segment)
  ctx.fillStyle = 'rgba(34,22,52,0.55)';
  ctx.fillRect(0, S * 0.02, S, S * 0.1);
  ctx.fillRect(0, S * 0.87, S, S * 0.11);
  ctx.fillStyle = 'rgba(214,164,116,0.3)';
  ctx.fillRect(0, S * 0.14, S, S * 0.05);
  for (let i = 0; i < 300; i++) {
    ctx.fillStyle = rand() < 0.45 ? 'rgba(26,16,42,0.16)' : 'rgba(196,186,236,0.14)';
    ctx.fillRect(rand() * S, rand() * S, 1, 1);
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

// ------------------------------------------------------------- geometry
// carapace: a high dome, squared across the shoulders, narrowing to a
// tucked rear, with a brow shelf over the eyes
function carapaceGeometry() {
  const R = 0.13;
  const geo = new THREE.SphereGeometry(R, 26, 18);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i) * 1.34, y = p.getY(i) * 0.5, z = p.getZ(i) * 1.16;
    const nx = x / (R * 1.34), nz = z / (R * 1.16);
    // square the plan a little: a crab wears a box, not an egg. A gentle
    // superellipse pushes the four corners out and leaves the axes alone.
    const hr = Math.hypot(nx, nz);
    if (hr > 1e-4) {
      const cu = Math.abs(nx / hr), cw = Math.abs(nz / hr);
      const k = 1 / Math.pow(Math.pow(cu, 3.2) + Math.pow(cw, 3.2), 1 / 3.2);
      x *= k; z *= k;
    }
    if (y > 0) {
      // a low shell with a ridge running the midline, dented at the neck
      y *= 0.9 + 0.28 * (1 - nx * nx) * (1 - 0.4 * nz * nz);
      y -= 0.011 * Math.exp(-Math.pow((nz - 0.42) * 3.4, 2)); // cervical groove
    }
    // shoulders: widest a third of the way forward
    x *= 1 + 0.1 * Math.max(1 - Math.abs(nz - 0.25) * 2.4, 0);
    // brow shelf over the eye notch
    if (z > 0) {
      z *= 0.95 + 0.1 * (1 - Math.abs(nx));
      if (y > 0.004) y += 0.009 * Math.pow(Math.max(nz, 0), 3) * (1 - Math.abs(nx) * 0.5);
    }
    // taper the rear where the abdomen tucks under
    if (z < 0) {
      const t = Math.pow(-nz, 1.4);
      x *= 1 - 0.34 * t;
      y *= 1 - 0.22 * t;
    }
    p.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

// One stilt walking leg, laid out along +x: a merus rising off the hip, a
// high knee, a long spiny propodus and a hooked dactyl into the litter.
function buildLegGeometry() {
  return mergeGeometries([
    tube(0, 0, 0, 0.055, 0.075, 0.004, 0.028, 0.023, 8),
    new THREE.SphereGeometry(0.024, 8, 7).translate(0.055, 0.075, 0.004),
    tube(0.055, 0.075, 0.004, 0.135, 0.115, 0.008, 0.021, 0.016, 8),
    new THREE.SphereGeometry(0.017, 8, 7).translate(0.135, 0.115, 0.008),
    tube(0.135, 0.115, 0.008, 0.225, 0.02, 0.010, 0.015, 0.010, 8),
    // spines down the working edge of the propodus
    ...tubercles([0.155, 0.088, 0.020], [0.215, 0.030, 0.020], 4,
      0.0055, 0.0035, 1, 1, [0.6, 1.0, 0.7]),
    tube(0.225, 0.02, 0.010, 0.265, -0.145, 0.012, 0.009, 0.0022, 7),
  ]);
}

// ------------------------------------------------------------------- claw
// The cheliped, in the claw's own frame: +z runs out along the limb, +x is
// outboard, +y up. Heavier than the ghost crab's everywhere — a stout arm,
// a deep block of a palm, and two short blunt fingers with crushing teeth
// rather than the ghost crab's needle points.
const CLAW = {
  arm: [[0, 0, 0], [0.030, -0.008, 0.016], [0.036, 0.006, 0.044]],
  armR: [0.021, 0.018, 0.020],
  hinge: [0.040, 0.026, 0.084],
  pollex: [[0.040, -0.018, 0.082], [0.043, -0.023, 0.104],
    [0.045, -0.015, 0.122], [0.046, -0.004, 0.130]],
  pollexR: [0.016, 0.012, 0.007, 0.0022],
  dactyl: [[0, 0, 0], [0.003, -0.011, 0.024],
    [0.006, -0.025, 0.044], [0.008, -0.032, 0.048]],
  dactylR: [0.016, 0.011, 0.007, 0.0022],
};

// The palm: a deep block squeezed flat side to side, heeled at the wrist and
// narrowed where the fingers leave it.
function clawPalmGeometry(sign, k) {
  const geo = new THREE.SphereGeometry(1, 16, 12);
  const p = geo.attributes.position;
  const n = geo.attributes.normal;
  const HX = 0.026, HY = 0.042, HZ = 0.040;
  for (let i = 0; i < p.count; i++) {
    const nx = p.getX(i), ny = p.getY(i), nz = p.getZ(i);
    const front = Math.max(nz, 0), back = Math.max(-nz, 0);
    const taper = (1 - 0.36 * Math.pow(front, 1.5)) * (1 - 0.2 * back * back);
    // a knuckled ridge over the top, a flat crushing floor under the gape
    const keel = 1 + 0.12 * Math.max(ny, 0) * (1 - front) - 0.1 * Math.max(-ny, 0) * front;
    const sx = HX * taper, sy = HY * taper * keel;
    p.setXYZ(i, nx * sx * k, ny * sy * k, nz * HZ * k);
    const v = new THREE.Vector3(nx / sx, ny / sy, nz / HZ).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
  geo.rotateX(-0.05);
  geo.translate(0.038 * sign * k, 0.004 * k, 0.062 * k);
  return geo;
}

function buildClawGeometry(sign, k) {
  const parts = [
    ...clawLimb(CLAW.arm, CLAW.armR, sign, k),
    clawPalmGeometry(sign, k),
    ...unband([
      ...clawLimb(CLAW.pollex, CLAW.pollexR, sign, k, 8),
      // molars, not needles: a short row of blunt crushing teeth
      ...tubercles([0.042, -0.013, 0.094], [0.046, -0.006, 0.124], 4,
        0.0048, 0.0026, sign, k, [0.5, 1.0, 1.1]),
    ], 0.082, 0.130, k),
    // knuckles on the palm's outer face, where a robber crab is roughest
    ...tubercles([0.052, 0.020, 0.040], [0.050, 0.026, 0.082], 5,
      0.0055, 0.004, sign, k, [0.35, 1.0, 0.9]),
  ];
  return mergeGeometries(parts);
}

function buildDactylGeometry(sign, k) {
  return mergeGeometries([
    new THREE.SphereGeometry(0.019 * k, 10, 8), // the hinge knuckle
    ...unband([
      ...clawLimb(CLAW.dactyl, CLAW.dactylR, sign, k, 8),
      ...tubercles([0.004, -0.016, 0.014], [0.008, -0.030, 0.044], 4,
        0.0048, 0.0026, sign, k, [0.5, 1.0, 1.1]),
    ], 0, 0.048, k),
  ]);
}

// -------------------------------------------------------------------- rig
export function buildCoconutCrab(tint = COCONUT_CRAB_TINT) {
  const { map, bump } = carapaceTextures(tint);
  // the painted shell carries the seeded violet; the material tint pulls the
  // whole thing down to where the limbs live, so shell and legs read as one
  // animal under the studio lights and under the canopy
  const shellMat = new THREE.MeshStandardMaterial({
    map, bumpMap: bump, bumpScale: 0.02, roughness: 0.62,
    color: tint.clone().lerp(new THREE.Color(0xd8d2f4), 0.5),
  });
  const limbMap = limbTexture();
  const limbTint = tint.clone().lerp(new THREE.Color(0xd6cdf4), 0.3);
  const limbMat = new THREE.MeshStandardMaterial({
    map: limbMap, color: limbTint, roughness: 0.55,
  });
  const clawMat = new THREE.MeshStandardMaterial({
    map: limbMap, color: limbTint.clone().multiplyScalar(1.08), roughness: 0.42,
  });
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x120c14, roughness: 0.16 });
  const stalkMat = new THREE.MeshStandardMaterial({
    color: limbTint.clone().multiplyScalar(0.85), roughness: 0.55,
  });

  const g = new THREE.Group();
  const STAND = 0.134; // hips this high, leg tips just into the litter

  const body = new THREE.Mesh(carapaceGeometry(), shellMat);
  body.position.y = 0.048;
  body.castShadow = true;
  g.add(body);

  // the abdomen a robber crab carries curled under the thorax, not in a
  // borrowed shell — a soft tucked sac behind the legs
  const abdomen = new THREE.Mesh(new THREE.SphereGeometry(0.075, 14, 10), limbMat);
  abdomen.scale.set(1.0, 0.5, 1.1);
  abdomen.position.set(0, 0.006, -0.112);
  abdomen.castShadow = true;
  g.add(abdomen);

  // stubby eye stalks under the brow, corneas dark as wet stone
  for (const s of [-1, 1]) {
    const stalk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0075, 0.010, 0.028, 8), stalkMat);
    stalk.position.set(0.040 * s, 0.062, 0.126);
    stalk.rotation.set(0.5, 0, -s * 0.2);
    g.add(stalk);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.0125, 9, 8), eyeMat);
    eye.scale.set(1, 0.92, 1.1);
    eye.position.set(0.046 * s, 0.074, 0.140);
    g.add(eye);
    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.0032, 5, 4),
      new THREE.MeshBasicMaterial({ color: 0xf4ecff }));
    glint.position.set(0.050 * s, 0.080, 0.148);
    g.add(glint);
  }

  // feeler whips, on pivots the brain twitches while the crab works
  const feelers = [];
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(0.024 * s, 0.056, 0.144);
    const whip = new THREE.Mesh(mergeGeometries([
      tube(0, 0, 0, 0.030 * s, 0.020, 0.055, 0.0055, 0.0034, 6),
      tube(0.030 * s, 0.020, 0.055, 0.062 * s, 0.026, 0.115, 0.0034, 0.0012, 6),
    ]), stalkMat);
    pivot.add(whip);
    g.add(pivot);
    feelers.push(pivot);
  }

  // chelipeds: the major one is the nutcracker, the minor one holds and
  // turns. Each pivot carries its dactyl hinge and its resting yaw so the
  // brain can hug a nut in without losing where "arms out" was.
  const claws = [];
  const clawScale = [1.72, 1.24]; // left major, right minor
  for (const [i, sign] of [-1, 1].entries()) {
    const k = clawScale[i];
    const pivot = new THREE.Group();
    pivot.position.set(0.114 * sign, 0.028, 0.104);
    pivot.rotation.y = -0.34 * sign;
    const claw = new THREE.Mesh(buildClawGeometry(sign, k), clawMat);
    claw.castShadow = true;
    pivot.add(claw);
    const jaw = new THREE.Group();
    jaw.position.set(CLAW.hinge[0] * sign * k, CLAW.hinge[1] * k, CLAW.hinge[2] * k);
    jaw.rotation.x = -0.08;
    const dactyl = new THREE.Mesh(buildDactylGeometry(sign, k), clawMat);
    dactyl.castShadow = true;
    jaw.add(dactyl);
    pivot.add(jaw);
    pivot.userData.jaw = jaw;
    pivot.userData.baseYaw = pivot.rotation.y;
    pivot.userData.sign = sign; // which way "hug inward" turns this arm
    g.add(pivot);
    claws.push(pivot);
  }

  // three pairs of stilt walkers plus the vestigial fourth pair tucked at
  // the back (a robber crab keeps them small, for grooming its gills)
  const legGeo = buildLegGeometry();
  const legs = [];
  const zPos = [0.062, 0.004, -0.056, -0.104];
  const fan = [0.52, 0.14, -0.3, -0.72];
  const legK = [1, 0.96, 0.84, 0.42];
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const hip = new THREE.Group();
      hip.position.set(0.108 * side, 0.008, zPos[i]);
      hip.rotation.y = (side > 0 ? 0 : Math.PI) + fan[i] * side;
      hip.scale.setScalar(legK[i]);
      const leg = new THREE.Mesh(legGeo, limbMat);
      leg.castShadow = true;
      hip.add(leg);
      g.add(hip);
      legs.push({ hip, phase: i * 2.2 + (side > 0 ? 0 : Math.PI), small: i === 3 });
    }
  }

  return { group: g, claws, legs, feelers, standY: STAND };
}
