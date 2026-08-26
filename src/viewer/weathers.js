// The weather wing of the /components gallery: one tiny island — a scoop of
// sand, a single palm, a ring of sea, a few grass tufts — living under each
// sky the island can roll. Every entry drives the same shared uniforms the
// world's weather director does, so the palm bends, the sea roughens and the
// sand soaks through the real shader paths; the rain, clouds and mist banks
// are scaled-down local props, and the two things the sky actually draws are
// the island's own: lightning.js forks its channel and schedules the
// restrikes over a four-metre sea instead of two kilometres of it, and
// rainbow.js hangs its dome over the islet instead of over the island.
//
// Two poses on each of the eight skies: `settled` is the weather in full
// swing, `rolling in` resets to a calm sky and lets the front arrive the way
// it does out there. The ninth entry is the clearing sky, which is a story
// rather than a weather and runs on its own loop.

import * as THREE from 'three';
import { uniforms } from '../core/env.js';
import { cloudTexture, sandTextures } from '../core/textures.js';
import { MeshData, buildPalm, palmMaterials } from '../world/palms.js';
import { grassTuft, grassMaterial } from '../world/scatter.js';
import { WEATHER_LOOKS } from '../world/weather.js';
import { buildBow } from '../world/rainbow.js';
import { boltRibbon, boltTrunk, boltPolys, boltPulses } from '../world/lightning.js';

const R_ISLE = 2.5;   // sand crest radius
const R_SEA = 4.6;    // the ring of sea around it
const RAIN_N = 240;   // local rain streaks
const RAIN_H = 4.4;

const SAND_DRY = new THREE.Color(1, 1, 1);
const SAND_WET = new THREE.Color(0.55, 0.53, 0.5);
const SEA_FAIR = new THREE.Color(0x2f8fa3);
const SEA_GRAY = new THREE.Color(0x5c6d72);

// The studio key light stands in for the sun, but it hangs at 50°, which is
// too high for a bow to clear the horizon. So the rainbow gets its own sun:
// the same bearing, dropped to a late-afternoon 16°, and the dome is aimed at
// the point opposite it — behind the islet from where the camera starts.
const BOW_SUN = new THREE.Vector3(0.62, 0.28, 0.85).normalize();
const BOW_ANTI = BOW_SUN.clone().multiplyScalar(-1);
const BOW_TINT = new THREE.Color(1.0, 0.93, 0.82);
const R_BOW = 12; // clear of the islet, inside the studio camera's orbit

const sstep = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

// one gentle dome falling away to a seabed shelf, with a little lumpiness
function isleHeight(x, z, ph) {
  const r = Math.hypot(x, z);
  const crest = 0.66 * Math.exp(-(r * r) / (R_ISLE * R_ISLE * 0.34));
  const shelf = 0.5 * sstep(R_ISLE * 0.62, R_SEA * 0.9, r);
  const lump = 0.035 * Math.sin(x * 2.3 + ph) * Math.sin(z * 1.9 + ph * 1.7);
  return crest - shelf + lump * (1 - sstep(R_ISLE, R_SEA, r));
}

function buildIslet(rand) {
  const ph = rand() * 9;
  const group = new THREE.Group();

  // ---- the sand, wearing the island's own texture ----
  // a displaced grid, with everything past the sea rim pinched onto the rim
  // circle so no dry corner pokes out from under the round sea
  const SIZE = R_SEA * 2;
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, 56, 56).rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r > R_SEA - 0.05) {
      const k = (R_SEA - 0.05) / r;
      x *= k;
      z *= k;
      pos.setX(i, x);
      pos.setZ(i, z);
    }
    pos.setY(i, isleHeight(x, z, ph));
  }
  geo.computeVertexNormals();
  const { map, normalMap } = sandTextures();
  map.repeat.set(SIZE / 5.2, SIZE / 5.2);
  normalMap.repeat.set(SIZE / 5.2, SIZE / 5.2);
  const sandMat = new THREE.MeshStandardMaterial({
    map,
    normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.88,
  });
  const sand = new THREE.Mesh(geo, sandMat);
  sand.receiveShadow = true;
  group.add(sand);

  // ---- the ring of sea ----
  const seaMat = new THREE.MeshStandardMaterial({
    color: SEA_FAIR.clone(),
    transparent: true,
    opacity: 0.8,
    roughness: 0.16,
    metalness: 0.02,
  });
  const sea = new THREE.Mesh(new THREE.CircleGeometry(R_SEA, 64).rotateX(-Math.PI / 2), seaMat);
  sea.position.y = 0.02;
  group.add(sea);

  // ---- one palm on the crest, leaning seaward ----
  const bark = new MeshData(), leaf = new MeshData(), husk = new MeshData();
  const px = 0.35, pz = -0.2;
  const leanA = rand() * Math.PI * 2;
  buildPalm(bark, leaf, husk, {
    x: px, z: pz, baseY: isleHeight(px, pz, ph) - 0.16,
    height: 3.4 + rand() * 0.9,
    leanDir: new THREE.Vector2(Math.cos(leanA), Math.sin(leanA)),
    leanAmount: 0.45 + rand() * 0.7,
    seed: (rand() * 0xffffffff) >>> 0,
  });
  const { barkMat, leafMat, huskMat } = palmMaterials();
  for (const [data, m] of [[bark, barkMat], [leaf, leafMat], [husk, huskMat]]) {
    const mesh = new THREE.Mesh(data.build(), m);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // ---- a few grass tufts on the slope ----
  const grass = new MeshData();
  for (let i = 0; i < 4; i++) {
    const a = rand() * Math.PI * 2, d = 0.8 + rand() * 0.9;
    grassTuft(grass, Math.cos(a) * d, Math.sin(a) * d, rand, (x, z) => isleHeight(x, z, ph));
  }
  group.add(new THREE.Mesh(grass.build(), grassMaterial()));

  return { group, sandMat, seaMat };
}

// the local weather props: clouds, mist banks, rain, lightning, rainbow
function buildEffects(rand) {
  const fx = new THREE.Group();

  const puffs = [];
  const texA = cloudTexture(171), texB = cloudTexture(172);
  for (let i = 0; i < 3; i++) {
    const m = new THREE.SpriteMaterial({
      map: i % 2 ? texA : texB,
      color: new THREE.Color(1, 1, 1),
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const s = new THREE.Sprite(m);
    s.position.set(-1.4 + i * 1.4 + (rand() - 0.5), 3.3 + i * 0.35, (rand() - 0.5) * 1.6);
    s.scale.set(2.7, 1.15, 1);
    fx.add(s);
    puffs.push({ sprite: s, drift: 0.1 + rand() * 0.1, baseO: 0.5 + rand() * 0.2 });
  }

  // the viewer has no scene fog, so these banks carry the whole mist alone:
  // thick, low, and crowding the waterline from every side
  const mists = [];
  for (let i = 0; i < 10; i++) {
    const m = new THREE.SpriteMaterial({
      map: i % 2 ? texB : texA,
      color: new THREE.Color(0.95, 0.97, 0.99),
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const s = new THREE.Sprite(m);
    const a = (i / 10) * Math.PI * 2 + rand();
    const d = 1.1 + rand() * 2.3;
    s.position.set(Math.cos(a) * d, 0.35 + (i % 3) * 0.42 + rand() * 0.2, Math.sin(a) * d);
    s.scale.set(4.6 + rand() * 1.4, 1.7 + rand() * 0.5, 1);
    fx.add(s);
    mists.push({ sprite: s, drift: (i % 2 ? 1 : -1) * (0.06 + rand() * 0.08), baseO: 0.68 + rand() * 0.17 });
  }

  // rain: the world's line-segment trick at diorama scale, fixed on the islet
  const rainPos = new Float32Array(RAIN_N * 2 * 3);
  const rainSeed = new Float32Array(RAIN_N * 3);
  for (let i = 0; i < RAIN_N; i++) {
    const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * (R_SEA - 0.4);
    rainSeed[i * 3] = Math.cos(a) * d;
    rainSeed[i * 3 + 1] = rand() * RAIN_H;
    rainSeed[i * 3 + 2] = Math.sin(a) * d;
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rainMat = new THREE.LineBasicMaterial({
    color: 0xb8c8d4,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const rain = new THREE.LineSegments(rainGeo, rainMat);
  rain.visible = false;
  rain.frustumCulled = false;
  fx.add(rain);

  // lightning: the island's own forked channel at diorama scale, plus a
  // point light standing at the strike so the islet lights from that side
  const bolt = boltRibbon(96, 0.02, 0.5);
  fx.add(bolt.halo, bolt.core);
  const boltLamp = new THREE.PointLight(0xdfe9ff, 0, 26, 1.8);
  boltLamp.position.set(0.4, 4.4, 0.2);
  fx.add(boltLamp);

  // the rainbow: the island's own dome, a dozen meters across instead of
  // twelve kilometres. Same angles, same colors, arched behind the islet.
  const bow = buildBow({ radius: R_BOW, seg: 96, rings: 28 });
  bow.aim(BOW_ANTI);
  fx.add(bow.mesh);

  return {
    fx, puffs, mists, rain, rainGeo, rainMat, rainSeed, rainPos,
    bolt, boltLamp, bow,
  };
}

function weatherEntry(id, label) {
  const look = WEATHER_LOOKS[id];
  return {
    id: 'wx-' + id, label, section: 'weather', env: 'beach',
    build(rand) {
      const islet = buildIslet(rand);
      const eff = buildEffects(rand);
      const root = new THREE.Group();
      root.add(islet.group);
      root.add(eff.fx);

      const state = { anim: 'settled' };
      const ch = { cloud: 0, rain: 0, fog: 0, wind: 1, bow: 0, wet: 0, flash: 0, strikeIn: 1.5, fall: 0 };
      let lastPose = 'settled';

      // one live strike at a time, the same shape the island draws: a trunk
      // from the cloud deck down onto the ring of sea, restruck two or three
      // times inside a fifth of a second
      const S = {
        live: false, t: 0, pulse: -1, pulses: [], lit: 0, peak: 0,
        top: new THREE.Vector3(), hit: new THREE.Vector3(), trunk: null,
      };
      function newStrike() {
        const a = rand() * Math.PI * 2, d = R_ISLE * 0.9 + rand() * (R_SEA - R_ISLE * 0.9 - 0.3);
        S.hit.set(Math.cos(a) * d, 0.03, Math.sin(a) * d);
        S.top.set(S.hit.x * 0.35 + (rand() - 0.5) * 0.8, 3.5 + rand() * 0.7, S.hit.z * 0.35 + (rand() - 0.5) * 0.8);
        S.trunk = boltTrunk(rand, S.top, S.hit);
        S.pulses = boltPulses(rand);
        S.pulse = -1;
        S.lit = 0;
        S.t = 0;
        S.live = true;
        eff.boltLamp.position.lerpVectors(S.hit, S.top, 0.45);
      }

      return {
        object: root,
        focus: islet.group,
        floor: false,
        anims: [
          { id: 'settled', label: 'settled' },
          { id: 'roll', label: 'rolling in' },
        ],
        state,
        tick(t, dt) {
          if (state.anim !== lastPose) {
            lastPose = state.anim;
            if (state.anim === 'roll') {
              // hand the front a calm sky to arrive over
              ch.cloud = ch.rain = ch.fog = ch.bow = ch.wet = 0;
              ch.wind = 1;
            }
          }
          // `settled` snaps in a couple of seconds; the roll takes its time
          const k = Math.min(dt * (state.anim === 'roll' ? 0.09 : 1.2), 1);
          ch.cloud += (look.cloud - ch.cloud) * k;
          ch.rain += (look.rain - ch.rain) * k;
          ch.fog += (look.fog - ch.fog) * k;
          ch.wind += (look.wind - ch.wind) * k;
          ch.bow += ((look.rainbow ? 1 : 0) - ch.bow) * k;
          const rainK = Math.min(ch.rain, 1);
          const wetT = rainK * 0.85;
          ch.wet += (wetT - ch.wet) * Math.min(dt * (wetT > ch.wet ? 0.5 : 0.06), 1);

          // shared uniforms: the palm and the grass answer the wind, and the
          // studio's own lights grade themselves off the gloom and the flash
          uniforms.uWindAmp.value = ch.wind;
          uniforms.uStorm.value = ch.cloud;
          uniforms.uRain.value = rainK;
          uniforms.uRainWet.value = ch.wet;
          uniforms.uFogW.value = ch.fog;
          uniforms.uFlash.value = ch.flash;

          // sand darkens as it soaks; the sea grays under gloom and pales in mist
          islet.sandMat.color.lerpColors(SAND_DRY, SAND_WET, ch.wet * 0.75);
          islet.seaMat.color.lerpColors(SEA_FAIR, SEA_GRAY, Math.min(ch.cloud * 0.7 + ch.fog * 0.55, 1));
          islet.seaMat.roughness = 0.16 + 0.3 * rainK + 0.07 * Math.max(ch.wind - 1, 0);

          // lightning: quick strikes while the cell is dark enough, each one
          // a drawn channel that flickers and hands the flash back
          if (look.lightning && ch.cloud > 0.6) {
            ch.strikeIn -= dt;
            if (ch.strikeIn <= 0) {
              ch.strikeIn = 2.2 + rand() * 3.6;
              newStrike();
            }
          }
          ch.flash *= Math.exp(-dt * 6.5);
          if (S.live) {
            S.t += dt;
            let idx = S.pulse;
            for (let i = S.pulse + 1; i < S.pulses.length; i++) {
              if (S.t >= S.pulses[i].at) idx = i;
            }
            if (idx > S.pulse) {
              S.pulse = idx;
              S.lit = S.pulses[idx].dur;
              S.peak = S.pulses[idx].peak;
              eff.bolt.setPolys(boltPolys(rand, S.top, S.hit, S.trunk));
              ch.flash = Math.max(ch.flash, S.peak);
            }
            if (S.pulse === S.pulses.length - 1 && S.lit <= 0) S.live = false;
          }
          const lit = S.lit > 0 ? S.peak : 0;
          if (S.lit > 0) S.lit -= dt;
          eff.bolt.setEnergy(lit);
          eff.boltLamp.intensity = ch.flash * 150;

          // cloud deck: white wisps on a breeze, a charcoal lid in a storm
          const cloudVis = Math.min(ch.cloud * 1.7, 1);
          for (const p of eff.puffs) {
            p.sprite.position.x += p.drift * dt;
            if (p.sprite.position.x > 2.6) p.sprite.position.x = -2.6;
            p.sprite.material.opacity = p.baseO * (0.14 + 0.86 * cloudVis);
            const tone = 1.55 - 1.25 * ch.cloud + ch.flash * 1.4;
            p.sprite.material.color.setScalar(tone);
          }

          // mist banks slide through the palm
          for (const m of eff.mists) {
            m.sprite.position.x += m.drift * dt;
            if (m.sprite.position.x > 3) m.sprite.position.x = -3;
            if (m.sprite.position.x < -3) m.sprite.position.x = 3;
            m.sprite.material.opacity = m.baseO * ch.fog;
          }

          // rain streaks, thinned to the live intensity
          if (ch.rain > 0.03) {
            eff.rain.visible = true;
            eff.rainMat.opacity = 0.42 * rainK;
            const drops = Math.min(RAIN_N, Math.round(RAIN_N * ch.rain / 1.2));
            eff.rainGeo.setDrawRange(0, drops * 2);
            ch.fall += 10 * (0.7 + 0.3 * rainK) * dt;
            for (let i = 0; i < drops; i++) {
              const fy = (eff.rainSeed[i * 3 + 1] - ch.fall) % RAIN_H;
              const y = (fy < 0 ? fy + RAIN_H : fy) + 0.15;
              const j = i * 6;
              eff.rainPos[j] = eff.rainSeed[i * 3];
              eff.rainPos[j + 1] = y + 0.3;
              eff.rainPos[j + 2] = eff.rainSeed[i * 3 + 2];
              eff.rainPos[j + 3] = eff.rainSeed[i * 3] + 0.02 * ch.wind;
              eff.rainPos[j + 4] = y;
              eff.rainPos[j + 5] = eff.rainSeed[i * 3 + 2];
            }
            eff.rainGeo.attributes.position.needsUpdate = true;
          } else if (eff.rain.visible) {
            eff.rain.visible = false;
          }

          // the rainbow only stands once the shower is properly lit
          eff.bow.set({ k: ch.bow, second: 0, tint: BOW_TINT });
        },
      };
    },
  };
}

// The one sky that is not a weather: the minute after the rain, when the sun
// gets under the shower and the bow comes up. `the shower passes` runs the
// whole story on a loop the way the island runs it, at a quarter of the
// island's patience; `double bow` holds the rarer version still, so the
// secondary (red innermost, four times fainter) and the darker sky between
// the two bows can be read side by side.
const PASS = 44; // seconds for one turn of the story

function clearingEntry() {
  return {
    id: 'wx-clearing', label: 'clearing sky', section: 'weather', env: 'beach',
    build(rand) {
      const islet = buildIslet(rand);
      const eff = buildEffects(rand);
      const root = new THREE.Group();
      root.add(islet.group);
      root.add(eff.fx);

      const state = { anim: 'clearing' };
      const ch = { wet: 0, fall: 0 };
      let loop = 0, lastPose = null;

      return {
        object: root,
        focus: islet.group,
        floor: false,
        anims: [
          { id: 'clearing', label: 'the shower passes' },
          { id: 'double', label: 'double bow' },
        ],
        state,
        tick(t, dt) {
          if (state.anim !== lastPose) {
            lastPose = state.anim;
            loop = 0;
            ch.wet = state.anim === 'double' ? 0.6 : 0;
          }
          const held = state.anim === 'double';
          loop = (loop + dt) % PASS;

          // one pass of a shower: it arrives already falling, thins out, and
          // the bow comes up behind it as the sun gets under the cloud
          const rain = held ? 0 : 0.9 * (1 - sstep(6, 17, loop)) * sstep(-1, 1.5, loop);
          const cloud = held ? 0.1 : 0.85 * (1 - sstep(8, 22, loop)) + 0.08;
          const bowK = held ? 1
            : sstep(15, 25, loop) * (1 - sstep(36, 44, loop));
          // held poses keep their soaked ground; the loop dries out on its own
          const wetT = held ? 0.6 : Math.min(rain, 1) * 0.85;
          ch.wet += (wetT - ch.wet) * Math.min(dt * (wetT > ch.wet ? 0.5 : 0.045), 1);

          uniforms.uWindAmp.value = 1.1;
          uniforms.uStorm.value = cloud;
          uniforms.uRain.value = rain;
          uniforms.uRainWet.value = ch.wet;
          uniforms.uFogW.value = 0;
          uniforms.uFlash.value = 0;

          islet.sandMat.color.lerpColors(SAND_DRY, SAND_WET, ch.wet * 0.75);
          islet.seaMat.color.lerpColors(SEA_FAIR, SEA_GRAY, Math.min(cloud * 0.7, 1));
          islet.seaMat.roughness = 0.16 + 0.3 * rain;

          for (const p of eff.puffs) {
            p.sprite.position.x += p.drift * dt;
            if (p.sprite.position.x > 2.6) p.sprite.position.x = -2.6;
            p.sprite.material.opacity = p.baseO * (0.14 + 0.86 * Math.min(cloud * 1.7, 1));
            p.sprite.material.color.setScalar(1.55 - 1.25 * cloud);
          }

          if (rain > 0.03) {
            eff.rain.visible = true;
            eff.rainMat.opacity = 0.42 * rain;
            const drops = Math.min(RAIN_N, Math.round(RAIN_N * rain / 1.2));
            eff.rainGeo.setDrawRange(0, drops * 2);
            ch.fall += 10 * (0.7 + 0.3 * rain) * dt;
            for (let i = 0; i < drops; i++) {
              const fy = (eff.rainSeed[i * 3 + 1] - ch.fall) % RAIN_H;
              const y = (fy < 0 ? fy + RAIN_H : fy) + 0.15;
              const j = i * 6;
              eff.rainPos[j] = eff.rainSeed[i * 3];
              eff.rainPos[j + 1] = y + 0.3;
              eff.rainPos[j + 2] = eff.rainSeed[i * 3 + 2];
              eff.rainPos[j + 3] = eff.rainSeed[i * 3] + 0.02;
              eff.rainPos[j + 4] = y;
              eff.rainPos[j + 5] = eff.rainSeed[i * 3 + 2];
            }
            eff.rainGeo.attributes.position.needsUpdate = true;
          } else if (eff.rain.visible) {
            eff.rain.visible = false;
          }

          // out there the drying ground takes the bow with it, so it does here
          eff.bow.set({
            k: bowK * (0.35 + 0.65 * sstep(0.05, 0.3, ch.wet)),
            second: held ? 1 : 0,
            tint: BOW_TINT,
          });
        },
      };
    },
  };
}

export const WEATHER_EXHIBITS = [
  weatherEntry('sunny', 'sunny'),
  weatherEntry('breezy', 'fresh breeze'),
  weatherEntry('overcast', 'overcast'),
  weatherEntry('mist', 'sea mist'),
  weatherEntry('drizzle', 'drizzle'),
  weatherEntry('squall', 'squall'),
  weatherEntry('thunder', 'thunderstorm'),
  weatherEntry('sunshower', 'sunshower'),
  clearingEntry(),
];
