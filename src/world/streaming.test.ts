import { describe, expect, test } from 'bun:test';
import { loadTiles, Slicer, tilesAround, type TileAt } from './streaming';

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
});
