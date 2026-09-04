// The field journal: what you have seen of the island's animals, kept in
// the browser and carried from island to island (the cast is the same on
// every seed, so the record is the naturalist's, not the island's).
//
// Three parts wired together here. The spotter (spots.js) watches the live
// world and reports a sighting; the record below stamps it (which island,
// what hour, what sky) and decides whether a page has just opened; the
// notebook (notebook.js) shows it all when J is pressed. Sightings that
// land within a couple of seconds of each other share one toast, since the
// pond can hand you four frogs at once.
//
// A page is `new` from the moment it opens until you have actually turned to
// it and closed the book again: turning back and forth inside one reading
// never clears it, four frogs at once leave three marks after you read one,
// and the red dot on the J button stays lit while any mark remains.
//
// Persistence is one localStorage key, versioned. Storage can be blocked
// (private windows, embedded frames): every touch is wrapped, and the
// journal then simply lives for the session.

import { PAGES, PAGE_BY_ID, PAGE_OF_SPOT } from './entries.js';
import { buildSpotter } from './spots.js';
import { buildPortraits } from './portrait.js';
import { buildNotebook } from './notebook.js';
import { toast } from '../toast.js';
import { todWords, WEATHER_WORDS } from '../postcard.js';

const KEY = 'cove-journal-v1';
const BUNDLE_MS = 2500; // sightings this close together share one toast

function load() {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) {
      const d = JSON.parse(raw);
      if (d && d.v === 1 && d.found && d.pages) return d;
    }
  } catch (_) { /* blocked or garbled: start fresh */ }
  return { v: 1, found: {}, pages: {} };
}

export function buildJournal({
  renderer, camera, player, sky, weather, getSeed, world, onTouchUI, blocked, button,
}) {
  let data = load();
  const save = () => {
    try { window.localStorage.setItem(KEY, JSON.stringify(data)); } catch (_) { /* fine */ }
  };

  // ---- the record ----
  const unlocked = (pid) => PAGE_BY_ID.get(pid).spots.some((s) => data.found[s.id]);
  const foundCount = () => PAGES.reduce((n, p) => n + (unlocked(p.id) ? 1 : 0), 0);
  const stages = (pid) => new Set(PAGE_BY_ID.get(pid).spots.filter((s) => data.found[s.id]).map((s) => s.id));
  // the earliest sighting on a page is the one the stamp remembers
  function stamp(pid) {
    let best = null;
    for (const s of PAGE_BY_ID.get(pid).spots) {
      const f = data.found[s.id];
      if (f && (!best || (f.t || 0) < (best.t || 0))) best = f;
    }
    return best;
  }
  function islands() {
    const seen = new Set();
    for (const k in data.found) seen.add(data.found[k].seed);
    return [...seen];
  }
  const anyNew = () => PAGES.some((p) => data.pages[p.id] === 'new');

  function stampNow() {
    const w = weather() ? weather().state().weather : null;
    return {
      seed: getSeed(),
      when: todWords(sky),
      sky: (w && WEATHER_WORDS[w]) || w || 'clear',
      day: Math.floor(sky.dayTime()),
      t: Date.now(),
    };
  }

  // ---- the red dot ----
  function updateDot() {
    if (button) button.classList.toggle('unread', anyNew());
  }

  // ---- sightings ----
  let pending = [];
  let pendingT = null;
  function flush() {
    const list = pending;
    pending = [];
    pendingT = null;
    if (!list.length) return;
    if (list.length === 1) toast('a new page in the journal', list[0].name);
    else toast(`${list.length} new pages in the journal`, list.map((p) => p.name).join(' · '));
  }
  function onSeen(spotId) {
    const page = PAGE_OF_SPOT.get(spotId);
    if (!page || data.found[spotId]) return;
    const had = unlocked(page.id);
    data.found[spotId] = stampNow();
    // a new page, or a new tick on a page already open (the turtle's three
    // ages): both are news, both mark the page
    data.pages[page.id] = 'new';
    if (!had) pending.push(page);
    // a page that opened moments ago is still in the bundle: its extra tick
    // rides along instead of announcing itself (unlock('all') stays one toast)
    else if (!pending.includes(page)) toast('a new note in the journal', page.name);
    save();
    updateDot();
    if (!had) {
      clearTimeout(pendingT);
      pendingT = setTimeout(flush, BUNDLE_MS);
    }
  }

  const spotter = buildSpotter({
    world, player, camera,
    isFound: (sid) => !!data.found[sid],
    onSeen,
  });

  // ---- the book ----
  const portraits = buildPortraits(renderer);
  let open = false;
  let hadLock = false;
  let newAtOpen = new Set();
  let visited = new Set();

  const book = buildNotebook({
    data: {
      unlocked, stamp, stages, islands,
      found: foundCount,
      isNew: (pid) => newAtOpen.has(pid),
    },
    portraits,
    onVisit: (pid) => visited.add(pid),
    onClose: () => close(),
  });

  function openBook() {
    if (open || blocked()) return false;
    open = true;
    if (button) button.blur(); // else the next Space (jump) re-clicks it
    hadLock = document.pointerLockElement != null;
    if (hadLock && document.exitPointerLock) document.exitPointerLock();
    player.enabled = false; // stand still while you read
    player.keys.clear();    // a key held as it opened must not keep you walking
    newAtOpen = new Set(PAGES.filter((p) => data.pages[p.id] === 'new').map((p) => p.id));
    visited = new Set();
    book.open();
    return true;
  }

  function close() {
    if (!open) return false;
    open = false;
    book.close();
    // only the pages you actually turned to lose their mark
    for (const id of visited) if (newAtOpen.has(id) && data.pages[id] === 'new') data.pages[id] = 'seen';
    save();
    updateDot();
    player.keys.clear();
    player.enabled = true;
    if (hadLock && !(onTouchUI && onTouchUI())) player.requestLock();
    return true;
  }

  updateDot();

  return {
    // one sweep of the spotter, on the world clock. Nothing to see while the
    // book is open or the island is otherwise folded away.
    update(dt) {
      if (open || !player.enabled || blocked()) return;
      spotter.update(dt);
    },
    open: openBook,
    close,
    toggle: () => (open ? close() : openBook()),
    isOpen: () => open,
    key: (e) => book.key(e),
    // ---- tooling (__beach.journal) ----
    debug: {
      state: () => ({
        found: Object.keys(data.found),
        pages: Object.fromEntries(PAGES.map((p) => [p.id, unlocked(p.id) ? (data.pages[p.id] || 'seen') : 'locked'])),
        count: foundCount(),
        total: PAGES.length,
        islands: islands(),
        open,
        book: book.where(),
      }),
      // what the spotter can see of every animal right now
      survey: () => spotter.survey(),
      // open pages without walking: a spot id, a page id, or 'all'
      unlock(what = 'all') {
        const spots = what === 'all'
          ? PAGES.flatMap((p) => p.spots.map((s) => s.id))
          : PAGE_BY_ID.has(what) ? PAGE_BY_ID.get(what).spots.map((s) => s.id) : [what];
        for (const s of spots) onSeen(s);
        return foundCount();
      },
      // instant toast for the pending sightings (skip the bundling wait)
      flush,
      reset() {
        data = { v: 1, found: {}, pages: {} };
        save();
        updateDot();
        portraits.forget();
        return 'journal cleared';
      },
      open: openBook,
      close,
      turn: (n = 1) => book.turn(book.where().cur + n),
      goto: (id) => book.goto(id),
      instant: (on = true) => book.setInstant(on),
      pose: (deg) => book.hold(deg),
      bend: (on = true) => book.setBend(on),
      refresh: () => book.refresh(),
      portrait: (id) => {
        const page = PAGES.find((p) => p.portrait === id);
        return portraits.draw(id, { skip: page && page.plateSkip ? page.plateSkip : null });
      },
    },
  };
}
