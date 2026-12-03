import * as THREE from 'three';
import type { AtmosphereMode, CarPaintPreset, CarState } from '../types/game';
import { ATMOSPHERE_SPECS } from '../game/constants';
import { CAR, createBodyGeometry, createCabinGeometry, createRimGeometry, createTireGeometry } from './carBody';

export interface SportsCarRig {
  root: THREE.Group;
  chassisGroup: THREE.Group;
  updateFromState: (state: CarState, dt: number) => void;
  setPaint: (paint: CarPaintPreset) => void;
  setAtmosphere: (mode: AtmosphereMode) => void;
  setBodyVisible: (visible: boolean) => void;
  dispose: () => void;
}

interface DriftParticle {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  life: number;
  vx: number;
  vy: number;
  vz: number;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, 256, 512);
  // Soft outer ambient shadow
  const gradOuter = ctx.createRadialGradient(128, 256, 20, 128, 256, 122);
  gradOuter.addColorStop(0, 'rgba(0, 0, 0, 0.82)');
  gradOuter.addColorStop(0.55, 'rgba(0, 0, 0, 0.45)');
  gradOuter.addColorStop(0.82, 'rgba(0, 0, 0, 0.14)');
  gradOuter.addColorStop(1, 'rgba(0, 0, 0, 0)');

  ctx.save();
  ctx.translate(128, 256);
  ctx.scale(0.92, 1.88);
  ctx.translate(-128, -256);
  ctx.fillStyle = gradOuter;
  ctx.fillRect(0, 0, 256, 512);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createHeadlightPoolTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, 256, 512);
  // Dual overlapping forward headlight cones projected onto asphalt
  const drawBeam = (cx: number) => {
    const grad = ctx.createRadialGradient(cx, 480, 6, cx, 240, 245);
    grad.addColorStop(0, 'rgba(255, 250, 232, 0.92)');
    grad.addColorStop(0.22, 'rgba(235, 246, 255, 0.56)');
    grad.addColorStop(0.58, 'rgba(186, 224, 255, 0.22)');
    grad.addColorStop(1, 'rgba(150, 205, 255, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(cx - 12, 495);
    ctx.lineTo(cx - 108, 20);
    ctx.lineTo(cx + 108, 20);
    ctx.lineTo(cx + 12, 495);
    ctx.closePath();
    ctx.fill();
  };

  drawBeam(92);
  drawBeam(164);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createRadialGlowTexture(innerRgba: string, midRgba: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  grad.addColorStop(0, innerRgba);
  grad.addColorStop(0.45, midRgba);
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSmokeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  grad.addColorStop(0, 'rgba(230, 236, 245, 0.65)');
  grad.addColorStop(0.55, 'rgba(200, 210, 224, 0.28)');
  grad.addColorStop(1, 'rgba(180, 190, 205, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Procedurally constructs a detailed, sculpted 3D GT sports car in metric space:
 *  - Nose faces -Z, Rear faces +Z, Right is +X, Up is +Y, Ground contact is Y = 0.
 *  - Uses ExtrudeGeometry with bevels for the aerodynamic coupe silhouette,
 *    PBR metallic clearcoat paint, tinted wraparound glass, carbon rear spoiler,
 *    4 independent wheels with steering front knuckles and brake calipers,
 *    headlight beams + asphalt projection, dynamic brake lights, and soft contact shadow.
 */
export function createSportsCar(
  initialPaint: CarPaintPreset,
  initialAtmosphere: AtmosphereMode
): SportsCarRig {
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const root = new THREE.Group();
  // Base chassis length is ~4.54m; 1.22x gives ~5.54m for crisp visibility in chase perspective
  root.scale.setScalar(1.22);

  const chassisGroup = new THREE.Group();
  root.add(chassisGroup);

  // --- Shared PBR Materials (calibrated roughness/metalness contrast >= 0.25) ---
  const bodyPaintMat = track(
    new THREE.MeshPhysicalMaterial({
      color: initialPaint.hex,
      metalness: 0.86,
      roughness: 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.35,
    })
  );

  const carbonMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x161922,
      metalness: 0.25,
      roughness: 0.56,
      envMapIntensity: 0.8,
    })
  );

  const glassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x0a111f,
      metalness: 0.92,
      roughness: 0.06,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.6,
    })
  );

  const chromeMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe6ecf5,
      metalness: 0.96,
      roughness: 0.12,
      envMapIntensity: 1.5,
    })
  );

  const tireMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x15171c,
      metalness: 0.04,
      roughness: 0.86,
    })
  );

  const rimMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xd4dde8,
      metalness: 0.94,
      roughness: 0.16,
      envMapIntensity: 1.4,
    })
  );

  const rotorMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x8b95a5,
      metalness: 0.85,
      roughness: 0.32,
    })
  );

  const caliperMat = track(
    new THREE.MeshStandardMaterial({
      color: initialPaint.caliperHex,
      metalness: 0.45,
      roughness: 0.3,
    })
  );

  const headlightLensMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xfff4d6,
      emissiveIntensity: 2.2,
      roughness: 0.1,
      metalness: 0.1,
    })
  );

  const brakeLightMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x8f0912,
      emissive: 0xff1624,
      emissiveIntensity: 1.5,
      roughness: 0.14,
      metalness: 0.1,
    })
  );

  // --- 1. Carrocería moldeada por secciones (pasos de rueda reales, capó con power dome) + habitáculo ---
  const bodyGeo = track(createBodyGeometry());
  chassisGroup.add(new THREE.Mesh(bodyGeo, bodyPaintMat));
  const bodyPos = bodyGeo.attributes.position as THREE.BufferAttribute, bodyPos0 = Float32Array.from(bodyPos.array as ArrayLike<number>);   // posiciones sin abollar
  let dentStage = -1;
  const cabinGeo = track(createCabinGeometry());
  chassisGroup.add(new THREE.Mesh(cabinGeo, [glassMat, bodyPaintMat]));   // grupo 0 cristal, grupo 1 techo pintado

  const darkMat = track(new THREE.MeshStandardMaterial({ color: 0x07090d, metalness: 0.3, roughness: 0.7 }));
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(track(geo), mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    chassisGroup.add(m);
    return m;
  };

  // pasos de rueda: forro oscuro semicircular
  for (const wz of [CAR.frontZ, CAR.rearZ]) {
    for (const sx of [-1, 1]) {
      const wx = sx * (wz < 0 ? CAR.frontX : CAR.rearX);
      const liner = new THREE.Mesh(track(new THREE.CylinderGeometry(0.44, 0.44, 0.34, 22, 1, true, 0, Math.PI)), darkMat);
      liner.material.side = THREE.DoubleSide;
      liner.rotation.set(0, 0, Math.PI / 2);
      liner.rotation.order = 'ZYX';
      liner.position.set(wx, CAR.wheelR, wz);
      chassisGroup.add(liner);
    }
  }

  // morro: splitter de carbono con aletas, parrilla de panal con marco cromado y entradas de aire con aletas y antiniebla
  const meshTex = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, ax = 8) => {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d')!);
    const t = track(new THREE.CanvasTexture(cv)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = ax; return t;
  };
  const honeyTex = meshTex(256, 48, (g) => {
    g.fillStyle = '#15171b'; g.fillRect(0, 0, 256, 48); g.fillStyle = '#000';
    for (let y = 0, r = 0; y < 52; y += 6, r++) for (let x = (r % 2) * 4; x < 260; x += 8) { g.beginPath(); g.arc(x, y, 2.6, 0, 7); g.fill(); }
  });
  const finTex = meshTex(96, 48, (g) => {
    g.fillStyle = '#040506'; g.fillRect(0, 0, 96, 48); g.fillStyle = '#2b2f36';
    for (let x = 4; x < 96; x += 8) g.fillRect(x, 0, 2.5, 48);
    g.fillStyle = '#16181c'; g.fillRect(0, 0, 96, 3); g.fillRect(0, 45, 96, 3);
  });
  const grilleMat = track(new THREE.MeshStandardMaterial({ map: honeyTex, roughness: 0.55, metalness: 0.6 }));
  const finMat = track(new THREE.MeshStandardMaterial({ map: finTex, roughness: 0.6, metalness: 0.5 }));
  const splitterMesh = add(new THREE.BoxGeometry(1.72, 0.03, 0.46), carbonMat, 0, 0.165, -2.09);                                                     // splitter más fino
  for (const sx of [-1, 1]) {
    add(new THREE.BoxGeometry(0.025, 0.1, 0.4), carbonMat, sx * 0.86, 0.2, -2.1);                                               // placa lateral del splitter
    add(new THREE.BoxGeometry(0.2, 0.012, 0.12), carbonMat, sx * 0.72, 0.245, -2.28, 0.0, sx * 0.25, sx * 0.28);                 // canard
  }
  add(new THREE.BoxGeometry(1.1, 0.17, 0.05), darkMat, 0, 0.335, -2.255);
  const gp = add(new THREE.PlaneGeometry(1.02, 0.15), grilleMat, 0, 0.335, -2.2825, 0, Math.PI, 0);                                // panal
  gp.renderOrder = 1;
  for (const gy of [0.255, 0.415]) add(new THREE.BoxGeometry(1.08, 0.014, 0.03), chromeMat, 0, gy, -2.27);                        // marco cromado superior e inferior
  for (const gx of [-0.545, 0.545]) add(new THREE.BoxGeometry(0.014, 0.17, 0.03), chromeMat, gx, 0.335, -2.27);
  add(new THREE.CylinderGeometry(0.035, 0.035, 0.012, 20).rotateX(Math.PI / 2), chromeMat, 0, 0.335, -2.29);                      // escudo central
  for (const sx of [-1, 1]) {
    const th = sx * 0.3, d = 0.0255;
    add(new THREE.BoxGeometry(0.34, 0.1, 0.05), darkMat, sx * 0.62, 0.3, -2.17, 0, th, 0);
    add(new THREE.PlaneGeometry(0.32, 0.085), finMat, sx * 0.62 - d * Math.sin(th), 0.3, -2.17 - d * Math.cos(th), 0, Math.PI + th, 0);   // entrada de aire con aletas
    add(new THREE.CircleGeometry(0.032, 18), headlightLensMat, sx * 0.72 - d * Math.sin(th) * 1.0, 0.3, -2.176 - d * Math.cos(th), 0, Math.PI + th, 0).scale.setScalar(0.9);    // faro antiniebla
  }

  // capó: tomas de aire de fibra de carbono
  for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.26, 0.02, 0.5), carbonMat, sx * 0.3, 0.805, -1.05, 0.12, 0, 0);

  // laterales: líneas de puerta, branquias traseras y faldones
  for (const sx of [-1, 1]) {
    add(new THREE.BoxGeometry(0.012, 0.3, 0.012), darkMat, sx * 0.905, 0.6, -0.55);
    add(new THREE.BoxGeometry(0.012, 0.3, 0.012), darkMat, sx * 0.905, 0.6, 0.62);
    add(new THREE.BoxGeometry(0.012, 0.012, 1.17), darkMat, sx * 0.905, 0.76, 0.035);
    add(new THREE.BoxGeometry(0.03, 0.2, 0.5), darkMat, sx * 0.93, 0.56, 0.95);
    add(new THREE.BoxGeometry(0.06, 0.07, 1.8), carbonMat, sx * 0.9, 0.19, 0.0);
    // retrovisores
    add(new THREE.BoxGeometry(0.2, 0.035, 0.06), carbonMat, sx * 0.8, 0.9, -0.66);
    add(new THREE.BoxGeometry(0.17, 0.1, 0.13), bodyPaintMat, sx * 0.92, 0.93, -0.6, 0, sx * -0.18, 0);
    // tiradores
    add(new THREE.BoxGeometry(0.016, 0.02, 0.17), chromeMat, sx * 0.915, 0.74, 0.34);
  }

  // cola: difusor con aletas, escapes cuádruples, matrícula, ducktail y alerón GT
  add(new THREE.BoxGeometry(1.1, 0.14, 0.12), carbonMat, 0, 0.255, 2.21);
  for (const fx of [-0.36, 0, 0.36]) add(new THREE.BoxGeometry(0.025, 0.12, 0.16), carbonMat, fx, 0.25, 2.26);
  const exhaustGeo = track(new THREE.CylinderGeometry(0.055, 0.055, 0.2, 14));
  exhaustGeo.rotateX(Math.PI / 2);
  for (const ex of [-0.4, -0.26, 0.26, 0.4]) {
    const tip = new THREE.Mesh(exhaustGeo, chromeMat);
    tip.position.set(ex, 0.31, 2.27);
    chassisGroup.add(tip);
  }
  // matrícula europea con texto (franja azul, caracteres, borde) sobre un marco negro
  {
    const pc = document.createElement('canvas'); pc.width = 512; pc.height = 112;
    const g = pc.getContext('2d')!;
    g.fillStyle = '#f2f2ec'; g.fillRect(0, 0, 512, 112);
    g.fillStyle = '#0b3d91'; g.fillRect(0, 0, 58, 112);
    g.fillStyle = '#f5d000'; for (let k = 0; k < 9; k++) { const a = (k / 9) * Math.PI * 2; g.beginPath(); g.arc(29 + Math.cos(a) * 17, 40 + Math.sin(a) * 17, 2.6, 0, 7); g.fill(); }
    g.fillStyle = '#fff'; g.font = 'bold 26px sans-serif'; g.textAlign = 'center'; g.fillText('E', 29, 98);
    g.fillStyle = '#16181c'; g.font = 'bold 78px "Arial Narrow", Arial, sans-serif'; g.textAlign = 'center'; g.fillText('4821 JKR', 290, 84);
    g.strokeStyle = '#16181c'; g.lineWidth = 5; g.strokeRect(3, 3, 506, 106);
    const ptex = track(new THREE.CanvasTexture(pc)); ptex.colorSpace = THREE.SRGBColorSpace; ptex.anisotropy = 8;
    const plateMat = track(new THREE.MeshStandardMaterial({ map: ptex, roughness: 0.42, metalness: 0 }));
    add(new THREE.BoxGeometry(0.5, 0.15, 0.02), track(new THREE.MeshStandardMaterial({ color: 0x08090c, roughness: 0.6 })), 0, 0.46, 2.278);       // marco
    add(new THREE.PlaneGeometry(0.46, 0.1), plateMat, 0, 0.46, 2.2905, 0, 0, 0);
  }
  // escapes: aro cromado y boca oscura
  for (const ex of [-0.4, -0.26, 0.26, 0.4]) {
    const ring = new THREE.Mesh(track(new THREE.TorusGeometry(0.056, 0.011, 8, 18)), chromeMat);
    ring.position.set(ex, 0.31, 2.372); chassisGroup.add(ring);
    const hole = new THREE.Mesh(track(new THREE.CircleGeometry(0.047, 16)), track(new THREE.MeshBasicMaterial({ color: 0x050505 })));
    hole.position.set(ex, 0.31, 2.368); chassisGroup.add(hole);
  }
  // reflectores rojos en el paragolpes y tercera luz de freno sobre el ducktail
  for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.1, 0.045, 0.015), track(new THREE.MeshStandardMaterial({ color: 0x8a0d12, emissive: 0x3a0306, roughness: 0.3 })), sx * 0.78, 0.36, 2.285);
  add(new THREE.BoxGeometry(0.3, 0.022, 0.02), brakeLightMat, 0, 0.88, 2.0, -0.2, 0, 0);
  add(new THREE.BoxGeometry(1.5, 0.03, 0.2), bodyPaintMat, 0, 0.8, 2.04, -0.2, 0, 0);
  const spoilerGroup = new THREE.Group();
  for (const sx of [-0.5, 0.5]) {
    const strut = new THREE.Mesh(track(new THREE.BoxGeometry(0.05, 0.3, 0.14)), carbonMat);
    strut.position.set(sx, 0.95, 2.0);
    strut.rotation.x = 0.18;
    spoilerGroup.add(strut);
  }
  const wingBlade = new THREE.Mesh(track(new THREE.BoxGeometry(1.62, 0.045, 0.3)), carbonMat);
  wingBlade.position.set(0, 1.1, 2.07);
  wingBlade.rotation.x = 0.1;
  spoilerGroup.add(wingBlade);
  for (const ex of [-0.82, 0.82]) {
    const endplate = new THREE.Mesh(track(new THREE.BoxGeometry(0.03, 0.2, 0.36)), bodyPaintMat);
    endplate.position.set(ex, 1.09, 2.07);
    spoilerGroup.add(endplate);
  }
  chassisGroup.add(spoilerGroup);

  // --- 5. Sharp LED Headlights + Volumetric Beams + Asphalt Light Pool ---
  const hlHousingGeo = track(new THREE.BoxGeometry(0.4, 0.055, 0.14));
  const hlRingGeo = track(new THREE.BoxGeometry(0.44, 0.085, 0.1));
  const lensCoverMat = track(new THREE.MeshStandardMaterial({ color: 0x1a2028, metalness: 0.85, roughness: 0.06, transparent: true, opacity: 0.38, depthWrite: false }));
  const ellip = (rx: number, ry: number, rz: number) => track(new THREE.SphereGeometry(1, 22, 12).scale(rx, ry, rz));
  const projGeo = track(new THREE.CylinderGeometry(0.034, 0.034, 0.02, 18).rotateX(Math.PI / 2));
  const projRingGeo = track(new THREE.TorusGeometry(0.038, 0.0055, 6, 18));
  const headPods: { hg: THREE.Group; side: number; y: number; rx: number; rz: number }[] = [];
  for (const side of [-1, 1]) {                                                                                                         // grupo local: el frente es -z; se inclina como el capó
    const hg = new THREE.Group();
    hg.position.set(side * 0.57, 0.462, -2.145);
    hg.rotation.set(0.1, side * -0.34, side * 0.05);
    const put = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); hg.add(m); return m; };
    put(ellip(0.235, 0.046, 0.045), carbonMat, 0, 0, 0.02);                                                                                 // carcasa
    put(ellip(0.215, 0.04, 0.07), lensCoverMat, 0, 0, -0.012);                                                                          // cristal tintado
    for (const px of [-0.085, 0.085]) { put(projGeo, headlightLensMat, px, 0.004, -0.048); put(projRingGeo, chromeMat, px, 0.004, -0.059); }   // dos proyectores con aro
    put(track(new THREE.BoxGeometry(0.3, 0.01, 0.012)), headlightLensMat, 0, -0.03, -0.058);                                           // luz de día en línea
    chassisGroup.add(hg);
    headPods.push({ hg, side, y: hg.position.y, rx: hg.rotation.x, rz: hg.rotation.z });
  }

  // Volumetric translucent headlight cones extending along -Z
  const beamConeGeo = track(new THREE.ConeGeometry(1.3, 11.5, 28, 6, true));
  beamConeGeo.translate(0, -5.75, 0);
  beamConeGeo.rotateX(Math.PI / 2); // Tip at origin, flares toward -Z
  {                                  // la luz se desvanece con la distancia: sin aro duro ni facetas al final del cono (se veía como un polígono gris sobre el coche)
    const pos = beamConeGeo.getAttribute('position'), col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) { const t = Math.min(1, Math.max(0, -pos.getZ(i) / 11.5)); const f = Math.pow(1 - t, 2.2) * Math.min(1, t * 6); col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = f; }
    beamConeGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  const beamConeMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xe8f3ff,
      vertexColors: true,
      transparent: true,
      opacity: 0.14,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  const leftBeam = new THREE.Mesh(beamConeGeo, beamConeMat);
  leftBeam.position.set(-0.57, 0.47, -2.2);
  leftBeam.rotation.x = -0.045;
  chassisGroup.add(leftBeam);

  const rightBeam = new THREE.Mesh(beamConeGeo, beamConeMat);
  rightBeam.position.set(0.57, 0.47, -2.2);
  rightBeam.rotation.x = -0.045;
  chassisGroup.add(rightBeam);
  // los haces solo se ven desde delante o de lado: desde atrás (cámara de persecución) se superponían sobre el techo como un polígono gris
  let beamBase = 0;
  const _bp = new THREE.Vector3();
  leftBeam.onBeforeRender = (_r, _s, camera) => {
    leftBeam.worldToLocal(_bp.copy(camera.position));
    beamConeMat.opacity = beamBase * Math.min(1, Math.max(0, (-_bp.z - 1) / 6));   // 0 detrás de los faros, 1 delante
  };

  // Projected headlight asphalt pool (illuminates the real street ahead!)
  const poolTex = track(createHeadlightPoolTexture());
  const poolGeo = track(new THREE.PlaneGeometry(8.6, 20.0));
  poolGeo.rotateX(-Math.PI / 2);
  const poolMat = track(
    new THREE.MeshBasicMaterial({
      map: poolTex,
      transparent: true,
      opacity: 0.4,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    })
  );
  const headlightPool = new THREE.Mesh(poolGeo, poolMat);
  headlightPool.position.set(0, 0.04, -12.1);
  root.add(headlightPool);

  // --- 6. Rear Full-Width LED Tail-Light Bar + Intense Brake Flare ---
  const tailBarGeo = track(new THREE.BoxGeometry(1.42, 0.06, 0.05));
  const tailBar = new THREE.Mesh(tailBarGeo, brakeLightMat);
  tailBar.position.set(0, 0.63, 2.27);
  chassisGroup.add(tailBar);

  // carcasa oscura tras la barra y separadores finos: aspecto de tira de LED segmentada
  add(new THREE.BoxGeometry(1.5, 0.11, 0.04), track(new THREE.MeshStandardMaterial({ color: 0x07080b, roughness: 0.35, metalness: 0.4 })), 0, 0.63, 2.262);
  for (let k = -7; k <= 7; k++) add(new THREE.BoxGeometry(0.012, 0.075, 0.056), carbonMat, k * 0.1, 0.63, 2.27);
  const tailPodGeo = track(new THREE.BoxGeometry(0.36, 0.1, 0.06));
  for (const side of [-1, 1]) {
    const pod = new THREE.Mesh(tailPodGeo, brakeLightMat);
    pod.position.set(side * 0.55, 0.6, 2.26);
    pod.rotation.y = side * 0.25;
    chassisGroup.add(pod);
  }

  // Additive rear brake glow halo & asphalt red reflection
  const redGlowTex = track(
    createRadialGlowTexture('rgba(255, 45, 55, 0.95)', 'rgba(255, 16, 30, 0.35)')
  );
  const brakeHaloGeo = track(new THREE.PlaneGeometry(1.25, 0.52));
  const brakeHaloMat = track(
    new THREE.MeshBasicMaterial({
      map: redGlowTex,
      transparent: true,
      opacity: 0.35,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  const brakeHaloLeft = new THREE.Mesh(brakeHaloGeo, brakeHaloMat);
  brakeHaloLeft.position.set(-0.55, 0.62, 2.33);
  chassisGroup.add(brakeHaloLeft);

  const brakeHaloRight = new THREE.Mesh(brakeHaloGeo, brakeHaloMat);
  brakeHaloRight.position.set(0.55, 0.62, 2.33);
  chassisGroup.add(brakeHaloRight);

  const rearRoadGlowGeo = track(new THREE.PlaneGeometry(3.4, 4.2));
  rearRoadGlowGeo.rotateX(-Math.PI / 2);
  const rearRoadGlowMat = track(
    new THREE.MeshBasicMaterial({
      map: redGlowTex,
      transparent: true,
      opacity: 0.25,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    })
  );
  const rearRoadGlow = new THREE.Mesh(rearRoadGlowGeo, rearRoadGlowMat);
  rearRoadGlow.position.set(0, 0.04, 3.35);
  root.add(rearRoadGlow);

  // Subtle Neon Underglow plane (prominent in Noche Neón)
  const underglowTex = track(
    createRadialGlowTexture('rgba(255, 255, 255, 0.88)', 'rgba(255, 255, 255, 0.28)')
  );
  const underglowGeo = track(new THREE.PlaneGeometry(3.15, 5.4));
  underglowGeo.rotateX(-Math.PI / 2);
  const underglowMat = track(
    new THREE.MeshBasicMaterial({
      map: underglowTex,
      color: initialPaint.underglowHex,
      transparent: true,
      opacity: 0.12,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  const underglowMesh = new THREE.Mesh(underglowGeo, underglowMat);
  underglowMesh.position.set(0, 0.03, 0);
  root.add(underglowMesh);

  // --- 7. Soft Grounded Contact Shadow ---
  const shadowTex = track(createContactShadowTexture());
  const shadowGeo = track(new THREE.PlaneGeometry(2.75, 5.3));
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = track(
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: ATMOSPHERE_SPECS[initialAtmosphere].shadowOpacity,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.position.set(0, 0.02, 0.02);
  root.add(contactShadow);

  // --- 8. Four Independent Detailed Wheels (Steering Front + Spinning All 4) ---
  const wheelRadius = CAR.wheelR;
  const tireGeo = track(createTireGeometry());
  const rimGeo = track(createRimGeometry());
  const rotorGeo = track(new THREE.CylinderGeometry(0.2, 0.2, 0.035, 22));
  rotorGeo.rotateZ(Math.PI / 2);
  const caliperGeo = track(new THREE.BoxGeometry(0.07, 0.17, 0.12));

  const frontSteerPivots: THREE.Group[] = [];
  const allWheelPivots: THREE.Group[] = [];
  const wheelSpinGroups: THREE.Group[] = [];

  const wheelSpecs: Array<{ x: number; z: number; isFront: boolean }> = [
    { x: -CAR.frontX, z: CAR.frontZ, isFront: true },
    { x: CAR.frontX, z: CAR.frontZ, isFront: true },
    { x: -CAR.rearX, z: CAR.rearZ, isFront: false },
    { x: CAR.rearX, z: CAR.rearZ, isFront: false },
  ];

  for (const spec of wheelSpecs) {
    const steerPivot = new THREE.Group();
    steerPivot.position.set(spec.x, wheelRadius, spec.z);
    root.add(steerPivot);
    allWheelPivots.push(steerPivot);

    if (spec.isFront) {
      frontSteerPivots.push(steerPivot);
    }

    // Stationary brake caliper mounted inside the steering knuckle
    const caliper = new THREE.Mesh(caliperGeo, caliperMat);
    const caliperX = spec.x < 0 ? 0.03 : -0.03;
    caliper.position.set(caliperX, 0.04, spec.isFront ? 0.12 : -0.12);
    steerPivot.add(caliper);

    // Spinning tire + alloy rim + 5 spokes + rotor
    const spinGroup = new THREE.Group();
    steerPivot.add(spinGroup);
    wheelSpinGroups.push(spinGroup);

    const tire = new THREE.Mesh(tireGeo, tireMat);
    spinGroup.add(tire);

    const rim = new THREE.Mesh(rimGeo, rimMat);
    if (spec.x < 0) rim.rotation.y = Math.PI;      // la cara bonita siempre hacia fuera
    spinGroup.add(rim);

    const rotor = new THREE.Mesh(rotorGeo, rotorMat);
    rotor.position.x = spec.x < 0 ? 0.05 : -0.05;
    spinGroup.add(rotor);
  }

  // --- Daños visibles: parabrisas agrietado (decal con grietas radiales desde un punto de impacto) ---
  const crackTex = (() => {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 192; const g = cv.getContext('2d')!;
    let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const cx = 150, cy = 80;
    g.strokeStyle = 'rgba(235,242,250,0.9)'; g.lineCap = 'round';
    for (let i = 0; i < 11; i++) {
      let a = (i / 11) * Math.PI * 2 + rnd() * 0.4, x = cx, y = cy; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x, y);
      const L = 60 + rnd() * 90;
      for (let d = 0; d < L; d += 9) { a += (rnd() - 0.5) * 0.5; x += Math.cos(a) * 9; y += Math.sin(a) * 9; g.lineTo(x, y);
        if (rnd() < 0.16) { const b = a + (rnd() < 0.5 ? 1 : -1) * 0.9; g.moveTo(x, y); g.lineTo(x + Math.cos(b) * 22, y + Math.sin(b) * 22); g.moveTo(x, y); } }
      g.stroke();
    }
    for (let r = 12; r < 52; r += 14) { g.lineWidth = 1; g.beginPath(); for (let k = 0; k <= 24; k++) { const a = (k / 24) * Math.PI * 2, rr = r * (0.8 + rnd() * 0.4); const px = cx + Math.cos(a) * rr, py = cy + Math.sin(a) * rr; if (k) g.lineTo(px, py); else g.moveTo(px, py); } g.stroke(); }
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.beginPath(); g.arc(cx, cy, 5, 0, 7); g.fill();
    const t = track(new THREE.CanvasTexture(cv)); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const crackMat = track(new THREE.MeshBasicMaterial({ map: crackTex, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  const crackMesh = new THREE.Mesh(track(new THREE.PlaneGeometry(0.85, 0.5)), crackMat);
  crackMesh.position.set(0, 0.91, -0.75); crackMesh.rotation.set(-2.133, 0, 0); crackMesh.visible = false;
  chassisGroup.add(crackMesh);
  // abolladuras por zona [frente, cola, lado izquierdo, lado derecho]: desplaza hacia dentro los vértices de esa zona según su daño (solo cuando cambia de escalón de 1/12, no cada fotograma)
  const sstep = (v: number) => { const t = Math.min(1, Math.max(0, v)); return t * t * (3 - 2 * t); };
  const applyDents = (zn: ArrayLike<number>) => {
    const q = [0, 1, 2, 3].map((i) => Math.round(Math.min(1, Math.max(0, zn[i] ?? 0)) * 12));
    const key = q[0] * 2197 + q[1] * 169 + q[2] * 13 + q[3];
    if (key === dentStage) return;
    dentStage = key;
    const kF = q[0] / 12, kR = q[1] / 12, kL = q[2] / 12, kRt = q[3] / 12, arr = bodyPos.array as Float32Array;
    for (let i = 0; i < bodyPos.count; i++) {
      const x = bodyPos0[i * 3], y = bodyPos0[i * 3 + 1], z = bodyPos0[i * 3 + 2];
      let nx = x, ny = y, nz = z;
      const n1 = 0.5 + 0.5 * Math.sin(x * 7.3 + 1.1) * Math.sin(y * 9.1 + z * 5.3), n2 = 0.5 + 0.5 * Math.sin(x * 12.7 - y * 6.1 + 2.0);
      if (kF > 0) { const ff = sstep((-z - 1.25) / 0.95); if (ff > 0) { const push = kF * ff * (0.035 + 0.12 * n1); nx *= 1 - 0.08 * kF * ff * n2; ny -= push * 0.35 * (y > 0.45 ? 1 : 0.3); nz += push; } }
      if (kR > 0) { const ff = sstep((z - 1.25) / 0.95); if (ff > 0) { const push = kR * ff * (0.035 + 0.12 * n1); nx *= 1 - 0.08 * kR * ff * n2; ny -= push * 0.3 * (y > 0.5 ? 1 : 0.3); nz -= push; } }
      const along = 0.35 + 0.65 * Math.exp(-(z * z) / 1.7);                                                                           // los golpes laterales pegan sobre todo en las puertas
      if (kL > 0 && x < 0) { const ff = sstep((-x - 0.5) / 0.4) * along; if (ff > 0) { const push = kL * ff * (0.03 + 0.1 * n1); nx += push; ny -= push * 0.15 * n2; } }
      if (kRt > 0 && x > 0) { const ff = sstep((x - 0.5) / 0.4) * along; if (ff > 0) { const push = kRt * ff * (0.03 + 0.1 * n1); nx -= push; ny -= push * 0.15 * n2; } }
      arr[i * 3] = nx; arr[i * 3 + 1] = ny; arr[i * 3 + 2] = nz;
    }
    bodyPos.needsUpdate = true;
    bodyGeo.computeVertexNormals();
  };

  // --- 9. Lightweight Procedural Drift Tire-Smoke Particle Pool ---
  const smokeTex = track(createSmokeTexture());
  const smokeGeo = track(new THREE.PlaneGeometry(0.95, 0.95));
  smokeGeo.rotateX(-Math.PI / 2);
  const particles: DriftParticle[] = [];
  for (let i = 0; i < 16; i++) {
    const mat = track(
      new THREE.MeshBasicMaterial({
        map: smokeTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
    );
    const mesh = new THREE.Mesh(smokeGeo, mat);
    mesh.visible = false;
    root.add(mesh);
    particles.push({ mesh, mat, age: 1, life: 0.5, vx: 0, vy: 0, vz: 0 });
  }
  let nextParticleIdx = 0;
  let smokeSpawnTimer = 0;

  // humo oscuro del capó cuando el coche está muy dañado
  const hoodMat = track(new THREE.MeshBasicMaterial({ map: smokeTex, transparent: true, opacity: 0, depthWrite: false, color: 0x2a2a2e }));
  const hoodParticles: DriftParticle[] = [];
  for (let i = 0; i < 10; i++) {
    const mat = hoodMat.clone(); track(mat);
    const mesh = new THREE.Mesh(smokeGeo, mat);
    mesh.visible = false; root.add(mesh);
    hoodParticles.push({ mesh, mat, age: 1, life: 0.9, vx: 0, vy: 0, vz: 0 });
  }
  let hoodIdx = 0, hoodTimer = 0;

  // humo fino por los 4 tubos de escape: casi invisible al ralentí, más denso al acelerar
  const exhMat = track(new THREE.MeshBasicMaterial({ map: smokeTex, transparent: true, opacity: 0, depthWrite: false, color: 0xb8bcc2 }));
  const exhGeo = track(new THREE.PlaneGeometry(0.5, 0.5));                                                              // vertical, mirando hacia atrás: se ve desde la cámara de persecución
  const exhParticles: DriftParticle[] = [];
  for (let i = 0; i < 14; i++) {
    const mat = exhMat.clone(); track(mat);
    const mesh = new THREE.Mesh(exhGeo, mat);
    mesh.visible = false; root.add(mesh);
    exhParticles.push({ mesh, mat, age: 1, life: 0.7, vx: 0, vy: 0, vz: 0 });
  }
  const EXH_X = [-0.4, -0.26, 0.26, 0.4];
  // llamaradas (petardeo) al soltar el acelerador a alta velocidad: fogonazo naranja corto en cada tubo
  const flameMat = track(new THREE.MeshBasicMaterial({ map: smokeTex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xff8a2a }));
  const flames: DriftParticle[] = [];
  for (let i = 0; i < 8; i++) {
    const mat = flameMat.clone(); track(mat);
    const mesh = new THREE.Mesh(exhGeo, mat);
    mesh.visible = false; root.add(mesh);
    flames.push({ mesh, mat, age: 1, life: 0.14, vx: 0, vy: 0, vz: 0 });
  }
  let prevThr = 0, popCool = 0, flameIdx = 0;
  let exhIdx = 0, exhTimer = 0, exhTip = 0;
  let paintHex = initialPaint.hex;
  const dullColor = new THREE.Color();
  const dustColor = new THREE.Color(0x9b8a70);

  let currentAtmosphere: AtmosphereMode = initialAtmosphere;

  const applyAtmosphereEffects = (mode: AtmosphereMode) => {
    currentAtmosphere = mode;
    const spec = ATMOSPHERE_SPECS[mode];
    bodyPaintMat.envMapIntensity = spec.envIntensity;
    glassMat.envMapIntensity = spec.envIntensity * 1.15;
    shadowMat.opacity = spec.shadowOpacity;

    const hl = spec.headlightStrength;
    headlightLensMat.emissiveIntensity = 1.4 + hl * 2.8;
    beamBase = hl * 0.1;
    beamConeMat.opacity = beamBase;
    beamConeMat.color.setHex(mode === 'sunset' ? 0xffe4b8 : 0xe4f3ff);
    poolMat.opacity = hl * 0.85;
    poolMat.color.setHex(mode === 'sunset' ? 0xffdfb0 : 0xdbf0ff);
    headlightPool.visible = hl > 0.05;
    leftBeam.visible = hl > 0.05;
    rightBeam.visible = hl > 0.05;

    underglowMat.opacity = spec.underglowStrength * 0.42;
    underglowMesh.visible = spec.underglowStrength > 0.02;
  };

  applyAtmosphereEffects(initialAtmosphere);

  const updateFromState = (state: CarState, dt: number) => {
    // 1. Visual front wheel steering (right turn = negative rotation.y)
    for (let i = 0; i < frontSteerPivots.length; i++) {
      frontSteerPivots[i].rotation.y = -state.steerAngleRad;
    }

    // 2. Wheel rolling spin around X (forward = negative rotation.x)
    for (let i = 0; i < wheelSpinGroups.length; i++) {
      wheelSpinGroups[i].rotation.x = -state.wheelSpinRad;
    }

    // 3. Suspension chassis pitch (accel squat / brake dive) & roll (cornering lean)
    chassisGroup.rotation.x = state.bodyPitchRad;
    chassisGroup.rotation.z = state.bodyRollRad;

    // 4. Dynamic rear brake lights flare brightly when braking or handbrake drifting
    const b = state.brakeIntensity;
    const nightBoost = currentAtmosphere === 'night' ? 1.35 : 1.0;
    brakeLightMat.emissiveIntensity = (1.35 + b * 4.4) * nightBoost;
    brakeHaloMat.opacity = (0.18 + b * 0.68) * nightBoost;
    const haloScale = 0.85 + b * 0.55;
    brakeHaloLeft.scale.set(haloScale, haloScale, 1);
    brakeHaloRight.scale.set(haloScale, haloScale, 1);
    rearRoadGlowMat.opacity = (0.08 + b * 0.46) * (currentAtmosphere === 'day' ? 0.45 : nightBoost);

    // 4b. Daños: la pintura se apaga y, muy tocado, sale humo del capó
    const dmg = state.damage ?? 0;
    dullColor.setHex(paintHex).lerp(new THREE.Color(0x3a3a3c), Math.min(0.55, dmg * 0.6));
    const dirt = state.dirt ?? 0;                                                                  // polvo: tira hacia el beige y quita brillo al barniz
    if (dirt > 0.01) dullColor.lerp(dustColor, Math.min(0.5, dirt * 0.5));
    bodyPaintMat.color.copy(dullColor);
    bodyPaintMat.roughness = Math.min(0.9, 0.28 + dmg * 0.5 + dirt * 0.3);
    bodyPaintMat.clearcoat = 1 - dirt * 0.55;
    const zn = state.dmgZ ?? [dmg, 0, 0, 0];                                                       // [frente, cola, izquierda, derecha]
    applyDents(zn);
    const crack = Math.max(zn[0], 0.6 * Math.max(zn[2], zn[3]), 0.4 * zn[1]);
    crackMat.opacity = Math.min(0.95, Math.max(0, (crack - 0.3) * 2.2)); crackMesh.visible = crack > 0.3;
    splitterMesh.rotation.x = zn[0] > 0.45 ? 0.1 * Math.min(1, (zn[0] - 0.45) * 3) : 0;         // el splitter cuelga si el golpe es de frente
    spoilerGroup.rotation.z = zn[1] > 0.4 ? 0.12 * Math.min(1, (zn[1] - 0.4) * 3) : 0;           // y el alerón se tuerce si es por detrás
    for (const hp of headPods) {
      const side = hp.side < 0 ? Math.max(zn[0], zn[2]) : Math.max(zn[0], zn[3]);                // cada faro se descuelga con el golpe de su lado o de frente
      const q = side > 0.6 ? Math.min(1, (side - 0.6) * 3) : 0;
      hp.hg.position.y = hp.y - 0.03 * q; hp.hg.rotation.z = hp.rz - hp.side * 0.35 * q; hp.hg.rotation.x = hp.rx + 0.2 * q;
    }
    if (bodyVisible && dmg > 0.55) {
      hoodTimer += dt;
      if (hoodTimer > 0.12 - dmg * 0.07) {
        hoodTimer = 0;
        const p = hoodParticles[hoodIdx]; hoodIdx = (hoodIdx + 1) % hoodParticles.length;
        p.age = 0; p.life = 0.8 + Math.random() * 0.5;
        p.mesh.position.set((Math.random() - 0.5) * 0.5, 0.8, CAR.frontZ + 0.5);
        p.mesh.scale.setScalar(0.35); p.mesh.visible = true;
        p.vx = (Math.random() - 0.5) * 0.4; p.vy = 0.9 + Math.random() * 0.6; p.vz = 0.9 + Math.random() * 0.8 + Math.max(0, state.speedMps) * 0.12;
      }
    }
    for (const p of hoodParticles) {
      if (!p.mesh.visible) continue;
      p.age += dt;
      if (p.age >= p.life) { p.mesh.visible = false; continue; }
      const t = p.age / p.life;
      p.mesh.position.x += p.vx * dt; p.mesh.position.y += p.vy * dt; p.mesh.position.z += p.vz * dt;
      p.mesh.scale.setScalar(0.35 + t * 1.5);
      p.mat.opacity = (1 - t) * 0.5;
    }

    // 4c. Humo de escape (no en vista de cabina)
    const thr = state.throttleK ?? 0;
    popCool = Math.max(0, popCool - dt);
    if (bodyVisible && popCool <= 0 && prevThr > 0.6 && thr < 0.25 && state.speedKmh > 70) {
      popCool = 0.35 + Math.random() * 0.3;
      for (const ex of EXH_X) if (Math.random() < 0.7) {
        const f = flames[flameIdx]; flameIdx = (flameIdx + 1) % flames.length;
        f.age = 0; f.life = 0.09 + Math.random() * 0.08;
        f.mesh.position.set(ex, 0.31, 2.42); f.mesh.scale.setScalar(0.32); f.mesh.visible = true;
        f.vx = (Math.random() - 0.5) * 0.3; f.vy = 0.05; f.vz = 1.2 + Math.random() * 0.8;
      }
    }
    prevThr = thr;
    for (const f of flames) {
      if (!f.mesh.visible) continue;
      f.age += dt;
      if (f.age >= f.life) { f.mesh.visible = false; continue; }
      const t = f.age / f.life;
      f.mesh.position.x += f.vx * dt; f.mesh.position.y += f.vy * dt; f.mesh.position.z += f.vz * dt;
      f.mesh.scale.setScalar(0.32 + t * 0.55);
      f.mat.opacity = Math.min(1, (1 - t) * 1.4);
    }
    if (bodyVisible) {
      exhTimer += dt;
      if (exhTimer > 0.2 - thr * 0.13) {
        exhTimer = 0;
        const p = exhParticles[exhIdx]; exhIdx = (exhIdx + 1) % exhParticles.length;
        p.age = 0; p.life = 0.5 + Math.random() * 0.3 + thr * 0.2;
        p.mesh.position.set(EXH_X[exhTip++ & 3] + (Math.random() - 0.5) * 0.03, 0.31, 2.4);
        p.mesh.scale.setScalar(0.25); p.mesh.visible = true;
        p.vx = (Math.random() - 0.5) * 0.2; p.vy = 0.12 + Math.random() * 0.12; p.vz = 0.5 + thr * 1.1 + Math.max(0, state.speedMps) * 0.1;
        p.mat.userData.k = 0.22 + thr * 0.4;
      }
    }
    for (const p of exhParticles) {
      if (!p.mesh.visible) continue;
      p.age += dt;
      if (p.age >= p.life) { p.mesh.visible = false; continue; }
      const t = p.age / p.life;
      p.mesh.position.x += p.vx * dt; p.mesh.position.y += p.vy * dt; p.mesh.position.z += p.vz * dt;
      p.mesh.scale.setScalar(0.25 + t * 1.1);
      p.mat.opacity = (1 - t) * (1 - t) * (p.mat.userData.k as number) * (currentAtmosphere === 'night' ? 0.7 : 1);
    }

    // 5. Drift tire smoke puffs from rear tires (disabled in cockpit view)
    if (bodyVisible && state.driftIntensity > 0.25) {
      smokeSpawnTimer += dt;
      if (smokeSpawnTimer > 0.035) {
        smokeSpawnTimer = 0;
        for (const side of [-CAR.rearX, CAR.rearX]) {
          const p = particles[nextParticleIdx];
          nextParticleIdx = (nextParticleIdx + 1) % particles.length;
          p.age = 0;
          p.life = 0.42 + Math.random() * 0.2;
          p.mesh.position.set(side + (Math.random() - 0.5) * 0.14, 0.14, CAR.rearZ + 0.2);
          p.mesh.scale.setScalar(0.55);
          p.mesh.visible = true;
          p.vx = -state.driftSlipRad * 2.2 + (Math.random() - 0.5) * 0.8;
          p.vy = 0.45 + Math.random() * 0.35;
          p.vz = 2.6 + Math.random() * 1.4;
        }
      }
    }

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      if (!p.mesh.visible) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.mesh.visible = false;
        continue;
      }
      const t = p.age / p.life;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      const s = 0.55 + t * 1.75;
      p.mesh.scale.setScalar(s);
      p.mat.opacity = (1 - t) * (1 - t) * (currentAtmosphere === 'night' ? 0.34 : 0.44);
    }
  };

  const setPaint = (paint: CarPaintPreset) => {
    paintHex = paint.hex;
    bodyPaintMat.color.setHex(paint.hex);
    caliperMat.color.setHex(paint.caliperHex);
    underglowMat.color.setHex(paint.underglowHex);
  };

  let bodyVisible = true;

  const setBodyVisible = (visible: boolean) => {
    bodyVisible = visible;
    chassisGroup.visible = visible;
    contactShadow.visible = visible;
    rearRoadGlow.visible = visible;
    for (let i = 0; i < allWheelPivots.length; i++) {
      allWheelPivots[i].visible = visible;
    }
    const spec = ATMOSPHERE_SPECS[currentAtmosphere];
    underglowMesh.visible = visible && spec.underglowStrength > 0.02;
    if (!visible) {
      for (let i = 0; i < particles.length; i++) {
        particles[i].mesh.visible = false;
      }
      for (const p of hoodParticles) p.mesh.visible = false;
    }
  };

  const dispose = () => {
    for (const d of disposables) {
      d.dispose();
    }
  };

  return {
    root,
    chassisGroup,
    updateFromState,
    setPaint,
    setAtmosphere: (mode: AtmosphereMode) => {
      applyAtmosphereEffects(mode);
      if (!bodyVisible) {
        underglowMesh.visible = false;
      }
    },
    setBodyVisible,
    dispose,
  };
}
