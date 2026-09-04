// The floating confirmation at the top of the view: a serif line with a mono
// note stamped under it (#toast in index.html). One element, so anything
// that wants to say something queues behind whatever is already up rather
// than overwriting it mid-read: a postcard saved a second before the journal
// gains a page still gets its full three and a half seconds.

const HOLD = 3600;   // ms a message stays up
const FADE = 520;    // ...and the gap while it fades before the next one

let el = null, body = null, meta = null;
const queue = [];
let showing = false;
let timer = null;

function bind() {
  if (el) return true;
  el = document.getElementById('toast');
  body = document.getElementById('toastBody');
  meta = document.getElementById('toastMeta');
  return !!el;
}

function pump() {
  if (showing || !queue.length) return;
  const m = queue.shift();
  showing = true;
  body.textContent = m.line;
  meta.textContent = m.meta || '';
  el.classList.add('show');
  clearTimeout(timer);
  timer = setTimeout(() => {
    el.classList.remove('show');
    timer = setTimeout(() => { showing = false; pump(); }, FADE);
  }, m.hold);
}

export function toast(line, meta = '', hold = HOLD) {
  if (!bind()) return;
  queue.push({ line, meta, hold });
  pump();
}
