// The eclectus parrot (Eclectus roratus polychloros, the New Guinea
// red-sided race) as an asset: an instanced bird per SEX, because no parrot
// on earth is dimorphic like this one — the cock bird bright emerald with
// red flanks, blue primaries and a candy-corn orange-and-yellow bill, the
// hen scarlet with a blue-violet breast band, a blue eye ring and an
// all-black bill. Each sex is one instanced draw call with a vertex-shader
// beat, grown from real parts: a swept body loft with the big head and
// almost no neck, a small smoothly-curved bill, wings built as overlapping
// feather rows with a separate underwing-lining sheet (red under the male,
// violet under the hen — the flash you actually see from below), six
// primaries out of a short round hand, and the stubby square tail that
// makes the silhouette a bullet, nothing like a macaw's streamer.
// parrots.js owns the roost-to-roost brain and the calling.
//
// You never get to study one. They cross gaps between kapok crowns at
// eight metres a second, twelve metres over your head, and what has to
// read from below is the silhouette and the livery: the short-tailed
// heavy-headed dart, green going one way and scarlet the other.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { uniforms } from '../core/env.js';
import { mulberry32 } from '../core/rng.js';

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
// One canvas per sex, every part of the bird quoting its own painted region.
// The left half is the body (u runs spine over the flank to the keel, v runs
// crown to rump — both flanks sample the same paint, so the livery is
// symmetric for free). The right half holds the wing rows, one primary,
// one tail feather, the bill, a dark corner for legs and mandible, and the
// underwing-lining strip along the bottom.
const REG = {
  body:   [0.000, 0.000, 0.480, 1.000],
  covert: [0.500, 0.020, 1.000, 0.260],
  second: [0.500, 0.300, 1.000, 0.560],
  prim:   [0.640, 0.620, 0.740, 1.000],
  tail:   [0.500, 0.620, 0.620, 1.000],
  bill:   [0.780, 0.600, 0.980, 0.780],
  dark:   [0.860, 0.840, 0.940, 0.920],
  // the lining starts at 0.75: any further left and its red overpaints the
  // primary region's tip rows (prim runs to x 0.74, y 1.0) — that was once
  // a set of red-tipped flight feathers no eclectus ever wore. The fold
  // shader also picks lining verts out by u > 0.75, v < 0.06; keep them true.
  lining: [0.750, 0.940, 0.995, 0.995],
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

// the two liveries, region by region. Worked from the field marks: the male
// all greens with the red side-flash and blue flight feathers, the hen all
// reds with the violet breast band; polychloros hens carry no yellow at all,
// so her tail runs out through orange-red, not the nominate's yellow tip.
const LIVERY = {
  male: {
    body: [
      [0.00, '#54cc3c'], [0.10, '#40bd31'], [0.30, '#2ea82b'],
      [0.55, '#259d28'], [0.78, '#219329'], [1.00, '#239536'],
    ],
    // per-feather edging: rim colour above and below the two-tone split
    // (the male has no split, so both rims match), plus the light kiss
    // painted just inside each rim
    edge: 'rgba(8,56,16,0.28)', edge2: 'rgba(8,56,16,0.28)',
    edgeHi: 'rgba(214,246,150,0.15)',
    // shaft-streak grain, [light, dark]: hackles on the head, softer body
    shaftHead: ['rgba(220,255,150,0.32)', 'rgba(10,66,18,0.22)'],
    shaftBody: ['rgba(198,240,126,0.14)', 'rgba(8,54,16,0.18)'],
    chin: 'rgba(12,60,16,0.22)',
    flank: '#d92b1e',           // the red side-flash at the wing bend
    band: null, shoulder: null,
    iris: '#6b3a12', eyeRing: null,      // his eye reads dark, no ring
    covert: {
      stops: [[0.00, '#29a42c'], [0.55, '#1f9428'], [0.78, '#1f8f36'], [1.00, '#218a4c']],
      rows: [[0.30, '#25a02c'], [0.56, '#1e9128'], [0.82, '#1e8b3a']],
      shaft: 'rgba(210,246,160,0.14)', sep: 0.15,
    },
    second: {
      stops: [[0.00, '#1f9130'], [0.30, '#1e8748'], [0.55, '#22629e'],
        [0.80, '#2350b4'], [1.00, '#1e429c']],
      rows: [[0.30, '#1e8b44']],
      shaft: 'rgba(190,205,250,0.13)', sep: 0.22,
    },
    prim: ['#2f61c8', '#2750a8', '#101f52', '#2247a4', '#14245e'],
    tail: {
      vanes: ['#1f9130', '#28a238', '#0e4a1c', '#28a238', '#2456a8'],
      tip: ['rgba(232,230,176,0.85)', 'rgba(238,236,190,0.95)'],   // creamy pale tip
    },
    // candy-corn: coral at the cere, unmistakably yellow at the tip
    bill: [
      [0.00, '#dd5a1d'], [0.30, '#ee7d24'], [0.55, '#f49c30'],
      [0.75, '#f4c455'], [0.90, '#f8e284'], [1.00, '#fbf1ac'],
    ],
    billGloss: 'rgba(255,248,225,0.24)',
    lining: ['#d92b1e', '#a81f16'],
  },
  female: {
    // the two-tone hen: crimson head and upper breast breaking over a
    // wine-dark maroon mantle by a third of the way down — the split is
    // her whole field mark and lives in these stops
    body: [
      [0.00, '#e42433'], [0.13, '#dd2130'], [0.22, '#c71d2b'],
      [0.32, '#8a1520'], [0.60, '#74111b'], [0.82, '#6d111b'], [1.00, '#7a131e'],
    ],
    edge: 'rgba(70,7,12,0.26)', edge2: 'rgba(34,3,8,0.42)',
    edgeHi: 'rgba(255,124,102,0.13)',
    shaftHead: ['rgba(255,148,112,0.35)', 'rgba(102,10,16,0.25)'],
    shaftBody: ['rgba(238,90,76,0.11)', 'rgba(46,5,12,0.24)'],
    chin: 'rgba(80,10,14,0.45)',
    flank: null,
    // the blue-violet band across the lower breast and belly, and the
    // second blue: bright cobalt at the shoulder where the wing bends
    band: '#3f3cb4', shoulder: '#2456e2',
    iris: '#ece5bd', eyeRing: '#5a63d8',
    covert: {
      stops: [[0.00, '#8e161f'], [0.50, '#7c131c'], [0.80, '#6f1626'], [1.00, '#511e58']],
      rows: [[0.30, '#86151e'], [0.56, '#78121b'], [0.82, '#6d1420']],
      shaft: 'rgba(255,150,120,0.10)', sep: 0.18,
    },
    second: {
      stops: [[0.00, '#7c141d'], [0.30, '#651a30'], [0.55, '#38308e'],
        [0.80, '#2b2a86'], [1.00, '#232470']],
      rows: [[0.30, '#6e1728']],
      shaft: 'rgba(190,190,240,0.12)', sep: 0.24,
    },
    prim: ['#3a3fa8', '#333a9c', '#12143e', '#2c3190', '#181c56'],
    tail: {
      vanes: ['#8e161f', '#a81c22', '#4e0b10', '#a81c22', '#7f1a20'],
      tip: ['rgba(224,74,40,0.75)', 'rgba(232,88,44,0.92)'],       // orange-red, no yellow
    },
    bill: [
      [0.00, '#232126'], [0.40, '#2a272d'], [0.75, '#211f25'], [1.00, '#19171c'],
    ],
    // black horn only gloss can separate from black shadow
    billGloss: 'rgba(178,188,214,0.34)',
    lining: ['#3d43b4', '#2a2f8e'],
  },
};

function eclectusTexture(sex) {
  const L = LIVERY[sex];
  // 1024, not 512: the grain below is the whole point of the skin, and at
  // 512 a one-pixel shaft stroke is wider than the feather it draws. Painted
  // once per sex at build, so the cost is a boot-time blink.
  const S = 1024;
  const px = S / 512; // stroke widths and radii were reasoned in 512-space
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d');
  const rr = (r) => [r[0] * S, r[1] * S, (r[2] - r[0]) * S, (r[3] - r[1]) * S];

  // ---- body: the livery down the spine, shaded round the girth
  {
    const [bx, by, bw, bh] = rr(REG.body);
    ctx.save();
    ctx.beginPath();
    ctx.rect(bx, by, bw, bh);
    ctx.clip(); // the feather arcs and grain stay off the neighbouring regions
    let g = ctx.createLinearGradient(0, by, 0, by + bh);
    for (const [p, col] of L.body) g.addColorStop(p, col);
    ctx.fillStyle = g;
    ctx.fillRect(bx, by, bw, bh);
    // lit along the spine, shaded under the keel
    g = ctx.createLinearGradient(bx, 0, bx + bw, 0);
    g.addColorStop(0.00, 'rgba(255,246,190,0.13)');
    g.addColorStop(0.35, 'rgba(0,0,0,0)');
    g.addColorStop(0.75, 'rgba(10,14,8,0.10)');
    g.addColorStop(1.00, 'rgba(8,10,6,0.34)');
    ctx.fillStyle = g;
    ctx.fillRect(bx, by, bw, bh);
    // the hen's breast band: blue-violet across the underside, soft-edged,
    // fading out before the vent so the undertail runs red again. Painted in
    // two passes — the vertical gradient sets the band, then a horizontal
    // wash of the mantle red feathers its spine-side edge.
    if (L.band) {
      const band = ctx.createLinearGradient(0, by + bh * 0.28, 0, by + bh * 0.70);
      band.addColorStop(0.00, 'rgba(59,63,174,0)');
      band.addColorStop(0.20, L.band);
      band.addColorStop(0.72, L.band);
      band.addColorStop(1.00, 'rgba(59,63,174,0)');
      ctx.fillStyle = band;
      ctx.fillRect(bx + bw * 0.44, by + bh * 0.28, bw * 0.56, bh * 0.42);
      const edge = ctx.createLinearGradient(bx + bw * 0.44, 0, bx + bw * 0.60, 0);
      edge.addColorStop(0, '#821420');
      edge.addColorStop(1, 'rgba(130,20,32,0)');
      ctx.fillStyle = edge;
      ctx.fillRect(bx + bw * 0.44, by + bh * 0.28, bw * 0.16, bh * 0.42);
    }
    // the male's red side-flash, tucked where the folded wing bends
    if (L.flank) {
      ctx.save();
      ctx.translate(bx + bw * 0.66, by + bh * 0.46);
      const fg = ctx.createRadialGradient(0, 0, 2, 0, 0, bw * 0.16);
      fg.addColorStop(0, L.flank);
      fg.addColorStop(0.6, L.flank);
      fg.addColorStop(1, 'rgba(217,43,30,0)');
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.ellipse(0, 0, bw * 0.16, bh * 0.115, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    // contour-feather scalloping: lapped rows, tight hackles at the nape
    // swelling into broad body feathers by the rump, each tip a dark rim
    // with a light kiss just inside it. On the hen the maroon zone takes
    // the heavier rim (edge2): dark edging on wine-dark feathers is what
    // her folded back reads as up close.
    for (let row = 0; row < 30; row++) {
      const p = 0.10 + row * 0.0305;
      const y = by + bh * p;
      const r = (5.5 + 13 * p) * px;
      const cols = Math.max(8, Math.round(bw / (r * 1.7)));
      const off = (row % 2) * 0.5;
      ctx.lineWidth = 1.5 * px;
      for (let k = 0; k <= cols; k++) {
        const x = bx + ((k + off) / cols) * bw;
        ctx.strokeStyle = p > 0.34 ? L.edge2 : L.edge;
        ctx.beginPath();
        ctx.arc(x, y - r * 0.55, r, 0.22 * Math.PI, 0.78 * Math.PI);
        ctx.stroke();
        ctx.strokeStyle = L.edgeHi;
        ctx.beginPath();
        ctx.arc(x, y - r * 0.55 - 1.8 * px, r, 0.32 * Math.PI, 0.68 * Math.PI);
        ctx.stroke();
      }
    }
    // feather-shaft grain: thousands of short strokes raked toward the rump
    // and fanned a little toward the keel, half light, half dark. The PRNG
    // is a fixed-seed mulberry32, never the world's rand() — both sexes
    // paint the same grain and the seed stream never hears about it.
    const rng = mulberry32(2281);
    const grain = (n, fy0, fy1, len, pair) => {
      ctx.lineWidth = 1.1 * px;
      for (let i = 0; i < n; i++) {
        const fx = rng(), fy = fy0 + rng() * (fy1 - fy0);
        const ang = Math.PI / 2 + (fx - 0.5) * 0.8 + (rng() - 0.5) * 0.4;
        const l = len * (0.6 + rng() * 0.8) * px;
        const gx = bx + fx * bw, gy = by + fy * bh;
        ctx.strokeStyle = pair[rng() < 0.5 ? 0 : 1];
        ctx.beginPath();
        ctx.moveTo(gx, gy);
        ctx.lineTo(gx + Math.cos(ang) * l, gy + Math.sin(ang) * l);
        ctx.stroke();
      }
    };
    grain(1500, 0.10, 0.99, 9, L.shaftBody);
    // the head hackles: shorter, denser, brighter — the saturated cap the
    // reference wears on crown and cheeks
    grain(750, 0.015, 0.24, 6, L.shaftHead);
    // dark chin under the bill root
    ctx.fillStyle = L.chin;
    ctx.beginPath();
    ctx.ellipse(bx + bw * 0.96, by + bh * 0.022, bw * 0.15, bh * 0.034, 0, 0, Math.PI * 2);
    ctx.fill();
    // the eye: no macaw face patch here — feathers run to the eye. Painted
    // at fold 0.50, t 0.087: dead behind the glass dome the geometry parks
    // at (±0.030, 0.053, 0.112), and WIDER than the dome, so the pale iris
    // rims the dark glass and the hen's thin blue orbital ring rims the
    // iris. The cock's ring is bare skin the colour of the surrounding
    // green, so he gets none — his eye stays dark.
    const ex = bx + bw * 0.500, ey = by + bh * 0.087;
    if (L.eyeRing) {
      ctx.strokeStyle = L.eyeRing;
      ctx.lineWidth = 2.8 * px;
      ctx.beginPath(); ctx.arc(ex, ey, 13.5 * px, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.fillStyle = L.iris;
    ctx.beginPath(); ctx.arc(ex, ey, 11.5 * px, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(24,16,10,0.85)';
    ctx.lineWidth = 1.4 * px;
    ctx.beginPath(); ctx.arc(ex, ey, 11.7 * px, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#171008';
    ctx.beginPath(); ctx.arc(ex, ey, 6 * px, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath(); ctx.arc(ex - 2 * px, ey - 2 * px, 1.4 * px, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  // a feather strip: clip to a scallop-bottomed rect, lay the band gradient,
  // then the covert rows — each row a run of lapped feather-tip discs, every
  // disc rimmed dark below with a light kiss inside, so the folded wing
  // reads as layered feathers instead of a printed band — then separations,
  // shafts, and the darkening out toward the span
  const strip = (reg, band, shoulder) => {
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
    for (const [p, col] of band.stops) g.addColorStop(p, col);
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    // the lapped rows
    for (let ri = 0; ri < band.rows.length; ri++) {
      const [p, col] = band.rows[ri];
      const r2 = w / 16;
      const off = (ri % 2) * 0.5;
      for (let k = -1; k < 17; k++) {
        const fx = x + (k + 0.5 + off) * (w / 16);
        const fy = y + h * p - r2 * 0.7;
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(fx, fy, r2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = `rgba(8,12,20,${band.sep + 0.10})`;
        ctx.lineWidth = 1.6 * px;
        ctx.beginPath();
        ctx.arc(fx, fy, r2, 0.15 * Math.PI, 0.85 * Math.PI);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.10)';
        ctx.beginPath();
        ctx.arc(fx, fy, r2 - 1.8 * px, 0.28 * Math.PI, 0.72 * Math.PI);
        ctx.stroke();
      }
    }
    // the hen's cobalt shoulder: bright blue at the wing bend, the second
    // place her blue reads from a perch (the breast band is the first).
    // Painted over the rows — the patch is clean-edged on the bird — and
    // before the separations, so it still reads feathered.
    if (shoulder) {
      const sg = ctx.createRadialGradient(x + w * 0.08, y + h * 0.16, 2,
        x + w * 0.08, y + h * 0.16, w * 0.20);
      sg.addColorStop(0, shoulder);
      sg.addColorStop(0.55, shoulder);
      sg.addColorStop(1, 'rgba(36,86,226,0)');
      ctx.fillStyle = sg;
      ctx.fillRect(x, y, w * 0.32, h * 0.55);
    }
    // feather separations, slightly raked the way the vanes lie
    ctx.strokeStyle = `rgba(8,12,20,${band.sep})`;
    ctx.lineWidth = 1.6 * px;
    for (let sx = x + 6 * px; sx < x + w; sx += 15 * px) {
      ctx.beginPath();
      ctx.moveTo(sx, y + h * 0.30);
      ctx.lineTo(sx - 7 * px, y + h);
      ctx.stroke();
    }
    // a pale shaft up each vane — the glint that says feather, not cloth
    ctx.strokeStyle = band.shaft;
    ctx.lineWidth = 1.0 * px;
    for (let sx = x + 13.5 * px; sx < x + w; sx += 15 * px) {
      ctx.beginPath();
      ctx.moveTo(sx, y + h * 0.34);
      ctx.lineTo(sx - 6 * px, y + h * 0.96);
      ctx.stroke();
    }
    // the outer span runs darker toward the tip
    g = ctx.createLinearGradient(x, 0, x + w, 0);
    g.addColorStop(0, 'rgba(6,10,24,0)');
    g.addColorStop(0.62, 'rgba(6,10,24,0)');
    g.addColorStop(1, 'rgba(6,10,24,0.30)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
  };

  strip(REG.covert, L.covert, L.shoulder);
  strip(REG.second, L.second, null);

  // one primary: lighter leading vane, dark shaft, deep trailing vane
  {
    const [x, y, w, h] = rr(REG.prim);
    let g = ctx.createLinearGradient(x, 0, x + w, 0);
    g.addColorStop(0.00, L.prim[0]);
    g.addColorStop(0.40, L.prim[1]);
    g.addColorStop(0.46, L.prim[2]);
    g.addColorStop(0.52, L.prim[3]);
    g.addColorStop(1.00, L.prim[4]);
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, 'rgba(140,170,255,0.12)');
    g.addColorStop(0.5, 'rgba(4,8,24,0)');
    g.addColorStop(1, 'rgba(4,8,24,0.42)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    // a light edge up the shaft and barbs raked back off it, so the blade
    // reads vaned when the beat sweeps it close overhead
    ctx.strokeStyle = 'rgba(180,200,255,0.20)';
    ctx.lineWidth = 1.2 * px;
    ctx.beginPath();
    ctx.moveTo(x + w * 0.435, y);
    ctx.lineTo(x + w * 0.46, y + h * 0.97);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(6,10,28,0.22)';
    ctx.lineWidth = 1.0 * px;
    for (let i = 0; i < 24; i++) {
      const yy = y + h * (0.05 + i * 0.039);
      ctx.beginPath();
      ctx.moveTo(x + w * 0.44, yy);
      ctx.lineTo(x + w * 0.02, yy + h * 0.05);
      ctx.moveTo(x + w * 0.52, yy);
      ctx.lineTo(x + w * 0.98, yy + h * 0.035);
      ctx.stroke();
    }
  }

  // one tail feather: vanes round a dark shaft, the pale band at the tip
  {
    const [x, y, w, h] = rr(REG.tail);
    let g = ctx.createLinearGradient(x, 0, x + w, 0);
    g.addColorStop(0.00, L.tail.vanes[0]);
    g.addColorStop(0.44, L.tail.vanes[1]);
    g.addColorStop(0.50, L.tail.vanes[2]);
    g.addColorStop(0.56, L.tail.vanes[3]);
    g.addColorStop(1.00, L.tail.vanes[4]);
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0.00, 'rgba(255,240,200,0.08)');
    g.addColorStop(0.72, 'rgba(0,0,0,0)');
    g.addColorStop(0.84, L.tail.tip[0]);
    g.addColorStop(1.00, L.tail.tip[1]);
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    // quiet barbs — the tail is mostly seen edge-on, so just a hint of vane
    ctx.strokeStyle = 'rgba(8,8,16,0.14)';
    ctx.lineWidth = 1.0 * px;
    for (let i = 0; i < 16; i++) {
      const yy = y + h * (0.06 + i * 0.055);
      ctx.beginPath();
      ctx.moveTo(x + w * 0.46, yy);
      ctx.lineTo(x + w * 0.04, yy + h * 0.06);
      ctx.moveTo(x + w * 0.54, yy);
      ctx.lineTo(x + w * 0.96, yy + h * 0.05);
      ctx.stroke();
    }
  }

  // the bill: the cock's candy-corn — coral at the cere melting into the
  // pale yellow tip — or the hen's all-black horn. u runs root to tip.
  {
    const [x, y, w, h] = rr(REG.bill);
    let g = ctx.createLinearGradient(x, 0, x + w, 0);
    for (const [p, col] of L.bill) g.addColorStop(p, col);
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0.00, 'rgba(255,250,235,0.22)');
    g.addColorStop(0.55, 'rgba(40,30,26,0.05)');
    g.addColorStop(1.00, 'rgba(30,22,18,0.42)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    // the culmen gloss: a painted specular streak along the ridge, since
    // the material itself is rough. On the hen it is the only thing that
    // separates black horn from black shadow.
    g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0.02, 'rgba(0,0,0,0)');
    g.addColorStop(0.10, L.billGloss);
    g.addColorStop(0.22, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w * 0.92, h);
  }

  // the dark corner: lower mandible, legs — grey horn
  {
    const [x, y, w, h] = rr(REG.dark);
    const g = ctx.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, '#312f36');
    g.addColorStop(1, '#1e1c22');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
  }

  // the underwing lining: the flat colour field a crossing flashes at you
  {
    const [x, y, w, h] = rr(REG.lining);
    const g = ctx.createLinearGradient(x, 0, x + w, 0);
    g.addColorStop(0, L.lining[0]);
    g.addColorStop(1, L.lining[1]);
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    // faint covert rows so it reads feathered when a wing sweeps close
    ctx.strokeStyle = 'rgba(10,8,12,0.18)';
    ctx.lineWidth = 1.2 * px;
    for (let sx = x + 5 * px; sx < x + w; sx += 11 * px) {
      ctx.beginPath();
      ctx.moveTo(sx, y);
      ctx.lineTo(sx - 4 * px, y + h);
      ctx.stroke();
    }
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

// one bird's merged geometry — pure, no seeded draws, so each sex can grow
// its own copy without touching anyone's rand stream
function eclectusGeometry() {
  // ---- proportions. Nose toward +z, up +y, wings spanning +-x; the brain
  // composes YXZ eulers on top of exactly this frame. Everything is shorter
  // and rounder than the macaw this replaced: the wing barely clears a
  // quarter metre and the tail is a stub.
  const ROOT_X = 0.028, TIP_X = 0.265;

  // body spine, crown to tail root: the big head, the near-absent neck,
  // the deep barrel chest
  const bz = curve([[0, 0.130], [0.10, 0.108], [0.22, 0.072], [0.38, 0.028],
    [0.55, -0.020], [0.72, -0.060], [0.86, -0.088], [1, -0.105]]);
  const by = curve([[0, 0.054], [0.08, 0.054], [0.16, 0.046], [0.28, 0.027],
    [0.42, 0.010], [0.58, 0.000], [0.74, -0.002], [0.88, 0.002], [1, 0.008]]);
  const bhw = curve([[0, 0.004], [0.06, 0.028], [0.12, 0.037], [0.20, 0.036],
    [0.28, 0.034], [0.40, 0.043], [0.52, 0.046], [0.64, 0.041], [0.78, 0.030],
    [0.90, 0.017], [1, 0.003]]);
  const bhh = curve([[0, 0.005], [0.06, 0.034], [0.12, 0.045], [0.20, 0.042],
    [0.28, 0.039], [0.40, 0.050], [0.52, 0.054], [0.64, 0.048], [0.78, 0.034],
    [0.90, 0.019], [1, 0.003]]);

  const body = loft({
    n: 22, ring: 16, e: 2.2, up: -1, flip: false,
    py: by, pz: bz, hw: bhw, hh: bhh,
    uv: (fold, t) => uvIn(REG.body, fold, t),
  });

  // ---- the bill: smoothly rounded and SMALL — an eclectus wears nothing
  // like the macaw's great hook. From the side the visible horn is barely a
  // third of the head's height, and the loft spine starts buried deep in the
  // forehead so the base tucks under the face feathering with no seam,
  // rolling over to a modest tip just past the chin line.
  const ubY = curve([[0, 0.047], [0.18, 0.046], [0.36, 0.040], [0.52, 0.032],
    [0.66, 0.022], [0.78, 0.013], [0.90, 0.006], [1, 0.001]]);
  const ubZ = curve([[0, 0.104], [0.18, 0.120], [0.36, 0.133], [0.52, 0.140],
    [0.66, 0.145], [0.78, 0.146], [0.90, 0.142], [1, 0.137]]);
  const ubW = curve([[0, 0.0125], [0.2, 0.0118], [0.4, 0.0100], [0.6, 0.0078],
    [0.8, 0.0046], [0.92, 0.0026], [1, 0.0012]]);
  const ubH = curve([[0, 0.0143], [0.2, 0.0138], [0.4, 0.0118], [0.6, 0.0092],
    [0.8, 0.0055], [0.92, 0.0032], [1, 0.0012]]);
  const upperBill = loft({
    n: 10, ring: 10, e: 1.8, up: 1, flip: true,
    py: ubY, pz: ubZ, hw: ubW, hh: ubH,
    uv: (fold, t) => uvIn(REG.bill, t, fold),
  });

  // the lower mandible barely shows on the living bird — chin feathers lap
  // over most of it — so it stays small and rides up against the upper horn
  // instead of hanging a black wedge below the jaw line
  const lbY = curve([[0, 0.0135], [0.4, 0.012], [0.75, 0.0105], [1, 0.010]]);
  const lbZ = curve([[0, 0.107], [0.4, 0.121], [0.75, 0.1315], [1, 0.1355]]);
  const lbW = curve([[0, 0.011], [0.4, 0.009], [0.75, 0.006], [1, 0.0018]]);
  const lbH = curve([[0, 0.008], [0.4, 0.0065], [0.75, 0.0045], [1, 0.0018]]);
  const lowerBill = loft({
    n: 6, ring: 8, e: 1.9, up: 1, flip: true,
    py: lbY, pz: lbZ, hw: lbW, hh: lbH,
    uv: () => uvIn(REG.dark, 0.5, 0.5),
  });

  // ---- eyes: small dark domes over the painted iris — the dome is the
  // pupil's gloss, the painted iris and ring peek out around it
  const eyes = [];
  for (const side of [1, -1]) {
    const eye = new THREE.SphereGeometry(0.0050, 8, 6);
    eye.translate(0.0300 * side, 0.053, 0.112);
    parkUv(eye, ...uvIn(REG.dark, 0.5, 0.5));
    wingFlag(eye, 0);
    eyes.push(eye);
  }

  // ---- legs: tiny and grey, tucked against the belly
  const legs = [];
  for (const side of [1, -1]) {
    const leg = new THREE.CapsuleGeometry(0.0045, 0.022, 3, 6);
    leg.rotateX(1.15);
    leg.translate(0.016 * side, -0.044, 0.008);
    parkUv(leg, ...uvIn(REG.dark, 0.5, 0.5));
    wingFlag(leg, 0);
    legs.push(leg);
  }

  // ---- wings. The planform: broad round arm, a short hand — the fingered
  // fan stays blunt, nothing sweeps to a point. Two stacked card rows carry
  // the covert bands and the secondaries, a third rides underneath as the
  // red (or violet) lining, and six separate blades fan out of the hand.
  const zLE = curve([[0, 0.055], [0.3, 0.054], [0.55, 0.046], [0.75, 0.024], [1, -0.018]]);
  const zTE = curve([[0, -0.072], [0.35, -0.080], [0.6, -0.076], [0.8, -0.062], [1, -0.038]]);
  const yD = (s) => 0.036 + 0.022 * Math.pow(s, 1.3);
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

  // a single feather blade: quad strip from root to tip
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

  // primaries stay broad most of their length: the round eclectus wingtip
  const primW = curve([[0, 0.013], [0.4, 0.015], [0.8, 0.011], [1, 0.005]]);
  // where each primary root sits on the hand, and where its tip lands —
  // a blunt fan, every tip pulled in toward its neighbour
  const primTips = [
    [0.185, -0.108], [0.212, -0.104], [0.236, -0.095],
    [0.252, -0.080], [0.262, -0.060], [0.265, -0.038],
  ];

  const wingParts = [];
  for (const side of [1, -1]) {
    // covert rows, stacked just proud of the secondaries
    wingParts.push(sheet(side, {
      s0: 0, s1: 0.62, c0: 0, c1: 0.55, cols: 7, rows: 2,
      lift: (cf) => 0.0042 * (1 - 0.5 * cf), reg: REG.covert,
    }));
    // the secondaries beneath, running to the trailing edge
    wingParts.push(sheet(side, {
      s0: 0, s1: 0.68, c0: 0.30, c1: 1.0, cols: 7, rows: 2,
      lift: () => 0, reg: REG.second,
    }));
    // the underwing lining below both: what a crossing flashes downward.
    // Its chord window sits strictly INSIDE the covert sheet's (0 to 0.55):
    // when the fold drapes the sheets down the flank they land almost
    // coplanar, and any part of the lining past the coverts' trailing edge
    // shows as a bare red (or violet) band between the green and the blue.
    wingParts.push(sheet(side, {
      s0: 0.03, s1: 0.52, c0: 0.18, c1: 0.50, cols: 7, rows: 2,
      lift: () => -0.0050, reg: REG.lining,
    }));
    // six primaries out of the hand
    for (let k = 0; k < 6; k++) {
      const sr = 0.52 + k * 0.068;
      const root = [spanX(sr) * side, yD(sr) - 0.0025, zLE(sr) - 0.005];
      const tipS = (primTips[k][0] - ROOT_X) / (TIP_X - ROOT_X);
      const tip = [primTips[k][0] * side, yD(Math.min(tipS, 1)) + 0.006, primTips[k][1]];
      wingParts.push(blade(root, tip, (l) => primW(l), { reg: REG.prim, curl: 0.006 }));
    }
  }

  // ---- the tail: four near-equal pairs fanned into the short square stub,
  // no pair reaching past a third of the body — the anti-macaw
  const tailW = curve([[0, 0.013], [0.4, 0.017], [0.8, 0.014], [1, 0.009]]);
  const tailParts = [];
  const tailPairs = [
    { len: 0.104, yaw: 0.06, dx: 0.004, drop: 0.012 },
    { len: 0.102, yaw: 0.20, dx: 0.011, drop: 0.010 },
    { len: 0.097, yaw: 0.36, dx: 0.018, drop: 0.008 },
    { len: 0.088, yaw: 0.52, dx: 0.024, drop: 0.006 },
  ];
  for (let p = 0; p < tailPairs.length; p++) {
    const tp = tailPairs[p];
    for (const side of [1, -1]) {
      const root = [tp.dx * side, 0.006 - p * 0.0018, -0.090];
      const tip = [
        (tp.dx + Math.sin(tp.yaw) * tp.len) * side,
        root[1] - tp.drop,
        root[2] - Math.cos(tp.yaw) * tp.len,
      ];
      const wScale = 1 - p * 0.08;
      tailParts.push(blade(root, tip, (l) => tailW(l) * wScale,
        { reg: REG.tail, wing: 0 }));
    }
  }

  return mergeGeometries(
    [body, upperBill, lowerBill, ...eyes, ...legs, ...wingParts, ...tailParts]
      .map((g) => g.toNonIndexed()));
}

function eclectusMaterial(sex) {
  const mat = new THREE.MeshStandardMaterial({
    map: eclectusTexture(sex),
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
          sign(px) * (0.032 + 0.06 * abs(px)),
          0.044 - 0.16 * abs(px) + 0.15 * transformed.y + 0.30 * transformed.z,
          0.024 - 0.80 * abs(px) + 0.10 * transformed.z);
        // every sheet lands on this SAME drape surface, so the fold cannot
        // layer them: without help the red (or violet) lining z-fights its
        // way through the coverts as bare slabs on the folded wing. Lining
        // verts are picked out by their painted region (the strip along the
        // canvas' bottom-right) and biased inside the shell, out of sight.
        float lin = step(0.75, uv.x) * (1.0 - step(0.06, uv.y));
        tuck.x -= sign(px) * 0.009 * lin;
        transformed = mix(fly, tuck, fold * rig);
      }`
    );
  };
  // one cache key for both sexes: the program is identical, only the map
  // differs, so the second material costs no compile
  mat.customProgramCacheKey = () => 'eclectus-v2';
  return mat;
}

// The flock, one kit per sex. `count` is the whole flock, paired off in
// order — even birds are cocks, odd birds hens, bird i riding instance slot
// i >> 1 of its kit — and the seeded per-bird jitter is drawn in exactly
// that flock order, one phase and one rate per bird, so the stream stays
// bit-identical to the macaw flock this replaced.
export function buildEclectusFlock(count, rand) {
  const kitFor = (sex, n) => {
    const geo = eclectusGeometry();
    const phases = new Float32Array(n), rates = new Float32Array(n);
    const flaps = new Float32Array(n);
    geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
    geo.setAttribute('aRate', new THREE.InstancedBufferAttribute(rates, 1));
    const flapAttr = new THREE.InstancedBufferAttribute(flaps, 1);
    flapAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aFlap', flapAttr);
    return { sex, count: n, geo, mat: eclectusMaterial(sex), phases, rates, flaps, flapAttr };
  };
  const male = kitFor('male', Math.max(Math.ceil(count / 2), 1));
  const female = kitFor('female', Math.max(Math.floor(count / 2), 1));
  for (let i = 0; i < count; i++) {
    const kit = (i & 1) === 0 ? male : female, s = i >> 1;
    kit.phases[s] = rand() * Math.PI * 2;
    kit.rates[s] = rand() * 4;
  }
  return { male, female };
}
