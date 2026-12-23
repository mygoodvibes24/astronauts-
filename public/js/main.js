// Client: input, movement, interaction and interface.
import { COOP, DUSK, GEAR, NOISE, PLANETS, SCRAP, SELL_RATE, SLOTS, SUIT_COLORS, itemDef } from './config.js';
import { Level, SHIP, inShip } from './level.js';
import { Session } from './net.js';
import { View } from './render.js';
import { Audio } from './audio.js';
import { TOUCH, setupTouch, stick } from './touch.js';
import { buttonName, moveFocus, pad, pollGamepad } from './gamepad.js';

const $ = (id) => document.getElementById(id);
const audio = new Audio();
let view;
try { view = new View($('view')); } catch (e) {
  $('error').textContent = 'This game needs WebGL. Turn on hardware acceleration in your browser and reload.';
  for (const id of ['solo', 'create']) $(id).disabled = true;
  throw e;
}

document.body.classList.toggle('solo', !COOP);
document.body.classList.toggle('mobile', TOUCH);

const EYE = 1.62, RADIUS = 0.35, FOV_REACH = 2.9;
const keys = new Set();
let session = null, S, me, level;
const settings = { sens: 1 };
const remember = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private browsing */ } };
const recall = (k) => { try { return localStorage.getItem(k); } catch { return null; } };

function freshState() {
  S = { g: { phase: 'orbit', planet: 'cinder', daysLeft: 3, quota: 0, filled: 0, credits: 0, day: 1, seed: 0 }, items: new Map(), pl: [], mo: [], time: 480, timer: 0 };
  me = {
    x: 0, y: 1, z: 2, vy: 0, yaw: 0, pitch: 0, inside: false, tp: 0, sel: 0, mv: 0, crouch: false, eye: EYE,
    stamina: 1, tired: false, battery: 1, light: false, bob: 0, scan: 0, scanWait: 0, hurt: 0, watch: 0, heart: 0, sendIn: 0, stepped: 0,
  };
  level = new Level(null, 0);
  view.setLevel(level);
  me.levelKey = 'orbit';
}
freshState();

const self = () => S.pl.find((p) => p.id === session?.id);
const isAlive = () => self()?.alive ?? true;
const act = (a, extra) => session.send({ t: 'do', a, ...extra });
// "Locked" means the controls are live: either the mouse is captured, or play started by touch or controller.
let touching = false, running = false, releaseTouch = () => {};
const mouseLocked = () => document.pointerLockElement === $('view');
const locked = () => touching || mouseLocked();
const lock = (byController = false) => {
  audio.start(); // iPhones only allow sound to start or resume from a tap
  if (TOUCH || byController === true) {
    touching = true;
    lockChanged();
    if (!TOUCH) return;
    // Android can go full screen sideways. iPhones cannot, and simply skip this.
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.()?.then(() => screen.orientation?.lock?.('landscape')).catch(() => {});
    return;
  }
  try { $('view').requestPointerLock()?.catch?.(() => {}); } catch { /* the pause screen stays up */ }
};
const unlock = () => {
  touching = false;
  if (mouseLocked()) document.exitPointerLock(); else lockChanged();
};

// ---------------------------------------------------------------- messages from the world
function onMessage(m) {
  if (m.t === 'tp') { Object.assign(me, { x: m.x, y: m.y, z: m.z, yaw: m.yaw, pitch: 0, inside: m.inside, tp: m.tp, vy: 0 }); return; }
  if (m.t === 'snap') { S.pl = m.pl; S.mo = m.mo; S.time = m.time; S.timer = m.timer; return; }
  if (m.t === 'state') {
    const before = S.g.phase;
    S.g = m.g;
    S.items = new Map(m.items.map((i) => [i.id, i]));
    const away = !['orbit', 'over'].includes(m.g.phase), key = away ? `${m.g.planet}:${m.g.seed}` : 'orbit';
    if (key !== me.levelKey) {
      me.levelKey = key;
      level = new Level(away ? m.g.planet : null, m.g.seed);
      view.setLevel(level);
    }
    m.doors.forEach((d, i) => { if (level.fac) level.fac.doors[i].open = !!d; });
    if (before === 'over' && m.g.phase !== 'over') $('over').hidden = true;
    renderTerminal();
    return;
  }
  if (m.t !== 'ev') return;
  if (m.e === 'snd') sound3d(m);
  else if (m.e === 'msg') { m.big ? banner(m.m) : log(m.m); if (m.big && /SHIP|LOST/.test(m.m)) audio.play('alarm', 0.6); }
  else if (m.e === 'chat') log(m.m, m.from + (m.dead ? ' (dead)' : ''), SUIT_COLORS[m.color]);
  else if (m.e === 'hurt') me.hurt = 1;
  else if (m.e === 'died') { me.cause = m.cause; me.light = false; audio.play('died'); closeTerminal(); }
  else if (m.e === 'swing') view.swing(m.id);
  else if (m.e === 'charge') { view.warn(m.x, m.z); sound3d({ s: 'charge', ...m, inside: false }, 60); }
  else if (m.e === 'bolt') { view.strike(m.x, m.z); if (!me.inside) sound3d({ s: 'bolt', ...m, inside: false }, 200); }
  else if (m.e === 'report') showReport(m);
  else if (m.e === 'over') {
    $('over').innerHTML = '<h1>YOU HAVE BEEN EJECTED</h1>';
    $('over').append(`The Company thanks you for your service.\n\nQuota: ${m.filled} of ${m.quota}\nQuotas met: ${m.met}\nDays survived: ${m.day - 1}\n\nHiring a new crew...`);
    $('over').hidden = false;
    closeTerminal();
    audio.play('died');
  }
}

function sound3d(m, range = 34) {
  const c = camera();
  if (!!m.inside !== c.inside) return;
  const dx = m.x - c.x, dz = m.z - c.z, d = Math.hypot(dx, dz);
  if (d > range) return;
  let gain = (1 - d / range) ** 1.6;
  if (c.inside && level.fac && !level.fac.canSee(c.x, c.z, m.x, m.z)) gain *= 0.55;
  audio.play(m.s, gain, d < 0.5 ? 0 : (dx * Math.cos(c.yaw) - dz * Math.sin(c.yaw)) / d * 0.8);
}

function log(text, from, color) {
  const row = document.createElement('div');
  if (from) { const b = document.createElement('b'); b.textContent = `${from}: `; b.style.color = color; row.append(b); }
  row.append(text);
  $('log').append(row);
  while ($('log').childElementCount > 7) $('log').firstChild.remove();
  setTimeout(() => row.remove(), 9000);
}
let bannerTimer;
function banner(text) {
  $('big').textContent = text;
  $('big').style.opacity = 1;
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => { $('big').style.opacity = 0; }, 4200);
}
let reportTimer;
function showReport(m) {
  const crew = m.lines.map((l) => `${l.name.padEnd(18)}${l.alive ? 'OK' : 'DECEASED'}`).join('\n');
  $('report').textContent = `SHIFT REPORT\n\n${crew}\n\nScrap on ship: ${m.haul}${m.fine ? `\nBody recovery fine: -${m.fine}` : ''}`;
  $('report').hidden = false;
  clearTimeout(reportTimer);
  reportTimer = setTimeout(() => { $('report').hidden = true; }, 7000);
}

// ---------------------------------------------------------------- starting and leaving
async function begin(how) {
  const name = $('name').value.trim();
  if (name.length < 2) { $('error').textContent = 'Enter a name with at least 2 characters'; $('name').focus(); return; }
  remember('astronaut-name', name);
  audio.start();
  $('error').textContent = '';
  const buttons = $('menu').querySelectorAll('button');
  buttons.forEach((b) => { b.disabled = true; });
  freshState();
  const s = session = new Session(onMessage, (reason) => toMenu(reason));
  try {
    if (how === 'solo') s.startSolo(name);
    else if (how === 'create') await s.create(name);
    else await s.join($('code').value.trim(), name);
    $('menu').hidden = true;
    $('hud').hidden = false;
    $('log').replaceChildren();
    showPause('CLICK TO LOCK THE MOUSE');
    lock(padMode);
    if (s.code) log(`ROOM CODE: ${s.code}`);
  } catch (e) {
    s.close();
    session = null;
    $('error').textContent = e.message;
  } finally { buttons.forEach((b) => { b.disabled = false; }); }
}

function toMenu(reason = '') {
  session?.close();
  session = null;
  audio.ambience({});
  unlock();
  for (const id of ['hud', 'pause', 'terminal', 'crew', 'report', 'over', 'chat']) $(id).hidden = true;
  $('menu').hidden = false;
  $('error').textContent = reason;
  keys.clear();
  freshState();
}

function showPause(title) {
  $('pausetitle').textContent = title;
  $('goal').textContent = 'Set a course at the terminal, pull the launch lever, find the facility and carry scrap back to the ship. Sell it at THE DEPOT before the deadline. Be aboard by midnight.';
  $('pause').hidden = false;
}

$('solo').onclick = () => begin('solo');
$('create').onclick = () => begin('create');
$('joinform').onsubmit = (e) => { e.preventDefault(); begin('join'); };
$('resume').onclick = () => lock(padMode);
$('quit').onclick = () => toMenu();
$('volume').oninput = (e) => audio.setVolume(+e.target.value);
$('sens').oninput = (e) => { settings.sens = +e.target.value; };
$('closeterm').onclick = () => { closeTerminal(); lock(padMode); };
$('name').value = recall('astronaut-name') || '';

function lockChanged() {
  releaseTouch();
  if (!session) return;
  if (locked()) { $('pause').hidden = true; return; }
  keys.clear();
  closeChat();
  if ($('terminal').hidden) showPause('PAUSED');
}
document.addEventListener('pointerlockchange', lockChanged);
// Leaving the app or locking the phone pauses the game.
document.addEventListener('visibilitychange', () => { if (document.hidden && touching) unlock(); });
$('view').addEventListener('click', () => { if (session && !locked() && $('terminal').hidden) lock(); });

// ---------------------------------------------------------------- input
const chatting = () => !$('chat').hidden;
function closeChat() { $('chat').hidden = true; $('chat').firstElementChild.value = ''; $('chat').firstElementChild.blur(); }
$('chat').onsubmit = (e) => {
  e.preventDefault();
  const m = $('chat').firstElementChild.value.trim();
  if (m) session.send({ t: 'chat', m });
  closeChat();
};

addEventListener('keydown', (e) => {
  if (!session) return;
  if (chatting()) { if (e.code === 'Escape') closeChat(); return; }
  if (!$('terminal').hidden) {
    if (e.code === 'KeyE' || e.code === 'Escape') { e.preventDefault(); closeTerminal(); lock(); }
    return;
  }
  if (!locked()) return;
  if (['Tab', 'Space', 'KeyT'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  if (COOP && e.code === 'KeyT') { keys.clear(); $('chat').hidden = false; $('chat').firstElementChild.focus(); }
  if (COOP && e.code === 'Tab') $('crew').hidden = false;
  if (!isAlive()) return;
  if (e.code === 'KeyE') interact();
  if (e.code === 'KeyG') act('drop');
  if (e.code === 'KeyC') me.crouch = !me.crouch;
  if (e.code === 'KeyF') toggleLight();
  if (/^Digit[1-4]$/.test(e.code)) select(+e.code[5] - 1);
});
addEventListener('keyup', (e) => { keys.delete(e.code); if (e.code === 'Tab') $('crew').hidden = true; });
addEventListener('blur', () => { keys.clear(); $('crew').hidden = true; });
addEventListener('beforeunload', (e) => { if (session) e.preventDefault(); });
addEventListener('contextmenu', (e) => { if (session) e.preventDefault(); });
addEventListener('mousemove', (e) => {
  if (!mouseLocked()) return;
  const k = 0.0022 * settings.sens;
  me.yaw -= e.movementX * k;
  me.pitch = Math.max(-1.25, Math.min(0.95, me.pitch - e.movementY * k));
});
addEventListener('wheel', (e) => { if (locked() && isAlive() && e.deltaY) select((me.sel + (e.deltaY > 0 ? 1 : SLOTS - 1)) % SLOTS); });
addEventListener('mousedown', (e) => {
  if (!mouseLocked()) return;
  if (!isAlive()) { me.watch++; return; }
  if (e.button === 0) act('use');
  if (e.button === 2) scan();
});
function scan() { if (me.scanWait <= 0) { me.scan = 3; me.scanWait = 1; audio.play('scan', 0.5); } }
function toggleLight() { if (me.battery > 0.01) { me.light = !me.light; audio.play('pickup', 0.3); } }

const buttons = {
  use: interact, item: () => act('use'), drop: () => act('drop'), light: toggleLight, scan,
  crouch: () => { me.crouch = !me.crouch; if (me.crouch) running = false; },
  run: () => { running = !running; },
  prev: () => select((me.sel + SLOTS - 1) % SLOTS), next: () => select((me.sel + 1) % SLOTS),
};
// Shared by the on-screen buttons and controllers.
function press(name, down) {
  if (!session || !name) return;
  if (name === 'jump') { if (down && locked() && isAlive()) keys.add('Space'); else keys.delete('Space'); return; }
  if (!down || !locked()) return;
  if (name === 'pause') unlock();
  else if (!isAlive()) me.watch++;
  else buttons[name]();
}

// ---------------------------------------------------------------- controllers
let padMode = false; // true while a controller was the last thing used
let padSeen = false, focusIndex = 0;
function setPadMode(on) {
  if (padMode === on) return;
  padMode = on;
  document.body.classList.toggle('padmode', on);
  renderTerminal();
}
for (const type of ['pointerdown', 'keydown']) addEventListener(type, () => { setPadMode(false); if (session && !session.paused) audio.start(); }, true);

function gamepadFrame(dt, now) {
  const p = pollGamepad(now);
  if (pad.connected !== padSeen) {
    padSeen = pad.connected;
    showPadStatus();
    if (session) log(pad.connected ? 'CONTROLLER CONNECTED' : 'CONTROLLER DISCONNECTED');
    if (!pad.connected && touching && padMode) unlock();
  }
  if (p.active) setPadMode(true);
  if (!pad.connected) return;
  if (session && locked()) {
    const k = 2.7 * settings.sens * dt;
    me.yaw -= pad.lookX * Math.abs(pad.lookX) ** 0.5 * k;
    me.pitch = Math.max(-1.25, Math.min(0.95, me.pitch - pad.lookY * Math.abs(pad.lookY) ** 0.5 * k * 0.75));
    for (const b of p.up) press(buttonName(b), false);
    for (const b of p.down) press(buttonName(b), true);
    return;
  }
  if (!padMode) return;
  const screen = ['terminal', 'pause', 'menu'].map($).find((s) => !s.hidden);
  if (!screen) return;
  const list = [...screen.querySelectorAll('button, input, summary')].filter((el) => !el.disabled && el.offsetParent);
  if (!list.includes(document.activeElement)) (list[Math.min(focusIndex, list.length - 1)] || list[0])?.focus();
  const el = document.activeElement;
  if (p.nav) {
    if (el.type === 'range' && /left|right/.test(p.nav)) { p.nav === 'left' ? el.stepDown() : el.stepUp(); el.dispatchEvent(new Event('input')); }
    else moveFocus(list, p.nav);
  }
  focusIndex = Math.max(0, list.indexOf(document.activeElement));
  if (p.down.includes(0)) el.click();
  else if (session && (p.down.includes(1) || p.down.includes(9))) { if (screen.id === 'terminal') closeTerminal(); lock(true); }
}

// ---------------------------------------------------------------- phone controls on or off
let phoneControls = recall('astronaut-phone-controls') !== 'off';
function showPadStatus() {
  document.body.classList.toggle('nopad', !phoneControls);
  for (const b of document.querySelectorAll('.padtoggle')) b.textContent = `PHONE CONTROLS: ${phoneControls ? 'ON' : 'OFF'}`;
  $('padstatus').textContent = pad.connected ? 'Controller connected'
    : TOUCH && !phoneControls ? 'Connect a controller, then press any button on it' : '';
}
for (const b of document.querySelectorAll('.padtoggle')) b.onclick = () => {
  phoneControls = !phoneControls;
  remember('astronaut-phone-controls', phoneControls ? 'on' : 'off');
  releaseTouch();
  showPadStatus();
};
showPadStatus();

if (TOUCH) {
  releaseTouch = setupTouch({
    press,
    look(dx, dy) {
      if (!locked()) return;
      const k = 0.0052 * settings.sens;
      me.yaw -= dx * k;
      me.pitch = Math.max(-1.25, Math.min(0.95, me.pitch - dy * k));
    },
    slot(i) { if (locked() && isAlive()) select(i); },
  });
  $('closeterm').textContent = 'CLOSE';
  // Stop pinch zoom and long-press menus from interrupting play.
  document.addEventListener('gesturestart', (e) => e.preventDefault());
}

// The host must know the slot before a drop or use, so tell it straight away.
function select(i) { me.sel = i; sendPose(); }
function sendPose() {
  const p = self(), pro = p?.slots.some((s) => S.items.get(s)?.kind === 'prolight');
  me.lightLevel = me.light && isAlive() ? (pro ? 2 : 1) : 0;
  session.send({ t: 'p', tp: me.tp, x: me.x, y: me.y, z: me.z, yaw: me.yaw, pitch: me.pitch, mv: me.mv, light: me.lightLevel, sel: me.sel });
}

// ---------------------------------------------------------------- interaction
function targets() {
  const list = [], orbit = !level.planet;
  const add = (x, y, z, label, run, reach = FOV_REACH) => list.push({ x, y, z, label, run, reach });
  if (!me.inside) {
    const { lever, terminal } = SHIP;
    if (S.g.phase === 'orbit') add(lever.x, 2.3, lever.z, `PULL LEVER: LAND ON ${PLANETS[S.g.planet].name}`, () => act('lever'));
    if (S.g.phase === 'landed') add(lever.x, 2.3, lever.z, 'PULL LEVER: LEAVE PLANET', () => act('lever'));
    add(terminal.x, 2.35, terminal.z, 'USE TERMINAL', openTerminal);
  }
  if (!orbit) {
    for (const o of level.portals) {
      if (me.inside) add(o.wx, 1.4, o.wz, o.id === 'main' ? 'EXIT FACILITY' : 'USE FIRE EXIT', () => act('portal', { id: o.id }));
      else add(o.ox, 1.4, o.oz, o.id === 'main' ? 'ENTER FACILITY' : 'ENTER BY FIRE EXIT', () => act('portal', { id: o.id }));
    }
    if (me.inside) for (const d of level.fac.doors) add(d.x, d.open ? 2.6 : 1.5, d.z, d.open ? 'CLOSE DOOR' : 'OPEN DOOR', () => act('door', { id: d.id }));
    if (level.counter) {
      const held = S.items.get(self()?.slots[me.sel]), v = SCRAP[held?.kind] ? Math.floor(held.value * SELL_RATE[S.g.daysLeft]) : 0;
      const x = Math.max(level.counter.x - 2.8, Math.min(level.counter.x + 2.8, me.x));
      add(x, 1.2, level.counter.z, v ? `SELL ${itemDef(held.kind).name} FOR ${v}` : 'HOLD SCRAP TO SELL IT', () => act('sell'));
    }
  }
  for (const i of S.items.values()) {
    if (i.holder || i.inside !== me.inside) continue;
    const d = itemDef(i.kind);
    add(i.x, i.y + 0.2, i.z, `PICK UP ${i.kind === 'body' ? i.name : d.name}${i.value ? ` (${i.value})` : ''}`, () => act('pickup', { id: i.id }));
  }
  return list;
}

// The thing nearest the crosshair that the astronaut can reach.
function aimed() {
  const c = camera(), fx = -Math.sin(c.yaw) * Math.cos(c.pitch), fy = Math.sin(c.pitch), fz = -Math.cos(c.yaw) * Math.cos(c.pitch);
  let best = null, score = 0.8;
  for (const t of targets()) {
    if (Math.hypot(t.x - me.x, t.z - me.z) > t.reach) continue;
    const dx = t.x - c.x, dy = t.y - c.y, dz = t.z - c.z, d = Math.hypot(dx, dy, dz) || 1;
    const near = Math.hypot(t.x - me.x, t.z - me.z) < 0.8 ? 0.12 : 0; // things at your feet are easy to grab
    const dot = (dx * fx + dy * fy + dz * fz) / d + near;
    if (dot > score) { score = dot; best = t; }
  }
  return best;
}
function interact() { aimed()?.run(); }

// ---------------------------------------------------------------- terminal
function openTerminal() { $('terminal').hidden = false; keys.clear(); renderTerminal(); unlock(); }
function closeTerminal() { $('terminal').hidden = true; if (session && !locked()) showPause('PAUSED'); }

function rowButton(title, price, note, enabled, on, run) {
  const b = document.createElement('button'), t = document.createElement('span'), p = document.createElement('span'), n = document.createElement('small');
  b.className = `row${on ? ' on' : ''}`;
  b.disabled = !enabled;
  t.textContent = title; p.textContent = price; n.textContent = note;
  b.append(t, p, n);
  b.onclick = () => { b.blur(); run(); audio.play('pickup', 0.4); };
  return b;
}
function renderTerminal() {
  if ($('terminal').hidden) return;
  const g = S.g, orbit = g.phase === 'orbit';
  $('termstatus').textContent = `CREDITS ${g.credits}   QUOTA ${g.filled}/${g.quota}   DAYS LEFT ${g.daysLeft}   SCRAP ON SHIP ${shipScrap()}\nDEPOT PAYS ${SELL_RATE[g.daysLeft] * 100}% TODAY${orbit ? '' : '\nCOURSE LOCKED WHILE LANDED'}`;
  $('planets').replaceChildren(...Object.entries(PLANETS).map(([key, p]) => {
    const here = key === g.planet;
    return rowButton(p.name, here ? 'COURSE SET' : p.cost || 'FREE', `Hazard ${p.hazard}. ${p.blurb}`,
      orbit && !here && g.credits >= p.cost && (g.daysLeft > 0 || p.depot), here, () => act('route', { planet: key }));
  }));
  $('store').replaceChildren(...Object.entries(GEAR).map(([kind, d]) => rowButton(d.name, d.price, d.blurb.replace('LMB', padMode ? 'Right trigger' : TOUCH && phoneControls ? 'USE ITEM' : TOUCH ? 'Right trigger' : 'LMB'), g.credits >= d.price, false, () => act('buy', { kind }))));
}
const shipScrap = () => [...S.items.values()].reduce((s, i) => s + (SCRAP[i.kind] && !i.holder && inShip(i) ? i.value : 0), 0);

// ---------------------------------------------------------------- movement
const carried = () => (self()?.slots || []).map((s) => S.items.get(s)).filter(Boolean);

function move(dt) {
  const items = carried(), weight = items.reduce((s, i) => s + itemDef(i.kind).weight, 0);
  const slow = 1 / (1 + weight / 90), active = locked() && !chatting();
  const f = active ? stick.y + pad.y + (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0) : 0;
  const s = active ? stick.x + pad.x + (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0) : 0;
  const push = Math.min(1, Math.hypot(f, s)), moving = push > 0.15;
  const sprint = moving && active && (running || keys.has('ShiftLeft')) && !me.tired && f > 0.3;
  if (sprint) me.crouch = false;
  me.stamina = Math.max(0, Math.min(1, me.stamina + (sprint ? -dt / (7 * slow) : dt / (moving ? 11 : 6))));
  if (me.stamina === 0) me.tired = true;
  if (me.stamina > 0.25) me.tired = false;
  const speed = moving ? (me.crouch ? 2 : sprint ? 6.6 : 4) * slow * push : 0;
  me.mv = !moving ? 0 : me.crouch ? 1 : sprint ? 3 : 2;

  const len = Math.hypot(f, s) || 1, sin = Math.sin(me.yaw), cos = Math.cos(me.yaw);
  const steps = Math.ceil(speed * dt / 0.2) || 1; // small steps so nobody tunnels through a wall
  const open = S.g.phase === 'landed' || S.g.phase === 'leaving';
  for (let i = 0; i < steps; i++) {
    me.x += (-sin * f + cos * s) / len * speed * dt / steps;
    me.z += (-cos * f - sin * s) / len * speed * dt / steps;
    level.collide(me, RADIUS, open);
  }

  const ground = level.ground(me.x, me.z, me.inside), grounded = me.y <= ground + 0.05 || (me.vy <= 0 && me.y < ground + 0.35);
  if (grounded && me.vy <= 0) {
    me.y = ground;
    me.vy = 0;
    if (active && keys.has('Space')) { me.vy = items.some((i) => i.kind === 'boots') ? 8 : 4.8; me.crouch = false; }
  }
  if (me.vy || !grounded) {
    me.vy -= level.gravity * dt;
    me.y = Math.max(ground, me.y + me.vy * dt);
    const roof = me.inside ? 1.7 : inShip(me) ? 2.3 : Infinity;
    if (me.y > roof) { me.y = roof; me.vy = Math.min(0, me.vy); }
  }
  if (moving && grounded) {
    me.bob += speed * dt * 1.7;
    const n = Math.floor(me.bob / Math.PI);
    if (n !== me.stepped) { me.stepped = n; audio.play(me.inside || inShip(me) ? 'clank' : 'step', NOISE[me.mv] / 22); }
  }
  me.eye += ((me.crouch ? 1 : EYE) - me.eye) * Math.min(1, dt * 12);

  const pro = items.some((i) => i.kind === 'prolight');
  if (me.light) me.battery = Math.max(0, me.battery - dt / (pro ? 480 : 200));
  if (inShip(me)) me.battery = Math.min(1, me.battery + dt / 8);
  if (!me.battery) me.light = false;
}

// Is this point inside something the camera should not enter?
function blocked(x, y, z, inside) {
  if (inside) {
    const f = level.fac;
    if (!f || y > 3.35 || y < 0.15) return true;
    const [cx, cz] = f.cellOf(x, z), c = cz * f.n + cx;
    for (const [i, j] of [[0.2, 0], [-0.2, 0], [0, 0.2], [0, -0.2]]) if (!f.at(...f.cellOf(x + i, z + j))) return true;
    const d = f.doorAt.get(c);
    if (d && !d.open && Math.abs(d.axis === 'x' ? x - d.x : z - d.z) < 0.35) return true;
    return y < 2.6 && f.props.has(c) && Math.abs(x - (cx + 0.5) * 4) < 1 && Math.abs(z - (cz + 0.5) * 4) < 1;
  }
  const open = S.g.phase === 'landed' || S.g.phase === 'leaving';
  if (Math.abs(z) < 5.7 && Math.abs(x) < 3.6 && y > 1.15 && y < 4 - Math.max(0, Math.abs(x) - 2.8)) return z < -5.2;
  if (open && z >= 5.7 && z < 7 && Math.abs(x) < 1.5 && y < 3.5) return y < level.ground(x, z, false) + 0.2; // the doorway
  if (!level.planet) return true;
  if (Math.abs(x) < 6.6 && z > -11.3 && z < 6.5 && y < 5.8) return true;
  const b = level.building;
  if (Math.abs(x - b.x) < 11.3 && Math.abs(z - b.z) < 7.3 && y < b.h + 0.5) return true;
  if (y < level.ground(x, z, false) + 0.2) return true;
  return level.rocks.some((k) => Math.hypot(x - k.x, z - k.z) < k.r + 0.2 && y < level.terrain(k.x, k.z) + k.r * 1.2);
}

// Over-the-shoulder camera that slides in when something is in the way.
let camDist = 2.8;
function follow(b, extra) {
  const c = Math.cos(b.pitch), fx = -Math.sin(b.yaw) * c, fy = Math.sin(b.pitch), fz = -Math.cos(b.yaw) * c;
  const rx = Math.cos(b.yaw), rz = -Math.sin(b.yaw), hy = b.y + b.eye + 0.18;
  const drop = fy > 0 ? fy * 0.3 : fy; // looking up should not push the camera into the floor
  let side = 0, dist = 0;
  while (side < 0.55 && !blocked(b.x + rx * (side + 0.1), hy, b.z + rz * (side + 0.1), b.inside)) side += 0.05;
  const ox = b.x + rx * side, oz = b.z + rz * side;
  while (dist < 2.8 && !blocked(ox - fx * (dist + 0.15), hy - drop * (dist + 0.15), oz - fz * (dist + 0.15), b.inside)) dist += 0.1;
  camDist = dist < camDist ? dist : camDist + (dist - camDist) * 0.12;
  return { x: ox - fx * camDist, y: hy - drop * camDist, z: oz - fz * camDist, yaw: b.yaw, pitch: b.pitch, inside: b.inside, body: b, close: camDist < 1.05, ...extra };
}

function camera() {
  if (isAlive()) return follow(me, { light: me.lightLevel || 0, selfId: session?.id });
  const others = S.pl.filter((p) => p.alive);
  // Nobody left to watch: look down at where you fell.
  if (!others.length) return follow({ ...me, eye: 0.7, pitch: Math.min(-0.35, me.pitch) }, { light: 0 });
  const p = others[me.watch % others.length];
  me.watching = p.name;
  // Smooth the watched player, whose position only arrives a few times a second.
  const v = me.specView && me.specView.id === p.id && me.specView.inside === p.inside ? me.specView : (me.specView = { ...p });
  for (const k of ['x', 'y', 'z', 'pitch']) v[k] += (p[k] - v[k]) * 0.2;
  v.yaw += Math.atan2(Math.sin(p.yaw - v.yaw), Math.cos(p.yaw - v.yaw)) * 0.2;
  return follow({ ...v, eye: EYE, crouch: p.mv === 1 }, { light: p.light, selfId: p.id });
}

// ---------------------------------------------------------------- HUD
const text = (id, v) => { const el = $(id); if (el.textContent !== v) el.textContent = v; };
function meter(id, v) { $(id).style.setProperty('--v', `${Math.round(v * 100)}%`); $(id).parentElement.classList.toggle('low', v < 0.25); }

function hud(dt) {
  const p = self(), g = S.g, alive = isAlive();
  if (!p) return;
  meter('hp', p.hp / 100);
  meter('stamina', me.stamina);
  meter('battery', me.battery);
  const items = carried(), kg = items.reduce((s, i) => s + itemDef(i.kind).weight, 0);
  text('weight', kg ? `CARRYING ${kg} KG` : '');
  const h = Math.floor(S.time / 60) % 24, mm = String(Math.floor(S.time % 60 / 10) * 10).padStart(2, '0');
  text('clock', !level.planet ? 'IN ORBIT' : level.planet.depot ? 'THE DEPOT' : `${h % 12 || 12}:${mm} ${h < 12 ? 'AM' : 'PM'}`);
  $('clock').style.color = level.fac && S.time > DUSK ? 'var(--bad)' : '';
  text('money', `DAY ${g.day}   ${g.daysLeft ? `${g.daysLeft} DAY${g.daysLeft > 1 ? 'S' : ''} LEFT` : 'DEADLINE'}\nQUOTA ${g.filled}/${g.quota}\nCREDITS ${g.credits}${inShip(me) ? `\nSCRAP ON SHIP ${shipScrap()}` : ''}`);
  text('room', session.code ? `ROOM ${session.code}` : '');

  const key = JSON.stringify([p.slots, me.sel]);
  if (key !== me.slotKey || me.slotItems !== S.items) {
    me.slotKey = key;
    me.slotItems = S.items;
    $('slots').replaceChildren(...p.slots.map((id, i) => {
      const d = document.createElement('div'), it = S.items.get(id);
      d.className = `slot${i === me.sel ? ' on' : ''}`;
      d.textContent = `${i + 1} ${it ? (it.kind === 'body' ? it.name : itemDef(it.kind).name) : ''}`;
      if (it?.value) { const v = document.createElement('em'); v.textContent = it.value; d.append(v); }
      return d;
    }));
  }
  $('dead').hidden = alive || g.phase === 'over';
  if (!alive) { text('cause', me.cause || ''); text('spectate', S.pl.some((q) => q.alive) ? `WATCHING ${me.watching || ''} - CLICK TO SWITCH` : ''); }
  $('cross').hidden = $('slots').hidden = !alive;
  const t = alive && locked() ? aimed() : null;
  text('prompt', t ? `${padMode ? (pad.playstation ? '[SQUARE] ' : '[X] ') : TOUCH ? '' : '[E] '}${t.label}` : '');
  if (TOUCH) touchHud(alive, p, !!t);
  if (!$('crew').hidden) text('crew', `CREW\n\n${S.pl.map((q) => `${(q.name + (q.id === session.id ? ' (you)' : '')).padEnd(24)}${q.alive ? 'ALIVE' : 'DEAD'}`).join('\n')}`);

  me.scan = Math.max(0, me.scan - dt);
  me.scanWait -= dt;
  labels(alive);
}

function touchHud(alive, p, target) {
  const kind = S.items.get(p.slots[me.sel])?.kind, set = (name, cls, on) => document.querySelector(`#pad [data-do=${name}]`).classList.toggle(cls, on);
  $('pad').hidden = !alive;
  set('use', 'ready', target);
  set('item', 'off', !['shovel', 'medkit', 'flare'].includes(kind));
  set('drop', 'off', !kind);
  set('run', 'on', running);
  set('crouch', 'on', me.crouch);
  set('light', 'on', me.light);
}

function labels(alive) {
  const tags = [], c = camera();
  const add = (x, y, z, label, cls = '') => { const s = view.project(x, y, z); if (s) tags.push([s, label, cls]); };
  if (me.scan > 0 && alive) {
    for (const i of S.items.values()) {
      if (i.holder || i.inside !== me.inside || Math.hypot(i.x - me.x, i.z - me.z) > 22) continue;
      if (me.inside && !level.fac.canSee(me.x, me.z, i.x, i.z)) continue;
      add(i.x, i.y + 0.6, i.z, i.kind === 'body' ? i.name : `${itemDef(i.kind).name}${i.value ? `\n${i.value}` : ''}`);
    }
    for (const o of level.portals) {
      const x = me.inside ? o.wx : o.ox, z = me.inside ? o.wz : o.oz, d = Math.hypot(x - me.x, z - me.z);
      if (d < (me.inside ? 24 : 200)) add(x, 3, z, `${o.id === 'main' ? 'MAIN ENTRANCE' : 'FIRE EXIT'}\n${Math.round(d)}M`, 'exit');
    }
    if (!me.inside && level.planet && !inShip(me)) add(0, 5, 0, `SHIP\n${Math.round(Math.hypot(me.x, me.z))}M`, 'exit');
    if (level.counter) add(level.counter.x, 2.4, level.counter.z, 'COUNTER', 'exit');
  }
  for (const p of S.pl) if (p.alive && p.id !== c.selfId && p.inside === c.inside && Math.hypot(p.x - c.x, p.z - c.z) < 14) {
    if (!c.inside || level.fac?.canSee(c.x, c.z, p.x, p.z)) { const e = view.ents.get(`p${p.id}`) || p; add(e.x, e.y + 2.05, e.z, p.name, 'crew'); }
  }
  const box = $('labels');
  while (box.childElementCount < tags.length) box.append(document.createElement('div'));
  while (box.childElementCount > tags.length) box.lastChild.remove();
  tags.forEach(([s, label, cls], i) => {
    const el = box.children[i];
    el.className = `tag ${cls}`;
    el.style.left = `${s.x * 100}%`;
    el.style.top = `${s.y * 100}%`;
    if (el.textContent !== label) el.textContent = label;
  });
}

function sounds(dt, c) {
  const p = level.planet, out = p && !c.inside, ship = !c.inside && Math.abs(c.x) < 4 && Math.abs(c.z) < 6;
  const near = S.mo.filter((m) => m.inside === c.inside && m.state === 'chase').map((m) => Math.hypot(m.x - c.x, m.z - c.z)).sort((a, b) => a - b)[0] ?? 99;
  const flying = S.g.phase === 'landing' || S.g.phase === 'leaving';
  audio.ambience({
    wind: out ? (ship ? 0.12 : 0.32) : 0, storm: out && (p.snow || p.storm) ? (ship ? 0.08 : 0.25) : 0,
    drone: c.inside ? 0.16 : 0, orbit: p ? 0 : 0.09, engine: flying && !c.inside ? 0.9 : p ? 0 : 0.08,
    chase: near < 20 && isAlive() ? 0.14 * (1 - near / 20) + 0.03 : 0,
  });
  me.heart -= dt;
  if (isAlive() && me.heart <= 0 && (near < 16 || (self()?.hp ?? 100) < 35)) { audio.play('heart', near < 16 ? 1 - near / 24 : 0.5); me.heart = near < 8 ? 0.55 : 0.95; }
}

// ---------------------------------------------------------------- main loop
// A solo game freezes behind the pause screen. Co-op keeps going, since others are still playing.
function updatePause() {
  const paused = !!session && !session.code && !$('pause').hidden;
  if (session && session.paused !== paused) { session.paused = paused; audio.setPaused(paused); }
  return paused;
}

let last = performance.now(), clock = 0;
function frame(t) {
  requestAnimationFrame(frame);
  const paused = updatePause(), dt = paused ? 0 : Math.min(0.1, Math.max(0, (t - last) / 1000)), now = clock += dt;
  last = t;
  gamepadFrame(dt || 0.016, t / 1000);
  if (session && !paused) {
    if (isAlive()) {
      move(dt);
      me.sendIn -= dt;
      if (me.sendIn <= 0) { me.sendIn = 1 / 15; sendPose(); }
    }
    me.hurt = Math.max(0, me.hurt - dt * 1.4);
  }
  const c = session ? camera() : { x: -15 + Math.sin(now * 0.1) * 2, y: 5.5, z: -19, yaw: -2.47 + Math.sin(now * 0.1) * 0.08, pitch: -0.1, inside: false, light: 0 };
  view.update(dt, now, S, c);
  if (session) { hud(dt); sounds(dt, c); }
  view.render(now, Math.max(me.hurt, isAlive() ? 0 : 0.35));
}
requestAnimationFrame(frame);

// Handy for automated tests and for poking around in the console.
window.__astronauts = { get S() { return S; }, get me() { return me; }, get level() { return level; }, get session() { return session; }, view };
