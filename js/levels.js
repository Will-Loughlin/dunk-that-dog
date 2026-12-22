// Level layouts. Pure data + a builder; shared by the game and tools/bot.mjs.
//
// A piece is [type, left, top, opts]: the block strip's frame has its top-left corner at
// (left, top) before any rotation, and rotates `r` degrees (clockwise) about its own centre.
// Block types are the five strips from the drawing (A..E); they look different but behave the same.
// Pieces may poke off the paper edges; the dog can't leave the page.
// opts: r (deg), flip, move {dx, dy, period, phase}, swing {amp, period, phase},
//       at: 'tl' | 'tr' -> (left, top) is where that corner of the ROTATED frame sits (handy for slopes).
//
// start: [x, top of the platform the dog sits on]
// wizard: pattern still | pingpong | sine | erratic; min/max = where the middle of the pot may go.

import { W } from './physics.js';

// sizes of each strip's frame (world units), used for layout maths
export const SIZE = { A: [1102, 211], B: [465, 189], C: [477, 191], D: [505, 190], E: [919, 218] };

const FLOORS = [
  [['A', -40, 0], ['E', 760, 6]],
  [['E', -60, 4], ['A', 600, 0]],
  [['D', -30, 2], ['A', 400, 0], ['C', 1180, 4]],
  [['C', -20, 0], ['E', 380, 6], ['B', 1230, 2]],
];

export const LEVEL_DEFS = [
  {
    name: 'Bum Slide', par: 11,
    hint: 'Tilt your phone to slide. Drop him in the pot!',
    H: 2300, floor: 0,
    start: [240, 670],
    wizard: { pattern: 'pingpong', speed: 150, min: 330, max: 1150, pause: 0.8, start: 600 },
    pieces: [
      ['A', -30, 670],
      ['E', 720, 1230],
    ],
  },
  {
    name: 'Zig Zag', par: 13,
    hint: 'Left, right, left... then wait for the pot',
    H: 3360, floor: 1,
    start: [220, 670],
    wizard: { pattern: 'pingpong', speed: 210, min: 300, max: 1300, pause: 0.5 },
    pieces: [
      ['A', -30, 670],
      ['E', 720, 1230],
      ['D', -40, 1790], ['C', 420, 1796],
      ['A', 640, 2350],
    ],
  },
  {
    name: 'Mind The Gap', par: 11,
    hint: 'Tilt back the other way to brake',
    H: 3380, floor: 2,
    start: [1340, 670],
    wizard: { pattern: 'sine', period: 5.2, min: 280, max: 1320 },
    pieces: [
      ['A', -400, 670], ['E', 1010, 670],
      ['D', 330, 1230], ['C', 800, 1236],
      ['C', -60, 1790], ['D', 380, 1796], ['B', 1185, 1790], ['C', 1450, 1794],
      ['E', 340, 2350],
    ],
  },
  {
    name: 'Slippery Slopes', par: 17,
    hint: 'Steep slopes are slippery. Gentle ones let you stop',
    H: 3360, floor: 3,
    start: [170, 640],
    wizard: { pattern: 'pingpong', speed: 240, min: 300, max: 1380, pause: 0.3 },
    pieces: [
      ['B', -60, 640],
      ['E', 400, 650, { r: 14, at: 'tl' }],
      ['C', 1180, 1430],
      ['E', 1190, 1440, { r: -14, at: 'tr' }],
      ['B', -40, 2230],
      ['E', 380, 2240, { r: 10, at: 'tl' }],
    ],
  },
  {
    name: 'Long Way Down', par: 17,
    hint: 'Keep an eye on the pot below',
    H: 4560, floor: 0,
    start: [220, 670],
    wizard: { pattern: 'sine', period: 4.2, min: 260, max: 1340 },
    pieces: [
      ['A', -30, 670],
      ['E', 720, 1230],
      ['D', -60, 1790], ['B', 400, 1796],
      ['C', 640, 2350], ['E', 1060, 2356],
      ['A', -200, 2910], ['D', 795, 2916],
      ['E', 1640, 3470, { r: -6, at: 'tr' }],
    ],
  },
  {
    name: 'All Aboard', par: 10,
    hint: 'Hop on the moving block, then pick your moment',
    H: 2800, floor: 1,
    start: [220, 670],
    wizard: { pattern: 'pingpong', speed: 230, min: 300, max: 1300, pause: 0.4 },
    pieces: [
      ['A', -30, 670],
      ['E', 720, 1230],
      ['D', 548, 1790, { move: { dx: 300, period: 5 } }],
    ],
  },
  {
    name: 'Seesaw', par: 13,
    hint: 'Wait for the tip, then slide',
    H: 3680, floor: 2,
    start: [800, 680],
    wizard: { pattern: 'sine', period: 3.8, min: 300, max: 1300 },
    pieces: [
      ['D', 548, 680],
      ['E', 340, 1290, { swing: { amp: 12, period: 3.6 } }],
      ['C', -60, 1960], ['B', 1185, 1960],
      ['E', 340, 2600, { swing: { amp: 10, period: 2.8, phase: 0.25 } }],
    ],
  },
  {
    name: 'Shifty Wizard', par: 11,
    hint: 'He keeps changing his mind...',
    H: 3420, floor: 3,
    seed: 11,
    start: [220, 670],
    wizard: { pattern: 'erratic', speed: 320, min: 280, max: 1320, pause: 0.2 },
    pieces: [
      ['A', -30, 670],
      ['E', 720, 1230],
      ['D', -40, 1790], ['C', 420, 1796],
      ['A', -300, 2350], ['A', 1112, 2350],
    ],
  },
  {
    name: 'The Chute', par: 19,
    hint: 'Slow down or you will skip right over the holes',
    H: 4400, floor: 0,
    start: [300, 620],
    wizard: { pattern: 'pingpong', speed: 340, min: 300, max: 1300, pause: 0.15 },
    pieces: [
      ['A', -2, 620], ['B', 1400, 624],
      ['B', -65, 1180], ['E', 700, 1184],
      ['A', -102, 1740], ['B', 1300, 1744],
      ['C', -177, 2300], ['A', 600, 2304],
      ['E', -19, 2860], ['D', 1200, 2864],
      ['A', -452, 3420], ['A', 950, 3424],
    ],
  },
  {
    name: 'The Grand Dunk', par: 14,
    hint: 'Everything at once. Good luck!',
    H: 4300, floor: 1,
    seed: 23,
    start: [170, 640],
    wizard: { pattern: 'erratic', speed: 380, min: 280, max: 1320, pause: 0.1 },
    pieces: [
      ['B', -60, 640],
      ['E', 400, 650, { r: 12, at: 'tl' }],
      ['A', -200, 1430], ['C', 1205, 1434],
      ['E', 340, 2080, { swing: { amp: 12, period: 3.2 } }],
      ['C', -60, 2750], ['B', 1185, 2750],
      ['D', 548, 3320, { move: { dx: 300, period: 4 } }],
    ],
  },
];

// Everything sits a little down the page so the title clears the buttons in the corners.
const TOP = 150;

export function buildLevel(def, index) {
  const pieces = [];
  const add = ([t, left, top0, opts = {}], extra = {}) => {
    const top = top0 + TOP;
    const [w, h] = SIZE[t];
    let x = left + w / 2, y = top + h / 2;
    if (opts.at) {
      // place a rotated piece by where its top-left ('tl') or top-right ('tr') corner ends up
      const a = (opts.r || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
      const lx = opts.at === 'tr' ? w / 2 : -w / 2, ly = -h / 2;
      x = left - (lx * c - ly * s);
      y = top - (lx * s + ly * c);
    }
    pieces.push({ t, x, y, r: opts.r || 0, flip: !!opts.flip,
      move: opts.move, swing: opts.swing, spin: opts.spin, ...extra });
  };
  def.pieces.forEach(p => add(p));
  FLOORS[def.floor % FLOORS.length].forEach(([t, left, dy]) => add([t, left, def.H + dy], { floor: true }));
  const DOG_R = 107.5;
  return {
    index, name: def.name, hint: def.hint, H: def.H + TOP, seed: def.seed,
    start: { x: def.start[0], y: def.start[1] + TOP - DOG_R - 1 },
    wizard: def.wizard, pieces, title: true, titleY: TOP + 18, par: def.par,
  };
}

export const LEVELS = LEVEL_DEFS.map(buildLevel);

// The menu screen is a little playground: the dog can slide about but can't fall.
export const MENU_LEVEL = { ...buildLevel({
  name: 'menu', H: 2300, floor: 0, start: [1350, 2300],
  wizard: { pattern: 'pingpong', speed: 150, min: 260, max: 1000, pause: 1.2, start: 400 },
  pieces: [],
}, -1), sandbox: true };

export { W };
