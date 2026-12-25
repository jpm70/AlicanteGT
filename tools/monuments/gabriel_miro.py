"""Busto de Gabriel Miró, en su plaza (José Samper Ruiz, 1935): mármol crema sobre un pilar con placa de bronce.
La figura se modela en centímetros a tamaño natural, con el origen a la altura de la barbilla y entre las orejas (+z = cara, +x = su izquierda), y se amplía ×1,43 (la cabeza real es mayor que el natural)."""
import numpy as np
from sculpt import F, ell, cap, chain, box, smin, smax, cut, turn, step, noise, fbm, normals, shade

HAIRLINE = ([8.0, 9.8, 11.4, 14.4, 16.6, 18.2, 19.3, 20.2, 21.4, 25.4], [0.4, 1.2, 1.7, 2.2, 3.3, 5.2, 7.1, 8.4, 10.4, 15.0])
FOOT, SCALE = -22.7, 0.0143                                                                        # dónde se corta el busto por abajo (cm del modelo) y a cuántos metros equivale cada cm


def fold(x):
    """Las dos mitades de la cara a la vez, sin arista en el centro."""
    return np.sqrt(x * x + 0.05)


def head(p):
    x, y, z = p; a = fold(x); q = (a, y, z)
    d = ell(q, (0, 15.2, -0.4), (7.3, 8.4, 9.5))                                                 # cráneo
    d = smin(d, ell(q, (0, 15.9, 2.3), (6.6, 6.4, 7.35)), 2.0)                                    # frente
    d = smin(d, ell(q, (0, 9.2, 3.0), (6.2, 8.0, 6.3)), 2.5)                                      # cara
    d = smin(d, cap(q, (4.75, 6.4, 0.9), (1.4, 1.9, 6.8), 1.65, 1.75), 2.8)                       # mandíbula
    d = smin(d, ell(q, (0, 3.6, 3.2), (4.9, 2.8, 5.0)), 2.2)
    d = smin(d, ell(q, (0, 2.05, 7.1), (2.7, 2.05, 2.2)), 2.0)                                    # barbilla
    d = smin(d, ell(q, (4.4, 10.0, 5.2), (2.1, 2.0, 2.1)), 2.4)                                   # pómulos
    d = smin(d, ell(q, (0, 5.9, 6.4), (3.5, 3.4, 3.30)), 2.2)                                     # alrededor de la boca
    # cejas y cuencas
    d = smin(d, chain(q, [(1.1, 13.9, 8.95, 0.40), (2.7, 14.65, 8.60, 0.44), (4.8, 14.1, 7.0, 0.35)]), 1.5)
    d = cut(d, ell(q, (3.15, 12.45, 10.35), (1.8, 1.45, 1.95)), 1.2)
    d = cut(d, ell(q, (1.75, 12.6, 9.95), (0.55, 1.0, 1.1)), 0.9)                                 # lagrimal, junto a la nariz
    # nariz: recta y fina
    n = chain(q, [(0, 14.0, 8.75, 0.70), (0, 12.4, 9.35, 0.48), (0, 9.9, 10.60, 0.52), (0, 9.05, 10.85, 0.66)])
    n = smin(n, ell(q, (0, 10.2, 9.3), (1.25, 2.7, 1.40)), 0.9)
    n = smin(n, ell(q, (0.98, 8.62, 9.75), (0.68, 0.66, 1.05)), 0.7)
    n = smax(n, 8.12 + 0.16 * (z - 9.6) - y, 0.35)                                                # por debajo, plana
    d = smin(d, n, 0.6)
    d = cut(d, ell(q, (0.62, 8.05, 10.05), (0.26, 0.22, 0.48)), 0.22)
    # ojos: globo, párpados y el iris grabado
    c = (3.13, 12.30, 7.25); eye = ell(q, c, (1.32, 1.32, 1.32))
    up = 12.80 - 0.36 * ((a - 3.05) / 1.40) ** 2 - 0.05 * (a - 3.15); low = 11.74 + 0.26 * ((a - 3.2) / 1.40) ** 2 - 0.05 * (a - 3.15)
    d = smin(d, smax(ell(q, c, (1.62, 1.52, 1.50)), up - y, 0.12), 0.30)
    d = smin(d, smax(ell(q, c, (1.6, 1.5, 1.44)), y - low, 0.12), 0.45)
    r = np.sqrt((a - 3.10) ** 2 + (y - 12.32) ** 2)
    eye = np.maximum(eye, 0.045 - np.sqrt((r - 0.50) ** 2 + (z - 8.52) ** 2 * 0.25))
    eye = smax(eye, 0.12 - np.sqrt((a - 3.10) ** 2 + (y - 12.34) ** 2 + (z - 8.60) ** 2 * 0.6), 0.05)
    d = np.minimum(d, eye)
    # boca
    d = smin(d, chain(q, [(0, 5.84, 9.88, 0.24), (0.62, 6.00, 9.84, 0.30), (1.5, 5.72, 9.42, 0.24), (2.25, 5.44, 8.86, 0.10)]), 0.42)
    d = smin(d, chain(q, [(0, 4.82, 9.70, 0.42), (0.9, 4.86, 9.55, 0.38), (2.05, 5.26, 8.90, 0.12)]), 0.50)
    d = cut(d, chain(q, [(0, 5.36, 10.22, 0.09), (0.62, 5.47, 10.16, 0.09), (1.5, 5.38, 9.76, 0.09), (2.45, 5.24, 8.98, 0.08)]), 0.16)
    d = cut(d, cap(q, (0, 6.5, 10.22), (0, 7.6, 10.12), 0.16, 0.12), 0.5)
    return cut(d, ell(q, (0, 3.80, 10.2), (1.8, 0.45, 0.80)), 1.2)


def ear(p):
    a = np.abs(p[0]); u, v, w = turn((p[2], p[1], a), (-0.9, 11.2, 7.45), ay=0.28, az=-0.10)     # u: hacia la cara, v: arriba, w: hacia fuera
    e = np.sqrt((u / 1.42) ** 2 + ((v - 0.1) / 2.75) ** 2)
    d = smax(ell((u, v, w), (0, 0, 0), (1.85, 3.2, 0.62)), -w - 0.5, 0.2)
    d = smin(d, np.sqrt(((e - 1) * 1.75) ** 2 + (w - 0.42) ** 2) - 0.34, 0.3)
    d = cut(d, ell((u, v, w), (0.15, -0.35, 0.78), (0.85, 1.25, 0.70)), 0.3)
    d = cut(d, ell((u, v, w), (-0.1, 1.45, 0.75), (0.75, 0.85, 0.40)), 0.3)
    return smin(d, ell((u, v, w), (0.35, -2.65, 0.1), (0.8, 0.9, 0.45)), 0.4)


def hair(p):
    x, y, z = p; a = np.abs(x)
    ang = np.arctan2(x + 0.3, y - 12.5)                                                           # mechones anchos peinados hacia atrás: cada uno sigue su ángulo
    wob = ang + 0.05 * np.sin(z * 0.5 + 3 * np.sin(ang * 2)) * step(4, -4, z) + 0.05 * np.sin(ang * 5)
    lock = np.abs(np.sin(wob * 9.5 + 0.25)) ** 0.6; fine = np.sin(wob * 43 + 1.6 * np.sin(z * 0.45 + ang * 4)) * step(0.35, 0.7, noise(ang * 5, z * 0.35, 0 * z, 3))
    crest = step(0.5, 7.0, z) * step(1.15, 0.50, np.abs(ang))                                       # los de encima de la frente, bien marcados; a los lados, casi lisos
    slim = 1 + 0.020 * np.maximum(y - 16.5, 0)                                                     # la coronilla, más estrecha
    d = smax(ell((x * slim, y, z), (0, 16.1, -1.0), (9.05, 8.75, 10.3)), a - 9.0, 1.0) + (0.03 + 0.42 * crest) * (1 - lock) - 0.10 + 0.018 * fine
    d = smax(d, (z - np.interp(y, *HAIRLINE).astype(F) - 0.45 * lock * step(17, 20, y)) * 0.72, 2.6 - 1.5 * step(17, 20, y))      # por delante acaba en la línea del pelo, a ondas
    d = smax(d, (10.4 - 4.8 * step(-1.0, -4.5, z) - y) * 0.9, 1.0)
    curl = chain(p, [(-0.3, 24.7, 3.2, 0.10), (-0.55, 23.0, 6.6, 0.13), (-0.15, 21.3, 8.5, 0.13), (0.9, 20.7, 9.0, 0.11), (1.7, 21.2, 8.7, 0.08)])
    return cut(d, curl, 0.35)


def body(p):
    x, y, z = p; a = fold(x); q = (a, y, z)
    d = cap(q, (0, 5.0, -1.6), (0, -9.0, -2.4), 5.6, 5.9)                                          # cuello
    d = smin(d, cap(q, (0, 2.0, 2.6), (0, -7.0, 1.8), 2.6, 3.0), 3.0)
    d = smin(d, cap(q, (5.2, 6.5, -2.4), (1.9, -7.8, 2.8), 0.7, 0.7), 2.6)
    t = smin(cap(q, (0, -10.6, -2.6), (16, -12.9, -2.8), 3.6, 4.1), ell(q, (0, -21.0, -1.2), (22, 12.5, 9.4)), 4.5)
    d = smin(d, t, 4.6)
    return cut(d, ell(q, (0, -8.2, 6.6), (0.6, 0.8, 0.6)), 2.6)


def bust(p):
    x, y, z = p; a = np.abs(x)
    b = smax(body(p), (a - (12.9 + 1.8 * step(-9.5, -20.0, y))) * 0.98, 0.35)                       # los hombros, cortados a plomo y algo más anchos abajo
    b = smax(b, -11.0 - z, 2.5)
    d = smin(b, head(p), 2.0)
    d = smin(d, ear(p), 0.5)
    d = smin(d, hair(p), 0.9 - 0.55 * step(16, 20, y))
    d = cut(d, np.sqrt((a - 5.1) ** 2 + (y - 19.1) ** 2 + (z - 7.0) ** 2) - 0.45, 0.6)               # taladros en las entradas
    return np.maximum(d, FOOT - y)


# ---------- el conjunto, en metros: base gris, zócalo, cuello, pilar que se ensancha hacia arriba, placa y busto ----------
BASE, PLINTH, NECK, TOP = 0.10, 0.40, 0.52, 1.50
PLATE = (-0.226, 1.067, 0.226, 1.450)                                                             # placa: izquierda, abajo, derecha y arriba, en el frente del pilar


def wide(y):
    """Medio ancho y medio fondo del pilar a esa altura."""
    t = (y - NECK) / (TOP - NECK)
    return 0.220 + 0.010 * t, 0.200 + 0.010 * t


def scene(p):
    """Todo el monumento y el suelo, para la sombra que se hacen unas partes a otras."""
    x, y, z = p; w, d = wide(y)
    s = bust((x / SCALE, (y - TOP) / SCALE + FOOT, z / SCALE)) * SCALE
    s = np.minimum(s, box((x * 0.23 / w, y, z * 0.21 / d), (0, (NECK + TOP) / 2, 0), (0.23, (TOP - NECK) / 2, 0.21)))
    s = np.minimum(s, box(p, (0, 0.44, 0), (0.200, 0.09, 0.185)))
    return np.minimum(np.minimum(s, box(p, (0, 0.10, 0), (0.305, 0.30, 0.305))), y)


def lin(c): return (np.asarray(c, F) / 255) ** 2.2


def out(c): return np.clip(c, 0, 1) ** (1 / 2.2) * 255


def mix(a, b, t): return a + (b - a) * np.asarray(t, F)[..., None]


def cracks(x, y, z, size, width, seed):
    """Red de grietas finas: 1 en la grieta. `size`, separación entre grietas (m)."""
    n = np.abs(fbm(x / size, y / size, z / size, 3, seed) - 0.5)
    return step(width, 0, n) * step(0.45, 0.62, noise(x / size / 3, y / size / 3, z / size / 3, seed + 9))


STAINS = [(0.558, 0.310, 0.036, 0.080), (0.449, 0.300, 0.022, 0.030), (0.384, 0.188, 0.025, 0.028), (0.415, 0.419, 0.018, 0.018), (0.761, 0.453, 0.017, 0.065), (0.935, 0.470, 0.020, 0.036), (0.537, 0.744, 0.044, 0.078),
          (0.751, 0.692, 0.020, 0.028), (0.700, 0.863, 0.050, 0.030), (0.527, 0.889, 0.030, 0.026), (0.225, 0.880, 0.045, 0.045), (0.160, 0.300, 0.030, 0.030)]      # manchas ocres del pilar: sitio y tamaño, en partes del trozo liso


def marble(p, n, part):
    """Color del mármol en cada punto: vetas, manchas de óxido, grietas, polvo encima, líquenes al pie y suciedad en los huecos."""
    x, y, z = p[:, 0], p[:, 1], p[:, 2]; P = (x, y, z); q = (n[:, 0], n[:, 1], n[:, 2])
    ao = shade(scene, P, q, 0.40); fine = shade(scene, P, q, 0.045)
    cloud = fbm(x * 9, y * 9, z * 9, 4, 1); veil = fbm(x * 30, y * 30, z * 30, 3, 5); grain = noise(x * 420, y * 420, z * 420, 8)
    c = mix(lin((224, 215, 201)), lin((203, 191, 176)), step(0.35, 0.70, cloud))
    c = mix(c, lin((233, 226, 214)), step(0.55, 0.75, veil) * 0.55)
    ochre, dark = lin((192, 158, 112)), lin((92, 80, 70))
    if part == 'bust':
        c = mix(c, lin((224, 206, 194)), 0.62 + 0.4 * (cloud - 0.5))                                 # el busto es de otra piedra, más rosada
        speck = step(0.80, 0.92, noise(x * 330, y * 270, z * 330, 12)) * step(0.46, 0.72, fbm(x * 16, y * 16, z * 16, 3, 4))
        c = mix(c, dark, speck * 0.55)
        drip = np.exp(-(x / 0.004) ** 2) * step(1.755, 1.80, y) * step(1.845, 1.82, y) * step(0.02, 0.05, z)      # el reguero oscuro bajo la barbilla
        c = mix(c, dark, drip * (0.4 + 0.6 * noise(x * 90, y * 60, z * 0, 2)) * 0.65)
        c = mix(c, dark, step(1.510, 1.500, y) * (0.10 + 0.6 * veil))                                  # la junta con el pilar
        c = mix(c, lin((182, 169, 156)), step(0.45, 0.95, n[:, 1]) * 0.45)                           # polvo y lluvia en lo que mira arriba
    elif part == 'pillar':
        net = cracks(x, y, z, 0.055, 0.012, 21)
        c = mix(c, lin((150, 132, 110)), net * 0.55)
        front = n[:, 2] > 0.6; fx, fy = x / 0.45 + 0.5, (PLATE[1] - y) / (PLATE[1] - NECK); s = np.zeros_like(x)
        wx, wy = x + 0.02 * (noise(x * 40, y * 40, z, 31) - 0.5), y + 0.03 * (noise(x * 40, y * 40, z, 32) - 0.5)
        for sx, sy, w, h in STAINS:
            X, Y = (sx - 0.5) * 0.45, PLATE[1] - sy * (PLATE[1] - NECK); s = np.maximum(s, np.exp(-(((wx - X) / w * 2) ** 2 + ((wy - Y) / h * 2) ** 2) ** 1.6))
        s = np.where(front, s, step(0.62, 0.78, fbm(x * 12, y * 7, z * 12, 3, 41)))
        c = mix(c, ochre, s * 0.62)
        chip = step(0.55, 0.75, noise(x * 60, y * 60, z * 60, 17)) * step(0.62, NECK, y) * step(0.05, 0.22, x)     # la esquina de abajo, desconchada
        c = mix(c, lin((176, 160, 140)), chip * 0.8); c = mix(c, dark, cracks(x, y, z, 0.035, 0.018, 23) * step(0.70, 0.56, y) * step(0.0, 0.15, x) * 0.8)
        run = noise(x * 45, y * 2.5, z * 45, 51) * step(0.35, 0.75, noise(x * 9, y * 0.8, z * 9, 52))
        c = mix(c, lin((150, 140, 130)), step(0.45, 0.9, run) * np.where(front & (y > PLATE[1] - 0.0), 0.1, 0.45) * step(NECK, TOP, y))      # chorretones
    elif part == 'neck':
        c = mix(c, ochre, step(0.47, PLINTH, y) * (0.45 + 0.5 * veil))
        c = mix(c, dark, step(0.013, 0, np.abs(fbm(x * 14, y * 60, z * 14, 3, 61) - 0.5)) * 0.45)
    else:
        net = cracks(x, y, z, 0.045, 0.020, 71)
        c = mix(c, lin((182, 156, 124)), step(0.42, 0.72, fbm(x * 8, y * 5, z * 8, 3, 72)) * 0.75)
        c = mix(c, dark, net * 0.60)
        run = noise(x * 40, y * 3, z * 40, 73) * step(0.4, 0.7, noise(x * 8, 0 * y, z * 8, 74)); c = mix(c, ochre * 0.7, step(0.5, 0.9, run) * 0.6)
        lich = step(0.50, 0.62, fbm(x * 48, y * 40, z * 48, 3, 75) + 0.34 * step(0.19, 0.105, y) - 0.20) * step(0.22, 0.13, y); c = mix(c, lin((78, 69, 66)), lich * 0.85)
        c = mix(c, lin((138, 127, 119)) * (0.85 + 0.35 * cloud)[:, None], step(0.80, 0.97, n[:, 1]))        # encima, gris de polvo y lluvia
        base = step(BASE + 0.002, BASE - 0.002, y + 0.004 * (noise(x * 30, 0 * y, z * 30, 77) - 0.5)); c = mix(c, lin((124, 117, 116)) * (0.80 + 0.4 * cloud)[:, None], base)      # la hilada de abajo es otra piedra
        c = mix(c, lin((136, 110, 87)), step(0.05, -0.03, y) * 0.65)                                    # y al pie, salpicada de tierra
    dirt = step(0.80, 0.30, fine); c = mix(c, dark, dirt * (0.30 if part == 'bust' else 0.35))
    if part == 'bust':                                                                               # el relieve que se pierde al aligerar la malla (labios, párpados, pelo), pintado como lo vería la luz del cielo
        light = lambda N: 0.62 + 0.30 * N[1] + 0.34 * np.maximum(0, 0.45 * N[1] + 0.89 * N[2]); N = normals(bust, (x / SCALE, (y - TOP) / SCALE + FOOT, z / SCALE), 0.10)
        c = c * np.clip(light(N) / light(q), 0.55, 1.5)[:, None]; ao = 0.35 + 0.65 * ao
    return out(c * (0.97 + 0.06 * grain)[:, None] * (0.40 + 0.60 * ao)[:, None] * (0.80 + 0.20 * fine)[:, None])


SLIM = 0.80                                                                                       # las letras de la placa son más estrechas que las de la Garamond


def lettering(px=4000):
    """Las letras de la placa como máscara (px píxeles por metro). Sitio y tamaño, medidos en la foto."""
    from PIL import Image, ImageDraw, ImageFont
    W, H = PLATE[2] - PLATE[0], PLATE[3] - PLATE[1]; im = Image.new('L', (int(W * px), int(H * px))); d = ImageDraw.Draw(im)
    for name in ('GARA.TTF', 'times.ttf', 'DejaVuSerif.ttf'):
        try: ImageFont.truetype(name, 20); break
        except OSError: pass
    for text, x0, x1, y0, y1 in (('GABRIEL', 0.054, 0.809, 0.177, 0.323), ('MIRÓ', 0.501, 0.940, 0.400, 0.550), ('1879 - 1930', 0.252, 0.755, 0.751, 0.833)):
        h, size = (y1 - y0) * H * px, 100; f = ImageFont.truetype(name, 1000); b = f.getbbox('H' if text[0] != '1' else '1'); size = 1000 * h / (b[3] - b[1])
        f = ImageFont.truetype(name, int(size)); base = y1 * H * px; w = [f.getlength(c) * SLIM for c in text]; free = ((x1 - x0) * W * px - sum(w)) / (len(text) - 1); X = x0 * W * px      # el espacio entre letras, a repartir
        for c, wc in zip(text, w):
            g = Image.new('L', (int(f.getlength(c) * 1.3), im.height)); ImageDraw.Draw(g).text((f.getlength(c) * 0.15, base), c, font=f, fill=255, anchor='ls')
            g = g.resize((int(g.width * SLIM), im.height), Image.LANCZOS); im.paste(255, (int(X - wc * 0.15), 0), g); X += wc + free
    return np.asarray(im, F) / 255, px


def plaque():
    from PIL import Image, ImageFilter
    M, px = lettering(); soft = np.asarray(Image.fromarray((M * 255).astype(np.uint8)).filter(ImageFilter.BoxBlur(px / 1050 / 2)), F) / 255
    H, W = M.shape
    def at(img, x, y): return img[np.clip(((PLATE[3] - y) * px).astype(int), 0, H - 1), np.clip(((x - PLATE[0]) * px).astype(int), 0, W - 1)]
    def paint(p, n):
        x, y, z = p[:, 0], p[:, 1], p[:, 2]; w, h = PLATE[2] - PLATE[0], PLATE[3] - PLATE[1]; u, v = (x - PLATE[0]) / w, (PLATE[3] - y) / h
        c = mix(lin((84, 68, 64)), lin((97, 76, 66)), step(0.35, 0.70, fbm(x * 9, y * 9, z * 0, 3, 81))) * (0.90 + 0.20 * fbm(x * 60, y * 60, z * 0, 2, 82))[:, None]
        edge = step(0.012, 0.0, np.minimum(np.minimum(x - PLATE[0], PLATE[2] - x), np.minimum(y - PLATE[1], PLATE[3] - y))); c = mix(c, lin((58, 48, 46)), edge * 0.6)
        front = n[:, 2] > 0.6; t = at(soft, x, y) * front; shadow = np.clip(at(soft, x, y) - at(soft, x - 0.0011, y + 0.0016), 0, 1) * front      # calada: el canto de arriba hace sombra
        c = mix(c, lin((198, 180, 162)) * (0.85 + 0.3 * noise(x * 150, y * 150, z * 0, 83))[:, None], t); c = mix(c, lin((52, 42, 40)), shadow * 0.85)
        for bx, by, r in ((0.106, 0.064, 0.0072), (0.862, 0.040, 0.0072), (0.138, 0.923, 0.0072), (0.877, 0.928, 0.0072), (0.036, 0.070, 0.002), (0.942, 0.034, 0.002), (0.070, 0.925, 0.002), (0.955, 0.935, 0.002)):
            d = np.hypot((u - bx) * w, (v - by) * h); c = mix(c, lin((44, 36, 36)), step(r * 1.45, r, d) * 0.7); c = mix(c, lin((128, 118, 118)) * (1 + 0.35 * np.clip((by - v) * h / r, -1, 1))[:, None], step(r, r * 0.85, d))
        return out(c)
    return paint


def sides(density):
    """Reparto de una caja: frente, detrás, los dos costados (la misma lámina) y encima."""
    def key(C, G): a = np.abs(G); return np.where(G[:, 1] > 0.8, 4, np.where(a[:, 2] >= a[:, 0] - 1e-3, np.where(G[:, 2] > 0, 0, 1), np.where(G[:, 0] > 0, 2, 3)))
    def project(c, P, C): return np.stack([P[:, 0], P[:, 2]], 1) if c == 4 else np.stack([P[:, 0] if c == 0 else -P[:, 0] if c == 1 else P[:, 2], -P[:, 1]], 1)
    return key, project, density


def build(path, cell=0.15, tris=6500):
    from bake import Model, bevel_box, simplify
    from sculpt import mesh
    V, T = mesh(bust, (-16, FOOT - 0.6, -12.6), (16, 26, 12.6), cell); V, T = simplify(V, T, tris, 0.01); n = normals(bust, (V[:, 0], V[:, 1], V[:, 2]), 0.12).T
    keep = ~np.all(V[T][:, :, 1] < FOOT + 0.05, axis=1); T = T[keep]                                 # la cara de abajo no se ve
    V = V * SCALE; V[:, 1] += TOP - FOOT * SCALE; M = Model(); R = 0.145; c0 = np.array([0, TOP + (9 - FOOT) * SCALE, -0.015])
    def key(C, G):
        d = C - c0; e = np.degrees(np.arctan2(d[:, 1], np.hypot(d[:, 0], d[:, 2]))); a = np.abs(G)
        low = np.where((G[:, 1] > 0.75), 4, np.where(a[:, 2] >= a[:, 0], np.where(G[:, 2] > 0, 0, 1), np.where(G[:, 0] > 0, 2, 3)))
        inner = (G * d).sum(1) < 0                                                                   # la cara de atrás de las orejas, en lámina aparte
        return np.where(C[:, 1] < TOP + (-6.5 - FOOT) * SCALE, low, np.where(e > 66, 6, np.where(inner, 7, 5)))
    def project(c, P, C):
        if c in (5, 7):                                                                                   # la cabeza, desenrollada alrededor de su centro
            d, dc = P - c0, C - c0; ac = np.arctan2(dc[:, 0], dc[:, 2]); a = np.arctan2(d[:, 0], d[:, 2]); a = ac + (a - ac + np.pi) % (2 * np.pi) - np.pi
            return np.stack([a * R, -np.arctan2(d[:, 1], np.hypot(d[:, 0], d[:, 2])) * R], 1)
        return np.stack([P[:, 0], P[:, 2]], 1) if c in (4, 6) else np.stack([P[:, 0] if c == 0 else -P[:, 0] if c == 1 else P[:, 2] * (1 if c == 2 else -1), -P[:, 1]], 1)
    M.split('bust', V, n, T, key, project, {0: 560, 1: 380, 2: 420, 3: 420, 4: 480, 5: 640, 6: 520, 7: 200}, lambda p, n: marble(p, n, 'bust'), center=c0)
    def part(name, lo, hi, b, density, paint, top=None, shape=None):
        for i, (f, P, N, t, _) in enumerate(bevel_box(lo, hi, b, top)):
            P = shape(P) if shape else P
            part.P.append(P); part.N.append(N); part.T.append(t + part.k); part.k += len(P)
        M.split(name, np.concatenate(part.P), np.concatenate(part.N), np.concatenate(part.T), *sides(density), paint); part.P, part.N, part.T, part.k = [], [], [], 0
        have = {c['name'] for c in M.charts}
        for c in M.charts:
            if c['name'] == name + '3' and name + '2' in have: c['share'] = name + '2'
    part.P, part.N, part.T, part.k = [], [], [], 0
    def taper(P): w, d = wide(P[:, 1]); return np.stack([P[:, 0] * w / 0.23, P[:, 1], P[:, 2] * d / 0.21], 1)
    part('plinth', (-0.305, -0.20, -0.305), (0.305, PLINTH, 0.305), 0.010, {0: 430, 1: 330, 2: 330, 4: 330, 3: 330}, lambda p, n: marble(p, n, 'plinth'), top=0.026)
    part('neck', (-0.200, PLINTH - 0.01, -0.185), (0.200, NECK + 0.01, 0.185), 0.004, {0: 420, 1: 300, 2: 300, 4: 60, 3: 300}, lambda p, n: marble(p, n, 'neck'))
    part('pillar', (-0.23, NECK, -0.21), (0.23, TOP, 0.21), 0.006, {0: 460, 1: 330, 2: 330, 4: 330, 3: 330}, lambda p, n: marble(p, n, 'pillar'), shape=taper)
    z = wide((PLATE[1] + PLATE[3]) / 2)[1]; tilt = lambda P: np.stack([P[:, 0], P[:, 1], P[:, 2] + wide(P[:, 1])[1] - 0.21], 1)
    part('plate', (PLATE[0], PLATE[1], 0.20), (PLATE[2], PLATE[3], 0.2145), 0.0012, {0: 1050, 1: 40, 2: 200, 4: 200, 3: 200}, plaque(), shape=tilt)
    M.charts = [c for c in M.charts if c['name'] not in ('plate1', 'neck4')]
    M.pack(1024, 1024); img = M.bake(); M.write(path, img); return img


if __name__ == '__main__':
    import os, sys, time
    from PIL import Image
    from sculpt import preview
    t0 = time.time()
    if len(sys.argv) < 2:                                                                          # sin nada: genera el fichero del juego
        from bake import ROOT
        build(os.path.join(ROOT, 'public/world/monuments/gabriel_miro.glb')); print(round(time.time() - t0, 1), 's'); raise SystemExit
    if sys.argv[1].endswith('.glb'): build(sys.argv[1]).save(sys.argv[1][:-4] + '.png'); print(round(time.time() - t0, 1), 's'); raise SystemExit
    # con una imagen: vista previa. python gabriel_miro.py salida.jpg [foto,cara,lado,tres,todo]
    w, h = 420, 560
    views = {'foto': ((22, -20, 136), (0.3, 11.6, 0), 13.6), 'cara': ((0, 12, 130), (0, 11, 0), 14), 'lado': ((120, 14, 40), (0, 4, -1), 24), 'tres': ((-75, 12, 105), (0, 11, 0), 14), 'todo': ((40, -10, 150), (0, 1, 0), 21)}
    pick = sys.argv[2].split(',') if len(sys.argv) > 2 else list(views)
    ims = [preview(bust, *views[v], w, h, 260, sun=(-0.42, 0.45, 0.85)) for v in pick]
    Image.fromarray(np.concatenate(ims, 1).clip(0, 255).astype(np.uint8)).save(sys.argv[1], quality=92); print(sys.argv[1], round(time.time() - t0, 1), 's')
