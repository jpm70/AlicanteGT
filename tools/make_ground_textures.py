"""Texturas de suelo para verlo de cerca, hechas por programa (sin fotos): dos JPG de 3 capas que se repiten cada 3 m.

  ground_a.jpg : R césped · G tierra con piedrecillas · B asfalto u hormigón
  ground_b.jpg : R roca · G grava · B hojarasca y pinocha

Cada canal es solo el tono (gris medio = 128): el color lo pone la ortofoto en src/world/ground.ts.
Uso: python tools/make_ground_textures.py [carpeta]
"""
import os
import sys

import numpy as np
from PIL import Image, ImageDraw

S = 1024                 # píxeles por lado
M = 3.0                  # metros por lado
PX = S / M               # píxeles por metro
rng = np.random.default_rng(209)
_fy, _fx = np.fft.fftfreq(S)[:, None] ** 2, np.fft.rfftfreq(S)[None, :] ** 2


def blur(a, metres, wide=1.0):
    """Desenfoque gaussiano que da la vuelta por los bordes."""
    return np.fft.irfft2(np.fft.rfft2(a) * np.exp(-2 * np.pi ** 2 * (metres * PX) ** 2 * (_fy + _fx * wide ** 2)), s=(S, S))


def noise(metres, wide=1.0):
    """Ruido suave que se repite, con manchas de ese tamaño (`wide` veces más anchas que altas); media 0 y desviación 1."""
    a = blur(rng.standard_normal((S, S)), metres / 2.5, wide)
    return (a - a.mean()) / a.std()


def fbm(metres, octaves=5, fall=0.55, wide=1.0):
    a, w = np.zeros((S, S)), 1.0
    for _ in range(octaves):
        a += noise(metres, wide) * w
        metres /= 2.1
        w *= fall
    return a / a.std()


YY, XX = np.mgrid[0:S, 0:S]


def cells(size, jitter=1.0, warp=0.0, wide=1.0):
    """Piedras pegadas unas a otras, de ese tamaño en metros (`wide` veces más anchas que altas): (distancia al borde en metros, tono al azar de cada una)."""
    n = max(3, round(M / size * wide ** 0.5))
    nx = max(3, round(M / size / wide ** 0.5))
    px, py = (rng.random((2, n, nx)) - 0.5) * jitter + 0.5
    tone = rng.random((n, nx))
    x, y = (XX + 0.5) / S * nx, (YY + 0.5) / S * n
    if warp:
        x = x + fbm(size * 1.2, 3) * warp * nx / M
        y = y + fbm(size * 1.2, 3) * warp * n / M
    ci, cj = np.floor(x).astype(int), np.floor(y).astype(int)
    d1, d2, t = np.full((S, S), 9.0), np.full((S, S), 9.0), np.zeros((S, S))
    for dj in range(-2, 3):
        for di in range(-2, 3):
            if abs(di) == 2 and abs(dj) == 2:
                continue
            i, j = ci + di, cj + dj
            d = np.hypot(i + px[j % n, i % nx] - x, j + py[j % n, i % nx] - y)
            near = d < d1
            d2 = np.where(near, d1, np.minimum(d2, d))
            t = np.where(near, tone[j % n, i % nx], t)
            d1 = np.where(near, d, d1)
    return (d2 - d1) / 2 * M / n, t


def strokes(img, n, length, width, tone, bend=0.35, field=None):
    """Briznas: trazos curvos con la punta más clara que la base. `tone(k)`: base y punta de la brizna k (de abajo arriba)."""
    d = ImageDraw.Draw(img)
    K = img.width / S
    for k in range(n):
        x, y = rng.random(2) * S
        a = rng.random() * 2 * np.pi if field is None else field[int(y), int(x)] + rng.normal() * 0.7
        L, b = rng.uniform(*length) * PX, rng.normal() * bend
        t0, t1 = tone(k / n)
        w = max(1, round(rng.uniform(*width) * PX * K))
        pts, px, py, ang = [], x, y, a
        for s in range(5):
            pts.append((px, py))
            px += np.cos(ang) * L / 4
            py += np.sin(ang) * L / 4
            ang += b / 4
        for ox in (-S, 0, S):
            for oy in (-S, 0, S):
                if max(p[0] for p in pts) + ox < -4 or min(p[0] for p in pts) + ox > S + 4 or max(p[1] for p in pts) + oy < -4 or min(p[1] for p in pts) + oy > S + 4:
                    continue
                for s in range(4):
                    v = int(np.clip(t0 + (t1 - t0) * (s + 0.5) / 4, 0, 255))
                    d.line([((pts[s][0] + ox) * K, (pts[s][1] + oy) * K), ((pts[s + 1][0] + ox) * K, (pts[s + 1][1] + oy) * K)], fill=v, width=w if s < 3 else max(1, w - 1))


def stones(a, n, size, tone, shade=0.35):
    """Piedras sueltas sobre `a`: elipses algo irregulares, con la sombra que dejan alrededor."""
    for _ in range(n):
        cx, cy = rng.random(2) * S
        r = rng.uniform(*size) ** 1.0 / 2 * PX
        R = int(r * 1.9 + 4)
        yy, xx = np.mgrid[-R:R + 1, -R:R + 1]
        th, asp = rng.random() * np.pi, rng.uniform(0.6, 1.0)
        u, v = xx * np.cos(th) + yy * np.sin(th), (-xx * np.sin(th) + yy * np.cos(th)) / asp
        ang = np.arctan2(v, u)
        rr = np.hypot(u, v) / (r * (1 + 0.12 * np.sin(ang * 3 + rng.random() * 6) + 0.07 * np.sin(ang * 5 + rng.random() * 6)))
        ix, iy = (xx + int(cx)) % S, (yy + int(cy)) % S
        k = a[iy, ix]
        k = k * (1 - shade * np.clip(1.55 - rr, 0, 1) * (rr > 0.9))
        inside = np.clip((1.02 - rr) * r / 1.2, 0, 1)
        t = tone() * (1.06 - 0.32 * np.clip(rr, 0, 1) ** 3)
        a[iy, ix] = k * (1 - inside) + t * inside
    return a


def finish(a, contrast, flat=0.14):
    """Media 128 y ese contraste (desviación en niveles), sin manchas grandes, que se notarían al repetirse."""
    a = a - blur(a, flat) * 0.8
    a = (a - a.mean()) / a.std()
    a = np.tanh(a / 2.6) * 2.6
    return np.clip(128 + (a - a.mean()) * contrast, 0, 255)


def grass():
    k = 2
    img = Image.new("L", (S * k, S * k), 40)
    field = fbm(0.7, 2) * 1.6
    strokes(img, 9000, (0.05, 0.10), (0.0035, 0.005), lambda q: (30 + 40 * q, 70 + 50 * q + rng.normal() * 12), field=field)
    strokes(img, 17000, (0.04, 0.085), (0.003, 0.0045), lambda q: (55 + 40 * q, 105 + 70 * q + rng.normal() * 18), field=field)
    strokes(img, 1100, (0.05, 0.10), (0.003, 0.004), lambda q: (130, 215 + rng.normal() * 15), field=field)       # briznas secas
    a = np.asarray(img.resize((S, S), Image.LANCZOS), float)
    return finish(a + noise(0.25) * 9, 38)


def earth():
    a = 120 + fbm(0.5, 7, 0.62) * 13
    e, t = cells(0.011, 1.0, 0.002)                                                             # terrones
    a += (t - 0.5) * 20 - 12 * np.clip(1 - e / 0.0016, 0, 1)
    a = stones(a, 5200, (0.006, 0.014), lambda: rng.uniform(115, 185))
    a = stones(a, 700, (0.014, 0.032), lambda: rng.uniform(125, 195))
    a = stones(a, 46, (0.035, 0.065), lambda: rng.uniform(140, 190))
    img = Image.fromarray(np.clip(a, 0, 255).astype("uint8"))
    strokes(img, 420, (0.04, 0.12), (0.002, 0.003), lambda q: (150, 195 + rng.normal() * 10))         # pajas secas
    a = np.asarray(img, float) * 0.8 + a * 0.2
    return finish(a, 30, 0.07)


def paved():
    e, t = cells(0.0085, 0.95)
    a = 100 + (t - 0.5) * 60 - 34 * np.clip(1 - e / 0.0013, 0, 1)                                    # árido
    e2, t2 = cells(0.017, 1.0)
    big = (t2 > 0.72) * np.clip(e2 / 0.0016, 0, 1)
    a = a * (1 - big) + (118 + t2 * 45) * big
    a += fbm(0.4, 4) * 9
    e3, _ = cells(0.95, 1.0, 0.035)                                                               # alguna grieta fina
    a -= 42 * np.clip(1 - e3 / 0.0022, 0, 1) * (noise(0.7) > 0.25)
    return finish(a, 24)


def rock():
    """Caliza en capas: se ve en paredes, con la imagen de pie (arriba es arriba)."""
    a = 128 + fbm(0.8, 7, 0.68, 2.0) * 22
    for size, depth, wide, uneven in ((0.62, 62, 0.007, 0.35), (0.24, 40, 0.004, 0.55), (0.10, 20, 0.0025, 0.8)):
        e, t = cells(size, 1.0, size * 0.22, 2.4)
        crack = np.clip(0.5 + noise(size * 1.5) * uneven, 0, 1)                                       # unas grietas se abren y otras se pierden
        a += (t - 0.5) * depth * 0.55 - depth * crack * (np.clip(1 - e / wide, 0, 1) + 0.35 * np.clip(1 - e / (wide * 4), 0, 1))
    a -= 34 * (fbm(0.03, 2) > 2.2)                                                                   # coqueras
    return finish(a, 31, 0.3)


def gravel():
    a = np.full((S, S), 52.0)
    for size, lo, hi in ((0.017, 90, 150), (0.026, 100, 185)):
        e, t = cells(size, 1.0, size * 0.07)
        dome = np.clip(e / (size * 0.33), 0, 1)
        s = (lo + (hi - lo) * t) * (0.55 + 0.45 * np.sqrt(np.clip(dome, 0, 1)))
        keep = (rng.random(1 << 16)[(t * 65535).astype(int)] > (0.0 if size < 0.02 else 0.45)) & (e > size * 0.05)
        a = np.where(keep, s, a)
    a += fbm(0.05, 4) * 6
    return finish(a, 36)


def litter():
    k = 2
    base = 92 + fbm(0.3, 6) * 14
    img = Image.fromarray(np.clip(base, 0, 255).astype("uint8")).resize((S * k, S * k))
    strokes(img, 7000, (0.06, 0.13), (0.0017, 0.0026), lambda q: (62 + 60 * q, 100 + 70 * q + rng.normal() * 16), bend=0.25)
    strokes(img, 900, (0.012, 0.03), (0.010, 0.016), lambda q: (120 + 40 * q, 160 + rng.normal() * 25), bend=0.6)       # hojas
    return finish(np.asarray(img.resize((S, S), Image.LANCZOS), float), 33, 0.07)


if __name__ == "__main__":
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), "..", "public", "world", "ground")
    os.makedirs(out, exist_ok=True)
    for name, layers in (("ground_a", (grass, earth, paved)), ("ground_b", (rock, gravel, litter))):
        rgb = np.stack([f() for f in layers], 2).round().astype("uint8")
        p = os.path.join(out, name + ".jpg")
        Image.fromarray(rgb).save(p, quality=80, subsampling=0, optimize=True)
        print(name, os.path.getsize(p) // 1024, "KB", rgb.mean((0, 1)).round(1), rgb.std((0, 1)).round(1))
