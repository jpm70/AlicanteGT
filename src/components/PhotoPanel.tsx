import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Aperture, Car, ChevronDown, ChevronUp, CloudRain, Grid3x3, Moon, RotateCcw, Sun, Sunset, X } from 'lucide-react';
import type { AtmosphereMode } from '../types/game';
import { dolly, FILTERS, lensMm, LIMITS, orbit } from '../game/photo';
import type { WorldScene } from '../world/WorldScene';
import { clockText, HOUR } from '../world/daytime';
import { useCoarsePointer } from './TouchControls';

interface Props {
  world: WorldScene;
  atmosphere: AtmosphereMode;
  onAtmosphere: (m: AtmosphereMode) => void;
  raining: boolean;
  onToggleRain: () => void;
  onShoot: () => void;
  busy: boolean;
  /** Última foto guardada (miniatura). */
  shot: { url: string; w: number; h: number } | null;
  collapsed: boolean;
  onToggle: () => void;
  onExit: () => void;
}

const HOURS: { id: AtmosphereMode; label: string; Icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'day', label: 'Día', Icon: Sun }, { id: 'sunset', label: 'Atardecer', Icon: Sunset }, { id: 'night', label: 'Noche', Icon: Moon },
];
const MM = [lensMm(LIMITS.wide), lensMm(LIMITS.tele)] as const;
const fovOf = (mm: number) => (2 * Math.atan(12 / mm) * 180) / Math.PI;
const RING = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400';
const CHIP = `flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${RING}`;
const chip = (on: boolean) => `${CHIP} ${on ? 'border-amber-400/60 bg-amber-500/25 text-amber-100' : 'border-white/12 bg-white/6 text-slate-200 hover:bg-white/12 hover:text-white'}`;

function Slider({ label, value, text, min, max, step, onChange, onReset }: { label: string; value: number; text: string; min: number; max: number; step: number; onChange: (v: number) => void; onReset?: () => void }) {
  return (
    <label className="flex min-w-[150px] flex-1 items-center gap-2 text-xs text-slate-300">
      <span className="shrink-0">{label}</span>
      <input
        type="range" min={min} max={max} step={step} value={value} aria-valuetext={text}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={(e) => e.currentTarget.blur()}                                               // si no, el teclado se quedaría en la barra y no movería la cámara
        onDoubleClick={onReset}
        className="h-6 min-w-0 flex-1 cursor-pointer accent-amber-400"
      />
      <span className="font-telemetry w-12 shrink-0 text-right text-slate-100">{text}</span>
    </label>
  );
}

/** Modo foto: superficie para mover la cámara (arrastrar, rueda, pellizco) y barra con las opciones y el disparador. */
export const PhotoPanel: React.FC<Props> = ({ world, atmosphere, onAtmosphere, raining, onToggleRain, onShoot, busy, shot, collapsed, onToggle, onExit }) => {
  const coarse = useCoarsePointer();
  const [, redraw] = useState(0);
  const [blur, setBlur] = useState(0);
  const [filter, setFilter] = useState(FILTERS[0].id);
  const [car, setCar] = useState(true);
  const [grid, setGrid] = useState(false);
  useEffect(() => {                                                                               // mientras la luz va de un ambiente a otro, la barra de la hora la sigue
    const t = window.setInterval(() => { if (world.clock.travelling) redraw((n) => n + 1); }, 100);
    return () => window.clearInterval(t);
  }, [world]);
  const [ring, setRing] = useState<{ x: number; y: number; n: number; text: string } | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const ptr = useRef(new Map<number, { x: number; y: number }>());
  const tap = useRef({ x: 0, y: 0, t: 0, far: false, slide: false });
  const cam = world.photo;

  useEffect(() => {                                                                               // con React la rueda no se puede frenar: la página haría zoom con Ctrl
    const el = stage.current; if (!el) return;
    const onWheel = (e: WheelEvent) => { e.preventDefault(); if (world.photo) dolly(world.photo, Math.exp(Math.max(-120, Math.min(120, e.deltaY)) * 0.0016)); };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [world]);
  useEffect(() => {
    if (!ring) return;
    const t = window.setTimeout(() => setRing(null), 1100);
    return () => window.clearTimeout(t);
  }, [ring]);

  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* puntero ya liberado */ }
    ptr.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    tap.current = { x: e.clientX, y: e.clientY, t: e.timeStamp, far: ptr.current.size > 1 || e.button !== 0, slide: e.button !== 0 || e.shiftKey };
  };
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const c = world.photo, P = ptr.current, a = P.get(e.pointerId);
    if (!c || !a) return;
    const dx = e.clientX - a.x, dy = e.clientY - a.y;
    if (P.size === 1) {
      if (tap.current.slide) world.panPhoto(-dx, dy);
      else { const k = (4.6 / (e.currentTarget.clientHeight || 1)) * Math.max(0.25, Math.min(1.2, c.fov / 62)); orbit(c, -dx * k, dy * k); }
    } else if (P.size === 2) {                                                                    // dos dedos: pellizcar acerca o aleja; mover los dos desplaza el encuadre
      const b = [...P.entries()].find(([id]) => id !== e.pointerId)![1], was = Math.hypot(a.x - b.x, a.y - b.y), now = Math.hypot(e.clientX - b.x, e.clientY - b.y);
      if (was > 8 && now > 8) dolly(c, was / now);
      world.panPhoto(-dx / 2, dy / 2);
    }
    P.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (Math.hypot(e.clientX - tap.current.x, e.clientY - tap.current.y) > 6) tap.current.far = true;
  };
  const up = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!ptr.current.delete(e.pointerId)) return;
    const t = tap.current;
    if (e.type !== 'pointerup' || t.far || e.timeStamp - t.t > 450 || blur <= 0) return;           // un toque enfoca lo que se ha tocado (solo tiene sentido con desenfoque)
    const r = e.currentTarget.getBoundingClientRect(), d = world.focusPhoto((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
    if (d !== null) setRing({ x: e.clientX, y: e.clientY, n: (ring?.n ?? 0) + 1, text: d >= 1000 ? 'lejos' : `${d < 10 ? d.toFixed(1).replace('.', ',') : Math.round(d)} m` });
  };
  /** Tras pulsar con el ratón o el dedo, el foco no se queda en el botón: si no, Espacio lo volvería a pulsar en vez de hacer la foto. */
  const letGo = useCallback((e: React.MouseEvent) => { if (e.detail > 0) (document.activeElement as HTMLElement | null)?.blur(); }, []);

  if (!cam) return null;
  const mm = Math.min(MM[1], Math.max(MM[0], lensMm(cam.fov))), h = world.clock.hour, hour = h < 5 ? HOUR.night : h;      // de 23:00 a 5:00 la luz es la misma
  return (
    <div onClick={letGo}>
      <div
        ref={stage} aria-label="Vista de la foto: arrastra para girar alrededor del coche"
        className="fixed inset-0 z-20 cursor-grab touch-none select-none active:cursor-grabbing"
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onContextMenu={(e) => e.preventDefault()}
      />
      {grid && (
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-20">
          {[1, 2].map((i) => <React.Fragment key={i}>
            <i className="absolute inset-y-0 w-px bg-white/45 shadow-[0_0_2px_rgba(0,0,0,0.7)]" style={{ left: `${(i * 100) / 3}%` }} />
            <i className="absolute inset-x-0 h-px bg-white/45 shadow-[0_0_2px_rgba(0,0,0,0.7)]" style={{ top: `${(i * 100) / 3}%` }} />
          </React.Fragment>)}
        </div>
      )}
      {ring && (
        <div key={ring.n} aria-hidden="true" className="pointer-events-none fixed z-30 -translate-x-1/2 -translate-y-1/2" style={{ left: ring.x, top: ring.y, animation: 'photoFocus 1.1s ease-out forwards' }}>
          <div className="h-16 w-16 rounded-md border-2 border-amber-300 shadow-[0_0_4px_rgba(0,0,0,0.6)]" />
          <p className="mt-1 text-center text-[11px] font-semibold text-amber-200 [text-shadow:0_1px_3px_rgba(0,0,0,0.9)]">{ring.text}</p>
        </div>
      )}

      {!collapsed && (
        <div className="pointer-events-none fixed left-3 top-3 z-30 max-w-[min(560px,70vw)] rounded-xl border border-white/12 bg-[#0a0f1c]/80 px-3.5 py-2 text-slate-100 shadow-xl">
          <h2 className="font-display text-sm font-bold">Modo foto</h2>
          <p className="mt-0.5 text-[11px] leading-snug text-slate-300 [@media(max-height:500px)]:hidden">
            {coarse
              ? 'Arrastra para girar, pellizca para acercar y usa dos dedos para desplazar.'
              : 'Arrastra para girar, rueda para acercar, botón derecho para desplazar. Con el teclado: flechas, W A S D, Q E y Z X. Espacio hace la foto.'}
            {blur > 0 && (coarse ? ' Toca algo para enfocarlo.' : ' Haz clic en algo para enfocarlo.')}
          </p>
        </div>
      )}
      <button type="button" onClick={onExit} title="Salir del modo foto (O o Esc)" className={`fixed right-3 top-3 z-30 flex items-center gap-1.5 rounded-lg border border-white/20 bg-[#0b1220]/80 px-3 py-2 text-xs font-medium text-slate-100 shadow-lg hover:bg-white/15 ${RING}`}>
        <X className="h-4 w-4" /> Salir
      </button>

      {shot && (
        <figure role="status" className="pointer-events-none fixed left-3 top-24 z-30 w-44 overflow-hidden rounded-xl border border-white/25 bg-[#0a0f1c]/90 shadow-2xl [@media(max-height:500px)]:top-14 [@media(max-height:500px)]:w-32">
          <img src={shot.url} alt="La foto que acabas de hacer" className="block w-full" />
          <figcaption className="px-2 py-1 text-[11px] text-slate-200">Foto guardada · {shot.w} × {shot.h}</figcaption>
        </figure>
      )}

      <div className="pointer-events-none fixed inset-x-0 bottom-6 z-30 flex justify-center px-3 max-sm:bottom-10 [@media(max-height:500px)]:bottom-4">
        <div className={`pointer-events-auto flex max-w-[min(1120px,96vw)] items-center gap-3 rounded-2xl px-3 py-2.5 text-slate-100 ${collapsed ? '' : 'border border-white/12 bg-[#0a0f1c]/90 shadow-2xl'}`}>
          {!collapsed && (
            <div className="flex min-w-0 flex-col gap-2">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] lg:flex-wrap">
                {HOURS.map(({ id, label, Icon }) => (
                  <button key={id} type="button" aria-pressed={atmosphere === id} onClick={() => onAtmosphere(id)} className={chip(atmosphere === id)}><Icon className="h-3.5 w-3.5" />{label}</button>
                ))}
                <button type="button" aria-pressed={raining} onClick={onToggleRain} className={chip(raining)}><CloudRain className="h-3.5 w-3.5" />Lluvia</button>
                <span aria-hidden="true" className="mx-1 h-5 w-px shrink-0 bg-white/15" />
                <button type="button" aria-pressed={car} onClick={() => { world.setPhotoCar(!car); setCar(!car); }} className={chip(car)}><Car className="h-3.5 w-3.5" />Coche</button>
                <button type="button" aria-pressed={grid} onClick={() => setGrid(!grid)} className={chip(grid)}><Grid3x3 className="h-3.5 w-3.5" />Cuadrícula</button>
                {world.photoFx && <span aria-hidden="true" className="mx-1 h-5 w-px shrink-0 bg-white/15" />}
                {world.photoFx && FILTERS.map((f) => (
                  <button key={f.id} type="button" aria-pressed={filter === f.id} title={f.id === 'bn' ? 'Blanco y negro' : undefined} onClick={() => { world.setPhotoFilter(f); setFilter(f.id); }} className={chip(filter === f.id)}>{f.label}</button>
                ))}
              </div>
              <div className="grid items-center gap-x-5 gap-y-1 sm:grid-cols-2 lg:grid-cols-4">
                <Slider label="Hora" text={clockText(hour, 5)} min={5} max={HOUR.night} step={1 / 12} value={hour} onChange={(v) => { world.setHour(v); redraw((n) => n + 1); }} />
                <Slider label="Objetivo" text={`${mm} mm`} min={Math.log(MM[0])} max={Math.log(MM[1])} step={0.01} value={Math.log(mm)} onChange={(v) => { cam.fov = Math.min(LIMITS.wide, Math.max(LIMITS.tele, fovOf(Math.exp(v)))); redraw((n) => n + 1); }} />
                <Slider label="Inclinación" text={`${Math.round(cam.roll)}°`} min={-LIMITS.roll} max={LIMITS.roll} step={1} value={cam.roll} onChange={(v) => { cam.roll = Math.abs(v) < 2 ? 0 : v; redraw((n) => n + 1); }} />
                {world.photoFx && <Slider label="Desenfoque" text={`${Math.round(blur * 100)} %`} min={0} max={1} step={0.01} value={blur} onChange={(v) => { world.setPhotoBlur(v); setBlur(v); }} />}
              </div>
            </div>
          )}
          <div className="flex shrink-0 flex-col items-center gap-1">
            <button type="button" onClick={onShoot} disabled={busy} title="Hacer la foto (Espacio)" aria-label="Hacer la foto" className={`flex h-14 w-14 items-center justify-center rounded-full border-4 border-white bg-amber-500 text-slate-950 shadow-lg transition-transform hover:scale-105 active:scale-95 disabled:opacity-60 ${RING}`}>
              <Aperture className="h-7 w-7" />
            </button>
          </div>
          <div className="flex shrink-0 flex-col gap-1.5">
            <button type="button" onClick={onToggle} title={collapsed ? 'Mostrar opciones (H)' : 'Ocultar opciones (H)'} aria-label={collapsed ? 'Mostrar opciones' : 'Ocultar opciones'} className={`flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-[#0a0f1c]/80 text-slate-200 hover:bg-white/15 ${RING}`}>
              {collapsed ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
            {!collapsed && (
              <button type="button" onClick={() => { world.resetPhoto(); redraw((n) => n + 1); }} title="Volver al encuadre inicial (R)" aria-label="Volver al encuadre inicial" className={`flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-[#0a0f1c]/80 text-slate-200 hover:bg-white/15 ${RING}`}>
                <RotateCcw className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
