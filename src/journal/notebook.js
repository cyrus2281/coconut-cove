// The notebook itself: a paper book folded over the view, with pages that
// turn. Pure DOM (look in index.html under #notebook); the world keeps
// running behind the dim, the way it does behind the chart and the guide.
//
// Layout is decided, not chosen: a landscape window wide enough for two
// pages gets the spread (plate on the left, the entry on the right), a
// portrait window or a phone gets one page with the plate over the facts.
// Both are the same DOM with one class flipped, and both turn the same way.
//
// The turn is one leaf, a card with a front and a back face hinged at the
// spine (CSS 3D, no library). A drag scrubs its angle live and lets go into
// a spring to whichever side is nearer; a key or a click on the outer edge
// turns a whole page; a name in the contents riffles a few blank leaves and
// lands on its entry. Everything the leaf shows is painted on demand from
// the same renderers that paint the static pages, so there is only one
// notion of what a page looks like.
//
// The items the book turns through: the contents (one spread, or two single
// pages), one item per journal page, then the record at the end.

import { PAGES, HABITATS, pagesIn } from './entries.js';

const TURN_MS = 560;    // a full page turn
const RIFFLE_MS = 150;  // one blank leaf of a riffle
const RIFFLE_MAX = 3;   // blank leaves before landing on a jump
const COMMIT = 0.32;    // a scrub past this share of the arc completes the turn
const FLING = 0.55;     // px per ms: a flick this fast completes it regardless

const HAB_LABEL = new Map(HABITATS);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function el(tag, cls, parent) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (parent) parent.appendChild(e);
  return e;
}

export function buildNotebook({ data, portraits, onVisit, onClose }) {
  // ---- DOM ----
  const root = el('div', null);
  root.id = 'notebook';
  const book = el('div', 'jbook', root);
  const left = el('div', 'jpage jleft', book);
  const right = el('div', 'jpage jright', book);
  const leaf = el('div', 'jleaf', book);
  const front = el('div', 'jface jfront', leaf);
  const back = el('div', 'jface jback', leaf);
  const sheets = {
    left: el('div', 'jsheet', left),
    right: el('div', 'jsheet', right),
    front: el('div', 'jsheet', front),
    back: el('div', 'jsheet', back),
  };
  // the ribbon bookmark: a tab of red cloth over the top of the page on
  // every spread but the contents, and the quick way back there from deep
  // in the book (C and Home do the same from the keyboard)
  const ribbon = el('button', 'jribbon', book);
  ribbon.type = 'button';
  ribbon.textContent = 'contents';
  ribbon.title = 'back to the contents (C)';
  ribbon.setAttribute('aria-label', 'back to the contents');
  const closeBtn = el('button', null, root);
  closeBtn.id = 'notebookClose';
  closeBtn.title = 'close (esc)';
  closeBtn.setAttribute('aria-label', 'close the journal');
  closeBtn.textContent = '✕';
  const hint = el('div', 'jhint', root);
  hint.innerHTML = '<span class="kb">← → turn the page · click a name in the contents · the ribbon or C brings you back · esc or J closes</span>'
    + '<span class="tc">swipe to turn · tap a name in the contents · the ribbon brings you back · tap the dim to close</span>';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'field journal');
  document.body.appendChild(root);

  let open = false;
  let spread = true;
  let items = [];
  let cur = 0;
  let turning = false;
  let theta = 0;
  let pw = 0;
  let raf = 0;
  let instant = false; // tooling: no animation frames (a hidden pane never ticks them)

  // ---------------------------------------------------------------- items
  function buildItems() {
    items = spread ? [{ kind: 'toc' }] : [{ kind: 'toc', half: 0 }, { kind: 'toc', half: 1 }];
    PAGES.forEach((p, i) => items.push({ kind: 'entry', i, id: p.id }));
    items.push({ kind: 'end' });
  }
  const itemOfEntry = (i) => (spread ? 1 : 2) + i;
  // the plate's page number, and the facts page after it in the spread
  const pageNo = (i) => (spread ? 2 * i + 1 : i + 1);

  // ------------------------------------------------------------- painting
  const head = (run, pn) => `<div class="jhead"><span class="jrun">${esc(run)}</span><span class="jpn">${pn == null ? '' : pn}</span></div>`;
  const empty = () => '<p class="jempty">not yet sighted</p>';

  function tocHTML(half) {
    const habs = half === 0 ? HABITATS.slice(0, 4) : HABITATS.slice(4);
    let s = head('contents', null);
    if (half === 0) s += '<h2 class="jtitle">a field journal of the cove</h2>';
    s += '<div class="jtoc">';
    for (const [key, label] of habs) {
      s += `<h3>${esc(label)}</h3>`;
      for (const p of pagesIn(key)) {
        const i = PAGES.indexOf(p);
        const un = data.unlocked(p.id);
        const badge = un && data.isNew(p.id) ? '<span class="jnew">new</span>' : '';
        const nm = un ? esc(p.name) : '<span class="jdots">· · · · · · · · · · · ·</span>';
        s += un
          ? `<a class="jrow found" data-entry="${i}"><span class="jnm">${nm}${badge}</span><i></i><span class="jpg">${pageNo(i)}</span></a>`
          : `<div class="jrow locked"><span class="jnm">${nm}</span><i></i><span class="jpg">${pageNo(i)}</span></div>`;
      }
    }
    s += '</div>';
    if (half === 1) s += `<p class="jtally">${data.found()} of ${PAGES.length} recorded</p>`;
    return s;
  }

  const plateHTML = (p, i) => `<figure class="jplate" data-portrait="${esc(p.portrait)}"${p.plateSkip ? ` data-skip="${esc(p.plateSkip.join(' '))}"` : ''}><div class="jpending">sketching…</div></figure><p class="jplateno">plate ${i + 1}</p>`;

  function bodyHTML(p) {
    const badge = data.isNew(p.id) ? '<span class="jnew">new</span>' : '';
    let s = `<h2 class="jname">${esc(p.name)}${badge}</h2><p class="jlatin">${esc(p.latin)}</p>`;
    s += '<ul class="jfacts">' + p.facts.map((f) => `<li>${esc(f)}</li>`).join('') + '</ul>';
    if (p.spots.length > 1) {
      const st = data.stages(p.id);
      s += '<ul class="jstages">' + p.spots.map((sp) => {
        const on = st.has(sp.id);
        return `<li class="${on ? 'on' : ''}"><b>${on ? '✓' : ''}</b>${esc(sp.label)}</li>`;
      }).join('') + '</ul>';
    }
    const st = data.stamp(p.id);
    if (st) s += `<p class="jstamp">first sighted · island #${st.seed} · ${esc(st.when)} · ${esc(st.sky)}</p>`;
    return s;
  }

  function sketchHTML(i) {
    const p = PAGES[i];
    const h = head(HAB_LABEL.get(p.habitat), pageNo(i));
    return data.unlocked(p.id) ? h + plateHTML(p, i) : h + empty();
  }
  function factsHTML(i) {
    const p = PAGES[i];
    const h = head(HAB_LABEL.get(p.habitat), pageNo(i) + 1);
    return data.unlocked(p.id) ? h + bodyHTML(p) : h + empty();
  }
  function singleHTML(i) {
    const p = PAGES[i];
    const h = head(HAB_LABEL.get(p.habitat), pageNo(i));
    return data.unlocked(p.id) ? h + plateHTML(p, i) + bodyHTML(p) : h + empty();
  }
  function endHTML() {
    const n = data.found();
    const isl = data.islands();
    let s = head('the record', null);
    s += `<h2 class="jname">the record so far</h2><p class="jtally big">${n} of ${PAGES.length} animals</p>`;
    if (isl.length) s += `<p class="jislands">kept on ${isl.map((x) => 'island #' + x).join(', ')}</p>`;
    s += n >= PAGES.length ? '<p class="jdone">complete</p>' : '<p class="jempty">keep walking</p>';
    return s;
  }
  const backCoverHTML = () => '<p class="jfin">· fin ·</p>';

  // the plates are drawn the first time a page asks for one; a face that
  // was repainted before the sketch came back simply drops it
  function hydrate(sheet) {
    for (const fig of sheet.querySelectorAll('figure[data-portrait]')) {
      const set = (url) => {
        const img = new Image();
        img.alt = '';
        img.src = url;
        fig.replaceChildren(img);
        fig.classList.add('drawn');
      };
      // a plate already drawn goes in right now, so a leaf cloned from this
      // sheet a moment later (the bend's strips) carries it too
      const ready = portraits.peek(fig.dataset.portrait);
      if (ready) { set(ready); continue; }
      const skip = fig.dataset.skip ? fig.dataset.skip.split(' ') : null;
      portraits.draw(fig.dataset.portrait, { skip }).then((url) => {
        if (url && fig.isConnected) set(url);
      }).catch((e) => console.warn('journal: plate failed', fig.dataset.portrait, e));
    }
  }

  // paint one sheet with one item's face. side: left | right | single | blank
  function paint(sheet, item, side) {
    if (!item || side === 'blank') {
      sheet.className = 'jsheet blank';
      sheet.innerHTML = '';
      return;
    }
    let html = '';
    if (item.kind === 'toc') html = tocHTML(side === 'left' ? 0 : side === 'right' ? 1 : item.half);
    else if (item.kind === 'entry') html = side === 'left' ? sketchHTML(item.i) : side === 'right' ? factsHTML(item.i) : singleHTML(item.i);
    else if (item.kind === 'end') html = side === 'right' ? backCoverHTML() : endHTML();
    sheet.className = `jsheet ${item.kind} ${side}`;
    sheet.innerHTML = html;
    hydrate(sheet);
  }

  function show(i) {
    cur = clamp(i, 0, items.length - 1);
    const it = items[cur];
    if (spread) { paint(sheets.left, it, 'left'); paint(sheets.right, it, 'right'); }
    else paint(sheets.right, it, 'single');
    leaf.style.display = 'none';
    shown();
  }

  // the plates either side of the page you are on, drawn ahead of time so a
  // turning leaf carries its sketch instead of a "sketching…" placeholder
  function prefetch() {
    for (const k of [cur - 1, cur + 1]) {
      const it = items[k];
      if (!it || it.kind !== 'entry' || !data.unlocked(it.id)) continue;
      const p = PAGES[it.i];
      if (!portraits.has(p.portrait)) {
        portraits.draw(p.portrait, { skip: p.plateSkip || null }).catch(() => {});
      }
    }
  }

  function shown() {
    const it = items[cur];
    if (it.kind === 'entry' && data.unlocked(it.id)) onVisit(it.id);
    prefetch();
    root.classList.toggle('at-start', cur === 0);
    root.classList.toggle('at-end', cur === items.length - 1);
    root.classList.toggle('on-contents', it.kind === 'toc'); // no ribbon on the contents
  }

  // ---------------------------------------------------------------- the leaf
  // A hand turns a page from its top corner, so the free edge leads a little
  // and the sheet leans as it lifts; the lean and a touch of foreshortening
  // peak at the vertical and vanish flat on either page.
  const LEAN = 2.4;   // degrees of skew at the vertical
  const BOW = 0.05;   // share of width lost to the bow at the vertical

  // ---- the bend (experimental; `bend` switches it, `bend(false)` in the
  // console falls back to the rigid card) ----
  // The leaf is cut into N vertical strips, each a clone of the face clipped
  // to its own column, hinged one after another so the free edge can lead
  // the spine: the sheet curls up from its corner, rolls over the vertical
  // and lays down tip first. Every strip is a flat element with its own
  // backface, so the pair for one column (front, back) never both show, and
  // each carries its own --lift, which is what shades the curl. Positions
  // are accumulated in JS rather than nested, because a nested chain could
  // not clip its columns (overflow flattens a 3D context).
  const N_STRIPS = 12;
  const BEND_A = 26;   // degrees the free edge leads the spine at the vertical
  let bend = true;
  let bendDir = 1;     // +1 turning forward (0 → 180), -1 back
  const strips = [];   // { f, b } per column
  const stripsBox = el('div', 'jstrips', leaf);

  function cloneSheet(master, left) {
    const c = master.cloneNode(true);
    c.style.left = left.toFixed(2) + 'px';
    c.style.width = pw.toFixed(2) + 'px';
    return c;
  }
  // (re)build the strips from the two painted faces; called whenever the
  // leaf is about to show with new content
  function buildStrips() {
    leaf.classList.toggle('bend', bend);
    if (!bend) { stripsBox.replaceChildren(); strips.length = 0; return; }
    const w = pw / N_STRIPS;
    while (strips.length < N_STRIPS) {
      strips.push({ f: el('div', 'jstrip jsf', stripsBox), b: el('div', 'jstrip jsb', stripsBox) });
    }
    for (let i = 0; i < N_STRIPS; i++) {
      const { f, b } = strips[i];
      f.style.width = b.style.width = (w + 1.2).toFixed(2) + 'px'; // a hair over: no seams
      f.replaceChildren(cloneSheet(sheets.front, -i * w));
      // turned over, strip i lands on the left page's column N-1-i
      b.replaceChildren(cloneSheet(sheets.back, -(N_STRIPS - 1 - i) * w));
    }
  }

  function setTheta(deg) {
    theta = deg;
    const lift = Math.sin((deg * Math.PI) / 180);
    const lean = `skewY(${(-LEAN * lift).toFixed(2)}deg) scaleX(${(1 - BOW * lift).toFixed(3)})`;
    if (bend && strips.length) {
      leaf.style.transform = lean; // the lean is the whole sheet's; the strips turn
      const w = pw / N_STRIPS;
      // the free edge leads, most at the vertical, and lifts off early
      const lead = BEND_A * Math.pow(Math.max(lift, 0), 0.6) * bendDir;
      let x = 0, z = 0;
      for (let i = 0; i < N_STRIPS; i++) {
        const s = (i + 1) / N_STRIPS;
        const phi = clamp(deg + lead * Math.pow(s, 1.7), 0, 180);
        const { f, b } = strips[i];
        const hinge = `translate3d(${x.toFixed(2)}px, 0, ${z.toFixed(2)}px) rotateY(${(-phi).toFixed(2)}deg)`;
        f.style.transform = hinge;
        b.style.transform = `${hinge} translateX(${w.toFixed(2)}px) rotateY(180deg)`;
        const l = Math.sin((phi * Math.PI) / 180).toFixed(3);
        f.style.setProperty('--lift', l);
        b.style.setProperty('--lift', l);
        const r = (phi * Math.PI) / 180;
        x += w * Math.cos(r);
        z += w * Math.sin(r);
      }
    } else {
      leaf.style.transform = `rotateY(${-deg}deg) ${lean}`;
    }
    book.style.setProperty('--lift', lift.toFixed(3));
    // the leaf's own shading darkens toward the spine on whichever face shows
    book.style.setProperty('--face', deg > 90 ? '1' : '0');
  }

  // Paper peels slowly and falls fast. `peel` is a whole turn: the sheet
  // eases up to the vertical over the first three fifths of the time and
  // drops through the rest, gathering speed and stopping on the page. `fall`
  // finishes a turn let go past the vertical; `back` lays a lifted leaf down.
  const smooth = (k) => k * k * (3 - 2 * k);
  const EASE = {
    peel(k) {
      const up = 0.58;
      if (k < up) return 0.5 * smooth(k / up);
      const u = (k - up) / (1 - up);
      return 0.5 + 0.5 * (1 - Math.pow(1 - Math.pow(u, 1.6), 1.15));
    },
    fall: (k) => Math.pow(k, 1.6),
    back: (k) => 1 - Math.pow(1 - k, 2),
  };

  function animate(from, to, ms, ease = 'peel') {
    cancelAnimationFrame(raf);
    return new Promise((done) => {
      if (instant || ms <= 0) { setTheta(to); done(); return; }
      const t0 = performance.now();
      const f = EASE[ease] || EASE.peel;
      const step = (now) => {
        const k = Math.min(1, (now - t0) / ms);
        setTheta(from + (to - from) * f(k));
        if (k < 1) raf = requestAnimationFrame(step);
        else done();
      };
      raf = requestAnimationFrame(step);
    });
  }

  // one leaf flying from one angle to another with the given faces
  async function flip(fromDeg, toDeg, ms, frontItem, frontSide, backItem, backSide) {
    paint(sheets.front, frontItem, frontSide);
    paint(sheets.back, backItem, backSide);
    bendDir = toDeg > fromDeg ? 1 : -1;
    buildStrips();
    setTheta(fromDeg);
    leaf.style.display = '';
    await animate(fromDeg, toDeg, ms);
    leaf.style.display = 'none';
  }

  // set the stage for a turn toward `target`: statics show what will be
  // uncovered, the leaf carries what moves. Leaves the leaf up at its start.
  function prepare(target) {
    const fwd = target > cur;
    const here = items[cur], next = items[target];
    bendDir = fwd ? 1 : -1;
    if (fwd) {
      paint(sheets.front, here, spread ? 'right' : 'single');
      paint(sheets.back, next, spread ? 'left' : 'blank');
      paint(sheets.right, next, spread ? 'right' : 'single');
      buildStrips();
      setTheta(0);
    } else {
      paint(sheets.back, here, spread ? 'left' : 'blank');
      paint(sheets.front, next, spread ? 'right' : 'single');
      if (spread) paint(sheets.left, next, 'left');
      buildStrips();
      setTheta(180);
    }
    leaf.style.display = '';
    return fwd;
  }
  // ...and land it
  function land(target) {
    const fwd = target > cur;
    const next = items[target];
    if (fwd) { if (spread) paint(sheets.left, next, 'left'); }
    else paint(sheets.right, next, spread ? 'right' : 'single');
    leaf.style.display = 'none';
    cur = target;
    shown();
  }
  // ...or put it back where it was
  function abort(target) {
    const fwd = target > cur;
    const here = items[cur];
    if (fwd) paint(sheets.right, here, spread ? 'right' : 'single');
    else if (spread) paint(sheets.left, here, 'left');
    leaf.style.display = 'none';
  }

  async function turn(target, ms = TURN_MS) {
    if (turning || !open) return false;
    target = clamp(target, 0, items.length - 1);
    if (target === cur) return false;
    turning = true;
    const fwd = prepare(target);
    await animate(fwd ? 0 : 180, fwd ? 180 : 0, ms);
    land(target);
    turning = false;
    return true;
  }

  // a jump from the contents: the destination is put under everything
  // first, then a few blank leaves riffle past before the real one lands
  async function jump(target) {
    if (turning || !open) return false;
    target = clamp(target, 0, items.length - 1);
    const dist = Math.abs(target - cur);
    if (dist <= 1) return turn(target);
    turning = true;
    const fwd = target > cur;
    const here = items[cur], next = items[target];
    const ghosts = Math.min(RIFFLE_MAX, dist - 1);
    if (fwd) {
      paint(sheets.right, next, spread ? 'right' : 'single');
      await flip(0, 180, RIFFLE_MS, here, spread ? 'right' : 'single', null, 'blank');
      if (spread) paint(sheets.left, null, 'blank');
      for (let k = 0; k < ghosts; k++) await flip(0, 180, RIFFLE_MS, null, 'blank', null, 'blank');
      if (spread) {
        await flip(0, 180, TURN_MS * 0.7, null, 'blank', next, 'left');
        paint(sheets.left, next, 'left');
      }
    } else {
      if (spread) paint(sheets.left, next, 'left');
      await flip(180, 0, RIFFLE_MS, null, 'blank', here, spread ? 'left' : 'blank');
      paint(sheets.right, null, 'blank');
      for (let k = 0; k < ghosts; k++) await flip(180, 0, RIFFLE_MS, null, 'blank', null, 'blank');
      await flip(180, 0, TURN_MS * 0.7, next, spread ? 'right' : 'single', null, 'blank');
      paint(sheets.right, next, spread ? 'right' : 'single');
    }
    cur = target;
    turning = false;
    shown();
    return true;
  }

  // ---------------------------------------------------------------- input
  // a drag scrubs the leaf; a short press on the outer edge turns a page
  let drag = null;
  book.addEventListener('pointerdown', (e) => {
    if (!open || e.button !== 0) return;
    // a press whose release never arrived (the pointer left the window, the
    // tab lost focus) must not hold the book: settle it before the new one
    if (drag) endDrag(null);
    if (turning) return;
    if (e.target.closest('a.jrow, .jribbon')) return; // links and the ribbon are clicks, not drags
    drag = { x0: e.clientX, y0: e.clientY, mode: null, target: -1, vx: 0, lastX: e.clientX, lastT: performance.now() };
    try { book.setPointerCapture(e.pointerId); } catch (_) { /* fine */ }
  });
  book.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const now = performance.now();
    const dtms = Math.max(1, now - drag.lastT);
    drag.vx = drag.vx * 0.6 + ((e.clientX - drag.lastX) / dtms) * 0.4;
    drag.lastX = e.clientX; drag.lastT = now;
    const dx = e.clientX - drag.x0;
    if (drag.mode === null) {
      if (Math.abs(dx) < 10) return;
      const fwd = dx < 0;
      const target = cur + (fwd ? 1 : -1);
      if (target < 0 || target >= items.length) { drag.mode = 'dead'; return; }
      drag.mode = 'scrub';
      drag.target = target;
      turning = true;
      prepare(target);
    }
    if (drag.mode !== 'scrub') return;
    const k = clamp(Math.abs(dx) / Math.max(pw, 1), 0, 1);
    const fwd = drag.target > cur;
    // dragging back across the start puts the leaf down again, no further
    setTheta(fwd ? (dx < 0 ? k * 180 : 0) : (dx > 0 ? 180 - k * 180 : 180));
  });
  async function endDrag(e) {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (d.mode === 'scrub') {
      const fwd = d.target > cur;
      const progress = fwd ? theta / 180 : 1 - theta / 180;
      const fling = fwd ? d.vx < -FLING : d.vx > FLING;
      const commit = progress > COMMIT || fling;
      const restMs = Math.max(120, TURN_MS * (commit ? 1 - progress : progress) * 0.9);
      if (commit) {
        await animate(theta, fwd ? 180 : 0, restMs, 'fall');
        land(d.target);
      } else {
        await animate(theta, fwd ? 0 : 180, restMs, 'back');
        abort(d.target);
      }
      turning = false;
      return;
    }
    if (d.mode === null && e && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 8) {
      // a press, not a drag: the outer third of a page turns it
      const r = book.getBoundingClientRect();
      const x = e.clientX - r.left;
      const w = r.width;
      const edge = spread ? pw * 0.38 : pw * 0.3;
      if (x < edge) turn(cur - 1);
      else if (x > w - edge) turn(cur + 1);
    }
  }
  book.addEventListener('pointerup', endDrag);
  book.addEventListener('pointercancel', () => endDrag(null));
  // releases the book never hears about (capture lost, pointer gone, the
  // window blurred mid-drag) settle the leaf instead of freezing it
  book.addEventListener('lostpointercapture', () => { if (drag) endDrag(null); });
  window.addEventListener('pointerup', (e) => { if (drag) endDrag(e); });
  window.addEventListener('blur', () => { if (drag) endDrag(null); });
  book.addEventListener('click', (e) => {
    if (e.target.closest('.jribbon')) { jump(0); return; }
    const a = e.target.closest('a.jrow[data-entry]');
    if (!a) return;
    e.preventDefault();
    jump(itemOfEntry(+a.dataset.entry));
  });
  closeBtn.addEventListener('click', () => onClose());
  root.addEventListener('click', (e) => { if (e.target === root) onClose(); });

  // keys while the book is up; returns true when the key was the book's
  function key(e) {
    switch (e.code) {
      case 'ArrowRight': case 'KeyD': case 'PageDown': case 'Space': turn(cur + 1); return true;
      case 'ArrowLeft': case 'KeyA': case 'PageUp': turn(cur - 1); return true;
      case 'Home': case 'KeyC': jump(0); return true;
      case 'End': jump(items.length - 1); return true;
      case 'Escape': case 'KeyJ': onClose(); return true;
      default: return false;
    }
  }

  // ---------------------------------------------------------------- layout
  function layout() {
    const W = window.innerWidth, H = window.innerHeight;
    const wantSpread = W >= 720 && W / H >= 1.15;
    let ph;
    if (wantSpread) {
      ph = Math.min(H * 0.86, (W * 0.94) / 2 / 0.72);
      pw = ph * 0.72;
    } else {
      ph = Math.min(H * 0.84, (W * 0.92) / 0.7);
      pw = ph * 0.7;
    }
    // keep your place across a mode change: the same entry, the same item kind
    const was = items[cur];
    spread = wantSpread;
    root.classList.toggle('spread', spread);
    root.classList.toggle('single', !spread);
    root.style.setProperty('--pw', pw.toFixed(1) + 'px');
    root.style.setProperty('--ph', ph.toFixed(1) + 'px');
    root.style.setProperty('--bw', (spread ? 2 * pw : pw).toFixed(1) + 'px');
    root.style.setProperty('--fs', (ph / 40).toFixed(2) + 'px');
    buildItems();
    if (!was) cur = 0;
    else if (was.kind === 'entry') cur = itemOfEntry(was.i);
    else if (was.kind === 'end') cur = items.length - 1;
    else cur = Math.min(cur, spread ? 0 : 1);
  }
  window.addEventListener('resize', () => { if (open) { layout(); show(cur); } });

  // ---------------------------------------------------------------- open / close
  function openBook() {
    if (open) return false;
    open = true;
    cancelAnimationFrame(raf);
    turning = false;
    items = [];
    layout();
    show(0);
    root.classList.add('show');
    return true;
  }
  function closeBook() {
    if (!open) return false;
    open = false;
    cancelAnimationFrame(raf);
    turning = false;
    root.classList.remove('show');
    return true;
  }

  return {
    open: openBook,
    close: closeBook,
    isOpen: () => open,
    key,
    turn,
    jump,
    // jump straight to a journal page by id (tooling and the contents)
    goto: (id) => jump(itemOfEntry(PAGES.findIndex((p) => p.id === id))),
    // repaint the current spread (a plate arrived, a state changed)
    refresh: () => { if (open && !turning) show(cur); },
    setInstant: (on) => { instant = !!on; },
    // the experimental curl on or off (the rigid card is the fallback)
    setBend(on) {
      bend = !!on;
      if (leaf.style.display !== 'none') { buildStrips(); setTheta(theta); }
      return bend;
    },
    // tooling: hold the next leaf mid-turn at an angle (0..180), so a
    // screenshot can catch the fold; hold(null) puts it back down
    hold(deg) {
      if (!open) return false;
      if (deg == null) {
        if (turning) { abort(cur + 1); turning = false; }
        return true;
      }
      if (cur + 1 >= items.length) return false;
      if (!turning) { turning = true; prepare(cur + 1); }
      setTheta(clamp(deg, 0, 180));
      return true;
    },
    // for the tooling: what is showing
    where: () => ({
      cur, item: items[cur] ? { ...items[cur] } : null, spread, items: items.length,
      turning, dragging: !!drag, theta: Math.round(theta),
    }),
    root,
  };
}
