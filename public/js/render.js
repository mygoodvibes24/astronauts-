// Draws the world at low resolution, then adds dithering, grain and a vignette for the retro look.
import * as THREE from '../vendor/three.module.js';
import { CELL, DUSK, DAY_START, PLANETS, SUIT_COLORS, itemDef } from './config.js';
import { SHIP, rng } from './level.js';
import { buildShip } from './ship.js';
import { TOUCH } from './touch.js';

const LINES = TOUCH ? 320 : 400; // vertical resolution of the 3D view
const WALL = 3.6;
const { MathUtils: M } = THREE;

export function texture(size, paint, repeat) {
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
export function mat(color, opts = {}) {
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
export function part(parent, geo, color, [x, y, z], [sx, sy, sz], opts, rot) {
  const m = new THREE.Mesh(GEO[geo], typeof color === 'string' ? mat(color, opts) : color);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  if (rot) m.rotation.set(...rot);
  parent.add(m);
  return m;
}
export function sign(text, color = '#9dffd2', w = 2, h = 0.5) {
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
// A bulky white exploration suit. The crew colour shows on the arm bands, patch and helmet stripe.
export function astronaut(color) {
  const g = new THREE.Group(), accent = SUIT_COLORS[color], limb = {};
  const WHITE = '#d3d1c8', SHADE = '#a5a59f', DARK = '#33383c', METAL = '#7d868b';
  const box = (to, c, p, s, r) => part(to, 'box', c, p, s, {}, r);

  // Torso
  box(g, WHITE, [0, 1.17, 0], [0.54, 0.46, 0.34]);
  box(g, WHITE, [0, 0.9, 0], [0.46, 0.2, 0.31]);
  box(g, SHADE, [0, 0.995, 0], [0.5, 0.05, 0.335]);
  box(g, DARK, [0, 0.79, 0], [0.49, 0.08, 0.34]);
  box(g, METAL, [0, 0.79, -0.18], [0.12, 0.07, 0.03]);
  // Chest control unit, straps and patch
  box(g, SHADE, [0, 1.12, -0.2], [0.28, 0.19, 0.1]);
  box(g, DARK, [0, 1.15, -0.255], [0.2, 0.07, 0.02]);
  part(g, 'box', '#5ff0dc', [-0.05, 1.15, -0.268], [0.07, 0.035, 0.01], { glow: true });
  part(g, 'box', '#ff5a3c', [0.06, 1.15, -0.268], [0.03, 0.035, 0.01], { glow: true });
  for (const x of [-0.07, 0, 0.07]) box(g, METAL, [x, 1.075, -0.26], [0.035, 0.035, 0.03]);
  for (const s of [-1, 1]) box(g, DARK, [s * 0.18, 1.22, -0.005], [0.06, 0.38, 0.36]);
  box(g, accent, [-0.2, 1.33, -0.18], [0.1, 0.07, 0.02]);
  // Life-support pack
  box(g, WHITE, [0, 1.16, 0.3], [0.48, 0.6, 0.24]);
  box(g, SHADE, [0, 1.49, 0.29], [0.4, 0.08, 0.2]);
  box(g, SHADE, [0, 0.89, 0.31], [0.38, 0.08, 0.2]);
  for (const s of [-1, 1]) {
    part(g, 'cyl', METAL, [s * 0.13, 1.14, 0.44], [0.17, 0.42, 0.17]);
    box(g, accent, [s * 0.13, 1.27, 0.445], [0.175, 0.04, 0.175]);
  }
  part(g, 'box', '#ffcf66', [0, 1.4, 0.43], [0.1, 0.04, 0.03], { glow: true });

  // Helmet: wide clear visor with a lit face inside
  part(g, 'cyl', METAL, [0, 1.42, 0], [0.38, 0.07, 0.38]);
  const head = limb.head = new THREE.Group();
  head.position.y = 1.63;
  part(head, 'ball', WHITE, [0, 0, 0.02], [0.52, 0.5, 0.52]);
  box(head, SHADE, [0, 0.02, -0.17], [0.42, 0.34, 0.12]);
  box(head, '#10181c', [0, 0.02, -0.215], [0.36, 0.28, 0.06]);
  box(head, '#b98463', [0, 0.0, -0.235], [0.17, 0.2, 0.04]);
  box(head, '#3b2a20', [0, 0.105, -0.237], [0.18, 0.05, 0.045]);
  for (const s of [-1, 1]) {
    box(head, '#1b1512', [s * 0.045, 0.03, -0.258], [0.03, 0.02, 0.01]);
    part(head, 'box', '#e9fbff', [s * 0.16, 0.02, -0.25], [0.018, 0.2, 0.012], { glow: true });
    box(head, DARK, [s * 0.25, 0, 0.02], [0.05, 0.17, 0.17]);
  }
  part(head, 'box', '#9fd8e8', [0, 0.02, -0.27], [0.36, 0.28, 0.01], { transparent: true, opacity: 0.22 });
  box(head, accent, [0, 0.24, 0.03], [0.08, 0.04, 0.32]);
  part(head, 'box', '#fff3c4', [0.27, 0.13, -0.1], [0.06, 0.07, 0.12], { glow: true });
  g.add(head);

  for (const s of [-1, 1]) {
    // Arms: shoulder, elbow
    const arm = new THREE.Group(), fore = new THREE.Group();
    arm.position.set(s * 0.36, 1.32, 0);
    part(arm, 'ball', WHITE, [0, -0.01, 0], [0.26, 0.25, 0.27]);
    box(arm, WHITE, [s * 0.01, -0.16, 0], [0.18, 0.26, 0.2]);
    box(arm, accent, [s * 0.01, -0.15, 0], [0.19, 0.05, 0.21]);
    fore.position.set(s * 0.01, -0.29, 0);
    box(fore, SHADE, [0, 0, 0], [0.16, 0.06, 0.18]);
    box(fore, WHITE, [0, -0.14, 0], [0.17, 0.23, 0.19]);
    part(fore, 'cyl', METAL, [0, -0.265, 0], [0.18, 0.04, 0.18]);
    box(fore, DARK, [0, -0.35, 0], [0.13, 0.15, 0.16]);
    arm.add(fore);
    // Legs: hip, knee
    const leg = new THREE.Group(), shin = new THREE.Group();
    leg.position.set(s * 0.14, 0.78, 0);
    box(leg, WHITE, [0, -0.17, 0], [0.23, 0.34, 0.26]);
    shin.position.y = -0.37;
    box(shin, SHADE, [0, 0, -0.02], [0.21, 0.1, 0.25]);
    box(shin, WHITE, [0, -0.15, 0], [0.22, 0.24, 0.25]);
    box(shin, accent, [0, -0.1, 0], [0.225, 0.03, 0.255]);
    box(shin, DARK, [0, -0.345, -0.04], [0.24, 0.13, 0.38]);
    leg.add(shin);
    g.add(arm, leg);
    Object.assign(limb, { [`arm${s}`]: arm, [`fore${s}`]: fore, [`leg${s}`]: leg, [`shin${s}`]: shin });
  }
  g.userData.limb = limb;
  return g;
}

// stride: phase of the walk; amount: 0 standing to 1 running; pose: crouch, air, held, swing (0..1), pitch
function animateAstronaut(limb, stride, amount, { crouch, air, held, swing, pitch }, now) {
  for (const s of [-1, 1]) {
    const w = Math.sin(stride + (s < 0 ? Math.PI : 0)), lift = Math.max(0, Math.cos(stride + (s < 0 ? Math.PI : 0)));
    limb[`leg${s}`].rotation.x = w * 0.75 * amount + crouch * 0.95 + air * (s < 0 ? 0.7 : 0.15);
    limb[`shin${s}`].rotation.x = -lift * 1.0 * amount - crouch * 1.5 - air * 0.8;
    limb[`arm${s}`].rotation.x = -w * 0.65 * amount + 0.05 + Math.sin(now * 1.6) * 0.02;
    limb[`arm${s}`].rotation.z = s * (0.09 + air * 0.5);
    limb[`fore${s}`].rotation.x = 0.25 + amount * 0.7;
  }
  if (held) { limb.arm1.rotation.x = 0.75 + pitch * 0.4; limb.fore1.rotation.x = 0.75; }
  if (swing) { limb.arm1.rotation.x = 2.6 - Math.sin((1 - swing) * Math.PI / 2) * 2.2; limb.fore1.rotation.x = 0.3; }
  limb.head.rotation.x = pitch * 0.6;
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
    this.shipLight = new THREE.PointLight('#eef6f2', 14, 13, 1.6);
    this.shipLight.position.set(0, 3.4, 0);
    this.lamps = Array.from({ length: 5 }, () => new THREE.PointLight('#ffd9a0', 0, 15, 1.5));
    this.flash = this.#beam();
    this.scene.add(this.flash, this.flash.target);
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

  swing(id) { const e = this.ents.get(`p${id}`); if (e) e.swing = 1; }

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

  #follow(e, to, dt, k = 1 - Math.exp(-dt * 12)) {
    const px = e.x, pz = e.z;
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

  // cam: { x, y, z, yaw, pitch, inside, light, selfId, body: the astronaut being followed, close: hide them }
  update(dt, now, S, cam) {
    const level = this.level, g = S.g;
    this.frame = (this.frame || 0) + 1;
    const flying = g.phase === 'landing' || g.phase === 'leaving';
    const orbit = !level.planet;
    this.shake = Math.max(flying && !cam.inside ? (g.phase === 'landing' ? 0.05 : 0.025) : 0, this.shake - dt * 0.3);
    const j = () => (Math.random() - 0.5) * this.shake;
    this.cam.position.set(cam.x + j(), cam.y + j(), cam.z + j());
    this.cam.rotation.set(cam.pitch, cam.yaw, 0);

    this.outside.visible = !cam.inside;
    this.interior.visible = cam.inside;

    // Doors
    const open = g.phase === 'landed' || g.phase === 'leaving';
    const k = 1 - Math.exp(-dt * 8);
    this.ship.door.position.y = M.lerp(this.ship.door.position.y, SHIP.floor + (open ? 4.0 : 1.35), k);
    this.ship.door.visible = this.ship.door.position.y < SHIP.floor + 3.7;
    this.ship.ramp.visible = !orbit;
    this.ship.update(now, g);
    // Through the windows, the ground rises to meet you and falls away again.
    const aboard = !cam.inside && Math.abs(cam.x) < 4.2 && Math.abs(cam.z) < 6.2;
    const height = g.phase === 'landing' ? (S.timer / 5) ** 2 * 130 : g.phase === 'leaving' && aboard ? Math.max(0, 1 - S.timer / 2) ** 2 * 90 : 0;
    this.terrain.position.y = M.lerp(this.terrain.position.y, -height, height ? k : 1);
    this.ship.lever.rotation.x = M.lerp(this.ship.lever.rotation.x, orbit ? 0.6 : -0.6, k);
    level.fac?.doors.forEach((d, i) => { const m = this.doors[i]; m.position.y = M.lerp(m.position.y, d.open ? WALL * 1.46 : WALL / 2, k); });

    this.#light(dt, now, S, cam, orbit);

    // Players
    let beam = 0;
    for (const p of S.pl) {
      if (!p.alive) continue;
      const e = this.#ent(`p${p.id}`, p, () => astronaut(p.color)), own = p.id === cam.selfId;
      if (own) { this.#follow(e, cam.body, dt, 1); e.model.rotation.y = e.yaw = cam.body.yaw; } else this.#follow(e, p, dt);
      e.model.visible = p.inside === cam.inside && !(own && cam.close);
      const { limb } = e.model.userData, held = S.items.get(p.slots[p.sel]), crouch = p.mv === 1 || (own && cam.body.crouch);
      e.crouch = M.lerp(e.crouch || 0, crouch ? 1 : 0, k);
      e.air = M.lerp(e.air || 0, e.y > level.ground(e.x, e.z, e.inside) + 0.25 ? 1 : 0, k);
      e.swing = Math.max(0, (e.swing || 0) - dt * 2.4);
      animateAstronaut(limb, e.walk * 1.15, Math.min(1, e.spd / 5) * (1 - e.air), { crouch: e.crouch, air: e.air, held: !!held, swing: e.swing, pitch: p.pitch }, now);
      e.model.position.y -= e.crouch * 0.3;
      if (e.held !== (held?.id || 0)) {
        e.held = held?.id || 0;
        if (e.heldModel) limb.fore1.remove(e.heldModel);
        e.heldModel = held ? itemModel(held) : null;
        if (held) { e.heldModel.position.set(0, -0.42, -0.04); e.heldModel.rotation.x = held.kind === 'shovel' ? -1.25 : -1.5; e.heldModel.scale.setScalar(held.kind === 'body' ? 0.5 : 0.8); limb.fore1.add(e.heldModel); }
      }
      if (p.light && !own && e.model.visible && beam < this.beams.length) {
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
  }

  #light(dt, now, S, cam, orbit) {
    const { fog, background } = this.scene, planet = this.level.planet;
    this.globe.visible = this.stars.visible = false;
    this.snow.visible = false;
    this.boltTime = Math.max(0, this.boltTime - dt);
    this.bolt.visible = this.boltTime > 0 && !cam.inside;
    if (cam.inside) this.charge.visible = false;
    this.flash.intensity = cam.light === 2 ? 60 : cam.light ? 26 : 0;
    if (cam.body) { // the helmet lamp points where the camera is looking
      const b = cam.body, c = Math.cos(cam.pitch), d = [-Math.sin(cam.yaw) * c, Math.sin(cam.pitch), -Math.cos(cam.yaw) * c];
      this.flash.position.set(b.x + d[0] * 0.5, b.y + 1.65, b.z + d[2] * 0.5);
      this.flash.target.position.set(cam.x + d[0] * 11, cam.y + d[1] * 11, cam.z + d[2] * 11);
    }
    this.flash.angle = cam.light === 2 ? 0.62 : 0.5;
    this.shipLight.intensity = cam.inside ? 0 : 14;
    this.lamps.forEach((l) => { l.intensity = 0; l.color.set('#ffd9a0'); });
    if (!cam.inside) [['#59d6ff', 0, 2.9, -4.9, 9], ['#dcefeb', -2.6, 2.6, 4.9, 4], ['#dcefeb', 2.6, 2.6, 4.9, 4], ['#ffb45a', 0, 3.4, -1.5, 8]].forEach(([c, x, y, z, i], n) => {
      this.lamps[n].color.set(c);
      this.lamps[n].position.set(x, y, z);
      this.lamps[n].intensity = i;
    });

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
      this.globe.material.color.set(PLANETS[S.g.planet].ground).multiplyScalar(3.2);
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
