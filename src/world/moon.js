// The lunar calendar. Pure math, no scene, no state beyond a cached canvas:
// sky.js hangs the disc and lights the night from it, swash.js swings the
// tide range with it, and the bioluminescence brightens in its absence.
//
// A real lunation is 29.5 days. Twelve real minutes a day means a real month
// would take six hours to watch, so the cove runs a short one: SYNODIC_DAYS
// in-game days, about an hour and a half of play from new moon back to new
// moon, which is slow enough to feel like a calendar and fast enough that a
// single visit sees the disc change.
//
// Phase is a fraction of that lunation, 0..1:
//   0.00  new        (dark disc, black nights, spring tide)
//   0.25  first quarter (lit on the right, neap tide)
//   0.50  full       (silver nights, spring tide)
//   0.75  last quarter (lit on the left, neap tide)
// The epoch is per-island: subSeed('moon') decides which night of the month
// you arrive on, so a given seed always shows the same sky on day 0.

import { mulberry32 } from '../core/rng.js';
import { subSeed } from '../core/seed.js';

export const SYNODIC_DAYS = 8;

// Which phase day 0 lands on, for the current master seed. reseedMoon() is
// called by main.js on every island regrow, exactly like reseedSwash().
let epoch = 0;

export function reseedMoon() {
  // its own stream, drawn once: nothing else reads from 'moon', so this can
  // never shift a draw out from under the island's own generators
  epoch = mulberry32(subSeed('moon'))();
}
reseedMoon();

const wrap01 = (x) => ((x % 1) + 1) % 1;

// Phase for a monotonic day clock (sky.dayTime(): whole days + the hour).
export function phaseAt(dayTime) {
  return wrap01(epoch + dayTime / SYNODIC_DAYS);
}

// Lit fraction of the disc as we see it: the projected area of the sunlit
// hemisphere, 0 at new and 1 at full.
export function illumination(phase) {
  return 0.5 - 0.5 * Math.cos(2 * Math.PI * phase);
}

// How hard the moon actually lights the ground. Not the lit fraction: a full
// moon is roughly ten times a quarter moon, because a half-lit disc is also
// a disc lit at a grazing angle and its dust throws light back the way it
// came. The floor is the starlight the sky never quite loses.
export function moonlight(phase) {
  return 0.03 + 0.97 * Math.pow(illumination(phase), 2.1);
}

// Spring / neap. The tide bulges hardest when sun and moon pull along the
// same line, which happens at BOTH ends of the month — new moon and full
// moon alike — and slackest when they pull across each other at the
// quarters. So this is |cos|, not cos: two springs and two neaps a month.
export function syzygy(phase) {
  return Math.abs(Math.cos(2 * Math.PI * phase));
}

const NAMES = [
  'new', 'waxing crescent', 'first quarter', 'waxing gibbous',
  'full', 'waning gibbous', 'last quarter', 'waning crescent',
];

// The eight traditional names. The quarters and the syzygies get a narrow
// window each (a moon is only "full" for a night or so); the crescents and
// gibbous phases fill the rest.
export function phaseName(phase) {
  const p = wrap01(phase);
  const i = Math.floor(p * 8 + 0.5) % 8;
  return NAMES[i];
}

// ---- the disc ----
// One canvas, redrawn in place when the phase has moved a visible step, so
// the moon never allocates a second texture (see the disposal contract: a
// CanvasTexture handed to a live material has to outlive every frame that
// samples it, and swapping one per phase step would leak a month of them).
//
// The terminator is not a straight edge: the sunlit half of a sphere,
// projected onto the sky, is bounded by a half-ellipse whose width is
// cos(phase angle) of the radius. Evaluating the sphere normal per pixel
// gets that for free, and gets the soft grazing-light falloff along with it.
const TEX = 256;      // canvas size
const DISC = 44;      // disc radius in pixels: the rest of the canvas is halo

// A fixed hash — the maria are a feature of the moon, not of the island, so
// they must not move when the seed does.
function mhash(x, y) {
  let h = Math.imul(x * 374761393 + y * 668265263, 1274126177) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
  return (h & 0xffff) / 0xffff;
}

function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = mhash(xi, yi), b = mhash(xi + 1, yi);
  const c = mhash(xi, yi + 1), d = mhash(xi + 1, yi + 1);
  return (a + (b - a) * u) + ((c + (d - c) * u) - (a + (b - a) * u)) * v;
}

function fbm(x, y) {
  let s = 0, amp = 0.5, f = 1;
  for (let o = 0; o < 4; o++) { s += vnoise(x * f, y * f) * amp; amp *= 0.5; f *= 2.1; }
  return s;
}

// Everything about the disc that the phase does NOT touch, baked once: the
// albedo (maria, crust grain, the soft limb), the sphere normal, and the
// halo's shape. A repaint is then a lighting pass and nothing else, which is
// what keeps it off the frame budget — see the LUT below.
let SURF = null;
function bakeSurface() {
  const alb = new Float32Array(TEX * TEX);
  const nx = new Float32Array(TEX * TEX);
  const nz = new Float32Array(TEX * TEX);
  const halo = new Float32Array(TEX * TEX);
  const c = TEX / 2;
  for (let j = 0; j < TEX; j++) {
    for (let i = 0; i < TEX; i++) {
      const k = j * TEX + i;
      // The glare: a wide soft falloff that has to reach exactly zero by the
      // edge of the canvas — a sprite added onto a night sky shows even a
      // thousandth of alpha as a square.
      const dx = (i + 0.5 - c) / c, dy = (j + 0.5 - c) / c;
      const rn = Math.sqrt(dx * dx + dy * dy);
      const w = Math.max(1 - rn, 0);
      halo[k] = Math.exp(-rn * 5.2) * w * w * 0.46;

      const px = (i + 0.5 - c) / DISC, py = (j + 0.5 - c) / DISC;
      const rr = px * px + py * py;
      if (rr > 1) { alb[k] = -1; continue; }
      nx[k] = px;
      nz[k] = Math.sqrt(1 - rr);
      // maria: broad dark seas over a mottled bright highland crust
      const m = fbm(px * 2.4 + 11, py * 2.4 + 5);
      const sea = Math.min(Math.max((m - 0.46) / 0.16, 0), 1);
      const grain = fbm(px * 11 + 3, py * 11 + 2);
      // the outermost pixel ring fades, so the disc reads round rather than
      // stair-stepped against the sky
      const limb = Math.min(Math.max((1 - Math.sqrt(rr)) * (DISC / 1.6), 0), 1);
      alb[k] = (1 - 0.34 * sea * sea) * (0.88 + 0.24 * grain) * limb;
    }
  }
  SURF = { alb, nx, nz, halo };
}

// The terminator response, sampled on cos(incidence). A soft edge (real ones
// are about a solar diameter wide, and the relief along them smears it
// further) over a nearly flat disc: the moon backscatters, so it does not
// shade like a ball. Table, not pow(), because this runs 65k times a repaint.
const LUT_N = 512;
const SUN_LUT = new Float32Array(LUT_N + 1);
for (let i = 0; i <= LUT_N; i++) {
  const lam = i / LUT_N;
  const tk = Math.min(lam / 0.11, 1);
  SUN_LUT[i] = Math.pow(lam, 0.32) * tk * tk * (3 - 2 * tk);
}

let canvas = null, ctx = null, img = null;

// Paint the disc at `phase` into the shared canvas. Returns the ImageData's
// backing canvas; the caller flags its texture for re-upload.
export function paintMoon(phase) {
  if (!SURF) bakeSurface();
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.width = canvas.height = TEX;
    ctx = canvas.getContext('2d');
    img = ctx.createImageData(TEX, TEX);
  }
  const p = wrap01(phase);
  const ang = 2 * Math.PI * p;
  // Sun direction in the disc's own frame: +z is straight at the viewer, +x
  // is the screen-right limb. At new (p=0) the sun is BEHIND the disc, so
  // -cos: the lit hemisphere is facing away and nothing of it reaches us. At
  // full it swings round to +z and the whole face is lit. In between the
  // light comes across from the right while the moon waxes and from the left
  // while it wanes, which is the way the crescent leans everywhere anyone
  // has ever looked at it.
  const lx = Math.sin(ang), lz = -Math.cos(ang);
  const lit = illumination(p);
  // earthshine: the dark limb is never quite black, and it shows best when
  // the sunlit sliver beside it is thinnest
  const ashen = 0.055 * Math.pow(1 - lit, 2.4);
  // the halo is the moon's own glare in the air, so it goes with the light
  const haloK = 0.10 + 0.90 * Math.pow(lit, 1.3);
  const { alb: ALB, nx: NX, nz: NZ, halo: HALO } = SURF;
  const d = img.data;
  const N = TEX * TEX;
  for (let k = 0; k < N; k++) {
    const o = k * 4;
    const alb = ALB[k];
    let v = 0;
    if (alb > 0) {
      const lam = NX[k] * lx + NZ[k] * lz;
      const sun = lam > 0 ? SUN_LUT[(lam * LUT_N) | 0] : 0;
      v = alb * (sun + ashen * 0.6);
    }
    const a = v + HALO[k] * haloK;
    if (a <= 0.002) { d[o + 3] = 0; continue; }
    const ac = a < 1 ? a : 1;
    // moonlight is sunlight off gray rock: cool, not blue. The halo is the
    // sky it is scattering through, so it leans bluer than the disc.
    const warm = v / ac;
    d[o] = (214.5 + 26 * warm) | 0;
    d[o + 1] = (224.5 + 18 * warm) | 0;
    d[o + 2] = 255;
    d[o + 3] = (ac * 255 + 0.5) | 0;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}
