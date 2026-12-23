import * as THREE from 'three';
import { VehicleLib } from './vehicles';
import { toLocal, toLatLng, heightAt } from './geo';
import { createInitialCarState } from '../game/carPhysics';
import type { CollisionWorld } from './collision';
import type { CarState } from '../types/game';

interface Cop { s: CarState; ry: number; v: number; stuck: number; lx: number; lz: number; active: boolean; ramCd: number }

export type PoliceEvent = 'busted' | 'escaped' | null;

/** Pausa mínima entre dos embestidas de la misma patrulla: sin ella, una patrulla pegada al coche contaba ~12 golpes por segundo (12 % de daño/s). */
export const RAM_COOLDOWN = 1.0;

/** Avanza el enfriamiento de una patrulla y dice si este contacto cuenta como golpe. Devuelve [golpe, nuevo enfriamiento]. */
export function ramStep(cd: number, touching: boolean, dt: number): [boolean, number] {
  cd = Math.max(0, cd - dt);
  if (touching && cd <= 0) return [true, RAM_COOLDOWN];
  return [false, cd];
}

/** ¿La patrulla toca al jugador? A menos de 3,1 m en planta, en marcha y a la misma cota: las patrullas van a ras de suelo,
 así que una bajo un puente (o el jugador en un túnel) no embiste. `carY` < -1e8 = sin dato de altura (se ignora). */
export function copRams(d: number, copV: number, carY: number, copY: number): boolean {
  return d < 3.1 && copV > 3 && (carY < -1e8 || Math.abs(carY - copY) < 1.6);
}

/** ¿Cuenta como exceso de velocidad? En helicóptero no hay límite. */
export function speeding(kmh: number, heli: boolean): boolean { return kmh > 135 && !heli; }

/** ¿Pueden detenerte? Casi parado y con una patrulla a menos de 16 m; en helicóptero, solo si está posado en el suelo (`rel` = m sobre el terreno), no en vuelo ni en una azotea. */
export function canBust(kmh: number, near: number, heli: { landed: boolean } | undefined, rel: number): boolean {
  return kmh < 8 && near < 16 && (!heli || (heli.landed && Math.abs(rel) < 3));
}

/**
 * Persecución policial: nivel de búsqueda (0-3 estrellas) que sube con las infracciones (velocidad excesiva, choques)
 * y baja si despistas a los coches (lejos y un rato sin que te vean) o se resuelve si te paras cerca de ellos unos segundos.
 * Los coches patrulla chocan con los edificios como el jugador (CollisionWorld.resolve, sin la máscara de calzada), sin IA de rutas:
 * van hacia ti, giran con limitación y rebotan en las paredes; si se atascan, reaparecen detrás.
 */
export class Police {
  stars = 0;
  private heat = 0;
  private cops: Cop[] = [];
  private set;
  private lib = new VehicleLib();
  // luces de la sirena: alcance corto y caída física; antes (18 de día / 55 de noche, caída 1,6, 28 m) teñían de azul o rojo toda la pantalla en cada destello con la patrulla cerca (los «fotogramas azules»)
  private lights = [new THREE.PointLight(0xff2020, 0, 16, 2), new THREE.PointLight(0x2050ff, 0, 16, 2)];
  private tmpM = new THREE.Matrix4(); private tmpQ = new THREE.Quaternion(); private tmpV = new THREE.Vector3(); private tmpS = new THREE.Vector3(1, 1, 1);
  private white = new THREE.Color(0xf4f4f6);
  private t = 0; private overspeed = 0; private lostFor = 0; private nearStill = 0; private cool = 0;
  /** Distancia al coche patrulla más cercano (m), para el sonido de la sirena. */
  nearest = Infinity;
  /** distancia mínima de aparición de las patrullas (m) y su velocidad respecto a la tuya: la misión «Huida» las separa y las iguala para que se pueda escapar */
  spawnMin = 110; speedK = 1.12; speedBias = 3;
  private last = { px: 0, pz: 0, hd: 0 };

  constructor(private scene: THREE.Scene, private coll: () => CollisionWorld | null) {
    this.set = this.lib.makeSet('police', 2, false);
    this.set.addTo(scene);
    this.hide();
    for (const l of this.lights) scene.add(l);
  }

  private hide() {
    for (let i = 0; i < 2; i++) { this.tmpM.compose(this.tmpV.set(0, -500, 0), this.tmpQ.identity(), this.tmpS); this.set.set(i, this.tmpM, this.white); }
    this.set.count = 0; this.set.flush();
  }

  /** Sube el nivel de búsqueda (la primera infracción da 1 estrella; con persecución en curso, la siguiente sube más rápido). */
  report(weight: number) {
    const { px, pz, hd } = this.last;
    if (this.cool > 0 && this.stars === 0) return;
    this.heat = Math.min(3.2, this.heat + weight);
    const want = Math.min(3, Math.floor(this.heat + 0.05));
    if (want > this.stars) { this.stars = want; this.ensureCops(px, pz, hd); }
  }

  private spawn(c: Cop, px: number, pz: number, hd: number) {
    const coll = this.coll();
    for (let k = 0; k < 14; k++) {                                       // busca un punto de calzada a 110-170 m, preferiblemente detrás del jugador
      const a = hd + Math.PI + (Math.random() - 0.5) * (k < 7 ? 1.6 : 6.28), r = this.spawnMin + Math.random() * 60;
      const x = px + Math.sin(a) * r, z = pz - Math.cos(a) * r;
      const ll = toLatLng(x, z);
      c.s.lat = ll.lat; c.s.lng = ll.lng; c.s.speedMps = 0;
      if (!coll) break;
      const imp = coll.resolve(c.s, 0, false);
      if (imp === 0) break;
    }
    const l = toLocal(c.s.lat, c.s.lng);
    c.lx = l.x; c.lz = l.z; c.stuck = 0; c.v = 6; c.active = true; c.ramCd = 0;
    c.ry = Math.atan2(px - l.x, pz - l.z);
  }

  private ensureCops(px: number, pz: number, hd: number) {
    const want = this.stars >= 3 ? 2 : 1;
    while (this.cops.length < want) this.cops.push({ s: createInitialCarState(), ry: 0, v: 0, stuck: 0, lx: 0, lz: 0, active: false, ramCd: 0 });
    for (let i = 0; i < want; i++) if (!this.cops[i].active) this.spawn(this.cops[i], px, pz, hd);
  }

  /** Para todo (reinicio de partida). */
  clear() { this.stars = 0; this.heat = 0; this.cops.length = 0; this.hide(); for (const l of this.lights) l.intensity = 0; this.nearest = Infinity; this.overspeed = 0; }

  /** `carY`: altura de la superficie bajo el jugador (puente/túnel incluidos); las patrullas van a ras de suelo y no embisten desde otra cota. */
  update(dt: number, state: CarState, night: boolean, carY = -1e9): PoliceEvent {
    this.t += dt;
    if (this.cool > 0) this.cool -= dt;
    const p = toLocal(state.lat, state.lng);
    const hd = state.headingDeg * Math.PI / 180;
    this.last.px = p.x; this.last.pz = p.z; this.last.hd = hd;
    const kmh = Math.abs(state.speedKmh);
    // infracciones: ir muy rápido unos segundos (en helicóptero no hay límite de velocidad)
    if (speeding(kmh, !!state.heli)) { this.overspeed += dt; if (this.overspeed > 3.5) { this.report(this.stars ? 0.6 * dt : 1); if (!this.stars) this.overspeed = 0; } }
    else this.overspeed = Math.max(0, this.overspeed - dt);
    if (!this.stars) { this.heat = Math.max(0, this.heat - dt * 0.025); this.nearest = Infinity; for (const l of this.lights) l.intensity = 0; return null; }

    let ev: PoliceEvent = null;
    let near = Infinity;
    for (const c of this.cops) {
      if (!c.active) continue;
      const dx = p.x - c.lx, dz = p.z - c.lz, d = Math.hypot(dx, dz);
      near = Math.min(near, d);
      // gira hacia el jugador (máx. ~110°/s, menos a gran velocidad) y acelera hasta superarle un poco
      const want = Math.atan2(dx, dz);
      let da = want - c.ry; da = Math.atan2(Math.sin(da), Math.cos(da));
      const maxTurn = (1.9 - Math.min(c.v, 40) * 0.025) * dt;
      c.ry += Math.max(-maxTurn, Math.min(maxTurn, da));
      const top = Math.min(45, Math.max(16, Math.abs(state.speedMps) * this.speedK + this.speedBias)) * (this.stars >= 3 ? 1.08 : 1);
      const tgt = d < 9 && Math.abs(da) < 0.6 ? Math.max(Math.abs(state.speedMps), 6) : Math.abs(da) > 1.0 ? 8 : top;
      c.v += Math.max(-26 * dt, Math.min(14 * dt, tgt - c.v));
      c.lx += Math.sin(c.ry) * c.v * dt; c.lz += Math.cos(c.ry) * c.v * dt;
      const ll = toLatLng(c.lx, c.lz);
      c.s.lat = ll.lat; c.s.lng = ll.lng; c.s.headingDeg = (Math.PI - c.ry) * 180 / Math.PI; c.s.speedMps = c.v;
      const imp = this.coll()?.resolve(c.s, 0, false) ?? 0;
      if (imp > 0.2) c.v *= 1 - Math.min(0.6, imp * 0.7);
      const l2 = toLocal(c.s.lat, c.s.lng); c.lx = l2.x; c.lz = l2.z;
      // atascado → reaparece detrás
      c.stuck = c.v < 2.5 && d > 14 ? c.stuck + dt : Math.max(0, c.stuck - dt);
      if (c.stuck > 2.5 || d > 420) this.spawn(c, p.x, p.z, hd);
      // embestida: contacto con el coche del jugador
      const [hit, cd] = ramStep(c.ramCd, copRams(d, c.v, carY, heightAt(c.lx, c.lz)), dt); c.ramCd = cd;           // como mucho un golpe por segundo y patrulla
      if (hit) { state.speedMps *= 0.85; state.shake = Math.max(state.shake, 0.35); state.damage = Math.min(1, state.damage + 0.01); c.v *= 0.5; }
    }
    this.nearest = near;

    // te paras con la policía encima → detenido
    if (canBust(kmh, near, state.heli, carY - heightAt(p.x, p.z))) { this.nearStill += dt; if (this.nearStill > 3) { ev = 'busted'; } } else this.nearStill = Math.max(0, this.nearStill - dt * 2);
    // despistados: lejos mucho rato
    if (near > 200) { this.lostFor += dt; this.heat = Math.max(0, this.heat - dt * 0.12); if (this.lostFor > 9) ev = 'escaped'; } else this.lostFor = Math.max(0, this.lostFor - dt * 1.5);   // si te alcanzan un momento, pierdes parte del progreso pero no todo
    if (near < 230) this.heat = Math.min(3.2, this.heat + dt * 0.003 * (kmh > 60 ? 1 : 0));
    if (this.heat < 0.9) this.heat = 0.9;
    if (ev) { this.stars = 0; this.heat = 0; this.cops.length = 0; this.hide(); this.cool = 25; this.nearStill = 0; this.lostFor = 0; for (const l of this.lights) l.intensity = 0; this.nearest = Infinity; return ev; }

    // dibujo
    let n = 0;
    for (const c of this.cops) {
      if (!c.active) continue;
      this.tmpQ.setFromAxisAngle(this.tmpV.set(0, 1, 0), c.ry);
      this.tmpM.compose(this.tmpV.set(c.lx, heightAt(c.lx, c.lz) + 0.12, c.lz), this.tmpQ, this.tmpS);
      this.set.set(n, this.tmpM, this.white, c.v < 4 ? 2 : 1, 0, 0);
      n++;
    }
    this.set.count = n; this.set.flush();
    // destellos rojo/azul alternos en la patrulla más cercana
    const flash = Math.sin(this.t * 16) > 0;
    const first = this.cops.find((c) => c.active);
    for (let i = 0; i < 2; i++) {
      const l = this.lights[i];
      if (first) {
        l.position.set(first.lx + (i ? 0.4 : -0.4), heightAt(first.lx, first.lz) + 1.9, first.lz);
        l.intensity = ((i === 0) === flash ? 1 : 0.05) * (night ? 5 : 2.5);
      } else l.intensity = 0;
    }
    return null;
  }
}
