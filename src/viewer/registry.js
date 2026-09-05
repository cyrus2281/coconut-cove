// The registry for the /components viewer. Each entry builds one piece of
// the island in isolation and exposes named poses; the tick drivers mirror
// the motion math the world's brains use (birds.js, crabs.js, turtle.js,
// sealife.js), so what you evaluate here is what plays on the island.
//
// The animals live here; everything they live among (palms, corals, the
// pond, the volcano) lives in props.js. Each entry declares the habitat it
// belongs to as its `section`; catalog.js decides where that habitat sits on
// the rail, so filing an animal correctly is the whole of the work here.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { buildTern } from '../creatures/tern.js';
import { buildHeron } from '../creatures/heron.js';
import { buildCrab } from '../creatures/crab.js';
import { buildCoconutCrab } from '../creatures/coconutcrab.js';
import { buildEclectusFlock } from '../creatures/eclectus.js';
import { buildGecko } from '../creatures/gecko.js';
import { buildMonitor, monitorState, poseMonitor } from '../creatures/monitor.js';
import { buildFrog, poseHind, poseArms, poseFloat } from '../creatures/frog.js';
import { buildPerch } from '../world/frogs.js';
import {
  buildHermitAssets, buildHermit, shellExtentY, HERMIT_SHELL_TINTS,
} from '../creatures/hermit.js';
import { buildTurtleMesh, buildHatchlingAsset } from '../creatures/turtle.js';
import { speciesLibrary } from '../creatures/species.js';
import { wigAttribute } from '../creatures/fishcraft.js';
import { rayGeometry, rayMaterial } from '../creatures/ray.js';
import { jellyGeometry, jellyMaterial } from '../creatures/jelly.js';
import { buildEel } from '../creatures/eel.js';
import { buildLobster } from '../creatures/lobster.js';
import { buildLionfishMesh } from '../creatures/lionfish.js';
import { buildSeaCucumber, cucumberAssets, CUCUMBER_VARIANTS } from '../creatures/seacucumber.js';
import {
  gardenEelAssets, eelColonyMesh, stepEmergence, eelTarget, EEL_FAR,
} from '../creatures/gardeneel.js';
import { buildShark } from '../creatures/shark.js';
import { buildKrait, Trail } from '../creatures/krait.js';
import { buildBoa, boaCoil, boaCoilR0, BOA_MORPHS } from '../creatures/boa.js';
import { boaLitter } from '../world/groundboa.js';
import { buildPython, pythonCoil, pythonCoilR0 } from '../creatures/python.js';
import { huskPile } from '../world/python.js';
import { buildWhaleSharkMesh } from '../creatures/whaleshark.js';
import { hammerheadGeometry, hammerheadMaterial, poseAttribute } from '../creatures/hammerhead.js';
import { buildDugongMesh } from '../creatures/dugong.js';
import { buildLeatherbackMesh } from '../creatures/leatherback.js';
import { buildMantaMesh } from '../creatures/manta.js';
import { dolphinGeometry, dolphinMaterial, beatAttribute } from '../creatures/dolphin.js';
import { buildButterflyWings, BUTTERFLY_TINTS } from '../creatures/butterfly.js';
import { buildBatWings, BAT_HANG_PITCH, BAT_FOOT } from '../creatures/bat.js';
import { buildFlyingFoxKit, FOX_HANG_PITCH, FOX_FOOT } from '../creatures/flyingfox.js';
import { buildOlmMesh } from '../creatures/olm.js';
import { buildOctopusMesh, buildInkCloud } from '../creatures/octopus.js';
import { buildSquidMesh, squidAssets } from '../creatures/squid.js';
import { buildCricketMesh } from '../creatures/cricket.js';
import { silversideAsset } from '../creatures/shorefish.js';
import { flyingFishAsset, flightAttribute } from '../creatures/flyingfish.js';
import { nutMesh } from '../world/coconuts.js';
import { reefGeometry, reefMaterial } from '../world/reef.js';
import { PROPS } from './props.js';
import { WEATHER_EXHIBITS } from './weathers.js';
import { AUDIO_TRACKS } from './tracks.js';

// the species library is session-shared in the viewer (its geometries and
// materials are never disposed on switch); everything else rebuilds per view
let _lib = null;
const lib = () => (_lib ??= speciesLibrary());

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(),
  _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3();

// single-instance helper for the instanced swim materials (fish, ray):
// compose slot 0 with a yaw/pitch/bob so the creature swims in place
function composeAt(inst, x, y, z, yaw, pitch, roll, size) {
  _e.set(roll, yaw, pitch); // model nose +x: pitch is z in composeFish terms
  _q.setFromEuler(_e);
  _v.set(x, y, z);
  _s.setScalar(size);
  _m.compose(_v, _q, _s);
  inst.setMatrixAt(0, _m);
  inst.instanceMatrix.needsUpdate = true;
}

// `species` is the key into the species library; it defaults to the entry id
// and is spelt out only where the two differ (the butterflyfish is 'butterfly'
// in the library, an id the land butterfly already owns on the rail).
function fishEntry(id, label, section, opts = {}) {
  const { swimY = 1.1, size = 1, species = id } = opts;
  return {
    id, label, section, env: 'water', shared: true,
    build(rand) {
      const sp = lib()[species];
      const geo = sp.geo.clone();
      wigAttribute(geo, 1, rand);
      const wig = geo.getAttribute('aWig');
      const inst = new THREE.InstancedMesh(geo, sp.mat, 1);
      inst.frustumCulled = false;
      const state = { anim: 'swim' };
      composeAt(inst, 0, swimY, 0, 0, 0, 0, size);
      return {
        object: inst,
        anims: [
          { id: 'swim', label: 'swim' },
          { id: 'burst', label: 'burst' },
          { id: 'hold', label: 'hold still' },
        ],
        state,
        tick(t) {
          if (state.anim === 'burst') { wig.setY(0, 1.35); wig.setZ(0, 1.9); }
          else if (state.anim === 'hold') { wig.setY(0, 0.12); wig.setZ(0, 0.5); }
          else { wig.setY(0, 1.0); wig.setZ(0, 1.0); }
          wig.needsUpdate = true;
          // a slow bob and heading sway so light moves across the flanks
          const yaw = Math.sin(t * 0.4) * 0.35;
          const bob = Math.sin(t * 0.9) * 0.04;
          composeAt(inst, 0, swimY + bob, 0, yaw, Math.sin(t * 0.7) * 0.05, 0, size);
        },
      };
    },
  };
}

export const CREATURES = [
  // ------------------------------------------------------ shore & drift line
  {
    id: 'tern', label: 'crested tern', section: 'shore', env: 'beach',
    build(rand) {
      const tern = buildTern(undefined, rand);
      const state = { anim: 'fly' };
      tern.group.position.y = 1.3;
      return {
        object: tern.group,
        anims: tern.anims,
        state,
        tick(t, dt) {
          tern.play(state.anim);
          tern.update(dt, { speed: 0.30 });
          // sit the tern on the studio floor for the two closed-wing clips
          // and up in clear air for the three flying ones
          const down = state.anim === 'ground' || state.anim === 'walk';
          const g = tern.group;
          const y = down ? tern.standY : 1.3;
          g.position.y += (y - g.position.y) * Math.min(dt * 3, 1);
          const bank = state.anim === 'fly' ? 0.22
            : state.anim === 'glide' ? Math.sin(t * 0.6) * 0.14 : 0;
          const pitch = down ? 0 : state.anim === 'glide' ? -0.04 : 0.02;
          g.rotation.z += (bank - g.rotation.z) * Math.min(dt * 2.5, 1);
          g.rotation.x += (pitch - g.rotation.x) * Math.min(dt * 2.5, 1);
        },
      };
    },
  },
  {
    id: 'heron', label: 'reef heron', section: 'shore', env: 'beach',
    build(rand) {
      const heron = buildHeron(undefined, rand);
      const state = { anim: 'stalk' };
      heron.group.position.y = heron.standY;
      return {
        object: heron.group,
        anims: heron.anims,
        state,
        tick(t, dt) {
          heron.play(state.anim);
          heron.update(dt, { speed: 0.18 });
          // on the studio sand for the four standing clips, up in clear air
          // for the two flying ones
          const up = state.anim === 'fly' || state.anim === 'glide';
          const g = heron.group;
          const y = up ? 1.1 : heron.standY;
          g.position.y += (y - g.position.y) * Math.min(dt * 3, 1);
          const pitch = up ? (state.anim === 'glide' ? -0.03 : 0.02) : 0;
          g.rotation.x += (pitch - g.rotation.x) * Math.min(dt * 2.5, 1);
        },
      };
    },
  },
  {
    id: 'crab', label: 'ghost crab', section: 'shore', env: 'beach',
    build(rand) {
      const tint = new THREE.Color().setHSL(0.05 + rand() * 0.06, 0.5 + rand() * 0.2, 0.42 + rand() * 0.12);
      const parts = buildCrab(tint);
      const state = { anim: 'walk', gait: 0, bob: 0 };
      return {
        object: parts.group,
        anims: [
          { id: 'walk', label: 'scuttle' },
          { id: 'sprint', label: 'sprint' },
          { id: 'idle', label: 'idle' },
          { id: 'alarm', label: 'claws up' },
        ],
        state,
        tick(t, dt) {
          const speed = state.anim === 'sprint' ? 1.6 : state.anim === 'walk' ? 0.6 : 0;
          const stride = speed > 0.01 ? 1 : 0;
          state.gait += dt * (8 + speed * 26) * stride;
          state.bob = THREE.MathUtils.lerp(state.bob, stride, dt * 6);
          for (const l of parts.legs) {
            l.hip.rotation.z = Math.sin(state.gait + l.phase) * 0.3 * state.bob;
          }
          const alarmed = state.anim === 'alarm' || state.anim === 'sprint';
          for (let i = 0; i < parts.claws.length; i++) {
            const raise = alarmed ? -0.55 : -0.12 + Math.sin(t * 1.3 + i * 2.1) * 0.1;
            parts.claws[i].rotation.x = THREE.MathUtils.lerp(parts.claws[i].rotation.x, raise, dt * 5);
            const jaw = parts.claws[i].userData.jaw;
            const gape = alarmed ? -0.42 : -0.06 + Math.sin(t * 0.9 + i * 3.7) * 0.03;
            jaw.rotation.x = THREE.MathUtils.lerp(jaw.rotation.x, gape, dt * 5);
          }
          parts.group.position.y = 0.034 + Math.abs(Math.sin(state.gait * 0.5)) * 0.005 * state.bob;
          parts.group.rotation.z = Math.sin(state.gait * 0.5) * 0.03 * state.bob;
        },
      };
    },
  },
  {
    id: 'hermit', label: 'hermit crab', section: 'shore', env: 'beach',
    build(rand) {
      const assets = buildHermitAssets();
      const tint = new THREE.Color().setHSL(
        0.02 + rand() * 0.035, 0.42 + rand() * 0.24, 0.44 + rand() * 0.12);
      const worn = HERMIT_SHELL_TINTS[Math.floor(rand() * HERMIT_SHELL_TINTS.length)];
      const size = 0.115;
      const parts = buildHermit(assets, tint, worn, size);
      const root = new THREE.Group();
      root.add(parts.group);

      // the spare shell it is moving into, laid on the sand the way the
      // drift line lays them, plus the one it is about to walk out of
      // Both loose shells bed by their measured underside, the way
      // hermits.js beds them: the spiral is authored around its aperture,
      // so dropping one by its origin buries most of the coil.
      const lay = (mesh, sz, euler, x, z, sink) => {
        const k = sz / 0.5;
        const ext = shellExtentY(assets.shellGeo, euler);
        mesh.scale.setScalar(k);
        mesh.rotation.copy(euler);
        mesh.position.set(x, -ext.height * k * sink - ext.lo * k, z);
        mesh.castShadow = true;
      };
      const spare = new THREE.Mesh(assets.shellGeo, assets.shellMat.clone());
      const spareSize = size * 1.4;
      spare.material.color.copy(HERMIT_SHELL_TINTS[Math.floor(rand() * HERMIT_SHELL_TINTS.length)]);
      lay(spare, spareSize, new THREE.Euler(Math.PI / 2 + 0.2, 1.1, -0.1), 0.36, 0.05, 0.1);
      const dropped = new THREE.Mesh(assets.shellGeo, parts.shell.material);
      lay(dropped, size, new THREE.Euler(Math.PI / 2 - 0.15, 2.4, 0.16), -0.32, -0.04, 0.2);
      root.add(spare, dropped);

      const state = { anim: 'walk', gait: 0, stride: 0, tuckK: 0, rock: 0, rockPh: 0, beat: 0 };
      let last = 'walk';
      return {
        object: root,
        anims: [
          { id: 'walk', label: 'amble' },
          { id: 'tuck', label: 'tuck in' },
          { id: 'swap', label: 'moving house' },
        ],
        state,
        tick(t, dt) {
          if (state.anim !== last) {
            // entering the hide, or seating a new shell, sets the shell rocking
            if (state.anim === 'tuck' || last === 'swap') { state.rock = 1; state.rockPh = 0; }
            last = state.anim;
          }
          const tucking = state.anim === 'tuck';
          const naked = state.anim === 'swap';
          // the swap pose plays the island's three beats on a loop:
          // hesitate bare, cross, work into the new whorl
          if (naked) state.beat = (state.beat + dt) % 3.4;
          else state.beat = 0;
          const crossing = naked && state.beat > 0.5 && state.beat < 2.5;
          spare.visible = naked;
          dropped.visible = naked;
          parts.shell.visible = !naked;
          parts.abdomen.visible = naked;

          // the gaits the brain derives from ground speed: an amble, and the
          // scramble of a crab with nothing on its back
          const speed = tucking ? 0 : naked ? (crossing ? 0.62 : 0) : 0.2;
          const moving = speed > 0.01 ? 1 : 0;
          state.gait += dt * (6 + speed * 30) * moving;
          state.stride = THREE.MathUtils.lerp(state.stride, moving, dt * 5);
          state.tuckK += ((tucking ? 1 : 0) - state.tuckK) * Math.min(dt * 3.4, 1);
          const k = state.tuckK;
          const out = 1 - THREE.MathUtils.smoothstep(k, 0.05, 0.92);
          const jitter = naked && !crossing ? Math.abs(Math.sin(t * 11)) * 0.05 : 0;
          parts.poseLegs(state.gait, 0.30 * state.stride + 0.04 + jitter, out);

          for (const pv of parts.claws) {
            const rest = pv.userData.rest;
            pv.rotation.x = THREE.MathUtils.lerp(pv.rotation.x, rest.x - k * 0.8, Math.min(dt * 9, 1));
            pv.rotation.y = THREE.MathUtils.lerp(pv.rotation.y, rest.y, Math.min(dt * 9, 1));
            pv.scale.setScalar(Math.max(1 - THREE.MathUtils.smoothstep(k, 0.25, 0.95), 0.001));
            pv.visible = k < 0.98;
          }
          parts.head.scale.setScalar(1 - 0.55 * k);
          parts.head.position.set(0, 0.016 - 0.006 * k, -0.032 * k);
          parts.head.visible = k < 0.98;
          for (const a of parts.antennae) {
            a.pivot.rotation.x = -0.1 + Math.sin(t * 1.1 + a.side) * 0.16;
            a.pivot.rotation.y = Math.sin(t * 0.77 + a.side * 2) * 0.22;
            a.pivot.scale.setScalar(Math.max(1 - k * 1.25, 0.001));
          }
          parts.abdomen.rotation.x = naked
            ? -0.04 + (crossing ? Math.sin(state.gait * 0.5) * 0.09 : Math.sin(t * 9) * 0.05)
            : 0;

          // the shell: bedded and rocking itself still when it hides
          state.rock *= Math.exp(-dt * 2.3);
          state.rockPh += dt * 10.5;
          const wob = Math.sin(state.rockPh) * state.rock;
          const g = parts.group;
          g.position.set(0, 0.03 - k * (0.03 + parts.shellHeight() * 0.2 + parts.shellFloor()), 0);
          g.rotation.y = naked ? Math.sin(t * 0.8) * 0.12 : k * 0.24;
          g.rotation.z = wob * 0.3 + Math.sin(state.gait * 0.5) * 0.03 * state.stride + k * 0.19;
          g.rotation.x = wob * 0.16 + k * 0.1 + (naked && !crossing ? 0.07 : 0);
          parts.shellPivot.rotation.z = Math.sin(state.gait * 0.5 + 1) * 0.05 * state.stride * (1 - k);
          parts.shellPivot.rotation.x = -k * 0.12;
        },
        dispose: [...parts.dispose, spare.material],
      };
    },
  },
  {
    id: 'gecko', label: 'gecko', section: 'shore', env: 'beach',
    build(rand) {
      const tint = new THREE.Color().setHSL(
        0.09 + rand() * 0.04, 0.10 + rand() * 0.12, 0.30 + rand() * 0.08);
      const parts = buildGecko(tint);
      const state = { anim: 'bask', gait: 0, flat: 1, look: 0 };
      return {
        object: parts.group,
        anims: [
          { id: 'bask', label: 'bask' },
          { id: 'skitter', label: 'skitter' },
          { id: 'peek', label: 'peek back' },
        ],
        state,
        tick(t, dt) {
          const running = state.anim === 'skitter';
          state.gait += dt * (running ? 30 : 0);
          state.flat += ((state.anim === 'bask' ? 1 : running ? 0 : 0.55) - state.flat)
            * Math.min(dt * 7, 1);
          for (const l of parts.legs) {
            l.hip.rotation.z = running ? Math.sin(state.gait + l.phase) * 0.62 : 0;
            l.hip.rotation.x = -0.15 * state.flat
              + (running ? Math.cos(state.gait + l.phase) * 0.16 : 0);
          }
          const whip = running ? Math.sin(state.gait * 0.5) : Math.sin(t * 0.6) * 0.15;
          parts.tail[0].rotation.y = whip * 0.45;
          parts.tail[1].rotation.y = whip * 0.55;
          parts.tail[0].rotation.x = -0.05 * (1 - state.flat);
          // peeking angles the whole animal back the way it came
          state.look += ((state.anim === 'peek' ? 1 : 0) - state.look) * Math.min(dt * 4, 1);
          parts.group.rotation.y = -state.look * 0.7;
          parts.group.position.y = 0.012 + 0.006 * (1 - state.flat);
        },
      };
    },
  },
  {
    id: 'monitor', label: 'mangrove monitor', section: 'shore', env: 'beach',
    build(rand) {
      const parts = buildMonitor(rand());
      const s = monitorState();
      const state = { anim: 'patrol', s };
      return {
        object: parts.group,
        anims: [
          { id: 'patrol', label: 'patrol' },
          { id: 'stand', label: 'stand · head up' },
          { id: 'bask', label: 'bask' },
          { id: 'freeze', label: 'freeze' },
          { id: 'flee', label: 'flee' },
        ],
        state,
        tick(t, dt) {
          const a = state.anim;
          s.speed = a === 'patrol' ? 0.36 : a === 'flee' ? 1.35 : 0;
          s.live = a === 'freeze' ? 0 : 1;
          s.wantFlat = a === 'bask' ? 1 : 0;
          s.wantAlert = a === 'stand' || a === 'freeze' ? 1 : a === 'bask' ? 0.15 : 0.1;
          s.flickRate = a === 'patrol' ? 0.9 : a === 'stand' ? 0.55 : a === 'bask' ? 0.12
            : a === 'flee' ? 0.25 : 0;
          poseMonitor(parts, s, t, dt);
        },
      };
    },
  },
  {
    // The one green turtle: the beach nester and the swimmer at sea share
    // one anatomy (buildTurtleCore in creatures/turtle.js, in two dress
    // codes: shadows ashore, the caustic patch under water), so the adult
    // is one entry with both halves of its life on the buttons. The
    // hatchling is its own build and keeps its own entry.
    id: 'turtleNester', label: 'green sea turtle', section: 'shore', env: 'beach',
    build() {
      const parts = buildTurtleMesh();
      const state = { anim: 'crawl', gait: 0, crawlK: 0 };
      return {
        object: parts.group,
        anims: [
          { id: 'crawl', label: 'crawl' },
          { id: 'dig', label: 'dig' },
          { id: 'rest', label: 'rest' },
          { id: 'swim', label: 'swim' },
          { id: 'sprint', label: 'spooked' },
          { id: 'breathe', label: 'breathe' },
        ],
        state,
        tick(t, dt) {
          if (state.anim === 'crawl') {
            state.gait += dt * 2.4;
            const g = state.gait;
            const stroke = Math.pow(0.5 + 0.5 * Math.sin(g), 1.6);
            state.crawlK = stroke;
            const sw = Math.sin(g), cw = Math.cos(g);
            parts.frontL.rotation.z = 0.14 + Math.max(-sw, 0) * 0.34;
            parts.frontR.rotation.z = 0.14 + Math.max(-sw, 0) * 0.34;
            parts.frontL.rotation.y = -0.55 - cw * 0.45;
            parts.frontR.rotation.y = 0.55 + cw * 0.45;
            parts.backL.rotation.z = 0.08 + Math.sin(g + 2.5) * 0.12;
            parts.backR.rotation.z = 0.08 + Math.sin(g + 2.5 + Math.PI) * 0.12;
            parts.group.position.y = stroke * 0.028;
            parts.group.rotation.z = (stroke - 0.5) * 0.055;
            parts.head.position.y = 0.13;
          } else if (state.anim === 'dig') {
            const k = Math.sin(t * 4);
            parts.backL.rotation.z = 0.15 + Math.max(k, 0) * 0.7;
            parts.backR.rotation.z = 0.15 + Math.max(-k, 0) * 0.7;
            parts.frontL.rotation.z = 0.1;
            parts.frontR.rotation.z = 0.1;
            parts.frontL.rotation.y = -0.55;
            parts.frontR.rotation.y = 0.55;
            parts.group.position.y = -0.01;
            parts.group.rotation.z = 0;
            parts.head.position.y = 0.13;
          } else if (state.anim === 'rest') {
            parts.group.position.y = -0.01;
            parts.group.rotation.z = 0;
            parts.frontL.rotation.set(0, -0.55, 0.1);
            parts.frontR.rotation.set(0, 0.55, 0.1);
            parts.backL.rotation.z = 0.08;
            parts.backR.rotation.z = 0.08;
            parts.head.position.y = 0.13 + Math.max(Math.sin(t * 0.5), 0) * 0.05;
          } else {
            // at sea (sealife.js's gaits): the front flippers fly like slow
            // wings, harder when spooked; up for air the head lifts and the
            // stroke drops to a scull
            const a = state.anim;
            state.gait += dt * (a === 'breathe' ? 1.1 : a === 'sprint' ? 4.4 : 2.4);
            const fl = Math.sin(state.gait) * 0.55;
            parts.frontL.rotation.z = fl;
            parts.frontR.rotation.z = -fl;
            parts.frontL.rotation.y = -0.35;
            parts.frontR.rotation.y = 0.35;
            parts.backL.rotation.z = 0.1 + Math.sin(state.gait * 0.5 + 1.2) * 0.15;
            parts.backR.rotation.z = -0.1 - Math.sin(state.gait * 0.5 + 1.2) * 0.15;
            parts.group.position.y = 0.25 + Math.sin(t * 0.8) * 0.05;
            parts.group.rotation.z = Math.sin(t * 0.5) * 0.05;
            parts.head.position.y = 0.13 + (a === 'breathe' ? 0.08 : 0);
          }
        },
      };
    },
  },
  {
    id: 'hatchling', label: 'turtle · hatchling', section: 'shore', env: 'beach',
    build(rand) {
      // the real boil asset, one instance of it: same merged geometry, same
      // vertex-shader stroke, so the gait you judge here is the gait on the
      // beach. aSwim is the whole animation state — 0 crawls, 1 swims.
      const asset = buildHatchlingAsset(1, rand);
      const inst = new THREE.InstancedMesh(asset.geo, asset.mat, 1);
      inst.frustumCulled = false;
      const state = { anim: 'scramble', k: 0, wob: rand() * 6.28 };
      return {
        object: inst,
        anims: [
          { id: 'erupt', label: 'erupt' },
          { id: 'scramble', label: 'scramble' },
          { id: 'swim', label: 'swim' },
        ],
        state,
        tick(t, dt) {
          // erupt replays the break-out over and over: levering up out of
          // the sand with the hard yaw shake, then dropping back under
          if (state.anim === 'erupt') {
            state.k = (state.k + dt / 2.4) % 1;
            const rise = THREE.MathUtils.clamp(state.k / 0.48, 0, 1);
            asset.swim[0] = 0;
            // composeAt maps its args to Euler(roll, yaw, pitch); the world
            // poses these as Euler(0, -yaw, bodyRoll), so they go in as such
            composeAt(inst, 0, -0.085 + rise * 0.097, 0,
              -Math.sin(rise * 26) * 0.35 * (1 - rise), 0, 0, 1);
          } else if (state.anim === 'scramble') {
            state.wob += dt * 0.9;
            asset.swim[0] = 0;
            composeAt(inst, 0, 0.012, 0, -Math.sin(state.wob) * 0.42,
              Math.sin(state.wob * 2.1) * 0.1, 0, 1);
          } else { // swim: the frenzy stroke, hanging just under the surface
            state.wob += dt * 0.55;
            asset.swim[0] = 1;
            composeAt(inst, 0, 0.05 + Math.sin(t * 2.4) * 0.02, 0,
              -Math.sin(state.wob) * 0.12, Math.sin(state.wob * 2.1) * 0.22, 0, 1);
          }
          asset.swimAttr.needsUpdate = true;
        },
      };
    },
  },

  // ------------------------------------------------------- forest & interior
  {
    id: 'parrot', label: 'eclectus parrot', section: 'interior', env: 'beach',
    build(rand) {
      // a pair, because the whole point of an eclectus is that the sexes
      // look like different species: the emerald cock and the scarlet hen
      // side by side — the same instanced cards, the same vertex-shader
      // beat the canopy sees
      const flock = buildEclectusFlock(2, rand);
      const kits = [flock.male, flock.female];
      const g = new THREE.Group();
      for (const kit of kits) {
        kit.mesh = new THREE.InstancedMesh(kit.geo, kit.mat, 1);
        kit.mesh.frustumCulled = false;
        g.add(kit.mesh);
      }
      const state = { anim: 'cross', flap: 1 };
      return {
        object: g,
        anims: [
          { id: 'cross', label: 'crossing a gap' },
          { id: 'glide', label: 'glide' },
          { id: 'perch', label: 'perched' },
        ],
        state,
        tick(t, dt) {
          const want = state.anim === 'cross' ? 1 : state.anim === 'glide' ? 0.3 : 0;
          state.flap += (want - state.flap) * Math.min(dt * 3, 1);
          // a slow turn through the studio so every livery comes round; a
          // perched pair sits chest-up, stubby tails hanging behind
          const perched = state.anim === 'perch';
          const yaw = Math.sin(t * 0.3) * 0.8;
          const roll = perched ? 0 : Math.sin(t * 0.3 + 1.4) * 0.26;
          const pitch = perched ? -0.45 : Math.sin(t * 0.9) * 0.08;
          for (let i = 0; i < 2; i++) {
            const kit = kits[i];
            kit.flaps[0] = state.flap;
            kit.flapAttr.needsUpdate = true;
            const side = i === 0 ? -1 : 1;
            _e.set(pitch, yaw, roll, 'YXZ');
            _q.setFromEuler(_e);
            const bob = perched ? 0 : Math.sin(t * 1.7 + i * 1.1) * 0.05;
            _v.set(side * 0.31, 1.25 + bob, 0);
            _s.setScalar(1);
            _m.compose(_v, _q, _s);
            kit.mesh.setMatrixAt(0, _m);
            kit.mesh.instanceMatrix.needsUpdate = true;
          }
        },
      };
    },
  },
  {
    id: 'flyingfox', label: 'great flying fox', section: 'interior', env: 'beach',
    build(rand) {
      // three on one twig: enough to show the camp's spacing and a squabble
      // rippling along the branch, few enough to study one
      const N = 3;
      const kit = buildFlyingFoxKit(N, rand);
      const inst = new THREE.InstancedMesh(kit.geo, kit.mat, N);
      inst.frustumCulled = false;
      inst.receiveShadow = true;
      const g = new THREE.Group();
      g.add(inst);
      const PERCH = 2.35; // the twig the claws close on
      const branch = new THREE.Mesh(
        new THREE.CylinderGeometry(0.026, 0.034, 2.6, 8),
        new THREE.MeshStandardMaterial({ color: 0x5e4a38, roughness: 0.95 }));
      branch.rotation.z = Math.PI / 2;
      branch.position.y = PERCH + 0.03;
      branch.castShadow = true;
      g.add(branch);
      // framing: the whole stage, so the flight circuit stays in shot
      const focus = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.9, 3.2));
      focus.visible = false;
      focus.position.y = 1.35;
      g.add(focus);
      const foxes = [];
      for (let i = 0; i < N; i++) {
        const tint = 0.84 + rand() * 0.24;
        inst.setColorAt(i, new THREE.Color(tint, tint * (0.95 + rand() * 0.07), tint * 0.93));
        foxes.push({
          slot: (i - (N - 1) / 2) * 0.6, ph: rand() * Math.PI * 2,
          hangYaw: rand() * Math.PI * 2, beat: rand() * Math.PI * 2,
          fold: 1, flap: 0, beatW: 0, x: 0, z: 0, yaw: 0,
        });
      }
      const state = { anim: 'roost' };
      // a hanging fox pivots on its claws: swing the instance about FOX_FOOT
      // so the grip stays on the twig and the body sways. YXZ, so the facing
      // turns about the world's up and the head-down pitch follows it.
      const hq = new THREE.Euler(0, 0, 0, 'YXZ');
      const foot = new THREE.Vector3();
      const hangAt = (b, t, jit) => {
        const sway = Math.sin(t * 0.7 + b.ph) * 0.05;
        hq.set(FOX_HANG_PITCH + sway * 0.5, b.hangYaw + jit, sway * 0.8);
        _q.setFromEuler(hq);
        foot.copy(FOX_FOOT).applyQuaternion(_q);
        _v.set(b.slot - foot.x, PERCH - foot.y, -foot.z);
        return _v;
      };
      return {
        object: g, focus,
        anims: [
          { id: 'roost', label: 'roosting shrouded' },
          { id: 'fan', label: 'fanning' },
          { id: 'squabble', label: 'squabble' },
          { id: 'fly', label: 'on the wing' },
        ],
        state,
        tick(t, dt) {
          const flying = state.anim === 'fly';
          for (let i = 0; i < N; i++) {
            const b = foxes[i];
            let fold = 1, flap = 0, beatW = 0, jit = 0;
            if (flying) { fold = 0; flap = 1; beatW = 19.5; }
            else if (state.anim === 'fan' && i === 1) { fold = 0.52; flap = 0.5; beatW = 9; }
            else if (state.anim === 'squabble' && Math.sin(t * 0.9 + b.ph) > -0.3) {
              fold = 0.3; flap = 0.9; beatW = 21; jit = Math.sin(t * 25 + b.ph) * 0.22;
            }
            b.fold += (fold - b.fold) * Math.min(dt * 3.5, 1);
            b.flap += (flap - b.flap) * Math.min(dt * 4, 1);
            b.beatW += (beatW - b.beatW) * Math.min(dt * 4, 1);
            b.beat += b.beatW * dt;
            kit.folds[i] = b.fold; kit.flaps[i] = b.flap; kit.beats[i] = b.beat;
            if (!flying) {
              _m.compose(hangAt(b, t, jit), _q, _s.setScalar(1));
              inst.setMatrixAt(i, _m);
              b.x = b.slot; b.z = 0;
              continue;
            }
            // a slow, heavy circuit of the stage, three abreast on the beat
            const ang = b.ph + t * 0.5;
            const x = Math.sin(ang) * 1.7, z = Math.cos(ang) * 1.7;
            const y = 1.75 + Math.sin(b.beat) * 0.03 + Math.sin(t * 0.4 + b.ph) * 0.12;
            const dx = x - b.x, dz = z - b.z;
            if (dx * dx + dz * dz > 1e-8) b.yaw = Math.atan2(dx, dz);
            b.x = x; b.z = z;
            hq.set(FOX_HANG_PITCH * b.fold + 0.04 * (1 - b.fold), b.yaw, -0.22 * (1 - b.fold));
            _q.setFromEuler(hq);
            _v.set(x, y, z);
            _s.setScalar(1);
            _m.compose(_v, _q, _s);
            inst.setMatrixAt(i, _m);
          }
          kit.foldAttr.needsUpdate = true;
          kit.flapAttr.needsUpdate = true;
          kit.beatAttr.needsUpdate = true;
          inst.instanceMatrix.needsUpdate = true;
        },
      };
    },
  },
  {
    id: 'coconutcrab', label: 'coconut crab', section: 'interior', env: 'beach',
    build(rand) {
      const tint = new THREE.Color().setHSL(
        0.70 + rand() * 0.06, 0.30 + rand() * 0.16, 0.30 + rand() * 0.08);
      const parts = buildCoconutCrab(tint);
      const g = new THREE.Group();
      parts.group.position.y = parts.standY;
      g.add(parts.group);
      // the nut it works, lying exactly where the claws close on it
      const { mesh: nut, r } = nutMesh(rand);
      nut.position.set(0, r * 0.8, 0.3);
      g.add(nut);
      const state = { anim: 'patrol', gait: 0, bob: 0, hug: 0, spin: 0 };
      return {
        object: g,
        anims: [
          { id: 'patrol', label: 'patrol' },
          { id: 'work', label: 'work a nut' },
          { id: 'freeze', label: 'freeze' },
          { id: 'idle', label: 'idle' },
        ],
        state,
        tick(t, dt) {
          const frozen = state.anim === 'freeze';
          const live = frozen ? 0 : 1;
          const working = state.anim === 'work';
          const speed = state.anim === 'patrol' ? 0.45 : 0;
          const stride = speed > 0.01 ? 1 : 0;
          state.gait += dt * (4 + speed * 16) * stride * live;
          state.bob = THREE.MathUtils.lerp(state.bob, stride * live, dt * 4);
          for (const l of parts.legs) {
            const amp = l.small ? 0.1 : 0.26;
            l.hip.rotation.z = Math.sin(state.gait + l.phase) * amp * state.bob;
          }
          state.hug += ((working ? 1 : 0) - state.hug) * Math.min(dt * 2.4, 1);
          const chew = working ? Math.sin(t * 2.6) * 0.5 + 0.5 : 0;
          for (let i = 0; i < parts.claws.length; i++) {
            const pv = parts.claws[i];
            const sway = Math.sin(t * 0.8 + i * 2.3) * 0.08 * live;
            pv.rotation.y = pv.userData.baseYaw - 0.52 * pv.userData.sign * state.hug
              + sway * (1 - state.hug);
            const raise = -0.18 + 0.26 * state.hug
              + Math.sin(t * 0.9 + i * 1.7) * 0.05 * live * (1 - state.hug);
            pv.rotation.x = THREE.MathUtils.lerp(pv.rotation.x, raise, Math.min(dt * 3, 1));
            const gape = working ? -0.06 - chew * 0.3 * live
              : -0.14 + Math.sin(t * 0.7 + i * 3.1) * 0.06 * live;
            pv.userData.jaw.rotation.x = THREE.MathUtils.lerp(
              pv.userData.jaw.rotation.x, gape, Math.min(dt * 3, 1));
          }
          for (let i = 0; i < parts.feelers.length; i++) {
            parts.feelers[i].rotation.x = Math.sin(t * 2.3 + i * 1.9) * 0.22 * live;
            parts.feelers[i].rotation.y = Math.sin(t * 1.7 + i * 3.4) * 0.3 * live;
          }
          // the nut turns under the claws, and is only there while it works
          state.spin += (((working ? 1 : 0) * live * (0.5 + chew)) - state.spin)
            * Math.min(dt * 2, 1);
          nut.rotation.y += state.spin * 0.55 * dt;
          nut.visible = state.hug > 0.02;
          parts.group.position.y = parts.standY
            + Math.abs(Math.sin(state.gait * 0.5)) * 0.012 * state.bob;
          parts.group.rotation.z = Math.sin(state.gait * 0.5) * 0.035 * state.bob;
          parts.group.rotation.x = THREE.MathUtils.lerp(
            parts.group.rotation.x, state.hug * 0.14, Math.min(dt * 2, 1));
        },
      };
    },
  },
  {
    id: 'butterfly', label: 'butterfly', section: 'interior', env: 'beach',
    build(rand) {
      const { geo, mat, rests, restAttr, flapUniform } = buildButterflyWings(1, rand);
      const inst = new THREE.InstancedMesh(geo, mat, 1);
      inst.frustumCulled = false;
      const tint = BUTTERFLY_TINTS[Math.floor(rand() * BUTTERFLY_TINTS.length)];
      inst.setColorAt(0, new THREE.Color(...tint));
      const state = { anim: 'fly', rest: 0 };
      return {
        object: inst,
        anims: [
          { id: 'fly', label: 'fly' },
          { id: 'perch', label: 'perch' },
          { id: 'settle', label: 'settle' },
        ],
        state,
        tick(t, dt) {
          const perched = state.anim === 'perch';
          state.rest += ((perched ? 1 : 0) - state.rest) * Math.min(dt * 5, 1);
          rests[0] = state.rest;
          restAttr.needsUpdate = true;
          const targetAmp = state.anim === 'settle' ? 0.06 : 1;
          flapUniform.value += (targetAmp - flapUniform.value) * Math.min(dt * 1.6, 1);
          const flying = state.anim === 'fly';
          const y = perched || state.anim === 'settle'
            ? 0.04
            : 0.5 + Math.sin(t * 1.7) * 0.1;
          composeAt(inst, 0, y, 0,
            flying ? Math.sin(t * 0.7) * 0.6 : 0,
            0, flying ? Math.sin(t * 2.2) * 0.14 : 0, 2.4);
        },
      };
    },
  },
  {
    // clamped to the same hand-drawn reed stem the pond margin gives it out
    // on the island, with the swivel-away shyness driven from a button
    id: 'treefrog', label: 'white-lipped tree frog', section: 'interior', env: 'beach',
    build(rand) {
      const wrap = new THREE.Group();
      const perch = buildPerch(rand, 0, 0, () => 0);
      perch.mesh.name = 'perch'; // the journal's plate frames the frog, not the stem
      wrap.add(perch.mesh);
      const parts = buildFrog('whitelip', 1 + Math.floor(rand() * 90));
      wrap.add(parts.group);
      const state = { anim: 'cling', theta: 0, press: 0, call: 0, blink: 0, blinkT: 3 };
      const P = new THREE.Vector3(), T = new THREE.Vector3(), R = new THREE.Vector3(),
        right = new THREE.Vector3(), fwd = new THREE.Vector3(),
        q = new THREE.Quaternion(), m = new THREE.Matrix4(), X = new THREE.Vector3(1, 0, 0);
      const TT = 0.6;
      const place = () => {
        perch.curve(TT, P);
        perch.tangent(TT, T);
        R.set(0, 0, 1).addScaledVector(T, -T.z).normalize();
        q.setFromAxisAngle(T, state.theta);
        R.applyQuaternion(q);
        parts.group.position.copy(P).addScaledVector(R, perch.width(TT) + 0.0095 * (1 - 0.35 * state.press));
        right.crossVectors(R, T).normalize();
        fwd.crossVectors(right, R).normalize();
        m.makeBasis(right, R, fwd);
        parts.group.quaternion.setFromRotationMatrix(m);
        q.setFromAxisAngle(X, -0.3 * (1 - state.press));
        parts.group.quaternion.multiply(q);
      };
      place();
      return {
        object: wrap,
        anims: [
          { id: 'cling', label: 'cling' },
          { id: 'call', label: 'call' },
          { id: 'shy', label: 'swivel away' },
        ],
        state,
        tick(t, dt) {
          const shy = state.anim === 'shy';
          const dth = (shy ? Math.PI : 0) - state.theta;
          state.theta += dth * Math.min(dt * 3, 1);
          state.press += ((shy ? 1 : 0) - state.press) * Math.min(dt * 3, 1);
          place();
          poseHind(parts, 0.1 + 0.06 * state.press);
          for (const a of parts.arms) {
            a.pivot.rotation.x = -0.25 - 0.3 * state.press;
            a.pivot.rotation.z = 0.35 * a.side;
          }
          // the call: the sac balloons in barked pulses
          state.call = state.anim === 'call' ? (state.call + dt * 1.6) % 1.6 : 0;
          const sacK = state.call < 0.55 ? Math.sin(Math.PI * state.call / 0.55) : 0;
          parts.sacG.scale.setScalar(0.55 + 1.25 * sacK);
          parts.bodyG.scale.y = 1 + 0.05 * sacK;
          state.blinkT -= dt;
          if (state.blinkT <= 0) { state.blink = 0.16; state.blinkT = 4 + Math.sin(t * 7.7) * 2 + 4; }
          if (state.blink > 0) state.blink -= dt;
          const bk = state.blink > 0 ? 1 - Math.abs(1 - 2 * (1 - state.blink / 0.16)) : 0;
          for (const e of parts.eyes) e.scale.y = 1 - 0.85 * bk;
        },
      };
    },
  },
  {
    id: 'marshfrog', label: 'crab-eating frog', section: 'interior', env: 'beach',
    build(rand) {
      const parts = buildFrog('crabeater', 1 + Math.floor(rand() * 90));
      const state = { anim: 'sit', k: 1, ext: 0, call: 0 };
      return {
        object: parts.group,
        anims: [
          { id: 'sit', label: 'sit' },
          { id: 'hop', label: 'hop' },
          { id: 'call', label: 'call' },
          { id: 'float', label: 'float' },
        ],
        state,
        tick(t, dt) {
          if (state.anim === 'float') {
            poseFloat(parts, 1);
            parts.group.position.y = 0.004 + Math.sin(t * 1.6) * 0.002;
            parts.group.rotation.x = 0;
          } else if (state.anim === 'hop') {
            state.k += dt / 1.3;
            if (state.k >= 1) state.k = 0;
            const e = THREE.MathUtils.smoothstep(Math.min(state.k * 2.9, 1), 0.08, 1);
            state.ext = e < 0.3 ? e / 0.3 : Math.max(1 - (e - 0.3) * 0.9, 0);
            parts.group.position.y = Math.sin(Math.PI * e) * 0.14;
            parts.group.rotation.x = -Math.sin(Math.PI * Math.min(e * 1.15, 1)) * 0.3;
            poseHind(parts, state.ext);
            poseArms(parts, Math.max(0, state.ext - 0.25) * 1.2);
          } else {
            state.ext += (0 - state.ext) * Math.min(dt * 8, 1);
            poseHind(parts, state.ext);
            poseArms(parts, 0);
            parts.group.position.y = 0;
            parts.group.rotation.x = 0;
          }
          state.call = state.anim === 'call' ? (state.call + dt * 1.4) % 1.5 : 0;
          const sacK = state.call < 0.5 ? Math.sin(Math.PI * state.call / 0.5) : 0;
          parts.sacG.scale.setScalar(0.55 + 1.25 * sacK);
        },
      };
    },
  },
  {
    id: 'chubbyfrog', label: 'banded bullfrog', section: 'interior', env: 'beach',
    build(rand) {
      const parts = buildFrog('chubby', 1 + Math.floor(rand() * 90));
      const state = { anim: 'sit', k: 0, ext: 0, puff: 0, call: 0 };
      return {
        object: parts.group,
        anims: [
          { id: 'sit', label: 'sit' },
          { id: 'waddle', label: 'waddle' },
          { id: 'puff', label: 'puff up' },
          { id: 'call', label: 'call' },
        ],
        state,
        tick(t, dt) {
          state.puff += ((state.anim === 'puff' ? 1 : 0) - state.puff) * Math.min(dt * 3, 1);
          if (state.anim === 'waddle') {
            state.k += dt / 1.1;
            if (state.k >= 1) state.k = 0;
            const e = THREE.MathUtils.smoothstep(Math.min(state.k * 2.2, 1), 0.1, 1);
            state.ext = (e < 0.35 ? e / 0.35 : Math.max(1 - (e - 0.35), 0)) * 0.55;
            parts.group.position.y = Math.sin(Math.PI * e) * 0.05;
          } else {
            state.ext += (0 - state.ext) * Math.min(dt * 8, 1);
            parts.group.position.y = state.puff * 0.004;
          }
          poseHind(parts, state.ext);
          for (const a of parts.arms) {
            a.pivot.rotation.x = -0.3 * state.puff;
            a.pivot.rotation.z = 0.2 * state.puff * a.side;
          }
          state.call = state.anim === 'call' ? (state.call + dt) % 1.6 : 0;
          const sacK = state.call < 0.85 ? Math.sin(Math.PI * state.call / 0.85) : 0;
          parts.sacG.scale.setScalar(0.55 + 1.25 * sacK);
          parts.bodyG.scale.set(
            1 + 0.2 * state.puff,
            (1 + 0.3 * state.puff) * (1 + 0.05 * sacK),
            1 + 0.12 * state.puff
          );
        },
      };
    },
  },
  {
    id: 'groundboa', label: 'New Guinea ground boa', section: 'interior', env: 'beach',
    // the hide, the scale bump and the eye are session-shared per morph; the
    // hull, the eyes and the tongue rebuild per view, so the viewer may drop them
    shared: true,
    build(rand) {
      const size = 0.88 + rand() * 0.24;
      const morph = BOA_MORPHS[Math.floor(rand() * BOA_MORPHS.length)];
      const rig = buildBoa(size, morph);
      const root = new THREE.Group();
      root.add(rig.group);
      const L = rig.len, R = rig.extent.down;
      const trail = new Trail(220);
      // the leaf litter it lies in; the journal's plate frames the snake
      root.add(boaLitter(rand, 0, 0, () => 0, 0.45));
      const wave = { amp: 0, waves: 1.5, phase: 0, lift: 0, tongue: 0, girth: 1 };
      const state = { anim: 'coil', was: null, u: 0, hold: 0, tongueT: 2 };
      const head = new THREE.Vector3(), prev = new THREE.Vector3();
      // the crawl: the head threads a slow figure of eight over the leaves,
      // at the brain's heavy pace; coil and puff: the brain's spiral, laid
      // all at once round the litter's middle, then a resting head
      const crawlAt = (u, out) => out.set(0.5 * Math.sin(u), R, 0.3 * Math.sin(2 * u));
      // the crawl lays a fresh straight body to thread; coil and puff share
      // one coil, laid once and kept while the poses swap between them
      const enter = (anim, from) => {
        if (anim === 'crawl') {
          state.u = 0;
          crawlAt(0, head);
          prev.copy(head);
          trail.reset(head.x, head.y, head.z, 1, 0, 0, L);
          wave.amp = 0.6; wave.waves = 1.5; wave.lift = 0.012 * size;
        } else if (from === null || from === 'crawl') {
          const R0 = boaCoilR0(size);
          const c = boaCoil(0, -R0, 0, size, () => 0, R, 1);
          const p0 = c.pts[0];
          trail.reset(p0.x, p0.y, p0.z, 1, 0, 0, L);
          trail.lay(c.pts);
          wave.amp = 0; wave.waves = 1.6;
        }
      };
      return {
        object: root,
        anims: [
          { id: 'coil', label: 'coiled in the litter' },
          { id: 'crawl', label: 'crawl' },
          { id: 'puff', label: 'puff up' },
        ],
        state,
        tick(t, dt) {
          if (state.anim !== state.was) { enter(state.anim, state.was); state.was = state.anim; }
          const a = state.anim;
          const coilLift = 2 * R * 0.9;
          if (a === 'crawl') {
            state.u += dt * 0.16;
            crawlAt(state.u, head);
            // the brain's phase rule: wavelengths times the way made, over the length
            const spd = head.distanceTo(prev) / Math.max(dt, 1e-4);
            prev.copy(head);
            wave.phase += dt * (Math.PI * 2 * 1.5 * spd * 1.9 / L);
            trail.push(head.x, head.y, head.z);
            wave.girth += (1 - wave.girth) * Math.min(dt * 0.7, 1);
          } else if (a === 'puff') {
            state.u += dt;
            wave.girth += (1.3 - wave.girth) * Math.min(dt * 1.6, 1);
            wave.lift = coilLift + 0.02 * size + 0.003 * Math.sin(state.u * 0.8);
          } else {
            state.u += dt;
            wave.girth += (1 - wave.girth) * Math.min(dt * 0.7, 1);
            wave.lift = coilLift + 0.002 * Math.sin(state.u * 0.25);
          }
          if (a === 'puff') wave.tongue = 0;
          else {
            state.tongueT -= dt;
            if (state.tongueT <= 0) { state.hold = 0.5 * (a === 'crawl' ? 1 : 2); state.tongueT = (a === 'crawl' ? 1.5 : 4) + Math.random() * 5; }
            if (state.hold > 0) { state.hold -= dt; wave.tongue = Math.abs(Math.sin(state.hold / 0.5 * Math.PI)); } else wave.tongue = 0;
          }
          rig.update(trail, wave);
        },
      };
    },
  },
  {
    id: 'python', label: 'Bismarck ringed python', section: 'interior', env: 'beach',
    // the hides, the scale bump, the sheen map and the eyes are session-shared
    // per colourway; the hulls, the eyes and the tongues rebuild per view, so
    // the viewer may drop them
    shared: true,
    build(rand) {
      const size = 0.95 + rand() * 0.15;
      const adult = buildPython(size, 'adult');
      // a hatchling-sized juvenile in its rings, brought out by its own pose
      const young = buildPython(0.36 + rand() * 0.08, 'juvenile');
      young.group.visible = false;
      const root = new THREE.Group();
      root.add(adult.group);
      root.add(young.group);
      const R0 = pythonCoilR0(size);
      // the husk pile it lies in; the journal's plate frames the snake
      root.add(huskPile(rand, 0, 0, () => 0, R0));
      const mk = (rig, sz) => ({
        rig, size: sz, L: rig.len, R: rig.extent.down, trail: new Trail(300),
        wave: { amp: 0, waves: 1.3, phase: 0, lift: 0, tongue: 0, girth: 1 },
        head: new THREE.Vector3(), prev: new THREE.Vector3(),
      });
      const A = mk(adult, size), J = mk(young, 0.4);
      // it opens head up beside the pile (the journal's plate is drawn from
      // the opening pose, and coiled it is mostly husk)
      const state = { anim: 'headup', was: null, u: 0, hold: 0, tongueT: 2 };
      // the crawl: the head threads a slow figure of eight out past the pile,
      // at the brain's unhurried pace; the juvenile the same path at its scale
      const crawlAt = (S, k, u, out) => out.set(0.8 * k * Math.sin(u) + 1.25, S.R, 0.45 * k * Math.sin(2 * u) + 0.95);
      // head up: a sinuous body laid out beside the pile, the front lifted still
      const layS = (S) => {
        const pts = [];
        for (let i = 0; i <= 120; i++) {
          const x = 0.9 - S.L * 0.92 + (S.L * 0.92) * i / 120;
          pts.push({ x, y: S.R, z: 1.2 + 0.09 * Math.sin(x * 5.5) });
        }
        S.trail.reset(pts[0].x, pts[0].y, pts[0].z, 1, 0, 0, S.L);
        S.trail.lay(pts);
      };
      const enter = (anim, from) => {
        const juvenile = anim === 'juvenile';
        adult.group.visible = !juvenile;
        young.group.visible = juvenile;
        const S = juvenile ? J : A;
        if (anim === 'crawl' || juvenile) {
          state.u = 0;
          crawlAt(S, juvenile ? 0.5 : 1, 0, S.head);
          S.prev.copy(S.head);
          S.trail.reset(S.head.x, S.head.y, S.head.z, 1, 0, 0, S.L);
          S.wave.amp = 0.75; S.wave.waves = 1.3; S.wave.lift = 0.014 * S.size;
        } else if (anim === 'headup') {
          layS(S);
          S.wave.amp = 0; S.wave.waves = 1.3;
        } else if (from === null || from !== 'coil') {
          // the brain's coil, laid all at once in the pile's pocket
          const c = pythonCoil(0, -R0, 0, size, () => 0, S.R, 1);
          const p0 = c.pts[0];
          S.trail.reset(p0.x, p0.y, p0.z, 1, 0, 0, S.L);
          S.trail.lay(c.pts);
          S.wave.amp = 0; S.wave.waves = 1.5;
        }
      };
      return {
        object: root,
        anims: [
          { id: 'headup', label: 'head up' },
          { id: 'coil', label: 'coiled in the husks' },
          { id: 'crawl', label: 'crawl' },
          { id: 'juvenile', label: 'juvenile' },
        ],
        state,
        tick(t, dt) {
          if (state.anim !== state.was) { enter(state.anim, state.was); state.was = state.anim; }
          const a = state.anim;
          const S = a === 'juvenile' ? J : A;
          if (a === 'crawl' || a === 'juvenile') {
            state.u += dt * (a === 'juvenile' ? 0.22 : 0.14);
            crawlAt(S, a === 'juvenile' ? 0.5 : 1, state.u, S.head);
            // the brain's phase rule: wavelengths times the way made, over the length
            const spd = S.head.distanceTo(S.prev) / Math.max(dt, 1e-4);
            S.prev.copy(S.head);
            S.wave.phase += dt * (Math.PI * 2 * 1.3 * spd * 1.9 / S.L);
            S.trail.push(S.head.x, S.head.y, S.head.z);
          } else if (a === 'headup') {
            state.u += dt;
            S.wave.lift += (0.10 * S.size + 0.003 * Math.sin(state.u * 0.5) - S.wave.lift) * Math.min(dt * 1.4, 1);
          } else {
            // resting in the pocket: the head up out of the middle, a slow breath
            state.u += dt;
            S.wave.lift += (0.05 * S.size + 0.002 * Math.sin(state.u * 0.25) - S.wave.lift) * Math.min(dt * 2, 1);
          }
          state.tongueT -= dt;
          if (state.tongueT <= 0) { state.hold = 0.45 * (a === 'crawl' || a === 'juvenile' ? 1 : 2); state.tongueT = (a === 'headup' ? 2 : 4) + Math.random() * 4; }
          if (state.hold > 0) { state.hold -= dt; S.wave.tongue = Math.abs(Math.sin(state.hold / 0.45 * Math.PI)); } else S.wave.tongue = 0;
          S.rig.update(S.trail, S.wave);
        },
      };
    },
  },
  {
    id: 'bat', label: 'dusk bat', section: 'cave', env: 'beach',
    build(rand) {
      const N = 5; // a handful, so the burst reads as a stream
      const { geo, mat, folds, foldAttr } = buildBatWings(N, rand);
      const inst = new THREE.InstancedMesh(geo, mat, N);
      inst.frustumCulled = false;
      const bats = [];
      for (let i = 0; i < N; i++) {
        const gr = 0.72 + rand() * 0.3;
        inst.setColorAt(i, new THREE.Color(gr, gr * 0.9, gr * 0.84));
        bats.push({
          slot: (i - (N - 1) / 2) * 0.20, // hang spacing under the unseen eave
          ph: rand() * Math.PI * 2,
          w: 0.55 + rand() * 0.5,
          launch: 0.5 + i * 0.42,         // the stream: one peels off after another
          px: 0, pz: 0, yaw: 0,
        });
      }
      const state = { anim: 'hawk', prev: '', t0: 0 };
      const SC = 1.5;
      const PERCH = 1.75; // the eave the claws close on
      const sm = (a, b, x) => {
        const k = Math.min(Math.max((x - a) / (b - a), 0), 1);
        return k * k * (3 - 2 * k);
      };
      // A hanging bat pivots on its claws, not on its middle: swing the
      // instance about BAT_FOOT so the grip stays put and the body sways.
      // YXZ, so the facing turns about the world's up and the pitch that
      // stands the bat on its head comes after it — XYZ would lay the
      // hanging bat over on the diagonal instead.
      const bq = new THREE.Euler(0, 0, 0, 'YXZ');
      const foot = new THREE.Vector3();
      const hangAt = (b, t, x, lean) => {
        const sway = Math.sin(t * 0.7 + b.ph) * 0.10 * lean;
        bq.set(BAT_HANG_PITCH + sway * 0.35, b.ph, sway * 0.8);
        _q.setFromEuler(bq);
        foot.copy(BAT_FOOT).multiplyScalar(SC).applyQuaternion(_q);
        _v.set(x - foot.x, PERCH - foot.y, -foot.z);
        return _v;
      };
      return {
        object: inst,
        anims: [
          { id: 'hawk', label: 'hawking' },
          { id: 'roost', label: 'roosting' },
          { id: 'burst', label: 'roost burst' },
        ],
        state,
        tick(t, dt) {
          if (state.anim !== state.prev) { state.prev = state.anim; state.t0 = t; }
          for (let i = 0; i < N; i++) {
            const b = bats[i];
            let fold = 0;
            if (state.anim === 'roost') {
              // the day shift: head-down on the claws, wings folded away,
              // stirring a little in the draught
              folds[i] += (1 - folds[i]) * Math.min(dt * 6, 1);
              _m.compose(hangAt(b, t, b.slot, 1), _q, _s.setScalar(SC));
              inst.setMatrixAt(i, _m);
              b.px = b.slot; b.pz = 0; // so the first beat out is not a spin
              continue;
            }
            let x, y, z, roll;
            if (state.anim === 'burst') {
              // hang folded shut, peel off one by one, loop the stage and
              // swing back up into the roost; the cycle repeats
              const cyc = (t - state.t0) % 9;
              const m = sm(b.launch, b.launch + 0.5, cyc) * (1 - sm(6.6, 7.8, cyc));
              if (m < 0.001) { // still hanging, waiting its turn
                folds[i] += (1 - folds[i]) * Math.min(dt * 6, 1);
                _m.compose(hangAt(b, t, b.slot, 1), _q, _s.setScalar(SC));
                inst.setMatrixAt(i, _m);
                b.px = b.slot; b.pz = 0;
                continue;
              }
              const k = Math.max(cyc - b.launch, 0);
              const ang = b.ph + k * (2.0 + b.w);
              const rad = 0.35 + Math.min(k * 0.5, 0.85);
              const fx = Math.sin(ang) * rad;
              const fz = Math.cos(ang) * rad * 0.7;
              const fy = 0.95 + Math.sin(k * 2.1 + b.ph) * 0.3;
              // the drop out of the roost: the pivot slides off the claws
              // and onto the wing as the bat lets go
              const h = hangAt(b, t, b.slot, 1 - m);
              x = h.x * (1 - m) + fx * m;
              y = h.y * (1 - m) + fy * m;
              z = h.z * (1 - m) + fz * m;
              fold = 1 - m;
              roll = 0;
            } else {
              // hawking: a fast jinking beat around the stage
              const ang = b.ph + t * (1.8 + b.w) + Math.sin(t * 3.1 + b.ph) * 1.2;
              x = Math.sin(ang) * (0.75 + Math.sin(t * 0.7 + b.ph) * 0.3);
              z = Math.cos(ang) * (0.6 + Math.cos(t * 0.5 + b.ph * 2) * 0.25);
              y = 1.05 + Math.sin(t * 2.3 + b.ph * 2) * 0.3 + Math.sin(t * 5.1 + b.ph) * 0.1;
              roll = Math.sin(t * 3.1 + b.ph) * -0.4;
            }
            const dx = x - b.px, dz = z - b.pz;
            if (dx * dx + dz * dz > 1e-8) b.yaw = Math.atan2(dx, dz);
            b.px = x; b.pz = z;
            folds[i] += (fold - folds[i]) * Math.min(dt * 6, 1);
            // the pitch rolls out of the head-down hang as the fold lets go
            bq.set(BAT_HANG_PITCH * folds[i], b.yaw, roll * (1 - folds[i]));
            _q.setFromEuler(bq);
            _v.set(x, y, z);
            _s.setScalar(SC);
            _m.compose(_v, _q, _s);
            inst.setMatrixAt(i, _m);
          }
          foldAttr.needsUpdate = true;
          inst.instanceMatrix.needsUpdate = true;
        },
      };
    },
  },

  {
    id: 'olm', label: 'blind olm', section: 'cave', env: 'water',
    build(rand) {
      const parts = buildOlmMesh(rand);
      const g = parts.group;
      g.scale.setScalar(4.5); // it is 20cm long: the bench shows it life-size × 4.5
      g.position.y = 1.05;
      const state = { anim: 'hold' };
      return {
        object: g,
        anims: [
          { id: 'hold', label: 'holding station' },
          { id: 'scull', label: 'sculling' },
          { id: 'flare', label: 'flaring its gills' },
        ],
        state,
        tick(t) {
          const sculling = state.anim === 'scull';
          // the swimming lives in the skin shader's traveling wave; the
          // bench only sets the effort and lets the spine do the bending
          parts.swim.value += ((sculling ? 1 : 0.12) - parts.swim.value) * 0.05;
          parts.body.rotation.y = Math.sin(t * 2.6) * 0.035 * (0.5 + parts.swim.value);
          g.rotation.z = Math.sin(t * (sculling ? 3.2 : 1.5) + 0.6)
            * (sculling ? 0.09 : 0.03);
          g.position.y = 1.05 + Math.sin(t * 0.6) * 0.03;
          g.rotation.y = sculling ? (t * 0.35) % (Math.PI * 2) : Math.sin(t * 0.2) * 0.5;
          // the gills are how it breathes, so they never stop entirely
          const flare = state.anim === 'flare'
            ? 0.5 + 0.5 * Math.sin(t * 1.6)
            : 0.5 + 0.5 * Math.sin(t * 0.42);
          parts.ruff.scale.setScalar(0.88 + flare * (state.anim === 'flare' ? 0.4 : 0.2));
        },
      };
    },
  },
  {
    id: 'cricket', label: 'cave cricket', section: 'cave', env: 'beach',
    build(rand) {
      const N = 6; // a few, because they are never alone on a wall
      const { geo, mat } = buildCricketMesh(N, rand);
      const inst = new THREE.InstancedMesh(geo, mat, N);
      inst.frustumCulled = false;
      const SC = 22; // 2.6cm of cricket, shown at something you can look at
      const bugs = [];
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2 + rand() * 0.6;
        bugs.push({
          hx: Math.cos(a) * (0.4 + rand() * 0.5),
          hz: Math.sin(a) * (0.4 + rand() * 0.5),
          x: 0, z: 0, y: 0, yaw: rand() * Math.PI * 2,
          ph: rand() * Math.PI * 2, hop: 0, hx2: 0, hz2: 0,
          wait: rand() * 2,
        });
      }
      const state = { anim: 'perch' };
      const place = () => {
        for (let i = 0; i < N; i++) {
          const b = bugs[i];
          _e.set(0, b.yaw, 0);
          _q.setFromEuler(_e);
          _v.set(b.hx + b.x, 0.9 + b.y, b.hz + b.z);
          _s.setScalar(SC);
          _m.compose(_v, _q, _s);
          inst.setMatrixAt(i, _m);
        }
        inst.instanceMatrix.needsUpdate = true;
      };
      place();
      return {
        object: inst,
        anims: [
          { id: 'perch', label: 'perched' },
          { id: 'scatter', label: 'scattering' },
        ],
        state,
        tick(t, dt) {
          if (state.anim === 'scatter') {
            for (const b of bugs) {
              if (b.hop > 0) {
                b.hop -= dt;
                b.x += b.hx2 * dt; b.z += b.hz2 * dt;
                b.y = Math.sin((1 - Math.max(b.hop, 0) / 0.42) * Math.PI) * 0.55;
                if (b.hop <= 0) { b.y = 0; b.wait = 0.5 + Math.random() * 1.4; }
              } else if ((b.wait -= dt) <= 0) {
                // back toward its own patch of wall, then off again
                const home = Math.hypot(b.x, b.z) > 1.6;
                const a = home ? Math.atan2(-b.z, -b.x) : Math.random() * Math.PI * 2;
                const sp = 1.4 + Math.random() * 1.6;
                b.hx2 = Math.cos(a) * sp; b.hz2 = Math.sin(a) * sp;
                b.yaw = Math.atan2(b.hx2, b.hz2);
                b.hop = 0.42;
              }
            }
          } else {
            for (const b of bugs) {
              b.x += (0 - b.x) * Math.min(dt * 2, 1);
              b.z += (0 - b.z) * Math.min(dt * 2, 1);
              b.y += (0 - b.y) * Math.min(dt * 3, 1);
              // perched is not still: the antennae sweep (in the shader) and
              // the whole animal rocks a little on its legs
              b.yaw += Math.sin(t * 0.7 + b.ph) * dt * 0.5;
            }
          }
          place();
        },
      };
    },
  },

  // ------------------------------------------------------- lagoon & shallows
  {
    id: 'shorefish', label: 'silverside', section: 'shallows', env: 'water',
    build(rand) {
      const asset = silversideAsset();
      const geo = asset.geo;
      wigAttribute(geo, 1, rand);
      const inst = new THREE.InstancedMesh(geo, asset.mat, 1);
      inst.frustumCulled = false;
      const state = { anim: 'swim' };
      return {
        object: inst,
        anims: [{ id: 'swim', label: 'swim' }],
        state,
        tick(t) {
          const yaw = Math.sin(t * 0.4) * 0.3;
          composeAt(inst, 0, 1.1 + Math.sin(t * 0.9) * 0.05, 0, yaw, 0, 0, 1.4);
        },
      };
    },
  },
  {
    id: 'ray', label: 'stingray', section: 'shallows', env: 'water',
    build(rand) {
      const geo = rayGeometry();
      wigAttribute(geo, 1, rand);
      const wig = geo.getAttribute('aWig');
      const mat = rayMaterial();
      const inst = new THREE.InstancedMesh(geo, mat, 1);
      inst.frustumCulled = false;
      const state = { anim: 'glide' };
      return {
        object: inst,
        anims: [
          { id: 'glide', label: 'glide' },
          { id: 'burst', label: 'burst' },
          { id: 'settle', label: 'settle on sand' },
        ],
        state,
        tick(t, dt) {
          const target = state.anim === 'burst' ? 1.6 : state.anim === 'settle' ? 0.12 : 0.9;
          wig.setY(0, THREE.MathUtils.lerp(wig.getY(0), target, Math.min(dt * 3, 1)));
          wig.needsUpdate = true;
          const y = state.anim === 'settle' ? 0.06 : 0.7 + Math.sin(t * 0.7) * 0.08;
          composeAt(inst, 0, y, 0, Math.sin(t * 0.3) * 0.3, 0, 0, 1);
        },
        dispose: [geo, mat],
      };
    },
  },
  {
    id: 'jelly', label: 'moon jelly', section: 'shallows', env: 'water',
    build(rand) {
      const geo = jellyGeometry();
      const ph = new Float32Array([rand() * Math.PI * 2]);
      geo.setAttribute('aPh', new THREE.InstancedBufferAttribute(ph, 1));
      const mat = jellyMaterial();
      const inst = new THREE.InstancedMesh(geo, mat, 1);
      inst.frustumCulled = false;
      const state = { anim: 'pulse', y: 0.9 };
      return {
        object: inst,
        anims: [{ id: 'pulse', label: 'pulse' }],
        state,
        tick(t, dt) {
          const pulse = Math.sin(t * 1.7 + ph[0]);
          state.y += (Math.max(pulse, 0) * 0.11 - 0.045) * dt * 2;
          state.y = THREE.MathUtils.clamp(state.y, 0.75, 1.1);
          composeAt(inst, 0, state.y, 0, 0, 0, 0, 1.6);
        },
        dispose: [geo, mat],
      };
    },
  },

  // ---------------------------------------------------------------- the reef
  fishEntry('sergeant', 'sergeant major', 'reef'),
  fishEntry('fusilier', 'fusilier', 'reef', { size: 1.6 }),
  fishEntry('blueTang', 'blue tang', 'reef'),
  fishEntry('yellowTang', 'yellow tang', 'reef'),
  fishEntry('butterflyfish', 'butterflyfish', 'reef', { species: 'butterfly' }),
  fishEntry('angelfish', 'emperor angelfish', 'reef'),
  fishEntry('parrotfish', 'parrotfish', 'reef'),
  fishEntry('clownfish', 'clownfish', 'reef', { size: 1.3 }),
  fishEntry('moorishIdol', 'Moorish idol', 'reef'),
  fishEntry('cleanerWrasse', 'bluestreak cleaner wrasse', 'reef', { size: 1.5 }),
  {
    id: 'eel', label: 'giant moray', section: 'reef', env: 'water',
    build(rand) {
      const root = new THREE.Group();
      const eel = buildEel();
      root.add(eel.group);
      // a small den mound so the lean reads: a few dark stones over the root
      const rockMat = new THREE.MeshStandardMaterial({ color: 0x555046, roughness: 0.95 });
      for (let i = 0; i < 4; i++) {
        const r = new THREE.Mesh(new THREE.IcosahedronGeometry(0.09 + rand() * 0.07, 1), rockMat);
        r.position.set(-0.42 + rand() * 0.22, 0.04 + i * 0.05, (rand() - 0.5) * 0.3);
        r.scale.y = 0.75;
        root.add(r);
      }
      eel.group.position.y = 0.22;
      const state = { anim: 'lurk' };
      return {
        object: root,
        anims: [{ id: 'lurk', label: 'lurk' }],
        state,
        tick(t) { eel.update(t); },
      };
    },
  },
  {
    id: 'krait', label: 'banded sea krait', section: 'reef', env: 'water',
    // the hide and the three materials are session-shared; the hull, the
    // eyes and the tongue rebuild per view, so the viewer may drop them
    shared: true,
    build(rand) {
      const size = 0.95 + rand() * 0.15;
      const rig = buildKrait(size);
      const root = new THREE.Group();
      root.add(rig.group);
      const L = rig.len, R = rig.extent.halfW;
      const trail = new Trail(320);
      // a stone for the coiled pose to lie on, the way it lies on a shore
      // boulder; only shown ashore
      const rockMat = new THREE.MeshStandardMaterial({ color: 0x5a554c, roughness: 0.95 });
      const rock = new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 2), rockMat);
      rock.scale.set(1.15, 0.42, 1.0);
      rock.position.y = -0.1;
      rock.visible = false;
      root.add(rock);
      const wave = { amp: 1, waves: 1.1, phase: 0, lift: 0, tongue: 0 };
      const state = { anim: 'swim', was: null, u: 0, hold: 0, tongueT: 2 };
      // the swim: the head threads a slow figure of eight so the body bends
      // through real turns; breathe: it rises to the "surface" and hangs;
      // coil: the brain's spiral, laid all at once, then a resting head
      const head = new THREE.Vector3();
      const swimAt = (u, out) => out.set(0.55 * Math.sin(u), 0.9 + 0.05 * Math.sin(u * 2.3), 0.38 * Math.sin(2 * u));
      const spiral = () => {
        const s = 1, R0 = 0.17 * size, RMIN = 0.055 * size, k = (0.05 * size) / (Math.PI * 2);
        const cx = 0, cz = 0, y = rock.position.y + 0.42 * 0.42 * 0.96 + R;
        let th = 0, r = R0;
        const pts = [];
        // lead in from off the stone so the tail lies down its flank
        for (let i = 40; i >= 0; i--) pts.push({ x: cx + R0 + i * 0.01, y: y - Math.min(i * 0.01 * 0.55, 0.12), z: cz - (i * 0.01) * 0.2 });
        for (let g = 0; r > RMIN && g < 4000; g++) {
          th += (0.01 / r) * s;
          r = R0 - k * Math.abs(th);
          pts.push({ x: cx + Math.cos(th) * r, y, z: cz + Math.sin(th) * r });
        }
        return pts;
      };
      const enter = (anim) => {
        state.was = anim;
        rock.visible = anim === 'coil';
        if (anim === 'coil') {
          trail.reset(1.2, R, -0.2, -1, 0, 0, L);
          trail.lay(spiral());
          wave.amp = 0; wave.waves = 1.6;
        } else {
          state.u = 0;
          swimAt(0, head);
          if (anim === 'breathe') head.y = 0.55;
          trail.reset(head.x, head.y, head.z, 1, 0, 0, L);
          wave.amp = 1; wave.waves = 1.1; wave.lift = 0;
        }
      };
      return {
        object: root,
        anims: [
          { id: 'swim', label: 'swim' },
          { id: 'breathe', label: 'breathe' },
          { id: 'coil', label: 'coiled ashore' },
        ],
        state,
        tick(t, dt) {
          if (state.anim !== state.was) enter(state.anim);
          const a = state.anim;
          if (a === 'swim') {
            state.u += dt * 0.55;
            swimAt(state.u, head);
            wave.phase += dt * 3.6;
            wave.amp += (1 - wave.amp) * Math.min(dt * 2, 1);
          } else if (a === 'breathe') {
            // up at a lean to the air line, then hang there, head just out
            const top = 1.35;
            state.u += dt;
            const rise = Math.min(state.u * 0.25, 1);
            head.x += dt * 0.28 * (1 - rise * 0.9);
            head.y += (top - head.y) * Math.min(dt * 0.9, 1);
            head.z = 0.05 * Math.sin(state.u * 0.4);
            wave.phase += dt * (1.2 + 2.4 * (1 - rise));
            wave.amp += ((rise > 0.98 ? 0.35 : 1) - wave.amp) * Math.min(dt * 1.5, 1);
          } else {
            // resting: head up on the coil, a tongue flick now and then
            state.u += dt;
            wave.lift = 0.022 * size + 0.004 * Math.sin(state.u * 0.3);
            wave.phase += dt * 0.3;
          }
          if (a !== 'coil') trail.push(head.x, head.y, head.z);
          state.tongueT -= dt;
          if (state.tongueT <= 0) { state.hold = 0.42 * (a === 'coil' ? 2 : 1); state.tongueT = 2.5 + Math.random() * 5; }
          if (state.hold > 0) {
            state.hold -= dt;
            wave.tongue = Math.abs(Math.sin(state.hold / 0.42 * Math.PI));
          } else wave.tongue = 0;
          rig.update(trail, wave);
        },
      };
    },
  },
  {
    id: 'octopus', label: 'reef octopus', section: 'reef', env: 'water',
    build(rand) {
      const root = new THREE.Group();
      const rig = buildOctopusMesh();
      rig.group.position.y = 0.02;
      root.add(rig.group);
      // a den's worth of stones behind it, so the tucked pose has its crevice
      const rockMat = new THREE.MeshStandardMaterial({ color: 0x5b544a, roughness: 0.95 });
      for (const [ox, oz, s] of [[-0.3, 0.3, 0.26], [-0.34, -0.26, 0.22], [-0.5, 0.02, 0.3]]) {
        const r = new THREE.Mesh(new THREE.IcosahedronGeometry(s, 1), rockMat);
        r.position.set(ox + rand() * 0.06, s * 0.55, oz + rand() * 0.06);
        r.scale.y = 0.7;
        r.rotation.y = rand() * Math.PI * 2;
        root.add(r);
      }
      const ink = buildInkCloud();
      root.add(ink.group);
      const state = { anim: 'creep' };
      const TONE = { boulder: 0x8f8078, sand: 0xd1b184 };
      let mode = '', inkT = 0, dart = 0;
      return {
        object: root,
        anims: [
          { id: 'den', label: 'denned' },
          { id: 'creep', label: 'creep' },
          { id: 'match', label: 'match the rock' },
          { id: 'jet', label: 'jet' },
          { id: 'ink', label: 'ink and slip away' },
        ],
        state,
        tick(t, dt) {
          if (state.anim !== mode) {
            mode = state.anim;
            rig.posture(mode === 'ink' ? 'jet' : mode);
            if (mode === 'match') rig.setMatch(1, TONE.boulder, 0.9);
            else if (mode === 'den') rig.setMatch(0.45, TONE.boulder, 0.9);
            else rig.setMatch(0);
            dart = 0;
            inkT = 1.2;
          }
          const g = rig.group;
          if (mode === 'creep') {
            // a slow lap of the bench, arms leading the way they do on sand
            const w = 0.55;
            g.rotation.y = -(t * w) % (Math.PI * 2);
            g.position.x = Math.cos(t * w) * 0.4;
            g.position.z = -Math.sin(t * w) * 0.4;
          } else if (mode === 'jet') {
            // the trailing pose on a turntable: each mantle squeeze surges it
            // along -x and the coast eases it back, one smooth pulse
            const pulse = Math.pow(0.5 + 0.5 * Math.sin(t * 1.1), 1.6);
            g.position.x += (-0.5 * pulse - g.position.x) * Math.min(dt * 2.2, 1);
            g.position.z += (0 - g.position.z) * Math.min(dt * 2, 1);
            g.rotation.y += ((Math.sin(t * 0.23) * 0.5) - g.rotation.y) * Math.min(dt, 1);
            g.position.y = 0.3 + Math.sin(t * 0.9) * 0.05;
          } else if (mode === 'ink') {
            inkT -= dt;
            if (inkT <= 0) {
              ink.fire(g.position.x + 0.15, 0.35, g.position.z);
              dart = 1;
              inkT = 3.6;
            }
            dart *= Math.exp(-dt * 1.4);
            g.rotation.y += (0 - g.rotation.y) * Math.min(dt * 3, 1);
            g.position.x += ((dart > 0.12 ? -0.75 : 0) - g.position.x) * Math.min(dt * 5, 1);
            g.position.y = 0.06 + dart * 0.22;
            g.position.z += (0 - g.position.z) * Math.min(dt * 2, 1);
          } else {
            // den and match sit still; den tucks back into the stones
            const hx = mode === 'den' ? -0.24 : 0;
            g.position.x += (hx - g.position.x) * Math.min(dt * 1.5, 1);
            g.position.z += (0 - g.position.z) * Math.min(dt * 1.5, 1);
            g.position.y += (0.02 - g.position.y) * Math.min(dt * 2, 1);
            g.rotation.y += (0 - g.rotation.y) * Math.min(dt * 2, 1);
          }
          rig.update(t, dt);
          ink.update(dt);
        },
        dispose: [ink.texture],
      };
    },
  },
  {
    id: 'squid', label: 'bigfin reef squid', section: 'reef', env: 'water',
    build(rand) {
      // a trio in loose line abreast: the formation is half the animal
      const root = new THREE.Group();
      const assets = squidAssets();
      const shared = { uPulse: { value: 0 }, uCloud: { value: 0 } };
      const home = [[0.06, 0.9, -0.5, 0.95], [0, 0.95, 0, 1.06], [-0.05, 0.86, 0.5, 1.0]];
      const rigs = home.map(([x, y, z, s]) => {
        const rig = buildSquidMesh(assets, shared);
        rig.group.scale.setScalar(s);
        rig.group.position.set(x, y, z);
        rig.uniforms.uFinT.value = rand() * 6.28;
        rig.ph = rand() * 6.28;
        root.add(rig.group);
        return rig;
      });
      const ink = buildInkCloud(0.55);
      root.add(ink.group);
      const state = { anim: 'hover' };
      let mode = '', cycle = 0, cloudT = 3, cloud = 0, inked = false;
      return {
        object: root,
        anims: [
          { id: 'hover', label: 'hover' },
          { id: 'flicker', label: 'flicker' },
          { id: 'jet', label: 'jet' },
        ],
        state,
        tick(t, dt) {
          if (state.anim !== mode) {
            mode = state.anim;
            for (const r of rigs) r.posture(mode === 'jet' ? 'hover' : mode);
            cycle = 0;
            cloudT = mode === 'flicker' ? 0.4 : 4;
            inked = false;
          }
          // the shoal-wide passing cloud: one dark wave down every body at once
          shared.uPulse.value += dt * 8.5;
          cloudT -= dt;
          if (cloudT <= 0) {
            cloud = 1;
            cloudT = mode === 'flicker' ? 2.2 + rand() * 1.5 : 7 + rand() * 6;
          }
          cloud = Math.max(cloud - dt / 1.5, 0);
          shared.uCloud.value = (mode === 'flicker' ? 0.9 : 0.65) * Math.sin(Math.PI * (1 - cloud));
          let xoff = 0;
          if (mode === 'jet') {
            // gather, three mantle pumps backwards along -x with a puff of
            // ink on the first, then a slow swim back to the line, arms first
            cycle += dt;
            if (cycle < 0.3) { for (const r of rigs) r.posture('jet', { finDir: -1 }); }
            for (const tk of [0.3, 0.75, 1.2]) {
              if (cycle > tk) xoff -= 0.42 * (1 - Math.exp(-4 * (cycle - tk)));
            }
            if (cycle > 0.34 && !inked) {
              inked = true;
              const m = rigs[1].group.position;
              ink.fire(m.x + 0.1, m.y, m.z);
            }
            if (cycle > 2.4 && cycle < 2.5) for (const r of rigs) r.posture('cruise', { finDir: 1 });
            if (cycle > 2.4) xoff *= Math.exp(-(cycle - 2.4) * 0.9);
            if (cycle > 5.6) for (const r of rigs) r.posture('hover');
            if (cycle > 6.4) { cycle = 0; inked = false; }
          }
          rigs.forEach((rig, i) => {
            const g = rig.group, [hx, hy, hz] = home[i];
            const ph = rig.ph;
            const k = mode === 'jet' ? (0.9 + 0.1 * i) : 1;
            g.position.x = hx + xoff * k + Math.sin(t * 0.3 + ph) * 0.03;
            g.position.y = hy + Math.sin(t * 0.7 + ph) * 0.02;
            g.position.z = hz;
            g.rotation.y = Math.sin(t * 0.25 + ph) * 0.06;
            g.rotation.z = -0.04 + Math.sin(t * 0.37 + ph) * 0.05;
            rig.update(t, dt);
          });
          ink.update(dt);
        },
        dispose: [ink.texture],
      };
    },
  },
  {
    id: 'lionfish', label: 'red lionfish', section: 'reef', env: 'water',
    // the hide and the six materials are session-shared; hull, fans and eyes
    // rebuild per view, so the viewer is free to dispose them
    shared: true,
    build(rand) {
      const root = new THREE.Group();
      const rig = buildLionfishMesh();
      root.add(rig.group);
      // the ledge it lives under: a table coral off the reef's own library,
      // so the head-down hover reads as a fish under a plate, not mid-water
      const table = new THREE.Mesh(reefGeometry('table'), reefMaterial('table'));
      table.scale.setScalar(1.75);
      table.position.set(-0.55, 0, 0.1);
      table.rotation.y = rand() * Math.PI * 2;
      root.add(table);
      const state = { anim: 'hover', yaw: 0 };
      const g = rig.group;
      g.position.set(0.05, 0.3, 0.42);
      return {
        object: root,
        anims: [
          { id: 'hover', label: 'hover' },
          { id: 'display', label: 'display' },
          { id: 'cruise', label: 'cruise' },
        ],
        state,
        tick(t, dt) {
          const k = Math.min(dt * 1.5, 1);
          if (state.anim === 'display') {
            // squared up to the intruder: fans flared, spines up, quivering
            rig.update(t, dt, { spread: 1, erect: 1, fin: 0.9, swim: 0.1, quiver: 1, gape: 0.12 });
            g.position.x += (0.55 - g.position.x) * k;
            g.position.y += (0.42 + Math.sin(t * 0.7) * 0.02 - g.position.y) * k;
            g.position.z += (0.6 - g.position.z) * k;
            g.rotation.y += (0.9 + Math.sin(t * 0.35) * 0.08 - g.rotation.y) * k;
            g.rotation.z += (-0.32 - g.rotation.z) * k;
          } else if (state.anim === 'cruise') {
            // a slow beat around the bench, pectorals half spread
            rig.update(t, dt, { spread: 0.55, erect: 0.65, fin: 0.7, swim: 0.7, quiver: 0, gape: 0.05 });
            const w = 0.32;
            g.position.x += (Math.cos(t * w) * 0.75 - g.position.x) * Math.min(dt * 3, 1);
            g.position.z += (-Math.sin(t * w) * 0.75 - g.position.z) * Math.min(dt * 3, 1);
            g.position.y += (0.45 + Math.sin(t * 0.9) * 0.03 - g.position.y) * k;
            g.rotation.y = (t * w) % (Math.PI * 2);
            g.rotation.z += (0 - g.rotation.z) * k;
          } else {
            // head-down under the plate, sculling in place
            rig.update(t, dt, { spread: 0.65, erect: 0.7, fin: 0.5, swim: 0.15, quiver: 0, gape: 0.05 });
            g.position.x += (0.05 + Math.sin(t * 0.5) * 0.02 - g.position.x) * k;
            g.position.y += (0.3 + Math.sin(t * 0.8) * 0.015 - g.position.y) * k;
            g.position.z += (0.42 - g.position.z) * k;
            g.rotation.y += (0.35 + Math.sin(t * 0.3) * 0.12 - g.rotation.y) * k;
            g.rotation.z += (-0.6 - g.rotation.z) * k;
          }
        },
        dispose: [table.geometry, table.material],
      };
    },
  },
  {
    id: 'lobster', label: 'painted spiny lobster', section: 'reef', env: 'water',
    build(rand) {
      const root = new THREE.Group();
      const rig = buildLobster(rand);
      rig.group.position.y = rig.standY;
      root.add(rig.group);
      // the crevice: a low pile of dark stones behind the animal, so the
      // denned pose reads as a lobster and not a lobster in open water
      const rockMat = new THREE.MeshStandardMaterial({ color: 0x4e463a, roughness: 0.95 });
      for (let i = 0; i < 5; i++) {
        const r = new THREE.Mesh(new THREE.IcosahedronGeometry(0.11 + rand() * 0.09, 1), rockMat);
        r.position.set(-0.42 - rand() * 0.16, 0.05 + i * 0.055, (rand() - 0.5) * 0.42);
        r.scale.y = 0.6;
        root.add(r);
      }
      const state = { anim: 'walk', gait: 0, amp: 0, out: 1, curl: 0, paw: 0, flipT: 9 };
      return {
        object: root,
        anims: [
          { id: 'walk', label: 'walk' },
          { id: 'den', label: 'denned' },
          { id: 'sweep', label: 'antennae sweep' },
          { id: 'flip', label: 'tail-flip' },
        ],
        state,
        tick(t, dt) {
          const denned = state.anim === 'den' || state.anim === 'sweep';
          const walking = state.anim === 'walk';
          // the body slides back between the stones for the denned poses
          state.out += ((denned ? 0 : 1) - state.out) * Math.min(dt * 1.6, 1);
          rig.group.position.x = -0.36 * (1 - state.out) + 0.04 * state.out;
          state.amp += ((walking ? 1 : 0) - state.amp) * Math.min(dt * 4, 1);
          state.gait += dt * (2 + state.amp * 6);
          // a flip every few seconds: snap under, lurch back, ease out again
          let flipCurl = 0;
          if (state.anim === 'flip') {
            state.flipT += dt;
            if (state.flipT > 2.6) state.flipT = 0;
            const T = state.flipT;
            flipCurl = T < 0.16 ? 1 : T < 0.3 ? 0.25 : T < 0.44 ? 1 : 0;
            rig.group.position.x += -Math.max(0.55 - T, 0) * 0.5 * dt * 4;
            rig.group.position.y = rig.standY + Math.sin(Math.min(T / 0.55, 1) * Math.PI) * 0.07;
          } else {
            state.flipT = 9;
            rig.group.position.y = rig.standY
              + Math.abs(Math.sin(state.gait * 0.5)) * 0.006 * state.amp;
          }
          state.curl += (flipCurl - state.curl) * Math.min(dt * (flipCurl ? 16 : 5), 1);
          rig.curl(state.curl);
          rig.poseLegs(state.gait, state.anim === 'flip' ? 0.4 : state.amp, 0.55, 0,
            1 - state.out);
          // heading sway so the light works across the shell
          rig.group.rotation.y = walking ? Math.sin(t * 0.3) * 0.4 : 0;
          // the antennae: wide V walking, narrowed and sweeping from the den,
          // and locked onto a slow prowling bearing for the sweep pose
          const spread = denned ? 0.14 : state.anim === 'flip' ? 0.10 : 0.30;
          const trackK = state.anim === 'sweep' ? 1 : 0;
          const psi = Math.sin(t * 0.45) * 0.8 + Math.sin(t * 0.17) * 0.2;
          for (let k = 0; k < rig.antennae.length; k++) {
            const ant = rig.antennae[k];
            const sweep = Math.sin(t * 0.55 + k * Math.PI) * (denned ? 0.17 : 0.11);
            const base = -ant.side * spread + sweep * (1 - trackK);
            ant.pivot.rotation.y = base + (psi - ant.side * 0.12 - base) * trackK;
            ant.pivot.rotation.z = 0.02 + Math.sin(t * 0.9 + k * 2.4) * 0.035;
          }
          for (let k = 0; k < rig.antennules.length; k++) {
            rig.antennules[k].pivot.rotation.z = Math.sin(t * 3.3 + k * 2.1) * 0.1;
          }
          for (let k = 0; k < rig.palps.length; k++) {
            rig.palps[k].rotation.z = Math.sin(t * 5.1 + k * 2.6) * 0.05;
          }
        },
      };
    },
  },
  {
    id: 'seacucumber', label: 'sea cucumber', section: 'reef', env: 'water',
    build(rand) {
      const root = new THREE.Group();
      // the bench's sand is not dead flat either: a soft dish under the
      // body, so the sole's sag and the baked contact shadow have work to do
      const dish = (lx, lz) =>
        -0.011 * Math.cos(lx * 5.4) - 0.006 * Math.cos(lz * 8.1 + 0.7) + 0.014;
      const vi = Math.floor(rand() * CUCUMBER_VARIANTS.length);
      const rig = buildSeaCucumber(rand, {
        variant: vi, size: 1.15, assets: cucumberAssets(vi), groundAt: dish,
      });
      root.add(rig.group);
      const state = { anim: 'feeding', contract: 0, curl: 0, feed: 0 };
      return {
        object: root,
        anims: [
          { id: 'feeding', label: 'feeding' },
          { id: 'rest', label: 'rest' },
          { id: 'contract', label: 'contract' },
        ],
        state,
        tick(t, dt) {
          const scare = state.anim === 'contract' ? 1 : 0;
          state.contract += (scare - state.contract) * Math.min(dt * (scare ? 1.3 : 0.3), 1);
          state.curl += (scare - state.curl) * Math.min(dt * (scare ? 2.4 : 0.5), 1);
          // the island's cycle, hurried a little so the pose demonstrates
          if (state.anim === 'feeding') state.feed = (state.feed + dt * 0.35) % rig.nTent;
          rig.uniforms.uFeed.value = state.feed;
          rig.uniforms.uCurl.value = state.curl;
          rig.pose(state.contract, Math.sin(t * 0.11) * 0.013);
          // a slow heading sway walks the light across the warts
          root.rotation.y = Math.sin(t * 0.2) * 0.55;
        },
      };
    },
  },
  {
    id: 'gardenEel', label: 'spotted garden eel', section: 'reef', env: 'water',
    build(rand) {
      // a corner of a colony: nine eels on a patch of the bench, all facing
      // the same way the island's do (heads into the swell — here, toward
      // the camera), so the arcs, the blotches and the bow read together
      const assets = gardenEelAssets();
      const fx = 0.48, fz = 0.88; // where the heads point
      const yaw0 = Math.atan2(-fz, fx);
      const eels = [];
      for (let i = 0; i < 400 && eels.length < 9; i++) {
        const a = rand() * Math.PI * 2, f = Math.sqrt(rand());
        const x = Math.cos(a) * 0.62 * f, z = Math.sin(a) * 0.42 * f;
        if (eels.some((e) => Math.hypot(e.x - x, e.z - z) < 0.3)) continue;
        eels.push({
          x, y: 0, z, yaw: yaw0 + (rand() - 0.5) * 0.3, lean: 0.04 + rand() * 0.16,
          size: 0.82 + rand() * 0.36, u0: 0.2 + rand() * 0.25, phi: 0.85 + rand() * 0.7,
          phase: rand() * Math.PI * 2, ampK: 0.7 + rand() * 0.6, up: 0.78 + rand() * 0.22,
          jit: (rand() - 0.5) * 0.1, rate: 0.85 + rand() * 0.3,
        });
      }
      const col = eelColonyMesh(eels, assets, { name: 'viewer' });
      const state = { anim: 'swaying', last: null, wave: 0 };
      return {
        object: col.mesh,
        anims: [
          { id: 'swaying', label: 'swaying' },
          { id: 'retreating', label: 'retreating' },
          { id: 'gone', label: 'gone' },
        ],
        state,
        tick(t, dt) {
          if (state.anim !== state.last) { state.last = state.anim; state.wave = 0; }
          state.wave += dt;
          // the retreat as the island plays it: a diver coming in along the
          // eels' own line of sight, from 7.5 m out to 4.6 m in about four
          // seconds and hanging there, so the eels facing the approach go
          // first, down to the heads, and the back row settles a little higher
          const dd = Math.max(7.5 - state.wave * 0.75, 4.6);
          for (let i = 0; i < col.n; i++) {
            const E = eels[i];
            let target = E.up;
            if (state.anim === 'gone') target = 0;
            else if (state.anim === 'retreating') {
              target = Math.min(eelTarget(dd - (E.x * fx + E.z * fz), EEL_FAR, 0, E.jit), E.up);
            }
            col.emerge[i] = stepEmergence(col.emerge[i], target, dt, E.rate);
          }
          col.attr.needsUpdate = true;
        },
      };
    },
  },

  // -------------------------------------------------------------- open water
  {
    id: 'shark', label: 'blacktip reef shark', section: 'openwater', env: 'water',
    // the hide and the four materials are session-shared; the hull, the fins
    // and the eyes are rebuilt per view, so the viewer is free to dispose them
    shared: true,
    build() {
      const rig = buildShark();
      const swimmer = new THREE.Group(); // the slow drift the patrol would give it
      swimmer.add(rig.group);
      const state = { anim: 'cruise', beat: 0 };
      return {
        object: swimmer,
        anims: [
          { id: 'cruise', label: 'cruise' },
          { id: 'glide', label: 'glide' },
          { id: 'burst', label: 'burst' },
          { id: 'hold', label: 'hold still' },
        ],
        state,
        tick(t, dt) {
          // the gaits sealife.js derives from the ground speed it is making
          const gait = state.anim === 'burst' ? 1.9
            : state.anim === 'glide' ? 0.45 : state.anim === 'hold' ? 0 : 1;
          state.beat += dt * 0.62 * gait;
          rig.update(state.beat, gait > 0 ? 0.82 + 0.22 * gait : 0.12);
          swimmer.position.y = 1.0 + 0.045 * Math.sin(t * 0.23);
          swimmer.rotation.y = 0.17 * Math.sin(t * 0.11) + 0.05 * Math.sin(t * 0.29);
          swimmer.rotation.z = -0.075 * Math.sin(t * 0.11 + 0.6);
          swimmer.rotation.x = 0.035 * Math.sin(t * 0.19);
        },
      };
    },
  },
  {
    id: 'whaleshark', label: 'whale shark', section: 'openwater', env: 'water',
    // the hide, the fin sheet and the five materials are session-shared; the
    // hull, gullet, fins and eyes rebuild per view, so the viewer may drop them
    shared: true,
    build() {
      const rig = buildWhaleSharkMesh();
      const swimmer = new THREE.Group(); // the slow drift the circuit gives it
      swimmer.add(rig.group);
      const state = { anim: 'cruise', beat: 0, gape: 0.2, pitch: 0 };
      return {
        object: swimmer,
        anims: [
          { id: 'cruise', label: 'cruise' },
          { id: 'feed', label: 'filter feed' },
          { id: 'dive', label: 'dive away' },
        ],
        state,
        tick(t, dt) {
          // whale-shark cadence: about a quarter of the blacktip's beat, the
          // head near still and the whole sweep growing down the body
          state.beat += dt * (state.anim === 'dive' ? 0.21 : 0.16);
          const gapeT = state.anim === 'feed' ? 0.5 + 0.42 * Math.sin(t * 0.55)
            : state.anim === 'dive' ? 0.04 : 0.14 + 0.08 * Math.sin(t * 0.3);
          state.gape += (gapeT - state.gape) * Math.min(dt * 1.4, 1);
          rig.update(state.beat, state.anim === 'dive' ? 1.25 : 1, state.gape);
          // leaving, it noses down toward the deep the way the circuit does
          const pitchT = state.anim === 'dive' ? -0.24 : 0;
          state.pitch += (pitchT - state.pitch) * Math.min(dt * 1.2, 1);
          swimmer.position.y = 2.9 + 0.2 * Math.sin(t * 0.12);
          swimmer.rotation.y = 0.12 * Math.sin(t * 0.06);
          swimmer.rotation.z = state.pitch + 0.02 * Math.sin(t * 0.17);
          swimmer.rotation.x = 0.03 * Math.sin(t * 0.09);
        },
      };
    },
  },
  {
    id: 'leatherback', label: 'leatherback turtle', section: 'openwater', env: 'water',
    // the hides and the five materials are session-shared; the body, head,
    // jaw and blades rebuild per view, so the viewer may drop them
    shared: true,
    build() {
      const rig = buildLeatherbackMesh();
      const swimmer = new THREE.Group();
      swimmer.add(rig.group);
      const state = { anim: 'cruise', stroke: 0, power: 1, gape: 0, lift: 0, pitch: 0 };
      return {
        object: swimmer,
        anims: [
          { id: 'cruise', label: 'cruise' },
          { id: 'feed', label: 'feed' },
          { id: 'breathe', label: 'breathe' },
        ],
        state,
        tick(t, dt) {
          // the gaits world/leatherback.js derives from its state: cruising,
          // slow powerful synchronized strokes; on a jelly the stroke dies
          // to a scull and the jaw opens; up for air the head lifts clear
          const a = state.anim;
          const powerT = a === 'cruise' ? 1 : a === 'feed' ? 0.35 : 0.45;
          const gapeT = a === 'feed' ? 0.55 + 0.45 * Math.max(Math.sin(t * 1.4), 0) : 0;
          const liftT = a === 'breathe' ? 0.42 : a === 'feed' ? -0.12 : 0;
          const pitchT = a === 'breathe' ? 0.22 : a === 'feed' ? -0.1 : 0;
          const k = Math.min(dt * 1.6, 1);
          state.power += (powerT - state.power) * k;
          state.gape += (gapeT - state.gape) * Math.min(dt * 3, 1);
          state.lift += (liftT - state.lift) * k;
          state.pitch += (pitchT - state.pitch) * k;
          state.stroke += dt * (1.9 + 0.9 * state.power);
          rig.update({ stroke: state.stroke, power: state.power, gape: state.gape, lift: state.lift });
          // the body surges and lifts on the downstroke
          const heave = Math.sin(state.stroke + 0.38 * Math.sin(state.stroke) - 1.2) * 0.03 * state.power;
          swimmer.position.y = 1.15 + heave + 0.03 * Math.sin(t * 0.5);
          swimmer.rotation.z = state.pitch + 0.02 * Math.sin(t * 0.7);
          swimmer.rotation.y = 0.08 * Math.sin(t * 0.11);
          swimmer.rotation.x = 0.03 * Math.sin(t * 0.23);
        },
      };
    },
  },
  {
    id: 'hammerhead', label: 'scalloped hammerhead', section: 'openwater', env: 'water',
    // the hide and the one material are painted once and shared with the
    // school out at the fence; the hull is lofted per view, so the viewer
    // may drop it
    shared: true,
    build() {
      const { geo } = hammerheadGeometry();
      const pose = poseAttribute(geo, 1);
      const inst = new THREE.InstancedMesh(geo, hammerheadMaterial(), 1);
      inst.frustumCulled = false;
      const state = { anim: 'cruise', beat: 0, roll: 0, yaw: 0, head: 0 };
      return {
        object: inst,
        anims: [
          { id: 'cruise', label: 'cruise' },
          { id: 'turn', label: 'turn' },
          { id: 'scan', label: 'scan' },
        ],
        state,
        tick(t, dt) {
          // the gaits the school runs: the stiff cruise with the head
          // sweeping gently as it scans; the banked turn round the loop with
          // the head leading in; and the scan alone, slowed, the head
          // swinging wide the way it does over sand it is reading
          const turn = state.anim === 'turn', scan = state.anim === 'scan';
          const gait = turn ? 1.25 : scan ? 0.8 : 1;
          state.beat += dt * Math.PI * 2 * 0.5 * gait;
          const headT = scan ? 0.22 * Math.sin(t * 0.9)
            : turn ? -0.10 + 0.05 * Math.sin(t * 1.1) : 0.11 * Math.sin(t * 1.2);
          state.head += (headT - state.head) * Math.min(dt * 3, 1);
          const rollT = turn ? -0.30 : 0;
          state.roll += (rollT - state.roll) * Math.min(dt * 1.5, 1);
          // a turning shark swings its heading round the turntable's centre
          state.yaw += (turn ? 0.28 : 0.04 * Math.sin(t * 0.3)) * dt;
          pose.setXYZW(0, state.beat, 0.75 + 0.3 * gait, state.head, 0);
          pose.needsUpdate = true;
          composeAt(inst, 0, 1.3 + 0.06 * Math.sin(t * 0.2), 0,
            state.yaw, 0.03 * Math.sin(t * 0.17), state.roll + 0.02 * Math.sin(t * 0.23), 1);
        },
      };
    },
  },
  {
    id: 'manta', label: 'reef manta', section: 'openwater', env: 'water',
    // the skin is this animal's own (a seeded ID pattern), painted per view,
    // so nothing here is shared: the viewer disposes the lot on switch
    build(rand) {
      const rig = buildMantaMesh({
        patternSeed: Math.floor(rand() * 4294967296) >>> 0,
        morph: rand() < 0.12,
      });
      const swimmer = new THREE.Group(); // the slow drift the loops give it
      swimmer.add(rig.group);
      const state = { anim: 'cruise', beat: 0, amp: 1, curl: 0.9, gape: 0.12, spin: 0, spinT: 0, glide: 0 };
      return {
        object: swimmer,
        anims: [
          { id: 'cruise', label: 'cruise' },
          { id: 'clean', label: 'at the station' },
          { id: 'roll', label: 'barrel roll' },
        ],
        state,
        tick(t, dt) {
          const a = state.anim;
          // the gaits world/manta.js derives from its state: slow deep beats
          // with long glides travelling, a shallow slow stroke with the mouth
          // open over the cleaners, and the feeding roll with the lobes
          // unrolled into a funnel and the mouth wide
          const k = Math.min(dt * 1.2, 1);
          let ampT = a === 'clean' ? 0.42 : 1.0;
          if (a === 'cruise') {
            state.glide -= dt;
            if (state.glide < -4) state.glide = 9;
            if (state.glide < 0) ampT = 0.08;
          }
          if (a === 'roll') {
            state.spinT += dt;
            if (state.spinT > 8) state.spinT = 0;
            const q = THREE.MathUtils.clamp(state.spinT / 5.5, 0, 1);
            state.spin = Math.PI * 2 * q * q * (3 - 2 * q);
            ampT = 0.7;
          } else state.spin += (0 - state.spin) * k;
          state.amp += (ampT - state.amp) * k;
          state.beat += dt * (a === 'clean' ? 0.17 : 0.28);
          const curlT = a === 'roll' ? 0 : a === 'clean' ? 0.55 : 0.9;
          const gapeT = a === 'roll' ? 1 : a === 'clean' ? 0.55 + 0.1 * Math.sin(t * 0.4) : 0.12;
          state.curl += (curlT - state.curl) * Math.min(dt * 0.7, 1);
          state.gape += (gapeT - state.gape) * k;
          rig.update({ beat: state.beat, amp: state.amp, curl: state.curl, gape: state.gape });
          swimmer.position.y = 1.9 + 0.08 * Math.sin(t * 0.21);
          swimmer.rotation.y = 0.14 * Math.sin(t * 0.07);
          swimmer.rotation.z = 0.03 * Math.sin(t * 0.17);
          swimmer.rotation.x = state.spin + 0.05 * Math.sin(t * 0.11);
        },
      };
    },
  },
  {
    id: 'dugong', label: 'dugong', section: 'shallows', env: 'water',
    // the hide, the muzzle pad, the fin sheet and the five materials are
    // session-shared; the hull, pad, fins and eyes rebuild per view, so the
    // viewer may drop them
    shared: true,
    build() {
      const rig = buildDugongMesh();
      const swimmer = new THREE.Group(); // the slow drift the meadow gives it
      swimmer.add(rig.group);
      const state = {
        anim: 'graze', beat: 0, stroke: 0, chew: 0,
        amp: 0.12, nod: 1, walk: 1, pitch: -0.07, y: 0.66,
      };
      return {
        object: swimmer,
        anims: [
          { id: 'graze', label: 'graze' },
          { id: 'breathe', label: 'breathe' },
          { id: 'cruise', label: 'cruise' },
        ],
        state,
        tick(t, dt) {
          // the gaits world/dugong.js derives from its state: over the grass
          // the flukes barely move and the head drops onto the pad while the
          // flippers walk; up for air the nose lifts; travelling, a slow full
          // stroke with the flippers held out
          const a = state.anim;
          const ampT = a === 'cruise' ? 1 : a === 'breathe' ? 0.25 : 0.12;
          const nodT = a === 'graze' ? 1 : 0;
          const walkT = a === 'graze' ? 1 : 0;
          const pitchT = a === 'graze' ? -0.07 : a === 'breathe' ? 0.16 : 0;
          const yT = a === 'graze' ? 0.66 : a === 'breathe' ? 1.7 : 1.3;
          const k = Math.min(dt * 1.2, 1);
          state.amp += (ampT - state.amp) * k;
          state.nod += (nodT - state.nod) * k * 0.8;
          state.walk += (walkT - state.walk) * k;
          state.pitch += (pitchT - state.pitch) * k;
          state.y += (yT - state.y) * k * 0.6;
          state.beat += dt * (a === 'cruise' ? 0.75 : 0.35);
          if (state.walk > 0.05) state.stroke += dt * 0.45;
          state.chew += dt * 1.3;
          rig.update({
            beat: state.beat, amp: state.amp, nod: state.nod, walk: state.walk,
            stroke: state.stroke, chew: state.nod > 0.5 ? state.chew : 0,
          });
          swimmer.position.y = state.y + 0.03 * Math.sin(t * 0.3);
          swimmer.rotation.y = 0.1 * Math.sin(t * 0.07);
          swimmer.rotation.z = state.pitch + 0.015 * Math.sin(t * 0.21);
          swimmer.rotation.x = 0.02 * Math.sin(t * 0.13);
        },
      };
    },
  },
  {
    id: 'dolphin', label: 'bottlenose dolphin', section: 'openwater', env: 'water',
    // the hide and the material are painted once and shared with the pod out
    // on the island; the hull is lofted per view, so the viewer can drop it
    shared: true,
    build() {
      const geo = dolphinGeometry();
      const beat = beatAttribute(geo, 1);
      const inst = new THREE.InstancedMesh(geo, dolphinMaterial(), 1);
      inst.frustumCulled = false;
      // The porpoise loop, mirrored off world/dolphins.js: AIR is the slice of
      // the cycle spent in the air, and the dive depth follows from the leap
      // so both halves meet the surface at the same slope. WATER is where the
      // studio's notional surface sits.
      const AIR = 0.34, WATER = 1.5;
      const state = { anim: 'cruise', p: 0.12, amp: 1 };
      const arc = (p, leap) => {
        const dive = (leap * (1 - AIR)) / AIR;
        return p < AIR
          ? { h: leap * Math.sin((Math.PI * p) / AIR), d: leap * (Math.PI / AIR) * Math.cos((Math.PI * p) / AIR) }
          : { h: -dive * Math.sin((Math.PI * (p - AIR)) / (1 - AIR)),
            d: -dive * (Math.PI / (1 - AIR)) * Math.cos((Math.PI * (p - AIR)) / (1 - AIR)) };
      };
      return {
        object: inst,
        anims: [
          { id: 'cruise', label: 'cruise' },
          { id: 'breach', label: 'breach' },
          { id: 'escort', label: 'bow ride' },
        ],
        state,
        tick(t, dt) {
          // the three gaits the brain runs: the lane's easy porpoise, the
          // apex of a leap held for inspection, and the fast flat rhythm of
          // an animal surfing the sloop's bow wave
          const held = state.anim === 'breach';
          const period = state.anim === 'escort' ? 1.6 : 2.6;
          const leap = state.anim === 'escort' ? 0.5 : 0.78;
          if (held) state.p = AIR * 0.5 + Math.sin(t * 0.5) * 0.03;
          else { state.p += dt / period; if (state.p >= 1) state.p -= Math.floor(state.p); }
          const a = arc(state.p, leap);
          const pitch = THREE.MathUtils.clamp(Math.atan2(a.d / period, 4.4), -0.95, 0.95);
          // fluke drives underwater, coasts through the air, two strokes to
          // the leap and phase-locked so the beat never drifts off the arc
          const want = state.p < AIR ? 0.30 : 1.15;
          state.amp += (want - state.amp) * Math.min(dt * 7, 1);
          beat.setXY(0, (state.p * 2 + 0.12) * Math.PI * 2, state.amp);
          beat.needsUpdate = true;
          composeAt(inst, 0, WATER + a.h, 0,
            Math.sin(t * 0.25) * 0.22, pitch,
            state.anim === 'escort' ? Math.sin(t * 0.9) * 0.14 : Math.sin(t * 0.4) * 0.06, 1);
        },
      };
    },
  },
  {
    id: 'flyingfish', label: 'flying fish', section: 'openwater', env: 'water',
    build(rand) {
      const asset = flyingFishAsset();
      wigAttribute(asset.geo, 1, rand);
      const wig = asset.geo.getAttribute('aWig');
      const { flight, attr: flightAttr } = flightAttribute(asset.geo, 1);
      const inst = new THREE.InstancedMesh(asset.geo, asset.mat, 1);
      inst.customDepthMaterial = asset.depth; // the studio shadow folds too
      inst.frustumCulled = false;
      const state = { anim: 'swim', air: 0 };
      return {
        object: inst,
        anims: [
          { id: 'swim', label: 'swim' },
          { id: 'burst', label: 'burst' },
          { id: 'glide', label: 'glide' },
        ],
        state,
        tick(t, dt) {
          // the three moments world/flyingfish.js strings together: wings
          // stowed under the water, thrown open on the way out, locked flat
          // over the swell with the tail gone quiet
          const gliding = state.anim === 'glide';
          const bursting = state.anim === 'burst';
          const target = gliding ? 1 : bursting ? 0.85 : 0;
          state.air += (target - state.air) * Math.min(dt * 4, 1);
          flight[0] = state.air;
          flightAttr.needsUpdate = true;
          wig.setY(0, gliding ? 0.08 : bursting ? 2.0 : 1.0);
          wig.needsUpdate = true;
          const y = gliding ? 1.35 : bursting ? 1.1 : 0.85;
          const pitch = bursting ? 0.42 : gliding ? 0.02 : 0;
          composeAt(inst, 0, y + Math.sin(t * 0.9) * 0.03, 0,
            Math.sin(t * 0.35) * 0.3, pitch,
            gliding ? Math.sin(t * 0.6) * 0.1 : 0, 1);
        },
        dispose: [asset.geo, asset.mat, asset.depth],
      };
    },
  },
];

export const REGISTRY = [...CREATURES, ...PROPS, ...WEATHER_EXHIBITS, ...AUDIO_TRACKS];
