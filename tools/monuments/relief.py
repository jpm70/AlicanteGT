"""Talla en relieve para las fachadas: hojas de acanto, tallos, roleos, flores y figuras dibujadas sobre un plano, cada una con lo que sobresale.
Un `Relief` es una lámina de alturas en metros (gana lo más alto); de ella salen la malla y la sombra propia. Todo con numpy y OpenCV."""
import cv2
import numpy as np
from sculpt import F, step


def curve(pts, n=7):
    """Línea suave por varios puntos (las columnas de más, como el grueso, también se suavizan)."""
    P = np.asarray(pts, float); P = np.concatenate([[2 * P[0] - P[1]], P, [2 * P[-1] - P[-2]]]); out = []
    for a, b, c, d in zip(P, P[1:], P[2:], P[3:]):
        for t in np.arange(n) / n: out.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return np.array(out + [P[-2]])


def coil(c, r, a0, turns, side=1, end=.2, n=26):
    """Espiral que empieza a `r` metros de `c`, con ángulo `a0` (grados), y se cierra. `side` 1: a izquierdas."""
    u = np.linspace(0, 1, max(8, int(n * turns))); a = np.radians(a0) + side * 2 * np.pi * turns * u; R = r * (end + (1 - end) * (1 - u) ** .85); return np.stack([c[0] + R * np.cos(a), c[1] + R * np.sin(a)], 1)


def near(P, X, Y):
    """De cada punto, a qué altura de la línea cae (0-1), a qué distancia le queda y de qué lado (positivo, a su izquierda)."""
    D = P[1:, :2] - P[:-1, :2]; L = np.hypot(*D.T) + 1e-9; S = np.concatenate([[0], np.cumsum(L)]); best = np.full(X.shape, 1e9, F); t = np.zeros(X.shape, F); s = np.zeros(X.shape, F)
    for (ax, ay), (dx, dy), l, o in zip(P[:-1, :2], D, L, S):
        k = np.clip(((X - ax) * dx + (Y - ay) * dy) / (l * l), 0, 1); ex, ey = X - ax - k * dx, Y - ay - k * dy; d = ex * ex + ey * ey; m = d < best
        best[m] = d[m]; t[m] = ((o + k * l) / S[-1])[m]; s[m] = np.where(dx * ey - dy * ex >= 0, 1, -1)[m]
    return t, np.sqrt(best), s, S[-1]


class Relief:
    def __init__(self, x0, x1, y0, y1, res=200):
        self.x0, self.y1, self.res = x0, y1, res; self.X, self.Y = (a.astype(F) for a in np.meshgrid(np.arange(x0 + .5 / res, x1, 1 / res), np.arange(y1 - .5 / res, y0, -1 / res))); self.H = np.zeros(self.X.shape, F)

    def window(self, P, m):
        P = np.asarray(P); h, w = self.H.shape; i = lambda v, n: int(np.clip(v, 0, n)); return np.s_[i((self.y1 - P[:, 1].max() - m) * self.res, h):i((self.y1 - P[:, 1].min() + m) * self.res + 1, h), i((P[:, 0].min() - m - self.x0) * self.res, w):i((P[:, 0].max() + m - self.x0) * self.res + 1, w)]

    def put(self, w, h): self.H[w] = np.maximum(self.H[w], h)

    def leaf(self, pts, w, h, lobes=5, base=.4, curl=.6, z=0., slant=1.1, tip=.86, gap=.42):
        """Hoja de acanto a lo largo de una línea: medio ancho `w`, relieve `h`, gajos a cada lado y la punta vuelta hacia fuera."""
        P = curve(pts); q = self.window(P, w * 1.2); X, Y = self.X[q], self.Y[q]
        if not X.size: return self
        t, a, s, L = near(P, X, Y); W = w * (base + (1 - base) * np.clip(np.sin(np.pi * np.clip(t, 0, 1) ** .72), 0, 1) ** .8) * (1 - .55 * step(tip, 1., t)); ph = lobes * (t - slant * a / L) + .15 + .5 * (s > 0) * .4; c = np.abs(np.sin(np.pi * ph)) ** .75
        e = a / (W * (1 - gap + gap * c) + 1e-6); body = np.sqrt(np.clip(1 - e * e, 0, 1)) ** .7; fold = 1 - .38 * np.exp(-(a / (.13 * w)) ** 2); dome = 1 - .55 * (1 - c) * step(.10, .55, a / (W + 1e-6))
        self.put(q, np.where(e < 1, z + h * body * fold * dome * (.72 + .28 * step(0, .35, t) + curl * step(.62, .97, t)), 0).astype(F)); return self

    def stem(self, pts, r0, r1=None, h=.02, z=0., groove=True):
        """Tallo redondo que adelgaza, con una acanaladura a lo largo."""
        P = np.asarray(pts, float) if len(pts) > 14 else curve(pts); r1 = r0 if r1 is None else r1; q = self.window(P, max(r0, r1) * 1.1); t, a, s, L = near(P, self.X[q], self.Y[q]); r = r0 + (r1 - r0) * t; e = a / r
        self.put(q, np.where(e < 1, z + h * np.sqrt(np.clip(1 - e * e, 0, 1)) * (1 - (.30 * np.exp(-(e / .22) ** 2) if groove else 0)), 0).astype(F)); return self

    def rose(self, x, y, r, h, n=6, z=0., turn=0.):
        """Flor abierta: dos vueltas de pétalos y el botón."""
        q = self.window([(x, y)], r * 1.05); u, v = self.X[q] - x, self.Y[q] - y; d = np.hypot(u, v) / r; a = np.arctan2(u, v) + turn
        for R, k, o, m in ((1., .75, 0, 1.), (.62, 1., np.pi / n, .8)): c = np.abs(np.cos((a + o) * n / 2)); e = d / (R * (.60 + .40 * c ** .5)); self.put(q, np.where(e < 1, z + h * k * (.35 + .65 * np.sin(np.pi * np.clip(e, 0, 1) ** .8)) * (.55 + .45 * c ** .6) * m, 0).astype(F))
        self.put(q, np.where(d < .26, z + h * (.55 + .55 * np.sqrt(np.clip(1 - (d / .26) ** 2, 0, 1))), 0).astype(F)); return self

    def ball(self, x, y, r, z=0., h=None, ry=None, turn=0.):
        """Bulto redondo u ovalado."""
        ry = ry or r; q = self.window([(x, y)], max(r, ry) * 1.05); u, v = self.X[q] - x, self.Y[q] - y; c, s = np.cos(np.radians(turn)), np.sin(np.radians(turn)); e = ((u * c + v * s) / r) ** 2 + ((-u * s + v * c) / ry) ** 2
        self.put(q, np.where(e < 1, z + (h or r) * np.sqrt(np.clip(1 - e, 0, 1)), 0).astype(F)); return self

    def limb(self, pts, h=1., z=0.):
        """Miembro redondeado por varios puntos (x, y, radio): sobresale `h` veces su radio."""
        P = curve(pts, 5); q = self.window(P, P[:, 2].max() * 1.05); t, a, s, L = near(P, self.X[q], self.Y[q]); D = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(P[:, :2], axis=0).T))]); r = np.interp(t * L, D, P[:, 2]).astype(F); e = a / r
        self.put(q, np.where(e < 1, z + h * r * np.sqrt(np.clip(1 - e * e, 0, 1)), 0).astype(F)); return self

    def scroll(self, c, r, a0, turns=1.25, side=1, h=.03, w=.17, leaves=4, flower=.34, z=0., tail=(), spread=1., end=.24):
        """Roleo: un tallo que se enrosca, con hojas por fuera que se abren hacia delante y una flor en medio. `tail`: puntos por los que llega el tallo."""
        S = coil(c, r, a0, turns, side, end); P = np.concatenate([curve([*tail, S[0]])[:-1], S]) if len(tail) else S; self.stem(P, w * r, w * r * .55, h * .8, z)
        for k in range(leaves):
            i = int((k + .15) / leaves * len(S) * .78); g = S[min(i + 2, len(S) - 1)] - S[max(i - 1, 0)]; g /= np.hypot(*g) + 1e-9; o = np.array([g[1], -g[0]]) * side; m = r * (1.1 - .10 * k) * spread; b = S[i] - g * .10 * r
            self.leaf([b, b + g * .42 * m + o * .16 * m, b + g * .74 * m + o * .50 * m, b + g * .66 * m + o * .92 * m, b + g * .40 * m + o * 1.0 * m], r * .40 * spread, h, 4, z=z + h * .18 * (k % 2), curl=.7)
            if k < leaves - 1: self.leaf([b, b + g * .34 * m - o * .10 * m, b + g * .56 * m - o * .32 * m], r * .22, h * .75, 3, z=z)
        if flower: self.rose(c[0], c[1], r * flower, h * .95, 6, z)
        return self

    def crook(self, pts, r, side=1, w=.5, h=.05, z=0., turns=.85, lobes=6, start=None, more=2):
        """Hoja grande que sube por `pts` y cuya punta se enrosca sobre sí misma (radio `r`, hacia `side`), con otras más pequeñas que le salen por fuera."""
        P = curve(pts); g = P[-1] - P[-2]; g /= np.hypot(*g); o = np.array([-g[1], g[0]]) * side; c = P[-1] + o * r; a0 = np.degrees(np.arctan2(*(P[-1] - c)[::-1])); S = np.concatenate([P[:-1], coil(c, r, a0, turns, side, .30, 22)])
        for k in range(more):
            i = int(len(P) * (.35 + .5 * k / max(1, more - 1)) if more > 1 else len(P) * .7); i = min(i, len(S) - 3); d = S[i + 2] - S[i]; d /= np.hypot(*d) + 1e-9; n = np.array([d[1], -d[0]]) * side; m = r * (1.5 - .25 * k); b = S[i]
            self.leaf([b, b + d * .45 * m + n * .22 * m, b + d * .72 * m + n * .62 * m, b + d * .55 * m + n * .98 * m], r * .42, h * .85, 4, z=z, curl=.7)
        self.leaf(S[::3], r * w, h, lobes, base=.45, z=z + h * .25, curl=.35, tip=.93); self.ball(*c, r * .33, z + h * .35, h * .75); return self

    def fan(self, x, y, r, n=7, h=.04, z=0., wide=80, w=.17, top=1.):
        """Palmeta: hojas en abanico desde un pie, la de en medio más alta."""
        order = sorted(range(n), key=lambda k: -abs(k - (n - 1) / 2))
        for k in order:
            u = (k - (n - 1) / 2) / ((n - 1) / 2) if n > 1 else 0; a = np.radians(u * wide); l = r * (1 - .26 * abs(u) ** 1.5) * (top if k == (n - 1) / 2 else 1); b = np.radians(np.clip(u * wide * 1.55, -170, 170)); p1 = (x + np.sin(a) * l * .45, y + np.cos(a) * l * .45)
            p2 = (p1[0] + np.sin(a) * l * .34, p1[1] + np.cos(a) * l * .34); p3 = (p2[0] + np.sin(b) * l * .24, p2[1] + np.cos(b) * l * .24); self.leaf([(x, y), p1, p2, p3], r * w, h * (1 - .2 * abs(u)), 4, base=.25, z=z + h * .25 * (1 - abs(u)))
        return self

    def mirror(self, x=0.):
        """Repite a la izquierda de `x` lo que hay a la derecha."""
        c = (x - self.x0) * self.res - .5; i = np.arange(self.H.shape[1]); j = np.clip(np.round(2 * c - i).astype(int), 0, self.H.shape[1] - 1); self.H = np.where((i < c)[None], np.maximum(self.H[:, j], 0), self.H); return self

    def at(self, x, y, H=None):
        """Altura en unos puntos (0 fuera de la lámina)."""
        H = self.H if H is None else H; u, v = (np.asarray(x) - self.x0) * self.res - .5, (self.y1 - np.asarray(y)) * self.res - .5; shape = np.shape(u); u, v = np.ravel(u).astype(F), np.ravel(v).astype(F); out = np.empty(len(u), F)
        for i in range(0, len(u), 30000): out[i:i + 30000] = cv2.remap(H, u[None, i:i + 30000], v[None, i:i + 30000], cv2.INTER_LINEAR, borderValue=0)[0]
        return out.reshape(shape)

    def mesh(self, cell=.01, z=0., floor=.003, back=0., mask=None):
        """Malla de lo que sobresale más de `floor`, cuyo borde baja hasta `back`; con `mask` (lo que forma el panel), el panel entero con su fondo. Devuelve vértices y triángulos."""
        k = max(1, round(cell * self.res)); H = cv2.blur(self.H, (k, k))[k // 2::k, k // 2::k] if k > 1 else self.H; X, Y = self.X[k // 2::k, k // 2::k], self.Y[k // 2::k, k // 2::k]; on = H > floor if mask is None else mask[k // 2::k, k // 2::k]; m, n = H.shape
        P = np.stack([X, Y, np.where(on, H + z, z + back)], -1).reshape(-1, 3); a = np.arange(m * n).reshape(m, n); A, B, C, D = (q.ravel() for q in (a[:-1, :-1], a[:-1, 1:], a[1:, 1:], a[1:, :-1])); O = on.ravel(); q = O[A] | O[B] | O[C] | O[D] if mask is None else O[A] & O[B] & O[C] & O[D]; A, B, C, D = A[q], B[q], C[q], D[q]
        z_ = P[:, 2]; s = np.abs(z_[A] - z_[C]) < np.abs(z_[B] - z_[D]); T = np.concatenate([np.where(s[:, None], np.stack([A, D, C], 1), np.stack([A, D, B], 1)), np.where(s[:, None], np.stack([A, C, B], 1), np.stack([D, C, B], 1))]); used = np.unique(T); r = np.full(m * n, -1); r[used] = np.arange(len(used)); return P[used], r[T]


def hollow(H, res, reach=.12):
    """Cuánta sombra recoge cada punto de una lámina de alturas: 0 en lo que sobresale, 1 en el fondo de un hueco."""
    o, w, tot = 0, 1., 0
    for k in range(5): s = reach / 2 ** k; o = o + w * np.clip((cv2.GaussianBlur(H, (0, 0), s * res * .5) - H) / (s * .55), 0, 1); tot += w; w *= .85
    return np.clip(o / tot * 1.6, 0, 1)


def look(R, light=(-.45, .62, .64), base=(226, 208, 176)):
    """Foto rápida de una talla, con el sol arriba a la izquierda."""
    gy, gx = np.gradient(R.H, 1 / R.res); N = np.stack([-gx, gy, np.ones_like(gx)], -1); N /= np.linalg.norm(N, axis=2, keepdims=True); l = np.clip(N @ (np.array(light) / np.linalg.norm(light)), 0, 1) * .75 + .32; return np.clip(np.array(base) * (l * (1 - .62 * hollow(R.H, R.res)))[..., None], 0, 255).astype(np.uint8)
