"""Genera el mundo por teselas de 1 km: public/world/tiles/<tx>_<tz>.{glb,json,jpg}, manifest.json y dem.json.

Entradas (tools/data/): osm_t/ (fetch_osm_tiles.py), dem.json (fetch_dem.py), catastro_ciudad.json (fetch_catastro.py),
ortho_t/ (fetch_ortho_tiles.py). Coordenadas locales en metros: x = este, y = arriba, z = sur; origen = Explanada.

Uso:  python tools/build_tiles.py            # todas las teselas
      python tools/build_tiles.py 0,-1 -1,-1 # solo esas
"""
import time
import base64, hashlib, itertools, json, math, os, shutil, sys
from collections import Counter
from multiprocessing import Pool

import zlib
import numpy as np, trimesh, shapely
import shapely
from shapely import STRtree, make_valid
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, box
from shapely.ops import unary_union

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from world_config import *          # LAT0, LNG0, KLAT, KLNG, TILE, X0.., tiles(), tile_box(), ortho_px()
from world_lib import *
from world_decks import build_decks, _Mesh
from world_ramps import tunnel_ramps
from world_boats import place_boats, place_quay_boats, boats_mesh, display_sailboat
from world_furniture import furniture_parts, terrace_parts
from world_forts import SB_PRECINCT, SB_MACHO, SF_AREA, HILLS, in_hill, hill_tree_kind, fort_wall, fort_block, precinct_building, san_fernando, ortho_pines
from world_stadium import RICO_ID, rico_perez_tile
from world_residencial import residencial_sj, RSJ_TILE, RSJ_C, RSJ_BLOCKS
RSJ_BOX = (5600.0, -4600.0, 5850.0, -4330.0)
from world_sanjuan import sanjuan_beach, STEP as SJ_STEP, FIRST as SJ_FIRST
from world_signs import place_signs, signs_mesh             # hexrgb, tri_mesh, box_at, dome_at, tower_at, fountain_at, write_glb, join_parts ...

D = "tools/data/"
OUT = "public/world/tiles"
BAY, FLOOR = 3.2, 3.1
CELL = 10                       # = paso de la malla de relieve (make_dem_fine.py)

ROAD_W = {"motorway": 12, "trunk": 11, "primary": 10, "secondary": 8.5, "tertiary": 7.5, "residential": 6.2,
          "unclassified": 6.2, "living_street": 5.2, "service": 4.2, "primary_link": 6, "secondary_link": 5.5, "tertiary_link": 5}
WALK_W = {"footway": 2.4, "pedestrian": 6.0, "path": 2.0, "cycleway": 2.5, "steps": 2.0, "track": 3.0}
WALL_COLS = [0xf1e9d6, 0xe8d9b8, 0xf6efe0, 0xe3c9a0, 0xf4e4c1, 0xdcb89a, 0xefd7c4, 0xfaf6ec, 0xe9c58a, 0xd9a78a, 0xf0e2a8, 0xc9d3d6]
ROOF_COLS = [0xa85a3c, 0x9c5238, 0x8a8d90, 0xb4684a, 0x7d7f82]
OLD_COLS = [0xf1e9d6, 0xe8d9b8, 0xf6efe0, 0xe3c9a0, 0xf4e4c1, 0xdcb89a, 0xefd7c4, 0xe9c58a, 0xd9a78a, 0xf0e2a8]
MID_COLS = [0xece8dc, 0xe3ded0, 0xd9d3c3, 0xf3efe6, 0xdcd6c6, 0xe8dfc9]
NEW_COLS = [0xf4f4f2, 0xe6e8ea, 0xd7dbdd, 0xefe9de, 0xc9cfd2, 0xf8f6f0]
SC_COLS = [0xfaf8f2, 0xfaf8f2, 0xf3efe4, 0xf7efd9, 0xdbe8f2, 0xf2dcc6, 0xfaf8f2, 0xe9d2a4]

PLAZA = (82.0, -195.0)                    # Plaza del Ayuntamiento
TEATRO_FRONT = ((-322.0, -323.0), (-297.0, -333.0))  # Teatro Principal: fachada del pórtico, a la Plaza de Ruperto Chapí
AYTO_FRONT = ((46.0, -204.0), (115.0, -248.0))  # Ayuntamiento: línea de la fachada de la plaza, de oeste a este (la del contorno está partida en seis aristas)
SANTA_CRUZ = (-110.0, -470.0, 135.0)      # barrio de Santa Cruz (cx, cz, radio)
LM_AYTO, LM_CONCA, LM_SMARIA, LM_MERCAT, LM_AUDIT, LM_SOL = 265207919, 83998999, 22560738, 21410214, 515871894, 53271502
LM_COL = {LM_AYTO: 0xe3cfa6, LM_CONCA: 0xe6dcc3, LM_SMARIA: 0xe0cba0, LM_MERCAT: 0xc49a72, LM_AUDIT: 0xf4f1ea,
          22561001: 0xe0b685, 156992115: 0xe7b8a8, 33197578: 0xf2ecde, 22588102: 0xf3f3f1}
FOUNTAINS = [  # (x, z, radio, escala, estrella, id colisión)
    (-757.0, -312.0, 9.0, 1.6, True, -3),     # Luceros (Plaça dels Estels)
    (-260.0, -21.0, 3.2, 0.9, False, -4),     # Fuente de la Aguadora
]
LM_STATION = 20987191                      # Alacant Terminal (estación de tren)
LM_TEATRO, LM_CARB = 264946784, 9210535760   # Teatro Principal y Casa Carbonell
LM_MARQ, LM_REGATAS = 22749867, 33204932      # MARQ (Museo Arqueológico) y Real Club de Regatas
LM_FAZ, LM_FAZ_TORRE = 33198075, 43375192      # Real Monasterio de la Santa Faz y su torre
LM_COL_NEW = {LM_TEATRO: 0xe6d8b6, LM_CARB: 0xf3efe4, LM_MARQ: 0xe4c898, LM_REGATAS: 0xe8c48a, LM_FAZ: 0xdcc690, LM_FAZ_TORRE: 0xdcc690}
LM_CHURCH = {22736202: 0xe6d9b8, 80695443: 0xe8dcc0, 33198270: 0xe9dcc0, 23904415: 0xe6dcc3, 86300369: 0xfaf8f2, 74336063: 0xe9dcc0}
LM_COL[LM_STATION] = 0xe9d6a8
LM_COL.update(LM_CHURCH)
LM_COL.update(LM_COL_NEW)
LM_DIPUT = 9012096210                     # Palacio de la Diputación Provincial de Alicante
LM_COL[LM_DIPUT] = 0xefe3c8
LM_ECI1, LM_ECI2, LM_SABA = 20929405, 20929398, 274134314      # El Corte Inglés (Glorieta de la Estrella y Av. Maisonnave) y sede del Banco Sabadell
STATION_FRONT = ((-1131.5, -116.0), (-1121.0, -178.5))     # Alacant Terminal: línea de la fachada de la Av. de Salamanca, de sur a norte
LM_SIGNS = []                                                     # rótulos de marca que añaden los monumentos (se vuelcan en extra_signs de la tesela)
EST_C, EST_R = (-1086.4, -6.4), 11.6                              # Glorieta de la Estrella: centro y radio de la isleta (el eje de la calzada tiene 17,9 m)
LM_IES = 9035826860                                   # IES Jorge Juan (final de la Av. del General Marvá)
LM_COL[LM_IES] = 0xdcc49a
BICI_WAYS = {542538729, 542538731, 1575925031}                 # paseo central de la Av. del General Marvá: carril bici rojo a un lado (foto del usuario)
SETAS_WAYS = {459083988, 22563907}                              # tramo peatonal de la calle Castaños: «la calle de las setas» (esculturas gigantes, foto del usuario)
PLANTER_STREETS = ("Avinguda de Maisonnave",)                   # aceras anchas con grandes maceteros de piedra y árbol (foto del usuario), en vez de alcorques
STATUE_C = (-603.0, -28.0)                                     # estatua de la plaza de Calvo Sotelo: isla peatonal frente al Corte Inglés de Maisonnave (fotos del usuario)
ECI_ROUND_REF = (-528.0, 15.0)                                 # hacia dónde mira la esquina redondeada del Corte Inglés de Maisonnave
LM_BIBLIO = 22560736                                  # Biblioteca Pública del Estado «Azorín»
LM_COL[LM_BIBLIO] = 0xe8dfc8
LM_MELIA = 156841485                                       # Hotel Meliá Alicante
LM_COL[LM_MELIA] = 0xe9e1cf
LM_COL[LM_SOL] = 0xb9bec3                                  # Gran Sol: hormigón gris
LM_VISTAMAR = 43017831                                     # Torre Vistamar (Av. de Villajoyosa 16, Albufereta): OSM solo trae un bloque de 14 plantas
LM_COL[LM_VISTAMAR] = 0xe8dfcf
LM_COL[250304318] = 0x8c9094
LM_BRUJAS = 22780079                                       # Casa de las Brujas (Av. del Doctor Gadea 10 / C. San Fernando, 1898): palacete modernista con torre de chapitel
LM_COL[LM_BRUJAS] = 0xecd9c9
BRUJAS_CORNER = (-490.8, 132.4)                            # cruce de Doctor Gadea y San Fernando: la torre está en la esquina que da a él
ISLETA_PIR = [(2991.3, -2211.6), (2990.3, -2216.1), (2994.9, -2217.1), (2995.8, -2212.8)]    # La Isleta (Albufereta): «La Pirámide» de Eusebio Sempere (OSM 1112064182)
ISLETA_FONT = [(2982.4, -2197.5), (2985.0, -2193.7), (2988.6, -2190.3), (2992.0, -2188.6), (2996.6, -2187.7), (3000.0, -2187.8), (3004.2, -2189.7), (3006.8, -2192.6),
               (3008.2, -2195.6), (3009.3, -2199.7), (3009.8, -2202.2), (3010.1, -2204.4), (3005.1, -2206.1), (2998.3, -2206.6), (2992.8, -2205.1), (2986.9, -2201.8)]   # fuente (OSM 1112064183)
ISLETA_DELFIN = (2984.0, -2208.0)
ISLETA_MURO = 12                                           # el muro curvo de granito con «LA ISLETA» sigue el arco norte de la fuente (primeros puntos de ISLETA_FONT)
DRAGON_C = (948.6, -1790.3)                               # Rotonda del Dragón (El Pla, OSM 22796604): serpiente marina de seto en un estanque, entre pilares de piedra (foto del usuario)
LM_BUS = 250304318                                        # Estación de autobuses (Av. de Loring): caja de paneles grises con ventanas pequeñas y el letrero (fotos del usuario)
TALA_ID = 43017825                                         # Torre Alacant (Albufereta, 16 plantas): bloque blanco con terrazas y toldos amarillos (foto del usuario)
REP_ID = 265832868                                         # «Representantes» (C. Alcalde Alfonso de Rojas, junto a la Plaza de Toros): torre blanca de 25 plantas con bandas de terrazas
LM_TOURIST, LM_SAMOA, LM_OLD = 1025678113, 119312919, 156841467            # Oficina de turismo, Samoa (cafe del puerto) y edificio antiguo amarillo frente al kiosco Peret
LM_COL[LM_TOURIST] = 0xcfd2d4; LM_COL[LM_SAMOA] = 0xf1f1ec; LM_COL[LM_OLD] = 0xe3c27a
# edificios con color y estilo de fachada fijados a partir de fotos del usuario: id OSM -> (pared, cubierta, estilo)
BFIX = {690682599: (0xa5503a, 0x9a968e, 3),       # torre de ladrillo junto a la Cepsa La Goteta (Av. de Dénia), con franjas amarillas en cada forjado (BANDS)
        838624636: (0xf3f1ec, 0xcfcfcb, 1),       # tienda blanca de la Cepsa La Goteta
        259651087: (0xd99c62, 0xa89f94, 9), 259651089: (0xdca468, 0xa89f94, 9),      # Residencial San Juan (PAU 5): ladrillo anaranjado con terrazas acristaladas (fotos del usuario)
        574338598: (0xdca468, 0xa89f94, 9), 574367828: (0xd99c62, 0xa89f94, 9)}
BANDS = {690682599: [232, 188, 62, 255]}          # franja de color corrida en cada forjado
REMOVE_B = {264920872, 1110501513, 838624382}                                         # torre de 12 plantas entre las calzadas de la Av. Poeta Carmelo Calvo (el usuario dice que no está ahí); marquesina de la Cepsa La Goteta (la dibuja fuel_station, abierta)
HOSP_GEN = (9036590340, 137955550, 137955551, 137955552)         # Hospital General Universitario de Alicante (Calle Maestro Alonso)
LM_MALL = 21620936                                  # Centro Comercial Gran Vía (Alicante)
GV_C, GV_R = (924.1, -2887.1), 52.9                # Plaza de Castalla (rotonda frente al centro comercial): centro y radio del eje de la calzada
# esculturas de las rotondas de la Gran Vía (fotos y textos de «Alacantí de profit», abril de 2018, y de Alicante Vivo, solo como referencia;
# centros: isletas de OSM y nodos tourism=artwork del extracto de Geofabrik)
# paseo azul del Postiguet (fotos del usuario, solo referencia): baldosa de cubos en relieve azul claro, gris azulado y blanco sobre el eje del Passeig de Gómiz (OSM 22904957), en el tramo de la playa, con barandilla azul hacia la arena
GOMIZ_ID = 22904957
PASEO_BOX = (330.0, -660.0, 775.0, -200.0)        # x0, z0, x1, z1: de la Puerta del Mar al Meliá
PASEO_HW = 4.5
GV_ART = (("barco", -2267.9, 831.9), ("navarone", -598.7, -2331.1), ("paz", 156.5, -2478.8), ("milenio", 930.6, -2552.4),
          ("reloj", 1299.7, -2210.4), ("fuente_denia", 1465.9, -2056.6),
          ("orestes", 780.0, -2539.0))   # «Orestes a caballo»: mediana de la Av. de Juan Sanchís Candela, a ~120 m al oeste de la rotonda de Agatángelo Soler (ubicación dada por el usuario)
TOROS_FRONT = ((-272.5, -1065.5), (-269.0, -1042.0))  # Plaza de Toros: fachada principal (cuerpo saliente que mira a la Plaza de España); fotos del usuario
MERCAT_FRONT = ((-355.1, -518.8), (-342.1, -524.9))  # Mercado Central: cara exterior del cuerpo de la escalinata (Av. Alfonso el Sabio)
ENCIERRO_C = (-297.0, -1020.0)                       # escultura del encierro (jinete con garrocha y toros) en la isleta de la Plaza de España
PAU5 = (5440.0, -4960.0, 6200.0, -4150.0)    # PAU 5 (Av. Maestro José Garberí Serrano): torres residenciales de 2000-2020 y bulevar central arbolado (fotos del usuario)
PAU5_COLS = [0xf4f2ec, 0xefe8da, 0xe6d9bf, 0xdcc49c, 0xf1ede4, 0xe9dfca]   # blanco, crema y beige ladrillo (el n.º 11)
PAU5_GLORIETA = (5503.0, -4846.0)            # isleta de césped de la glorieta al pie de la avenida
def in_pau5(x, z): return PAU5[0] <= x <= PAU5[2] and PAU5[1] <= z <= PAU5[3]
FORMAL_PARKS = {21131240, 21131241, 21131243}         # paseo central de la Av. del Pintor Xavier Soler (parques de OSM): trazado formal con parterres (foto aérea del usuario)
FSOTO_PLAY = (-671.0, -160.0)                        # Federico Soto: parque infantil del paseo central (centro del jardín de OSM; foto del usuario)
CARB_TURRET = (116.0, -156.4)                        # Casa Carbonell: torreón fino con linterna y aguja (esquina hacia la Plaza Puerta del Mar, al fondo)
LM_COL[LM_MALL] = 0xd3c4a6
LM_COL[LM_ECI1] = 0x1b2430; LM_COL[LM_ECI2] = 0xcdbf9f; LM_COL[LM_SABA] = 0x7894b2
LM_COL[138298706] = 0xf4f4f2                # ADDA, Auditori de la Diputació
CASTLE_GUESS = (300.0, -600.0)            # cumbre del Benacantil

# ---------- estado global por proceso ----------
G = {}
_osm_cache = {}


def P(pt):
    return ((pt["lon"] - LNG0) * KLNG, -(pt["lat"] - LAT0) * KLAT)


def road_w(t, k):
    """Ancho de calzada (m): etiqueta width, o el de su clase / sus carriles."""
    w = float(str(t.get("width", "0")).split()[0] or 0) if str(t.get("width", "")).replace(".", "").isdigit() else 0
    return w or max(ROAD_W[k], int(t["lanes"]) * 3.2 if str(t.get("lanes", "")).isdigit() else 0)


def is_tunnel_deck(t, pts, ramps=False):
    """¿Esta vía se construye como túnel de calzada? (no las rampas de garaje ni los túneles de menos de 30 m)"""
    k = t.get("highway")
    if t.get("tunnel") != "yes" or k not in ROAD_W or t.get("area") == "yes" or t.get("bridge") not in (None, "", "no"): return False
    if ramps and k in ("residential", "living_street"): return False              # calles de barrio que pasan bajo un edificio (Sol Naciente): sin rampas por fuera
    if k in ("service", "track") or road_w(t, k) <= 5.0 or t.get("service") in ("parking_aisle", "driveway", "parking"): return False
    return sum(math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]) for i in range(len(pts) - 1)) >= 30


def is_surface_road(t):
    return t.get("highway") in ROAD_W and t.get("area") != "yes" and t.get("tunnel") in (None, "", "no") and t.get("bridge") in (None, "", "no")


def osm(tx, tz, kind):
    k = (tx, tz, kind)
    if k not in _osm_cache:
        if len(_osm_cache) > 10: _osm_cache.clear()
        f = f"{D}osm_t/{tx}_{tz}_{kind}.json"
        _osm_cache[k] = json.load(open(f)) if os.path.exists(f) else []
    return _osm_cache[k]


def gather(tx, tz, kind):
    """Elementos de la tesela y sus 8 vecinas, sin duplicados (los elementos largos aparecen en varias)."""
    out, seen = [], set()
    for dz in (-1, 0, 1):
        for dx in (-1, 0, 1):
            a, b = tx + dx, tz + dz
            if a not in TX_RANGE or b not in TZ_RANGE: continue
            for e in osm(a, b, kind):
                key = (e.get("type"), e.get("id"))
                if key in seen: continue
                seen.add(key); out.append(e)
    return out


def ways(els):
    return [e for e in els if e.get("type") == "way" and len(e.get("geometry", [])) >= 2]


def polys_of(g):
    return [g] if isinstance(g, Polygon) else [x for x in getattr(g, "geoms", []) if isinstance(x, Polygon)]


# ---------- relieve ----------
def load_dem():
    """Relieve fino de 10 m con calzadas aplanadas (tools/make_dem_fine.py)."""
    z = np.load(D + "dem_fine.npz")
    G["DX0"], G["DZ0"], G["DST"] = int(z["x0"]), int(z["z0"]), int(z["step"])
    H = z["H"].astype(float)
    G["DXS"] = [G["DX0"] + i * G["DST"] for i in range(H.shape[1])]; G["DZS"] = [G["DZ0"] + j * G["DST"] for j in range(H.shape[0])]
    G["HG"] = H


def _cr(t, p0, p1, p2, p3):
    return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3)


def hf(x, z):
    """Altura del relieve: Catmull-Rom bicúbico sobre la malla de 10 m (C1: sin quiebros de pendiente en la malla). Igual que heightAt() de geo.ts."""
    HG = G["HG"]; ny, nx = HG.shape
    x = np.asarray(x, dtype=float); z = np.asarray(z, dtype=float)
    gx = np.clip((x - G["DX0"]) / G["DST"], 0, nx - 1.001); gz = np.clip((z - G["DZ0"]) / G["DST"], 0, ny - 1.001)
    ix = gx.astype(int); iz = gz.astype(int); fx = gx - ix; fz = gz - iz
    rows = []
    for dz in (-1, 0, 1, 2):
        jz = np.clip(iz + dz, 0, ny - 1)
        rows.append(_cr(fx, *[HG[jz, np.clip(ix + dx, 0, nx - 1)] for dx in (-1, 0, 1, 2)]))
    return _cr(fz, *rows)


def lerp_col(c0, c1, t):
    t = np.clip(t, 0, 1)[:, None]
    return np.array(c0)[None, :] * (1 - t) + np.array(c1)[None, :] * t


def dist_bands(geom, ref, steps):
    """Trocea geom en franjas según la distancia a ref (los bordes de las franjas son curvas de igual distancia): así los vértices quedan
    repartidos a 0, steps[0], steps[1]… metros y el color interpolado entre ellos sale en degradado continuo."""
    out, prev = [], None
    for d in steps:
        ring = ref.buffer(d, 6) if d > 0 else ref
        piece = geom.intersection(ring) if prev is None else geom.intersection(ring).difference(prev)
        if not piece.is_empty: out.append(piece)
        prev = ring
    rest = geom.difference(prev) if prev is not None else geom
    if not rest.is_empty: out.append(rest)
    return out


SEA_PAL = [(0.0, (120, 214, 204)), (3.0, (86, 200, 200)), (9.0, (48, 170, 190)), (20.0, (30, 132, 176)), (40.0, (22, 104, 158)), (80.0, (16, 80, 136))]   # turquesa en la orilla -> azul profundo


def sea_colors(xs, zs, beach, land):
    """Color del agua por vértice: degradado por la distancia a la playa (en los muelles y rocas, solo un poco más claro junto a la orilla).
    El alfa guarda la distancia a la playa (0-60 m -> 0-255): el cliente dibuja ahí la espuma y el oleaje que rompe."""
    pts = shapely.points(xs, zs)
    db = shapely.distance(pts, beach) if beach is not None and not beach.is_empty else np.full(len(xs), 999.0)
    dl = shapely.distance(pts, land) if land is not None and not land.is_empty else np.full(len(xs), 999.0)
    d = np.minimum(db, 80.0)
    ds = np.array([q[0] for q in SEA_PAL]); cs = np.array([q[1] for q in SEA_PAL], dtype=float)
    col = np.column_stack([np.interp(d, ds, cs[:, k]) for k in range(3)])
    near_l = np.clip(1.0 - dl / 6.0, 0, 1)[:, None] * (db[:, None] > 15)                           # muelle o roca: algo más claro pegado a la orilla
    col = col * (1 - 0.25 * near_l) + np.array([70, 150, 160]) * 0.25 * near_l
    a = np.clip(db / 60.0, 0, 1) * 255
    return np.column_stack([col, a]).astype(np.uint8)


def robust_tri(q):
    """earcut y, si pierde área (huecos que tocan el borde, vértices que se tocan: salían agujeros en la arena), Delaunay restringido."""
    try:
        v, f = trimesh.creation.triangulate_polygon(q, engine="earcut")
        if len(f):
            a_ = v[f[:, 1]] - v[f[:, 0]]; b_ = v[f[:, 2]] - v[f[:, 0]]
            cen = v[f].mean(axis=1)
            if abs(np.abs(a_[:, 0] * b_[:, 1] - a_[:, 1] * b_[:, 0]).sum() / 2 - q.area) <= max(0.05, q.area * 0.003) and shapely.contains_xy(q.buffer(0.01), cen[:, 0], cen[:, 1]).all(): return v, f
    except Exception:
        pass
    try:
        tris = [t for t in shapely.constrained_delaunay_triangles(q).geoms if t.area > 1e-6]
    except Exception:
        return None, None
    if not tris: return None, None
    idx, V, F = {}, [], []
    for t in tris:
        c = list(t.exterior.coords)[:3]
        if (c[1][0] - c[0][0]) * (c[2][1] - c[0][1]) - (c[1][1] - c[0][1]) * (c[2][0] - c[0][0]) < 0: c = [c[0], c[2], c[1]]   # mismo sentido que earcut
        tri = []
        for p_ in c:
            k_ = (round(p_[0], 4), round(p_[1], 4))
            if k_ not in idx: idx[k_] = len(V); V.append(k_)
            tri.append(idx[k_])
        F.append(tri)
    return np.array(V, dtype=float), np.array(F, dtype=np.int64)


def drape(geom, off, color, terrain_tint=False, uvfn=None, colfn=None):
    """Recorta en celdas del DEM (alineadas con las teselas) y levanta cada vértice al terreno: sin grietas."""
    if geom is None or geom.is_empty: return None
    polys = polys_of(geom)
    if not polys: return None
    tree = STRtree(polys)
    bx0, bz0, bx1, bz1 = geom.bounds
    V, F, C, U = [], [], [], []; nv = 0
    for gx in range(int(math.floor(bx0 / CELL)) * CELL, int(math.ceil(bx1 / CELL)) * CELL, CELL):
        for gz in range(int(math.floor(bz0 / CELL)) * CELL, int(math.ceil(bz1 / CELL)) * CELL, CELL):
            cell = box(gx, gz, gx + CELL, gz + CELL)
            for i in tree.query(cell):
                piece = polys[i].intersection(cell)
                for q in polys_of(piece):
                    if q.is_empty or q.area < 0.05: continue
                    v, f = robust_tri(q)
                    if v is None: continue
                    y = hf(v[:, 0], v[:, 1]) + off
                    V.append(np.column_stack([v[:, 0], y, v[:, 1]])); F.append(f[:, ::-1] + nv); nv += len(v)
                    if colfn is not None:
                        C.append(colfn(v[:, 0], v[:, 1]))
                    elif terrain_tint:
                        col = lerp_col(color, hexrgb(0x8f7f5c), (y - 6) / 70.0)
                        C.append(np.column_stack([col, np.full(len(v), 255)]))
                    else:
                        C.append(np.tile(color, (len(v), 1)))
                    if uvfn is not None: U.append(uvfn(v[:, 0], v[:, 1]))
    if not V: return None
    return np.vstack(V), np.vstack(F), np.vstack(C).astype(np.uint8), (np.vstack(U) if U else None)


def coast_skirt(sea, tbox, y_bot=-2.2, step=1.5):
    """Pared vertical a lo largo de la línea de costa, desde la altura del terreno hasta debajo del agua (y = -0,45).
    El suelo acaba en la costa a la cota del relieve (varios metros en las rocas de la Albufereta, el Cabo o el puerto) y el mar es plano:
    sin esta pared quedaba una rendija por la que, desde el helicóptero, se veía el cielo como una franja blanca entre el agua y la tierra."""
    if sea is None or sea.is_empty: return None
    ln = sea.boundary.intersection(tbox)
    V, F, C = [], [], []
    for l in (ln.geoms if hasattr(ln, "geoms") else [ln]):
        if l.geom_type != "LineString" or l.length < 0.5: continue
        c = list(l.coords); pts = []
        for (ax, az), (bx, bz) in zip(c[:-1], c[1:]):
            L = math.hypot(bx - ax, bz - az); n = max(1, int(math.ceil(L / step)))
            pts += [(ax + (bx - ax) * k / n, az + (bz - az) * k / n) for k in range(n)]
        pts.append(c[-1])
        if len(pts) < 2: continue
        P = np.array(pts); ys = hf(P[:, 0], P[:, 1])
        for i in range(len(P) - 1):
            ya, yb = float(ys[i]), float(ys[i + 1])
            if max(ya, yb) < -0.35: continue
            (ax, az), (bx, bz) = P[i], P[i + 1]
            dx, dz = bx - ax, bz - az; L = math.hypot(dx, dz)
            if L < 1e-3: continue
            nx, nz = dz / L, -dx / L                                                       # normal; se orienta hacia el mar
            mx, mz = (ax + bx) / 2, (az + bz) / 2
            if not sea.contains(Point(mx + nx * 0.3, mz + nz * 0.3)): nx, nz = -nx, -nz
            b = len(V)
            V += [(ax, ya, az), (bx, yb, bz), (bx, y_bot, bz), (ax, y_bot, az)]
            fn = np.cross(np.subtract(V[b + 1], V[b]), np.subtract(V[b + 3], V[b]))
            F += [[b, b + 1, b + 2], [b, b + 2, b + 3]] if np.dot(fn, (nx, 0, nz)) >= 0 else [[b, b + 2, b + 1], [b, b + 3, b + 2]]
            C += [[150, 112, 78, 255], [150, 112, 78, 255], [92, 82, 70, 255], [92, 82, 70, 255]]
    if not V: return None
    return np.array(V, dtype=float), np.array(F), np.array(C, dtype=np.uint8)


# ---------- Catastro ----------
def load_catastro():
    G["CAT_POLYS"], G["CAT_META"], G["CAT_B"], G["CAT_TREE"] = [], [], {}, None
    f = D + "catastro_ciudad.json"
    if not os.path.exists(f): return
    cat = json.load(open(f)); G["CAT_B"] = cat["buildings"]
    for p in cat["parts"]:
        for rings in p["polys"]:
            try: g = Polygon(rings[0], rings[1:]).buffer(0)
            except Exception: continue
            if not g.is_empty and g.area > 0.5: G["CAT_POLYS"].append(g); G["CAT_META"].append((p["floors"], p["ref"]))
    G["CAT_TREE"] = STRtree(G["CAT_POLYS"])


def cat_pieces(poly):
    """Trocea la huella OSM en volúmenes con las plantas del Catastro. [(poly, plantas|None, año|None, uso|None)]"""
    none = [(poly, None, None, None)]
    tree = G["CAT_TREE"]
    if tree is None: return none
    polys, meta, CB = G["CAT_POLYS"], G["CAT_META"], G["CAT_B"]
    groups = {}; covered = 0.0; yrs = Counter(); uses = Counter()
    for i in tree.query(poly):
        fl = meta[i][0]
        if not fl: continue
        inter = poly.intersection(polys[i]); ar = inter.area
        if ar < 1.0: continue
        groups.setdefault(fl, []).append(inter); covered += ar
        bi = CB.get(meta[i][1])
        if bi:
            if bi["year"]: yrs[bi["year"]] += ar
            if bi["use"]: uses[bi["use"]] += ar
    if not groups or covered < 0.45 * poly.area: return none
    fl_area = {f: unary_union(g).area for f, g in groups.items()}
    dom = max(fl_area, key=fl_area.get)
    year = yrs.most_common(1)[0][0] if yrs else None; use = uses.most_common(1)[0][0] if uses else None
    sig = [f for f, a in fl_area.items() if a >= 15 and a >= 0.10 * poly.area]
    if len(sig) <= 1 or max(sig) - min(sig) < 2: return [(poly, dom, year, use)]
    pieces = []; used = Polygon()
    for fl in sorted(sig, reverse=True):
        g = unary_union(groups[fl]).buffer(0.4).intersection(poly).difference(used).buffer(0)
        for sub in polys_of(g):
            if sub.area >= 8: pieces.append((sub.simplify(0.2), fl, year, use))
        used = unary_union([used, g])
    for sub in polys_of(poly.difference(used).buffer(0)):
        if sub.area >= 8: pieces.append((sub.simplify(0.2), dom, year, use))
    return pieces or [(poly, dom, year, use)]


def style_for(levels, seed):
    if levels >= 8: return 3
    if levels <= 3: return 2 if seed % 3 else 0
    return 0 if seed % 5 else 1


def style_by_cat(fl, year, use):
    if use and not use.startswith("1_"): return 1
    if not year: return None
    if year < 1940: return 0 if fl >= 4 else 2
    if year < 1985: return 3 if fl >= 5 else 0
    return 1


# ---------- mar (global) ----------
def build_sea():
    ws = {}
    for (tx, tz) in tiles():
        for e in osm(tx, tz, "nat"):
            if e.get("type") == "way" and e.get("tags", {}).get("natural") == "coastline" and len(e.get("geometry", [])) >= 2:
                ws[e["id"]] = e
    key = lambda pt: (round(pt["lat"], 7), round(pt["lon"], 7))
    lst = list(ws.values())
    closed = [e for e in lst if key(e["geometry"][0]) == key(e["geometry"][-1]) and len(e["geometry"]) > 3]
    opened = [e for e in lst if e not in closed]
    by_start = {key(e["geometry"][0]): e for e in opened}
    ends = {key(e["geometry"][-1]) for e in opened}
    chains, used = [], set()
    for e in opened:
        if key(e["geometry"][0]) in ends: continue
        pts, cur = [], e
        while cur and cur["id"] not in used:
            used.add(cur["id"]); pts += [P(p) for p in cur["geometry"]]
            cur = by_start.get(key(cur["geometry"][-1]))
        if len(pts) > 2: chains.append(pts)

    # Recuadro del mapa cortado por la línea de costa (prolongada por los dos extremos) y, de los trozos, los que quedan a la derecha de la costa
    # (en OSM la tierra va a la izquierda). Antes se cerraba cada cadena con dos puntos lejanos: con la bahía cóncava ese polígono se cruzaba
    # consigo mismo y al repararlo se perdía el mar al este de x ≈ 5300 m (Playa de San Juan y Muchavista se dibujaban como suelo).
    from shapely.ops import split
    B = box(X0 - 300, Z0 - 300, X1 + 300, Z1 + 300)
    pieces = [B]
    for c in chains:
        (ax_, az_), (bx_, bz_) = c[0], c[1]; la_ = math.hypot(bx_ - ax_, bz_ - az_) or 1
        (cx_, cz_), (dx_, dz_) = c[-2], c[-1]; lb_ = math.hypot(dx_ - cx_, dz_ - cz_) or 1
        ext = [(ax_ - (bx_ - ax_) / la_ * 30000, az_ - (bz_ - az_) / la_ * 30000)] + c + [(dx_ + (dx_ - cx_) / lb_ * 30000, dz_ + (dz_ - cz_) / lb_ * 30000)]
        line = LineString(ext)
        pieces = [g for pc in pieces for g in split(pc, line).geoms if g.area > 1]
    segs = [(c[i], c[i + 1]) for c in chains for i in range(len(c) - 1)]

    def side(pt):
        best, sg = 1e18, 0
        for (x1_, z1_), (x2_, z2_) in segs:
            dx, dz = x2_ - x1_, z2_ - z1_; l2 = dx * dx + dz * dz or 1
            t = max(0.0, min(1.0, ((pt.x - x1_) * dx + (pt.y - z1_) * dz) / l2))
            d = math.hypot(pt.x - (x1_ + t * dx), pt.y - (z1_ + t * dz))
            if d < best: best, sg = d, dx * (pt.y - z1_) - dz * (pt.x - x1_)
        return sg
    a_side = [pc for pc in pieces if side(pc.representative_point()) > 0]
    b_side = [pc for pc in pieces if side(pc.representative_point()) <= 0]
    sea = unary_union(a_side) if a_side else Polygon()
    if not sea.contains(Point(1500, 500)): sea = unary_union(b_side)      # comprueba el lado con un punto de mar conocido
    from shapely.geometry import LinearRing
    for e in closed:                                              # islas (tierra dentro) y lagos
        pts = [P(p) for p in e["geometry"]]
        rg = Polygon(pts).buffer(0)
        if not LinearRing(pts).is_ccw: sea = sea.difference(rg)   # en x-este/z-sur el sentido se invierte: horario = isla
        else: sea = unary_union([sea, rg])
    return sea.intersection(box(X0 - 300, Z0 - 300, X1 + 300, Z1 + 300))



NON_PALM = ("ficus", "ulmus", "platanus", "pinus", "grevillea", "jacaranda", "olea", "citrus", "cupressus", "tipuana", "quercus", "morus", "celtis", "melia", "brachychiton", "washingtonia_x")


def furniture_positions(x, z, is_signal, road_lines, roads):
    """En OSM los semáforos y algunas farolas están sobre la calzada (a veces entre dos carriles o en un cruce):
    se llevan a la acera caminando en perpendicular a la vía hasta salir del asfalto. Semáforo: uno a cada lado; farola: el lado más cercano.
    Devuelve [(x, z, yaw)]; yaw alinea el eje z local con la vía."""
    best = None
    for r in road_lines:
        pts = r["p"]
        for i in range(len(pts) - 1):
            ax, az = pts[i]; bx, bz = pts[i + 1]; dx, dz = bx - ax, bz - az; l2 = dx * dx + dz * dz
            if l2 < 0.01: continue
            t = max(0.0, min(1.0, ((x - ax) * dx + (z - az) * dz) / l2)); px, pz = ax + t * dx, az + t * dz; d = math.hypot(x - px, z - pz)
            if d < 22 and (best is None or d < best[0]): best = (d, px, pz, dx / math.sqrt(l2), dz / math.sqrt(l2), r["w"])
    if best is None: return [(x, z, 0.0)]
    d, px, pz, fx, fz, w = best
    yaw = math.atan2(fx, fz)
    if roads is None or roads.is_empty or not roads.contains(Point(x, z)): return [(x, z, yaw)]
    nx, nz = -fz, fx
    outs = []
    for sd in (1, -1):
        t = 0.25; found = False
        while t < 40:
            if not roads.contains(Point(x + nx * sd * t, z + nz * sd * t)): found = True; break
            t += 0.5
        if not found: continue
        for ext in (0.9, 1.3, 1.8, 2.5, 3.5):        # primer punto de acera libre: en un cruce el primero puede caer en la calle transversal
            qx, qz = x + nx * sd * (t + ext), z + nz * sd * (t + ext)
            if not roads.contains(Point(qx, qz)): outs.append((t, qx, qz)); break
    if not outs: return []                            # sin sitio en la acera: se descarta antes que dejarlo en el carril
    outs.sort()
    if not is_signal: outs = outs[:1]
    return [(a_, b_, yaw) for (_, a_, b_) in outs]


def _metres(v):
    try: return float(str(v or "").split()[0].replace(",", "."))
    except Exception: return 0.0


# especie de un árbol monumental → código que entiende el cliente (WorldScene.MON_SPECIES)
MON_CODES = (("ficus macrophylla", 0), ("ficus microcarpa", 1), ("ficus nitida", 1), ("ficus", 0), ("ulmus", 2), ("grevillea", 3), ("olea", 4), ("pinus", 5))


def monumental(t):
    """[copa m, altura m, diámetro del tronco m, especie] de un árbol del Catálogo de Árboles Monumentales (los ficus centenarios de Gabriel Miró,
    Canalejas, Benalúa…: en OSM llevan denotation=natural_monument con diameter_crown/height/circumference), o de cualquier árbol con copa ≥ 10 m.
    None si es un árbol normal."""
    cd, h, cf = _metres(t.get("diameter_crown")), _metres(t.get("height")), _metres(t.get("circumference"))
    nat = t.get("denotation") == "natural_monument"
    if not (cd >= 10 or (nat and cd > 0)): return None
    sp = (t.get("species", "") + " " + t.get("genus", "")).lower()
    code = next((c for k, c in MON_CODES if k in sp), 0)
    if not h: h = cd * 0.6
    trunk = cf / math.pi if cf else cd * 0.06
    return [round(min(cd, 40.0), 1), round(min(h, 30.0), 1), round(min(trunk, cd * 0.22, 4.8), 2), code]


def tree_kind(tags, x, z):
    """1 = palmera, 0 = árbol de hoja ancha. En Alicante la mayoría son palmeras (Phoenix, Washingtonia)."""
    sp = (tags.get("species", "") + tags.get("genus", "") + tags.get("species:en", "")).lower()
    if tags.get("leaf_type") == "palm_leaved" or "phoenix" in sp or "washingtonia" in sp or "palm" in sp or "chamaerops" in sp: return 1
    if any(n in sp for n in NON_PALM): return 0
    h = int(hashlib.md5(f"{round(x)}_{round(z)}".encode()).hexdigest()[:4], 16) % 100
    return 1 if h < 62 else 0


UMB_BEACH = [0xefe6d0, 0xb8322f, 0x2d4f8c, 0xe0a526, 0x2f8a6a, 0xefe6d0]
def _seg_dist(px, pz, a, b):
    vx, vz = b[0] - a[0], b[1] - a[1]; L2 = vx * vx + vz * vz
    t = 0.0 if L2 < 1e-9 else max(0.0, min(1.0, ((px - a[0]) * vx + (pz - a[1]) * vz) / L2))
    return math.hypot(px - (a[0] + vx * t), pz - (a[1] + vz * t))


WALL_STREETS = ("Jaume II", "Jaime II")      # calles con muro de piedra seca en el lado de la ladera
BOULEVARDS = ("Rambla de M", "Gran Via", "Gran Vía")      # bulevares con arbolado denso de hoja ancha (ficus), como en la Rambla real
PALM_STREETS = ("Avinguda de l'Estació", "Avinguda Alfons el Savi")      # avenidas con hileras de palmeras en las aceras (fotos del usuario)
DATIL_STREETS = ("Carrer de Sant Vicent",)      # calles con hileras apretadas de datileras altas a ambos lados (calle San Vicente, foto del usuario); el cliente las dibuja altas y esbeltas


def street_trees(road_lines, walk_t, existing, bshapes, bidx, x0, z0, x1, z1):
    """Arbolado de calle cada ~15 m a ambos lados de las vías principales, solo sobre acera y lejos de edificios."""
    out = []; taken = [(a, b) for a, b, *_ in existing]
    shapely.prepare(walk_t)
    cell = {}
    for a, b in taken: cell.setdefault((int(a // 8), int(b // 8)), []).append((a, b))
    def free(x, z):
        for i in range(int(x // 8) - 1, int(x // 8) + 2):
            for j in range(int(z // 8) - 1, int(z // 8) + 2):
                for a, b in cell.get((i, j), []):
                    if (a - x) ** 2 + (b - z) ** 2 < 49: return False
        return True
    def free_d(x, z, d):
        for i in range(int(x // 8) - 1, int(x // 8) + 2):
            for j in range(int(z // 8) - 1, int(z // 8) + 2):
                for a, b in cell.get((i, j), []):
                    if (a - x) ** 2 + (b - z) ** 2 < d * d: return False
        return True
    for r in road_lines:
        boul = any((r.get("nm") or "").startswith(b_) for b_ in BOULEVARDS)
        datil = (r.get("nm") or "") in DATIL_STREETS and r["p"][0][0] < 0          # solo la del centro (en San Juan hay otra «Carrer de Sant Vicent»)
        palm_st = (r.get("nm") or "") in PALM_STREETS or datil
        if r["k"] not in ("primary", "secondary", "tertiary", "residential") and not boul: continue
        if (r.get("nm") or "") in PLANTER_STREETS: continue
        pts = r["p"]; side_off = r["w"] / 2 + 0.95
        dist = 0.0; nxt = 6.0; side = 1
        for i in range(len(pts) - 1):
            ax, az = pts[i]; bx, bz = pts[i + 1]; L = math.hypot(bx - ax, bz - az)
            if L < 0.01: continue
            fx, fz = (bx - ax) / L, (bz - az) / L
            while nxt <= dist + L:
                t = nxt - dist; cx, cz = ax + fx * t, az + fz * t
                for sd in (1, -1):
                    px, pz = cx + (-fz) * side_off * sd, cz + fx * side_off * sd
                    if not (x0 <= px < x1 and z0 <= pz < z1): continue
                    if r["k"] == "residential" and (int(abs(cx * 7 + cz * 13)) % 3): continue
                    if not (free_d(px, pz, 4.5) if datil else free(px, pz)): continue
                    pt = Point(px, pz)
                    if not walk_t.contains(pt): continue
                    if any(bshapes[k].distance(pt) < 2.2 for k in bidx.query(pt.buffer(2.2))): continue
                    out.append([round(px, 2), round(pz, 2), 1, 1] if datil else [round(px, 2), round(pz, 2), 1 if palm_st else (0 if boul else tree_kind({}, px, pz))]); cell.setdefault((int(px // 8), int(pz // 8)), []).append((px, pz))
                nxt += (8.5 if boul else 5.6 if datil else (9.5 if palm_st else 15.0 + (int(abs(cx)) % 5)))
            dist += L
    return out


MARJAL = (5400.0, -3780.0, 520.0)      # Parque de La Marjal (Playa de San Juan): centro y radio (m); vegetación más densa y variada


# monte y otras zonas verdes SIN suelo plano (la foto aérea se queda): (paso m, % de celdas con árbol, % de palmeras entre ellos)
WILD_KINDS = {"wood": (11.0, 62, 4), "forest": (11.0, 62, 4), "scrub": (13.0, 40, 0), "heath": (14.0, 28, 0), "grassland": (18.0, 14, 0), "meadow": (18.0, 14, 0),
              "orchard": (8.0, 82, 0), "vineyard": (14.0, 22, 0), "cemetery": (13.0, 55, 12), "nature_reserve": (15.0, 30, 4), "recreation_ground": (16.0, 22, 10)}
WILD_FLOOR = {"park", "garden", "grass", "village_green"}      # estos sí llevan césped (suelo "Park") y arbolado de parque


def poly_of_el(e, pts):
    """Polígono de un elemento OSM (vía cerrada o anillo exterior de multipolígono con sus huecos)."""
    hs = [[P(q) for q in h] for h in e.get("holes", []) if len(h) >= 4]
    return make_valid(Polygon(pts, hs)).buffer(0)


def wild_vegetation(wild_t, x0, z0, x1, z1):
    """Árboles en monte, matorral, huertas, cementerios… wild_t = {tipo: geometría}. Misma cuadrícula con jitter que park_vegetation."""
    out = []
    for kind, g in wild_t.items():
        if g is None or g.is_empty: continue
        step, dens, palmp = WILD_KINDS[kind]
        for pg in polys_of(g):
            if pg.area < 200: continue
            inner = pg.buffer(-1.0)
            if inner.is_empty: continue
            shapely.prepare(inner)
            minx, minz, maxx, maxz = pg.bounds
            minx, minz, maxx, maxz = max(minx, x0 - step), max(minz, z0 - step), min(maxx, x1 + step), min(maxz, z1 + step)
            gx = minx - (minx % step)
            while gx < maxx:
                gz = minz - (minz % step)
                while gz < maxz:
                    hh = int(hashlib.md5(f"wv{round(gx)}_{round(gz)}".encode()).hexdigest()[:8], 16)
                    px = gx + (((hh % 1000) / 1000.0) - 0.5) * step * 0.95; pz = gz + ((((hh >> 10) % 1000) / 1000.0) - 0.5) * step * 0.95
                    if x0 <= px < x1 and z0 <= pz < z1 and (hh >> 20) % 100 < dens and inner.contains(Point(px, pz)):
                        out.append([round(px, 2), round(pz, 2), 1 if (hh >> 12) % 100 < palmp else 0])
                    gz += step
                gx += step
    return out


def park_vegetation(parks_t, x0, z0, x1, z1):
    """Árboles dentro de parques y jardines (antes solo había césped liso): una cuadrícula con jitter, más densa y con más palmeras en La Marjal.
    Devuelve [[x, z, tipo]] (tipo 1 = palmera, 0 = hoja ancha) de los que caen en la tesela, a >= 1,5 m del borde del parque."""
    out = []
    if parks_t is None or parks_t.is_empty: return out
    for pg in polys_of(parks_t):
        if pg.area < 120: continue
        inner = pg.buffer(-1.5)
        if inner.is_empty: continue
        shapely.prepare(inner)
        c = pg.centroid; marjal = math.hypot(c.x - MARJAL[0], c.y - MARJAL[1]) < MARJAL[2]
        pau = in_pau5(c.x, c.y)                                                    # bulevar del PAU 5: bosquete denso de hoja ancha, casi sin palmeras
        if pau and pg.contains(Point(*PAU5_GLORIETA)):                             # Glorieta de la Constitución Europea: césped despejado con palmeras sueltas por el borde
            ring = inner.buffer(-2.0).exterior if not inner.buffer(-2.0).is_empty and inner.buffer(-2.0).geom_type == "Polygon" else None
            if ring is not None:
                n = max(6, int(ring.length // 18.0))
                for k in range(n):
                    q = ring.interpolate((k + 0.5) * ring.length / n)
                    if x0 <= q.x < x1 and z0 <= q.y < z1: out.append([round(q.x, 2), round(q.y, 2), 1])
            continue
        step = 8.0 if marjal else 7.2 if pau else (10.5 if pg.area > 1500 else 12.5)
        minx, minz, maxx, maxz = pg.bounds
        gx = minx - (minx % step)
        while gx < maxx:
            gz = minz - (minz % step)
            while gz < maxz:
                hh = int(hashlib.md5(f"pv{round(gx)}_{round(gz)}".encode()).hexdigest()[:8], 16)
                px = gx + (((hh % 1000) / 1000.0) - 0.5) * step * 0.95; pz = gz + ((((hh >> 10) % 1000) / 1000.0) - 0.5) * step * 0.95
                if x0 <= px < x1 and z0 <= pz < z1 and (hh >> 20) % 100 < (88 if marjal else 84 if pau else 70) and inner.contains(Point(px, pz)):
                    palm = (hh >> 12) % 100 < (52 if marjal else 5 if pau else 36)
                    out.append([round(px, 2), round(pz, 2), 1 if palm else 0])
                gz += step
            gx += step
    return out


def explanada_palms(mosaic_geoms, x0, z0, x1, z1, total=365):
    """La Explanada de España tiene 365 palmeras (una por día del año) en filas a ambos lados del paseo, junto al mosaico.
    Se reparten a lo largo de los dos bordes largos del paseo, a 2 m hacia dentro. Devuelve [[x, z, 1]] de las que caen en la tesela."""
    if not mosaic_geoms: return [], []
    big = max(polys_of(unary_union(mosaic_geoms)), key=lambda g: g.area)
    rect = big.minimum_rotated_rectangle
    rc = list(rect.exterior.coords)[:4]
    e1 = (rc[1][0] - rc[0][0], rc[1][1] - rc[0][1]); e2 = (rc[2][0] - rc[1][0], rc[2][1] - rc[1][1])
    ax = e1 if math.hypot(*e1) >= math.hypot(*e2) else e2
    Lx = math.hypot(*ax); ux, uz = ax[0] / Lx, ax[1] / Lx
    c = rect.centroid
    inner = big.buffer(-2.0)
    if inner.is_empty: return [], []
    ring = max(polys_of(inner), key=lambda g: g.area).exterior
    ring2 = max(polys_of(big.buffer(-4.2)), key=lambda g: g.area).exterior if not big.buffer(-4.2).is_empty else None
    side = max(Lx - 10.0, 10.0)                                    # sin las cabeceras del paseo
    step = 2.0 * side / total
    out = []; d = 0.0
    while d < ring.length:
        p = ring.interpolate(d); d += step
        if abs((p.x - c.x) * ux + (p.y - c.y) * uz) > Lx / 2 - 5.0: continue
        if x0 <= p.x < x1 and z0 <= p.y < z1: out.append([round(p.x, 2), round(p.y, 2), 1])
    lamps_out = []                                                  # farolas de globo entre las palmeras, cada ~14 m a cada lado
    if ring2 is not None:
        d = 7.0
        while d < ring2.length:
            p = ring2.interpolate(d); d += 14.0
            if abs((p.x - c.x) * ux + (p.y - c.y) * uz) > Lx / 2 - 8.0: continue
            if x0 <= p.x < x1 and z0 <= p.y < z1: lamps_out.append([round(p.x, 2), round(p.y, 2), 0, round(math.atan2(ux, uz), 3)])
    return out, lamps_out


def peret_kiosk(x, z, y, ang):
    """Kiosco Peret (Explanada, junto a la Av. Conde de Vallellano): caseta verde oscuro con ventanales, marquesina verde, cartel crema y tejadillo, con dos mástiles de acero (referencia: foto del usuario)."""
    G_ = hexrgb(0x1f4a35); GD = hexrgb(0x14301f); GL = hexrgb(0x2b5e44); glass = hexrgb(0x22343a); cream = hexrgb(0xe9e3c9); steel = hexrgb(0x9aa0a4)
    ux_, uz_ = math.cos(ang), -math.sin(ang); vx_, vz_ = math.sin(ang), math.cos(ang)
    parts = [box_at(x, z, y, y + 0.25, 6.4, 3.8, ang, GD),
             box_at(x, z, y + 0.25, y + 2.7, 6.0, 3.4, ang, G_),
             box_at(x, z, y + 2.7, y + 3.0, 6.8, 4.2, ang, GL),
             box_at(x, z, y + 3.0, y + 3.5, 5.2, 2.8, ang, G_),
             box_at(x, z, y + 3.5, y + 3.7, 5.6, 3.2, ang, GD)]
    for sg in (-1, 1):
        parts.append(box_at(x + vx_ * sg * 1.72, z + vz_ * sg * 1.72, y + 0.8, y + 2.3, 5.0, 0.06, ang, glass))                     # ventanales largos
        parts.append(box_at(x + ux_ * sg * 3.02, z + uz_ * sg * 3.02, y + 0.9, y + 2.3, 0.06, 2.6, ang, glass))                     # ventanales de los extremos
        parts.append(box_at(x + vx_ * sg * 1.43, z + vz_ * sg * 1.43, y + 3.05, y + 3.45, 3.0, 0.05, ang, cream))                   # cartel
    for sg in (-1, 1):
        px, pz = x + ux_ * sg * 4.6 + vx_ * 1.2, z + uz_ * sg * 4.6 + vz_ * 1.2
        parts.append(cyl_at(px, pz, y - 0.1, y + 5.6, 0.12, steel, 8))                                                               # mástiles de las velas
    return parts


def newsstand_kiosk(x, z, y, ang):
    """Quiosco de prensa de acera (referencia: foto del usuario en la Av. Pintor Baeza): caseta verde oscuro con vitrinas acristaladas, marquesina marrón con rótulo REVISTAS/PRENSA y tejado verde a un agua.
    El frente (vitrinas) mira hacia +v = (sin ang, cos ang)."""
    G_ = hexrgb(0x2c4a3a); GD = hexrgb(0x1d3328); glass = hexrgb(0x8fb0b0); tan = hexrgb(0xa87d46); roof = hexrgb(0x3b5a47); paper = hexrgb(0xe6e0cf)
    ux_, uz_ = math.cos(ang), -math.sin(ang); vx_, vz_ = math.sin(ang), math.cos(ang)
    parts = [box_at(x, z, y, y + 0.2, 3.6, 2.4, ang, GD),                                                                            # zócalo
             box_at(x, z, y + 0.2, y + 2.4, 3.3, 2.1, ang, G_),                                                                       # cuerpo
             box_at(x + vx_ * 0.1, z + vz_ * 0.1, y + 2.4, y + 2.7, 4.0, 3.0, ang, roof)]                                             # tejado
    for k in (-1.2, -0.4, 0.4, 1.2):
        parts.append(box_at(x + ux_ * k + vx_ * 1.07, z + uz_ * k + vz_ * 1.07, y + 0.7, y + 2.1, 0.7, 0.05, ang, glass))             # vitrinas
        parts.append(box_at(x + ux_ * k + vx_ * 1.1, z + uz_ * k + vz_ * 1.1, y + 1.1, y + 1.5, 0.45, 0.04, ang, paper))              # revistas
    parts.append(box_at(x + vx_ * 1.35, z + vz_ * 1.35, y + 2.0, y + 2.4, 3.6, 0.8, ang, tan))                                        # marquesina marrón
    parts.append(box_at(x + vx_ * 1.74, z + vz_ * 1.74, y + 2.05, y + 2.35, 3.0, 0.04, ang, hexrgb(0xd9b878)))                      # rótulo REVISTAS / PRENSA (aprox.)
    return parts


def explanada_kiosks(mosaic_geoms, x0, z0, x1, z1):
    """Dos quioscos de música con tejado de pagoda a un lado del paseo (a ~30 % y ~70 % del largo). Devuelve [(x, z)] de los que caen en la tesela."""
    if not mosaic_geoms: return []
    big = max(polys_of(unary_union(mosaic_geoms)), key=lambda g: g.area)
    rect = big.minimum_rotated_rectangle; rc = list(rect.exterior.coords)[:4]
    e1 = (rc[1][0] - rc[0][0], rc[1][1] - rc[0][1]); e2 = (rc[2][0] - rc[1][0], rc[2][1] - rc[1][1])
    ax = e1 if math.hypot(*e1) >= math.hypot(*e2) else e2; Lx = math.hypot(*ax); ux, uz = ax[0] / Lx, ax[1] / Lx
    W = (math.hypot(*e2) if ax is e1 else math.hypot(*e1)); vx, vz = -uz, ux; c = rect.centroid
    out = []
    for t in (-0.2, 0.2):
        for off in (W / 2 - 6.0,):
            px, pz = c.x + ux * Lx * t + vx * off, c.y + uz * Lx * t + vz * off
            if not big.buffer(-2.5).contains(Point(px, pz)):
                px, pz = c.x + ux * Lx * t - vx * off, c.y + uz * Lx * t - vz * off
            if big.buffer(-2.5).contains(Point(px, pz)) and x0 <= px < x1 and z0 <= pz < z1: out.append((px, pz, -math.atan2(uz, ux)))
    return out


LM_PIRAMIDE = 266286896      # Edificio La Pirámide (Av. de Dénia): torre escalonada en forma de pirámide
PARK_DEFAULT = ("tertiary", "residential", "unclassified", "living_street")
PARK_YES = {"parallel", "diagonal", "perpendicular", "lane", "street_side", "marked", "on_street", "yes", "half_on_kerb", "on_kerb", "painted_area_only"}
PARK_NO = {"no", "separate", "no_parking", "no_stopping", "no_standing", "loading", "disabled", "none"}


def _num(v):
    try: return float(str(v).split()[0])
    except Exception: return None


def park_policy(t, k):
    """Aparcamiento permitido a cada lado de la vía según OSM: {'r': True|False|None, 'l': ..., 'd': por defecto}.
    True/False = lo dice una etiqueta (parking:lane:*, parking:*, parking:condition:*); None = sin dato -> decide 'd'.
    Sin etiquetas solo se aparca en calles residenciales/terciarias de 1-2 carriles, sin carril bus ni velocidad >= 50."""
    out = {}
    for side, ks in (("r", ("right", "both")), ("l", ("left", "both"))):
        val = None
        for sd in ks:
            for key in (f"parking:lane:{sd}", f"parking:{sd}", f"parking:condition:{sd}", f"parking:condition:{sd}:default"):
                v = t.get(key)
                if not v: continue
                if v in PARK_NO or v.startswith("no_"): val = False
                elif v in PARK_YES or v in ("free", "disc", "ticket", "customers", "residents"): val = True if val is not False else val
            if val is not None: break
        out[side] = val
    ln = _num(t.get("lanes")); ms = _num(t.get("maxspeed"))
    ok = k in PARK_DEFAULT and (ln is None or ln <= 2) and (ms is None or ms < 50) and not any(t.get(x) for x in ("psv", "bus", "busway", "lanes:bus", "bus_bay"))
    out["d"] = ok
    return out




def parked_cars(road_lines, roads_t, bshapes, bidx, x0, z0, x1, z1):
    """Coches aparcados en línea junto al bordillo (derecha del sentido de la vía; ambos lados en calles anchas).
    Solo sobre calzada, fuera de cruces (9 m de los extremos) y sin tocar edificios. Devuelve ([[x, z, yaw, color, tipo]], [obstáculos])."""
    out, obst = [], []
    shapely.prepare(roads_t)
    cell = {}
    def free(x, z):
        for i in range(int(x // 6) - 1, int(x // 6) + 2):
            for j in range(int(z // 6) - 1, int(z // 6) + 2):
                for a, b in cell.get((i, j), []):
                    if (a - x) ** 2 + (b - z) ** 2 < 9.0: return False
        return True
    for r in road_lines:
        if r["w"] < 6.0: continue
        pol = r.get("pk") or {"r": None, "l": None, "d": False}
        pts = r["p"]; w = r["w"]
        L = sum(math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]) for i in range(len(pts) - 1))
        if L < 26: continue
        rnd = np.random.RandomState(int(r["id"]) % 2147483647)
        for sd in (1, -1):
            v = pol["r" if sd == 1 else "l"]
            if v is False: continue
            if v is None and not (pol["d"] and (sd == 1 or w >= 8)): continue
            s_ = 9.5 + rnd.rand() * 3; acc = 0.0; i = 0
            while s_ < L - 9.5 and i < len(pts) - 1:
                ax, az = pts[i]; bx, bz = pts[i + 1]; sl = math.hypot(bx - ax, bz - az)
                if sl < 0.01: i += 1; continue
                if s_ > acc + sl: acc += sl; i += 1; continue
                t = (s_ - acc) / sl; fx, fz = (bx - ax) / sl, (bz - az) / sl
                step = 5.7 + rnd.rand() * 2.4
                if rnd.rand() < 0.6:
                    off = (w / 2 - 0.95) * sd
                    cx, cz = ax + (bx - ax) * t + (-fz) * off + rnd.uniform(-0.12, 0.12), az + (bz - az) * t + fx * off
                    kind = 0 if rnd.rand() < 0.78 else (1 if rnd.rand() < 0.5 else 2)
                    hl = 2.1 * (1.18 if kind == 1 else 0.92 if kind == 2 else 1.0)
                    if x0 <= cx < x1 and z0 <= cz < z1 and free(cx, cz):
                        ok = roads_t.contains(Point(cx, cz)) and roads_t.contains(Point(cx + fx * hl, cz + fz * hl)) and roads_t.contains(Point(cx - fx * hl, cz - fz * hl))
                        if ok:
                            rect = Polygon([(cx + fx * hl - fz * 0.95, cz + fz * hl + fx * 0.95), (cx + fx * hl + fz * 0.95, cz + fz * hl - fx * 0.95),
                                            (cx - fx * hl + fz * 0.95, cz - fz * hl - fx * 0.95), (cx - fx * hl - fz * 0.95, cz - fz * hl + fx * 0.95)])
                            if not any(bshapes[k].intersects(rect) for k in bidx.query(rect)):
                                yaw = math.atan2(fx * sd, fz * sd)        # mira en el sentido de circulación de su lado
                                out.append([round(cx, 2), round(cz, 2), round(yaw, 3), int(rnd.randint(0, 12)), kind])
                                cell.setdefault((int(cx // 6), int(cz // 6)), []).append((cx, cz))
                                obst.append({"id": 0, "h": 1.5, "p": [[round(a_, 2), round(b_, 2)] for a_, b_ in list(rect.exterior.coords)]})
                s_ += step
    return out, obst


def street_lamps(road_lines, walk_t, trees, bshapes, bidx, existing, x0, z0, x1, z1):
    """Farolas de calle (OSM casi no las tiene mapeadas): cada ~30 m sobre la acera, alternando lados en calles estrechas y a ambos lados en las anchas.
    Lejos de fachadas, árboles y otras farolas. Devuelve [[x, z, 0, yaw]]."""
    out = []
    taken = [(a, b) for a, b, *_ in existing] + [(a, b) for a, b, *_ in trees]
    cell = {}
    for a, b in taken: cell.setdefault((int(a // 10), int(b // 10)), []).append((a, b))
    def free(x, z, d2):
        for i in range(int(x // 10) - 1, int(x // 10) + 2):
            for j in range(int(z // 10) - 1, int(z // 10) + 2):
                for a, b in cell.get((i, j), []):
                    if (a - x) ** 2 + (b - z) ** 2 < d2: return False
        return True
    for r in road_lines:
        if r["k"] not in ("primary", "secondary", "tertiary", "residential", "unclassified", "living_street", "trunk"): continue
        pts = r["p"]; side_off = r["w"] / 2 + 0.7
        both = r["w"] >= 9
        dist = 0.0; nxt = 8.0 + (int(abs(pts[0][0] * 3 + pts[0][1])) % 9); k = 0
        for i in range(len(pts) - 1):
            ax, az = pts[i]; bx, bz = pts[i + 1]; L = math.hypot(bx - ax, bz - az)
            if L < 0.01: continue
            fx, fz = (bx - ax) / L, (bz - az) / L
            while nxt <= dist + L:
                t = nxt - dist; cx, cz = ax + fx * t, az + fz * t
                sides = (1, -1) if both else ((1,) if k % 2 == 0 else (-1,))
                for sd in sides:
                    px, pz = cx + (-fz) * side_off * sd, cz + fx * side_off * sd
                    if not (x0 <= px < x1 and z0 <= pz < z1): continue
                    if not free(px, pz, 36): continue
                    pt = Point(px, pz)
                    if not walk_t.contains(pt): continue
                    if any(bshapes[j].distance(pt) < 1.4 for j in bidx.query(pt.buffer(1.4))): continue
                    out.append([round(px, 2), round(pz, 2), 0, round(math.atan2(fx, fz), 3)]); cell.setdefault((int(px // 10), int(pz // 10)), []).append((px, pz))
                k += 1; nxt += 30.0
            dist += L
    return out


def road_marks(road_lines, signals, x0, z0, x1, z1, cw_out=None, crossings=()):
    """Líneas de carril (discontinuas), bordes continuos y pasos de cebra (en los semáforos y en los pasos marcados de OSM, tools/pbf_crossings.py). Devuelve (V, F, C) o None."""
    V, F = [], []
    import bisect
    def off_at(r, sdist):
        o_ = r.get("o")
        if o_ is None: return 0.0
        cum = r["cum"]; j = min(max(bisect.bisect_right(cum, sdist) - 1, 0), len(cum) - 2)
        seg = (cum[j + 1] - cum[j]) or 1e-9; t_ = (sdist - cum[j]) / seg
        return o_[j] + (o_[j + 1] - o_[j]) * t_
    def quad(p0, p1, p2, p3, offs=(0.0, 0.0, 0.0, 0.0)):
        pts = [np.array([p[0], float(hf(p[0], p[1])) + 0.05 + offs[i_], p[1]]) for i_, p in enumerate((p0, p1, p2, p3))]
        n = np.cross(pts[1] - pts[0], pts[3] - pts[0])
        if n[1] < 0: pts = [pts[0], pts[3], pts[2], pts[1]]
        b = len(V) * 1; base = sum(1 for _ in V)
        for q in pts: V.append(q)
        F.extend([[base, base + 1, base + 2], [base, base + 2, base + 3]])
    def strip(ax, az, bx, bz, off, hw, o0=0.0, o1=0.0):
        L = math.hypot(bx - ax, bz - az)
        if L < 0.05: return
        fx, fz = (bx - ax) / L, (bz - az) / L; nx, nz = -fz, fx
        quad((ax + nx * (off - hw), az + nz * (off - hw)), (ax + nx * (off + hw), az + nz * (off + hw)),
             (bx + nx * (off + hw), bz + nz * (off + hw)), (bx + nx * (off - hw), bz + nz * (off - hw)), (o0, o0, o1, o1))
    for r in road_lines:
        k, w, pts = r["k"], r["w"], r["p"]
        if k not in ("primary", "secondary", "tertiary", "residential", "unclassified") or w < 5.5: continue
        total = sum(math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]) for i in range(len(pts) - 1))
        if total < 24: continue
        dist = 0.0
        for i in range(len(pts) - 1):
            ax, az = pts[i]; bx, bz = pts[i + 1]; L = math.hypot(bx - ax, bz - az)
            if L < 0.3: dist += L; continue
            fx, fz = (bx - ax) / L, (bz - az) / L
            step = 1.25; t = 0.0
            while t < L - 1e-6:
                t2 = min(L, t + step); sa, sb = dist + t, dist + t2
                mxp, mzp = ax + fx * (t + t2) / 2, az + fz * (t + t2) / 2
                if x0 <= mxp < x1 and z0 <= mzp < z1 and sa > 9 and sb < total - 9:
                    p0 = (ax + fx * t, az + fz * t); p1 = (ax + fx * t2, az + fz * t2)
                    oa, ob = off_at(r, sa), off_at(r, sb)
                    if not r["ow"] and (sa % 7.5) < 2.5: strip(p0[0], p0[1], p1[0], p1[1], 0.0, 0.07, oa, ob)          # eje discontinuo
                    if not r["ow"] and w >= 11.0 and (sa % 7.5) < 2.5:                                                  # cuatro carriles: lineas discontinuas entre carriles de un mismo sentido
                        for sd in (1, -1): strip(p0[0], p0[1], p1[0], p1[1], sd * w / 4, 0.07, oa, ob)
                    if r["ow"] and r["ln"] >= 2 and (sa % 7.5) < 2.5: strip(p0[0], p0[1], p1[0], p1[1], 0.0, 0.07, oa, ob)
                    if k in ("primary", "secondary", "tertiary"):                                                # bordes continuos
                        for sd in (1, -1): strip(p0[0], p0[1], p1[0], p1[1], sd * (w / 2 - 0.35), 0.06, oa, ob)
                t = t2
            dist += L
    # pasos de cebra en semáforos
    sig_c = []
    for (sx, sz) in signals:
        if not (x0 <= sx < x1 and z0 <= sz < z1): continue
        best = None
        for r in road_lines:
            if r["k"] not in ("primary", "secondary", "tertiary", "residential"): continue
            pts = r["p"]
            for i in range(len(pts) - 1):
                ax, az = pts[i]; bx, bz = pts[i + 1]; dx, dz = bx - ax, bz - az; l2 = dx * dx + dz * dz
                if l2 < 0.01: continue
                t = max(0, min(1, ((sx - ax) * dx + (sz - az) * dz) / l2)); px, pz = ax + t * dx, az + t * dz; d = math.hypot(sx - px, sz - pz)
                if d < 14 and (best is None or d < best[0]): best = (d, px, pz, dx / math.sqrt(l2), dz / math.sqrt(l2), r["w"], bool(r["ow"]), (-1.0 if r["rv"] else 1.0))
        if best is None: continue
        _, px, pz, fx, fz, w, r_ow_, r_dir_ = best; nx, nz = -fz, fx
        sig_c.append((px, pz))
        if cw_out is not None: cw_out.append([round(px, 1), round(pz, 1), round(fx, 3), round(fz, 3), round(w, 1)])
        for dirn_, (lat0, lat1) in ((1.0, (0.25, w / 2 - 0.4)), (-1.0, (-(w / 2 - 0.4), -0.25))):                                 # lineas de detencion antes del paso, en el carril de cada sentido
            if r_ow_ and dirn_ != r_dir_: continue
            if w < 5.5: continue
            sx0 = px - fx * dirn_ * 2.7; sz0 = pz - fz * dirn_ * 2.7
            quad((sx0 + nx * lat0 - fx * 0.22, sz0 + nz * lat0 - fz * 0.22), (sx0 + nx * lat1 - fx * 0.22, sz0 + nz * lat1 - fz * 0.22), (sx0 + nx * lat1 + fx * 0.22, sz0 + nz * lat1 + fz * 0.22), (sx0 + nx * lat0 + fx * 0.22, sz0 + nz * lat0 + fz * 0.22))
        n = int((w - 1.0) / 0.95)
        for j in range(n):
            lat = -((n - 1) * 0.95) / 2 + j * 0.95
            cx, cz = px + nx * lat, pz + nz * lat
            quad((cx - fx * 1.6 - nx * 0.25, cz - fz * 1.6 - nz * 0.25), (cx - fx * 1.6 + nx * 0.25, cz - fz * 1.6 + nz * 0.25),
                 (cx + fx * 1.6 + nx * 0.25, cz + fz * 1.6 + nz * 0.25), (cx + fx * 1.6 - nx * 0.25, cz + fz * 1.6 - nz * 0.25))
    # pasos de cebra marcados en OSM (highway=crossing): el nodo está sobre la calzada. Sin línea de detención (no hay semáforo) y sin duplicar los de los semáforos.
    for c_ in crossings:
        sx, sz = c_["x"], c_["z"]
        if c_["k"] == "rail" or not (x0 <= sx < x1 and z0 <= sz < z1): continue
        if any(math.hypot(sx - qx, sz - qz) < 9.0 for qx, qz in sig_c): continue
        best = None
        for r in road_lines:
            if r["k"] not in ("primary", "secondary", "tertiary", "residential", "unclassified", "living_street") or r["w"] < 4.5: continue
            if r.get("o") is not None and max(abs(v_) for v_ in r["o"]) > 0.3: continue              # puentes y túneles: la marca iría a la cota del terreno
            pts = r["p"]
            for i in range(len(pts) - 1):
                ax, az = pts[i]; bx, bz = pts[i + 1]; dx, dz = bx - ax, bz - az; l2 = dx * dx + dz * dz
                if l2 < 0.01: continue
                t = max(0, min(1, ((sx - ax) * dx + (sz - az) * dz) / l2)); px, pz = ax + t * dx, az + t * dz; d = math.hypot(sx - px, sz - pz)
                if d < 3.0 and (best is None or d < best[0]): best = (d, px, pz, dx / math.sqrt(l2), dz / math.sqrt(l2), r["w"])
        if best is None: continue
        _, px, pz, fx, fz, w = best; nx, nz = -fz, fx
        sig_c.append((px, pz))
        n = int((w - 1.0) / 0.95)
        for j in range(n):
            lat = -((n - 1) * 0.95) / 2 + j * 0.95
            cx, cz = px + nx * lat, pz + nz * lat
            quad((cx - fx * 1.6 - nx * 0.25, cz - fz * 1.6 - nz * 0.25), (cx - fx * 1.6 + nx * 0.25, cz - fz * 1.6 + nz * 0.25),
                 (cx + fx * 1.6 + nx * 0.25, cz + fz * 1.6 + nz * 0.25), (cx + fx * 1.6 - nx * 0.25, cz + fz * 1.6 - nz * 0.25))
    if not V: return None
    Va = np.array(V); C = np.tile([240, 240, 234, 255], (len(Va), 1)).astype(np.uint8)
    return Va, np.array(F), C


def curbs(walk_t, roads_t, x0, z0, x1, z1):
    """Bordillo: pared vertical en el borde de las aceras que dan a la calzada."""
    if walk_t.is_empty or roads_t.is_empty: return None
    near_road = roads_t.buffer(0.45); shapely.prepare(near_road)
    V, F = [], []
    for poly in polys_of(walk_t):
        for ring in [poly.exterior] + list(poly.interiors):
            c = list(ring.coords)
            for (ax, az), (bx, bz) in zip(c[:-1], c[1:]):
                L = math.hypot(bx - ax, bz - az)
                if L < 0.3: continue
                n = max(1, int(L / 4.0)); fx, fz = (bx - ax) / L, (bz - az) / L
                for i in range(n):
                    p0 = (ax + (bx - ax) * i / n, az + (bz - az) * i / n); p1 = (ax + (bx - ax) * (i + 1) / n, az + (bz - az) * (i + 1) / n)
                    mx, mz = (p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2
                    if not (x0 <= mx < x1 and z0 <= mz < z1): continue
                    # normal hacia la calzada (lado donde hay asfalto)
                    nx, nz = fz, -fx
                    if not shapely.contains_xy(near_road, mx + nx * 0.5, mz + nz * 0.5):
                        nx, nz = -nx, -nz
                        if not shapely.contains_xy(near_road, mx + nx * 0.5, mz + nz * 0.5): continue
                    ys = [float(hf(p0[0], p0[1])), float(hf(p1[0], p1[1]))]
                    q = [np.array([p0[0], ys[0] + 0.03, p0[1]]), np.array([p1[0], ys[1] + 0.03, p1[1]]),
                         np.array([p1[0], ys[1] + 0.12, p1[1]]), np.array([p0[0], ys[0] + 0.12, p0[1]])]
                    nrm = np.cross(q[1] - q[0], q[3] - q[0])
                    if nrm[0] * nx + nrm[2] * nz < 0: q = [q[0], q[3], q[2], q[1]]
                    b = len(V)
                    V.extend(q); F.extend([[b, b + 1, b + 2], [b, b + 2, b + 3]])
    if not V: return None
    Va = np.array(V); C = np.tile([196, 192, 182, 255], (len(Va), 1)).astype(np.uint8)
    return Va, np.array(F), C

# ---------- construcción de una tesela ----------
def build_tile(args):
    tx, tz = args
    x0, z0, x1, z1 = tile_box(tx, tz)
    tbox = box(x0, z0, x1, z1); mbox = tbox.buffer(70)
    mx0, mz0, mx1, mz1 = mbox.bounds

    def near(pts):
        xs = [p[0] for p in pts]; zs = [p[1] for p in pts]
        return not (max(xs) < mx0 or min(xs) > mx1 or max(zs) < mz0 or min(zs) > mz1)

    # --- calzadas, aceras, plazas y mosaico ---
    hw = ways(gather(tx, tz, "highway"))
    road_geoms, walk_geoms, road_lines, plaza_geoms, mosaic_geoms = [], [], [], [], []
    deck_ways = []
    streets = []
    bici_lines, setas_lines, wide_walk = [], [], []
    # rampas de los pasos inferiores: el túnel se alarga por sus vías de acceso y estas pierden ese tramo de calle (ver world_ramps.py)
    ramp_ext, ramp_trim = tunnel_ramps([(e["id"], e["tags"], [P(p) for p in e["geometry"]]) for e in hw if e["tags"].get("highway") in ROAD_W],
                                        lambda t_, p_: is_tunnel_deck(t_, p_, True), is_surface_road)
    for e in hw:
        t = e["tags"]; k = t.get("highway"); pts = [P(p) for p in e["geometry"]]
        if not near(pts): continue
        _orig_pts = pts
        if e["id"] in BICI_WAYS: bici_lines.append(pts)
        if e["id"] in SETAS_WAYS: setas_lines.append(pts)
        if e["id"] in ramp_trim:
            if ramp_trim[e["id"]] is None: continue                     # toda la vía es rampa del túnel: ni calle de superficie ni nombre
            pts = ramp_trim[e["id"]]
        _slopes = None
        if e["id"] in ramp_ext: pts, _slopes = ramp_ext[e["id"]]
        _nm = t.get("name:es") or t.get("name")
        if _nm and t.get("area") != "yes" and (k in ROAD_W or k in WALK_W) and t.get("tunnel") != "building_passage":
            _ls = LineString(pts).simplify(1.5)
            if _ls.length >= 4: streets.append([_nm, [[round(x_, 1), round(z_, 1)] for x_, z_ in _ls.coords]])
        if t.get("area") == "yes":
            if t.get("highway") in ("pedestrian", "footway") and len(pts) >= 4 and pts[0] == pts[-1]:
                try: g = make_valid(Polygon(pts)).buffer(0)
                except Exception: continue
                (mosaic_geoms if "esplanada" in t.get("name", "").lower() else plaza_geoms).append(g)
            continue
        if t.get("tunnel") == "building_passage": continue
        if k in ("footway", "pedestrian", "path", "cycleway") and t.get("bridge") not in (None, "", "no") and t.get("area") != "yes":
            Lf = sum(math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]) for i in range(len(pts) - 1))
            if 18 <= Lf <= 200:                                   # pasarela peatonal sobre una vía: se construye como puente estrecho
                deck_ways.append({"id": e["id"], "k": "footway", "w": 3.0, "pts": pts, "kind": "bridge", "layer": 1, "ow": False, "ln": 0, "foot": True})
                continue
        br = t.get("bridge") not in (None, "", "no"); tu = t.get("tunnel") == "yes"
        if tu and k not in ROAD_W: continue
        if k in ROAD_W:
            w = road_w(t, k)
            if tu and (k in ("service", "track") or w <= 5.0 or t.get("service") in ("parking_aisle", "driveway", "parking")): continue   # rampas de garaje/parking subterráneo: no se construyen ni se conducen
            if tu and str(t.get("lanes", "")).isdigit() and not str(t.get("width", "")).replace(".", "").isdigit():
                # túnel: el ancho de sus carriles (el de la clase, 10 m en una «primary», hacía que los dos tubos de la Av. de Dénia, con los ejes a 7-9 m, se pisaran)
                _fast = k in ("motorway", "trunk")
                w = min(w, int(t["lanes"]) * (3.75 if _fast else 3.5) + (1.5 if _fast else 0.5))
            if br or tu:
                Ltot = sum(math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]) for i in range(len(pts) - 1))
                if Ltot >= 30:
                    try: lay = int(t.get("layer", "1" if br else "-1"))
                    except Exception: lay = 1 if br else -1
                    deck_ways.append({"id": e["id"], "k": k, "w": w, "pts": pts, "kind": "bridge" if br else "tunnel", "layer": lay if br else -1, "slopes": _slopes, "pts0": _orig_pts,
                                      "ow": t.get("oneway") in ("yes", "1", "true", "-1"), "ln": int(t["lanes"]) if str(t.get("lanes", "")).isdigit() else 0})
                    continue
                if tu: continue
            road_geoms.append(LineString(pts).buffer(w / 2, cap_style=2, join_style=1))
            if t.get("name", "") in PLANTER_STREETS: wide_walk.append(LineString(pts).buffer(w / 2 + 4.6, cap_style=2, join_style=1))   # acera ancha de verdad (caben los maceteros)
            road_lines.append({"id": e["id"], "nm": t.get("name", ""), "rv": t.get("oneway") == "-1", "pk": park_policy(t, k), "k": k, "w": w, "ow": t.get("oneway") in ("yes", "1", "true", "-1"), "ln": int(t["lanes"]) if str(t.get("lanes", "")).isdigit() else 0,
                               "p": [[round(x, 2), round(z, 2)] for x, z in pts]})
        elif k in WALK_W:
            walk_geoms.append(LineString(pts).buffer(WALK_W[k] / 2, cap_style=2, join_style=1))
    roads = unary_union(road_geoms) if road_geoms else Polygon()
    # edificios pegados a la calzada: el ancho de OSM es una estimación y a veces el asfalto llega a la fachada (calle sin acera);
    # se estrecha la calzada para dejar 1,6 m de acera entre el asfalto y el edificio
    bl = []
    for e_ in ways(gather(tx, tz, "building")):
        try:
            if len(e_["geometry"]) < 4: continue
            g_ = Polygon([P(p_) for p_ in e_["geometry"]])
            if g_.is_valid and g_.area > 6: bl.append(g_)
        except Exception: pass
    bld_u = unary_union(bl) if bl else Polygon()
    if not roads.is_empty and not bld_u.is_empty:
        roads = roads.difference(bld_u.buffer(1.6))
    SHOP_ST = {"bakery": 4, "pastry": 4, "confectionery": 4, "cafe": 8, "ice_cream": 8, "books": 5, "stationery": 5, "pharmacy": 6, "shoes": 7}
    _shop_pts = [(Point(q_["x"], q_["z"]), q_.get("sub", "")) for q_ in G["POIS"] if x0 - 20 <= q_["x"] < x1 + 20 and z0 - 20 <= q_["z"] < z1 + 20 and q_.get("cat") in ("food", "market", "health", "fashion", "serv", "money") and q_.get("sub", "") not in ("fuel", "atm", "school", "pitch", "car", "motorcycle", "car_repair", "car_rental")]
    _shop_tree = STRtree([q_[0] for q_ in _shop_pts]) if _shop_pts else None
    _bl_tree = STRtree(bl) if bl else None
    if _bl_tree is None: _shop_pts = []
    walk = unary_union(walk_geoms).difference(roads) if walk_geoms else Polygon()
    sidew = unary_union([g.buffer(1.8) for g in road_geoms] + wide_walk).difference(roads) if road_geoms else Polygon()
    if not bld_u.is_empty:
        sidew = sidew.difference(bld_u)
    mosaic = unary_union(mosaic_geoms).buffer(25).buffer(-25).difference(roads) if mosaic_geoms else Polygon()   # cierra el hueco del edificio quitado
    plaza_u = unary_union(plaza_geoms).difference(roads) if plaza_geoms else Polygon()                      # la calzada manda: una plaza OSM solapada con una calle dejaba piedra clara (acera, +0,12 m) sobre el asfalto
    if plaza_geoms and not roads.is_empty: print("plaza sobre calzada", tx, tz, round(unary_union(plaza_geoms).intersection(roads).area), "m2", flush=True)
    paseo_line, paseo = None, Polygon()
    for e in hw:
        if e["id"] == GOMIZ_ID:
            _pl = LineString([P(p) for p in e["geometry"]]).intersection(box(PASEO_BOX[0], PASEO_BOX[1], PASEO_BOX[2], PASEO_BOX[3]))
            if not _pl.is_empty:
                paseo_line = _pl if _pl.geom_type == "LineString" else max(getattr(_pl, "geoms", [_pl]), key=lambda g: g.length)
                paseo = paseo_line.buffer(PASEO_HW, cap_style=2, join_style=2).difference(roads)
    walk = unary_union([walk, sidew, plaza_u]).difference(mosaic)
    dk = build_decks(deck_ways, hf, (x0, z0, x1, z1), roads)
    hole_eff = dk["hole"]
    if dk["hole"] is not None:
        # las calles que cruzan la trinchera se mantienen a nivel del suelo como paso superior (con su cara inferior);
        # el resto de la trinchera se abre
        _surf = unary_union([g_ for g_ in (roads, walk) if not g_.is_empty]) if (not roads.is_empty or not walk.is_empty) else Polygon()
        cross = _surf.intersection(dk["hole"]) if not _surf.is_empty else Polygon()
        if not cross.is_empty:
            hole_eff = dk["hole"].difference(cross.buffer(0.15))
            under = []
            for sub in polys_of(cross):
                if sub.area < 3: continue
                ys = hf([c_[0] for c_ in sub.exterior.coords], [c_[1] for c_ in sub.exterior.coords])
                m_ = tri_mesh(sub.buffer(0.1), float(np.mean(ys)) - 0.75, hexrgb(0x7a776f))
                if m_ is not None:
                    Vm = np.asarray(m_.vertices); Fm = np.asarray(m_.faces)[:, ::-1]       # cara inferior
                    under.append((Vm, Fm, np.tile([122, 119, 111, 255], (len(Vm), 1)).astype(np.uint8)))
            if under:
                sv, sf, sc_ = join_parts(under)
                old_ = dk["parts"]["Struct"]
                if old_ is None: dk["parts"]["Struct"] = (sv, sf, sc_.astype(np.uint8))
                else: dk["parts"]["Struct"] = (np.vstack([old_[0], sv]), np.vstack([old_[1], sf + len(old_[0])]), np.vstack([old_[2], sc_.astype(np.uint8)]))
        roads = roads.difference(hole_eff); walk = walk.difference(hole_eff); mosaic = mosaic.difference(hole_eff)

    # --- mar, muelles, parques ---
    sea = G["SEA"].intersection(tbox)
    nat = ways(gather(tx, tz, "nat"))
    pier_geoms, park_geoms, pier_lines = [], [], []; formal_geoms = []
    wild_geoms = {}
    beach_geoms = []
    for e in nat:
        t = e.get("tags", {}); pts = [P(p) for p in e["geometry"]]
        if not near(pts): continue
        try:
            if t.get("man_made") in ("pier", "breakwater"):
                pier_geoms.append(Polygon(pts).buffer(0) if pts[0] == pts[-1] and len(pts) > 3 else LineString(pts).buffer(3.5, cap_style=2))
                if not (pts[0] == pts[-1] and len(pts) > 3): pier_lines.append(LineString(pts))
            elif t.get("natural") == "beach" and len(pts) >= 4 and pts[0] == pts[-1]:
                beach_geoms.append(make_valid(Polygon(pts)).buffer(0))
            elif len(pts) >= 4 and pts[0] == pts[-1] and (t.get("leisure") in WILD_FLOOR or t.get("landuse") in WILD_FLOOR):
                park_geoms.append(poly_of_el(e, pts))
                if e.get("id") in FORMAL_PARKS: formal_geoms.append(poly_of_el(e, pts))
            elif len(pts) >= 4 and pts[0] == pts[-1]:
                wk = next((t[k_] for k_ in ("natural", "landuse", "leisure") if t.get(k_) in WILD_KINDS), None)
                if wk: wild_geoms.setdefault(wk, []).append(poly_of_el(e, pts))
        except Exception:
            pass
    piers = unary_union(pier_geoms) if pier_geoms else Polygon()
    sea_free = sea.difference(piers.buffer(0.2)) if not sea.is_empty else sea
    boats = []
    if pier_lines and not sea.is_empty:
        try:
            water_b = G["SEA"].intersection(tbox.buffer(45)).difference(piers.buffer(0.3))
            _placed = []
            boats = place_boats(pier_lines, water_b, (x0, z0, x1, z1), (-700, 50, 500, 700), placed=_placed)
            boats += place_quay_boats(G["SEA"], water_b, pier_lines, (x0, z0, x1, z1), (-700, -30, 300, 700), _placed)
        except Exception as ex_:
            print("barcos:", tx, tz, ex_, flush=True)
    parks = unary_union(park_geoms).difference(roads).difference(sea_free) if park_geoms else Polygon()
    land = tbox.difference(G["SEA"]); land = unary_union([land, piers.intersection(tbox)])
    if hole_eff is not None: land = land.difference(hole_eff); parks = parks.difference(hole_eff)
    roads_t = roads.intersection(tbox).difference(sea_free)
    walk_t = walk.intersection(tbox).difference(sea_free)
    mosaic_t = mosaic.intersection(tbox).difference(sea_free)
    paseo_t = paseo.intersection(tbox).difference(sea_free).intersection(walk_t.buffer(0.01)) if not paseo.is_empty else Polygon()   # solo donde ya hay paseo (no sobre la arena ni la calzada)
    parks_t = parks.intersection(tbox)
    wild_t = {k_: unary_union(v_).difference(roads).difference(sea_free).difference(parks).intersection(tbox) for k_, v_ in wild_geoms.items()}

    # --- árboles y farolas ---
    trees, lamps, signals = [], [], []
    parked, park_obst = [], []
    shapely.prepare(roads)
    roads_pad = roads.buffer(0.7); shapely.prepare(roads_pad)     # los nodos de cruce caen justo en el borde de las vías: se ensancha para detectarlos
    for e in gather(tx, tz, "nodes"):
        if e.get("type") != "node": continue
        x, z = P(e)
        if not (x0 <= x < x1 and z0 <= z < z1): continue
        t = e.get("tags", {})
        if t.get("natural") == "tree":
            tr_ = [round(x, 2), round(z, 2), tree_kind(t, x, z)]
            mon_ = monumental(t) if tr_[2] == 0 else None
            if mon_: tr_ += mon_                                                       # árbol monumental (catálogo municipal en OSM): copa, altura, tronco y especie reales
            elif in_hill(x, z, hf): tr_[2] = hill_tree_kind(t, x, z)                  # Benacantil y Tossal: pinar, no arbolado de calle
            trees.append(tr_)
        else:
            is_sig = t.get("highway") == "traffic_signals"
            for (fx_, fz_, yaw_) in furniture_positions(x, z, is_sig, road_lines, roads_pad):
                lamps.append([round(fx_, 2), round(fz_, 2), 1 if is_sig else 0, round(yaw_, 3)])
            if is_sig: signals.append((x, z))

    # --- detalles de fachada: escaparates, toldos y balcones en las fachadas que dan a la calle ---
    det = _Mesh(); roads_near = roads.buffer(14); shapely.prepare(roads_near)
    AWN = [0xc0392b, 0x2e6f95, 0xe0a526, 0x3b7d4f, 0xefe9d8, 0x8e3b46, 0xd9772b]
    FRAME = [0x3a3a3e, 0x5b4a3a, 0x2a3b4a, 0x6b6b6f]

    def facade_details(ring, ccw, levels, seed):
        nb_ = 0
        for ri in range(len(ring) - 1):
            (xa, za), (xb, zb) = ring[ri], ring[ri + 1]
            dx, dz = xb - xa, zb - za; L = math.hypot(dx, dz)
            if L < 5.0: continue
            tx_, tz_ = dx / L, dz / L
            nx_, nz_ = (tz_, -tx_) if ccw else (-tz_, tx_)
            mx, mz = (xa + xb) / 2, (za + zb) / 2
            if not roads_near.contains(Point(mx + nx_ * 1.5, mz + nz_ * 1.5)): continue
            hsh = (seed * 2654435761 + ri * 40503) & 0xFFFFFFFF
            y0 = float(hf(mx, mz)); ang = -math.atan2(tz_, tx_); want = (nx_, 0.0, nz_)
            if L >= 6.0 and levels >= 2 and (hsh % 100) < 50:
                a0 = 0.9; a1 = L - 0.9; o = 0.07
                def pt(t, y, d): return (xa + tx_ * t + nx_ * d, y, za + tz_ * t + nz_ * d)
                # (sin cristal opaco delante: la fachada ya dibuja el escaparate con su mercancía y un cristal lo tapaba como una capa negra)
                fc = hexrgb(FRAME[(hsh >> 8) % len(FRAME)])
                det.quad([pt(a0, y0 + 2.7, o), pt(a1, y0 + 2.7, o), pt(a1, y0 + 3.05, o), pt(a0, y0 + 3.05, o)], want, fc)
                det.quad([pt(a0 - 0.15, y0 + 0.0, o), pt(a0, y0 + 0.0, o), pt(a0, y0 + 3.05, o), pt(a0 - 0.15, y0 + 3.05, o)], want, fc)
                det.quad([pt(a1, y0 + 0.0, o), pt(a1 + 0.15, y0 + 0.0, o), pt(a1 + 0.15, y0 + 3.05, o), pt(a1, y0 + 3.05, o)], want, fc)
                if (hsh >> 12) % 100 < 55:
                    ac = hexrgb(AWN[(hsh >> 16) % len(AWN)]); dp = 1.25
                    det.quad([pt(a0, y0 + 3.15, o), pt(a1, y0 + 3.15, o), pt(a1, y0 + 2.75, dp), pt(a0, y0 + 2.75, dp)], (nx_, 0.6, nz_), ac)
                    det.quad([pt(a0, y0 + 2.75, dp), pt(a1, y0 + 2.75, dp), pt(a1, y0 + 2.5, dp), pt(a0, y0 + 2.5, dp)], want, ac)
            # portal de la finca: marco de piedra que sobresale, dintel, hoja de puerta (madera, verde o hierro) hundida en el hueco, escalón y farol
            has_shop = L >= 6.0 and levels >= 2 and (hsh % 100) < 50
            if L >= 7.0 and levels >= 2 and ((not has_shop and ((hsh >> 3) % 100) < 78) or (has_shop and L >= 12.0 and ((hsh >> 3) % 100) < 35)):
                tp = L * (0.74 if has_shop else 0.3 + ((hsh >> 9) % 40) / 100.0)
                ox, oz = xa + tx_ * tp, za + tz_ * tp
                stone = [214, 206, 188, 255]; stone_d = [176, 168, 152, 255]
                leaf = [[74, 52, 34, 255], [38, 76, 58, 255], [34, 38, 44, 255], [96, 40, 36, 255]][(hsh >> 14) % 4]
                def put(o, d, ya, yb, sx, sz, col):
                    det.add_parts([box_at(ox + tx_ * o + nx_ * d, oz + tz_ * o + nz_ * d, y0 + ya, y0 + yb, sx, sz, ang, col)])
                put(0, 0.04, 0.0, 2.35, 1.55, 0.10, leaf)                       # hoja de la puerta
                put(0, 0.10, 0.9, 2.2, 1.2, 0.05, [40, 52, 62, 255])             # cristal de la hoja
                put(-0.95, 0.12, 0.0, 2.65, 0.28, 0.26, stone)                   # jambas
                put(0.95, 0.12, 0.0, 2.65, 0.28, 0.26, stone)
                put(0, 0.14, 2.65, 3.0, 2.2, 0.32, stone)                        # dintel
                put(0, 0.2, 3.0, 3.12, 2.5, 0.42, stone_d)                       # cornisamento
                put(0, 0.5, 0.0, 0.16, 2.3, 0.7, stone_d)                        # escalón
                if (hsh >> 18) % 100 < 55:
                    put(1.45, 0.16, 2.2, 2.5, 0.22, 0.22, [236, 214, 150, 255])  # farol de la entrada
            if levels >= 5 and L >= 8.0 and (hsh >> 6) % 100 < 55 and nb_ < 24:
                n = min(int(L // 7.5), 3)
                for k in range(n):
                    t = (k + 0.5) / n * L
                    if t < 1.6 or t > L - 1.6: continue
                    cx, cz = xa + tx_ * t + nx_ * 0.4, za + tz_ * t + nz_ * 0.4
                    for fl in range(1, min(int(levels) - 1, 4), 2):
                        yy = y0 + fl * FLOOR + 0.35
                        det.add_parts([box_at(cx, cz, yy, yy + 0.14, 1.9, 0.85, ang, [196, 190, 178, 255])])
                        cx2, cz2 = xa + tx_ * t + nx_ * 0.8, za + tz_ * t + nz_ * 0.8
                        det.add_parts([box_at(cx2, cz2, yy + 0.14, yy + 1.0, 1.9, 0.06, ang, [58, 60, 64, 255])])
                        nb_ += 1

    def terraces(ring, ccw, levels, seed):
        """Terrazas corridas en cada planta (PAU 5): losa blanca que vuela 1,5 m y barandilla de vidrio, en las fachadas largas que dan a la calle
        (si no hay ninguna, en las dos más largas). Las fotos del usuario muestran estas bandas horizontales en casi todos los bloques de la avenida."""
        faces = []
        for ri in range(len(ring) - 1):
            (xa, za), (xb, zb) = ring[ri], ring[ri + 1]
            L = math.hypot(xb - xa, zb - za)
            if L < 9.0: continue
            tx_, tz_ = (xb - xa) / L, (zb - za) / L
            nx_, nz_ = (tz_, -tx_) if ccw else (-tz_, tx_)
            mx, mz = (xa + xb) / 2, (za + zb) / 2
            faces.append((L, roads_near.contains(Point(mx + nx_ * 1.5, mz + nz_ * 1.5)), xa, za, tx_, tz_, nx_, nz_, mx, mz))
        sel = [f for f in faces if f[1]] or sorted(faces, reverse=True)[:2]
        slab = [242, 241, 236, 255]; glass = [158, 178, 184, 255]; edge = [226, 226, 222, 255]           # vidrio claro (antes, oscuro: parecían franjas azules)
        for L, _, xa, za, tx_, tz_, nx_, nz_, mx, mz in sel:
            y0 = float(hf(mx, mz)); ang = -math.atan2(tz_, tx_); Ls = L - 1.0
            for fl in range(1, int(levels)):
                yy = y0 + fl * FLOOR + 0.25
                lm_parts.extend([box_at(mx + nx_ * 0.75, mz + nz_ * 0.75, yy - 0.26, yy, Ls, 1.5, ang, slab),       # a «Landmark»: el mobiliario de «Detail» se oculta de lejos y las terrazas son parte del edificio
                               box_at(mx + nx_ * 1.47, mz + nz_ * 1.47, yy, yy + 1.05, Ls, 0.05, ang, glass),
                               box_at(mx + nx_ * 1.47, mz + nz_ * 1.47, yy + 1.05, yy + 1.12, Ls, 0.09, ang, edge)])

    # --- edificios ---
    wv, wf, wc, wu = [], [], [], []; rv, rf, rc = [], [], []
    ao_v, ao_f, ao_c = [], [], []
    nwv = [0]; collid = []; lm_parts = [];  castle_parts = []; lm_obst = []; styles = [0] * 11; chiri = []; beach_taken = []; beach_people = []

    def emit_ring(coords, ccw_outward, st, levels_f, col, ytop, ybase=None):
        ring = list(coords); rh_ = hf([c[0] for c in ring], [c[1] for c in ring]); s_acc = 0.0
        for ri, ((xa, za), (xb, zb)) in enumerate(zip(ring[:-1], ring[1:])):
            yb1 = float(rh_[ri]) - 0.4; yb2 = float(rh_[ri + 1]) - 0.4
            if ybase is not None: yb1 = yb2 = ybase
            L = math.hypot(xb - xa, zb - za)
            if L < 0.05: continue
            u1 = s_acc / BAY + st * 1000; u2 = (s_acc + L) / BAY + st * 1000; s_acc += L
            tri = [[0, 2, 1], [0, 3, 2]] if ccw_outward else [[0, 1, 2], [0, 2, 3]]
            base = nwv[0]; nwv[0] += 4
            wv.extend([[xa, yb1, za], [xb, yb2, zb], [xb, ytop, zb], [xa, ytop, za]])
            wu.extend([[u1, (yb1 - ytop) / FLOOR + levels_f], [u2, (yb2 - ytop) / FLOOR + levels_f], [u2, levels_f], [u1, levels_f]])
            wc.extend([col] * 4)
            wf.extend([[base + i for i in f] for f in tri])


    def build_pyramid(poly0, seed):
        """Edificio La Pirámide (Av. de Dénia), planta a planta con los volúmenes del Catastro (ref. 0885502): el tramo suroeste es un bloque de ~7 plantas,
        luego sube en escalones hasta dos cumbres (24 y 22 plantas) separadas por una muesca y baja hasta 1-3 plantas en el extremo noreste; los «dientes»
        que dan a la avenida son locales de 2 plantas. Cada planta recorta su huella con los volúmenes que llegan a ella y deja terraza.
        Color ocre de las fotos del usuario y terrazas planas color crema."""
        parts_ = []
        if G["CAT_TREE"] is not None:
            for i_ in G["CAT_TREE"].query(poly0):
                fl_ = G["CAT_META"][i_][0]
                if not fl_ or fl_ < 1: continue
                g_ = poly0.intersection(G["CAT_POLYS"][i_])
                if g_.area >= 1.0: parts_.append((int(fl_), g_))
        if not parts_: parts_ = [(7, poly0)]
        rc4_ = list(poly0.minimum_rotated_rectangle.exterior.coords)[:3]                                         # eje largo del edificio
        ea_ = (rc4_[1][0] - rc4_[0][0], rc4_[1][1] - rc4_[0][1]); eb_ = (rc4_[2][0] - rc4_[1][0], rc4_[2][1] - rc4_[1][1])
        ax_ = ea_ if math.hypot(*ea_) >= math.hypot(*eb_) else eb_; la_ = math.hypot(*ax_) or 1.0; ax_ = (ax_[0] / la_, ax_[1] / la_)
        uu_ = [g_.centroid.x * ax_[0] + g_.centroid.y * ax_[1] for _, g_ in parts_]
        sm_ = []
        for i_, (f_, g_) in enumerate(parts_):                                                                   # la espina viene en tiras de 2-3 m con plantas desiguales: mediana con las vecinas (quita dientes sueltos)
            if f_ < 3: sm_.append((f_, g_)); continue
            nb_ = sorted(f2_ for j_, (f2_, _) in enumerate(parts_) if f2_ >= 3 and abs(uu_[j_] - uu_[i_]) <= 4.0)
            sm_.append((nb_[len(nb_) // 2], g_))
        parts_ = sm_
        FMAX = max(f_ for f_, _ in parts_)
        ext0 = list(poly0.exterior.coords)
        g0 = float(hf([c[0] for c in ext0], [c[1] for c in ext0]).min())
        col_ = hexrgb(0xdcab6c); rcol_ = hexrgb(0xd9c7a0)
        st_ = style_for(16.0, seed)
        tiers = []
        for k in range(FMAX):
            u_ = unary_union([g_ for f_, g_ in parts_ if f_ >= k + 1])
            tiers.append(u_.buffer(0.08, join_style=2).buffer(-0.08, join_style=2).intersection(poly0))   # sin rendijas entre volúmenes vecinos
        for k, tk in enumerate(tiers):
            ytop = g0 + (k + 1) * FLOOR; ybase = None if k == 0 else g0 + k * FLOOR
            nxt = tiers[k + 1] if k + 1 < FMAX else Polygon()
            for pc in polys_of(tk):
                if pc.area < 4: continue
                emit_ring(list(pc.exterior.coords), pc.exterior.is_ccw, st_, (ytop - g0) / FLOOR, col_, ytop, ybase)
                for hole in pc.interiors: emit_ring(list(hole.coords), not hole.is_ccw, st_, (ytop - g0) / FLOOR, col_, ytop, ybase)
                roof_geo = pc.difference(nxt) if not nxt.is_empty else pc
                for rp in polys_of(roof_geo):
                    if rp.area < 2: continue
                    rm = tri_mesh(rp, ytop, rcol_)
                    if rm is not None:
                        base = sum(len(a_) for a_ in rv)
                        rv.append(np.asarray(rm.vertices)); rf.append(np.asarray(rm.faces) + base); rc.append(np.asarray(rm.visual.vertex_colors))
        styles[st_] += 1
        collid.append({"id": LM_PIRAMIDE, "h": round(FMAX * FLOOR, 1), "p": [[round(x, 2), round(z, 2)] for x, z in ext0]})

    # calles en túnel que pasan por debajo de un edificio (Calle Sol Naciente bajo el bloque de Vistahermosa): sobre el pasillo de la calzada
    # el edificio arranca a PASS_H m (soportal con techo) y su colisión solo cubre lo que llega al suelo; si no, la fachada tapaba la calle y frenaba el coche
    PASS_H = 4.2
    def _ext_ends(pts_, e_=8.0):                                                                                         # el edificio suele seguir unos metros más allá del final del túnel de OSM
        q_ = [list(c_) for c_ in pts_]
        for a_, b_, i_ in ((q_[1], q_[0], 0), (q_[-2], q_[-1], -1)):
            l_ = math.hypot(b_[0] - a_[0], b_[1] - a_[1]) or 1.0
            q_[i_] = [b_[0] + (b_[0] - a_[0]) / l_ * e_, b_[1] + (b_[1] - a_[1]) / l_ * e_]
        return q_
    _pass_l = [LineString(_ext_ends(w_.get("pts0", w_["pts"]))).buffer(w_["w"] / 2 + 0.6, cap_style=2, join_style=2) for w_ in deck_ways if w_["kind"] == "tunnel" and not w_.get("foot") and len(w_["pts"]) >= 2]
    _pass = unary_union(_pass_l) if _pass_l else None
    if _pass is not None: shapely.prepare(_pass)
    _sb_prec = None                                                                                                 # recinto del Castillo de Santa Bárbara (muralla de OSM)
    for e_ in ways(gather(tx, tz, "barrier")):
        if e_["id"] == SB_PRECINCT and len(e_["geometry"]) >= 4:
            try: _sb_prec = make_valid(Polygon([P(q_) for q_ in e_["geometry"]])).buffer(3.0)
            except Exception: _sb_prec = None
    for e in ways(gather(tx, tz, "building")):
        pts = [P(p) for p in e["geometry"]]
        if len(pts) < 4: continue
        cxm = sum(p[0] for p in pts) / len(pts); czm = sum(p[1] for p in pts) / len(pts)
        if not (x0 - 60 <= cxm < x1 + 60 and z0 - 60 <= czm < z1 + 60): continue
        try: poly0 = make_valid(Polygon(pts, [[P(q) for q in h] for h in e.get("holes", []) if len(h) >= 4]))
        except Exception: continue
        if isinstance(poly0, MultiPolygon): poly0 = max(poly0.geoms, key=lambda g: g.area)
        if not isinstance(poly0, Polygon) or poly0.area < 6: continue
        poly0 = poly0.buffer(0).simplify(0.15)
        if poly0.is_empty or not isinstance(poly0, Polygon): continue
        c0 = poly0.centroid
        if e["id"] in REMOVE_B: continue                                  # edificios que no existen donde los pone OSM / estorban en la calzada
        if not (x0 <= c0.x < x1 and z0 <= c0.y < z1): continue          # cada edificio se construye en una sola tesela
        if e["id"] in SPECIAL_B:
            lm_parts += special_building(SPECIAL_B[e["id"]], poly0, hf, road_lines)
            collid.append({"id": e["id"], "h": 4.0 if SPECIAL_B[e["id"]] == "peret" else 9.0, "p": [[round(x_, 2), round(z_, 2)] for x_, z_ in poly0.exterior.coords]})
            continue
        if not mosaic.is_empty and mosaic.contains(c0): continue         # no tapar el mosaico de la Explanada
        if e["tags"].get("historic") == "fort" or SF_AREA.contains(c0): continue    # Castillo de San Fernando: en OSM es un edificio (historic=fort); lo dibuja san_fernando()
        if e["tags"].get("barrier") == "city_wall":                       # baluarte o torre de muralla marcado también como edificio (Benacantil)
            if poly0.area >= 1200: continue                               # recinto amurallado entero: sus muros ya los dibuja el bucle de murallas
            _ys = [float(v_) for v_ in hf([q_[0] for q_ in poly0.exterior.coords], [q_[1] for q_ in poly0.exterior.coords])]
            _top = max(_ys) + 3.0
            castle_parts += fort_block(poly0, _top, hf, batter=1.2, parapet=1.0, merlons=True)
            collid.append({"id": e["id"], "h": round(_top - float(hf(c0.x, c0.y)), 1), "p": [[round(x_, 2), round(z_, 2)] for x_, z_ in poly0.exterior.coords]})
            continue
        if e["id"] == SB_MACHO or (_sb_prec is not None and _sb_prec.contains(c0)):     # dentro del castillo: piedra y terrados, no bloques de pisos
            try: _lv = int(float(e["tags"].get("building:levels", 1)))
            except Exception: _lv = 1
            _pp, _top, _hc = precinct_building(e, poly0, hf, max(1, min(_lv, 3)))
            castle_parts += _pp
            collid.append({"id": e["id"], "h": round(_hc, 1), "p": [[round(x_, 2), round(z_, 2)] for x_, z_ in poly0.exterior.coords]})
            continue
        if e["id"] == LM_PIRAMIDE:
            build_pyramid(poly0, int(hashlib.md5(str(e["id"]).encode()).hexdigest()[:6], 16)); continue
        t = e["tags"]; lv = t.get("building:levels")
        if poly0.area >= 1500 and any(sp_.contains(c0) for sp_ in G.get("STADIUMS", [])): continue            # lo sustituye stadium_model()
        is_lm = e["id"] in (LM_AYTO, LM_CONCA, LM_SMARIA, LM_MERCAT, LM_AUDIT, LM_SOL) or e["id"] in LM_COL
        pieces = [(poly0, None, None, None)] if is_lm else cat_pieces(poly0)
        seed = int(hashlib.md5(str(e["id"]).encode()).hexdigest()[:6], 16)
        for pi, (poly, cfl, cyear, cuse) in enumerate(pieces):
            if not isinstance(poly, Polygon) or poly.is_empty or poly.area < 4: continue
            osm_h = None
            try: osm_h = float(str(t["height"]).replace("m", ""))
            except Exception: pass
            if osm_h is not None and (len(pieces) == 1 or cfl is None): h = osm_h; levels = h / FLOOR
            elif cfl: h = cfl * FLOOR + 1.2; levels = float(cfl)
            elif lv and lv.replace(".", "").isdigit(): h = float(lv) * FLOOR + 1.2; levels = float(lv)
            else: h = 10.5; levels = h / FLOOR
            if e["id"] == LM_MERCAT: h = 15.0
            if e["id"] == LM_AYTO: h = 20.0
            if e["id"] == LM_BRUJAS: h = 14.0
            if e["id"] == LM_BUS: h = 12.0
            if e["id"] == LM_VISTAMAR: h = 7.0                                                                                  # la torre la dibuja landmark_extras; esto queda dentro del zócalo
            if e["id"] == LM_TEATRO: h = 17.0
            if e["id"] == LM_MARQ: h = 13.0
            if e["id"] == LM_DIPUT: h = 20.0
            if e["id"] == LM_ECI1: h = 29.0
            if e["id"] == LM_ECI2: h = 31.0
            if e["id"] == LM_SABA: h = 30.0
            if e["id"] == LM_MALL: h = 15.0
            if e["id"] == LM_TOURIST: h = 8.0
            if e["id"] == LM_BIBLIO: h = 26.0
            if e["id"] == LM_MELIA: h = 27.0
            if e["id"] == 137955550: h = 40.0                                                                                           # torre de ladrillo del Hospital General (Av. Pintor Baeza)
            if e["id"] == LM_SAMOA: h = 5.0
            if e["id"] == LM_OLD: h = 13.0
            if e["id"] == LM_IES: h = 19.0
            if e["id"] == LM_REGATAS: h = 7.5
            if e["id"] == LM_FAZ: h = 11.0
            if e["id"] == LM_FAZ_TORRE: h = 22.0
            if e["id"] == LM_STATION: h = 11.0
            h = max(3.0, min(h, 90.0))
            _nm = (t.get("name") or "").lower()
            _chir = ("chiringuito" in _nm or "xiringuito" in _nm) and not is_lm
            if _chir: h = min(h, 3.8)                                                                                     # chiringuito de playa: una planta
            elif not is_lm and math.hypot(poly.centroid.x - SANTA_CRUZ[0], poly.centroid.y - SANTA_CRUZ[1]) < SANTA_CRUZ[2]: h = min(h, 9.6)   # Santa Cruz: casas de 1-3 plantas
            if not is_lm and h > 5.2 and poly.area < 1500 and not (lv and lv.isdigit() and int(lv) >= 3) and _near_fuel(poly): h = 4.6      # edificio de una gasolinera (tienda y marquesina): una planta, no un bloque
            if e["id"] == LM_ECI2: poly = round_corner(poly, ECI_ROUND_REF, 12.0)                                                       # esquina redondeada hacia la plaza de la estatua
            levels_f = h / FLOOR
            st = style_for(levels, seed)
            col = hexrgb(WALL_COLS[seed % len(WALL_COLS)])
            if cfl and (cyear or cuse):
                sc = style_by_cat(cfl, cyear, cuse)
                if sc is not None: st = sc
                pal = OLD_COLS if (cyear or 9999) < 1940 else MID_COLS if (cyear or 9999) < 1985 else NEW_COLS
                if cuse and not cuse.startswith("1_"): pal = NEW_COLS
                col = hexrgb(pal[seed % len(pal)])
            rcol = hexrgb(ROOF_COLS[(seed >> 4) % len(ROOF_COLS)])
            _c = poly.centroid
            if e["id"] in LM_COL: col = hexrgb(LM_COL[e["id"]])
            elif math.hypot(_c.x - SANTA_CRUZ[0], _c.y - SANTA_CRUZ[1]) < SANTA_CRUZ[2]:
                col = hexrgb(SC_COLS[seed % len(SC_COLS)]); st = 2; rcol = hexrgb((0xb4684a, 0xa85a3c, 0xb9704f, 0x9c5238)[(seed >> 3) % 4])
            if e["id"] == LM_SOL: st = 1
            if e["id"] in HOSP_GEN: col = hexrgb(0x7d4b3c if e["id"] == 137955550 else 0xe3d2ac); st = 3; rcol = hexrgb(0x9c968c)                                                          # Hospital General: estuco crema con ventanas sueltas y marcos claros (no cintas de cristal azul)
            if e["id"] == LM_MERCAT: rcol = hexrgb(0xb7b0a0)
            if e["id"] == LM_DIPUT: rcol = hexrgb(0x8c8176)
            if e["id"] in (LM_ECI1, LM_ECI2): rcol = hexrgb(0xa59d90)
            if e["id"] == LM_SABA: rcol = hexrgb(0xb8b5ae)
            if e["id"] == LM_MALL: rcol = hexrgb(0xaeb3b8)
            if e["id"] == LM_IES: rcol = hexrgb(0xa5583c)
            if e["id"] == LM_BUS: rcol = hexrgb(0x9c9a95)
            if e["id"] == LM_STATION: rcol = hexrgb(0x9a968f)                                                                  # cubierta plana gris (antes, teja)
            if e["id"] == LM_AYTO: rcol = hexrgb(0xb0664c)                                                                     # teja roja del Ayuntamiento (foto del usuario)
            if e["id"] == LM_OLD: rcol = hexrgb(0x9a5a40)
            if e["id"] == LM_BIBLIO: rcol = hexrgb(0x8c8c88)
            if e["id"] == LM_MELIA: rcol = hexrgb(0xb35a40)                                                                    # teja roja (ortofoto PNOA), no gris
            if _chir: col = hexrgb((0xf3ead6, 0xe9d8b4, 0xf1f1ec)[seed % 3]); rcol = hexrgb(0x9c7a52); st = 2; chiri.append((poly.centroid.x, poly.centroid.y))
            if not is_lm and not _chir and e["id"] not in HOSP_GEN and e["id"] not in LM_COL:                                            # locales de planta baja con más variedad: panadería (ensanche) y librería (bloques)
                if st == 0:
                    if (seed >> 7) % 4 == 0: st = 4
                    elif (seed >> 7) % 4 == 1 and (seed >> 11) % 2 == 0: st = 8
                elif st == 3:
                    if (seed >> 7) % 3 == 0: st = 5
                    elif (seed >> 7) % 3 == 1 and (seed >> 11) % 2 == 0: st = 7
                elif st == 1 and (seed >> 7) % 4 == 0: st = 6
            if not is_lm and not _chir and e["id"] not in HOSP_GEN and e["id"] not in LM_COL and _shop_pts:                                  # el local de la planta baja es del tipo de negocio que lleva el rótulo (OSM): pastelería, librería, farmacia, zapatería, cafetería
                _kinds = []
                for _i in _shop_tree.query(poly.buffer(16.0)):
                    _pp = _shop_pts[_i]; _dd = poly.distance(_pp[0])
                    if _dd > 16.0: continue
                    _nb = _bl_tree.nearest(_pp[0])
                    if poly.distance(_pp[0]) > bl[_nb].distance(_pp[0]) + 0.05: continue                                                         # el rótulo va en el edificio más cercano al POI
                    _kinds.append((_dd, _pp[1]))
                if _kinds:
                    _kinds.sort(); _want = None
                    for _dd, _sb in _kinds:
                        if _sb in SHOP_ST: _want = SHOP_ST[_sb]; break
                    _base = {4: 0, 8: 0, 5: 3, 7: 3, 6: 1}.get(st, st)
                    st = _want if _want is not None else _base
            if not is_lm and not _chir and e["id"] not in HOSP_GEN and e["id"] not in LM_COL and h >= 12 and 5200 <= _c.x <= 7000 and -4600 <= _c.y <= -2800:   # Playa de San Juan: bloques de apartamentos de terrazas acristaladas (salmón, ladrillo o crema con paños azules)
                _v = (seed >> 9) % 8
                if _v < 4: st = 9; col = hexrgb((0xdba47a, 0xe3b48c, 0xc98a62, 0xb9683f)[_v]); rcol = hexrgb(0xa8a39a)
                elif _v < 6: st = 10; col = hexrgb((0xf1e8cf, 0xe9dcbc)[_v - 4]); rcol = hexrgb(0xa8a39a)
            _pau = not is_lm and not _chir and h >= 15 and in_pau5(_c.x, _c.y) and (cyear or 9999) >= 1995 and (not cuse or cuse.startswith("1_"))
            if _pau:                                                                                                          # PAU 5: torres residenciales blancas o beige con terrazas corridas (no bloques de oficinas ni remates azules)
                st = 10; col = hexrgb(PAU5_COLS[seed % len(PAU5_COLS)]); rcol = hexrgb(0xb3afa6)          # ventanales de suelo a techo (las ventanas de ensanche no pegan en un bloque de 2010)
            if e["id"] in BFIX: col = hexrgb(BFIX[e["id"]][0]); rcol = hexrgb(BFIX[e["id"]][1]); st = BFIX[e["id"]][2]
            styles[st] += 1
            ext = list(poly.exterior.coords)
            rh = hf([c[0] for c in ext], [c[1] for c in ext]); ytop = float(rh.max()) + h
            if e["id"] in BANDS:                                                                                          # franjas en los forjados (las líneas de planta del muro van de la cubierta hacia abajo)
                ccw_ = poly.exterior.is_ccw
                for ri_, ((xa_, za_), (xb_, zb_)) in enumerate(zip(ext[:-1], ext[1:])):
                    L_ = math.hypot(xb_ - xa_, zb_ - za_)
                    if L_ < 1.0: continue
                    tx_, tz_ = (xb_ - xa_) / L_, (zb_ - za_) / L_; nx_, nz_ = (tz_, -tx_) if ccw_ else (-tz_, tx_)
                    gtop_ = max(float(rh[ri_]), float(rh[ri_ + 1]))
                    for k_ in range(0, int(h // FLOOR) + 1):
                        yy_ = ytop - k_ * FLOOR
                        if yy_ - 0.36 < gtop_ + 2.0: break
                        o_ = 0.07
                        det.quad([(xa_ + nx_ * o_ - tx_ * o_, yy_ - 0.36, za_ + nz_ * o_ - tz_ * o_), (xb_ + nx_ * o_ + tx_ * o_, yy_ - 0.36, zb_ + nz_ * o_ + tz_ * o_),
                                  (xb_ + nx_ * o_ + tx_ * o_, yy_, zb_ + nz_ * o_ + tz_ * o_), (xa_ + nx_ * o_ - tx_ * o_, yy_, za_ + nz_ * o_ - tz_ * o_)], (nx_, 0.0, nz_), BANDS[e["id"]])
            if e["id"] == LM_STATION: ytop = float(np.percentile(rh, 25)) + h
            if e["id"] == LM_MALL: ytop = float(np.percentile(rh, 75)) + h                                                   # edificio grande en ladera: la cota de cubierta sigue el lado bajo (no un muro de 30 m)
            _over, _restp = None, [poly]
            if _pass is not None and not is_lm and _pass.intersects(poly):
                _ov = poly.intersection(_pass)
                if _ov.area > 1.0:
                    _over = [p_ for p_ in polys_of(_ov) if p_.area > 0.3]
                    _restp = [p_ for p_ in polys_of(poly.difference(_pass)) if p_.area > 0.3]
            if _over is None: emit_ring(ext, poly.exterior.is_ccw, st, levels_f, col, ytop)
            else:
                for p_ in _restp: emit_ring(list(p_.exterior.coords), p_.exterior.is_ccw, st, levels_f, col, ytop)
                for p_ in _over:                                                                                                  # cuerpo sobre la calle: fachada desde PASS_H y techo del soportal
                    _oe = list(p_.exterior.coords)
                    _yb = min(ytop - 1.0, float(hf([c[0] for c in _oe], [c[1] for c in _oe]).max()) + PASS_H)
                    emit_ring(_oe, p_.exterior.is_ccw, st, levels_f, col, ytop, _yb)
                    _cm = tri_mesh(p_, _yb, hexrgb(0x8f8b84))
                    if _cm is not None:
                        base = sum(len(a) for a in rv)
                        rv.append(np.asarray(_cm.vertices)); rf.append(np.asarray(_cm.faces)[:, ::-1] + base); rc.append(np.asarray(_cm.visual.vertex_colors))
            if st in (9, 10) and h >= 30 and not is_lm and not _pau:                                                                           # torre alta de la Playa de San Juan: remate azul (cuerpo de escalera, cornisa y mástil)
                _rc = poly.minimum_rotated_rectangle; _q = list(_rc.exterior.coords)[:4]; _e1 = (_q[1][0] - _q[0][0], _q[1][1] - _q[0][1]); _e2 = (_q[2][0] - _q[1][0], _q[2][1] - _q[1][1])
                _la, _lb = math.hypot(*_e1), math.hypot(*_e2); _an = -math.atan2(_e1[1], _e1[0]); _cc = _rc.centroid; blue = hexrgb(0x1f56a8); bluel = hexrgb(0x4a86d0)
                lm_parts.append(box_at(_cc.x, _cc.y, ytop, ytop + 0.7, _la + 0.8, _lb + 0.8, _an, bluel))
                lm_parts.append(box_at(_cc.x, _cc.y, ytop + 0.7, ytop + 4.2, max(2.0, _la * 0.55), max(2.0, _lb * 0.55), _an, blue))
                lm_parts.append(box_at(_cc.x, _cc.y, ytop + 4.2, ytop + 4.6, max(2.0, _la * 0.55) + 0.6, max(2.0, _lb * 0.55) + 0.6, _an, bluel))
                lm_parts.append(box_at(_cc.x, _cc.y, ytop + 4.6, ytop + 9.0, 0.15, 0.15, _an, blue))
            if not is_lm and h >= 5.0:
                for p_ in _restp: facade_details(list(p_.exterior.coords), p_.exterior.is_ccw, levels_f, seed + pi)
            if _pau:
                for p_ in _restp: terraces(list(p_.exterior.coords), p_.exterior.is_ccw, levels_f, seed + pi)
            for hole in poly.interiors:
                emit_ring(list(hole.coords), not hole.is_ccw, st, levels_f, col, ytop)
            rm = tri_mesh(poly, ytop, rcol)
            if rm is not None:
                base = sum(len(a) for a in rv)
                rv.append(np.asarray(rm.vertices)); rf.append(np.asarray(rm.faces) + base); rc.append(np.asarray(rm.visual.vertex_colors))
            if (e["id"] in (LM_AYTO, LM_CONCA, LM_SMARIA, LM_MERCAT, LM_AUDIT, LM_STATION, LM_TEATRO, LM_CARB, LM_MARQ, LM_REGATAS, LM_DIPUT, LM_ECI1, LM_ECI2, LM_SABA, LM_MALL, LM_IES, LM_TOURIST, LM_SAMOA, LM_OLD, LM_BIBLIO, LM_MELIA, LM_FAZ, LM_FAZ_TORRE, LM_SOL, LM_VISTAMAR, LM_BRUJAS, LM_BUS) or e["id"] in LM_CHURCH) and pi == 0:
                landmark_extras(e["id"], poly, rh, ytop, lm_parts, road_lines)
            for p_ in _restp: collid.append({"id": e["id"], "h": round(h, 1), "p": [[round(x, 2), round(z, 2)] for x, z in p_.exterior.coords]})
            if h >= 6.0 and pi == 0 and not _chir:                                                                                 # sombra de contacto con el suelo (franja negra con alfa que se desvanece)
              for _sp in _restp:
                try:
                    po_ = shapely.geometry.polygon.orient(_sp, 1.0); rg_ = list(po_.exterior.coords)
                    for (xa_, za_), (xb_, zb_) in zip(rg_[:-1], rg_[1:]):
                        L_ = math.hypot(xb_ - xa_, zb_ - za_)
                        if L_ < 3.0: continue
                        nxo_, nzo_ = (zb_ - za_) / L_, -(xb_ - xa_) / L_; wao_ = 1.7
                        q_ = [(xa_, za_), (xb_, zb_), (xb_ + nxo_ * wao_, zb_ + nzo_ * wao_), (xa_ + nxo_ * wao_, za_ + nzo_ * wao_)]
                        yq_ = [float(hf(a_[0], a_[1])) + 0.17 for a_ in q_]; b0_ = len(ao_v)
                        for (a_, y_), al_ in zip(zip(q_, yq_), (112, 112, 0, 0)): ao_v.append([a_[0], y_, a_[1]]); ao_c.append([0, 0, 0, al_])
                        ao_f.extend([[b0_, b0_ + 2, b0_ + 1], [b0_, b0_ + 3, b0_ + 2]])
                except Exception: pass

    # --- arbolado de calle y obstáculos de árboles ---
    _pl, _lp = explanada_palms(mosaic_geoms, x0, z0, x1, z1)
    trees += _pl; lamps += _lp
    _ks = explanada_kiosks(mosaic_geoms, x0, z0, x1, z1)
    _vall = [r_ for r_ in road_lines if "Vallellano" in (r_.get("nm") or "")]
    _pi = min(range(len(_ks)), key=lambda i_: min(_seg_dist(_ks[i_][0], _ks[i_][1], r_["p"][m_], r_["p"][m_ + 1]) for r_ in _vall for m_ in range(len(r_["p"]) - 1))) if (_ks and _vall) else None
    for _i, (kx, kz, kang) in enumerate(_ks):
        lm_parts += pagoda_kiosk(kx, kz, float(hf(kx, kz)))
        lm_obst.append({"id": -5, "h": 3, "p": [[round(kx + 3.6 * math.cos(a_ * math.pi / 8), 2), round(kz + 3.6 * math.sin(a_ * math.pi / 8), 2)] for a_ in range(17)]})
    bshapes = [Polygon(b["p"]).buffer(0) for b in collid if len(b["p"]) >= 4]
    bidx = STRtree(bshapes) if bshapes else None
    for b_ in collid:                                                                                                   # ficus enormes pegados a la fachada de la Diputación (dentro de la verja)
        if b_["id"] == LM_DIPUT:
            ring_ = Polygon(b_["p"]).buffer(2.8).exterior; n_ = max(1, int(ring_.length // 9.0))
            for k_ in range(n_):
                q_ = ring_.interpolate(k_ * ring_.length / n_)
                if roads_t.is_empty or roads_t.distance(q_) > 2.5: trees.append([round(q_.x, 2), round(q_.y, 2), 0])
    for q_ in G.get("POIS", []):                                                                                  # quioscos de prensa de acera (OSM: shop=kiosk / newsagent)
        if q_.get("sub") not in ("kiosk", "newsagent") or not (x0 <= q_["x"] < x1 and z0 <= q_["z"] < z1): continue
        kx_, kz_ = q_["x"], q_["z"]
        if any(Polygon(b_["p"]).buffer(0).contains(Point(kx_, kz_)) for b_ in collid if len(b_["p"]) >= 4): continue    # dentro de un edificio: no es un quiosco exento
        bd_ = (1e9, None)
        for r_ in road_lines:
            pl_ = r_["p"]
            for m_ in range(len(pl_) - 1):
                a_, b_ = pl_[m_], pl_[m_ + 1]; vx_, vz_ = b_[0] - a_[0], b_[1] - a_[1]; L2_ = vx_ * vx_ + vz_ * vz_
                if L2_ < 1e-6: continue
                t_ = max(0.0, min(1.0, ((kx_ - a_[0]) * vx_ + (kz_ - a_[1]) * vz_) / L2_)); qx_, qz_ = a_[0] + vx_ * t_, a_[1] + vz_ * t_; d_ = math.hypot(kx_ - qx_, kz_ - qz_)
                if d_ < bd_[0]: bd_ = (d_, (qx_, qz_, vx_ / math.sqrt(L2_), vz_ / math.sqrt(L2_)))
        if bd_[1] is None or bd_[0] > 40.0: continue
        qx_, qz_, dx_, dz_ = bd_[1]; ang_k = -math.atan2(dz_, dx_)
        if (math.sin(ang_k) * (qx_ - kx_) + math.cos(ang_k) * (qz_ - kz_)) < 0: ang_k += math.pi                             # el frente mira a la calle
        lm_parts += newsstand_kiosk(kx_, kz_, float(hf(kx_, kz_)), ang_k)
        lm_obst.append({"id": -5, "h": 3, "p": [[round(kx_ + 2.2 * math.cos(a2_ * math.pi / 4), 2), round(kz_ + 2.2 * math.sin(a2_ * math.pi / 4), 2)] for a2_ in range(9)]})
    if x0 <= ENCIERRO_C[0] < x1 and z0 <= ENCIERRO_C[1] < z1:
        # escultura del encierro en la isleta de la Plaza de España (fotos del usuario): jinete con garrocha delante de cuatro toros, en bronce oscuro,
        # sobre un redondel empedrado con verja baja y bolas de piedra
        ex_, ez_ = ENCIERRO_C; ge_ = float(hf(ex_, ez_)); BR = [74, 64, 54, 255]; HORN = [214, 204, 180, 255]
        if not roads.is_empty and roads.distance(Point(ex_, ez_)) < 7.5: print("  aviso: la escultura del encierro pisa la calzada", flush=True)
        lm_parts.append(cyl_at(ex_, ez_, ge_ - 0.3, ge_ + 0.18, 7.2, [206, 196, 176, 255], 32))
        for k_ in range(20):
            a_ = k_ * math.pi / 10
            lm_parts.append(dome_at(ex_ + math.cos(a_) * 7.7, ez_ + math.sin(a_) * 7.7, ge_, 0.36, 0.42, [216, 206, 184, 255]))
        for k_ in range(28):
            a_ = k_ * math.pi / 14
            lm_parts.append(box_at(ex_ + math.cos(a_) * 6.2, ez_ + math.sin(a_) * 6.2, ge_ + 0.18, ge_ + 1.1, 0.06, 0.06, 0, [26, 26, 26, 255]))
        lm_parts.append(cyl_at(ex_, ez_, ge_ + 1.04, ge_ + 1.1, 6.2, [26, 26, 26, 255], 28))
        lm_parts.append(cyl_at(ex_, ez_, ge_ + 1.0, ge_ + 1.16, 6.26, [206, 196, 176, 255], 28))   # tapa: deja solo el pasamanos a la vista
        hdx, hdz = 0.62, -0.78; yaw_ = math.atan2(-hdz, hdx)                                         # el grupo avanza hacia la puerta de la plaza de toros
        lx_, lz_ = hdz, -hdx
        lm_parts += rider_on_horse_at(ex_ + hdx * 3.0, ez_ + hdz * 3.0, ge_ + 0.18, yaw_, 1.0, BR)
        for k_, (fw, sw) in enumerate(((0.2, -1.5), (-1.6, 1.2), (-3.4, -0.9), (-4.6, 1.6))):
            lm_parts += bull_at(ex_ + hdx * fw + lx_ * sw, ez_ + hdz * fw + lz_ * sw, ge_ + 0.18, yaw_ + (0.12 if k_ % 2 else -0.1), 1.05, BR, HORN, k_ % 2)
        lm_obst.append({"id": -5, "h": 3, "p": [[round(ex_ + 6.4 * math.cos(a_ * math.pi / 8), 2), round(ez_ + 6.4 * math.sin(a_ * math.pi / 8), 2)] for a_ in range(17)]})
    if x0 <= STATUE_C[0] < x1 and z0 <= STATUE_C[1] < z1:
        lm_parts += statue_parts(STATUE_C[0], STATUE_C[1], float(hf(*STATUE_C)))
        lm_obst.append({"id": -5, "h": 3, "p": [[round(STATUE_C[0] + 1.8 * math.cos(a_ * math.pi / 4), 2), round(STATUE_C[1] + 1.8 * math.sin(a_ * math.pi / 4), 2)] for a_ in range(9)]})
        for tz_off_ in (-6.5, 6.5):                                                                                        # dos maceteros escalonados de flores a los lados de la estatua
            tcx_, tcz_ = STATUE_C[0], STATUE_C[1] + tz_off_
            if not roads.is_empty and roads.buffer(2.0).intersects(Point(tcx_, tcz_).buffer(1.6)):                         # el macetero (radio ~1,6 m) no puede pisar la calzada: se acerca a la estatua hasta salir de ella; si no hay sitio, se omite
                _okk = False
                for k_ in range(1, 9):
                    cx2_, cz2_ = STATUE_C[0] + (tcx_ - STATUE_C[0]) * (1 - k_ / 9.0), STATUE_C[1] + (tcz_ - STATUE_C[1]) * (1 - k_ / 9.0)
                    if not roads.buffer(2.0).intersects(Point(cx2_, cz2_).buffer(1.6)): tcx_, tcz_ = cx2_, cz2_; _okk = True; break
                if not _okk: continue
            lm_parts += topiary_parts(tcx_, tcz_, float(hf(tcx_, tcz_)))
            lm_obst.append({"id": -5, "h": 3, "p": [[round(tcx_ + 1.2 * math.cos(a_ * math.pi / 4), 2), round(tcz_ + 1.2 * math.sin(a_ * math.pi / 4), 2)] for a_ in range(9)]})
    if True:                                                                                                            # arbolado de parques y jardines (no sobre edificios ni sobre otros árboles)
        for pt_ in park_vegetation(parks_t.difference(unary_union(formal_geoms).buffer(1.0)) if formal_geoms else parks_t, x0, z0, x1, z1):   # los paseos de trazado formal llevan su propio arbolado
            if in_hill(pt_[0], pt_[1], hf): continue                                                                    # en los montes el arbolado sale de la ortofoto (pinar)
            q_ = Point(pt_[0], pt_[1])
            if bidx is not None and any(bshapes[k_].distance(q_) < 2.0 for k_ in bidx.query(q_.buffer(2.0))): continue
            if any(abs(pt_[0] - o_[0]) < 3.2 and abs(pt_[1] - o_[1]) < 3.2 for o_ in trees): continue
            trees.append(pt_)
    if True:                                                                                                            # monte, matorral, huertas y cementerios (sin suelo plano)
        for pt_ in wild_vegetation(wild_t, x0, z0, x1, z1):
            if in_hill(pt_[0], pt_[1], hf): continue
            q_ = Point(pt_[0], pt_[1])
            if bidx is not None and any(bshapes[k_].distance(q_) < 2.0 for k_ in bidx.query(q_.buffer(2.0))): continue
            if any(abs(pt_[0] - o_[0]) < 3.2 and abs(pt_[1] - o_[1]) < 3.2 for o_ in trees): continue
            trees.append(pt_)
    _osrc = f"{D}ortho_t/{tx}_{tz}.jpg"
    if os.path.exists(_osrc) and any(x0 - r_ < c_[0] < x1 + r_ and z0 - r_ < c_[1] < z1 + r_ for c_, r_, _ in HILLS):     # pinar de los montes sacado de la ortofoto
        try:
            from PIL import Image
            _img = np.asarray(Image.open(_osrc).convert("RGB")).astype(np.float32)
            _wl = [LineString([P(q_) for q_ in e_["geometry"]]) for e_ in ways(gather(tx, tz, "barrier")) if len(e_["geometry"]) >= 2]
            _wu = unary_union(_wl).buffer(2.6) if _wl else None
            if _wu is not None: shapely.prepare(_wu)
            _cell = {}
            for o_ in trees: _cell.setdefault((int(o_[0] // 4), int(o_[1] // 4)), []).append(o_)
            for pt_ in ortho_pines(_img, (x0, z0, x1, z1), hf):
                q_ = Point(pt_[0], pt_[1]); ci_, cj_ = int(pt_[0] // 4), int(pt_[1] // 4)
                if any(abs(pt_[0] - o_[0]) < 3.4 and abs(pt_[1] - o_[1]) < 3.4 for a_ in (-1, 0, 1) for b_ in (-1, 0, 1) for o_ in _cell.get((ci_ + a_, cj_ + b_), ())): continue
                if _wu is not None and _wu.contains(q_): continue
                if bidx is not None and any(bshapes[k_].distance(q_) < 2.0 for k_ in bidx.query(q_.buffer(2.0))): continue
                trees.append(pt_); _cell.setdefault((ci_, cj_), []).append(pt_)
        except Exception as ex_:
            print("pinar:", tx, tz, repr(ex_), flush=True)
    def _bdist(q_, r_):                                                                                               # distancia al edificio más cercano (hasta r_)
        if bidx is None: return 99.0
        return min([bshapes[k_].distance(q_) for k_ in bidx.query(q_.buffer(r_))] or [99.0])
    for ln_ in setas_lines:                                                                                           # calle de las setas: una cada ~16 m, alternando a un lado y otro del eje
        L_ = LineString(ln_); d_ = 8.0; k_ = 0
        while d_ < L_.length - 4:
            p_ = L_.interpolate(d_); p2_ = L_.interpolate(min(L_.length, d_ + 1.0)); dx_, dz_ = p2_.x - p_.x, p2_.y - p_.y; l_ = math.hypot(dx_, dz_) or 1
            sd_ = 1.1 if k_ % 2 else -1.1; sx_, sz_ = p_.x - dz_ / l_ * sd_, p_.y + dx_ / l_ * sd_
            H_ = (3.2, 4.6, 2.7, 5.4, 3.8, 3.0)[k_ % 6]; R_ = (1.9, 2.4, 1.5, 2.7, 2.1, 1.7)[k_ % 6]
            q_ = Point(sx_, sz_); bd_ = _bdist(q_, R_ + 1)
            if x0 <= sx_ < x1 and z0 <= sz_ < z1 and bd_ > 1.6:
                R_ = min(R_, bd_ - 0.3)
                lm_parts += seta_parts(sx_, sz_, float(hf(sx_, sz_)) + 0.12, H_, R_, snail=(k_ == 3))
                rs_ = max(0.32, R_ * 0.22) * 1.35
                lm_obst.append({"id": -5, "h": 3, "p": [[round(sx_ + rs_ * math.cos(a_ * math.pi / 4), 2), round(sz_ + rs_ * math.sin(a_ * math.pi / 4), 2)] for a_ in range(9)]})
            d_ += 16.0; k_ += 1
    if bidx is not None:
        for r_ in road_lines:                                                                                         # Maisonnave: maceteros de piedra con árbol cada ~18 m en ambas aceras
            if (r_.get("nm") or "") not in PLANTER_STREETS: continue
            L_ = LineString(r_["p"]); off_ = r_["w"] / 2 + 2.6; d_ = 9.0
            while d_ < L_.length - 3:
                p_ = L_.interpolate(d_); p2_ = L_.interpolate(min(L_.length, d_ + 1.0)); dx_, dz_ = p2_.x - p_.x, p2_.y - p_.y; l_ = math.hypot(dx_, dz_) or 1
                for sd_ in (1, -1):
                    sx_, sz_ = p_.x - dz_ / l_ * off_ * sd_, p_.y + dx_ / l_ * off_ * sd_; q_ = Point(sx_, sz_)
                    if not (x0 <= sx_ < x1 and z0 <= sz_ < z1): continue
                    if not walk_t.contains(q_.buffer(1.3)) or _bdist(q_, 3.0) < 2.6: continue
                    if any(abs(sx_ - o_[0]) < 3.5 and abs(sz_ - o_[1]) < 3.5 for o_ in trees): continue
                    lm_parts += planter_parts(sx_, sz_, float(hf(sx_, sz_)) + 0.12, math.atan2(-dz_, dx_))
                    trees.append([round(sx_, 2), round(sz_, 2), 0])
                    lm_obst.append({"id": -5, "h": 1, "p": [[round(sx_ + 1.6 * math.cos(a_ * math.pi / 4 + 0.39), 2), round(sz_ + 1.6 * math.sin(a_ * math.pi / 4 + 0.39), 2)] for a_ in range(9)]})
                d_ += 18.0
    if bidx is not None:
        trees += street_trees(road_lines, walk_t, trees, bshapes, bidx, x0, z0, x1, z1)
        lamps += street_lamps(road_lines, walk_t, trees, bshapes, bidx, lamps, x0, z0, x1, z1)
        parked, park_obst = parked_cars(road_lines, roads_t, bshapes, bidx, x0, z0, x1, z1)
    # bajo la copa de un árbol monumental no caben otros árboles (los del relleno de parques o la alineación de la calle quedaban dentro de su tronco
    # o atravesando la copa); tampoco el nodo duplicado del mismo árbol (el «Ficus de Benalúa» está dos veces en OSM)
    _mons = [t_ for t_ in trees if len(t_) > 3 and t_[2] == 0]
    if _mons:
        trees = [t_ for t_ in trees if (len(t_) > 3 and t_[2] == 0) or all(math.hypot(t_[0] - m_[0], t_[1] - m_[1]) > max(m_[3] * 0.3, m_[5] * 0.5 + 1.5) for m_ in _mons)]
    # nada sobre la huella de un túnel (árboles, farolas, coches aparcados y sus colisionadores): si no, salen palmeras dentro de la trinchera y el coche choca con troncos invisibles
    # y tampoco bajo ni dentro de la huella de un puente o rampa (tablero elevado / bajada al túnel): el tronco atravesaba la calzada de arriba y se juntaban árboles de la vía de abajo con la de arriba
    _dfu = None
    _dfp = [LineString(d_["pts"]).buffer(d_["w"] / 2 + 1.6) for d_ in deck_ways if len(d_["pts"]) >= 2]
    if _dfp:
        _dfu = unary_union(_dfp); shapely.prepare(_dfu)
        trees = [t_ for t_ in trees if not _dfu.contains(Point(t_[0], t_[1]))]
        lamps = [l_ for l_ in lamps if not _dfu.contains(Point(l_[0], l_[1]))]
        _kp = [i_ for i_, p_ in enumerate(parked) if not _dfu.intersects(Point(p_[0], p_[1]))]              # coches aparcados bajo la rampa: su colisión (2D) paraba al coche sobre el tablero
        parked = [parked[i_] for i_ in _kp]
        park_obst = [o_ for o_ in park_obst if not _dfu.intersects(Point(sum(q_[0] for q_ in o_["p"]) / len(o_["p"]), sum(q_[1] for q_ in o_["p"]) / len(o_["p"])))]
    _tz = dk.get("tunnel_zone")
    if _tz is not None and not _tz.is_empty:
        shapely.prepare(_tz)
        trees = [t_ for t_ in trees if not _tz.contains(Point(t_[0], t_[1]))]
        lamps = [l_ for l_ in lamps if not _tz.contains(Point(l_[0], l_[1]))]
        _keep = [i_ for i_, p_ in enumerate(parked) if not _tz.contains(Point(p_[0], p_[1]))]
        parked = [parked[i_] for i_ in _keep]
        park_obst = [o_ for o_ in park_obst if not _tz.contains(Point(sum(q_[0] for q_ in o_["p"]) / len(o_["p"]), sum(q_[1] for q_ in o_["p"]) / len(o_["p"])))]
    # ningún árbol sobre la calzada (palmeras de la Explanada / de parques que se salen al asfalto, p. ej. Calle Jovellanos)
    if not roads_t.is_empty:
        shapely.prepare(roads_t)
        trees = [t_ for t_ in trees if not roads_t.contains(Point(t_[0], t_[1]))]
    # --- muros de contención de piedra seca (Av. Jaume II, lateral del castillo): del lado de la ladera, a ~1,7 m del bordillo ---
    STONE =([198, 170, 122, 255], [170, 144, 102, 255], [214, 188, 142, 255], [150, 128, 92, 255], [184, 158, 114, 255], [222, 198, 154, 255], [160, 138, 100, 255])
    wall_roads = [r_ for r_ in road_lines if any(k_ in (r_.get("nm") or "") for k_ in WALL_STREETS)]
    for r in wall_roads:
        pw = r["p"]; off = r["w"] / 2 + 1.7
        for i in range(len(pw) - 1):
            ax_, az_ = pw[i]; bx_, bz_ = pw[i + 1]; L_ = math.hypot(bx_ - ax_, bz_ - az_)
            if L_ < 0.5: continue
            fx_, fz_ = (bx_ - ax_) / L_, (bz_ - az_) / L_; nx_, nz_ = -fz_, fx_
            nb = max(1, int(L_ // 1.6))
            for k_ in range(nb):
                t0, t1 = k_ / nb, (k_ + 1) / nb
                for sd in (1, -1):
                    cxm, czm = ax_ + (bx_ - ax_) * (t0 + t1) / 2, az_ + (bz_ - az_) * (t0 + t1) / 2
                    hr_ = float(hf(cxm, czm))
                    vcx, vcz = CASTLE_GUESS[0] - cxm, CASTLE_GUESS[1] - czm                                                       # la ladera es el lado del castillo
                    if math.hypot(vcx, vcz) > 650.0 or (vcx * nx_ + vcz * nz_) * sd <= 0: continue
                    dfound = off
                    p0 = (ax_ + (bx_ - ax_) * t0 + nx_ * dfound * sd, az_ + (bz_ - az_) * t0 + nz_ * dfound * sd)
                    p1 = (ax_ + (bx_ - ax_) * t1 + nx_ * dfound * sd, az_ + (bz_ - az_) * t1 + nz_ * dfound * sd)
                    mx_, mz_ = (p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2
                    if not (x0 <= mx_ < x1 and z0 <= mz_ < z1): continue
                    # nunca en la mediana: si la otra calzada de la avenida queda entre este punto y la ladera (o pegada), el muro sobra
                    if any(o_ is not r and any(math.hypot(mx_ - o_["p"][m_][0], mz_ - o_["p"][m_][1]) < o_["w"] / 2 + 6.0 or _seg_dist(mx_, mz_, o_["p"][m_], o_["p"][m_ + 1]) < o_["w"] / 2 + 6.0 for m_ in range(len(o_["p"]) - 1)) for o_ in wall_roads): continue
                    zn_ = int(hashlib.md5(f"zn{r['id']}_{i}_{k_ // 12}".encode()).hexdigest()[:4], 16) % 5
                    if zn_ < 2:                                                                                                       # zona de arbolado en la ladera (ficus) en lugar de muro
                        if k_ % 3 == 0 and (roads_t.is_empty or roads_t.distance(Point(mx_ + nx_ * sd * 2.0, mz_ + nz_ * sd * 2.0)) > 1.0): trees.append([round(mx_ + nx_ * sd * 2.4, 2), round(mz_ + nz_ * sd * 2.4, 2), 0])
                        continue
                    hw_ = 3.0; g0 = float(hf(p0[0], p0[1])) - 0.4; g1 = float(hf(p1[0], p1[1])) - 0.4
                    top_ = hr_ + hw_ - 0.4; nn_ = (-nx_ * sd, 0.0, -nz_ * sd)
                    det.quad([(p0[0], g0, p0[1]), (p1[0], g1, p1[1]), (p1[0], top_, p1[1]), (p0[0], top_, p0[1])], nn_, [84, 78, 68, 255])          # llagas oscuras al fondo
                    rows_ = max(4, int(round((top_ - min(g0, g1)) / 0.5)))
                    for j_ in range(rows_):                                                                                                       # sillares de tamaño irregular con las hiladas a tresbolillo
                        f0, f1 = (j_ + 0.05) / rows_, (j_ + 0.95) / rows_
                        hj_ = int(hashlib.md5(f"w{round(mx_ * 3)}_{round(mz_ * 3)}_{j_}".encode()).hexdigest()[:8], 16)
                        cut_ = 0.28 + ((hj_ % 100) / 100.0) * 0.44 if j_ % 2 == 0 else 0.72 - ((hj_ % 100) / 100.0) * 0.44
                        for bi_, (ua, ub) in enumerate(((0.012, cut_ - 0.012), (cut_ + 0.012, 0.988))):
                            hb_ = (hj_ >> (4 + bi_ * 3)) % 97
                            ox_, oz_ = -nx_ * sd * 0.04, -nz_ * sd * 0.04
                            ya0, yb0 = g0 + (g1 - g0) * ua, g0 + (g1 - g0) * ub
                            xa_, za_ = p0[0] + (p1[0] - p0[0]) * ua + ox_, p0[1] + (p1[1] - p0[1]) * ua + oz_
                            xb_, zb_ = p0[0] + (p1[0] - p0[0]) * ub + ox_, p0[1] + (p1[1] - p0[1]) * ub + oz_
                            det.quad([(xa_, ya0 + (top_ - ya0) * f0, za_), (xb_, yb0 + (top_ - yb0) * f0, zb_), (xb_, yb0 + (top_ - yb0) * f1, zb_), (xa_, ya0 + (top_ - ya0) * f1, za_)],
                                     nn_, STONE[hb_ % len(STONE)])
                    det.quad([(p0[0], hr_ + hw_ - 0.4, p0[1]), (p1[0], hr_ + hw_ - 0.4, p1[1]), (p1[0] + nx_ * 0.5 * sd, hr_ + hw_ - 0.4, p1[1] + nz_ * 0.5 * sd), (p0[0] + nx_ * 0.5 * sd, hr_ + hw_ - 0.4, p0[1] + nz_ * 0.5 * sd)],
                             (0.0, 1.0, 0.0), [206, 192, 164, 255])                                                       # coronación
    # --- Av. de Dénia entre la pasarela y la Cepsa La Goteta (foto del usuario desde la pasarela): muro alto de mampostería ocre en el lado sureste,
    # al borde de la acera de la calzada exterior y de la vía de servicio de la gasolinera ---
    DEN_A, DEN_B = (752.0, -1266.0), (828.0, -1340.0)
    for r in road_lines:
        if r.get("id") not in (87352500, 838624429): continue
        pw = r["p"]; off = r["w"] / 2 + 1.6
        for i in range(len(pw) - 1):
            ax_, az_ = pw[i]; bx_, bz_ = pw[i + 1]; L_ = math.hypot(bx_ - ax_, bz_ - az_)
            if L_ < 0.5: continue
            fx_, fz_ = (bx_ - ax_) / L_, (bz_ - az_) / L_; nx_, nz_ = -fz_, fx_
            sd = 1 if nx_ + nz_ > 0 else -1                                                                                  # lado sureste (+x, +z)
            nb = max(1, int(L_ // 1.6))
            for k_ in range(nb):
                t0, t1 = k_ / nb, (k_ + 1) / nb
                cxm, czm = ax_ + (bx_ - ax_) * (t0 + t1) / 2, az_ + (bz_ - az_) * (t0 + t1) / 2
                p0 = (ax_ + (bx_ - ax_) * t0 + nx_ * off * sd, az_ + (bz_ - az_) * t0 + nz_ * off * sd)
                p1 = (ax_ + (bx_ - ax_) * t1 + nx_ * off * sd, az_ + (bz_ - az_) * t1 + nz_ * off * sd)
                mx_, mz_ = (p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2
                if not (x0 <= mx_ < x1 and z0 <= mz_ < z1): continue
                abx_, abz_ = DEN_B[0] - DEN_A[0], DEN_B[1] - DEN_A[1]
                tt_ = ((mx_ - DEN_A[0]) * abx_ + (mz_ - DEN_A[1]) * abz_) / (abx_ * abx_ + abz_ * abz_)
                if not (0.0 <= tt_ <= 1.0): continue
                hr_ = float(hf(cxm, czm)); g0 = float(hf(p0[0], p0[1])) - 0.4; g1 = float(hf(p1[0], p1[1])) - 0.4
                top_ = hr_ + 4.2; nn_ = (-nx_ * sd, 0.0, -nz_ * sd)
                det.quad([(p0[0], g0, p0[1]), (p1[0], g1, p1[1]), (p1[0], top_, p1[1]), (p0[0], top_, p0[1])], nn_, [84, 78, 68, 255])          # llagas oscuras al fondo
                rows_ = max(4, int(round((top_ - min(g0, g1)) / 0.5)))
                for j_ in range(rows_):
                    f0, f1 = (j_ + 0.05) / rows_, (j_ + 0.95) / rows_
                    hj_ = int(hashlib.md5(f"d{round(mx_ * 3)}_{round(mz_ * 3)}_{j_}".encode()).hexdigest()[:8], 16)
                    cut_ = 0.28 + ((hj_ % 100) / 100.0) * 0.44 if j_ % 2 == 0 else 0.72 - ((hj_ % 100) / 100.0) * 0.44
                    for bi_, (ua, ub) in enumerate(((0.012, cut_ - 0.012), (cut_ + 0.012, 0.988))):
                        hb_ = (hj_ >> (4 + bi_ * 3)) % 97
                        ox_, oz_ = -nx_ * sd * 0.04, -nz_ * sd * 0.04
                        ya0, yb0 = g0 + (g1 - g0) * ua, g0 + (g1 - g0) * ub
                        xa_, za_ = p0[0] + (p1[0] - p0[0]) * ua + ox_, p0[1] + (p1[1] - p0[1]) * ua + oz_
                        xb_, zb_ = p0[0] + (p1[0] - p0[0]) * ub + ox_, p0[1] + (p1[1] - p0[1]) * ub + oz_
                        det.quad([(xa_, ya0 + (top_ - ya0) * f0, za_), (xb_, yb0 + (top_ - yb0) * f0, zb_), (xb_, yb0 + (top_ - yb0) * f1, zb_), (xa_, ya0 + (top_ - ya0) * f1, za_)],
                                 nn_, STONE[hb_ % len(STONE)])
                det.quad([(p0[0], top_, p0[1]), (p1[0], top_, p1[1]), (p1[0] + nx_ * 0.5 * sd, top_, p1[1] + nz_ * 0.5 * sd), (p0[0] + nx_ * 0.5 * sd, top_, p0[1] + nz_ * 0.5 * sd)],
                         (0.0, 1.0, 0.0), [206, 192, 164, 255])                                                           # coronación
                det.quad([(p1[0] + nx_ * 0.5 * sd, top_, p1[1] + nz_ * 0.5 * sd), (p0[0] + nx_ * 0.5 * sd, top_, p0[1] + nz_ * 0.5 * sd), (p0[0] + nx_ * 0.5 * sd, g0, p0[1] + nz_ * 0.5 * sd), (p1[0] + nx_ * 0.5 * sd, g1, p1[1] + nz_ * 0.5 * sd)],
                         (nx_ * sd, 0.0, nz_ * sd), [150, 128, 92, 255])                                                  # trasdós (por si el relieve queda por debajo)
                if k_ % 4 == 1: trees.append([round(mx_ + nx_ * sd * 2.2, 2), round(mz_ + nz_ * sd * 2.2, 2), 0])           # matorral sobre el muro
    # --- Av. de Villajoyosa bajo la cantera (referencias: capturas de Street View del usuario): muro bajo de piedra irregular al pie del talud con postes naranja sobre él,
    # y en el lado del mar un murete color arena con barandilla blanca. El talud solo se reconoce por el relieve: ≥ 6 m de subida a 12 m del bordillo. ---
    VJ_STONE = ([150, 140, 130, 255], [132, 124, 116, 255], [166, 154, 142, 255], [118, 110, 102, 255], [158, 146, 134, 255], [140, 132, 122, 255])
    vj_parts = []
    vj_roads = [r_ for r_ in road_lines if "Vila Joiosa" in (r_.get("nm") or "") and r_["k"] in ("secondary", "primary")]
    for r in vj_roads:
        pw = r["p"]
        for i in range(len(pw) - 1):
            ax_, az_ = pw[i]; bx_, bz_ = pw[i + 1]; L_ = math.hypot(bx_ - ax_, bz_ - az_)
            if L_ < 0.5: continue
            fx_, fz_ = (bx_ - ax_) / L_, (bz_ - az_) / L_; nx_, nz_ = -fz_, fx_
            nb = max(1, int(L_ // 1.8))
            for k_ in range(nb):
                t0, t1 = k_ / nb, (k_ + 1) / nb; tm = (t0 + t1) / 2
                cxm, czm = ax_ + (bx_ - ax_) * tm, az_ + (bz_ - az_) * tm
                if not (x0 <= cxm < x1 and z0 <= czm < z1): continue
                hr_ = float(hf(cxm, czm))
                for sd in (1, -1):
                    # ¿otra calzada de la avenida entre este punto y el borde (o pegada)? entonces no es el borde de esta calzada
                    off = r["w"] / 2 + 1.5
                    q0 = (ax_ + (bx_ - ax_) * t0 + nx_ * off * sd, az_ + (bz_ - az_) * t0 + nz_ * off * sd)
                    q1 = (ax_ + (bx_ - ax_) * t1 + nx_ * off * sd, az_ + (bz_ - az_) * t1 + nz_ * off * sd)
                    mx_, mz_ = (q0[0] + q1[0]) / 2, (q0[1] + q1[1]) / 2
                    if any(o_ is not r and any(_seg_dist(mx_ + nx_ * sd * d_, mz_ + nz_ * sd * d_, o_["p"][m_], o_["p"][m_ + 1]) < o_["w"] / 2 + 2.0 for m_ in range(len(o_["p"]) - 1)) for o_ in vj_roads for d_ in (0.0, 5.0, 10.0)): continue
                    rise = float(hf(mx_ + nx_ * sd * 12.0, mz_ + nz_ * sd * 12.0)) - hr_
                    if rise >= 6.0:                                                                                                    # lado del talud: muro de piedra con postes
                        g0 = float(hf(q0[0], q0[1])) - 0.3; g1 = float(hf(q1[0], q1[1])) - 0.3; top_ = hr_ + 2.4; nn_ = (-nx_ * sd, 0.0, -nz_ * sd)
                        det.quad([(q0[0], g0, q0[1]), (q1[0], g1, q1[1]), (q1[0], top_, q1[1]), (q0[0], top_, q0[1])], nn_, [78, 72, 66, 255])
                        rows_ = max(4, int(round((top_ - min(g0, g1)) / 0.45)))
                        for j_ in range(rows_):
                            f0, f1 = (j_ + 0.06) / rows_, (j_ + 0.94) / rows_
                            hj_ = int(hashlib.md5(f"v{round(mx_ * 3)}_{round(mz_ * 3)}_{j_}".encode()).hexdigest()[:8], 16)
                            cut_ = 0.25 + ((hj_ % 100) / 100.0) * 0.5
                            for bi_, (ua, ub) in enumerate(((0.015, cut_ - 0.015), (cut_ + 0.015, 0.985))):
                                hb_ = (hj_ >> (4 + bi_ * 3)) % 97; ox_, oz_ = -nx_ * sd * 0.04, -nz_ * sd * 0.04
                                ya0, yb0 = g0 + (g1 - g0) * ua, g0 + (g1 - g0) * ub
                                xa_, za_ = q0[0] + (q1[0] - q0[0]) * ua + ox_, q0[1] + (q1[1] - q0[1]) * ua + oz_
                                xb_, zb_ = q0[0] + (q1[0] - q0[0]) * ub + ox_, q0[1] + (q1[1] - q0[1]) * ub + oz_
                                det.quad([(xa_, ya0 + (top_ - ya0) * f0, za_), (xb_, yb0 + (top_ - yb0) * f0, zb_), (xb_, yb0 + (top_ - yb0) * f1, zb_), (xa_, ya0 + (top_ - ya0) * f1, za_)], nn_, VJ_STONE[hb_ % len(VJ_STONE)])
                        det.quad([(q0[0], top_, q0[1]), (q1[0], top_, q1[1]), (q1[0] + nx_ * 0.5 * sd, top_, q1[1] + nz_ * 0.5 * sd), (q0[0] + nx_ * 0.5 * sd, top_, q0[1] + nz_ * 0.5 * sd)], (0.0, 1.0, 0.0), [168, 156, 140, 255])
                        if k_ % 2 == 0:                                                                                                  # postes naranja (cada ~3,6 m) sobre el muro
                            px_, pz_ = mx_ + nx_ * sd * 0.25, mz_ + nz_ * sd * 0.25
                            vj_parts.append(box_at(px_, pz_, top_, top_ + 2.6, 0.26, 0.26, -math.atan2(fz_, fx_), hexrgb(0xb8582c)))
                    elif rise <= -3.0:                                                                                                   # lado del mar: murete arena + barandilla blanca al borde de la acera
                        d2 = r["w"] / 2 + 8.2
                        bx0 = ax_ + (bx_ - ax_) * tm + nx_ * d2 * sd; bz0 = az_ + (bz_ - az_) * tm + nz_ * d2 * sd
                        gb = float(hf(bx0, bz0))
                        vj_parts.append(box_at(bx0, bz0, gb - 0.4, gb + 1.0, L_ / nb + 0.05, 0.4, -math.atan2(fz_, fx_), hexrgb(0xe0b98a)))               # murete
                        vj_parts.append(box_at(bx0, bz0, gb + 1.0, gb + 1.08, L_ / nb + 0.05, 0.06, -math.atan2(fz_, fx_), hexrgb(0xf2f2f0)))             # pasamanos
                        if k_ % 2 == 0: vj_parts.append(box_at(bx0, bz0, gb + 1.0, gb + 1.55, 0.05, 0.05, -math.atan2(fz_, fx_), hexrgb(0xf2f2f0)))        # montante
                        vj_parts.append(box_at(bx0, bz0, gb + 1.35, gb + 1.41, L_ / nb + 0.05, 0.04, -math.atan2(fz_, fx_), hexrgb(0xf2f2f0)))           # barra alta
    if vj_parts: det.add_parts(vj_parts)
    # --- Av. Jovellanos / Jaume II: mediana con jardinera de hormigón y seto; en la playa del Postiguet, barrera de hormigón junto al tranvía, seto y barandilla azul ---
    jov_obst = []; jparts = []
    fam_roads = [r_ for r_ in road_lines if any(k_ in (r_.get("nm") or "") for k_ in ("Jovellanos", "Jaume II", "Jaime II")) and r_["k"] in ("primary", "secondary")]

    def _near_pt(px, pz, pl):
        best = (1e9, None, None)
        for m_ in range(len(pl) - 1):
            a_, b_ = pl[m_], pl[m_ + 1]; vx, vz = b_[0] - a_[0], b_[1] - a_[1]; L2 = vx * vx + vz * vz
            if L2 < 1e-6: continue
            t_ = max(0.0, min(1.0, ((px - a_[0]) * vx + (pz - a_[1]) * vz) / L2)); qx, qz = a_[0] + vx * t_, a_[1] + vz * t_
            d_ = math.hypot(px - qx, pz - qz)
            if d_ < best[0]: best = (d_, (qx, qz), (vx / math.sqrt(L2), vz / math.sqrt(L2)))
        return best

    def _jbox(cx, cz, dx, dz, y0, y1, ln, wd, col): jparts.append(box_at(cx, cz, y0, y1, ln, wd, -math.atan2(dz, dx), hexrgb(col)))

    def _jobst(cx, cz, dx, dz, ln, wd, h):
        if _dfu is not None and _dfu.intersects(Point(cx, cz)): return                                    # nunca colisión de mobiliario sobre un tablero de puente/rampa
        nx2, nz2 = -dz, dx
        jov_obst.append({"id": 0, "h": h, "p": [[round(cx + dx * a * ln / 2 + nx2 * b * wd / 2, 2), round(cz + dz * a * ln / 2 + nz2 * b * wd / 2, 2)] for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1), (-1, -1))]})

    med_taken = {}
    for r in fam_roads:                                                                                    # mediana: jardinera blanca con seto entre las dos calzadas
        pw = r["p"]
        for i in range(len(pw) - 1):
            ax_, az_ = pw[i]; bx_, bz_ = pw[i + 1]; L_ = math.hypot(bx_ - ax_, bz_ - az_)
            if L_ < 1.0: continue
            fx_, fz_ = (bx_ - ax_) / L_, (bz_ - az_) / L_
            nb = max(1, int(L_ // 3.0))
            for k_ in range(nb):
                t_ = (k_ + 0.5) / nb; mx_, mz_ = ax_ + (bx_ - ax_) * t_, az_ + (bz_ - az_) * t_
                if not (x0 <= mx_ < x1 and z0 <= mz_ < z1): continue
                for o_ in fam_roads:
                    if o_ is r or o_["id"] < r["id"]: continue
                    d_, q_, dir_ = _near_pt(mx_, mz_, o_["p"])
                    if q_ is None or d_ > 16.0 or d_ < 2.0 or abs(dir_[0] * fx_ + dir_[1] * fz_) < 0.9: continue
                    if r["ow"] and o_["ow"]:                                                                                       # solo entre calzadas de sentido contrario (no entre carriles del mismo sentido ni ramales)
                        sr = -1.0 if r["rv"] else 1.0; so = -1.0 if o_["rv"] else 1.0
                        if (dir_[0] * fx_ + dir_[1] * fz_) * sr * so > -0.3: continue
                    mk = (round((mx_ + q_[0]) / 5.0), round((mz_ + q_[1]) / 5.0))
                    pair = (r["id"], o_["id"])
                    if any(med_taken.get((mk[0] + da, mk[1] + db), pair) != pair for da in (-1, 0, 1) for db in (-1, 0, 1)): continue      # otra pareja de calzadas ya puso su jardinera aquí: no duplicar
                    med_taken[mk] = pair
                    gap = d_ - r["w"] / 2 - o_["w"] / 2; wd_ = max(0.7, min(1.6, gap - 0.3))
                    cx_, cz_ = (mx_ + q_[0]) / 2, (mz_ + q_[1]) / 2; gy_ = float(hf(cx_, cz_)); ln_ = L_ / nb
                    if _dfu is not None and _dfu.intersects(Point(cx_, cz_)): continue                                              # entre una rampa de puente y la calle de abajo no va jardinera: su colisión (2D) paraba al coche sobre el tablero
                    _jbox(cx_, cz_, fx_, fz_, gy_, gy_ + 0.55, ln_ + 0.05, wd_, 0xe6e3da)
                    _jbox(cx_, cz_, fx_, fz_, gy_ + 0.55, gy_ + 1.1, ln_ - 0.15, wd_ * 0.7, 0x2f5f2f)
                    _jobst(cx_, cz_, fx_, fz_, ln_, wd_, 1.3)
                    break
    if os.path.exists("public/world/tram.json"):                                                           # Postiguet: plataforma del tranvía entre la calzada y la playa
        for ch in json.load(open("public/world/tram.json", encoding="utf-8"))["chains"]:
            for i in range(len(ch["t"])):
                if ch["t"][i]: continue
                ax_, az_ = ch["p"][i]; bx_, bz_ = ch["p"][i + 1]; L_ = math.hypot(bx_ - ax_, bz_ - az_)
                if L_ < 1.0 or not (430 < ax_ < 790 and -710 < az_ < -350): continue
                fx_, fz_ = (bx_ - ax_) / L_, (bz_ - az_) / L_; nx_, nz_ = -fz_, fx_
                nb = max(1, int(L_ // 2.0))
                for k_ in range(nb):
                    t_ = (k_ + 0.5) / nb; mx_, mz_ = ax_ + (bx_ - ax_) * t_, az_ + (bz_ - az_) * t_
                    if not (x0 <= mx_ < x1 and z0 <= mz_ < z1): continue
                    d_, q_, dir_ = min((_near_pt(mx_, mz_, o_["p"]) for o_ in fam_roads), key=lambda v_: v_[0], default=(1e9, None, None))
                    if q_ is None or d_ > 22.0 or abs(dir_[0] * fx_ + dir_[1] * fz_) < 0.85: continue
                    s_ = 1.0 if (q_[0] - mx_) * nx_ + (q_[1] - mz_) * nz_ > 0 else -1.0                    # lado de la calzada
                    ln_ = L_ / nb; hh_ = int(hashlib.md5(f"jv{round(mx_ * 2)}_{round(mz_ * 2)}".encode()).hexdigest()[:6], 16)
                    bx2, bz2 = mx_ + nx_ * s_ * 2.7, mz_ + nz_ * s_ * 2.7                                      # barrera de hormigón entre calzada y tranvía
                    gb_ = float(hf(bx2, bz2))
                    _jbox(bx2, bz2, fx_, fz_, gb_, gb_ + 0.85, ln_ + 0.04, 0.46, 0xd6d3c9); _jobst(bx2, bz2, fx_, fz_, ln_, 0.46, 0.9)
                    hx_, hz_ = mx_ - nx_ * s_ * 3.7, mz_ - nz_ * s_ * 3.7; rx_, rz_ = mx_ - nx_ * s_ * 5.5, mz_ - nz_ * s_ * 5.5
                    pt_h = Point(hx_, hz_)
                    if (roads_t.is_empty or roads_t.distance(pt_h) > 1.5) and not (bidx is not None and any(bshapes[k2_].distance(pt_h) < 1.5 for k2_ in bidx.query(pt_h.buffer(1.5)))):
                        gh_ = float(hf(hx_, hz_))
                        if hh_ % 7 == 1: trees.append([round(hx_, 2), round(hz_, 2), 0])                                                      # plataneros del paseo
                        if hh_ % 9 != 0:
                            _jbox(hx_, hz_, fx_, fz_, gh_, gh_ + 0.4 + (hh_ % 5) * 0.12, ln_ + 0.02, 1.5, 0x2c5a2c)                            # seto
                        gr_ = float(hf(rx_, rz_))
                        _jbox(rx_, rz_, fx_, fz_, gr_ + 0.92, gr_ + 1.0, ln_ + 0.02, 0.07, 0x1a4f9e)                                        # barandilla azul: pasamanos, travesaño y poste
                        _jbox(rx_, rz_, fx_, fz_, gr_ + 0.45, gr_ + 0.5, ln_ + 0.02, 0.05, 0x1a4f9e)
                        if k_ % 2 == 0: _jbox(rx_, rz_, fx_, fz_, gr_, gr_ + 1.0, 0.07, 0.07, 0x1a4f9e)
    # vallado del tranvía en superficie (resto de la red): barandilla metálica a ambos lados de la plataforma, con colisión para que el coche no entre en la vía.
    # No se pone sobre la calzada (cruces a nivel), ni dentro de edificios, ni entre dos vías paralelas.
    if os.path.exists("public/world/tram.json"):
        _tj = json.load(open("public/world/tram.json", encoding="utf-8"))["chains"]
        _tsegs = []
        for ch in _tj:
            for i in range(len(ch["t"])):
                if ch["t"][i]: continue
                (ax_, az_), (bx_, bz_) = ch["p"][i], ch["p"][i + 1]
                if max(ax_, bx_) < x0 - 6 or min(ax_, bx_) > x1 + 6 or max(az_, bz_) < z0 - 6 or min(az_, bz_) > z1 + 6: continue
                _tsegs.append((ch, i))
        if _tsegs:
            _tl = [LineString([ch["p"][i], ch["p"][i + 1]]) for ch, i in _tsegs]
            _ttree = STRtree(_tl)
            for si_, (ch, i) in enumerate(_tsegs):
                ax_, az_ = ch["p"][i]; bx_, bz_ = ch["p"][i + 1]; L_ = math.hypot(bx_ - ax_, bz_ - az_)
                if L_ < 1.0 or (430 < ax_ < 790 and -710 < az_ < -350): continue                                   # el Postiguet ya tiene su barrera propia
                fx_, fz_ = (bx_ - ax_) / L_, (bz_ - az_) / L_; nx_, nz_ = -fz_, fx_
                nb = max(1, int(L_ // 3.0)); ln_ = L_ / nb
                for k_ in range(nb):
                    t_ = (k_ + 0.5) / nb; mx_, mz_ = ax_ + (bx_ - ax_) * t_, az_ + (bz_ - az_) * t_
                    for s_ in (-1.0, 1.0):
                        qx_, qz_ = mx_ + nx_ * s_ * 2.5, mz_ + nz_ * s_ * 2.5
                        if not (x0 <= qx_ < x1 and z0 <= qz_ < z1): continue
                        pt_ = Point(qx_, qz_)
                        if not roads_t.is_empty and roads_t.distance(pt_) < 0.8: continue
                        if _dfu is not None and _dfu.intersects(pt_): continue                                            # bajo un puente/rampa no hay vallado: su colisión (2D) paraba al coche sobre el tablero
                        if any(j_ != si_ and _tl[j_].distance(pt_) < 2.3 for j_ in _ttree.query(pt_.buffer(2.3))): continue
                        if bidx is not None and any(bshapes[k2_].distance(pt_) < 1.2 for k2_ in bidx.query(pt_.buffer(1.2))): continue
                        gq_ = float(hf(qx_, qz_))
                        _jbox(qx_, qz_, fx_, fz_, gq_ + 0.88, gq_ + 0.95, ln_ + 0.02, 0.06, 0x7d838a)                  # pasamanos
                        _jbox(qx_, qz_, fx_, fz_, gq_ + 0.45, gq_ + 0.5, ln_ + 0.02, 0.05, 0x7d838a)                    # travesaño
                        _jbox(qx_, qz_, fx_, fz_, gq_, gq_ + 0.95, 0.07, 0.07, 0x5c6168)                                 # poste
                        _jobst(qx_, qz_, fx_, fz_, ln_, 0.25, 1.0)
    if jparts: det.add_parts(jparts)
    # --- bulevares con paseo central (Av. del Doctor Gadea, Av. de Federico Soto): entre las dos calzadas, paseo de baldosa con carril bici rojo a los lados, setos, dos filas de palmeras, bancos y farolas ---
    blv = [r_ for r_ in road_lines if r_["ow"] and any(k_ in (r_.get("nm") or "") for k_ in ("Doctor Gadea", "Federico Soto", "General Marv")) and r_["k"] in ("tertiary", "secondary", "primary", "residential")]
    blv_taken = {}; bparts = []; fs_play = [8.0]
    for r in blv:
        pw = r["p"]; cnt_ = 0
        for i in range(len(pw) - 1):
            ax_, az_ = pw[i]; bx_, bz_ = pw[i + 1]; L_ = math.hypot(bx_ - ax_, bz_ - az_)
            if L_ < 1.0: continue
            fx_, fz_ = (bx_ - ax_) / L_, (bz_ - az_) / L_
            nb = max(1, int(L_ // 3.0))
            for k_ in range(nb):
                t_ = (k_ + 0.5) / nb; mx_, mz_ = ax_ + (bx_ - ax_) * t_, az_ + (bz_ - az_) * t_
                if not (x0 <= mx_ < x1 and z0 <= mz_ < z1): continue
                for o_ in blv:
                    if o_ is r or o_["id"] < r["id"]: continue
                    d_, q_, dir_ = _near_pt(mx_, mz_, o_["p"])
                    if q_ is None or d_ < 8.0 or d_ > 45.0 or abs(dir_[0] * fx_ + dir_[1] * fz_) < 0.93: continue
                    if (dir_[0] * fx_ + dir_[1] * fz_) * (-1.0 if r["rv"] else 1.0) * (-1.0 if o_["rv"] else 1.0) > -0.3: continue      # calzadas de sentido contrario
                    mk = (round((mx_ + q_[0]) / 6.0), round((mz_ + q_[1]) / 6.0)); pair = (r["id"], o_["id"])
                    if any(blv_taken.get((mk[0] + da, mk[1] + db), pair) != pair for da in (-1, 0, 1) for db in (-1, 0, 1)): continue
                    blv_taken[mk] = pair
                    wd = d_ - r["w"] / 2 - o_["w"] / 2 - 0.8
                    if wd < 4.0: break
                    cx_, cz_ = (mx_ + q_[0]) / 2, (mz_ + q_[1]) / 2; nx2, nz2 = -fz_, fx_
                    ln_ = L_ / nb; gy_ = float(hf(cx_, cz_)); cnt_ += 1
                    def _quad(off, w_, col, dy_=0.1):
                        a1 = (cx_ - fx_ * ln_ / 2 + nx2 * (off - w_ / 2), cz_ - fz_ * ln_ / 2 + nz2 * (off - w_ / 2)); a2 = (cx_ + fx_ * ln_ / 2 + nx2 * (off - w_ / 2), cz_ + fz_ * ln_ / 2 + nz2 * (off - w_ / 2))
                        b2 = (cx_ + fx_ * ln_ / 2 + nx2 * (off + w_ / 2), cz_ + fz_ * ln_ / 2 + nz2 * (off + w_ / 2)); b1 = (cx_ - fx_ * ln_ / 2 + nx2 * (off + w_ / 2), cz_ - fz_ * ln_ / 2 + nz2 * (off + w_ / 2))
                        if not roads_t.is_empty and roads_t.intersects(Polygon([a1, a2, b2, b1]).buffer(-0.35)): return                      # el paseo no cruza calles laterales ni rotondas: el baldosín no se pinta sobre el asfalto
                        det.quad([(a1[0], float(hf(*a1)) + dy_, a1[1]), (a2[0], float(hf(*a2)) + dy_, a2[1]), (b2[0], float(hf(*b2)) + dy_, b2[1]), (b1[0], float(hf(*b1)) + dy_, b1[1])], (0.0, 1.0, 0.0), col)
                    _quad(0.0, wd, [212, 198, 176, 255])                                                                                       # paseo de baldosa
                    fs_ = "Federico Soto" in (r.get("nm") or "") and wd >= 9.0
                    ang_ = -math.atan2(fz_, fx_)
                    if fs_:
                        # Federico Soto (foto del usuario): franjas de césped junto a las calzadas con las palmeras dentro y verja baja ondulada negra hacia el paseo;
                        # carril bici en un solo lado; parque infantil en el tramo más cercano al centro del jardín de OSM
                        for sg in (-1, 1):
                            _quad(sg * (wd / 2 - 1.7), 3.4, [92, 136, 66, 255], 0.16)
                            fx3, fz3 = cx_ + nx2 * sg * (wd / 2 - 3.45), cz_ + nz2 * sg * (wd / 2 - 3.45)
                            if roads_t.is_empty or roads_t.distance(Point(fx3, fz3)) > 0.8:
                                for q_ in range(3):
                                    qx_, qz_ = fx3 + fx_ * ln_ * (q_ / 3 - 0.33), fz3 + fz_ * ln_ * (q_ / 3 - 0.33)
                                    bparts.append(box_at(qx_, qz_, gy_, gy_ + (0.55 if q_ % 2 else 0.45), 0.05, 0.05, ang_, [28, 28, 28, 255]))       # barrotes (onda alta/baja)
                                bparts.append(box_at(fx3, fz3, gy_ + 0.42, gy_ + 0.47, ln_, 0.05, ang_, [28, 28, 28, 255]))
                                bparts.append(box_at(fx3, fz3, gy_ + 0.12, gy_ + 0.16, ln_, 0.05, ang_, [28, 28, 28, 255]))
                            if cnt_ % 2 == 0:
                                px, pz = cx_ + nx2 * sg * (wd / 2 - 1.7), cz_ + nz2 * sg * (wd / 2 - 1.7)
                                if roads_t.is_empty or roads_t.distance(Point(px, pz)) > 1.5: trees.append([round(px, 2), round(pz, 2), 1])
                        _quad(wd / 2 - 4.5, 1.6, [158, 78, 62, 255], 0.14)
                        dpk = math.hypot(cx_ - FSOTO_PLAY[0], cz_ - FSOTO_PLAY[1])
                        if dpk < fs_play[0]: fs_play[:] = [dpk, cx_, cz_, fx_, fz_, wd, gy_]
                        if cnt_ % 6 == 0: lamps.append([round(cx_, 2), round(cz_, 2), 0, round(math.atan2(fx_, fz_), 3)])
                        break
                    if wd >= 7.0:
                        for sg in (-1, 1): _quad(sg * (wd / 2 - 0.85), 1.7, [158, 78, 62, 255])                                               # carril bici rojo
                    for sg in (-1, 1):
                        if wd >= 7.0 and cnt_ % 8 != 0:
                            hx_, hz_ = cx_ + nx2 * sg * (wd / 2 - 2.0), cz_ + nz2 * sg * (wd / 2 - 2.0)
                            if roads_t.is_empty or roads_t.distance(Point(hx_, hz_)) > 0.8: bparts.append(box_at(hx_, hz_, gy_, gy_ + 0.75, ln_ + 0.05, 0.7, ang_, hexrgb(0x2c5a2c)))   # seto (nunca sobre la calzada)
                        if cnt_ % 2 == 0 and wd >= 7.0:
                            px, pz = cx_ + nx2 * sg * (wd / 2 - 3.9), cz_ + nz2 * sg * (wd / 2 - 3.9)
                            if roads_t.is_empty or roads_t.distance(Point(px, pz)) > 1.5: trees.append([round(px, 2), round(pz, 2), 1])         # palmeras (dos filas)
                        if cnt_ % 8 == 4 and wd >= 7.0:
                            bx3, bz3 = cx_ + nx2 * sg * (wd / 2 - 2.9), cz_ + nz2 * sg * (wd / 2 - 2.9)
                            if roads_t.is_empty or roads_t.distance(Point(bx3, bz3)) > 0.8:
                                bparts.append(box_at(bx3, bz3, gy_ + 0.3, gy_ + 0.5, 1.9, 0.5, ang_, hexrgb(0x6b4a30)))                              # banco: asiento y respaldo
                                bparts.append(box_at(bx3 + nx2 * sg * 0.2, bz3 + nz2 * sg * 0.2, gy_ + 0.5, gy_ + 0.95, 1.9, 0.08, ang_, hexrgb(0x6b4a30)))
                    if wd < 7.0:
                        _quad(-(wd / 2 - 0.8), 1.5, [158, 78, 62, 255])                                                                    # carril bici rojo en un lado
                        hx_, hz_ = cx_ + nx2 * (wd / 2 - 1.4), cz_ + nz2 * (wd / 2 - 1.4)
                        if roads_t.is_empty or roads_t.distance(Point(hx_, hz_)) > 0.8: bparts.append(box_at(hx_, hz_, gy_, gy_ + 0.7, ln_ + 0.05, 1.0, ang_, hexrgb(0x7f9a7c)))                       # seto de santolina
                        sx_, sz_ = cx_ + nx2 * (wd / 2 - 2.9), cz_ + nz2 * (wd / 2 - 2.9)
                        if roads_t.is_empty or roads_t.distance(Point(sx_, sz_)) > 0.8:
                            bparts.append(box_at(sx_, sz_, gy_, gy_ + 0.65, ln_ + 0.05, 1.1, ang_, hexrgb(0xb5a27f)))                       # jardinera de sillería
                            bparts.append(box_at(sx_, sz_, gy_ + 0.65, gy_ + 1.0, ln_ - 0.2, 0.8, ang_, hexrgb(0x4f8a3f)))                  # plantas
                        if cnt_ % 5 == 0 and (roads_t.is_empty or roads_t.distance(Point(cx_, cz_)) > 1.5): trees.append([round(cx_ - nx2 * (wd / 2 - 3.6), 2), round(cz_ - nz2 * (wd / 2 - 3.6), 2), 0])
                    if cnt_ % 6 == 0: lamps.append([round(cx_, 2), round(cz_, 2), 0, round(math.atan2(fx_, fz_), 3)])
                    break
    # --- paseos centrales de trazado formal (Av. del Pintor Xavier Soler; foto aérea del usuario): baldosa, parterres rectangulares de césped en el eje,
    #     una fila de palmeras a cada lado de los parterres, hilera de árboles de copa redonda junto a las calzadas, bancos y farolas ---
    for fpg in formal_geoms:
        fpg = fpg.difference(roads)
        for pg_ in polys_of(fpg):
            if pg_.area < 300: continue
            mr_ = list(pg_.minimum_rotated_rectangle.exterior.coords)[:4]
            e1_ = (mr_[1][0] - mr_[0][0], mr_[1][1] - mr_[0][1]); e2_ = (mr_[2][0] - mr_[1][0], mr_[2][1] - mr_[1][1])
            if math.hypot(*e1_) < math.hypot(*e2_): e1_, e2_ = e2_, e1_
            Lf = math.hypot(*e1_); Wf = math.hypot(*e2_); ux_, uz_ = e1_[0] / Lf, e1_[1] / Lf; vx_, vz_ = -uz_, ux_
            cfx, cfz = pg_.minimum_rotated_rectangle.centroid.x, pg_.minimum_rotated_rectangle.centroid.y
            inner_ = pg_.buffer(-0.6); shapely.prepare(inner_); angf = -math.atan2(uz_, ux_)
            nst = int(Lf // 3.0); stp = Lf / max(1, nst)
            for k_ in range(nst):
                t_ = -Lf / 2 + (k_ + 0.5) * stp
                # anchura real del paseo en esta sección (la huella no es un rectángulo perfecto)
                sec = LineString([(cfx + ux_ * t_ - vx_ * Wf, cfz + uz_ * t_ - vz_ * Wf), (cfx + ux_ * t_ + vx_ * Wf, cfz + uz_ * t_ + vz_ * Wf)]).intersection(pg_.buffer(-0.6))
                if sec.is_empty or sec.length < 6.0: continue
                sp_ = list(sec.coords) if sec.geom_type == "LineString" else list(max(sec.geoms, key=lambda g_: g_.length).coords)
                o0 = min((q_[0] - cfx) * vx_ + (q_[1] - cfz) * vz_ for q_ in sp_); o1 = max((q_[0] - cfx) * vx_ + (q_[1] - cfz) * vz_ for q_ in sp_)
                om, wl = (o0 + o1) / 2, o1 - o0
                def FP(o, dt=0.0): return cfx + ux_ * (t_ + dt) + vx_ * o, cfz + uz_ * (t_ + dt) + vz_ * o
                def FQ(o_a, o_b, dy, col):
                    c4 = [FP(o_a, -stp / 2), FP(o_a, stp / 2), FP(o_b, stp / 2), FP(o_b, -stp / 2)]
                    if not (x0 <= c4[0][0] < x1 and z0 <= c4[0][1] < z1): return
                    det.quad([(q_[0], float(hf(*q_)) + dy, q_[1]) for q_ in c4], (0.0, 1.0, 0.0), col)
                FQ(o0, o1, 0.08, [214, 204, 186, 255])                                                       # baldosa
                if wl >= 16.0 and k_ % 9 not in (0, 8):
                    FQ(om - (wl / 2 - 7.0), om + (wl / 2 - 7.0), 0.13, [86, 138, 60, 255])                      # parterre de césped
                    if k_ % 9 == 1: FQ(om - (wl / 2 - 7.0), om + (wl / 2 - 7.0), 0.15, [196, 72, 92, 255]) # cabecera de flores
                for sg in (-1, 1):
                    if wl >= 16.0 and k_ % 2 == 0:
                        px, pz = FP(om + sg * (wl / 2 - 5.4))
                        if inner_.contains(Point(px, pz)) and x0 <= px < x1 and z0 <= pz < z1: trees.append([round(px, 2), round(pz, 2), 1])   # palmeras junto a los parterres
                    if k_ % 3 == 1:
                        px, pz = FP(om + sg * (wl / 2 - 1.6))
                        if inner_.contains(Point(px, pz)) and x0 <= px < x1 and z0 <= pz < z1: trees.append([round(px, 2), round(pz, 2), 0])   # copa redonda junto a la calzada
                    if k_ % 6 == 3 and wl >= 16.0:
                        bx3, bz3 = FP(om + sg * (wl / 2 - 6.6))
                        if x0 <= bx3 < x1 and z0 <= bz3 < z1:
                            gb_ = float(hf(bx3, bz3)); bparts.append(box_at(bx3, bz3, gb_ + 0.3, gb_ + 0.5, 1.9, 0.5, angf, hexrgb(0x6b4a30)))
                if k_ % 5 == 2:
                    lx2, lz2 = FP(om + (wl / 2 - 3.2))
                    if x0 <= lx2 < x1 and z0 <= lz2 < z1: lamps.append([round(lx2, 2), round(lz2, 2), 0, round(math.atan2(ux_, uz_), 3)])
    if len(fs_play) > 1:                                                                                   # parque infantil de Federico Soto: suelo de caucho rojo, tobogán, columpio y muelles de colores
        _, pcx, pcz, pfx, pfz, pwd, pgy = fs_play; pnx, pnz = -pfz, pfx; pang = -math.atan2(pfz, pfx); pw_ = min(6.0, pwd - 7.5); pl_ = 11.0
        def _pp(t, o): return pcx + pfx * t + pnx * o, pcz + pfz * t + pnz * o
        c4 = [_pp(-pl_ / 2, -pw_ / 2), _pp(pl_ / 2, -pw_ / 2), _pp(pl_ / 2, pw_ / 2), _pp(-pl_ / 2, pw_ / 2)]
        det.quad([(q_[0], float(hf(*q_)) + 0.14, q_[1]) for q_ in c4], (0.0, 1.0, 0.0), [178, 62, 52, 255])
        def _pb(t, o, y0, y1, a, b, col): q_ = _pp(t, o); bparts.append(box_at(q_[0], q_[1], pgy + y0, pgy + y1, a, b, pang, col))
        for t in (-3.4, -2.2):
            for o in (-0.6, 0.6): _pb(t, o, 0.0, 1.6, 0.1, 0.1, [42, 110, 190, 255])                       # torre del tobogán
        _pb(-2.8, 0, 1.0, 1.1, 1.4, 1.4, [242, 196, 40, 255]); _pb(-2.8, 0, 1.6, 1.75, 1.6, 1.6, [214, 52, 48, 255])
        for k_ in range(5): _pb(-1.6 + k_ * 0.45, 0, 1.0 - k_ * 0.22, 1.12 - k_ * 0.22, 0.5, 0.7, [242, 196, 40, 255])   # rampa del tobogán
        for t in (1.2, 3.6):
            for o in (-0.9, 0.9): _pb(t, o, 0.0, 2.2, 0.1, 0.1, [42, 110, 190, 255])                       # pórtico del columpio
        _pb(2.4, 0.9, 2.1, 2.2, 2.6, 0.1, [42, 110, 190, 255]); _pb(2.4, -0.9, 2.1, 2.2, 2.6, 0.1, [42, 110, 190, 255])
        for t in (1.8, 3.0): _pb(t, 0, 0.45, 0.5, 0.5, 0.25, [30, 30, 30, 255]); _pb(t, 0, 0.5, 2.1, 0.03, 0.03, [120, 120, 120, 255])
        for t, col in ((4.6, [80, 170, 80, 255]), (-4.6, [214, 52, 48, 255])): _pb(t, 1.6, 0.0, 0.5, 0.15, 0.15, [60, 60, 60, 255]); _pb(t, 1.6, 0.5, 0.95, 0.8, 0.35, col)   # muelles
    # --- paseo marítimo de la Playa de San Juan (Av. de Niça; fotos del usuario): damero de baldosa beige y gris hacia la playa, hilera de palmeras, bolardos negros, bancos de madera,
    #     carril bici de franjas rojas en la calzada y, del lado de los edificios, vallado bajo de bloque calado blanco ---
    niza_seats = []; niza_lines = []; sj_sand = unary_union(beach_geoms) if beach_geoms else None
    for r in road_lines:
        nm_ = r.get("nm") or ""
        if not (nm_.startswith("Avinguda de Ni") or nm_.startswith("Avenida de Ni")): continue
        pts_, wr_ = r["p"], r["w"]; niza_lines.append((pts_, wr_)); arc_ = 0.0
        for i_ in range(len(pts_) - 1):
            ax_, az_ = pts_[i_]; bx_, bz_ = pts_[i_ + 1]; L_ = math.hypot(bx_ - ax_, bz_ - az_); arc0_ = arc_; arc_ += L_
            if L_ < 2.0: continue
            fx_, fz_ = (bx_ - ax_) / L_, (bz_ - az_) / L_; nx2, nz2 = -fz_, fx_
            m0x, m0z = (ax_ + bx_) / 2, (az_ + bz_) / 2
            sd = 1 if float(hf(m0x + nx2 * 90, m0z + nz2 * 90)) <= float(hf(m0x - nx2 * 90, m0z - nz2 * 90)) else -1                                  # lado de la playa: el que baja hacia el mar
            nb = max(1, int(L_ // 6)); ln_ = L_ / nb; ang_ = -math.atan2(fz_, fx_)
            def _onroad(px_, pz_, r_=0.4): return (not roads_t.is_empty) and roads_t.distance(Point(px_, pz_)) < r_                                   # punto sobre una calzada (p. ej. una calle que desemboca en la avenida)
            for k_ in range(nb):
                t_ = (k_ + 0.5) / nb; cx_, cz_ = ax_ + (bx_ - ax_) * t_, az_ + (bz_ - az_) * t_
                if not (x0 <= cx_ < x1 and z0 <= cz_ < z1): continue
                gy_ = float(hf(cx_, cz_)); key_ = k_ + i_ * 7
                def _strip(off, w_, col, dy=0.22):
                    if off != 0.0 and (_onroad(cx_ + nx2 * off, cz_ + nz2 * off) or _onroad(cx_ + nx2 * off + fx_ * ln_ * 0.45, cz_ + nz2 * off + fz_ * ln_ * 0.45) or _onroad(cx_ + nx2 * off - fx_ * ln_ * 0.45, cz_ + nz2 * off - fz_ * ln_ * 0.45)): return   # las baldosas no cruzan las calles laterales
                    a1 = (cx_ - fx_ * ln_ / 2 + nx2 * (off - w_ / 2), cz_ - fz_ * ln_ / 2 + nz2 * (off - w_ / 2)); a2 = (cx_ + fx_ * ln_ / 2 + nx2 * (off - w_ / 2), cz_ + fz_ * ln_ / 2 + nz2 * (off - w_ / 2))
                    b2 = (cx_ + fx_ * ln_ / 2 + nx2 * (off + w_ / 2), cz_ + fz_ * ln_ / 2 + nz2 * (off + w_ / 2)); b1 = (cx_ - fx_ * ln_ / 2 + nx2 * (off + w_ / 2), cz_ - fz_ * ln_ / 2 + nz2 * (off + w_ / 2))
                    det.quad([(a1[0], float(hf(*a1)) + dy, a1[1]), (a2[0], float(hf(*a2)) + dy, a2[1]), (b2[0], float(hf(*b2)) + dy, b2[1]), (b1[0], float(hf(*b1)) + dy, b1[1])], (0.0, 1.0, 0.0), col)
                for j_, w_ in enumerate((3.0, 3.0, 3.0)):                                                                                              # tres bandas de baldosa en damero
                    _strip(sd * (wr_ / 2 + 1.6 + j_ * 3.0), w_, [228, 220, 202, 255] if (key_ + j_) % 2 == 0 else [190, 184, 172, 255])               # baldosa clara (crema, blanca y gris)
                _strip(-sd * (wr_ / 2 + 1.4), 2.8, [222, 214, 198, 255] if key_ % 2 == 0 else [186, 180, 170, 255])                                     # acera del lado de los edificios
                am_ = arc0_ + t_ * L_; dm_ = (am_ - SJ_FIRST) % SJ_STEP
                mu_ = None
                if sj_sand is not None and min(dm_, SJ_STEP - dm_) > ln_ * 0.5 + 1.2:                                                                      # murete con asiento de madera al borde de la arena (hueco en cada pasarela)
                    for uu_ in np.arange(wr_ / 2 + 9.5, wr_ / 2 + 70.0, 1.0):
                        if sj_sand.contains(Point(cx_ + nx2 * sd * uu_, cz_ + nz2 * sd * uu_)): mu_ = uu_ - 0.5; break
                if mu_ is not None and (mu_ > wr_ / 2 + 13.5 or (key_ % 9 != 4 and key_ % 23 != 11 and key_ % 14 != 7)):
                    mwx, mwz = cx_ + nx2 * sd * mu_, cz_ + nz2 * sd * mu_; mg_ = float(hf(mwx, mwz))
                    if mg_ > 0.3 and not _onroad(mwx, mwz, 1.5) and not _onroad(mwx + fx_ * ln_ * 0.5, mwz + fz_ * ln_ * 0.5, 1.5) and not _onroad(mwx - fx_ * ln_ * 0.5, mwz - fz_ * ln_ * 0.5, 1.5):
                        bparts.append(box_at(mwx, mwz, mg_ - 0.3, mg_ + 0.42, ln_ - 0.3, 0.7, ang_, hexrgb(0xe6e0d2)))                                  # murete de hormigón claro
                        bparts.append(box_at(mwx + nx2 * sd * 0.36, mwz + nz2 * sd * 0.36, mg_ - 0.1, mg_ + 0.3, ln_ - 0.4, 0.03, ang_, hexrgb(0x2f4f9a)))   # cenefa de azulejo azul
                        bparts.append(box_at(mwx, mwz, mg_ + 0.42, mg_ + 0.5, ln_ - 0.3, 0.85, ang_, hexrgb(0x6b4a30)))                                  # asiento de listones
                if key_ % 2 == 0: _strip(0.0, 1.1, [160, 70, 60, 255], 0.1)                                                                                # franja roja del carril bici
                if roads_t.is_empty or roads_t.distance(Point(cx_ + nx2 * sd * (wr_ / 2 + 4.2), cz_ + nz2 * sd * (wr_ / 2 + 4.2))) > 1.0:
                    trees.append([round(cx_ + nx2 * sd * (wr_ / 2 + 4.2), 2), round(cz_ + nz2 * sd * (wr_ / 2 + 4.2), 2), 1])                              # palmera
                for sg_ in (-1, 1):
                    bxp, bzp = cx_ + nx2 * sg_ * (wr_ / 2 + 0.8), cz_ + nz2 * sg_ * (wr_ / 2 + 0.8)
                    if not _onroad(bxp, bzp, 0.6): bparts.append(box_at(bxp, bzp, gy_, gy_ + 0.9, 0.22, 0.22, ang_, hexrgb(0x2b2d30)))                  # bolardo
                if key_ % 6 == 3:
                    bx3, bz3 = cx_ + nx2 * sd * (wr_ / 2 + 7.4), cz_ + nz2 * sd * (wr_ / 2 + 7.4)
                    bparts.append(box_at(bx3, bz3, gy_ + 0.4, gy_ + 0.55, 1.9, 0.5, ang_, hexrgb(0x6b4a30)))                                          # banco de madera
                    bparts.append(box_at(bx3 - nx2 * sd * 0.2, bz3 - nz2 * sd * 0.2, gy_ + 0.55, gy_ + 0.95, 1.9, 0.08, ang_, hexrgb(0x6b4a30)))
                if key_ % 9 == 4:                                                                                                                  # pérgola de madera con listones
                    pcx, pcz = cx_ + nx2 * sd * (wr_ / 2 + 9.5), cz_ + nz2 * sd * (wr_ / 2 + 9.5); pg_ = float(hf(pcx, pcz)); angn = -math.atan2(nz2, nx2); wood = hexrgb(0x6e5239)
                    if pg_ > 0.3 and (roads_t.is_empty or roads_t.distance(Point(pcx, pcz)) > 2.0):
                        for a_ in (-3.0, 3.0):
                            for b_ in (-2.0, 2.0): bparts.append(box_at(pcx + fx_ * a_ + nx2 * b_, pcz + fz_ * a_ + nz2 * b_, pg_, pg_ + 2.7, 0.25, 0.25, ang_, wood))   # postes
                        for b_ in (-2.0, 2.0): bparts.append(box_at(pcx + nx2 * b_, pcz + nz2 * b_, pg_ + 2.7, pg_ + 2.9, 6.6, 0.22, ang_, wood))                  # vigas
                        for t2_ in range(-5, 6): bparts.append(box_at(pcx + fx_ * t2_ * 0.55, pcz + fz_ * t2_ * 0.55, pg_ + 2.9, pg_ + 3.0, 4.6, 0.14, angn, wood))  # listones
                if key_ % 23 == 11:                                                                                                                # quiosco de la playa con mural pintado (olas, sol y palmeras)
                    kcx, kcz = cx_ + nx2 * sd * (wr_ / 2 + 11.5), cz_ + nz2 * sd * (wr_ / 2 + 11.5); kg_ = float(hf(kcx, kcz))
                    if kg_ > 0.3 and (roads_t.is_empty or roads_t.distance(Point(kcx, kcz)) > 3.0):
                        bparts.append(box_at(kcx, kcz, kg_, kg_ + 0.25, 4.6, 3.0, ang_, hexrgb(0x8a8f96)))
                        bparts.append(box_at(kcx, kcz, kg_ + 0.25, kg_ + 2.9, 4.2, 2.6, ang_, hexrgb(0xf2ece0)))
                        bparts.append(box_at(kcx, kcz, kg_ + 2.9, kg_ + 3.15, 5.0, 3.4, ang_, hexrgb(0x2f6fb5)))
                        for sg_k in (-1, 1):                                                                                                       # mural en las dos caras largas: franjas de mar, sol y palmera
                            mx_, mz_ = kcx + nx2 * sg_k * 1.33, kcz + nz2 * sg_k * 1.33
                            for mi_, (ma_, mc_, my0, my1, mw_) in enumerate(((0.0, 0x1b7fc4, 0.4, 1.0, 3.9), (0.0, 0x39b4d8, 1.0, 1.6, 3.9), (0.0, 0xf6c445, 1.6, 2.5, 1.2), (-1.4, 0xf08a3c, 1.6, 2.5, 0.9), (1.3, 0x2e9b4d, 1.0, 2.6, 0.5))):
                                bparts.append(box_at(mx_ + fx_ * ma_, mz_ + fz_ * ma_, kg_ + 0.25 + my0, kg_ + 0.25 + my1, mw_, 0.06, ang_, hexrgb(mc_)))
                if key_ % 14 == 7:                                                                                                                 # terraza de bar: mesas, sillas naranjas y rojas, sombrilla y gente sentada
                    tcx, tcz = cx_ + nx2 * sd * (wr_ / 2 + 8.0), cz_ + nz2 * sd * (wr_ / 2 + 8.0)
                    for ti_, ta_ in enumerate((-2.6, 0.0, 2.6)):
                        qx, qz = tcx + fx_ * ta_, tcz + fz_ * ta_; qg = float(hf(qx, qz))
                        if roads_t.is_empty or roads_t.distance(Point(qx, qz)) > 2.5:
                            bparts.append(box_at(qx, qz, qg + 0.7, qg + 0.78, 0.85, 0.85, ang_, hexrgb(0xc9ccd0))); bparts.append(box_at(qx, qz, qg, qg + 0.7, 0.1, 0.1, ang_, hexrgb(0x3a3d42)))
                            for sg2, cc_ in ((-1, 0xe4752c), (1, 0xc0392b)):
                                sx2, sz2 = qx + nx2 * sg2 * 0.75, qz + nz2 * sg2 * 0.75
                                bparts.append(box_at(sx2, sz2, qg + 0.4, qg + 0.48, 0.45, 0.45, ang_, hexrgb(cc_))); bparts.append(box_at(sx2 + nx2 * sg2 * 0.2, sz2 + nz2 * sg2 * 0.2, qg + 0.48, qg + 0.9, 0.45, 0.08, ang_, hexrgb(cc_)))
                                if (key_ + ti_ + sg2) % 3 != 0: niza_seats.append([round(sx2, 2), round(sz2, 2), round(math.atan2(-nx2 * sg2, -nz2 * sg2), 3)])
                            if ti_ == 1:
                                bparts.append(box_at(qx, qz, qg, qg + 2.3, 0.06, 0.06, ang_, hexrgb(0x8a8f96)))
                                _um = trimesh.creation.cone(radius=1.7, height=0.55, sections=8); _um.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, [1, 0, 0])); _um.apply_translation([qx, qg + 2.15, qz])
                                _V = np.asarray(_um.vertices); lm_parts.append((_V, np.asarray(_um.faces), np.tile(hexrgb(0xefe6d0), (len(_V), 1))))
                if key_ % 45 == 20:                                                                                                                # torre de socorrista sobre la arena
                    lcx, lcz = cx_ + nx2 * sd * (wr_ / 2 + 22.0), cz_ + nz2 * sd * (wr_ / 2 + 22.0); lg_ = float(hf(lcx, lcz))
                    if lg_ > 0.3:
                        for a_ in (-0.9, 0.9):
                            for b_ in (-0.9, 0.9): bparts.append(box_at(lcx + fx_ * a_ + nx2 * b_, lcz + fz_ * a_ + nz2 * b_, lg_, lg_ + 1.7, 0.15, 0.15, ang_, hexrgb(0xe9e4d6)))
                        bparts.append(box_at(lcx, lcz, lg_ + 1.7, lg_ + 3.4, 2.3, 2.3, ang_, hexrgb(0xf4f1e8))); bparts.append(box_at(lcx, lcz, lg_ + 3.4, lg_ + 3.6, 3.0, 3.0, ang_, hexrgb(0x2d5da8)))
                        bparts.append(box_at(lcx - nx2 * sd * 1.17, lcz - nz2 * sd * 1.17, lg_ + 2.2, lg_ + 3.0, 1.4, 0.06, ang_, hexrgb(0x2d5da8)))   # ventana hacia el mar
                if key_ % 4 != 3:
                    wxp, wzp = cx_ - nx2 * sd * (wr_ / 2 + 3.4), cz_ - nz2 * sd * (wr_ / 2 + 3.4)
                    if _onroad(wxp, wzp, 2.0) or _onroad(wxp + fx_ * ln_ * 0.5, wzp + fz_ * ln_ * 0.5, 2.0) or _onroad(wxp - fx_ * ln_ * 0.5, wzp - fz_ * ln_ * 0.5, 2.0): continue     # el vallado no corta calles laterales
                    if bidx is None or not any(bshapes[q_].distance(Point(wxp, wzp)) < 0.6 for q_ in bidx.query(Point(wxp, wzp).buffer(0.6))):
                        bparts.append(box_at(wxp, wzp, gy_, gy_ + 1.15, ln_ + 0.05, 0.25, ang_, hexrgb(0xf1ece0)))                                      # vallado bajo de bloque calado
    if niza_lines and beach_geoms:                                                                                                     # arena de San Juan: pasarelas, palmeras, casetas, vóley, juegos y calistenia
        def _nearb(px_, pz_, r_):
            return bidx is not None and any(bshapes[q_].distance(Point(px_, pz_)) < r_ for q_ in bidx.query(Point(px_, pz_).buffer(r_)))
        _sjp, _sjt, _sjk, _sjo, _sjs = sanjuan_beach(hf, (x0, z0, x1, z1), niza_lines, unary_union(beach_geoms), roads_t, _nearb)
        lm_parts += _sjp; trees += _sjt; beach_taken += _sjk; lm_obst += _sjo; LM_SIGNS.extend(_sjs)                                                     # a «Landmark»: se ve desde el helicóptero aunque el jugador esté lejos
    if (tx, tz) == RSJ_TILE:                                                                                                         # Residencial San Juan (PAU 5): patio con piscina, césped, zona infantil y pádel
        _rp, _rt, _ro = residencial_sj(hf, drape, [bshapes[q_] for q_ in bidx.query(box(*RSJ_BOX))] if bidx is not None else [])
        _pool_ = Polygon([(RSJ_C[0] + 22 * math.cos(a_) , RSJ_C[1] + 22 * math.sin(a_)) for a_ in np.linspace(0, 2 * math.pi, 24)])
        trees[:] = [t_ for t_ in trees if not _pool_.contains(Point(t_[0], t_[1]))]                                                     # sin árboles de OSM dentro de la piscina
        lm_parts += _rp; trees += _rt; lm_obst += _ro
    if bparts: det.add_parts(bparts)
    # --- Plaza de Castalla (rotonda de la Gran Vía): isleta de césped con paseos, bordillo y arbolado ---
    if x0 <= GV_C[0] < x1 and z0 <= GV_C[1] < z1:
        gx_, gz_ = GV_C; gg_ = float(hf(gx_, gz_)); RI = GV_R - 8.0
        lm_parts.append(cyl_at(gx_, gz_, gg_ - 0.3, gg_ + 0.35, RI + 0.6, hexrgb(0xb9b3a6), 56))                                         # bordillo
        lm_parts.append(cyl_at(gx_, gz_, gg_ - 0.3, gg_ + 0.45, RI, hexrgb(0x5f8a3f), 56))                                              # césped
        pth = hexrgb(0xd8cdb4)
        for k in range(3):                                                                                                               # paseos radiales (estrella) y anillo interior
            a_ = k * 2 * math.pi / 3 + 0.35
            lm_parts.append(box_at(gx_ + math.cos(a_) * RI / 2, gz_ + math.sin(a_) * RI / 2, gg_ + 0.44, gg_ + 0.5, RI, 3.0, -a_, pth))
        for k in range(14):
            a_ = k * 2 * math.pi / 14
            lm_parts.append(box_at(gx_ + math.cos(a_) * 22.0, gz_ + math.sin(a_) * 22.0, gg_ + 0.44, gg_ + 0.5, 2 * 22.0 * math.sin(math.pi / 14) + 0.4, 2.4, -(a_ + math.pi / 2), pth))
        for k in range(26):                                                                                                              # arbolado en el borde de la isleta y manchas interiores
            a_ = k * 2 * math.pi / 26; hh_ = int(hashlib.md5(f"gv{k}".encode()).hexdigest()[:6], 16)
            r_ = RI - 4.0 - (hh_ % 5)
            trees.append([round(gx_ + math.cos(a_) * r_, 2), round(gz_ + math.sin(a_) * r_, 2), 1 if hh_ % 4 == 0 else 0])
        for k in range(10):
            a_ = k * 2 * math.pi / 10 + 0.3; hh_ = int(hashlib.md5(f"gvi{k}".encode()).hexdigest()[:6], 16)
            r_ = 8.0 + (hh_ % 9)
            trees.append([round(gx_ + math.cos(a_) * r_, 2), round(gz_ + math.sin(a_) * r_, 2), 0])
        lm_obst.append({"id": -5, "h": 1, "p": [[round(gx_ + (RI + 0.8) * math.cos(a_ * math.pi / 24), 2), round(gz_ + (RI + 0.8) * math.sin(a_ * math.pi / 24), 2)] for a_ in range(49)]})
    # --- esculturas de las rotondas de la Gran Vía ---
    def _bar(p0, p1, r, col, sec=6):
        m = trimesh.creation.cylinder(radius=r, segment=[p0, p1], sections=sec); V_ = np.asarray(m.vertices)
        lm_parts.append((V_, np.asarray(m.faces), np.tile(hexrgb(col), (len(V_), 1))))
    def _plate(pts, th, col):                                                     # placa plana de canto «th» a partir de un polígono 3D (normal calculada)
        A = np.asarray(pts, float); n_ = np.cross(A[1] - A[0], A[2] - A[0]); n_ = n_ / np.linalg.norm(n_) * th / 2
        V_ = np.vstack([A + n_, A - n_]); k = len(A); F = []
        for q in range(1, k - 1): F += [[0, q, q + 1], [k, k + q + 1, k + q]]
        for q in range(k): F += [[q, (q + 1) % k, k + (q + 1) % k], [q, k + (q + 1) % k, k + q]]
        F = np.asarray(F); lm_parts.append((V_, np.vstack([F, F[:, ::-1]]), np.tile(hexrgb(col), (len(V_), 1))))
    def _wirebox(c, sx, sy, sz, R_, r, col):                                       # esqueleto de un ortoedro (12 aristas) girado por la matriz R_
        h_ = np.array([sx, sy, sz]) / 2; P_ = [np.asarray(c) + R_ @ (h_ * np.array(v)) for v in itertools.product((-1, 1), repeat=3)]
        for a_ in range(8):
            for b_ in range(a_ + 1, 8):
                if bin(a_ ^ b_).count("1") == 1: _bar(P_[a_], P_[b_], r, col, 4)
    def _rot(ax, a):
        return trimesh.transformations.rotation_matrix(a, ax)[:3, :3]
    for kind_, ax_, az_ in GV_ART:
        if not (x0 <= ax_ < x1 and z0 <= az_ < z1): continue
        g_ = float(hf(ax_, az_)); ob_r = 3.0
        if kind_ == "barco":
            # «Barco» (Ismael Ferrer): casco de hormigón blanco, semicírculo naranja de tubo grueso delante y tubos azules cada vez más inclinados detrás
            hull = Polygon([(-7.0, 0), (-5.0, -2.2), (5.5, -2.2), (8.5, 0), (5.5, 2.2), (-5.0, 2.2)])
            m = trimesh.creation.extrude_polygon(hull, 1.6); V_ = np.asarray(m.vertices)[:, [0, 2, 1]]; V_ = V_ + [ax_, g_, az_]
            lm_parts.append((V_, np.asarray(m.faces)[:, ::-1], np.tile(hexrgb(0xeeeeea), (len(V_), 1))))
            Ra = 5.6
            for k in range(16):
                a0, a1 = math.pi * k / 16, math.pi * (k + 1) / 16
                _bar([ax_ + 1.0 - Ra * math.cos(a0), g_ + 1.6 + Ra * math.sin(a0), az_], [ax_ + 1.0 - Ra * math.cos(a1), g_ + 1.6 + Ra * math.sin(a1), az_], 0.42, 0xf07a1a, 10)
            for k, col in enumerate((0x1c3f94, 0x2456b5, 0x2f6fd0, 0x4a8be0, 0x6aa6ea, 0x8cc0f2)):
                bx = ax_ - 3.5 + k * 1.5; tilt = 0.12 + k * 0.1; hh = 9.0 - k * 0.5
                _bar([bx, g_ + 1.5, az_ + (k % 2 - 0.5) * 0.8], [bx - math.sin(tilt) * hh, g_ + 1.5 + math.cos(tilt) * hh, az_ + (k % 2 - 0.5) * 0.8], 0.28, col, 8)
            ob_r = 7.5
        elif kind_ == "navarone":
            # «Monumento a la libertad de expresión» (Anzo), los «cañones de Navarone»: cinco grandes piezas de acero rojizo, tres casi verticales y dos que se inclinan hacia ellas
            red = 0xb04a32
            for k in range(3):
                bx, bz = ax_ - 4.0 + k * 1.5, az_ + (k - 1) * 0.6
                _bar([bx, g_, bz], [bx - 0.4, g_ + 11.0 - k * 0.7, bz], 0.55, red, 4)
                lm_parts.append(box_at(bx, bz, g_, g_ + 0.8, 1.8, 1.6, 0.0, hexrgb(red)))
            for k in range(2):
                bx, bz = ax_ + 4.5 + k * 1.6, az_ + (k - 0.5) * 1.2
                _bar([bx, g_, bz], [bx - 5.5 - k, g_ + 10.0 + k * 0.8, bz], 0.6, red, 4)
                _plate([[bx - 1.4, g_, bz], [bx + 1.2, g_, bz], [bx - 1.0, g_ + 3.0, bz]], 0.5, red)
            ob_r = 7.0
        elif kind_ == "paz":
            # monumento a la paz (David Angelini): zócalo de hormigón visto, jaula de acero corten y paloma de acero inoxidable dentro
            lm_parts.append(box_at(ax_, az_, g_, g_ + 2.2, 4.0, 4.0, 0.3, hexrgb(0xa8a59e)))
            _wirebox([ax_, g_ + 2.2 + 2.6, az_], 4.6, 5.2, 4.6, _rot([0, 1, 0], 0.3), 0.14, 0x8a4a26)
            m = trimesh.creation.icosphere(subdivisions=2, radius=1.0); m.apply_scale([1.3, 0.55, 0.55]); m.apply_translation([ax_, g_ + 4.9, az_]); V_ = np.asarray(m.vertices)
            lm_parts.append((V_, np.asarray(m.faces), np.tile(hexrgb(0xd9dde0), (len(V_), 1))))
            for sg in (1, -1):
                _plate([[ax_ - 0.5, g_ + 5.0, az_ + sg * 0.3], [ax_ + 0.6, g_ + 5.0, az_ + sg * 0.3], [ax_ - 0.2, g_ + 5.9, az_ + sg * 1.9]], 0.08, 0xd9dde0)
            ob_r = 3.2
        elif kind_ == "milenio":
            # «La Puerta del Milenio» (Eduardo Lastres): cuatro pilares de hormigón con tres esqueletos de ortoedros en lo alto y dos en el suelo
            for sx_ in (-1, 1):
                for sz_ in (-1, 1):
                    lm_parts.append(box_at(ax_ + sx_ * 3.2, az_ + sz_ * 3.2, g_, g_ + 11.0, 0.9, 0.9, 0.0, hexrgb(0xe9e7e1)))
            col = 0x4a3a33
            _wirebox([ax_, g_ + 13.4, az_], 7.2, 4.8, 7.2, np.eye(3), 0.16, col)
            _wirebox([ax_ + 0.6, g_ + 14.6, az_ - 0.4], 5.0, 5.0, 5.0, _rot([0, 1, 0], math.pi / 4), 0.16, col)
            _wirebox([ax_ - 0.8, g_ + 15.4, az_ + 0.6], 4.0, 3.0, 6.0, _rot([1, 0, 0], 0.6) @ _rot([0, 1, 0], 0.4), 0.16, col)
            _wirebox([ax_ - 6.5, g_ + 1.6, az_ + 5.0], 3.2, 3.2, 3.2, _rot([0, 1, 0], 0.5) @ _rot([1, 0, 0], 0.55), 0.13, col)
            _wirebox([ax_ + 6.8, g_ + 1.5, az_ - 5.5], 4.0, 3.0, 2.6, _rot([0, 0, 1], 0.5), 0.13, col)
            ob_r = 4.6
        elif kind_ == "orestes":
            # «Orestes a caballo»: bronce oscuro de un jinete desnudo sobre un caballo encabritado, en una peana de piedra; mira hacia la rotonda (este, a lo largo de la avenida)
            ya_ = math.atan2(-20.0, 200.0); f_ = np.array([math.cos(ya_), 0.0, math.sin(ya_)]); sd_ = np.array([-math.sin(ya_), 0.0, math.cos(ya_)]); up_ = np.array([0.0, 1.0, 0.0])
            PH = 1.45; base_ = np.array([ax_, g_ + PH, az_])
            W_ = lambda x, y, z: base_ + f_ * (x - 0.55) + up_ * y + sd_ * z                                       # ejes del caballo: x hacia delante, y arriba, z al costado
            bronze = 0x4d4637
            lm_parts.append(box_at(ax_, az_, g_ - 0.2, g_ + 0.25, 2.9, 1.9, -ya_, hexrgb(0x9f998d)))            # zócalo
            lm_parts.append(box_at(ax_, az_, g_ + 0.25, g_ + PH, 2.5, 1.5, -ya_, hexrgb(0xbab3a5)))              # peana de piedra
            def _blob(c, r3, tilt=0.0):                                                                          # elipsoide de bronce (tilt: cabeceo en el plano del caballo)
                m = trimesh.creation.icosphere(subdivisions=2, radius=1.0); V0 = np.asarray(m.vertices) * np.asarray(r3)
                ct, st = math.cos(tilt), math.sin(tilt); V0 = np.column_stack([V0[:, 0] * ct - V0[:, 1] * st, V0[:, 0] * st + V0[:, 1] * ct, V0[:, 2]])
                V_ = np.array([W_(*(np.asarray(c) + v)) for v in V0]); lm_parts.append((V_, np.asarray(m.faces), np.tile(hexrgb(bronze), (len(V_), 1))))
            def _limb(*pts, r=0.09):
                for q in range(len(pts) - 1): _bar(W_(*pts[q]), W_(*pts[q + 1]), r, bronze, 7)
            T = math.radians(36)
            _blob((0.45, 1.32, 0.0), (0.88, 0.42, 0.36), T)                                                      # tronco encabritado
            _blob((-0.05, 0.98, 0.0), (0.42, 0.4, 0.34), T)                                                      # grupa
            _limb((1.02, 1.78, 0.0), (1.28, 2.42, 0.0), r=0.2)                                                   # cuello
            _blob((1.47, 2.5, 0.0), (0.34, 0.14, 0.13), -0.55)                                                   # cabeza
            _limb((1.2, 2.38, 0.0), (0.95, 2.05, 0.0), r=0.07)                                                   # crin
            for z_ in (-0.2, 0.2):
                _limb((-0.05, 0.95, z_), (0.05, 0.5, z_ * 1.1), (-0.25, 0.02, z_ * 1.1), r=0.1)                 # patas traseras apoyadas
                _limb((0.98, 1.6, z_), (1.4, 1.52 + (0.1 if z_ > 0 else -0.05), z_), (1.32, 1.12 + (0.12 if z_ > 0 else 0.0), z_), r=0.08)   # manos al aire, dobladas
            _limb((-0.38, 1.1, 0.0), (-0.62, 0.7, 0.0), (-0.58, 0.3, 0.0), r=0.08)                              # cola
            _blob((0.5, 2.12, 0.0), (0.19, 0.36, 0.21), 0.25)                                                    # jinete: torso
            _blob((0.6, 2.62, 0.0), (0.12, 0.14, 0.12))                                                          # cabeza
            for z_ in (-0.26, 0.26):
                _limb((0.42, 1.8, z_ * 0.7), (0.78, 1.5, z_ * 1.35), (0.62, 1.05, z_ * 1.35), r=0.085)           # piernas abrazando el caballo
            _limb((0.55, 2.38, 0.2), (0.7, 2.7, 0.32), (0.82, 3.05, 0.3), r=0.065)                               # brazo en alto
            _limb((0.55, 2.38, -0.2), (0.82, 2.2, -0.22), (1.05, 2.18, -0.1), r=0.065)                           # brazo con las riendas
            ob_r = 1.7
        elif kind_ == "reloj":
            # reloj de sol: esfera circular de piedra con marcas horarias y gnomon de acero inclinado a la latitud (38,3°) hacia el norte (-z)
            lm_parts.append(cyl_at(ax_, az_, g_, g_ + 0.7, 4.2, hexrgb(0xd8d2c4), 32))
            for k in range(13):
                a_ = math.pi * k / 12
                lm_parts.append(box_at(ax_ + math.cos(a_) * 3.5, az_ + math.sin(a_) * 3.5, g_ + 0.7, g_ + 0.76, 0.9, 0.18, -a_, hexrgb(0x3a3a3a)))
            L_ = 3.6; H_ = L_ * math.tan(math.radians(38.3))
            _plate([[ax_, g_ + 0.7, az_ + L_ / 2], [ax_, g_ + 0.7, az_ - L_ / 2], [ax_, g_ + 0.7 + H_, az_ - L_ / 2]], 0.16, 0x6f7377)
            ob_r = 4.4
        elif kind_ == "fuente_denia":
            # gran fuente de la Av. de Dénia: vaso circular, surtidor central cónico y un anillo de chorros en arco que caen hacia dentro
            R0 = 22.0; water = hexrgb(0x3f9bc4); foam = 0xeaf3f6
            lm_parts.append(cyl_at(ax_, az_, g_ - 0.3, g_ + 0.6, R0 + 0.6, hexrgb(0xcfc8b8), 48))
            lm_parts.append(cyl_at(ax_, az_, g_ + 0.6, g_ + 0.7, R0 - 0.2, water, 48))
            m = trimesh.creation.cone(radius=1.6, height=7.5, sections=16); m.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, [1, 0, 0]))
            m.apply_translation([ax_, g_ + 0.7, az_]); V_ = np.asarray(m.vertices); lm_parts.append((V_, np.asarray(m.faces), np.tile(hexrgb(foam), (len(V_), 1))))
            for k in range(24):
                a_ = k * 2 * math.pi / 24; c_, s_ = math.cos(a_), math.sin(a_)
                pts_ = [[ax_ + c_ * (R0 - 0.5 - 6.0 * t), g_ + 0.7 + 4.0 * math.sin(math.pi * t), az_ + s_ * (R0 - 0.5 - 6.0 * t)] for t in (0, 0.25, 0.5, 0.75, 1.0)]
                for q in range(4): _bar(pts_[q], pts_[q + 1], 0.12, foam, 5)
                lm_parts.append(cyl_at(ax_ + c_ * (R0 - 6.5), az_ + s_ * (R0 - 6.5), g_ + 0.7, g_ + 0.78, 0.6, hexrgb(foam), 8))
            ob_r = R0 + 0.6
        lm_obst.append({"id": -5, "h": 3, "p": [[round(ax_ + ob_r * math.cos(a_ * math.pi / 8), 2), round(az_ + ob_r * math.sin(a_ * math.pi / 8), 2)] for a_ in range(17)]})
    # --- paseo azul del Postiguet: barandilla azul del lado de la arena (postes cada 2 m, pasamanos y travesaño; huecos para las bajadas a la playa) ---
    if paseo_line is not None:
        _pw = paseo.intersection(walk)                                                          # ancho real del paseo construido (puede ser menor que el nominal)
        _hw = min(PASEO_HW, _pw.area / max(paseo_line.length, 1.0) / 2.0) if not _pw.is_empty else PASEO_HW
        _sides = [paseo_line.parallel_offset(_hw - 0.1, sd_) for sd_ in ("left", "right")]
        _sides = [g_ for g_ in _sides if not g_.is_empty]
        if _sides:
            rail_ = min(_sides, key=lambda g_: G["SEA"].distance(g_.interpolate(0.5, normalized=True)))     # la del lado del mar
            Lr = rail_.length; blue_ = 0x1f5fb8; d_ = 0.0
            while d_ < Lr - 2.0:
                if (d_ % 55.0) > 50.0: d_ += 2.0; continue                                  # bajada a la arena
                a_, b_ = rail_.interpolate(d_), rail_.interpolate(min(d_ + 2.0, Lr))
                if not (x0 <= a_.x < x1 and z0 <= a_.y < z1): d_ += 2.0; continue
                ga_, gb_ = float(hf(a_.x, a_.y)) + 0.13, float(hf(b_.x, b_.y)) + 0.13
                _bar([a_.x, ga_, a_.y], [a_.x, ga_ + 1.0, a_.y], 0.035, blue_, 6)
                _bar([a_.x, ga_ + 1.0, a_.y], [b_.x, gb_ + 1.0, b_.y], 0.03, blue_, 6)
                _bar([a_.x, ga_ + 0.5, a_.y], [b_.x, gb_ + 0.5, b_.y], 0.02, blue_, 5)
                d_ += 2.0
    # --- Glorieta de la Estrella: fuente con cascada (cuenco de piedra, agua, caída blanca, montículo con escultura de acero) ---
    if x0 <= EST_C[0] < x1 and z0 <= EST_C[1] < z1:
        ex_, ez_ = EST_C; ge_ = float(hf(ex_, ez_)); RI = EST_R
        stone_ = hexrgb(0x8b7e69); water_ = hexrgb(0x3f9bc4); foam_ = hexrgb(0xeaf3f6); grass_ = hexrgb(0x3d7a34); steel_ = hexrgb(0xb7bcc0)
        lm_parts.append(cyl_at(ex_, ez_, ge_ - 0.3, ge_ + 0.15, RI + 0.8, water_, 40))                                                       # cuenco bajo en el que cae el agua
        lm_parts.append(cyl_at(ex_, ez_, ge_ - 0.3, ge_ + 1.15, RI, stone_, 40))                                                             # muro de piedra
        lm_parts.append(cyl_at(ex_, ez_, ge_ + 1.15, ge_ + 1.25, RI - 0.1, hexrgb(0xa09378), 40))                                            # coronación
        lm_parts.append(cyl_at(ex_, ez_, ge_ + 1.25, ge_ + 1.45, RI - 1.3, water_, 40))                                                      # agua de la balsa
        lm_parts.append(cyl_at(ex_, ez_, ge_ + 1.25, ge_ + 2.3, RI - 3.6, grass_, 32))                                                       # montículo de césped
        for k in range(36):                                                                                                                  # cascada: láminas de agua blanca sobre el muro
            a_ = k * 2 * math.pi / 36
            if (k % 6) == 5: continue
            px, pz = ex_ + math.cos(a_) * (RI + 0.06), ez_ + math.sin(a_) * (RI + 0.06)
            lm_parts.append(box_at(px, pz, ge_ + 0.1, ge_ + 1.2, 0.5, 0.12, -a_ + math.pi / 2, foam_))
        for k in range(3):                                                                                                                   # escultura de acero (asterisco)
            lm_parts.append(box_at(ex_, ez_, ge_ + 4.4, ge_ + 4.7, 6.4, 0.3, k * math.pi / 3, steel_))
        # la escultura es la fuente: surtidor central y un chorro que cae desde cada punta de la estrella hasta el agua
        lm_parts.append(cyl_at(ex_, ez_, ge_ + 4.7, ge_ + 7.4, 0.16, foam_, 8))
        lm_parts.append(cyl_at(ex_, ez_, ge_ + 7.4, ge_ + 7.47, 0.8, foam_, 12))
        for k in range(6):
            a_ = k * math.pi / 3
            tx_, tz_ = ex_ + math.cos(a_) * 3.2, ez_ + math.sin(a_) * 3.2
            lm_parts.append(cyl_at(tx_, tz_, ge_ + 2.3, ge_ + 4.4, 0.07, foam_, 6))                                                          # chorro que cae
            lm_parts.append(cyl_at(tx_, tz_, ge_ + 2.3, ge_ + 2.38, 0.55, foam_, 10))                                                        # salpicadura sobre el agua
            lm_parts.append(cyl_at(tx_, tz_, ge_ + 4.4, ge_ + 5.2, 0.07, foam_, 6))                                                          # chorro que sale hacia arriba
        lm_parts.append(box_at(ex_, ez_, ge_ + 2.3, ge_ + 4.6, 0.35, 0.35, 0.0, steel_))
        lm_obst.append({"id": -5, "h": 3, "p": [[round(ex_ + (RI + 1.0) * math.cos(a_ * math.pi / 12), 2), round(ez_ + (RI + 1.0) * math.sin(a_ * math.pi / 12), 2)] for a_ in range(25)]})
    # --- La Isleta (rotonda de la Albufereta): pirámide de varillas de acero de Sempere, fuente con borde de piedra y el delfín ---
    if x0 <= 2993 < x1 and z0 <= -2214 < z1:
        pir = Polygon(ISLETA_PIR); pc = pir.centroid; gp = float(hf(pc.x, pc.y)); (ax, az), (bx, bz) = ISLETA_PIR[0], ISLETA_PIR[1]
        pang = -math.atan2(bz - az, bx - ax); side = math.hypot(bx - ax, bz - az); steel = hexrgb(0xcdd1d6)
        lm_parts.append(box_at(pc.x, pc.y, gp - 0.3, gp + 0.5, side + 0.8, side + 0.8, pang, hexrgb(0xd9d3c4)))                      # basamento
        NS = 16
        for k in range(NS):                                                                                                       # marcos cuadrados escalonados de varilla: la pirámide calada de Sempere
            f = 1 - k / NS; w_ = side * f; y_ = gp + 0.5 + k * 0.42
            for (ox, oz, sx_, sz_) in ((0, w_ / 2, w_, 0.07), (0, -w_ / 2, w_, 0.07), (w_ / 2, 0, 0.07, w_), (-w_ / 2, 0, 0.07, w_)):
                c_, s_ = math.cos(-pang), math.sin(-pang); px_, pz_ = pc.x + ox * c_ - oz * s_, pc.y + ox * s_ + oz * c_
                lm_parts.append(box_at(px_, pz_, y_, y_ + 0.07, sx_, sz_, pang, steel))
        for sx_ in (-1, 1):                                                                                                       # aristas inclinadas
            for sz_ in (-1, 1):
                c_, s_ = math.cos(-pang), math.sin(-pang); hx_, hz_ = sx_ * side / 2, sz_ * side / 2
                m = trimesh.creation.cylinder(radius=0.06, segment=[[pc.x + hx_ * c_ - hz_ * s_, gp + 0.5, pc.y + hx_ * s_ + hz_ * c_], [pc.x, gp + 0.5 + NS * 0.42, pc.y]], sections=6)
                V_ = np.asarray(m.vertices); lm_parts.append((V_, np.asarray(m.faces), np.tile(steel, (len(V_), 1))))
        fp = Polygon(ISLETA_FONT); gf = float(hf(fp.centroid.x, fp.centroid.y))
        for pl_, y0_, h_, col_ in ((fp.buffer(0.6).difference(fp), gf - 0.3, 0.85, hexrgb(0xd8cfbd)), (fp, gf - 0.3, 0.6, hexrgb(0x3f9bc4))):
            for q in getattr(pl_, "geoms", [pl_]):
                m = trimesh.creation.extrude_polygon(q, h_); V_ = np.asarray(m.vertices)[:, [0, 2, 1]] + [0, y0_, 0]
                lm_parts.append((V_, np.asarray(m.faces)[:, ::-1], np.tile(col_, (len(V_), 1))))
        for k in range(9):                                                                                                        # surtidores
            a_ = k * 2 * math.pi / 9; jx, jz = fp.centroid.x + math.cos(a_) * 5.0, fp.centroid.y + math.sin(a_) * 3.5
            lm_parts.append(cyl_at(jx, jz, gf + 0.3, gf + 2.2, 0.09, hexrgb(0xeaf3f6), 6)); lm_parts.append(cyl_at(jx, jz, gf + 0.3, gf + 0.36, 0.5, hexrgb(0xeaf3f6), 8))
        lm_parts.append(cyl_at(fp.centroid.x, fp.centroid.y, gf + 0.3, gf + 3.8, 0.16, hexrgb(0xeaf3f6), 8))
        dx_, dz_ = ISLETA_DELFIN; gd = float(hf(dx_, dz_))                                                                         # delfín saltando sobre una roca
        lm_parts.append(cyl_at(dx_, dz_, gd - 0.3, gd + 1.0, 0.9, hexrgb(0x9d8f78), 10))
        m = trimesh.creation.icosphere(subdivisions=2, radius=1.0); m.apply_scale([0.35, 0.35, 1.3]); m.apply_transform(trimesh.transformations.rotation_matrix(-0.9, [1, 0, 0]))
        m.apply_translation([dx_, gd + 2.1, dz_]); V_ = np.asarray(m.vertices); lm_parts.append((V_, np.asarray(m.faces), np.tile(hexrgb(0x6f7d86), (len(V_), 1))))
        lm_obst.append({"id": -5, "h": 1, "p": [[round(x_, 2), round(z_, 2)] for x_, z_ in fp.buffer(0.6).exterior.coords]})
        lm_obst.append({"id": -5, "h": 3, "p": [[round(x_, 2), round(z_, 2)] for x_, z_ in pir.buffer(0.5).exterior.coords]})
        arc = LineString(ISLETA_FONT[:ISLETA_MURO]).parallel_offset(1.5, "left" if Polygon(ISLETA_FONT).exterior.is_ccw else "right")   # muro curvo de granito por fuera del arco norte
        if arc.is_empty or arc.geom_type != "LineString": arc = LineString(ISLETA_FONT[:ISLETA_MURO])
        ac_ = list(arc.coords); gran = hexrgb(0xb3a89d); gran2 = hexrgb(0x9a8f85)
        for (xa_, za_), (xb_, zb_) in zip(ac_[:-1], ac_[1:]):
            L_ = math.hypot(xb_ - xa_, zb_ - za_)
            if L_ < 0.2: continue
            gm_ = float(hf((xa_ + xb_) / 2, (za_ + zb_) / 2)); an_ = -math.atan2(zb_ - za_, xb_ - xa_)
            lm_parts.append(box_at((xa_ + xb_) / 2, (za_ + zb_) / 2, gm_ - 0.3, gm_ + 1.35, L_ + 0.12, 0.55, an_, gran))
            lm_parts.append(box_at((xa_ + xb_) / 2, (za_ + zb_) / 2, gm_ + 1.35, gm_ + 1.45, L_ + 0.14, 0.65, an_, gran2))
        lm_obst.append({"id": -5, "h": 1, "p": [[round(x_, 2), round(z_, 2)] for x_, z_ in arc.buffer(0.35).exterior.coords]})
        mpt = arc.interpolate(0.5, normalized=True); mp2 = arc.interpolate(0.52, normalized=True); tdx, tdz = mp2.x - mpt.x, mp2.y - mpt.y; tl = math.hypot(tdx, tdz) or 1
        fc = Polygon(ISLETA_FONT).centroid; onx, onz = tdz / tl, -tdx / tl
        if onx * (mpt.x - fc.x) + onz * (mpt.y - fc.y) < 0: onx, onz = -onx, -onz                                                  # normal hacia fuera (la calzada)
        gm_ = float(hf(mpt.x, mpt.y))
        for sg_ in (1, -1):                                                                                                         # «LA ISLETA» en las dos caras del muro
            LM_SIGNS.append(("LA ISLETA", "brand|isleta", mpt.x + onx * sg_ * 0.3, mpt.y + onz * sg_ * 0.3, onx * sg_, onz * sg_, 5.2, gm_ + 0.2, "fascia", 5.2 * 60 / 320))
    # --- Rotonda del Dragón (El Pla): estanque redondo con la serpiente marina de seto saliendo del agua en tres jorobas, y cuatro pilares de piedra ---
    if x0 <= DRAGON_C[0] < x1 and z0 <= DRAGON_C[1] < z1:
        cx_, cz_ = DRAGON_C; gd_ = float(hf(cx_, cz_))
        lm_parts += dragon_parts(cx_, cz_, gd_)
        trees[:] = [t_ for t_ in trees if math.hypot(t_[0] - cx_, t_[1] - cz_) > 13.0]                                            # la isleta queda despejada alrededor del estanque
        lm_obst.append({"id": -5, "h": 1, "p": [[round(cx_ + 8.0 * math.cos(a_ * math.pi / 8), 2), round(cz_ + 8.0 * math.sin(a_ * math.pi / 8), 2)] for a_ in range(17)]})
        for k_ in range(4):
            a_ = math.pi / 4 + k_ * math.pi / 2; px_, pz_ = cx_ + math.cos(a_) * 10.0, cz_ + math.sin(a_) * 10.0
            lm_obst.append({"id": -5, "h": 3, "p": [[round(px_ + 1.0 * math.cos(b_ * math.pi / 4), 2), round(pz_ + 1.0 * math.sin(b_ * math.pi / 4), 2)] for b_ in range(9)]})
    # --- Torre Alacant: forjados blancos volados en cada planta y toldos amarillos en la mayoría de las terrazas (unos bajados, otros recogidos) ---
    tal = [c for c in collid if c["id"] == TALA_ID and c["h"] > 30]
    if tal:
        T_ = unary_union([Polygon(c["p"]).buffer(0.2) for c in tal]).buffer(-0.2)
        T_ = max(getattr(T_, "geoms", [T_]), key=lambda q: q.area)
        H_ = max(c["h"] for c in tal); gT = float(hf(T_.centroid.x, T_.centroid.y)); white = hexrgb(0xf6f4ee); yel = hexrgb(0xf2c230); yel2 = hexrgb(0xe0a91c)
        ring = T_.buffer(1.1, join_style=2).difference(T_.buffer(-0.1, join_style=2))
        nfl = int((H_ - 1.0) // 3.1)
        for k in range(1, nfl + 1):
            for q in getattr(ring, "geoms", [ring]):
                if q.is_empty or q.area < 0.5: continue
                m = trimesh.creation.extrude_polygon(q, 0.28); V_ = np.asarray(m.vertices)[:, [0, 2, 1]] + [0, gT + k * 3.1 - 0.28, 0]
                lm_parts.append((V_, np.asarray(m.faces)[:, ::-1], np.tile(white, (len(V_), 1))))
        ex_ = list(T_.exterior.coords)
        for i_ in range(len(ex_) - 1):
            (ax, az), (bx, bz) = ex_[i_], ex_[i_ + 1]; L_ = math.hypot(bx - ax, bz - az)
            if L_ < 5: continue
            ux, uz = (bx - ax) / L_, (bz - az) / L_; nx_, nz_ = uz, -ux
            if T_.contains(Point((ax + bx) / 2 + nx_ * 1.5, (az + bz) / 2 + nz_ * 1.5)): nx_, nz_ = -nx_, -nz_
            nb = max(1, int(L_ // 3.4)); ang_ = -math.atan2(uz, ux)
            for kk in range(1, nfl):
                yb = gT + kk * 3.1
                for j_ in range(nb):
                    hsh = int(hashlib.md5(f"tal{i_}_{kk}_{j_}".encode()).hexdigest()[:4], 16) % 100
                    if hsh < 25: continue                                                                         # sin toldo
                    t_ = (j_ + 0.5) * L_ / nb; drop = 1.9 if hsh < 70 else 0.45                                     # bajado o recogido
                    px_, pz_ = ax + ux * t_ + nx_ * 0.95, az + uz * t_ + nz_ * 0.95
                    col_ = yel if hsh % 2 else yel2
                    lm_parts.append(box_at(px_, pz_, yb + 3.1 - 0.28 - drop, yb + 3.1 - 0.28, L_ / nb - 0.35, 0.1, ang_, col_))
                    lm_parts.append(box_at(px_ - nx_ * 0.45, pz_ - nz_ * 0.45, yb + 3.1 - 0.42, yb + 3.1 - 0.3, L_ / nb - 0.35, 0.9, ang_, col_))   # caja del toldo
    # --- «Representantes»: torre blanca con bandas horizontales de terrazas en cada planta, algunos toldos naranjas y la antena roja en la azotea ---
    rep = [c for c in collid if c["id"] == REP_ID and c["h"] > 60]
    if rep:
        T_ = unary_union([Polygon(c["p"]).buffer(0.2) for c in rep]).buffer(-0.2)
        T_ = max(getattr(T_, "geoms", [T_]), key=lambda q: q.area)
        H_ = max(c["h"] for c in rep); gR = float(hf(T_.centroid.x, T_.centroid.y)); white = hexrgb(0xf4f1ea)
        ring = T_.buffer(0.85, join_style=2).difference(T_.buffer(-0.15, join_style=2))
        def _ext(pl, y0, h_, col):
            for q in getattr(pl, "geoms", [pl]):
                if q.is_empty or q.area < 0.5: continue
                m = trimesh.creation.extrude_polygon(q, h_); V_ = np.asarray(m.vertices)[:, [0, 2, 1]] + [0, y0, 0]
                lm_parts.append((V_, np.asarray(m.faces)[:, ::-1], np.tile(col, (len(V_), 1))))
        k = 1
        while gR + k * 3.15 < gR + H_ - 1.0:
            _ext(ring, gR + k * 3.15 - 0.3, 0.3, white); k += 1
        ex_ = list(T_.exterior.coords)
        for i_ in range(len(ex_) - 1):                                                                                     # toldos naranjas sueltos colgando bajo algunas terrazas
            (ax, az), (bx, bz) = ex_[i_], ex_[i_ + 1]; L_ = math.hypot(bx - ax, bz - az)
            if L_ < 6: continue
            ux, uz = (bx - ax) / L_, (bz - az) / L_; nx_, nz_ = uz, -ux
            if T_.contains(Point((ax + bx) / 2 + nx_ * 1.5, (az + bz) / 2 + nz_ * 1.5)): nx_, nz_ = -nx_, -nz_
            for kk in range(2, k):
                for j_ in range(int(L_ // 3.5)):
                    if int(hashlib.md5(f"rep{i_}_{kk}_{j_}".encode()).hexdigest()[:4], 16) % 100 >= 6: continue
                    t_ = 1.75 + j_ * 3.5; px_, pz_ = ax + ux * t_ + nx_ * 0.95, az + uz * t_ + nz_ * 0.95; y_ = gR + kk * 3.15 - 0.3
                    lm_parts.append(box_at(px_, pz_, y_ - 1.1, y_, 2.6, 0.12, -math.atan2(uz, ux), hexrgb(0xf07a24)))
            for j_ in range(int(L_ // 1.6) + 1):                                                                           # antena: barrotes rojos alrededor de la azotea
                t_ = min(L_, j_ * 1.6); px_, pz_ = ax + ux * t_, az + uz * t_
                lm_parts.append(box_at(px_, pz_, gR + H_, gR + H_ + 2.6, 0.09, 0.09, 0.0, hexrgb(0xb8322a)))
            lm_parts.append(box_at((ax + bx) / 2, (az + bz) / 2, gR + H_ + 2.5, gR + H_ + 2.65, L_, 0.08, -math.atan2(uz, ux), hexrgb(0xb8322a)))
    # --- mobiliario urbano y terrazas (bancos, papeleras, contenedores, marquesinas…; mesas, sillas y sombrillas con gente sentada) ---
    fur_obst, seats = [], []
    try:
        _fp, fur_obst = furniture_parts(G.get("FURN", []), road_lines, roads_t, walk_t, hf, (x0, z0, x1, z1))
        det.add_parts(_fp)
        if bidx is not None:
            _tp, seats = terrace_parts(G.get("POIS", []), G.get("FURN", []), bshapes, bidx, walk_t, roads_t, hf, (x0, z0, x1, z1))
            det.add_parts(_tp)
    except Exception as ex_:
        print("mobiliario:", tx, tz, repr(ex_), flush=True)
    seats += niza_seats                                                                                                   # gente sentada en las terrazas del paseo de Niça
    DRIVE_K = ("primary", "secondary", "tertiary", "residential", "unclassified", "living_street", "trunk", "primary_link", "secondary_link", "tertiary_link")
    roads_out = [[r["id"], r["k"], (0 if not r["ow"] else 2 if r["rv"] else 1), round(r["w"], 1), [[round(x_, 1), round(z_, 1)] for x_, z_ in r["p"]]]
                 for r in road_lines if r["k"] in DRIVE_K and len(r["p"]) >= 2]
    _tr_r = lambda r_: max(0.5, min(r_[3] / 2, 2.4)) if len(r_) > 3 and r_[2] == 0 else 0.4                                 # radio del tronco (el de un ficus centenario, real)
    tree_obst = [{"id": 0, "h": 4, "p": [[round(x + _tr_r(_) * math.cos(a * math.pi / 4), 2), round(z + _tr_r(_) * math.sin(a * math.pi / 4), 2)] for a in range(9)]} for x, z, *_ in trees]

    # --- puntos de interés con modelo propio: gasolineras (marquesina, surtidores, tótem, tienda) y hospitales (cruz y helipuerto en la azotea) ---
    poi_obst = []
    # marca -> (color principal, color secundario): colores corporativos reales (Repsol naranja/rojo/amarillo, Cepsa rojo, Moeve verde azulado, BP verde/amarillo, Shell amarillo/rojo...)
    BRAND_COL = {"bp": ([0, 150, 60], [255, 214, 0]), "repsol": ([255, 120, 0], [200, 20, 40]), "cepsa": ([220, 30, 40], [255, 255, 255]), "moeve": ([0, 112, 112], [120, 200, 60]),
                 "shell": ([250, 200, 0], [220, 30, 40]), "galp": ([255, 110, 0], [20, 30, 90]), "petroprix": ([0, 90, 170], [255, 214, 0]), "ballenoil": ([0, 110, 180], [255, 214, 0]),
                 "plenoil": ([240, 200, 0], [220, 30, 40]), "plenergy": ([0, 160, 120], [20, 40, 100]), "avia": ([230, 20, 30], [255, 255, 255]), "disa": ([0, 90, 160], [230, 30, 40]),
                 "tamoil": ([0, 70, 150], [230, 30, 40]), "q8": ([0, 70, 160], [255, 214, 0]), "carrefour": ([20, 80, 170], [230, 30, 40]), "eroski": ([220, 30, 40], [255, 255, 255]),
                 "esclatoil": ([0, 110, 180], [255, 255, 255]), "alcampo": ([220, 30, 40], [0, 130, 60]), "gm oil": ([0, 70, 160], [255, 214, 0]), "platinum": ([30, 30, 36], [230, 190, 60]),
                 "campsa": ([220, 30, 40], [255, 214, 0])}

    def brand_cols(lm):
        t = (lm.get("brand", "") + " " + lm.get("name", "")).lower()
        for k_, v_ in BRAND_COL.items():
            if k_ in t: return v_
        return ([30, 100, 170], [255, 255, 255])

    def brand_col(lm): return brand_cols(lm)[0]

    def rect_obst(cx, cz, ux, uz, sx, sz, h):
        vx, vz = -uz, ux
        pts = [(cx + ux * a_ + vx * b_, cz + uz * a_ + vz * b_) for a_, b_ in ((-sx / 2, -sz / 2), (sx / 2, -sz / 2), (sx / 2, sz / 2), (-sx / 2, sz / 2), (-sx / 2, -sz / 2))]
        poi_obst.append({"id": 0, "h": h, "p": [[round(a_, 2), round(b_, 2)] for a_, b_ in pts]})

    extra_signs = list(LM_SIGNS); LM_SIGNS.clear()                                                              # rótulos de marca fuera de fachadas (canto de la marquesina, tótem)

    def fuel_station(lm):
        pol = None
        if lm.get("poly") and len(lm["poly"]) >= 4:
            try: pol = Polygon(lm["poly"]).buffer(0)
            except Exception: pol = None
            if pol is not None and (pol.is_empty or not isinstance(pol, Polygon)): pol = None
        osm_can = None
        if lm.get("canopy"):                                                                                    # marquesina dibujada en OSM como edificio: se usa su huella tal cual
            cel = next((e_ for e_ in gather(tx, tz, "building") if e_.get("id") == lm["canopy"]), None)
            if cel is not None:
                try: osm_can = Polygon([P(q_) for q_ in cel["geometry"]]).buffer(0)
                except Exception: osm_can = None
                if osm_can is not None and (osm_can.is_empty or not isinstance(osm_can, Polygon)): osm_can = None
        if osm_can is not None: pol = osm_can
        big = pol is not None and pol.area >= 120
        cx, cz = (pol.centroid.x, pol.centroid.y) if pol is not None else (lm["x"], lm["z"])
        if big:
            rc_ = list(pol.minimum_rotated_rectangle.exterior.coords)[:4]
            e1 = (rc_[1][0] - rc_[0][0], rc_[1][1] - rc_[0][1]); e2 = (rc_[2][0] - rc_[1][0], rc_[2][1] - rc_[1][1])
            axv = e1 if math.hypot(*e1) >= math.hypot(*e2) else e2; Ls = max(math.hypot(*e1), math.hypot(*e2)); Ws = min(math.hypot(*e1), math.hypot(*e2))
            ln = math.hypot(*axv); ux, uz = axv[0] / ln, axv[1] / ln
            can_l = max(10.0, min(22.0, Ls * 0.62)); can_w = max(6.5, min(12.0, Ws * 0.55))
            if osm_can is not None: can_l, can_w = Ls, Ws
        else:
            bd, ux, uz = 1e9, 1.0, 0.0
            for r_ in road_lines:
                q_ = r_["p"]
                for i_ in range(len(q_) - 1):
                    ax_, az_ = q_[i_]; bx_, bz_ = q_[i_ + 1]; dx_, dz_ = bx_ - ax_, bz_ - az_; l2 = dx_ * dx_ + dz_ * dz_
                    if l2 < 0.01: continue
                    t_ = max(0.0, min(1.0, ((cx - ax_) * dx_ + (cz - az_) * dz_) / l2)); d_ = math.hypot(cx - (ax_ + t_ * dx_), cz - (az_ + t_ * dz_))
                    if d_ < bd: bd, ux, uz = d_, dx_ / math.sqrt(l2), dz_ / math.sqrt(l2)
            can_l, can_w = 14.0, 8.0
        vx, vz = -uz, ux; ang = -math.atan2(uz, ux)
        y0 = float(hf(cx, cz)); _c1, _c2 = brand_cols(lm); col = _c1 + [255]; col2 = _c2 + [255]
        cepsa = "cepsa" in (lm.get("brand", "") + " " + lm.get("name", "")).lower()
        if cepsa:                                                                                               # Cepsa (fotos del usuario): canto rojo alto con el nombre en blanco, pilares rojos
            det.add_parts([box_at(cx, cz, y0 + 5.0, y0 + 5.3, can_l, can_w, ang, [240, 240, 236, 255])])
            det.add_parts([box_at(cx, cz, y0 + 4.0, y0 + 5.0, can_l + 0.2, can_w + 0.2, ang, col)])
            det.add_parts([box_at(cx, cz, y0 + 3.9, y0 + 4.0, can_l - 0.4, can_w - 0.4, ang, [236, 236, 232, 255])])   # techo blanco bajo la marquesina
            Wf = min(4.8, can_l * 0.45)
            for sd in (-1, 1):                                                                                  # «CEPSA» en los dos cantos largos
                extra_signs.append(("CEPSA", "brand|cepsa", cx + vx * sd * (can_w / 2 + 0.1), cz + vz * sd * (can_w / 2 + 0.1), vx * sd, vz * sd, Wf, y0 + 4.05, "fascia", Wf * 60 / 320))
        else:
            det.add_parts([box_at(cx, cz, y0 + 4.75, y0 + 5.2, can_l, can_w, ang, [238, 238, 234, 255])])           # cubierta
            det.add_parts([box_at(cx, cz, y0 + 4.45, y0 + 4.75, can_l + 0.2, can_w + 0.2, ang, col)])             # franja de color de la marca
            det.add_parts([box_at(cx, cz, y0 + 4.3, y0 + 4.45, can_l + 0.25, can_w + 0.25, ang, col2)])            # filete del color secundario
        nps = 2 if can_l < 20 else 3
        for a_ in [(-1 + 2 * i_ / (nps - 1)) for i_ in range(nps)]:
            for b_ in (-1, 1):
                det.add_parts([box_at(cx + ux * a_ * (can_l / 2 - 0.8) + vx * b_ * (can_w / 2 - 0.8), cz + uz * a_ * (can_l / 2 - 0.8) + vz * b_ * (can_w / 2 - 0.8), y0, y0 + (3.9 if cepsa else 4.5), 0.45, 0.45, ang, col if cepsa else [205, 205, 200, 255])])
        for sd in (-1, 1):                                                                                      # dos islas con dos surtidores cada una
            ix, iz = cx + vx * sd * can_w * 0.2, cz + vz * sd * can_w * 0.2
            det.add_parts([box_at(ix, iz, y0, y0 + 0.2, can_l * 0.7, 1.2, ang, [128, 128, 132, 255])])
            rect_obst(ix, iz, ux, uz, can_l * 0.7, 1.2, 1.4)
            for k_ in (-1, 1):
                px, pz = ix + ux * k_ * can_l * 0.2, iz + uz * k_ * can_l * 0.2
                det.add_parts([box_at(px, pz, y0 + 0.2, y0 + 1.75, 0.6, 0.42, ang, col)])
                det.add_parts([box_at(px, pz, y0 + 1.2, y0 + 1.55, 0.62, 0.44, ang, [30, 34, 40, 255])])
        sgn = (1 if (lm["id"] % 2) else -1)
        if osm_can is not None: sgn = 1 if (-ux + uz) > 0 else -1                                                 # tótem en el extremo suroeste (por donde se entra desde el centro)
        mx, mz = cx + ux * (can_l / 2 + 3.2) * sgn, cz + uz * (can_l / 2 + 3.2) * sgn   # tótem de precios
        if cepsa:                                                                                               # tótem Cepsa: columna roja de 8 m con el nombre arriba y los precios debajo
            det.add_parts([box_at(mx, mz, y0, y0 + 8.0, 0.4, 1.9, ang, col)])
            for sd in (-1, 1): extra_signs.append(("CEPSA", "brand|cepsa", mx + ux * sd * 0.21, mz + uz * sd * 0.21, ux * sd, uz * sd, 1.7, y0 + 7.1, "fascia", 1.7 * 60 / 320))
            det.add_parts([box_at(mx, mz, y0 + 4.2, y0 + 6.6, 0.44, 1.5, ang, [250, 250, 246, 255])])
            for _k in range(5): det.add_parts([box_at(mx, mz, y0 + 4.35 + _k * 0.44, y0 + 4.65 + _k * 0.44, 0.48, 1.2, ang, [200, 30, 40, 255])])   # filas de precios
        else:
          det.add_parts([box_at(mx, mz, y0, y0 + 7.0, 0.3, 0.3, ang, [70, 72, 78, 255])])
          det.add_parts([box_at(mx, mz, y0 + 4.6, y0 + 7.4, 0.35, 2.2, ang, col)])                                # tótem: cabecera con el color de la marca (y su logotipo en el rótulo de la fachada)
          det.add_parts([box_at(mx, mz, y0 + 6.1, y0 + 7.3, 0.4, 2.0, ang, col2)])                                # cuadro de logotipo en el color secundario
          det.add_parts([box_at(mx, mz, y0 + 6.45, y0 + 6.95, 0.44, 1.2, ang, col)])
          det.add_parts([box_at(mx, mz, y0 + 4.9, y0 + 5.9, 0.4, 1.9, ang, [250, 250, 246, 255])])
          for _k in range(3): det.add_parts([box_at(mx, mz, y0 + 5.0 + _k * 0.3, y0 + 5.2 + _k * 0.3, 0.46, 1.5, ang, [20, 20, 24, 255])])   # filas de precios
        if big and pol.area >= 260 and osm_can is None:                                                                             # tienda
            kx, kz = cx + vx * (can_w / 2 + 3.4), cz + vz * (can_w / 2 + 3.4)
            det.add_parts([box_at(kx, kz, y0, y0 + 3.2, 6.5, 4.0, ang, [236, 232, 222, 255])])
            det.add_parts([box_at(kx - vx * 2.02, kz - vz * 2.02, y0 + 0.4, y0 + 2.6, 5.4, 0.1, ang, [38, 52, 62, 255])])
            det.add_parts([box_at(kx, kz, y0 + 3.2, y0 + 3.5, 6.8, 4.3, ang, col)])
            rect_obst(kx, kz, ux, uz, 6.5, 4.0, 3.2)

    def hospital_roof(lm):
        pt = Point(lm["x"], lm["z"]); cand = None; area_best = 0.0
        for b_ in collid:
            if len(b_["p"]) < 4: continue
            try: bp = Polygon(b_["p"]).buffer(0)
            except Exception: continue
            if bp.is_empty or not isinstance(bp, Polygon): continue
            if (bp.contains(pt) or bp.distance(pt) < 8) and bp.area > area_best: cand, area_best = (b_, bp), bp.area
        if cand is None or area_best < 300: return
        b_, bp = cand
        ext = list(bp.exterior.coords); top = float(hf([c[0] for c in ext], [c[1] for c in ext]).max()) + b_["h"]
        rp = bp.representative_point(); rx, rz = rp.x, rp.y
        det.add_parts([box_at(rx, rz, top, top + 0.9, 0.3, 0.3, 0.0, [90, 90, 94, 255])])
        det.add_parts([box_at(rx, rz, top + 0.9, top + 7.4, 0.5, 7.0, 0.0, [250, 250, 250, 255])])               # cartel vertical con cruz
        det.add_parts([box_at(rx, rz, top + 3.0, top + 5.2, 0.6, 1.4, 0.0, [196, 26, 38, 255])])
        det.add_parts([box_at(rx, rz, top + 3.8, top + 4.4, 0.6, 4.6, 0.0, [196, 26, 38, 255])])
        if area_best >= 1200:                                                                                   # helipuerto
            hp = bp.buffer(-9)
            if not hp.is_empty and isinstance(hp, Polygon): hx, hz = hp.centroid.x, hp.centroid.y
            else: hx, hz = bp.centroid.x, bp.centroid.y
            if math.hypot(hx - rx, hz - rz) >= 10 and bp.contains(Point(hx, hz)):
                det.add_parts([box_at(hx, hz, top, top + 0.14, 13.0, 13.0, 0.0, [60, 84, 74, 255])])
                det.add_parts([box_at(hx - 2.0, hz, top + 0.14, top + 0.2, 0.8, 5.0, 0.0, [244, 244, 240, 255])])
                det.add_parts([box_at(hx + 2.0, hz, top + 0.14, top + 0.2, 0.8, 5.0, 0.0, [244, 244, 240, 255])])
                det.add_parts([box_at(hx, hz, top + 0.14, top + 0.2, 4.0, 0.8, 0.0, [244, 244, 240, 255])])

    def civic_model(lm, kind):
        """Edificios de servicio con modelo propio sobre su fachada a la calle: comisaría (franja azul y blanca, barra de luces, banderas),
        parque de bomberos (tres puertas de garaje, franja roja, torre de mangueras) y estación (marquesina y reloj)."""
        pt = Point(lm["x"], lm["z"]); cand = None; area_best = 0.0
        for b_ in collid:
            if len(b_["p"]) < 4: continue
            try: bp = Polygon(b_["p"]).buffer(0)
            except Exception: continue
            if bp.is_empty or not isinstance(bp, Polygon): continue
            if (bp.contains(pt) or bp.distance(pt) < 8) and bp.area > area_best: cand, area_best = (b_, bp), bp.area
        if cand is None or area_best < 120: return
        b_, bp = cand
        ring = list(bp.exterior.coords); best = None
        for a_, c_ in zip(ring[:-1], ring[1:]):
            dx_, dz_ = c_[0] - a_[0], c_[1] - a_[1]; L_ = math.hypot(dx_, dz_)
            if L_ < 6.0: continue
            tx_, tz_ = dx_ / L_, dz_ / L_; nx_, nz_ = -tz_, tx_
            mx_, mz_ = (a_[0] + c_[0]) / 2, (a_[1] + c_[1]) / 2
            if bp.contains(Point(mx_ + nx_ * 0.5, mz_ + nz_ * 0.5)): nx_, nz_ = -nx_, -nz_
            d_ = roads.distance(Point(mx_ + nx_ * 3.0, mz_ + nz_ * 3.0))
            if best is None or d_ < best[0]: best = (d_, mx_, mz_, tx_, tz_, nx_, nz_, L_)
        if best is None or best[0] > 25: return
        _, mx_, mz_, tx_, tz_, nx_, nz_, L_ = best
        if not (x0 <= mx_ < x1 and z0 <= mz_ < z1): return
        y0 = float(hf(mx_, mz_)); ang = -math.atan2(tz_, tx_)
        top = float(hf([c_[0] for c_ in ring], [c_[1] for c_ in ring]).max()) + b_["h"]
        rp = bp.representative_point()
        BLUE = [24, 64, 150, 255]; WHITE = [244, 244, 240, 255]; RED = [196, 30, 36, 255]; GREY = [96, 100, 106, 255]

        def on(o, d):                                   # punto de la fachada: o a lo largo, d hacia fuera
            return mx_ + tx_ * o + nx_ * d, mz_ + tz_ * o + nz_ * d

        if kind == "police":
            bh = min(b_["h"], 14.0) - 1.4
            for yy, col, hh in ((y0 + bh, BLUE, 0.7), (y0 + bh + 0.7, WHITE, 0.25)):
                cx_, cz_ = on(0, 0.09); det.add_parts([box_at(cx_, cz_, yy, yy + hh, L_ * 0.92, 0.14, ang, col)])
            det.add_parts([box_at(rp.x, rp.y, top, top + 2.2, 0.12, 0.12, 0.0, GREY)])                                  # antena
            det.add_parts([box_at(rp.x - 0.5, rp.y, top + 0.2, top + 0.55, 1.0, 0.4, ang, BLUE), box_at(rp.x + 0.5, rp.y, top + 0.2, top + 0.55, 1.0, 0.4, ang, WHITE)])   # barra de luces
            for o in (-2.2, 2.2):                                                                                       # mástiles con la bandera de España
                px_, pz_ = on(o, 1.5); yb = float(hf(px_, pz_)) + 0.12
                det.add_parts([box_at(px_, pz_, yb, yb + 7.0, 0.08, 0.08, 0.0, GREY)])
                for k_, (col, y1_, y2_) in enumerate(((RED, 6.9, 6.55), ([255, 196, 0, 255], 6.55, 5.95), (RED, 5.95, 5.6))):
                    fx_, fz_ = on(o + 0.95, 1.5)
                    det.add_parts([box_at(fx_, fz_, yb + y2_, yb + y1_, 1.8, 0.05, ang, col)])
        elif kind == "fire":
            dh = 3.3
            for o in (-4.4, 0.0, 4.4):
                cx_, cz_ = on(o, 0.1)
                if abs(o) + 2.0 > L_ / 2: continue
                det.add_parts([box_at(cx_, cz_, y0, y0 + dh + 0.25, 3.9, 0.12, ang, WHITE)])
                cx2_, cz2_ = on(o, 0.18)
                det.add_parts([box_at(cx2_, cz2_, y0, y0 + dh, 3.5, 0.1, ang, RED)])
                cx3_, cz3_ = on(o, 0.24)
                det.add_parts([box_at(cx3_, cz3_, y0 + 2.2, y0 + 2.7, 3.0, 0.06, ang, [40, 52, 64, 255])])             # ventanillas
            cx_, cz_ = on(0, 0.09)
            det.add_parts([box_at(cx_, cz_, y0 + min(b_["h"], 12.0) - 1.2, y0 + min(b_["h"], 12.0) - 0.5, L_ * 0.92, 0.14, ang, RED)])
            det.add_parts([box_at(rp.x, rp.y, top, top + 7.5, 2.4, 2.4, 0.0, RED)])                                        # torre de mangueras
            det.add_parts([box_at(rp.x, rp.y, top + 7.5, top + 7.9, 2.9, 2.9, 0.0, WHITE)])
        elif kind == "train":
            w_ = min(L_ * 0.7, 18.0)
            cx_, cz_ = on(0, 1.7)
            det.add_parts([box_at(cx_, cz_, y0 + 4.2, y0 + 4.5, w_, 3.4, ang, [28, 90, 168, 255])])                        # marquesina de entrada
            for o in (-w_ / 2 + 0.3, w_ / 2 - 0.3):
                px_, pz_ = on(o, 3.1)
                det.add_parts([box_at(px_, pz_, float(hf(px_, pz_)) + 0.1, y0 + 4.2, 0.25, 0.25, 0.0, [200, 200, 196, 255])])
            px_, pz_ = on(w_ / 2 + 2.5, 2.4); yb = float(hf(px_, pz_)) + 0.12
            det.add_parts([box_at(px_, pz_, yb, yb + 8.4, 0.22, 0.22, 0.0, GREY)])                                        # reloj de la estación
            det.add_parts([box_at(px_, pz_, yb + 7.4, yb + 9.0, 1.7, 0.3, ang, [30, 30, 34, 255])])
            det.add_parts([box_at(px_ + nx_ * 0.02, pz_ + nz_ * 0.02, yb + 7.55, yb + 8.85, 1.4, 0.36, ang, [248, 246, 236, 255])])

    # --- velero de regatas en exposición (The Ocean Race, Av. Juan Bautista Lafora): (x, z, rumbo de la proa) ---
    for (bx_, bz_, byaw_) in G.get("DISPLAY_BOATS", [(207.0, -154.0, None)]):
        if not (x0 <= bx_ < x1 and z0 <= bz_ < z1): continue
        if byaw_ is None:                                                    # proa a lo largo de la calle más cercana
            best_ = None
            for r_ in road_lines:
                q_ = r_["p"]
                for i_ in range(len(q_) - 1):
                    ax_, az_ = q_[i_]; bx2_, bz2_ = q_[i_ + 1]; dx_, dz_ = bx2_ - ax_, bz2_ - az_; l2 = dx_ * dx_ + dz_ * dz_
                    if l2 < 1.0: continue
                    t_ = max(0.0, min(1.0, ((bx_ - ax_) * dx_ + (bz_ - az_) * dz_) / l2)); d_ = math.hypot(bx_ - (ax_ + t_ * dx_), bz_ - (az_ + t_ * dz_))
                    if best_ is None or d_ < best_[0]: best_ = (d_, math.atan2(dz_, dx_))
            byaw_ = best_[1] if best_ else 0.0
        _bp, _bo = display_sailboat(bx_, bz_, float(hf(bx_, bz_)), byaw_)
        det.add_parts(_bp); poi_obst += _bo

    special = []

    def emergency_vehicles(lm, kind, n):
        """Aparca n vehículos de emergencia (0 policía, 1 ambulancia, 2 bomberos) en el borde de la calzada más cercana a la entrada."""
        cands = [(lm["x"], lm["z"])] + [tuple(q_) for q_ in (lm.get("poly") or [])]
        best = None
        for (qx, qz) in cands:
            for r_ in road_lines:
                if r_["k"] not in ("primary", "secondary", "tertiary", "residential", "unclassified", "living_street") or r_["w"] < 5.5: continue
                q_ = r_["p"]
                for i_ in range(len(q_) - 1):
                    ax_, az_ = q_[i_]; bx_, bz_ = q_[i_ + 1]; dx_, dz_ = bx_ - ax_, bz_ - az_; l2 = dx_ * dx_ + dz_ * dz_
                    if l2 < 4.0: continue
                    t_ = max(0.0, min(1.0, ((qx - ax_) * dx_ + (qz - az_) * dz_) / l2)); px_, pz_ = ax_ + t_ * dx_, az_ + t_ * dz_; d_ = math.hypot(qx - px_, qz - pz_)
                    if d_ < 40 and (best is None or d_ < best[0]): best = (d_, px_, pz_, dx_ / math.sqrt(l2), dz_ / math.sqrt(l2), r_["w"])
        if best is None: return
        _, px_, pz_, fx_, fz_, w_ = best
        off = w_ / 2 - 1.0
        gap = 7.0 if kind == 2 else 5.8
        for k_ in range(n):
            cx_, cz_ = px_ + (-fz_) * off + fx_ * gap * (k_ - (n - 1) / 2), pz_ + fx_ * off + fz_ * gap * (k_ - (n - 1) / 2)
            if not (x0 <= cx_ < x1 and z0 <= cz_ < z1): continue
            if not roads.contains(Point(cx_, cz_)): continue
            special.append([round(cx_, 2), round(cz_, 2), round(math.atan2(fx_, fz_), 3), kind])
            rect_obst(cx_, cz_, fx_, fz_, 9.2 if kind == 2 else 4.6, 2.0, 2.2)

    def stadium_model(lm):
        """Estadio / plaza de toros: muro exterior, cubierta en voladizo, dos niveles de gradas con pasillo, campo (o arena) y torres de focos.
        La huella de OSM se reduce hacia el centro (escala) para colocar cada anillo; solo se emiten las aristas cuyo punto medio cae en la tesela."""
        det = _Mesh()                                                    # malla propia: va a «Landmark», que no se oculta por distancia como el mobiliario de «Detail»
        try: pg = Polygon(lm["poly"]).buffer(0).simplify(1.5)
        except Exception: return
        if pg.is_empty or not isinstance(pg, Polygon) or pg.area < 3000: return
        ext = list(pg.exterior.coords)[:-1]
        n = len(ext)
        if n < 4: return
        cx, cz = pg.centroid.x, pg.centroid.y
        nm = lm["name"].lower()
        bull = "toros" in nm; athl = "atletismo" in nm
        H = 19.0 if bull else (23.0 if pg.area > 15000 else 13.0)
        gy = [float(hf(x_, z_)) for x_, z_ in ext]
        yb = min(gy); top = max(gy) + H
        yp = float(hf(cx, cz)) + 0.25
        if bull: yp = max(float(hf(cx + (x_ - cx) * f_, cz + (z_ - cz) * f_)) for x_, z_ in ext for f_ in (0.0, 0.3, 0.6)) + 0.25   # ruedo: cota más alta de su huella (el relieve asomaba por la arena)
        CON = [186, 184, 178, 255]; CON2 = [168, 166, 160, 255]; SEAT = [[34, 76, 150, 255], [226, 226, 228, 255], [180, 40, 44, 255]]
        def ring(f): return [(cx + (x_ - cx) * f, cz + (z_ - cz) * f) for x_, z_ in ext]
        R_out, R_roof, R_t1a, R_t1b, R_t2a, R_t2b = ring(1.0), ring(0.785 if bull else 0.82), ring(0.80), ring(0.70), ring(0.67), ring(0.57)
        BF_BAR, BF_CAL, BF_TOP, BF_COL, BF_BACK, NSTEP = 0.575, 0.605, 0.78, 0.80, 0.86, 16     # plaza de toros: barrera, callejón, tendidos, columnas de la grada cubierta, muro del fondo
        for i in range(n):
            j = (i + 1) % n
            mx, mz = (ext[i][0] + ext[j][0]) / 2, (ext[i][1] + ext[j][1]) / 2
            if not (x0 <= mx < x1 and z0 <= mz < z1): continue
            L = math.hypot(ext[j][0] - ext[i][0], ext[j][1] - ext[i][1])
            if L < 0.5: continue
            nx, nz = (ext[j][1] - ext[i][1]) / L, -(ext[j][0] - ext[i][0]) / L
            if nx * (mx - cx) + nz * (mz - cz) < 0: nx, nz = -nx, -nz
            col = (CON if i % 2 == 0 else CON2) if not bull else ([240, 226, 196, 255] if i % 2 == 0 else [236, 221, 190, 255])   # crema claro (fotos aéreas del usuario)
            def P3(r, k, y): return (r[k][0], y, r[k][1])
            # muro exterior (de la cota del terreno al borde superior) con friso oscuro arriba
            det.quad([(ext[i][0], gy[i] - 0.5, ext[i][1]), (ext[j][0], gy[j] - 0.5, ext[j][1]), (ext[j][0], top - 1.4, ext[j][1]), (ext[i][0], top - 1.4, ext[i][1])], (nx, 0.0, nz), col)
            det.quad([P3(R_out, i, top - 1.4), P3(R_out, j, top - 1.4), P3(R_out, j, top), P3(R_out, i, top)], (nx, 0.0, nz), [120, 52, 40, 255] if bull else [70, 74, 82, 255])
            if bull:                                                                                       # dos filas de huecos en arco (planta baja y galería)
                kk = max(1, int(L // 3.8))
                for r_ in range(kk):
                    t0, t1 = (r_ + 0.22) / kk, (r_ + 0.78) / kk
                    xa, za = ext[i][0] + (ext[j][0] - ext[i][0]) * t0 + nx * 0.04, ext[i][1] + (ext[j][1] - ext[i][1]) * t0 + nz * 0.04
                    xb, zb = ext[i][0] + (ext[j][0] - ext[i][0]) * t1 + nx * 0.04, ext[i][1] + (ext[j][1] - ext[i][1]) * t1 + nz * 0.04
                    ya_, yb_ = gy[i] + (gy[j] - gy[i]) * t0, gy[i] + (gy[j] - gy[i]) * t1
                    for (o0, o1, cw) in ((0.4, 4.4, [70, 52, 42, 255]), (top - gy[i] - 8.4, top - gy[i] - 4.6, [132, 86, 52, 255])):   # planta baja oscura; galería alta con celosía de madera
                        det.quad([(xa, ya_ + o0, za), (xb, yb_ + o0, zb), (xb, yb_ + o1, zb), (xa, ya_ + o1, za)], (nx, 0.0, nz), cw)
                        xm_, zm_, ym_ = (xa + xb) / 2, (za + zb) / 2, (ya_ + yb_) / 2; hw_ = 0.5 * (t1 - t0) * L
                        for st_ in range(3):                                                                                # medio punto: tres escalones que redondean el arco
                            f_ = (0.82, 0.55, 0.25)[st_] * hw_; ya0 = o1 + st_ * 0.16 * (hw_ * 2); ya1 = ya0 + 0.16 * (hw_ * 2)
                            ux2, uz2 = (ext[j][0] - ext[i][0]) / L, (ext[j][1] - ext[i][1]) / L
                            det.quad([(xm_ - ux2 * f_, ym_ + ya0, zm_ - uz2 * f_), (xm_ + ux2 * f_, ym_ + ya0, zm_ + uz2 * f_), (xm_ + ux2 * f_, ym_ + ya1, zm_ + uz2 * f_), (xm_ - ux2 * f_, ym_ + ya1, zm_ - uz2 * f_)], (nx, 0.0, nz), cw)
            # cubierta: de la cornisa hacia dentro, algo más baja
            det.quad([P3(R_out, i, top), P3(R_out, j, top), P3(R_roof, j, top - 2.2), P3(R_roof, i, top - 2.2)], (-nx * 0.3, 1.0, -nz * 0.3), [214, 214, 210, 255] if not bull else [196, 94, 56, 255])
            if bull:
                # coso: barrera roja, callejón, tendidos de piedra a escalones con escaleras claras y grada cubierta con columnas bajo el tejado
                def Rf(f_, k_): return (cx + (ext[k_][0] - cx) * f_, cz + (ext[k_][1] - cz) * f_)
                def Q(f_, k_, y_): q_ = Rf(f_, k_); return (q_[0], y_, q_[1])
                yb_, ytt = yp + 1.75, top - 6.2
                det.quad([Q(BF_BAR, i, yp), Q(BF_BAR, j, yp), Q(BF_BAR, j, yp + 1.6), Q(BF_BAR, i, yp + 1.6)], (-nx, 0.0, -nz), [128, 34, 28, 255])      # barrera (tablas rojas)
                det.quad([Q(BF_BAR, i, yp + 1.6), Q(BF_BAR, j, yp + 1.6), Q(BF_BAR + 0.006, j, yp + 1.6), Q(BF_BAR + 0.006, i, yp + 1.6)], (0.0, 1.0, 0.0), [92, 26, 22, 255])
                det.quad([Q(BF_BAR, i, yp + 0.01), Q(BF_BAR, j, yp + 0.01), Q(BF_CAL, j, yp + 0.01), Q(BF_CAL, i, yp + 0.01)], (0.0, 1.0, 0.0), [150, 140, 124, 255])   # callejón
                det.quad([Q(BF_CAL, i, yp), Q(BF_CAL, j, yp), Q(BF_CAL, j, yb_), Q(BF_CAL, i, yb_)], (-nx, 0.0, -nz), [226, 218, 200, 255])                  # contrabarrera
                for s_ in range(NSTEP):                                                                                        # tendidos a escalones
                    f0_ = BF_CAL + (BF_TOP - BF_CAL) * s_ / NSTEP; f1_ = BF_CAL + (BF_TOP - BF_CAL) * (s_ + 1) / NSTEP
                    y0_ = yb_ + (ytt - yb_) * s_ / NSTEP; y1_ = yb_ + (ytt - yb_) * (s_ + 1) / NSTEP
                    det.quad([Q(f0_, i, y1_), Q(f0_, j, y1_), Q(f0_, j, y0_), Q(f0_, i, y0_)], (-nx, 0.0, -nz), [176, 166, 150, 255])                 # contrahuella
                    det.quad([Q(f0_, i, y1_), Q(f0_, j, y1_), Q(f1_, j, y1_), Q(f1_, i, y1_)], (0.0, 1.0, 0.0), [216, 208, 190, 255] if s_ % 2 else [206, 198, 180, 255])
                if i % max(1, n // 10) == 0:                                                                                   # escaleras entre tendidos
                    a_, b_ = Rf(BF_CAL, i), Rf(BF_TOP, i); ux3, uz3 = (ext[j][0] - ext[i][0]) / L, (ext[j][1] - ext[i][1]) / L
                    det.quad([(a_[0], yb_ + 0.06, a_[1]), (a_[0] + ux3 * 1.1, yb_ + 0.06, a_[1] + uz3 * 1.1), (b_[0] + ux3 * 1.1, ytt + 0.06, b_[1] + uz3 * 1.1), (b_[0], ytt + 0.06, b_[1])], (-nx * 0.5, 0.85, -nz * 0.5), [238, 234, 224, 255])
                det.quad([Q(BF_TOP, i, ytt), Q(BF_TOP, j, ytt), Q(BF_BACK, j, ytt), Q(BF_BACK, i, ytt)], (0.0, 1.0, 0.0), [150, 104, 64, 255])      # grada cubierta (tablazón)
                det.quad([Q(BF_BACK, i, ytt), Q(BF_BACK, j, ytt), Q(BF_BACK, j, top - 1.4), Q(BF_BACK, i, top - 1.4)], (-nx, 0.0, -nz), [70, 52, 42, 255])   # fondo en sombra
                det.quad([Q(0.785, i, top - 2.2), Q(0.785, j, top - 2.2), Q(1.0, j, top - 1.4), Q(1.0, i, top - 1.4)], (0.0, -1.0, 0.0), [190, 170, 140, 255])   # intradós del tejado
                cq_ = Rf(BF_COL, i); ang3 = -math.atan2(ext[j][1] - ext[i][1], ext[j][0] - ext[i][0])
                det.add_parts([box_at(cq_[0], cq_[1], ytt, top - 2.0, 0.35, 0.35, ang3, [236, 226, 204, 255])])                                       # columna
                det.add_parts([box_at((Rf(BF_COL, i)[0] + Rf(BF_COL, j)[0]) / 2, (Rf(BF_COL, i)[1] + Rf(BF_COL, j)[1]) / 2, ytt + 0.9, ytt + 1.0, L * BF_COL, 0.1, ang3, [96, 66, 44, 255])])   # barandilla
                for rf_ in (0.40, 0.27):                                                                                       # rayas del tercio en la arena
                    a_, b_ = Rf(rf_, i), Rf(rf_, j); w_ = 0.09
                    det.quad([(a_[0] + nx * w_, yp + 0.04, a_[1] + nz * w_), (b_[0] + nx * w_, yp + 0.04, b_[1] + nz * w_), (b_[0] - nx * w_, yp + 0.04, b_[1] - nz * w_), (a_[0] - nx * w_, yp + 0.04, a_[1] - nz * w_)], (0.0, 1.0, 0.0), [244, 242, 236, 255])
                if i % max(1, n // 4) == 0:                                                                                    # burladeros
                    q_ = Rf(BF_BAR - 0.02, i); det.add_parts([box_at(q_[0], q_[1], yp, yp + 1.6, 2.2, 0.25, -math.atan2(ext[j][1] - ext[i][1], ext[j][0] - ext[i][0]), [128, 34, 28, 255])])
                continue
            # gradas altas, pasillo y gradas bajas (colores a franjas)
            yt1 = top - 3.0; ym = yp + (yt1 - yp) * 0.5; yw = ym - 0.2
            sc = SEAT[(i // 2) % len(SEAT)] if not bull else [206, 186, 150, 255]
            det.quad([P3(R_t1a, i, yt1), P3(R_t1a, j, yt1), P3(R_t1b, j, ym), P3(R_t1b, i, ym)], (-nx * 0.5, 0.85, -nz * 0.5), sc)
            det.quad([P3(R_t1b, i, ym), P3(R_t1b, j, ym), P3(R_t2a, j, yw), P3(R_t2a, i, yw)], (-nx * 0.2, 1.0, -nz * 0.2), [150, 150, 146, 255])
            det.quad([P3(R_t2a, i, yw), P3(R_t2a, j, yw), P3(R_t2b, j, yp + 0.5), P3(R_t2b, i, yp + 0.5)], (-nx * 0.5, 0.85, -nz * 0.5), sc)
            det.quad([P3(R_t2b, i, yp + 0.5), P3(R_t2b, j, yp + 0.5), P3(R_t2b, j, yp + 0.1), P3(R_t2b, i, yp + 0.1)], (-nx, 0.0, -nz), [60, 60, 64, 255])
        # campo (verde) o arena, con la pista de atletismo alrededor
        tb = tbox
        def fill(rg, y, colr):
            try: g = Polygon(rg).buffer(0).intersection(tb)
            except Exception: return
            for gp in polys_of(g):
                if gp.area < 2: continue
                m_ = tri_mesh(gp, y, colr)
                if m_ is not None: det.add_parts([(np.asarray(m_.vertices), np.asarray(m_.faces), np.asarray(m_.visual.vertex_colors))])
        if bull: fill(ring(BF_BAR), yp, [208, 158, 82, 255])                                       # arena
        else:
            if athl or pg.area > 15000: fill(ring(0.57), yp - 0.02, [172, 70, 52, 255])
            fill(ring(0.50 if (athl or pg.area > 15000) else 0.57), yp, [64, 142, 74, 255])
        # torres de focos en las esquinas (salvo la plaza de toros)
        if not bull:
            rc_ = list(pg.minimum_rotated_rectangle.exterior.coords)[:4]
            for k_ in range(4):
                fx_, fz_ = cx + (rc_[k_][0] - cx) * 1.04, cz + (rc_[k_][1] - cz) * 1.04
                if not (x0 <= fx_ < x1 and z0 <= fz_ < z1): continue
                g0 = float(hf(fx_, fz_))
                det.add_parts([box_at(fx_, fz_, g0, top + 14, 0.9, 0.9, 0.0, [150, 150, 154, 255])])
                det.add_parts([box_at(fx_, fz_, top + 14, top + 16.5, 5.0, 1.8, 0.0, [248, 248, 236, 255])])
        (fa_, fb_) = TOROS_FRONT
        fmx, fmz = (fa_[0] + fb_[0]) / 2, (fa_[1] + fb_[1]) / 2
        if bull and pg.buffer(3.0).contains(Point(fmx, fmz)) and x0 <= fmx < x1 and z0 <= fmz < z1:
            # cuerpo de la puerta principal (fotos del usuario): bloque de arenisca crema, torre central escalonada con el rótulo «PLAZA DE TOROS» y escudo,
            # portón de madera en arco con fanal, tres ventanas en arco con contraventanas, taquillas en arco a los lados y dos banderolas de cartel.
            FL_ = math.hypot(fb_[0] - fa_[0], fb_[1] - fa_[1]); ux_, uz_ = (fb_[0] - fa_[0]) / FL_, (fb_[1] - fa_[1]) / FL_
            nx_, nz_ = uz_, -ux_
            if nx_ * (fmx - cx) + nz_ * (fmz - cz) < 0: nx_, nz_ = -nx_, -nz_
            ang_ = -math.atan2(uz_, ux_); g0_ = float(hf(fmx, fmz))
            SAND = [238, 210, 158, 255]; SAND2 = [244, 224, 184, 255]; STONE_ = [214, 198, 160, 255]; WOOD = [122, 66, 40, 255]; DARKW = [58, 40, 32, 255]; SHUT = [150, 96, 52, 255]
            def P_(t, o): return fmx + ux_ * t + nx_ * o, fmz + uz_ * t + nz_ * o
            def B_(t, o, y0_, y1_, su, sn, col_): q_ = P_(t, o); det.add_parts([box_at(q_[0], q_[1], y0_, y1_, su, sn, ang_, col_)])
            yt_ = top + 1.0
            B_(0, -6.0, g0_ - 0.6, yt_, FL_ + 0.6, 12.0, SAND)                                   # cuerpo
            B_(0, -5.8, yt_, yt_ + 0.6, FL_ + 1.4, 12.8, SAND2)                                  # cornisa
            B_(0, 0.1, g0_ - 0.6, g0_ + 1.0, FL_ + 0.8, 0.5, STONE_)                             # zócalo
            B_(0, -3.5, g0_ - 0.6, yt_ + 4.4, 9.0, 7.8, SAND)                                    # torre central (sobresale 0,4 m)
            B_(0, -3.5, yt_ + 4.4, yt_ + 4.9, 9.8, 8.4, SAND2)
            B_(0, -3.5, yt_ + 4.9, yt_ + 6.2, 5.6, 6.0, SAND)                                    # remate escalonado
            B_(0, -3.5, yt_ + 6.2, yt_ + 6.6, 6.2, 6.4, SAND2)
            for t_ in (-4.3, 4.3): B_(t_, 0.5, g0_ - 0.6, yt_ + 4.4, 0.5, 0.25, SAND2)           # pilastras de la torre
            B_(0, 0.42, g0_ - 0.3, g0_ + 7.2, 4.4, 0.25, STONE_)                                 # recerco de piedra del portón
            B_(0, 0.55, g0_, g0_ + 5.0, 3.0, 0.2, WOOD)                                          # portón
            B_(0, 0.58, g0_ + 2.4, g0_ + 2.5, 3.0, 0.2, DARKW)
            B_(0, 0.55, g0_ + 5.0, g0_ + 6.5, 2.4, 0.2, DARKW)                                   # fanal en arco
            B_(0, 0.6, g0_ + 6.5, g0_ + 6.9, 1.4, 0.2, DARKW)
            for t_ in (-2.3, 0.0, 2.3):                                                          # tres ventanas en arco con contraventanas
                B_(t_, 0.5, g0_ + 9.0, g0_ + 11.4, 1.15, 0.2, SHUT)
                B_(t_, 0.5, g0_ + 11.4, g0_ + 11.9, 0.75, 0.2, SHUT)
                B_(t_, 0.6, g0_ + 8.8, g0_ + 9.0, 1.5, 0.3, STONE_)
            B_(0, 0.45, yt_ + 3.2, yt_ + 4.2, 1.3, 0.25, [200, 180, 140, 255])                   # escudo
            for sd_ in (-1, 1):
                for t_ in (7.0, 10.2):                                                           # taquillas en arco (planta baja) y ventanas altas
                    B_(sd_ * t_, 0.15, g0_ + 1.0, g0_ + 2.9, 1.2, 0.2, DARKW)
                    B_(sd_ * t_, 0.15, g0_ + 2.9, g0_ + 3.3, 0.8, 0.2, DARKW)
                    B_(sd_ * t_, 0.15, g0_ + 9.0, g0_ + 11.2, 1.0, 0.2, SHUT)
                B_(sd_ * 8.6, 0.25, g0_ + 4.8, g0_ + 14.5, 1.5, 0.1, [214, 92, 140, 255] if sd_ < 0 else [52, 92, 170, 255])   # banderolas
            sp_ = P_(0, 0.62)
            extra_signs.append(("PLAZA DE TOROS", "brand|toros", sp_[0], sp_[1], nx_, nz_, 6.8, yt_ + 1.4, "fascia", 6.8 * 60 / 320))
        o_ = det.out()
        if o_ is not None: lm_parts.append(o_)
        c_ = pg.centroid
        if x0 <= c_.x < x1 and z0 <= c_.y < z1:
            collid.append({"id": lm["id"], "h": round(top - yb, 1), "p": [[round(x_, 2), round(z_, 2)] for x_, z_ in ext + [ext[0]]]})

    def bus_station(lm):
        """Estación de autobuses: autobuses en dársenas y marquesinas, solo donde hay suelo libre (fuera de edificios y calzada) dentro de la parcela."""
        try: pg = Polygon(lm["poly"]).buffer(0)
        except Exception: return
        if pg.is_empty or not isinstance(pg, Polygon) or pg.area < 1500: return
        rc_ = list(pg.minimum_rotated_rectangle.exterior.coords)[:4]
        e1 = (rc_[1][0] - rc_[0][0], rc_[1][1] - rc_[0][1]); e2 = (rc_[2][0] - rc_[1][0], rc_[2][1] - rc_[1][1])
        axv = e1 if math.hypot(*e1) >= math.hypot(*e2) else e2; Lx = math.hypot(*axv); Ws = min(math.hypot(*e1), math.hypot(*e2))
        ux, uz = axv[0] / Lx, axv[1] / Lx; vx, vz = -uz, ux; ang = -math.atan2(uz, ux)
        cx, cz = pg.centroid.x, pg.centroid.y
        bsh = [Polygon(b_["p"]).buffer(0) for b_ in collid if len(b_["p"]) >= 4]
        allow = pg.buffer(2.0)
        def free(px, pz, sx, sz):
            r_ = Polygon([(px + ux * a_ + vx * b_, pz + uz * a_ + vz * b_) for a_, b_ in ((-sx / 2, -sz / 2), (sx / 2, -sz / 2), (sx / 2, sz / 2), (-sx / 2, sz / 2))])
            if not allow.contains(r_): return False
            if not roads.is_empty and roads.intersects(r_): return False
            return not any(bp.intersects(r_) for bp in bsh)
        nbus = 0
        for row in (-0.34, 0.0, 0.34):                                                       # filas de dársenas a lo ancho de la parcela
            for k_ in range(int(Lx // 13)):
                px = cx + ux * (-Lx / 2 + 7 + k_ * 13) + vx * Ws * row
                pz = cz + uz * (-Lx / 2 + 7 + k_ * 13) + vz * Ws * row
                if not (x0 <= px < x1 and z0 <= pz < z1) or nbus >= 10: continue
                if not free(px, pz, 12.6, 3.2): continue
                special.append([round(px, 2), round(pz, 2), round(math.atan2(ux, uz), 3), 3]); nbus += 1
                rect_obst(px, pz, ux, uz, 12.0, 2.6, 3.2)
                y0 = float(hf(px, pz))
                qx, qz = px + vx * 2.9, pz + vz * 2.9                                        # andén con marquesina al costado de cada autobús
                if free(qx, qz, 12.0, 2.6):
                    det.add_parts([box_at(qx, qz, y0, y0 + 0.22, 12.0, 2.6, ang, [168, 166, 160, 255])])
                    det.add_parts([box_at(qx, qz, y0 + 3.7, y0 + 4.05, 12.0, 2.8, ang, [236, 236, 232, 255])])
                    det.add_parts([box_at(qx, qz, y0 + 3.5, y0 + 3.7, 12.2, 3.0, ang, [28, 90, 168, 255])])
                    for e_ in (-1, 1): det.add_parts([box_at(qx + ux * e_ * 5.6, qz + uz * e_ * 5.6, y0, y0 + 3.6, 0.3, 0.3, ang, [200, 200, 196, 255])])

    for lm in G.get("LANDMARKS", []):
        # los estadios se reparten por teselas aristas a arista; el resto se procesan en la tesela de su centro
        try:
            if lm["id"] == RICO_ID:                                                                 # Rico Pérez: modelo propio (tribuna con visera, lateral de dos anfiteatros, letras)
                _rp, _ro = rico_perez_tile(hf, (x0, z0, x1, z1)); lm_parts += _rp; lm_obst += _ro; continue
            if lm["cat"] == "stadium": stadium_model(lm); continue
            if lm["cat"] == "bus" and lm.get("poly"): bus_station(lm); continue
        except Exception as ex_:
            print("  aviso POI", lm["id"], ex_, flush=True)
        if not (x0 <= lm["x"] < x1 and z0 <= lm["z"] < z1): continue
        try:
            if lm["cat"] == "fuel": fuel_station(lm)
            elif lm["cat"] in ("hospital", "clinic"):
                hospital_roof(lm)
                if lm["cat"] == "hospital": emergency_vehicles(lm, 1, 2)
            elif lm["cat"] == "police": emergency_vehicles(lm, 0, 2); civic_model(lm, "police")
            elif lm["cat"] == "fire": emergency_vehicles(lm, 2, 1); civic_model(lm, "fire")
            elif lm["cat"] == "train": civic_model(lm, "train")
        except Exception as ex_:
            print("  aviso POI", lm["id"], ex_, flush=True)

    # --- muros de piedra (OSM: contención, murallas, muros altos) y escaleras (highway=steps) ---
    wall_obst = []
    WALL_STONES = ([150, 140, 130, 255], [132, 124, 116, 255], [166, 154, 142, 255], [118, 110, 102, 255], [158, 146, 134, 255], [140, 132, 122, 255])
    STONE = [178, 160, 128, 255]; STONE_TOP = [206, 192, 160, 255]; PLASTER = [222, 212, 196, 255]; TREAD = [204, 200, 190, 255]; RISER = [170, 166, 156, 255]

    def height_tag(t):
        try: return float(str(t.get("height", "")).replace("m", "").strip())
        except Exception: return None

    for e in ways(gather(tx, tz, "barrier")):
        t = e["tags"]; pts = [P(q) for q in e["geometry"]]
        if len(pts) < 2: continue
        kind = "city" if (t.get("barrier") == "city_wall" or t.get("historic")) else "retain" if t.get("barrier") == "retaining_wall" else "wall"
        if kind == "city" and in_hill(pts[len(pts) // 2][0], pts[len(pts) // 2][1], hf):                                   # murallas del Benacantil: sillería con talud, adarve, almenas y garitas
            fp_, fo_ = fort_wall(pts, len(pts) > 3 and pts[0] == pts[-1], hf, (x0, z0, x1, z1))
            castle_parts += fp_; wall_obst += fo_
            continue
        htag = height_tag(t)
        th = 0.55 if kind != "wall" else 0.3
        col = PLASTER if (kind == "wall" and t.get("material") not in ("stone", "masonry") and t.get("wall") not in ("dry_stone", "stone")) else STONE
        n_ = len(pts); verts = []
        for i, (px_, pz_) in enumerate(pts):
            ax, az = pts[max(i - 1, 0)]; bx, bz = pts[min(i + 1, n_ - 1)]
            dx, dz = bx - ax, bz - az; l_ = math.hypot(dx, dz) or 1.0
            nx_, nz_ = -dz / l_, dx / l_
            yl, yr, ym = float(hf(px_ + nx_ * 1.3, pz_ + nz_ * 1.3)), float(hf(px_ - nx_ * 1.3, pz_ - nz_ * 1.3)), float(hf(px_, pz_))
            if kind == "retain":
                base = min(yl, yr, ym) - 0.3; top = max(yl, yr, ym) + 0.45
                if htag: top = max(top, base + htag)
                top = max(top, base + 1.0)
            elif kind == "city":
                base = min(yl, yr, ym) - 0.3; top = max(max(yl, yr) + 1.3, base + (htag or 4.5))
            else:
                base = ym - 0.2; top = ym + (htag or 2.2)
            verts.append((px_, pz_, nx_, nz_, base, top))
        for i in range(n_ - 1):
            (xa, za, nxa, nza, ba, ta), (xb, zb, nxb, nzb, bb, tb) = verts[i], verts[i + 1]
            mx, mz = (xa + xb) / 2, (za + zb) / 2
            if not (x0 <= mx < x1 and z0 <= mz < z1): continue
            L = math.hypot(xb - xa, zb - za)
            if L < 0.2: continue
            h = th / 2
            stone_blocks = kind == "wall" and col is STONE and L >= 0.8                                                       # muro de piedra: sillarejo irregular gris en vez de un plano liso
            for sd in (1, -1):
                if stone_blocks:
                    p0_ = (xa + nxa * h * sd, za + nza * h * sd); p1_ = (xb + nxb * h * sd, zb + nzb * h * sd)
                    det.quad([(p0_[0], ba, p0_[1]), (p1_[0], bb, p1_[1]), (p1_[0], tb, p1_[1]), (p0_[0], ta, p0_[1])], (nxa * sd, 0.0, nza * sd), [78, 72, 66, 255])
                    rows_ = max(3, int(round((min(ta, tb) - max(ba, bb)) / 0.45)))
                    for j_ in range(rows_):
                        f0, f1 = (j_ + 0.06) / rows_, (j_ + 0.94) / rows_
                        hj_ = int(hashlib.md5(f"s{round(xa * 3)}_{round(za * 3)}_{j_}_{sd}".encode()).hexdigest()[:8], 16)
                        cut_ = 0.25 + ((hj_ % 100) / 100.0) * 0.5
                        for bi_, (ua, ub) in enumerate(((0.015, cut_ - 0.015), (cut_ + 0.015, 0.985))):
                            hb_ = (hj_ >> (4 + bi_ * 3)) % 97; ox_, oz_ = nxa * sd * 0.03, nza * sd * 0.03
                            ya0, yb0 = ba + (bb - ba) * ua, ba + (bb - ba) * ub; yta, ytb = ta + (tb - ta) * ua, ta + (tb - ta) * ub
                            xa_, za_ = p0_[0] + (p1_[0] - p0_[0]) * ua + ox_, p0_[1] + (p1_[1] - p0_[1]) * ua + oz_
                            xb_, zb_ = p0_[0] + (p1_[0] - p0_[0]) * ub + ox_, p0_[1] + (p1_[1] - p0_[1]) * ub + oz_
                            det.quad([(xa_, ya0 + (yta - ya0) * f0, za_), (xb_, yb0 + (ytb - yb0) * f0, zb_), (xb_, yb0 + (ytb - yb0) * f1, zb_), (xa_, ya0 + (yta - ya0) * f1, za_)],
                                     (nxa * sd, 0.0, nza * sd), WALL_STONES[hb_ % len(WALL_STONES)])
                    continue
                det.quad([(xa + nxa * h * sd, ba, za + nza * h * sd), (xb + nxb * h * sd, bb, zb + nzb * h * sd),
                          (xb + nxb * h * sd, tb, zb + nzb * h * sd), (xa + nxa * h * sd, ta, za + nza * h * sd)], (nxa * sd, 0.0, nza * sd), col)
            det.quad([(xa + nxa * h, ta, za + nza * h), (xb + nxb * h, tb, zb + nzb * h), (xb - nxb * h, tb, zb - nzb * h), (xa - nxa * h, ta, za - nza * h)], (0.0, 1.0, 0.0), STONE_TOP)
            if stone_blocks and max(float(hf(mx + nxa * 12.0, mz + nza * 12.0)), float(hf(mx - nxa * 12.0, mz - nza * 12.0))) - float(hf(mx, mz)) >= 6.0:       # al pie de un talud: postes naranja sobre el muro
                for q_ in range(max(1, int(L // 3.6))):
                    tq = (q_ + 0.5) / max(1, int(L // 3.6)); qx_, qz_ = xa + (xb - xa) * tq, za + (zb - za) * tq
                    det.add_parts([box_at(qx_, qz_, ta + (tb - ta) * tq, ta + (tb - ta) * tq + 2.6, 0.26, 0.26, -math.atan2(zb - za, xb - xa), hexrgb(0xb8582c))])
            ux, uz = (xb - xa) / L, (zb - za) / L
            wall_obst.append({"id": 0, "h": round(max(ta, tb) - min(ba, bb), 1), "p": [[round(xa + nxa * h * 1.2, 2), round(za + nza * h * 1.2, 2)], [round(xb + nxb * h * 1.2, 2), round(zb + nzb * h * 1.2, 2)],
                                                                                         [round(xb - nxb * h * 1.2, 2), round(zb - nzb * h * 1.2, 2)], [round(xa - nxa * h * 1.2, 2), round(za - nza * h * 1.2, 2)],
                                                                                         [round(xa + nxa * h * 1.2, 2), round(za + nza * h * 1.2, 2)]]})

    for e in hw:
        t = e["tags"]
        if t.get("highway") != "steps" or t.get("area") == "yes": continue
        pts = [P(q) for q in e["geometry"]]
        if len(pts) < 2: continue
        cum = [0.0]
        for i in range(1, len(pts)): cum.append(cum[-1] + math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
        Ls = cum[-1]
        y_a, y_b = float(hf(*pts[0])), float(hf(*pts[-1])); dy = y_b - y_a
        if Ls < 2.0 or abs(dy) < 0.5: continue
        nst = max(3, int(round(abs(dy) / 0.17)))
        wd = height_tag({"height": t.get("width", "")}) or 2.4
        wd = max(1.2, min(wd, 6.0)) / 2

        def at(sv):
            j = 1
            while j < len(cum) - 1 and cum[j] < sv: j += 1
            sl = (cum[j] - cum[j - 1]) or 1.0; tt = max(0.0, min(1.0, (sv - cum[j - 1]) / sl))
            return (pts[j - 1][0] + (pts[j][0] - pts[j - 1][0]) * tt, pts[j - 1][1] + (pts[j][1] - pts[j - 1][1]) * tt, (pts[j][0] - pts[j - 1][0]) / sl, (pts[j][1] - pts[j - 1][1]) / sl)

        for k in range(nst):
            xa, za, dxa, dza = at(k * Ls / nst); xb, zb, dxb, dzb = at((k + 1) * Ls / nst)
            if not (x0 <= (xa + xb) / 2 < x1 and z0 <= (za + zb) / 2 < z1): continue
            yt = y_a + dy * (k + 1) / nst; yb_ = yt - 0.75
            dl = math.hypot(xb - xa, zb - za)
            if dl < 0.05: continue
            ux, uz = (xb - xa) / dl, (zb - za) / dl; px2, pz2 = -uz * wd, ux * wd
            A1, A2, B1, B2 = (xa + px2, za + pz2), (xa - px2, za - pz2), (xb + px2, zb + pz2), (xb - px2, zb - pz2)
            det.quad([(A1[0], yt, A1[1]), (B1[0], yt, B1[1]), (B2[0], yt, B2[1]), (A2[0], yt, A2[1])], (0.0, 1.0, 0.0), TREAD)
            rx, rz = (-ux, -uz) if dy > 0 else (ux, uz)                      # contrahuella mirando a la parte baja
            ex, ez = (A1, A2) if dy > 0 else (B1, B2)
            det.quad([(ex[0], yt - 0.17, ex[1]), (ez[0], yt - 0.17, ez[1]), (ez[0], yt, ez[1]), (ex[0], yt, ex[1])], (rx, 0.0, rz), RISER)
            for sd, (s0, s1) in ((1, (A1, B1)), (-1, (A2, B2))):
                det.quad([(s0[0], yb_, s0[1]), (s1[0], yb_, s1[1]), (s1[0], yt, s1[1]), (s0[0], yt, s0[1])], (-uz * sd, 0.0, ux * sd), RISER)

    # --- playa: sombrillas y tumbonas alrededor de cada chiringuito (solo sobre arena: cota baja, fuera de calzada y de edificios) ---
    for (kx, kz) in chiri:
        for n_ in range(26):
            hh_ = int(hashlib.md5(f"b{round(kx)}_{round(kz)}_{n_}".encode()).hexdigest()[:8], 16)
            a_ = (hh_ % 628) / 100.0; r_ = 9.0 + ((hh_ >> 10) % 190) / 10.0
            px, pz = kx + math.cos(a_) * r_, kz + math.sin(a_) * r_
            if not (x0 <= px < x1 and z0 <= pz < z1): continue
            gy_ = float(hf(px, pz))
            if gy_ < 0.3: continue                                                                                     # no sobre el agua
            pt_ = Point(px, pz)
            if not roads_t.is_empty and roads_t.distance(pt_) < 2.5: continue
            if bidx is not None and any(bshapes[k_].distance(pt_) < 2.5 for k_ in bidx.query(pt_.buffer(2.5))): continue
            if any(math.hypot(px - q[0], pz - q[1]) < 4.5 for q in beach_taken): continue
            beach_taken.append((px, pz)); uc = UMB_BEACH[(hh_ >> 16) % len(UMB_BEACH)]
            lm_parts.append(box_at(px, pz, gy_, gy_ + 2.2, 0.05, 0.05, 0.0, hexrgb(0x8a8f96)))
            m_ = trimesh.creation.cone(radius=1.35, height=0.5, sections=8)
            m_.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, [1, 0, 0])); m_.apply_translation([px, gy_ + 2.0, pz])
            V_ = np.asarray(m_.vertices); lm_parts.append((V_, np.asarray(m_.faces), np.tile(hexrgb(uc), (len(V_), 1))))
            for sg in (-1, 1):
                lm_parts.append(box_at(px + sg * 0.9, pz + 0.5, gy_, gy_ + 0.28, 0.7, 1.8, 0.2 * sg, hexrgb(0xf4f1e8)))                               # tumbonas
                if ((hh_ >> (4 + (sg > 0))) % 100) < 55: beach_people.append([round(px + sg * 0.9, 2), round(pz + 0.5, 2), 0.0, 0])                  # bañista tumbado
            if (hh_ >> 8) % 100 < 30: beach_people.append([round(px + 1.9 * math.cos(a_ + 1.0), 2), round(pz + 1.9 * math.sin(a_ + 1.0), 2), round(((hh_ >> 12) % 628) / 100.0, 2), 1])   # bañista de pie
    # --- playas sin chiringuitos (San Juan, Muchavista): toallas, sombrillas y bañistas repartidos por la arena (polígonos natural=beach de OSM) ---
    if beach_geoms and not chiri:
        sand_ = unary_union(beach_geoms)
        rng_ = np.random.RandomState((tx * 7919 + tz * 104729) & 0x7fffffff)
        minx_, minz_, maxx_, maxz_ = sand_.bounds
        for _ in range(900):
            if len([b for b in beach_people if b[3] != 1]) >= 70: break
            px, pz = float(rng_.uniform(max(minx_, x0), min(maxx_, x1))), float(rng_.uniform(max(minz_, z0), min(maxz_, z1)))
            pt_ = Point(px, pz)
            if not sand_.contains(pt_): continue
            gy_ = float(hf(px, pz))
            if gy_ < 0.3: continue
            if not roads_t.is_empty and roads_t.distance(pt_) < 3.0: continue
            if bidx is not None and any(bshapes[k_].distance(pt_) < 3.0 for k_ in bidx.query(pt_.buffer(3.0))): continue
            if any(math.hypot(px - q[0], pz - q[1]) < 5.5 for q in beach_taken): continue
            beach_taken.append((px, pz)); hh_ = int(rng_.randint(0, 1 << 30))
            tc = hexrgb((0xe8553f, 0x2f7fd1, 0xf2c230, 0x3fb59a, 0xf4f1e8, 0xd24b8a)[hh_ % 6])
            if hh_ % 100 < 45:                                                                                          # sombrilla
                uc = UMB_BEACH[(hh_ >> 8) % len(UMB_BEACH)]
                lm_parts.append(box_at(px + 1.2, pz - 0.2, gy_, gy_ + 2.2, 0.05, 0.05, 0.0, hexrgb(0x8a8f96)))
                m_ = trimesh.creation.cone(radius=1.35, height=0.5, sections=8)
                m_.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, [1, 0, 0])); m_.apply_translation([px + 1.2, gy_ + 2.0, pz - 0.2])
                V_ = np.asarray(m_.vertices); lm_parts.append((V_, np.asarray(m_.faces), np.tile(hexrgb(uc), (len(V_), 1))))
            lm_parts.append(box_at(px, pz, gy_, gy_ + 0.03, 0.8, 1.8, 0.0, tc))                                         # toalla
            if (hh_ >> 12) % 100 < 80: beach_people.append([round(px, 2), round(pz, 2), 0.0, 2])                         # tumbado en la toalla
            if (hh_ >> 16) % 100 < 25: beach_people.append([round(px + 1.6, 2), round(pz + 1.0, 2), round(((hh_ >> 20) % 628) / 100.0, 2), 1])   # de pie junto a ella
    # --- fuentes con estatua ---
    stone_c = hexrgb(0xd9d3c3); water_c = hexrgb(0x4aa3d6); bronze_c = hexrgb(0x6b5a3a)
    for (fx, fz, R, sc, star, fid) in FOUNTAINS:
        if x0 <= fx < x1 and z0 <= fz < z1:
            if fid == -3: lm_parts += luceros_at(fx, fz, float(hf(fx, fz)), R)
            else: lm_parts += fountain_at(fx, fz, float(hf(fx, fz)), R, sc, stone_c, water_c, bronze_c, star)
            lm_obst.append({"id": fid, "h": 4, "p": [[round(fx + (R + 0.2) * math.cos(a * math.pi / 8), 2), round(fz + (R + 0.2) * math.sin(a * math.pi / 8), 2)] for a in range(17)]})

    # --- castillo ---
    _sfp, _sfo = san_fernando(hf, (x0, z0, x1, z1))                                                                    # Castillo de San Fernando (Tossal)
    castle_parts += _sfp; lm_obst += _sfo

    # --- mallas ---
    parts = []

    def add(name, geom, off, col, tint=False, uvfn=None, colfn=None):
        r = drape(geom, off, col, terrain_tint=tint, uvfn=uvfn, colfn=colfn)
        if r is not None: parts.append((name, r[0], r[1], r[2], r[3]))
    ground_g = land.intersection(tbox)
    if not roads_t.is_empty: ground_g = ground_g.difference(roads_t.buffer(0.02))            # el suelo no asoma por el asfalto (manchas grises)
    _sand_drawn = None
    _beach_in = None
    if beach_geoms:                                                                                                # arena de las playas (OSM natural=beach): capa propia; el alfa guarda la distancia al agua (franja mojada)
        _bu = unary_union(beach_geoms); _seaB = G["SEA"].intersection(tbox.buffer(60))
        _beach_in = _bu.buffer(-4)                                                                               # interior de la playa: ahí manda la arena (salían cuñas de acera sueltas sobre ella)
        _sand = unary_union([_bu, _bu.buffer(14).intersection(_seaB.buffer(14))]).intersection(ground_g).difference(walk_t.difference(_beach_in).buffer(0.05))   # el polígono de OSM no siempre llega al agua: la arena sigue hasta la orilla
        if not paseo_t.is_empty: _sand = _sand.difference(paseo_t)
        if not _sand.is_empty:
            _sea_n = G["SEA"].intersection(tbox.buffer(60))
            def _sandcol(xs, zs):
                dd = shapely.distance(shapely.points(xs, zs), _sea_n) if not _sea_n.is_empty else np.full(len(xs), 99.0)
                return np.column_stack([np.tile([226, 196, 146], (len(xs), 1)), np.clip(dd / 25.0, 0, 1) * 255]).astype(np.uint8)
            _sb = [q_ for b_ in (dist_bands(_sand, _sea_n, [1.5, 4, 8, 14, 25]) if not _sea_n.is_empty else [_sand]) for q_ in polys_of(b_)]   # franjas sin fundir: sus bordes son vértices a 1,5, 4, 8… m del agua
            if _sb: add("Sand", MultiPolygon(_sb), 0.03, hexrgb(0xe2c492), colfn=_sandcol); _sand_drawn = _sand
    add("Ground", ground_g.difference(_sand_drawn) if _sand_drawn is not None else ground_g, 0.0, hexrgb(0xb7ad98), tint=True)   # sin suelo bajo la arena: sus triángulos grandes asomaban por encima
    _sk = coast_skirt(G["SEA"], tbox)                                                                           # acantilado: del borde del suelo al fondo, bajo el agua (se veía el cielo por la rendija)
    if _sk is not None:
        for _i, _pt in enumerate(parts):
            if _pt[0] == "Ground":
                parts[_i] = ("Ground", np.vstack([_pt[1], _sk[0]]), np.vstack([_pt[2], _sk[1] + len(_pt[1])]), np.vstack([_pt[3][:, :4], _sk[2]]), None); break
        else: parts.append(("Ground", _sk[0], _sk[1], _sk[2], None))
    add("Park", parks_t, 0.02, hexrgb(0x5f8a4a))
    add("Road", roads_t, 0.03, hexrgb(0x33363b))
    _walk_draw = walk_t.difference(paseo_t) if not paseo_t.is_empty else walk_t
    if _beach_in is not None and not _beach_in.is_empty: _walk_draw = _walk_draw.difference(_beach_in)
    add("Sidewalk", _walk_draw, 0.12, hexrgb(0xd2cbb9))
    if bici_lines:                                                                                                # carril bici rojo del paseo de General Marvá, a un lado del eje
        _bl = [LineString(l_).parallel_offset(1.9, "left") for l_ in bici_lines]
        _bg = unary_union([g_.buffer(1.0, cap_style=2) for g_ in _bl if not g_.is_empty]).difference(roads_t.buffer(0.4)).intersection(tbox)
        if not _bg.is_empty: add("Bici", _bg, 0.135, hexrgb(0xa8463a))   # el paseo azul sigue contando como acera (farolas, bancos, peatones), solo cambia su malla
    if not paseo_t.is_empty:
        _c = list(paseo_line.coords); _dx, _dz = _c[-1][0] - _c[0][0], _c[-1][1] - _c[0][1]; _l = math.hypot(_dx, _dz); pax = (_dx / _l, _dz / _l)
        def puv(x, z):                                                                   # baldosa alineada con el paseo; la textura abarca 4 cubos (~2,4 m)
            return np.column_stack([(x * pax[0] + z * pax[1]) / 2.4, (-x * pax[1] + z * pax[0]) / (2.4 * 444 / 512)])
        add("Paseo", paseo_t, 0.13, hexrgb(0xffffff), uvfn=puv)
    if not mosaic_t.is_empty:
        big = max(polys_of(unary_union(mosaic_geoms)), key=lambda g: g.area)
        mrr = big.minimum_rotated_rectangle; mc = list(mrr.exterior.coords)
        e1 = (mc[1][0] - mc[0][0], mc[1][1] - mc[0][1]); e2 = (mc[2][0] - mc[1][0], mc[2][1] - mc[1][1])
        ax = e1 if math.hypot(*e1) >= math.hypot(*e2) else e2; al = math.hypot(*ax); ax = (ax[0] / al, ax[1] / al); pr = (-ax[1], ax[0])
        cx0, cz0 = mrr.centroid.x, mrr.centroid.y
        def muv(x, z):
            dx, dz = x - cx0, z - cz0
            return np.column_stack([(dx * pr[0] + dz * pr[1]) / 9.0, (dx * ax[0] + dz * ax[1]) / 9.0])   # franjas de lado a lado del paseo, como en la real
        add("Mosaic", mosaic_t, 0.05, hexrgb(0xffffff), uvfn=muv)
    for nm in ("Deck", "Struct", "Glow"):
        m_ = dk["parts"][nm]
        if m_ is not None: parts.append((nm, m_[0], m_[1], m_[2], None))
    crosswalks = []
    mk = road_marks(road_lines + dk["marks"], signals, x0, z0, x1, z1, crosswalks, G.get("CROSS", []))
    if mk is not None: parts.append(("Marks", mk[0], mk[1], mk[2], None))
    if ao_v: parts.append(("AO", np.array(ao_v), np.array(ao_f), np.array(ao_c).astype(np.uint8), None))
    cb = curbs(walk_t, roads_t, x0, z0, x1, z1)
    if cb is not None: parts.append(("Curb", cb[0], cb[1], cb[2], None))
    if not sea_free.is_empty:
        _beach_all = unary_union(beach_geoms) if beach_geoms else None
        _land_near = tbox.buffer(120).difference(G["SEA"])
        _wparts = dist_bands(sea_free, _beach_all, [1.5, 4, 8, 14, 22, 34, 50, 80]) if _beach_all is not None else [sea_free]
        _wv, _wf, _wc, _wo = [], [], [], 0
        for _wp in _wparts:
            w = tri_mesh(_wp, -0.45, hexrgb(0x1d6fa5))
            if w is None: continue
            _v = np.asarray(w.vertices); _wv.append(_v); _wf.append(np.asarray(w.faces) + _wo); _wo += len(_v)
            _wc.append(sea_colors(_v[:, 0], _v[:, 2], _beach_all, _land_near))
        if _wv: parts.append(("Water", np.vstack(_wv), np.vstack(_wf), np.vstack(_wc), None))
    bm = boats_mesh(boats, -0.45) if boats else None
    if bm is not None: parts.append(("Boats", bm[0], bm[1], bm[2], None))
    nsigns = 0
    sg = []
    if (G.get("POIS") and bl) or extra_signs:
        sg = (place_signs(G["POIS"], bl, roads_near, hf, (x0, z0, x1, z1)) if (G.get("POIS") and bl) else []) + extra_signs
        os.makedirs(OUT, exist_ok=True)
        sm = signs_mesh(sg, f"{OUT}/{tx}_{tz}_signs.jpg")
        if sm is not None:
            parts.append(("Signs", sm[0], sm[1], sm[2], sm[3])); nsigns = len(sg)
    # --- escaparates y mobiliario de tienda según el tipo de negocio (OSM): pizarra de menú, cajas de fruta, perchero, cruz de farmacia, poste de barbero, cajero ---
    if sg:
        shop_parts = []
        for s_ in sg:
            if len(s_) > 8: continue
            nm_, cs_, cx_, cz_, nx_, nz_, W_, y0_ = s_[:8]
            cat_, _, sub_ = cs_.partition("|"); hh_ = zlib.crc32(nm_.encode("utf-8")); tx_, tz_ = nz_, -nx_; ang_ = -math.atan2(tz_, tx_); gy_ = float(hf(cx_, cz_))
            def at_(d, l=0.0): return cx_ + nx_ * d + tx_ * l, cz_ + nz_ * d + tz_ * l
            def ok_(px, pz): return (roads_t.is_empty or roads_t.distance(Point(px, pz)) > 0.9) and (bidx is None or not any(bshapes[q_].contains(Point(px, pz)) for q_ in bidx.query(Point(px, pz))))
            side_ = (W_ / 2 + 0.7) * (1 if hh_ % 2 else -1)
            if sub_ in ("restaurant", "cafe", "bar", "pub", "fast_food", "ice_cream", "bakery"):                 # pizarra de menú junto a la puerta
                px, pz = at_(0.75, side_)
                if ok_(px, pz):
                    shop_parts.append(box_at(px, pz, gy_, gy_ + 0.95, 0.58, 0.07, ang_, hexrgb(0x23262b))); shop_parts.append(box_at(px - nx_ * 0.04, pz - nz_ * 0.04, gy_ + 0.2, gy_ + 0.86, 0.46, 0.02, ang_, hexrgb(0xe9e4d2 if hh_ % 3 else 0xf2c14e)))
            elif cat_ == "market" and sub_ in ("supermarket", "convenience", "variety_store", "kiosk", "tobacco", "greengrocer"):   # cajas de fruta y verdura
                for k_ in range(2):
                    px, pz = at_(0.8, side_ + (k_ - 0.5) * 1.0)
                    if ok_(px, pz):
                        shop_parts.append(box_at(px, pz, gy_, gy_ + 0.34, 0.9, 0.55, ang_, hexrgb(0x9a7648)))
                        shop_parts.append(box_at(px, pz, gy_ + 0.34, gy_ + 0.44, 0.78, 0.45, ang_, hexrgb((0xd9453a, 0xe2a22f, 0x6fae3f, 0xc7612f)[(hh_ + k_) % 4])))
            elif cat_ == "fashion":                                                                                 # perchero con prendas de colores
                px, pz = at_(0.8, side_)
                if ok_(px, pz):
                    shop_parts.append(box_at(px, pz, gy_ + 1.5, gy_ + 1.54, 1.3, 0.04, ang_, hexrgb(0x8a8f96)))
                    for e_ in (-0.62, 0.62): shop_parts.append(box_at(px + tx_ * e_, pz + tz_ * e_, gy_, gy_ + 1.5, 0.04, 0.04, ang_, hexrgb(0x8a8f96)))
                    for k_ in range(5): shop_parts.append(box_at(px + tx_ * (-0.5 + k_ * 0.25), pz + tz_ * (-0.5 + k_ * 0.25), gy_ + 0.75, gy_ + 1.48, 0.2, 0.07, ang_, hexrgb((0xc8352f, 0x2f5fa3, 0xe9e4d2, 0x3f8a5a, 0x1f1f24, 0xe2a22f, 0x8a4f9c)[(hh_ + k_ * 3) % 7])))
            elif sub_ == "pharmacy":                                                                                # cruz verde de farmacia, en bandera sobre la acera
                px, pz = at_(0.65, 0.0)
                if ok_(px, pz):
                    g_ = hexrgb(0x13a35c)
                    shop_parts.append(box_at(px, pz, gy_ + 2.5, gy_ + 3.5, 0.2, 0.2, ang_, g_)); shop_parts.append(box_at(px, pz, gy_ + 2.85, gy_ + 3.15, 1.0, 0.2, ang_, g_))
            elif sub_ in ("hairdresser", "beauty"):                                                                 # poste de barbero (rojo, blanco y azul)
                px, pz = at_(0.45, side_)
                if ok_(px, pz):
                    for k_, c_ in enumerate((0xc8352f, 0xf4f1e8, 0x2f5fa3, 0xf4f1e8, 0xc8352f, 0xf4f1e8, 0x2f5fa3)): shop_parts.append(cyl_at(px, pz, gy_ + 1.2 + k_ * 0.13, gy_ + 1.33 + k_ * 0.13, 0.07, hexrgb(c_), 8))
            elif sub_ == "atm":                                                                                     # cajero en la fachada
                px, pz = at_(0.2, 0.0)
                if ok_(px, pz):
                    shop_parts.append(box_at(px, pz, gy_ + 0.9, gy_ + 2.0, 0.8, 0.28, ang_, hexrgb(0x2b3138))); shop_parts.append(box_at(px + nx_ * 0.15, pz + nz_ * 0.15, gy_ + 1.35, gy_ + 1.7, 0.4, 0.03, ang_, hexrgb(0x2a7fd0)))
        if shop_parts: det.add_parts(shop_parts)
    if wv: parts.append(("Walls", np.array(wv), np.array(wf), np.array(wc), np.array(wu)))
    dm = det.out()
    if dm is not None: parts.append(("Detail", dm[0], dm[1], dm[2], None))
    if rv: parts.append(("Roofs", np.vstack(rv), np.vstack(rf), np.vstack(rc), None))
    if castle_parts:
        V, F, C = join_parts(castle_parts); parts.append(("Castle", V, F, C, None))
    if lm_parts:
        V, F, C = join_parts(lm_parts); parts.append(("Landmark", V, F, C, None))

    # --- superficie transitable (bits a 2 m) ---
    DC = 2.0; n = int(TILE / DC)
    _dp = [g_ for g_ in (roads_t, walk_t, mosaic_t, (dk["drive"].intersection(tbox) if dk["drive"] is not None else None)) if g_ is not None and not g_.is_empty]
    drive_geom = unary_union(_dp).buffer(0.5).difference(sea_free) if _dp else Polygon()
    gxs = x0 + (np.arange(n) + 0.5) * DC; gzs = z0 + (np.arange(n) + 0.5) * DC
    GX, GZ = np.meshgrid(gxs, gzs)
    if drive_geom.is_empty: okmask = np.zeros((n, n), dtype=bool)
    else:
        shapely.prepare(drive_geom)
        okmask = shapely.contains_xy(drive_geom, GX.ravel(), GZ.ravel()).reshape(n, n)
    bits = base64.b64encode(np.packbits(okmask.ravel()).tobytes()).decode()
    _wp = [g_ for g_ in (walk_t, mosaic_t) if g_ is not None and not g_.is_empty]
    walk_geom = unary_union(_wp).difference(roads_t.buffer(-0.2) if not roads_t.is_empty else Polygon()) if _wp else Polygon()
    if walk_geom.is_empty: wmask = np.zeros((n, n), dtype=bool)
    else:
        shapely.prepare(walk_geom)
        wmask = shapely.contains_xy(walk_geom, GX.ravel(), GZ.ravel()).reshape(n, n)
    wbits = base64.b64encode(np.packbits(wmask.ravel()).tobytes()).decode()

    # --- mar como obstáculo (subteselas de 150 m) ---
    sea_tiles = []
    if not sea_free.is_empty:
        T = 150
        for gx in range(x0, x1, T):
            for gz in range(z0, z1, T):
                part = sea_free.intersection(box(gx, gz, min(gx + T, x1), min(gz + T, z1)))
                for g in polys_of(part):
                    if g.area > 4: sea_tiles.append({"id": -1, "h": 0, "p": [[round(x, 2), round(z, 2)] for x, z in g.exterior.coords]})

    os.makedirs(OUT, exist_ok=True)
    name = f"{tx}_{tz}"
    has_content = bool(wv or not roads_t.is_empty or not parks_t.is_empty or not land.is_empty)
    for _try in range(8):                                    # Windows a veces rechaza la escritura un instante (antivirus / servidor de pruebas)
        try:
            write_glb(f"{OUT}/{name}.glb", parts); break
        except OSError:
            if _try == 7: raise
            time.sleep(1.5)
    json.dump({"tile": [tx, tz], "buildings": collid, "obstacles": tree_obst + sea_tiles + lm_obst + dk["obst"] + park_obst + wall_obst + poi_obst + fur_obst + jov_obst, "seats": seats, "beach": beach_people, "parked": parked, "special": special, "roads": roads_out, "cross": crosswalks, "trees": trees, "lamps": lamps, "decks": dk["decks"], "streets": streets,
               "drive": {"x0": x0, "z0": z0, "cell": DC, "nx": n, "nz": n, "bits": bits}, "walk": wbits}, open(f"{OUT}/{name}.json", "w"))
    ortho = 0
    src = f"{D}ortho_t/{name}.jpg"
    if os.path.exists(src) and not land.is_empty and (not roads_t.is_empty or wv):
        shutil.copyfile(src, f"{OUT}/{name}.jpg"); ortho = ortho_px(tx, tz)
    return {"tx": tx, "tz": tz, "glb": os.path.getsize(f"{OUT}/{name}.glb") // 1024, "buildings": len(collid), "trees": len(trees),
            "ortho": ortho, "styles": styles, "land": not land.is_empty, "signs": nsigns}


# ---------- hitos ----------
def _near_fuel(poly, r=18.0):
    """¿La huella está a menos de r m de una gasolinera de OSM (punto o huella del landmark)?"""
    c = poly.centroid
    for lm in G.get("LANDMARKS", []):
        if lm.get("cat") != "fuel": continue
        if abs(lm["x"] - c.x) > 120 or abs(lm["z"] - c.y) > 120: continue
        if poly.distance(Point(lm["x"], lm["z"])) < r: return True
        pl = lm.get("poly")
        if pl and len(pl) >= 4:
            try:
                if poly.distance(Polygon(pl).buffer(0)) < r * 0.5: return True
            except Exception: pass
    return False


def wall_slab(poly, ytop, col, lm_parts):
    """Losa lisa de sillería sobre todos los muros: oculta las ventanas genéricas del atlas en un edificio singular modelado a mano."""
    pts = list(poly.exterior.coords)[:-1]; n_ = len(pts); cc = poly.centroid
    for i in range(n_):
        a_, b_ = pts[i], pts[(i + 1) % n_]; L_ = math.hypot(b_[0] - a_[0], b_[1] - a_[1])
        if L_ < 0.3: continue
        dx, dz = (b_[0] - a_[0]) / L_, (b_[1] - a_[1]) / L_; nx, nz = dz, -dx
        mx, mz = (a_[0] + b_[0]) / 2, (a_[1] + b_[1]) / 2
        if poly.contains(Point(mx + nx * 0.4, mz + nz * 0.4)): nx, nz = -nx, -nz
        lm_parts.append(box_at(mx + nx * 0.17, mz + nz * 0.17, float(hf(mx, mz)) - 0.4, ytop, L_ + 0.25, 0.34, -math.atan2(dz, dx), col))


def round_corner(poly, near_pt, r=12.0):
    """Redondea la esquina del polígono más cercana a un punto (radio r, con la curva suave de un buffer); el resto queda igual."""
    best = min(list(poly.exterior.coords)[:-1], key=lambda q: math.hypot(q[0] - near_pt[0], q[1] - near_pt[1]))
    disc = Point(best).buffer(r * 2.2)
    rounded = poly.buffer(-r, join_style=1).buffer(r, resolution=4, join_style=1)
    out = poly.difference(disc).union(rounded.intersection(disc))
    if out.geom_type == "MultiPolygon": out = max(out.geoms, key=lambda g: g.area)
    return out if out.geom_type == "Polygon" and out.area > poly.area * 0.8 else poly


def front_edge_of(poly, road_lines, min_len=8.0, near=90.0):
    """Arista larga de la huella más cercana a una calle (distancia a la calzada, no al nodo). Devuelve (a, b, mid, dx, dz, nx, nz) con la normal hacia FUERA, o None."""
    pts = list(poly.exterior.coords)[:-1]; n_ = len(pts); cc = poly.centroid; best = None
    def dseg(q, a_, b_):
        ddx, ddz = b_[0] - a_[0], b_[1] - a_[1]; l2 = ddx * ddx + ddz * ddz or 1.0
        t_ = max(0.0, min(1.0, ((q[0] - a_[0]) * ddx + (q[1] - a_[1]) * ddz) / l2)); return math.hypot(q[0] - a_[0] - t_ * ddx, q[1] - a_[1] - t_ * ddz)
    for i in range(n_):
        a_, b_ = pts[i], pts[(i + 1) % n_]; L_ = math.hypot(b_[0] - a_[0], b_[1] - a_[1])
        if L_ < min_len: continue
        mid = ((a_[0] + b_[0]) / 2, (a_[1] + b_[1]) / 2); dd = 1e9
        for r_ in road_lines:
            if r_["k"] not in ("primary", "secondary", "tertiary", "residential", "pedestrian", "living_street", "unclassified"): continue
            pp = r_["p"]
            for j in range(len(pp) - 1): dd = min(dd, dseg(mid, pp[j], pp[j + 1]))
        if dd < near and (best is None or dd < best[0]): best = (dd, a_, b_, mid, L_)
    if best is None: return None
    _, a_, b_, mid, L_ = best
    dx, dz = (b_[0] - a_[0]) / L_, (b_[1] - a_[1]) / L_; nx, nz = dz, -dx
    if nx * (mid[0] - cc.x) + nz * (mid[1] - cc.y) < 0: nx, nz = -nx, -nz
    return a_, b_, mid, dx, dz, nx, nz


def edge_list(poly):
    """[(L, a, b, mid, dx, dz, nx, nz)] con la normal hacia fuera."""
    pts = list(poly.exterior.coords)[:-1]; n_ = len(pts); cc = poly.centroid; out = []
    for i in range(n_):
        a_, b_ = pts[i], pts[(i + 1) % n_]; L_ = math.hypot(b_[0] - a_[0], b_[1] - a_[1])
        if L_ < 0.3: continue
        dx, dz = (b_[0] - a_[0]) / L_, (b_[1] - a_[1]) / L_; nx, nz = dz, -dx; mid = ((a_[0] + b_[0]) / 2, (a_[1] + b_[1]) / 2)
        if poly.contains(Point(mid[0] + nx * 0.4, mid[1] + nz * 0.4)): nx, nz = -nx, -nz                                  # hacia fuera de verdad también en polígonos cóncavos (antes: «lejos del centroide»)
        out.append((L_, a_, b_, mid, dx, dz, nx, nz))
    return out


def window_rows(lm_parts, e, ytop, rows, spacing, col, frame=None, balcony=None, off=0.38, margin=1.2):
    """Filas de ventanas sobre una arista: rows = [(distancia bajo ytop, alto, ancho, ¿balcón?)]. Una ventana por cada `spacing` m."""
    L_, a_, b_, mid, dx, dz, nx, nz = e; ang = -math.atan2(dz, dx)
    k = int((L_ - 2 * margin) // spacing)
    for j in range(k):
        t = (margin + (j + 0.5) * (L_ - 2 * margin) / k) / L_
        px, pz = a_[0] + (b_[0] - a_[0]) * t + nx * off, a_[1] + (b_[1] - a_[1]) * t + nz * off
        for (d_, h_, w_, bal) in rows:
            lm_parts.append(box_at(px, pz, ytop - d_ - h_, ytop - d_, w_, 0.2, ang, col))
            if frame is not None: lm_parts.append(box_at(px, pz, ytop - d_ + 0.02, ytop - d_ + 0.28, w_ + 0.5, 0.3, ang, frame))
            if bal and balcony is not None:
                lm_parts.append(box_at(px + nx * 0.4, pz + nz * 0.4, ytop - d_ - h_ - 0.05, ytop - d_ - h_ + 0.12, w_ + 0.9, 0.8, ang, frame if frame is not None else balcony))
                lm_parts.append(box_at(px + nx * 0.78, pz + nz * 0.78, ytop - d_ - h_ + 0.12, ytop - d_ - h_ + 0.9, w_ + 0.9, 0.05, ang, balcony))


def baroque_portal(lm_parts, mid, dx, dz, nx, nz, stone, dark, gold, wide=3.4, high=5.6):
    """Portada barroca: marco de piedra, puerta oscura, columnas salomónicas, entablamento, hornacina con imagen y frontón."""
    ang = -math.atan2(dz, dx); gg = float(hf(mid[0], mid[1])); lite = hexrgb(0xeadfc4)
    def at(t, off): return mid[0] + dx * t + nx * off, mid[1] + dz * t + nz * off
    px, pz = at(0, 0.5); lm_parts.append(box_at(px, pz, gg - 0.3, gg + high + 3.4, wide + 3.4, 0.7, ang, stone))
    px, pz = at(0, 0.88); lm_parts.append(box_at(px, pz, gg - 0.3, gg + high, wide, 0.15, ang, dark))
    for sg in (-1, 1):
        px, pz = at(sg * (wide / 2 + 0.85), 1.0)
        lm_parts.append(cyl_at(px, pz, gg - 0.3, gg + high + 0.4, 0.34, lite, 10))
        lm_parts.append(box_at(px, pz, gg + high + 0.4, gg + high + 0.8, 0.9, 0.9, ang, gold))
        lm_parts.append(box_at(px, pz, gg - 0.3, gg + 0.4, 0.9, 0.9, ang, stone))
    px, pz = at(0, 1.0); lm_parts.append(box_at(px, pz, gg + high + 0.8, gg + high + 1.5, wide + 3.2, 1.2, ang, lite))
    px, pz = at(0, 1.05); lm_parts.append(box_at(px, pz, gg + high + 2.0, gg + high + 4.4, 1.5, 0.3, ang, dark))                       # hornacina
    px, pz = at(0, 1.15); lm_parts.append(box_at(px, pz, gg + high + 2.1, gg + high + 3.9, 0.5, 0.3, ang, lite))                       # imagen
    px, pz = at(0, 1.0); lm_parts.append(box_at(px, pz, gg + high + 4.4, gg + high + 5.0, wide + 2.2, 1.1, ang, lite))                # frontón


def topiary_parts(x, z, y):
    """Macetero escalonado de flores (como los de la plaza de Calvo Sotelo): base de piedra y cuatro pisos de verde que se estrechan, salpicados de flores rojas y rosas."""
    stone = hexrgb(0xcfc3a6); green = hexrgb(0x3d7a35); parts = [cyl_at(x, z, y, y + 0.55, 1.05, stone, 14)]
    yy = y + 0.55
    for k, r in enumerate((0.95, 0.8, 0.62, 0.42)):
        parts.append(cyl_at(x, z, yy, yy + 0.5, r, green, 12))
        for q in range(7):
            a = q * 0.9 + k * 0.5
            parts.append(box_at(x + math.cos(a) * r, z + math.sin(a) * r, yy + 0.18, yy + 0.34, 0.2, 0.2, a, hexrgb((0xc8352f, 0xe27ca0, 0xd9453a, 0xf0b6c8)[(q + k) % 4])))
        yy += 0.5
    parts.append(cyl_at(x, z, yy, yy + 0.35, 0.22, green, 8))
    return parts


def seta_parts(x, z, y, H, R, snail=False):
    """Seta gigante de la calle Castaños: pie blanco algo ensanchado abajo, sombrero rojo con lunares blancos y láminas crema por debajo."""
    white = [242, 238, 228, 255]; red = [196, 38, 42, 255]; gill = [232, 220, 196, 255]
    rs = max(0.32, R * 0.22)
    parts = [cyl_at(x, z, y, y + 0.5, rs * 1.35, white, 16), cyl_at(x, z, y + 0.5, y + H, rs, white, 16),
             cyl_at(x, z, y + H - 0.12, y + H + 0.02, R * 0.93, gill, 28), dome_at(x, z, y + H, R, R * 0.55, red)]
    for q in range(11):                                                       # lunares sobre la superficie del sombrero
        a = q * 2.39996 + x * 0.1; f = 0.25 + 0.6 * ((q * 0.618) % 1.0)
        px, pz = x + R * f * math.cos(a), z + R * f * math.sin(a); py = y + H + R * 0.55 * math.sqrt(max(0.0, 1 - f * f))
        parts.append(dome_at(px, pz, py - 0.07, R * 0.12, R * 0.05, white))
    if snail:                                                                 # caracol subiendo por el sombrero
        sx, sz = x + R * 0.35, z; sy = y + H + R * 0.55 * math.sqrt(1 - 0.35 ** 2)
        body = [150, 140, 104, 255]; shell = [176, 120, 62, 255]
        parts += [box_at(sx, sz, sy - 0.05, sy + 0.22, 1.1, 0.34, 0.0, body), dome_at(sx - 0.1, sz, sy + 0.12, 0.42, 0.55, shell),
                  dome_at(sx - 0.1, sz, sy + 0.5, 0.22, 0.2, [140, 92, 46, 255]),
                  box_at(sx + 0.62, sz - 0.08, sy + 0.2, sy + 0.62, 0.05, 0.05, 0.0, body), box_at(sx + 0.62, sz + 0.08, sy + 0.2, sy + 0.62, 0.05, 0.05, 0.0, body)]
    return parts


def planter_parts(x, z, y, ang):
    """Macetero grande de piedra de las aceras de Maisonnave (el árbol va aparte, en la lista de árboles)."""
    stone = [214, 207, 192, 255]; rim = [192, 184, 168, 255]; soil = [92, 70, 52, 255]
    return [box_at(x, z, y, y + 0.8, 2.3, 2.3, ang, stone), box_at(x, z, y + 0.8, y + 0.92, 2.5, 2.5, ang, rim), box_at(x, z, y + 0.88, y + 0.95, 2.0, 2.0, ang, soil)]


def ball_at(x, y, z, r, col, sy=1.0):
    m = trimesh.creation.icosphere(subdivisions=1, radius=1.0); V = np.asarray(m.vertices) * np.array([r, r * sy, r]) + np.array([x, y, z])
    return V, np.asarray(m.faces), np.tile(col, (len(V), 1))


def dragon_parts(cx, cz, y):
    """Rotonda del Dragón: estanque de borde de piedra y una serpiente marina de seto (bolas de verde recortado) que sale del agua
    en tres jorobas, con la cola enroscada y la cabeza alta con hocico, cuernos y ojos; cuatro pilares altos de piedra alrededor."""
    stone = [205, 192, 168, 255]; stone2 = [176, 162, 138, 255]; water = [63, 134, 184, 255]
    greens = ([58, 112, 50, 255], [66, 124, 56, 255], [52, 102, 46, 255])
    out = [cyl_at(cx, cz, y - 0.3, y + 0.62, 8.0, stone, 40), cyl_at(cx, cz, y + 0.62, y + 0.68, 8.15, stone2, 40), cyl_at(cx, cz, y + 0.5, y + 0.76, 7.55, water, 40)]   # el agua asoma sobre el borde
    wl = y + 0.76; ux, uz = 0.8, 0.6                                                                                     # eje del cuerpo
    vx, vz = -uz, ux
    def along(t, s=0.0): return cx + ux * t + vx * s, cz + uz * t + vz * s
    k_ = 0
    for t0, R_, H_ in ((-5.0, 1.5, 2.8), (-1.5, 1.7, 3.4), (2.0, 1.5, 2.9)):                                          # tres jorobas
        for q in range(9):
            f = q / 8.0; t = t0 + (f - 0.5) * 2 * R_; hgt = math.sin(f * math.pi) * H_
            px, pz = along(t, math.sin(t * 0.7) * 0.3)
            out.append(ball_at(px, wl + hgt - 0.2, pz, 0.85, greens[k_ % 3])); k_ += 1
    for q in range(10):                                                                                                  # cola que se enrosca hacia arriba
        a = q * 0.55; px, pz = along(-7.0 - math.sin(a) * 0.9, math.cos(a) * 0.3)
        out.append(ball_at(px, wl + 0.2 + q * 0.22, pz, max(0.18, 0.5 - q * 0.035), greens[q % 3]))
    for q in range(6):                                                                                                   # cuello que sube
        px, pz = along(3.8 + q * 0.35); out.append(ball_at(px, wl + 0.4 + q * 0.8, pz, 0.8, greens[q % 3]))
    hx, hz = along(6.0); hy = wl + 5.2
    out.append(ball_at(hx, hy, hz, 1.2, greens[1], sy=0.85))                                                          # cabeza
    sx, sz = along(7.2); out.append(ball_at(sx, hy - 0.3, sz, 0.8, greens[0], sy=0.7))                              # hocico
    for sd in (-1, 1):
        ex, ez = along(6.45, sd * 0.55); out.append(ball_at(ex, hy + 0.3, ez, 0.16, [245, 240, 220, 255]))           # ojos
        ex, ez = along(6.55, sd * 0.6); out.append(ball_at(ex, hy + 0.32, ez, 0.08, [30, 30, 28, 255]))
        m = trimesh.creation.cone(radius=0.18, height=0.9, sections=8)                                                   # cuernos
        m.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, [1, 0, 0]))
        hx2, hz2 = along(5.6, sd * 0.45); m.apply_translation([hx2, hy + 0.6, hz2])
        V = np.asarray(m.vertices); out.append((V, np.asarray(m.faces), np.tile(greens[2], (len(V), 1))))
    for k in range(4):                                                                                                   # pilares de piedra
        a = math.pi / 4 + k * math.pi / 2; px, pz = cx + math.cos(a) * 10.0, cz + math.sin(a) * 10.0; an = -a
        out += [box_at(px, pz, y - 0.3, y + 0.6, 2.0, 2.0, an, stone2), box_at(px, pz, y + 0.6, y + 7.4, 1.4, 1.4, an, stone),
                box_at(px, pz, y + 7.4, y + 7.8, 1.8, 1.8, an, stone2), box_at(px, pz, y + 7.8, y + 8.5, 1.1, 1.1, an, stone)]
    return out


def statue_parts(x, z, y):
    """Estatua sobre pedestal de piedra (plaza de Calvo Sotelo): pedestal escalonado y figura de bronce."""
    stone = hexrgb(0xcfbf9a); stone2 = hexrgb(0xb8a982); bronze = hexrgb(0x3a3a34)
    return [box_at(x, z, y, y + 0.5, 3.2, 3.2, 0.0, stone), box_at(x, z, y + 0.5, y + 1.1, 2.6, 2.6, 0.0, stone), box_at(x, z, y + 1.1, y + 3.6, 1.7, 1.7, 0.0, stone),
            box_at(x, z, y + 3.6, y + 4.0, 2.1, 2.1, 0.0, stone2), box_at(x, z, y + 4.0, y + 5.1, 0.55, 0.4, 0.0, bronze), box_at(x, z, y + 5.1, y + 6.3, 0.8, 0.5, 0.0, bronze),
            box_at(x, z, y + 6.3, y + 6.9, 0.35, 0.35, 0.0, bronze)]


SPECIAL_B = {1111762582: "peret", 515871894: "concha"}             # edificios OSM que se sustituyen por un modelo propio (kiosco Peret y Concha de la Explanada)


def special_building(kind, poly, hf, road_lines):
    out = []
    mr = poly.minimum_rotated_rectangle; rc = list(mr.exterior.coords)[:4]
    e1 = (rc[1][0] - rc[0][0], rc[1][1] - rc[0][1]); e2 = (rc[2][0] - rc[1][0], rc[2][1] - rc[1][1])
    l1, l2 = math.hypot(*e1), math.hypot(*e2)
    if l1 < l2: e1, e2, l1, l2 = e2, e1, l2, l1
    ux, uz = e1[0] / (l1 or 1.0), e1[1] / (l1 or 1.0); vx, vz = -uz, ux
    ang = -math.atan2(uz, ux); c = poly.centroid; cx, cz = c.x, c.y; y = float(hf(cx, cz))
    if kind == "peret":
        # Kiosco Peret: caseta verde oscuro con carteles de helados y ventanales en los testeros, doble tejadillo verde de bordes redondeados y cartel crema
        L, W = max(l1 - 1.0, 4.0), max(l2 - 0.5, 3.0)
        G = hexrgb(0x1f4a35); GD = hexrgb(0x142f21); GL = hexrgb(0x2c6045); glass = hexrgb(0x2a4046); cream = hexrgb(0xe9e3c9); poster = hexrgb(0x3f7f6a)
        out.append(box_at(cx, cz, y, y + 0.3, L + 0.4, W + 0.4, ang, GD))
        out.append(box_at(cx, cz, y + 0.3, y + 2.9, L, W, ang, G))
        for sg in (-1, 1):
            px, pz = cx + vx * sg * (W / 2 + 0.05), cz + vz * sg * (W / 2 + 0.05)
            out.append(box_at(px, pz, y + 0.7, y + 2.3, L - 1.2, 0.08, ang, poster))
            for k in range(4):
                t = -L / 2 + 0.9 + k * (L - 1.8) / 3
                out.append(box_at(px + ux * t, pz + uz * t, y + 0.9, y + 2.1, 0.7, 0.12, ang, cream))
            qx, qz = cx + ux * sg * (L / 2 + 0.05), cz + uz * sg * (L / 2 + 0.05)
            out.append(box_at(qx, qz, y + 0.8, y + 2.4, 0.08, max(W - 0.8, 1.0), ang, glass))
        out.append(box_at(cx, cz, y + 2.9, y + 3.25, L + 1.6, W + 1.2, ang, GL))
        out.append(box_at(cx, cz, y + 3.25, y + 3.6, L + 0.8, W + 0.4, ang, G))
        for sg in (-1, 1):
            qx, qz = cx + ux * sg * (L / 2 + 0.8), cz + uz * sg * (L / 2 + 0.8)
            out.append(cyl_at(qx, qz, y + 2.9, y + 3.25, (W + 1.2) / 2, GL, 14))
        out.append(box_at(cx, cz, y + 3.6, y + 3.8, max(L - 0.5, 2.0), max(W - 0.8, 1.5), ang, GD))
        px, pz = cx + vx * (W / 2 + 0.62), cz + vz * (W / 2 + 0.62)
        out.append(box_at(px, pz, y + 3.0, y + 3.45, 3.2, 0.05, ang, cream))
        return out
    if kind == "concha":
        # Concha de la Explanada: cascarón blanco (cuarto de esfera) que da la espalda curva a la calle y se abre hacia el paseo; interior crema y escenario circular
        R = max(6.0, 0.62 * l1)
        best = None
        for r_ in road_lines:
            if r_["k"] not in ("primary", "secondary", "tertiary", "residential", "unclassified"): continue
            for m_ in range(len(r_["p"]) - 1):
                d_ = _seg_dist(cx, cz, r_["p"][m_], r_["p"][m_ + 1])
                if best is None or d_ < best[0]: best = (d_, r_["p"][m_], r_["p"][m_ + 1], r_["w"])
        ox, oz = 1.0, 0.0
        if best is not None:
            a_, b_ = best[1], best[2]; vx_, vz_ = b_[0] - a_[0], b_[1] - a_[1]
            t_ = max(0.0, min(1.0, ((cx - a_[0]) * vx_ + (cz - a_[1]) * vz_) / ((vx_ * vx_ + vz_ * vz_) or 1.0)))
            ox, oz = cx - (a_[0] + vx_ * t_), cz - (a_[1] + vz_ * t_); nl = math.hypot(ox, oz) or 1.0; ox, oz = ox / nl, oz / nl
        if best is not None:                                                                                      # la concha no puede invadir la calzada: si su espalda sobrepasa la huella del edificio por el lado de la calle, se desplaza hacia el paseo
            ray_ = LineString([(cx, cz), (cx + ox * 200.0, cz + oz * 200.0)]).intersection(poly.exterior)
            dB_ = min((Point(cx, cz).distance(g_) for g_ in getattr(ray_, "geoms", [ray_]) if not g_.is_empty), default=R)
            if R * 1.02 > dB_ - 0.3:
                sh_ = R * 1.02 - (dB_ - 0.3); cx, cz = cx - ox * sh_, cz - oz * sh_; y = float(hf(cx, cz))
            _d2 = min(_seg_dist(cx, cz, best[1], best[2]), 1e9)                                                      # y la espalda de la cascara tampoco puede pisar el asfalto: borde de calzada a >= R + 0,5 m del centro
            if _d2 - best[3] / 2 < R + 0.5:
                sh_ = (R + 0.5) - (_d2 - best[3] / 2); cx, cz = cx + ox * sh_, cz + oz * sh_; y = float(hf(cx, cz))
        # foto de referencia aportada por el usuario: cascarón crema que se inclina hacia delante como una capota, techo con focos redondos en abanico,
        # escenario semicircular de ~1,5 m con cornisa, celosías de terracota en el zócalo y barandilla oscura (la estructura metálica de la foto es provisional)
        cream_o, cream_i, cream_p, cream_c = hexrgb(0xf0e2b8), hexrgb(0xf2e6c4), hexrgb(0xeee2c0), hexrgb(0xf6efdc)
        m = trimesh.creation.icosphere(subdivisions=5, radius=1.0)
        F = np.asarray(m.faces); Vv = np.asarray(m.vertices); cen = Vv[F].mean(axis=1)
        fv_ = Vv[:, 0] * ox + Vv[:, 2] * oz - 0.55 * Vv[:, 1] - 0.02
        keep = (cen[:, 1] > 0.0) & (fv_[F].min(axis=1) <= 0.0)                                                   # caras que tocan el lado de dentro del corte (el borde se lleva luego al plano)                  # el borde avanza con la altura: capota sobre el escenario
        Fk = F[keep]; used = np.unique(Fk); remap = -np.ones(len(Vv), dtype=int); remap[used] = np.arange(len(used)); Fk = remap[Fk]
        base_v = Vv[used].copy()
        fcut = base_v[:, 0] * ox + base_v[:, 2] * oz - 0.55 * base_v[:, 1] - 0.02                                   # los vértices que se salen del corte se llevan al plano: borde limpio, sin dientes
        mv = fcut > 0; base_v[mv, 0] -= ox * fcut[mv]; base_v[mv, 2] -= oz * fcut[mv]
        base_v[:, 1] = np.maximum(base_v[:, 1], 0.0)
        HS = 1.35
        for rr, flip, col in ((1.0, False, cream_o), (0.965, True, cream_i)):
            V_ = base_v * np.array([R * rr, R * HS * rr, R * rr]) + np.array([cx, y, cz])
            out.append((V_, Fk[:, ::-1] if flip else Fk, np.tile(col, (len(V_), 1))))
        lamp = hexrgb(0xa89a7c)                                                                                   # focos del techo: filas en abanico
        for row_, (el, n_) in enumerate(((0.42, 7), (0.55, 9), (0.68, 9), (0.80, 7), (0.90, 5))):
            for j_ in range(n_):
                az_ = (-0.85 + 1.7 * (j_ + 0.5 * (row_ % 2)) / max(n_ - 1, 1)) * (math.pi / 2)
                hr_ = math.sqrt(max(0.0, 1 - el * el))
                dx_ = -(ox * math.cos(az_) - oz * math.sin(az_)) * hr_; dz_ = -(oz * math.cos(az_) + ox * math.sin(az_)) * hr_
                if dx_ * ox + dz_ * oz > 0.02 + 0.55 * el: continue
                out.append(box_at(cx + dx_ * R * 0.962, cz + dz_ * R * 0.962, y + el * R * HS * 0.962 - 0.13, y + el * R * HS * 0.962 + 0.13, 0.26, 0.26, ang, lamp))
        PH = 1.5
        out.append(cyl_at(cx, cz, y - 0.3, y + PH - 0.18, R * 0.97, cream_p, 40))                                  # escenario
        out.append(cyl_at(cx, cz, y + PH - 0.18, y + PH, R * 1.0, cream_c, 40))                                   # cornisa del escenario
        terr, terr_d, rail = hexrgb(0xa5533b), hexrgb(0x7c3a28), hexrgb(0x2a2c30)
        nP = max(5, int(math.pi * R * 0.97 / 2.4))
        for k_ in range(nP):                                                                                      # celosías de terracota y barandilla, solo en el frente
            th = -math.pi / 2 * 0.92 + math.pi * 0.92 * (k_ + 0.5) / nP
            dx_, dz_ = ox * math.cos(th) - oz * math.sin(th), oz * math.cos(th) + ox * math.sin(th)
            a_ = -math.atan2(-dx_, dz_)
            px_, pz_ = cx + dx_ * (R * 0.97 + 0.02), cz + dz_ * (R * 0.97 + 0.02)
            out.append(box_at(px_, pz_, y + 0.12, y + 0.72, 1.5, 0.06, a_, terr))
            for q_ in range(4): out.append(box_at(px_ + dx_ * 0.02 + (-dz_) * (-0.54 + q_ * 0.36), pz_ + dz_ * 0.02 + dx_ * (-0.54 + q_ * 0.36), y + 0.18, y + 0.66, 0.08, 0.05, a_, terr_d))
            rx_, rz_ = cx + dx_ * R * 0.93, cz + dz_ * R * 0.93
            out.append(box_at(rx_, rz_, y + PH + 0.9, y + PH + 0.98, math.pi * R * 0.93 * 0.92 / nP + 0.05, 0.07, a_, rail))   # pasamanos
            for q_ in (-0.5, 0.0, 0.5): out.append(box_at(rx_ + (-dz_) * q_ * math.pi * R * 0.93 * 0.92 / nP, rz_ + dx_ * q_ * math.pi * R * 0.93 * 0.92 / nP, y + PH, y + PH + 0.9, 0.05, 0.05, a_, rail))   # montantes
        return out
    return out


def landmark_extras(eid, poly, rh, ytop, lm_parts, road_lines):
    stone = hexrgb(LM_COL[eid]); cc = poly.centroid; ang = edge_angle_to(poly, PLAZA)
    if eid == LM_AYTO:
        # Ayuntamiento de Alicante (barroco, s. XVIII): sillería dorada, dos torres octogonales con reloj y campanario abierto, cúpula azulejada central,
        # balaustrada con pináculos, balcones de forja en el piso noble, portadas con columnas salomónicas y arcos laterales (foto de referencia aportada).
        lime = hexrgb(0xe3cfa6); lime2 = hexrgb(0xd2bb8e); iron = hexrgb(0x2b2f33); shade = hexrgb(0x33383d); slate = hexrgb(0x7d8288); blue = hexrgb(0x3f78b5); white = hexrgb(0xf3f0e6)
        g0 = float(rh.min()); pts = list(poly.exterior.coords)[:-1]; n_ = len(pts)
        edges = [(math.hypot(pts[(i + 1) % n_][0] - pts[i][0], pts[(i + 1) % n_][1] - pts[i][1]), pts[i], pts[(i + 1) % n_]) for i in range(n_)]
        for L_, a_, b_ in edges:                                            # losa lisa de sillería sobre los muros (oculta las ventanas genéricas del atlas)
            if L_ < 0.3: continue
            dx, dz = (b_[0] - a_[0]) / L_, (b_[1] - a_[1]) / L_; nx, nz = dz, -dx
            mx, mz = (a_[0] + b_[0]) / 2, (a_[1] + b_[1]) / 2
            if nx * (mx - cc.x) + nz * (mz - cc.y) < 0: nx, nz = -nx, -nz
            lm_parts.append(box_at(mx + nx * 0.17, mz + nz * 0.17, float(hf(mx, mz)) - 0.4, ytop, L_ + 0.25, 0.34, -math.atan2(dz, dx), lime))
        for L_, a_, b_ in edges:                                            # fachada: solo las aristas que miran a la plaza
            if L_ < 6.0: continue
            dx, dz = (b_[0] - a_[0]) / L_, (b_[1] - a_[1]) / L_; nx, nz = dz, -dx
            mx, mz = (a_[0] + b_[0]) / 2, (a_[1] + b_[1]) / 2
            if nx * (mx - cc.x) + nz * (mz - cc.y) < 0: nx, nz = -nx, -nz
            pdx, pdz = PLAZA[0] - mx, PLAZA[1] - mz; pl = math.hypot(pdx, pdz) or 1.0
            if (nx * pdx + nz * pdz) / pl < 0.35: continue
            ang_e = -math.atan2(dz, dx); gm = float(hf(mx, mz))
            def at(t, off, a_=a_, b_=b_, nx=nx, nz=nz): return a_[0] + (b_[0] - a_[0]) * t + nx * off, a_[1] + (b_[1] - a_[1]) * t + nz * off
            lm_parts.append(box_at(mx + nx * 0.4, mz + nz * 0.4, ytop - 1.5, ytop - 0.9, L_ + 0.3, 0.6, ang_e, lime2))        # cornisa
            lm_parts.append(box_at(mx + nx * 0.3, mz + nz * 0.3, ytop - 0.9, ytop - 0.1, L_ + 0.1, 0.28, ang_e, lime2))       # balaustrada
            npin = max(int(L_ // 5), 1)
            for j in range(npin):                                                                                               # pináculos
                px, pz = at((j + 0.5) / npin, 0.3)
                lm_parts.append(pyramid_at(px, pz, ytop - 0.1, 0.22, 1.1, lime2))
            k = max(2, int(L_ // 3.2))
            for j in range(k):                                                                                                  # dos filas de balcones
                t = (j + 0.5) / k; wx, wz = at(t, 0.38)
                lm_parts.append(box_at(wx, wz, ytop - 6.6, ytop - 3.6, 1.0, 0.22, ang_e, shade))                                # ventana alta
                lm_parts.append(box_at(wx, wz, ytop - 3.6, ytop - 3.3, 1.6, 0.35, ang_e, lime2))                                 # dintel
                lm_parts.append(box_at(wx, wz, ytop - 12.4, ytop - 8.2, 1.15, 0.22, ang_e, shade))                               # ventana del piso noble
                lm_parts.append(box_at(wx, wz, ytop - 8.2, ytop - 7.5, 2.0, 0.4, ang_e, lime2))                                  # frontón
                bx_, bz_ = at(t, 0.85)
                lm_parts.append(box_at(bx_, bz_, ytop - 12.9, ytop - 12.6, min(2.6, L_ / k * 0.9), 0.9, ang_e, iron))            # balcón de forja
                lm_parts.append(box_at(bx_, bz_, ytop - 12.6, ytop - 11.6, min(2.6, L_ / k * 0.9), 0.1, ang_e, shade))
            if False:
                for t, wd, hh in ((0.3, 2.4, 4.4), (0.5, 3.4, 5.4), (0.72, 2.4, 4.4)):                                          # portadas (ahora sobre AYTO_FRONT, abajo)
                    px, pz = at(t, 0.37)
                    fx_, fz_ = at(t, 0.3)
                    lm_parts.append(box_at(fx_, fz_, gm - 0.3, gm + hh + 1.2, wd + 1.4, 0.3, ang_e, lime2))                      # marco de piedra
                    lm_parts.append(box_at(px, pz, gm - 0.3, gm + hh, wd, 0.2, ang_e, shade))                                    # hueco oscuro
                    if wd > 3.0:
                        for sg in (-1, 1):
                            cx_, cz_ = at(t + sg * (wd / 2 + 0.4) / L_, 0.6)
                            lm_parts.append(cyl_at(cx_, cz_, gm - 0.3, gm + hh + 0.8, 0.28, lime2, 8))                           # columnas salomónicas
        # fachada de la plaza como una sola línea (fotos del usuario): tres portadas con portones verdes (la central, con columnas salomónicas), puerta pequeña
        # a la derecha, arcos de paso bajo las torres y las cuatro banderas sobre el balcón central
        (fa_x, fa_z), (fb_x, fb_z) = AYTO_FRONT; FL = math.hypot(fb_x - fa_x, fb_z - fa_z); fux, fuz = (fb_x - fa_x) / FL, (fb_z - fa_z) / FL
        fnx, fnz = -fuz, fux
        if fnx * (PLAZA[0] - fa_x) + fnz * (PLAZA[1] - fa_z) < 0: fnx, fnz = -fnx, -fnz
        fang = -math.atan2(fuz, fux); green = hexrgb(0x2f6a3c)
        def fat(t, off): return fa_x + fux * FL * t + fnx * off, fa_z + fuz * FL * t + fnz * off
        gmf = float(hf(*fat(0.5, 0.0)))
        for t, wd, hh, col_ in ((0.33, 2.6, 4.6, True), (0.5, 3.4, 5.6, True), (0.67, 2.6, 4.6, True), (0.83, 2.0, 3.6, False)):
            fx_, fz_ = fat(t, 0.55); lm_parts.append(box_at(fx_, fz_, gmf - 0.3, gmf + hh + 1.4, wd + 1.6, 0.5, fang, lime2))           # marco de piedra labrada
            px, pz = fat(t, 0.82); lm_parts.append(box_at(px, pz, gmf - 0.3, gmf + hh, wd, 0.1, fang, green))                           # portón verde
            if col_:
                lm_parts.append(cyl_at(px, pz, gmf + hh - 0.3, gmf + hh + 0.02, wd / 2, green, 10))                                      # medio punto (aprox.)
                lm_parts.append(cyl_at(*fat(t, 0.6), gmf + hh + 1.2, gmf + hh + 2.6, 0.7, lime2, 8))                                     # escudo/remate sobre la portada
            if t == 0.5:
                for sg in (-1, 1):
                    cx_, cz_ = fat(t + sg * (wd / 2 + 0.45) / FL, 1.0)
                    lm_parts.append(cyl_at(cx_, cz_, gmf - 0.3, gmf + hh + 1.0, 0.3, lime2, 8))                                          # columnas salomónicas
        for t in (0.035, 0.965):                                                                                                         # arcos de paso bajo las torres
            px, pz = fat(t, 0.6); lm_parts.append(box_at(px, pz, gmf - 0.3, gmf + 5.4, 4.2, 0.2, fang, shade))
        FLAGS = (((0xf6c400, 0xd7261e), 0x1d4f9c), ((0xc60b1e, 0xffc400), None), ((0xf4f4f2, 0xf4f4f2), 0x2a55a8), ((0x1c3f94, 0x1c3f94), None))   # Comunitat Valenciana, España, Alicante, UE
        for k, ((c1, c2), band) in enumerate(FLAGS):
            t = 0.40 + k * 0.065; px, pz = fat(t, 1.6); y0 = ytop - 12.6
            px, pz = fat(t, 0.9)
            m = trimesh.creation.cylinder(radius=0.05, sections=6, segment=[[px, y0 + 0.2, pz], [px + fnx * 2.2, y0 + 4.7, pz + fnz * 2.2]])
            V_ = np.asarray(m.vertices); lm_parts.append((V_, np.asarray(m.faces), np.tile(hexrgb(0xd8d8d8), (len(V_), 1))))                 # asta inclinada hacia la plaza
            fx_, fz_ = px + fnx * 2.15, pz + fnz * 2.15; ty = y0 + 4.6
            if c1 == c2: lm_parts.append(box_at(fx_ + fux * 0.85, fz_ + fuz * 0.85, ty - 1.05, ty, 1.6, 0.04, fang, hexrgb(c1)))
            else:
                for j in range(3):
                    lm_parts.append(box_at(fx_ + fux * 0.85, fz_ + fuz * 0.85, ty - 1.05 + j * 0.35, ty - 0.7 + j * 0.35, 1.6, 0.04, fang, hexrgb(c1 if j % 2 else c2)))
            if band: lm_parts.append(box_at(fx_ + fux * 0.25, fz_ + fuz * 0.25, ty - 1.05 if c1 != 0xf4f4f2 else ty - 0.75, ty if c1 != 0xf4f4f2 else ty - 0.3, 0.4 if c1 != 0xf4f4f2 else 0.45, 0.06, fang, hexrgb(band)))
        # cúpula azulejada central sobre tambor de ladrillo rosado
        lm_parts.append(cyl_at(cc.x, cc.y, ytop - 0.2, ytop + 2.2, 4.3, hexrgb(0xc58f7c), 8))
        lm_parts.append(dome_at(cc.x, cc.y, ytop + 2.2, 4.1, 3.4, blue))
        lm_parts.append(cyl_at(cc.x, cc.y, ytop + 5.4, ytop + 7.0, 0.7, lime, 8))
        lm_parts.append(dome_at(cc.x, cc.y, ytop + 7.0, 0.8, 0.9, blue))
        # torres octogonales con reloj, balcón de remate y campanario abierto
        for q in nearest_vertices(poly, PLAZA, 2):
            tx_, tz_ = toward_centroid(poly, q, 3.8)
            ux_, uz_ = PLAZA[0] - tx_, PLAZA[1] - tz_; ul_ = math.hypot(ux_, uz_) or 1.0; ux_, uz_ = ux_ / ul_, uz_ / ul_
            top = ytop + 9.0
            lm_parts.append(cyl_at(tx_, tz_, g0 - 0.5, top, 3.5, lime, 8))                                                      # fuste octogonal
            lm_parts.append(cyl_at(tx_, tz_, top, top + 0.9, 4.6, slate, 8))                                                    # balcón con red
            lm_parts.append(cyl_at(tx_, tz_, top + 0.9, top + 5.4, 2.8, lime, 8))                                               # campanario
            for k_ in range(4):
                a2 = k_ * math.pi / 2 + math.pi / 4
                for sg in (-0.45, 0.45):
                    ox_, oz_ = -math.sin(a2) * sg, math.cos(a2) * sg
                    lm_parts.append(box_at(tx_ + math.cos(a2) * 2.6 + ox_, tz_ + math.sin(a2) * 2.6 + oz_, top + 2.4, top + 4.2, 0.5, 0.4, -a2, shade))   # huecos de campanas
            m = trimesh.creation.cone(radius=3.4, height=1.7, sections=8)
            m.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, [1, 0, 0])); m.apply_translation([tx_, top + 5.4, tz_])
            V_ = np.asarray(m.vertices); lm_parts.append((V_, np.asarray(m.faces), np.tile(slate, (len(V_), 1))))               # remate bajo de pizarra
            east_ = (tx_ - cc.x) * fux + (tz_ - cc.y) * fuz > 0                                                                  # visto desde la plaza: la torre de la derecha
            m = trimesh.creation.cylinder(radius=1.75, height=0.2, sections=16)
            m.apply_transform(trimesh.transformations.rotation_matrix(-math.atan2(uz_, ux_) + math.pi / 2, [0, 1, 0]))
            m.apply_translation([tx_ + ux_ * 3.25, ytop + 4.2, tz_ + uz_ * 3.25]); V_ = np.asarray(m.vertices)
            lm_parts.append((V_, np.asarray(m.faces), np.tile(white if east_ else lime2, (len(V_), 1))))                         # reloj (derecha) o medallón de piedra (izquierda)
            if east_:
                for a2, ln_ in ((0.9, 1.0), (2.2, 1.4)):                                                                           # agujas
                    m = trimesh.creation.box(extents=[0.1, ln_, 0.05]); m.apply_translation([0, ln_ / 2, 0]); m.apply_transform(trimesh.transformations.rotation_matrix(-a2, [0, 0, 1]))
                    m.apply_transform(trimesh.transformations.rotation_matrix(-math.atan2(uz_, ux_) + math.pi / 2, [0, 1, 0])); m.apply_translation([tx_ + ux_ * 3.38, ytop + 4.2, tz_ + uz_ * 3.38])
                    V_ = np.asarray(m.vertices); lm_parts.append((V_, np.asarray(m.faces), np.tile(iron, (len(V_), 1))))
    elif eid == LM_CONCA:
        # Concatedral de San Nicolás (s. XVII, herreriano): tambor octogonal con ventanas, cúpula de azulejo azul con nervios blancos, linterna y aguja; portada barroca
        # (referencia: fotos libres de Wikimedia Commons, CC BY-SA 3.0 es / 4.0).
        blue = hexrgb(0x3a6fb0); white = hexrgb(0xf1efe6); cream = hexrgb(0xe8dcc0); dark = hexrgb(0x33383d); gold = hexrgb(0xd0aa56)
        wall_slab(poly, ytop, cream, lm_parts)
        cx_, cz_ = cc.x, cc.y; R_ = 8.2
        lm_parts.append(cyl_at(cx_, cz_, ytop - 0.5, ytop + 5.6, R_, cream, 8))                                                  # tambor
        for k_ in range(8):
            a2 = k_ * math.pi / 4 + math.pi / 8
            lm_parts.append(box_at(cx_ + math.cos(a2) * (R_ * 0.924 + 0.1), cz_ + math.sin(a2) * (R_ * 0.924 + 0.1), ytop + 1.4, ytop + 4.6, 1.3, 0.25, -a2 - math.pi / 2, dark))
        lm_parts.append(cyl_at(cx_, cz_, ytop + 5.6, ytop + 6.3, R_ + 0.7, white, 8))                                            # cornisa
        lm_parts.append(ribbed_dome_at(cx_, cz_, ytop + 6.3, R_ - 0.2, 9.0, blue, white, 8))                                      # cúpula con nervios
        lm_parts.append(cyl_at(cx_, cz_, ytop + 14.9, ytop + 18.2, 1.3, cream, 8))                                                # linterna
        lm_parts.append(ribbed_dome_at(cx_, cz_, ytop + 18.2, 1.5, 1.8, blue, white, 8, rings=5, segs=16))
        lm_parts.append(cyl_at(cx_, cz_, ytop + 19.9, ytop + 22.4, 0.1, white, 6))
        lm_parts.append(dome_at(cx_, cz_, ytop + 22.2, 0.26, 0.26, gold))
        fe = front_edge_of(poly, road_lines)
        if fe: baroque_portal(lm_parts, fe[2], fe[3], fe[4], fe[5], fe[6], cream, dark, gold, 3.2, 5.2)
    elif eid == LM_SMARIA:
        # Basílica de Santa María (gótico levantino, fachada barroca de 1721): sillería dorada, portada con columnas salomónicas, torre del reloj a un lado y torre
        # maciza de sillarejo al otro (referencia: fotos libres de Wikimedia Commons, dominio público).
        gold = hexrgb(0xd0aa56); dark = hexrgb(0x33383d); rough = hexrgb(0xb7a27c); lite = hexrgb(0xeadfc4); slate = hexrgb(0x7d8288); white = hexrgb(0xf3f0e6)
        wall_slab(poly, ytop, stone, lm_parts)
        g0 = float(rh.min())
        vs = nearest_vertices(poly, (150.0, -300.0), 2)
        for ti, q in enumerate(vs):
            tx_, tz_ = toward_centroid(poly, q, 3.8)
            if ti == 0:                                                                                                    # torre del reloj, barroca
                lm_parts.append(box_at(tx_, tz_, g0 - 0.5, ytop + 9.0, 5.6, 5.6, ang, stone))
                lm_parts.append(box_at(tx_, tz_, ytop + 9.0, ytop + 9.8, 6.5, 6.5, ang, lite))
                lm_parts.append(box_at(tx_, tz_, ytop + 9.8, ytop + 13.4, 4.4, 4.4, ang, stone))
                for sx_ in (-1, 1):
                    lm_parts.append(box_at(tx_ + math.cos(-ang) * sx_ * 1.1, tz_ + math.sin(-ang) * sx_ * 1.1, ytop + 10.6, ytop + 12.8, 0.9, 4.6, ang, dark))   # huecos de campanas
                lm_parts.append(box_at(tx_, tz_, ytop + 13.4, ytop + 14.0, 5.4, 5.4, ang, lite))
                lm_parts.append(pyramid_at(tx_, tz_, ytop + 14.0, 2.2, 3.4, slate, ang))
                lm_parts.append(box_at(tx_ + math.sin(ang) * 2.9, tz_ + math.cos(ang) * 2.9, ytop + 3.4, ytop + 6.2, 2.6, 0.15, ang, white))                          # esfera del reloj
            else:                                                                                                          # torre maciza de sillarejo
                lm_parts.append(box_at(tx_, tz_, g0 - 0.5, ytop + 15.0, 6.8, 6.8, ang, rough))
                lm_parts.append(box_at(tx_, tz_, ytop + 15.0, ytop + 15.9, 7.6, 7.6, ang, stone))
                lm_parts.append(box_at(tx_, tz_, ytop + 5.0, ytop + 9.5, 0.9, 6.9, ang, dark))                                                         # saetera
        fe = front_edge_of(poly, road_lines)
        if fe: baroque_portal(lm_parts, fe[2], fe[3], fe[4], fe[5], fe[6], stone, dark, gold, 3.6, 5.6)
    elif eid == LM_MERCAT:
        # Mercado Central (1921, E. Sánchez Sedeño): nave de ladrillo con ventanas altas y estrechas, cornisa de piedra, fachada principal con torre escalonada
        # y «MERCADO» sobre la escalinata, y rotonda de la pescadería con cúpula de pizarra (referencias libres de Wikimedia Commons, CC0/CC BY-SA).
        stone = hexrgb(0xe6dcc3); dark = hexrgb(0x3a3f46); slate = hexrgb(0x7a7f86); gold = hexrgb(0xc9a15a)
        pts = list(poly.exterior.coords)[:-1]; g0 = float(rh.min())
        n_ = len(pts); edges = []
        for i in range(n_):
            a_, b_ = pts[i], pts[(i + 1) % n_]; L_ = math.hypot(b_[0] - a_[0], b_[1] - a_[1])
            edges.append((L_, a_, b_))
        # rotonda: la cadena de aristas cortas (< 4,5 m) forma el arco de la pescadería
        runs, cur = [], []
        for i in range(2 * n_):                                                      # rachas de aristas cortas consecutivas (la mayor es el arco)
            L_, a_, b_ = edges[i % n_]
            if L_ < 4.5: cur.append(a_); cur.append(b_)
            else:
                if cur: runs.append(cur)
                cur = []
        if cur: runs.append(cur)
        rot = None
        if runs:
            arc = np.array(max(runs, key=len))
            if len(arc) >= 10:
                A_ = np.c_[2 * arc[:, 0], 2 * arc[:, 1], np.ones(len(arc))]; bb_ = (arc ** 2).sum(1)
                sol = np.linalg.lstsq(A_, bb_, rcond=None)[0]; rr = math.sqrt(max(sol[2] + sol[0] ** 2 + sol[1] ** 2, 1.0))
                if 3.0 < rr < 14.0: rot = (float(sol[0]), float(sol[1]), rr)
        brick = hexrgb(0xc49a72)
        for L_, a_, b_ in edges:                                            # losa de ladrillo lisa sobre cada muro: oculta las ventanas genéricas del atlas
            if L_ < 0.3: continue
            dx, dz = (b_[0] - a_[0]) / L_, (b_[1] - a_[1]) / L_; nx, nz = dz, -dx
            mx, mz = (a_[0] + b_[0]) / 2, (a_[1] + b_[1]) / 2
            if nx * (mx - cc.x) + nz * (mz - cc.y) < 0: nx, nz = -nx, -nz
            lm_parts.append(box_at(mx + nx * 0.17, mz + nz * 0.17, float(hf(mx, mz)) - 0.4, ytop, L_ + 0.25, 0.34, -math.atan2(dz, dx), brick))
        for L_, a_, b_ in edges:
            if L_ < 6.0: continue
            dx, dz = (b_[0] - a_[0]) / L_, (b_[1] - a_[1]) / L_; nx, nz = dz, -dx
            mx, mz = (a_[0] + b_[0]) / 2, (a_[1] + b_[1]) / 2
            if nx * (mx - cc.x) + nz * (mz - cc.y) < 0: nx, nz = -nx, -nz
            ang_e = -math.atan2(dz, dx)
            if rot and math.hypot(mx - rot[0], mz - rot[1]) < rot[2] + 3.0: continue
            lm_parts.append(box_at(mx + nx * 0.35, mz + nz * 0.35, ytop - 1.6, ytop - 0.8, L_ + 0.3, 0.5, ang_e, stone))       # cornisa de piedra
            lm_parts.append(box_at(mx + nx * 0.4, mz + nz * 0.4, g0 + 2.4, g0 + 3.0, L_, 0.42, ang_e, stone))              # zócalo de piedra
            k = max(1, int(L_ // 4.2))
            for j in range(k):
                t = (j + 0.5) / k
                wx, wz = a_[0] + (b_[0] - a_[0]) * t, a_[1] + (b_[1] - a_[1]) * t
                lm_parts.append(box_at(wx + nx * 0.4, wz + nz * 0.4, ytop - 11.0, ytop - 3.4, 0.9, 0.2, ang_e, dark))        # ventana alta y estrecha (persiana)
        if rot:
            rcx, rcz, rr = rot
            lm_parts.append(dome_at(rcx, rcz, ytop - 0.4, rr * 0.98, rr * 0.8, slate))
            lm_parts.append(cyl_at(rcx, rcz, ytop + rr * 0.78 - 0.4, ytop + rr * 0.78 + 1.6, 1.1, stone, 12))
            lm_parts.append(dome_at(rcx, rcz, ytop + rr * 0.78 + 1.6, 1.3, 1.5, slate))
            for q in range(20):
                a2 = q * 2 * math.pi / 20
                lm_parts.append(box_at(rcx + math.cos(a2) * (rr + 0.4), rcz + math.sin(a2) * (rr + 0.4), g0 + 4.0, ytop - 2.2, 0.95, 0.2, -a2 - math.pi / 2, dark))
        def _dseg(q, a_, b_):
            ddx, ddz = b_[0] - a_[0], b_[1] - a_[1]; l2 = ddx * ddx + ddz * ddz or 1.0
            t_ = max(0.0, min(1.0, ((q[0] - a_[0]) * ddx + (q[1] - a_[1]) * ddz) / l2)); return math.hypot(q[0] - a_[0] - t_ * ddx, q[1] - a_[1] - t_ * ddz)
        be = None                                                           # fachada principal: la arista larga más cercana a la avenida (distancia a la calzada, no al nodo)
        for L_, a_, b_ in edges:
            if L_ < 14.0: continue
            mid = ((a_[0] + b_[0]) / 2, (a_[1] + b_[1]) / 2); dd = 1e9
            for r_ in road_lines:
                if r_["k"] not in ("primary", "secondary"): continue
                pp = r_["p"]
                for i_ in range(len(pp) - 1): dd = min(dd, _dseg(mid, pp[i_], pp[i_ + 1]))
            if dd < 90 and (be is None or dd < be[0]): be = (dd, a_, b_, mid)
        be = (0.0, MERCAT_FRONT[0], MERCAT_FRONT[1], ((MERCAT_FRONT[0][0] + MERCAT_FRONT[1][0]) / 2, (MERCAT_FRONT[0][1] + MERCAT_FRONT[1][1]) / 2))   # fotos del usuario: la escalinata da a Alfonso el Sabio (cuerpo saliente de la huella), con la rotonda a la izquierda
        if True:
            if be:
                _, a_, b_, mid = be
                dx, dz = b_[0] - a_[0], b_[1] - a_[1]; ll = math.hypot(dx, dz) or 1; dx, dz = dx / ll, dz / ll
                nx, nz = dz, -dx
                if nx * (mid[0] - cc.x) + nz * (mid[1] - cc.y) < 0: nx, nz = -nx, -nz
                angp = -math.atan2(dz, dx); gg = float(hf(mid[0], mid[1]))
                # cuerpo central (fotos del usuario): hastial escalonado de ladrillo con tres ventanales altos y bolas en los escalones, gran arco acristalado
                # sobre la escalinata y dos torres de piedra a los lados con el rótulo «MERCADO» y remate de bolas
                def F_(t, o): return mid[0] + dx * t + nx * o, mid[1] + dz * t + nz * o
                def BX(t, o, y0_, y1_, su, sn, col_): q_ = F_(t, o); lm_parts.append(box_at(q_[0], q_[1], y0_, y1_, su, sn, angp, col_))
                def BALL(t, o, y_, r_): q_ = F_(t, o); lm_parts.append(cyl_at(q_[0], q_[1], y_, y_ + r_ * 0.5, r_ * 0.6, stone, 10)); lm_parts.append(dome_at(q_[0], q_[1], y_ + r_ * 0.5, r_, r_ * 1.6, stone))
                BX(0, -0.6, gg - 0.3, ytop + 3.0, 7.6, 2.4, brick)                                                       # hastial
                BX(0, -0.6, ytop + 3.0, ytop + 5.4, 4.8, 2.4, brick)
                BX(0, -0.6, ytop + 5.4, ytop + 6.8, 2.2, 2.4, brick)
                for (w_, y_) in ((7.9, ytop + 3.0), (5.1, ytop + 5.4), (2.5, ytop + 6.8)): BX(0, -0.6, y_, y_ + 0.35, w_, 2.6, stone)   # albardillas de piedra
                for sg in (-1, 1): BALL(sg * 3.3, -0.6, ytop + 3.35, 0.55); BALL(sg * 2.0, -0.6, ytop + 5.75, 0.5)
                BALL(0, -0.6, ytop + 7.15, 0.55)
                for q in (-1.6, 0.0, 1.6): BX(q, 0.62, ytop - 7.0, ytop + 2.4 + (1.2 if q == 0 else 0.0), 0.75, 0.1, dark)      # ventanales altos y estrechos
                BX(0, 0.66, gg + 6.6, gg + 7.2, 6.8, 0.3, stone)                                                          # arco de piedra sobre la entrada
                BX(0, 0.62, gg - 0.2, gg + 6.6, 5.8, 0.1, dark)                                                           # gran puerta de cristal y hierro
                for q in (-1.9, 0.0, 1.9): BX(q, 0.7, gg - 0.2, gg + 6.6, 0.14, 0.1, hexrgb(0x6a6e72))
                BX(0, 0.7, gg + 3.3, gg + 3.42, 5.8, 0.1, hexrgb(0x6a6e72))
                for sg in (-1, 1):                                                                                         # torres laterales de piedra con «MERCADO»
                    BX(sg * 5.4, -0.4, gg - 0.3, ytop + 4.6, 3.6, 3.4, stone)
                    BX(sg * 5.4, -0.4, ytop + 4.6, ytop + 5.1, 4.1, 3.9, hexrgb(0xd8ccb0))
                    BX(sg * 5.4, 1.32, ytop - 4.2, ytop + 0.4, 2.4, 0.1, hexrgb(0xf7f3ea))                                    # panel del rótulo
                    for q in range(3): BX(sg * 5.4 + (q - 1) * 0.6, 1.4, ytop - 3.6 + q * 1.4, ytop - 2.9 + q * 1.4, 1.5, 0.06, hexrgb(0x8a8378))
                    BX(sg * 5.4, 1.32, gg + 2.0, gg + 9.0, 1.0, 0.1, dark)                                                  # ventana alta de la torre
                    BALL(sg * 5.4, -0.4, ytop + 5.1, 0.95)
                    for c_ in (-1, 1): BALL(sg * 5.4 + c_ * 1.5, 1.0, ytop + 5.1, 0.35)
                for st_i in range(9):                                                                                     # escalinata ancha de piedra
                    BX(0, 1.2 + (8 - st_i) * 0.42, gg - 0.3, gg + 0.17 * (st_i + 1), 13.6, 0.44, hexrgb(0xc9c2b2))
    elif eid == LM_AUDIT:
        lm_parts.append(dome_at(cc.x, cc.y, ytop - 0.5, 7.0, 6.0, hexrgb(0xf4f1ea)))
    elif eid == LM_STATION:
        # Alacant Terminal (foto del usuario, fachada de la Av. de Salamanca): alas bajas de granito gris con grandes ventanas cuadradas oscuras; en el centro,
        # dos bloques de vidrio negro volados sobre las entradas (el de la derecha, más ancho y alto) a los lados de la torre de granito con el reloj de marcas
        # sin esfera y el rótulo ALACANT TERMINAL; escalinatas a las dos entradas y, en el ala larga de la derecha, el nombre de Adif en verde.
        gran = hexrgb(0xb3b0aa); gran2 = hexrgb(0x8f8c87); glass = hexrgb(0x15181c); mull = hexrgb(0x2c3136); dark = hexrgb(0x1d2125); step = hexrgb(0xa9a59d)
        wall_slab(poly, ytop, gran, lm_parts)
        for e in edge_list(poly):
            if e[0] < 8.0: continue
            ang_e = -math.atan2(e[5], e[4])
            lm_parts.append(box_at(e[3][0] + e[6] * 0.35, e[3][1] + e[7] * 0.35, ytop - 0.7, ytop + 0.2, e[0] + 0.3, 0.55, ang_e, gran2))      # remate
            if e[6] < 0.7 and e[0] >= 14.0:                                                                                                    # resto de fachadas: ventanas cuadradas
                window_rows(lm_parts, e, ytop, [(4.2, 2.4, 2.6, False)], 6.0, dark, margin=3.0)
        (ax_, az_), (bx_, bz_) = STATION_FRONT                                                                                                  # de sur (izquierda en la foto) a norte
        L_ = math.hypot(bx_ - ax_, bz_ - az_); ux, uz = (bx_ - ax_) / L_, (bz_ - az_) / L_; nx, nz = -uz, ux
        if nx < 0: nx, nz = -nx, -nz                                                                                                            # normal hacia la avenida (este)
        ang = -math.atan2(uz, ux); g = float(hf((ax_ + bx_) / 2, (az_ + bz_) / 2)); H = ytop - g
        F0 = 4.6                                                                                                                                # plano de la fachada nueva, por delante de los entrantes del contorno
        def at(t, off): return ax_ + ux * t + nx * off, az_ + uz * t + nz * off
        def blk(t0, t1, f0, f1, y0, y1, col):
            cx_, cz_ = at((t0 + t1) / 2, (f0 + f1) / 2); lm_parts.append(box_at(cx_, cz_, y0, y1, t1 - t0, f1 - f0, ang, col))
        T1, T2, T3, T4 = 12.0, 21.3, 29.1, 40.6
        for t0, t1, nw in ((0.0, T1, 2), (T4, L_, 3)):                                                                                         # alas bajas
            blk(t0, t1, F0 - 5.0, F0, g - 0.3, ytop, gran)
            blk(t0 - 0.2, t1 + 0.2, F0 - 5.0, F0 + 0.25, ytop - 0.55, ytop + 0.15, gran2)
            for k in range(nw):
                tc = t0 + (t1 - t0) * (k + 0.5) / nw
                blk(tc - 1.6, tc + 1.6, F0, F0 + 0.12, g + 0.34 * H, g + 0.56 * H, dark)                                                       # ventana cuadrada
        for t0, t1, top, yb in ((T1, T2, g + 1.75 * H, g + 0.60 * H), (T3, T4, g + 1.9 * H, g + 0.68 * H)):                                  # bloques de vidrio negro volados
            blk(t0, t1, F0 - 9.0, F0 + 1.2, yb, top, glass)
            blk(t0, t1, F0 - 9.0, F0 + 1.3, top - 0.25, top, mull)
            y = yb + 3.1
            while y < top - 1.0:
                blk(t0 - 0.05, t1 + 0.05, F0 + 1.2, F0 + 1.3, y, y + 0.12, mull); y += 3.1                                                  # juntas horizontales del vidrio
            n_ = max(2, int((t1 - t0) // 2.6))
            for k in range(1, n_):
                tm = t0 + (t1 - t0) * k / n_; blk(tm - 0.05, tm + 0.05, F0 + 1.2, F0 + 1.3, yb, top, mull)                                   # montantes
            blk(t0 + 0.4, t1 - 0.4, F0 - 1.6, F0 - 1.4, g + 0.2, yb, hexrgb(0x2a3a44))                                                         # entrada acristalada, retranqueada
            blk(t0, t1, F0 - 1.4, F0 + 1.2, g - 0.3, g + 0.1, step)
            for si in range(5):                                                                                                                 # escalinata
                blk(t0 + 0.3, t1 - 0.3, F0 + 1.2 + si * 0.55, F0 + 1.75 + si * 0.55, g - 0.3, g + 0.1 + 0.22 * (4 - si), step)
        blk(T2, T3, F0 - 9.0, F0 + 0.6, g - 0.3, g + 1.85 * H, gran)                                                                        # torre de granito del reloj
        blk(T2 - 0.1, T3 + 0.1, F0 - 9.0, F0 + 0.7, g + 1.85 * H - 0.3, g + 1.85 * H + 0.15, gran2)
        y = g + 1.2
        while y < g + 1.8 * H:
            blk(T2, T3, F0 + 0.6, F0 + 0.64, y, y + 0.05, gran2); y += 1.2                                                                   # hiladas de las placas
        blk(T2 + 0.4, T3 - 0.4, F0 + 0.6, F0 + 3.4, g - 0.3, g + 1.2, gran)                                                                 # jardinera bajo la torre
        blk(T2 + 0.9, T3 - 0.9, F0 + 0.6, F0 + 0.75, g + 0.45 * H, g + 0.45 * H + 0.9, hexrgb(0x1f4f9a))                                    # panel azul de información turística
        ccx, ccz = at((T2 + T3) / 2, F0 + 0.66); cy = g + 1.35 * H; R = 2.4
        for k in range(12):                                                                                                                     # reloj: solo marcas y agujas, sin esfera
            a2 = k * math.pi / 6; ln_ = 0.75 if k % 3 == 0 else 0.45
            ox, oy = math.sin(a2) * (R - ln_ / 2), math.cos(a2) * (R - ln_ / 2)
            m = trimesh.creation.box(extents=[0.14, ln_, 0.06]); m.apply_transform(trimesh.transformations.rotation_matrix(-a2, [0, 0, 1]))
            m.apply_transform(trimesh.transformations.rotation_matrix(ang, [0, 1, 0])); m.apply_translation([ccx + ux * ox, cy + oy, ccz + uz * ox])
            V_ = np.asarray(m.vertices); lm_parts.append((V_, np.asarray(m.faces), np.tile(dark, (len(V_), 1))))
        for a2, ln_ in ((-0.35, 1.5), (2.7, 2.1)):                                                                                              # agujas
            m = trimesh.creation.box(extents=[0.12, ln_, 0.06]); m.apply_translation([0, ln_ / 2, 0]); m.apply_transform(trimesh.transformations.rotation_matrix(-a2, [0, 0, 1]))
            m.apply_transform(trimesh.transformations.rotation_matrix(ang, [0, 1, 0])); m.apply_translation([ccx, cy, ccz])
            V_ = np.asarray(m.vertices); lm_parts.append((V_, np.asarray(m.faces), np.tile(dark, (len(V_), 1))))
        sx, sz = at((T2 + T3) / 2, F0 + 0.68)
        LM_SIGNS.append(("ALACANT TERMINAL", "brand|terminal", sx, sz, nx, nz, 7.0, g + 0.66 * H, "fascia", 7.0 * 60 / 320))
        sx, sz = at(T4 + (L_ - T4) * 0.55, F0 + 0.05)
        LM_SIGNS.append(("adif", "brand|adif", sx, sz, nx, nz, 12.0, g + 0.66 * H, "fascia", 12.0 * 60 / 320))
    elif eid == LM_BUS:
        # Estación de autobuses: caja de paneles de chapa gris con juntas, filas de ventanas cuadradas pequeñas, planta baja acristalada
        # bajo una visera, y el letrero bilingüe en la fachada de la Av. de Loring.
        grey = hexrgb(0x8c9094); joint = hexrgb(0x73777b); win = hexrgb(0x1f262c); glass = hexrgb(0x2b3a44); mull = hexrgb(0x3a3f44); visor = hexrgb(0x5d6166)
        wall_slab(poly, ytop, grey, lm_parts)
        edges = [e for e in edge_list(poly) if e[0] >= 6.0]
        front = max([e for e in edges if e[7] < -0.5] or edges, key=lambda e: e[0])
        for e in edges:
            L_, a_, b_, mid, dx, dz, nx, nz = e; ang_e = -math.atan2(dz, dx); g = float(hf(mid[0], mid[1]))
            def at(t, off): return a_[0] + dx * t + nx * off, a_[1] + dz * t + nz * off
            n_ = max(1, int(L_ // 3.0))
            for k in range(1, n_):                                                                                                     # juntas verticales de los paneles
                px_, pz_ = at(L_ * k / n_, 0.36); lm_parts.append(box_at(px_, pz_, g + 3.9, ytop, 0.08, 0.06, ang_e, joint))
            px_, pz_ = at(L_ / 2, 0.36); lm_parts.append(box_at(px_, pz_, g + (ytop - g) * 0.62, g + (ytop - g) * 0.62 + 0.08, L_, 0.06, ang_e, joint))
            window_rows(lm_parts, e, ytop, [(2.0, 1.1, 1.1, False), (4.6, 1.1, 1.1, False)], 2.4, win, off=0.4, margin=1.6)
            if e is front or abs(nx) > 0.7:                                                                                            # planta baja de vidrio y visera
                px_, pz_ = at(L_ / 2, 0.38); lm_parts.append(box_at(px_, pz_, g + 0.1, g + 3.5, L_ - 1.0, 0.1, ang_e, glass))
                for k in range(int(L_ // 2.5) + 1):
                    qx_, qz_ = at(0.5 + (L_ - 1.0) * k / max(1, int(L_ // 2.5)), 0.44); lm_parts.append(box_at(qx_, qz_, g + 0.1, g + 3.5, 0.1, 0.06, ang_e, mull))
                px_, pz_ = at(L_ / 2, 1.8); lm_parts.append(box_at(px_, pz_, g + 3.6, g + 3.95, L_ - 0.4, 3.4, ang_e, visor))
        L_, a_, b_, mid, dx, dz, nx, nz = front; g = float(hf(mid[0], mid[1]))
        sx_, sz_ = mid[0] + nx * 0.5, mid[1] + nz * 0.5
        LM_SIGNS.append(("ESTACIÓN DE AUTOBUSES", "brand|busest", sx_, sz_, nx, nz, 15.0, ytop - 3.2, "fascia", 15.0 * 60 / 320))
        LM_SIGNS.append(("ESTACIÓ D'AUTOBUSOS", "brand|busest", sx_, sz_, nx, nz, 13.0, ytop - 3.2 - 2.6, "fascia", 13.0 * 60 / 320))
    elif eid == LM_TEATRO:
        # Teatro Principal (1847, neoclásico): sillería clara con cinco filas de ventanas, balcones en el piso noble, cornisa volada y la caja escénica ocre más alta.
        cream = hexrgb(0xe6d8b6); ochre = hexrgb(0xdcc99b); dark = hexrgb(0x3c4046); iron = hexrgb(0x2b2f33); lite = hexrgb(0xf0e6c8)
        wall_slab(poly, ytop, cream, lm_parts)
        for e in edge_list(poly):
            if e[0] < 5.0: continue
            lm_parts.append(box_at(e[3][0] + e[6] * 0.5, e[3][1] + e[7] * 0.5, ytop - 1.3, ytop - 0.4, e[0] + 0.5, 0.9, -math.atan2(e[5], e[4]), lite))     # cornisa volada
            lm_parts.append(box_at(e[3][0] + e[6] * 0.3, e[3][1] + e[7] * 0.3, float(hf(e[3][0], e[3][1])) + 3.3, float(hf(e[3][0], e[3][1])) + 3.7, e[0], 0.5, -math.atan2(e[5], e[4]), lite))  # imposta
            window_rows(lm_parts, e, ytop, [(1.8, 1.0, 1.0, False), (4.6, 1.9, 1.1, False), (8.9, 2.5, 1.2, True), (13.2, 1.6, 0.9, False)], 3.0, dark, frame=lite, balcony=iron)
        fe = front_edge_of(poly, road_lines, min_len=15.0)
        mx_, mz_ = (fe[2][0], fe[2][1]) if fe else (poly.centroid.x, poly.centroid.y)
        c0 = poly.centroid; vx, vz = c0.x - mx_, c0.y - mz_; vl = math.hypot(vx, vz) or 1.0
        bx_, bz_ = c0.x + vx / vl * 6.0, c0.y + vz / vl * 6.0                                                                                    # la caja escénica va al fondo
        mr = poly.minimum_rotated_rectangle; rc = list(mr.exterior.coords)[:4]
        e1 = (rc[1][0] - rc[0][0], rc[1][1] - rc[0][1]); e2 = (rc[2][0] - rc[1][0], rc[2][1] - rc[1][1]); ang_r = -math.atan2(e1[1], e1[0])
        wl, wd = math.hypot(*e1), math.hypot(*e2)
        lm_parts.append(box_at(bx_, bz_, ytop - 0.5, ytop + 11.0, wl * 0.45, wd * 0.62, ang_r, ochre))
        lm_parts.append(box_at(bx_, bz_, ytop + 11.0, ytop + 11.8, wl * 0.45 + 0.8, wd * 0.62 + 0.8, ang_r, lite))
        # Fachada de la Plaza de Ruperto Chapí (foto del usuario): pórtico de seis columnas toscanas con entablamento y frontón triangular, escalinata y portones
        # gris verdoso; detrás, el cuerpo alto de la sala con tejado a dos aguas, hastial con óculo y ventanitas corridas en los costados.
        (fa_x, fa_z), (fb_x, fb_z) = TEATRO_FRONT; FL = math.hypot(fb_x - fa_x, fb_z - fa_z); ux, uz = (fb_x - fa_x) / FL, (fb_z - fa_z) / FL
        nx, nz = -uz, ux; c0 = poly.centroid; mx_, mz_ = (fa_x + fb_x) / 2, (fa_z + fb_z) / 2
        if nx * (mx_ - c0.x) + nz * (mz_ - c0.y) < 0: nx, nz = -nx, -nz
        ang = -math.atan2(uz, ux); g = float(hf(mx_, mz_)); stone = hexrgb(0xd6c3a0); door = hexrgb(0x55706a)
        def at(t, off): return mx_ + ux * t + nx * off, mz_ + uz * t + nz * off
        def prism(cx_, cz_, y0, h, w, d, ax_, az_, col):                                                     # prisma triangular: base w (a lo largo de ax), fondo d, cumbrera a lo largo del fondo
            px_, pz_ = -az_, ax_; V = []
            for sd in (-1, 1):
                ex, ez = cx_ + px_ * sd * d / 2, cz_ + pz_ * sd * d / 2
                V += [[ex - ax_ * w / 2, y0, ez - az_ * w / 2], [ex + ax_ * w / 2, y0, ez + az_ * w / 2], [ex, y0 + h, ez]]
            F = [[0, 1, 2], [3, 5, 4], [0, 3, 4], [0, 4, 1], [1, 4, 5], [1, 5, 2], [2, 5, 3], [2, 3, 0]]
            V = np.array(V, float); return V, np.array(F), np.tile(col, (len(V), 1))
        W = FL * 0.74; yc = ytop - 2.2; DP = 5.0
        for k in range(6):                                                                                  # columnas
            px, pz = at(-W / 2 + 0.7 + k * (W - 1.4) / 5, DP - 0.8)
            lm_parts.append(cyl_at(px, pz, g + 0.6, yc, 0.68, stone, 14))
            lm_parts.append(box_at(px, pz, g + 0.3, g + 0.7, 1.7, 1.7, ang, lite))                           # basa
            lm_parts.append(box_at(px, pz, yc - 0.5, yc, 1.7, 1.7, ang, lite))                                # capitel
        px, pz = at(0, DP / 2); lm_parts.append(box_at(px, pz, yc, yc + 1.8, W + 0.8, DP + 0.4, ang, stone))   # entablamento
        lm_parts.append(prism(px, pz, yc + 1.8, 3.6, W + 1.2, DP + 0.6, ux, uz, stone))                        # frontón
        for si in range(4):                                                                                 # escalinata
            px, pz = at(0, DP + 0.3 - si * 0.5); lm_parts.append(box_at(px, pz, g - 0.3, g + 0.15 * (4 - si), W + 1.0, 1.4, ang, lite))
        px, pz = at(0, DP / 2); lm_parts.append(box_at(px, pz, g - 0.3, g + 0.55, W + 0.6, DP, ang, lite))
        for t in (-W * 0.22, W * 0.22):                                                                     # portones
            px, pz = at(t, 0.45); lm_parts.append(box_at(px, pz, g + 0.5, g + 4.6, 2.4, 0.15, ang, door))
        px, pz = at(0, 0.45); lm_parts.append(box_at(px, pz, g + 5.6, g + 8.0, 1.6, 0.15, ang, dark)); lm_parts.append(box_at(px, pz, g + 5.4, g + 5.6, 2.4, 0.5, ang, iron))   # balcón central
        bw = FL * 0.66; blen = 34.0; bcx, bcz = mx_ - nx * (blen / 2 - 0.3), mz_ - nz * (blen / 2 - 0.3)      # cuerpo alto de la sala
        lm_parts.append(box_at(bcx, bcz, ytop - 0.5, ytop + 5.0, bw, blen, ang, lite))
        lm_parts.append(prism(bcx, bcz, ytop + 5.0, 4.6, bw + 0.6, blen + 0.6, ux, uz, hexrgb(0xb0644a)))      # tejado a dos aguas (teja)
        V_, F_, C_ = prism(mx_ + nx * 0.05, mz_ + nz * 0.05, ytop + 5.0, 4.3, bw, 0.3, ux, uz, lite); lm_parts.append((V_, F_, C_))   # hastial delantero
        m = trimesh.creation.cylinder(radius=0.85, height=0.2, sections=16); m.apply_transform(trimesh.transformations.rotation_matrix(math.atan2(nx, nz), [0, 1, 0]))
        m.apply_translation([mx_ + nx * 0.25, ytop + 6.6, mz_ + nz * 0.25]); V_ = np.asarray(m.vertices); lm_parts.append((V_, np.asarray(m.faces), np.tile(dark, (len(V_), 1))))   # óculo
        for sg in (-1, 1):                                                                                  # ventanitas corridas del cuerpo alto
            for k in range(8):
                cxw, czw = bcx + ux * sg * (bw / 2 + 0.05) - nx * (k - 3.5) * 3.8, bcz + uz * sg * (bw / 2 + 0.05) - nz * (k - 3.5) * 3.8
                lm_parts.append(box_at(cxw, czw, ytop + 1.6, ytop + 3.0, 0.12, 1.0, ang, dark))
    elif eid in (LM_ECI1, LM_ECI2, LM_SABA):
        edges_ = edge_list(poly)
        if eid == LM_SABA:
            # Sede social del Banco Sabadell (Glorieta de la Estrella): muro cortina azul grisáceo con pilares blancos y, en lo alto, una arcada de arcos blancos; rótulo azul en la cubierta.
            white = hexrgb(0xf2f1ec); dark = hexrgb(0x27384c); blue = hexrgb(0x1d78b8)
            wall_slab(poly, ytop, hexrgb(0x7894b2), lm_parts)
            for e in edges_:
                L = e[0]
                if L < 5.0: continue
                dx, dz, nx, nz = e[4], e[5], e[6], e[7]; ang = -math.atan2(dz, dx); gg = float(hf(e[3][0], e[3][1]))
                n_ = max(1, int(L // 3.2)); pit = L / n_
                for k in range(n_ + 1):                                                                                                      # pilares blancos
                    t = -L / 2 + k * pit
                    lm_parts.append(box_at(e[3][0] + dx * t + nx * 0.3, e[3][1] + dz * t + nz * 0.3, gg - 0.3, ytop - 3.0, 0.55, 0.5, ang, white))
                lm_parts.append(box_at(e[3][0] + nx * 0.35, e[3][1] + nz * 0.35, ytop - 3.4, ytop - 3.0, L + 0.3, 0.6, ang, white))         # imposta de la arcada
                lm_parts.append(box_at(e[3][0] + nx * 0.35, e[3][1] + nz * 0.35, ytop - 0.7, ytop + 0.2, L + 0.3, 0.6, ang, white))         # peto superior
                for k in range(n_):
                    t = -L / 2 + (k + 0.5) * pit
                    px, pz = e[3][0] + dx * t + nx * 0.2, e[3][1] + dz * t + nz * 0.2
                    lm_parts.append(box_at(px, pz, ytop - 3.0, ytop - 0.7, pit - 0.9, 0.3, ang, dark))                                       # hueco de la arcada
                    lm_parts.append(cyl_at(px + nx * 0.1, pz + nz * 0.1, ytop - 1.0, ytop - 0.7, (pit - 0.9) / 2, white, 10))               # remate en arco (aprox.)
                    for yy in (6.0, 9.4, 12.8, 16.2, 19.6, 23.0):
                        if gg + yy < ytop - 3.4: lm_parts.append(box_at(px, pz, gg + yy, gg + yy + 0.18, pit - 0.6, 0.16, ang, white))      # forjados vistos
            fe = front_edge_of(poly, road_lines, min_len=15.0, near=140.0)
            if fe:
                a_, b_, mid, dx, dz, nx, nz = fe; ang = -math.atan2(dz, dx)
                lm_parts.append(box_at(mid[0] - nx * 3.0, mid[1] - nz * 3.0, ytop + 0.2, ytop + 1.7, 6.5, 0.4, ang, blue))                 # rótulo
        else:
            # El Corte Inglés: losa de sillería beige con juntas horizontales, zócalo marrón y cartel crema; el de la Glorieta de la Estrella lleva en la esquina la torre de muro cortina negro.
            beige = hexrgb(0xcdbf9f); groove = hexrgb(0xb5a688); brown = hexrgb(0x4b3c33); glass = hexrgb(0x1b2430); mull = hexrgb(0x3d454c); sign = hexrgb(0xe3d7b8)
            dark_ = (eid == LM_ECI1)                                                                                                                # el de la glorieta: todos los lados en muro cortina oscuro; el de Maisonnave: sillería beige con bandas y rejilla gris
            wall_slab(poly, ytop, glass if dark_ else hexrgb(0xcfcdc8), lm_parts)
            louvre = hexrgb(0xd9d7d1)
            for e in edges_:
                L = e[0]
                if L < 6.0: continue
                dx, dz, nx, nz = e[4], e[5], e[6], e[7]; ang = -math.atan2(dz, dx); gg = float(hf(e[3][0], e[3][1]))
                if dark_:
                    lm_parts.append(box_at(e[3][0] + nx * 0.5, e[3][1] + nz * 0.5, gg - 0.3, gg + 4.8, L + 0.2, 0.26, ang, brown))
                    y = gg + 4.8
                    while y < ytop - 1.2:
                        lm_parts.append(box_at(e[3][0] + nx * 0.45, e[3][1] + nz * 0.45, y, y + 0.35, L, 0.16, ang, mull)); y += 3.6                # forjados vistos
                    n_ = max(1, int(L // 3.4)); pit = L / n_
                    for k in range(n_ + 1):
                        t = -L / 2 + k * pit
                        lm_parts.append(box_at(e[3][0] + dx * t + nx * 0.45, e[3][1] + dz * t + nz * 0.45, gg + 4.8, ytop - 1.1, 0.14, 0.16, ang, mull))  # montantes
                else:
                    # Maisonnave (foto del usuario): placas de granito gris claro, grandes paños de muro cortina azul que reflejan la calle, banda oscura de la
                    # marquesina sobre los escaparates
                    gr2 = hexrgb(0xbebbb5); cw = hexrgb(0x6d8aa6); cwm = hexrgb(0x2d3540); band_ = hexrgb(0x2f2a27); shop_ = hexrgb(0x3a3f44)
                    def fb(t0, t1, off, y0, y1, d_, col):
                        tc = (t0 + t1) / 2; lm_parts.append(box_at(e[3][0] + dx * tc + nx * off, e[3][1] + dz * tc + nz * off, y0, y1, t1 - t0, d_, ang, col))
                    fb(-L / 2, L / 2, 0.3, gg - 0.3, gg + 3.6, 0.3, shop_)                                                                         # escaparates
                    fb(-L / 2 - 0.2, L / 2 + 0.2, 0.9, gg + 3.6, gg + 5.0, 1.4, band_)                                                             # marquesina oscura
                    y = gg + 7.4
                    while y < ytop - 1.5:
                        fb(-L / 2, L / 2, 0.36, y, y + 0.06, 0.12, gr2); y += 2.4                                                                    # juntas de las placas
                    if L >= 20.0:
                        for c0_, w_ in ((-L * 0.12, L * 0.42), (L * 0.36, L * 0.14)):                                                                 # paños de muro cortina
                            t0, t1 = c0_ - w_ / 2, c0_ + w_ / 2
                            fb(t0, t1, 0.4, gg + 5.6, ytop - 1.4, 0.2, cw)
                            y = gg + 5.6
                            while y <= ytop - 1.4:
                                fb(t0, t1, 0.52, y, y + 0.14, 0.06, cwm); y += 2.1
                            n_ = max(2, int(w_ // 1.9))
                            for k in range(n_ + 1):
                                tm = t0 + w_ * k / n_; fb(tm - 0.06, tm + 0.06, 0.52, gg + 5.6, ytop - 1.4, 0.06, cwm)
                lm_parts.append(box_at(e[3][0] + nx * 0.3, e[3][1] + nz * 0.3, ytop - 1.1, ytop, L + 0.4, 0.7, ang, groove))
            fe = front_edge_of(poly, road_lines, min_len=20.0, near=120.0)
            if fe:
                a_, b_, mid, dx, dz, nx, nz = fe; ang = -math.atan2(dz, dx); gg = float(hf(mid[0], mid[1]))
                if dark_: lm_parts.append(box_at(mid[0] + nx * 0.35, mid[1] + nz * 0.35, gg + 5.0, gg + 6.3, 14.0, 0.2, ang, sign))
                else: LM_SIGNS.append(("El Corte Inglés", "brand|eci", mid[0] + nx * 1.65, mid[1] + nz * 1.65, nx, nz, 12.0, gg + 5.05, "fascia", 12.0 * 60 / 320))   # rótulo blanco con el nombre en verde, sobre la marquesina
            if eid == LM_ECI1:
                mr = poly.minimum_rotated_rectangle; rc = list(mr.exterior.coords)[:4]
                cor = min(rc, key=lambda q: math.hypot(q[0] - EST_C[0], q[1] - EST_C[1]))
                c0 = poly.centroid; vx, vz = c0.x - cor[0], c0.y - cor[1]; vl = math.hypot(vx, vz) or 1.0
                tx_, tz_ = cor[0] + vx / vl * 9.6, cor[1] + vz / vl * 9.6
                e1 = (rc[1][0] - rc[0][0], rc[1][1] - rc[0][1]); l1 = math.hypot(*e1) or 1.0; ux, uz = e1[0] / l1, e1[1] / l1; wx, wz = -uz, ux
                g0 = float(hf(tx_, tz_)); top = ytop + 9.0; HW = 8.4
                ang_u = -math.atan2(uz, ux); ang_w = -math.atan2(wz, wx)
                lm_parts.append(box_at(tx_, tz_, g0 + 4.0, top, 2 * HW, 2 * HW, ang_u, glass))                                                 # torre de muro cortina negro
                lm_parts.append(box_at(tx_, tz_, top, top + 0.6, 2 * HW + 0.8, 2 * HW + 0.8, ang_u, mull))
                for s_ in (-1, 1):
                    for (ax_, az_, bx_, bz_, an_) in ((ux, uz, wx, wz, ang_w), (wx, wz, ux, uz, ang_u)):                                         # cuatro caras: (normal, a lo largo, ángulo de la caja)
                        fx_, fz_ = tx_ + ax_ * s_ * (HW + 0.07), tz_ + az_ * s_ * (HW + 0.07)
                        y = g0 + 4.0
                        while y < top:
                            lm_parts.append(box_at(fx_, fz_, y, y + 0.3, 2 * HW + 0.2, 0.16, an_, mull)); y += 3.6                                # forjados
                        for k in range(-2, 3):
                            lm_parts.append(box_at(fx_ + bx_ * k * 3.2, fz_ + bz_ * k * 3.2, g0 + 4.0, top, 0.14, 0.16, an_, mull))                # montantes
    elif eid == LM_VISTAMAR:
        # Torre Vistamar (Juan Guardiola, años 60; descripción y fotos de Alicante Vivo): torre de planta ovalada a lo Pirelli, 26 plantas sobre un zócalo bajo;
        # extremos curvos de ladrillo ocre con una franja vertical marrón y ojos de buey, frentes largos con bandas horizontales de terrazas grises.
        ochre = hexrgb(0xc99d5e); brown = hexrgb(0x7e4630); grey = hexrgb(0xd9dcdc); glass = hexrgb(0x4a5560); dark = hexrgb(0x2c2f33); cream = hexrgb(0xe8dfcf)
        mr = poly.minimum_rotated_rectangle; rc = list(mr.exterior.coords)[:4]
        e1 = (rc[1][0] - rc[0][0], rc[1][1] - rc[0][1]); e2 = (rc[2][0] - rc[1][0], rc[2][1] - rc[1][1])
        la = e1 if math.hypot(*e1) >= math.hypot(*e2) else e2; ll = math.hypot(*la); ux, uz = la[0] / ll, la[1] / ll; nx, nz = -uz, ux
        cx_, cz_ = mr.centroid.x, mr.centroid.y; g = float(hf(cx_, cz_)); ang = -math.atan2(uz, ux)
        HL, R = 8.9, 6.6; top = g + 84.0
        lm_parts.append(box_at(cx_, cz_, g - 0.3, g + 7.0, 2 * (HL + R) + 6.0, 2 * R + 6.0, ang, cream))                       # zócalo horizontal
        lm_parts.append(box_at(cx_ + nx * (R + 3.05), cz_ + nz * (R + 3.05), g + 2.0, g + 5.5, 2 * (HL + R) + 4.0, 0.1, ang, glass))
        lm_parts.append(box_at(cx_ - nx * (R + 3.05), cz_ - nz * (R + 3.05), g + 2.0, g + 5.5, 2 * (HL + R) + 4.0, 0.1, ang, glass))
        lm_parts.append(box_at(cx_, cz_, g + 7.0, g + 10.0, 2 * HL, 2 * R - 2.0, ang, dark))                                     # planta diáfana de unión
        stad = LineString([(cx_ - ux * HL, cz_ - uz * HL), (cx_ + ux * HL, cz_ + uz * HL)]).buffer(R, quad_segs=8)
        m = trimesh.creation.extrude_polygon(stad, top - (g + 10.0)); m.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, [1, 0, 0]))
        m.apply_translation([0, g + 10.0, 0]); V_ = np.asarray(m.vertices); V_[:, 2] = -V_[:, 2]
        lm_parts.append((V_, np.asarray(m.faces)[:, ::-1], np.tile(ochre, (len(V_), 1))))                                        # fuste ovalado de ladrillo ocre
        for sg in (1, -1):                                                                                                       # frentes largos: terrazas grises corridas
            fx_, fz_ = cx_ + nx * sg * (R + 0.05), cz_ + nz * sg * (R + 0.05)
            lm_parts.append(box_at(fx_, fz_, g + 10.5, top - 1.5, 2 * HL + 1.0, 0.1, ang, glass))
            y = g + 11.2
            while y < top - 1.5:
                lm_parts.append(box_at(fx_ + nx * sg * 0.35, fz_ + nz * sg * 0.35, y, y + 1.0, 2 * HL + 1.6, 0.7, ang, grey)); y += 2.85
            ex, ez = cx_ + ux * sg * (HL + R), cz_ + uz * sg * (HL + R)                                                          # extremo curvo: franja marrón y ojos de buey
            lm_parts.append(box_at(ex, ez, g + 10.0, top, 0.2, 1.3, ang, brown))
            y = g + 12.0
            while y < top - 2.0:
                for off in (-1.4, 1.4):
                    lm_parts.append(box_at(ex - ux * sg * 0.25 + nx * off, ez - uz * sg * 0.25 + nz * off, y, y + 0.55, 0.3, 0.55, ang, dark))
                y += 2.85
        lm_parts.append(box_at(cx_, cz_, top, top + 0.6, 2 * HL + 0.4, 2 * R - 1.0, ang, grey))
        lm_parts.append(box_at(cx_ + ux * 3.0, cz_ + uz * 3.0, top + 0.6, top + 3.0, 5.0, 4.0, ang, grey))                       # casetón
    elif eid == LM_SOL:
        # Hotel Gran Sol (antes Edificio Alonso, 1971; fotos del usuario y descripción de Alicante Vivo): torre de hormigón gris con terrazas corridas en los dos
        # frentes largos (Rambla y San Fernando) y, en las medianeras de los extremos, los grandes murales de 1968 con un sol de colores; nombre en lo alto.
        conc = hexrgb(0xb9bec3); slab = hexrgb(0xeef0ef); glass = hexrgb(0x3b4a57)
        wall_slab(poly, ytop, conc, lm_parts)
        for e in edge_list(poly):
            L = e[0]
            if L < 8.0: continue
            dx, dz, nx, nz = e[4], e[5], e[6], e[7]; ang = -math.atan2(dz, dx); gg = float(hf(e[3][0], e[3][1])); mx_, mz_ = e[3]
            def fb(t, off, y0, y1, w, d, col): lm_parts.append(box_at(mx_ + dx * t + nx * off, mz_ + dz * t + nz * off, y0, y1, w, d, ang, col))
            if abs(nz) > abs(nx):                                                                                 # medianera con mural
                H = ytop - gg; cy = gg + H * 0.78; W = L - 1.0
                fb(0, 0.42, gg + 8.0, gg + H * 0.5, W, 0.1, hexrgb(0x7487c4))                                       # fondo azul lila de la mitad baja
                fb(0, 0.42, gg + H * 0.5, ytop - 4.0, W, 0.1, hexrgb(0xa9b6e2))                                     # azul claro arriba
                for k, (c, r) in enumerate(((0xd6402e, W * 0.46), (0xf08a24, W * 0.38), (0xf7c531, W * 0.28), (0xfff1a6, W * 0.14))):
                    m = trimesh.creation.cylinder(radius=r, height=0.1, sections=24); m.apply_transform(trimesh.transformations.rotation_matrix(math.atan2(nx, nz), [0, 1, 0]))
                    m.apply_translation([mx_ + nx * (0.5 + k * 0.03), cy, mz_ + nz * (0.5 + k * 0.03)]); V_ = np.asarray(m.vertices)
                    lm_parts.append((V_, np.asarray(m.faces), np.tile(hexrgb(c), (len(V_), 1))))                 # sol de anillos de colores
                for j in range(12):                                                                                # rayos
                    a2 = j * math.pi / 6; rr = W * 0.62
                    m = trimesh.creation.box(extents=[0.9, W * 0.3, 0.08]); m.apply_translation([0, rr, 0]); m.apply_transform(trimesh.transformations.rotation_matrix(a2, [0, 0, 1]))
                    m.apply_transform(trimesh.transformations.rotation_matrix(math.atan2(nx, nz), [0, 1, 0])); m.apply_translation([mx_ + nx * 0.47, cy, mz_ + nz * 0.47])
                    V_ = np.asarray(m.vertices); lm_parts.append((V_, np.asarray(m.faces), np.tile(hexrgb((0xf08a24, 0xd6402e, 0x3f9a5a)[j % 3]), (len(V_), 1))))
                for k, c in enumerate((0x3f9a5a, 0xd6402e, 0xf7c531, 0x6a3f8a)):                                  # franjas de colores en la parte baja
                    fb(-W / 2 + W * (k + 0.5) / 4, 0.48, gg + 10.0 + k * 3.0, gg + H * 0.42 - k * 2.0, W / 4 - 0.6, 0.08, hexrgb(c))
                if nz > 0: LM_SIGNS.append(("GRAN SOL", "brand|gransol", mx_ + nx * 0.6, mz_ + nz * 0.6, nx, nz, W, ytop - 3.6, "fascia", W * 60 / 320))
            else:                                                                                                  # frentes con terrazas corridas
                fb(0, 0.3, gg + 4.0, ytop - 1.0, L - 0.6, 0.12, glass)
                y = gg + 6.0
                while y < ytop - 1.5:
                    fb(0, 0.9, y - 0.25, y, L + 0.2, 1.6, slab); fb(0, 1.62, y, y + 0.95, L + 0.2, 0.1, slab); y += 2.9            # terraza con antepecho
    elif eid == LM_BRUJAS:
        # Casa de las Brujas (foto del usuario): muros crema rosado con pilastras verde claro, balcones de hierro negro, ventanas de madera oscura,
        # alero de madera marrón y, en la esquina, torre con miradores de arcos y chapitel muy apuntado de escamas claras
        cream = hexrgb(0xecd9c9); green = hexrgb(0xbcc99c); wood = hexrgb(0x4a3326); iron = hexrgb(0x1e1e20); eave = hexrgb(0x6a4630); plinth = hexrgb(0xd9ccb4); scale = hexrgb(0xd4d8dc)
        wall_slab(poly, ytop, cream, lm_parts)
        for e in edge_list(poly):
            L = e[0]
            if L < 4.0: continue
            dx, dz, nx, nz = e[4], e[5], e[6], e[7]; ang = -math.atan2(dz, dx); mx_, mz_ = e[3]; gg = float(hf(mx_, mz_))
            lm_parts.append(box_at(mx_ + nx * 0.4, mz_ + nz * 0.4, gg - 0.3, gg + 0.9, L, 0.25, ang, plinth))                                   # zócalo de piedra
            lm_parts.append(box_at(mx_ + nx * 0.75, mz_ + nz * 0.75, ytop - 0.1, ytop + 0.45, L + 1.6, 1.4, ang, eave))                          # alero de madera
            lm_parts.append(box_at(mx_ + nx * 0.42, mz_ + nz * 0.42, ytop - 1.0, ytop - 0.1, L, 0.2, ang, green))                                # friso bajo el alero
            if L < 6.0: continue
            n_p = max(2, int(L / 3.8) + 1)
            for k in range(n_p):                                                                                                                  # pilastras verdes
                t = -L / 2 + 0.4 + k * (L - 0.8) / (n_p - 1)
                lm_parts.append(box_at(mx_ + dx * t + nx * 0.42, mz_ + dz * t + nz * 0.42, gg + 0.9, ytop - 1.0, 0.55, 0.22, ang, green))
            window_rows(lm_parts, e, ytop, [(1.6, 2.5, 1.0, True), (5.6, 2.6, 1.0, True), (9.9, 2.6, 1.0, False)], 3.8, wood, frame=hexrgb(0xf3e7d8), balcony=iron, off=0.45, margin=1.9)
        # torre de la esquina
        pts_ = list(poly.exterior.coords)[:-1]
        near_ = sorted(pts_, key=lambda q: math.hypot(q[0] - BRUJAS_CORNER[0], q[1] - BRUJAS_CORNER[1]))[:2]
        qx, qz = (near_[0][0] + near_[1][0]) / 2, (near_[0][1] + near_[1][1]) / 2
        cc_ = poly.centroid; ix, iz = cc_.x - qx, cc_.y - qz; il = math.hypot(ix, iz) or 1; ix, iz = ix / il, iz / il
        tx_, tz_ = qx + ix * 2.6, qz + iz * 2.6; tang = -math.atan2(iz, ix); g_ = float(hf(tx_, tz_)); TT = ytop + 4.2
        lm_parts.append(box_at(tx_, tz_, g_ - 0.3, TT, 5.4, 5.4, tang, cream))
        for sx_ in (-1, 1):
            for sz_ in (-1, 1):
                cx2, cz2 = tx_ + (ix * sx_ - iz * sz_) * 2.7, tz_ + (iz * sx_ + ix * sz_) * 2.7
                lm_parts.append(box_at(cx2, cz2, g_ + 0.9, TT, 0.6, 0.6, tang, green))                                                           # esquinas verdes
        for k_ in range(4):                                                                                                                       # miradores con arcos en las cuatro caras
            a_ = k_ * math.pi / 2; fx, fz = ix * math.cos(a_) - iz * math.sin(a_), iz * math.cos(a_) + ix * math.sin(a_)
            if fx * ix + fz * iz > 0.7: continue                                                                                                  # la cara que da al interior del edificio no se ve
            fang = -math.atan2(fz, fx) + math.pi / 2
            for (y0_, y1_) in ((g_ + 4.8, g_ + 7.4), (g_ + 9.0, g_ + 11.6), (ytop + 0.8, TT - 0.6)):
                for o_ in (-1.15, 0, 1.15):
                    px_, pz_ = tx_ + fx * 2.75 + (-fz) * o_, tz_ + fz * 2.75 + fx * o_
                    lm_parts.append(box_at(px_, pz_, y0_, y1_, 0.8, 0.15, fang, wood))
                    lm_parts.append(cyl_at(px_ + fx * 0.02, pz_ + fz * 0.02, y1_ - 0.05, y1_ + 0.3, 0.42, hexrgb(0xf3e7d8), 10))                  # arco
                lm_parts.append(box_at(tx_ + fx * 3.0, tz_ + fz * 3.0, y0_ - 0.3, y0_ - 0.1, 3.6, 0.7, fang, plinth))                           # repisa del mirador
            lm_parts.append(box_at(tx_ + fx * 2.95, tz_ + fz * 2.95, g_ + 0.9, g_ + 3.6, 1.4, 0.15, fang, wood))                                # puerta / ventanal bajo
        lm_parts.append(box_at(tx_, tz_, TT, TT + 0.6, 6.2, 6.2, tang, eave))                                                                       # cornisa de la torre
        lm_parts.append(pyramid_at(tx_, tz_, TT + 0.6, 2.9, 9.5, scale, tang))                                                                      # chapitel de escamas
        lm_parts.append(cyl_at(tx_, tz_, TT + 9.5, TT + 11.5, 0.06, hexrgb(0x555555), 6))                                                         # pararrayos
    elif eid == LM_MELIA:
        # Hotel Meliá Alicante (fotos del usuario): bloque largo crema de 8 plantas con cintas de ventanas turquesa y balcones corridos, torre escalonada en el extremo del Postiguet
        # y rótulo en la cubierta.
        cream = hexrgb(0xe9e1cf); teal = hexrgb(0x5a4a42); slab = hexrgb(0xf3eee2); graye = hexrgb(0x8c8f94)
        wall_slab(poly, ytop, cream, lm_parts)
        for e in edge_list(poly):
            L = e[0]
            if L < 10.0: continue
            dx, dz, nx, nz = e[4], e[5], e[6], e[7]; ang = -math.atan2(dz, dx); gg = float(hf(e[3][0], e[3][1]))
            y = gg + 4.6
            while y < ytop - 1.5:
                lm_parts.append(box_at(e[3][0] + nx * 0.45, e[3][1] + nz * 0.45, y, y + 1.55, L - 2.0, 0.16, ang, teal))                                  # cinta de ventanas turquesa
                lm_parts.append(box_at(e[3][0] + nx * 0.9, e[3][1] + nz * 0.9, y - 0.12, y + 0.06, L - 1.0, 1.0, ang, slab))                             # forjado/balcón corrido
                y += 3.2
            lm_parts.append(box_at(e[3][0] + nx * 0.5, e[3][1] + nz * 0.5, ytop - 0.5, ytop + 0.35, L + 0.6, 1.1, ang, slab))                             # cornisa
        mr = poly.minimum_rotated_rectangle; rc = list(mr.exterior.coords)[:4]
        e1 = (rc[1][0] - rc[0][0], rc[1][1] - rc[0][1]); e2 = (rc[2][0] - rc[1][0], rc[2][1] - rc[1][1])
        la, sa = (e1, e2) if math.hypot(*e1) >= math.hypot(*e2) else (e2, e1)                                                                          # eje largo y corto
        ll, sl_ = math.hypot(*la) or 1.0, math.hypot(*sa) or 1.0; ux, uz = la[0] / ll, la[1] / ll; cx_, cz_ = mr.centroid.x, mr.centroid.y
        ends = [(cx_ + ux * ll * 0.5 * s, cz_ + uz * ll * 0.5 * s) for s in (1, -1)]
        k_ = min(range(2), key=lambda m: math.hypot(ends[m][0] - 721.0, ends[m][1] + 537.0)); sg_ = 1 if k_ == 0 else -1                                  # extremo más cercano al Postiguet
        tx_, tz_ = ends[k_][0] - sg_ * ux * 6.5, ends[k_][1] - sg_ * uz * 6.5
        ang_u = -math.atan2(uz, ux); g0 = float(hf(tx_, tz_))
        lm_parts.append(box_at(tx_, tz_, ytop, ytop + 9.0, 11.0, min(sl_ * 0.8, 15.0), ang_u, cream))                                                   # torre: primer cuerpo
        lm_parts.append(box_at(tx_, tz_, ytop + 9.0, ytop + 12.4, 8.0, min(sl_ * 0.55, 10.0), ang_u, slab))                                           # segundo cuerpo retranqueado
        lm_parts.append(box_at(tx_, tz_, ytop + 12.4, ytop + 14.0, 5.0, 5.0, ang_u, graye))                                                             # remate técnico
        tile_r = hexrgb(0xb35a40); panel = hexrgb(0x2f3a4c)
        lm_parts.append(box_at(tx_, tz_, ytop + 9.0, ytop + 9.15, 11.1, min(sl_ * 0.8, 15.0) + 0.1, ang_u, tile_r))                                  # azotea de teja del primer cuerpo
        inner = poly.buffer(-2.5)
        if not inner.is_empty:                                                                                                                          # filas de placas solares sobre la teja (ortofoto)
            bx0, bz0, bx1, bz1 = inner.bounds; vx, vz = -uz, ux
            for ib, b_ in enumerate(np.arange(-sl_ / 2, sl_ / 2, 2.4)):                                                                              # en filas corridas a lo largo del edificio
                if ib % 3 != 1: continue
                for a_ in np.arange(-ll / 2, ll / 2, 2.1):
                    qx, qz = cx_ + ux * a_ + vx * b_, cz_ + uz * a_ + vz * b_
                    if not inner.contains(Point(qx, qz)): continue
                    if math.hypot(qx - tx_, qz - tz_) < 9.0: continue
                    lm_parts.append(box_at(qx, qz, ytop + 0.05, ytop + 0.35, 2.0, 2.0, ang_u, panel))
        for k in range(3):
            lm_parts.append(box_at(tx_, tz_, ytop + 1.5 + k * 3.0, ytop + 2.6 + k * 3.0, 11.2, min(sl_ * 0.8, 15.0) + 0.2, ang_u, teal))               # cintas de la torre
        lm_parts.append(box_at(cx_ - ux * ll * 0.12, cz_ - uz * ll * 0.12, ytop + 0.35, ytop + 2.2, 26.0, 0.5, ang_u, hexrgb(0xf7f7f4)))              # soporte del rótulo
        for sg in (1, -1):                                                                                                                              # nombre del hotel en las dos caras
            LM_SIGNS.append(("MELIÁ ALICANTE", "brand|melia", cx_ - ux * ll * 0.12 - uz * sg * 0.3, cz_ - uz * ll * 0.12 + ux * sg * 0.3, -uz * sg, ux * sg, 14.0, ytop + 0.5, "fascia", 14.0 * 60 / 320))
    elif eid == LM_MALL:
        # Centro Comercial Gran Vía (referencia: foto del usuario): zócalo beige con seto, franja de mural geométrico (verdes, naranjas, violetas, turquesa), banda gris oscuro y
        # coronación de paneles naranja-rojizos; rótulo GRAN VÍA y marquesina blanca de entrada con óvalos.
        beige = hexrgb(0xd3c4a6); grey = hexrgb(0x4a4d52); white = hexrgb(0xf4f4f2); hedge = hexrgb(0x2b4a2b)
        MURAL = [0x4f7f4f, 0x2e5b3e, 0xe0762a, 0x6b3a7b, 0x3a8a86, 0xa0a24a, 0xd9552f, 0x7fae6a]
        TOPS = [0xc94a2a, 0xe0762a, 0xd9552f, 0xe9a04a, 0xb83a28, 0xdd6a3a]
        wall_slab(poly, ytop, beige, lm_parts)
        for e in edge_list(poly):
            L = e[0]
            if L < 8.0: continue
            dx, dz, nx, nz = e[4], e[5], e[6], e[7]; ang = -math.atan2(dz, dx); gg = float(hf(e[3][0], e[3][1]))
            lm_parts.append(box_at(e[3][0] + nx * 1.6, e[3][1] + nz * 1.6, gg, gg + 1.2, L, 1.1, ang, hedge))                                      # seto a pie de fachada
            lm_parts.append(box_at(e[3][0] + nx * 0.6, e[3][1] + nz * 0.6, ytop - 6.6, ytop - 5.9, L + 0.3, 0.45, ang, hexrgb(0xb8aa8c)))           # imposta
            lm_parts.append(box_at(e[3][0] + nx * 0.5, e[3][1] + nz * 0.5, ytop - 5.9, ytop - 3.4, L, 0.25, ang, grey))                            # banda gris oscuro
            n_ = int(L // 1.8)
            for k in range(n_):                                                                                                                      # mural: tiras angulosas de colores y alturas variables
                t = -L / 2 + (k + 0.5) * (L / n_)
                hh = int(hashlib.md5(f"mu{round(e[3][0])}_{round(e[3][1])}_{k}".encode()).hexdigest()[:8], 16)
                y0 = gg + 2.2 + (hh % 7) * 0.12; y1 = ytop - 6.9 + ((hh >> 6) % 7) * 0.12
                y0 = min(y0, y1 - 6.0)                                                                                                            # en ladera el mural nunca queda enterrado del todo
                if y1 - y0 > 1.0:
                    lm_parts.append(box_at(e[3][0] + dx * t + nx * 0.47, e[3][1] + dz * t + nz * 0.47, y0, y1, L / n_ + 0.05, 0.2, ang, hexrgb(MURAL[(hh >> 12) % len(MURAL)])))
            for row in range(2):                                                                                                                      # coronación de paneles cuadrados naranja-rojizos
                for k in range(int(L // 2.0)):
                    t = -L / 2 + (k + 0.5) * 2.0; hh = int(hashlib.md5(f"tp{round(e[3][0])}_{round(e[3][1])}_{k}_{row}".encode()).hexdigest()[:8], 16)
                    lm_parts.append(box_at(e[3][0] + dx * t + nx * 0.48, e[3][1] + dz * t + nz * 0.48, ytop - 3.4 + row * 1.7, ytop - 1.7 + row * 1.7, 1.96, 0.22, ang, hexrgb(TOPS[hh % len(TOPS)])))
        mr = poly.minimum_rotated_rectangle; rc = list(mr.exterior.coords)[:4]
        e1 = (rc[1][0] - rc[0][0], rc[1][1] - rc[0][1]); ang_r = -math.atan2(e1[1], e1[0]); l1, l2 = math.hypot(*e1), math.hypot(rc[2][0] - rc[1][0], rc[2][1] - rc[1][1])
        c0 = poly.centroid
        for dxk in (-0.28, 0.0, 0.28):
            ux, uz = e1[0] / (l1 or 1.0), e1[1] / (l1 or 1.0)
            lm_parts.append(box_at(c0.x + ux * l1 * dxk, c0.y + uz * l1 * dxk, ytop + 0.5, ytop + 1.0, 8.0, l2 * 0.5, ang_r, hexrgb(0x203a63)))        # claraboyas
        fe = front_edge_of(poly, road_lines, min_len=30.0, near=200.0)
        if fe:
            a_, b_, mid, dx, dz, nx, nz = fe; ang = -math.atan2(dz, dx); gg = float(hf(mid[0], mid[1]))
            def at(t, off): return mid[0] + dx * t + nx * off, mid[1] + dz * t + nz * off
            px, pz = at(-20.0, 0.6); lm_parts.append(box_at(px, pz, ytop + 0.6, ytop + 4.0, 20.0, 0.6, ang, hexrgb(0xe8e4dc)))                    # rótulo GRAN VÍA (bloque claro)
            px, pz = at(-20.0, 0.95); lm_parts.append(box_at(px, pz, ytop + 1.2, ytop + 3.4, 16.0, 0.12, ang, hexrgb(0xb83a28)))
            cg = max([gg] + [float(hf(*at(-24.0 + cs_ * 6.0, 8.5))) for cs_ in (-1, 1)]); cy_ = cg + 8.0                                         # la marquesina sigue el punto más alto del suelo bajo ella
            px, pz = at(-24.0, 5.0); lm_parts.append(box_at(px, pz, cy_, cy_ + 0.5, 14.0, 9.0, ang, white))                                      # marquesina blanca de entrada
            for ov in (-4.0, 0.0, 4.0):
                qx, qz = at(-24.0 + ov, 5.0); lm_parts.append(box_at(qx, qz, cy_ + 0.45, cy_ + 0.6, 2.2, 1.4, ang, hexrgb(0x8a8f94)))            # óvalos (aprox.)
            for cs in (-1, 1):
                qx, qz = at(-24.0 + cs * 6.0, 8.5); lm_parts.append(box_at(qx, qz, float(hf(qx, qz)) - 0.8, cy_, 0.4, 0.4, ang, white))          # columnas apoyadas en el suelo
    elif eid == LM_BIBLIO:
        # Biblioteca Pública del Estado «Azorín» (Av. Jovellanos): torre de hormigón crema con gran fachada de cristal oscuro en retícula de montantes dorados, cornisa de cobre verde
        # y, a pie de calle, zócalo de chapa corten (rojo óxido) con terraza y escalinata (referencia: fotos del usuario).
        cream = hexrgb(0xe8dfc8); glassd = hexrgb(0x252d26); mull = hexrgb(0xb7a96a); green = hexrgb(0x3f6b4f); corten = hexrgb(0x8a4a35)
        wall_slab(poly, ytop, cream, lm_parts)
        for e in edge_list(poly):
            L = e[0]
            if L < 8.0: continue
            dx, dz, nx, nz = e[4], e[5], e[6], e[7]; ang = -math.atan2(dz, dx); gg = float(hf(e[3][0], e[3][1]))
            lm_parts.append(box_at(e[3][0] + nx * 0.2, e[3][1] + nz * 0.2, gg - 0.3, gg + 5.0, L + 0.3, 0.45, ang, corten))                    # zócalo de corten
            lm_parts.append(box_at(e[3][0] + nx * 0.5, e[3][1] + nz * 0.5, ytop - 0.5, ytop + 0.3, L + 0.9, 1.0, ang, green))                  # cornisa de cobre
            if L >= 14.0:
                lm_parts.append(box_at(e[3][0] + nx * 0.12, e[3][1] + nz * 0.12, gg + 5.0, ytop - 1.0, L - 5.0, 0.2, ang, glassd))            # paño de cristal oscuro
                n_ = int((L - 5.0) // 1.6)
                for k in range(n_ + 1):
                    t = -(L - 5.0) / 2 + k * (L - 5.0) / max(n_, 1)
                    lm_parts.append(box_at(e[3][0] + dx * t + nx * 0.2, e[3][1] + dz * t + nz * 0.2, gg + 5.0, ytop - 1.0, 0.12, 0.2, ang, mull))   # montantes dorados
                y = gg + 5.0
                while y < ytop - 1.0:
                    lm_parts.append(box_at(e[3][0] + nx * 0.2, e[3][1] + nz * 0.2, y, y + 0.14, L - 5.0, 0.2, ang, mull)); y += 3.3             # forjados
    elif eid == LM_DIPUT:
        def urn(px, pz, y, s_, col_):                                                                              # jarrón de piedra: peana, cuerpo, tapa y bola
            lm_parts.append(box_at(px, pz, y, y + 0.35 * s_, 0.5 * s_, 0.5 * s_, 0, col_))
            lm_parts.append(cyl_at(px, pz, y + 0.35 * s_, y + 0.5 * s_, 0.14 * s_, col_, 8))
            lm_parts.append(cyl_at(px, pz, y + 0.5 * s_, y + 1.0 * s_, 0.3 * s_, col_, 10))
            lm_parts.append(dome_at(px, pz, y + 1.0 * s_, 0.3 * s_, 0.25 * s_, col_))
            lm_parts.append(dome_at(px, pz, y + 1.3 * s_, 0.12 * s_, 0.14 * s_, col_))
        # Palacio de la Diputación Provincial (1931, ecléctico): sillería crema con zócalo ocre, cuatro plantas de huecos con toldos blancos, pilastras ocres, cornisa con balaustrada,
        # frontón central sobre la entrada, dos torres de esquina coronadas con balaustrada y pináculos, y jardín delantero con muro bajo, verja negra y pilares de piedra.
        # (referencia: fotos del usuario; no se copia ninguna imagen).
        cream = hexrgb(0xf1e1bc); ochre = hexrgb(0xc79d58); ochre2 = hexrgb(0xb98a45); white = hexrgb(0xf6f4ec); dark = hexrgb(0x3a2f2a); slate = hexrgb(0x5a5750)
        wall_slab(poly, ytop, cream, lm_parts)
        floors = 4; fh = (ytop - float(hf(poly.centroid.x, poly.centroid.y))) / floors
        for e in edge_list(poly):
            L = e[0]
            if L < 6.0: continue
            dx, dz, nx, nz = e[4], e[5], e[6], e[7]; ang = -math.atan2(dz, dx); gg = float(hf(e[3][0], e[3][1]))
            lm_parts.append(box_at(e[3][0] + nx * 0.25, e[3][1] + nz * 0.25, gg - 0.3, gg + 4.6, L + 0.3, 0.5, ang, ochre))                       # zócalo ocre
            lm_parts.append(box_at(e[3][0] + nx * 0.5, e[3][1] + nz * 0.5, ytop - 1.5, ytop - 0.5, L + 0.8, 1.0, ang, white))                  # cornisa
            lm_parts.append(box_at(e[3][0] + nx * 0.3, e[3][1] + nz * 0.3, ytop - 0.5, ytop + 0.7, L, 0.3, ang, white))                        # balaustrada
            n_ = int((L - 4.0) // 4.0)
            if n_ < 1: continue
            pit = (L - 4.0) / n_
            for k in range(n_ + 1):                                                                                                         # pilastras ocres entre huecos
                t = 2.0 + k * pit - L / 2
                lm_parts.append(box_at(e[3][0] + dx * t + nx * 0.3, e[3][1] + dz * t + nz * 0.3, gg + 4.6, ytop - 1.5, 0.7, 0.45, ang, ochre2))
            for k in range(n_):
                t = 2.0 + (k + 0.5) * pit - L / 2
                px, pz = e[3][0] + dx * t + nx * 0.22, e[3][1] + dz * t + nz * 0.22
                lm_parts.append(box_at(px, pz, gg + 1.0, gg + 3.6, 1.5, 0.3, ang, dark))                                                   # ventanas de planta baja
                for fl in range(1, floors):
                    y0 = gg + 4.6 + (fl - 1) * fh + 0.9
                    if y0 + 2.2 > ytop - 1.5: break
                    lm_parts.append(box_at(px, pz, y0, y0 + 2.4, 1.5, 0.3, ang, dark))                                                   # hueco
                    lm_parts.append(box_at(px + nx * 0.5, pz + nz * 0.5, y0 + 2.4, y0 + 2.7, 1.9, 0.9, ang, white))                        # toldo blanco
        fe = front_edge_of(poly, road_lines, min_len=15.0, near=160.0)
        if fe:
            a_, b_, mid, dx, dz, nx, nz = fe; L_ = math.hypot(b_[0] - a_[0], b_[1] - a_[1]); ang = -math.atan2(dz, dx); gg = float(hf(mid[0], mid[1]))
            def at(t, off): return mid[0] + dx * t + nx * off, mid[1] + dz * t + nz * off
            for sg in (-1, 1):                                                                                                              # torres de esquina
                px, pz = at(sg * (L_ / 2 - 4.2), -3.2)
                lm_parts.append(box_at(px, pz, ytop - 1.0, ytop + 8.0, 7.4, 7.4, ang, cream))
                lm_parts.append(box_at(px + nx * 0.3, pz + nz * 0.3, ytop + 3.6, ytop + 4.2, 8.0, 8.0, ang, ochre))
                lm_parts.append(box_at(px, pz, ytop + 8.0, ytop + 8.9, 8.4, 8.4, ang, white))
                lm_parts.append(box_at(px + nx * 0.3, pz + nz * 0.3, ytop + 8.9, ytop + 9.9, 7.4, 7.4, ang, white))
                for ca, cb in ((-3.4, -3.4), (3.4, -3.4), (3.4, 3.4), (-3.4, 3.4), (0.0, -3.4), (0.0, 3.4), (-3.4, 0.0), (3.4, 0.0)):
                    urn(px + dx * ca + nx * cb, pz + dz * ca + nz * cb, ytop + 9.9, 1.5, cream)                                               # jarrones de la balaustrada
                lm_parts.append(box_at(px, pz, ytop + 9.9, ytop + 12.6, 4.2, 4.2, ang, cream))                                               # cuerpo alto con remate
                lm_parts.append(box_at(px, pz, ytop + 12.6, ytop + 13.1, 4.8, 4.8, ang, white))
                for ca, cb in ((-2.0, -2.0), (2.0, -2.0), (2.0, 2.0), (-2.0, 2.0)): urn(px + dx * ca + nx * cb, pz + dz * ca + nz * cb, ytop + 13.1, 1.2, cream)
                lm_parts.append(pyramid_at(px, pz, ytop + 13.1, 1.2, 1.6, cream, ang))
                px2, pz2 = at(sg * (L_ / 2 - 4.2), -2.9)
                lm_parts.append(box_at(px2 + nx * 3.7, pz2 + nz * 3.7, ytop + 4.8, ytop + 7.4, 1.4, 0.15, ang, dark))                           # hueco en arco de la torre
            px, pz = at(0, -2.0)
            lm_parts.append(box_at(px, pz, ytop - 0.5, ytop + 2.6, 12.0, 1.6, ang, cream))                                                  # frontón central curvo con óculo
            for k_ in range(9):                                                                                                              # arco del frontón (escalones finos)
                t_ = (k_ - 4) / 4.0; hh_ = 2.4 * math.sqrt(max(0.0, 1 - t_ * t_))
                qx_, qz_ = px + dx * t_ * 5.4, pz + dz * t_ * 5.4
                lm_parts.append(box_at(qx_, qz_, ytop + 2.6, ytop + 2.6 + hh_, 1.3, 1.6, ang, cream))
                lm_parts.append(box_at(qx_ + nx * 0.1, qz_ + nz * 0.1, ytop + 2.6 + hh_, ytop + 2.9 + hh_, 1.4, 1.7, ang, ochre))
            qx_, qz_ = at(0, -1.15)
            lm_parts.append(box_at(qx_, qz_, ytop + 2.2, ytop + 4.1, 1.5, 0.2, ang, ochre))                                                # marco del óculo
            lm_parts.append(box_at(qx_ + nx * 0.06, qz_ + nz * 0.06, ytop + 2.5, ytop + 3.8, 0.9, 0.2, ang, dark))                         # óculo
            for sg_ in (-1, 1): urn(*at(sg_ * 6.3, -2.0), ytop + 0.7, 1.4, cream)
            urn(*at(0, -2.0), ytop + 5.3, 1.3, cream)
            px, pz = at(0, 0.6)
            lm_parts.append(box_at(px, pz, gg + 0.2, gg + 5.2, 4.6, 0.4, ang, dark))                                                         # puerta principal
            for si in range(4):                                                                                                              # escalinata
                px, pz = at(0, 1.2 + (3 - si) * 0.7); lm_parts.append(box_at(px, pz, gg - 0.3, gg + 0.22 * (si + 1), 9.0, 0.8, ang, hexrgb(0xcfc7b4)))
            # jardín delantero: muro bajo, pilares y verja, junto a la acera
            road = min((r_ for r_ in road_lines if r_["k"] in ("primary", "secondary", "tertiary", "residential")), key=lambda r_: min(math.hypot(mid[0] - q_[0], mid[1] - q_[1]) for q_ in r_["p"]), default=None)
            if road is not None:
                dr = min(math.hypot(mid[0] - q_[0], mid[1] - q_[1]) for q_ in road["p"])
                off = max(3.0, dr - road["w"] / 2 - 3.2)
                nseg = max(1, int(L_ // 4.0)); seg = L_ / nseg
                for k in range(nseg + 1):
                    t = -L_ / 2 + k * seg; px, pz = at(t, off); gp = float(hf(px, pz))
                    lm_parts.append(box_at(px, pz, gp - 0.2, gp + 2.3, 0.7, 0.7, ang, hexrgb(0xd9ccaa)))                                        # pilar de piedra
                    urn(px, pz, gp + 2.3, 0.9, hexrgb(0xd9ccaa))
                    if k < nseg:
                        px, pz = at(t + seg / 2, off); gp = float(hf(px, pz))
                        lm_parts.append(box_at(px, pz, gp - 0.2, gp + 0.9, seg, 0.45, ang, hexrgb(0xd9ccaa)))                                   # muro bajo
                        for bi in range(4):
                            qx, qz = at(t + seg * (bi + 0.5) / 4, off)
                            lm_parts.append(box_at(qx, qz, gp + 0.9, gp + 2.0, 0.07, 0.07, ang, hexrgb(0x1b1b1b)))                             # barrotes de la verja
                        lm_parts.append(box_at(px, pz, gp + 1.9, gp + 2.0, seg, 0.07, ang, hexrgb(0x1b1b1b)))
        for e in edge_list(poly):                                                                                                                 # verja con pilares también en el resto del perímetro
            if e[0] < 6.0 or (fe and abs(e[3][0] - fe[2][0]) < 0.5 and abs(e[3][1] - fe[2][1]) < 0.5): continue
            dx_, dz_, nx_, nz_ = e[4], e[5], e[6], e[7]; ang_e = -math.atan2(dz_, dx_); nseg = max(1, int(e[0] // 4.0)); seg = e[0] / nseg
            for k in range(nseg + 1):
                t = -e[0] / 2 + k * seg; px, pz = e[3][0] + dx_ * t + nx_ * 4.0, e[3][1] + dz_ * t + nz_ * 4.0
                if any(_seg_dist(px, pz, r_['p'][m_], r_['p'][m_ + 1]) < r_['w'] / 2 + 1.5 for r_ in road_lines if r_['k'] in ('primary', 'secondary', 'tertiary', 'residential', 'unclassified') for m_ in range(len(r_['p']) - 1)): continue
                gp = float(hf(px, pz)); lm_parts.append(box_at(px, pz, gp - 0.2, gp + 1.9, 0.55, 0.55, ang_e, hexrgb(0xd9ccaa)))
                if k < nseg:
                    qx, qz = px + dx_ * seg / 2, pz + dz_ * seg / 2
                    lm_parts.append(box_at(qx, qz, gp - 0.2, gp + 0.9, seg, 0.45, ang_e, hexrgb(0xd9ccaa)))
                    for bi in range(4): lm_parts.append(box_at(px + dx_ * seg * (bi + 0.5) / 4, pz + dz_ * seg * (bi + 0.5) / 4, gp + 0.9, gp + 2.0, 0.07, 0.07, ang_e, hexrgb(0x1b1b1b)))
                    lm_parts.append(box_at(qx, qz, gp + 1.9, gp + 2.0, seg, 0.07, ang_e, hexrgb(0x1b1b1b)))
    elif eid == LM_TOURIST:
        # Oficina de turismo del Puerto: pabellón moderno de hormigón claro con cubierta escalonada en voladizo y fachada acristalada oscura
        grey = hexrgb(0xcfd2d4); dark = hexrgb(0x29343a)
        wall_slab(poly, ytop, grey, lm_parts)
        mr = poly.minimum_rotated_rectangle; rc = list(mr.exterior.coords)[:4]; e1 = (rc[1][0] - rc[0][0], rc[1][1] - rc[0][1]); ang_r = -math.atan2(e1[1], e1[0]); l1, l2 = math.hypot(*e1), math.hypot(rc[2][0] - rc[1][0], rc[2][1] - rc[1][1]); c0 = poly.centroid
        for sc_, y0_, y1_ in ((1.0, ytop, ytop + 0.5), (0.8, ytop + 0.5, ytop + 1.1), (0.55, ytop + 1.1, ytop + 1.7)): lm_parts.append(box_at(c0.x, c0.y, y0_, y1_, (l1 + 3.0) * sc_, (l2 + 3.0) * sc_, ang_r, grey))
        for e in edge_list(poly):
            if e[0] < 5.0: continue
            gg = float(hf(e[3][0], e[3][1])); lm_parts.append(box_at(e[3][0] + e[6] * 0.12, e[3][1] + e[7] * 0.12, gg + 0.5, ytop - 0.6, e[0] - 1.0, 0.2, -math.atan2(e[5], e[4]), dark))
    elif eid == LM_SAMOA:
        # Samoa (cafe del puerto): caja blanca con franja azul y rótulo oscuro
        wall_slab(poly, ytop, hexrgb(0xf1f1ec), lm_parts)
        for e in edge_list(poly):
            if e[0] < 5.0: continue
            ang_e = -math.atan2(e[5], e[4]); lm_parts.append(box_at(e[3][0] + e[6] * 0.15, e[3][1] + e[7] * 0.15, ytop - 1.0, ytop, e[0], 0.3, ang_e, hexrgb(0x2c5aa0)))
            lm_parts.append(box_at(e[3][0] + e[6] * 0.1, e[3][1] + e[7] * 0.1, ytop - 2.8, ytop - 1.6, min(e[0] * 0.5, 6.0), 0.2, ang_e, hexrgb(0xa8322f)))
    elif eid == LM_OLD:
        # Edificio antiguo amarillo (frente al kiosco Peret): paramentos ocres con zócalo marrón, huecos en arco con marcos claros y cornisa rojiza
        ochre = hexrgb(0xe3c27a); lite = hexrgb(0xf1e4c3); dark = hexrgb(0x4b3b30); brown = hexrgb(0x8b5a3c); red = hexrgb(0xa5583c)
        wall_slab(poly, ytop, ochre, lm_parts)
        for e in edge_list(poly):
            if e[0] < 6.0: continue
            gg = float(hf(e[3][0], e[3][1])); ang_e = -math.atan2(e[5], e[4])
            lm_parts.append(box_at(e[3][0] + e[6] * 0.2, e[3][1] + e[7] * 0.2, gg - 0.3, gg + 1.4, e[0] + 0.3, 0.45, ang_e, brown))
            lm_parts.append(box_at(e[3][0] + e[6] * 0.4, e[3][1] + e[7] * 0.4, ytop - 1.3, ytop - 0.2, e[0] + 0.7, 0.9, ang_e, red))
            window_rows(lm_parts, e, ytop, [(2.2, 3.0, 1.4, False), (6.4, 3.0, 1.4, False)], 3.6, dark, frame=lite, margin=2.5)
    elif eid == LM_MARQ:
        # MARQ (antiguo Hospital Provincial, 1930): sillería crema, dos torres cuadradas con loggia de arcos y balaustrada, pórtico de cuatro columnas con escalinata,
        # balcón sobre el pórtico y panel de azulejo (referencia: fotos libres de Wikimedia Commons, dominio público).
        cream = hexrgb(0xe4c898); lite = hexrgb(0xf3e6c8); dark = hexrgb(0x3c4046); stone = hexrgb(0xcdb98f); roofc = hexrgb(0x3f3a36); tile = hexrgb(0x5b7fb5)
        wall_slab(poly, ytop, cream, lm_parts)
        edges = edge_list(poly)
        for e in edges:
            if e[0] < 6.0: continue
            ang = -math.atan2(e[5], e[4])
            lm_parts.append(box_at(e[3][0] + e[6] * 0.4, e[3][1] + e[7] * 0.4, ytop - 1.2, ytop - 0.3, e[0] + 0.4, 0.8, ang, lite))                    # cornisa
            lm_parts.append(box_at(e[3][0] + e[6] * 0.3, e[3][1] + e[7] * 0.3, ytop - 0.3, ytop + 0.7, e[0], 0.25, ang, lite))                          # balaustrada
            window_rows(lm_parts, e, ytop, [(2.4, 3.4, 1.4, False), (7.4, 3.0, 1.3, False)], 4.2, dark, frame=lite, margin=3.0)
        # fachada principal hacia la plaza del Doctor Gómez Ulla: en OSM es el cuerpo que sobresale ~6 m entre dos torres de ~5 m que salen ~8 m
        dx, dz = 0.686, 0.728; nx, nz = -0.728, 0.686; mid = (488.53, -1175.36); ang = -math.atan2(dz, dx); gg = float(hf(mid[0] + nx * 6, mid[1] + nz * 6))
        def at(t, off): return mid[0] + dx * t + nx * off, mid[1] + dz * t + nz * off
        for sg in (-1, 1):                                                                                                   # torres con loggia de tres arcos y pináculos
            tx_, tz_ = at(sg * 8.35, 3.9)
            lm_parts.append(box_at(tx_, tz_, gg - 0.3, ytop + 7.0, 5.4, 8.4, ang, cream))
            lm_parts.append(box_at(tx_, tz_, ytop + 7.0, ytop + 7.6, 6.0, 9.0, ang, lite))
            lm_parts.append(box_at(tx_, tz_, ytop + 7.6, ytop + 10.6, 5.0, 8.0, ang, cream))
            for q in (-1.5, 0.0, 1.5):
                px, pz = at(sg * 8.35 + q, 7.95)
                lm_parts.append(box_at(px, pz, ytop + 8.0, ytop + 10.0, 0.95, 0.25, ang, dark))
                lm_parts.append(cyl_at(px + nx * 0.05, pz + nz * 0.05, ytop + 9.9, ytop + 10.2, 0.47, lite, 10))
            for y0_ in (gg + 4.5, gg + 8.3, gg + 12.0):                                                                     # ventanas de la torre hacia la plaza
                px, pz = at(sg * 8.35, 8.13); lm_parts.append(box_at(px, pz, y0_, y0_ + 2.2, 1.3, 0.2, ang, dark))
                lm_parts.append(box_at(px, pz, y0_ + 2.2, y0_ + 2.5, 1.9, 0.35, ang, lite))
            lm_parts.append(box_at(tx_, tz_, ytop + 10.6, ytop + 11.5, 5.6, 8.6, ang, lite))
            for cx_, cz_ in ((-2.5, -4.0), (2.5, -4.0), (2.5, 4.0), (-2.5, 4.0)):
                lm_parts.append(pyramid_at(tx_ + dx * cx_ + nx * cz_, tz_ + dz * cx_ + nz * cz_, ytop + 11.5, 0.35, 1.3, lite, ang))
        px, pz = at(0, 7.6); lm_parts.append(box_at(px, pz, gg + 6.0, gg + 6.9, 7.8, 3.4, ang, lite))                       # entablamento del pórtico
        for q in (-2.6, 2.6):
            px, pz = at(q, 8.6); lm_parts.append(cyl_at(px, pz, gg - 0.1, gg + 6.0, 0.42, lite, 12))                         # dos columnas
            px, pz = at(q, 6.4); lm_parts.append(box_at(px, pz, gg - 0.1, gg + 6.0, 0.8, 0.5, ang, lite))                   # pilastras
        px, pz = at(0, 6.08); lm_parts.append(box_at(px, pz, gg - 0.3, gg + 4.6, 3.4, 0.2, ang, dark))                      # puerta
        px, pz = at(0, 8.9); lm_parts.append(box_at(px, pz, gg + 6.9, gg + 7.9, 8.0, 0.25, ang, lite))                       # balcón sobre el pórtico
        px, pz = at(0, 6.15); lm_parts.append(box_at(px, pz, gg + 8.2, gg + 10.8, 2.6, 0.15, ang, tile))                    # panel de azulejo
        px, pz = at(0, 6.2); lm_parts.append(box_at(px, pz, gg + 8.0, gg + 8.2, 3.0, 0.3, ang, lite))
        px, pz = at(0, 4.0); lm_parts.append(box_at(px, pz, ytop - 0.3, ytop + 2.6, 5.0, 4.4, ang, cream))                   # remate central
        px, pz = at(0, 4.0); lm_parts.append(box_at(px, pz, ytop + 2.6, ytop + 3.2, 5.6, 5.0, ang, lite))
        for si in range(6):                                                                                                  # escalinata hacia la plaza
            px, pz = at(0, 9.8 + (5 - si) * 0.55); lm_parts.append(box_at(px, pz, gg - 0.4, gg + 0.17 * (si + 1), 10.0, 0.6, ang, stone))
    elif eid == LM_REGATAS:
        # Real Club de Regatas (1889): muro amarillo albero con grandes huecos en arco enmarcados en blanco, sillares en las esquinas y balaustrada de óculos.
        ochre = hexrgb(0xe8c48a); white = hexrgb(0xf4efe4); stone = hexrgb(0xd9c9a4); dark = hexrgb(0x2f3438)
        wall_slab(poly, ytop, ochre, lm_parts)
        for e in edge_list(poly):
            if e[0] < 5.0: continue
            ang = -math.atan2(e[5], e[4]); gm = float(hf(e[3][0], e[3][1]))
            lm_parts.append(box_at(e[3][0] + e[6] * 0.45, e[3][1] + e[7] * 0.45, ytop - 1.0, ytop - 0.2, e[0] + 0.4, 0.8, ang, white))                  # cornisa con dentículos
            lm_parts.append(box_at(e[3][0] + e[6] * 0.3, e[3][1] + e[7] * 0.3, ytop - 0.2, ytop + 0.9, e[0], 0.3, ang, white))                           # balaustrada
            k = max(1, int((e[0] - 2.0) // 5.5))
            for j in range(k):
                t = (1.0 + (j + 0.5) * (e[0] - 2.0) / k) / e[0]
                px, pz = e[1][0] + (e[2][0] - e[1][0]) * t + e[6] * 0.4, e[1][1] + (e[2][1] - e[1][1]) * t + e[7] * 0.4
                lm_parts.append(box_at(px, pz, gm + 0.5, ytop - 1.6, 3.4, 0.45, ang, white))                                                            # marco blanco del hueco
                lm_parts.append(box_at(px + e[6] * 0.2, pz + e[7] * 0.2, gm + 0.9, ytop - 2.0, 2.7, 0.2, ang, dark))                                   # reja
    elif eid == LM_FAZ:
        # Real Monasterio de la Santa Faz (s. XVI-XVIII): sillería dorada, fachada de la iglesia con frontón mixtilíneo y portada de columnas salomónicas,
        # ala del convento con balaustrada y ventanas con reja, cúpula de azulejo azul y tejado de teja (referencia: fotos libres de Wikimedia Commons, dominio público).
        sand = hexrgb(0xdcc690); lite = hexrgb(0xeadcb4); dark = hexrgb(0x3a3430); gold = hexrgb(0xd0aa56); blue = hexrgb(0x3a5f9a); tile = hexrgb(0xb8543a); white = hexrgb(0xf3ead2)
        wall_slab(poly, ytop, sand, lm_parts)
        edges = edge_list(poly); fe = front_edge_of(poly, road_lines, min_len=12.0, near=120.0)
        for e in edges:
            if e[0] < 6.0: continue
            ang = -math.atan2(e[5], e[4])
            lm_parts.append(box_at(e[3][0] + e[6] * 0.4, e[3][1] + e[7] * 0.4, ytop - 1.2, ytop - 0.3, e[0] + 0.4, 0.8, ang, lite))
            lm_parts.append(box_at(e[3][0] + e[6] * 0.3, e[3][1] + e[7] * 0.3, ytop - 0.3, ytop + 0.8, e[0], 0.25, ang, lite))                       # balaustrada
            window_rows(lm_parts, e, ytop, [(3.4, 2.0, 1.1, False)], 5.0, dark, frame=lite, margin=3.0)
        cc_ = poly.centroid
        lm_parts.append(cyl_at(cc_.x, cc_.y, ytop - 0.5, ytop + 3.5, 4.2, sand, 8))                                                                    # tambor de la cúpula
        lm_parts.append(ribbed_dome_at(cc_.x, cc_.y, ytop + 3.5, 4.1, 3.6, blue, white, 8, rings=8, segs=64))
        lm_parts.append(cyl_at(cc_.x, cc_.y, ytop + 7.0, ytop + 9.0, 0.5, sand, 8)); lm_parts.append(dome_at(cc_.x, cc_.y, ytop + 9.0, 0.5, 0.6, gold))
        lm_parts.append(pyramid_at(cc_.x + 7.0, cc_.y + 3.0, ytop - 0.3, 3.2, 3.0, tile))                                                              # remate de teja junto a la cúpula
        if fe:
            a_, b_, mid, dx, dz, nx, nz = fe; L_ = math.hypot(b_[0] - a_[0], b_[1] - a_[1]); ang = -math.atan2(dz, dx); gg = float(hf(mid[0], mid[1]))
            def at(t, off): return mid[0] + dx * t + nx * off, mid[1] + dz * t + nz * off
            px, pz = at(-L_ * 0.22, 0.9); lm_parts.append(box_at(px, pz, ytop - 0.5, ytop + 5.0, 9.5, 1.6, ang, sand))                                  # cuerpo del frontón
            for k_, wd in enumerate((9.5, 8.0, 6.4, 4.8, 3.2)):
                lm_parts.append(box_at(px, pz, ytop + 5.0 + k_ * 0.55, ytop + 5.55 + k_ * 0.55, wd, 1.5, ang, lite))                                   # remate escalonado imitando la curva
            lm_parts.append(pyramid_at(px, pz, ytop + 7.8, 0.4, 1.3, lite, ang))
            baroque_portal(lm_parts, at(-L_ * 0.22, 0.0), dx, dz, nx, nz, sand, dark, gold, 3.8, 6.0)                                                  # portada principal
            baroque_portal(lm_parts, at(L_ * 0.28, 0.0), dx, dz, nx, nz, sand, dark, gold, 2.2, 3.4)                                                   # portada menor del convento
    elif eid == LM_FAZ_TORRE:
        # Torre de la Santa Faz: campanario cuadrado de sillería con cuerpo de campanas abierto y remate de teja.
        sand = hexrgb(0xdcc690); lite = hexrgb(0xeadcb4); dark = hexrgb(0x3a3430); tile = hexrgb(0xb8543a)
        wall_slab(poly, ytop, sand, lm_parts)
        for e in edge_list(poly):
            if e[0] < 3.0: continue
            ang = -math.atan2(e[5], e[4])
            lm_parts.append(box_at(e[3][0] + e[6] * 0.4, e[3][1] + e[7] * 0.4, ytop - 6.5, ytop - 3.0, 1.0, 0.25, ang, dark))                          # huecos de campanas
            lm_parts.append(box_at(e[3][0] + e[6] * 0.4, e[3][1] + e[7] * 0.4, ytop - 1.0, ytop - 0.2, e[0] + 0.5, 0.7, ang, lite))
        cc_ = poly.centroid
        lm_parts.append(pyramid_at(cc_.x, cc_.y, ytop - 0.2, max(2.6, math.sqrt(poly.area) * 0.6), 4.5, tile))
    elif eid == LM_CARB:
        # Casa Carbonell (1925, modernista-ecléctica): fachada blanca con pilastras, balcones de forja, cúpula central con linterna y torreones con casquete
        # (referencia: fotos libres de Wikimedia Commons, CC0).
        white = hexrgb(0xf3efe4); lite = hexrgb(0xe4ddca); dark = hexrgb(0x4a3a33); iron = hexrgb(0x2b2f33); dome = hexrgb(0x9aa3a8); gold = hexrgb(0xd0aa56)
        wall_slab(poly, ytop, white, lm_parts)
        edges = edge_list(poly); g0 = float(rh.min())
        for e in edges:
            if e[0] < 5.0: continue
            L_ = e[0]; ang = -math.atan2(e[5], e[4])
            lm_parts.append(box_at(e[3][0] + e[6] * 0.5, e[3][1] + e[7] * 0.5, ytop - 1.5, ytop - 0.3, L_ + 0.6, 0.95, ang, lite))                 # cornisa
            lm_parts.append(box_at(e[3][0] + e[6] * 0.3, e[3][1] + e[7] * 0.3, ytop - 0.3, ytop + 0.6, L_, 0.25, ang, white))                       # balaustrada
            rows = [(1.9 + k * 3.45, 2.0, 1.1, k % 2 == 0) for k in range(7)]
            window_rows(lm_parts, e, ytop, rows, 2.9, dark, frame=lite, balcony=iron)
            gm = float(hf(e[3][0], e[3][1]))
            window_rows(lm_parts, e, gm + 3.6, [(0.0, 3.2, 1.7, False)], 3.6, dark, frame=lite)                                                   # arcos de planta baja
        # torreones en las curvas de la huella (rachas de aristas cortas) y cúpula central sobre la arista más larga
        runs, cur = [], []
        pts = list(poly.exterior.coords)[:-1]; n_ = len(pts)
        for i in range(2 * n_):
            a_, b_ = pts[i % n_], pts[(i + 1) % n_]
            if math.hypot(b_[0] - a_[0], b_[1] - a_[1]) <= 1.6: cur += [a_, b_]
            else:
                if len(cur) >= 12: runs.append(cur)
                cur = []
        if len(cur) >= 12: runs.append(cur)
        # (fotos del usuario) dos cúpulas grandes sobre los torreones redondos de las esquinas de la fachada de la Explanada y un torreón fino con
        # linterna abierta y aguja en la esquina del fondo hacia la Plaza Puerta del Mar; no hay cúpula central
        done = []
        for r_ in runs:
            ax = np.array(r_); cx_, cz_ = float(ax[:, 0].mean()), float(ax[:, 1].mean())
            if any(math.hypot(cx_ - d_[0], cz_ - d_[1]) < 4.0 for d_ in done): continue
            done.append((cx_, cz_)); rr = 3.0
            lm_parts.append(cyl_at(cx_, cz_, ytop - 0.5, ytop + 4.4, rr, white, 20))                                                  # tambor
            for k_ in range(8):                                                                                                       # ventanas en arco del tambor
                a_ = k_ * math.pi / 4
                qx_, qz_ = cx_ + math.cos(a_) * (rr - 0.02), cz_ + math.sin(a_) * (rr - 0.02)
                lm_parts.append(box_at(qx_, qz_, ytop + 0.8, ytop + 3.2, 0.8, 0.14, -a_ - math.pi / 2, dark))
                lm_parts.append(cyl_at(cx_ + math.cos(a_ + math.pi / 8) * rr, cz_ + math.sin(a_ + math.pi / 8) * rr, ytop - 0.5, ytop + 4.4, 0.22, lite, 6))   # pilastras
            lm_parts.append(cyl_at(cx_, cz_, ytop + 4.4, ytop + 4.9, rr * 1.15, lite, 20))                                            # cornisa
            lm_parts.append(cyl_at(cx_, cz_, ytop + 4.9, ytop + 5.5, rr * 1.05, white, 20))                                           # peto
            lm_parts.append(dome_at(cx_, cz_, ytop + 5.5, rr * 0.98, rr * 1.15, dome))                                                # cúpula gris
            for k_ in range(4):                                                                                                       # buhardillas (óculos)
                a_ = k_ * math.pi / 2 + math.pi / 4
                lm_parts.append(box_at(cx_ + math.cos(a_) * rr * 0.72, cz_ + math.sin(a_) * rr * 0.72, ytop + 6.3, ytop + 7.3, 0.7, 0.5, -a_ - math.pi / 2, white))
            yl_ = ytop + 5.5 + rr * 1.1
            lm_parts.append(cyl_at(cx_, cz_, yl_ - 0.2, yl_ + 1.2, 0.6, white, 10))                                                  # linternilla
            lm_parts.append(dome_at(cx_, cz_, yl_ + 1.2, 0.65, 0.6, dome))
            lm_parts.append(cyl_at(cx_, cz_, yl_ + 1.7, yl_ + 5.0, 0.07, dark, 6))                                                    # aguja
            lm_parts.append(dome_at(cx_, cz_, yl_ + 2.4, 0.18, 0.22, gold))
        if done:                                                                                                                      # torreón fino en la esquina más alejada de las cúpulas
            tx_, tz_ = CARB_TURRET; r2 = 1.7
            lm_parts.append(cyl_at(tx_, tz_, ytop - 0.5, ytop + 5.6, r2, white, 16))                                                  # fuste del torreón
            for k_ in range(6):
                a_ = k_ * math.pi / 3
                lm_parts.append(box_at(tx_ + math.cos(a_) * (r2 - 0.02), tz_ + math.sin(a_) * (r2 - 0.02), ytop + 1.0, ytop + 4.0, 0.55, 0.12, -a_ - math.pi / 2, dark))
            lm_parts.append(cyl_at(tx_, tz_, ytop + 5.6, ytop + 6.0, r2 * 1.2, lite, 16))
            for k_ in range(8):                                                                                                       # linterna abierta: columnillas
                a_ = k_ * math.pi / 4
                lm_parts.append(cyl_at(tx_ + math.cos(a_) * r2 * 0.85, tz_ + math.sin(a_) * r2 * 0.85, ytop + 6.0, ytop + 8.4, 0.12, white, 6))
            lm_parts.append(cyl_at(tx_, tz_, ytop + 8.4, ytop + 8.8, r2 * 1.1, lite, 16))
            lm_parts.append(dome_at(tx_, tz_, ytop + 8.8, r2 * 0.95, r2 * 1.4, dome))
            lm_parts.append(cyl_at(tx_, tz_, ytop + 8.8 + r2 * 1.3, ytop + 13.5, 0.08, dark, 6))                                      # aguja alta
            lm_parts.append(dome_at(tx_, tz_, ytop + 11.2, 0.22, 0.28, gold))
    elif eid in LM_CHURCH or eid == LM_STATION:
        mr = poly.minimum_rotated_rectangle; mc = list(mr.exterior.coords)[:4]
        e1 = (mc[1][0] - mc[0][0], mc[1][1] - mc[0][1]); ang_m = -math.atan2(e1[1], e1[0])
        front = None                                    # arista de la huella más cercana a una calle
        for r_ in road_lines:
            if r_["k"] not in ("primary", "secondary", "tertiary", "residential", "pedestrian"): continue
            for (rx, rz) in r_["p"]:
                dd = math.hypot(rx - cc.x, rz - cc.y)
                if dd < 70 and (front is None or dd < front[0]): front = (dd, rx, rz)
        if front is not None:
            pxy = (front[1], front[2]); be = None
            for a_, b_ in zip(mc, mc[1:] + mc[:1]):
                mid = ((a_[0] + b_[0]) / 2, (a_[1] + b_[1]) / 2); dd = math.hypot(mid[0] - pxy[0], mid[1] - pxy[1])
                if be is None or dd < be[0]: be = (dd, a_, b_, mid)
            _, a_, b_, mid = be
        else:
            a_, b_ = mc[0], mc[1]; mid = ((a_[0] + b_[0]) / 2, (a_[1] + b_[1]) / 2)
        dx, dz = b_[0] - a_[0], b_[1] - a_[1]; ll = math.hypot(dx, dz) or 1; dx, dz = dx / ll, dz / ll
        nx, nz = dz, -dx
        if nx * (cc.x - mid[0]) + nz * (cc.y - mid[1]) < 0: nx, nz = -nx, -nz          # normal hacia el interior
        angp = -math.atan2(dz, dx); gg = float(hf(mid[0], mid[1])); stone = hexrgb(LM_COL[eid])
        if eid == LM_STATION:
            cream = hexrgb(0xf0e2bd); dark = hexrgb(0x2b2622)
            px_, pz_ = mid[0] + nx * 3.0, mid[1] + nz * 3.0
            lm_parts.append(box_at(px_, pz_, gg - 0.3, ytop + 7.0, 18.0, 7.0, angp, cream))          # cuerpo central avanzado
            lm_parts.append(box_at(px_ - nx * 3.6, pz_ - nz * 3.6, gg - 0.3, ytop + 7.5, 9.0, 0.7, angp, dark))   # portada oscura
            lm_parts.append(box_at(px_, pz_, ytop + 7.0, ytop + 8.4, 19.4, 8.4, angp, stone))        # cornisa
            lm_parts += tower_at(px_, pz_, ytop + 8.4, ytop + 17.5, 5.2, angp, stone, hexrgb(0xb2593a), 5.5)   # torre del reloj
            lm_parts.append(box_at(px_ - nx * 2.7, pz_ - nz * 2.7, ytop + 11.5, ytop + 14.5, 3.0, 0.3, angp, hexrgb(0xf7f4ec)))  # esfera
            for sg in (-1, 1):
                lm_parts += tower_at(mid[0] + dx * sg * 15.5 + nx * 2.5, mid[1] + dz * sg * 15.5 + nz * 2.5, gg - 0.3, ytop + 5.5, 5.0, angp, cream, hexrgb(0x8a8d90), 4.5)
        else:
            w = min(math.hypot(*e1), 30.0)
            tx_ = mid[0] + dx * (-w * 0.32) + nx * 3.2; tz_ = mid[1] + dz * (-w * 0.32) + nz * 3.2
            lm_parts += tower_at(tx_, tz_, gg - 0.5, ytop + 13.0, 5.6, angp, stone, hexrgb(0xb2593a), 7.5)
            lm_parts.append(dome_at(cc.x, cc.y, ytop - 0.5, max(3.0, min(5.5, w * 0.2)), max(2.5, min(4.5, w * 0.17)), hexrgb(0x5f8f8a) if eid != 86300369 else hexrgb(0x3a78b8)))


def load_pois():
    f = D + "pois.json"
    G["POIS"] = json.load(open(f, encoding="utf-8")) if os.path.exists(f) else []
    fx = D + "pois_extra.json"                     # comercios que no están en OSM (a mano): {name, cat, lat, lng} o {x, z}
    if os.path.exists(fx):
        for q in json.load(open(fx, encoding="utf-8")):
            if "lat" in q: q["x"] = round((q["lng"] - LNG0) * KLNG, 1); q["z"] = round(-(q["lat"] - LAT0) * KLAT, 1)
            q.setdefault("sub", ""); G["POIS"].append(q)


SIGN_CAT = {"fuel": "fuel", "hospital": "hospital", "clinic": "hospital", "police": "police", "fire": "fire", "admin": "admin", "university": "edu", "bus": "transport",
            "train": "transport", "airport": "transport", "worship": "worship", "museum": "cult", "attraction": "cult", "culture": "cult", "hotel": "lodge",
            "stadium": "stadium", "mall": "market"}
LM_LABEL = {"fuel": "Gasolinera", "hospital": "Hospital", "clinic": "Clínica", "police": "Policía", "fire": "Bomberos", "admin": "Edificio público", "university": "Universidad",
            "bus": "Estación de autobuses", "worship": "Iglesia", "train": "Estación", "museum": "Museo", "attraction": "Lugar de interés", "hotel": "Hotel",
            "stadium": "Estadio", "airport": "Aeropuerto", "mall": "Centro comercial", "culture": "Cine / Teatro"}


# correcciones de POI de OSM con fotos del usuario: la gasolinera «la Goteta» (Av. de Dénia, frente a La Pirámide) es una Cepsa; su marquesina es el edificio 838624382 de OSM
LM_FIX = {839478471: {"brand": "Cepsa", "name": "Cepsa La Goteta", "canopy": 838624382}}


def load_landmarks():
    """POI singulares de OSM (tools/pbf_landmarks.py): se dibujan con rótulo grande en su fachada y, gasolineras y hospitales, con modelo propio."""
    G["LANDMARKS"] = []; G["STADIUMS"] = []
    f = D + "landmarks.json"
    if not os.path.exists(f): return
    for lm in json.load(open(f, encoding="utf-8")):
        lm.update(LM_FIX.get(lm["id"], {}))
        G["LANDMARKS"].append(lm)
        if lm["cat"] == "stadium" and lm.get("poly") and len(lm["poly"]) >= 4:
            try:
                sp_ = Polygon(lm["poly"]).buffer(0)
                if isinstance(sp_, Polygon) and sp_.area >= 3000: G["STADIUMS"].append(sp_)
            except Exception: pass
        q = {"x": lm["x"], "z": lm["z"], "name": lm["name"] or LM_LABEL.get(lm["cat"], ""), "cat": SIGN_CAT.get(lm["cat"], "serv"), "sub": ""}
        if lm.get("poly"):                                    # puntos del perímetro (cada ~9 m) por si el centro cae lejos de la fachada
            pl = lm["poly"]; alts = []
            for i in range(len(pl) - 1):
                (ax, az), (bx, bz) = pl[i], pl[i + 1]; n = max(1, int(math.hypot(bx - ax, bz - az) // 9))
                for k in range(n): alts.append([ax + (bx - ax) * (k + 0.5) / n, az + (bz - az) * (k + 0.5) / n])
            q["alts"] = alts[:40]
        if not q["name"]: continue
        G["POIS"].append(q)


def load_furniture():
    f = D + "crossings.json"
    G["CROSS"] = json.load(open(f, encoding="utf-8")) if os.path.exists(f) else []
    f = D + "furniture.json"
    G["FURN"] = json.load(open(f, encoding="utf-8")) if os.path.exists(f) else []


def init():
    load_dem(); load_catastro(); load_pois(); load_landmarks(); load_furniture(); G["SEA"] = build_sea()


def main():
    todo = tiles()
    if len(sys.argv) > 1:
        todo = [tuple(int(v) for v in a.split(",")) for a in sys.argv[1:]]
    os.makedirs(OUT, exist_ok=True)
    with Pool(processes=min(3, os.cpu_count() or 2), initializer=init) as pool:
        res = []
        for r in pool.imap_unordered(build_tile, todo):
            res.append(r); print(f"tesela {r['tx']}_{r['tz']}: glb {r['glb']} KB, edificios {r['buildings']}, árboles {r['trees']}, ortofoto {r['ortho']}px", flush=True)
    # manifiesto y relieve global
    prev = {}
    mf = "public/world/manifest.json"
    if os.path.exists(mf) and len(sys.argv) > 1:
        prev = {(t["tx"], t["tz"]): t for t in json.load(open(mf))["tiles"]}
    for r in res:
        prev[(r["tx"], r["tz"])] = {"tx": r["tx"], "tz": r["tz"], "ortho": r["ortho"], "land": r["land"], "signs": r["signs"]}
    load_dem()
    d = {"x0": G["DX0"], "z0": G["DZ0"], "step": G["DST"], "nx": len(G["DXS"]), "nz": len(G["DZS"]), "h": [round(float(v), 1) for v in G["HG"].reshape(-1)]}
    json.dump(d, open("public/world/dem.json", "w"))
    json.dump({"tile": TILE, "tx": [TX_RANGE.start, TX_RANGE.stop - 1], "tz": [TZ_RANGE.start, TZ_RANGE.stop - 1], "tiles": sorted(prev.values(), key=lambda t: (t["tz"], t["tx"]))},
              open(mf, "w"))
    print("OK", len(prev), "teselas")


if __name__ == "__main__":
    main()
