// Game data and tuning. Everything here is shared by the simulation and the client.

// Set to true to show the co-op menu (rooms, chat and crew list).
export const COOP = false;

export const CELL = 4; // metres per facility grid cell
export const WORLD_RADIUS = 150;
export const DAY_START = 8 * 60;
export const DAY_END = 24 * 60;
export const DUSK = 18 * 60;
export const MINUTES_PER_SECOND = 1.45; // a full day lasts about 11 real minutes
export const DAYS_PER_QUOTA = 3;
export const START_QUOTA = 130;
export const START_CREDITS = 60;
export const MAX_PLAYERS = 4;
export const SLOTS = 4;

// Share of an item's value the depot pays, indexed by days left.
export const SELL_RATE = [1, 0.8, 0.6, 0.4];

export const PLANETS = {
  cinder: {
    name: 'CINDER-4', cost: 0, hazard: 'LOW', blurb: 'Rusty desert, clear skies',
    distance: 78, gravity: 12, amp: 5, rooms: 9, grid: 24, scrap: [9, 12], worth: 1,
    monsters: { skitter: 3, husk: 2, lurker: 1 }, budget: 4, outside: 1,
    ground: '#8a4a2a', rock: '#6d3a24', sky: '#c9835a', night: '#1a0d0a', fog: 95,
  },
  moss: {
    name: 'MOSSGRAVE', cost: 0, hazard: 'LOW', blurb: 'Green fog, short sight lines',
    distance: 72, gravity: 12, amp: 4, rooms: 10, grid: 24, scrap: [10, 13], worth: 1.05,
    monsters: { husk: 3, lurker: 2, skitter: 2 }, budget: 5, outside: 1,
    ground: '#3f5a34', rock: '#39463a', sky: '#7f9c72', night: '#0a130c', fog: 42,
  },
  halcyon: {
    name: 'HALCYON', cost: 100, hazard: 'MEDIUM', blurb: 'Low gravity, grey craters',
    distance: 95, gravity: 4, amp: 8, rooms: 13, grid: 28, scrap: [13, 17], worth: 1.35,
    monsters: { statue: 2, skitter: 3, lurker: 2, husk: 1 }, budget: 7, outside: 1,
    ground: '#77787d', rock: '#5c5d63', sky: '#1b1e28', night: '#05060a', fog: 140,
  },
  vesper: {
    name: 'VESPER', cost: 250, hazard: 'HIGH', blurb: 'Purple night and lightning storms',
    distance: 100, gravity: 12, amp: 6, rooms: 15, grid: 30, scrap: [16, 20], worth: 1.65,
    monsters: { statue: 2, husk: 3, lurker: 2, skitter: 3 }, budget: 9, outside: 2, storm: true,
    ground: '#4b3a63', rock: '#392c4f', sky: '#4a2f6b', night: '#0d0716', fog: 75,
  },
  kryos: {
    name: 'KRYOS', cost: 500, hazard: 'EXTREME', blurb: 'Blizzard, best scrap, most monsters',
    distance: 105, gravity: 12, amp: 6, rooms: 18, grid: 34, scrap: [20, 26], worth: 2.1,
    monsters: { statue: 3, husk: 3, lurker: 3, skitter: 3 }, budget: 13, outside: 3, snow: true,
    ground: '#b9c8d4', rock: '#7d92a3', sky: '#a9bccb', night: '#0d141c', fog: 34,
  },
  depot: {
    name: 'THE DEPOT', cost: 0, hazard: 'NONE', blurb: 'Sell scrap here',
    distance: 40, gravity: 12, amp: 1, depot: true,
    ground: '#5a5348', rock: '#4a443b', sky: '#8f8a7a', night: '#8f8a7a', fog: 90,
  },
};

export const GEAR = {
  prolight: { name: 'PRO LIGHT', price: 25, weight: 2, shape: 'torch', color: '#e8d25a', blurb: 'Carry it: brighter light, longer battery' },
  shovel: { name: 'SHOVEL', price: 30, weight: 6, shape: 'shovel', color: '#9aa3a8', blurb: 'LMB to swing' },
  flare: { name: 'STUN FLARE', price: 40, weight: 1, shape: 'can', color: '#e0503a', blurb: 'LMB: freezes nearby monsters for 5 seconds' },
  medkit: { name: 'MEDKIT', price: 35, weight: 2, shape: 'box', color: '#e9e9e4', blurb: 'LMB: restores 60 health' },
  boots: { name: 'JET BOOTS', price: 150, weight: 4, shape: 'box', color: '#3fb0a8', blurb: 'Carry them: jump much higher' },
};

// [key, name, min value, max value, weight, shape, color]
export const SCRAP = Object.fromEntries([
  ['bolts', 'BOX OF BOLTS', 12, 24, 10, 'box', '#8d8f94'],
  ['gear', 'BIG GEAR', 18, 32, 15, 'gear', '#a08050'],
  ['tank', 'COOLANT TANK', 20, 38, 18, 'can', '#4f8fae'],
  ['board', 'CIRCUIT BOARD', 16, 34, 3, 'slab', '#3f9a5a'],
  ['helmet', 'CRACKED HELMET', 14, 30, 4, 'ball', '#d8d4c8'],
  ['cell', 'POWER CELL', 30, 50, 12, 'can', '#e3c53c'],
  ['arm', 'ROBOT ARM', 28, 48, 16, 'arm', '#c9672f'],
  ['chart', 'STAR CHART', 22, 40, 1, 'slab', '#c8b98a'],
  ['duck', 'SPACE DUCK', 8, 60, 1, 'duck', '#f2cf2f'],
  ['egg', 'STRANGE EGG', 40, 70, 9, 'ball', '#8a5fb0'],
  ['idol', 'GOLDEN IDOL', 55, 90, 22, 'idol', '#f0b429'],
].map(([k, name, min, max, weight, shape, color]) => [k, { name, min, max, weight, shape, color }]));

export const BODY = { name: 'CREW MEMBER', weight: 30, shape: 'body', color: '#d3d1c8' };

export const itemDef = (kind) => GEAR[kind] || SCRAP[kind] || BODY;

export const MONSTERS = {
  lurker: { name: 'LURKER', cost: 2, hp: 4, speed: 3.6, fast: 6.2, damage: 60, reach: 1.7, doorTime: 0.8 },
  husk: { name: 'HUSK', cost: 2, hp: 10, speed: 1.5, fast: 5.6, damage: 100, reach: 1.5, doorTime: 1.6 },
  statue: { name: 'STATUE', cost: 3, hp: Infinity, speed: 7, fast: 7, damage: 100, reach: 1.4, doorTime: 2.2 },
  skitter: { name: 'SKITTER', cost: 1, hp: 2, speed: 2, fast: 4.7, damage: 15, reach: 1.4, doorTime: 2.5 },
  maw: { name: 'DUNE MAW', cost: 0, hp: Infinity, speed: 3, fast: 5.4, damage: 100, reach: 3, doorTime: 0 },
};

export const SUIT_COLORS = ['#e2782e', '#3fa7a0', '#c9b23a', '#a35bb5'];

// How far each movement style can be heard: still, crouching, walking, sprinting.
export const NOISE = [0, 2, 10, 19];
