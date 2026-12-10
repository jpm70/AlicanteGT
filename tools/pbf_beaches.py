"""Playas que en OSM son relaciones multipolígono (p. ej. la Platja del Postiguet, relación 2150096) -> se añaden a tools/data/osm_t/<tx>_<tz>_nat.json.
pbf_to_tiles.py solo recoge relaciones de zonas verdes, así que estas playas no llegaban a build_tiles.py (sin arena propia ni orilla turquesa).
Idempotente: quita antes las playas que añadió en una pasada anterior (id 2·10^12 + …).
Uso (después de pbf_to_tiles.py): python tools/pbf_beaches.py"""
import json, os, sys
import osmium
sys.path.insert(0, os.path.dirname(__file__))
from world_config import tiles, tile_bbox_ll, to_ll, X0, X1, Z0, Z1

PBF = "tools/data/geofabrik/valencia.osm.pbf"
OUT = "tools/data/osm_t"
BASE = 2 * 10**12

lat_n, lng_w = to_ll(X0, Z0); lat_s, lng_e = to_ll(X1, Z1)
M = 0.003
BOX = (lat_s - M, lng_w - M, lat_n + M, lng_e + M)
TB = {t: tile_bbox_ll(*t) for t in tiles()}


def tiles_hit(s, w, n, e):
    return [t for t, (ts, tw, tn, te) in TB.items() if not (n < ts or s > tn or e < tw or w > te)]


add = {}
n = 0
for o in osmium.FileProcessor(PBF).with_locations().with_areas():
    if not o.is_area() or o.from_way(): continue
    tags = {t.k: t.v for t in o.tags}
    if tags.get("natural") != "beach": continue
    for k, outer in enumerate(o.outer_rings()):
        geom = [{"lat": p.lat, "lon": p.lon} for p in outer]
        holes = [[{"lat": p.lat, "lon": p.lon} for p in inn] for inn in o.inner_rings(outer)]
        s = min(p["lat"] for p in geom); n_ = max(p["lat"] for p in geom); w = min(p["lon"] for p in geom); e = max(p["lon"] for p in geom)
        if n_ < BOX[0] or s > BOX[2] or e < BOX[1] or w > BOX[3]: continue
        el = {"type": "way", "id": BASE + o.orig_id() * 10 + k, "tags": tags, "geometry": geom, "holes": holes}
        for t in tiles_hit(s, w, n_, e): add.setdefault(t, []).append(el)
        n += 1
        print("playa", tags.get("name"), o.orig_id(), len(geom), "puntos", flush=True)
for t in tiles():
    f = f"{OUT}/{t[0]}_{t[1]}_nat.json"
    if not os.path.exists(f): continue
    cur = [e for e in json.load(open(f)) if not (BASE <= e.get("id", 0) < 3 * 10**12)]
    if t in add or len(cur) != len(json.load(open(f))):
        json.dump(cur + add.get(t, []), open(f, "w"))
print("OK", n, "anillos de playa en", len(add), "teselas", flush=True)
