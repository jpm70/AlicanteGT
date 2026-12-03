import { Navigation, X } from 'lucide-react';
import { MISSION_INFO, type Mission, type MissionKind } from '../game/missions';
import { formatDist, formatTime } from '../game/race';

interface PanelProps { open: boolean; money: number; onPick: (k: MissionKind) => void; onClose: () => void }

/** Lista de misiones disponibles (tecla J). */
export function MissionPanel({ open, money, onPick, onClose }: PanelProps) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]" onKeyDown={(e) => e.stopPropagation()} onKeyUp={(e) => e.stopPropagation()}>
      <div role="dialog" aria-label="Misiones" className="max-h-[88vh] w-full max-w-md overflow-y-auto rounded-2xl border border-white/15 bg-[#0b1220]/95 p-5 text-white shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-bold">Misiones</h2>
          <div className="flex items-center gap-3">
            <span className="font-telemetry text-sm font-bold text-emerald-300">{money} €</span>
            <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded p-1 hover:bg-white/10"><X className="h-4 w-4" /></button>
          </div>
        </div>
        <p className="mt-1 text-xs text-slate-400">Empiezan desde donde estás. Con la misión en marcha, la baliza amarilla marca el objetivo.</p>
        <div className="mt-3 grid gap-2">
          {(Object.keys(MISSION_INFO) as MissionKind[]).map((k) => (
            <button key={k} type="button" onClick={() => onPick(k)} className="flex items-center gap-3 rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-left hover:bg-white/12 focus-visible:outline-2 focus-visible:outline-amber-400">
              <span className="text-2xl" aria-hidden="true">{MISSION_INFO[k].icon}</span>
              <span><span className="block text-sm font-bold">{MISSION_INFO[k].label}</span><span className="block text-[11px] text-slate-300">{MISSION_INFO[k].desc}</span></span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

interface HudProps { m: Mission; distM: number; relDeg: number; stars: number; onCancel: () => void }

/** Barra de misión activa: objetivo, distancia, flecha y tiempo restante. */
export function MissionHud({ m, distM, relDeg, onCancel }: HudProps) {
  const info = MISSION_INFO[m.kind];
  const left = m.limitMs ? Math.max(0, m.limitMs - m.stageMs) : null;
  const goal = m.kind === 'escape' ? 'Aléjate de los coches patrulla' : m.kind === 'tour' ? `Parada ${m.total - m.queue.length + 1}/${m.total}: ${m.target?.n}` : m.stage === 'pickup' ? (m.kind === 'urgencia' ? `Recoger al herido en ${m.target?.n}` : `Recoger en ${m.target?.n}`) : m.kind === 'checkpoints' ? `Punto ${m.total - m.queue.length + 1}/${m.total}` : m.kind === 'urgencia' ? `Hospital: ${m.target?.n}` : `Entregar en ${m.target?.n}`;
  return (
    <div className="pointer-events-none fixed left-1/2 top-[7rem] z-30 flex -translate-x-1/2 items-stretch gap-2">
      <div className="flex items-center gap-3 rounded-xl border border-amber-400/40 bg-[#0b1220]/85 px-4 py-2 text-white shadow-lg backdrop-blur">
        {m.target ? <Navigation className="h-5 w-5 text-amber-400 transition-transform duration-100" style={{ transform: `rotate(${relDeg}deg)` }} aria-label="Dirección del objetivo" /> : <span className="text-xl" aria-hidden="true">{info.icon}</span>}
        <div className="leading-tight">
          <div className="max-w-[46vw] truncate text-xs font-bold text-amber-300 sm:max-w-[320px]">{info.icon} {goal}</div>
          <div className="font-telemetry text-sm text-white">
            {m.target && <span>{formatDist(distM)}</span>}
            {left !== null && <span className={`${m.target ? 'ml-2 ' : ''}${left < 15000 ? 'text-red-400' : ''}`}>⏳ {formatTime(left).slice(0, 5)}</span>}
          </div>
          {m.target && m.kind !== 'checkpoints' && distM < 160 && <div className="text-[10px] font-medium text-emerald-300">{distM < 28 ? 'Frena: ya casi estás' : 'Para junto a la baliza amarilla (menos de 20 km/h)'}</div>}
        </div>
      </div>
      <button type="button" onClick={onCancel} className="pointer-events-auto rounded-xl border border-white/20 bg-[#0b1220]/85 px-3 text-[11px] font-medium text-slate-100 shadow-lg backdrop-blur hover:bg-white/15" title="Cancelar la misión (J para ver la lista)">Cancelar</button>
    </div>
  );
}
