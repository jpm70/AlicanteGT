/**
 * Banco de pruebas de coches (solo desarrollo): http://localhost:3000/carlab.html?v=sedan&c=d9d9d6
 * Pinta una variante de vehículo en tres vistas (3/4 delantera, perfil, 3/4 trasera y planta) sobre fondo neutro y luz fija.
 * No entra en el build de producción (no está en las entradas de Vite).
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { VehicleLib, type VariantId } from './world/vehicles';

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

const lib = new VehicleLib();
const set = lib.makeSet(variant, 1, false);
const m = new THREE.Matrix4().identity();
set.set(0, m, color, 1, 0, 0);
set.setPlate(0, 7);
set.flush();
set.addTo(scene);
if (night) lib.setLightLevel(1);

const cams: { pos: [number, number, number]; look: [number, number, number] }[] = [
  { pos: [5.4, 1.7, 6.6], look: [0, 0.65, 0.2] },     // 3/4 delantera (el morro está en +z)
  { pos: [9.6, 1.1, 0], look: [0, 0.7, 0] },          // perfil
  { pos: [-5.4, 1.7, -6.6], look: [0, 0.65, -0.2] },  // 3/4 trasera
  { pos: [0.01, 9.5, 4.5], look: [0, 0.6, 0] },       // desde arriba
];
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
