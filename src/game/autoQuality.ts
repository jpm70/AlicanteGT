/** Calidad gráfica adaptativa: baja un nivel (o dos) si los fotogramas van lentos de forma sostenida y vuelve a subir si hay margen. 0 = máxima, 6 = mínima. */
export const MAX_QUALITY = 6;

export interface QualityChange { quality: number; note: string }

export class AutoQuality {
  private frames: number[] = [];
  private lastChange: number;
  private lastUp = 0;
  private backoff = 30000;                 // espera antes de volver a intentar subir; se duplica si al subir volvió a ir lento

  constructor(public enabled: boolean, now: number) { this.lastChange = now; }

  /** Registra un fotograma (rawMs) y devuelve el nuevo nivel si toca cambiarlo. `streaming`: hay teselas cargando (los picos no cuentan). */
  update(rawMs: number, now: number, quality: number, streaming: boolean): QualityChange | null {
    if (!this.enabled) return null;
    const f = this.frames;
    f.push(rawMs); if (f.length > 90) f.shift();
    const veryBad = f.length >= 30 && f.reduce((a, b) => a + b, 0) / f.length > 55;     // equipo muy justo: no esperes tanto
    if (!((f.length >= 90 || veryBad) && !streaming && now - this.lastChange > (veryBad ? 2000 : 4000))) return null;
    const sorted = [...f].sort((a, b) => a - b);
    const avg = sorted[Math.floor(sorted.length * 0.6)];                                // percentil 60: ignora los picos de carga, solo cuenta la lentitud sostenida
    if (avg > 38 && quality < MAX_QUALITY) {
      const q = Math.min(MAX_QUALITY, quality + (avg > 55 ? 2 : 1));
      if (now - this.lastUp < 12000) this.backoff = Math.min(240000, this.backoff * 2);
      this.lastChange = now; f.length = 0;
      return { quality: q, note: `calidad ${q} (auto ↓: ${avg.toFixed(0)} ms/fotograma)` };
    }
    if (avg < 24 && quality > 0 && f.length >= 90 && now - this.lastChange > this.backoff) {
      const q = quality - 1;
      this.lastChange = now; this.lastUp = now; f.length = 0;
      return { quality: q, note: `calidad ${q} (auto ↑: ${avg.toFixed(0)} ms/fotograma)` };
    }
    return null;
  }
}
