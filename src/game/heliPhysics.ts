import type { CarState, ControlInput, HeliState } from '../types/game';
import { toLatLng, toLocal } from '../world/geo';

/** Vuelo arcade de un helicóptero ligero.
 *  - W / S inclinan el morro: el rotor empuja hacia delante o hacia atrás (la velocidad crece poco a poco y se conserva al girar: derrapa en el aire).
 *  - A / D giran sobre sí mismo (pedales del rotor de cola); en vuelo rápido además se ladea.
 *  - Espacio sube y Mayús baja (colectivo; en el táctil «Subir» y «Bajar»); sin tocarlos mantiene la altura.
 *  Antes de despegar el rotor tarda unos segundos en coger vueltas. Posado en el suelo o en una azotea no se desliza. */

const G = 9.81;
/** Inclinación máxima del morro (rad) y empuje horizontal que da (m/s² por unidad de tan). */
const PITCH_MAX = 0.3, PITCH_BACK = 0.18, THRUST_K = 2.3;
/** Resistencia: lineal + cuadrática (punta ≈ 235 km/h con el morro abajo del todo). */
const DRAG1 = 0.02, DRAG2 = 0.0014;
/** Frenada al soltar adelante/atrás (1/s): de punta a casi parado en unos 10 s, para poder quedarse quieto sobre un sitio. */
const HOLD_BRAKE = 0.25;
/** Resistencia lateral extra: el fuselaje no va de lado mucho tiempo. */
const SIDE_DRAG = 0.55;
/** Giro máximo (rad/s ≈ 75°/s) y velocidad vertical al subir y al bajar (m/s). */
const YAW_MAX = 1.3, CLIMB = 9, SINK = 7.5;
/** Tiempo que tarda el rotor en coger vueltas (s). */
const SPOOL_S = 3.5;
/** Por encima de esta velocidad de bajada, tocar el suelo es un golpe (m/s). */
export const HARD_LANDING = 5.5;
/** Techo de vuelo sobre el terreno (m): más alto ya no se cargan detalles y el mundo se ve vacío. */
export const CEILING = 450;

export interface HeliInput extends ControlInput { up?: boolean; down?: boolean }

export function createHeli(y: number): HeliState {
  return { y, vx: 0, vz: 0, vy: 0, yawRate: 0, pitch: 0, roll: 0, rotor: 0, rotorAngle: 0, tailAngle: 0, landed: true };
}

function damp(c: number, t: number, l: number, dt: number) { return c + (t - c) * (1 - Math.exp(-l * dt)); }

/**
 * Un paso de vuelo. `floorAt(x, z)` = cota absoluta (m) donde se posa: terreno, azotea o agua. `terrainAt` = terreno (para el techo de vuelo).
 * Devuelve la velocidad vertical con la que ha tocado el suelo en este paso (0 si no lo ha tocado): el que llama decide si es un golpe.
 */
export function stepHeli(s: CarState, input: HeliInput, dt: number, floorAt: (x: number, z: number) => number, terrainAt: (x: number, z: number) => number): number {
  const H = s.heli!;
  H.rotor = Math.min(1, H.rotor + dt / SPOOL_S);
  const power = H.rotor >= 0.98 ? 1 : 0;                                              // con el rotor aún arrancando no despega
  const steer = Math.abs(input.steer ?? 0) > 0.02 ? input.steer! : (input.right ? 1 : 0) - (input.left ? 1 : 0);
  const fwd = input.throttle ? 1 : input.brake ? -1 : 0;
  const vIn = input.up ? 1 : input.down ? -1 : 0;

  // guiñada: en el suelo solo con el rotor a vueltas
  H.yawRate = damp(H.yawRate, steer * YAW_MAX * (H.landed ? 0.6 * power : 1), 4, dt);
  s.headingDeg = (s.headingDeg + H.yawRate * dt * 180 / Math.PI + 360) % 360;
  const h = s.headingDeg * Math.PI / 180, fx = Math.sin(h), fz = -Math.cos(h);

  // inclinación del morro y alabeo (solo en el aire)
  const air = !H.landed;
  H.pitch = damp(H.pitch, air ? (fwd > 0 ? PITCH_MAX : fwd < 0 ? -PITCH_BACK : 0) : 0, 2.6, dt);
  const sp0 = Math.hypot(H.vx, H.vz);
  H.roll = damp(H.roll, air ? steer * 0.32 * Math.min(1, 0.25 + sp0 / 30) : 0, 3, dt);

  if (air) {
    const a = G * Math.tan(H.pitch) * THRUST_K;
    H.vx += fx * a * dt; H.vz += fz * a * dt;
    const sp = Math.hypot(H.vx, H.vz), k = DRAG1 + DRAG2 * sp + (fwd === 0 ? HOLD_BRAKE : 0);   // al soltar W/S el piloto nivela y se va parando
    H.vx -= H.vx * k * dt; H.vz -= H.vz * k * dt;
    const side = H.vx * fz - H.vz * fx;                                                // componente lateral (derecha +)
    const ds = side * (1 - Math.exp(-SIDE_DRAG * dt));
    H.vx -= fz * ds; H.vz += fx * ds;
  } else {                                                                            // posado: patines contra el suelo
    H.vx = damp(H.vx, 0, 8, dt); H.vz = damp(H.vz, 0, 8, dt);
  }

  // colectivo: sube, baja o mantiene la altura
  const p = toLocal(s.lat, s.lng);
  const terr = terrainAt(p.x, p.z);
  let tvy = vIn > 0 ? CLIMB * power : vIn < 0 ? -SINK : 0;
  if (H.y - terr > CEILING && tvy > 0) tvy = 0;
  if (power < 1 && !H.landed) tvy = -SINK;                                           // sin vueltas no se sostiene
  H.vy = damp(H.vy, tvy, 2.4, dt);
  if (H.landed && H.vy < 0) H.vy = 0;

  const nx = p.x + H.vx * dt, nz = p.z + H.vz * dt;
  const floor = floorAt(nx, nz);
  if (power >= 1 && H.vy < 0) H.vy = Math.max(H.vy, -(0.9 + (H.y - floor) * 0.8));       // efecto suelo: cerca de él la bajada se frena sola (aterrizar no es chocar)
  H.y += H.vy * dt;
  let touch = 0;
  if (H.y <= floor) {
    if (!H.landed) touch = -H.vy;
    H.y = floor; H.vy = Math.max(0, H.vy);
    H.landed = vIn <= 0 || power < 1;
  } else if (H.y > floor + 0.08) {
    H.landed = false;
  }
  if (H.landed && H.vy <= 0) H.y = floor;                                              // posado: sigue el suelo al rodar despacio (o al bajar de la azotea)

  const ll = toLatLng(nx, nz);
  s.lat = ll.lat; s.lng = ll.lng;
  const spd = Math.hypot(H.vx, H.vz);
  s.speedMps = H.vx * fx + H.vz * fz;                                                  // con signo (marcha atrás en el aire)
  s.speedKmh = spd * 3.6;
  s.rpm = 0.2 + 0.8 * H.rotor;
  s.gear = 'H';
  s.yawRate = H.yawRate;
  s.bodyPitchRad = 0; s.bodyRollRad = 0; s.steerCmd = steer * 0.3;
  s.isBraking = false; s.isDrifting = false; s.driftSlipRad = 0; s.brakeIntensity = 0; s.driftIntensity = 0;
  s.throttleK = fwd > 0 ? 1 : 0;
  H.rotorAngle = (H.rotorAngle + dt * H.rotor * 42) % (Math.PI * 2);                  // ~400 rpm a pleno
  H.tailAngle = (H.tailAngle + dt * H.rotor * 190) % (Math.PI * 2);
  return touch;
}
