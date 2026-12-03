/** Contador de rendimiento en pantalla (tecla P, o ?fps=1): fps, tiempo de fotograma medio y peor, tirones, tareas largas del hilo principal y carga de la escena.
 *  Está pensado para medir en el equipo real del jugador y saber si los tirones vienen de la GPU, de cargar teselas o de otra cosa. */
export interface PerfExtra { calls: number; tris: number; geos: number; tex: number; tiles: number; loading: number; gpuMs: number; cpuMs: number }

export class PerfHud {
  private el: HTMLDivElement;
  private visible: boolean;
  private frames: { t: number; dt: number }[] = [];
  private longTasks: { t: number; d: number }[] = [];
  private lastText = 0;
  private note = '';
  private gpu = '';
  /** Nombre de la tarjeta gráfica (se muestra en la primera línea del contador). */
  setGpu(t: string) { this.gpu = t; }
  /** Línea de aviso (p. ej. «calidad 2 (auto)»). */
  setNote(t: string) { this.note = t; }
  constructor(initiallyVisible: boolean) {
    this.visible = initiallyVisible;
    this.el = document.createElement('div');
    this.el.style.cssText = 'position:fixed;right:12px;top:64px;z-index:60;pointer-events:none;font:11px/1.35 ui-monospace,Consolas,monospace;color:#d8f5d0;background:rgba(8,12,18,.78);border:1px solid rgba(255,255,255,.14);border-radius:8px;padding:6px 8px;white-space:pre;min-width:170px';
    this.el.style.display = this.visible ? 'block' : 'none';
    document.body.appendChild(this.el);
    try {
      const po = new PerformanceObserver((list) => { const now = performance.now(); for (const e of list.getEntries()) this.longTasks.push({ t: now, d: e.duration }); });
      po.observe({ entryTypes: ['longtask'] });
    } catch { /* sin soporte (Safari/Firefox antiguos): se omite */ }
  }
  toggle() { this.visible = !this.visible; this.el.style.display = this.visible ? 'block' : 'none'; }
  /** Llamar una vez por fotograma con el instante actual y la duración del fotograma anterior (ms). */
  frame(now: number, dtMs: number, extra: PerfExtra | null) {
    this.frames.push({ t: now, dt: dtMs });
    while (this.frames.length && now - this.frames[0].t > 3000) this.frames.shift();
    while (this.longTasks.length && now - this.longTasks[0].t > 10000) this.longTasks.shift();
    if (!this.visible || now - this.lastText < 250) return;
    this.lastText = now;
    const last1 = this.frames.filter((f) => now - f.t <= 1000);
    const fps = last1.length;
    const avg = this.frames.reduce((a, f) => a + f.dt, 0) / Math.max(1, this.frames.length);
    const worst = this.frames.reduce((a, f) => Math.max(a, f.dt), 0);
    const slow = this.frames.filter((f) => f.dt > 40).length;
    const lt = this.longTasks.length, ltMax = this.longTasks.reduce((a, l) => Math.max(a, l.d), 0);
    this.el.textContent =
      (this.gpu ? `${this.gpu}
` : '') +
      `${fps} fps · medio ${avg.toFixed(1)} ms\n` +
      `peor 3 s: ${worst.toFixed(0)} ms · >40 ms: ${slow}\n` +
      `tareas largas 10 s: ${lt}${lt ? ` (máx ${ltMax.toFixed(0)} ms)` : ''}\n` +
      (this.note ? `${this.note}
` : '') +
      (extra ? `GPU ${extra.gpuMs >= 0 ? extra.gpuMs.toFixed(1) + ' ms' : 'n/d'} · CPU (envío) ${extra.cpuMs.toFixed(1)} ms\n` : '') +
      (extra ? `llamadas ${extra.calls} · tris ${(extra.tris / 1000).toFixed(0)} k\ngeom ${extra.geos} · tex ${extra.tex}\nteselas ${extra.tiles}${extra.loading ? ` (cargando ${extra.loading})` : ''}` : '');
  }
  dispose() { this.el.remove(); }
}
