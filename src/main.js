// Coconut Cove — bootstrap: renderer, world assembly, UI, and the frame loop.

import * as THREE from 'three';
import { uniforms, FOG_COLOR } from './core/env.js';
import { applyAnisotropy } from './core/textures.js';
import {
  getSeed, setSeed, randomSeed, subSeed, DEFAULT_SEED, writeSeedParam,
} from './core/seed.js';
import { mulberry32 } from './core/rng.js';
import {
  buildTerrain, bakeMapsGen, islandHeight, shoreRadius, reseedIsland, lagoonInfo,
  lagoonsInfo, summitPos, peaks, primaryGap, beachAz, coastInfo, biomeAt,
  shoreRange, trailInfo, trailQuery, cayCenter,
  caveInfo, caveRoom, islandHeightRaw, standHeight, caveFits, caveCeil,
} from './world/island.js';
import { surveyIsland, drawAtlas, buildAtlas } from './world/atlas.js';
import { buildPond } from './world/pond.js';
import { buildFig } from './world/fig.js';
import { buildForest } from './world/forest.js';
import { buildCampfire } from './world/campfire.js';
import { buildTorch } from './world/torch.js';
import { buildFireflies } from './world/fireflies.js';
import { buildButterflies } from './world/butterflies.js';
import { buildBats } from './world/bats.js';
import { buildFlyingFoxes } from './world/flyingfoxes.js';
import { buildCave } from './world/cave.js';
import { buildCoconuts } from './world/coconuts.js';
import { buildBottles, islandFacts, composeNote } from './world/bottles.js';
import { buildHammock } from './world/hammock.js';
import { rideSwing } from './world/swing.js';
import { reseedSwash, TIDE } from './world/swash.js';
import { reseedMoon } from './world/moon.js';
import { buildOcean } from './world/water.js';
import { buildHorizon } from './world/horizon.js';
import { buildSky } from './world/sky.js';
import { buildPalms } from './world/palms.js';
import { buildScatter } from './world/scatter.js';
import { buildPandanus } from './world/pandanus.js';
import { buildBirds } from './world/birds.js';
import { buildHeron } from './world/heron.js';
import { buildFootprints } from './world/footprints.js';
import { buildSandcastles } from './world/sandcastle.js';
import { buildCrabs } from './world/crabs.js';
import { buildCoconutCrabs } from './world/coconutcrab.js';
import { buildParrots } from './world/parrots.js';
import { buildGeckos } from './world/gecko.js';
import { buildMonitor } from './world/monitor.js';
import { buildFrogs } from './world/frogs.js';
import { buildGroundBoa } from './world/groundboa.js';
import { buildRingedPython } from './world/python.js';
import { buildHermits } from './world/hermits.js';
import { buildBoat } from './world/boat.js';
import { buildFish } from './world/fish.js';
import { buildFlyingFish } from './world/flyingfish.js';
import { buildDolphins } from './world/dolphins.js';
import { buildWhaleShark } from './world/whaleshark.js';
import { buildLeatherback } from './world/leatherback.js';
import { buildHammerheads } from './world/hammerheads.js';
import { buildDugong } from './world/dugong.js';
import { buildStation } from './world/station.js';
import { buildMantas } from './world/manta.js';
import { buildTurtle } from './world/turtle.js';
import { buildHatchlings } from './world/hatchlings.js';
import { buildWeather } from './world/weather.js';
import { buildVolcano } from './world/volcano.js';
import { buildReef } from './world/reef.js';
import { buildSealife } from './world/sealife.js';
import { buildLionfish } from './world/lionfish.js';
import { buildOctopus } from './world/octopus.js';
import { buildSquid } from './world/squid.js';
import { buildLobsters } from './world/lobster.js';
import { buildKraits } from './world/kraits.js';
import { buildSeaCucumbers } from './world/seacucumber.js';
import { buildSeaCrabs } from './world/seacrabs.js';
import { buildGardenEels } from './world/gardeneels.js';
import { buildUnderwater } from './world/underwater.js';
import { buildSculptures } from './world/sculptures.js';
import { Player, SWIM_MAX } from './player.js';
import { makeAudit } from './debug/audit.js';
import { buildTouchUI } from './touchui.js';
import { buildSleep } from './sleep.js';
import { buildPostcard } from './postcard.js';
import { buildJournal } from './journal/journal.js';
import { OceanAudio } from './audio.js';

const canvas = document.getElementById('scene');
const overlay = document.getElementById('overlay');
const enterBtn = document.getElementById('enter');
const muteBtn = document.getElementById('mute');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.66;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// The 4096² map re-renders only when something it shows can have changed —
// the follow point moved, the light swung a visible amount, a caster that
// moves actually moved — instead of unconditionally every frame. stepFrame
// raises needsUpdate through shadowSceneMoved() below.
renderer.shadowMap.autoUpdate = false;

const scene = new THREE.Scene();
// far plane 35km: the ocean's far ring ends at 30km and the fog is opaque
// long before that — the old 42km bought nothing but depth precision loss
const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.08, 35000);

const audio = new OceanAudio();

// ---- world ----
// Static pieces live for the whole session; everything whose shape depends
// on the island seed lives in `world` and can be regrown live.
const sky = buildSky(scene, renderer, camera);

const footprints = buildFootprints();
scene.add(footprints.mesh);

const player = new Player(camera, canvas);
player.onStep = footprints.stamp;
player.onSplash = (k) => audio.splash(k);

// Sandcastles are the player's, not the island's: like footprints they live
// for the whole session and are simply cleared when the island is regrown.
const sandcastles = buildSandcastles(player);
scene.add(sandcastles.group);

// sleeping in the hammock: the fade to black and the clock jump behind it
const sleepFx = buildSleep(sky, warpClock);

let world = null;

// the surge beaches must sit on sandy coast, never against a sea cliff —
// zone 0 takes the widest sandy gap (the spawn beach), zone 1 another
function pickZoneAz(r, i, width, prevAz) {
  if (i === 0) {
    const g = primaryGap();
    const room = Math.max(g.half - width - 0.1, 0.05);
    return g.center + (r() - 0.5) * 2 * Math.min(room, 0.6);
  }
  return beachAz(r, { avoid: [prevAz], sep: 1.6, margin: width * 0.6 });
}

// The build is one ordered list of phases shared by two callers: the async
// boot walks it a phase at a time, yielding to the compositor between phases
// so the title screen can paint its progress line, while tooling
// (__beach.reseed, auditMany) drains the same list in one synchronous breath.
// Phase order is load-bearing — several builders read what an earlier one
// grew — and inside each phase every seeded stream draws exactly as before,
// so both callers grow the same island bit for bit.
function worldPhases(w) {
  return [
    { label: 'shaping the coast', weight: 0.05, run() {
      reseedIsland();          // coast sectors + peaks first…
      reseedSwash(pickZoneAz); // …so the surge beaches can pick sandy shores
      reseedMoon();            // and this island's night of the month
      player.respawn();
    } },
    { label: 'sounding the sea floor', weight: 0.42,
      gen: () => bakeMapsGen(1024), done(maps) { w.maps = maps; } },
    { label: 'raising the ground', weight: 0.08, run() {
      w.terrain = buildTerrain(w.maps);
      scene.add(w.terrain);
      // the cave's shell hangs the hill back over the pit the carve left, and
      // it does that with the TERRAIN's own material so the outcrop above the
      // cave and the ground around it are one continuous piece of hillside —
      // hence: after the terrain, and holding on to its material
      w.cave = buildCave(w.terrain.children[0].material, audio);
      scene.add(w.cave.group);
    } },
    { label: 'filling the sea', weight: 0.05, run() {
      w.ocean = buildOcean(w.maps.heightTex);
      scene.add(w.ocean.group);
      sky.attachWater(w.ocean.material);
      w.pond = buildPond();
      scene.add(w.pond.group);
      sky.attachPond(w.pond.material);
      w.horizon = buildHorizon();
      scene.add(w.horizon.group);
    } },
    { label: 'growing the forest', weight: 0.16, run() {
      w.palms = buildPalms();
      scene.add(w.palms.group);
      w.fig = buildFig();
      scene.add(w.fig.group);
      // her rope swing is rideable: the rig hangs off the fig, the ride is here
      w.swing = rideSwing(w.fig.swing, player, camera);
      w.forest = buildForest(); // after the fig: it clears her glade
      scene.add(w.forest.group);
      w.scatterG = buildScatter();
      scene.add(w.scatterG);
      // the screw pines take the back of the beaches once the palms, the
      // wreck and the boulders have their ground, and keep clear of them all
      w.pandanus = buildPandanus(w.palms.trees);
      scene.add(w.pandanus.group);
    } },
    { label: 'kindling the fires', weight: 0.03, run() {
      // after scatter and the palms: one fire camps beside the cairn, the
      // other on the beach, and it wants to know where the trunks are
      w.campfire = buildCampfire(w.palms.trees, player);
      scene.add(w.campfire.group);
      // the cave's hearth is a fire too once somebody carries a brand in
      audio.attachFires(w.cave.hearth ? [...w.campfire.fires, w.cave.hearth] : w.campfire.fires);
      w.fireflies = buildFireflies(player);
      scene.add(w.fireflies.group);
      w.butterflies = buildButterflies(player);
      scene.add(w.butterflies.group);
      w.bats = buildBats(player, audio, sky);
      scene.add(w.bats.group);
    } },
    { label: 'settling the animals', weight: 0.08, run() {
      w.coconuts = buildCoconuts(player, w.palms.trees, audio);
      scene.add(w.coconuts.group);
      w.bottles = buildBottles(player);
      scene.add(w.bottles.group);
      w.hammock = buildHammock(player, w.palms.trees, camera, () => sleepFx.sleep());
      scene.add(w.hammock.group);
      w.crabs = buildCrabs(player, footprints);
      scene.add(w.crabs.group);
      // the robber crab dens in the forest, but it wants the fallen nuts
      w.coconutCrab = buildCoconutCrabs(player, w.coconuts, w.forest);
      scene.add(w.coconutCrab.group);
      w.parrots = buildParrots(player, audio, w.forest);
      scene.add(w.parrots.group);
      // the flying fox camp hangs in a big almond, clear of the parrots' kapoks
      w.flyingfoxes = buildFlyingFoxes(player, audio, sky, w.forest, w.parrots.center);
      scene.add(w.flyingfoxes.group);
      w.gecko = buildGeckos(player); // after scatter: it lives on a boulder
      scene.add(w.gecko.group);
      // the monitor dens where the trees meet a sandy shore, and it wants to
      // know where the trunks, the beach camp and the robber crab are
      w.monitor = buildMonitor(player, w.forest, w.campfire.fires, w.coconutCrab.den,
        w.terrain.children[0].material); // its spoil fan wears the ground's own skin
      scene.add(w.monitor.group);
      w.frogs = buildFrogs(player, audio); // the pond was dug in phase one
      scene.add(w.frogs.group);
      // the ground boa dens on the same pond's bank, where the frogs are: it
      // reads their perches (to keep clear) and their chorus (to hunt by)
      w.groundboa = buildGroundBoa(player, w.frogs, audio);
      scene.add(w.groundboa.group);
      w.hermits = buildHermits(player, footprints);
      scene.add(w.hermits.group);
      // the ringed python dens in a husk pile under the palms: it wants the
      // grove, the fallen nuts, and to keep clear of the camp, the hammock
      // and the robber crab
      w.python = buildRingedPython(player, w.palms, w.coconuts, sky, {
        fires: w.campfire.fires, hammock: w.hammock, crabDen: w.coconutCrab.den, forest: w.forest,
      });
      scene.add(w.python.group);
    } },
    { label: 'seeding the reef', weight: 0.09, run() {
      w.fish = buildFish(player);
      scene.add(w.fish.group);
      w.flyingfish = buildFlyingFish(player, audio);
      scene.add(w.flyingfish.group);
      w.reef = buildReef();
      scene.add(w.reef.group);
      w.sealife = buildSealife(player, w.reef);
      scene.add(w.sealife.group);
      // the garden eels stand in colonies on the open sand lanes between the
      // gardens, sited off the reef's cluster data on their own stream
      w.gardeneels = buildGardenEels(player, w.reef);
      scene.add(w.gardeneels.group);
      // the drowned stones on the deep floor, sited clear of the deep garden;
      // the sand drifted against their feet wears the terrain's own material
      w.sculptures = buildSculptures(w.reef, w.terrain.children[0].material);
      scene.add(w.sculptures.group);
      // the cleaning station: one bommie on the drop-off's upper wall with
      // its pair of cleaner wrasse, sited off its own stream and clear of
      // the gardens, the deep garden, the stones and the eel colonies
      w.station = buildStation(w.reef, w.sculptures.site, w.gardeneels.colonies);
      scene.add(w.station.group);
      // the octopuses den off the reef's cluster data, each on its own seed
      // stream: two to four of them, marching down the garden size order
      // behind the moray's (the biggest garden stays the eel's). The first
      // keeps the classic 'octopus' stream, so old islands keep their old
      // resident in its old den.
      {
        const oCount = mulberry32(subSeed('octopusCount'));
        const nOct = 2 + Math.floor(oCount() * 3);
        const oList = [];
        const oGroup = new THREE.Group();
        oGroup.name = 'octopuses';
        for (let i = 0; i < nOct; i++) {
          const oc = buildOctopus(player, w.reef, i ? String(i) : '', 1 + i);
          oGroup.add(oc.group);
          oList.push(oc);
        }
        w.octopus = {
          group: oGroup, list: oList,
          update(t, dt) { for (const oc of oList) oc.update(t, dt); },
          addObstacles(obs) { for (const oc of oList) oc.addObstacles(obs); },
          // the first animal still answers the single-octopus debug surface
          den: oList[0].den, stations: oList[0].stations, rig: oList[0].rig,
          ink: oList[0].ink, state: oList[0].state, matchK: oList[0].matchK,
          pos: oList[0].pos, force: oList[0].force,
        };
      }
      scene.add(w.octopus.group);
      // the lobsters den against the same gardens, off their own seed stream
      w.lobsters = buildLobsters(player, w.reef);
      scene.add(w.lobsters.group);
      // the octopus's escape jets must round the lobsters' ledges too
      w.octopus.addObstacles(w.lobsters.dens);
      // the lionfish hang under table corals on the gardens' skirts, off
      // their own stream and clear of every den dug above; their tables are
      // furniture the octopus's jets must round as well
      w.lionfish = buildLionfish(player, w.reef, [
        ...(w.reef.eelDens || []).map((d) => ({ x: d.x, z: d.z, r: 3.5 })),
        ...w.lobsters.dens.map((d) => ({ x: d.x, z: d.z, r: 2.5 })),
        ...w.octopus.list.map((oc) => ({ x: oc.den.x, z: oc.den.z, r: 2.5 })),
      ]);
      scene.add(w.lionfish.group);
      w.octopus.addObstacles(w.lionfish.dens, 1.6);
      // the banded sea kraits crevice in the gardens too, off their own
      // stream and clear of every den above; their stones are more furniture
      // for the octopus's jets, and they read the shore boulders, the cay
      // and the beaches for their haul-outs
      w.kraits = buildKraits(player, w.reef, footprints, sky, [
        ...(w.reef.eelDens || []).map((d) => ({ x: d.x, z: d.z, r: 3.5 })),
        ...w.lobsters.dens.map((d) => ({ x: d.x, z: d.z, r: 2.5 })),
        ...w.octopus.list.map((oc) => ({ x: oc.den.x, z: oc.den.z, r: 2.5 })),
        ...w.lionfish.dens.map((d) => ({ x: d.x, z: d.z, r: 1.6 })),
      ]);
      scene.add(w.kraits.group);
      w.octopus.addObstacles(w.kraits.dens, 1.1);
      // the sea cucumbers graze the meadows and the sand between the gardens
      w.cucumbers = buildSeaCucumbers(player, w.reef);
      scene.add(w.cucumbers.group);
      // and the reef crabs work the gardens' sandy aprons, plus the deep one
      w.seacrabs = buildSeaCrabs(player, w.reef);
      scene.add(w.seacrabs.group);
      // and a line of bigfin reef squid hangs under the surface over one of
      // the gardens, off its own stream
      w.squid = buildSquid(player, w.reef);
      scene.add(w.squid.group);
      // the pod works the deep water past the reef, on the sun's own bearing
      w.dolphins = buildDolphins(player, sky, audio);
      scene.add(w.dolphins.group);
      // and the whale shark cruises the drop-off past all of it, once or
      // twice a lunation, on its own seeded calendar and its own stream
      w.whaleshark = buildWhaleShark(player, sky);
      scene.add(w.whaleshark.group);
      // and the scalloped hammerheads circle the foot of the drop-off just
      // inside the swim fence, most days from first light to dusk, on their
      // own seeded calendar and stream (the loop keeps clear of the deep
      // garden, the drowned stones and the cleaning station)
      w.hammerheads = buildHammerheads(player, sky, [w.reef.deep, w.sculptures.site, w.station.site]);
      scene.add(w.hammerheads.group);
      // and the dugong grazes the biggest seagrass meadow most days, on its
      // own seeded calendar and stream, snorting at the surface between
      // mouthfuls (it reads the meadows the reef already drew)
      w.dugong = buildDugong(player, sky, audio, w.reef);
      scene.add(w.dugong.group);
      // and a leatherback comes in from past the fence a few times a
      // lunation to eat the moon jellies, on its own seeded calendar and
      // stream (it reads the drifts sealife.js already placed)
      w.leatherback = buildLeatherback(player, sky, audio, w.sealife, w.reef);
      scene.add(w.leatherback.group);
      // and the reef mantas come in to the cleaning station most days, on
      // their own seeded calendar and stream, each wearing its own belly
      w.manta = buildMantas(player, sky, w.station);
      scene.add(w.manta.group);
    } },
    { label: 'waking the birds', weight: 0.03, run() {
      w.birds = buildBirds(player, audio);
      scene.add(w.birds.group);
      // the reef heron works the wet sand off its own stream; it wades toward
      // the silverside schools, so it wants to know where they are
      w.heron = buildHeron(player, audio, w.fish);
      scene.add(w.heron.group);
      // the nests the turtles leave behind, and the boils they become. Built
      // before the turtles: each one hands her finished pit straight to it.
      w.hatchlings = buildHatchlings(footprints, w.birds, sky);
      scene.add(w.hatchlings.group);
      // the seed decides how many turtles call this island home
      const tr = mulberry32(subSeed('turtleCount'));
      const n = 1 + (tr() < 0.35 ? 1 : 0);
      const list = [];
      const g = new THREE.Group();
      g.name = 'turtles';
      for (let i = 0; i < n; i++) {
        const tu = buildTurtle(player, footprints, w.hatchlings, i ? String(i) : '');
        g.add(tu.group);
        list.push(tu);
      }
      w.turtles = {
        group: g, list,
        update(t, dt) { for (const tu of list) tu.update(t, dt); },
      };
      scene.add(w.turtles.group);
    } },
    { label: 'tuning the tide', weight: 0.01, run() {
      audio.attachWorld(player, w.palms.trees.map((t) => t.crown));
      // the surf layers pan to the surge beaches, which just moved
      audio.refreshZones();
      applyAnisotropy(renderer);
    } },
  ];
}

// Nothing in these groups ever moves after build (vegetation sway and waves
// live in vertex shaders), yet every frame walked them re-composing local
// matrices. Compose once, then freeze — ~500 objects out of the per-frame
// scene-graph walk. Animated groups (animals, clams, the fig's swing rig,
// horizon plumes) are deliberately absent from this list.
function freezeStatic(w) {
  const freeze = (root) => {
    if (!root) return;
    root.updateMatrixWorld(true);
    root.traverse((o) => { o.matrixAutoUpdate = false; });
  };
  freeze(w.terrain);
  freeze(w.forest.group);
  freeze(w.scatterG);
  freeze(w.palms.group);
  freeze(w.pandanus.group);
  freeze(w.pond.group);
  // the cave's rock: shell, floor skin, dripstone, traces. Its LIFE (crickets,
  // the crab, the olm, the worms, the drips) is deliberately not in here.
  for (const o of w.cave.group.children) {
    if (o.isMesh && !o.name.startsWith('caveCr') && o.name !== 'caveOlm') {
      o.updateMatrixWorld(true);
      o.matrixAutoUpdate = false;
    }
  }
  freeze(w.ocean.group);
  freeze(w.sculptures.group); // the drowned stones never move
  // the reef's instanced gardens are write-once; the clam groups beside
  // them keep their lids animating, so only the instanced meshes freeze
  for (const o of w.reef.group.children) {
    if (o.isInstancedMesh) { o.updateMatrixWorld(true); o.matrixAutoUpdate = false; }
  }
}

function finishWorld(w, t0) {
  freezeStatic(w);
  w.buildMs = Math.round(performance.now() - t0);
  console.info(`[cove] island #${getSeed()} grown in ${w.buildMs}ms`);
  return w;
}

function buildWorldNow() {
  const t0 = performance.now();
  const w = {};
  for (const ph of worldPhases(w)) {
    if (ph.gen) {
      const g = ph.gen();
      let r = g.next();
      while (!r.done) r = g.next();
      ph.done(r.value);
    } else {
      ph.run();
    }
  }
  return finishWorld(w, t0);
}

// One paint's worth of air: resolve after the next frame has painted. A
// hidden tab has no paints, a parked rAF, and timers clamped to a crawl, so
// there it resolves on the microtask queue instead — the build drains at
// synchronous speed with nobody watching, and starts breathing the moment
// the tab is shown (the 100ms timer catches a tab hidden mid-wait).
const yieldPaint = () => new Promise((resolve) => {
  if (document.hidden) { resolve(); return; }
  let settled = false;
  const fin = () => { if (!settled) { settled = true; resolve(); } };
  requestAnimationFrame(() => setTimeout(fin, 0));
  setTimeout(fin, 100);
});

async function buildWorldAsync(onProgress) {
  const t0 = performance.now();
  const w = {};
  let base = 0;
  for (const ph of worldPhases(w)) {
    onProgress(ph.label, base);
    await yieldPaint();
    if (ph.gen) {
      const g = ph.gen();
      let r = g.next();
      while (!r.done) {
        onProgress(ph.label, base + ph.weight * r.value);
        await yieldPaint();
        r = g.next();
      }
      ph.done(r.value);
    } else {
      ph.run();
    }
    base += ph.weight;
  }
  onProgress('', 1);
  return finishWorld(w, t0);
}

function disposeDeep(obj) {
  obj.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    // instanced meshes hang their instanceMatrix/instanceColor GL buffers off
    // the mesh, not the geometry — only the mesh's own dispose() frees them
    if (o.isInstancedMesh) o.dispose();
    // skinned meshes grow a bone matrix texture on first render, hung off the
    // skeleton rather than the material — nothing below would ever find it
    if (o.isSkinnedMesh && o.skeleton) o.skeleton.dispose();
    if (o.material) {
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        for (const k in m) {
          // shared maps (bark, husk, foam…) are painted once for the whole
          // session and handed to every asker: they outlive any one island
          if (m[k] && m[k].isTexture && !m[k].userData.shared) m[k].dispose();
        }
        if (m.uniforms) {
          for (const u of Object.values(m.uniforms)) {
            if (u.value && u.value.isTexture && !u.value.userData.shared) u.value.dispose();
          }
        }
        m.dispose();
      }
    }
  });
}

// the seed also picks the moment you arrive in: time of day (and with it
// the tide) plus the weather. The curated default island keeps its golden
// afternoon; every other seed rolls its own hour and sky.
function applySeedMood() {
  // the calendar of restless nights out on the volcano rides the same seed
  volcano.reseed(world.horizon.volcano);
  if (getSeed() === DEFAULT_SEED) {
    sky.setTod(0.60); // curated: golden afternoon, clear sky on arrival
    weather.clearNow();
    return;
  }
  sky.setTod(mulberry32(subSeed('tod'))());
  weather.reseed();
}

function disposeWorld() {
  for (const obj of [
    world.terrain, world.ocean.group, world.pond.group, world.horizon.group,
    world.palms.group, world.pandanus.group, world.fig.group, world.forest.group, world.scatterG,
    world.campfire.group,
    world.fireflies.group, world.butterflies.group, world.bats.group,
    world.cave.group,
    world.coconuts.group, world.bottles.group, world.hammock.group,
    world.crabs.group,
    world.coconutCrab.group, world.parrots.group, world.flyingfoxes.group, world.gecko.group, world.monitor.group,
    world.frogs.group, world.groundboa.group, world.python.group, world.hermits.group, world.fish.group, world.flyingfish.group,
    world.birds.group, world.heron.group, world.turtles.group, world.hatchlings.group,
    world.reef.group, world.sealife.group, world.octopus.group, world.sculptures.group,
    world.lobsters.group, world.lionfish.group, world.cucumbers.group, world.seacrabs.group,
    world.gardeneels.group, world.kraits.group,
    world.dolphins.group, world.whaleshark.group, world.hammerheads.group, world.dugong.group,
    world.squid.group, world.station.group, world.manta.group, world.leatherback.group,
  ]) {
    scene.remove(obj);
    disposeDeep(obj);
  }
  world.maps.heightTex.dispose();
  world.maps.biomeTex.dispose();
  if (world.hammock.dispose) world.hammock.dispose(); // DOM hint + listeners
  world.bottles.dispose(); // note overlay + prompt pill + key listener
  if (torch) torch.drop(); // the fire stays on the old island
  world.swing.dispose();
  if (player.resting) player.resting = false;
  footprints.clear();
  sandcastles.clear();
}

function afterRebuild() {
  applySeedMood();
  updateSeedTag();
  summitReached = false; // a new island, a new climb
  atlasUI.invalidate();
  rebuildShadowTrackers(); // fresh island, fresh set of casters that move
}

// The synchronous regrow, kept for tooling (__beach.reseed, auditMany): one
// blocking breath, exactly the old behavior.
function rebuildWorld() {
  if (world) disposeWorld();
  world = buildWorldNow();
  afterRebuild();
}

// The player-facing regrow (R / the ⟳ button): the title sheet comes back in
// its seeding dress and the island grows between paints instead of freezing
// the page. `building` parks the frame loop while the ground is half-grown.
async function rebuildWorldAsync() {
  building = true;
  player.keys.clear();
  overlay.classList.remove('hidden');
  overlay.classList.add('seeding');
  loadingEl.classList.remove('done');
  setLoad('shaping the coast', 0);
  await yieldPaint(); // let the sheet paint before the ground moves
  if (world) disposeWorld();
  world = await buildWorldAsync(setLoad);
  afterRebuild();
  building = false;
  loadingEl.classList.add('done');
  overlay.classList.add('hidden');
  overlay.classList.remove('seeding');
}

// Session-lifetime pieces that need a grown world (or the weather) to exist:
// assigned by boot() below, read lazily everywhere else.
let boat = null;
let weather = null;
let volcano = null;
let underwater = null;
let postcard = null;
let torch = null;
let building = true; // parks the frame loop until the first island is grown

const loadingEl = document.getElementById('loading');
const loadFill = document.getElementById('loadFill');
const loadPhaseEl = document.getElementById('loadPhase');
function setLoad(label, frac) {
  if (label) loadPhaseEl.textContent = label;
  loadFill.style.width = (frac * 100).toFixed(1) + '%';
}

// ---- shadow refresh policy ----
// With shadowMap.autoUpdate off, something has to say when the map is stale.
// Three things can change what it shows: the texel-snapped box follows the
// player, the light itself swings, and the casters that move (animals, nuts,
// the boat, growing sandcastles) actually move. The first two are cheap
// scalar checks; the movers are summed into one running hash over their
// roots' transforms plus the version counters of their instanced attributes,
// which their updates only bump on frames they really write. Everything
// static — the entire island — no longer costs a shadow pass while you stand
// still. A clock jump (sleep, setTod, warp) swings the light and is caught
// by the direction check without any extra wiring.
let _shadowRoots = [];      // roots of casters that walk/fly/roll (world coords)
let _shadowAnchors = [];    // instanced casters that animate in place: { attr, x, z }
let _shadowHash = NaN;
const _prevSunDir = new THREE.Vector3();
const _prevCamPos = new THREE.Vector3(Infinity, Infinity, Infinity);
const SHADOW_SWING = 0.0005; // rad; a ~20mm step at a 40m shadow, under the PCF blur
const SHADOW_REACH2 = 130 * 130; // the 110m box + margin: movers beyond it can't show

function rebuildShadowTrackers() {
  _shadowRoots = [];
  _shadowAnchors = [];
  _shadowHash = NaN; // force a refresh on the first frame after any rebuild
  // only families whose meshes actually cast — terns, crabs, hermits,
  // turtles ashore, the fallen nuts, the robber crab, the gecko, the monitor,
  // the frogs
  const roots = (g) => { if (g) for (const c of g.children) _shadowRoots.push(c); };
  roots(world.birds.group);
  roots(world.heron.group);
  roots(world.crabs.group);
  roots(world.hermits.group);
  roots(world.turtles.group);
  roots(world.coconuts.group);
  roots(world.coconutCrab.group);
  roots(world.gecko.group);
  roots(world.monitor.group);
  roots(world.frogs.group);
  // the ground boa's root is parked at its head every frame; its reeds and
  // litter ride along in the sum but never move
  roots(world.groundboa.group);
  // the ringed python's root likewise; its husk pile rides along, unmoving
  roots(world.python.group);
  // the sea kraits' roots are parked at their heads every frame: they cast
  // whenever they lie out on sunlit rock or sand (their crevice stones ride
  // along in the sum, but stones never move)
  roots(world.kraits.group);
  // the leatherback casts: its shadow on the sand under two metres of clear
  // water is half of what gives the shallows their scale
  roots(world.leatherback.group);
  // parrots animate their instance matrices in place up in the roost; the
  // version counter only ticks on frames their update really writes
  const pr = world.parrots;
  if (pr.center && pr.group) {
    pr.group.traverse((o) => {
      if (o.isInstancedMesh) _shadowAnchors.push({ attr: o.instanceMatrix, x: pr.center.x, z: pr.center.z });
    });
  }
}

function shadowSceneMoved() {
  const cx = camera.position.x, cz = camera.position.z;
  let h = 0;
  for (const o of _shadowRoots) {
    const p = o.position;
    const dx = p.x - cx, dz = p.z - cz;
    if (dx * dx + dz * dz > SHADOW_REACH2) continue; // outside the box; crossing in changes the sum
    h += p.x * 3 + p.y * 5 + p.z * 7 + o.rotation.y * 11;
  }
  for (const a of _shadowAnchors) {
    const dx = a.x - cx, dz = a.z - cz;
    if (dx * dx + dz * dz > SHADOW_REACH2) continue;
    h += a.attr.version;
  }
  const dirSwung = _prevSunDir.angleTo(uniforms.uSunDir.value) > SHADOW_SWING;
  const camMoved = _prevCamPos.distanceToSquared(camera.position) > 0.0016; // ~4cm
  const riding = world && (world.swing.riding() || player.resting);
  const moved = h !== _shadowHash || dirSwung || camMoved || riding;
  if (moved) {
    _shadowHash = h;
    _prevSunDir.copy(uniforms.uSunDir.value);
    _prevCamPos.copy(camera.position);
  }
  return moved;
}

// Every material compiles the first time it is rendered, and half the island
// starts unseen: rain, bolts, the bow, the pod, the night sky. One pass with
// everything forced visible compiles the lot behind the title screen, so the
// first storm arrives with its shaders already warm.
async function warmShaders() {
  const hidden = [];
  scene.traverse((o) => { if (o.visible === false) { hidden.push(o); o.visible = true; } });
  try {
    if (renderer.compileAsync) await renderer.compileAsync(scene, camera);
  } catch (e) {
    console.warn('[cove] shader warm-up skipped:', e);
  }
  for (const o of hidden) o.visible = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.render(scene, camera); // first shadow pass + texture uploads, off the clock
}

async function boot() {
  world = await buildWorldAsync(setLoad);

  boat = buildBoat();
  scene.add(boat.group);

  weather = buildWeather(camera, audio, sky); // sky: the bow hangs opposite the sun
  scene.add(weather.group);
  // the lightning flash light sits in the scene, not in the weather group: that
  // group blinks off when your head goes under, and a light coming and going
  // would recompile every material in the world
  scene.add(weather.flashLight);
  // the volcano's own director: which nights it goes restless, the flare
  // pulses on those nights, the rumble each one sends across the water, and
  // the ash that reddens the following dusk
  volcano = buildVolcano(sky, audio);
  applySeedMood(); // the seed picks the arrival hour + sky (and the volcano's nights)

  // the underwater feel (fog, sun shafts, motes, bubbles, boundary message)
  // lives for the whole session; it reads the live island through uniforms
  underwater = buildUnderwater(player, camera, scene, sky, audio);
  scene.add(underwater.group);
  underwater.attachWeather(weather.group);

  // the brand you can carry from a fire: one for the session, hidden until
  // taken (the warm pass below still compiles its flame with the rest)
  torch = buildTorch(player, audio, () => world);
  scene.add(torch.group);

  // P (or the camera button) composes the view into a real postcard and
  // downloads it. It only ever reads the world, so it can't disturb a seed.
  postcard = buildPostcard({
    renderer, scene, camera, player, sky, weather, getSeed,
  });

  rebuildShadowTrackers();

  setLoad('warming the light', 0.99);
  await yieldPaint();
  await warmShaders();

  building = false;
  loadingEl.classList.add('done');
  enterBtn.classList.remove('hidden');
}

// ---- UI ----
const touchUI = buildTouchUI(player);

// ---- the island chart ----
// Everything the chart draws comes off the live island: the baked maps this
// island was grown with (reused, never re-baked), the coast/trail/landmark
// data, and the seeded homes of the animals that HAVE a fixed one. The pod,
// the terns and the nesting turtle choose their spot on the night, so they
// are not on it.
function surveyThisIsland() {
  return surveyIsland({
    maps: world.maps, // the maps this island was grown with, never re-baked
    live: {
      fires: world.campfire.fires.map((f) => ({ where: f.where, x: f.pos.x, z: f.pos.z })),
      reefs: world.reef.clusters,
      deepReef: world.reef.deep,
      station: world.station ? world.station.site : null,
      stones: world.sculptures.site,
      cave: world.cave.info,
      crabDen: world.coconutCrab.den,
      geckoRock: world.gecko.rock,
      boaDen: world.groundboa.den,
      pythonDen: world.python.den,
      monitorDen: world.monitor.den,
      parrotRoost: world.parrots.center,
      foxCamp: world.flyingfoxes.camp,
    },
  });
}
// The "you are here" rule: a chart is a survey, and a survey is taken from
// the high ground. Stand on the summit once and the chart starts marking
// where you are; until then it is a map of the island, not of you. A new
// island is a new survey, so the fix is lost with it.
let summitReached = false;
function checkSummit() {
  if (summitReached || !player.enabled) return;
  // the summit is fixed for the life of an island; asking every frame
  // allocated a fresh answer each time
  const s = world._summit || (world._summit = summitPos());
  if (Math.hypot(player.pos.x - s.x, player.pos.z - s.z) < 14 && player.pos.y > s.h - 2.5) {
    summitReached = true;
  }
}

const atlasUI = buildAtlas(player, {
  seed: getSeed,
  survey: surveyThisIsland,
  here: () => (summitReached ? { x: player.pos.x, z: player.pos.z, yaw: player.yaw } : null),
  onTouchUI: () => touchUI.active,
});

const chartBtn = document.getElementById('chart');
function openAtlas() {
  // eyes shut in the hammock, a note already open, or up on the rope: not now
  if (building || sleepFx.sleeping() || world.bottles.noteOpen || !player.enabled) return;
  chartBtn.blur(); // else the next Space (jump) re-clicks it
  atlasUI.open();
}
chartBtn.addEventListener('click', () => (atlasUI.isOpen() ? atlasUI.close() : openAtlas()));

// ---- the field journal ----
// J (or the book button) opens the notebook of every animal you have met.
// The spotter behind it reads the live brains each tick (journal.update in
// stepFrame) and never draws a seeded rand(); the record lives in
// localStorage and follows you from island to island.
const journalBtn = document.getElementById('journal');
const journal = buildJournal({
  renderer, camera, player, sky, getSeed,
  weather: () => weather,
  world: () => world,
  onTouchUI: () => touchUI.active,
  button: journalBtn,
  // eyes shut in the hammock, a note open, the chart or the guide up, or the
  // title screen still down: not now (the same tests the chart makes)
  blocked: () => building || sleepFx.sleeping() || (world && world.bottles.noteOpen)
    || guideOpen || atlasUI.isOpen() || !player.enabled,
});
journalBtn.addEventListener('click', () => journal.toggle());

// the postcard rig itself is built in boot(), once the weather exists
const postcardBtn = document.getElementById('postcard');
function takePostcard() {
  // eyes shut in the hammock, or something folded over the view (the chart,
  // a note, the title screen itself): there is nothing out there to send
  // anybody. !player.enabled is the same test the chart button makes.
  if (building || sleepFx.sleeping() || !player.enabled) return null;
  postcardBtn.blur(); // else the next Space (jump) re-clicks it
  return postcard.shoot();
}
postcardBtn.addEventListener('click', takePostcard);

const seedTag = document.getElementById('seedTag');
const regenBtn = document.getElementById('regen');
function updateSeedTag() {
  seedTag.textContent = 'island #' + getSeed();
}
updateSeedTag();

// ⟳ / R rolls a fresh island and pins it in ?seed= (shareable, survives F5).
// It lives in the world, not on the title screen, so it only appears once
// you've walked out onto the beach
function regenerateIsland() {
  // eyes shut, or an island already mid-grow: no rerolling now
  if (building || sleepFx.sleeping()) return;
  regenBtn.blur(); // drop focus, or the next Space (jump) re-triggers the button
  regenBtn.classList.remove('spun');
  void regenBtn.offsetWidth; // restart the glyph spin
  regenBtn.classList.add('spun');
  setSeed(randomSeed());
  writeSeedParam(getSeed());
  rebuildWorldAsync();
}
regenBtn.addEventListener('click', regenerateIsland);

// ---- world speed ----
// One dial over the whole island. Every system on the beach is a pure
// function of the clock it is handed, so multiplying that clock at the
// source (the frame loop, below) speeds up all of it at once and in step:
// the sun and the tide, the weather, the animals, a coconut mid-fall, the
// sand drying behind your own footprints. Nothing here knows the dial
// exists — that is the point, and the reason a new system needs no wiring.
//
// Doublings, and 4x is the ceiling on purpose: the light is what sets it.
// The dusk crossfade runs 44s at 1x and 11s at 4x, which still reads as a
// fade; at 8x it is 5s, and sunset to dark is 2.7s, which reads as a cut.
// A fractional rung would also need #speedRate's min-width widened, since
// that is sized for a two-character label.
const SPEEDS = [1, 2, 4];
let speedIx = 0;
const speedBtn = document.getElementById('speed');
const speedRate = document.getElementById('speedRate');

// The button cycles and wraps; < and > step and stop at the ends, which is
// what a directional key should do (press > at 4× and you stay at 4×).
function setSpeed(ix) {
  const next = Math.min(Math.max(ix, 0), SPEEDS.length - 1);
  const x = SPEEDS[next];
  speedIx = next;
  speedRate.textContent = (Number.isInteger(x) ? x : x.toFixed(1)) + '×'; // 1.5 -> "1.5×"
  speedBtn.classList.toggle('fast', next > 0);
  speedBtn.classList.remove('bump');
  void speedBtn.offsetWidth; // restart the nudge
  speedBtn.classList.add('bump');
}

function cycleSpeed() {
  if (building) return; // mid-grow there is no clock to run faster
  speedBtn.blur(); // else the next Space (jump) re-clicks it
  setSpeed((speedIx + 1) % SPEEDS.length);
}
speedBtn.addEventListener('click', cycleSpeed);
setSpeed(0);

// The ? button (or H) opens the full controls guide. Only four bindings ride
// on the title screen; the rest live in here. While it's up it hands the
// mouse back and parks the player, the way an open message note does, so
// nothing wanders off the beach while you read.
const helpBtn = document.getElementById('help');
const guideEl = document.getElementById('guide');
const guideCloseBtn = document.getElementById('guideClose');
let guideOpen = false;
let guideWasEnabled = false; // the title screen hasn't enabled the player yet
let guideHadLock = false;

function openGuide() {
  // eyes shut in the hammock, or a note already open: not now
  if (guideOpen || building || sleepFx.sleeping() || world.bottles.noteOpen) return;
  guideOpen = true;
  guideEl.classList.add('show');
  helpBtn.blur(); // else the next Space (jump) re-clicks it
  guideHadLock = document.pointerLockElement != null;
  if (guideHadLock && document.exitPointerLock) document.exitPointerLock();
  guideWasEnabled = player.enabled;
  player.enabled = false;
  player.keys.clear(); // a key held as it opened must not keep you moving
}

function closeGuide() {
  if (!guideOpen) return;
  guideOpen = false;
  guideEl.classList.remove('show');
  guideCloseBtn.blur();
  player.keys.clear();
  player.enabled = guideWasEnabled;
  if (guideHadLock && !touchUI.active) player.requestLock();
}

helpBtn.addEventListener('click', () => openGuide());
guideCloseBtn.addEventListener('click', () => closeGuide());
// a click on the dim around the card folds it away too (a tap, on a phone)
guideEl.addEventListener('click', (e) => { if (e.target === guideEl) closeGuide(); });

function enterWorld(withTouch = false) {
  if (building) return; // the button only appears once this can't happen
  overlay.classList.add('hidden');
  regenBtn.classList.remove('hidden');
  speedBtn.classList.remove('hidden');
  chartBtn.classList.remove('hidden');
  postcardBtn.classList.remove('hidden');
  journalBtn.classList.remove('hidden');
  player.enabled = true;
  audio.start();
  // the thunder beds are ~2M samples of noise shaping: render them in a
  // quiet moment now, not on the frame the first bolt lands
  const warm = () => audio.warmThunder();
  if (window.requestIdleCallback) requestIdleCallback(warm, { timeout: 4000 });
  else setTimeout(warm, 2500);
  if (withTouch) touchUI.show();
  else player.requestLock();
}
// one enter button for everyone: if a finger has touched the page, the
// tap brings the thumb controls along (no separate mobile button)
let touchIntent = false;
window.addEventListener('touchstart', () => { touchIntent = true; }, { passive: true });
enterBtn.addEventListener('click', () => enterWorld(touchIntent));
canvas.addEventListener('click', () => {
  if (!player.enabled || touchUI.active) return;
  if (document.pointerLockElement !== canvas) player.requestLock();
});
// anyone who starts touching the world gets the joystick automatically
canvas.addEventListener('touchstart', () => {
  if (player.enabled && !touchUI.active) touchUI.show();
}, { passive: true });
window.addEventListener('keydown', (e) => {
  // tab is the map's key, never the browser's focus ring — including
  // while the guide or the map itself is up
  if (e.code === 'Tab') e.preventDefault();
  if (building) return; // mid-grow, no key reaches a half-built island
  if (guideOpen) {
    // reading the guide: no key reaches the island (auto-repeat included,
    // so a key held down through the whole read still moves nothing)
    player.keys.clear();
    if (e.code === 'KeyH' || e.code === 'Escape') closeGuide();
    return;
  }
  // the map is unfolded: it owns the keyboard until it folds away again
  if (atlasUI.isOpen()) {
    player.keys.clear();
    if (e.code === 'Tab' || e.code === 'Escape') atlasUI.close();
    return;
  }
  // the journal is open: arrows turn its pages, esc or J shuts it, and
  // nothing reaches the island
  if (journal.isOpen()) {
    player.keys.clear();
    journal.key(e);
    return;
  }
  if (e.repeat) return; // holding a key is one press, not a stream of them
  if ((e.code === 'Enter' || e.code === 'NumpadEnter')
    && !player.enabled && !overlay.classList.contains('hidden')) {
    // the title screen's button, from the keyboard: Enter walks the beach.
    // Only there: once you're in (or the overlay is back in its seeding
    // dress, where `building` already ate the key) this can never re-fire.
    enterWorld(touchIntent);
  } else if (e.code === 'Tab') {
    openAtlas();
  } else if (e.code === 'KeyJ') {
    journal.open();
  } else if (e.code === 'KeyH') {
    openGuide();
  } else if (e.code === 'KeyM') {
    audio.setMuted(!audio.muted);
    muteBtn.classList.toggle('muted', audio.muted);
  } else if (e.code === 'KeyR' && player.enabled) {
    regenerateIsland();
  } else if ((e.code === 'Comma' || e.key === '<') && player.enabled) {
    // shift is optional: the key in that spot is the binding, shifted or not
    setSpeed(speedIx - 1);
  } else if ((e.code === 'Period' || e.key === '>') && player.enabled) {
    setSpeed(speedIx + 1);
  } else if (e.code === 'KeyP') {
    takePostcard();
  } else if (e.code === 'KeyE') {
    // whichever you're standing at: a stranded bottle outranks the hammock
    // (you can only be next to both for a step or two), then the swing
    if (!world.bottles.tryInteract()
      && !(world.hammock.tryToggle && world.hammock.tryToggle())
      && !(world.swing.tryToggle && world.swing.tryToggle())) {
      torch.tryInteract(); // last: a brand from whichever fire you stand at
    }
  }
  // B is a hold, not a press: sandcastle.js reads player.keys each frame
});
muteBtn.addEventListener('click', () => {
  muteBtn.blur(); // else Space (jump) re-clicks it
  audio.setMuted(!audio.muted);
  muteBtn.classList.toggle('muted', audio.muted);
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---- frame loop ----
const clock = new THREE.Clock();
let t = 0;      // the world's clock — the speed dial multiplies how fast it runs
let tAudio = 0; // ...and the ear's, which never does (see audio.update below)
let fpsEMA = 60;
// The biggest tick any system ever sees. It is a property of the
// integrators, not of the frame rate: player collision, falling coconuts and
// the swash all step explicitly, and a 0.2s tick walks straight through a
// hillside. The dial buys more ticks per frame, never bigger ones.
const MAX_STEP = 0.05;

// jump the world clock forward (waves, drying sand, footprint age; the sky
// and with it the tide, unless told to leave the hour where it is)
function warpClock(s, skyToo = true) {
  t += s;
  if (skyToo) sky.warp(s);
}

// One tick of the whole world. The rAF loop calls it, and tooling can drive
// it synthetically (__beach.step) while the pane is hidden and rAF is parked.
// `real` is the wall-clock share of the tick: the same as dt at 1x, a
// quarter of it at 4x. Only the mix cares about the difference.
function stepFrame(dt, render = true, real = dt) {
  if (building) return; // the island is still growing: nothing to tick yet
  t += dt;
  tAudio += real;

  uniforms.uTime.value = t;
  player.update(dt);
  checkSummit(); // has the chart earned its fix yet?
  touchUI.setSwimming(player.swimming);
  touchUI.setSwinging(world.swing.riding());
  world.forest.update(player);
  world.birds.update(t, dt);
  volcano.update(dt, t); // writes uVent + uAsh for the sky and the horizon
  sky.update(dt, t);
  underwater.update(t, dt); // after sky: it overrides the fog when submerged
  world.reef.update(t, dt, player);
  world.sculptures.update(t, dt, player); // its own submerged cull, like the reef's
  world.sealife.update(t, dt);
  world.octopus.update(t, dt);
  world.lobsters.update(t, dt);
  world.lionfish.update(t, dt);
  world.kraits.update(t, dt); // after the sky: the haul-out appetite reads the hour
  world.cucumbers.update(t, dt);
  world.seacrabs.update(t, dt);
  world.gardeneels.update(t, dt);
  world.squid.update(t, dt);
  world.crabs.update(t, dt);
  world.hermits.update(t, dt);
  world.campfire.update(t, dt);
  world.fireflies.update(t, dt);
  world.butterflies.update(t, dt);
  world.bats.update(t, dt);
  world.flyingfoxes.update(t, dt); // after the sky: the camp reads the hour
  world.cave.update(t, dt, player, camera);
  torch.update(t, dt); // after the cave: it writes the brand's light onto its rock
  world.coconuts.update(t, dt);
  world.bottles.update(t, dt);
  world.coconutCrab.update(t, dt); // after the nuts: it turns one where it lies
  world.parrots.update(t, dt);
  world.gecko.update(t, dt);
  world.monitor.update(t, dt);
  world.frogs.update(t, dt);
  world.groundboa.update(t, dt); // after the frogs: it reads who is calling
  world.python.update(t, dt); // after the nuts: it goes to where they lie
  world.hammock.update(t, dt);
  world.swing.update(t, dt);
  sandcastles.update(t, dt);
  world.horizon.update(t);
  boat.update(t);
  world.dolphins.update(t, dt); // after the sky: the pod reads the sun's hour
  world.whaleshark.update(t, dt); // after the sky too: its calendar reads the day clock
  world.hammerheads.update(t, dt); // likewise: in at first light, gone at dusk
  world.dugong.update(t, dt); // likewise: most days, at its seeded hour
  world.leatherback.update(t, dt); // after sealife: it hunts the drift it just moved
  world.manta.update(t, dt); // likewise; it hands the station its skin to clean
  world.station.update(t, dt, player); // after the mantas: the cleaners read their clients
  world.fish.update(t, dt);
  world.heron.update(t, dt); // after the fish: it reads where the schools are
  world.flyingfish.update(t, dt);
  world.turtles.update(t, dt);
  world.hatchlings.update(t, dt); // after the turtles: a pit closed this tick counts
  journal.update(dt); // after every brain: it reads where they all ended up
  weather.update(t, dt);
  // The mix keeps real seconds. Its control writes are throttled to ~12Hz
  // and its beds are LFOs, and both belong to the ear rather than to the
  // island: on the world clock at 4x they would just quadruple the
  // automation traffic and set the campfire roaring. The one-shots are
  // fired by the world (a nut landing, a splash), so a fast island does
  // still sound like one.
  audio.update(tAudio);

  if (!render) return;
  if (shadowSceneMoved()) renderer.shadowMap.needsUpdate = true;
  renderer.render(scene, camera);

  // one-shot frame grab for tooling/screenshots (__beach.snap())
  if (window.__snapReq) {
    window.__snapReq = false;
    const c2 = document.createElement('canvas');
    c2.width = renderer.domElement.width;
    c2.height = renderer.domElement.height;
    const c2d = c2.getContext('2d');
    c2d.drawImage(renderer.domElement, 0, 0);
    // the chart lives in the DOM, not the GL canvas — paste it back on so a
    // snap taken with the atlas up shows the atlas
    atlasUI.composite(c2d, c2.width, c2.height);
    window.__cap = c2.toDataURL('image/jpeg', 0.86);
  }
}

renderer.setAnimationLoop(() => {
  const real = Math.min(clock.getDelta(), MAX_STEP);
  // measured on real frames, so the dial can't flatter it
  fpsEMA = fpsEMA * 0.97 + (real > 0 ? 1 / real : 60) * 0.03;
  // The dial's whole implementation: spend real * speed seconds of world
  // time this frame, walked in steps no bigger than one ordinary frame's,
  // and render only the last of them.
  const span = real * SPEEDS[speedIx];
  const n = Math.max(1, Math.ceil(span / MAX_STEP));
  for (let i = 0; i < n; i++) stepFrame(span / n, i === n - 1, real / n);
});

// ---- debug hooks (used for automated screenshots; harmless in production) ----
const yawToward = (fx, fz, tx, tz) => Math.atan2(-(tx - fx), -(tz - fz));

// Stations are derived from the live island (summit, cliffs, spawn beach),
// so they stay valid for any seed at any scale.
function viewStations() {
  const s = summitPos();
  const g = primaryGap();
  const R = shoreRange().max;
  const gx = Math.cos(g.center), gz = Math.sin(g.center);
  const spawnR = shoreRadius(g.center);
  // the cliffiest bearing on the coast, for a lookout over the sea
  let cliffAz = 0, cliffBest = -1;
  for (let i = 0; i < 96; i++) {
    const a = (i / 96) * Math.PI * 2;
    const c = coastInfo(a);
    if (c.cliffK > cliffBest) { cliffBest = c.cliffK; cliffAz = a; }
  }
  const cInfo = coastInfo(cliffAz);
  const cr = shoreRadius(cliffAz) - (cInfo.riseW + 10);
  const cx = Math.cos(cliffAz) * cr, cz = Math.sin(cliffAz) * cr;
  const sx = Math.cos(cliffAz) * (cr + 60), sz = Math.sin(cliffAz) * (cr + 60);
  return {
    overview: {
      pos: [R * 0.78, s.h + 130, R * 0.78],
      yaw: yawToward(R * 0.78, R * 0.78, 0, 0), pitch: -0.5,
    },
    beach: null, // spawn
    waterline: {
      pos: [gx * (spawnR - 2), 1.8, gz * (spawnR - 2)],
      yaw: yawToward(gx * (spawnR - 2), gz * (spawnR - 2), gx * (spawnR + 30), gz * (spawnR + 30)),
      pitch: -0.15,
    },
    summit: {
      pos: [s.x, s.h + 1.7, s.z],
      yaw: yawToward(s.x, s.z, gx * spawnR, gz * spawnR), pitch: -0.14,
    },
    clifftop: {
      pos: [cx, islandHeight(cx, cz) + 1.7, cz],
      yaw: yawToward(cx, cz, sx, sz), pitch: -0.12,
    },
    trailhead: {
      pos: [gx * (spawnR - 12), islandHeight(gx * (spawnR - 12), gz * (spawnR - 12)) + 1.7, gz * (spawnR - 12)],
      yaw: yawToward(gx * (spawnR - 12), gz * (spawnR - 12), s.x, s.z), pitch: 0.08,
    },
  };
}
window.__beach = {
  scene, renderer, camera, player, uniforms, audio, footprints, sky,
  get boat() { return boat; },
  get weather() { return weather; },
  // the volcano's restless nights: force one (and a pulse right now, whose
  // rumble is then ~15s out), settle it back down, or read the calendar
  volcano: {
    rumble: () => volcano.rumble(),
    calm: () => volcano.calm(),
    state: () => volcano.state(),
  },
  get birds() { return world.birds; },
  get heron() { return world.heron; },
  get turtles() { return world.turtles; },
  get hatchlings() { return world.hatchlings; },
  get horizon() { return world.horizon; },
  get turtle() { return world.turtles.list[0]; },
  get crabs() { return world.crabs; },
  get coconutCrab() { return world.coconutCrab; },
  get parrots() { return world.parrots; },
  get gecko() { return world.gecko; },
  get monitor() { return world.monitor; },
  get frogs() { return world.frogs; },
  // cue the whole frog chorus right now (whatever the hour or the weather)
  frogsong: () => world.frogs.chorus(),
  get groundboa() { return world.groundboa; },
  get python() { return world.python; },
  get hermits() { return world.hermits; },
  // the field journal: state(), survey(), unlock(id|'all'), reset(), open(),
  // close(), turn(n), goto(id), instant(), portrait(id)
  get journal() { return journal.debug; },
  get fish() { return world.fish; },
  get flyers() { return world.flyingfish; },
  get reef() { return world.reef; },
  get sealife() { return world.sealife; },
  get octopus() { return world.octopus; },
  get lobsters() { return world.lobsters; },
  get lionfish() { return world.lionfish; },
  get kraits() { return world.kraits; },
  get seacucumbers() { return world.cucumbers; },
  get seacrabs() { return world.seacrabs; },
  get gardeneels() { return world.gardeneels; },
  get squid() { return world.squid; },
  get dolphins() { return world.dolphins; },
  // summon the rare whale shark onto the drop-off lane right now;
  // .state() reads its calendar without summoning, .dismiss() sends it home
  whaleshark: Object.assign(() => world.whaleshark.visit(), {
    state: () => world.whaleshark.state(),
    dismiss: () => world.whaleshark.dismiss(),
  }),
  // summon the hammerhead school onto its loop at the foot of the drop-off
  // right now; .state() reads its calendar (and where the loop is) without
  // summoning, .dismiss() sends it back to the deep
  hammerheads: Object.assign(() => world.hammerheads.visit(), {
    state: () => world.hammerheads.state(),
    dismiss: () => world.hammerheads.dismiss(),
    list: () => world.hammerheads.list, // the live animals: pos, size, phi
  }),
  // summon the dugong onto the biggest seagrass meadow right now; .state()
  // reads its calendar without summoning, .dismiss() sends it back out
  dugong: Object.assign(() => world.dugong.visit(), {
    state: () => world.dugong.state(),
    dismiss: () => world.dugong.dismiss(),
    breathe: () => world.dugong.breathe(), // send it up for air now
  }),
  // summon the leatherback in from past the fence onto the jelly drift right
  // now; .state() reads its calendar (and how many jellies are left) without
  // summoning, .dismiss() sends it back out, .breathe() sends it up for air
  leatherback: Object.assign(() => world.leatherback.visit(), {
    state: () => world.leatherback.state(),
    dismiss: () => world.leatherback.dismiss(),
    breathe: () => world.leatherback.breathe(),
    center: () => world.leatherback.center(), // where it is, and its heading
    prey: () => world.leatherback.prey(),     // the jelly it is closing on
  }),
  // summon a reef manta to the cleaning station right now (manta(2) sends a
  // pair, the second queuing); .state() reads the calendar without
  // summoning, .dismiss() sends them back past the drop-off
  manta: Object.assign((n = 1) => world.manta.visit(n), {
    state: () => world.manta.state(),
    dismiss: () => world.manta.dismiss(),
  }),
  // the cleaning station: .site, .state() (the pair and its clients), .clients
  get station() { return world.station; },
  get campfire() { return world.campfire; },
  // the brand: brand() lights one in your hand from anywhere, brand(0) puts
  // it out, .state() reads heat/flame/wet/tip; hearth() lights the cave's ring
  brand: Object.assign((h = 1) => { torch.set(h); return torch.state(); }, {
    state: () => torch.state(),
    get rig() { return torch; },
  }),
  hearth: (lit = true) => {
    const h = world.cave.hearth;
    if (!h) return 'no hearth in this cave';
    if (lit) h.light();
    return { at: [+h.pos.x.toFixed(1), +h.pos.z.toFixed(1)], k: +h.fireK().toFixed(2) };
  },
  get forest() { return world.forest; },
  get pandanus() { return world.pandanus; },
  get fireflies() { return world.fireflies; },
  get butterflies() { return world.butterflies; },
  get batColony() { return world.bats; },
  // force the bat colony's roost-burst right now (whatever the hour)
  bats: () => world.bats.burst(),
  get flyingfoxes() { return world.flyingfoxes; },
  // stream the flying fox camp out to feed right now (whatever the hour)
  foxes: () => world.flyingfoxes.burst(),
  get coconuts() { return world.coconuts; },
  get bottles() { return world.bottles; },
  get hammock() { return world.hammock; },
  get ropeSwing() { return world.swing; }, // the live ride (swing() boards it)
  sandcastles,
  // build a sandcastle just in front of you (castle(0.4) for a half-finished
  // one). Unlike holding B this ignores the dry-sand rule: dropping one in
  // the surf is exactly how you watch it erode.
  castle: (grow = 1) => sandcastles.place(grow),
  castleStates: () => sandcastles.states(),
  // can you build there? { sand, flat, dry, ok }, at the spot you're aiming
  // at unless you name one
  castleSite: (x, z) => sandcastles.site(x, z),
  seed: () => getSeed(),
  reseed(s) {
    if (building) return getSeed(); // mid-grow: come back when it's done
    setSeed(s === undefined ? randomSeed() : s);
    rebuildWorld();
    return getSeed();
  },
  fps: () => Math.round(fpsEMA),
  info: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, fps: Math.round(fpsEMA) }),
  height: islandHeight,
  rawHeight: islandHeightRaw,
  biome: (x, z) => biomeAt(x, z),
  // the cave: its shape, the void over a spot, the ground you would stand on
  // there, and a station at its mouth looking in
  cave: () => caveInfo(),
  caveRoom: (x, z) => caveRoom(x, z),
  stand: (x, z, y) => standHeight(x, z, y),
  caveFits: (x, z, y) => caveFits(x, z, y),
  caveCeil: (x, z, y) => caveCeil(x, z, y),
  caveInside: () => world.cave.insideness(),
  coast: (az) => coastInfo(az),
  peaks: () => peaks(),
  summit: () => summitPos(),
  trail: () => trailInfo(),
  trailAt: (x, z) => trailQuery(x, z),
  gap: () => primaryGap(),
  range: () => shoreRange(),
  buildMs: () => world.buildMs,
  // drive the world without rAF (hidden panes park it); renders the last tick
  step(dt = 1 / 60, n = 1) {
    for (let i = 0; i < n; i++) stepFrame(dt, i === n - 1);
    return { t: +t.toFixed(2) };
  },
  enter: enterWorld,
  // jump the world clock forward (pass false to leave the hour where it is)
  warp: warpClock,
  // the world-speed dial: speed() reports, speed(2) sets it (1, 1.5, 2, 4)
  speed(x) {
    if (arguments.length) {
      const ix = SPEEDS.indexOf(x);
      if (ix < 0) throw new Error('speed must be one of ' + SPEEDS.join(', '));
      setSpeed(ix);
    }
    return SPEEDS[speedIx];
  },
  // doze off in the hammock from anywhere: fade out, jump to midnight or
  // sunrise, fade back in
  sleep: () => sleepFx.sleep(),
  setTod(v) { sky.setTod(v); },
  getTod: () => sky.getTod(),
  tide: () => ({
    level: +uniforms.uTide.value.toFixed(3),
    rising: Math.sin(uniforms.uTideAng.value) < 0,
    amp: +TIDE.amp.toFixed(3),
    kind: TIDE.amp > (TIDE.neap + TIDE.spring) * 0.62 ? 'spring'
      : TIDE.amp < (TIDE.neap + TIDE.spring) * 0.38 ? 'neap' : 'middling',
  }),
  // Where the moon is in its month. moon() reports; moon(0) forces a new
  // moon, moon(0.5) a full one, moon(null) hands it back to the calendar.
  // The spring/neap tide re-levels in the call itself; the disc, the
  // moonlight, the night ambient and the bioluminescence catch up on the
  // next frame.
  moon(phase) {
    if (arguments.length) sky.setPhase(phase);
    const m = sky.moonInfo();
    return {
      phase: +m.phase.toFixed(3), name: m.name,
      illum: +m.illum.toFixed(3), moonlight: +m.light.toFixed(3),
      glow: +m.glow.toFixed(3), elevDeg: +m.elevDeg.toFixed(1),
      tideAmp: +TIDE.amp.toFixed(3),
      bio: +uniforms.uBio.value.toFixed(2),
      day: +sky.dayTime().toFixed(2),
      synodicDays: m.synodicDays,
      held: m.held,
    };
  },
  lagoon: () => lagoonInfo(),
  lagoons: () => lagoonsInfo(),
  cay: () => cayCenter(),
  // stand off one of the screw pines, looking at it (seaward side by default)
  strand(i = 0, dist = 7, bearing = null) {
    const list = world.pandanus.trees;
    if (!list.length) return 'no pandanus on this island';
    const t = list[((i % list.length) + list.length) % list.length];
    const b = bearing ?? Math.atan2(t.base.z, t.base.x);
    const x = t.base.x + Math.cos(b) * dist, z = t.base.z + Math.sin(b) * dist;
    this.teleport(x, z, Math.atan2(-(t.base.x - x), -(t.base.z - z)), -0.05);
    return {
      tree: i, of: list.length, at: [+t.base.x.toFixed(1), +t.base.z.toFixed(1)],
      height: +t.height.toFixed(1), heads: t.heads.length, female: t.female,
    };
  },
  // stand by one of the campfires: 'beach' or 'summit'
  campview(where = 'beach', bearing = 0.8, dist = 3.2) {
    const f = world.campfire.fire(where);
    const c = f.pos;
    const x = c.x + Math.cos(bearing) * dist, z = c.z + Math.sin(bearing) * dist;
    this.teleport(x, z, Math.atan2(-(c.x - x), -(c.z - z)), -0.18);
    return { fire: f.where, at: [+c.x.toFixed(1), +c.z.toFixed(1)], k: +f.fireK().toFixed(2) };
  },
  // stand off the coconut crab in its forest den, looking at it. It freezes
  // at 6.5 m, so the default stands you just outside that.
  crabden(bearing = 1.1, dist = 8) {
    const cc = world.coconutCrab;
    const p = cc.pos();
    const x = p.x + Math.cos(bearing) * dist, z = p.z + Math.sin(bearing) * dist;
    this.teleport(x, z, Math.atan2(-(p.x - x), -(p.z - z)), -0.16);
    return {
      at: [+p.x.toFixed(1), +p.z.toFixed(1)], state: p.state,
      denToNut: +cc.denToNut.toFixed(1),
    };
  },
  // stand under the parrots' roost and look up into the gaps between the
  // kapok crowns. flush() sends every pair across at once.
  parrotroost(look = 0.85) {
    const pr = world.parrots;
    if (!pr.center) return 'no kapok roost on this island';
    const c = pr.center;
    this.teleport(c.x, c.z, look, 0.75);
    return {
      roost: [+c.x.toFixed(1), +c.z.toFixed(1)],
      crowns: pr.roost.length, birds: pr.birds.length,
      flush: pr.flush(),
    };
  },
  // hang in the water off the ith octopus's den, looking at it. The default
  // stands you outside the 6 m it freezes at; closer and you are the threat.
  // __beach.octopus.force(...) drives the first by hand; the others answer
  // __beach.octopus.list[i].force('match'|'jet'|'ink'|'hunt').
  octopusden(bearing, dist = 7, i = 0) {
    const list = world.octopus.list || [world.octopus];
    const oc = list[i % list.length];
    const p = oc.pos();
    const b = bearing === undefined ? oc.den.heading : bearing;
    overlay.classList.add('hidden');
    player.enabled = true;
    const x = p.x + Math.cos(b) * dist, z = p.z + Math.sin(b) * dist;
    player.pos.set(x, Math.max(islandHeight(x, z) + 1.1, p.y + 0.6), z);
    player.vel.set(0, 0, 0);
    player.swimming = true;
    player.yaw = Math.atan2(-(p.x - x), -(p.z - z));
    player.pitch = -0.18;
    return {
      at: [+p.x.toFixed(1), +p.z.toFixed(1)], state: p.state,
      matchK: +oc.matchK().toFixed(2), depth: +(-oc.den.y).toFixed(1),
    };
  },
  // hang in the water off the squid line, looking along it. The default
  // keeps you outside the 3.2 m that sends it off; __beach.squid.force('jet')
  // sends it off from here, force('flicker') runs the colour display.
  squidline(bearing, dist = 5) {
    const sq = world.squid;
    if (!sq.beat) return 'no squid on this island';
    const c = sq.centre();
    const b = bearing === undefined ? Math.atan2(c.z, c.x) : bearing;
    overlay.classList.add('hidden');
    player.enabled = true;
    const x = c.x + Math.cos(b) * dist, z = c.z + Math.sin(b) * dist;
    player.pos.set(x, uniforms.uTide.value - 1.3, z);
    player.vel.set(0, 0, 0);
    player.swimming = true;
    player.yaw = Math.atan2(-(c.x - x), -(c.z - z));
    player.pitch = 0.04;
    return {
      at: [+c.x.toFixed(1), +c.z.toFixed(1)], state: sq.state(), n: sq.list.length,
      depth: +(-sq.beat.h).toFixed(1), under: sq.pos(0).under,
    };
  },
  // stand off the gecko's boulder, looking at it. The default keeps you
  // outside the 3 m it bolts at; spook() sends it round without walking up.
  geckorock(bearing = 2.4, dist = 4) {
    const gk = world.gecko;
    if (!gk.rock) return 'no boulder on this island';
    const r = gk.rock;
    const x = r.x + Math.cos(bearing) * dist, z = r.z + Math.sin(bearing) * dist;
    this.teleport(x, z, Math.atan2(-(r.x - x), -(r.z - z)), -0.3);
    return { ...gk.pos(), boulder: +r.size.toFixed(2) };
  },
  // stand off the mangrove monitor, looking at it. It freezes at 9 m and
  // bolts for its burrow at 5.5, so the default keeps you just outside the
  // freeze; .monitor.spook() sends it home, .monitor.summon() brings it out.
  monitorden(bearing = null, dist = 10) {
    const mo = world.monitor;
    const p = mo.pos();
    // from the sea side by default, so the trees are behind it
    const b = bearing === null ? mo.homeAz : bearing;
    const x = p.x + Math.cos(b) * dist, z = p.z + Math.sin(b) * dist;
    this.teleport(x, z, Math.atan2(-(p.x - x), -(p.z - z)), -0.12);
    return {
      at: [+p.x.toFixed(1), +p.z.toFixed(1)], state: p.state, hidden: p.hidden,
      burrow: [+mo.den.x.toFixed(1), +mo.den.z.toFixed(1)],
      beachM: +mo.edgeToShore.toFixed(1),
    };
  },
  // stand off one of the frogs, looking at it. The default distance keeps
  // you outside the hush radius, so a chorus keeps singing while you watch;
  // step closer yourself to see the crab-eater dive or the bullfrog puff.
  frogview(i = 0, dist = 4) {
    const fr = world.frogs;
    if (!fr.frogs.length) return 'no frogs on this island';
    const f = fr.frogs[Math.min(i, fr.frogs.length - 1)];
    const p = f.pos;
    const bearing = Math.atan2(p.x - f.pond.x, p.z - f.pond.z); // from the dry side
    const x = p.x + Math.sin(bearing) * dist, z = p.z + Math.cos(bearing) * dist;
    this.teleport(x, z, Math.atan2(-(p.x - x), -(p.z - z)), -0.28);
    return { species: f.species, state: f.state, at: [+p.x.toFixed(1), +p.z.toFixed(1)] };
  },
  // stand off the ground boa on the landward side, looking down at its coil
  // on the pond's bank. It freezes at 4.2 m and puffs at 2.1, so the default
  // keeps you just outside the freeze; walk in yourself to see it swell, or
  // __beach.groundboa.force('shift' | 'home' | 'puff' | 'hide') pushes it.
  boaview(dist = 5) {
    const gb = world.groundboa;
    if (!gb.den) return 'no pond, no ground boa';
    const p = gb.pos();
    const L = gb.pond;
    const az = Math.atan2(p.z - L.z, p.x - L.x); // from the dry side, the pond behind it
    const x = p.x + Math.cos(az) * dist, z = p.z + Math.sin(az) * dist;
    const eyeY = Math.max(standHeight(x, z, -1e4), -1) + 1.66;
    this.teleport(x, z, Math.atan2(-(p.x - x), -(p.z - z)), Math.atan2(p.y - eyeY, dist) * 0.9);
    return {
      ...p, den: [+gb.den.x.toFixed(1), +gb.den.z.toFixed(1)],
      hint: "it freezes at 4 m and puffs at 2 · groundboa.force('shift') moves it along the bank",
    };
  },
  // stand off the ringed python, looking down at its husk pile under the
  // palms (or at wherever it has got to in the night). It freezes at 3.6 m
  // and withdraws at 2, so the default keeps you just outside the freeze;
  // __beach.python.force('shift' | 'home' | 'test' | 'freeze' | 'hide') pushes it.
  pythonview(dist = 5, bearing = null) {
    const py = world.python;
    if (!py.den) return 'no palms, no python';
    const p = py.pos();
    const az = bearing === null ? -py.den.yaw + Math.PI : bearing; // from behind its facing, by default
    const x = p.x + Math.cos(az) * dist, z = p.z + Math.sin(az) * dist;
    const eyeY = Math.max(standHeight(x, z, -1e4), -1) + 1.66;
    this.teleport(x, z, Math.atan2(-(p.x - x), -(p.z - z)), Math.atan2(p.y - eyeY, dist) * 0.9);
    return {
      ...p, den: [+py.den.x.toFixed(1), +py.den.z.toFixed(1)], nutsAtDen: py.den.nuts,
      hint: "it freezes at 3.6 m and withdraws at 2 · python.force('shift') sends it out",
    };
  },
  // stand off the reef heron on the beach side, looking out at it against
  // the water. It flushes at 5.5 m, so the default keeps you just outside.
  heronview(n = 0, dist = 8) {
    const he = world.heron;
    if (!he.list.length) return 'no heron on this island';
    const h = he.list[n % he.list.length];
    const az = Math.atan2(h.pos.z, h.pos.x);
    const x = h.pos.x - Math.cos(az) * dist, z = h.pos.z - Math.sin(az) * dist;
    this.teleport(x, z, yawToward(x, z, h.pos.x, h.pos.z), -0.12);
    return {
      heron: n, at: [+h.pos.x.toFixed(1), +h.pos.z.toFixed(1)], state: h.state,
      tide: +uniforms.uTide.value.toFixed(2),
    };
  },
  // stand back from the flying fox camp, looking up into the crown
  foxview(bearing = 0.8, dist = 13) {
    const c = world.flyingfoxes.camp;
    if (!c) return 'no flying fox camp on this island';
    const x = c.x + Math.cos(bearing) * dist, z = c.z + Math.sin(bearing) * dist;
    const g = standHeight(x, z, -1e4);
    const pitch = Math.atan2(c.y - (g + 1.66), dist);
    this.teleport(x, z, yawToward(x, z, c.x, c.z), pitch);
    return {
      camp: [+c.x.toFixed(1), +c.y.toFixed(1), +c.z.toFixed(1)],
      count: world.flyingfoxes.count, trees: c.trees,
      out: world.flyingfoxes.colony.filter((b) => b.state !== 'roost').length,
    };
  },
  // sit on the fig's rope swing from wherever you are (W/S pump, space flies)
  swing() {
    overlay.classList.add('hidden');
    player.enabled = true;
    return world.swing.board();
  },
  // stand back from the big fig, looking at it
  figview(bearing = 2.2, dist = 14) {
    const f = world.fig;
    if (!f.base) return 'no fig on this island';
    const x = f.base.x + Math.cos(bearing) * dist, z = f.base.z + Math.sin(bearing) * dist;
    this.teleport(x, z, Math.atan2(-(f.base.x - x), -(f.base.z - z)), 0.05);
    return { base: [+f.base.x.toFixed(1), +f.base.z.toFixed(1)] };
  },
  // stand on the beach nearest the volcano, looking out at it
  volcanoview() {
    const v = world.horizon.volcano;
    const az = Math.atan2(v.z, v.x);
    const r = shoreRadius(az) - 4;
    const x = Math.cos(az) * r, z = Math.sin(az) * r;
    this.teleport(x, z, Math.atan2(-(v.x - x), -(v.z - z)), 0.02);
    return { volcano: [Math.round(v.x), Math.round(v.z)], h: Math.round(v.h) };
  },
  // stand on the beach the pod is working, looking out at them. With no pod
  // out there it summons one first, so this is the one call that makes the
  // golden-hour shot.
  podview() {
    const d = world.dolphins;
    if (d.center().mode === 'away') d.visit();
    const c = d.center();
    const az = Math.atan2(c.z, c.x);
    const r = shoreRadius(az) - 3;
    const x = Math.cos(az) * r, z = Math.sin(az) * r;
    this.teleport(x, z, Math.atan2(-(c.x - x), -(c.z - z)), 0.02);
    return d.state();
  },
  // Hang in the water ahead of the whale shark's track, watching it come on
  // (summons one first if the lane is empty). It will not react to you: hold
  // still and nine metres of it slides past within arm's reach.
  whalesharkview(dist = 16) {
    const ws = world.whaleshark;
    if (ws.center().mode === 'away') ws.visit();
    const c = ws.center();
    overlay.classList.add('hidden');
    player.enabled = true;
    const az = Math.atan2(c.z, c.x);
    // stand off shoreward of the lane so the fence current never drags the
    // view away mid-look, floated a little over its cruising depth
    const r = Math.max(Math.hypot(c.x, c.z) - dist, shoreRadius(az) + 30);
    const x = Math.cos(az) * r, z = Math.sin(az) * r;
    const eye = Math.max(Math.min(c.y + 2.5, uniforms.uTide.value - 0.5),
      islandHeight(x, z) + 0.6);
    player.pos.set(x, eye, z);
    player.vel.set(0, 0, 0);
    player.swimming = true;
    player.yaw = Math.atan2(x - c.x, z - c.z);
    player.pitch = Math.atan2(c.y - eye, Math.hypot(x - c.x, z - c.z));
    return ws.state();
  },
  // Hang in the water a few metres ahead of the leatherback, facing it
  // (summons one first if it is away). It will not shy off: hold still and
  // two and a half metres of flipper span slides past you on its way to the
  // next jelly.
  leatherbackview(dist = 6) {
    const lb = world.leatherback;
    if (lb.center().mode === 'away') lb.visit();
    const c = lb.center();
    overlay.classList.add('hidden');
    player.enabled = true;
    // ahead of it along its heading, a little off to the side so it passes
    // rather than noses you, eye a metre under the surface
    const x = c.x + Math.cos(c.hd) * dist - Math.sin(c.hd) * 1.5;
    const z = c.z + Math.sin(c.hd) * dist + Math.cos(c.hd) * 1.5;
    const eye = Math.max(Math.min(c.y + 0.4, uniforms.uTide.value - 0.6), islandHeight(x, z) + 0.6);
    player.pos.set(x, eye, z);
    player.vel.set(0, 0, 0);
    player.swimming = true;
    player.yaw = Math.atan2(x - c.x, z - c.z);
    player.pitch = Math.atan2(c.y - eye, Math.hypot(x - c.x, z - c.z));
    return lb.state();
  },
  // Hang in the water beside the hammerheads' loop, at their depth, looking
  // along the drop-off at them (summons the school first if the loop is
  // empty). `dist` is from the loop's centre ALONG the depth contour, not up
  // the slope: shoreward of the loop the floor is a 5 m shelf and you would
  // be looking down at them; beside it you are over the same deep floor and
  // they come round toward you at eye level. The default sits just outside
  // their standoff, so they hold their circle; swim closer and it slides away.
  hammerheadview(dist = 27) {
    const hh = world.hammerheads;
    if (hh.center().mode === 'away') hh.visit();
    const c = hh.center();
    overlay.classList.add('hidden');
    player.enabled = true;
    const az = Math.atan2(c.z, c.x);
    const offC = Math.hypot(c.x, c.z) - shoreRadius(az);
    // inside the fence, so the teleport sticks (the clamp walks anything
    // placed past SWIM_MAX back in)
    const azP = az + dist / Math.hypot(c.x, c.z);
    const r = shoreRadius(azP) + Math.min(offC, SWIM_MAX - 4);
    const x = Math.cos(azP) * r, z = Math.sin(azP) * r;
    // at their depth, a touch above their line (you float up from here:
    // dive to hold it)
    const eye = Math.max(Math.min(c.y + 0.6, uniforms.uTide.value - 0.5),
      islandHeight(x, z) + 0.6);
    player.pos.set(x, eye, z);
    player.vel.set(0, 0, 0);
    player.swimming = true;
    player.yaw = Math.atan2(x - c.x, z - c.z);
    player.pitch = Math.atan2(c.y - eye, Math.hypot(x - c.x, z - c.z));
    return hh.state();
  },
  // Float at the surface over the seagrass meadow the dugong grazes, looking
  // down at the grass (summons one first if it is away: it comes in from the
  // drop-off within a minute and settles right under you).
  dugongview(dist = 5) {
    const dg = world.dugong;
    if (dg.center().mode === 'away') dg.visit();
    const m = dg.meadow();
    if (!m) return dg.state();
    overlay.classList.add('hidden');
    player.enabled = true;
    // float over the meadow's deepest grass, a few metres off on the seaward
    // side so there is water enough under you to stay afloat, looking down
    const c = m.deep, az = Math.atan2(c.z, c.x);
    const x = c.x + Math.cos(az) * dist, z = c.z + Math.sin(az) * dist;
    player.pos.set(x, uniforms.uTide.value + 0.42, z);
    player.vel.set(0, 0, 0);
    player.swimming = true;
    player.yaw = Math.atan2(x - c.x, z - c.z);
    player.pitch = -0.45;
    return dg.state();
  },
  // Hang at the surface beside the cleaning station, looking down at the
  // bommie (summons a manta first if none is about: it comes in from the
  // drop-off within a minute and settles over the plateau under you).
  mantaview(dist = 5, n = 1) {
    const mt = world.manta;
    if (mt.center().mode === 'away') mt.visit(n);
    const st = world.station.site;
    overlay.classList.add('hidden');
    player.enabled = true;
    // shoreward of the pinnacle, so the fence current never drags the view
    const az = Math.atan2(st.z, st.x);
    const x = st.x - Math.cos(az) * dist, z = st.z - Math.sin(az) * dist;
    player.pos.set(x, uniforms.uTide.value + 0.42, z);
    player.vel.set(0, 0, 0);
    player.swimming = true;
    player.yaw = Math.atan2(x - st.x, z - st.z);
    player.pitch = -0.55;
    return mt.state();
  },
  // Go and watch the turtle's night, whichever part of it is running: she
  // gets the camera while she is ashore (stood off far enough not to freeze
  // her), otherwise the nest does, from up the beach so the boil runs away
  // from you toward the surf the way it really goes.
  nestview(dist = 6) {
    const busy = world.turtles.list.find((t) => t.state() !== 'idle');
    if (busy) {
      const p = busy.T.pos, az = busy.T.az;
      const swimming = busy.state() === 'swimin' || busy.state() === 'swimout';
      // While she is still out in the water there is nowhere to stand beside
      // her, so wait up at the top of her run instead and let the haul-out
      // come to you — but off to the side of the nest, never on it, or she
      // crawls up into her freeze radius and the visit stalls there for good.
      // Ashore, the same idea: seaward and to one side, clear of the 3.6m.
      const bx = Math.cos(az), bz = Math.sin(az);
      const x = swimming ? busy.T.nest.x - bz * dist : p.x + bx * dist * 0.75 - bz * dist * 0.6;
      const z = swimming ? busy.T.nest.z + bx * dist : p.z + bz * dist * 0.75 + bx * dist * 0.6;
      this.teleport(x, z, yawToward(x, z, p.x, p.z), swimming ? -0.06 : -0.12);
      return { watching: 'turtle', doing: busy.state(),
        at: [+p.x.toFixed(1), +p.z.toFixed(1)],
        metresOff: +Math.hypot(x - p.x, z - p.z).toFixed(1) };
    }
    const nest = world.hatchlings.nests.filter((n) => !n.hatched).pop()
      || world.hatchlings.nests[world.hatchlings.nests.length - 1];
    if (!nest) return 'no nest yet · __beach.turtle.visit() to send her up the beach';
    // up the beach from the nest, looking out over it at the water
    const az = nest.az, r = Math.hypot(nest.x, nest.z);
    const x = Math.cos(az) * (r - dist * 0.55), z = Math.sin(az) * (r - dist * 0.55);
    const tx = Math.cos(az) * (r + 12), tz = Math.sin(az) * (r + 12);
    this.teleport(x, z, yawToward(x, z, tx, tz), -0.26, 1.2);
    const rep = world.hatchlings.report();
    return { watching: rep.boiling ? 'the boil' : 'the nest',
      at: [+nest.x.toFixed(1), +nest.z.toFixed(1)],
      hatchOnDay: +nest.hatchOn.toFixed(2), today: rep.today,
      daysLeft: nest.hatched ? 0 : +(nest.hatchOn - rep.today).toFixed(2),
      outSoFar: rep.outSoFar };
  },
  // stand on the lagoon bank looking across the water
  pondside(bearing = 0.9) {
    const L = lagoonInfo();
    if (!L) return 'this island has no lagoon';
    const d = L.rW * 1.5;
    const x = L.x + Math.cos(bearing) * d, z = L.z + Math.sin(bearing) * d;
    this.teleport(x, z, Math.atan2(-(L.x - x), -(L.z - z)), -0.12);
    return { center: [+L.x.toFixed(1), +L.z.toFixed(1)], level: +L.level.toFixed(2) };
  },
  rain: (on = true) => weather.rain(on),
  // hang a rainbow now: rainbow(2) asks for the secondary bow too. Answers
  // with what the sky allows (a sun above 42° has no room for one).
  rainbow: (order = 1) => weather.rainbow(order),
  // put a bolt in the sky right now: pass an azimuth (rad) to aim it out to
  // sea on a bearing you can see, 'cairn' to send it at the summit, or nothing
  // and let it roll its own site
  bolt: (aim) => weather.bolt(aim),
  // strand the next scheduled message bottle right now (bottle(1234) for a
  // note from a specific island), and read any island's true facts
  bottle: (seed) => world.bottles.strandNow(seed),
  islandFacts: (seed) => islandFacts(seed === undefined ? getSeed() : seed),
  note: (seed) => composeNote(seed), // the exact lines island #seed writes
  // float at the surface over the nth coral garden, looking down at it
  snorkel(n = 0) {
    const cl = world.reef.clusters[n % world.reef.clusters.length];
    if (!cl) return 'no reef on this island';
    overlay.classList.add('hidden');
    player.enabled = true;
    const az = Math.atan2(cl.z, cl.x);
    const x = cl.x + Math.cos(az) * 6, z = cl.z + Math.sin(az) * 6;
    player.pos.set(x, uniforms.uTide.value + 0.42, z);
    player.vel.set(0, 0, 0);
    player.swimming = true;
    player.yaw = Math.atan2(x - cl.x, z - cl.z);
    player.pitch = -0.5;
    return { cluster: [+cl.x.toFixed(1), +cl.z.toFixed(1)], depth: +(-cl.h).toFixed(1) };
  },
  // hang mid-water inside the nth coral garden
  dive(n = 0, above = 1.2) {
    const cl = world.reef.clusters[n % world.reef.clusters.length];
    if (!cl) return 'no reef on this island';
    overlay.classList.add('hidden');
    player.enabled = true;
    const az = Math.atan2(cl.z, cl.x);
    const x = cl.x + Math.cos(az) * 4.5, z = cl.z + Math.sin(az) * 4.5;
    player.pos.set(x, islandHeight(x, z) + above, z);
    player.vel.set(0, 0, 0);
    player.swimming = true;
    player.yaw = Math.atan2(x - cl.x, z - cl.z);
    player.pitch = -0.12;
    return { cluster: [+cl.x.toFixed(1), +cl.z.toFixed(1)], depth: +(-cl.h).toFixed(1) };
  },
  // hang mid-water over the deep garden down the drop-off, looking along the
  // slope. It sits inside the swim fence, so the teleport sticks (the clamp
  // and the buoyancy silently walk anything placed past SWIM_MAX back in).
  deepdive(above = 3.5) {
    const dg = world.reef.deep;
    if (!dg) return 'no deep garden on this island';
    overlay.classList.add('hidden');
    player.enabled = true;
    const az = Math.atan2(dg.z, dg.x);
    const x = dg.x + Math.cos(az) * dg.r * 0.4, z = dg.z + Math.sin(az) * dg.r * 0.4;
    player.pos.set(x, islandHeight(x, z) + above, z);
    player.vel.set(0, 0, 0);
    player.swimming = true;
    player.yaw = Math.atan2(x - dg.x, z - dg.z);
    player.pitch = -0.15;
    return { garden: [+dg.x.toFixed(1), +dg.z.toFixed(1)], r: +dg.r.toFixed(1), depth: +(-dg.h).toFixed(1) };
  },
  // hang in the water on the shoreward side of the drowned stones, looking
  // down the slope at them: the way a diver first meets them, silhouettes in
  // the fog. Inside the swim fence, so the teleport sticks. .site() and
  // .figures() read the placement without moving you.
  sculptures: Object.assign((above = 2.4, back = 4.5) => {
    const st = world.sculptures.site;
    overlay.classList.add('hidden');
    player.enabled = true;
    const az = Math.atan2(st.z, st.x);
    const x = st.x - Math.cos(az) * (st.r + back), z = st.z - Math.sin(az) * (st.r + back);
    player.pos.set(x, islandHeight(x, z) + above, z);
    player.vel.set(0, 0, 0);
    player.swimming = true;
    player.yaw = Math.atan2(x - st.x, z - st.z);
    player.pitch = -0.18;
    return {
      site: [+st.x.toFixed(1), +st.z.toFixed(1)], r: +st.r.toFixed(1),
      depth: +(-st.h).toFixed(1), n: st.n, layout: st.ring ? 'ring' : 'line',
    };
  }, {
    site: () => world.sculptures.site,
    figures: () => world.sculptures.figures,
  }),
  // hang in the water off the nth lionfish's table, looking in under the
  // plate. The default floats you ~3.6 m out: inside the 4.5 m it squares up
  // to you at, outside the 1.9 m that sends it backing under the ledge.
  // __beach.lionfish.force(n, 'cruise') sends it out on its dusk patrol.
  lionfishden(n = 0, dist = 3.6) {
    const lf = world.lionfish;
    if (!lf.dens.length) return 'no lionfish on this island';
    const which = n % lf.dens.length;
    const d = lf.dens[which];
    const f = lf.list[which];
    overlay.classList.add('hidden');
    player.enabled = true;
    const x = f.pos.x + d.dx * dist, z = f.pos.z + d.dz * dist;
    // eye just over the fish's level: any higher and the plate hides it
    const y = Math.min(f.pos.y + 0.12, uniforms.uTide.value - 0.6);
    player.pos.set(x, y, z);
    player.vel.set(0, 0, 0);
    player.swimming = true;
    player.yaw = Math.atan2(-(f.pos.x - x), -(f.pos.z - z));
    player.pitch = Math.atan2(f.pos.y - y, dist) * 0.8;
    return { ...lf.pos(which), hint: 'swim in past 4.5 m to be faced, past 1.9 m to press it under the ledge' };
  },
  // hang in the water off the nth lobster's crevice, looking into it. The
  // default floats you ~3.4 m out: inside the 6 m its antennae start
  // tracking you at, outside the 2.5 m that sends it backing in. By day it
  // crouches under its ledge, antennae out; __beach.lobsters.rouse(n) sends
  // it out for a daylight walk.
  lobsterden(n = 0, dist = 3.4) {
    const lb = world.lobsters;
    if (!lb.dens.length) return 'no lobster on this island';
    const which = n % lb.dens.length;
    const den = lb.dens[which];
    overlay.classList.add('hidden');
    player.enabled = true;
    let x = den.mouth.x + den.dx * dist, z = den.mouth.z + den.dz * dist;
    // the mouth faces open water, and a den can sit near the swim fence:
    // stand past it and the fence's clamp drags the view away mid-look
    const rMax = shoreRadius(Math.atan2(z, x)) + SWIM_MAX - 10;
    const rr = Math.hypot(x, z);
    if (rr > rMax) { x *= rMax / rr; z *= rMax / rr; }
    const eye = Math.max(
      Math.min(den.mouth.y + 0.85, uniforms.uTide.value - 0.4),
      islandHeight(x, z) + 0.45);
    player.pos.set(x, eye, z);
    player.vel.set(0, 0, 0);
    player.swimming = true;
    player.yaw = Math.atan2(x - den.mouth.x, z - den.mouth.z);
    player.pitch = Math.atan2(den.mouth.y + 0.15 - eye,
      Math.hypot(x - den.mouth.x, z - den.mouth.z));
    const p = lb.pos(which);
    return p.state === 'den'
      ? { ...p, hint: 'denned under its ledge · __beach.lobsters.rouse(' + which + ') sends it out' }
      : p;
  },
  // find the nth banded sea krait, wherever it is: in the water you hang a
  // couple of metres off its head, ashore you stand back from its coil. It
  // will not flee either way. __beach.kraits.force(n, 'haul' | 'breathe' |
  // 'poke' | 'leave' | 'home') pushes it along; .pos(n) reads it.
  kraitview(n = 0, dist = 2.4) {
    const kr = world.kraits;
    if (!kr.list.length) return 'no sea krait on this island';
    const which = n % kr.list.length;
    const k = kr.list[which];
    const p = k.pos();
    overlay.classList.add('hidden');
    player.enabled = true;
    const az = Math.atan2(p.z, p.x); // stood shoreward of it, looking out
    const x = p.x - Math.cos(az) * dist, z = p.z - Math.sin(az) * dist;
    if (k.ashore()) {
      // aim the eye at the coil, wherever its rock or its beach puts it
      const eyeY = Math.max(standHeight(x, z, -1e4), -1) + 1.66;
      this.teleport(x, z, Math.atan2(-(p.x - x), -(p.z - z)), Math.atan2(p.y - eyeY, dist));
    } else {
      const eye = Math.max(
        Math.min(p.y + 0.5, uniforms.uTide.value - 0.35),
        islandHeight(x, z) + 0.4);
      player.pos.set(x, eye, z);
      player.vel.set(0, 0, 0);
      player.swimming = true;
      player.yaw = Math.atan2(-(p.x - x), -(p.z - z));
      player.pitch = Math.atan2(p.y - eye, dist) * 0.9;
    }
    return { ...p, hint: 'placid: it keeps a couple of metres and carries on · kraits.force(' + which + ", 'haul') sends it ashore" };
  },
  // hang in the water over the nth sea cucumber, looking down at it. The
  // default keeps you just outside the 0.85 m that makes it pack itself;
  // swim in (or __beach.seacucumbers.poke(n)) to watch the contraction.
  cucumbers(n = 0, dist = 1.15) {
    const sc = world.cucumbers;
    if (!sc.cucumbers.length) return 'no sea cucumbers on this island';
    const which = n % sc.cucumbers.length;
    const c = sc.pos(which);
    overlay.classList.add('hidden');
    player.enabled = true;
    const az = Math.atan2(c.z, c.x); // stood shoreward of it, looking out
    const x = c.x - Math.cos(az) * dist, z = c.z - Math.sin(az) * dist;
    const eye = Math.max(
      Math.min(islandHeight(c.x, c.z) + 0.95, uniforms.uTide.value - 0.35),
      islandHeight(x, z) + 0.45);
    player.pos.set(x, eye, z);
    player.vel.set(0, 0, 0);
    player.swimming = true;
    player.yaw = Math.atan2(x - c.x, z - c.z);
    player.pitch = Math.atan2(islandHeight(c.x, c.z) + 0.06 - eye, dist);
    return c;
  },
  // hang over the nth reef crab, close enough to watch it wave its claws
  // (inside ~1.9 m and it throws both up and bolts)
  seacrab(n = 0, dist = 2.6) {
    const sc = world.seacrabs;
    if (!sc.crabs.length) return 'no reef crabs on this island';
    const c = sc.crabs[n % sc.crabs.length];
    overlay.classList.add('hidden');
    player.enabled = true;
    const a = c.yaw + Math.PI / 2; // off its flank, where the claws read
    const x = c.pos.x + Math.cos(a) * dist, z = c.pos.y + Math.sin(a) * dist;
    player.pos.set(x, Math.min(c.h + 1.0, uniforms.uTide.value - 0.35), z);
    player.vel.set(0, 0, 0);
    player.swimming = true;
    player.yaw = Math.atan2(x - c.pos.x, z - c.pos.y);
    player.pitch = -0.45;
    return {
      crab: [+c.pos.x.toFixed(1), +c.pos.y.toFixed(1)],
      depth: +(-c.h).toFixed(1), state: c.state,
      home: c.home.deep ? 'the deep garden' : 'a garden apron',
    };
  },
  // hang in the water off the nth garden eel colony, low over the sand and
  // upstream of it where the eels face, just outside the 7 m that starts the
  // nearest of them sinking (the default stands off the colony's whole
  // length). Swim in to watch the retreat; hold still and they come back up,
  // far rows first. Buoyancy floats you up unless you hold C, so look soon.
  // __beach.gardeneels.force(n, 'up' | 'heads' | 'gone') poses a colony by
  // hand; force(n, null) hands it back to your distance.
  eelgarden(n = 0, dist = null) {
    const ge = world.gardeneels;
    if (!ge.colonies.length) return 'no garden eels on this island';
    const which = n % ge.colonies.length;
    const c = ge.colonies[which];
    const f = ge.facing;
    overlay.classList.add('hidden');
    player.enabled = true;
    const d = dist ?? 7.8 + c.a;
    // upstream by preference, but the swell comes from one fixed bearing and
    // on the shoreward side of a colony that can be wading water: take the
    // first stand with a metre of sea over the eye, else the deepest
    const tide = uniforms.uTide.value;
    const stands = [[f.x, f.z], [-f.x, -f.z], [-f.z, f.x], [f.z, -f.x]]
      .map(([sx, sz]) => ({ x: c.x + sx * d, z: c.z + sz * d }))
      .map((p) => ({ ...p, g: islandHeight(p.x, p.z) }));
    const st = stands.find((p) => p.g + 0.5 < tide - 1.0)
      || stands.reduce((a, b) => (b.g < a.g ? b : a));
    const x = st.x, z = st.z;
    const eye = Math.max(Math.min(c.h + 1.1, tide - 0.6), st.g + 0.5);
    player.pos.set(x, eye, z);
    player.vel.set(0, 0, 0);
    player.swimming = true;
    player.yaw = Math.atan2(x - c.x, z - c.z);
    player.pitch = Math.atan2(c.h + 0.2 - eye, Math.hypot(x - c.x, z - c.z));
    return ge.state(which);
  },
  // put a school of flying fish up right now ('boat' flushes one off the
  // sloop's bow instead). __beach.flyers.ready() reports what the trigger
  // itself can see: armed, airborne, seconds of cooldown left.
  flyingfish(where) { return world.flyingfish.force(where); },
  // unfold the island chart (atlas(false) folds it away). Everything on it
  // is drawn live from this island; the "you are here" fix only appears once
  // you have stood on the summit.
  atlas(on = true) {
    if (!on) { atlasUI.close(); return atlasUI.report(); }
    overlay.classList.add('hidden');
    player.enabled = true;
    return atlasUI.open();
  },
  // paint a one-off chart sheet with the style knobs a treasure map would
  // want (aged 0..1, torn, title, size) and hand back the canvas
  atlasSheet(opts = {}) {
    const c = document.createElement('canvas');
    drawAtlas(c, { chart: surveyThisIsland(), seed: getSeed(), size: 1200, ...opts });
    return c;
  },
  snap() { window.__snapReq = true; }, // grab the next rendered frame to window.__cap
  // compose the view into a postcard and download it (postcard({ save: false })
  // leaves the composed card on window.__card without touching the disk)
  postcard: (opts) => postcard.shoot(opts),
  // world-invariant audits: audit() for this island, auditMany([seeds]) to
  // sweep several (regrows each, then restores the current island)
  ...makeAudit({
    getSeed, setSeed,
    rebuild: () => rebuildWorld(),
    getWorld: () => world,
    scene,
  }),
  // lay a test track of prints marching down the beach into the surge zone
  // (kind 1 crab, 2 turtle, 3 the sea krait's groove; size scales the quad,
  // and the krait's cells are laid end to end so the groove joins up)
  stampLine(az = 1.55, kind = 0, size = 1) {
    const ox = Math.cos(az), oz = Math.sin(az);
    let side = 0, n = 0;
    const pitch = kind === 3 ? 0.3 * size : 0.48;
    for (let r = shoreRadius(az) - 7; r < shoreRadius(az) + 2 && n < 18; r += pitch) {
      const x = ox * r, z = oz * r;
      const h = islandHeight(x, z);
      if (h < -0.06) break;
      side = 1 - side;
      const lat = kind === 3 ? 0 : (side ? 1 : -1) * 0.11;
      footprints.stamp(x - oz * lat, z + ox * lat, h, ox, oz, side, kind, size);
      n++;
    }
    return n + ' prints stamped';
  },
  view(name) {
    overlay.classList.add('hidden');
    player.enabled = true;
    const v = viewStations()[name];
    if (!v) return;
    player.pos.set(v.pos[0], v.pos[1], v.pos[2]);
    player.vel.set(0, 0, 0);
    player.yaw = v.yaw;
    player.pitch = v.pitch;
  },
  // Stand at the cave: outside on the landing, in the arch, at the back, on
  // the roof over it, or right under the aven's oculus.
  caveview(where = 'mouth') {
    const c = caveInfo();
    if (!c) return 'no cave on this island';
    const back = c.chambers[c.chambers.length - 1];
    const look = (x, z, tx, tz, y, pitch = -0.05) => {
      this.teleport(x, z, yawToward(x, z, tx, tz), pitch, 1.66, y);
      return { where, at: [+x.toFixed(1), +z.toFixed(1)], size: c.size, wall: c.wall };
    };
    if (where === 'outside') {
      const d = 16;
      const x = c.mouth.x - c.mouth.inx * d, z = c.mouth.z - c.mouth.inz * d;
      return look(x, z, c.mouth.x, c.mouth.z, null, 0.05);
    }
    if (where === 'roof') {
      return look(back.x, back.z, c.mouth.x, c.mouth.z, islandHeightRaw(back.x, back.z), -0.2);
    }
    if (where === 'aven') {
      if (!c.aven) return 'no aven on this cave';
      const d = 7;
      const x = c.aven.x + d, z = c.aven.z;
      return look(x, z, c.aven.x, c.aven.z, null, 0.5);
    }
    if (where === 'deep') {
      const x = back.x, z = back.z;
      return look(x, z, c.mouth.x, c.mouth.z, null, 0.05);
    }
    const x = c.approach.x, z = c.approach.z;
    return look(x, z, c.mouth.x, c.mouth.z, null, -0.02);
  },
  teleport(x, z, yaw = 0, pitch = -0.1, eye = 1.66, y = null) {
    overlay.classList.add('hidden');
    player.enabled = true;
    // standHeight, not islandHeight: over a cave there are two grounds, and a
    // station that means the floor must not land on the roof
    const g = y === null ? standHeight(x, z, -1e4) : y;
    player.pos.set(x, Math.max(g, -1) + eye, z);
    player.vel.set(0, 0, 0);
    player.yaw = yaw;
    player.pitch = pitch;
  },
};

// The hermit crabs get their own little namespace: they are the one animal
// with a story you may not want to wait for. swap() washes a roomier shell
// up beside the nearest one right now; find() walks you over to watch.
window.__beach.hermit = {
  swap: (which) => world.hermits.swap(which),
  list: () => world.hermits.list(),
  shells: () => world.hermits.shells(),
  // stand back from a hermit, looking down at it (n picks which one)
  find(n = 0, dist = 3) {
    const hc = world.hermits.hermits[n % Math.max(world.hermits.hermits.length, 1)];
    if (!hc) return 'no hermits on this island';
    // step back along the beach so the drift line runs across the view
    const az = Math.atan2(hc.pos.y, hc.pos.x);
    const x = hc.pos.x - Math.cos(az) * dist, z = hc.pos.y - Math.sin(az) * dist;
    window.__beach.teleport(x, z, yawToward(x, z, hc.pos.x, hc.pos.y), -0.5);
    return { hermit: n, at: [+hc.pos.x.toFixed(1), +hc.pos.y.toFixed(1)], state: hc.state };
  },
};

// grow the first island: the title screen's "seeding the world…" line paints
// while this walks the build a phase at a time, then the Enter button appears
boot();
