// Shared constants + uniforms referenced by every material in the world.
// One object, updated once per frame, ticks all shaders together
// (waves, wet-sand line, palm sway, caustics all share the same clock).

import * as THREE from 'three';

export const WATER_LEVEL = 0;     // mean sea level; the live level is uTide
export const DAY_CYCLE_SECONDS = 720; // 12-minute full day (shared by sky + tides)

// Sun: azimuth in radians (world XZ, x=cos, z=sin), elevation in radians.
export const SUN_AZIMUTH = 2.35;
export const SUN_ELEVATION = THREE.MathUtils.degToRad(21);

export const sunDir = new THREE.Vector3(
  Math.cos(SUN_ELEVATION) * Math.cos(SUN_AZIMUTH),
  Math.sin(SUN_ELEVATION),
  Math.cos(SUN_ELEVATION) * Math.sin(SUN_AZIMUTH)
).normalize();

export const FOG_COLOR = new THREE.Color(0.70, 0.80, 0.89);
export const FOG_DENSITY = 0.00042;

export const uniforms = {
  uTime: { value: 0 },
  uSunDir: { value: sunDir.clone() },
  uSunColor: { value: new THREE.Color(1.0, 0.9, 0.72) },
  uSunI: { value: 1.0 },
  uWindDir: { value: new THREE.Vector2(0.85, 0.53).normalize() },
  uWindAmp: { value: 1.0 },
  uNightF: { value: 0 }, // 0 by day → 1 in full night
  // Bioluminescence gain: night, brightened on a moonless one and washed out
  // under a full moon (sky.js sets it from the lunar phase). Everything that
  // glows in the dark water reads THIS, not uNightF, so they move together.
  uBio: { value: 0 },
  uTide: { value: 0 },    // current tide level (m, about mean sea level y=0)
  uTideAng: { value: 0 }, // current tide angle (rad) — see swash.js sw_tideSince
  uStorm: { value: 0 },   // cloud/gloom 0..1 (sky dims, sea grays, chop rises)
  uRain: { value: 0 },    // rainfall right now 0..1 (streaks, patter, pond dimples)
  uRainWet: { value: 0 }, // rain-soaked ground 0..1 (rises with rain, dries slowly)
  uFogW: { value: 0 },    // sea-mist thickness 0..1 (milky air, the horizon goes)
  uFlash: { value: 0 },   // lightning envelope; sky.js lights the world with it
  uVent: { value: 0 },    // volcano unrest 0..1 (crater glow + plume, restless nights)
  uAsh: { value: 0 },     // ash haze over the cove 0..1 (reddens the dusk after one)
  uFogColor: { value: FOG_COLOR.clone() },
  uFogDensity: { value: FOG_DENSITY },
  uUW: { value: 0 },      // 0 above water → 1 with the camera fully submerged
  // interior freshwater ponds: (centerX, centerZ, outerRadius, surfaceY).
  // radius 0 = absent; island.js owns them, the sand and pond shaders read
  // them to know where standing fresh water is. Two slots: the main pond
  // and the smaller sister pond some islands roll.
  uLagoon: { value: new THREE.Vector4(0, 0, 0, 0) },
  uLagoon2: { value: new THREE.Vector4(0, 0, 0, 0) },
};
