// Engine, nitro and countdown sounds, synthesised with Web Audio.
let ctx, master, engine, sub, filter, engineGain, noiseGain;
let muted = false;

export function initAudio() {
  if (ctx) return ctx.resume();
  ctx = new AudioContext();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.5;
  master.connect(ctx.destination);

  filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  engineGain = ctx.createGain();
  engineGain.gain.value = 0;
  filter.connect(engineGain).connect(master);
  engine = ctx.createOscillator();
  engine.type = 'sawtooth';
  sub = ctx.createOscillator();
  sub.type = 'square';
  engine.connect(filter);
  sub.connect(filter);
  engine.start();
  sub.start();

  const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const noise = ctx.createBufferSource();
  noise.buffer = buffer;
  noise.loop = true;
  noiseGain = ctx.createGain();
  noiseGain.gain.value = 0;
  noise.connect(noiseGain).connect(master);
  noise.start();
}

export function engineSound(speed, gas, boosting, on) {
  if (!ctx) return;
  const t = ctx.currentTime;
  // Fake gears: pitch climbs, drops, climbs again.
  const s = Math.min(Math.abs(speed) / 90, 1) * 5;
  const gear = Math.min(Math.floor(s), 4);
  const hz = 48 + gear * 9 + (s - gear) * 70;
  engine.frequency.setTargetAtTime(hz, t, 0.05);
  sub.frequency.setTargetAtTime(hz / 2, t, 0.05);
  filter.frequency.setTargetAtTime(350 + Math.abs(speed) * 14 + (gas ? 500 : 0), t, 0.08);
  engineGain.gain.setTargetAtTime(on ? (gas ? 0.16 : 0.08) : 0, t, 0.1);
  noiseGain.gain.setTargetAtTime(on && boosting ? 0.18 : 0, t, 0.08);
}

export function beep(hz, length = 0.18) {
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.frequency.value = hz;
  gain.gain.setValueAtTime(0.3, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + length);
  osc.connect(gain).connect(master);
  osc.start();
  osc.stop(ctx.currentTime + length);
}

export function toggleMute() {
  muted = !muted;
  if (master) master.gain.value = muted ? 0 : 0.5;
}
