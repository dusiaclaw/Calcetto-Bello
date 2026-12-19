// Synthesized WebAudio sound for Calcetto Bello. No audio files.
export function createAudio() {
  let ctx = null, master = null, crowdGain = null, crowdSrc = null, noiseBuf = null;
  let muted = false, crowdLevel = 0;
  try { muted = localStorage.getItem('nd.muted') === '1'; } catch (_) {}
  const recent = new Map(); // type -> [timestamps]
  const MAX_VOICES = 3;

  function ensure() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.8;
      const comp = ctx.createDynamicsCompressor();
      master.connect(comp); comp.connect(ctx.destination);
      const len = ctx.sampleRate * 2;
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      startCrowd();
    } catch (_) { ctx = null; }
    return ctx;
  }
  function startCrowd() {
    crowdGain = ctx.createGain(); crowdGain.gain.value = 0;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 500; bp.Q.value = 0.5;
    crowdSrc = ctx.createBufferSource(); crowdSrc.buffer = noiseBuf; crowdSrc.loop = true;
    crowdSrc.connect(bp); bp.connect(lp); lp.connect(crowdGain); crowdGain.connect(master);
    crowdSrc.start();
    crowdGain.gain.value = crowdLevel * 0.15;
  }
  function unlock() {
    const c = ensure();
    if (c && c.state !== 'running') { try { c.resume(); } catch (_) {} }
  }
  function now() { return ctx.currentTime; }

  function noise(dur, { type = 'bandpass', f = 1000, f2 = null, q = 1, gain = 0.3, attack = 0.005, t0 = 0, curve = 'exp' } = {}) {
    const t = now() + t0;
    const s = ctx.createBufferSource(); s.buffer = noiseBuf;
    s.playbackRate.value = 0.8 + Math.random() * 0.4;
    const flt = ctx.createBiquadFilter(); flt.type = type; flt.frequency.setValueAtTime(f, t); flt.Q.value = q;
    if (f2 != null) flt.frequency.exponentialRampToValueAtTime(f2, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    if (curve === 'exp') g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    else { g.gain.setValueAtTime(gain, t + dur * 0.5); g.gain.linearRampToValueAtTime(0.0001, t + dur); }
    s.connect(flt); flt.connect(g); g.connect(master);
    s.start(t, Math.random() * 1.5, dur + 0.05);
  }
  function tone(type, f, f2, dur, gain, t0 = 0, attack = 0.004) {
    const t = now() + t0;
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t);
    if (f2 != null) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + dur + 0.05);
  }
  const clamp01 = v => Math.max(0, Math.min(1, +v || 0));

  function kick(power, light) {
    const p = clamp01(power);
    const v = (light ? 0.35 : 0.45) + p * 0.5;
    tone('sine', light ? 170 : 140, 50, 0.14 + p * 0.06, v);
    noise(0.03, { type: 'highpass', f: 2500, gain: v * 0.5 });
  }
  function whistleBlast(t0, dur) {
    const t = now() + t0;
    const trem = ctx.createOscillator(); trem.frequency.value = 28;
    const tg = ctx.createGain(); tg.gain.value = 0.25;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.22, t + 0.015);
    g.gain.setValueAtTime(0.22, t + dur - 0.03);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    trem.connect(tg); tg.connect(g.gain);
    for (const f of [2850, 3150]) {
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(f, t);
      o.frequency.linearRampToValueAtTime(f * 1.02, t + dur);
      o.connect(g); o.start(t); o.stop(t + dur + 0.05);
    }
    g.connect(master);
    trem.start(t); trem.stop(t + dur + 0.05);
  }

  const HANDLERS = {
    kick: e => kick(e.power, false),
    pass: () => kick(0.15, true),
    bounce: () => { tone('sine', 110, 55, 0.1, 0.3); noise(0.05, { type: 'lowpass', f: 600, gain: 0.12 }); },
    post: () => {
      for (const f of [880, 1320, 1975, 2630]) tone('triangle', f, f * 0.99, 0.5, 0.12);
      noise(0.02, { type: 'highpass', f: 3000, gain: 0.3 });
    },
    net: () => noise(0.35, { type: 'bandpass', f: 3500, f2: 900, q: 0.8, gain: 0.3, attack: 0.03 }),
    goal: () => {
      noise(2.6, { type: 'bandpass', f: 500, f2: 1100, q: 0.6, gain: 0.55, attack: 0.5, curve: 'lin' });
      noise(2.4, { type: 'bandpass', f: 1500, q: 0.7, gain: 0.2, attack: 0.6, curve: 'lin' });
      [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5].forEach((f, i) =>
        tone('square', f, null, i === 5 ? 0.45 : 0.11, 0.1, 0.08 + i * 0.1, 0.005));
    },
    whistle: e => {
      const k = e.kind;
      if (k === 'end') [0, 0.4, 0.8].forEach((t, i) => whistleBlast(t, i === 2 ? 0.7 : 0.28));
      else if (k === 'half') [0, 0.4].forEach(t => whistleBlast(t, 0.3));
      else whistleBlast(0, k === 'out' ? 0.18 : 0.45);
    },
    save: () => noise(0.9, { type: 'bandpass', f: 380, f2: 620, q: 1.2, gain: 0.35, attack: 0.2, curve: 'lin' }),
    tackle: () => noise(0.12, { type: 'bandpass', f: 1800, f2: 700, q: 0.9, gain: 0.3 }),
  };

  function play(events) {
    if (!events || !ctx || muted) { if (!ctx) ensure(); if (!ctx || muted) return; }
    if (ctx.state === 'suspended') { try { ctx.resume(); } catch (_) {} }
    const tnow = performance.now();
    for (const e of events) {
      const h = e && HANDLERS[e.type];
      if (!h) continue;
      let arr = recent.get(e.type);
      if (!arr) recent.set(e.type, arr = []);
      while (arr.length && tnow - arr[0] > 50) arr.shift();
      if (arr.length >= MAX_VOICES) continue;
      arr.push(tnow);
      try { h(e); } catch (_) {}
    }
  }
  function setCrowd(level) {
    crowdLevel = clamp01(level);
    if (!ctx) return;
    crowdGain.gain.setTargetAtTime(crowdLevel * 0.15, ctx.currentTime, 0.4);
  }
  function mute(b) {
    muted = !!b;
    try { localStorage.setItem('nd.muted', muted ? '1' : '0'); } catch (_) {}
    if (ctx) master.gain.setTargetAtTime(muted ? 0 : 0.8, ctx.currentTime, 0.02);
  }
  return { unlock, play, setCrowd, mute, isMuted: () => muted };
}
