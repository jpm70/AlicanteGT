"""Fuente de Levante, en la plaza de los Luceros (Daniel Bañuls, 1930): una columna con una mujer en cada cara, cuatro caballos sobre olas y una taza que rebosa por todo el borde.
Medidas en metros sacadas de las fotos (cámaras casadas entre sí con la simetría de las cuatro caras): y = 0 en la losa que pisan los caballos, +z = el frente, hacia una de las cuatro avenidas.
Se guarda una cuarta parte (una cara y un caballo), que el juego repite girada, y aparte las cuatro mujeres, que son distintas."""
from functools import lru_cache
import numpy as np
from sculpt import F, ell, cap, chain, box, smin, smax, cut, turn, step, noise, fbm, normals, shade
from aguadora import bend as _bend, within, buds, lin, out, mix, lit, streaks

bend = lru_cache(None)(_bend)

R2 = np.sqrt(0.5)


def tube(p, *pts, n=6, k=0.0): return chain(p, bend(*pts, n=n), k)


def curls(P):
    """Tallas finas del caballo: la greca del cuello, el óvalo de celosía del pecho, el caracol de cada rizo y los sellos de racimo."""
    x, y, z = fold(P, .5); t = (x + z) * R2; u, v = (x - z) * R2 + 2.02, y - 2.62; h = 0 * x
    for k in range(3): a, b = u + .105 * (k - 1), v + .062 * (k - 1); h = np.maximum(h, np.maximum((np.abs(a) < .054) & (np.abs(b) < .013), (np.abs(a - .046) < .013) & (np.abs(b + .030) < .042)) * 1.0)
    side = step(2.36, 2.42, t) * (x > .02) * (z < 3.36); oval = np.hypot((x - .10) / .115, (y - 2.36) / .165); net = np.maximum(step(.10, .02, np.abs(oval - .93)), (oval < .86) * (np.abs(np.sin((x + y) * 52)) * np.abs(np.sin((x - y) * 52)) < .16))
    seal = 0 * x
    for c in ((.27, 2.10, 2.62), (.26, 1.86, 2.34), (-.27, 2.08, 2.52), (-.25, 1.84, 2.18), (.24, 2.02, 2.95)): e = np.sqrt((x - c[0]) ** 2 + (y - c[1]) ** 2 + (z - c[2]) ** 2); seal = np.maximum(seal, step(.075, .060, e) * (.5 + .5 * buds(x, y, z, .030, 241)) * (e < .08))
    return .010 * h * side + .009 * net * (oval < 1.02) * (z > 3.12) * (y < 2.56) + .009 * seal


def studs(d, p, size, seed, deep, lift=0.0, gain=1.0):
    """Cubre de bolitas (uvas, rizos, escamas) una superficie de la que se sabe la distancia. Solo las calcula cerca de ella, que es lo caro."""
    p = [np.broadcast_to(v, d.shape) for v in p]; gain = np.broadcast_to(np.asarray(gain, F), d.shape); out = (d - deep * gain * .5 + lift).astype(F); k = np.abs(d) < .05 + deep
    if k.any(): out[k] = d[k] - deep * gain[k] * buds(*(v[k] for v in p), size, seed) + lift
    return out


# ---------- el caballo: x = a su izquierda, y = altura, z = distancia al eje de la columna (mira hacia fuera). Vuelve la cabeza a la izquierda y la crin le cae a la derecha ----------
def barrel(p):
    x, y, z = p; a = np.abs(x); q = (x / 0.88, y, z); s = (a, y, z)
    d = chain(q, bend((0, 2.00, 3.07, .295), (0, 1.980, 2.74, .315), (0, 2.02, 2.44, .305), (0, 2.045, 2.21, .325), n=3), 0.08) * 0.9
    d = smin(d, ell(p, (0.0, 2.21, 2.98), (0.15, 0.13, 0.22)), 0.10)
    d = smin(d, ell(s, (0.165, 1.93, 3.07), (0.115, 0.27, 0.165)), 0.07); d = smin(d, ell(s, (0.165, 1.94, 2.215), (0.135, 0.30, 0.215)), 0.07)
    return smin(d, ell(p, (0, 1.98, 3.23), (0.17, 0.20, 0.13)), 0.10)


NECK = [(.02, 2.13, 3.06, .315), (.05, 2.33, 3.085, .305), (.11, 2.53, 3.07, .285), (.18, 2.76, 2.995, .245), (.25, 2.98, 2.93, .200), (.31, 3.10, 2.85, .150)]


def neck(p):
    """Arqueado y ancho de lado: el corte es un óvalo largo de la crin a la garganta, que mira atrás y a la izquierda."""
    x, y, z = p; t = ((x + z) * R2 - 2.235) * 0.62; q = (x + t * R2, y, z + t * R2); return chain(q, bend(*NECK, n=4), 0.07) * 0.72


FORE_L = bend((.17, 1.90, 3.04, .150), (.185, 1.66, 3.02, .125), (.18, 1.50, 3.045, .097), (.175, 1.30, 3.065, .073), (.17, 1.18, 3.080, .068), (.165, 1.05, 3.082, .049), (.155, .82, 3.088, .046), (.15, .64, 3.092, .058), (.15, .53, 3.10, .062), n=3)
FORE_R = bend((-.18, 1.84, 3.14, .150), (-.20, 1.62, 3.24, .128), (-.225, 1.48, 3.33, .102), (-.25, 1.34, 3.43, .080), (-.26, 1.22, 3.49, .080), (-.255, 1.10, 3.455, .055), (-.24, .90, 3.42, .047), (-.22, .70, 3.385, .048), (-.21, .60, 3.35, .056), (-.205, .50, 3.32, .056), n=3)
HIND_L = bend((.17, 1.92, 2.20, .200), (.19, 1.70, 2.22, .180), (.20, 1.54, 2.19, .150), (.205, 1.38, 2.11, .112), (.21, 1.25, 2.05, .094), (.21, 1.14, 2.03, .090), (.21, 1.00, 2.06, .070), (.205, .80, 2.12, .055), (.20, .64, 2.20, .055), (.20, .55, 2.26, .060), (.20, .47, 2.29, .060), n=3)
HIND_R = bend((-.17, 1.92, 2.27, .200), (-.19, 1.70, 2.335, .185), (-.20, 1.54, 2.345, .150), (-.205, 1.38, 2.31, .110), (-.21, 1.25, 2.285, .096), (-.21, 1.12, 2.28, .090), (-.21, .99, 2.335, .072), (-.205, .80, 2.45, .055), (-.20, .63, 2.57, .055), (-.20, .54, 2.64, .060), (-.20, .45, 2.70, .058), n=3)


LEGS = [(FORE_L, None, (.17, 1.21, 3.07), .84), (FORE_R, None, (-.22, 1.18, 3.29), .86), (HIND_L, (.21, 1.17, 1.935), (.19, 1.24, 2.16), .98), (HIND_R, (-.21, 1.15, 2.195), (-.19, 1.23, 2.44), .99)]


def leg(p, pts, hock):
    e = chain((p[0] * 1.12, p[1], p[2]), [(a * 1.12, b, c, r - .004) for a, b, c, r in pts], 0.035) * 0.92; return smin(e, ell(p, hock, (.050, .075, .050)), 0.06) if hock else e


def legs(p):
    d = None
    for pts, hock, c, r in LEGS: e = within(p, c, r, lambda q: leg(q, pts, hock)); d = e if d is None else np.minimum(d, e)
    return d


def body(p): return smin(smin(within(p, (0, 1.99, 2.66), 0.92, barrel), within(p, (0.13, 2.55, 3.02), 0.80, neck), 0.09), within(p, (0, 1.20, 2.74), 1.22, legs), 0.055)


def head(p):
    """Vuelta tres cuartos hacia atrás: la frente mira a la izquierda y a la grupa, y el morro cuelga junto al cuello."""
    x, y, z = p; m, t = (x + z) * R2 - 2.28, (x - z) * R2; a = np.sqrt(m * m + 1e-4); q = (a, y, t)
    d = ell(q, (0, 3.035, -1.520), (.122, .125, .165)); w = chain((a * .86, y, t), [(0, 2.930, -1.520, .128), (0, 2.760, -1.545, .098), (0, 2.600, -1.580, .072), (0, 2.455, -1.590, .062)], 0.03); d = smin(d, w, 0.05)
    d = smin(d, ell(q, (.070, 2.900, -1.575), (.078, .130, .110)), 0.07); d = smin(d, chain(q, [(0, 2.98, -1.430, .070), (0, 2.78, -1.500, .058), (0, 2.58, -1.560, .048)], 0.03), 0.05); d = smin(d, ell(q, (0, 2.440, -1.590), (.066, .074, .066)), 0.05)
    d = smin(d, ell(q, (.100, 2.975, -1.440), (.036, .045, .050)), 0.03)                              # arco de la ceja
    d = cut(d, ell(turn(q, (.140, 2.890, -1.475), ax=0.35), (0, 0, 0), (.040, .070, .027)), 0.012)     # ojo rasgado, muy hundido
    d = cut(d, ell(q, (.060, 2.455, -1.538), (.022, .026, .020)), 0.012); d = cut(d, cap(q, (0, 2.400, -1.525), (.075, 2.420, -1.600), .008), 0.010)
    for s, tip, w in ((1, (.070, 3.155, -1.215), 1.0), (-1, (-.085, 3.165, -1.270), 0.85)):              # orejas, tendidas hacia delante
        e = chain((m, y * 1.0, t), bend((s * .070, 3.060, -1.600, .044), (s * .100, 3.080, -1.480, .080 * w), (s * .092, 3.105, -1.350, .066 * w), tip + (.010,), n=3)); d = smin(d, cut(e, ell((m, y, t), (s * .105, 3.150, -1.410), (.030, .030, .125)), 0.012), 0.025)
    for c, r in (((.02, 3.240, -1.640), .088), ((-.05, 3.330, -1.750), .092), ((.05, 3.215, -1.520), .070), ((-.03, 3.205, -1.440), .062), ((.02, 3.145, -1.385), .056), ((-.01, 3.065, -1.365), .046), ((.01, 2.990, -1.372), .040), ((.0, 2.920, -1.385), .032)):
        d = smin(d, ell((m, y, t), c, (r, r, r)), 0.012)                                               # flequillo de rizos que cae por la frente
    return d


# mechones: los de delante acaban en rizo junto a la cresta; los de atrás bajan en diagonal hacia la vara
LOCKS = [[(-.33, 3.20, 3.05, .085), (-.22, 3.22, 3.15, .110), (-.10, 3.17, 3.20, .130), (-.06, 3.13, 3.22, .125)],
         [(-.42, 3.14, 3.10, .075), (-.41, 3.10, 3.25, .095), (-.27, 3.02, 3.315, .110), (-.15, 2.95, 3.31, .118), (-.11, 2.93, 3.31, .110)],
         [(-.47, 3.00, 3.15, .075), (-.46, 2.94, 3.32, .100), (-.30, 2.85, 3.380, .108), (-.19, 2.78, 3.36, .112), (-.15, 2.76, 3.36, .104)],
         [(-.48, 2.85, 3.19, .075), (-.47, 2.77, 3.35, .098), (-.32, 2.67, 3.400, .102), (-.22, 2.60, 3.38, .100), (-.19, 2.58, 3.38, .092)],
         [(-.34, 3.21, 3.02, .070), (-.36, 3.235, 2.88, .090), (-.31, 3.20, 2.75, .086), (-.24, 3.13, 2.69, .060)],
         [(-.43, 3.14, 3.08, .065), (-.45, 3.09, 2.93, .092), (-.41, 2.97, 2.78, .092), (-.32, 2.86, 2.71, .065)],
         [(-.47, 3.03, 3.14, .060), (-.49, 2.94, 3.00, .092), (-.45, 2.80, 2.85, .094), (-.35, 2.68, 2.76, .068)],
         [(-.48, 2.92, 3.18, .060), (-.51, 2.81, 3.07, .086), (-.47, 2.66, 2.92, .090), (-.38, 2.56, 2.82, .060)],
         [(-.47, 2.86, 3.22, .055), (-.51, 2.72, 3.17, .068), (-.50, 2.62, 3.09, .052), (-.47, 2.585, 3.025, .046), (-.46, 2.63, 2.985, .033)]]


def mane(p):
    d = ell(p, (-.23, 2.90, 3.07), (.225, .300, .280))
    for k, L in enumerate(LOCKS): d = smin(d, chain(p, bend(*L, n=4), 0.02), 0.012)
    for c, r in (((.115, 3.190, 3.120), .150), ((.250, 3.290, 2.970), .125), ((.165, 3.030, 3.175), .056), ((.115, 2.965, 3.200), .048), ((.02, 3.00, 3.24), .050), ((-.02, 2.83, 3.30), .048), ((-.07, 2.665, 3.36), .046)):
        d = smin(d, ell(p, c, (r, r * 0.92, r)), 0.014)
    return d


ROD = (-.06, 2.60)


def rod(p):
    """La vara retorcida que sujeta el niño, rematada en un ramo de uvas y una piña."""
    x, y, z = p; dx, dz = x - ROD[0], z - ROD[1]; r = np.hypot(dx, dz); th = np.arctan2(dx, dz)
    d = np.maximum((r - .056 - .010 * np.sin(y * 2 * np.pi / .070 + th)) * 0.7, np.maximum(2.40 - y, y - 3.36))
    b = studs(ell(p, (ROD[0], 3.500, ROD[1]), (.222, .165, .222)) + 0.012 * (1 - np.abs(np.sin(th * 4))), p, .062, 201, .016, gain=step(.35, .75, np.abs(np.sin(th * 2 + .6))))
    d = smin(d, b * 0.8, 0.05); d = smin(d, studs(ell(p, (ROD[0], 3.655, ROD[1]), (.165, .055, .165)), p, .075, 202, .020), 0.02)
    h = np.clip((y - 3.66) / .36, 0, 1); k = np.floor((y - 3.66) / .042); cone = (r - (.112 * (1 - h) ** 0.75 + .010) - .012 * np.abs(np.sin(th * 4 + (k % 2) * np.pi / 2)) * (1 - ((y - 3.66) / .042 - k))) * 0.62
    return np.minimum(d, np.maximum(cone, np.maximum(3.64 - y, y - 4.03)))


def rider(p):
    """El niño sentado en la grupa: alarga un brazo a la vara y apoya el otro en las uvas."""
    x, y, z = p; d = tube(p, (-.02, 2.42, 2.27, .125), (-.03, 2.56, 2.22, .110), (-.03, 2.70, 2.13, .105), (-.03, 2.76, 2.10, .085), n=3); d = smin(d, cap(p, (.10, 2.745, 2.15, .05), (-.15, 2.725, 2.07), .055, .055), 0.05)
    d = smin(d, cap(p, (-.03, 2.78, 2.09), (-.03, 2.86, 2.08), .045), 0.03)
    d = smin(d, tube(p, (.10, 2.76, 2.17, .052), (.08, 2.84, 2.30, .047), (.02, 2.92, 2.43, .040), (-.02, 2.97, 2.54, .036), n=3), 0.03); d = smin(d, tube(p, (-.15, 2.73, 2.07, .050), (-.24, 2.56, 2.08, .046), (-.28, 2.40, 2.17, .038), (-.29, 2.26, 2.24, .036), n=3), 0.03)
    d = smin(d, tube(p, (.08, 2.42, 2.32, .092), (.22, 2.42, 2.33, .082), (.31, 2.32, 2.29, .064), (.335, 2.18, 2.27, .048), (.335, 2.09, 2.29, .036), (.335, 2.06, 2.35, .030), n=3), 0.04)
    d = smin(d, tube(p, (.00, 2.44, 2.36, .085), (.06, 2.50, 2.47, .072), (.10, 2.44, 2.52, .060), (.12, 2.34, 2.49, .044), (.13, 2.29, 2.53, .034), (.13, 2.275, 2.59, .028), n=3), 0.04)
    h = turn(p, (-.035, 2.925, 2.085), ay=2.35); g = (np.abs(h[0]), h[1], h[2]); e = ell(g, (0, 0, 0), (.088, .104, .098)); e = smin(e, ell(g, (0, -.050, .040), (.060, .055, .060)), 0.03); e = smin(e, ell(g, (0, -.022, .100), (.013, .018, .016)), 0.012); e = cut(e, ell(g, (.036, -.004, .094), (.018, .010, .014)), 0.008)
    hair = np.maximum(ell(h, (0, .015, -.012), (.105, .112, .110)) - 0.007 * np.sin(np.arctan2(h[0], h[1] + .02) * 17 + h[2] * 40), h[2] - .055 - .45 * h[1]); return smin(d, smin(e, hair, 0.012), 0.02)


# ---------- la fruta: (centro, radios, racimo) ----------
def fruit(p, items, k=0.012):
    x, y, z = p; d = None
    for c, r, kind in items:
        if kind == 2: th = np.arctan2(x - c[0], z - c[2]); e = ell(p, c, r) + 0.010 * (1 - np.abs(np.sin(th * 4))) - 0.004              # calabaza, en gajos
        elif kind == 1: e = studs(ell(p, c, r), p, .050, 211, .020, .012) * 0.85                                           # racimo
        else: e = ell(p, c, r)
        d = e if d is None else smin(d, e, k)
    return d


BACK = [((-.27, 2.40, 2.03), (.085, .150, .105), 1), ((-.30, 2.46, 2.25), (.060, .100, .062), 1), ((-.29, 2.44, 2.355), (.046, .050, .048), 0), ((-.29, 2.40, 2.49), (.062, .110, .065), 1), ((-.27, 2.43, 2.62), (.045, .040, .060), 0), ((-.28, 2.35, 2.70), (.032, .032, .032), 0), ((-.27, 2.43, 2.76), (.060, .060, .070), 0),
        ((-.31, 2.41, 2.875), (.075, .130, .090), 1), ((-.30, 2.27, 2.845), (.034, .034, .034), 0), ((-.30, 2.31, 2.99), (.036, .036, .036), 0), ((-.16, 2.36, 2.40), (.15, .07, .34), 0), ((-.18, 2.36, 2.75), (.14, .08, .20), 0)]


def garland(p):
    """Uvas, hojas y frutas a lo largo del lomo, por el lado derecho."""
    d = fruit(p, BACK); d = smin(d, tube(p, (-.24, 2.60, 2.12, .035), (-.29, 2.615, 2.20, .032), (-.30, 2.56, 2.27, .030), (-.29, 2.60, 2.36, .034), (-.29, 2.585, 2.45, .032), (-.30, 2.50, 2.55, .030), (-.29, 2.42, 2.57, .026), (-.28, 2.39, 2.61, .022)), 0.014)
    return smin(d, volute(p, (-.315, 2.14, 2.93), .095, .040, -1), 0.015)


def volute(p, c, r, w, side, turns=1.35, phase=0.0):
    """Rizo en espiral de canto: rollo de radio r y medio ancho w, en el plano z-y."""
    u, v, h = (p[2] - c[2]) * side, p[1] - c[1], p[0] - c[0]; rad = np.hypot(u, v); th = np.arctan2(v, u) + phase; g = np.cos(th - 2 * np.pi * turns * np.sqrt(np.clip(rad / r, 0, 1.2)))
    return smax((rad - r) * 0.9, np.abs(h) - w + 0.45 * w * step(.35, 1.0, g) * step(0.05, .2, rad / r), 0.012)


CHEST = [((-.27, 2.545, 3.31), (.155, .110, .160), 2), ((-.46, 2.60, 3.24), (.060, .052, .060), 1), ((-.42, 2.31, 3.50), (.070, .070, .070), 0), ((-.54, 2.29, 3.39), (.072, .072, .072), 0), ((-.33, 2.235, 3.535), (.056, .056, .056), 0), ((-.24, 2.245, 3.50), (.055, .055, .055), 0), ((-.33, 2.13, 3.545), (.066, .066, .066), 0),
         ((-.47, 2.15, 3.32), (.115, .130, .125), 2), ((-.47, 2.06, 3.47), (.092, .145, .095), 2), ((-.31, 1.97, 3.48), (.100, .135, .090), 0), ((-.19, 1.90, 3.47), (.064, .064, .064), 0), ((-.42, 1.87, 3.39), (.092, .150, .095), 2), ((-.24, 2.38, 3.40), (.11, .11, .10), 1), ((-.10, 2.01, 3.39), (.062, .052, .052), 0), ((-.14, 1.93, 3.42), (.048, .048, .048), 1),
         ((-.34, 2.05, 3.30), (.20, .36, .16), 0), ((-.33, 1.76, 3.37), (.075, .090, .070), 1)]


def chest(p):
    """La fruta que cuelga del pecho por delante y a la derecha, bajo una hoja ancha en forma de plato."""
    x, y, z = p; d = fruit(p, CHEST); q = turn(p, (-.36, 2.40, 3.29), ax=-0.10, az=-0.15); r = np.hypot(q[0], q[2]); th = np.arctan2(q[0], q[2]); rim = .235 + .014 * np.sin(th * 5)
    d = smin(d, smax((np.abs(q[1] - .9 * r * r) - .017) * 0.85, r - rim, 0.012), 0.012)
    q = turn(p, (-.26, 2.435, 3.42), ax=0.55, ay=-0.3); d = np.minimum(d, smax((np.abs(q[1] - 2.2 * (q[0] ** 2 + q[2] ** 2)) - .012) * 0.7, np.hypot(q[0], q[2]) - .125, 0.010))      # el cuenco de la flor
    leaf = tube(p, (-.40, 1.80, 3.40, .060), (-.36, 1.71, 3.41, .062), (-.33, 1.62, 3.41, .046), (-.30, 1.54, 3.41, .028)); return smin(d, (leaf + 0.018 * np.sin(y * 62 + x * 40)) * 0.7, 0.02)


UNDER = [((.02, 1.80, 3.335), (.075, .085, .075), 2), ((.02, 1.655, 3.245), (.070, .095, .075), 2), ((-.12, 1.575, 3.315), (.090, .090, .090), 0), ((.07, 1.45, 3.19), (.055, .115, .060), 1),
         ((-.06, 1.52, 3.08), (.120, .150, .120), 1), ((-.10, 1.36, 3.06), (.105, .125, .110), 2), ((-.02, 1.40, 2.99), (.090, .240, .080), 0), ((.03, 1.21, 2.99), (.055, .055, .055), 0),
         ((.03, 1.05, 2.97), (.060, .115, .060), 1)]


def under(p):
    """El racimo que baja del vientre y hace de apoyo, con su cinta rizada por detrás."""
    x, y, z = p; d = fruit(p, UNDER, 0.02); a = np.abs(np.sin(y * np.pi / .092)); fin = smax(np.abs(x - .02) - .034, np.maximum(np.hypot((z - 2.985) * 1.0, 0) - .095 - .036 * a, np.abs(y - 1.36) - .34), 0.02) * 0.8; return smin(d, fin, 0.03)


def triton(p):
    """El niño con piernas de escamas al que el caballo apoya la mano: se abraza a su rodilla."""
    x, y, z = p; d = tube(p, (-.08, .80, 3.10, .100), (-.08, .92, 3.115, .098), (-.07, 1.06, 3.14, .108), (-.07, 1.14, 3.17, .090), n=3); d = smin(d, cap(p, (-.19, 1.13, 3.18), (.05, 1.13, 3.13), .052), 0.05)
    d = smin(d, tube(p, (-.19, 1.14, 3.19, .050), (-.27, 1.08, 3.28, .044), (-.31, 1.06, 3.39, .038), (-.315, 1.13, 3.48, .034), (-.29, 1.21, 3.545, .032), n=3), 0.03); d = smin(d, tube(p, (.05, 1.13, 3.12, .050), (.13, 1.06, 2.98, .044), (.14, 1.00, 2.87, .038), (.13, .92, 2.93, .033), (.12, .86, 3.00, .030), n=3), 0.03)
    leg = np.minimum(tube(p, (-.13, .79, 3.10, .090), (-.19, .77, 3.24, .082), (-.22, .72, 3.40, .072), (-.21, .60, 3.47, .058), (-.20, .47, 3.47, .052), n=3), tube(p, (-.02, .79, 3.07, .090), (.02, .74, 2.99, .078), (.03, .62, 2.99, .066), (.03, .47, 3.02, .055), n=3))
    leg = studs(leg, p, .040, 221, .006, gain=step(.84, .78, y))
    d = smin(d, leg, 0.03); h = turn(p, (-.075, 1.285, 3.275), ax=0.35); g = (np.abs(h[0]), h[1], h[2]); e = ell(g, (0, 0, 0), (.086, .104, .096)); e = smin(e, ell(g, (0, -.050, .045), (.058, .052, .055)), 0.03)
    e = smin(e, ell(g, (0, -.024, .098), (.013, .018, .016)), 0.012); e = cut(e, ell(g, (.036, -.004, .092), (.018, .010, .014)), 0.008)
    e = smin(e, np.maximum(studs(ell(h, (0, .035, -.005), (.112, .095, .118)), p, .036, 222, .014), -.004 - h[1] - .25 * h[2]), 0.010); return np.minimum(smin(d, cap(p, (-.07, 1.15, 3.18), (-.075, 1.24, 3.24), .046), 0.04), e)


def bird(p):
    d = smin(ell(turn(p, (-.075, 2.02, 3.425), ax=-0.30), (0, 0, 0), (.040, .098, .042)), ell(p, (-.075, 2.135, 3.415), (.026, .026, .030)), 0.02); d = smin(d, ell(turn(p, (-.075, 1.90, 3.435), ax=-0.30), (0, 0, 0), (.030, .070, .012)), 0.02)
    for s in (-1, 1): d = smin(d, ell(turn(p, (-.075 + s * .095, 2.045, 3.395), az=s * 0.35, ay=s * 0.45), (0, 0, 0), (.095, .036, .013)), 0.02)
    return d


def tail(p):
    return tube(p, (0, 2.27, 2.02, .080), (.02, 2.335, 1.90, .085), (.03, 2.27, 1.80, .088), (.04, 2.08, 1.795, .092), (.05, 1.92, 1.87, .090), (.05, 1.74, 1.90, .092), (.05, 1.58, 1.845, .088), (.05, 1.485, 1.925, .066), (.05, 1.54, 2.005, .054), (.05, 1.63, 1.975, .044), n=5)


def wave(p, c, r, mouth):
    """Ola que rompe en caracol: `mouth` 1 si se abre hacia fuera, −1 hacia la columna. El hueco entra por debajo de la cresta y se enrosca dentro de ella."""
    x, y, z = p; u = (z - c[1]) * mouth; lobe = np.sqrt(np.abs(np.sin(x * 2 * np.pi / r[0]))); k = r[2] / .345
    d = ell((x, y, u), (0, c[0], 0), r) - .034 * lobe * step(.30, -.05, u) + .022
    curl = bend(*[(0, v * k, w * k, q * k) for w, v, q in ((.40, .055, .085), (.27, .085, .078), (.150, .130, .062), (.070, .215, .050), (.065, .315, .043), (.135, .385, .036), (.215, .365, .030), (.238, .295, .026), (.190, .255, .020))], n=4)
    return smax(cut(d, chain((0 * x, y, u + .09 * x), curl), .02), -.02 - y, .01)


def waves(p):
    x, y, z = p; d = np.minimum(wave(p, (.265, 2.44), (.335, .325, .345), 1), wave(p, (.215, 3.215), (.375, .262, .315), -1)); foot = ell(p, (0, -.03, 2.83), (.30, .085, .70)); return smin(d, foot, 0.06)


PARTS = [(body, (.0, 1.75, 2.72), 1.62), (head, (.52, 2.88, 2.70), .64), (mane, (-.12, 2.88, 3.05), .71), (rod, (-.06, 3.25, 2.60), .92), (rider, (.02, 2.55, 2.25), .66),
         (garland, (-.26, 2.38, 2.50), .66), (chest, (-.33, 2.10, 3.36), .66), (under, (0, 1.40, 3.12), .60), (triton, (-.08, .92, 3.20), .66), (bird, (-.075, 2.02, 3.42), .22),
         (tail, (.03, 1.90, 1.90), .56), (waves, (0, .25, 2.80), .92)]


def horse(p):
    d = None
    for f, c, r in PARTS: e = within(p, c, r, f); d = e if d is None else np.minimum(d, e)
    return d


# ---------- las cuatro mujeres de la columna, en altorrelieve sobre el hueco (z = 0,75): x hacia la derecha de quien mira ----------
def trunk(p, c=(0.0, 0.0), legs=True, spread=1.0):
    """Cuerpo desnudo de frente, de los hombros a los pies. `c`: cuánto se va a un lado en la cadera y en los hombros."""
    x, y, z = p; q = (x - c[0], y, z); a = (np.abs(x - c[0]), y, z); d = smin(ell(q, (0, 8.17, .930), (.215, .185, .150)), ell(q, (0, 8.40, .935), (.150, .20, .118)), .10); u = (x - c[1], y, z); v = (np.abs(x - c[1]), y, z)
    d = smin(d, ell(u, (0, 8.67, .930), (.168, .195, .122)), .09); d = smin(d, ell(v, (.078, 8.715, 1.030), (.058, .058, .052)), .035); d = smin(d, chain(v, [(0, 8.885, .930, .062), (.165, 8.880, .930, .058)]), .06); d = smin(d, chain(u, [(0, 8.92, .935, .052), (.005, 9.10, .950, .048)]), .04)
    if not legs: return d
    L = bend((.112, 8.10, .930, .130), (.100, 7.75, .955, .112), (.078 * spread, 7.42, .965, .080), (.074 * spread, 7.30, .970, .072), (.076 * spread, 7.08, .925, .074), (.056 * spread, 6.78, .920, .042), (.052 * spread, 6.66, .920, .042), n=6)
    d = smin(d, chain(a, L), .05); return smin(d, ell(a, (.055 * spread, 6.605, .995), (.046, .038, .105)), .03)


def face(p, c, yaw=0.0, tilt=0.0, roll=0.0, hair=.05):
    """Cabeza con media melena de rizos."""
    h = turn(p, c, ay=yaw, ax=tilt, az=roll); g = (np.abs(h[0]), h[1], h[2]); d = ell(g, (0, 0, 0), (.088, .118, .100)); d = smin(d, ell(g, (0, -.070, .035), (.052, .055, .055)), .04); d = smin(d, ell(g, (0, -.018, .098), (.014, .034, .020)), .015); d = cut(d, ell(g, (.036, .010, .098), (.022, .012, .020)), .012)
    k = np.maximum(ell(h, (0, .030, -.025), (.108, .128, .108)), h[2] - .045 - .35 * h[1]); return smin(d, studs(k, p, .046, 401, .016), .012)


def lady_a(p):
    """Los brazos cruzados sobre la cabeza, entre dos guirnaldas de flores y de pie en una concha."""
    x, y, z = p; a = np.abs(x); d = trunk(p, (-.03, .02)); d = smin(d, tube(p, (-.145, 8.89, .93, .056), (-.29, 9.13, .97, .050), (-.40, 9.46, .96, .044), (-.24, 9.62, 1.02, .040), (.02, 9.66, 1.03, .034), (.14, 9.70, 1.02, .032)), .03)
    d = smin(d, tube(p, (.185, 8.89, .93, .056), (.32, 9.15, .95, .050), (.42, 9.48, .93, .044), (.26, 9.60, .99, .042), (.06, 9.60, 1.00, .036), (-.08, 9.70, 1.00, .034)), .03); d = np.minimum(d, face(p, (.035, 9.270, .975), .35, -.35, .30))
    for s, pts in ((-1, ((-.05, 9.72, .96, .065), (-.17, 9.60, 1.02, .085), (-.215, 9.38, 1.04, .095), (-.245, 9.12, 1.02, .095), (-.29, 8.85, .98, .085), (-.40, 8.60, .90, .080), (-.42, 8.25, .86, .075), (-.415, 7.85, .86, .075), (-.42, 7.45, .86, .075), (-.42, 7.02, .85, .070))), (1, ((.40, 9.36, .86, .080), (.36, 9.05, .87, .085), (.40, 8.72, .87, .085), (.41, 8.30, .85, .070), (.42, 7.90, .86, .075), (.41, 7.50, .86, .075), (.42, 7.10, .85, .070)))):
        d = np.minimum(d, studs(tube(p, *pts, n=3), p, .078, 411, .034, .010))
    for c, q, t in (((-.285, 8.42, .90), (.115, .17, .040), .3), ((.285, 8.45, .90), (.125, .17, .040), -.3), ((.285, 7.84, .87), (.085, .20, .035), -.2), ((-.275, 7.55, .86), (.075, .20, .035), .2), ((.25, 7.34, .88), (.105, .15, .040), -.5), ((-.13, 9.02, .84), (.12, .20, .035), .2)): d = smin(d, ell(turn(p, c, az=t), (0, 0, 0), q), .02)
    t = np.arctan2(x, y - 6.40); r = np.sqrt(x * x + (y - 6.86) ** 2 * .95 + ((z - .76) * 1.25) ** 2); shell = np.abs(r - .405 - .016 * np.cos(t * 13)) - .022
    shell = np.maximum(shell * .8, np.maximum((y - 7.10 + 1.45 * np.maximum(z - .80, 0) + .035 * np.cos(t * 13)) * .6, .74 - z)); return np.minimum(d, smin(shell, ell(p, (0, 6.49, .92), (.20, .055, .17)), .04))


def lady_b(p):
    """Vestido ceñido de escamas y dos cántaros sobre columnillas; detrás de la cabeza, un resplandor alto."""
    x, y, z = p; a = np.abs(x); d = trunk(p, (0, 0), False); w = np.interp(y, [6.58, 6.72, 7.00, 7.30, 7.70, 8.05, 8.25], [.235, .205, .160, .150, .185, .215, .205]).astype(F); dress = np.maximum((np.hypot(x, (z - .915) * 1.25) - w) * .75, np.maximum(6.585 - y, y - 8.27)); d = smin(d, studs(dress, p, .050, 421, .008), .03)
    d = smin(d, tube(p, (-.165, 8.88, .93, .056), (-.32, 8.76, 1.00, .050), (-.43, 8.76, 1.03, .044), (-.33, 8.90, 1.08, .038), (-.22, 8.97, 1.05, .034)), .03); d = smin(d, tube(p, (.165, 8.88, .93, .056), (.33, 8.90, .99, .050), (.44, 9.02, 1.00, .044), (.33, 9.14, 1.03, .038), (.20, 9.24, 1.00, .034)), .03)
    d = np.minimum(d, face(p, (0, 9.235, .985))); halo = np.maximum(ell(p, (0, 9.42, .85), (.135, .39, .045)), 0 * x - 9); d = np.minimum(d, halo); r = np.hypot(a - .355, (z - .87))
    jar = np.interp(y, [8.60, 8.64, 8.76, 8.90, 9.02, 9.10, 9.18, 9.26, 9.42, 9.56, 9.58], [.05, .08, .110, .125, .095, .060, .100, .105, .055, .115, .110]).astype(F)
    post = np.interp(y, [6.58, 6.64, 6.72, 6.95, 7.20, 7.42, 7.50, 7.56, 7.70, 8.00, 8.30, 8.52, 8.58, 8.60], [.085, .090, .060, .085, .095, .060, .075, .055, .060, .070, .095, .130, .135, .120]).astype(F)
    return np.minimum(d, np.minimum(np.maximum(r - jar, np.maximum(8.60 - y, y - 9.58)), np.maximum(r - post, np.maximum(6.58 - y, y - 8.60))) * .7)


def lady_c(p):
    """La noche: vestido largo sembrado de estrellas, de pie sobre la luna."""
    x, y, z = p; d = trunk(p, (0, 0), False); w = np.interp(y, [6.76, 6.80, 7.10, 7.60, 8.05, 8.30, 8.45], [.255, .262, .245, .225, .200, .155, .130]).astype(F); fold_ = .010 * np.cos(np.arctan2(x, z - .90) * 7)
    d = smin(d, np.maximum((np.hypot(x, (z - .905) * 1.2) - w + fold_ * step(8.2, 7.2, y)) * .75, np.maximum(6.77 - y, y - 8.47)), .03)
    d = np.minimum(d, ell((np.abs(x), y, z), (.075, 6.70, 1.01), (.058, .060, .115))); d = smin(d, tube(p, (-.165, 8.88, .93, .056), (-.34, 8.98, 1.00, .050), (-.43, 9.13, 1.03, .044), (-.27, 9.30, 1.07, .038), (-.08, 9.40, 1.06, .036), (.02, 9.46, 1.04, .032)), .03)
    d = smin(d, tube(p, (.165, 8.88, .93, .056), (.31, 9.03, .93, .050), (.38, 9.26, .92, .044), (.27, 9.48, .93, .038), (.13, 9.55, .94, .034)), .03); d = np.minimum(d, face(p, (.02, 9.255, .985), -.25, .05, -.12))
    d = smin(d, tube(p, (-.40, 7.38, .84, .018), (-.43, 7.08, .87, .042), (-.33, 6.77, .92, .066), (0, 6.64, .97, .085), (.33, 6.77, .92, .066), (.43, 7.08, .87, .042), (.40, 7.38, .84, .018), n=4), .02)
    d = smin(d, tube(p, (.27, 7.15, .82, .050), (.40, 7.48, .82, .050), (.42, 7.84, .82, .042), (.33, 8.12, .82, .030), (.29, 8.28, .82, .014), n=4), .02)
    for c, q in (((-.36, 9.42, .85), .085), ((-.30, 9.58, .85), .070), ((.36, 9.50, .84), .080), ((.42, 8.92, .83), .075), ((-.40, 8.80, .83), .065), ((.30, 8.62, .82), .060)): d = smin(d, ell(p, c, (q, q, q * .8)), .03)
    return d


def lady_d(p):
    """Desnuda, un brazo sobre la cabeza y el otro en la cadera, con la tela cayendo entre las piernas y una antorcha a su lado."""
    x, y, z = p; d = trunk(p, (-.02, -.03), spread=1.25); d = smin(d, tube(p, (-.195, 8.88, .93, .056), (-.34, 8.99, 1.00, .050), (-.44, 9.16, 1.02, .044), (-.34, 9.34, 1.05, .038), (-.17, 9.42, 1.05, .034)), .03)
    d = smin(d, tube(p, (.135, 8.88, .93, .056), (.25, 8.66, .98, .050), (.29, 8.42, 1.02, .044), (.20, 8.24, 1.08, .038), (.08, 8.12, 1.10, .034)), .03)
    d = np.minimum(d, face(p, (-.02, 9.245, .985), .15, .05, .10)); d = smin(d, tube(p, (.07, 8.12, 1.09, .045), (.045, 7.80, 1.07, .052), (.02, 7.40, 1.05, .045), (.01, 7.00, 1.03, .042), (0, 6.60, 1.01, .050), n=4), .02)
    for s in (-1, 1): d = smin(d, tube(p, (s * .27, 8.10, .83, .050), (s * .29, 7.70, .82, .060), (s * .25, 7.25, .82, .055), (s * .20, 6.90, .82, .050), (s * .17, 6.60, .84, .055), n=4), .03)
    d = smin(d, tube(p, (.30, 8.72, .92, .040), (.32, 9.00, .93, .052), (.325, 9.22, .93, .075), (.33, 9.34, .92, .085), n=4), .02); d = np.minimum(d, studs(tube(p, (.33, 9.42, .92, .070), (.30, 9.58, .92, .085), (.36, 9.72, .91, .060), n=3), p, .080, 431, .024))
    for c, q in (((-.31, 9.50, .90), .085), ((-.22, 9.63, .92), .090), ((-.08, 9.67, .95), .090), ((.06, 9.60, .96), .080), ((.13, 9.46, .95), .070), ((-.16, 9.48, .98), .070), ((.15, 9.76, .90), .070)): d = smin(d, ell(p, c, (q, q, q)), .015)
    for c, q, t in (((.37, 8.40, .84), (.080, .17, .045), .35), ((.39, 8.10, .83), (.070, .15, .040), -.3), ((-.35, 8.55, .82), (.075, .16, .040), -.3), ((.40, 8.68, .84), (.060, .12, .040), -.4)): d = smin(d, ell(turn(p, c, az=t), (0, 0, 0), q), .02)
    return d


LADIES = (lady_a, lady_b, lady_c, lady_d)


# ---------- la torre: medio ancho de cara (z) a cada altura; las esquinas van matadas a 45° ----------
R8 = np.tan(np.pi / 8)
PEDESTAL = [(-.20, 1.486), (2.050, 1.486), (2.080, 1.500), (2.100, 1.516), (2.130, 1.526), (2.160, 1.550), (2.190, 1.556), (2.200, 1.572), (2.240, 1.572), (2.262, 1.600), (2.290, 1.622), (2.350, 1.646), (2.362, 1.616), (2.380, 1.521), (2.460, 1.521), (2.480, 1.505), (2.550, 1.486), (2.580, 1.450)]
SLOPE = [(2.580, 1.450), (2.640, 1.335), (2.700, 1.240), (2.780, 1.140), (2.860, 1.050)]
CORNICE = [(10.700, .900), (10.780, .920), (10.812, .922), (10.830, .950), (10.862, .955), (10.895, .998), (10.930, 1.006), (11.120, 1.006), (11.134, 1.050), (11.190, 1.060), (11.212, 1.048)]
ROOF = [(11.212, 1.048), (11.235, .960), (11.330, .820), (11.480, .700), (11.680, .590), (11.900, .505), (12.120, .455)]
FINIAL = [(12.12, .455), (12.21, .482), (12.33, .525), (12.48, .515), (12.60, .430), (12.65, .385), (12.70, .400), (12.78, .495), (12.86, .540), (12.91, .544), (12.97, .520), (13.04, .494),
          (13.10, .415), (13.19, .273), (13.28, .235), (13.38, .216), (13.43, .180), (13.50, .188), (13.55, .210), (13.60, .188), (13.64, .149), (13.70, .195), (13.76, .246), (13.82, .252),
          (13.88, .244), (13.95, .180), (14.00, .117), (14.05, .150), (14.09, .186), (14.12, .160), (14.15, .062), (14.23, .086), (14.30, .062), (14.38, .085), (14.46, .125), (14.52, .154),
          (14.56, .062), (14.63, .098), (14.68, .112), (14.72, .055), (14.83, .078), (14.89, .102), (14.93, .042), (15.01, .066), (15.06, .025), (15.13, .044), (15.24, .037), (15.35, .000)]
PINNACLE = [(11.50, .105), (11.62, .078), (11.73, .110), (11.79, .150), (11.82, .156), (11.86, .060), (11.95, .062), (12.06, .078), (12.16, .096), (12.25, .151), (12.32, .083), (12.40, .117), (12.45, .045), (12.49, .096), (12.54, .036), (12.61, .068), (12.67, .020), (12.76, .028), (12.90, .000)]
CUP = [(2.235, .150), (2.27, .122), (2.33, .074), (2.41, .070), (2.45, .098), (2.49, .098), (2.51, .078), (2.58, .125), (2.71, .170), (2.86, .168), (2.87, .176), (2.94, .176), (2.95, .163),
       (3.10, .162), (3.27, .160), (3.28, .172), (3.34, .172), (3.35, .158), (3.52, .164), (3.57, .190), (3.60, .262), (3.65, .285), (3.70, .268), (3.71, .150)]
SHAFT = [(.500, .750), (.500, .845), (.530, .845), (.535, .872), (.585, .880), (.590, .900), (.725, .900)]
STAR_Y, WIDE = 10.083, [3.514 + .836 * k for k in range(9)]                                         # la estrella y los tacos tallados de las esquinas
RIM, LOBE, WALL = 4.17, (4.18, .57), .17


def rim(t):
    """Borde de la taza: un círculo con un lóbulo en cada diagonal, bajo las patas de los caballos."""
    t = (np.asarray(t) + np.pi / 4) % (np.pi / 2) - np.pi / 4; e = np.pi / 4 - np.abs(t); c, r = LOBE; k = r * r - (c * np.sin(e)) ** 2
    lobe = np.where(k > 0, c * np.cos(e) + np.sqrt(np.maximum(k, 0)), 0); return np.maximum(RIM, lobe)


def fold(p, half=0.0):
    """Gira cada punto a su cara (half = 0) o a su esquina (0.5): lo que hay en una se repite en las cuatro."""
    x, y, z = p; k = np.round(np.arctan2(x, z) / (np.pi / 2) - half) + half; c, s = np.cos(k * np.pi / 2), np.sin(k * np.pi / 2); return x * c - z * s, y, x * s + z * c


def fold_to(p, k):
    """Los puntos vistos desde la cara k (0 a 3)."""
    c, s = np.cos(k * np.pi / 2), np.sin(k * np.pi / 2); return p[0] * c - p[2] * s, p[1], p[0] * s + p[2] * c


def mass(y, table, side): return np.interp(y, [a for a, _ in table], [b for _, b in table]).astype(F) * side


def tower(p):
    x, y, z = fold(p); a = np.abs(x); e = (a + z) * R2
    d = np.maximum(np.maximum(z - mass(y, PEDESTAL + SLOPE[1:], 1), e - mass(y, PEDESTAL + SLOPE[1:], 1.077)) * .8, np.maximum(y - 2.86, -.3 - y))
    s = np.maximum(np.maximum(z - .90, e - 1.149), np.maximum(y - 10.8, 2.0 - y)); s = np.maximum(s, -box((a, y, z), (0, 6.4, 1.2), (.50, 4.40, .45)))
    d = np.minimum(np.maximum(d, -box((a, y, z), (0, 2.86, 1.40), (.35, .80, .65))), s); t = np.maximum(z, e) - mass(y, CORNICE + ROOF[1:], 1); d = np.minimum(d, np.maximum(t * .7, np.maximum(10.70 - y, y - 12.12)))
    return np.minimum(d, np.maximum((np.hypot(p[0], p[2]) - mass(y, FINIAL, 1)) * .6, 12.10 - y))


def fittings(p):
    """Las dos pilas, los pilarcillos, la copa alta y la ménsula de cada cara."""
    x, y, z = q = fold(p); a = np.abs(x); d = np.maximum(ell(q, (0, .74, 1.40), (.76, .52, .72)), y - .74); d = np.minimum(d, np.maximum(ell(q, (0, 1.91, 1.42), (.59, .30, .37)), y - 1.90)); d = np.minimum(d, box((a, y, z), (.41, 2.30, 1.40), (.058, .34, .24)))
    d = np.minimum(d, box(q, (0, 2.0, 1.45), (.46, .06, .19))); r = np.hypot(x, z - 1.212); d = np.minimum(d, np.maximum((r - mass(y, CUP, 1)) * .7, np.maximum(2.06 - y, y - 3.70))); d = np.minimum(d, box(q, (0, 6.25, .92), (.255, .09, .20))); return np.minimum(d, ell(q, (0, 5.88, .92), (.12, .16, .12)))


def ground(p):
    """El suelo de la taza, las losas de los caballos y el borde."""
    x, y, z = p; r = np.hypot(x, z); t = np.arctan2(x, z); w = rim(t); d = np.maximum(y + .17, r - w); d = np.minimum(d, np.hypot(r - (w - .10), y + .20) - .10); u, _, v = fold(p, .5); return np.minimum(d, box((u, y, v), (0, -.10, 2.4), (.542, .10, 1.356)))


def scene(p):
    """Todo el conjunto, para la sombra que se hacen unas partes a otras."""
    d = np.minimum(tower(p), np.minimum(fittings(p), ground(p))); q = fold(p, .5); return np.minimum(d, within(q, (0, 2.0, 2.7), 2.35, horse))


# ---------- relieves: altura de la talla (m) según el sitio en la pared ----------
def pearls(u, v, pitch, r): a = (u / pitch - np.floor(u / pitch) - .5) * pitch; return r * np.sqrt(np.clip(1 - (a * a + v * v) / (r * r), 0, 1))


def scroll(u, v, half, deep=.012):
    """Friso de roleos: un tallo que se enrosca a un lado y a otro, con su hoja. `half`, medio alto del friso."""
    p = half * 2.1; i = np.floor(u / p); a, b = u - (i + .5) * p, v * np.where(i % 2 == 0, 1, -1); r = np.hypot(a, b) / half; th = np.arctan2(b, a); arm = .5 + .5 * np.cos(th - r * 7.5)
    h = step(.35, .75, arm) * step(1.02, .85, r) * step(.10, .20, r) + step(.24, .14, r); stem = step(.22, .10, np.abs(v / half - .75 * np.sin(np.pi * u / p + np.pi / 2))); return deep * np.clip(np.maximum(h, stem * .8), 0, 1) * step(half, half * .92, np.abs(v))


def bloom(u, v, r, n=8): th = np.arctan2(u, v); q = np.hypot(u, v) / r; return step(1.0, .80, q / (.62 + .38 * np.abs(np.cos(th * n / 2)))) * .9 + .3 * step(.30, .15, q)


def star8(u, v, r, inner=.45):
    """Estrella de ocho puntas de radio r: distancia al borde, positiva por dentro."""
    a = np.abs((np.arctan2(u, v) + np.pi / 8) % (np.pi / 4) - np.pi / 8); q = np.hypot(u, v); X, Y = q * np.cos(a), q * np.sin(a); bx, by = r * inner * np.cos(np.pi / 8), r * inner * np.sin(np.pi / 8); return -((X - r) * by + Y * (r - bx)) / np.hypot(by, r - bx)


def pitted(h, p, n, e=.004):
    """Relieve pintado: hacia dónde se inclina la talla en cada punto y cuánto hueco hace."""
    t1 = np.stack([n[:, 2], 0 * n[:, 0], -n[:, 0]], 1); L = np.linalg.norm(t1, axis=1, keepdims=True); t1 = np.where(L > .05, t1 / np.maximum(L, 1e-6), np.array([1, 0, 0], F)); t2 = np.cross(n, t1); at = lambda q: h((q[:, 0], q[:, 1], q[:, 2]))
    c = at(p); a, b, d, f = at(p + t1 * e), at(p - t1 * e), at(p + t2 * e), at(p - t2 * e); N = n - ((a - b) / (2 * e))[:, None] * t1 - ((d - f) / (2 * e))[:, None] * t2
    w = e * 3.5; far = (at(p + t1 * w) + at(p - t1 * w) + at(p + t2 * w) + at(p - t2 * w)) / 4; return N / np.linalg.norm(N, axis=1, keepdims=True), np.clip((far - c) / .010, -1, 1)


# ---------- color ----------
CREAM, PALE, DIRT, OCHRE, RUST = (lin(c) for c in ((222, 207, 174), (238, 229, 206), (132, 114, 86), (216, 172, 98), (188, 118, 62)))
WINE, PLUM, BRONZE = lin((92, 40, 44)), lin((56, 38, 48)), lin((62, 40, 38))


def sky(P, N, reach, world=None):
    """Como `shade`, pero cuenta desde donde está de verdad el punto: las molduras quedan a veces un poco dentro del volumen sencillo con que se calcula la sombra."""
    world = world or scene; o = np.zeros_like(P[0]); w, tot = 1.0, 0; here = np.clip(world(P), -.25, 0)
    for h in (reach / 16, reach / 8, reach / 4, reach / 2, reach): o += w * np.clip((h - world((P[0] + N[0] * h, P[1] + N[1] * h, P[2] + N[2] * h)) + here) / h, 0, 1); tot += w; w *= 0.8
    return np.clip(1 - o / tot * 1.25, 0, 1).astype(F)


def stone(f=None, carve=None, wet=0.0, dark=0.22, tone=None, relief=0.0022, world=None):
    """Piedra artificial: clara donde la lava la lluvia, sucia en los huecos y ocre donde corre el agua (`wet`, 0–1). `carve`, la talla que no llega a la malla."""
    def paint(p, n):
        base = n
        if f:                                                                                       # la malla aligerada se separa algo de la figura: se pinta sobre la figura
            for _ in range(3): p = p - n * np.clip(f((p[:, 0], p[:, 1], p[:, 2])), -.02, .02)[:, None].astype(F)
            m = normals(f, (p[:, 0], p[:, 1], p[:, 2]), .010).T.astype(F); n = np.where(((m * n).sum(1) > .3)[:, None], m, n)
        x, y, z = P = (p[:, 0], p[:, 1], p[:, 2]); q = (n[:, 0], n[:, 1], n[:, 2]); ao = sky(P, q, 0.55, world); fine = shade(f, P, q, 0.06) if f else np.ones(len(p), F)
        cloud, veil, grain = fbm(x * 4, y * 4, z * 4, 4, 301), fbm(x * 21, y * 21, z * 21, 3, 302), noise(x * 210, y * 210, z * 210, 303)
        c = mix(np.broadcast_to(CREAM, p.shape), PALE, step(0.10, 0.75, n[:, 1]) * 0.45 + 0.45 * step(0.45, 0.72, cloud)); c = mix(c, DIRT, step(0.50, 0.80, veil) * 0.20); c = mix(c, OCHRE, step(.45, .75, fbm(x * 1.3, y * .7, z * 1.3, 3, 308)) * .22)
        w = wet(P) if callable(wet) else wet; run = streaks(x + z, y, 304, .07, .9); amount = np.clip(w * (0.50 + 0.8 * run + 0.6 * (cloud - 0.5)), 0, 1); c = mix(c, OCHRE, amount * 0.85); c = mix(c, RUST, step(0.60, 1.05, amount) * step(0.35, 0.65, veil) * 0.70)
        N, pit = normals(f, P, relief).T if f else n, 0
        if carve: M, pit = pitted(carve, p, N); N = M
        if tone is not None: c = tone(c, P, q, cloud, veil)
        c = mix(c, lin((96, 90, 76)), streaks(x - z, y, 306, .05, 1.4) * step(.48, .72, fbm(x * 2, y * .8, z * 2, 3, 307)) * step(.6, .2, np.abs(n[:, 1])) * .38)      # churretes de la lluvia
        c = mix(c, DIRT * 0.55, np.clip(step(0.75, 0.25, fine) * dark * 1.6 + np.clip(pit, 0, 1) * .55, 0, 1)); light = lambda V: 0.62 + 0.30 * V[:, 1] + 0.30 * np.maximum(0, 0.6 * V[:, 1] + 0.57 * np.abs(V[:, 0]) + 0.57 * np.abs(V[:, 2]))
        tilt = 1 + .60 * ((N - base) @ np.array([.35, .85, .35], F)); c = c * np.clip((light(N) / light(base)) ** 0.85 * tilt, 0.42, 1.45)[:, None]; return lit(c * (0.94 + 0.12 * grain)[:, None], ao, np.minimum(fine, 1 - .5 * np.clip(pit, 0, 1)))
    return paint


def tiled(c, u, v, size, color, seed, grout=.0035):
    """Azulejos cuadrados: cada uno de un tono, con brillo desigual y la junta clara."""
    i, j = np.floor(u / size), np.floor(v / size); a = np.minimum(np.minimum(u / size - i, 1 - (u / size - i)), np.minimum(v / size - j, 1 - (v / size - j))) * size; h = noise(i + .0, j + .0, 0 * i, seed); g = fbm(u * 9, v * 9, 0 * u, 3, seed + 1)
    t = mix(color * .75, color * 1.5, h); t = mix(t, lin((150, 128, 122)), step(.55, .85, g) * .35); return mix(t, lin((190, 172, 150)), step(grout, grout * .3, a) * .7)


# ---------- láminas y piezas de obra ----------
def turnabout(P, k):
    """Gira k cuartos de vuelta: de +z hacia +x."""
    c, s = np.cos(k * np.pi / 2), np.sin(k * np.pi / 2); P = np.asarray(P, float); return np.stack([P[..., 0] * c + P[..., 2] * s, P[..., 1], P[..., 2] * c - P[..., 0] * s], -1)


def crease(P, T, deg=38, around=True):
    """Normales con arista viva donde dos caras forman más de `deg` grados. `around`: cuenta también las caras de los cuartos vecinos, para que no se note el corte."""
    G = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); keep = np.linalg.norm(G, axis=1) > 1e-9; T, G = T[keep], G[keep]; Q, H = [P[T].reshape(-1, 3)], [np.repeat(G, 3, 0)]
    if around: Q += [turnabout(Q[0], 1), turnabout(Q[0], -1)]; H += [turnabout(H[0], 1), turnabout(H[0], -1)]
    Q, H = np.concatenate(Q), np.concatenate(H); U = H / np.linalg.norm(H, axis=1, keepdims=True); _, who = np.unique(np.round(Q * 5e3).astype(np.int64), axis=0, return_inverse=True); who = who.ravel(); order = np.argsort(who, kind='stable'); start = np.searchsorted(who[order], np.arange(who.max() + 2))
    N = np.zeros((len(T) * 3, 3)); lim = np.cos(np.radians(deg))
    for c in range(len(N)): m = order[start[who[c]]:start[who[c] + 1]]; near = m[U[m] @ U[c] > lim]; N[c] = H[near].sum(0)
    N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12; K = np.concatenate([T.reshape(-1, 1), np.round(N * 500)], 1); _, first, inv = np.unique(K, axis=0, return_index=True, return_inverse=True); v = T.reshape(-1)[first]; return v, N[first], inv.reshape(-1, 3)


def ears(poly):
    """Triángulos de un contorno sin huecos, dado a izquierdas."""
    idx, out = list(range(len(poly))), []; P = [tuple(q) for q in poly]; area = lambda a, b, c: (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    while len(idx) > 3:
        for k in range(len(idx)):
            i, j, l = idx[k - 1], idx[k], idx[(k + 1) % len(idx)]; a, b, c = P[i], P[j], P[l]
            if area(a, b, c) > 1e-12 and not any(area(a, b, P[m]) >= 0 and area(b, c, P[m]) >= 0 and area(c, a, P[m]) >= 0 for m in idx if m not in (i, j, l)): out.append((i, j, l)); idx.pop(k); break
        else: raise ValueError('contorno cruzado')
    return out + [tuple(idx)]


def prism(poly, lo, hi, back=False):
    """Contorno (a, b) con grueso: la cara de delante mira a +z."""
    poly = list(poly) if sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(poly, poly[1:] + poly[:1])) > 0 else list(poly)[::-1]; n = len(poly); P = np.array([(a, b, hi) for a, b in poly] + [(a, b, lo) for a, b in poly], float); T = ears(poly); T = T + ([(c + n, b + n, a + n) for a, b, c in T] if back else [])
    for i in range(n): j = (i + 1) % n; T += [(i, i + n, j + n), (i, j + n, j)]
    return P, np.array(T)


def brick(lo, hi, faces='front left right top bottom'):
    x0, y0, z0 = lo; x1, y1, z1 = hi; P = np.array([(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1), (x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0)], float)
    Q = dict(front=(0, 1, 2, 3), right=(1, 5, 6, 2), left=(4, 0, 3, 7), top=(3, 2, 6, 7), bottom=(4, 5, 1, 0), back=(5, 4, 7, 6)); return P, np.array([t for k in faces.split() for a, b, c, d in [Q[k]] for t in ((a, b, c), (a, c, d))])


def lathe(prof, n, c=(0, 0, 0), a0=-np.pi / 4, a1=np.pi / 4, squash=None):
    """Lámina de revolución: filas = perfil (altura, radio), columnas = giro de a0 a a1. `squash`: radios (a lo ancho, hacia fuera) por fila en vez de uno."""
    t = np.linspace(a0, a1, n + 1); return np.array([[(c[0] + (q[1]) * np.sin(a), c[1] + q[0], c[2] + (q[2] if squash else q[1]) * np.cos(a)) for a in t] for q in prof], float)


def octo(table, angles=(-np.pi / 8, np.pi / 8, 3 * np.pi / 8)): return np.array([[(a / np.cos(np.pi / 8) * np.sin(t), y, a / np.cos(np.pi / 8) * np.cos(t)) for t in angles] for y, a in table], float)


def strip(path, w, h, z):
    """Moldura de sección trapezoidal que sigue un camino (x, y) por la pared z."""
    P = np.array(path, float); D = np.gradient(P, axis=0); D /= np.linalg.norm(D, axis=1, keepdims=True); S = np.stack([D[:, 1], -D[:, 0]], 1); return np.array([[(*(p + s * a), z + b) for a, b in ((-w, 0), (-w * .7, h), (w * .7, h), (w, 0))] for p, s in zip(P, S)])


PLATE = [(0, .80), (.46, .80), (.57, .955), (.44, .965), (.44, 1.08), (.35, 1.08), (.35, 1.40), (.20, 1.40), (.20, 1.62), (.165, 1.675), (.10, 1.69), (.04, 1.675), (0, 1.64)]
PLATE = [(x, y) for x, y in PLATE] + [(-x, y) for x, y in PLATE[::-1] if x]
ARCH = [(.395, 2.93), (.395, 4.0), (.395, 4.93), (.415, 5.02), (.435, 5.075), (.375, 5.115), (.325, 5.20), (.270, 5.30), (.252, 5.37), (.190, 5.40), (.110, 5.455), (.045, 5.53), (0, 5.63)]; ARCH = ARCH + [(-x, y) for x, y in ARCH[-2::-1]]
DROPS = [(.195, 10.72), (.255, 10.30), (.300, 9.92), (.345, 9.87), (.415, 9.90), (.455, 10.12), (.480, 10.72)]
PALM = [(-.30, 11.24), (.30, 11.24), (.33, 11.32), (.25, 11.42), (.20, 11.62), (.12, 11.74), (.055, 11.86), (0, 11.98), (-.055, 11.86), (-.12, 11.74), (-.20, 11.62), (-.25, 11.42), (-.33, 11.32)]
CORBEL = [(6.020, .10, .84), (6.050, .14, .87), (6.075, .15, .89), (6.110, .20, .97), (6.130, .215, 1.00), (6.155, .235, 1.045), (6.160, .255, 1.085), (6.340, .255, 1.085), (6.352, .245, 1.07)]
UPPER = [(1.630, .012, .020), (1.660, .070, .055), (1.700, .190, .115), (1.760, .340, .195), (1.820, .470, .255), (1.860, .555, .295), (1.868, .580, .312), (1.912, .585, .318), (1.926, .570, .305), (1.905, .525, .270), (1.898, .000, .000)]
LOWER = [(-.010, .025, .030), (.050, .070, .065), (.110, .110, .100), (.165, .130, .120), (.195, .180, .160), (.240, .320, .270), (.300, .460, .370), (.370, .565, .450), (.420, .600, .478),
         (.455, .612, .490), (.476, .598, .476), (.490, .575, .458), (.530, .600, .480), (.590, .655, .535), (.650, .710, .590), (.690, .738, .612), (.700, .752, .630), (.745, .754, .632),
         (.765, .740, .615), (.750, .700, .575), (.735, .000, .000)]


def mask(p):
    """La cabeza de león de cerámica por la que sale el agua a la copa."""
    x, y, z = p; a = np.abs(x); q = (a, y, z); d = box(p, (0, 4.86, .775), (.122, .188, .035), .01); d = smin(d, ell(q, (0, 4.875, .815), (.088, .115, .060)), .02); d = smin(d, ell(q, (0, 4.835, .865), (.030, .055, .040)), .02); d = smin(d, ell(q, (.048, 4.915, .860), (.034, .016, .022)), .012)
    d = smin(d, ell(q, (.034, 4.795, .860), (.034, .026, .030)), .012); d = cut(d, ell(q, (0, 4.755, .875), (.040, .022, .040)), .010); d = cut(d, ell(q, (.045, 4.885, .872), (.018, .011, .016)), .006)
    return studs(smin(d, ell(q, (0, 4.70, .815), (.055, .035, .045)), .02), p, .040, 231, .010, gain=step(.085, .105, np.maximum(a, np.abs(y - 4.86) * .62)))


# ---------- lo pintado de cada pieza ----------
def shaft_carve(P):
    x, y, z = P; a = np.abs(x); e = (x + z) * R2; t = (x - z) * R2; corner = e > 1.10; k = np.abs((y - WIDE[0] + .418) % .836 - .418)
    f = pearls(y, a - .560, .050, .014) + pearls(y, a - .748, .050, .016) * (z > .85) + scroll(y, a - .655, .052, .010) * (y > 3.17); f = np.where((a < .51) | (y > 10.58) | (y < 3.17), 0, f); star = .010 * bloom(t, (y - WIDE[0] + .418) % .836 - .418, .080) - .006 * step(.088, .094, np.maximum(np.abs(t), k))
    return np.where(corner, np.where(k < .105, star, 0) + pearls(y, np.abs(t) - .112, .045, .010), f)


def shaft_tone(c, P, q, cloud, veil):
    x, y, z = P; e, t = (x + z) * R2, (x - z) * R2; k = np.abs((y - WIDE[0] + .418) % .836 - .418); tile = (e > 1.10) & (np.abs(t) < .098) & (k > .108) & (y > 3.2) & (y < 10.35)
    m = tiled(c, t + .098, (y - WIDE[0] - .108) % .836, .2067, WINE, 311, .004); m = np.where((np.abs(t) > .092)[:, None], mix(m, DIRT, .5), m); c = np.where(tile[:, None], m, c)
    s = star8(x, y - STAR_Y, .265); return np.where(((z < .82) & (s > 0))[:, None], mix(WINE * 1.35, WINE * .8, step(.012, 0, np.minimum(s, np.abs(np.abs(star8(x, y - STAR_Y, .10, .9))))) * .8), c)


def wall_carve(P):
    x, y, z = P; a = np.abs(x); e, t = (x + z) * R2, (x - z) * R2; face = (z > 1.47) & (a < .78); leaf = scroll(a - .13, y - .105, .098, .030) * step(.76, .70, a) * step(.12, .16, a)
    f = np.where((y > .72) & (y < 1.93), pearls(y, a - .578, .032, .014), 0) + leaf - .02 * ((a < .562) & (y > .74) & (y < 1.915)); u = np.abs(t)
    panel = pearls(y, u - .33, .036, .013) * ((y > .20) & (y < 1.86)) + pearls(t, np.abs(y - 1.03) - .83, .036, .013) * (u < .335) + pearls(y, u - .075, .036, .011) * ((y > .42) & (y < 1.62)) + pearls(t, np.abs(y - 1.02) - .60, .036, .011) * (u < .08); return np.where(face, f, np.where(e > 1.5, panel, 0))


def wall_tone(c, P, q, cloud, veil):
    x, y, z = P; a = np.abs(x); e, t = (x + z) * R2, (x - z) * R2; tile = (z > 1.47) & (a < .562) & (y > .74) & (y < 1.915); m = tiled(c, x + .6, y - .745, .150, PLUM, 321); c = np.where(tile[:, None], m, c)
    return np.where(((e > 1.55) & (np.abs(t) < .062) & (y > .44) & (y < 1.60))[:, None], tiled(c, t + .062, y - .44, .124, WINE * .8, 325), c)


def ledge_carve(P):
    x, y, z = P; q = fold(P); t = np.where((x + z) * R2 > q[2] * 1.045, (x - z) * R2, q[0]); return pearls(t, y - 2.160, .034, .013) + pearls(t, y - 2.262, .034, .012) + scroll(t, y - 2.420, .036, .012) + .010 * bloom((t / .066 - np.floor(t / .066) - .5) * .066, y - 2.322, .030)


def band_carve(P):
    x, y, z = P; q = fold(P); on = np.where((q[2] >= (np.abs(q[0]) + q[2]) * R2), q[0], (np.abs(q[0]) - q[2]) * R2); v = y - 11.025
    return scroll(on, v, .066, .014) * (np.abs(on) < .335) + pearls(on, np.abs(v) - .078, .030, .010) + .012 * ((np.abs(on) > .37) & (np.abs(v) < .070) & (np.sin(on * 2 * np.pi / .052) * np.sin(v * 2 * np.pi / .07) > 0))


def melon(P):
    x, y, z = P; th = np.arctan2(x, z) * 16 / (2 * np.pi); a = np.abs(th - np.floor(th) - .5) * 2; body = step(12.12, 12.2, y) * step(12.64, 12.58, y); gem = step(.055, .040, np.abs((a - 0) * .10) + np.abs(y - 12.47) * .62); fringe = step(12.80, 12.84, y) * step(13.02, 12.96, y)
    return .035 * np.sqrt(np.clip(1 - a * a, 0, 1)) * body - .010 * gem * body + .012 * np.abs(np.sin(np.arctan2(x, z) * 26)) * fringe + .008 * np.abs(np.sin(np.arctan2(x, z) * 18)) * step(13.70, 13.74, y) * step(13.92, 13.9, y) + .008 * np.abs(np.sin(np.arctan2(x, z) * 10)) * step(14.4, 14.44, y) * step(14.56, 14.54, y)


def gadroon(n, z0, top, low): return lambda P: .022 * np.sqrt(np.abs(np.sin(np.arctan2(P[0], (P[2] - z0) * 1.6) * n))) * step(top, top - .02, P[1]) * step(low - .01, low, P[1])


def lower_carve(P): x, y, z = P; t = np.arctan2(x, (z - 1.47) * 1.25); return .016 * np.sqrt(np.abs(np.sin(t * 11))) * step(.40, .37, y) * step(.17, .20, y) + pearls(t * .6, y - .487, .030, .012) + .010 * np.abs(np.sin(t * 5)) * step(.17, .15, y)


def outline(u, v, poly):
    """Distancia de cada punto al contorno (sin signo)."""
    d = np.full(np.shape(u), 9.0, F)
    for (ax, ay), (bx, by) in zip(poly, poly[1:] + poly[:1]): L = (bx - ax) ** 2 + (by - ay) ** 2 + 1e-9; k = np.clip(((u - ax) * (bx - ax) + (v - ay) * (by - ay)) / L, 0, 1); d = np.minimum(d, np.hypot(u - ax - k * (bx - ax), v - ay - k * (by - ay)))
    return d


def spiral(u, v, r, side=1, turns=1.6): q = np.hypot(u, v) / r; return step(1.03, .93, q) * (.35 + .65 * (.5 + .5 * np.cos(np.arctan2(v, u * side) - 2 * np.pi * turns * q))) + .3 * step(.22, .12, q)


def motif(P):
    """La placa calada: un jarrón entre dos pájaros de cola larga, con estrellas y roleos, y una voluta doble arriba. Devuelve cuánto sobresale; 0, el hueco."""
    x, y = P[0], P[1]; a = np.abs(x)
    seg = lambda ax, ay, bx, by, w: step(w, w * .5, np.hypot(a - ax - np.clip(((a - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2), 0, 1) * (bx - ax), y - ay - np.clip(((a - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2), 0, 1) * (by - ay)))
    oval = lambda cx, cy, rx, ry: step(1.05, .75, np.hypot((a - cx) / rx, (y - cy) / ry)); ring = lambda cx, cy, r, w: step(w, w * .5, np.abs(np.hypot(a - cx, y - cy) - r))
    parts = [spiral(a - .098, y - 1.590, .090), oval(0, 1.110, .130, .095), oval(0, 1.225, .085, .022), seg(.0, 1.21, .0, 1.38, .040), oval(0, 1.400, .075, .020), oval(0, 1.000, .055, .040), oval(0, 1.480, .030, .050)]
    parts += [oval(.195, 1.115, .085, .062), seg(.235, 1.150, .275, 1.225, .030), oval(.262, 1.262, .040, .030), seg(.225, 1.285, .200, 1.300, .014), step(0, .006, star8(a - .115, y - 1.270, .052, .42)), spiral(a - .085, y - 1.455, .066, -1), spiral(a - .060, y - .900, .066), spiral(a - .150, y - 1.345, .042), spiral(a - .165, y - .985, .040, -1), ring(.055, 1.535, .030, .012)]
    m = 0 * a
    for q in parts: m = np.maximum(m, q)
    for k in range(3): m = np.maximum(m, seg(.150 + .02 * k, 1.075 - .035 * k, .300 + .035 * k, .905 - .028 * k, .016)); m = np.maximum(m, seg(.300 + .035 * k, .905 - .028 * k, .47 - .01 * k, .925 - .030 * k, .014))
    return m


def plate_carve(P): d = outline(P[0], P[1], PLATE); return np.where(d < .078, .010 * np.abs(np.cos(d * np.pi / .026)) + .008, .022 * motif(P))


def plate_tone(c, P, q, cloud, veil):
    d = outline(P[0], P[1], PLATE); low = np.where((d < .078) | (P[2] < 1.52), 1, motif(P)); c = mix(c, lin((224, 184, 104)), step(.05, .10, d) * step(1.60, 1.35, P[1]) * (.55 + .4 * veil)); return mix(c, lin((44, 32, 26)), step(.30, .10, low) * .92)


def drop_carve(P): x, y, z = P; a = np.abs(x); v = (y - 9.87) / .85; mid = np.interp(y, [9.87, 10.72], [.375, .335]).astype(F); w = np.interp(y, [9.87, 10.72], [.055, .135]).astype(F); return .030 * np.clip(scroll(y, (a - mid) * .105 / w, .105, 1.0) + .7 * step(.80, .90, outline(a, y, DROPS) * -20 + 1.4), 0, 1)


def drop_tone(c, P, q, cloud, veil): return mix(c, lin((70, 60, 50)), step(.010, .004, drop_carve(P)) * (np.abs(q[2]) > .5) * .85)


def palm_carve(P): x, y, z = P; a = np.abs(x); return .018 * np.maximum(np.maximum(spiral(a - .105, y - 11.36, .095), spiral(a - .070, y - 11.54, .070, -1)), np.maximum(spiral(a - .240, y - 11.325, .070, -1), step(.030, .012, a) * (y > 11.6)))


def palm_tone(c, P, q, cloud, veil): return mix(c, lin((150, 136, 112)), step(.006, .002, palm_carve(P)) * (outline(P[0], P[1], PALM) > .03) * .7)


def soot(c, P, q, cloud, veil):
    """Arriba la piedra está más gris: el hollín se queda en los vuelos y por debajo."""
    return mix(c, lin((128, 116, 96)), np.clip(.10 + .55 * step(.1, -.7, q[1]) + .35 * step(.45, .75, cloud) * step(.5, .1, np.abs(q[1])), 0, 1))


def roll_carve(P): u, y, v = fold(P, .5); return .016 * spiral(v - 1.138, y - 11.39, .155, 1, 2.0) * (np.abs(u) > .27) + .008 * bloom(((np.arctan2(y - 11.39, v - 1.138) * 2.2) % 1 - .5) * .10, u, .055, 4) * (np.abs(u) < .10)


def cup_tone(c, P, q, cloud, veil):
    x, y, z = P; c = mix(c, lin((226, 178, 92)), step(3.62, 3.2, y) * streaks(np.arctan2(x, z - 1.212) * .3, y, 331, .05, .8) * .75); return np.where((((y > 3.283) & (y < 3.337)) | ((y > 2.873) & (y < 2.937)))[:, None], WINE * .55, c)


def rope_tone(c, P, q, cloud, veil): y = P[1]; c = mix(c, lin((214, 150, 84)), .55 + .3 * veil); c = mix(c, PALE, step(-.16, -.10, y) * .55 * step(.35, .6, cloud)); return mix(c, lin((120, 74, 44)), step(-.26, -.32, y) * .6)


def bowl_tone(c, P, q, cloud, veil):
    x, y, z = P; t = np.arctan2(x, z) * 4.1; c = mix(c, lin((208, 158, 92)), .80); c = mix(c, lin((178, 106, 56)), step(.50, .76, fbm(t * 1.1, y * 1.3, 0 * y, 4, 341)) * .60); lime = streaks(t, y, 342, .13, 1.6)
    c = mix(c, lin((224, 204, 146)), lime * .60); c = mix(c, lin((200, 198, 150)), step(-.95, -.30, y + .35 * (cloud - .5)) * .65)
    return mix(c, lin((96, 78, 50)), step(-1.22, -1.40, y + .10 * (veil - .5)) * .6)


def slab_carve(P): u, y, v = fold(P, .5); t = np.where(v > 3.74, u, v); return scroll(t, y + .092, .046, .014) + pearls(t, y + .030, .030, .010)


# ---------- el fichero del juego ----------
BOOK = []                                                                                          # las pinturas, en el orden en que las pide `build`: cada proceso se hace las suyas y las llama por su número


def brush(job):
    if not BOOK: build(None)
    k, p, n = job; return BOOK[k](p, n)


def build(path, coarse=1.0, size=(2048, 1024), skip=(), pool=None):
    """Monta el cuarto que se repite y las cuatro mujeres, lo pinta y lo escribe. Sin `path`, solo apunta las pinturas en BOOK."""
    from bake import Model, simplify
    from sculpt import mesh
    import time
    BOOK.clear(); M = Model(); t0 = time.time(); say = lambda name, n: print(f'{name:12s}{n:6d} triángulos {time.time() - t0:6.1f} s', flush=True)

    def split(name, P, N, T, density, paint, frame=0.0):
        """Reparte una pieza en láminas según hacia dónde mira cada cara, en los ejes de su cara o de su esquina."""
        def key(C, G): a = np.abs(turnabout(G, -frame)); g = turnabout(G, -frame); k = a.argmax(1); return k * 2 + (g[np.arange(len(g)), k] < 0)
        def project(c, V, C): V = turnabout(V, -frame); return np.stack([(-V[:, 2], V[:, 2], V[:, 0], V[:, 0], V[:, 0], -V[:, 0])[c], V[:, 2] * (1 if c == 2 else -1) if c in (2, 3) else -V[:, 1]], 1)
        BOOK.append(paint)
        if path: M.split(name + ':', P, N, T, key, project, density, paint, depth=lambda c, V: turnabout(V, -frame)[:, c // 2] * (1 - 2 * (c % 2)))

    def solid(name, PT, density, paint, frame=0.0, deg=38, place=None):
        if not path: return split(name, *[None] * 3, density, paint)
        P, T = PT; P = turnabout(P if place is None else place(P), frame); v, N, T = crease(P, np.asarray(T), deg, False); split(name, P[v], N, T, density, paint, frame); say(name, len(T))

    def sheet(name, G, density, paint, deg=38):
        """Lámina dada por filas (de abajo arriba) y columnas (de izquierda a derecha, vista desde fuera), desenrollada en la textura."""
        BOOK.append(paint)
        if not path: return
        m, n = G.shape[:2]; P = G.reshape(-1, 3); u = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(G, axis=1), axis=2).max(0))]); w = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(G, axis=0), axis=2).max(1))])
        T = np.array([t for i in range(m - 1) for j in range(n - 1) for a in [i * n + j] for t in ((a, a + 1, a + n + 1), (a, a + n + 1, a + n))]); uv = np.stack([np.tile(u, m), -np.repeat(w, n)], 1); v, N, T = crease(P, T, deg); M.add(name, P[v], N, T, uv[v], density, paint); say(name, len(T))

    def wheel(name, prof, n, c, density, paint, frame=0.0, deg=38, axis=None):
        G = lathe(prof, n, (0, 0, 0), 0, 2 * np.pi); G[:, -1] = G[:, 0]; m = n + 1; T = np.array([t for i in range(len(prof) - 1) for j in range(n) for a in [i * m + j] for t in ((a, a + 1, a + m + 1), (a, a + m + 1, a + m))])
        P = G.reshape(-1, 3); solid(name, ((P if axis is None else P[:, axis]) + np.array(c), T), density, paint, frame, deg)

    def carved(name, f, lo, hi, cell, tris, density, paint, frame=0.0, error=0.012, hide=scene):
        """Una pieza esculpida: malla, aligerada, en láminas y pintada. Se quita lo que queda metido dentro de otra."""
        if name in skip: return
        if not path: return split(name, *[None] * 3, density, paint)
        V, T = mesh(f, lo, hi, cell * coarse, 16, pool); print(f'  malla de {name}: {len(T)} triángulos {time.time() - t0:.1f} s', flush=True); V, T = simplify(V, T, int(tris / coarse), error); n = normals(f, (V[:, 0], V[:, 1], V[:, 2]), cell * 0.8).T; V, n = turnabout(V, frame), turnabout(n, frame)
        q = (V + n * 0.004).astype(F); hid = hide((q[:, 0], q[:, 1], q[:, 2])) < -0.008; T = T[~hid[T].all(1)]; used = np.unique(T); m = np.full(len(V), -1, np.int64); m[used] = np.arange(len(used)); split(name, V[used], n[used], m[T], density, paint, frame); say(name, len(T))

    # la columna: una cara y su esquina, de un golpe
    half = SHAFT; plan = [(-x, z) for x, z in half[::-1]] + half + [(.900, .725)]
    def level(y, o): return [(x + np.sign(x) * (o if x == .900 else .414 * o if abs(x) >= .7 else 0), y, z + (.414 * o if x == .900 else o if z > .8 else 0)) for x, z in plan]
    rise = [(2.845, .080), (2.920, .080), (2.928, .055), (3.020, .055), (3.030, .030), (3.140, .030), (3.170, 0), (5.2, 0), (7.4, 0), (9.6, 0), (10.590, 0), (10.592, -.055), (10.800, -.055)]
    low = lambda P: step(4.3, 3.2, P[1]) * (.25 + .75 * step(.55, .25, np.abs(P[0]))) * .95
    sheet('fuste', np.array([level(y, o) for y, o in rise]), 118, stone(carve=shaft_carve, tone=shaft_tone, wet=low))
    for k, y in enumerate(WIDE): solid(f'taco{k}', brick((-.105, y - .104, 1.13), (.105, y + .104, 1.166), 'front left right top bottom'), 118, stone(carve=shaft_carve), .5)
    solid('fondo', brick((-.50, 2.04, .70), (.50, 2.87, .75), 'front'), 60, stone(wet=.9))
    sheet('arco', strip(ARCH, .048, .042, .75), 118, stone(carve=lambda P: .010 * np.abs(np.sin(outline(np.abs(P[0]), P[1], ARCH[:13] + ARCH[11::-1]) * np.pi / .032)), wet=low))
    carved('mascaron', mask, (-.16, 4.62, .74), (.16, 5.08, .93), .0085, 330, 150, stone(mask, dark=.1, tone=lambda c, P, q, cloud, veil: mix(BRONZE, lin((150, 110, 96)), step(.80, 1.0, q[1] * .5 + q[2] * .6 + .25 * veil) * .8)))
    corb = np.array([[(-w, y, .75), (-w, y, z), (w, y, z), (w, y, .75)] for y, w, z in CORBEL])
    sheet('mensula', corb, 118, stone(carve=lambda P: scroll(P[0], P[1] - 6.25, .055, .014) * (P[2] > 1.08) * (np.abs(P[0]) < .215) + pearls(P[0], np.abs(P[1] - 6.25) - .075, .030, .010) * (P[2] > 1.08) + pearls(P[1], np.abs(P[0]) - .238, .030, .010) * (P[2] > 1.08)))
    solid('repisa', brick((-.245, 6.30, .75), (.245, 6.352, 1.07), 'top'), 70, stone())
    wheel('gota', [(5.69, .001), (5.705, .016), (5.735, .020), (5.76, .042), (5.85, .088), (5.94, .106), (5.975, .100), (6.00, .068), (6.05, .066)], 12, (0, 0, .895), 100, stone(carve=lambda P: .010 * np.abs(np.sin(np.arctan2(P[0], P[2] - .895) * 6)) * step(5.99, 5.96, P[1]) * step(5.74, 5.77, P[1])))
    for s in (1, -1): solid('colgante' + '-+'[s > 0], prism([(s * x, y) for x, y in DROPS], .745, .800), 125, stone(carve=drop_carve, tone=drop_tone))
    sheet('concha_c', lathe([(10.665, .03, .03), (10.685, .12, .08), (10.725, .20, .13), (10.772, .25, .165), (10.790, .25, .165)], 10, (0, 0, .76), -np.pi / 2, np.pi / 2, True), 100, stone(carve=lambda P: .014 * np.abs(np.sin(np.arctan2(P[0], P[2] - .76) * 7))))

    # cornisa, tejado con volutas y remate torneado
    sheet('cornisa', octo(CORNICE), 105, stone(carve=band_carve, dark=.3, tone=soot))
    for k, name in ((0, 'tabla'), (.5, 'tabla_e')): solid(name, brick((-.364, 10.944, 1.0), (.364, 11.108, 1.030), 'front left right top bottom'), 118, stone(carve=band_carve, tone=soot), k)
    t = np.linspace(-np.pi / 4, np.pi / 4, 9); tent = []
    for y, a in ROOF: w = step(11.75, 11.3, y); oct_ = a / np.cos((t + np.pi / 8) % (np.pi / 4) - np.pi / 8); r_ = a * 1.03 * (1 - w) + oct_ * w; tent.append(np.stack([r_ * np.sin(t), np.full(9, y), r_ * np.cos(t)], 1))
    sheet('tejado', np.array(tent), 60, stone(dark=.15), 30); G = lathe(FINIAL, 8); lobe = 1 - .10 * (np.arange(9) % 2 == 0)[None] * (step(12.14, 12.22, G[..., 1]) * step(12.63, 12.57, G[..., 1])); G[..., 0] *= lobe; G[..., 2] *= lobe; sheet('remate', G, 75, stone(carve=melon, tone=soot), 34)
    roll = [(-.300, .001), (-.300, .150), (-.292, .165), (-.10, .165), (-.09, .180), (.09, .180), (.10, .165), (.292, .165), (.300, .150), (.300, .001)]; wheel('voluta', roll, 12, (0, 11.390, 1.138), 105, stone(carve=roll_carve), .5, axis=[1, 2, 0])
    wheel('pinaculo', PINNACLE, 8, (0, 0, .964), 80, stone(dark=.1), .5, deg=50); lean = lambda P: np.stack([P[:, 0], P[:, 1], P[:, 2] - .34 * (P[:, 1] - 11.24)], 1)
    solid('palmeta', prism(PALM, .93, .985, True), 118, stone(carve=palm_carve, tone=palm_tone), place=lean)

    # pedestal: paredes, cornisa y talud, con la hornacina de la copa
    damp = lambda P: step(1.6, -.1, P[1]) * .75 + .25 * step(.7, .4, np.abs(P[0])) * (P[2] > 1.4); sheet('pared', np.array([[(-.777, y, 1.486), (-.60, y, 1.486), (.60, y, 1.486), (.777, y, 1.486), (1.486, y, .777)] for y in (-.18, .8, 2.050)]), 112, stone(carve=wall_carve, tone=wall_tone, wet=damp))
    edge = lambda table: np.array([[(.460, y, a), (a * .5231, y, a), (a, y, a * .5231), (a, y, .460)] for y, a in table]); sheet('imposta', edge(PEDESTAL[1:]), 112, stone(carve=ledge_carve, wet=.25)); sheet('talud', edge(SLOPE + [(2.862, .93)]), 60, stone(wet=.15, dark=.12), 25)
    side = [(1.643, 1.94), (1.643, 2.61), (1.500, 2.615), (1.440, 2.605), (1.335, 2.670), (1.240, 2.730), (1.140, 2.812), (1.000, 2.880), (.750, 2.880), (.750, 1.94)]; jamb = stone(carve=lambda P: scroll(P[1], np.abs(P[0]) - .409, .045, .012) * (P[2] > 1.63) * (P[1] < 2.58), wet=.35)
    for x in (.350, -.467): solid('jamba' + '-+'[x > 0], prism([(-z, y) for z, y in side], x, x + .117, True), 100, jamb, place=lambda P: np.stack([P[:, 2], P[:, 1], -P[:, 0]], 1))
    solid('alfeizar', brick((-.36, 1.94, .75), (.36, 2.06, 1.643), 'front top bottom'), 100, stone(carve=lambda P: scroll(P[0], P[1] - 2.0, .045, .012) * (P[2] > 1.63), wet=.7))
    solid('dado', brick((-.150, 2.06, 1.062), (.150, 2.240, 1.362), 'front left right top'), 110, stone(carve=lambda P: .010 * (np.sin((P[0] + P[1]) * 2 * np.pi / .055) * np.sin((P[0] - P[1]) * 2 * np.pi / .055) > 0) * (np.abs(P[1] - 2.145) < .07), wet=.4))
    wheel('copa', CUP, 14, (0, 0, 1.212), 105, stone(carve=lambda P: .010 * np.abs(np.sin(np.arctan2(P[0], P[2] - 1.212) * 8)) * step(3.58, 3.61, P[1]) + .010 * step(.022, .010, np.abs(np.hypot(np.arctan2(P[0], P[2] - 1.212) * .165 * 1.9, (P[1] - 3.09) * .8) - .085)) * (P[2] > 1.3), tone=cup_tone, wet=.35))
    sheet('pila_alta', lathe(UPPER, 16, (0, 0, 1.45), -np.pi / 2, np.pi / 2, True), 100, stone(carve=gadroon(9, 1.45, 1.86, 1.64), wet=.35, tone=lambda c, P, q, cloud, veil: np.where(((P[1] < 1.912) & (q[1] > .9) & (np.hypot(P[0] / .53, (P[2] - 1.45) / .28) < 1))[:, None], lin((196, 188, 140)), c)))
    solid('placa', prism(PLATE, 1.44, 1.530), 150, stone(carve=plate_carve, tone=plate_tone)); sheet('pila_baja', lathe(LOWER, 18, (0, 0, 1.47), -np.pi / 2, np.pi / 2, True), 100, stone(carve=lower_carve, wet=lambda P: .75 + .35 * step(.72, .1, P[1]), tone=lambda c, P, q, cloud, veil: mix(c, lin((222, 160, 74)), .55)))

    # la taza: suelo, losas, cordón de gallones y pared
    t = np.linspace(-np.pi / 4, np.pi / 4, 31); R_ = rim(t); ring = lambda r, y: np.stack([r * np.sin(t), np.full(len(t), y), r * np.cos(t)], 1); sheet('suelo', np.array([ring(R_ - .12, -.17), ring(np.full(31, 1.35), -.17)]), 34, stone(wet=1.0, tone=lambda c, P, q, cloud, veil: mix(c, lin((186, 176, 128)), .6)))
    solid('losa', brick((-.542, -.17, 1.20), (.542, 0, 3.756), 'front left right top'), 90, stone(carve=slab_carve, wet=.8, tone=lambda c, P, q, cloud, veil: mix(c, lin((206, 138, 78)), .35)), .5)
    if 'cordon' not in skip:
        s_ = np.linspace(-np.pi / 4, np.pi / 4, 721); C = np.stack([(rim(s_) - .105) * np.sin(s_), (rim(s_) - .105) * np.cos(s_)], 1); L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(C, axis=0), axis=1))]); n = round(L[-1] / .245); per, sides = 5, 7; rows = []
        for i in range(n * per + 1):
            u = i / per; c = np.array([np.interp(u / n * L[-1], L, C[:, a]) for a in (0, 1)]); d = np.array([np.interp((u + .1) / n * L[-1], L, C[:, a]) - np.interp((u - .1) / n * L[-1], L, C[:, a]) for a in (0, 1)])
            d /= np.linalg.norm(d) + 1e-9; out_ = np.array([-d[1], d[0]]) * -1; out_ = out_ if out_ @ c > 0 else -out_; fat = .062 + .058 * abs(np.sin(u * np.pi)) ** .6
            rows.append([(c[0] + out_[0] * fat * np.cos(a) * 1.0 + d[0] * .060 * np.sin(a), -.195 + fat * np.sin(a), c[1] + out_[1] * fat * np.cos(a) + d[1] * .060 * np.sin(a)) for a in np.linspace(-2.2, 2.9, sides)])
        G = np.array(rows).transpose(1, 0, 2); sheet('cordon', G, 80, stone(tone=rope_tone, wet=.8), 80)
    wall = [(-1.62, .05), (-1.30, .035), (-1.00, .010), (-.70, .0), (-.45, .012), (-.30, .045), (-.24, .070)]; sheet('taza', np.array([ring(R_ - WALL - .06 + o, y) for y, o in wall]), 72, stone(tone=bowl_tone, wet=.9), 45)

    # el caballo, con su losa de olas
    span = lambda f: lambda p: f(fold(p, .5)); H = span(horse)
    bronze = lambda c, P, q, cloud, veil: np.where((ell(fold(P, .5), (-.075, 2.02, 3.42), (.21, .20, .10)) < 0)[:, None] & (np.abs(bird(fold(P, .5))) < .012)[:, None], mix(BRONZE, lin((140, 92, 66)), veil), mix(c, lin((214, 164, 98)), step(.75, .05, P[1] + .3 * (cloud - .5)) * .55))
    for k, f in enumerate(LADIES):
        n0 = len(M.charts); here = lambda P, f=f, k=k: f(fold_to(P, k)); both = lambda P, here=here: np.minimum(scene(P), here(P))
        starry = lambda c, P, q, cloud, veil, k=k: c if k != 2 else mix(c, PALE * 1.1, step(-.004, .004, star8(((fold_to(P, k)[0] / .15) % 1 - .5) * .15, ((P[1] / .17 + .5 * (np.floor(fold_to(P, k)[0] / .15) % 2)) % 1 - .5) * .17, .040)) * (P[1] < 8.3) * (P[1] > 6.8) * .6)
        carved(f'mujer{k}', f, (-.53, 6.40, .74), (.53, 9.90, 1.24), .0115, 2100, 120, stone(here, world=both, tone=starry, dark=.34), k, .006, lambda P, k=k: box(fold_to(P, k), (0, 8, 0), (2, 4, .748)))
        for c in M.charts[n0:]: c['once'] = True
    carved('caballo', horse, (-.66, -.03, 1.62), (.72, 4.08, 3.72), .0125, 7600, 125, stone(H, carve=curls, wet=lambda P: .12 + .55 * step(1.3, .2, P[1]), tone=bronze, dark=.34), .5, .006)
    if not path: return
    for _ in range(40):                                                                            # todo a la misma escala, la mayor que quepa
        try: M.pack(*size); break
        except SystemExit:
            for c in M.charts: c['density'] *= 0.97
    print('escala', round([c for c in M.charts if c['name'] == 'fuste'][0]['density'] / 118, 3), '|', sum(len(c['T']) for c in M.charts), 'triángulos en el cuarto'); number = {id(q): k for k, q in enumerate(BOOK)}
    def run(q, p, n): return np.concatenate(pool.map(brush, [(number[id(q)], p[i:i + 6000], n[i:i + 6000]) for i in range(0, len(p), 6000)], 1)) if pool else np.concatenate([q(p[i:i + 60000], n[i:i + 60000]) for i in range(0, len(p), 60000)])
    img = M.bake(run); print('pintado', round(time.time() - t0, 1), 's')
    for c in M.charts: c['P'][:, 1] += LIFT
    M.write(path, img, quality=84, compress=True, turns=True); return img


LIFT = 1.36                                                                                        # las losas de los caballos quedan a esta altura sobre el agua del vaso


if __name__ == '__main__':
    import os, sys, time
    from multiprocessing import Pool
    from bake import ROOT
    t0 = time.time(); dest = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'public/world/monuments/luceros.glb'); skip = sys.argv[3].split(',') if len(sys.argv) > 3 else ()
    with Pool(16) as pool: img = build(dest, float(sys.argv[2]) if len(sys.argv) > 2 else 1.0, skip=skip, pool=pool)
    if len(sys.argv) > 1: img.save(dest[:-4] + '.png')
    print(round(time.time() - t0, 1), 's')
