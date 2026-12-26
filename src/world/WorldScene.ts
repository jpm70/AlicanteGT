import * as THREE from 'three';
import { type GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import type { AtmosphereMode, CameraPreset, CarPaintPreset, CarState } from '../types/game';
import { createSportsCar, type SportsCarRig } from '../scene/createSportsCar';
import { createRoadCar, type RoadModelId } from '../scene/createRoadCar';
import { dayGlsl, glossy, Lamps, retro } from './lamps';
import { installPointQuads } from './pointlights';
import { createHelicopter } from '../scene/createHelicopter';
import { CollisionWorld, type BuildingCollider, type DriveMask } from './collision';
import { GROUND, GROUND_COLOR, GROUND_NORMAL, GROUND_PARS, groundLevel, groundSheet, loadGroundTextures, slopeTexture } from './ground';
import { heightAt, setDem, setMound, TILE, toLatLng, toLocal, type DemData } from './geo';
import { createPalmMaterials, makeCycad, makeKentia, makeLowPalm, type PalmMaterials } from './palms';
import { PalmTrees, TRUNKS, type PalmKind } from './palmtrees';
import { palmKinds, plantExplanada } from './palmkinds';
import { Traffic, deckHook, type BusRoute, type ParkedRec, type RoadRec, type SpecialRec } from './traffic';
import { Pedestrians } from './pedestrians';
import { postsOf } from './sidewalks';
import { Cyclists } from './cyclists';
import { Trams, type TramData } from './trams';
import { createFoliageGeometry, createFoliageMaterial, createTrunkGeometry, SPECIES, type TreeSpecies } from './foliage';
import { KEY, KINDS, Mesher, mulberry, Trees } from './trees';
import { BIG, puffs, unitOf, wood, type Unit } from './bigtrees';
import { TreeSplit } from './treelod';
import { WIND } from './wind';

/** Árbol de la tesela: [x, z, 0 hoja ancha | 1 palmera, y si es monumental: copa m, altura m, diámetro del tronco m, especie (MON_SPECIES)]. */
type TreeRec = [number, number, number, number?, number?, number?, number?, number?, number?];
/** Cuarto dato de las plantas de un parterre: datilera (después van la altura del suelo y la del tronco), palmera baja de abanico (lo mismo y el grosor), mata de kentias, de seto, cica, pieza de seto recortado o cono recortado (altura del suelo, giro y tamaño; las del seto, también cuánto se estiran a lo alto, y la pieza recortada, su largo). */
const DATE = 1, LOW_PALM = 2, KENTIA = 3, HEDGE = 4, CYCAD = 5, CLIPPED = 6, CONE = 7, CANARY = 8, FAN = 9;
const PALMS: [code: number, kind: PalmKind][] = [[DATE, 'date'], [CANARY, 'canary'], [FAN, 'fan']];
/** Tercer dato de un árbol con su suelo y su tamaño (quinto y sexto datos): los del amor de los Luceros. */
const GIVEN = 3;
interface MonSpecies { sp: TreeSpecies; depth: number; tint: [number, number, number] }
/** Especies del catálogo de árboles monumentales (mismo orden que MON_CODES en tools/build_tiles.py): forma, espesor de copa (fracción de la altura) y color. */
const MON_SPECIES: MonSpecies[] = [
  { sp: 'ficus', depth: 0.66, tint: [0.56, 0.72, 0.52] },        // Ficus macrophylla: copa enorme, baja y achatada, verde muy oscuro
  { sp: 'ficus', depth: 0.72, tint: [0.66, 0.84, 0.56] },        // Ficus microcarpa (nitida): copa densa y redondeada, verde más vivo
  { sp: 'platano', depth: 0.68, tint: [0.98, 1.04, 0.8] },       // olmo (Ulmus minor)
  { sp: 'comun', depth: 0.78, tint: [0.78, 0.86, 0.66] },        // grevillea: alta y estrecha, verde grisáceo
  { sp: 'olivo', depth: 0.62, tint: [1, 1, 1] },                 // olivo centenario
  { sp: 'pino', depth: 0.36, tint: [0.95, 1.05, 0.95] },         // pino carrasco
];
import { Signals } from './signals';
import { Rain } from './rain';
import { Police, type PoliceEvent } from './police';
import { makeRoofMaterial, roofAttribute, type RoofLean } from './roofs';
import { makeStoneMaterial, stoneFaces, stoneStub } from './stone';
import { kerbGeometry, kerbSegments, makeKerbMaterial, WALK_COLOR, WALK_PARS } from './pavement';
import { heightsOn, lowerKerb, pitFaces, planRamps, rampFaces, rampTextures, type Extra, type Ramp } from './streetworks';
import { around, clearIn, dropInside, dropPieces, fallenLeaves, footprint, headingOf, leafSpots, monumentsIn, soilIn, spread, type Monument } from './monuments';
import { clearHall, CLOCK, clockHands, dropHall, HALL, HALL_LIGHT, hallCarvings, hallDome, hallIron, hallLight, hallRails, hallWorks } from './ayuntamiento';
import { Carvings } from './carved';
import { clearPlaza, MAST, MAST_HEADS, plazaFlowers, plazaLawn, plazaLevels, plazaMasts, plazaPlants, plazaProps, plazaRound, plazaSand, plazaStone, plazaTextures, plazaWater, POOL as LAKE, type Levels, type PlazaTile } from './luceros';
import { bedGeometry, bedHeight, bedProps, bedSpots, BOWL_WALL, createWater, FLOOD, floodlight, hedgeGeometry, hedgeSpots, PATH, POOL, poolGeometry, POST, soilTexture, SPRAY, WHITE } from './fountain';
import { clippedCone, clippedHedge } from './topiary';
import { FAR_LAYER, FAR_TREES, FarShadow, snapToTexel } from './farshadow';
import { emptyRoadTexture, ROAD_COLOR, ROAD_PARS, roadTexture } from './roads';
import { createMosaicTexture, createPaseoTexture } from './facades';
import { balconyChunks, balconyMaterials } from './balconymesh';
import { cleanDetail, moveStands, takeRails } from './detail';
import { awningGeometry, bayTexture, beyond, coverOf, glowGeometry, layFronts, moveSigns, readSigns, type Fronts, type Glow, type Lane } from './fronts';
import { makeAwningMaterial, makeShopGlowMaterial, WallKit } from './walls';
import { DeckCutter, endSkirts } from './deckcut';
import { deckKey, fixDecks } from './deckfix';
import { levelDecks, shiftDecks } from './decklevel';
import { moveWalks, walkShifts } from './deckwalk';
import { MARK_LIFT, SkidMarks, TyreSmoke } from './tyrefx';
import { addSeams, SEAM_MESHES } from './seams';
import { Ahead, loadTiles, Slicer, tilesAround, type TileAt } from './streaming';
import { DofPass } from './dof';
import { loadPhoto, unpackPhoto } from './photo';
import { ADD, mirrorAlpha, mirrorMaterial, ReflectPass, WET } from './wet';
import { DayClock, daylight, HOUR, keyOffset, nearestMode, type Daylight, type RGB } from './daytime';
import { drive, eye, FILTERS, fit, pan, settle, startCam, type PhotoCam, type PhotoFilter, type PhotoMove } from '../game/photo';
import { DeckIndex, type DeckLine, MOUTH, OPEN_LIMIT, PARAPET_OUT } from './decks';

const DEG = Math.PI / 180;
const srgbToLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const SRGB8_TO_LINEAR8 = (() => { const t = new Uint8Array(256); for (let i = 0; i < 256; i++) t[i] = Math.round(srgbToLinear(i / 255) * 255); return t; })();
const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
/** Un triángulo con los mismos datos que las mallas de las teselas (color con alfa y sin normales; con `tiled`, también uv): el sombreador depende de los datos que haya. */
const tileStub = (tiled: boolean): THREE.BufferGeometry => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(12), 4, true));
  if (tiled) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(6), 2));
  return g;
};
/** Las luces de constants.ts están pensadas para el coche solo; en un mundo claro saturan. */
const LK = 0.5;
/** Semilado (m) del cuadro de sombras del sol: 2048 px / (2·SHADOW_HALF) = resolución del mapa. El cuadro se adelanta hacia donde mira la cámara. */
const SHADOW_HALF = 80;
const SHADOW_AHEAD = 0.4;
/** Mallas de calle que se recortan bajo puentes y túneles, y desde qué altura (m) sobre el tablero (también lo que pasa justo por debajo: con su desfase de profundidad se veía a través). Las marcas propias del tablero van a ras y se quedan. */
const CUT_FROM: Record<string, number> = { Ground: -0.35, Road: -0.35, Sidewalk: -0.35, Park: -0.35, Paseo: -0.35, Mosaic: -0.35, Sand: -0.35, AO: -0.35, Marks: 0.1, Landmark: -0.35 };
/** Y delante de los extremos, en plena calzada: las aceras se asfaltan. */
const FRONT: Record<string, 'drop' | 'pave' | 'roof'> = { Sidewalk: 'pave', Mosaic: 'pave', Paseo: 'pave', AO: 'drop', Landmark: 'roof' };      // de los monumentos, solo lo que asoma por el techo de un túnel (la fuente de una rotonda)
const damp = (a: number, b: number, l: number, dt: number) => a + (b - a) * (1 - Math.exp(-l * dt));

const setRgb = (c: THREE.Color, v: RGB) => c.setRGB(v[0], v[1], v[2]);

/** Realce final en luz lineal (antes del tonemapping): exposición, balance de blancos, tonos fríos en sombras y cálidos en luces, contraste alrededor del gris medio,
 *  vibrance y viñeta. Reparto por «looks» (día / tarde / noche) como en slop-newyork de mrdoob (MIT). */
const LOOK = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null }, uExp: { value: 1 }, uContrast: { value: 1.08 }, uSat: { value: 1.06 }, uBal: { value: new THREE.Vector3(1, 1, 1) }, uVig: { value: 0.2 },
    uAspect: { value: 1 }, uTime: { value: 0 }, uGrain: { value: 0.03 }, uMono: { value: 0 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uExp; uniform float uContrast; uniform float uSat; uniform vec3 uBal; uniform float uVig; uniform float uAspect; uniform float uTime; uniform float uGrain; uniform float uMono; varying vec2 vUv;
    void main(){ vec4 t = texture2D(tDiffuse, vUv); vec3 col = max(t.rgb, 0.0) * uExp * uBal;
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 sh = mix(vec3(0.965, 1.005, 1.045), vec3(1.0), smoothstep(0.02, 0.60, luma));
      vec3 hi = mix(vec3(1.0), vec3(1.035, 1.005, 0.965), smoothstep(0.60, 3.0, luma));
      col *= sh * hi;
      col *= pow(max(luma, 0.0001) / 0.18, uContrast - 1.0);
      float gray = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float mx = max(max(col.r, col.g), col.b); float mn = min(min(col.r, col.g), col.b);
      float vib = 0.10 * (1.0 - (mx - mn) / max(mx, 0.0001));
      col = max(mix(vec3(gray), col, uSat + vib), vec3(0.0));
      col = mix(col, vec3(gray), uMono);
      vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0);
      float radius = length(q) / length(vec2(uAspect, 1.0) * 0.5);
      col *= 1.0 - uVig * smoothstep(0.35, 1.0, radius);
      float n = fract(sin(dot(gl_FragCoord.xy + floor(uTime * 24.0) * vec2(61.7, 37.3), vec2(12.9898, 78.233))) * 43758.5453);   // grano fino de película (cambia 24 veces por segundo): rompe el bandeado del cielo y el aspecto «demasiado limpio» de lo generado
      col *= 1.0 + (n - 0.5) * uGrain;
      gl_FragColor = vec4(col, 1.0); }`,                                                      // el alfa de la escena lleva los reflejos del suelo mojado (wet.ts): aquí acaba su viaje
};

/** Bruma atmosférica (perspectiva aérea) en espacio de pantalla: lee la profundidad y mezcla cada píxel con el color del cielo del horizonte, con más densidad a ras de suelo
 *  (altura de escala) y un resplandor hacia el sol. Sustituye a la niebla lineal de color único. Idea de slop-newyork (mrdoob, MIT), reescrita para WebGL. */
class AeroPass extends Pass {
  readonly uniforms = {
    tDiffuse: { value: null as THREE.Texture | null }, tDepth: { value: null as THREE.Texture | null },
    uProjInv: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() }, uCamPos: { value: new THREE.Vector3() },
    uHor: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color() },
    uDens: { value: 0.0016 }, uScale: { value: 1 / 230 }, uGlow: { value: 0.4 }, uGlowPow: { value: 5 },
    uAo: { value: 0 }, uProj11: { value: 1.6 }, uAspect: { value: 1.6 },   // oclusión ambiental propia (solo profundidad): 0 = apagada
  };
  private mat = new THREE.ShaderMaterial({
    uniforms: this.uniforms,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform sampler2D tDepth; uniform mat4 uProjInv; uniform mat4 uCamWorld; uniform vec3 uCamPos;
      uniform vec3 uHor; uniform vec3 uMid; uniform vec3 uSunDir; uniform vec3 uSunCol; uniform float uDens; uniform float uScale; uniform float uGlow; uniform float uGlowPow; uniform float uAo; uniform float uProj11; uniform float uAspect; varying vec2 vUv;
      vec3 fin(vec3 x) { return all(lessThanEqual(abs(x), vec3(65504.0))) ? x : vec3(0.0); }   // un píxel NaN de la escena lo difumina el bloom por toda la pantalla y el lienzo sale transparente (solo cielo CSS): se corta aquí
      void main(){ vec4 c = texture2D(tDiffuse, vUv); c.rgb = fin(c.rgb); float z = texture2D(tDepth, vUv).x;
        if (z >= 0.99999) { gl_FragColor = c; return; }
        vec4 v = uProjInv * vec4(vUv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0); v.xyz /= v.w;
        float d = length(v.xyz);
        vec3 dn = cross(dFdx(v.xyz), dFdy(v.xyz));                        // derivadas fuera de ramas no uniformes
        if (uAo > 0.0 && d < 110.0) {                                    // oclusión ambiental: muestrea la profundidad vecina y oscurece rincones (bajos de fachadas, juntas con la acera, bajo el coche)
          vec3 n = normalize(dn);
          if (dot(n, v.xyz) > 0.0) n = -n;
          float rad = 1.4;
          float rUv = min(rad * uProj11 * 0.5 / max(-v.z, 0.5), 0.12);
          float ang0 = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          float occ = 0.0;
          for (int i = 0; i < 10; i++) {
            float fi = (float(i) + 0.5) / 10.0;
            float a = ang0 + fi * 15.0796;
            vec2 uv2 = vUv + vec2(cos(a) / uAspect, sin(a)) * rUv * fi;
            float z2 = texture2D(tDepth, uv2).x;
            if (z2 >= 0.99999) continue;
            vec4 p2 = uProjInv * vec4(uv2 * 2.0 - 1.0, z2 * 2.0 - 1.0, 1.0); p2.xyz /= p2.w;
            vec3 dv = p2.xyz - v.xyz; float len = length(dv);
            float ndl = max(dot(n, dv) / max(len, 0.001) - 0.15, 0.0);
            occ += ndl * (1.0 - smoothstep(rad * 0.6, rad * 2.2, len));
          }
          float ao = 1.0 - clamp(occ / 10.0 * 2.4, 0.0, 0.75);
          ao = mix(ao, 1.0, smoothstep(45.0, 110.0, d));               // se desvanece con la distancia: lejos no hay precisión de profundidad suficiente
          c.rgb *= mix(1.0, ao, uAo);
        }
        vec3 dir = normalize((uCamWorld * vec4(normalize(v.xyz), 0.0)).xyz);
        float y0 = uCamPos.y, dy = dir.y * d;
        float h0 = exp(-uScale * y0), h1 = exp(-uScale * (y0 + dy));
        float avg = abs(dy) < 0.5 ? h0 : (h0 - h1) / (uScale * dy);
        float f = 1.0 - exp(-uDens * d * avg);
        vec3 fogc = mix(uHor, uMid, clamp(dir.y * 1.5, 0.0, 1.0) * 0.5);
        fogc += uSunCol * pow(max(dot(dir, uSunDir), 0.0), uGlowPow) * uGlow;
        gl_FragColor = vec4(fin(mix(c.rgb, fogc, f)), c.a); }`,
    depthTest: false, depthWrite: false,
  });
  private quad = new FullScreenQuad(this.mat);
  constructor(private cam: THREE.PerspectiveCamera) { super(); }
  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    this.uniforms.tDiffuse.value = readBuffer.texture;
    this.uniforms.tDepth.value = readBuffer.depthTexture;
    this.uniforms.uProjInv.value.copy(this.cam.projectionMatrixInverse);
    this.uniforms.uCamWorld.value.copy(this.cam.matrixWorld);
    this.uniforms.uCamPos.value.setFromMatrixPosition(this.cam.matrixWorld);
    this.uniforms.uProj11.value = this.cam.projectionMatrix.elements[5];
    this.uniforms.uAspect.value = this.cam.aspect;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }
  dispose() { this.mat.dispose(); this.quad.dispose(); }
}

const CAM: Record<CameraPreset, { dist: number; height: number; look: number; fov: number }> = {
  chase: { dist: 7.2, height: 2.7, look: 7, fov: 62 },
  driver: { dist: -0.15, height: 1.12, look: 30, fov: 74 },
  aerial: { dist: 46, height: 38, look: 8, fov: 55 },
};
/** Cámaras del helicóptero: detrás y algo por encima (rotor incluido), en la cabina (piloto, a la derecha) y aérea alta. */
const CAM_HELI: Record<CameraPreset, { dist: number; height: number; look: number; fov: number }> = {
  chase: { dist: 16, height: 6.5, look: 12, fov: 60 },
  driver: { dist: -1.0, height: 1.75, look: 40, fov: 72 },
  aerial: { dist: 70, height: 55, look: 10, fov: 55 },
};

/** Turno de las paredes entre lo opaco (renderOrder): las últimas. */
const WALLS_LAST = 1;
/** Hasta dónde se dibujan los balcones en cada calidad (m). */
const BALCONY_REACH = [420, 300, 200, 140, 90, 0, 0];
type Opaque = { groupOrder: number; renderOrder: number; material: THREE.Material; materialVariant: number; z: number; id: number };
interface TileInfo { tx: number; tz: number; ortho: number; land: boolean; signs?: number }
interface Manifest { tile: number; tx: [number, number]; tz: [number, number]; tiles: TileInfo[] }
interface LodSet { ims: THREE.InstancedMesh[]; hi: THREE.BufferGeometry[]; lo: THREE.BufferGeometry[]; near: boolean; cx: number; cz: number; r: number; split?: TreeSplit; /** La segunda pieza son hojas de palmera: dan sombra solo las cercanas. */ leafy?: boolean; /** Hasta dónde va el detalle completo, respecto a los árboles. */ reach?: number }
interface Chunk { mesh: THREE.Mesh; cx: number; cz: number; r: number; detail: boolean; /** Balcones: más lejos de su distancia ya se han encogido del todo. */ hung?: boolean; /** Más lejos de aquí ya no se distingue (m). */ reach?: number }
interface LoadedTile { key: string; group: THREE.Group; textures: THREE.Texture[]; materials: THREE.Material[]; lamps?: Float32Array; lampChunks?: { ims: THREE.InstancedMesh[]; cx: number; cz: number; r: number }[]; lod?: LodSet[]; geos?: THREE.BufferGeometry[]; detail?: THREE.Mesh; chunks?: Chunk[] }

/** Los ficheros de una tesela, ya leídos: malla, datos, ortofoto, rótulos y sus monumentos modelados aparte. */
type TileFiles = [gltf: GLTF, data: Awaited<ReturnType<Response['json']>>, ortho: THREE.Texture | null, signs: THREE.Texture | null, statues: (GLTF | null)[]];

/** Escena Three.js propia: mundo por teselas .glb de Alicante + coche + cámara + colisiones. Sin MapLibre. */
export class WorldScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.3, 4000);
  rig: SportsCarRig;
  private modelId = 'gt';
  private curPaint!: CarPaintPreset;
  collision: CollisionWorld | null = null;
  readonly traffic: Traffic;
  readonly peds: Pedestrians;
  readonly cyclists: Cyclists;
  readonly trams: Trams;
  readonly signals = new Signals();

  private key: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private rim: THREE.DirectionalLight;
  private fog = new THREE.Fog(0xcfe6f5, 60, 700);
  private preset: CameraPreset = 'chase';
  private camBearing = 0;
  private camSnap = true;
  private base = '/';
  private manifest: Manifest | null = null;
  private infos = new Map<string, TileInfo>();
  private tiles = new Map<string, LoadedTile>();
  private loading = new Set<string>();
  private lastTileKey = '';
  private readonly photos = new Set<THREE.Texture>();  // las fotos aéreas que hay en la gráfica
  /** La gráfica se ha reiniciado y ha perdido lo que tenía. Three vuelve a subir lo suyo, pero los reflejos del cielo hay que calcularlos y las fotos descomprimirlas otra vez. */
  private readonly restored = () => { this.rebuildEnv(); for (const t of this.photos) void unpackPhoto(t); };
  private wanted: TileAt[] = [];                      // las zonas de alrededor del coche, en el orden en que se cargan
  private readonly ahead = new Ahead<TileFiles>((k) => this.fetchTile(k), ([, , ortho, signs]) => { ortho?.dispose(); signs?.dispose(); });
  private rain = new Rain();
  private readonly skids: SkidMarks;
  private readonly smoke: TyreSmoke;
  private readonly puffT = [0, 0, 0, 0];             // lo que falta para la siguiente bocanada de cada rueda
  private readonly smokeLight = new THREE.Color();
  police!: Police;
  onPolice: ((e: PoliceEvent) => void) | null = null;
  onRedLight: (() => void) | null = null;
  private redCool = 0;
  private raining = false;
  private rainK = 0;                                  // lluvia que se nota ahora (0–1): entra y se va poco a poco
  /** 0 a cielo abierto … 1 dentro de un túnel (suave); lo usa el sonido para la reverberación. */
  tunnelK = 0;
  private dryK = 0;                                  // 1 bajo techo (dentro de un túnel): ahí no llueve
  private readonly wetU = WET.uWet;                       // humedad del asfalto: 0 de día, 0,45 al atardecer, 1 de noche (charcos con reflejo del cielo)
  private mosaicMat: THREE.MeshStandardMaterial | null = null;
  private paseoMat: THREE.MeshStandardMaterial | null = null;
  private plainMats: Record<string, THREE.Material> = {};
  private dummyTex: THREE.DataTexture | null = null;
  private palmMats: PalmMaterials | null = null;
  private readonly palms = new PalmTrees();
  private lowPalm: ReturnType<typeof makeLowPalm> | null = null;
  private lowPalmFar: ReturnType<typeof makeLowPalm> | null = null;
  private kentia: { near: THREE.BufferGeometry; far: THREE.BufferGeometry } | null = null;
  private cycad: { near: THREE.BufferGeometry; far: THREE.BufferGeometry } | null = null;
  private clipped: { near: THREE.BufferGeometry; far: THREE.BufferGeometry }[] | null = null;
  private topiary() { return this.clipped ??= [clippedHedge, clippedCone].map((make) => ({ near: make(), far: make(true) })); }
  private decks = new DeckIndex();
  private allDecks: DeckLine[] | null = null;                      // los de toda la ciudad, para recortar la calle que invaden (?corte=0: sin recortar)
  private readonly seamsOn = new URLSearchParams(window.location.search).get('juntas') !== '0';       // faldón en el borde de las teselas
  private readonly cutOn = new URLSearchParams(window.location.search).get('corte') !== '0';
  carY = 0;   // altura de la superficie bajo el coche (puente/túnel incluidos)
  private tunK = 0;                                  // 0 en superficie, 1 bajo tierra: acerca y baja la cámara para no atravesar el terreno
  private sky: THREE.Mesh | null = null;
  private skyU = {
    uZenith: { value: new THREE.Color(0x3a7fd0) },
    uMid: { value: new THREE.Color(0x86bdea) },
    uHorizon: { value: new THREE.Color(0xd2e8f6) },
    uTime: { value: 0 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(0xfff1d0) }, uCover: { value: 0.5 },
    uCloudLit: { value: new THREE.Color(1, 1, 1) }, uCloudShade: { value: new THREE.Color(0.62, 0.68, 0.8) }, uCloudQ: { value: 2 },
  };
  private clouds: { sprite: THREE.Sprite; ox: number; oz: number; alt: number; seed: number }[] = [];
  private sunSprite: THREE.Sprite | null = null;
  private skyTime = 0;
  private loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  public loadedCount = 0;
  private streets = new Map<string, [string, number[][]][]>();
  private lastStreet = '';
  private pedTest = new URLSearchParams(window.location.search).get('pedtest') === '1';
  private aerialZoom = Number(new URLSearchParams(window.location.search).get('zoom')) || 1;   // solo pruebas: ?zoom=5 aleja la cámara aérea
  private cycTest = new URLSearchParams(window.location.search).get('cyctest') === '1';
  private carTest = new URLSearchParams(window.location.search).get('cartest') === '1';
  /** Solo con ?debug=1: milisegundos acumulados por sección y fotogramas (window.__prof(), reinicia al leer). */
  private prof: Record<string, number> | null = new URLSearchParams(window.location.search).get('debug') === '1' ? {} : null;
  private profFrames = 0;
  private lastRender = 0;
  private mark(name: string, t0: number) { this.prof![name] = (this.prof![name] ?? 0) + performance.now() - t0; }
  profile() {
    if (!this.prof) return null;
    const f = Math.max(1, this.profFrames);
    const out: Record<string, number> = { frames: this.profFrames };
    for (const [k, v] of Object.entries(this.prof)) out[k] = k === 'calls' || k === 'tris' || k === 'tileMax' || k === 'tiles' || k === 'maxGap' ? +v.toFixed(1) : +(v / f).toFixed(2);
    this.profFrames = 0;
    for (const k of Object.keys(this.prof)) if (k !== 'calls' && k !== 'tris') this.prof[k] = 0;
    return out;
  }
  private camClock = 0;
  private camRoll = 0;
  private groundPitch = 0;
  private groundRoll = 0;
  private camGround = 0;
  private camPos = new THREE.Vector3();
  private tmpDir = new THREE.Vector3();
  private tmpLight = new THREE.Vector3();
  private tmpColor = new THREE.Color();
  private ro: ResizeObserver;
  /** Ambiente al que más se parece la hora que es. */
  private mode: AtmosphereMode;
  /** Avisa cuando `mode` cambia. */
  onMode: ((m: AtmosphereMode) => void) | null = null;
  readonly clock: DayClock;
  private light: Daylight;
  private keyOff: RGB = [0, 1, 0];
  private envTarget: THREE.WebGLRenderTarget | null = null;
  private envScene: { scene: THREE.Scene; u: { uSunI: { value: number }; uGround: { value: THREE.Color } } } | null = null;
  private envOld = false;
  private envWait = 0;
  private lampMats: THREE.MeshStandardMaterial[] = [];
  private poolMat: THREE.MeshBasicMaterial | null = null;
  private lampLights: THREE.PointLight[] = [];
  private pmrem: THREE.PMREMGenerator | null = null;
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private gtao: GTAOPass | null = null;
  private grade: ShaderPass | null = null;
  private aero: AeroPass | null = null;
  constructor(
    private container: HTMLElement,
    paint: CarPaintPreset,
    mode: AtmosphereMode,
    lowPower: boolean
  ) {
    this.mode = mode; this.clock = new DayClock(mode); this.light = daylight(this.clock.hour);
    this.renderer = new THREE.WebGLRenderer({ antialias: !lowPower, powerPreference: 'high-performance' });
    this.renderer.domElement.addEventListener('webglcontextrestored', this.restored);
    this.renderer.setPixelRatio(lowPower ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    const tm = new URLSearchParams(window.location.search).get('tm');                                // ?tm=agx|neutral|aces: curva de tono (para comparar)
    this.renderer.toneMapping = tm === 'agx' ? THREE.AgXToneMapping : tm === 'neutral' ? THREE.NeutralToneMapping : THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = !lowPower;
    this.renderer.shadowMap.autoUpdate = false;                                                       // el mapa de sombras se redibuja a mano (en fotogramas alternos si sobran fps): es la mitad de las llamadas de dibujo
    this.renderer.shadowMap.type = THREE.PCFShadowMap;                                                // (three ya no tiene PCFSoftShadowMap: usaba esta y avisaba en la consola)
    this.renderer.setOpaqueSort((a: Opaque, b: Opaque) => a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder                                  // el orden de Three, salvo las paredes: son lo más caro de pintar y van al final, de cerca a lejos aunque cada tesela lleve su material (0,8 ms menos en la gráfica integrada)
      || (a.renderOrder === WALLS_LAST ? 0 : a.material.id - b.material.id || a.materialVariant - b.materialVariant) || a.z - b.z || a.id - b.id);
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';

    this.key = new THREE.DirectionalLight();                                                          // color y fuerza de las tres luces, en applyLight
    this.key.castShadow = !lowPower;
    this.hiEnd = this.suggestQuality() === 0;                                                         // tarjeta dedicada: sombras al doble de resolución y texturas más nítidas en ángulos rasantes (solo en calidad 0)
    this.key.shadow.mapSize.set(this.hiEnd ? 4096 : 2048, this.hiEnd ? 4096 : 2048);
    const sc = this.key.shadow.camera;
    sc.left = -SHADOW_HALF; sc.right = SHADOW_HALF; sc.top = SHADOW_HALF; sc.bottom = -SHADOW_HALF; sc.near = 1; sc.far = 400;
    this.key.shadow.bias = -0.0004;
    this.scene.add(this.key, this.key.target);
    if (!lowPower) { this.far = FarShadow.create(this.scene); this.farQuality(0); }                                           // sombras lejanas de edificios y árboles, vistas desde arriba (?sombra=0: solo las de cerca)
    this.lamps = Lamps.create(); installPointQuads();
    this.hemi = new THREE.HemisphereLight();
    this.rim = new THREE.DirectionalLight();
    this.scene.add(this.hemi, this.rim);

    this.renderer.info.autoReset = false;                                                                 // para contar las llamadas de todo el fotograma (con postproceso hay varias pasadas)
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    const fxq = new URLSearchParams(window.location.search).get('fx');
    if (fxq === '1' || (fxq !== '0' && !lowPower)) this.initComposer();

    this.curPaint = paint;
    this.rig = createSportsCar(paint, this.light);
    this.prepRig();
    this.scene.add(this.rig.root);
    this.scene.add(this.rain.mesh);
    this.skids = new SkidMarks(this.hiEnd ? 6000 : 2500); this.smoke = new TyreSmoke(this.hiEnd ? 84 : 48);
    this.scene.add(this.skids.mesh, this.smoke.mesh);
    this.traffic = new Traffic(this.scene);
    deckHook.off = this.trafficDeckOff;
    deckHook.aside = (x, z, fx, fz) => this.decks.rampAside(x, z, fx, fz);
    this.police = new Police(this.scene, () => this.collision);
    this.traffic.setSignals(this.signals);
    this.peds = new Pedestrians(this.scene, this.traffic, (x, z) => (this.collision?.sidewalk(x, z) ?? true) && !this.decks.noWalk(x, z), this.signals, (ax, az, bx, bz) => this.collision?.walls(ax, az, bx, bz) ?? []);   // ni sobre el hueco de las trincheras abiertas (se les veía flotando desde el túnel) ni por las rampas de los puentes
    this.cyclists = new Cyclists(this.scene, this.traffic, this.signals);
    this.trams = new Trams(this.scene);
    if (new URLSearchParams(window.location.search).get('traffic') === '0') { this.traffic.enabled = false; this.peds.enabled = false; this.cyclists.enabled = false; }
    if (new URLSearchParams(window.location.search).get('peds') === '0') this.peds.enabled = false;
    if (new URLSearchParams(window.location.search).get('debug') === '1') (window as unknown as { __gt: WorldScene }).__gt = this;

    this.scene.fog = this.fog;                                                                         // siempre asignada (cambiarla recompilaría todos los shaders): con postproceso se neutraliza con rango enorme y la bruma la pone AeroPass
    this.buildSky();
    this.applyLight(); this.rebuildEnv(); this.applyBalconies();

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(container);
    this.resize();
  }

  private getPoolMat(): THREE.MeshBasicMaterial {
    if (this.poolMat) return this.poolMat;
    const cv = document.createElement('canvas');
    cv.width = cv.height = 128;
    const c = cv.getContext('2d')!;
    const g = c.createRadialGradient(64, 64, 2, 64, 64, 62);
    g.addColorStop(0, 'rgba(255,200,120,0.95)'); g.addColorStop(0.35, 'rgba(255,170,90,0.45)'); g.addColorStop(1, 'rgba(255,150,70,0)');
    c.fillStyle = g; c.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.poolMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, ...ADD, opacity: 0.6 * this.light.lamp, visible: this.light.lamp > 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    return this.poolMat;
  }

  /** Faros del coche y lámparas de los túneles (lamps.ts). */
  private lamps: Lamps | null = null;
  private inTunnel = 0;
  /** Luces de los coches: de noche, con lluvia y, a cualquier hora, dentro de los túneles. */
  private applyCarLights() {
    const d = this.light, k = this.inTunnel, head = Math.max(d.head, 0.85 * k);
    this.traffic.setLightLevel(Math.max(d.lamp, 0.45 * this.rainK, 0.7 * k), Math.max(d.lamp, 0.06 * this.rainK, 0.5 * k));
    this.rig.setLight(head > d.head ? { ...d, head, cabin: Math.max(d.cabin, k) } : d);
    this.headPower = 110 * Math.max(0, head - 0.1);
  }
  private headPower = 0;
  private tickLamps() {
    const k = Math.round(this.dryK * 16) / 16, car = this.rig, cam = this.camera.position;
    if (k !== this.inTunnel) { this.inTunnel = k; this.applyCarLights(); }
    if (!this.lamps) return;
    car.chassisGroup.updateWorldMatrix(true, false);
    this.lamps.beam(car.root.visible ? this.headPower : 0, car.chassisGroup.matrixWorld, car.headlamps);
    this.lamps.update(cam.x, cam.z, this.dryK > 0.5);
  }

  private lampsBusy = false;
  /** Materiales de sombra ya compilados para las farolas: mientras vivan, Three reutiliza sus programas. */
  private readonly shades: THREE.Material[] = [];
  private lampK = 0;                                  // las luces de farola recién añadidas entran poco a poco
  /**
   * Seis luces de verdad para las farolas más cercanas. Añadirlas cambia el número de luces de la escena y con él el programa de todos los materiales: con el juego en marcha,
   * recompilarlos lo dejaba parado unos 7 s. Por eso se compilan antes, en segundo plano, y no se añaden hasta que están.
   */
  private readyLamps() {
    if (this.lampLights.length || this.lampsBusy) return;
    const lamps = Array.from({ length: 6 }, () => new THREE.PointLight(0xffc27a, 0, 26, 1.6));
    const add = () => { this.scene.add(...lamps); this.lampLights = lamps; this.warmed.clear(); };             // otras luces, otros programas
    if (!this.drawnOnce) { this.lampK = 1; add(); return; }                                                    // aún no se ha compilado nada
    this.lampsBusy = true;
    void this.warmLights(lamps).then(() => { this.lampsBusy = false; if (!this.gone) add(); });
  }

  /**
   * Compila los materiales de la escena para cuando tenga además esas luces, de pocos en pocos por fotograma, contra escenas aparte que solo tienen luces.
   * El número de luces cuenta en todos los programas: también en los de materiales sin iluminar y en los del pase de sombras.
   */
  private async warmLights(extra: THREE.Light[]) {
    const lights: THREE.Object3D[] = [...extra], done = new Set<string>(), known = new Set(this.renderer.info.programs);
    this.scene.traverseVisible((o) => { if ((o as THREE.Light).isLight) lights.push(o); });
    const sc = new THREE.Scene(), bare = new THREE.Scene(); sc.fog = this.scene.fog; sc.environment = this.scene.environment;     // las sombras se dibujan sin niebla ni reflejos
    sc.children.push(...lights); bare.children.push(...lights);                                                // sin add(): siguen siendo de su escena
    for (let round = 0; round < 5; round++) {                                                                  // mientras se compila pueden llegar teselas nuevas
      const todo: { o: THREE.Mesh; shade?: THREE.MeshDepthMaterial }[] = [], jobs: Promise<unknown>[] = [];
      this.scene.traverse((o) => {
        const m = o as THREE.InstancedMesh; if (!m.material) return;
        const mats: THREE.Material[] = Array.isArray(m.material) ? m.material : [m.material], inst = m.isInstancedMesh ? (m.instanceColor ? 2 : 1) : 0;
        const k = mats.map((x) => x.uuid).join() + `|${inst}|${m.receiveShadow ? 1 : 0}`;
        if (!done.has(k)) { done.add(k); todo.push({ o: m }); }
        if (!m.castShadow || !m.isMesh) return;
        for (const x of mats as THREE.MeshStandardMaterial[]) {                                                // los mismos materiales de profundidad que monta Three para cada malla
          const side = x.shadowSide ?? (x.side === THREE.FrontSide ? THREE.BackSide : x.side === THREE.BackSide ? THREE.FrontSide : THREE.DoubleSide);
          const d = `sombra|${side}|${x.map ? 1 : 0}|${x.alphaMap ? 1 : 0}|${x.alphaTest}|${inst}|${Object.keys(m.geometry.attributes).sort().join()}`;
          if (!done.has(d)) { done.add(d); todo.push({ o: m, shade: new THREE.MeshDepthMaterial({ side, map: x.map ?? null, alphaMap: x.alphaMap ?? null, alphaTest: x.alphaTest }) }); }
        }
      });
      if (!todo.length) return;
      while (todo.length) {
        const t0 = performance.now(), prev = this.renderer.getRenderTarget(), n = this.renderer.info.programs?.length ?? 0, fresh = () => (this.renderer.info.programs?.length ?? 0) > n;
        try {
          do {
            const { o, shade } = todo.pop()!, own = o.material;
            if (shade && !this.key.shadow.map) continue;                                                       // sin sombras no hay nada que preparar
            this.renderer.setRenderTarget(shade ? this.key.shadow.map as THREE.WebGLRenderTarget : this.composer ? this.composer.renderTarget1 : null);     // el destino importa (véase warmUp)
            if (shade) { o.material = shade; this.shades.push(shade); }
            try { jobs.push(this.renderer.compileAsync(o, this.camera, shade ? bare : sc)); } finally { o.material = own; }
          } while (todo.length && !fresh() && performance.now() - t0 < 3);
        } catch { /* se compilará al usarse */ } finally { this.renderer.setRenderTarget(prev); }
        for (let i = fresh() ? 4 : 1; i > 0; i--) await nextFrame();                                           // un programa nuevo cada vez y con aire en medio: traducirlo ocupa también a la gráfica
        if (this.gone) return;
      }
      await Promise.race([Promise.allSettled(jobs), new Promise((r) => setTimeout(r, 30000))]);
      for (const p of [...(this.renderer.info.programs ?? [])]) {                                              // leer las variables de un programa la primera vez también para el dibujo: de uno en uno
        if (this.gone) return;
        if (!known.has(p)) { known.add(p); p.getUniforms(); await nextFrame(); }
      }
    }
  }

  /** Reparte las luces entre las farolas más cercanas al coche. */
  private updateLampLights(px: number, pz: number, dt: number) {
    const lv = this.light.lamp;
    if (lv <= 0) return;
    if (!this.lampLights.length) { this.readyLamps(); if (!this.lampLights.length) return; }
    this.lampK = Math.min(1, this.lampK + dt / 1.5);
    const best: { d: number; x: number; y: number; z: number }[] = [];
    for (const lt of this.tiles.values()) {
      const a = lt.lamps; if (!a) continue;
      for (let i = 0; i < a.length; i += 3) {
        const dx = a[i] - px, dz = a[i + 2] - pz, d = dx * dx + dz * dz;
        if (d > 900) continue;
        if (best.length < 6) best.push({ d, x: a[i], y: a[i + 1], z: a[i + 2] });
        else {
          let wi = 0; for (let k = 1; k < 6; k++) if (best[k].d > best[wi].d) wi = k;
          if (d < best[wi].d) best[wi] = { d, x: a[i], y: a[i + 1], z: a[i + 2] };
        }
      }
    }
    this.lampLights.forEach((l, i) => {
      const b = best[i];
      if (b) { l.position.set(b.x, b.y, b.z); l.intensity = 38 * lv * this.lampK * (1 - this.dryK); } else l.intensity = 0;
    });
  }

  /** Postproceso: oclusión ambiental (GTAO), bloom, tonemapping y realce final. fx=0 en la URL lo desactiva. */
  private initComposer() {
    const w = Math.max(64, this.container.clientWidth), h = Math.max(64, this.container.clientHeight);   // con el contenedor aún sin tamaño, las mallas del bloom salían de 0 px (avisos GL al cargar); resize() lo ajusta enseguida
    const pr = this.renderer.getPixelRatio();
    // Firefox: un render target multimuestreado (MSAA) con textura de profundidad deja el fotograma solo con cielo (reproducido en Firefox sin ventana con GPU real,
    // ANGLE/D3D11; era el «todo azul» del #184). Allí se renderiza sin MSAA (la profundidad se escribe directamente) y el antialiasing lo hace SMAA al final.
    // ?msaa=0 / ?msaa=1 fuerzan un camino u otro en cualquier navegador.
    const mq = new URLSearchParams(window.location.search).get('msaa');
    const msaa = mq === '1' || (mq !== '0' && !/firefox\//i.test(navigator.userAgent));
    this.msaaOk = msaa;
    const rt = new THREE.WebGLRenderTarget(w * pr, h * pr, { type: THREE.HalfFloatType, samples: msaa ? 4 : 0 });
    rt.depthTexture = new THREE.DepthTexture(w * pr, h * pr);                                       // la bruma atmosférica necesita la profundidad de la escena
    const c = new EffectComposer(this.renderer, rt);
    c.addPass(new RenderPass(this.scene, this.camera));
    const aero = new AeroPass(this.camera);
    c.addPass(aero);
    this.mirror = new ReflectPass(this.camera);                                                           // solo con lluvia y en calidad máxima
    c.addPass(this.mirror);
    const gtao = new GTAOPass(this.scene, this.camera, w, h);
    gtao.updateGtaoMaterial({ radius: 1.8, distanceExponent: 1.4, thickness: 2.5, scale: 1.2, samples: 12, distanceFallOff: 1 });
    gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 4, rings: 2, samples: 12 });
    if (new URLSearchParams(window.location.search).get('gtao') === '1') c.addPass(gtao);   // experimental y roto (deja negro lo lejano): solo con ?gtao=1
    const aoq = new URLSearchParams(window.location.search).get('ao');                      // oclusión ambiental propia: por defecto solo con tarjeta dedicada en calidad 0; ?ao=1 la fuerza, ?ao=0 la apaga
    this.aoPref = aoq === '1' ? 1 : aoq === '0' ? 0 : -1;
    this.dof = new DofPass(this.camera, () => aero.enabled, this.hiEnd ? 96 : 40);                       // solo en el modo foto
    c.addPass(this.dof);
    const bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.2, 0.55, 1.0);
    c.addPass(bloom);
    const grade = new ShaderPass(LOOK);                                                                // realce en luz lineal, antes del tonemapping
    c.addPass(grade);
    c.addPass(new OutputPass());
    if (!msaa) c.addPass(new SMAAPass());
    this.trees?.setSoft(msaa); this.palms.setSoft(msaa);
    aero.uniforms.uAo.value = this.aoPref === 1 ? 1 : 0;
    this.composer = c; this.gtao = gtao; this.bloom = bloom; this.grade = grade; this.aero = aero;
    this.applyFx();
  }

  private applyFx() {
    const d = this.light;
    if (this.bloom) { this.bloom.strength = d.bloom; this.bloom.threshold = d.thr; }
    if (this.gtao) this.gtao.blendIntensity = d.ao;
    if (this.grade) {
      const u = this.grade.uniforms, F = this.filter;                                                // F: filtro del modo foto (neutro al jugar)
      u.uExp.value = d.exp * F.exp; u.uContrast.value = d.contrast + F.contrast; u.uSat.value = d.sat * F.sat; u.uBal.value.set(d.bal[0] * F.bal[0], d.bal[1] * F.bal[1], d.bal[2] * F.bal[2]); u.uVig.value = d.vig + F.vig;
      u.uGrain.value = 0.03 + F.grain; u.uMono.value = F.mono;
    }
    if (this.aero) {
      const u = this.aero.uniforms;
      u.uDens.value = d.dens; u.uScale.value = d.scale; u.uGlow.value = d.glow; u.uGlowPow.value = d.pow; setRgb(u.uSunCol.value, d.sun);
      setRgb(u.uHor.value, d.horizon); setRgb(u.uMid.value, d.mid); u.uSunDir.value.set(...d.dir).normalize();
    }
  }

  /** Reflejos con el cielo real de la atmósfera actual (en vez de un estudio): cúpula con degradado, suelo y sol. */
  private rebuildEnv() {
    if (!this.pmrem) return;
    this.envOld = false;
    const { scene, u } = this.envScene ??= this.buildEnvScene();
    u.uSunI.value = this.light.envSun; setRgb(u.uGround.value, this.light.envGround);
    const next = this.pmrem.fromScene(scene, 0.02);
    if (next === this.envTarget) return;
    this.envTarget?.dispose();
    this.envTarget = next;
    this.scene.environment = next.texture;
    (this.pmrem as unknown as { _allocateTarget(): THREE.WebGLRenderTarget })._allocateTarget = () => next;      // las siguientes veces, sobre la misma textura: estrenar una obliga a Three a repasar todos los materiales
  }

  private buildEnvScene() {
    const scene = new THREE.Scene(), u = { uSunI: { value: 1 }, uGround: { value: new THREE.Color() } };
    scene.add(new THREE.Mesh(
      new THREE.SphereGeometry(50, 32, 16),
      new THREE.ShaderMaterial({
        uniforms: { ...this.skyU, uSun: this.skyU.uSunDir, ...u },
        side: THREE.BackSide,
        vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `varying vec3 vDir; uniform vec3 uZenith; uniform vec3 uMid; uniform vec3 uHorizon; uniform vec3 uGround; uniform vec3 uSun; uniform float uSunI;
          void main(){ float y = vDir.y; float h = clamp(y, 0.0, 1.0);
            vec3 c = mix(uHorizon, uMid, smoothstep(0.0, 0.28, h)); c = mix(c, uZenith, smoothstep(0.22, 0.9, h));
            c = mix(c, uGround, smoothstep(0.0, -0.25, y));
            // silueta de ciudad en el horizonte (solo para los reflejos): bloques de altura variable con hileras de ventanas
            float az = atan(vDir.z, vDir.x) * 38.0; float kb = floor(az); float hb = fract(sin(kb * 91.7) * 43758.5);
            float top = 0.025 + 0.11 * hb * hb + (fract(sin(kb * 17.3) * 9631.7) < 0.12 ? 0.12 : 0.0);
            if (y > -0.02 && y < top) {
              vec3 bc = mix(vec3(0.78, 0.74, 0.68), vec3(0.62, 0.64, 0.66), fract(hb * 7.0)) * (0.35 + 0.65 * dot(uHorizon, vec3(0.3, 0.59, 0.11)));
              float wv = step(0.55, fract(y * 260.0)) * step(0.35, fract(az * 6.0));
              bc *= 1.0 - 0.35 * wv;
              c = mix(c, bc, smoothstep(top, top - 0.004, y));
            }
            c += pow(max(dot(normalize(vDir), uSun), 0.0), 300.0) * uSunI + pow(max(dot(normalize(vDir), uSun), 0.0), 12.0) * uSunI * 0.04;
            gl_FragColor = vec4(c, 1.0); }`,
      })
    ));
    return { scene, u };
  }

  /** No se dibuja nada hasta tener los shaders preparados: tapado por la carga no se ve, y cada primer dibujo compilaría los suyos uno a uno, con la página parada varios segundos. */
  drawing = false;

  /** Reparte el trabajo en fotogramas; mientras no se dibuja basta con soltar el hilo un momento, sin esperar al siguiente fotograma (al abrir la página tardan en salir). */
  private pause(): Promise<void> { return this.drawing ? nextFrame() : new Promise((r) => setTimeout(r, 0)); }

  /** Carga el manifiesto y el relieve global, y deja lista la tesela donde está el coche. */
  async init(base: string, startX: number, startZ: number, onProgress?: (t: string) => void): Promise<void> {
    // lo que ya hay (coche, tráfico, gente, cielo…) se va compilando fuera de este hilo mientras llega el mapa. Un instante después, con el ambiente ya puesto: las luces de las farolas cambian todos los programas
    setTimeout(() => { if (!this.gone) void this.warmUp([this.scene], 30000); });
    this.base = base;
    for (const t of [this.trees, this.palms]) void t?.load(base, typeof __BUILD__ === 'string' ? __BUILD__ : 'dev').catch((err) => console.warn('[Alicante GT] texturas de los árboles', err));
    this.walls.load(base);
    if (this.landOn) loadGroundTextures(base, typeof __BUILD__ === 'string' ? __BUILD__ : 'dev');
    onProgress?.('Descargando el mapa de Alicante…');
    const [manifest, dem, lean, allDecks, shops] = await Promise.all([
      fetch(`${base}world/manifest.json?v=${typeof __BUILD__ === 'string' ? __BUILD__ : 'dev'}`).then((r) => r.json() as Promise<Manifest>),
      fetch(`${base}world/dem.json?v=${typeof __BUILD__ === 'string' ? __BUILD__ : 'dev'}`).then((r) => r.json() as Promise<DemData>),
      fetch(`${base}world/roof_lean.json?v=${typeof __BUILD__ === 'string' ? __BUILD__ : 'dev'}`).then((r) => r.json() as Promise<RoofLean>).catch(() => null),   // sin él, los tejados altos salen algo desplazados, nada más
      fetch(`${base}world/decks.json?v=${typeof __BUILD__ === 'string' ? __BUILD__ : 'dev'}`).then((r) => r.json() as Promise<DeckLine[]>).catch(() => null),   // sin él, solo los de la propia tesela
      fetch(`${base}world/shops.json?v=${typeof __BUILD__ === 'string' ? __BUILD__ : 'dev'}`).then((r) => r.json() as Promise<Record<string, string>>).catch(() => null),   // sin él, los rótulos reales no saben de qué es su local
    ]);
    this.manifest = manifest;
    this.roofLean = lean; this.shopKinds = shops ?? {};
    setDem(dem);
    this.allDecks = this.cutOn && allDecks ? fixDecks(levelDecks(allDecks, heightAt), heightAt) : allDecks;
    this.lamps?.setTunnels(this.allDecks ?? [], heightAt);
    fetch(`${base}world/tram.json?v=${typeof __BUILD__ === 'string' ? __BUILD__ : 'dev'}`).then((r) => r.json()).then((d: TramData) => { this.trams.setData(d); this.peds.setTramStops(this.trams.waitSpots()); }).catch(() => undefined);
    fetch(`${base}world/bus_routes.json?v=${typeof __BUILD__ === 'string' ? __BUILD__ : 'dev'}`).then((r) => r.json()).then((d: { routes: BusRoute[] }) => { this.traffic.setBusRoutes(d.routes); this.peds.setBusStops(d.routes.flatMap((r) => r.stops)); }).catch(() => undefined);
    this.traffic.onBusStop = (x, z) => this.peds.board(x, z);
    this.trams.onStop = (x, z) => this.peds.board(x, z, 18);
    for (const t of manifest.tiles) this.infos.set(`${t.tx}_${t.tz}`, t);
    this.collision = new CollisionWorld();
    this.traffic.setLand((x, z) => this.collision?.walkable(x, z) ?? true);
    this.collision.setBounds(manifest.tx[0] * TILE, manifest.tz[0] * TILE, (manifest.tx[1] + 1) * TILE, (manifest.tz[1] + 1) * TILE);
    this.traffic.setBounds(manifest.tx[0] * TILE, manifest.tz[0] * TILE, (manifest.tx[1] + 1) * TILE, (manifest.tz[1] + 1) * TILE);
    this.carX = startX; this.carZ = startZ;
    onProgress?.('Cargando el barrio…');
    this.wanted = tilesAround(startX, startZ, TILE);
    await this.ensureTile(Math.floor(startX / TILE), Math.floor(startZ / TILE));
    this.streamTiles(startX, startZ);
    const solo = !this.renderer.extensions.has('KHR_parallel_shader_compile');                               // Firefox no sabe compilar en segundo plano: el primer monumento o la primera lluvia darían un tirón, y se preparan ya
    await this.warmUp(solo && this.stoneOn && !this.stoneMat ? [this.scene, this.stoneMesh(stoneStub())] : [this.scene], 30000);             // precompila los shaders (evita el tirón al ver algo nuevo)
    if (solo && this.quality === 0) this.mirror?.prepare(this.renderer, true);
    this.drawing = true;
    await nextFrame(); await nextFrame();                                                            // el primer dibujo, aún tapado: sube el mundo a la gráfica y compila lo poco que falta (sombras y efectos)
    onProgress?.(`Mundo listo · ${this.loadedCount} teselas`);
  }

  /**
   * Compila en segundo plano los shaders de unos objetos, tal como los dibujará el juego, y espera a que estén listos.
   * El destino importa: con efectos se dibuja en el búfer del compositor (sin tonemapping, en lineal) y Three genera otro programa que para la pantalla.
   */
  private async warmUp(objs: THREE.Object3D[], limit = 8000): Promise<void> {
    const prev = this.renderer.getRenderTarget(), jobs: Promise<unknown>[] = [];
    try {
      this.renderer.setRenderTarget(this.composer ? this.composer.renderTarget1 : null);
      for (const o of objs) jobs.push(this.renderer.compileAsync(o, this.camera, this.scene));
    } catch { /* sin compilación anticipada: se compila al primer uso */ } finally { this.renderer.setRenderTarget(prev); }
    await Promise.race([Promise.allSettled(jobs), new Promise((r) => setTimeout(r, limit))]);           // nunca deja una tesela esperando para siempre
  }

  /**
   * Prepara con una muestra lo que acabará saliendo por el camino y la salida puede no tener cerca: mar, arena, mosaico, señales de túnel, el agua de la fuente… Solo en Firefox: no sabe compilar en segundo plano
   * y cada cosa nueva paraba el juego 0,15-0,2 s al aparecer. Lo que ya estaba preparado no cuesta nada.
   */
  async prepareRest(): Promise<void> {
    const info = this.infos.values().next().value;
    if (!info || this.renderer.extensions.has('KHR_parallel_shader_compile')) return;
    const sheet = tileStub(false), mosaic = new THREE.Mesh(tileStub(true), this.sharedMat('Mosaic'));
    const samples = [new THREE.Mesh(sheet, this.makeOrthoMaterial('Water', 0, null, info)), new THREE.Mesh(sheet, this.makeOrthoMaterial('Sand', 0, null, info)), mosaic, new THREE.Mesh(sheet, this.sharedMat('Glow')),
      new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.tunnelPanel()), createWater()];
    samples[1].receiveShadow = mosaic.receiveShadow = samples[3].receiveShadow = true;                    // como en la ciudad: también cuenta para el sombreador
    for (const m of samples) { if (this.gone) return; await this.warmUp([m]); await nextFrame(); await nextFrame(); }          // de una en una y con aire en medio
  }

  /** Materiales que comparten todas las zonas, por nombre de malla. */
  private sharedMat(n: string): THREE.Material {
    if (n === 'Paseo') return this.paseoMat ??= mirrorMaterial(new THREE.MeshStandardMaterial({ map: createPaseoTexture(), roughness: 0.55, metalness: 0.02 }), 0.42, 0);
    if (n === 'Mosaic') return this.mosaicMat ??= mirrorMaterial(new THREE.MeshStandardMaterial({ map: createMosaicTexture(), roughness: 0.6, metalness: 0.05 }), 0.44, 0);
    if (n === 'Marks') return this.plainMats[n] ??= retro(mirrorMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.85, metalness: 0, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), 0.36, 1), 0.5);      // líneas pintadas: se mojan con la calzada
    return this.plainMats[n] ??= n === 'Glow' ? new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(2.2, 2.2, 2.2) })
      : n === 'AO' ? new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 })
      : new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: n === 'Road' ? 0.92 : n === 'Water' ? 0.12 : 0.85, metalness: n === 'Water' ? 0.25 : 0 });
  }

  /** Materiales ya preparados: por nombre de malla (los de tesela comparten programa entre teselas) o por material si es común. */
  private readonly warmed = new Set<string>();
  /** De unos objetos, los que estrenan material (uno por clase). */
  private unwarmed(root: THREE.Object3D): THREE.Object3D[] {
    const out: THREE.Object3D[] = [];
    root.traverse((o) => {
      const m = o as THREE.Mesh; if (!m.isMesh) return;
      const k = `${m.name || (m.material as THREE.Material).uuid}|${(m as THREE.InstancedMesh).isInstancedMesh ? 1 : 0}|${m.receiveShadow ? 1 : 0}`;
      if (!this.warmed.has(k)) { this.warmed.add(k); out.push(m); }
    });
    return out;
  }

  /** Descarga y lee los ficheros de una zona. Sin su foto o sus rótulos sale igual, sin ellos. */
  private fetchTile(key: string): Promise<TileFiles> {
    const info = this.infos.get(key)!, file = `${this.base}world/tiles/${key}`, v = typeof __BUILD__ === 'string' ? __BUILD__ : 'dev';
    return Promise.all([
      this.loader.loadAsync(`${file}.glb?v=${v}`),
      fetch(`${file}.json?v=${v}`).then((r) => r.json()),
      info.ortho > 0 ? loadPhoto(`${file}.jpg`).catch(() => null) : null,
      (info.signs ?? 0) > 0 ? new THREE.TextureLoader().loadAsync(`${file}_signs.jpg`).catch(() => null) : null,
      Promise.all(monumentsIn(info.tx, info.tz).map((m) => this.loader.loadAsync(`${this.base}world/monuments/${m.file}.glb?v=${v}`).catch(() => null))),
    ]);
  }

  /** Mientras se prepara una zona, se va bajando la siguiente de la lista: con una conexión normal es lo que más tarda. */
  private fetchNext() {
    const next = this.wanted.map(([a, b]) => `${a}_${b}`).find((k) => this.infos.has(k) && !this.tiles.has(k) && !this.loading.has(k));
    if (next && !this.gone) this.ahead.start(next);
  }

  private async ensureTile(tx: number, tz: number): Promise<void> {
    const key = `${tx}_${tz}`;
    const info = this.infos.get(key);
    if (!info || this.tiles.has(key)) return;
    if (this.loading.has(key)) {
      while (this.loading.has(key)) await new Promise((r) => setTimeout(r, 60));
      return;
    }
    this.loading.add(key);
    try {
      const [gltf, col, ortho, signTex, statues] = await this.ahead.take(key);
      this.fetchNext();
      if (this.tiles.has(key)) { ortho?.dispose(); signTex?.dispose(); return; }                 // otra carga ganó la carrera: no dejes las texturas sin liberar
      const tTile = this.prof ? performance.now() : 0;
      const lt: LoadedTile = { key, group: new THREE.Group(), textures: [], materials: [] };
      if (signTex) {
        signTex.colorSpace = THREE.SRGBColorSpace;
        signTex.anisotropy = Math.min(this.hiEnd ? 16 : 8, this.renderer.capabilities.getMaxAnisotropy());
        lt.textures.push(signTex);
      }
      let orthoTex: THREE.Texture | null = null;
      if (ortho) {
        ortho.anisotropy = Math.min(this.hiEnd ? 16 : 8, this.renderer.capabilities.getMaxAnisotropy());
        orthoTex = ortho;
        lt.textures.push(ortho);
        this.photos.add(ortho); ortho.addEventListener('dispose', () => this.photos.delete(ortho));
      }
      const orthoMix: Record<string, number> = { Ground: 0.92, Road: 0, Sidewalk: 0, Park: 0.8, Water: 0, Sand: 0 };   // agua y arena: color propio; la ortofoto solo aporta detalle (en su sombreado)
      let roadF: THREE.DataTexture | null = null, slopeT: THREE.DataTexture | null = null;
      const meshes: THREE.Mesh[] = [];
      gltf.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
      this.slices.begin();
      if (this.cutOn && this.allDecks) {                // las alturas igualadas de los puentes de doble calzada y los arreglos de deckfix.ts
        const lev = new Map(this.allDecks.filter((d) => d.o0).map((d) => [deckKey(d), d]));
        col.decks = ((col.decks ?? []) as DeckLine[]).map((d) => lev.get(deckKey(d)) ?? d);
      }
      const walks = this.cutOn && this.allDecks ? walkShifts((col.decks ?? []) as DeckLine[], this.allDecks, heightAt) : [];   // pasarelas montadas sobre el carril de un puente
      const clear = clearIn(info.tx, info.tz, statues);
      for (const m of meshes) if (m.name === 'Park') dropPieces(m.geometry, m.scale, m.position, soilIn(info.tx, info.tz)); else if (m.name === 'Landmark') dropPieces(m.geometry, m.scale, m.position, clear, 12);
      if (clear.length) col.obstacles = ((col.obstacles ?? []) as BuildingCollider[]).filter((o) => o.id >= 0 || !clear.some(([x, z]) => Math.hypot(o.p.reduce((s, q) => s + q[0], 0) / o.p.length - x, o.p.reduce((s, q) => s + q[1], 0) / o.p.length - z) < 1.5));
      plantExplanada(col as PlazaTile, info.tx * TILE, info.tz * TILE, TILE);
      const pz = monumentsIn(info.tx, info.tz).findIndex((m, i) => m.plaza && statues[i]), square = pz >= 0 ? plazaLevels() : null;      // la plaza de los Luceros: el suelo se levanta y lo que traía la zona dentro se quita
      if (square) {
        const { x, z, plaza } = monumentsIn(info.tx, info.tz)[pz], inside: Record<string, number> = { Landmark: 30, Detail: 28, Sidewalk: plaza!, Park: 29.4 };
        setMound(square.mound); clearPlaza(col as PlazaTile);
        for (const m of meshes) if (inside[m.name]) { dropInside(m.geometry, m.scale, m.position, x, z, inside[m.name]); await this.yieldIfLong(); }
      }
      const hall = monumentsIn(info.tx, info.tz).some((m) => m.hall);                                                          // el Ayuntamiento: fuera el que traía la zona
      if (hall) { clearHall(col as PlazaTile); for (const m of meshes) { dropHall(m.name, m.geometry, m.scale, m.position); await this.yieldIfLong(); } }
      const wx = info.tx * TILE, wz = info.tz * TILE, cutter = new DeckCutter(this.cutOn ? this.allDecks ?? ((col.decks ?? []) as DeckLine[]) : [], heightAt, wx - 30, wz - 30, wx + TILE + 30, wz + TILE + 30);
      for (const m of meshes) {                        // la calle que atravesaba los puentes y tapaba las rampas de los túneles
        const lo = CUT_FROM[m.name];
        if (m.name === 'Deck' || m.name === 'Struct') await moveWalks(m.geometry, m.scale, m.position, walks, this.allDecks ?? [], heightAt, () => this.yieldIfLong());
        if (m.name === 'Deck' || m.name === 'Struct') await shiftDecks(m.geometry, m.scale, m.position, (col.decks ?? []) as DeckLine[], heightAt, () => this.yieldIfLong());
        if (m.name === 'Struct' && cutter.count) await new DeckCutter(this.allDecks?.filter((d) => d.o0) ?? [], heightAt, wx - 30, wz - 30, wx + TILE + 30, wz + TILE + 30, 0.3).cut(m.geometry, m.scale, m.position, -0.2, () => this.yieldIfLong(), 1.2);   // el pretil del otro sentido, en medio del carril
        if (m.name === 'Marks') await cutter.settle(m.geometry, m.scale, m.position, heightAt, () => this.yieldIfLong());
        if (lo !== undefined && cutter.count) await cutter.cut(m.geometry, m.scale, m.position, lo, () => this.yieldIfLong(), undefined, FRONT[m.name]);
        if (m.name === 'Marks' && cutter.count) await cutter.cut(m.geometry, m.scale, m.position, -0.35, () => this.yieldIfLong(), -0.03);   // y las de la calle que pasa a ras por debajo
      }
      let kerbs: Float32Array | null = null, ramps: Ramp[] = [];
      const extra: Extra[] = [], curb = this.walkOn ? meshes.find((m) => m.name === 'Curb') : undefined;
      if (curb) {                                                                                                         // bordillo, rebajes de los pasos de cebra y alcorques (?walk=0: aceras de antes; ?obra=0: sin rebajes ni alcorques)
        const x0 = info.tx * TILE, z0 = info.tz * TILE, pause = () => this.yieldIfLong();
        curb.updateMatrix();
        kerbs = await kerbSegments(curb.geometry, curb.scale, curb.position, x0, z0, pause, TILE);
        roadF = await roadTexture((col.roads ?? []) as RoadRec[], info.tx, info.tz, pause); lt.textures.push(roadF);
        if (kerbs && this.worksOn) {
          const sheet = (names: string[]) => meshes.filter((m) => names.includes(m.name)).map((m) => ({ geo: m.geometry, scale: m.scale, position: m.position }));
          ramps = await planRamps((col.cross ?? []) as number[][], kerbs, sheet(['Sidewalk']), x0, z0, pause);
          kerbs = lowerKerb(kerbs, ramps);
          await pause();
          extra.push(rampFaces(ramps, kerbs), await pitFaces((col.trees ?? []) as TreeRec[], roadF.image.data as Uint8Array, ramps, sheet(['Sidewalk', 'Mosaic', 'Paseo']), x0, z0, pause));
        }
      }
      const fronts = await this.layShops(meshes, col.drive as DriveMask | null, key, [...((col.roads ?? []) as RoadRec[]).map((r): Lane => [r[3] / 2 + 4, r[4]]), ...((col.streets ?? []) as [string, number[][]][]).map((r): Lane => [6, r[1]])]);                                   // plantas bajas: qué hay en cada tramo de fachada
      if (hall && fronts && this.balconiesOn) { const r = hallRails(); fronts.balconies.at.push(...r.at); fronts.balconies.look.push(...r.look); }
      const hang = (name: string, geo: THREE.BufferGeometry, mat: THREE.Material) => {                                 // lo que cuelga de los locales: toldos y la luz que sale a la acera
        const h = new THREE.Mesh(geo, mat);
        h.name = name; h.position.set(wx, 0, wz); h.receiveShadow = h.castShadow = name === 'Awning';
        geo.computeBoundingSphere(); const bs = geo.boundingSphere!;
        gltf.scene.add(h); (lt.chunks ??= []).push({ mesh: h, cx: bs.center.x + wx, cz: bs.center.z + wz, r: bs.radius, detail: false });
      };
      if (fronts?.awnings.length) hang('Awning', awningGeometry(fronts.awnings, wx, wz), this.awningMat ??= makeAwningMaterial(this.walls.u.uNight));
      if (fronts?.glows.length) { this.glowMat ??= makeShopGlowMaterial(); this.applyShopGlow(); hang('ShopGlow', glowGeometry(fronts.glows, heightAt, wx, wz), this.glowMat); }
      if (fronts?.balconies.at.length) {                                                                              // balcones: por trozos, la obra y la barandilla
        const M = this.balconyMats ??= balconyMaterials(this.walls.u.uBal);
        for (const c of balconyChunks(fronts.balconies, wx, wz, TILE)) for (const [name, geo, mat] of [['Balcony', c.work, M.work], ['BalconyRail', c.rail, M.rail]] as const) {
          if (!geo) continue;
          const b = new THREE.Mesh(geo, mat);
          b.name = name; b.position.set(wx, 0, wz); b.receiveShadow = true; b.updateMatrix(); b.matrixAutoUpdate = false;
          if (mat === M.rail) b.renderOrder = -1;                                                                       // antes que cristales, humo y demás transparentes, que casi siempre están más cerca
          gltf.scene.add(b); (lt.chunks ??= []).push({ mesh: b, cx: c.sphere.center.x + wx, cz: c.sphere.center.z + wz, r: c.sphere.radius, detail: false, hung: !c.always });
        }
      }
      const ahead = !this.drawing;                     // la primera, tapada por la carga: cada material se va compilando mientras se prepara el resto
      for (const m of meshes) {                        // la tesela se procesa por mallas y troceada en el tiempo: ningún tramo bloquea el hilo más de unos milisegundos
        const n = m.name;
        if (n === 'Detail') lt.detail = m;
        if (this.stoneOn && (n === 'Landmark' || n === 'Castle' || n === 'Struct') && m.parent) {                     // la piedra, el ladrillo y el revoco de los monumentos, y el hormigón de puentes y túneles, con su propio material (?piedra=0: color liso)
          const sg = await stoneFaces(m.geometry, m.scale, m.position, n === 'Struct' ? null : heightAt, () => this.yieldIfLong());
          if (sg) {
            const s = this.stoneMesh(sg); s.position.copy(m.position); s.quaternion.copy(m.quaternion); s.scale.copy(m.scale);
            const lights = sg.userData.glows as Glow[]; if (lights.length) { this.glowMat ??= makeShopGlowMaterial(); this.applyShopGlow(); hang('ShopGlow', glowGeometry(lights, heightAt, wx, wz), this.glowMat); }      // escaparates de los grandes almacenes
            await this.srgbToLinearColors(sg.getAttribute('color') as THREE.BufferAttribute);
            m.parent.add(s);
            await this.chunkMesh(s, lt, info.tx * TILE, info.tz * TILE);
            if (!m.geometry.index!.count) { m.removeFromParent(); m.geometry.dispose(); continue; }
          }
        }
        await this.srgbToLinearColors(m.geometry.getAttribute('color') as THREE.BufferAttribute | undefined);   // los colores del GLB están en sRGB; Three espera lineal en COLOR_0
        if (this.seamsOn && SEAM_MESHES.has(n)) await addSeams(m.geometry, m.scale, m.position, wx, wz, TILE, () => this.yieldIfLong());      // que no se vea el cielo entre dos teselas
        m.receiveShadow = n !== 'Water';
        m.castShadow = n === 'Walls' || n === 'Roofs' || n === 'Castle' || n === 'Landmark' || n === 'Struct';
        if ((orthoTex && n in orthoMix) || n === 'Road' || n === 'Sidewalk' || n === 'Water' || n === 'Sand') {
          let field: THREE.DataTexture | null = null;
          if ((n === 'Road' && this.roadOn) || (n === 'Sidewalk' && this.walkOn)) {                                   // plano de calles: rodadas, parches y tapas; en la acera, la dirección del solado (?road=0, ?walk=0: como antes)
            if (!roadF) { roadF = await roadTexture((col.roads ?? []) as RoadRec[], info.tx, info.tz, () => this.yieldIfLong()); lt.textures.push(roadF); }
            field = roadF;
          }
          let rampT: { idx: THREE.DataTexture; data: THREE.DataTexture } | null = null;
          if (n === 'Sidewalk' && field) { if (ramps.length) { rampT = rampTextures(ramps); lt.textures.push(rampT.idx, rampT.data); } else rampT = this.noRamps ??= rampTextures([]); }
          let slope: THREE.DataTexture | null = null;
          if (this.landOn && orthoTex && (n === 'Ground' || n === 'Park')) { if (!slopeT) { slopeT = slopeTexture(info.tx, info.tz); lt.textures.push(slopeT); await this.yieldIfLong(); } slope = slopeT; }
          const mat = this.makeOrthoMaterial(n, orthoMix[n] ?? 0, orthoTex, info, field, rampT, slope);
          lt.materials.push(mat);
          m.material = mat;
        } else if (n === 'Deck' && this.roadOn) {                                                                     // puentes y rampas: el mismo asfalto que la calle
          const dm = this.makeOrthoMaterial('Road', 0, null, info, this.noRoadTex ??= emptyRoadTexture());
          dm.polygonOffset = false;
          lt.materials.push(dm);
          m.material = dm;
          const sk = cutter.count ? endSkirts((col.decks ?? []) as DeckLine[], m.geometry, heightAt, wx, wz, cutter.paved) : null;
          if (sk && m.parent) { const s = new THREE.Mesh(sk, dm); s.name = 'DeckEnd'; s.position.set(wx, 0, wz); s.receiveShadow = true; m.parent.add(s); }
        } else if (n === 'Curb' && kerbs) {                                                                     // bordillo de piedra con cara superior
          const kg = await kerbGeometry(kerbs, extra, () => this.yieldIfLong());
          m.geometry.dispose(); m.geometry = kg; m.position.set(info.tx * TILE, 0, info.tz * TILE); m.scale.set(1, 1, 1);
          await cutter.cut(kg, m.scale, m.position, -0.35, () => this.yieldIfLong(), undefined, 'drop');
          m.material = this.kerbMat ??= makeKerbMaterial(this.lowU, this.wetU);
        } else if (n === 'Signs') {
          if (!signTex) { m.visible = false; continue; }
          const sm = retro(new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.55, metalness: 0, emissive: new THREE.Color(0xffffff), emissiveMap: signTex, emissiveIntensity: 0.3 }), 1);
          lt.materials.push(sm);
          m.material = sm;
          m.castShadow = false;
        } else if (n === 'Roofs' && this.roofsOn && m.geometry.index) {                                              // color real de la ortofoto y detalle de cerca (?roofs=0: color liso)
          m.updateMatrix();
          m.geometry.setAttribute('aRoof', roofAttribute(m.geometry, m.scale, m.position, this.roofLean, heightAt));
          const rm = makeRoofMaterial(orthoTex, this.dummyTex ??= new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1), info.tx, info.tz, this.lowU);
          lt.materials.push(rm);
          m.material = rm;
        } else if (n === 'Walls') {
          const bays = bayTexture(fronts!), wm = this.walls.material(bays);
          lt.textures.push(bays); lt.materials.push(wm);
          m.material = wm; m.renderOrder = WALLS_LAST;
        } else m.material = this.sharedMat(n);
        if (ahead) void this.warmUp([m], 30000);
        await this.chunkMesh(m, lt, info.tx * TILE, info.tz * TILE);
        await this.yieldIfLong();
      }
      lt.group.add(gltf.scene);
      await this.pause();                               // el trabajo de una tesela se reparte en varios fotogramas para no dar tirones
      this.addTrees(lt, [...((col.trees ?? []) as TreeRec[]), ...await this.addMonuments(lt, info, statues, meshes, col, square)], (col.streets ?? []) as [string, number[][]][]);
      this.addLamps(lt, (col.lamps ?? []) as [number, number, number, number?][]);
      const decks = (col.decks ?? []) as DeckLine[];
      this.addTunnelSigns(lt, decks); await this.addTrenchParapets(lt, decks);
      await this.pause();
      for (const t of lt.textures) { this.renderer.initTexture(t); await (((t.image as { width?: number } | null)?.width ?? 0) > 500 ? this.pause() : this.yieldIfLong()); }       // a la gráfica ya, de una en una y entre fotogramas; si no, irían todas en mitad del primero que las usa
      if (this.drawing || this.tiles.size > 0) { const fresh = this.unwarmed(lt.group); if (fresh.length) await this.warmUp(fresh); }   // lo que esta tesela estrena (arena, mosaico…) se compila antes de enseñarla; lo de la primera, en init
      // lo que no se ve, también en varios fotogramas. Las alturas de puentes y rampas van justo antes que sus calles: si no, quien llega de lejos a un puente caería debajo
      this.decks.register(key, decks, heightAt);
      const hidden = this.traffic.addTile(key, (col.roads ?? []) as RoadRec[], (col.parked ?? []) as ParkedRec[], (col.special ?? []) as SpecialRec[]);
      await this.pause();
      this.collision?.addTile(
        key,
        [...(col.buildings as BuildingCollider[]), ...((col.obstacles ?? []) as BuildingCollider[]).filter((o) => {
          if (!hidden.length || o.p.length > 6) return true;      // coche aparcado no dibujado → sin pared invisible
          let sx = 0, sz = 0;
          for (const q of o.p) { sx += q[0]; sz += q[1]; }
          sx /= o.p.length; sz /= o.p.length;
          return !hidden.some((r) => (r[0] - sx) ** 2 + (r[1] - sz) ** 2 < 2.5 * 2.5);
        })],
        (col.drive ?? null) as DriveMask | null,
        (col.walk ?? null) as string | null
      );
      await this.pause();
      const first = this.tiles.size === 0 && this.revealQueue.length === 0;                       // la primera tesela se muestra entera (se ve bajo la pantalla de carga); las demás, escalonadas
      const prio = (n: string) => (n === 'Ground' || n === 'Road' || n === 'Sidewalk' || n === 'Park' || n === 'Water' || n === 'Sand' || n === 'Lawn' || n === 'Path' ? 0 : n === 'Walls' || n === 'Roofs' || n === 'Landmark' || n === 'Stone' ? 1 : 2);
      const pend: { o: THREE.Object3D; key: string; tris: number; p: number }[] = [];
      lt.group.traverse((o) => {
        const mm = o as THREE.Mesh; if (!mm.isMesh) return;
        const g = mm.geometry, inst = (mm as THREE.InstancedMesh).isInstancedMesh ? (mm as THREE.InstancedMesh).count : (g as THREE.InstancedBufferGeometry).isInstancedBufferGeometry ? (g as THREE.InstancedBufferGeometry).instanceCount : 1;
        pend.push({ o, key, tris: ((g.index ? g.index.count : g.attributes.position.count) / 3) * inst, p: prio(mm.name) });
      });
      if (!first) { pend.sort((a, b) => a.p - b.p); for (const it of pend) { it.o.visible = false; it.o.userData.pend = true; this.revealQueue.push(it); } }
      if (this.far) lt.group.traverse((o) => { if (o.castShadow && !(o as THREE.InstancedMesh).isInstancedMesh) o.layers.enable(FAR_LAYER); });   // los árboles, por distancia, en updateLod
      this.scene.add(lt.group);
      this.tiles.set(key, lt);
      this.far?.touch();
      if (!this.shadowsOn) this.applyShadowFlags(lt.group);
      this.updateLod(this.carX, this.carZ);                       // aplica ya el nivel de detalle a la tesela recién cargada
      this.streets.set(key, (col.streets ?? []) as [string, number[][]][]);
      this.peds.addPosts(key, [...postsOf((col.obstacles ?? []) as BuildingCollider[], (col.lamps ?? []) as number[][]), ...((col.seats ?? []) as number[][]).map(([x, z]) => [x, z, 0.35])]);
      this.peds.addCrosswalks(key, (col.cross ?? []) as number[][]);
      this.peds.addSeats(key, (col.seats ?? []) as number[][]);
      if (square) this.peds.addRounds(key, [plazaRound()]);
      this.peds.addBeach(key, ((col as { beach?: number[][] }).beach ?? []) as number[][]);
      this.loadedCount = this.tiles.size;
      if (this.prof) { const ms = performance.now() - tTile; this.prof.tileMax = Math.max(this.prof.tileMax ?? 0, ms); this.prof.tiles = (this.prof.tiles ?? 0) + 1; }
    } finally {
      this.loading.delete(key);
    }
  }

  /** Reparte las plantas bajas de la tesela (fronts.ts), quita lo que el generador colgaba delante y pone cada rótulo real a la altura de su local. */
  private async layShops(meshes: THREE.Mesh[], drive: DriveMask | null, key: string, lanes: Lane[]): Promise<Fronts | null> {
    const get = (n: string) => meshes.find((m) => m.name === n), wal = get('Walls'), det = get('Detail'), sig = get('Signs'), lm = get('Landmark'), pause = () => this.yieldIfLong();
    const portals = det ? (await cleanDetail(det.geometry, det.scale, det.position, pause, this.balconiesOn)).portals : [];
    if (!wal) return null;
    const bits = drive ? Uint8Array.from(atob(drive.bits), (c) => c.charCodeAt(0)) : null;
    const street = (x: number, z: number) => {                                                                       // calzada, acera o plaza; fuera de la tesela no se sabe: se da por calle
      if (!drive || !bits) return true;
      const a = Math.floor((x - drive.x0) / drive.cell), b = Math.floor((z - drive.z0) / drive.cell), i = b * drive.nx + a;
      return a < 0 || b < 0 || a >= drive.nx || b >= drive.nz || ((bits[i >> 3] >> (7 - (i & 7))) & 1) === 1;
    };
    const signs = sig ? readSigns(sig.geometry, sig.scale, sig.position, this.shopKinds[key] ?? '') : [], lane = drive ? beyond(street, lanes, drive.x0, drive.z0, drive.nx * drive.cell, drive.nz * drive.cell) : street;
    const f = await layFronts(wal.geometry, wal.scale, wal.position, { street, lane, ground: heightAt, portals, signs, covered: lm ? await coverOf(lm.geometry, lm.scale, lm.position, pause) : undefined, balconies: this.balconiesOn }, pause);
    if (lm && this.balconiesOn) { const r = await takeRails(lm.geometry, lm.scale, lm.position, pause); f.balconies.at = f.balconies.at.concat(r.at); f.balconies.look = f.balconies.look.concat(r.look); }
    if (det) await moveStands(det.geometry, det.scale, det.position, signs, f.moves, heightAt, pause);
    if (sig) moveSigns(sig.geometry, sig.scale, sig.position, signs, f.moves);
    return f;
  }

  /** Parte una malla grande de la tesela en trozos de ~333 m (rejilla 3×3 por posición de cada triángulo) que comparten los vértices y solo cambian el índice:
   *  así el navegador puede descartar por cámara y el juego por distancia, y las sombras solo dibujan lo cercano. */
  private async chunkMesh(m: THREE.Mesh, lt: LoadedTile, x0: number, z0: number): Promise<void> {
    const g = m.geometry, idx = g.index;
    if (!idx || idx.count < 36000 || !m.parent) return;
    const NC = 3, SZ = TILE / NC, pos = g.attributes.position, ia = idx.array as Uint16Array | Uint32Array, nT = idx.count / 3;
    const cid = new Uint8Array(nT), counts = new Uint32Array(NC * NC);
    const clampC = (v: number) => (v < 0 ? 0 : v >= NC ? NC - 1 : v);
    m.updateMatrix();
    const sx = m.scale.x, sz = m.scale.z, ox = m.position.x, oz = m.position.z;                    // las posiciones del GLB están cuantizadas: el mundo = valor × escala del nodo + posición del nodo
    for (let t0 = 0; t0 < nT; t0 += 60000) {
      const t1 = Math.min(nT, t0 + 60000);
      for (let t = t0; t < t1; t++) {
        const a = ia[t * 3], b = ia[t * 3 + 1], c = ia[t * 3 + 2];
        if (a === b && b === c) { cid[t] = 255; continue; }                                         // los que ya no se dibujan (balcones, toldos y paredes tapadas) no pasan a los trozos
        const cx = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3 * sx + ox, cz = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3 * sz + oz;
        const k = clampC(Math.floor((cz - z0) / SZ)) * NC + clampC(Math.floor((cx - x0) / SZ));
        cid[t] = k; counts[k]++;
      }
      await this.yieldIfLong();
    }
    const arrs = Array.from(counts, (n) => new (ia.constructor as typeof Uint32Array)(n * 3)), fill = new Uint32Array(NC * NC);
    for (let t = 0; t < nT; t++) { const k = cid[t], o = fill[k]; if (k === 255) continue; const arr = arrs[k]; arr[o] = ia[t * 3]; arr[o + 1] = ia[t * 3 + 1]; arr[o + 2] = ia[t * 3 + 2]; fill[k] += 3; }
    const parent = m.parent;
    for (let k = 0; k < NC * NC; k++) {
      const arr = arrs[k]; if (!arr.length) continue;
      let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
      for (let i = 0; i < arr.length; i++) { const v = arr[i], x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v); if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; if (z < minZ) minZ = z; if (z > maxZ) maxZ = z; }
      const cg = new THREE.BufferGeometry();
      for (const name of Object.keys(g.attributes)) cg.setAttribute(name, g.attributes[name]);          // mismos vértices: no se duplican en memoria de GPU
      cg.setIndex(new THREE.BufferAttribute(arr, 1));
      const ctr = new THREE.Vector3((minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2), rad = Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) / 2;
      cg.boundingSphere = new THREE.Sphere(ctr, rad);
      cg.boundingBox = new THREE.Box3(new THREE.Vector3(minX, minY, minZ), new THREE.Vector3(maxX, maxY, maxZ));
      const cm = new THREE.Mesh(cg, m.material);
      cm.name = m.name; cm.castShadow = m.castShadow; cm.receiveShadow = m.receiveShadow; cm.renderOrder = m.renderOrder;
      cm.position.copy(m.position); cm.quaternion.copy(m.quaternion); cm.scale.copy(m.scale);   // misma transformación que la malla original (sin esto los trozos quedaban de 1 m)
      parent.add(cm);
      (lt.chunks ??= []).push({ mesh: cm, cx: ctr.x * sx + ox, cz: ctr.z * sz + oz, r: rad * Math.max(sx, m.scale.y, sz), detail: m.name === 'Detail' });
    }
    parent.remove(m);
    if (m === lt.detail) lt.detail = undefined;
    await this.yieldIfLong();
  }

  private readonly slices = new Slicer();
  /** Cede el hilo al navegador si llevamos más de ~5 ms seguidos trabajando (evita tirones al cargar teselas). */
  private yieldIfLong(): Promise<void> { return this.slices.rest(); }

  /** sRGB -> lineal sobre el array de colores (con tabla para bytes), en trozos con cesión de hilo. */
  private async srgbToLinearColors(ca: THREE.BufferAttribute | undefined) {
    if (!ca) return;
    const arr = ca.array as ArrayLike<number> & { [i: number]: number }, st = ca.itemSize, CH = 150000;
    if (arr instanceof Uint8Array) {
      for (let s0 = 0; s0 < arr.length; s0 += CH) { const e = Math.min(arr.length, s0 + CH); for (let i = s0; i < e; i++) if (st !== 4 || (i & 3) !== 3) arr[i] = SRGB8_TO_LINEAR8[arr[i]]; await this.yieldIfLong(); }
    } else if (arr instanceof Float32Array) {
      for (let s0 = 0; s0 < arr.length; s0 += CH) { const e = Math.min(arr.length, s0 + CH); for (let i = s0; i < e; i++) if (st !== 4 || (i & 3) !== 3) arr[i] = srgbToLinear(arr[i]); await this.yieldIfLong(); }
    } else { const c = new THREE.Color(); for (let i = 0; i < ca.count; i++) { c.setRGB(ca.getX(i), ca.getY(i), ca.getZ(i), THREE.SRGBColorSpace); ca.setXYZ(i, c.r, c.g, c.b); } }
    ca.needsUpdate = true;
  }

  private tunnelSignTex: THREE.CanvasTexture | null = null;

  /** Señal azul de «TÚNEL» (arco blanco sobre calzada con línea central y rótulo). */
  private panelMat: THREE.MeshStandardMaterial | null = null;
  /** El de las señales de túnel, común a todas. */
  private tunnelPanel(): THREE.MeshStandardMaterial { return this.panelMat ??= new THREE.MeshStandardMaterial({ map: this.tunnelSignTexture(), roughness: 0.5, metalness: 0.1, side: THREE.DoubleSide }); }

  private tunnelSignTexture(): THREE.CanvasTexture {
    if (this.tunnelSignTex) return this.tunnelSignTex;
    const cv = document.createElement('canvas');
    cv.width = 256; cv.height = 256;
    const c = cv.getContext('2d')!;
    c.fillStyle = '#ffffff'; c.beginPath(); c.roundRect(0, 0, 256, 256, 18); c.fill();
    c.fillStyle = '#0b4fa8'; c.beginPath(); c.roundRect(9, 9, 238, 238, 12); c.fill();
    c.fillStyle = '#fff'; c.beginPath(); c.moveTo(48, 168); c.lineTo(48, 100); c.arc(128, 100, 80, Math.PI, 0); c.lineTo(208, 168); c.closePath(); c.fill();   // arco del túnel
    c.fillStyle = '#16181c'; c.beginPath(); c.moveTo(74, 168); c.lineTo(74, 100); c.arc(128, 100, 54, Math.PI, 0); c.lineTo(182, 168); c.closePath(); c.fill();  // boca oscura
    c.fillStyle = '#fff'; c.beginPath(); c.moveTo(114, 168); c.lineTo(128, 120); c.lineTo(142, 168); c.closePath(); c.fill();                                  // calzada en perspectiva
    c.fillStyle = '#fff'; c.font = 'bold 50px "Arial Narrow", Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('TÚNEL', 128, 213);
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return (this.tunnelSignTex = t);
  }

  /** Señales de túnel en las bocas de las vías subterráneas de la tesela: poste con señal azul a la derecha de la calzada, 8 m antes de la boca y mirando al tráfico que llega. */
  private addTunnelSigns(lt: LoadedTile, decks: DeckLine[]) {
    const panelMat = this.tunnelPanel();
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x5b5f66, roughness: 0.6, metalness: 0.4 });
    lt.materials.push(poleMat);
    type Mouth = { mx: number; mz: number; tx: number; tz: number; rx: number; rz: number; w: number };
    const mouths: Mouth[] = [];
    for (const d of decks) {
      if (d.p.length < 3 || d.w <= 5 || Math.min(...d.p.map((q) => q[2])) > -1.5) continue;          // solo túneles de calzada (no rampas de garaje)
      for (const [i0_, i1_] of [[0, 1], [d.p.length - 1, d.p.length - 2]] as [number, number][]) {
        const [mx, mz, mo] = d.p[i0_], [nx, nz] = d.p[i1_];
        if (Math.abs(mo) > 0.6) continue;                                                               // el extremo no sale a la superficie
        let tx = nx - mx, tz = nz - mz; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;          // hacia dentro del túnel
        mouths.push({ mx, mz, tx, tz, rx: -tz, rz: tx, w: d.w });                                       // r = derecha de quien entra (x este, z sur)
      }
    }
    // las dos calzadas de una autovía comparten boca: una sola señal, en el borde exterior de la calzada de la derecha (nunca en la mediana ni sobre el asfalto)
    const used = new Array(mouths.length).fill(false);
    for (let i = 0; i < mouths.length; i++) {
      if (used[i]) continue;
      let best = mouths[i], bestR = best.mx * best.rx + best.mz * best.rz + best.w / 2;
      used[i] = true;
      for (let j = i + 1; j < mouths.length; j++) {
        const m = mouths[j];
        if (used[j] || Math.hypot(m.mx - mouths[i].mx, m.mz - mouths[i].mz) > 32 || m.tx * mouths[i].tx + m.tz * mouths[i].tz < 0.7) continue;
        used[j] = true;
        const r = m.mx * mouths[i].rx + m.mz * mouths[i].rz + m.w / 2;
        if (r > bestR) { bestR = r; best = m; }
      }
      const sx = best.mx - best.tx * 9 + best.rx * (best.w / 2 + 1.9) , sz = best.mz - best.tz * 9 + best.rz * (best.w / 2 + 1.9);
      const y = heightAt(sx, sz);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 2.6, 6), poleMat);
      pole.position.set(sx, y + 1.3, sz);
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), panelMat);
      panel.position.set(sx, y + 3.05, sz);
      panel.rotation.y = Math.atan2(-best.tx, -best.tz);                                              // la cara mira al tráfico que se acerca (contra el sentido de entrada)
      lt.group.add(pole, panel);
    }
  }

  /**
   * Pretil de hormigón de las trincheras abiertas de los túneles (de la boca, a MOUTH m de hondo, hasta donde se cubren): murete de 0,9 m a ras de calle sobre
   * cada muro, que vuela 3 cm sobre él y baja 0,6 m para tapar la franja de suelo recortada, y otro de lado a lado sobre la boca del tramo cubierto. Su colisión es decks.trenchPush.
   */
  private async addTrenchParapets(lt: LoadedTile, decks: DeckLine[]) {
    const pos: number[] = [], alpha: number[] = [];
    const quad = (a: number[], b: number[], c: number[], d: number[], hung = false) => { pos.push(...a, ...b, ...c, ...a, ...c, ...d); for (let i = 0; i < 6; i++) alpha.push(hung ? 0 : 255); };
    const H = 0.9, DOWN = 0.6, OUT = this.stoneOn ? 0.03 : 0;
    /** murete entre los puntos (x0,z0) y (x1,z1) del eje de su cara interior, grueso `t` hacia (ox, oz) */
    const wall = (x0: number, z0: number, x1: number, z1: number, ox0: number, oz0: number, ox1: number, oz1: number, t: number): void => {
      if ((x1 - x0) * oz0 - (z1 - z0) * ox0 > 0) return wall(x1, z1, x0, z0, ox1, oz1, ox0, oz0, t);                // siempre con las caras hacia fuera
      const g0 = heightAt(x0, z0), g1 = heightAt(x1, z1);
      const X0 = x0 - ox0 * OUT, Z0 = z0 - oz0 * OUT, X1 = x1 - ox1 * OUT, Z1 = z1 - oz1 * OUT;
      const i0 = [X0, g0 - DOWN, Z0], i1 = [X1, g1 - DOWN, Z1], I0 = [X0, g0 + H, Z0], I1 = [X1, g1 + H, Z1];
      const o0 = [x0 + ox0 * t, g0 - 0.2, z0 + oz0 * t], o1 = [x1 + ox1 * t, g1 - 0.2, z1 + oz1 * t];
      const O0 = [o0[0], g0 + H, o0[2]], O1 = [o1[0], g1 + H, o1[2]];
      quad(i0, i1, I1, I0, true); quad(o1, o0, O0, O1); quad(I0, I1, O1, O0);
    };
    for (const d of decks) {
      const P = d.p;
      if (d.w <= 5 || P.length < 3 || Math.min(...P.map((q) => q[2])) > -MOUTH) continue;
      const T = P.map((_, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; });
      const hw = d.w / 2;
      for (let i = 0; i < P.length - 1; i++) {
        const d0 = -P[i][2], d1 = -P[i + 1][2], dm = (d0 + d1) / 2;
        if (dm >= MOUTH && dm < OPEN_LIMIT) {
          for (const sgn of [1, -1]) {
            const n0x = -T[i][1] * sgn, n0z = T[i][0] * sgn, n1x = -T[i + 1][1] * sgn, n1z = T[i + 1][0] * sgn;
            wall(P[i][0] + n0x * hw, P[i][1] + n0z * hw, P[i + 1][0] + n1x * hw, P[i + 1][1] + n1z * hw, n0x, n0z, n1x, n1z, PARAPET_OUT);
          }
        }
        if ((d0 < OPEN_LIMIT) !== (d1 < OPEN_LIMIT) && Math.max(d0, d1) >= OPEN_LIMIT) {          // boca del tramo cubierto: murete de lado a lado, por el lado abierto
          const f = (OPEN_LIMIT - d0) / (d1 - d0), cx = P[i][0] + (P[i + 1][0] - P[i][0]) * f, cz = P[i][1] + (P[i + 1][1] - P[i][1]) * f;
          const k = d1 > d0 ? 1 : -1, cvx = T[i][0] * k, cvz = T[i][1] * k, nx = -cvz, nz = cvx, ww = hw + PARAPET_OUT;   // (cvx, cvz): hacia el tramo cubierto
          wall(cx + nx * ww, cz + nz * ww, cx - nx * ww, cz - nz * ww, cvx, cvz, cvx, cvz, 0.3);
        }
      }
    }
    if (!pos.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    if (this.stoneOn) {
      const n = pos.length / 3, c = new Uint8Array(n * 4);
      for (let i = 0; i < n; i++) c.set([0xba, 0xb6, 0xab, alpha[i]], i * 4);
      g.setAttribute('color', new THREE.BufferAttribute(c, 4, true)); g.setIndex(Array.from({ length: n }, (_, i) => i));
      const sg = (await stoneFaces(g, new THREE.Vector3(1, 1, 1), new THREE.Vector3(), null, () => this.yieldIfLong()))!;
      await this.srgbToLinearColors(sg.getAttribute('color') as THREE.BufferAttribute);
      lt.group.add(this.stoneMesh(sg));
      return;
    }
    g.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: 0xbab6ab, roughness: 0.9, side: THREE.DoubleSide });
    lt.materials.push(mat);
    const mesh = new THREE.Mesh(g, mat);
    mesh.receiveShadow = true; mesh.castShadow = true;
    lt.group.add(mesh);
  }

  /** Altura de la superficie transitable: terreno, o el tablero de un puente / la solera de un túnel si el coche va sobre él (continuidad con `ref`). */
  private groundY(x: number, z: number, ref: number, snap = false, px = NaN, pz = NaN, rel?: number): number {
    const b = heightAt(x, z);
    return this.decks.groundY(x, z, b, ref, snap, px, pz, rel ?? ref - b);
  }

  /** Altura del tablero (m sobre el terreno) para un vehículo de tráfico que va por (x,z) en la dirección (fx,fz): solo si circula POR el tablero (paralelo y dentro de su ancho), no por la calle que pasa por debajo. */
  private trafficDeckOff = (x: number, z: number, fx: number, fz: number): number => this.decks.trafficOff(x, z, fx, fz, heightAt(x, z));

  /** Altura del coche sobre el terreno en su posición (m): >0 sobre un tablero, <0 en un túnel o trinchera. */
  carRel(state: CarState): number {
    const p = toLocal(state.lat, state.lng);
    return this.carY - heightAt(p.x, p.z);
  }

  /** Pretiles y muros de puentes y trincheras: la colisión de edificios es 2D y no los conoce, así que el coche se salía del tablero y caía. Si va sobre un tablero (a su altura, con >0,6 m de desnivel sobre el terreno) lo retiene dentro del ancho útil y devuelve el golpe [0..1]. */
  deckClamp(state: CarState): number {
    const p = toLocal(state.lat, state.lng);
    const r = this.decks.clampPush(p.x, p.z, heightAt(p.x, p.z), this.carY);
    if (!r) return 0;
    const { push, nx, nz } = r;                                                      // nx, nz: normal hacia fuera del tablero
    const ll = toLatLng(p.x - nx * push, p.z - nz * push);
    state.lat = ll.lat; state.lng = ll.lng;
    const h = (state.headingDeg * Math.PI) / 180;
    const vn = state.speedMps * (Math.sin(h) * nx + -Math.cos(h) * nz);               // componente hacia el pretil
    const imp = vn > 0.3 ? Math.min(1, vn / 14) : 0;
    if (imp > 0.05) state.speedMps *= 1 - Math.min(0.8, imp * 0.9);
    return imp;
  }

  /** Pretil de las trincheras abiertas para el coche que va por la calle de arriba: no puede entrar de lado en la rampa de un túnel (ver decks.trenchPush). */
  trenchClamp(state: CarState): number {
    const p = toLocal(state.lat, state.lng);
    const r = this.decks.trenchPush(p.x, p.z, heightAt(p.x, p.z), this.carY);
    if (!r) return 0;
    const ll = toLatLng(p.x + r.dx, p.z + r.dz);
    state.lat = ll.lat; state.lng = ll.lng;
    const h = (state.headingDeg * Math.PI) / 180;
    const vn = -state.speedMps * (Math.sin(h) * r.nx + -Math.cos(h) * r.nz);         // componente contra el pretil
    const imp = vn > 0.3 ? Math.min(1, vn / 14) : 0;
    if (imp > 0.05) state.speedMps *= 1 - Math.min(0.8, imp * 0.9);
    return imp;
  }

  /** Nombre de la calle por la que va el coche (la más cercana a menos de 14 m; con histéresis para que no parpadee). */
  streetAt(x: number, z: number): string {
    const tx = Math.floor(x / 1000), tz = Math.floor(z / 1000);
    let best = this.lastStreet ? 18 : 14, name = '';
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const arr = this.streets.get(`${tx + dx}_${tz + dz}`);
      if (!arr) continue;
      for (const [nm, pts] of arr) {
        const bias = nm === this.lastStreet ? 4 : 0;           // se prefiere seguir en la misma calle
        for (let i = 0; i < pts.length - 1; i++) {
          const ax = pts[i][0], az = pts[i][1], bx = pts[i + 1][0], bz = pts[i + 1][1];
          const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez;
          const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2)) : 0;
          const d = Math.hypot(x - (ax + ex * t), z - (az + ez * t)) - bias;
          if (d < best) { best = d; name = nm; }
        }
      }
    }
    this.lastStreet = name;
    return name;
  }

  /** Programas de sombreado que ya no se tiran: Three borra el que se queda sin materiales, y al volver a una zona (o saltar desde el mapa) había que compilarlo de golpe: parones de hasta 2 s en Firefox. */
  private readonly pinned = new WeakSet<object>();
  private unloadTile(key: string) {
    const lt = this.tiles.get(key);
    if (!lt) return;
    this.scene.remove(lt.group);
    lt.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();    // libera también el buffer de matrices de instancias (árboles, farolas): geometry.dispose() no lo hace
    });
    for (const p of this.renderer.info.programs ?? []) if (!this.pinned.has(p)) { this.pinned.add(p); p.usedTimes++; }
    lt.textures.forEach((t) => t.dispose());
    lt.materials.forEach((m) => m.dispose());
    lt.geos?.forEach((g) => g.dispose());
    lt.lod?.forEach((L) => L.split?.dispose());
    this.collision?.removeTile(key);
    this.decks.unregister(key);
    this.streets.delete(key);
    this.signals.unregister(key);
    this.peds.removeCrosswalks(key); this.peds.removePosts(key);
    this.peds.removeSeats(key); this.peds.removeRounds(key);
    this.traffic.removeTile(key);
    this.tiles.delete(key);
    this.warmed.clear();                                                      // al soltar los materiales de la tesela puede irse su shader: la siguiente que lo use lo prepara otra vez
    this.loadedCount = this.tiles.size;
  }

  /** Carga las teselas alrededor del coche y descarga las lejanas. */
  private streamTiles(x: number, z: number) {
    const tx = Math.floor(x / TILE), tz = Math.floor(z / TILE);
    const key = `${tx}_${tz}`;
    if (key === this.lastTileKey) return;
    this.lastTileKey = key;
    this.wanted = tilesAround(x, z, TILE);
    this.ahead.keep(new Set(this.wanted.map(([a, b]) => `${a}_${b}`)));
    void loadTiles(this.wanted, (a, b) => this.ensureTile(a, b), () => key === this.lastTileKey && !this.gone, (a, b, err) => console.warn('[Alicante GT] tesela', a, b, err));
    for (const k of [...this.tiles.keys()]) {
      const [a, b] = k.split('_').map(Number);
      if (Math.abs(a - tx) > 2 || Math.abs(b - tz) > 2) this.unloadTile(k);
    }
  }

  /** Suelo/calzada/mar: color de vértice mezclado con la ortofoto del PNOA (mapeo plano en x,z). */
  private makeOrthoMaterial(name: string, mix: number, tex: THREE.Texture | null, info: TileInfo, field: THREE.Texture | null = null, ramps: { idx: THREE.Texture; data: THREE.Texture } | null = null, slope: THREE.Texture | null = null): THREE.MeshStandardMaterial {
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: name === 'Road' ? 0.95 : name === 'Water' ? 0.15 : name === 'Sidewalk' ? 0.9 : 0.88,
      metalness: name === 'Water' ? 0.2 : 0,
      polygonOffset: name === 'Road' || name === 'Sidewalk',
      polygonOffsetFactor: name === 'Road' ? -1 : name === 'Sidewalk' ? -2 : 0,
      polygonOffsetUnits: name === 'Road' ? -1 : name === 'Sidewalk' ? -2 : 0,
    });
    const kind = name === 'Road' ? 1 : name === 'Sidewalk' ? 2 : 0;
    const land = !!slope && !!tex && (name === 'Ground' || name === 'Park');                         // suelo con material propio de cerca (ground.ts; ?suelo=0: como antes)
    if (kind === 1) glossy(mat);
    const dummy = this.dummyTex ??= new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
    dummy.needsUpdate = true;
    mat.customProgramCacheKey = () => (land ? 'ortho-suelo' : `ortho-${name}${field ? '-calles' : ''}`);                      // sin esto Suelo, Calzada y Acera compartían programa (la misma cadena onBeforeCompile) y solo valía el código del primero
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uOrtho = { value: tex ?? dummy };
      sh.uniforms.uOB = { value: new THREE.Vector4(info.tx * TILE, info.tz * TILE, TILE, TILE) };
      sh.uniforms.uOMix = { value: tex ? mix : 0 };
      if (field) sh.uniforms.uRoadF = { value: field };
      if (land) { sh.uniforms.uSlope = { value: slope }; sh.uniforms.uPark = { value: name === 'Park' ? 1 : 0 }; Object.assign(sh.uniforms, GROUND); }
      if (ramps) { sh.uniforms.uRampI = { value: ramps.idx }; sh.uniforms.uRampD = { value: ramps.data }; }
      sh.uniforms.uWet = this.wetU;
      sh.uniforms.uLow = this.lowU;
      sh.uniforms.uSkyRefl = { value: this.skyU.uHorizon.value };
      sh.uniforms.uTime = WIND.uTime;
      sh.uniforms.uHasO = { value: tex ? 1 : 0 };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vOXZ;\nvarying vec3 vWP;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOXZ = (modelMatrix * vec4(transformed, 1.0)).xz;\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec2 vOXZ;
          varying vec3 vWP;
          uniform sampler2D uOrtho;
          uniform vec4 uOB;
          uniform float uOMix;
          uniform float uWet;
          uniform float uLow;
          uniform vec3 uSkyRefl;
          uniform float uTime;
          uniform float uHasO;
          float hs(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
            return mix(mix(hs(i), hs(i + vec2(1.0, 0.0)), f.x), mix(hs(i + vec2(0.0, 1.0)), hs(i + vec2(1.0, 1.0)), f.x), f.y); }
          // distancia a la arista más cercana de una malla de celdas (grietas del asfalto)
          float crackD(vec2 p){ vec2 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
            for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(float(x), float(y)); vec2 o = vec2(hs(i + g), hs(i + g + 19.3)); vec2 r = g + o - f; float d = dot(r, r);
              if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; }
            return sqrt(d2) - sqrt(d1); }
          ${field ? (kind === 2 ? WALK_PARS : ROAD_PARS) : ''}${land ? GROUND_PARS : ''}`)
        .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
          if (seam) normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);   // el faldón, con la luz del suelo`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec2 ouv = (vOXZ - uOB.xy) / uOB.zw;
          bool seam = max(abs(ouv.x - 0.5), abs(ouv.y - 0.5)) > 0.499965;                                 // el faldón de las uniones (seams.ts): se pinta como el suelo del que cuelga
          if (uOMix > 0.0 && ouv.x > -0.0002 && ouv.x < 1.0002 && ouv.y > -0.0002 && ouv.y < 1.0002) ${land ? GROUND_COLOR : `{
            vec3 oc = texture2D(uOrtho, ouv).rgb;
            ${name === 'Ground' ? `oc = mix(oc, oc * vec3(0.88, 0.8, 0.68), smoothstep(0.4, 0.8, dot(oc, vec3(0.299, 0.587, 0.114))));   // caliza y tierra desnuda (laderas del Benacantil y del Tossal, solares): con sol y bruma salían blanco azulado, como nieve` : ''}
            diffuseColor.rgb = mix(diffuseColor.rgb, oc, uOMix);
          }`}
          float wFoam = 0.0, sWet = 0.0;
#ifdef USE_COLOR_ALPHA
          float vtxA = vColor.a;
#else
          float vtxA = 1.0;
#endif
          ${name === 'Water' ? `{                                                                   // mar: degradado turquesa -> azul por la distancia a la playa (color de vértice; alfa = distancia, 0-60 m)
            float dS = vtxA * 60.0;
            vec3 base = vColor.rgb;
            if (uHasO > 0.5 && ouv.x > 0.0 && ouv.x < 1.0 && ouv.y > 0.0 && ouv.y < 1.0) {               // de la ortofoto solo las manchas del fondo (praderas de posidonia), no sus olas congeladas
              float ol = dot(texture2D(uOrtho, ouv).rgb, vec3(0.299, 0.587, 0.114));
              base *= mix(1.0, clamp(0.45 + ol * 2.6, 0.62, 1.2), 0.4);
            }
            float n1 = vn(vOXZ * 0.3 + vec2(uTime * 0.04, 0.0)), n2 = vn(vOXZ * 1.6 - vec2(0.0, uTime * 0.11));
            float ph = fract(dS / 7.0 + uTime * 0.12 + n1 * 0.4);                                    // rompientes que avanzan hacia la orilla
            float crest = smoothstep(0.84, 0.97, ph) * smoothstep(0.98, 0.9, ph) * (1.0 - smoothstep(3.0, 20.0, dS)) * smoothstep(0.35, 0.6, n1 + 0.2);
            float reach = 0.7 + 0.6 * sin(uTime * 0.55 + n1 * 5.0);                                   // la lengua de agua sube y baja por la orilla
            float swash = (1.0 - smoothstep(reach * 0.3, reach + 0.5, dS)) * (0.55 + 0.45 * n1);
            wFoam = clamp(crest * (0.5 + 0.8 * n2) + swash * (0.45 + 0.6 * n2), 0.0, 1.0) * step(dS, 59.0);
            diffuseColor.rgb = mix(base, vec3(0.86, 0.9, 0.9), wFoam * 0.85);
            diffuseColor.a = 1.0;
          }` : ''}
          ${name === 'Sand' ? `{                                                                    // arena: dorada con grano y ondas del viento; junto al agua, arena mojada (alfa = distancia al agua, 0-25 m)
            float dW = vtxA * 25.0;
            vec3 sand = vColor.rgb;
            if (uHasO > 0.5 && ouv.x > 0.0 && ouv.x < 1.0 && ouv.y > 0.0 && ouv.y < 1.0) {               // la ortofoto aporta pisadas y manchas, pero sin las sombrillas negras
              float ol = dot(texture2D(uOrtho, ouv).rgb, vec3(0.299, 0.587, 0.114));
              sand *= mix(1.0, clamp(ol / 0.42, 0.86, 1.1), 0.55);
            }
            float dd = length(vViewPosition), nf = 1.0 - smoothstep(25.0, 90.0, dd);
            sand *= 0.95 + 0.07 * hs(floor(vOXZ * 9.0)) * nf + 0.08 * (vn(vOXZ * 0.7) - 0.5);
            float rp = sin(dot(vOXZ, vec2(2.4, 1.1)) + vn(vOXZ * 0.4) * 6.0);
            sand *= 1.0 + 0.045 * rp * nf;
            float edge = 2.2 + 1.4 * sin(uTime * 0.55 + vn(vOXZ * 0.3 + vec2(uTime * 0.04, 0.0)) * 5.0 - 1.2);   // el agua acaba de retirarse: la franja mojada sigue al oleaje
            sWet = 1.0 - smoothstep(edge, edge + 2.5, dW);
            sand = mix(sand, sand * vec3(0.58, 0.55, 0.52), sWet);
            diffuseColor.rgb = sand;
            diffuseColor.a = 1.0;
          }` : ''}
          ${name === 'Ground' && !land ? `{                                                         // arena de playa: la ortofoto la deja casi gris; terreno bajo, claro y poco saturado -> arena dorada (con el suelo nuevo no hace falta: las playas son la malla Sand, y esto pintaba de arena los muelles)
            vec3 sc = diffuseColor.rgb;
            float lum = dot(sc, vec3(0.299, 0.587, 0.114)), sat = max(sc.r, max(sc.g, sc.b)) - min(sc.r, min(sc.g, sc.b));
            float sandK = smoothstep(0.30, 0.42, lum) * (1.0 - smoothstep(0.10, 0.20, sat)) * (1.0 - smoothstep(1.6, 2.6, vWP.y));
            vec3 sand = vec3(0.76, 0.52, 0.24) * (0.8 + 0.4 * lum) * (0.96 + 0.08 * vn(vOXZ * 0.6));
            diffuseColor.rgb = mix(diffuseColor.rgb, sand, sandK * 0.8);
          }` : ''}
          ${(name === 'Ground' || name === 'Park') && !land ? `{                                                  // laderas y acantilados: roca anaranjada (el Benacantil es caliza ocre) en vez de la ortofoto estirada
            vec3 gn = seam ? vec3(0.0, 1.0, 0.0) : normalize(cross(dFdx(vWP), dFdy(vWP)));
            float steep = smoothstep(${name === 'Park' ? '0.88, 0.72' : '0.94, 0.74'}, abs(gn.y));
            float n1 = hs(floor(vOXZ * 0.9)), n2 = hs(floor(vOXZ * 0.23 + vec2(vWP.y * 0.5, 0.0)));
            float strat = hs(vec2(floor(vWP.y * 1.6), 7.0));
            vec3 rock = mix(vec3(0.80, 0.55, 0.33), vec3(0.60, 0.40, 0.25), n2 * 0.6 + strat * 0.4);
            rock *= 0.9 + 0.2 * n1 + 0.08 * (vn(vOXZ * 0.35 + vWP.y * 0.3) - 0.5);
            diffuseColor.rgb = mix(diffuseColor.rgb, rock, steep * 0.92);
          }` : ''}
          ${field && kind === 1 ? ROAD_COLOR : kind === 1 ? `float g1 = hs(floor(vOXZ * 6.0)); float g2 = hs(floor(vOXZ * 0.8));
          diffuseColor.rgb *= 0.9 + 0.13 * g1 + 0.07 * g2;
          float pn = vn(vOXZ / 9.0) * 0.65 + vn(vOXZ / 3.1) * 0.35;
          float pud = smoothstep(0.50, 0.60, pn);                                          // charcos: manchas de unos metros repartidas por la calzada
          diffuseColor.rgb *= mix(1.0, 0.5, uWet * (0.3 + 0.7 * pud));                     // el asfalto mojado se oscurece
          {
            float dd = length(vViewPosition);
            float nearF = 1.0 - smoothstep(14.0, 48.0, dd);
            float mp = vn(vOXZ / 23.0) * 0.6 + vn(vOXZ / 7.0) * 0.4;                          // manchas grandes: asfalto más claro/oscuro según el tramo
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.145, 0.145, 0.15) * (0.82 + 0.4 * mp), 0.6);   // asfalto gris cálido (el color de vértice era casi azul marino)
            vec2 pc = floor(vOXZ / 5.0), pf = fract(vOXZ / 5.0);                               // parches de reparación: rectángulos más oscuros y rugosos
            float inP = step(0.12, pf.x) * step(pf.x, 0.88) * step(0.2, pf.y) * step(pf.y, 0.8) * step(0.93, hs(pc));
            diffuseColor.rgb *= mix(1.0, 0.74 + 0.1 * hs(pc + 3.0), inP);
            if (nearF > 0.0 && uLow < 0.5) {
              float cr = crackD(vOXZ / 2.2); float cm = step(0.80, hs(floor(vOXZ / 2.2) + 7.0));
              diffuseColor.rgb *= 1.0 - 0.5 * (1.0 - smoothstep(0.0, 0.045, cr)) * cm * nearF;   // grietas
              diffuseColor.rgb *= 1.0 + (hs(floor(vOXZ * 38.0)) - 0.5) * 0.24 * nearF;           // grano del árido
            }
          }` : ''}
          ${field && kind === 2 ? WALK_COLOR : kind === 2 ? `{
            float dd = length(vViewPosition);
            float vr = hs(floor(vOXZ / 37.0));                                                 // el solado cambia de un tramo a otro: baldosa cuadrada, adoquín a tresbolillo o losas grandes
            vec2 sz = vr < 0.34 ? vec2(0.6, 0.6) : vr < 0.67 ? vec2(0.44, 0.22) : vec2(0.9, 0.6);
            vec2 q = vOXZ / sz; if (vr >= 0.34 && vr < 0.67) q.x += floor(q.y) * 0.5;
            vec2 f = fract(q), id = floor(q);
            float joint = min(step(f.x, 0.022 / sz.x) + step(f.y, 0.022 / sz.y), 1.0) * (1.0 - smoothstep(22.0, 70.0, dd));
            float wear = vn(vOXZ / 1.6) * 0.55 + vn(vOXZ / 0.45) * 0.45;
            diffuseColor.rgb *= (0.93 + hs(id + vr) * 0.12) * (1.0 - 0.28 * joint) * (0.9 + 0.18 * wear);
            diffuseColor.rgb *= 1.0 - 0.35 * step(0.985, hs(floor(vOXZ * 9.0))) * (1.0 - smoothstep(8.0, 25.0, dd));   // chicles y manchas
          }` : ''}
          ${name === 'Ground' && !land ? `{ float dd2 = length(vViewPosition); float nf = 1.0 - smoothstep(30.0, 110.0, dd2);
            float gd = (hs(floor(vOXZ * 6.0)) - 0.5) * 0.14 + (vn(vOXZ * 1.9) - 0.5) * 0.16 + (vn(vOXZ / 6.0) - 0.5) * 0.12;
            diffuseColor.rgb *= 1.0 + gd * mix(nf, 0.0, uLow); }` : ''}
          ${name === 'Park' && !land ? `{ float dd3 = length(vViewPosition); float nf3 = 1.0 - smoothstep(30.0, 120.0, dd3);
            float gv = vn(vOXZ * 0.7) * 0.5 + vn(vOXZ * 2.6) * 0.3 + hs(floor(vOXZ * 14.0)) * 0.2;
            diffuseColor.rgb *= mix(vec3(1.0), vec3(0.78 + 0.5 * gv, 0.84 + 0.36 * gv, 0.72 + 0.4 * gv), nf3); }` : ''}`);
      if (name === 'Water') {                                                               // oleaje: la normal se mece con varias ondas que se mueven (brillos del sol que corren por el agua)
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
            {
              vec2 p = vOXZ; float t = uTime;
              #define WV(q) (0.07 * sin(dot(q, vec2(0.23, 0.11)) + t * 1.25) + 0.05 * sin(dot(q, vec2(-0.13, 0.31)) + t * 1.6) + 0.035 * sin(dot(q, vec2(0.52, -0.37)) + t * 2.3) + 0.05 * vn(q * 0.5 + vec2(t * 0.22, t * 0.15)) + 0.025 * vn(q * 1.4 - vec2(t * 0.35, -t * 0.27)))
              float e = 0.3, h0 = WV(p), hx = WV(p + vec2(e, 0.0)), hz = WV(p + vec2(0.0, e));
              float fade = 1.0 - smoothstep(60.0, 400.0, length(vViewPosition));                      // lejos, las ondas pequeñas se funden (sin parpadeo)
              vec3 gw = vec3(-(hx - h0) / e, 0.0, -(hz - h0) / e) * 2.2 * fade * (1.0 - 0.6 * wFoam);
              normal = normalize(normal + (viewMatrix * vec4(gw, 0.0)).xyz);
            }`)
          .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
            roughnessFactor = mix(roughnessFactor, 0.85, wFoam);`);
      } else if (name === 'Sand') {
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
            roughnessFactor = mix(0.95, 0.32, sWet);                                             // la arena mojada brilla`)
          .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
            normal = normalize(mix(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), 0.8));   // la playa es casi llana: sin las facetas del relieve (salían manchas azuladas)`);
      }
      if (field && kind === 2) {
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
            roughnessFactor = clamp(mix(roughnessFactor - wkR, 0.42, uWet), 0.04, 1.0);`)
          .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
            normal = normalize(normal + (viewMatrix * vec4(wkN.x, 0.0, wkN.y, 0.0)).xyz);`);
        mirrorAlpha(sh, 'wkM');
      }
      if (land) sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>${GROUND_NORMAL}`);
      if (name === 'Ground' || name === 'Park') {                                          // tierra y césped: mojados, solo se oscurecen; la tierra pisada brilla un poco
        mirrorAlpha(sh, name === 'Ground' ? '0.2' : '0.0');
        sh.fragmentShader = sh.fragmentShader.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\ndiffuseColor.rgb *= mix(1.0, 0.72, uMirror);');
      }
      if (kind === 1) {
        mirrorAlpha(sh, 'max(0.36, pud)');
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
            ${field ? 'roughnessFactor -= 0.3 * rdGloss;' : ''}
            roughnessFactor = clamp(mix(roughnessFactor, mix(mix(0.6, 0.3, pud), 0.72, uMirror), uWet), 0.04, 1.0);   // con reflejos de verdad (wet.ts), sin brillos inventados; sin ellos, charco satinado, no espejo: el espejo reflejaba el cielo del día como una mancha blanca`)
          .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
            { float fr = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 3.0);
              vec3 refl = uSkyRefl * 2.2 + vec3(0.045, 0.028, 0.014);                                 // reflejo del cielo + resplandor anaranjado de la ciudad
              totalEmissiveRadiance += uWet * pud * (0.02 + 0.5 * fr) * refl * 0.3 * (1.0 - uMirror) * ${dayGlsl()}; }`);   // charco: reflejo tenue y azulado del cielo sobre asfalto oscuro (antes saturaba a blanco, como nieve)
      }
    };
    return mat;
  }

  /** Farolas y semáforos instanciados (los semáforos van en las aceras, orientados a lo largo de la vía). */
  private addLamps(lt: LoadedTile, lamps: [number, number, number, number?][]) {
    const poles = lamps.filter((l) => l[2] !== 1);                                                     // 2: las altas de la plaza de los Luceros, que ya están hechas (luceros.ts): aquí, solo sus tres focos
    const sigs = lamps.filter((l) => l[2] === 1);
    const metal = new THREE.MeshStandardMaterial({ color: 0x2c2f34, roughness: 0.6, metalness: 0.5 });
    const glow = new THREE.MeshStandardMaterial({ color: 0xffe2a8, emissive: 0xffd48a, emissiveIntensity: 0.6, roughness: 0.4 });
    const lensMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    lt.materials.push(metal, glow, lensMat);
    this.lampMats.push(glow);
    glow.emissiveIntensity = 0.6 + 3.4 * this.light.lamp;
    lt.lamps = new Float32Array(poles.length * 3);
    /** Las altas alumbran la calzada, no la copa de la palmera que tienen al lado. */
    const beam = (x: number, z: number, yaw: number, out: number): [number, number] => [x + Math.sin(yaw) * out, z + Math.cos(yaw) * out];
    poles.forEach(([x, z, kind, yaw = 0], i) => { const [lx, lz] = kind === 2 ? beam(x, z, yaw, 6) : [x, z]; lt.lamps!.set([lx, heightAt(lx, lz) + (kind === 2 ? 7.5 : 5.8), lz], i * 3); });
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    const up = new THREE.Vector3(0, 1, 0);
    const mk = (geo: THREE.BufferGeometry, mat: THREE.Material, n: number) => {
      const im = new THREE.InstancedMesh(geo, mat, Math.max(n, 1));
      im.count = n;                                                              // sin ninguna, no se dibuja la que sobra
      im.frustumCulled = false;
      lt.group.add(im);
      return im;
    };
    // farolas repartidas en una rejilla 2×2 (calidad 0–2, menos llamadas) o 3×3 (~333 m) por tesela: cada trozo se descarta por distancia en los niveles de calidad bajos (updateLod)
    const [ta, tb] = lt.key.split('_').map(Number);
    const lx0 = ta * TILE, lz0 = tb * TILE, LNC = this.quality <= 2 ? 2 : 3, LSZ = TILE / LNC;
    const lcl = (v: number) => (v < 0 ? 0 : v >= LNC ? LNC - 1 : v);
    const lampGroups: [number, number, number, number?][][] = Array.from({ length: LNC * LNC }, () => []);
    for (const l of poles) lampGroups[lcl(Math.floor((l[1] - lz0) / LSZ)) * LNC + lcl(Math.floor((l[0] - lx0) / LSZ))].push(l);
    const poleGeo = new THREE.CylinderGeometry(0.07, 0.1, 6, 6), headGeo = new THREE.SphereGeometry(0.28, 8, 6), poolGeo = new THREE.PlaneGeometry(15, 15).rotateX(-Math.PI / 2);
    lampGroups.forEach((g, k) => {
      if (!g.length) return;
      const tall = g.filter((l) => l[2] === 2), low = g.filter((l) => l[2] !== 2);
      const pp = mk(poleGeo, metal, low.length);
      const ph = mk(headGeo, glow, low.length + tall.length * MAST_HEADS.length);
      const pool = mk(poolGeo, this.getPoolMat(), g.length);                  // charco de luz en el suelo bajo cada farola (aditivo; solo se nota de noche y al atardecer)
      pool.renderOrder = 5;
      low.forEach(([x, z], i) => {
        const y = heightAt(x, z);
        m.compose(new THREE.Vector3(x, y + 3, z), q, one); pp.setMatrixAt(i, m);
        m.compose(new THREE.Vector3(x, y + 6.1, z), q, one); ph.setMatrixAt(i, m);
        m.compose(new THREE.Vector3(x, y + 0.09, z), q, one); pool.setMatrixAt(i, m);
      });
      tall.forEach(([x, z, , yaw = 0], i) => { const [lx, lz] = beam(x, z, yaw, 7); pool.setMatrixAt(low.length + i, m.compose(new THREE.Vector3(lx, heightAt(lx, lz) + 0.09, lz), q, new THREE.Vector3(1.4, 1, 1.4))); });
      tall.forEach(([x, z, , yaw = 0], i) => MAST_HEADS.forEach((o, j) => ph.setMatrixAt(low.length + i * MAST_HEADS.length + j, m.compose(new THREE.Vector3(x + Math.cos(yaw) * o, heightAt(x, z) + MAST - 0.015, z - Math.sin(yaw) * o), q, new THREE.Vector3(0.62, 0.16, 0.62)))));
      [pp, ph, pool].forEach((im) => { im.instanceMatrix.needsUpdate = true; });
      (lt.lampChunks ??= []).push({ ims: [pp, ph, pool], cx: lx0 + ((k % LNC) + 0.5) * LSZ, cz: lz0 + (Math.floor(k / LNC) + 0.5) * LSZ, r: LSZ * 0.72 });
    });
    // semáforo: mástil, cabezal con tres luces por las dos caras
    const sp = mk(new THREE.CylinderGeometry(0.07, 0.09, 4.2, 6), metal, sigs.length);
    const sh = mk(new THREE.BoxGeometry(0.3, 0.95, 0.26), metal, sigs.length);
    const lensGeo = new THREE.SphereGeometry(0.09, 8, 6);
    const lens = mk(lensGeo, lensMat, sigs.length * 6);                     // 3 lentes x 2 caras por semáforo; el color lo pone Signals
    const off = new THREE.Vector3();
    sigs.forEach(([x, z, , yaw = 0], i) => {
      const y = heightAt(x, z);
      const rot = new THREE.Quaternion().setFromAxisAngle(up, yaw);
      m.compose(new THREE.Vector3(x, y + 2.1, z), q, one); sp.setMatrixAt(i, m);
      m.compose(new THREE.Vector3(x, y + 4.3, z), rot, one); sh.setMatrixAt(i, m);
      for (let k = 0; k < 3; k++) for (let f = 0; f < 2; f++) {
        off.set(0, 0.28 - k * 0.28, (f === 0 ? 1 : -1) * 0.14).applyQuaternion(rot);
        m.compose(new THREE.Vector3(x + off.x, y + 4.3 + off.y, z + off.z), q, one);
        lens.setMatrixAt(i * 6 + f * 3 + k, m);
      }
    });
    [sp, sh, lens].forEach((im) => { im.instanceMatrix.needsUpdate = true; });
    this.cullInstances(lt.group);
    this.signals.register(lt.key, sigs.map(([x, z, , yaw = 0]) => [x, z, yaw] as [number, number, number]));
    this.signals.attachLens(lt.key, lens);
  }

  /** Árboles y palmeras instanciados (posiciones reales de OSM + arbolado de calle). */
  private readonly trees = new URLSearchParams(window.location.search).get('arboles') !== '0' ? new Trees() : null;
  private leafMat: THREE.MeshStandardMaterial | null = null;

  private treeGeos = new Map<TreeSpecies, { trunk: THREE.BufferGeometry; crown: THREE.BufferGeometry; trunkLo: THREE.BufferGeometry; crownLo: THREE.BufferGeometry }>();
  /** Geometrías (cerca y lejos) del tronco y la copa de cada especie: se crean una vez y se comparten entre teselas. */
  private treeGeo(sp: TreeSpecies) {
    if (this.trees) return this.trees.geo(sp);
    let g = this.treeGeos.get(sp);
    if (!g) {
      const d = SPECIES[sp];
      g = { trunk: createTrunkGeometry(d), crown: createFoliageGeometry(false, d.crown), trunkLo: createTrunkGeometry(d, true), crownLo: createFoliageGeometry(true, d.crown) };
      this.treeGeos.set(sp, g);
    }
    return g;
  }
  private leafMaterial(): THREE.MeshStandardMaterial { return this.trees?.leafMat ?? (this.leafMat ??= createFoliageMaterial()); }
  private treeDef(sp: TreeSpecies) { return this.trees ? KINDS[sp] : SPECIES[sp]; }

  /** Reparte los árboles de la tesela en una rejilla 3×3 (~333 m) y crea mallas instanciadas por trozo: así se descartan por cámara y por distancia y cada trozo elige su nivel de detalle. */
  private addTrees(lt: LoadedTile, trees: TreeRec[], streets: [string, number[][]][]) {
    const wild = trees.filter((t) => t[2] === 1 && (!t[3] || t[3] === DATE) && t[5] === undefined), kinds = palmKinds(wild, streets), known = new Map(wild.map((t, i): [TreeRec, TreeRec] => {      // palmeras de los datos: cuál es cada una y cuánto mide (palmkinds.ts)
      const { kind, h } = kinds[i]; return [t, [t[0], t[1], 1, PALMS.find((p) => p[1] === kind)![0], t[4], h]];
    }));
    const [a, b] = lt.key.split('_').map(Number);
    const x0 = a * TILE, z0 = b * TILE, NC = 3, SZ = TILE / NC;
    const groups: TreeRec[][] = Array.from({ length: NC * NC }, () => []);
    const cl = (v: number) => (v < 0 ? 0 : v >= NC ? NC - 1 : v);
    for (const t of trees) groups[cl(Math.floor((t[1] - z0) / SZ)) * NC + cl(Math.floor((t[0] - x0) / SZ))].push(known.get(t) ?? t);
    groups.forEach((g, k) => { if (g.length) this.addTreesGroup(lt, g, x0 + ((k % NC) + 0.5) * SZ, z0 + (Math.floor(k / NC) + 0.5) * SZ, SZ * 0.72); });
    for (const L of lt.lod ?? []) if (L.ims[0].count && !L.ims[0].userData.whole) {
      L.split = new TreeSplit(lt.group, L.ims, L.hi, L.lo);
      if (L.leafy) L.split.full[1].userData.cs = true;                         // hojas de las palmeras: dan sombra las cercanas (antes, solo el tronco)
    }
    this.cullInstances(lt.group);
  }

  /** Monumentos modelados aparte (monuments.ts), apoyados en la malla del suelo de verdad, que en los parterres queda por debajo de la altura del terreno. Devuelve sus palmeras. */
  private async addMonuments(lt: LoadedTile, info: { tx: number; tz: number }, statues: (GLTF | null)[], meshes: THREE.Mesh[], col: { obstacles?: BuildingCollider[] }, square: Levels | null): Promise<TreeRec[]> {
    const list = monumentsIn(info.tx, info.tz), palms: TreeRec[] = [], x0 = info.tx * TILE, z0 = info.tz * TILE;
    if (!list.length) return palms;
    const floor = meshes.filter((m) => m.name === 'Ground' || m.name === 'Sidewalk').map((m) => ({ geo: m.geometry, scale: m.scale, position: m.position }));
    for (const [i, m] of list.entries()) {
      if (m.plaza) { if (square && statues[i]) await this.addPlaza(lt, m, statues[i]!, square, palms); continue; }
      if (m.hall) { await this.addHall(lt, m, statues[i]); continue; }
      const low = m.palms ?? [], near = [...low, ...(m.kentias ?? [])].map(([r, b]) => around(m, r, b)), leaves = leafSpots(m), soil = m.bowl ? bedSpots().map(([x, z]) => [m.x + x, m.z + z]) : [];
      const pts = Float32Array.from([[m.x, m.z], ...near, ...soil].flat().concat([...leaves]), (v, k) => v - (k & 1 ? z0 : x0));
      const y = await heightsOn(floor, pts, x0, z0, () => this.yieldIfLong()), at = (k: number, x: number, z: number) => (Number.isFinite(y[k]) ? y[k] : heightAt(x, z));
      near.forEach(([x, z], k) => palms.push(k < low.length ? [x, z, 1, LOW_PALM, at(k + 1, x, z), low[k][2], low[k][3]] : [x, z, 1, KENTIA, at(k + 1, x, z), k * 2.4, m.kentias![k - low.length][2]]));
      const mesh = statues[i]?.scene.getObjectByProperty('isMesh', true) as THREE.Mesh | undefined;
      if (mesh) {
        const mat = mesh.material as THREE.MeshStandardMaterial, g = new THREE.Group(), base = at(0, m.x, m.z);
        if (mat.map) { mat.map.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy()); lt.textures.push(mat.map); }
        lt.materials.push(mat); mesh.name = 'Monument'; mesh.castShadow = mesh.receiveShadow = true;
        g.position.set(m.x, base + (m.lift ?? 0), m.z); g.rotation.y = headingOf(m); g.add(statues[i]!.scene); lt.group.add(g);
        (lt.chunks ??= []).push({ mesh, cx: m.x, cz: m.z, r: m.height, detail: false, reach: m.reach });
        (col.obstacles ??= []).push({ id: 0, h: m.height, p: footprint(m) });
        if (m.bowl) {
          col.obstacles.push({ id: 0, h: BOWL_WALL, p: footprint(m, true) });
          const bed = await this.addFountain(lt, m, g, mat, soil.map(([x, z], k) => at(1 + near.length + k, x, z)), palms);
          for (let k = 0; k < leaves.length / 2; k++) y[1 + near.length + soil.length + k] = bed(leaves[k * 2] - m.x, leaves[k * 2 + 1] - m.z);
        }
      }
      if (leaves.length) {
        const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }), h = new THREE.Mesh(fallenLeaves(m, leaves, y.subarray(1 + near.length + soil.length)), mat);
        h.name = 'Leaves'; h.position.set(m.x, 0, m.z); h.receiveShadow = true; lt.materials.push(mat); lt.group.add(h);
        (lt.chunks ??= []).push({ mesh: h, cx: m.x, cz: m.z, r: m.leaves![1], detail: true, reach: 60 });
      }
    }
    return palms;
  }

  /** Las agujas del reloj de la torre, que marcan la hora del juego. */
  private hands: { hour: THREE.Mesh; minute: THREE.Mesh } | null = null;
  private setHands() { const h = this.hands, t = this.clock.hour; if (h) { h.hour.rotation.z = -(t / 12) * Math.PI * 2; h.minute.rotation.z = -(t % 1) * Math.PI * 2; } }
  /** El Ayuntamiento (ayuntamiento.ts): la obra de piedra, la cúpula, el hierro y, si ha llegado el fichero, lo tallado. */
  private async addHall(lt: LoadedTile, m: Monument, carved: GLTF | null): Promise<void> {
    const rest = () => this.yieldIfLong(), g = new THREE.Group(), add = (mesh: THREE.Mesh, name: string, x: number, r: number, reach: number) => {
      const [cx, cz] = around(m, x, 12); mesh.name = name; mesh.castShadow = mesh.receiveShadow = true; g.add(mesh); (lt.chunks ??= []).push({ mesh, cx, cz, r, detail: false, reach });
    };
    g.position.set(HALL.x, HALL.y, HALL.z); g.rotation.y = HALL.turn;
    const stone = await hallWorks(rest); if (!this.stoneOn) stone.computeVertexNormals(); await rest();
    add(this.stoneOn ? this.stoneMesh(stone) : new THREE.Mesh(stone, this.sharedMat('Landmark')), 'Stone', 16, 45, 1e4); await rest();
    const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }), glazed = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, side: THREE.DoubleSide });
    add(new THREE.Mesh(hallDome(), glazed), 'Dome', 0, 14, 1e4); await rest(); add(new THREE.Mesh(hallIron(), paint), 'Iron', 16, 42, 450); await rest();
    lt.materials.push(paint, glazed);
    const [hour, minute] = clockHands().map((h) => { const mesh = new THREE.Mesh(h, paint); add(mesh, 'Hand', 16, 42, 450); mesh.position.set(...CLOCK); mesh.castShadow = false; return mesh; }); this.hands = { hour, minute }; this.setHands();
    const all = carved?.scene.getObjectByProperty('isMesh', true) as THREE.Mesh | undefined;
    if (all) {
      const mat = all.material as THREE.MeshStandardMaterial, set = new Carvings(all), puts = hallCarvings();
      if (mat.map) { mat.map.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy()); lt.textures.push(mat.map); }
      for (const [name, reach] of [['wood', 1600], ['low', 500], ['noble', 800], ['high', 800], ['bell', 800]] as const) { const own = mat.clone(); own.color = HALL_LIGHT[name]; lt.materials.push(own); add(new THREE.Mesh(set.place(puts[name]), own), 'Carved', 0, 30, reach); await rest(); }
      all.geometry.dispose(); mat.dispose();
    }
    lt.group.add(g);
  }

  /** La plaza de los Luceros entera (luceros.ts): la fuente de Levante, su agua, el paseo, el césped, las escaleras y lo que hay plantado. */
  private async addPlaza(lt: LoadedTile, m: Monument, statue: GLTF, L: Levels, plants: TreeRec[]): Promise<void> {
    const rest = () => this.yieldIfLong(), one = new THREE.Vector3(1, 1, 1), turn = headingOf(m), g = new THREE.Group(), site = new THREE.Group();
    const add = (to: THREE.Group, mesh: THREE.Mesh, name: string, r: number, reach: number, cast: boolean, detail = false) => {
      mesh.name = name; mesh.receiveShadow = true; mesh.castShadow = cast; to.add(mesh); (lt.chunks ??= []).push({ mesh, cx: m.x, cz: m.z, r, detail, reach });
    };
    g.position.set(m.x, L.water, m.z); site.position.set(m.x, 0, m.z); g.rotation.y = site.rotation.y = turn;
    const mesh = statue.scene.getObjectByProperty('isMesh', true) as THREE.Mesh, mat = mesh.material as THREE.MeshStandardMaterial;
    mesh.geometry = spread(mesh.geometry, mesh.userData.span as number); await rest();
    if (mat.map) { mat.map.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy()); lt.textures.push(mat.map); }
    const parent = mesh.parent!; add(g, mesh, 'Monument', m.height, m.reach, true); if (parent !== g) { parent.add(mesh); g.add(statue.scene); }
    const [grass, sand] = await plazaTextures(await Promise.race([groundSheet, new Promise<null>((r) => setTimeout(r, 4000, null))]), rest); lt.textures.push(grass, sand);
    const lawn = new THREE.MeshStandardMaterial({ map: grass, roughness: 0.96 }), path = new THREE.MeshStandardMaterial({ map: sand, roughness: 0.96 });
    const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }), still = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.4 });
    mat.color = WHITE.stone; still.color = WHITE.pool;
    add(site, new THREE.Mesh(plazaLawn(L), lawn), 'Lawn', 30, 1e4, false); await rest();
    add(site, new THREE.Mesh(plazaSand(L), path), 'Path', 24, 1e4, false); await rest();
    const stone = plazaStone(L); await rest();
    const cut = this.stoneOn ? await stoneFaces(stone, one, new THREE.Vector3(), L.ground, rest) : null, faces = cut ?? stone;
    if (!cut) faces.computeVertexNormals();
    await this.srgbToLinearColors(faces.getAttribute('color') as THREE.BufferAttribute);
    add(site, cut ? this.stoneMesh(cut) : new THREE.Mesh(faces, this.sharedMat('Landmark')), 'Stone', 30, 1e4, true); await rest();
    add(site, new THREE.Mesh(plazaProps(L), paint), 'Props', 28, 160, true, true); await rest();
    add(site, new THREE.Mesh(plazaMasts(L), paint), 'Masts', 29, 600, true); await rest();
    add(site, new THREE.Mesh(plazaFlowers(L), paint), 'Flowers', 29, 120, false, true); await rest();
    add(g, new THREE.Mesh(poolGeometry([3.9, 5.2, 6.6, 8.2, LAKE + 0.02], [0xe4efe6, 0xd3e8df, 0xc3e0d6, 0xbadbd1, 0xa9cbc0], 64), still), 'Pool', LAKE, m.reach, false);
    const water = createWater(plazaWater()); add(g, water, 'Fountain', LAKE, m.reach, false); water.receiveShadow = false; await rest();
    lt.materials.push(mat, lawn, path, paint, still, water.material as THREE.Material);
    lt.group.add(g, site);
    const p = plazaPlants(L);
    for (const [x, z, y, tall] of p.dates) plants.push([x, z, 1, DATE, y, tall]);
    for (const [x, z, y, size] of p.trees) plants.push([x, z, GIVEN, 0, y, size]);
    for (const [x, z, y, spin, size] of p.cycads) plants.push([x, z, 1, CYCAD, y, spin, size]);
    if (this.trees) for (const [x, z, y, spin, size, tall, kind, long] of p.bushes) plants.push([x, z, 1, [HEDGE, CLIPPED, CONE][kind], y, spin, size, tall, long]);
    if (this.trees) for (const make of [hedgeGeometry, () => this.topiary()]) { make(); await rest(); }
  }

  /** El agua y el parterre de la fuente de la Aguadora (fountain.ts). `g`: el grupo del monumento, con el origen en la superficie del agua, y `stone` su material; `floor`: altura del suelo en bedSpots(). Devuelve la altura de la tierra en cada sitio. */
  private async addFountain(lt: LoadedTile, m: Monument, g: THREE.Group, stone: THREE.MeshStandardMaterial, floor: number[], plants: TreeRec[]): Promise<(dx: number, dz: number) => number> {
    const h = bedHeight(floor, g.position.y), at = (dx: number, dz: number) => h(Math.hypot(dx, dz), Math.atan2(dx, dz)), keep = (mesh: THREE.Mesh, name: string, r: number, reach: number, detail = false) => {
      mesh.name = name; (lt.chunks ??= []).push({ mesh, cx: m.x, cz: m.z, r, detail, reach }); return mesh;
    };
    const soil = soilTexture(); lt.textures.push(soil); await this.yieldIfLong();
    const earth = new THREE.MeshStandardMaterial({ map: soil, roughness: 0.96 }), wood = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }), still = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.4 });
    const water = createWater(), pool = new THREE.Mesh(poolGeometry(), still), bed = new THREE.Mesh(bedGeometry(h), earth); await this.yieldIfLong();
    const props = new THREE.Mesh(bedProps(h, heightAt(m.x + POST[0], m.z + POST[1])), wood); await this.yieldIfLong();
    lt.materials.push(earth, wood, still, water.material as THREE.Material);
    still.color = FLOOD.pool; stone.color = FLOOD.stone;
    pool.receiveShadow = bed.receiveShadow = props.receiveShadow = props.castShadow = true;
    g.add(keep(pool, 'Pool', POOL, m.reach), keep(water, 'Fountain', POOL, m.reach));
    for (const q of [keep(bed, 'Bed', PATH, 1e4), keep(props, 'Props', 14.5, 90, true)]) { q.position.set(m.x, 0, m.z); lt.group.add(q); }
    if (this.trees) hedgeGeometry();                                             // la mata, aquí y no con los árboles: así no se juntan los dos ratos
    if (this.trees) for (let q = hedgeSpots(), i = 0; i < q.length; i += 4) { const x = Math.sin(q[i + 1]) * q[i], z = Math.cos(q[i + 1]) * q[i]; plants.push([m.x + x, m.z + z, 1, HEDGE, at(x, z), q[i + 2], q[i + 3]]); }
    await this.yieldIfLong();
    return at;
  }

  /** Activa el descarte por cámara en las mallas instanciadas de la tesela: calcula la esfera que envuelve sus instancias (con margen para el viento). Así no se dibuja lo que queda detrás o fuera de pantalla; lo visible no cambia. */
  private cullInstances(root: THREE.Object3D) {
    root.traverse((o) => {
      const im = o as THREE.InstancedMesh;
      if (!im.isInstancedMesh || im.userData.bs) return;
      im.userData.bs = true;
      im.computeBoundingSphere();
      if (im.boundingSphere) im.boundingSphere.radius += 3;
      im.frustumCulled = true;
    });
  }

  /** Tamaño natural (sin escalar) de la copa de cada especie: ancho, y bajo y alto respecto a su centro. */
  private crownBox = new Map<TreeSpecies, { w: number; y0: number; y1: number }>();

  /**
   * Árboles monumentales (catálogo municipal en OSM: ficus centenarios de Gabriel Miró, Canalejas, Benalúa, olmos, grevilleas, olivos…) a su tamaño real:
   * copa con su diámetro y su altura total, tronco con el grosor medido (perímetro / π) y la copa baja y achatada de cada especie.
   */
  private addMonumental(lt: LoadedTile, list: TreeRec[], ms: MonSpecies, mk: (g: THREE.BufferGeometry, m: THREE.Material, n: number, sh?: boolean) => THREE.InstancedMesh,
    trunkMat: THREE.Material, leafMat: THREE.Material, cx: number, cz: number, r: number) {
    const def = this.treeDef(ms.sp), geo = this.treeGeo(ms.sp);
    let cb = this.crownBox.get(ms.sp);
    if (!cb) {
      geo.crown.computeBoundingBox();
      const b = geo.crown.boundingBox!;
      cb = { w: Math.max(b.max.x - b.min.x, b.max.z - b.min.z), y0: b.min.y, y1: b.max.y };
      this.crownBox.set(ms.sp, cb);
    }
    // la copa de un árbol de 20-40 m no es una copa normal ampliada (las hojas saldrían de un metro): es una cúpula de varias copas de tamaño natural
    // sobre ramas gruesas que salen del tronco, como los ficus reales; las copas pequeñas (olivos) sí van en una pieza
    const trunks: THREE.Matrix4[] = [], crowns: THREE.Matrix4[] = [], ctint: number[] = [];
    const m = new THREE.Matrix4(), up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3(), tq = new THREE.Quaternion();
    for (const [x, z, , cd = 20, h = cd * 0.6, td = cd * 0.06] of list) {
      const y = heightAt(x, z), seed = Math.abs(Math.sin(x * 3.1 + z * 7.7) * 43758.5) % 1;
      const R = cd / 2, Hc = h * ms.depth;
      const cw = Math.min(cd, Math.max(6, Math.min(13, cd * 0.42)));            // ancho de cada copa de la cúpula
      const k = cw / cb.w, ky = Math.min((Hc * 0.6) / (cb.y1 - cb.y0), k * (ms.depth < 0.5 ? 0.55 : 1.05));
      const ch = (cb.y1 - cb.y0) * ky;                                         // alto de cada copa
      const pts: [number, number, number][] = [];                              // centros de las copas (relativos al pie del árbol)
      const limbs: [number, number, number][] = [];                            // a dónde van las ramas maestras
      const yAt = (rr: number) => h - ch / 2 - (Hc - ch) * (1 - Math.sqrt(Math.max(0, 1 - (rr / R) ** 2)));   // cúpula: más baja hacia el borde
      if (cd <= cw * 1.25) pts.push([0, h - ch / 2, 0]);
      else {
        const rings = [R - cw * 0.42, (R - cw * 0.42) * 0.45];
        rings.forEach((rr, ri) => {
          if (rr < cw * 0.3) return;
          const n = Math.max(3, Math.round((2 * Math.PI * rr) / (cw * 0.62)));
          for (let j = 0; j < n; j++) {
            const a = (j / n + seed + ri * 0.17) * Math.PI * 2;
            pts.push([Math.cos(a) * rr, yAt(rr), Math.sin(a) * rr]);
            if (ri === 0) {
              const a2 = a + Math.PI / n;                                          // faldón: copas más bajas en el borde, entre las de arriba (la copa baja casi hasta el suelo)
              if (Hc > ch * 1.6) pts.push([Math.cos(a2) * (rr + cw * 0.12), Math.max(h - Hc + ch * 0.5, yAt(rr) - ch * 0.75), Math.sin(a2) * (rr + cw * 0.12)]);
              if (j % Math.max(1, Math.round(n / 5)) === 0) limbs.push([Math.cos(a) * rr * 0.62, 0, Math.sin(a) * rr * 0.62]);   // 4-6 ramas maestras casi horizontales
            }
          }
        });
        pts.push([0, h - ch / 2, 0]);
      }
      const st = Math.max(0.6, td / 2 / def.trunk.r1);
      const fork = Math.max(2.2, Math.min(h - Hc + ch * 0.2, h * 0.42));        // altura a la que el tronco se abre en ramas
      m.compose(new THREE.Vector3(x, y - 0.1, z), tq.setFromAxisAngle(up, seed * 6.28), new THREE.Vector3(st, (fork + 1) / def.trunk.h, st)); trunks.push(m.clone());
      const sk = Math.max(0.5, st * 0.42);                                     // grosor de las ramas
      for (const [px, , pz] of limbs) {
        dir.set(px, Math.max(1.2, yAt(Math.hypot(px, pz)) - ch * 0.55 - fork), pz); const L = dir.length();
        tq.setFromUnitVectors(up, dir.normalize());
        m.compose(new THREE.Vector3(x, y + fork - 0.8, z), tq, new THREE.Vector3(sk, L / def.trunk.h, sk)); trunks.push(m.clone());
      }
      if (!limbs.length && pts.length > 1) {                                   // copa mediana sin anillo: tres ramas cortas hacia arriba
        for (let j = 0; j < 3; j++) { const a = (j / 3 + seed) * Math.PI * 2; dir.set(Math.cos(a) * R * 0.4, h - ch - fork, Math.sin(a) * R * 0.4); const L = dir.length(); tq.setFromUnitVectors(up, dir.normalize()); m.compose(new THREE.Vector3(x, y + fork - 0.5, z), tq, new THREE.Vector3(sk, L / def.trunk.h, sk)); trunks.push(m.clone()); }
      }
      pts.forEach(([px, py, pz], j) => {
        tq.setFromAxisAngle(up, (seed + j * 0.37) * 6.28);
        const v = 0.92 + ((j * 0.618 + seed) % 1) * 0.16;
        m.compose(new THREE.Vector3(x + px, y + py, z + pz), tq, new THREE.Vector3(k * v, ky * v, k * v)); crowns.push(m.clone());
        ctint.push(0.9 + ((j * 0.41 + seed) % 1) * 0.2);
      });
    }
    const bt = mk(geo.trunk, trunkMat, trunks.length, true); bt.receiveShadow = !!this.trees;
    const bc = mk(geo.crown, leafMat, crowns.length, true);
    (lt.lod ??= []).push({ ims: [bt, bc], hi: [geo.trunk, geo.crown], lo: [geo.trunkLo, geo.crownLo], near: true, cx, cz, r });
    const tc = new THREE.Color();
    trunks.forEach((mt, i) => { bt.setMatrixAt(i, mt); bt.setColorAt(i, tc.setHex(def.trunk.color).multiplyScalar(0.95)); });
    crowns.forEach((mc, i) => { bc.setMatrixAt(i, mc); const t = ctint[i]; bc.setColorAt(i, tc.setRGB(ms.tint[0] * t, ms.tint[1] * t, ms.tint[2] * t)); });
    [bt, bc].forEach((im) => { im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; });
  }

  private crownUnit = new Map<TreeSpecies, Unit>();
  /** Los monumentales con los árboles nuevos (bigtrees.ts): una malla con los troncos, raíces y ramas de todos los de este trozo y las copas por especie. */
  private addBigTrees(lt: LoadedTile, mons: Map<number, TreeRec[]>, mk: (g: THREE.BufferGeometry, m: THREE.Material, n: number, sh?: boolean) => THREE.InstancedMesh,
    trunkMat: THREE.Material, leafMat: THREE.Material, cx: number, cz: number, r: number) {
    const hi = new Mesher(), lo = new Mesher(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
    for (const [code, list] of mons) {
      const k = BIG[code] ?? BIG[0], geo = this.treeGeo(k.sp);
      let u = this.crownUnit.get(k.sp); if (!u) this.crownUnit.set(k.sp, u = unitOf(geo.crown));
      const all: { x: number; y: number; z: number; p: ReturnType<typeof puffs>['list'][number] }[] = [];
      for (const [x, z, , crown = 20, h = crown * 0.6, trunk = crown * 0.06] of list) {
        const seed = Math.abs(Math.round(x * 31 + z * 17)), t = { x, y: heightAt(x, z), z, crown, h, trunk }, { list: ps, ring } = puffs(k, u, t, mulberry(seed));
        for (const far of [false, true]) wood(far ? lo : hi, k, t, ps, ring, seed, far, heightAt);
        for (const p of ps) all.push({ x, y: t.y, z, p });
      }
      const bc = mk(geo.crown, leafMat, all.length, true); (lt.lod ??= []).push({ ims: [bc], hi: [geo.crown], lo: [geo.crownLo], near: true, cx, cz, r });
      all.forEach(({ x, y, z, p }, i) => {
        bc.setMatrixAt(i, m.compose(new THREE.Vector3(x + p.c[0], y + p.c[1], z + p.c[2]), q.setFromAxisAngle(up, p.turn), new THREE.Vector3(...p.s)));
        bc.setColorAt(i, c.setRGB(k.tint[0] * p.tone, k.tint[1] * p.tone, k.tint[2] * p.tone));
      });
    }
    const wh = hi.build(false), wl = lo.build(false), bt = mk(wh, trunkMat, 1, true); (lt.geos ??= []).push(wh, wl);
    bt.receiveShadow = true; bt.setMatrixAt(0, m.identity()); bt.setColorAt(0, c.setRGB(1, 1, 1)); bt.userData.whole = true;
    (lt.lod ??= []).push({ ims: [bt], hi: [wh], lo: [wl], near: true, cx, cz, r });
  }

  private addTreesGroup(lt: LoadedTile, trees: TreeRec[], cx: number, cz: number, r: number) {
    const palms = trees.filter((t) => t[2] === 1);
    const broad = trees.filter((t) => t[2] !== 1);                                  // 2 = árbol de monte (Benacantil, Tossal): pino carrasco, alguno acebuche
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    const mk = (geo: THREE.BufferGeometry, mat: THREE.Material, n: number, shadow = false) => {
      const im = new THREE.InstancedMesh(geo, mat, Math.max(n, 1));
      im.count = n;
      im.castShadow = shadow;
      im.frustumCulled = false;
      lt.group.add(im);
      return im;
    };
    // árboles de hoja ancha: una malla de tronco y otra de copa por especie (pino carrasco, ficus, naranjo, olivo, jacaranda, plátano y el común);
    // cada tramo de calle de ~45 m tiene su especie dominante (como las alineaciones reales) y uno de cada cuatro árboles es de otra
    const trunkMat = this.trees?.barkMat ?? new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 });
    const leafMat = this.leafMaterial();
    if (!this.trees) lt.materials.push(trunkMat);
    const h01 = (x: number, z: number, k: number) => { const v = Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453; return v - Math.floor(v); };
    const W_SP: [TreeSpecies, number][] = [['comun', 0.2], ['platano', 0.14], ['ficus', 0.16], ['naranjo', 0.14], ['jacaranda', 0.12], ['olivo', 0.1], ['pino', 0.14]];
    const pickSp = (u: number): TreeSpecies => { for (const [k, w] of W_SP) { if (u < w) return k; u -= w; } return 'comun'; };
    const bySp = new Map<TreeSpecies, TreeRec[]>();
    const mons = new Map<number, TreeRec[]>();                                      // árboles monumentales del catálogo, por especie
    for (const t of broad) {
      if (t[3]) { const c = t[6] ?? 0; if (!mons.has(c)) mons.set(c, []); mons.get(c)!.push(t); continue; }
      const sp: TreeSpecies = t[2] === GIVEN ? 'comun' : t[2] === 2 ? (h01(t[0], t[1], 8) < 0.82 ? 'pino' : 'olivo')
        : h01(t[0], t[1], 1) < 0.75 ? pickSp(h01(Math.floor(t[0] / 45), Math.floor(t[1] / 45), 2)) : pickSp(h01(t[0], t[1], 3));
      if (!bySp.has(sp)) bySp.set(sp, []);
      bySp.get(sp)!.push(t);
    }
    const tc = new THREE.Color();
    if (this.trees && mons.size) this.addBigTrees(lt, mons, mk, trunkMat, leafMat, cx, cz, r);
    else for (const [code, list] of mons) this.addMonumental(lt, list, MON_SPECIES[code] ?? MON_SPECIES[0], mk, trunkMat, leafMat, cx, cz, r);
    for (const [sp, list] of bySp) {
      const def = this.treeDef(sp), geo = this.treeGeo(sp);
      const bt = mk(geo.trunk, trunkMat, list.length, true); bt.receiveShadow = !!this.trees;
      const bc = mk(geo.crown, leafMat, list.length, true);
      (lt.lod ??= []).push({ ims: [bt, bc], hi: [geo.trunk, geo.crown], lo: [geo.trunkLo, geo.crownLo], near: true, cx, cz, r });
      list.forEach(([x, z, kind, , ground, size], i) => {
        const y = kind === GIVEN ? ground! : heightAt(x, z);
        const rq = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), h01(x, z, 4) * 6.28);
        const sc = kind === GIVEN ? size! : 0.82 + h01(x, z, 5) * 0.36;
        const lean = new THREE.Vector3(def.trunk.bend * def.trunk.h * 0.25 * sc, 0, 0).applyQuaternion(rq);   // la copa va sobre la punta del tronco torcido
        m.compose(new THREE.Vector3(x, y - 0.05, z), rq, new THREE.Vector3(sc, sc, sc)); bt.setMatrixAt(i, m);
        tc.setHex(def.trunk.color).multiplyScalar(0.9 + h01(x, z, 6) * 0.2); bt.setColorAt(i, tc);
        m.compose(new THREE.Vector3(x + lean.x, y + def.crownY * sc, z + lean.z), rq, new THREE.Vector3(sc, sc, sc)); bc.setMatrixAt(i, m);
        const tone = 0.84 + h01(x, z, 7) * 0.3;
        bc.setColorAt(i, tc.setRGB(tone * def.tint[0], tone * def.tint[1], tone * def.tint[2]));
      });
      [bt, bc].forEach((im) => { im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; });
    }

    // palmeras de las calles (palmtrees.ts): datileras, canarias y washingtonias, cada una con su alto, su inclinación y su tono
    const hash = (x: number, z: number) => { const v = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453; return v - Math.floor(v); };
    const up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3(), tint = new THREE.Color();
    for (const [code, kind] of PALMS) {
      const list = palms.filter((p) => p[3] === code); if (!list.length) continue;            // sin palmeras no se crea nada: una malla vacía también hace compilar su sombreador
      const T = TRUNKS[kind], geo = this.palms.geo(kind), tI = mk(geo.trunk, this.palms.barkMat, list.length, true), cI = mk(geo.crown, this.palms.leafMat, list.length); tI.receiveShadow = true;
      (lt.lod ??= []).push({ ims: [tI, cI], hi: [geo.trunk, geo.crown], lo: [geo.trunkLo, geo.crownLo], near: true, cx, cz, r, leafy: true, reach: 0.6 });
      list.forEach(([x, z, , , ground, tall], i) => {
        const r1 = hash(x * 1.7, z * 2.3), r2 = hash(x * 3.1, z * 0.7), r3 = hash(x * 0.9, z * 4.1), H = tall!, tilt = 0.045 * r2, az = r3 * 6.28, k = 0.92 + 0.16 * r3, c = (0.90 + 0.20 * r1) * Math.min(1, 0.4 + 0.075 * H);      // las bajas son jóvenes: copa más pequeña
        const lean = new THREE.Quaternion().setFromUnitVectors(up, dir.set(Math.sin(tilt) * Math.cos(az), Math.cos(tilt), Math.sin(tilt) * Math.sin(az))), turn = lean.clone().multiply(q.setFromAxisAngle(up, r1 * 6.28));
        const foot = new THREE.Vector3(x, (ground ?? heightAt(x, z)) - 0.1, z), top = new THREE.Vector3(T.lean * k, H + 0.1, 0).applyQuaternion(turn).add(foot);
        tI.setMatrixAt(i, m.compose(foot, turn, new THREE.Vector3(k, (H + 0.1) / T.h, k))); cI.setMatrixAt(i, m.compose(top, lean.multiply(q.setFromAxisAngle(up, r2 * 6.28)), new THREE.Vector3(c, c, c)));
        const b = 0.88 + 0.24 * r2, g = 0.90 + 0.20 * r3; tI.setColorAt(i, tint.setRGB(b, b, b)); cI.setColorAt(i, tint.setRGB(g, g * (0.97 + 0.06 * r1), g * 0.97));
      });
      [tI, cI].forEach((im) => { im.instanceMatrix.needsUpdate = im.instanceColor!.needsUpdate = true; });
    }
    const low = palms.filter((p) => p[3] === LOW_PALM), mats = (this.palmMats ??= createPalmMaterials());
    if (low.length) {                                                              // las bajas de un parterre (monuments.ts), a la altura de una persona
      const near = (this.lowPalm ??= makeLowPalm()), far = (this.lowPalmFar ??= makeLowPalm(true)), tI = mk(near.trunk, mats.skirt, low.length, true), cI = mk(near.crown, mats.leaf, low.length);
      (lt.lod ??= []).push({ ims: [tI, cI], hi: [near.trunk, near.crown], lo: [far.trunk, far.crown], near: true, cx, cz, r, leafy: true });
      low.forEach(([x, z, , , ground, trunk, size], i) => {
        const r1 = hash(x * 1.7, z * 2.3), r2 = hash(x * 3.1, z * 0.7), s = size!, q = new THREE.Quaternion().setFromAxisAngle(up, r1 * 6.28).premultiply(new THREE.Quaternion().setFromUnitVectors(up, dir.set((r1 - 0.5) * 0.12, 1, (r2 - 0.5) * 0.12).normalize()));
        const top = new THREE.Vector3(x, ground! + trunk!, z);
        tI.setMatrixAt(i, m.compose(top, q, new THREE.Vector3(s, 1, s))); cI.setMatrixAt(i, m.compose(top, q, new THREE.Vector3(1, 1, 1).multiplyScalar(0.55 + 0.45 * s)));
        const g = 0.85 + r2 * 0.3; cI.setColorAt(i, tint.setRGB(g, g, g * 0.95));
      });
      tI.instanceMatrix.needsUpdate = cI.instanceMatrix.needsUpdate = cI.instanceColor!.needsUpdate = true;
    }
    for (const kind of [KENTIA, HEDGE, CYCAD, CLIPPED, CONE]) {                                        // matas de los parterres: van por su sitio exacto, giro y tamaño
      const list = palms.filter((p) => p[3] === kind);
      if (!list.length) continue;
      const seto = kind === HEDGE || kind >= CLIPPED, geo = kind >= CLIPPED ? this.topiary()[kind - CLIPPED] : seto ? hedgeGeometry() : kind === CYCAD ? (this.cycad ??= { near: makeCycad(), far: makeCycad(true) }) : (this.kentia ??= { near: makeKentia(), far: makeKentia(true) }), im = mk(geo.near, seto ? leafMat : mats.leaf, list.length, true);
      (lt.lod ??= []).push({ ims: [im], hi: [geo.near], lo: [geo.far], near: true, cx, cz, r });
      list.forEach(([x, z, , , ground, turn, size, tall, long], i) => {
        const r1 = hash(x * 1.7, z * 2.3), g = 0.85 + 0.3 * hash(x * 3.1, z * 0.7);
        im.setMatrixAt(i, m.compose(new THREE.Vector3(x, ground!, z), q.setFromAxisAngle(up, turn!), new THREE.Vector3(long ?? size!, tall ?? size! * (seto ? 0.66 + 0.26 * r1 : 0.9 + 0.2 * r1), size!)));
        im.setColorAt(i, seto ? tint.setRGB(g, g, g) : kind === CYCAD ? tint.setRGB(g * 1.12, g * 1.02, g * 0.82) : tint.setRGB(g * 0.74, g * 0.78, g * 0.72));
      });
      im.instanceMatrix.needsUpdate = im.instanceColor!.needsUpdate = true;
    }
  }

  /** Cúpula de cielo con degradado, nubes en billboard y resplandor del sol. */
  private buildSky() {
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(1800, 32, 16),
      new THREE.ShaderMaterial({
        uniforms: this.skyU,
        side: THREE.BackSide,
        depthWrite: false,
        depthTest: true,                                                                                  // se dibuja al final: solo se calculan los píxeles de cielo que no tapa nada
        fog: false,
        vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `varying vec3 vDir; uniform vec3 uZenith; uniform vec3 uMid; uniform vec3 uHorizon;
          uniform float uTime; uniform vec3 uSunDir; uniform vec3 uSunCol; uniform float uCover; uniform vec3 uCloudLit; uniform vec3 uCloudShade; uniform float uCloudQ;
          float hs(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
            return mix(mix(hs(i), hs(i + vec2(1.0, 0.0)), f.x), mix(hs(i + vec2(0.0, 1.0)), hs(i + vec2(1.0, 1.0)), f.x), f.y); }
          float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + vec2(17.0, 9.0); a *= 0.5; } return s; }
          void main(){
            vec3 dir = normalize(vDir);
            float h = clamp(dir.y, 0.0, 1.0);
            vec3 c = mix(uHorizon, uMid, smoothstep(0.0, 0.28, h)); c = mix(c, uZenith, smoothstep(0.22, 0.9, h));
            float sd = max(dot(dir, uSunDir), 0.0);
            c += uSunCol * (pow(sd, 6.0) * 0.12 + pow(sd, 48.0) * 0.28);                                           // dispersión alrededor del sol
            if (dir.y > 0.01 && uCloudQ > 0.5) {                                                                     // uCloudQ: 0 sin nubes (calidades bajas), 1 una sola capa de ruido, 2 con relieve (dos capas)
              // capa de nubes proyectada sobre un plano alto: se acumulan hacia el horizonte (perspectiva) y se mueven con el viento
              vec2 uv = dir.xz / (dir.y + 0.10) * 0.55 + vec2(uTime * 0.006, uTime * 0.0025);
              float n = fbm(uv * 1.2);
              float cl = smoothstep(1.0 - uCover, 1.0 - uCover + 0.13, n) * smoothstep(0.0, 0.10, dir.y);
              float nl = uCloudQ > 1.5 ? fbm(uv * 1.2 + uSunDir.xz * 0.16) : n - 0.06;                                // misma capa desplazada hacia el sol: da relieve (lado iluminado / sombra)
              float lit = clamp((n - nl) * 4.5 + 0.5, 0.0, 1.0);
              vec3 cc = mix(uCloudShade, uCloudLit, lit);
              cc += uSunCol * pow(sd, 10.0) * 0.55 * (1.0 - cl * 0.4);                                              // borde plateado hacia el sol
              c = mix(c, cc, cl * 0.94);
              c = mix(c, uHorizon, (1.0 - smoothstep(0.0, 0.16, dir.y)) * cl * 0.6);                                  // las nubes se pierden en la calima del horizonte
            }
            gl_FragColor = vec4(c, 1.0);
            #include <colorspace_fragment>
          }`,
      })
    );
    dome.frustumCulled = false;
    dome.renderOrder = 100000;
    this.scene.add(dome);
    this.sky = dome;

    // textura de nube: varias bolsas suaves y la base algo más gris
    const cv = document.createElement('canvas');
    cv.width = 256; cv.height = 128;
    const c = cv.getContext('2d')!;
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 16; i++) {
      const x = 44 + rnd() * 168, y = 66 + (rnd() - 0.5) * 24, r = 20 + rnd() * 30;
      const g = c.createRadialGradient(x, y, 2, x, y, r);
      g.addColorStop(0, 'rgba(255,255,255,0.95)');
      g.addColorStop(0.55, 'rgba(255,255,255,0.5)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g; c.fillRect(0, 0, 256, 128);
    }
    c.globalCompositeOperation = 'source-atop';
    const shade = c.createLinearGradient(0, 30, 0, 100);
    shade.addColorStop(0, 'rgba(255,255,255,0)'); shade.addColorStop(1, 'rgba(120,132,160,0.55)');
    c.fillStyle = shade; c.fillRect(0, 0, 256, 128);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    for (let i = 0; i < 0; i++) {                                                                  // las nubes ahora son procedurales en la cúpula (ya no se usan billboards)
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false, opacity: 0 });
      const sprite = new THREE.Sprite(mat);
      const size = 420 + rnd() * 420;
      sprite.scale.set(size, size * 0.46, 1);
      sprite.frustumCulled = false;
      this.scene.add(sprite);
      this.clouds.push({ sprite, ox: (rnd() - 0.5) * 3600, oz: (rnd() - 0.5) * 3600, alt: 260 + rnd() * 280, seed: rnd() });
    }

    // sol (o luna): resplandor aditivo
    const sc = document.createElement('canvas');
    sc.width = sc.height = 128;
    const sx = sc.getContext('2d')!;
    const sg = sx.createRadialGradient(64, 64, 2, 64, 64, 62);
    sg.addColorStop(0, 'rgba(255,255,255,1)'); sg.addColorStop(0.2, 'rgba(255,240,210,0.85)'); sg.addColorStop(0.5, 'rgba(255,200,140,0.25)'); sg.addColorStop(1, 'rgba(255,180,120,0)');
    sx.fillStyle = sg; sx.fillRect(0, 0, 128, 128);
    const sun = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
    sun.frustumCulled = false;
    this.scene.add(sun);
    this.sunSprite = sun;
  }

  /** Ruido de valor suave para decidir dónde hay nubes. */
  private cloudNoise(x: number, z: number): number {
    const h = (i: number, j: number) => { const v = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return v - Math.floor(v); };
    const xi = Math.floor(x), zi = Math.floor(z), fx = x - xi, fz = z - zi;
    const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
    const a = h(xi, zi), b = h(xi + 1, zi), c = h(xi, zi + 1), d = h(xi + 1, zi + 1);
    return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
  }

  private tickSky(px: number, pz: number, dt: number) {
    if (!this.sky) return;
    this.skyTime += dt;
    this.skyU.uTime.value = this.skyTime;
    const cam = this.camera.position;
    this.sky.position.copy(cam);
    const base = 0.95 - 0.63 * this.light.dark, R = 3600, wind = 5;
    for (const c of this.clouds) {
      const wx = ((((c.ox + wind * this.skyTime - px) % R) + R + R / 2) % R) - R / 2;
      const wz = ((((c.oz + wind * 0.3 * this.skyTime - pz) % R) + R + R / 2) % R) - R / 2;
      const x = px + wx, z = pz + wz;
      c.sprite.position.set(x, c.alt, z);
      // cobertura según la zona: hay barrios despejados y otros nubosos
      const n = this.cloudNoise(x / 2600 + 3.1, z / 2600 + 7.7);
      const cover = Math.min(Math.max((n - 0.4) / 0.25, 0), 1);
      const edge = 1 - Math.pow(Math.abs(wx) / (R / 2), 6);   // se desvanecen al envolver por los bordes
      (c.sprite.material as THREE.SpriteMaterial).opacity = base * cover * Math.max(edge, 0) * (0.6 + 0.4 * c.seed);
    }
    if (this.sunSprite) {
      const d = this.skyU.uSunDir.value;
      this.sunSprite.position.set(cam.x + d.x * 1700, cam.y + d.y * 1700, cam.z + d.z * 1700);
    }
  }

  /** Rango de la niebla lineal: con bruma por profundidad (AeroPass activo) queda neutralizada; sin ella (equipos lentos o sin postproceso) vale la de siempre. */
  private applyFogRange() {
    setRgb(this.fog.color, this.light.fog);
    if (this.composer && this.quality < 3) { this.fog.near = 1e7; this.fog.far = 2e7; }
    else { this.fog.far = this.light.fogFar; this.fog.near = this.fog.far * 0.12; }
  }

  /** Color y fuerza (lineales) con que la luz del momento se ve en algo blanco y vaporoso: el humo de las ruedas o el agua de una fuente. Coge solo algo del tono de la luz. */
  private whiteLight(out: THREE.Color, k: number): THREE.Color {
    out.copy(this.key.color).multiplyScalar(this.key.intensity * 0.75).add(this.tmpColor.copy(this.hemi.color).multiplyScalar(this.hemi.intensity)).multiplyScalar(k / Math.PI);
    const g = (out.r + out.g + out.b) / 3;
    return out.setRGB(out.r + (g - out.r) * 0.6, out.g + (g - out.g) * 0.6, out.b + (g - out.b) * 0.6);
  }

  /** Pone en la escena la luz de la hora que es. Solo cambia colores, fuerzas y uniformes: se puede hacer en cada fotograma. */
  private applyLight() {
    const d = this.light = daylight(this.clock.hour, this.rainK), su = this.skyU;
    this.keyOff = keyOffset(d);
    setRgb(this.key.color, d.key); this.key.intensity = d.keyI * LK;
    setRgb(this.hemi.color, d.hemiSky); setRgb(this.hemi.groundColor, d.hemiGround); this.hemi.intensity = d.hemiI * LK;
    setRgb(this.rim.color, d.rim); this.rim.intensity = d.rimI * LK;
    this.scene.environmentIntensity = d.env;
    setRgb(su.uZenith.value, d.zenith); setRgb(su.uMid.value, d.mid); setRgb(su.uHorizon.value, d.horizon);
    setRgb(su.uSunCol.value, d.sun); su.uSunDir.value.set(...d.dir).normalize();
    su.uCover.value = d.cover; setRgb(su.uCloudLit.value, d.lit); setRgb(su.uCloudShade.value, d.shade);
    if (this.sunSprite) {
      const m = this.sunSprite.material as THREE.SpriteMaterial;
      setRgb(m.color, d.disc); m.opacity = d.discA; this.sunSprite.visible = d.discA > 0; this.sunSprite.scale.set(d.discSize, d.discSize, 1);
    }
    this.walls.u.uNight.value = d.windows; this.wetU.value = d.wet;
    for (const m of this.lampMats) m.emissiveIntensity = 0.6 + 3.4 * d.lamp;
    if (this.poolMat) { this.poolMat.opacity = 0.6 * d.lamp; this.poolMat.visible = d.lamp > 0; }
    this.applyShopGlow();
    this.whiteLight(SPRAY.uLight.value, 0.85); SPRAY.uSunCol.value.copy(this.key.color).multiplyScalar(this.key.intensity * 0.5); floodlight(d.lamp); hallLight(d.lamp); this.setHands();
    if (d.lamp <= 0) for (const l of this.lampLights) l.intensity = 0;
    this.applyCarLights(); this.lamps?.moon(d.dark);
    if (this.mirror) setRgb(this.mirror.sky, d.horizon);
    this.applyFogRange(); this.applyFx();
    this.envOld = true;
    const m = nearestMode(this.clock.hour);
    if (m !== this.mode) { this.mode = m; this.onMode?.(m); }
  }

  private mirror: ReflectPass | null = null;
  /** Reflejos de verdad en el suelo mojado (wet.ts): solo mientras llueve y en calidad máxima. */
  private tickMirror(dt: number) {
    const p = this.mirror; if (!p) return;
    const want = this.quality === 0 ? this.rainK : 0;
    if (want > 0) p.prepare(this.renderer);
    const k = Math.min(p.ready ? want : 0, WET.uMirror.value + dt / 1.5), was = p.enabled;
    WET.uMirror.value = k; p.enabled = k > 0; p.still = !!this.photo;
    if (was && !k) p.release();
  }

  /** Avanza la hora y la lluvia. */
  private tickDay(dt: number) {
    const c = this.clock, to = this.raining ? 1 : 0;
    let moved = this.photo && !c.travelling ? false : c.step(dt);                                     // en el modo foto el reloj espera, pero se puede cambiar de ambiente
    if (this.rainK !== to) { const k = dt / 2.5; this.rainK += Math.max(-k, Math.min(k, to - this.rainK)); this.rain.visible = this.rainK > 0; moved = true; }
    if (moved) this.applyLight();
    this.tickMirror(dt);
    if (c.running && c.hour > 17 && c.hour < 18.6) this.readyLamps();                                 // con tiempo, antes de que se enciendan
    const quick = c.travelling || this.rainK !== to;
    this.envWait -= dt;                                                                               // los reflejos cuestan unos 2 ms de GPU: a saltos mientras cambia la luz, y al acabar los definitivos
    if (this.envOld && (this.envWait <= 0 || !(quick || c.running))) { this.rebuildEnv(); this.envWait = !quick ? 2 : this.quality < 2 ? 0.1 : this.quality < 4 ? 0.35 : 0.8; }
  }

  /** Cambia de ambiente pasando por las horas que hay en medio o, con `now`, de golpe (al empezar una partida). */
  setAtmosphere(mode: AtmosphereMode, now = false) {
    if (mode !== 'day') this.readyLamps();
    if (now) this.setHour(HOUR[mode]); else this.clock.go(mode);
  }

  /** Pone el reloj a una hora concreta (0–24). */
  setHour(hour: number) {
    this.clock.jump(hour); this.applyLight(); this.rebuildEnv();
    if (this.light.lamp > 0) this.readyLamps();
  }

  private prepRig() {
    this.rig.root.traverse((o) => {
      o.frustumCulled = false;
      if ((o as THREE.Mesh).isMesh) o.castShadow = ((o as THREE.Mesh).material as THREE.Material).depthWrite !== false;      // ni humo, ni halos, ni haces de luz: cada bocanada del escape dejaba un cuadrado negro en el suelo
    });
  }

  /** Cambia el modelo del coche del jugador: 'gt' (deportivo) o un turismo/SUV/pickup de calle. */
  setModel(id: string) {
    if (id === this.modelId) return;
    this.modelId = id;
    this.scene.remove(this.rig.root); this.rig.dispose();
    this.rig = id === 'gt' ? createSportsCar(this.curPaint, this.light) : id === 'heli' ? createHelicopter(this.curPaint, this.light) : createRoadCar(id as RoadModelId, this.curPaint, this.light);
    this.prepRig(); this.applyCarLights();
    this.rig.setBodyVisible(this.preset !== 'driver');
    this.scene.add(this.rig.root);
  }

  /** Lluvia sí/no: rayas alrededor de la cámara, asfalto mojado con reflejos y luz más apagada. Entra y se va en un par de segundos. */
  setRain(on: boolean) { this.raining = on; this.skids.setWet(on); }
  get isRaining() { return this.raining; }

  setPaint(p: CarPaintPreset) {
    this.curPaint = p;
    this.rig.setPaint(p);
  }

  setCameraPreset(p: CameraPreset) {
    this.preset = p;
    this.rig.setBodyVisible(p !== 'driver');
    this.camSnap = true;
  }

  snapCamera() {
    this.camSnap = true;
  }

  /** True mientras se cargan teselas. */
  isStreaming(): boolean { return this.loading.size > 0; }

  /** ¿Está ya la ciudad a menos de `reach` metros de ese punto? La salida espera a eso, que es lo que se ve desde ella; las zonas de más allá siguen llegando mientras tanto. */
  isReady(x: number, z: number, reach: number): boolean {
    return tilesAround(x, z, TILE, reach).every(([a, b]) => !this.infos.has(`${a}_${b}`) || this.tiles.has(`${a}_${b}`));
  }

  /** Nombre de la tarjeta gráfica que usa el navegador (WEBGL_debug_renderer_info) y versión de WebGL, para saber si es la integrada, la dedicada o por software. */
  gpuName(): string {
    try {
      const gl = this.renderer.getContext();
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const r = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
      return `${r} · ${(gl as WebGL2RenderingContext).getParameter(gl.VERSION)}`;
    } catch { return 'desconocida'; }
  }

  /** Móvil o tableta pequeña (pantalla táctil). */
  private isMobile(): boolean {
    return /android|iphone|ipad|mobile/i.test(navigator.userAgent) || (!!window.matchMedia?.('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 900);
  }

  /** Calidad con la que arrancar según el equipo: 0 en tarjetas dedicadas (como siempre); más baja en móviles, gráficas integradas o emulación por software. La automática sube sola si hay margen. */
  suggestQuality(): number {
    const g = this.gpuName().toLowerCase();
    if (/swiftshader|llvmpipe|software|basic render/.test(g)) return 5;
    if (this.isMobile()) return 3;
    if (/nvidia|geforce|rtx|gtx|radeon rx|radeon pro|arc a\d/.test(g)) return 0;
    if (/intel|uhd|iris|radeon\(tm\)|radeon graphics|vega|apple|mali|adreno|powervr|r9 200|610m|660m|680m|740m|760m|780m/.test(g)) return 3;
    return 0;
  }

  /** Cifras de la escena para el contador de rendimiento. */
  perfInfo() { const i = this.renderer.info; return { calls: i.render.calls, tris: i.render.triangles, geos: i.memory.geometries, tex: i.memory.textures, tiles: this.tiles.size, loading: this.loading.size, gpuMs: this.gpuMs, cpuMs: this.cpuDrawMs }; }

  // Medición del tiempo real de GPU con EXT_disjoint_timer_query_webgl2 (si el navegador la ofrece): dice si el cuello de botella es la tarjeta gráfica o la CPU.
  private shadowTick = 0;
  gpuMs = -1;
  cpuDrawMs = 0;
  private gpuExt: { ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number }; gl: WebGL2RenderingContext } | null | undefined;
  private gpuPending: WebGLQuery[] = [];
  private gpuActive: WebGLQuery | null = null;
  private gpuBegin() {
    if (this.gpuExt === undefined) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
      this.gpuExt = ext ? { ext, gl } : null;
    }
    const g = this.gpuExt;
    if (!g || this.gpuActive || this.gpuPending.length > 4) return;
    const q = g.gl.createQuery(); if (!q) return;
    g.gl.beginQuery(g.ext.TIME_ELAPSED_EXT, q); this.gpuActive = q;
  }
  private gpuEnd() {
    const g = this.gpuExt; if (!g) return;
    if (this.gpuActive) { g.gl.endQuery(g.ext.TIME_ELAPSED_EXT); this.gpuPending.push(this.gpuActive); this.gpuActive = null; }
    const q = this.gpuPending[0];
    if (q && g.gl.getQueryParameter(q, g.gl.QUERY_RESULT_AVAILABLE)) {
      const disjoint = g.gl.getParameter(g.ext.GPU_DISJOINT_EXT);
      if (!disjoint) { const ms = (g.gl.getQueryParameter(q, g.gl.QUERY_RESULT) as number) / 1e6; this.gpuMs = this.gpuMs < 0 ? ms : this.gpuMs + (ms - this.gpuMs) * 0.15; }
      g.gl.deleteQuery(q); this.gpuPending.shift();
    }
  }

  /** Punto de calzada más cercano a (x, z) a menos de maxD metros (carril derecho) y rumbo en grados a lo largo de la vía (el más próximo a `prefDeg`; en vías de sentido único, el suyo).
   *  Solo conoce las vías de las teselas ya cargadas: devuelve null si no hay ninguna cerca. */
  nearestRoad(x: number, z: number, maxD: number, prefDeg: number): { x: number; z: number; headingDeg: number } | null {
    let best: { d: number; x: number; z: number; fx: number; fz: number; w: number; ow: number } | null = null;
    for (const w of this.traffic.graph().ways) {
      for (let i = 0; i < w.pts.length - 1; i++) {
        const [ax, az] = w.pts[i], [bx, bz] = w.pts[i + 1];
        const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
        if (l2 < 1e-6) continue;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
        const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz);
        if (d <= maxD && (!best || d < best.d)) { const l = Math.sqrt(l2); best = { d, x: px, z: pz, fx: dx / l, fz: dz / l, w: w.w, ow: w.ow }; }
      }
    }
    if (!best) return null;
    let { fx, fz } = best;
    const pr = (prefDeg * Math.PI) / 180, hx = Math.sin(pr), hz = -Math.cos(pr);
    if (best.ow === 1) { /* sentido de la vía */ } else if (best.ow === 2) { fx = -fx; fz = -fz; } else if (fx * hx + fz * hz < 0) { fx = -fx; fz = -fz; }
    const off = Math.min(best.w / 4, 2.2);
    return { x: best.x - fz * off, z: best.z + fx * off, headingDeg: ((Math.atan2(fx, -fz) * 180) / Math.PI + 360) % 360 };
  }

  private beacon: THREE.Group | null = null;
  private beaconClock = 0;

  /** Baliza de la meta: columna de luz con anillo en el suelo (null = sin meta). */
  setDestination(pt: { x: number; z: number } | null) {
    if (this.beacon) {
      this.scene.remove(this.beacon);
      this.beacon.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });
      this.beacon = null;
    }
    if (!pt) return;
    const g = new THREE.Group();
    const mat = (o: number) => new THREE.MeshBasicMaterial({ color: 0xffc233, transparent: true, opacity: o, ...ADD, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const col = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 220, 24, 1, true), mat(0.34));
    col.position.y = 110; g.add(col);
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 220, 10, 1, true), mat(0.7));
    core.position.y = 110; g.add(core);
    const ring = new THREE.Mesh(new THREE.RingGeometry(6.5, 8, 40), mat(0.6));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.25; ring.name = 'ring'; g.add(ring);
    g.position.set(pt.x, heightAt(pt.x, pt.z), pt.z);
    g.renderOrder = 10;
    this.scene.add(g);
    this.beacon = g;
  }

  private prop: THREE.Group | null = null;
  /** Pasajero que saluda con el brazo o paquete que espera en la acera (null = quitarlo). */
  setMissionProp(pt: { x: number; z: number; yaw?: number } | null, kind: 'person' | 'box' = 'person') {
    if (this.prop) {
      this.scene.remove(this.prop);
      this.prop.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });
      this.prop = null;
    }
    if (!pt) return;
    const g = new THREE.Group();
    const mat = (c: number) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7 });
    if (kind === 'box') {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.55, 0.6), mat(0xb98a55)); b.position.y = 0.3; g.add(b);
      const t = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.04, 0.12), mat(0xf2d27a)); t.position.y = 0.58; g.add(t);
      const t2 = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.04, 0.63), mat(0xf2d27a)); t2.position.y = 0.58; g.add(t2);
      g.name = 'box';
    } else {
      for (const sx of [-1, 1]) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.08, 0.85, 8), mat(0x2b3550)); l.position.set(sx * 0.11, 0.43, 0); g.add(l); }
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.62, 10), mat(0xe8742c)); body.position.y = 1.15; g.add(body);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), mat(0xd9a77c)); head.position.y = 1.62; g.add(head);
      const hair = new THREE.Mesh(new THREE.SphereGeometry(0.155, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), mat(0x2a1d14)); hair.position.y = 1.64; g.add(hair);
      const lArm = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.6, 8), mat(0xe8742c)); lArm.position.set(-0.3, 1.1, 0); lArm.rotation.z = 0.15; g.add(lArm);
      const pivot = new THREE.Group(); pivot.position.set(0.28, 1.4, 0); pivot.name = 'arm';                        // brazo que saluda
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.6, 8), mat(0xe8742c)); arm.position.y = 0.3; pivot.add(arm);
      g.add(pivot);
    }
    g.rotation.y = pt.yaw ?? 0;
    g.position.set(pt.x, heightAt(pt.x, pt.z), pt.z);
    this.scene.add(g);
    this.prop = g;
  }

  private tickBeacon(dt: number) {
    if (this.prop) {
      const arm = this.prop.getObjectByName('arm');
      if (arm) arm.rotation.z = -2.5 + Math.sin(this.beaconClock * 6) * 0.35;
    }
    if (!this.beacon) return;
    this.beaconClock += dt;
    const ring = this.beacon.getObjectByName('ring');
    if (ring) { const k = 1 + 0.12 * Math.sin(this.beaconClock * 3); ring.scale.set(k, k, k); }
  }

  private resize() {
    const w = this.container.clientWidth || 1;
    const h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.composer?.setPixelRatio(this.renderer.getPixelRatio());
    this.composer?.setSize(w, h);
    if (this.grade) this.grade.uniforms.uAspect.value = w / h;
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    // cambiar el tamaño del lienzo (también el de píxel: la calidad automática lo hace tras dibujar) lo deja vacío y transparente: si el navegador lo presentara así
    // se vería el fondo CSS de cielo de la página en vez del mundo (los «fotogramas sueltos solo con cielo»). Se vuelve a dibujar en el acto.
    if (this.drawnOnce) {
      if (this.composer) this.composer.render(0);
      else this.renderer.render(this.scene, this.camera);
    }
  }
  private drawnOnce = false;

  /** Dibuja un frame: coloca el coche y la cámara según el estado. */
  /** Nivel de calidad (0 = máxima … 4 = mínima). Lo baja solo el juego si los fps son bajos (App.tsx) o el jugador con la tecla Q. */
  quality = 0;
  setQuality(q: number) {
    q = Math.max(0, Math.min(6, Math.round(q)));
    if (q === this.quality) return;
    this.quality = q;
    const pr0 = Math.min(window.devicePixelRatio || 1, this.isMobile() ? 1.5 : 2);               // en móviles de pantalla muy densa, 1,5 píxeles por píxel CSS basta
    const pr = q >= 6 ? Math.min(0.65, pr0) : q >= 5 ? Math.min(0.8, pr0) : q >= 4 ? Math.min(0.9, pr0) : pr0;   // la resolución se baja al final y en escalones suaves
    this.setMsaa(q < 2);                                                                              // 2: sin suavizado de bordes ×4 (mucho coste de píxeles en tarjetas integradas)
    this.skyU.uCloudQ.value = q >= 3 ? 0 : q >= 1 ? 1 : 2;                                           // nubes: completas / una capa / sin nubes
    this.renderer.setPixelRatio(pr);
    this.composer?.setPixelRatio(pr);
    this.resize();
    const post = q < 3;                                                                               // 3: sin bruma por profundidad ni bloom
    if (this.aero) this.aero.enabled = post;
    if (this.bloom) this.bloom.enabled = post;
    this.applyFogRange();
    this.lowU.value = q >= 3 ? 1 : 0; this.stoneU.value = q < 3 ? 2 : q < 5 ? 1 : 0; this.applyBalconies();
    if (this.aero) this.aero.uniforms.uAo.value = this.aoPref === 1 ? (q < 3 ? 1 : 0) : 0;
    const ss = q === 0 && this.hiEnd ? 4096 : 2048;                                                  // mapa de sombras: 4096 solo en calidad 0 con tarjeta dedicada
    if (this.key.shadow.mapSize.x !== ss) { this.key.shadow.mapSize.set(ss, ss); this.key.shadow.map?.dispose(); this.key.shadow.map = null; }
    this.farQuality(q);
    groundLevel(q);                                                                                  // texturas de detalle del suelo
    this.shadowsOn = q < 4;                                                                           // 4: sin sombras del sol (se apagan los emisores, sin tocar los programas: no hay recompilación)
    this.applyShadowFlags(this.scene);
    this.lodTick = 0;                                                                                 // recalcula ya el nivel de detalle por distancia
  }

  private shadowsOn = true;
  private far: FarShadow | null = null;
  /** Hasta dónde llegan las sombras lejanas: 800 m con tarjeta dedicada, 560 m en las demás; por debajo de la calidad 2, apagadas. */
  private farQuality(q: number) { const big = q === 0 && this.hiEnd; this.far?.configure(q < 3 && this.farOn, big ? 4096 : 2048, big ? 800 : 560); }
  private readonly farOn = new URLSearchParams(window.location.search).get('sombra') !== '0';
  private hiEnd = false;
  private aoPref = -1;
  /** 1 en los niveles de calidad bajos (≥3): los shaders omiten detalle fino (grietas del asfalto, relieve de fachadas). Es un uniform: no recompila nada. 0 = calidad completa, idéntica a la de siempre. */
  private lowU = { value: 0 };
  /** Fachadas: material y texturas comunes (walls.ts). En `shopKinds`, por tesela, de qué es el local de cada rótulo real. */
  private readonly walls: WallKit = new WallKit(this.lowU);
  private awningMat: THREE.MeshStandardMaterial | null = null;
  private readonly balconiesOn = new URLSearchParams(window.location.search).get('balcones') !== '0';     // (?balcones=0: los de antes)
  private balconyMats: ReturnType<typeof balconyMaterials> | null = null;
  /** Hasta dónde hay balcones de verdad según la calidad (m); más lejos, los pintados en la fachada. */
  private applyBalconies() { const r = this.balconiesOn ? BALCONY_REACH[this.quality] : 0; this.walls.u.uBal.value.set(r * 0.8, r); }
  private glowMat: THREE.MeshBasicMaterial | null = null;
  /** La luz de los escaparates en la acera, según la hora. */
  private applyShopGlow() { const m = this.glowMat, w = this.light.windows; if (m) { m.opacity = 0.42 * w; m.visible = w > 0.02; } }
  private shopKinds: Record<string, string> = {};
  private readonly roadOn = new URLSearchParams(window.location.search).get('road') !== '0';
  private noRoadTex: THREE.DataTexture | null = null;
  private readonly walkOn = new URLSearchParams(window.location.search).get('walk') !== '0';
  private kerbMat: THREE.MeshStandardMaterial | null = null;
  private readonly worksOn = new URLSearchParams(window.location.search).get('obra') !== '0';
  private noRamps: { idx: THREE.DataTexture; data: THREE.DataTexture } | null = null;
  private roofLean: RoofLean | null = null;
  private readonly landOn = new URLSearchParams(window.location.search).get('suelo') !== '0';
  private readonly roofsOn = new URLSearchParams(window.location.search).get('roofs') !== '0';
  private readonly stoneOn = new URLSearchParams(window.location.search).get('piedra') !== '0';
  private stoneMat: THREE.MeshStandardMaterial | null = null;
  private readonly stoneU = { value: 2 };
  private stoneMesh(g: THREE.BufferGeometry): THREE.Mesh {
    const s = new THREE.Mesh(g, this.stoneMat ??= makeStoneMaterial(this.stoneU, this.walls.u));
    s.name = 'Stone'; s.castShadow = s.receiveShadow = true;
    return s;
  }
  /** Activa o desactiva el MSAA ×4 de los buffers del postproceso (sin tocar ningún shader). */
  private msaaOk = true;
  private setMsaa(on: boolean) {
    if (!this.composer) return;
    for (const rt of [this.composer.renderTarget1, this.composer.renderTarget2]) {
      const s = on && this.msaaOk ? 4 : 0;                                                            // en Firefox nunca (ver initComposer): el ajuste de calidad lo volvía a encender y el fotograma quedaba solo con cielo
      this.trees?.setSoft(s > 0); this.palms.setSoft(s > 0);
      if (rt.samples !== s) { rt.samples = s; rt.dispose(); }                                          // se recrea con las nuevas muestras en el siguiente fotograma
    }
  }
  /** Activa o apaga los emisores de sombra de un subárbol recordando el valor original (castShadow no cambia el programa del shader, así que no hay tirón por recompilar). */
  private applyShadowFlags(root: THREE.Object3D) {
    root.traverse((o) => {
      const m = o as THREE.Mesh; if (!m.isMesh) return;
      if (o.userData.cs === undefined) o.userData.cs = m.castShadow;
      m.castShadow = this.shadowsOn && o.userData.cs;
    });
  }

  // Subida escalonada de las teselas nuevas a la GPU: sus mallas se muestran de pocas en pocas por fotograma (la primera vez que se dibuja cada una, el navegador sube sus vértices y texturas).
  private revealQueue: { o: THREE.Object3D; key: string; tris: number }[] = [];
  private revealStep() {
    let budget = this.covered ? 900000 : this.quality >= 3 ? 70000 : 180000;                     // tras el menú los picos no se ven; en equipos justos (calidad baja) se sube menos por fotograma: menos picos al cargar teselas
    const q = this.revealQueue;
    // lo de las teselas que rodean al coche va primero: con la cola en orden de llegada, un atasco de teselas lejanas dejaba el suelo y los edificios de donde estás ocultos (todo el cielo azul)
    const ctx = Math.floor(this.carX / TILE), ctz = Math.floor(this.carZ / TILE);
    const near = (k: string) => { const [a, b] = k.split('_').map(Number); return Math.abs(a - ctx) <= 1 && Math.abs(b - ctz) <= 1; };
    const reveal = (it: { o: THREE.Object3D; tris: number }) => { it.o.userData.pend = false; it.o.visible = true; budget -= it.tris; if (it.o.castShadow) this.far?.touch(); };
    if (q.length > 1 && near(q[0].key) === false) {
      for (let i = 0; i < q.length && budget > 0;) {
        const it = q[i];
        if (!this.tiles.has(it.key)) { q.splice(i, 1); continue; }
        if (near(it.key)) { q.splice(i, 1); reveal(it); } else i++;
      }
    }
    while (q.length && budget > 0) {
      const it = q.shift()!;
      if (!this.tiles.has(it.key)) continue;
      reveal(it);
    }
  }

  private lodTick = 0;
  private carX = 0;
  private carZ = 0;
  /** Nivel de detalle por distancia a cada tesela: los árboles y palmeras lejanos usan mallas de pocos triángulos y el mobiliario de calle solo se dibuja cerca. */
  private updateLod(px: number, pz: number) {
    for (const [key, lt] of this.tiles) {
      const [a, b] = key.split('_').map(Number);
      const x0 = a * TILE, z0 = b * TILE;
      const dxc = Math.max(x0 - px, 0, px - (x0 + TILE)), dzc = Math.max(z0 - pz, 0, pz - (z0 + TILE));
      const dEdge = Math.hypot(dxc, dzc);                                                           // distancia del coche al borde de la tesela (0 si está dentro)
      const ctx = Math.floor(px / TILE), ctz = Math.floor(pz / TILE);
      lt.group.visible = Math.abs(a - ctx) <= 1 && Math.abs(b - ctz) <= 1;                          // solo se dibuja el bloque de 3×3 teselas alrededor del coche (las demás siguen cargadas, ocultas)
      const rTree = [220, 170, 130, 100, 70, 50, 40][this.quality];                                   // radio del detalle completo de árboles y palmeras, uno a uno (los grandes, desde más lejos)
      const rNear = [420, 300, 220, 160, 110, 60, 60][this.quality];                                  // radio del detalle completo de árboles y palmeras (por trozo de 333 m)
      const Rv = [1800, 1300, 1000, 850, 700, 550, 420][this.quality];
      if (lt.lod) for (const L of lt.lod) {
        const dL = Math.hypot(L.cx - px, L.cz - pz) - L.r;                                              // distancia del coche a este trozo de árboles
        if (L.split) { if (dL < rTree * 2.4 || L.split.count) L.split.update(rTree * (L.reach ?? 1), px, pz, this.camera.position.x, this.camera.position.z); }
        const near = L.near ? dL < rNear : dL < rNear * 0.72;                                           // histéresis
        if (!L.split && (near !== L.near || !('init' in L))) { L.near = near; (L as LodSet & { init?: boolean }).init = true; L.ims.forEach((im, i) => { im.geometry = near ? L.hi[i] : L.lo[i]; }); }
        const vis = dL < Rv, far = dL < FAR_TREES; const show = (im: THREE.InstancedMesh) => { im.visible = !im.userData.pend && vis && im.count > 0; if (far && im.castShadow) im.layers.enable(FAR_LAYER); else im.layers.disable(FAR_LAYER); }; L.ims.forEach(show); L.split?.full.forEach(show);         // lejos del todo: ni se dibujan
      }
      if (lt.lampChunks) {                                                                            // farolas: en calidad 0–2 se ven todas; en las bajas, solo las cercanas (la niebla/distancia las hace invisibles de todos modos)
        const Rl = [1600, 1600, 1400, 900, 650, 450, 350][this.quality];
        for (const c of lt.lampChunks) { const vis = Math.hypot(c.cx - px, c.cz - pz) - c.r < Rl; c.ims.forEach((im) => { im.visible = !im.userData.pend && vis; }); }
      }
      const RDs = [650, 500, 350, 250, 150, 0, 0][this.quality];
      if (lt.detail && !lt.detail.userData.pend) lt.detail.visible = RDs > 0 && dEdge < RDs;
      if (lt.chunks) {                                                                                // trozos de malla: se descartan los lejanos (la niebla los disimula) y el mobiliario de calle más cerca aún
        const R = [1800, 1300, 1000, 850, 700, 550, 420][this.quality], RD = RDs, RB = this.walls.u.uBal.value.y, bx = this.camera.position.x, bz = this.camera.position.z;
        for (const c of lt.chunks) { const d = (c.hung ? Math.hypot(c.cx - bx, c.cz - bz) : Math.hypot(c.cx - px, c.cz - pz)) - c.r; c.mesh.visible = !c.mesh.userData.pend && (c.hung ? RB > 0 && d < RB + 8 : c.detail ? d < Math.min(RD, c.reach ?? RD) : d < Math.min(R, c.reach ?? R)); }
      }
    }
  }

  /** Obstáculos móviles para el tráfico (peatones en calzada + ciclistas), en un array reutilizado: antes se creaba uno nuevo (concat) en cada fotograma. */
  private obstBuf: { x: number; z: number }[] = [];
  private obstacles(): { x: number; z: number }[] {
    const b = this.obstBuf; b.length = 0;
    for (const o of this.peds.onRoad()) b.push(o);
    for (const o of this.cyclists.positions()) b.push(o);
    return b;
  }

  /** Marcas de goma y humo de las ruedas que patinan (tyreSlip las mide en la física). (vx, vz): velocidad del coche en m/s. */
  private tickTyres(state: CarState, dt: number, vx: number, vz: number) {
    const W = this.rig.wheels, K = state.heli ? null : state.tyres, r = this.rig.root, c = Math.cos(r.rotation.y), s = Math.sin(r.rotation.y);
    for (let i = 0; i < 4; i++) {
      const w = W[i], k = K && w ? K[i] : 0;
      if (k < 0.04 || this.camSnap) { this.skids.lift(i); this.puffT[i] = 0; continue; }
      const x = this.carX + w.x * c + w.z * s, z = this.carZ - w.x * s + w.z * c, y = this.groundY(x, z, this.carY, false, this.carX, this.carZ, this.carY - heightAt(this.carX, this.carZ));
      this.skids.roll(i, x, y + MARK_LIFT, z, k, w.w, -s, -c);
      if (k < 0.3) continue;                                                                          // una curva apurada marca, pero no humea
      this.puffT[i] += dt * (8 + 14 * k) * [1, 1, 0.85, 0.65, 0.45, 0.3, 0.2][this.quality];
      if (this.puffT[i] >= 1) { this.puffT[i] %= 1; this.smoke.puff(x, y, z, vx * 0.22, vz * 0.22, k * (this.raining ? 0.35 : 1)); }
    }
    this.smoke.update(dt, this.whiteLight(this.smokeLight, 0.9));                                       // la goma quemada es blanca
  }

  /** El menú tapa la ciudad entera: detrás se dibuja unas pocas veces por segundo, lo justo para ir subiendo a la gráfica lo que llega, y el resto del tiempo queda para cargar. */
  covered = false;
  private shownAt = 0;

  render(state: CarState, dt: number) {
    const now = performance.now();
    if (this.covered && this.drawnOnce && now - this.shownAt < 100) return;
    this.shownAt = now;
    this.renderer.info.reset();
    this.revealStep();
    this.tickDay(dt);
    if (this.photo) { this.renderPhoto(dt); return; }
    const p = toLocal(state.lat, state.lng);
    const px0 = this.carX, pz0 = this.carZ;
    const relPrev = this.carY - heightAt(px0, pz0);                                // altura del coche sobre el terreno en el fotograma anterior (¿iba por la calle o por la rampa?)
    this.carX = p.x; this.carZ = p.z;
    if ((this.lodTick++ & 7) === 0) this.updateLod(p.x, p.z);
    this.walls.u.uTime.value += dt;
    WIND.uTime.value += dt;
    if (this.prof) { const nw = performance.now(); if (this.lastRender) this.prof.maxGap = Math.max(this.prof.maxGap ?? 0, nw - this.lastRender); this.lastRender = nw; }
    const t_stream = this.prof ? performance.now() : 0;
    if (this.manifest) this.streamTiles(p.x, p.z);
    this.slices.calm = this.drawing && !this.covered && this.loading.size > 0 && this.isReady(p.x, p.z, 300);      // lo que se prepara está lejos: poco a poco, que no se note. Si falta algo cerca, lo más deprisa posible
    if (this.prof) this.mark('stream', t_stream);
    this.rig.updateFromState(state, dt);
    this.tickBeacon(dt);
    if (this.camSnap) this.carY = heightAt(p.x, p.z);
    const hd = state.headingDeg * DEG, hx = Math.sin(hd), hz = -Math.cos(hd);
    const H = state.heli;
    let gy: number;
    if (H) {                                                                         // helicóptero: su propia altura; sin inclinación por el terreno (la pone el rig)
      gy = H.y; this.carY = gy;
      this.groundPitch *= Math.exp(-6 * dt); this.groundRoll *= Math.exp(-6 * dt);
    } else {
    gy = this.groundY(p.x, p.z, this.carY, this.camSnap, px0, pz0, relPrev);
    this.carY = gy;
    const rel = gy - heightAt(p.x, p.z);
    const ahead = this.groundY(p.x + hx * 1.9, p.z + hz * 1.9, gy, false, p.x, p.z, rel);
    const behind = this.groundY(p.x - hx * 1.9, p.z - hz * 1.9, gy, false, p.x, p.z, rel);
    const side =
      this.groundY(p.x + Math.cos(hd) * 0.9, p.z + Math.sin(hd) * 0.9, gy, false, p.x, p.z, rel) -
      this.groundY(p.x - Math.cos(hd) * 0.9, p.z - Math.sin(hd) * 0.9, gy, false, p.x, p.z, rel);
    this.groundPitch += (Math.max(-0.34, Math.min(0.34, Math.atan2(ahead - behind, 3.8))) - this.groundPitch) * (1 - Math.exp(-10 * dt));
    this.groundRoll += (Math.max(-0.045, Math.min(0.045, Math.atan2(side, 1.8))) - this.groundRoll) * (1 - Math.exp(-10 * dt));   // el MDT da pendiente lateral donde la calzada real es plana (p. ej. bajo la cantera de Villajoyosa): el vuelco se limita a ±2,6°
    }
    if (this.camSnap) this.camGround = gy;
    this.camGround += (gy - this.camGround) * (1 - Math.exp(-6 * dt));
    this.rig.root.rotation.order = 'YXZ';
    this.rig.root.position.set(p.x, gy + 0.05, p.z);
    this.rig.root.rotation.y = -hd - state.driftSlipRad * 0.45;
    this.rig.root.rotation.x = this.groundPitch;
    this.rig.root.rotation.z = this.groundRoll;
    this.tickTyres(state, dt, (p.x - px0) / Math.max(dt, 1e-3), (p.z - pz0) / Math.max(dt, 1e-3));

    const CAMS = H ? CAM_HELI : CAM;
    const cfg = this.preset === 'aerial' && this.aerialZoom !== 1 ? { ...CAMS.aerial, dist: CAMS.aerial.dist * this.aerialZoom, height: CAMS.aerial.height * this.aerialZoom } : CAMS[this.preset];
    const driver = this.preset === 'driver';
    const lambda = driver ? 14 : state.isDrifting ? 3 : 5.5;
    if (this.camSnap) {
      this.camBearing = state.headingDeg;
    } else {
      const diff = ((state.headingDeg - this.camBearing + 540) % 360) - 180;
      this.camBearing = (this.camBearing + diff * (1 - Math.exp(-lambda * dt)) + 360) % 360;
    }
    const b = this.camBearing * DEG;
    const fx = Math.sin(b);
    const fz = -Math.cos(b);
    const under = this.carY < heightAt(p.x, p.z) - 0.7;
    this.tunK += ((under ? 1 : 0) - this.tunK) * (1 - Math.exp(-6 * dt));
    const speedBack = Math.min(Math.abs(state.speedMps) / 56, 1) * (driver ? 0 : 2.2) * (1 - this.tunK);
    const tx = p.x - fx * (cfg.dist * (1 - 0.3 * this.tunK) + speedBack);
    const tz = p.z - fz * (cfg.dist * (1 - 0.3 * this.tunK) + speedBack);
    const ty = cfg.height * (1 - 0.45 * this.tunK) + this.camGround;
    if (this.camSnap) {
      this.camPos.set(tx, ty, tz);
      this.camSnap = false;
    } else {
      const l = (driver ? 40 : 10) + this.tunK * 8;
      this.camPos.x = damp(this.camPos.x, tx, l, dt);
      this.camPos.y = damp(this.camPos.y, ty, l, dt);
      this.camPos.z = damp(this.camPos.z, tz, l, dt);
    }
    // sensaciones de conducción: vibración por la velocidad, sacudida en impactos, mirada hacia el interior de la curva e inclinación
    state.shake = Math.max(0, state.shake - dt * 2.2);
    this.camClock += dt * (8 + Math.abs(state.speedMps) * 0.9);
    const spd = Math.min(Math.abs(state.speedMps) / 40, 1);
    const vib = spd * (driver ? 0.012 : 0.006) + state.shake * 0.12;
    this.camera.position.set(
      this.camPos.x + Math.sin(this.camClock * 1.7) * vib,
      this.camPos.y + Math.sin(this.camClock * 2.3) * vib + Math.sin(this.camClock * 0.9) * state.shake * 0.05,
      this.camPos.z + Math.cos(this.camClock * 1.3) * vib);
    const lookSide = state.steerCmd * 2.2 * (driver ? 1.4 : 1);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(p.x + fx * cfg.look - fz * lookSide, this.camGround + (H ? (driver ? 1.75 - Math.tan(H.pitch * 0.85) * cfg.look : 2.2) : driver ? 1.1 : 1.0), p.z + fz * cfg.look + fx * lookSide);
    this.camRoll += ((H ? (driver ? H.roll : H.roll * 0.25) : driver ? -state.bodyRollRad * 0.9 : state.bodyRollRad * 0.5) - this.camRoll) * (1 - Math.exp(-6 * dt));
    this.camera.rotateZ(this.camRoll);
    const accelKick = Math.max(-1, Math.min(1, state.bodyPitchRad * -25));
    const fov = cfg.fov + spd * 8 + accelKick * 1.5 + (state.isBraking ? 0 : 0);
    if (Math.abs(this.camera.fov - fov) > 0.05) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    // sombra y luz siguen al coche; con calidad alta y fps de sobra, el mapa se actualiza un fotograma sí y otro no (la luz solo se mueve en los que se redibuja, para que no haya desfase)
    const shUpd = !(this.quality <= 2 && dt < 0.022 && (++this.shadowTick & 1));
    const kp = this.keyOff;
    const farUpd = !!this.far?.update(p.x, heightAt(p.x, p.z), p.z, kp[0], kp[1], kp[2], dt, !shUpd, !!H || this.preset === 'aerial');
    this.key.shadow.autoUpdate = false; if (shUpd) this.key.shadow.needsUpdate = true;                // cada mapa se redibuja por su cuenta
    this.renderer.shadowMap.needsUpdate = shUpd || farUpd;
    // el cuadro de sombras se adelanta hacia donde mira la cámara (más sombra útil por delante) y se ajusta a la rejilla de texels de la luz, para que no tiemble al avanzar
    this.camera.getWorldDirection(this.tmpDir); this.tmpDir.y = 0;
    const dl = this.tmpDir.length() || 1;
    if (shUpd) this.aimSun(p.x + (this.tmpDir.x / dl) * SHADOW_HALF * SHADOW_AHEAD, H ? Math.min(gy, heightAt(p.x, p.z) + 40) : gy, p.z + (this.tmpDir.z / dl) * SHADOW_HALF * SHADOW_AHEAD);      // en vuelo, el cuadro de sombras se queda cerca del suelo (si no, el de debajo se queda sin sombras)
    this.rim.position.set(p.x + 14, 9, p.z + 16);

    this.tickLamps();
    const t_lamps = this.prof ? performance.now() : 0;
    this.updateLampLights(p.x, p.z, dt);
    if (this.prof) this.mark('lamps', t_lamps);
    const t_signals = this.prof ? performance.now() : 0;
    this.signals.update(dt);
    if (this.prof) this.mark('signals', t_signals);
    const t_traffic = this.prof ? performance.now() : 0;
    this.traffic.update(dt, p.x, p.z, hd, state.speedMps, this.light.cars, this.obstacles());
    if (this.prof) this.mark('traffic', t_traffic);
    const t_cyclists = this.prof ? performance.now() : 0;
    this.cyclists.update(dt, p.x, p.z, hd, Math.abs(state.speedMps), this.light.bikes);
    this.trams.update(dt, p.x, p.z);
    if (this.prof) this.mark('cyclists', t_cyclists);
    if (this.cycTest) { this.cycTest = false; this.cyclists.debugAhead(p.x, p.z, Math.sin(hd), -Math.cos(hd)); }
    if (this.carTest) { this.carTest = false; this.traffic.debugShowroom(p.x, p.z, Math.sin(hd), -Math.cos(hd)); }
    if (this.pedTest) { this.pedTest = false; this.peds.debugAhead(p.x, p.z, Math.sin(hd), -Math.cos(hd)); }
    const t_peds = this.prof ? performance.now() : 0;
    this.peds.update(dt, p.x, p.z, hd, Math.abs(state.speedMps), this.light.walkers);
    if (this.prof) this.mark('peds', t_peds);
    const t_sky = this.prof ? performance.now() : 0;
    { const depth = heightAt(p.x, p.z) - this.carY; this.tunnelK += ((depth > 2 ? 1 : 0) - this.tunnelK) * Math.min(1, dt * 3); this.dryK += ((depth > 2 && !this.decks.openCut(p.x, p.z) ? 1 : 0) - this.dryK) * Math.min(1, dt * 5); }
    this.rain.update(dt, this.camera.position, Math.sin(hd) * state.speedMps, -Math.cos(hd) * state.speedMps, (0.45 - 0.15 * this.light.dark) * this.rainK * (1 - this.dryK));
    this.redCool -= dt;
    if (this.redCool <= 0 && !H && Math.abs(state.speedKmh) > 25) {                      // semáforo en rojo saltado: el que está ≤ 7 m delante y en rojo para tu eje
      const pr = this.signals.probe(p.x + Math.sin(hd) * 3, p.z - Math.cos(hd) * 3, Math.sin(hd), -Math.cos(hd));
      if (pr && pr.state === 'r' && pr.d < 7) { this.redCool = 10; this.police.report(0.55); this.onRedLight?.(); }
    }
    { const ev = this.police.update(dt, state, this.mode === 'night', this.carY); if (ev) this.onPolice?.(ev); }
    this.tickSky(p.x, p.z, dt);
    if (this.prof) this.mark('sky', t_sky);
    this.draw(dt);
  }

  /** Coloca el sol para que su cuadro de sombras quede centrado en (x, z), ajustado a la rejilla de texels. */
  private aimSun(x: number, y: number, z: number) {
    const kp = this.keyOff, ld = this.tmpLight.set(...kp).normalize();
    KEY.uKeyW.value.copy(ld);
    const [sx, sz] = snapToTexel(x, z, ld.x, ld.y, ld.z, (2 * SHADOW_HALF) / this.key.shadow.mapSize.x);
    this.key.position.set(sx + kp[0], y + kp[1], sz + kp[2]);
    this.key.target.position.set(sx, y, sz);
  }

  private draw(dt: number) {
    const t_draw = this.prof ? performance.now() : 0;
    const tCpu0 = performance.now();
    if (!this.drawing) return;
    this.gpuBegin();
    if (this.grade) this.grade.uniforms.uTime.value = (this.grade.uniforms.uTime.value + dt) % 1000;
    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
    this.drawnOnce = true;
    this.gpuEnd();
    this.cpuDrawMs += (performance.now() - tCpu0 - this.cpuDrawMs) * 0.1;                           // tiempo de CPU que cuesta enviar el fotograma a la GPU
    if (this.prof) { this.mark('draw', t_draw); this.profFrames++; const i = this.renderer.info.render; this.prof.calls = i.calls; this.prof.tris = i.triangles; }
  }

  // --- Modo foto: el mundo se queda quieto y la cámara se mueve libremente alrededor del coche (geometría y límites, en game/photo.ts) ---
  /** Cámara del modo foto; null = jugando. */
  photo: PhotoCam | null = null;
  private dof: DofPass | null = null;
  private filter: PhotoFilter = FILTERS[0];
  private photoDist = 0;
  private photoT = 1;
  private photoFrom = { p: new THREE.Vector3(), q: new THREE.Quaternion(), fov: 62 };
  private photoFocusAt: THREE.Vector3 | null = null;
  /** ¿Hay postproceso? Sin él no existen ni el desenfoque ni los filtros. */
  get photoFx(): boolean { return !!this.composer; }

  enterPhoto() {
    if (this.photo) return;
    const cam = this.camera, up = this.modelId === 'heli' ? 1.6 : 0.75;
    const b = this.camBearing * DEG, back = this.modelId === 'heli' ? 14 : 6.4;
    this.photo = this.preset === 'driver'                                                          // desde dentro del coche se sale a verlo por detrás
      ? startCam(-Math.sin(b) * back, up + back * 0.3, Math.cos(b) * back, 55, up)
      : startCam(cam.position.x - this.carX, cam.position.y - this.carY, cam.position.z - this.carZ, cam.fov, up);
    this.photoHome = { ...this.photo };
    this.photoDist = this.photo.dist; this.glide();
    this.rig.setBodyVisible(true);
    if (this.dof) { this.dof.enabled = true; this.dof.amount = 0; }
  }

  private photoHome: PhotoCam | null = null;
  /** Vuelve al encuadre con el que se entró. */
  resetPhoto() { if (this.photo && this.photoHome) { Object.assign(this.photo, this.photoHome); this.photoFocusAt = null; this.photoDist = this.photo.dist; this.glide(); } }
  /** El próximo encuadre se alcanza deslizándose desde el de ahora. */
  private glide() { const F = this.photoFrom, k = this.camera; F.p.copy(k.position); F.q.copy(k.quaternion); F.fov = k.fov; this.photoT = 0; }

  exitPhoto() {
    if (!this.photo) return;
    this.photo = null; this.photoFocusAt = null; this.filter = FILTERS[0]; this.applyFx();
    this.rig.root.visible = true; this.rig.setBodyVisible(this.preset !== 'driver');
    if (this.dof) { this.dof.enabled = false; this.dof.release(); }
    this.camSnap = true;
  }

  setPhotoFilter(f: PhotoFilter) { this.filter = f; this.applyFx(); }
  /** Desenfoque de lo que queda fuera de foco, de 0 a 1. */
  setPhotoBlur(k: number) { if (this.dof) this.dof.amount = k; }
  setPhotoCar(on: boolean) { this.rig.root.visible = on; }

  /** Mandos mantenidos durante `dt` segundos. */
  movePhoto(m: PhotoMove, dt: number) { const c = this.photo; if (c) this.keepFree(c, () => drive(c, m, dt)); }
  /** Desplaza el encuadre lo que miden `right` y `up` píxeles de pantalla. */
  panPhoto(right: number, up: number) {
    const c = this.photo; if (!c) return;
    const m = (2 * this.photoDist * Math.tan((c.fov * DEG) / 2)) / (this.container.clientHeight || 1);
    this.keepFree(c, () => pan(c, right * m, up * m));
  }

  /** El punto al que se mira no puede meterse en un edificio ni bajo el suelo. */
  private keepFree(c: PhotoCam, move: () => void) {
    const { x, y, z } = c; move();
    if (c.x === x && c.y === y && c.z === z) return;
    if (!this.photoWall(c.x, c.y, c.z)) {
      const [lo, hi] = this.photoRoom(c.x, c.z); c.y = Math.max(lo, Math.min(hi, c.y));
      if (!this.photoWall(c.x, c.y, c.z)) return;
    }
    c.x = x; c.y = y; c.z = z;
  }

  /** ¿Cae ese punto dentro de un edificio o, con el coche en un túnel, en la pared o en el techo? (x, y, z) desde el coche. */
  private photoWall = (x: number, y: number, z: number): boolean => {
    const wx = this.carX + x, wz = this.carZ + z, up = this.carY + y - heightAt(wx, wz);
    if (up < 0 && this.carY < heightAt(this.carX, this.carZ) - 1.2) return up < -0.6 ? !this.decks.betweenWalls(wx, wz, 0.25) : !this.decks.openCut(wx, wz);       // hacia arriba solo se sale por la trinchera abierta
    return up > -1 && (this.collision?.roofAt(wx, wz) ?? 0) > up;
  };

  /** Alturas, desde el coche, entre las que cabe la cámara en ese sitio: sobre el suelo (o el tablero) y, dentro de un túnel, bajo su techo. */
  private photoRoom(x: number, z: number): [number, number] {
    const wx = this.carX + x, wz = this.carZ + z, b = heightAt(wx, wz);
    const floor = this.modelId === 'heli' ? b : this.groundY(wx, wz, this.carY, false, this.carX, this.carZ, this.carY - heightAt(this.carX, this.carZ));
    return [floor - this.carY + 0.22, floor < b - OPEN_LIMIT + 0.05 ? b - this.carY - 0.9 : Infinity];           // el techo va 0,45 m bajo la calle
  }

  /** Enfoca lo que se ve en (u, v), de 0 a 1 desde la esquina de arriba a la izquierda. Devuelve la distancia en metros. */
  focusPhoto(u: number, v: number): number | null {
    if (!this.dof || !this.composer) return null;
    this.dof.pick = { u, v: 1 - v }; this.composer.render(0);
    const far = Math.min(this.dof.picked, 1500), p = new THREE.Vector3(u * 2 - 1, 1 - v * 2, 0.5).unproject(this.camera).sub(this.camera.position).normalize(), f = this.camera.getWorldDirection(new THREE.Vector3());
    this.photoFocusAt = p.multiplyScalar(far / Math.max(0.05, p.dot(f))).add(this.camera.position);
    return far;
  }

  private renderPhoto(dt: number) {
    const c = this.photo!, cam = this.camera;
    if (this.manifest) this.streamTiles(this.carX, this.carZ);
    if ((this.lodTick++ & 7) === 0) this.updateLod(this.carX, this.carZ);                              // los balcones van por la distancia a la cámara, y aquí se separa del coche
    const room = fit(c, this.photoWall);
    this.photoDist = room < this.photoDist ? room : this.photoDist + (room - this.photoDist) * (1 - Math.exp(-12 * dt));      // hacia dentro, en el acto; hacia fuera, suave
    const [lx, , lz] = eye(c, this.photoDist); settle(c, this.photoDist, ...this.photoRoom(lx, lz));
    this.photoDist = Math.min(this.photoDist, fit(c, this.photoWall));                                 // al bajar el ángulo, la pared puede quedar más cerca
    const [ex, ey, ez] = eye(c, this.photoDist);
    cam.position.set(this.carX + ex, this.carY + ey, this.carZ + ez);
    cam.up.set(0, 1, 0); cam.lookAt(this.carX + c.x, this.carY + c.y, this.carZ + c.z); cam.rotateZ(c.roll * DEG);
    let fov = c.fov;
    if (this.photoT < 1) {                                                                             // entra deslizándose desde la vista que hubiera
      this.photoT = Math.min(1, this.photoT + dt / 0.45);
      const t = this.photoT * this.photoT * (3 - 2 * this.photoT), F = this.photoFrom;
      cam.position.lerpVectors(F.p, cam.position, t); cam.quaternion.slerpQuaternions(F.q, cam.quaternion.clone(), t); fov = F.fov + (fov - F.fov) * t;
    }
    if (cam.fov !== fov) { cam.fov = fov; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld();
    const dir = cam.getWorldDirection(this.tmpDir);
    if (this.dof) {                                                                                    // sin tocar nada, enfocado el coche entero
      const at = this.photoFocusAt, onCar = !at && this.rig.root.visible;
      if (at) this.tmpLight.copy(at); else if (onCar) this.tmpLight.set(this.carX, this.carY + 0.6, this.carZ); else this.tmpLight.set(this.carX + c.x, this.carY + c.y, this.carZ + c.z);
      this.dof.focus = this.tmpLight.sub(cam.position).dot(dir); this.dof.sharp = onCar ? 2.3 : 0.2 + this.dof.focus * 0.05;
    }
    const l = Math.hypot(dir.x, dir.z) || 1;
    this.far?.update(this.carX, heightAt(this.carX, this.carZ), this.carZ, ...this.keyOff, dt, true, true);
    this.aimSun(cam.position.x + (dir.x / l) * SHADOW_HALF * 0.6, this.modelId === 'heli' ? heightAt(this.carX, this.carZ) : this.carY, cam.position.z + (dir.z / l) * SHADOW_HALF * 0.6);
    this.key.shadow.autoUpdate = false; this.key.shadow.needsUpdate = true; this.renderer.shadowMap.needsUpdate = true;
    this.tickLamps(); this.updateLampLights(this.carX, this.carZ, dt);
    this.rain.update(0, cam.position, 0, 0, (0.45 - 0.15 * this.light.dark) * this.rainK * (1 - this.dryK));
    this.tickSky(this.carX, this.carZ, 0);
    this.draw(dt);
  }

  /** Dibuja la foto en grande (3840 px de lado mayor con tarjeta dedicada; si no, 1920) y la devuelve en un lienzo aparte. */
  capturePhoto(): HTMLCanvasElement {
    const r = this.renderer, gl = r.getContext(), pr = r.getPixelRatio(), side = Math.max(this.container.clientWidth, this.container.clientHeight, 1);
    const shot = (): HTMLCanvasElement => {
      if (this.composer) this.composer.render(0); else r.render(this.scene, this.camera);
      const cv = document.createElement('canvas'); cv.width = r.domElement.width; cv.height = r.domElement.height;
      cv.getContext('2d')!.drawImage(r.domElement, 0, 0);
      return cv;
    };
    const big = Math.min(this.hiEnd && this.quality <= 1 ? 3840 : 1920, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number) / side;
    if (big <= pr * 1.02) return shot();
    while (gl.getError() !== gl.NO_ERROR) { /* vacía avisos anteriores */ }
    r.setPixelRatio(big); this.composer?.setPixelRatio(big);
    let cv = shot();
    const bad = gl.getError() !== gl.NO_ERROR;                                                         // sin memoria de vídeo para el tamaño grande
    r.setPixelRatio(pr); this.composer?.setPixelRatio(pr); this.resize();
    if (bad) cv = shot();
    return cv;
  }

  private gone = false;
  dispose() {
    this.gone = true;
    this.ahead.keep(new Set());
    for (const k of [...this.tiles.keys()]) this.unloadTile(k);                          // libera geometrías, texturas y buffers de todas las teselas
    this.setDestination(null);
    this.ro.disconnect();
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.restored);
    this.rig.dispose();
    this.skids.dispose(); this.smoke.dispose(); this.trees?.dispose(); this.palms.dispose();
    this.envTarget?.dispose();
    this.pmrem?.dispose();
    this.composer?.dispose();
    this.dof?.dispose();
    this.mirror?.dispose();
    this.cyclists.dispose();
    this.trams.dispose();
    this.peds.dispose();
    this.traffic.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
