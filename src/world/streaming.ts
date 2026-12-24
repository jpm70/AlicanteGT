/** Carga del mundo por zonas (teselas): reparto del trabajo en tramos cortos, orden en que se piden y descarga por adelantado. */

/**
 * Reparte un trabajo largo en tramos: `rest()` cede el hilo al navegador si se llevan más de `max` ms seguidos. La usan varias cargas a la vez y cada una espera su propio aviso:
 * con uno común, la segunda le quitaba el suyo a la primera, que se quedaba esperando para siempre (una zona de la ciudad que no aparecía, y las siguientes detrás de ella).
 */
export class Slicer {
  private start = 0;
  private readonly waiting: (() => void)[] = [];
  private channel: MessageChannel | null = null;
  /** Un solo tramo por fotograma, para cuando se está jugando: Firefox encadenaba varios sin dejar salir ninguno, hasta 40 ms seguidos (Chrome los intercala solo). */
  calm = false;
  constructor(private readonly max = 5) {}

  /** Empieza un tramo. */
  begin() { this.start = performance.now(); }

  async rest(): Promise<void> {
    if (performance.now() - this.start <= this.max) return;
    const ch = this.channel ??= this.open();
    if (this.calm) await new Promise<void>((r) => requestAnimationFrame(() => r()));
    await new Promise<void>((r) => { this.waiting.push(r); ch.port2.postMessage(0); });      // cede el hilo: el navegador puede pintar entre tramos (sin `calm`, no espera al siguiente fotograma)
    this.start = performance.now();
  }

  private open(): MessageChannel { const c = new MessageChannel(); c.port1.onmessage = () => this.waiting.shift()?.(); return c; }
}

export type TileAt = [tx: number, tz: number];

/** La tesela del punto (x, z) y las ocho de alrededor, de la más cercana a la más lejana: primero la que se va a pisar antes. Con `reach`, solo las que tienen algo a menos de esos metros. */
export function tilesAround(x: number, z: number, size: number, reach = Infinity): TileAt[] {
  const tx = Math.floor(x / size), tz = Math.floor(z / size), out: { t: TileAt; d: number }[] = [];
  const gap = (v: number, i: number) => Math.max(0, i * size - v, v - (i + 1) * size);
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) out.push({ t: [tx + dx, tz + dz], d: Math.hypot(gap(x, tx + dx), gap(z, tz + dz)) });
  return out.filter((o) => o.d < reach).sort((a, b) => a.d - b.d).map((o) => o.t);
}

/**
 * Descargas por adelantado: mientras se prepara una zona se baja la siguiente, en vez de empezar cuando la primera está lista. `start` la empieza, `take` la entrega (la adelantada o, si no
 * la hay, una nueva; la que falló se vuelve a pedir) y `keep` suelta las que ya no hacen falta porque el coche se ha ido hacia otro lado.
 */
export class Ahead<T> {
  private readonly jobs = new Map<string, Promise<T>>();
  constructor(private readonly get: (key: string) => Promise<T>, private readonly free: (got: T) => void) {}

  start(key: string): void {
    if (this.jobs.has(key)) return;
    const p = this.get(key);
    p.catch(() => undefined);                                                                  // si falla lo sabrá quien la recoja; mientras, que no salte como error suelto
    this.jobs.set(key, p);
  }

  take(key: string): Promise<T> { const p = this.jobs.get(key) ?? this.get(key); this.jobs.delete(key); return p; }

  keep(keys: ReadonlySet<string>): void {
    for (const [k, p] of [...this.jobs]) if (!keys.has(k)) { this.jobs.delete(k); void p.then(this.free, () => undefined); }
  }
}

/**
 * Carga esas teselas en orden. Lo deja en cuanto `current()` dice que ya manda otra lista (el coche ha cambiado de zona), y las que fallan, por un corte de red, se vuelven a pedir
 * con esperas cada vez más largas; antes quedaba el hueco hasta salir de allí y volver.
 */
export async function loadTiles(want: TileAt[], load: (tx: number, tz: number) => Promise<void>, current: () => boolean, failed: (tx: number, tz: number, err: unknown) => void,
  wait: (ms: number) => Promise<unknown> = (ms) => new Promise((r) => setTimeout(r, ms))): Promise<void> {
  for (let left = want, ms = 2000; left.length; ms = Math.min(30000, ms * 2)) {
    const again: TileAt[] = [];
    for (const [tx, tz] of left) {
      if (!current()) return;
      try { await load(tx, tz); } catch (err) { failed(tx, tz, err); again.push([tx, tz]); }
    }
    left = again;
    if (left.length) await wait(ms);
  }
}
