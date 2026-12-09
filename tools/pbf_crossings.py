"""Pasos de peatones del extracto OSM (Geofabrik, ODbL) -> tools/data/crossings.json
Cada entrada: {x, z, k} en metros locales. k: "zebra" (paso marcado sin semáforo), "signals" (paso con semáforo) o "rail" (paso de peatones sobre la vía del TRAM, railway=crossing).
railway=tram_crossing (una calle de coches que cruza la vía) no es un paso de peatones: lo trata pbf_tram.py como cruce a nivel.
Los pasos sin marcar (crossing=unmarked / crossing:markings=no) se descartan: en la calle no hay nada pintado.
Uso: python tools/pbf_crossings.py"""
import json, os, sys, collections
import osmium

sys.path.insert(0, os.path.dirname(__file__))
from world_config import X0, X1, Z0, Z1, to_ll, KLAT, KLNG, LAT0, LNG0

PBF = "tools/data/geofabrik/valencia.osm.pbf"
lat_n, lng_w = to_ll(X0, Z0); lat_s, lng_e = to_ll(X1, Z1)

out, seen, raw = [], set(), collections.Counter()
fp = osmium.FileProcessor(PBF).with_filter(osmium.filter.KeyFilter("highway", "railway"))
for o in fp:
    if not o.is_node(): continue
    t = {x.k: x.v for x in o.tags}
    hw, rw = t.get("highway"), t.get("railway")
    if hw != "crossing" and rw != "crossing": continue
    la, lo = o.location.lat, o.location.lon
    if not (lat_s <= la <= lat_n and lng_w <= lo <= lng_e): continue
    cr, mk = t.get("crossing", ""), t.get("crossing:markings", "")
    raw[(hw, rw, cr, mk)] += 1
    if cr in ("unmarked", "no", "informal") or mk == "no": continue
    if rw == "crossing": k = "rail"
    elif cr == "traffic_signals" or t.get("crossing:signals") == "yes": k = "signals"
    else: k = "zebra"
    x, z = round((lo - LNG0) * KLNG, 1), round(-(la - LAT0) * KLAT, 1)
    key = (round(x), round(z))
    if key in seen: continue
    seen.add(key); out.append({"x": x, "z": z, "k": k})

out.sort(key=lambda e: (e["x"], e["z"]))
json.dump(out, open("tools/data/crossings.json", "w", encoding="utf-8"))
print(len(out), "pasos", dict(collections.Counter(e["k"] for e in out)))
for k_, v_ in raw.most_common(14): print("  ", v_, k_)
