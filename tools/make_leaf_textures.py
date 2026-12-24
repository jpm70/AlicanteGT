"""Texturas de los árboles, hechas por programa (sin fotos): public/world/trees/leaves.webp y bark.webp.

leaves.webp: atlas de 4 × 4 casillas de 256 px (1,15 m cada una). Cada casilla es un ramillete visto de frente: ramillas y hojas en 3D, a su tamaño
real, pintadas con profundidad y con la sombra que se hacen unas a otras. Orden de las casillas (por filas):
  común A · común B · ficus A · ficus B / plátano A · plátano B · naranjo · naranjo con fruta /
  olivo A · olivo B · pino A · pino B / jacaranda · jacaranda en flor · interior de la copa (opaco) · corteza (opaca)
A la derecha del atlas van sus versiones reducidas (512, 256 … 16 px), hechas aquí y no por la tarjeta gráfica: así, de lejos, las copas no se
quedan calvas ni macizas (se conserva la proporción de hueco de cada casilla) ni se manchan unas casillas con otras.

bark.webp: 4 cortezas de 256 × 512 px que se repiten sin costura: agrietada, pino, lisa y plátano.

Uso: python tools/make_leaf_textures.py
"""
from pathlib import Path

import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parent.parent / 'public' / 'world' / 'trees'
CELL, SS, GRID, SPAN = 256, 4, 4, 1.15          # píxeles por casilla, sobremuestreo, casillas por lado, metros por casilla
N = CELL * SS                                   # lado de la casilla al pintar
PX = N / SPAN                                   # píxeles por metro al pintar
FINE = (8, 9, 10, 11, 12, 13)                   # casillas de hoja fina: olivo, pino y jacaranda


def lin(c):
    c = np.asarray(c, float) / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def unit(v):
    return v / max(np.linalg.norm(v), 1e-9)


def blur(a, sigma):
    """Desenfoque gaussiano periódico."""
    f = [np.exp(-2 * (np.pi * sigma * np.fft.fftfreq(n)) ** 2) for n in a.shape]
    return np.fft.ifft2(np.fft.fft2(a) * f[0][:, None] * f[1][None, :]).real


class Cell:
    """Lienzo con profundidad de una casilla. Coordenadas en metros con el centro en el origen; z hacia quien mira."""

    def __init__(self, seed):
        self.r = np.random.default_rng(seed)
        self.rgb = np.zeros((N, N, 3)); self.z = np.full((N, N), -9.0)

    def _patch(self, pts):
        lo = np.floor((pts.min(0)[:2] + SPAN / 2) * PX).astype(int) - 1; hi = np.ceil((pts.max(0)[:2] + SPAN / 2) * PX).astype(int) + 2
        m = SS * 5                                                                  # margen: nada toca el borde de la casilla
        x0, y0 = max(lo[0], m), max(lo[1], m); x1, y1 = min(hi[0], N - m), min(hi[1], N - m)
        if x1 <= x0 or y1 <= y0:
            return None
        X, Y = np.meshgrid((np.arange(x0, x1) + 0.5) / PX - SPAN / 2, (np.arange(y0, y1) + 0.5) / PX - SPAN / 2)
        return (slice(y0, y1), slice(x0, x1)), X, Y

    def half(self, p, d, b, L, W, shape, col, vein):
        """Media hoja: del nervio (p, dirección d) hacia b. `shape(s)` da el ancho relativo a lo largo."""
        c = self._patch(np.array([p, p + d * L, p + b * W, p + d * L + b * W, p + d * L * 0.5 + b * W]))
        det = d[0] * b[1] - d[1] * b[0]
        if c is None or abs(det) < 0.03:                                            # de canto: no se ve
            return
        sl, X, Y = c; x, y = X - p[0], Y - p[1]
        s = (x * b[1] - y * b[0]) / det / L; q = (d[0] * y - d[1] * x) / det / W
        w = shape(np.clip(s, 0, 1)); inside = (s > 0) & (s < 1) & (q >= 0) & (q <= w)
        z = p[2] + d[2] * L * s + b[2] * W * q - 0.10 * L * s * s                   # la punta cae un poco hacia atrás
        k = inside & (z > self.z[sl])
        if not k.any():
            return
        shade = 1 + 0.10 * (0.5 - s) + np.where(q < vein, 0.22, 0.0) - 0.10 * (q / np.maximum(w, 1e-3))
        self.rgb[sl][k] = (col[None, None, :] * shade[..., None])[k]; self.z[sl][k] = z[k]

    def leaf(self, p, d, n, L, W, shape, col, back=None, fold=0.35, vein=0.07):
        """Hoja con pliegue en el nervio; `back`: color del envés."""
        d = unit(d); n = unit(n - d * (n @ d)); b = np.cross(n, d); r = self.r
        c = col if n[2] >= 0 or back is None else back
        lit = 0.72 + 0.30 * abs(n[2]); t = r.normal(0, 0.10)
        for sg in (1, -1):
            self.half(p, d, sg * b * np.cos(fold) + n * np.sin(fold), L, W, shape, c * lit * (1 + sg * t), vein)

    def line(self, a, b, w0, w1, col):
        """Ramilla o acícula: segmento con grosor (m) de w0 a w1."""
        c = self._patch(np.array([a - w0, a + w0, b - w0, b + w0]))
        if c is None:
            return
        sl, X, Y = c; u = (b - a)[:2]; l2 = max(u @ u, 1e-12)
        t = np.clip(((X - a[0]) * u[0] + (Y - a[1]) * u[1]) / l2, 0, 1); w = w0 + (w1 - w0) * t
        dist = np.hypot(X - a[0] - u[0] * t, Y - a[1] - u[1] * t); z = a[2] + (b[2] - a[2]) * t
        k = (dist < w / 2) & (z > self.z[sl])
        self.rgb[sl][k] = (col[None, None, :] * (1.15 - 0.6 * (2 * dist / np.maximum(w, 1e-6)) ** 2)[..., None])[k]; self.z[sl][k] = z[k]

    def ball(self, p, R, col):
        """Fruta redonda."""
        c = self._patch(np.array([p - R, p + R]))
        if c is None:
            return
        sl, X, Y = c; h2 = R * R - (X - p[0]) ** 2 - (Y - p[1]) ** 2; h = np.sqrt(np.maximum(h2, 0)); z = p[2] + h
        k = (h2 > 0) & (z > self.z[sl])
        self.rgb[sl][k] = (col[None, None, :] * (0.45 + 0.75 * h / R)[..., None])[k]; self.z[sl][k] = z[k]

    def finish(self, depth, ao=0.75, solid=None):
        """Sombra entre hojas (lo hundido, oscuro) y reducción a 256 px. Devuelve color lineal y cobertura."""
        a = self.z > -8; z = np.where(a, self.z, -depth)
        s = N / 1024
        hid = np.clip((blur(z, 14 * s) - z) / (depth * 0.8), 0, 1) * 0.6 + np.clip((blur(z, 42 * s) - z) / depth, 0, 1) * 0.6
        deep = 0.50 + 0.50 * np.clip((z + depth) / (2 * depth), 0, 1)
        c = self.rgb * (np.clip(1 - ao * hid, 0.12, 1) * deep)[..., None]
        if solid is not None:
            c = np.where(a[..., None], c, solid); a = np.ones_like(a)
        f = lambda v: v.reshape(CELL, SS, CELL, SS, -1).mean((1, 3))
        al = f(a.astype(float)[..., None])
        return f(c * a[..., None]) / np.maximum(al, 1e-6), al[..., 0]


def ovate(s): return (4 * s * (1 - s)) ** 0.72 * (1.18 - 0.42 * s)
def elliptic(s): return (4 * s * (1 - s)) ** 0.62
def lance(s): return (4 * s * (1 - s)) ** 0.85
def lobe(s): return (4 * s * (1 - s)) ** 0.9 * (0.75 + 0.5 * s)


def vary(r, col, amp=0.16, warm=0.10):
    """Cada hoja, un verde: más clara o más oscura, más amarilla o más azulada."""
    w = r.normal(0, warm)
    return np.asarray(col) * np.exp(r.normal(0, amp)) * np.array([1 + w, 1 + 0.25 * w, 1 - w])


def twigs(c, count, reach, depth, inner=0.30):
    """Ramillas que salen del centro del ramillete hacia fuera y hacia quien mira, repartidas por igual. Da (inicio, punta)."""
    r, tips = c.r, []
    for _ in range(count):
        best, bd = None, -1
        for _ in range(12):                                                         # el candidato más alejado de los ya puestos
            a, d = r.random() * 2 * np.pi, np.sqrt(r.random()); t = np.array([np.cos(a), np.sin(a)]) * d / (abs(np.cos(a)) ** 3 + abs(np.sin(a)) ** 3) ** (1 / 3)      # cuadrado redondeado: aprovecha la casilla
            m = min([np.hypot(*(t - u)) for u in tips], default=9)
            if m > bd: best, bd = t, m
        tips.append(best)
    out = []
    for t in tips:
        d = min(np.hypot(*t), 1.0); k = reach * (0.84 + 0.16 * r.random())
        z = depth * (1 - d * d) * (0.35 + 0.65 * r.random()) - depth * 0.45 * d
        tip = np.array([t[0] * k, t[1] * k, z]); a = r.normal(0, 0.05, 3); a[:2] += tip[:2] * inner; a[2] = -depth * 0.8
        out.append((a, tip))
    order = np.argsort([o[1][2] for o in out])
    return [out[i] for i in order]


def curve(a, b, r, bend=0.05):
    m = (a + b) / 2 + r.normal(0, bend, 3)
    return lambda t: (1 - t) ** 2 * a + 2 * t * (1 - t) * m + t * t * b


WOOD = lin([92, 74, 54])


def spray(c, count, per, L, W, shape, col, back=None, reach=0.47, depth=0.16, young=None, ang=0.95, pairs=False, start=0.25, tilt=0.55, old=0.03, wood=WOOD, tw=0.007):
    """Ramillete de hoja ancha: `count` ramillas con `per` hojas alternas (o por pares) cada una."""
    r = c.r
    for a, b in twigs(c, count, reach, depth):
        f = curve(a, b, r); P = [f(t) for t in np.linspace(0, 1, 6)]
        for i in range(5): c.line(P[i], P[i + 1], tw * (1 - 0.13 * i), tw * (0.87 - 0.13 * i), wood)
        for i in range(per):
            t = start + (1 - start) * (i + 0.5) / per; p = f(t); d = unit(f(min(t + 0.05, 1.05)) - f(t - 0.05))
            for sg in ((1, -1) if pairs else (1 if i % 2 else -1,)):
                side = unit(np.cross([0, 0, 1], d) + r.normal(0, 0.25, 3)); g = ang * (1 - 0.35 * t) + r.normal(0, 0.16)
                ld = d * np.cos(g) + sg * side * np.sin(g) + np.array([0, 0, r.normal(0.12, 0.25)])
                n = np.array([0, 0, 1.0]) + r.normal(0, tilt, 3)
                k = vary(r, young if young is not None and t > 0.82 and r.random() < 0.6 else col)
                if r.random() < old: k = vary(r, lin([150, 128, 58]))
                c.leaf(p, ld, n, L * r.uniform(0.75, 1.12), W * r.uniform(0.85, 1.1), shape, k, None if back is None else vary(r, back, 0.10, 0.04))
        d = unit(f(1.0) - f(0.9)); c.leaf(f(1.0), d + r.normal(0, 0.2, 3), np.array([0, 0, 1.0]) + r.normal(0, tilt * 0.7, 3), L, W, shape, vary(r, young if young is not None else col))


def comun(seed):
    c = Cell(seed); spray(c, 50, 11, 0.080, 0.022, ovate, lin([86, 107, 52]), lin([112, 128, 82]), young=lin([116, 134, 64])); return c.finish(0.16)


def ficus(seed):
    c = Cell(seed); spray(c, 60, 11, 0.076, 0.020, elliptic, lin([52, 78, 38]), lin([92, 110, 66]), young=lin([98, 126, 52]), depth=0.17, tilt=0.5, old=0.01, wood=lin([110, 100, 86])); return c.finish(0.17, 0.8)


def platano(seed):
    c = Cell(seed); r = c.r; col, back = lin([106, 126, 58]), lin([140, 152, 104])
    for a, b in twigs(c, 32, 0.43, 0.17):
        f = curve(a, b, r); P = [f(t) for t in np.linspace(0, 1, 6)]
        for i in range(5): c.line(P[i], P[i + 1], 0.008, 0.007, WOOD)
        for i in range(5):
            t = 0.2 + 0.2 * i; p = f(t); w = r.random() * 2 * np.pi; d0 = unit(np.array([np.cos(w), np.sin(w), 0.15]) + unit(b - a) * 0.7)
            n = unit(np.array([0, 0, 1.0]) + r.normal(0, 0.42, 3)); n = unit(n - d0 * (n @ d0)); s = np.cross(n, d0); k = vary(r, col); q = vary(r, back, 0.1, 0.04); S = r.uniform(0.75, 1.1)
            p1 = p + d0 * 0.03; c.line(p, p1, 0.003, 0.003, lin([130, 128, 70]))
            for g, l in ((-1.25, 0.58), (1.25, 0.58), (-0.62, 0.86), (0.62, 0.86), (0, 1.0)):          # cinco lóbulos
                c.leaf(p1, d0 * np.cos(g) + s * np.sin(g), n, 0.125 * l * S, 0.032 * S, lobe, k, q, fold=0.12, vein=0.05)
    return c.finish(0.17)


def naranjo(seed, fruit):
    c = Cell(seed); r = c.r
    spray(c, 54, 10, 0.086, 0.023, ovate, lin([50, 78, 34]), lin([88, 108, 58]), young=lin([92, 120, 46]), depth=0.17, tilt=0.5, old=0.01)
    for _ in range(9 if fruit else 0):
        a, d = r.random() * 2 * np.pi, 0.40 * np.sqrt(r.random()); c.ball(np.array([np.cos(a) * d, np.sin(a) * d, r.uniform(0.00, 0.07)]), r.uniform(0.032, 0.040), vary(r, lin([232, 128, 22]), 0.08, 0.04))
    return c.finish(0.17, 0.8)


def olivo(seed):
    c = Cell(seed); spray(c, 62, 15, 0.062, 0.0078, lance, lin([104, 114, 82]), lin([164, 170, 148]), depth=0.16, ang=0.75, pairs=True, start=0.12, tilt=0.9, old=0.01, wood=lin([128, 120, 104]), tw=0.005)
    return c.finish(0.16, 0.65)


def pino(seed):
    c = Cell(seed); r = c.r; col = lin([92, 110, 58])
    for a, b in twigs(c, 62, 0.43, 0.19):
        f = curve(a, b, r, 0.04); P = [f(t) for t in np.linspace(0, 1, 7)]
        for i in range(6): c.line(P[i], P[i + 1], 0.010 - 0.001 * i, 0.009 - 0.001 * i, lin([112, 84, 64]))
        for i in range(82):                                                         # penacho redondo: agujas de 7 a 11 cm alrededor de la punta de la ramilla
            t = 0.74 + 0.28 * np.sqrt(r.random()); p = f(t); d = unit(f(min(t + 0.05, 1.05)) - f(t - 0.05)); v = unit(np.cross(d, r.normal(0, 1, 3))); g = r.uniform(0.15, 1.75)
            q = p + (d * np.cos(g) + v * np.sin(g)) * r.uniform(0.065, 0.110); m = (p + q) / 2 + d * 0.004; k = vary(r, col, 0.20, 0.08)
            c.line(p, m, 0.0036, 0.0034, k * 0.78); c.line(m, q, 0.0034, 0.0022, k * 1.22)
    return c.finish(0.17, 0.7)


def fern(c, p, d, n, L, col):
    """Hoja de jacaranda: dos veces compuesta, como un helecho."""
    r = c.r; d = unit(d); n = unit(n - d * (n @ d)); s = np.cross(n, d); c.line(p, p + d * L, 0.004, 0.002, lin([120, 126, 66]))
    for i in range(10):
        t = 0.14 + 0.86 * i / 10; l = L * 0.32 * np.sin(np.pi * (0.12 + 0.80 * t)) ** 0.8
        for sg in (1, -1):
            q = p + d * L * t - n * 0.05 * L * t * t; e = unit(d * 0.42 + sg * s + n * r.normal(0, 0.12)); f = np.cross(n, e); k = vary(r, col, 0.12, 0.06); m = max(4, int(l / 0.0066))
            for j in range(m):
                o = q + e * l * (j + 0.5) / m; w = 0.0082 * np.sin(np.pi * (0.15 + 0.8 * j / m)) ** 0.5
                for h in (1, -1): c.leaf(o, unit(e * 0.55 + h * f), n, w, 0.0024, elliptic, k, None, 0.0, 0.0)


def jacaranda(seed, bloom):
    c = Cell(seed); r = c.r; col = lin([98, 122, 54])
    for a, b in twigs(c, 14 if bloom else 30, 0.42, 0.17):
        w = np.arctan2(b[1], b[0]) + r.normal(0, 0.9); d = np.array([np.cos(w), np.sin(w), r.normal(0.05, 0.2)]); c.line(a, b * 0.6, 0.008, 0.005, WOOD)
        fern(c, b * 0.45, d, np.array([0, 0, 1.0]) + r.normal(0, 0.35, 3), r.uniform(0.24, 0.32), col)
    if bloom:
        for a, b in twigs(c, 30, 0.45, 0.15):                                       # racimos de flores en forma de trompeta
            c.line(a, b, 0.006, 0.003, lin([110, 96, 70])); u = unit(b - a)
            for _ in range(44):
                p = b - u * r.uniform(-0.02, 0.15) + r.normal(0, 0.030, 3); v = unit(u * 0.3 + r.normal(0, 1, 3) + np.array([0, 0, 0.5]))
                c.leaf(p, v, np.array([0, 0, 1.0]) + r.normal(0, 0.6, 3), r.uniform(0.032, 0.046), 0.0105, lobe, vary(r, lin([148, 124, 200]), 0.14, 0.05), lin([176, 156, 214]), 0.3, 0.0)
    return c.finish(0.17, 0.65)


def inside(seed):
    """Interior de la copa: hojas en penumbra, sin huecos."""
    c = Cell(seed); spray(c, 90, 9, 0.085, 0.024, ovate, lin([70, 90, 46]), lin([84, 100, 60]), reach=0.80, depth=0.14, tilt=0.8)
    rgb, _ = c.finish(0.14, 0.9, lin([16, 20, 12])); return rgb, np.ones((CELL, CELL))


# ---------- cortezas (se repiten sin costura) ----------
def noise(h, w, fy, fx, seed, power=1.0):
    """Ruido periódico de media 0 y desviación 1 con detalle de tamaño ~(h/fy, w/fx)."""
    r = np.random.default_rng(seed); ky, kx = np.fft.fftfreq(h) * h, np.fft.fftfreq(w) * w
    k = np.hypot(ky[:, None] / fy, kx[None, :] / fx); s = np.exp(-k * k) if power <= 0 else 1 / (1 + k ** (2 + power))
    a = np.fft.ifft2(np.fft.fft2(r.normal(size=(h, w))) * s).real; a -= a.mean(); return a / a.std()


def step(a, lo, hi):
    t = np.clip((a - lo) / (hi - lo), 0, 1); return t * t * (3 - 2 * t)


def warp(a, dy, dx):
    h, w = a.shape; y, x = np.mgrid[0:h, 0:w]; return a[(y + dy.astype(int)) % h, (x + dx.astype(int)) % w]


def ridges(h, w, fy, fx, seed):
    """Placas separadas por grietas: distancia a los bordes de un mosaico de Voronoi periódico estirado."""
    r = np.random.default_rng(seed); n = int(fy * fx); py, px = r.random(n) * h, r.random(n) * w; y, x = np.mgrid[0:h, 0:w]; sy, sx = fy / h, fx / w
    d1 = np.full((h, w), 9.0); d2 = d1.copy(); who = np.zeros((h, w), int)
    for i in range(n):
        dy = np.abs(y - py[i]); dy = np.minimum(dy, h - dy) * sy; dx = np.abs(x - px[i]); dx = np.minimum(dx, w - dx) * sx; d = np.hypot(dy, dx)
        k = d < d1; d2 = np.where(k, d1, np.minimum(d2, d)); d1 = np.where(k, d, d1); who = np.where(k, i, who)
    return d2 - d1, r.random(n)[who]


def bark(kind, h=512, w=256):
    n1, n2, n3 = noise(h, w, 6, 6, 11 + kind), noise(h, w, 30, 30, 21 + kind), noise(h, w, 120, 90, 31 + kind)
    if kind == 0:                                                                   # agrietada: crestas verticales que se cruzan
        e, id_ = ridges(h, w, 4, 15, 5); e, id_ = (warp(v, n1 * 6, n1 * 5 + n2 * 2) for v in (e, id_))
        up = step(e, 0.02, 0.50); t = 0.30 + 0.70 * up; c = lin([152, 136, 114]) * (1 + 0.16 * (id_[..., None] - 0.5)) * (t * (1 + 0.10 * n2 + 0.09 * n3))[..., None]
        c = c * (1 + 0.06 * n1[..., None] * np.array([1, 0.6, 0.1]))
    elif kind == 1:                                                                 # pino: placas rojizas con grietas oscuras
        e, id_ = ridges(h, w, 11, 7, 8); e, id_ = (warp(v, n2 * 5, n1 * 5 + n2 * 4) for v in (e, id_))
        up = step(e, 0.02, 0.26); c = (lin([78, 62, 50]) * 0.45 * (1 - up[..., None]) + up[..., None] * (lin([140, 104, 80]) * (1 - id_[..., None]) + lin([122, 102, 88]) * id_[..., None])) * (1 + 0.12 * n2 + 0.12 * n3)[..., None]
    elif kind == 2:                                                                 # lisa: gris, con lenticelas y anillos suaves
        ring = noise(h, w, 40, 3, 41); dots = step(noise(h, w, 90, 40, 42), 1.5, 2.2)
        c = lin([138, 128, 112]) * (1 + 0.10 * n1 + 0.07 * n2 + 0.06 * n3 + 0.05 * ring - 0.28 * dots)[..., None]
    else:                                                                           # plátano: se desconcha a manchas crema, verdosas y pardas
        a, b = noise(h, w, 4, 4, 51, 0.8) + 0.12 * n2, noise(h, w, 5, 5, 52, 0.8) + 0.12 * n2
        c = np.broadcast_to(lin([158, 152, 122]), (h, w, 3)).copy(); m = step(a, 0.10, 0.22)[..., None]; c = c * (1 - m) + lin([190, 180, 148]) * m; m = step(b, 0.55, 0.66)[..., None]; c = c * (1 - m) + lin([128, 118, 96]) * m
        c = c * (1 + 0.07 * n3 + 0.05 * n1)[..., None]
    return np.clip(c, 0.004, 1)


# ---------- atlas y versiones reducidas ----------
def halve(rgb, al):
    f = lambda v: v.reshape(v.shape[0] // 2, 2, v.shape[1] // 2, 2, -1).mean((1, 3))
    a = f(al[..., None]); return f(rgb * al[..., None]) / np.maximum(a, 1e-6), a[..., 0]


def spread(rgb, al):
    """Extiende el color de las hojas por los huecos: al filtrar no aparecen bordes negros."""
    lv = [(rgb, al)]
    while lv[-1][0].shape[0] > 1: lv.append(halve(*lv[-1]))
    fill = lv[-1][0]
    for c, a in reversed(lv[:-1]):
        up = fill.repeat(2, 0).repeat(2, 1); k = np.clip(a * 4, 0, 1)[..., None]; fill = c * k + up * (1 - k)
    return fill


def keep(al, target, rough, seed):
    """Escala la cobertura para que la parte que supera el corte (0,5) siga siendo `target`. `rough`: grano, para que un penacho de agujas no se quede en un dedo liso."""
    if target >= 0.999: return np.ones_like(al)
    al = np.clip(al + rough * np.random.default_rng(seed).uniform(-1, 1, al.shape) * 4 * al * (1 - al), 0, 1)
    lo, hi = 0.2, 8.0
    for _ in range(30):
        m = (lo + hi) / 2
        if (al * m > 0.5).mean() > target: hi = m
        else: lo = m
    return np.clip(al * lo, 0, 1)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    cells = [comun(1), comun(2), ficus(3), ficus(4), platano(5), platano(6), naranjo(7, False), naranjo(8, True), olivo(9), olivo(10), pino(11), pino(12), jacaranda(13, False), jacaranda(14, True), inside(15)]
    b = bark(0)[:512:2, :256]; cells.append((b, np.ones((CELL, CELL))))
    A = CELL * GRID; sheet = np.zeros((A, A + A // 2, 4)); size, x, y = A, 0, 0; lv = []
    for rgb, al in cells:
        t = (al > 0.5).mean(); chain = [(rgb, al)]
        while chain[-1][0].shape[0] > 4: chain.append(halve(*chain[-1]))
        lv.append([(spread(c, a), a if i == 0 else keep(a, t, 0.45 if len(lv) in FINE else 0.20, 100 + i)) for i, (c, a) in enumerate(chain)]); print(f'{len(lv) - 1:2d} hojas {t:.0%} color {np.round(srgb((rgb * al[..., None]).sum((0, 1)) / al.sum()) * 255).astype(int)}')
    for i in range(7):
        s = CELL >> i
        for k in range(16):
            c, a = lv[k][i]; gy, gx = y + (k // GRID) * s, x + (k % GRID) * s; sheet[gy:gy + s, gx:gx + s, :3] = srgb(c); sheet[gy:gy + s, gx:gx + s, 3] = a
        if i == 0: x, y = A, 0
        else: y += s * GRID
    im = Image.fromarray(np.round(sheet * 255).astype(np.uint8)); im.save(OUT / 'leaves.webp', quality=82, alpha_quality=90, method=6, exact=True)
    bk = np.concatenate([bark(k) for k in range(4)], 1); Image.fromarray(np.round(srgb(bk) * 255).astype(np.uint8)).save(OUT / 'bark.webp', quality=80, method=6)
    for f in ('leaves.webp', 'bark.webp'): print(f, Image.open(OUT / f).size, (OUT / f).stat().st_size // 1024, 'KB')


if __name__ == '__main__':
    main()
