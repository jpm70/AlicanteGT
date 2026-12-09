"""Relieve fino (10 m) a partir del EU-DEM de 25 m, con las calzadas aplanadas en sentido transversal.

El DEM de 25 m mezcla la ladera con la calle: una calle llana al pie del castillo salía con un peralte enorme.
1) Se interpola el DEM (suavizado 3x3) con splines Catmull-Rom a una malla de 10 m.
2) Para cada vía (no puente ni túnel) se toma la cota a lo largo del eje, suavizada, y los nodos de la malla que caen en la calzada
   (y una franja de transición de ~10 m) se llevan a esa cota: la calle queda horizontal de lado a lado y la ladera sube a su lado.
Salida: tools/data/dem_fine.npz  (x0, z0, step, H[nz, nx])."""
import json, math, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(__file__))
from world_config import X0, X1, Z0, Z1, LAT0, LNG0, KLAT, KLNG, tiles

D = "tools/data/"
F = 10
ROAD_W = {"motorway": 12, "trunk": 11, "primary": 10, "secondary": 8.5, "tertiary": 7.5, "residential": 6.2,
          "unclassified": 6.2, "living_street": 5.2, "service": 4.2, "primary_link": 6, "secondary_link": 5.5, "tertiary_link": 5}

d = json.load(open(D + "dem.json"))
cxs = list(range(d["x0"], d["x1"] + 1, d["step"])); czs = list(range(d["z0"], d["z1"] + 1, d["step"]))
H = np.array([[(d["h"].get(f"{x},{z}") or 0.0) for x in cxs] for z in czs], dtype=float)
H = np.maximum(H, 0.0)
b = np.pad(H, 1, mode="edge")
HC = sum(b[i:i + H.shape[0], j:j + H.shape[1]] for i in range(3) for j in range(3)) / 9.0
CS = d["step"]; CX0, CZ0 = d["x0"], d["z0"]
HCg = HC
_b2 = np.pad(HC, 1, mode="edge")
HR = sum(_b2[i:i + HC.shape[0], j:j + HC.shape[1]] for i in range(3) for j in range(3)) / 9.0     # versión más suave para la cota de las calles


def cr(t, p0, p1, p2, p3):
    return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3)


def sample(x, z, HC=None):
    """Catmull-Rom bicúbico del DEM grueso en (x, z) (arrays)."""
    HC = HCg if HC is None else HC
    gx = np.clip((np.asarray(x, float) - CX0) / CS, 0, HC.shape[1] - 1.001); gz = np.clip((np.asarray(z, float) - CZ0) / CS, 0, HC.shape[0] - 1.001)
    ix = gx.astype(int); iz = gz.astype(int); fx = gx - ix; fz = gz - iz
    ny, nx = HC.shape
    rows = []
    for dz in (-1, 0, 1, 2):
        jz = np.clip(iz + dz, 0, ny - 1)
        p = [HC[jz, np.clip(ix + dx, 0, nx - 1)] for dx in (-1, 0, 1, 2)]
        rows.append(cr(fx, *p))
    return np.maximum(cr(fz, *rows), 0.0)


xs = np.arange(X0, X1 + 1, F, dtype=float); zs = np.arange(Z0, Z1 + 1, F, dtype=float)
GX, GZ = np.meshgrid(xs, zs)
base = sample(GX, GZ)
print("malla", base.shape, flush=True)

# --- de superficie (MDE con tejados) a terreno ---
# El EU-DEM mide la cota de los TEJADOS: en el centro el terreno sale 10-20 m por encima de la calle (estación a 22 m cuando está a ~6; lomas junto a Loring; muros enormes).
# Se rasteriza la altura de los edificios de OSM a la malla de 10 m, se difumina ~90 m (la resolución efectiva del MDE con su suavizado) y se resta K veces esa altura media.
# Donde no hay edificios (monte, playa, castillo) no cambia nada; nunca baja de 2 m ni crea cotas negativas.
import shapely
from shapely.geometry import Polygon
KBLD = 1.3
BH = np.zeros(base.shape, np.float32); _seen = set()
for _tx, _tz in tiles():
    _f = f"{D}osm_t/{_tx}_{_tz}_building.json"
    if not os.path.exists(_f): continue
    for _e in json.load(open(_f, encoding="utf-8")):
        _g = _e.get("geometry") or []
        if len(_g) < 4 or _e.get("id") in _seen: continue
        _seen.add(_e.get("id")); _t = _e.get("tags", {})
        if _t.get("building") in ("roof", "shed", "garage", "garages", "carport", "kiosk", "greenhouse", "hut", "cabin", "service"): continue
        try: _h = float(str(_t.get("height", "")).replace("m", "")) if _t.get("height") else None
        except Exception: _h = None
        if _h is None:
            _lv = _t.get("building:levels"); _h = float(_lv) * 3.1 + 1.0 if _lv and _lv.replace(".", "").isdigit() else 12.0
        try: _pg = Polygon([((q["lon"] - LNG0) * KLNG, -(q["lat"] - LAT0) * KLAT) for q in _g]).buffer(0)
        except Exception: continue
        if _pg.is_empty or _pg.area < 20: continue
        _a, _b, _c, _d = _pg.bounds
        _i0 = max(int((_a - X0) // F), 0); _i1 = min(int((_c - X0) // F) + 1, BH.shape[1] - 1); _j0 = max(int((_b - Z0) // F), 0); _j1 = min(int((_d - Z0) // F) + 1, BH.shape[0] - 1)
        _gx, _gz = np.meshgrid(xs[_i0:_i1 + 1], zs[_j0:_j1 + 1])
        _m = shapely.contains_xy(_pg, _gx.ravel(), _gz.ravel()).reshape(_gx.shape)
        if not _m.any():
            _m = np.zeros(_gx.shape, bool); _ci = int(round((_pg.centroid.x - X0) / F)) - _i0; _cj = int(round((_pg.centroid.y - Z0) / F)) - _j0
            if 0 <= _cj < _m.shape[0] and 0 <= _ci < _m.shape[1]: _m[_cj, _ci] = True
        _sub = BH[_j0:_j1 + 1, _i0:_i1 + 1]; _sub[_m] = np.maximum(_sub[_m], _h)


def _box(A, k):
    r = k // 2; P = np.pad(A, r, mode="edge"); c = np.cumsum(np.cumsum(np.pad(P, ((1, 0), (1, 0))), 0), 1)
    return (c[k:, k:] - c[:-k, k:] - c[k:, :-k] + c[:-k, :-k]) / (k * k)


BLUR = _box(_box(BH, 9), 9)


def bld_corr(x, z, raw):
    """Cuánto hay que bajar el MDE en (x, z) por los tejados; raw = cota del MDE ahí."""
    gx = np.clip((np.asarray(x, float) - X0) / F, 0, BLUR.shape[1] - 1.001); gz = np.clip((np.asarray(z, float) - Z0) / F, 0, BLUR.shape[0] - 1.001)
    i = gx.astype(int); j = gz.astype(int); fx = gx - i; fz = gz - j
    b = BLUR[j, i] * (1 - fx) * (1 - fz) + BLUR[j, i + 1] * fx * (1 - fz) + BLUR[j + 1, i] * (1 - fx) * fz + BLUR[j + 1, i + 1] * fx * fz
    return np.minimum(np.minimum(KBLD * b, 14.0), np.maximum(raw - 2.0, 0.0))                              # tope de 14 m: en barrios de bloques grandes la resta entera creaba fosos y paredes de terreno


_cb = bld_corr(GX, GZ, base)
print("terreno sin tejados: bajada media", round(float(_cb[_cb > 0.5].mean()), 1), "m en", int((_cb > 0.5).sum()), "nodos; máx", round(float(_cb.max()), 1), flush=True)
base = base - _cb
# Huellas de edificio: el terreno bajo ellas se sustituye por una membrana que enlaza las cotas de las calles que las rodean (relajación de Laplace con las calles como borde),
# y nunca queda por encima: así un edificio grande ya no forma una meseta/montículo sobre la acera.
_inb = _box(BH > 0, 3) > 0.01
_v = np.where(_inb, np.nan, base); _fill = np.nanmean(base[~_inb]) if (~_inb).any() else 0.0
_v = np.where(_inb, _fill, base)
for _it in range(160):
    _p = np.pad(_v, 1, mode="edge")
    _n = (_p[:-2, 1:-1] + _p[2:, 1:-1] + _p[1:-1, :-2] + _p[1:-1, 2:]) / 4.0
    _v = np.where(_inb, _n, base)
_lowered = (base - _v)[_inb]
base = np.where(_inb, np.minimum(base, _v), base)
print("huellas niveladas: media bajada", round(float(_lowered[_lowered > 0.2].mean()), 1) if (_lowered > 0.2).any() else 0, "m en", int((_lowered > 0.2).sum()), "nodos", flush=True)


# --- vías ---
ways = {}
for tx, tz in tiles():
    f = f"{D}osm_t/{tx}_{tz}_highway.json"
    if not os.path.exists(f): continue
    for e in json.load(open(f)):
        if e.get("type") != "way" or e["id"] in ways: continue
        t = e.get("tags", {})
        if t.get("highway") not in ROAD_W: continue
        if t.get("tunnel") not in (None, "no") or t.get("bridge") not in (None, "no"): continue
        if len(e.get("geometry", [])) < 2: continue
        w = float(str(t.get("width", "0")).split()[0]) if str(t.get("width", "")).replace(".", "").isdigit() else 0.0
        if not w: w = max(ROAD_W[t["highway"]], int(t["lanes"]) * 3.2 if str(t.get("lanes", "")).isdigit() else 0)
        ways[e["id"]] = (w, [((p["lon"] - LNG0) * KLNG, -(p["lat"] - LAT0) * KLAT) for p in e["geometry"]])
# --- vía del TRAM en superficie (public/world/tram.json, tools/pbf_tram.py): el terreno bajo los raíles se aplana como el de una calle ---
TRAM = "public/world/tram.json"
if os.path.exists(TRAM):
    for ci, ch in enumerate(json.load(open(TRAM, encoding="utf-8"))["chains"]):
        run, k = [], 0
        for i, f in enumerate(ch["t"]):                          # el tramo i va de p[i] a p[i+1]; solo los de superficie
            if f in (0, 4):                                    # 4: paso de peatones sobre la vía (sigue a ras de suelo)
                if not run: run = [tuple(ch["p"][i])]
                run.append(tuple(ch["p"][i + 1]))
            elif run:
                if len(run) >= 2: ways[f"tram{ci}_{k}"] = (4.6, run); k += 1
                run = []
        if len(run) >= 2: ways[f"tram{ci}_{k}"] = (4.6, run)
print(len(ways), "vías", flush=True)

S = np.zeros_like(base); Wsum = np.zeros_like(base); Wmax = np.zeros_like(base)
nx_, nz_ = base.shape[1], base.shape[0]
def smooth_axis(h, k):
    if len(h) <= 2 or k <= 0: return h
    hp = np.pad(h, k, mode="edge"); ker = np.ones(2 * k + 1) / (2 * k + 1)
    return np.convolve(hp, ker, mode="valid")


VJ_WAYS = {19786042, 86308823, 113569382, 1270624494, 1270624495, 1270624496}
profiles = []                                          # (ancho, px, pz, h) de cada vía
for wid, (w, pts) in ways.items():
    P = np.array(pts); seg = np.hypot(*np.diff(P, axis=0).T); cum = np.concatenate([[0], np.cumsum(seg)]); L = cum[-1]
    if L < 4: continue
    n = max(2, int(L / 4.0) + 1); s = np.linspace(0, L, n)
    px = np.interp(s, cum, P[:, 0]); pz = np.interp(s, cum, P[:, 1])
    _raw = sample(px, pz, HR); h = smooth_axis(_raw - bld_corr(px, pz, _raw), 15)  # suavizado a lo largo del eje (±60 m): quita las ondas del DEM (edificios y arbolado) y deja pendientes suaves
    if wid in VJ_WAYS:                                   # Av. de la Vila Joiosa (cantera): el MDE de 25 m deja rampas del 10-18 %; se suaviza solo donde el eje supera el 7 % (la calle real ronda el 5-7 %)
        for _it in range(40):
            g_ = np.abs(np.gradient(h, 4.0)); bad = g_ > 0.07
            if not bad.any(): break
            m_ = np.convolve(bad.astype(float), np.ones(13), mode="same") > 0
            h = np.where(m_, smooth_axis(h, 5), h)
    profiles.append([w, px, pz, h])

# --- calzadas paralelas y cruces a una misma cota ---
# Dos calzadas de una avenida (o una calle que cruza otra) cada una aplanada a su propia cota en una ladera quedan a alturas distintas
# y la avenida sale con una caída transversal y rampas entre ellas. Se acercan las cotas de los ejes que están a menos de 22 m (solo si difieren < 1,6 m).
_X = np.concatenate([q[1] for q in profiles]); _Z = np.concatenate([q[2] for q in profiles]); _H = np.concatenate([q[3] for q in profiles])
_W = np.concatenate([np.full(len(q[1]), i) for i, q in enumerate(profiles)])
_cells = {}
for idx, (cx_, cz_) in enumerate(zip(np.floor(_X / 24.0).astype(int), np.floor(_Z / 24.0).astype(int))): _cells.setdefault((cx_, cz_), []).append(idx)
_cells = {k: np.array(v) for k, v in _cells.items()}
for _it in range(5):
    Hn = _H.copy()
    for (a_, b_), idx in _cells.items():
        nb = [_cells[(a_ + i_, b_ + j_)] for i_ in (-1, 0, 1) for j_ in (-1, 0, 1) if (a_ + i_, b_ + j_) in _cells]
        nb = np.concatenate(nb)
        d = np.hypot(_X[idx, None] - _X[None, nb], _Z[idx, None] - _Z[None, nb])
        dh = _H[None, nb] - _H[idx, None]
        wgt = (1.0 / (1.0 + (d / 14.0) ** 2)) * (d < 26.0) * (_W[idx, None] != _W[None, nb]) * (np.abs(dh) < 6.0)
        den = wgt.sum(1); num = (wgt * dh).sum(1)
        Hn[idx] = _H[idx] + num / (0.4 + den)
    _H = Hn
    o = 0
    for q in profiles:                                   # tras acercarlas, se vuelve a suavizar cada eje (sin escalones)
        m_ = len(q[1]); q[3] = smooth_axis(_H[o:o + m_], 4); _H[o:o + m_] = q[3]; o += m_
print("calzadas paralelas unificadas:", len(profiles), "ejes", flush=True)

for w, px, pz, h in profiles:
    hw = w / 2 + 12.0                                  # calzada + acera + una celda entera: ningún nodo que influya en la calzada queda a medias (ondulaciones)
    for off_x in range(-3, 4):
        for off_z in range(-3, 4):
            ix = np.round((px - X0) / F).astype(int) + off_x; iz = np.round((pz - Z0) / F).astype(int) + off_z
            ok = (ix >= 0) & (ix < nx_) & (iz >= 0) & (iz < nz_)
            ix, iz, hh, qx, qz = ix[ok], iz[ok], h[ok], px[ok], pz[ok]
            dist = np.hypot(X0 + ix * F - qx, Z0 + iz * F - qz)
            wt = np.clip(1.0 - (dist - hw) / 12.0, 0.0, 1.0); wt = wt * wt * (3 - 2 * wt)
            m = wt > 0
            # la cota de cada nodo la manda sobre todo SU calle: el peso cae con la distancia al eje (si no, una calle paralela a 15 m le mete su cota y la calzada ondula)
            near = wt[m] / (1.0 + (dist[m] / 3.0) ** 4)
            np.add.at(S, (iz[m], ix[m]), near * hh[m]); np.add.at(Wsum, (iz[m], ix[m]), near); np.maximum.at(Wmax, (iz[m], ix[m]), wt[m])
tgt = np.where(Wsum > 0, S / np.maximum(Wsum, 1e-9), base)
out = base * (1 - Wmax) + tgt * Wmax
# alisado final de la cota de las calzadas: promedio 3x3 solo entre nodos de calzada (peso Wmax), así las ondas de ~10-20 m que deja el muestreo se quitan
# sin mezclar la calle con el terreno de alrededor
core = (Wmax > 0.9).astype(float)
for _ in range(3):
    pad_h = np.pad(out * core, 1, mode="edge"); pad_w = np.pad(core, 1, mode="edge")
    K = np.array([[1, 2, 1], [2, 4, 2], [1, 2, 1]], float)
    num = sum(K[i, j] * pad_h[i:i + out.shape[0], j:j + out.shape[1]] for i in range(3) for j in range(3))
    den = sum(K[i, j] * pad_w[i:i + out.shape[0], j:j + out.shape[1]] for i in range(3) for j in range(3))
    out = np.where(core > 0, num / np.maximum(den, 1e-9), out)
# --- plazas y paseos peatonales cerrados (incluida la Explanada): llanos, sin ladera hacia el mar ---
import shapely
from shapely.geometry import Polygon
areas = []
for tx, tz in tiles():
    f = f"{D}osm_t/{tx}_{tz}_highway.json"
    if not os.path.exists(f): continue
    for e in json.load(open(f)):
        t = e.get("tags", {}); g = e.get("geometry", [])
        if e.get("type") == "way" and t.get("highway") in ("pedestrian", "footway") and len(g) >= 4 and g[0] == g[-1]:
            pts = [((q["lon"] - LNG0) * KLNG, -(q["lat"] - LAT0) * KLAT) for q in g]
            try: pg = Polygon(pts).buffer(0)
            except Exception: continue
            if pg.is_valid and pg.area >= 400: areas.append((e["id"], pg, "splanada" in t.get("name", "")))
seen = set(); nplz = 0
for pid, pg, forced in areas:
    if pid in seen: continue
    seen.add(pid)
    # la Explanada es llana y la ciudad de alrededor también: el MDE (que incluye tejados) sube hacia los edificios, así que se aplana
    # una franja ancha tierra adentro (FLAT) y solo después se enlaza (BAND)
    FLAT = 45.0 if forced else 0.0
    BAND = 40.0 if forced else 10.0
    x0, z0, x1, z1 = pg.buffer(FLAT + BAND).bounds
    i0 = max(int((x0 - X0) // F), 0); i1 = min(int((x1 - X0) // F) + 1, nx_ - 1); j0 = max(int((z0 - Z0) // F), 0); j1 = min(int((z1 - Z0) // F) + 1, nz_ - 1)
    gx, gz = np.meshgrid(X0 + np.arange(i0, i1 + 1) * F, Z0 + np.arange(j0, j1 + 1) * F)
    pts_ = shapely.points(gx.ravel(), gz.ravel())
    dist = shapely.distance(pg, pts_).reshape(gx.shape); inside = shapely.contains(pg, pts_).reshape(gx.shape)
    if inside.sum() < 4: continue
    if not forced and (BH[j0:j1 + 1, i0:i1 + 1][inside] > 0).mean() > 0.15: continue                  # pasaje/soportal bajo un edificio: no es plaza, no se aplana (hacía una meseta junto a la acera)
    sub = out[j0:j1 + 1, i0:i1 + 1]
    vals = sub[inside]
    # cota de la plaza: la de las calzadas que la rodean (así enlaza con ellas); si no hay, la mediana interior
    ring = (dist < 9.0) & (~inside) & (Wmax[j0:j1 + 1, i0:i1 + 1] > 0.5)
    rv = sub[ring]
    if len(rv) >= 6:
        if not forced and np.percentile(rv, 90) - np.percentile(rv, 10) > 4.0: continue          # plaza en ladera real: no se aplana
        target = float(np.median(rv))
    else:
        if not forced and np.percentile(vals, 95) - np.percentile(vals, 5) > 6.0: continue
        target = float(np.median(vals)) if not forced else float(np.percentile(vals, 20))
    wt = np.clip(1.0 - np.maximum(dist - FLAT, 0.0) / BAND, 0.0, 1.0); wt = wt * wt * (3 - 2 * wt); wt[inside] = 1.0
    if FLAT > 0: wt[(dist > 0) & (sub <= 1.2)] = 0.0                    # el mar y la orilla baja no se levantan
    if not forced:                                                      # una plaza no inclina la calzada que la bordea: los nodos de calle conservan su cota
        wt = np.where(inside, wt, wt * (1.0 - np.clip(Wmax[j0:j1 + 1, i0:i1 + 1], 0.0, 1.0)))
    out[j0:j1 + 1, i0:i1 + 1] = sub * (1 - wt) + target * wt; nplz += 1
# --- Av. de Villajoyosa bajo la cantera: la plataforma del lado mar (calzada + acera + paseo hasta la barandilla) es llana; el MDE de 25 m la deja caer ---
# Solo se SUBEN nodos (nunca se baja el talud) y solo en el tramo de la tesela 2_-2 (x 2250-2700), para no desajustar las demás teselas.
for _wid in (19786042, 86308823):                              # las dos calzadas (la de la ladera y la del lado mar)
  if _wid in ways:
    _w, _pts = ways[_wid]; _P = np.array(_pts); _seg = np.hypot(*np.diff(_P, axis=0).T); _cum = np.concatenate([[0], np.cumsum(_seg)])
    _s = np.linspace(0, _cum[-1], max(2, int(_cum[-1] / 3.0) + 1)); _ax = np.interp(_s, _cum, _P[:, 0]); _az = np.interp(_s, _cum, _P[:, 1])
    _keep = (_ax > 2040) & (_ax < 2700); _ax, _az = _ax[_keep], _az[_keep]
    _gi = np.clip(np.round((_ax - X0) / F).astype(int), 0, nx_ - 1); _gj = np.clip(np.round((_az - Z0) / F).astype(int), 0, nz_ - 1)
    _hax = out[_gj, _gi]                                        # cota de la calzada (ya llana)
    HWP, BP = 17.0, 10.0
    for _ox in range(-4, 5):
        for _oz in range(-4, 5):
            ii = np.clip(_gi + _ox, 0, nx_ - 1); jj = np.clip(_gj + _oz, 0, nz_ - 1)
            dd = np.hypot(X0 + ii * F - _ax, Z0 + jj * F - _az)
            wt = np.clip(1.0 - (dd - HWP) / BP, 0.0, 1.0); wt = wt * wt * (3 - 2 * wt)
            tgt_ = out[jj, ii] * (1 - wt) + _hax * wt
            for a_, b_, t_, h_ in zip(jj, ii, tgt_, _hax):
                if t_ > out[a_, b_] and out[a_, b_] < h_ + 0.01: out[a_, b_] = t_
print(nplz, "plazas aplanadas", flush=True)
print("nodos aplanados:", int((Wmax > 0.5).sum()), "de", out.size, "; cambio máx", float(np.abs(out - base).max()), "m", flush=True)
np.savez_compressed(D + "dem_fine.npz", x0=X0, z0=Z0, step=F, H=out.astype(np.float32))
print("OK")
