"""Estadio José Rico Pérez (Hércules C.F.) visto desde el aire y desde la calle.

Medidas sacadas de la ortofoto PNOA (sobre la huella de OSM 43292292); forma y color de las fotos del usuario:
- tribuna oeste con visera de hormigón y anexos de entrada delante;
- lateral este de dos anfiteatros, con «HERCULES C.F.» y «1922 - 2023» escritos con asientos blancos;
- fondos norte (alto) y sur, esquinas curvas; todo el graderío azul con escaleras amarillas;
- campo de césped a franjas con sus líneas y porterías, sin pista de atletismo;
- cuatro torres de focos azules.
Ejes locales: u hacia el este (a través del campo), v hacia el sur (a lo largo del campo); origen en el centro del campo.
"""
import math
import numpy as np

from world_lib import box_at, cyl_at
from world_decks import _Mesh

RICO_ID = 43292292
C = (-934.0, -1570.0)
_vx, _vz = -7.0, 174.0
_l = math.hypot(_vx, _vz); VX, VZ = _vx / _l, _vz / _l          # eje v (sur)
UX, UZ = VZ, -VX                                                    # eje u (este)
ANG = -math.atan2(UZ, UX)                                           # giro de las cajas alineadas con u
K = 0.55                                                            # pendiente de las gradas

BLUE = [34, 86, 178, 255]; BLUE2 = [27, 70, 150, 255]; AISLE = [232, 172, 44, 255]; WALK = [172, 174, 172, 255]
CONC = [206, 204, 198, 255]; CONC2 = [184, 182, 176, 255]; DARK = [44, 46, 52, 255]; WHITE = [244, 244, 240, 255]
GRASS = [58, 132, 58, 255]; GRASS2 = [70, 150, 66, 255]; LINE = [236, 238, 234, 255]; ROOF = [188, 188, 184, 255]


def W(u, v): return (C[0] + u * UX + v * VX, C[1] + u * UZ + v * VZ)


def rico_perez(hf):
    """(partes, obstáculos) del estadio completo (se emite entero en la tesela de su centro)."""
    m = _Mesh(); parts = []; obst = []
    # cota del campo: la más alta de su huella (el relieve tiene pendiente y asomaba por encima del césped)
    g = max(float(hf(*W(u_, v_))) for u_ in (-40.0, -20.0, 0.0, 20.0, 38.0) for v_ in (-60.0, -30.0, 0.0, 30.0, 60.0)); yp = g + 0.2

    def P(u, v, y): x, z = W(u, v); return (x, y, z)
    def N(nu, ny, nv): return (nu * UX + nv * VX, ny, nu * UZ + nv * VZ)
    def gy(u, v): return float(hf(*W(u, v)))
    def box(u, v, y0, y1, su, sv, col): x, z = W(u, v); parts.append(box_at(x, z, y0, y1, su, sv, ANG, col))
    def rect_obst(u0, v0, u1, v1, h):
        obst.append({"id": RICO_ID, "h": round(h, 1), "p": [[round(c, 2) for c in W(u, v)] for u, v in ((u0, v0), (u1, v0), (u1, v1), (u0, v1), (u0, v0))]})

    # --- grada recta: borde interior de A a B (en uv), hacia fuera n, fondo D, cota de arranque y0 (sobre g) ---
    def stand(A, B, n, D, y0, aisle_every=12.5, back=True, row=0.85, gaps=()):
        L = math.hypot(B[0] - A[0], B[1] - A[1]); tu, tv = (B[0] - A[0]) / L, (B[1] - A[1]) / L
        up = N(-n[0] * K, 1.0, -n[1] * K)
        nr = max(1, int(D / row))
        for r in range(nr):
            d0, d1 = r * D / nr, (r + 1) * D / nr
            q = [P(A[0] + n[0] * d0, A[1] + n[1] * d0, g + y0 + d0 * K), P(B[0] + n[0] * d0, B[1] + n[1] * d0, g + y0 + d0 * K),
                 P(B[0] + n[0] * d1, B[1] + n[1] * d1, g + y0 + d1 * K), P(A[0] + n[0] * d1, A[1] + n[1] * d1, g + y0 + d1 * K)]
            m.quad(q, up, BLUE if r % 2 == 0 else BLUE2)
        na = max(1, int(L / aisle_every))
        for a in range(na + 1):                                                         # escaleras (amarillas)
            t = a * L / na
            if any(lo <= t <= hi for lo, hi in gaps): continue
            t0, t1 = max(0.0, t - 0.6), min(L, t + 0.6)
            q = [P(A[0] + tu * t0, A[1] + tv * t0, g + y0 + 0.05), P(A[0] + tu * t1, A[1] + tv * t1, g + y0 + 0.05),
                 P(A[0] + tu * t1 + n[0] * D, A[1] + tv * t1 + n[1] * D, g + y0 + D * K + 0.05), P(A[0] + tu * t0 + n[0] * D, A[1] + tv * t0 + n[1] * D, g + y0 + D * K + 0.05)]
            m.quad(q, up, AISLE)
        inw = N(-n[0], 0.0, -n[1])
        m.quad([P(A[0], A[1], yp), P(B[0], B[1], yp), P(B[0], B[1], g + y0 + 0.1), P(A[0], A[1], g + y0 + 0.1)], inw, [52, 80, 140, 255])   # peto del campo
        if back:
            ou = N(n[0], 0.0, n[1]); yt = g + y0 + D * K
            Ao, Bo = (A[0] + n[0] * D, A[1] + n[1] * D), (B[0] + n[0] * D, B[1] + n[1] * D)
            m.quad([P(Ao[0], Ao[1], gy(*Ao) - 0.5), P(Bo[0], Bo[1], gy(*Bo) - 0.5), P(Bo[0], Bo[1], yt + 1.1), P(Ao[0], Ao[1], yt + 1.1)], ou, CONC)
            m.quad([P(Ao[0] - n[0] * 0.3, Ao[1] - n[1] * 0.3, yt + 1.1), P(Bo[0] - n[0] * 0.3, Bo[1] - n[1] * 0.3, yt + 1.1), P(Bo[0], Bo[1], yt + 1.1), P(Ao[0], Ao[1], yt + 1.1)], (0, 1, 0), CONC2)
            m.quad([P(Ao[0] - n[0] * 0.3, Ao[1] - n[1] * 0.3, yt), P(Bo[0] - n[0] * 0.3, Bo[1] - n[1] * 0.3, yt), P(Bo[0] - n[0] * 0.3, Bo[1] - n[1] * 0.3, yt + 1.1), P(Ao[0] - n[0] * 0.3, Ao[1] - n[1] * 0.3, yt + 1.1)], inw, CONC2)
            for k in range(int(L / 6.0) + 1):                                             # pilares de la fachada
                t = k * L / max(1, int(L / 6.0)); pu, pv = A[0] + tu * t + n[0] * (D + 0.25), A[1] + tv * t + n[1] * (D + 0.25)
                box(pu, pv, gy(pu, pv) - 0.5, yt, 0.6 if abs(n[0]) > 0.5 else 0.8, 0.8 if abs(n[0]) > 0.5 else 0.6, CONC2)
        return g + y0 + D * K

    # --- esquina curva: centro O (esquina del campo), radios 0..D, ángulos a0..a1 (en uv) ---
    def corner(O, a0, a1, D, y0, row=0.85, seg=10):
        nr = max(1, int(D / row))
        for s in range(seg):
            b0, b1 = a0 + (a1 - a0) * s / seg, a0 + (a1 - a0) * (s + 1) / seg
            c0, s0, c1, s1 = math.cos(b0), math.sin(b0), math.cos(b1), math.sin(b1); cm, sm = math.cos((b0 + b1) / 2), math.sin((b0 + b1) / 2)
            up = N(-cm * K, 1.0, -sm * K)
            for r in range(nr):
                d0, d1 = 0.5 + r * D / nr, 0.5 + (r + 1) * D / nr
                m.quad([P(O[0] + c0 * d0, O[1] + s0 * d0, g + y0 + d0 * K), P(O[0] + c1 * d0, O[1] + s1 * d0, g + y0 + d0 * K),
                        P(O[0] + c1 * d1, O[1] + s1 * d1, g + y0 + d1 * K), P(O[0] + c0 * d1, O[1] + s0 * d1, g + y0 + d1 * K)], up, AISLE if (s == seg // 2 and False) else (BLUE if r % 2 == 0 else BLUE2))
            if s % 3 == 1:
                q = [P(O[0] + c0 * 0.5, O[1] + s0 * 0.5, g + y0 + 0.3), P(O[0] + c0 * 0.5 + (-s0) * 1.2, O[1] + s0 * 0.5 + c0 * 1.2, g + y0 + 0.3),
                     P(O[0] + c0 * (D + 0.5) + (-s0) * 1.2, O[1] + s0 * (D + 0.5) + c0 * 1.2, g + y0 + (D + 0.5) * K + 0.05), P(O[0] + c0 * (D + 0.5), O[1] + s0 * (D + 0.5), g + y0 + (D + 0.5) * K + 0.05)]
                m.quad(q, up, AISLE)
            R = D + 0.5; yt = g + y0 + R * K; ou = N(cm, 0.0, sm)
            Ao, Bo = (O[0] + c0 * R, O[1] + s0 * R), (O[0] + c1 * R, O[1] + s1 * R)
            m.quad([P(Ao[0], Ao[1], gy(*Ao) - 0.5), P(Bo[0], Bo[1], gy(*Bo) - 0.5), P(Bo[0], Bo[1], yt + 1.1), P(Ao[0], Ao[1], yt + 1.1)], ou, CONC if s % 2 else CONC2)
            m.quad([P(Ao[0] - c0 * 0.3, Ao[1] - s0 * 0.3, yt + 1.1), P(Bo[0] - c1 * 0.3, Bo[1] - s1 * 0.3, yt + 1.1), P(Bo[0], Bo[1], yt + 1.1), P(Ao[0], Ao[1], yt + 1.1)], (0, 1, 0), CONC2)
        return g + y0 + (D + 0.5) * K

    U0, U1, V0, V1 = -38.0, 36.0, -58.0, 58.0                                         # borde interior del graderío (rectángulo del campo con su margen)
    # campo: césped a franjas, líneas y porterías
    for k in range(20):
        v0_, v1_ = V0 + k * (V1 - V0) / 20, V0 + (k + 1) * (V1 - V0) / 20
        m.quad([P(U0, v0_, yp), P(U1, v0_, yp), P(U1, v1_, yp), P(U0, v1_, yp)], (0, 1, 0), GRASS if k % 2 == 0 else GRASS2)
    for (a_, b_, nn) in (((U0, V0), (U1, V0), (0, -1)), ((U1, V0), (U1, V1), (1, 0)), ((U1, V1), (U0, V1), (0, 1)), ((U0, V1), (U0, V0), (-1, 0))):   # zócalo del campo hasta el terreno
        m.quad([P(a_[0], a_[1], gy(*a_) - 1.0), P(b_[0], b_[1], gy(*b_) - 1.0), P(b_[0], b_[1], yp), P(a_[0], a_[1], yp)], N(nn[0], 0, nn[1]), CONC2)
    cu = (U0 + U1) / 2; hl, hw = 52.5, 34.0
    def line(u0, v0_, u1, v1_, w=0.14):
        L = math.hypot(u1 - u0, v1_ - v0_) or 1.0; nu, nv = -(v1_ - v0_) / L * w / 2, (u1 - u0) / L * w / 2
        m.quad([P(u0 + nu, v0_ + nv, yp + 0.03), P(u1 + nu, v1_ + nv, yp + 0.03), P(u1 - nu, v1_ - nv, yp + 0.03), P(u0 - nu, v0_ - nv, yp + 0.03)], (0, 1, 0), LINE)
    for (a, b) in (((cu - hw, -hl), (cu + hw, -hl)), ((cu - hw, hl), (cu + hw, hl)), ((cu - hw, -hl), (cu - hw, hl)), ((cu + hw, -hl), (cu + hw, hl)), ((cu - hw, 0), (cu + hw, 0))):
        line(a[0], a[1], b[0], b[1])
    for sgn in (-1, 1):
        for (w_, d_) in ((20.15, 16.5), (9.15, 5.5)):                                    # área grande y área pequeña
            line(cu - w_, sgn * hl, cu - w_, sgn * (hl - d_)); line(cu + w_, sgn * hl, cu + w_, sgn * (hl - d_)); line(cu - w_, sgn * (hl - d_), cu + w_, sgn * (hl - d_))
        box(cu, sgn * (hl - 11), yp, yp + 0.05, 0.3, 0.3, LINE)
        for k in range(10):                                                              # semicírculo del área
            a0_, a1_ = math.pi * (0.2 + 0.6 * k / 10), math.pi * (0.2 + 0.6 * (k + 1) / 10)
            line(cu + 9.15 * math.cos(a0_), sgn * (hl - 11 - 9.15 * math.sin(a0_)), cu + 9.15 * math.cos(a1_), sgn * (hl - 11 - 9.15 * math.sin(a1_)))
        for e in (-3.66, 3.66):                                                          # portería: postes, larguero y red
            box(cu + e, sgn * (hl + 0.1), yp, yp + 2.44, 0.14, 0.14, WHITE)
        box(cu, sgn * (hl + 0.1), yp + 2.37, yp + 2.51, 7.46, 0.14, WHITE)
        box(cu, sgn * (hl + 1.1), yp + 2.3, yp + 2.36, 7.3, 2.0, [222, 224, 222, 255])
    for k in range(24):
        a0_, a1_ = 2 * math.pi * k / 24, 2 * math.pi * (k + 1) / 24
        line(cu + 9.15 * math.cos(a0_), 9.15 * math.sin(a0_), cu + 9.15 * math.cos(a1_), 9.15 * math.sin(a1_))

    # graderío
    yN = stand((U1, V0), (U0, V0), (0.0, -1.0), 34.0, 1.6)                           # fondo norte
    yS = stand((U0, V1), (U1, V1), (0.0, 1.0), 22.0, 1.6)                            # fondo sur
    yW = stand((U0, V1), (U0, V0), (-1.0, 0.0), 12.0, 1.6, back=False)               # tribuna (detrás va el edificio)
    yE1 = stand((U1, V0), (U1, V1), (1.0, 0.0), 20.0, 1.6, back=False)               # lateral este, anfiteatro bajo
    UE2 = U1 + 22.0; VE2 = 50.0
    yE2 = stand((UE2, -VE2), (UE2, VE2), (1.0, 0.0), 22.0, (yE1 - g) + 2.6)          # anfiteatro alto
    m.quad([P(U1 + 20, V0, yE1), P(U1 + 20, V1, yE1), P(UE2, V1, yE1), P(UE2, V0, yE1)], (0, 1, 0), WALK)   # pasillo entre anfiteatros
    m.quad([P(UE2, -VE2, yE1), P(UE2, VE2, yE1), P(UE2, VE2, yE1 + 2.6), P(UE2, -VE2, yE1 + 2.6)], N(-1, 0, 0), CONC2)
    for k in range(9):                                                                # vomitorios del pasillo
        box(UE2 - 0.6, -44 + k * 11, yE1, yE1 + 2.2, 0.3, 2.4, DARK)
    for sv in (-1, 1):                                                                # testeros del anfiteatro alto (cuña triangular)
        v_ = sv * VE2; ou = N(0, 0, sv)
        m.quad([P(UE2, v_, yE1), P(UE2 + 22, v_, yE1), P(UE2 + 22, v_, yE2 + 1.1), P(UE2, v_, yE1 + 2.6)], ou, CONC)
        m.quad([P(U1 + 20, sv * V1, gy(U1 + 20, sv * V1) - 0.5), P(UE2 + 22, sv * V1, gy(UE2 + 22, sv * V1) - 0.5), P(UE2 + 22, sv * V1, yE1), P(U1 + 20, sv * V1, yE1)], ou, CONC)
        m.quad([P(UE2 + 22, sv * VE2, yE1), P(UE2 + 22, sv * V1, yE1), P(UE2 + 22, sv * V1, yE1 + 0.3), P(UE2 + 22, sv * VE2, yE1 + 0.3)], N(1, 0, 0), CONC2)
        m.quad([P(UE2, sv * VE2, yE1 + 0.02), P(UE2 + 22, sv * VE2, yE1 + 0.02), P(UE2 + 22, sv * V1, yE1 + 0.02), P(UE2, sv * V1, yE1 + 0.02)], (0, 1, 0), WALK)
    m.quad([P(UE2 + 22, V0, gy(UE2 + 22, V0) - 0.5), P(UE2 + 22, V1, gy(UE2 + 22, V1) - 0.5), P(UE2 + 22, V1, yE1), P(UE2 + 22, V0, yE1)], N(1, 0, 0), CONC)
    for k in range(20):                                                               # pilares del lateral alto
        box(UE2 + 22.3, -55 + k * 5.8, gy(UE2 + 22, -55 + k * 5.8) - 0.5, yE2 + 1.1, 0.6, 0.9, CONC2)
    corner((U0, V0), math.pi, 1.5 * math.pi, 22.0, 1.6)                              # esquinas
    corner((U1, V0), 1.5 * math.pi, 2.0 * math.pi, 20.0, 1.6)
    corner((U0, V1), 0.5 * math.pi, math.pi, 13.0, 1.6)
    corner((U1, V1), 0.0, 0.5 * math.pi, 17.0, 1.6)

    # tribuna: edificio trasero, visera y anexos de entrada
    gB = gy(-57, 0)
    box(-57.0, 0.0, gB - 0.5, g + 14.0, 14.0, 108.0, CONC)
    for k in range(3):
        box(-64.1, 0.0, g + 3.2 + k * 3.6, g + 4.4 + k * 3.6, 0.2, 104.0, [70, 84, 104, 255])      # bandas de ventanas
    box(-51.5, 0.0, g + 1.6 + 12 * K, g + 14.0, 3.0, 106.0, CONC2)
    for k in range(9):                                                                 # pilares y vigas de la visera
        vv = -52 + k * 13
        box(-63.5, vv, g + 14.0, g + 19.6, 0.7, 0.7, CONC2)
        box(-52.0, vv, g + 19.3, g + 20.4, 24.0, 0.5, [150, 150, 148, 255])
    box(-52.0, 0.0, g + 18.6, g + 19.3, 25.0, 106.0, ROOF)                           # visera de hormigón
    box(-39.8, 0.0, g + 17.9, g + 19.3, 0.4, 106.0, WHITE)                           # frente blanco de la visera
    box(-66.0, 0.0, g + 13.5, g + 14.2, 2.0, 108.0, CONC2)
    for vv, su, sv_, h_ in ((-22.0, 9.0, 10.0, 7.0), (22.0, 9.0, 10.0, 7.0), (0.0, 12.0, 18.0, 5.0)):   # anexos de la fachada principal
        gg = gy(-69, vv)
        box(-69.0, vv, gg - 0.5, gg + h_, su, sv_, [222, 214, 196, 255])
        box(-69.0, vv, gg + h_, gg + h_ + 0.4, su + 0.6, sv_ + 0.6, [196, 188, 170, 255])
    box(-73.0, 0.0, gg, gg + 3.2, 3.0, 8.0, DARK)                                     # puerta principal

    # letras con asientos blancos
    parts.extend(_letters("HERCULES C.F.", U1 + 10.0, 0.0, 4.6, 1.6, (1.0, 0.0), P, N, g, base_u=U1))
    parts.extend(_letters("1922 - 2023", UE2 + 11.0, 0.0, 4.2, (yE1 - g) + 2.6, (1.0, 0.0), P, N, g, base_u=UE2))

    # torres de focos (azules, foco blanco inclinado hacia el campo)
    for (tu_, tv_) in ((-62.0, -96.0), (60.0, -96.0), (-60.0, 88.0), (66.0, 84.0)):
        gt = gy(tu_, tv_); H = 50.0
        box(tu_, tv_, gt - 0.5, gt + H, 1.4, 1.4, [30, 78, 168, 255])
        box(tu_, tv_, gt + 14, gt + 24, 1.6, 1.6, WHITE)
        ax_, az_ = -tu_, -tv_; l_ = math.hypot(ax_, az_); ax_, az_ = ax_ / l_, az_ / l_
        box(tu_ + ax_ * 0.8, tv_ + az_ * 0.8, gt + H - 0.5, gt + H + 3.5, 8.0 * abs(az_) + 1.5, 8.0 * abs(ax_) + 1.5, [214, 216, 212, 255])
        box(tu_ + ax_ * 1.5, tv_ + az_ * 1.5, gt + H, gt + H + 3.0, 7.2 * abs(az_) + 0.4, 7.2 * abs(ax_) + 0.4, [255, 250, 226, 255])
        obst.append({"id": RICO_ID, "h": 50, "p": [[round(c, 2) for c in W(tu_ + du, tv_ + dv)] for du, dv in ((-1, -1), (1, -1), (1, 1), (-1, 1), (-1, -1))]})

    mv = m.out()
    if mv is not None: parts.append(mv)
    # colisión: cada grada y el edificio de la tribuna
    rect_obst(U0, V0 - 34, U1, V0, yN - g); rect_obst(U0, V1, U1, V1 + 22, yS - g)
    rect_obst(U0 - 12, V0, U0, V1, yW - g); rect_obst(-64, -54, U0 - 12, 54, 14.0); rect_obst(-74, -27, -64, 27, 7.0)
    rect_obst(U1, V0, UE2 + 22, V1, yE2 - g)
    for (ou_, ov_, su_, sv_, D_) in ((U0, V0, -1, -1, 22), (U1, V0, 1, -1, 20), (U0, V1, -1, 1, 13), (U1, V1, 1, 1, 17)):
        pts = [(ou_, ov_)] + [(ou_ + su_ * D_ * math.cos(a), ov_ + sv_ * D_ * math.sin(a)) for a in np.linspace(0, math.pi / 2, 6)] + [(ou_, ov_)]
        obst.append({"id": RICO_ID, "h": round(1.6 + D_ * K, 1), "p": [[round(c, 2) for c in W(u, v)] for u, v in pts]})
    return parts, obst


def _letters(text, u_mid, v_mid, height, y0, n, P, N, g, base_u=None):
    """Texto escrito con asientos blancos sobre la grada que sube hacia +u: corre a lo largo de v (de norte a sur), con la parte alta de las letras grada arriba."""
    try:
        from PIL import Image, ImageDraw, ImageFont
        try: font = ImageFont.truetype("arialbd.ttf", 22)
        except Exception: font = ImageFont.load_default()
        l_, t_, r_, b_ = font.getbbox(text)
        im = Image.new("L", (r_ - l_ + 2, b_ - t_ + 2), 0)
        ImageDraw.Draw(im).text((1 - l_, 1 - t_), text, fill=255, font=font)
        A = np.asarray(im) > 110
    except Exception:
        return []
    rows, cols = A.shape
    cell = height / rows
    u_lo = u_mid - height / 2
    v0 = v_mid - cols * cell / 2
    m = _Mesh()
    up = N(-n[0] * K, 1.0, -n[1] * K)
    def y_at(u): return y0 + (u - base_u) * K
    for r in range(rows):
        uu1 = u_lo + (rows - r) * cell; uu0 = uu1 - cell               # fila 0 (arriba de la letra) = grada más alta
        c = 0
        while c < cols:
            if not A[r, c]: c += 1; continue
            c0 = c
            while c < cols and A[r, c]: c += 1
            va, vb = v0 + c0 * cell, v0 + c * cell
            m.quad([P(uu0, va, 0), P(uu0, vb, 0), P(uu1, vb, 0), P(uu1, va, 0)], up, WHITE)
    out = m.out()
    if out is None: return []
    V, F, Cc = out
    # cota: los cuadros se crean a y=0 y cada vértice se sube a la grada según su u (proyección sobre el eje u)
    Cx, Cz = C
    for i in range(len(V)):
        u = (V[i][0] - Cx) * UX + (V[i][2] - Cz) * UZ
        V[i][1] = g + y_at(u) + 0.08
    return [(V, F, Cc)]


def rico_perez_tile(hf, tile):
    x0, z0, x1, z1 = tile
    if not (x0 <= C[0] < x1 and z0 <= C[1] < z1): return [], []
    return rico_perez(hf)
