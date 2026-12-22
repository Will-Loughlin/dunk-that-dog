// Little hand-drawn effects: splashes, dust, speed lines, bubbles and shouty words.
// Everything is stroked with the same pen width as the drawings.

import { PEN, INK } from './render.js';

const CARD = '#fbf8f1';

export class FX {
  constructor() {
    this.parts = [];
    this.words = [];
    this.bubbles = [];
    this.impacts = []; // the drawn impact burst; the renderer draws these with the sprite
    this.dustT = 0;
  }

  reset() { this.parts = []; this.words = []; this.bubbles = []; this.impacts = []; }

  impact(x, y, rot = 0, life = 0.55) {
    this.impacts.push({ x, y, rot, t: 0, life, flip: Math.random() < 0.5 });
  }

  // bits of ceiling shaken loose by a fist
  speck(x, y) {
    this.parts.push({ kind: 'speck', x, y, vx: (Math.random() - 0.5) * 60, vy: 40 + Math.random() * 80,
      r: 6 + Math.random() * 7, life: 0.5 + Math.random() * 0.3, t: 0, g: 2200, a: Math.random() * 3, spin: (Math.random() - 0.5) * 12 });
  }

  // seeing stars after a punch
  dizzy(x, y) {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      this.parts.push({ kind: 'star', x: x + Math.cos(a) * 120, y: y + Math.sin(a) * 40, vx: -Math.sin(a) * 160, vy: Math.cos(a) * 50 - 30,
        r: 16 + Math.random() * 8, life: 1.3, t: 0, g: 0, spin: 5 });
    }
  }

  splash(x, y, n = 26) {
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2;
      const sp = 500 + Math.random() * 1100;
      this.parts.push({ kind: 'drop', x: x + (Math.random() - 0.5) * 160, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        r: 9 + Math.random() * 16, life: 1.1 + Math.random() * 0.5, t: 0, g: 2600 });
    }
    for (let i = 0; i < 8; i++) {
      const a = Math.random() * Math.PI * 2;
      this.parts.push({ kind: 'star', x: x + (Math.random() - 0.5) * 300, y: y - 120 - Math.random() * 220, vx: Math.cos(a) * 80, vy: -60 - Math.random() * 90,
        r: 18 + Math.random() * 16, life: 1.4, t: 0, g: 0, spin: (Math.random() - 0.5) * 4 });
    }
  }

  dust(x, y, dir) {
    this.parts.push({ kind: 'puff', x: x + (Math.random() - 0.5) * 30, y: y - 10, vx: -dir * (60 + Math.random() * 90), vy: -40 - Math.random() * 60,
      r: 10 + Math.random() * 12, life: 0.5 + Math.random() * 0.3, t: 0, g: -40 });
  }

  thud(x, y) {
    for (let i = 0; i < 6; i++) {
      const dir = i < 3 ? -1 : 1;
      this.parts.push({ kind: 'puff', x: x + dir * (40 + Math.random() * 50), y: y - 8, vx: dir * (120 + Math.random() * 140), vy: -50 - Math.random() * 70,
        r: 12 + Math.random() * 12, life: 0.45 + Math.random() * 0.25, t: 0, g: -60 });
    }
  }

  word(text, x, y, opts = {}) {
    this.words.push({ text, x, y, t: 0, life: opts.life ?? 1.4, size: opts.size ?? 150, rise: opts.rise ?? 120, rot: (Math.random() - 0.5) * 0.12 });
  }

  update(dt, world) {
    for (const p of this.parts) {
      p.t += dt;
      p.vy += p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.spin) p.a = (p.a || 0) + p.spin * dt;
    }
    this.parts = this.parts.filter(p => p.t < p.life);
    for (const im of this.impacts) im.t += dt;
    this.impacts = this.impacts.filter(im => im.t < im.life);
    for (const w of this.words) w.t += dt;
    this.words = this.words.filter(w => w.t < w.life);
    // dust while bum sliding fast
    const dog = world.dog;
    if (dog.state === 'play' && dog.grounded && Math.abs(dog.vx) > 450) {
      this.dustT -= dt * Math.abs(dog.vx) / 600;
      if (this.dustT <= 0) {
        this.dustT = 0.09;
        this.dust(dog.x, dog.y + dog.circles[0].r, Math.sign(dog.vx));
      }
    }
    // bubbles in the brew
    if (Math.random() < dt * 3.2) {
      this.bubbles.push({ u: (Math.random() - 0.5) * 1.5, v: (Math.random() - 0.3) * 0.8, r: 6 + Math.random() * 10, t: 0, life: 0.6 + Math.random() * 0.6 });
    }
    for (const b of this.bubbles) b.t += dt;
    this.bubbles = this.bubbles.filter(b => b.t < b.life);
  }

  drawBubbles(ctx, world, left, top, sway) {
    const rim = world.meta.sprites.wizard.rim;
    ctx.save();
    ctx.lineWidth = PEN; ctx.strokeStyle = INK;
    for (const b of this.bubbles) {
      const k = b.t / b.life;
      const r = b.r * (k < 0.8 ? k / 0.8 : 1);
      const x = left + rim.cx + b.u * rim.a * 0.55;
      const y = top + rim.cy + b.v * rim.b * 0.55 - k * 10 + sway * 0;
      if (k > 0.85) {
        // pop
        for (let i = 0; i < 4; i++) {
          const a = i * Math.PI / 2 + 0.6;
          ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8);
          ctx.lineTo(x + Math.cos(a) * r * 1.5, y + Math.sin(a) * r * 1.5); ctx.stroke();
        }
      } else {
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
      }
    }
    ctx.restore();
  }

  drawDogExtras(ctx, world) {
    const dog = world.dog;
    if (dog.state !== 'play') return;
    const sp = Math.abs(dog.vx);
    if (sp > 900) {
      // speed lines behind him
      ctx.save();
      ctx.lineWidth = PEN; ctx.strokeStyle = INK; ctx.lineCap = 'round';
      const dir = Math.sign(dog.vx);
      const len = Math.min(140, (sp - 900) * 0.25 + 40);
      const r = dog.circles[0].r;
      for (let i = 0; i < 3; i++) {
        const yy = dog.y - r * 0.8 + i * r * 0.55 + Math.sin(world.t * 40 + i) * 4;
        const x0 = dog.x - dir * (r * 1.1 + i * 18);
        ctx.beginPath(); ctx.moveTo(x0, yy); ctx.lineTo(x0 - dir * len, yy + (i - 1) * 6); ctx.stroke();
      }
      ctx.restore();
    }
  }

  draw(ctx, world) {
    ctx.save();
    ctx.lineWidth = PEN; ctx.strokeStyle = INK; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const p of this.parts) {
      const k = p.t / p.life;
      ctx.globalAlpha = k > 0.75 ? 1 - (k - 0.75) / 0.25 : 1;
      if (p.kind === 'drop') {
        // teardrop pointing along its motion
        const a = Math.atan2(p.vy, p.vx);
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(a);
        ctx.beginPath();
        ctx.moveTo(p.r * 1.9, 0);
        ctx.quadraticCurveTo(p.r * 0.6, -p.r, 0, -p.r * 0.95);
        ctx.arc(0, 0, p.r * 0.95, -Math.PI / 2, Math.PI / 2, true);
        ctx.quadraticCurveTo(p.r * 0.6, p.r, p.r * 1.9, 0);
        ctx.fillStyle = CARD; ctx.fill(); ctx.stroke();
        ctx.restore();
      } else if (p.kind === 'speck') {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a || 0);
        ctx.beginPath(); ctx.moveTo(-p.r, 0); ctx.lineTo(p.r * 0.4, -p.r * 0.5); ctx.lineTo(p.r, p.r * 0.3); ctx.stroke();
        ctx.restore();
      } else if (p.kind === 'puff') {
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (0.6 + k * 0.8), 0, Math.PI * 2); ctx.stroke();
      } else if (p.kind === 'star') {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a || 0);
        ctx.beginPath();
        for (let i = 0; i < 10; i++) {
          const rr = i % 2 ? p.r * 0.45 : p.r;
          const a = i * Math.PI / 5 - Math.PI / 2;
          ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rr, Math.sin(a) * rr);
        }
        ctx.closePath(); ctx.fillStyle = CARD; ctx.fill(); ctx.stroke();
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
    for (const w of this.words) {
      const k = w.t / w.life;
      const pop = k < 0.12 ? 0.6 + (k / 0.12) * 0.4 : 1; // grows in by drawing larger font sizes
      ctx.save();
      ctx.globalAlpha = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
      ctx.translate(w.x, w.y - k * w.rise);
      ctx.rotate(w.rot);
      ctx.font = `${Math.round(w.size * pop)}px "Patrick Hand", "Comic Sans MS", cursive`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = PEN * 2.4; ctx.strokeStyle = CARD; ctx.strokeText(w.text, 0, 0);
      ctx.fillStyle = INK; ctx.fillText(w.text, 0, 0);
      ctx.restore();
    }
    ctx.restore();
  }
}
