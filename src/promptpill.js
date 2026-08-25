// The little capsules that float above the bottom of the screen when the
// world offers you something: "E  lie back", "B  build a sandcastle". On a
// keyboard they are keycap hints; on a touchscreen they are the tap (or
// press-and-hold) target for the same action, so a thumb never needs a key.
//
// Rows sit at a fixed height and lift clear of the joystick and the JUMP
// button while the on-screen controls are up. Pills inside a row lay out
// side by side, and pointer events only turn on while a pill is visible, so
// an invisible one can never swallow a tap meant for the world.

const PILL_STYLE = {
  fontFamily: 'ui-monospace, Menlo, monospace', fontSize: '13px',
  color: 'rgba(255,255,255,0.85)', background: 'rgba(10,25,35,0.45)',
  border: '1px solid rgba(255,255,255,0.25)', borderRadius: '999px',
  padding: '7px 16px', opacity: 0, transition: 'opacity 0.3s',
  pointerEvents: 'none', letterSpacing: '0.08em', backdropFilter: 'blur(4px)',
  cursor: 'pointer', userSelect: 'none', webkitUserSelect: 'none',
  touchAction: 'none', whiteSpace: 'nowrap',
};

export function promptRow(id, { bottom = 64, bottomTouch = 168 } = {}) {
  const row = document.createElement('div');
  row.id = id;
  Object.assign(row.style, {
    position: 'fixed', left: '50%', bottom: bottom + 'px',
    transform: 'translateX(-50%)',
    display: 'flex', gap: '10px', zIndex: 6, pointerEvents: 'none',
  });
  document.body.appendChild(row);

  const teardown = [];
  let lifted = null;

  // handlers: { tap } for a one-shot action, or { press, release } for one
  // you hold (building a sandcastle takes six seconds of holding).
  function pill(handlers = {}) {
    const el = document.createElement('div');
    Object.assign(el.style, PILL_STYLE);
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
      const down = (e) => { e.preventDefault(); e.stopPropagation(); handlers.press(); };
      const up = () => handlers.release && handlers.release();
      on(el, 'touchstart', down, { passive: false });
      on(el, 'touchend', up);
      on(el, 'touchcancel', up);
      on(el, 'mousedown', down);
      // let go on anything that ends a press, wherever the finger went: a
      // held button that never hears its release would stay held forever
      on(window, 'mouseup', up);
      on(window, 'touchend', up);
      on(window, 'touchcancel', up);
      on(window, 'pointercancel', up);
      on(window, 'blur', up);
      on(document, 'visibilitychange', up);
    }
    row.appendChild(el);
    let shown = '';
    return {
      set(text, visible) {
        if (text !== shown) { shown = text; el.textContent = text; }
        el.style.opacity = visible ? 0.9 : 0;
        el.style.pointerEvents = visible ? 'auto' : 'none';
      },
      hide() { el.style.opacity = 0; el.style.pointerEvents = 'none'; },
    };
  }

  return {
    pill,
    // thumbs own the bottom corners: on touch the row rides above them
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

// true while the on-screen thumb controls are up
export function onTouchUI() {
  const root = document.getElementById('touchui');
  return !!root && !root.classList.contains('hidden');
}
