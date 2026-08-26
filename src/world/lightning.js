// The bolt itself. weather.js decides WHEN a thunderstorm strikes; this file
// decides WHERE, draws the channel, and lights the world from it.
//
// A strike is a jittered polyline: midpoint displacement takes the two ends
// of the channel and folds a wandering path between them, then two to four
// branches fork off the lower reaches. It is drawn as a camera-facing ribbon
// (a tight bright core and a broad soft halo sharing one geometry, both
// added light), with glow billboards at the impact and mid-channel. Every
// stroke flickers through a few restrikes inside a fifth of a second: the
// trunk holds, the branches are re-rolled, and each pulse re-lights uFlash
// so the sky flares in step with the bolt.
//
// Two things follow the bolt out of here: a point light with no falloff,
// standing at the strike so the whole island lights from the right bearing,
// and the thunder, handed to audio.js with delay = distance / 343 m/s. Close
// strikes crack almost on the flash; the far ones rumble in seconds later.

import * as THREE from 'three';
import { uniforms } from '../core/env.js';
import { mulberry32 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';
import { glowDotTexture } from '../core/textures.js';
import { shoreRadius } from './island.js';
import { cairnPos } from './scatter.js';

const SOUND_SPEED = 343;          // m/s: how late the thunder is

const TAU = Math.PI * 2;
const CLOUD_BASE = [230, 380];    // the deck sky.js hangs its clouds under
const NEAR_SEA = 70;              // closest a sea strike lands past the shore
const FAR_SEA = 2400;             // and the farthest, out toward the horizon
const SUMMIT_CHANCE = 0.07;       // how rarely a bolt goes for the cairn
const SUMMIT_KEEP_OUT = 45;       // and never while you are standing up there
// how often a sea strike is pulled into the half of the sea you are facing —
// storms do not care where you look, but a bolt you never see is wasted
const FACING_BIAS = 0.45;

const MAIN_PASSES = 5;            // 2 endpoints folded into 33 channel nodes
const BRANCH_PASSES = 3;          // and 9 apiece for the forks
const TRUNK_ROUGH = 0.11;         // how far off straight the channel wanders
const MAX_PTS = 96;               // ribbon capacity: 33 + 4 branches, with room

// ---------------------------------------------------------------- the channel

const _X = new THREE.Vector3(1, 0, 0);
const _Y = new THREE.Vector3(0, 1, 0);
const _n1 = new THREE.Vector3();
const _n2 = new THREE.Vector3();
const _ax = new THREE.Vector3();

// Two unit vectors across `axis`, for kicking the path sideways.
function basis(axis, n1, n2) {
  n1.crossVectors(axis, Math.abs(axis.x) < 0.85 * axis.length() ? _X : _Y).normalize();
  n2.crossVectors(axis, n1).normalize();
}

// Midpoint displacement: split every segment, kick the new node sideways by a
// fraction of the whole span, halve the kick, go again. `passes` folds 2
// endpoints into 2^passes + 1 nodes of channel that never doubles back.
function jitterPath(rand, from, to, passes, rough) {
  const out = [from.clone(), to.clone()];
  _ax.subVectors(to, from);
  const len = _ax.length() || 1;
  basis(_ax, _n1, _n2);
  let amp = len * rough;
  for (let p = 0; p < passes; p++) {
    for (let i = out.length - 1; i > 0; i--) {
      const a = out[i - 1], b = out[i];
      const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
      mid.addScaledVector(_n1, (rand() * 2 - 1) * amp);
      mid.addScaledVector(_n2, (rand() * 2 - 1) * amp);
      out.splice(i, 0, mid);
    }
    amp *= 0.52;
  }
  return out;
}

// The channel a strike burns from the cloud base down to whatever it hits.
// A restrike follows this same trunk, so it is drawn once per strike.
export function boltTrunk(rand, top, hit) {
  return jitterPath(rand, top, hit, MAIN_PASSES, TRUNK_ROUGH);
}

// The whole strike: the trunk (fresh, unless one is handed in) plus 2-4
// branches peeling off its lower reaches and dying out short of the ground.
export function boltPolys(rand, top, hit, trunk = null) {
  const polys = [];
  const main = trunk || boltTrunk(rand, top, hit);
  polys.push({ pts: main, w: 1, fade: 1 });

  const n = main.length;
  const nb = 2 + Math.floor(rand() * 3);
  for (let i = 0; i < nb; i++) {
    // fork somewhere down the lower two thirds, head down and away, and
    // stop well above whatever the trunk is hitting
    const k = Math.floor((0.3 + rand() * 0.62) * (n - 2)) + 1;
    const at = main[k];
    const drop = (hit.y - at.y) * (0.35 + rand() * 0.5);
    _ax.subVectors(hit, top).normalize();
    basis(_ax, _n1, _n2);
    const a = rand() * TAU;
    const spread = Math.abs(drop) * (0.35 + rand() * 0.6);
    const tip = at.clone()
      .addScaledVector(_ax, Math.abs(drop))
      .addScaledVector(_n1, Math.cos(a) * spread)
      .addScaledVector(_n2, Math.sin(a) * spread);
    polys.push({
      pts: jitterPath(rand, at, tip, BRANCH_PASSES, 0.12),
      w: 0.5 + rand() * 0.25,
      fade: 0.6 + rand() * 0.3,
    });
  }
  return polys;
}

// ---------------------------------------------------------------- the ribbon

// A screen-facing ribbon over a set of polylines: the vertex shader spreads
// each spine point sideways across the eye ray, so the bolt keeps its width
// however you turn. Width is angular past a metric floor, which is what
// keeps a bolt two kilometres out from thinning to nothing.
const RIBBON_VERT = /* glsl */`
  attribute float aSide;
  attribute vec3 aTan;
  attribute float aWide;
  attribute float aFade;
  uniform float uAng;
  uniform float uMin;
  uniform float uHaze;
  varying float vAcross;
  varying float vFade;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vec3 tan = (modelViewMatrix * vec4(aTan, 0.0)).xyz;
    float tl = length(tan);
    tan = tl > 1e-5 ? tan / tl : vec3(0.0, 1.0, 0.0);
    float dist = length(mv.xyz);
    vec3 eye = mv.xyz / max(dist, 1e-4);
    vec3 across = cross(tan, eye);
    float al = length(across);
    across = al > 1e-4 ? across / al : vec3(1.0, 0.0, 0.0);
    mv.xyz += across * (aSide * max(uMin, dist * uAng) * aWide);
    vAcross = aSide;
    // rain haze eats the far ones: they arrive dimmer, not smaller
    vFade = aFade * exp(-dist * uHaze);
    gl_Position = projectionMatrix * mv;
  }
`;

const RIBBON_FRAG = /* glsl */`
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uSoft;
  varying float vAcross;
  varying float vFade;
  void main() {
    float a = pow(max(1.0 - abs(vAcross), 0.0), uSoft);
    gl_FragColor = vec4(uColor, a * vFade * uOpacity);
  }
`;

function ribbonMaterial(color, ang, min, soft, haze) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: 0 },
      uAng: { value: ang },
      uMin: { value: min },
      uSoft: { value: soft },
      uHaze: { value: haze },
    },
    vertexShader: RIBBON_VERT,
    fragmentShader: RIBBON_FRAG,
    transparent: true,
    depthWrite: false,
    // the ribbon is spread across the eye ray, so which way its triangles
    // wind depends on where you stand: never cull it
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending, // a bolt is added light, never shade
  });
}

// One geometry, two meshes over it: a near-solid core and a wide soft halo.
// Buffers are allocated once and refilled per pulse. `scale` shrinks the
// metric floor (and the haze) for a bolt drawn at diorama size; the angular
// widths need no scaling, which is the whole point of them, though a short
// diorama channel wants `girth` under 1 so the halo does not swallow it.
export function boltRibbon(maxPts = MAX_PTS, scale = 1, girth = 1) {
  const pos = new Float32Array(maxPts * 2 * 3);
  const tan = new Float32Array(maxPts * 2 * 3);
  const side = new Float32Array(maxPts * 2);
  const wide = new Float32Array(maxPts * 2);
  const fade = new Float32Array(maxPts * 2);
  const idx = new Uint16Array((maxPts - 1) * 6);
  for (let i = 0; i < maxPts; i++) {
    side[i * 2] = -1;
    side[i * 2 + 1] = 1;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aTan', new THREE.BufferAttribute(tan, 3));
  geo.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
  geo.setAttribute('aWide', new THREE.BufferAttribute(wide, 1));
  geo.setAttribute('aFade', new THREE.BufferAttribute(fade, 1));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.setDrawRange(0, 0);

  // Widths are angular (radians of half-width) with a metric floor, so the
  // channel keeps the same weight on screen whether it lands in the shallows
  // or two kilometres out: about 3 px of core inside 15 px of halo.
  const core = new THREE.Mesh(geo, ribbonMaterial(
    0xf4f7ff, 0.0042 * girth, 0.07 * scale, 0.45, 0.00018 * scale
  ));
  const halo = new THREE.Mesh(geo, ribbonMaterial(
    0x8fb6ff, 0.022 * girth, 0.42 * scale, 2.0, 0.00035 * scale
  ));
  for (const m of [halo, core]) {
    m.frustumCulled = false; // the buffers move every pulse; bounds would lie
    m.renderOrder = 4;
    m.visible = false;
  }

  const _t = new THREE.Vector3();
  // Refill the buffers from `polys` ({ pts, w, fade } each) and point the
  // draw range at exactly the triangles used.
  function setPolys(polys) {
    let v = 0, e = 0;
    for (const poly of polys) {
      const pts = poly.pts;
      const n = pts.length;
      if (n < 2 || v + n > maxPts) continue;
      const base = v;
      for (let i = 0; i < n; i++) {
        const a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, n - 1)];
        _t.subVectors(b, a);
        if (_t.lengthSq() < 1e-8) _t.set(0, 1, 0);
        else _t.normalize();
        // u runs 0 at the cloud end to 1 at the tip. The trunk carries its
        // weight low, where the return stroke is, and comes up out of the
        // cloud rather than starting on a hard cut; a branch thins and dims
        // to nothing at its own tip.
        const u = i / (n - 1);
        const branch = poly.w < 1;
        const taper = branch ? 1 - u * 0.75 : 0.55 + 0.45 * u;
        const dim = branch ? 1 - u * 0.6 : Math.min(u * 6, 1);
        for (let s = 0; s < 2; s++) {
          const j = (v + s) * 3;
          pos[j] = pts[i].x; pos[j + 1] = pts[i].y; pos[j + 2] = pts[i].z;
          tan[j] = _t.x; tan[j + 1] = _t.y; tan[j + 2] = _t.z;
          wide[v + s] = poly.w * taper;
          fade[v + s] = poly.fade * dim;
        }
        v += 2;
      }
      for (let i = 0; i < n - 1; i++) {
        const q = base + i * 2;
        idx[e] = q; idx[e + 1] = q + 1; idx[e + 2] = q + 2;
        idx[e + 3] = q + 1; idx[e + 4] = q + 3; idx[e + 5] = q + 2;
        e += 6;
      }
    }
    for (const a of [geo.attributes.position, geo.attributes.aTan,
      geo.attributes.aWide, geo.attributes.aFade]) a.needsUpdate = true;
    geo.index.needsUpdate = true;
    geo.setDrawRange(0, e);
  }

  // 0 hides the bolt; 1 is a stroke at full brightness
  function setEnergy(k) {
    core.visible = halo.visible = k > 0.01;
    core.material.uniforms.uOpacity.value = Math.min(k * 1.5, 1);
    halo.material.uniforms.uOpacity.value = k * 0.62;
  }

  return { core, halo, geo, setPolys, setEnergy };
}

// ---------------------------------------------------------------- the strikes

// The first stroke plus two or three restrikes, evenly stepped across one
// flicker of 100 to 200 ms: bright, dark, bright again, the way a real bolt
// stutters. Each `dur` is only a fraction of its step, so the dark gaps are
// real; a stroke shorter than a frame is still drawn for one whole frame
// (see the pulse walk in update), so nothing is ever skipped outright.
export function boltPulses(rand) {
  const n = 3 + Math.floor(rand() * 2);
  const step = (0.10 + rand() * 0.10) / n;
  const pulses = [];
  for (let i = 0; i < n; i++) {
    pulses.push({
      at: i * step,
      dur: step * (i === 0 ? 0.55 : 0.3 + rand() * 0.22),
      peak: i === 0 ? 1 : 0.5 + rand() * 0.5,
    });
  }
  return pulses;
}

export function buildLightning(camera, audio) {
  const group = new THREE.Group();
  group.name = 'lightning';

  const ribbon = boltRibbon();
  group.add(ribbon.halo, ribbon.core);

  // the glow: one ball of light where the bolt lands, one up the channel.
  // Sprites are sized per frame so they hold their angular size at any range.
  const glowTex = glowDotTexture();
  const glows = [];
  for (const ang of [0.055, 0.03]) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex,
      color: new THREE.Color(0.78, 0.88, 1),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    }));
    s.visible = false;
    s.renderOrder = 4;
    group.add(s);
    glows.push({ sprite: s, ang, at: new THREE.Vector3() });
  }

  // No falloff and no shadow: one light standing at the strike, so the whole
  // island flares from the bolt's bearing while uFlash lifts the sky. It is
  // NOT in `group` on purpose: that group is hidden while your head is under
  // water, and a light appearing and vanishing recompiles every material in
  // the scene. main.js parks this one in the scene for good, dark at 0.
  const lamp = new THREE.PointLight(0xd8e6ff, 0, 0, 0);
  lamp.name = 'boltFlash';

  let rand = mulberry32(subSeed('lightning'));

  const S = {
    live: false,
    t: 0,
    pulse: -1,
    pulses: [],
    lit: 0,      // seconds of stroke still to draw
    peak: 0,     // and how bright this one is
    flash: 0,
    bright: 1,
    dist: 0,
    az: 0,
    delay: 0,
    where: 'sea',
    top: new THREE.Vector3(),
    hit: new THREE.Vector3(),
    lampAt: new THREE.Vector3(),
    trunk: null,
    strikes: 0,
  };

  // Where the next bolt lands. Mostly out at sea, past the shore on some
  // bearing; rarely the summit cairn, and never while you are stood at it.
  // `aim` is a bearing in radians to send it out to sea on, or 'cairn' to go
  // for the summit; both only ever come from the debug hook.
  function pickSite(aim) {
    const eye = camera.position;
    const cairn = cairnPos();
    const atSummit = cairn
      && Math.hypot(eye.x - cairn.x, eye.z - cairn.z) < SUMMIT_KEEP_OUT;
    const goSummit = aim === 'cairn' || (aim === undefined && rand() < SUMMIT_CHANCE);
    if (cairn && !atSummit && goSummit) {
      const a = rand() * TAU, d = rand() * 5;
      S.hit.set(cairn.x + Math.cos(a) * d, cairn.h + 0.4, cairn.z + Math.sin(a) * d);
      S.where = 'cairn';
    } else {
      const azHint = typeof aim === 'number' ? aim : undefined;
      let az;
      if (azHint !== undefined) az = azHint;
      else if (rand() < FACING_BIAS) {
        camera.getWorldDirection(_ax);
        az = Math.atan2(_ax.z, _ax.x) + (rand() - 0.5) * 1.7;
      } else az = rand() * TAU;
      const r = shoreRadius(az) + NEAR_SEA + Math.pow(rand(), 0.62) * (FAR_SEA - NEAR_SEA);
      S.hit.set(Math.cos(az) * r, uniforms.uTide.value, Math.sin(az) * r);
      S.where = 'sea';
    }
    const base = CLOUD_BASE[0] + rand() * (CLOUD_BASE[1] - CLOUD_BASE[0]);
    // the cloud end leans off the impact, so the channel reads as a lean
    const lean = base * (0.06 + rand() * 0.16), la = rand() * TAU;
    S.top.set(
      S.hit.x + Math.cos(la) * lean,
      S.hit.y + base,
      S.hit.z + Math.sin(la) * lean
    );
    S.az = Math.atan2(S.hit.z, S.hit.x);
    S.dist = S.hit.distanceTo(eye);
  }

  // Fresh branches on the standing trunk: a restrike follows the channel it
  // burned, but throws its forks somewhere new.
  function rejitter() {
    ribbon.setPolys(boltPolys(rand, S.top, S.hit, S.trunk));
  }

  function strike(aim) {
    pickSite(aim);
    S.trunk = boltTrunk(rand, S.top, S.hit);
    S.pulses = boltPulses(rand);
    S.t = 0;
    S.live = true;
    S.strikes++;
    // near strikes blow the sky out; far ones still light the whole deck
    S.bright = (0.55 + 0.8 / (1 + S.dist / 700)) * (S.where === 'cairn' ? 1.25 : 1);
    glows[0].at.copy(S.hit);
    glows[1].at.lerpVectors(S.hit, S.top, 0.42);
    S.lampAt.lerpVectors(S.hit, S.top, 0.45); // the channel's own middle
    // draw the first stroke here rather than waiting for the next update: on a
    // machine slow enough that a whole frame outlasts the flicker's first
    // step, the walk in update() would step straight past it
    S.pulse = 0;
    S.lit = S.pulses[0].dur;
    S.peak = S.pulses[0].peak;
    rejitter();
    S.flash = Math.max(S.flash, S.peak * S.bright);
    S.delay = S.dist / SOUND_SPEED;
    if (audio) {
      // thunder is enormous at the source, so distance thins it rather than
      // silencing it: a bolt two kilometres out still rumbles, just softly
      audio.thunder(S.delay, 1.25 / (1 + S.dist / 900), S.hit);
    }
    return {
      where: S.where,
      az: +S.az.toFixed(2),
      dist: Math.round(S.dist),
      delay: +S.delay.toFixed(2),
      restrikes: S.pulses.length - 1,
    };
  }

  const _v = new THREE.Vector3();
  function update(dt) {
    S.flash *= Math.exp(-dt * 6.5);
    if (S.live) {
      S.t += dt;
      // walk to the newest stroke we have passed and hand it the ribbon: a
      // stroke shorter than the frame still gets this whole frame, so a slow
      // machine sees every restrike rather than dropping some of them
      let idx = S.pulse;
      for (let i = S.pulse + 1; i < S.pulses.length; i++) {
        if (S.t >= S.pulses[i].at) idx = i;
      }
      if (idx > S.pulse) {
        S.pulse = idx;
        S.lit = S.pulses[idx].dur;
        S.peak = S.pulses[idx].peak;
        rejitter();
        S.flash = Math.max(S.flash, S.peak * S.bright);
      }
      if (S.pulse === S.pulses.length - 1 && S.lit <= 0) S.live = false;
    }
    const lit = S.lit > 0 ? S.peak : 0;
    if (S.lit > 0) S.lit -= dt;
    ribbon.setEnergy(lit);

    // the glow balls hold their angular size, so a far bolt still has a head
    for (const g of glows) {
      const on = lit > 0.01;
      g.sprite.visible = on;
      if (!on) continue;
      g.sprite.position.copy(g.at);
      const d = _v.subVectors(g.at, camera.position).length();
      g.sprite.scale.setScalar(Math.max(d * g.ang, 1.2));
      g.sprite.material.opacity = Math.min(lit * 0.85, 1);
    }

    // the lamp stands at the strike whether or not the channel is drawn: the
    // sky keeps glowing between restrikes and after the last one
    if (S.flash > 0.004) {
      lamp.position.copy(S.lampAt);
      lamp.intensity = S.flash * (S.where === 'cairn' ? 6.5 : 4.5);
    } else if (lamp.intensity !== 0) {
      lamp.intensity = 0;
    }
  }

  function clear() {
    S.live = false;
    S.flash = 0;
    S.pulse = -1;
    S.lit = 0;
    lamp.intensity = 0;
    ribbon.setEnergy(0);
    for (const g of glows) g.sprite.visible = false;
  }

  return {
    group,
    lamp,
    update,
    strike,
    clear,
    // same island seed, same run of strikes
    reseed() {
      rand = mulberry32(subSeed('lightning'));
      clear();
      S.strikes = 0;
    },
    get flash() { return S.flash; },
    state: () => ({
      live: S.live,
      strikes: S.strikes,
      where: S.where,
      dist: Math.round(S.dist),
      delay: +S.delay.toFixed(2),
      flash: +S.flash.toFixed(3),
      restrikes: S.pulses.length ? S.pulses.length - 1 : 0,
    }),
  };
}
