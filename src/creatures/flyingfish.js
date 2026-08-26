// The flying fish as an asset: a slim four-winged exocoetid built from
// fishcraft, plus two pairs of membrane blades that are NOT fishcraft fins.
// A pectoral fin in fishcraft is glued to the flank; these have to move, so
// every wing vertex carries its own root (aWing = side, root→tip fraction,
// root x) and stows in the vertex shader, driven by the per-instance aFlight
// the brain eases — the same trick as the butterfly's wing fold.
//
// The fold is NOT a rotation. A rigid blade swung shut on a hinge stands its
// chord up on edge, and with a 10cm root chord that reads as a sail bolted
// to the fish's back (it was tried; it looked exactly like that). A real fin
// pleats: the rays collapse together onto the flank and rake aft as they go.
// So the fold scales the SPAN toward the body and rakes what is left, which
// leaves a thin swept sliver lying along the flank — a folded pectoral.
//
// The geometry's rest pose is the GLIDE (aFlight = 1, no transform at all);
// swimming is the deformed pose. world/flyingfish.js owns the arcs.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fishGeometry, fishTexture, tintFinStrip } from './fishcraft.js';
import { uniforms } from '../core/env.js';
import { uwAttach, UW_WPOS_VERT, UW_FRAG_DECL, UW_CAUSTIC_FRAG } from '../world/underwater.js';

export const FLYER_LEN = 0.24;    // nose to tail fork, metres
const HEIGHT = 0.040, WIDTH = 0.030;

// The shader's flank line, shared by both wing pairs. The blades' own roots
// sit a few millimetres off it (the pelvics ride lower on the belly), far
// too little to read once a wing is stowed.
const WHY = -0.004, WHZ = 0.012;
// the closed fan, at aFlight = 0: how much span survives, how far aft the
// collapsing rays rake, and how far they settle down the flank
const FOLD_KEEP = 0.14, FOLD_RAKE = 0.55, FOLD_DROP = 0.10;

// One membrane blade. Three chordwise rows (leading edge, mid, trailing) so
// the section can carry a little camber, `ns` spanwise stations out to the
// tip. UVs land in the fin strip with SPAN along u, because that is the
// direction fishTexture rakes its rays — so the rays read as wing spars.
function wingBlade({ side, hx, hy, span, rootC, tipC, rake, rise, camber, ns }) {
  const rows = 3;
  const pos = [], uv = [], aw = [], idx = [];
  for (let j = 0; j <= ns; j++) {
    const u = j / ns;
    const zz = side * (WHZ + span * Math.pow(u, 0.94));
    const xLE = hx + 0.004 - rake * u;
    const chord = rootC + (tipC - rootC) * Math.pow(u, 0.7);
    const yBase = hy + rise * Math.pow(u, 0.85);
    for (let c = 0; c < rows; c++) {
      const cf = c * 0.5; // 0 leading edge → 1 trailing edge
      pos.push(
        xLE - chord * cf,
        yBase + camber * Math.sin(Math.PI * cf) * (1 - 0.55 * u),
        zz
      );
      uv.push(0.862 + 0.118 * u, 0.08 + 0.84 * cf);
      aw.push(side, u, hx);
    }
  }
  for (let j = 0; j < ns; j++) {
    for (let c = 0; c < rows - 1; c++) {
      const a = j * rows + c, b = a + 1, d = a + rows, e = d + 1;
      // wound so both blades' normals point up out of the wing
      if (side > 0) idx.push(a, b, d, b, e, d);
      else idx.push(a, d, b, b, d, e);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('aWing', new THREE.Float32BufferAttribute(aw, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo.toNonIndexed();
}

function flyerGeometry() {
  // the body: a blunt-nosed tube, dorsal set well back, deeply forked tail
  // with room for the lower lobe that does the tail-tapping
  const body = fishGeometry({
    len: FLYER_LEN, height: HEIGHT, width: WIDTH,
    peak: 0.32, blunt: 0.68, peduncle: 0.13,
    slices: 15, ring: 9, snoutDroop: 0.16,
    eyeBulge: { u: 0.08, v: 0.6, k: 0.3 },
    gillFlare: { u: 0.17, k: 0.07 },
    caudal: { type: 'fork', l: 0.30, h: 1.5 },
    dorsal: { h: 0.55, u0: 0.60, u1: 0.75 },
    anal: { h: 0.42, u0: 0.64, u1: 0.78 },
    pect: null, pelvic: null, // the wings below stand in for both
  });
  // the body never folds: aWing.x = 0 keeps it out of the hinge branch
  body.setAttribute('aWing',
    new THREE.Float32BufferAttribute(new Float32Array(body.attributes.position.count * 3), 3));

  const blades = [];
  for (const side of [1, -1]) {
    blades.push(wingBlade({
      side, hx: 0.072, hy: -0.003, span: 0.160,
      rootC: 0.100, tipC: 0.020, rake: 0.050,
      rise: 0.014, camber: 0.005, ns: 6,
    }));
    blades.push(wingBlade({ // the hind pair: "four-winged", half the reach
      side, hx: -0.020, hy: -0.011, span: 0.062,
      rootC: 0.048, tipC: 0.012, rake: 0.020,
      rise: -0.004, camber: 0.003, ns: 3,
    }));
  }

  const geo = mergeGeometries([body, ...blades]);
  geo.computeBoundingSphere();
  return geo;
}

function flyerSkin() {
  const { map, bump } = fishTexture((h) => {
    // deep-sea countershading: a hard steel-blue back over a chrome flank
    // that goes white at the keel
    h.base([[0, '#f6f8f9'], [0.40, '#e2ebf1'], [0.60, '#95b6cf'],
      [0.82, '#3d6f9c'], [1, '#1c3a62']]);
    h.scales({ rows: 6, light: 0.11, dark: 0.06, from: 0.08 });
    h.stripe(0.56, 0.045, 'rgba(234,242,248,0.85)'); // the mirror seam
    h.stripe(0.63, 0.018, 'rgba(70,96,120,0.45)');
    h.shade(0.62);
    h.lateral(0.58, 'rgba(24,38,54,0.2)');
    h.gill(0.155, 0.8);
    h.mouth(0.03, 0.36, 0.026);
    h.eye(0.072, 0.6, 0.155, '#38424e'); // the big dark eye of a night flyer
  }, { W: 320, H: 160, finColor: '#8ea9c0', rayColor: 'rgba(40,60,84,0.35)' });

  // the membranes: smoky and translucent, thinning toward the tip, with a
  // few heavier spars raked out from the root
  tintFinStrip(map, (ctx, x, y, w, hh) => {
    const g = ctx.createLinearGradient(x, 0, x + w, 0);
    g.addColorStop(0, 'rgba(152,178,200,0.82)');
    g.addColorStop(0.55, 'rgba(112,146,176,0.66)');
    g.addColorStop(1, 'rgba(72,104,138,0.78)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, hh);
    ctx.strokeStyle = 'rgba(36,54,76,0.45)';
    ctx.lineWidth = 1.7;
    for (let i = 0; i < 9; i++) {
      const yy = y + ((i + 0.5) / 9) * hh;
      ctx.beginPath();
      ctx.moveTo(x, yy);
      ctx.lineTo(x + w, yy + (i % 2 ? 3 : -3));
      ctx.stroke();
    }
  });
  return { map, bump };
}

// The one deformation, written once. The lit material and the shadow depth
// material both run it — a spread-wing shadow under a fish with its fins
// stowed is the kind of thing you only notice in the studio, where the fish
// is exactly what you came to look at.
const HALF = (FLYER_LEN / 2).toFixed(4), LEN = FLYER_LEN.toFixed(4);

const FLYER_DECL = /* glsl */ `
  attribute vec3 aWig;     // per instance: tail phase, amplitude, rate
  attribute float aFlight; // per instance: 0 folded in water → 1 spread
  attribute vec3 aWing;    // per vertex: side, root→tip, root x
  uniform float uTime;
`;

const FLYER_DEFORM = /* glsl */ `
{
  // how far down the body this vertex is: 0 at the nose, 1 at the tail
  float whipU = clamp((${HALF} - transformed.x) / ${LEN}, 0.0, 1.0);
  if (abs(aWing.x) > 0.5) {
    float side = aWing.x;
    vec3 root = vec3(aWing.z, ${WHY.toFixed(4)}, side * ${WHZ.toFixed(4)});
    vec3 p = transformed - root;
    vec3 q = vec3(p.x, p.y, p.z * side); // +q.z is outboard, either side
    float fold = 1.0 - aFlight;
    // the fan shuts: every ray's reach collapses onto the flank and rakes
    // aft on the way, which is how a fin stows
    float reach = q.z;
    q.z = reach * mix(1.0, ${FOLD_KEEP.toFixed(3)}, fold);
    q.x -= reach * fold * ${FOLD_RAKE.toFixed(3)};
    q.y -= reach * fold * ${FOLD_DROP.toFixed(3)};
    // a stiff membrane in the airstream: a tremble, not a flap
    q.y += sin(uTime * 24.0 + aWig.x + aWing.y * 3.0) * 0.010 * aWing.y * aFlight;
    transformed = root + vec3(q.x, q.y, q.z * side);
    // the blade rides its own root through the body's beat rather than
    // whipping like the tail it happens to reach back over
    whipU = clamp((${HALF} - aWing.z) / ${LEN}, 0.0, 1.0);
  }
  float fph = uTime * 8.5 * aWig.z + aWig.x;
  float fenv = 0.030 + pow(whipU, 2.2) * 0.16;
  transformed.z += (sin(fph - whipU * 4.2) - sin(fph) * 0.35 * (1.0 - whipU))
    * fenv * ${LEN} * aWig.y;
}
`;

function flyerMaterial({ map, bump }) {
  const mat = new THREE.MeshPhysicalMaterial({
    map,
    roughness: 0.28, metalness: 0.45,
    clearcoat: 0.65, clearcoatRoughness: 0.35,
    iridescence: 0.55, iridescenceIOR: 1.3,
    iridescenceThicknessRange: [120, 480],
    side: THREE.DoubleSide, // the wings are paper: both faces are seen
  });
  mat.bumpMap = bump;
  mat.bumpScale = 0.6 * FLYER_LEN * 0.004;

  mat.onBeforeCompile = (shader) => {
    uwAttach(shader); // brings uTime along with the caustic uniforms
    shader.vertexShader = `${FLYER_DECL}
      varying vec3 vWPos;
    ` + shader.vertexShader
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      ${FLYER_DEFORM}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
      ${UW_WPOS_VERT}`);
    shader.fragmentShader = UW_FRAG_DECL + shader.fragmentShader
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      ${UW_CAUSTIC_FRAG}`);
  };
  mat.customProgramCacheKey = () => 'flyingfish-v1';
  return mat;
}

// The shadow twin: same wings, same beat, no shading.
function flyerDepthMaterial() {
  const mat = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    side: THREE.DoubleSide,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.vertexShader = FLYER_DECL + shader.vertexShader
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      ${FLYER_DEFORM}`);
  };
  mat.customProgramCacheKey = () => 'flyingfish-depth-v1';
  return mat;
}

export function flyingFishAsset() {
  const geo = flyerGeometry();
  return {
    geo,
    mat: flyerMaterial(flyerSkin()),
    depth: flyerDepthMaterial(),
    len: FLYER_LEN,
  };
}

// The per-instance wing state: 0 = folded and swimming, 1 = spread and
// gliding. The brain eases it; the shader reads it.
export function flightAttribute(geo, count) {
  const flight = new Float32Array(count);
  const attr = new THREE.InstancedBufferAttribute(flight, 1);
  attr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aFlight', attr);
  return { flight, attr };
}
