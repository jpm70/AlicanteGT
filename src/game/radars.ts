import * as THREE from 'three';
import { heightAt } from '../world/geo';

/** Radares fijos reales (OSM highway=speed_camera → public/world/radars.json, tools/pbf_radars.py). Coordenadas locales (m). */
export interface Radar { x: number; z: number; v: number; d: number }

export async function loadRadars(base: string): Promise<Radar[]> {
  try { return (await (await fetch(`${base}world/radars.json`)).json()) as Radar[]; } catch { return []; }
}

/** Poste gris con la cabina del radar y un objetivo oscuro (visible desde lejos, sin textura). */
export function buildRadarProps(rs: Radar[]): THREE.Group {
  const g = new THREE.Group(); g.name = 'Radars';
  const pole = new THREE.MeshStandardMaterial({ color: 0x6b7077, roughness: 0.7, metalness: 0.4 });
  const box = new THREE.MeshStandardMaterial({ color: 0xb9bdc2, roughness: 0.5, metalness: 0.3 });
  const lens = new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.2, metalness: 0.6 });
  for (const r of rs) {
    const y = heightAt(r.x, r.z), a = new THREE.Group();
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 5.2, 8), pole); p.position.y = 2.6; a.add(p);
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.6, 0.55), box); b.position.y = 5.4; a.add(b);
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.3, 0.06), lens); l.position.set(0, 5.4, 0.3); a.add(l);
    a.position.set(r.x, y, r.z);
    if (r.d >= 0) a.rotation.y = -THREE.MathUtils.degToRad(r.d) + Math.PI;
    g.add(a);
  }
  return g;
}

export type RadarEvent = { kind: 'warn' | 'flash'; limit: number; speed: number; dist: number };

/** Aviso a ~220 m si vas por encima del límite y flash + multa al pasar (a <10 m) con más de límite + 5 km/h. */
export class RadarWatcher {
  private warnedAt = new Map<number, number>();
  private firedAt = new Map<number, number>();
  constructor(readonly radars: Radar[]) {}

  update(x: number, z: number, speedKmh: number, headingDeg: number, nowS: number): RadarEvent | null {
    const fx = Math.sin(THREE.MathUtils.degToRad(headingDeg)), fz = -Math.cos(THREE.MathUtils.degToRad(headingDeg));
    const sp = Math.abs(speedKmh);
    for (let i = 0; i < this.radars.length; i++) {
      const r = this.radars[i], dx = r.x - x, dz = r.z - z, d = Math.hypot(dx, dz);
      if (d > 230) continue;
      const lim = r.v > 0 ? r.v : 50, ahead = (dx * fx + dz * fz) / (d || 1);
      if (d < 10 && nowS - (this.firedAt.get(i) ?? -99) > 20) {
        this.firedAt.set(i, nowS);
        if (sp > lim + 5) return { kind: 'flash', limit: lim, speed: Math.round(sp), dist: Math.round(d) };
      } else if (d > 40 && ahead > 0.6 && sp > lim + 5 && nowS - (this.warnedAt.get(i) ?? -99) > 40) {
        this.warnedAt.set(i, nowS);
        return { kind: 'warn', limit: lim, speed: Math.round(sp), dist: Math.round(d) };
      }
    }
    return null;
  }
}
