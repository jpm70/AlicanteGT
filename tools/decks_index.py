"""Junta los tableros transitables de todas las teselas en public/world/decks.json: al cargar una tesela hacen falta también los de las vecinas que la pisan
(src/world/deckcut.ts). Ejecutar desde la raíz del repo después de regenerar teselas; src/world/deckcut.test.ts avisa si se queda viejo."""
import glob, json, os, re

out = []
for f in sorted(glob.glob("public/world/tiles/*.json")):
    if not re.fullmatch(r"-?\d+_-?\d+\.json", os.path.basename(f)): continue
    for d in json.load(open(f, encoding="utf8")).get("decks") or []:
        if d["w"] <= 3.5 or (d["w"] <= 5 and any(q[2] < -0.5 for q in d["p"])): continue      # pasarelas y rampas de garaje: el coche no va por ellas
        out.append({"w": d["w"], "p": d["p"]})
json.dump(out, open("public/world/decks.json", "w", encoding="utf8", newline="\n"), separators=(",", ":"))
print(len(out), "tableros")
