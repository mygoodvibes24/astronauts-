// On-screen controls for phones and tablets: a floating thumb stick on the left half,
// drag to look on the right half, and buttons.
export const TOUCH = matchMedia('(pointer: coarse)').matches;

const RADIUS = 52; // how far the thumb travels for full speed, in pixels

export const stick = { x: 0, y: 0 }; // right and forward, each -1 to 1

// press(name, down) is called for buttons, look(dx, dy) for drags, slot(i) for inventory taps.
export function setupTouch({ press, look, slot }) {
  // Without this, a tap also "clicks" whatever menu the tap has just opened underneath the finger.
  for (const el of document.querySelectorAll('#zone, #pad, #pausebtn, #slots')) el.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
  const zone = document.getElementById('zone'), base = document.getElementById('stick'), knob = base.firstElementChild;
  let move = null, view = null;

  const release = () => {
    move = view = null;
    stick.x = stick.y = 0;
    base.hidden = true;
  };
  zone.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try { zone.setPointerCapture(e.pointerId); } catch { /* the finger has already lifted */ }
    if (e.clientX < innerWidth / 2 && !move) {
      move = { id: e.pointerId, x: e.clientX, y: e.clientY };
      base.style.left = `${e.clientX}px`;
      base.style.top = `${e.clientY}px`;
      knob.style.transform = '';
      base.hidden = false;
    } else if (!view) view = { id: e.pointerId, x: e.clientX, y: e.clientY };
  });
  zone.addEventListener('pointermove', (e) => {
    if (move?.id === e.pointerId) {
      const dx = e.clientX - move.x, dy = e.clientY - move.y, k = 1 / Math.max(RADIUS, Math.hypot(dx, dy));
      stick.x = dx * k;
      stick.y = -dy * k;
      knob.style.transform = `translate(${stick.x * RADIUS}px, ${-stick.y * RADIUS}px)`;
    } else if (view?.id === e.pointerId) {
      look(e.clientX - view.x, e.clientY - view.y);
      view.x = e.clientX;
      view.y = e.clientY;
    }
  });
  const up = (e) => {
    if (move?.id === e.pointerId) { move = null; stick.x = stick.y = 0; base.hidden = true; }
    if (view?.id === e.pointerId) view = null;
  };
  zone.addEventListener('pointerup', up);
  zone.addEventListener('pointercancel', up);

  for (const b of document.querySelectorAll('#pad button, #pausebtn')) {
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); press(b.dataset.do, true); });
    for (const end of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(end, () => press(b.dataset.do, false));
  }
  const slots = document.getElementById('slots');
  slots.addEventListener('pointerdown', (e) => {
    const i = [...slots.children].indexOf(e.target.closest('.slot'));
    if (i >= 0) { e.preventDefault(); slot(i); }
  });
  return release;
}
