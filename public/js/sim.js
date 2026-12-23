// The authoritative world. Runs in the host's browser (or in Node for tests) and never touches the DOM.
import {
  DAY_END, DAY_START, DAYS_PER_QUOTA, DUSK, GEAR, MAX_PLAYERS, MINUTES_PER_SECOND, MONSTERS, NOISE,
  PLANETS, SCRAP, SELL_RATE, SLOTS, START_CREDITS, START_QUOTA,
} from './config.js';
import { Level, SHIP, inShip, rng } from './level.js';

const TICK = 0.05;
const REACH = 3.4;
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const round = (v) => Math.round(v * 100) / 100;
const num = (v, lo, hi) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : 0);

export const nextQuota = (quota, met) => Math.round((quota + 90 * (1 + met * met / 8)) / 5) * 5;

export class Sim {
  // send(to, message): `to` is a player id, or 0 for everyone.
  constructor(send, seed = (Math.random() * 2 ** 32) >>> 0) {
    this.send = send;
    this.rand = rng(seed);
    this.players = new Map();
    this.acc = 0;
    this.snapIn = 0;
    this.reset();
  }

  reset() {
    this.items = new Map();
    this.nextId = 1;
    this.monsters = [];
    this.spawns = [];
    this.g = {
      phase: 'orbit', planet: 'cinder', seed: 0, day: 1, daysLeft: DAYS_PER_QUOTA,
      quota: START_QUOTA, filled: 0, met: 0, credits: START_CREDITS,
    };
    this.time = DAY_START;
    this.timer = 0;
    this.level = new Level(null, 0);
    this.strike = null;
    this.warned = false;
    for (const p of this.players.values()) this.revive(p);
    this.dirty = true;
  }

  // ---------------------------------------------------------------- crew
  join(id, name) {
    if (this.players.size >= MAX_PLAYERS || this.players.has(id)) return false;
    const used = new Set([...this.players.values()].map((p) => p.color));
    const clean = String(name || '').replace(/[^\p{L}\p{N} _.\-]/gu, '').trim().slice(0, 16) || 'ASTRONAUT';
    const p = {
      id, name: clean, color: [0, 1, 2, 3].find((c) => !used.has(c)), tp: 0,
      x: 0, y: 1, z: 0, yaw: 0, pitch: 0, inside: false, mv: 0, light: false,
      hp: 100, alive: true, slots: Array(SLOTS).fill(0), sel: 0, cool: 0, hurtAt: 0,
    };
    this.players.set(id, p);
    this.revive(p);
    this.dirty = true;
    this.say(`${clean} joined the crew`);
    return true;
  }

  leave(id) {
    const p = this.players.get(id);
    if (!p) return;
    this.dropAll(p);
    this.players.delete(id);
    this.dirty = true;
    this.say(`${p.name} left`);
  }

  revive(p) {
    p.hp = 100;
    p.alive = true;
    p.mv = 0;
    this.teleport(p, (p.color - 1.5) * 1.3, 2, false, 0);
  }

  teleport(p, x, z, inside, yaw) {
    Object.assign(p, { x, z, inside, yaw, y: this.level.ground(x, z, inside) });
    p.tp++;
    this.send(p.id, { t: 'tp', tp: p.tp, x: round(x), y: round(p.y), z: round(z), inside, yaw });
  }

  alive() { return [...this.players.values()].filter((p) => p.alive); }
  held(p) { return this.items.get(p.slots[p.sel]); }
  say(m, big = false) { this.send(0, { t: 'ev', e: 'msg', m, big }); }
  tell(p, m) { this.send(p.id, { t: 'ev', e: 'msg', m }); }
  sound(s, at, noise = 0) {
    this.send(0, { t: 'ev', e: 'snd', s, x: round(at.x), z: round(at.z), inside: !!at.inside });
    if (noise) this.hear(at, noise);
  }

  hurt(p, amount, cause) {
    if (!p.alive || this.g.phase === 'orbit') return;
    p.hp -= amount;
    p.hurtAt = 6;
    this.send(p.id, { t: 'ev', e: 'hurt' });
    this.sound('hurt', p);
    if (p.hp <= 0) this.kill(p, cause);
  }

  kill(p, cause) {
    p.hp = 0;
    p.alive = false;
    p.mv = 0;
    this.dropAll(p);
    this.addItem('body', p.x, p.z, p.inside, { name: p.name, color: p.color });
    this.send(p.id, { t: 'ev', e: 'died', cause });
    this.say(`${p.name} died: ${cause}`);
  }

  // ---------------------------------------------------------------- items
  addItem(kind, x, z, inside, extra = {}) {
    const item = { id: this.nextId++, kind, value: 0, x: round(x), z: round(z), y: round(this.level.ground(x, z, inside)), inside, holder: 0, ...extra };
    this.items.set(item.id, item);
    this.dirty = true;
    return item;
  }

  drop(p, slot, dx = 0, dz = 0) {
    const item = this.items.get(p.slots[slot]);
    p.slots[slot] = 0;
    this.dirty = true;
    if (!item) return;
    const at = { x: p.x + dx, z: p.z + dz, inside: p.inside };
    this.level.collide(at, 0.3, this.g.phase === 'landed');
    item.holder = 0;
    item.inside = p.inside;
    item.x = round(at.x);
    item.z = round(at.z);
    item.y = round(this.level.ground(at.x, at.z, p.inside));
  }

  dropAll(p) { for (let i = 0; i < SLOTS; i++) if (p.slots[i]) this.drop(p, i, (i - 1.5) * 0.4, 0.2); }
  remove(p, item) { p.slots = p.slots.map((s) => (s === item.id ? 0 : s)); this.items.delete(item.id); this.dirty = true; }

  // ---------------------------------------------------------------- messages from players
  receive(id, m) {
    const p = this.players.get(id);
    if (!p || !m || typeof m !== 'object') return;
    if (m.t === 'p') {
      if (!p.alive || m.tp !== p.tp) return; // sent before the last teleport
      p.x = num(m.x, -400, 400); p.y = num(m.y, -50, 100); p.z = num(m.z, -400, 400);
      p.yaw = num(m.yaw, -1e4, 1e4); p.pitch = num(m.pitch, -2, 2);
      p.mv = num(m.mv | 0, 0, 3); p.light = m.light === 1 || m.light === 2 ? m.light : 0;
      if (p.sel !== m.sel && Number.isInteger(m.sel) && m.sel >= 0 && m.sel < SLOTS) p.sel = m.sel;
      return;
    }
    if (m.t === 'chat') {
      const text = String(m.m || '').trim().slice(0, 120);
      if (text) this.send(0, { t: 'ev', e: 'chat', from: p.name, color: p.color, m: text, dead: !p.alive });
      return;
    }
    if (m.t === 'do' && p.alive && Object.hasOwn(ACTIONS, m.a)) ACTIONS[m.a].call(this, p, m);
  }

  // ---------------------------------------------------------------- flights
  land() {
    const planet = PLANETS[this.g.planet];
    this.g.seed = Math.floor(this.rand() * 2 ** 31);
    this.level = new Level(this.g.planet, this.g.seed);
    this.monsters = [];
    this.spawns = [];
    this.time = planet.depot ? 12 * 60 : DAY_START;
    this.strike = null;
    this.warned = false;
    this.g.phase = 'landing';
    this.timer = 5;
    this.dirty = true;
    this.say(`LANDING: ${planet.name}`, true);
    this.sound('engine', { x: 0, z: 0 });
    if (planet.depot) return;

    const r = this.rand;
    for (let i = r.int(...planet.scrap); i > 0; i--) {
      const kind = r.pick(Object.keys(SCRAP)), d = SCRAP[kind], at = this.level.fac.randomSpot(r);
      this.addItem(kind, at.x, at.z, true, { value: Math.round((d.min + r() * (d.max - d.min)) * planet.worth) });
    }
    const pool = Object.entries(planet.monsters).flatMap(([k, w]) => Array(w).fill(k));
    let budget = planet.budget + Math.min(4, this.g.met), at = DAY_START + 45;
    while (budget > 0) {
      const type = r.pick(pool);
      budget -= MONSTERS[type].cost;
      this.spawns.push({ type, at });
      at += r.int(35, 95) * 6 / planet.budget + 10;
    }
    for (let i = 0; i < planet.outside; i++) this.spawns.push({ type: 'maw', at: DUSK + i * 80 + r.int(0, 40) });
  }

  spawn(type) {
    const m = {
      id: this.nextId++, type, x: 0, z: 0, inside: type !== 'maw', yaw: 0, hp: MONSTERS[type].hp,
      state: 'idle', stun: 0, cool: 0, rage: 0, think: 0, door: 0, goal: null, timer: 0,
    };
    if (type === 'maw') {
      const a = this.rand() * Math.PI * 2;
      m.x = Math.cos(a) * 110;
      m.z = Math.sin(a) * 110;
    } else {
      let best = -1;
      for (let i = 0; i < 12; i++) { // the most distant of a few random spots
        const s = this.level.fac.randomSpot(this.rand);
        const d = Math.min(200, ...this.alive().filter((p) => p.inside).map((p) => flat(p, s)));
        if (d > best) { best = d; m.x = s.x; m.z = s.z; }
      }
    }
    this.monsters.push(m);
    return m;
  }

  depart(reason) {
    if (this.g.phase !== 'landed') return;
    this.g.phase = 'leaving';
    this.timer = 7;
    this.dirty = true;
    this.say(reason || 'THE SHIP IS LEAVING', true);
    this.sound('engine', { x: 0, z: 0 });
  }

  finishFlight() {
    const g = this.g, depot = PLANETS[g.planet].depot;
    for (const p of this.alive()) if (!inShip(p)) this.kill(p, 'left behind');
    const report = { t: 'ev', e: 'report', depot: !!depot, dead: 0, fine: 0, haul: 0, lines: [] };
    let lost = 0;
    for (const p of this.players.values()) {
      if (!p.alive) report.dead++;
      report.lines.push({ name: p.name, alive: p.alive });
    }
    for (const item of [...this.items.values()]) {
      const safe = item.holder || inShip(item);
      if (item.kind === 'body') { if (!safe) lost++; }
      if (!safe || item.kind === 'body') {
        for (const p of this.players.values()) p.slots = p.slots.map((s) => (s === item.id ? 0 : s));
        this.items.delete(item.id);
      } else if (SCRAP[item.kind]) report.haul += item.value;
    }
    for (let i = 0; i < lost; i++) { const f = Math.floor(g.credits * 0.1); g.credits -= f; report.fine += f; }

    this.level = new Level(null, 0);
    this.monsters = [];
    this.spawns = [];
    g.phase = 'orbit';
    this.dirty = true;
    if (!depot) {
      g.daysLeft--;
      g.day++;
      if (g.daysLeft === 0) g.planet = 'depot';
    } else if (g.daysLeft === 0) {
      if (g.filled < g.quota) {
        g.phase = 'over';
        this.timer = 10;
        this.send(0, { t: 'ev', e: 'over', filled: g.filled, quota: g.quota, day: g.day, met: g.met });
        return;
      }
      g.met++;
      g.quota = nextQuota(g.quota, g.met);
      g.filled = 0;
      g.daysLeft = DAYS_PER_QUOTA;
      g.planet = 'cinder';
      this.say(`QUOTA MET. NEW QUOTA: ${g.quota}`, true);
    }
    for (const p of this.players.values()) p.alive ? (p.hp = 100) : this.revive(p);
    this.send(0, report);
  }

  // ---------------------------------------------------------------- ticking
  update(dt) {
    this.acc = Math.min(this.acc + dt, 2);
    while (this.acc >= TICK) { this.acc -= TICK; this.step(TICK); }
    if (this.dirty) { this.dirty = false; this.sendState(); }
    this.snapIn -= dt;
    if (this.snapIn <= 0) { this.snapIn = 1 / 15; this.sendSnap(); }
  }

  step(dt) {
    const g = this.g;
    for (const p of this.players.values()) {
      p.cool = Math.max(0, p.cool - dt);
      p.hurtAt = Math.max(0, p.hurtAt - dt);
      if (p.alive && p.hp < 100 && !p.hurtAt) p.hp = Math.min(Math.max(p.hp, inShip(p) ? 100 : 30), p.hp + dt * 6);
    }
    if (g.phase === 'orbit' || !this.players.size) return;
    if (g.phase === 'over') { if ((this.timer -= dt) <= 0) this.reset(); return; }
    if (g.phase === 'landing') {
      if ((this.timer -= dt) <= 0) { g.phase = 'landed'; this.dirty = true; this.sound('door', { x: 0, z: 6 }); }
      return;
    }
    if (!PLANETS[g.planet].depot) this.stepWorld(dt);
    if (g.phase === 'leaving') { if ((this.timer -= dt) <= 0) this.finishFlight(); return; }
    if (!this.alive().length) this.depart('ALL CREW LOST');
  }

  stepWorld(dt) {
    this.time += dt * MINUTES_PER_SECOND;
    if (!this.warned && this.time > DAY_END - 60) { this.warned = true; this.say('THE SHIP LEAVES AT MIDNIGHT. GET BACK NOW', true); }
    if (this.time >= DAY_END) this.depart();
    while (this.spawns.some((s) => s.at <= this.time)) {
      const i = this.spawns.findIndex((s) => s.at <= this.time);
      this.spawn(this.spawns.splice(i, 1)[0].type);
    }
    if (PLANETS[this.g.planet].storm) this.stepStorm(dt);
    for (const m of this.monsters) this.stepMonster(m, dt);
  }

  stepStorm(dt) {
    if (!this.strike) this.strike = { in: 6 + this.rand() * 8, aimed: false };
    const s = this.strike;
    s.in -= dt;
    if (!s.aimed && s.in < 1.6) {
      s.aimed = true;
      const targets = this.alive().filter((p) => !p.inside && !inShip(p));
      const p = targets.length ? this.rand.pick(targets) : { x: 60, z: 60 };
      s.x = p.x + (this.rand() - 0.5) * 16;
      s.z = p.z + (this.rand() - 0.5) * 16;
      this.send(0, { t: 'ev', e: 'charge', x: round(s.x), z: round(s.z) });
    }
    if (s.in > 0) return;
    this.send(0, { t: 'ev', e: 'bolt', x: round(s.x), z: round(s.z) });
    for (const p of this.alive()) if (!p.inside && !inShip(p) && flat(p, s) < 3.2) this.hurt(p, 70, 'struck by lightning');
    this.strike = null;
  }

  // ---------------------------------------------------------------- monsters
  hear(at, radius) {
    for (const m of this.monsters) {
      if (m.inside !== !!at.inside || (m.type !== 'husk' && m.type !== 'maw')) continue;
      const range = m.type === 'maw' ? radius * 2 : radius;
      if (flat(m, at) < range && m.state !== 'windup') { m.state = 'chase'; m.goal = { x: at.x, z: at.z }; m.timer = 5; }
    }
  }

  watched(m, halfAngle) {
    return this.alive().some((p) => {
      if (p.inside !== m.inside) return false;
      const dx = m.x - p.x, dz = m.z - p.z, d = Math.hypot(dx, dz);
      if (d > 26 || d < 0.01) return d < 0.01;
      const dot = (-Math.sin(p.yaw) * dx - Math.cos(p.yaw) * dz) / d;
      return dot > Math.cos(halfAngle) && this.level.fac.canSee(p.x, p.z, m.x, m.z);
    });
  }

  nearest(m, range = Infinity, needSight = false) {
    let best = null, bd = range;
    for (const p of this.alive()) {
      if (p.inside !== m.inside) continue;
      const d = flat(m, p);
      if (d < bd && (!needSight || this.level.fac.canSee(m.x, m.z, p.x, p.z))) { best = p; bd = d; }
    }
    return best;
  }

  // Walk towards a point, following the grid and opening doors on the way.
  walk(m, to, speed, dt) {
    const f = this.level.fac;
    let tx = to.x, tz = to.z;
    if (m.inside && !f.canWalk(m.x, m.z, to.x, to.z)) {
      const [cx, cz] = f.cellOf(m.x, m.z), [gx, gz] = f.cellOf(to.x, to.z);
      const key = gz * f.n + gx;
      if (m.flowKey !== key) { m.flowKey = key; m.flow = f.flow(gx, gz); }
      if (cx !== gx || cz !== gz) {
        let next = null, bd = Infinity;
        for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const d = f.at(cx + i, cz + j) ? m.flow[(cz + j) * f.n + cx + i] : -1;
          if (d >= 0 && d < bd) { bd = d; next = [cx + i, cz + j]; }
        }
        if (!next) return false;
        const here = f.doorAt.get(cz * f.n + cx), there = f.doorAt.get(next[1] * f.n + next[0]);
        const door = [here, there].find((d) => d && !d.open);
        if (door && flat(m, door) < 3) {
          m.door += dt;
          if (m.door < MONSTERS[m.type].doorTime) return true;
          m.door = 0;
          door.open = true;
          this.dirty = true;
          this.sound('door', { x: door.x, z: door.z, inside: true });
        }
        tx = (next[0] + 0.5) * 4;
        tz = (next[1] + 0.5) * 4;
      }
    }
    const dx = tx - m.x, dz = tz - m.z, d = Math.hypot(dx, dz);
    if (d < 0.05) return false;
    const s = Math.min(d, speed * dt);
    m.x += dx / d * s;
    m.z += dz / d * s;
    m.yaw = Math.atan2(-dx, -dz);
    if (m.inside) f.collide(m, 0.4, false);
    return true;
  }

  wander(m, dt) {
    const def = MONSTERS[m.type];
    m.state = 'idle';
    if (!m.goal || flat(m, m.goal) < 1 || (m.timer -= dt) < -25) {
      m.goal = this.level.fac.randomSpot(this.rand, 0);
      m.timer = 0;
    }
    if (!this.walk(m, m.goal, def.speed, dt)) m.goal = null;
  }

  attack(m, p, cooldown = 1.2) {
    const def = MONSTERS[m.type];
    if (m.cool > 0 || !p || flat(m, p) > def.reach) return;
    if (m.inside && !this.level.fac.canSee(m.x, m.z, p.x, p.z)) return;
    m.cool = cooldown;
    this.sound(`${m.type}-hit`, m);
    this.hurt(p, def.damage, `killed by a ${def.name}`);
  }

  stepMonster(m, dt) {
    const def = MONSTERS[m.type];
    m.cool = Math.max(0, m.cool - dt);
    m.call = (m.call ?? 3) - dt;
    if (m.stun > 0) { m.stun -= dt; return; }
    if (m.call <= 0) { m.call = 5 + this.rand() * 9; if (m.type !== 'statue') this.sound(`${m.type}-call`, m); }
    const was = m.state;
    BRAINS[m.type].call(this, m, def, dt);
    if (m.state === 'chase' && was !== 'chase') this.sound(`${m.type}-alert`, m);
  }

  // ---------------------------------------------------------------- output
  sendState(to = 0) {
    this.send(to, {
      t: 'state', g: { ...this.g }, items: [...this.items.values()],
      doors: (this.level.fac?.doors || []).map((d) => (d.open ? 1 : 0)),
    });
  }

  sendSnap() {
    this.send(0, {
      t: 'snap', time: Math.floor(this.time), timer: round(Math.max(0, this.timer)),
      pl: [...this.players.values()].map((p) => ({
        id: p.id, name: p.name, color: p.color, x: round(p.x), y: round(p.y), z: round(p.z), yaw: round(p.yaw), pitch: round(p.pitch),
        inside: p.inside, mv: p.mv, light: p.light, hp: Math.ceil(p.hp), alive: p.alive, slots: p.slots, sel: p.sel,
      })),
      mo: this.monsters.map((m) => ({
        id: m.id, type: m.type, x: round(m.x), z: round(m.z), yaw: round(m.yaw), inside: m.inside, state: m.state, stun: m.stun > 0,
      })),
    });
  }
}

const BRAINS = {
  // Creeps up on you, retreats when seen, snaps if stared at for too long.
  lurker(m, def, dt) {
    const p = this.nearest(m, 34);
    if (m.state === 'chase') {
      if (!p || (m.timer -= dt) <= 0) { m.state = 'idle'; m.rage = 0; return; }
      this.walk(m, p, def.fast, dt);
      this.attack(m, p);
      return;
    }
    if (!p) { m.rage = 0; this.wander(m, dt); return; }
    if (this.watched(m, 0.5)) {
      m.rage += dt;
      m.away = 2.5;
      if (m.rage > 4.5) { m.state = 'chase'; m.timer = 11; return; }
    } else m.rage = Math.max(0, m.rage - dt * 0.4);
    if (m.away > 0) {
      m.away -= dt;
      m.state = 'flee';
      if (!m.hide || flat(m, m.hide) < 1.5) {
        const spots = Array.from({ length: 8 }, () => this.level.fac.randomSpot(this.rand, 0));
        m.hide = spots.sort((a, b) => flat(b, p) - flat(a, p))[0];
      }
      this.walk(m, m.hide, def.fast, dt);
      return;
    }
    m.state = 'stalk';
    m.hide = null;
    if (flat(m, p) > 1) this.walk(m, p, def.speed, dt);
    this.attack(m, p);
  },

  // Blind. Runs at the last thing it heard.
  husk(m, def, dt) {
    for (const p of this.alive()) if (p.inside === m.inside && flat(m, p) < NOISE[p.mv]) { m.state = 'chase'; m.goal = { x: p.x, z: p.z }; m.timer = 5; }
    const p = this.nearest(m, 3);
    if (m.state !== 'chase') {
      this.wander(m, dt);
      if (p && flat(m, p) < 0.7) this.attack(m, p, 2);
      return;
    }
    m.timer -= dt;
    if (m.timer <= 0 || !this.walk(m, m.goal, def.fast, dt)) { m.state = 'idle'; m.goal = null; }
    if (p && (p.mv > 0 || flat(m, p) < 0.8)) this.attack(m, p, 2);
  },

  // Cannot move while anyone is looking at it.
  statue(m, def, dt) {
    if (this.watched(m, 0.85)) { m.state = 'frozen'; return; }
    const p = this.nearest(m, 40);
    if (!p) { m.state = 'idle'; return; }
    m.state = 'chase';
    this.walk(m, p, def.fast, dt);
    this.attack(m, p, 1.5);
  },

  skitter(m, def, dt) {
    const p = this.nearest(m, 14, true);
    if (p) { m.goal = { x: p.x, z: p.z }; m.timer = 4; m.state = 'chase'; }
    if (m.state !== 'chase') { this.wander(m, dt); return; }
    if ((m.timer -= dt) <= 0) { m.state = 'idle'; m.goal = null; return; }
    if (!p || flat(m, p) > 0.9) this.walk(m, m.goal, def.fast, dt);
    if (p) this.attack(m, p, 0.9);
  },

  // Swims under the ground outside. The ground shakes before it bites.
  maw(m, def, dt) {
    const prey = this.nearest(m, 60);
    if (m.state === 'windup') {
      if ((m.timer -= dt) > 0) return;
      this.sound('maw-hit', m);
      for (const p of this.alive()) if (!p.inside && !inShip(p) && flat(p, m) < def.reach) this.hurt(p, def.damage, `swallowed by a ${def.name}`);
      m.state = 'rest';
      m.timer = 4;
      return;
    }
    if (m.state === 'rest') { if ((m.timer -= dt) <= 0) m.state = 'idle'; return; }
    if (prey && Math.hypot(prey.x, prey.z) > 15) {
      if (flat(m, prey) < NOISE[prey.mv] * 2) { m.goal = { x: prey.x, z: prey.z }; m.state = 'chase'; m.timer = 6; }
      if (flat(m, prey) < 2.6) { m.state = 'windup'; m.timer = 1.3; this.sound('maw-alert', m); return; }
    }
    if (m.state === 'chase' && (m.timer -= dt) <= 0) m.state = 'idle';
    if (!m.goal || flat(m, m.goal) < 1.5) {
      const a = this.rand() * Math.PI * 2, d = 30 + this.rand() * 80;
      m.goal = { x: Math.cos(a) * d, z: Math.sin(a) * d };
      m.state = 'idle';
    }
    this.walk(m, m.goal, m.state === 'chase' ? def.fast : def.speed, dt);
    const d = Math.hypot(m.x, m.z);
    if (d < 15) { m.x *= 15 / d; m.z *= 15 / d; m.goal = null; } // it avoids the ship
  },
};

const ACTIONS = {
  pickup(p, m) {
    const item = this.items.get(m.id);
    if (!item || item.holder || item.inside !== p.inside || flat(p, item) > REACH) return;
    const slot = p.slots[p.sel] ? p.slots.indexOf(0) : p.sel;
    if (slot < 0) { this.tell(p, 'HANDS FULL'); return; }
    p.slots[slot] = item.id;
    item.holder = p.id;
    this.dirty = true;
    this.sound('pickup', p, 5);
  },
  drop(p) {
    if (!this.held(p)) return;
    this.drop(p, p.sel, -Math.sin(p.yaw), -Math.cos(p.yaw));
    this.sound('drop', p, 8);
  },
  door(p, m) {
    const d = this.level.fac?.doors[m.id];
    if (!d || !p.inside || flat(p, d) > REACH + 0.5) return;
    if (d.open && [...this.alive(), ...this.monsters].some((o) => o.inside && Math.abs(o.x - d.x) < 2 && Math.abs(o.z - d.z) < 2 && Math.abs(d.axis === 'x' ? o.x - d.x : o.z - d.z) < 0.55)) return;
    d.open = !d.open;
    this.dirty = true;
    this.sound('door', { x: d.x, z: d.z, inside: true }, 9);
  },
  portal(p, m) {
    const o = this.level.portals.find((q) => q.id === m.id);
    if (!o || this.g.phase === 'landing') return;
    if (p.inside ? flat(p, { x: o.wx, z: o.wz }) > REACH : flat(p, { x: o.ox, z: o.oz }) > REACH) return;
    this.sound('door', p);
    if (p.inside) this.teleport(p, o.ox, o.oz + o.onz * 1.4, false, o.oyaw);
    else this.teleport(p, o.ix, o.iz, true, o.iyaw);
    this.sound('door', p);
  },
  lever(p) {
    if (!inShip(p) || flat(p, SHIP.lever) > REACH) return;
    if (this.g.phase === 'orbit') this.land();
    else if (this.g.phase === 'landed') this.depart();
  },
  route(p, m) {
    const g = this.g;
    if (g.phase !== 'orbit' || !inShip(p) || !Object.hasOwn(PLANETS, m.planet) || m.planet === g.planet) return;
    if (g.daysLeft === 0 && m.planet !== 'depot') { this.tell(p, 'DEADLINE DAY. THE DEPOT IS THE ONLY ROUTE'); return; }
    const planet = PLANETS[m.planet];
    if (g.credits < planet.cost) { this.tell(p, 'NOT ENOUGH CREDITS'); return; }
    g.credits -= planet.cost;
    g.planet = m.planet;
    this.dirty = true;
    this.say(`COURSE SET: ${planet.name}`);
  },
  buy(p, m) {
    if (!inShip(p) || !Object.hasOwn(GEAR, m.kind)) return;
    const gear = GEAR[m.kind];
    if (this.g.credits < gear.price) { this.tell(p, 'NOT ENOUGH CREDITS'); return; }
    this.g.credits -= gear.price;
    this.addItem(m.kind, (this.rand() - 0.5) * 3, (this.rand() - 0.5) * 3, false);
    this.sound('buy', p);
    this.say(`${gear.name} delivered to the ship floor`);
  },
  sell(p) {
    const c = this.level.counter, item = this.held(p);
    if (!c || !item || Math.abs(p.x - c.x) > 5 || Math.abs(p.z - c.z) > REACH) return;
    if (!SCRAP[item.kind]) { this.tell(p, 'THE COMPANY ONLY BUYS SCRAP'); return; }
    const paid = Math.floor(item.value * SELL_RATE[this.g.daysLeft]);
    this.remove(p, item);
    this.g.credits += paid;
    this.g.filled += paid;
    this.sound('buy', p);
    this.say(`${SCRAP[item.kind].name} sold for ${paid}`);
  },
  use(p) {
    const item = this.held(p);
    if (!item || p.cool) return;
    if (item.kind === 'shovel') {
      p.cool = 0.7;
      this.sound('swing', p, 9);
      this.send(0, { t: 'ev', e: 'swing', id: p.id });
      for (const m of this.monsters) {
        const d = flat(p, m), dot = d ? (-Math.sin(p.yaw) * (m.x - p.x) - Math.cos(p.yaw) * (m.z - p.z)) / d : 1;
        if (m.inside !== p.inside || d > 2.7 || dot < 0.5 || (m.inside && !this.level.fac.canSee(p.x, p.z, m.x, m.z))) continue;
        this.sound('hit', m);
        m.hp--;
        if (m.type === 'lurker') { m.state = 'chase'; m.timer = 8; }
        if (m.type === 'skitter') m.stun = 0.4;
      }
      this.monsters = this.monsters.filter((m) => m.hp > 0);
    } else if (item.kind === 'medkit') {
      if (p.hp >= 100) { this.tell(p, 'YOU ARE NOT HURT'); return; }
      p.hp = Math.min(100, p.hp + 60);
      this.remove(p, item);
      this.sound('heal', p);
    } else if (item.kind === 'flare') {
      this.remove(p, item);
      this.sound('flare', p);
      for (const m of this.monsters) if (m.inside === p.inside && flat(m, p) < 13) m.stun = 5;
    }
  },
};

export { TICK };
