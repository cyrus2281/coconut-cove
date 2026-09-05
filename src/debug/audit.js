// World-invariant audit: proves a seed grew a correct island. Runs from the
// console as __beach.audit() (this island) or __beach.auditMany([seeds])
// (regrow, check, restore). Checks the terrain contracts (trail grade, the
// flat summit shelf, the preserved beach apron, the untouched offshore
// profile, walkability from spawn to summit) and every placement promise
// (cairn on the summit, fire beside it, hammock sited, the fig's rope swing
// rideable and clear of her trunk, wreck on sand, crabs and palms on beaches,
// the screw pines on the strand, hermits dry on the drift line, forest off
// the path, the coconut crab in real shade with nuts to hand, the parrots up
// in a tight stand of crowns, the gecko on a dry boulder, the frogs keeping
// to their pond). Zero fails = a healthy island.

import * as THREE from 'three';
import {
  islandHeight, islandNormal, shoreRadius, summitPos, trailInfo, coastInfo,
  isSandyShore, biomeAt, lagoonInfo, lagoonFreeboard, lagoonDepth, shoreRange,
  trailQuery,
} from '../world/island.js';
import { SWIM_MAX } from '../player.js';
import { uniforms } from '../core/env.js';

// The relaxed profile is built at ≤16°; sampling straight chords across
// switchback hairpins cuts corners at up to ~29°. The contract that
// matters: no meter of trail ever needs more than a light scramble — far
// under the 50° grade where the climb rule stalls you outright.
const MAX_TRAIL_DEG = 30;
const MAX_TRAIL_GRADE = Math.tan((MAX_TRAIL_DEG * Math.PI) / 180);
const MAX_WALK_GRADE = Math.tan((28 * Math.PI) / 180); // the climb rule + tolerance

export function makeAudit(deps) {
  // deps: { getSeed, setSeed, rebuild, getWorld, scene }

  function audit() {
    const fails = [];
    const notes = {};
    const world = deps.getWorld();
    const s = summitPos();

    // ---- pond ----
    const L = lagoonInfo();
    notes.pond = !!L;
    if (!L) fails.push('no pond dug');

    // ---- trail: finite, grade-bounded on the carved ground ----
    const ti = trailInfo();
    const pts = ti.paths[0] ? ti.paths[0].pts : [];
    if (!pts.length) fails.push('no trail');
    let maxGrade = 0, trailLen = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      if (![a.x, a.z, a.y].every(Number.isFinite)) { fails.push('trail NaN @' + i); break; }
      const ds = Math.hypot(b.x - a.x, b.z - a.z);
      if (ds < 0.01) continue;
      trailLen += ds;
      const steps = Math.max(Math.ceil(ds), 1);
      let hp = islandHeight(a.x, a.z);
      for (let k = 1; k <= steps; k++) {
        const u = k / steps;
        const h = islandHeight(a.x + (b.x - a.x) * u, a.z + (b.z - a.z) * u);
        maxGrade = Math.max(maxGrade, Math.abs(h - hp) / (ds / steps));
        hp = h;
      }
    }
    notes.trail = { lengthM: Math.round(trailLen), maxGradeDeg: +(Math.atan(maxGrade) * 180 / Math.PI).toFixed(1) };
    if (maxGrade > MAX_TRAIL_GRADE) fails.push(`trail grade ${notes.trail.maxGradeDeg}° > ${MAX_TRAIL_DEG}°`);

    // ---- summit shelf: flat enough for the camp ----
    let minNy = 1;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2, rr = 2 + (i % 3) * 2.4;
      minNy = Math.min(minNy, islandNormal(s.x + Math.cos(a) * rr, s.z + Math.sin(a) * rr).y);
    }
    notes.shelfMinNy = +minNy.toFixed(3);
    if (minNy < 0.97) fails.push('summit shelf not flat');

    // ---- beach apron + offshore regression (sampled on sandy bearings) ----
    let apronBad = 0, offshoreBad = 0;
    for (let i = 0; i < 48; i++) {
      const az = (i / 48) * Math.PI * 2;
      if (!isSandyShore(az)) continue;
      const sr = shoreRadius(az);
      for (const t of [4, 12, 26]) {
        const h = islandHeight(Math.cos(az) * (sr - t), Math.sin(az) * (sr - t));
        if (h < 0.05 || h > 6.6) apronBad++;
      }
      const h15 = islandHeight(Math.cos(az) * (sr + 15), Math.sin(az) * (sr + 15));
      if (Math.abs(h15 - (-15 * 0.055)) > 0.75) offshoreBad++;
    }
    if (apronBad > 3) fails.push(`beach apron off-profile at ${apronBad} samples`);
    if (offshoreBad > 3) fails.push(`offshore shelf drifted at ${offshoreBad} bearings`);

    // ---- a real cliff coast exists ----
    let cliffMax = 0, cliffAz = 0;
    for (let i = 0; i < 96; i++) {
      const a = (i / 96) * Math.PI * 2;
      const k = coastInfo(a).cliffK;
      if (k > cliffMax) { cliffMax = k; cliffAz = a; }
    }
    notes.cliffMax = +cliffMax.toFixed(2);
    if (cliffMax < 0.9) fails.push('no full cliff sector');
    else {
      const cr = shoreRadius(cliffAz) - 12;
      if (islandHeight(Math.cos(cliffAz) * cr, Math.sin(cliffAz) * cr) < 7) {
        fails.push('cliff sector too low');
      }
    }

    // ---- walkability flood-fill: spawn reaches everything that matters ----
    {
      const R = shoreRange().max;
      const CELL = 3;
      const half = Math.ceil(R / CELL) + 1;
      const W = half * 2 + 1;
      const hMap = new Float32Array(W * W).fill(NaN);
      const tide = uniforms.uTide.value;
      const hAt = (i, j) => {
        const idx = j * W + i;
        if (Number.isNaN(hMap[idx])) hMap[idx] = islandHeight((i - half) * CELL, (j - half) * CELL);
        return hMap[idx];
      };
      const toCell = (x, z) => [Math.round(x / CELL) + half, Math.round(z / CELL) + half];
      const spawnAz = ti.trailheadAz;
      const [si, sj] = toCell(Math.cos(spawnAz) * (shoreRadius(spawnAz) - 10), Math.sin(spawnAz) * (shoreRadius(spawnAz) - 10));
      const seen = new Uint8Array(W * W);
      const queue = [si + sj * W];
      seen[queue[0]] = 1;
      const drain = () => {
        while (queue.length) {
          const cur = queue.pop();
          const ci = cur % W, cj = (cur - ci) / W;
          const h0 = hAt(ci, cj);
          for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const ni = ci + di, nj = cj + dj;
            if (ni < 0 || nj < 0 || ni >= W || nj >= W) continue;
            const nidx = nj * W + ni;
            if (seen[nidx]) continue;
            const h1 = hAt(ni, nj);
            if (h1 < tide - 0.7) continue;                       // deep water blocks
            if (Math.abs(h1 - h0) > MAX_WALK_GRADE * CELL) continue; // too steep
            seen[nidx] = 1;
            queue.push(nidx);
          }
        }
      };
      drain();
      // stitch the footpath through the grid: the 3m cells alias the ~3.4m
      // switchback benches away, but walking ALONG the path is already
      // proven by the grade check above — so consecutive trail points
      // conduct reachability, and the fill spreads out from wherever the
      // path delivers you
      for (let round = 0; round < 3; round++) {
        let grew = false;
        for (let i = 0; i < pts.length - 1; i++) {
          const [ai, aj] = toCell(pts[i].x, pts[i].z);
          const [bi, bj] = toCell(pts[i + 1].x, pts[i + 1].z);
          const aIdx = aj * W + ai, bIdx = bj * W + bi;
          const aIn = ai >= 0 && aj >= 0 && ai < W && aj < W;
          const bIn = bi >= 0 && bj >= 0 && bi < W && bj < W;
          if (aIn && bIn && seen[aIdx] !== seen[bIdx]) {
            const t = seen[aIdx] ? bIdx : aIdx;
            seen[t] = 1;
            queue.push(t);
            grew = true;
          }
        }
        if (!grew) break;
        drain();
      }
      const reached = (x, z, what) => {
        // a viewpoint counts as reached from anywhere on its patch of ground
        const [i, j] = toCell(x, z);
        let ok = false;
        for (let dj = -2; dj <= 2 && !ok; dj++) {
          for (let di = -2; di <= 2 && !ok; di++) {
            const ni = i + di, nj = j + dj;
            if (ni >= 0 && nj >= 0 && ni < W && nj < W && seen[nj * W + ni]) ok = true;
          }
        }
        if (!ok) fails.push(what + ' unreachable on foot');
        return ok;
      };
      reached(s.x, s.z, 'summit');
      for (const lo of ti.lookouts) reached(lo.x, lo.z, 'lookout ' + lo.name);
      if (L) reached(L.x + L.rOuter + 3, L.z, 'pond bank');
      for (const f of world.campfire.fires) {
        reached(f.pos.x, f.pos.z, f.where + ' campfire');
      }
    }

    // ---- placements ----
    const center = (mesh) => {
      if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
      return mesh.geometry.boundingSphere.center;
    };
    const cairn = deps.scene.getObjectByName('cairn');
    if (cairn) {
      const cp = center(cairn);
      notes.cairnToSummit = +Math.hypot(cp.x - s.x, cp.z - s.z).toFixed(1);
      if (notes.cairnToSummit > 15) fails.push('cairn off the summit');
    } else fails.push('no cairn');
    // two fires: one beside the cairn, one on dry beach sand
    const top = world.campfire.fire('summit').pos;
    if (Math.hypot(top.x - s.x, top.z - s.z) > 15) fails.push('summit campfire off the summit');
    const sand = world.campfire.fire('beach').pos;
    if (biomeAt(sand.x, sand.z).w.sand < 0.4) fails.push('beach campfire off the sand');
    // above the highest tide plus the tallest run-up, with room to spare
    if (sand.y < 1.5) fails.push('beach campfire in the swash');
    if (Math.hypot(sand.x - s.x, sand.z - s.z) < 40) fails.push('the two campfires are the same camp');
    for (const f of world.campfire.fires) {
      if (islandNormal(f.pos.x, f.pos.z).y < 0.955) {
        fails.push(f.where + ' campfire on a slope');
      }
    }
    if (!world.hammock.tryToggle) fails.push('hammock is the no-op stub');
    const wreck = deps.scene.getObjectByName('wreck');
    if (wreck) {
      const wc = center(wreck);
      const bio = biomeAt(wc.x, wc.z);
      if (bio.w.sand < 0.3) fails.push('wreck off the beach');
      if (bio.h < 0.5) fails.push('wreck at the waterline');
    } else fails.push('no wreck');
    for (const t of world.palms.trees) {
      const az = Math.atan2(t.base.z, t.base.x);
      const d = shoreRadius(az) - Math.hypot(t.base.x, t.base.z);
      if (!isSandyShore(az) || d < 1 || d > 65) { fails.push('palm off its beach'); break; }
    }
    // the screw pines keep to the strand: sandy bearings, well back from the
    // water, on sand thinning into scrub, never in the swash or on rock
    const pand = world.pandanus ? world.pandanus.trees : [];
    notes.pandanus = pand.length;
    if (!pand.length) fails.push('no pandanus on the strand');
    for (const t of pand) {
      const az = Math.atan2(t.base.z, t.base.x);
      const d = shoreRadius(az) - Math.hypot(t.base.x, t.base.z);
      const bio = biomeAt(t.base.x, t.base.z);
      if (!isSandyShore(az) || d < 12 || d > 60 || bio.w.sand < 0.2 || bio.h < 2.5 || bio.w.rock > 0.3) {
        fails.push('pandanus off the strand');
        break;
      }
    }
    for (const c of world.crabs.crabs) {
      if (biomeAt(c.pos.x, c.pos.y).w.sand < 0.25) { fails.push('crab off the sand'); break; }
    }
    // the coconut crab is the mirror image: it wants shade, not sand, and it
    // wants nuts within reach of its den
    const cc = world.coconutCrab;
    if (cc.den) {
      const bio = biomeAt(cc.den.x, cc.den.z);
      notes.crabDen = { forest: +bio.w.forest.toFixed(2), toFallenNut: Math.round(cc.denToNut) };
      if (bio.w.sand > 0.35) fails.push('coconut crab denned on the beach');
      if (!cc.larder.length) fails.push('coconut crab has nothing to work on');
      for (const n of cc.larder) {
        const d = Math.hypot(n.mesh.position.x - cc.den.x, n.mesh.position.z - cc.den.z);
        if (d > 4) { fails.push('coconut crab larder scattered'); break; }
      }
    } else fails.push('no coconut crab');
    // parrots roost in real crowns, well over your head, in one tight stand
    const pr = world.parrots;
    notes.parrots = pr.birds.length;
    if (pr.center) {
      for (const bd of pr.birds) {
        if (bd.pos.y - islandHeight(bd.pos.x, bd.pos.z) < 3) {
          fails.push('parrot roosting at head height');
          break;
        }
      }
      for (const c of pr.roost) {
        if (Math.hypot(c.x - pr.center.x, c.z - pr.center.z) > 60) {
          fails.push('parrot roost strung out across the island');
          break;
        }
      }
    }
    // and the gecko is on its boulder, dry
    const gk = world.gecko;
    if (gk.rock) {
      const gp = gk.pos();
      const gd = Math.hypot(gp.x - gk.rock.x, gp.z - gk.rock.z);
      notes.gecko = { boulder: +gk.rock.size.toFixed(2), offCentre: +gd.toFixed(2) };
      if (gd > gk.rock.size * 2.2) fails.push('gecko off its boulder');
      if (gp.y < uniforms.uTide.value + 0.2) fails.push('gecko basking under water');
    } else fails.push('no boulder for the gecko');
    // the monitor's burrow is dug where the trees meet a sandy beach: in or
    // at the forest, dry, a short walk from sandy water, and the animal
    // itself out on its own stretch of shore (or down the hole)
    const mo = world.monitor;
    if (mo && mo.den) {
      const bio = biomeAt(mo.den.x, mo.den.z);
      const az = Math.atan2(mo.den.z, mo.den.x);
      const toShore = shoreRadius(az) - Math.hypot(mo.den.x, mo.den.z);
      const mp = mo.pos();
      notes.monitor = { forest: +bio.w.forest.toFixed(2), toShoreM: Math.round(toShore), beachM: Math.round(mo.edgeToShore), state: mp.state };
      if (bio.w.forest < 0.2 && bio.kind !== 'forest') fails.push('monitor burrow out on the open sand');
      if (mo.den.h < uniforms.uTide.value + 0.5) fails.push('monitor burrow in the swash');
      if (!isSandyShore(az)) fails.push('monitor denned behind a sea cliff');
      if (toShore < 3 || toShore > 60) fails.push('monitor burrow ' + Math.round(toShore) + ' m from the water');
      if (Math.hypot(mp.x - mo.den.x, mp.z - mo.den.z) > 60) fails.push('monitor strayed from its shore');
      if (!mp.hidden && mp.h < uniforms.uTide.value + 0.1) fails.push('monitor in the water');
    } else fails.push('no monitor');
    // frogs: a pond keeps a chorus — tree frogs clamped above the water,
    // crab-eaters on the margin (or under it, mid-dive), bullfrogs on dry
    // litter within earshot. An island with no pond rightly has none.
    const fr = world.frogs;
    notes.frogs = fr.frogs.length;
    if (L && !fr.frogs.length) fails.push('a pond with no frogs');
    for (const f of fr.frogs) {
      const fd = Math.hypot(f.pos.x - f.pond.x, f.pos.z - f.pond.z);
      if (f.species === 'chubby') {
        if (fd > f.pond.rOuter * 2.4 + 4) { fails.push('bullfrog out of earshot of its pond'); break; }
        if (lagoonDepth(f.pos.x, f.pos.z) > 0.02) { fails.push('bullfrog sitting in the pond'); break; }
      } else if (fd > f.pond.rOuter + 6) { fails.push('frog strayed from its pond'); break; }
      if (f.species === 'whitelip' && f.pos.y < f.pond.level + 0.05) {
        fails.push('tree frog clinging under water');
        break;
      }
    }
    // the ground boa: one per pond, denned on the bank in the litter band
    // just above the water, never in the pond and never far from it
    const gb = world.groundboa;
    if (L && gb) {
      if (!gb.den) fails.push('a pond with no ground boa');
      else {
        const p = gb.pos();
        const dd = Math.hypot(gb.den.x - L.x, gb.den.z - L.z);
        notes.groundboa = { morph: gb.morph, bankM: +(dd - L.rW).toFixed(1), freeboard: +gb.den.fb.toFixed(2), state: p.state };
        if (![p.x, p.y, p.z].every(Number.isFinite)) fails.push('ground boa NaN');
        else {
          if (gb.den.fb < 0.02 || gb.den.fb > 0.9) fails.push('ground boa den out of the litter band');
          if (dd > L.rOuter * 1.6) fails.push('ground boa den off its pond');
          if (Math.hypot(p.x - L.x, p.z - L.z) > L.rOuter + 8) fails.push('ground boa strayed from its pond');
          if (lagoonDepth(p.x, p.z) > 0.03) fails.push('ground boa in the pond');
          if (p.y < islandHeight(p.x, p.z) - 0.05) fails.push('ground boa under the ground');
        }
      }
    }
    // the ringed python: one per grove, its husk pile on level dry ground
    // under the palms, never in the water, never far from home
    const py = world.python;
    if (py) {
      if (!py.den) fails.push('palms with no python');
      else {
        const p = py.pos();
        const dd = Math.hypot(p.x - py.den.x, p.z - py.den.z);
        notes.python = { toTrunkM: +py.den.toTrunk.toFixed(1), nutsNear: py.den.nuts, denH: +py.den.h.toFixed(2), state: p.state, fromDenM: +dd.toFixed(1) };
        if (![p.x, p.y, p.z].every(Number.isFinite)) fails.push('python NaN');
        else {
          if (py.den.toTrunk > 4.5 || py.den.toTrunk < 1.0) fails.push('python den ' + py.den.toTrunk.toFixed(1) + ' m from the nearest palm');
          if (py.den.h < uniforms.uTide.value + 0.5) fails.push('python den in the swash');
          if (islandNormal(py.den.x, py.den.z).y < 0.86) fails.push('python den on a slope');
          if (lagoonFreeboard(py.den.x, py.den.z) < 0.5) fails.push('python den in the pond');
          if (dd > 30) fails.push('python strayed from its grove');
          if (islandHeight(p.x, p.z) < uniforms.uTide.value + 0.1) fails.push('python in the water');
          if (p.y < islandHeight(p.x, p.z) - 0.05) fails.push('python under the ground');
        }
      }
    }
    // hermits live on the wrack line: sand, dry, and never so far up the
    // beach that they have left it (they carry a house, they cannot outrun
    // a wave, so the band is pinned above the local run-up)
    notes.hermits = world.hermits.hermits.length;
    if (!notes.hermits) fails.push('no hermits');
    for (const hc of world.hermits.hermits) {
      if (biomeAt(hc.pos.x, hc.pos.y).w.sand < 0.25) { fails.push('hermit off the sand'); break; }
      if (hc.h - uniforms.uTide.value < 0.05) { fails.push('hermit in the water'); break; }
      if (hc.h > 4) { fails.push('hermit up in the dunes'); break; }
      if (hc.size > 0.2) { fails.push('hermit in an impossible shell'); break; }
    }
    // the reef heron keeps to sandy shores: on the wet sand or wading, never
    // out in deep water or up a cliff (between beaches it is in the air)
    const he = world.heron;
    if (he) {
      notes.herons = he.list.length;
      if (!he.list.length) fails.push('no reef heron');
      for (const h of he.list) {
        const haz = Math.atan2(h.pos.z, h.pos.x);
        if (!isSandyShore(haz)) { fails.push('heron on a cliff shore'); break; }
        if (![h.pos.x, h.pos.y, h.pos.z].every(Number.isFinite)) { fails.push('heron NaN'); break; }
        if (h.state !== 'flush') {
          const rel = islandHeight(h.pos.x, h.pos.z) - uniforms.uTide.value;
          if (rel < -0.6) { fails.push('heron swimming'); break; }
          if (rel > 3.5) { fails.push('heron up in the dunes'); break; }
        }
      }
    } else fails.push('no reef heron');
    const fb = world.fig.base;
    if (fb) {
      const bio = biomeAt(fb.x, fb.z);
      const nearPond = L && Math.hypot(fb.x - L.x, fb.z - L.z) < L.rOuter + 8;
      if (!nearPond && bio.w.forest < 0.2 && bio.kind !== 'meadow') fails.push('fig exiled: ' + bio.kind);

      // ---- her rope swing: hung, rideable, and clear of her own trunk ----
      const sw = world.fig.swing;
      if (!sw) fails.push('the fig hangs no swing');
      else {
        const seatY = sw.P.y - sw.L;
        notes.swing = {
          ropeM: +sw.L.toFixed(2),
          seatUpM: +(seatY - islandHeight(sw.P.x, sw.P.z)).toFixed(2),
        };
        if (!world.swing.tryToggle) fails.push('swing is the no-op stub');
        // a seat you can walk up to and sit on
        if (notes.swing.seatUpM < 0.3 || notes.swing.seatUpM > 0.9) {
          fails.push('swing seat at ' + notes.swing.seatUpM + 'm');
        }
        if (sw.L < 1.2 || sw.L > 9) fails.push('swing rope ' + notes.swing.ropeM + 'm');
        // the arc runs across the limb, so both ends of it swing away from
        // the trunk rather than through it
        for (const side of [-1, 1]) {
          const s = Math.sin(1.32) * sw.L * side;
          const d = Math.hypot(sw.P.x + sw.dir.x * s - fb.x, sw.P.z + sw.dir.z * s - fb.z);
          if (d < 1.8) { fails.push('swing arc sweeps the trunk'); break; }
        }
      }
    }
    let forestBad = 0;
    for (let i = 0; i < world.forest.plants.length; i += 8) {
      const p = world.forest.plants[i];
      const bio = biomeAt(p.x, p.z);
      const tq = trailQuery(p.x, p.z);
      if (bio.w.sand > 0.55 || (tq && tq.d < 1.1) || lagoonFreeboard(p.x, p.z) < 0.15) forestBad++;
    }
    if (forestBad > 2) fails.push(`${forestBad} sampled forest plants misplaced`);
    notes.forestPlants = world.forest.plants.length;
    for (const cl of world.reef.clusters) {
      if (cl.h > -1 || cl.h < -7.5) { fails.push('reef cluster out of its depth'); break; }
    }
    {
      const dg = world.reef.deep;
      if (!dg) fails.push('no deep garden');
      else {
        const d = Math.hypot(dg.x, dg.z) - shoreRadius(Math.atan2(dg.z, dg.x));
        notes.deepGarden = { offshoreM: Math.round(d), depth: +(-dg.h).toFixed(1), r: +dg.r.toFixed(1) };
        // down the fall (past the shelf's -8m line), but its centre still
        // inside the swim fence, or the garden is scenery no one can reach
        if (dg.h > -8 || dg.h < -13.5) fails.push('deep garden off the drop-off');
        if (d > SWIM_MAX) fails.push('deep garden beyond the swim fence');
      }
    }
    // the drowned stones: on the deep floor, reachable, and their own find
    {
      const sc = world.sculptures;
      const st = sc && sc.site;
      if (!st) fails.push('no drowned stones');
      else {
        const d = Math.hypot(st.x, st.z) - shoreRadius(Math.atan2(st.z, st.x));
        notes.stones = { offshoreM: Math.round(d), depth: +(-st.h).toFixed(1), n: st.n, layout: st.ring ? 'ring' : 'line' };
        if (st.h > -8.5 || st.h < -13.5) fails.push('drowned stones off the deep floor');
        // every figure inside the fence, with the soft current's 9m to spare
        if (d + st.r > SWIM_MAX - 9) fails.push('drowned stones beyond the swim fence');
        const dg = world.reef.deep;
        if (dg && Math.hypot(st.x - dg.x, st.z - dg.z) < dg.r + st.r) fails.push('drowned stones inside the deep garden');
        if (sc.figures.length < st.n) fails.push('drowned stones missing figures');
        for (const f of sc.figures) {
          if (![f.x, f.y, f.z].every(Number.isFinite)) { fails.push('drowned stone NaN'); break; }
          if (f.y > -6) { fails.push('drowned stone in the shallows'); break; }
        }
      }
    }
    // the cleaning station: its bommie down the drop-off's upper wall, its
    // plateau under the whale shark's belly line but well inside the fence,
    // clear of the deep garden and the gardens, its cleaners in the water
    {
      const st = world.station && world.station.site;
      if (!st) fails.push('no cleaning station');
      else {
        const d = Math.hypot(st.x, st.z) - shoreRadius(Math.atan2(st.z, st.x));
        notes.station = { offshoreM: Math.round(d), sandDepth: +(-st.hmin).toFixed(1), plateauDepth: +(-st.top).toFixed(1), bommieM: +st.h.toFixed(1) };
        if (st.hmin > -7.8 || st.hmin < -11.5) fails.push('cleaning station off the drop-off wall');
        if (st.top > -4.6) fails.push('cleaning station plateau in the whale shark\'s way');
        if (st.top < st.hmin + 3) fails.push('cleaning station bommie buried');
        if (d + st.loop.r > SWIM_MAX) fails.push('cleaning station beyond the swim fence');
        const dg = world.reef.deep;
        if (dg && Math.hypot(st.x - dg.x, st.z - dg.z) < dg.r + st.r) fails.push('cleaning station inside the deep garden');
        if (world.reef.clusters.some((c) => Math.hypot(st.x - c.x, st.z - c.z) < c.r + st.r)) fails.push('cleaning station inside a coral garden');
        for (const w of world.station.wrasse.list) {
          const p = w.pos;
          if (![p.x, p.y, p.z].every(Number.isFinite)) { fails.push('cleaner wrasse NaN'); break; }
          if (p.y > uniforms.uTide.value) { fails.push('cleaner wrasse out of the water'); break; }
        }
      }
    }
    // the squid line: over a garden with water enough to hang a metre or two
    // under the surface, inside the fence, every animal in the water
    {
      const sq = world.squid;
      if (sq && sq.beat) {
        const b = sq.beat;
        const d = Math.hypot(b.x, b.z) - shoreRadius(Math.atan2(b.z, b.x));
        notes.squid = { n: sq.list.length, depth: +(-b.h).toFixed(1), offshoreM: Math.round(d) };
        if (b.h > -2.4) fails.push('squid line over the shallows');
        if (d > SWIM_MAX) fails.push('squid line beyond the swim fence');
        for (const s of sq.list) {
          const p = s.pos;
          if (![p.x, p.y, p.z].every(Number.isFinite)) { fails.push('squid NaN'); break; }
          if (p.y > uniforms.uTide.value - 0.2) { fails.push('squid out of the water'); break; }
          if (p.y < islandHeight(p.x, p.z) + 0.3) { fails.push('squid on the sand'); break; }
        }
      } else if (world.reef.clusters.some((c) => c.h < -3.2)) fails.push('no squid over the gardens');
    }
    // the garden eels: every colony on the shelf's sand, out of the gardens,
    // inside the fence, and thick enough to read as one
    {
      const ge = world.gardeneels;
      if (ge) {
        notes.gardenEels = {
          colonies: ge.colonies.length,
          eels: ge.colonies.reduce((n, c) => n + c.n, 0),
        };
        if (!ge.colonies.length && world.reef.clusters.length) fails.push('no garden eel colony');
        for (const c of ge.colonies) {
          const d = Math.hypot(c.x, c.z) - shoreRadius(Math.atan2(c.z, c.x));
          if (c.h > -1.8 || c.h < -7.6) { fails.push('garden eels out of their depth'); break; }
          if (d + c.a > SWIM_MAX) { fails.push('garden eels beyond the swim fence'); break; }
          if (world.reef.clusters.some((cl) => Math.hypot(c.x - cl.x, c.z - cl.z) < cl.r + c.a * 0.5)) {
            fails.push('garden eels inside a coral garden'); break;
          }
          if (c.n < 24) { fails.push('garden eel colony too thin'); break; }
        }
      }
    }
    // the sea kraits: each crevice on its own garden's skirt in reef depth,
    // the animal itself either in the water or out on a real haul-out, and
    // the island offering it somewhere dry to lie
    {
      const kr = world.kraits;
      if (kr) {
        notes.kraits = { n: kr.list.length, rockSites: kr.sites().length };
        if (!kr.list.length && world.reef.clusters.length) fails.push('no sea krait');
        for (const k of kr.list) {
          const d = k.den;
          if (Math.hypot(d.x - d.cluster.x, d.z - d.cluster.z) > d.cluster.r * 1.05) { fails.push('krait crevice off its garden'); break; }
          if (d.y > -1.2 || d.y < -6.5) { fails.push('krait crevice out of its depth'); break; }
          const p = k.pos();
          if (![p.x, p.y, p.z].every(Number.isFinite)) { fails.push('krait NaN'); break; }
          const g = islandHeight(p.x, p.z);
          if (p.y < g - 0.05) { fails.push('krait under the sand'); break; }
          if (!k.ashore() && p.y > uniforms.uTide.value + 0.25) { fails.push('krait flying'); break; }
        }
      }
    }
    if (shoreRange().max + SWIM_MAX > 760) fails.push('boat lap too tight');

    return { seed: deps.getSeed(), pass: fails.length === 0, fails, notes };
  }

  function auditMany(seeds = [2281, 7, 12345, 99999, 5150, 31337, 424242, 808]) {
    const original = deps.getSeed();
    const out = [];
    let detGuard = null;
    for (const sd of seeds) {
      deps.setSeed(sd);
      deps.rebuild();
      out.push(audit());
      // determinism tripwire: the first island, rebuilt again after all the
      // others, must regrow the byte-identical trail (a stale-state leak
      // once made the pond — and the whole route — depend on the PREVIOUS
      // island you regrew from)
      if (detGuard === null) detGuard = JSON.stringify(trailInfo());
    }
    deps.setSeed(seeds[0]);
    deps.rebuild();
    const detOk = JSON.stringify(trailInfo()) === detGuard;
    deps.setSeed(original);
    deps.rebuild();
    const failed = out.filter((r) => !r.pass);
    if (!detOk) failed.push({ seed: seeds[0], pass: false, fails: ['NOT DETERMINISTIC across rebuild order'] });
    return { pass: failed.length === 0, islands: out.length, deterministic: detOk, failed };
  }

  return { audit, auditMany };
}
