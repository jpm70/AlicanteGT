"""Líneas del TRAM de Alicante del extracto OSM (Geofabrik, ODbL) -> public/world/tram.json
chains: cadenas de vía (tram y light_rail, sin cocheras ni apartaderos) unidas por sus nodos: {p: [[x, z]...], t: [0 superficie, 1 túnel, 2 puente (viaducto)]}
stops: paradas [x, z, nombre]. Metros locales. Uso: python tools/pbf_tram.py"""
import json, os, sys
import osmium
from shapely.geometry import LineString

sys.path.insert(0, os.path.dirname(__file__))
from world_config import X0, X1, Z0, Z1, to_ll, KLAT, KLNG, LAT0, LNG0

PBF = "tools/data/geofabrik/valencia.osm.pbf"
OUT = "public/world/tram.json"
lat_n, lng_w = to_ll(X0, Z0); lat_s, lng_e = to_ll(X1, Z1)


def inside(lat, lon):
    return lat_s - 0.002 <= lat <= lat_n + 0.002 and lng_w - 0.002 <= lon <= lng_e + 0.002


def xz(lat, lon):
    return ((lon - LNG0) * KLNG, -(lat - LAT0) * KLAT)


ways, stops = [], []
fp = osmium.FileProcessor(PBF).with_locations().with_filter(osmium.filter.KeyFilter("railway"))
for o in fp:
    t = {x.k: x.v for x in o.tags}
    if o.is_way() and t.get("railway") in ("tram", "light_rail"):
        if t.get("service") in ("yard", "siding", "spur", "crossover") or t.get("tunnel") == "building_passage": continue
        try: nd = [(n.ref, n.lat, n.lon) for n in o.nodes if n.location.valid()]
        except Exception: continue
        if len(nd) < 2 or not any(inside(la, lo) for _, la, lo in nd): continue
        tun = 1 if (t.get("tunnel") in ("yes", "culvert") or (t.get("layer", "0").lstrip("-").isdigit() and int(t.get("layer", "0")) < 0)) else (2 if t.get("bridge") in ("yes", "viaduct") else 0)   # 0 superficie, 1 túnel, 2 puente
        ways.append({"ids": [r for r, _, _ in nd], "pts": [xz(la, lo) for _, la, lo in nd], "tun": tun})
    elif o.is_node() and (t.get("railway") in ("tram_stop", "halt") or (t.get("railway") == "station" and t.get("light_rail") == "yes") or t.get("station") == "light_rail"):
        if inside(o.location.lat, o.location.lon):
            x, z = xz(o.location.lat, o.location.lon)
            stops.append([round(x, 1), round(z, 1), t.get("name", "")])

# unir vías por sus extremos (solo nodos con exactamente dos vías: no hay cambio de agujas)
ends = {}
for i, w in enumerate(ways):
    for k in (0, -1): ends.setdefault(w["ids"][k], []).append(i)
used = [False] * len(ways)


def oriented(i, forward):
    w = ways[i]
    return (w["ids"], w["pts"], w["tun"]) if forward else (w["ids"][::-1], w["pts"][::-1], w["tun"])


chains = []
for i in range(len(ways)):
    if used[i]: continue
    used[i] = True
    ids, pts, tun = oriented(i, True)
    pts = list(pts); flags = [tun] * (len(pts) - 1)
    for direction in (1, -1):
        while True:
            end = ids[-1] if direction == 1 else ids[0]
            nxt = [j for j in ends.get(end, []) if not used[j]]
            if len(ends.get(end, [])) != 2 or len(nxt) != 1: break
            j = nxt[0]; used[j] = True
            w = ways[j]
            fwd = (w["ids"][0] == end) if direction == 1 else (w["ids"][-1] == end)
            nid, npt, nt = oriented(j, fwd if direction == 1 else not fwd)
            if direction == 1:
                ids = ids + nid[1:]; pts = pts + list(npt[1:]); flags = flags + [nt] * (len(npt) - 1)
            else:
                ids = nid[:-1] + ids; pts = list(npt[:-1]) + pts; flags = [nt] * (len(npt) - 1) + flags
    # simplifica sin perder los cambios de túnel: por tramos de igual bandera
    sp, sf = [pts[0]], []
    a = 0
    while a < len(flags):
        b = a
        while b < len(flags) and flags[b] == flags[a]: b += 1
        seg = list(LineString(pts[a:b + 1]).simplify(0.8).coords)
        sp += seg[1:]; sf += [flags[a]] * (len(seg) - 1)
        a = b
    if LineString(sp).length >= 40:
        chains.append({"p": [[round(x, 1), round(z, 1)] for x, z in sp], "t": sf})

# correcciones manuales: tramos que OSM marca en superficie pero cruzan por debajo de una calzada (centro x, z y radio en m)
for ch in chains:
    for i in range(len(ch["t"])):
        mx, mz = (ch["p"][i][0] + ch["p"][i + 1][0]) / 2, (ch["p"][i][1] + ch["p"][i + 1][1]) / 2
        if ch["t"][i] == 0 and ((mx - 1048) ** 2 + (mz + 799) ** 2) ** 0.5 < 55: ch["t"][i] = 1

# puentes de calzada cortos (< 30 m): build_tiles.py no los levanta (la calzada queda a nivel), así que el tranvía los cruzaría por encima.
# Se marca como túnel el tramo bajo el puente (el tranvía desaparece bajo la calzada y reaparece al otro lado, como en la realidad).
import glob
from shapely.geometry import Point
ROADS = {"motorway", "trunk", "primary", "secondary", "tertiary", "residential", "unclassified", "living_street", "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link"}
short = {}
for f in glob.glob("tools/data/osm_t/*_highway.json"):
    for e in json.load(open(f)):
        t = e.get("tags", {})
        if t.get("highway") not in ROADS or t.get("bridge") in (None, "", "no") or e["id"] in short: continue
        pts = [xz(p["lat"], p["lon"]) for p in e["geometry"]]
        if len(pts) >= 2 and LineString(pts).length < 30.0: short[e["id"]] = LineString(pts)
nsplit = 0
for ch in chains:
    for br in short.values():
        i = 0
        while i < len(ch["t"]):
            a, b = ch["p"][i], ch["p"][i + 1]
            seg = LineString([a, b])
            if ch["t"][i] == 0 and seg.length > 1.0 and seg.distance(br) < 0.3:
                c = seg.intersection(br)
                if c.is_empty: i += 1; continue
                cp = c.centroid; s = seg.project(cp); L = seg.length
                h = max(10.0, br.length / 2 + 1.5)                       # semilongitud del tramo oculto bajo el puente
                s0, s1 = max(0.0, s - h), min(L, s + h)
                d = ((b[0] - a[0]) / L, (b[1] - a[1]) / L)
                pa = [round(a[0] + d[0] * s0, 1), round(a[1] + d[1] * s0, 1)]; pb = [round(a[0] + d[0] * s1, 1), round(a[1] + d[1] * s1, 1)]
                new_p, new_t = [], []
                if s0 > 0.5: new_p.append(pa); new_t += [0, 1]
                else: new_t += [1]
                if s1 < L - 0.5: new_p.append(pb); new_t += [0]
                ch["p"][i + 1:i + 1] = new_p; ch["t"][i:i + 1] = new_t
                nsplit += 1; i += len(new_t)
            else: i += 1
print("cruces bajo puentes cortos marcados como túnel:", nsplit)
# cruces a nivel con calzadas: el tramo del tranvía que cruza una calle es plano (sin bordillo ni valla, a ras de asfalto) para que los coches pasen (t = 3)
from shapely.strtree import STRtree
HW = {"motorway": 7, "trunk": 7, "primary": 5, "secondary": 4.5, "tertiary": 4, "unclassified": 3.5, "residential": 3.3, "living_street": 3, "service": 2.6,
      "motorway_link": 4, "trunk_link": 4, "primary_link": 3.5, "secondary_link": 3.3, "tertiary_link": 3.2}
road_geoms = []
for f in glob.glob("tools/data/osm_t/*_highway.json"):
    for e in json.load(open(f)):
        t = e.get("tags", {})
        if t.get("highway") not in HW or t.get("tunnel") not in (None, "", "no") or t.get("bridge") not in (None, "", "no"): continue
        if t.get("service") in ("parking_aisle", "driveway"): continue
        pts = [xz(p["lat"], p["lon"]) for p in e["geometry"]]
        if len(pts) >= 2: road_geoms.append(LineString(pts).buffer(HW[t["highway"]], cap_style=2))
rtree = STRtree(road_geoms)
ncross = 0
for ch in chains:
    i = 0
    while i < len(ch["t"]):
        a, b = ch["p"][i], ch["p"][i + 1]
        seg = LineString([a, b]); L = seg.length
        hit = None
        if ch["t"][i] == 0 and L > 1.0:
            for gi in rtree.query(seg):
                x = seg.intersection(road_geoms[gi])
                if x.is_empty or x.geom_type not in ("LineString", "MultiLineString") or x.length < 1.0 or x.length > 40.0: continue
                ss = [seg.project(Point(c)) for c in (x.bounds[0:2], x.bounds[2:4])] if False else sorted(seg.project(Point(c)) for g in ([x] if x.geom_type == "LineString" else list(x.geoms)) for c in g.coords)
                hit = (ss[0], ss[-1]); break
        if hit:
            s0, s1 = max(0.0, hit[0] - 1.5), min(L, hit[1] + 1.5)
            d = ((b[0] - a[0]) / L, (b[1] - a[1]) / L)
            pa = [round(a[0] + d[0] * s0, 1), round(a[1] + d[1] * s0, 1)]; pb = [round(a[0] + d[0] * s1, 1), round(a[1] + d[1] * s1, 1)]
            new_p, new_t = [], []
            if s0 > 0.5: new_p.append(pa); new_t += [0, 3]
            else: new_t += [3]
            if s1 < L - 0.5: new_p.append(pb); new_t += [0]
            ch["p"][i + 1:i + 1] = new_p; ch["t"][i:i + 1] = new_t
            ncross += 1; i += len(new_t) - (1 if new_t[-1] == 0 else 0)
        else: i += 1
print("cruces a nivel con calzada (t=3):", ncross)


os.makedirs(os.path.dirname(OUT), exist_ok=True)
json.dump({"chains": chains, "stops": stops}, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
tot = sum(LineString(c["p"]).length for c in chains)
tun = sum(LineString(c["p"][i:i + 2]).length for c in chains for i, f in enumerate(c["t"]) if f)
print(len(chains), "cadenas;", round(tot / 1000, 1), "km (", round(tun / 1000, 1), "km en túnel );", len(stops), "paradas;", os.path.getsize(OUT) // 1024, "KB")
