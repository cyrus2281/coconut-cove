// Atmosphere + day/night cycle. One full day lasts DAY_CYCLE_SECONDS.
// A single directional light plays the sun by day and the moon by night;
// every tone in the scene (sky, fog, hemisphere, water palette, clouds,
// stars, caustic strength) is lerped from the sun's elevation, and the
// image-based ambient light is rebaked from the live sky on a throttle.

import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { uniforms, FOG_COLOR, FOG_DENSITY, DAY_CYCLE_SECONDS } from '../core/env.js';
import { cloudTexture } from '../core/textures.js';
import { mulberry32 } from '../core/rng.js';
import { tideFromTod, tideAmpFor, setTideAmp } from './swash.js';
import {
  phaseAt, illumination, moonlight, phaseName, paintMoon, SYNODIC_DAYS,
} from './moon.js';

export { DAY_CYCLE_SECONDS };
const DAY_FRAC = 0.72;    // fraction of the cycle the sun owns (~7.9 min up, ~4.1 min down)
const AZ0 = -1.17;        // start-of-cycle azimuth offset
const START_TOD = 0.60;   // begin in golden afternoon, ~90s before sunset colors

// Both bodies hand over at the same depth below the horizon, which keeps
// elevation continuous across the day/night seam. It has to be: every tone in
// the scene is a pure function of sun elevation, so a step here skips the dusk
// crossfade instead of playing it. (The sun used to reach the seam at 0° and
// resume at -6.9°, snapping the palettes from 78% dusk straight to night.)
const HANDOVER = 0.12;
const SUN_PEAK = 0.80, MOON_PEAK = 0.70;  // noon / midnight elevations
const SUN_DIP = 0.50, MOON_DIP = 0.40;    // how deep the off-duty body rides

// The two moments sleeping in the hammock aims at, read straight off the arc
// above: sunrise/sunset are where the sun's elevation crosses the horizon on
// the way up and down, midnight is the middle of the moon's window.
// Both are exported: the volcano measures its restless nights between them,
// and the dusk-timed systems (the bat colony's roost-burst, the hatchling
// boil) key their windows off sunset.
export const SUNRISE_TOD = DAY_FRAC * Math.asin(HANDOVER / (SUN_PEAK + HANDOVER)) / Math.PI;
export const SUNSET_TOD = DAY_FRAC - SUNRISE_TOD;
const MIDNIGHT_TOD = DAY_FRAC + (1 - DAY_FRAC) / 2;

const sstep = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

// three-key palette evaluated by sun elevation (degrees)
class Palette {
  constructor(day, dusk, night) {
    this.day = new THREE.Color(...day);
    this.dusk = new THREE.Color(...dusk);
    this.night = new THREE.Color(...night);
  }
  get(elevDeg, out) {
    return out.copy(this.night)
      .lerp(this.dusk, sstep(-7, 3, elevDeg))
      .lerp(this.day, sstep(7, 20, elevDeg));
  }
}

const PAL = {
  light: new Palette([1.0, 0.9, 0.75], [1.0, 0.42, 0.18], [0.55, 0.65, 0.95]),
  fog: new Palette([0.70, 0.80, 0.89], [0.68, 0.48, 0.40], [0.018, 0.032, 0.055]),
  hemiSky: new Palette([0.55, 0.71, 0.88], [0.48, 0.34, 0.38], [0.07, 0.09, 0.16]),
  hemiGround: new Palette([0.82, 0.72, 0.55], [0.52, 0.36, 0.28], [0.05, 0.05, 0.07]),
  cloud: new Palette([2.6, 2.5, 2.35], [2.7, 1.3, 0.9], [0.10, 0.12, 0.18]),
  sunShared: new Palette([1.0, 0.9, 0.72], [1.0, 0.5, 0.24], [0.5, 0.6, 0.9]),
  waterSun: new Palette([1.0, 0.86, 0.62], [1.0, 0.45, 0.18], [0.35, 0.45, 0.75]),
  waterZenith: new Palette([0.16, 0.36, 0.72], [0.09, 0.14, 0.42], [0.012, 0.022, 0.055]),
  waterHorizon: new Palette([0.42, 0.60, 0.82], [0.88, 0.46, 0.28], [0.035, 0.05, 0.09]),
  waterShallow: new Palette([0.05, 0.5, 0.46], [0.05, 0.32, 0.28], [0.008, 0.05, 0.06]),
  waterDeep: new Palette([0.02, 0.16, 0.29], [0.015, 0.09, 0.17], [0.004, 0.016, 0.035]),
};

// The morning after a restless night on the volcano: fine ash drifts over
// the cove on the trade wind and burns that evening down into coppers. It is
// a modifier, not a palette — every tone still comes from PAL above, then
// leans this way by uAsh, so a clear dusk and an ash dusk are the same sky
// with the air changed.
const ASH_AIR = new THREE.Color(0.44, 0.18, 0.13);  // what the haze itself is
const ASH_SUN = new THREE.Color(0.98, 0.30, 0.10);  // and what it leaves of the sun

function dirFrom(az, elev, out) {
  return out.set(
    Math.cos(elev) * Math.cos(az),
    Math.sin(elev),
    Math.cos(elev) * Math.sin(az)
  ).normalize();
}

// horizontal streak, bright head at the right, soft gaussian cross-section
function streakTexture() {
  const W = 128, H = 16;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(W, H);
  for (let j = 0; j < H; j++) {
    const dy = (j + 0.5) / H - 0.5;
    const g = Math.exp(-dy * dy * 26);
    for (let i = 0; i < W; i++) {
      const u = i / (W - 1);
      const head = Math.pow(u, 3.2);                 // brightens toward the head
      const tip = 1 - Math.max(0, (u - 0.94)) / 0.06; // rounded head tip
      const a = Math.min(head * tip, 1) * g;
      const k = (j * W + i) * 4;
      img.data[k] = 235; img.data[k + 1] = 240; img.data[k + 2] = 255;
      img.data[k + 3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// The disc itself is moon.js's business (maria, terminator, earthshine,
// halo). One texture wraps one canvas for the life of the session and is
// repainted in place whenever the phase has moved a step worth an upload.
function moonTexture() {
  const t = new THREE.CanvasTexture(paintMoon(0.5));
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildSky(scene, renderer, camera) {
  const sky = new Sky();
  sky.scale.setScalar(4500);
  const u = sky.material.uniforms;
  u.turbidity.value = 3.4;
  u.rayleigh.value = 3.1;
  u.mieCoefficient.value = 0.009;
  u.mieDirectionalG.value = 0.94;

  // The scattering model behind this dome has no knob for "the air is full
  // of volcanic ash" — its palette is physics, with nowhere to put a
  // mountain in it. So the sky takes the ash on the way out instead: the
  // same channel that reddens the fog and the cloud bellies burns the green
  // and blue out of the dome's own color, hardest down near the horizon
  // where the light has the furthest to come through it.
  u.uAshK = { value: 0 };
  u.uAshCol = { value: new THREE.Color(1.05, 0.34, 0.17) };
  sky.material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace(
        'varying vec3 vWorldPosition;',
        `varying vec3 vWorldPosition;
        uniform float uAshK;
        uniform vec3 uAshCol;`
      )
      .replace(
        'gl_FragColor = vec4( retColor, 1.0 );',
        `vec3 ashDir = normalize( vWorldPosition - cameraPosition );
        float ashBand = 1.0 - smoothstep( 0.0, 0.5, ashDir.y );
        retColor = mix( retColor, retColor * uAshCol, uAshK * ( 0.35 + 0.65 * ashBand ) );
        gl_FragColor = vec4( retColor, 1.0 );`
      );
  };
  // the env twin below shares this shader source, so say which one we are or
  // whichever compiled first would hand its program to the other
  sky.material.customProgramCacheKey = () => 'ashSky';
  scene.add(sky);

  // ambient IBL rebaked from a tiny twin of the sky
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const envSky = new Sky();
  envSky.scale.setScalar(80);
  Object.keys(u).forEach((k) => {
    if (!envSky.material.uniforms[k]) return; // the ash tint is the big dome's alone
    const val = u[k].value;
    envSky.material.uniforms[k].value = val && val.clone ? val.clone() : val;
  });
  envScene.add(envSky);
  // Each bake is a real hitch (PMREM = 6 face renders + a blur chain + a
  // fresh render target), so bakes must be RARE. Azimuth never forces one:
  // the env is baked with the sun due +X at the given elevation, and
  // scene.environmentRotation spins it to the live azimuth every frame,
  // continuously and for free. Only an elevation change (the sky actually
  // looking different) triggers a rebake. size 64 because the env only
  // feeds blurred ambient + rough reflections.
  let envRT = null;
  function bakeEnv(elev) {
    envSky.material.uniforms.sunPosition.value
      .set(Math.cos(elev), Math.sin(elev), 0);
    const rt = pmrem.fromScene(envScene, 0.04, 0.1, 100, { size: 64 });
    scene.environment = rt.texture;
    if (envRT) envRT.dispose();
    envRT = rt;
  }
  scene.environmentIntensity = 0.55;

  // one light, two jobs (sun by day, moon by night — same shadow rig).
  // The island is far bigger than any shadow map, so the ortho box follows
  // the player, snapped to the shadow texel grid so the map never shimmers.
  const SHADOW_HALF = 110;
  const sun = new THREE.DirectionalLight(0xffffff, 3.0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  const sc = sun.shadow.camera;
  sc.left = -SHADOW_HALF; sc.right = SHADOW_HALF;
  sc.top = SHADOW_HALF; sc.bottom = -SHADOW_HALF;
  sc.near = 60; sc.far = 640;
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.1; // terrain casts now: hold acne on the slopes
  scene.add(sun);
  scene.add(sun.target);

  // snap the follow point to the shadow camera's texel grid in light space
  // (same basis three's lookAt builds: right = up×dir, up = dir×right)
  const _lRight = new THREE.Vector3(), _lUp = new THREE.Vector3(), _snap = new THREE.Vector3();
  function snapShadowTarget(dir, follow, out) {
    _lRight.set(dir.z, 0, -dir.x);
    if (_lRight.lengthSq() < 1e-6) _lRight.set(1, 0, 0);
    _lRight.normalize();
    _lUp.crossVectors(dir, _lRight);
    const texel = (2 * SHADOW_HALF) / 4096;
    const px = Math.round(follow.dot(_lRight) / texel) * texel;
    const py = Math.round(follow.dot(_lUp) / texel) * texel;
    const pz = follow.dot(dir);
    return out.copy(_lRight).multiplyScalar(px)
      .addScaledVector(_lUp, py)
      .addScaledVector(dir, pz);
  }

  const hemi = new THREE.HemisphereLight(0x8cb5e0, 0xd1b78c, 0.55);
  scene.add(hemi);

  scene.fog = new THREE.FogExp2(FOG_COLOR, FOG_DENSITY);

  // clouds
  const clouds = [];
  {
    const texA = cloudTexture(71);
    const texB = cloudTexture(72);
    const rand = (a, b) => a + Math.random() * (b - a);
    for (let i = 0; i < 9; i++) {
      const mat = new THREE.SpriteMaterial({
        map: i % 2 ? texA : texB,
        color: new THREE.Color(2.6, 2.5, 2.35),
        transparent: true,
        opacity: rand(0.55, 0.8),
        depthWrite: false,
        fog: true,
      });
      const s = new THREE.Sprite(mat);
      const r = rand(600, 1800);
      const a = rand(0, Math.PI * 2);
      s.position.set(Math.cos(a) * r, rand(200, 420), Math.sin(a) * r);
      const w = rand(180, 420);
      s.scale.set(w, w * rand(0.30, 0.42), 1);
      scene.add(s);
      clouds.push({ sprite: s, speed: rand(0.9, 2.2), baseOpacity: mat.opacity });
    }
  }

  // stars
  let starsObj = null;
  const starMat = new THREE.PointsMaterial({
    size: 2.2,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  {
    const rand = mulberry32(97);
    const N = 1400;
    const pos = new Float32Array(N * 3);
    const col = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      // uniform-ish points on the upper dome
      const zc = 0.06 + rand() * 0.94;
      const a = rand() * Math.PI * 2;
      const rr = Math.sqrt(Math.max(1 - zc * zc, 0));
      pos[i * 3] = Math.cos(a) * rr * 3300;
      pos[i * 3 + 1] = zc * 3300;
      pos[i * 3 + 2] = Math.sin(a) * rr * 3300;
      const b = 0.35 + Math.pow(rand(), 2.2) * 0.65;
      const warm = rand();
      col[i * 3] = b * (warm > 0.8 ? 1.0 : 0.85);
      col[i * 3 + 1] = b * 0.9;
      col[i * 3 + 2] = b * (warm > 0.8 ? 0.8 : 1.0);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const stars = new THREE.Points(g, starMat);
    stars.frustumCulled = false;
    scene.add(stars);
    starsObj = stars;
  }

  // shooting stars: a tiny pool of streak sprites, spawned at random while
  // the stars are out. The sprite is rotated in screen space to match the
  // projected travel direction each frame.
  const meteors = [];
  {
    const tex = streakTexture();
    for (let i = 0; i < 3; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      }));
      s.scale.set(310, 13, 1);
      s.visible = false;
      scene.add(s);
      meteors.push({ sprite: s, age: 1e9, dur: 0.5, pos: new THREE.Vector3(), vel: new THREE.Vector3() });
    }
  }
  let meteorWait = 6;
  const _mNorm = new THREE.Vector3(), _mP1 = new THREE.Vector3(), _mP2 = new THREE.Vector3();

  function spawnMeteor(dur, azHint) {
    const m = meteors.find((mm) => mm.age >= mm.dur);
    if (!m) return false;
    const a = azHint !== undefined ? azHint : Math.random() * Math.PI * 2;
    const elev = 0.45 + Math.random() * 0.65;
    m.pos.set(
      Math.cos(elev) * Math.cos(a) * 3200,
      Math.sin(elev) * 3200,
      Math.cos(elev) * Math.sin(a) * 3200
    );
    // travel roughly along the dome, biased downward
    m.vel.set(Math.random() - 0.5, -(0.4 + Math.random() * 0.5), Math.random() - 0.5).normalize();
    _mNorm.copy(m.pos).normalize();
    m.vel.addScaledVector(_mNorm, -m.vel.dot(_mNorm));
    if (m.vel.lengthSq() < 0.05) m.vel.set(0.7, -0.7, 0);
    m.dur = dur || 0.45 + Math.random() * 0.4;
    // total travel is a fixed arc; speed follows from the lifetime
    m.vel.normalize().multiplyScalar((850 + Math.random() * 550) / m.dur);
    m.age = 0;
    if (dur) { // debug spawns start mid-arc at peak brightness
      m.age = m.dur * 0.42;
      m.pos.addScaledVector(m.vel, m.age);
    }
    m.sprite.visible = true;
    return true;
  }

  function updateMeteors(dt) {
    if (submerged) {
      for (const m of meteors) m.sprite.visible = false;
      return;
    }
    const vis = starMat.opacity / 0.85; // ride the star fade
    meteorWait -= dt * vis;
    if (meteorWait <= 0 && vis > 0.5) {
      spawnMeteor();
      meteorWait = 5 + Math.random() * 13;
    }
    for (const m of meteors) {
      if (m.age >= m.dur) { m.sprite.visible = false; continue; }
      m.age += dt;
      m.pos.addScaledVector(m.vel, dt);
      m.sprite.position.copy(m.pos);
      const k = m.age / m.dur;
      m.sprite.material.opacity = Math.sin(Math.min(k, 1) * Math.PI) * 0.9 * vis;
      if (camera) {
        _mP1.copy(m.pos).project(camera);
        _mP2.copy(m.pos).addScaledVector(m.vel, 0.02).project(camera);
        m.sprite.material.rotation = Math.atan2(_mP2.y - _mP1.y, (_mP2.x - _mP1.x) * camera.aspect);
      }
    }
  }

  // moon
  const moon = new THREE.Sprite(new THREE.SpriteMaterial({
    map: moonTexture(),
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  }));
  moon.scale.setScalar(260);
  scene.add(moon);

  // ---- the phase ----
  // Normally the calendar decides it (phaseAt of the monotonic day clock);
  // setPhase() pins one for a screenshot or a debug look and null hands it
  // back. The disc is repainted only when the phase has crawled a step: a
  // lunation is SYNODIC_DAYS * 12 real minutes, so PHASE_STEP works out at
  // one ~1ms repaint every twenty seconds instead of one a frame, and the
  // terminator still crawls a pixel at a time.
  const PHASE_STEP = 1 / 256;
  let phaseHold = null;
  let paintedPhase = 0.5;
  // The phase, and the one thing outside this module that has to move with
  // it the instant it changes. Every entry point that touches the clock or
  // pins a phase goes through here, so the tide's range can never be a frame
  // behind the moon that sets it (which is exactly what __beach.moon(0.5)
  // would otherwise report).
  function resolvePhase() {
    const phase = phaseHold === null ? phaseAt(day + tod) : phaseHold;
    setTideAmp(tideAmpFor(phase));
    return phase;
  }
  function repaintMoon(phase) {
    let d = Math.abs(phase - paintedPhase);
    d = Math.min(d, 1 - d);           // 0.99 and 0.01 are neighbours
    if (d < PHASE_STEP) return;
    paintMoon(phase);
    moon.material.map.needsUpdate = true;
    paintedPhase = phase;
  }

  // underwater the celestial furniture disappears — the snorkeler sees the
  // sky only through the surface shader's Snell window, never the dome itself
  let submerged = false;
  function setSubmerged(s) {
    if (s === submerged) return;
    submerged = s;
    sky.visible = !s;
    moon.visible = !s;
    if (starsObj) starsObj.visible = !s;
    for (const c of clouds) c.sprite.visible = !s;
  }

  // ---- the cycle ----
  let tod = START_TOD;
  // Whole days elapsed since arrival. tod wraps, so anything that has to
  // remember *which* day something happened on (a turtle nest waiting to
  // hatch, the volcano's calendar of restless nights) reads dayTime()
  // instead: day + tod, monotonic across every wrap, including the ones a
  // hammock sleep or a debug warp skips over.
  let day = 0;
  let waterMat = null, pondMat = null;
  let lastBakeT = -100, lastBakeElev = 999;
  const _sunDir = new THREE.Vector3(), _moonDir = new THREE.Vector3();
  const _c = new THREE.Color(), _c2 = new THREE.Color();
  const _white = new THREE.Color(1, 1, 1);

  // One shape, two shifts: whichever body owns the window arcs up from the
  // handover depth, the other dips below it and comes back up to meet it.
  function angles(t01) {
    const az = t01 * Math.PI * 2 + AZ0;
    const day = t01 < DAY_FRAC;
    const x = day ? t01 / DAY_FRAC : (t01 - DAY_FRAC) / (1 - DAY_FRAC);
    const k = Math.sin(Math.PI * x);
    const up = -HANDOVER + ((day ? SUN_PEAK : MOON_PEAK) + HANDOVER) * k;
    const down = -HANDOVER - (day ? MOON_DIP : SUN_DIP) * k;
    return {
      az,
      sunElev: day ? up : down,
      moonElev: day ? down : up,
      moonAz: az + Math.PI * 0.9,
    };
  }

  function apply(t) {
    const { az, sunElev, moonElev, moonAz } = angles(tod);
    const elevDeg = THREE.MathUtils.radToDeg(sunElev);
    const moonDeg = THREE.MathUtils.radToDeg(moonElev);
    const storm = uniforms.uStorm.value;
    const fogW = uniforms.uFogW.value;
    const flash = Math.min(uniforms.uFlash.value, 1.2);
    // ash only has a dusk to redden while there is one: it climbs in as the
    // sun drops through the last of the afternoon and is spent once the
    // light has gone out of the sky altogether
    const ash = uniforms.uAsh.value
      * sstep(-16, -8, elevDeg) * (1 - sstep(12, 24, elevDeg));
    dirFrom(az, sunElev, _sunDir);
    dirFrom(moonAz, moonElev, _moonDir);

    // ---- where the moon is in its month ----
    // One read, one source of truth: the disc, the moonlight, the night
    // ambient, the tide range and the bioluminescence all hang off these
    // three numbers, so they can never disagree with each other.
    const phase = resolvePhase();
    const lightK = moonlight(phase);
    repaintMoon(phase);
    // how much moonlight is actually landing on the cove right now: what the
    // lit disc gives out, gated by whether it has climbed clear of the
    // horizon at all
    const moonGlow = lightK * sstep(0, 12, moonDeg);

    // the sky dome always tracks the true sun (goes dark below the horizon);
    // squalls load the air with haze until the blue drowns in it, and a sea
    // mist whites the whole dome out
    u.sunPosition.value.copy(_sunDir);
    u.turbidity.value = Math.min(3.4 + 17 * storm + 11 * fogW + 7 * ash, 20);
    u.mieCoefficient.value = 0.009 + 0.028 * storm + 0.02 * fogW + 0.012 * ash;
    // ash pulls the glare in tight around the disc, so what is left of the
    // sun reads as a small hard ember instead of a wash of white
    u.mieDirectionalG.value = 0.94 + 0.045 * ash;
    u.uAshK.value = ash;

    // light role
    const sunI = 3.3 * sstep(-1, 12, elevDeg);
    const moonI = 0.78 * lightK * sstep(3, 16, moonDeg);
    const moonRole = moonI > sunI;
    const roleDir = moonRole ? _moonDir : _sunDir;
    // the shadow box rides with the player (texel-snapped so it never swims)
    snapShadowTarget(roleDir, camera ? camera.position : sun.target.position, _snap);
    sun.target.position.copy(_snap);
    sun.position.copy(_snap).addScaledVector(roleDir, 340);
    // a strike used to light the world from the sun's bearing, which is the
    // one direction it never comes from — the bolt brings its own light now
    // (lightning.js), so the flash keeps only a wash on the sun channel
    sun.intensity = Math.max(sunI, moonI, 0.02)
      * (1 - 0.78 * storm) * (1 - 0.55 * fogW) * (1 - 0.35 * ash) + flash * 0.9;
    if (moonRole) sun.color.setRGB(0.55, 0.65, 0.95);
    else PAL.light.get(elevDeg, sun.color);
    if (ash > 0.001) sun.color.lerp(ASH_SUN, ash * 0.7);
    if (flash > 0.01) sun.color.lerp(_white, Math.min(flash, 1) * 0.7);

    // shared shader uniforms (water spec, caustics, sparkle, footprints).
    // Every palette's night key is the moon's own colour, so once the sun is
    // gone they all have to be paid for out of moonlight: a new moon must not
    // lay a glitter path across the water from a disc that isn't lit.
    const nightDim = 1 - (1 - sstep(-8, 2, elevDeg)) * (1 - lightK);
    uniforms.uSunDir.value.copy(roleDir);
    PAL.sunShared.get(elevDeg, uniforms.uSunColor.value);
    uniforms.uSunColor.value.multiplyScalar(nightDim);
    if (ash > 0.001) uniforms.uSunColor.value.lerp(ASH_SUN, ash * 0.6);
    uniforms.uSunI.value = (sstep(-1, 10, elevDeg) + 0.45 * lightK * sstep(3, 16, moonDeg))
      * (1 - 0.45 * fogW);

    // fog + hemisphere (squalls gray the air out and thicken it; a sea mist
    // buries everything in milk — bright by day, a faint glow by night)
    PAL.fog.get(elevDeg, scene.fog.color);
    if (storm > 0.001) {
      const lum = scene.fog.color.r * 0.3 + scene.fog.color.g * 0.5 + scene.fog.color.b * 0.2;
      _c.setRGB(lum * 0.62, lum * 0.66, lum * 0.7);
      scene.fog.color.lerp(_c, storm * 0.8);
    }
    if (fogW > 0.001) {
      const day = sstep(-3, 10, elevDeg);
      _c2.setRGB(0.78, 0.82, 0.86).multiplyScalar(0.05 + 0.95 * day);
      scene.fog.color.lerp(_c2, fogW * 0.85);
    }
    if (ash > 0.001) scene.fog.color.lerp(ASH_AIR, ash * 0.7);
    // the night air is lit by whatever is up there: a new moon leaves the
    // sea and the horizon nearly black, a full one hangs silver in them
    {
      const nk = 1 - sstep(-9, -1, elevDeg);
      if (nk > 0.001) {
        scene.fog.color.multiplyScalar(1 - nk * 0.55 * (1 - moonGlow));
        if (moonGlow > 0.001) {
          _c2.setRGB(0.055, 0.075, 0.11);
          scene.fog.color.lerp(_c2, nk * moonGlow * 0.5);
        }
      }
    }
    // the flash whitens the air, but gently: the sky dome has no flash of
    // its own, and washing the fog out any harder draws a hard bright line
    // along the horizon where the fogged sea meets the unfogged dome
    if (flash > 0.01) scene.fog.color.lerp(_white, flash * 0.14);
    // ash is haze as well as color: the band over the sea deepens with it
    // (and stays clear of the density where the horizon scenery gives up)
    scene.fog.density = FOG_DENSITY * (1 + 2.6 * storm) * (1 + 1.2 * ash)
      + 0.0135 * Math.pow(fogW, 1.5);
    uniforms.uFogDensity.value = scene.fog.density;
    uniforms.uFogColor.value.copy(scene.fog.color);
    PAL.hemiSky.get(elevDeg, hemi.color);
    PAL.hemiGround.get(elevDeg, hemi.groundColor);
    if (ash > 0.001) hemi.color.lerp(ASH_AIR, ash * 0.5);
    // The 0.16 base is the fill the world keeps once the sun has gone. That
    // used to be a constant, which meant every night was the same brightness
    // whatever hung over it; it is the moon's now, riding from half (a new
    // moon leaves only starlight to bounce around) to the full silver.
    const nightAmb = 0.45 + 0.75 * moonGlow;
    const dayK = sstep(-3, 15, elevDeg);
    hemi.intensity = (0.16 * (dayK + (1 - dayK) * nightAmb) + 0.42 * dayK)
      * (1 - 0.4 * storm) * (1 - 0.3 * fogW) + flash * 1.5;
    scene.environmentIntensity = 0.55 * (1 - 0.5 * storm) * (1 - 0.35 * fogW);

    // ocean palette
    if (waterMat) {
      const wu = waterMat.uniforms;
      PAL.waterSun.get(elevDeg, wu.uSunColor.value);
      wu.uSunColor.value.multiplyScalar(nightDim);
      PAL.waterZenith.get(elevDeg, wu.uSkyZenith.value);
      PAL.waterHorizon.get(elevDeg, wu.uSkyHorizon.value);
      if (ash > 0.001) {
        wu.uSunColor.value.lerp(ASH_SUN, ash * 0.6);
        wu.uSkyHorizon.value.lerp(ASH_AIR, ash * 0.5);
      }
      PAL.waterShallow.get(elevDeg, wu.uShallowColor.value);
      PAL.waterDeep.get(elevDeg, wu.uDeepColor.value);
    }

    // the lagoon mirrors the same sky as the sea
    if (pondMat) {
      PAL.waterZenith.get(elevDeg, pondMat.uniforms.uSkyZenith.value);
      PAL.waterHorizon.get(elevDeg, pondMat.uniforms.uSkyHorizon.value);
    }

    // clouds, stars, moon (the squall smothers the sky, the mist swallows it,
    // a lightning flash blows the cloud bellies white)
    PAL.cloud.get(elevDeg, _c);
    _c.multiplyScalar(1 - 0.62 * storm);
    // the bands over the sea are the ash sunset: the green and blue burn out
    // of the cloud bellies and leave them copper
    if (ash > 0.001) _c.setRGB(_c.r * (1 + 0.14 * ash), _c.g * (1 - 0.40 * ash), _c.b * (1 - 0.58 * ash));
    if (flash > 0.01) _c.addScalar(flash * 1.6);
    for (const cl of clouds) {
      cl.sprite.material.color.copy(_c);
      cl.sprite.material.opacity = cl.baseOpacity * (1 + 0.5 * storm) * (1 - 0.8 * fogW);
    }
    // a full moon washes the faint stars out of its half of the sky; the
    // deepest field is the one a new moon leaves alone
    starMat.opacity = 0.85 * (1 - sstep(-11, -3, elevDeg))
      * (1 - 0.9 * storm) * (1 - 0.92 * fogW) * (1 - 0.38 * moonGlow);
    uniforms.uNightF.value = 1 - sstep(-10, -2, elevDeg);
    // Bioluminescence: the night factor, with the moon taken out of it. What
    // the plankton compete with is whatever else is lighting the water, so
    // on a moonless night the surf, the swash traces and the motes under the
    // water are the brightest things in the cove and under a full moon they
    // are washed back out of it. The moon's share is itself scaled by the
    // night: at dusk the sky is still the thing drowning them out and the
    // phase has nothing to say about it, so this lands on plain uNightF
    // there and only opens up once it is properly dark. Every glowing thing
    // reads this one number, so they all brighten together.
    const nf = uniforms.uNightF.value;
    uniforms.uBio.value = nf * (1 + nf * (1.2 - 1.6 * moonGlow));

    // tide rides the same clock (over the amplitude the phase just set)
    const tide = tideFromTod(tod);
    uniforms.uTide.value = tide.level;
    uniforms.uTideAng.value = tide.angle;
    moon.position.copy(_moonDir).multiplyScalar(3100);
    // the sprite carries the phase in its own alpha, so this is only the
    // sky's business: how high it has risen, and what is in the way
    moon.material.opacity = 0.9 * sstep(1, 8, moonDeg)
      * (1 - sstep(-2, 6, elevDeg)) * (1 - 0.85 * fogW);

    // The baked env follows the sun azimuth by rotation — free and smooth.
    // Negative: the renderer negates the euler ("accommodate left-handed
    // frame", WebGLMaterials), so the shader lookup matrix is rotY(-y),
    // and mapping the live sun azimuth onto the baked +X sun needs -az.
    scene.environmentRotation.y = -az;

    // Throttled ambient rebake, elevation-gated. The steps must stay tiny:
    // each bake swaps scene.environment in one frame, and at 0.8° per step
    // that ambient pop was visible every ~2s (it read as the shadows on
    // the sand flickering). A big accumulated jump means the clock was set
    // (setTod/reseed) — bake that same frame, while the whole scene is
    // changing anyway. Deep night skips entirely: every palette has
    // saturated to its night constant and the env twin never sees storms
    // (storms only dim environmentIntensity), so a rebake down there would
    // swap in an identical map.
    const elevJump = Math.abs(elevDeg - lastBakeElev);
    const deepNight = elevDeg < -9 && lastBakeElev < -9;
    if (elevJump > 5 ||
        (!deepNight && t - lastBakeT > 0.25 && elevJump > 0.22)) {
      bakeEnv(sunElev);
      lastBakeT = t;
      lastBakeElev = elevDeg;
    }
  }

  bakeEnv(angles(tod).sunElev);
  apply(0);

  // advance the clock by a fraction of a day, carrying whole days into `day`
  function advance(frac) {
    const nt = tod + frac;
    const whole = Math.floor(nt);
    day += whole;
    tod = nt - whole;
  }

  function update(dt, t) {
    advance(dt / DAY_CYCLE_SECONDS);
    for (const c of clouds) {
      c.sprite.position.x += c.speed * dt;
      if (c.sprite.position.x > 2000) c.sprite.position.x = -2000;
    }
    updateMeteors(dt);
    apply(t);
  }

  return {
    sun,
    update,
    attachWater(mat) { waterMat = mat; },
    attachPond(mat) { pondMat = mat; },
    setSubmerged,
    setTod(v) { tod = ((v % 1) + 1) % 1; resolvePhase(); },
    getTod: () => tod,
    // The TRUE sun, whichever body happens to be lighting the world:
    // uniforms.uSunDir hands over to the moon around dusk, so anything that
    // cares where the sun actually is (the dolphin pod, which only shows up
    // in the golden-hour bands and holds station in the glitter lane) has to
    // ask the clock instead of the light.
    sunNow() {
      const a = angles(tod);
      return { az: a.az, elev: a.sunElev, tod };
    },
    // advance(), not a bare modulo: whole days have to reach `day`, or a warp
    // past midnight silently loses one and dayTime() stops being monotonic
    warp(s) { advance(s / DAY_CYCLE_SECONDS); resolvePhase(); },
    getDay: () => day,
    // the monotonic clock: whole days plus the current hour, in days
    dayTime: () => day + tod,
    // Where a sleep in the hammock lands, and how many seconds of clock it
    // takes to get there: doze off in daylight and you wake at midnight,
    // sleep through the dark and you wake with the sun on the horizon.
    sleepSpan() {
      const daylight = tod >= SUNRISE_TOD && tod < SUNSET_TOD;
      const target = daylight ? MIDNIGHT_TOD : SUNRISE_TOD;
      const frac = (((target - tod) % 1) + 1) % 1;
      return { target, daylight, seconds: frac * DAY_CYCLE_SECONDS };
    },
    meteor: (dur, azHint) => spawnMeteor(dur, azHint), // debug: force one now
    // Pin the moon's phase (0..1) for a look or a screenshot, or pass null
    // to hand it back to the calendar. The tide's range swings to its spring
    // or neap in this call; the disc, the moonlight, the night ambient and
    // the bioluminescence catch up on the next frame's apply().
    setPhase(v) {
      phaseHold = v === null || v === undefined ? null : ((v % 1) + 1) % 1;
      resolvePhase();
    },
    moonInfo() {
      const phase = resolvePhase();
      const a = angles(tod);
      const moonDeg = THREE.MathUtils.radToDeg(a.moonElev);
      return {
        phase, name: phaseName(phase),
        illum: illumination(phase),
        light: moonlight(phase),
        // what is actually reaching the cove: the disc's output, gated by
        // how high it has climbed (0 with the moon down, whatever the phase)
        glow: moonlight(phase) * sstep(0, 12, moonDeg),
        held: phaseHold !== null,
        synodicDays: SYNODIC_DAYS,
        elevDeg: moonDeg,
      };
    },
  };
}
