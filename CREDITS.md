# Créditos de referencias visuales

El modelado de monumentos de AlicanteGT se ha hecho a mano (geometría propia) tomando como **referencia visual** fotografías libres.
No se incluye ninguna de esas imágenes en el juego; aquí se acredita a sus autores.

| Edificio | Fotografía (Wikimedia Commons) | Autor | Licencia |
|---|---|---|---|
| Mercado Central | «Alicante - Mercado Central 1.jpg», «Central Market, Avinguda Alfons el Savi, Alicante, 16 July 2016.JPG» | ver cada ficha | CC0 / CC BY 3.0 |
| Ayuntamiento | «Ayuntamiento de Alicante, España, 2014-07-04, DD 32/34/35/37.JPG» (Diego Delso, CC BY-SA 3.0); «Obras de reparación en las torres del Ayuntamiento de Alicante» (Varondan) y «City hall, Alicante.jpg» (Veronika Bashak), CC BY-SA 4.0; «Alicante - Plaza del Ayuntamiento, Palacio del Ayuntamiento 04.jpg» (Zarateman) | ver cada ficha | CC BY-SA 3.0 / CC BY-SA 4.0 / CC0 |
| Concatedral de San Nicolás | «Concatedral San Nicolás fachada.jpg» | User:El fosilmaníaco | CC BY-SA 3.0 es |
| Basílica de Santa María | «Alicante. 7. Fachada de la Iglesia de Santa María.jpg» | Guías Arco | Dominio público |
| Castillo de Santa Bárbara | «Alicante Castillo de Santa Bárbara 01.jpg» | User:Helmlechner | CC BY-SA 4.0 |
| Estación Alacant Terminal | «Alicante - Estación de Alicante Terminal 1.jpg» (CC0, User:Zarateman); «Estacion-Alicante-Terminal-ADIF.jpg» (User:FDV) | ver cada ficha | CC0 / CC BY-SA 4.0 |
| Teatro Principal | «Alicante - Teatro Principal 7.jpg» | User:Zarateman | CC0 |
| Casa Carbonell | «Alicante - Casa Carbonell 06.jpg» | User:Zarateman | CC0 |
| MARQ | «Fachada principal del Museo Arquológico Provincial de Alicante.jpg», «MARQ Alacant.JPG» (User:Joanbanjo) | ver cada ficha | Dominio público |
| Plaza de Toros | «J29 473 Plaza de Toros.jpg» (vista aérea) | User:Falk2 | CC BY-SA 4.0 |
| Real Club de Regatas | «Alicante - Real Club de Regatas 2.jpg» | User:Zarateman | CC0 |
| Barrio de Santa Cruz | «Barrio de Santa Cruz, Alicante.jpg» | ver ficha | Dominio público |
| Monasterio de la Santa Faz | «Monasterio de la Santa Faz (Alicante).jpg» (User:Rodriguillo), «Santa Faç Alacant façana.JPG» (User:Joanbanjo) | ver cada ficha | Dominio público |
| Rambla de Méndez Núñez | «Alicante - Rambla de Méndez Núñez 08.jpg» | User:Zarateman | CC0 |

Las fotografías de la Plaza de los Luceros, la Explanada y el Ayuntamiento fueron aportadas por el autor del proyecto como referencia.

## Técnicas gráficas
- Bruma atmosférica en espacio de pantalla (perspectiva aérea, altura de escala y resplandor hacia el sol) y gradación en luz lineal por «looks» (exposición, contraste alrededor del gris medio, tonos fríos en sombras y cálidos en luces, vibrance, viñeta): adaptadas de [mrdoob/slop-newyork](https://github.com/mrdoob/slop-newyork) (licencia MIT), reescritas para WebGL.
- Ventanas nocturnas con temperatura de color y brillo propios por ventana (algún televisor parpadeando) y rótulos/toldos de tiendas que se encienden de noche: inspiradas en los materiales procedurales de [mrdoob/slop-newyork](https://github.com/mrdoob/slop-newyork) (MIT).
- Asfalto húmedo de noche (charcos por ruido en el mundo, rugosidad baja y reflejo del cielo con Fresnel): inspirado en los charcos de [mrdoob/slop-newyork](https://github.com/mrdoob/slop-newyork) (MIT).
- Balanceo del follaje con viento y luz que atraviesa las hojas a contraluz (translucidez de Barré-Brisebois y Bouchard): inspirados en [mrdoob/slop-newyork](https://github.com/mrdoob/slop-newyork) (MIT).

## Texturas de suelo (activas por defecto; `?suelo=0` las quita)
Propias: césped, tierra, pavimento, roca, grava y pinocha las dibuja por programa `tools/make_ground_textures.py`, sin fotos ni material de terceros. El color lo pone la ortofoto del PNOA.

## Texturas de pared (activas por defecto; `?walls=0` las quita)
Texturas fotográficas de [ambientCG](https://ambientcg.com/) bajo licencia [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/deed.es) (dominio público, sin atribución obligatoria): se acreditan igualmente.
Se han reducido a 512 px y apilado en `public/world/wall/albedo.webp` (color + rugosidad en alfa) y `normal.webp` (relieve, convención OpenGL).

| Capa | Material de ambientCG | Uso en el juego |
|---|---|---|
| 0 | [Painted Plaster 017](https://ambientcg.com/view?id=PaintedPlaster017) | estuco pintado (ensanche, bloques, playa) |
| 1 | [Plaster 001](https://ambientcg.com/view?id=Plaster001) | enlucido rugoso (casco antiguo) y manchas de envejecimiento |
| 2 | [Bricks 105](https://ambientcg.com/view?id=Bricks105) | ladrillo caravista (bloques de los años 60-70) |
| 3 | [Concrete 034](https://ambientcg.com/view?id=Concrete034) | hormigón (edificios modernos) |

## Hojas y cortezas (activas por defecto; `?arboles=0` las quita)
Propias: las dibuja por programa `tools/make_leaf_textures.py`, sin fotos ni material de terceros. Las medidas de los árboles monumentales son las del Catálogo de Árboles Monumentales recogidas en OpenStreetMap (ODbL).
