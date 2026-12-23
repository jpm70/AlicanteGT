export type AtmosphereMode = 'sunset' | 'night' | 'day';

export type CameraPreset = 'chase' | 'driver' | 'aerial';

export interface CarPaintPreset {
  id: string;
  label: string;
  hex: number;
  css: string;
  caliperHex: number;
  underglowHex: number;
  /** precio en € de las pinturas premium (sin precio = gratis) */
  price?: number;
}

export interface LandmarkPreset {
  id: string;
  name: string;
  zone: string;
  lat: number;
  lng: number;
  bearing: number;
  /** Cámara con la que se llega al punto (por defecto, la actual). */
  camera?: CameraPreset;
}

export interface ControlInput {
  throttle: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  handbrake: boolean;
  /** Marcha atrás explícita (botón «Atrás» táctil): frena si aún va hacia delante y después retrocede con más empuje que el freno. */
  reverse?: boolean;
  /** Dirección analógica (táctil), de −1 a 1; si falta o es ~0 manda left/right. */
  steer?: number;
  /** Helicóptero: bajar (Mayús) y subir con el mando (stick derecho); en el teclado sube con Espacio (`handbrake`). */
  descend?: boolean;
  ascend?: boolean;
}

/** Cuánto patina cada rueda, de 0 a 1: delantera izquierda, delantera derecha, trasera izquierda, trasera derecha. */
export type TyreSlip = [number, number, number, number];

export interface CarState {
  lat: number;
  lng: number;
  /** Compass heading in degrees (0 = North, 90 = East, clockwise) */
  headingDeg: number;
  /** Forward speed in meters per second (negative when reversing) */
  speedMps: number;
  /** Absolute speed in km/h for HUD */
  speedKmh: number;
  /** Normalized RPM [0.12 .. 1.0] */
  rpm: number;
  /** Current gear string ('R', 'N', '1'..'6') */
  gear: string;
  /** Front wheel visual steering angle in radians */
  steerAngleRad: number;
  /** Accumulated wheel spin rotation in radians */
  wheelSpinRad: number;
  /** Dynamic lateral drift slip angle in radians */
  driftSlipRad: number;
  /** Suspension pitch (nose up/down) in radians */
  bodyPitchRad: number;
  /** Suspension roll (chassis lean) in radians */
  bodyRollRad: number;
  /** True when braking or handbraking */
  isBraking: boolean;
  /** True when actively sliding in a drift */
  isDrifting: boolean;
  /** Smoothly interpolated intensity [0..1] for brake lights */
  brakeIntensity: number;
  /** Smoothly interpolated intensity [0..1] for drift smoke */
  driftIntensity: number;
  /** Dirección analógica [-1..1]: sube y baja progresivamente con las teclas */
  steerCmd: number;
  /** Pedales suavizados (0..1): el acelerador y el freno suben y bajan con rampa, no de golpe. */
  throttleK: number;
  brakeK: number;
  /** Velocidad de guiñada (rad/s, + = giro a la derecha) */
  yawRate: number;
  /** Aceleración lateral (m/s², + = hacia la derecha) */
  latAccel: number;
  /** Sacudida de cámara por impactos [0..1] */
  shake: number;
  /** Daños acumulados por choques [0..1] (0 = como nuevo) */
  damage: number;
  /** Daño por zona [frente, cola, lado izquierdo, lado derecho], cada una de 0 a 1 (deformación de la carrocería) */
  dmgZ: [number, number, number, number];
  /** Suciedad y polvo acumulados al conducir [0..1]; la lluvia la lava y reparar también (opcional: el banco de pruebas no la usa) */
  dirt?: number;
  /** Lo que patina cada rueda en este paso (tyres.ts): marcas y humo */
  tyres?: TyreSlip;
  /** Solo cuando se pilota el helicóptero: altura, velocidades y estado del rotor (sin él, es un coche). */
  heli?: HeliState;
}

/** Estado de vuelo del helicóptero (x este, z sur, y arriba; m y m/s). */
export interface HeliState {
  /** Cota absoluta de los patines (m) */
  y: number;
  vx: number; vz: number; vy: number;
  yawRate: number;
  /** Morro abajo (+) o arriba (−), rad */
  pitch: number;
  /** Alabeo, rad (+ = ala derecha abajo) */
  roll: number;
  /** Vueltas del rotor [0..1]: arranca al subir al helicóptero */
  rotor: number;
  rotorAngle: number;
  tailAngle: number;
  /** Posado en el suelo, una azotea o el agua */
  landed: boolean;
}

export interface HudTelemetry {
  speedKmh: number;
  gear: string;
  rpm: number;
  isBraking: boolean;
  isDrifting: boolean;
  zoneName: string;
  headingDeg: number;
  lat: number;
  lng: number;
  tilesStatus: 'loading' | 'ready' | 'error';
  tileStatusText: string;
  damage: number;
  /** Altura sobre el terreno (m), solo en el helicóptero */
  altM?: number;
  /** Hora del juego («19:40»), solo cuando el día avanza solo */
  hour?: string;
}

/** Un sitio elegible como salida o meta. `b` = rumbo por defecto de salida (si lo tiene). */
/** `ax`: `b` es el eje de una calle (vale en cualquiera de sus dos sentidos). */
export interface PlaceRef { n: string; la: number; lo: number; b?: number; ax?: boolean; c?: string }

/** Lo que se elige en la pantalla de inicio. */
export interface RaceConfig {
  start: PlaceRef;
  /** Rumbo de salida en grados, o 'auto' (hacia la meta; sin meta, el del lugar). */
  bearing: number | 'auto';
  dest: PlaceRef | null;
  camera: CameraPreset;
  paintId: string;
  /** Modelo del coche: 'gt' (deportivo) o uno de calle (ver CAR_MODELS) */
  modelId?: string;
  atmosphere: AtmosphereMode;
  /** El día avanza solo durante la partida */
  clock?: boolean;
  traffic: boolean;
  audio: boolean;
}
