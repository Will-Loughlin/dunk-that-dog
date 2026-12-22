// The finale: confetti that blasts out of the cauldron and fills the whole screen.
//
// It runs on its own full-window canvas over the game (under the buttons and cards, so
// they stay readable) and works in screen pixels. Each bit of paper is a little flat card:
// it flies up almost unhindered, then air drag catches it, it tumbles (the flip shows its
// darker back), sways side to side and flutters down. Bits that reach the floor settle
// into a pile. A few long paper streamers are simulated as chains of points.

const COLOURS = [
  ['#e94b3c', '#a9352a'], // red
  ['#f6c142', '#c2952c'], // yellow
  ['#3b7dd8', '#285aa1'], // blue
  ['#42b36b', '#2e7f4c'], // green
  ['#ee6fae', '#b44c80'], // pink
  ['#8e62d9', '#6744a3'], // purple
  ['#fbf8f1', '#cfc7b6'], // paper
  ['#28241f', '#4a443c'], // ink
];
const NC = COLOURS.length;
const SHADES = COLOURS.flat();

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5; // roughly -1..1, bunched in the middle

export class Confetti {
  constructor(canvas, max = 4500) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.max = max;
    this.n = 0;
    const F = () => new Float32Array(max);
    Object.assign(this, {
      x: F(), y: F(), vx: F(), vy: F(), age: F(), w: F(), h: F(),
      rot: F(), vrot: F(), phi: F(), vphi: F(), sway: F(), drag: F(),
    });
    this.col = new Uint8Array(max);
    this.shade = new Uint8Array(max);
    this.order = new Uint16Array(max);
    this.streamers = [];
    this.events = [];
    this.t = 0;
    this.running = false;
    this.dirty = false;
    this.pile = document.createElement('canvas');
    this.pileCtx = this.pile.getContext('2d');
    this.origin = () => ({ x: this.W / 2, y: this.H * 0.8 });
    this.floorAt = () => this.H;
    this.onPop = null;
  }

  resize(w, h, dpr) {
    this.W = w; this.H = h; this.dpr = Math.min(dpr, 2);
    this.cv.width = Math.round(w * this.dpr); this.cv.height = Math.round(h * this.dpr);
    this.cv.style.width = w + 'px'; this.cv.style.height = h + 'px';
    this.pile.width = this.cv.width; this.pile.height = this.cv.height;
    this.size = Math.max(6, Math.min(15, Math.min(w, h) / 52));
    this.dirty = true;
  }

  get active() { return this.running || this.n > 0 || this.streamers.length > 0; }

  clear() {
    this.n = 0; this.streamers = []; this.events = []; this.running = false;
    this.pileCtx.setTransform(1, 0, 0, 1, 0, 0);
    this.pileCtx.clearRect(0, 0, this.pile.width, this.pile.height);
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.cv.width, this.cv.height);
  }

  // origin(): where the cauldron's mouth is on screen right now; floorAt(x): screen y of the floor.
  erupt(origin, floorAt) {
    this.clear();
    if (origin) this.origin = origin;
    if (floorAt) this.floorAt = floorAt;
    this.t = 0;
    this.running = true;
    this.events = [
      { at: 0.0, blast: 1100, streamers: 16, power: 1.15 },
      { at: 0.0, fountain: 2.6, rate: 850 },
      { at: 0.95, blast: 750, streamers: 10, power: 1.0 },
      { at: 1.85, blast: 850, streamers: 12, power: 1.1 },
    ];
  }

  spawn(count, power) {
    const o = this.origin();
    const H = this.H, s = this.size;
    // aim wider on wide screens so the corners fill up too
    const spread = 0.42 * Math.min(2.4, Math.max(1, (this.W / H) / 0.5));
    const wideP = this.W > H ? 0.4 : 0.18;
    for (let k = 0; k < count && this.n < this.max; k++) {
      const i = this.n++;
      const wide = Math.random() < wideP;
      const a = -Math.PI / 2 + (wide ? Math.sign(Math.random() - 0.5) * (0.5 + Math.random() * 0.7) * spread * 1.6 : gauss() * spread);
      const sp = H * (1.2 + Math.random() * 1.5) * power * (wide ? 0.8 : 1);
      this.x[i] = o.x + (Math.random() - 0.5) * s * 10;
      this.y[i] = o.y + (Math.random() - 0.5) * s * 2;
      this.vx[i] = Math.cos(a) * sp;
      this.vy[i] = Math.sin(a) * sp;
      this.age[i] = -Math.random() * 0.04;
      const strip = Math.random() < 0.65;
      this.w[i] = s * (0.7 + Math.random() * 0.8) * (strip ? 1.3 : 1);
      this.h[i] = strip ? this.w[i] * (0.32 + Math.random() * 0.2) : this.w[i] * (0.8 + Math.random() * 0.3);
      this.rot[i] = Math.random() * Math.PI * 2;
      this.vrot[i] = (Math.random() - 0.5) * 14;
      this.phi[i] = Math.random() * Math.PI * 2;
      this.vphi[i] = (6 + Math.random() * 12) * (Math.random() < 0.5 ? -1 : 1);
      this.sway[i] = Math.random() * Math.PI * 2;
      this.drag[i] = 0.8 + Math.random() * 0.5;
      this.col[i] = Math.random() < 0.06 ? 7 : Math.floor(Math.random() * (NC - 1));
    }
  }

  spawnStreamers(count, power) {
    const o = this.origin();
    const H = this.H, s = this.size;
    for (let k = 0; k < count; k++) {
      const a = -Math.PI / 2 + gauss() * 0.55;
      const sp = H * (1.5 + Math.random() * 1.1) * power;
      const n = 16, seg = s * (1.6 + Math.random() * 0.8);
      const pts = [];
      for (let j = 0; j < n; j++) {
        // the head flies first, the tail trails a little behind
        const lag = 1 - j * 0.035;
        const x = o.x + (Math.random() - 0.5) * s * 4, y = o.y + j * 0.5;
        pts.push({ x, y, px: x - Math.cos(a) * sp * lag / 60, py: y - Math.sin(a) * sp * lag / 60 });
      }
      this.streamers.push({ pts, seg, col: Math.floor(Math.random() * (NC - 2)), width: s * (0.38 + Math.random() * 0.2), age: 0 });
    }
  }

  update(dt) {
    if (!this.active) return;
    dt = Math.min(dt, 1 / 30);
    this.t += dt;
    // scheduled blasts and the fountain in between
    for (const e of this.events) {
      if (e.done || this.t < e.at) continue;
      if (e.blast) {
        this.spawn(e.blast, e.power);
        this.spawnStreamers(e.streamers, e.power);
        e.done = true;
        if (this.onPop) this.onPop(e.at === 0 ? 1 : 0.6);
      } else if (e.fountain) {
        const left = e.at + e.fountain - this.t;
        if (left <= 0) { e.done = true; continue; }
        e.acc = (e.acc || 0) + e.rate * dt * (0.4 + 0.6 * left / e.fountain);
        const k = Math.floor(e.acc); e.acc -= k;
        this.spawn(k, 0.5 + 0.45 * left / e.fountain);
      }
    }
    if (this.running && this.events.every(e => e.done)) this.running = false;

    const H = this.H, W = this.W;
    const g = H * 1.15;
    const dragMax = 40 / H, dragMin = 0.3 / H;
    const swayA = H * 0.9;
    const wind = Math.sin(this.t * 0.7) * H * 0.04;
    const pc = this.pileCtx, dpr = this.dpr;
    let i = 0;
    while (i < this.n) {
      const age = (this.age[i] += dt);
      if (age < 0) { i++; continue; }
      // flat side on to the air = more drag; air only really grabs it once the blast is spent
      this.phi[i] += this.vphi[i] * dt;
      this.rot[i] += this.vrot[i] * dt;
      const flat = Math.abs(Math.cos(this.phi[i]));
      const settle = smooth(0.22, 1.05, age);
      const c = (dragMin + dragMax * settle * (0.45 + 0.75 * flat)) * this.drag[i];
      let vx = this.vx[i], vy = this.vy[i];
      vy += g * dt;
      vx += (Math.sin(this.phi[i] * 0.5 + this.sway[i]) * swayA * settle + wind * settle) * dt;
      const sp = Math.sqrt(vx * vx + vy * vy);
      const f = 1 / (1 + c * sp * dt);
      vx *= f; vy *= f;
      this.vx[i] = vx; this.vy[i] = vy;
      this.x[i] += vx * dt; this.y[i] += vy * dt;
      // spin slows down with the drag too
      this.vrot[i] *= 1 - 0.6 * settle * dt;
      const x = this.x[i], y = this.y[i];
      if (x < -60 || x > W + 60) { this.kill(i); continue; }
      if (vy > 0 && age > 0.4) {
        const fy = this.floorAt(x) - Math.random() * this.size * 1.6;
        if (y >= fy) {
          // settle into the pile: drawn once, lying flat-ish
          const rc = Math.cos(this.rot[i]), rs = Math.sin(this.rot[i]);
          pc.setTransform(dpr * rc, dpr * rs * 0.4, -dpr * rs, dpr * rc * 0.4, dpr * x, dpr * fy);
          pc.fillStyle = SHADES[this.col[i] * 2 + (Math.random() < 0.3 ? 1 : 0)];
          pc.fillRect(-this.w[i] / 2, -this.h[i] / 2, this.w[i], this.h[i]);
          this.kill(i);
          continue;
        }
      }
      i++;
    }

    // streamers: verlet chains with drag
    for (const st of this.streamers) {
      st.age += dt;
      const settle = smooth(0.1, 0.9, st.age);
      const keep = 1 - (0.004 + 0.06 * settle);
      for (let j = 0; j < st.pts.length; j++) {
        const p = st.pts[j];
        const vx = (p.x - p.px) * keep, vy = (p.y - p.py) * keep;
        p.px = p.x; p.py = p.y;
        p.x += vx + (Math.sin(this.t * 3 + j * 0.7) * swayA * 0.25 * settle + wind) * dt * dt;
        p.y += vy + g * 0.55 * dt * dt * (j === 0 ? 1 : 1.05);
      }
      for (let it = 0; it < 3; it++) {
        for (let j = 1; j < st.pts.length; j++) {
          const a = st.pts[j - 1], b = st.pts[j];
          const dx = b.x - a.x, dy = b.y - a.y;
          const d = Math.sqrt(dx * dx + dy * dy) || 1e-3;
          const diff = (d - st.seg) / d * 0.5;
          a.x += dx * diff; a.y += dy * diff;
          b.x -= dx * diff; b.y -= dy * diff;
        }
      }
    }
    this.streamers = this.streamers.filter(st => st.pts.some(p => p.y < this.H + 40) && st.age < 9);
  }

  kill(i) {
    const j = --this.n;
    if (i === j) return;
    for (const k of ['x', 'y', 'vx', 'vy', 'age', 'w', 'h', 'rot', 'vrot', 'phi', 'vphi', 'sway', 'drag', 'col']) this[k][i] = this[k][j];
  }

  draw() {
    const ctx = this.ctx, dpr = this.dpr;
    if (!this.active && !this.dirty) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.cv.width, this.cv.height);
    this.dirty = this.active;
    ctx.drawImage(this.pile, 0, 0);
    // streamers behind the bits
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const st of this.streamers) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.strokeStyle = COLOURS[st.col][0];
      ctx.lineWidth = st.width;
      ctx.beginPath();
      const p = st.pts;
      ctx.moveTo(p[0].x, p[0].y);
      for (let j = 1; j < p.length - 1; j++) ctx.quadraticCurveTo(p[j].x, p[j].y, (p[j].x + p[j + 1].x) / 2, (p[j].y + p[j + 1].y) / 2);
      ctx.lineTo(p[p.length - 1].x, p[p.length - 1].y);
      ctx.stroke();
    }
    // bucket the bits by colour (front or back showing) so fillStyle changes rarely
    const n = this.n, counts = new Uint16Array(SHADES.length + 1);
    for (let i = 0; i < n; i++) {
      const s = this.col[i] * 2 + (Math.cos(this.phi[i]) < 0 ? 1 : 0);
      this.shade[i] = s; counts[s + 1]++;
    }
    for (let s = 1; s <= SHADES.length; s++) counts[s] += counts[s - 1];
    const pos = counts.slice(0, SHADES.length);
    for (let i = 0; i < n; i++) this.order[pos[this.shade[i]]++] = i;
    let cur = -1;
    for (let k = 0; k < n; k++) {
      const i = this.order[k];
      if (this.age[i] < 0) continue;
      if (this.shade[i] !== cur) { cur = this.shade[i]; ctx.fillStyle = SHADES[cur]; }
      const c = Math.cos(this.rot[i]), s = Math.sin(this.rot[i]);
      const f = Math.cos(this.phi[i]);
      const sx = Math.abs(f) < 0.12 ? 0.12 * Math.sign(f || 1) : f; // edge-on bits stay a sliver
      ctx.setTransform(dpr * c * sx, dpr * s * sx, -dpr * s, dpr * c, dpr * this.x[i], dpr * this.y[i]);
      ctx.fillRect(-this.w[i] / 2, -this.h[i] / 2, this.w[i], this.h[i]);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }
}
