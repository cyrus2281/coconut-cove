// A pod of bottlenose dolphins working the deep water past the reef. This
// file is the brains only; the body is built in src/creatures/dolphin.js and
// can be inspected alone on the /components page.
//
// Two things make them different from everything else that swims here. The
// first is WHEN: the pod only shows up in the golden-hour bands, the couple
// of minutes either side of sunrise and sunset that sky.js's clock hands out,
// and it holds station on the sun's own bearing. Stand on the beach the sun
// is setting over and the pod crosses the glitter lane in front of it, lit
// from behind. The second is HOW they move: they porpoise. Instead of holding
// a swimmer under the surface the way swim.js does for the rest of the cove,
// each animal rides an analytic loop that PIERCES the surface — a long low
// leap through the air, then a deeper glide under it — evaluated against the
// live swell (seaSurfaceY, the same twin the floating coconuts bob on) rather
// than a flat sea. The only clamp is the sea floor, and out here it is metres
// down.
//
// The pod also, now and then, goes and finds the sloop: it cuts the corner to
// a point on her lap, waits for her, rides the pressure wave off her bow for
// half a lap and peels away. boat.js hands out her position analytically, so
// the interception is arithmetic and not a chase.

import * as THREE from 'three';
import { mulberry32 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';
import { islandHeight, shoreRadius } from './island.js';
import { seaSurfaceY } from './water.js';
import { swimBed, swimRoom, bodyFromGeometry } from './swim.js';
import { boatBow, LAP_SPEED, LAP_SECONDS } from './boat.js';
import {
  dolphinGeometry, dolphinMaterial, beatAttribute, DOLPHIN_LEN, DOLPHIN_FLEX,
} from '../creatures/dolphin.js';

const POD_MIN = 4, POD_MAX = 6;
// The lane: how far past the shoreline the pod works. Outside the reef
// gardens (which sit 9 to 43 m out) and just outside the swim limit (72 m),
// so the cove's current turns a diver back before the illusion does — but
// close enough that the arcs still read as animals from the waterline.
const LANE_IN = 78, LANE_OUT = 108;
const SWEEP = 0.52;        // half the arc of coast the pod paces, radians
const CRUISE = 4.4;        // m/s along the lane
const RUN = 6.6;           // m/s crossing open water to meet the sloop
const TURN = 0.75;         // rad/s: three metres of dolphin does not pivot
// The golden-hour band, in sun elevation. Roughly -1 to +11 degrees, which on
// the 12-minute day is about 40 seconds either side of the horizon crossing.
const GOLD_LO = -0.02, GOLD_HI = 0.19;
const VISIT_CHANCE = 0.72;   // per window
const ESCORT_CHANCE = 0.35;  // per visit
const ESCORT_SECONDS = LAP_SECONDS / 2; // half a lap on the bow
const VISIT_MAX = 900;       // a visit never outstays this, escort or not
const BOW_LEAD = 5;          // where the pod's centre rides off her stem
const CHUFF_AT = 0.10;       // point in the leap the blowhole clears
const CHUFF_RANGE = 170;     // a breath carries a long way over flat water

// The leap: AIR is the fraction of one cycle spent above the water, and the
// dive depth follows from the leap height rather than being chosen, because
// matching them is what makes the loop smooth. Both halves are sine humps, so
// with dive = leap * (1 - AIR) / AIR the two meet the surface at the same
// slope going down AND coming back up: one continuous curve through the
// water, no kink where the body breaks through.
const AIR = 0.34;

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

// Height of the loop above the water at cycle position p, and its rate of
// change per cycle, written into `out`.
function arcAt(p, leap, out) {
  const dive = leap * (1 - AIR) / AIR;
  if (p < AIR) {
    const x = (Math.PI * p) / AIR;
    out.h = leap * Math.sin(x);
    out.dh = leap * (Math.PI / AIR) * Math.cos(x);
  } else {
    const x = (Math.PI * (p - AIR)) / (1 - AIR);
    out.h = -dive * Math.sin(x);
    out.dh = -dive * (Math.PI / (1 - AIR)) * Math.cos(x);
  }
  return out;
}

// a soft round puff for the spray points
function puffTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildDolphins(player, sky, audio) {
  const group = new THREE.Group();
  group.name = 'dolphins';
  const rand = mulberry32(subSeed('dolphins'));

  // ---- the pod: one geometry, one material, one draw call ----
  const geo = dolphinGeometry();
  const N = POD_MIN + Math.floor(rand() * (POD_MAX - POD_MIN + 1));
  const beat = beatAttribute(geo, N);
  const inst = new THREE.InstancedMesh(geo, dolphinMaterial(), N);
  inst.frustumCulled = false;
  inst.visible = false;
  inst.name = 'pod';
  group.add(inst);
  // the reach above and below the spine, measured off the rest pose and
  // padded for the stroke, so the floor clamp knows what it is holding up
  const body = bodyFromGeometry(geo, 1.5, DOLPHIN_FLEX);

  // ---- the spray they throw going in and coming out ----
  const SPRAY_N = 96;
  const sPos = new Float32Array(SPRAY_N * 3), sCol = new Float32Array(SPRAY_N * 3);
  const sVel = new Float32Array(SPRAY_N * 3), sLife = new Float32Array(SPRAY_N);
  const sMax = new Float32Array(SPRAY_N);
  let sHead = 0;
  const sprayGeo = new THREE.BufferGeometry();
  sprayGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
  sprayGeo.setAttribute('color', new THREE.BufferAttribute(sCol, 3));
  const sprayPts = new THREE.Points(sprayGeo, new THREE.PointsMaterial({
    map: puffTexture(), size: 0.42, sizeAttenuation: true,
    vertexColors: true, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending,
  }));
  sprayPts.frustumCulled = false;
  sprayPts.visible = false;
  sprayPts.name = 'dolphin-spray';
  group.add(sprayPts);

  // Cosmetic scatter runs on Math.random, not the island stream: the pod's
  // seeded decisions (how many, which lane, whether to go and find the
  // sloop) are each drawn ONCE at a discrete moment, so the same seed makes
  // the same choices however many frames went by in between.
  function spray(x, y, z, fx, fz, n, k) {
    for (let i = 0; i < n; i++) {
      const j = sHead;
      sHead = (sHead + 1) % SPRAY_N;
      const o = j * 3;
      sPos[o] = x + (Math.random() - 0.5) * 0.6;
      sPos[o + 1] = y + Math.random() * 0.2;
      sPos[o + 2] = z + (Math.random() - 0.5) * 0.6;
      sVel[o] = fx * 0.4 + (Math.random() - 0.5) * 2.6;
      sVel[o + 1] = (1.4 + Math.random() * 2.6) * k;
      sVel[o + 2] = fz * 0.4 + (Math.random() - 0.5) * 2.6;
      sMax[j] = 0.45 + Math.random() * 0.4;
      sLife[j] = sMax[j];
    }
    sprayPts.visible = true;
  }

  function updateSpray(dt) {
    if (!sprayPts.visible) return;
    let alive = 0;
    for (let j = 0; j < SPRAY_N; j++) {
      if (sLife[j] <= 0) { sCol[j * 3] = sCol[j * 3 + 1] = sCol[j * 3 + 2] = 0; continue; }
      sLife[j] -= dt;
      const o = j * 3;
      sVel[o + 1] -= 11 * dt;
      sPos[o] += sVel[o] * dt;
      sPos[o + 1] += sVel[o + 1] * dt;
      sPos[o + 2] += sVel[o + 2] * dt;
      const k = Math.max(sLife[j] / sMax[j], 0);
      const b = k * k * 1.1;
      sCol[o] = b; sCol[o + 1] = b; sCol[o + 2] = b * 0.98;
      alive++;
    }
    sprayGeo.attributes.position.needsUpdate = true;
    sprayGeo.attributes.color.needsUpdate = true;
    if (!alive) sprayPts.visible = false;
  }

  // ---- the animals in the pod ----
  const pods = [];
  for (let i = 0; i < N; i++) {
    // abreast of the leader and staggered back, the way a travelling pod
    // spreads: the biggest animals on the flanks, calves tucked in close
    const side = i % 2 ? 1 : -1;
    const rank = Math.floor(i / 2);
    pods.push({
      lat: side * (2.0 + rank * 3.1 + rand() * 1.2),
      lon: -rank * 3.4 - rand() * 1.6,
      size: 0.82 + rand() * 0.34,
      period: 1, p: rand(), prevP: 0,
      jitter: 0.92 + rand() * 0.16,     // its own pace within the pod's rhythm
      amp: 1, yaw: 0, pitch: 0, roll: 0, wob: rand() * Math.PI * 2,
    });
  }

  const pod = {
    mode: 'away',
    windowOpen: false,
    stationAz: 0, sunOff: 0, lane: 100, sweep: 1,
    x: 0, z: 0, yaw: 0, speed: CRUISE,
    visitT: 0, escortAt: Infinity, escortT: 0, waitT: 0, forced: false,
    rvx: 0, rvz: 0, leaveR: 0,
  };

  const _bow = new THREE.Vector3(), _bdir = new THREE.Vector3();
  const _m = new THREE.Matrix4(), _v = new THREE.Vector3(), _s = new THREE.Vector3(),
    _q = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _qr = new THREE.Quaternion(),
    _up = new THREE.Vector3(0, 1, 0), _zAxis = new THREE.Vector3(0, 0, 1),
    _xAxis = new THREE.Vector3(1, 0, 0);
  const A = { h: 0, dh: 0 };
  let chuffCool = 0;

  // Open a visit: pick the lane and the sun-relative bearing to hold, and put
  // the pod on the far end of the sweep and a little further out, so it swims
  // ONTO the lane instead of appearing on it.
  function begin(sunAz, escortNow, forced) {
    pod.mode = 'cruise';
    // a pod summoned from the console has no golden window to hold it there,
    // so it stays on the lane until VISIT_MAX instead of leaving in twelve
    // seconds because the sun is in the wrong place
    pod.forced = !!forced;
    pod.sunOff = (rand() - 0.5) * 0.5;
    pod.stationAz = sunAz + pod.sunOff;
    pod.lane = LANE_IN + rand() * (LANE_OUT - LANE_IN);
    pod.sweep = rand() < 0.5 ? 1 : -1;
    const az0 = pod.stationAz - pod.sweep * SWEEP;
    const r0 = shoreRadius(az0) + pod.lane + 45;
    pod.x = Math.cos(az0) * r0;
    pod.z = Math.sin(az0) * r0;
    pod.yaw = Math.atan2(-(Math.sin(pod.stationAz) * r0 - pod.z),
      Math.cos(pod.stationAz) * r0 - pod.x);
    pod.visitT = 0;
    pod.escortT = 0;
    pod.waitT = 0;
    pod.escortAt = escortNow ? 0.5 : (rand() < ESCORT_CHANCE ? 20 + rand() * 45 : Infinity);
    // a pod surfaces roughly together, so the phases cluster rather than
    // scatter: the leap comes as one movement and the breaths as a volley
    const base = rand();
    for (const d of pods) {
      d.p = (base + (rand() - 0.5) * 0.32 + 1) % 1;
      d.prevP = d.p;
      d.yaw = pod.yaw;
      d.pitch = 0;
      d.roll = 0;
    }
    // visibility waits for the first pose below: the instance matrices are
    // still last visit's (or identity), and one frame of six dolphins piled
    // on the origin is exactly the kind of pop nobody can unsee
  }

  // Cut the corner: scan forward along the sloop's lap for the first moment
  // the pod could actually be standing there when she arrives.
  function planIntercept(t) {
    let eta = 25;
    for (let i = 0; i < 26; i++) {
      boatBow(t + eta, _bow);
      if (Math.hypot(_bow.x - pod.x, _bow.z - pod.z) <= RUN * eta) break;
      eta += 18;
    }
    pod.rvx = _bow.x;
    pod.rvz = _bow.z;
    pod.mode = 'intercept';
    pod.waitT = 0;
  }

  function leave() {
    pod.mode = 'leave';
    pod.leaveR = Math.hypot(pod.x, pod.z);
  }

  function update(t, dt) {
    const sun = sky.sunNow();
    const open = sun.elev > GOLD_LO && sun.elev < GOLD_HI;
    if (open !== pod.windowOpen) {
      pod.windowOpen = open;
      if (open && pod.mode === 'away' && rand() < VISIT_CHANCE) begin(sun.az, false);
    }
    if (pod.mode === 'away') return;

    pod.visitT += dt;
    // the lane creeps around with the sun, so a pod that arrives at first
    // light is still in the glitter when the window closes
    pod.stationAz += angDiff(sun.az + pod.sunOff, pod.stationAz) * Math.min(dt * 0.08, 1);

    // ---- what the pod is doing, and where that puts its next carrot ----
    let tx = pod.x, tz = pod.z, speed = CRUISE, leap = 0.78, period = 2.6;
    if (pod.mode === 'cruise') {
      const az = Math.atan2(pod.z, pod.x);
      const off = angDiff(az, pod.stationAz);
      if (Math.abs(off) > SWEEP && Math.sign(off) === pod.sweep) pod.sweep = -pod.sweep;
      const cAz = az + pod.sweep * 0.12;
      const cR = shoreRadius(cAz) + pod.lane;
      tx = Math.cos(cAz) * cR;
      tz = Math.sin(cAz) * cR;
      // a bar or the offshore cay in the lane: shoulder the whole lane out
      // rather than steer around it, and it stays out for the rest of the visit
      const cg = islandHeight(tx, tz);
      if (swimRoom(tx, tz, cg, body, 1.2) < 2.5) pod.lane = Math.min(pod.lane + 14 * dt, LANE_OUT + 90);
      if (pod.visitT > pod.escortAt) planIntercept(t);
      else if (!pod.forced && !pod.windowOpen && pod.visitT > 12) leave();
    } else if (pod.mode === 'intercept') {
      speed = RUN; leap = 0.9; period = 2.2;
      boatBow(t, _bow, _bdir);
      if (Math.hypot(_bow.x - pod.x, _bow.z - pod.z) < 34) {
        pod.mode = 'escort';
        pod.escortT = 0;
      }
      const d = Math.hypot(pod.rvx - pod.x, pod.rvz - pod.z);
      if (d < 30) {
        // arrived early: mill about on the rendezvous until she comes up
        pod.waitT += dt;
        const a = t * 0.22;
        tx = pod.rvx + Math.cos(a) * 30;
        tz = pod.rvz + Math.sin(a) * 30;
        speed = CRUISE;
        if (pod.waitT > 300) pod.mode = 'cruise'; // she never showed
      } else {
        tx = pod.rvx;
        tz = pod.rvz;
      }
    } else if (pod.mode === 'escort') {
      // riding the pressure wave off her stem, which is the only reason
      // three metres of dolphin can hold eleven metres a second for minutes
      pod.escortT += dt;
      speed = LAP_SPEED * 1.15; leap = 0.5; period = 1.6;
      boatBow(t, _bow, _bdir);
      tx = _bow.x + _bdir.x * BOW_LEAD;
      tz = _bow.z + _bdir.z * BOW_LEAD;
      if (pod.escortT > ESCORT_SECONDS) leave();
    } else { // leave
      speed = RUN; leap = 0.85; period = 2.4;
      const az = Math.atan2(pod.z, pod.x);
      tx = Math.cos(az) * (pod.leaveR + 450);
      tz = Math.sin(az) * (pod.leaveR + 450);
      if (Math.hypot(pod.x, pod.z) > pod.leaveR + 400) {
        pod.mode = 'away';
        inst.visible = false;
        sLife.fill(0);
        sprayPts.visible = false;
        return;
      }
    }
    if (pod.visitT > VISIT_MAX && pod.mode !== 'leave') leave();

    // ---- steer the pod's centre, turn-rate limited ----
    const want = Math.atan2(-(tz - pod.z), tx - pod.x);
    const turn = clamp(angDiff(want, pod.yaw), -TURN * dt, TURN * dt);
    pod.yaw += turn;
    const fx = Math.cos(pod.yaw), fz = -Math.sin(pod.yaw);
    pod.x += fx * speed * dt;
    pod.z += fz * speed * dt;
    pod.speed = speed;
    const bank = clamp((dt > 1e-5 ? turn / dt : 0) * 0.5, -0.4, 0.4);
    // starboard, for the formation's lateral spread
    const rx = -fz, rz = fx;

    // ---- and each animal on its own loop through the surface ----
    chuffCool -= dt;
    for (let i = 0; i < N; i++) {
      const d = pods[i];
      d.period = period * d.jitter;
      d.prevP = d.p;
      d.p += dt / d.period;
      if (d.p >= 1) d.p -= Math.floor(d.p);

      const wob = Math.sin(t * 0.5 + d.wob) * 0.9;
      const x = pod.x + fx * d.lon + rx * (d.lat + wob);
      const z = pod.z + fz * d.lon + rz * (d.lat + wob);
      const ground = islandHeight(x, z);
      const surf = seaSurfaceY(x, z, ground);
      arcAt(d.p, leap * d.size, A);
      // the swell is the datum, so the arcs pierce whatever the sea is doing
      // under them; the sand is the only hard limit, and it is metres down
      let y = surf + A.h;
      const bed = swimBed(ground, body, d.size);
      if (y < bed) y = bed;

      // pitch straight off the loop's own slope against the ground speed
      const climb = A.dh / d.period;
      const pitch = clamp(Math.atan2(climb, Math.max(speed, 0.6)), -0.95, 0.95);
      d.pitch += (pitch - d.pitch) * Math.min(dt * 9, 1);
      d.yaw += (angDiff(pod.yaw + wob * 0.05, d.yaw)) * Math.min(dt * 4, 1);
      d.roll += (bank * 0.8 - d.roll) * Math.min(dt * 3, 1);

      // the fluke works underwater and coasts through the air, two strokes
      // to the leap, phase-locked so the beat never drifts off the arc
      d.amp += ((d.p < AIR ? 0.30 : 1.15) - d.amp) * Math.min(dt * 7, 1);
      beat.setXY(i, (d.p * 2 + 0.12) * Math.PI * 2, d.amp);

      // breaking out, and going back in
      if (d.p < d.prevP) spray(x, surf, z, fx * speed, fz * speed, 4, 1);
      else if (d.prevP < AIR && d.p >= AIR) spray(x, surf, z, fx * speed, fz * speed, 6, 1.35);

      // the blowhole, a moment after the back clears
      if (d.prevP < CHUFF_AT && d.p >= CHUFF_AT && chuffCool <= 0 && audio && audio.chuff) {
        const pd = Math.hypot(x - player.pos.x, z - player.pos.z);
        if (pd < CHUFF_RANGE) {
          chuffCool = 0.22;
          audio.chuff(x, z, d.size);
        }
      }

      _q.setFromAxisAngle(_up, d.yaw);
      _q.multiply(_qp.setFromAxisAngle(_zAxis, d.pitch));
      _q.multiply(_qr.setFromAxisAngle(_xAxis, d.roll));
      _v.set(x, y, z);
      _s.setScalar(d.size);
      _m.compose(_v, _q, _s);
      inst.setMatrixAt(i, _m);
    }
    inst.instanceMatrix.needsUpdate = true;
    beat.needsUpdate = true;
    inst.visible = true;
    updateSpray(dt);
  }

  return {
    group,
    update,
    // Summon the pod now, whatever the hour: visit('escort') sends it
    // straight out to find the sloop.
    visit(how) {
      begin(sky.sunNow().az, how === 'escort', true);
      return this.state();
    },
    // and send them home again
    dismiss() {
      if (pod.mode !== 'away') leave();
      return pod.mode;
    },
    state() {
      const az = Math.atan2(pod.z, pod.x);
      return {
        mode: pod.mode,
        pod: N,
        at: [Math.round(pod.x), Math.round(pod.z)],
        bearingDeg: Math.round((((az * 180) / Math.PI) + 360) % 360),
        lane: Math.round(pod.lane),
        offshore: Math.round(Math.hypot(pod.x, pod.z) - shoreRadius(az)),
        len: DOLPHIN_LEN,
      };
    },
    // where the pod's centre is, for the camera helpers
    center: () => ({ x: pod.x, z: pod.z, mode: pod.mode }),
  };
}
