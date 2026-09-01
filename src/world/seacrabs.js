// Reef crabs. The ghost crab's own puppet (creatures/crab.js) sent below
// the tide line: a handful of seven-eleven crabs (Carpilius maculatus,
// cream shells stamped with eleven oxblood spots, an icon of these reefs)
// working the sandy aprons of the coral gardens, and a pair down in the
// deep garden.
// Placement draws only from subSeed('seaCrabs'); everything at runtime
// rolls Math.random(), so the update is gate-legal (the frogs' trick) and
// can never disturb another system's seeded draws. They scuttle sideways
// in burst-and-pause like their beach cousins, wave their claws while they
// idle, and throw both claws up and bolt when a diver drops in close.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';
import { islandHeight, seabedHeight } from './island.js';
import { uwPatch } from './underwater.js';
import { buildCrab } from '../creatures/crab.js';

const FAR2 = 90 * 90, MID2 = 26 * 26; // the sealife gating bands

// The eleven spots of Carpilius maculatus, painted straight onto this crab's
// own carapace canvas (every crab bakes its own, so the ghost crab's shared
// painter never learns about them). Layout per the field guides: seven big
// spots on the crown — a pair up front, a median flanked by the two big
// shoulder spots mid-shell, an inner pair aft — and four smaller near the
// edges, an outer aft pair and one low on each flank. Coordinates are the
// carapace sphere's own uv: theta wraps the shell with the brow at 90, phi
// runs pole (0) to belly (180), and a spot near the pole is painted wide in
// x because the uvs converge there. The jitter rng is a local fixed-seed
// stream keyed by crab index, so the island's seeded placement never pays
// a draw for paint.
function paintCarpiliusSpots(map, crabIndex) {
  const S = map.image.width;
  const r2 = mulberry32(1758 + crabIndex * 131); // Linnaeus names the crab
  const SPOTS = [ // [theta deg, phi deg, radius px]
    [70, 46, 8.5], [110, 46, 8.5],            // the front pair
    [90, 20, 9], [32, 52, 11], [148, 52, 11], // the middle three
    [250, 38, 8], [290, 38, 8],               // the aft inner pair
    [222, 58, 6.5], [318, 58, 6.5],           // the aft outer pair, smaller
    [0, 72, 6], [180, 72, 6],                 // one low on each flank
  ];
  const g = map.image.getContext('2d');
  for (const [th, ph, r0] of SPOTS) {
    const x = (((th / 360) * S + (r2() - 0.5) * 6) + S) % S;
    const y = (ph / 180) * S + (r2() - 0.5) * 4;
    const ry = r0 * (0.9 + r2() * 0.2);
    const rx = ry / Math.max(Math.sin((ph / 180) * Math.PI), 0.35);
    // oxblood: a soft rim, a dense body, a darker heart pooled low; a spot
    // near the u seam is painted twice, once per side, so it wraps whole
    const spans = [0];
    if (x < rx * 1.3) spans.push(S);
    else if (x > S - rx * 1.3) spans.push(-S);
    for (const dx of spans) {
      g.fillStyle = 'rgba(110,20,24,0.45)';
      g.beginPath();
      g.ellipse(x + dx, y, rx * 1.18, ry * 1.18, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(104,16,20,0.9)';
      g.beginPath();
      g.ellipse(x + dx, y, rx, ry, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(64,8,12,0.55)';
      g.beginPath();
      g.ellipse(x + dx + rx * 0.08, y + ry * 0.14, rx * 0.55, ry * 0.55,
        0, 0, Math.PI * 2);
      g.fill();
    }
  }
  map.needsUpdate = true;
}

export function buildSeaCrabs(player, reef) {
  const group = new THREE.Group();
  group.name = 'seacrabs';
  const rand = mulberry32(subSeed('seaCrabs'));

  // Carpilius ground colors: porcelain cream-tan, the odd animal blushing
  // pink. Nothing on the beach wears the oxblood spots painted over it, so
  // spots on the sand always mean reef. The ternary and both hue rolls
  // still spend exactly one rand() each — the seeded stream never moves.
  const tint = () => new THREE.Color().setHSL(
    (rand() < 0.75 ? 0.055 + rand() * 0.03 : 0.015 + rand() * 0.03) % 1,
    0.30 + rand() * 0.16, 0.52 + rand() * 0.10);

  // 4-7 on the shallow gardens' aprons (the cucumbers' band, where a crab
  // reads against open sand), plus two down in the deep garden
  const sites = [];
  const nShallow = 4 + Math.floor(rand() * 4);
  for (let i = 0, got = 0; i < nShallow * 8 && got < nShallow; i++) {
    const cl = reef.clusters[Math.floor(rand() * reef.clusters.length)];
    if (!cl) break;
    const a = rand() * Math.PI * 2;
    const rr = cl.r + 1 + rand() * 3.5;
    const x = cl.x + Math.cos(a) * rr, z = cl.z + Math.sin(a) * rr;
    const h = islandHeight(x, z);
    if (h > -1.2 || h < -6.5) continue;
    if (sites.some((s) => Math.hypot(x - s.x, z - s.z) < 4)) continue;
    sites.push({ x, z, deep: false });
    got++;
  }
  if (reef.deep) {
    for (let i = 0, got = 0; i < 20 && got < 2; i++) {
      const a = rand() * Math.PI * 2;
      const rr = Math.sqrt(rand()) * reef.deep.r * 0.8;
      const x = reef.deep.x + Math.cos(a) * rr, z = reef.deep.z + Math.sin(a) * rr;
      if (sites.some((s) => Math.hypot(x - s.x, z - s.z) < 5)) continue;
      sites.push({ x, z, deep: true });
      got++;
    }
  }

  const crabs = [];
  for (const site of sites) {
    const parts = buildCrab(tint());
    // the carapace bake warms every tint 45% toward dry sand — camouflage
    // on a ghost crab, and for Carpilius exactly the porcelain cream the
    // species wears, so the shell multiplier only adds a faint per-crab
    // pink-tan blush (still the one draw it always was); the eleven spots
    // go on over the finished bake
    const gb = 0.90 + rand() * 0.08;
    parts.group.traverse((o) => {
      if (!o.isMesh) return;
      if (o.material && o.material.bumpMap) {
        o.material.color.setRGB(1.0, gb, gb * 0.92);
        paintCarpiliusSpots(o.material.map, crabs.length);
      }
      // no shadow pass down here: a caster that moves would also need a
      // tracker (rebuildShadowTrackers), and sunlight shadows are long gone
      // at reef depth anyway
      o.castShadow = false;
      // the puppet's own per-crab materials, wearing the underwater
      // treatment: dancing caustics in the shallows, fading out over the
      // deep garden's pair with the light itself
      if (o.material && o.material.isMeshStandardMaterial) {
        uwPatch(o.material, 'seacrab');
      }
    });
    const y = seabedHeight(site.x, site.z); // seated like the urchins
    parts.group.position.set(site.x, y + 0.034, site.z);
    group.add(parts.group);
    crabs.push({
      ...parts,
      home: site,
      hr: site.deep ? 4.5 : 3.2, // its patch of sand
      pos: new THREE.Vector2(site.x, site.z),
      h: y,
      dir: new THREE.Vector2(1, 0),
      chir: rand() < 0.5 ? 1 : -1,
      speed: 0,
      state: 'pause',
      timer: 1 + rand() * 3,
      yaw: rand() * Math.PI * 2,
      gait: 0,
      bob: 0,
      skip: 0,
      tick: 0,
    });
  }

  // One crab's tick. `dt` may arrive banked (up to ~2s on wake), so every
  // smoothing factor is clamped — an unclamped lerp overshoots on handover.
  function stepCrab(c, t, dt) {
    c.timer -= dt;

    const pd = Math.hypot(player.pos.x - c.pos.x, player.pos.z - c.pos.y);
    if (pd < 1.9 && pd > 0.001 && c.state !== 'flee') {
      c.dir.set((c.pos.x - player.pos.x) / pd, (c.pos.y - player.pos.z) / pd);
      c.speed = 1.5;
      c.state = 'flee';
      c.timer = 1.2;
    }

    if (c.timer <= 0) {
      if (c.state === 'walk' || c.state === 'flee') {
        c.state = 'pause';
        c.speed = 0;
        c.timer = 1 + Math.random() * 3;
      } else {
        // a new spot on the home patch
        const a = Math.random() * Math.PI * 2;
        const rr = Math.sqrt(Math.random()) * c.hr;
        const tx = c.home.x + Math.cos(a) * rr, tz = c.home.z + Math.sin(a) * rr;
        c.dir.set(tx - c.pos.x, tz - c.pos.y).normalize();
        c.speed = 0.35 + Math.random() * 0.25;
        c.state = 'walk';
        c.timer = 1.5 + Math.random() * 2.5;
      }
    }

    if (c.speed > 0) {
      const nx = c.pos.x + c.dir.x * c.speed * dt;
      const nz = c.pos.y + c.dir.y * c.speed * dt;
      const nh = islandHeight(nx, nz);
      // never up onto the beach, never down a wall it could not hold, and
      // a flee may stretch the home patch but not leave it behind
      const okDepth = nh < -0.9 && nh > c.h - 1.2;
      const okHome = Math.hypot(nx - c.home.x, nz - c.home.z)
        < c.hr * (c.state === 'flee' ? 2 : 1.1);
      if (okDepth && okHome) {
        c.pos.set(nx, nz);
        c.h = seabedHeight(nx, nz);
      } else {
        c.timer = 0;
        c.speed = 0;
      }
    }

    // sideways facing with smooth turn — crabs scuttle sideways, as crabs do
    if (c.speed > 0.01) {
      const targetYaw = Math.atan2(c.dir.x, c.dir.y) + c.chir * Math.PI / 2;
      let d = targetYaw - c.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      c.yaw += d * Math.min(dt * 6, 1);
    }

    // gait and claws: the beach crab's moves, minus the surge sprint
    const stride = c.speed > 0.01 ? 1 : 0;
    c.gait += dt * (8 + c.speed * 26) * stride;
    c.bob = THREE.MathUtils.lerp(c.bob, stride, Math.min(dt * 6, 1));
    for (let i = 0; i < c.legs.length; i++) {
      const l = c.legs[i];
      l.hip.rotation.z = Math.sin(c.gait + l.phase) * 0.3 * c.bob;
    }
    const alarmed = c.state === 'flee';
    for (let i = 0; i < c.claws.length; i++) {
      const raise = alarmed ? -0.55 : -0.12 + Math.sin(t * 1.1 + i * 2.1) * 0.12;
      c.claws[i].rotation.x = THREE.MathUtils.lerp(
        c.claws[i].rotation.x, raise, Math.min(dt * 5, 1));
      const jaw = c.claws[i].userData.jaw;
      const gape = alarmed ? -0.42 : -0.06 + Math.sin(t * 0.8 + i * 3.7) * 0.03;
      jaw.rotation.x = THREE.MathUtils.lerp(jaw.rotation.x, gape, Math.min(dt * 5, 1));
    }

    c.group.position.set(
      c.pos.x,
      c.h + 0.034 + Math.abs(Math.sin(c.gait * 0.5)) * 0.005 * c.bob,
      c.pos.y);
    c.group.rotation.y = c.yaw;
    c.group.rotation.z = Math.sin(c.gait * 0.5) * 0.03 * c.bob;
  }

  // gated per crab against its own fixed home, sealife-style: asleep past
  // 90m banking up to 2s, quarter rate outside 26m, full rate close in
  function update(t, dt) {
    for (const c of crabs) {
      const dx = c.home.x - player.pos.x, dz = c.home.z - player.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > FAR2) { c.skip = Math.min(c.skip + dt, 2); continue; }
      if (d2 > MID2 && (c.tick = (c.tick + 1) & 3) !== 0) {
        c.skip = Math.min(c.skip + dt, 2);
        continue;
      }
      const step = dt + c.skip;
      c.skip = 0;
      stepCrab(c, t, step);
    }
  }

  return { group, update, crabs };
}
