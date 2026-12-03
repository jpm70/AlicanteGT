# AlicanteGT — pendiente (anotado la noche del 27/11/2026, para continuar el 28/11)

Estado: `main` con los PR #1–#41 mergeados (mundo 9×7 km, 63 teselas, `public/world` ≈ 130 MB comprimido con meshopt). Nada abierto sin mergear.
Pipeline tras tocar datos: `pbf_to_tiles` → `pbf_building_relations` → `pbf_barriers` → `pbf_pois` → `pbf_furniture` → `pbf_addresses` → `pbf_bus_routes` → `pbf_tram` → `make_dem_fine` (si cambia el terreno) → `build_tiles` (≈ 45 min; o `build_tiles.py tx,tz …` para teselas sueltas) → `compress_tiles` (con el servidor PARADO; repetirlo si `bunx` falla en alguna tesela).
Trabajo en paralelo sin pisar la reconstrucción: worktree `../AlicanteGT_fix` (config «alicantegt-fix», puerto 3100, en `Desktop\CLAUDE\.claude\launch.json`).

## 1. LO PRIMERO MAÑANA: colores reales del TRAM y de los autobuses (el usuario pasó fotos de referencia)

### TRAM de Alicante (FGV, unidad Vossloh Citylink — foto en un tramo con acantilado)
- Caja **blanca** (blanco roto, techo gris claro) con **faldón inferior naranja** (≈ #E8631A–#F07A1E) que sube en cuña hacia el testero.
- **Franja gris grafito oscuro** en el testero y alrededor de las ventanillas (cristales ahumados, marco gris #3a3d42), no la banda azul/verde actual.
- Testero **redondeado y aerodinámico** con parabrisas grande inclinado y faros bajos; **logo «TRAM»** (blanco/naranja) y «FGV» en el costado; puertas dobles acristaladas gris oscuro con marco; bogies visibles bajo el faldón; pantógrafo en el techo.
- Hoy `trams.ts → buildCarGeometry` usa faldón azul (#1f4e9a), caja blanca y línea verde: cambiar a naranja/grafito. Vía: balasto con traviesas de hormigón grises (hoy balasto liso).

### Autobús urbano de Alicante (Masatusa / grupo SubÚs — foto Mercedes Citaro articulado nº 814)
- Bicolor **rojo y blanco**: **rojo #C4262E** en el frontal, laterales traseros y zócalo; **blanco** en el cuerpo central; franjas rojas verticales junto a las puertas (en el fuelle y en las puertas).
- **Articulado** (fuelle gris oscuro entre dos cuerpos) en las líneas principales; el rígido solo en líneas pequeñas.
- Rótulo frontal LED **ámbar** con número y destino (p. ej. «03 CIUDAD DE ASÍS – COLONIA REQUENA»), parabrisas grande, retrovisores grandes, logotipo SubÚs/TAM, símbolo de accesibilidad, matrícula, ruedas con llanta roja en el modelo de la foto.
- Hoy `vehicles.ts` pinta el bus de **azul** (`BUS_PAINT = 0x1f4e9a`, `SPECIAL` autobús de estación también azul): pasar a rojo/blanco, añadir el fuelle y el rótulo ámbar (la textura del rótulo puede decir el número de línea de `bus_routes.json`: campo `ref`).

## 2. Resto de pendientes (por prioridad)
1. **Coche cruzado en diagonal en los cruces** (captura de Av. de Maisonnave/Sempere): comprobar si son aparcados que salen del filtro de 13 m o IA; revisar giros de la IA.
2. **Cartel «Túnel»** en la boca de los túneles (Av. de Denia) y marca del ramal por el que se entra.
3. **Revisar en vivo** (no se miraron uno a uno): portales con puerta hundida, comisarías, bomberos, estación (marquesina y reloj), mobiliario (marquesinas, bancos, contenedores), terrazas.
4. **TRAM**: sin sonido (campana) y el coche del jugador lo atraviesa (añadir colisión); trenes más largos en líneas de tren; semáforo/prioridad en los cruces con calle.
5. **Autobuses**: líneas nocturnas (`…N`), frecuencia por línea, pasajeros visibles, rótulo con la línea real.
6. **Edificios**: más variedad de fachadas (hoy 4 estilos con relieve); ventanas con contraventanas y persianas reales; azoteas con detalle; cristales reflectantes. Ver relieve y ajustar `uRelief` (2,2) con GPU real.
7. **Árboles**: probar rendimiento con la copa nueva (≈ 190 tris/árbol) en GPU real; variantes por especie (pino, naranjo, ficus) y arbustos/setos/parterres.
8. **Peatones sentados**: más bancos/terrazas ocupados, gente en marquesinas esperando al autobús/TRAM.
9. **Direcciones**: más portales (OSM solo da ~3.050; interpolación «aprox.» puede desviarse ~180 m); añadir a mano los que importen (`EXTRA_HOUSES` en `pbf_addresses.py`).
10. **Verificar a mano**: llegada a meta (tarjeta + récord), pausa con Esc, daños y sonido de choque, prioridades de la IA, atasco al chocar (PR #38).
11. **ATU**: confirmar en qué fachada está el portal (hoy cartel doble + vinilo en las dos).
12. **README**: pipeline completo y parámetros de URL (`?debug=1`, `?fx=`, `?ao=1`, `?traffic=0`, `?peds=0`, `?pedtest=1`, `?cartest=1`, `?cyctest=1`, `?zoom=N`, `?lat=&lng=&brg=&cam=`; con `lat/lng` se salta el menú).
13. **Rendimiento / despliegue**: probar todo en GPU real (el navegador de pruebas usa GL por software); comprobar que Pages despliega los PR grandes (#33 y #41 tocan todas las teselas); LOD de edificios y texturas de ortofoto más ligeras.
14. De rondas anteriores: La Pirámide (lado de la cumbre y plantas), escaleras/muros de General Marvá, parches grises menores de la Explanada, faros de noche, semáforos en vivo, aparcamientos (heurística), Catastro fuera de Alicante.

## 3. Cosas que aprendimos (para no repetir)
- Windows bloquea ficheros abiertos por el servidor de pruebas (parar antes de `compress_tiles.py`) y a veces falla al guardar (Errno 22): ya hay reintentos en `build_tiles`/`world_signs`; si cae una tesela, relanzar solo las pendientes (`build_tiles.py tx,tz …`).
- Para parches de varias líneas usar scripts en un fichero (herramienta Write), no heredocs largos; `git stash` lo bloquea el clasificador: usar worktree.
- Ramas apiladas sobre un PR ya aplastado dan conflictos en los `.glb`: partir siempre de `main`; los PR que regeneran teselas se mergean uno a uno.
- Simular la física en el navegador (`await import('/src/game/carPhysics.ts')` + `window.__gt`) detecta atascos y túneles sin conducir a mano (el GL por software va a ~5 fps).
- Mergear solo con el OK explícito del usuario para cada PR.
