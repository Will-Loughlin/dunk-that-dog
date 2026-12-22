import { createWorld, stepWorld, respawnDog } from './physics.js';
import { LEVELS, MENU_LEVEL, W } from './levels.js';
import { Renderer } from './render.js';
import { FX } from './fx.js';
import { Input } from './input.js';
import { Sfx } from './audio.js';
import { Confetti } from './confetti.js';
import { buzz } from './haptics.js';
import { openPrize, canOpen, clue } from './prize.js';

const $ = (s) => document.querySelector(s);
const canvas = $('#game');
const ui = $('#ui');
const params = new URLSearchParams(location.search);
const DEBUG = params.has('debug');
const LEVEL = LEVELS[0]; // the one long level

// ---------------------------------------------------------------- save data
const SAVE_KEY = 'dunk-that-dog-v2';
const save = { best: null, stars: 0, runs: 0, sound: true, won: false };
try {
  const old = JSON.parse(localStorage.getItem('dunk-that-dog-v1') || '{}');
  if ('sound' in old) save.sound = old.sound; // keep the sound setting from the ten-level game
  Object.assign(save, JSON.parse(localStorage.getItem(SAVE_KEY) || '{}'));
  delete save.sens; delete save.invert; // tilt settings, from before it was taps only
} catch { /* fresh start */ }

// hand-drawn star, filled with scribbly hatching when earned
const STAR = (on, i) => {
  const pts = [];
  for (let k = 0; k < 10; k++) {
    const r = k % 2 ? 4.3 : 10.5, a = -Math.PI / 2 + k * Math.PI / 5;
    const j = ((i * 7 + k * 3) % 5 - 2) * 0.25; // wobble
    pts.push(`${(12 + Math.cos(a) * (r + j)).toFixed(1)},${(12 + Math.sin(a) * (r + j)).toFixed(1)}`);
  }
  return `<svg viewBox="0 0 24 24" class="star${on ? ' on' : ''}"><polygon points="${pts.join(' ')}"/></svg>`;
};
const starsHTML = (n) => [0, 1, 2].map(i => STAR(i < n, i)).join('');

// hand-drawn heart: inked in while you have that life, empty and cracked once it's gone
const LIVES = 3;
const HEART = (on, i, pop) => {
  const j = (k) => (((i * 5 + k * 3) % 5) - 2) * 0.22; // wobble
  const body = `M12 ${21 + j(1)} C${5 + j(2)} ${15.5 + j(3)} ${2 + j(4)} ${11.5} ${3.2 + j(5)} ${7.6 + j(6)} ` +
    `C${4.3} ${4.2 + j(7)} ${8.6 + j(8)} ${3.6} 12 ${7.4 + j(9)} C${15.3 + j(10)} ${3.4} ${19.9} ${4.3 + j(11)} ${20.9 + j(12)} ${7.8} ` +
    `C22 ${11.6 + j(13)} ${18.7 + j(14)} 15.6 12 ${21 + j(1)} Z`;
  const crack = `M12.4 7.6 L10.6 11 L13.4 13.2 L11.2 16.4 L12.3 19.5`;
  return `<svg viewBox="0 0 24 24" class="heart${on ? '' : ' off'}${pop ? ' pop' : ''}"><path class="body" d="${body}"/><path class="crack" d="${crack}"/></svg>`;
};
const livesHTML = (n, popAt = -1) => Array.from({ length: LIVES }, (_, i) => HEART(i < n, i, i === popAt)).join('');
// a hand-drawn circle (starting at the top, going clockwise) for the progress ring
const RING = (() => {
  const pts = [];
  for (let k = 0; k <= 48; k++) {
    const a = -Math.PI / 2 + (k / 48) * Math.PI * 2;
    const r = 25 + Math.sin(k * 0.9) * 0.45 + Math.cos(k * 2.3) * 0.3; // wobble
    pts.push(`${(32 + Math.cos(a) * r).toFixed(2)} ${(32 + Math.sin(a) * r).toFixed(2)}`);
  }
  return 'M' + pts.join(' L');
})();
const DISC = (() => {
  const pts = [];
  for (let k = 0; k < 40; k++) {
    const a = (k / 40) * Math.PI * 2, r = 31 + Math.sin(k * 1.7) * 0.5;
    pts.push(`${(32 + Math.cos(a) * r).toFixed(2)} ${(32 + Math.sin(a) * r).toFixed(2)}`);
  }
  return 'M' + pts.join(' L') + ' Z';
})();
for (const [part, d] of [['.disc', DISC], ['.track', RING], ['.fill', RING]]) $('#hud-progress ' + part).setAttribute('d', d);
const starsFor = (t) => t <= LEVEL.par ? 3 : t <= LEVEL.par * 1.8 ? 2 : 1;
const persist = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* private mode */ } };

// ---------------------------------------------------------------- assets
async function loadAssets() {
  const meta = await (await fetch('assets/sprites.json')).json();
  const names = [];
  for (const [n, m] of Object.entries(meta.sprites)) { names.push(n); if (m.shadowPad != null) names.push(n + '_shadow'); }
  const images = {};
  await Promise.all(names.map(async (n) => {
    const im = new Image();
    im.src = `assets/sprites/${n}.png`;
    await im.decode();
    images[n] = im;
  }));
  try { await document.fonts.load('40px "Patrick Hand"'); } catch { /* fallback font */ }
  return { meta, images };
}

// ---------------------------------------------------------------- app
const input = new Input(canvas);
const sfx = new Sfx();
sfx.setOn(save.sound);
const fx = new FX();
const confetti = new Confetti($('#confetti'));
confetti.onPop = (big) => { shake(big ? 0.7 : 0.4, big ? 26 : 14); buzz(big ? [80, 30, 120] : 50); };
let renderer, assets;

const app = {
  state: 'loading',  // menu | play | paused | result
  world: null,
  cam: { y: 0 },
  levelT: 0,
  missT: -1,
  dunkT: -1,
  introT: 0,
  cpArmed: false,
  section: 0,
  prepared: false,
  progress: 0,     // furthest down this run, 0..1 (the ring in the corner)
  shownPct: -1,
  overlay: null,
  shakeT: 0, shakeAmp: 0,
  lives: LIVES,
  gameOver: false,
};

function show(id) {
  for (const el of document.querySelectorAll('.screen')) if (el.id !== 'rotate') el.classList.remove('show');
  if (id) $('#' + id).classList.add('show');
  app.overlay = id;
}

function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toast.h);
  toast.h = setTimeout(() => t.classList.add('hidden'), ms);
}

function layout() {
  const w = window.innerWidth, h = window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  renderer.resize(w, h, dpr);
  confetti.resize(w, h, dpr);
  ui.style.left = renderer.gx + 'px';
  ui.style.width = renderer.gw + 'px';
  // The menu camera sits on the floor, so where the title lands depends on the
  // screen's shape. Start the menu buttons just under the title.
  const titleH = assets?.meta?.sprites?.title?.h ?? 324;
  const titleBottom = (MENU_LEVEL.titleY + titleH - menuCamY()) * renderer.gw / W;
  if (app.state === 'menu' && app.world) app.cam.y = menuCamY();
  $('#menu').style.paddingTop = `calc(env(safe-area-inset-top) + ${Math.max(16, Math.round(titleBottom + 14))}px)`;
}

function setWorld(level) {
  app.world = createWorld(level, assets.meta);
  renderer.setWorld(app.world);
  fx.reset();
  app.cam.y = targetCam(true);
}

function bottomY() { return app.world.H + 250; }

function menuCamY() {
  const titleH = assets?.meta?.sprites?.title?.h ?? 324;
  return MENU_LEVEL.titleY + titleH / 2 - renderer.viewH * 0.4;
}

function targetCam(snap) {
  if (app.state === 'menu') return menuCamY();
  const viewH = renderer.viewH;
  const bottom = bottomY();
  if (viewH >= bottom || app.state === 'menu') return bottom - viewH;
  const dog = app.world.dog;
  if (snap && app.state !== 'menu') return Math.max(0, Math.min(bottom - viewH, dog.y - viewH * 0.36));
  const t = dog.y - viewH * 0.36;
  return Math.max(0, Math.min(bottom - viewH, t));
}

// world -> screen (CSS px), for the confetti
const toScreen = (x, y) => {
  const s = renderer.gw / W;
  return { x: renderer.gx + x * s, y: (y - app.cam.y) * s };
};

// ---------------------------------------------------------------- flow
function goMenu() {
  app.state = 'menu';
  confetti.clear();
  setWorld(MENU_LEVEL);
  $('#hud').classList.add('hidden');
  $('#intro').classList.add('hidden');
  showMenu();
}

function showMenu() {
  show('menu');
  $('#btn-prize').classList.toggle('hidden', !save.won); // a winner can come back with the password without replaying
}

// First tap on Play: sound on, and on Android go full screen in portrait if we're allowed,
// so a thumb near the edge can't pull the browser's bars in.
async function prepare() {
  sfx.unlock();
  keepAwake();
  if (app.prepared) return;
  app.prepared = true;
  if (!matchMedia('(pointer: coarse)').matches) return;
  try {
    if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      await screen.orientation?.lock?.('portrait').catch(() => {});
    }
  } catch { /* not allowed, fine */ }
}

let wakeLock = null;
async function keepAwake() {
  try { if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } } catch { /* ignore */ }
}

function startLevel(opts = {}) {
  app.state = 'play';
  confetti.clear();
  setWorld(LEVEL);
  app.levelT = 0; app.missT = -1; app.dunkT = -1;
  app.cpArmed = false; app.section = 0; app.shortcut = false;
  app.lives = LIVES; app.gameOver = false;
  renderLives();
  input.release();
  app.progress = 0; app.shownPct = -1;
  if (opts.atCheckpoint && LEVEL.checkpoint) {
    respawnDog(app.world, LEVEL.checkpoint);
    app.progress = progressAt(app.world.dog.y);
    app.cpArmed = true; app.section = LEVEL.sections.length; app.shortcut = true; // a test run: don't keep its time
    app.cam.y = targetCam(true);
  }
  show(null);
  $('#hud').classList.remove('hidden');
  const intro = $('#intro');
  if (!opts.quick) {
    $('#intro-name').textContent = LEVEL.name;
    $('#intro-hint').textContent = LEVEL.hint || '';
    intro.classList.remove('hidden', 'fade');
    app.introT = 2.6;
    sfx.woof();
    const d = app.world.dog;
    fx.word('woof!', d.x + (d.x < 800 ? 170 : -170), d.y - 170, { size: 80, life: 1.1, rise: 60 });
  } else {
    intro.classList.add('hidden');
    app.introT = 0;
  }
}

// How far down he's got, from where he starts to the pot's rim. The ring keeps the furthest
// point of this run (a knock back up doesn't take it away); back to the top resets it.
function progressAt(y) {
  const top = LEVEL.start.y, rim = app.world.cg.rimY;
  return Math.max(0, Math.min(1, (y - top) / (rim - top)));
}

function updateProgress() {
  const w = app.world;
  if (w.dog.state === 'play') app.progress = Math.max(app.progress, progressAt(w.dog.y));
  // 100 only once he's in the pot
  const pct = app.progress >= 1 ? 100 : Math.min(99, Math.floor(app.progress * 100));
  if (pct === app.shownPct) return;
  const ring = $('#hud-progress');
  if (app.shownPct >= 0 && Math.floor(pct / 10) > Math.floor(app.shownPct / 10)) {
    ring.classList.remove('bump'); void ring.offsetWidth; ring.classList.add('bump');
  }
  app.shownPct = pct;
  $('#hud-pct').textContent = pct;
  const fill = ring.querySelector('.fill');
  fill.style.strokeDasharray = `${pct} 100`;
  fill.style.opacity = pct > 0 ? 1 : 0; // (a round pen cap would leave a dot at 0)
  ring.setAttribute('aria-valuenow', pct);
}

function renderLives(popAt = -1) {
  $('#hud-lives').innerHTML = livesHTML(app.lives, popAt);
}

// Fists, ghouls and missing the pot each cost a life. Lose all three and it's back to the top.
function loseLife(e) {
  app.lives = Math.max(0, app.lives - 1);
  renderLives(app.lives);
  if (app.lives > 0) {
    if (e.type === 'miss') app.missT = 1.5; // back on the last ledge in a moment
    return;
  }
  app.gameOver = true;
  const dog = app.world.dog;
  if (dog.state === 'play') { dog.state = 'miss'; dog.stateT = 0; }
  fx.word('OUT OF LIVES!', W / 2, dog.y - 520, { size: 130, life: 1.9, rise: 50 });
  app.missT = 1.9;
}

// After a miss (or the last life): back onto the last ledge if he got that far.
// Out of lives, it's the top again with three fresh ones.
function afterMiss() {
  if (app.gameOver) {
    startLevel({ quick: true });
    toast('Out of lives! Back to the top', 2600);
    return;
  }
  respawnDog(app.world, app.cpArmed && LEVEL.checkpoint ? LEVEL.checkpoint : LEVEL.start);
  sfx.woof();
  const d = app.world.dog;
  fx.word(pick(['again!', 'one more go!', 'woof!']), d.x + 200, d.y - 190, { size: 80, life: 1.2, rise: 60 });
}

function finishLevel() {
  const t = app.levelT;
  if (!app.shortcut) { // a ?checkpoint run started on the last ledge: practice, so no record and no prize
    if (save.best == null || t < save.best) save.best = Math.round(t * 100) / 100;
    save.stars = Math.max(save.stars || 0, starsFor(t));
    save.runs = (save.runs || 0) + 1;
    save.won = true;
    persist();
  }
  app.state = 'result';
  openPrizeScreen(!app.shortcut);
}

// ---------------------------------------------------------------- the scavenger-hunt prize
// The win screen shows the clue and a password box. The real-life clue gives the password,
// which unlocks the encrypted prize link (prize.js) and brings up the Get present button.
let prizeTry = 0, prizeTimer = 0, prizeUrl = null;

function openPrizeScreen(won) {
  $('#res-prize').classList.toggle('hidden', !won);
  $('#res-practice').classList.toggle('hidden', won);
  if (won) {
    $('#res-clue').textContent = clue();
    $('#prize-note').textContent = '';
    $('#prize-pass').classList.remove('wrong');
    if (prizeUrl) revealPresent(prizeUrl, false);
    else { $('#prize-pass').value = ''; $('#btn-present').classList.add('hidden'); }
  }
  show('result');
}

async function tryPassword(pressedGo) {
  const box = $('#prize-pass'), note = $('#prize-note');
  const typed = box.value, n = ++prizeTry;
  if (!typed.trim()) { note.textContent = ''; return; }
  if (!canOpen()) { note.textContent = 'Open the game from its https:// link to unlock this'; return; }
  const url = await openPrize(typed);
  if (n !== prizeTry) return; // they've typed more since
  if (url) { revealPresent(url, true); return; }
  if (pressedGo || typed.trim().length >= 3) note.textContent = 'Not quite. Keep hunting!';
  if (pressedGo) { box.classList.remove('wrong'); void box.offsetWidth; box.classList.add('wrong'); buzz(40); }
}

function revealPresent(url, fresh) {
  prizeUrl = url;
  const a = $('#btn-present');
  a.href = url;
  a.classList.remove('hidden');
  $('#prize-note').textContent = "That's the one!";
  if (fresh) {
    a.classList.remove('pop'); void a.offsetWidth; a.classList.add('pop');
    $('#prize-pass').blur(); // drop the phone keyboard so the button is in view
    sfx.unlock(); sfx.party(); buzz([40, 30, 90]);
  }
}

$('#prize-pass').addEventListener('input', () => {
  $('#prize-note').textContent = '';
  clearTimeout(prizeTimer);
  prizeTimer = setTimeout(() => tryPassword(false), 450); // check once they pause, so there's no need to press Go
});
$('#prize-form').addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(prizeTimer); tryPassword(true); });
$('#prize-pass').addEventListener('focus', () => document.body.classList.add('typing'));
$('#prize-pass').addEventListener('blur', () => document.body.classList.remove('typing'));
$('#btn-present').addEventListener('click', (e) => { e.stopPropagation(); sfx.click(); });

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const fmt = (t) => t.toFixed(1);

function shake(t, amp) { app.shakeT = Math.max(app.shakeT, t); app.shakeAmp = Math.max(app.shakeAmp, amp); }

function celebrate() {
  // CONFETTI. Out of the pot, over everything.
  const g = () => { const c = app.world.cg; return toScreen(c.mouthX, c.rimY - 10); };
  const floorAt = (x) => {
    const left = renderer.gx, right = renderer.gx + renderer.gw;
    if (x < left || x > right) return window.innerHeight;
    return Math.min(window.innerHeight, toScreen(0, app.world.H + 6).y);
  };
  confetti.erupt(g, floorAt);
  sfx.party();
}

// ---------------------------------------------------------------- events from the world
function handleEvents(events) {
  for (const e of events) {
    if (e.type === 'hit') {
      if (e.kind === 'lip' || e.kind === 'pot') { sfx.bonk(); if (app.state === 'play') fx.word('bonk!', e.x, e.y - 250, { size: 90, life: 0.8, rise: 80 }); }
      else if (e.kind === 'wall') { if (e.speed > 500) sfx.land(e.speed * 0.5); }
      else { sfx.land(e.speed); if (e.speed > 900) { fx.thud(e.x, e.y); buzz(12); } }
    } else if (e.type === 'dunk') {
      sfx.splash();
      fx.splash(e.x, e.y);
      fx.word(pick(['SPLOOSH!', 'SPLASH!', 'DUNK!']), e.x, e.y - 420, { size: 170, life: 1.6 });
      buzz([30, 40, 70]);
      if (app.state === 'play') { app.dunkT = 4.2; app.celebrateT = 0.3; app.progress = 1; updateProgress(); }
    } else if (e.type === 'punch') {
      if (app.state !== 'play') continue;
      sfx.punch();
      fx.impact(e.x, e.y + 30, (Math.random() - 0.5) * 0.15, 0.8);
      fx.dizzy(app.world.dog.x, app.world.dog.y - 230);
      fx.word(pick(['POW!', 'WHAM!', 'BIFF!', 'BONK!']), Math.max(320, Math.min(1280, e.x)), e.y - 360, { size: 170, life: 1.5 });
      shake(0.7, 26);
      buzz([90, 40, 220]);
      loseLife(e);
    } else if (e.type === 'fistWarn') {
      if (onScreen(e.y)) { sfx.creak(); fx.word('!', e.x, e.y + 200, { size: 130, life: 0.8, rise: 40 }); }
    } else if (e.type === 'fistWindup') {
      if (onScreen(e.y)) { buzz(140); sfx.rumble(1); }
    } else if (e.type === 'fistPunch') {
      if (onScreen(e.y)) sfx.whoosh();
    } else if (e.type === 'fistSlam') {
      if (onScreen(e.y)) {
        sfx.thump();
        if (e.floor) { fx.impact(e.x, e.y + 10, 0, 0.45); fx.thud(e.x, e.y); }
        shake(0.25, 9);
        buzz(40);
      }
    } else if (e.type === 'ghoulLoom') {
      if (app.state === 'play') sfx.moan();
    } else if (e.type === 'ghoulSwipe') {
      if (app.state === 'play') sfx.whoosh();
    } else if (e.type === 'knock') {
      sfx.knock();
      fx.impact(e.x, e.y, e.side * 0.75, 0.5);
      fx.word(pick(['BOO!', 'SHOO!', 'OI!', 'SCRAM!']), Math.max(320, Math.min(1280, e.x - e.side * 260)), e.y - 300, { size: 130, life: 1.1, rise: 90 });
      shake(0.45, 18);
      buzz([60, 30, 120]);
      if (app.state === 'play') loseLife(e);
    } else if (e.type === 'nip') {
      if (app.state !== 'play') continue;
      sfx.yip();
      fx.impact(e.x, e.y, -e.dir * 0.3, 0.5);
      fx.word(pick(['NIP!', 'YAP!', 'GRR!', 'CHOMP!']), Math.max(320, Math.min(1280, e.x)), e.y - 300, { size: 130, life: 1.1, rise: 90 });
      shake(0.4, 16);
      buzz([50, 30, 100]);
      loseLife(e);
    } else if (e.type === 'patrolLand') {
      // a soft pat, and a puff of dust, when it's near enough to matter
      const d = Math.hypot(e.x - app.world.dog.x, e.y - app.world.dog.y);
      if (app.state === 'play' && d < 1100 && onScreen(e.y)) {
        sfx.pat(1 - d / 1100);
        if (d < 500) buzz(8); // right next to him: feel it coming
      }
      if (onScreen(e.y)) { fx.dust(e.x - 55, e.y, 1); fx.dust(e.x + 55, e.y, -1); }
    } else if (e.type === 'miss') {
      if (app.state !== 'play') continue;
      sfx.miss();
      fx.thud(e.x, e.y + 100);
      fx.word(pick(['MISSED!', 'SPLAT!', 'OOPS!', 'NOPE!']), Math.max(300, Math.min(1300, e.x)), e.y - 300, { size: 160, life: 1.5 });
      buzz(60);
      loseLife(e);
    }
  }
}

const onScreen = (y) => y > app.cam.y - 200 && y < app.cam.y + renderer.viewH + 200;

// The warning: while a fist rattles in its ceiling (or a ghoul is looming), the phone
// rumbles in pulses that get quicker and stronger, and bits of ceiling fall out.
const feel = { t: 0 };
function hazardFeel(dt) {
  const w = app.world;
  if (!w || app.state !== 'play' || !w.fists) { feel.t = 0; return; }
  let fist = 0, ghoul = 0;
  for (const f of w.fists) {
    if (f.state === 'warn') fist = Math.max(fist, f.q);
    else if (f.state === 'windup') fist = 1;
    if ((f.state === 'warn' && Math.random() < dt * (3 + 16 * f.q)) || (f.state === 'windup' && Math.random() < dt * 40)) {
      fx.speck(f.x + (Math.random() - 0.5) * 2 * f.half, f.ceil + 6);
    }
  }
  for (const g of w.ghouls) if (g.state === 'loom') ghoul = Math.max(ghoul, g.q);
  const level = Math.max(fist, ghoul * 0.6);
  if (level <= 0) { feel.t = 0; return; }
  feel.t -= dt;
  if (feel.t <= 0) {
    feel.t = 0.36 - 0.22 * level;
    buzz(Math.round(20 + 55 * level));
    if (fist > 0) sfx.rumble(fist);
  }
}

// ---------------------------------------------------------------- loop
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const tilt = input.update(dt);
  const w = app.world;
  if (w && app.state !== 'paused' && app.state !== 'loading' && app.state !== 'menu') {
    const live = app.state === 'play';
    const events = stepWorld(w, live ? tilt : 0, dt);
    handleEvents(events);
    if (app.state === 'play') {
      const dog = w.dog;
      if (dog.state === 'play') app.levelT += dt;
      if (app.introT > 0) {
        app.introT -= dt;
        if (app.introT < 0.6 || (Math.abs(tilt) > 0.6 && app.introT < 2.2)) $('#intro').classList.add('fade');
        if (app.introT <= 0) $('#intro').classList.add('hidden');
      }
      // call out each new stretch as he gets near it
      const sec = LEVEL.sections[app.section];
      if (sec && dog.y > sec.y - 650) {
        app.section++;
        fx.word(sec.name, W / 2, dog.y - 430, { size: 125, life: 2.4, rise: 70 });
        sfx.tone('triangle', 660, 660, 0.12, 0.12); sfx.tone('triangle', 880, 880, 0.18, 0.12, 0.1);
      }
      if (!app.cpArmed && LEVEL.checkpoint && dog.y > LEVEL.checkpoint.armY) app.cpArmed = true;
      if (app.missT > 0) { app.missT -= dt; if (app.missT <= 0) afterMiss(); }
      if (app.celebrateT > 0) { app.celebrateT -= dt; if (app.celebrateT <= 0) celebrate(); }
      if (app.dunkT > 0) { app.dunkT -= dt; if (app.dunkT <= 0) finishLevel(); }
      hazardFeel(dt);
      updateProgress();
    }
    sfx.slide(w.dog.vx, w.dog.grounded && w.dog.state === 'play');
    fx.update(dt, w);
    const target = targetCam(false);
    app.cam.y += (target - app.cam.y) * (1 - Math.exp(-5 * dt));
  } else {
    sfx.slide(0, false);
  }
  if (w) renderer.draw(w, app.cam, fx, { debug: DEBUG, pointer: app.state === 'play' });
  confetti.update(app.state === 'paused' ? 0 : dt);
  confetti.draw();
  if (app.shakeT > 0) {
    app.shakeT -= dt;
    const a = app.shakeAmp * Math.max(0, app.shakeT) / 0.7;
    canvas.style.transform = app.shakeT > 0 ? `translate(${((Math.random() - 0.5) * a).toFixed(1)}px, ${((Math.random() - 0.5) * a).toFixed(1)}px)` : '';
    if (app.shakeT <= 0) app.shakeAmp = 0;
  }
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- buttons
function on(id, fn) {
  $(id).addEventListener('click', (e) => { e.stopPropagation(); sfx.unlock(); sfx.click(); fn(e); });
}

let settingsBack = 'menu';

on('#btn-play', async () => { await prepare(); startLevel(); });
on('#btn-resume', () => resume());
on('#btn-p-retry', () => startLevel({ quick: true }));
on('#btn-p-settings', () => { settingsBack = 'pause'; openSettings(); });
on('#btn-p-menu', () => goMenu());
on('#btn-again', () => startLevel());
on('#btn-r-menu', () => (app.state === 'menu' ? showMenu() : goMenu()));
on('#btn-prize', () => openPrizeScreen(true));

for (const b of document.querySelectorAll('[data-back]')) {
  b.addEventListener('click', (e) => {
    e.stopPropagation(); sfx.click();
    if (settingsBack === 'menu') { if (app.state !== 'menu') goMenu(); else show('menu'); }
    else show(settingsBack);
  });
}

function pause() {
  if (app.state !== 'play') return;
  app.state = 'paused';
  show('pause');
}
function resume() {
  if (app.state !== 'paused') return;
  input.release();
  app.state = 'play';
  show(null);
}

function openSettings() {
  $('#tg-sound').classList.toggle('on', save.sound);
  $('#btn-reset').textContent = 'Forget';
  show('settings');
}

on('#tg-sound', () => { save.sound = !save.sound; sfx.setOn(save.sound); persist(); openSettings(); });
on('#btn-reset', () => {
  const b = $('#btn-reset');
  if (b.textContent !== 'Sure?') { b.textContent = 'Sure?'; return; }
  save.best = null; save.stars = 0; save.runs = 0; persist();
  b.textContent = 'Done';
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
  else if (app.state !== 'loading') keepAwake();
});
window.addEventListener('resize', () => { if (renderer) layout(); });
window.addEventListener('keydown', (e) => {
  if (e.target.closest?.('input, textarea')) return; // typing the password, not playing
  if (e.key === 'Escape' || e.key === 'p') { if (app.state === 'play') pause(); else if (app.state === 'paused') resume(); }
  if (e.key === 'r' && app.state === 'play') startLevel({ quick: true });
});
// stop iOS rubber-banding / double-tap zoom
document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
document.addEventListener('dblclick', (e) => e.preventDefault());

// ---------------------------------------------------------------- boot
(async function boot() {
  try {
    assets = await loadAssets();
  } catch (err) {
    $('#loading p').textContent = 'Could not load the drawings. Try reloading.';
    throw err;
  }
  renderer = new Renderer(canvas, assets);
  layout();
  // ?checkpoint starts on the last ledge (handy for testing the finale)
  if (params.has('checkpoint')) startLevel({ atCheckpoint: true, quick: true });
  else if (params.has('play')) startLevel();
  else goMenu();
  requestAnimationFrame((t) => { last = t; frame(t); });
  window.__dtd = { app, input, LEVEL, startLevel, confetti, celebrate, fx };
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => { /* offline play is a bonus */ });
  }
})();
