// The scarlet macaw as an asset: one instanced bird for the whole flock,
// still a single draw call and a vertex-shader beat, but grown from real
// parts now — a swept body loft with the big head and almost no neck, a
// deep hooked two-tone bill, wings built as overlapping feather rows
// (scarlet shoulder, the yellow median band, blue-green greater coverts,
// deep blue secondaries and six fingered primaries), and the signature
// graduated tail, central pair longest, streaming half the bird's length
// behind. parrots.js owns the roost-to-roost brain and the calling.
//
// You never get to study one. They cross gaps between kapok crowns at
// eight metres a second, twelve metres over your head, and what has to
// read from below is the silhouette and the livery: scarlet body, yellow
// bar flashing mid-wing, blue flight feathers, the long pointed tail.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { uniforms } from '../core/env.js';

export const PARROT_SPAN = 0.36; // one wing, root to tip

// ------------------------------------------------------------------ maths
// monotone cubic through control points — profiles that never overshoot
// the numbers they were given, so a width can never dip negative
function curve(pts) {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const n = xs.length, m = new Array(n);
  for (let i = 0; i < n; i++) {
    if (i === 0) m[i] = (ys[1] - ys[0]) / (xs[1] - xs[0]);
    else if (i === n - 1) m[i] = (ys[n - 1] - ys[n - 2]) / (xs[n - 1] - xs[n - 2]);
    else m[i] = (ys[i + 1] - ys[i - 1]) / (xs[i + 1] - xs[i - 1]);
  }
  for (let i = 0; i < n - 1; i++) {
    const d = (ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]);
    if (d === 0) { m[i] = 0; m[i + 1] = 0; } else {
      const a = m[i] / d, b = m[i + 1] / d, s = Math.hypot(a, b);
      if (s > 3) { m[i] = (3 * a / s) * d; m[i + 1] = (3 * b / s) * d; }
    }
  }
  return function (x) {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (i < n - 2 && x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], s = (x - xs[i]) / h, s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * ys[i] + (s3 - 2 * s2 + s) * h * m[i]
      + (-2 * s3 + 3 * s2) * ys[i + 1] + (s3 - s2) * h * m[i + 1];
  };
}

// ------------------------------------------------------------------ skin
// One canvas, every part of the bird quoting its own painted region. The
// left half is the body (u runs spine over the flank to the keel, v runs
// crown to rump — both flanks sample the same paint, so the livery is
// symmetric for free). The right half holds the wing rows, one primary,
// one tail feather, the bill, and a dark corner for legs and mandible.
const REG = {
  body:   [0.000, 0.000, 0.480, 1.000],
  covert: [0.500, 0.020, 1.000, 0.260],
  second: [0.500, 0.300, 1.000, 0.560],
  prim:   [0.640, 0.620, 0.740, 1.000],
  tail:   [0.500, 0.620, 0.620, 1.000],
  bill:   [0.780, 0.600, 0.980, 0.780],
  dark:   [0.860, 0.840, 0.940, 0.920],
};

// address a spot inside a region; the texture is flipped on upload so a
// canvas row y samples at v = 1 - y. The inset keeps bilinear taps off the
// neighbouring regions.
const UV_PAD = 0.006;
function uvIn(r, fx, fy) {
  const [x0, y0, x1, y1] = r;
  return [
    x0 + UV_PAD + fx * (x1 - x0 - UV_PAD * 2),
    1 - (y0 + UV_PAD + fy * (y1 - y0 - UV_PAD * 2)),
  ];
}

function parrotTexture() {
  const S = 512;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d');
  const rr = (r) => [r[0] * S, r[1] * S, (r[2] - r[0]) * S, (r[3] - r[1]) * S];

  // ---- body: scarlet forward, the blue rump aft, shaded round the girth
  {
    const [bx, by, bw, bh] = rr(REG.body);
    let g = ctx.createLinearGradient(0, by, 0, by + bh);
    g.addColorStop(0.00, '#f04a24'); // warm crown
    g.addColorStop(0.10, '#e63a1c');
    g.addColorStop(0.30, '#dc2d16');
    g.addColorStop(0.55, '#d02a15');
    g.addColorStop(0.68, '#c23120');
    g.addColorStop(0.74, '#7e63c8'); // the violet sliver where red gives way
    g.addColorStop(0.80, '#5c86d8');
    g.addColorStop(1.00, '#6d9de2'); // pale blue rump and tail coverts
    ctx.fillStyle = g;
    ctx.fillRect(bx, by, bw, bh);
    // lit along the spine, shaded under the keel
    g = ctx.createLinearGradient(bx, 0, bx + bw, 0);
    g.addColorStop(0.00, 'rgba(255,214,150,0.15)');
    g.addColorStop(0.35, 'rgba(0,0,0,0)');
    g.addColorStop(0.75, 'rgba(60,10,8,0.10)');
    g.addColorStop(1.00, 'rgba(40,8,6,0.38)');
    ctx.fillStyle = g;
    ctx.fillRect(bx, by, bw, bh);
    // contour-feather scalloping down the back and flanks
    ctx.lineWidth = 1.4;
    for (let row = 0; row < 24; row++) {
      const y = by + bh * (0.17 + row * 0.024);
      const off = (row % 2) * 0.5;
      ctx.strokeStyle = 'rgba(110,16,9,0.13)';
      for (let k = 0; k < 12; k++) {
        const x = bx + ((k + off) / 12) * bw;
        ctx.beginPath();
        ctx.arc(x, y - 4, 9, 0.25 * Math.PI, 0.75 * Math.PI);
        ctx.stroke();
      }
    }
    // dark chin under the bill root
    ctx.fillStyle = 'rgba(84,16,10,0.5)';
    ctx.beginPath();
    ctx.ellipse(bx + bw * 0.96, by + bh * 0.022, bw * 0.15, bh * 0.034, 0, 0, Math.PI * 2);
    ctx.fill();
    // the bare white face patch, kidney-shaped, with the fine red feather
    // lines macaws wear across it and the eye at its heart
    ctx.save();
    ctx.translate(bx + bw * 0.53, by + bh * 0.078);
    ctx.rotate(-0.16);
    ctx.fillStyle = '#f2ead9';
    ctx.beginPath();
    ctx.ellipse(0, 0, bw * 0.235, bh * 0.054, 0, 0, Math.PI * 2);
    ctx.fill();
    // the kidney bite out of the lower rear edge
    ctx.fillStyle = '#dc2d16';
    ctx.beginPath();
    ctx.ellipse(bw * 0.13, bh * 0.052, bw * 0.11, bh * 0.026, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(208,44,26,0.65)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.arc(-bw * 0.02, -bh * 0.11 + i * bh * 0.035, bw * 0.16, -0.55, 0.75);
      ctx.stroke();
    }
    ctx.restore();
    // the eye: pale iris ring, black pupil, a pin of glint
    const ex = bx + bw * 0.47, ey = by + bh * 0.072;
    ctx.fillStyle = '#e9d98c';
    ctx.beginPath(); ctx.arc(ex, ey, 8, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(40,24,14,0.85)';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(ex, ey, 8.2, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#171008';
    ctx.beginPath(); ctx.arc(ex, ey, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath(); ctx.arc(ex - 1.6, ey - 1.6, 1.4, 0, Math.PI * 2); ctx.fill();
  }

  // a feather strip: clip to a scallop-bottomed rect, lay the band gradient,
  // rows of feather-tip discs at the band seams, separations, tip shading
  const strip = (reg, stops, seams, sepAlpha) => {
    const [x, y, w, h] = rr(reg);
    const R = w / 15;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y + h - R);
    for (let i = 14; i >= 0; i--) {
      ctx.arc(x + (i + 0.5) * (w / 15), y + h - R, R, 0, Math.PI, false);
    }
    ctx.closePath();
    ctx.clip();
    let g = ctx.createLinearGradient(0, y, 0, y + h);
    for (const [p, col] of stops) g.addColorStop(p, col);
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    // each seam: a row of feather tips from the band above lapping over
    for (const [p, col] of seams) {
      ctx.fillStyle = col;
      for (let k = 0; k < 16; k++) {
        ctx.beginPath();
        ctx.arc(x + (k + 0.5) * (w / 16), y + h * p - 5, 9, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // feather separations, slightly raked the way the vanes lie
    ctx.strokeStyle = `rgba(12,14,36,${sepAlpha})`;
    ctx.lineWidth = 1.6;
    for (let sx = x + 6; sx < x + w; sx += 15) {
      ctx.beginPath();
      ctx.moveTo(sx, y + h * 0.30);
      ctx.lineTo(sx - 7, y + h);
      ctx.stroke();
    }
    // the outer span runs darker toward the tip
    g = ctx.createLinearGradient(x, 0, x + w, 0);
    g.addColorStop(0, 'rgba(8,12,40,0)');
    g.addColorStop(0.62, 'rgba(8,12,40,0)');
    g.addColorStop(1, 'rgba(8,12,40,0.30)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
  };

  // covert rows: scarlet shoulder, the clean yellow median band, greening
  // into the blue greater coverts at the trailing edge
  strip(REG.covert, [
    [0.00, '#e03a1c'], [0.30, '#d63114'], [0.40, '#e8721c'],
    [0.48, '#f4c122'], [0.60, '#f6ce38'], [0.68, '#8aa832'],
    [0.78, '#3f9a68'], [0.90, '#2f6ec6'], [1.00, '#2456a8'],
  ], [[0.42, '#d63114'], [0.66, '#f2c62e']], 0.16);

  // greater coverts into the deep blue secondaries
  strip(REG.second, [
    [0.00, '#3a9a70'], [0.16, '#2e78ac'], [0.32, '#2b5fc0'],
    [0.62, '#20449a'], [0.85, '#1a3880'], [1.00, '#16306e'],
  ], [[0.18, '#3a9a70']], 0.28);

  // one primary: lighter leading vane, dark shaft, deep navy trailing vane
  {
    const [x, y, w, h] = rr(REG.prim);
    let g = ctx.createLinearGradient(x, 0, x + w, 0);
    g.addColorStop(0.00, '#3260c0');
    g.addColorStop(0.40, '#2750a8');
    g.addColorStop(0.46, '#0e1c40');
    g.addColorStop(0.52, '#22449c');
    g.addColorStop(1.00, '#162f6a');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, 'rgba(120,170,255,0.12)');
    g.addColorStop(0.5, 'rgba(4,8,24,0)');
    g.addColorStop(1, 'rgba(4,8,24,0.42)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
  }

  // one tail feather: scarlet vanes round a dark shaft, dipped blue at the tip
  {
    const [x, y, w, h] = rr(REG.tail);
    let g = ctx.createLinearGradient(x, 0, x + w, 0);
    g.addColorStop(0.00, '#c22c16');
    g.addColorStop(0.44, '#dc3820');
    g.addColorStop(0.50, '#6e150b');
    g.addColorStop(0.56, '#dc3820');
    g.addColorStop(1.00, '#b02412');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0.00, 'rgba(255,190,140,0.10)');
    g.addColorStop(0.66, 'rgba(46,86,210,0)');
    g.addColorStop(0.80, 'rgba(44,80,205,0.85)');
    g.addColorStop(1.00, 'rgba(26,48,140,0.95)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
  }

  // the upper mandible: horn ivory along the culmen, the black wedge either
  // side of the base, grey toward the cutting edge
  {
    const [x, y, w, h] = rr(REG.bill);
    let g = ctx.createLinearGradient(x, 0, x + w, 0);
    g.addColorStop(0.00, '#cabb9e');
    g.addColorStop(0.30, '#e9ddc4');
    g.addColorStop(0.75, '#e2d5ba');
    g.addColorStop(1.00, '#c9bda2');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0.00, 'rgba(255,250,235,0.25)');
    g.addColorStop(0.55, 'rgba(70,58,48,0.05)');
    g.addColorStop(1.00, 'rgba(56,44,36,0.45)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#26201b';
    ctx.beginPath();
    ctx.moveTo(x, y + h * 0.48);
    ctx.quadraticCurveTo(x + w * 0.24, y + h * 0.56, x + w * 0.30, y + h * 0.78);
    ctx.quadraticCurveTo(x + w * 0.26, y + h, x + w * 0.20, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
    ctx.fill();
  }

  // the dark corner: lower mandible, legs, everything black horn
  {
    const [x, y, w, h] = rr(REG.dark);
    const g = ctx.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, '#2a2320');
    g.addColorStop(1, '#1c1613');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
  }

  const map = new THREE.CanvasTexture(cv);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

// ------------------------------------------------------------- geometry
// finish a part: indexed positions + uvs + the per-vertex flap weight
function partGeo(pos, uv, idx, wing) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aWing', new THREE.Float32BufferAttribute(wing, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// park a stock primitive's whole UV set on one painted spot
function parkUv(geo, u, v) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u, v);
  return geo;
}

function wingFlag(geo, k) {
  const n = geo.attributes.position.count;
  geo.setAttribute('aWing', new THREE.BufferAttribute(new Float32Array(n).fill(k), 1));
  return geo;
}

// sweep a superelliptical rib along a spine held in the x = 0 plane; the
// lateral axis is therefore always pure x, and `up` picks which side of the
// travel direction counts as the bird's up (the bill loft dives, the body
// runs level nose-to-tail).
function loft(o) {
  const N = o.n, NR = o.ring;
  const pos = [], uv = [], idx = [], wing = [];
  const P = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    P.push(new THREE.Vector3(0, o.py(t), o.pz(t)));
  }
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const a = P[Math.max(0, i - 1)], b = P[Math.min(N, i + 1)];
    const F = b.clone().sub(a).normalize();
    const uy = o.up * F.z, uz = -o.up * F.y; // perpendicular to travel, up-ish
    const hw = o.hw(t), hh = o.hh(t), e = 2 / o.e;
    for (let j = 0; j <= NR; j++) {
      const th = (j / NR) * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
      const ry = hh * Math.sign(c) * Math.pow(Math.abs(c), e);
      const rx = hw * Math.sign(s) * Math.pow(Math.abs(s), e);
      pos.push(rx, P[i].y + uy * ry, P[i].z + uz * ry);
      const fold = 1 - Math.abs((2 * j) / NR - 1); // 0 spine, 1 keel — both flanks share paint
      uv.push(...o.uv(fold, t));
      wing.push(0);
    }
  }
  const RW = NR + 1;
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < NR; j++) {
      const a = i * RW + j, b = (i + 1) * RW + j, c = b + 1, d = a + 1;
      if (o.flip) idx.push(a, c, b, a, d, c);
      else idx.push(a, b, c, a, c, d);
    }
  }
  return partGeo(pos, uv, idx, wing);
}

// a grid of quads: rows run the chord, cols run the span. Winding is fixed
// up by checking the first face — the mirrored wing would otherwise come
// out lit from underneath.
function gridGeo(verts, cols, rows, uvs, wings) {
  const idx = [];
  const at = (r, k) => r * (cols + 1) + k;
  // face the sheet upward: test the first quad's winding
  const p = verts;
  const a = at(0, 0) * 3, b = at(0, 1) * 3, c = at(1, 1) * 3;
  const abx = p[b] - p[a], abz = p[b + 2] - p[a + 2];
  const acx = p[c] - p[a], acz = p[c + 2] - p[a + 2];
  const upY = abz * acx - abx * acz; // y of (ab x ac)
  for (let r = 0; r < rows; r++) {
    for (let k = 0; k < cols; k++) {
      const A = at(r, k), B = at(r, k + 1), C = at(r + 1, k + 1), D = at(r + 1, k);
      if (upY >= 0) idx.push(A, B, C, A, C, D);
      else idx.push(A, C, B, A, D, C);
    }
  }
  return partGeo(verts, uvs, idx, wings);
}

export function buildParrotFlock(count, rand) {
  // ---- proportions. Nose toward +z, up +y, wings spanning +-x; the brain
  // composes YXZ eulers on top of exactly this frame.
  const ROOT_X = 0.028, TIP_X = 0.356;

  // body spine, crown to tail root: the deep chest, the near-absent neck
  const bz = curve([[0, 0.135], [0.10, 0.112], [0.22, 0.075], [0.38, 0.030],
    [0.55, -0.020], [0.72, -0.062], [0.86, -0.092], [1, -0.115]]);
  const by = curve([[0, 0.052], [0.08, 0.052], [0.16, 0.044], [0.28, 0.026],
    [0.42, 0.010], [0.58, 0.000], [0.74, -0.002], [0.88, 0.002], [1, 0.008]]);
  const bhw = curve([[0, 0.004], [0.06, 0.026], [0.12, 0.034], [0.20, 0.033],
    [0.28, 0.031], [0.40, 0.040], [0.52, 0.043], [0.64, 0.038], [0.78, 0.028],
    [0.90, 0.016], [1, 0.002]]);
  const bhh = curve([[0, 0.005], [0.06, 0.030], [0.12, 0.040], [0.20, 0.038],
    [0.28, 0.036], [0.40, 0.048], [0.52, 0.052], [0.64, 0.046], [0.78, 0.032],
    [0.90, 0.018], [1, 0.002]]);

  const body = loft({
    n: 22, ring: 16, e: 2.2, up: -1, flip: false,
    py: by, pz: bz, hw: bhw, hh: bhh,
    uv: (fold, t) => uvIn(REG.body, fold, t),
  });

  // ---- the bill: a deep hooked upper mandible diving past a black lower
  // cup. The loft spine starts buried in the forehead and curls to a tip
  // below the chin, the way the real culmen sweeps.
  const ubY = curve([[0, 0.048], [0.18, 0.046], [0.36, 0.038], [0.52, 0.026],
    [0.66, 0.012], [0.78, -0.002], [0.90, -0.014], [1, -0.022]]);
  const ubZ = curve([[0, 0.118], [0.18, 0.140], [0.36, 0.158], [0.52, 0.170],
    [0.66, 0.177], [0.78, 0.178], [0.90, 0.172], [1, 0.165]]);
  const ubW = curve([[0, 0.020], [0.2, 0.019], [0.4, 0.016], [0.6, 0.012],
    [0.8, 0.007], [0.92, 0.004], [1, 0.0015]]);
  const ubH = curve([[0, 0.024], [0.2, 0.023], [0.4, 0.019], [0.6, 0.014],
    [0.8, 0.009], [0.92, 0.005], [1, 0.0015]]);
  const upperBill = loft({
    n: 10, ring: 10, e: 1.8, up: 1, flip: true,
    py: ubY, pz: ubZ, hw: ubW, hh: ubH,
    uv: (fold, t) => uvIn(REG.bill, t, fold),
  });

  const lbY = curve([[0, 0.006], [0.4, 0.002], [0.75, -0.001], [1, -0.001]]);
  const lbZ = curve([[0, 0.110], [0.4, 0.130], [0.75, 0.146], [1, 0.157]]);
  const lbW = curve([[0, 0.017], [0.4, 0.014], [0.75, 0.009], [1, 0.002]]);
  const lbH = curve([[0, 0.013], [0.4, 0.011], [0.75, 0.007], [1, 0.002]]);
  const lowerBill = loft({
    n: 6, ring: 8, e: 1.9, up: 1, flip: true,
    py: lbY, pz: lbZ, hw: lbW, hh: lbH,
    uv: () => uvIn(REG.dark, 0.5, 0.5),
  });

  // ---- eyes: small dark domes sitting in the painted face patch
  const eyes = [];
  for (const side of [1, -1]) {
    const eye = new THREE.SphereGeometry(0.0058, 8, 6);
    eye.translate(0.0285 * side, 0.055, 0.118);
    parkUv(eye, ...uvIn(REG.dark, 0.5, 0.5));
    wingFlag(eye, 0);
    eyes.push(eye);
  }

  // ---- legs: tiny and dark, tucked against the belly
  const legs = [];
  for (const side of [1, -1]) {
    const leg = new THREE.CapsuleGeometry(0.0045, 0.022, 3, 6);
    leg.rotateX(1.15);
    leg.translate(0.016 * side, -0.044, 0.008);
    parkUv(leg, ...uvIn(REG.dark, 0.5, 0.5));
    wingFlag(leg, 0);
    legs.push(leg);
  }

  // ---- wings. The planform: broad arm, hand sweeping back to the pointed
  // tip. Two stacked card rows carry the covert bands and the secondaries;
  // six separate blades fan out of the hand as primaries.
  const zLE = curve([[0, 0.060], [0.3, 0.058], [0.55, 0.048], [0.75, 0.020], [1, -0.040]]);
  const zTE = curve([[0, -0.078], [0.35, -0.086], [0.6, -0.080], [0.8, -0.062], [1, -0.046]]);
  const yD = (s) => 0.036 + 0.026 * Math.pow(s, 1.3);
  const spanX = (s) => ROOT_X + s * (TIP_X - ROOT_X);
  // the flap weight: 0 at the shoulder grading to 1 at the tip, so the beat
  // bends the wing down its length instead of hinging it like cardboard
  const gradeAt = (x) => Math.pow(
    THREE.MathUtils.clamp((Math.abs(x) - 0.024) / (TIP_X - 0.024), 0, 1), 0.85);

  const sheet = (side, o) => {
    const pos = [], uv = [], wings = [];
    for (let r = 0; r <= o.rows; r++) {
      const cf = r / o.rows;
      for (let k = 0; k <= o.cols; k++) {
        const sf = k / o.cols;
        const s = o.s0 + sf * (o.s1 - o.s0);
        const c = o.c0 + cf * (o.c1 - o.c0);
        const x = spanX(s) * side;
        const z = THREE.MathUtils.lerp(zLE(s), zTE(s), c);
        const y = yD(s) + 0.008 * Math.sin(Math.PI * c) * (1 - 0.5 * s) + o.lift(cf);
        pos.push(x, y, z);
        uv.push(...uvIn(o.reg, sf, cf));
        wings.push(gradeAt(x));
      }
    }
    return gridGeo(pos, o.cols, o.rows, uv, wings);
  };

  // a single feather blade: quad strip from root to tip, tapering to a point
  const blade = (root, tip, halfW, o) => {
    const rows = 4;
    const dx = tip[0] - root[0], dz = tip[2] - root[2];
    const L = Math.hypot(dx, dz) || 1;
    const px = -dz / L, pz = dx / L;
    const pos = [], uv = [], wings = [];
    for (let r = 0; r <= rows; r++) {
      const l = r / rows;
      const cx = root[0] + dx * l, cz = root[2] + dz * l;
      const cy = root[1] + (tip[1] - root[1]) * l + (o.curl || 0) * l * l;
      const w = halfW(l);
      for (let k = -1; k <= 1; k++) {
        pos.push(cx + px * w * k, cy + (o.sag || 0) * Math.abs(k) * w, cz + pz * w * k);
        uv.push(...uvIn(o.reg, (k + 1) / 2, l));
        wings.push(o.wing !== undefined ? o.wing : Math.min(1.15, gradeAt(cx) * 1.06 + 0.03));
      }
    }
    return gridGeo(pos, 2, rows, uv, wings);
  };

  const primW = curve([[0, 0.014], [0.4, 0.016], [0.8, 0.010], [1, 0.004]]);
  // where each primary root sits on the hand, and where its tip lands —
  // the fan that gives the wingtip its fingered look
  const primTips = [
    [0.235, -0.128], [0.268, -0.122], [0.298, -0.112],
    [0.324, -0.096], [0.344, -0.075], [0.356, -0.048],
  ];

  const wingParts = [];
  for (const side of [1, -1]) {
    // scarlet shoulder + yellow band + greater coverts, stacked just proud
    wingParts.push(sheet(side, {
      s0: 0, s1: 0.62, c0: 0, c1: 0.55, cols: 7, rows: 2,
      lift: (cf) => 0.0042 * (1 - 0.5 * cf), reg: REG.covert,
    }));
    // the secondaries beneath, running to the trailing edge
    wingParts.push(sheet(side, {
      s0: 0, s1: 0.68, c0: 0.30, c1: 1.0, cols: 7, rows: 2,
      lift: () => 0, reg: REG.second,
    }));
    // six primaries out of the hand
    for (let k = 0; k < 6; k++) {
      const sr = 0.55 + k * 0.062;
      const root = [spanX(sr) * side, yD(sr) - 0.0025, zLE(sr) - 0.005];
      const tipS = (primTips[k][0] - ROOT_X) / (TIP_X - ROOT_X);
      const tip = [primTips[k][0] * side, yD(Math.min(tipS, 1)) + 0.006, primTips[k][1]];
      wingParts.push(blade(root, tip, (l) => primW(l), { reg: REG.prim, curl: 0.006 }));
    }
  }

  // ---- the tail: three graduated pairs, central feathers longest, each
  // pair stepping shorter and swinging wider, tips drooping a little
  const tailW = curve([[0, 0.010], [0.4, 0.013], [0.8, 0.009], [1, 0.003]]);
  const tailParts = [];
  const tailPairs = [
    { len: 0.235, yaw: 0.000, dx: 0.005, drop: 0.030 },
    { len: 0.185, yaw: 0.125, dx: 0.014, drop: 0.022 },
    { len: 0.135, yaw: 0.260, dx: 0.024, drop: 0.015 },
  ];
  for (let p = 0; p < tailPairs.length; p++) {
    const tp = tailPairs[p];
    for (const side of [1, -1]) {
      const root = [tp.dx * side, 0.006 - p * 0.0022, -0.098];
      const tip = [
        (tp.dx + Math.sin(tp.yaw) * tp.len) * side,
        root[1] - tp.drop,
        root[2] - Math.cos(tp.yaw) * tp.len,
      ];
      const wScale = 1 - p * 0.12;
      tailParts.push(blade(root, tip, (l) => tailW(l) * wScale,
        { reg: REG.tail, wing: 0 }));
    }
  }

  const geo = mergeGeometries(
    [body, upperBill, lowerBill, ...eyes, ...legs, ...wingParts, ...tailParts]
      .map((g) => g.toNonIndexed()));

  // per-instance beat phase, beat-rate jitter, and the flap amplitude the
  // brain eases (1 crossing a gap, ~0 folded in the crown)
  const phases = new Float32Array(count), rates = new Float32Array(count);
  const flaps = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    phases[i] = rand() * Math.PI * 2;
    rates[i] = rand() * 4;
  }
  geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
  geo.setAttribute('aRate', new THREE.InstancedBufferAttribute(rates, 1));
  const flapAttr = new THREE.InstancedBufferAttribute(flaps, 1);
  flapAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aFlap', flapAttr);

  const mat = new THREE.MeshStandardMaterial({
    map: parrotTexture(),
    side: THREE.DoubleSide,
    roughness: 0.85,
    alphaTest: 0.35, // the scalloped trailing edges clip clean
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.vertexShader = `
      uniform float uTime;
      attribute float aPhase;
      attribute float aRate;
      attribute float aFlap;
      attribute float aWing;
    ` + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      {
        // the beat rolls down the span: the weight grades root to tip, so
        // the wing bends alive instead of hinging, and the primaries lag a
        // hair behind the wrist.
        float beat = sin(uTime * (12.0 + aRate) + aPhase - aWing * 0.9);
        float aBeat = beat * (0.10 + 1.05 * aFlap) * aWing - 0.10 * aWing;
        float px = transformed.x;
        vec3 fly = transformed;
        fly.y += abs(px) * sin(aBeat);
        fly.x = px * cos(aBeat);
        // as aFlap dies every feather is drawn onto the flank: swept back
        // along the body, the chord fan tipped over so leading edge rides
        // high on the back and trailing edge drapes down the side — the
        // folded wing reads as a shell over the flank, tips crossed at the
        // rump. Only the wing verts carry weight, so the bird itself holds.
        float fold = 1.0 - smoothstep(0.02, 0.32, aFlap);
        float rig = smoothstep(0.02, 0.28, aWing);
        vec3 tuck = vec3(
          sign(px) * (0.034 + 0.06 * abs(px)),
          0.046 - 0.16 * abs(px) + 0.15 * transformed.y + 0.30 * transformed.z,
          0.030 - 0.78 * abs(px) + 0.10 * transformed.z);
        transformed = mix(fly, tuck, fold * rig);
      }`
    );
  };
  mat.customProgramCacheKey = () => 'parrot-v2';

  return { geo, mat, flaps, flapAttr };
}
