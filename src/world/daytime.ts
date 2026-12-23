import * as THREE from 'three';
import { ATMOSPHERE_SPECS } from '../game/constants';
import type { AtmosphereMode } from '../types/game';

/**
 * La luz de cada hora del día. Los tres ambientes de siempre son tres horas fijas (día 12:00, atardecer 19:30, noche 23:00) y dan exactamente sus valores;
 * entre ellas hay más puntos (sol bajo, ocaso, hora azul, alba…) y todo lo demás sale de mezclar los dos más cercanos.
 */
export type RGB = [number, number, number];

/** Todo lo que depende de la hora. Los colores van en RGB lineal, como los usa Three por dentro. */
export interface Look {
  // sol o luna (0 = sin luz directa), relleno del cielo y contraluz
  key: RGB; keyI: number; hemiSky: RGB; hemiGround: RGB; hemiI: number; rim: RGB; rimI: number;
  // cielo: degradado, resplandor del sol, nubes y disco
  zenith: RGB; mid: RGB; horizon: RGB; sun: RGB; lit: RGB; shade: RGB; cover: number; disc: RGB; discA: number; discSize: number;
  // reflejos: cuánto cuentan, fuerza del sol en ellos y color del suelo
  env: number; envSun: number; envGround: RGB;
  // bruma (la de color único es la de calidad baja)
  dens: number; scale: number; glow: number; pow: number; fog: RGB; fogFar: number;
  // revelado
  bloom: number; thr: number; ao: number; exp: number; contrast: number; sat: number; bal: RGB; vig: number;
  // ciudad: farolas, ventanas encendidas, humedad del asfalto y cuánta gente circula
  lamp: number; windows: number; wet: number; cars: number; bikes: number; walkers: number;
  // vehículos: faros, haces, bajos, pilotos… (`cabin`: luces de los coches de calle; `dark`: 0 hasta que es de noche)
  paintEnv: number; shadow: number; head: number; under: number; beam: RGB; pool: RGB; tail: number; road: number; cabin: number; dark: number;
}
export interface Daylight extends Look {
  /** Hacia el sol (o la luna, de noche), sin normalizar: x este, y arriba, z sur. */
  dir: RGB;
}

const hex = (h: number): RGB => { const c = new THREE.Color().setHex(h); return [c.r, c.g, c.b]; };
const BLACK: RGB = [0, 0, 0];

type Extra = Omit<Look, 'key' | 'keyI' | 'hemiSky' | 'hemiGround' | 'hemiI' | 'rim' | 'rimI' | 'paintEnv' | 'shadow' | 'head' | 'under'>;
const EXTRA: Record<AtmosphereMode, Extra> = {
  day: {
    zenith: hex(0x3a7fd0), mid: hex(0x86bdea), horizon: hex(0xd2e8f6), sun: hex(0xfff1d0), lit: [1, 1, 1], shade: [0.55, 0.62, 0.78], cover: 0.56, disc: hex(0xfff4d6), discA: 1, discSize: 300,
    env: 0.35, envSun: 7, envGround: hex(0x6b6a66),                                   // pocos reflejos: el cielo azul teñía todo lo que está en sombra
    dens: 0.0016, scale: 1 / 230, glow: 0.45, pow: 5, fog: hex(0xcfe6f5), fogFar: 700,
    bloom: 0.1, thr: 1.05, ao: 1, exp: 1, contrast: 1.1, sat: 1.06, bal: [1.015, 1, 0.985], vig: 0.14,
    lamp: 0, windows: 0, wet: 0, cars: 1, bikes: 1, walkers: 1,
    beam: hex(0xe4f3ff), pool: hex(0xdbf0ff), tail: 1, road: 0.45, cabin: 0, dark: 0,
  },
  sunset: {
    zenith: hex(0x34457f), mid: hex(0xd98d84), horizon: hex(0xf6b184), sun: hex(0xffa060), lit: [1, 0.7, 0.52], shade: [0.5, 0.4, 0.52], cover: 0.58, disc: hex(0xff9a5a), discA: 1, discSize: 640,
    env: 0.55, envSun: 9, envGround: hex(0x6b6a66),
    dens: 0.0022, scale: 1 / 260, glow: 0.9, pow: 4, fog: hex(0xe9b79a), fogFar: 520,
    bloom: 0.26, thr: 0.9, ao: 0.9, exp: 1.04, contrast: 1.12, sat: 1.08, bal: [1.045, 1, 0.955], vig: 0.2,
    lamp: 0.35, windows: 0.3, wet: 0.45, cars: 1, bikes: 0.8, walkers: 0.8,
    beam: hex(0xffe4b8), pool: hex(0xffdfb0), tail: 1, road: 1, cabin: 0.25, dark: 0,
  },
  night: {
    zenith: hex(0x04060f), mid: hex(0x0b1633), horizon: hex(0x16254f), sun: hex(0x8aa0ff), lit: [0.2, 0.24, 0.4], shade: [0.06, 0.08, 0.16], cover: 0.42, disc: hex(0xbfd0ff), discA: 0.55, discSize: 150,
    env: 0.4, envSun: 1.2, envGround: hex(0x05070c),
    dens: 0.003, scale: 1 / 200, glow: 0.05, pow: 6, fog: hex(0x0b1226), fogFar: 380,
    bloom: 0.32, thr: 0.95, ao: 0.8, exp: 1.04, contrast: 1.08, sat: 1.06, bal: [0.985, 1, 1.035], vig: 0.26,
    lamp: 1, windows: 1, wet: 1, cars: 0.5, bikes: 0.3, walkers: 0.4,
    beam: hex(0xe4f3ff), pool: hex(0xdbf0ff), tail: 1.35, road: 1.35, cabin: 1, dark: 1,
  },
};

const preset = (m: AtmosphereMode): Look => {
  const s = ATMOSPHERE_SPECS[m];
  return {
    key: hex(s.keyColor), keyI: s.keyIntensity, hemiSky: hex(s.hemiSkyColor), hemiGround: hex(s.hemiGroundColor), hemiI: s.hemiIntensity, rim: hex(s.rimColor), rimI: s.rimIntensity,
    paintEnv: s.envIntensity, shadow: s.shadowOpacity, head: s.headlightStrength, under: s.underglowStrength, ...EXTRA[m],
  };
};

/** Mezcla dos momentos (k = 0 devuelve el primero tal cual; k = 1, el segundo). */
export function mix<T extends object>(a: T, b: T, k: number): T {
  if (k <= 0 || a === b) return a;
  if (k >= 1) return b;
  const A = a as Record<string, number | number[]>, B = b as Record<string, number | number[]>, out: Record<string, number | number[]> = {};
  for (const n in A) {
    const x = A[n], y = B[n];
    out[n] = typeof x === 'number' ? x + ((y as number) - x) * k : x.map((v, i) => v + ((y as number[])[i] - v) * k);
  }
  return out as T;
}

const lum = (c: RGB) => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
/** Gris algo frío de claridad `v` que conserva una parte (`hue`) del tono de `c`. */
const grey = (v: number, c: RGB, hue: number): RGB => { const l = lum(c) || 1; return c.map((x, i) => v * ([0.96, 1, 1.07][i] * (1 - hue) + (x / l) * hue)) as RGB; };
/** Lo que las nubes bajas devuelven de las luces de la ciudad cuando están encendidas. */
const GLOW: RGB = [0.012, 0.0115, 0.014];

/** La misma hora lloviendo: nubes grises de lado a lado, sin sol a la vista (su luz llega repartida por todo el cielo), más bruma, colores apagados, faros encendidos y el suelo mojado. De noche se conserva el azul de siempre. */
const rainy = (l: Look): Look => {
  const b = lum(l.zenith) * 0.35 + lum(l.mid) * 0.35 + lum(l.horizon) * 0.3, n = l.dark;
  const sky = (k: number, c: RGB) => grey(b * k, c, 0.18 + 0.5 * n).map((v, i) => v + GLOW[i] * l.lamp * k) as RGB, horizon = sky(0.95, l.horizon);
  return {
    ...l, key: grey(lum(l.key), l.key, 0.4 + 0.5 * n), keyI: l.keyI * (0.14 + 0.3 * n), rim: grey(lum(l.rim), l.rim, 0.4 + 0.5 * n), rimI: l.rimI * (0.15 + 0.4 * n),
    hemiSky: grey(lum(l.hemiSky), l.hemiSky, 0.5 + 0.45 * n), hemiI: l.hemiI + l.keyI * (0.24 - 0.2 * n),
    zenith: sky(0.45, l.zenith), mid: sky(0.65, l.mid), horizon, sun: l.sun.map((v) => v * 0.06) as RGB, lit: sky(0.85, l.mid), shade: sky(0.48, l.mid), cover: 0.82, discA: 0,
    envSun: l.envSun * 0.08, dens: l.dens * 1.6, glow: l.glow * 0.2, fog: horizon, fogFar: l.fogFar * 0.75, sat: l.sat * 0.93, head: Math.max(l.head, 0.4), wet: 1,
  };
};

const DAY = preset('day'), SUNSET = preset('sunset'), NIGHT = preset('night');

/** Hora de cada ambiente. */
export const HOUR: Record<AtmosphereMode, number> = { day: 12, sunset: 19.5, night: 23 };
const NIGHT_END = 5;
/** Horas a las que se cambia el sol por la luna y al revés: en ellas no hay luz directa, ni resplandor, ni disco, y el salto no se ve. */
const MOONRISE = 21.7, MOONSET = 5.7;
const DARK = { keyI: 0, sun: BLACK, discA: 0, envSun: 0, glow: 0 };

interface Frame { h: number; dry: Look; wet: Look }
const at = (h: number, dry: Look): Frame => ({ h, dry, wet: rainy(dry) });
/** Un momento intermedio: lo que hay entre dos ambientes, con sus propios colores. */
const between = (h: number, a: Look, b: Look, k: number, own: Partial<Look>) => at(h, { ...mix(a, b, k), ...own });
const D = DAY, S = SUNSET, N = NIGHT;

const FRAMES: Frame[] = [
  at(NIGHT_END, NIGHT),
  between(MOONSET, N, S, 0.3, { ...DARK, hemiSky: hex(0x6080b8), hemiGround: hex(0x1b2132), hemiI: 1.65, rim: hex(0x90a2cc), rimI: 0.9, zenith: hex(0x101c44), mid: hex(0x304c7e), horizon: hex(0x92889f), lit: [0.42, 0.42, 0.6], shade: [0.14, 0.17, 0.3], lamp: 0.95, windows: 0.8, fog: hex(0x57608c), bal: [1, 1, 1.02] }),
  between(6.6, N, S, 0.75, { key: hex(0xff9462), keyI: 0.6, hemiSky: hex(0x8b9fd2), hemiGround: hex(0x352e34), hemiI: 1.35, rim: hex(0xffa27c), rimI: 0.9, zenith: hex(0x2b4683), mid: hex(0xa596b0), horizon: hex(0xf5ad8a), sun: hex(0xff8a5a), disc: hex(0xff8a55), discA: 0.9, discSize: 560, envSun: 5, glow: 0.8, lamp: 0.6, windows: 0.5, dens: 0.0028, dark: 0.1, cabin: 0.45, tail: 1.05, road: 1.05 }),
  between(7.4, S, D, 0.25, { key: hex(0xffb67c), keyI: 2.4, hemiSky: hex(0x93a4da), hemiI: 1.1, zenith: hex(0x3a62a8), mid: hex(0xc4acb8), horizon: hex(0xf9c9a0), sun: hex(0xffb27c), disc: hex(0xffab70), discSize: 560, lamp: 0.2, windows: 0.2, dens: 0.0026 }),
  between(8.8, S, D, 0.8, { key: hex(0xffdcb0), keyI: 3.7, zenith: hex(0x3c76c2), mid: hex(0xa3c2df), horizon: hex(0xf0ddc6), lamp: 0, windows: 0, wet: 0.1 }),
  at(10, DAY),
  at(17.5, DAY),
  between(18.6, D, S, 0.5, { key: hex(0xffd6a0), keyI: 3.6, zenith: hex(0x3a66ac), mid: hex(0xbcb2c4), horizon: hex(0xf6d2a8), sun: hex(0xffd098), lamp: 0.1, windows: 0.1 }),
  at(HOUR.sunset, SUNSET),
  between(20.6, S, N, 0.2, { key: hex(0xff944a), keyI: 2.1, hemiSky: hex(0x6f7fd6), hemiGround: hex(0x33262a), hemiI: 1.15, rim: hex(0xff7f48), rimI: 1.1, env: 0.55, envSun: 8, zenith: hex(0x2d4078), mid: hex(0xc48a88), horizon: hex(0xf89c64), sun: hex(0xff8640), disc: hex(0xff7e42), discSize: 620, glow: 1, dens: 0.0025, scale: 1 / 250, lit: [1, 0.55, 0.42], shade: [0.36, 0.28, 0.42], lamp: 0.6, windows: 0.5, dark: 0.15, bal: [1.045, 1, 0.965] }),
  between(21.25, S, N, 0.5, { key: hex(0xff6c36), keyI: 0.7, hemiSky: hex(0x7b92cc), hemiGround: hex(0x2a2630), hemiI: 1.42, rim: hex(0xec8a68), rimI: 0.95, env: 0.55, envSun: 4, zenith: hex(0x223566), mid: hex(0x877898), horizon: hex(0xf2885a), sun: hex(0xff6a36), disc: hex(0xff6230), discA: 0.8, discSize: 520, glow: 0.8, lit: [0.86, 0.42, 0.4], shade: [0.24, 0.2, 0.36], lamp: 0.85, windows: 0.75, dark: 0.5 }),
  between(MOONRISE, S, N, 0.75, { ...DARK, hemiSky: hex(0x6b88c4), hemiGround: hex(0x1c2132), hemiI: 1.65, rim: hex(0x969ec6), rimI: 0.9, env: 0.5, zenith: hex(0x152654), mid: hex(0x465a8c), horizon: hex(0xbb8584), lit: [0.52, 0.42, 0.52], shade: [0.14, 0.17, 0.31], lamp: 1, windows: 0.95, dark: 0.8 }),
  between(22.2, S, N, 0.9, { keyI: 0.7, key: NIGHT.key, hemiSky: hex(0x4a6cb0), hemiGround: hex(0x141a2c), hemiI: 1.6, rim: hex(0x5cacea), rimI: 1.2, env: 0.45, envSun: 0.5, zenith: hex(0x0c1638), mid: hex(0x213a66), horizon: hex(0x545f88), sun: hex(0x3c4a80), discA: 0.25, disc: NIGHT.disc, discSize: 150, glow: 0.05, lit: [0.32, 0.33, 0.52], shade: [0.09, 0.11, 0.23], lamp: 1, windows: 1, dark: 0.95 }),
  at(HOUR.night, NIGHT),
  at(NIGHT_END + 24, NIGHT),
];

/** La luz de cada ambiente viene de un punto fijo; aquí, como rumbo, altura y longitud. */
const RAD = Math.PI / 180;
const polar = (h: number, [x, y, z]: RGB): [number, number, number, number] => [h, ((Math.atan2(x, -z) / RAD) + 360) % 360, Math.atan2(y, Math.hypot(x, z)) / RAD, Math.hypot(x, y, z)];
const fixed = (m: AtmosphereMode): RGB => { const k = ATMOSPHERE_SPECS[m].keyPosition; return [k[0], Math.abs(k[1]) + 8, k[2]]; };
const DAY_DIR = fixed('day'), SUNSET_DIR = fixed('sunset'), NIGHT_DIR = fixed('night');

/** Recorrido del sol y de la luna: [hora, rumbo desde el norte, altura, longitud]. */
const SUN: [number, number, number, number][] = [
  [MOONSET, 84, -7, 32], [6.6, 91, 0.5, 32], [7.4, 97, 11, 33], [8.8, 106, 29, 36], polar(HOUR.day, DAY_DIR), [14.5, 180, 67, 40], [17.5, 212, 57, 36],
  polar(HOUR.sunset, SUNSET_DIR), [20.6, 246, 14, 31], [21.25, 254, 1.5, 31], [MOONRISE, 260, -6, 31],
];
const MOON: [number, number, number, number][] = [[MOONRISE, 64, 32, 30], polar(HOUR.night, NIGHT_DIR), polar(NIGHT_END + 24, NIGHT_DIR), [MOONSET + 24, 32, 46, 30]];

const wrap = (h: number) => ((h % 24) + 24) % 24;
/** Tramo de una lista ordenada en el que cae `v` y cuánto se ha avanzado en él. */
function find<T>(list: T[], at: (t: T) => number, v: number): [T, T, number] {
  let i = 0;
  while (i < list.length - 2 && v >= at(list[i + 1])) i++;
  const a = at(list[i]), b = at(list[i + 1]);
  return [list[i], list[i + 1], Math.min(1, Math.max(0, (v - a) / (b - a || 1)))];
}

function direction(h: number): RGB {
  if (h >= HOUR.night || h <= NIGHT_END) return NIGHT_DIR;                             // de noche la luna no se mueve
  if (h === HOUR.day) return DAY_DIR;
  if (h === HOUR.sunset) return SUNSET_DIR;
  const moon = h >= MOONRISE || h < MOONSET, [a, b, k] = find(moon ? MOON : SUN, (p) => p[0], h < MOONSET ? h + 24 : h);
  const az = (a[1] + (b[1] - a[1]) * k) * RAD, el = (a[2] + (b[2] - a[2]) * k) * RAD, l = a[3] + (b[3] - a[3]) * k;
  return [Math.sin(az) * Math.cos(el) * l, Math.sin(el) * l, -Math.cos(az) * Math.cos(el) * l];
}

/** La luz a una hora (0–24) con más o menos lluvia (0–1). */
export function daylight(hour: number, rain = 0): Daylight {
  const h = wrap(hour), [a, b, k] = find(FRAMES, (f) => f.h, h < NIGHT_END ? h + 24 : h);
  const dry = rain < 1 ? mix(a.dry, b.dry, k) : a.dry, wet = rain > 0 ? mix(a.wet, b.wet, k) : a.wet;
  return { ...(rain >= 1 ? wet : mix(dry, wet, rain)), dir: direction(h) };
}

/** Desde dónde alumbra la luz con sombras, en metros respecto al centro de su cuadro: nunca a ras de suelo, que las sombras se harían infinitas. */
export const keyOffset = (d: Daylight): RGB => [d.dir[0] * 6, Math.max(14, d.dir[1] * 6 - 8), d.dir[2] * 6];

/** Ambiente al que más se parece una hora (el amanecer cuenta como atardecer). */
export function nearestMode(hour: number): AtmosphereMode {
  const h = wrap(hour);
  return h >= 8.2 && h < 18.6 ? 'day' : h >= 21.5 || h < 6 ? 'night' : 'sunset';
}

export const clockText = (hour: number, step = 1): string => {
  const m = Math.floor((wrap(hour) * 60 + 1e-6) / step) * step;
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

/** Segundos que se tarda en pasar por cada tramo al cambiar de ambiente: despacio donde más cambia la luz; la noche cerrada, toda igual, no se espera. */
const PACE: [number, number][] = [[0, 0], [5, 0]];
for (const [h, s] of [[MOONSET, 0.9], [6.6, 1.1], [7.4, 1], [8.8, 0.9], [10, 0.6], [12, 0.6], [17.5, 1.5], [18.6, 0.9], [19.5, 0.9], [20.6, 1.1], [21.25, 0.9], [MOONRISE, 0.8], [22.2, 0.7], [23, 0.9], [24, 0]]) PACE.push([h, PACE[PACE.length - 1][1] + s]);
const LAP = PACE[PACE.length - 1][1];
const toPace = (h: number) => { const [a, b, k] = find(PACE, (p) => p[0], h); return a[1] + (b[1] - a[1]) * k; };
const fromPace = (p: number) => { const [a, b, k] = find(PACE, (x) => x[1], ((p % LAP) + LAP) % LAP); return a[0] + (b[0] - a[0]) * k; };
/** Horas de juego por segundo con el reloj en marcha: el día entero dura 24 minutos. */
export const CLOCK_SPEED = 1 / 60;
const isNight = (h: number) => h >= HOUR.night || h <= NIGHT_END;

/** La hora del juego: quieta, de camino a otro ambiente o avanzando sola. */
export class DayClock {
  hour: number;
  /** El día avanza solo. */
  running = false;
  private trip: { from: number; by: number; t: number; T: number; to: number } | null = null;
  constructor(mode: AtmosphereMode) { this.hour = HOUR[mode]; }

  /** ¿De camino a otro ambiente? */
  get travelling() { return this.trip !== null; }
  jump(hour: number) { this.hour = wrap(hour); this.trip = null; }

  /** Va a un ambiente sin saltos: del día a la noche se pasa por el atardecer, y de la noche al día por el amanecer; si no, se vuelve atrás. */
  go(mode: AtmosphereMode) {
    const to = HOUR[mode], ahead = wrap(to - this.hour), back = ahead > 13.5;
    if (ahead < 1e-6) { this.jump(to); return; }
    let by = toPace(to) - toPace(this.hour);
    if (back && by > 0) by -= LAP; else if (!back && by < 0) by += LAP;
    this.trip = { from: toPace(this.hour), by, t: 0, T: Math.max(0.8, Math.abs(by)), to };
  }

  /** Avanza `dt` segundos. Devuelve si la luz ha podido cambiar. */
  step(dt: number): boolean {
    const was = this.hour, c = this.trip;
    if (c) {
      c.t = Math.min(c.T, c.t + dt);
      if (c.t >= c.T) this.jump(c.to);
      else { const k = c.t / c.T; this.hour = fromPace(c.from + c.by * (k + (k * k * (3 - 2 * k) - k) * 0.7)); }        // arranca y termina suave
      return true;
    }
    if (!this.running) return false;
    this.hour = wrap(was + dt * CLOCK_SPEED);
    return !(isNight(was) && isNight(this.hour));
  }
}
