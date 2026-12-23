import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'fs';
import * as THREE from 'three';
import { levelDecks } from './decklevel';
import type { DeckLine } from './decks';
import { moveWalks, walkShifts, type WalkShift } from './deckwalk';
import { heightAt, setDem } from './geo';

const flat = () => 0, unit = { x: 1, y: 1, z: 1 }, zero = { x: 0, y: 0, z: 0 };
const line = (w: number, z: number, top = 3, back = false): DeckLine => { const p = Array.from({ length: 21 }, (_, i) => [i * 5, z, Math.min(1, i / 4, (20 - i) / 4) * top] as [number, number, number]); return { w, p: back ? p.reverse() : p }; };
const moved = (w: WalkShift): DeckLine => ({ w: w.w, p: w.p.map((q, i) => [q[0] + w.n[i][0] * w.s[i], q[1] + w.n[i][1] * w.s[i], q[2]]) });

describe('pasarelas pegadas a un puente', () => {
  test('la que pisa el carril se aparta hacia fuera, por cualquiera de los dos lados y en cualquier sentido', () => {
    for (const side of [1, -1]) for (const back of [false, true]) {
      const [s] = walkShifts([line(3, side * 5, 3, back)], [line(10, 0)], flat);
      for (const q of moved(s).p) expect(q[1] * side).toBeCloseTo(6.65, 5);                 // 5 de medio puente + 1,5 de media pasarela + hueco
    }
  });
  test('no toca la que va separada, la que cruza, la que pasa a otra altura ni las calzadas', () => {
    const cross: DeckLine = { w: 3, p: line(3, 0).p.map(([x, , o]) => [50, x - 50, o]) };
    const above: DeckLine = { w: 3, p: line(3, 5).p.map(([x, z]) => [x, z, 6.5]) };
    for (const w of [line(3, 7), cross, above, line(7, 5)]) expect(walkShifts([w], [line(10, 0)], flat)).toEqual([]);
  });
  test('una rampa que sube desde debajo del puente arranca donde estaba y sale por fuera antes de llegar a su altura', () => {
    const rd: DeckLine = { w: 10, p: line(10, 0).p.map(([x, z]) => [x, z, 5.4]) }, wk: DeckLine = { w: 3, p: Array.from({ length: 34 }, (_, i) => [i * 3, 5, Math.min(5.4, i)]) };
    const [s] = walkShifts([wk], [rd], flat);
    expect(s.s[0]).toBe(0);
    wk.p.forEach((q, i) => { if (q[2] > 5.4 - 2.1) expect(s.s[i]).toBeCloseTo(1.65, 5); });
  });
  test('mueve suelo, barandillas, cara de abajo y pilares de la pasarela, y nada del puente', async () => {
    const wk = line(3, 5), rd = line(10, 0), W = walkShifts([wk], [rd], flat);
    const own = [[50, 3.04, 3.5], [50, 3.95, 6.55], [50, 2.1, 6.5], [50.35, 2.1, 5.35], [49.65, -0.3, 4.65]], other = [[50, 3.04, -5], [50, 3.04, 5], [50, 0, 20]];
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([...own, ...other].flat()), 3));
    expect(await moveWalks(geo, unit, zero, W, [rd], flat)).toBe(own.length);
    [...own, ...other].forEach((q, i) => expect(geo.attributes.position.getZ(i)).toBeCloseTo(q[2] + (i < own.length ? 1.65 : 0), 4));
  });
  test('en toda la ciudad no queda ninguna sobre un carril, y ninguna se aparta más de 4 m ni hace quiebros', () => {
    setDem(JSON.parse(readFileSync('public/world/dem.json', 'utf8')));
    const roads = levelDecks(JSON.parse(readFileSync('public/world/decks.json', 'utf8')) as DeckLine[], heightAt), bad: string[] = [];
    let n = 0;
    for (const f of readdirSync('public/world/tiles')) if (f.endsWith('.json')) {
      for (const w of walkShifts((JSON.parse(readFileSync(`public/world/tiles/${f}`, 'utf8')).decks ?? []) as DeckLine[], roads, heightAt)) {
        n++;
        if (Math.max(...w.s.map(Math.abs)) > 4 || w.s.some((v, i) => i && Math.abs(v - w.s[i - 1]) > 1) || walkShifts([moved(w)], roads, heightAt).length) bad.push(`${f} ${w.p[0]}`);
      }
    }
    expect(bad).toEqual([]); expect(n).toBeGreaterThan(9);
  });
});
