import { bearingTo, distM } from './race';

export type MissionKind = 'taxi' | 'delivery' | 'urgencia' | 'tour' | 'checkpoints' | 'escape';
export interface MPlace { n: string; la: number; lo: number; c?: string }

export const MISSION_INFO: Record<MissionKind, { label: string; icon: string; desc: string }> = {
  taxi: { label: 'Taxi', icon: '🚕', desc: 'Recoge a un pasajero y llévalo a su destino sin zarandearlo.' },
  delivery: { label: 'Reparto urgente', icon: '📦', desc: 'Recoge el paquete y entrégalo antes de que se acabe el tiempo.' },
  urgencia: { label: 'Urgencia', icon: '🚑', desc: 'Lleva a un herido al hospital: plazo muy corto y paga muy bien. Cuidado con los golpes.' },
  tour: { label: 'Tour turístico', icon: '📸', desc: 'Para en 4 lugares emblemáticos para que el turista haga fotos. Sin prisa.' },
  checkpoints: { label: 'Contrarreloj', icon: '⏱', desc: 'Pasa por 5 puntos de control antes de que se agote el tiempo.' },
  escape: { label: 'Huida', icon: '🚓', desc: 'Te buscan: despista a la policía sin que te detengan.' },
};

export interface Mission {
  kind: MissionKind;
  stage: 'pickup' | 'dropoff' | 'run';
  title: string;
  /** objetivo actual (null en la huida) */
  target: MPlace | null;
  /** puntos de control pendientes (incluye el actual como primero) */
  queue: MPlace[];
  total: number;
  elapsedMs: number;
  /** tiempo límite del tramo actual (0 = sin límite) */
  limitMs: number;
  stageMs: number;
  baseFare: number;
  damage0: number;
  /** pasajero/paquete a bordo */
  aboard: boolean;
  /** sacudidas acumuladas con el pasajero (taxi) */
  rough: number;
}

export type MissionEvent =
  | { type: 'stage'; msg: string }
  | { type: 'done'; msg: string; reward: number }
  | { type: 'fail'; msg: string; penalty: number }
  | { type: 'cp'; msg: string };

const R_PICK = 24;        // radio para recoger (m)
const R_DROP = 28;        // radio para entregar
const R_CP = 30;          // radio de punto de control

function pick<T>(a: T[]): T { return a[Math.floor(Math.random() * a.length)]; }

/** Lugar aleatorio con distancia dentro de [d0,d1] metros del punto; si no hay, el más cercano al rango. */
function placeAround(from: { la: number; lo: number }, places: MPlace[], d0: number, d1: number, not: MPlace[] = []): MPlace | null {
  const ok = places.filter((p) => !not.includes(p) && !/^\s*$/.test(p.n));
  const inRange = ok.filter((p) => { const d = distM(from.la, from.lo, p.la, p.lo); return d >= d0 && d <= d1; });
  if (inRange.length) return pick(inRange);
  const sorted = ok.filter((p) => distM(from.la, from.lo, p.la, p.lo) > 80).sort((a, b) => Math.abs(distM(from.la, from.lo, a.la, a.lo) - (d0 + d1) / 2) - Math.abs(distM(from.la, from.lo, b.la, b.lo) - (d0 + d1) / 2));
  return sorted[0] ?? null;
}

export function createMission(kind: MissionKind, car: { lat: number; lng: number; damage: number }, places: MPlace[]): Mission | null {
  const from = { la: car.lat, lo: car.lng };
  const base = { kind, elapsedMs: 0, stageMs: 0, damage0: car.damage, aboard: false, rough: 0, queue: [] as MPlace[], total: 1 };
  if (kind === 'escape') return { ...base, stage: 'run', title: 'Huida', target: null, limitMs: 240000, baseFare: 150 };
  if (kind === 'tour') {                                                                                // 4 lugares emblemáticos encadenados, parando en cada uno
    const sights = places.filter((p) => ['attraction', 'museum', 'culture', 'worship', 'stadium', 'hotel'].includes(p.c ?? ''));
    const stops: MPlace[] = []; let cur: { la: number; lo: number } = from;
    for (let i = 0; i < 4; i++) { const p = placeAround(cur, sights, 300, 1100, stops); if (!p) break; stops.push(p); cur = p; }
    if (stops.length < 3) return null;
    return { ...base, stage: 'run', title: `Tour turístico: ${stops.length} paradas`, target: stops[0], queue: stops, total: stops.length, limitMs: 0, baseFare: 40 + stops.length * 25 };
  }
  if (kind === 'taxi' || kind === 'delivery' || kind === 'urgencia') {
    const a = placeAround(from, places, 250, kind === 'urgencia' ? 800 : 900);
    if (!a) return null;
    const b = kind === 'urgencia' ? placeAround(a, places.filter((p) => p.c === 'hospital'), 700, 2200, [a]) : placeAround(a, places, 900, 2200, [a]);
    if (!b) return null;
    const d = distM(a.la, a.lo, b.la, b.lo);
    const nm = { taxi: 'Taxi', delivery: 'Reparto', urgencia: 'Urgencia' }[kind];
    return {
      ...base, stage: 'pickup', title: `${nm}: ${a.n} → ${b.n}`,
      target: a, queue: [a, b], limitMs: 0,
      baseFare: Math.round(kind === 'taxi' ? 12 + (d / 1000) * 14 : kind === 'delivery' ? 25 + (d / 1000) * 22 : 50 + (d / 1000) * 45),
    };
  }
  // contrarreloj: cadena de 5 puntos de control
  const cps: MPlace[] = []; let cur: { la: number; lo: number } = from; let len = 0;
  for (let i = 0; i < 5; i++) {
    const p = placeAround(cur, places, 350, 900, cps); if (!p) break;
    len += distM(cur.la, cur.lo, p.la, p.lo); cps.push(p); cur = p;
  }
  if (cps.length < 3) return null;
  return {
    ...base, stage: 'run', title: `Contrarreloj: ${cps.length} puntos`, target: cps[0], queue: cps, total: cps.length,
    limitMs: Math.round((len / 10 + 25) * 1000), baseFare: Math.round(30 + len / 1000 * 25),
  };
}

/** Tiempo límite de un tramo de entrega: ~34 km/h de media más un margen. */
function dropLimit(a: MPlace, b: MPlace, urgent = false): number { return Math.round((distM(a.la, a.lo, b.la, b.lo) / (urgent ? 13 : 9.5) + (urgent ? 22 : 35)) * 1000); }

export interface CarSnap { lat: number; lng: number; speedKmh: number; damage: number; accel: number }

/** Avanza la misión. Devuelve un evento si algo cambia; `m.target` se actualiza en el sitio. `over` = ya terminó. */
export function stepMission(m: Mission, car: CarSnap, dtMs: number, police: { stars: number; ev: 'busted' | 'escaped' | null }): MissionEvent | null {
  m.elapsedMs += dtMs; m.stageMs += dtMs;
  const left = m.limitMs ? m.limitMs - m.stageMs : Infinity;
  if (m.kind === 'escape') {
    if (m.stage === 'run' && m.stageMs < 400 && police.stars === 0) return null;     // aún sin estrellas: la app las pone justo al empezar
    if (police.ev === 'escaped') return { type: 'done', msg: '¡Despistados! Has escapado', reward: Math.round(m.baseFare - car.damage * 60) };
    if (police.ev === 'busted') return { type: 'fail', msg: 'Te han detenido', penalty: 60 };
    if (left <= 0) return { type: 'fail', msg: 'Se acabó el tiempo: sigues con la policía detrás', penalty: 30 };
    return null;
  }
  if (m.kind === 'taxi' && m.aboard) {
    // el pasajero se queja con frenazos y acelerones bruscos o golpes
    if (Math.abs(car.accel) > 9) m.rough += dtMs / 1000 * 0.5;
    if (car.damage - m.damage0 > 0.02) m.rough += (car.damage - m.damage0) * 0.4; m.damage0 = Math.max(m.damage0, car.damage);
  }
  const t = m.target; if (!t) return null;
  const d = distM(car.lat, car.lng, t.la, t.lo);
  if (m.kind === 'checkpoints' || m.kind === 'tour') {
    const tour = m.kind === 'tour';
    if (left <= 0) return { type: 'fail', msg: `Sin tiempo: ${m.total - m.queue.length}/${m.total} puntos`, penalty: 0 };
    if (d < (tour ? R_DROP : R_CP) && (!tour || Math.abs(car.speedKmh) < 12)) {
      m.queue.shift();
      if (!m.queue.length) {
        if (tour) return { type: 'done', msg: '¡Tour completado! El turista está encantado', reward: m.baseFare };
        const bonus = Math.round(Math.max(0, left) / 1000 * 0.25);
        return { type: 'done', msg: `¡Circuito completado! +${bonus} € por tiempo`, reward: m.baseFare + bonus - Math.round(Math.max(0, car.damage - m.damage0) * 80) };
      }
      m.target = m.queue[0]; if (!tour) m.limitMs += 8000;
      return { type: 'cp', msg: tour ? `📸 Foto ${m.total - m.queue.length}/${m.total}` : `Punto ${m.total - m.queue.length}/${m.total} · +8 s` };
    }
    return null;
  }
  // taxi / reparto
  if (m.stage === 'pickup') {
    if (d < R_PICK && Math.abs(car.speedKmh) < 20) {
      m.stage = 'dropoff'; m.aboard = true; m.stageMs = 0; m.damage0 = car.damage; m.queue.shift(); m.target = m.queue[0];
      m.limitMs = dropLimit(t, m.target, m.kind === 'urgencia');
      return { type: 'stage', msg: m.kind === 'taxi' ? 'Pasajero a bordo. ¡Llévalo a su destino!' : m.kind === 'urgencia' ? 'Herido a bordo. ¡Al hospital, rápido!' : 'Paquete recogido. ¡Entrégalo a tiempo!' };
    }
    return null;
  }
  if (left <= 0) return { type: 'fail', msg: m.kind === 'taxi' ? 'El pasajero se ha bajado cansado de esperar' : m.kind === 'urgencia' ? 'Demasiado tarde: el herido no ha llegado a tiempo' : 'Entrega fuera de plazo', penalty: Math.round(m.baseFare * (m.kind === 'urgencia' ? 0.4 : 0.25)) };
  if (d < R_DROP && Math.abs(car.speedKmh) < 20) {
    const bonus = Math.round(left / 1000 * 0.12);
    const dmg = Math.max(0, car.damage - m.damage0);
    const tip = m.kind === 'taxi' ? Math.round(Math.max(0, 1 - m.rough) * 10) : 0;
    const total = Math.max(5, m.baseFare + bonus + tip - Math.round(dmg * m.baseFare * (m.kind === 'urgencia' ? 3 : 2)));
    return { type: 'done', msg: m.kind === 'taxi' ? `Pasajero entregado${tip ? ` (propina ${tip} €)` : ''}` : m.kind === 'urgencia' ? 'Herido entregado en el hospital' : 'Paquete entregado', reward: total };
  }
  return null;
}

/** Rumbo relativo al morro del coche hacia el objetivo (−180…180). */
export function relBearing(car: { lat: number; lng: number; headingDeg: number }, t: MPlace): number {
  const rel = bearingTo(car.lat, car.lng, t.la, t.lo) - car.headingDeg;
  return ((rel + 540) % 360) - 180;
}

const MONEY_KEY = 'alicantegt.money.v1';
export function loadMoney(): number {
  try { const v = Number(window.localStorage.getItem(MONEY_KEY)); return Number.isFinite(v) ? v : 0; } catch { return 0; }
}
export function saveMoney(v: number) { try { window.localStorage.setItem(MONEY_KEY, String(Math.round(v))); } catch { /* sin almacenamiento */ } }

const TUNE_KEY = 'alicantegt.tune.v1';
export function loadTune(): { engine: number; grip: number } {
  try { const t = JSON.parse(window.localStorage.getItem(TUNE_KEY) ?? '{}'); const f = (v: unknown) => (typeof v === 'number' && v >= 0 && v <= 3 ? Math.floor(v) : 0); return { engine: f(t.engine), grip: f(t.grip) }; } catch { return { engine: 0, grip: 0 }; }
}
export function saveTune(t: { engine: number; grip: number }) { try { window.localStorage.setItem(TUNE_KEY, JSON.stringify(t)); } catch { /* sin almacenamiento */ } }

const OWNED_KEY = 'alicantegt.owned.v1';
/** Coches comprados (los gratuitos siempre están). */
export function loadOwned(free: string[]): string[] {
  try { const a = JSON.parse(window.localStorage.getItem(OWNED_KEY) ?? '[]'); return Array.isArray(a) ? [...new Set([...free, ...a.filter((x): x is string => typeof x === 'string')])] : free; } catch { return free; }
}
/** ¿Se puede usar (gratis o ya comprado)? */
export function isUnlocked(item: { id: string; price?: number }, owned: string[]): boolean { return !item.price || owned.includes(item.id); }
export function saveOwned(ids: string[]) { try { window.localStorage.setItem(OWNED_KEY, JSON.stringify(ids)); } catch { /* sin almacenamiento */ } }
