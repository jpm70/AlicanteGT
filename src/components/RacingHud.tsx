import React from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Clock,
  MapPin,
  Moon,
  RotateCcw,
  Sun,
  Sunset,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { RotatePrompt, TouchControls, useCoarsePointer } from './TouchControls';
import { ALICANTE_LANDMARKS, CAR_PAINT_PRESETS } from '../game/constants';
import { isUnlocked } from '../game/missions';
import type {
  AtmosphereMode,
  CameraPreset,
  CarPaintPreset,
  HudTelemetry,
  LandmarkPreset,
} from '../types/game';

interface RacingHudProps {
  telemetry: HudTelemetry;
  /** El ambiente elegido (null: ninguno, el día avanza solo) y el que se ve ahora */
  atmosphere: AtmosphereMode | null;
  ambient: AtmosphereMode;
  clockOn: boolean;
  onToggleClock: () => void;
  onAtmosphereChange: (mode: AtmosphereMode) => void;
  paint: CarPaintPreset;
  onPaintChange: (paint: CarPaintPreset) => void;
  /** ids comprados: las pinturas de pago que falten salen con candado */
  owned: string[];
  cameraPreset: CameraPreset;
  onCycleCamera: () => void;
  currentLandmarkId: string;
  onSelectLandmark: (landmark: LandmarkPreset) => void;
  audioEnabled: boolean;
  onToggleAudio: () => void;
  onReset: () => void;
  onRepair: () => void;
  raining: boolean;
  stars?: number;
  onToggleRain: () => void;
  dockCollapsed: boolean;
  onToggleDock: () => void;
  onTouchControl: (key: 'throttle' | 'brake' | 'left' | 'right' | 'handbrake' | 'reverse', active: boolean) => void;
  onTouchSteer: (value: number) => void;
  /** Se pilota el helicóptero (cambia los mandos táctiles y la ayuda de teclas) */
  heli?: boolean;
}

const CAMERA_LABELS: Record<CameraPreset, string> = {
  chase: 'Persecución',
  driver: 'Conductor',
  aerial: 'Aérea',
};

const ATMOSPHERE_OPTIONS: Array<{
  id: AtmosphereMode;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'sunset', label: 'Atardecer Mediterráneo', shortLabel: 'Atardecer', icon: Sunset },
  { id: 'night', label: 'Noche Neón', shortLabel: 'Noche Neón', icon: Moon },
  { id: 'day', label: 'Día', shortLabel: 'Día', icon: Sun },
];

export const RacingHud: React.FC<RacingHudProps> = ({
  telemetry,
  atmosphere,
  ambient,
  clockOn,
  onToggleClock,
  onAtmosphereChange,
  paint,
  onPaintChange,
  owned,
  cameraPreset,
  onCycleCamera,
  currentLandmarkId,
  onSelectLandmark,
  audioEnabled,
  onToggleAudio,
  onReset,
  onRepair,
  raining,
  onToggleRain,
  dockCollapsed,
  onToggleDock,
  onTouchControl,
  onTouchSteer,
  heli,
}) => {
  const coarse = useCoarsePointer();
  const speedRounded = Math.round(telemetry.speedKmh);
  const rpmPct = Math.round(Math.min(1, Math.max(0.08, telemetry.rpm)) * 100);
  const headingRounded = String(Math.round(telemetry.headingDeg) % 360).padStart(3, '0');

  const handleCycleLandmark = () => {
    const idx = ALICANTE_LANDMARKS.findIndex((l) => l.id === currentLandmarkId);
    const next = ALICANTE_LANDMARKS[(idx + 1) % ALICANTE_LANDMARKS.length];
    onSelectLandmark(next);
  };

  const activeLandmark =
    ALICANTE_LANDMARKS.find((l) => l.id === currentLandmarkId) ?? ALICANTE_LANDMARKS[0];

  const isLightDay = ambient === 'day';

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-4 sm:p-5">
      {/* Top-Left Minimal Architectural Title & Unboxed Location Metadata */}
      <header className="flex items-start justify-between">
        <div
          className={`pointer-events-auto rounded-xl border px-4 py-2.5 transition-colors duration-200 ${
            isLightDay
              ? 'border-slate-900/12 bg-white/88 text-slate-900 shadow-lg'
              : 'border-white/12 bg-[#0a0f1c]/88 text-slate-100 shadow-xl'
          }`}
        >
          <div className="flex items-baseline gap-3">
            <h1 className="font-display text-lg font-bold tracking-tight whitespace-nowrap sm:text-xl">
              GTA Alicante
            </h1>
            <span
              className={`font-telemetry text-xs whitespace-nowrap ${
                isLightDay ? 'text-slate-600' : 'text-slate-400'
              }`}
            >
              {headingRounded}°
            </span>
          </div>
          <div
            className={`mt-0.5 flex items-center gap-2 text-xs [@media(max-height:500px)]:hidden ${
              isLightDay ? 'text-slate-600' : 'text-slate-400'
            }`}
          >
            <span className="max-w-[280px] truncate sm:max-w-[460px]">{telemetry.zoneName}</span>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap">Alicante</span>
          </div>
          <div
            className={`font-telemetry mt-1 flex items-center gap-2 text-[11px] [@media(max-height:500px)]:hidden ${
              isLightDay ? 'text-slate-600' : 'text-slate-400'
            }`}
          >
            <span className="whitespace-nowrap">
              {telemetry.lat.toFixed(4)}, {telemetry.lng.toFixed(4)}
            </span>
            {telemetry.damage > 0.04 && (
              <span className="flex items-center gap-1.5 whitespace-nowrap font-semibold text-red-500">
                · Daños {Math.round(telemetry.damage * 100)} %
                <button
                  type="button"
                  onClick={onRepair}
                  className="pointer-events-auto rounded border border-red-400/60 px-1.5 py-0.5 text-[10px] font-semibold text-red-400 hover:bg-red-500/20 focus-visible:outline-2 focus-visible:outline-amber-400"
                  title="Reparar el coche (F). Hay que estar parado; R reinicia la partida y también repara"
                >
                  🔧 Reparar (F)
                </button>
              </span>
            )}
            <span aria-hidden="true">·</span>
            <span
              className={`whitespace-nowrap ${
                telemetry.tilesStatus === 'error'
                  ? 'text-rose-400'
                  : telemetry.tilesStatus === 'ready'
                    ? isLightDay
                      ? 'text-emerald-700'
                      : 'text-emerald-400'
                    : ''
              }`}
            >
              {telemetry.tileStatusText}
            </span>
          </div>
        </div>
      </header>

      {/* Mandos táctiles: volante analógico + pedales (solo pantallas táctiles) */}
      {coarse ? <TouchControls onKey={onTouchControl} onSteer={onTouchSteer} heli={heli} /> : <div />}
      {coarse && <RotatePrompt />}

      {/* En pantallas táctiles el asa del panel es un icono pequeño en la esquina (centrado tapaba el parabrisas al girar el móvil) */}
      {coarse && (
        <button
          type="button"
          onClick={onToggleDock}
          aria-label={dockCollapsed ? 'Mostrar controles' : 'Ocultar controles'}
          title="Alternar panel (H)"
          className="pointer-events-auto fixed bottom-2 right-2 z-30 flex h-9 w-9 items-center justify-center rounded-full border border-white/20 bg-[#0a0f1c]/80 text-slate-200 active:bg-white/10"
        >
          {dockCollapsed ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>
      )}

      {/* Unified Collapsible Bottom Control Dock (Zero Center Occlusion) */}
      <div className="pointer-events-none fixed bottom-4 left-1/2 z-20 flex w-[min(940px,95vw)] -translate-x-1/2 flex-col items-center">
        {/* Collapse / Expand Handle */}
        <button
          type="button"
          onClick={onToggleDock}
          className={`${coarse ? 'hidden' : 'flex'} pointer-events-auto mb-1.5 items-center gap-1.5 rounded-lg border border-white/14 bg-[#0a0f1c]/90 px-3 py-1 text-xs font-medium text-slate-300 transition-colors hover:border-white/25 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400`}
          title="Alternar panel (H)"
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="h-3.5 w-3.5" />
              <span className="whitespace-nowrap">Mostrar controles</span>
            </>
          ) : (
            <>
              <ChevronDown className="h-3.5 w-3.5" />
              <span className="whitespace-nowrap">Ocultar controles</span>
            </>
          )}
        </button>

        {/* Main Dock Panel */}
        <div
          className={`pointer-events-auto w-full rounded-2xl border border-white/12 bg-[#0a0f1c]/92 px-4 py-3 text-slate-100 shadow-2xl transition-transform duration-200 ease-out ${
            dockCollapsed ? 'pointer-events-none translate-y-[120%] opacity-0' : 'translate-y-0 opacity-100'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
            {/* 1. Digital Speedometer, Gear & RPM Cluster */}
            <div className="flex items-center gap-4">
              <div className="flex items-baseline gap-1.5">
                <span className="font-display font-telemetry w-[3ch] text-right text-3xl font-bold leading-none tracking-tight text-white">
                  {speedRounded}
                </span>
                <span className="text-xs font-medium text-slate-400">km/h</span>
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2.5">
                  <span className="font-display font-telemetry flex h-6 w-6 items-center justify-center rounded-md border border-white/15 bg-white/8 text-xs font-bold text-amber-400">
                    {telemetry.gear}
                  </span>
                  <span className="text-xs font-medium text-slate-300 whitespace-nowrap">
                    {telemetry.altM !== undefined
                      ? `Altura ${telemetry.altM} m`
                      : telemetry.isDrifting
                      ? 'Derrape'
                      : telemetry.isBraking
                        ? 'Frenando'
                        : speedRounded > 130
                          ? 'Alta velocidad'
                          : 'En ruta'}
                  </span>
                </div>
                <div className="h-1.5 w-28 overflow-hidden rounded-full bg-white/10">
                  <div
                    className={`h-full transition-[width] duration-75 ${
                      telemetry.isDrifting
                        ? 'bg-amber-400'
                        : rpmPct > 84
                          ? 'bg-rose-500'
                          : 'bg-sky-400'
                    }`}
                    style={{ width: `${rpmPct}%` }}
                  />
                </div>
              </div>
            </div>

            {/* 2. Atmosphere Mode Switcher (Atardecer Mediterráneo / Noche Neón / Día) */}
            <div
              role="group"
              aria-label="Ambiente e iluminación"
              className="flex items-center gap-1 rounded-xl border border-white/10 bg-white/5 p-1"
            >
              {ATMOSPHERE_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = atmosphere === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onAtmosphereChange(opt.id)}
                    aria-pressed={active}
                    className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 ${
                      active
                        ? opt.id === 'sunset'
                          ? 'bg-amber-500 text-slate-950 font-semibold'
                          : opt.id === 'night'
                            ? 'bg-sky-400 text-slate-950 font-semibold'
                            : 'bg-white text-slate-950 font-semibold'
                        : 'text-slate-300 hover:bg-white/8 hover:text-white'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="hidden sm:inline">{opt.label}</span>
                    <span className="sm:hidden">{opt.shortLabel}</span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={onToggleClock}
                aria-pressed={clockOn}
                title="El día avanza solo: 24 horas en 24 minutos (4)"
                className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 ${
                  clockOn ? 'bg-emerald-400 text-slate-950 font-semibold' : 'text-slate-300 hover:bg-white/8 hover:text-white'
                }`}
              >
                <Clock className="h-3.5 w-3.5 shrink-0" />
                {clockOn && telemetry.hour ? <span className="font-telemetry">{telemetry.hour}</span> : <span>Auto</span>}
              </button>
            </div>

            {/* 3. Paint Swatches & Practical Driving Actions */}
            <div className="flex items-center gap-2">
              <div
                role="group"
                aria-label="Color de carrocería"
                className="hidden items-center gap-1.5 pr-1 lg:flex"
              >
                {CAR_PAINT_PRESETS.map((preset) => {
                  const selected = preset.id === paint.id, locked = !isUnlocked(preset, owned);
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => onPaintChange(preset)}
                      title={locked ? `${preset.label} · 🔒 ${preset.price} €` : preset.label}
                      aria-label={locked ? `Color ${preset.label}, bloqueado, ${preset.price} euros` : `Color ${preset.label}`}
                      aria-pressed={selected}
                      className={`h-5 w-5 rounded-full border transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 ${
                        selected
                          ? 'scale-110 border-white ring-2 ring-white/40'
                          : 'border-white/25 hover:scale-105'
                      }`}
                      style={{ backgroundColor: preset.css, opacity: locked ? 0.4 : 1 }}
                    />
                  );
                })}
              </div>

              <button
                type="button"
                onClick={handleCycleLandmark}
                title={`Cambiar punto de salida (${activeLandmark.name})`}
                className="flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/6 px-2.5 py-1.5 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0 transition-colors hover:bg-white/12 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
              >
                <MapPin className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span className="max-w-[110px] truncate">{activeLandmark.name}</span>
              </button>

              <button
                type="button"
                onClick={onCycleCamera}
                title="Cambiar modo de cámara: Persecución / Conductor / Aérea (C)"
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 ${
                  cameraPreset === 'driver'
                    ? 'border-amber-400/50 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                    : 'border-white/12 bg-white/6 text-slate-200 hover:bg-white/12 hover:text-white'
                }`}
              >
                <Camera className="h-3.5 w-3.5 shrink-0" />
                <span>{CAMERA_LABELS[cameraPreset]}</span>
              </button>

              <button
                type="button"
                onClick={onToggleAudio}
                aria-pressed={audioEnabled}
                title={audioEnabled ? 'Silenciar motor' : 'Activar sonido del motor'}
                className={`flex items-center justify-center rounded-lg border p-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 ${
                  audioEnabled
                    ? 'border-amber-400/40 bg-amber-500/20 text-amber-300'
                    : 'border-white/12 bg-white/6 text-slate-300 hover:bg-white/12 hover:text-white'
                }`}
              >
                {audioEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              </button>

              <button
                type="button"
                onClick={onToggleRain}
                aria-pressed={raining}
                title={raining ? 'Quitar la lluvia (V)' : 'Poner lluvia (V)'}
                className={`flex items-center justify-center rounded-lg border p-1.5 text-sm leading-none transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 ${
                  raining ? 'border-sky-400/50 bg-sky-500/25' : 'border-white/12 bg-white/6 hover:bg-white/12'
                }`}
              >
                <span aria-hidden="true" className="h-4 w-4 text-[13px]">🌧</span>
              </button>

              <button
                type="button"
                onClick={onReset}
                title="Reiniciar en Explanada de España (R)"
                className="flex items-center justify-center rounded-lg border border-white/12 bg-white/6 p-1.5 text-slate-300 transition-colors hover:bg-white/12 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Discreet Single-Line Keyboard Reference */}
          <div className="mt-2.5 hidden items-center justify-between border-t border-white/8 pt-2 text-[11px] text-slate-400 sm:flex">
            <span>{heli ? 'W/S: Adelante/atrás · A/D: Girar · Espacio: Subir · Mayús: Bajar · G: Volver al coche' : 'WASD o Flechas: Conducir · Espacio: Freno de mano y derrape · G: Helicóptero'}</span>
            <span>C: Cámara · 1 / 2 / 3: Ambiente · 4: El día avanza solo · R: Reiniciar · T: Tráfico · L: Lugares · J: Misiones · M: Mapa · O: Foto · H: Ocultar HUD</span>
          </div>
        </div>
      </div>
    </div>
  );
};
