// Draws the world at low resolution, then adds dithering, grain and a vignette for the retro look.
import * as THREE from '../vendor/three.module.js';
import { CELL, DUSK, DAY_START, PLANETS, SUIT_COLORS, itemDef } from './config.js';
import { SHIP, rng } from './level.js';
import { TOUCH } from './touch.js';

const LINES = TOUCH ? 320 : 400; // vertical resolution of the 3D view
const WALL = 3.6;
const { MathUtils: M } = THREE;

function texture(size, paint, repeat) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  paint(c.getContext('2d'), size, rng(size * 31 + paint.toString().length));
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (repeat) t.repeat.set(repeat, repeat);
  return t;
}
const speckle = (g, s, r, base, spread, count = s * s) => {
  g.fillStyle = base;
  g.fillRect(0, 0, s, s);
  for (let i = 0; i < count; i++) {
    g.fillStyle = r() < 0.5 ? `rgba(0,0,0,${r() * spread})` : `rgba(255,255,255,${r() * spread * 0.7})`;
    g.fillRect(Math.floor(r() * s), Math.floor(r() * s), 1 + (r() * 2 | 0), 1);
  }
};
const TEX = {
  wall: texture(64, (g, s, r) => {
    speckle(g, s, r, '#7d7a70', 0.16);
    g.fillStyle = '#5d5a52'; g.fillRect(0, 44, s, 20);
    g.fillStyle = '#b1802c'; g.fillRect(0, 42, s, 2);
    g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(0, 0, 1, s); g.fillRect(32, 0, 1, s); g.fillRect(0, 62, s, 2);
    for (let i = 0; i < 9; i++) { const x = r() * s, h = 8 + r() * 34; g.fillStyle = `rgba(110,52,18,${0.15 + r() * 0.3})`; g.fillRect(x, r() * 20, 1 + r() * 3, h); }
  }),
  floor: texture(64, (g, s, r) => {
    speckle(g, s, r, '#5c5b57', 0.2);
    g.fillStyle = 'rgba(0,0,0,.4)';
    for (let i = 0; i < s; i += 16) { g.fillRect(i, 0, 1, s); g.fillRect(0, i, s, 1); }
  }),
  metal: texture(64, (g, s, r) => {
    speckle(g, s, r, '#a9aeb0', 0.1);
    g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, 0, s, 1); g.fillRect(0, 0, 1, s);
    g.fillStyle = 'rgba(0,0,0,.5)';
    for (const p of [5, 58]) for (const q of [5, 58]) g.fillRect(p, q, 2, 2);
  }),
  rust: texture(64, (g, s, r) => {
    speckle(g, s, r, '#8d6a50', 0.22);
    for (let i = 0; i < 26; i++) { g.fillStyle = `rgba(${90 + r() * 60 | 0},40,15,.3)`; g.fillRect(r() * s, r() * s, 3 + r() * 12, 3 + r() * 9); }
    g.fillStyle = 'rgba(0,0,0,.4)'; for (let i = 0; i < s; i += 8) g.fillRect(i, 0, 1, s);
  }),
  ground: texture(64, (g, s, r) => speckle(g, s, r, '#cfcfcf', 0.3, s * s * 2), 60),
};

const cache = new Map();
function mat(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!cache.has(key)) {
    const { tex, glow, ...rest } = opts;
    cache.set(key, glow
      ? new THREE.MeshBasicMaterial({ color, ...rest })
      : new THREE.MeshLambertMaterial({ color, map: tex ? TEX[tex] : null, flatShading: true, ...rest }));
  }
  return cache.get(key);
}
const GEO = {
  box: new THREE.BoxGeometry(1, 1, 1), ball: new THREE.IcosahedronGeometry(0.5, 1), cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 8),
  cone: new THREE.ConeGeometry(0.5, 1, 6), torus: new THREE.TorusGeometry(0.4, 0.13, 5, 8), rock: new THREE.DodecahedronGeometry(1, 0),
  plane: new THREE.PlaneGeometry(1, 1),
};
const SHARED = new Set(Object.values(GEO));
function part(parent, geo, color, [x, y, z], [sx, sy, sz], opts, rot) {
  const m = new THREE.Mesh(GEO[geo], typeof color === 'string' ? mat(color, opts) : color);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  if (rot) m.rotation.set(...rot);
  parent.add(m);
  return m;
}
function sign(text, color = '#9dffd2', w = 2, h = 0.5) {
  const c = document.createElement('canvas');
  c.width = 128; c.height = Math.round(128 * h / w);
  const g = c.getContext('2d');
  g.fillStyle = '#07110e'; g.fillRect(0, 0, 128, c.height);
  g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `bold ${Math.min(c.height * 0.75, 190 / text.length) | 0}px monospace`;
  g.fillText(text, 64, c.height / 2 + 1);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = THREE.NearestFilter;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map }));
}

// ---------------------------------------------------------------- models
function astronaut(color) {
  const g = new THREE.Group(), suit = SUIT_COLORS[color], limb = {};
  part(g, 'box', suit, [0, 1.05, 0], [0.56, 0.66, 0.34]);
  part(g, 'box', '#3a3d40', [0, 0.76, 0], [0.58, 0.1, 0.36]);
  part(g, 'box', '#d8d5ca', [0, 1.1, 0.27], [0.46, 0.6, 0.24]);
  part(g, 'cyl', '#8d9599', [0.13, 1.1, 0.42], [0.16, 0.5, 0.16]);
  part(g, 'cyl', '#8d9599', [-0.13, 1.1, 0.42], [0.16, 0.5, 0.16]);
  const head = limb.head = new THREE.Group();
  head.position.y = 1.58;
  part(head, 'ball', '#e4e1d6', [0, 0, 0], [0.5, 0.5, 0.5]);
  part(head, 'ball', '#16323a', [0, 0.01, -0.09], [0.4, 0.33, 0.4]);
  part(head, 'box', '#fff3c4', [0.24, 0.12, -0.1], [0.07, 0.07, 0.12], { glow: true });
  g.add(head);
  for (const s of [-1, 1]) {
    const arm = new THREE.Group(), leg = new THREE.Group();
    arm.position.set(s * 0.37, 1.32, 0);
    part(arm, 'box', suit, [0, -0.26, 0], [0.17, 0.56, 0.2]);
    part(arm, 'box', '#3a3d40', [0, -0.58, 0], [0.18, 0.14, 0.2]);
    leg.position.set(s * 0.15, 0.74, 0);
    part(leg, 'box', suit, [0, -0.3, 0], [0.22, 0.6, 0.25]);
    part(leg, 'box', '#3a3d40', [0, -0.65, -0.04], [0.24, 0.17, 0.36]);
    g.add(arm, leg);
    limb[`arm${s}`] = arm;
    limb[`leg${s}`] = leg;
  }
  g.userData.limb = limb;
  return g;
}

function itemModel(item) {
  const g = new THREE.Group(), d = itemDef(item.kind), c = d.color;
  switch (d.shape) {
    case 'box': part(g, 'box', c, [0, 0.17, 0], [0.46, 0.34, 0.34], { tex: 'metal' }); part(g, 'box', item.kind === 'medkit' ? '#c33' : '#33373a', [0, 0.17, 0], [0.12, 0.36, 0.36]); break;
    case 'gear': part(g, 'torus', c, [0, 0.12, 0], [0.8, 0.8, 1], { tex: 'metal' }, [Math.PI / 2, 0, 0]); for (let i = 0; i < 4; i++) part(g, 'box', c, [0, 0.12, 0], [0.94, 0.14, 0.12], {}, [0, i * Math.PI / 4, 0]); break;
    case 'can': part(g, 'cyl', c, [0, 0.25, 0], [0.26, 0.5, 0.26], { tex: 'metal' }); part(g, 'cyl', '#2e3133', [0, 0.52, 0], [0.12, 0.08, 0.12]); break;
    case 'slab': part(g, 'box', c, [0, 0.04, 0], [0.5, 0.05, 0.36]); part(g, 'box', '#2d3830', [0.1, 0.08, 0], [0.13, 0.05, 0.13]); part(g, 'box', '#c2a64a', [-0.12, 0.08, 0.06], [0.08, 0.04, 0.16]); break;
    case 'ball': part(g, 'ball', c, [0, 0.22, 0], [0.42, item.kind === 'egg' ? 0.56 : 0.42, 0.42]); part(g, 'ball', '#1d2226', [0, 0.22, -0.07], [0.32, 0.26, 0.32]); break;
    case 'arm': part(g, 'box', c, [-0.2, 0.09, 0], [0.45, 0.15, 0.15], { tex: 'metal' }); part(g, 'ball', '#444', [0.05, 0.1, 0], [0.22, 0.22, 0.22]); part(g, 'box', c, [0.25, 0.09, 0.08], [0.4, 0.12, 0.12], {}, [0, -0.4, 0]); break;
    case 'duck': part(g, 'ball', c, [0, 0.13, 0], [0.32, 0.24, 0.4]); part(g, 'ball', c, [0, 0.31, -0.1], [0.2, 0.2, 0.2]); part(g, 'box', '#e06a1c', [0, 0.3, -0.22], [0.1, 0.04, 0.1]); break;
    case 'idol': part(g, 'box', c, [0, 0.05, 0], [0.28, 0.1, 0.28]); part(g, 'cone', c, [0, 0.28, 0], [0.26, 0.4, 0.26]); part(g, 'ball', c, [0, 0.48, 0], [0.2, 0.22, 0.2]); break;
    case 'torch': part(g, 'cyl', c, [0, 0.07, 0], [0.12, 0.34, 0.12], {}, [Math.PI / 2, 0, 0]); part(g, 'cyl', '#fff6cf', [0, 0.07, -0.19], [0.17, 0.06, 0.17], { glow: true }, [Math.PI / 2, 0, 0]); break;
    case 'shovel': part(g, 'cyl', '#7a5a38', [0, 0.06, 0.1], [0.06, 0.9, 0.06], {}, [Math.PI / 2, 0, 0]); part(g, 'box', c, [0, 0.06, -0.48], [0.26, 0.04, 0.34], { tex: 'metal' }); break;
    default: { const a = astronaut(item.color || 0); a.rotation.x = Math.PI / 2; a.position.set(0, 0.2, -0.9); g.add(a); }
  }
  return g;
}

function monsterModel(type) {
  const g = new THREE.Group(), u = g.userData;
  u.legs = [];
  const leg = (color, x, y, z, w, h) => {
    const p = new THREE.Group();
    p.position.set(x, y, z);
    part(p, 'box', color, [0, -h / 2, 0], [w, h, w]);
    g.add(p);
    u.legs.push(p);
    return p;
  };
  if (type === 'lurker') {
    part(g, 'box', '#14131a', [0, 1.6, 0], [0.5, 1, 0.3]);
    part(g, 'ball', '#0d0c11', [0, 2.32, -0.08], [0.42, 0.6, 0.42]);
    for (const s of [-1, 1]) {
      part(g, 'ball', '#ffffff', [s * 0.09, 2.36, -0.27], [0.08, 0.08, 0.05], { glow: true });
      leg('#14131a', s * 0.16, 1.15, 0, 0.13, 1.15);
      const a = leg('#14131a', s * 0.36, 2.02, 0, 0.1, 1.6);
      a.rotation.z = s * 0.12;
    }
  } else if (type === 'husk') {
    part(g, 'box', '#8b8a78', [0, 1.25, 0], [0.95, 1, 0.7]);
    part(g, 'ball', '#a39d86', [0, 1.1, -0.2], [0.95, 0.85, 0.8]);
    part(g, 'ball', '#77756a', [0, 2, -0.05], [0.62, 0.62, 0.62]);
    part(g, 'ball', '#1a0a0a', [0, 1.97, -0.2], [0.46, 0.4, 0.42]);
    for (const s of [-1, 1]) {
      leg('#6d6b5d', s * 0.26, 0.8, 0, 0.32, 0.8);
      const a = leg('#8b8a78', s * 0.62, 1.68, -0.1, 0.25, 1);
      a.rotation.x = 0.9;
      part(a, 'box', '#5e1d18', [0, -1, 0], [0.3, 0.2, 0.3]);
    }
  } else if (type === 'statue') {
    const c = '#b9b6ab';
    part(g, 'cone', c, [0, 0.55, 0], [1, 1.1, 1]);
    part(g, 'box', c, [0, 1.32, 0], [0.52, 0.75, 0.32]);
    part(g, 'ball', c, [0, 1.98, 0], [0.4, 0.5, 0.42]);
    for (const s of [-1, 1]) {
      part(g, 'box', c, [s * 0.32, 1.62, -0.33], [0.13, 0.13, 0.75], {}, [0.35, s * 0.15, 0]);
      for (let i = -1; i < 2; i++) part(g, 'cone', c, [s * 0.38 + i * 0.05, 1.79, -0.78], [0.04, 0.26, 0.04], {}, [-1.4, 0, 0]);
      part(g, 'box', '#120808', [s * 0.09, 2.02, -0.19], [0.09, 0.06, 0.05]);
    }
    part(g, 'box', '#120808', [0, 1.86, -0.18], [0.18, 0.09, 0.05]);
  } else if (type === 'skitter') {
    part(g, 'ball', '#3c1a1a', [0, 0.42, 0.1], [0.75, 0.42, 1]);
    part(g, 'ball', '#5b2620', [0, 0.42, -0.5], [0.42, 0.36, 0.42]);
    for (const s of [-1, 1]) {
      part(g, 'ball', '#ff3b22', [s * 0.1, 0.5, -0.68], [0.09, 0.09, 0.06], { glow: true });
      for (let i = -1; i < 2; i++) leg('#2a1010', s * 0.32, 0.45, i * 0.32, 0.07, 0.75).rotation.z = s * 0.85;
    }
  } else {
    u.mound = part(g, 'rock', '#4a3224', [0, 0, 0], [1.7, 0.7, 1.7]);
    const jaw = u.jaw = new THREE.Group();
    part(jaw, 'cyl', '#5a2f2a', [0, 1, 0], [2.6, 4.6, 2.6]);
    part(jaw, 'cyl', '#1a0504', [0, 3.35, 0], [2.1, 0.15, 2.1]);
    for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; part(jaw, 'cone', '#e8dfc4', [Math.cos(a) * 1.15, 3.7, Math.sin(a) * 1.15], [0.36, 1.1, 0.36], {}, [Math.sin(a) * -0.4, 0, Math.cos(a) * 0.4]); }
    g.add(jaw);
  }
  return g;
}

// ---------------------------------------------------------------- ship
function buildShip() {
  const g = new THREE.Group(), hull = { tex: 'metal' }, y0 = SHIP.floor, h = SHIP.height;
  const wall = (x, y, z, sx, sy, sz, c = '#8b979b') => part(g, 'box', c, [x, y, z], [sx, sy, sz], hull);
  wall(0, y0 - 0.15, 0, 8.6, 0.3, 12.6, '#5d6568');
  wall(0, y0 + h + 0.15, 0, 8.6, 0.3, 12.6, '#6f7a7e');
  wall(-4.15, y0 + h / 2, 0, 0.3, h, 12.6);
  wall(4.15, y0 + h / 2, 0, 0.3, h, 12.6);
  wall(0, y0 + 0.5, -6.15, 8, 1, 0.3);            // below the window
  wall(0, y0 + h - 0.3, -6.15, 8, 0.6, 0.3);      // above it
  for (const x of [-3.6, 0, 3.6]) wall(x, y0 + h / 2, -6.15, x ? 0.8 : 0.18, h, 0.3);
  const side = 4.3 - SHIP.doorHalf;
  for (const s of [-1, 1]) wall(s * (SHIP.doorHalf + side / 2), y0 + h / 2, 6.15, side, h, 0.3);
  wall(0, y0 + h - 0.25, 6.15, SHIP.doorHalf * 2, 0.5, 0.3);
  for (const s of [-1, 1]) {
    wall(s * 4.9, 1.6, 2, 1.3, 1.8, 6, '#c26a2c');  // engine pods
    part(g, 'cyl', '#2c3033', [s * 4.9, 1.6, 5.4], [1.3, 1, 1.3], {}, [Math.PI / 2, 0, 0]);
    for (const z of [-4.5, 4]) part(g, 'cyl', '#4b5255', [s * 3.6, 0.4, z], [0.3, 1, 0.3]);
    part(g, 'box', '#2f3a3f', [s * 3.45, y0 + 0.5, -4.2], [1.1, 1, 1.2], hull);
    part(g, 'box', '#59d6c4', [s * 3.95, y0 + 2.5, 1], [0.06, 0.08, 6], { glow: true });
    part(g, 'box', '#39454a', [s * 3.8, y0 + 0.9, 3.4], [0.36, 0.06, 3.4]);
  }
  part(g, 'box', '#d5fff4', [0, y0 + h - 0.05, 0], [0.5, 0.06, 6], { glow: true });
  const ramp = part(g, 'box', '#6b7478', [0, 0.42, 8.4], [SHIP.doorHalf * 2, 0.12, 4.35], hull, [Math.atan(1 / 4.2), 0, 0]);
  const door = part(g, 'box', '#c26a2c', [0, y0 + 1.35, 6.15], [SHIP.doorHalf * 2, 2.7, 0.16], hull);
  const lever = new THREE.Group();
  lever.position.set(-3.3, y0 + 1, -4.2);
  part(lever, 'cyl', '#c9cdcf', [0, 0.25, 0], [0.07, 0.5, 0.07]);
  part(lever, 'ball', '#e23b2b', [0, 0.54, 0], [0.2, 0.2, 0.2]);
  g.add(lever);
  part(g, 'box', '#23282b', [3.6, y0 + 1.35, -4.2], [0.16, 0.7, 1], hull);
  const screen = part(g, 'plane', '#0f4d3a', [3.51, y0 + 1.36, -4.2], [0.85, 0.55, 1], { glow: true }, [0, -Math.PI / 2, 0]);
  const add = (s, x, y, z, ry) => { s.position.set(x, y, z); s.rotation.y = ry; g.add(s); };
  add(sign('LAUNCH', '#ffb35c', 1, 0.25), -3.98, y0 + 1.8, -4.2, Math.PI / 2);
  add(sign('TERMINAL', '#7dffd0', 1, 0.25), 3.98, y0 + 2, -4.2, -Math.PI / 2);
  add(sign('ASTRONAUTS', '#ffb35c', 2.6, 0.4), 0, y0 + h - 0.25, 6.31, 0);
  return { group: g, door, ramp, lever, screen };
}

// ---------------------------------------------------------------- the view
export class View {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.gl.setPixelRatio(1);
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0, 1, 100);
    this.scene.background = new THREE.Color();
    this.cam = new THREE.PerspectiveCamera(72, 1, 0.05, 420);
    this.cam.rotation.order = 'YXZ';
    this.scene.add(this.cam);
    this.outside = new THREE.Group();
    this.interior = new THREE.Group();
    this.terrain = new THREE.Group();
    this.scene.add(this.outside, this.interior);
    this.ship = buildShip();
    this.outside.add(this.ship.group, this.terrain);

    this.hemi = new THREE.HemisphereLight('#ffffff', '#333333', 1);
    this.sun = new THREE.DirectionalLight('#ffffff', 1);
    this.sun.position.set(40, 60, -45);
    this.shipLight = new THREE.PointLight('#bff5ea', 14, 13, 1.6);
    this.shipLight.position.set(0, 3.4, 0);
    this.lamps = Array.from({ length: 5 }, () => new THREE.PointLight('#ffd9a0', 0, 15, 1.5));
    this.flash = this.#beam();
    this.flash.position.set(0.2, -0.15, 0);
    this.flash.target.position.set(0, -0.05, -5);
    this.cam.add(this.flash, this.flash.target);
    this.beams = [0, 1].map(() => this.#beam());
    this.scene.add(this.hemi, this.sun, this.shipLight, ...this.lamps, ...this.beams, ...this.beams.map((b) => b.target));
    this.lampSpots = [];

    const r = rng(5), stars = new Float32Array(900 * 3);
    for (let i = 0; i < 900; i++) new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).setLength(390).toArray(stars, i * 3);
    this.stars = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(stars, 3)),
      new THREE.PointsMaterial({ color: '#dfe8ff', size: 1.6, sizeAttenuation: false, fog: false, transparent: true }));
    this.globe = new THREE.Mesh(new THREE.IcosahedronGeometry(70, 4), new THREE.MeshLambertMaterial({ map: TEX.rust, fog: false, flatShading: true }));
    this.globe.position.set(35, -22, -170);
    const flakes = new Float32Array(1400 * 3).map(() => (r() - 0.5) * 40);
    this.snow = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(flakes, 3)),
      new THREE.PointsMaterial({ color: '#ffffff', size: 0.07, transparent: true, opacity: 0.8 }));
    this.snow.frustumCulled = this.stars.frustumCulled = false;
    this.bolt = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#f1e6ff', fog: false }));
    this.bolt.frustumCulled = false;
    this.charge = part(new THREE.Group(), 'cyl', '#b98cff', [0, 0, 0], [6, 0.1, 6], { glow: true, transparent: true, opacity: 0.35 });
    this.charge.visible = false;
    this.scene.add(this.stars, this.globe, this.snow, this.bolt, this.charge);
    this.boltTime = 0;

    this.ents = new Map();
    this.hand = new THREE.Group();
    this.hand.position.set(0.34, -0.36, -0.62);
    this.cam.add(this.hand);
    this.swing = 0;
    this.shake = 0;
    this.#post();
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  #beam() { return new THREE.SpotLight('#fff1d0', 0, 34, 0.5, 0.55, 1.1); }

  #post() {
    this.target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter });
    this.postMat = new THREE.ShaderMaterial({
      uniforms: { map: { value: this.target.texture }, time: { value: 0 }, hurt: { value: 0 }, size: { value: new THREE.Vector2() } },
      vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }',
      fragmentShader: `
        varying vec2 v; uniform sampler2D map; uniform float time, hurt; uniform vec2 size;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
        float bayer2(vec2 a){ a=floor(a); return fract(a.x/2.+a.y*a.y*.75); }
        float bayer4(vec2 a){ return bayer2(.5*a)*.25+bayer2(a); }
        void main(){
          vec3 c = texture2D(map, v).rgb;
          c = c*(2.51*c+.03)/(c*(2.43*c+.59)+.14);
          c = pow(clamp(c,0.,1.), vec3(1./2.2));
          float g = dot(c, vec3(.3,.59,.11));
          c = mix(vec3(g), c, .88);
          vec2 px = floor(v*size);
          c += (hash(px+fract(time)*91.)-.5)*.055;
          c = floor(c*26.+bayer4(px))/26.;
          float d = length((v-.5)*vec2(1.15,1.));
          c *= 1.-smoothstep(.35,.95,d)*.75;
          c = mix(c, vec3(.55,.02,.02), hurt*smoothstep(.15,.75,d));
          gl_FragColor = vec4(c,1.);
        }`,
      depthTest: false, depthWrite: false,
    });
    this.postScene = new THREE.Scene();
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.postMat);
    quad.frustumCulled = false;
    this.postScene.add(quad);
    this.postCam = new THREE.Camera();
  }

  resize() {
    const aspect = innerWidth / Math.max(1, innerHeight), w = Math.round(LINES * aspect);
    this.cam.fov = aspect < 1 ? 92 : 72; // upright phones need a taller view to see anything at the sides
    this.gl.setSize(w, LINES, false);
    this.target.setSize(w, LINES);
    this.postMat.uniforms.size.value.set(w, LINES);
    this.cam.aspect = aspect;
    this.cam.updateProjectionMatrix();
  }

  #clear(group) {
    group.traverse((o) => {
      if (o.geometry && !SHARED.has(o.geometry)) o.geometry.dispose();
      if (o.isInstancedMesh) o.dispose();
      if (o.material?.map && ![...Object.values(TEX)].includes(o.material.map)) { o.material.map.dispose(); o.material.dispose(); }
    });
    group.clear();
  }

  #instances(group, geo, material, list) {
    if (!list.length) return;
    const mesh = new THREE.InstancedMesh(geo, material, list.length), o = new THREE.Object3D();
    list.forEach(({ p, r = [0, 0, 0], s = [1, 1, 1] }, i) => { o.position.set(...p); o.rotation.set(...r); o.scale.set(...s); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); });
    mesh.computeBoundingSphere();
    group.add(mesh);
  }

  setLevel(level) {
    this.level = level;
    this.#clear(this.terrain);
    this.#clear(this.interior);
    this.doors = [];
    this.lampSpots = [];
    for (const e of this.ents.values()) this.scene.remove(e.model);
    this.ents.clear();
    if (!level.planet) return;
    this.#buildSurface(level);
    if (level.fac) this.#buildFacility(level.fac);
  }

  #buildSurface(level) {
    const { planet, building: b } = level, g = this.terrain;
    const geo = new THREE.PlaneGeometry(420, 420, 140, 140).rotateX(-Math.PI / 2), pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setY(i, level.terrain(pos.getX(i), pos.getZ(i)));
    g.add(new THREE.Mesh(geo, mat(planet.ground, { tex: 'ground' })));
    this.#instances(g, GEO.rock, mat(planet.rock), level.rocks.map((k) => ({ p: [k.x, level.terrain(k.x, k.z) + k.r * 0.25, k.z], r: [k.spin, k.spin * 2, 0], s: [k.r, k.r * 0.9, k.r] })));

    part(g, 'box', '#8a8073', [b.x, b.h / 2, b.z], [b.w, b.h, b.d], { tex: 'rust' });
    part(g, 'box', '#4f4a43', [b.x, b.h + 0.2, b.z], [b.w + 0.8, 0.4, b.d + 0.8]);
    for (const [x, h] of [[-7, 7], [-4, 4.5], [6, 9]]) part(g, 'cyl', '#6c655a', [b.x + x, b.h + h / 2, b.z + 2], [1.6, h, 1.6], { tex: 'rust' });
    part(g, 'ball', '#ff3a26', [b.x + 6, b.h + 9.3, b.z + 2], [0.9, 0.9, 0.9], { glow: true, fog: false });
    const label = sign(planet.depot ? 'WE BUY SCRAP' : `SITE ${String(level.seed % 900 + 100)}`, '#ffb35c', 6, 1);
    label.position.set(b.x, 5.2, b.z - 7.02);
    label.rotation.y = Math.PI;
    g.add(label);
    if (planet.depot) {
      part(g, 'box', '#3b3f41', [b.x, 0.55, b.z - 7.5], [6, 1.1, 1], { tex: 'metal' });
      part(g, 'box', '#000000', [b.x, 2.2, b.z - 7.02], [5.4, 1.8, 0.05], { glow: true });
      for (const s of [-1, 1]) part(g, 'ball', '#ffcf66', [b.x + s * 0.4, 2.3, b.z - 7.08], [0.22, 0.12, 0.05], { glow: true });
      return;
    }
    for (const o of level.portals) {
      const z = o.oz + o.onz * 0.05;
      part(g, 'box', '#2d3133', [o.ox, 1.5, z], [3, 3, 0.2]);
      part(g, 'box', '#a8adae', [o.ox, 1.35, z + o.onz * 0.08], [2.3, 2.7, 0.12], { tex: 'metal' });
      part(g, 'box', o.id === 'main' ? '#ffcf66' : '#ff5a3c', [o.ox, 3.3, z + o.onz * 0.2], [1.6, 0.14, 0.3], { glow: true, fog: false });
    }
  }

  #buildFacility(f) {
    const g = this.interior, floors = [], ceils = [], walls = [], pipes = [], crates = [], lamps = [], r = rng(f.n * 77 + f.rooms.length);
    for (let z = 0; z < f.n; z++) for (let x = 0; x < f.n; x++) {
      const c = f.at(x, z);
      if (!c) continue;
      const mx = (x + 0.5) * CELL, mz = (z + 0.5) * CELL, s = [CELL, CELL, 1];
      floors.push({ p: [mx, 0, mz], r: [-Math.PI / 2, 0, 0], s });
      ceils.push({ p: [mx, WALL, mz], r: [Math.PI / 2, 0, 0], s });
      for (const [i, j, ry] of [[1, 0, -Math.PI / 2], [-1, 0, Math.PI / 2], [0, 1, Math.PI], [0, -1, 0]]) {
        if (f.at(x + i, z + j)) continue;
        walls.push({ p: [mx + i * 2, WALL / 2, mz + j * 2], r: [0, ry, 0], s: [CELL, WALL, 1] });
        if (r() < 0.45) pipes.push({ p: [mx + i * 1.8, WALL - 0.35, mz + j * 1.8], r: i ? [Math.PI / 2, 0, 0] : [0, 0, Math.PI / 2], s: [0.22, CELL, 0.22] });
      }
      if (f.props.has(z * f.n + x)) {
        crates.push({ p: [mx, 0.8, mz], s: [1.6, 1.6, 1.6] });
        if (r() < 0.5) crates.push({ p: [mx + 0.2, 2.05, mz - 0.1], r: [0, 0.4, 0], s: [0.9, 0.9, 0.9] });
      }
      if (c === 1 && !f.doorAt.has(z * f.n + x) && r() < 0.1) lamps.push([mx, mz]);
    }
    for (const o of f.rooms) if (o.lit) lamps.push([(o.x + o.w / 2) * CELL, (o.z + o.h / 2) * CELL]);
    this.#instances(g, GEO.plane, mat('#8c8a84', { tex: 'floor' }), floors);
    this.#instances(g, GEO.plane, mat('#5e5c58', { tex: 'floor' }), ceils);
    this.#instances(g, GEO.plane, mat('#b5b0a4', { tex: 'wall' }), walls);
    this.#instances(g, GEO.cyl, mat('#8b5a36', { tex: 'rust' }), pipes);
    this.#instances(g, GEO.box, mat('#8d7a4e', { tex: 'metal' }), crates);
    this.#instances(g, GEO.box, mat('#ffe2ae', { glow: true }), lamps.map(([x, z]) => ({ p: [x, WALL - 0.05, z], s: [1.4, 0.1, 0.4] })));
    this.lampSpots = lamps.map(([x, z]) => ({ x, z, flicker: r() < 0.3 }));
    for (const d of f.doors) {
      const m = part(g, 'box', '#7e5b3a', [d.x, WALL / 2, d.z], d.axis === 'x' ? [0.24, WALL, CELL] : [CELL, WALL, 0.24], { tex: 'metal' });
      this.doors.push(m);
    }
    for (const o of f.portals) {
      const p = new THREE.Group();
      p.position.set(o.wx, 0, o.wz);
      p.rotation.y = Math.atan2(o.nx, o.nz);
      part(p, 'box', '#2d3133', [0, 1.4, 0], [2.6, 2.8, 0.16]);
      part(p, 'box', '#c9ced0', [0, 1.3, 0.06], [2, 2.5, 0.1], { tex: 'metal' });
      const s = sign(o.id === 'main' ? 'EXIT' : 'FIRE EXIT', '#7dffa8', 1.6, 0.4);
      s.position.set(0, 3.05, 0.14);
      p.add(s);
      g.add(p);
      this.lampSpots.push({ x: o.wx + o.nx, z: o.wz + o.nz });
    }
  }

  strike(x, z) {
    this.boltTime = 0.35;
    this.charge.visible = false;
    const pts = [], y0 = this.level.ground(x, z, false);
    for (let i = 0; i <= 14; i++) pts.push(new THREE.Vector3(x + (i ? (Math.random() - 0.5) * 7 : 0), y0 + i * 6, z + (i ? (Math.random() - 0.5) * 7 : 0)));
    this.bolt.geometry.dispose();
    this.bolt.geometry = new THREE.BufferGeometry().setFromPoints(pts);
  }
  warn(x, z) { this.charge.position.set(x, this.level.ground(x, z, false) + 0.1, z); this.charge.visible = true; }

  setHeld(item) {
    if (this.heldId === (item?.id || 0)) return;
    this.heldId = item?.id || 0;
    this.hand.clear();
    if (!item) return;
    const m = itemModel(item);
    m.scale.setScalar(item.kind === 'body' ? 0.35 : 0.62);
    if (item.kind === 'shovel') m.rotation.set(0.9, 0.2, 0);
    this.hand.add(m);
  }

  #ent(key, data, make) {
    let e = this.ents.get(key);
    if (!e) {
      e = { model: make(), x: data.x, y: data.y || 0, z: data.z, yaw: data.yaw || 0, inside: data.inside, walk: 0, spd: 0 };
      this.scene.add(e.model);
      this.ents.set(key, e);
    }
    e.seen = this.frame;
    return e;
  }

  #follow(e, to, dt) {
    const px = e.x, pz = e.z, k = 1 - Math.exp(-dt * 12);
    if (e.inside !== to.inside || Math.hypot(to.x - e.x, to.z - e.z) > 8) { e.x = to.x; e.z = to.z; e.y = to.y; e.inside = to.inside; }
    e.x += (to.x - e.x) * k;
    e.y += (to.y - e.y) * k;
    e.z += (to.z - e.z) * k;
    e.yaw += Math.atan2(Math.sin(to.yaw - e.yaw), Math.cos(to.yaw - e.yaw)) * k;
    e.spd = M.lerp(e.spd, Math.hypot(e.x - px, e.z - pz) / Math.max(dt, 1e-3), 0.2);
    e.walk += e.spd * dt * 2.4;
    e.model.position.set(e.x, e.y, e.z);
    e.model.rotation.y = e.yaw;
  }

  // cam: { x, y, z, yaw, pitch, inside, light, bob, selfId }
  update(dt, now, S, cam) {
    const level = this.level, g = S.g;
    this.frame = (this.frame || 0) + 1;
    const flying = g.phase === 'landing' || g.phase === 'leaving';
    const orbit = !level.planet;
    this.shake = Math.max(flying && !cam.inside ? (g.phase === 'landing' ? 0.05 : 0.025) : 0, this.shake - dt * 0.3);
    const j = () => (Math.random() - 0.5) * this.shake;
    this.cam.position.set(cam.x + j(), cam.y + j() + Math.sin(cam.bob * 2) * 0.03, cam.z + j());
    this.cam.rotation.set(cam.pitch, cam.yaw, 0);

    this.outside.visible = !cam.inside;
    this.interior.visible = cam.inside;

    // Doors
    const open = g.phase === 'landed' || g.phase === 'leaving';
    const k = 1 - Math.exp(-dt * 8);
    this.ship.door.position.y = M.lerp(this.ship.door.position.y, SHIP.floor + (open ? 4.0 : 1.35), k);
    this.ship.door.visible = this.ship.door.position.y < SHIP.floor + 3.7;
    this.ship.ramp.visible = !orbit;
    this.ship.lever.rotation.x = M.lerp(this.ship.lever.rotation.x, orbit ? 0.6 : -0.6, k);
    level.fac?.doors.forEach((d, i) => { const m = this.doors[i]; m.position.y = M.lerp(m.position.y, d.open ? WALL * 1.46 : WALL / 2, k); });

    this.#light(dt, now, S, cam, orbit);

    // Players
    let beam = 0;
    for (const p of S.pl) {
      if (!p.alive || p.id === cam.selfId) continue;
      const e = this.#ent(`p${p.id}`, p, () => astronaut(p.color));
      this.#follow(e, p, dt);
      e.model.visible = p.inside === cam.inside;
      const { limb } = e.model.userData, s = Math.sin(e.walk * 1.3) * Math.min(1, e.spd / 3) * 0.8;
      limb['leg-1'].rotation.x = s; limb.leg1.rotation.x = -s; limb['arm-1'].rotation.x = -s;
      const held = S.items.get(p.slots[p.sel]);
      limb.arm1.rotation.x = held ? 1.2 : s;
      limb.head.rotation.x = p.pitch * 0.7;
      e.model.scale.y = M.lerp(e.model.scale.y, p.mv === 1 ? 0.75 : 1, 0.2);
      if (e.held !== (held?.id || 0)) {
        e.held = held?.id || 0;
        if (e.heldModel) limb.arm1.remove(e.heldModel);
        e.heldModel = held ? itemModel(held) : null;
        if (held) { e.heldModel.position.set(0, -0.68, 0); e.heldModel.rotation.x = -1.2; if (held.kind === 'body') e.heldModel.scale.setScalar(0.6); limb.arm1.add(e.heldModel); }
      }
      if (p.light && e.model.visible && beam < this.beams.length) {
        const b = this.beams[beam++], fx = -Math.sin(e.yaw), fz = -Math.cos(e.yaw);
        b.intensity = p.light === 2 ? 55 : 28;
        b.position.set(e.x + fx * 0.4, e.y + 1.6, e.z + fz * 0.4);
        b.target.position.set(e.x + fx * 6, e.y + 1.6 + Math.tan(p.pitch) * 6, e.z + fz * 6);
      }
    }
    while (beam < this.beams.length) this.beams[beam++].intensity = 0;

    // Monsters
    for (const m of S.mo) {
      const e = this.#ent(`m${m.id}`, m, () => monsterModel(m.type));
      this.#follow(e, { ...m, y: level.ground(m.x, m.z, m.inside) }, dt);
      e.model.visible = m.inside === cam.inside;
      const u = e.model.userData;
      u.legs.forEach((l, i) => { l.rotation.x = Math.sin(e.walk * 1.6 + i * Math.PI) * Math.min(0.7, e.spd * 0.25) + (m.type === 'husk' && i % 2 ? 0.9 : 0); });
      if (m.stun) e.model.rotation.z = Math.sin(now * 40) * 0.05; else e.model.rotation.z = 0;
      if (m.type === 'maw') {
        const up = m.state === 'rest' ? 0 : -5.5;
        u.jaw.position.y = M.lerp(u.jaw.position.y, up, m.state === 'rest' ? 0.3 : 0.05);
        const quake = m.state === 'windup' ? 1.5 + Math.sin(now * 50) * 0.25 : 1;
        u.mound.scale.set(1.7 * quake, 0.7 * quake, 1.7 * quake);
        if (m.state === 'windup' && Math.hypot(m.x - cam.x, m.z - cam.z) < 14 && !cam.inside) this.shake = 0.12;
      }
    }

    // Loose items
    for (const item of S.items.values()) {
      if (item.holder) continue;
      const e = this.#ent(`i${item.id}`, item, () => { const m = itemModel(item); m.rotation.y = item.id * 1.7; return m; });
      e.model.position.set(item.x, item.y, item.z);
      e.model.visible = item.inside === cam.inside;
    }
    for (const [key, e] of this.ents) if (e.seen !== this.frame) { this.scene.remove(e.model); this.ents.delete(key); }

    // Held item
    this.swing = Math.max(0, this.swing - dt * 2.6);
    this.hand.visible = cam.showHand;
    this.hand.rotation.x = -Math.sin(this.swing * Math.PI) * 1.3;
    this.hand.position.y = -0.36 + Math.sin(cam.bob) * 0.015;
  }

  #light(dt, now, S, cam, orbit) {
    const { fog, background } = this.scene, planet = this.level.planet;
    this.globe.visible = this.stars.visible = false;
    this.snow.visible = false;
    this.boltTime = Math.max(0, this.boltTime - dt);
    this.bolt.visible = this.boltTime > 0 && !cam.inside;
    if (cam.inside) this.charge.visible = false;
    this.flash.intensity = cam.light === 2 ? 60 : cam.light ? 26 : 0;
    this.flash.angle = cam.light === 2 ? 0.62 : 0.5;
    this.shipLight.intensity = cam.inside ? 0 : 14;
    this.lamps.forEach((l) => { l.intensity = 0; });

    if (cam.inside) {
      background.set('#040506');
      fog.color.copy(background);
      fog.near = 6;
      fog.far = 34;
      this.hemi.intensity = 0.55;
      this.hemi.color.set('#9fb4c0');
      this.sun.intensity = 0;
      const near = this.lampSpots.map((s) => ({ s, d: Math.hypot(s.x - cam.x, s.z - cam.z) })).sort((a, b) => a.d - b.d);
      near.slice(0, this.lamps.length).forEach(({ s }, i) => {
        this.lamps[i].position.set(s.x, WALL - 0.5, s.z);
        this.lamps[i].intensity = s.flicker && Math.sin(now * 13 + s.x) * Math.sin(now * 7.3) > 0.55 ? 2 : 24;
      });
      return;
    }
    if (orbit) {
      background.set('#020308');
      fog.color.copy(background);
      fog.near = 100;
      fog.far = 500;
      this.hemi.intensity = 0.45;
      this.hemi.color.set('#bcd6e0');
      this.sun.intensity = 1.6;
      this.sun.color.set('#ffffff');
      this.stars.visible = this.globe.visible = true;
      this.stars.material.opacity = 1;
      this.stars.position.set(0, 0, 0);
      this.globe.material.color.set(PLANETS[S.g.planet].ground).multiplyScalar(1.8);
      this.globe.rotation.y = now * 0.02;
      return;
    }
    const dark = planet.depot ? 0 : M.smoothstep(S.time, DUSK - 150, DUSK + 100);
    const dawn = planet.depot ? 1 : M.smoothstep(S.time, DAY_START - 60, DAY_START + 60);
    background.set(planet.sky).lerp(new THREE.Color(planet.night), dark).multiplyScalar(0.55 + 0.45 * dawn);
    if (this.boltTime > 0) background.lerp(new THREE.Color('#cdb8ff'), this.boltTime * 1.8);
    fog.color.copy(background);
    fog.near = planet.fog * 0.15;
    fog.far = planet.fog * (1 - dark * 0.35);
    this.hemi.color.set(planet.sky).lerp(new THREE.Color('#ffffff'), 0.5);
    this.hemi.intensity = 1.5 - dark * 1.25 + this.boltTime * 6;
    this.sun.color.set('#ffe6c4');
    this.sun.intensity = 1.7 * (1 - dark);
    this.stars.visible = planet.fog > 80;
    this.stars.material.opacity = planet === PLANETS.halcyon ? 0.9 : dark * 0.8;
    this.stars.position.copy(this.cam.position);
    if (planet.snow || planet.storm) {
      this.snow.visible = Math.abs(cam.x) > 4.2 || Math.abs(cam.z) > 6.2;
      const a = this.snow.geometry.attributes.position, wind = planet.snow ? 9 : 3, fall = planet.snow ? 5 : 22;
      for (let i = 0; i < a.count; i++) {
        let x = a.getX(i) + wind * dt, y = a.getY(i) - fall * dt;
        if (x > 20) x -= 40;
        if (y < -20) y += 40;
        a.setXY(i, x, y);
      }
      a.needsUpdate = true;
      this.snow.position.copy(this.cam.position);
    }
  }

  // Screen position (0..1) of a world point, or null when it is behind the camera.
  project(x, y, z) {
    const v = new THREE.Vector3(x, y, z).project(this.cam);
    return v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1 ? null : { x: v.x / 2 + 0.5, y: 0.5 - v.y / 2 };
  }

  render(now, hurt) {
    this.postMat.uniforms.time.value = now % 100;
    this.postMat.uniforms.hurt.value = hurt;
    this.gl.setRenderTarget(this.target);
    this.gl.render(this.scene, this.cam);
    this.gl.setRenderTarget(null);
    this.gl.render(this.postScene, this.postCam);
  }
}
