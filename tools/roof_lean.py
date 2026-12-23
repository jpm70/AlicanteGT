"""Desplazamiento de los tejados en la ortofoto (no es una ortofoto verdadera: los edificios altos salen inclinados hacia fuera del centro de cada foto aérea)
-> public/world/roof_lean.json: {"cell": 250, "k": {"<cx>_<cz>": [kx, kz]}}, en metros de desplazamiento por metro de altura.

Para cada celda prueba desplazamientos k·h y mide el contraste de la foto a través de los contornos (desplazados) de los edificios de 15 m o más. Gana el que mejor
resulta sumando la celda y sus vecinas: por separado, algunas se iban a un máximo falso (aleros, patios) y en el tejado asomaba una franja de fachada.
Uso, desde la raíz: python tools/roof_lean.py
"""
import json, os
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from PIL import Image

T = "public/world/tiles/"
CELL, TILE = 250, 1000
MIN_PTS = 300          # metros de contorno (sumando vecinas) necesarios para fiarse
NEAR = 0.45            # peso de cada celda vecina frente a la propia
KS = np.round(np.arange(-0.5, 0.501, 0.05), 2)


def tile(k):
    """{(cx, cz): (metros de contorno, contraste para cada kx, kz)} de las celdas de la tesela."""
    tx, tz = map(int, k.split("_"))
    if not os.path.exists(T + k + ".jpg"): return {}
    g = np.asarray(Image.open(T + k + ".jpg").convert("L"), dtype=np.float32); S = g.shape[0] / TILE
    gx = np.zeros_like(g); gz = np.zeros_like(g)
    gx[:, 1:-1] = g[:, 2:] - g[:, :-2]; gz[1:-1] = g[2:] - g[:-2]
    P, H, N = [], [], []
    for b in json.load(open(T + k + ".json", encoding="utf8"))["buildings"]:
        q = np.array(b["p"])
        if b["h"] < 15 or len(q) < 4 or np.ptp(q[:, 0]) < 9 or np.ptp(q[:, 1]) < 9: continue
        for a, c in zip(q, np.roll(q, -1, 0)):
            L = float(np.hypot(*(c - a)))
            if L < 4: continue
            w = a + (c - a) * (np.arange(0.5, L, 1.0)[:, None] / L)
            P.append(w); H.append(np.full(len(w), b["h"])); N.append(np.tile([(c - a)[1] / L, -(c - a)[0] / L], (len(w), 1)))
    if not P: return {}
    P, H, N = np.vstack(P), np.concatenate(H), np.vstack(N)
    cell = (np.floor(P[:, 0] / CELL).astype(int) - tx * 4) * 4 + np.floor(P[:, 1] / CELL).astype(int) - tz * 4
    ok = (P[:, 0] >= tx * TILE) & (P[:, 0] < (tx + 1) * TILE) & (P[:, 1] >= tz * TILE) & (P[:, 1] < (tz + 1) * TILE)
    P, H, N, cell = P[ok], H[ok], N[ok], cell[ok]
    n = np.bincount(cell, minlength=16)
    grid = np.zeros((16, len(KS), len(KS)))
    for i, kx in enumerate(KS):
        for j, kz in enumerate(KS):
            x = ((P[:, 0] + kx * H - tx * TILE) * S).astype(int); z = ((P[:, 1] + kz * H - tz * TILE) * S).astype(int)
            m = (x >= 0) & (z >= 0) & (x < g.shape[1]) & (z < g.shape[0])
            v = np.minimum(np.abs(gx[z[m], x[m]] * N[m, 0] + gz[z[m], x[m]] * N[m, 1]), 80)
            c = np.bincount(cell[m], minlength=16)
            grid[:, i, j] = np.bincount(cell[m], weights=v, minlength=16) / np.maximum(c, 1)
    return {(tx * 4 + c // 4, tz * 4 + c % 4): (int(n[c]), grid[c]) for c in range(16) if n[c] >= 40}


if __name__ == "__main__":
    names = sorted(f[:-5] for f in os.listdir(T) if f.endswith(".json"))
    G = {}
    with ProcessPoolExecutor(max(1, (os.cpu_count() or 4) // 2)) as ex:
        for r in ex.map(tile, names): G.update(r)
    res = {}
    for a, b in sorted({(a + i, b + j) for a, b in G for i in (-1, 0, 1) for j in (-1, 0, 1)}):
        tot, pts = 0.0, 0.0
        for i in (-1, 0, 1):
            for j in (-1, 0, 1):
                if (a + i, b + j) not in G: continue
                n, g = G[a + i, b + j]
                w = min(n, 4000) * (1.0 if i == j == 0 else NEAR)
                tot = tot + w * (g - g.mean()) / (g.std() + 1e-6); pts += w
        if pts < MIN_PTS: continue
        i, j = np.unravel_index(np.argmax(tot), tot.shape)
        if KS[i] or KS[j]: res[f"{a}_{b}"] = [float(KS[i]), float(KS[j])]
    json.dump({"cell": CELL, "k": res}, open("public/world/roof_lean.json", "w"), separators=(",", ":"))
    print(len(res), "celdas con correccion")
