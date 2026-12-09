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

# Postiguet y rampa de Jovellanos: OSM dibuja la vía pegada (o encima) de la Av. de Juan Bautista Lafora y del tablero de la rampa,
# y con los anchos del juego la plataforma (bordillo a 1,6 m, valla) y la barrera de hormigón (a 2,7 m) quedaban sobre la calzada.
# Aquí la vía tiene la calzada a un lado y el paseo/playa al otro: se desplaza hacia el mar, con transición suave, hasta dejar
# SEP_MIN m entre el eje de la vía y el borde de cualquier calzada o tablero paralelo. Fuera de esta zona no se toca (en las medianas
# de Av. de Dénia, Oviedo… la vía va entre dos calzadas a propósito).
import glob, math
from shapely.geometry import Point
from shapely.strtree import STRtree
SEP_ZONE = (430.0, -720.0, 800.0, -320.0)          # x0, z0, x1, z1
SEP_MIN, SEP_STEP, SEP_WIN = 3.0, 4.0, 16.0
HWS = {"motorway": 7, "trunk": 7, "primary": 5, "secondary": 4.5, "tertiary": 4, "unclassified": 3.5, "residential": 3.3, "living_street": 3, "service": 2.6,
       "motorway_link": 4, "trunk_link": 4, "primary_link": 3.5, "secondary_link": 3.3, "tertiary_link": 3.2}
in_sep = lambda x, z: SEP_ZONE[0] <= x <= SEP_ZONE[2] and SEP_ZONE[1] <= z <= SEP_ZONE[3]
sep_roads, sep_seen = [], set()
for f in glob.glob("tools/data/osm_t/*_highway.json"):
    for e in json.load(open(f)):
        t = e.get("tags", {})
        if t.get("highway") not in HWS or e["id"] in sep_seen or t.get("tunnel") not in (None, "", "no"): continue
        if t.get("service") in ("parking_aisle", "driveway"): continue
        pts = [xz(p["lat"], p["lon"]) for p in e["geometry"]]
        if len(pts) < 2 or not any(SEP_ZONE[0] - 30 <= x <= SEP_ZONE[2] + 30 and SEP_ZONE[1] - 30 <= z <= SEP_ZONE[3] + 30 for x, z in pts): continue
        sep_seen.add(e["id"]); sep_roads.append((LineString(pts), HWS[t["highway"]]))
sep_tree = STRtree([g for g, _ in sep_roads]) if sep_roads else None
nsep = 0
for ch in chains:
    if sep_tree is None or not any(in_sep(x, z) for x, z in ch["p"]): continue
    P, T = ch["p"], ch["t"]
    dp, dt = [list(P[0])], []                                                  # densifica los tramos en superficie que tocan la zona
    for i in range(len(T)):
        a, b = P[i], P[i + 1]; L = math.dist(a, b)
        n = max(1, math.ceil(L / SEP_STEP)) if T[i] == 0 and (in_sep(*a) or in_sep(*b) or in_sep((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)) else 1
        for k in range(1, n + 1):
            dp.append([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); dt.append(T[i])
    cum = [0.0]
    for j in range(1, len(dp)): cum.append(cum[-1] + math.dist(dp[j - 1], dp[j]))
    nrm, off = [], []
    for j, (x, z) in enumerate(dp):
        a, b = dp[max(0, j - 1)], dp[min(len(dp) - 1, j + 1)]; L = math.dist(a, b) or 1.0
        tx, tz = (b[0] - a[0]) / L, (b[1] - a[1]) / L; nx, nz = -tz, tx; nrm.append((nx, nz))
        fixed = (j > 0 and dt[j - 1] != 0) or (j < len(dt) and dt[j] != 0)
        if fixed or not in_sep(x, z): off.append(0.0); continue
        pt = Point(x, z); need_p = need_m = 0.0                                 # empuje necesario si la calzada está del lado +n / -n
        for gi in sep_tree.query(pt.buffer(12.0)):
            g, hw = sep_roads[gi]; d = g.distance(pt)
            if d >= hw + SEP_MIN: continue
            s = g.project(pt); q = g.interpolate(s); p1 = g.interpolate(max(0.0, s - 1.5)); p2 = g.interpolate(min(g.length, s + 1.5))
            dl = math.dist((p1.x, p1.y), (p2.x, p2.y)) or 1.0
            if abs(((p2.x - p1.x) * tx + (p2.y - p1.y) * tz) / dl) < 0.85: continue   # solo calzadas paralelas (las que cruzan son cruces a nivel)
            if (q.x - x) * nx + (q.y - z) * nz > 0: need_p = max(need_p, hw + SEP_MIN - d)
            else: need_m = max(need_m, hw + SEP_MIN - d)
        off.append(0.0 if (need_p > 0 and need_m > 0) else (-need_p if need_p > 0 else need_m))   # calzada a los dos lados: mediana, no se mueve
    if not any(off): continue
    env = []                                                                   # envolvente (el mayor empuje a ±SEP_WIN) y media móvil: transición suave
    for j in range(len(dp)):
        w = [off[k] for k in range(len(dp)) if abs(cum[k] - cum[j]) <= SEP_WIN]
        env.append(max(w, key=abs))
    sm = []
    for j in range(len(dp)):
        w = [env[k] for k in range(len(dp)) if abs(cum[k] - cum[j]) <= SEP_WIN]
        sm.append(0.0 if off[j] == 0.0 and not in_sep(*dp[j]) and not any(env[k] for k in range(len(dp)) if abs(cum[k] - cum[j]) <= SEP_WIN) else sum(w) / len(w))
    for j in range(len(dp)):
        if (j > 0 and dt[j - 1] != 0) or (j < len(dt) and dt[j] != 0): sm[j] = 0.0
        dp[j] = [dp[j][0] + nrm[j][0] * sm[j], dp[j][1] + nrm[j][1] * sm[j]]
    sp, sf, a = [dp[0]], [], 0                                                 # simplifica de nuevo por tramos de igual bandera
    while a < len(dt):
        b = a
        while b < len(dt) and dt[b] == dt[a]: b += 1
        seg = list(LineString(dp[a:b + 1]).simplify(0.25).coords)
        sp += [list(c) for c in seg[1:]]; sf += [dt[a]] * (len(seg) - 1)
        a = b
    ch["p"] = [[round(x, 1), round(z, 1)] for x, z in sp]; ch["t"] = sf
    nsep += 1
print("cadenas separadas de la calzada en el Postiguet:", nsep)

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
# pasos de peatones sobre la vía (railway=crossing, tools/pbf_crossings.py): la plataforma baja a ras de suelo, sin bordillo ni valla, y el cliente pinta el paso de cebra (t = 4).
# Se marcan todas las vías a < 5 m del nodo (en las dobles vías OSM a veces solo pone el nodo en una), ±2,5 m a cada lado de la proyección.
PED_HALF, PED_R = 2.5, 5.0
CROSS_F = "tools/data/crossings.json"
nped = 0
if os.path.exists(CROSS_F):
    for c in json.load(open(CROSS_F, encoding="utf-8")):
        if c["k"] != "rail": continue
        q = Point(c["x"], c["z"])
        for ch in chains:
            best = None
            for i in range(len(ch["t"])):
                seg = LineString([ch["p"][i], ch["p"][i + 1]])
                d = seg.distance(q)
                if d < PED_R and (best is None or d < best[0]): best = (d, i, seg)
            if best is None: continue
            _, i, seg = best
            if ch["t"][i] != 0: continue                                       # túnel, puente o cruce con calzada: ya no hay plataforma ni valla
            L = seg.length; sm = seg.project(q)
            if L < 1.0: continue
            s0, s1 = max(0.0, sm - PED_HALF), min(L, sm + PED_HALF)
            a, b = ch["p"][i], ch["p"][i + 1]; d = ((b[0] - a[0]) / L, (b[1] - a[1]) / L)
            pa = [round(a[0] + d[0] * s0, 1), round(a[1] + d[1] * s0, 1)]; pb = [round(a[0] + d[0] * s1, 1), round(a[1] + d[1] * s1, 1)]
            new_p, new_t = [], []
            if s0 > 0.5: new_p.append(pa); new_t += [0, 4]
            else: new_t += [4]
            if s1 < L - 0.5: new_p.append(pb); new_t += [0]
            ch["p"][i + 1:i + 1] = new_p; ch["t"][i:i + 1] = new_t
            nped += 1
print("pasos de peatones sobre la vía (t=4):", nped)


os.makedirs(os.path.dirname(OUT), exist_ok=True)
json.dump({"chains": chains, "stops": stops}, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
tot = sum(LineString(c["p"]).length for c in chains)
tun = sum(LineString(c["p"][i:i + 2]).length for c in chains for i, f in enumerate(c["t"]) if f == 1)
print(len(chains), "cadenas;", round(tot / 1000, 1), "km (", round(tun / 1000, 1), "km en túnel );", len(stops), "paradas;", os.path.getsize(OUT) // 1024, "KB")
