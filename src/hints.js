// The little pill prompts that float above the bottom of the screen: "E lie
// back", "E ride the swing", "let go". Each interaction owns one row of a
// slot or two side by side. On a keyboard the pills are keycap hints; on a
// touchscreen they are tap targets, and the whole row rides up above the
// thumb controls so it never sits under the joystick or the JUMP button.

export function hintRow(id) {
  const root = document.createElement('div');
  root.id = id;
  Object.assign(root.style, {
    position: 'fixed', left: '50%', bottom: '64px', transform: 'translateX(-50%)',
    display: 'flex', gap: '10px', zIndex: 6, pointerEvents: 'none',
  });
  document.body.appendChild(root);

  const touchRoot = document.getElementById('touchui');
  let lifted = null;

  // One slot. Tappable/clickable, but pointer events only turn on while it
  // is visible, so an invisible pill can't catch stray taps.
  function pill(onTap) {
    const el = document.createElement('div');
    Object.assign(el.style, {
      fontFamily: 'ui-monospace, Menlo, monospace', fontSize: '13px',
      color: 'rgba(255,255,255,0.85)', background: 'rgba(10,25,35,0.45)',
      border: '1px solid rgba(255,255,255,0.25)', borderRadius: '999px',
      padding: '7px 16px', opacity: 0, transition: 'opacity 0.3s',
      pointerEvents: 'none', letterSpacing: '0.08em', backdropFilter: 'blur(4px)',
      cursor: 'pointer', userSelect: 'none', webkitUserSelect: 'none',
      touchAction: 'none', whiteSpace: 'nowrap',
    });
    el.addEventListener('touchstart', (e) => {
      e.preventDefault(); // also swallows the synthetic click that would follow
      e.stopPropagation();
      onTap();
    }, { passive: false });
    el.addEventListener('click', () => onTap());
    root.appendChild(el);
    let shown = '';
    return {
      set(text, on) {
        if (text !== shown) { shown = text; el.textContent = text; }
        el.style.opacity = on ? 0.9 : 0;
        el.style.pointerEvents = on ? 'auto' : 'none';
      },
      hide() { el.style.opacity = 0; el.style.pointerEvents = 'none'; },
    };
  }

  return {
    pill,
    // Call once a frame: reports whether the thumb controls are up, and
    // lifts the row clear of them (24 + 132 of joystick, plus JUMP) when
    // they are.
    frame() {
      const on = !!touchRoot && !touchRoot.classList.contains('hidden');
      if (on !== lifted) {
        lifted = on;
        root.style.bottom = on ? 'calc(168px + env(safe-area-inset-bottom))' : '64px';
      }
      return on;
    },
    dispose() { root.remove(); },
  };
}
