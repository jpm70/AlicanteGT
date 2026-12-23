import { describe, expect, test } from 'bun:test';
import { dolly, drive, eye, FILTERS, fit, lensMm, LIMITS, orbit, pan, photoName, settle, startCam, still, type PhotoCam } from './photo';

const cam = (o: Partial<PhotoCam> = {}): PhotoCam => ({ yaw: 0, pitch: 0.2, dist: 8, fov: 55, roll: 0, x: 0, y: 0.75, z: 0, ...o });
const far = (c: PhotoCam) => { const [x, y, z] = eye(c); return Math.hypot(x - c.x, y - c.y, z - c.z); };

describe('modo foto', () => {
  test('empieza donde estaba la cámara del juego', () => {
    const c = startCam(-3, 2.7, 6, 62, 0.75), [x, y, z] = eye(c);
    expect(x).toBeCloseTo(-3, 5); expect(y).toBeCloseTo(2.7, 5); expect(z).toBeCloseTo(6, 5); expect(c.fov).toBe(62);
  });
  test('girar no cambia la distancia, y no se puede pasar por encima ni por debajo', () => {
    const c = cam(); for (let i = 0; i < 40; i++) orbit(c, 0.3, 0.2);
    expect(far(c)).toBeCloseTo(8, 6); expect(c.pitch).toBe(LIMITS.high);
    for (let i = 0; i < 40; i++) orbit(c, 0, -0.2);
    expect(c.pitch).toBe(LIMITS.low);
  });
  test('acercar, alejar y desplazar tienen tope', () => {
    const c = cam(); dolly(c, 1e-6); expect(c.dist).toBe(LIMITS.near); dolly(c, 1e6); expect(c.dist).toBe(LIMITS.far);
    pan(c, 500, 500); expect(Math.hypot(c.x, c.z)).toBeCloseTo(LIMITS.side, 6); expect(c.y).toBe(LIMITS.up);
    pan(c, 0, -500); expect(c.y).toBe(LIMITS.down);
  });
  test('desplazar a la derecha es la derecha de la imagen, mire hacia donde mire', () => {
    for (const yaw of [0, 1, 2.5, -2]) {
      const c = cam({ yaw, pitch: 0 }), [ex, , ez] = eye(c), fx = -ex, fz = -ez;                     // de la cámara al punto
      pan(c, 1, 0);
      expect(c.x * fx + c.z * fz).toBeCloseTo(0, 6); expect(fx * c.z - fz * c.x).toBeGreaterThan(0);   // perpendicular a la mirada, y a su derecha
    }
  });
  test('las teclas mantenidas dan lo mismo a 30 que a 120 fotogramas por segundo', () => {
    const go = (fps: number) => { const c = cam(), m = { ...still(), turn: 1, dolly: 1, zoom: 1 }; for (let i = 0; i < fps; i++) drive(c, m, 1 / fps); return c; };
    const a = go(30), b = go(120);
    expect(Math.abs(a.yaw - b.yaw)).toBeLessThan(0.02); expect(a.dist).toBeCloseTo(b.dist, 6); expect(a.fov).toBeCloseTo(b.fov, 6);
  });
  test('sin pulsar nada no se mueve', () => { const c = cam(), k = { ...c }; drive(c, still(), 0.1); expect(c).toEqual(k); });
  test('se queda delante de un edificio en vez de meterse dentro', () => {
    const c = cam({ pitch: 0 }), d = fit(c, (_x, _y, z) => z > 5);                                    // fachada a 5 m
    expect(d).toBeLessThanOrEqual(5); expect(d).toBeGreaterThan(4.5);
    expect(fit(c, () => false)).toBe(8);
  });
  test('a ras de suelo conserva la distancia, y al volver a subir responde a la primera', () => {
    const c = cam({ pitch: -0.4 }); settle(c, 8, 0.22, Infinity);
    expect(eye(c)[1]).toBeCloseTo(0.22, 6); expect(far(c)).toBeCloseTo(8, 6);
    orbit(c, 0, 0.05); const y = eye(c)[1]; settle(c, 8, 0.22, Infinity); expect(eye(c)[1]).toBe(y); expect(y).toBeGreaterThan(0.5);
  });
  test('en un túnel no atraviesa el techo', () => { const c = cam({ pitch: 1 }); settle(c, 8, 0.22, 4.2); expect(eye(c)[1]).toBeCloseTo(4.2, 6); });
  test('el objetivo se da en milímetros de cámara: 62° son 20 mm', () => { expect(lensMm(62)).toBe(20); expect(lensMm(27)).toBe(50); });
  test('el filtro «Natural» no toca la imagen del juego', () => {
    expect(FILTERS[0]).toEqual({ id: 'natural', label: 'Natural', exp: 1, contrast: 0, sat: 1, bal: [1, 1, 1], vig: 0, grain: 0, mono: 0 });
  });
  test('el nombre del archivo no lleva acentos ni espacios', () => {
    expect(photoName('Paseo de los Mártires · Explanada de España', new Date(2026, 11, 23, 9, 5, 7))).toBe('alicante-paseo-de-los-martires-explanada-de-espana-20261223-090507.jpg');
    expect(photoName('', new Date(2027, 0, 2, 13, 0, 0))).toBe('alicante-20270102-130000.jpg');
  });
});
