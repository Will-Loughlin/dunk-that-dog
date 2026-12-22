// Pure simulation: no DOM. Shared by the game and the level-checking bot (tools/bot.mjs).
// World units are sprite pixels at the shared art scale. Y points down.

import { placeFists, placePatrols, makeGhouls, stepHazards, calmHazards } from './hazards.js';

export const W = 1600;

export const PHYS = {
  g: 3600,            // gravity
  tiltAccel: 2900,    // sideways push at full tilt
  airControl: 0.8,    // share of tilt push while falling
  maxVx: 1750,
  maxVy: 3300,
  drag: 0.22,         // linear air drag per second
  slide: 0.13,        // bum-on-paper friction, as a fraction of gravity
  grip: 0.2,          // when nearly stopped, he stays put unless pushed harder than this (x gravity)
  impactFriction: 0.12,
  restitution: 0.22,
  bounceMin: 520,     // impacts slower than this don't bounce
  dt: 1 / 240,
};

// ---------------------------------------------------------------- geometry

export function signedArea(p) {
  let a = 0;
  for (let i = 0, n = p.length / 2; i < n; i++) {
    const j = (i + 1) % n;
    a += p[2 * i] * p[2 * j + 1] - p[2 * j] * p[2 * i + 1];
  }
  return a / 2;
}

// Make the winding consistent so "inside" means every edge cross product >= 0.
export function normalisePoly(p) {
  if (signedArea(p) >= 0) return p;
  const out = [];
  for (let i = p.length / 2 - 1; i >= 0; i--) out.push(p[2 * i], p[2 * i + 1]);
  return out;
}

export function polyBounds(p) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < p.length; i += 2) {
    x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]);
    y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]);
  }
  return { x0, y0, x1, y1 };
}

// Circle vs convex polygon. Returns push-out normal (from polygon to circle), depth and contact point.
export function circlePoly(cx, cy, r, p) {
  const n = p.length / 2;
  let inside = true;
  let best = Infinity, bx = 0, by = 0;
  for (let i = 0; i < n; i++) {
    const ax = p[2 * i], ay = p[2 * i + 1];
    const j = (i + 1) % n;
    const ex = p[2 * j] - ax, ey = p[2 * j + 1] - ay;
    if (ex * (cy - ay) - ey * (cx - ax) < 0) inside = false;
    let t = ((cx - ax) * ex + (cy - ay) * ey) / (ex * ex + ey * ey);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = ax + ex * t, py = ay + ey * t;
    const d2 = (cx - px) * (cx - px) + (cy - py) * (cy - py);
    if (d2 < best) { best = d2; bx = px; by = py; }
  }
  const d = Math.sqrt(best);
  if (inside) {
    if (d < 1e-6) return null;
    return { nx: (bx - cx) / d, ny: (by - cy) / d, depth: r + d, px: bx, py: by };
  }
  if (d >= r) return null;
  return { nx: (cx - bx) / d, ny: (cy - by) / d, depth: r - d, px: bx, py: by };
}

function circleCircle(cx, cy, r, ox, oy, or) {
  const dx = cx - ox, dy = cy - oy;
  const d2 = dx * dx + dy * dy, rr = r + or;
  if (d2 >= rr * rr) return null;
  const d = Math.sqrt(d2) || 1e-6;
  return { nx: dx / d, ny: dy / d, depth: rr - d, px: ox + dx / d * or, py: oy + dy / d * or };
}

// ---------------------------------------------------------------- pieces

// Piece pose at time t (moving / swinging pieces are kinematic).
export function piecePose(pc, t) {
  let x = pc.x, y = pc.y, rot = pc.r * Math.PI / 180, vx = 0, vy = 0, w = 0;
  if (pc.move) {
    const m = pc.move, k = 2 * Math.PI / m.period, ph = k * t + (m.phase || 0) * 2 * Math.PI;
    x += (m.dx || 0) * Math.sin(ph); y += (m.dy || 0) * Math.sin(ph);
    vx = (m.dx || 0) * k * Math.cos(ph); vy = (m.dy || 0) * k * Math.cos(ph);
  }
  if (pc.swing) {
    const s = pc.swing, k = 2 * Math.PI / s.period, ph = k * t + (s.phase || 0) * 2 * Math.PI;
    const amp = s.amp * Math.PI / 180;
    rot += amp * Math.sin(ph); w = amp * k * Math.cos(ph);
  }
  if (pc.spin) { rot += pc.spin * Math.PI / 180 * t; w = pc.spin * Math.PI / 180; }
  return { x, y, rot, vx, vy, w };
}

// World polygon for a piece: hull (sprite px) around its pivot, flipped/rotated/placed.
export function pieceWorldPoly(pc, pose, info) {
  const c = Math.cos(pose.rot), s = Math.sin(pose.rot);
  const out = [];
  const h = info.hull;
  for (let i = 0; i < h.length; i++) {
    let lx = h[i][0] - info.pivotX, ly = h[i][1] - info.pivotY;
    if (pc.flip) lx = -lx;
    out.push(pose.x + lx * c - ly * s, pose.y + lx * s + ly * c);
  }
  return normalisePoly(out);
}

// Info about each block type derived from sprite metadata.
export function blockInfo(meta) {
  const info = {};
  for (const k of ['A', 'B', 'C', 'D', 'E']) {
    const m = meta.sprites['block' + k];
    const xs = m.hull.map(p => p[0]), ys = m.hull.map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    info[k] = { hull: m.hull, w: x1 - x0, h: y1 - y0, hx0: x0, hy0: y0, pivotX: (x0 + x1) / 2, pivotY: (y0 + y1) / 2, sprite: m };
  }
  return info;
}

// ---------------------------------------------------------------- wizard

// Seeded random kept as plain state so the wizard can be copied (the bot predicts him).
function rand(wz) {
  let a = wz.seed = (wz.seed + 0x6D2B79F5) | 0;
  let t = Math.imul(a ^ a >>> 15, 1 | a);
  t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
  return ((t ^ t >>> 14) >>> 0) / 4294967296;
}

export function stepWizard(wz, dt) {
  const cfg = wz.cfg;
  wz.t += dt;
  const prev = wz.x;
  if (cfg.pattern === 'still') {
    // nothing
  } else if (cfg.pattern === 'sine') {
    const mid = (cfg.min + cfg.max) / 2, amp = (cfg.max - cfg.min) / 2;
    wz.x = mid + amp * Math.sin(2 * Math.PI * wz.t / cfg.period + (cfg.phase || 0) * 2 * Math.PI);
  } else {
    // pingpong / erratic
    if (wz.pause > 0) {
      wz.pause -= dt;
    } else {
      if (cfg.pattern === 'erratic') {
        wz.change -= dt;
        if (wz.change <= 0) {
          wz.change = 0.7 + rand(wz) * 1.6;
          wz.mult = 0.55 + rand(wz) * 1.0;
          if (rand(wz) < 0.3) wz.dir = -wz.dir;
        }
      }
      wz.x += wz.dir * cfg.speed * wz.mult * dt;
      if (wz.x > cfg.max) { wz.x = cfg.max; wz.dir = -1; wz.pause = cfg.pause || 0; }
      if (wz.x < cfg.min) { wz.x = cfg.min; wz.dir = 1; wz.pause = cfg.pause || 0; }
    }
  }
  wz.vx = (wz.x - prev) / dt;
  wz.walk += Math.abs(wz.x - prev);
}

// ---------------------------------------------------------------- world

export function createWorld(level, meta) {
  const info = blockInfo(meta);
  const dogM = meta.sprites.dog, wzM = meta.sprites.wizard;
  const pieces = level.pieces.map((pc, i) => {
    const p = { ...pc, info: info[pc.t], id: i };
    p.kinematic = !!(pc.move || pc.swing || pc.spin);
    if (!p.kinematic) {
      p.poly = pieceWorldPoly(p, piecePose(p, 0), p.info);
      p.bounds = polyBounds(p.poly);
    }
    return p;
  });
  const circles = [
    { ox: 0, oy: 0, r: dogM.body.r },
    { ox: dogM.head.x - dogM.body.x, oy: dogM.head.y - dogM.body.y, r: dogM.head.r },
  ];
  const wcfg = { pattern: 'pingpong', speed: 300, min: 260, max: W - 260, pause: 0.4, ...level.wizard };
  const wz = {
    cfg: wcfg, x: wcfg.start ?? (wcfg.min + wcfg.max) / 2, vx: 0, t: 0, dir: wcfg.dir || 1,
    pause: 0, mult: 1, change: 0, seed: level.seed || 7, walk: 0,
  };
  for (const p of pieces) {
    if (!p.kinematic) continue;
    p.pose = piecePose(p, 0);
    p.poly = pieceWorldPoly(p, p.pose, p.info);
    p.bounds = polyBounds(p.poly);
  }
  const world = {
    level, meta, pieces, W, H: level.H, t: 0, acc: 0,
    dog: {
      x: level.start.x, y: level.start.y, vx: 0, vy: 0, circles,
      grounded: false, groundT: 0, airT: 0, facing: -1, state: 'play', stateT: 0,
      contactSpeed: 0, rel: 0, lastLandT: -1,
    },
    wz,
    rim: wzM.rim, lipR: wzM.lipR, bodyPoly: wzM.body.flat(), wzGround: wzM.ground,
    events: [],
  };
  world.cg = cauldronGeom(world);
  // fists in the ceilings, ghouls off the edges, patrols on the ledges (see hazards.js)
  const posesOf = (p) => {
    const period = p.move?.period || p.swing?.period || 4, out = [];
    for (let i = 0; i < 16; i++) out.push(pieceWorldPoly(p, piecePose(p, period * i / 16), p.info));
    return out;
  };
  world.fists = placeFists(world, meta, posesOf);
  world.ghouls = makeGhouls(world);
  world.patrols = placePatrols(world, meta, posesOf);
  world.calm = 3;
  return world;
}

// Cauldron geometry in world space for the current wizard position.
export function cauldronGeom(world) {
  const wz = world.wz, rim = world.rim;
  const left = wz.x - rim.cx, top = world.H - world.wzGround;
  const rimY = top + rim.cy;
  const body = [];
  for (let i = 0; i < world.bodyPoly.length; i += 2) body.push(left + world.bodyPoly[i], top + world.bodyPoly[i + 1]);
  return { left, top, rimY, mouthX: wz.x, a: rim.a, b: rim.b, body: normalisePoly(body) };
}

function resolve(dog, hit, ovx, ovy, ev) {
  dog.x += hit.nx * hit.depth;
  dog.y += hit.ny * hit.depth;
  const rvx = dog.vx - ovx, rvy = dog.vy - ovy;
  const vn = rvx * hit.nx + rvy * hit.ny;
  if (hit.ny < -0.45) { dog.groundNow = true; dog.groundNx = hit.nx; dog.groundNy = hit.ny; dog.groundVx = ovx; dog.groundVy = ovy; }
  if (vn >= 0) return;
  const e = -vn > PHYS.bounceMin ? PHYS.restitution : 0;
  const tx = -hit.ny, ty = hit.nx;
  const vt = rvx * tx + rvy * ty;
  const jn = -(1 + e) * vn;
  const ft = Math.min(Math.abs(vt), PHYS.impactFriction * jn) * Math.sign(vt);
  dog.vx = ovx + rvx + hit.nx * jn - tx * ft;
  dog.vy = ovy + rvy + hit.ny * jn - ty * ft;
  if (-vn > dog.impact) { dog.impact = -vn; dog.impactKind = ev; }
}

function collideDog(world, dog) {
  for (let iter = 0; iter < 2; iter++) {
    for (const c of dog.circles) {
      const cx = dog.x + c.ox, cy = dog.y + c.oy, r = c.r;
      // walls (paper edges)
      if (c.oy === 0) {
        if (cx - r < 0) resolve(dog, { nx: 1, ny: 0, depth: r - cx }, 0, 0, 'wall');
        if (cx + r > world.W) resolve(dog, { nx: -1, ny: 0, depth: cx + r - world.W }, 0, 0, 'wall');
      }
      for (const pc of world.pieces) {
        const b = pc.bounds;
        if (cx + r < b.x0 || cx - r > b.x1 || cy + r < b.y0 || cy - r > b.y1) continue;
        const hit = circlePoly(dog.x + c.ox, dog.y + c.oy, r, pc.poly);
        if (!hit) continue;
        let ovx = 0, ovy = 0;
        if (pc.kinematic) {
          const p = pc.pose;
          ovx = p.vx - p.w * (hit.py - p.y);
          ovy = p.vy + p.w * (hit.px - p.x);
        }
        resolve(dog, hit, ovx, ovy, pc.floor ? 'floor' : 'piece');
        if (pc.floor) dog.touchFloor = true;
      }
      if (dog.state !== 'dunk') {
        const g = world.cg;
        const vx = world.wz.vx;
        for (const lx of [g.mouthX - g.a, g.mouthX + g.a]) {
          const hit = circleCircle(dog.x + c.ox, dog.y + c.oy, r, lx, g.rimY, world.lipR);
          if (hit) resolve(dog, hit, vx, 0, 'lip');
        }
        const hit = circlePoly(dog.x + c.ox, dog.y + c.oy, r, g.body);
        if (hit) resolve(dog, hit, vx, 0, 'pot');
      }
    }
  }
}

function substep(world, tilt, dt) {
  const dog = world.dog;
  world.t += dt;
  dog.stateT += dt;
  stepWizard(world.wz, dt);
  world.cg = cauldronGeom(world);
  for (const pc of world.pieces) {
    if (!pc.kinematic) continue;
    pc.pose = piecePose(pc, world.t);
    pc.poly = pieceWorldPoly(pc, pc.pose, pc.info);
    pc.bounds = polyBounds(pc.poly);
  }
  stepHazards(world, dt);

  if (dog.state === 'dunk') {
    // ride along inside the pot: sink out of sight, then bob up so the head peeks out
    const g = world.cg, t = dog.stateT;
    dog.rel *= Math.exp(-6 * dt);
    const r = dog.circles[0].r;
    const sink = g.rimY + r * 1.45, peek = g.rimY + r * 0.42;
    let y;
    if (t < 0.28) y = dog.dunkY0 + (sink - dog.dunkY0) * (t / 0.28);
    else if (t < 0.9) { const k = (t - 0.28) / 0.62; y = sink + (peek - sink) * (1 - Math.pow(1 - k, 3)); }
    else y = peek + Math.sin((t - 0.9) * 5) * 6;
    dog.x = g.mouthX + dog.rel; dog.y = y; dog.vx = world.wz.vx; dog.vy = 0;
    return;
  }

  const ctl = dog.state === 'play' ? tilt : 0;
  const push = PHYS.tiltAccel * ctl * (dog.grounded ? 1 : PHYS.airControl);
  dog.vx += push * dt;
  dog.vy += PHYS.g * dt;
  const dragK = Math.exp(-PHYS.drag * dt);
  dog.vx *= dragK; dog.vy *= dragK;
  // bum friction along the surface the dog is sitting on
  if (dog.grounded) {
    const tx = -dog.groundNy, ty = dog.groundNx;
    const rvx = dog.vx - dog.groundVx, rvy = dog.vy - dog.groundVy;
    const vt = rvx * tx + rvy * ty;
    const norm = -dog.groundNy;
    const dec = PHYS.slide * PHYS.g * norm * dt;
    let nvt = Math.abs(vt) <= dec ? 0 : vt - Math.sign(vt) * dec;
    // grip: nearly stopped and only gently pushed (tilt + slope) -> sit still
    const aT = push * tx + PHYS.g * ty;
    if (Math.abs(nvt) < 30 && Math.abs(aT) < PHYS.grip * PHYS.g * norm) nvt = 0;
    dog.vx += (nvt - vt) * tx; dog.vy += (nvt - vt) * ty;
  }
  dog.vx = Math.max(-PHYS.maxVx, Math.min(PHYS.maxVx, dog.vx));
  dog.vy = Math.max(-PHYS.maxVy, Math.min(PHYS.maxVy, dog.vy));
  dog.x += dog.vx * dt;
  dog.y += dog.vy * dt;

  // into the pot?
  const g = world.cg, r = dog.circles[0].r;
  if (dog.state === 'play' && dog.vy > -80 && Math.abs(dog.x - g.mouthX) < g.a - r * 0.25 &&
      dog.y + r > g.rimY + 6 && dog.y < g.rimY + 40) {
    dog.state = 'dunk'; dog.stateT = 0; dog.rel = dog.x - g.mouthX; dog.dunkY0 = dog.y;
    world.events.push({ type: 'dunk', x: dog.x, y: g.rimY, speed: dog.vy });
    return;
  }

  dog.groundNow = false; dog.impact = 0; dog.impactKind = null; dog.touchFloor = false;
  collideDog(world, dog);
  if (dog.impact > 260) world.events.push({ type: 'hit', kind: dog.impactKind, speed: dog.impact, x: dog.x, y: dog.y + r });
  const wasGrounded = dog.grounded;
  dog.grounded = dog.groundNow;
  if (dog.grounded) { dog.groundT += dt; dog.airT = 0; } else { dog.airT += dt; dog.groundT = 0; }
  if (dog.grounded && !wasGrounded && dog.airT === 0) dog.lastLandT = world.t;
  if (Math.abs(dog.vx) > 40) dog.facing = dog.vx > 0 ? 1 : -1;
  if (dog.state === 'play' && !world.level.sandbox && (dog.touchFloor || dog.y > world.H + 400)) {
    dog.state = 'miss'; dog.stateT = 0;
    world.events.push({ type: 'miss', x: dog.x, y: dog.y });
  }
}

// Put the dog back on a ledge after a miss (or anywhere, at rest). The rest of the world
// carries on, so the wizard is wherever he has wandered to.
export function respawnDog(world, at) {
  const dog = world.dog;
  dog.x = at.x; dog.y = at.y; dog.vx = 0; dog.vy = 0;
  dog.state = 'play'; dog.stateT = 0; dog.grounded = false; dog.groundT = 0; dog.airT = 0;
  dog.rel = 0; dog.rot = 0; dog.cause = null;
  world.hurt = 0;
  calmHazards(world, 1.2);
}

// Advance by real time dt with fixed substeps. Returns events since last call.
export function stepWorld(world, tilt, dt) {
  world.events = [];
  world.acc = Math.min(world.acc + dt, 0.1);
  while (world.acc >= PHYS.dt) {
    substep(world, tilt, PHYS.dt);
    world.acc -= PHYS.dt;
  }
  return world.events;
}
