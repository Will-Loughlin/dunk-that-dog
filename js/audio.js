// Tiny synthesised sound effects (no audio files needed).

export class Sfx {
  constructor() {
    this.ctx = null;
    this.on = true;
    this.slideGain = null;
  }

  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.on ? 0.7 : 0;
    this.master.connect(this.ctx.destination);
    // looping noise for the bum slide
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
    const src = this.ctx.createBufferSource();
    src.buffer = buf; src.loop = true;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 0.8;
    this.slideFilter = bp;
    this.slideGain = this.ctx.createGain();
    this.slideGain.gain.value = 0;
    src.connect(bp); bp.connect(this.slideGain); this.slideGain.connect(this.master);
    src.start();
  }

  setOn(on) {
    this.on = on;
    if (this.master) this.master.gain.value = on ? 0.7 : 0;
  }

  slide(speed, grounded) {
    if (!this.slideGain) return;
    const t = this.ctx.currentTime;
    const v = grounded ? Math.min(1, Math.abs(speed) / 1500) : 0;
    this.slideGain.gain.setTargetAtTime(v * 0.16, t, 0.05);
    this.slideFilter.frequency.setTargetAtTime(500 + v * 1400, t, 0.05);
  }

  tone(type, f0, f1, dur, vol = 0.3, delay = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.05);
  }

  burst(dur, f0, f1, vol = 0.3, delay = 0, q = 1) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass'; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.master);
    s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }

  land(speed) {
    const v = Math.min(1, speed / 1800);
    this.tone('sine', 140 + v * 40, 55, 0.18, 0.25 + v * 0.35);
    this.burst(0.08, 600, 200, 0.12 + v * 0.2);
  }

  bonk() { this.tone('triangle', 520, 380, 0.16, 0.25); this.tone('sine', 1040, 900, 0.12, 0.1); }

  splash() {
    this.burst(0.5, 2600, 300, 0.45, 0, 0.7);
    for (let i = 0; i < 7; i++) this.tone('sine', 300 + Math.random() * 500, 900 + Math.random() * 600, 0.09, 0.14, 0.12 + i * 0.07);
    this.tone('triangle', 523, 523, 0.14, 0.18, 0.45);
    this.tone('triangle', 659, 659, 0.14, 0.18, 0.58);
    this.tone('triangle', 784, 784, 0.3, 0.2, 0.71);
  }

  miss() {
    this.tone('sawtooth', 330, 300, 0.28, 0.12);
    this.tone('sawtooth', 262, 220, 0.5, 0.12, 0.3);
  }

  // the finale: three confetti-cannon pops, a long rustle of paper and a little fanfare
  party() {
    for (const [at, vol] of [[0, 0.7], [0.95, 0.45], [1.85, 0.5]]) {
      this.tone('sine', 170, 36, 0.5, vol, at);
      this.burst(0.55, 3200, 380, vol * 0.6, at, 0.6);
    }
    for (let i = 0; i < 46; i++) this.burst(0.025 + Math.random() * 0.03, 2400 + Math.random() * 3600, 1600, 0.05 + Math.random() * 0.09, 0.12 + Math.random() * 3.2, 5);
    const notes = [523, 659, 784, 1047, 784, 1047, 1319];
    notes.forEach((f, i) => this.tone('triangle', f, f, i === notes.length - 1 ? 0.7 : 0.15, 0.15, 1.1 + i * 0.12));
  }

  click() { this.tone('square', 900, 700, 0.04, 0.06); }

  woof() {
    this.burst(0.09, 500, 300, 0.25, 0, 3);
    this.tone('sawtooth', 260, 170, 0.12, 0.12);
  }
}
