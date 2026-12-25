"""Escultura por volúmenes para los monumentos de la ciudad. Una figura es una función que da la distancia a su superficie (negativa por dentro);
aquí están las piezas (elipsoides, cápsulas, cajas), las fundiciones suaves entre ellas, el paso a malla y el sombreado propio que se guarda en la textura.
Las usan los modelos de esta carpeta (gabriel_miro.py…). Todo con numpy: los puntos van en tres vectores (x, y, z)."""
import numpy as np

F = np.float32


# ---------- piezas ----------
def ell(p, c, r):
    """Elipsoide de centro c y radios r (distancia aproximada, exacta cerca de la superficie)."""
    x, y, z = (p[0] - c[0]), (p[1] - c[1]), (p[2] - c[2])
    k0 = np.sqrt((x / r[0]) ** 2 + (y / r[1]) ** 2 + (z / r[2]) ** 2) + 1e-6
    k1 = np.sqrt((x / r[0] ** 2) ** 2 + (y / r[1] ** 2) ** 2 + (z / r[2] ** 2) ** 2) + 1e-6
    return k0 * (k0 - 1.0) / k1


def cap(p, a, b, ra, rb=None):
    """Cápsula de a hasta b; el radio pasa de ra a rb."""
    rb = ra if rb is None else rb
    bx, by, bz = b[0] - a[0], b[1] - a[1], b[2] - a[2]
    x, y, z = p[0] - a[0], p[1] - a[1], p[2] - a[2]
    t = np.clip((x * bx + y * by + z * bz) / (bx * bx + by * by + bz * bz), 0, 1)
    return np.sqrt((x - bx * t) ** 2 + (y - by * t) ** 2 + (z - bz * t) ** 2) - (ra + (rb - ra) * t)


def chain(p, pts, k=0.0):
    """Cápsulas encadenadas: pts = [(x, y, z, radio)…]."""
    d = None
    for a, b in zip(pts, pts[1:]):
        e = cap(p, a, b, a[3], b[3])
        d = e if d is None else (smin(d, e, k) if k else np.minimum(d, e))
    return d


def box(p, c, h, r=0.0):
    """Caja de centro c y semilados h, con los cantos redondeados r."""
    qx, qy, qz = np.abs(p[0] - c[0]) - h[0] + r, np.abs(p[1] - c[1]) - h[1] + r, np.abs(p[2] - c[2]) - h[2] + r
    out = np.sqrt(np.maximum(qx, 0) ** 2 + np.maximum(qy, 0) ** 2 + np.maximum(qz, 0) ** 2)
    return out + np.minimum(np.maximum(qx, np.maximum(qy, qz)), 0) - r


# ---------- cómo se juntan ----------
def smin(a, b, k):
    """Unión fundida: a menos de k una de otra, la junta se rellena."""
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k * 0.25


def smax(a, b, k):
    return -smin(-a, -b, k)


def cut(a, b, k):
    """Quita b de a, con el borde suavizado k."""
    return smax(a, -b, k)


def turn(p, c, ax=0.0, ay=0.0, az=0.0):
    """Los puntos vistos desde un sistema con origen c girado (radianes; primero ay, luego ax, luego az)."""
    x, y, z = p[0] - c[0], p[1] - c[1], p[2] - c[2]
    if ay: x, z = x * np.cos(ay) - z * np.sin(ay), x * np.sin(ay) + z * np.cos(ay)
    if ax: y, z = y * np.cos(ax) + z * np.sin(ax), -y * np.sin(ax) + z * np.cos(ax)
    if az: x, y = x * np.cos(az) + y * np.sin(az), -x * np.sin(az) + y * np.cos(az)
    return x, y, z


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# ---------- ruido ----------
def _hash(i, j, k, s):
    n = (i * 73856093) ^ (j * 19349663) ^ (k * 83492791) ^ (s * 2654435761 & 0x7FFFFFFF)
    n = (n ^ (n >> 13)) * 1274126177 & 0x7FFFFFFF
    return ((n ^ (n >> 16)) & 0xFFFF).astype(F) / 65535.0


def noise(x, y, z, seed=0):
    """Ruido suave de 0 a 1, de una unidad de grano."""
    xi, yi, zi = np.floor(x), np.floor(y), np.floor(z)
    u, v, w = x - xi, y - yi, z - zi
    u, v, w = u * u * (3 - 2 * u), v * v * (3 - 2 * v), w * w * (3 - 2 * w)
    i, j, k = xi.astype(np.int64), yi.astype(np.int64), zi.astype(np.int64)
    out = 0
    for a in (0, 1):
        for b in (0, 1):
            for c in (0, 1):
                out = out + _hash(i + a, j + b, k + c, seed) * (u if a else 1 - u) * (v if b else 1 - v) * (w if c else 1 - w)
    return out.astype(F)


def fbm(x, y, z, octaves=4, seed=0):
    s, a, t = 0, 0.5, 0
    for o in range(octaves):
        s = s + a * noise(x * 2 ** o + o * 17.3, y * 2 ** o + o * 9.1, z * 2 ** o + o * 5.7, seed + o); t += a; a *= 0.5
    return s / t


# ---------- medidas sobre la figura ----------
def normals(f, P, e):
    """Hacia dónde mira la superficie en cada punto (por diferencias de la distancia, a ±e)."""
    x, y, z = P
    n = np.stack([f((x + e, y, z)) - f((x - e, y, z)), f((x, y + e, z)) - f((x, y - e, z)), f((x, y, z + e)) - f((x, y, z - e))])
    return n / (np.linalg.norm(n, axis=0) + 1e-9)


def shade(f, P, N, reach):
    """Cuánta luz del cielo entra en cada punto (1 = todo despejado): mira cuánto hueco hay delante a varias distancias, hasta `reach`."""
    o = np.zeros_like(P[0]); w = 1.0; tot = 0
    for h in (reach / 16, reach / 8, reach / 4, reach / 2, reach):
        d = f((P[0] + N[0] * h, P[1] + N[1] * h, P[2] + N[2] * h))
        o += w * np.clip((h - d) / h, 0, 1); tot += w; w *= 0.8
    return np.clip(1 - o / tot * 1.25, 0, 1)


def _fill(job):
    f, axes = job; return [f(tuple(np.meshgrid(*a, indexing='ij'))) for a in axes]


def mesh(f, lo, hi, cell, block=24, pool=None):
    """Pasa la figura a malla (redes de superficie): vértices y triángulos hacia fuera. Solo calcula los bloques que toca la superficie. `pool`: procesos entre los que repartirlos (f tiene que ser una función del módulo)."""
    n = [int(np.ceil((hi[a] - lo[a]) / cell)) for a in range(3)]
    n = [((v + block - 1) // block) * block for v in n]
    D = np.full([v + 1 for v in n], 1e3, F)
    axis = [np.arange(v + 1, dtype=F) * cell + lo[a] for a, v in enumerate(n)]
    c = [axis[a][block // 2::block] for a in range(3)]
    X, Y, Z = np.meshgrid(*c, indexing='ij')
    near = np.abs(f((X, Y, Z))) < cell * block * 1.05
    sign = f((X, Y, Z))
    part = lambda i, j, k: np.s_[i * block:(i + 1) * block + 1, j * block:(j + 1) * block + 1, k * block:(k + 1) * block + 1]
    for i, j, k in np.argwhere(~near): D[part(i, j, k)] = sign[i, j, k]
    todo = [part(*c) for c in np.argwhere(near)]; jobs = [(f, [[axis[a][s[a]] for a in range(3)] for s in todo[i:i + 12]]) for i in range(0, len(todo), 12)]      # los bloques que toca la superficie, al final: mandan en los bordes que comparten
    for s, d in zip(todo, (d for r in (pool.imap(_fill, jobs) if pool else map(_fill, jobs)) for d in r)): D[s] = d
    inside = D < 0
    # en cada cubo que cruza la superficie, un vértice: la media de los cortes de sus aristas
    acc = np.zeros([v for v in n] + [3], F); cnt = np.zeros(n, F)
    for a in range(3):
        s0 = [slice(None)] * 3; s1 = [slice(None)] * 3; s0[a] = slice(0, -1); s1[a] = slice(1, None)
        d0, d1 = D[tuple(s0)], D[tuple(s1)]
        hit = np.argwhere(inside[tuple(s0)] != inside[tuple(s1)])
        t = d0[tuple(hit.T)] / (d0[tuple(hit.T)] - d1[tuple(hit.T)])
        q = hit.astype(F); q[:, a] += t
        b, d = (a + 1) % 3, (a + 2) % 3
        for ob in (0, -1):
            for od in (0, -1):
                cell_i = hit.copy(); cell_i[:, b] += ob; cell_i[:, d] += od
                ok = np.all((cell_i >= 0) & (cell_i < np.array(n)), axis=1)
                np.add.at(acc, tuple(cell_i[ok].T), q[ok]); np.add.at(cnt, tuple(cell_i[ok].T), 1)
    cells = np.argwhere(cnt > 0)
    idx = np.full(n, -1, np.int64); idx[tuple(cells.T)] = np.arange(len(cells))
    V = acc[tuple(cells.T)] / cnt[tuple(cells.T)][:, None] * cell + np.array(lo, F)
    T = []
    for a in range(3):
        s0 = [slice(None)] * 3; s1 = [slice(None)] * 3; s0[a] = slice(0, -1); s1[a] = slice(1, None)
        i0, i1 = inside[tuple(s0)], inside[tuple(s1)]
        hit = np.argwhere(i0 != i1); up = i0[tuple(hit.T)]
        b, d = (a + 1) % 3, (a + 2) % 3
        ok = (hit[:, b] > 0) & (hit[:, d] > 0) & (hit[:, b] < n[b]) & (hit[:, d] < n[d]); hit, up = hit[ok], up[ok]
        q = []
        for ob, od in ((-1, -1), (0, -1), (0, 0), (-1, 0)):
            h = hit.copy(); h[:, b] += ob; h[:, d] += od; q.append(idx[tuple(h.T)])
        q = np.stack(q, 1); q = np.where(up[:, None], q, q[:, ::-1])
        T.append(q[:, [0, 1, 2]]); T.append(q[:, [0, 2, 3]])
    return V.astype(F), np.concatenate(T).astype(np.uint32)


# ---------- vista previa ----------
def preview(f, eye, target, fov, w, h, far, sun=(-0.45, 0.7, 0.55), steps=90, scale=1.0):
    """Foto rápida de la figura en gris claro, para comparar con la real. Devuelve la imagen (h, w, 3) de 0 a 255."""
    eye, target = np.array(eye, F), np.array(target, F)
    fw = target - eye; fw /= np.linalg.norm(fw); ri = np.cross(fw, [0, 1, 0]); ri /= np.linalg.norm(ri); up = np.cross(ri, fw)
    t = np.tan(np.radians(fov) / 2)
    u, v = np.meshgrid((np.arange(w) + 0.5 - w / 2) / (h / 2) * t, -(np.arange(h) + 0.5 - h / 2) / (h / 2) * t)
    d = (fw[None, None] + ri[None, None] * u[..., None] + up[None, None] * v[..., None]).reshape(-1, 3).astype(F)
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    T = np.zeros(len(d), F); live = np.arange(len(d)); hit = np.zeros(len(d), bool)
    for _ in range(steps):
        q = eye + d[live] * T[live][:, None]; s = f((q[:, 0], q[:, 1], q[:, 2]))
        T[live] += s * 0.85
        done = s < 0.02 * scale; hit[live[done]] = True
        live = live[~done & (T[live] < far)]
        if not len(live): break
    img = np.full((len(d), 3), 60.0, F); i = np.flatnonzero(hit)
    q = eye + d[i] * T[i][:, None]; P = (q[:, 0], q[:, 1], q[:, 2]); N = normals(f, P, 0.05 * scale)
    ao = shade(f, P, N, 5 * scale); L = np.array(sun, F); L /= np.linalg.norm(L)
    lit = np.clip(N.T @ L, 0, 1) * 0.62 + (0.30 + 0.16 * N[1]) * ao + 0.10 * ao
    img[i] = (np.clip(lit, 0, 1)[:, None] ** 0.8 * np.array([236, 222, 214], F))
    return img.reshape(h, w, 3)
