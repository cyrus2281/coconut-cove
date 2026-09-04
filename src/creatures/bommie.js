// The cleaning station's bommie: a lone limestone pinnacle standing on the
// sand off the drop-off, the way Gona Bara Bara's does in Milne Bay — a
// coral head five metres tall in nine of water, with a plateau on top the
// cleaners hold and a rubble skirt at its foot. It speaks the reef's own
// language (world/reef.js): the same weathered-boulder shaping (fbm lumps,
// ridged creases, gouges shaded as ambient shadow) over grey limestone with
// coralline pink crust, an algae film in the hollows and a sand dusting on
// the shoulders, and a crown of the reef's own corals, fans, sponges and
// whips off the reef library. world/station.js sites it; the /components
// page shows one alone.

import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, Simplex2 } from '../core/rng.js';
import {
  reefGeometry, reefMaterial, FAN_TINTS, SPONGE_TINTS, LETTUCE_TINTS, WHIP_TINTS, ANEM_TINTS,
} from '../world/reef.js';

const sm = (x) => { x = Math.min(Math.max(x, 0), 1); return x * x * (3 - 2 * x); };
const lerp = THREE.MathUtils.lerp;
const n3 = (noise, x, y, z, oct = 3) => noise.fbm(x + y * 0.71, z - y * 0.71, oct);

// the pinnacle: a stretched, displaced icosphere, base at y = 0, flaring at
// the foot and flattened into a plateau on top
function pinnacleGeometry(seed, height, radius) {
  const rand = mulberry32(seed);
  const noise = new Simplex2(seed);
  const geo = mergeVertices(new THREE.IcosahedronGeometry(1, 12));
  const p = geo.attributes.position;
  const n = p.count;
  const col = new Float32Array(n * 3);
  const ph = rand() * 40;
  const v = new THREE.Vector3();
  let top = 0;
  for (let i = 0; i < n; i++) {
    v.set(p.getX(i), p.getY(i), p.getZ(i)).normalize();
    const yy = v.y;
    const lump = noise.fbm(v.x * 1.1 + ph, v.z * 1.1 + yy * 0.9, 3) * 0.22;
    const ridge = (0.55 - Math.abs(n3(noise, v.x * 2.8 + ph, yy * 2.8, v.z * 2.8, 3))) * 0.16;
    const gouge = -Math.abs(n3(noise, v.x * 6.0 - ph, yy * 6.0, v.z * 6.0, 2)) * 0.08;
    const fine = n3(noise, v.x * 13, yy * 13, v.z * 13, 2) * 0.018;
    const k = 1 + lump + ridge + gouge + fine;
    // a column that narrows toward the shoulder and swells at the foot
    const flare = 1.0 - 0.28 * Math.max(yy, 0) + 0.22 * Math.max(-yy - 0.4, 0);
    const X = v.x * k * radius * flare, Z = v.z * k * radius * flare;
    let Y = yy * k;
    if (Y > 0.55) Y = 0.55 + (Y - 0.55) * 0.42; // the plateau
    Y = (Y + 1) * 0.5 * height;
    p.setXYZ(i, X, Y, Z);
    if (Y > top && Math.hypot(X, Z) < radius * 0.5) top = Y;

    // colour: grey limestone, pink crust in patches, algae in the hollows,
    // sand dusted onto the shoulders, the gouges shaded dark
    const crust = n3(noise, v.x * 2.1 + ph * 2, yy * 1.7, v.z * 2.1, 3);
    const grain = n3(noise, v.x * 12 + ph, yy * 12, v.z * 12, 2);
    let r = 0.28 + grain * 0.09, g = 0.26 + grain * 0.08, b = 0.23 + grain * 0.07;
    if (crust > 0.30) {
      const kk = sm((crust - 0.30) / 0.12) * 0.8;
      r = lerp(r, 0.46, kk); g = lerp(g, 0.23, kk); b = lerp(b, 0.30, kk);
    } else if (crust < -0.3) {
      const kk = sm((-crust - 0.3) / 0.12) * 0.85;
      r = lerp(r, 0.10, kk); g = lerp(g, 0.19, kk); b = lerp(b, 0.08, kk);
    }
    const dust = Math.min(Math.max((yy - 0.35) * 1.1, 0), 0.3) * (0.5 + 0.5 * grain);
    r = lerp(r, 0.62, dust); g = lerp(g, 0.57, dust); b = lerp(b, 0.45, dust);
    const ao = Math.max(1 + gouge * 9.0 + (ridge < 0 ? ridge * 2.5 : 0), 0.34);
    const shade = (0.70 + 0.30 * Math.min(Math.max(yy + 0.5, 0), 1)) * ao;
    col[i * 3] = r * shade; col[i * 3 + 1] = g * shade; col[i * 3 + 2] = b * shade;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return { geo, top };
}

// Returns the station's furniture in its own space (base on the sand at the
// origin) with `top`, the plateau's height, and `r`, the footprint radius.
export function buildBommie(seed, { height = 4.8, radius = 2.2 } = {}) {
  const rand = mulberry32(seed ^ 0x3c6ef372);
  const group = new THREE.Group();
  group.name = 'bommie';
  const { geo, top } = pinnacleGeometry(seed, height, radius);
  const rockMat = reefMaterial('rock');
  const rock = new THREE.Mesh(geo, rockMat);
  rock.name = 'bommie-rock';
  group.add(rock);

  // a seat on the rock: the vertex nearest a bearing and a height fraction,
  // with its normal, so the crown grows out of the surface rather than
  // floating beside it
  const pos = geo.attributes.position, nrm = geo.attributes.normal;
  const seat = (az, yFrac) => {
    let best = -1, bestD = Infinity;
    const cx = Math.cos(az), cz = Math.sin(az);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const rr = Math.hypot(x, z) || 1e-4;
      const d = (1 - (x * cx + z * cz) / rr) * 2 + Math.abs(y / height - yFrac) * 3;
      if (d < bestD) { bestD = d; best = i; }
    }
    return {
      p: new THREE.Vector3(pos.getX(best), pos.getY(best), pos.getZ(best)),
      n: new THREE.Vector3(nrm.getX(best), nrm.getY(best), nrm.getZ(best)),
    };
  };
  // the plateau's height under a spot near the axis
  const plateau = (x, z) => {
    let y = 0;
    for (let i = 0; i < pos.count; i++) {
      if (Math.hypot(pos.getX(i) - x, pos.getZ(i) - z) < 0.35) y = Math.max(y, pos.getY(i));
    }
    return y || top;
  };

  // ---- the crown and the flanks: instanced per kind, off the reef library ----
  const kinds = {};
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(),
    _v = new THREE.Vector3(), _s = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
  const put = (kind, x, y, z, scale, tint = null, yaw = rand() * Math.PI * 2, tilt = 0.08, normal = null) => {
    if (normal) {
      // lean the piece onto the surface it sits on, then spin it about that
      _q.setFromUnitVectors(_up, normal);
      _q.multiply(new THREE.Quaternion().setFromAxisAngle(_up, yaw));
    } else {
      _e.set((rand() - 0.5) * tilt * 2, yaw, (rand() - 0.5) * tilt * 2);
      _q.setFromEuler(_e);
    }
    _v.set(x, y, z);
    _s.set(scale, scale, scale);
    _m.compose(_v, _q, _s);
    (kinds[kind] ??= []).push({ m: _m.clone(), tint });
  };
  const pick = (tints) => tints[Math.floor(rand() * tints.length)];

  // on the plateau: a table coral to one side, two brains, rosettes, whips,
  // sponges, a couple of anemones and a staghorn
  const rTop = radius * 0.55;
  const onTop = (kind, n, rMin, rMax, sMin, sMax, tints, dy = -0.03) => {
    for (let i = 0; i < n; i++) {
      const a = rand() * Math.PI * 2, rr = rMin + rand() * (rMax - rMin);
      const x = Math.cos(a) * rr * rTop, z = Math.sin(a) * rr * rTop;
      const s = sMin + rand() * (sMax - sMin);
      put(kind, x, plateau(x, z) + dy * s, z, s, tints ? pick(tints) : null);
    }
  };
  onTop('table', 1, 0.35, 0.6, 0.9, 1.15, null, -0.02);
  onTop('brain', 2, 0.2, 0.8, 0.45, 0.7, null, -0.05);
  onTop('stagA', 1, 0.4, 0.8, 0.6, 0.85, null, -0.02);
  onTop('lettuce', 4, 0.1, 0.95, 0.7, 1.0, LETTUCE_TINTS);
  onTop('whip', 5, 0.3, 1.0, 0.7, 1.1, WHIP_TINTS);
  onTop('sponge', 2, 0.5, 1.0, 0.6, 0.9, SPONGE_TINTS);
  onTop('anemone', 2, 0.2, 0.8, 0.8, 1.1, ANEM_TINTS, -0.005);
  // on the flanks: gorgonians and sponges growing out of the wall
  for (let i = 0; i < 4; i++) {
    const az = (i / 4) * Math.PI * 2 + rand() * 1.2;
    const { p, n } = seat(az, 0.45 + rand() * 0.35);
    put('fan', p.x, p.y, p.z, 0.8 + rand() * 0.6, pick(FAN_TINTS), rand() * Math.PI * 2, 0, n);
  }
  for (let i = 0; i < 3; i++) {
    const az = rand() * Math.PI * 2;
    const { p, n } = seat(az, 0.3 + rand() * 0.5);
    put('sponge', p.x, p.y, p.z, 0.6 + rand() * 0.6, pick(SPONGE_TINTS), rand() * Math.PI * 2, 0, n);
  }
  for (let i = 0; i < 3; i++) {
    const az = rand() * Math.PI * 2;
    const { p } = seat(az, 0.08 + rand() * 0.2);
    put('urchin', p.x * 1.02, p.y - 0.02, p.z * 1.02, 0.7 + rand() * 0.5, null);
  }
  // the rubble skirt: boulders shouldered against the foot, half in the sand
  for (let i = 0; i < 4; i++) {
    const az = (i / 4) * Math.PI * 2 + rand() * 1.1, rr = radius * (1.05 + rand() * 0.35);
    const s = 0.55 + rand() * 0.5;
    put('rock', Math.cos(az) * rr, -0.35 * s, Math.sin(az) * rr, s, null);
  }

  const _c = new THREE.Color();
  for (const [kind, list] of Object.entries(kinds)) {
    const inst = new THREE.InstancedMesh(reefGeometry(kind), reefMaterial(kind), list.length);
    inst.name = 'bommie-' + kind;
    list.forEach((it, i) => {
      inst.setMatrixAt(i, it.m);
      const t = it.tint;
      inst.setColorAt(i, t ? _c.setRGB(t[0], t[1], t[2]) : _c.setRGB(1, 1, 1));
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();
    inst.boundingSphere.radius += 1;
    group.add(inst);
  }

  return { group, top, r: radius * 1.4, h: height, rTop };
}
