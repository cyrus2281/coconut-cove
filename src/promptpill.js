// The little capsules that float above the bottom of the screen when the
// world offers you something: "E  lie back", "B  build a sandcastle". On a
// keyboard they are keycap hints; on a touchscreen they are the tap (or
// press-and-hold) target for the same action, so a thumb never needs a key.
//
// Look is in .promptRow / .promptPill in index.html, which is also where a
// touchscreen grows them into 46px thumb targets. Only the per-row height and
// each pill's visibility are set here, since those are data, not style.
//
// Rows sit at a fixed height and lift clear of the thumb controls while they
// are up: the touch offsets clear the DIVE button, the tallest of them, not
// just the joystick, and a second row stacks above the first. Pointer events
// only turn on while a pill is visible, so an invisible one can never
// swallow a tap meant for the world.

// bottom offsets in px: [mouse, touch]. The touch row for a second prompt
// stacks a pill's height above the first (see the sandcastle's row).
export const ROW_ONE = { bottom: 64, bottomTouch: 258 };
export const ROW_TWO = { bottom: 104, bottomTouch: 314 };

export function promptRow(id, { bottom, bottomTouch } = ROW_ONE) {
  const row = document.createElement('div');
  row.id = id;
  row.className = 'promptRow';
  row.style.bottom = bottom + 'px';
  document.body.appendChild(row);

  const teardown = [];
  let lifted = null;

  // handlers: { tap } for a one-shot action, or { press, release } for one
  // you hold (building a sandcastle takes six seconds of holding).
  function pill(handlers = {}) {
    const el = document.createElement('div');
    el.className = 'promptPill';
    const on = (target, type, fn, opts) => {
      target.addEventListener(type, fn, opts);
      teardown.push(() => target.removeEventListener(type, fn, opts));
    };
    if (handlers.tap) {
      // preventDefault also swallows the synthetic click that would follow
      on(el, 'touchstart', (e) => {
        e.preventDefault(); e.stopPropagation(); handlers.tap();
      }, { passive: false });
      on(el, 'click', () => handlers.tap());
    }
    if (handlers.press) {
      // Which finger is holding the button. The other thumb is busy looking
      // around, and its touchend must not put this one down, so only the
      // finger that started the press can end it.
      let finger = null;
      const down = (e) => {
        e.preventDefault(); e.stopPropagation();
        if (e.changedTouches && e.changedTouches.length) {
          finger = e.changedTouches[0].identifier;
        }
        handlers.press();
      };
      const up = () => {
        finger = null;
        if (handlers.release) handlers.release();
      };
      const upFinger = (e) => {
        for (const t of e.changedTouches) if (t.identifier === finger) { up(); return; }
      };
      on(el, 'touchstart', down, { passive: false });
      on(el, 'mousedown', down);
      // Listen wide, not just on the pill: a finger that slid off, a gesture
      // the OS took over, a backgrounded tab. A held button that never hears
      // its release would stay held forever.
      on(window, 'touchend', upFinger);
      on(window, 'touchcancel', upFinger);
      on(window, 'mouseup', up);
      on(window, 'pointercancel', up);
      on(window, 'blur', up);
      on(document, 'visibilitychange', up);
    }
    row.appendChild(el);
    let shown = '';
    let visNow = null; // dirty-flag the style writes: callers set/hide every frame
    const setVis = (v) => {
      if (v === visNow) return;
      visNow = v;
      el.style.opacity = v ? 0.9 : 0;
      el.style.pointerEvents = v ? 'auto' : 'none';
    };
    return {
      set(text, visible) {
        if (text !== shown) { shown = text; el.textContent = text; }
        setVis(!!visible);
      },
      hide() { setVis(false); },
    };
  }

  return {
    pill,
    // thumbs own the bottom of the screen, so on touch the row rides above
    // the controls entirely (a wide pill spans both thumb columns)
    lift(touch) {
      if (touch === lifted) return;
      lifted = touch;
      row.style.bottom = touch
        ? `calc(${bottomTouch}px + env(safe-area-inset-bottom))`
        : bottom + 'px';
    },
    remove() {
      for (const off of teardown) off();
      teardown.length = 0;
      row.remove();
    },
  };
}

// true while the on-screen thumb controls are up. Four systems ask every
// frame, so the root is looked up once and kept (it is created once and
// never replaced; until it exists the lookup simply retries).
let _touchRoot = null;
export function onTouchUI() {
  if (!_touchRoot) _touchRoot = document.getElementById('touchui');
  return !!_touchRoot && !_touchRoot.classList.contains('hidden');
}
