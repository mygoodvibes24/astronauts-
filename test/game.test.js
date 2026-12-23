import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { Facility, Level, SHIP } from '../public/js/level.js';
import { Sim, nextQuota } from '../public/js/sim.js';
import { PLANETS, DAY_END } from '../public/js/config.js';
import { createGameServer } from '../server.js';

const run = (sim, seconds) => { for (let t = 0; t < seconds; t += 0.05) sim.step(0.05); };
const start = (planet = 'cinder', seed = 7) => {
  const log = [], sim = new Sim((to, m) => log.push({ to, ...m }), seed);
  sim.join(1, 'Ada');
  sim.g.planet = planet;
  const p = sim.players.get(1);
  const act = (a, extra = {}) => sim.receive(1, { t: 'do', a, ...extra });
  const put = (x, z, inside = p.inside) => Object.assign(p, { x, z, inside });
  const fly = () => { put(SHIP.lever.x + 1, SHIP.lever.z, false); act('lever'); run(sim, 8); };
  return { sim, p, act, put, fly, log };
};
const quiet = (sim) => { sim.monsters = []; sim.spawns = []; };

test('every facility is fully connected, on every planet', () => {
  for (const planet of Object.values(PLANETS)) {
    if (planet.depot) continue;
    for (let seed = 1; seed <= 150; seed++) {
      const f = new Facility(planet, seed), [main, fire] = f.portals;
      assert.ok(f.rooms.length >= 5, `only ${f.rooms.length} rooms`);
      const flow = f.flow(...f.cellOf(main.ix, main.iz));
      f.cells.forEach((c, i) => assert.ok(!c || f.props.has(i) || flow[i] >= 0, `cut off cell, seed ${seed}`));
      const [x, z] = f.cellOf(fire.ix, fire.iz);
      assert.ok(flow[z * f.n + x] > 2, 'fire exit should be away from the main entrance');
    }
  }
});

test('levels are deterministic', () => {
  const a = new Level('kryos', 99), b = new Level('kryos', 99);
  assert.deepEqual(a.fac.cells, b.fac.cells);
  assert.deepEqual(a.rocks, b.rocks);
  assert.equal(a.terrain(50, -31), b.terrain(50, -31));
});

test('collision keeps a player inside the facility', () => {
  const l = new Level('moss', 3), p = { ...l.portals[0], x: l.portals[0].ix, z: l.portals[0].iz, inside: true };
  for (let i = 0; i < 5000; i++) {
    p.x += Math.sin(i * 0.013) * 0.3;
    p.z += Math.cos(i * 0.007) * 0.3;
    l.collide(p, 0.35, true);
    assert.ok(l.fac.at(...l.fac.cellOf(p.x, p.z)), 'walked into a wall');
  }
});

test('scavenge, return, sell and meet the quota', () => {
  const { sim, p, act, put, fly } = start();
  for (let day = 0; day < 3; day++) {
    fly();
    assert.equal(sim.g.phase, 'landed');
    quiet(sim);
    const o = sim.level.portals[0];
    put(o.ox, o.oz - 1);
    act('portal', { id: 'main' });
    assert.equal(p.inside, true);
    for (const item of [...sim.items.values()].filter((i) => i.inside).slice(0, 4)) { put(item.x, item.z); act('pickup', { id: item.id }); }
    assert.equal(p.slots.filter(Boolean).length, 4);
    put(o.ix, o.iz);
    act('portal', { id: 'main' });
    assert.equal(p.inside, false);
    put(0, 0);
    for (let s = 0; s < 4; s++) { p.sel = s; act('drop'); }
    fly();
    assert.equal(sim.g.phase, 'orbit');
    assert.equal(p.alive, true);
  }
  assert.equal(sim.items.size, 12, 'ship scrap is kept between days and facility scrap is not');
  assert.equal(sim.g.daysLeft, 0);
  assert.equal(sim.g.planet, 'depot');
  act('route', { planet: 'cinder' });
  assert.equal(sim.g.planet, 'depot', 'no other route on deadline day');

  const worth = [...sim.items.values()].reduce((s, i) => s + i.value, 0), before = sim.g.credits;
  fly();
  for (const item of [...sim.items.values()]) {
    p.sel = 0;
    put(item.x, item.z);
    act('pickup', { id: item.id });
    put(sim.level.counter.x, sim.level.counter.z - 1);
    act('sell');
  }
  assert.equal(sim.g.credits, before + worth);
  assert.ok(sim.g.filled >= sim.g.quota);
  const quota = sim.g.quota;
  fly();
  assert.equal(sim.g.quota, nextQuota(quota, 1));
  assert.equal(sim.g.daysLeft, 3);
  assert.equal(sim.g.filled, 0);
});

test('missing the quota ends the run and starts a new one', () => {
  const { sim, fly, log } = start('depot');
  sim.g.daysLeft = 0;
  fly();
  fly();
  assert.equal(sim.g.phase, 'over');
  assert.ok(log.some((m) => m.e === 'over'));
  run(sim, 11);
  assert.equal(sim.g.phase, 'orbit');
  assert.equal(sim.g.day, 1);
});

test('the ship leaves at midnight and strands anyone outside', () => {
  const { sim, p, put, fly } = start();
  fly();
  quiet(sim);
  sim.g.credits = 100;
  put(0, 40);
  sim.time = DAY_END - 1;
  run(sim, 9);
  assert.equal(sim.g.phase, 'orbit');
  assert.equal(sim.g.credits, 90, '10% fine for the lost body');
  assert.equal(p.alive, true, 'crew is replaced in orbit');
});

// A long straight view inside the facility, for monster tests.
const corridor = (sim) => {
  const o = sim.level.fac.rooms.reduce((a, b) => (b.w > a.w ? b : a));
  sim.level.fac.props.clear();
  const z = (o.z + 0.5) * 4;
  return { z, x0: (o.x + 0.5) * 4, x1: (o.x + o.w - 0.5) * 4 };
};

test('STATUE only moves when unseen', () => {
  const { sim, p, put, fly } = start();
  fly();
  quiet(sim);
  const c = corridor(sim);
  put(c.x0, c.z, true);
  const m = sim.spawn('statue');
  Object.assign(m, { x: c.x1, z: c.z });
  p.yaw = -Math.PI / 2; // facing +x
  run(sim, 3);
  assert.equal(m.x, c.x1);
  p.yaw = Math.PI / 2;
  run(sim, 3);
  assert.equal(p.alive, false);
});

test('HUSK ignores a still player and hunts a noisy one', () => {
  const { sim, p, put, fly } = start();
  fly();
  quiet(sim);
  const c = corridor(sim);
  put(c.x0, c.z, true);
  const m = sim.spawn('husk');
  Object.assign(m, { x: c.x1, z: c.z, goal: { x: c.x1, z: c.z } });
  p.mv = 0;
  run(sim, 0.5);
  assert.notEqual(m.state, 'chase');
  p.mv = 3;
  run(sim, 4);
  assert.equal(p.alive, false);
});

test('monsters open doors and reach players anywhere', () => {
  for (let seed = 1; seed < 12; seed++) {
    const { sim, p, put, fly } = start('halcyon', seed);
    fly();
    quiet(sim);
    const o = sim.level.portals[0], far = sim.level.portals[1];
    put(o.ix, o.iz, true);
    const m = sim.spawn('statue');
    Object.assign(m, { x: far.ix, z: far.iz });
    p.yaw = o.iyaw + Math.PI;
    for (let i = 0; i < 1200 && p.alive; i++) { sim.nearest = () => p; sim.watched = () => false; sim.step(0.05); }
    assert.equal(p.alive, false, `stuck on seed ${seed}`);
  }
});

test('shovel, medkit and flare work', () => {
  const { sim, p, act, put, fly } = start();
  fly();
  quiet(sim);
  sim.g.credits = 500;
  for (const kind of ['shovel', 'medkit', 'flare']) { put(0, 0); p.sel = 0; act('buy', { kind }); act('pickup', { id: sim.nextId - 1 }); }
  assert.equal(p.slots.filter(Boolean).length, 3);
  const c = corridor(sim);
  put(c.x0, c.z, true);
  p.yaw = -Math.PI / 2;
  const m = sim.spawn('skitter');
  Object.assign(m, { x: c.x0 + 1.5, z: c.z, stun: 9 });
  p.sel = p.slots.findIndex((s) => sim.items.get(s)?.kind === 'flare');
  act('use');
  assert.equal(m.stun, 5);
  p.sel = p.slots.findIndex((s) => sim.items.get(s)?.kind === 'shovel');
  act('use'); p.cool = 0; act('use');
  assert.equal(sim.monsters.length, 0);
  p.cool = 0;
  p.hp = 20;
  p.sel = p.slots.findIndex((s) => sim.items.get(s)?.kind === 'medkit');
  act('use');
  assert.equal(p.hp, 80);
});

test('bad messages are ignored', () => {
  const { sim } = start();
  for (const m of [null, 5, {}, { t: 'do', a: 'constructor' }, { t: 'do', a: 'buy', kind: 'toString' }, { t: 'do', a: 'route', planet: '__proto__' }, { t: 'p', tp: 1, x: NaN, sel: 99 }]) sim.receive(1, m);
  assert.equal(sim.g.credits, 60);
  assert.equal(sim.g.planet, 'cinder');
});

test('a full day on every planet runs without errors', () => {
  for (const planet of ['cinder', 'moss', 'halcyon', 'vesper', 'kryos']) {
    const { sim, p, put, fly } = start(planet);
    fly();
    for (let i = 0; i < 700 && sim.g.phase !== 'orbit'; i++) {
      p.hp = 100;
      if (i % 40 === 0) { const s = sim.level.fac.randomSpot(sim.rand); i % 80 ? put(s.x, s.z, true) : put(30, 40, false); p.mv = i % 4; }
      run(sim, 1);
      for (const m of sim.monsters) assert.ok(Number.isFinite(m.x) && (!m.inside || sim.level.fac.at(...sim.level.fac.cellOf(m.x, m.z))));
    }
    assert.equal(sim.g.phase, 'orbit');
  }
});

test('server relays a room and hides files outside public', async () => {
  const server = createGameServer();
  await new Promise((r) => server.listen(0, r));
  const port = server.address().port;
  const connect = async () => {
    const ws = new WebSocket(`ws://localhost:${port}`), inbox = [], waiting = [];
    ws.on('message', (d) => { const m = JSON.parse(d); waiting.length ? waiting.shift()(m) : inbox.push(m); });
    await new Promise((r) => ws.on('open', r));
    return { ws, tx: (m) => ws.send(JSON.stringify(m)), rx: () => (inbox.length ? Promise.resolve(inbox.shift()) : new Promise((r) => waiting.push(r))) };
  };
  try {
    const host = await connect(), guest = await connect();
    host.tx({ k: 'create' });
    const { code } = await host.rx();
    guest.tx({ k: 'join', code: 'zz', name: 'x' });
    assert.equal((await guest.rx()).k, 'error');
    guest.tx({ k: 'join', code: code.toLowerCase(), name: 'Bo' });
    assert.deepEqual(await guest.rx(), { k: 'joined', id: 2, code });
    assert.deepEqual(await host.rx(), { k: 'peer', id: 2, name: 'Bo' });
    guest.tx({ k: 'm', d: { hi: 1 } });
    assert.deepEqual(await host.rx(), { k: 'm', from: 2, d: { hi: 1 } });
    host.tx({ k: 'm', to: 0, d: { yo: 2 } });
    assert.deepEqual(await guest.rx(), { k: 'm', d: { yo: 2 } });
    host.ws.close();
    assert.equal((await guest.rx()).k, 'closed');
    assert.equal((await fetch(`http://localhost:${port}/..%2fpackage.json`)).status, 404);
    assert.equal((await fetch(`http://localhost:${port}/js/config.js`)).status, 200);
  } finally { server.closeAll(); }
});
