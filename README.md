# AlicanteGT (Alicante Gran Terreta) — Carreras 3D en las calles reales de Alicante

Juego de conducción 3D **100 % client-side** por **Alicante** (Explanada, Puerto, Postiguet, Rambla, Luceros, Benalúa, Carolinas, el Castillo de Santa Bárbara, el Hospital de San Juan, la Playa de San Juan y la de l'Horta-Mutxavista), hecho con **React**, **TypeScript**, **Tailwind CSS** y **Three.js**.

No usa mapas en línea ni API keys: el mundo es un archivo `.glb` propio generado a partir de **datos abiertos** (OpenStreetMap, EU-DEM y la ortofoto del PNOA del IGN).

---

## Qué hay en el mundo

- **Calles, aceras y plazas reales** de OpenStreetMap, con ancho según el tipo de vía y la ortofoto aérea del **PNOA** (IGN, 0,5 m/px) sobre el suelo, la calzada y el mar: se ven carriles, pasos de cebra y el puerto con sus barcos.
- **Tejados con su color real**: el de la ortofoto del PNOA, corregido porque los edificios altos salen inclinados en ella, y de cerca baldosín, grava o tela asfáltica con sus juntas.
- **Asfalto gastado**: rodadas donde circula el tráfico, parches y tapas de registro alineados con cada calle, grietas finas y polvo junto al bordillo.
- **Solares, parques y laderas con su material**: el color es el de la ortofoto, a la que se le quitan al vuelo los coches aparcados, las copas y las sombras que lleva pegados, y según ese color el suelo es césped, tierra, grava, pavimento, pinocha o roca caliza.
- **Edificios con su altura real**: plantas por volumen del **Catastro** (INSPIRE) sobre las huellas de OSM, con retranqueos, cuerpos bajos y patios interiores. Donde dos huellas se pisan se ve una sola fachada entera, no las dos mezcladas. El **año de construcción** y el uso eligen el estilo de fachada (ensanche, casco antiguo, bloque de los 60-70 o moderno), con planta baja distinta, balcones, persianas, toldos y **ventanas que se encienden de noche**.
- **Plantas bajas con vida**: cada fachada que da a la calle se reparte en locales, portales, garajes y ventanas con rejas, a la altura de su acera también en cuesta. Donde OSM tiene un comercio (unos 2.200) el local es de su tipo (bar, farmacia, frutería, peluquería…) y su rótulo queda encima. Los interiores tienen profundidad, y de noche unos siguen abiertos, otros bajan la persiana y la luz de los escaparates sale a la acera. Colegios, hospitales e iglesias van sin tiendas.
- **Balcones y terrazas**: unos 250.000, en columna delante de su ventana, que pasa a ser una puerta. Cada edificio tiene los suyos según su época: forja con anillas en el ensanche, pequeños y con macetas en el casco antiguo, terrazas corridas con barrotes, tubos, vidrio o antepecho de obra en los bloques, y toldos. Dan sombra a su fachada según dónde esté el sol. El Ayuntamiento, el Teatro Principal, la Casa Carbonell y las torres del PAU 5 también llevan barandillas de verdad.
- **Relieve real** (EU-DEM 25 m): la subida al Benacantil, el barrio de Santa Cruz en ladera. Coche y cámara siguen la pendiente.
- **Mar, costa, muelles, parques**, farolas, semáforos y más de **85.000 árboles**: palmeras, pinos carrascos, ficus, plátanos, naranjos, olivos y jacarandas, con hojas a su tamaño, ramas y corteza. Los **54 monumentales del catálogo municipal** (los ficus centenarios de Canalejas, Gabriel Miró y Benalúa, olmos, olivos…) llevan su copa, su altura y su grosor de tronco reales, con raíces en contrafuerte y ramas maestras. Las **palmeras** son de las tres especies de la ciudad, cada una con su tronco y su copa y en su calle: datileras en las cuatro filas de la Explanada, washingtonias en el puerto, canarias en el Postiguet…
- **Hitos**: Castillo de Santa Bárbara (murallas con almenas, torres y torre del Homenaje), **mosaico ondulado de la Explanada**, Concatedral de San Nicolás, Basílica de Santa María, Mercado Central (cúpula con linterna, torres de esquina y portada), Auditorio La Concha y el barrio de Santa Cruz en blanco y pastel.
- **Monumentos de piedra**: sillares en iglesias, Ayuntamiento y Diputación, mampostería con esquinas de sillar en los castillos, ladrillo en el Mercado Central y revoco u hormigón en los demás, con juntas, relieve, humedad al pie y chorretones bajo las cornisas. **De noche los iluminan focos** desde el suelo, que resaltan cornisas y juntas, y los castillos se ven encendidos sobre la ciudad. Sus ventanas y cristaleras tienen profundidad: despachos en el Ayuntamiento y la Diputación, plantas de venta y escaparates en El Corte Inglés, estanterías en la Biblioteca, puestos en el Mercado y vidrieras en las iglesias, que de noche se encienden unas sí y otras no.
- **La plaza de los Luceros**, rehecha entera a partir de fotos: la **fuente de Levante** (Daniel Bañuls, 1930) con su columna, las cuatro figuras y los caballos, los chorros y los focos blancos de noche; la plaza en alto con sus dos escalinatas, el paseo de albero con cuatro lóbulos por donde la gente da vueltas y se sienta, el ascensor del TRAM, 25 datileras, setos y conos recortados, cicas, árboles del amor y parterres de flores.
- **El Ayuntamiento**, rehecho entero midiendo fotos: las tres portadas barrocas, con columnas salomónicas en la del centro, el escudo, balcones de forja, contraventanas, banderas, balaustrada, la cúpula de tejas azules y las dos torres, con el reloj en hora. Se pasa en coche por debajo de sus arcos hasta la plaza de atrás, y de noche se encienden los focos del piso noble, la cornisa y los campanarios.
- **Esculturas modeladas una a una a partir de fotos del sitio**: el busto de Gabriel Miró, en su plaza, con su placa, la tierra llena de hojas secas y las palmeras de abanico que lo rodean; y enfrente la **fuente de la Aguadora** (Vicente Bañuls, 1918), con el agua en marcha: 60 arcos que van del borde al centro y se rompen en gotas, el chorro del cántaro, los hilos de las conchas, la bruma y los focos que la encienden de noche, en medio de su parterre con seto, postes de madera, palmeras y kentias.
- **Túneles y puentes** (OSM `tunnel=yes` / `bridge=*`): las vías bajan con rampas del 10 % a trincheras con muros y tramos cubiertos con techo y luminarias (túneles de la Av. de Dénia), o suben a puentes con tablero, pretiles y pilares (Av. Doctor Jiménez). El coche sube y baja por ellos y puede pasar por debajo de un puente. Dentro de un túnel no entran el sol ni el cielo, salvo cerca de las bocas: alumbran los paneles del techo, que se reflejan en la chapa, y los coches encienden las luces también de día.
- **Vida en las calles**: tráfico con IA (turismos, taxis, furgonetas, monovolúmenes, pick-ups, furgones de reparto, **motos con piloto**, autobuses rojos con sus líneas reales y policía/ambulancia/bomberos), **TRAM de FGV** con sus paradas, campana y rodar, semáforos, peatones que van por su acera, doblan las esquinas, rodean árboles y farolas y se ceden el paso (con perros, parejas, turistas con maleta, gente sentada en las terrazas y **gente esperando en las paradas de autobús y en los andenes**, que sube al llegar el autobús o el tranvía), ciclistas y, en la playa, **bañistas con toalla y sombrilla**.
- **Imagen**: bruma atmosférica por profundidad, gradación de color por ambiente, ventanas y rótulos de tiendas que se encienden de noche, asfalto mojado con charcos y reflejo, sombras del sol que siguen al coche y follaje que se mueve con el viento. Los efectos se pueden apagar con `?fx=0`.
- **Física y límites**: colisión con edificios, mar y troncos, y **límite de calzada** (el coche solo circula por calzada, aceras, plazas y la Explanada). Los daños por choque se ven en la carrocería y se reparan con `R`.
- **Mapa y lugares**: minimapa (`M`) con ~150 lugares de interés filtrables y panel de lugares (`L`) para teletransportarse; salida y meta elegibles con cronómetro.

## Coche, cámaras y ambientes

- Deportivo GT procedimental en Three.js (carrocería con clearcoat, 4 ruedas, faros, luces de freno, 5 pinturas).
- 3 cámaras: **Persecución**, **Modo Conductor** (cockpit interactivo) y **Aérea**.
- 3 ambientes: **Atardecer Mediterráneo**, **Noche Neón** y **Día**. Se pasa de uno a otro poco a poco (baja el sol, se enciende el cielo, se encienden ventanas y farolas, sale la luna) y, si se quiere, **el día avanza solo** (`4`): 24 horas en 24 minutos.
- **Lluvia** (`V`): a cualquier hora se cubre el cielo, el sol deja de dar sombras duras, los coches circulan con las luces puestas y el suelo se moja. En calidad máxima (`Q`) el suelo mojado **refleja de verdad** los coches, las farolas, los escaparates, las fachadas y el cielo: nítido en los charcos, con ondas donde caen las gotas, y estirado en el asfalto húmedo. Dentro de los túneles no llueve.
- **Faros**: al anochecer, con lluvia y en los túneles, los faros del coche alumbran de verdad la calzada, las fachadas, las señales, los árboles y los coches de delante, con el corte de la luz de cruce (más larga por la derecha, para no deslumbrar).
- **Modo foto** (`O`): para la partida y deja mover la cámara libremente alrededor del coche, con objetivo de 12 a 114 mm, desenfoque de fondo, filtros, cuadrícula y cambio de hora y de tiempo. La foto se guarda en grande (3840 px de lado mayor en calidad alta con tarjeta gráfica dedicada; 1920 px en el resto), con el nombre de la calle y la atribución de los datos.
- Motor y derrape sintetizados con Web Audio (sin archivos de audio).
- Todos los coches dejan marcas de goma y humo cuando patinan: al derrapar, al frenar a fondo a mucha velocidad y al apurar una curva rápida.
- 15 puntos de salida: Explanada, Castillo, Ayuntamiento, Mercado Central, Santa Cruz, Luceros, Concatedral, Santa María, Estación Terminal, Auditorio ADDA, Túnel de Dénia, Puente del Dr. Jiménez, Puerto, Postiguet y Alfonso X (más Puerto, Postiguet y Alfonso X).

## Controles

| Acción | Teclado | Táctil |
| :--- | :--- | :--- |
| Acelerar | `W` o `↑` | Pedal **Gas** (derecha) |
| Frenar / marcha atrás | `S` o `↓` | Pedal **Freno** |
| Girar | `A` / `D` o `←` / `→` | **Volante** deslizante analógico (izquierda) |
| Freno de mano / derrape | `Espacio` | Botón **Derrape** |
| Cambiar cámara | `C` | Botón de cámara |
| Cambiar ambiente | `1` / `2` / `3` | Selector del HUD |
| El día avanza solo / se queda en esa hora | `4` | Botón **Auto** del selector |
| Lluvia sí / no | `V` | Botón de la nube |
| Reiniciar posición | `R` | Botón reiniciar |
| Ocultar / mostrar panel | `H` | Pestaña superior |
| Mapa / lugares | `M` / `L` | Botón **Lugares** |
| Modo foto | `O` (o cruceta arriba en el mando) | Botón **Foto** |
| Subir al helicóptero / volver al coche | `G` (para volver, posado en el suelo) | Elegir **Helicóptero** en la pantalla de inicio |

**Helicóptero** (paseo libre; en carrera no se cambia de vehículo y las misiones quedan en pausa mientras se vuela):

| Acción | Teclado | Táctil | Mando |
| :--- | :--- | :--- | :--- |
| Subir / bajar | `Espacio` / `Mayús` | **Subir** / **Bajar** | Stick derecho |
| Adelante / atrás (inclina el morro) | `W` / `S` | **Avanzar** / **Atrás** | RT / LT |
| Girar sobre sí mismo | `A` / `D` | Volante | Stick izquierdo |

Sin tocar nada mantiene la altura; al soltar `W`/`S` se nivela y se va parando. Se puede posar en el suelo, en el agua o en una azotea, y chocar con las fachadas lo daña. El rotor tarda unos segundos en coger vueltas antes de despegar.

**Modo foto** (el cronómetro y las misiones quedan parados; no funciona en la cuenta atrás ni en la meta):

| Acción | Teclado y ratón | Táctil | Mando |
| :--- | :--- | :--- | :--- |
| Girar alrededor | Arrastrar, o flechas | Arrastrar | Stick derecho |
| Acercar / alejar | Rueda, o `W` / `S` | Pellizcar | RT / LT |
| Desplazar el encuadre | Botón derecho (o `Mayús`) y arrastrar, o `A` / `D` y `E` / `Q` | Dos dedos | Stick izquierdo |
| Zoom del objetivo | `Z` / `X`, o la barra **Objetivo** | Barra **Objetivo** | RB / LB |
| Hora del día, de 5:00 a 23:00 | Barra **Hora** | Barra **Hora** | — |
| Enfocar (con desenfoque) | Clic en lo que se quiere nítido | Tocarlo | — |
| Hacer la foto | `Espacio` o `Intro` | Botón redondo | A |
| Ocultar las opciones / encuadre inicial | `H` / `R` | Botones junto al disparador | Y / — |
| Salir | `O` o `Esc` | **Salir** | B |

En el móvil se pide girar el teléfono a horizontal y, si el navegador lo permite, se pasa a pantalla completa. Los mandos táctiles solo aparecen en pantallas táctiles.

---

## Cómo se genera el mundo

El mundo no se descarga en tiempo de juego: se construye una vez con scripts de Python y se guarda en `public/world/`, dividido en **teselas de 1 km** (11 × 9, ~99 km² entre el Puerto, el Hospital, la Playa de San Juan y Muchavista; la parte de mar no genera tesela). El juego carga las 9 teselas cercanas al coche, de la más próxima a la más lejana y bajando ya la siguiente mientras prepara una, y suelta las que quedan atrás. Mientras se conduce, las prepara a tramos de 5 ms, uno por fotograma. La salida solo espera a lo que se ve desde ella (500 m).

```bash
pip install requests numpy shapely trimesh mapbox_earcut pyproj pygltflib pillow osmium

# 1. OpenStreetMap: extracto de la Comunidad Valenciana (Geofabrik, ~140 MB) recortado por teselas
curl -L -o tools/data/geofabrik/valencia.osm.pbf https://download.geofabrik.de/europe/spain/valencia-latest.osm.pbf
python tools/pbf_to_tiles.py
python tools/fetch_dem.py            # elevaciones EU-DEM 25 m (opentopodata.org), ~50.000 puntos
python tools/fetch_catastro.py       # plantas, año y uso (Catastro INSPIRE, zip municipal de 22 MB)
python tools/fetch_ortho_tiles.py    # ortofoto PNOA (WMS del IGN) por teselas
# 2. Datos derivados de OSM (en este orden)
python tools/pbf_building_relations.py && python tools/pbf_beaches.py && python tools/pbf_barriers.py && python tools/pbf_pois.py
python tools/pbf_furniture.py && python tools/pbf_landmarks.py && python tools/pbf_addresses.py
python tools/pbf_bus_routes.py && python tools/pbf_tram.py
python tools/make_dem_fine.py        # relieve de 10 m con las huellas de edificios aplanadas (si cambia el terreno)
# 3. Teselas
python tools/build_tiles.py          # genera public/world/tiles/*, manifest.json y dem.json (≈ 30-45 min)
python tools/build_tiles.py 0,-1     # (opcional) reconstruye solo una tesela
python tools/roof_lean.py            # desplazamiento de los tejados en la ortofoto -> public/world/roof_lean.json (≈ 15 s; tras cambiar huellas u ortofotos)
python tools/compress_tiles.py       # meshopt; con el servidor de desarrollo PARADO, y repetirlo una segunda vez
python tools/make_leaf_textures.py  # hojas y cortezas de los árboles -> public/world/trees/ (≈ 15 s; solo si se cambia el propio script)
python tools/make_palm_textures.py  # hojas y troncos de las palmeras -> public/world/trees/ (≈ 15 s; solo si se cambia el propio script)
python tools/make_map.py             # fondo del minimapa (public/world/map.json) con la extensión actual
python tools/make_ground_textures.py # detalle del suelo de cerca (césped, tierra, grava…) -> public/world/ground/ (≈ 15 s; solo si se cambia el propio script)
python tools/monuments/gabriel_miro.py  # busto de Gabriel Miró, malla y textura -> public/world/monuments/ (≈ 15 s; necesita bun; con un .jpg como destino hace una vista previa)
python tools/monuments/aguadora.py      # fuente de la Aguadora: solo la piedra (el agua, el seto y la tierra los hace src/world/fountain.ts; ≈ 1 min; necesita bun)
python tools/monuments/luceros.py       # fuente de los Luceros: un cuarto de la piedra, que el juego repite girado (la plaza la hace src/world/luceros.ts; ≈ 1 min con 16 hilos; necesita bun)
python tools/monuments/ayuntamiento.py  # tallas del Ayuntamiento, cada pieza una vez: src/world/carved.ts las reparte y src/world/ayuntamiento.ts levanta el edificio (≈ 12 s; necesita bun)
```

Parámetros de la URL (útiles para depurar o comparar):

| Parámetro | Qué hace |
|---|---|
| `?lat=&lng=&brg=&cam=` | empieza en ese punto con ese rumbo y cámara (`chase`, `driver`, `aerial`); se salta el menú |
| `?zoom=N` | acerca o aleja la cámara |
| `?debug=1` | expone `window.__gt`, `window.__tp(lat, lng, rumbo)` para teletransportar y el perfilador `__gt.profile()` (`window.__world` está siempre) |
| `?fps=1` | contador de fotogramas y tiempos |
| `?q=0…4` | fija la calidad gráfica (y desactiva la automática) |
| `?fx=0` / `?fx=1` | sin postproceso / lo fuerza (en equipos de bajo consumo va apagado por defecto) |
| `?msaa=0` / `?msaa=1` | fuerza el camino sin o con MSAA (Firefox va sin MSAA y con SMAA) |
| `?tm=agx\|neutral\|aces` | curva de tono, para comparar |
| `?ao=1` | oclusión ambiental propia; `?gtao=1` la GTAO de three.js (experimental, rota) |
| `?walls=0` | sin las texturas fotográficas de fachada |
| `?arboles=0` | árboles anteriores, con las hojas grandes |
| `?balcones=0` | con los balcones anteriores, de losa y panel |
| `?roofs=0` | tejados de color liso, sin la ortofoto ni el detalle |
| `?piedra=0` | monumentos, puentes y túneles de color liso, sin sillares, hormigón encofrado, juntas ni manchas |
| `?road=0` | asfalto anterior, sin rodadas, parches ni tapas |
| `?suelo=0` | suelo fuera de la calzada como antes: la ortofoto sin limpiar ni detalle de cerca |
| `?traffic=0` · `?peds=0` | sin tráfico / sin peatones |
| `?pedtest=1` · `?cartest=1` · `?cyctest=1` | bancos de pruebas de peatones, coches y ciclistas delante del coche |

`carlab.html` es el banco de modelos: `?v=sedan|hatch|suv|taxi|police|player|peds`, con `&night=1`, `&dmg=0.8` (daño), `&dirt=…`, `&pop=1` (petardeo) y, en `peds`, `&t=` (instante de la animación) y `&seed=`.

- Los datos descargados quedan en `tools/data/` (en `.gitignore`); `public/world/` sí está versionado (~130 MB comprimido). Las teselas se regeneran con pequeñas diferencias entre ejecuciones: al subir un PR conviene incluir solo las que cambian de verdad.
- `tools/world_config.py` define el origen (Explanada), el tamaño de tesela y la región. Para otra zona, cambia ahí el rango `TX_RANGE`/`TZ_RANGE` y el origen.
- Cada tesela tiene `<tx>_<tz>.glb` (capas `Ground`, `Park`, `Road`, `Sidewalk`, `Mosaic`, `Water`, `Walls`, `Roofs`, `Castle`, `Landmark`), `<tx>_<tz>.json` (huellas de edificios, obstáculos, árboles, farolas, asientos de terraza, bañistas, pasos de cebra y máscara transitable a 2 m) y `<tx>_<tz>.jpg` (ortofoto: 2048 px cerca del centro, 1024 px fuera).
- Los servidores públicos de Overpass se saturan a menudo; por eso se usa el extracto de Geofabrik. El WMS del IGN solo responde bien a algunos tamaños (640, 900, 1024, 1280 px) y el script reintenta.

## Estructura

```text
.
├── tools/                      # Generación del mundo (Python); world_decks.py = túneles y puentes; make_shops.py y make_shop_textures.py = comercios; monuments/ = esculturas
├── public/world/               # manifest.json, dem.json, tiles/ (glb + json + jpg) y monuments/ (esculturas, un glb cada una)
└── src/
    ├── App.tsx                 # Bucle de juego, entrada y HUD
    ├── game/                   # Física del coche, constantes, audio, cielo
    ├── scene/
    │   ├── createSportsCar.ts  # Deportivo 3D procedimental (luces, ruedas)
    │   └── carBody.ts          # Carrocería moldeada por secciones, neumáticos y llantas
    ├── components/             # HUD, cockpit, mapa y mandos táctiles (TouchControls)
    ├── world/
    │   ├── WorldScene.ts       # Escena Three.js: teselas, coche, cámara, luces, árboles
    │   ├── streaming.ts · photo.ts   # carga de teselas: orden, reparto en tramos, descarga por adelantado y ortofotos descomprimidas en otro hilo
    │   ├── trees.ts · bigtrees.ts · treelod.ts   # árboles, monumentales y detalle árbol por árbol
    │   ├── palmtrees.ts · palmkinds.ts · palms.ts   # palmeras de las calles, qué especie va en cada una (y las filas de la Explanada) y las bajas de jardín
    │   ├── monuments.ts        # esculturas de la ciudad: dónde van y qué tienen alrededor
    │   ├── fountain.ts · luceros.ts · topiary.ts   # el agua de las fuentes, la plaza de los Luceros y los setos recortados
    │   ├── facades.ts          # Atlas procedimental de fachadas y mosaico de la Explanada
    │   ├── fronts.ts · walls.ts · detail.ts   # Plantas bajas: qué hay en cada tramo, cómo se dibuja y qué sacan las tiendas a la acera
    │   ├── balconies.ts · balconymesh.ts   # Balcones y terrazas: cuáles lleva cada edificio y cómo se dibujan
    │   ├── collision.ts        # Colisión con edificios/mar y límite de calzada, por teselas
    │   ├── traffic.ts · vehicles.ts · pedestrians.ts · pedlook.ts · trams.ts   # tráfico, vehículos, peatones y TRAM
    │   ├── sidewalks.ts        # Por dónde anda la gente: tramos de acera, esquinas y lo que hay que rodear
    │   └── geo.ts              # lat/lng ↔ metros locales y altura del terreno
    └── types/                  # tipos de juego
```

## Desarrollo local

Requisitos: **Bun** (el proyecto trae `bun.lock`) o Node.js >= 20.

```bash
bun install
bun run dev      # http://localhost:3000
bun run lint     # tsc --noEmit
bun run build    # producción en /dist
```

## Despliegue

SPA estática sin backend ni claves. El workflow `.github/workflows/deploy.yml` construye con Bun y publica en **GitHub Pages** bajo `/AlicanteGT/` (variable `VITE_PUBLIC_BASE_URL`). Hay que activar Pages con origen «GitHub Actions» en los ajustes del repo.

El workflow `.github/workflows/hosting.yml` publica lo mismo en **https://alicantegt.unfantasmaenelsistema.com** por FTP cifrado con `tools/deploy/hosting.sh`: sube solo los ficheros que cambian, `index.html` al final, borra los que sobran y comprueba en la web que cada uno ha llegado entero. Usa los secretos `FTP_SERVER`, `FTP_USERNAME` y `FTP_PASSWORD`; `tools/deploy/htaccess` pone la dirección única, la caché y la compresión.

---

## Atribución y licencia

- Ortofoto © [Instituto Geográfico Nacional de España](https://www.ign.es/) · PNOA, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.es).
- Edificios (plantas, año y uso): © [Dirección General del Catastro](https://www.catastro.hacienda.gob.es/), INSPIRE, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.es).
- Datos cartográficos © colaboradores de [OpenStreetMap](https://www.openstreetmap.org/copyright) (ODbL), vía el extracto de [Geofabrik](https://download.geofabrik.de/).
- Relieve: EU-DEM (Copernicus) vía [OpenTopoData](https://www.opentopodata.org/).
- Texturas de pared: [ambientCG](https://ambientcg.com/), CC0 (detalle en [`CREDITS.md`](./CREDITS.md)).
- Código bajo licencia **MIT**: consulta [`LICENSE`](./LICENSE).
