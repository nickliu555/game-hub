/* Balloon Kart — every sound is made here, live. */
(function () {
  'use strict';
  let ctx, out, hiss, motors = null;
  function unlock() {
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    if (!ctx) {
      ctx = new C(); fresh();
      hiss = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = hiss.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  }
  /** A new mixer, leaving whatever was still ringing on the old one. */
  function fresh() { if (!ctx) return; if (out) out.disconnect(); out = ctx.createDynamicsCompressor(); out.threshold.value = -14; out.ratio.value = 5; out.connect(ctx.destination); motors = null; }
  const on = () => ctx && ctx.state === 'running';
  function fade(gain, t, vol, len, attack = 0.004) { gain.gain.setValueAtTime(0.0001, t); gain.gain.exponentialRampToValueAtTime(vol, t + attack); gain.gain.exponentialRampToValueAtTime(0.0001, t + len); }
  /** A tone sliding from one pitch to another. */
  function tone(from, to, len, vol, type = 'triangle', delay = 0) {
    if (!on()) return; const t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + len); fade(g, t, vol, len); o.connect(g).connect(out); o.start(t); o.stop(t + len + 0.02);
  }
  function noise(len, vol, from, to, kind = 'bandpass', q = 0.8, delay = 0) {
    if (!on()) return; const t = ctx.currentTime + delay, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = hiss; f.type = kind; f.Q.value = q; f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, to), t + len); fade(g, t, vol, len, 0.002);
    s.connect(f).connect(g).connect(out); s.start(t, Math.random() * 0.4); s.stop(t + len + 0.02);
  }
  const run = (notes, gap, len, vol, type) => notes.forEach((n, i) => tone(n, n, len, vol, type, i * gap));

  const play = {
    join() { run([660, 990], 0.09, 0.2, 0.16, 'sine'); },
    count() { tone(440, 440, 0.22, 0.2, 'square'); tone(220, 220, 0.22, 0.16, 'sine'); },
    go() { tone(880, 880, 0.55, 0.2, 'square'); tone(1320, 1320, 0.55, 0.12, 'triangle'); noise(0.5, 0.12, 900, 6000); },
    start() { noise(0.9, 0.14, 300, 5000); run([196, 294, 392, 587], 0.11, 0.3, 0.14, 'sawtooth'); },
    pop() { noise(0.09, 1, 3200, 900, 'bandpass', 0.5); noise(0.24, 0.5, 6000, 700, 'highpass', 0.4); tone(620, 70, 0.2, 0.7, 'sine'); tone(1500, 260, 0.34, 0.12, 'sawtooth', 0.05); },
    out() { noise(0.9, 0.7, 1400, 60, 'lowpass', 0.7); tone(190, 34, 0.9, 0.7, 'sine'); run([523, 415, 311, 208], 0.12, 0.3, 0.14, 'square'); },
    erupt() { noise(0.26, 0.26, 1300, 90, 'lowpass', 0.8); tone(120 + Math.random() * 60, 40, 0.22, 0.28, 'sine'); },
    boom() { noise(0.7, 0.75, 1800, 60, 'lowpass', 0.8); tone(150, 32, 0.6, 0.75, 'sine'); },
    tick() { tone(1250, 1250, 0.045, 0.05, 'square'); },
    pickup() { tone(420, 1250, 0.18, 0.14, 'triangle'); for (let i = 0; i < 8; i++) tone(900 + i % 3 * 180, 900 + i % 3 * 180, 0.045, 0.05, 'square', 0.1 + i * 0.09); },
    ready() { run([784, 1175, 1568], 0.06, 0.2, 0.13, 'triangle'); },
    disc() { tone(1700, 260, 0.26, 0.24, 'sawtooth'); noise(0.2, 0.16, 5000, 900); },
    bomb() { tone(240, 620, 0.22, 0.24, 'triangle'); noise(0.18, 0.16, 500, 1800); },
    spikes() { for (let i = 0; i < 4; i++) { tone(2600 + i * 420, 1900 + i * 500, 0.3, 0.09, 'triangle', i * 0.045); noise(0.09, 0.3, 7000, 3500, 'highpass', 0.7, i * 0.045); } tone(80, 620, 0.6, 0.24, 'sawtooth', 0.1); noise(0.6, 0.16, 400, 4000, 'bandpass', 0.8, 0.1); },
    ricochet() { tone(2300, 1300, 0.08, 0.08, 'triangle'); },
    bump(power = 10) { const v = Math.min(0.4, power / 50); noise(0.13, v, 700, 120, 'lowpass'); tone(130, 50, 0.13, v, 'sine'); },
    hurry() { run([988, 988, 988], 0.16, 0.1, 0.16, 'square'); },
    win() { run([523, 659, 784, 1047, 784, 1047, 1319], 0.12, 0.32, 0.18, 'triangle'); run([262, 330, 392, 523], 0.21, 0.5, 0.12, 'sawtooth'); },
    lose() { run([392, 370, 349, 262], 0.22, 0.4, 0.17, 'triangle'); },
  };

  /** One quiet motor per person driving; pitch follows speed. */
  function engines(karts) {
    if (!on()) return;
    if (!karts) { if (motors) { motors.forEach((m) => { m.g.gain.setTargetAtTime(0, ctx.currentTime, 0.08); m.o.stop(ctx.currentTime + 0.5); m.p.stop(ctx.currentTime + 0.5); }); motors = null; } return; }
    if (!motors || motors.size !== karts.length) {
      engines(null); motors = new Map();
      karts.forEach((k) => { const o = ctx.createOscillator(), p = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain(); o.type = 'sawtooth'; p.type = 'square'; f.type = 'lowpass'; g.gain.value = 0; o.connect(f); p.connect(f); f.connect(g).connect(out); o.start(); p.start(); motors.set(k.id, { o, p, f, g }); });
    }
    const t = ctx.currentTime, loud = 0.032 / Math.sqrt(karts.length);
    karts.forEach((k, i) => { const m = motors.get(k.id); if (!m) return; const s = Math.min(1.5, Math.abs(k.speed) / 19), hz = 46 + i * 3 + s * 82 + (k.over ? 34 : 0); m.o.frequency.setTargetAtTime(hz, t, 0.06); m.p.frequency.setTargetAtTime(hz * 0.502, t, 0.06); m.f.frequency.setTargetAtTime(210 + s * 620, t, 0.08); m.g.gain.setTargetAtTime(k.balloons ? loud * (0.55 + s * 0.6) : 0, t, 0.09); });
  }
  window.BalloonSound = { unlock, fresh, play, engines };
})();
