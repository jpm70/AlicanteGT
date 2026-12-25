"""Texturas de las palmeras, hechas por programa (sin fotos): public/world/trees/palms.webp y palmbark.webp.

palms.webp: atlas de 1024 × 1024 px. Cada hoja está pintada foliolo a foliolo, a su tamaño:
  fila 0: hoja de datilera, entera (4,1 m, el pecíolo a la izquierda)
  fila 1: hoja de palmera canaria, entera (4,6 m)
  fila 2: abanico de washingtonia · abanico viejo, con las puntas secas · abanico seco, plegado y colgando · racimo de dátiles
  fila 3: hoja seca de datilera y, debajo, hoja joven sin abrir · tocones de las hojas cortadas (opaco) · barba de hojas secas (opaco) · pecíolo (opaco)
A la derecha del atlas van sus versiones reducidas, como en leaves.webp (make_leaf_textures.py): de lejos, las copas no se quedan calvas ni macizas.

palmbark.webp: 1024 × 512 px, tres troncos que se repiten sin costura: canaria (512 px), datilera (256) y washingtonia (256).

Uso: python tools/make_palm_textures.py
"""
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from PIL import Image

from make_leaf_textures import OUT, blur, halve, keep, lin, noise, srgb, step

SIDE, SS, LEVELS = 1024, 4, 7
# casillas: nombre → (x, y, ancho, alto) en px; las opacas, abajo a la derecha (el sombreador de las hojas no las recorta)
CELLS = {
    'date': (0, 0, 1024, 256), 'canary': (0, 256, 1024, 256),
    'fan': (0, 512, 256, 256), 'fanold': (256, 512, 256, 256), 'fandead': (512, 512, 256, 256), 'fruit': (768, 512, 256, 256),
    'dead': (0, 768, 512, 128), 'spear': (0, 896, 512, 128),
    'boots': (512, 768, 256, 256), 'thatch': (768, 768, 128, 256), 'stem': (896, 768, 128, 256),
}
SOLID = ('boots', 'thatch', 'stem')


class Sheet:
    """Lienzo con profundidad: `w` × `h` metros en `pw` × `ph` píxeles, pintado a SS veces su tamaño."""

    def __init__(self, seed, w, h, pw, ph):
        self.r = np.random.default_rng(seed); self.w, self.h, self.pw, self.ph = w, h, pw, ph
        self.kx, self.ky = pw * SS / w, ph * SS / h                                 # píxeles por metro
        self.rgb = np.zeros((ph * SS, pw * SS, 3)); self.z = np.full((ph * SS, pw * SS), -9.0)

    def patch(self, x0, y0, x1, y1):
        """Trozo del lienzo que abarca ese rectángulo (m; y = 0 en el centro) y las coordenadas de sus píxeles."""
        H, W = self.z.shape; m = 3 * SS
        a, b = max(int(x0 * self.kx) - 1, m), min(int(x1 * self.kx) + 2, W - m)
        c, d = max(int((y0 + self.h / 2) * self.ky) - 1, m), min(int((y1 + self.h / 2) * self.ky) + 2, H - m)
        if b <= a or d <= c:
            return None
        X, Y = np.meshgrid((np.arange(a, b) + 0.5) / self.kx, (np.arange(c, d) + 0.5) / self.ky - self.h / 2)
        return (slice(c, d), slice(a, b)), X, Y

    def put(self, sl, k, col, z):
        k = k & (z > self.z[sl])
        if k.any():
            self.rgb[sl][k] = col[k]; self.z[sl][k] = np.broadcast_to(z, k.shape)[k]

    def blade(self, x, y, ang, L, W, col, z=0.0, bend=0.0, fold=0.20, dry=None, dryto=0.0, foot=0.72, peak=0.24):
        """Foliolo: sale de (x, y) con el ángulo `ang`, doblado en V (una mitad más clara) y combado de lado `bend`. `dry`: color de la punta seca, que ocupa `dryto` del largo."""
        d = np.array([np.cos(ang), np.sin(ang)]); n = np.array([-d[1], d[0]]); e = d * L + n * bend * L; g = W + abs(bend) * L * 0.3
        c = self.patch(min(x, x + e[0]) - g, min(y, y + e[1]) - g, max(x, x + e[0]) + g, max(y, y + e[1]) + g)
        if c is None:
            return
        sl, X, Y = c; X, Y = X - x, Y - y
        s = (X * d[0] + Y * d[1]) / L; q = (X * n[0] + Y * n[1] - bend * L * s * s) / W
        t = np.clip(s, 0, 1); w = np.where(t < peak, 0.55 + 0.45 * np.sin(np.pi / 2 * t / peak), np.clip(1 - np.clip((t - peak) / (1 - peak), 0, 1) ** 1.9, 0, 1) ** 0.85)
        inside = (s > 0) & (s < 1) & (np.abs(q) <= w); v = q / np.maximum(w, 1e-3)
        lum = (1 + fold * np.tanh(v * 5)) * (foot + (1 - foot) * np.clip(t * 4.5, 0, 1)) * (1 + 0.16 * (np.abs(v) < 0.14) - 0.14 * (np.abs(v) > 0.86)) * (0.96 + 0.10 * t)
        k = np.broadcast_to(np.asarray(col, float), (*s.shape, 3))
        if dry is not None and dryto > 0:
            m = np.clip((t - (1 - dryto)) / 0.12, 0, 1)[..., None]; k = k * (1 - m) + np.asarray(dry) * m
        self.put(sl, inside, k * lum[..., None], z - 0.02 * t)

    def rod(self, P, w0, w1, c0, c1, z=0.3, curve=1.0):
        """Nervio, pecíolo o tallo: línea quebrada `P` cuyo grosor va de w0 a w1; redonda (clara en el centro)."""
        P = np.asarray(P, float); n = len(P) - 1
        for i in range(n):
            a, b = P[i], P[i + 1]; g = max(w0, w1)
            c = self.patch(min(a[0], b[0]) - g, min(a[1], b[1]) - g, max(a[0], b[0]) + g, max(a[1], b[1]) + g)
            if c is None:
                continue
            sl, X, Y = c; u = b - a; t = np.clip(((X - a[0]) * u[0] + (Y - a[1]) * u[1]) / max(u @ u, 1e-12), 0, 1); f = (i + t) / n
            w = (w0 + (w1 - w0) * f ** curve) / 2; d = np.hypot(X - a[0] - u[0] * t, Y - a[1] - u[1] * t); m = f[..., None]
            self.put(sl, d < w, (np.asarray(c0) * (1 - m) + np.asarray(c1) * m) * (1.18 - 0.75 * (d / np.maximum(w, 1e-6)) ** 2)[..., None], z)

    def finish(self, ao=0.65, depth=0.10, solid=None):
        """Sombra de unos foliolos en otros y reducción a su tamaño. Devuelve color lineal y cobertura."""
        a = self.z > -8; z = np.where(a, self.z, -depth)
        hid = np.clip((blur(z, 5.0 * SS) - z) / depth, 0, 1) * 0.55 + np.clip((blur(z, 1.8 * SS) - z) / depth, 0, 1) * 0.55
        c = self.rgb * np.clip(1 - ao * hid, 0.25, 1)[..., None]
        if solid is not None:
            c = np.where(a[..., None], c, solid); a = np.ones_like(a)
        f = lambda v: v.reshape(self.ph, SS, self.pw, SS, -1).mean((1, 3)); al = f(a.astype(float)[..., None])
        return f(c * a[..., None]) / np.maximum(al, 1e-6), al[..., 0]


def tone(r, col, amp=0.13, warm=0.07):
    """Cada foliolo, un verde."""
    w = r.normal(0, warm); return np.asarray(col) * np.exp(r.normal(0, amp)) * np.array([1 + w, 1 + 0.2 * w, 1 - w])


def pinnate(seed, L, H, pw, ph, per, reach, width, gamma, col, alt, rib, bare=0.13, ranks=2, clump=0.0, jitter=0.10, dry=0.10, brown=None, curl=0.06, thick=0.050):
    """Hoja de palmera pinnada, tendida a lo largo de x. `per`: foliolos por lado; `reach`: su largo; `gamma`: ángulo con el nervio en la base y en la punta; `ranks`: planos en que nacen."""
    c = Sheet(seed, L, H, pw, ph); r = c.r; straw = lin([176, 150, 92]) if brown is None else brown
    for sg in (1, -1):
        for i in range(per):
            t = bare + (0.945 - bare) * (i + 0.5) / per; g = np.floor(i / 4) if clump else 0
            t += r.normal(0, 0.0015) + (clump * (0.5 - ((i % 4) + 0.5) / 4) * 4 / per if clump else 0)      # los de la datilera nacen en grupitos
            u = (t - bare) / (1 - bare); size = np.clip(0.30 + 3.2 * u, 0, 1) * (1 - 0.55 * u ** 3.2)
            size *= 1 - 0.45 * np.clip((u - 0.86) / 0.14, 0, 1)                                         # la hoja acaba en punta
            a = gamma[0] + (gamma[1] - gamma[0]) * u ** 0.8 + r.normal(0, jitter); k = int(r.integers(ranks)); lv = (k + 0.5) / ranks - 0.5
            a += lv * 0.22 * (1 if ranks > 1 else 0)
            tint = tone(r, col if r.random() < 0.68 else alt) * (0.86 + 0.30 * (k / max(ranks - 1, 1)))
            old = r.random() < dry; tint = tint if not old else tint * 0.5 + straw * 0.5
            c.blade(L * t, sg * 0.004, sg * a, reach * size * r.uniform(0.88, 1.08), width * (0.75 + 0.25 * size) * r.uniform(0.85, 1.12) / 2, tint, z=lv * 0.10 + r.uniform(-0.02, 0.02),
                    bend=-sg * abs(r.normal(curl, 0.05)), fold=0.22 * sg, dry=straw, dryto=r.uniform(0.02, 0.10) if r.random() < 0.55 else 0)
        for i in range(9):                                                                                 # espinas del pecíolo
            t = 0.045 + (bare - 0.03) * i / 9; c.blade(L * t, 0, sg * 0.95, 0.05 + 0.10 * i / 9, 0.006, rib * 0.9, z=0.05)
    c.rod([(0, 0), (L * 0.05, 0), (L * 0.30, 0), (L * 0.95, 0)], thick, 0.006, rib, rib * np.array([0.72, 0.86, 0.62]), curve=0.8)
    c.rod([(0, 0), (L * 0.022, 0)], thick * 2.1, thick * 1.1, rib * np.array([0.9, 0.72, 0.52]), rib)      # la base se ensancha y abraza el tronco
    return c


def polar(c, cx, cy):
    """Radio y ángulo (0 = hacia arriba en la imagen) de cada píxel respecto a (cx, cy)."""
    H, W = c.z.shape; X, Y = np.meshgrid((np.arange(W) + 0.5) / c.kx - cx, cy - ((np.arange(H) + 0.5) / c.ky - c.h / 2)); return np.hypot(X, Y), np.arctan2(X, Y)


FAN = dict(span=1.56, hub=0.20, R=0.76, open=2.45)                                                       # abanico: lado de la casilla (m), centro bajo la mitad, radio y apertura (rad a cada lado)


def fan(seed, dry):
    """Abanico de washingtonia: segmentos soldados hasta media lámina y sueltos después, con las puntas partidas y sus hilos."""
    S = FAN['span']; c = Sheet(seed, S, S, 256, 256); r = c.r; n = 46; rad, th = polar(c, S / 2, FAN['hub']); O = FAN['open']; dt = 2 * O / n
    i = np.clip(np.floor((th + O) / dt), 0, n - 1).astype(int); mid = -O + dt * (np.arange(n) + 0.5)
    R = FAN['R'] * (1 - 0.30 * (np.abs(mid) / O) ** 2.2) * r.uniform(0.92, 1.04, n); F = R * r.uniform(0.44, 0.56, n); side = r.normal(0, 0.09, n)
    green, lite, straw = lin([112, 142, 62]), lin([156, 172, 88]), lin([190, 164, 108]); tints = np.array([tone(r, green, 0.11, 0.06) for _ in range(n)])
    tan = np.where(r.random(n) < (0.75 if dry else 0.18), r.uniform(0.25, 0.75, n) if dry else r.uniform(0.05, 0.20, n), 0.02)
    for j in range(n):                                                                                     # las puntas sueltas se comban un poco hacia un lado y se cruzan con las vecinas
        u = np.clip((rad - F[j]) / (R[j] - F[j]), 0, 1); dl = (th - mid[j]) * rad - side[j] * R[j] * 0.5 * u * u
        hw = F[j] * dt / 2 * 1.02 * np.where(rad < F[j], rad / F[j], np.clip(1 - u ** 1.5, 0, 1) ** 0.8); k = (np.abs(dl) <= hw) & (rad < R[j]) & (np.abs(th - mid[j]) < 0.5)
        v = dl / np.maximum(hw, 1e-4); lum = (1 + 0.30 * np.tanh(v * 3.5)) * (1 + 0.20 * (np.abs(v) < 0.12)) * (1 - 0.20 * (np.abs(v) > 0.88)); m = np.clip((0.42 - rad / FAN['R']) * 2.2, 0, 1)[..., None]
        col = tints[j] * (1 - m) + lite * m; w = np.clip((rad / R[j] - (1 - tan[j])) / 0.10, 0, 1)[..., None]; col = col * (1 - w) + straw * r.uniform(0.75, 1.15) * w
        z = np.where(k, 0.02 * v + 0.012 * r.normal() + (0.02 if j % 2 else 0) * u, -9); kk = k & (z > c.z); c.rgb[kk] = (col * lum[..., None])[kk]; c.z[kk] = z[kk]
    for j in range(0, n, 2):                                                                               # hilos blancos entre los segmentos
        a, q = mid[j] + dt / 2, F[j] * r.uniform(1.0, 1.25); p = [np.array([S / 2 + np.sin(a) * q, FAN['hub'] - np.cos(a) * q])]
        for _ in range(3): a += r.normal(0, 0.8); p.append(p[-1] + np.array([np.sin(a), -np.cos(a)]) * 0.05)
        c.rod(p, 0.005, 0.003, lin([214, 206, 178]), lin([196, 180, 140]), z=0.1)
    c.rod([(S / 2, S / 2), (S / 2, FAN['hub']), (S / 2, FAN['hub'] - 0.16)], 0.036, 0.010, lin([150, 142, 70]), lin([170, 176, 96]), z=0.2)
    return c.finish(0.5, 0.08)


def fandead(seed):
    """Abanico seco: cuelga del pecíolo (arriba) con los segmentos plegados y revueltos."""
    S = 1.56; c = Sheet(seed, S, S, 256, 256); r = c.r; top = np.array([S / 2, -S / 2 + 0.30]); cols = [lin([176, 146, 106]), lin([148, 116, 82]), lin([196, 170, 130]), lin([120, 92, 66])]
    for _ in range(64):
        a = np.pi / 2 + r.normal(0, 0.27); o = top + np.array([r.normal(0, 0.035), r.uniform(0, 0.16)])
        c.blade(o[0], o[1], a, r.uniform(0.62, 1.10), r.uniform(0.012, 0.026), tone(r, cols[r.integers(4)], 0.14, 0.05), z=r.uniform(-0.06, 0.06), bend=r.normal(0, 0.10), fold=0.25, foot=0.60, peak=0.45)
    c.rod([(S / 2, -S / 2 + 0.02), (S / 2 + 0.01, -S / 2 + 0.20), top], 0.045, 0.034, lin([150, 110, 74]), lin([164, 128, 88]))
    return c.finish(0.7, 0.10)


def fruit(seed):
    """Racimo de dátiles: tallo naranja que se curva y ramas colgando con los frutos."""
    S = 1.30; c = Sheet(seed, S, S, 256, 256); r = c.r; o0, o1 = lin([222, 158, 58]), lin([206, 134, 44]); knot = np.array([S * 0.52, -S / 2 + 0.36])
    for _ in range(46):
        a = np.pi / 2 + r.normal(0, 0.42); L = r.uniform(0.42, 0.72); p0 = knot + np.array([r.normal(0, 0.02), r.uniform(-0.10, 0.05)]); d = np.array([np.cos(a), np.sin(a)]); P = [p0 + d * L * t + np.array([0, 0.10 * t * t]) for t in np.linspace(0, 1, 5)]; z = r.uniform(-0.06, 0.06)
        P = [np.array([p[0], min(p[1], S / 2 - 0.05)]) for p in P]; c.rod(P, 0.009, 0.006, tone(r, o0, 0.08, 0.03), tone(r, o1, 0.08, 0.03), z=z)
        for q in np.linspace(0.30, 1, 9):
            j = min(int(q * 4), 3); p = P[j] + (P[j + 1] - P[j]) * (q * 4 - j) + r.normal(0, 0.008, 2); s = r.uniform(0.020, 0.026); c.rod([p, p + np.array([r.normal(0, 0.006), s])], s, s * 0.9, *(tone(r, lin([188, 104, 40]) if r.random() < 0.7 else lin([214, 150, 58]), 0.14, 0.05),) * 2, z=z + 0.03)
    c.rod([(S * 0.10, -S / 2 + 0.06), (S * 0.30, -S / 2 + 0.05), (S * 0.46, -S / 2 + 0.14), tuple(knot)], 0.044, 0.030, lin([196, 170, 74]), o0)
    return c.finish(0.6, 0.10)


# ---------- piezas opacas y troncos ----------
def lattice(h, w, rows, cols, seed, wob=0.10, turn=1):
    """Tresbolillo periódico, en espiral (`turn` pares de filas sube por vuelta): para cada píxel, su pieza (fila, columna), lo que dista de su centro (en anchos y altos de pieza) y un número al azar por pieza."""
    r = np.random.default_rng(seed); y, x = np.mgrid[0:h, 0:w]; best = np.full((h, w), 9e9); U = np.zeros((h, w)); V = np.zeros((h, w)); I = np.zeros((h, w), int); q = np.random.default_rng(seed + 1).random((rows, cols, 4))
    for j in range(rows):
        for i in range(cols):
            p = i + (j % 2) * 0.5; cx, cy = (p + wob * r.normal()) * w / cols, (j + 0.5 + 2 * turn * p / cols + wob * r.normal()) * h / rows
            dx = (x - cx + w / 2) % w - w / 2; dy = (y - cy + h / 2) % h - h / 2; u, v = dx / (w / cols), dy / (h / rows); d = np.abs(u) + np.abs(v) * 0.5
            k = d < best; best = np.where(k, d, best); U = np.where(k, u, U); V = np.where(k, v, V); I = np.where(k, j * cols + i, I)
    return U, V, q.reshape(-1, 4)[I]


def stubs(h, w, rows, cols, seed, base, cut, dark, over=2.0, point=0.45, foot=0.62, wob=0.10, turn=1, rough=0.0, low=0.52):
    """Tocones de hojas cortadas, en espiral: cada uno sube pegado al tronco, se estrecha y acaba en un corte claro; tapa el pie del de encima y le hace sombra. `rough`: lo roto que está el corte; `low`: luz en el pie."""
    r = np.random.default_rng(seed); y, x = np.mgrid[0:h, 0:w]; W, H = w / cols, h / rows; c = np.empty((h, w, 3)); c[:] = dark; grain = noise(h, w, 60, 90, seed + 7); fib = noise(h, w, 9, 110, seed + 8); torn = rough * noise(h, w, 30, 34, seed + 9)
    Q = r.random((rows, cols, 6)); jobs = []
    for j in range(-6, rows + 6):                                                                          # las filas de los extremos se repiten: el dibujo empalma arriba y abajo
        for i in range(cols): p = i + (j % 2) * 0.5; jobs.append((j + 0.5 + 2 * turn * p / cols, p, Q[j % rows, i]))
    for cy, p, q in sorted(jobs, key=lambda a: a[0]):
        cx, cy = (p + wob * (q[0] - 0.5) * 2) * W, (cy + wob * (q[1] - 0.5) * 2) * H; dx = (x - cx + w / 2) % w - w / 2
        v = (y - (cy - H * 0.5)) / (H * over * (0.85 + 0.3 * q[5])); t = np.clip(v, 0, 1)                # 0 en el corte (arriba), 1 en el pie
        half = W * (point + (foot - point) * t ** 0.7) * (0.90 + 0.20 * q[2]); lean = (q[3] - 0.5) * W * (0.3 + rough) * (1 - t); u = (dx - lean) / half; edge = 0.12 * u * u + torn + rough * (q[3] - 0.5) * 2 * u; k = (v > edge) & (v < 1) & (np.abs(u) < 1)
        face = np.clip(1 - (v - edge) / 0.13, 0, 1); lum = (low + (1.12 - low) * (1 - t) ** 1.3) * (1 - 0.40 * np.abs(u) ** 3) * (0.86 + 0.28 * q[4]) * (1 + 0.10 * fib + 0.07 * grain)
        col = (np.asarray(base) * (1 - face[..., None]) + np.asarray(cut) * face[..., None]) * lum[..., None]; c = np.where(k[..., None], col, c)
    return c


def boots():
    c = stubs(256, 256, 8, 7, 61, lin([132, 106, 80]), lin([196, 170, 130]), lin([38, 29, 22]), over=2.4, point=0.34, wob=0.16)
    return np.clip(c, 0.003, 1)


def thatch():
    """Barba de hojas secas vista de cerca: tiras verticales, unas sobre otras."""
    h, w = 256, 128; a = noise(h, w, 2.2, 26, 71); b = noise(h, w, 5, 60, 72); c = (lin([150, 118, 82]) * (1 + 0.24 * a + 0.16 * b)[..., None]); c *= (0.62 + 0.45 * step(noise(h, w, 5, 9, 73), -0.6, 1.0))[..., None]
    return np.clip(c, 0.004, 1)


def stem():
    """Pecíolo: pardo anaranjado en la base (arriba en la imagen) y verde amarillento hacia la hoja; más claro por el centro."""
    h, w = 256, 128; t = np.linspace(0, 1, h)[:, None, None]; u = np.abs(np.linspace(-1, 1, w))[None, :, None]; k = np.clip(t * 2.6, 0, 1)
    return np.clip((lin([176, 122, 66]) * (1 - k) + lin([136, 142, 76]) * k) * (1.15 - 0.55 * u ** 2) * (1 + 0.07 * noise(h, w, 30, 14, 74)[..., None]), 0.004, 1)


def canary_bark(h=512, w=512):
    """Tronco de canaria (2,3 m de vuelta): cicatrices anchas y bajas en espiral, gastadas y agrietadas; hay zonas donde casi no se distinguen."""
    U, V, q = lattice(h, w, 34, 9, 81, 0.09, 2); n1, n2, n3 = noise(h, w, 5, 5, 82), noise(h, w, 26, 30, 83), noise(h, w, 110, 90, 84); crack = noise(h, w, 10, 60, 85)
    d = np.abs(U) * 1.75 + np.abs(V) * 0.90 + 0.09 * n2 + 0.05 * n1; face = 1 - step(d, 0.55, 0.98); worn = 0.35 + 0.65 * step(n1, -1.0, 0.9)
    lum = 0.60 + 0.44 * face * worn + 0.16 * (1 - worn); lum *= 1 + 0.12 * np.clip(-V * 1.4, -1, 1) * face - 0.20 * step(crack, 1.0, 1.9); lum *= 1 + 0.07 * n2 + 0.08 * n3 + 0.14 * (q[..., 0] - 0.5) + 0.05 * n1
    c = lin([140, 122, 102]) * (1 - q[..., 1:2] * 0.35) + lin([124, 112, 100]) * q[..., 1:2] * 0.35; return np.clip(c * lum[..., None], 0.004, 1)


def date_bark(h=512, w=256):
    """Tronco de datilera (1,25 m de vuelta): tocones cortos y apretados, pardo grisáceos."""
    return np.clip(stubs(h, w, 24, 7, 91, lin([146, 127, 107]), lin([176, 158, 136]), lin([34, 27, 21]), over=2.1, point=0.33, foot=0.54, wob=0.24, rough=0.13, low=0.24), 0.004, 1)


def fan_bark(h=512, w=256):
    """Tronco de washingtonia (1,25 m de vuelta): bases de hoja abiertas en dos que se cruzan como un cesto, sobre un fondo de anillos y grietas."""
    n1, n2, n3 = noise(h, w, 6, 5, 101), noise(h, w, 60, 7, 102), noise(h, w, 110, 90, 103); crack = noise(h, w, 9, 46, 104); c = lin([112, 92, 72]) * (1 + 0.16 * n2 + 0.10 * n3 - 0.32 * step(crack, 0.8, 1.8) + 0.06 * n1)[..., None]
    r = np.random.default_rng(105); y, x = np.mgrid[0:h, 0:w]; rows, cols = 15, 5; W, H = w / cols, h / rows; jobs = []
    for j in range(rows):
        for i in range(cols):
            for sg in (1, -1): jobs.append((r.random(), i, j, sg, r.random(6)))
    for _, i, j, sg, q in sorted(jobs, key=lambda a: a[0]):
        cx, cy = (i + (j % 2) * 0.5 + 0.16 * (q[0] - 0.5)) * W, (j + 0.5 + 0.25 * (q[1] - 0.5)) * H; dx = (x - cx + w / 2) % w - w / 2; dy = (y - cy + h / 2) % h - h / 2
        t = dy / (H * (1.3 + 0.9 * q[2])); m = sg * W * (0.10 + (0.34 + 0.24 * q[3]) * np.clip(t, 0, 1) ** 0.85); hw = W * (0.19 - 0.075 * np.clip(t, 0, 1)) * (0.75 + 0.45 * q[3]); u = (dx - m) / hw; k = (t > 0.04 * u * u) & (t < 1) & (np.abs(u) < 1)
        lum = (1.10 - 0.55 * np.clip(t, 0, 1)) * (1 - 0.40 * u * u) * (0.80 + 0.40 * q[4]) * (1 + 0.10 * n3); sh = (np.abs(u - 0.7 * sg) < 1.25) & (t > 0) & (t < 1.03) & ~k; c = np.where(sh[..., None], c * 0.72, c)
        c = np.where(k[..., None], (lin([156, 128, 98]) * (1 - q[5]) + lin([126, 110, 94]) * q[5]) * lum[..., None], c)
    return np.clip(c, 0.004, 1)


# ---------- atlas ----------
def cell(name):
    G, A, rib = lin([104, 122, 82]), lin([150, 162, 118]), lin([176, 168, 104])
    if name in ('boots', 'thatch', 'stem'): c = globals()[name](); return c, np.ones(c.shape[:2])
    return {
        'date': lambda: pinnate(1, 4.1, 0.78, 1024, 256, 118, 0.47, 0.024, (1.02, 0.42), G, A, rib, bare=0.13, ranks=3, clump=0.55, jitter=0.11, dry=0.07).finish(),
        'canary': lambda: pinnate(2, 4.6, 0.96, 1024, 256, 150, 0.56, 0.025, (1.10, 0.46), lin([84, 112, 50]), lin([112, 136, 66]), lin([186, 172, 92]), bare=0.07, ranks=2, jitter=0.06, dry=0.04, curl=0.09, thick=0.062).finish(),
        'fan': lambda: fan(3, False), 'fanold': lambda: fan(4, True), 'fandead': lambda: fandead(5), 'fruit': lambda: fruit(6),
        'dead': lambda: pinnate(7, 4.0, 0.80, 512, 128, 64, 0.44, 0.026, (0.72, 0.26), lin([164, 136, 98]), lin([136, 108, 76]), lin([168, 138, 96]), bare=0.13, ranks=2, jitter=0.24, dry=0.0, brown=lin([150, 122, 86]), curl=0.16).finish(),
        'spear': lambda: pinnate(8, 3.2, 0.50, 512, 128, 70, 0.52, 0.024, (0.40, 0.16), lin([146, 160, 92]), lin([172, 178, 112]), lin([190, 186, 116]), bare=0.05, ranks=2, jitter=0.07, dry=0.03).finish(),
    }[name]()


def barks(k):
    return (canary_bark, date_bark, fan_bark)[k]()


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    with ProcessPoolExecutor(12) as ex: wood = ex.map(barks, range(3)); cells = dict(zip(CELLS, ex.map(cell, CELLS))); wood = list(wood)
    sheet = np.zeros((SIDE, SIDE + SIDE // 2, 4)); lv = {}
    for name, (rgb, al) in cells.items():
        t = (al > 0.5).mean(); chain = [(rgb, al)]
        while min(chain[-1][0].shape[:2]) > 2 and len(chain) < LEVELS: chain.append(halve(*chain[-1]))
        solid = name in SOLID; lv[name] = [(spread_any(c, a), a if i == 0 else np.ones_like(a) if solid else keep(a, t, 0.30, 200 + i)) for i, (c, a) in enumerate(chain)]
        print(f'{name:8s} hojas {t:.0%} color {np.round(srgb((rgb * al[..., None]).sum((0, 1)) / al.sum()) * 255).astype(int)}')
    x = y = 0
    for i in range(LEVELS):
        for name, (cx, cy, w, h) in CELLS.items():
            c, a = lv[name][i]; X, Y = x + (cx >> i), y + (cy >> i); sheet[Y:Y + (h >> i), X:X + (w >> i), :3] = srgb(c); sheet[Y:Y + (h >> i), X:X + (w >> i), 3] = a
        if i == 0: x, y = SIDE, 0
        else: y += SIDE >> i
    im = Image.fromarray(np.round(sheet * 255).astype(np.uint8)); im.save(OUT / 'palms.webp', quality=82, alpha_quality=90, method=6, exact=True)
    bk = np.concatenate(wood, 1); Image.fromarray(np.round(srgb(bk) * 255).astype(np.uint8)).save(OUT / 'palmbark.webp', quality=80, method=6)
    for f in ('palms.webp', 'palmbark.webp'): print(f, Image.open(OUT / f).size, (OUT / f).stat().st_size // 1024, 'KB')


def spread_any(rgb, al):
    """`spread` de make_leaf_textures para casillas que no son cuadradas."""
    lv = [(rgb, al)]
    while min(lv[-1][0].shape[:2]) > 1: lv.append(halve(*lv[-1]))
    c, a = lv[-1]; fill = np.broadcast_to((c * a[..., None]).sum((0, 1)) / max(a.sum(), 1e-6), c.shape) * (1 - np.clip(a * 4, 0, 1))[..., None] + c * np.clip(a * 4, 0, 1)[..., None]
    for c, a in reversed(lv[:-1]):
        up = fill.repeat(2, 0).repeat(2, 1); k = np.clip(a * 4, 0, 1)[..., None]; fill = c * k + up * (1 - k)
    return fill


if __name__ == '__main__':
    main()
