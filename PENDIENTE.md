# AlicanteGT — pendiente (actualizado el 10/12/2026)

Estado: `main` con los PR hasta el #224 mergeados y nada abierto. La revisión detallada de los últimos PR (y qué falta comprobar en vivo) está en `REVISION.md`.

Pipeline tras tocar datos:
1. `pbf_to_tiles` → `pbf_building_relations` → `pbf_beaches` → `pbf_barriers` → `pbf_pois` → `pbf_furniture` → `pbf_addresses` → `pbf_bus_routes` → `pbf_tram`.
2. `make_dem_fine`, solo si cambia el terreno.
3. `build_tiles`: unos 45 min, o `build_tiles.py tx,tz …` para teselas sueltas.
4. `compress_tiles`, con el servidor PARADO; repetirlo si `bunx` falla en alguna tesela.

## Hecho desde la lista del 27/11
- **Colores reales:** TRAM blanco con faldón naranja y franja grafito; autobuses rojos y blancos articulados, con rótulo LED ámbar y número de línea real.
- **Coche cruzado en los cruces:**
  - el rumbo de la IA vuelve al de su vía al asentarse y se quitan los aparcados atravesados (#45);
  - lo mismo para policía, grúas, ambulancias y bomberos (#202);
  - comprobado: 0 aparcados escapan al filtro en las 63 teselas y 0 coches parados y torcidos.
- **Cartel «Túnel»** en las bocas de la Av. de Dénia.
- **TRAM:**
  - colisión con el coche, que tiene en cuenta la altura;
  - campana «tin-tin» al salir de la parada y si hay un coche en la vía, y rodar que sube con la velocidad (#203).
- **Gente esperando** en las 816 paradas de autobús y en los 66 andenes del TRAM; sube al llegar el autobús o el tranvía (#203).
- **Edificios:**
  - más estilos de fachada;
  - paredes fotográficas (ambientCG, CC0) por defecto; `?walls=0` las quita (#197, #199);
  - escaparates.
- **Coches y peatones:** modelos rehechos (#198); especies de árbol (#94); gente sentada en las terrazas y bañistas.
- **Colisión con altura:** en un puente no frena lo de debajo, y en un túnel no frena lo de arriba. Tiene tests: 54 en total (#200, #201).
- **README:** pipeline y tabla de parámetros de la URL (#204).
- **Av. de Dénia y Explanada con fotos del usuario** (primera tanda):
  - La Pirámide planta a planta con los volúmenes del Catastro: bloque de ~7 plantas al suroeste, dos cumbres (24 y 22) con muesca, locales de 2 plantas hacia la avenida, ocre y terrazas crema. Arreglado de paso: el modelo antiguo pisaba la lista de colores de azotea de la tesela;
  - la gasolinera «la Goteta» es una Cepsa (marquesina de OSM abierta, canto rojo con «CEPSA», pilares y tótem rojos);
  - torre de ladrillo con franjas amarillas en cada forjado y tienda blanca junto a la gasolinera;
  - muro alto de mampostería entre la pasarela y la gasolinera;
  - Concha de la Explanada: cascarón crema en capota, focos en el techo, escenario con celosías de terracota y barandilla.
- **Centro con fotos del usuario** (segunda tanda):
  - Plaza de Toros: fachada en arenisca con huecos en arco (galería alta con celosía de madera) y cuerpo de la puerta principal hacia la Plaza de España (torre escalonada con «PLAZA DE TOROS», escudo, portón en arco, ventanas con contraventanas, taquillas y banderolas);
  - escultura del encierro (jinete con garrocha y cuatro toros en bronce) en la isleta de la Plaza de España, con verja y bolas de piedra;
  - Mercado Central: la escalinata y el hastial escalonado pasan a Alfonso el Sabio (antes daban a Calderón de la Barca), con las torres de «MERCADO», bolas de remate y gran arco acristalado; ladrillo más claro;
  - Diputación: jarrones en torres, balaustrada y pilares de la verja, cuerpo alto en las torres, frontón curvo con óculo y crema más cálido;
  - arreglado de paso: los estadios iban en la malla de mobiliario urbano y desaparecían a partir de ~150–650 m según la calidad; ahora van con los monumentos.
- **Centro con fotos del usuario** (tercera tanda):
  - Casa Carbonell: dos cúpulas grises grandes sobre los torreones redondos de la fachada de la Explanada (tambor con ventanas en arco, buhardillas, linternilla y aguja) y torreón fino con linterna abierta y aguja en la esquina del fondo; fuera la cúpula central, que no existe;
  - Av. de Federico Soto: franjas de césped con las palmeras dentro y verja baja ondulada negra en el paseo central, carril bici en un lado y parque infantil;
  - Av. del Pintor Xavier Soler: paseo central de trazado formal (baldosa, parterres de césped con cabeceras de flores, fila de palmeras a cada lado, árboles de copa redonda junto a las calzadas, bancos y farolas) en vez del arbolado al azar de parque;
  - palmeras en hilera en las aceras de la Av. de la Estación y de Alfonso el Sabio.
- **Centro con fotos del usuario** (cuarta tanda):
  - TRAM: coches de cabeza con morro naranja entero (parabrisas claro, letrero de destino, pilotos), coches intermedios sin cabina, caja blanca con grandes cristaleras y las «A» naranjas de la librea; el rótulo del costado es solo el nombre TRAM en naranja (sin logotipo);
  - Alacant Terminal (fachada de la Av. de Salamanca): alas bajas de granito con ventanas cuadradas, dos bloques de vidrio negro volados sobre las entradas con escalinata, torre de granito con reloj de marcas sin esfera y rótulos ALACANT TERMINAL y adif (nombre en verde); cubierta gris;
  - Ayuntamiento: fachada de la plaza tratada como una sola línea (antes salían portadas repetidas por cada arista), tres portadas con portones verdes y columnas salomónicas en la central, cuatro banderas sobre el balcón, reloj solo en la torre derecha y medallón de piedra en la izquierda, tambor rosado de la cúpula y teja roja;
  - El Corte Inglés de Maisonnave: placas de granito gris claro, paños de muro cortina azul, marquesina oscura sobre los escaparates y rótulo blanco con el nombre en verde.
- **Centro y costa con fotos del usuario** (quinta tanda; también descripciones y fotos de Alicante Vivo, CC BY-NC, solo como referencia):
  - Teatro Principal: pórtico de seis columnas con entablamento, frontón y escalinata hacia la Plaza de Ruperto Chapí, portones gris verdoso y cuerpo alto de la sala con tejado a dos aguas y óculo;
  - Gran Sol: terrazas corridas en los frentes largos, mural del sol de colores sobre fondo azul lila en las medianeras y el nombre en lo alto;
  - Meliá: cintas de ventanas marrón oscuro (antes turquesa) y rótulo MELIÁ ALICANTE;
  - Torre Vistamar (Av. de Villajoyosa 16): torre ovalada de ladrillo ocre de ~84 m sobre zócalo, terrazas grises en los frentes largos y franja marrón con ojos de buey en los extremos (OSM solo trae un bloque de 14 plantas).
- **Esculturas de las rotondas de la Gran Vía** (fotos de «Alacantí de profit», abril de 2018, solo como referencia):
  - «Barco» (rotonda de C/ México);
  - «cañones de Navarone» (Colombia / Pintor Baeza);
  - monumento a la paz con jaula y paloma (Sidi Ifni / Sanchís Candela);
  - Puerta del Milenio (Plaza de Agatángelo Soler);
  - reloj de sol (León de Nicaragua);
  - gran fuente de la Av. de Dénia.
  - «Orestes a caballo»: en la mediana de la Av. de Juan Sanchís Candela, a ~120 m al oeste de la rotonda de Agatángelo Soler (#220).
- **Más edificios con fotos del usuario** (sexta tanda):
  - Casa de las Brujas (Av. del Doctor Gadea 10, esquina San Fernando): muros crema rosado, pilastras verde claro, balcones de hierro, alero de madera y torre de esquina con miradores de arcos y chapitel apuntado de escamas;
  - «Representantes» (junto a la Plaza de Toros): bandas blancas de terrazas en cada planta, algunos toldos naranjas y barandilla roja de antenas en la azotea;
  - La Isleta (rotonda de la Albufereta): pirámide calada de varillas de Sempere, fuente con surtidores y el delfín (la postal antigua mostraba un edificio en la isleta que ya no existe; se modela el estado actual).
- **Cristales más reales**: detrás del vidrio limpio de las plantas altas hay una habitación en perspectiva (mapeo interior) con muebles, cuadros, persianas venecianas y cortinas distintas en cada ventana; vidrio dieléctrico (casi transparente de frente, espejo de lado) que refleja más en los edificios modernos; el reflejo del cielo lleva una silueta de ciudad; de noche solo se ve por dentro lo encendido.
- **MARQ**: fachada fija hacia la plaza del Doctor Gómez Ulla (el cuerpo saliente de OSM): dos torres con loggia de tres arcos y pináculos, pórtico de dos columnas, balcón, panel de azulejo, remate central y escalinata; tono crema más cálido.
- **Torre Alacant**: forjados blancos volados en cada planta y toldos amarillos en la mayoría de las terrazas (unos bajados y otros recogidos).
- **Puente de Jovellanos / Av. de Dénia (#218)**: los coches de la calle de abajo ya no «saltan» al tablero (la altura del puente solo se aplica a la vía que va ≥ 60 % sobre él).
- **Fotogramas de solo cielo (#218)**: causa real, la valla y el bordillo del tranvía con las dos caras en los mismos vértices → normales nulas → NaN → el bloom lo extendía y el lienzo quedaba transparente. Arreglado en origen y con red de seguridad en el pase de bruma. Si vuelve a salir, buscar NaN en el renderTarget tras el RenderPass y bisecar mallas ocultándolas.
- **Paseo azul del Postiguet (#221)**: baldosa de cubos en relieve (blanco, azul claro y gris azulado) sobre el Passeig de Gómiz, de la Puerta del Mar al Meliá, con barandilla azul en el borde de la arena.
- **Plantas bajas variadas y escaparates con profundidad (#222)**: 11 plantas bajas alternativas (4 portales, persiana con «SE ALQUILA», garaje con vado, ropa, frutería, móviles, bar y ventana con reja) repartidas por tramo y edificio; detrás del cristal de la planta baja, el local o el vestíbulo en perspectiva.
- **Zócalo en calles en cuesta (#224)**: por debajo de la planta baja (las plantas se cuentan desde el punto más alto de la acera) ya no se repite el local; se pinta el zócalo de piedra con sillares.
- Quinta tanda terminada.

## Pendiente (por prioridad)
1. **Cruces vía/carretera/peatones** (REVISION punto 6): el usuario dará los puntos exactos. Falta marcar pasos de peatones sobre los cruces del TRAM.
2. **Rendimiento en TV/Android TV y mando K-Pad Thorium** (REVISION punto 7):
   - modo de gráficos bajos;
   - pantalla para reasignar botones;
   - LOD de edificios y ortofoto más ligera.
3. **Autobuses:** líneas nocturnas (`…N`) y frecuencia por línea.
4. **TRAM:** trenes más largos en las líneas de tren; semáforo o prioridad en los cruces con calle.
5. **Edificios concretos:**
   - hospital (torres, zócalo, rótulo y parada);
   - Meliá;
   - esquina redondeada del ECI de Maisonnave;
   - escaleras y muros de General Marvá;
   - parches grises de la Explanada;
   - comprobar Peret y la estatua;
   - Av. de Dénia, siguientes tandas con fotos del usuario (nunca de Street View): el gran edificio rosado detrás de la Cepsa, el bloque largo con toldos y la torre blanca redonda de la curva, el Polideportivo Padre Faustino Míguez, hospitales y clínicas; ojos de buey redondos en las torres de La Pirámide.
   - Centro, tras la tercera tanda: toldos naranjas y terrazas con sombrillas en la Av. de la Estación; la Rambla ya tiene su arbolado denso (sin cambios).
   - Vuelos históricos del IGN (1956, 1973-86, PNOA anuales; CC BY 4.0, «scne.es») para un posible modo «Alicante de ayer»: bajarlos del WMS del IGN, no de visores de terceros.
6. **Vegetación:** arbustos, setos y parterres.
7. **Direcciones:** más portales. OSM da unos 3.050 y la interpolación «aprox.» puede desviarse unos 180 m; se añaden a mano en `EXTRA_HOUSES` de `pbf_addresses.py`.
8. **Verificar a mano** (el usuario):
   - llegada a meta (tarjeta y récord);
   - pausa con Esc;
   - daños y sonido de choque;
   - prioridades de la IA;
   - en qué fachada está el portal de ATU.
9. **Catastro fuera de Alicante** y aparcamientos (hoy salen de una heurística).
10. **Código:** trocear `WorldScene.ts` (~1.950 líneas) y el bucle de misión/carrera de `App.tsx`.

## Cosas que aprendimos (para no repetir)
- **Ficheros bloqueados en Windows:**
  - el servidor de pruebas bloquea los ficheros abiertos, así que hay que pararlo antes de `compress_tiles.py`;
  - a veces falla al guardar (Errno 22). `build_tiles` y `world_signs` ya reintentan; si cae una tesela, se relanzan solo las pendientes.
- **Ramas:** las apiladas sobre un PR ya aplastado dan conflictos en los `.glb`. Hay que partir siempre de `main`, y los PR que regeneran teselas se mergean de uno en uno.
- **Reproducir antes de arreglar:** se puede conducir con el piloto automático en Chrome sin ventana, envolver las funciones de colisión y contar los golpes. El daño se acumula entre recorridos: probar cada ruta por separado.
- **Mergear** solo con el OK explícito del usuario.
