import type { CarState } from '../types/game';

/** Reparación en curso (el taller rápido de la tecla F): estado de partida para bajar el daño de forma lineal. */
export interface Repair { t: number; d0: number; z0: number[]; r0: number }

export const REPAIR_SECONDS = 2.5;

export function startRepair(st: CarState): Repair {
  return { t: 0, d0: st.damage, z0: [...st.dmgZ], r0: st.dirt ?? 0 };
}

/** Avanza la reparación dt segundos. Devuelve 'cancelled' si el coche arranca, 'done' al terminar y 'running' mientras tanto. */
export function stepRepair(rp: Repair, state: CarState, dt: number): 'running' | 'done' | 'cancelled' {
  if (Math.abs(state.speedKmh) > 10) return 'cancelled';
  rp.t += dt;
  const k = Math.max(0, 1 - rp.t / REPAIR_SECONDS);
  state.damage = rp.d0 * k; state.dirt = rp.r0 * k;
  for (let i = 0; i < 4; i++) state.dmgZ[i] = rp.z0[i] * k;
  if (rp.t >= REPAIR_SECONDS) { state.damage = 0; state.dmgZ.fill(0); state.dirt = 0; return 'done'; }
  return 'running';
}

/**
 * Reparte el daño de un golpe por zonas del coche [morro, trasera, izquierda, derecha].
 * El obstáculo empuja al coche hacia fuera, así que el contacto está en el lado contrario al desplazamiento (en ejes del coche).
 * dN/dE: desplazamiento en metros (norte/este) que ha sufrido el coche al resolver el choque.
 */
export function addCrashDamage(state: CarState, dN: number, dE: number, force: number): void {
  const h = state.headingDeg * Math.PI / 180, fx = Math.sin(h), fz = Math.cos(h);          // adelante (este, norte)
  let hf = -(dE * fx + dN * fz), hr = -(dE * fz - dN * fx);                                 // hacia delante / hacia la derecha del golpe
  if (Math.hypot(hf, hr) < 0.003) { hf = state.speedMps >= 0 ? 1 : -1; hr = 0; }          // sin desplazamiento medible: por el sentido de la marcha
  const m = Math.hypot(hf, hr); hf /= m; hr /= m;
  const z = state.dmgZ, add = force * 0.3;
  z[0] = Math.min(1, z[0] + add * Math.max(0, hf)); z[1] = Math.min(1, z[1] + add * Math.max(0, -hf));
  z[2] = Math.min(1, z[2] + add * Math.max(0, -hr)); z[3] = Math.min(1, z[3] + add * Math.max(0, hr));
  state.damage = Math.min(1, state.damage + force * 0.22);
}
