// The species art library. Every bony fish in the cove — reef schools, the
// bait ball, the clownfish — is assembled here from the fishcraft parts: a
// parametric body, a painted mirrored skin with a matching bump map, and the
// instanced swim material. sealife.js gives them brains; the /components
// viewer shows them one at a time. (The blacktip shark is not one of these:
// it has its own CPU-flexed rig in shark.js.) All nine swim for real in the
// cove's home waters, the seas off coastal New Guinea — keep any new species
// native to those reefs too.

import { mulberry32 } from '../core/rng.js';
import { fishGeometry, fishTexture, tintFinStrip, fishMaterial } from './fishcraft.js';

export function speciesLibrary() {
  const mk = (name, geoOpts, painter, texOpts = {}, matOpts = {}) => {
    const geo = fishGeometry(geoOpts);
    const { map, bump } = fishTexture(painter, texOpts);
    // a fin tint also gets the geometry, whose userData.fins says which rect
    // of the strip each fin samples (only the idol paints its fins apart)
    if (texOpts.finTint) {
      tintFinStrip(map, (ctx, x, y, w, hh) => texOpts.finTint(ctx, x, y, w, hh, geo, bump));
    }
    const mat = fishMaterial({ map, bump, name, len: geoOpts.len, ...matOpts });
    return { geo, mat, len: geoOpts.len };
  };

  return {
    // Abudefduf: silver-green with five soot bars and a yellow saddle wash
    sergeant: mk('sergeant',
      {
        len: 0.17, height: 0.095, width: 0.03, blunt: 0.78,
        caudal: { type: 'fork', l: 0.3, h: 0.55 },
        pelvic: { l: 0.1, h: 0.42, u: 0.4 },
      },
      (h) => {
        h.base([[0, '#eef2ec'], [0.42, '#d8e0d0'], [0.75, '#cdd8c4'], [1, '#b8c8ae']]);
        // yellow wash riding the back, strongest over the shoulder
        const g = h.ctx.createLinearGradient(0, h.H * 0.55, 0, h.H);
        g.addColorStop(0, 'rgba(240,210,60,0)');
        g.addColorStop(1, 'rgba(238,200,44,0.85)');
        h.ctx.fillStyle = g;
        h.ctx.fillRect(0, h.H * 0.55, h.W, h.H * 0.45);
        h.scales({ rows: 10, light: 0.12, dark: 0.1, from: 0.12 });
        for (let i = 0; i < 5; i++) h.bar(0.2 + i * 0.145, 0.055, 'rgba(16,20,24,0.88)', 0.12);
        h.shade(0.9);
        h.lateral(0.66);
        h.gill(0.17);
        h.mouth(0.05, 0.3);
        h.eye(0.08, 0.62, 0.09, '#cfc08a');
      },
      { finColor: '#dfe4cf', rayColor: 'rgba(60,70,60,0.35)' },
      { rough: 0.42, clearcoat: 0.55, irid: 0.15 }),

    // the bait-ball schooler: chromed blue-silver with a gold seam
    fusilier: mk('fusilier',
      {
        len: 0.1, height: 0.024, width: 0.015, peak: 0.45, blunt: 0.85,
        slices: 12, ring: 8, snoutDroop: 0.2,
        eyeBulge: { u: 0.09, v: 0.6, k: 0.22 },
        caudal: { type: 'fork', l: 0.3, h: 1.4 }, dorsal: null, anal: null, pect: null,
      },
      (h) => {
        h.base([[0, '#f2f6f6'], [0.4, '#cfdce4'], [0.68, '#8fb0c4'], [1, '#48708f']]);
        h.scales({ rows: 6, light: 0.1, dark: 0.06, from: 0.1 });
        h.stripe(0.66, 0.14, 'rgba(244,214,80,0.9)');
        h.stripe(0.58, 0.03, 'rgba(120,140,150,0.4)');
        h.shade(0.6);
        h.mouth(0.04, 0.34);
        h.eye(0.085, 0.58, 0.15, '#d8dce0');
      },
      { W: 256, H: 128, finColor: '#f0dc8c', rayColor: 'rgba(120,100,30,0.4)' },
      { metal: 0.5, rough: 0.28, freq: 9, clearcoat: 0.7, irid: 0.85 }),

    // Paracanthurus: royal blue, the black painter's-palette sweep, yellow tail
    blueTang: mk('blueTang',
      {
        len: 0.26, height: 0.145, width: 0.035, peak: 0.45, blunt: 0.85,
        eyeBulge: { u: 0.09, v: 0.66, k: 0.25 },
        caudal: { type: 'truncate', l: 0.22, h: 0.5 },
        dorsal: { h: 0.34, u0: 0.18, u1: 0.8 }, anal: { h: 0.34, u0: 0.3, u1: 0.8 },
        pelvic: { l: 0.09, h: 0.35, u: 0.42 },
      },
      (h) => {
        h.base([[0, '#356fe2'], [0.6, '#1b4cc4'], [1, '#0e2f96']]);
        // the palette: a bold sweep from the eye to the peduncle, with the
        // blue teardrop window inside it
        const c = h.ctx;
        c.fillStyle = 'rgba(6,10,32,0.95)';
        c.beginPath();
        c.moveTo(h.W * 0.1, h.H * 0.86);
        c.bezierCurveTo(h.W * 0.34, h.H * 1.02, h.W * 0.72, h.H * 0.98, h.W * 0.95, h.H * 0.72);
        c.bezierCurveTo(h.W * 0.86, h.H * 0.62, h.W * 0.72, h.H * 0.6, h.W * 0.58, h.H * 0.64);
        c.bezierCurveTo(h.W * 0.42, h.H * 0.68, h.W * 0.24, h.H * 0.7, h.W * 0.1, h.H * 0.86);
        c.closePath();
        c.fill();
        c.fillStyle = '#2456d8';
        c.beginPath();
        c.moveTo(h.W * 0.2, h.H * 0.84);
        c.bezierCurveTo(h.W * 0.4, h.H * 0.94, h.W * 0.6, h.H * 0.9, h.W * 0.72, h.H * 0.76);
        c.bezierCurveTo(h.W * 0.56, h.H * 0.72, h.W * 0.34, h.H * 0.74, h.W * 0.2, h.H * 0.84);
        c.closePath();
        c.fill();
        h.bar(0.915, 0.17, 'rgba(246,214,20,0.95)', 0, 0.35); // yellow caudal wedge
        h.speckle({ n: 90, col: 'rgba(255,255,255,0.05)', seedFn: mulberry32(90) });
        h.shade(0.85);
        h.gill(0.16, 0.7);
        h.mouth(0.045, 0.32);
        h.eye(0.075, 0.68, 0.085, '#e8c860');
      },
      { finColor: '#10245e', rayColor: 'rgba(4,10,30,0.5)' },
      { rough: 0.4, clearcoat: 0.6 }),

    // Zebrasoma: a lemon wedge with a white tail-spur
    yellowTang: mk('yellowTang',
      {
        len: 0.19, height: 0.13, width: 0.028, peak: 0.42, blunt: 0.9,
        snoutDroop: 0.55, eyeBulge: { u: 0.1, v: 0.68, k: 0.25 },
        caudal: { type: 'truncate', l: 0.2, h: 0.42 },
        dorsal: { h: 0.52, u0: 0.2, u1: 0.78 }, anal: { h: 0.44, u0: 0.34, u1: 0.78 },
        pelvic: { l: 0.11, h: 0.4, u: 0.4 },
      },
      (h) => {
        h.base([[0, '#f8de24'], [0.55, '#f4d312'], [0.85, '#eec60e'], [1, '#e0b30c']]);
        h.scales({ rows: 12, light: 0.07, dark: 0.05, lightCol: '255,250,200', darkCol: '160,120,10' });
        h.stripe(0.56, 0.045, 'rgba(255,248,214,0.55)'); // pale lateral streak
        h.ctx.fillStyle = 'rgba(200,150,16,0.4)';
        h.ctx.fillRect(0, 0, h.W * 0.14, h.H); // warm head shading
        h.spot(0.9, 0.42, 0.05, 'rgba(252,250,240,0.95)'); // the white scalpel
        h.shade(0.75);
        h.gill(0.17, 0.55);
        h.mouth(0.04, 0.3, 0.04);
        h.eye(0.085, 0.66, 0.08, '#5a4a20');
      },
      { finColor: '#f6d90e', rayColor: 'rgba(150,110,10,0.45)' },
      { rough: 0.45, clearcoat: 0.5 }),

    // Chaetodon: porcelain white, soot eye-band, chevron pinstripes, eyespot
    butterfly: mk('butterfly',
      {
        len: 0.15, height: 0.092, width: 0.024, blunt: 0.8,
        snoutDroop: 0.6, eyeBulge: { u: 0.1, v: 0.64, k: 0.22 },
        caudal: { type: 'truncate', l: 0.22, h: 0.42 },
        dorsal: { h: 0.42, u0: 0.24, u1: 0.78 }, anal: { h: 0.36, u0: 0.4, u1: 0.78 },
        pelvic: { l: 0.1, h: 0.42, u: 0.42 },
      },
      (h) => {
        h.base([[0, '#f8f6ec'], [0.6, '#f4eeda'], [1, '#f0e2b0']]);
        // chevron pinstripes: two diagonal fans meeting mid-flank
        const c = h.ctx;
        c.strokeStyle = 'rgba(110,100,64,0.4)';
        c.lineWidth = Math.max(h.H * 0.012, 1);
        for (let i = 0; i < 9; i++) {
          const x = h.W * (0.2 + i * 0.075);
          c.beginPath();
          c.moveTo(x, h.H * 0.1);
          c.lineTo(x + h.W * 0.1, h.H * 0.52);
          c.lineTo(x, h.H * 0.94);
          c.stroke();
        }
        // dark trim along the dorsal margin and an amber rear band
        c.fillStyle = 'rgba(40,34,20,0.5)';
        c.fillRect(0, h.H * 0.94, h.W, h.H * 0.06);
        const g = c.createLinearGradient(h.W * 0.72, 0, h.W * 0.9, 0);
        g.addColorStop(0, 'rgba(238,150,32,0)');
        g.addColorStop(1, 'rgba(238,150,32,0.75)');
        c.fillStyle = g;
        c.fillRect(h.W * 0.72, h.H * 0.3, h.W * 0.18, h.H * 0.7);
        // soot band through the eye, nape to throat
        c.save();
        c.translate(h.W * 0.085, h.H * 0.62);
        c.rotate(-0.12);
        c.fillStyle = 'rgba(16,16,18,0.92)';
        c.fillRect(-h.W * 0.032, -h.H * 0.62, h.W * 0.062, h.H * 1.3);
        c.restore();
        h.spot(0.76, 0.84, 0.15, 'rgba(250,248,240,0.95)'); // ocellus ring
        h.spot(0.76, 0.84, 0.1, '#14161a');                 // false eye
        h.shade(0.7);
        h.mouth(0.035, 0.3, 0.035);
        h.eye(0.08, 0.64, 0.07, '#3a3018');
      },
      { finColor: '#f2d258', rayColor: 'rgba(60,50,10,0.4)' },
      { rough: 0.42, clearcoat: 0.5 }),

    // Pomacanthus imperator: navy field, electric-yellow arcs, masked eye
    angelfish: mk('angelfish',
      {
        len: 0.3, height: 0.165, width: 0.045, peak: 0.44, blunt: 0.8,
        eyeBulge: { u: 0.09, v: 0.62, k: 0.22 },
        caudal: { type: 'truncate', l: 0.2, h: 0.44 },
        dorsal: { h: 0.34, u0: 0.2, u1: 0.82 }, anal: { h: 0.34, u0: 0.34, u1: 0.82 },
        pelvic: { l: 0.12, h: 0.45, u: 0.4 },
      },
      (h) => {
        h.base([[0, '#16307a'], [0.5, '#122868'], [1, '#0c1c50']]);
        const c = h.ctx;
        // the emperor's stripes sweep up toward the tail in long arcs
        c.strokeStyle = 'rgba(244,206,44,0.95)';
        c.lineWidth = Math.max(h.H * 0.035, 2);
        c.lineCap = 'round';
        for (let i = 0; i < 10; i++) {
          const y0 = h.H * (0.06 + i * 0.1);
          c.beginPath();
          c.moveTo(h.W * 0.16, y0);
          c.quadraticCurveTo(h.W * 0.6, y0 + h.H * 0.1, h.W * 0.94, y0 + h.H * 0.16);
          c.stroke();
        }
        c.lineCap = 'butt';
        h.bar(0.945, 0.12, 'rgba(246,210,36,0.95)', 0, 0.3); // yellow tail root
        // the mask: black saddle over the eye with pale blue piping
        c.save();
        c.translate(h.W * 0.1, h.H * 0.6);
        c.rotate(-0.06);
        c.fillStyle = 'rgba(8,12,26,0.96)';
        c.fillRect(-h.W * 0.045, -h.H * 0.34, h.W * 0.1, h.H * 0.74);
        c.strokeStyle = 'rgba(150,210,240,0.85)';
        c.lineWidth = Math.max(h.H * 0.016, 1.2);
        c.strokeRect(-h.W * 0.045, -h.H * 0.34, h.W * 0.1, h.H * 0.74);
        c.restore();
        // white throat blaze
        c.fillStyle = 'rgba(226,234,238,0.85)';
        c.fillRect(0, 0, h.W * 0.05, h.H * 0.5);
        h.scales({ rows: 12, light: 0.06, dark: 0.08 });
        h.shade(0.85);
        h.gill(0.17, 0.6);
        h.mouth(0.04, 0.34, 0.04);
        h.eye(0.08, 0.62, 0.08, '#e0b840');
      },
      { finColor: '#f0c828', rayColor: 'rgba(90,60,0,0.4)' },
      { rough: 0.38, clearcoat: 0.65 }),

    // Scarus: sea-green armor with rose-edged scales and the parrot beak
    parrotfish: mk('parrotfish',
      {
        len: 0.44, height: 0.155, width: 0.07, peak: 0.4, blunt: 0.62,
        snoutDroop: 0.45, eyeBulge: { u: 0.08, v: 0.66, k: 0.2 },
        gillFlare: { u: 0.2, k: 0.1 },
        caudal: { type: 'truncate', l: 0.2, h: 0.5 },
        dorsal: { h: 0.24, u0: 0.18, u1: 0.8 }, anal: { h: 0.22, u0: 0.36, u1: 0.8 },
        pelvic: { l: 0.11, h: 0.4, u: 0.36 },
      },
      (h) => {
        h.base([[0, '#6cd0b2'], [0.45, '#36a890'], [0.8, '#1f8a8c'], [1, '#187478']]);
        // big armor scales with rose edging, the parrotfish signature
        h.scales({
          rows: 8, size: 1.15, light: 0.55, dark: 0.34,
          lightCol: '248,172,192', darkCol: '10,84,96',
        });
        // pink cheek wash + banded chin
        const c = h.ctx;
        const g = c.createRadialGradient(h.W * 0.1, h.H * 0.4, 0, h.W * 0.1, h.H * 0.4, h.W * 0.2);
        g.addColorStop(0, 'rgba(240,170,190,0.55)');
        g.addColorStop(1, 'rgba(240,170,190,0)');
        c.fillStyle = g;
        c.fillRect(0, 0, h.W * 0.3, h.H);
        c.strokeStyle = 'rgba(240,170,190,0.5)';
        c.lineWidth = Math.max(h.H * 0.02, 1.5);
        for (let i = 0; i < 3; i++) {
          c.beginPath();
          c.moveTo(0, h.H * (0.16 + i * 0.1));
          c.quadraticCurveTo(h.W * 0.08, h.H * (0.2 + i * 0.1), h.W * 0.14, h.H * (0.16 + i * 0.1));
          c.stroke();
        }
        // the beak: a mint bone plate over the jaw
        c.fillStyle = '#e4f0e6';
        c.beginPath();
        c.moveTo(0, h.H * 0.2);
        c.quadraticCurveTo(h.W * 0.045, h.H * 0.3, h.W * 0.035, h.H * 0.46);
        c.lineTo(0, h.H * 0.5);
        c.closePath();
        c.fill();
        c.strokeStyle = 'rgba(60,110,90,0.6)';
        c.lineWidth = 1.5;
        c.stroke();
        h.shade(0.85);
        h.gill(0.19, 0.8);
        h.eye(0.075, 0.66, 0.062, '#e8a050');
      },
      { finColor: '#2fa892', rayColor: 'rgba(240,150,170,0.55)' },
      { rough: 0.4, clearcoat: 0.55, irid: 0.2, bumpScale: 1.3 }),

    // Amphiprion: satsuma orange, three porcelain bars in soot piping
    clownfish: mk('clownfish',
      {
        len: 0.105, height: 0.058, width: 0.024, blunt: 0.8,
        snoutDroop: 0.4, eyeBulge: { u: 0.1, v: 0.6, k: 0.25 },
        caudal: { type: 'round', l: 0.26, h: 0.55 },
        dorsal: { h: 0.42, u0: 0.26, u1: 0.72 }, anal: { h: 0.32, u0: 0.45, u1: 0.72 },
        pelvic: { l: 0.13, h: 0.5, u: 0.38 },
      },
      (h) => {
        h.base([[0, '#ffa64e'], [0.55, '#fb8832'], [0.85, '#f07424'], [1, '#e0641a']]);
        h.scales({ rows: 7, light: 0.08, dark: 0.06, darkCol: '120,50,10' });
        for (const [u, w] of [[0.17, 0.09], [0.5, 0.11], [0.82, 0.075]]) {
          h.bar(u, w + 0.035, 'rgba(20,16,12,0.9)', 0, 0.15);
          h.bar(u, w, '#f6f4ee', 0, 0.2);
        }
        h.shade(0.4);
        h.mouth(0.04, 0.32, 0.035);
        h.eye(0.08, 0.6, 0.1, '#c87830');
      },
      { W: 256, H: 128, finColor: '#f07822', rayColor: 'rgba(30,15,5,0.5)',
        finTint: (ctx, x, y, w, hh) => {
          // soot piping along the fin margins
          const g = ctx.createLinearGradient(x, 0, x + w, 0);
          g.addColorStop(0, 'rgba(20,14,8,0)');
          g.addColorStop(0.85, 'rgba(20,14,8,0)');
          g.addColorStop(1, 'rgba(20,14,8,0.75)');
          ctx.fillStyle = g;
          ctx.fillRect(x, y, w, hh);
        } },
      { freq: 10, rough: 0.42, clearcoat: 0.55 }),

    // Zanclus cornutus, the Moorish idol: the Indo-Pacific poster fish. A
    // strongly compressed disc behind a tubular snout, two soot bars over a
    // white forebody and a lemon rear field, a black-edged orange saddle on
    // the snout, a black tail edged white, and the sickle dorsal whose first
    // spines trail as a long white pennant past the tail. Every landmark is
    // placed off the reference photo, in body u (0 nose, 1 tail root) and
    // girth v (0 belly, 1 back); the fins are painted apart in idolFins.
    moorishIdol: mk('moorishIdol',
      {
        len: 0.17, height: 0.13, width: 0.02, peak: 0.5, blunt: 1.4, peduncle: 0.22,
        slices: 40, ring: 20, snoutDroop: 0.15,
        // the forehead climbs from the tube at u 0.13 to the full disc by 0.47
        snout: { r: 0.006, u0: 0.13, u1: 0.47, cap: 0.035 },
        horn: { u: 0.26, k: 0.05, w: 0.035 },
        eyeBulge: { u: 0.36, v: 0.7, k: 0.2 },
        gillFlare: { u: 0.31, k: 0.04 },
        caudal: { type: 'emarginate', l: 0.25, h: 0.32, uv: [0.85, 0.995, 0.05, 0.27] },
        dorsal: {
          h: 0.8, u0: 0.42, u1: 0.93, uv: [0.85, 0.995, 0.53, 0.98], thick: 0.002,
          pennant: { l: 0.6, apex: 0.35, tip: 0.45, w: 0.02 },
        },
        anal: { h: 0.6, u0: 0.6, u1: 0.93, segs: 10, thick: 0.002, uv: [0.85, 0.995, 0.3, 0.5] },
        // paired fins are sized in body heights, and this body is all height:
        // a small clear fan and two narrow blades, both thin as membrane
        // (fishcraft's `back` swings a pectoral's tip toward the centreline,
        // which buries all but the root of a fan this size in a disc this
        // thin, so the idol's sweeps the other way, lying along the flank)
        pect: {
          l: 0.2, h: 0.16, x: 0.06, down: -0.06, z: 0.55, droop: 0.35, back: -0.2,
          thick: 0.0012, uv: [0.93, 0.995, 0.005, 0.03],
        },
        pelvic: {
          l: 0.22, h: 0.12, u: 0.48, down: 0.92, back: 0.8, droop: 0.6, thick: 0.0015,
          uv: [0.85, 0.915, 0.005, 0.03],
        },
      },
      (h) => {
        const c = h.ctx, W = h.W, H = h.H;
        const X = (u) => u * W, Y = (v) => v * H;
        const poly = (fill, pts) => {
          c.fillStyle = fill;
          c.beginPath();
          pts.forEach(([u, v], i) => (i ? c.lineTo(X(u), Y(v)) : c.moveTo(X(u), Y(v))));
          c.closePath();
          c.fill();
        };
        h.base([[0, '#d9dbd8'], [0.22, '#eeefeb'], [1, '#f6f6f1']]);
        // the lemon rear field, whitening forward toward the first bar, and
        // the yellow peduncle
        const g = c.createLinearGradient(X(0.55), 0, X(0.76), 0);
        g.addColorStop(0, 'rgba(238,228,96,0)');
        g.addColorStop(0.5, 'rgba(240,228,80,0.8)');
        g.addColorStop(1, IDOL_LEMON);
        c.fillStyle = g;
        c.fillRect(X(0.55), 0, X(0.21), H);
        c.fillStyle = IDOL_LEMON;
        c.fillRect(X(0.885), 0, X(0.1), H);
        // bar 2, dorsal fin to anal fin, leaning back a touch at the top; a
        // white hairline behind it, and the white bar at the tail root
        poly(IDOL_SOOT, [[0.775, 1], [0.905, 1], [0.87, 0], [0.74, 0]]);
        c.strokeStyle = IDOL_WHITE;
        c.lineWidth = Math.max(W * 0.005, 1.5);
        c.beginPath(); c.moveTo(X(0.905), Y(1)); c.lineTo(X(0.87), Y(0)); c.stroke();
        c.fillStyle = IDOL_WHITE;
        c.fillRect(X(0.985), 0, X(0.02), H);
        // the white face band, nape to throat, bowing forward under the snout
        // (bar 1, laid over it below, draws its rear edge)
        c.fillStyle = IDOL_WHITE;
        c.beginPath();
        c.moveTo(X(0.21), Y(0));
        c.quadraticCurveTo(X(0.14), Y(0.5), X(0.28), Y(1));
        c.lineTo(X(0.4), Y(1));
        c.lineTo(X(0.4), Y(0));
        c.closePath();
        c.fill();
        // the snout: soot along the underside of the tube's rear half, joining
        // the saddle's black margin, which climbs behind the saddle to the
        // crown; the tip itself stays pale all round
        poly(IDOL_SOOT, [
          [0.165, 1], [0.19, 1], [0.195, 0.75], [0.19, 0.45], [0.15, 0],
          [0.055, 0], [0.045, 0.2], [0.06, 0.38], [0.12, 0.42], [0.155, 0.6],
        ]);
        // the orange saddle across the top of the snout
        c.fillStyle = '#ef9c2c';
        c.beginPath();
        c.ellipse(X(0.135), Y(0.8), W * 0.036, H * 0.24, 0, 0, Math.PI * 2);
        c.fill();
        // the tube is a shade greyer than the flank; the mouth is a small
        // pursed dark spot at the very tip inside a pale lip ring
        c.fillStyle = 'rgba(120,122,118,0.22)';
        c.fillRect(0, 0, X(0.16), H);
        c.fillStyle = 'rgba(236,234,226,0.9)';
        c.fillRect(0, 0, X(0.03), H);
        c.fillStyle = '#4a4442';
        c.fillRect(0, 0, X(0.014), H);
        c.fillStyle = 'rgba(30,26,26,0.85)';
        c.fillRect(0, 0, X(0.006), H);
        // bar 1: nape to chest, hollowed behind so the pale mid-bar is widest
        // at mid-flank, broadest along the belly, and closing in front of the
        // eye so the eye sits at its leading edge
        c.fillStyle = IDOL_SOOT;
        c.beginPath();
        c.moveTo(X(0.32), Y(1));
        c.lineTo(X(0.6), Y(1));
        c.quadraticCurveTo(X(0.34), Y(0.5), X(0.68), Y(0));
        c.lineTo(X(0.29), Y(0));
        c.quadraticCurveTo(X(0.21), Y(0.55), X(0.32), Y(1));
        c.closePath();
        c.fill();
        // the horns: a dark speck on the brow where the bump is
        poly(IDOL_SOOT, [[0.235, 1], [0.285, 1], [0.275, 0.92], [0.245, 0.92]]);
        // skin: velvet-fine scales (mostly relief) and a pale lateral line
        // arcing over the black shoulder
        h.scales({ rows: 22, size: 0.5, light: 0.02, dark: 0.015, from: 0.3 });
        h.lateral(0.82, 'rgba(255,255,255,0.16)');
        h.shade(0.5);
        h.gill(0.34, 0.3);
        h.eye(0.36, 0.7, 0.05, '#5a3e1e');
        // the helper's sclera rim reads as a target against the black bar;
        // thin it to the hairline the real eye shows
        c.strokeStyle = 'rgba(20,20,24,0.7)';
        c.lineWidth = Math.max(H * 0.05 * 0.22, 1);
        c.beginPath();
        c.arc(X(0.36), Y(0.7), H * 0.05 * 1.46, 0, Math.PI * 2);
        c.stroke();
      },
      { W: 1024, H: 512, finColor: '#f2f2ec', rayColor: 'rgba(40,40,40,0.18)', finTint: idolFins },
      {
        // a disc that sculls with its pectorals: the body barely bends, the
        // tail beats small, and the pennant does the trailing
        rough: 0.42, clearcoat: 0.5, freq: 6, headAmp: 0.01, tailPow: 3, tailAmp: 0.07,
        pennant: { l: 0.6, y0: 0.05 },
      }),

    // Labroides dimidiatus, the bluestreak cleaner wrasse: the pair that
    // keeps the cleaning station (world/station.js). Built by its own
    // factory below so the station can grow one without painting the whole
    // library; the viewer reaches it through the library like every other.
    cleanerWrasse: cleanerWrasseAsset(),
  };
}

// ------------------------------------------------- the cleaner wrasse
// A finger-length cigar of a fish, pointed at the snout: pale blue-white
// forward, royal blue aft, and the one black stripe that runs from the tip
// of the snout through the eye and widens all the way down the body until
// it fills most of the tail. The tail itself is black in the middle with
// blue margins, the long low dorsal carries a dark seam. Every mark is off
// the reference photo, in body u (0 nose, 1 tail root) and girth v (0 belly,
// 1 back).
export function cleanerWrasseAsset() {
  const geoOpts = {
    len: 0.10, height: 0.024, width: 0.012, peak: 0.42, blunt: 0.95, peduncle: 0.36,
    slices: 22, ring: 12, snoutDroop: 0.12,
    eyeBulge: { u: 0.1, v: 0.62, k: 0.22 }, gillFlare: { u: 0.2, k: 0.05 },
    caudal: { type: 'truncate', l: 0.22, h: 0.55 },
    dorsal: { h: 0.3, u0: 0.2, u1: 0.86 }, anal: { h: 0.24, u0: 0.5, u1: 0.86 },
    pect: { l: 0.16, h: 0.35 }, pelvic: { l: 0.08, h: 0.3, u: 0.36 },
  };
  const geo = fishGeometry(geoOpts);
  const { map, bump } = fishTexture((h) => {
    const c = h.ctx, W = h.W, H = h.H;
    h.base([[0, '#d6e4ec'], [0.5, '#dbe7ee'], [1, '#c9dce7']]);
    // the blue takes over behind mid-body, back and belly alike
    const g = c.createLinearGradient(W * 0.3, 0, W * 0.95, 0);
    g.addColorStop(0, 'rgba(72,124,218,0)');
    g.addColorStop(0.55, 'rgba(72,124,218,0.8)');
    g.addColorStop(1, 'rgba(48,92,200,0.96)');
    c.fillStyle = g;
    c.fillRect(W * 0.3, 0, W * 0.7, H);
    // a faint straw wash over the crown of the head
    const y = c.createLinearGradient(0, H * 0.7, 0, H);
    y.addColorStop(0, 'rgba(230,214,150,0)');
    y.addColorStop(1, 'rgba(230,214,150,0.35)');
    c.fillStyle = y;
    c.fillRect(0, H * 0.7, W * 0.3, H * 0.3);
    h.scales({ rows: 9, size: 0.7, light: 0.06, dark: 0.05, from: 0.14 });
    // the stripe: a hair at the snout, most of the tail root by the end
    // (canvas y = v * H, v 0 belly)
    c.fillStyle = '#0c0e13';
    c.beginPath();
    c.moveTo(0, H * 0.57);
    c.lineTo(W * 0.1, H * 0.55);
    c.quadraticCurveTo(W * 0.45, H * 0.5, W * 0.72, H * 0.4);
    c.lineTo(W, H * 0.3);
    c.lineTo(W, H * 0.86);
    c.lineTo(W * 0.72, H * 0.75);
    c.quadraticCurveTo(W * 0.45, H * 0.68, W * 0.1, H * 0.66);
    c.lineTo(0, H * 0.63);
    c.closePath();
    c.fill();
    h.shade(0.45);
    h.gill(0.19, 0.35);
    h.mouth(0.035, 0.42, 0.03);
    h.eye(0.085, 0.61, 0.07, '#3a2e18');
  }, { W: 512, H: 256, finColor: '#9cc2ea', rayColor: 'rgba(20,40,90,0.3)' });
  // the fins share one strip: a black seam down its middle is the tail's
  // black centre band, and the dark line the dorsal really carries
  tintFinStrip(map, (ctx, x, y, w, hh) => {
    const g = ctx.createLinearGradient(0, y, 0, y + hh);
    g.addColorStop(0, 'rgba(12,14,19,0)');
    g.addColorStop(0.36, 'rgba(12,14,19,0)');
    g.addColorStop(0.44, 'rgba(12,14,19,0.9)');
    g.addColorStop(0.56, 'rgba(12,14,19,0.9)');
    g.addColorStop(0.64, 'rgba(12,14,19,0)');
    g.addColorStop(1, 'rgba(12,14,19,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, hh);
  });
  const mat = fishMaterial({
    map, bump, name: 'cleanerWrasse', len: geoOpts.len,
    rough: 0.4, clearcoat: 0.55, freq: 8, tailAmp: 0.14,
  });
  return { geo, mat, len: geoOpts.len };
}

// ---------------------------------------------------------- the idol's fins
const IDOL_SOOT = '#141518', IDOL_WHITE = '#f5f5ef', IDOL_LEMON = '#eee44c';

// The Moorish idol paints its fins apart, each on the rect of the strip its
// spec claims (fishcraft records the rects and the shapes' boxes in
// geo.userData.fins): the sickle and pennant white with the body's bars
// running up into the sail's foot, the anal fin lemon then soot, the tail
// soot with a white arc and a hyaline rim, black pelvics, glassy pectorals.
function idolFins(ctx, fx, fy, fw, fh, geo, bump) {
  const W = fx + fw, H = fh;
  const fins = geo.userData.fins;
  // the strip's stock fin relief (wavy rays across the whole strip) would run
  // over every rect painted here, so flatten it under them
  const bc = bump.image.getContext('2d');
  bc.fillStyle = '#808080';
  for (const f of Object.values(fins)) {
    const [u0, u1, v0, v1] = f.uv;
    bc.fillRect(u0 * W, (1 - v1) * H, (u1 - u0) * W, (v1 - v0) * H);
  }
  bump.needsUpdate = true;
  const LEN = 0.17, U1 = 0.93; // the idol's len, and its dorsal/anal rear base
  const sx = (ub) => (U1 - ub) * LEN; // body u → shape x on those two fins
  // a fin's rect in canvas pixels: t runs 0 → 1 across it (shape x min → max),
  // s runs 0 → 1 up it (shape y min → max)
  const rect = (f) => {
    const [u0, u1, v0, v1] = f.uv;
    const x = u0 * W, w = (u1 - u0) * W, y = (1 - v1) * H, hh = (v1 - v0) * H;
    const px = (t) => x + t * w, py = (s) => y + (1 - s) * hh;
    return {
      x, y, w, h: hh, px, py,
      tx: (shapeX) => (shapeX - f.box[0]) / (f.box[1] - f.box[0]),
      fill(col) { ctx.fillStyle = col; ctx.fillRect(x, y, w, hh); },
      poly(col, pts) {
        ctx.fillStyle = col;
        ctx.beginPath();
        pts.forEach(([t, s], i) => (i ? ctx.lineTo(px(t), py(s)) : ctx.moveTo(px(t), py(s))));
        ctx.closePath();
        ctx.fill();
      },
      // thin rays fanning from the base (s = 0) to the free edge, raked by
      // `rake` of the rect's width toward the rear
      rays(n, rake, col) {
        ctx.strokeStyle = col;
        ctx.lineWidth = Math.max(w * 0.006, 0.8);
        for (let i = 0; i <= n; i++) {
          const t0 = i / n;
          ctx.beginPath();
          ctx.moveTo(px(t0), py(0));
          ctx.lineTo(px(t0 - rake), py(1));
          ctx.stroke();
        }
      },
      clip(fn) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, w, hh);
        ctx.clip();
        fn();
        ctx.restore();
      },
    };
  };

  // ---- the sickle and its pennant ----
  const d = rect(fins.dorsal);
  d.clip(() => {
    const t = (ub) => d.tx(sx(ub));
    d.fill(IDOL_WHITE);
    // bar 1 climbing into the sail's foot (the rest of that foot is inside
    // the body), then the lemon field up to where the white sail takes over
    d.poly(IDOL_SOOT, [[t(0.42), 0], [t(0.6), 0], [t(0.55), 0.5], [t(0.42), 0.5]]);
    const x0 = d.px(t(0.6)), x1 = d.px(t(0.78));
    const g = ctx.createLinearGradient(x0, 0, d.px(t(0.77)), 0);
    g.addColorStop(0, 'rgba(238,228,76,0)');
    g.addColorStop(0.5, 'rgba(238,228,76,0.8)');
    g.addColorStop(1, IDOL_LEMON);
    ctx.fillStyle = g;
    ctx.fillRect(x0, d.py(0.56), x1 - x0, d.py(0) - d.py(0.56));
    const g2 = ctx.createLinearGradient(0, d.py(0.36), 0, d.py(0.56));
    g2.addColorStop(0, IDOL_WHITE);
    g2.addColorStop(1, 'rgba(245,245,239,0)');
    ctx.fillStyle = g2;
    ctx.fillRect(x0, d.py(0.56), x1 - x0, d.py(0.36) - d.py(0.56));
    // bar 2 up the soft dorsal, leaning back with height, a lemon sliver and
    // a white hairline behind it at the fin's rear corner
    d.poly(IDOL_LEMON, [[t(0.9), 0], [t(0.96), 0], [t(0.96), 0.45], [t(0.92), 0.45]]);
    d.poly(IDOL_SOOT, [[t(0.775), 0], [t(0.905), 0], [t(0.95), 0.66], [t(0.8), 0.66]]);
    ctx.strokeStyle = IDOL_WHITE;
    ctx.lineWidth = Math.max(d.w * 0.012, 1.2);
    ctx.beginPath();
    ctx.moveTo(d.px(t(0.905)), d.py(0));
    ctx.lineTo(d.px(t(0.95)), d.py(0.66));
    ctx.stroke();
    d.rays(26, 0.3, 'rgba(60,60,56,0.09)');
  });

  // ---- the anal fin: lemon leading half, soot behind, white trailing hair ----
  const a = rect(fins.anal);
  a.clip(() => {
    const t = (ub) => a.tx(sx(ub));
    a.fill(IDOL_LEMON);
    const g = ctx.createLinearGradient(a.px(t(0.72)), 0, a.px(t(0.6)), 0);
    g.addColorStop(0, 'rgba(245,245,239,0)');
    g.addColorStop(1, 'rgba(245,245,239,0.85)');
    ctx.fillStyle = g;
    ctx.fillRect(a.px(t(0.72)), a.y, a.px(t(0.6)) - a.px(t(0.72)), a.h);
    // the base is the rect's top (s = 1), the tip its bottom
    a.poly(IDOL_SOOT, [[t(0.76), 1], [t(0.905), 1], [t(0.95), 0], [t(0.8), 0]]);
    ctx.strokeStyle = IDOL_WHITE;
    ctx.lineWidth = Math.max(a.w * 0.012, 1.2);
    ctx.beginPath();
    ctx.moveTo(a.px(t(0.905)), a.py(1));
    ctx.lineTo(a.px(t(0.95)), a.py(0));
    ctx.stroke();
    a.rays(22, -0.22, 'rgba(60,60,56,0.09)');
  });

  // ---- the tail: soot, a white arc along the hollowed edge, hyaline rim ----
  const k = rect(fins.caudal);
  k.clip(() => {
    k.fill(IDOL_SOOT);
    // rays fanning from the root (t = 1) out to the edge
    ctx.strokeStyle = 'rgba(255,255,255,0.1)';
    ctx.lineWidth = Math.max(k.w * 0.006, 0.8);
    for (let i = 0; i <= 16; i++) {
      const s1 = i / 16, s0 = 0.5 + (s1 - 0.5) * 0.4;
      ctx.beginPath();
      ctx.moveTo(k.px(1), k.py(s0));
      ctx.lineTo(k.px(0), k.py(s1));
      ctx.stroke();
    }
    // the rear edge, tips at t = 0 hollowing to t ≈ 0.16 at mid height
    // (the same quadratic the emarginate shape draws); strokes centred on it
    // paint the inner half: white, then the pale rim at the very edge
    const edge = () => {
      ctx.beginPath();
      ctx.moveTo(k.px(0), k.py(1));
      ctx.quadraticCurveTo(k.px(0.32), k.py(0.5), k.px(0), k.py(0));
    };
    ctx.lineCap = 'butt';
    ctx.strokeStyle = IDOL_WHITE;
    ctx.lineWidth = k.w * 0.13;
    edge(); ctx.stroke();
    ctx.strokeStyle = '#c9d2d0';
    ctx.lineWidth = k.w * 0.04;
    edge(); ctx.stroke();
    // the narrow white bar at the tail root
    k.poly(IDOL_WHITE, [[0.955, 0], [1, 0], [1, 1], [0.955, 1]]);
  });

  // ---- black pelvic blades, glassy pectorals ----
  // the pectoral is a clear fan over a black flank: an opaque plate can only
  // suggest that with a smoky mid-grey, darker rays and a paler free edge
  rect(fins.pelvic).fill(IDOL_SOOT);
  const pc = rect(fins.pect);
  pc.clip(() => {
    const g = ctx.createLinearGradient(pc.px(1), 0, pc.px(0), 0);
    g.addColorStop(0, '#8e8f88');
    g.addColorStop(1, '#c8c7bc');
    ctx.fillStyle = g;
    ctx.fillRect(pc.x, pc.y, pc.w, pc.h);
    ctx.strokeStyle = 'rgba(40,40,36,0.4)';
    ctx.lineWidth = Math.max(pc.w * 0.01, 0.8);
    for (let i = 0; i <= 8; i++) {
      const s1 = i / 8, s0 = 0.5 + (s1 - 0.5) * 0.3;
      ctx.beginPath();
      ctx.moveTo(pc.px(1), pc.py(s0));
      ctx.lineTo(pc.px(0), pc.py(s1));
      ctx.stroke();
    }
  });
}
