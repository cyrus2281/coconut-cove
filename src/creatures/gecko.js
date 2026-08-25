// The gecko as an asset: a hand-span of lizard pressed flat to a rock. A
// lofted body that runs snout → wide jaw → pinched neck → broad trunk →
// hips, a fat tapering tail on two joints so it can whip, four legs splayed
// out sideways the way a lizard's are (elbows above the shoulders, feet
// turned forward) with five spread toes on each foot, and a painted skin of
// speckled granite bands with a pale belly.
//
// gecko.js (in world/) owns the bask/dart/peek brain and drives the hips,
// the tail joints and the head; the /components viewer drives them from
// buttons.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../core/rng.js';
import { tube } from './crab.js';

// ---------------------------------------------------------------- skin
// A gecko on a shore boulder is basalt-coloured on purpose: mottled gray
// with darker cross-bands, a scatter of pale tubercles, and a belly that
// goes cream. v runs back (0) → belly (1) on the lofted rings.
function geckoTextures(tint) {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const b = document.createElement('canvas');
  b.width = b.height = S;
  const bctx = b.getContext('2d');
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, S, S);
  const rand = mulberry32(6607);

  const back = tint.clone();
  const flank = tint.clone().lerp(new THREE.Color(0xbfae95), 0.35);
  const belly = new THREE.Color(0xe4d8c2);
  const hex = (col) => '#' + col.getHexString();
  const g = ctx.createLinearGradient(0, 0, 0, S);
  g.addColorStop(0, hex(back.clone().multiplyScalar(0.85)));
  g.addColorStop(0.34, hex(back));
  g.addColorStop(0.62, hex(flank));
  g.addColorStop(1, hex(belly));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);

  // cross-bands: u runs snout → tail, so these are the chevrons down its back
  for (let i = 0; i < 7; i++) {
    const x = S * (0.06 + i * 0.135) + (rand() - 0.5) * 6;
    ctx.fillStyle = `rgba(56,46,38,${0.2 + rand() * 0.16})`;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.quadraticCurveTo(x + 7, S * 0.3, x - 2, S * 0.58);
    ctx.lineTo(x + 11, S * 0.58);
    ctx.quadraticCurveTo(x + 18, S * 0.3, x + 11, 0);
    ctx.closePath();
    ctx.fill();
  }
  // mottling and pale tubercles, echoed as bump
  for (let i = 0; i < 700; i++) {
    const x = rand() * S, y = rand() * S * 0.72;
    const r = 0.9 + rand() * 2.1;
    const pale = rand() < 0.45;
    ctx.fillStyle = pale ? `rgba(226,214,190,${0.2 + rand() * 0.3})`
      : `rgba(44,36,30,${0.12 + rand() * 0.2})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    if (pale) {
      bctx.fillStyle = 'rgba(226,226,226,0.6)';
      bctx.beginPath();
      bctx.arc(x, y, r, 0, Math.PI * 2);
      bctx.fill();
    }
  }
  // fine granular skin everywhere
  for (let i = 0; i < 2600; i++) {
    const x = rand() * S, y = rand() * S;
    ctx.fillStyle = rand() < 0.5 ? 'rgba(40,32,26,0.07)' : 'rgba(240,232,214,0.07)';
    ctx.fillRect(x, y, 1.2, 1.2);
    bctx.fillStyle = rand() < 0.5 ? 'rgba(80,80,80,0.4)' : 'rgba(198,198,198,0.4)';
    bctx.fillRect(x, y, 1.2, 1.2);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const bump = new THREE.CanvasTexture(b);
  return { map, bump };
}

// ------------------------------------------------------------- geometry
// Loft a run of flattened elliptical rings along +z. Each station is
// [z, halfWidth, halfHeight, yCentre]; u runs along the body, v around it,
// so the skin's bands and belly land where they should.
function loft(stations, ring = 10) {
  const pos = [], uv = [], idx = [];
  const rows = [];
  for (let i = 0; i < stations.length; i++) {
    const [z, w, h, y] = stations[i];
    const row = [];
    for (let k = 0; k <= ring; k++) {
      const a = (k / ring) * Math.PI * 2 - Math.PI / 2; // start at the spine
      row.push(pos.length / 3);
      pos.push(Math.cos(a) * w, y + Math.sin(a) * h, z);
      // the canvas paints back at its top and belly at its bottom, and the
      // upload flips rows, so the spine (ring top) wants v = 1 and the
      // belly (ring bottom, where the ring starts) wants v = 0
      uv.push(i / (stations.length - 1), 1 - Math.abs(((k / ring) * 2) % 2 - 1));
    }
    rows.push(row);
  }
  // winding: rings run counterclockwise seen from +z while the stations
  // march toward -z, so the outward face is (this ring, NEXT ring, this
  // ring's neighbour) — the other order turns the skin inside out and
  // culling erases the gecko from above and below
  for (let i = 0; i < rows.length - 1; i++) {
    for (let k = 0; k < ring; k++) {
      idx.push(rows[i][k], rows[i + 1][k], rows[i][k + 1]);
      idx.push(rows[i][k + 1], rows[i + 1][k], rows[i + 1][k + 1]);
    }
  }
  // cap both ends: an open loft is a punched-out ring you can see straight
  // through (head-on, the snout tip showed the sky through the mouth)
  const cap = (row, st, u, facing) => {
    const c = pos.length / 3;
    pos.push(0, st[3], st[0]);
    uv.push(u, 0.5);
    for (let k = 0; k < ring; k++) {
      if (facing > 0) idx.push(c, row[k], row[k + 1]);
      else idx.push(c, row[k + 1], row[k]);
    }
  };
  cap(rows[0], stations[0], 0, 1);                                   // toward +z
  cap(rows[rows.length - 1], stations[stations.length - 1], 1, -1);  // toward -z
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

// snout at +z, vent at the back; wide at the jaw, pinched at the neck,
// broadest across the ribs, and flat as a coaster throughout
function bodyGeometry() {
  return loft([
    [0.056, 0.0035, 0.0030, 0.004],  // snout tip
    [0.048, 0.0115, 0.0068, 0.004],  // nostrils
    [0.034, 0.0210, 0.0098, 0.003],  // the wide jaw
    [0.022, 0.0195, 0.0100, 0.002],  // back of the skull
    [0.012, 0.0130, 0.0082, 0.001],  // pinched neck
    [-0.002, 0.0205, 0.0105, 0],     // shoulders
    [-0.020, 0.0230, 0.0112, 0],     // ribs, the broadest point
    [-0.038, 0.0205, 0.0105, 0],     // waist
    [-0.052, 0.0190, 0.0100, 0],     // hips
    [-0.060, 0.0140, 0.0082, 0],     // vent
  ]);
}

// two tail joints, each its own loft so the brain can whip them
function tailGeometry(seg) {
  return seg === 0
    ? loft([
      [0, 0.0140, 0.0082, 0],
      [-0.018, 0.0132, 0.0080, 0],  // geckos carry the fat in the tail base
      [-0.036, 0.0106, 0.0066, 0],
    ], 8)
    : loft([
      [0, 0.0106, 0.0066, 0],
      [-0.022, 0.0072, 0.0046, 0],
      [-0.044, 0.0040, 0.0026, 0],
      [-0.060, 0.0012, 0.0009, 0],
    ], 8);
}

// One leg, laid out along +x: the humerus goes out and back, the elbow
// stands above the shoulder (that is what makes a lizard a lizard), the
// forearm drops to the rock, and the foot spreads five toes flat.
//
// The hip places the far side by spinning it half a turn, and a half turn
// is a rotation, not a mirror: a shared geometry ends up with one elbow
// kinked aft and the other kinked forward, an arm bending backwards. So
// each limb is built with its own chirality `f`, which flips every
// fore-aft offset (and the toe fan) so both sides come out true mirrors.
function legGeometry(front, side) {
  const reach = front ? 0.030 : 0.034;
  const f = (front ? 1 : -1) * side;
  const parts = [
    tube(0, 0, 0, reach * 0.62, 0.009, -0.004 * f, 0.0052, 0.0042, 6),
    new THREE.SphereGeometry(0.0044, 6, 5)
      .translate(reach * 0.62, 0.009, -0.004 * f),
    tube(reach * 0.62, 0.009, -0.004 * f,
      reach, -0.006, 0.006 * f, 0.0038, 0.0028, 6),
  ];
  // the foot: a flat pad and five splayed toes, pressed to the rock
  const pad = new THREE.SphereGeometry(0.0058, 7, 6);
  pad.scale(1, 0.36, 1);
  pad.translate(reach + 0.004, -0.0088, 0.007 * f);
  parts.push(pad);
  for (let t = 0; t < 5; t++) {
    const a = f * (0.55 + (t - 2) * 0.42);
    parts.push(tube(
      reach + 0.004, -0.0092, 0.007 * f,
      reach + 0.004 + Math.cos(a) * 0.011, -0.0096, 0.007 * f + Math.sin(a) * 0.011,
      0.0016, 0.0007, 4
    ));
  }
  return mergeGeometries(parts);
}

// -------------------------------------------------------------------- rig
export function buildGecko(tint = new THREE.Color(0x8a7d6b)) {
  const { map, bump } = geckoTextures(tint);
  const skin = new THREE.MeshStandardMaterial({
    map, bumpMap: bump, bumpScale: 0.0012, roughness: 0.72,
  });
  const limbMat = new THREE.MeshStandardMaterial({
    map, bumpMap: bump, bumpScale: 0.0008, roughness: 0.74,
  });
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x1a1206, roughness: 0.12 });

  const group = new THREE.Group();

  const body = new THREE.Mesh(bodyGeometry(), skin);
  body.castShadow = true;
  group.add(body);

  // the eyes: lidless beads set into the skull, gold ringing a slit pupil
  const irisMat = new THREE.MeshStandardMaterial({ color: 0xbd8f34, roughness: 0.25 });
  for (const s of [-1, 1]) {
    const iris = new THREE.Mesh(new THREE.SphereGeometry(0.0046, 8, 7), irisMat);
    iris.scale.set(0.85, 1, 1);
    iris.position.set(0.0172 * s, 0.0086, 0.0312);
    group.add(iris);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.0034, 7, 6), eyeMat);
    pupil.scale.set(0.5, 1.05, 1);
    pupil.position.set(0.0190 * s, 0.0088, 0.0322);
    group.add(pupil);
  }

  // tail: two joints hanging off the vent, chained so a whip travels down it
  const tailRoot = new THREE.Group();
  tailRoot.position.set(0, 0, -0.060);
  const t0 = new THREE.Mesh(tailGeometry(0), skin);
  t0.castShadow = true;
  tailRoot.add(t0);
  const tailTip = new THREE.Group();
  tailTip.position.set(0, 0, -0.036);
  const t1 = new THREE.Mesh(tailGeometry(1), skin);
  t1.castShadow = true;
  tailTip.add(t1);
  tailRoot.add(tailTip);
  group.add(tailRoot);
  const tail = [tailRoot, tailTip];

  // four legs on shoulder pivots, splayed out sideways, each side wearing
  // its own mirror of the limb (see legGeometry)
  const legs = [];
  const mount = [
    { z: -0.002, front: true, fan: 0.5 },
    { z: -0.050, front: false, fan: -0.5 },
  ];
  for (const m of mount) {
    for (const side of [-1, 1]) {
      const hip = new THREE.Group();
      hip.position.set(0.017 * side, -0.001, m.z);
      hip.rotation.y = (side > 0 ? 0 : Math.PI) + m.fan * side;
      const leg = new THREE.Mesh(legGeometry(m.front, side), limbMat);
      leg.castShadow = true;
      hip.add(leg);
      group.add(hip);
      legs.push({ hip, front: m.front, side, phase: (m.front ? 0 : Math.PI) + (side > 0 ? Math.PI : 0) });
    }
  }

  // 11 cm snout to vent, and the tail adds as much again
  return { group, tail, legs };
}
