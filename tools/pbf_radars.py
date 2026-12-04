"""Radares fijos del extracto OSM (Geofabrik, ODbL) -> public/world/radars.json
Cada entrada: {x, z, v (km/h o 0 si OSM no lo dice), d (rumbo en grados o -1)} en metros locales.
Uso: python tools/pbf_radars.py"""
import json, os, sys
import osmium

sys.path.insert(0, os.path.dirname(__file__))
from world_config import X0, X1, Z0, Z1, to_ll, KLAT, KLNG, LAT0, LNG0

PBF = "tools/data/geofabrik/valencia.osm.pbf"
lat_n, lng_w = to_ll(X0, Z0); lat_s, lng_e = to_ll(X1, Z1)
out = []
fp = osmium.FileProcessor(PBF).with_locations().with_filter(osmium.filter.KeyFilter("highway", "enforcement", "man_made"))
for o in fp:
    if not o.is_node(): continue
    t = {x.k: x.v for x in o.tags}
    if not (t.get("highway") == "speed_camera" or t.get("enforcement") == "maxspeed"): continue
    la, lo = o.location.lat, o.location.lon
    if not (lat_s <= la <= lat_n and lng_w <= lo <= lng_e): continue
    v = 0
    for k in ("maxspeed", "enforcement:maxspeed"):
        s = "".join(ch for ch in t.get(k, "") if ch.isdigit())
        if s: v = int(s); break
    d = -1
    s = "".join(ch for ch in t.get("direction", t.get("camera:direction", "")) if ch.isdigit())
    if s: d = int(s) % 360
    out.append({"x": round((lo - LNG0) * KLNG, 1), "z": round(-(la - LAT0) * KLAT, 1), "v": v, "d": d})
json.dump(out, open("public/world/radars.json", "w"), separators=(",", ":"))
print(len(out), "radares", out[:5])
