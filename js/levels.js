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

// One long level, easy at the top and harder the further down you get. Each stretch
// reuses an obstacle from the old ten-level game. A miss only costs you the last ledge:
// you go back to the checkpoint, not the top.
export const LEVEL_DEFS = [
  {
    name: 'All The Way Down', par: 70,
    hint: 'Hold the left or right side of the screen to slide. You have three lives: a fist, a ghoul, a hopper or missing the pot each cost one.',
    H: 17930, floor: 1,
    seed: 23,
    start: [480, 670],                                  // clear of the ghouls by the walls
    checkpoint: { x: 320, top: 16380, armY: 16020 },
    wizard: { pattern: 'erratic', speed: 380, min: 280, max: 1320, pause: 0.1 },
    sections: [
      { y: 2910, name: 'Mind the gaps!' },
      { y: 5150, name: 'Slippery!' },
      { y: 7470, name: 'All aboard!' },
      { y: 9850, name: 'Seesaws!' },
      { y: 11820, name: 'The chute!' },
      { y: 15740, name: 'Final dunk!' },
    ],
    pieces: [
      // warm up: left, right, left
      ['A', -30, 670],
      ['E', 720, 1230],
      ['D', -40, 1790], ['C', 420, 1796],
      ['A', 640, 2350],
      // gaps to drop through
      ['A', -400, 2910], ['E', 1010, 2916],
      ['D', 330, 3470], ['C', 800, 3476],
      ['C', -60, 4030], ['D', 380, 4036], ['B', 1185, 4030],
      ['A', 700, 4590],
      // slopes
      ['B', -60, 5150], ['E', 400, 5160, { r: 14, at: 'tl' }],
      ['C', 1180, 5930], ['E', 1190, 5940, { r: -14, at: 'tr' }],
      ['B', -40, 6720], ['E', 380, 6730, { r: 10, at: 'tl' }],
      // moving blocks
      ['E', 720, 7470],
      ['D', 548, 8030, { move: { dx: 300, period: 5 } }],
      ['D', 548, 8590, { move: { dx: 300, period: 5, phase: 0.5 } }],
      ['C', -60, 9210], ['B', 1185, 9210],
      // seesaws
      ['E', 340, 9850, { swing: { amp: 12, period: 3.6 } }],
      ['C', -60, 10520], ['B', 1185, 10520],
      ['E', 340, 11160, { swing: { amp: 10, period: 2.8, phase: 0.25 } }],
      // the chute: one hole per row
      ['A', -2, 11820], ['B', 1400, 11824],
      ['B', -65, 12380], ['E', 700, 12384],
      ['A', -102, 12940], ['B', 1300, 12944],
      ['C', -177, 13500], ['A', 600, 13504],
      ['E', -19, 14060], ['D', 1200, 14064],
      ['B', -265, 14620], ['A', 500, 14624],
      ['A', -452, 15180], ['A', 950, 15184],
      // the final dunk: a ledge each side, a moving block, and a shifty wizard
      ['E', 340, 15740],
      ['C', -60, 16380], ['B', 1185, 16380],
      ['D', 548, 16950, { move: { dx: 300, period: 4 } }],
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
  const cp = def.checkpoint;
  return {
    index, name: def.name, hint: def.hint, H: def.H + TOP, seed: def.seed,
    start: { x: def.start[0], y: def.start[1] + TOP - DOG_R - 1 },
    checkpoint: cp && { x: cp.x, y: cp.top + TOP - DOG_R - 1, armY: cp.armY + TOP },
    sections: (def.sections || []).map(s => ({ y: s.y + TOP, name: s.name })),
    wizard: def.wizard, pieces, title: true, titleY: TOP + 18, par: def.par,
  };
}

export const LEVELS = LEVEL_DEFS.map(buildLevel);

// The title screen: just the title on bare paper (bare: nothing else is drawn or run there).
export const MENU_LEVEL = { ...buildLevel({
  name: 'menu', H: 2300, floor: 0, start: [1350, 2300],
  wizard: { pattern: 'still', start: 800 },
  pieces: [],
}, -1), sandbox: true, bare: true };

export { W };
