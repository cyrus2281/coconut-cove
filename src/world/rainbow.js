// The rainbow. Not a picture of one: the dome below is a slice of sky whose
// every pixel knows its own angle away from the anti-solar point, and the
// colors fall where that angle puts them.
//
// Sunlight that enters a raindrop, refracts, reflects once off the back and
// leaves again comes out in a cone about 42° wide around the point directly
// opposite the sun — 40.2° for violet, 42.5° for red, because water bends
// blue light harder. That is the primary bow, red on the outside. The light
// that bounces twice inside the drop comes back between 50.3° and 53.6° with
// the order flipped, red innermost: the secondary, four times fainter and
// only worth looking for in a heavy shower. Between the two cones no light
// comes back at all, so that ring of sky is genuinely darker than the sky on
// either side of it. That is Alexander's band, and it is the giveaway that a
// double bow is real rather than painted.
//
// Two consequences the rest of this file exists to honor:
//   · the circle is centered on the anti-solar point, which sits exactly as
//     far below the horizon as the sun is above it. Past 42° of sun elevation
//     even the crown of the primary has set — so rainbows belong to mornings
//     and late afternoons, and never to noon.
//   · a bow is drawn on falling water lit from behind. It wants the moment a
//     shower pulls away and the sun gets under it, which is what the little
//     state machine at the bottom watches for.

import * as THREE from 'three';
import { uniforms } from '../core/env.js';
import { mulberry32 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';

// band geometry, in degrees from the anti-solar point
const P_MID = 41.35, P_HALF = 1.15;  // primary: violet in at 40.2, red out at 42.5
const S_MID = 51.95, S_HALF = 1.65;  // secondary: red in at 50.3, violet out at 53.6
const SECOND_REL = 0.34;             // the double bounce comes back ~4x fainter
// Outside this window the shader has nothing to say, so the dome is not even
// built there: it is a band of sky around the anti-solar point, open at the
// middle. That hole is most of the screen when you look straight down the
// axis, and not rasterizing it is the whole phone budget for this feature.
const DRAW_LO = 27, DRAW_HI = 56;

// the geometric window: below the horizon nothing is lit, above 42° the whole
// circle has set. The last few degrees are a sliver lying in the haze, so the
// bow thins out from 37° rather than snapping off at 42°.
const SUN_MIN_DEG = 0.6, SUN_FADE_DEG = 37, SUN_MAX_DEG = 42;

const FADE_IN = 10;      // seconds to come up out of nothing
const FADE_OUT = 16;     // and to go back
const HOLD = [70, 150];  // how long one bow stands before it starts leaving
const COOL = [110, 220]; // and how long the sky waits before offering another
const SECOND_ODDS = 0.25;

// how far out the dome hangs: past every landform on the horizon (the
// volcanoes are ~5 km out and write depth, so they cut the bow the way they
// should) and well inside the camera's far plane
const DOME_R = 12000;

const RAD = Math.PI / 180;
const sstep = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

const VERT = /* glsl */`
varying vec3 vPos;
void main() {
  vPos = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

// The dome is aimed so its pole *is* the anti-solar direction, which makes the
// whole shader one angle away from the pole. Output is premultiplied: rgb is
// light this sky adds, alpha is light it takes away, so one pass can both
// glow (the bows) and shade (Alexander's band).
const FRAG = /* glsl */`
uniform vec3 uUp;       // world up in the dome's own frame, for the horizon fade
uniform vec3 uTint;     // the sunlight being split, so a low sun bows red
uniform float uK;       // master strength
uniform float uSecond;  // secondary bow, 0 unless this shower rolled one
uniform float uWide;    // band width: fat drops bow tight, fine drizzle smears
uniform float uPatch;   // where this shower falls thick and where it thins out
varying vec3 vPos;

// violet (0) to red (1). Three overlapping lobes: where two of them meet the
// sum lands on the color between, so yellow and cyan come out on their own
// and the middle of the band washes pale, the way sunlight actually splits.
vec3 spectrum(float t) {
  float r = exp(-pow((t - 0.88) * 2.70, 2.0)) + 0.22 * exp(-pow((t + 0.02) * 3.60, 2.0));
  float g = exp(-pow((t - 0.56) * 3.10, 2.0));
  float b = exp(-pow((t - 0.20) * 2.90, 2.0));
  return vec3(r, g, b);
}

void main() {
  vec3 d = normalize(vPos);
  float ang = degrees(acos(clamp(d.y, -1.0, 1.0)));
  if (ang < ${DRAW_LO}.0 || ang > ${DRAW_HI}.0) discard;

  // the feet dissolve into the haze at the waterline; nothing below it
  float horizon = smoothstep(0.0, 0.055, dot(d, uUp));
  if (horizon < 0.002) discard;

  float x1 = (ang - ${P_MID.toFixed(2)}) / (${P_HALF.toFixed(2)} * uWide);
  float x2 = (ang - ${S_MID.toFixed(2)}) / (${S_HALF.toFixed(2)} * uWide);
  // Drops come in a spread of sizes, and the sun is half a degree wide, so
  // each band trails off past its violet end and cuts cleanly at its red one.
  // The two bows are mirror images, so their shoulders are mirrored too.
  float e1 = smoothstep(-1.90, -0.85, x1) * (1.0 - smoothstep(0.85, 1.35, x1));
  float e2 = smoothstep(-1.30, -0.85, x2) * (1.0 - smoothstep(0.85, 1.90, x2)) * uSecond;
  float t1 = clamp(x1 * 0.5 + 0.5, 0.0, 1.0);        // violet in, red out
  float t2 = clamp(0.5 - x2 * 0.5, 0.0, 1.0);        // and the other way round

  // the sky inside the primary carries every wavelength at once, so it sits
  // brighter than the ring outside it
  float glow = smoothstep(${DRAW_LO}.0, 36.0, ang) * (1.0 - smoothstep(38.6, 40.4, ang));
  // and between the bows, nothing comes back
  float dark = smoothstep(42.6, 44.6, ang) * (1.0 - smoothstep(48.2, 50.2, ang));

  // no shower falls evenly: one leg always stands brighter than the other
  float az = atan(d.z, d.x);  // (veil, not patch: patch is reserved in GLSL)
  float veil = 0.72 + 0.28 * (0.5 + 0.5 * sin(az * 1.7 + uPatch))
                           * (0.65 + 0.35 * sin(az * 4.3 - uPatch));

  float a = uK * horizon * veil;
  float bands = e1 + ${SECOND_REL.toFixed(2)} * e2;
  vec3 light = spectrum(t1) * e1 + spectrum(t2) * (${SECOND_REL.toFixed(2)} * e2) + vec3(0.05) * bands;
  light = light * uTint * (0.26 * a) + uTint * (0.05 * glow * a);
  // The water handing the color back takes a little of the sky behind it with
  // it. Physically small, and it is what keeps the hues from washing out
  // against a bright sky: room to be red in, not just brighter.
  float shade = 0.12 * bands + 0.09 * dark * (0.3 + 0.7 * uSecond);
  gl_FragColor = vec4(light, shade * a);
}
`;

// One bow, as a dome you sit inside. `radius` is the only thing the world and
// the component viewer disagree about: out there it hangs past the horizon
// and rides the camera, in the studio it is a few meters wide and stands over
// the islet. Everything else — the angles, the colors — is the same sky.
export function buildBow({ radius = DOME_R, seg = 128, rings = 28 } = {}) {
  // Fine enough that the chords never bow the bands: at 2.8° of arc a flat
  // segment misplaces the angle by ~0.01°, against bands 2° wide. A degree of
  // margin on each side of the drawn window covers the seams.
  const geo = new THREE.SphereGeometry(
    radius, seg, rings, 0, Math.PI * 2,
    (DRAW_LO - 1) * RAD, (DRAW_HI - DRAW_LO + 3) * RAD
  );
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uUp: { value: new THREE.Vector3(0, 1, 0) },
      uTint: { value: new THREE.Color(1, 0.95, 0.85) },
      uK: { value: 0 },
      uSecond: { value: 0 },
      uWide: { value: 1 },
      uPatch: { value: 0 },
    },
    transparent: true,
    premultipliedAlpha: true, // rgb adds light, alpha takes it away
    depthWrite: false,
    side: THREE.BackSide,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'rainbow';
  mesh.frustumCulled = false;
  // first of everything translucent: the sky is already down, and the clouds,
  // the rain and the sea all have to read in front of it
  mesh.renderOrder = -8;
  mesh.visible = false;

  const _q = new THREE.Quaternion();
  const _y = new THREE.Vector3(0, 1, 0);

  return {
    mesh,
    material: mat,
    // Point the dome's pole at the anti-solar direction, then carry world up
    // back into the dome's own frame so the shader can still find the horizon
    // (the inverse of a unit quaternion is its conjugate).
    aim(anti) {
      _q.setFromUnitVectors(_y, anti);
      mesh.quaternion.copy(_q);
      mat.uniforms.uUp.value.copy(_y).applyQuaternion(_q.conjugate());
    },
    set({ k, second, tint, wide, patch }) {
      const u = mat.uniforms;
      if (k !== undefined) u.uK.value = k;
      if (second !== undefined) u.uSecond.value = second;
      if (tint) u.uTint.value.copy(tint);
      if (wide !== undefined) u.uWide.value = wide;
      if (patch !== undefined) u.uPatch.value = patch;
      mesh.visible = u.uK.value > 0.002;
    },
  };
}

// The world's bow: the dome above, plus the little weather-watcher that
// decides when the sky has earned one.
export function buildRainbow(camera, sky) {
  const bow = buildBow();
  const anti = new THREE.Vector3();
  const tint = new THREE.Color();

  let rand = mulberry32(subSeed('rainbow'));

  const S = {
    k: 0,          // the live fade, 0..1
    active: false, // a bow is up (or on its way out)
    hold: 0,       // seconds this bow has left to stand
    cool: 0,       // seconds before the sky offers another
    second: 0,     // did this one roll a secondary
    wide: 1,       // and what its drops were like
    patch: 0,
    forced: 0,     // a debug bow skips the soaked-ground test, nothing else
    shower: 0,     // the heaviest rain this spell has thrown down, decaying
    sunEma: 0,     // smoothed sunlight, so "the sun is breaking through" means it
  };

  // roll this bow's own character: most are single, the drop size sets how
  // tight the bands run, and the patchiness picks which leg stands brighter
  function begin(order = 0, forced = false) {
    S.second = order >= 2 ? 1 : (order === 1 ? 0 : (rand() < SECOND_ODDS ? 1 : 0));
    S.wide = 0.85 + rand() * 0.45;
    S.patch = rand() * 6.28;
    S.hold = HOLD[0] + rand() * (HOLD[1] - HOLD[0]);
    S.forced = forced ? 1 : 0;
    S.active = true;
    S.cool = 0;
  }

  // The true sun, read off the clock through sky.sunNow(): uSunDir hands its
  // slot to the moon after dark, and a bow opposite the moon is not a thing
  // this island does. (Falls back to the light itself if there is no sky,
  // which only happens outside the world.)
  function sunAngles() {
    if (sky && sky.sunNow) return sky.sunNow();
    const d = uniforms.uSunDir.value;
    return { az: Math.atan2(d.z, d.x), elev: Math.asin(Math.min(Math.max(d.y, -1), 1)) };
  }
  const sunElevDeg = () => sunAngles().elev / RAD;

  // 1 while the sun sits in the window that puts a bow above the horizon
  function geomGate(elevDeg) {
    return sstep(SUN_MIN_DEG, SUN_MIN_DEG + 2.4, elevDeg)
      * (1 - sstep(SUN_FADE_DEG, SUN_MAX_DEG, elevDeg));
  }

  function update(dt, ctx) {
    const { rain = 0, cloud = 0, fog = 0, wet = 0, shower = false } = ctx || {};
    const { az, elev } = sunAngles();
    const elevDeg = elev / RAD;
    const geom = geomGate(elevDeg);

    // how much sun is actually reaching the rain, and whether that number is
    // on its way up (a shower that is breaking, not one that is arriving)
    const lit = Math.max(1 - cloud * 1.25, 0) * Math.min(geom * 1.6, 1) * (1 - fog);
    const breaking = lit - S.sunEma > 0.004;
    S.sunEma += (lit - S.sunEma) * Math.min(dt * 0.25, 1);

    // remember the shower that is ending: rain decays out of this slowly, so
    // "it was raining a minute ago" survives the rain channel reaching zero
    if (rain > S.shower) S.shower = rain;
    else S.shower *= Math.exp(-dt / 150);

    if (S.cool > 0) S.cool -= dt;
    if (S.hold > 0) S.hold -= dt;

    // ---- the clearing moment ----
    // rain falling away, ground still soaked, sun getting under the cloud.
    // A sunshower needs no clearing: it is rain and sunlight at the same
    // time, which is the whole recipe.
    const clearing = S.shower > 0.18 && rain < 0.12 && wet > 0.18
      && lit > 0.34 && (breaking || cloud < 0.3);
    const raining = shower && rain > 0.05 && lit > 0.4 && wet > 0.1;
    if (geom > 0.02 && !S.active && S.cool <= 0 && (clearing || raining)) begin();

    // it keeps standing while the sky keeps its side of the bargain. A forced
    // bow is spared the soaked-ground test and nothing else: no bow survives
    // a downpour or a lid of cloud, however hard it was asked for.
    const alive = S.hold > 0 && geom > 0.02 && rain < 0.45 && cloud < 0.8
      && (S.forced || wet > 0.05);
    const target = alive ? 1 : 0;
    const rate = dt / (target > S.k ? FADE_IN : FADE_OUT);
    S.k += Math.min(Math.abs(target - S.k), rate) * Math.sign(target - S.k);
    // gone, and done: the sky rests before it offers another one
    if (S.active && S.k <= 0.0005 && S.hold <= 0) {
      S.k = 0;
      S.active = false;
      S.forced = 0;
      S.shower = 0;
      S.cool = COOL[0] + rand() * (COOL[1] - COOL[0]);
    }

    if (S.k <= 0.002) {
      bow.set({ k: 0 });
      return;
    }

    // the ground drying under it takes the bow with it; haze and any lid of
    // cloud left over eat what remains
    const wetK = S.forced ? 1 : sstep(0.05, 0.26, wet);
    const strength = S.k * geom * wetK
      * (1 - 0.7 * Math.min(cloud, 1)) * (1 - 0.85 * fog)
      * (1 - uniforms.uNightF.value);

    // the anti-solar point: half a turn round the sky, and as far below the
    // horizon as the sun is above it
    const ce = Math.cos(elev);
    anti.set(ce * Math.cos(az), Math.sin(elev), ce * Math.sin(az)).multiplyScalar(-1);
    bow.mesh.position.copy(camera.position);
    bow.aim(anti);
    // a bow is only ever as colorful as the light making it: at sunset the
    // whole arc goes red, which is exactly what a red bow is
    tint.copy(uniforms.uSunColor.value);
    const peak = Math.max(tint.r, tint.g, tint.b) || 1;
    tint.multiplyScalar(1 / peak);
    bow.set({
      k: strength, second: S.second, tint, wide: S.wide, patch: S.patch,
    });
  }

  return {
    mesh: bow.mesh,
    update,
    // debug: put one up right now. Order 2 asks for the secondary. The sun
    // still has to be low enough — that part is not negotiable.
    force(order = 1) {
      begin(order, true);
      S.k = 1;
      return this.state();
    },
    // Walking onto a new island: forget the sky you left and re-roll this
    // island's own stream of bows. `on` for arriving mid-sunshower, which is
    // already wearing one, so it starts up rather than fading in.
    arrive(on) {
      rand = mulberry32(subSeed('rainbow'));
      S.k = 0;
      S.second = 0;
      S.hold = 0;
      S.cool = 0;
      S.shower = 0;
      S.forced = 0;
      S.active = false;
      if (on) { begin(); S.k = 1; }
      bow.set({ k: 0 }); // dark until the next update writes the real strength
    },
    state() {
      const elevDeg = sunElevDeg();
      const possible = geomGate(elevDeg) > 0.02;
      return {
        bow: +S.k.toFixed(2),
        secondary: !!S.second,
        sunElevDeg: +elevDeg.toFixed(1),
        possible,
        // where the crown of the primary stands, in degrees above the horizon
        topDeg: +Math.max(42.5 - elevDeg, 0).toFixed(1),
        holdLeft: Math.max(Math.round(S.hold), 0),
        coolLeft: Math.max(Math.round(S.cool), 0),
        ...(possible ? {} : {
          note: elevDeg > SUN_MAX_DEG
            ? 'sun too high: the whole circle is below the horizon until it drops under 42 degrees'
            : 'sun below the horizon: nothing left to light the rain',
        }),
      };
    },
  };
}
