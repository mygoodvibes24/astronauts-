// Deterministic level generation and collision. No rendering code, so it also runs in Node.
import { CELL, WORLD_RADIUS, PLANETS } from './config.js';

export function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1));
  next.pick = (list) => list[Math.floor(next() * list.length)];
  return next;
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

// ---------------------------------------------------------------- the ship
export const SHIP = {
  x: 4, z: 6, floor: 1, height: 3.2, doorHalf: 1.8, rampEnd: 10.5,
  lever: { x: -3.3, z: -4.2 }, terminal: { x: 3.3, z: -4.2 },
};
const box = (x0, z0, x1, z1) => ({ x0, z0, x1, z1 });
export const SHIP_WALLS = [
  box(-4.3, -6.3, -4, 6.3), box(4, -6.3, 4.3, 6.3), box(-4.3, -6.3, 4.3, -6),
  box(-4.3, 6, -SHIP.doorHalf, 6.3), box(SHIP.doorHalf, 6, 4.3, 6.3),
  box(-4, -4.8, -2.9, -3.6), box(2.9, -4.8, 4, -3.6), // lever and terminal consoles
  box(-3.8, -6, 3.8, -5.35),                          // dash
  box(-1.45, -4.8, -0.75, -4), box(0.75, -4.8, 1.45, -4), // pilot seats
  box(-4, 4.65, -2.9, 6), box(2.9, 4.65, 4, 6),       // reactors
  box(-4, 0.4, -3.45, 3.6), box(3.45, 1.8, 4, 4.2),   // suit lockers, cargo shelves
  box(-6.3, -2.8, -4.3, 5.6), box(4.3, -2.8, 6.3, 5.6), box(-2.6, -11, 2.6, -6.3), // engines and nose
];
export const SHIP_DOOR = box(-SHIP.doorHalf, 6, SHIP.doorHalf, 6.3);

export const inShip = (p) => !p.inside && Math.abs(p.x) < 4.2 && Math.abs(p.z) < 6.2;

// ---------------------------------------------------------------- facility
export class Facility {
  constructor(planet, seed) {
    const r = rng(seed ^ 0x5bd1e995);
    const n = this.n = planet.grid;
    this.cells = new Uint8Array(n * n); // 0 solid, 1 corridor, 2+ room index
    this.props = new Set();
    this.doors = [];
    this.doorAt = new Map();
    this.rooms = [];

    for (let tries = 0; tries < 900 && this.rooms.length < planet.rooms; tries++) {
      const w = r.int(2, 4), h = r.int(2, 4);
      const x = r.int(1, n - w - 2), z = r.int(1, n - h - 2);
      if (this.rooms.some((o) => x < o.x + o.w + 1 && o.x < x + w + 1 && z < o.z + o.h + 1 && o.z < z + h + 1)) continue;
      this.rooms.push({ x, z, w, h, cx: x + (w >> 1), cz: z + (h >> 1), lit: r() < 0.6 });
    }
    this.rooms[0].lit = true;
    this.rooms.forEach((o, i) => {
      for (let z = o.z; z < o.z + o.h; z++) for (let x = o.x; x < o.x + o.w; x++) this.cells[z * n + x] = i + 2;
    });

    // Join every room to its nearest connected neighbour, then add a few loops.
    const gap = (a, b) => Math.abs(a.cx - b.cx) + Math.abs(a.cz - b.cz);
    const joined = [this.rooms[0]], rest = this.rooms.slice(1);
    while (rest.length) {
      let best = null;
      for (const a of joined) for (const b of rest) if (!best || gap(a, b) < best.d) best = { a, b, d: gap(a, b) };
      this.#dig(best.a, best.b, r);
      joined.push(best.b);
      rest.splice(rest.indexOf(best.b), 1);
    }
    for (let i = 0; i < Math.ceil(this.rooms.length / 4); i++) {
      const a = r.pick(this.rooms), b = r.pick(this.rooms);
      if (a !== b) this.#dig(a, b, r);
    }

    this.#placeDoors(r);
    const dist = this.flow(this.rooms[0].cx, this.rooms[0].cz);
    const far = this.rooms.slice(1).sort((a, b) => dist[b.cz * n + b.cx] - dist[a.cz * n + a.cx])[0];
    this.portals = [this.#portal(this.rooms[0], 'main'), this.#portal(far, 'fire')];
    this.#placeProps(r);
  }

  #dig(a, b, r) {
    let { cx: x, cz: z } = a;
    const put = () => { const i = z * this.n + x; if (!this.cells[i]) this.cells[i] = 1; };
    const goX = () => { while (x !== b.cx) { x += Math.sign(b.cx - x); put(); } };
    const goZ = () => { while (z !== b.cz) { z += Math.sign(b.cz - z); put(); } };
    if (r() < 0.5) { goX(); goZ(); } else { goZ(); goX(); }
  }

  #placeDoors(r) {
    for (let z = 1; z < this.n - 1; z++) for (let x = 1; x < this.n - 1; x++) {
      if (this.at(x, z) !== 1 || r() > 0.55) continue;
      const alongX = this.at(x - 1, z) && this.at(x + 1, z) && !this.at(x, z - 1) && !this.at(x, z + 1);
      const alongZ = this.at(x, z - 1) && this.at(x, z + 1) && !this.at(x - 1, z) && !this.at(x + 1, z);
      if (!alongX && !alongZ) continue;
      const nextToRoom = alongX ? this.at(x - 1, z) > 1 || this.at(x + 1, z) > 1 : this.at(x, z - 1) > 1 || this.at(x, z + 1) > 1;
      if (!nextToRoom || DIRS.some(([i, j]) => this.doorAt.has((z + j) * this.n + x + i))) continue;
      const door = { id: this.doors.length, cx: x, cz: z, x: (x + 0.5) * CELL, z: (z + 0.5) * CELL, axis: alongX ? 'x' : 'z', open: false };
      this.doors.push(door);
      this.doorAt.set(z * this.n + x, door);
    }
  }

  #portal(room, id) {
    for (let z = room.z; z < room.z + room.h; z++) for (let x = room.x; x < room.x + room.w; x++) for (const [i, j] of DIRS) {
      if (this.at(x + i, z + j)) continue;
      this.reserved = (this.reserved || new Set()).add(z * this.n + x);
      const mx = (x + 0.5) * CELL, mz = (z + 0.5) * CELL;
      return {
        id, wx: mx + i * CELL / 2, wz: mz + j * CELL / 2, nx: -i, nz: -j,
        ix: mx + i * 0.6, iz: mz + j * 0.6, iyaw: Math.atan2(i, j),
      };
    }
    throw new Error('Room has no outer wall for a portal');
  }

  #placeProps(r) {
    const total = this.cells.reduce((s, c) => s + (c ? 1 : 0), 0);
    for (const o of this.rooms) for (let i = 0; i < (o.w * o.h) / 5; i++) {
      const c = r.int(o.z, o.z + o.h - 1) * this.n + r.int(o.x, o.x + o.w - 1);
      if (this.reserved.has(c) || this.props.has(c)) continue;
      this.props.add(c);
      const [x, z] = this.cellOf(this.portals[0].ix, this.portals[0].iz);
      const seen = this.flow(x, z).reduce((s, d) => s + (d >= 0 ? 1 : 0), 0);
      if (seen !== total - this.props.size) this.props.delete(c); // it would wall something off
    }
  }

  at(x, z) { return x < 0 || z < 0 || x >= this.n || z >= this.n ? 0 : this.cells[z * this.n + x]; }
  cellOf(x, z) { return [Math.floor(x / CELL), Math.floor(z / CELL)]; }

  // Breadth-first distance (in cells) from every cell to one goal cell; -1 if unreachable.
  flow(gx, gz) {
    const n = this.n, dist = new Int16Array(n * n).fill(-1);
    if (!this.at(gx, gz)) return dist;
    const queue = [gz * n + gx];
    dist[queue[0]] = 0;
    for (let q = 0; q < queue.length; q++) {
      const c = queue[q], x = c % n, z = (c / n) | 0;
      for (const [i, j] of DIRS) {
        const d = (z + j) * n + x + i;
        if (this.at(x + i, z + j) && dist[d] < 0 && !this.props.has(d)) { dist[d] = dist[c] + 1; queue.push(d); }
      }
    }
    return dist;
  }

  #march(ax, az, bx, bz, blocked) {
    const len = Math.hypot(bx - ax, bz - az), steps = Math.ceil(len / 0.2);
    for (let i = 1; i < steps; i++) {
      const x = ax + (bx - ax) * i / steps, z = az + (bz - az) * i / steps;
      if (blocked(x, z)) return false;
    }
    return true;
  }
  #shut(x, z) {
    const [cx, cz] = this.cellOf(x, z);
    if (!this.at(cx, cz)) return true;
    const d = this.doorAt.get(cz * this.n + cx);
    return !!d && !d.open && Math.abs(d.axis === 'x' ? x - d.x : z - d.z) < 0.2;
  }
  canSee(ax, az, bx, bz) { return this.#march(ax, az, bx, bz, (x, z) => this.#shut(x, z)); }
  canWalk(ax, az, bx, bz) {
    return this.#march(ax, az, bx, bz, (x, z) => {
      const [cx, cz] = this.cellOf(x, z);
      return this.#shut(x, z) || this.props.has(cz * this.n + cx);
    });
  }

  // Push a circle out of walls, closed doors and (optionally) crates.
  collide(p, radius, crates = true) {
    const [cx, cz] = this.cellOf(p.x, p.z);
    for (let z = cz - 1; z <= cz + 1; z++) for (let x = cx - 1; x <= cx + 1; x++) {
      if (!this.at(x, z)) { pushOut(p, radius, box(x * CELL, z * CELL, (x + 1) * CELL, (z + 1) * CELL)); continue; }
      const c = z * this.n + x, mx = (x + 0.5) * CELL, mz = (z + 0.5) * CELL;
      if (crates && this.props.has(c)) pushOut(p, radius, box(mx - 0.8, mz - 0.8, mx + 0.8, mz + 0.8));
      const d = this.doorAt.get(c);
      if (d && !d.open) pushOut(p, radius, d.axis === 'x' ? box(mx - 0.15, mz - 2, mx + 0.15, mz + 2) : box(mx - 2, mz - 0.15, mx + 2, mz + 0.15));
    }
  }

  randomSpot(r, minRoom = 1) {
    for (;;) {
      const o = this.rooms[r.int(Math.min(minRoom, this.rooms.length - 1), this.rooms.length - 1)];
      const x = r.int(o.x, o.x + o.w - 1), z = r.int(o.z, o.z + o.h - 1);
      if (this.props.has(z * this.n + x)) continue;
      return { x: (x + 0.5) * CELL + (r() - 0.5) * 2.2, z: (z + 0.5) * CELL + (r() - 0.5) * 2.2 };
    }
  }
}

function pushOut(p, radius, b) {
  const nx = clamp(p.x, b.x0, b.x1), nz = clamp(p.z, b.z0, b.z1);
  const dx = p.x - nx, dz = p.z - nz, d = Math.hypot(dx, dz);
  if (d >= radius) return;
  if (d > 1e-6) { p.x = nx + dx / d * radius; p.z = nz + dz / d * radius; return; }
  // Centre is inside the box: leave by the nearest face.
  const out = [[p.x - b.x0, () => { p.x = b.x0 - radius; }], [b.x1 - p.x, () => { p.x = b.x1 + radius; }],
    [p.z - b.z0, () => { p.z = b.z0 - radius; }], [b.z1 - p.z, () => { p.z = b.z1 + radius; }]];
  out.sort((a, c) => a[0] - c[0])[0][1]();
}

// ---------------------------------------------------------------- whole level
export class Level {
  // planetKey null means the ship is in orbit.
  constructor(planetKey, seed) {
    this.key = planetKey;
    this.seed = seed;
    this.planet = PLANETS[planetKey] || null;
    this.rocks = [];
    this.portals = [];
    this.building = null;
    this.fac = null;
    this.gravity = this.planet ? this.planet.gravity : 12;
    if (!this.planet) return;

    const r = rng(seed);
    this.salt = r.int(1, 1e9);
    const angle = this.planet.depot ? 0 : (r() - 0.5) * 1.6;
    const bx = Math.sin(angle) * this.planet.distance, bz = Math.cos(angle) * this.planet.distance;
    this.building = { x: bx, z: bz, w: 22, d: 14, h: 9, ...box(bx - 11, bz - 7, bx + 11, bz + 7) };

    if (this.planet.depot) {
      this.counter = { x: bx, z: bz - 7.6 };
      this.counterBox = box(bx - 3, bz - 8, bx + 3, bz - 7);
    } else {
      this.fac = new Facility(this.planet, seed);
      const [main, fire] = this.fac.portals;
      Object.assign(main, { ox: bx, oz: bz - 7, oyaw: 0, onz: -1 });
      Object.assign(fire, { ox: bx + 6, oz: bz + 7, oyaw: Math.PI, onz: 1 });
      this.portals = this.fac.portals;
    }
    for (let i = 0; i < 130; i++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * WORLD_RADIUS;
      const rock = { x: Math.cos(a) * d, z: Math.sin(a) * d, r: 0.6 + r() * r() * 3.2, spin: r() * 6 };
      if (d < 22 || Math.hypot(rock.x - bx, rock.z - bz) < 22) continue;
      this.rocks.push(rock);
    }
  }

  #noise(x, z) {
    const h = (i, j) => {
      let t = Math.imul(i, 374761393) + Math.imul(j, 668265263) + this.salt | 0;
      t = Math.imul(t ^ (t >>> 13), 1274126177);
      return ((t ^ (t >>> 16)) >>> 0) / 4294967296;
    };
    const i = Math.floor(x), j = Math.floor(z), u = smooth(0, 1, x - i), v = smooth(0, 1, z - j);
    return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v;
  }

  terrain(x, z) {
    if (!this.planet) return 0;
    const mask = smooth(16, 42, Math.hypot(x, z)) * smooth(16, 38, Math.hypot(x - this.building.x, z - this.building.z));
    return mask ? this.planet.amp * mask * (this.#noise(x / 22, z / 22) + 0.35 * this.#noise(x / 8 + 50, z / 8)) : 0;
  }

  // Walkable height at a point, including the ship floor and ramp.
  ground(x, z, inside) {
    if (inside) return 0;
    if (Math.abs(x) < 4.3 && Math.abs(z) < 6.3) return SHIP.floor;
    if (this.planet && Math.abs(x) < SHIP.doorHalf && z >= 6.3 && z < SHIP.rampEnd) return SHIP.floor * (SHIP.rampEnd - z) / (SHIP.rampEnd - 6.3);
    return this.terrain(x, z);
  }

  collide(p, radius, shipOpen) {
    if (p.inside) { this.fac?.collide(p, radius); return; }
    for (const b of SHIP_WALLS) pushOut(p, radius, b);
    if (!shipOpen) pushOut(p, radius, SHIP_DOOR);
    if (!this.planet) return;
    pushOut(p, radius, this.building);
    if (this.counterBox) pushOut(p, radius, this.counterBox);
    for (const k of this.rocks) {
      const dx = p.x - k.x, dz = p.z - k.z, d = Math.hypot(dx, dz), min = radius + k.r * 0.85;
      if (d < min && d > 1e-6) { p.x = k.x + dx / d * min; p.z = k.z + dz / d * min; }
    }
    const d = Math.hypot(p.x, p.z);
    if (d > WORLD_RADIUS) { p.x *= WORLD_RADIUS / d; p.z *= WORLD_RADIUS / d; }
  }
}
