// Canvas drawing. Every sprite is drawn at ONE shared scale (k device px per world unit),
// so the pen line keeps the same weight everywhere. Sprites are only ever moved, rotated
// or mirrored, never stretched.

import { W, piecePose, cauldronGeom } from './physics.js';

const PAPER = '#e9e3d7';
const INK = '#28241f';
const SHADOW_OFF = [7, 10]; // world units, light from the top left
export const PEN = 4.2;     // world units: the drawn pen line width at the shared scale

// High quality downscale (halving steps) so thin pen lines don't break up.
function scaleImage(img, w, h) {
  let src = img, sw = img.width, sh = img.height;
  while (sw / 2 >= w * 1.0001 && sh / 2 >= h * 1.0001) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(sw / 2)); c.height = Math.max(1, Math.round(sh / 2));
    const x = c.getContext('2d');
    x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
    x.drawImage(src, 0, 0, c.width, c.height);
    src = c; sw = c.width; sh = c.height;
  }
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  const x = c.getContext('2d');
  x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
  x.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

function makeGrain(size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d');
  const d = x.createImageData(size, size);
  for (let i = 0; i < d.data.length; i += 4) {
    const v = Math.random();
    const n = v < 0.5 ? 0 : 255;
    d.data[i] = d.data[i + 1] = d.data[i + 2] = n;
    d.data[i + 3] = Math.random() * 10;
  }
  x.putImageData(d, 0, 0);
  // a few faint fibres
  x.strokeStyle = 'rgba(120,100,70,0.05)';
  x.lineWidth = 1;
  for (let i = 0; i < 40; i++) {
    const px = Math.random() * size, py = Math.random() * size, a = Math.random() * Math.PI;
    x.beginPath(); x.moveTo(px, py);
    x.quadraticCurveTo(px + Math.cos(a) * 8 + Math.random() * 6, py + Math.sin(a) * 8, px + Math.cos(a) * 18, py + Math.sin(a) * 18);
    x.stroke();
  }
  return c;
}

export class Renderer {
  constructor(canvas, assets) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.assets = assets;
    this.meta = assets.meta;
    this.scaled = {};
    this.grain = makeGrain();
    this.k = 1;
    this.chunks = [];
    this.pool = [];
  }

  // cssW/cssH: viewport; the game is a portrait column in the middle.
  resize(cssW, cssH, dpr) {
    this.dpr = dpr;
    this.cssW = cssW; this.cssH = cssH;
    const gw = Math.min(cssW, Math.round(cssH * 0.62));
    this.gw = gw; this.gx = Math.round((cssW - gw) / 2);
    this.canvas.width = Math.round(cssW * dpr);
    this.canvas.height = Math.round(cssH * dpr);
    this.canvas.style.width = cssW + 'px';
    this.canvas.style.height = cssH + 'px';
    const k = gw * dpr / W;
    if (Math.abs(k - this.k) > 1e-6 || !Object.keys(this.scaled).length) {
      this.k = k;
      this.prerender();
    }
    this.viewH = this.canvas.height / this.k; // world units visible
    this.grainPattern = this.ctx.createPattern(this.grain, 'repeat');
    if (this.world) this.buildStatic(this.world);
  }

  prerender() {
    const k = this.k;
    this.scaled = {};
    for (const [name, m] of Object.entries(this.meta.sprites)) {
      const img = this.assets.images[name];
      if (!img) continue;
      const s = { img: scaleImage(img, m.w * k, m.h * k), m };
      const sh = this.assets.images[name + '_shadow'];
      if (sh) s.shadow = scaleImage(sh, (m.w + 2 * m.shadowPad) * k, (m.h + 2 * m.shadowPad) * k);
      this.scaled[name] = s;
    }
  }

  setWorld(world) {
    this.world = world;
    this.buildStatic(world);
  }

  // Static pieces + title are drawn into tall strips ("chunks") at the shared scale.
  // The level is long, so only the strips near the camera exist at any time.
  buildStatic(world) {
    const k = this.k;
    const chunkPx = 1024;
    const chunkH = chunkPx / k;
    const total = world.H + 400;
    const n = Math.ceil(total / chunkH);
    const wpx = Math.round(W * k);
    if (this.poolW !== wpx) { this.pool = []; this.poolW = wpx; }
    for (const ch of this.chunks || []) if (ch.c) this.pool.push(ch.c);
    this.chunks = [];
    for (let i = 0; i < n; i++) this.chunks.push({ c: null, y0: i * chunkH, h: chunkH });
    this.chunkPx = chunkPx;
  }

  bakeChunk(ch) {
    const world = this.world, k = this.k;
    let c = this.pool.pop();
    if (!c) { c = document.createElement('canvas'); c.width = this.poolW; c.height = this.chunkPx; }
    const x = c.getContext('2d');
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, c.width, c.height);
    x.setTransform(k, 0, 0, k, 0, -ch.y0 * k);
    if (world.level.title && ch.y0 < 800) this.drawTitle(x, world);
    if (world.level.bare) { ch.c = c; return; } // the title screen: the title and nothing else
    for (const pc of world.pieces) {
      if (pc.kinematic) continue;
      const b = pc.bounds;
      if (b.y1 + 60 < ch.y0 || b.y0 - 60 > ch.y0 + ch.h) continue;
      this.drawPiece(x, pc, piecePose(pc, 0));
    }
    ch.c = c;
  }

  // Make the strips on (and just below) the screen; recycle the ones far away.
  updateChunks(cam) {
    const vh = this.viewH;
    let ahead = 1;
    for (const ch of this.chunks) {
      const top = ch.y0, bot = ch.y0 + ch.h;
      const onScreen = bot > cam.y && top < cam.y + vh;
      const near = bot > cam.y - vh * 0.5 && top < cam.y + vh * 1.8;
      if (!ch.c && (onScreen || (near && ahead-- > 0))) this.bakeChunk(ch);
      else if (ch.c && (bot < cam.y - vh * 1.5 || top > cam.y + vh * 3)) {
        if (this.pool.length < 4) this.pool.push(ch.c); else { ch.c.width = 0; ch.c.height = 0; }
        ch.c = null;
      }
    }
  }

  drawTitle(x, world) {
    const s = this.scaled.title;
    const tx = (W - s.m.w) / 2, ty = world.level.titleY ?? 20;
    this.drawSprite(x, s, tx + s.m.w / 2, ty + s.m.h / 2, s.m.w / 2, s.m.h / 2, -0.012, false);
  }

  // Draw a sprite with its shadow: (px,py) = world position of the sprite's pivot (ox,oy).
  drawSprite(x, s, px, py, ox, oy, rot, flip, shadow = true) {
    const k = this.k;
    const m = s.m;
    if (shadow && s.shadow) {
      x.save();
      x.translate(px + SHADOW_OFF[0], py + SHADOW_OFF[1]);
      x.rotate(rot);
      if (flip) x.scale(-1, 1);
      x.globalAlpha = 0.55;
      x.drawImage(s.shadow, -ox - m.shadowPad, -oy - m.shadowPad, m.w + 2 * m.shadowPad, m.h + 2 * m.shadowPad);
      x.restore();
    }
    x.save();
    x.translate(px, py);
    x.rotate(rot);
    if (flip) x.scale(-1, 1);
    x.drawImage(s.img, -ox, -oy, m.w, m.h);
    x.restore();
    void k;
  }

  drawPiece(x, pc, pose) {
    const s = this.scaled['block' + pc.t];
    this.drawSprite(x, s, pose.x, pose.y, pc.info.pivotX, pc.info.pivotY, pose.rot, pc.flip);
  }

  // ------------------------------------------------------------ per frame
  draw(world, cam, fx, opts = {}) {
    const ctx = this.ctx, k = this.k, dpr = this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // desk around the paper column (wide screens)
    ctx.fillStyle = '#cfc6b6';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    const ox = this.gx * dpr;
    const gwpx = Math.round(W * k);
    ctx.save();
    ctx.beginPath(); ctx.rect(ox, 0, gwpx, this.canvas.height); ctx.clip();
    ctx.fillStyle = PAPER;
    ctx.fillRect(ox, 0, gwpx, this.canvas.height);
    ctx.save();
    const gy = (((cam.y * k) % 256) + 256) % 256;
    ctx.translate(ox, -gy);
    ctx.fillStyle = this.grainPattern;
    ctx.fillRect(0, 0, gwpx, this.canvas.height + 512);
    ctx.restore();

    // static layer
    this.updateChunks(cam);
    for (const ch of this.chunks) {
      if (!ch.c) continue;
      const sy = (ch.y0 - cam.y) * k;
      if (sy > this.canvas.height || sy + ch.c.height < 0) continue;
      ctx.drawImage(ch.c, ox, Math.round(sy));
    }

    if (world.level.bare) { ctx.restore(); return; } // the title screen: just the title

    // world transform
    ctx.setTransform(k, 0, 0, k, ox, -cam.y * k);
    for (const pc of world.pieces) if (pc.kinematic) this.drawPiece(ctx, pc, pc.pose);

    this.drawWizard(ctx, world, fx);
    this.drawImpacts(ctx, fx);          // the burst sits behind whoever got hit
    this.drawGhouls(ctx, world, false); // looming: behind the dog, so you can still see him
    this.drawPatrols(ctx, world, cam);
    this.drawDog(ctx, world, fx);
    this.drawFists(ctx, world, cam);
    this.drawGhouls(ctx, world, true);  // swiping: in front
    fx.draw(ctx, world);
    if (opts.debug) this.drawDebug(ctx, world);
    ctx.restore();

    // off-screen pot pointer
    const g = world.cg;
    const rimScreen = (g.rimY - cam.y) * k;
    if (rimScreen > this.canvas.height + 10 && opts.pointer !== false) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const px = ox + g.mouthX * k, py = this.canvas.height - 14 * dpr;
      ctx.strokeStyle = INK; ctx.lineWidth = Math.max(1.5, PEN * k); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.fillStyle = '#fbf8f1';
      ctx.beginPath();
      ctx.moveTo(px, py + 8 * dpr); ctx.lineTo(px - 12 * dpr, py - 8 * dpr); ctx.lineTo(px + 12 * dpr, py - 7 * dpr); ctx.closePath();
      ctx.fill(); ctx.stroke();
    }
  }

  drawWizard(ctx, world, fx) {
    const wz = world.wz, s = this.scaled.wizard, m = s.m;
    const g = world.cg;
    const step = wz.walk * 0.018;
    const bob = -Math.abs(Math.sin(step)) * 7;
    const sway = Math.sin(step) * 0.018;
    const left = g.left, top = g.top + bob;
    // pivot at his feet under the pot
    const pvx = m.rim.cx, pvy = m.ground;
    this.drawSprite(ctx, s, left + pvx, top + pvy, pvx, pvy, sway, false);
    // bubbles in the brew
    fx.drawBubbles(ctx, world, left, top, sway);
    // steam sways gently, rooted at the rim
    const st = this.scaled.steam;
    ctx.save();
    ctx.translate(left + pvx, top + pvy);
    ctx.rotate(sway);
    ctx.translate(-pvx, -pvy);
    const rx = m.rim.cx, ry = m.rim.cy;
    ctx.translate(rx, ry);
    ctx.rotate(Math.sin(world.t * 1.3) * 0.035);
    ctx.translate(-rx, -ry);
    ctx.globalAlpha = 0.9;
    ctx.drawImage(st.img, st.m.x, st.m.y, st.m.w, st.m.h);
    ctx.restore();
  }

  drawDog(ctx, world, fx) {
    const dog = world.dog, s = this.scaled.dog, m = s.m;
    // tilt with the slope, wobble when sliding, lean into flight
    let target;
    if (dog.state === 'dunk') target = Math.sin(world.t * 6) * 0.08;
    else if (dog.grounded) {
      const slope = Math.atan2(dog.groundNx, -dog.groundNy);
      const sp = Math.min(1, Math.abs(dog.vx) / 900);
      target = slope + Math.sin(world.t * 26) * 0.06 * sp - dog.vx * 0.00004;
    } else target = Math.max(-0.5, Math.min(0.5, dog.vx * 0.00028)) + (dog.state === 'miss' ? dog.stateT * 3 : 0);
    dog.rot = (dog.rot ?? 0) + (target - (dog.rot ?? 0)) * 0.25;
    const flip = dog.facing > 0;
    if (dog.state === 'dunk') {
      const g = world.cg;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(g.mouthX - g.a - 400, g.rimY - 3000);
      ctx.lineTo(g.mouthX + g.a + 400, g.rimY - 3000);
      ctx.lineTo(g.mouthX + g.a + 400, g.rimY);
      ctx.lineTo(g.mouthX + g.a, g.rimY);
      ctx.ellipse(g.mouthX, g.rimY, g.a, g.b, 0, 0, Math.PI, false);
      ctx.lineTo(g.mouthX - g.a - 400, g.rimY);
      ctx.closePath();
      ctx.clip();
      this.drawSprite(ctx, s, dog.x, dog.y, m.body.x, m.body.y, dog.rot, flip, false);
      ctx.restore();
    } else {
      // just been hit: he flashes while nothing can touch him
      const flash = world.hurt > 0 && Math.floor(world.hurt * 12) % 2 === 1;
      if (flash) ctx.globalAlpha = 0.3;
      this.drawSprite(ctx, s, dog.x, dog.y, m.body.x, m.body.y, dog.rot, flip);
      ctx.globalAlpha = 1;
    }
    fx.drawDogExtras(ctx, world);
  }

  // Fists come out of the underside of their ceiling block: everything above that line is
  // clipped away, so the arm looks like it is punching out through the paper.
  drawFists(ctx, world, cam) {
    const s = this.scaled.fist;
    if (!s || !world.fists) return;
    const m = s.m, t = world.t;
    for (const f of world.fists) {
      if (f.ext < 0.5) continue;
      if (f.ceil + 500 < cam.y || f.ceil - 100 > cam.y + this.viewH) continue;
      let wx = 0, wr = 0, k = 0;
      if (f.state === 'warn') { k = f.q; wx = Math.sin(t * 47) * (2 + 7 * k); wr = Math.sin(t * 31 + 1) * (0.04 + 0.12 * k); }
      else if (f.state === 'windup') { k = 1; wx = Math.sin(t * 90) * 9; wr = Math.sin(t * 70) * 0.14; }
      ctx.save();
      const L = 420, edge = f.ceil + 1;
      ctx.beginPath();
      ctx.moveTo(f.x - L, edge - f.slope * L); ctx.lineTo(f.x + L, edge + f.slope * L);
      ctx.lineTo(f.x + L, edge + 1400); ctx.lineTo(f.x - L, edge + 1400);
      ctx.closePath(); ctx.clip();
      // pivot where the arm leaves the ceiling, so the wiggle rocks the knuckles
      this.drawSprite(ctx, s, f.x + wx, f.ceil, m.tip.x, m.tip.y - f.ext, wr, false);
      ctx.restore();
      if (k > 0) {
        // rattle marks either side, flickering
        ctx.save();
        ctx.lineWidth = PEN; ctx.strokeStyle = INK; ctx.lineCap = 'round';
        const flick = Math.floor(t * 16) % 2;
        const n = k > 0.55 ? 3 : 2;
        for (const side of [-1, 1]) {
          for (let i = 0; i < n; i++) {
            const x = f.x + side * (m.half + 34 + i * 28 + flick * 7);
            const y0 = f.ceil + 14 + i * 8, len = 30 + 34 * k - i * 8;
            ctx.beginPath(); ctx.moveTo(x, y0); ctx.quadraticCurveTo(x + side * 14, y0 + len / 2, x, y0 + len); ctx.stroke();
          }
        }
        ctx.restore();
      }
    }
  }

  // Ghouls swing in about the bottom of their drips, from just past each edge of the paper.
  drawGhouls(ctx, world, front) {
    const s = this.scaled.ghoul;
    if (!s || !world.ghouls) return;
    const m = s.m;
    for (const g of world.ghouls) {
      if (g.state === 'hide' || (g.state === 'loom') === front) continue;
      const px = g.side > 0 ? W + g.off : -g.off;
      this.drawSprite(ctx, s, px, g.py, m.pivot.x, m.pivot.y, g.side > 0 ? g.ang : -g.ang, g.side < 0);
    }
  }

  // Patrols hop up and down their ledge. The shadow stays on the ledge while it's in the air,
  // which is what makes the little hop read. Drawn facing left, flipped to head right.
  drawPatrols(ctx, world, cam) {
    const s = this.scaled.patrol;
    if (!s || !world.patrols) return;
    const m = s.m;
    for (const p of world.patrols) {
      if (p.y + 100 < cam.y || p.y - 500 > cam.y + this.viewH) continue;
      const flip = p.dir > 0;
      let rot = 0;
      if (p.state === 'hop') rot = p.dir * 0.13 * Math.sin(Math.PI * p.k);           // leans into each hop
      else if (p.state === 'turn') rot = Math.sin(p.st * 22) * 0.05;                  // a look round
      else if (p.st < 0) rot = Math.sin(p.st * 30) * 0.07;                            // just nipped the dog: a pleased wiggle
      // shadow on the ledge
      ctx.save();
      ctx.translate(p.x + SHADOW_OFF[0], p.y + SHADOW_OFF[1]);
      if (flip) ctx.scale(-1, 1);
      ctx.globalAlpha = 0.55 * (1 - 0.35 * (p.lift / Math.max(1, p.hopH)));
      ctx.drawImage(s.shadow, -m.feet.x - m.shadowPad, -m.feet.y - m.shadowPad, m.w + 2 * m.shadowPad, m.h + 2 * m.shadowPad);
      ctx.restore();
      this.drawSprite(ctx, s, p.x, p.y - p.lift, m.feet.x, m.feet.y, rot, flip, false);
    }
  }

  drawImpacts(ctx, fx) {
    const s = this.scaled.impact;
    if (!s) return;
    const m = s.m;
    for (const im of fx.impacts) {
      const k = im.t / im.life;
      ctx.save();
      ctx.globalAlpha = k > 0.6 ? 1 - (k - 0.6) / 0.4 : 1;
      const jit = k < 0.25 ? (Math.random() - 0.5) * 10 : 0; // a judder as it lands
      this.drawSprite(ctx, s, im.x + jit, im.y + jit * 0.5, m.centre.x, m.centre.y, im.rot + (k < 0.25 ? (Math.random() - 0.5) * 0.05 : 0), im.flip);
      ctx.restore();
    }
  }

  drawDebug(ctx, world) {
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,0,0,0.8)';
    for (const pc of world.pieces) {
      const p = pc.poly; ctx.beginPath(); ctx.moveTo(p[0], p[1]);
      for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
      ctx.closePath(); ctx.stroke();
    }
    const g = world.cg;
    ctx.strokeStyle = 'rgba(0,0,255,0.8)';
    ctx.beginPath(); ctx.moveTo(g.body[0], g.body[1]);
    for (let i = 2; i < g.body.length; i += 2) ctx.lineTo(g.body[i], g.body[i + 1]);
    ctx.closePath(); ctx.stroke();
    for (const lx of [g.mouthX - g.a, g.mouthX + g.a]) { ctx.beginPath(); ctx.arc(lx, g.rimY, world.lipR, 0, 7); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(255,120,0,0.9)';
    for (const f of world.fists || []) {
      ctx.strokeRect(f.x - 185, f.ceil, 370, f.floor - f.ceil);
      ctx.beginPath(); ctx.moveTo(f.x - f.half, f.ceil + f.reach); ctx.lineTo(f.x + f.half, f.ceil + f.reach); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(160,0,200,0.9)';
    const pm = this.meta.sprites.patrol;
    for (const p of world.patrols || []) {
      ctx.beginPath(); ctx.moveTo(p.b0, p.y + 8); ctx.lineTo(p.b1, p.y + 8); ctx.stroke();
      const b = { x: p.x + (pm.body.x - pm.feet.x) * (p.dir > 0 ? -1 : 1), y: p.y - p.lift + pm.body.y - pm.feet.y };
      ctx.beginPath(); ctx.arc(b.x, b.y, pm.body.r, 0, 7); ctx.stroke();
      ctx.strokeRect(p.surface.La, p.y - 30, p.surface.Lb - p.surface.La, 20);
    }
    ctx.strokeStyle = 'rgba(0,160,0,0.9)';
    for (const c of world.dog.circles) { ctx.beginPath(); ctx.arc(world.dog.x + c.ox, world.dog.y + c.oy, c.r, 0, 7); ctx.stroke(); }
  }
}

export { cauldronGeom, INK, PAPER };
