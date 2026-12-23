// Every sound is synthesised, so there are no audio files to load.
export class Audio {
  constructor() { this.volume = 0.7; }

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = this.ctx = new AC();
    this.master = c.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(c.createDynamicsCompressor()).connect(c.destination);
    const buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    this.beds = {
      wind: this.#bedNoise(420, 1.2, 0.23), storm: this.#bedNoise(1100, 0.6, 0.4),
      drone: this.#bedTones([41, 43.5, 82.7], 'sawtooth', 130), orbit: this.#bedTones([55, 82.5, 110.6, 164.4], 'sine', 600),
      engine: this.#bedNoise(110, 0.8, 3), chase: this.#bedTones([98, 103.8, 146.8, 155.6], 'sawtooth', 700, 5.5),
    };
  }
  setPaused(p) { if (p) this.ctx?.suspend(); else this.ctx?.resume(); }
  setVolume(v) { this.volume = v; if (this.master) this.master.gain.value = v; }

  #bedNoise(freq, q, lfo) {
    const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), o = c.createOscillator(), og = c.createGain();
    s.buffer = this.noiseBuf; s.loop = true;
    f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    o.frequency.value = lfo; og.gain.value = freq * 0.45;
    o.connect(og).connect(f.frequency);
    g.gain.value = 0;
    s.connect(f).connect(g).connect(this.master);
    s.start(); o.start();
    return g;
  }
  #bedTones(freqs, type, cut, throb = 0.11) {
    const c = this.ctx, f = c.createBiquadFilter(), g = c.createGain(), t = c.createGain(), lfo = c.createOscillator(), lg = c.createGain();
    f.type = 'lowpass'; f.frequency.value = cut;
    for (const q of freqs) { const o = c.createOscillator(); o.type = type; o.frequency.value = q; o.connect(f); o.start(); }
    lfo.frequency.value = throb; lg.gain.value = 0.4; t.gain.value = 0.6;
    lfo.connect(lg).connect(t.gain); lfo.start();
    g.gain.value = 0;
    f.connect(t).connect(g).connect(this.master);
    return g;
  }
  // levels: { bed: gain }; beds that are not named fade out.
  ambience(levels) {
    if (!this.ctx) return;
    for (const [k, g] of Object.entries(this.beds)) g.gain.setTargetAtTime(levels[k] || 0, this.ctx.currentTime, 0.4);
  }

  tone(from, to, len, gain = 0.3, type = 'sine', delay = 0) {
    const c = this.ctx, t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, to), t + len);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + Math.min(0.02, len / 4));
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(this.out);
    o.start(t); o.stop(t + len);
  }
  hiss(freq, len, gain = 0.3, type = 'bandpass', to = freq, delay = 0) {
    const c = this.ctx, t = c.currentTime + delay, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noiseBuf;
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(to, t + len);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    s.connect(f).connect(g).connect(this.out);
    s.start(t, Math.random()); s.stop(t + len);
  }

  play(name, gain = 1, pan = 0) {
    if (!this.ctx || !SOUNDS[name] || gain < 0.01) return;
    const g = this.ctx.createGain(), p = this.ctx.createStereoPanner();
    g.gain.value = gain;
    p.pan.value = Math.max(-1, Math.min(1, pan));
    g.connect(p).connect(this.master);
    this.out = g;
    SOUNDS[name](this);
  }
}

const SOUNDS = {
  step: (a) => { a.hiss(280 + Math.random() * 120, 0.09, 0.35, 'lowpass'); },
  clank: (a) => { a.hiss(900, 0.05, 0.2); a.tone(190 + Math.random() * 40, 90, 0.09, 0.12, 'triangle'); },
  door: (a) => { a.hiss(240, 0.6, 0.6, 'bandpass', 900); a.tone(70, 48, 0.6, 0.35, 'sawtooth'); a.hiss(150, 0.15, 0.8, 'lowpass', 80, 0.5); },
  pickup: (a) => { a.tone(300, 520, 0.08, 0.2, 'square'); a.hiss(1800, 0.05, 0.15); },
  drop: (a) => { a.hiss(320, 0.14, 0.7, 'lowpass', 90); a.tone(160, 60, 0.14, 0.3, 'triangle'); },
  buy: (a) => { a.tone(660, 660, 0.09, 0.2, 'square'); a.tone(990, 990, 0.16, 0.2, 'square', 0.1); },
  scan: (a) => { a.tone(700, 1500, 0.22, 0.2); a.tone(1500, 1500, 0.3, 0.1, 'sine', 0.2); },
  swing: (a) => a.hiss(500, 0.25, 0.4, 'bandpass', 1600),
  hit: (a) => { a.tone(420, 180, 0.3, 0.4, 'triangle'); a.hiss(700, 0.1, 0.6, 'lowpass', 200); },
  heal: (a) => { a.hiss(3000, 0.4, 0.2); a.tone(440, 660, 0.4, 0.15); },
  flare: (a) => { a.hiss(2500, 1.2, 0.9, 'highpass', 600); a.tone(1800, 200, 0.6, 0.3, 'square'); },
  hurt: (a) => { a.tone(210, 90, 0.25, 0.5, 'sawtooth'); a.hiss(500, 0.18, 0.5, 'lowpass', 120); },
  engine: (a) => { a.hiss(90, 4, 1, 'lowpass', 260); a.tone(38, 70, 4, 0.5, 'sawtooth'); },
  heart: (a) => { a.tone(62, 38, 0.13, 0.8); a.tone(56, 34, 0.15, 0.6, 'sine', 0.2); },
  charge: (a) => { a.tone(120, 1400, 1.4, 0.25, 'sawtooth'); },
  bolt: (a) => { a.hiss(4000, 0.15, 1.2, 'highpass', 900); a.hiss(300, 2.2, 1.4, 'lowpass', 45, 0.05); },
  died: (a) => { a.tone(300, 28, 2.2, 0.5, 'sawtooth'); a.hiss(900, 1.5, 0.4, 'lowpass', 60); },
  alarm: (a) => { for (let i = 0; i < 3; i++) a.tone(520, 390, 0.35, 0.18, 'square', i * 0.45); },
  'lurker-call': (a) => { for (let i = 0; i < 5; i++) a.hiss(1400 + i * 120, 0.05, 0.4, 'bandpass', 900, i * 0.11 + Math.random() * 0.03); },
  'lurker-alert': (a) => { a.tone(900, 240, 0.9, 0.5, 'sawtooth'); a.tone(947, 251, 0.9, 0.4, 'sawtooth'); a.hiss(2200, 0.8, 0.5); },
  'lurker-hit': (a) => { a.hiss(1500, 0.2, 0.9, 'bandpass', 300); a.tone(300, 60, 0.3, 0.5, 'square'); },
  'husk-call': (a) => { a.tone(74, 52, 1.6, 0.6, 'sawtooth'); a.hiss(260, 1.6, 0.4, 'bandpass', 140); },
  'husk-alert': (a) => { a.tone(120, 210, 0.5, 0.7, 'sawtooth'); a.tone(210, 60, 0.9, 0.7, 'sawtooth', 0.45); a.hiss(500, 1.2, 0.7); },
  'husk-hit': (a) => { a.hiss(300, 0.3, 1.2, 'lowpass', 60); a.tone(90, 35, 0.4, 0.9, 'square'); },
  'statue-alert': (a) => { a.hiss(180, 0.7, 1.1, 'bandpass', 420); a.tone(48, 60, 0.7, 0.5, 'square'); },
  'statue-hit': (a) => { a.tone(700, 80, 0.25, 0.6, 'square'); a.hiss(200, 0.4, 1, 'lowpass'); },
  'skitter-call': (a) => { for (let i = 0; i < 9; i++) a.hiss(2600, 0.02, 0.3, 'bandpass', 2600, i * 0.05); },
  'skitter-alert': (a) => { for (let i = 0; i < 4; i++) a.tone(1400, 2100, 0.08, 0.2, 'sawtooth', i * 0.1); },
  'skitter-hit': (a) => { a.hiss(1800, 0.12, 0.7); a.tone(600, 300, 0.1, 0.3, 'sawtooth'); },
  'maw-call': (a) => { a.hiss(60, 2.2, 1.2, 'lowpass', 40); },
  'maw-alert': (a) => { a.hiss(70, 1.3, 1.6, 'lowpass', 240); a.tone(30, 75, 1.3, 0.9, 'sawtooth'); },
  'maw-hit': (a) => { a.hiss(500, 0.9, 1.6, 'lowpass', 60); a.tone(160, 40, 1, 0.9, 'sawtooth'); },
};
