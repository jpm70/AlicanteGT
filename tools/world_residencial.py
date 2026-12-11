"""Residencial San Juan (Av. Maestro José Garberí Serrano, PAU 5): patio interior del bloque.

Fotos del usuario solo como referencia de forma y color; las posiciones salen de la ortofoto PNOA (IGN) y del Catastro (parcela 5717703YH2551F):
piscina grande rodeada de césped artificial con murete de ladrillo, sombrillas de brezo y tumbonas blancas, palmeras, zona infantil de suelo de caucho
negro con círculos de colores, dos pistas de pádel azules y el edificio social bajo de cubierta de grava. Los cuatro bloques altos van en ladrillo
anaranjado con terrazas acristaladas (BFIX en build_tiles.py).
"""
import math

from shapely.geometry import Point, Polygon

from world_lib import box_at, cyl_at, hexrgb, pyramid_at

RSJ_TILE = (5, -5)
RSJ_BLOCKS = (259651087, 259651089, 574338598, 574367828)          # los cuatro bloques de 9-11 plantas que cierran el patio
RSJ_C = (5722.0, -4461.0)                                          # centro de la piscina
RSJ_ANG = math.radians(48.5)                                       # eje largo del patio (NO-SE), el de las fachadas
AX, AZ = math.cos(RSJ_ANG), math.sin(RSJ_ANG)                      # u: a lo largo del patio
BX, BZ = -AZ, AX                                                   # v: a lo ancho

LAWN, LAWN2 = hexrgb(0x5f9a3e), hexrgb(0x6aa646)
BRICK = hexrgb(0xc98f5c)
DECK = hexrgb(0xe9e4d8)
WATER = hexrgb(0x46b9d8)
RUBBER = hexrgb(0x26292c)
STRAW = hexrgb(0xa98a55)
WHITE = hexrgb(0xf4f2ec)
PAVE = hexrgb(0xcdc4b4)
RSJ_HULL = [(5707, -4565), (5621, -4490), (5739, -4353), (5775, -4382), (5811, -4416), (5825, -4431), (5819, -4440), (5775, -4491)]   # envolvente de los cuatro bloques y el edificio bajo
DARK = hexrgb(0x3a2a20)


def _w(u, v):
    return RSJ_C[0] + AX * u + BX * v, RSJ_C[1] + AZ * u + BZ * v


def _rect(u0, u1, v0, v1):
    return Polygon([_w(u0, v0), _w(u1, v0), _w(u1, v1), _w(u0, v1)])


def residencial_sj(hf, drape, buildings):
    """buildings: polígonos de los edificios de la tesela (el césped y lo demás no se meten bajo ellos).
    Devuelve (piezas, palmeras, obstáculos)."""
    parts, palms, obst = [], [], []
    ang = -RSJ_ANG
    blk = None
    for b in buildings:
        blk = b.buffer(1.0) if blk is None else blk.union(b.buffer(1.0))

    def g_at(u, v): return float(hf(*_w(u, v)))

    def box(u, v, y0, y1, su, sv, col):                            # caja alineada con el patio: su a lo largo, sv a lo ancho
        parts.append(box_at(*_w(u, v), y0, y1, su, sv, ang, col))

    def obst_rect(u0, u1, v0, v1, h):
        obst.append({"id": 0, "h": h, "p": [[round(a, 2), round(b, 2)] for a, b in (_w(u0, v0), _w(u1, v0), _w(u1, v1), _w(u0, v1), _w(u0, v0))]})

    # césped artificial (dos paños) con murete de ladrillo alrededor
    lawn = _rect(-32.0, 23.5, -21.0, 9.5).union(_rect(22.0, 46.0, -2.0, 16.0))
    if blk is not None: lawn = lawn.difference(blk)
    pool_out = _rect(-21.0, 21.0, -7.5, 7.5)
    play = _rect(26.0, 42.0, -20.0, -6.0)
    lawn = lawn.difference(pool_out).difference(play)
    r = drape(lawn, 0.07, LAWN)
    if r is not None: parts.append((r[0], r[1], r[2][:, :4]))
    for (u0, u1, v0, v1) in ((-32.0, 23.5, -21.0, -21.0), (-32.0, 23.5, 9.5, 9.5), (-32.0, -32.0, -21.0, 9.5)):     # murete en tres lados (abierto hacia la zona infantil)
        L = math.hypot(u1 - u0, v1 - v0); n = max(1, int(L // 6))
        for k in range(n):
            if k == n // 2: continue                                                       # paso
            ua, va = u0 + (u1 - u0) * (k + 0.5) / n, v0 + (v1 - v0) * (k + 0.5) / n
            x_, z_ = _w(ua, va)
            if blk is not None and blk.contains(Point(x_, z_)): continue
            g = g_at(ua, va)
            box(ua, va, g - 0.3, g + 0.75, (L / n) if v0 == v1 else 0.3, 0.3 if v0 == v1 else (L / n), BRICK)
            box(ua, va, g + 0.75, g + 0.83, (L / n) if v0 == v1 else 0.38, 0.38 if v0 == v1 else (L / n), DECK)

    # solado del resto del patio (losa gris clara), sin meterse en los edificios
    hull = Polygon(RSJ_HULL).buffer(-1.0)
    pave = hull.difference(blk) if blk is not None else hull
    for q in (_rect(-32.0, 23.5, -21.0, 9.5), _rect(22.0, 46.0, -2.0, 16.0), pool_out, play, _rect(-66.0, -44.0, 2.5, 24.5), _rect(-64.5, -39.5, -25.5, -15.5)):
        pave = pave.difference(q)
    r = drape(pave, 0.05, PAVE)
    if r is not None: parts.append((r[0], r[1], r[2][:, :4]))
    # piscina: lámina de agua con andén blanco
    gp = max(g_at(u_, v_) for u_ in range(-20, 21, 2) for v_ in (-7, -3.5, 0, 3.5, 7)) + 0.12     # por encima del relieve en toda la lámina (si no, el suelo asomaba dentro)
    box(0.0, 0.0, gp - 0.6, gp - 0.12, 38.0, 11.0, WATER)
    for (u, v, su, sv) in ((0.0, -6.75, 42.0, 1.5), (0.0, 6.75, 42.0, 1.5), (-20.0, 0.0, 2.0, 12.0), (20.0, 0.0, 2.0, 12.0)):
        box(u, v, gp - 0.8, gp, su, sv, DECK)
    for v in (-2.5, 0.0, 2.5): box(0.0, v, gp - 0.13, gp - 0.115, 34.0, 0.14, hexrgb(0x2f7fa6))      # calles de nado (cinta oscura en el fondo)
    # sombrillas de brezo y tumbonas en el lado del césped
    for k in range(7):
        u = -15.0 + k * 5.0; v = -10.5
        g = g_at(u, v)
        x_, z_ = _w(u, v)
        parts.append(cyl_at(x_, z_, g, g + 2.3, 0.05, hexrgb(0x8a6a40), 6))
        parts.append(pyramid_at(x_, z_, g + 2.05, 1.25, 0.55, STRAW, ang + math.pi / 8))
        for dv in (-1.3, 1.3):
            box(u + dv, v - 1.6, g + 0.08, g + 0.38, 0.65, 1.9, WHITE)                          # tumbona
            box(u + dv, v - 0.75, g + 0.38, g + 0.8, 0.65, 0.12, WHITE)                         # respaldo
    # palmeras sobre el césped
    for (u, v) in ((-27.0, -15.0), (-22.0, 4.0), (-8.0, -17.5), (12.0, -18.0), (24.0, 6.0), (31.0, 3.0), (36.0, 10.0), (40.0, 4.0)):
        x_, z_ = _w(u, v)
        if blk is None or not blk.contains(Point(x_, z_)): palms.append([round(x_, 2), round(z_, 2), 1])

    # zona infantil: caucho negro con círculos de colores, columpios, casita con tobogán y muelles
    gz_ = g_at(34.0, -13.0)
    box(34.0, -13.0, gz_ - 0.3, gz_ + 0.1, 16.0, 14.0, RUBBER)
    for (u, v, rr, c) in ((29.5, -9.0, 1.6, 0xc0453a), (38.5, -17.0, 1.4, 0x2f8f9a), (31.0, -17.5, 1.2, 0x3a62b0), (38.0, -9.5, 1.1, 0xd9a52b)):
        x_, z_ = _w(u, v); parts.append(cyl_at(x_, z_, gz_ + 0.1, gz_ + 0.115, rr, hexrgb(c), 20))
    for (u, v) in ((29.5, -9.0), (38.5, -17.0)):                                                    # columpios de madera oscura en A
        for du in (-1.6, 1.6):
            for dv in (-0.7, 0.7): box(u + du, v + dv, gz_ + 0.1, gz_ + 2.3, 0.12, 0.12, DARK)
        box(u, v, gz_ + 2.3, gz_ + 2.42, 3.6, 0.14, hexrgb(0x8b9096))
        box(u - 0.6, v, gz_ + 0.5, gz_ + 0.58, 0.45, 0.3, hexrgb(0xb8332e)); box(u + 0.6, v, gz_ + 0.5, gz_ + 0.58, 0.45, 0.3, hexrgb(0xb8332e))
    box(35.0, -12.5, gz_ + 0.1, gz_ + 1.3, 1.6, 1.6, hexrgb(0xd9a52b))                              # casita
    box(35.0, -12.5, gz_ + 1.3, gz_ + 2.2, 1.6, 1.6, hexrgb(0xc0453a))
    x_, z_ = _w(35.0, -12.5); parts.append(pyramid_at(x_, z_, gz_ + 2.2, 1.0, 0.7, hexrgb(0x3a62b0), ang + math.pi / 4))
    box(35.0, -14.6, gz_ + 0.3, gz_ + 1.1, 0.7, 2.6, hexrgb(0x3e9a4a))                              # tobogán
    for (u, v, c) in ((31.5, -12.5, 0xd9c23a), (32.6, -12.5, 0x2f8f9a)):                           # balancines de muelle
        box(u, v, gz_ + 0.1, gz_ + 0.75, 0.35, 0.8, hexrgb(c))
    for (u, su, sv, v) in ((34.0, 16.0, 0.3, -20.15), (26.0, 0.3, 14.0, -13.0), (42.0, 0.3, 14.0, -13.0)):   # murete de la zona infantil
        g = g_at(u, v); box(u, v, g - 0.3, g + 0.8, su, sv, BRICK)

    # dos pistas de pádel azules con fondo de cristal y malla negra
    for vc in (8.0, 19.0):
        uc = -55.0
        g = g_at(uc, vc)
        box(uc, vc, g - 0.3, g + 0.08, 20.0, 10.0, hexrgb(0x2f74a8))
        box(uc, vc, g + 0.08, g + 0.09, 0.08, 10.0, WHITE)                                          # red (línea)
        box(uc, vc, g + 0.09, g + 0.95, 0.05, 10.0, hexrgb(0x1e2226))
        for su in (-9.95, 9.95):                                                                    # fondos de cristal (y malla encima)
            box(uc + su, vc, g + 0.08, g + 3.0, 0.08, 10.0, hexrgb(0xa9c9d2))
            box(uc + su, vc, g + 3.0, g + 4.0, 0.05, 10.0, hexrgb(0x1e2226))
        for sv in (-4.98, 4.98):                                                                    # laterales: cristal abajo, malla oscura arriba
            box(uc + 7.0, vc + sv, g + 0.08, g + 3.0, 6.0, 0.06, hexrgb(0xa9c9d2)); box(uc - 7.0, vc + sv, g + 0.08, g + 3.0, 6.0, 0.06, hexrgb(0xa9c9d2))
            box(uc, vc + sv, g + 0.08, g + 3.0, 8.0, 0.04, hexrgb(0x1e2226))
        for su in (-10.0, -5.0, 0.0, 5.0, 10.0):                                                    # postes negros
            for sv in (-5.0, 5.0): box(uc + su, vc + sv, g, g + 4.0, 0.1, 0.1, hexrgb(0x1e2226))
        obst_rect(uc - 10.0, uc + 10.0, vc - 5.0, vc + 5.0, 4.0)

    # edificio social bajo: muros ocre, banda clara y cubierta de grava con máquinas
    uc, vc = -52.0, -20.5
    g = max(g_at(uc - 12, vc - 4.5), g_at(uc + 12, vc + 4.5), g_at(uc - 12, vc + 4.5), g_at(uc + 12, vc - 4.5))
    box(uc, vc, g - 1.0, g + 3.1, 24.0, 9.0, hexrgb(0xd9b26f))
    box(uc, vc, g + 3.1, g + 3.5, 24.4, 9.4, hexrgb(0xe7dcc6))
    box(uc, vc, g + 3.5, g + 3.56, 23.4, 8.4, hexrgb(0x9c8f82))
    for k in range(5): box(uc - 8.0 + k * 3.6, vc + (1.5 if k % 2 else -1.6), g + 3.56, g + 4.2, 1.0, 0.8, hexrgb(0xdedfdc))   # máquinas del aire
    for k in range(4): box(uc - 9.0 + k * 6.0, vc + 4.52, g + 0.2, g + 2.6, 4.0, 0.06, hexrgb(0x5f6870))                     # cristaleras hacia el patio
    obst_rect(uc - 12.0, uc + 12.0, vc - 4.5, vc + 4.5, 3.6)
    return parts, palms, obst
