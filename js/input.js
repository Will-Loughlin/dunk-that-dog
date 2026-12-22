// Controls: hold the left or right side of the screen and the dog slides that way.
// A quick tap gives a small nudge; keep holding and it builds up to a full push, so you can
// creep up to an edge as well as race. (On a computer the arrow keys do the same.)
// `tilt` (-1..1) is what the physics reads: the page tips the way you're pressing.

export class Input {
  constructor(target) {
    this.tilt = 0;
    this.touch = 0;
    this.keys = { left: false, right: false };
    window.addEventListener('keydown', (e) => this.key(e, true));
    window.addEventListener('keyup', (e) => this.key(e, false));
    // every finger (or the mouse) counts: left half pushes left, right half pushes right
    const pts = this.pts = new Map();
    const upd = () => {
      let v = 0;
      for (const x of pts.values()) v += x < window.innerWidth / 2 ? -1 : 1;
      this.touch = Math.max(-1, Math.min(1, v));
    };
    target.addEventListener('pointerdown', (e) => { pts.set(e.pointerId, e.clientX); upd(); });
    target.addEventListener('pointermove', (e) => { if (pts.has(e.pointerId)) { pts.set(e.pointerId, e.clientX); upd(); } });
    const end = (e) => { pts.delete(e.pointerId); upd(); };
    target.addEventListener('pointerup', end);
    target.addEventListener('pointercancel', end);
    target.addEventListener('pointerleave', end);
    // a finger lifted while a screen was covering the game shouldn't leave him sliding
    window.addEventListener('blur', () => { pts.clear(); upd(); this.keys.left = this.keys.right = false; });
  }

  key(e, down) {
    if (down && e.target?.closest?.('input, textarea')) return; // typing in a text box, not steering
    const k = e.key;
    if (k === 'ArrowLeft' || k === 'a' || k === 'A') this.keys.left = down;
    else if (k === 'ArrowRight' || k === 'd' || k === 'D') this.keys.right = down;
    else return;
    e.preventDefault();
  }

  // let go of everything (e.g. when a menu opens over the game)
  release() { this.pts.clear(); this.touch = 0; this.keys.left = this.keys.right = false; this.tilt = 0; }

  update(dt) {
    const keys = (this.keys.right ? 1 : 0) - (this.keys.left ? 1 : 0);
    const want = Math.max(-1, Math.min(1, this.touch || keys));
    // builds up while held, swings round quickly, and drops off fast when you let go
    const rate = want === 0 ? 12 : want * this.tilt < 0 ? 16 : 8;
    this.tilt += (want - this.tilt) * Math.min(1, rate * dt);
    if (want === 0 && Math.abs(this.tilt) < 0.01) this.tilt = 0;
    return this.tilt;
  }
}
