// audio.js — every sound is synthesized with WebAudio: no files, no network.
// One job: make noise. Nothing here can crash the game if audio is missing.

export class AudioKit {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.ready = false;
  }

  init() {
    if (this.ctx || this.failed) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) { this.failed = true; return; }
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
      this.ready = true;
    } catch (e) {
      this.failed = true;
    }
  }

  resume() {
    this.init();
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.5;
  }

  // Granite on granite. Louder clacks for harder hits.
  clack(impact) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const vol = Math.min(0.9, 0.25 + impact * 0.28);
    // Two detuned square blips + a noise burst: stone-on-stone clatter.
    for (const [f, d, g] of [[520, 0.05, 0.6], [810, 0.035, 0.4], [1240, 0.02, 0.25]]) {
      const o = this.ctx.createOscillator();
      o.type = 'square';
      o.frequency.setValueAtTime(f * (0.9 + Math.random() * 0.2), t);
      const env = this.ctx.createGain();
      env.gain.setValueAtTime(vol * g, t);
      env.gain.exponentialRampToValueAtTime(0.001, t + d);
      o.connect(env).connect(this.master);
      o.start(t); o.stop(t + d + 0.02);
    }
    this.noise(t, 0.06, vol * 0.5, 3200);
  }

  // The broom: a looping filtered-noise whoosh while sweeping.
  sweepOn() {
    if (!this.ready || this.sweepNode) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf();
    src.loop = true;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.value = 1400;
    filt.Q.value = 0.8;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.16, t + 0.08);
    src.connect(filt).connect(g).connect(this.master);
    src.start(t);
    this.sweepNode = { src, g, filt };
  }

  sweepOff() {
    if (!this.sweepNode) return;
    const { src, g } = this.sweepNode;
    const t = this.ctx.currentTime;
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(g.gain.value, t);
    g.gain.linearRampToValueAtTime(0.0001, t + 0.12);
    try { src.stop(t + 0.16); } catch (e) {}
    this.sweepNode = null;
  }

  // Release of the stone at the hack.
  release() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.noise(t, 0.18, 0.18, 900, 'lowpass');
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(180, t);
    o.frequency.exponentialRampToValueAtTime(90, t + 0.16);
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.22, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    o.connect(env).connect(this.master);
    o.start(t); o.stop(t + 0.2);
  }

  // Hog line violation: a short buzz.
  hog() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(190, t);
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.2, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    o.connect(env).connect(this.master);
    o.start(t); o.stop(t + 0.3);
  }

  // End horn + crowd murmur when points land.
  horn(points) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(392, t);
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.28, t);
    env.gain.setValueAtTime(0.28, t + 0.5);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
    o.connect(env).connect(this.master);
    o.start(t); o.stop(t + 1.0);
    if (points > 0) {
      // A little crowd: filtered noise swelling behind the horn.
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf();
      src.loop = true;
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'bandpass'; filt.frequency.value = 700; filt.Q.value = 0.5;
      const g = this.ctx.createGain();
      const dur = Math.min(2.2, 0.8 + points * 0.45);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.1 * Math.min(1, points / 3), t + 0.25);
      g.gain.linearRampToValueAtTime(0.0001, t + dur);
      src.connect(filt).connect(g).connect(this.master);
      src.start(t);
      try { src.stop(t + dur + 0.1); } catch (e) {}
    }
  }

  // UI click.
  click() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'square';
    o.frequency.setValueAtTime(660, t);
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.1, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
    o.connect(env).connect(this.master);
    o.start(t); o.stop(t + 0.08);
  }

  noise(t, dur, vol, cutoff, type = 'highpass') {
    if (!this.ready) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf();
    const filt = this.ctx.createBiquadFilter();
    filt.type = type;
    filt.frequency.value = cutoff;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filt).connect(g).connect(this.master);
    src.start(t);
    try { src.stop(t + dur + 0.02); } catch (e) {}
  }

  noiseBuf() {
    if (this._nb) return this._nb;
    const len = Math.floor(this.ctx.sampleRate * 1.2);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this._nb = buf;
    return buf;
  }
}
