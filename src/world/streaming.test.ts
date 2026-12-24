import { describe, expect, test } from 'bun:test';
import { Ahead, loadTiles, Slicer, tilesAround, type TileAt } from './streaming';

const busy = (ms: number) => { const t = performance.now(); while (performance.now() - t < ms); };

describe('carga del mundo', () => {
  test('varias zonas procesándose a la vez terminan todas: ninguna le quita el aviso a otra', async () => {
    const s = new Slicer(0.2), done: number[] = []; s.begin();
    const work = async (id: number) => { for (let i = 0; i < 12; i++) { busy(0.4); await s.rest(); } done.push(id); };
    const all = Promise.all([0, 1, 2, 3].map(work)).then(() => 'todas');
    expect(await Promise.race([all, new Promise((r) => setTimeout(() => r('alguna se ha quedado esperando'), 1500))])).toBe('todas');
    expect(done.sort()).toEqual([0, 1, 2, 3]);
  });

  test('solo cede el hilo si el tramo es largo', async () => {
    const s = new Slicer(3), used = () => !!(s as unknown as { channel: MessageChannel | null }).channel;
    s.begin(); await s.rest(); expect(used()).toBe(false);
    busy(5); await s.rest(); expect(used()).toBe(true);
  });

  test('jugando, un solo tramo por fotograma; si algo hace falta ya, sin esperar', async () => {
    const real = globalThis.requestAnimationFrame, due: (() => void)[] = [], air = () => new Promise((r) => setTimeout(r, 15));
    globalThis.requestAnimationFrame = ((f: () => void) => due.push(f)) as unknown as typeof requestAnimationFrame;
    try {
      const s = new Slicer(0.2); let done = 0; s.calm = true; s.begin();
      const job = (async () => { for (let i = 0; i < 5; i++) { busy(0.4); await s.rest(); done++; } })();
      await air(); expect(done).toBe(0);                                                         // no sigue hasta que sale un fotograma
      due.shift()!(); await air(); expect(done).toBe(1);
      due.shift()!(); await air(); expect(done).toBe(2);
      s.calm = false; due.shift()!(); await job; expect(done).toBe(5); expect(due.length).toBe(0);
    } finally { globalThis.requestAnimationFrame = real; }
  });

  test('pide primero la zona del coche y después las que tiene más cerca', () => {
    const t = tilesAround(960, -30, 1000);                                                       // a 40 m del borde este y a 30 del sur
    expect(t.length).toBe(9); expect(t[0]).toEqual([0, -1]);
    expect(t.slice(1, 4)).toEqual([[0, 0], [1, -1], [1, 0]]);
    expect(new Set(t.map(String)).size).toBe(9);
  });

  test('al cambiar de zona, la lista anterior se deja: no se pide lo que ya no hace falta', async () => {
    const got: string[] = []; let on = true;
    await loadTiles([[0, 0], [1, 0], [2, 0]], async (a, b) => { got.push(`${a}_${b}`); if (a === 1) on = false; }, () => on, () => {});
    expect(got).toEqual(['0_0', '1_0']);
  });

  test('las que fallan se reintentan con esperas crecientes, sin parar a las demás', async () => {
    const got: string[] = [], errs: TileAt[] = [], waits: number[] = []; let cuts = 6;
    await loadTiles([[0, 0], [1, 0], [2, 0]], async (a, b) => { if (a === 1 && cuts-- > 0) throw new Error('sin red'); got.push(`${a}_${b}`); }, () => true, (a, b) => errs.push([a, b]), async (ms) => { waits.push(ms); });
    expect(got).toEqual(['0_0', '2_0', '1_0']); expect(errs.length).toBe(6); expect(waits).toEqual([2000, 4000, 8000, 16000, 30000, 30000]);
  });

  test('si se cambia de zona mientras se espera para reintentar, no se insiste', async () => {
    let n = 0, on = true;
    await loadTiles([[0, 0]], async () => { n++; throw new Error('sin red'); }, () => on, () => {}, async () => { on = false; });
    expect(n).toBe(1);
  });

  test('la zona siguiente se baja una sola vez, y quien la necesita recoge esa descarga', async () => {
    const got: string[] = [], a = new Ahead<string>(async (k) => { got.push(k); return `zona ${k}`; }, () => {});
    a.start('1_0'); a.start('1_0');
    expect(got).toEqual(['1_0']);
    expect(await a.take('1_0')).toBe('zona 1_0'); expect(got).toEqual(['1_0']);
    expect(await a.take('2_0')).toBe('zona 2_0'); expect(got).toEqual(['1_0', '2_0']);          // sin adelantar también vale
    expect(await a.take('1_0')).toBe('zona 1_0'); expect(got).toEqual(['1_0', '2_0', '1_0']);   // ya entregada: si se vuelve por allí, se pide otra vez
  });

  test('si la descarga adelantada falla, falla al recogerla y la próxima vez se vuelve a pedir', async () => {
    let cuts = 1; const a = new Ahead<string>(async (k) => { if (cuts-- > 0) throw new Error('sin red'); return k; }, () => {});
    a.start('0_0'); await new Promise((r) => setTimeout(r, 5));
    expect(a.take('0_0')).rejects.toThrow('sin red');
    expect(await a.take('0_0')).toBe('0_0');
  });

  test('al cambiar de zona se sueltan las descargas que ya no hacen falta, también las que aún no han llegado', async () => {
    const freed: string[] = [], got: string[] = []; let land = () => {};
    const a = new Ahead<string>((k) => { got.push(k); return k === '5_5' ? new Promise((r) => { land = () => r(k); }) : Promise.resolve(k); }, (k) => freed.push(k));
    a.start('0_0'); a.start('5_5'); a.start('1_0'); a.keep(new Set(['1_0']));
    await new Promise((r) => setTimeout(r, 5)); expect(freed).toEqual(['0_0']);
    land(); await new Promise((r) => setTimeout(r, 5)); expect(freed).toEqual(['0_0', '5_5']);
    await a.take('1_0'); await a.take('0_0'); expect(got).toEqual(['0_0', '5_5', '1_0', '0_0']); expect(freed.length).toBe(2);
  });
});
