// Messages in bottles: every few in-game days a corked glass bottle bobs in
// on the swell, strands on the drift line of a sandy beach and glints until
// someone pulls the note out. The note is written by ANOTHER island — a real
// seed, chosen from this island's own bottle stream — and every line on it
// is a true fact of that island's geography, computed by growing the foreign
// seed's shape off to the side (peekIslandShape) with the very same code the
// live island grows from. From the open note you can sail there: the page
// navigates to ?seed=N and the facts you just read are standing on the sand.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { getSeed, subSeed, subSeedOf, DEFAULT_SEED } from '../core/seed.js';
import { uniforms, DAY_CYCLE_SECONDS } from '../core/env.js';
import {
  islandHeight, islandNormalInto, shoreRadius, waterLevelAt, beachAz,
  peaks, lagoonsInfo, cayCenter, coastArcs, primaryGap, shoreRange,
  peekIslandShape, caveInfo,
} from './island.js';
import { runupNow, runupVel, TIDE } from './swash.js';
import { barkTexture } from '../core/textures.js';
import { promptRow, onTouchUI } from '../promptpill.js';
import { sculptureCensus } from './sculptures.js';

const wrapAng = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// ------------------------------------------------------------------ facts
// Everything the notes are allowed to claim about an island, measured on
// that island's real shape. Runs against a foreign seed without disturbing
// the live one.
export function islandFacts(seed) {
  seed = seed >>> 0;
  return peekIslandShape(seed, () => {
    const P = peaks();
    const summit = P[0];
    const ponds = lagoonsInfo();
    const arcs = coastArcs();
    const cay = cayCenter();
    const gap = primaryGap();
    const range = shoreRange();

    // the cay's true crown: the fine surface noise rides on the 0.38m dome,
    // so how much of the lunar month it keeps its head up is honestly
    // seed-dependent (the king tides take every cay there is)
    let cayTop = islandHeight(cay.x, cay.z);
    for (let ring = 1; ring <= 4; ring++) {
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * Math.PI * 2 + ring;
        cayTop = Math.max(cayTop, islandHeight(
          cay.x + Math.cos(a) * ring * 0.9, cay.z + Math.sin(a) * ring * 0.9
        ));
      }
    }

    // where a visitor first stands: replicate the spawn-beach pick (surge
    // zone 0 sits in the widest sandy gap; keep in lockstep with main.js
    // pickZoneAz and Player.respawn)
    const sw = mulberry32(subSeedOf(seed, 'swash'));
    const w1 = 0.5 + sw() * 0.2;
    const room = Math.max(gap.half - w1 - 0.1, 0.05);
    const spawnAz = gap.center + (sw() - 0.5) * 2 * Math.min(room, 0.6) + 0.08;

    // the hour the seed hands an arriving sailor (main.js applySeedMood
    // keeps the curated default island on its golden afternoon)
    const tod = seed === (DEFAULT_SEED >>> 0)
      ? 0.60 : mulberry32(subSeedOf(seed, 'tod'))();
    // how many turtles call it home (in lockstep with main.js)
    const turtles = 1 + (mulberry32(subSeedOf(seed, 'turtleCount'))() < 0.35 ? 1 : 0);

    // the cave, as the sender's island grew it (peekIslandShape derives the
    // shape, cave and all, so a note can name it honestly)
    const cave = caveInfo();

    return {
      seed, peaks: P, summit, ponds, arcs, cay, cayTop, gap, range, spawnAz, tod,
      turtles, cave,
    };
  });
}

// The hour of day a seed drops you into, in words. Mirrors the sun arc in
// sky.js (DAY_FRAC 0.72, peak 0.80 rad, handover depth 0.12) — keep in step.
function arrivalPhrase(tod) {
  if (tod >= 0.72) return 'in the dark · stars out';
  const x = tod / 0.72;
  const elev = -0.12 + 0.92 * Math.sin(Math.PI * x);
  if (elev < -0.01) return 'in the dark · stars out';
  const rising = x < 0.5;
  if (elev < 0.20) return rising ? 'at first light' : 'as the sun drops to the sea';
  if (elev > 0.62) return 'under a high sun';
  return rising ? 'in morning light' : 'in the gold of afternoon';
}

// A sender island always writes the same note: build the pool of true facts,
// then let the sender's own note stream pick which ones made it to paper.
export function composeNote(seed) {
  const f = islandFacts(seed);
  const nr = mulberry32(subSeedOf(f.seed, 'note'));
  const pool = [];

  const hM = Math.floor(f.summit.h);
  pool.push(f.peaks.length > 2
    ? `three mountains crowd its heart · the tallest clears ${hM} m`
    : `two mountains share its sky · the summit clears ${hM} m`);

  if (!f.ponds.length) pool.push('no pond ever filled · carry your own water');
  else if (f.ponds.length > 1) pool.push('twin freshwater ponds hide in its folds');
  else {
    const L = f.ponds[0];
    const dSummit = Math.hypot(L.x - f.summit.x, L.z - f.summit.z);
    pool.push(dSummit < Math.max(f.summit.rx, f.summit.rz) * 1.3
      ? 'one pond shelters close under the summit'
      : 'one freshwater pond hides in the lowlands');
  }

  pool.push(f.arcs.length > 1
    ? `${f.arcs.length === 3 ? 'three' : 'two'} walls of sea cliffs guard its coast`
    : 'one wall of sea cliffs guards its coast');

  // which way the cay lies from the landing beach, facing seaward. Only
  // claimed when it holds anywhere the visitor might stand on that beach.
  const cayAz = Math.atan2(f.cay.z, f.cay.x);
  const diff = wrapAng(cayAz - f.spawnAz);
  if (Math.abs(diff) < 0.45) {
    pool.push('the cay waits straight out from the landing beach');
  } else if (Math.abs(diff) > 0.85 && Math.abs(diff) < Math.PI - 0.55) {
    pool.push(`land on the wide beach, face the sea · the cay lies to your ${diff > 0 ? 'right' : 'left'}`);
  }

  // What the tide does to the cay is now a question about the moon: the
  // spring tides at new and full drown every cay, so the fact worth writing
  // down is whether the crown survives the gentle neaps in between.
  if (f.cayTop < TIDE.neap + 0.05) pool.push('every tide there is drowns the cay');
  else if (f.cayTop > TIDE.neap + 0.25) pool.push('the cay rides out the neap tides · the king tides take it under');

  pool.push(f.turtles === 2
    ? 'two green sea turtles haul out on its nights'
    : 'one green sea turtle hauls out on its nights');

  // the cave, which is the one thing on any of these islands a sailor would
  // actually want written down
  if (f.cave) {
    const C = f.cave;
    const where = C.wall === 'sea cliff' ? 'in the sea cliff' : 'in the mountain';
    if (C.size === 'cavern') {
      pool.push(C.aven
        ? `a cavern runs deep ${where} · daylight falls through its roof`
        : `a cavern runs deep ${where} · take a light and count your turns`);
    } else if (C.size === 'cave') {
      pool.push(`a cave bites ${where} · the bats hang at the back of it`);
    } else {
      pool.push(`a rock shelter opens ${where} · dry, and full of bats`);
    }
    if (C.pool) pool.push('there is still water in the dark there · something pale lives in it');
  }

  // the drowned stones down the drop-off: how many, and how they stand, is
  // the sender's own stream's first two draws (sculptures.js census)
  {
    const st = sculptureCensus(f.seed);
    const count = ['five', 'six', 'seven', 'eight', 'nine'][st.n - 5];
    pool.push(`${count} stone faces wait below its reef · ${st.ring ? 'set in a ring' : 'walking in a line'}`);
  }

  pool.push(`sail now and you will land ${arrivalPhrase(f.tod)}`);

  // 2-3 lines survive onto the paper, in pool order (mountains-first reads
  // like a chart note)
  const want = 2 + (nr() < 0.4 ? 1 : 0);
  while (pool.length > want) pool.splice(Math.floor(nr() * pool.length), 1);

  const signoff = ['come and see', 'the sea carries this true',
    'may it find a kind beach', 'sail well'][Math.floor(nr() * 4)];
  return { seed: f.seed, lines: pool, signoff, facts: f };
}

// ------------------------------------------------------------------ paper
// The note itself, painted on a canvas: weathered parchment, deckled edges,
// water stains, walnut ink. The DOM overlay shows this canvas directly; the
// /components viewer wraps it in a texture for its "note open" pose.
export function paintNote(seed) {
  const { lines, signoff } = composeNote(seed);
  const pr = mulberry32(subSeedOf(seed >>> 0, 'paper'));
  const W = 560, H = 740;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');

  // deckled sheet outline
  const edge = new Path2D();
  const rim = [];
  const N = 44;
  for (let i = 0; i < N; i++) {
    const u = i / N;
    let x, y;
    if (u < 0.25) { x = 14 + (u / 0.25) * (W - 28); y = 14; }
    else if (u < 0.5) { x = W - 14; y = 14 + ((u - 0.25) / 0.25) * (H - 28); }
    else if (u < 0.75) { x = W - 14 - ((u - 0.5) / 0.25) * (W - 28); y = H - 14; }
    else { x = 14; y = H - 14 - ((u - 0.75) / 0.25) * (H - 28); }
    rim.push([x + (pr() - 0.5) * 14, y + (pr() - 0.5) * 14]);
  }
  edge.moveTo(rim[0][0], rim[0][1]);
  for (let i = 1; i < N; i++) {
    const a = rim[i], b = rim[(i + 1) % N];
    edge.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
  }
  edge.closePath();

  const base = ctx.createLinearGradient(0, 0, 0, H);
  base.addColorStop(0, '#e3d2a9');
  base.addColorStop(0.5, '#ead9b3');
  base.addColorStop(1, '#ddc99e');
  ctx.fillStyle = base;
  ctx.fill(edge);

  ctx.save();
  ctx.clip(edge);

  // age blotches
  for (let i = 0; i < 14; i++) {
    const x = pr() * W, y = pr() * H, r = 30 + pr() * 130;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(122,92,52,${0.02 + pr() * 0.06})`);
    g.addColorStop(1, 'rgba(122,92,52,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // paper fibers
  ctx.strokeStyle = 'rgba(96,74,46,0.06)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 230; i++) {
    const x = pr() * W, y = pr() * H, a = pr() * Math.PI, l = 3 + pr() * 12;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    ctx.stroke();
  }
  // water-stain rings
  for (let i = 0; i < 3; i++) {
    const x = pr() * W, y = pr() * H, r = 26 + pr() * 60;
    ctx.strokeStyle = `rgba(133,101,58,${0.08 + pr() * 0.08})`;
    ctx.lineWidth = 2.5 + pr() * 2;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(133,101,58,0.05)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.94, 0, Math.PI * 2);
    ctx.stroke();
  }
  // the memory of the roll: soft horizontal bands
  for (let i = 0; i < 6; i++) {
    const y = (H / 6) * i + 30;
    const g = ctx.createLinearGradient(0, y, 0, y + H / 6);
    g.addColorStop(0, 'rgba(80,60,35,0.045)');
    g.addColorStop(0.35, 'rgba(80,60,35,0)');
    g.addColorStop(1, 'rgba(255,250,235,0.05)');
    ctx.fillStyle = g;
    ctx.fillRect(0, y, W, H / 6);
  }
  // darkened deckle
  for (const [w, a] of [[30, 0.05], [18, 0.06], [8, 0.09]]) {
    ctx.strokeStyle = `rgba(105,80,45,${a})`;
    ctx.lineWidth = w;
    ctx.stroke(edge);
  }

  // ---- the writing ----
  const ink = (a) => `rgba(58,45,26,${a})`;
  const drawLine = (text, y, size, alpha) => {
    ctx.save();
    ctx.translate(W / 2 + (pr() - 0.5) * 8, y);
    ctx.rotate((pr() - 0.5) * 0.022);
    ctx.font = `italic ${size}px Georgia, 'Times New Roman', serif`;
    ctx.textAlign = 'center';
    ctx.fillStyle = ink(alpha * 0.2); // faint bleed under the stroke
    ctx.fillText(text, 1, 1.5);
    ctx.fillStyle = ink(alpha);
    ctx.fillText(text, 0, 0);
    ctx.restore();
  };
  const wrapText = (text, size) => {
    ctx.font = `italic ${size}px Georgia, 'Times New Roman', serif`;
    const words = text.split(' ');
    const out = [];
    let line = '';
    for (const w of words) {
      const tryLine = line ? line + ' ' + w : w;
      if (ctx.measureText(tryLine).width > W - 130 && line) { out.push(line); line = w; }
      else line = tryLine;
    }
    if (line) out.push(line);
    return out;
  };

  let y = 118;
  drawLine(`island #${seed >>> 0}`, y, 46, 0.85);
  // a little swell under the title
  ctx.strokeStyle = ink(0.5);
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let x = -70; x <= 70; x += 4) {
    const yy = y + 28 + Math.sin(x * 0.12) * 4;
    if (x === -70) ctx.moveTo(W / 2 + x, yy);
    else ctx.lineTo(W / 2 + x, yy);
  }
  ctx.stroke();

  y += 96;
  for (const fact of lines) {
    for (const row of wrapText(fact, 28)) {
      drawLine(row, y, 28, 0.8);
      y += 41;
    }
    y += 24;
  }
  drawLine(signoff, H - 74, 24, 0.55);

  ctx.restore();
  return c;
}

// ------------------------------------------------------------------ looks
// The bottle itself: sea-glass lathe, a cork proud of the lip, the rolled
// note leaning inside. Origin at mid-height so it lies and rolls about its
// middle. The /components viewer builds one straight from here.
export function bottleMesh(rand = Math.random) {
  const group = new THREE.Group();
  const inner = new THREE.Group();
  const H = 0.30 + rand() * 0.05;
  const R = 0.052 + rand() * 0.012;
  const prof = [
    [0, 0], [0.62, 0.004], [0.96, 0.03], [1, 0.10], [1, 0.52],
    [0.9, 0.60], [0.52, 0.70], [0.34, 0.78], [0.32, 0.985], [0.36, 1.0],
  ];
  const glass = new THREE.Mesh(
    new THREE.LatheGeometry(prof.map(([r, h]) => new THREE.Vector2(r * R, h * H)), 20),
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color().setHSL(0.38 + rand() * 0.14, 0.45, 0.6),
      roughness: 0.16,
      metalness: 0,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  glass.renderOrder = 2;

  const roll = new THREE.Mesh(
    new THREE.CylinderGeometry(R * 0.34, R * 0.34, H * 0.44, 10),
    new THREE.MeshStandardMaterial({ color: 0xe2d3ab, roughness: 0.95 })
  );
  roll.position.y = H * 0.27;
  roll.rotation.z = 0.15;
  roll.castShadow = true;

  const cork = new THREE.Mesh(
    new THREE.CylinderGeometry(R * 0.30, R * 0.27, H * 0.11, 10),
    new THREE.MeshStandardMaterial({ map: barkTexture(true), color: 0xc9a06a, roughness: 1 })
  );
  cork.position.y = H * 1.02;
  cork.castShadow = true;

  inner.add(roll, cork, glass);
  inner.position.y = -H / 2;
  group.add(inner);
  return { group, H, R };
}

// a small lens flare for the glass to catch the light with
function glintTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const core = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
  core.addColorStop(0, 'rgba(255,255,246,0.95)');
  core.addColorStop(0.2, 'rgba(255,250,225,0.5)');
  core.addColorStop(1, 'rgba(215,240,255,0)');
  ctx.fillStyle = core;
  ctx.fillRect(0, 0, 64, 64);
  ctx.globalCompositeOperation = 'lighter';
  for (const [sx, sy] of [[1, 0.13], [0.13, 1]]) {
    ctx.save();
    ctx.translate(32, 32);
    ctx.scale(sx, sy);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 31);
    g.addColorStop(0, 'rgba(255,255,255,0.85)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 31, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ------------------------------------------------------------------ world
export function buildBottles(player) {
  const group = new THREE.Group();
  group.name = 'bottles';
  const rand = mulberry32(subSeed('bottles'));
  const mySeed = getSeed();

  // The island's whole postal schedule, pre-rolled: the same island always
  // receives the same bottles, on the same beaches, in the same order.
  const plan = [];
  {
    let day = 0.35 + rand() * 0.45; // the first inside the first day
    for (let k = 0; k < 24; k++) {
      const az = beachAz(rand, { margin: 0.2 });
      let sender = 1 + Math.floor(rand() * 99999);
      if (sender === mySeed) sender = (sender % 99999) + 1;
      plan.push({ day, az, sender });
      day += 2 + rand() * 2.5; // then one every few in-game days
    }
  }
  let idx = 0;

  const glint = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glintTexture(),
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  }));
  glint.visible = false;
  group.add(glint);

  let active = null; // { entry, mesh, H, R, vel, yaw, read, state, afloatT }

  function despawn() {
    if (!active) return;
    group.remove(active.mesh);
    active.mesh.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        // the cork's bark map is a shared session texture; only maps painted
        // for this one bottle (the note glass, the label) go with it
        if (o.material.map && !o.material.map.userData.shared) o.material.map.dispose();
        o.material.dispose();
      }
    });
    active = null;
    glint.visible = false;
  }

  function spawn(entry, strandedNow) {
    despawn();
    const { group: mesh, H, R } = bottleMesh(mulberry32(subSeedOf(entry.sender, 'bottle')));
    mesh.rotation.order = 'YXZ'; // yaw the lying bottle, then wobble it
    const az = entry.az;
    let r, y;
    if (strandedNow) {
      // straight onto the drift line: the first spot above the tide's reach
      const tide = uniforms.uTide.value;
      r = shoreRadius(az) + 2;
      while (r > 8 && islandHeight(Math.cos(az) * r, Math.sin(az) * r) < tide + 0.45) r -= 0.4;
      y = islandHeight(Math.cos(az) * r, Math.sin(az) * r) + R;
    } else {
      r = shoreRadius(az) + 13; // past the breakers, riding the swell in
      y = uniforms.uTide.value;
    }
    mesh.position.set(Math.cos(az) * r, y, Math.sin(az) * r);
    mesh.rotation.z = Math.PI / 2 * 0.94;
    mesh.rotation.y = rand() * Math.PI * 2;
    group.add(mesh);
    active = {
      entry, mesh, H, R,
      vel: new THREE.Vector3(),
      read: false,
      state: strandedNow ? 'beached' : 'afloat',
      afloatT: 0,
    };
    glint.visible = true;
  }

  // ---- the prompt pill: keycap hint on desktop, tap target on touch ----
  const row = promptRow('bottleHint');
  const pill = row.pill({ tap: () => tryInteract() });

  // ---- the note overlay ----
  const wrap = document.createElement('div');
  wrap.id = 'bottleNote';
  Object.assign(wrap.style, {
    position: 'fixed', inset: 0, zIndex: 12, display: 'flex',
    flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
    gap: '18px', background: 'rgba(4,16,26,0.62)', backdropFilter: 'blur(7px)',
    opacity: 0, transition: 'opacity 0.35s ease', pointerEvents: 'none',
  });
  const paperHolder = document.createElement('div');
  Object.assign(paperHolder.style, {
    transform: 'rotate(-1.4deg)',
    filter: 'drop-shadow(0 18px 40px rgba(0,0,0,0.5))',
    lineHeight: 0,
  });
  const buttons = document.createElement('div');
  Object.assign(buttons.style, {
    display: 'flex', gap: '12px', flexWrap: 'wrap', justifyContent: 'center',
    maxWidth: '94vw', // narrow phones: the pills stack instead of clipping
  });
  const makeBtn = (onTap) => {
    const el = document.createElement('div');
    Object.assign(el.style, {
      fontFamily: 'ui-monospace, Menlo, monospace', fontSize: '13.5px',
      color: 'rgba(255,255,255,0.9)', background: 'rgba(10,25,35,0.6)',
      border: '1px solid rgba(255,255,255,0.35)', borderRadius: '999px',
      padding: '10px 22px', letterSpacing: '0.08em', cursor: 'pointer',
      userSelect: 'none', webkitUserSelect: 'none', touchAction: 'none',
      whiteSpace: 'nowrap',
    });
    el.addEventListener('touchstart', (e) => {
      e.preventDefault();
      e.stopPropagation();
      onTap();
    }, { passive: false });
    el.addEventListener('click', (e) => { e.stopPropagation(); onTap(); });
    buttons.appendChild(el);
    return el;
  };
  const sailBtn = makeBtn(() => sail());
  const stayBtn = makeBtn(() => closeNote());
  wrap.appendChild(paperHolder);
  wrap.appendChild(buttons);
  wrap.addEventListener('click', () => closeNote()); // tap the dark: keep walking
  document.body.appendChild(wrap);

  let open = false;
  let hadLock = false;
  const noteCache = new Map(); // sender seed -> painted canvas

  function openNote() {
    if (!active || open) return;
    const sender = active.entry.sender;
    if (!noteCache.has(sender)) noteCache.set(sender, paintNote(sender));
    const canvas = noteCache.get(sender);
    Object.assign(canvas.style, { width: 'min(78vw, 350px)', height: 'auto' });
    paperHolder.replaceChildren(canvas);
    const touch = onTouchUI();
    sailBtn.textContent = touch ? `sail there · island #${sender}` : `⏎  sail there · island #${sender}`;
    stayBtn.textContent = touch ? 'keep walking' : 'E  keep walking';
    open = true;
    active.read = true;
    wrap.style.opacity = 1;
    wrap.style.pointerEvents = 'auto';
    pill.hide();
    // hand the mouse back so the buttons are clickable
    hadLock = document.pointerLockElement != null;
    if (hadLock && document.exitPointerLock) document.exitPointerLock();
    player.enabled = false; // stand still while reading
  }

  function closeNote() {
    if (!open) return;
    open = false;
    wrap.style.opacity = 0;
    wrap.style.pointerEvents = 'none';
    player.enabled = true;
    if (hadLock && !onTouchUI()) player.requestLock();
  }

  function sail() {
    if (!active) return;
    const url = new URL(window.location.href);
    url.searchParams.set('seed', String(active.entry.sender));
    window.location.href = url.toString();
  }

  function nearBottle() {
    if (!active) return false;
    const p = active.mesh.position;
    return Math.hypot(p.x - player.pos.x, p.z - player.pos.z) < 2.2;
  }

  // E (or the pill, or a tap): open the note, or fold it away again.
  // Returns true when the press was ours, so main.js can fall through to
  // the hammock otherwise.
  function tryInteract() {
    if (open) { closeNote(); return true; }
    if (player.enabled && nearBottle()) { openNote(); return true; }
    return false;
  }

  function onKey(e) {
    if (!open) return;
    if (e.code === 'Enter') sail();
    else if (e.code === 'Escape') closeNote();
  }
  window.addEventListener('keydown', onKey);

  // ---- drift, strand, glint ----
  const _n = new THREE.Vector3();

  function update(t, dt) {
    // the postal schedule rides the world clock (12-minute days); a new
    // arrival quietly takes the beach over from the last one
    const day = t / DAY_CYCLE_SECONDS;
    if (idx < plan.length && day >= plan[idx].day && !open) {
      spawn(plan[idx], false);
      idx++;
    }
    const touch = onTouchUI();
    row.lift(touch);
    if (!active) { pill.hide(); return; }

    const b = active;
    const m = b.mesh;
    const p = m.position;
    const tide = uniforms.uTide.value;
    const ground = islandHeight(p.x, p.z);
    const water = waterLevelAt(p.x, p.z);
    const floating = water - ground > b.R * 1.8 && p.y - b.R < water + 0.05;

    // the same swash force that strands the coconuts: the bore shoves
    // inland harder than the backwash pulls out
    const az = Math.atan2(p.z, p.x);
    const rel = ground - tide;
    const ru = runupNow(az, t);
    let swx = 0, swz = 0;
    if (rel > -0.6 && rel < ru) {
      const rv = runupVel(az, t);
      const s = THREE.MathUtils.clamp(rv * 6.5, -1.7, 3.2) * (rv > 0 ? 1.0 : 0.45);
      swx = -Math.cos(az) * s;
      swz = -Math.sin(az) * s;
    }

    if (floating) {
      b.state = 'afloat';
      b.afloatT += dt;
      // ride the swell, roughly lying on the water
      p.y += ((water + Math.sin(t * 1.5 + p.x * 0.6 + p.z * 0.4) * 0.05 - b.R * 0.4) - p.y)
        * Math.min(dt * 4, 1);
      b.vel.x += swx * dt * 3;
      b.vel.z += swz * dt * 3;
      // a patient onshore set: a bottle bound for this beach only comes in
      b.vel.x += -Math.cos(az) * dt * 0.55;
      b.vel.z += -Math.sin(az) * dt * 0.55;
      b.vel.multiplyScalar(Math.max(1 - dt * 1.4, 0));
      b.vel.y = 0;
      p.x += b.vel.x * dt;
      p.z += b.vel.z * dt;
      m.rotation.y += dt * 0.25;
      m.rotation.x = Math.sin(t * 1.3 + 1) * 0.16;
      m.rotation.z += ((Math.PI / 2 * 0.9) - m.rotation.z) * Math.min(dt * 3, 1);
      // becalmed too long (a freak eddy): the tide quietly finishes the job
      if (b.afloatT > 150) {
        const tr = shoreRadius(az) - 2;
        p.set(Math.cos(az) * tr, islandHeight(Math.cos(az) * tr, Math.sin(az) * tr) + b.R, Math.sin(az) * tr);
        b.vel.set(0, 0, 0);
        b.afloatT = 0;
      }
    } else {
      // grounded: settle, and let any sheet still running walk it up the sand
      b.vel.y -= 16 * dt;
      p.addScaledVector(b.vel, dt);
      const g2 = islandHeight(p.x, p.z);
      if (p.y - b.R <= g2) {
        p.y = g2 + b.R;
        islandNormalInto(p.x, p.z, _n, 0.3);
        const vn = b.vel.dot(_n);
        b.vel.addScaledVector(_n, -vn);
        if (water > g2 && (swx || swz)) {
          b.vel.x += swx * dt * 2.2;
          b.vel.z += swz * dt * 2.2;
        }
        const drag = Math.max(1 - dt * (water > g2 ? 3.4 : 2.4), 0);
        b.vel.x *= drag;
        b.vel.z *= drag;
        // static friction: the per-frame gravity projection leaks a downhill
        // component on the beach face; swallow anything under a real shove
        // or the bottle creeps back into the sea between waves
        if (b.vel.lengthSq() < 0.02) b.vel.set(0, 0, 0);
      }
      m.rotation.x *= Math.max(1 - dt * 4, 0);
      m.rotation.z += ((Math.PI / 2 * 0.985) - m.rotation.z) * Math.min(dt * 5, 1);
      const settled = b.vel.lengthSq() < 0.001 && g2 > tide;
      b.state = settled ? 'beached' : 'stranding';
    }

    // the glint: a sharp flash every couple of seconds, sized up with
    // distance so a far beach still betrays the glass
    const dist = Math.hypot(p.x - player.pos.x, p.z - player.pos.z);
    const pulse = Math.pow(0.5 + 0.5 * Math.sin(t * 2.2 + 0.7), 12);
    const strength = (b.read ? 0.3 : 1) * (b.state === 'beached' ? 1 : 0.55);
    glint.position.set(p.x, p.y + 0.16, p.z);
    const gs = THREE.MathUtils.clamp(0.3 + dist * 0.02, 0.3, 1.9);
    glint.scale.set(gs, gs, 1);
    glint.material.opacity = pulse * strength * (0.35 + 0.65 * uniforms.uSunI.value);

    // the prompt
    const showPill = player.enabled && !open && nearBottle() && b.state !== 'afloat';
    pill.set(touch ? 'read the note' : 'E  read the note', showPill);
  }

  // strand the next scheduled bottle right now (or one from a specific
  // island): __beach.bottle(seed?)
  function strandNow(seed) {
    let entry;
    if (seed !== undefined) {
      entry = {
        day: -1,
        az: beachAz(mulberry32(subSeedOf(seed >>> 0, 'bottle-az')), { margin: 0.2 }),
        sender: seed >>> 0,
      };
    } else {
      entry = plan[Math.min(idx, plan.length - 1)];
      if (idx < plan.length) idx++;
    }
    spawn(entry, true);
    const p = active.mesh.position;
    return { from: entry.sender, at: [+p.x.toFixed(1), +p.z.toFixed(1)] };
  }

  function dispose() {
    if (open) closeNote();
    window.removeEventListener('keydown', onKey);
    row.remove();
    wrap.remove();
  }

  return {
    group, update, tryInteract, strandNow, dispose,
    get active() { return active; },
    get noteOpen() { return open; },
  };
}
