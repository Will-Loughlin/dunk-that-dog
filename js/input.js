// Tilt input: the phone's left/right tilt (gyro), with keyboard and touch fallbacks.

const SENS_DEG = { low: 38, medium: 27, high: 18 }; // degrees of tilt for full push

export class Input {
  constructor(target) {
    this.tilt = 0;          // -1..1 sent to the physics
    this.gamma = 0;         // smoothed raw tilt, degrees
    this.offset = 0;        // calibration
    this.hasGyro = false;
    this.gyroEvents = 0;
    this.sens = 'medium';
    this.invert = false;
    this.keys = { left: false, right: false };
    this.touch = 0;
    this.keyVal = 0;
    this.lastGyroAt = 0;

    this.onOrient = (e) => {
      if (e.gamma == null) return;
      this.gyroEvents++;
      this.lastGyroAt = performance.now();
      this.hasGyro = true;
      const angle = (screen.orientation && screen.orientation.angle) ?? window.orientation ?? 0;
      let g = e.gamma;
      if (angle === 180 || angle === -180) g = -g;
      // tipped back past vertical, left/right tilt reads the other way round
      if (e.beta != null && Math.abs(e.beta) > 90) g = -g;
      this.gamma += (g - this.gamma) * 0.4;
    };
    window.addEventListener('keydown', (e) => this.key(e, true));
    window.addEventListener('keyup', (e) => this.key(e, false));
    // touch / mouse: hold the left or right side of the screen
    const pts = new Map();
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
    window.addEventListener('deviceorientation', this.onOrient);
  }

  key(e, down) {
    if (down && e.target?.closest?.('input, textarea')) return; // typing in a text box, not steering
    const k = e.key;
    if (k === 'ArrowLeft' || k === 'a' || k === 'A') this.keys.left = down;
    else if (k === 'ArrowRight' || k === 'd' || k === 'D') this.keys.right = down;
    else return;
    e.preventDefault();
  }

  // iOS needs a tap before it will share motion data.
  async requestMotion() {
    const DOE = window.DeviceOrientationEvent;
    if (DOE && typeof DOE.requestPermission === 'function') {
      try {
        const res = await DOE.requestPermission();
        return res === 'granted';
      } catch (err) {
        return false;
      }
    }
    return true;
  }

  needsPermission() {
    const DOE = window.DeviceOrientationEvent;
    return !!(DOE && typeof DOE.requestPermission === 'function');
  }

  calibrate() { this.offset = this.gamma; }

  update(dt) {
    const kv = (this.keys.right ? 1 : 0) - (this.keys.left ? 1 : 0);
    // keys ramp in so taps give small nudges
    const rate = kv === 0 ? 10 : 5;
    this.keyVal += (kv - this.keyVal) * Math.min(1, rate * dt);
    let v = 0;
    const gyroLive = this.hasGyro && performance.now() - this.lastGyroAt < 1500;
    if (gyroLive) {
      let g = this.gamma - this.offset;
      const dead = 2;
      g = Math.abs(g) < dead ? 0 : g - Math.sign(g) * dead;
      let t = g / SENS_DEG[this.sens];
      t = Math.max(-1, Math.min(1, t));
      t = Math.sign(t) * Math.pow(Math.abs(t), 1.25);
      v = this.invert ? -t : t;
    }
    if (this.touch) v = this.touch;
    if (Math.abs(this.keyVal) > 0.02) v = this.keyVal;
    this.tilt = v;
    this.gyroLive = gyroLive;
    return v;
  }
}
