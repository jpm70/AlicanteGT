"""Castillos de Alicante vistos desde el aire: Santa Bárbara (Benacantil) y San Fernando (Tossal).

- Murallas de OSM (barrier=city_wall) en los montes: muro grueso de sillería ocre con talud hacia la ladera, adarve, pretil y almenas,
  y garitas en las esquinas salientes. La cara exterior es la del lado bajo del terreno.
- Edificios de OSM dentro del recinto de Santa Bárbara: piedra con terrado plano (no bloques de pisos). La cumbre (el Macho)
  es una plataforma maciza con la bandera de España y la antena de comunicaciones donde las pone OSM.
- San Fernando no está dibujado en OSM: su planta (baluarte norte, cuerpo con las dos naves largas y el torreón redondo)
  se ha trazado sobre la ortofoto PNOA.
- Pinar de los montes: donde la ortofoto es verde oscuro (copas de pino) se planta un pino.
Coordenadas locales en metros (x = este, z = sur) como en build_tiles.py.
"""
import hashlib, math
import numpy as np
from shapely.geometry import LineString, Point, Polygon

from world_lib import box_at, cyl_at, dome_at, hexrgb, tri_mesh
from world_decks import _Mesh

# --- Santa Bárbara ---
SB_PRECINCT = 470341650                 # muralla de OSM que cierra el recinto (misma traza que historic=castle 20490181)
SB_MACHO = 264345906                    # la cumbre: plataforma del Macho
SB_FLAG = (206.4, -568.7)               # OSM man_made=flagpole
SB_MAST = (207.8, -591.0, 24.0)         # OSM man_made=mast, height=24
# --- San Fernando (Tossal), trazado sobre la ortofoto ---
SF_NORTH = [(-802.0, -1004.0), (-748.0, -984.0), (-740.0, -970.0), (-742.0, -950.0), (-793.0, -949.0), (-802.0, -950.0)]
SF_BODY = [(-793.0, -949.0), (-742.0, -950.0), (-738.0, -849.0), (-776.0, -851.0), (-792.0, -871.0)]
SF_WEST = [(-809.0, -948.0), (-793.0, -949.0), (-792.0, -918.0), (-809.0, -925.0)]
SF_TOWER = (-792.0, -858.0, 13.0)       # torreón redondo: centro y radio
SF_NAVES = [((-774.5, -946.0), (-774.0, -856.0)), ((-755.0, -946.0), (-753.0, -852.0))]   # las dos naves largas (bóvedas a prueba de bomba) del cuerpo sur
SF_MASTS = [(-763.4, -918.7, 22.0), (-765.3, -895.5, 18.0), (-765.7, -864.3, 20.0)]      # OSM man_made=mast
SF_AREA = Polygon(SF_NORTH).union(Polygon(SF_BODY)).union(Polygon(SF_WEST)).union(Point(SF_TOWER[:2]).buffer(SF_TOWER[2] + 1.5))
SF_BOX = (-820.0, -1010.0, -730.0, -840.0)

# montes con pinar: (centro, radio, cota mínima del DEM)
HILLS = [((290.0, -640.0), 470.0, 40.0), ((-790.0, -930.0), 200.0, 52.0)]

STONE = hexrgb(0xc9b089); STONE_LO = hexrgb(0xb39a74); STONE_HI = hexrgb(0xd9c6a0); PAVE = hexrgb(0xd6ccb6); CAP = hexrgb(0xe2d6bb)
SHADE = hexrgb(0x9c8664)


def in_hill(x, z, hf):
    for (cx, cz), r, hmin in HILLS:
        if math.hypot(x - cx, z - cz) <= r and float(hf(x, z)) >= hmin: return True
    return False


def hill_tree_kind(tags, x, z):
    """Árbol de OSM en un monte: pino (2) salvo que la especie diga palmera; uno de cada diez, palmera."""
    sp = (tags.get("species", "") + tags.get("genus", "") + tags.get("species:en", "")).lower()
    if tags.get("leaf_type") == "palm_leaved" or "phoenix" in sp or "washingtonia" in sp or "palm" in sp: return 1
    if sp and "pinus" not in sp: return 0
    return 1 if int(hashlib.md5(f"ht{round(x)}_{round(z)}".encode()).hexdigest()[:4], 16) % 100 < 10 else 2


def _mesh_part(m, col=None):
    if m is None: return None
    V = np.asarray(m.vertices); C = np.asarray(m.visual.vertex_colors) if col is None else np.tile(col, (len(V), 1))
    return V, np.asarray(m.faces), C


def _densify(pts, step=3.0):
    out = [pts[0]]
    for (ax, az), (bx, bz) in zip(pts[:-1], pts[1:]):
        L = math.hypot(bx - ax, bz - az); n = max(1, int(math.ceil(L / step)))
        for k in range(1, n + 1): out.append((ax + (bx - ax) * k / n, az + (bz - az) * k / n))
    return out


def garita(x, z, y, ox, oz, col=STONE_HI, cap=STONE):
    """Garita de esquina: cuerpo cilíndrico sobre ménsula, voladizo hacia fuera (ox, oz) y casquete."""
    gx, gz = x + ox * 0.9, z + oz * 0.9
    return [cyl_at(gx, gz, y - 1.6, y - 0.4, 0.55, STONE_LO, 10), cyl_at(gx, gz, y - 0.4, y + 2.0, 0.95, col, 12),
            cyl_at(gx, gz, y + 2.0, y + 2.25, 1.1, cap, 12), dome_at(gx, gz, y + 2.25, 1.05, 0.9, cap)]


def fort_wall(pts, closed, hf, tile, th=2.4):
    """Muralla por la traza de OSM: (partes, obstáculos) de los tramos cuyo punto medio cae en la tesela."""
    x0, z0, x1, z1 = tile
    P = _densify(pts, 3.0)
    if closed and math.hypot(P[0][0] - P[-1][0], P[0][1] - P[-1][1]) < 0.5: P = P[:-1]
    n = len(P)
    if n < 2: return [], []
    nrm, side, ylo, yhi = [], [], [], []
    for i in range(n):
        a = P[(i - 1) % n] if closed else P[max(i - 1, 0)]; b = P[(i + 1) % n] if closed else P[min(i + 1, n - 1)]
        dx, dz = b[0] - a[0], b[1] - a[1]; L = math.hypot(dx, dz) or 1.0
        nx, nz = -dz / L, dx / L
        yl = float(hf(P[i][0] + nx * 4.0, P[i][1] + nz * 4.0)); yr = float(hf(P[i][0] - nx * 4.0, P[i][1] - nz * 4.0)); ym = float(hf(*P[i]))
        nrm.append((nx, nz)); side.append(yl - yr); ylo.append(min(yl, yr, ym)); yhi.append(max(yl, yr, ym))
    K = 4                                                                          # lado exterior (el bajo) y coronación suavizados a lo largo de la muralla
    def win(i): return [(i + j) % n for j in range(-K, K + 1)] if closed else [j for j in range(max(0, i - K), min(n, i + K + 1))]
    out_s = [(-1.0 if sum(side[j] for j in win(i)) > 0 else 1.0) for i in range(n)]     # +1: el exterior está hacia +normal
    top = [max(np.mean([yhi[j] for j in win(i)]) + 1.3, ylo[i] + 4.5) for i in range(n)]
    base = [ylo[i] - 1.2 for i in range(n)]
    m = _Mesh(); parts, obst = [], []
    h = th / 2; BAT = 1.1; PW = 0.55; WALK = 1.05
    segs = range(n) if closed else range(n - 1)
    since = 0.0
    for i in segs:
        j = (i + 1) % n
        (ax, az), (bx, bz) = P[i], P[j]
        mx, mz = (ax + bx) / 2, (az + bz) / 2
        L = math.hypot(bx - ax, bz - az)
        if L < 0.2 or not (x0 <= mx < x1 and z0 <= mz < z1): continue
        s = out_s[i]
        (nxa, nza), (nxb, nzb) = nrm[i], nrm[j]
        ox_a, oz_a, ox_b, oz_b = nxa * s, nza * s, nxb * s, nzb * s                       # hacia fuera
        ta, tb, ba, bb = top[i], top[j], base[i], base[j]
        def at(x, z, ox, oz, d, y): return (x + ox * d, y, z + oz * d)
        cord_a, cord_b = ta - 2.4, tb - 2.4
        want = (ox_a, 0.0, oz_a); inw = (-ox_a, 0.0, -oz_a)
        m.quad([at(ax, az, ox_a, oz_a, h + BAT, ba), at(bx, bz, ox_b, oz_b, h + BAT, bb), at(bx, bz, ox_b, oz_b, h, cord_b), at(ax, az, ox_a, oz_a, h, cord_a)], want, STONE_LO)   # talud
        m.quad([at(ax, az, ox_a, oz_a, h + 0.12, cord_a - 0.25), at(bx, bz, ox_b, oz_b, h + 0.12, cord_b - 0.25), at(bx, bz, ox_b, oz_b, h + 0.12, cord_b + 0.25), at(ax, az, ox_a, oz_a, h + 0.12, cord_a + 0.25)], want, STONE_HI)   # cordón
        m.quad([at(ax, az, ox_a, oz_a, h, cord_a), at(bx, bz, ox_b, oz_b, h, cord_b), at(bx, bz, ox_b, oz_b, h, tb), at(ax, az, ox_a, oz_a, h, ta)], want, STONE)               # paño y pretil (exterior)
        m.quad([at(ax, az, ox_a, oz_a, -h, ba), at(bx, bz, ox_b, oz_b, -h, bb), at(bx, bz, ox_b, oz_b, -h, tb - WALK), at(ax, az, ox_a, oz_a, -h, ta - WALK)], inw, SHADE)       # cara interior
        m.quad([at(ax, az, ox_a, oz_a, -h, ta - WALK), at(bx, bz, ox_b, oz_b, -h, tb - WALK), at(bx, bz, ox_b, oz_b, h - PW, tb - WALK), at(ax, az, ox_a, oz_a, h - PW, ta - WALK)], (0, 1, 0), PAVE)   # adarve
        m.quad([at(ax, az, ox_a, oz_a, h - PW, ta - WALK), at(bx, bz, ox_b, oz_b, h - PW, tb - WALK), at(bx, bz, ox_b, oz_b, h - PW, tb), at(ax, az, ox_a, oz_a, h - PW, ta)], inw, STONE)   # pretil (interior)
        m.quad([at(ax, az, ox_a, oz_a, h - PW, ta), at(bx, bz, ox_b, oz_b, h - PW, tb), at(bx, bz, ox_b, oz_b, h, tb), at(ax, az, ox_a, oz_a, h, ta)], (0, 1, 0), CAP)               # albardilla
        hk = int(hashlib.md5(f"fw{round(ax)}_{round(az)}".encode()).hexdigest()[:4], 16)
        if hk % 3 == 0:                                                                                                    # almena (no en todo el pretil, como en Santa Bárbara)
            cx_, cz_ = mx + ox_a * (h - PW / 2), mz + oz_a * (h - PW / 2); yy = (ta + tb) / 2
            parts.append(box_at(cx_, cz_, yy, yy + 0.8, min(L * 0.45, 1.5), PW, -math.atan2(bz - az, bx - ax), STONE))
        ang = -math.atan2(bz - az, bx - ax)
        obst.append({"id": 0, "h": round(max(ta, tb) - min(ba, bb), 1), "p": [[round(ax + ox_a * (h + BAT), 2), round(az + oz_a * (h + BAT), 2)], [round(bx + ox_b * (h + BAT), 2), round(bz + oz_b * (h + BAT), 2)],
                                                                             [round(bx - ox_b * h, 2), round(bz - oz_b * h, 2)], [round(ax - ox_a * h, 2), round(az - oz_a * h, 2)],
                                                                             [round(ax + ox_a * (h + BAT), 2), round(az + oz_a * (h + BAT), 2)]]})
        # garita en las esquinas salientes (giro marcado hacia el interior) cada ~25 m
        since += L
        if (closed or 0 < j < n - 1):
            k = (j + 1) % n
            if closed or k < n:
                d1 = (bx - ax, bz - az); d2 = (P[k][0] - bx, P[k][1] - bz)
                cr = d1[0] * d2[1] - d1[1] * d2[0]; dt = d1[0] * d2[0] + d1[1] * d2[1]
                turn = math.atan2(cr, dt)
                outward_turn = (turn * s) < 0                                                                              # la esquina apunta hacia fuera
                if abs(turn) > 0.6 and outward_turn and since > 20.0:
                    since = 0.0
                    ox, oz = (ox_a + ox_b), (oz_a + oz_b); l2 = math.hypot(ox, oz) or 1.0
                    parts += garita(bx, bz, tb, ox / l2 * (h + 0.2), oz / l2 * (h + 0.2))
    # testeros de los extremos de una muralla abierta
    if not closed:
        for i, sgn in ((0, 1), (n - 1, -1)):
            x, z = P[i]
            if not (x0 <= x < x1 and z0 <= z < z1): continue
            j = i + sgn; L = math.hypot(P[j][0] - x, P[j][1] - z) or 1.0; ux, uz = (P[j][0] - x) / L, (P[j][1] - z) / L
            nx, nz = nrm[i]
            m.quad([(x + nx * (h + BAT), base[i], z + nz * (h + BAT)), (x - nx * (h + BAT), base[i], z - nz * (h + BAT)), (x - nx * h, top[i], z - nz * h), (x + nx * h, top[i], z + nz * h)], (-ux, 0.0, -uz), STONE)
    mv = m.out()
    if mv is not None: parts.append(mv)
    return parts, obst


def fort_block(poly, top, hf, batter=1.4, parapet=1.0, col=STONE, colo=STONE_LO, topc=PAVE, garitas=True, merlons=False):
    """Macizo de fortificación (baluarte, plataforma): muros en talud desde el terreno hasta `top`, terrado y pretil con garitas en las esquinas."""
    ring = list(poly.exterior.coords)[:-1]
    if not poly.exterior.is_ccw: ring = ring[::-1]                                    # sentido antihorario: la normal exterior es (dz, -dx)
    n = len(ring); m = _Mesh(); parts = []
    norms = []
    for i in range(n):
        (ax, az), (bx, bz) = ring[i], ring[(i + 1) % n]; L = math.hypot(bx - ax, bz - az) or 1.0
        norms.append(((bz - az) / L, -(bx - ax) / L))
    off = []
    for i in range(n):                                                                 # desplazamiento en inglete del vértice (bisectriz / cos de medio ángulo)
        n1, n2 = norms[i - 1], norms[i]; d = max(1 + n1[0] * n2[0] + n1[1] * n2[1], 0.35)
        off.append(((n1[0] + n2[0]) / d, (n1[1] + n2[1]) / d))
    yb = [float(hf(x + off[i][0] * batter, z + off[i][1] * batter)) - 1.5 for i, (x, z) in enumerate(ring)]
    for i in range(n):
        j = (i + 1) % n
        (ax, az), (bx, bz) = ring[i], ring[j]
        if math.hypot(bx - ax, bz - az) < 0.1: continue
        A0 = (ax + off[i][0] * batter, yb[i], az + off[i][1] * batter); B0 = (bx + off[j][0] * batter, yb[j], bz + off[j][1] * batter)
        Am = (ax + off[i][0] * 0.0, top - 2.2, az); Bm = (bx, top - 2.2, bz)
        want = (norms[i][0], 0.0, norms[i][1])
        m.quad([A0, B0, Bm, Am], want, colo)
        m.quad([(ax, top - 2.45, az), (bx, top - 2.45, bz), (bx + norms[i][0] * 0.12, top - 1.95, bz + norms[i][1] * 0.12), (ax + norms[i][0] * 0.12, top - 1.95, az + norms[i][1] * 0.12)], want, STONE_HI)   # cordón
        m.quad([(ax, top - 2.2, az), (bx, top - 2.2, bz), (bx, top + parapet, bz), (ax, top + parapet, az)], want, col)
        if parapet > 0:
            ia = (ax - off[i][0] * 0.55, az - off[i][1] * 0.55); ib = (bx - off[j][0] * 0.55, bz - off[j][1] * 0.55)
            m.quad([(ia[0], top, ia[1]), (ib[0], top, ib[1]), (ib[0], top + parapet, ib[1]), (ia[0], top + parapet, ia[1])], (-want[0], 0.0, -want[2]), col)
            m.quad([(ia[0], top + parapet, ia[1]), (ib[0], top + parapet, ib[1]), (bx, top + parapet, bz), (ax, top + parapet, az)], (0, 1, 0), CAP)
            if merlons:
                L = math.hypot(bx - ax, bz - az); ux, uz = (bx - ax) / L, (bz - az) / L
                for q in range(int(L // 3.2)):
                    t_ = 1.6 + q * 3.2
                    if t_ > L - 1.0: break
                    parts.append(box_at(ax + ux * t_ - off[i][0] * 0.27, az + uz * t_ - off[i][1] * 0.27, top + parapet, top + parapet + 0.75, 1.4, 0.55, -math.atan2(uz, ux), col))
    tp = _mesh_part(tri_mesh(poly, top, topc))
    if tp is not None: parts.append(tp)
    if garitas:
        for i in range(n):
            n1, n2 = norms[i - 1], norms[i]
            cr = n1[0] * n2[1] - n1[1] * n2[0]
            if math.acos(max(-1.0, min(1.0, n1[0] * n2[0] + n1[1] * n2[1]))) > 0.6 and cr > 0:     # esquina saliente (giro a la izquierda en sentido antihorario)
                ox, oz = off[i]; l2 = math.hypot(ox, oz) or 1.0
                parts += garita(ring[i][0], ring[i][1], top + parapet, ox / l2, oz / l2)
    mv = m.out()
    if mv is not None: parts.append(mv)
    return parts


def stone_house(poly, top, hf, col=STONE_HI, roof=PAVE):
    """Edificio del recinto: muros de piedra encalada en ocre, terrado plano con pretil (sin tejas ni ventanas de pisos)."""
    parts = fort_block(poly, top, hf, batter=0.0, parapet=0.7, col=col, colo=col, topc=roof, garitas=False)
    return parts


def mast(x, z, y, H, r=0.55):
    """Antena de comunicaciones en celosía (tramos rojos y blancos) con tres plataformas."""
    parts = []; seg = 3.0; k = 0; y0 = y
    while y0 < y + H - 0.1:
        y1 = min(y + H, y0 + seg); rr = r * (1.0 - 0.45 * (y0 - y) / H)
        parts.append(box_at(x, z, y0, y1, rr * 2, rr * 2, 0.4, hexrgb(0xc8322a if k % 2 == 0 else 0xf1f1ee))); y0 = y1; k += 1
    for f in (0.45, 0.75, 0.95):
        parts.append(box_at(x, z, y + H * f, y + H * f + 0.25, r * 3.2, r * 3.2, 0.4, hexrgb(0x8d9196)))
        parts.append(cyl_at(x + r * 1.2, z, y + H * f + 0.25, y + H * f + 1.4, 0.32, hexrgb(0xe9e9e6), 10))      # antena de panel / parábola
    return parts


def flag_es(x, z, y, pole=13.0, w=6.0, hgt=4.0, ang=0.6):
    """Mástil con la bandera de España (rojo-gualda-rojo, 1:2:1) ondeando hacia `ang`."""
    parts = [cyl_at(x, z, y, y + pole, 0.14, hexrgb(0xd9dbde), 8), dome_at(x, z, y + pole, 0.22, 0.22, hexrgb(0xc9a227))]
    ux, uz = math.cos(ang), math.sin(ang)
    for k in range(6):                                                                                                    # seis paños con un leve ondeo
        t0 = k * w / 6; dz_ = math.sin(k * 1.1) * 0.25
        cx, cz = x + ux * (t0 + w / 12) - uz * dz_, z + uz * (t0 + w / 12) + ux * dz_
        yt = y + pole - 0.2
        for (a, b, c_) in ((0.0, 0.25, 0xc60b1e), (0.25, 0.75, 0xffc400), (0.75, 1.0, 0xc60b1e)):
            parts.append(box_at(cx, cz, yt - hgt * b, yt - hgt * a, w / 6 + 0.02, 0.06, -ang, hexrgb(c_)))
    return parts


def precinct_building(e, poly, hf, levels=None):
    """(partes, cota de terrado, h de colisión) para un edificio dentro del recinto de Santa Bárbara, o para el Macho."""
    xs, zs = zip(*list(poly.exterior.coords)); ys = [float(v) for v in hf(list(xs), list(zs))]
    c = poly.centroid; yc = float(hf(c.x, c.y))
    if e["id"] == SB_MACHO:
        inner = [float(hf(p.x, p.y)) for p in (poly.representative_point(), c)]
        top = max(ys + inner) + 1.6
        parts = fort_block(poly, top, hf, batter=2.0, parapet=1.0, garitas=True, merlons=False)
        fx, fz = SB_FLAG
        if poly.buffer(2.0).contains(Point(fx, fz)): parts += flag_es(fx, fz, top, pole=14.0, w=7.0, hgt=4.6)
        mx, mz, mh = SB_MAST
        if poly.buffer(3.0).contains(Point(mx, mz)): parts += mast(mx, mz, top, mh)
        return parts, top, top - yc
    lv = levels or 1
    top = max(ys) + lv * 3.6 + 0.4
    return stone_house(poly, top, hf), top, top - yc


def san_fernando(hf, tile):
    """(partes, obstáculos) del Castillo de San Fernando si su planta cae en la tesela."""
    x0, z0, x1, z1 = tile
    c = SF_AREA.centroid
    if not (x0 <= c.x < x1 and z0 <= c.y < z1): return [], []
    parts, obst = [], []
    def topof(pts, add):
        pg = Polygon(pts); xs, zs = zip(*pts)
        ys = [float(v) for v in hf(list(xs), list(zs))] + [float(hf(pg.centroid.x, pg.centroid.y))]
        return max(ys) + add
    tN = topof(SF_NORTH, 2.5); tB = topof(SF_BODY, 0.5); tW = min(topof(SF_WEST, 1.0), tB - 1.5)
    for pts, t, mer in ((SF_NORTH, tN, True), (SF_BODY, tB, False), (SF_WEST, tW, False)):
        pg = Polygon(pts)
        parts += fort_block(pg, t, hf, batter=2.2, parapet=1.0, merlons=mer)
        obst.append({"id": -2, "h": round(t - float(hf(pg.centroid.x, pg.centroid.y)) + 1.0, 1), "p": [[round(x, 2), round(z, 2)] for x, z in list(pg.exterior.coords)]})
    for (ax, az), (bx, bz) in SF_NAVES:                                                                                    # naves largas: bóveda con terrado, un escalón sobre el cuerpo
        L = math.hypot(bx - ax, bz - az); ang = -math.atan2(bz - az, bx - ax)
        parts.append(box_at((ax + bx) / 2, (az + bz) / 2, tB - 0.5, tB + 3.2, L, 6.0, ang, STONE))
        parts.append(box_at((ax + bx) / 2, (az + bz) / 2, tB + 3.2, tB + 3.5, L + 0.3, 6.3, ang, CAP))
    tx_, tz_, R = SF_TOWER                                                                                                  # torreón redondo con talud, cordón y pretil
    g = float(hf(tx_, tz_)); tt = max(tB - 1.0, g + 8.0)
    ring = Point(tx_, tz_).buffer(R, 24)
    m = _Mesh()
    N = 32
    for k in range(N):
        a0, a1 = 2 * math.pi * k / N, 2 * math.pi * (k + 1) / N
        c0, s0, c1, s1 = math.cos(a0), math.sin(a0), math.cos(a1), math.sin(a1)
        yb0 = float(hf(tx_ + c0 * (R + 2.0), tz_ + s0 * (R + 2.0))) - 1.5; yb1 = float(hf(tx_ + c1 * (R + 2.0), tz_ + s1 * (R + 2.0))) - 1.5
        want = ((c0 + c1) / 2, 0.0, (s0 + s1) / 2)
        m.quad([(tx_ + c0 * (R + 2.0), yb0, tz_ + s0 * (R + 2.0)), (tx_ + c1 * (R + 2.0), yb1, tz_ + s1 * (R + 2.0)), (tx_ + c1 * R, tt - 2.2, tz_ + s1 * R), (tx_ + c0 * R, tt - 2.2, tz_ + s0 * R)], want, STONE_LO)
        m.quad([(tx_ + c0 * R, tt - 2.45, tz_ + s0 * R), (tx_ + c1 * R, tt - 2.45, tz_ + s1 * R), (tx_ + c1 * (R + 0.15), tt - 1.95, tz_ + s1 * (R + 0.15)), (tx_ + c0 * (R + 0.15), tt - 1.95, tz_ + s0 * (R + 0.15))], want, STONE_HI)
        m.quad([(tx_ + c0 * R, tt - 2.2, tz_ + s0 * R), (tx_ + c1 * R, tt - 2.2, tz_ + s1 * R), (tx_ + c1 * R, tt + 1.0, tz_ + s1 * R), (tx_ + c0 * R, tt + 1.0, tz_ + s0 * R)], want, STONE)
        Ri = R - 0.6
        m.quad([(tx_ + c0 * Ri, tt, tz_ + s0 * Ri), (tx_ + c1 * Ri, tt, tz_ + s1 * Ri), (tx_ + c1 * Ri, tt + 1.0, tz_ + s1 * Ri), (tx_ + c0 * Ri, tt + 1.0, tz_ + s0 * Ri)], (-want[0], 0.0, -want[2]), STONE)
        m.quad([(tx_ + c0 * Ri, tt + 1.0, tz_ + s0 * Ri), (tx_ + c1 * Ri, tt + 1.0, tz_ + s1 * Ri), (tx_ + c1 * R, tt + 1.0, tz_ + s1 * R), (tx_ + c0 * R, tt + 1.0, tz_ + s0 * R)], (0, 1, 0), CAP)
    parts.append(m.out())
    tp = _mesh_part(tri_mesh(ring, tt, PAVE))
    if tp is not None: parts.append(tp)
    obst.append({"id": -2, "h": round(tt - g + 1.0, 1), "p": [[round(x, 2), round(z, 2)] for x, z in list(Point(tx_, tz_).buffer(R + 1.5, 8).exterior.coords)]})
    for (mx, mz, mh) in SF_MASTS:                                                                                         # antenas de telecomunicaciones sobre el cuerpo
        parts += mast(mx, mz, tB + 3.5 if any(LineString([a, b]).distance(Point(mx, mz)) < 4.0 for a, b in SF_NAVES) else tB, mh)
    return parts, obst


def ortho_pines(img, tile, hf, step=5.0):
    """Pinos donde la ortofoto es verde oscuro (copa de pino) dentro de los montes. img = array HxWx3 de la ortofoto de la tesela."""
    x0, z0, x1, z1 = tile
    H, W = img.shape[:2]
    out = []
    for (cx, cz), r, hmin in HILLS:
        bx0, bz0, bx1, bz1 = max(x0, cx - r), max(z0, cz - r), min(x1, cx + r), min(z1, cz + r)
        if bx0 >= bx1 or bz0 >= bz1: continue
        gx = bx0 - (bx0 % step)
        while gx < bx1:
            gz = bz0 - (bz0 % step)
            while gz < bz1:
                hh = int(hashlib.md5(f"pn{round(gx)}_{round(gz)}".encode()).hexdigest()[:8], 16)
                x = gx + (((hh % 1000) / 1000.0) - 0.5) * step * 0.8; z = gz + ((((hh >> 10) % 1000) / 1000.0) - 0.5) * step * 0.8
                gz += step
                if not (x0 <= x < x1 and z0 <= z < z1) or math.hypot(x - cx, z - cz) > r: continue
                px = int((x - x0) / (x1 - x0) * W); py = int((z - z0) / (z1 - z0) * H)
                p = img[max(0, py - 2):py + 3, max(0, px - 2):px + 3].reshape(-1, 3)
                if len(p) == 0: continue
                rr, gg, bb = p.mean(0); br = (rr + gg + bb) / 3
                if not (br < 95 and gg >= rr * 0.98 and gg > bb * 1.08): continue
                if float(hf(x, z)) < hmin or SF_AREA.buffer(1.0).contains(Point(x, z)): continue
                out.append([round(x, 2), round(z, 2), 1 if (hh >> 22) % 100 < 4 else 2])
            gx += step
    return out
