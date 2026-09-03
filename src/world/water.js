// Ocean surface: concentric high-detail disk around the island plus a far
// ring out to the horizon, one custom shader. Gerstner swell displaces the
// vertices; the fragment stage does depth-based color/transparency, shoreline
// foam fronts, whitecaps, sun glitter and an analytic sky reflection.

import * as THREE from 'three';
import { uniforms } from '../core/env.js';
import { swashUniforms, SWASH_GLSL } from './swash.js';
import { hmapHalf, shoreRange } from './island.js';
import { waterNormalTexture, foamTexture } from '../core/textures.js';

// Concentric grid: dense rings across the shoreline's whole radial sweep
// (the disk is origin-centered while the lobed shore wobbles by ±60m+),
// sparser out over the shelf, sparse across the deep.
function buildDiskGeometry(minS, maxS) {
  const THETA = 540;
  const radii = [0.5];
  let r = 0.5;
  while (r < minS - 50) { r += 12; radii.push(r); }   // hidden under the island
  while (r < maxS + 55) { r += 1.9; radii.push(r); }  // surf band: swash lift + bores
  while (r < maxS + 130) { r += 4.6; radii.push(r); } // shelf
  while (r < maxS + 235) { r += 9.5; radii.push(r); } // drop-off into the deep

  const rings = radii.length;
  const verts = new Float32Array(rings * (THETA + 1) * 3);
  let vi = 0;
  for (let ri = 0; ri < rings; ri++) {
    for (let ti = 0; ti <= THETA; ti++) {
      const a = (ti / THETA) * Math.PI * 2;
      verts[vi++] = Math.cos(a) * radii[ri];
      verts[vi++] = 0;
      verts[vi++] = Math.sin(a) * radii[ri];
    }
  }
  // exact size, computed up front — this disk used to grow a plain JS array
  // through ~460k pushes before setIndex converted it anyway
  const idx = new Uint32Array((rings - 1) * THETA * 6);
  let ic = 0;
  const stride = THETA + 1;
  for (let ri = 0; ri < rings - 1; ri++) {
    for (let ti = 0; ti < THETA; ti++) {
      const a = ri * stride + ti;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      // wound to face +Y (x=cos/z=sin sweeps clockwise seen from above)
      idx[ic++] = a; idx[ic++] = b; idx[ic++] = c;
      idx[ic++] = b; idx[ic++] = d; idx[ic++] = c;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.userData.outerRadius = radii[radii.length - 1];
  return geo;
}

// The swell: direction (xz), amplitude (m), wavelength (m) and the extra
// amplitude trim the shader applies at the call. This table is the single
// source of truth for the wave shape — the GLSL consts below are printed from
// it, and seaSurfaceY() sums the same four waves on the CPU so everything that
// swims can be held under the water the shader actually draws.
const SWELL = [
  { dir: [1.0, 0.25], amp: 0.25, len: 33.0, scale: 1.0 },
  { dir: [0.72, 0.62], amp: 0.14, len: 17.0, scale: 1.0 },
  { dir: [-0.28, 0.94], amp: 0.08, len: 8.5, scale: 1.0 },
  { dir: [0.55, -0.80], amp: 0.045, len: 4.7, scale: 0.8 },
];
const STEEP = 0.62;
const wavesGLSL = SWELL.map((w) => [w.dir[0], w.dir[1], w.amp, w.len]
  .map((v) => v.toFixed(3)).join(', '));
// what the CPU twin needs, worked out once: unit direction, wavenumber and
// the deep-water phase speed
for (const w of SWELL) {
  const dl = Math.hypot(w.dir[0], w.dir[1]);
  w.dx = w.dir[0] / dl;
  w.dz = w.dir[1] / dl;
  w.k = 6.28318 / w.len;
  w.c = Math.sqrt(9.8 / w.k);
}

// The primary swell as the rest of the island reads it: unit direction,
// wavenumber and phase speed (plus the wavelength). The garden eels face into
// it and bow in time with it, so a change to the table above moves them too.
export function primarySwell() {
  const w = SWELL[0];
  return { dx: w.dx, dz: w.dz, k: w.k, c: w.c, len: w.len };
}

// Waves flatten as the water shallows and fade out before the mesh grows too
// sparse to resolve them — mirrors ampScale in the vertex shader below.
// The fade radii scale with the island (buildOcean refreshes them per seed);
// the JS twin and the uWaveFade uniform always read the same values so
// seaSurfaceY stays honest for everything that swims.
const WAVE_FADE = { a: 150, b: 220 };
function swellScale(x, z, depth) {
  const shallow = THREE.MathUtils.clamp(depth / 1.8, 0.1, 1.0);
  return shallow * (1 - THREE.MathUtils.smoothstep(Math.hypot(x, z), WAVE_FADE.a, WAVE_FADE.b));
}

// Height of the sea surface over (x, z) right now, given the terrain height
// there: mean level + tide + the Gerstner sum, the CPU twin of the vertex
// shader's displacement. Only the vertical term is mirrored; the horizontal
// roll of a Gerstner crest slides a vertex sideways, which matters to how the
// swell looks and not to the question this answers — where the underside of
// the water is. The nearshore swash lift is left out too, which only ever
// raises the surface, so a clearance measured from here stays honest.
export function seaSurfaceY(x, z, ground) {
  const tide = uniforms.uTide.value;
  const ampScale = swellScale(x, z, tide - ground);
  const t = uniforms.uTime.value;
  let y = tide;
  for (let i = 0; i < SWELL.length; i++) {
    const w = SWELL[i];
    y += w.amp * w.scale * ampScale
      * Math.sin(w.k * (w.dx * x + w.dz * z - w.c * t));
  }
  return y;
}

const VERT = /* glsl */ `
uniform float uTime;
uniform float uTide;
uniform sampler2D uHeight;
uniform float uHmapHalf;
uniform vec2 uWaveFade;
uniform vec4 uZone1;
uniform float uZone1Ph;
uniform vec4 uZone2;
uniform float uZone2Ph;

${SWASH_GLSL}

varying vec3 vWPos;
varying vec3 vNormalGeo;
varying float vWaveH;

float terrainH(vec2 p) {
  if (abs(p.x) > uHmapHalf - 2.0 || abs(p.y) > uHmapHalf - 2.0) return -14.0;
  return texture2D(uHeight, p / (2.0 * uHmapHalf) + 0.5).r;
}

const vec4 W0 = vec4(${wavesGLSL[0]});
const vec4 W1 = vec4(${wavesGLSL[1]});
const vec4 W2 = vec4(${wavesGLSL[2]});
const vec4 W3 = vec4(${wavesGLSL[3]});
const float STEEP = ${STEEP.toFixed(2)};

void gerstner(vec4 w, vec2 p, float t, float ampScale, inout vec3 disp, inout vec3 nrm) {
  vec2 dir = normalize(w.xy);
  float amp = w.z * ampScale;
  float k = 6.28318 / w.w;
  float c = sqrt(9.8 / k); // deep-water dispersion
  float f = k * (dot(dir, p) - c * t);
  float q = STEEP / (k * amp * 4.0 + 1.0);
  float ca = cos(f), sa = sin(f);
  disp.x += q * amp * dir.x * ca;
  disp.z += q * amp * dir.y * ca;
  disp.y += amp * sa;
  nrm.x -= dir.x * k * amp * ca;
  nrm.z -= dir.y * k * amp * ca;
  nrm.y -= q * k * amp * sa;
}

void main() {
  vec3 wp = (modelMatrix * vec4(position, 1.0)).xyz;
  wp.y += uTide; // the whole surface breathes with the tide
  float hTerr = terrainH(wp.xz);
  float depth0 = uTide - hTerr;

  // waves flatten as the water shallows, and fade out before the mesh
  // becomes too sparse to resolve them (the far ring stays flat)
  float shallow = clamp(depth0 / 1.8, 0.1, 1.0);
  float distFade = 1.0 - smoothstep(uWaveFade.x, uWaveFade.y, length(wp.xz));
  float ampScale = shallow * distFade;

  vec3 disp = vec3(0.0);
  vec3 nrm = vec3(0.0, 1.0, 0.0);
  gerstner(W0, wp.xz, uTime, ampScale * ${SWELL[0].scale.toFixed(2)}, disp, nrm);
  gerstner(W1, wp.xz, uTime, ampScale * ${SWELL[1].scale.toFixed(2)}, disp, nrm);
  gerstner(W2, wp.xz, uTime, ampScale * ${SWELL[2].scale.toFixed(2)}, disp, nrm);
  gerstner(W3, wp.xz, uTime, ampScale * ${SWELL[3].scale.toFixed(2)}, disp, nrm);

  wp += disp;

  // surge zones: long-period swash bores lift the nearshore surface, driving
  // the waterline a few feet up the beach and back
  float az = atan(wp.z, wp.x);
  float H1 = uZone1.z * sw_angFall(az, uZone1.x, uZone1.y);
  float H2 = uZone2.z * sw_angFall(az, uZone2.x, uZone2.y);
  float lift = H1 * sw_shape(fract((uTime - uZone1Ph) / uZone1.w))
             + H2 * sw_shape(fract((uTime - uZone2Ph) / uZone2.w));
  wp.y += lift * (1.0 - smoothstep(0.4, 2.2, depth0));

  vWPos = wp;
  vNormalGeo = normalize(nrm);
  vWaveH = disp.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const FRAG = /* glsl */ `
precision highp float;

uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform sampler2D uHeight;
uniform float uHmapHalf;
uniform sampler2D uNormalTex;
uniform sampler2D uFoamTex;
uniform vec3 uDeepColor;
uniform vec3 uShallowColor;
uniform vec3 uSkyZenith;
uniform vec3 uSkyHorizon;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uBio;
uniform float uStorm;
uniform float uRain;
uniform float uWindAmp;
uniform vec2 uCapFade;
uniform int uDebug;
uniform vec4 uZone1;
uniform float uZone1Ph;
uniform vec4 uZone2;
uniform float uZone2Ph;

${SWASH_GLSL}

varying vec3 vWPos;
varying vec3 vNormalGeo;
varying float vWaveH;

float terrainH(vec2 p) {
  if (abs(p.x) > uHmapHalf - 2.0 || abs(p.y) > uHmapHalf - 2.0) return -14.0;
  return texture2D(uHeight, p / (2.0 * uHmapHalf) + 0.5).r;
}

vec3 sampleDetailNormal(vec2 p) {
  vec3 n1 = texture2D(uNormalTex, p * 0.13 + uTime * vec2(0.021, 0.013)).rgb * 2.0 - 1.0;
  vec3 n2 = texture2D(uNormalTex, p * 0.041 - uTime * vec2(0.011, 0.017)).rgb * 2.0 - 1.0;
  vec3 n3 = texture2D(uNormalTex, p * 0.35 + uTime * vec2(-0.04, 0.05)).rgb * 2.0 - 1.0;
  return normalize(vec3(n1.xy + n2.xy * 1.4 + n3.xy * 0.5, n1.z * 3.0));
}

vec3 skyColor(vec3 rd) {
  float t = clamp(rd.y, 0.0, 1.0);
  vec3 c = mix(uSkyHorizon, uSkyZenith, pow(t, 0.42));
  float s = max(dot(rd, uSunDir), 0.0);
  c += uSunColor * (pow(s, 800.0) * 10.0 + pow(s, 10.0) * 0.07);
  return c;
}

void main() {
  float hTerr = terrainH(vWPos.xz);
  float depth = max(vWPos.y - hTerr, 0.0);

  vec3 V = normalize(cameraPosition - vWPos);
  float viewDist = length(cameraPosition - vWPos);
  float detailFade = 1.0 - smoothstep(60.0, 700.0, viewDist);

  // normal: geometric swell + scrolling ripple detail (tangent ~ world axes on a
  // plane). Both flatten with distance so the horizon reads as a calm gradient
  // instead of high-contrast reflection banding.
  float geoFade = 1.0 - 0.85 * smoothstep(180.0, 500.0, viewDist);
  vec3 dn = sampleDetailNormal(vWPos.xz);
  // rain pocks the surface: fast-scrolling high-frequency jitter
  float dimple = (texture2D(uFoamTex, vWPos.xz * 1.9 + uTime * vec2(2.9, 3.7)).r - 0.5)
               + (texture2D(uFoamTex, vWPos.xz * 2.7 - uTime * vec2(3.4, 2.6)).r - 0.5);
  // the wind roughens the surface on its own (a fresh breeze under a blue
  // sky, glass under a windless mist); the squall piles more on top
  float chop = 0.85 + 0.15 * uWindAmp + 0.75 * uStorm;
  vec3 N = normalize(vec3(
    vNormalGeo.x * geoFade + dn.x * (0.30 * detailFade + 0.045) * chop + dimple * 0.34 * uRain * detailFade,
    1.0,
    vNormalGeo.z * geoFade + dn.y * (0.30 * detailFade + 0.045) * chop + dimple * 0.30 * uRain * detailFade
  ));

  float NdV = max(dot(N, V), 0.0);
  float fresnel = 0.021 + 0.979 * pow(1.0 - NdV, 5.0);
  // let the lagoon's own color win over sky reflection in the shallows
  fresnel *= mix(0.5, 1.0, smoothstep(0.4, 6.0, depth));

  // opacity from the view path through the column; hue from vertical depth
  // (scattered light climbs back up, so a lagoon stays turquoise even at
  // grazing angles — only true deep water goes navy)
  float pathLen = depth / max(abs(V.y), 0.12);
  float absorb = 1.0 - exp(-pathLen * 0.34);
  vec3 body = mix(uShallowColor, uDeepColor, 1.0 - exp(-depth * 0.30));
  body *= 0.45 + 0.55 * max(dot(vec3(0.0, 1.0, 0.0), uSunDir), 0.0);
  // squalls drain the color out of the sea
  float lum = dot(body, vec3(0.33, 0.4, 0.27));
  body = mix(body, vec3(lum * 0.7, lum * 0.82, lum * 0.82), uStorm * 0.6);

  // sun-through-the-wave scatter when looking toward the light
  float scatter = pow(max(dot(V, -uSunDir + vec3(0.0, 0.35, 0.0)), 0.0), 3.0)
    * clamp(vWaveH * 1.6 + 0.4, 0.0, 1.0)
    * (1.0 - smoothstep(4.0, 14.0, depth));
  body += vec3(0.02, 0.36, 0.32) * scatter * 0.7;

  // reflection
  vec3 R = reflect(-V, N);
  R.y = max(R.y, 0.02);
  vec3 refl = skyColor(R) * 0.88;

  // sun glitter: tight spec that broadens with distance, then hands the
  // far field over to the sky-reflection sun glow (kills shimmer aliasing)
  vec3 H = normalize(uSunDir + V);
  float specFar = smoothstep(30.0, 400.0, viewDist);
  float specPow = mix(760.0, 120.0, specFar);
  float spec = pow(max(dot(N, H), 0.0), specPow) * mix(3.4, 0.8, specFar);
  spec += pow(max(dot(N, H), 0.0), 48.0) * 0.08;
  spec *= 1.0 - smoothstep(300.0, 900.0, viewDist);

  // ---- foam ----
  float m = texture2D(uFoamTex, vWPos.xz * 0.115 + vec2(uTime * 0.012, 0.0)).r;
  float m2 = texture2D(uFoamTex, vWPos.xz * 0.045 - vec2(0.0, uTime * 0.009)).r;
  float mottle = m * 0.65 + m2 * 0.35;

  // frothy collar right at the sand line
  float edge = 1.0 - smoothstep(0.02, 0.34, depth);
  float edgeFoam = edge * smoothstep(0.34, 0.66, mottle + edge * 0.22);

  // discrete wave fronts rolling in over the shallows
  float ph = fract(depth * 0.42 - uTime * 0.1 + m2 * 0.18);
  float front = smoothstep(0.80, 0.90, ph) * (1.0 - smoothstep(0.94, 1.0, ph));
  float frontFoam = front * (1.0 - smoothstep(0.3, 3.0, depth)) * smoothstep(0.42, 0.75, mottle);

  // rare whitecaps on open-water crests (not in the far fade-out zone)
  float cap = smoothstep(0.5, 0.68, vWaveH) * smoothstep(0.8, 0.97, m) * 0.22
    * smoothstep(2.0, 5.0, depth) * (1.0 - smoothstep(uCapFade.x, uCapFade.y, viewDist));

  // churning white bore front while a surge rushes up the beach
  float azF = atan(vWPos.z, vWPos.x);
  float H1f = uZone1.z * sw_angFall(azF, uZone1.x, uZone1.y);
  float H2f = uZone2.z * sw_angFall(azF, uZone2.x, uZone2.y);
  float bore =
      (H1f / max(uZone1.z, 1e-3)) * clamp(sw_riseVel(fract((uTime - uZone1Ph) / uZone1.w)) * 0.5, 0.0, 1.5)
    + (H2f / max(uZone2.z, 1e-3)) * clamp(sw_riseVel(fract((uTime - uZone2Ph) / uZone2.w)) * 0.5, 0.0, 1.5);
  float boreFoam = bore * (1.0 - smoothstep(0.12, 0.9, depth)) * smoothstep(0.28, 0.6, mottle);

  float foam = clamp(edgeFoam + frontFoam * 0.85 + cap + boreFoam * 0.85, 0.0, 1.0);
  vec3 foamCol = vec3(0.92, 0.95, 0.96) * (0.55 + 0.45 * max(dot(vec3(0, 1, 0), uSunDir), 0.0));

  // ---- seen from below: Snell's window overhead, a mirror everywhere else ----
  if (!gl_FrontFacing) {
    vec3 Vd = -V; // camera → surface, points up-ish
    // refract out into the air; a zero vector means total internal reflection
    vec3 rr = refract(Vd, -N, 1.334);
    float tir = step(dot(rr, rr), 1e-5);
    vec3 skyRefr = skyColor(normalize(rr + vec3(0.0, 1e-4, 0.0))) * 1.12;
    // outside the window the surface mirrors the water back at itself
    vec3 mirrorCol = uFogColor * 0.85 + uDeepColor * 0.10;
    mirrorCol += uSunColor * pow(max(dot(reflect(Vd, N), uSunDir), 0.0), 60.0) * 0.12;
    // the window rim shimmers with the wave normals (N is already perturbed)
    float win = (1.0 - tir) * smoothstep(0.0, 0.15, dot(Vd, N) - 0.655);
    vec3 col = mix(mirrorCol, skyRefr, win);
    // wave crests carry their foam on the underside too
    col = mix(col, foamCol * 0.72, foam * 0.5);
    float fogF = 1.0 - exp(-uFogDensity * uFogDensity * viewDist * viewDist);
    col = mix(col, uFogColor, fogF);
    float uAlpha = mix(0.97, 0.88, win); // the window is clearer than the mirror
    uAlpha = max(uAlpha, foam * 0.95);
    uAlpha = mix(uAlpha, 1.0, fogF);
    gl_FragColor = vec4(col, uAlpha);
    return;
  }

  // ---- compose ----
  vec3 col = mix(body, refl, fresnel) + uSunColor * spec;
  col = mix(col, foamCol, foam * 0.92);

  // bioluminescent plankton: churned water glows electric blue-green at night.
  // Agitation ~ how hard the water is breaking, so the bore front blazes,
  // rolling fronts trace arcs and whitecaps twinkle far out. uBio carries how
  // dark the night actually is: on a moonless one the surf is the brightest
  // thing in the cove, under a full moon it is washed back out of it.
  float agit = clamp(edgeFoam * 0.7 + frontFoam + boreFoam * 1.5 + cap * 2.2, 0.0, 1.15);
  col += vec3(0.10, 1.45, 1.20) * pow(agit, 1.5)
    * (0.30 + 0.70 * smoothstep(0.35, 0.85, m)) * uBio;

  float alpha = clamp(0.16 + absorb * 0.9 + fresnel * 0.8, 0.0, 1.0);
  alpha = max(alpha, foam * 0.95);
  alpha = max(alpha, min(agit, 1.0) * min(uBio, 1.0) * 0.85);
  // ragged, noise-broken feather at the exact waterline
  alpha *= smoothstep(0.0, 0.035 + mottle * 0.05, depth);

  // manual exp2 fog + extra aerial haze right at the horizon line
  float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * viewDist * viewDist);
  fogFactor = max(fogFactor, smoothstep(500.0, 8000.0, viewDist) * 0.62);
  col = mix(col, uFogColor, fogFactor);

  gl_FragColor = vec4(col, alpha);

  #ifdef WATER_DEBUG
  if (uDebug == 1) gl_FragColor = vec4(vec3(depth / 16.0), 1.0);
  if (uDebug == 2) gl_FragColor = vec4(vec3(alpha), 1.0);
  if (uDebug == 3) gl_FragColor = vec4(vec3(foam), 1.0);
  if (uDebug == 4) gl_FragColor = vec4(refl, 1.0);
  if (uDebug == 5) gl_FragColor = vec4(vec3(fogFactor), 1.0);
  if (uDebug == 6) gl_FragColor = vec4(vec3(fresnel), 1.0);
  if (uDebug == 7) gl_FragColor = vec4(body, 1.0);
  #endif
}
`;

export function buildOcean(heightTex) {
  const { min: minS, max: maxS } = shoreRange();
  // swell dies out past the island's own waters; the far ring stays flat
  WAVE_FADE.a = maxS + 60;
  WAVE_FADE.b = maxS + 140;
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide, // the underside is the snorkeler's ceiling
    defines: { WATER_DEBUG: 1 },
    uniforms: {
      uDebug: { value: 0 },
      ...swashUniforms,
      uTime: uniforms.uTime,
      uTide: uniforms.uTide,
      uSunDir: uniforms.uSunDir,
      uSunColor: { value: new THREE.Color(1.0, 0.86, 0.62) },
      uHeight: { value: heightTex },
      uHmapHalf: { value: hmapHalf() },
      uWaveFade: { value: new THREE.Vector2(WAVE_FADE.a, WAVE_FADE.b) },
      uCapFade: { value: new THREE.Vector2(220, 480) },
      uNormalTex: { value: waterNormalTexture() },
      uFoamTex: { value: foamTexture() },
      uDeepColor: { value: new THREE.Color(0.02, 0.16, 0.29) },
      uShallowColor: { value: new THREE.Color(0.05, 0.5, 0.46) },
      uSkyZenith: { value: new THREE.Color(0.16, 0.36, 0.72) },
      uSkyHorizon: { value: new THREE.Color(0.42, 0.60, 0.82) },
      uFogColor: uniforms.uFogColor,
      uFogDensity: uniforms.uFogDensity,
      uBio: uniforms.uBio,
      uStorm: uniforms.uStorm,
      uRain: uniforms.uRain,
      uWindAmp: uniforms.uWindAmp,
    },
  });

  const group = new THREE.Group();
  group.name = 'ocean';

  const diskGeo = buildDiskGeometry(minS, maxS);
  const inner = new THREE.Mesh(diskGeo, mat);
  inner.frustumCulled = false;
  inner.renderOrder = 2; // after footprint decals so floods tint them
  group.add(inner);

  const outerGeo = new THREE.RingGeometry(diskGeo.userData.outerRadius, 30000, 128, 12);
  outerGeo.rotateX(-Math.PI / 2);
  const outer = new THREE.Mesh(outerGeo, mat);
  outer.frustumCulled = false;
  outer.renderOrder = 2;
  group.add(outer);

  return { group, material: mat };
}
