"""Interiores, género y nombres de los locales de planta baja -> public/world/shops.webp (2048 x 2680, con transparencia).
Todo es propio: cada local se monta con piezas sencillas (cajas, cilindros, elipses y siluetas) sobre un mapa de profundidad visto de frente, y se ilumina con luz de techo, sombras suaves y oclusión.
Una celda de 512 px (6,4 m) por tipo de local, 4 por fila, en el orden de ROOMS (src/world/fronts.ts), con tres láminas de arriba abajo:
  fondo (2,8 m de alto, opaco) · muebles del centro (1,5 m, con transparencia) · género junto al cristal (1,5 m, con transparencia)
Debajo, los nombres de src/world/shopnames.json: 8 por fila, 256 x 40 px, en el canal de transparencia.
Uso: python tools/make_shop_textures.py [tipo…]   (con nombres de tipo, solo saca una vista previa de esos en el fichero de la variable VISTA)"""
import json, math, os, random, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont

PX, SS = 80, 3                                  # píxeles por metro y sobremuestreo
K, CW, HB, HM = PX * SS, 512, 224, 120          # ancho de celda y altos de las láminas
W = CW / PX                                     # 6,4 m
F = "C:/Windows/Fonts/"
R = random.Random(7)


def lin(c):
    """0xRRGGBB (sRGB) o terna ya lineal -> lineal"""
    if isinstance(c, (tuple, list, np.ndarray)): return np.array(c, np.float32)
    v = np.array([(c >> 16) & 255, (c >> 8) & 255, c & 255], np.float32) / 255
    return np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4).astype(np.float32)


def font(name, px): return ImageFont.truetype(F + name, max(6, int(px)))


class Lamina:
    """Lienzo con profundidad. Metros, con el origen abajo a la izquierda; z crece hacia quien mira."""
    def __init__(s, h, back=None):
        s.h, s.H, s.W = h, int(round(h * K)), CW * SS
        s.solid = back is not None
        s.Z = np.full((s.H, s.W), 0.0 if s.solid else -9.0, np.float32)
        s.C = np.zeros((s.H, s.W, 3), np.float32)
        if s.solid: s.C[:] = lin(back)
        s.NX, s.NY, s.E = (np.zeros((s.H, s.W), np.float32) for _ in range(3)); s.A = np.ones((s.H, s.W), np.float32)

    def _win(s, x, y, w, h):
        a, b, c, d = int(round(x * K)), int(round((x + w) * K)), s.H - int(round((y + h) * K)), s.H - int(round(y * K))
        A, B, C, D = max(a, 0), min(max(b, a + 1), s.W), max(c, 0), min(max(d, c + 1), s.H)
        if A >= B or C >= D: return None
        u = (np.arange(A, B) + .5 - a) / max(b - a, 1); v = 1 - (np.arange(C, D) + .5 - c) / max(d - c, 1)
        return slice(C, D), slice(A, B), u[None, :].astype(np.float32), v[:, None].astype(np.float32)

    def _put(s, r, c, m, z, col, nx=0., ny=0., e=0.):
        zz = s.Z[r, c]; m = m & (zz < z)
        s.Z[r, c] = np.where(m, z, zz)
        col = np.broadcast_to(col, m.shape + (3,))
        s.C[r, c][m] = col[m]
        for a, v in ((s.NX, nx), (s.NY, ny), (s.E, e)): a[r, c][m] = np.broadcast_to(v, m.shape)[m]

    def box(s, x, y, w, h, z, col, e=0., pat=None, bev=0.):
        q = s._win(x, y, w, h)
        if q is None: return
        r, c, u, v = q; co = np.broadcast_to(lin(col), (v.shape[0], u.shape[1], 3))
        if pat is not None: co = co * pat(u * w, v * h, x, y)[..., None]
        nx = ny = 0.
        if bev:
            nx = np.where(u * w < bev, -.8, np.where((1 - u) * w < bev, .8, 0.)); ny = np.where((1 - v) * h < bev, .8, np.where(v * h < bev, -.8, 0.))
        s._put(r, c, np.ones((v.shape[0], u.shape[1]), bool), z, co, np.broadcast_to(nx, co.shape[:2]), np.broadcast_to(ny, co.shape[:2]), e)

    def cyl(s, x, y, w, h, z, col, e=0., top=1., hor=False):
        """Cilindro de pie (o tumbado, hor) de ancho w; top < 1 lo estrecha hacia arriba"""
        q = s._win(x, y, w, h)
        if q is None: return
        r, c, u, v = q; k = 1 + (top - 1) * v; t = (v * 2 - 1) + 0 * u if hor else (u * 2 - 1) / k
        m = np.abs(t) < 1; n = np.sqrt(np.clip(1 - t * t, 0, 1)); rad = (h if hor else w) / 2
        s._put(r, c, m, z + rad * n, lin(col), 0. if hor else t, t if hor else 0., e)

    def ell(s, x, y, rx, ry, z, col, e=0., rz=None):
        q = s._win(x - rx, y - ry, 2 * rx, 2 * ry)
        if q is None: return
        r, c, u, v = q; a, b = u * 2 - 1, v * 2 - 1; d = a * a + b * b
        s._put(r, c, d < 1, z + (rz or min(rx, ry)) * np.sqrt(np.clip(1 - d, 0, 1)), lin(col), a, b, e)

    def poly(s, pts, z, col, folds=0., e=0., bulge=0.):
        """Silueta; folds: pliegues de tela, bulge: abombado de lado a lado"""
        xs, ys = [p[0] for p in pts], [p[1] for p in pts]; q = s._win(min(xs), min(ys), max(xs) - min(xs), max(ys) - min(ys))
        if q is None: return
        r, c, u, v = q; im = Image.new("L", (s.W, s.H)); ImageDraw.Draw(im).polygon([(p[0] * K, s.H - p[1] * K) for p in pts], fill=255)
        m = np.asarray(im)[r, c] > 0; nx, dz = 0., 0.
        if folds: ph = R.random() * 6; g = u * (max(xs) - min(xs)); nx = folds * np.sin(g * 70 + ph + 1.5 * np.sin(g * 23 + ph)) * np.clip(1.15 - v, .15, 1)
        if bulge: t = u * 2 - 1; nx = nx + t * bulge; dz = bulge * .12 * np.sqrt(np.clip(1 - t * t, 0, 1))
        s._put(r, c, m, z + dz, lin(col), np.broadcast_to(nx, m.shape), 0., e)

    def text(s, x, y, h, txt, col, z=None, f="arialbd.ttf", e=0., center=False, maxw=None):
        ft = font(f, h * K * 1.25); b = ft.getbbox(txt); w = (b[2] - b[0]) / K
        if maxw and w > maxw: return s.text(x, y, h * maxw / w, txt, col, z, f, e, center)
        if center: x -= w / 2
        im = Image.new("L", (b[2] - b[0] + 4, b[3] - b[1] + 4)); ImageDraw.Draw(im).text((2 - b[0], 2 - b[1]), txt, fill=255, font=ft)
        q = s._win(x, y, im.width / K, im.height / K)
        if q is None: return
        r, c, u, v = q; m = np.asarray(im.resize((u.shape[1], v.shape[0])))
        m = m > 110; zz = s.Z[r, c] + .001 if z is None else z
        s._put(r, c, m, zz, lin(col), 0., 0., e)

    def vinyl(s, x, y, w, h, a):
        """Deja translúcida una franja (vinilo al ácido)"""
        r, c, _, _ = s._win(x, y, w, h); s.A[r, c] = a

    # ---- luz
    def _sh(s, dy, dx):
        o = np.full_like(s.Z, -9.); H, Wd = s.H, s.W
        o[dy:, max(dx, 0):Wd + min(dx, 0)] = s.Z[:H - dy, max(-dx, 0):Wd - max(dx, 0)]
        return o

    def render(s, amb=.56, key=.6, warm=(1., .97, .92)):
        Z = s.Z; sh = np.zeros_like(Z); n = 0
        for sl in (.45, .9, 1.7):
            for lx in (-.4, .05, .45):
                oc = np.zeros(Z.shape, bool)
                for d in (.012, .025, .045, .07, .1, .14, .19, .25, .32, .4, .5, .62):
                    oc |= s._sh(int(d * K), int(lx * d * K)) > Z + d * sl + .006
                sh += oc; n += 1
        sh = 1 - sh / n
        ao = np.ones_like(Z); base = np.maximum(Z, -.6 if s.solid else -.05)
        for rad, k in ((.03, .5), (.1, .55), (.3, .5)): ao *= 1 - np.clip((blur(base, rad) - Z) / rad * k, 0, .55)
        L = np.array([.12, .62, .775]); nz = np.sqrt(np.clip(1 - s.NX ** 2 - s.NY ** 2, .05, 1))
        lam = np.clip((s.NX * L[0] + s.NY * L[1] + nz * L[2]) / L[2], .12, 1.75)
        up = .78 + .3 * (np.arange(s.H)[::-1] / K / 2.8)[:, None] if s.solid else 1.
        c = s.C * ((amb * ao * (.75 + .25 * nz) + key * sh * lam) * up)[..., None] * np.array(warm, np.float32)
        c = c + s.C * s.E[..., None]
        a = (Z > -5).astype(np.float32) * s.A
        c, a = down(c * a[..., None]), down(a[..., None])[..., 0]
        if not s.solid:
            f = np.clip(a, 1e-3, 1)[..., None]; rgb = c / f; b, ba = c, a[..., None]                       # color vecino debajo de lo transparente, para que no salgan halos
            for r in (2, 5, 14): b, ba = blur(b, r, 1), blur(ba, r, 1); rgb = np.where(a[..., None] > .02, rgb, np.where(ba > .004, b / np.maximum(ba, 1e-4), rgb))
            c = rgb
        c = np.clip(c, 0, 1); c = np.where(c <= .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055)
        return np.dstack([c, a])


def blur(a, rad, k=K):
    r = max(1, int(rad * k))
    for ax in (0, 1):
        p = np.concatenate([np.repeat(np.take(a, [0], ax), r + 1, ax), a, np.repeat(np.take(a, [-1], ax), r, ax)], ax).astype(np.float64); c = np.cumsum(p, ax); n = a.shape[ax]
        a = ((np.take(c, range(2 * r + 1, 2 * r + 1 + n), ax) - np.take(c, range(0, n), ax)) / (2 * r + 1)).astype(np.float32)
    return a


def down(a): h, w, c = a.shape; return a.reshape(h // SS, SS, w // SS, SS, c).mean((1, 3))


# ---- materiales
def wood(u, v, x, y): return 1 + .10 * np.sin(v * 95 + 2.2 * np.sin(u * 2.3 + x * 5) + y * 31) + .06 * np.sin(v * 310 + u * 4) + 0 * u
def woodv(u, v, x, y): return 1 + .10 * np.sin(u * 95 + 2.2 * np.sin(v * 2.3 + y * 5) + x * 31) + .06 * np.sin(u * 310 + v * 4) + 0 * v
def tiles(sz, j=.012, amt=.35, off=False):
    def f(u, v, x, y):
        r = np.floor((v + y) / sz); a = np.mod(u + x + (r * sz * .5 if off else 0), sz * (2 if off else 1)); return np.where((a < j) | (np.mod(v + y, sz) < j), 1 - amt, 1. + .05 * np.sin(np.floor((u + x) / sz) * 7.7 + r * 3.1))
    return f
def boards(sz, j=.012): return lambda u, v, x, y: np.where(np.mod(u + x, sz) < j, .55, 1.) * woodv(u, v, x, y)
def slats(sz): return lambda u, v, x, y: np.where(np.mod(v + y, sz) < sz * .14, .55, 1.) + 0 * u
def grille(sz): return lambda u, v, x, y: np.where((np.mod(u + x, sz) < .3 * sz) & (np.mod(v + y, sz) < .3 * sz), .45, 1.)
def pick(l): return R.choice(l)
def rnd(a, b): return a + (b - a) * R.random()

# ---- piezas
PACK = [0xc8332a, 0xe0a22c, 0x2f6db0, 0x3b8a46, 0xf0ece2, 0xe8702a, 0x7a3a22, 0xf2d24a, 0x1f8a8a, 0xd85a7a, 0x3a3f58, 0xffffff]
def shelf(s, x, y, w, d=.28, col=0xe8e4dc, t=.03): s.box(x, y, w, t, d, col)
def goods(s, x, w, y, z, hmax, pal=PACK, hmin=.45, wmin=.05, wmax=.14, rep=3):
    """Hilera de paquetes, latas y botellas sobre una balda, repetidos como en un lineal"""
    e = x + w
    while x < e - wmin:
        ww, hh, col, k, lab = rnd(wmin, wmax), hmax * rnd(hmin, .95), pick(pal), R.random(), pick(pal)
        for _ in range(R.randint(1, rep)):
            if x + ww > e: break
            if k < .55: s.box(x, y, ww * .95, hh, z, col, bev=.004); s.box(x + ww * .15, y + hh * .35, ww * .65, hh * .3, z + .003, lab)
            elif k < .8: s.cyl(x, y, ww * .92, hh * .8, z - .03, col); s.cyl(x + .002, y + hh * .2, ww * .9, hh * .35, z - .029, lab)
            else: bottle(s, x + ww * .1, y, z - .02, hh, col, ww * .75)
            x += ww
        x += .008
def bottle(s, x, y, z, h, col, w=.075, lab=0xf0e6cc):
    s.cyl(x, y, w, h * .62, z, col); s.cyl(x, y + h * .62, w, h * .12, z, col, top=.4); s.cyl(x + w * .32, y + h * .72, w * .36, h * .26, z + w * .2, col); s.cyl(x + w * .28, y + h * .93, w * .44, h * .07, z + w * .2, pick([0x1a1a1a, 0xb8902a, 0x8a1a1a])); s.cyl(x + .001, y + h * .16, w - .002, h * .3, z + .002, lab)
def cable_lamp(s, x, y, top, col=0x222222, r=.13, z=.22): s.box(x - .006, y, .012, top - y, z, 0x181818); s.poly([(x - r, y - .1), (x + r, y - .1), (x + r * .3, y + .06), (x - r * .3, y + .06)], z + .02, col, bulge=.6); s.ell(x, y - .11, r * .8, .03, z + .04, 0xfff0c8, e=1.6)
def picture(s, x, y, w, h, col=None, fr=0x2a2420, z=.03):
    s.box(x, y, w, h, z, fr, bev=.012); s.box(x + .03, y + .03, w - .06, h - .06, z + .001, 0xf3efe6); a, b, c = (pick([0x2f6a8a, 0xd08a3a, 0x3f7a5a, 0xb8482e, 0xe8c87a, 0x26364a, 0xc9b79a]) for _ in range(3)); m = .06
    s.box(x + m, y + m, w - 2 * m, h - 2 * m, z + .002, col or a); s.box(x + m, y + m, w - 2 * m, (h - 2 * m) * rnd(.3, .55), z + .003, b); s.ell(x + w * rnd(.35, .65), y + h * rnd(.5, .7), h * .11, h * .11, z + .003, c, rz=.004)
def plant(s, x, y, z, h, w=.35, pot=0xb0603a, leaf=(0x2f6a34, 0x3f8040, 0x265a30, 0x5a9a4a), n=34):
    s.cyl(x - w * .24, y, w * .48, h * .28, z, pot, top=1.2)
    for _ in range(n):
        a = rnd(-1.25, 1.25); l = h * rnd(.35, .75); bx, by = x, y + h * .27; ex, ey = bx + math.sin(a) * l * .8 * w / max(h * .55, .01), by + math.cos(a) * l * .95; nx, ny = -(ey - by), ex - bx; q = math.hypot(nx, ny) or 1; t = rnd(.022, .045)
        mx, my = (bx + ex) / 2 + rnd(-.02, .02), (by + ey) / 2 + .03; s.poly([(bx, by), (mx + nx / q * t, my + ny / q * t), (ex, ey), (mx - nx / q * t, my - ny / q * t)], z + rnd(0, .12), pick(leaf), bulge=.5)
def flowers(s, x, y, z, w, h, cols, bucket=0x8d9499, n=46):
    s.cyl(x, y, w, h * .42, z, bucket, top=1.15)
    for _ in range(n // 2): a = x + w * rnd(-.05, 1.05); s.poly([(x + w * .5, y + h * .4), (a, y + h * rnd(.6, .95)), (a + .03, y + h * rnd(.55, .8))], z + .02, pick([0x3a7a3a, 0x2f6a34, 0x5a9444]))
    for _ in range(n): s.ell(x + w * rnd(-.12, 1.12), y + h * rnd(.55, 1.), .034, .03, z + rnd(.05, .14), pick(cols))
def garment(s, x, y, w, h, z, col, sleeves=True):
    sh = y + h
    if sleeves: s.poly([(x, sh - .03), (x + w * .36, sh), (x + w * .64, sh), (x + w, sh - .03), (x + w * 1.1, sh - h * .55), (x + w * .9, sh - h * .56), (x + w * .84, sh - h * .3), (x + w * .86, y), (x + w * .14, y), (x + w * .16, sh - h * .3), (x + w * .1, sh - h * .56), (x - w * .1, sh - h * .55)], z, col, folds=.35, bulge=.3)
    else: s.poly([(x + w * .22, sh), (x + w * .78, sh), (x + w * .72, sh - h * .35), (x + w, y), (x, y), (x + w * .28, sh - h * .35)], z, col, folds=.5, bulge=.3)
def rail(s, x, y, w, z, pal, h=.85, n=None):
    """Barra con prendas vistas de canto"""
    s.box(x, y, w, .025, z + .1, 0x9a9da0); a = x + .02
    while a < x + w - .05:
        ww = rnd(.035, .06); hh = h * rnd(.75, 1.); s.poly([(a, y - .04), (a + ww * .5, y + .005), (a + ww, y - .05), (a + ww * 1.05, y - hh), (a - ww * .05, y - hh)], z + rnd(0, .12), pick(pal), folds=.3, bulge=.7); a += ww * .92
def folded(s, x, y, w, z, pal, n=4):
    for i in range(n): s.box(x + rnd(0, .012), y + i * .05, w, .046, z + rnd(-.01, .01), pick(pal), bev=.015)
def mannequin(s, x, z, h=1.45, top=0xc8463a, bot=0x2a3550, skin=0xe8dccb, dress=False):
    k = h / 1.75; y = .12
    s.box(x - .16, 0.07, .32, .05, z, 0xd8d8d4)
    if dress: s.poly([(x - .09 * k, y + 1.05 * k), (x + .09 * k, y + 1.05 * k), (x + .25 * k, y + .45 * k), (x - .25 * k, y + .45 * k)], z + .05, top, folds=.55, bulge=.4); legs = skin
    else: legs = bot
    for d in (-.075, .075): s.cyl(x + (d - .065) * k, y + (.08 if not dress else 0), .13 * k, .86 * k, z, legs, top=1.15)
    s.poly([(x - .2 * k, y + 1.42 * k), (x - .07 * k, y + 1.5 * k), (x + .07 * k, y + 1.5 * k), (x + .2 * k, y + 1.42 * k), (x + .15 * k, y + 1.1 * k), (x + .17 * k, y + .84 * k), (x - .17 * k, y + .84 * k), (x - .15 * k, y + 1.1 * k)], z + .06, top, folds=.3, bulge=.6)
    for d in (-1, 1): s.cyl(x + d * .235 * k - .045 * k, y + .85 * k, .09 * k, .56 * k, z + .02, top if R.random() < .7 else skin)
    s.cyl(x - .04 * k, y + 1.46 * k, .08 * k, .12 * k, z + .02, skin); s.ell(x, y + 1.62 * k, .075 * k, .1 * k, z + .03, skin)
def shoe(s, x, y, z, col, w=.24, heel=False):
    if heel: s.poly([(x, y + .02), (x + w * .12, y), (x + w * .5, y), (x + w * .8, y + .09), (x + w * .96, y), (x + w, y), (x + w, y + .15), (x + w * .8, y + .15), (x + w * .45, y + .06), (x, y + .045)], z, col, bulge=.5)
    else: s.poly([(x, y + .02), (x, y + .06), (x + w * .35, y + .085), (x + w * .6, y + .13), (x + w, y + .13), (x + w * .98, y + .02)], z, col, bulge=.6); s.box(x, y, w, .025, z + .02, pick([0xf2efe8, 0x2a2420, 0xd8c8a8]))
def bag(s, x, y, z, w, col): s.box(x, y, w, w * .72, z, col, bev=.02); s.box(x + w * .1, y + w * .4, w * .8, .015, z + .005, 0xc9a24a); s.poly([(x + w * .25, y + w * .7), (x + w * .3, y + w * 1.15), (x + w * .7, y + w * 1.15), (x + w * .75, y + w * .7), (x + w * .68, y + w * .7), (x + w * .64, y + w * 1.06), (x + w * .36, y + w * 1.06), (x + w * .32, y + w * .7)], z - .01, col)
def books(s, x, w, y, z, h, pal=(0x7a2a24, 0x24446a, 0x2f5a3a, 0xd8b45a, 0xe9e0cc, 0x1f1f24, 0xb8562a, 0x4a7a92, 0xc83a3a, 0xf0ede4, 0x5a3a5a)):
    e = x + w
    while x < e - .02: ww = rnd(.018, .045); hh = h * rnd(.68, .96); s.box(x, y, ww * .94, hh, z + rnd(-.02, .02), pick(pal), bev=.004); s.box(x + ww * .2, y + hh * .62, ww * .55, hh * .1, z + .025, 0xe8dcae); x += ww
def cover(s, x, y, w, h, z):
    a, b = pick(PACK), pick(PACK); s.box(x, y, w, h, z, a, bev=.004); s.box(x + w * .12, y + h * .62, w * .76, h * .08, z + .002, 0xffffff); s.box(x + w * .12, y + h * .5, w * .5, h * .05, z + .002, 0xf4e6b0); s.ell(x + w * .5, y + h * .26, w * .27, h * .16, z + .001, b, rz=.004)
def chair(s, x, z, col=0x5a3a22, h=.86, seat=.45):
    for d in (0, .36): s.box(x + d, 0, .03, h if d else h, z, col)
    s.box(x, seat, .39, .045, z + .2, col, bev=.01); s.box(x, h - .14, .39, .1, z + .01, col, bev=.01); s.box(x, h - .3, .39, .06, z + .01, col)
    for d in (.01, .35): s.box(x + d, 0, .028, seat, z + .22, col)
def table(s, x, z, w=.7, h=.74, col=0x8a5a34, leg=0x2a2a2c, cloth=None):
    if cloth is not None: s.poly([(x - .03, h), (x + w + .03, h), (x + w + .06, h - .42), (x - .06, h - .42)], z + .3, cloth, folds=.35); s.box(x - .03, h, w + .06, .02, z + .33, cloth)
    else: s.box(x, h, w, .035, z + .35, col, pat=wood, bev=.008)
    s.cyl(x + w / 2 - .035, .03, .07, h - .03, z + .1, leg); s.box(x + w / 2 - .22, 0, .44, .035, z + .15, leg)
def stool(s, x, z, col=0x7a4a2a, h=.74): s.cyl(x - .16, h - .05, .32, .06, z, col); s.cyl(x - .02, .03, .04, h - .06, z + .05, 0x8d9094); s.box(x - .17, .24, .34, .02, z + .08, 0x8d9094); s.cyl(x - .17, 0, .34, .03, z + .04, 0x8d9094)
def monitor(s, x, y, z, w=.52, on=0x9ec4dc, e=.7): s.box(x + w * .42, y, w * .16, .12, z - .02, 0x2a2b2e); s.box(x, y + .1, w, w * .6, z, 0x1b1c1f, bev=.01); s.box(x + .015, y + .118, w - .03, w * .6 - .035, z + .002, on, e=e); s.box(x + .04, y + .15 + w * .3, w * .4, .02, z + .003, 0xffffff, e=e)
def counter(s, x, w, h, z, body, top, pat=None): s.box(x, 0, w, h - .05, z, body, pat=pat); s.box(x - .03, h - .05, w + .06, .05, z + .05, top, bev=.01); s.box(x, 0, w, .09, z - .04, 0x222224)
def vitrine(s, x, w, y, h, z, fr=0xc8ccd0):
    """Expositor de cristal: solo el marco y un brillo; lo de dentro se dibuja antes, algo más atrás"""
    for a in (x, x + w - .02): s.box(a, y, .02, h, z, fr)
    s.box(x, y + h - .02, w, .025, z, fr); s.box(x, y, w, .03, z, fr)
def fruit(s, x, y, w, h, z, col, r=.045, crate=0xb98a52):
    """Caja inclinada llena de fruta"""
    s.box(x, y, w, .05, z + .2, crate, pat=wood)
    row = 0; yy = y + .05
    while yy < y + h:
        xx = x + r + (row % 2) * r
        while xx < x + w - r * .5: s.ell(xx + rnd(-.004, .004), yy + r * .6, r, r * .95, z + .16 - row * .035, pick(col)); xx += r * 1.95
        yy += r * 1.35; row += 1
    for a in (x - .01, x + w - .01): s.box(a, y, .02, h * .8, z + .19, crate)
def tag(s, x, y, z, txt, bg=0xffffff, fg=0xc8241c, w=.16, h=.1): s.box(x, y, w, h, z, bg); s.text(x + w / 2, y + h * .22, h * .5, txt, fg, z + .002, center=True, maxw=w * .85)
def pan(s, x, y, z, w=.3, h=.13, col=0xb87434): s.ell(x + w / 2, y + h * .5, w / 2, h / 2, z, col); [s.poly([(x + w * a, y + h * .5), (x + w * (a + .05), y + h * .5), (x + w * (a + .12), y + h * .93), (x + w * (a + .07), y + h * .93)], z + h * .52, 0xe0b070) for a in (.28, .45, .62)]
def washer(s, x, y, z, w=.72, h=1.0, body=0xc6cacd): s.box(x, y, w - .02, h - .02, z, body, bev=.012); s.ell(x + w / 2 - .01, y + h * .42, .25, .25, z + .01, 0x8f959a, rz=.05); s.ell(x + w / 2 - .01, y + h * .42, .2, .2, z + .062, 0x1f2a33, rz=.015); s.ell(x + w / 2 - .07, y + h * .42 + .07, .05, .035, z + .08, 0x9ab4c4, rz=.004); s.box(x + .05, y + h - .2, w - .12, .12, z + .012, 0x23262a); s.box(x + w * .58, y + h - .17, .14, .06, z + .015, 0x6fd0ff, e=.9)
def screen(s, x, y, w, h, z, col, e=.8): s.box(x - .03, y - .03, w + .06, h + .06, z, 0x17181a, bev=.01); s.box(x, y, w, h, z + .002, col, e=e)
def lights(s, y, n, z=.05, col=0xfff1d0): [s.ell(W * (i + .5) / n, y, .05, .05, z, col, e=1.5) for i in range(n)]


# ---- locales: cada función devuelve (fondo, centro, delante)
def L(back): return Lamina(HB / PX, back), Lamina(HM / PX), Lamina(HM / PX)

def bar():
    b, m, f = L(0x6b4a30); b.box(0, 0, W, 2.8, .0, 0xd9c3a0); b.box(0, 0, W, 1.25, .04, 0x7a4c2a, pat=boards(.16)); b.box(0, 1.25, W, .06, .07, 0x5a361c, bev=.01)
    for x0 in (.3, 3.35): 
        b.box(x0, 1.32, 2.6, 1.25, .03, 0x3a2416, pat=wood); b.box(x0 + .06, 1.38, 2.48, 1.13, .035, 0xa8743a, e=.35)
        for y in (1.42, 1.78, 2.14): shelf(b, x0 + .05, y, 2.5, .24, 0x4a2c18); a = x0 + .1; 
        for y in (1.45, 1.81, 2.17):
            a = x0 + .09
            while a < x0 + 2.45: bottle(b, a, y, .1, rnd(.25, .32), pick([0x2f5a2a, 0x6a2a18, 0xc88a2a, 0x1f2f1f, 0xd8d8cc, 0x8a1f1f, 0x274a6a]), .07, pick([0xf0e6cc, 0xd8b45a, 0xb8302a])); a += rnd(.085, .11)
    b.box(2.97, 1.55, .32, .8, .06, 0x1d2321); b.text(3.13, 2.18, .07, "TAPAS", 0xf2efe6, .07, center=True, maxw=.28); [b.box(3.01, 2.08 - i * .09, rnd(.14, .24), .018, .07, 0xe8e4d8) for i in range(6)]
    screen(b, 5.2, 2.0, .9, .52, .3, 0x3f8a3f); b.box(5.2, 2.24, .9, .01, .31, 0xe8f0e0, e=.6); b.ell(5.65, 2.25, .1, .1, .305, 0x58a558, e=.6, rz=.004)
    counter(m, .1, 5.0, 1.08, .3, 0x6a3f22, 0xc9b9a0, pat=boards(.32)); m.box(1.5, 1.08, 1.7, .05, .36, 0xb8bcc0)
    for i in range(7): m.ell(1.64 + i * .235, 1.17, .1, .045, .3, pick([0xe8c87a, 0xc8502a, 0x6a8a3a, 0xf0e6d0, 0xb87a3a]))
    vitrine(m, 1.5, 1.7, 1.12, .25, .42); m.cyl(3.7, 1.08, .09, .32, .3, 0xd0d4d8); m.box(3.58, 1.34, .34, .07, .4, 0xd8dcdf, bev=.01); [m.cyl(3.62 + i * .11, 1.41, .03, .09, .42, c) for i, c in enumerate((0x1a1a1a, 0xc8241c, 0xe0a22c))]
    for x in (.55, 1.25, 1.95, 2.7, 3.4, 4.1): stool(m, x, .75)
    for x in (.5, 4.3): table(f, x, .2, .62, 1.02, 0x7a4c2a); stool(f, x - .2, .35); stool(f, x + .85, .35); f.cyl(x + .2, 1.055, .07, .16, .45, 0xe8b84a); f.box(x + .36, 1.055, .12, .1, .45, 0xd8d8d4)
    return b, m, f

def restaurante():
    b, m, f = L(0xd8a878); b.box(0, 0, W, .95, .04, 0x8a4a2e, pat=boards(.4)); b.box(0, .95, W, .05, .07, 0x6a3620, bev=.01); lights(b, 2.55, 5)
    for x, w, h in ((.35, .7, .55), (1.25, .5, .7), (3.9, .8, .6), (5.25, .6, .75)): picture(b, x, 1.45, w, h)
    b.box(2.1, 1.1, 1.45, 1.4, .1, 0x4a2c1a, pat=wood)
    for i in range(6):
        for j in range(6): b.ell(2.24 + i * .235, 1.24 + j * .22, .06, .06, .16, pick([0x2a1a14, 0x3a1518, 0x203a20])); b.ell(2.24 + i * .235, 1.24 + j * .22, .03, .03, .2, pick([0x8a1a1a, 0xb8902a, 0x1a1a1a]))
    for x in (.15, 1.75, 3.4, 5.0):
        chair(m, x - .1, .0, 0x4a2c1a, .95); chair(m, x + .95, .0, 0x4a2c1a, .95); table(m, x + .28, .2, .72, cloth=pick([0xf4efe6, 0xf4efe6, 0xa83a2e]))
        for d in (.42, .74): m.cyl(x + d, .76, .055, .15, .5, 0xdfe8ea, top=1.25); m.ell(x + d + .05, .775, .1, .018, .52, 0xffffff)
        m.cyl(x + .6, .76, .05, .2, .52, 0x2a3a24)
    f.box(2.8, 0, .5, 1.3, .1, 0x3a2a1e, bev=.02); f.box(2.84, .05, .42, 1.2, .11, 0x20302a); f.text(3.05, 1.08, .09, "MENÚ", 0xf4efe0, .12, center=True, f="segoescb.ttf", maxw=.36); [f.box(2.89, .95 - i * .09, rnd(.18, .32), .02, .12, 0xe6e0cc) for i in range(8)]
    for x in (.35, 5.95): plant(f, x, 0, .1, 1.25, .5, 0x3a3f42, n=44)
    f.box(1.0, 0, 1.3, .42, .1, 0x5a3a24, pat=boards(.2)); [plant(f, 1.15 + i * .25, .25, .12, .5, .3, n=16) for i in range(5)]
    return b, m, f

def cafeteria():
    b, m, f = L(0xe8d8bc); b.box(0, 0, W, 1.5, .02, 0x4f7a78, pat=tiles(.15, off=True)); b.box(0, 1.5, W, .05, .05, 0xefe6d2, bev=.01); lights(b, 2.6, 6, col=0xffe0a8)
    for i, t in enumerate(("CAFÉS", "HELADOS", "TOSTADAS")):
        x = .4 + i * 1.95; b.box(x, 1.75, 1.6, .68, .05, 0x22282a, bev=.01); b.text(x + .8, 2.24, .11, t, 0xf4d890, .06, center=True); [(b.box(x + .12, 2.12 - j * .085, rnd(.6, .95), .02, .06, 0xe8e6dc), b.box(x + 1.28, 2.12 - j * .085, .18, .02, .06, 0xe8e6dc)) for j in range(4)]
    b.box(.2, 1.0, 5.9, .06, .35, 0x7a4c2a, pat=wood); b.box(2.4, 1.06, .95, .5, .3, 0xc4c8cb, bev=.02); b.box(2.46, 1.42, .83, .1, .31, 0x2a2b2e); [b.cyl(2.55 + i * .28, 1.18, .08, .09, .33, 0x1f1f22) for i in range(3)]; [b.cyl(2.5 + i * .11, 1.56, .08, .07, .25, 0xffffff) for i in range(7)]
    for i in range(9): b.cyl(.35 + i * .2, 1.06, .13, .24, .2, pick([0x7a4a2a, 0x3a2216, 0xd8c8a0])); b.cyl(.35 + i * .2, 1.3, .13, .03, .2, 0x2a2a2c)
    for i in range(8): b.cyl(3.7 + i * .28, 1.06, .16, .2, .2, pick([0xffffff, 0xe8dcc4, 0xb8d0cc]))
    m.box(.3, .1, 3.9, .72, .2, 0xe6ddca, pat=boards(.3)); m.box(.3, 0, 3.9, .1, .16, 0x3a2a20); m.box(.32, .82, 3.86, .05, .3, 0xffffff)
    for i in range(13): c = pick([0xf6e6c0, 0xd86a7a, 0x6a3a22, 0x9ad0b0, 0xf0b0c0, 0xf4d84a, 0xffffff, 0xb0763a]); m.box(.36 + i * .295, .87, .27, .05, .28, 0xc4c8cb); m.ell(.495 + i * .295, .93, .125, .07, .2, c); m.ell(.45 + i * .295, .97, .07, .05, .22, c)
    vitrine(m, .3, 3.9, .87, .36, .42, 0xd8dcdf); m.box(.3, 1.21, 3.9, .03, .3, 0xf4f4f0, e=.2); m.box(4.35, 0, .9, 1.1, .2, 0x6a4024, pat=boards(.3)); monitor(m, 4.55, 1.08, .3, .4)
    for x in (.5, 2.55, 4.7): table(f, x + .28, .15, .62, col=0xe9e4da); chair(f, x - .12, .05, 0x7a4a2a); chair(f, x + .95, .05, 0x7a4a2a); f.cyl(x + .5, .775, .08, .07, .45, 0xffffff); f.cyl(x + .68, .775, .06, .16, .45, 0xc8a06a)
    return b, m, f

def panaderia():
    b, m, f = L(0xf0e0c0); b.box(0, 0, W, 1.0, .03, 0xefe9dc, pat=tiles(.2)); b.box(.15, .75, 6.1, 1.75, .05, 0x8a5a30, pat=boards(.5)); lights(b, 2.62, 7, col=0xffe0a0)
    for y in (.8, 1.24, 1.68): shelf(b, .2, y, 6.0, .3, 0x9a6a3a)
    for i in range(6):
        x = .25 + i * 1.0; b.box(x, 1.71, .86, .22, .28, 0xa87a46, pat=wood)
        for j in range(8): b.cyl(x + .05 + j * .1, 1.8, .075, rnd(.42, .52), .16, pick([0xc88a44, 0xb87434, 0xd8a058]), top=.7)
    for y in (.83, 1.27):
        x = .28
        while x < 5.95: w = rnd(.24, .36); pan(b, x, y, .18, w, rnd(.13, .18), pick([0xb87434, 0xa4622a, 0xc88a44, 0x8a4e24, 0xd8a85a])); x += w * 1.02
    for i in range(6): tag(b, .5 + i * 1.0, 1.72, .33, pick(["1,20", "0,95", "1,50", "2,10"]), 0x22282a, 0xf4f0e0)
    m.box(.2, 0, 4.4, .6, .2, 0x9a6a3e, pat=boards(.25)); m.box(.2, .6, 4.4, .05, .32, 0xf4efe6); m.box(.2, .86, 4.4, .025, .28, 0xdfe6e8)
    for y, r in ((.65, .055), (.885, .05)):
        x = .3
        while x < 4.45: c = pick([0xd89a4a, 0xf4e6d0, 0x6a3a22, 0xe8b85a, 0xd85a5a, 0xf0d8a0]); [m.ell(x + j * r * 2.1, y + r * .8, r, r * .85, .22, c) for j in range(4)]; x += r * 8.7
    vitrine(m, .2, 4.4, .6, .58, .4); m.box(4.75, 0, 1.2, 1.02, .2, 0x9a6a3e, pat=boards(.25)); m.box(4.72, 1.02, 1.26, .04, .3, 0xf4efe6); monitor(m, 5.0, 1.05, .25, .38)
    f.box(0, 0, W, .5, .0, 0xe8dcc4, pat=boards(.8)); f.box(0, .5, W, .04, .3, 0xf6f0e4); x = .12
    while x < 6.1:
        k, w = R.random(), rnd(.42, .6)
        if k < .34: f.cyl(x + w / 2 - .03, .54, .06, .13, .1, 0xffffff); f.ell(x + w / 2, .68, w * .48, .02, .12, 0xffffff); c = pick([0x6a3a22, 0xf6eede, 0xe8a0a8, 0xf0d080]); f.cyl(x + w * .14, .69, w * .72, .15, .0, c); [f.ell(x + w * (.2 + .1 * j), .86, .025, .025, .15, pick([0xc8241c, 0xffffff, 0x6a3a22])) for j in range(7)]
        elif k < .7: f.box(x, .54, w, .03, .28, 0x9a6a3e); [f.ell(x + .07 + (j % 4) * w * .24, .6 + (j // 4) * .07, .06, .05, .2 - .05 * (j // 4), pick([0xd89a4a, 0xc88038, 0xe8b85a])) for j in range(8)]
        else: f.cyl(x, .54, w, .16, .05, 0xb98a52); [f.cyl(x + .04 + j * w * .15, .62, .07, rnd(.4, .55), .1, pick([0xc88a44, 0xd8a058]), top=.65) for j in range(6)]
        x += w + rnd(.05, .14)
    return b, m, f

def alimentacion():
    b, m, f = L(0xe9e9e4); b.box(0, 2.35, W, .32, .06, 0x2f7a3a); lights(b, 2.75, 1)
    for y in (.12, .56, 1.0, 1.44, 1.86): shelf(b, 0, y, 4.55, .36, 0xf4f4f0); b.box(0, y - .005, 4.55, .045, .37, pick([0xf2d24a, 0xf2d24a, 0xffffff]))
    for y, h in ((.15, .4), (.6, .36), (1.04, .36), (1.48, .34), (1.9, .34)): goods(b, .03, 4.48, y, .3, h, rep=5)
    b.box(4.62, 0, 1.75, 2.25, .2, 0xdfe3e6, bev=.02); b.box(4.7, .12, 1.59, 2.0, .205, 0xf4fbff, e=.35)
    for y in (.16, .54, .92, 1.3, 1.68): shelf(b, 4.7, y, 1.59, .3, 0xffffff, .02); a = 4.73; 
    for y in (.18, .56, .94, 1.32, 1.7):
        a = 4.73
        while a < 6.2: c = pick([0xc8241c, 0x2f6db0, 0xe8702a, 0x3b8a46, 0xf2f2f2, 0x1a1a1a, 0xf2d24a]); [bottle(b, a + j * .085, y, .25, .3, c, .075, 0xffffff) for j in range(3) if a + j * .085 < 6.2]; a += .27
    b.box(5.48, .1, .03, 2.05, .42, 0xc4c8cb)
    for x0 in (.2, 3.0): 
        m.box(x0, 0, 2.3, 1.35, .1, 0xe4e4de)
        for y in (.1, .5, .9): shelf(m, x0, y, 2.3, .34, 0xf4f4f0); goods(m, x0 + .03, 2.24, y + .03, .3, .36, rep=5)
        m.box(x0, 1.33, 2.3, .06, .32, 0x2f7a3a)
    m.box(5.45, 0, .9, .9, .2, 0x3a4a52); m.box(5.42, .9, .96, .04, .3, 0x22282a); monitor(m, 5.6, .92, .25, .42)
    x = .1
    while x < 6.2:
        w = rnd(.45, .75); k = R.random()
        if k < .5: c = pick([0x9ad0ea, 0xc8241c, 0x3b8a46, 0xe8702a]); [[f.box(x + i * w / 2, j * .3, w / 2 - .01, .29, .1, c, bev=.02) for i in range(2)] for j in range(R.randint(1, 3))]
        elif k < .8: f.box(x, 0, w, .62, .05, 0xb98a52, pat=wood); goods(f, x + .02, w - .04, .62, .2, .3, rep=4)
        x += w + rnd(.05, .5)
    for x, t, c in ((.35, "OFERTA", 0xf2d24a), (2.4, "2x1", 0xffffff), (4.5, "OFERTA", 0xf2d24a)): f.box(x, .92, .8, .5, .32, c); f.text(x + .4, 1.24, .12, t, 0xc8241c, .33, center=True, maxw=.7); f.text(x + .4, .98, .18, pick(["0,99", "1,45", "2,30"]), 0x1d1d1f, .33, center=True, maxw=.7)
    return b, m, f

FR = dict(naranja=[0xf08a1c, 0xe87a14, 0xf49a30], tomate=[0xd8281c, 0xc82018, 0xe03a24], manzana=[0x9ab82a, 0x8aa824, 0xc03a24], limon=[0xf4d83a, 0xeccc2a], lechuga=[0x5a9a3a, 0x6aaa44, 0x4a8a30], uva=[0x4a2a5a, 0x3a2048], patata=[0xb8945a, 0xa8844a], pimiento=[0xd8281c, 0x3a8a34, 0xf0b41c], berenjena=[0x3a1f3a, 0x2f182f], cebolla=[0xd8a05a, 0xc88a44], melon=[0xd8c85a, 0x8aa84a])
def fruteria():
    b, m, f = L(0xe6e2d2); b.box(0, 0, W, 2.8, .01, 0xdfe6d4, pat=tiles(.2)); b.box(0, 2.3, W, .3, .06, 0x3b7d3a); b.text(3.2, 2.36, .16, "FRUTAS   Y   VERDURAS", 0xf8f4e4, .07, center=True, maxw=5.4)
    for j, y in enumerate((.15, .68, 1.2, 1.72)):
        shelf(b, 0, y, W, .3, 0x9a6a3e)
        for i in range(8): k = pick(list(FR)); fruit(b, .05 + i * .79, y + .03, .72, .32, .05, FR[k], .075 if k == "melon" else rnd(.036, .05)); 
        for i in range(8): tag(b, .3 + i * .79, y - .05, .36, pick(["1,99", "0,89", "2,50", "1,20", "3,40"]), pick([0xffffff, 0xf2d24a]), 0x1d1d1f, .2, .1)
    for x in (.6, 2.1, 5.4): [b.poly([(x + d, 2.28), (x + d + .05, 2.28), (x + d * 1.8 + .06, 1.95), (x + d * 1.8 - .01, 1.97)], .4, 0xf0cc30, bulge=.6) for d in (-.12, -.06, 0, .06, .12)]
    for l, n, y0 in ((m, 7, .35), (f, 8, .1)):
        w = W / n
        for r in range(3):
            for i in range(n): k = pick(list(FR)); fruit(l, i * w + .03, y0 + r * .33, w - .06, .34, .35 - r * .17, FR[k], .08 if k == "melon" else rnd(.04, .055)); tag(l, i * w + w * .35, y0 + r * .33 - .02, .6 - r * .17, pick(["1,99", "0,89", "2,50", "1,20", "3,40"]), pick([0xffffff, 0xf2d24a]), 0x1d1d1f, .22, .12)
        l.box(0, 0, W, y0, .3, 0x3b6a34, pat=boards(.2))
    return b, m, f

def farmacia():
    b, m, f = L(0xf2f5f4); med = [0xffffff, 0xffffff, 0xf2f6f8, 0x2f8ac0, 0x3aa06a, 0xe0483a, 0xf0b43a, 0x8ad0c0, 0xd85a8a]
    for x0 in (.15, 2.2, 4.25):
        b.box(x0, .5, 1.95, 1.75, .04, 0xffffff)
        for y in (.55, .88, 1.21, 1.54, 1.87): shelf(b, x0, y, 1.95, .24, 0xe8eeee, .02); goods(b, x0 + .02, 1.9, y + .02, .2, .27, med, .5, .05, .12, 4)
        b.box(x0, 0, 1.95, .48, .22, 0xe2e8e8, bev=.01); [b.box(x0 + .05 + i * .48, .06, .42, .36, .225, 0xf4f8f8, bev=.01) for i in range(4)]
    b.box(0, 2.3, W, .4, .08, 0x16734a); b.text(3.2, 2.4, .17, "FARMACIA", 0xffffff, .09, center=True, e=.5); [(b.box(x - .13, 2.46, .26, .08, .1, 0x5af09a, e=1.2), b.box(x - .04, 2.37, .08, .26, .1, 0x5af09a, e=1.2)) for x in (1.6, 4.8)]
    counter(m, .3, 2.5, 1.0, .2, 0xf4f6f5, 0xdfe6e4); counter(m, 3.4, 2.5, 1.0, .2, 0xf4f6f5, 0xdfe6e4); [m.box(x, .3, 2.5, .3, .21, 0x3aa06a) for x in (.3, 3.4)]; [monitor(m, x, 1.0, .25, .42) for x in (.8, 1.9, 3.9, 5.0)]
    for x in (.15, 2.35, 4.5):
        f.box(x, 0, 1.7, .4, .05, 0xf2f5f4); c = pick([0x8ad0c0, 0xf0c8d0, 0xb8dcea]); f.box(x + .1, .4, .72, 1.0, .06, c); f.box(x + .3, .66, .32, .42, .065, 0xffffff, bev=.02); f.box(x + .36, 1.08, .2, .13, .065, 0x2a5a5a, bev=.01); f.box(x + .34, .78, .24, .12, .07, pick([0x3aa06a, 0xf0a030, 0x2f8ac0])); f.box(x + .18, .48, .56, .1, .07, 0xffffff); f.text(x + .46, .5, .06, pick(["SOLAR", "CUIDADO", "BEBÉ", "DERMO"]), 0x2a5a5a, .075, center=True, maxw=.5)
        for i in range(5): bottle(f, x + .92 + i * .14, .4, .2, rnd(.22, .34), pick([0xffffff, 0xf0a030, 0x8ad0c0, 0x2f8ac0]), .1)
    return b, m, f

CL = [0x26334a, 0xd8c8b0, 0xb8443a, 0xf0ece4, 0x3a3a3e, 0x6a7a5a, 0xc89a4a, 0x8a4a5a, 0x4a7a9a, 0xe0b0b0, 0x1c1c20, 0x7a5a42]
def ropa():
    b, m, f = L(0xeae4da); b.box(2.35, 0, 1.7, 2.8, .02, 0xb59a7c, pat=boards(.14)); lights(b, 2.66, 8)
    for x0 in (.15, 4.2): 
        for y in (2.0, 1.0): rail(b, x0, y, 2.05, .1, [pick(CL) for _ in range(5)], .8)
        shelf(b, x0, 2.12, 2.05, .3, 0xd8cfc0); [folded(b, x0 + .08 + i * .4, 2.15, .32, .24, [pick(CL)] * 2, 4) for i in range(5)]
    for i, y in enumerate((.35, .8, 1.25, 1.7)): shelf(b, 2.42, y, 1.56, .3, 0xefe9de); [folded(b, 2.5 + j * .5, y + .03, .4, .24, [pick(CL)] * 3, R.randint(4, 6)) if (i + j) % 3 else bag(b, 2.55 + j * .5, y + .03, .22, .3, pick(CL)) for j in range(3)]
    for x in (.3, 4.3): m.box(x, .72, 1.6, .05, .4, 0xe8e0d2, pat=wood); [m.box(x + d, 0, .05, .72, .3, 0x2a2a2c) for d in (.05, 1.5)]; [folded(m, x + .08 + i * .38, .77, .32, .3, [pick(CL)] * 2, R.randint(3, 7)) for i in range(4)]
    rail(m, 2.3, 1.35, 1.5, .2, [pick(CL) for _ in range(4)], .95); [m.box(x, 0, .03, 1.38, .2, 0x9a9da0) for x in (2.28, 3.79)]; m.box(2.2, 0, 1.7, .03, .25, 0x9a9da0)
    f.box(0, 0, W, .09, .4, 0xe6dfd2)
    for x, t, bt, d in ((.55, 0xb8443a, 0x26334a, 0), (1.35, 0xe8dcc8, 0x3a3a3e, 1), (2.9, 0x26334a, 0xd8c8b0, 0), (3.65, 0xc89a4a, 0x1c1c20, 1), (5.15, 0x6a7a5a, 0x3a3a3e, 0), (5.9, 0x8a4a5a, 0x26334a, 1)): mannequin(f, x, .15, 1.4, t, bt, dress=bool(d))
    [bag(f, x, .09, .25, .3, pick(CL)) for x in (1.95, 4.35)]
    return b, m, f

def zapateria():
    b, m, f = L(0xece6da); sh = [0x7a4424, 0x1f1d1d, 0xc8a070, 0xb83a2e, 0xf0ece4, 0x26334a, 0x9a9da0, 0xd8a0a0]; lights(b, 2.66, 8)
    for x0 in (.15, 2.25, 4.35):
        b.box(x0, .3, 1.9, 2.15, .03, 0xd8c8b0 if x0 != 2.25 else 0xb08a62, pat=wood)
        for y in (.35, .76, 1.17, 1.58, 1.99): shelf(b, x0, y, 1.9, .28, 0xf4efe6)
        for y in (.38, .79, 1.2, 1.61, 2.02):
            if x0 == 2.25: [bag(b, x0 + .08 + i * .46, y, .18, .3, pick(sh)) for i in range(4)]
            else: 
                for i in range(6): c = pick(sh); shoe(b, x0 + .05 + i * .31, y, .2, c, .24, R.random() < .4)
    b.box(0, 0, W, .28, .25, 0xc9bca6)
    for x, h in ((.4, .5), (1.2, .8), (4.2, .65), (5.1, .45)): m.box(x, 0, .7, h, .2, 0xffffff, bev=.01); [shoe(m, x + .06 + i * .33, h, .3, pick(sh), .27, i > 0) for i in range(2)]
    m.box(2.3, .38, 1.6, .12, .3, 0x8a4a3a, bev=.04); [m.box(x, 0, .05, .38, .25, 0x2a2a2c) for x in (2.4, 3.75)]
    f.box(0, 0, W, .15, .35, 0xefe8dc)
    for x in (.15, 2.25, 4.4):
        for k, y in enumerate((.15, .5, .85)): f.box(x, y - .02 if k else 0, 1.8 - k * .3, .03 if k else .15, .3 - k * .1, 0xffffff); [shoe(f, x + .05 + i * .32, y + .01, .3 - k * .1, pick(sh), .27, R.random() < .4) for i in range(5 - k)]
        if x < 4: bag(f, x + 1.35, .86, .1, .34, pick(sh))
    return b, m, f

def libreria():
    b, m, f = L(0xe8dcc4); b.box(0, 0, W, 2.5, .02, 0x7a5030, pat=boards(.5)); lights(b, 2.65, 6)
    for x0 in (.05, 1.65, 3.25, 4.85):
        b.box(x0 - .03, 0, .05, 2.5, .3, 0x6a4326)
        for y in (.1, .5, .9, 1.3, 1.7, 2.08): shelf(b, x0, y, 1.55, .28, 0x8a5c38); books(b, x0 + .03, 1.5, y + .03, .22, .35) if R.random() < .82 else [cover(b, x0 + .06 + i * .3, y + .03, .24, .32, .2) for i in range(5)]
    b.box(0, 2.45, W, .06, .32, 0x6a4326)
    for x in (.3, 3.9): m.box(x, 0, 1.9, .7, .1, 0x8a5c38, pat=boards(.4)); m.box(x - .05, .7, 2.0, .05, .3, 0xa87448, bev=.01); [[m.box(x + i * .3, .75 + j * .035, .24, .032, .25, pick(PACK)) for j in range(R.randint(1, 7))] for i in range(6)]; [cover(m, x + .1 + i * .62, .98, .22, .3, .15) for i in range(3)]
    m.cyl(3.0, 0, .05, 1.45, .2, 0x9a9da0); [[cover(m, 2.72 + i * .21, .5 + j * .24, .18, .2, .3) for i in range(3)] for j in range(4)]
    f.box(0, 0, W, .4, .1, 0xa87448, pat=boards(.6)); f.box(0, .4, W, .04, .35, 0xefe6d4)
    for k, y in ((0, .44), (1, .84)):
        x = .1 + k * .15
        while x < 6.1: w = rnd(.2, .3); (cover(f, x, y, w, w * 1.35, .3 - k * .15) if R.random() < .8 else None); x += w + rnd(.05, .12)
        if not k: f.box(0, .8, W, .03, .15, 0xefe6d4)
    f.ell(4.9, 1.32, .15, .15, .2, 0x3a7aa8); f.ell(4.87, 1.35, .07, .06, .3, 0x5a9a4a)
    return b, m, f

def peluqueria():
    b, m, f = L(0xe9e4dc); b.box(0, 0, W, 2.8, .005, 0xcfd6d2); b.box(0, 0, W, .9, .02, 0xe9e4dc, pat=tiles(.3))
    for i in range(4):
        x = .2 + i * 1.55; b.box(x, 1.0, 1.15, 1.35, .05, 0xf8f0d8, e=.8); b.box(x + .05, 1.05, 1.05, 1.25, .055, 0x9fb0b6); b.poly([(x + .15, 1.1), (x + .55, 1.1), (x + 1.0, 2.2), (x + .6, 2.2)], .056, 0xb9c8cc); b.box(x - .05, .82, 1.25, .05, .32, 0x2a2b2e)
        for j in range(6): bottle(b, x + .02 + j * .17, .87, .2, rnd(.14, .24), pick([0xffffff, 0x1f1f22, 0xc8a04a, 0xd85a7a, 0x3a7a8a]), .06)
    lights(b, 2.6, 8)
    for i in range(4): x = .35 + i * 1.6; m.cyl(x + .28, .05, .1, .4, .2, 0xb8bcc0); m.box(x + .1, 0, .46, .05, .25, 0x9a9da0); m.box(x, .42, .66, .16, .3, 0x1c1c20, bev=.04); m.box(x + .04, .56, .58, .56, .2, 0x232327, bev=.05); m.box(x + .18, 1.14, .3, .16, .18, 0x1c1c20, bev=.04); [m.box(x + d, .68, .08, .05, .42, 0xb8bcc0) for d in (-.04, .62)]
    for x in (.1, 5.9): plant(f, x + .1, 0, .1, 1.1, .4, 0xf0ece4, n=30)
    f.box(1.0, 0, 1.5, .08, .2, 0xffffff); f.box(1.05, .08, .62, 1.3, .1, 0xeadfd2); f.ell(1.36, .95, .15, .2, .11, 0xe6c4a8, rz=.02); f.poly([(1.16, .8), (1.13, 1.12), (1.36, 1.24), (1.58, 1.12), (1.6, .7), (1.5, .75), (1.5, 1.05), (1.24, 1.05)], .14, 0x5a2f1a, folds=.5)
    shelf(f, 3.4, .5, 1.6, .2, 0xffffff); shelf(f, 3.4, .92, 1.6, .2, 0xffffff); [[bottle(f, 3.45 + i * .15, y, .1, rnd(.2, .32), pick([0xffffff, 0x1f1f22, 0xc8a04a, 0xd85a7a, 0x3a7a8a]), .08) for i in range(10)] for y in (.53, .95)]; [f.box(x, 0, .03, 1.35, .1, 0xc4c8cb) for x in (3.38, 4.99)]
    return b, m, f

def oficina():
    b, m, f = L(0xf0efea); b.box(1.9, 0, 2.6, 2.8, .03, 0x2b4a6a); b.text(3.2, 1.75, .22, pick(["INFORMACIÓN", "ATENCIÓN"]), 0xffffff, .04, center=True, e=.4, maxw=2.1); b.box(2.3, 1.6, 1.8, .03, .04, 0xe0a22c); lights(b, 2.65, 5, col=0xffffff)
    for x0 in (.15, 4.75): 
        b.box(x0, 0, 1.5, .85, .3, 0xd8d4ca, bev=.01); [b.box(x0 + .06 + i * .48, .08, .42, .7, .305, 0xe8e4da, bev=.01) for i in range(3)]
        for y in (1.0, 1.42): shelf(b, x0, y, 1.5, .28, 0xf4f1ea); x = x0 + .04; 
        for y in (1.03, 1.45):
            x = x0 + .04
            while x < x0 + 1.42: c = pick([0x2f5a86, 0xb5322c, 0x3a3f45, 0x3b7d4f, 0xe0a22c]); b.box(x, y, .075, .32, .2, c, bev=.004); b.box(x + .015, y + .18, .045, .08, .202, 0xffffff); x += .08
        picture(b, x0 + .3, 1.95, .9, .55, 0xd8e6ea)
    for x in (.35, 3.6): m.box(x, .72, 2.1, .04, .4, 0xc8a478, pat=wood); m.box(x + .05, 0, .05, .72, .35, 0x9a9da0); m.box(x + 2.0, 0, .05, .72, .35, 0x9a9da0); m.box(x + .1, .3, 1.9, .42, .2, 0xe8e6e0); monitor(m, x + .35, .76, .3); monitor(m, x + 1.2, .76, .3, .46, 0xe8f0f4); m.box(x + .9, .76, .22, .06, .35, 0xffffff); m.box(x + .6, .5, .5, .62, .02, 0x2a2b2e, bev=.06)
    plant(m, 6.05, 0, .1, 1.4, .5, 0xf0ece4, n=40)
    for i in range(4):                                                                                               # fichas de pisos y ofertas colgadas de cables
        x = .3 + i * 1.6; [f.box(x + d, 0, .008, 1.5, .1, 0xa8acb0) for d in (-.02, .96)]
        for r in range(3): 
            for k in range(3): xx, y = x + k * .32, .2 + r * .43; f.box(xx, y, .29, .38, .1, 0xffffff, e=.25); f.box(xx + .02, y + .17, .25, .19, .102, pick([0x7ab0d0, 0xd8b48a, 0x8ab87a, 0xc8d8e0]), e=.2); f.box(xx + .05, y + .17, .15, .1, .104, pick([0xe8dcc4, 0xc87a4a, 0xf4f0e6]), e=.2); f.box(xx + .03, y + .11, .16, .02, .102, 0xb5322c); f.box(xx + .03, y + .07, .22, .012, .102, 0x8a8c90); f.box(xx + .03, y + .04, .18, .012, .102, 0x8a8c90)
    return b, m, f

def clinica():
    b, m, f = L(0xf4f7f8); b.box(0, 0, W, 1.05, .02, 0xcfe4ea); b.box(3.4, 0, 2.85, 2.8, .03, 0x2a7f9a); lights(b, 2.65, 6, col=0xffffff); b.ell(4.82, 1.9, .3, .3, .035, 0xffffff, rz=.005, e=.4); b.box(4.76, 1.72, .12, .36, .045, 0x2a7f9a); b.box(4.64, 1.84, .36, .12, .045, 0x2a7f9a)
    for y in (1.15, 1.45, 1.75, 2.05): shelf(b, .25, y, 2.9, .12, 0xffffff, .02); b.box(.25, y + .02, 2.9, .26, .01, 0xf8fcff, e=.35)
    for y in (1.18, 1.48, 1.78, 2.08):
        for i in range(12): x, c = .33 + i * .235, pick([0x1c1c20, 0x7a4424, 0x8a8c90, 0x26334a, 0xb83a2e]); [(b.ell(x + d, y + .05, .042, .035, .1, c, rz=.01), b.ell(x + d, y + .05, .03, .024, .115, 0xcfe0e8, rz=.004)) for d in (.03, .125)]; b.box(x + .06, y + .055, .04, .01, .11, c)
    counter(m, 3.3, 2.4, 1.08, .3, 0xffffff, 0xe6ecee); m.box(3.3, .35, 2.4, .08, .31, 0x2a7f9a, e=.3); monitor(m, 4.2, 1.08, .3, .46)
    for x in (.4, 1.02, 1.64): m.box(x, .4, .52, .08, .35, 0x2a7f9a, bev=.02); m.box(x, .48, .52, .46, .15, 0x3a93ae, bev=.03); [m.box(x + d, 0, .03, .4, .3, 0x9a9da0) for d in (.04, .45)]
    plant(m, 2.7, 0, .1, 1.3, .45, 0xffffff, n=36)
    f.box(0, .55, W, .62, .05, 0xeaf2f4); [f.box(.2 + i * .62, .82, .42, .05, .052, 0x2a7f9a) for i in range(10)]; f.box(0, 1.2, W, .03, .05, 0x2a7f9a); f.box(0, .48, W, .03, .05, 0x2a7f9a); f.vinyl(0, .52, W, .67, .72)
    return b, m, f

def bazar():
    b, m, f = L(0xe6e0d2); b.box(0, 1.15, 3.1, 1.5, .02, 0xc8a878, pat=grille(.05)); lights(b, 2.72, 5, col=0xffffff)
    for i in range(26):                                                                                                  # panel de herramientas
        x, y, k, c = .1 + (i % 13) * .23, 1.95 - (i // 13) * .68, i % 5, pick([0xc8332a, 0xe8902a, 0x2f6db0, 0x2a2b2e, 0xe0c22a])
        if k == 0: b.box(x + .06, y, .035, .42, .06, 0xa87448); b.box(x, y + .42, .16, .07, .07, 0x8d9094, bev=.01)
        elif k == 1: b.poly([(x, y + .35), (x + .19, y + .5), (x + .19, y + .42), (x + .03, y + .1)], .05, 0xb8bcc0); b.box(x, y + .32, .09, .18, .07, c, bev=.02)
        elif k == 2: b.cyl(x + .05, y, .05, .2, .04, c); b.cyl(x + .065, y + .2, .018, .3, .05, 0xb8bcc0)
        elif k == 3: [b.cyl(x + .02 + d, y, .03, .28, .04, c) for d in (0, .07)]; b.box(x + .02, y + .26, .1, .16, .06, 0x8d9094, bev=.02)
        else: b.ell(x + .08, y + .3, .09, .09, .04, c); b.ell(x + .08, y + .3, .045, .045, .1, 0xf0ece4, rz=.01)
    for y in (.1, .55): shelf(b, 0, y, 3.15, .34, 0xd8d8d2); goods(b, .03, 3.05, y + .03, .28, .4)
    for y in (.1, .58, 1.06, 1.54, 2.0): shelf(b, 3.25, y, 3.1, .34, 0xd8d8d2); goods(b, 3.28, 3.02, y + .03, .28, .42, wmin=.08, wmax=.24)
    for x0 in (.2, 3.3):
        m.box(x0, 0, 2.8, 1.25, .1, 0xc8ccc8)
        for y in (.08, .46, .84): shelf(m, x0, y, 2.8, .34, 0xe4e4de); goods(m, x0 + .03, 2.74, y + .03, .28, .34, wmin=.08, wmax=.22)
    x = .08
    while x < 6.1:
        k, c, w = R.randint(0, 6), pick(PACK), rnd(.34, .5)
        if k == 0: [f.cyl(x, j * .13, w, .34, .1 + j * .002, pick(PACK), top=1.25) for j in range(3)]
        elif k == 1: f.cyl(x + w / 2 - .02, 0, .04, .7, .1, 0xe4e4de); f.box(x + .05, 0, w - .1, .04, .12, 0xe4e4de); f.ell(x + w / 2, .88, w * .48, w * .48, .05, 0xdfe6ea, rz=.05); f.ell(x + w / 2, .88, .06, .06, .16, c)
        elif k == 2: f.box(x, 0, w, .5, .1, 0xb98a52, pat=wood); goods(f, x, w, .5, .2, .34)
        elif k == 3: f.cyl(x + w * .3, 0, w * .4, .3, .1, c); f.poly([(x, .75), (x + w * .25, 1.1), (x + w * .75, 1.1), (x + w, .75)], .15, 0xf4e6c0, e=.4, bulge=.5); f.cyl(x + w / 2 - .015, .3, .03, .5, .12, 0xb8902a)
        elif k == 4: [f.box(x + rnd(0, .03), j * .24, w - .03, .23, .1, pick(PACK), bev=.015) for j in range(R.randint(2, 5))]
        elif k == 5: [f.cyl(x + i * .07, 0, .035, rnd(.9, 1.3), .1, pick([0xa87448, 0x2f6db0, 0xc8332a])) for i in range(4)]; f.box(x - .02, .1, .34, .05, .17, 0x3a3f45)
        else: f.ell(x + w / 2, .2, .2, .2, .1, c); f.ell(x + w / 2, .55, .16, .16, .1, pick(PACK))
        x += w + rnd(.04, .12)
    return b, m, f

def phone(s, x, y, z, w=.1, on=0x6ab0e0, e=.7): s.box(x, y, w, w * 2.05, z, 0x17181a, bev=.008); s.box(x + w * .07, y + w * .08, w * .86, w * 1.88, z + .002, on, e=e)
def moviles():
    b, m, f = L(0xf2f3f3); b.box(0, 0, W, .75, .1, 0xc8a478, pat=boards(.4)); SC = [0x6ab0e0, 0xf0a860, 0x8ad0a0, 0xe8e8f0, 0x4a7ac0, 0xe87a6a]; lights(b, 2.68, 7, col=0xffffff)
    for x0 in (.15, 4.55): 
        b.box(x0, .85, 1.7, 1.6, .02, 0xe4e6e6, pat=slats(.12))
        for i in range(11):
            for j in range(6): c = pick([0x1c1c20, 0x2f6db0, 0xb83a2e, 0xe8e4dc, 0x3b8a46, 0xe0a22c, 0x9a9da0]); b.box(x0 + .05 + i * .15, .95 + j * .25, .1, .19, .05, c, bev=.015); b.box(x0 + .065 + i * .15, 1.09 + j * .25, .035, .035, .052, 0x1a1a1c)
    screen(b, 2.2, 1.35, 2.0, 1.1, .05, 0x2f7ab8); b.poly([(2.2, 1.35), (3.4, 1.35), (4.2, 2.1), (4.2, 2.45), (2.9, 2.45)], .056, 0x58a8d8, e=.7); phone(b, 2.55, 1.5, .06, .36, 0xf4f8fa); phone(b, 3.35, 1.45, .06, .42, 0xf0c060)
    for i in range(5): b.box(2.15 + i * .42, .85, .36, .26, .1, 0xffffff, bev=.01); b.box(2.18 + i * .42, .87, .3, .2, .105, pick(SC), e=.3)
    for x in (.3, 2.5, 4.7): m.box(x, .86, 1.5, .05, .4, 0xffffff, bev=.01); m.box(x + .1, 0, 1.3, .86, .2, 0xe8eaea); [phone(m, x + .12 + i * .24, .95, .3, .11, pick(SC)) if i % 3 < 2 else monitor(m, x + .05 + i * .24, .9, .3, .32, pick(SC)) for i in range(5)]
    for x in (.2, 2.4, 4.6): f.box(x, 0, 1.6, .5, .1, 0xffffff, bev=.01); [phone(f, x + .1 + i * .3, .54, .2, .14, pick(SC)) for i in range(5)]; f.box(x + .1, .9, 1.4, .55, .05, pick([0x2f7ab8, 0xe8702a, 0x2f8a6a]), e=.15); f.text(x + .8, 1.08, .17, pick(["OFERTA", "REPARACIÓN", "FIBRA", "FUNDAS"]), 0xffffff, .06, center=True, maxw=1.2)
    return b, m, f

def muebles():
    b, m, f = L(0xb9b2a2); b.box(0, 0, 2.3, 2.8, .0, 0x4a6a6a); b.box(4.3, 0, 2.1, 2.8, .0, 0xc89a74); b.box(0, 0, W, .12, .03, 0xf0ece4); picture(b, .45, 1.45, 1.3, .8); picture(b, 2.65, 1.3, .55, .8); picture(b, 3.35, 1.45, .55, .65); picture(b, 4.8, 1.4, 1.1, .85)
    for x in (.5, 1.2, 2.3, 3.2, 4.1, 5.0, 5.9): cable_lamp(b, x, rnd(2.15, 2.45), 2.8, pick([0x222222, 0xc8a04a, 0xf0ece4, 0xb8562a]), rnd(.12, .2))
    b.box(2.5, 0, 1.6, .75, .35, 0x8a5c38, pat=wood, bev=.01); [b.box(2.55 + i * .52, .08, .48, .6, .355, 0x9a6a44, pat=wood, bev=.01) for i in range(3)]; b.cyl(2.75, .75, .16, .3, .2, 0x3a6a7a, top=.5); b.cyl(3.5, .75, .2, .2, .2, 0xe8dcc4)
    for x, c in ((.25, 0x7a8a92), (3.7, 0xc8a878)): 
        m.box(x, .12, 2.3, .34, .5, c, bev=.05); m.box(x, .4, 2.3, .48, .25, c, bev=.07); [m.box(x + d, .12, .22, .55, .55, c, bev=.06) for d in (0, 2.08)]; [m.box(x + .26 + i * .9, .44, .88, .16, .52, c, bev=.05) for i in range(2)]; [m.box(x + .35 + i * 1.2, .55, .42, .36, .42, pick([0xe0a22c, 0xb8443a, 0xf0ece4, 0x3a5a7a]), bev=.07) for i in range(2)]
    m.cyl(2.9, 0, .3, .03, .3, 0x222224); m.box(3.04, 0, .025, 1.25, .35, 0x222224); m.poly([(2.8, 1.05), (3.3, 1.05), (3.2, 1.42), (2.9, 1.42)], .4, 0xf6e8c4, e=.7, bulge=.6)
    f.box(.3, .32, .95, .2, .4, 0xb8562a, bev=.05); f.box(.34, .45, .87, .55, .2, 0xb8562a, bev=.09); [f.box(d, .3, .16, .4, .42, 0xa84a22, bev=.05) for d in (.24, 1.15)]; [f.box(d, 0, .05, .32, .35, 0x5a3a22) for d in (.35, 1.15)]
    table(f, 2.3, .1, .8, .5, 0xa87448); f.cyl(2.5, .54, .16, .32, .3, 0xe8e4dc, top=.6); plant(f, 2.58, .8, .3, .5, .3, 0xe8e4dc, n=16); f.box(2.8, .54, .24, .05, .35, 0xb8443a)
    f.box(4.2, .4, 1.6, .07, .4, 0x8a5c38, pat=wood); [f.box(d, 0, .06, .4, .35, 0x3a2a1e) for d in (4.25, 5.7)]; [f.cyl(4.3 + i * .32, .47, .2, rnd(.12, .34), .2, pick([0x3a6a7a, 0xe8dcc4, 0xb8562a, 0x2a2b2e, 0xc8a04a]), top=rnd(.5, 1.2)) for i in range(5)]
    return b, m, f

FL = [[0xe83a5a, 0xf06a80], [0xf4d23a, 0xf0b41c], [0xffffff, 0xf4eef0], [0xd86ac0, 0xb84aa0], [0xf08a3a, 0xe86a2a], [0xc8241c, 0xa81a18], [0x8a7ad0, 0xb0a0e8]]
def flores():
    b, m, f = L(0xdfe4d6); b.box(0, 0, W, 2.8, .01, 0x55705a, pat=boards(.2)); lights(b, 2.7, 6)
    for y in (.5, 1.05, 1.6, 2.1): shelf(b, .1, y, 6.2, .3, 0xc8a478, .035)
    for y in (.02, .53, 1.08, 1.63, 2.13):
        x = .22
        while x < 6.2: (plant(b, x, y, .12, rnd(.42, .52), rnd(.26, .36), pick([0xb0603a, 0xf0ece4, 0x4a5a5a, 0xc8a04a]), n=18) if R.random() < .55 else flowers(b, x - .11, y, .12, .22, .46, pick(FL), pick([0x8d9499, 0xf0ece4, 0x3a5a4a]), 30)); x += rnd(.3, .38)
    m.box(1.9, .82, 2.4, .06, .4, 0xa87448, pat=wood); [m.box(x, 0, .07, .82, .35, 0x7a5030) for x in (1.95, 4.18)]; [flowers(m, 2.1 + i * .5, .88, .3, .24, .5, pick(FL)) for i in range(4)]
    for x in (.15, .75, 1.3, 4.6, 5.2, 5.75): flowers(m, x, 0, .3, .32, rnd(.75, 1.05), pick(FL), n=60)
    for r, (y, z) in enumerate(((.62, .0), (.3, .15), (0, .3))):
        x = .02 + r * .1
        while x < 6.15: (flowers(f, x, y, z, .3, .72, pick(FL), pick([0x8d9499, 0x3a5a4a, 0xe8dcc4]), 54) if R.random() < .68 else plant(f, x + .17, y, z, .75, .4, pick([0xb0603a, 0xf0ece4, 0x4a5a5a]), n=26)); x += .4
        f.box(0, 0, W, max(y, .01), z - .02, 0x7a5a3a, pat=boards(.2))
    return b, m, f

def lavanderia():
    b, m, f = L(0xe6f0f4); b.box(0, 2.15, W, .5, .3, 0x2a7fb0); b.text(3.2, 2.28, .2, "LAVADO   ·   SECADO", 0xffffff, .31, center=True, e=.5, maxw=4.6); [washer(b, .06 + i * .7, 0, .3, .7, 1.05) for i in range(9)]; [washer(b, .06 + i * .7, 1.06, .3, .7, 1.05, 0xdfe3e6) for i in range(9)]
    m.box(.8, .42, 2.0, .08, .3, 0x2a7fb0, bev=.02); [m.box(x, 0, .05, .42, .25, 0x9a9da0) for x in (.95, 2.6)]; m.box(3.6, .8, 1.9, .05, .4, 0xffffff, bev=.01); [m.box(x, 0, .05, .8, .3, 0x9a9da0) for x in (3.7, 5.35)]; [folded(m, 3.75 + i * .42, .85, .34, .3, [pick([0xffffff, 0x9ad0ea, 0xf0e0c0, 0xe8a0a8])] * 2, R.randint(2, 6)) for i in range(4)]; m.cyl(5.75, 0, .5, .5, .1, 0x9ad0ea, top=1.15); [m.ell(5.8 + i * .13, .55, .1, .09, .15, pick([0xffffff, 0xd85a7a, 0x2f6db0])) for i in range(4)]
    f.box(.3, .95, 2.2, .42, .05, 0x2a7fb0); f.text(1.4, 1.06, .16, "AUTOSERVICIO", 0xffffff, .06, center=True, maxw=2.0); f.box(4.2, .95, 1.6, .42, .05, 0xffffff); f.text(5.0, 1.06, .16, "8 a 22 h", 0x2a7fb0, .06, center=True, maxw=1.3)
    return b, m, f

def taller():
    b, m, f = L(0xcfd0cc); b.box(0, 0, W, 1.2, .01, 0x7a8a92); b.box(0, 1.2, W, .06, .015, 0xe0a22c); b.box(.2, 1.35, 2.2, 1.2, .04, 0x3a4a5a); lights(b, 2.72, 4, col=0xffffff)
    for i in range(16): x, y = .3 + (i % 8) * .26, 1.5 + (i // 8) * .55; b.box(x, y, .04, .36, .06, pick([0xb8bcc0, 0xc8332a, 0x8d9094])); b.ell(x + .02, y + .38, .045, .045, .05, 0xb8bcc0, rz=.02)
    for j, y in enumerate((1.3, 1.95)): shelf(b, 2.8, y, 3.4, .4, 0x9a6a3e); [b.ell(3.1 + i * .56, y + .32, .27, .28, .1, 0x1c1c1e, rz=.18) or b.ell(3.1 + i * .56, y + .32, .15, .155, .3, 0x9a9da0, rz=.03) for i in range(6)]
    b.box(.2, 0, 1.4, .95, .4, 0xc8332a, bev=.02); [b.box(.25, .08 + i * .17, 1.3, .14, .405, 0xb02a22, bev=.01) for i in range(5)]; b.cyl(1.9, 0, .5, .9, .1, 0x2f5a86); b.cyl(2.5, 0, .5, .9, .1, 0x2f5a86); b.box(3.2, 0, 2.8, .85, .3, 0x8a8c88, pat=boards(.7)); goods(b, 3.3, 2.5, .85, .4, .3)
    # un coche visto de frente, con el capó abierto
    x, c = 1.1, 0x3a6aa0; m.box(x, .3, 1.75, .5, .5, c, bev=.08); m.poly([(x + .12, .78), (x + 1.63, .78), (x + 1.42, 1.3), (x + .33, 1.3)], .3, 0x22303a); m.poly([(x + .15, .8), (x + 1.6, .8), (x + 1.55, 1.46), (x + .2, 1.46)], .42, c); m.box(x + .3, .88, 1.15, .05, .43, 0x2a4a72); [m.ell(x + d, .62, .17, .09, .55, 0xe8eef2, rz=.05) for d in (.25, 1.5)]; m.box(x + .55, .42, .65, .16, .56, 0x1c1c1e); m.box(x + .6, .5, .55, .03, .57, 0x8d9094); [m.box(x + d, 0, .22, .4, .35, 0x1a1a1c, bev=.04) for d in (.05, 1.48)]
    m.box(4.0, .1, 1.0, .9, .3, 0xc8332a, bev=.02); [m.box(4.05, .16 + i * .16, .9, .13, .305, 0xe0463a, bev=.01) for i in range(5)]; m.box(3.97, 1.0, 1.06, .04, .35, 0x222224); [m.ell(5.5, .14 + i * .2, .3, .1, .2, 0x1c1c1e) for i in range(4)]
    return b, m, f

def portal():
    b, m, f = L(0xe9e2d4); b.box(0, 0, W, 2.8, .0, 0xd9cfbc, pat=tiles(.6, .008, .2)); b.box(0, 0, W, .12, .03, 0x6a5a4a)
    for x0 in (.0, 3.2):                                                                                              # ascensor, buzones y escalera, dos veces (un portal ocupa media celda)
        b.box(x0 + 1.05, 0, 1.1, 2.25, .05, 0x8a8f94, bev=.03); [b.box(x0 + 1.13 + i * .475, 0, .465, 2.15, .02 + .04, 0xb4b9bd, bev=.006) for i in range(2)]; b.box(x0 + 2.25, 1.1, .1, .2, .05, 0x3a3f45, bev=.01); b.ell(x0 + 2.3, 1.22, .02, .02, .055, 0xf08a3a, e=1.2)
        for i in range(4):
            for j in range(5): b.box(x0 + .12 + i * .2, 1.0 + j * .17, .19, .16, .14, 0xa87448, bev=.008); b.box(x0 + .15 + i * .2, 1.11 + j * .17, .13, .02, .145, 0x2a2420)
        for i in range(6): b.box(x0 + 2.5 + i * .05, i * .17, .7, .17, .3 - i * .04, 0xefe8da, bev=.01)
        b.box(x0 + 2.5, 1.0, .03, 1.0, .35, 0x2a2b2e); picture(b, x0 + 2.45, 1.6, .6, .5); b.box(x0 + .5, 2.5, 2.2, .06, .3, 0xfff4d8, e=1.4)
        plant(m, x0 + .35, 0, .1, 1.3, .5, 0xf0ece4, n=40)
    return b, m, f


def room_names():
    src = open("src/world/fronts.ts", encoding="utf-8").read(); a = src.index("export const ROOMS = [") + 22
    return [q.strip().strip("'") for q in src[a:src.index("]", a)].split(",")]


FONTS = {"bar": ["impact.ttf", "georgiab.ttf", "segoescb.ttf"], "restaurante": ["georgiab.ttf", "palabi.ttf", "gothicbi.ttf"], "cafeteria": ["palabi.ttf", "segoescb.ttf", "gothicb.ttf"], "panaderia": ["georgiab.ttf", "segoescb.ttf", "cambriab.ttf"],
         "alimentacion": ["arialbd.ttf", "ariblk.ttf", "framd.ttf"], "fruteria": ["comicbd.ttf", "trebucbd.ttf"], "farmacia": ["arialbd.ttf"], "ropa": ["gothicb.ttf", "georgiab.ttf", "candarab.ttf"], "zapateria": ["palab.ttf", "gothicb.ttf"], "libreria": ["cambriab.ttf", "trebucbd.ttf", "constanb.ttf"],
         "peluqueria": ["gothicb.ttf", "segoescb.ttf", "bahnschrift.ttf"], "oficina": ["framd.ttf", "segoeuib.ttf", "corbelb.ttf"], "clinica": ["segoeuib.ttf", "candarab.ttf"], "bazar": ["ariblk.ttf", "impact.ttf", "verdanab.ttf"], "moviles": ["bahnschrift.ttf", "segoeuib.ttf"], "muebles": ["gothicb.ttf", "corbelb.ttf"],
         "flores": ["segoescb.ttf", "palabi.ttf"], "lavanderia": ["trebucbd.ttf", "arialbd.ttf"], "taller": ["impact.ttf", "arialbd.ttf"], "cartel": ["arialbd.ttf"]}


def sheet():
    rooms = room_names()[:20]; names = json.load(open("src/world/shopnames.json", encoding="utf-8"))
    rows = (len(names) + 7) // 8; cell = HB + 2 * HM; out = np.zeros((cell * 5 + rows * 40, CW * 4, 4), np.float32)
    for i, n in enumerate(rooms):
        R.seed(100 + i); x, y = (i % 4) * CW, (i // 4) * cell
        for k, l in zip((0, HB, HB + HM), globals()[n]()): a = l.render(); out[y + k:y + k + a.shape[0], x:x + CW] = a
        print(n, end=" ", flush=True)
    for i, (k, t) in enumerate(names):
        f = FONTS[k][i % len(FONTS[k])]; size = 96
        while True:
            ft = font(f, size); b = ft.getbbox(t)
            if b[2] - b[0] <= 4 * 240 and b[3] - b[1] <= 4 * 31: break
            size -= 2
        im = Image.new("L", (1024, 160)); ImageDraw.Draw(im).text((512 - (b[0] + b[2]) / 2, 80 - (b[1] + b[3]) / 2), t, fill=255, font=ft)
        y, x = cell * 5 + (i // 8) * 40, (i % 8) * 256; out[y:y + 40, x:x + 256, :3] = 1; out[y:y + 40, x:x + 256, 3] = np.asarray(im.resize((256, 40), Image.LANCZOS), np.float32) / 255
    return Image.fromarray((np.clip(out, 0, 1) * 255 + .5).astype(np.uint8))


if __name__ == "__main__":
    if len(sys.argv) > 1:
        bg = Image.new("RGB", (CW * 2, (HB + 2 * HM + 8) * len(sys.argv[1:])), (120, 128, 136))
        for i, n in enumerate(sys.argv[1:]):
            R.seed(100 + room_names().index(n)); y = i * (HB + 2 * HM + 8)
            for k, l in zip((0, HB, HB + HM), globals()[n]()): im = Image.fromarray((l.render() * 255).astype(np.uint8)); bg.paste(im, (0, y + k), im); bg.paste(im, (CW, y + (0 if k == 0 else HB - HM)), im)
        bg.save(os.environ.get("VISTA", "vista.png"))
    else:
        im = sheet(); im.save("public/world/shops.webp", quality=84, method=6, alpha_quality=90, exact=True); print("\n", im.size, os.path.getsize("public/world/shops.webp") // 1024, "KB")
