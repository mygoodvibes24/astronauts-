// The crew's dropship. Static parts are merged by material so the detail stays cheap on phones.
// Its walls and furniture must match SHIP_WALLS in level.js.
import * as THREE from '../vendor/three.module.js';
import { PLANETS } from './config.js';
import { SHIP } from './level.js';
import { mat, part, sign, texture } from './render.js';
import { astronaut } from './suit.js';

const Y = SHIP.floor, TOP = SHIP.floor + SHIP.height;
const HULL = '#e6eae8', WHITE = '#c3c9c8', GREY = '#79858a', DARK = '#30383d', ORANGE = '#d0702c', CYAN = '#5ff0dc', AMBER = '#ffb45a';

// A box whose texture keeps its real size instead of stretching.
function slab(g, color, tex, [x, y, z], [sx, sy, sz], rot, tile = 1.6) {
  const geo = new THREE.BoxGeometry(sx, sy, sz), uv = geo.attributes.uv;
  const dims = [[sz, sy], [sz, sy], [sx, sz], [sx, sz], [sx, sy], [sx, sy]];
  for (let i = 0; i < 24; i++) { const [a, b] = dims[i >> 2]; uv.setXY(i, uv.getX(i) * a / tile, uv.getY(i) * b / tile); }
  const m = new THREE.Mesh(geo, mat(color, tex ? { tex } : {}));
  m.position.set(x, y, z);
  if (rot) m.rotation.set(...rot);
  g.add(m);
  return m;
}
const glow = (g, color, p, s, rot, geo = 'box') => part(g, geo, color, p, s, { glow: true }, rot);
const pipe = (g, color, [x, y, z], r, len, rot = [Math.PI / 2, 0, 0]) => part(g, 'cyl', color, [x, y, z], [r, len, r], {}, rot);

function merge(group) {
  group.updateMatrixWorld(true);
  const inverse = group.matrixWorld.clone().invert(), sets = new Map(), out = new THREE.Group();
  group.traverse((o) => { if (o.isMesh) { if (!sets.has(o.material)) sets.set(o.material, []); sets.get(o.material).push(o); } });
  for (const [material, meshes] of sets) {
    const data = { position: [], normal: [], uv: [], ...(material.vertexColors && { color: [] }) };
    for (const m of meshes) {
      const geo = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(inverse.clone().multiply(m.matrixWorld));
      for (const k of Object.keys(data)) for (const v of geo.attributes[k].array) data[k].push(v);
      geo.dispose();
    }
    const geo = new THREE.BufferGeometry();
    for (const [k, v] of Object.entries(data)) geo.setAttribute(k, new THREE.Float32BufferAttribute(v, k === 'uv' ? 2 : 3));
    out.add(new THREE.Mesh(geo, material));
  }
  return out;
}

// A console screen with a made-up readout.
function readout(kind, color) {
  const map = texture(64, (c, s, r) => {
    c.fillStyle = '#04110f'; c.fillRect(0, 0, s, s);
    c.strokeStyle = c.fillStyle = color;
    if (kind === 'radar') {
      for (const q of [8, 17, 27]) { c.beginPath(); c.arc(32, 32, q, 0, 7); c.stroke(); }
      c.fillRect(31, 4, 1, 56); c.fillRect(4, 31, 56, 1);
      for (let i = 0; i < 6; i++) c.fillRect(10 + r() * 44, 10 + r() * 44, 3, 3);
    } else if (kind === 'bars') {
      for (let i = 0; i < 8; i++) { const h = 8 + r() * 44; c.fillRect(5 + i * 7, 58 - h, 5, h); }
    } else if (kind === 'wave') {
      for (let i = 0; i < 64; i++) c.fillRect(i, 20 + Math.sin(i / 4) * 9, 2, 2);
      for (let i = 0; i < 64; i++) c.fillRect(i, 46 + Math.sin(i / 2.2) * 6 * Math.sin(i / 10), 2, 2);
    } else for (let i = 0; i < 9; i++) c.fillRect(5, 5 + i * 6, 14 + r() * 40, 3);
  });
  return new THREE.MeshBasicMaterial({ map });
}

function buildInterior(g) {
  // Deck: a lit walkway with grating either side
  slab(g, '#8d979a', 'floor', [0, Y - 0.15, 0], [8.6, 0.3, 12.6], null, 3);
  slab(g, '#59646a', 'metal', [0, Y + 0.005, 0.7], [2.5, 0.03, 10.4], null, 1.3);
  for (const s of [-1, 1]) glow(g, CYAN, [s * 1.3, Y + 0.02, 0.7], [0.06, 0.04, 10.4]);
  for (let i = 0; i < 9; i++) part(g, 'box', i % 2 ? '#15181a' : '#e0a92a', [-1.6 + i * 0.4, Y + 0.03, 5.72], [0.4, 0.03, 0.36]);

  // Side walls with long windows, sloped at top and bottom
  slab(g, GREY, 'metal', [0, TOP + 0.15, 0], [8.6, 0.3, 12.6]);
  for (const s of [-1, 1]) {
    slab(g, WHITE, 'metal', [s * 4.15, Y + 0.6, 0], [0.3, 1.2, 12.6]);
    slab(g, WHITE, 'metal', [s * 4.15, TOP - 0.45, 0], [0.3, 0.9, 12.6]);
    slab(g, WHITE, 'metal', [s * 4.15, Y + 1.75, -4.15], [0.3, 1.1, 4.3]);
    slab(g, WHITE, 'metal', [s * 4.15, Y + 1.75, 4.15], [0.3, 1.1, 4.3]);
    slab(g, GREY, 'metal', [s * 3.72, TOP - 0.3, 0], [1.2, 0.1, 12], [0, 0, s * -0.8]);
    slab(g, DARK, 'metal', [s * 3.9, Y + 0.14, 0], [0.5, 0.1, 12], [0, 0, s * 0.8]);
    slab(g, ORANGE, null, [s * 3.99, Y + 1.08, 0], [0.04, 0.12, 12]);
    // Ribs
    for (const z of [-3.2, -2.05, 0, 2.05, 3.7, 5.8]) {
      slab(g, DARK, 'metal', [s * 3.9, Y + 1.5, z], [0.24, 3, 0.26]);
      slab(g, DARK, 'metal', [s * 3.58, TOP - 0.38, z], [1.35, 0.2, 0.26], [0, 0, s * -0.8]);
      glow(g, AMBER, [s * 3.77, Y + 1.72, z], [0.03, 0.34, 0.08]);
    }
    for (const [x, y, r, c] of [[3.0, 0.14, 0.16, '#a5532a'], [2.75, 0.11, 0.1, '#4f8f96'], [2.55, 0.1, 0.08, '#8b9397']]) pipe(g, c, [s * x, TOP - y, 0], r, 11.8);
  }
  for (const z of [-3.2, 0, 3.7]) slab(g, DARK, 'metal', [0, TOP - 0.1, z], [6.2, 0.2, 0.26]);
  for (const z of [-1.6, 1.85]) { slab(g, '#2a3034', null, [0, TOP - 0.05, z], [1.5, 0.1, 2.5]); glow(g, '#e8fffa', [0, TOP - 0.11, z], [1.1, 0.04, 2.1]); }

  // Rear bulkhead
  const side = 4.3 - SHIP.doorHalf;
  for (const s of [-1, 1]) {
    slab(g, WHITE, 'metal', [s * (SHIP.doorHalf + side / 2), Y + 1.6, 6.15], [side, 3.2, 0.3]);
    slab(g, ORANGE, 'metal', [s * (SHIP.doorHalf + 0.1), Y + 1.4, 5.95], [0.24, 2.8, 0.2]);
    glow(g, '#ff4a32', [s * (SHIP.doorHalf + 0.1), Y + 2.2, 5.83], [0.1, 0.3, 0.05]);
  }
  slab(g, WHITE, 'metal', [0, TOP - 0.25, 6.15], [SHIP.doorHalf * 2, 0.5, 0.3]);
  slab(g, ORANGE, 'metal', [0, Y + 2.8, 5.95], [4.1, 0.2, 0.2]);

  // Cockpit: wide windshield above a full-width dash
  slab(g, WHITE, 'metal', [0, Y + 0.45, -6.15], [8, 0.9, 0.3]);
  slab(g, WHITE, 'metal', [0, TOP - 0.15, -6.15], [8, 0.3, 0.3]);
  for (const s of [-1, 1]) {
    slab(g, WHITE, 'metal', [s * 3.85, Y + 1.6, -6.15], [0.6, 3.2, 0.3]);
    slab(g, DARK, 'metal', [s * 1.75, Y + 1.95, -6.1], [0.16, 2.25, 0.2], [0, 0, s * 0.2]);
    slab(g, DARK, 'metal', [s * 3.35, Y + 2.75, -6.1], [1.1, 0.18, 0.2], [0, 0, s * -0.75]);
  }
  slab(g, DARK, 'metal', [0, Y + 0.4, -5.75], [7.6, 0.8, 0.6]);
  slab(g, '#465258', 'metal', [0, Y + 0.88, -5.62], [7.6, 0.08, 0.75], [0.35, 0, 0]);
  const screens = [['radar', CYAN], ['bars', AMBER], ['wave', '#7dff9a'], ['text', CYAN]].map(([k, c]) => readout(k, c));
  const screen = (m, p, s, rot) => { slab(g, '#14191c', null, p, [s[0] + 0.1, s[1] + 0.1, 0.05], rot); const q = part(g, 'plane', m, p, [s[0], s[1], 1], {}, rot); q.translateZ(0.04); };
  [[-2.6, 0], [-1.55, 1], [1.55, 2], [2.6, 3]].forEach(([x, k]) => screen(screens[k], [x, Y + 1.08, -5.66], [0.72, 0.42], [-0.5, 0, 0]));
  for (let i = 0; i < 46; i++) {
    const c = [CYAN, AMBER, '#ff4a32', '#7dff9a', '#e8fffa'][(i * 7) % 5];
    glow(g, c, [-3.3 + (i % 23) * 0.3, Y + 0.87 - (i > 22 ? 0.05 : 0), -5.48 + (i > 22 ? 0.14 : 0)], [0.09, 0.05, 0.06]);
  }
  // Overhead switch panel
  slab(g, DARK, 'metal', [0, TOP - 0.24, -5.2], [3.4, 0.14, 1], [0.25, 0, 0]);
  for (let i = 0; i < 20; i++) glow(g, i % 3 ? AMBER : CYAN, [-1.4 + (i % 10) * 0.31, TOP - 0.35, -5.4 + (i > 9 ? 0.4 : 0)], [0.1, 0.05, 0.06]);

  // Pilot seats
  for (const s of [-1, 1]) {
    const x = s * 1.1, z = -4.45;
    pipe(g, '#50595d', [x, Y + 0.2, z], 0.24, 0.4, [0, 0, 0]);
    slab(g, '#24292c', null, [x, Y + 0.46, z], [0.7, 0.16, 0.7]);
    slab(g, ORANGE, null, [x, Y + 0.56, z - 0.03], [0.52, 0.08, 0.58]);
    slab(g, '#24292c', null, [x, Y + 0.98, z + 0.34], [0.7, 0.95, 0.14], [0.12, 0, 0]);
    slab(g, ORANGE, null, [x, Y + 0.95, z + 0.25], [0.5, 0.7, 0.06], [0.12, 0, 0]);
    slab(g, '#24292c', null, [x, Y + 1.56, z + 0.42], [0.4, 0.26, 0.14], [0.12, 0, 0]);
    for (const a of [-1, 1]) slab(g, '#50595d', null, [x + a * 0.4, Y + 0.72, z], [0.1, 0.08, 0.6]);
    pipe(g, '#c9cdcf', [x, Y + 0.98, z - 0.72], 0.05, 0.36, [0.4, 0, 0]);
    slab(g, '#15181a', null, [x, Y + 1.15, z - 0.8], [0.34, 0.07, 0.07]);
  }

  // Lever and terminal consoles
  for (const s of [-1, 1]) {
    slab(g, DARK, 'metal', [s * 3.45, Y + 0.5, -4.2], [1.1, 1, 1.2]);
    slab(g, ORANGE, null, [s * 3.45, Y + 1.01, -4.2], [1.12, 0.05, 1.22]);
    glow(g, s < 0 ? '#ff4a32' : CYAN, [s * 2.89, Y + 0.6, -4.2], [0.03, 0.07, 0.9]);
  }
  slab(g, '#1c2124', null, [3.6, Y + 1.4, -4.2], [0.16, 0.76, 1.06]);

  // Suit lockers on the left
  [1.0, 3.0].forEach((z, i) => {
    slab(g, '#1a1f22', null, [-3.95, Y + 1.1, z], [0.1, 2.2, 1.2]);
    slab(g, GREY, 'metal', [-3.72, Y + 2.24, z], [0.56, 0.12, 1.3]);
    slab(g, GREY, 'metal', [-3.72, Y + 0.05, z], [0.56, 0.1, 1.3]);
    for (const a of [-1, 1]) glow(g, CYAN, [-3.7, Y + 1.15, z + a * 0.58], [0.06, 2, 0.05]);
    const suit = astronaut(i * 2);
    suit.position.set(-3.68, Y + 0.12, z);
    suit.rotation.y = -Math.PI / 2;
    suit.scale.set(0.8, 1, 0.8);
    g.add(suit);
  });
  // Cargo shelves and a wall display on the right
  for (const y of [0.5, 1.0]) slab(g, GREY, 'metal', [3.72, Y + y, 3], [0.5, 0.06, 2.4]);
  [[0.7, 2.1, ORANGE], [0.72, 2.8, '#4f8f96'], [0.68, 3.7, WHITE], [1.2, 2.3, WHITE], [1.22, 3.4, ORANGE], [0.24, 2.6, '#8d7a4e'], [0.24, 3.5, '#4f8f96']].forEach(([y, z, c]) => slab(g, c, 'metal', [3.72, Y + y, z], [0.38, 0.34, 0.5], null, 0.6));
  screen(screens[2], [3.93, Y + 2.05, 3], [1.5, 0.6], [0, -Math.PI / 2, 0]);
  screen(screens[1], [3.93, Y + 1.75, -2.63], [0.6, 0.5], [0, -Math.PI / 2, 0]);
  screen(screens[3], [-3.93, Y + 1.75, -2.63], [0.6, 0.5], [0, Math.PI / 2, 0]);

  // Reactor housings in the rear corners; the glowing core itself is animated
  for (const s of [-1, 1]) {
    for (const [y, h] of [[0.25, 0.5], [2.75, 0.9]]) part(g, 'cyl', DARK, [s * 3.35, Y + y, 5.1], [0.95, h, 0.95], { tex: 'metal' });
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.78; pipe(g, '#9aa4a8', [s * 3.35 + Math.cos(a) * 0.4, Y + 1.4, 5.1 + Math.sin(a) * 0.4], 0.07, 1.9, [0, 0, 0]); }
  }
}

function buildHull(g) {
  // Sloped upper hull
  slab(g, HULL, 'metal', [0, TOP + 0.75, 0.2], [5, 0.9, 11.4]);
  for (const s of [-1, 1]) slab(g, HULL, 'metal', [s * 3.35, TOP + 0.62, 0.2], [2.3, 0.3, 11.8], [0, 0, s * -0.42]);
  slab(g, ORANGE, null, [0, TOP + 1.22, 0.2], [1, 0.05, 11.4]);
  slab(g, DARK, 'metal', [0, TOP + 1.35, 2.6], [2.2, 0.5, 4]);
  // Nose: a tapered wedge below the windshield, and a brow above it
  const wedge = (y0, y1, z1, w, tip, color) => {
    const v = [[-w, y0, -6.3], [w, y0, -6.3], [w, y1, -6.3], [-w, y1, -6.3], [-tip, y0 + 0.35, z1], [tip, y0 + 0.35, z1], [tip, y0 + 0.75, z1], [-tip, y0 + 0.75, z1]];
    const f = [[4, 7, 6, 5], [3, 2, 6, 7], [0, 4, 5, 1], [1, 5, 6, 2], [0, 3, 7, 4]], p = [], uv = [];
    for (const [a, b, c, d] of f) for (const [i, q] of [[a, [0, 0]], [b, [0, 1]], [c, [3, 1]], [a, [0, 0]], [c, [3, 1]], [d, [3, 0]]]) { p.push(...v[i]); uv.push(...q); }
    const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3)).setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    g.add(new THREE.Mesh(geo, mat(color, { tex: 'metal', side: THREE.DoubleSide })));
  };
  wedge(0.75, Y + 0.88, -11, 4.2, 1.1, HULL);
  slab(g, ORANGE, null, [0, 1.3, -11.05], [2.3, 0.45, 0.2]);
  slab(g, HULL, 'metal', [0, TOP + 0.35, -6.5], [6.4, 0.5, 1.2], [-0.35, 0, 0]);
  for (const s of [-1, 1]) glow(g, '#fff6d8', [s * 1.6, 1.35, -10.2], [0.4, 0.2, 0.3]);

  for (const s of [-1, 1]) {
    // Swept wing
    const shape = new THREE.Shape([[4.2, -2.5], [11.5, 3.6], [11.5, 5.4], [4.2, 5]].map(([x, z]) => new THREE.Vector2(s * x, z)));
    const wing = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.28, bevelEnabled: false }), mat(GREY, { side: THREE.DoubleSide }));
    wing.rotation.x = Math.PI / 2;
    wing.position.y = 3.1;
    g.add(wing);
    slab(g, ORANGE, null, [s * 9.9, 2.97, 4.3], [0.5, 0.36, 1.9]);
    slab(g, HULL, 'metal', [s * 11.5, 3.3, 4.5], [0.24, 1.5, 2.4], [0.25, 0, 0]);
    glow(g, s < 0 ? '#ff3a26' : '#4dff7a', [s * 11.5, 4.1, 5], [0.28, 0.2, 0.4]);
    // Engine pod
    part(g, 'cyl', HULL, [s * 5.35, 1.95, 1.6], [2, 6.4, 2], { tex: 'metal' }, [Math.PI / 2, 0, 0]);
    part(g, 'cyl', ORANGE, [s * 5.35, 1.95, -0.6], [2.08, 0.6, 2.08], {}, [Math.PI / 2, 0, 0]);
    part(g, 'cone', DARK, [s * 5.35, 1.95, -2.3], [1.9, 1.5, 1.9], {}, [-Math.PI / 2, 0, 0]);
    part(g, 'cyl', DARK, [s * 5.35, 1.95, 5.1], [1.7, 0.9, 1.7], { tex: 'metal' }, [Math.PI / 2, 0, 0]);
    glow(g, '#7fd8ff', [s * 5.35, 1.95, 5.56], [1.25, 0.04, 1.25], [Math.PI / 2, 0, 0], 'cyl');
    // Tail fin
    slab(g, HULL, 'metal', [s * 2.3, TOP + 2, 4.7], [0.22, 2.6, 2], [0.4, 0, s * -0.3]);
    slab(g, ORANGE, null, [s * 2.68, TOP + 3.1, 5.1], [0.26, 0.5, 1.9], [0.4, 0, s * -0.3]);
    // Landing legs
    for (const z of [-4.6, 3.4]) { pipe(g, '#50595d', [s * 3.7, 0.45, z], 0.24, 1.1, [0, 0, s * 0.25]); part(g, 'cyl', DARK, [s * 3.85, 0.07, z], [0.9, 0.14, 0.9]); }
  }
  pipe(g, '#9aa4a8', [-1.6, TOP + 2.1, -2.6], 0.07, 1.8, [0, 0, 0]);
  part(g, 'cone', HULL, [1.5, TOP + 1.55, -2.8], [1.4, 0.5, 1.4], {}, [2.4, 0, 0]);
}

export function buildShip() {
  const group = new THREE.Group(), fixed = new THREE.Group();
  buildInterior(fixed);
  buildHull(fixed);
  group.add(merge(fixed));

  const ramp = slab(group, '#8b979b', 'metal', [0, 0.42, 8.4], [SHIP.doorHalf * 2, 0.12, 4.35], [Math.atan(1 / 4.2), 0, 0]);
  const door = slab(group, ORANGE, 'metal', [0, Y + 1.35, 6.15], [SHIP.doorHalf * 2, 2.7, 0.16]);

  const lever = new THREE.Group();
  lever.position.set(-3.3, Y + 1, -4.2);
  part(lever, 'cyl', '#c9cdcf', [0, 0.25, 0], [0.07, 0.5, 0.07]);
  part(lever, 'ball', '#e23b2b', [0, 0.54, 0], [0.2, 0.2, 0.2]);
  group.add(lever);

  const add = (s, x, y, z, ry) => { s.position.set(x, y, z); s.rotation.y = ry; group.add(s); };
  add(sign('LAUNCH', '#ffb35c', 1, 0.25), -3.75, Y + 1.95, -4.2, Math.PI / 2);
  add(sign('TERMINAL', '#7dffd0', 1, 0.25), 3.75, Y + 1.95, -4.2, -Math.PI / 2);
  add(sign('ASTRONAUTS', '#ffb35c', 2.6, 0.4), 0, TOP - 0.25, 6.31, 0);

  // Live displays: the terminal and the centre of the dash show the state of the run
  const canvas = document.createElement('canvas');
  canvas.width = 128; canvas.height = 80;
  const map = new THREE.CanvasTexture(canvas), display = new THREE.MeshBasicMaterial({ map });
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = THREE.NearestFilter;
  part(group, 'plane', display, [3.51, Y + 1.4, -4.2], [0.95, 0.64, 1], {}, [0, -Math.PI / 2, 0]);
  part(group, 'plane', display, [0, Y + 1.16, -5.6], [1.05, 0.62, 1], {}, [-0.45, 0, 0]);
  part(group, 'box', '#14191c', [0, Y + 1.13, -5.65], [1.16, 0.72, 0.06], {}, [-0.45, 0, 0]);

  const cores = [-1, 1].map((s) => part(group, 'cyl', new THREE.MeshBasicMaterial({ color: CYAN }), [s * 3.35, Y + 1.4, 5.1], [0.5, 1.9, 0.5]));
  const flames = [-1, 1].map((s) => {
    const f = part(group, 'cone', '#8fe0ff', [s * 5.35, 1.95, 7.2], [1.2, 3.2, 1.2], { glow: true, transparent: true, opacity: 0.7 }, [Math.PI / 2, 0, 0]);
    return f;
  });
  const beacons = [-1, 1].map((s) => glow(group, '#ff3a26', [s * 1.5, Y + 0.93, -5.3], [0.14, 0.08, 0.14]));

  let shown = '';
  const update = (now, g) => {
    const flying = g.phase === 'landing' || g.phase === 'leaving', busy = flying ? 9 : 2;
    cores.forEach((c, i) => { c.material.color.set(CYAN).multiplyScalar(0.75 + 0.25 * Math.sin(now * busy + i)); });
    flames.forEach((f) => {
      f.visible = g.phase !== 'landed';
      const len = (flying ? 4 : 1.4) * (0.85 + Math.random() * 0.3);
      f.scale.y = len;
      f.position.z = 5.55 + len / 2;
    });
    beacons.forEach((b, i) => { b.visible = Math.sin(now * (flying ? 14 : 3) + i * Math.PI) > 0; });
    const lines = [PLANETS[g.planet].name, `QUOTA ${g.filled}/${g.quota}`, g.daysLeft ? `${g.daysLeft} DAYS LEFT` : 'DEADLINE', flying ? g.phase.toUpperCase() : g.phase === 'landed' ? 'ON SURFACE' : 'IN ORBIT'];
    if (lines.join() === shown) return;
    shown = lines.join();
    const c = canvas.getContext('2d');
    c.fillStyle = '#03120e'; c.fillRect(0, 0, 128, 80);
    c.font = 'bold 14px monospace';
    lines.forEach((l, i) => { c.fillStyle = i ? '#7dffd0' : '#ffb45a'; c.fillText(l, 7, 18 + i * 18); });
    map.needsUpdate = true;
  };
  return { group, door, ramp, lever, update };
}

