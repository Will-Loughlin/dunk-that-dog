import { createWorld, stepWorld } from './physics.js';
import { LEVELS, MENU_LEVEL, W } from './levels.js';
import { Renderer } from './render.js';
import { FX } from './fx.js';
import { Input } from './input.js';
import { Sfx } from './audio.js';

const $ = (s) => document.querySelector(s);
const canvas = $('#game');
const ui = $('#ui');
const params = new URLSearchParams(location.search);
const DEBUG = params.has('debug');

// ---------------------------------------------------------------- save data
const SAVE_KEY = 'dunk-that-dog-v1';
const save = { unlocked: 1, best: {}, stars: {}, sens: 'medium', invert: false, sound: true };
try { Object.assign(save, JSON.parse(localStorage.getItem(SAVE_KEY) || '{}')); } catch { /* fresh start */ }
save.stars = save.stars || {};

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
const starsFor = (lv, t) => t <= lv.par ? 3 : t <= lv.par * 1.8 ? 2 : 1;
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
input.sens = save.sens; input.invert = save.invert;
const sfx = new Sfx();
sfx.setOn(save.sound);
const fx = new FX();
let renderer, assets;

const app = {
  state: 'loading',  // menu | play | paused | result
  level: 0,
  world: null,
  cam: { y: 0 },
  levelT: 0,
  missT: -1,
  dunkT: -1,
  introT: 0,
  attempts: 0,
  motionAsked: false,
  overlay: null,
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
  ui.style.left = renderer.gx + 'px';
  ui.style.width = renderer.gw + 'px';
  // The menu camera sits on the floor, so where the title lands depends on the
  // screen's shape. Start the menu buttons just under the title.
  const titleH = assets?.meta?.title?.h ?? 324;
  const camY = MENU_LEVEL.H + 250 - renderer.viewH;
  const titleBottom = (MENU_LEVEL.titleY + titleH - camY) * renderer.gw / W;
  $('#menu').style.paddingTop = `calc(env(safe-area-inset-top) + ${Math.max(16, Math.round(titleBottom + 14))}px)`;
}

function setWorld(level) {
  app.world = createWorld(level, assets.meta);
  renderer.setWorld(app.world);
  fx.reset();
  app.cam.y = targetCam(true);
}

function bottomY() { return app.world.H + 250; }

function targetCam(snap) {
  const viewH = renderer.viewH;
  const bottom = bottomY();
  if (viewH >= bottom || app.state === 'menu') return bottom - viewH;
  const dog = app.world.dog;
  if (snap && app.state !== 'menu') return 0;
  let t = dog.y - viewH * 0.36;
  return Math.max(0, Math.min(bottom - viewH, t));
}

// ---------------------------------------------------------------- flow
function goMenu() {
  app.state = 'menu';
  setWorld(MENU_LEVEL);
  $('#hud').classList.add('hidden');
  $('#intro').classList.add('hidden');
  show('menu');
  const done = Object.keys(save.best).length;
  const starCount = Object.values(save.stars).reduce((a, b) => a + b, 0);
  $('#menu-note').textContent = done ? `${done} of ${LEVELS.length} dogs dunked  ·  ${starCount} of ${LEVELS.length * 3} stars` : 'Tilt your phone to slide the dog';
  $('#btn-play').textContent = done ? 'Carry on' : 'Play';
}

async function prepareControls() {
  sfx.unlock();
  if (app.motionAsked) return;
  app.motionAsked = true;
  if (input.needsPermission()) {
    const ok = await input.requestMotion();
    if (!ok) toast('No tilt allowed, so hold the left or right side of the screen to slide', 5000);
  } else if (matchMedia('(pointer: coarse)').matches) {
    // Android: go full screen in portrait if we can
    try {
      if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
        await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
        await screen.orientation?.lock?.('portrait').catch(() => {});
      }
    } catch { /* not allowed, fine */ }
  }
  setTimeout(() => {
    if (!input.gyroLive) {
      if (matchMedia('(pointer: coarse)').matches) toast('No tilt sensor found. Hold the left or right side of the screen to slide', 5000);
      else toast('On a computer? Use the arrow keys', 3500);
    }
  }, 1500);
  keepAwake();
}

let wakeLock = null;
async function keepAwake() {
  try { if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } } catch { /* ignore */ }
}

function startLevel(i, quick = false) {
  app.level = Math.max(0, Math.min(LEVELS.length - 1, i));
  app.state = 'play';
  setWorld(LEVELS[app.level]);
  app.levelT = 0; app.missT = -1; app.dunkT = -1;
  if (!quick) app.attempts = 0;
  app.attempts++;
  show(null);
  $('#hud').classList.remove('hidden');
  $('#hud-level').textContent = `L${app.level + 1}`;
  const intro = $('#intro');
  if (!quick) {
    $('#intro-num').textContent = `Level ${app.level + 1}`;
    $('#intro-name').textContent = LEVELS[app.level].name;
    $('#intro-hint').textContent = LEVELS[app.level].hint || '';
    intro.classList.remove('hidden', 'fade');
    app.introT = 2.2;
  } else {
    intro.classList.add('hidden');
    app.introT = 0;
  }
  if (!quick) {
    sfx.woof();
    const d = app.world.dog;
    fx.word('woof!', d.x + (d.x < 800 ? 170 : -170), d.y - 170, { size: 80, life: 1.1, rise: 60 });
  }
}

function finishLevel() {
  const t = app.levelT;
  const key = String(app.level);
  const prev = save.best[key];
  const isBest = prev == null || t < prev;
  if (isBest) save.best[key] = Math.round(t * 100) / 100;
  const stars = starsFor(LEVELS[app.level], t);
  save.stars[key] = Math.max(save.stars[key] || 0, stars);
  $('#res-stars').innerHTML = starsHTML(stars);
  save.unlocked = Math.max(save.unlocked, Math.min(LEVELS.length, app.level + 2));
  persist();
  const last = app.level === LEVELS.length - 1;
  $('#res-title').textContent = last ? 'Every dog dunked!' : pick(['Dunked!', 'Sploosh!', 'In he goes!', 'Dunked!']);
  $('#res-time').textContent = fmt(t) + 's';
  const parNote = stars < 3 ? `  ·  ${fmt(LEVELS[app.level].par)}s for three stars` : '';
  $('#res-best').textContent = (isBest && prev != null ? `New best! (was ${fmt(prev)}s)` : isBest ? 'First dunk!' : `Best: ${fmt(prev)}s`) + parNote;
  if (last) {
    const total = Object.values(save.best).reduce((a, b) => a + b, 0);
    if (Object.keys(save.best).length === LEVELS.length) $('#res-best').textContent += `  ·  all levels: ${fmt(total)}s`;
  }
  $('#btn-next').textContent = last ? 'Title screen' : 'Next level';
  app.state = 'result';
  show('result');
}

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const fmt = (t) => t.toFixed(1);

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
      if (app.state === 'play') app.dunkT = 1.5;
    } else if (e.type === 'miss') {
      if (app.state !== 'play') continue;
      sfx.miss();
      fx.thud(e.x, e.y + 100);
      fx.word(pick(['MISSED!', 'SPLAT!', 'OOPS!', 'NOPE!']), Math.max(300, Math.min(1300, e.x)), e.y - 300, { size: 160, life: 1.5 });
      buzz(60);
      app.missT = 1.5;
    }
  }
}

function buzz(p) { try { navigator.vibrate?.(p); } catch { /* not supported */ } }

// ---------------------------------------------------------------- loop
let last = performance.now();
let hudAcc = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const tilt = input.update(dt);
  const w = app.world;
  if (w && app.state !== 'paused' && app.state !== 'loading') {
    const live = app.state === 'play' || app.state === 'menu';
    const events = stepWorld(w, live ? tilt : 0, dt);
    handleEvents(events);
    if (app.state === 'play') {
      if (w.dog.state === 'play') app.levelT += dt;
      if (app.introT > 0) {
        app.introT -= dt;
        if (app.introT < 0.6 || (Math.abs(tilt) > 0.6 && app.introT < 2.0)) $('#intro').classList.add('fade');
        if (app.introT <= 0) $('#intro').classList.add('hidden');
      }
      if (app.missT > 0) { app.missT -= dt; if (app.missT <= 0) startLevel(app.level, true); }
      if (app.dunkT > 0) { app.dunkT -= dt; if (app.dunkT <= 0) finishLevel(); }
    }
    sfx.slide(w.dog.vx, w.dog.grounded && w.dog.state === 'play');
    fx.update(dt, w);
    const target = targetCam(false);
    app.cam.y += (target - app.cam.y) * (1 - Math.exp(-5 * dt));
  } else {
    sfx.slide(0, false);
  }
  if (w) renderer.draw(w, app.cam, fx, { debug: DEBUG, pointer: app.state === 'play' });
  hudAcc += dt;
  if (hudAcc > 0.1) {
    hudAcc = 0;
    if (app.state === 'play') $('#hud-time').textContent = fmt(app.levelT);
    if (app.overlay === 'settings') updateTiltReadout();
  }
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- buttons
function on(id, fn) {
  $(id).addEventListener('click', (e) => { e.stopPropagation(); sfx.unlock(); sfx.click(); fn(e); });
}

let settingsBack = 'menu';
let levelsBack = 'menu';

on('#btn-play', async () => {
  await prepareControls();
  const next = Math.min(save.unlocked - 1, LEVELS.length - 1);
  startLevel(next);
});
on('#btn-levels', () => { levelsBack = 'menu'; openLevels(); });
on('#btn-settings', () => { settingsBack = 'menu'; openSettings(); });
on('#btn-pause', () => pause());
on('#btn-retry', () => { if (app.state === 'play') startLevel(app.level, true); });
on('#btn-resume', () => resume());
on('#btn-p-retry', () => startLevel(app.level, true));
on('#btn-p-levels', () => { levelsBack = 'pause'; openLevels(); });
on('#btn-p-settings', () => { settingsBack = 'pause'; openSettings(); });
on('#btn-p-menu', () => goMenu());
on('#btn-next', () => { if (app.level >= LEVELS.length - 1) goMenu(); else startLevel(app.level + 1); });
on('#btn-again', () => startLevel(app.level));
on('#btn-r-menu', () => { levelsBack = 'result'; openLevels(); });

for (const b of document.querySelectorAll('[data-back]')) {
  b.addEventListener('click', (e) => {
    e.stopPropagation(); sfx.click();
    const from = b.closest('.screen').id;
    const back = from === 'settings' ? settingsBack : levelsBack;
    if (back === 'menu') { if (app.state !== 'menu') goMenu(); else show('menu'); }
    else show(back);
  });
}

function pause() {
  if (app.state !== 'play') return;
  app.state = 'paused';
  show('pause');
}
function resume() {
  if (app.state !== 'paused') return;
  app.state = 'play';
  show(null);
}

function openLevels() {
  const grid = $('#level-grid');
  grid.innerHTML = '';
  LEVELS.forEach((lv, i) => {
    const b = document.createElement('button');
    const locked = i >= save.unlocked;
    const best = save.best[String(i)];
    b.className = 'lvl' + (locked ? ' locked' : '') + (best != null ? ' done' : '');
    b.innerHTML = `${i + 1}<span class="stars">${best != null ? starsHTML(save.stars[String(i)] || 1) : ''}</span><small>${best != null ? fmt(best) + 's' : locked ? 'locked' : '&nbsp;'}</small>`;
    b.title = lv.name;
    b.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (locked) { sfx.bonk(); toast('Dunk the dog in the levels before first'); return; }
      sfx.click();
      await prepareControls();
      startLevel(i);
    });
    grid.appendChild(b);
  });
  show('levels');
}

function openSettings() {
  for (const b of document.querySelectorAll('#seg-sens button')) b.classList.toggle('on', b.dataset.v === save.sens);
  $('#tg-invert').classList.toggle('on', save.invert);
  $('#tg-sound').classList.toggle('on', save.sound);
  $('#btn-reset').textContent = 'Reset';
  updateTiltReadout();
  show('settings');
}

function updateTiltReadout() {
  const el = $('#tilt-readout');
  if (input.gyroLive) {
    const v = Math.round(input.tilt * 100);
    el.textContent = `Tilt now: ${v > 0 ? 'right ' : v < 0 ? 'left ' : ''}${Math.abs(v)}%`;
  } else el.textContent = matchMedia('(pointer: coarse)').matches ? 'No tilt yet. Press Play to switch it on.' : 'On a computer: arrow keys slide the dog.';
}

for (const b of document.querySelectorAll('#seg-sens button')) {
  b.addEventListener('click', (e) => {
    e.stopPropagation(); sfx.click();
    save.sens = b.dataset.v; input.sens = save.sens; persist(); openSettings();
  });
}
on('#tg-invert', () => { save.invert = !save.invert; input.invert = save.invert; persist(); openSettings(); });
on('#tg-sound', () => { save.sound = !save.sound; sfx.setOn(save.sound); persist(); openSettings(); });
on('#btn-calibrate', async () => { await prepareControls(); input.calibrate(); toast('Got it: that angle now means "level"'); });
on('#btn-reset', () => {
  const b = $('#btn-reset');
  if (b.textContent !== 'Sure?') { b.textContent = 'Sure?'; return; }
  save.unlocked = 1; save.best = {}; save.stars = {}; persist();
  b.textContent = 'Done';
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
  else if (app.state !== 'loading') keepAwake();
});
window.addEventListener('resize', () => { if (renderer) layout(); });
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' || e.key === 'p') { if (app.state === 'play') pause(); else if (app.state === 'paused') resume(); }
  if (e.key === 'r' && app.state === 'play') startLevel(app.level, true);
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
  const jump = params.get('level');
  if (jump != null) {
    startLevel(parseInt(jump, 10) - 1);
  } else {
    goMenu();
  }
  requestAnimationFrame((t) => { last = t; frame(t); });
  window.__dtd = { app, input, LEVELS, startLevel };
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => { /* offline play is a bonus */ });
  }
})();
