"""Tipo de cada rótulo real -> public/world/shops.json: por tesela, una letra por celda de su atlas de rótulos (`{tesela}_signs.jpg`), en el mismo orden.
El juego saca la posición de cada rótulo de la malla `Signs`; con la letra sabe qué local poner debajo (src/world/fronts.ts, ROOMS).
La tesela no guarda qué comercio es cada celda, así que se identifica volviendo a dibujar los comercios cercanos (OSM, ODbL) con el mismo código y las mismas fuentes que hicieron el atlas.
Uso: python tools/make_shops.py   (necesita tools/data/pois.json; hay que repetirlo si se regeneran las teselas)"""
import json, os, sys
import numpy as np
from PIL import Image
sys.path.insert(0, os.path.dirname(__file__))
import build_tiles as B
import world_signs as W

KINDS = {   # letra -> etiquetas de OSM; lo que no está aquí ni en CIVIC (gasolineras, taquillas…) no es un local: «-»
    "a": "bar pub biergarten nightclub gambling food_court casino",
    "b": "restaurant fast_food",
    "c": "cafe ice_cream coffee",
    "d": "bakery pastry confectionery",
    "e": "supermarket convenience butcher seafood deli wine beverages alcohol mall department_store general wholesale dairy grocery tea health_food nutrition_supplements herbalist",
    "f": "greengrocer",
    "g": "pharmacy chemist",
    "h": "clothes boutique fashion tailor fabric second_hand sports skate outdoor outdoor;hunting sewing",
    "i": "shoes bag jewelry fashion_accessories watches accessories",
    "j": "books stationery copyshop newsagent kiosk tobacco lottery gift toys post_office photo bookmaker games music musical_instrument art frame esoteric erotic ticket",
    "k": "hairdresser beauty cosmetics perfumery tattoo massage wigs dance dancing_school",
    "l": "bank atm estate_agent insurance company government travel_agency lawyer property_management driving_school language_school music_school training bureau_de_change car_rental educational_institution yes travel_agent it tax_advisor architect advertising_agency accountant ngo interior_design construction_company political_party engineer research diplomatic prep_school childcare studio pawnbroker post_depot religion funeral_directors arts_centre",
    "m": "dentist clinic doctors optician veterinary physiotherapist pet pet_grooming medical_supply hearing_aids audiologist podiatrist psychotherapist",
    "n": "variety_store hardware doityourself kitchen locksmith trade paint appliance e-cigarette growshop agrarian",
    "o": "mobile_phone telecommunication computer electronics hifi video mobile_phone_accessories radiotechnics internet_cafe",
    "p": "furniture interior_decoration bed lighting decoration_shop bathroom_furnishing garden_furniture curtain antiques",
    "q": "florist garden_centre",
    "r": "laundry dry_cleaning",
    "s": "car_repair car motorcycle bicycle car_wash tyres car_parts repair",
    "t": "hotel hostel guest_house apartment motel fitness_centre sports_centre events_venue",
}
LETTER = {s: k for k, v in KINDS.items() for s in v.split()}
# edificios públicos: «z». El edificio entero va sin tiendas (por etiqueta o, si no la tiene, por la categoría del rótulo)
CIVIC = set("school college university kindergarten police hospital library museum theatre cinema townhall courthouse marketplace social_facility social_centre community_centre worship fire admin stadium transport cult edu".split())


def letter(p):
    sub = p.get("sub", "")
    return LETTER.get(sub) or ("z" if (sub or p["cat"]) in CIVIC else "-")


def feat(im):
    return np.asarray(im.convert("RGB").resize((64, 12), Image.BOX), dtype=np.float32).ravel()


def main():
    B.load_pois(); B.load_landmarks()
    seen, out, bad = {}, {}, 0

    def drawn(p):
        k = (p["name"], p["cat"] + "|" + p.get("sub", ""))
        if k not in seen:
            im = Image.new("RGB", (W.CELL_W * W.COLS, W.CELL_H)); W.draw_cell(im, 0, *k)
            seen[k] = feat(im.crop((0, 0, W.CELL_W, W.CELL_H)).resize((256, 48), Image.LANCZOS))
        return seen[k]

    for t in json.load(open("public/world/manifest.json", encoding="utf-8"))["tiles"]:
        n = t.get("signs") or 0
        if not n: continue
        k, x0, z0 = f"{t['tx']}_{t['tz']}", t["tx"] * 1000, t["tz"] * 1000
        near = [p for p in B.G["POIS"] if x0 - 60 <= p["x"] < x0 + 1060 and z0 - 60 <= p["z"] < z0 + 1060]
        im = Image.open(f"public/world/tiles/{k}_signs.jpg").convert("RGB")
        ref = np.stack([drawn(p) for p in near]) if near else None
        row = ""
        for i in range(1, n + 1):
            c, r = i % W.COLS, i // W.COLS
            d = np.sqrt(((ref - feat(im.crop((c * 256, r * 48, c * 256 + 256, r * 48 + 48)))) ** 2).mean(1)) if near else [99]
            j = int(np.argmin(d))
            if d[j] > 9: bad += 1; row += "-"                       # rótulos de marca de los monumentos y gasolineras
            else: row += letter(near[j])
        out[k] = row
    json.dump(out, open("public/world/shops.json", "w", encoding="utf-8"), separators=(",", ":"))
    s = "".join(out.values())
    print(len(s), "rótulos;", len(s) - s.count("-") - s.count("z"), "locales;", s.count("z"), "edificios públicos;", bad, "sin identificar;", {c: s.count(c) for c in sorted(set(s))})


if __name__ == "__main__":
    main()
