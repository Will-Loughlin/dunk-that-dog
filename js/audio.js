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

  // ---- fists and ghouls
  rumble(level) { // one pulse of a fist rattling inside the ceiling
    this.burst(0.11, 160 + level * 90, 80, 0.12 + level * 0.2, 0, 1.6);
    this.tone('sine', 58 + level * 14, 44, 0.13, 0.12 + level * 0.18);
  }

  creak() { this.tone('sawtooth', 95, 70, 0.35, 0.07); this.burst(0.25, 700, 300, 0.06, 0.05, 4); }

  whoosh() { this.burst(0.16, 380, 2600, 0.28, 0, 1.4); }

  punch() {
    this.burst(0.06, 2200, 900, 0.45);
    this.tone('sine', 150, 38, 0.32, 0.75);
    this.tone('square', 110, 60, 0.1, 0.12);
    this.burst(0.22, 900, 140, 0.35, 0.03, 0.8);
    // little cartoon birdies
    [1568, 1319, 1568, 1175].forEach((f, i) => this.tone('sine', f, f * 0.97, 0.09, 0.06, 0.35 + i * 0.11));
  }

  thump() { this.tone('sine', 110, 45, 0.2, 0.4); this.burst(0.1, 700, 200, 0.2); }

  moan() {
    // a wobbly ghost "wooOOooo"
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(), lfo = this.ctx.createOscillator();
    const lg = this.ctx.createGain(), g = this.ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(210, t);
    o.frequency.linearRampToValueAtTime(290, t + 0.35);
    o.frequency.linearRampToValueAtTime(170, t + 0.95);
    lfo.frequency.value = 6.5; lg.gain.value = 14;
    lfo.connect(lg); lg.connect(o.frequency);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.13, t + 0.2);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.0);
    o.connect(g); g.connect(this.master);
    o.start(t); lfo.start(t); o.stop(t + 1.05); lfo.stop(t + 1.05);
  }

  knock() {
    this.burst(0.07, 1600, 500, 0.4);
    this.tone('triangle', 240, 120, 0.16, 0.3);
    this.tone('sine', 90, 50, 0.18, 0.35);
  }

  // a patrol touching down: a soft little pat, quieter the further away it is
  pat(vol = 1) {
    this.burst(0.05, 900, 400, 0.12 * vol, 0, 2);
    this.tone('sine', 190, 120, 0.07, 0.1 * vol);
  }

  // a patrol nipping the dog: a snappy yap and a bonk
  yip() {
    this.tone('sawtooth', 700, 1150, 0.06, 0.12);
    this.tone('sawtooth', 1100, 600, 0.09, 0.1, 0.06);
    this.burst(0.06, 1800, 600, 0.35, 0.02);
    this.tone('sine', 120, 55, 0.18, 0.32, 0.02);
  }

  click() { this.tone('square', 900, 700, 0.04, 0.06); }

  woof() {
    this.burst(0.09, 500, 300, 0.25, 0, 3);
    this.tone('sawtooth', 260, 170, 0.12, 0.12);
  }
}
