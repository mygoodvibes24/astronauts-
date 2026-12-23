// The astronaut, modelled from the reference sheet: a bulky off-white low-poly suit with a dark visor.
// Each joint is a single mesh with its colours baked into the vertices, so a whole astronaut is only
// nine draw calls. The model faces -z, and all sizes are in metres.
import * as THREE from '../vendor/three.module.js';
import { SUIT_COLORS } from './config.js';
import { rng } from './level.js';

const WHITE = '#d2ccc6', SHADE = '#aaa7a4', DARK = '#45464a', BLACK = '#2a2b2f', GLASS = '#0c1218';
const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
const rand = rng(1969);

class Shape {
  constructor() { this.p = []; this.c = []; }

  tri(a, b, c, color, vary = 0.09) {
    const k = new THREE.Color(color).multiplyScalar(1 - vary + rand() * vary * 2);
    for (const v of [a, b, c]) { this.p.push(...v); this.c.push(k.r, k.g, k.b); }
  }
  quad(a, b, c, d, color, vary) { // corners run anticlockwise seen from outside
    if (rand() < 0.5) { this.tri(a, b, c, color, vary); this.tri(a, c, d, color, vary); } else { this.tri(b, c, d, color, vary); this.tri(b, d, a, color, vary); }
  }

  // Joins horizontal rings, top to bottom: [y, half width, half depth, x offset, z offset].
  // boxy: 1 is round, lower is squarer. colors: one for all, or one for each band.
  loft(rings, colors, { n = 10, boxy = 0.75, wobble = 0.03, turn = 0.5 } = {}) {
    const loops = rings.map(([y, w, d, x = 0, z = 0]) => Array.from({ length: n }, (_, i) => {
      const a = (i + turn) / n * Math.PI * 2, s = Math.sin(a), c = Math.cos(a), r = 1 + (rand() - 0.5) * wobble;
      return [x + Math.sign(s) * Math.abs(s) ** boxy * w * r, y, z + Math.sign(c) * Math.abs(c) ** boxy * d * r];
    }));
    const pick = (i) => (Array.isArray(colors) ? colors[i] : colors);
    for (let i = 0; i < loops.length - 1; i++) for (let j = 0; j < n; j++) {
      const k = (j + 1) % n;
      this.quad(loops[i][j], loops[i + 1][j], loops[i + 1][k], loops[i][k], pick(i));
    }
    for (const [loop, ring, flip, color] of [[loops[0], rings[0], false, pick(0)], [loops.at(-1), rings.at(-1), true, pick(rings.length - 2)]]) {
      const mid = [ring[3] || 0, ring[0], ring[4] || 0];
      for (let j = 0; j < n; j++) { const k = (j + 1) % n; flip ? this.tri(mid, loop[k], loop[j], color) : this.tri(mid, loop[j], loop[k], color); }
    }
    return this;
  }

  box(color, [x, y, z], [w, h, d], rot = [0, 0, 0], vary = 0.05) {
    const e = new THREE.Euler(...rot), v = (i, j, k) => new THREE.Vector3(i * w / 2, j * h / 2, k * d / 2).applyEuler(e).add(new THREE.Vector3(x, y, z)).toArray();
    const q = (...c) => this.quad(...c.map((t) => v(...t)), color, vary);
    q([-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]); q([1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]);
    q([1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]); q([-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]);
    q([-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]); q([-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]);
    return this;
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(this.p.length / 3 * 2), 2));
    g.computeVertexNormals();
    return g;
  }
}

function buildHead() {
  const s = new Shape(), C = [0, 0.175, 0.005], R = [0.198, 0.19, 0.198];
  // A point on the helmet: around (0 is the front), up, and distance from its surface
  const at = (lon, lat, k = 1, push = 0) => [C[0] + Math.sin(lon) * Math.cos(lat) * R[0] * k, C[1] + Math.sin(lat) * R[1] * k, C[2] - Math.cos(lon) * Math.cos(lat) * R[2] * k - push];
  const face = (grid, color) => {
    for (let i = 0; i < grid.length - 1; i++) for (let j = 0; j < grid[0].length - 1; j++) s.quad(grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j], color(i, j), 0.07);
  };
  const lats = [-0.95, -0.62, -0.2, 0.22, 0.62, 1.0, 1.3], N = 14;
  // Going round the other way from loft(), so rows run from right to left to face outwards
  face(lats.map((lat) => Array.from({ length: N + 1 }, (_, j) => at(-j / N * Math.PI * 2, lat))), (i, j) => (i === 0 && j > 3 && j < 10 ? BLACK : WHITE));
  const top = at(0, Math.PI / 2);
  for (let j = 0; j < N; j++) s.tri(at(-j / N * Math.PI * 2, 1.3), at(-(j + 1) / N * Math.PI * 2, 1.3), top, WHITE);

  // Visor: a bulging dark pane, wide at the brow, in a raised frame
  const W = 1.02, LO = -0.62, HI = 0.66, cols = 6, rows = 4;
  const pane = (u, v, k, push) => { const narrow = 1 - 0.16 * Math.abs(v * 2 - 1) ** 2; return at((0.5 - u) * 2 * W * narrow, LO + (HI - LO) * v, k, push); };
  face(Array.from({ length: rows + 1 }, (_, i) => Array.from({ length: cols + 1 }, (_, j) => pane(j / cols, i / rows, 1.05, 0.012))), (i, j) => (i === 2 && j === 1 ? '#6f8290' : (i + j) % 3 ? GLASS : '#18222b'));
  s.tri(pane(1.15 / cols, 2.35 / rows, 1.075, 0.014), pane(1.85 / cols, 2.5 / rows, 1.075, 0.014), pane(1.3 / cols, 3.2 / rows, 1.075, 0.014), '#e9eef0', 0);
  const rim = [];
  for (let j = 0; j <= cols; j++) rim.push([j / cols, 0]);
  for (let i = 1; i <= rows; i++) rim.push([1, i / rows]);
  for (let j = cols - 1; j >= 0; j--) rim.push([j / cols, 1]);
  for (let i = rows - 1; i >= 0; i--) rim.push([0, i / rows]);
  const grow = ([u, v], e) => [(u - 0.5) * (1 + e) + 0.5, (v - 0.5) * (1 + e) + 0.5];
  for (let i = 0; i < rim.length - 1; i++) {
    const [a, b] = [rim[i], rim[i + 1]], P = (q, e, k, z) => pane(...grow(q, e), k, z);
    s.quad(P(a, 0, 1.03, 0.012), P(a, 0.035, 1.12, 0.016), P(b, 0.035, 1.12, 0.016), P(b, 0, 1.03, 0.012), DARK);
    s.quad(P(a, 0.035, 1.12, 0.016), P(a, 0.25, 1.13, 0.004), P(b, 0.25, 1.13, 0.004), P(b, 0.035, 1.12, 0.016), WHITE);
    s.quad(P(a, 0.25, 1.13, 0.004), P(a, 0.3, 0.97, 0), P(b, 0.3, 0.97, 0), P(b, 0.25, 1.13, 0.004), SHADE);
  }
  // Side discs
  for (const x of [-1, 1]) for (const [r, out, color] of [[0.055, 0.215, WHITE], [0.036, 0.221, DARK]]) {
    const ring = (d) => Array.from({ length: 9 }, (_, i) => { const a = i / 8 * Math.PI * 2 * x; return [x * d, C[1] - 0.005 + Math.cos(a) * r, 0.02 + Math.sin(a) * -r]; });
    const a = ring(0.17), b = ring(out);
    for (let i = 0; i < 8; i++) { s.quad(a[i], b[i], b[i + 1], a[i + 1], color); s.quad(a[i + 1], b[i + 1], b[i], a[i], color); s.tri([x * out, C[1] - 0.005, 0.02], b[i], b[i + 1], color); s.tri([x * out, C[1] - 0.005, 0.02], b[i + 1], b[i], color); }
  }
  return s.geometry();
}

function buildBody(accent) {
  const s = new Shape();
  s.loft([[1.6, 0.125, 0.125], [1.52, 0.14, 0.14]], BLACK);
  s.loft([[1.55, 0.15, 0.14], [1.5, 0.2, 0.165], [1.4, 0.238, 0.185], [1.25, 0.25, 0.195], [1.11, 0.246, 0.19], [1.075, 0.252, 0.196], [1.05, 0.23, 0.18]], [WHITE, WHITE, WHITE, WHITE, DARK, DARK], { n: 12, boxy: 0.68 });
  s.loft([[1.055, 0.222, 0.172], [0.98, 0.222, 0.172]], DARK, { n: 12, boxy: 0.68 });
  for (const x of [-1, 1]) {
    s.box(WHITE, [x * 0.15, 1.018, -0.165], [0.085, 0.07, 0.05]);
    s.box(SHADE, [x * 0.225, 1.018, -0.02], [0.03, 0.07, 0.1]);
    // Harness over each shoulder
    s.box(SHADE, [x * 0.165, 1.485, -0.155], [0.075, 0.13, 0.035], [0.5, 0, x * 0.35]);
    s.box(DARK, [x * 0.168, 1.505, -0.168], [0.052, 0.045, 0.03], [0.5, 0, x * 0.35]);
    s.box(DARK, [x * 0.155, 1.455, -0.187], [0.05, 0.03, 0.03], [0.4, 0, x * 0.35]);
    s.box(DARK, [x * 0.165, 1.545, 0.03], [0.06, 0.03, 0.24], [0, 0, x * -0.3]);
    s.box(SHADE, [x * 0.246, 1.2, 0.03], [0.03, 0.26, 0.1]);
  }
  // Chest plates and display
  s.box(WHITE, [0, 1.375, -0.185], [0.19, 0.15, 0.04]);
  s.loft([[1.29, 0.1, 0.03, 0, -0.195], [1.255, 0.148, 0.032, 0, -0.195], [1.095, 0.148, 0.034, 0, -0.195], [1.08, 0.13, 0.028, 0, -0.195]], WHITE, { n: 8, boxy: 0.3, wobble: 0 });
  s.box(SHADE, [0, 1.18, -0.226], [0.13, 0.1, 0.012]);
  s.box(DARK, [0, 1.18, -0.232], [0.113, 0.083, 0.014]);
  // Mission patch: a gold star and orbit on blue
  const disc = (r, z, color, n = 12, y = 1.375) => { for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, b = (i + 1) / n * Math.PI * 2; s.tri([0, y, z], [Math.cos(b) * r, y + Math.sin(b) * r, z], [Math.cos(a) * r, y + Math.sin(a) * r, z], color, 0); } };
  disc(0.066, -0.2065, '#e8e4dc'); disc(0.06, -0.2085, '#24409c');
  s.box('#e0532f', [0, 1.372, -0.2095], [0.112, 0.011, 0.002], [0, 0, 0.5], 0);
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2, p = (t, r) => [Math.cos(t) * r, 1.378 + Math.sin(t) * r, -0.2115]; s.tri([0, 1.378, -0.2115], p(a + 0.785, 0.011), p(a, 0.036), '#ffd873', 0); s.tri([0, 1.378, -0.2115], p(a, 0.036), p(a - 0.785, 0.011), '#ffd873', 0); }

  // Life-support pack
  s.loft([[1.575, 0.16, 0.06, 0, 0.26], [1.54, 0.192, 0.095, 0, 0.255], [1.12, 0.195, 0.1, 0, 0.255], [1.07, 0.195, 0.098, 0, 0.255], [1.0, 0.165, 0.07, 0, 0.245]], [WHITE, WHITE, SHADE, DARK], { n: 8, boxy: 0.32, wobble: 0 });
  s.loft([[1.0, 0.1, 0.06, 0, 0.23], [0.93, 0.075, 0.045, 0, 0.215]], BLACK, { n: 8, boxy: 0.4, wobble: 0 });
  s.box(DARK, [0, 1.44, 0.352], [0.125, 0.06, 0.012]);
  s.box(DARK, [0, 1.375, 0.353], [0.125, 0.026, 0.012]);
  s.box(DARK, [0, 1.17, 0.355], [0.175, 0.085, 0.012]);
  for (const x of [-1, 1]) { s.box(DARK, [x * 0.19, 1.43, 0.25], [0.014, 0.13, 0.08]); s.box(DARK, [x * 0.192, 1.13, 0.25], [0.014, 0.028, 0.1]); }

  // Hips
  s.loft([[0.985, 0.2, 0.158], [0.92, 0.215, 0.165], [0.84, 0.2, 0.155], [0.775, 0.09, 0.1]], WHITE, { n: 10 });
  if (accent !== DARK) s.box(accent, [0, 1.49, 0.35], [0.2, 0.02, 0.016]);
  return s.geometry();
}

function buildArm(accent) {
  return new Shape()
    .loft([[0.09, 0.05, 0.06], [0.06, 0.09, 0.1], [0, 0.118, 0.12], [-0.08, 0.118, 0.12], [-0.165, 0.1, 0.105], [-0.185, 0.106, 0.111], [-0.215, 0.104, 0.109], [-0.27, 0.088, 0.094]], [WHITE, WHITE, WHITE, WHITE, WHITE, accent, WHITE], { n: 9, boxy: 0.9, wobble: 0.07 })
    .geometry();
}
function buildForearm(side) {
  const s = new Shape();
  s.loft([[0.03, 0.084, 0.09], [-0.07, 0.096, 0.1], [-0.13, 0.088, 0.094], [-0.18, 0.09, 0.096], [-0.185, 0.096, 0.1], [-0.24, 0.09, 0.094]], [WHITE, WHITE, WHITE, DARK, DARK], { n: 9, boxy: 0.9, wobble: 0.07 });
  s.box(BLACK, [side * 0.092, -0.12, 0], [0.012, 0.03, 0.05]);
  // Glove, with the fingers slightly curled forward
  s.loft([[-0.235, 0.05, 0.056], [-0.29, 0.042, 0.062], [-0.335, 0.034, 0.056]], BLACK, { n: 8, wobble: 0.05 });
  for (let i = 0; i < 4; i++) {
    const z = -0.042 + i * 0.027;
    s.box(BLACK, [side * -0.004, -0.355, z], [0.028, 0.055, 0.024], [0, 0, side * -0.15]);
    s.box(BLACK, [side * -0.018, -0.395, z], [0.024, 0.045, 0.022], [0, 0, side * -0.55]);
  }
  s.box(BLACK, [side * -0.03, -0.31, -0.06], [0.028, 0.075, 0.028], [0.55, 0, side * -0.3]);
  return s.geometry();
}
function buildThigh() {
  const s = new Shape();
  s.loft([[0.05, 0.085, 0.105], [-0.04, 0.115, 0.138], [-0.15, 0.12, 0.138], [-0.26, 0.104, 0.12], [-0.36, 0.092, 0.104]], WHITE, { n: 9, boxy: 0.85, wobble: 0.08 });
  s.box(SHADE, [0, -0.14, -0.133], [0.078, 0.115, 0.022], [0.05, 0, 0]);
  s.box(WHITE, [0, -0.14, -0.14], [0.058, 0.094, 0.022], [0.05, 0, 0]);
  return s.geometry();
}
function buildShin(accent) {
  const s = new Shape();
  s.loft([[0.03, 0.09, 0.1], [-0.05, 0.106, 0.116], [-0.13, 0.108, 0.12], [-0.155, 0.1, 0.108], [-0.18, 0.112, 0.12], [-0.255, 0.104, 0.112], [-0.265, 0.112, 0.12], [-0.305, 0.11, 0.118], [-0.31, 0.092, 0.1]], [WHITE, WHITE, WHITE, WHITE, WHITE, accent, accent, accent], { n: 9, boxy: 0.85, wobble: 0.06 });
  s.box(DARK, [0, -0.01, -0.108], [0.125, 0.085, 0.03], [-0.08, 0, 0]);
  s.loft([[-0.305, 0.088, 0.096], [-0.36, 0.1, 0.13, 0, -0.025], [-0.41, 0.112, 0.175, 0, -0.06]], WHITE, { n: 10, boxy: 0.7 });
  s.loft([[-0.395, 0.11, 0.17, 0, -0.063], [-0.43, 0.126, 0.198, 0, -0.07], [-0.52, 0.126, 0.198, 0, -0.07]], DARK, { n: 10, boxy: 0.6, wobble: 0 });
  return s.geometry();
}

const cache = new Map();
function geometries(color) {
  if (!cache.has(color)) {
    const accent = color ? SUIT_COLORS[color] : DARK; // crewmates get coloured bands so you can tell them apart
    cache.set(color, { head: buildHead(), body: buildBody(accent), arm: buildArm(accent), fore1: buildForearm(1), 'fore-1': buildForearm(-1), leg: buildThigh(), shin: buildShin(accent) });
  }
  return cache.get(color);
}

export function astronaut(color) {
  const geo = geometries(color), g = new THREE.Group(), limb = {};
  const joint = (name, shape, parent, x, y, z = 0) => {
    const m = limb[name] = new THREE.Mesh(geo[shape], material);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };
  g.add(new THREE.Mesh(geo.body, material));
  joint('head', 'head', g, 0, 1.545, -0.01);
  for (const s of [-1, 1]) {
    joint(`fore${s}`, `fore${s}`, joint(`arm${s}`, 'arm', g, s * 0.262, 1.4), 0, -0.265);
    joint(`shin${s}`, 'shin', joint(`leg${s}`, 'leg', g, s * 0.118, 0.86), 0, -0.34);
  }
  g.userData.limb = limb;
  return g;
}

// stride: phase of the walk; amount: 0 standing to 1 running; the rest is the pose
export function animateAstronaut(limb, stride, amount, { crouch, air, held, swing, pitch }, now) {
  for (const s of [-1, 1]) {
    const phase = stride + (s < 0 ? Math.PI : 0), w = Math.sin(phase), lift = Math.max(0, Math.cos(phase));
    limb[`leg${s}`].rotation.x = w * 0.7 * amount + crouch * 0.95 + air * (s < 0 ? 0.7 : 0.15);
    limb[`leg${s}`].rotation.z = s * 0.05;
    limb[`shin${s}`].rotation.x = -lift * amount - crouch * 1.5 - air * 0.8;
    limb[`arm${s}`].rotation.x = -w * 0.6 * amount + 0.05 + Math.sin(now * 1.6) * 0.02;
    limb[`arm${s}`].rotation.z = s * (0.16 + air * 0.5);
    limb[`fore${s}`].rotation.x = 0.22 + amount * 0.7;
  }
  if (held) { limb.arm1.rotation.x = 0.75 + pitch * 0.4; limb.fore1.rotation.x = 0.75; }
  if (swing) { limb.arm1.rotation.x = 2.6 - Math.sin((1 - swing) * Math.PI / 2) * 2.2; limb.fore1.rotation.x = 0.3; }
  limb.head.rotation.x = pitch * 0.6;
}
