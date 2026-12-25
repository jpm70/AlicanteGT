import * as THREE from 'three';
import { heightAt } from './geo';
import { beachLook, buildPedGeometry, F, patchPedMaterial, randomLook, touristLook, type Look } from './pedlook';
import { Dogs, type DogItem } from './dogs';
import { frame, offset, Posts, Sidewalks, spot, type Near, type Strip, type Walls } from './sidewalks';
import type { Traffic, Way } from './traffic';
import type { Signals } from './signals';
import { stepDodge } from './dodge';

interface Ped {
  /** Vía junto a la que anda (o el paseo), a cuántos metros de su principio, hacia dónde y a qué lado y separación de su eje. */
  way: Way; dir: 1 | -1; s: number; side: 1 | -1; off: number;
  /** Tramo de acera y por qué parte va: 1, lo más a su derecha; −1, a su izquierda. */
  strip?: Strip; lane: number;
  /** De un tramo a otro (una esquina): va derecho desde donde está hasta donde empieza el siguiente. */
  link?: { x0: number; z0: number; x1: number; z1: number; len: number; gone: number; strip: Strip; dir: 1 | -1; s: number };
  /** Con quién va: se queda a su lado o, donde no caben, detrás. */
  lead?: Ped; tuck?: number; pair?: boolean;
  /** Su sitio sobre la línea, sin contar lo que se aparta al rodear algo (kx, kz; por qué lado, `round`: ver Skirting), y su rumbo sobre ella. (fx, fz) es hacia dónde mira. */
  bx: number; bz: number; kx: number; kz: number; round: number; rx: number; rz: number; hx: number; hz: number;
  /** Cuánto quiere apartarse a su derecha (m) y a qué paso puede ir sin pisar a quien lleva delante (m/s): se mira en fotogramas alternos. */
  give: number; most: number;
  v: number; vwalk: number; x: number; z: number; fx: number; fz: number;
  phase: number; look: Look; pause: number; flee: number; test?: boolean;
  cw?: Cross;
  /** desvío suave para apartarse del coche */
  ox?: number; oz?: number;
  /** si pasea un perro: semilla del perro (aspecto y recorrido), y dónde está */
  dog?: number; dogx?: number; dogz?: number;
}

/** Peatón que cruza por un paso de cebra: espera en una acera, cruza cuando los coches de esa vía tienen rojo y vuelve a esperar. */
interface Cross { cx: number; cz: number; fx: number; fz: number; w: number; side: 1 | -1; a: number; go: boolean; timer: number; trips: number }

const MAX_PEDS = 320;
/** Peatón sentado en una terraza (fijo): posición del asiento, hacia dónde mira y aspecto. */
interface Seated { x: number; z: number; yaw: number; look: Look; lift?: number }
/** `cls` de los paseos por los que se dan vueltas (la plaza de los Luceros). */
const ROUND = 'paseo';
/** Alto de las aceras y de la calzada sobre el terreno (tools/build_tiles.py). */
const PAVEMENT = 0.12, ROADWAY = 0.03;
const WALK_V = 1.35;
/** Lo deprisa que se gira al andar (rad/s) y que se aparta uno de su línea (m/s), y lo que se separa quien va al lado de otro (m). */
const TURN = 7, SIDE = 2, BESIDE = 0.72;
/** Lo que se deja al pasar junto a otro (m), contando con lo que se va a apartar él: de frente, y a quien está parado o va más despacio. Y desde qué distancia se le ve. */
const MEET = 0.74, PASS = 0.62, SPOT = 3.8;
/** Lo que ha de medir un tramo de acera para que alguien aparezca en él (m): en los cortos no harían más que ir y venir. */
const STROLL = 20;
/** Acera por persona (m²). */
const ROOM = 20;
/** Hasta esta velocidad (m/s), el coche del jugador se rodea como cualquier otra cosa; más deprisa, hay que apartarse (dodge.ts). */
const STILL = 1.2;
/** Parada (de autobús o andén del TRAM) con gente esperando: huecos donde ponerse y cuántos hay ahora. Al llegar el autobús o el tranvía suben todos y vuelve a llenarse poco a poco. */
interface Stop { x: number; z: number; tram: boolean; spots: Seated[] | null; max: number; n: number; regen: number; retry: number }
const STOP_R = 150;
/** Pseudoaleatorio estable por posición (la misma parada tiene siempre el mismo aspecto). */
const hash = (x: number, z: number, k = 0) => { const v = Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453; return v - Math.floor(v); };

/** Peatones por las aceras: andan por su tramo (sidewalks.ts), doblan las esquinas, rodean troncos y farolas, se paran un rato y se apartan del coche. */
export class Pedestrians {
  private geo = buildPedGeometry();
  private dogs: Dogs;
  private timeU = { value: 0 };
  private mat: THREE.MeshStandardMaterial;
  private mesh: THREE.InstancedMesh;
  private inst: Record<string, THREE.InstancedBufferAttribute> = {};
  private peds: Ped[] = [];
  private crosswalks = new Map<string, number[][]>();
  private roadObst: { x: number; z: number }[] = [];
  private car = { x: 0, z: 0, hx: 0, hz: 1, v: 0 };
  private tmpM = new THREE.Matrix4();
  private tmpQ = new THREE.Quaternion();
  private tmpV = new THREE.Vector3();
  private tmpS = new THREE.Vector3();
  private tmpC = new THREE.Color();
  private ay = new THREE.Vector3(0, 1, 0);
  enabled = true;
  private walks: Sidewalks;
  private posts = new Posts();
  private tick = 0;
  /** Han cambiado las zonas cargadas: a quienes hay que volver a mirarles el tramo de acera, unos pocos en cada fotograma. */
  private stale: Ped[] = [];

  constructor(private scene: THREE.Scene, private traffic: Traffic, private walkable: (x: number, z: number) => boolean, private signals: Signals | null = null, private walls: Walls = () => []) {
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 });
    patchPedMaterial(this.mat, this.timeU);
    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, MAX_PEDS);
    this.mesh.frustumCulled = false; this.mesh.castShadow = true;   // los peatones proyectan sombra (la silueta no sigue la animación del paso, pero basta para que no floten)
    this.mesh.count = 0;
    for (const name of ['aLook', 'aMisc']) this.inst[name] = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PEDS * 4), 4);
    for (const [name, at] of Object.entries(this.inst)) this.geo.setAttribute(name, at);
    scene.add(this.mesh);
    this.dogs = new Dogs(scene);
    this.walks = new Sidewalks(walkable, walls, this.posts, () => { const g = this.traffic.graph(); return g.all ?? g.ways; });
  }

  /** ¿Se puede estar de pie en (x, z)? En la acera y fuera de paredes. */
  private free = (x: number, z: number) => this.walkable(x, z) && !this.walls(x, z, x + 0.01, z).length;

  private seated = new Map<string, Seated[]>();
  private beach = new Map<string, Seated[]>();
  private stops: Stop[] = [];

  /** Paradas de autobús de las líneas reales ([x, z]): la gente se coloca en la acera junto a la calzada cuando la vía ya está cargada. */
  setBusStops(list: number[][]) {
    const out: Stop[] = this.stops.filter((st) => st.tram);
    for (const [x, z] of list) {
      if (out.some((o) => !o.tram && Math.abs(o.x - x) < 8 && Math.abs(o.z - z) < 8)) continue;    // ida y vuelta de varias líneas comparten parada
      const max = 1 + Math.floor(hash(x, z) * 4);
      out.push({ x, z, tram: false, spots: null, max, n: Math.floor(hash(x, z, 1) * (max + 1)), regen: 10 + hash(x, z, 2) * 30, retry: 0 });
    }
    this.stops = out;
  }

  /** Andenes del TRAM: para cada parada, huecos sobre el andén ([x, z, rumbo, altura sobre el terreno]). */
  setTramStops(list: { x: number; z: number; spots: number[][] }[]) {
    this.stops = this.stops.filter((st) => !st.tram);
    for (const { x, z, spots } of list) {
      const max = Math.min(spots.length, 2 + Math.floor(hash(x, z) * 5));
      this.stops.push({ x, z, tram: true, max, n: Math.floor(hash(x, z, 1) * (max + 1)), regen: 10 + hash(x, z, 2) * 30, retry: 0,
        spots: spots.slice(0, max).map(([sx, sz, yaw, lift]) => ({ x: sx, z: sz, yaw, lift, look: this.standing() })) });
    }
  }

  /** Ha parado un autobús o un tranvía en (x, z): sube la gente que esperaba. */
  board(x: number, z: number, r = 14) {
    for (const st of this.stops) if (st.n > 0 && Math.abs(st.x - x) < r && Math.abs(st.z - z) < r) { st.n = 0; st.regen = 25 + Math.random() * 35; }
  }

  private standing(): Look {
    const lk = randomLook();
    lk.flags &= ~(1 << F.SEATED);
    return lk;
  }

  /** Coloca la gente de una parada de autobús en la acera, a un lado de la vía más cercana y mirando a la calzada. false si aún no hay vía cargada. */
  private placeBusStop(st: Stop): boolean {
    let best = 15, px = 0, pz = 0, tx = 0, tz = 0, hw = 0;
    for (const w of this.traffic.graph().ways) {
      const p = w.pts;
      for (let i = 0; i < p.length - 1; i++) {
        const ax = p[i][0], az = p[i][1], bx = p[i + 1][0], bz = p[i + 1][1];
        if (Math.min(ax, bx) > st.x + 20 || Math.max(ax, bx) < st.x - 20 || Math.min(az, bz) > st.z + 20 || Math.max(az, bz) < st.z - 20) continue;
        const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
        if (l2 < 0.25) continue;
        const t = Math.max(0, Math.min(1, ((st.x - ax) * dx + (st.z - az) * dz) / l2));
        const qx = ax + dx * t, qz = az + dz * t, d = Math.hypot(st.x - qx, st.z - qz);
        if (d < best) { best = d; px = qx; pz = qz; const l = Math.sqrt(l2); tx = dx / l; tz = dz / l; hw = w.w / 2; }
      }
    }
    if (best >= 15) return false;
    let nx = -tz, nz = tx;                                                     // lado de la vía en el que está la parada
    if ((st.x - px) * nx + (st.z - pz) * nz < 0) { nx = -nx; nz = -nz; }
    const spots: Seated[] = [];
    for (let k = 0; k < 6 && spots.length < st.max; k++) {
      const along = (hash(st.x, st.z, 10 + k) - 0.5) * 6, off = hw + 1.0 + hash(st.x, st.z, 20 + k) * 1.4;
      const x = px + tx * along + nx * off, z = pz + tz * along + nz * off;
      if (!this.free(x, z) || spots.some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < 0.8 * 0.8)) continue;
      // unos miran a la calzada; otros, calle arriba o abajo por si viene el autobús
      const sg = hash(st.x, st.z, 40 + k) < 0.5 ? 1 : -1;
      const yaw = hash(st.x, st.z, 30 + k) < 0.35 ? Math.atan2(tx * sg, tz * sg) : Math.atan2(-nx, -nz) + (hash(st.x, st.z, 50 + k) - 0.5) * 0.7;
      spots.push({ x, z, yaw, look: this.standing() });
    }
    st.spots = spots; this.posts.add(`parada ${st.x} ${st.z}`, spots.map(({ x, z }) => [x, z, 0.25]));      // quien pasa los rodea
    st.max = spots.length;
    st.n = Math.min(st.n, st.max);
    return true;
  }

  /** Bañistas de la tesela: [x, z, yaw, tipo] (tipo 0 = tumbado en tumbona, 1 = de pie en la arena). */
  addBeach(key: string, list: number[][]) {
    this.beach.set(key, list.map(([x, z, yaw, kind]) => ({ x, z, yaw, look: beachLook(kind === 0 || kind === 2), lift: kind === 0 ? 0.3 : kind === 2 ? 0.04 : 0 })));
  }
  removeBeach(key: string) { this.beach.delete(key); }

  addCrosswalks(key: string, list: number[][]) { this.crosswalks.set(key, list); this.regrip(key); }
  /** Lo que hay plantado en las aceras de la tesela y se rodea al andar: [x, z, radio]. */
  addPosts(key: string, list: number[][]) { this.posts.add(key, list); this.walks.clear(key); }
  removePosts(key: string) { this.posts.remove(key); this.regrip(key); }

  /** Segundos que quedan para poblar la calle sin miramientos: al empezar o al saltar a otro sitio. Después, la gente solo aparece y se va donde no se ve. */
  private fresh = 3;
  /** ¿Está donde nadie nota que alguien aparece o se marcha? Lejos, o a la espalda del jugador. */
  private unseen(x: number, z: number): boolean {
    const dx = x - this.car.x, dz = z - this.car.z;
    return dx * dx + dz * dz > 60 * 60 || dx * this.car.hx + dz * this.car.hz < -14;
  }
  private mayAppear(x: number, z: number): boolean { return this.fresh > 0 || this.unseen(x, z); }

  /** Asientos ocupados de las terrazas y los bancos de la tesela: [x, z, yaw, y a qué altura del suelo están (0,12, la de una acera, si no se dice)]. */
  addSeats(key: string, list: number[][]) {
    this.seated.set(key, list.map(([x, z, yaw, lift]) => {
      const look = randomLook();
      look.flags |= 1 << F.SEATED; look.flags &= ~((1 << F.BACKPACK) | (1 << F.BAG));
      return { x, z, yaw, lift, look };
    }));
  }

  /** Paseos de la tesela por los que la gente da vueltas: la línea, cerrada, cuánto se apartan de ella a cada lado (m) y cuántos hay a la vez. */
  private rounds = new Map<string, { way: Way; half: number; n: number }[]>();
  addRounds(key: string, list: { pts: [number, number][]; half: number; n: number }[]) {
    this.rounds.set(key, list.map(({ pts, half, n }) => {
      const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      return { way: { id: -3, cls: ROUND, ow: 0, w: 0, pts, cum, len: cum[cum.length - 1], tiles: new Set<string>() }, half, n };
    }));
  }
  removeRounds(key: string) { this.rounds.delete(key); }
  private spawnRound(way: Way, half: number, px: number, pz: number) {
    const look = Math.random() < 0.25 ? touristLook() : randomLook(), p = this.person(way, Math.random() * way.len, look, (0.85 + Math.random() * 0.45) * look.speed);
    p.off = p.lane * p.dir * half; this.settle(p);
    const d = Math.hypot(p.x - px, p.z - pz); if (d < 8 || d > 120 || !this.mayAppear(p.x, p.z)) return;
    if (Math.random() < 0.3) { p.pause = 2 + Math.random() * 9; p.v = 0; }
    this.peds.push(p); if (!look.child && Math.random() < 0.15) p.dog = Math.random();
    if (Math.random() < 0.4 && !look.child) this.withMate(p, p.off > 0 ? -p.dir : p.dir);
  }
  private person(way: Way, s: number, look: Look, vwalk: number): Ped {
    return { way, dir: Math.random() < 0.5 ? 1 : -1, s, side: 1, off: 0, lane: 1.25 * Math.random() - 0.25, bx: 0, bz: 0, kx: 0, kz: 0, round: 0, rx: 0, rz: 0, hx: 0, hz: 1, give: 0, most: Infinity, v: vwalk, vwalk, x: 0, z: 0, fx: 0, fz: 1, phase: Math.random() * 6.28, look, pause: 0, flee: 0 };
  }
  /** Lo pone en su sitio, mirando hacia donde anda y rodeando ya lo que tenga al lado. */
  private settle(p: Ped) { this.place(p); const k = this.posts.aside(p.bx, p.bz, p.hx, p.hz, this.free, p); p.give = k; p.kx = -p.hz * k; p.kz = p.hx * k; p.x = p.bx + p.kx; p.z = p.bz + p.kz; p.fx = p.hx; p.fz = p.hz; }
  /** Alguien que lo acompaña, a su derecha (1) o a su izquierda (−1). */
  private withMate(p: Ped, right: number) {
    const bx = p.bx - p.hz * right * BESIDE, bz = p.bz + p.hx * right * BESIDE; p.pair = true;
    this.peds.push({ ...p, lead: p, pair: false, dog: undefined, look: randomLook(), phase: p.phase + 1.7, bx, bz, x: bx, z: bz, kx: 0, kz: 0, round: 0, tuck: 0 });
  }
  removeSeats(key: string) { this.seated.delete(key); }
  removeCrosswalks(key: string) { this.crosswalks.delete(key); }

  /** Peatones que están ahora en la calzada (los coches les ceden el paso). */
  onRoad(): { x: number; z: number }[] { return this.roadObst; }

  /** Posición de un cruzante: de una acera a la otra por la perpendicular de la vía. */
  private placeCross(p: Ped) {
    const c = p.cw!, half = c.w / 2 + 0.9;
    const nx = -c.fz, nz = c.fx;
    const s0 = c.side * half, s1 = -c.side * half;
    const o = s0 + (s1 - s0) * c.a;
    p.bx = c.cx + nx * o; p.bz = c.cz + nz * o;
    p.hx = -nx * c.side; p.hz = -nz * c.side;
  }

  /** Altura del suelo que pisa, sobre el terreno: la acera; en un cruce, baja por el vado hasta la calzada; en un paseo, el propio terreno. */
  private footing(p: Ped): number {
    if (!p.cw) return p.way.cls === ROUND ? 0.01 : PAVEMENT;
    const all = p.cw.w + 1.8, d = p.cw.a * all, down = Math.min(1, Math.min(d, all - d) / 0.9);
    return PAVEMENT + (ROADWAY - PAVEMENT) * down;
  }

  private crossReady(c: Cross): boolean {
    const need = (c.w + 1.8) / WALK_V + 1.0;
    if (this.signals) {
      const st = this.signals.stateAt(c.cx, c.cz, c.fx, c.fz);
      if (st) return st.state === 'r' && st.left > need;
    }
    if (this.car.v > 3 && Math.hypot(this.car.x - c.cx, this.car.z - c.cz) < 24 && (c.cx - this.car.x) * this.car.hx + (c.cz - this.car.z) * this.car.hz > 0) return false;   // viene el coche del jugador: espera
    return !this.traffic.carWithin(c.cx, c.cz, 28);                         // sin semáforo: cruza cuando no vienen coches
  }

  private spawnCross(px: number, pz: number) {
    const all: number[][] = [];
    for (const l of this.crosswalks.values()) for (const c of l) all.push(c);
    for (let tries = 0; tries < 8 && all.length; tries++) {
      const c = all[Math.floor(Math.random() * all.length)];
      const d = Math.hypot(c[0] - px, c[1] - pz);
      if (d < 15 || d > 110 || !this.mayAppear(c[0], c[1])) continue;
      const nx = -c[3] * (c[4] / 2 + 0.9), nz = c[2] * (c[4] / 2 + 0.9); if (this.walls(c[0] + nx, c[1] + nz, c[0] + nx + 0.01, c[1] + nz).length || this.walls(c[0] - nx, c[1] - nz, c[0] - nx + 0.01, c[1] - nz).length) continue;      // por un lado da a un muro o a un seto
      if (this.peds.filter((q) => q.cw && Math.hypot(q.cw.cx - c[0], q.cw.cz - c[1]) < 3).length >= 2) continue;
      const side: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
      const p = this.person(this.dummyWay, 0, randomLook(), WALK_V); p.v = 0;
      p.cw = { cx: c[0], cz: c[1], fx: c[2], fz: c[3], w: c[4], side, a: 0, go: false, timer: Math.random() * 6, trips: 0 };
      this.settle(p);
      this.peds.push(p);
      return;
    }
  }

  private dummyWay: Way = { id: -2, cls: 'x', ow: 0, w: 0, pts: [[0, 0], [1, 0]], cum: [0, 1], len: 1, tiles: new Set() };

  /** Pone (bx, bz) y (hx, hz) según por dónde va. */
  private place(p: Ped) {
    if (p.cw) return this.placeCross(p);
    const f = frame(p.way, p.s); p.bx = f.x - f.dz * p.side * p.off; p.bz = f.z + f.dx * p.side * p.off; p.hx = f.dx * p.dir; p.hz = f.dz * p.dir;
  }

  /** ¿Cabe alguien más en el tramo? En una acera estrecha, uno cada 14 m; en una ancha, más. */
  private fits(st: Strip): boolean {
    let area = 0, n = 0; for (let k = 0; k < st.half.length; k += 4) area += 4 * (2 * st.half[k] + 0.6);
    for (const p of this.peds) if (p.strip === st) n++;
    return n < area / ROOM;
  }

  private spawn(px: number, pz: number, ways: Way[]) {
    for (let tries = 0; tries < 12; tries++) {
      const w = ways[Math.floor(Math.random() * ways.length)];
      if (!w) return;
      const s = 2 + Math.random() * (w.len - 4), a = frame(w, s), far = Math.hypot(a.x - px, a.z - pz); if (far < 12 || far > 128) continue;
      const here = (this.walks.ready(w) ?? []).filter((t) => t.to - t.from > STROLL && s > t.from + 1 && s < t.to - 1), strip = here[Math.floor(Math.random() * here.length)]; if (!strip || !this.fits(strip)) continue;
      const look = Math.random() < 0.14 ? touristLook() : randomLook(), p = this.person(w, s, look, (1.05 + Math.random() * 0.5) * look.speed);
      p.strip = strip; p.side = strip.side; p.off = offset(strip, s, p.lane * p.side * p.dir); this.settle(p);
      const d = Math.hypot(p.x - px, p.z - pz);
      if (d < 20 || d > 120 || !this.mayAppear(p.x, p.z)) continue;
      if (Math.random() < 0.2) { p.pause = 2 + Math.random() * 8; p.v = 0; }
      if (!look.child && Math.random() < 0.13) p.dog = Math.random();
      this.peds.push(p);
      if (Math.random() < 0.24 && !look.child) this.withMate(p, p.lane > 0 ? -1 : 1);      // van en pareja: uno al lado del otro, al mismo paso
      return;
    }
  }

  /** Se le acaba la acera: sigue por la que dobla la esquina o por la de la vía siguiente y, si no hay, se para y se da la vuelta. */
  private turn(p: Ped) {
    const all = this.walks.next(p.strip!, p.s, p.bx, p.bz, p.hx, p.hz, p.lane); if (!all) return; let r = Math.random() * all.reduce((t, c) => t + c.weight, 0);
    const c = all.find((q) => (r -= q.weight) <= 0) ?? all[all.length - 1];
    if (!c) { p.dir = -p.dir as 1 | -1; p.v = 0; p.pause = 0.6 + Math.random() * 2; return; }
    p.link = { x0: p.bx, z0: p.bz, x1: c.x, z1: c.z, len: Math.hypot(c.x - p.bx, c.z - p.bz), gone: 0, strip: c.strip, dir: c.dir, s: c.s };
  }

  /** Avanza `d` metros por su línea. */
  private step(p: Ped, d: number) {
    const k = p.link;
    if (k) {
      k.gone += d; const t = Math.min(1, k.gone / (k.len || 1e-3)); p.bx = k.x0 + (k.x1 - k.x0) * t; p.bz = k.z0 + (k.z1 - k.z0) * t;
      if (k.len > 0.05) { p.hx = (k.x1 - k.x0) / k.len; p.hz = (k.z1 - k.z0) / k.len; }
      if (t === 1) { p.link = undefined; p.strip = k.strip; p.way = k.strip.way; p.side = k.strip.side; p.dir = k.dir; p.s = k.s; p.off = offset(k.strip, k.s, p.lane * p.side * p.dir); }
      return;
    }
    const st = p.strip, [ax, az] = [p.bx, p.bz], lap = p.way.cls === ROUND;
    if (st) { const want = offset(st, p.s, p.lane * p.side * p.dir) - p.off; p.off += Math.max(-0.6 * d, Math.min(0.6 * d, want)); }      // la acera se ensancha o se estrecha: se acerca a su sitio poco a poco
    const [x, z] = spot(p.way, p.side, p.s + p.dir * d, p.off), m = Math.hypot(x - ax, z - az);                          // por fuera de una curva se anda más que por el eje, y por dentro menos
    p.s += p.dir * d * (m > 1e-6 ? Math.max(0.4, Math.min(2.5, d / m)) : 1);
    if (lap) p.s = (p.s + p.way.len) % p.way.len;
    this.place(p);
    if (st && (p.dir > 0 ? p.s > st.to - 1 : p.s < st.from + 1)) this.turn(p);
  }

  /** Va con otro: a su lado, por donde ya iba, o detrás si no caben. */
  private follow(p: Ped, l: Ped, dt: number) {
    const right = (p.bx - l.bx) * -l.fz + (p.bz - l.bz) * l.fx >= 0 ? 1 : -1; let x = l.bx - l.fz * right * BESIDE, z = l.bz + l.fx * right * BESIDE;
    p.tuck = (p.tuck ?? 0) + ((p.way.cls === ROUND || this.free(x, z) ? 0 : 1) - (p.tuck ?? 0)) * Math.min(1, 1.2 * dt);
    x += (l.bx - l.fx * 0.95 - x) * p.tuck; z += (l.bz - l.fz * 0.95 - z) * p.tuck;
    const dx = x - p.bx, dz = z - p.bz, d = Math.hypot(dx, dz), go = Math.min(d, (l.v + 0.7) * dt); if (d > 1e-5) { p.bx += (dx / d) * go; p.bz += (dz / d) * go; }
    p.v += (go / Math.max(dt, 1e-3) - p.v) * Math.min(1, 6 * dt); p.hx = l.hx; p.hz = l.hz; p.way = l.way; p.side = l.side; p.dir = l.dir;
  }

  /** Quién le corta el paso, y por dónde va a pasar él: los que vienen de frente (como cada uno cuenta con lo que se aparta el otro, se reparten el hueco), los que están parados y los que van más despacio en su dirección. Y si puede ir a su paso (`most`). */
  private crowd(p: Ped): Near[] {
    const out: Near[] = [], { car } = this; p.most = Infinity; if (p.v < 0.3) return out;
    if (car.v <= STILL && Math.abs(car.x - p.bx) < 6 && Math.abs(car.z - p.bz) < 6) for (const k of [-1.5, 0, 1.5]) { const x = car.x + car.hx * k - p.bx, z = car.z + car.hz * k - p.bz; out.push({ a: x * p.hx + z * p.hz, l: z * p.hx - x * p.hz, c: 1.4 }); }      // el coche, parado en la acera
    for (const q of this.peds) {
      const x = q.bx - p.bx, z = q.bz - p.bz; if (x > SPOT || x < -SPOT || z > SPOT || z < -SPOT || q === p || q.lead === p || p.lead === q || (q.lead && q.lead === p.lead)) continue;
      const way = q.hx * p.hx + q.hz * p.hz, a = x * p.hx + z * p.hz, c = q.v < 0.3 ? PASS : way < -0.5 ? MEET : way > 0.5 && q.v < p.vwalk - 0.1 ? PASS : 0;
      if (way > 0.5 && q.v >= 0.3 && a > 0 && a < 1.3 && Math.abs((q.z - p.z) * p.hx - (q.x - p.x) * p.hz) < 0.5) p.most = Math.min(p.most, a < 0.9 ? 0.8 * q.v : q.v);      // va detrás mientras no pueda adelantarle
      if (c) out.push({ a, l: z * p.hx - x * p.hz + q.give * way, c });
    }
    return out;
  }

  /** Lo que rodea y hacia dónde mira, según lo que de verdad se ha movido. */
  private carry(p: Ped, dt: number) {
    if (((p.phase * 8) & 1) === (this.tick & 1)) p.give = this.posts.aside(p.bx, p.bz, p.hx, p.hz, this.free, p, this.crowd(p));
    const ax = p.x, az = p.z, k = p.give, dx = -p.hz * k - p.kx, dz = p.hx * k - p.kz, d = Math.hypot(dx, dz), go = Math.min(d, Math.min(SIDE, 1.3 * p.v + 0.12) * dt);
    if (d > 1e-5) { p.kx += (dx / d) * go; p.kz += (dz / d) * go; }
    p.x = p.bx + p.kx; p.z = p.bz + p.kz;
    const mx = p.x - ax, mz = p.z - az, m = Math.hypot(mx, mz), [tx, tz] = m > 0.25 * dt && p.v > 0.2 ? [mx / m, mz / m] : [p.hx, p.hz];
    const a = Math.atan2(p.fz * tx - p.fx * tz, p.fx * tx + p.fz * tz), r = Math.max(-TURN * dt, Math.min(TURN * dt, a)), c = Math.cos(r), q = Math.sin(r), fx = p.fx * c + p.fz * q; p.fz = p.fz * c - p.fx * q; p.fx = fx;
  }

  private regrip(key: string) { this.walks.clear(key); this.stale = this.peds.filter((p) => p.strip && !this.walks.has(p.way)); }

  update(dt: number, px: number, pz: number, headingRad: number, carSpeed: number, density: number) {
    if (!this.enabled) { this.mesh.count = 0; this.dogs.sync([], 0); return; }
    this.timeU.value += dt; this.tick++;
    this.walks.ahead(px, pz, this.fresh > 0 ? 1000 : 150);
    for (let p: Ped | undefined; (p = this.stale[this.stale.length - 1]) && (!p.strip || p.link || this.walks.ready(p.way));) { this.stale.pop(); if (p.strip && !p.link) p.strip = this.walks.of(p.way).find((t) => t.side === p.side && p!.s > t.from - 1 && p!.s < t.to + 1) ?? p.strip; }
    const { ways } = this.traffic.graph();
    const hx = Math.sin(headingRad), hz = -Math.cos(headingRad);
    if (Math.hypot(px - this.car.x, pz - this.car.z) > 40) this.fresh = 3; else if (ways.length) this.fresh -= dt;
    this.car = { x: px, z: pz, hx, hz, v: Math.abs(carSpeed) };
    const target = Math.round(60 * density), nCross = this.peds.filter((q) => q.cw).length, crowd = new Map<Way, number>();
    let strolling = 0;                                                        // los que dan vueltas a un paseo, aparte de los que van por las calles
    for (const l of this.rounds.values()) for (const { way, half, n } of l) {
      const here = this.peds.filter((q) => q.way === way).length, want = Math.round(n * density); strolling += here;
      if (here < want && Math.hypot(way.pts[0][0] - px, way.pts[0][1] - pz) < 130) this.spawnRound(way, half, px, pz);
      crowd.set(way, here - want);
    }
    if (nCross < Math.round(16 * density)) this.spawnCross(px, pz);
    const walking = this.peds.length - nCross - strolling;
    if (walking < target && ways.length) { this.spawn(px, pz, ways); this.spawn(px, pz, ways); }
    this.roadObst = [];
    const keep: Ped[] = [], here = new Set<Ped>();                      // quien acompaña a otro va siempre detrás de él en la lista
    for (const p of this.peds) {
      if (p.lead) {
        if (!here.has(p.lead)) continue;                             // se ha ido con quien iba
        this.follow(p, p.lead, dt); this.carry(p, dt); keep.push(p);
        continue;
      }
      if (p.cw) {                                                    // peatón de paso de cebra
        const c = p.cw;
        if (Math.hypot(p.x - px, p.z - pz) > 150) continue;
        if (!c.go) {
          p.v += Math.max(-4 * dt, Math.min(2.5 * dt, 0 - p.v));
          c.timer -= dt;
          if (c.timer <= 0 && this.crossReady(c)) c.go = true;
        } else {
          p.v += Math.max(-4 * dt, Math.min(2.5 * dt, WALK_V * p.look.speed - p.v));
          c.a += (p.v * dt) / (c.w + 1.8);
          if (c.a >= 1) { c.a = 0; c.go = false; c.side = (c.side * -1) as 1 | -1; c.timer = 3 + Math.random() * 10; c.trips++; }
          if (c.a > 0.08 && c.a < 0.92) this.roadObst.push({ x: p.x, z: p.z });
        }
        this.placeCross(p); this.carry(p, dt);
        if (c.trips >= 3 && this.unseen(p.x, p.z)) continue;         // tras unas idas y venidas, se va
        keep.push(p);
        continue;
      }
      if (!p.test) {                                                 // se va quien queda lejos o muy atrás, y quien sobra (al anochecer hay menos gente)
        const far = Math.hypot(p.x - px, p.z - pz), spare = p.way.cls === ROUND ? (crowd.get(p.way) ?? 9) - 1 : walking - target - 8;
        if (far > 150 || (this.unseen(p.x, p.z) && ((far > 95 && this.car.v > 3 && (p.x - px) * hx + (p.z - pz) * hz < 0) || (spare > 0 && Math.random() < 0.02)))) continue;
      }
      // se aparta si un coche rápido se le echa encima
      const dxc = p.x - px, dzc = p.z - pz, dc = Math.hypot(dxc, dzc);
      if (dc < 9 && carSpeed > 3 && (dxc * hx + dzc * hz) / (dc || 1) > 0.3 && p.flee <= 0) {
        p.flee = 1.6;
        if (!p.link && p.hx * dxc + p.hz * dzc < 0) { p.dir = -p.dir as 1 | -1; p.v *= 0.3; }
      }
      if (p.flee > 0) p.flee -= dt;
      const target_v = p.flee > 0 ? 3.2 : p.pause > 0 ? 0 : Math.min(p.vwalk, p.most);
      if (p.pause > 0) p.pause -= dt;
      else if (p.flee <= 0 && Math.random() < dt * 0.01) p.pause = 2 + Math.random() * 6;
      p.v += Math.max(-4 * dt, Math.min(2.5 * dt, target_v - p.v));
      if (p.test) this.place(p); else this.step(p, p.v * dt);       // los de prueba (?pedtest=1) caminan sin avanzar
      this.carry(p, dt);
      keep.push(p); here.add(p);
    }
    this.peds = keep;
    const n = Math.min(this.peds.length, MAX_PEDS);
    for (let i = 0; i < n; i++) {
      const p = this.peds[i], lk = p.look;
      this.tmpQ.setFromAxisAngle(this.ay, Math.atan2(p.fx, p.fz));
      const dd = p as Ped & { ox: number; oz: number };
      if (dd.ox === undefined) { dd.ox = 0; dd.oz = 0; }
      stepDodge(dd, p.x, p.z, this.car.v <= STILL && p.v >= 0.3 ? Infinity : px, pz, hx, hz, carSpeed, dt, p.cw ? undefined : this.free);      // quien anda ya rodea el coche si está parado (crowd)
      const qx = p.x + dd.ox, qz = p.z + dd.oz;
      this.tmpM.compose(this.tmpV.set(qx, heightAt(qx, qz) + this.footing(p), qz), this.tmpQ, this.tmpS.set(lk.scale[0], lk.scale[1], lk.scale[2]));
      this.mesh.setMatrixAt(i, this.tmpM);
      this.inst.aLook.setXYZW(i, lk.shirt, lk.pants, lk.skin, lk.hair);
      this.inst.aMisc.setXYZW(i, lk.acc, lk.flags, p.phase, p.v / 1.2);
    }
    let total = n;
    let resolved = 0;
    for (const st of this.stops) {                                   // gente esperando en las paradas cercanas
      if ((st.x - px) ** 2 + (st.z - pz) ** 2 > STOP_R * STOP_R) continue;
      if (!st.spots) {
        st.retry -= dt;
        if (st.retry > 0 || resolved >= 2) continue;
        resolved++;
        if (!this.placeBusStop(st)) { st.retry = 2; continue; }
      }
      if (st.n < st.max) { st.regen -= dt; if (st.regen <= 0) { st.n++; st.regen = 12 + Math.random() * 25; } }
      for (let k = 0; k < st.n && total < MAX_PEDS; k++) {
        const s = st.spots![k], lk = s.look;
        this.tmpQ.setFromAxisAngle(this.ay, s.yaw);
        this.tmpM.compose(this.tmpV.set(s.x, heightAt(s.x, s.z) + (s.lift === undefined ? PAVEMENT : 0.02 + s.lift), s.z), this.tmpQ, this.tmpS.set(lk.scale[0], lk.scale[1], lk.scale[2]));
        this.mesh.setMatrixAt(total, this.tmpM);
        this.inst.aLook.setXYZW(total, lk.shirt, lk.pants, lk.skin, lk.hair);
        this.inst.aMisc.setXYZW(total, lk.acc, lk.flags, k * 1.7, 0);
        total++;
      }
    }
    for (const list of this.seated.values()) {                      // gente sentada en las terrazas cercanas
      for (const s of list) {
        if (total >= MAX_PEDS) break;
        if ((s.x - px) ** 2 + (s.z - pz) ** 2 > 140 * 140) continue;
        const lk = s.look;
        this.tmpQ.setFromAxisAngle(this.ay, s.yaw);
        this.tmpM.compose(this.tmpV.set(s.x, heightAt(s.x, s.z) + (s.lift ?? 0.12), s.z), this.tmpQ, this.tmpS.set(lk.scale[0], lk.scale[1], lk.scale[2]));
        this.mesh.setMatrixAt(total, this.tmpM);
        this.inst.aLook.setXYZW(total, lk.shirt, lk.pants, lk.skin, lk.hair);
        this.inst.aMisc.setXYZW(total, lk.acc, lk.flags, 0, 0);
        total++;
      }
    }
    for (const list of this.beach.values()) {                       // bañistas en la arena (tumbados o de pie)
      for (const s of list) {
        if (total >= MAX_PEDS) break;
        if ((s.x - px) ** 2 + (s.z - pz) ** 2 > 120 * 120) continue;
        const lk = s.look;
        this.tmpQ.setFromAxisAngle(this.ay, s.yaw);
        this.tmpM.compose(this.tmpV.set(s.x, heightAt(s.x, s.z) + 0.02 + (s.lift ?? 0), s.z), this.tmpQ, this.tmpS.set(lk.scale[0], lk.scale[1], lk.scale[2]));
        this.mesh.setMatrixAt(total, this.tmpM);
        this.inst.aLook.setXYZW(total, lk.shirt, lk.pants, lk.skin, lk.hair);
        this.inst.aMisc.setXYZW(total, lk.acc, lk.flags, 0, 0);
        total++;
      }
    }
    this.mesh.count = total;
    this.mesh.instanceMatrix.needsUpdate = true;
    for (const at of Object.values(this.inst)) at.needsUpdate = true;
    // perros: junto a su dueño, del lado de la fachada, con un pequeño vaivén
    const items: DogItem[] = [];
    const tt = this.timeU.value;
    for (let i = 0; i < n; i++) {
      const p = this.peds[i];
      if (p.dog === undefined) continue;
      const rx = -p.fz, rz = p.fx, sd = (p.cw || p.way.cls === ROUND ? 1 : p.side * p.dir) * (p.pair ? -1 : 1);
      const along = -0.5 + Math.sin(tt * 0.8 + p.dog * 40) * 0.45, lat = sd * (0.75 + Math.sin(tt * 1.3 + p.dog * 17) * 0.18);
      const x = p.x + p.fx * along + rx * lat, z = p.z + p.fz * along + rz * lat, dx = x - (p.dogx ??= x), dz = z - (p.dogz ??= z), d = Math.hypot(dx, dz), go = d > 1e-5 ? Math.min(1, ((p.v + 1.3) * dt) / d) : 0;      // al girar el dueño, da la vuelta a su paso
      p.dogx += dx * go; p.dogz += dz * go;
      items.push({ x: p.dogx, z: p.dogz, fx: p.fx + rx * Math.sin(tt * 1.7 + p.dog * 9) * 0.25, fz: p.fz + rz * Math.sin(tt * 1.7 + p.dog * 9) * 0.25, v: Math.max(p.v, 0.2), seed: p.dog, lift: this.footing(p) });
    }
    this.dogs.sync(items, dt);
  }

  /** Solo para depuración (?pedtest=1): 6 peatones andando en línea recta delante del coche. */
  debugAhead(px: number, pz: number, hx: number, hz: number) {
    const way: Way = { id: -1, cls: 'test', ow: 0, w: 0, pts: [[px + hx * 6, pz + hz * 6], [px + hx * 80, pz + hz * 80]], cum: [0, 74], len: 74, tiles: new Set() };
    for (let i = 0; i < 10; i++) {
      const p = this.person(way, 4 + i * 2.2, randomLook(), 1.3); p.dir = 1; p.side = i % 2 ? 1 : -1; p.off = 0.7 + (i % 3) * 0.9; p.phase = i * 1.3; p.test = true; if (i % 3 === 0) p.dog = 0.1 + i * 0.07;
      this.settle(p); this.peds.push(p);
    }
  }

  stats() { return { peds: this.peds.length, sample: this.peds.slice(0, 3).map((q) => [Math.round(q.x), Math.round(q.z), +q.v.toFixed(2)]) }; }

  dispose() {
    this.dogs.dispose();
    this.scene.remove(this.mesh);
    this.mesh.dispose();
    this.geo.dispose();
    this.mat.dispose();
  }
}
