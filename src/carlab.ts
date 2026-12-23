/**
 * Banco de pruebas de coches (solo desarrollo): http://localhost:3000/carlab.html?v=sedan&c=d9d9d6
 * Pinta una variante de vehículo en tres vistas (3/4 delantera, perfil, 3/4 trasera y planta) sobre fondo neutro y luz fija.
 * No entra en el build de producción (no está en las entradas de Vite).
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { VehicleLib, type VariantId } from './world/vehicles';
import { createSportsCar } from './scene/createSportsCar';
import { daylight, HOUR } from './world/daytime';
import { CAR_PAINT_PRESETS } from './game/constants';
import { buildPedGeometry, patchPedMaterial, randomLook } from './world/pedlook';

const q = new URLSearchParams(location.search);
const variant = (q.get('v') ?? 'sedan') as VariantId;
const color = new THREE.Color(parseInt(q.get('c') ?? 'b9bec4', 16));
const night = q.get('night') === '1';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(1);
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8fa6bd);
const pm = new THREE.PMREMGenerator(renderer);
scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
const sun = new THREE.DirectionalLight(0xfff2dd, 2.2);
sun.position.set(-6, 9, 5); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 30 });
scene.add(sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.9 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

const peds = (variant as string) === 'peds';
if (peds) {                                                               // ?v=peds: seis peatones al azar en fila, a mitad de zancada (&t=fase, &seed=n)
  let sd = Number(q.get('seed') ?? 1);
  Math.random = () => ((sd = (Math.imul(sd, 1664525) + 1013904223) >>> 0) / 4294967296);
  const geo = buildPedGeometry(), timeU = { value: Number(q.get('t') ?? 0.35) };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 });
  patchPedMaterial(mat, timeU);
  const N = 6, im = new THREE.InstancedMesh(geo, mat, N), aL = new Float32Array(N * 4), aM = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) {
    const lk = randomLook();
    im.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3((i - (N - 1) / 2) * 0.9, 0, 0), new THREE.Quaternion(), new THREE.Vector3(...lk.scale)));
    aL.set([lk.shirt, lk.pants, lk.skin, lk.hair], i * 4); aM.set([lk.acc, lk.flags, i * 1.3, 1.1], i * 4);
  }
  geo.setAttribute('aLook', new THREE.InstancedBufferAttribute(aL, 4)); geo.setAttribute('aMisc', new THREE.InstancedBufferAttribute(aM, 4));
  im.castShadow = true; im.frustumCulled = false; scene.add(im);
} else if ((variant as string) === 'player') {                                   // ?v=player: el coche del jugador (su morro mira a -z: se gira para que mire a +z como los del tráfico)
  const rig = createSportsCar(CAR_PAINT_PRESETS[0], daylight(HOUR[night ? 'night' : 'day']));
  rig.root.rotation.y = Math.PI; scene.add(rig.root);
  if (q.get('dmg') || q.get('dirt')) {                                                      // &dmg=0.8: coche con ese nivel de daño (0-1)
    rig.updateFromState({ throttleK: 0, speedKmh: 0, speedMps: 0, steerAngleRad: 0, wheelSpinRad: 0, bodyPitchRad: 0, bodyRollRad: 0, brakeIntensity: 0, driftIntensity: 0, driftSlipRad: 0, damage: Number(q.get('dmg') ?? 0), dirt: Number(q.get('dirt') ?? 0), dmgZ: (q.get('z') ?? (q.get('dmg') ?? '0') + ',0,0,0').split(',').map(Number) } as never, 0.016);
  }
  if (q.get('pop') === '1') {                                              // &pop=1: simula soltar el acelerador a 120 km/h para ver el petardeo
    const st = (thr: number) => ({ throttleK: thr, speedKmh: 120, speedMps: 33, steerAngleRad: 0, wheelSpinRad: 0, bodyPitchRad: 0, bodyRollRad: 0, brakeIntensity: 0, driftIntensity: 0, driftSlipRad: 0, damage: 0 }) as never;
    rig.updateFromState(st(1), 0.05); rig.updateFromState(st(0), 0.03);
  }
} else {
  const lib = new VehicleLib();
  const set = lib.makeSet(variant, 1, false);
  const m = new THREE.Matrix4().identity();
  set.set(0, m, color, 1, 0, 0);
  set.setPlate(0, 7);
  set.flush();
  set.addTo(scene);
  if (night) lib.setLightLevel(1);
}

const cams: { pos: [number, number, number]; look: [number, number, number] }[] = [
  { pos: [5.4, 1.7, 6.6], look: [0, 0.65, 0.2] },     // 3/4 delantera (el morro está en +z)
  { pos: [9.6, 1.1, 0], look: [0, 0.7, 0] },          // perfil
  { pos: [-5.4, 1.7, -6.6], look: [0, 0.65, -0.2] },  // 3/4 trasera
  { pos: [0.01, 9.5, 4.5], look: [0, 0.6, 0] },       // desde arriba
];
if ((variant as string) === 'player' && q.get('front') === '1') cams.splice(0, 4,                  // &front=1: cuatro vistas del morro
  { pos: [2.6, 0.9, 5.0], look: [0, 0.5, 2.0] }, { pos: [0, 0.8, 6.4], look: [0, 0.5, 2.0] },
  { pos: [-2.6, 0.7, 4.6], look: [0, 0.45, 2.0] }, { pos: [0.01, 5.2, 4.2], look: [0, 0.4, 2.0] });
if ((variant as string) === 'player' && q.get('rear') === '1') cams.splice(0, 4,                   // &rear=1: cuatro vistas de la cola
  { pos: [1.8, 0.8, -5.0], look: [0, 0.4, -2.2] }, { pos: [0, 0.7, -6.4], look: [0, 0.4, -2.2] },
  { pos: [-1.8, 0.6, -4.4], look: [0, 0.4, -2.2] }, { pos: [0.01, 5.0, -4.2], look: [0, 0.4, -2.2] });
if ((variant as string) === 'bus') cams.splice(0, 4,                                                  // autobús: cuatro vistas a más distancia
  { pos: [9.5, 2.4, 13.5], look: [0, 1.4, 1.5] }, { pos: [18, 1.6, 0], look: [0, 1.5, 0] },
  { pos: [-9.5, 2.4, -13.5], look: [0, 1.4, -1.5] }, { pos: [0, 2.0, 15], look: [0, 1.6, 4] });
if (peds) cams.splice(0, 4,                                                 // de frente, perfil, de espaldas y primer plano de los dos centrales
  { pos: [0, 1.2, 6.2], look: [0, 0.95, 0] }, { pos: [6.5, 1.1, 0.4], look: [0, 0.9, 0] },
  { pos: [0, 1.3, -6.2], look: [0, 0.95, 0] }, { pos: [-0.2, 1.55, 2.2], look: [-0.2, 1.3, 0] });
const W = innerWidth / 2, H = innerHeight / 2;
const cam = new THREE.PerspectiveCamera(30, W / H, 0.1, 100);
renderer.setScissorTest(true);
cams.forEach((c, i) => {
  const cx = (i % 2) * W, cy = (1 - Math.floor(i / 2)) * H;
  cam.position.set(...c.pos); cam.lookAt(...c.look); cam.updateMatrixWorld();
  renderer.setViewport(cx, cy, W, H); renderer.setScissor(cx, cy, W, H);
  renderer.render(scene, cam);
});
(window as unknown as { __done: boolean }).__done = true;
