/** Modo foto: la cámara gira alrededor de un punto que empieza en el coche. Aquí solo va la geometría, los filtros y los textos; dibujar y guardar, en WorldScene y App. */

const DEG = Math.PI / 180;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export interface PhotoCam {
  /** Hacia dónde queda la cámara vista desde el punto (rad; 0 = al sur, +z) y cuánto por encima (rad). */
  yaw: number; pitch: number;
  /** Distancia al punto (m), campo de visión vertical (grados) y horizonte inclinado (grados). */
  dist: number; fov: number; roll: number;
  /** El punto al que mira, en metros desde el coche. */
  x: number; y: number; z: number;
}

export const LIMITS = { near: 1.6, far: 60, wide: 90, tele: 12, roll: 45, side: 40, down: -0.6, up: 30, low: -0.5, high: 1.5 } as const;

/** Mandos mantenidos (teclas o sticks), de −1 a 1. */
export interface PhotoMove { turn: number; tilt: number; dolly: number; side: number; lift: number; zoom: number }
export const still = (): PhotoMove => ({ turn: 0, tilt: 0, dolly: 0, side: 0, lift: 0, zoom: 0 });

/** Cámara de partida: desde donde está ahora la del juego (ex, ey, ez: de la cámara al coche ya restado), sin salirse de los límites. */
export function startCam(ex: number, ey: number, ez: number, fov: number, lift: number): PhotoCam {
  const y = ey - lift, d = Math.hypot(ex, y, ez) || 1;
  return { yaw: Math.atan2(ex, ez), pitch: clamp(Math.asin(y / d), LIMITS.low, LIMITS.high), dist: clamp(d, LIMITS.near, LIMITS.far), fov: clamp(fov, LIMITS.tele, LIMITS.wide), roll: 0, x: 0, y: lift, z: 0 };
}

/** Punto desde el que mira la cámara, en metros desde el coche. */
export function eye(c: PhotoCam, dist = c.dist): [number, number, number] {
  const h = Math.cos(c.pitch) * dist;
  return [c.x + Math.sin(c.yaw) * h, c.y + Math.sin(c.pitch) * dist, c.z + Math.cos(c.yaw) * h];
}

export function orbit(c: PhotoCam, turn: number, tilt: number): void {
  c.yaw = (c.yaw + turn) % (Math.PI * 2);
  c.pitch = clamp(c.pitch + tilt, LIMITS.low, LIMITS.high);
}

/** Acerca (k < 1) o aleja (k > 1). */
export function dolly(c: PhotoCam, k: number): void { c.dist = clamp(c.dist * k, LIMITS.near, LIMITS.far); }

/** Desplaza el encuadre: `right` metros hacia la derecha de la imagen y `up` hacia arriba. */
export function pan(c: PhotoCam, right: number, up: number): void {
  c.x += Math.cos(c.yaw) * right; c.z -= Math.sin(c.yaw) * right;
  const d = Math.hypot(c.x, c.z);
  if (d > LIMITS.side) { c.x *= LIMITS.side / d; c.z *= LIMITS.side / d; }
  c.y = clamp(c.y + up, LIMITS.down, LIMITS.up);
}

/** Aplica durante `dt` segundos lo que esté pulsado. Con el zoom puesto todo se mueve más despacio, para poder encuadrar. */
export function drive(c: PhotoCam, m: PhotoMove, dt: number): void {
  const fine = clamp(c.fov / 62, 0.25, 1.2), step = (1.2 + c.dist * 0.45) * dt * fine;
  if (m.turn || m.tilt) orbit(c, m.turn * 1.5 * fine * dt, m.tilt * 1.1 * fine * dt);
  if (m.dolly) dolly(c, Math.exp(-m.dolly * 1.3 * dt));
  if (m.side || m.lift) pan(c, m.side * step, m.lift * step);
  if (m.zoom) c.fov = clamp(c.fov * Math.exp(-m.zoom * 0.9 * dt), LIMITS.tele, LIMITS.wide);
}

/** Distancia a la que cabe la cámara sin meterse en un edificio: avanza desde el punto hacia fuera y se queda en el último sitio libre. */
export function fit(c: PhotoCam, inside: (x: number, y: number, z: number) => boolean): number {
  const STEP = 0.4;
  for (let d = 0.6, ok = 0.6; ; d = Math.min(c.dist, d + STEP)) {
    if (inside(...eye(c, d))) return ok;
    if (d >= c.dist) return c.dist;
    ok = d;
  }
}

/** La cámara no baja del suelo ni sube del techo (alturas desde el coche): se queda rozándolo a la misma distancia, y el ángulo se corrige para no tener que deshacer lo que se ha pasado. */
export function settle(c: PhotoCam, dist: number, floor: number, ceil: number): void {
  const y = c.y + Math.sin(c.pitch) * dist, to = clamp(y, floor, Math.max(floor, ceil));
  if (to !== y) c.pitch = clamp(Math.asin(clamp((to - c.y) / dist, -1, 1)), LIMITS.low, LIMITS.high);
}

/** Equivalente en una cámara de 35 mm, que es como se habla de los objetivos. */
export const lensMm = (fov: number): number => Math.round(12 / Math.tan((fov * DEG) / 2));

export interface PhotoFilter { id: string; label: string; exp: number; contrast: number; sat: number; bal: [number, number, number]; vig: number; grain: number; mono: number }
const f = (id: string, label: string, o: Partial<PhotoFilter> = {}): PhotoFilter => ({ id, label, exp: 1, contrast: 0, sat: 1, bal: [1, 1, 1], vig: 0, grain: 0, mono: 0, ...o });
/** Se suman al realce de cada ambiente: «Natural» deja la imagen del juego tal cual. */
export const FILTERS: PhotoFilter[] = [
  f('natural', 'Natural'),
  f('vivo', 'Vivo', { contrast: 0.08, sat: 1.22 }),
  f('calido', 'Cálido', { bal: [1.1, 1, 0.84], sat: 1.05 }),
  f('frio', 'Frío', { bal: [0.9, 1, 1.14], sat: 0.92 }),
  f('postal', 'Postal', { exp: 1.08, contrast: -0.1, sat: 0.72, bal: [1.1, 1.02, 0.84], vig: 0.22, grain: 0.07 }),
  f('bn', 'B/N', { contrast: 0.12, vig: 0.12, grain: 0.05, mono: 1 }),
];

/** Nombre del archivo: solo ASCII, sin espacios. */
export function photoName(place: string, at: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const slug = place.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48).replace(/-+$/, '');
  return `alicante-${slug ? slug + '-' : ''}${at.getFullYear()}${p(at.getMonth() + 1)}${p(at.getDate())}-${p(at.getHours())}${p(at.getMinutes())}${p(at.getSeconds())}.jpg`;
}

export const CREDITS = 'Ortofoto © IGN · PNOA (CC BY 4.0) · Edificios © Catastro · Datos © colaboradores de OpenStreetMap · Relieve EU-DEM';

/** Rótulo de la foto, abajo: el sitio y, siempre, la atribución que piden las licencias de los datos. */
export function stamp(g: CanvasRenderingContext2D, w: number, h: number, place: string): void {
  const u = Math.max(9, Math.min(w, h * 1.78) / 100), pad = u * 1.4;
  g.save();
  const s = g.createLinearGradient(0, h - u * 6, 0, h); s.addColorStop(0, 'rgba(0,0,0,0)'); s.addColorStop(1, 'rgba(0,0,0,0.42)');
  g.fillStyle = s; g.fillRect(0, h - u * 6, w, u * 6);
  g.textBaseline = 'alphabetic'; g.shadowColor = 'rgba(0,0,0,0.55)'; g.shadowBlur = u * 0.4;
  g.font = `600 ${u * 1.5}px system-ui, "Segoe UI", Roboto, sans-serif`; g.fillStyle = 'rgba(255,255,255,0.95)'; g.textAlign = 'left';
  g.fillText(place || 'Alicante', pad, h - pad, w * 0.42);
  g.font = `400 ${u * 0.82}px system-ui, "Segoe UI", Roboto, sans-serif`; g.fillStyle = 'rgba(255,255,255,0.72)'; g.textAlign = 'right';
  g.fillText(`GTA Alicante · ${CREDITS}`, w - pad, h - pad, w * 0.54);
  g.restore();
}
