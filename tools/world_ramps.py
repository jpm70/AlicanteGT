"""Rampas de los pasos inferiores (para build_tiles.py).

En OSM el tramo `tunnel=yes` es solo la parte CUBIERTA (bajo la rotonda o la calle de encima); la bajada va en las vías que llegan a él,
que no llevan etiqueta de túnel. Antes la rampa se metía dentro del propio túnel: en los pasos cortos (los de la Av. de Dénia bajo las rotondas)
el tramo de debajo del anillo quedaba como trinchera abierta, con un hueco en la calzada de la rotonda; el coche que iba por arriba caía al túnel
y el que iba por abajo salía a la calle.

Aquí cada túnel de calzada se alarga por sus vías de acceso (las que siguen en línea con él, sin cruces ni desvíos por medio) hasta RAMP_L m
por cada boca, y esas vías pierden ese tramo como calle de superficie.
"""
import math
from collections import defaultdict

RAMP_L = 66.0                 # largo de rampa para bajar MAX_DEPTH (6,6 m) al 10 %
MIN_SLOPE, MAX_SLOPE = 0.10, 0.15
MAX_DEPTH = 6.6
ALIGN = 0.85                  # coseno mínimo entre el túnel y la vía de acceso (≈ 32°)
NONE = (None, "", "no")


def _len(q):
    return sum(math.hypot(q[i + 1][0] - q[i][0], q[i + 1][1] - q[i][1]) for i in range(len(q) - 1))


def _unit(a, b):
    dx, dz = b[0] - a[0], b[1] - a[1]
    l = math.hypot(dx, dz) or 1.0
    return dx / l, dz / l


def _cut(q, d):
    """Parte la polilínea q a d m de su inicio: (tramo [0, d], tramo [d, fin])."""
    acc = 0.0
    for i in range(len(q) - 1):
        l = math.hypot(q[i + 1][0] - q[i][0], q[i + 1][1] - q[i][1])
        if acc + l >= d:
            t = (d - acc) / (l or 1.0)
            m = (q[i][0] + (q[i + 1][0] - q[i][0]) * t, q[i][1] + (q[i + 1][1] - q[i][1]) * t)
            return q[:i + 1] + [m], [m] + q[i + 1:]
        acc += l
    return list(q), [q[-1]]


def tunnel_ramps(items, is_tunnel, is_road):
    """items: [(way_id, tags, pts)] de todas las vías de calzada a la vista (la tesela y sus vecinas).
    is_tunnel(tags, pts): ¿se construye como túnel de calzada? · is_road(tags): ¿es calzada de superficie (sin puente ni túnel)?
    Devuelve (ext, trim):
      ext[way_id]  = (pts_alargados, (pendiente_inicio, pendiente_fin)) para cada túnel con alguna rampa en sus accesos;
      trim[way_id] = pts que le quedan a una vía de acceso como calle de superficie (None = toda ella es rampa)."""
    key = lambda p: (round(p[0], 2), round(p[1], 2))
    roads = [(i, t, list(p)) for (i, t, p) in items if is_road(t) and len(p) >= 2]
    ends = defaultdict(list)                    # nodo extremo -> [(índice en roads, empieza ahí)]
    touch = defaultdict(set)                    # nodo -> vías de calzada (cualquiera) que pasan por él
    for n, (_, _, p) in enumerate(roads):
        ends[key(p[0])].append((n, True)); ends[key(p[-1])].append((n, False))
    for (i, t, p) in items:
        for q in p: touch[key(q)].add(i)

    chains = {}                                 # (túnel, boca) -> [(n, desde_inicio, tramo)]
    for (tid, t, p) in items:
        if not is_tunnel(t, p): continue
        for end in (0, 1):
            E, prev = (p[-1], p[-2]) if end else (p[0], p[1])
            ux, uz = _unit(prev, E)
            need, cur, used, ch = RAMP_L, E, {tid}, []
            while need > 1.0:
                if len(touch[key(cur)] - used) != 1: break       # en este nodo se juntan o separan otras calles: la rampa acaba aquí
                best = None
                for (n, st) in ends.get(key(cur), []):
                    rid, _, q = roads[n]
                    if rid in used: continue
                    q = q if st else q[::-1]
                    vx, vz = _unit(q[0], q[1])
                    c = ux * vx + uz * vz
                    if c > ALIGN and (best is None or c > best[0]): best = (c, n, st, q)
                if best is None: break
                _, n, st, q = best
                L = _len(q); take = min(L, need)
                ch.append([n, st, take]); used.add(roads[n][0]); need -= take
                if take < L: break
                cur = q[-1]; ux, uz = _unit(q[-2], q[-1])
            if ch: chains[(tid, end)] = ch

    # una misma vía entre dos túneles: cada rampa se queda como mucho con la mitad
    asked = defaultdict(list)
    for k, ch in chains.items():
        for el in ch: asked[el[0]].append(el)
    for n, els in asked.items():
        L = _len(roads[n][2])
        if len(els) > 1 and sum(e[2] for e in els) > L:
            for e in els: e[2] = min(e[2], L / 2)
    for k, ch in list(chains.items()):                 # si un tramo se recortó, la cadena no sigue más allá
        for j, el in enumerate(ch):
            if el[2] < _len(roads[el[0]][2]) - 0.01:
                chains[k] = ch[:j + 1]; break

    trim = {}
    for n, els in asked.items():
        rid, _, q = roads[n]
        a = sum(e[2] for e in els if e[1]); b = sum(e[2] for e in els if not e[1])
        L = _len(q)
        if a + b >= L - 3.0: trim[rid] = None; continue
        rest = q
        if b > 0: rest = _cut(rest[::-1], b)[1][::-1]
        if a > 0: rest = _cut(rest, a)[1]
        trim[rid] = rest

    ext = {}
    for (tid, t, p) in items:
        if not is_tunnel(t, p): continue
        pre, post, sl = [], [], [MIN_SLOPE, MIN_SLOPE]
        for end in (0, 1):
            ch = chains.get((tid, end))
            if not ch: continue
            seg = []
            for (n, st, take) in ch:
                q = roads[n][2] if st else roads[n][2][::-1]
                part = _cut(q, take)[0]
                seg += part[1:] if seg else part[1:]
            el = sum(e[2] for e in ch)
            sl[end] = min(MAX_SLOPE, max(MIN_SLOPE, MAX_DEPTH / max(el, 1e-6)))
            if end: post = seg
            else: pre = seg[::-1]
        if pre or post:
            ext[tid] = (pre + list(p) + post, tuple(sl))
    return ext, trim
