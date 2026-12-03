import * as THREE from 'three';
import type { AtmosphereMode, CarPaintPreset, CarState } from '../types/game';
import { VehicleLib, VARIANT_LEN, type VariantId } from '../world/vehicles';
import type { SportsCarRig } from './createSportsCar';

/** Modelos de calle elegibles: reutilizan la carrocería del tráfico (cuerpo redondeado, parrilla, faros, matrícula…). */
export type RoadModelId = Extract<VariantId, 'sedan' | 'hatch' | 'suv' | 'pickup' | 'taxi' | 'minivan' | 'van'>;

const BEAM_Z: Record<string, number> = { sedan: 2.2, hatch: 2.0, suv: 2.3, pickup: 2.6, taxi: 2.2, minivan: 2.3, van: 2.3 };

/**
 * Coche del jugador con carrocería de turismo/SUV/pickup: mismo contrato que `createSportsCar` (inclinación, frenos, luces,
 * pintura apagada y sucia por daños y polvo), pero sin ruedas que giran ni abolladuras por zona.
 */
export function createRoadCar(model: RoadModelId, paint: CarPaintPreset, atmosphere: AtmosphereMode): SportsCarRig {
  const root = new THREE.Group();
  const chassisGroup = new THREE.Group();
  root.add(chassisGroup);
  const lib = new VehicleLib();
  const set = lib.makeSet(model, 1, false);
  const holder = new THREE.Group();
  holder.rotation.y = Math.PI;                                    // los modelos del tráfico miran a +Z; el coche del jugador a −Z
  chassisGroup.add(holder);
  set.addTo(holder as unknown as THREE.Scene);                       // solo usa scene.add(...)

  const color = new THREE.Color(), dust = new THREE.Color(0x9b8a70), dark = new THREE.Color(0x3a3a3c);
  const m = new THREE.Matrix4();
  let hex = paint.hex, night = atmosphere === 'night';
  m.identity();

  // sombra de contacto suave bajo el coche
  const len = VARIANT_LEN[model];
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(2.4, len + 0.8), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false }));
  sh.rotation.x = -Math.PI / 2; sh.position.y = 0.02; sh.renderOrder = 1;
  root.add(sh);

  // haces de luz de los faros (conos aditivos suaves), solo de noche
  const cone = new THREE.ConeGeometry(1.2, 10, 20, 1, true); cone.translate(0, -5, 0); cone.rotateX(Math.PI / 2);   // punta en el origen, abre hacia −Z
  const coneMat = new THREE.MeshBasicMaterial({ color: 0xfff1cc, transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const beams = [-0.62, 0.62].map((x) => { const b = new THREE.Mesh(cone, coneMat); b.position.set(x, 0.72, -BEAM_Z[model]); b.rotation.x = 0.04; b.visible = night; root.add(b); return b; });

  const apply = (brake: number, dmg: number, dirt: number) => {
    color.setHex(hex).lerp(dark, Math.min(0.55, dmg * 0.6));
    if (dirt > 0.01) color.lerp(dust, Math.min(0.5, dirt * 0.5));
    set.set(0, m, color, 1 + brake * 1.8, 0, 0);
    set.flush();
  };
  lib.setLightLevel(night ? 1 : 0);
  apply(0, 0, 0);

  let lastKey = '';
  const updateFromState = (state: CarState, dt: number) => {
    void dt;
    chassisGroup.rotation.x = state.bodyPitchRad;
    chassisGroup.rotation.z = state.bodyRollRad;
    const brake = Math.round((state.brakeIntensity ?? 0) * 4) / 4, dmg = Math.round((state.damage ?? 0) * 20) / 20, dirt = Math.round((state.dirt ?? 0) * 20) / 20;
    const key = `${brake}|${dmg}|${dirt}|${hex}`;
    if (key !== lastKey) { lastKey = key; apply(brake, dmg, dirt); }                // solo se reescribe el color/luces cuando cambian
  };

  return {
    root,
    chassisGroup,
    updateFromState,
    setPaint: (p) => { hex = p.hex; lastKey = ''; },
    setAtmosphere: (mode) => { night = mode === 'night'; lib.setLightLevel(night ? 1 : mode === 'sunset' ? 0.25 : 0); for (const b of beams) b.visible = night; },
    setBodyVisible: (v) => { chassisGroup.visible = v; sh.visible = v; if (!v) for (const b of beams) b.visible = false; else for (const b of beams) b.visible = night; },
    dispose: () => { set.dispose(); lib.dispose(); cone.dispose(); coneMat.dispose(); sh.geometry.dispose(); (sh.material as THREE.Material).dispose(); },
  };
}
