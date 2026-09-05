// Where every animal is right now, and whether you can see it.
//
// The spotter never asks a brain to change: it reads the positions each
// system already keeps (the lists the debug hooks read, the instance
// matrices of the instanced families, the named groups in the sealife
// bundle) and tests them against the eye. A sighting is an animal inside its
// own radius (entries.js), inside the camera's cone, held for DWELL seconds
// of accumulated looking, so a bat flashing behind your head does not count
// and a shape you actually noticed does. An animal under the surface seen
// from above it has to be close, the way real water glares.
//
// Gate-legal by construction: nothing here draws a seeded rand(), and it
// runs on the world clock at a low rate (STEP), so the speed dial makes you
// notice things proportionally sooner, never differently.
//
// `world` is read through a getter every tick, and the per-world lookups
// (named meshes) are rebound whenever the object changes, because R regrows
// the whole island under us.

import * as THREE from 'three';
import { uniforms } from '../core/env.js';
import { islandHeight } from '../world/island.js';
import { PAGES } from './entries.js';

const STEP = 0.2;     // seconds of world time between sweeps
const DWELL = 0.5;    // seconds in view before it counts
const NEAR = 1.6;     // this close, you are on top of it: no cone test
const GLARE = 12;     // underwater animals seen from above must be within this
const CONE_K = 0.85;  // share of the half field of view that counts as "looked at"

const _v = new THREE.Vector3();
const _fwd = new THREE.Vector3();

// every instance's world position, straight off the matrix array (no
// decompose: translation is columns 12..14)
function eachInstance(inst, hit) {
  if (!inst || !inst.visible) return;
  const n = inst.count;
  const a = inst.instanceMatrix.array;
  for (let i = 0; i < n; i++) {
    _v.set(a[i * 16 + 12], a[i * 16 + 13], a[i * 16 + 14]).applyMatrix4(inst.matrixWorld);
    if (hit(_v.x, _v.y, _v.z)) return;
  }
}

function eachChild(group, hit) {
  if (!group || !group.visible) return;
  for (const c of group.children) {
    if (!c.visible) continue;
    _v.setFromMatrixPosition(c.matrixWorld);
    if (hit(_v.x, _v.y, _v.z)) return;
  }
}

function firstInstanced(group) {
  let found = null;
  if (group) group.traverse((o) => { if (!found && o.isInstancedMesh) found = o; });
  return found;
}

// the sealife bundle is one group of named things; sort them by what they are
function classifySealife(child) {
  const n = child.name || '';
  if (n === 'sharks') return { id: 'shark', mode: 'children' };
  if (n === 'sea-turtles') return { id: 'seaTurtle', mode: 'children' };
  if (n === 'moray') return { id: 'eel', mode: 'self' };
  if (n === 'stingrays') return { id: 'ray', mode: 'inst' };
  if (n === 'jellies') return { id: 'jelly', mode: 'inst' };
  if (n === 'clownfish') return { id: 'clownfish', mode: 'inst' };
  if (n === 'baitball') return { id: 'fusilier', mode: 'inst' };
  if (n === 'moorishIdols') return { id: 'moorishIdol', mode: 'inst' };
  const m = /^(?:deep-)?(sergeant|fusilier|blueTang|yellowTang|butterfly|angelfish|parrotfish)/.exec(n);
  if (m) return { id: m[1] === 'butterfly' ? 'butterflyfish' : m[1], mode: 'inst' };
  return null;
}

// the per-world lookups: named meshes that are cheaper to find once
function bind(w) {
  const B = { sealife: [] };
  if (w.sealife && w.sealife.group) {
    for (const c of w.sealife.group.children) {
      const k = classifySealife(c);
      if (k) B.sealife.push({ ...k, obj: c });
    }
  }
  B.fishInsts = w.fish ? w.fish.group.children.filter((c) => c.isInstancedMesh) : [];
  B.flyInst = w.flyingfish ? firstInstanced(w.flyingfish.group) : null;
  B.hatchInst = w.hatchlings ? w.hatchlings.group.getObjectByName('hatchlings') : null;
  B.butterflyInst = w.butterflies ? firstInstanced(w.butterflies.group) : null;
  B.cricketInst = w.cave ? w.cave.group.getObjectByName('caveCrickets') : null;
  B.olm = w.cave ? w.cave.group.getObjectByName('caveOlm') : null;
  B.podInst = w.dolphins ? w.dolphins.group.getObjectByName('pod') : null;
  return B;
}

function sealife(B, id, hit) {
  for (const s of B.sealife) {
    if (s.id !== id) continue;
    if (s.mode === 'inst') eachInstance(s.obj, hit);
    else if (s.mode === 'children') eachChild(s.obj, hit);
    else if (s.obj.visible) {
      _v.setFromMatrixPosition(s.obj.matrixWorld);
      hit(_v.x, _v.y, _v.z);
    }
  }
}

const frogsOf = (w, species, hit) => {
  for (const f of w.frogs.frogs) {
    if (f.species !== species) continue;
    if (hit(f.pos.x, f.pos.y, f.pos.z)) return;
  }
};

// registry spot id → how to walk its positions. `hit` returns true once the
// spot has been seen this sweep, so a loop can stop early.
const SPOTTERS = {
  tern: (w, hit) => { for (const t of w.birds.terns) if (hit(t.pos.x, t.pos.y, t.pos.z)) return; },
  heron: (w, hit) => { for (const h of w.heron.list) if (hit(h.pos.x, h.pos.y, h.pos.z)) return; },
  crab: (w, hit) => { for (const c of w.crabs.crabs) if (hit(c.pos.x, c.h, c.pos.y)) return; },
  hermit: (w, hit) => { for (const c of w.hermits.hermits) if (hit(c.pos.x, c.h, c.pos.y)) return; },
  gecko: (w, hit) => { const p = w.gecko.pos(); hit(p.x, p.y, p.z); },
  monitor: (w, hit) => { const p = w.monitor.pos(); if (!p.hidden) hit(p.x, p.h, p.z); },
  turtleNester: (w, hit) => {
    for (const tu of w.turtles.list) {
      if (tu.state() === 'idle') continue;
      if (hit(tu.T.pos.x, tu.T.pos.y, tu.T.pos.z)) return;
    }
  },
  hatchling: (w, hit, B) => { if (w.hatchlings.boiling()) eachInstance(B.hatchInst, hit); },
  seaTurtle: (w, hit, B) => sealife(B, 'seaTurtle', hit),
  parrot: (w, hit) => { for (const b of w.parrots.birds) if (hit(b.pos.x, b.pos.y, b.pos.z)) return; },
  flyingfox: (w, hit) => { for (const f of w.flyingfoxes.colony) if (hit(f.x, f.y, f.z)) return; },
  coconutcrab: (w, hit) => { const p = w.coconutCrab.pos(); hit(p.x, p.h, p.z); },
  butterfly: (w, hit, B) => eachInstance(B.butterflyInst, hit),
  treefrog: (w, hit) => frogsOf(w, 'whitelip', hit),
  marshfrog: (w, hit) => frogsOf(w, 'crabeater', hit),
  chubbyfrog: (w, hit) => frogsOf(w, 'chubby', hit),
  groundboa: (w, hit) => { if (w.groundboa && w.groundboa.den) { const p = w.groundboa.pos(); hit(p.x, p.y, p.z); } },
  python: (w, hit) => { if (w.python && w.python.den) { const p = w.python.pos(); hit(p.x, p.y, p.z); } },
  bat: (w, hit) => { for (const b of w.bats.colony) if (hit(b.x, b.y, b.z)) return; },
  olm: (w, hit, B) => {
    if (!B.olm || !B.olm.visible) return;
    _v.setFromMatrixPosition(B.olm.matrixWorld);
    hit(_v.x, _v.y, _v.z);
  },
  cricket: (w, hit, B) => eachInstance(B.cricketInst, hit),
  shorefish: (w, hit, B) => { for (const inst of B.fishInsts) eachInstance(inst, hit); },
  ray: (w, hit, B) => sealife(B, 'ray', hit),
  jelly: (w, hit, B) => sealife(B, 'jelly', hit),
  dugong: (w, hit) => { const c = w.dugong.center(); if (c.mode === 'here') hit(c.x, c.y, c.z); },
  sergeant: (w, hit, B) => sealife(B, 'sergeant', hit),
  fusilier: (w, hit, B) => sealife(B, 'fusilier', hit),
  blueTang: (w, hit, B) => sealife(B, 'blueTang', hit),
  yellowTang: (w, hit, B) => sealife(B, 'yellowTang', hit),
  butterflyfish: (w, hit, B) => sealife(B, 'butterflyfish', hit),
  angelfish: (w, hit, B) => sealife(B, 'angelfish', hit),
  parrotfish: (w, hit, B) => sealife(B, 'parrotfish', hit),
  clownfish: (w, hit, B) => sealife(B, 'clownfish', hit),
  moorishIdol: (w, hit, B) => sealife(B, 'moorishIdol', hit),
  eel: (w, hit, B) => sealife(B, 'eel', hit),
  krait: (w, hit) => { for (const k of w.kraits.list) { const p = k.pos(); if (hit(p.x, p.y, p.z)) return; } },
  octopus: (w, hit) => { const p = w.octopus.pos(); if (p.state !== 'den') hit(p.x, p.y, p.z); },
  squid: (w, hit) => { for (const s of w.squid.list) if (hit(s.pos.x, s.pos.y, s.pos.z)) return; },
  lionfish: (w, hit) => { for (const f of w.lionfish.list) if (hit(f.pos.x, f.pos.y, f.pos.z)) return; },
  lobster: (w, hit) => {
    for (const L of w.lobsters.lobsters) {
      if (L.state === 'den' || L.state === 'denning') continue;
      const y = L.den && L.den.mouth ? L.den.mouth.y : islandHeight(L.pos.x, L.pos.y) + 0.2;
      if (hit(L.pos.x, y, L.pos.y)) return;
    }
  },
  seacucumber: (w, hit) => {
    for (const C of w.cucumbers.cucumbers) if (hit(C.x, islandHeight(C.x, C.z) + 0.1, C.z)) return;
  },
  gardenEel: (w, hit) => {
    for (const C of w.gardeneels.colonies) if (hit(C.x, islandHeight(C.x, C.z) + 0.3, C.z)) return;
  },
  shark: (w, hit, B) => sealife(B, 'shark', hit),
  whaleshark: (w, hit) => { const c = w.whaleshark.center(); if (c.mode === 'here') hit(c.x, c.y, c.z); },
  leatherback: (w, hit) => { const c = w.leatherback.center(); if (c.mode === 'here') hit(c.x, c.y, c.z); },
  manta: (w, hit) => { if (w.manta) for (const p of w.manta.centers()) if (hit(p.x, p.y, p.z)) return; },
  cleanerWrasse: (w, hit) => { if (w.station) eachInstance(w.station.wrasse.inst, hit); },
  hammerhead: (w, hit) => { for (const s of w.hammerheads.list) if (hit(s.pos.x, s.pos.y, s.pos.z)) return; },
  dolphin: (w, hit, B) => { if (w.dolphins.center().mode !== 'away') eachInstance(B.podInst, hit); },
  flyingfish: (w, hit, B) => { if (w.flyingfish.school.active) eachInstance(B.flyInst, hit); },
};

// the flat list of spots with their radii, straight from the pages
const SPOTS = [];
for (const p of PAGES) for (const s of p.spots) SPOTS.push({ id: s.id, r2: s.r * s.r });

export function buildSpotter({ world, player, camera, isFound, onSeen }) {
  let bound = null, B = null;
  let acc = 0;
  const dwell = new Map();
  const warned = new Set();

  function sweep(step) {
    const w = world();
    if (!w) return;
    if (w !== bound) { bound = w; B = bind(w); dwell.clear(); }

    camera.getWorldDirection(_fwd);
    const ex = camera.position.x, ey = camera.position.y, ez = camera.position.z;
    // the wider of the two half-angles, so a tall window is not blind at its
    // sides and a wide one is not blind above
    const vHalf = THREE.MathUtils.degToRad(camera.fov) / 2;
    const hHalf = Math.atan(Math.tan(vHalf) * camera.aspect);
    const cosCone = Math.cos(Math.min(Math.max(vHalf, hHalf) * CONE_K, 1.15));
    const tide = uniforms.uTide.value;
    const above = !player.submerged;

    for (const s of SPOTS) {
      if (isFound(s.id)) continue;
      const fn = SPOTTERS[s.id];
      if (!fn) continue;
      let seen = false;
      const hit = (x, y, z) => {
        const dx = x - ex, dy = y - ey, dz = z - ez;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > s.r2) return false;
        if (above && y < tide - 0.4 && d2 > GLARE * GLARE) return false;
        if (d2 > NEAR * NEAR) {
          const d = Math.sqrt(d2);
          if ((dx * _fwd.x + dy * _fwd.y + dz * _fwd.z) / d < cosCone) return false;
        }
        seen = true;
        return true;
      };
      try {
        fn(w, hit, B);
      } catch (e) {
        // a brain changed shape under us: skip it rather than stall the frame
        if (!warned.has(s.id)) { warned.add(s.id); console.warn('journal: cannot spot', s.id, e); }
        continue;
      }
      const had = dwell.get(s.id) || 0;
      if (seen) {
        const now = had + step;
        if (now >= DWELL) { dwell.set(s.id, 0); onSeen(s.id); }
        else dwell.set(s.id, now);
      } else if (had > 0) {
        dwell.set(s.id, Math.max(0, had - step * 0.6));
      }
    }
  }

  return {
    update(dt) {
      acc += dt;
      if (acc < STEP) return;
      const step = acc;
      acc = 0;
      sweep(step);
    },
    // tooling: every spot's nearest point right now, in metres from the eye
    survey() {
      const w = world();
      if (!w) return [];
      if (w !== bound) { bound = w; B = bind(w); }
      const out = [];
      for (const s of SPOTS) {
        let best = Infinity;
        const hit = (x, y, z) => {
          const d = Math.hypot(x - camera.position.x, y - camera.position.y, z - camera.position.z);
          if (d < best) best = d;
          return false;
        };
        try { SPOTTERS[s.id](w, hit, B); } catch (_) { /* reported by sweep */ }
        out.push({ id: s.id, m: best === Infinity ? null : +best.toFixed(1), r: Math.sqrt(s.r2), found: isFound(s.id) });
      }
      return out;
    },
  };
}
