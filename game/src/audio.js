// Emberfall Tactics — synthesized WebAudio SFX. No audio assets, no network.
"use strict";

const Sfx = (() => {
  let ctx = null, muted = false;
  function ensure() {
    if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* silent */ } }
    if (ctx && ctx.state === "suspended") ctx.resume();
    return ctx;
  }
  function tone(freq, dur, type = "sine", vol = 0.16, slideTo = null, delay = 0) {
    if (muted || !ctx) return; // ctx only created in unlock() after a gesture
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t + dur);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t); osc.stop(t + dur + 0.02);
  }
  function noise(dur, vol = 0.12, freq = 900, delay = 0) {
    if (muted || !ctx) return; // ctx only created in unlock() after a gesture
    const t = ctx.currentTime + delay;
    const len = Math.max(1, (ctx.sampleRate * dur) | 0);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource(); src.buffer = buf;
    const filter = ctx.createBiquadFilter(); filter.type = "bandpass"; filter.frequency.value = freq;
    const gain = ctx.createGain(); gain.gain.value = vol;
    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(t);
  }
  return {
    get muted() { return muted; },
    toggle() { muted = !muted; return muted; },
    unlock() { ensure(); },
    select() { tone(660, 0.07, "triangle", 0.08); },
    step() { noise(0.05, 0.05, 500); },
    swing() { noise(0.14, 0.1, 1600); tone(320, 0.12, "sawtooth", 0.03, 120); },
    bow() { tone(880, 0.1, "triangle", 0.07, 1400); noise(0.08, 0.05, 2400); },
    hit() { noise(0.16, 0.2, 700); tone(140, 0.18, "square", 0.1, 60); },
    crit() { noise(0.22, 0.24, 1100); tone(1180, 0.22, "square", 0.09, 240); tone(90, 0.3, "sine", 0.2, 45); },
    miss() { noise(0.12, 0.07, 2000); },
    fire() { noise(0.45, 0.2, 420); tone(220, 0.4, "sawtooth", 0.06, 60); },
    heal() { [523, 659, 784].forEach((f, i) => tone(f, 0.28, "sine", 0.1, null, i * 0.09)); },
    death() { tone(300, 0.5, "triangle", 0.14, 55); noise(0.35, 0.1, 350); },
    turn() { tone(440, 0.14, "triangle", 0.1); tone(587, 0.18, "triangle", 0.1, null, 0.12); },
    victory() { [392, 523, 659, 784, 1046].forEach((f, i) => tone(f, 0.42, "triangle", 0.13, null, i * 0.13)); },
    defeat() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.5, "triangle", 0.13, null, i * 0.18)); },
  };
})();
