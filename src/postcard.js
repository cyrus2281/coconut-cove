// Postcard mode: one key (P), one shareable PNG.
//
// The frame you are looking at is re-rendered off the clock, well above the
// size it ends up printed at, then resolved back down and composed on an
// offscreen 2D canvas inside a real postcard: warm deckled paper, a
// hairline-bordered photo, a script greeting, a stamped caption of where and
// when you took it, and a little palm in the corner. The card
// downloads as island-<seed>-postcard.png and the ?seed= link goes to the
// clipboard, so the picture and the island it came from travel together.
//
// Nothing here touches a seeded stream: the only randomness is a private
// mulberry32 off subSeedOf(seed, 'postcard'), which is a pure hash of the
// master seed, so the same island always tears the same paper edge and the
// world regrows bit-identical (__beach.audit()).
//
// The HUD, the touch controls and the guide are DOM, not scene: the WebGL
// frame never contained them, so there is nothing to hide. What the DOM does
// add to the live view — the vignette and the underwater tint — is painted
// back onto the photo here so the card looks like what you were seeing.

import { subSeedOf } from './core/seed.js';
import { mulberry32 } from './core/rng.js';
import { SUNRISE_TOD, SUNSET_TOD } from './world/sky.js';

// stacked system cursives: whatever the machine has, no font files
const SCRIPT = "'Snell Roundhand','Apple Chancery','Segoe Script',"
  + "'Brush Script MT','Lucida Handwriting','Bradley Hand',cursive";
const MONO = "ui-monospace,'SF Mono',Menlo,Consolas,monospace";

const PAPER = '#f6ecd9';       // sun-bleached card stock
const PAPER_EDGE = '#e7d7bb';  // …a shade deeper toward the deckle
const INK = '#1c4a5e';         // the greeting's press ink
const CAPTION = 'rgba(72, 54, 38, 0.68)';

// The frame is rendered big and then resolved down into the photo box, so
// the whole supersample lands as antialiasing. SS is what a desktop window
// asks for; the PHOTO_MAX * OVER floor is what keeps a phone honest, where
// 2.5x of a 375pt viewport would come out narrower than the screen itself.
const SS = 2.5;         // …of the live view, where the window is big enough
const OVER = 1.4;       // …but never less than this much over the photo box
const MAX_EDGE = 3200;  // …and never past here: a postcard stays sendable
const PHOTO_MAX = 2200; // the photo's long edge on the finished card

// what the sky was doing, in words a caption can carry
const WEATHER_WORDS = {
  sunny: 'clear trades',
  breezy: 'a fresh blow',
  overcast: 'a gray lid',
  mist: 'sea mist',
  drizzle: 'drizzle',
  squall: 'a squall',
  thunder: 'thunderheads',
  sunshower: 'a sunshower',
};

// the hour by the sun's own elevation, so it reads right whatever the seed
// set the clock to. Noon sits halfway between the two crossings.
const NOON_TOD = (SUNRISE_TOD + SUNSET_TOD) / 2;
function todWords(sky) {
  const { elev, tod } = sky.sunNow();
  const deg = elev * 180 / Math.PI;
  const rising = tod < NOON_TOD || tod > (1 + SUNSET_TOD) / 2;
  if (deg > 32) return 'high noon';
  if (deg > 20) return rising ? 'late morning' : 'early afternoon';
  if (deg > 9) return rising ? 'mid-morning' : 'afternoon';
  if (deg > 1.5) return 'golden hour';
  if (deg > -1.5) return rising ? 'sunrise' : 'sunset';
  if (deg > -7) return rising ? 'first light' : 'dusk';
  if (deg < -22) return 'past midnight';
  return 'after dark';
}

// where you stood, in metres off the island's heart. North is -z.
function coordWords(pos) {
  const x = Math.round(pos.x), z = Math.round(pos.z);
  return `${Math.abs(x)}${x < 0 ? 'W' : 'E'} ${Math.abs(z)}${z < 0 ? 'N' : 'S'}`;
}

// ---- paper ----

// A tile of fine grain, pattern-filled over the finished card so the photo
// and the stock end up sharing one surface.
const GRAIN_SCALE = 3;   // …drawn this much bigger than it is generated
function grainTile(rand) {
  const n = 96;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(n, n);
  for (let i = 0; i < n * n; i++) {
    const v = 118 + Math.round((rand() - 0.5) * 40);
    img.data[i * 4] = v;
    img.data[i * 4 + 1] = v;
    img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

// one circular band of smoothed noise, -1..1: the deckle's wander
function wander(n, passes, rand) {
  let a = new Float32Array(n);
  for (let i = 0; i < n; i++) a[i] = rand() * 2 - 1;
  for (let p = 0; p < passes; p++) {
    const b = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      b[i] = (a[(i - 1 + n) % n] + a[i] * 2 + a[(i + 1) % n]) * 0.25;
    }
    a = b;
  }
  let peak = 1e-6;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(a[i]));
  for (let i = 0; i < n; i++) a[i] /= peak;
  return a;
}

// Rounded rect walked as points with outward normals, then pushed in and out
// along them: soft corners plus the torn-fibre wobble of real card stock.
function deckledPath(ctx, x, y, w, h, r, amp, rand) {
  const pts = [];
  const step = Math.max(4, w / 260);
  const line = (ax, ay, bx, by, nx, ny) => {
    const len = Math.hypot(bx - ax, by - ay);
    const k = Math.max(1, Math.round(len / step));
    for (let i = 0; i < k; i++) {
      const t = i / k;
      pts.push([ax + (bx - ax) * t, ay + (by - ay) * t, nx, ny]);
    }
  };
  const arc = (cx, cy, a0, a1) => {
    const k = Math.max(2, Math.round((Math.abs(a1 - a0) * r) / step));
    for (let i = 0; i < k; i++) {
      const a = a0 + (a1 - a0) * (i / k);
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r, Math.cos(a), Math.sin(a)]);
    }
  };
  line(x + r, y, x + w - r, y, 0, -1);
  arc(x + w - r, y + r, -Math.PI / 2, 0);
  line(x + w, y + r, x + w, y + h - r, 1, 0);
  arc(x + w - r, y + h - r, 0, Math.PI / 2);
  line(x + w - r, y + h, x + r, y + h, 0, 1);
  arc(x + r, y + h - r, Math.PI / 2, Math.PI);
  line(x, y + h - r, x, y + r, -1, 0);
  arc(x + r, y + r, Math.PI, Math.PI * 1.5);

  // two octaves: a slow swell down the edge, and the fibre on top of it
  const n = pts.length;
  const slow = wander(n, 26, rand);
  const fine = wander(n, 5, rand);
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const [px, py, nx, ny] = pts[i];
    const d = (slow[i] * 0.72 + fine[i] * 0.34) * amp;
    const ox = px + nx * d, oy = py + ny * d;
    if (i === 0) ctx.moveTo(ox, oy);
    else ctx.lineTo(ox, oy);
  }
  ctx.closePath();
}

// ---- the corner motif ----

// A little palm over three lines of water, drawn to a box `size` tall with
// its base at (x, y). Pure paths, like everything else on this island.
function drawPalm(ctx, x, y, size, color) {
  const S = size;
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = color;
  ctx.strokeStyle = color;

  // trunk: a lean out to the left, thick at the sand, thin at the crown
  const topX = -S * 0.20, topY = -S * 0.66;
  ctx.beginPath();
  ctx.moveTo(-S * 0.075, 0);
  ctx.quadraticCurveTo(-S * 0.03, -S * 0.36, topX - S * 0.024, topY);
  ctx.lineTo(topX + S * 0.024, topY);
  ctx.quadraticCurveTo(S * 0.045, -S * 0.36, S * 0.075, 0);
  ctx.closePath();
  ctx.fill();

  // seven fronds off the crown, drooping harder the lower they start
  const fronds = [-2.85, -2.25, -1.75, -1.35, -0.9, -0.35, 0.2];
  for (const a of fronds) {
    const reach = S * (0.30 + 0.13 * Math.abs(Math.cos(a)));
    const tipX = topX + Math.cos(a) * reach;
    const tipY = topY + Math.sin(a) * reach * 0.72 + S * 0.10;
    const midX = topX + Math.cos(a) * reach * 0.55;
    const midY = topY + Math.sin(a) * reach * 0.62 - S * 0.05;
    const wide = S * 0.075;
    ctx.beginPath();
    ctx.moveTo(topX, topY);
    ctx.quadraticCurveTo(midX, midY - wide, tipX, tipY);
    ctx.quadraticCurveTo(midX, midY + wide, topX, topY);
    ctx.fill();
  }

  // two nuts tucked under the crown
  ctx.beginPath();
  ctx.arc(topX - S * 0.045, topY + S * 0.055, S * 0.036, 0, Math.PI * 2);
  ctx.arc(topX + S * 0.048, topY + S * 0.072, S * 0.032, 0, Math.PI * 2);
  ctx.fill();

  // the waterline it stands on
  ctx.lineWidth = S * 0.026;
  ctx.lineCap = 'round';
  ctx.globalAlpha = 0.75;
  for (let i = 0; i < 3; i++) {
    const yy = S * (0.055 + i * 0.075);
    const half = S * (0.34 - i * 0.075);
    ctx.beginPath();
    ctx.moveTo(-half, yy);
    ctx.quadraticCurveTo(-half * 0.4, yy - S * 0.035, 0, yy);
    ctx.quadraticCurveTo(half * 0.4, yy + S * 0.035, half, yy);
    ctx.stroke();
  }
  ctx.restore();
}

// shrink a font until the line fits the column it was given
function fitFont(ctx, text, px, family, maxW) {
  let size = px;
  for (let i = 0; i < 26; i++) {
    ctx.font = `${size}px ${family}`;
    if (ctx.measureText(text).width <= maxW) break;
    size *= 0.94;
  }
  return size;
}

export function buildPostcard({ renderer, scene, camera, player, sky, weather, getSeed }) {
  const shutter = document.getElementById('shutter');
  const toast = document.getElementById('toast');
  const toastBody = document.getElementById('toastBody');
  const toastMeta = document.getElementById('toastMeta');
  let toastT = null;
  let busy = false;

  function flash() {
    if (!shutter) return;
    shutter.classList.add('on');
    setTimeout(() => shutter.classList.remove('on'), 90);
  }

  function say(line, meta) {
    if (!toast) return;
    toastBody.textContent = line;
    toastMeta.textContent = meta || '';
    toast.classList.add('show');
    clearTimeout(toastT);
    toastT = setTimeout(() => toast.classList.remove('show'), 3600);
  }

  // The live view in CSS pixels, straight off the renderer rather than the
  // window: a hidden pane reports a zero-size window, and tooling still
  // wants a postcard out of it.
  function viewSize() {
    const el = renderer.domElement;
    const pr = renderer.getPixelRatio() || 1;
    const w = Math.round(el.width / pr) || window.innerWidth;
    const h = Math.round(el.height / pr) || window.innerHeight;
    return w > 8 && h > 8 ? [w, h] : [1280, 800];
  }

  // Re-render the live view at `w`x`h` and hand back a plain 2D canvas of it.
  // The read has to happen in this same tick: the context keeps no drawing
  // buffer between frames.
  function grab(w, h) {
    const el = renderer.domElement;
    const pr = renderer.getPixelRatio();
    const [vw, vh] = viewSize();
    renderer.setPixelRatio(1);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    out.getContext('2d').drawImage(el, 0, 0);
    // …and straight back to the window, before anything gets to paint
    renderer.setPixelRatio(pr);
    renderer.setSize(vw, vh);
    camera.aspect = vw / vh;
    camera.updateProjectionMatrix();
    return out;
  }

  function compose(shot, meta, rand) {
    const fit = Math.min(1, PHOTO_MAX / shot.width, PHOTO_MAX / shot.height);
    const PW = Math.round(shot.width * fit), PH = Math.round(shot.height * fit);
    const pad = Math.round(PW * 0.048);
    const hSize = Math.round(PW * 0.052);
    const cSize = Math.round(PW * 0.0165);
    const foot = Math.round(hSize * 1.55 + cSize * 2.2 + pad * 0.60);
    const cardW = PW + pad * 2;
    const cardH = pad + PH + foot;
    const bleed = Math.round(PW * 0.013);
    const amp = PW * 0.0026;

    const card = document.createElement('canvas');
    card.width = cardW + bleed * 2;
    card.height = cardH + bleed * 2;
    const ctx = card.getContext('2d');
    const X = bleed, Y = bleed;

    // ---- the stock: a deckled slab with a soft shadow under it ----
    ctx.save();
    ctx.shadowColor = 'rgba(42, 31, 20, 0.17)';
    ctx.shadowBlur = bleed * 1.7;
    ctx.shadowOffsetY = bleed * 0.45;
    deckledPath(ctx, X, Y, cardW, cardH, pad * 0.55, amp, rand);
    const paper = ctx.createLinearGradient(X, Y, X + cardW * 0.35, Y + cardH);
    paper.addColorStop(0, '#fbf3e4');
    paper.addColorStop(0.55, PAPER);
    paper.addColorStop(1, PAPER_EDGE);
    ctx.fillStyle = paper;
    ctx.fill();
    ctx.restore();

    // everything from here lives inside the torn edge
    ctx.save();
    deckledPath(ctx, X, Y, cardW, cardH, pad * 0.55, amp, rand);
    ctx.clip();

    // ---- the photograph ----
    const px = X + pad, py = Y + pad;
    ctx.save();
    ctx.shadowColor = 'rgba(40, 28, 18, 0.34)';
    ctx.shadowBlur = pad * 0.22;
    ctx.shadowOffsetY = pad * 0.06;
    ctx.fillStyle = '#2b2119';
    ctx.fillRect(px, py, PW, PH);
    ctx.restore();
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(shot, px, py, PW, PH);

    ctx.save();
    ctx.beginPath();
    ctx.rect(px, py, PW, PH);
    ctx.clip();
    // under the surface the live view wears a teal mask the render doesn't
    if (meta.sub > 0.01) {
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = `rgba(96, 176, 190, ${(0.30 * meta.sub).toFixed(3)})`;
      ctx.fillRect(px, py, PW, PH);
    }
    // The warm grade. Soft-light, not overlay: it warms the middles and the
    // highlights and leaves the blacks where they are, so a midnight sky
    // stays indigo instead of going sepia.
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle = 'rgba(255, 202, 138, 0.24)';
    ctx.fillRect(px, py, PW, PH);
    // …then the floor. Ink on paper has no true black, and a warm shadow is
    // most of what separates a print from a screenshot. Screen, not lighten:
    // it lifts the whole curve instead of clamping it, so a night beach
    // keeps its swash lines instead of flattening into one brown wall.
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = 'rgb(24, 21, 19)';
    ctx.fillRect(px, py, PW, PH);
    // …and the vignette the live view has in CSS
    ctx.globalCompositeOperation = 'multiply';
    const vig = ctx.createRadialGradient(
      px + PW / 2, py + PH / 2, Math.min(PW, PH) * 0.46,
      px + PW / 2, py + PH / 2, Math.hypot(PW, PH) * 0.66,
    );
    vig.addColorStop(0, '#ffffff');
    vig.addColorStop(0.74, 'rgba(253, 249, 243, 1)');
    vig.addColorStop(1, '#d3bda6');
    ctx.fillStyle = vig;
    ctx.fillRect(px, py, PW, PH);
    ctx.restore();

    ctx.strokeStyle = 'rgba(52, 38, 26, 0.30)';
    ctx.lineWidth = Math.max(1, PW * 0.0009);
    ctx.strokeRect(px + 0.5, py + 0.5, PW - 1, PH - 1);

    // ---- the greeting and the stamp under it ----
    const fy = py + PH;                       // top of the footer band
    const palmH = foot * 0.70;
    const palmX = px + PW - palmH * 0.30;
    const colW = PW - palmH * 0.92;           // text column, clear of the palm

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    const head = `Greetings from island #${meta.seed}`;
    const hPx = fitFont(ctx, head, hSize, SCRIPT, colW);
    ctx.font = `${hPx}px ${SCRIPT}`;
    const hy = fy + hSize * 0.92;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';   // a letterpress lift
    ctx.fillText(head, px + hPx * 0.02, hy + hPx * 0.022);
    ctx.fillStyle = INK;
    ctx.fillText(head, px, hy);

    ctx.letterSpacing = `${(cSize * 0.11).toFixed(1)}px`;
    const cPx = fitFont(ctx, meta.caption, cSize, MONO, colW);
    ctx.font = `${cPx}px ${MONO}`;
    ctx.fillStyle = CAPTION;
    ctx.fillText(meta.caption, px, fy + hSize * 1.55 + cSize * 0.9);
    ctx.letterSpacing = '0px';

    drawPalm(ctx, palmX, fy + foot * 0.70, palmH, 'rgba(28, 74, 94, 0.48)');

    // ---- one grain over the lot, so photo and paper share a surface ----
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = 0.09;
    const grain = ctx.createPattern(grainTile(rand), 'repeat');
    // coarse tooth, not per-pixel sparkle: it reads as paper from a metre
    // away, and it leaves the PNG something it can actually compress
    try { grain.setTransform(new DOMMatrix([GRAIN_SCALE, 0, 0, GRAIN_SCALE, 0, 0])); } catch (_) { /* older canvas: fine at 1:1 */ }
    ctx.fillStyle = grain;
    ctx.fillRect(X, Y, cardW, cardH);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.restore();

    return card;
  }

  // Compose a postcard from the view as it stands. save:false skips the
  // download (tooling wants the pixels, not a file).
  function shoot({ save = true } = {}) {
    if (busy) return null;
    busy = true;
    try {
      const seed = getSeed();
      const rand = mulberry32(subSeedOf(seed, 'postcard'));
      const [W0, H0] = viewSize();
      // …and never past what this GPU will actually hand back a frame from
      const lid = Math.min(MAX_EDGE, renderer.capabilities.maxTextureSize || MAX_EDGE);
      const long = Math.max(W0, H0);
      const k = Math.min(lid, Math.max(long * SS, PHOTO_MAX * OVER)) / long;
      const shot = grab(Math.round(W0 * k), Math.round(H0 * k));

      const w = weather.state();
      const when = todWords(sky);
      const where = coordWords(player.pos);
      const sky2 = WEATHER_WORDS[w.weather] || w.weather;
      const caption = [`island #${seed}`, where, when, sky2]
        .concat(w.bow ? ['a rainbow'] : [])
        .join(' · ');

      const card = compose(shot, {
        seed, caption, sub: player.subK || 0,
      }, rand);

      const file = `island-${seed}-postcard.png`;
      const link = new URL(window.location.href);
      link.searchParams.set('seed', String(seed));

      // tooling reads the composed card off here; the pane never has to
      // survive a download to see one
      window.__card = card;

      if (save) {
        flash();
        download(card, file);
        copy(link.href).then((ok) => {
          say('postcard saved', file + (ok ? ' · link copied' : ''));
        });
      }
      return { file, seed, at: where, when, weather: w.weather, link: link.href,
        size: [card.width, card.height] };
    } finally {
      busy = false;
    }
  }

  function download(card, file) {
    const go = (href, revoke) => {
      const a = document.createElement('a');
      a.href = href;
      a.download = file;
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      a.remove();
      if (revoke) setTimeout(() => URL.revokeObjectURL(href), 20000);
    };
    if (card.toBlob) {
      card.toBlob((b) => {
        if (b) go(URL.createObjectURL(b), true);
        else go(card.toDataURL('image/png'), false);
      }, 'image/png');
    } else {
      go(card.toDataURL('image/png'), false);
    }
  }

  // The island travels with the picture. The async clipboard is the right
  // door, but plenty of contexts refuse it (a denied permission, an embedded
  // pane, no secure origin), so the old textarea trick stands behind it — and
  // hands focus straight back, or a pointer-locked look would drop mid-shot.
  async function copy(url) {
    try {
      await navigator.clipboard.writeText(url);
      return true;
    } catch (_) { /* …refused: try the old way, we still hold the gesture */ }
    const was = document.activeElement;
    const ta = document.createElement('textarea');
    ta.value = url;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0';
    document.body.appendChild(ta);
    let ok = false;
    try {
      ta.select();
      ok = document.execCommand('copy');
    } catch (_) { /* nothing left to try */ }
    ta.remove();
    if (was && was.focus) was.focus();
    return ok;
  }

  return { shoot };
}
