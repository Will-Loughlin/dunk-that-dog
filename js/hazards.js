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

export const PATROL = {
  startDepth: 0.12,  // none in the warm-up
  hopT: 0.34,        // seconds in the air per hop
  hopLenTop: 95,     // sideways per hop near the top...
  hopLenBottom: 130, // ...and near the bottom
  restTop: 0.42,     // pause between hops near the top...
  restBottom: 0.14,  // ...and near the bottom: busier the deeper you go
  turn: 0.55,        // a longer pause at each end of its beat, turning round halfway through
  hopH: 46,          // little hops (lower where a ceiling is close)
  wallGap: 115,      // its middle keeps this far from the paper's edge...
  edgeGap: 150,      // ...and from an open end of its ledge
  landAt: 190,       // the dog comes down about this far past the edge he slid off...
  landSpread: 70,    // ...give or take this
  clear: 20,         // and needs this much room either side of where he lands
  knockVx: 720,
  knockVy: 420,
  slack: 20,         // hit circles have to overlap this much before it counts (be kind)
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

// PATROLS hop up and down a stretch of ledge. The dog can't jump, so a patrol must never
// stand between where he lands and the way off: each one guards the spot where he drops in
// (and the far side of it), leaving the way out clear. You wait up top until it has hopped
// away, drop in behind it and go. Dawdle, or come in too fast towards it, and it gets you.
// Every flat, fixed ledge where that works is a candidate; more of them get one the deeper
// they are, and the deeper ones hop faster.
export function placePatrols(world, meta, posesOf) {
  const pm = meta.sprites.patrol;
  if (!pm || world.level.sandbox) return [];
  const level = world.level, W = world.W;
  const dogR = world.dog.circles[0].r, rc = pm.body.r;
  const top = level.start.y, depthSpan = world.H - top;
  // flat fixed ledges, joined up where two strips touch at the same height
  const surfaces = [];
  const flat = world.pieces.filter(p => !p.kinematic && !p.floor && Math.abs(p.r) < 2).sort((a, b) => a.bounds.x0 - b.bounds.x0);
  for (const p of flat) {
    const s = surfaces.find(q => Math.abs(q.y - p.bounds.y0) < 20 && p.bounds.x0 <= q.x1 + 10);
    if (s) { s.x1 = Math.max(s.x1, p.bounds.x1); s.pieces.push(p); }
    else surfaces.push({ x0: p.bounds.x0, x1: p.bounds.x1, y: p.bounds.y0, pieces: [p] });
  }
  for (const s of surfaces) {
    s.x0 = Math.max(0, s.x0); s.x1 = Math.min(W, s.x1);
    s.exitL = s.x0 > 30; s.exitR = s.x1 < W - 30;
  }
  const moving = world.pieces.filter(p => p.kinematic).map(p => {
    const b = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
    for (const poly of posesOf(p)) for (let i = 0; i < poly.length; i += 2) {
      b.x0 = Math.min(b.x0, poly[i]); b.x1 = Math.max(b.x1, poly[i]);
      b.y0 = Math.min(b.y0, poly[i + 1]); b.y1 = Math.max(b.y1, poly[i + 1]);
    }
    return b;
  });
  const movingAbove = (s) => moving.some(b => b.x1 > s.x0 && b.x0 < s.x1 && b.y1 < s.y && b.y1 > s.y - 800);
  // where he comes down on each ledge: off the open ends of the ledges he can reach in the
  // row above (a ledge below something moving counts as reachable: anything goes there)
  surfaces.sort((a, b) => a.y - b.y);
  for (const s of surfaces) {
    s.lands = []; s.feeds = [];
    s.reach = movingAbove(s) || (level.start.x > s.x0 && level.start.x < s.x1 && Math.abs(level.start.y - s.y) < 300);
    for (const a of surfaces) {
      if (!a.reach || a.y > s.y - 380 || a.y < s.y - 800) continue;
      for (const [open, e, d] of [[a.exitL, a.x0, -1], [a.exitR, a.x1, 1]]) {
        if (!open) continue;
        const L = e + d * PATROL.landAt;
        if (L < s.x0 + 40 || L > s.x1 - 40) continue;
        if (surfaces.some(q => q !== s && q !== a && q.y > a.y && q.y < s.y && L > q.x0 && L < q.x1)) continue;
        s.lands.push(L); s.feeds.push({ a, e, d });
      }
    }
    if (s.lands.length) s.reach = true;
  }
  const avoid = [level.start, level.checkpoint].filter(Boolean);
  const out = [];
  let budget = 0.5, n = 0;
  for (const s of surfaces) {
    const depth = (s.y - top) / depthSpan;
    if (depth < PATROL.startDepth || !(s.exitL || s.exitR)) continue;
    if (avoid.some(a => a.x > s.x0 - 50 && a.x < s.x1 + 50 && Math.abs(a.y - s.y) < 300)) continue;
    // anything moving just above makes where he lands anyone's guess: leave it be
    if (movingAbove(s)) continue;
    const lands = s.lands;
    if (!lands.length) continue;
    const La = Math.min(...lands) - PATROL.landSpread, Lb = Math.max(...lands) + PATROL.landSpread, Lm = (La + Lb) / 2;
    // its beat: always over the landing spot, never in the way out
    const lo = s.x0 + (s.exitL ? PATROL.edgeGap : PATROL.wallGap), hi = s.x1 - (s.exitR ? PATROL.edgeGap : PATROL.wallGap);
    // the dog can sit by an open end (where he'd wait for the next patrol down) and not be touched
    const hitR = rc + dogR - PATROL.slack;
    const room = hitR + 0.7 * dogR + 40;
    let b0 = lo, b1 = hi;
    if (s.exitR && !s.exitL) b1 = Math.min(hi, Lm + 120, s.x1 - room);
    if (s.exitL && !s.exitR) b0 = Math.max(lo, Lm - 120, s.x0 + room);
    if (b1 - b0 < 200) continue;
    // and there must be a moment when it's out of the way: at one end of its beat, clear of
    // where he lands, with the way off on the other side
    const reach = hitR + PATROL.clear;
    const windowL = s.exitR && b0 + reach <= La;   // it's off left: land, then go right
    const windowR = s.exitL && b1 - reach >= Lb;   // it's off right: land, then go left
    if (!windowL && !windowR) continue;
    // and he must have somewhere to wait for that moment up top: near the edge he drops off,
    // not under a fist and out of reach of any patrol up there
    const canWait = s.feeds.every(({ a, e, d }) => {
      for (let k = 0.6 * dogR; k <= 450; k += 10) {
        const x = e - d * k;
        if (x < a.x0 + 40 || x > a.x1 - 40) break;
        const fist = world.fists.some(f => Math.abs(f.floor - a.y) < 60 && Math.abs(x - f.x) < FIST.zone + 20);
        const patrol = out.some(q => q.ledge === a && x > q.b0 - hitR - 10 && x < q.b1 + hitR + 10);
        if (!fist && !patrol) return true;
      }
      return false;
    });
    if (!canWait) continue;
    budget += Math.min(1, 0.55 + (depth - PATROL.startDepth) * 1.2);
    if (budget < 1) continue;
    budget -= 1;
    // little hops, lower still if there's a ceiling not far above
    let ceil = -Infinity;
    for (let x = b0 - 70; x <= b1 + 70; x += 20) { // (its ears are near its middle)
      for (const q of world.pieces) {
        if (q.kinematic || q.floor || x < q.bounds.x0 || x > q.bounds.x1) continue;
        const sp = span(q.poly, x);
        if (sp && sp[1] < s.y - 10 && sp[1] > ceil) ceil = sp[1];
      }
    }
    const tall = pm.feet.y - pm.top;
    const hopH = Math.max(10, Math.min(PATROL.hopH, s.y - ceil - tall - 4));
    const dn = clamp01((depth - PATROL.startDepth) / (1 - PATROL.startDepth));
    const frac = (n * 0.618 + 0.3) % 1;
    const p = {
      b0, b1, depth, ledge: s, surface: { x0: s.x0, x1: s.x1, exitL: s.exitL, exitR: s.exitR, La, Lb },
      polys: s.pieces.map(q => q.poly),
      x: b0 + (b1 - b0) * frac, y: s.y, lift: 0, dir: n % 2 ? 1 : -1,
      hopH, hopLen: PATROL.hopLenTop + (PATROL.hopLenBottom - PATROL.hopLenTop) * dn,
      rest: PATROL.restTop + (PATROL.restBottom - PATROL.restTop) * dn,
      state: 'rest', st: (n * 0.37) % 0.4, hx0: 0, hx1: 0, flipped: false, k: 0,
    };
    p.y = patrolGround(p, p.x);
    out.push(p);
    n++;
  }
  return out;
}

// the top of its ledge at x
export function patrolGround(p, x) {
  let best = Infinity;
  for (const poly of p.polys) { const s = span(poly, x); if (s && s[0] < best) best = s[0]; }
  return best === Infinity ? p.y : best;
}

// where its round hit area is (it's drawn facing left; flipped when heading right)
export function patrolBody(p, pm) {
  const ox = (pm.body.x - pm.feet.x) * (p.dir > 0 ? -1 : 1);
  return { x: p.x + ox, y: p.y - p.lift + (pm.body.y - pm.feet.y), r: pm.body.r };
}

function startHop(p) {
  p.state = 'hop'; p.st = 0;
  p.hx0 = p.x;
  p.hx1 = Math.max(p.b0, Math.min(p.b1, p.x + p.dir * p.hopLen));
}

// Just the hopping about (the robot runs copies of this ahead to see where it'll be).
// Returns 'land' on the step it touches down.
export function stepPatrolMotion(p, dt) {
  switch (p.state) {
    case 'rest': {
      p.st += dt;
      if (p.st < p.rest) break;
      const end = p.dir > 0 ? p.b1 : p.b0;
      if (Math.abs(p.x - end) < 1) { p.state = 'turn'; p.st = 0; p.flipped = false; }
      else startHop(p);
      break;
    }
    case 'turn':
      p.st += dt;
      if (!p.flipped && p.st >= PATROL.turn * 0.5) { p.dir = -p.dir; p.flipped = true; }
      if (p.st >= PATROL.turn) startHop(p);
      break;
    case 'hop': {
      p.st += dt;
      const k = Math.min(1, p.st / PATROL.hopT);
      p.k = k;
      p.x = p.hx0 + (p.hx1 - p.hx0) * k;
      p.y = patrolGround(p, p.x);
      p.lift = p.hopH * 4 * k * (1 - k);
      if (k >= 1) { p.lift = 0; p.state = 'rest'; p.st = 0; return 'land'; }
      break;
    }
  }
  return null;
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

  // ---------------------------------------------------------- patrols
  const pm = world.meta.sprites.patrol;
  for (const p of world.patrols || []) {
    if (stepPatrolMotion(p, dt) === 'land') ev.push({ type: 'patrolLand', x: p.x, y: p.y });
    if (!hittable) continue;
    const b = patrolBody(p, pm);
    if (Math.abs(dog.y - b.y) > 500 || Math.abs(dog.x - b.x) > 500) continue;
    let touch = false;
    for (const c of dog.circles) {
      const dx = dog.x + c.ox - b.x, dy = dog.y + c.oy - b.y, rr = c.r + b.r - PATROL.slack;
      if (dx * dx + dy * dy < rr * rr) { touch = true; break; }
    }
    if (!touch) continue;
    // a nip: costs a life and bounces the dog away from it
    const away = dog.x >= b.x ? 1 : -1;
    dog.vx = away * PATROL.knockVx;
    dog.vy = Math.min(dog.vy, -PATROL.knockVy);
    dog.grounded = false;
    ev.push({ type: 'nip', x: (dog.x + b.x) / 2, y: Math.min(dog.y, b.y) - 60, dir: away });
    hurt(world);
    if (p.state !== 'hop') { p.state = 'rest'; p.st = -0.35; } // pleased with itself for a moment
  }
}
