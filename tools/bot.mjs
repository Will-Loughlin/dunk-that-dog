// Level checker: a robot plays every level with the real physics and reports whether it
// can dunk the dog, how long it took and how many tries. Run: node tools/bot.mjs [level#] [--trials N] [--analog]
import fs from 'node:fs';
import { createWorld, stepWorld, stepWizard, respawnDog, PHYS, W, cauldronGeom } from '../js/physics.js';
import { LEVELS, SIZE } from '../js/levels.js';
import { stepPatrolMotion, patrolBody, PATROL, FIST } from '../js/hazards.js';

const meta = JSON.parse(fs.readFileSync(new URL('../assets/sprites.json', import.meta.url)));

// layout sizes must match the cut-out frames
for (const k of Object.keys(SIZE)) {
  const h = meta.sprites['block' + k].hull;
  const w = Math.max(...h.map(p => p[0])) - Math.min(...h.map(p => p[0]));
  const hh = Math.max(...h.map(p => p[1])) - Math.min(...h.map(p => p[1]));
  if (Math.abs(w - SIZE[k][0]) > 2 || Math.abs(hh - SIZE[k][1]) > 2) console.warn(`SIZE.${k} is ${SIZE[k]} but frame is ${w.toFixed(1)} x ${hh.toFixed(1)}`);
}

function pointInPoly(x, y, p) {
  const n = p.length / 2;
  for (let i = 0; i < n; i++) {
    const ax = p[2 * i], ay = p[2 * i + 1], j = (i + 1) % n;
    const ex = p[2 * j] - ax, ey = p[2 * j + 1] - ay;
    if (ex * (y - ay) - ey * (x - ax) < 0) return false;
  }
  return true;
}

function solidColumn(world, x, y0, y1, noFloor = false) {
  for (const pc of world.pieces) {
    if (noFloor && pc.floor) continue;
    const b = pc.bounds;
    if (x < b.x0 || x > b.x1 || y1 < b.y0 || y0 > b.y1) continue;
    for (let y = Math.max(y0, b.y0); y <= Math.min(y1, b.y1); y += 6) if (pointInPoly(x, y, pc.poly)) return true;
  }
  return false;
}

function predictMouth(world, T) {
  const wz = { ...world.wz };
  const dt = 1 / 120;
  for (let t = 0; t < T; t += dt) stepWizard(wz, dt);
  return wz.x;
}

// Would dropping off this edge now land him on (or right by) a patrol? Run copies of the
// patrols ahead: he gets to the edge and comes down in about T seconds, then heads off
// the ledge (the only way off, or away from the patrol).
function patrolSafe(world, edge, side, T) {
  const pm = meta.sprites.patrol, dog = world.dog, R = dog.circles[0].r;
  const landX = edge + side * PATROL.landAt;
  for (const p of world.patrols) {
    const s = p.surface;
    if (p.y < dog.y + 200 || p.y > dog.y + 900 || landX < s.x0 || landX > s.x1) continue;
    const q = { ...p };
    let out = 0;
    for (let t = 0; t < T + 1.4; t += 1 / 60) {
      stepPatrolMotion(q, 1 / 60);
      if (t < T - 0.35) continue;
      if (!out) out = !s.exitL ? 1 : !s.exitR ? -1 : (q.x < landX ? 1 : -1);
      const dx = landX + out * Math.max(0, t - T) * 450;
      const b = patrolBody(q, pm);
      if (Math.abs(dx - b.x) < b.r + R + 30) return false;
    }
  }
  return true;
}

function play(level, opts = {}) {
  const world = createWorld(level, meta);
  const r = world.dog.circles[0].r;
  const dt = 1 / 60;
  const rnd = mulberry(opts.seed || 1);
  let plan = null;
  let t = 0, lastProgressY = world.dog.y, lastProgressT = 0;
  const log = [];
  const tol = opts.tol ?? 45;
  const reaction = opts.reaction ?? 0;
  let tiltOut = 0, held = 0;
  const delayQ = [];
  let misses = 0, armed = false, knocks = 0, warns = 0, punches = 0, nips = 0, waited = 0, lives = 3, lost = 0, resets = 0;
  const stats = () => ({ misses, knocks, warns, punches, nips, waited, lost, resets });
  // like the game: three lives; fists, ghouls and missing the pot each cost one; none left = the top
  const loseLife = () => {
    lives--; lost++;
    if (lives > 0) return false;
    resets++; lives = 3; armed = false;
    for (let k = 0; k < 90; k++) stepWorld(world, 0, dt);
    t += 1.9;
    respawnDog(world, level.start);
    plan = null; lastProgressY = world.dog.y; lastProgressT = t;
    return true;
  };
  const trace = opts.trace ? { polys: world.pieces.map(pc => ({ floor: !!pc.floor, kin: pc.kinematic, poly: [...pc.poly] })), H: world.H, path: [] } : null;
  const done = (res) => { if (trace) { res.trace = trace; } return res; };
  while (t < (opts.maxT || 400)) {
    if (trace && Math.round(t * 60) % 3 === 0) trace.path.push([Math.round(world.dog.x), Math.round(world.dog.y), Math.round(world.cg.mouthX), world.dog.grounded ? 1 : 0, Math.round(t * 100) / 100]);
    const dog = world.dog;
    let target = dog.x, final = false;
    if (dog.grounded) {
      // the stretch of platform under the dog
      const yA = dog.y, yB = dog.y + r + 190;
      let L = dog.x, R = dog.x;
      while (L > 0 && solidColumn(world, L - 8, yA, yB)) L -= 8;
      while (R < W && solidColumn(world, R + 8, yA, yB)) R += 8;
      // a drop needs a gap the dog fits through (look just past the edge)
      const room = (edge, dir) => {
        let x = edge + dir * 8, n = 0;
        while (x > 0 && x < W && !solidColumn(world, x, dog.y - r * 0.5, dog.y + r + 190) && n < 60) { x += dir * 8; n++; }
        return n * 8;
      };
      const canL = L > 12 && room(L, -1) > 2 * r + 20, canR = R < W - 12 && room(R, 1) > 2 * r + 20;
      if (!plan || plan.side === 0 || plan.y < dog.y - 150 || plan.y > dog.y + 150 || (plan.side < 0 && !canL) || (plan.side > 0 && !canR)) {
        let side;
        // both ways open: the nearer, unless a patrol shares this ledge: then away from it
        const mate = world.patrols.find(p => Math.abs(p.y - (dog.y + r)) < 60 && p.x > L - 100 && p.x < R + 100);
        if (canL && canR) side = mate ? (mate.x < dog.x ? 1 : -1) : (dog.x - L) < (R - dog.x) ? -1 : 1;
        else side = canL ? -1 : canR ? 1 : 0;
        plan = { side, y: dog.y };
      }
      const side = plan.side;
      const edge = side < 0 ? L : R;
      // nothing but the floor below this edge? then this is the drop into the pot
      const colX = edge + side * r * 1.1;
      final = side !== 0 && !solidColumn(world, colX, dog.y + r + 20, world.H - 10, true) &&
              !solidColumn(world, colX - side * r * 0.8, dog.y + r + 20, world.H - 10, true);
      if (process.env.BOTDBG && Math.abs(t - +process.env.BOTDBG) < 0.01) console.log({ t, x: dog.x, y: dog.y, L, R, side, final, edge, colX });
      if (side === 0) target = dog.x;
      else if (final) {
        const g = world.cg;
        const fallD = Math.max(50, g.rimY - dog.y);
        const T = 0.32 + Math.sqrt(2 * fallD / PHYS.g);
        const land = edge + side * r * 0.75;
        const m = predictMouth(world, T);
        if (plan.go || Math.abs(m - land) < tol) { plan.go = true; target = edge + side * 300; plan.vmax = 380; } // go (gently), and commit
        else { target = edge - side * r * 0.7; plan.vmax = 650; }                    // wait near the edge
      } else {
        // A patrol below? Wait near the edge (but not under a fist) until it's out of the way.
        // Getting off the edge from here and coming down takes about T seconds.
        let waitX = edge - side * r * 0.7;
        for (const f of world.fists) {
          if (Math.abs(f.floor - (dog.y + r)) < 60 && Math.abs(waitX - f.x) < FIST.zone + 30) waitX = f.x - side * (FIST.zone + 45);
        }
        const T = Math.sqrt(2 * Math.abs(edge + side * r - dog.x) / 1200) + 0.56;
        if (opts.ignorePatrols || plan.go || patrolSafe(world, edge, side, T)) {
          plan.go = true; target = edge + side * 300; plan.vmax = 1000;              // go, and commit
        } else { target = waitX; plan.vmax = 650; waited += dt; }
      }

    } else if (plan && plan.finalAir !== false) {
      // in the air: steer toward where the pot will be when he gets there
      const g = world.cg;
      const below = !solidColumn(world, dog.x, dog.y + r, world.H - 10, true);
      if (below && dog.y < g.rimY) {
        const d = g.rimY - (dog.y + r * 0.3);
        const vy = Math.max(1, dog.vy);
        const T = (-vy + Math.sqrt(vy * vy + 2 * PHYS.g * Math.max(0, d))) / PHYS.g;
        target = predictMouth(world, T);
      } else target = dog.x + Math.sign(dog.vx || 1) * 60;
    }
    // steer by speed: head for the target, slowing down as we get close
    const vmax = (plan && plan.vmax) || 900;
    const vT = Math.max(-vmax, Math.min(vmax, (target - dog.x) * 3));
    let tilt = Math.max(-1, Math.min(1, (vT - dog.vx) * 0.0035));
    // human-ish lag and wobble
    delayQ.push(tilt);
    tilt = delayQ.length > reaction ? delayQ.shift() : 0;
    tiltOut += (tilt - tiltOut) * 0.5;
    let noisy = Math.max(-1, Math.min(1, tiltOut + (opts.noise ? (rnd() - 0.5) * opts.noise : 0)));
    // a dawdler sits still for a while after every landing (the hazards should punish this)
    if (opts.dawdle && dog.grounded && dog.groundT < opts.dawdle) noisy = 0;
    // The game is taps only: a thumb is either holding a side or not, and the push builds up
    // while held, the same way js/input.js does it. (--analog for the old smooth tilt.)
    if (!opts.analog) {
      const want = Math.abs(noisy) > 0.3 ? Math.sign(noisy) : 0;
      const rate = want === 0 ? 12 : want * held < 0 ? 16 : 8;
      held += (want - held) * Math.min(1, rate * dt);
      if (want === 0 && Math.abs(held) < 0.01) held = 0;
      noisy = held;
    }
    const ev = stepWorld(world, noisy, dt);
    t += dt;
    if (level.checkpoint && dog.y > level.checkpoint.armY) armed = true;
    for (const e of ev) {
      if (e.type === 'patrolLand') continue;
      log.push(`${t.toFixed(2)} ${e.type}${e.kind ? ':' + e.kind : ''}${e.speed ? ' ' + Math.round(e.speed) : ''}${e.type === 'knock' || e.type === 'punch' || e.type === 'nip' || e.type === 'ghoulLoom' ? ' @' + Math.round(world.dog.x) + ',' + Math.round(world.dog.y) + (world.dog.grounded ? ' ground' : ' air') : ''}`);
      if (e.type === 'fistWarn') warns++;
      if (e.type === 'dunk') return done({ ok: true, t, log, ...stats() });
      if (e.type === 'knock' || e.type === 'punch' || e.type === 'nip') {
        if (e.type === 'knock') knocks++; else if (e.type === 'nip') nips++; else punches++;
        loseLife();
      }
      if (e.type === 'miss') {
        misses++;
        if (loseLife()) continue;
        // a moment to groan, then back on the last ledge
        for (let k = 0; k < 90; k++) stepWorld(world, 0, dt);
        t += 1.5;
        respawnDog(world, armed ? level.checkpoint : level.start);
        plan = null; lastProgressY = world.dog.y; lastProgressT = t;
      }
      if (resets > (opts.maxResets ?? 3)) return done({ ok: false, why: 'out of lives', t, log, ...stats(), x: Math.round(world.dog.x), y: Math.round(world.dog.y) });
    }
    if (dog.y > lastProgressY + 100) { lastProgressY = dog.y; lastProgressT = t; }
    if (t - lastProgressT > 20) return done({ ok: false, why: 'stuck', t, log, ...stats(), x: Math.round(dog.x), y: Math.round(dog.y) });
  }
  return done({ ok: false, why: 'timeout', t, log, ...stats() });
}

function mulberry(a) {
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

// ---------------------------------------------------------------- layout lint
// Static pieces: gaps the dog can't fit through, and too little headroom under a platform.
export function lint(level) {
  const world = createWorld(level, meta);
  const out = [];
  const R = world.dog.circles[0].r, DOG_H = 290;
  const samples = [];
  for (const pc of world.pieces) {
    if (!pc.kinematic) { samples.push({ pc, b: pc.bounds, t: 0 }); continue; }
    const period = (pc.move && pc.move.period) || (pc.swing && pc.swing.period) || 4;
    for (let i = 0; i < 8; i++) {
      const t = period * i / 8;
      const ws = createWorld(level, meta);
      for (let k = 0; k < Math.round(t * 240); k++) stepWorld(ws, 0, 1 / 240);
      samples.push({ pc, b: ws.pieces[pc.id].bounds, t });
    }
  }
  const name = (pc) => `${pc.t}@${Math.round(pc.x)},${Math.round(pc.y)}`;
  for (const s1 of samples) {
    const a = s1.b;
    if (s1.pc.floor) continue;
    if (a.x0 > 1 && a.x0 < 2 * R + 60) out.push(`wall gap ${Math.round(a.x0)} left of ${name(s1.pc)}`);
    if (W - a.x1 > 1 && W - a.x1 < 2 * R + 60) out.push(`wall gap ${Math.round(W - a.x1)} right of ${name(s1.pc)}`);
    for (const s2 of samples) {
      if (s1.pc === s2.pc) continue;
      if (s1.pc.kinematic && s2.pc.kinematic) continue;
      if (s1.pc.kinematic && s2.pc.kinematic === false && s1.t !== s2.t && s2.t !== 0) continue;
      const b = s2.b;
      const vOverlap = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
      if (vOverlap > 30 && b.x0 > a.x1) {
        const gap = b.x0 - a.x1;
        if (gap > 1 && gap < 2 * R + 60) out.push(`narrow gap ${Math.round(gap)} between ${name(s1.pc)} and ${name(s2.pc)}${s1.t || s2.t ? ' (moving)' : ''}`);
      }
      const hOverlap = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
      if (hOverlap > 40 && b.y0 > a.y1) {
        const gap = b.y0 - a.y1;
        if (gap < DOG_H + 50) out.push(`low headroom ${Math.round(gap)} under ${name(s1.pc)} above ${name(s2.pc)}${s1.t || s2.t ? ' (moving)' : ''}`);
      }
    }
  }
  return [...new Set(out)];
}

const args = process.argv.slice(2);
const only = args.find(a => /^\d+$/.test(a));
const trials = +(args[args.indexOf('--trials') + 1] || 0) || 12;
const analog = args.includes('--analog');
const verbose = args.includes('-v');
let allOk = true;
for (const lv of LEVELS) {
  if (only && lv.index + 1 !== +only) continue;
  for (const w of lint(lv)) console.log(`  ! L${lv.index + 1}: ${w}`);
  // perfect robot
  const best = play(lv, { tol: 80, analog, trace: args.includes('--trace') });
  if (best.trace) fs.writeFileSync(new URL(`../.scratch/trace-${lv.index + 1}.json`, import.meta.url), JSON.stringify({ ...best.trace, rimY: lv.H - 729 + 309.5, ok: best.ok }));
  if (args.includes('--sloppy-trace')) {
    const sl = play(lv, { seed: 1, tol: 70, reaction: 8, noise: 0.25, trace: true });
    fs.writeFileSync(new URL(`../.scratch/strace-${lv.index + 1}.json`, import.meta.url), JSON.stringify({ ...sl.trace, rimY: lv.H - 729 + 309.5, ok: sl.ok }));
  }
  // sloppier robots: reaction lag, hand wobble, looser timing
  let ok = 0, tsum = 0, lostSum = 0, resetSum = 0, knockSum = 0, punchSum = 0, missSum = 0, nipSum = 0;
  const fails = {};
  for (let i = 0; i < trials; i++) {
    const res = play(lv, { seed: i + 1, tol: 70, reaction: 8, noise: 0.25, analog });
    lostSum += res.lost || 0; resetSum += res.resets || 0; knockSum += res.knocks || 0; punchSum += res.punches || 0; missSum += res.misses || 0; nipSum += res.nips || 0;
    if (verbose && !res.ok) console.log('    sloppy', i + 1, res.why, JSON.stringify({ x: res.x, y: res.y, t: Math.round(res.t) }));
    if (res.ok) { ok++; tsum += res.t; } else fails[res.why] = (fails[res.why] || 0) + 1;
  }
  allOk &&= best.ok;
  if (args.includes('--dawdle')) {
    for (const d of [0.8, 1.4, 2.2]) {
      const r = play(lv, { tol: 80, dawdle: d, analog });
      console.log(`   dawdler (sits ${d}s after each landing): ${r.ok ? 'DUNK ' + r.t.toFixed(1) + 's' : 'FAIL ' + r.why + ' at y ' + r.y} | lost ${r.lost} lives (${r.punches} punches, ${r.knocks} ghoul swipes, ${r.nips} nips, ${r.misses} missed pots), ${r.resets} back-to-the-tops`);
    }
  }
  console.log(`L${lv.index + 1} ${lv.name.padEnd(16)} robot: ${best.ok ? 'DUNK ' + best.t.toFixed(1) + 's, lost ' + best.lost + ' lives (' + best.punches + ' punches, ' + best.knocks + ' ghoul swipes, ' + best.nips + ' nips, ' + best.misses + ' missed pots), ' + best.resets + ' back-to-the-tops, waited ' + best.waited.toFixed(1) + 's for patrols' : 'FAIL ' + best.why + ' ' + JSON.stringify({ x: best.x, y: best.y })}`);
  const n = trials;
  console.log(`   sloppy x${n}: ${ok}/${n} dunk${ok ? ', avg ' + (tsum / ok).toFixed(1) + 's' : ''}; per run: ${(lostSum / n).toFixed(1)} lives lost (${(punchSum / n).toFixed(1)} punches, ${(knockSum / n).toFixed(1)} swipes, ${(nipSum / n).toFixed(1)} nips, ${(missSum / n).toFixed(1)} missed pots), ${(resetSum / n).toFixed(1)} back-to-the-tops ${JSON.stringify(fails)}`);
  if (verbose || !best.ok) console.log('   ', best.log.slice(-12).join(' | '));
  if (args.includes('--hazards')) {
    console.log(best.log.filter(l => /knock|Loom|punch|nip|miss/.test(l)).join(' | '));
    const sl = play(lv, { seed: 1, tol: 70, reaction: 8, noise: 0.25 });
    console.log('sloppy #1:', sl.log.filter(l => /knock|Loom|punch|nip|miss/.test(l)).slice(0, 24).join(' | '));
    const blind = play(lv, { tol: 80, ignorePatrols: true });
    console.log(`careful but ignoring patrols: ${blind.ok ? 'DUNK ' + blind.t.toFixed(1) + 's' : 'FAIL ' + blind.why} | ${blind.nips} nips:`, blind.log.filter(l => /nip/.test(l)).join(' | '));
  }
}
process.exit(allOk ? 0 : 1);
