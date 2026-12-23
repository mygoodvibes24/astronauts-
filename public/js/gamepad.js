// Controllers (Xbox, PlayStation, Backbone and similar) on phones and computers.
// Button numbers follow the browser's "standard" gamepad layout.
const NAMES = { 0: 'jump', 1: 'crouch', 2: 'use', 3: 'light', 4: 'prev', 5: 'next', 6: 'scan', 7: 'item', 9: 'pause', 10: 'run', 13: 'drop' };
const DEAD = 0.18;

export const pad = { x: 0, y: 0, lookX: 0, lookY: 0, connected: false, playstation: false };
let held = new Set(), repeatAt = 0, navHeld = '';

const curve = (v) => (Math.abs(v) < DEAD ? 0 : Math.sign(v) * (Math.abs(v) - DEAD) / (1 - DEAD));

// Reads the controller once per frame. Returns { active, down, up, nav }: button numbers that were
// just pressed or released, and a direction for moving around menus (repeats while held).
export function pollGamepad(now) {
  const all = [...(navigator.getGamepads?.() || [])].filter((g) => g?.connected);
  const g = all.find((q) => q.mapping === 'standard') || all[0];
  pad.connected = !!g;
  const pressed = new Set();
  g?.buttons.forEach((b, i) => { if (b.pressed || b.value > 0.4) pressed.add(i); });
  const [lx = 0, ly = 0, rx = 0, ry = 0] = g?.axes || [];
  pad.x = curve(lx); pad.y = -curve(ly); pad.lookX = curve(rx); pad.lookY = curve(ry);
  pad.playstation = !!g && /054c|playstation|dualsense|dualshock/i.test(g.id);

  const down = [...pressed].filter((b) => !held.has(b)), up = [...held].filter((b) => !pressed.has(b));
  held = pressed;
  const dir = pressed.has(12) || ly < -0.6 ? 'up' : pressed.has(13) || ly > 0.6 ? 'down' : pressed.has(14) || lx < -0.6 ? 'left' : pressed.has(15) || lx > 0.6 ? 'right' : '';
  let nav = '';
  if (dir && (dir !== navHeld || now > repeatAt)) { nav = dir; repeatAt = now + (dir === navHeld ? 0.14 : 0.4); }
  navHeld = dir;
  return { active: !!(pressed.size || pad.x || pad.y || pad.lookX || pad.lookY), down, up, nav };
}

export const buttonName = (i) => NAMES[i];

// Moves focus to the nearest control in a direction.
export function moveFocus(list, dir) {
  const from = document.activeElement.getBoundingClientRect(), cx = from.x + from.width / 2, cy = from.y + from.height / 2;
  let best = null, score = Infinity;
  for (const el of list) {
    if (el === document.activeElement) continue;
    const r = el.getBoundingClientRect(), dx = r.x + r.width / 2 - cx, dy = r.y + r.height / 2 - cy;
    const along = { up: -dy, down: dy, left: -dx, right: dx }[dir], across = dir === 'up' || dir === 'down' ? Math.abs(dx) : Math.abs(dy);
    if (along > 4 && along + across * 2 < score) { score = along + across * 2; best = el; }
  }
  best?.focus();
}
