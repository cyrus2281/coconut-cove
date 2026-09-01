// The sea cucumbers: a handful grazing the seagrass meadows and the open
// sand between the coral gardens, sited against the reef's own cluster and
// meadow data. The brain is deliberately almost nothing, because the animal
// is: a creep of centimetres a minute along a heading that re-rolls rarely,
// the feeding crown cycling one tentacle at a time, a slow breathing swell —
// and one react: crowd or touch one and it packs itself, fifteen percent
// shorter and fatter over a couple of seconds, tentacles in first, then
// creaks back out twenty seconds after being left alone. No fleeing, no
// fast motion, ever.
//
// The bodies are built in src/creatures/seacucumber.js, each loft bent to
// the measured sand under its own footprint. All seeded values come from a
// fresh subSeed('seacucumber') stream — placement first, then each rig's
// fixed 96-draw allowance — so nothing else on the island moves. The runtime
// draws no seeded rand() at all (headings come from a per-animal counter
// hash), which is what makes the update safe to gate: the sealife.js bands,
// asleep past 90 m banking the skipped dt, quarter rate from 26 m out.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';
import { uniforms } from '../core/env.js';
import { islandHeight, shoreRadius } from './island.js';
import { buildSeaCucumber, cucumberAssets, CUCUMBER_VARIANTS }
  from '../creatures/seacucumber.js';

const REACT_R = 0.85;  // packs itself inside this
const CALM_R = 1.7;    // the relax clock only runs once you are past this
const RELAX_S = 20;    // seconds alone before it unpacks
const CREEP = 0.00055; // m/s: three centimetres a minute, flat out
const FAR2 = 90 * 90, MID2 = 26 * 26; // the sealife gating bands

export function buildSeaCucumbers(player, reef) {
  const group = new THREE.Group();
  group.name = 'seacucumbers';
  const rand = mulberry32(subSeed('seacucumber'));

  const n = 4 + Math.floor(rand() * 5); // 4..8 of them

  // ---- siting: meadow grass and the sandy aprons between the gardens ----
  const clusters = reef.clusters;
  const meadows = reef.meadows;
  const sites = [];
  const clear = (x, z) => {
    const h = islandHeight(x, z);
    if (h > -1.05 || h < -6.0) return false; // wet at any tide, in the light
    for (const c of clusters) {
      if (Math.hypot(x - c.x, z - c.z) < c.r * 0.75) return false; // out of the thicket
    }
    for (const d of reef.eelDens || (reef.eelDen ? [reef.eelDen] : [])) {
      if (Math.hypot(x - d.x, z - d.z) < 3) return false;
    }
    for (const s of sites) {
      if (Math.hypot(x - s.x, z - s.z) < 2.2) return false;
    }
    return true;
  };
  for (let i = 0; i < 240 && sites.length < n; i++) {
    let x, z;
    const pick = rand();
    if (meadows.length && pick < 0.55) {
      const m = meadows[Math.floor(rand() * meadows.length)];
      const a = rand() * Math.PI * 2;
      const rr = Math.sqrt(rand()) * m.r * 0.85;
      x = m.x + Math.cos(a) * rr;
      z = m.z + Math.sin(a) * rr;
    } else if (clusters.length && pick < 0.85) {
      const c = clusters[Math.floor(rand() * clusters.length)];
      const a = rand() * Math.PI * 2;
      const rr = c.r + 1.5 + rand() * 5; // the apron just outside a garden
      x = c.x + Math.cos(a) * rr;
      z = c.z + Math.sin(a) * rr;
    } else {
      const az = rand() * Math.PI * 2;
      const rr = shoreRadius(az) + 7 + rand() * 22;
      x = Math.cos(az) * rr;
      z = Math.sin(az) * rr;
    }
    if (clear(x, z)) sites.push({ x, z });
  }

  // coats are painted lazily, once per variant actually worn (the painter
  // runs on fixed seeds, so this draws nothing from the island's stream)
  const coats = [];
  const coat = (vi) => (coats[vi] ??= cucumberAssets(vi));

  const cucumbers = [];
  for (const s of sites) {
    const vi = Math.floor(rand() * CUCUMBER_VARIANTS.length);
    const size = 0.85 + rand() * 0.45;
    const yaw = rand() * Math.PI * 2;
    const phase = rand() * Math.PI * 2;
    const feed0 = rand();
    const headT0 = 40 + rand() * 160;
    const baseY = islandHeight(s.x, s.z);
    // the sand under a LOCAL point of the body, with rotation.y = yaw:
    // local (lx, lz) lands at (lx cos + lz sin, -lx sin + lz cos)
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const groundAt = (lx, lz) =>
      islandHeight(s.x + lx * cy + lz * sy, s.z - lx * sy + lz * cy) - baseY;
    const rig = buildSeaCucumber(rand, { variant: vi, size, assets: coat(vi), groundAt });
    rig.group.position.set(s.x, baseY, s.z);
    rig.group.rotation.y = yaw;
    group.add(rig.group);
    cucumbers.push({
      rig, variant: vi, size, phase,
      x: s.x, z: s.z, home: s,
      yaw, heading: yaw,
      feed: feed0 * rig.nTent,
      contract: 0, curl: 0, relaxT: 0, headT: headT0,
      seq: 0, skip: 0, tick: 0, // counter hash + gate state
    });
  }

  // runtime variety without seeded draws: the lobster's counter hash, so the
  // update body stays gate-safe (see the header note)
  const hash = (C, k) => {
    const s = Math.sin((C.seq + k) * 127.1 + C.phase * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };

  const nearCoral = (x, z) => {
    for (const c of clusters) {
      if (Math.hypot(x - c.x, z - c.z) < c.r * 0.8) return true;
    }
    return false;
  };

  function stepCucumber(C, t, dt) {
    const g = C.rig.group;
    const tide = uniforms.uTide.value;
    const midY = g.position.y + C.rig.height * 0.5;
    // the nearest point of the player's body column, not just the eye: over
    // a shallow meadow the player WADES, eye a full standing height above
    // the sand, and a wader stepping on the animal must still count as a
    // touch (player.pos is the eye; the column reaches ~1.66 m below it)
    const dx = player.pos.x - C.x, dz = player.pos.z - C.z;
    const yNear = THREE.MathUtils.clamp(midY, player.pos.y - 1.66, player.pos.y);
    const pd = Math.hypot(dx, yNear - midY, dz);

    // ---- the react: crowded or touched, it packs itself; the clock toward
    // relaxing only runs once you have actually left it alone
    if (pd < REACT_R) C.relaxT = RELAX_S;
    else if (pd > CALM_R) C.relaxT = Math.max(C.relaxT - dt, 0);
    const scare = C.relaxT > 0 ? 1 : 0;
    // shorten-and-fatten over a couple of seconds; the unpack takes longer
    C.contract += (scare - C.contract) * Math.min(dt * (scare ? 1.3 : 0.22), 1);
    // tentacles duck first and are the last thing back out
    C.curl += (scare - C.curl) * Math.min(dt * (scare ? 2.4 : 0.35), 1);
    C.rig.uniforms.uCurl.value = C.curl;

    // ---- feeding: one tentacle at a time licks into the mouth. A packed
    // crown pauses mid-cycle and picks up where it left off.
    C.feed = (C.feed + dt * 0.14 * (1 - C.curl)) % C.rig.nTent;
    C.rig.uniforms.uFeed.value = C.feed;

    // ---- the creep: a heading that re-rolls rarely, never far off the
    // body's own axis (nothing this shape pirouettes), sounded half a metre
    // ahead so it grazes along the sand instead of up it or into the coral
    C.headT -= dt;
    if (C.headT <= 0) {
      C.seq++;
      C.headT = 120 + hash(C, 0.1) * 240; // minutes between changes of mind
      C.heading = C.yaw + (hash(C, 0.6) - 0.5) * 1.6;
      const ax = C.x + Math.cos(C.heading) * 0.6;
      const az = C.z - Math.sin(C.heading) * 0.6;
      const ah = islandHeight(ax, az);
      if (ah > tide - 0.7 || ah < -6.5 || nearCoral(ax, az)) {
        // aim back across its own patch instead (no draws: home is fixed)
        C.heading = Math.atan2(-(C.home.z - C.z), C.home.x - C.x);
      }
    }
    let dh = C.heading - C.yaw;
    dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    C.yaw += dh * Math.min(dt * 0.05, 1); // a turn takes the better part of a minute
    g.rotation.y = C.yaw;
    const creep = CREEP * C.size * (1 - C.contract);
    C.x += Math.cos(C.yaw) * creep * dt;
    C.z += -Math.sin(C.yaw) * creep * dt;
    // the loft was bent to the sand at its build spot; over the few body
    // lengths a session of creeping covers, riding the local height keeps
    // the sole pressed to within a millimetre or two
    g.position.set(C.x, islandHeight(C.x, C.z), C.z);

    // ---- the breath: a resting holothurian slowly swells and settles
    const breathe = Math.sin(t * 0.11 + C.phase) * 0.013;
    C.rig.pose(C.contract, breathe);
  }

  function update(t, dt) {
    for (const C of cucumbers) {
      // the sealife gate: asleep past 90 m banking the time, quarter rate in
      // the 26-90 m band, full rate close in. The step above draws no seeded
      // rand(), so gating changes nothing but far-off timing.
      const dx = C.x - player.pos.x, dz = C.z - player.pos.z;
      const d2 = dx * dx + dz * dz;
      C.rig.group.visible = d2 < FAR2 * 1.3;
      if (d2 > FAR2) { C.skip = Math.min(C.skip + dt, 2); continue; }
      if (d2 > MID2 && (C.tick = (C.tick + 1) & 3) !== 0) {
        C.skip = Math.min(C.skip + dt, 2);
        continue;
      }
      const step = dt + C.skip;
      C.skip = 0;
      stepCucumber(C, t, step);
    }
  }

  return {
    group, update, cucumbers,
    // make the nth one pack itself right now (the clam-slam convention);
    // it relaxes again RELAX_S seconds after you leave it alone
    poke(i = 0) {
      const C = cucumbers[i % Math.max(cucumbers.length, 1)];
      if (!C) return 'no sea cucumbers on this island';
      C.relaxT = RELAX_S;
      return { contract: +C.contract.toFixed(2), relaxesIn: C.relaxT };
    },
    pos(i = 0) {
      const C = cucumbers[i % Math.max(cucumbers.length, 1)];
      if (!C) return null;
      return {
        x: C.x, z: C.z,
        depth: +(-islandHeight(C.x, C.z)).toFixed(1),
        variant: C.variant,
        state: C.contract > 0.5 ? 'packed' : C.curl > 0.4 ? 'packing' : 'feeding',
        contract: +C.contract.toFixed(2),
      };
    },
  };
}
