"""Fuente de la Aguadora, en la plaza de Gabriel Miró (Vicente Bañuls, 1918): una joven inclina su cántaro sobre un pilar con azulejos; en los costados, dos niños con cola de pez
sostienen una concha; detrás, otro abraza un pato; y delante, un fauno monta un pez. Medidas en metros sacadas de una foto: y = altura sobre el agua, +z = el frente (hacia donde cae el chorro),
+x = la izquierda de la joven. Hormigón modelado, blanco donde le da la lluvia y ocre donde corre el agua."""
import numpy as np
from sculpt import F, ell, cap, chain, box, smin, smax, cut, turn, step, noise, fbm, normals, shade

def curve(points, width):
    """Tabla fina y sin esquinas a partir de unos pocos puntos: la primera columna es la entrada."""
    points = np.array(points, F); t = np.linspace(points[0, 0], points[-1, 0], 800); k = max(1, int(width / (t[1] - t[0]))); w = np.hanning(2 * k + 1); w /= w.sum()
    return np.stack([t] + [np.convolve(np.pad(np.interp(t, points[:, 0], c), k, mode='edge'), w, 'valid') for c in points[:, 1:].T], 1).astype(F)


def bend(*pts, n=5):
    """Curva suave por varios puntos (x, y, z, radio), para `chain`: brazos, asas y colas sin codos."""
    P = np.array([pts[0], *pts, pts[-1]], float); out = []
    for a, b, c, d in zip(P, P[1:], P[2:], P[3:]):
        for t in np.arange(n) / n: out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return [tuple(q) for q in out] + [tuple(P[-1])]


def within(p, c, r, f, m=0.10):
    """Calcula la pieza f solo en los puntos a menos de r de c (que la contiene con un margen m); más lejos basta con una distancia por lo bajo. Es lo que hace llevadero el conjunto."""
    p = [np.asarray(v, F) for v in np.broadcast_arrays(*p)]; q = np.sqrt((p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2) - r; d = (q + m).astype(F); k = q < 0
    if k.any(): d[k] = f(tuple(v[k] for v in p))
    return d


def buds(x, y, z, size, seed):
    """Bultos redondos apretados (flores, uvas, piedras): 1 en el centro de cada uno, 0 donde se juntan."""
    x, y, z = x / size, y / size, z / size; i, j, k = np.floor(x), np.floor(y), np.floor(z); best = np.full(np.shape(x), 9.0, F)
    for a in (-1, 0, 1):
        for b in (-1, 0, 1):
            for c in (-1, 0, 1):
                I, J, K = i + a, j + b, k + c; h = [noise(I + 0.0, J + 0.0, K + 0.0, seed + s) for s in range(3)]
                best = np.minimum(best, (I + 0.2 + 0.6 * h[0] - x) ** 2 + (J + 0.2 + 0.6 * h[1] - y) ** 2 + (K + 0.2 + 0.6 * h[2] - z) ** 2)
    return np.sqrt(np.clip(1 - best / 0.62, 0, 1))


# ---------- la joven ----------
HAND = (0.10, 4.50)                                                                                # z, y de la mano que recoge la falda: de ahí salen los pliegues
SKIRT = curve([(3.45, 0.205, -0.275, 0.245), (3.55, 0.218, -0.285, 0.240), (3.65, 0.222, -0.275, 0.230), (3.76, 0.215, -0.245, 0.218), (3.86, 0.196, -0.215, 0.207), (3.96, 0.172, -0.205, 0.200), (4.06, 0.160, -0.195, 0.193),
               (4.16, 0.166, -0.180, 0.186), (4.26, 0.186, -0.120, 0.178), (4.36, 0.200, -0.045, 0.168), (4.44, 0.208, 0.000, 0.152), (4.56, 0.210, 0.030, 0.125)], 0.06)      # altura, frente, espalda y medio ancho
FAN = curve([(-90, 0), (-62, 0.2), (-52, 1.0), (-44, -0.8), (-36, 0.9), (-30, -0.9), (-24, 0.7), (-20.5, -0.9), (-16.5, 1.5), (-12.5, -0.8), (-8, 0.5), (-2, -0.5), (6, 0.8), (13, -0.6), (22, 0.3), (40, 0)], 1.7)      # pliegues del lado de la mano: ángulo y relieve


def skirt(p):
    x, y, z = p
    fr, bk, hw = (np.interp(y, SKIRT[:, 0], SKIRT[:, i]).astype(F) for i in (1, 2, 3))
    zc, a = (fr + bk) / 2, (fr - bk) / 2; X, Z = x / hw, (z - zc) / a; rho = np.sqrt(X * X + Z * Z) + 1e-6; skin = step(0.45, 0.85, rho)
    th = np.arctan2(X, Z); far = np.hypot(z - HAND[0], y - HAND[1]); w = noise(x * 7, y * 5, z * 7, 11) - 0.5
    near = np.interp(np.degrees(np.arctan2(z - HAND[0], np.maximum(HAND[1] - y, 0.02))) + 9 * w * step(0.15, 0.6, far), FAN[:, 0], FAN[:, 1]).astype(F) * (0.020 * step(0.02, 0.30, far) + 0.018 * step(0.30, 0.85, far)) * (0.8 + 0.8 * (noise(x * 4, y * 4, z * 4, 12) - 0.3))
    t = th * 5.5 + 0.9 * np.sin(th * 2 + 1.0) + (4.5 - y) * 0.8 + 1.2 * w; drop = step(4.45, 3.65, y)
    rest = (np.sqrt(np.sin(t) ** 2 + 0.02) - 0.55) * (0.005 + 0.034 * drop) * (0.75 + 0.35 * np.sin(th * 3 + 0.5))
    side = step(-0.10, -0.60, X)                                                                    # a la derecha mandan los pliegues de la mano
    d = (rho - 1) * np.minimum(a, hw) - (near * side + rest * (1 - side)) * skin
    # el rebujo de tela que cae por detrás desde la mano: tres vuelos anchos que acaban en pico
    for q in RUCK: d = smin(d, chain(p, q), 0.075)
    hem = 3.505 + 0.075 * step(-0.05, 0.20, z) + 0.015 * np.sin(t * 2) * (1 - side)
    return smax(smax(d * 0.75, hem - y, 0.012), y - HAND[1] - 0.15 * (z - 0.10), 0.03)


RUCK = [bend((-0.150, 4.45, 0.060, .020), (-0.145, 4.33, -0.060, .042), (-0.120, 4.235, -0.155, .040), (-0.100, 4.175, -0.240, .016)), bend((-0.155, 4.28, -0.040, .030), (-0.135, 4.10, -0.140, .046), (-0.110, 3.985, -0.250, .016)),
        bend((-0.155, 4.00, -0.110, .030), (-0.125, 3.80, -0.200, .040), (-0.095, 3.625, -0.315, .018))]


def head(p, c=(0.0, 4.720, 0.487), pitch=0.60, yaw=0.22):
    """Cabeza de la joven, inclinada hacia el cántaro. En centímetros: y = 0 en el centro del cráneo, +z = cara."""
    x, y, z = turn(p, c, ay=-yaw, ax=pitch); x, y, z = x * 100, y * 100, z * 100; a = np.sqrt(x * x + 0.05); q = (a, y, z)
    d = ell(q, (0, 2.0, -1.2), (6.7, 7.6, 8.6))
    d = smin(d, ell(q, (0, -3.6, 2.6), (5.3, 7.4, 5.6)), 2.5)
    d = smin(d, ell(q, (0, -9.0, 5.6), (2.3, 1.9, 2.2)), 2.2)                                      # barbilla
    d = smin(d, ell(q, (3.7, -3.2, 4.8), (2.0, 2.0, 2.1)), 2.4)
    d = cut(d, ell(q, (2.8, 0.2, 9.0), (1.8, 1.25, 1.9)), 1.2)
    d = smin(d, ell(q, (2.8, 0.0, 6.0), (1.25, 0.95, 1.35)), 0.4)                                   # párpados, bajos
    n = smin(cap(q, (0, 1.4, 7.6), (0, -2.9, 9.5), 0.50, 0.62), ell(q, (0.7, -3.2, 8.4), (0.65, 0.55, 0.9)), 0.6); d = smin(d, n, 0.8)
    d = smin(d, ell(q, (0, -5.6, 7.7), (1.75, 0.95, 1.0)), 0.7); d = cut(d, cap(q, (0, -5.55, 8.95), (1.7, -5.5, 7.8), 0.12, 0.08), 0.25)
    # pelo: raya en medio, ondas hacia atrás y moño bajo
    w = np.sin(np.arctan2(y - 1, z) * 9 + 2.2 * np.sin(a * 0.45)) * 0.22 + np.sin(np.arctan2(a, y + 4) * 26 + z * 0.35) * 0.14 * step(-6, 0, z)
    h = ell(q, (0, 2.6, -1.9), (8.0, 8.3, 9.4)) - w
    h = smax(h, (z - (5.6 + 0.10 * y - 0.052 * (a - 0) ** 2)) * 0.8 + 0.12 * np.maximum(y - 3, 0) * -4.0, 1.0)      # deja libre la cara
    h = smin(h, ell(q, (0, -3.4, -9.6), (4.4, 4.0, 3.4)) - 0.22 * np.sin(np.hypot(x, y + 3.4) * 4.2 + 0.5 * np.arctan2(y + 3.4, x)), 0.9)
    h = smin(h, chain((a, y, z), [(4.6, 7.0, 4.6, 1.0), (6.6, 2.8, 5.0, 1.2), (7.1, -1.2, 2.8, 1.1), (6.0, -4.0, -1.5, 1.0)]), 1.2)
    return smin(d, h, 0.35) / 100


def jug(p):
    """El cántaro: panza, cuello largo, boca con labio y dos asas."""
    a, b = np.array((-0.085, 4.346, 0.248)), np.array((-0.085, 3.930, 0.412)); u = (b - a) / np.linalg.norm(b - a)
    P = [p[i] - a[i] for i in range(3)]; t = sum(P[i] * u[i] for i in range(3)); r = np.sqrt(np.maximum(sum(c * c for c in P) - t * t, 0)); L = np.linalg.norm(b - a)
    d = ell((r, t, 0 * t), (0, 0, 0), (0.100, 0.150, 0.100))
    d = smin(d, ell((r, t, 0 * t), (0, -0.145, 0), (0.050, 0.018, 0.050)), 0.02)
    R = np.interp(t, (0.08, 0.16, 0.22, 0.34, L - 0.035, L - 0.012, L), (0.080, 0.058, 0.046, 0.041, 0.044, 0.054, 0.056)).astype(F)
    n = np.maximum((r - R) * 0.9, np.maximum(0.05 - t, t - L)); d = smin(d, n, 0.02); d = cut(d, np.maximum(r - 0.038, L - 0.09 - t), 0.006)
    s = np.array((0.0, u[2], -u[1])); s = -s                                                       # asas en el plano vertical del cántaro
    for sg in (1, -1): d = smin(d, chain(p, bend(*[tuple(a + u * tt + s * sg * ss) + (0.0155,) for tt, ss in ((0.060, 0.080), (0.130, 0.098), (0.215, 0.092), (0.280, 0.070), (0.315, 0.040))])), 0.014)
    return d


def fist(p, c, side):
    """Mano cerrada: palma y cuatro dedos."""
    d = ell(p, c, (0.036, 0.040, 0.036))
    for i in range(4):
        k = (i - 1.5) * 0.019; b = (c[0] + side * 0.030, c[1] - 0.016 - abs(k) * 0.25, c[2] + k)
        d = smin(d, chain(p, [(c[0] + side * 0.012, c[1] + 0.018, c[2] + k, .0105), b + (.0105,), (c[0] + side * 0.006, c[1] - 0.040, c[2] + k, .0090)]), 0.007)
    return d


def torso(p):
    """Tronco inclinado hacia delante: cadera, cintura, costillas, pechos, hombros y cuello, con las arrugas de la blusa."""
    x, y, z = p; a = np.sqrt(x * x + 1e-4); d = ell(p, (0, 4.41, 0.105), (0.156, 0.125, 0.110)); q = turn(p, (0, 4.645, 0.215), ax=0.60)
    d = smin(d, ell(q, (0, 0, 0), (0.138, 0.185, 0.106)), 0.07)
    d = smin(d, ell((a, y, z), (0.066, 4.632, 0.292), (0.060, 0.064, 0.062)), 0.045)
    d = smin(d, cap((a, y, z), (0.0, 4.800, 0.275), (0.145, 4.798, 0.262), 0.064, 0.056), 0.06)
    d = d + 0.0045 * np.sin((y * 0.75 + z * 0.55 + 0.25 * a) * 95 + 5 * noise(x * 9, y * 9, z * 9, 3)) * step(4.84, 4.72, y)
    d = smin(d, np.maximum(ell(q, (0, -0.15, 0), (0.128, 0.30, 0.108)) - 0.004, np.abs(q[1] + 0.155) - 0.024), 0.012)
    return smin(d, cap(p, (0.0, 4.775, 0.300), (0.0, 4.700, 0.425), 0.054, 0.049), 0.045)


def right_arm(p):
    """Codo en alto y mano en la cadera, recogiendo la falda."""
    x, y, z = p; d = chain(p, bend((-0.150, 4.800, 0.255, .054), (-0.255, 4.822, 0.190, .050), (-0.335, 4.800, 0.130, .050), (-0.285, 4.680, 0.122, .052), (-0.212, 4.555, 0.118, .040), n=4))
    return smin(d - 0.0035 * np.sin((x * 0.8 - y * 0.5) * 120) * step(-0.32, -0.24, x) * step(4.74, 4.78, y), fist(p, (-0.186, 4.490, 0.132), -1), 0.016)


def left_arm(p):
    """Baja por delante y sujeta el cántaro por el asa."""
    d = chain(p, bend((0.150, 4.795, 0.270, .054), (0.200, 4.690, 0.315, .050), (0.212, 4.570, 0.350, .045), (0.120, 4.445, 0.372, .040), (0.025, 4.330, 0.376, .031), n=4))
    return smin(d, fist(p, (-0.012, 4.290, 0.362), -1), 0.016)


def feet(p):
    """Tobillos y pies descalzos sobre la roca."""
    d = None
    for A, B, C in (((-0.085, 3.62, -0.020), (-0.085, 3.440, -0.045), (-0.100, 3.400, 0.075)), ((0.075, 3.70, 0.125), (0.075, 3.450, 0.145), (0.088, 3.405, 0.265))):
        e = smin(cap(p, A, B, 0.052, 0.036), cap(p, (B[0], B[1] - 0.012, B[2] - 0.010), C, 0.036, 0.024), 0.03); d = e if d is None else np.minimum(d, e)
    return d


def woman(p):
    d = within(p, (0, 4.62, 0.20), 0.50, torso); d = smin(d, within(p, (-0.235, 4.66, 0.17), 0.36, right_arm), 0.030); d = smin(d, within(p, (0.10, 4.54, 0.33), 0.42, left_arm), 0.030)
    d = smin(d, within(p, (0, 3.99, -0.02), 0.78, skirt), 0.018); d = np.minimum(d, within(p, (0, 3.52, 0.09), 0.42, feet))
    d = np.minimum(d, within(p, (0, 4.71, 0.46), 0.28, head)); return np.minimum(d, within(p, (-0.085, 4.20, 0.30), 0.48, jug))


# ---------- los niños: u = a la derecha de quien los mira, y = altura, w = lo que sobresalen de la cara del pilar ----------
def child_head(p):
    u, y, w = turn(p, (0.0, 2.880, 0.205), ay=0.12, ax=0.16); u, y, w = u * 100, y * 100, w * 100; a = np.sqrt(u * u + 0.05); q = (a, y, w)
    d = ell(q, (0, 1.2, -1.0), (9.6, 9.6, 10.2)); d = smin(d, ell(q, (0, -4.0, 2.5), (7.6, 6.4, 7.0)), 3.0); d = smin(d, ell(q, (4.4, -3.8, 5.2), (3.6, 3.4, 3.2)), 1.8)      # cráneo, cara y mofletes
    d = smin(d, ell(q, (0, -8.4, 5.6), (2.6, 1.9, 2.4)), 1.6); d = cut(d, ell(q, (3.7, -0.4, 9.6), (2.0, 1.4, 1.7)), 1.2); d = smin(d, ell(q, (3.7, -0.5, 7.3), (1.5, 1.2, 1.2)), 0.4)
    d = smin(d, ell(q, (0, -2.4, 9.4), (1.35, 1.2, 1.5)), 0.9); d = cut(d, ell(q, (0, -6.0, 9.2), (1.9, 1.15, 2.6)), 0.8)                                                  # naricilla y boca abierta, por donde echa el agua
    d = smin(d, ell(q, (9.7, -0.8, -0.8), (1.2, 2.6, 2.0)), 0.6); curls = buds(u, y, w, 4.2, 5)
    return smin(d, np.maximum(ell(q, (0, 2.0, -2.0), (10.0, 9.8, 10.6)) - 1.1 * curls, w - 3.4 - 0.35 * y), 0.5) / 100


def child_body(p):
    u, y, w = p; a = np.sqrt(u * u + 1e-4); q = (a, y, w); d = ell(q, (0, 2.660, 0.115), (0.104, 0.120, 0.092))
    d = smin(d, ell(q, (0, 2.500, 0.138), (0.112, 0.125, 0.100)), 0.07); d = smin(d, ell(q, (0.045, 2.685, 0.180), (0.044, 0.038, 0.032)), 0.03); d = smin(d, cap(q, (0, 2.735, 0.130), (0, 2.800, 0.165), 0.052), 0.04)
    d = cut(d, ell(q, (0, 2.500, 0.244), (0.010, 0.012, 0.016)), 0.012)
    return smin(d, cap(q, (0.050, 2.750, 0.120), (0.105, 2.715, 0.115), 0.044, 0.042), 0.04)


def child_arms(p):
    q = (np.abs(p[0]), p[1], p[2]); d = chain(q, bend((0.105, 2.715, 0.115, .043), (0.165, 2.625, 0.125, .040), (0.205, 2.545, 0.160, .034), (0.245, 2.475, 0.235, .024), n=3))
    return smin(d, ell(q, (0.255, 2.452, 0.262), (0.027, 0.022, 0.034)), 0.02)


def scales(x, y, z):
    """Relieve de escamas, en hileras alternas."""
    v = y / 0.030; k = np.floor(v); u = (np.arctan2(x, z) * 2.2 + 0.5 * (k % 2)); return (np.abs(np.sin(u * np.pi)) ** 0.5) * (1 - (v - k)) * 0.0045


TAILS = (bend((-0.050, 2.200, 0.090, .062), (-0.118, 2.000, 0.078, .056), (-0.102, 1.825, 0.066, .050), (-0.046, 1.665, 0.062, .048), (-0.016, 1.460, 0.058, .045), (-0.010, 1.260, 0.054, .042), (-0.004, 1.120, 0.060, .046), n=3),
         bend((0.050, 2.200, 0.090, .062), (0.128, 2.020, 0.078, .060), (0.142, 1.860, 0.066, .050), (0.106, 1.680, 0.060, .040), (0.112, 1.460, 0.055, .031), (0.132, 1.260, 0.052, .025), (0.150, 1.130, 0.058, .021), n=3))
FINS = ((((-0.070, 1.075, 0.080), 0.85, (0.036, 0.105, 0.018)), ((0.045, 1.070, 0.085), -0.70, (0.032, 0.095, 0.018))), (((0.172, 1.075, 0.070), -0.45, (0.018, 0.060, 0.014)),))


def tails(p):
    """Las dos colas de pez: se abren bajo la concha, bajan pegadas al pilar y acaban en aletas sobre la cornisa."""
    d = None
    for pts, fins in zip(TAILS, FINS):
        c = np.interp(p[1], [q[1] for q in pts[::-1]], [q[0] for q in pts[::-1]]).astype(F); e = chain(p, pts) - scales(p[0] - c, p[1], p[2] - 0.05) * step(2.10, 1.95, p[1]) * step(1.12, 1.25, p[1])
        for c, az, r in fins: v = turn(p, c, az=az, ax=-0.30); e = smin(e, ell(v, (0, 0, 0), r) + 0.004 * np.sin(v[0] * 300), 0.030)
        d = e if d is None else np.minimum(d, e)
    return d


SHELL, TILT = (0.0, 2.415, 0.205), 0.56


def shell(p):
    """Concha abierta en abanico y volcada hacia fuera: el agua rebosa por el labio de delante."""
    q = turn(p, SHELL, ax=TILT); az = np.arctan2(q[0], q[2] + 0.02); rib = np.abs(np.sin(az * 5.5 + 0.6)) ** 0.7 - 0.6; rn = np.sqrt((q[0] / 0.325) ** 2 + (q[2] / 0.240) ** 2 + 1e-6)
    floor = -0.300 * (1 - np.minimum(rn, 1.6) ** 1.25) - 0.030 * rib * step(0.05, 0.6, rn); d = np.abs(q[1] - floor) * 0.62 - 0.0095
    return smax(smax(d, (rn - 1 - 0.055 * rib) * 0.24, 0.008), q[1] - 0.12, 0.01)


def crown(p):
    """Flores y hojas que caen desde lo alto del pilar hasta coronar la cabeza."""
    u, y, w = p; wob = noise(u * 11, y * 11, w * 11, 24) - 0.5; d = ell(p, (0.010, 3.285, 0.000), (0.205, 0.100, 0.085)); d = smin(d, ell(p, (-0.020, 3.145, 0.060), (0.140, 0.120, 0.072)), 0.07); d = smin(d, ell(p, (0.0, 3.005, 0.170), (0.112, 0.055, 0.125)), 0.07)
    return (d - 0.055 * wob - 0.030 * buds(u + 0.03 * wob, y, w, 0.070, 21) - 0.010 * buds(u, y, w, 0.026, 22) + 0.018) * 0.85


def duck(p):
    """El pato que abraza el niño de atrás, con el cuello vuelto hacia su hombro."""
    q = turn(p, (0.015, 2.495, 0.245), ax=0.95); d = ell(q, (0, 0, 0), (0.092, 0.078, 0.160)); d = smin(d, ell((np.abs(q[0]), q[1], q[2]), (0.072, 0.012, 0.010), (0.032, 0.055, 0.115)), 0.012)
    d = smin(d, chain(p, bend((0.050, 2.590, 0.200, .044), (0.120, 2.640, 0.235, .030), (0.135, 2.720, 0.205, .026), (0.105, 2.755, 0.225, .033), n=4)), 0.03); return smin(d, ell(p, (0.085, 2.745, 0.268), (0.015, 0.010, 0.034)), 0.012)


CURL = bend((0.0, 2.330, 0.200, .110), (0.0, 2.215, 0.300, .090), (0.02, 2.212, 0.420, .052), (0.03, 2.310, 0.498, .032), (0.03, 2.395, 0.490, .022), n=4)


def curl(p):
    """Cola del niño de atrás: se dobla hacia fuera y levanta la aleta."""
    d = chain(p, CURL); d = smin(d, ell(p, (0, 2.200, 0.180), (0.145, 0.130, 0.185)), 0.08); d = d - scales(p[0], p[1] + 0.4 * p[2], p[2] - 0.2)
    for s in (-1, 1): d = smin(d, ell(turn(p, (0.03 + 0.030 * s, 2.430, 0.488), az=0.6 * s), (0, 0, 0), (0.022, 0.050, 0.014)), 0.015)
    return d


def child(p, back=False):
    d = within(p, (0, 2.62, 0.13), 0.36, child_body); d = smin(d, within(p, (0, 2.60, 0.18), 0.42, child_arms), 0.018); d = np.minimum(d, within(p, (0, 2.88, 0.21), 0.26, child_head))
    d = np.minimum(d, within(p, (0, 3.14, 0.08), 0.36, crown)); d = np.minimum(d, within(p, (0, 1.62, 0.07), 0.78, tails))
    return np.minimum(np.minimum(d, within(p, (0, 2.50, 0.28), 0.34, duck)), within(p, (0, 2.27, 0.28), 0.40, curl)) if back else np.minimum(d, within(p, SHELL, 0.50, shell))


# ---------- el frente: fauno a caballo de un pez (x, y, z del conjunto) ----------
def faun(p):
    x, y, z = p; a = np.sqrt(x * x + 1e-4); q = (a, y, z)
    d = ell(q, (0, 1.970, 0.615), (0.148, 0.140, 0.112)); d = smin(d, ell(q, (0, 1.810, 0.590), (0.118, 0.120, 0.105)), 0.07); d = smin(d, ell(q, (0, 1.870, 0.420), (0.130, 0.190, 0.120)), 0.08)
    d = smin(d, cap(q, (0, 2.050, 0.665), (0, 2.110, 0.735), 0.066), 0.05); d = smin(d, chain(q, bend((0.135, 2.030, 0.640, .056), (0.215, 1.900, 0.690, .046), (0.190, 1.760, 0.735, .040), (0.095, 1.640, 0.660, .032), n=3)), 0.03)
    leg = chain(q, bend((0.080, 1.790, 0.560, .078), (0.165, 1.780, 0.700, .070), (0.195, 1.720, 0.810, .056), (0.182, 1.540, 0.745, .042), (0.170, 1.380, 0.700, .032), (0.160, 1.225, 0.745, .030), n=3))
    fur = np.sin(y * 70 + 7 * noise(x * 26, y * 8, z * 26, 31)) * np.sin(x * 160 + z * 130); d = smin(d, leg - 0.006 * fur, 0.03)
    d = np.minimum(d, np.maximum(cap(q, (0.160, 1.205, 0.750), (0.160, 1.155, 0.770), 0.036, 0.044), 1.150 - y))
    h = turn(p, (0, 2.140, 0.790), ax=0.25); g = (np.abs(h[0]), h[1], h[2]); e = ell(g, (0, 0.005, 0), (0.088, 0.104, 0.102)); e = smin(e, ell(g, (0, -0.080, 0.070), (0.050, 0.070, 0.045)), 0.03)      # cabeza y barba
    e = smin(e, cap(g, (0, 0.012, 0.100), (0, -0.018, 0.122), 0.014, 0.020), 0.015); e = cut(e, ell(g, (0.036, 0.014, 0.106), (0.020, 0.014, 0.020)), 0.012)
    e = smin(e, chain(g, [(0.050, 0.080, 0.030, .022), (0.075, 0.120, 0.000, .017), (0.080, 0.135, -0.040, .010)]), 0.012); e = smin(e, ell(g, (0.105, 0.010, -0.010), (0.034, 0.016, 0.012)), 0.012)
    crust = np.maximum(ell(h, (0, 0.040, 0.000), (0.122, 0.092, 0.138)) - 0.030 * buds(x, y, z, 0.05, 41), -0.010 - h[1] + 0.05 * (noise(x * 30, y * 30, z * 30, 42) - 0.5))      # la cal que deja el chorrito que le cae encima
    return np.minimum(d, smin(e, crust, 0.02))


def fish(p):
    """Pez erguido sobre la cornisa, con la boca abierta hacia el frente: por ahí echa el agua."""
    x, y, z = p; a = np.sqrt(x * x + 1e-4); q = (a, y, z)
    d = chain(q, bend((0, 0.990, 0.470, .148), (0, 1.110, 0.490, .118), (0, 1.250, 0.488, .082), (0, 1.360, 0.476, .064), (0, 1.430, 0.490, .070), n=4)); d = smin(d, ell(turn(p, (0, 1.485, 0.525), ax=-0.10), (0, 0, 0), (0.100, 0.088, 0.120)), 0.05)
    d = smin(d, ell(q, (0, 1.468, 0.635), (0.070, 0.030, 0.052)), 0.03); d = smin(d, ell(q, (0, 1.392, 0.612), (0.056, 0.022, 0.056)), 0.03); d = cut(d, ell(q, (0, 1.428, 0.680), (0.048, 0.020, 0.068)), 0.012)      # morro y boca abierta
    d = smin(d, ell(q, (0.080, 1.515, 0.580), (0.026, 0.026, 0.022)), 0.012)
    for c, ax, r in (((0, 1.585, 0.450), 0.35, (0.018, 0.070, 0.055)), ((0, 1.580, 0.545), -0.25, (0.016, 0.050, 0.045))): d = smin(d, ell(turn(p, c, ax=ax), (0, 0, 0), r), 0.03)
    d = smin(d, ell(turn(q, (0.130, 1.150, 0.560), az=-0.7, ay=0.4), (0, 0, 0), (0.026, 0.105, 0.058)), 0.03)                                    # aletas de los lados
    return d - scales(x, y, z - 0.47) * step(1.40, 1.30, y) - 0.005 * buds(x, y, z, 0.030, 51) * step(1.30, 1.42, y)


# ---------- pilar, pedestal, rocas y vaso ----------
HALF, CAP = 0.3425, 3.235                                                                          # medio lado del pilar y altura de su cara de arriba


def flare(y): return HALF + 0.032 * step(1.75, 1.05, y)


def pillar(p):
    x, y, z = p; w = flare(y) / HALF; return box((x / w, y, z / w), (0, (0.9 + CAP) / 2, 0), (HALF, (CAP - 0.9) / 2, HALF), 0.012)


def base(p):
    x, y, z = p; a = np.maximum(np.abs(x), np.abs(z)); d = box(p, (0, 0.30, 0), (0.595, 0.41, 0.595), 0.02); d = np.minimum(d, box(p, (0, 0.805, 0), (0.650, 0.105, 0.650), 0.01))
    return np.minimum(d, np.maximum(np.maximum(0.90 - y, a - 0.668), (y - 0.940 - (0.668 - a) * 0.50) * 0.89))


def summit(p):
    """Roca y flores bajo los pies de la joven."""
    x, y, z = p; d = ell(p, (0.0, 3.235, 0.02), (0.300, 0.165, 0.290)); return d - 0.050 * (fbm(x * 9, y * 9, z * 9, 3, 61) - 0.45) - 0.022 * buds(x, y, z, 0.075, 62) * step(0.42, 0.60, noise(x * 6, y * 6, z * 6, 63))


def rocks(p):
    """La rocalla de la que sale el pedestal."""
    x, y, z = p; r = np.hypot(x, z); d = ell(p, (0, -0.10, 0), (0.96, 0.60, 0.96)); d = (d - 0.26 * (fbm(x * 3.2, y * 4.5, z * 3.2, 4, 71) - 0.5) - 0.13 * buds(x, y, z, 0.20, 72)) * 0.68; return smin(d, ell(p, (-0.76, 0.45, 0.38), (0.078, 0.072, 0.078)), 0.02)


def local(p, side):
    """Los mismos puntos vistos desde una cara del pilar: u, y, w."""
    x, y, z = p; return {'right': (z, y, -x - HALF), 'left': (-z, y, x - HALF), 'back': (-x, y, -z - HALF)}[side]


def scene(p):
    """Todo el conjunto, para la sombra que se hacen unas partes a otras."""
    d = np.minimum(within(p, (0, 2.07, 0), 1.30, pillar, 0.05), within(p, (0, 0.5, 0), 1.25, base, 0.05)); d = np.minimum(d, within(p, (0, 0.1, 0), 1.35, rocks)); d = np.minimum(d, within(p, (0, 3.25, 0), 0.52, summit))
    d = np.minimum(d, within(p, (0, 4.15, 0.08), 1.08, woman)); d = np.minimum(d, within(p, (0, 1.72, 0.66), 0.80, faun)); d = np.minimum(d, within(p, (0, 1.28, 0.53), 0.55, fish))
    for s, c in (('right', (-0.55, 2.14, 0)), ('left', (0.55, 2.14, 0)), ('back', (0, 2.14, -0.55))): d = np.minimum(d, within(local(p, s), (0, 2.14, 0.20), 1.36, lambda q: child(q, s == 'back')))
    return d


# ---------- color ----------
def lin(c): return (np.asarray(c, F) / 255) ** 2.2


def out(c): return np.clip(c, 0, 1) ** (1 / 2.2) * 255


def mix(a, b, t): return a + (b - a) * np.asarray(t, F)[..., None]


CREAM, PALE, DIRT, OCHRE, RUST = (lin(c) for c in ((228, 215, 187), (243, 236, 217), (136, 120, 95), (223, 183, 110), (192, 124, 68)))


def lit(c, ao, fine):
    """La piedra, clara como la deja el sol y sin quemarse, con sombras que tiran a marrón."""
    c = c * 1.5; c = c / (1 + c ** 5) ** 0.2; k = 1 - (0.58 + 0.42 * ao) * (0.80 + 0.20 * fine); return out(c * (1 - k[:, None] * np.array([0.84, 1.0, 1.2], F)))


def streaks(a, y, seed, wide=0.05, long=0.55):
    """Chorretones verticales: de 0 a 1. `a`, sitio a lo ancho (m)."""
    return step(0.48, 0.80, 0.6 * noise(a / wide, y / long, 0 * y, seed) + 0.4 * noise(a / wide * 2.7, y / long * 1.6, 0 * y, seed + 1))


def stone(f, wet=0.0, dark=0.22, tone=None, relief=0.0016, base=None):
    """Hormigón modelado: claro donde lo lava la lluvia, sucio en los huecos y ocre donde corre el agua (`wet`, 0–1, o función de los puntos). El relieve que la malla no tiene va pintado."""
    def paint(p, n):
        x, y, z = P = (p[:, 0], p[:, 1], p[:, 2]); q = (n[:, 0], n[:, 1], n[:, 2]); ao, fine = shade(scene, P, q, 0.45), shade(scene, P, q, 0.05)
        cloud, veil, grain = fbm(x * 6, y * 6, z * 6, 4, 101), fbm(x * 26, y * 26, z * 26, 3, 102), noise(x * 260, y * 260, z * 260, 103)
        c = mix(CREAM if base is None else np.broadcast_to(base, p.shape), PALE if base is None else base * 1.25, step(0.10, 0.75, n[:, 1]) * 0.55 + 0.45 * step(0.45, 0.70, cloud)); c = mix(c, DIRT, step(0.52, 0.80, veil) * 0.15)
        w = wet(P) if callable(wet) else wet; run = streaks(x + z, y, 104); amount = np.clip(w * (0.45 + 0.9 * run + 0.5 * (cloud - 0.5)), 0, 1)
        c = mix(c, OCHRE, amount * 0.85); c = mix(c, RUST, step(0.55, 1.0, amount) * step(0.35, 0.65, veil) * 0.75)
        if tone is not None: c = tone(c, P, q, cloud, veil)
        speck = step(0.80, 0.93, noise(x * 120, y * 120, z * 120, 105)) * step(0.50, 0.70, fbm(x * 9, y * 9, z * 9, 3, 106)) * step(-0.1, 0.5, n[:, 1]); c = mix(c, lin((92, 86, 72)), speck * 0.45)      # líquenes
        c = mix(c, DIRT * 0.55, step(0.75, 0.25, fine) * dark * 1.6)
        light = lambda N: 0.62 + 0.30 * N[1] + 0.30 * np.maximum(0, 0.6 * N[1] + 0.57 * np.abs(N[0]) + 0.57 * np.abs(N[2])); N = normals(f, P, relief)
        c = c * np.clip((light(N) / light(q)) ** 0.75, 0.6, 1.4)[:, None]
        return lit(c * (0.94 + 0.12 * grain)[:, None], ao, fine)
    return paint


def shards(u, v, size, seed):
    """Trozos de azulejo roto (trencadís): distancia a la junta más cercana y un número al azar para cada trozo."""
    u, v = u / size, v / size; i, j = np.floor(u), np.floor(v); d1 = np.full(np.shape(u), 9.0, F); d2 = d1.copy(); who = np.zeros(np.shape(u), F); O = 0 * i
    for a in (-1, 0, 1):
        for b in (-1, 0, 1):
            h = noise(i + a, j + b, O, seed); d = np.hypot(i + a + 0.15 + 0.7 * h - u, j + b + 0.15 + 0.7 * noise(i + a, j + b, O, seed + 1) - v); near = d < d1
            d2 = np.where(near, d1, np.minimum(d2, d)); who = np.where(near, noise(i + a, j + b, O, seed + 2), who); d1 = np.where(near, d, d1)
    return (d2 - d1) * size, who


def star(du, dv, h):
    """Estrella de las cenefas: dos picos a cada lado y cortada por arriba y por abajo. 1 dentro."""
    a, b = np.abs(du), np.abs(dv) / h; return a < np.where(b > 0.60, 0.127, 0.160 + b / 0.60 * 0.042)


def tiles(kind):
    """Las dos cenefas: estrellas amarillas entre azules en el pedestal; estrellas azules en las esquinas del pilar, sobre blanco."""
    def paint(p, n):
        x, y, z = P = (p[:, 0], p[:, 1], p[:, 2]); q = (n[:, 0], n[:, 1], n[:, 2]); u = np.where(np.abs(n[:, 0]) > np.abs(n[:, 2]), z, x); low = kind == 'low'; mid, h = (0.805, 0.105) if low else (2.930, 0.105)
        joint, who = shards(u, y - mid, 0.050 if low else 0.044, 111); v = y - mid
        if low: k = np.round(u / 0.49); s = star((u - k * 0.49) * np.where(k == 0, 0.94, 1.10), v, h); c = np.where(s[:, None], mix(lin((246, 236, 160)), lin((236, 206, 104)), who), mix(lin((92, 82, 142)), lin((40, 35, 48)), step(0.25, 0.6, who)))
        else: s = star((np.abs(u) - 0.385) * 0.80, v, h); c = np.where(s[:, None], mix(lin((74, 76, 158)), lin((44, 48, 108)), who), mix(lin((232, 229, 222)), lin((206, 200, 196)), who)); chip = (np.abs(v) > 0.66 * h) & ~s & (np.sin(u * 125) > 0.55); c = np.where(chip[:, None], lin((92, 94, 150)), c)
        ao, fine = shade(scene, P, q, 0.45), shade(scene, P, q, 0.05); c = mix(c, lin((104, 92, 60)) if low else lin((214, 208, 206)), step(0.0034, 0.0012, joint) * (0.75 if low else 0.9)); lime = streaks(u, y, 114, 0.06, 0.4)
        c = mix(c, OCHRE if low else CREAM, lime * (0.25 if low else 0.18)); return lit(c * (0.72 if low else 0.80) * (0.92 + 0.16 * noise(x * 90, y * 90, z * 90, 112))[:, None], ao, fine)
    return paint


# ---------- piezas sencillas ----------
def rings(loops, closed=True, up=None):
    """Malla entre anillos con el mismo número de vértices: caras hacia fuera si los anillos suben y giran a izquierdas (de z a x)."""
    n = len(loops[0]); P = np.concatenate(loops); T = []; m = n if closed else n - 1
    for k in range(len(loops) - 1):
        for i in range(m): a, b = k * n + i, k * n + (i + 1) % n; T += [[a, b, b + n], [a, b + n, a + n]]
    return P, np.array(T)


BOWL = np.array([(4.37, -0.12), (4.372, 0.13), (4.395, 0.245), (4.455, 0.312), (4.545, 0.335), (4.640, 0.315), (4.715, 0.255), (4.750, 0.165), (4.742, 0.070), (4.715, -0.020), (4.700, -0.40)])      # perfil del vaso, de dentro afuera: distancia al eje y altura


def bowl_paint(p, n):
    """El vaso es un cuarto repetido: junto al final se funde con lo que hay al empezar, para que no se note el corte."""
    a = np.arctan2(p[:, 0], p[:, 2]); k = step(0.78, 0.98, a / (np.pi / 2)); return mix(bowl_tone(p, n, a), bowl_tone(p, n, a - np.pi / 2), k)


def bowl_tone(p, n, turn):
    x, y, z = p[:, 0], p[:, 1], p[:, 2]; r = np.hypot(x, z); a = turn * 4.6 + 20; cloud, veil = fbm(a * 1.6, y * 5, r * 5, 4, 121), fbm(a * 9, y * 14, r * 14, 3, 122); O = 0 * y
    c = mix(lin((206, 176, 162)), lin((184, 150, 139)), step(0.35, 0.70, cloud)); c = mix(c, lin((228, 208, 188)), step(0.2, 0.9, n[:, 1]) * (0.35 + 0.65 * veil)); inner = step(4.47, 4.40, r); c = mix(c, lin((226, 192, 172)), inner * 0.7); c = mix(c, lin((186, 148, 106)), inner * step(0.150, 0.135, y + 0.012 * (veil - 0.5)) * (0.75 + 0.25 * cloud))
    c = mix(c, lin((128, 112, 74)), inner * step(0.045, 0.0, y + 0.03 * (veil - 0.5)) * 0.8); outer = step(4.66, 4.73, r); run = streaks(a, y, 123, 0.10, 0.5); c = mix(c, lin((148, 122, 113)), outer * run * 0.35)
    c = mix(c, lin((116, 90, 68)), outer * step(0.17, 0.03, y + 0.07 * (noise(a * 9, y * 9, O, 124) - 0.5)) * 0.8)                              # tierra salpicada al pie
    crack = step(0.006, 0.0, np.abs(fbm(a * 1.4, y * 5, r * 5, 2, 125) - 0.5)) * step(0.62, 0.70, noise(a * 1.1, O, O, 126)); c = mix(c, lin((130, 104, 95)), crack * 0.45); seam = step(0.006, 0.002, np.abs((turn / (np.pi / 2) * 2) % 1 - 0.5) * 3.6); c = mix(c, lin((140, 114, 104)), seam * 0.5)
    return out(c * (0.90 + 0.20 * noise(a * 60, y * 60, r * 60, 127))[:, None] * (0.55 + 0.45 * step(-0.10, 0.12, np.where(r > 4.6, y, 1)))[:, None])


def flat(rgb, seed=131):
    """Un color con algo de grano: tubos, hormigón blanco, tapa."""
    return lambda p, n: out(lin(rgb) * (0.75 + 0.5 * fbm(p[:, 0] * 40, p[:, 1] * 40, p[:, 2] * 40, 3, seed))[:, None] * (0.80 + 0.20 * np.clip(n[:, 1:2], -1, 1)))


# ---------- el fichero del juego ----------
NOZZLES, NOZZLE_R = 88, 1.54


def build(path, coarse=1.0, size=1024):
    from bake import Model, simplify
    from sculpt import mesh
    import time
    M = Model(); t0 = time.time()

    def key(C, G): a = np.abs(G); k = a.argmax(1); return k * 2 + (G[np.arange(len(G)), k] < 0)
    def project(c, P, C): return np.stack([(-P[:, 2], P[:, 2], P[:, 0], P[:, 0], P[:, 0], -P[:, 0])[c], P[:, 2] * (1 if c == 2 else -1) if c in (2, 3) else -P[:, 1]], 1)
    def split(name, P, N, T, density, paint, center=None): M.split(name + ':', P, N, T, key, project, density, paint, center=P.mean(0) if center is None else np.array(center))

    def piece(name, f, lo, hi, cell, tris, density, paint, place=None, center=None, error=0.012):
        """Una parte de la figura: malla, aligerada, en láminas y pintada. `place`: de sus coordenadas a las del conjunto."""
        V, T = mesh(f, lo, hi, cell * coarse); V, T = simplify(V, T, tris, error); n = normals(f, (V[:, 0], V[:, 1], V[:, 2]), cell * 0.8).T
        if place: V, n = place(V, HALF), place(n, 0)
        q = (V + n * 0.004).astype(F); hid = scene((q[:, 0], q[:, 1], q[:, 2])) < -0.006; T = T[~hid[T].all(1)]                       # lo que queda metido dentro de otra parte no se ve
        used = np.unique(T); m = np.full(len(V), -1, np.int64); m[used] = np.arange(len(used)); V, n, T = V[used], n[used], m[T]
        split(name, V, n, T, density, paint, center); print(f'{name:12s}{len(T):6d} triángulos {time.time() - t0:6.1f} s', flush=True)

    def copy(names, turn, tag):
        """La misma pieza girada, con la misma pintura."""
        for c in [c for c in M.charts if c['name'].split(':')[0] in names and not c['share']]: M.add(c['name'] + tag, turn(c['P']), turn(c['N']), c['T'], c['uv'], c['density'], c['paint'], share=c['name'])

    # la joven
    w = lambda k: lambda P: k * step(0.2, 0.8, noise(P[0] * 6, P[1] * 3, P[2] * 6, 141))
    piece('falda', skirt, (-0.34, 3.40, -0.42), (0.34, 4.62, 0.32), 0.011, 1900, 290, stone(skirt, w(0.35)), center=(0, 4.0, 0))
    piece('tronco', torso, (-0.26, 4.24, -0.06), (0.26, 4.92, 0.50), 0.009, 520, 260, stone(torso, w(0.2)))
    piece('brazo_d', right_arm, (-0.42, 4.42, 0.03), (-0.06, 4.90, 0.34), 0.0075, 420, 280, stone(right_arm, w(0.2)))
    piece('brazo_i', left_arm, (-0.09, 4.22, 0.18), (0.29, 4.88, 0.45), 0.0075, 420, 260, stone(left_arm, w(0.2)))
    piece('pies', feet, (-0.18, 3.35, -0.12), (0.16, 3.78, 0.32), 0.009, 200, 220, stone(feet, w(0.4)))
    piece('cabeza', head, (-0.13, 4.56, 0.33), (0.13, 4.86, 0.63), 0.0055, 800, 430, stone(head, w(0.15), relief=0.0010), center=(0, 4.72, 0.47))
    piece('cantaro', jug, (-0.22, 3.89, 0.10), (0.05, 4.54, 0.51), 0.0065, 640, 280, stone(jug, lambda P: 0.55 * step(4.15, 3.95, P[1])), center=(-0.085, 4.2, 0.31))
    piece('cima', summit, (-0.40, 2.99, -0.36), (0.40, 3.52, 0.40), 0.014, 560, 170, stone(summit, 0.5))

    # un niño de costado; el otro y el de atrás son el mismo, girado
    right = lambda V, h: np.stack([-(V[:, 2] + h), V[:, 1], V[:, 0]], 1); fr = lambda f: lambda p: f(local(p, 'right')); wet = lambda P: step(2.60, 2.20, P[1]) * 0.75
    piece('cuerpo', child_body, (-0.20, 2.32, -0.02), (0.20, 2.86, 0.32), 0.0085, 300, 230, stone(fr(child_body), wet), right)
    piece('brazos', child_arms, (-0.31, 2.40, 0.04), (0.31, 2.79, 0.33), 0.0075, 300, 220, stone(fr(child_arms), wet), right)
    piece('cara', child_head, (-0.14, 2.74, 0.06), (0.14, 3.03, 0.35), 0.0060, 560, 340, stone(fr(child_head), 0.15, relief=0.0010), right, center=(-HALF - 0.2, 2.88, 0))
    piece('flores', crown, (-0.28, 2.90, -0.12), (0.28, 3.45, 0.36), 0.0110, 560, 230, stone(fr(crown), 0.2, relief=0.0022), right)
    piece('concha', shell, (-0.39, 2.02, -0.10), (0.39, 2.75, 0.52), 0.0100, 760, 210, stone(fr(shell), 0.9), right, center=(-HALF - 0.2, 2.75, 0), error=0.03)
    tail_wet = lambda P: 0.35 + 0.75 * step(0.42, 0.62, noise(P[2] * 14, P[1] * 1.5, 0 * P[0], 142))
    piece('colas', tails, (-0.24, 0.94, -0.06), (0.26, 2.32, 0.20), 0.0100, 760, 200, stone(fr(tails), tail_wet), right)
    child_parts = ('cuerpo', 'brazos', 'cara', 'flores', 'colas'); copy(child_parts + ('concha',), lambda V: V * [-1, 1, -1], '_i'); copy(child_parts, lambda V: np.stack([-V[:, 2], V[:, 1], V[:, 0]], 1), '_a')
    back = lambda V, h: np.stack([-V[:, 0], V[:, 1], -(V[:, 2] + h)], 1); fb = lambda f: lambda p: f(local(p, 'back'))
    piece('pato', duck, (-0.14, 2.32, 0.08), (0.20, 2.82, 0.40), 0.0085, 420, 190, stone(fb(duck), 0.35), back)
    piece('cola', curl, (-0.17, 2.02, -0.04), (0.17, 2.52, 0.56), 0.0095, 420, 190, stone(fb(curl), wet), back)

    # el fauno, oscuro de agua, con la costra de cal en la cabeza, y el pez, casi naranja
    def goat(c, P, q, cloud, veil):
        x, y, z = P; c = mix(c, lin((104, 62, 36)), 0.90 * step(2.24, 2.12, y + 0.10 * (cloud - 0.5))); lime = step(2.095, 2.13, y - 0.25 * (z - 0.80)) * step(0.60, 0.66, z); return mix(c, mix(lin((222, 178, 92)), lin((198, 132, 56)), step(0.4, 0.7, veil)), lime * 0.95)
    piece('fauno', faun, (-0.30, 1.12, 0.26), (0.30, 2.34, 1.00), 0.0110, 1300, 220, stone(faun, 0.5, tone=goat))
    piece('pez', fish, (-0.24, 0.86, 0.28), (0.24, 1.70, 0.76), 0.0100, 640, 240, stone(fish, 1.0, tone=lambda c, P, q, cloud, veil: mix(c, mix(lin((226, 182, 96)), lin((204, 128, 50)), step(0.40, 0.66, veil)), 0.84)))

    # pilar: cada altura, un cuadrado con las esquinas matadas
    def square(h, y, b=0.012): q = [(h, -h + b), (h, h - b), (h - b, h), (-h + b, h), (-h, h - b), (-h, -h + b), (-h + b, -h), (h - b, -h)]; return np.array([(x, y, z) for x, z in q[::-1]], float)
    def soft(P, T):
        G = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); return P[T].reshape(-1, 3), np.repeat(G / (np.linalg.norm(G, axis=1, keepdims=True) + 1e-12), 3, 0), np.arange(len(T) * 3).reshape(-1, 3)
    def facade(c, P, q, cloud, veil):
        x, y, z = P; u = np.where(np.abs(q[0]) > np.abs(q[2]), z, x); c = mix(c, lin((208, 180, 152)), 0.55 * step(3.00, 3.06, y)); down = step(2.35, 1.25, y); c = mix(c, lin((226, 190, 108)), down * 0.75); c = mix(c, lin((206, 140, 62)), step(1.45, 1.08, y + 0.3 * (cloud - 0.5)) * 0.8)
        side = step(0.02, 0.20, u + 0.10 * (cloud - 0.5)) * step(2.30, 1.85, y + 0.5 * (veil - 0.5)); return mix(c, lin((132, 82, 48)), side * 0.72)
    F0 = lambda p: pillar(p); levels = [0.93, 1.08, 1.30, 1.52, 1.75, 2.825]
    P, T = rings([square(flare(y), y) for y in levels]); P, N, T = soft(P, T); left = N[:, 0].reshape(-1, 3).min(1) > 0.72; split('pilar', P, N, T[~left], 115, stone(F0, lambda P: 0.65 * step(2.30, 1.40, P[1]), tone=facade)); half = [c for c in M.charts if c['name'] == 'pilar:1'][0]
    M.add('pilar:1_i', half['P'] * [-1, 1, -1], half['N'] * [-1, 1, -1], half['T'], half['uv'], half['density'], half['paint'], share='pilar:1'); P, T = rings([square(HALF + 0.002, 2.825), square(HALF + 0.002, 3.035)]); split('cenefa', *soft(P, T), 330, tiles('high'))
    P, T = rings([square(HALF, 3.035), square(HALF, CAP - 0.012), square(HALF - 0.012, CAP, 0.006), square(0.10, CAP, 0.002)]); split('remate', *soft(P, T), 175, stone(F0, 0.1, tone=facade))

    # pedestal: bloque ocre, cenefa de azulejo y tejadillo; las cuatro caras son la misma
    def quarter(name, q, n, density, paint):
        q, n = np.array(q, float), np.array(n, float); n /= np.linalg.norm(n); M.add(name + ':0', q, np.repeat(n[None], 4, 0), [[0, 1, 2], [0, 2, 3]], np.stack([q[:, 0], -q[:, 1] * (1 if abs(n[1]) < 0.7 else 0) - q[:, 2] * (0 if abs(n[1]) < 0.7 else -1)], 1), density, paint)
        for k in (1, 2, 3): R = np.array([[np.cos(k * np.pi / 2), 0, np.sin(k * np.pi / 2)], [0, 1, 0], [-np.sin(k * np.pi / 2), 0, np.cos(k * np.pi / 2)]]); c = M.charts[-k]; M.add(f'{name}:{k}', q @ R.T, np.repeat((R @ n)[None], 4, 0), c['T'], M.charts[-k]['uv'], density, paint, share=name + ':0')
    def ochre(c, P, q, cloud, veil): x, y, z = P; c = mix(c, lin((212, 148, 78)), 0.8); c = mix(c, lin((168, 98, 50)), step(0.45, 0.75, cloud) * 0.6); return mix(c, lin((228, 190, 120)), step(0.55, 0.80, veil) * step(0.75, 0.90, y) * 0.7)
    wall = lambda name, h, y0, y1, density, paint: quarter(name, [(-h, y0, h), (h, y0, h), (h, y1, h), (-h, y1, h)], (0, 0, 1), density, paint); ob = stone(base, 0.8, tone=ochre)
    wall('bloque', 0.595, -0.10, 0.70, 170, ob); wall('azulejo', 0.650, 0.70, 0.91, 380, tiles('low')); wall('canto', 0.668, 0.905, 0.940, 170, ob); f1 = flare(1.05) - 0.01
    quarter('vuelo', [(-0.650, 0.70, 0.650), (0.650, 0.70, 0.650), (0.595, 0.70, 0.595), (-0.595, 0.70, 0.595)][::-1], (0, -1, 0), 40, ob); quarter('alero', [(-0.668, 0.905, 0.668), (0.668, 0.905, 0.668), (0.65, 0.905, 0.65), (-0.65, 0.905, 0.65)][::-1], (0, -1, 0), 40, ob)
    quarter('tejadillo', [(-0.668, 0.940, 0.668), (0.668, 0.940, 0.668), (f1, 1.085, f1), (-f1, 1.085, f1)], (0, 0.29, 0.145), 200, ob)

    # rocalla
    def rocky(c, P, q, cloud, veil): b = buds(P[0], P[1], P[2], 0.075, 74); c = mix(c, lin((158, 98, 60)), 0.9); c = mix(c, lin((224, 170, 112)), step(0.35, 0.95, b) * 0.75); c = mix(c, lin((92, 58, 38)), step(0.22, 0.02, b) * 0.7); c = mix(c, lin((228, 200, 140)), step(0.10, 0.08, np.sqrt((P[0] + 0.76) ** 2 + (P[1] - 0.45) ** 2 + (P[2] - 0.38) ** 2)) * 0.8); return mix(c, lin((84, 60, 44)), step(0.16, -0.02, P[1] + 0.12 * (veil - 0.5)) * 0.7)
    piece('rocalla', rocks, (-1.20, -0.13, -1.20), (1.20, 0.62, 1.20), 0.026, 1500, 100, stone(rocks, 0.6, dark=0.45, tone=rocky, relief=0.004), center=(0, -0.6, 0), error=0.02)

    # vaso: un cuarto, repetido cuatro veces
    n = 14; s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(BOWL, axis=0).T))]); d = np.gradient(BOWL, s, axis=0); a = np.linspace(0, np.pi / 2, n + 1); P, N, uv = [], [], []
    for (r, y), (dr, dy), v in zip(BOWL, d, s):
        for t in a: P.append((r * np.sin(t), y, r * np.cos(t))); N.append((-dy * np.sin(t), dr, -dy * np.cos(t))); uv.append((t * 4.6, v))
    P, N, m = np.array(P), np.array(N), n + 1; T = [t for k in range(len(BOWL) - 1) for i in range(n) for t in ([k * m + i, (k + 1) * m + i, (k + 1) * m + i + 1], [k * m + i, (k + 1) * m + i + 1, k * m + i + 1])]
    for k in range(4): R = np.array([[np.cos(k * np.pi / 2), 0, np.sin(k * np.pi / 2)], [0, 1, 0], [-np.sin(k * np.pi / 2), 0, np.cos(k * np.pi / 2)]]); M.add(f'vaso:{k}', P @ R.T, N @ R.T, T, uv, 84, bowl_paint, share='vaso:0' if k else None)

    # boquillas de bronce alrededor de la rocalla, caño del pilar y el murete blanco con tapa que hay fuera
    q = [(0.026 * np.sin(t), -0.05, 0.026 * np.cos(t)) for t in np.arange(3) * 2 * np.pi / 3] + [(0, 0.085, 0.020)]; q = np.array(q); T3 = np.array([[0, 1, 3], [1, 2, 3], [2, 0, 3]])
    for k in range(NOZZLES):
        t = (k + 0.5) / NOZZLES * 2 * np.pi; R = np.array([[np.cos(t), 0, np.sin(t)], [0, 1, 0], [-np.sin(t), 0, np.cos(t)]]); v, nn, t3 = soft(q @ R.T + [NOZZLE_R * np.sin(t), 0, NOZZLE_R * np.cos(t)], T3)
        M.add(f'boquilla:{k}', v, nn, t3, np.tile([(0, 0), (0.05, 0), (0.025, 0.13)], (3, 1)), 80, flat((92, 74, 52)), share='boquilla:0' if k else None)
    def drum(name, c, prof, sides, density, paint, axis=None):                                      # los lados, redondos; las tapas, planas
        L = [np.array([(r * np.sin(t), y, r * np.cos(t)) for t in np.arange(sides) / sides * 2 * np.pi]) for r, y in prof]; V, T = rings(L); V = V if axis is None else V[:, axis]; V = V + np.array(c); G = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]]); T = T[np.linalg.norm(G, axis=1) > 1e-9]; V, G, T = soft(V, T)
        if axis is None: R = (V - np.array(c)) * [1, 0, 1]; G = np.where(np.abs(G[:, 1:2]) < 0.5, R / (np.linalg.norm(R, axis=1, keepdims=True) + 1e-9), G)
        split(name, V, G, T, density, paint)
    drum('murete', (-2.36, 0.05, -4.55), [(0.265, -0.30), (0.265, 0.375), (0.26, 0.38)], 14, 60, flat((206, 202, 192))); drum('tapa', (-2.36, 0.05, -4.55), [(0.26, 0.372), (0.3625, 0.375), (0.3625, 0.40), (0.001, 0.402)], 24, 60, flat((150, 156, 148)))
    drum('cano', (0, 2.86, 0.33), [(0.016, 0.0), (0.016, 0.085), (0.010, 0.085), (0.010, 0.05)], 7, 90, flat((96, 78, 54)), axis=[2, 0, 1])
    for _ in range(12):                                                                            # todo a la misma escala, la mayor que quepa
        try: M.pack(size, size); break
        except SystemExit:
            for c in M.charts: c['density'] *= 0.965
    print('escala', round(M.charts[0]['density'] / 290, 3)); img = M.bake(); print('pintado', round(time.time() - t0, 1), 's'); M.write(path, img, compress=True); return img


if __name__ == '__main__':
    import os, sys, time
    from bake import ROOT
    t0 = time.time(); dest = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'public/world/monuments/aguadora.glb'); img = build(dest, float(sys.argv[2]) if len(sys.argv) > 2 else 1.0)
    if len(sys.argv) > 1: img.save(dest[:-4] + '.png')
    print(round(time.time() - t0, 1), 's')
