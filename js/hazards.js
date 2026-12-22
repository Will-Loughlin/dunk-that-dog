// The things that keep the dog moving. Pure simulation like physics.js (the bot uses it too).
//
// FISTS live inside ceilings. Sit under one too long and it shakes its way out of the
// block (the warning), winds up and punches straight down. A punch costs a life.
// There are none at the top, then more and more the further down you go.
//
// GHOULS wait just off the paper, one each side, always level with the dog. Hang about
// near either edge and that side's ghoul looms in, swinging up about the bottom of its
// drips, then swipes: that costs a life too, and knocks the dog back towards the middle.
//
// After either hit the dog flashes for a moment and nothing can hit him again.

export const FIST = {
  zone: 185,        // how close (sideways) the dog has to be to count as underneath
  fuseTop: 0.9,     // seconds of lingering before the punch, first fist...
  fuseBottom: 0.6,  // ...and last fist
  warnAt: 0.3,      // share of the fuse before it starts to shake out of the ceiling
  windup: 0.08,
  punch: 0.07,
  hold: 0.3,
  retract: 0.45,
  cool: 1.0,
  pushVx: 650,      // a punched dog gets shoved out from under the fist
  startDepth: 0.14, // no fists above this share of the level
  spacing: 430,     // fists on one row are at least this far apart
  wallGap: 340,     // keep fists out of the ghouls' patch by the walls
};

export const GHOUL = {
  zone: 300,        // dog centre this close to a wall counts as loitering (touching is ~107)
  fuse: 0.75,
  loomAt: 0.25,     // share of the fuse before it starts to show
  attack: 0.18,
  linger: 0.2,
  retreat: 0.7,
  cool: 0.7,
  // Poses: pivot (bottom of the drips) this far past the wall, leaning this many radians
  // outward. Leaning out 0.75 with the pivot 80 past the edge, not a scrap of it shows.
  hideOff: 80,
  hideAng: 0.75,
  loomOff: 20,      // fully loomed: hands hanging over the dog's head
  loomAng: 0.0,
  hitOff: 25,
  hitAng: -0.85,    // leaning in, arms swept down through the dog
  knockAt: -0.2,    // the swipe lands as it passes this lean
  below: 230,       // pivot sits this far below the dog
  knockVx: 1050,
  knockVy: 650,
  reach: 400,       // still this close to the wall when the swipe lands = hit (move away to dodge)
};

export const HURT = 1.5; // seconds of flashing, untouchable, after a hit

const clamp01 = (v) => v < 0 ? 0 : v > 1 ? 1 : v;
const smooth = (v) => { v = clamp01(v); return v * v * (3 - 2 * v); };

// y extent of a convex polygon along the vertical line x (or null if it misses)
function span(poly, x) {
  let y0 = Infinity, y1 = -Infinity;
  const n = poly.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = poly[2 * i], ay = poly[2 * i + 1], bx = poly[2 * j], by = poly[2 * j + 1];
    if (ax === bx || (x - ax) * (x - bx) > 0) continue;
    const y = ay + (x - ax) / (bx - ax) * (by - ay);
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return y0 <= y1 ? [y0, y1] : null;
}

// Find every spot where a fist fits in a ceiling with a ledge underneath for the dog to sit
// on, then keep more of them the deeper they are. posesOf(piece) gives the polygons a
// moving piece sweeps through (so a fist can hang over a moving block's path).
export function placeFists(world, meta, posesOf) {
  const fm = meta.sprites.fist;
  if (!fm || world.level.sandbox) return [];
  const level = world.level;
  const half = fm.half, armLen = fm.tip.y - fm.armTop;
  const top = level.start.y, depthSpan = world.H - top;
  const solid = world.pieces.filter(p => !p.floor);
  const ceilings = solid.filter(p => !p.kinematic);
  const polys = new Map(solid.map(p => [p, p.kinematic ? posesOf(p) : [p.poly]]));
  const topAt = (Q, x) => {
    let best = null;
    for (const poly of polys.get(Q)) { const s = span(poly, x); if (s && (best === null || s[0] < best)) best = s[0]; }
    return best;
  };
  const runs = [];
  for (const P of ceilings) {
    let run = null;
    const x0 = Math.max(FIST.wallGap, P.bounds.x0 + half - 20), x1 = Math.min(world.W - FIST.wallGap, P.bounds.x1 - half + 20);
    for (let x = x0; x <= x1; x += 20) {
      // the whole fist has to come out of this block
      const s = span(P.poly, x), sl = span(P.poly, x - half + 20), sr = span(P.poly, x + half - 20);
      if (!s || !sl || !sr) { run = null; continue; }
      const ceil = s[1];
      let floor = Infinity, under = null;
      for (const Q of solid) {
        if (Q === P) continue;
        const t = topAt(Q, x);
        if (t !== null && t > ceil && t < floor) { floor = t; under = Q; }
      }
      const gap = floor - ceil;
      if (gap < 280 || gap > 560) { run = null; continue; }
      if (!run || run.under !== under) { run = { P, under, x0: x, x1: x, ceil, floor, sl: sl[1], sr: sr[1] }; runs.push(run); }
      else { run.x1 = x; }
    }
  }
  const avoid = [level.start, level.checkpoint].filter(Boolean);
  const fists = [];
  runs.sort((a, b) => a.ceil - b.ceil);
  // Walk down the level keeping a share of the spots that grows with depth. The share
  // carries over from spot to spot, so the fists thicken smoothly instead of in clumps.
  let budget = 0.5;
  runs.forEach((r) => {
    const x = Math.round((r.x0 + r.x1) / 2);
    const ceilP = r.P.poly;
    const s = span(ceilP, x);
    const ceil = s[1];
    const floor = topAt(r.under, x);
    const depth = (ceil - top) / depthSpan;
    if (depth < FIST.startDepth) return;
    if (avoid.some(a => Math.abs(a.x - x) < 300 && a.y > ceil && a.y < floor + 40)) return;
    if (fists.some(f => Math.abs(f.ceil - ceil) < 150 && Math.abs(f.x - x) < FIST.spacing)) return;
    budget += Math.min(1, 0.35 + (depth - FIST.startDepth) * 1.1);
    if (budget < 1) return;
    budget -= 1;
    // the slope of the ceiling's underside, for clipping the fist as it comes out
    const sl = span(ceilP, x - 60), sr = span(ceilP, x + 60);
    const slope = sl && sr ? (sr[1] - sl[1]) / 120 : 0;
    fists.push({
      x, ceil, floor, slope, depth,
      reach: Math.min(armLen - 12, floor - ceil - 6),
      fuse: FIST.fuseTop + (FIST.fuseBottom - FIST.fuseTop) * clamp01((depth - FIST.startDepth) / (1 - FIST.startDepth)),
      t: 0, state: 'idle', st: 0, ext: 0, ext0: 0, q: 0, hit: false, half,
    });
  });
  return fists;
}

export function makeGhouls(world) {
  if (world.level.sandbox) return [];
  return [-1, 1].map(side => ({
    side, t: 0, state: 'hide', st: 0, q: 0,
    off: GHOUL.hideOff, ang: GHOUL.hideAng, py: world.dog.y + GHOUL.below,
    from: 0, offFrom: 0, struck: false, cool: 0,
  }));
}

// Called by respawnDog / at the start: a moment's peace, and nothing half-armed.
export function calmHazards(world, seconds) {
  world.calm = seconds;
  for (const f of world.fists || []) { f.t = 0; f.q = 0; if (f.state === 'warn' || f.state === 'windup') { f.state = 'retract'; f.st = 0; f.ext0 = f.ext; } }
  for (const g of world.ghouls || []) {
    g.t = 0; g.q = 0;
    if (g.state === 'loom') { g.state = 'retreat'; g.st = 0; g.from = g.ang; g.offFrom = g.off; }
  }
}

function circleBox(cx, cy, r, x0, y0, x1, y1) {
  const px = cx < x0 ? x0 : cx > x1 ? x1 : cx;
  const py = cy < y0 ? y0 : cy > y1 ? y1 : cy;
  return (cx - px) * (cx - px) + (cy - py) * (cy - py) < r * r;
}

function hurt(world) {
  world.hurt = HURT;
  calmHazards(world, HURT);
}

export function stepHazards(world, dt) {
  const dog = world.dog;
  if (world.calm > 0) world.calm -= dt;
  if (world.hurt > 0) world.hurt -= dt;
  const live = dog.state === 'play' && !(world.calm > 0);
  const hittable = dog.state === 'play' && !(world.hurt > 0);
  const ev = world.events;

  // ---------------------------------------------------------- fists
  for (const f of world.fists) {
    const near = live && Math.abs(dog.x - f.x) < FIST.zone && dog.y > f.ceil && dog.y < f.floor + 40;
    switch (f.state) {
      case 'idle':
      case 'warn': {
        if (near) f.t += dt; else f.t = Math.max(0, f.t - dt * 1.6);
        f.q = clamp01((f.t / f.fuse - FIST.warnAt) / (1 - FIST.warnAt));
        const s = f.q > 0 ? 'warn' : 'idle';
        if (s === 'warn' && f.state === 'idle') ev.push({ type: 'fistWarn', x: f.x, y: f.ceil });
        f.state = s;
        const want = f.q > 0 ? 34 + 50 * f.q : 0;
        f.ext += (want - f.ext) * (1 - Math.exp(-14 * dt));
        if (f.t >= f.fuse) { f.state = 'windup'; f.st = 0; ev.push({ type: 'fistWindup', x: f.x, y: f.ceil }); }
        break;
      }
      case 'windup':
        f.st += dt;
        f.ext += (14 - f.ext) * (1 - Math.exp(-30 * dt));
        if (f.st >= FIST.windup) { f.state = 'punch'; f.st = 0; f.ext0 = f.ext; ev.push({ type: 'fistPunch', x: f.x, y: f.ceil }); }
        break;
      case 'punch': {
        f.st += dt;
        const k = Math.min(1, f.st / FIST.punch);
        f.ext = f.ext0 + (f.reach - f.ext0) * k * k;
        const x0 = f.x - f.half, x1 = f.x + f.half, bot = f.ceil + f.ext;
        let hit = null;
        if (hittable) {
          for (const c of dog.circles) {
            const cx = dog.x + c.ox, cy = dog.y + c.oy;
            if (circleBox(cx, cy, c.r, x0, f.ceil - 200, x1, bot) && (!hit || cy - c.r < hit.y)) hit = { x: Math.max(x0, Math.min(x1, cx)), y: cy - c.r };
          }
        }
        if (hit) {
          f.ext = Math.max(0, hit.y - f.ceil);
          f.state = 'hold'; f.st = 0; f.hit = true;
          // bonk him down and out from under it
          dog.vy = Math.max(dog.vy, 900);
          dog.vx = (dog.x >= f.x ? 1 : -1) * FIST.pushVx;
          ev.push({ type: 'punch', x: hit.x, y: hit.y });
          hurt(world);
        } else if (k >= 1) {
          f.state = 'hold'; f.st = 0; f.hit = false;
          ev.push({ type: 'fistSlam', x: f.x, y: f.ceil + f.ext, floor: f.ext >= f.floor - f.ceil - 40 });
        }
        break;
      }
      case 'hold':
        f.st += dt;
        if (f.st >= FIST.hold) { f.state = 'retract'; f.st = 0; f.ext0 = f.ext; }
        break;
      case 'retract':
        f.st += dt;
        f.ext = f.ext0 * (1 - smooth(f.st / FIST.retract));
        f.t = 0; f.q = 0;
        if (f.st >= FIST.retract) { f.ext = 0; f.state = 'cool'; f.st = 0; }
        break;
      case 'cool':
        f.st += dt;
        if (f.st >= FIST.cool) f.state = 'idle';
        break;
    }
  }

  // ---------------------------------------------------------- ghouls
  for (const g of world.ghouls) {
    const wallDist = g.side < 0 ? dog.x : world.W - dog.x;
    // loitering means sitting there, not dropping past
    const near = live && wallDist < GHOUL.zone && dog.grounded;
    // keep level with the dog (slower once it has committed to a swipe)
    const follow = g.state === 'attack' ? 3 : 8;
    g.py += (dog.y + GHOUL.below - g.py) * (1 - Math.exp(-follow * dt));
    switch (g.state) {
      case 'hide':
      case 'loom': {
        if (g.cool > 0) g.cool -= dt;
        else if (near) g.t += dt;
        else g.t = Math.max(0, g.t - dt * 1.5);
        g.q = smooth((g.t / GHOUL.fuse - GHOUL.loomAt) / (1 - GHOUL.loomAt));
        const s = g.q > 0 ? 'loom' : 'hide';
        if (s === 'loom' && g.state === 'hide') ev.push({ type: 'ghoulLoom', side: g.side, y: dog.y });
        g.state = s;
        const e = 1 - (1 - g.q) * (1 - g.q); // shows itself early, then creeps
        const wob = Math.sin(world.t * 7.3 + g.side) * 0.05 * g.q;
        g.off = GHOUL.hideOff + (GHOUL.loomOff - GHOUL.hideOff) * e;
        g.ang = GHOUL.hideAng + (GHOUL.loomAng - GHOUL.hideAng) * e + wob;
        if (g.t >= GHOUL.fuse) {
          g.state = 'attack'; g.st = 0; g.from = g.ang; g.offFrom = g.off; g.struck = false;
          ev.push({ type: 'ghoulSwipe', side: g.side, y: dog.y });
        }
        break;
      }
      case 'attack': {
        g.st += dt;
        const k = Math.min(1, g.st / GHOUL.attack);
        const e = k * k * (3 - 2 * k);
        g.ang = g.from + (GHOUL.hitAng - g.from) * e;
        g.off = g.offFrom + (GHOUL.hitOff - g.offFrom) * e;
        if (!g.struck && g.ang <= GHOUL.knockAt) {
          g.struck = true;
          const dy = dog.y - (g.py - GHOUL.below);
          if (hittable && wallDist < GHOUL.reach && Math.abs(dy) < 320) {
            dog.vx = -g.side * GHOUL.knockVx;
            dog.vy = Math.min(dog.vy, -GHOUL.knockVy);
            dog.grounded = false;
            ev.push({ type: 'knock', side: g.side, x: dog.x + g.side * 90, y: dog.y - 70 });
            hurt(world);
          }
        }
        if (g.st >= GHOUL.attack + GHOUL.linger) { g.state = 'retreat'; g.st = 0; g.from = g.ang; g.offFrom = g.off; }
        break;
      }
      case 'retreat': {
        g.st += dt;
        const k = Math.min(1, g.st / GHOUL.retreat);
        g.ang = g.from + (GHOUL.hideAng - g.from) * smooth(k);
        g.off = g.offFrom + (GHOUL.hideOff - g.offFrom) * smooth(k);
        g.t = 0; g.q = 0;
        if (k >= 1) { g.state = 'hide'; g.cool = GHOUL.cool; }
        break;
      }
    }
  }
}
