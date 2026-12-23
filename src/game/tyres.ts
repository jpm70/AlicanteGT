import type { CarState, ControlInput, TyreSlip } from '../types/game';

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/**
 * Cuánto patina cada rueda, de 0 a 1: [delantera izquierda, delantera derecha, trasera izquierda, trasera derecha]. De ahí salen las marcas y el humo.
 * La frenada marca cuando chirría (engineAudio.ts). En curva hay que apurar bastante más: con el teclado casi cualquier giro llega al límite de agarre y cada esquina
 * quedaría llena de rayas.
 */
export function tyreSlip(s: CarState, input: ControlInput, out: TyreSlip): TyreSlip {
  const v = Math.abs(s.speedMps), kmh = v * 3.6;
  const curve = clamp01((Math.abs(s.latAccel) - 16) / 6) * clamp01((kmh - 50) / 45);
  const outer = curve * 0.5, inner = curve * 0.12, right = s.latAccel > 0;                          // girando a la derecha carga el lado izquierdo
  const lock = input.brake && s.speedMps > 0 ? clamp01((s.brakeK - 0.7) / 0.3) * clamp01((kmh - 45) / 70) : 0;      // frenada a fondo a velocidad
  const hand = input.handbrake ? (v > 1.2 ? Math.min(1, 0.35 + v / 10) : input.throttle ? s.throttleK : 0) : 0;      // freno de mano: bloquea las de atrás; parado y acelerando, las quema
  const slide = clamp01((Math.abs(s.driftSlipRad) - 0.1) / 0.2) * Math.min(1, v / 6);
  const rear = Math.max(hand, slide, lock * 0.45);
  out[0] = Math.max(lock * 0.7, right ? outer : inner);
  out[1] = Math.max(lock * 0.7, right ? inner : outer);
  out[2] = Math.max(rear, right ? outer : inner);
  out[3] = Math.max(rear, right ? inner : outer);
  return out;
}
