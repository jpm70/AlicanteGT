import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCw, Smartphone } from 'lucide-react';

type Key = 'throttle' | 'brake' | 'handbrake' | 'reverse';

interface Props {
  onKey: (key: Key, active: boolean) => void;
  /** Dirección analógica de −1 (izquierda) a 1 (derecha); 0 = recto. */
  onSteer: (value: number) => void;
  /** Helicóptero: los botones pasan a Subir / Bajar / Atrás / Avanzar */
  heli?: boolean;
}

/** ¿Pantalla táctil como entrada principal? (móvil o tableta; el PC con ratón no entra). */
export function useCoarsePointer(): boolean {
  const [v, setV] = useState(() => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const m = matchMedia('(pointer: coarse)');
    const f = () => setV(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  return v;
}

/** Intenta pasar a pantalla completa y bloquear la orientación horizontal (Android/Chrome; iOS no lo permite). */
export function tryLandscape() {
  try {
    const el = document.documentElement;
    const p = !document.fullscreenElement && el.requestFullscreen ? el.requestFullscreen() : Promise.resolve();
    p.then(() => (screen.orientation as unknown as { lock?: (o: string) => Promise<void> }).lock?.('landscape')).catch(() => undefined);
  } catch { /* sin soporte: el aviso de girar basta */ }
}

const TRACK = 170;      // ancho útil del volante (px)
const KNOB = 64;

/** Volante: arrastre horizontal con muelle al centro y respuesta progresiva (fino cerca del centro, pleno en los extremos). */
function Wheel({ onSteer }: { onSteer: (v: number) => void }) {
  const [x, setX] = useState(0);              // −1..1 de la posición del pulgar
  const box = useRef<HTMLDivElement>(null);
  const id = useRef<number | null>(null);

  const apply = useCallback((clientX: number) => {
    const r = box.current!.getBoundingClientRect();
    const half = (r.width - KNOB) / 2;
    const raw = Math.max(-1, Math.min(1, (clientX - (r.left + r.width / 2)) / half));
    setX(raw);
    const dead = 0.06;
    const m = Math.abs(raw) < dead ? 0 : (Math.abs(raw) - dead) / (1 - dead);
    onSteer(Math.sign(raw) * Math.pow(m, 1.35));
  }, [onSteer]);

  const release = () => { id.current = null; setX(0); onSteer(0); };

  return (
    <div
      ref={box}
      role="slider"
      aria-label="Volante"
      aria-valuemin={-1} aria-valuemax={1} aria-valuenow={Number(x.toFixed(2))}
      className="relative touch-none select-none rounded-full border border-white/20 bg-[#0a0f1c]/80"
      style={{ width: TRACK + KNOB, height: KNOB + 16, touchAction: 'none' }}
      onPointerDown={(e) => { if (id.current !== null) return; id.current = e.pointerId; try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* puntero ya liberado */ } apply(e.clientX); }}
      onPointerMove={(e) => { if (e.pointerId === id.current) apply(e.clientX); }}
      onPointerUp={(e) => { if (e.pointerId === id.current) release(); }}
      onPointerCancel={(e) => { if (e.pointerId === id.current) release(); }}
    >
      <div className="pointer-events-none absolute left-1/2 top-1/2 h-1 -translate-x-1/2 -translate-y-1/2 rounded bg-white/15" style={{ width: TRACK }} />
      <div className="pointer-events-none absolute left-1/2 top-2 h-[calc(100%-16px)] w-px -translate-x-1/2 bg-white/20" />
      <div
        className="pointer-events-none absolute top-1/2 flex items-center justify-center rounded-full border border-amber-300/60 bg-amber-500/90 text-slate-950 shadow-lg"
        style={{ width: KNOB, height: KNOB, left: `calc(50% + ${x * (TRACK / 2)}px - ${KNOB / 2}px)`, transform: `translateY(-50%) rotate(${x * 70}deg)` }}
      >
        <RotateCw className="h-6 w-6" />
      </div>
    </div>
  );
}

function Pedal({ label, k, onKey, className }: { label: string; k: Key; onKey: Props['onKey']; className: string }) {
  const id = useRef<number | null>(null);
  const [on, setOn] = useState(false);
  const set = (a: boolean) => { setOn(a); onKey(k, a); };
  return (
    <button
      type="button"
      aria-label={label}
      className={`touch-none select-none rounded-2xl border font-display font-bold transition-colors ${className} ${on ? 'brightness-125 ring-2 ring-white/60' : ''}`}
      style={{ touchAction: 'none' }}
      onPointerDown={(e) => { if (id.current !== null) return; id.current = e.pointerId; try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* puntero ya liberado */ } set(true); }}
      onPointerUp={(e) => { if (e.pointerId === id.current) { id.current = null; set(false); } }}
      onPointerCancel={(e) => { if (e.pointerId === id.current) { id.current = null; set(false); } }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {label}
    </button>
  );
}

/** Mandos táctiles: volante analógico a la izquierda, pedales a la derecha. Solo en pantallas táctiles. */
export const TouchControls: React.FC<Props> = ({ onKey, onSteer, heli }) => {
  return (
    <div className="pointer-events-none flex items-end justify-between px-1 pb-16">
      <div className="pointer-events-auto"><Wheel onSteer={onSteer} /></div>
      <div className="pointer-events-auto flex items-end gap-2">
        <Pedal label={heli ? 'Subir' : 'Derrape'} k="handbrake" onKey={onKey} className="h-12 border-amber-400/40 bg-[#0a0f1c]/85 px-3 text-xs text-amber-300" />
        <Pedal label={heli ? 'Bajar' : 'Atrás'} k="reverse" onKey={onKey} className="h-12 border-sky-400/40 bg-[#0a0f1c]/85 px-3 text-xs text-sky-300" />
        <Pedal label={heli ? 'Atrás' : 'Freno'} k="brake" onKey={onKey} className="h-16 w-20 border-rose-400/40 bg-[#0a0f1c]/85 text-sm text-rose-300" />
        <Pedal label={heli ? 'Avanzar' : 'Gas'} k="throttle" onKey={onKey} className="h-24 w-24 border-amber-300/50 bg-amber-500 text-base text-slate-950" />
      </div>
    </div>
  );
};

/** Aviso a pantalla completa para girar el móvil a horizontal; se puede seguir en vertical. */
export const RotatePrompt: React.FC = () => {
  const coarse = useCoarsePointer();
  const [portrait, setPortrait] = useState(() => typeof matchMedia === 'function' && matchMedia('(orientation: portrait)').matches);
  const [skip, setSkip] = useState(() => { try { return sessionStorage.getItem('gt-portrait-ok') === '1'; } catch { return false; } });
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const m = matchMedia('(orientation: portrait)');
    const f = () => setPortrait(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  if (!coarse || !portrait || skip) return null;
  return (
    <div className="pointer-events-auto fixed inset-0 z-[100] flex flex-col items-center justify-center gap-5 bg-[#070b14]/92 px-8 text-center text-white" role="dialog" aria-label="Girar el móvil">
      <style>{'@keyframes gt-rot{0%,15%{transform:rotate(0)}55%,100%{transform:rotate(-90deg)}}'}</style>
      <Smartphone className="h-20 w-20 text-amber-400" style={{ animation: 'gt-rot 2.2s ease-in-out infinite' }} />
      <h2 className="font-display text-xl font-bold">Gira el móvil para conducir mejor</h2>
      <p className="max-w-xs text-sm text-slate-300">En horizontal ves más calle y los mandos (volante a la izquierda, pedales a la derecha) no tapan el parabrisas.</p>
      <button
        type="button"
        className="rounded-xl border border-white/25 px-5 py-2.5 text-sm font-semibold text-slate-200 active:bg-white/10"
        onClick={() => { try { sessionStorage.setItem('gt-portrait-ok', '1'); } catch { /* sin almacenamiento */ } setSkip(true); }}
      >
        Jugar así
      </button>
    </div>
  );
};
