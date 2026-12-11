"""Playa de San Juan: equipamiento sobre la arena a lo largo de la Avenida de Niza (fotos del usuario solo como referencia de forma y color).

Cada ~140 m de avenida hay un «acceso»: pasarela de madera desde el paseo hasta la orilla y un grupo de palmeras plantadas en la arena; según el acceso,
además, una fila de casetas de colores, campos de vóley con red, zona de juegos con castillo de madera, columpio y bancos morado y amarillo, o una zona de
calistenia de pórticos azules. Todo es determinista (depende solo de la posición sobre la avenida) para que dos teselas vecinas no se contradigan.
"""
import math

from shapely.geometry import Point

from world_lib import box_at, hexrgb, pyramid_at

STEP, FIRST = 140.0, 60.0
WOOD, WOOD2 = hexrgb(0xc49c64), hexrgb(0xb38b55)
CASTLE, CASTLE2 = hexrgb(0x9c7240), hexrgb(0x7d5a32)
BLUE = hexrgb(0x2e74c0)
# Parque del Castillo y chiringuito Copity (Av. de Niza, frente al PAU 5): situados por la dirección y su distancia al Restaurante Aitana de OSM.
# Es el único castillo de madera de la playa; el resto de accesos que tocaban «zona de juegos» llevan vóley.
PARK = (6326.0, -3960.0)
CHIR = (6344.0, -3978.0)
HUTS = [0x2f6db5, 0xc8323a, 0x2f6db5, 0xf2c230, 0x2e8b57, 0x8e2a5e, 0xc8323a, 0xf08a3c]


def _h(x, z):
    return (int(round(x / 5.0)) * 73856093 ^ int(round(z / 5.0)) * 19349663) & 0x7fffffff


def sanjuan_beach(hf, tile, niza, sand, roads_t, near_building):
    """niza: [(puntos, ancho)] de la Avenida de Niza; sand: unión de polígonos natural=beach.
    Devuelve (piezas, palmeras, ocupados, obstáculos, rótulos de marca)."""
    x0, z0, x1, z1 = tile
    parts, palms, taken, obst, signs = [], [], [], [], []
    if sand is None or sand.is_empty: return parts, palms, taken, obst, signs

    def free(px, pz, r=2.0):
        p = Point(px, pz)
        if not sand.contains(p) or float(hf(px, pz)) < 0.35: return False
        if roads_t is not None and not roads_t.is_empty and roads_t.distance(p) < r + 1.0: return False
        return not near_building(px, pz, r)

    def inside(px, pz): return x0 <= px < x1 and z0 <= pz < z1

    done = []                                                                         # accesos ya colocados (tramos de avenida que se solapan)
    for pts, wr in niza:
        segs, acc = [], 0.0
        for i in range(len(pts) - 1):
            L = math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1])
            if L > 0.01: segs.append((acc, L, pts[i], pts[i + 1]))
            acc += L
        s = FIRST
        while s < acc:
            for (a0, L, A, B) in segs:
                if a0 <= s < a0 + L: break
            t = (s - a0) / L
            px, pz = A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t
            fx, fz = (B[0] - A[0]) / L, (B[1] - A[1]) / L; nx, nz = -fz, fx
            sd = 1 if float(hf(px + nx * 90, pz + nz * 90)) <= float(hf(px - nx * 90, pz - nz * 90)) else -1      # lado de la playa: el que baja hacia el mar
            nx, nz = nx * sd, nz * sd
            ang = -math.atan2(fz, fx); hh = _h(px, pz); kind = hh % 6
            if kind == 2: kind = 1                                                    # castillo solo en el Parque del Castillo
            pu_, pv_ = (PARK[0] - px) * nx + (PARK[1] - pz) * nz, (PARK[0] - px) * fx + (PARK[1] - pz) * fz
            park_ = 0.0 < pu_ < 160.0 and abs(pv_) < STEP / 2
            if park_: kind = 2
            s += STEP
            if any(math.hypot(px - a_, pz - b_) < 60.0 for a_, b_ in done): continue
            done.append((px, pz))

            def at(u, v): return px + nx * u + fx * v, pz + nz * u + fz * v          # u: hacia el mar; v: a lo largo de la avenida

            # pasarela de madera hasta la orilla
            u = wr / 2 + 10.5; n_ = 0; on_ = False; us_ = None
            while u < wr / 2 + 200.0:
                qx, qz = at(u, 0.0); g = float(hf(qx, qz)); ins_ = sand.contains(Point(qx, qz))
                if g < 0.45 or (on_ and not ins_): break                                   # hasta la orilla (o hasta salir de la arena)
                if not ins_: u += 2.0; continue                                             # aún en el paseo: la pasarela empieza donde empieza la arena
                on_ = True; us_ = u if us_ is None else us_
                if inside(qx, qz) and (roads_t is None or roads_t.is_empty or roads_t.distance(Point(qx, qz)) > 1.5):
                    parts.append(box_at(qx, qz, g - 0.05, g + 0.1, 1.9, 2.02, ang, WOOD if n_ % 2 else WOOD2))
                u += 2.0; n_ += 1
            if us_ is None: continue                                                         # aquí no hay arena
            ue_ = u                                                                          # orilla
            # grupo de palmeras en la arena, a un lado de la pasarela
            cu, cv = us_ + 7.0 + (hh >> 5) % 6, (14.0 if (hh >> 9) % 2 else -14.0)
            for k in range(3 + (hh >> 11) % 3):
                a = k * 2.39996 + (hh % 7); r = 1.2 + 1.6 * math.sqrt(k)
                qx, qz = at(cu + math.cos(a) * r, cv + math.sin(a) * r)
                if inside(qx, qz) and free(qx, qz, 1.0): palms.append([round(qx, 2), round(qz, 2), 1]); taken.append((qx, qz))

            if kind in (0, 4):                                                       # fila de casetas de colores
                bu, bv0 = us_ + 17.0, (-24.0 if cv > 0 else 10.0)
                for k in range(7):
                    qx, qz = at(bu, bv0 + k * 2.05)
                    if not (inside(qx, qz) and free(qx, qz, 1.2)): continue
                    g = float(hf(qx, qz)); c = hexrgb(HUTS[(k + hh) % len(HUTS)])
                    parts.append(box_at(qx, qz, g - 0.1, g + 0.12, 1.9, 2.0, ang, WOOD2))                            # tarima
                    parts.append(box_at(qx, qz, g + 0.12, g + 2.15, 1.75, 1.8, ang, c))
                    parts.append(pyramid_at(qx, qz, g + 2.15, 1.0, 0.55, c, ang + math.pi / 4))                     # tejadillo a cuatro aguas
                    dx, dz = at(bu - 0.92, bv0 + k * 2.05)
                    parts.append(box_at(dx, dz, g + 0.3, g + 1.95, 0.9, 0.05, ang, hexrgb(0xf4f1e8)))              # puerta (cara hacia el paseo)
                    taken.append((qx, qz))
                    obst.append({"id": 0, "h": 2.6, "p": [[round(qx + ex, 2), round(qz + ez, 2)] for ex, ez in
                                                         ((-0.95, -0.95), (0.95, -0.95), (0.95, 0.95), (-0.95, 0.95), (-0.95, -0.95))]})
            if kind in (1, 4, 5):                                                       # campos de vóley playa
                for k in range(3):
                    vu, vv = us_ + 30.0 + k * 19.0, (-12.0 if cv > 0 else 12.0)
                    cx, cz = at(vu, vv)
                    if vu > ue_ - 10.0 or not (inside(cx, cz) and free(cx, cz, 9.0)): continue
                    g = float(hf(cx, cz))
                    for sv in (-4.9, 4.9):                                           # postes blancos
                        qx, qz = at(vu, vv + sv); parts.append(box_at(qx, qz, g - 0.2, g + 2.45, 0.12, 0.12, ang, hexrgb(0xf4f4f2)))
                    qx, qz = at(vu, vv)
                    parts.append(box_at(qx, qz, g + 1.45, g + 2.35, 9.6, 0.03, ang, hexrgb(0x2b2e33)))                    # red
                    parts.append(box_at(qx, qz, g + 2.35, g + 2.43, 9.6, 0.05, ang, hexrgb(0xf4f4f2)))                    # cinta superior
                    for su in (-8.0, 8.0):                                                                                 # líneas de fondo (cinta azul)
                        qx, qz = at(vu + su, vv); parts.append(box_at(qx, qz, g, g + 0.03, 8.0, 0.08, ang, BLUE))
                    for sv in (-4.0, 4.0):
                        qx, qz = at(vu, vv + sv); parts.append(box_at(qx, qz, g, g + 0.03, 0.08, 16.0, ang, BLUE))
                    taken.append((cx, cz))
            if kind == 2:                                                            # Parque del Castillo: castillo de madera, columpio y bancos de colores
                cu2, cv2 = pu_, pv_
                cx, cz = at(cu2, cv2)
                if inside(cx, cz) and sand.contains(Point(cx, cz)):
                    g = float(hf(cx, cz))
                    for (tu, tv, th) in ((0.0, -2.6, 4.6), (0.0, 2.6, 4.0)):                   # dos torres
                        qx, qz = at(cu2 + tu, cv2 + tv)
                        parts.append(box_at(qx, qz, g, g + th, 2.2, 2.2, ang, CASTLE))
                        for cu3 in (-0.9, 0.9):                                                  # almenas
                            for cv3 in (-0.9, 0.0, 0.9):
                                if cu3 == 0.0 and cv3 == 0.0: continue
                                ax, az = at(cu2 + tu + cu3, cv2 + tv + cv3); parts.append(box_at(ax, az, g + th, g + th + 0.4, 0.4, 0.4, ang, CASTLE2))
                        for k in range(3): parts.append(box_at(*at(cu2 + tu - 1.12, cv2 + tv - 0.6 + k * 0.6), g + th - 2.0, g + th - 0.6, 0.12, 0.06, ang, CASTLE2))   # barrotes
                    qx, qz = at(cu2, cv2 - 2.6); parts.append(pyramid_at(qx, qz, g + 5.0, 1.3, 1.4, hexrgb(0xd9c7a0), ang + math.pi / 4))   # chapitel
                    qx, qz = at(cu2, cv2); parts.append(box_at(qx, qz, g, g + 2.4, 3.0, 1.8, ang, CASTLE))                      # muralla
                    for cv3 in (-1.0, 0.0, 1.0): parts.append(box_at(*at(cu2, cv2 + cv3), g + 2.4, g + 2.8, 0.4, 1.8, ang, CASTLE2))
                    qx, qz = at(cu2 + 2.4, cv2 + 3.4); parts.append(box_at(qx, qz, g + 0.2, g + 1.2, 0.7, 3.4, ang, hexrgb(0xb8bcc2)))   # tobogán
                    for k in range(14):                                                                                  # vallado de postes y cuerda
                        a = k * 2 * math.pi / 14; qx, qz = at(cu2 + math.cos(a) * 6.5, cv2 + math.sin(a) * 6.5)
                        if free(qx, qz, 0.3): parts.append(box_at(qx, qz, g - 0.2, g + 1.0, 0.16, 0.16, ang, CASTLE2))
                    for sv in (-1.2, 1.2):                                                                               # columpio
                        for su in (-0.8, 0.8): parts.append(box_at(*at(cu2 - 10.0 + su, cv2 + 7.0 + sv * 1.5), g, g + 2.6, 0.14, 0.14, ang, CASTLE2))
                    parts.append(box_at(*at(cu2 - 10.0, cv2 + 7.0), g + 2.5, g + 2.65, 3.8, 0.14, ang, CASTLE2))
                    for k, col in enumerate((0x7b2d8e, 0xf2d21c)):                                                       # bancos morado y amarillo
                        qx, qz = at(cu2 - 10.0, cv2 + 12.5 + k * 2.6)
                        parts.append(box_at(qx, qz, g + 0.42, g + 0.52, 1.6, 0.55, ang, hexrgb(col))); parts.append(box_at(*at(cu2 - 10.25, cv2 + 12.5 + k * 2.6), g + 0.52, g + 1.0, 1.6, 0.08, ang, hexrgb(col)))
                        parts.append(box_at(qx, qz, g, g + 0.42, 1.4, 0.45, ang, hexrgb(0x2b2e33)))
                    taken.append((cx, cz))
                    for k in range(-2, 3): taken.append(at(cu2 + k * 4.0, cv2 + 8.0))
                    obst.append({"id": 0, "h": 4.6, "p": [[round(a_[0], 2), round(a_[1], 2)] for a_ in
                                                         (at(cu2 - 1.2, cv2 - 3.8), at(cu2 + 1.2, cv2 - 3.8), at(cu2 + 1.2, cv2 + 3.8), at(cu2 - 1.2, cv2 + 3.8), at(cu2 - 1.2, cv2 - 3.8))]})
            if kind == 3:                                                            # calistenia: pórticos azules con barras
                cu2, cv2 = us_ + 14.0, (-16.0 if cv > 0 else 16.0)
                cx, cz = at(cu2, cv2)
                if inside(cx, cz) and free(cx, cz, 8.0):
                    g = float(hf(cx, cz))
                    for k in range(3):
                        fu = cu2 + (k - 1) * 6.0
                        for sv in (-2.2, 2.2): parts.append(box_at(*at(fu, cv2 + sv), g - 0.2, g + 2.7, 0.14, 0.14, ang, BLUE))
                        parts.append(box_at(*at(fu, cv2), g + 2.7, g + 2.95, 4.8, 0.16, ang, BLUE))                        # dintel
                        parts.append(box_at(*at(fu, cv2), g + 2.2, g + 2.28, 4.4, 0.05, ang, hexrgb(0x9aa0a6)))            # barra
                        for sv in (-1.2, 0.0, 1.2): parts.append(box_at(*at(fu, cv2 + sv), g + 1.4, g + 2.2, 0.03, 0.03, ang, hexrgb(0x222222)))   # anillas
                    for k in range(5): parts.append(box_at(*at(cu2 + 10.0, cv2 - 4.0 + k * 2.0), g, g + 0.9 + 0.2 * (k % 2), 0.12, 0.12, ang, BLUE))   # paralelas bajas
                    taken.append((cx, cz))
            if park_:
                hu_ = (CHIR[0] - px) * nx + (CHIR[1] - pz) * nz; hv_ = (CHIR[0] - px) * fx + (CHIR[1] - pz) * fz
                qx, qz = at(hu_, hv_)
                if inside(qx, qz): _chiringuito(parts, obst, taken, signs, at, hu_, hv_, float(hf(qx, qz)), ang, nx, nz)
    return parts, palms, taken, obst, signs


WHITE, RED, DARK = hexrgb(0xf3f1ea), hexrgb(0xd2262e), hexrgb(0x4a3526)


def _chiringuito(parts, obst, taken, signs, at, cu, cv, g, ang, nx, nz):
    """Chiringuito de playa: tarima de madera, barra blanca con remate rojo y el nombre del local, pérgola y mesas altas."""
    parts.append(box_at(*at(cu, cv), g - 0.2, g + 0.3, 9.5, 14.0, ang, WOOD2))                                  # tarima (u: 14 m hacia el mar; v: 9,5 m)
    for k in range(7): parts.append(box_at(*at(cu - 6.0 + k * 2.0, cv), g + 0.3, g + 0.32, 9.5, 0.06, ang, WOOD))   # juntas de tablas
    bu, bv = cu - 3.5, cv                                                                                        # caseta de la barra (lado del paseo)
    y0 = g + 0.3
    parts.append(box_at(*at(bu, bv), y0, y0 + 1.1, 6.2, 4.2, ang, WHITE))                                       # barra
    parts.append(box_at(*at(bu + 2.15, bv), y0 + 1.1, y0 + 1.18, 6.4, 0.5, ang, DARK))                         # mostrador
    parts.append(box_at(*at(bu - 1.9, bv), y0 + 1.1, y0 + 2.5, 6.2, 0.4, ang, WHITE))                          # pared trasera (botellero)
    for k in range(5): parts.append(box_at(*at(bu - 1.65, bv - 2.4 + k * 1.2), y0 + 1.5, y0 + 2.2, 0.25, 0.12, ang, hexrgb(0x2f8f6a if k % 2 else 0x9b6b2a)))
    for sv in (-2.95, 2.95):
        for su in (-1.95, 1.95): parts.append(box_at(*at(bu + su, bv + sv), y0 + 1.1, y0 + 2.5, 0.3, 0.3, ang, WHITE))   # pilares
    parts.append(box_at(*at(bu, bv), y0 + 2.5, y0 + 3.05, 6.8, 4.8, ang, RED))                                  # remate rojo
    parts.append(box_at(*at(bu, bv), y0 + 3.05, y0 + 3.25, 7.2, 5.2, ang, WHITE))                               # cubierta
    for su in (-2.4, 2.4):                                                                                       # nombre del local en el remate (cara al paseo y al mar)
        sx_, sz_ = at(bu + su * 1.002, bv); sd_ = 1 if su > 0 else -1
        signs.append(("COPITY", "brand|copity", sx_, sz_, nx * sd_, nz * sd_, 2.9, y0 + 2.5, "fascia", 2.9 * 60 / 320))
    pu = cu + 3.2                                                                                                # terraza con pérgola (lado del mar)
    for su in (-3.2, 3.2):
        for sv in (-4.4, 0.0, 4.4): parts.append(box_at(*at(pu + su, cv + sv), y0, y0 + 2.7, 0.16, 0.16, ang, WHITE))
    for su in (-3.2, 3.2): parts.append(box_at(*at(pu + su, cv), y0 + 2.7, y0 + 2.9, 9.2, 0.2, ang, RED))
    for k in range(9): parts.append(box_at(*at(pu, cv - 4.4 + k * 1.1), y0 + 2.9, y0 + 2.96, 0.12, 6.6, ang, WHITE))   # lamas
    for (tu, tv) in ((-1.6, -2.6), (-1.6, 0.4), (-1.6, 3.2), (1.4, -2.2), (1.4, 1.0), (1.4, 3.6)):             # mesas altas y taburetes
        parts.append(box_at(*at(pu + tu, cv + tv), y0, y0 + 1.05, 0.12, 0.12, ang, DARK))
        parts.append(box_at(*at(pu + tu, cv + tv), y0 + 1.05, y0 + 1.1, 0.8, 0.8, ang, WOOD))
        for su in (-0.75, 0.75): parts.append(box_at(*at(pu + tu + su, cv + tv), y0, y0 + 0.75, 0.38, 0.38, ang, WHITE))
    for k in range(-3, 4): taken.append(at(cu + k * 2.0, cv)); taken.append(at(cu + k * 2.0, cv + 4.0)); taken.append(at(cu + k * 2.0, cv - 4.0))
    obst.append({"id": 0, "h": 3.3, "p": [[round(a_[0], 2), round(a_[1], 2)] for a_ in
                                         (at(bu - 2.1, bv - 3.1), at(bu + 2.1, bv - 3.1), at(bu + 2.1, bv + 3.1), at(bu - 2.1, bv + 3.1), at(bu - 2.1, bv - 3.1))]})
