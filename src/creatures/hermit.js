// The hermit crab as an asset. Unlike the ghost crab it is only half an
// animal: a small hard cephalothorax with two chelipeds and two pairs of
// walking legs, and behind that a naked coiled abdomen with no armour of
// its own — which is why it borrows one. The shell on its back is the exact
// spiral the beach scatter litters the drift line with (same geometry, same
// material, same tint palette), so a hermit tucked into it and a shell
// lying empty on the sand are the same object; only the legs tell them
// apart.
//
// hermits.js owns the brain and drives the hips, the claw pivots, the shell
// rock and the abdomen; the /components viewer drives them from buttons.
// Assets are built once per island (buildHermitAssets) and shared by every
// hermit; the walking legs of one crab are a single 4-instance mesh, so a
// whole hermit costs a handful of draw calls.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../core/rng.js';
import { spiralShellGeometry, shellMaterial, SHELL_TINTS } from '../world/scatter.js';

// The worn shell, in the shell geometry's own units (it is authored apex-up
// with the aperture at y=0, radius ~0.4, then halved). Lying the coil back
// over the abdomen takes a pitch past the horizontal and a roll onto one
// side, which is how a hermit actually carries it.
const SHELL_POSE = { pitch: -1.34, roll: 0.26, yaw: 0.30, x: 0.004, y: 0.004, z: -0.012 };

// How far the underside of the carried shell rides above the crab's own
// origin. The feet reach 0.032 down, so this sets the shell grazing the
// sand right where the legs stand.
const FOOT_CLEAR = 0.026;

// The spiral is authored around its aperture, not its centre: the coil
// hangs a long way off to one side of the origin, and how far depends on
// the pose. So measure it rather than guessing — placing a shell by its
// origin buries most of it, and the bigger the shell the worse it gets.
// Exact (every vertex, once) rather than a rotated bounding box, which
// over-estimates and would leave the shell floating.
export function shellExtentY(geo, euler) {
  const q = new THREE.Quaternion().setFromEuler(euler);
  const p = geo.attributes.position;
  const v = new THREE.Vector3();
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).applyQuaternion(q);
    if (v.y < lo) lo = v.y;
    if (v.y > hi) hi = v.y;
  }
  return { lo, hi, height: hi - lo };
}

function tube(fx, fy, fz, tx, ty, tz, r1, r2, seg = 7) {
  const from = new THREE.Vector3(fx, fy, fz);
  const dir = new THREE.Vector3(tx - fx, ty - fy, tz - fz);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(r2, r1, len, seg);
  g.translate(0, len / 2, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  g.applyQuaternion(q);
  g.translate(from.x, from.y, from.z);
  return g;
}

// ---------------------------------------------------------------- skins
// Limbs: the ghost crab's banded shell recipe in a warmer key, because a
// land hermit is a red-legged animal, not a sand-colored one.
function limbTexture() {
  const S = 64;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const rand = mulberry32(9241);
  const g = ctx.createLinearGradient(0, 0, 0, S);
  g.addColorStop(0, '#b5654a');
  g.addColorStop(0.5, '#d68f6c');
  g.addColorStop(1, '#a8593f');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  // joint bands (v runs along each segment)
  ctx.fillStyle = 'rgba(96,44,30,0.55)';
  ctx.fillRect(0, S * 0.02, S, S * 0.1);
  ctx.fillRect(0, S * 0.87, S, S * 0.11);
  ctx.fillStyle = 'rgba(120,58,38,0.3)';
  ctx.fillRect(0, S * 0.45, S, S * 0.09);
  // granules and the pale tubercle speckle hermits carry on the claws
  for (let i = 0; i < 300; i++) {
    ctx.fillStyle = rand() < 0.45 ? 'rgba(86,38,24,0.16)' : 'rgba(255,232,208,0.2)';
    ctx.fillRect(rand() * S, rand() * S, 1.2, 1.2);
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

// The abdomen: wet, soft, faintly banded. Almost always inside the shell,
// so it only has to survive being seen for the two seconds of the swap.
function abdomenTexture() {
  const S = 64;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const rand = mulberry32(4471);
  const g = ctx.createLinearGradient(0, 0, 0, S);
  g.addColorStop(0, '#c98a76');
  g.addColorStop(0.55, '#e0a897');
  g.addColorStop(1, '#a86a5c');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 16; i++) {
    ctx.fillStyle = 'rgba(150,86,70,0.16)';
    ctx.fillRect(0, (i / 16) * S + rand() * 2, S, 1.6);
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

// ------------------------------------------------------------- geometry
// Cephalothorax: a small dome, wider than long, flattened on top, drawn in
// at the rear where the abdomen leaves it for the shell.
function bodyGeometry() {
  const geo = new THREE.SphereGeometry(0.044, 18, 12);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i) * 1.06, y = p.getY(i) * 0.7, z = p.getZ(i) * 1.15;
    const nz = z / (0.044 * 1.15);
    if (y > 0) y *= 0.86;
    // waist: the rear narrows into the shell's mouth
    if (z < 0) { x *= 1 - 0.42 * Math.pow(-nz, 1.4); y *= 1 - 0.3 * Math.pow(-nz, 1.4); }
    p.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

// Walking leg: the ghost crab's three-segment build, shorter and stouter,
// because a hermit walks with its shell held clear of the sand.
function legGeometry() {
  return mergeGeometries([
    tube(0, 0, 0, 0.026, 0.016, 0.002, 0.0055, 0.0048),
    new THREE.SphereGeometry(0.0052, 7, 6).translate(0.026, 0.016, 0.002),
    tube(0.026, 0.016, 0.002, 0.046, 0.008, 0.004, 0.0046, 0.0038),
    new THREE.SphereGeometry(0.0042, 7, 6).translate(0.046, 0.008, 0.004),
    tube(0.046, 0.008, 0.004, 0.060, -0.020, 0.005, 0.0036, 0.0018),
    tube(0.060, -0.020, 0.005, 0.066, -0.036, 0.006, 0.0018, 0.0005),
  ]);
}

// The cheliped. A hermit's big claw is a flat, heavy plate: held across the
// front when it walks, and jammed into the aperture as a door when it hides
// (the operculum trick — that is the whole reason it fits so well). `sign`
// mirrors it, `k` scales the pair apart.
function clawGeometry(sign, k) {
  const arm = [[0, 0, 0], [0.020 * sign, -0.004, 0.014], [0.024 * sign, 0.002, 0.032]];
  const parts = [];
  const armR = [0.008, 0.0068, 0.0074];
  for (let i = 0; i < arm.length - 1; i++) {
    parts.push(tube(
      arm[i][0] * k, arm[i][1] * k, arm[i][2] * k,
      arm[i + 1][0] * k, arm[i + 1][1] * k, arm[i + 1][2] * k,
      armR[i] * k, armR[i + 1] * k, 8
    ));
    if (i > 0) parts.push(new THREE.SphereGeometry(armR[i] * k * 0.95, 8, 6)
      .translate(arm[i][0] * k, arm[i][1] * k, arm[i][2] * k));
  }
  // the palm: an egg squashed into a plate, its flat face turned outward
  const palm = new THREE.SphereGeometry(1, 14, 10);
  const pp = palm.attributes.position, pn = palm.attributes.normal;
  const HX = 0.0075, HY = 0.017, HZ = 0.023;
  for (let i = 0; i < pp.count; i++) {
    const nx = pp.getX(i), ny = pp.getY(i), nz = pp.getZ(i);
    const front = Math.max(nz, 0);
    const taper = 1 - 0.34 * Math.pow(front, 1.5);
    const sx = HX * taper, sy = HY * taper;
    pp.setXYZ(i, nx * sx * k, ny * sy * k, nz * HZ * k);
    const v = new THREE.Vector3(nx / sx, ny / sy, nz / HZ).normalize();
    pn.setXYZ(i, v.x, v.y, v.z);
  }
  palm.rotateZ(sign * 0.12);
  palm.translate(0.024 * sign * k, 0.001 * k, 0.052 * k);
  parts.push(palm);
  // two short fingers closed on each other, the fixed one below
  parts.push(tube(0.024 * sign * k, -0.007 * k, 0.068 * k, 0.027 * sign * k, -0.010 * k, 0.086 * k, 0.005 * k, 0.0012 * k, 7));
  parts.push(tube(0.024 * sign * k, 0.005 * k, 0.068 * k, 0.027 * sign * k, -0.004 * k, 0.084 * k, 0.0046 * k, 0.0011 * k, 7));
  return mergeGeometries(parts);
}

// The abdomen, in the hermit's own frame: a soft tube leaving the waist,
// swelling and then curling up and to one side the way it sits wound into
// a shell's spire. Only the first third of it ever shows.
function abdomenGeometry() {
  const parts = [];
  const N = 9;
  let prev = null;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const a = t * 1.9;                       // the curl
    const z = -0.010 - Math.sin(a) * 0.052;  // trails back...
    const y = 0.002 + (1 - Math.cos(a)) * 0.024; // ...and rolls up and over
    const x = Math.sin(a * 0.9) * 0.016;     // ...twisting to one side
    const r = 0.021 * (1 - 0.58 * Math.pow(t, 1.8)) * (0.86 + 0.4 * Math.sin(t * 2.6));
    if (prev) parts.push(tube(prev[0], prev[1], prev[2], x, y, z, prev[3], r, 9));
    parts.push(new THREE.SphereGeometry(r * 0.98, 9, 7).translate(x, y, z));
    prev = [x, y, z, r];
  }
  return mergeGeometries(parts);
}

// ------------------------------------------------------------------ assets
// Built once per island and shared by every hermit on it: the geometries,
// the two limb materials, and the drift line's own shell geometry and
// material. Each hermit only adds its own tinted clone of the shell
// material, so its shell can carry its own color.
export function buildHermitAssets() {
  const limbMap = limbTexture();
  // eye stalks and corneas, both sides merged: they are rigid parts of the
  // head, so they never need their own transforms
  const stalks = [], eyes = [];
  for (const s of [-1, 1]) {
    const st = new THREE.CylinderGeometry(0.0022, 0.003, 0.016, 7);
    st.rotateZ(-s * 0.1);
    st.rotateX(0.5);
    st.translate(0.013 * s, 0.014, 0.038);
    stalks.push(st);
    eyes.push(new THREE.SphereGeometry(0.0044, 8, 6).translate(0.0145 * s, 0.024, 0.045));
  }
  const shellGeo = spiralShellGeometry(2.6, 1.35);
  return {
    stalks: mergeGeometries(stalks),
    eyes: mergeGeometries(eyes),
    // where the shell's coil sits under the carry pose, per unit of scale
    carry: shellExtentY(shellGeo, new THREE.Euler(
      SHELL_POSE.pitch, SHELL_POSE.yaw, SHELL_POSE.roll)),
    body: bodyGeometry(),
    leg: legGeometry(),
    claws: [clawGeometry(-1, 1.35), clawGeometry(1, 0.9)], // left big, right small
    abdomen: abdomenGeometry(),
    shellGeo,
    shellMat: shellMaterial(),
    limbMap,
    abdomenMap: abdomenTexture(),
    eyeMat: new THREE.MeshStandardMaterial({ color: 0x120c06, roughness: 0.16 }),
  };
}

// The tints the drift line dresses its shells in, as Colors — a hermit is
// wearing one of these, and so is every shell it will ever move into.
export const HERMIT_SHELL_TINTS = SHELL_TINTS.map((t) => new THREE.Color(t[0], t[1], t[2]));

// -------------------------------------------------------------------- rig
// tint: the crab's own limb color. shellTint / shellSize: the shell it is
// currently wearing (size is the scatter shell's `s`, i.e. its half-width
// in meters, so a hermit and a drift shell speak the same units).
export function buildHermit(assets, tint, shellTint, shellSize = 0.085) {
  const A = assets || buildHermitAssets();
  const limbMat = new THREE.MeshStandardMaterial({
    map: A.limbMap, color: tint, roughness: 0.6,
  });
  const abdMat = new THREE.MeshStandardMaterial({
    map: A.abdomenMap, roughness: 0.34,
  });
  // the worn shell gets its own material so it can carry its own tint; the
  // map (and so the growth bands) is the drift line's
  const wornMat = A.shellMat.clone();
  wornMat.color = shellTint.clone();

  const group = new THREE.Group();

  // Everything the crab pulls in when it hides rides on one group: the
  // carapace, the eyes on their stalks and the antennae. The brain shrinks
  // and hides `head` as a unit, so nothing is ever left floating over an
  // empty shell.
  const head = new THREE.Group();
  head.position.y = 0.016;
  group.add(head);

  const body = new THREE.Mesh(A.body, limbMat);
  body.castShadow = true;
  head.add(body);

  // the abdomen hangs off the waist; the shell swallows it whole
  const abdomen = new THREE.Mesh(A.abdomen, abdMat);
  abdomen.position.set(0, 0.019, -0.032);
  abdomen.visible = false; // only bare during a swap
  group.add(abdomen);

  // eye stalks, shorter and closer-set than a ghost crab's, plus the long
  // antennae a hermit keeps sweeping the sand with
  const stalkMat = new THREE.MeshStandardMaterial({
    color: tint.clone().multiplyScalar(0.86), roughness: 0.55,
  });
  // the pair of stalks and the pair of corneas never move relative to the
  // head, so each pair ships as one mesh
  head.add(new THREE.Mesh(A.stalks, stalkMat));
  head.add(new THREE.Mesh(A.eyes, A.eyeMat));
  // the antennae do move: one pivot each, so the brain can sweep them
  const antennae = [];
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(0.010 * s, 0.010, 0.042);
    const ant = new THREE.Mesh(
      tube(0, 0, 0, 0.018 * s, 0.010, 0.070, 0.0018, 0.0004, 5), stalkMat);
    pivot.add(ant);
    head.add(pivot);
    antennae.push({ pivot, side: s });
  }

  // chelipeds on shoulder pivots: the brain swings them across the mouth of
  // the shell when the crab hides
  const claws = [];
  for (const [i, sign] of [-1, 1].entries()) {
    const pivot = new THREE.Group();
    pivot.position.set(0.036 * sign, 0.006, 0.030);
    pivot.rotation.y = -0.42 * sign;
    const claw = new THREE.Mesh(A.claws[i], limbMat);
    claw.castShadow = true;
    pivot.add(claw);
    pivot.userData.rest = { x: -0.1, y: -0.42 * sign, z: 0 };
    group.add(pivot);
    claws.push(pivot);
  }

  // Four walking legs as one instanced mesh: the brain writes a matrix per
  // leg each frame (and a zero-scale one for a leg that has been pulled
  // inside), so all four cost a single draw call.
  const legInst = new THREE.InstancedMesh(A.leg, limbMat, 4);
  legInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  legInst.castShadow = true;
  legInst.frustumCulled = false;
  const legs = [];
  const zPos = [0.020, -0.008];
  for (const side of [-1, 1]) {
    for (let i = 0; i < 2; i++) {
      legs.push({
        pos: new THREE.Vector3(0.040 * side, 0.004, zPos[i]),
        yaw: (side > 0 ? 0 : Math.PI) + (i ? -0.34 : 0.34) * side,
        phase: i * 2.6 + (side > 0 ? 0 : Math.PI),
        side,
      });
    }
  }
  group.add(legInst);

  // The shell rides on a pivot the brain rocks; the mesh under it carries
  // the scatter shell's own scale convention (s / 0.5).
  const shellPivot = new THREE.Group();
  const shell = new THREE.Mesh(A.shellGeo, wornMat);
  shell.castShadow = true;
  shell.receiveShadow = true;
  shell.rotation.set(SHELL_POSE.pitch, SHELL_POSE.yaw, SHELL_POSE.roll);
  shellPivot.add(shell);
  group.add(shellPivot);

  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(),
    _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3();

  // Size the worn shell and seat it on the crab's back. The vertical
  // offset is derived from the measured coil, not from the size directly:
  // a hermit in a roomy shell carries it higher and tipped further back,
  // which is both what they do and the only way the underside clears the
  // sand at every size.
  function setShell(tintOrNull, size) {
    if (tintOrNull) wornMat.color.copy(tintOrNull);
    if (size !== undefined) shellSize = size;
    const k = shellSize / 0.5;
    shell.scale.setScalar(k);
    shellPivot.position.set(
      SHELL_POSE.x,
      SHELL_POSE.y - A.carry.lo * k - FOOT_CLEAR,
      SHELL_POSE.z - shellSize * 0.34
    );
    return shellSize;
  }
  setShell(null, shellSize);

  // Write the legs. `swing` is the gait angle, `amp` how far they stride,
  // `out` how far they are extended (0 = pulled inside the shell, which
  // scales them away entirely).
  function poseLegs(swing, amp, out) {
    for (let i = 0; i < legs.length; i++) {
      const l = legs[i];
      if (out <= 0.001) {
        _m.makeScale(0, 0, 0);
      } else {
        _e.set(0, l.yaw, Math.sin(swing + l.phase) * amp - (1 - out) * 0.9);
        _q.setFromEuler(_e);
        _v.copy(l.pos).multiplyScalar(0.45 + 0.55 * out);
        _s.setScalar(out);
        _m.compose(_v, _q, _s);
      }
      legInst.setMatrixAt(i, _m);
    }
    legInst.instanceMatrix.needsUpdate = true;
  }
  poseLegs(0, 0, 1);

  return {
    group, head, body, abdomen, claws, legs, legInst, shell, shellPivot, antennae,
    poseLegs, setShell,
    shellSize: () => shellSize,
    // the shell's underside, relative to the crab's origin (constant by
    // construction), and how tall the coil stands once carried
    shellFloor: () => SHELL_POSE.y - FOOT_CLEAR,
    shellHeight: () => A.carry.height * (shellSize / 0.5),
    dispose: [limbMat, abdMat, wornMat],
  };
}
