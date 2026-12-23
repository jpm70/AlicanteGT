import * as THREE from 'three';
import type { AtmosphereMode, CarPaintPreset, CarState } from '../types/game';
import type { SportsCarRig } from './createSportsCar';

/**
 * Helicóptero ligero del jugador (diseño propio y genérico, no copia de ningún modelo real): cabina redondeada con cristalera grande,
 * carenado del motor, botalón de cola con deriva y estabilizador, rotor de cola a la izquierda, rotor principal de cuatro palas y patines.
 * Mira a −Z, como los coches del jugador; el origen está en el suelo, bajo los patines. Mismo contrato que los coches (`SportsCarRig`).
 */
export function createHelicopter(paint: CarPaintPreset, atmosphere: AtmosphereMode): SportsCarRig {
  const root = new THREE.Group();
  const chassisGroup = new THREE.Group();                         // se inclina (morro y alabeo) alrededor del centro de la cabina
  chassisGroup.position.y = 1.4;
  root.add(chassisGroup);
  const body = new THREE.Group(); body.position.y = -1.4; chassisGroup.add(body);

  const paintMat = new THREE.MeshStandardMaterial({ color: paint.hex, metalness: 0.45, roughness: 0.32, envMapIntensity: 1.2 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf2f2ee, metalness: 0.2, roughness: 0.4 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x24272c, metalness: 0.5, roughness: 0.5 });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x9aa1a8, metalness: 0.85, roughness: 0.3 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x1d2c38, metalness: 0.65, roughness: 0.06, envMapIntensity: 2.0 });
  const bladeMat = new THREE.MeshStandardMaterial({ color: 0x2b2e33, metalness: 0.3, roughness: 0.55 });
  const navR = new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff2020, emissiveIntensity: 1 });
  const navG = new THREE.MeshStandardMaterial({ color: 0x004000, emissive: 0x20ff40, emissiveIntensity: 1 });
  const beaconMat = new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff3010, emissiveIntensity: 0 });
  const discMat = new THREE.MeshBasicMaterial({ color: 0x1a1c20, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });

  const add = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = body, shadow = true) => {
    const mesh = new THREE.Mesh(g, m); mesh.castShadow = shadow; mesh.receiveShadow = false; parent.add(mesh); return mesh;
  };
  const ell = (rx: number, ry: number, rz: number, x: number, y: number, z: number, seg = 28) => new THREE.SphereGeometry(1, seg, Math.round(seg * 0.6)).scale(rx, ry, rz).translate(x, y, z);
  const tube = (a: THREE.Vector3, b: THREE.Vector3, r: number) => {
    const d = b.clone().sub(a), L = d.length();
    const g = new THREE.CylinderGeometry(r, r, L, 10);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    return g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  };

  // --- fuselaje ---
  const fuselage = new THREE.Group(); body.add(fuselage);
  add(ell(0.95, 0.88, 1.9, 0, 1.38, -0.2), paintMat, fuselage);                                   // cabina
  add(ell(0.9, 0.62, 1.2, 0, 1.05, 0.35), paintMat, fuselage);                                    // panza
  add(ell(0.88, 0.78, 1.15, 0, 1.55, -1.0), glassMat, fuselage);                                  // cristalera delantera
  for (const sx of [-1, 1]) add(ell(0.08, 0.5, 0.62, sx * 0.9, 1.52, 0.05, 16), glassMat, fuselage);   // ventanillas de las puertas
  add(ell(0.97, 0.1, 1.75, 0, 1.0, -0.15), whiteMat, fuselage);                                   // franja blanca a lo largo
  add(new THREE.CapsuleGeometry(0.42, 1.5, 6, 14).rotateX(Math.PI / 2).translate(0, 2.2, 0.35), paintMat, fuselage);   // carenado del motor
  add(new THREE.CylinderGeometry(0.3, 0.38, 0.35, 14).translate(0, 2.08, 1.35), darkMat, fuselage);   // tobera
  // botalón de cola, deriva y estabilizador
  add(new THREE.CylinderGeometry(0.13, 0.34, 4.4, 16).rotateX(Math.PI / 2).translate(0, 1.62, 3.4), paintMat, fuselage);
  add(new THREE.BoxGeometry(0.07, 1.25, 0.75).translate(0, 0, 0).rotateX(-0.35).translate(0, 2.05, 5.45), paintMat, fuselage);
  add(new THREE.BoxGeometry(1.7, 0.05, 0.38).translate(0, 1.62, 4.7), paintMat, fuselage);
  for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.05, 0.3, 0.32).translate(sx * 0.85, 1.7, 4.7), whiteMat, fuselage);   // aletas en las puntas
  // luces
  add(new THREE.SphereGeometry(0.06, 8, 6).translate(-0.96, 1.42, -0.4), navR, fuselage, false);    // navegación: roja a la izquierda, verde a la derecha
  add(new THREE.SphereGeometry(0.06, 8, 6).translate(0.96, 1.42, -0.4), navG, fuselage, false);
  const beacon = add(new THREE.SphereGeometry(0.09, 10, 8).translate(0, 2.68, 1.0), beaconMat, fuselage, false);   // anticolisión
  const tailLight = add(new THREE.SphereGeometry(0.05, 8, 6).translate(0, 2.6, 5.7), beaconMat, fuselage, false);

  // --- patines ---
  for (const sx of [-1, 1]) {
    add(tube(new THREE.Vector3(sx * 1.05, 0.08, -1.55), new THREE.Vector3(sx * 1.05, 0.08, 1.5), 0.05), metalMat);
    add(tube(new THREE.Vector3(sx * 1.05, 0.08, -1.55), new THREE.Vector3(sx * 1.05, 0.3, -1.9), 0.05), metalMat);   // puntera curvada hacia arriba
    for (const z of [-0.85, 0.75]) add(tube(new THREE.Vector3(sx * 1.05, 0.08, z), new THREE.Vector3(sx * 0.55, 0.72, z), 0.045), metalMat);   // patas
  }
  for (const z of [-0.85, 0.75]) add(tube(new THREE.Vector3(-0.55, 0.72, z), new THREE.Vector3(0.55, 0.72, z), 0.045), metalMat);

  // --- rotor principal ---
  add(new THREE.CylinderGeometry(0.09, 0.12, 0.5, 10).translate(0, 2.62, 0.2), metalMat);           // mástil
  const rotor = new THREE.Group(); rotor.position.set(0, 2.88, 0.2); body.add(rotor);
  add(new THREE.CylinderGeometry(0.22, 0.22, 0.14, 12), darkMat, rotor);                            // cabeza del rotor
  const blades: THREE.Mesh[] = [];
  for (let k = 0; k < 4; k++) {
    const b = add(new THREE.BoxGeometry(0.28, 0.04, 4.9).translate(0, 0, 2.6), bladeMat, rotor);
    b.rotation.y = k * Math.PI / 2; blades.push(b);
    add(new THREE.BoxGeometry(0.29, 0.042, 0.35).translate(0, 0, 4.9), new THREE.MeshStandardMaterial({ color: 0xd8d24a, roughness: 0.6 }), b, false);   // puntas pintadas
  }
  const disc = add(new THREE.CircleGeometry(5.1, 48).rotateX(-Math.PI / 2), discMat, rotor, false);  // estela de las palas a pleno régimen

  // --- rotor de cola (lado izquierdo) ---
  const tail = new THREE.Group(); tail.position.set(-0.14, 2.15, 5.6); body.add(tail);
  add(new THREE.CylinderGeometry(0.07, 0.07, 0.12, 10).rotateZ(Math.PI / 2), darkMat, tail);
  for (let k = 0; k < 2; k++) { const tb = add(new THREE.BoxGeometry(0.03, 1.5, 0.14), bladeMat, tail); tb.rotation.x = k * Math.PI / 2; }
  const tailDisc = add(new THREE.CircleGeometry(0.76, 24).rotateY(Math.PI / 2), discMat, tail, false);

  let clock = 0, night = atmosphere === 'night', inside = false;
  const updateFromState = (state: CarState, dt: number) => {
    const H = state.heli;
    clock += dt;
    if (!H) return;
    rotor.rotation.y = -H.rotorAngle;
    tail.rotation.x = H.tailAngle;
    const fast = Math.max(0, (H.rotor - 0.55) / 0.45);
    discMat.opacity = (inside ? 0.12 : 0.22) * fast;
    for (const b of blades) b.visible = inside ? false : fast < 0.9;                          // a pleno régimen las palas no se distinguen: solo la estela (desde la cabina, nunca: taparían la vista)
    tailDisc.visible = fast > 0.3;
    chassisGroup.rotation.x = -H.pitch * 0.85;
    chassisGroup.rotation.z = -H.roll;
    const blink = (clock % 1.1) < 0.12 ? 1 : 0;
    beaconMat.emissiveIntensity = blink * (night ? 4 : 2.5);
    tailLight.visible = beacon.visible = true;
  };
  const setPaint = (p: CarPaintPreset) => { paintMat.color.setHex(p.hex); };
  const setAtmosphere = (m: AtmosphereMode) => {
    night = m === 'night';
    navR.emissiveIntensity = navG.emissiveIntensity = night ? 3 : 1;
  };
  setAtmosphere(atmosphere);
  const setBodyVisible = (v: boolean) => { fuselage.visible = v; inside = !v; };
  const dispose = () => {
    root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => x.dispose()); } });
  };
  return { root, chassisGroup, updateFromState, setPaint, setAtmosphere, setBodyVisible, wheels: [], dispose };
}
