import { useCallback, useEffect, useRef, useState } from 'react';
import { DriverCockpitOverlay } from './components/DriverCockpitOverlay';
import { RacingHud } from './components/RacingHud';
import { PerfHud } from './game/perfHud';
import { tryLandscape } from './components/TouchControls';
import { AutoQuality } from './game/autoQuality';
import { addCrashDamage, startRepair, stepRepair, type Repair } from './game/damage';
import { PlacesPanel, type Place } from './components/PlacesPanel';
import { MiniMap } from './components/MiniMap';
import { StartScreen } from './components/StartScreen';
import { Countdown, FinishCard, RaceHud } from './components/RaceHud';
import { MissionHud, MissionPanel } from './components/MissionHud';
import { PhotoPanel } from './components/PhotoPanel';
import { photoName, stamp, still, type PhotoMove } from './game/photo';
import { createMission, loadMoney, isUnlocked, loadOwned, saveOwned, loadTune, saveTune, relBearing, saveMoney, stepMission, type Mission, type MissionKind } from './game/missions';
import { bearingTo, canReset, distM, loadBest, loadMenu, routeKey, saveBest, saveMenu, startBearing, travelBlocked, type Phase } from './game/race';
import {
  ALICANTE_LANDMARKS,
  CAR_MODELS,
  TUNE_UPGRADES,
  tuneFor,
  type TuneKind,
  CAR_PAINT_PRESETS,
  INITIAL_VIEW,
} from './game/constants';
import {
  createInitialCarState,
  getNearestAlicanteZone,
  stepCarPhysics,
  tune,
} from './game/carPhysics';
import { EngineAudioSynth } from './game/engineAudio';
import { getSkyBackdropCss } from './game/sky';
import { WorldScene } from './world/WorldScene';
import { clockText } from './world/daytime';
import { heightAt, toLatLng, toLocal, WORLD } from './world/geo';
import { createHeli, HARD_LANDING, stepHeli } from './game/heliPhysics';
import { buildRadarProps, loadRadars, RadarWatcher } from './game/radars';
import type {
  AtmosphereMode,
  CameraPreset,
  CarPaintPreset,
  CarState,
  ControlInput,
  HudTelemetry,
  LandmarkPreset,
  RaceConfig,
} from './types/game';

const DEG_TO_RAD = Math.PI / 180;
const METERS_PER_DEG_LAT = 111320;

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

function dampAngleDeg(current: number, target: number, lambda: number, dt: number): number {
  let diff = ((target - current + 540) % 360) - 180;
  diff *= 1 - Math.exp(-lambda * dt);
  return (current + diff + 360) % 360;
}

/** Parámetros opcionales de la URL: ?lat=38.35&lng=-0.47&brg=90&cam=driver|chase|aerial (para compartir o probar un sitio). */
function readStartOverrides(): { lat: number; lng: number; bearing: number; cam: CameraPreset | null } | null {
  try {
    const q = new URLSearchParams(window.location.search);
    const lat = parseFloat(q.get('lat') ?? ''), lng = parseFloat(q.get('lng') ?? '');
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    const brg = parseFloat(q.get('brg') ?? '');
    const cam = q.get('cam');
    return {
      lat, lng,
      bearing: Number.isFinite(brg) ? ((brg % 360) + 360) % 360 : INITIAL_VIEW.bearing,
      cam: cam === 'driver' || cam === 'chase' || cam === 'aerial' ? cam : null,
    };
  } catch {
    return null;
  }
}
const START_OVERRIDE = typeof window !== 'undefined' ? readStartOverrides() : null;

const PHYS_STEP = 1 / 120;
const NO_INPUT: ControlInput = { throttle: false, brake: false, left: false, right: false, handbrake: false };
/** Radio (m) a la meta para darla por alcanzada. */
const FINISH_R = 40;
const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));
/** Teclas que mueven la cámara del modo foto mientras se mantienen. */
const PHOTO_KEYS: Record<string, [keyof PhotoMove, number]> = {
  ArrowLeft: ['turn', -1], ArrowRight: ['turn', 1], ArrowUp: ['tilt', 1], ArrowDown: ['tilt', -1],
  KeyW: ['dolly', 1], KeyS: ['dolly', -1], KeyA: ['side', -1], KeyD: ['side', 1], KeyE: ['lift', 1], KeyQ: ['lift', -1], KeyZ: ['zoom', 1], KeyX: ['zoom', -1],
};

function defaultConfig(): RaceConfig {
  const l = ALICANTE_LANDMARKS[0];
  const base: RaceConfig = {
    start: { n: l.name, la: l.lat, lo: l.lng, b: l.bearing, c: 'attraction' },
    bearing: 'auto', dest: null, camera: START_OVERRIDE?.cam ?? 'chase', paintId: CAR_PAINT_PRESETS[0].id, modelId: 'gt', atmosphere: 'sunset', clock: false, traffic: true, audio: false,
  };
  const m = typeof window !== 'undefined' ? loadMenu() : null;
  if (!m) return base;
  const okPlace = (v: unknown): v is RaceConfig['start'] => !!v && typeof (v as { n: unknown }).n === 'string' && Number.isFinite((v as { la: number }).la) && Number.isFinite((v as { lo: number }).lo);
  return {
    start: okPlace(m.start) ? m.start : base.start,
    bearing: m.bearing === 'auto' || (typeof m.bearing === 'number' && Number.isFinite(m.bearing)) ? m.bearing : 'auto',
    dest: okPlace(m.dest) ? m.dest : null,
    camera: m.camera === 'chase' || m.camera === 'aerial' || m.camera === 'driver' ? m.camera : base.camera,
    paintId: CAR_PAINT_PRESETS.some((c) => c.id === m.paintId && (!c.price || loadOwned([]).includes(c.id))) ? (m.paintId as string) : base.paintId,
    modelId: CAR_MODELS.some((c) => c.id === m.modelId && (c.price === 0 || loadOwned([]).includes(c.id))) ? m.modelId : 'gt',
    atmosphere: m.atmosphere === 'day' || m.atmosphere === 'sunset' || m.atmosphere === 'night' ? m.atmosphere : 'sunset',
    clock: m.clock === true,
    traffic: m.traffic !== false,
    audio: m.audio === true,
  };
}

const resolveBearing = startBearing;

export default function App() {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const worldRef = useRef<WorldScene | null>(null);
  const audioRef = useRef<EngineAudioSynth | null>(null);

  const [config, setConfig] = useState<RaceConfig>(defaultConfig);
  const [phase, setPhaseState] = useState<Phase>(START_OVERRIDE ? 'free' : 'menu');
  const phaseRef = useRef<Phase>(START_OVERRIDE ? 'free' : 'menu');
  const setPhase = useCallback((p: Phase) => { phaseRef.current = p; setPhaseState(p); }, []);
  const sessionRef = useRef<RaceConfig | null>(null);
  /** El jugador va en helicóptero (el bucle crea o quita `state.heli` según esto, también tras reiniciar). */
  const heliWantRef = useRef(false);
  const [heliMode, setHeliMode] = useState(false);
  const resumeRef = useRef<'racing' | 'free' | null>(null);
  const [canResume, setCanResume] = useState(false);
  const raceRef = useRef({ tStart: 0, pausedAt: 0, token: 0 });
  const [countdown, setCountdown] = useState<number | 'go' | null>(null);
  const [chrono, setChrono] = useState({ ms: 0, dist: 0, rel: 0 });
  const [finish, setFinish] = useState<{ timeMs: number; bestMs: number | null; record: boolean } | null>(null);

  const carStateRef = useRef<CarState>(
    START_OVERRIDE
      ? createInitialCarState(START_OVERRIDE.lat, START_OVERRIDE.lng, START_OVERRIDE.bearing)
      : createInitialCarState(config.start.la, config.start.lo, resolveBearing(config))
  );
  const perfRef = useRef<PerfHud | null>(null);
  const qualityRef = useRef<{ cycle: () => void } | null>(null);
  const controlsRef = useRef<ControlInput>({
    throttle: false,
    brake: false,
    left: false,
    right: false,
    handbrake: false,
  });

  const tileHealthRef = useRef<{ status: 'loading' | 'ready' | 'error'; text: string }>({
    status: 'loading',
    text: 'Cargando mundo 3D…',
  });

  const [atmosphere, setAtmosphere] = useState<AtmosphereMode>(config.atmosphere);   // el elegido en los botones
  const [ambient, setAmbient] = useState<AtmosphereMode>(config.atmosphere);         // el que se ve: mientras cambia la luz, o con el día avanzando solo, va por su cuenta
  const [clockOn, setClockOn] = useState(false);
  const atmosphereRef = useRef<AtmosphereMode>(config.atmosphere);

  const initialPaint = CAR_PAINT_PRESETS.find((c) => c.id === config.paintId) ?? CAR_PAINT_PRESETS[0];
  const [paint, setPaint] = useState<CarPaintPreset>(initialPaint);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>(START_OVERRIDE?.cam ?? config.camera);
  const cameraPresetRef = useRef<CameraPreset>(START_OVERRIDE?.cam ?? config.camera);

  const [currentLandmarkId, setCurrentLandmarkId] = useState<string>(ALICANTE_LANDMARKS[0].id);
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(() => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches);   // en táctil el panel empieza plegado
  const [placesOpen, setPlacesOpen] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [mapReady, setMapReady] = useState(false);
  /**
   * Pinta una vez el salpicadero, sin que se vea, antes de dar el mundo por listo. El navegador tarda entre 1 y 2 s en preparar sus degradados, sombras y trazos:
   * si lo hace al pasar por primera vez a la vista interior, el juego se queda parado ese rato.
   */
  const [cockpitWarm, setCockpitWarm] = useState(false);
  const warmCockpit = useCallback(async () => {
    setCockpitWarm(true);
    for (let i = 0; i < 8; i++) await new Promise((r) => requestAnimationFrame(r));       // mientras lo prepara no salen fotogramas nuevos: al octavo ya está hecho
    setCockpitWarm(false);
  }, []);
  const [webglLost, setWebglLost] = useState(false);

  const [telemetry, setTelemetry] = useState<HudTelemetry>({
    speedKmh: 0,
    gear: 'N',
    rpm: 0.16,
    isBraking: false,
    isDrifting: false,
    zoneName: ALICANTE_LANDMARKS[0].zone,
    headingDeg: INITIAL_VIEW.bearing,
    lat: INITIAL_VIEW.lat,
    lng: INITIAL_VIEW.lng,
    tilesStatus: 'loading',
    tileStatusText: 'Cargando mundo 3D…',
    damage: 0,
  });

  /** Va a ese ambiente pasando por las horas de en medio; con `now`, de golpe. */
  const applyAtmosphereMode = useCallback((nextMode: AtmosphereMode, now = false) => {
    const w = worldRef.current;
    atmosphereRef.current = nextMode;
    setAtmosphere(nextMode); setClockOn(false);
    if (w) { w.clock.running = false; w.setAtmosphere(nextMode, now); }
    if (!w || now) setAmbient(nextMode);
  }, []);

  const handlePaintChange = useCallback((nextPaint: CarPaintPreset) => {
    setPaint(nextPaint);
    worldRef.current?.setPaint(nextPaint);
  }, []);

  /** Coloca el coche en la calzada más cercana al sitio (delante de su fachada). Las vías de la tesela de destino tardan en cargar: se reintenta unos segundos y, si no hay ninguna a menos de 80 m, se queda donde está. */
  const snapToRoadSoon = useCallback((la: number, lo: number, token: number) => {
    const w = worldRef.current;
    if (!w) return;
    let tries = 0;
    const tick = () => {
      if (token !== snapToken.current) return;
      const t = toLocal(la, lo);
      const hit = w.nearestRoad(t.x, t.z, tries < 12 ? 80 : 250, carStateRef.current.headingDeg);
      if (hit) {
        const ll = toLatLng(hit.x, hit.z);
        carStateRef.current = createInitialCarState(ll.lat, ll.lng, hit.headingDeg);
        w.snapCamera();
        w.collision?.reset();
      } else if (++tries < 60 || w.isStreaming()) setTimeout(tick, 250);
    };
    tick();
  }, []);
  const snapToken = useRef(0);

  const teleportToLandmark = useCallback((landmark: LandmarkPreset) => {
    setCurrentLandmarkId(landmark.id);
    carStateRef.current = createInitialCarState(landmark.lat, landmark.lng, landmark.bearing);

    if (landmark.camera && landmark.camera !== cameraPresetRef.current) {
      cameraPresetRef.current = landmark.camera;
      setCameraPreset(landmark.camera);
      worldRef.current?.setCameraPreset(landmark.camera);
    }
    worldRef.current?.snapCamera();
    worldRef.current?.collision?.reset();
    snapToRoadSoon(landmark.lat, landmark.lng, ++snapToken.current);                  // nunca en la arena ni en una plaza: a la calzada más cercana, con el rumbo del lugar si la vía lo permite
  }, [snapToRoadSoon]);

  const teleportToPlace = useCallback((pl: Place) => {
    carStateRef.current = createInitialCarState(pl.la, pl.lo, carStateRef.current.headingDeg);
    worldRef.current?.snapCamera();
    worldRef.current?.collision?.reset();
    snapToRoadSoon(pl.la, pl.lo, ++snapToken.current);
    setPlacesOpen(false);
    setMapOpen(false);
  }, [snapToRoadSoon]);

  // Solo con ?debug=1: window.__tp(lat, lng, rumbo) coloca el coche (para comprobar zonas del mundo sin conducir hasta ellas).
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has('debug')) return;
    (window as unknown as { __tp: (la: number, lo: number, h?: number) => void }).__tp = (la, lo, h) => {
      carStateRef.current = createInitialCarState(la, lo, h ?? carStateRef.current.headingDeg);
      worldRef.current?.snapCamera();
      worldRef.current?.collision?.reset();
    };
  }, []);

  const handleToggleAudio = useCallback(() => {
    if (!audioRef.current) {
      audioRef.current = new EngineAudioSynth();
    }
    const next = !audioRef.current.isEnabled();
    audioRef.current.setEnabled(next);
    setAudioEnabled(next);
  }, []);

  /** Aplica la configuración elegida, coloca el coche en la salida y arranca (con cuenta atrás si hay meta). */
  const beginSession = useCallback(async (cfg: RaceConfig, quick = false) => {
    const w = worldRef.current;
    if (!w) return;
    if (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) tryLandscape();   // móvil: pantalla completa y horizontal si el navegador deja
    saveMenu(cfg);
    sessionRef.current = cfg;
    resumeRef.current = null; setCanResume(false);
    setFinish(null);
    const token = ++raceRef.current.token;
    applyAtmosphereMode(cfg.atmosphere, true);
    if (cfg.clock) { w.clock.running = true; setClockOn(true); }
    handlePaintChange(CAR_PAINT_PRESETS.find((c) => c.id === cfg.paintId) ?? CAR_PAINT_PRESETS[0]);
    w.setModel(cfg.modelId ?? 'gt');
    heliWantRef.current = cfg.modelId === 'heli'; setHeliMode(heliWantRef.current);
    w.setPaint(CAR_PAINT_PRESETS.find((c) => c.id === cfg.paintId) ?? CAR_PAINT_PRESETS[0]);
    cameraPresetRef.current = cfg.camera; setCameraPreset(cfg.camera); w.setCameraPreset(cfg.camera);
    w.traffic.enabled = cfg.traffic; w.peds.enabled = cfg.traffic; w.cyclists.enabled = cfg.traffic; w.trams.enabled = cfg.traffic;
    if (cfg.audio !== (audioRef.current?.isEnabled() ?? false)) handleToggleAudio();
    carStateRef.current = createInitialCarState(cfg.start.la, cfg.start.lo, resolveBearing(cfg));
    w.snapCamera();
    w.collision?.reset();
    missionRef.current = null; missionTargetRef.current = null; setMissionHud(null); w.setMissionProp(null); w.police.spawnMin = 110; w.police.speedK = 1.12; w.police.speedBias = 3;
    w.setDestination(cfg.dest ? toLocal(cfg.dest.la, cfg.dest.lo) : null);
    setChrono({ ms: 0, dist: 0, rel: 0 });
    setPhase(quick ? (cfg.dest ? 'racing' : 'free') : 'countdown');
    if (quick) { raceRef.current.tStart = performance.now(); snapToRoadSoon(cfg.start.la, cfg.start.lo, ++snapToken.current); return; }
    setCountdown(null);
    // espera a que esté dibujado lo que se ve desde la salida (como mucho 15 s)
    await sleep(500);
    const from = toLocal(cfg.start.la, cfg.start.lo);
    let calm = 0;
    for (let i = 0; i < 100 && calm < 3; i++) { await sleep(150); calm = w.isReady(from.x, from.z, 500) ? calm + 1 : 0; }
    snapToken.current++;                                                                 // anula un ajuste pendiente de una salida anterior
    {                                                                                     // siempre al carril más cercano, a lo largo de la vía (también en los puntos preparados: el del Postiguet caía en la arena)
      const t0 = toLocal(cfg.start.la, cfg.start.lo);
      const hit = w.nearestRoad(t0.x, t0.z, 250, carStateRef.current.headingDeg);
      if (hit) { const ll = toLatLng(hit.x, hit.z); carStateRef.current = createInitialCarState(ll.lat, ll.lng, hit.headingDeg); w.snapCamera(); w.collision?.reset(); }
    }
    for (const n of [3, 2, 1]) {
      if (token !== raceRef.current.token) return;
      setCountdown(n); await sleep(800);
    }
    if (token !== raceRef.current.token) return;
    setCountdown('go');
    raceRef.current.tStart = performance.now();
    setPhase(cfg.dest ? 'racing' : 'free');
    await sleep(700);
    if (token === raceRef.current.token) setCountdown(null);
  }, [applyAtmosphereMode, handlePaintChange, handleToggleAudio, setPhase, snapToRoadSoon]);

  // en el menú la ciudad se va cargando ya en la salida elegida; con una partida en pausa no, que el coche sigue donde estaba
  useEffect(() => {
    if (phase === 'menu' && !canResume) carStateRef.current = createInitialCarState(config.start.la, config.start.lo, resolveBearing(config));
  }, [phase, canResume, config.start.la, config.start.lo]);

  /** Reparar (F): con el coche casi parado, durante 2,5 s las abolladuras se van deshaciendo; si arrancas, se cancela. */
  const starsRef = useRef(0);
  const repairRef = useRef<Repair | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const [flashKey, setFlashKey] = useState(0);
  const radarRef = useRef<RadarWatcher | null>(null);
  const showToast = useCallback((m: string) => {
    setToast(m); window.clearTimeout(toastTimer.current); toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  }, []);
  /** Misiones (J): taxi, reparto, contrarreloj y huida. Solo en conducción libre (sin carrera con meta). */
  const missionRef = useRef<Mission | null>(null);
  const missionTargetRef = useRef<{ la: number; lo: number } | null>(null);
  const missionPoliceRef = useRef<'busted' | 'escaped' | null>(null);
  const prevSpeedRef = useRef(0);
  const [missionHud, setMissionHud] = useState<{ m: Mission; dist: number; rel: number } | null>(null);
  const [missionsOpen, setMissionsOpen] = useState(false);
  const [money, setMoney] = useState(loadMoney);
  const moneyRef = useRef(money);
  const [owned, setOwned] = useState<string[]>(() => loadOwned(CAR_MODELS.filter((c) => c.price === 0).map((c) => c.id)));
  const [tuneLv, setTuneLv] = useState(loadTune);
  useEffect(() => { Object.assign(tune, tuneFor(tuneLv)); }, [tuneLv]);                    // las mejoras compradas se aplican a la física
  const buyPaint = useCallback((id: string): string => {
    const p = CAR_PAINT_PRESETS.find((x) => x.id === id);
    if (!p || !p.price || owned.includes(id)) return '';
    if (moneyRef.current < p.price) return `Te faltan ${p.price - moneyRef.current} € para la pintura ${p.label}.`;
    moneyRef.current -= p.price; saveMoney(moneyRef.current); setMoney(moneyRef.current);
    const next = [...owned, id]; saveOwned(next); setOwned(next);
    setConfig((cf) => ({ ...cf, paintId: id }));
    return `¡Pintura ${p.label} comprada! (−${p.price} €)`;
  }, [owned]);
  const buyTune = useCallback((k: TuneKind): string => {
    const u = TUNE_UPGRADES[k], lv = tuneLv[k];
    if (lv >= u.prices.length) return `${u.label}: ya está al máximo`;
    const price = u.prices[lv];
    if (moneyRef.current < price) return `Te faltan ${price - moneyRef.current} € para mejorar: ${u.label}.`;
    moneyRef.current -= price; saveMoney(moneyRef.current); setMoney(moneyRef.current);
    const next = { ...tuneLv, [k]: lv + 1 }; saveTune(next); setTuneLv(next);
    return `¡${u.label} nivel ${lv + 1}! (−${price} €)`;
  }, [tuneLv]);
  /** Compra un coche con el dinero de las misiones. Devuelve el mensaje para mostrar. */
  const buyModel = useCallback((id: string): string => {
    const c = CAR_MODELS.find((m) => m.id === id);
    if (!c) return '';
    if (owned.includes(id)) return '';
    if (moneyRef.current < c.price) return `Te faltan ${c.price - moneyRef.current} € para comprar: ${c.label}. Haz misiones (J) para ganarlos.`;
    moneyRef.current -= c.price; saveMoney(moneyRef.current); setMoney(moneyRef.current);
    const next = [...owned, id]; saveOwned(next); setOwned(next);
    setConfig((cf) => ({ ...cf, modelId: id }));
    return `¡Comprado: ${c.label}! (−${c.price} €)`;
  }, [owned]);
  const addMoney = useCallback((d: number) => { moneyRef.current = Math.max(0, moneyRef.current + d); saveMoney(moneyRef.current); setMoney(moneyRef.current); }, []);
  const endMission = useCallback(() => {
    missionRef.current = null; missionTargetRef.current = null; setMissionHud(null);
    const w = worldRef.current; if (w) { w.setDestination(null); w.setMissionProp(null); w.police.spawnMin = 110; w.police.speedK = 1.12; w.police.speedBias = 3; }
  }, []);
  const setMissionTarget = useCallback((m: Mission) => { missionTargetRef.current = m.target ? { la: m.target.la, lo: m.target.lo } : null;
    const w = worldRef.current; if (!w) return;
    w.setDestination(m.target ? toLocal(m.target.la, m.target.lo) : null);
    if (m.target && m.stage === 'pickup' && (m.kind === 'taxi' || m.kind === 'delivery' || m.kind === 'urgencia')) {         // el pasajero (o el paquete) espera en la acera, a la derecha de la calzada
      const l = toLocal(m.target.la, m.target.lo), hit = w.nearestRoad(l.x, l.z, 40, 0);
      const h = ((hit?.headingDeg ?? 0) * Math.PI) / 180, bx = hit?.x ?? l.x, bz = hit?.z ?? l.z;
      w.setMissionProp({ x: bx + Math.cos(h) * 3.6, z: bz + Math.sin(h) * 3.6, yaw: -h - Math.PI / 2 }, m.kind === 'delivery' ? 'box' : 'person');
    } else w.setMissionProp(null);
  }, []);
  const startMission = useCallback((k: MissionKind) => {
    const w = worldRef.current, st = carStateRef.current;
    setMissionsOpen(false);
    if (!w) return;
    if (phaseRef.current !== 'free') { showToast('Las misiones se hacen en conducción libre (sin meta de carrera)'); return; }
    const m = createMission(k, st, (places ?? []).map((p) => ({ n: p.n, la: p.la, lo: p.lo, c: p.c })));
    if (!m) { showToast('No hay lugares suficientes cerca para esta misión'); return; }
    for (const q of m.queue) {                         // los puntos van a pie de calzada: el lugar puede estar dentro de un edificio o en una plaza peatonal
      const l = toLocal(q.la, q.lo), hit = w.nearestRoad(l.x, l.z, 140, 0);
      if (hit) { const ll = toLatLng(hit.x, hit.z); q.la = ll.lat; q.lo = ll.lng; }
    }
    missionRef.current = m; prevSpeedRef.current = st.speedMps; missionPoliceRef.current = null;
    if (k === 'escape') { w.police.spawnMin = 180; w.police.speedK = 0.98; w.police.speedBias = 0; w.police.report(3.2); if (w.police.stars === 0) { missionRef.current = null; w.police.spawnMin = 110; w.police.speedK = 1.12; w.police.speedBias = 3; showToast('La policía te acaba de perder: espera un poco'); return; } }
    setMissionTarget(m);
    setMissionHud({ m, dist: 0, rel: 0 });
    showToast(k === 'escape' ? '🚓 ¡La policía te persigue! Despístala' : `Misión: ${m.title}`);
  }, [places, setMissionTarget, showToast]);

  const handleRepair = useCallback(() => {
    const st = carStateRef.current;
    if (repairRef.current) return;
    if (phaseRef.current !== 'racing' && phaseRef.current !== 'free') return;
    if (st.damage < 0.04 && (st.dirt ?? 0) < 0.08) { showToast('El coche está como nuevo'); return; }
    if (Math.abs(st.speedKmh) > 8) { showToast('Para el coche para repararlo'); return; }
    repairRef.current = startRepair(st);
    showToast('Reparando y lavando… no te muevas');
  }, [showToast]);

  const [raining, setRaining] = useState(false);
  const [stars, setStars] = useState(0);
  const handleToggleRain = useCallback(() => {
    const w = worldRef.current; if (!w) return;
    const on = !w.isRaining; w.setRain(on); audioRef.current?.setRain(on); setRaining(on);
    showToast(on ? 'Lluvia 🌧' : 'Sin lluvia');
  }, [showToast]);

  /** El día avanza solo (24 horas en 24 minutos) o se queda en la hora que es. */
  const handleToggleClock = useCallback(() => {
    const c = worldRef.current?.clock; if (!c) return;
    c.running = !c.running; setClockOn(c.running);
    showToast(c.running ? '🕒 El día avanza solo' : `🕒 El día se queda en las ${clockText(c.hour)}`);
  }, [showToast]);

  const handleRadio = useCallback(() => {
    const r = audioRef.current?.nextStation();
    if (r === undefined) showToast('Activa el sonido (🔊) para oír la radio');
    else showToast(r ? `📻 ${r}` : '📻 Radio apagada');
  }, [showToast]);

  /** G: sube al helicóptero donde está el coche, o vuelve al coche si el helicóptero está posado en el suelo (no en una azotea). Solo paseando, sin carrera. */
  const handleHeli = useCallback(() => {
    const w = worldRef.current, s = carStateRef.current;
    if (!w) return;
    if (phaseRef.current !== 'free') { if (phaseRef.current === 'racing') showToast('En carrera no se cambia de vehículo'); return; }
    if (!heliWantRef.current) {
      heliWantRef.current = true; setHeliMode(true);
      s.heli = createHeli(w.carY); s.speedMps = 0; s.speedKmh = 0;
      w.setModel('heli');
      showToast('🚁 Helicóptero · Espacio sube · Mayús baja · W/S adelante/atrás · A/D gira · G: volver al coche');
    } else if (s.heli && s.heli.landed && w.carRel(s) < 1.5) {
      heliWantRef.current = false; setHeliMode(false);
      s.heli = undefined; s.speedMps = 0; s.gear = 'N';
      const m = sessionRef.current?.modelId;
      w.setModel(m && m !== 'heli' ? m : 'gt');
      w.collision?.reset();
      showToast('🚗 De vuelta al coche');
    } else showToast('Aterriza en el suelo (no en una azotea) para volver al coche');
  }, [showToast]);

  /** Viajes pedidos desde el mapa, «Lugares» o la barra: bloqueados en carrera y en misión. */
  const travelOk = useCallback(() => {
    const why = travelBlocked(phaseRef.current, !!missionRef.current);
    if (why) { setPlacesOpen(false); setMapOpen(false); showToast(why); }
    return !why;
  }, [showToast]);
  const goToPlace = useCallback((pl: Place) => { if (travelOk()) teleportToPlace(pl); }, [teleportToPlace, travelOk]);
  const goToLandmark = useCallback((l: LandmarkPreset) => { if (travelOk()) teleportToLandmark(l); }, [teleportToLandmark, travelOk]);

  /** Pintura elegida en la barra del juego: las de pago, solo si están compradas. */
  const pickPaint = useCallback((p: CarPaintPreset) => {
    if (isUnlocked(p, owned)) handlePaintChange(p);
    else showToast(`🔒 ${p.label}: ${p.price} € · se compra en el menú (Esc)`);
  }, [handlePaintChange, owned, showToast]);

  const handleReset = useCallback(() => {
    if (!canReset(phaseRef.current)) return;
    worldRef.current?.police.clear();
    const cfg = sessionRef.current;
    if (cfg) { void beginSession(cfg, !cfg.dest); return; }
    const landmark =
      ALICANTE_LANDMARKS.find((l) => l.id === currentLandmarkId) ?? ALICANTE_LANDMARKS[0];
    teleportToLandmark(landmark);
  }, [beginSession, currentLandmarkId, teleportToLandmark]);

  /** Esc: pausa y vuelve a la pantalla de inicio (o la cierra si hay partida que continuar). */
  const toggleMenu = useCallback(() => {
    const ph = phaseRef.current;
    if (ph === 'racing' || ph === 'free') {
      resumeRef.current = ph; raceRef.current.pausedAt = performance.now(); setCanResume(true); setPhase('menu');
    } else if (ph === 'menu' && resumeRef.current) {
      raceRef.current.tStart += performance.now() - raceRef.current.pausedAt;
      const back = resumeRef.current; resumeRef.current = null; setCanResume(false); setPhase(back);
    } else if (ph === 'finished') {
      setFinish(null); setPhase('menu');
    }
  }, [setPhase]);

  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}world/places.json`).then((r) => r.json()).then((d: Place[]) => setPlaces(d.filter((p) => { const l = toLocal(p.la, p.lo); return l.x >= WORLD.x0 && l.x < WORLD.x1 && l.z >= WORLD.z0 && l.z < WORLD.z1; }))).catch(() => setPlaces([]));
  }, []);

  /** Modo foto (O): la partida se para y la cámara se mueve libremente alrededor del coche. */
  const photoHeld = useRef(new Set<string>());
  const padMove = useRef<PhotoMove>(still());
  const [photoBar, setPhotoBar] = useState(true);
  const [shot, setShot] = useState<{ url: string; w: number; h: number } | null>(null);
  const [shooting, setShooting] = useState(false);
  const shootingRef = useRef(false);
  const placeRef = useRef('');
  const enterPhoto = useCallback(() => {
    const ph = phaseRef.current, w = worldRef.current;
    if (!w || (ph !== 'racing' && ph !== 'free')) return;
    resumeRef.current = ph; raceRef.current.pausedAt = performance.now();
    controlsRef.current = { ...NO_INPUT }; photoHeld.current.clear();                               // una tecla que se suelte ya en el modo foto no puede quedarse pisada
    setPlacesOpen(false); setMapOpen(false); setMissionsOpen(false);
    w.enterPhoto(); audioRef.current?.pause(true);
    setPhase('photo');
  }, [setPhase]);
  const exitPhoto = useCallback(() => {
    if (phaseRef.current !== 'photo') return;
    raceRef.current.tStart += performance.now() - raceRef.current.pausedAt;                         // el tiempo parado no cuenta
    const back = resumeRef.current ?? 'free'; resumeRef.current = null;
    controlsRef.current = { ...NO_INPUT }; photoHeld.current.clear();
    worldRef.current?.exitPhoto(); audioRef.current?.pause(false);
    setPhase(back);
  }, [setPhase]);
  const shootPhoto = useCallback(async () => {
    const w = worldRef.current;
    if (!w?.photo || shootingRef.current) return;
    shootingRef.current = true; setShooting(true);
    try {
      const cv = w.capturePhoto(), name = photoName(placeRef.current, new Date());
      stamp(cv.getContext('2d')!, cv.width, cv.height, placeRef.current);
      setFlashKey((k) => k + 1);
      const blob = await new Promise<Blob | null>((r) => cv.toBlob(r, 'image/jpeg', 0.95));
      if (!blob) throw new Error('sin imagen');
      const file = new File([blob], name, { type: 'image/jpeg' });
      if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {        // móvil: el menú de compartir (guardar en la galería, WhatsApp…)
        await navigator.share({ files: [file] }).catch((e: Error) => { if (e.name !== 'AbortError') throw e; });
      } else {
        const a = document.createElement('a'), url = URL.createObjectURL(blob);
        a.href = url; a.download = name; a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 60000);
        setShot({ url: URL.createObjectURL(blob), w: cv.width, h: cv.height });
      }
    } catch (err) {
      console.warn('[Alicante GT] foto:', err); showToast('No se ha podido guardar la foto');
    } finally { shootingRef.current = false; setShooting(false); }
  }, [showToast]);
  useEffect(() => {
    if (!shot) return;
    const t = window.setTimeout(() => setShot(null), 4500);
    return () => { window.clearTimeout(t); URL.revokeObjectURL(shot.url); };
  }, [shot]);

  const handleCycleCamera = useCallback(() => {
    setCameraPreset((prev) => {
      const order: CameraPreset[] = ['chase', 'driver', 'aerial'];
      const next = order[(order.indexOf(prev) + 1) % order.length];
      cameraPresetRef.current = next;
      worldRef.current?.setCameraPreset(next);
      return next;
    });
  }, []);

  const handleTouchSteer = useCallback((v: number) => { controlsRef.current.steer = v; }, []);

  const handleTouchControl = useCallback(
    (key: Exclude<keyof ControlInput, 'steer'>, active: boolean) => {
      controlsRef.current[key] = active;
    },
    []
  );

  // Mando (Gamepad API): stick izq. = dirección analógica; RT/LT = acelerar/frenar; B = freno de mano; X = reparar; Y = cámara; LB = lluvia; RB = radio; Start = menú; Back = reiniciar; cruceta arriba = modo foto
  // En el modo foto: stick der. = girar; stick izq. = desplazar; RT/LT = acercar/alejar; RB/LB = zoom; A = hacer la foto; Y = opciones; B, Start o cruceta arriba = salir
  const padRef = useRef<ControlInput>({ throttle: false, brake: false, left: false, right: false, handbrake: false, steer: 0, ascend: false, descend: false });
  const padPrev = useRef<boolean[]>([]);
  const actionsRef = useRef<Record<number, () => void>>({});
  actionsRef.current = phase === 'photo'
    ? { 0: () => void shootPhoto(), 1: exitPhoto, 3: () => setPhotoBar((b) => !b), 9: exitPhoto, 12: exitPhoto }
    : { 3: handleCycleCamera, 2: handleRepair, 4: handleToggleRain, 5: handleRadio, 9: toggleMenu, 8: handleReset, 12: enterPhoto };
  const pollPad = useCallback(() => {
    const pad = Array.from(navigator.getGamepads?.() ?? []).find((g) => g && g.connected);
    const p = padRef.current;
    if (!pad) { p.throttle = p.brake = p.handbrake = p.ascend = p.descend = false; p.steer = 0; return false; }
    const dz = (v: number) => (Math.abs(v) < 0.12 ? 0 : (v - Math.sign(v) * 0.12) / 0.88);
    p.steer = Math.max(-1, Math.min(1, dz(pad.axes[0] ?? 0) + ((pad.buttons[15]?.pressed ? 1 : 0) - (pad.buttons[14]?.pressed ? 1 : 0))));
    p.throttle = (pad.buttons[7]?.value ?? 0) > 0.1 || !!pad.buttons[0]?.pressed;
    p.brake = (pad.buttons[6]?.value ?? 0) > 0.1;
    p.handbrake = !!pad.buttons[1]?.pressed;
    p.ascend = (pad.axes[3] ?? 0) < -0.5; p.descend = (pad.axes[3] ?? 0) > 0.5;          // stick derecho: sube y baja el helicóptero
    const m = padMove.current;
    m.turn = dz(pad.axes[2] ?? 0); m.tilt = -dz(pad.axes[3] ?? 0); m.side = dz(pad.axes[0] ?? 0); m.lift = -dz(pad.axes[1] ?? 0);
    m.dolly = (pad.buttons[7]?.value ?? 0) - (pad.buttons[6]?.value ?? 0); m.zoom = (pad.buttons[5]?.pressed ? 1 : 0) - (pad.buttons[4]?.pressed ? 1 : 0);
    const prev = padPrev.current, act = actionsRef.current;
    for (let i = 0; i < pad.buttons.length; i++) {
      const down = !!pad.buttons[i]?.pressed;
      if (down && !prev[i]) act[i]?.();
      prev[i] = down;
    }
    return true;
  }, []);

  // Keyboard controls (WASD / Arrow keys + Space + shortcuts)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const code = e.code;
      if (phaseRef.current === 'photo') {
        if (code === 'Escape' || (code === 'KeyO' && !e.repeat)) { exitPhoto(); return; }
        if (e.target instanceof HTMLInputElement) return;                                            // con el teclado en una barra, las flechas son suyas
        if (PHOTO_KEYS[code]) { photoHeld.current.add(code); e.preventDefault(); }
        else if ((code === 'Space' || code === 'Enter') && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); if (!e.repeat) void shootPhoto(); }
        else if (e.repeat) return;
        else if (code === 'KeyH') setPhotoBar((b) => !b);
        else if (code === 'KeyR') worldRef.current?.resetPhoto();
        else if (code === 'KeyV') handleToggleRain();
        else if (code === 'Digit1' || code === 'Digit2' || code === 'Digit3') applyAtmosphereMode(code === 'Digit1' ? 'sunset' : code === 'Digit2' ? 'night' : 'day');
        return;
      }
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (code === 'KeyW' || code === 'ArrowUp') {
        controlsRef.current.throttle = true;
        e.preventDefault();
      } else if (code === 'KeyS' || code === 'ArrowDown') {
        controlsRef.current.brake = true;
        e.preventDefault();
      } else if (code === 'KeyA' || code === 'ArrowLeft') {
        controlsRef.current.left = true;
        e.preventDefault();
      } else if (code === 'KeyD' || code === 'ArrowRight') {
        controlsRef.current.right = true;
        e.preventDefault();
      } else if (code === 'Space') {
        controlsRef.current.handbrake = true;
        e.preventDefault();
      } else if (code === 'ShiftLeft' || code === 'ShiftRight') {
        controlsRef.current.descend = true;              // Mayús: baja el helicóptero
      } else if (code === 'KeyG' && !e.repeat) {
        handleHeli();                                    // G: helicóptero ↔ coche
      } else if (code === 'Escape' && !e.repeat) {
        toggleMenu();
      } else if (code === 'KeyR' && !e.repeat) {
        handleReset();
      } else if (code === 'KeyF' && !e.repeat) {
        handleRepair();                                  // F: repara el coche (parado)
      } else if (code === 'KeyV' && !e.repeat) {
        handleToggleRain();                              // V: lluvia sí/no
      } else if (code === 'KeyN' && !e.repeat) {
        handleRadio();                                   // N: radio (cambia de emisora)
      } else if (code === 'KeyC' && !e.repeat) {
        handleCycleCamera();
      } else if (code === 'KeyQ' && !e.repeat) {
        qualityRef.current?.cycle();                   // Q: cambia la calidad gráfica (0 máx … 4 mín) y desactiva la automática
      } else if (code === 'KeyP' && !e.repeat) {
        perfRef.current?.toggle();                     // contador de rendimiento
      } else if (code === 'KeyO' && !e.repeat) {
        enterPhoto();                                      // O: modo foto
      } else if (code === 'KeyH' && !e.repeat) {
        setDockCollapsed((prev) => !prev);
      } else if (code === 'KeyM' && !e.repeat) {
        setMapOpen((o) => !o);                              // M: mapa grande
      } else if (code === 'KeyJ' && !e.repeat) {
        setMissionsOpen((o) => !o);                        // J: misiones
      } else if (code === 'KeyL' && !e.repeat) {
        setPlacesOpen((o) => !o);                          // L: lista de lugares
      } else if (code === 'KeyT' && !e.repeat) {
        const w = worldRef.current;                       // T: tráfico y peatones sí/no
        if (w) { const on = !w.traffic.enabled; w.traffic.enabled = on; w.peds.enabled = on; w.cyclists.enabled = on; w.trams.enabled = on; }
      } else if (code === 'Digit1' && !e.repeat) {
        applyAtmosphereMode('sunset');
      } else if (code === 'Digit2' && !e.repeat) {
        applyAtmosphereMode('night');
      } else if (code === 'Digit3' && !e.repeat) {
        applyAtmosphereMode('day');
      } else if (code === 'Digit4' && !e.repeat) {
        handleToggleClock();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const code = e.code;
      photoHeld.current.delete(code);
      if (code === 'KeyW' || code === 'ArrowUp') {
        controlsRef.current.throttle = false;
      } else if (code === 'KeyS' || code === 'ArrowDown') {
        controlsRef.current.brake = false;
      } else if (code === 'KeyA' || code === 'ArrowLeft') {
        controlsRef.current.left = false;
      } else if (code === 'KeyD' || code === 'ArrowRight') {
        controlsRef.current.right = false;
      } else if (code === 'Space') {
        controlsRef.current.handbrake = false;
      } else if (code === 'ShiftLeft' || code === 'ShiftRight') {
        controlsRef.current.descend = false;
      }
    };

    const onBlur = () => {
      photoHeld.current.clear();
      controlsRef.current = {
        throttle: false,
        brake: false,
        left: false,
        right: false,
        handbrake: false,
        reverse: false,
        descend: false,
      };
    };

    window.addEventListener('keydown', onKeyDown, { passive: false });
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [applyAtmosphereMode, enterPhoto, exitPhoto, handleCycleCamera, handleHeli, handleReset, handleToggleClock, handleToggleRain, shootPhoto, toggleMenu]);

  // Escena Three.js propia (mundo .glb + coche + colisiones) y bucle de juego
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const world = new WorldScene(container, initialPaint, atmosphereRef.current, isSoftwareGl);
    worldRef.current = world;
    world.onMode = (m) => { setAmbient(m); if (!world.clock.travelling) setAtmosphere(m); };
    world.onRedLight = () => showToast('🚦 Te has saltado un semáforo en rojo');
    world.onPolice = (e) => {
      if (e) missionPoliceRef.current = e;
      if (e === 'busted') { showToast('🚓 ¡Te han detenido! Multa y a seguir'); const st = carStateRef.current; st.speedMps = 0; }
      else if (e === 'escaped') showToast('🚓 Has despistado a la policía');
    };
    world.setCameraPreset(cameraPresetRef.current);
    (window as unknown as { __world?: WorldScene }).__world = world;

    const canvas = world.renderer.domElement;
    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      setWebglLost(true);
    };
    const onContextRestored = () => setWebglLost(false);
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);

    let disposed = false;
    const startPos = toLocal(carStateRef.current.lat, carStateRef.current.lng);
    world
      .init(import.meta.env.BASE_URL, startPos.x, startPos.z)
      .then(async () => {
        if (disposed) return;
        const inMenu = phaseRef.current === 'menu';
        if (!inMenu) { await warmCockpit(); await world.prepareRest(); if (disposed) return; }      // con un enlace directo el juego se ve en cuanto está listo
        // si el punto de salida cae dentro de un edificio, lo saca
        world.collision?.resolve(carStateRef.current);
        tileHealthRef.current = { status: 'ready', text: 'Mundo 3D OK' };
        loadRadars(import.meta.env.BASE_URL).then((rs) => { if (disposed) return; radarRef.current = new RadarWatcher(rs); world.scene.add(buildRadarProps(rs)); });   // con el relieve ya cargado (cota del poste)
        setMapReady(true);
        if (inMenu) void warmCockpit().then(() => world.prepareRest());                               // en el menú no hace falta esperar: queda la cuenta atrás por delante
      })
      .catch((err) => {
        console.warn('[Alicante GT] Error cargando el mundo 3D:', err);
        tileHealthRef.current = { status: 'error', text: 'Error cargando el mundo' };
        world.drawing = true;
        setMapReady(true);
      });

    let frameId = 0;
    let lastTime = performance.now();
    let acc = 0;                                                   // tiempo pendiente de simular (física a paso fijo)
    const perf = new PerfHud(new URLSearchParams(window.location.search).get('fps') === '1');
    perfRef.current = perf;
    perf.setGpu(world.gpuName());
    const qParam = new URLSearchParams(window.location.search).get('q');                 // ?q=0..4 fija la calidad y desactiva la automática
    const autoQ = new AutoQuality(qParam === null, performance.now());
    qualityRef.current = {
      cycle: () => { autoQ.enabled = false; const nq = ((worldRef.current?.quality ?? 0) + 1) % 7; worldRef.current?.setQuality(nq); perf.setNote(`calidad ${nq} (manual)`); },
    };
    if (qParam !== null) { const q0 = Math.max(0, Math.min(6, Number(qParam) || 0)); world.setQuality(q0); perf.setNote(`calidad ${q0} (fija)`); }
    else { const qs = world.suggestQuality(); if (qs > 0) { world.setQuality(qs); perf.setNote(`calidad ${qs} (inicial según equipo; sube sola si hay margen)`); } }
    let lastHudUpdate = 0;
    let lastCrash = 0;
    const debugCar = new URLSearchParams(window.location.search).get('debug') === '1';

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const rawMs = now - lastTime;
      const dt = Math.min(Math.max(rawMs / 1000, 0.001), 0.1);
      lastTime = now;

      const state = carStateRef.current;
      const ph = phaseRef.current;
      if (debugCar) (window as unknown as { __car: unknown }).__car = state;
      if (debugCar) (window as unknown as { __mission: unknown }).__mission = missionRef.current;                       // solo ?debug=1: estado del coche para pruebas
      const live = ph === 'racing' || ph === 'free';
      let input = live ? controlsRef.current : NO_INPUT;
      const hasPad = pollPad();
      if (hasPad && live) {                                        // mando: se suma al teclado y al táctil
        const c = controlsRef.current, pd = padRef.current;
        input = { throttle: c.throttle || pd.throttle, brake: c.brake || pd.brake, left: c.left, right: c.right, handbrake: c.handbrake || pd.handbrake, reverse: c.reverse, steer: Math.abs(pd.steer ?? 0) > 0.02 ? pd.steer : c.steer, ascend: pd.ascend, descend: c.descend || pd.descend };
      }

      if (ph === 'photo') {                                 // modo foto: solo se mueve la cámara
        const m = still(), pd = padMove.current;
        for (const k of photoHeld.current) { const [axis, v] = PHOTO_KEYS[k]; m[axis] += v; }
        if (hasPad) for (const k of Object.keys(m) as (keyof PhotoMove)[]) m[k] += pd[k];
        world.movePhoto(m, dt);
      } else if (ph !== 'menu') {                           // en el menú el coche queda congelado
        acc += dt;                                                  // física a paso fijo (1/120 s): mismo comportamiento con 30, 60 o 144 fps y sin dar saltos cuando un fotograma se alarga
        let n = 0, touch = 0;
        if (heliWantRef.current && !state.heli) { const l0 = toLocal(state.lat, state.lng); state.heli = createHeli(heightAt(l0.x, l0.z) + (world.collision?.roofAt(l0.x, l0.z) ?? 0)); }
        else if (!heliWantRef.current && state.heli) state.heli = undefined;
        if (state.heli) {                                   // helicóptero: Espacio / stick derecho arriba sube; Mayús, «Bajar» o stick abajo baja
          const hin = { ...input, up: input.handbrake || !!input.ascend, down: !!input.descend || !!input.reverse };
          const floorAt = (x: number, z: number) => Math.max(heightAt(x, z), 0.1) + (world.collision?.roofAt(x, z) ?? 0);
          while (acc >= PHYS_STEP && n < 10) { touch = Math.max(touch, stepHeli(state, hin, PHYS_STEP, floorAt, heightAt)); acc -= PHYS_STEP; n++; }
        } else while (acc >= PHYS_STEP && n < 10) { stepCarPhysics(state, input, PHYS_STEP); acc -= PHYS_STEP; n++; }
        if (n >= 10) acc = 0;
        if (!state.heli) {                                                   // polvo: ~25 km de conducción lo dejan sucio; la lluvia lo va lavando
          const sp = Math.abs(state.speedMps), wet = worldRef.current?.isRaining ?? false;
          state.dirt = Math.max(0, Math.min(1, (state.dirt ?? 0) + sp * dt / 25000 - (wet ? dt * (0.004 + sp * 0.0006) : 0)));
        }
        if (world.police.stars !== starsRef.current) { starsRef.current = world.police.stars; setStars(starsRef.current); }
        audioRef.current?.siren(world.police.nearest);
        audioRef.current?.heli(!!state.heli, state.heli?.rotor ?? 0, state.heli && (input.handbrake || input.throttle || input.ascend) ? 1 : 0);
        audioRef.current?.setTunnel(world.tunnelK);
        { const l = toLocal(state.lat, state.lng); audioRef.current?.ambience(dt, l.x, l.z, world.isRaining); audioRef.current?.tram(world.trams.sound()); }
        {                                                   // radares fijos: aviso previo y flash + multa al pasar rápido
          const l = toLocal(state.lat, state.lng), ev = state.heli ? null : radarRef.current?.update(l.x, l.z, state.speedKmh, state.headingDeg, performance.now() / 1000);
          if (ev?.kind === 'warn') showToast(`📷 Radar en ${Math.round(ev.dist / 10) * 10} m · límite ${ev.limit} km/h`);
          else if (ev?.kind === 'flash') { setFlashKey((k) => k + 1); addMoney(-100); showToast(`📸 ¡Radar! ${ev.speed} km/h en zona de ${ev.limit} · multa −100 €`); }
        }
        const rp = repairRef.current;
        if (rp) {                                           // reparación en curso: baja el daño linealmente; si el coche arranca, se cancela
          const r = stepRepair(rp, state, dt);
          if (r === 'cancelled') { repairRef.current = null; showToast('Reparación cancelada'); }
          else if (r === 'done') { repairRef.current = null; showToast('Coche reparado y limpio ✔'); }
        }
        if (state.heli) {                                   // helicóptero: fachadas más altas que él y aterrizajes bruscos (los coches y el tranvía quedan debajo)
          const H = state.heli, l = toLocal(state.lat, state.lng);
          const hit = world.collision?.resolveHeli(state, H.y - heightAt(l.x, l.z)) ?? 0;
          const land = touch > HARD_LANDING ? Math.min(1, 0.3 + (touch - HARD_LANDING) / 6) : 0;
          const force = Math.max(hit, land);
          if (force > 0.12) {
            state.shake = Math.min(1, Math.max(state.shake, force));
            if (now - lastCrash > 350) { lastCrash = now; audioRef.current?.impact(force); addCrashDamage(state, 0, 0, force); }
          }
        } else {
        const lat0 = state.lat, lng0 = state.lng, vPre = Math.abs(state.speedMps);          // velocidad ANTES del choque: la colisión la frena y el golpe se mide con la de antes
        const v0 = state.speedMps;
        const impact = Math.max(world.collision?.resolve(state, world.carRel(state)) ?? 0, world.traffic.collide(state, v0, world.carY), world.trams.collide(state, world.carY), world.deckClamp(state), world.trenchClamp(state));
        const hard = impact > 0.25 && vPre > 4;
        if (hard) {
          const force = impact * Math.min(vPre / 25, 1);
          state.shake = Math.min(1, Math.max(state.shake, force));
          if (now - lastCrash > 350) {
            world.police.report(1); lastCrash = now; audioRef.current?.impact(force);
            addCrashDamage(state, (state.lat - lat0) * 111320, (state.lng - lng0) * 111320 * Math.cos(state.lat * Math.PI / 180), force);
          }
        }
        audioRef.current?.scrape(!hard && impact > 0.005 && vPre > 3 ? Math.min(1, vPre / 25) : 0);
        }
      }
      {                                                     // misión activa
        const mi = missionRef.current;
        if (mi && ph === 'free' && !state.heli) {                      // en helicóptero la misión queda en pausa (no vale volar por encima del tráfico)
          const acc = dt > 0 ? (state.speedMps - prevSpeedRef.current) / dt : 0; prevSpeedRef.current = state.speedMps;
          const pev = missionPoliceRef.current; missionPoliceRef.current = null;
          const prevTarget = mi.target;
          const ev = stepMission(mi, { lat: state.lat, lng: state.lng, speedKmh: state.speedKmh, damage: state.damage, accel: acc }, dt * 1000, { stars: world.police.stars, ev: pev });
          if (ev) {
            if (ev.type === 'done') { addMoney(ev.reward); showToast(`✅ ${ev.msg} · +${ev.reward} €`); endMission(); }
            else if (ev.type === 'fail') { addMoney(-ev.penalty); showToast(`❌ ${ev.msg}${ev.penalty ? ` · −${ev.penalty} €` : ''}`); endMission(); }
            else { showToast(ev.msg); if (mi.target !== prevTarget) setMissionTarget(mi); }
          }
        }
      }
      const dest = sessionRef.current?.dest ?? null;
      if (ph === 'racing' && dest && distM(state.lat, state.lng, dest.la, dest.lo) < FINISH_R) {
        const timeMs = now - raceRef.current.tStart;
        const key = routeKey(sessionRef.current!) + (state.heli ? ':heli' : '');                    // los tiempos en helicóptero van aparte
        const prevBest = loadBest(key);
        const record = saveBest(key, timeMs);
        phaseRef.current = 'finished'; setPhaseState('finished');
        setFinish({ timeMs, bestMs: record ? timeMs : prevBest, record });
        setChrono((c) => ({ ...c, ms: timeMs, dist: 0 }));
      }

      if (audioRef.current && ph !== 'photo') {
        audioRef.current.update(state.rpm, state.speedKmh, state.driftIntensity, input.throttle, { latAccel: state.latAccel, braking: state.brakeIntensity, damage: state.damage, gear: state.gear });
      }

      world.covered = ph === 'menu';
      world.render(state, dt);
      perf.frame(now, rawMs, world.perfInfo());
      // calidad adaptativa: si los fotogramas van lentos de forma sostenida y sin cargar teselas, baja un nivel (y sube si hay margen)
      if (ph !== 'menu' && ph !== 'photo' && !document.hidden && world.drawing) {
        const ch = autoQ.update(rawMs, now, world.quality, world.isStreaming());
        if (ch) { world.setQuality(ch.quality); perf.setNote(ch.note); }
      }

      // HUD de React a ~20 Hz
      if (now - lastHudUpdate > 100) {
        lastHudUpdate = now;
        if (phaseRef.current === 'racing' && dest) {
          let rel = bearingTo(state.lat, state.lng, dest.la, dest.lo) - state.headingDeg;
          rel = ((rel + 540) % 360) - 180;
          setChrono({ ms: now - raceRef.current.tStart, dist: distM(state.lat, state.lng, dest.la, dest.lo), rel });
        }
        { const mi = missionRef.current; if (mi) setMissionHud({ m: { ...mi }, dist: mi.target ? distM(state.lat, state.lng, mi.target.la, mi.target.lo) : 0, rel: mi.target ? relBearing(state, mi.target) : 0 }); }
        setTelemetry({
          speedKmh: state.speedKmh,
          gear: state.gear,
          rpm: state.rpm,
          isBraking: state.isBraking,
          isDrifting: state.isDrifting,
          zoneName: (() => {
            const zone = getNearestAlicanteZone(state.lat, state.lng);
            const pl = toLocal(state.lat, state.lng);
            const street = world.streetAt(pl.x, pl.z);
            return (placeRef.current = street ? `${street} · ${zone}` : zone);
          })(),
          headingDeg: state.headingDeg,
          lat: state.lat,
          lng: state.lng,
          tilesStatus: tileHealthRef.current.status,
          tileStatusText: tileHealthRef.current.text,
          damage: state.damage,
          hour: world.clock.running ? clockText(world.clock.hour, 5) : undefined,
          altM: state.heli ? Math.max(0, Math.round(state.heli.y - heightAt(toLocal(state.lat, state.lng).x, toLocal(state.lat, state.lng).z))) : undefined,
        });
      }

      frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);

    const readyTimer = window.setTimeout(() => { world.drawing = true; setMapReady(true); }, 15000);

    return () => {
      disposed = true;
      perfRef.current?.dispose();
      window.clearTimeout(readyTimer);
      cancelAnimationFrame(frameId);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      audioRef.current?.dispose();
      audioRef.current = null;
      world.dispose();
      worldRef.current = null;
    };
  }, []);

  const driverView = phase !== 'menu' && phase !== 'photo' && cameraPreset === 'driver' && !heliMode;
  return (
    <main
      className="relative h-full w-full overflow-hidden"
      style={{ background: getSkyBackdropCss(ambient) }}
    >
      {/* Viewport WebGL (Three.js) */}
      <div
        ref={mapContainerRef}
        className="h-full w-full"
        aria-label="Alicante en 3D con coche deportivo"
      />

      {/* Polished Initialization Scrim */}
      <div
        className={`pointer-events-none fixed inset-0 z-30 flex flex-col items-center justify-center bg-[#090d16] transition-opacity duration-500 ${
          mapReady ? 'opacity-0' : 'opacity-100'
        }`}
      >
        <div className="text-center">
          <h2 className="font-display text-2xl font-bold tracking-tight text-white">
            GTA Gran Terreta Alicante
          </h2>
          <p className="mt-2 text-sm text-slate-400">
            Cargando Alicante en 3D…
          </p>
        </div>
      </div>

      {/* WebGL Context Loss Fallback */}
      {webglLost && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#090d16]/95 p-6">
          <div className="max-w-sm rounded-2xl border border-white/15 bg-[#101726] p-6 text-center shadow-2xl">
            <h2 className="font-display text-lg font-bold text-white">
              Contexto gráfico interrumpido
            </h2>
            <p className="mt-2 text-sm text-slate-300">
              El motor WebGL se ha reiniciado temporalmente. Recarga la vista para continuar conduciendo por Alicante.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400"
            >
              Recargar escena 3D
            </button>
          </div>
        </div>
      )}

      {/* Pantalla de inicio */}
      {phase === 'menu' && (
        <StartScreen
          config={config}
          onChange={setConfig}
          places={places}
          ready={mapReady}
          money={money}
          owned={owned}
          onBuy={buyModel}
          onBuyPaint={buyPaint}
          tuneLv={tuneLv}
          onBuyTune={buyTune}
          onStart={() => { void beginSession(config); }}
          onResume={canResume ? toggleMenu : undefined}
        />
      )}
      {countdown !== null && phase !== 'menu' && <Countdown value={countdown} />}
      {phase === 'racing' && sessionRef.current?.dest && (
        <RaceHud chronoMs={chrono.ms} destName={sessionRef.current.dest.n} distM={chrono.dist} relDeg={chrono.rel} onMenu={toggleMenu} />
      )}
      {phase === 'finished' && finish && sessionRef.current?.dest && (
        <FinishCard
          destName={sessionRef.current.dest.n}
          timeMs={finish.timeMs}
          bestMs={finish.bestMs}
          record={finish.record}
          onRetry={() => { const c = sessionRef.current; if (c) void beginSession(c); }}
          onMenu={() => { setFinish(null); setPhase('menu'); }}
        />
      )}

      {/* First-Person Sports Car Cockpit Overlay (Modo Conductor) */}
      {(driverView || cockpitWarm) && (
        <DriverCockpitOverlay
          warm={!driverView}
          carStateRef={carStateRef}
          controlsRef={controlsRef}
          paint={paint}
          atmosphere={ambient}
          telemetry={telemetry}
          dockCollapsed={dockCollapsed}
        />
      )}

      {phase !== 'menu' && (<>
      <p className="pointer-events-none fixed bottom-1 right-2 z-20 text-[10px] text-white/70 [text-shadow:0_1px_2px_rgba(0,0,0,0.8)]">
        Ortofoto © IGN · PNOA (CC BY 4.0) · Edificios © Catastro · Datos © colaboradores de OpenStreetMap · Relieve EU-DEM
      </p>

      {phase === 'photo' && worldRef.current && (
        <PhotoPanel
          world={worldRef.current}
          atmosphere={atmosphere}
          onAtmosphere={applyAtmosphereMode}
          raining={raining}
          onToggleRain={handleToggleRain}
          onShoot={() => { void shootPhoto(); }}
          busy={shooting}
          shot={shot}
          collapsed={!photoBar}
          onToggle={() => setPhotoBar((b) => !b)}
          onExit={exitPhoto}
        />
      )}
      {/* En el modo foto el panel no se desmonta, solo se oculta: al volver está como estaba */}
      <div className={phase === 'photo' ? 'hidden' : 'contents'}>
      {/* Semantic Motorsport HUD Overlay */}
      <button
        type="button"
        onClick={() => setPlacesOpen((o) => !o)}
        className="fixed right-3 top-3 z-30 flex items-center gap-1.5 rounded-lg border border-white/20 bg-[#0b1220]/80 px-2.5 py-1.5 text-xs font-medium text-slate-100 shadow-lg backdrop-blur hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
        title="Lugares: gasolineras, hospitales, estaciones… (L)"
      >
        <span aria-hidden="true">📍</span> Lugares
      </button>
      <button
        type="button"
        onClick={() => setMissionsOpen((o) => !o)}
        className="fixed right-3 top-12 z-30 flex items-center gap-1.5 rounded-lg border border-white/20 bg-[#0b1220]/80 px-2.5 py-1.5 text-xs font-medium text-slate-100 shadow-lg backdrop-blur hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
        title="Misiones: taxi, reparto, contrarreloj y huida (J)"
      >
        <span aria-hidden="true">🎯</span> Misiones <span className="font-telemetry text-emerald-300">{money} €</span>
      </button>
      <button
        type="button"
        onClick={enterPhoto}
        className="fixed right-3 top-[5.25rem] z-30 flex items-center gap-1.5 rounded-lg border border-white/20 bg-[#0b1220]/80 px-2.5 py-1.5 text-xs font-medium text-slate-100 shadow-lg backdrop-blur hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
        title="Modo foto: para la partida y coloca la cámara donde quieras (O)"
      >
        <span aria-hidden="true">📷</span> Foto
      </button>
      {missionHud && phase === 'free' && <MissionHud m={missionHud.m} distM={missionHud.dist} relDeg={missionHud.rel} stars={stars} onCancel={() => { endMission(); showToast('Misión cancelada'); }} />}
      <MissionPanel open={missionsOpen && phase === 'free'} money={money} onPick={startMission} onClose={() => setMissionsOpen(false)} />
      <MiniMap carStateRef={carStateRef} places={places} expanded={mapOpen} onToggle={() => setMapOpen((o) => !o)} onGo={goToPlace} targetRef={missionTargetRef} />
      <PlacesPanel open={placesOpen} places={places} from={{ lat: telemetry.lat, lng: telemetry.lng }} onClose={() => setPlacesOpen(false)} onGo={goToPlace} />

      <RacingHud
        telemetry={telemetry}
        atmosphere={clockOn ? null : atmosphere}
        ambient={ambient}
        onAtmosphereChange={applyAtmosphereMode}
        clockOn={clockOn}
        onToggleClock={handleToggleClock}
        paint={paint}
        onPaintChange={pickPaint}
        owned={owned}
        cameraPreset={cameraPreset}
        onCycleCamera={handleCycleCamera}
        currentLandmarkId={currentLandmarkId}
        onSelectLandmark={goToLandmark}
        audioEnabled={audioEnabled}
        onToggleAudio={handleToggleAudio}
        onReset={handleReset}
        onRepair={handleRepair}
        stars={stars}
        raining={raining}
        onToggleRain={handleToggleRain}
        dockCollapsed={dockCollapsed}
        onToggleDock={() => setDockCollapsed((prev) => !prev)}
        onTouchControl={handleTouchControl}
        onTouchSteer={handleTouchSteer}
        heli={heliMode}
      />
      </div>
      {stars > 0 && phase !== 'photo' && (
        <div role="status" aria-label={`Nivel de búsqueda ${stars}`} className="pointer-events-none fixed left-1/2 top-3 z-40 -translate-x-1/2 animate-pulse rounded-lg border border-red-400/50 bg-[#0b1220]/80 px-3 py-1 text-lg font-bold tracking-widest text-amber-300 shadow-lg backdrop-blur">
          {'★'.repeat(stars)}<span className="text-slate-600">{'★'.repeat(3 - stars)}</span> <span className="ml-1 text-xs font-medium tracking-normal text-red-300">POLICÍA</span>
        </div>
      )}
      {flashKey > 0 && <div key={flashKey} aria-hidden="true" className="pointer-events-none fixed inset-0 z-50 bg-white" style={{ animation: 'radarFlash 0.7s ease-out forwards' }} />}
      {toast && (
        <div role="status" className="pointer-events-none fixed left-1/2 top-16 z-40 -translate-x-1/2 rounded-lg border border-white/20 bg-[#0b1220]/85 px-4 py-2 text-sm font-medium text-slate-100 shadow-lg backdrop-blur">{toast}</div>
      )}
      </>)}
    </main>
  );
}
