/**
 * 100% Procedural Web Audio V8 sports car engine & tire-screech synthesizer.
 * Zero external audio files; gracefully unlocks on user gesture.
 */
import type { TramSound } from '../world/trams';
import { Ambience, Radio } from './ambience';

export class EngineAudioSynth {
  private amb: Ambience | null = null;
  private radio: Radio | null = null;
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private oscPrimary: OscillatorNode | null = null;
  private oscHarmonic: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private screechGain: GainNode | null = null;
  private screechFilter: BiquadFilterNode | null = null;
  private rollGain: GainNode | null = null;
  private rollFilter: BiquadFilterNode | null = null;
  private scrapeGain: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private rainGain: GainNode | null = null;
  /** Armónicos extra del motor (órdenes del régimen de encendido) y sus ganancias. */
  private bank: { osc: OscillatorNode; gain: GainNode; order: number; w: number }[] = [];
  private intakeGain: GainNode | null = null;
  private intakeFilter: BiquadFilterNode | null = null;
  private wetGain: GainNode | null = null;
  private tunnelLp: BiquadFilterNode | null = null;
  private load = 0.15; private prevThr = false; private gearNum = 0; private shiftT = 0; private shiftUp = true; private popT = 0; private tunnel = 0;
  private sirenGain: GainNode | null = null;
  private enabled = false;

  public setEnabled(next: boolean): void {
    this.enabled = next;
    if (next) {
      this.ensureInitialized();
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(0.24, this.ctx.currentTime, 0.08);
      }
    } else if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(0.0, this.ctx.currentTime, 0.06);
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  /** Para y reanuda todo el sonido con la partida (modo foto): baja el volumen un instante antes, para que no chasquee. */
  public pause(on: boolean): void {
    const c = this.ctx, g = this.masterGain;
    if (!c || !g) return;
    window.clearTimeout(this.pauseTimer);
    if (on) { g.gain.setTargetAtTime(0, c.currentTime, 0.03); this.pauseTimer = window.setTimeout(() => void c.suspend(), 180); }
    else { void c.resume(); if (this.enabled) g.gain.setTargetAtTime(0.24, c.currentTime, 0.08); }
  }
  private pauseTimer = 0;

  private ensureInitialized(): void {
    if (this.ctx) return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const masterGain = ctx.createGain();
    masterGain.gain.value = 0;
    masterGain.connect(ctx.destination);

    // Dual-oscillator sports exhaust tone
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 320;
    engineFilter.Q.value = 2.4;

    const engineGain = ctx.createGain();
    engineGain.gain.value = 0.22;

    const oscPrimary = ctx.createOscillator();
    oscPrimary.type = 'sawtooth';
    oscPrimary.frequency.value = 62;

    const oscHarmonic = ctx.createOscillator();
    oscHarmonic.type = 'triangle';
    oscHarmonic.frequency.value = 124;

    const harmonicGain = ctx.createGain();
    harmonicGain.gain.value = 0.55;

    oscPrimary.connect(engineFilter);
    oscHarmonic.connect(harmonicGain);
    harmonicGain.connect(engineFilter);
    engineFilter.connect(engineGain);
    engineGain.connect(masterGain);

    oscPrimary.start();
    oscHarmonic.start();
    // Banco de armónicos del régimen de encendido de un V8 (4 explosiones por vuelta): medios órdenes dan el «gorgoteo» del cruce de cigüeñal
    const ORDERS: [number, OscillatorType, number][] = [[0.5, 'sine', 0.5], [1.5, 'triangle', 0.3], [3, 'sawtooth', 0.22], [4, 'triangle', 0.2], [6, 'sawtooth', 0.12], [8, 'sine', 0.08]];
    for (const [order, type, w] of ORDERS) {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = 62 * order;
      const g = ctx.createGain(); g.gain.value = 0;
      o.connect(g); g.connect(engineFilter); o.start();
      this.bank.push({ osc: o, gain: g, order, w });
    }

    // Procedural noise buffer for tire drift screech
    const bufferSize = ctx.sampleRate * 2;
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    // Admisión: soplido de banda media que crece con la carga y las revoluciones
    const inSrc = ctx.createBufferSource(); inSrc.buffer = noiseBuffer; inSrc.loop = true;
    const inF = ctx.createBiquadFilter(); inF.type = 'bandpass'; inF.frequency.value = 700; inF.Q.value = 0.9;
    const inG = ctx.createGain(); inG.gain.value = 0;
    inSrc.connect(inF); inF.connect(inG); inG.connect(masterGain); inSrc.start();
    this.intakeGain = inG; this.intakeFilter = inF;
    // Túnel: reverberación con respuesta al impulso sintética (ruido con caída exponencial, ~2,2 s)
    const irLen = Math.floor(ctx.sampleRate * 2.2), ir = ctx.createBuffer(2, irLen, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < irLen; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / irLen, 2.6); }
    const conv = ctx.createConvolver(); conv.buffer = ir;
    const wet = ctx.createGain(); wet.gain.value = 0;
    const tlp = ctx.createBiquadFilter(); tlp.type = 'lowpass'; tlp.frequency.value = 3200;
    masterGain.connect(conv); conv.connect(wet); wet.connect(tlp); tlp.connect(ctx.destination);
    this.wetGain = wet; this.tunnelLp = tlp;
    const noiseSource = ctx.createBufferSource();
    noiseSource.buffer = noiseBuffer;
    noiseSource.loop = true;

    const screechFilter = ctx.createBiquadFilter();
    screechFilter.type = 'bandpass';
    screechFilter.frequency.value = 1350;
    screechFilter.Q.value = 7.5;

    const screechGain = ctx.createGain();
    screechGain.gain.value = 0;

    noiseSource.connect(screechFilter);
    screechFilter.connect(screechGain);
    screechGain.connect(masterGain);
    noiseSource.start();

    // Rodadura: ruido grave que sube con la velocidad (asfalto y neumáticos)
    const rollSrc = ctx.createBufferSource();
    rollSrc.buffer = noiseBuffer; rollSrc.loop = true;
    const rollFilter = ctx.createBiquadFilter();
    rollFilter.type = 'lowpass'; rollFilter.frequency.value = 300; rollFilter.Q.value = 0.7;
    const rollGain = ctx.createGain(); rollGain.gain.value = 0;
    rollSrc.connect(rollFilter); rollFilter.connect(rollGain); rollGain.connect(masterGain); rollSrc.start();

    // Roce de chapa contra bordillos y paredes
    const scrapeSrc = ctx.createBufferSource();
    scrapeSrc.buffer = noiseBuffer; scrapeSrc.loop = true; scrapeSrc.playbackRate.value = 0.8;
    const scrapeFilter = ctx.createBiquadFilter();
    scrapeFilter.type = 'bandpass'; scrapeFilter.frequency.value = 2600; scrapeFilter.Q.value = 1.4;
    const scrapeGain = ctx.createGain(); scrapeGain.gain.value = 0;
    scrapeSrc.connect(scrapeFilter); scrapeFilter.connect(scrapeGain); scrapeGain.connect(masterGain); scrapeSrc.start();

    // Lluvia: ruido filtrado (siseo agudo) con nivel propio
    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = noiseBuffer; rainSrc.loop = true; rainSrc.playbackRate.value = 1.3;
    const rainHp = ctx.createBiquadFilter(); rainHp.type = 'highpass'; rainHp.frequency.value = 1800;
    const rainLp = ctx.createBiquadFilter(); rainLp.type = 'lowpass'; rainLp.frequency.value = 7500;
    const rainGain = ctx.createGain(); rainGain.gain.value = 0;
    rainSrc.connect(rainHp); rainHp.connect(rainLp); rainLp.connect(rainGain); rainGain.connect(masterGain); rainSrc.start();
    this.rainGain = rainGain;
    // Sirena de policía: onda cuadrada suave cuyo tono sube y baja (modulación lenta con un LFO)
    const sir = ctx.createOscillator(); sir.type = 'square'; sir.frequency.value = 820;
    const lfo = ctx.createOscillator(); lfo.type = 'triangle'; lfo.frequency.value = 0.9;
    const lfoG = ctx.createGain(); lfoG.gain.value = 260; lfo.connect(lfoG); lfoG.connect(sir.frequency);
    const sirF = ctx.createBiquadFilter(); sirF.type = 'lowpass'; sirF.frequency.value = 2400;
    const sirenGain = ctx.createGain(); sirenGain.gain.value = 0;
    sir.connect(sirF); sirF.connect(sirenGain); sirenGain.connect(masterGain); sir.start(); lfo.start();
    this.sirenGain = sirenGain;
    this.noise = noiseBuffer;
    this.rollGain = rollGain; this.rollFilter = rollFilter; this.scrapeGain = scrapeGain;
    this.ctx = ctx;
    if (this.rainWanted) rainGain.gain.value = 0.22;
    this.masterGain = masterGain;
    this.amb = new Ambience(ctx, masterGain);
    this.radio = new Radio(ctx, masterGain);
    this.oscPrimary = oscPrimary;
    this.oscHarmonic = oscHarmonic;
    this.engineFilter = engineFilter;
    this.engineGain = engineGain;
    this.screechFilter = screechFilter;
    this.screechGain = screechGain;
  }

  private lastUpd = 0;

  /** 0 = calle abierta, 1 = dentro de un túnel (reverberación). */
  public setTunnel(k: number): void { this.tunnel = Math.max(0, Math.min(1, k)); }

  private crackle(rpmN: number): void {
    if (!this.ctx || !this.noise || !this.masterGain) return;
    const ctx = this.ctx, n = 2 + Math.floor(Math.random() * 3 * rpmN);
    for (let i = 0; i < n; i++) {
      const t = ctx.currentTime + i * (0.05 + Math.random() * 0.07);
      const src = ctx.createBufferSource(); src.buffer = this.noise;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 700 + Math.random() * 900; f.Q.value = 1.1;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.18 * rpmN, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
      src.connect(f); f.connect(g); g.connect(this.masterGain); src.start(t, Math.random()); src.stop(t + 0.1);
    }
  }

  public update(rpm: number, speedKmh: number, driftIntensity: number, throttle: boolean, extra?: { latAccel: number; braking: number; damage: number; gear?: string }): void {
    if (!this.enabled || !this.ctx || !this.oscPrimary || !this.oscHarmonic || !this.engineFilter || !this.engineGain || !this.screechGain || !this.screechFilter) {
      return;
    }
    const now = this.ctx.currentTime;
    if (this.heliOn) {                                                                   // en el helicóptero no suena el coche: solo el rotor (`heli`)
      for (const g of [this.engineGain, this.intakeGain, this.rollGain, this.screechGain]) g?.gain.setTargetAtTime(0, now, 0.1);
      return;
    }
    const clampedRpm = Math.max(0.12, Math.min(1.0, rpm));
    const dt = Math.max(0.001, Math.min(0.1, now - this.lastUpd)); this.lastUpd = now;
    // régimen real: 850 rpm al ralentí … 7.400 rpm; frecuencia de encendido de un V8 = rpm/60 × 4
    const rpmN = Math.max(0, Math.min(1, (clampedRpm - 0.15) / 0.83));
    const realRpm = 850 + rpmN * 6550;
    const f = (realRpm / 60) * 4;
    // cambio de marcha: corte de par ~0,16 s (en subida el régimen cae; en reducción hay un golpe de gas)
    const gearNum = extra?.gear ? parseInt(extra.gear, 10) || 0 : 0;
    if (gearNum && this.gearNum && gearNum !== this.gearNum && speedKmh > 8) { this.shiftT = 0.16; this.shiftUp = gearNum > this.gearNum; }
    if (gearNum) this.gearNum = gearNum;
    if (this.shiftT > 0) this.shiftT -= dt;
    const shifting = this.shiftT > 0;
    // carga: acelerador pisado = 1; suelto = freno motor. Sube rápido, baja más lento
    const loadTarget = throttle && !shifting ? 1 : shifting ? 0.05 : 0.12;
    this.load += (loadTarget - this.load) * (1 - Math.exp(-(loadTarget > this.load ? 9 : 5) * dt));
    const jitter = rpmN < 0.12 ? (Math.random() - 0.5) * 60 : (Math.random() - 0.5) * 14;               // ralentí irregular
    this.oscPrimary.frequency.setTargetAtTime(f * (shifting && this.shiftUp ? 0.97 : 1), now, 0.03);
    this.oscPrimary.detune.setTargetAtTime(jitter, now, 0.05);
    this.oscHarmonic.frequency.setTargetAtTime(f * 2, now, 0.03);
    for (const h of this.bank) {
      h.osc.frequency.setTargetAtTime(f * h.order, now, 0.03);
      const hi = Math.min(1, h.order / 8);                                                          // los órdenes altos solo suenan con carga y vueltas
      h.gain.gain.setTargetAtTime(h.w * (0.35 + 0.65 * this.load) * (h.order < 1 ? (1 - rpmN * 0.6) : (0.4 + 0.6 * rpmN) * (1 - hi * 0.3 * (1 - this.load))), now, 0.05);
    }
    const cutoff = 380 + rpmN * 2100 + this.load * 1700;
    this.engineFilter.frequency.setTargetAtTime(cutoff, now, 0.05);
    let eg = 0.11 + this.load * 0.15 + rpmN * 0.1;
    if (rpmN > 0.97 && throttle) eg *= Math.sin(now * 120) > 0 ? 1 : 0.35;                          // limitador de régimen
    if (shifting) eg *= 0.45;
    this.engineGain.gain.setTargetAtTime(eg, now, 0.025);
    if (this.intakeGain && this.intakeFilter) {
      this.intakeGain.gain.setTargetAtTime(this.load * (0.02 + rpmN * 0.07), now, 0.06);
      this.intakeFilter.frequency.setTargetAtTime(500 + rpmN * 2400, now, 0.08);
    }
    // petardeo al levantar el pie a muchas vueltas
    if (this.prevThr && !throttle && rpmN > 0.5 && this.popT <= 0) { this.popT = 0.5; this.crackle(rpmN); }
    this.popT -= dt; this.prevThr = throttle;
    // túnel: reverberación y más presencia de los bajos
    if (this.wetGain && this.tunnelLp) this.wetGain.gain.setTargetAtTime(this.tunnel * 0.55, now, 0.25);

    // chirrido: derrape, curva al límite del agarre y frenada a fondo a velocidad
    const lat = extra ? Math.abs(extra.latAccel) : 0;
    const cornering = Math.max(0, Math.min(1, (lat - 11) / 9)) * Math.min(1, speedKmh / 40);
    const lockup = extra ? Math.max(0, extra.braking - 0.7) / 0.3 * Math.max(0, Math.min(1, (speedKmh - 45) / 70)) : 0;
    const screechLevel = Math.max(driftIntensity * Math.min(1, speedKmh / 45) * 0.24, cornering * 0.2, lockup * 0.16);
    this.screechGain.gain.setTargetAtTime(screechLevel, now, 0.05);
    this.screechFilter.frequency.setTargetAtTime(1180 + Math.min(speedKmh, 140) * 4.5 + cornering * 260, now, 0.06);
    if (this.rollGain && this.rollFilter) {
      const sp = Math.min(speedKmh / 130, 1);
      this.rollGain.gain.setTargetAtTime(sp * sp * 0.09 + sp * 0.015, now, 0.1);
      this.rollFilter.frequency.setTargetAtTime(220 + sp * 900, now, 0.1);
    }
    // motor tocado: desafina y falla
    const dmg = extra?.damage ?? 0;
    if (dmg > 0.35) {
      this.oscHarmonic.detune.setTargetAtTime((Math.random() - 0.5) * 520 * dmg, now, 0.03);
      if (Math.random() < 0.06 * dmg) this.engineGain.gain.setTargetAtTime(0.05, now, 0.01);
    } else this.oscHarmonic.detune.setTargetAtTime(0, now, 0.1);
  }

  private heliOn = false;
  private heliNodes: { out: GainNode; lfo: OscillatorNode; lp: BiquadFilterNode; whine: OscillatorNode; wg: GainNode } | null = null;

  /**
   * Helicóptero: «flap-flap» del rotor (ruido grave modulado al paso de las palas) y silbido de la turbina.
   * `rotor` = vueltas [0..1] (arranque), `load` = esfuerzo [0..1] (subir o avanzar). `on` = false lo apaga y devuelve el motor del coche.
   */
  public heli(on: boolean, rotor = 0, load = 0): void {
    this.heliOn = on;
    if (!this.enabled || !this.ctx || !this.masterGain || !this.noise) return;
    const ctx = this.ctx, now = ctx.currentTime;
    if (!this.heliNodes) {
      if (!on) return;
      const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true; src.playbackRate.value = 0.6;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 380; lp.Q.value = 0.8;
      const am = ctx.createGain(); am.gain.value = 0.55;
      const lfo = ctx.createOscillator(); lfo.type = 'sawtooth'; lfo.frequency.value = 4;
      const lfoG = ctx.createGain(); lfoG.gain.value = 0.45; lfo.connect(lfoG); lfoG.connect(am.gain);
      const out = ctx.createGain(); out.gain.value = 0;
      src.connect(lp); lp.connect(am); am.connect(out); out.connect(this.masterGain);
      const whine = ctx.createOscillator(); whine.type = 'sine'; whine.frequency.value = 600;
      const wg = ctx.createGain(); wg.gain.value = 0; whine.connect(wg); wg.connect(this.masterGain);
      src.start(); lfo.start(); whine.start();
      this.heliNodes = { out, lfo, lp, whine, wg };
    }
    const n = this.heliNodes;
    n.out.gain.setTargetAtTime(on ? (0.08 + 0.42 * rotor) * (0.8 + 0.35 * load) : 0, now, 0.2);
    n.lfo.frequency.setTargetAtTime(3 + rotor * 19 + load * 2, now, 0.25);                   // paso de palas: ~22 golpes/s a pleno régimen
    n.lp.frequency.setTargetAtTime(260 + rotor * 260 + load * 220, now, 0.2);
    n.whine.frequency.setTargetAtTime(500 + rotor * 1700, now, 0.4);
    n.wg.gain.setTargetAtTime(on ? rotor * 0.022 : 0, now, 0.3);
  }

  /** Golpe: chasquido de chapa y un golpe sordo; `strength` en [0..1]. */
  public impact(strength: number): void {
    if (!this.enabled || !this.ctx || !this.masterGain || !this.noise) return;
    const ctx = this.ctx, now = ctx.currentTime, k = Math.max(0.15, Math.min(1, strength));
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(2600, now); f.frequency.exponentialRampToValueAtTime(220, now + 0.4);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.5 * k, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    src.connect(f); f.connect(g); g.connect(this.masterGain);
    src.start(now, Math.random()); src.stop(now + 0.5);
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(110, now); o.frequency.exponentialRampToValueAtTime(38, now + 0.28);
    const og = ctx.createGain(); og.gain.setValueAtTime(0.6 * k, now); og.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    o.connect(og); og.connect(this.masterGain); o.start(now); o.stop(now + 0.35);
  }

  /** Roce continuo (bordillo, pared): nivel en [0..1]; 0 lo apaga. */
  public scrape(level: number): void {
    if (!this.enabled || !this.ctx || !this.scrapeGain) return;
    this.scrapeGain.gain.setTargetAtTime(Math.max(0, Math.min(1, level)) * 0.16, this.ctx.currentTime, 0.04);
  }

  /** Ambiente (gaviotas, gente, campanas, obras) según la posición local del coche. */
  public ambience(dt: number, x: number, z: number, raining: boolean): void { if (this.enabled) this.amb?.update(dt, x, z, raining); }

  /** Tranvías cercanos: rodar y campana. */
  public tram(snd: TramSound): void { if (this.enabled) this.amb?.tram(snd); }

  /** Cambia de emisora (Costa FM → Ghost Synthwave → Clásica → apagada). Devuelve el nombre o null si se apaga; undefined si no hay audio. */
  public nextStation(): string | null | undefined { return this.enabled ? this.radio?.next() : undefined; }

  /** Sirena: distancia (m) a la patrulla más cercana; Infinity la apaga. */
  public siren(dist: number): void {
    if (!this.enabled || !this.ctx || !this.sirenGain) return;
    const lv = isFinite(dist) ? Math.max(0, Math.min(1, 1 - dist / 260)) : 0;
    this.sirenGain.gain.setTargetAtTime(lv * lv * 0.09, this.ctx.currentTime, 0.15);
  }

  /** Sonido de lluvia sí/no. */
  public setRain(on: boolean): void {
    this.rainWanted = on;
    if (this.ctx && this.rainGain) this.rainGain.gain.setTargetAtTime(on ? 0.22 : 0, this.ctx.currentTime, 0.5);
  }
  private rainWanted = false;

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
