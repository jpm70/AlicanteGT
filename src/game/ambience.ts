/**
 * Sonido ambiente y radio, todo sintetizado con Web Audio (sin ficheros):
 * gaviotas junto al puerto y las playas, murmullo de gente en las plazas, campanas cerca de las iglesias y martillo neumático en las obras;
 * y una radio con tres emisoras generativas.
 */
import { toLocal } from '../world/geo';
import type { TramSound } from '../world/trams';

interface Spot { x: number; z: number; r: number }
const sp = (lat: number, lng: number, r: number): Spot => { const l = toLocal(lat, lng); return { x: l.x, z: l.z, r }; };

const GULLS = [sp(38.3395, -0.4785, 520), sp(38.3470, -0.4740, 450), sp(38.3370, -0.4930, 350)];   // puerto, Postiguet, Babel
const CROWD = [sp(38.34325, -0.48303, 140), sp(38.34758, -0.48655, 110), sp(38.34753, -0.48327, 90), sp(38.34625, -0.49104, 110)];
const BELLS = [sp(38.34537, -0.48285, 650), sp(38.34599, -0.47859, 600)];
const WORKS = [sp(38.3478, -0.4952, 160), sp(38.3513, -0.4838, 140)];

const near = (list: Spot[], x: number, z: number) => {
  let best = 0;
  for (const s of list) best = Math.max(best, Math.max(0, 1 - Math.hypot(s.x - x, s.z - z) / s.r));
  return best;
};

export class Ambience {
  private crowdG: GainNode; private worksG: GainNode;
  private nextGull = 4; private nextBell = 30; private t = 0; private worksT = 0;
  private noiseBuf: AudioBuffer;

  constructor(private ctx: AudioContext, private out: AudioNode) {
    const len = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // murmullo: ruido de banda media con lenta modulación de volumen
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 520; bp.Q.value = 0.8;
    this.crowdG = ctx.createGain(); this.crowdG.gain.value = 0;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.35; const lg = ctx.createGain(); lg.gain.value = 0.25;
    const mod = ctx.createGain(); mod.gain.value = 0.75; lfo.connect(lg); lg.connect(mod.gain);
    src.connect(bp); bp.connect(mod); mod.connect(this.crowdG); this.crowdG.connect(out); src.start(); lfo.start();
    this.worksG = ctx.createGain(); this.worksG.gain.value = 0; this.worksG.connect(out);
    // rodar del tranvía: ruido grave (ruedas en el carril) con un zumbido de motor que sube con la velocidad
    const ts = ctx.createBufferSource(); ts.buffer = this.noiseBuf; ts.loop = true;
    const tl = ctx.createBiquadFilter(); tl.type = 'lowpass'; tl.frequency.value = 260;
    this.tramHum = ctx.createOscillator(); this.tramHum.type = 'triangle'; this.tramHum.frequency.value = 90;
    const hg = ctx.createGain(); hg.gain.value = 0.25;
    this.tramG = ctx.createGain(); this.tramG.gain.value = 0;
    ts.connect(tl); tl.connect(this.tramG); this.tramHum.connect(hg); hg.connect(this.tramG); this.tramG.connect(out);
    ts.start(); this.tramHum.start();
  }

  private tramG: GainNode; private tramHum: OscillatorNode;

  /** Campana del TRAM: dos toques metálicos y brillantes («tin-tin»), más flojos con la distancia. */
  private tramBell(vol: number) {
    const ctx = this.ctx, now = ctx.currentTime;
    for (let s = 0; s < 2; s++) {
      const t0 = now + s * 0.32;
      for (const [m, a] of [[1, 1], [2.32, 0.55], [4.25, 0.3], [6.8, 0.15]]) {
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 1240 * m;
        const g = ctx.createGain(); g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vol * a, t0 + 0.004); g.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.9 / Math.sqrt(m));
        o.connect(g); g.connect(this.out); o.start(t0); o.stop(t0 + 1);
      }
    }
  }

  /** Tranvías: rodar continuo según la distancia y velocidad del más cercano, y la campana cuando suena. */
  tram(s: TramSound) {
    const now = this.ctx.currentTime;
    const near = isFinite(s.d) ? Math.max(0, 1 - s.d / 140) : 0, sp = Math.min(1, s.v / 10);
    this.tramG.gain.setTargetAtTime(near * near * (0.05 + 0.13 * sp), now, 0.25);
    this.tramHum.frequency.setTargetAtTime(70 + 110 * sp, now, 0.3);
    for (const d of s.bells) { const k = Math.max(0, 1 - d / 220); if (k > 0.02) this.tramBell(0.09 * k * k + 0.01); }
  }

  private gull(vol: number) {
    const ctx = this.ctx, now = ctx.currentTime, n = 2 + Math.floor(Math.random() * 3), base = 1500 + Math.random() * 500;
    for (let i = 0; i < n; i++) {
      const t0 = now + i * 0.28, o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(base * 1.3, t0); o.frequency.exponentialRampToValueAtTime(base * 0.7, t0 + 0.24);
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = base * 1.1; f.Q.value = 3;
      const g = ctx.createGain(); g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vol, t0 + 0.04); g.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.26);
      o.connect(f); f.connect(g); g.connect(this.out); o.start(t0); o.stop(t0 + 0.3);
    }
  }

  private bell(vol: number) {
    const ctx = this.ctx, now = ctx.currentTime, strikes = 3 + Math.floor(Math.random() * 3), f0 = 196 + Math.random() * 60;
    for (let s = 0; s < strikes; s++) {
      const t0 = now + s * 1.5;
      for (const [m, a] of [[1, 1], [2.01, 0.5], [2.76, 0.35], [5.4, 0.2], [8.9, 0.1]]) {
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f0 * m;
        const g = ctx.createGain(); g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vol * a, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0005, t0 + 2.6 / Math.sqrt(m));
        o.connect(g); g.connect(this.out); o.start(t0); o.stop(t0 + 2.8);
      }
    }
  }

  private hammer(vol: number) {
    const ctx = this.ctx, now = ctx.currentTime;
    for (let i = 0; i < 10; i++) {
      const t0 = now + i * 0.065, s = ctx.createBufferSource(); s.buffer = this.noiseBuf;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 1.2;
      const g = ctx.createGain(); g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.05);
      s.connect(f); f.connect(g); g.connect(this.out); s.start(t0, Math.random()); s.stop(t0 + 0.06);
    }
  }

  /** Llamar cada fotograma con la posición local del coche (x, z) y si llueve (la lluvia aleja gaviotas y gente). */
  update(dt: number, x: number, z: number, raining: boolean) {
    this.t += dt;
    const now = this.ctx.currentTime;
    const calm = raining ? 0.35 : 1;
    this.crowdG.gain.setTargetAtTime(near(CROWD, x, z) * 0.1 * calm, now, 0.4);
    const gull = near(GULLS, x, z) * calm;
    if (this.t > this.nextGull) { this.nextGull = this.t + 4 + Math.random() * 9; if (gull > 0.05) this.gull(0.06 * gull + 0.01); }
    const bell = near(BELLS, x, z);
    if (this.t > this.nextBell) { this.nextBell = this.t + 50 + Math.random() * 50; if (bell > 0.05) this.bell(0.05 * bell + 0.005); }
    const works = near(WORKS, x, z);
    this.worksT -= dt;
    if (works > 0.05 && this.worksT <= 0) { this.worksT = 1.4 + Math.random() * 2.5; this.hammer(0.1 * works); }
  }
}

// ──────────────────────────── Radio ────────────────────────────

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

interface Station { name: string; bpm: number; chords: number[][]; bass: number[]; kind: 'chill' | 'synth' | 'classic' }
const STATIONS: Station[] = [
  { name: 'Costa FM', bpm: 92, kind: 'chill', chords: [[57, 60, 64], [53, 57, 60], [60, 64, 67], [55, 59, 62]], bass: [45, 41, 48, 43] },
  { name: 'Ghost Synthwave', bpm: 118, kind: 'synth', chords: [[57, 60, 64], [65, 69, 72], [60, 64, 67], [67, 71, 74]], bass: [33, 41, 36, 43] },
  { name: 'Clásica Alicante', bpm: 64, kind: 'classic', chords: [[60, 64, 67], [57, 60, 65], [62, 65, 69], [55, 59, 62]], bass: [48, 45, 50, 43] },
];
export const RADIO_NAMES = STATIONS.map((s) => s.name);

export class Radio {
  private gain: GainNode; private idx = -1; private timer = 0; private step = 0; private nextT = 0; private noise: AudioBuffer;
  constructor(private ctx: AudioContext, out: AudioNode) {
    this.gain = ctx.createGain(); this.gain.gain.value = 0.0; this.gain.connect(out);
    const len = ctx.sampleRate; this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  get current(): string | null { return this.idx < 0 ? null : STATIONS[this.idx].name; }

  /** Pasa a la siguiente emisora; tras la última, apaga. Devuelve el nombre o null si queda apagada. */
  next(): string | null {
    this.idx++;
    window.clearInterval(this.timer);
    if (this.idx >= STATIONS.length) { this.idx = -1; this.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1); return null; }
    this.gain.gain.setTargetAtTime(0.5, this.ctx.currentTime, 0.1);
    this.step = 0; this.nextT = this.ctx.currentTime + 0.1;
    this.timer = window.setInterval(() => this.schedule(), 100);
    return STATIONS[this.idx].name;
  }

  private tone(t: number, freq: number, dur: number, type: OscillatorType, vol: number, lp = 3000) {
    const o = this.ctx.createOscillator(); o.type = type; o.frequency.value = freq;
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(f); f.connect(g); g.connect(this.gain); o.start(t); o.stop(t + dur + 0.05);
  }
  private drum(t: number, kind: 'kick' | 'hat' | 'snare') {
    const ctx = this.ctx;
    if (kind === 'kick') {
      const o = ctx.createOscillator(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.14);
      const g = ctx.createGain(); g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      o.connect(g); g.connect(this.gain); o.start(t); o.stop(t + 0.2);
    } else {
      const s = ctx.createBufferSource(); s.buffer = this.noise;
      const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = kind === 'hat' ? 7000 : 1800;
      const g = ctx.createGain(); g.gain.setValueAtTime(kind === 'hat' ? 0.08 : 0.2, t); g.gain.exponentialRampToValueAtTime(0.001, t + (kind === 'hat' ? 0.05 : 0.14));
      s.connect(f); f.connect(g); g.connect(this.gain); s.start(t); s.stop(t + 0.2);
    }
  }

  private schedule() {
    if (this.idx < 0) return;
    const st = STATIONS[this.idx], sixteenth = 60 / st.bpm / 4;
    while (this.nextT < this.ctx.currentTime + 0.3) {
      const s = this.step, t = this.nextT, bar = Math.floor(s / 16) % st.chords.length, pos = s % 16, ch = st.chords[bar];
      if (st.kind === 'chill') {
        if (pos === 0) for (const n of ch) this.tone(t, mtof(n), sixteenth * 15, 'triangle', 0.06, 1400);       // acorde largo
        if (pos % 2 === 0) this.tone(t, mtof(ch[(pos / 2) % 3] + 12), sixteenth * 3, 'sine', 0.09);              // arpegio
        if (pos === 0 || pos === 10) this.tone(t, mtof(st.bass[bar]), sixteenth * 5, 'sine', 0.2, 400);
        if (pos === 4 || pos === 12) this.drum(t, 'hat');
      } else if (st.kind === 'synth') {
        this.tone(t, mtof(st.bass[bar] + (pos % 4 === 2 ? 12 : 0)), sixteenth * 1.6, 'sawtooth', 0.12, 700);   // bajo en corcheas
        if (pos % 2 === 1) this.tone(t, mtof(ch[(pos >> 1) % 3] + 24), sixteenth * 1.5, 'square', 0.035, 2600);
        if (pos % 4 === 0) this.drum(t, 'kick'); if (pos % 8 === 4) this.drum(t, 'snare'); if (pos % 2 === 1) this.drum(t, 'hat');
      } else {
        if (pos === 0) for (const n of ch) this.tone(t, mtof(n), sixteenth * 15, 'sine', 0.09, 2000);
        const mel = [0, 2, 1, 2, 0, 1, 2, 1][(pos >> 1) % 8];
        if (pos % 2 === 0) this.tone(t, mtof(ch[mel] + 12 + (bar % 2) * 0), sixteenth * 3.5, 'triangle', 0.12, 2200);
      }
      this.step++; this.nextT += sixteenth;
    }
  }

  dispose() { window.clearInterval(this.timer); this.gain.disconnect(); }
}
