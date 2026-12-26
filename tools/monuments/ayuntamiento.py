"""Lo tallado del Ayuntamiento (1701-1780): las tres portadas, los marcos de los balcones, el escudo, los portones y los capiteles de los campanarios. El edificio lo levanta el juego (src/world/ayuntamiento.ts), que coloca cada pieza donde toca.
Medidas en metros, sacadas de fotos casadas entre sí: x desde el eje de la pieza, y desde el suelo de la plaza, z desde la fachada. Lo simétrico va por mitades (x ≥ 0) y el juego lo repite del revés."""
import numpy as np
from relief import Relief, coil, hollow
from sculpt import F, fbm, noise, step


# ---------- tallas ----------
def oval(x, y, rx, ry, n=24, a0=90, a1=-270): a = np.radians(np.linspace(a0, a1, n + 1)); return np.stack([x + rx * np.cos(a), y + ry * np.sin(a)], 1)


def foliage(R, units, w=.62, h=.075, fill=.05):
    """Follaje que sube pegado a una columna: hojas grandes que se abren hacia fuera y se enroscan, una encima de otra. `units`: (altura, hasta dónde sale, radio del rizo)."""
    for k, (y, x, r) in enumerate(units):
        up = k % 3 != 1; b = y - r * .9
        R.crook([(.015, b), (x * .50, b + r * (.55 if up else .35)), (x, y + r * (.60 if up else .10))], r, -1, w, h, more=3 if up else 2)
        R.leaf([(.01, y + r * .1), (.05, y + r * .75), (.03 + .03 * (k % 2), y + r * 1.5)], r * .5, fill, 4); R.leaf([(x * .55, y - r * .7), (x * .95, y - r * .95), (x * 1.25, y - r * .55), (x * 1.2, y - r * .2)], r * .36, fill * 1.1, 4, z=.01, curl=.8)
    return R


def side_foliage():
    """Junto a las columnas de las portadas pequeñas: x desde el borde de la columna."""
    R = Relief(0, .60, 1.12, 4.02, 220); foliage(R, [(3.62, .06, .070), (3.40, .10, .085), (3.13, .10, .105), (2.84, .16, .115), (2.52, .15, .135), (2.18, .24, .145), (1.82, .20, .16), (1.44, .22, .17)])
    R.leaf([(.01, 3.68), (.02, 3.84), (.07, 3.95), (.12, 3.93)], .055, .05, 4); return R


def great_foliage():
    """Junto a las columnas salomónicas: ancho abajo, estrecho arriba."""
    R = Relief(0, .74, 1.12, 4.45, 220); foliage(R, [(4.02, .05, .065), (3.80, .09, .075), (3.55, .08, .09), (3.28, .12, .10), (2.98, .11, .115), (2.66, .16, .125), (2.32, .22, .15), (1.93, .30, .17), (1.50, .33, .19)], h=.085)
    R.scroll((.24, 1.36), .15, -40, 1.1, 1, .07, leaves=3, w=.24); R.leaf([(.01, 4.08), (.02, 4.24), (.06, 4.36)], .05, .04, 4); return R


def rosette(size, h=.05):
    """Dado con una flor, sobre cada columna."""
    R = Relief(-size, size, -size, size, 240); R.rose(0, 0, size * .92, h, 8)
    for a in (45, 135, 225, 315): c, s = np.cos(np.radians(a)), np.sin(np.radians(a)); R.leaf([(c * size * .55, s * size * .55), (c * size * .95, s * size * .95), (c * size * 1.25, s * size * 1.25)], size * .20, h * .7, 3)
    return R


def side_frieze():
    """Friso de la portada pequeña, desde el eje: roleos, y la palmeta que sube hasta tapar la cornisa va aparte."""
    R = Relief(0, 1.44, 4.60, 4.98, 240); R.scroll((.60, 4.78), .115, 200, 1.1, 1, .05, tail=((.12, 4.69), (.30, 4.66)), leaves=4, w=.2); R.scroll((.97, 4.80), .110, 160, 1.1, -1, .05, tail=((.62, 4.92), (.80, 4.93)), leaves=4, w=.2)
    R.crook([(1.06, 4.66), (1.18, 4.66), (1.28, 4.71)], .10, 1, .6, .05); R.crook([(.30, 4.95), (.38, 4.93)], .07, -1, .6, .045, more=1); R.crook([(.74, 4.63), (.80, 4.65)], .05, 1, .6, .04, more=1); R.leaf([(.14, 4.72), (.24, 4.80), (.27, 4.90)], .06, .045, 4); return R


def side_palm():
    """La palmeta: un tronco de hojas que nace en el friso y se abre por encima de la cornisa."""
    R = Relief(0, .52, 4.60, 5.52, 260); R.leaf([(.10, 4.60), (.10, 4.78), (.15, 4.98), (.30, 5.06)], .085, .07, 5); R.leaf([(.03, 4.60), (.03, 4.80), (.07, 5.0), (.16, 5.10)], .08, .09, 4)
    R.crook([(.05, 4.95), (.20, 5.00), (.33, 4.98)], .075, -1, .62, .08, more=2); R.crook([(.04, 5.02), (.17, 5.12), (.29, 5.17)], .080, -1, .62, .09, z=.01, more=2); R.crook([(.03, 5.08), (.10, 5.25), (.20, 5.36)], .070, -1, .62, .10, z=.02, more=2); R.leaf([(-.02, 5.02), (-.01, 5.22), (.0, 5.40), (.0, 5.50)], .085, .11, 4, z=.03, curl=.8)
    R.crook([(.0, 4.68), (.07, 4.66)], .055, 1, .6, .07, z=.03, more=0); return R


def spandrel():
    """La enjuta: lo que queda entre el arco, la columna y el arquitrabe."""
    R = Relief(0, 1.44, 2.86, 4.42, 220); R.scroll((1.20, 4.16), .165, 215, 1.2, 1, .055, leaves=5, w=.2, tail=((1.36, 3.10), (1.37, 3.40), (1.30, 3.70), (1.10, 3.95))); R.scroll((.82, 4.27), .095, 250, 1.1, 1, .05, leaves=4, w=.2, tail=((1.03, 4.05),))
    R.crook([(1.38, 3.55), (1.37, 3.78), (1.33, 3.92)], .055, 1, .6, .05, more=2); R.crook([(1.39, 3.0), (1.385, 3.22), (1.37, 3.36)], .04, 1, .6, .04, more=2); R.leaf([(.72, 4.30), (.55, 4.36), (.34, 4.38), (.24, 4.36)], .05, .045, 5); R.leaf([(1.30, 4.32), (1.38, 4.36), (1.42, 4.30)], .05, .05, 3); R.leaf([(.98, 4.36), (1.08, 4.39), (1.16, 4.36)], .035, .04, 3)
    a = np.hypot(R.X, R.Y - 2.85); R.H *= (a > 1.565) & (R.X < 1.435) & (R.Y < 4.395); return R


def archivolt():
    """La rosca del arco, estirada: x a lo largo (de la clave al arranque), y de dentro a fuera."""
    L = 1.40 * np.pi / 2; R = Relief(0, L, 1.26, 1.56, 220); n = 9; p = L / n
    for i in range(n): x = i * p; R.leaf([(x + p * 1.02, 1.335), (x + p * .72, 1.40), (x + p * .30, 1.475), (x + p * .02, 1.47)], .052, .028, 4, curl=.8); R.leaf([(x + p * .95, 1.36), (x + p * .60, 1.345), (x + p * .36, 1.37)], .026, .022, 3)
    R.put(np.s_[:], np.where(np.abs(R.Y - 1.285) < .018, .022, 0).astype(F)); R.put(np.s_[:], np.where(np.abs(R.Y - 1.535) < .020, .030, 0).astype(F)); return R


def great_frieze():
    """Friso de la portada grande, sobre la puerta."""
    R = Relief(0, 1.46, 4.44, 5.30, 220); R.scroll((1.08, 4.86), .20, 170, 1.25, -1, .06, leaves=5, w=.19, tail=((.55, 4.62), (.74, 4.66), (.88, 4.78))); R.crook([(.62, 5.02), (.76, 5.10), (.90, 5.12)], .085, -1, .6, .06, more=2); R.crook([(1.18, 4.60), (1.30, 4.62), (1.37, 4.70)], .07, 1, .6, .05, more=2)
    R.crook([(.58, 4.56), (.70, 4.54), (.82, 4.56)], .06, 1, .6, .05, more=1); R.leaf([(1.26, 5.14), (1.36, 5.10), (1.41, 5.0)], .06, .05, 4); R.leaf([(.60, 4.72), (.66, 4.86), (.74, 4.92)], .06, .05, 4); R.leaf([(1.0, 5.20), (1.12, 5.22), (1.22, 5.18)], .045, .045, 4)
    R.put(np.s_[:], np.where(np.abs(R.Y - 4.475) < .025, .045, 0).astype(F)); R.put(np.s_[:], np.where(np.abs(R.Y - 5.275) < .022, .05, 0).astype(F)); return R


def crest():
    """El centro de la portada grande: el escudete con su concha y sus volutas, y el penacho que sube por delante de la cornisa."""
    R = Relief(0, .82, 4.42, 6.02, 240); w = np.s_[:]; X, Y = R.X, R.Y; R.put(w, np.where((X < .56) & (Y > 4.60) & (Y < 5.16), .035, 0).astype(F)); R.put(w, np.where((X < .56) & (Y > 4.60) & (Y < 5.16) & ((X > .505) | (Y < 4.655)), .075, 0).astype(F))
    e = (X / .30) ** 2 + ((Y - 4.79) / .235) ** 2; ray = np.abs(np.sin(np.arctan2(X, Y - 5.05) * 9)); R.put(w, np.where(e < 1, .06 + .10 * np.sqrt(np.clip(1 - e, 0, 1)) * (.72 + .28 * ray), 0).astype(F))
    R.crook([(.04, 5.02), (.14, 5.06), (.24, 5.02)], .065, -1, .6, .07, z=.06, more=1); R.rose(.44, 4.80, .075, .05, 6, .035); R.rose(.44, 5.02, .065, .05, 6, .035); R.ball(0, 4.50, .055, .03, .05)
    for pts, r in (([(.05, 5.10), (.26, 5.16), (.46, 5.12)], .085), ([(.05, 5.18), (.30, 5.32), (.50, 5.34)], .095), ([(.04, 5.28), (.20, 5.50), (.36, 5.60)], .095)): R.crook(pts, r, -1, .62, .10, z=.03, more=3)
    R.leaf([(.02, 5.10), (.03, 5.35), (.07, 5.60), (.17, 5.72)], .09, .11, 5, z=.04); R.crook([(.02, 5.45), (.06, 5.70), (.14, 5.84)], .072, -1, .62, .12, z=.05, more=2); R.leaf([(-.02, 5.40), (-.01, 5.66), (0, 5.86), (0, 5.97)], .085, .13, 4, z=.06, curl=.8)
    R.leaf([(.50, 5.05), (.62, 5.12), (.70, 5.06), (.72, 4.96)], .06, .07, 4, z=.02); R.leaf([(.52, 5.22), (.68, 5.28), (.78, 5.20)], .06, .07, 4, z=.02); return R


def jamb():
    """La tira tallada junto a la puerta grande."""
    R = Relief(0, .17, .98, 4.50, 200); n = 22
    for i in range(n): y = 1.02 + i * 3.42 / n; s = 1 if i % 2 else -1; R.leaf([(.095 - s * .03, y), (.095 + s * .02, y + .07), (.095 + s * .035, y + .13), (.095 + s * .01, y + .165)], .032, .024, 3); R.ball(.095, y + .01, .016, .01, .014)
    return R


def palmette():
    """La palmeta del frontón partido, desde el eje: un tallo con tres pisos de hojas rizadas."""
    R = Relief(0, .52, 9.88, 10.76, 240); R.crook([(.03, 9.94), (.18, 9.92), (.32, 9.94)], .058, 1, .62, .06, more=1); R.crook([(.02, 10.0), (.12, 10.06), (.25, 10.06)], .072, 1, .6, .07, z=.01, more=2); R.crook([(.02, 10.02), (.10, 10.20), (.22, 10.30)], .078, -1, .62, .08, z=.02, more=2)
    R.crook([(.02, 10.20), (.08, 10.40), (.17, 10.50)], .070, -1, .62, .08, z=.03, more=2); R.leaf([(-.01, 9.90), (0, 10.15), (0, 10.42), (0, 10.71)], .075, .09, 6, z=.03, curl=.6); R.ball(0, 10.02, .05, .06, .05); return R


def bracket():
    """La ménsula de acanto que sostiene la cornisa del balcón: x desde su eje, y desde su pie."""
    R = Relief(-.15, .15, -.04, .42, 260); X, Y = R.X, R.Y; R.put(np.s_[:], np.where((np.abs(X) < .085 + .045 * step(.10, .34, Y)) & (Y < .33) & (Y > .02), .05 + .05 * step(.06, .32, Y), 0).astype(F))
    for s in (1, -1): R.leaf([(s * .02, .0), (s * .055, .10), (s * .085, .20), (s * .12, .24)], .045, .05, 4, z=.06, curl=.9)
    R.leaf([(0, -.03), (0, .10), (0, .20), (0, .27)], .055, .06, 4, z=.07, curl=1.0)
    for s in (1, -1): R.stem(coil((s * .088, .315), .042, 90, 1.2, s, .25), .015, .010, .045, .10)
    return R


def ear():
    """El costado del marco: una tira lisa con su filete que cuelga de la ménsula y acaba en otra más pequeña, con dos volutas y una hoja. x desde su borde de dentro."""
    R = Relief(0, .22, 7.36, 9.04, 260); X, Y = R.X, R.Y; w = np.s_[:]; on = (X > .012) & (X < .182) & (Y > 7.72); d = np.minimum(np.minimum(X - .012, .182 - X), Y - 7.72); R.put(w, np.where(on, np.where((d < .018) | ((d > .040) & (d < .052)), .050, .034), 0).astype(F))
    R.put(w, np.where((X > .0) & (X < .196) & (Y > 7.70) & (Y < 7.75), .075, 0).astype(F)); R.leaf([(.097, 7.71), (.097, 7.60), (.097, 7.50), (.097, 7.42)], .062, .055, 3, z=.02, curl=.8)
    for e in (1, -1): R.stem(coil((.097 + e * .055, 7.655), .040, 90, 1.1, e, .3), .015, .010, .04, .035); R.ball(.097 + e * .055, 7.655, .014, .04, .03)
    return R


def lintel():
    """La banda tallada sobre los balcones altos, desde el eje."""
    R = Relief(0, 1.10, 15.40, 17.12, 220); R.leaf([(0, 17.10), (.0, 17.02), (0, 16.93), (0, 16.87)], .09, .07, 4, z=.02); R.crook([(.06, 17.02), (.18, 17.04), (.30, 17.01)], .042, -1, .62, .05, more=2); R.crook([(.66, 16.98), (.52, 17.04), (.44, 17.01)], .040, 1, .62, .05, more=2)
    R.stem(coil((.88, 16.98), .115, 60, 1.5, 1, .2), .032, .018, .07, .03); R.ball(.88, 16.98, .035, .05, .05); R.leaf([(.76, 17.02), (.75, 16.86), (.80, 16.72), (.90, 16.66)], .075, .06, 4); R.leaf([(.95, 16.88), (1.02, 16.74), (.98, 16.62)], .05, .05, 4)
    R.stem([(.88, 16.70), (.86, 16.50), (.87, 16.30), (.85, 16.12)], .018, .014, .03); R.leaf([(.87, 16.52), (.93, 16.44), (.92, 16.36)], .035, .035, 3)
    R.rose(.85, 15.98, .10, .055, 6); R.crook([(.85, 15.92), (.95, 15.88), (.98, 15.80)], .05, -1, .62, .05, more=2); R.crook([(.85, 15.92), (.78, 15.84), (.76, 15.76)], .045, 1, .62, .05, more=2); R.leaf([(.85, 15.90), (.86, 15.74), (.85, 15.60), (.86, 15.48)], .065, .055, 5); return R


def lion(R):
    """León rampante que sostiene el escudo, de perfil, con la cabeza vuelta hacia fuera."""
    L = lambda pts, h=.9, z=.03: R.limb(pts, h, z)
    L([(.72, 12.72, .150), (.84, 12.50, .165), (.98, 12.30, .150), (1.05, 12.16, .165)], .95, .05); L([(1.05, 12.16, .15), (.94, 12.02, .095), (.84, 12.00, .060), (.80, 11.90, .050), (.68, 11.88, .045)], .95, .07); L([(1.10, 12.14, .13), (1.17, 12.00, .085), (1.08, 11.92, .055), (.98, 11.88, .045)], .95, .03)
    L([(.74, 12.62, .10), (.62, 12.48, .065), (.50, 12.44, .050), (.44, 12.50, .045)], .95, .10); L([(.70, 12.78, .10), (.58, 12.82, .060), (.48, 12.90, .048), (.42, 12.88, .042)], .95, .10)
    for k in range(5): R.leaf([(.76 + .045 * k, 12.80 - .02 * k), (.74 + .075 * k, 12.66 - .035 * k), (.72 + .095 * k, 12.50 - .045 * k)], .060, .06, 3, z=.15)      # la melena: cae por el pecho y rodea la cabeza
    for n, r0, r1, z in ((11, .08, .235, .12), (9, .05, .185, .16)):
        for k in range(n): a = np.radians(360 / n * k + 10); R.leaf([(.84 + r0 * np.cos(a), 12.90 + r0 * np.sin(a)), (.84 + r1 * .7 * np.cos(a), 12.90 + r1 * .7 * np.sin(a)), (.84 + r1 * np.cos(a + .35), 12.90 + r1 * np.sin(a + .35))], .058, .05, 3, z=z)
    R.ball(.85, 12.92, .095, .19, .09, .105); R.ball(.87, 12.865, .058, .26, .07, .048); R.ball(.87, 12.895, .022, .32, .03); R.limb([(.80, 12.965, .018), (.835, 12.975, .022)], 1, .26); R.limb([(.875, 12.975, .022), (.91, 12.965, .018)], 1, .26); R.ball(.77, 13.02, .032, .20, .05); R.ball(.92, 13.02, .032, .20, .05)
    L([(1.10, 12.10, .045), (1.26, 12.24, .036), (1.33, 12.46, .032), (1.22, 12.66, .030), (1.20, 12.82, .030), (1.30, 12.93, .034), (1.38, 12.86, .045), (1.36, 12.78, .035)], 1.0, .02)


def arms():
    """El escudo de la fachada, desde el eje: óvalo de mármol con su cartela y su corona, un león, y debajo la repisa de follaje con su colgante."""
    R = Relief(0, 1.48, 10.46, 13.92, 200); X, Y = R.X, R.Y; w = np.s_[:]; lion(R)
    for pts, r, sd in (([(.10, 11.70), (.40, 11.64), (.66, 11.70)], .11, 1), ([(.60, 11.66), (.86, 11.62), (1.06, 11.66)], .10, 1), ([(.90, 11.70), (1.10, 11.74), (1.24, 11.70)], .085, -1), ([(.36, 11.92), (.52, 11.86), (.64, 11.88)], .075, -1)): R.crook(pts, r, sd, .62, .12, z=.06, more=3)
    R.put(w, np.where((X < 1.36) & (np.abs(Y - 11.53) < .055), .26 + .04 * step(11.50, 11.56, Y), 0).astype(F)); R.put(w, np.where((X < 1.32) & (np.abs(Y - 11.44) < .04), .20, 0).astype(F))
    for pts, r, sd in (([(.10, 11.30), (.28, 11.34), (.44, 11.30)], .10, -1), ([(.44, 11.32), (.62, 11.36), (.78, 11.30)], .105, -1), ([(.80, 11.32), (.96, 11.36), (1.10, 11.30)], .10, -1), ([(.12, 11.12), (.26, 11.08), (.36, 11.12)], .07, 1), ([(.62, 11.06), (.74, 11.04), (.82, 11.08)], .06, 1)): R.crook(pts, r, sd, .62, .11, z=.04, more=3)
    R.leaf([(1.20, 11.40), (1.28, 11.24), (1.26, 11.08), (1.20, 10.96)], .075, .08, 5, z=.02); R.leaf([(.56, 11.10), (.56, 11.00), (.52, 10.93)], .05, .05, 3); R.leaf([(.95, 11.14), (.97, 11.02), (.92, 10.93)], .05, .05, 3)
    R.crook([(.04, 11.10), (.13, 11.0), (.17, 10.92)], .055, -1, .62, .09, z=.03, more=2); R.leaf([(0, 11.20), (.0, 10.95), (0, 10.72), (0, 10.53)], .10, .11, 6, z=.03); R.crook([(.03, 10.85), (.09, 10.76)], .04, -1, .62, .07, z=.03, more=1)
    # la cartela, el óvalo y la corona
    for y0, y1, r in ((12.05, 12.32, .10), (12.42, 12.70, .08), (12.86, 13.08, .075)): R.crook([(.44, y0), (.60, (y0 + y1) / 2), (.56, y1)], r, 1, .5, .10, z=.10, more=1)
    e = np.sqrt((X / .56) ** 2 + ((Y - 12.70) / .70) ** 2); R.put(w, np.where(e < 1, np.where(e > .90, .26, .20 + .13 * np.sqrt(np.clip(1 - (e / .92) ** 2, 0, 1))), 0).astype(F))
    R.leaf([(0, 12.20), (.10, 12.08), (.26, 12.02), (.38, 12.10)], .09, .10, 5, z=.22); R.ball(0, 12.12, .10, .24, .10)
    c = lambda x0, x1, y0, y1, h: R.put(w, np.where((X >= x0) & (X < x1) & (Y > y0) & (Y < y1), .325 + h, 0).astype(F)); c(0, .20, 12.62, 12.80, .015); c(0, .065, 12.80, 12.99, .02); c(.135, .20, 12.80, 12.92, .02); c(0, .08, 12.97, 13.01, .03); c(.12, .215, 12.90, 12.935, .03)      # las armas de la ciudad: el castillo, la peña y el mar
    R.leaf([(0, 12.60), (.14, 12.58), (.27, 12.50)], .075, .035, 4, z=.305)
    for y in (12.44, 12.38, 12.32): R.put(w, np.where((X < .34) & (np.abs(Y - y - .012 * np.sin(X * 48)) < .014), .345, 0).astype(F))
    band = np.where((X < .45) & (Y > 13.36) & (Y < 13.50), .20 + .10 * np.sqrt(np.clip(1 - (X / .47) ** 2, 0, 1)), 0); R.put(w, band.astype(F))
    for k in range(5): x = .44 * np.sin(np.radians(22.5 * k)); z = .20 + .10 * np.cos(np.radians(22.5 * k)); q = np.cos(np.radians(22.5 * k)) * .75 + .25; R.leaf([(x, 13.48), (x * 1.03, 13.62), (x * 1.06, 13.72), (x * 1.08, 13.82)], .075 * q, .06, 3, z=z, curl=.6); R.ball(x * .98, 13.43, .030 * q, z + .02, .03)
    for k in range(4): x = .44 * np.sin(np.radians(22.5 * k + 11)); R.ball(x * 1.04, 13.60, .028, .25, .04)
    return R


def cervantes():
    """El recuerdo a Cervantes: el busto en su recuadro, la lápida y otra más pequeña debajo."""
    R = Relief(-.72, .72, 2.70, 4.62, 200); X, Y = R.X, R.Y; w = np.s_[:]; box = lambda x0, x1, y0, y1, h: R.put(w, np.where((X > x0) & (X < x1) & (Y > y0) & (Y < y1), h, 0).astype(F))
    box(-.35, .35, 3.86, 4.55, .05); box(-.58, .58, 3.20, 3.84, .06); box(-.24, .26, 2.78, 3.17, .035)
    R.limb([(-.20, 3.92, .13), (0, 3.98, .17), (.20, 3.92, .13)], .55, .05); R.limb([(0, 4.02, .085), (0, 4.14, .075)], .9, .08); R.ball(0, 4.27, .105, .07, .12, .145); R.ball(.0, 4.17, .070, .09, .11, .085); R.ball(0, 4.24, .022, .18, .035, .05); R.limb([(-.10, 4.05, .045), (0, 4.02, .055), (.10, 4.05, .045)], .8, .10); R.ball(0, 4.36, .11, .07, .10, .075); return R


def slats(w=.43, h=2.82):
    """Hoja de contraventana: el bastidor, un travesaño y las lamas inclinadas. x de 0 a `w`, y de 0 a `h`."""
    R = Relief(0, w, 0, h, 300); X, Y = R.X, R.Y; edge = np.minimum(np.minimum(X, w - X), np.minimum(Y, h - Y)); bar = (edge < .055) | (np.abs(Y - h * .52) < .035) | (Y < .30); t = (Y / .036) % 1; R.H = np.where(bar, .030, .004 + .020 * t).astype(F)
    R.H[(np.abs(Y - .30) < .006) | (np.abs(edge - .055) < .004)] = .012; R.ink = np.where(~bar & (t < .42), 4, 0).astype(F); return R


def flutes(w=.45, h=3.0):
    """Pilastra con cuatro acanaladuras."""
    R = Relief(-w / 2, w / 2, 0, h, 160); X, Y = R.X, R.Y; g = np.abs((X + w) % (w / 4.6) - w / 9.2) / (w / 9.2); inside = (np.abs(X) < w / 2 - .035) & (Y > .12) & (Y < h - .10); R.H = np.where(inside, .035 - .030 * np.sqrt(np.clip(1 - (g / .72) ** 2, 0, 1)), .035).astype(F); return R


def tower_cap():
    """Capitel de las pilastras del campanario, para verlo de lejos: dos volutas, la hoja de en medio y el ábaco."""
    R = Relief(-.33, .33, 0, .62, 130); X, Y = R.X, R.Y; w = np.s_[:]; R.put(w, np.where(np.abs(X) < .23 + .06 * step(.1, .5, Y), .05 + .10 * step(0, .5, Y), 0).astype(F)); R.put(w, np.where(Y > .53, .20, 0).astype(F)); R.put(w, np.where(Y < .06, .10, 0).astype(F))
    for s in (1, -1): R.stem(coil((s * .215, .40), .105, 90, 1.1, s, .25), .032, .022, .07, .13); R.ball(s * .215, .40, .035, .14, .06); R.leaf([(s * .10, .06), (s * .13, .18), (s * .20, .26)], .06, .06, 3, z=.08)
    R.leaf([(0, .05), (0, .22), (0, .36), (0, .44)], .085, .08, 4, z=.10, curl=.8); return R


def pendant():
    """El adorno que cuelga entre los óculos: un manojo de hojas."""
    R = Relief(-.24, .24, 0, .52, 140); R.leaf([(0, .50), (0, .32), (0, .14), (0, .02)], .085, .07, 4, z=.03); R.crook([(.02, .46), (.10, .42), (.15, .34)], .055, -1, .62, .06, more=2); R.crook([(-.02, .46), (-.10, .42), (-.15, .34)], .055, 1, .62, .06, more=2); R.ball(0, .46, .045, .05, .05); return R


def tablet(w=.96, h=.71):
    """Lápida de mármol con marco y un renglón tras otro."""
    R = Relief(-w / 2, w / 2, 0, h, 220); X, Y = R.X, R.Y; e = np.minimum(w / 2 - np.abs(X), np.minimum(Y, h - Y)); R.H = np.where(e < .05, .05, .032).astype(F); R.H = np.maximum(R.H, np.where(e < .012, .035, 0).astype(F)); return R


# ---------- color ----------
def lin(c): return (np.asarray(c, F) / 255) ** 2.2


def out(c): return np.clip(c, 0, 1) ** (1 / 2.2) * 255


def mix(a, b, t): return a + (b - a) * np.asarray(t, F)[..., None]


CREAM, PALE, OCHRE, DIRT, SOOT, MARBLE = (lin(c) for c in ((226, 207, 170), (240, 229, 203), (208, 168, 112), (128, 104, 76), (92, 82, 68), (236, 233, 224)))
GREEN, SHUTTER, BRONZE = lin((62, 118, 80)), lin((68, 78, 80)), lin((140, 112, 62))

_a = np.arange(30) + .5; _u, _t = 1 - 2 * _a / 30, np.pi * (1 + 5 ** .5) * _a; RAYS = np.stack([np.sqrt(1 - _u * _u) * np.cos(_t), _u, np.sqrt(1 - _u * _u) * np.sin(_t)], 1).astype(F)


def ambient(W, p, n, reach=.8):
    """Qué parte de la luz del cielo y del suelo llega a cada punto, con lo que tapa la propia pieza (`W`, su lámina de alturas)."""
    acc, tot = np.zeros(len(p), F), np.zeros(len(p), F); q = p + n * .008
    for d in RAYS:
        w = np.clip(n @ d, 0, 1) * (.72 + .28 * d[1]); on = w > .03
        if not on.any(): continue
        see = np.ones(on.sum(), F)
        for t in np.array((.015, .04, .09, .18, .36, .8)) * reach / .8: r = q[on] + d * t; see = np.minimum(see, np.clip(1 - (W.at(r[:, 0], r[:, 1]) - r[:, 2]) / (t * .45), 0, 1))
        acc[on] += w[on] * see; tot[on] += w[on]
    return acc / np.maximum(tot, 1e-6)


def grain(p, seed=0):
    x, y, z = p.T; return fbm(x * 3.1 + seed, y * 3.1, z * 3.1, 4, 401), fbm(x * 17 + seed, y * 17, z * 17, 3, 402), noise(x * 190, y * 190, z * 190, 403)


def light(n): return .60 + .28 * n[:, 1] + .30 * np.maximum(0, .55 * n[:, 1] + .35 * np.abs(n[:, 0]) + .70 * n[:, 2])


def masonry(W, R=None, uv=None, warm=.25, dirt=1., marble=False, tone=None, seed=0):
    """Piedra tallada: clara donde le da la lluvia, tostada en general y con la mugre de los siglos en los huecos y bajo los vuelos. `W`: la pieza entera, para la sombra; `R`: su talla, para el detalle fino; `uv(p)`: a qué punto de la talla corresponde cada uno."""
    slope = None
    if R is not None: gy, gx = np.gradient(R.H, 1 / R.res); deep = hollow(R.H, R.res, .10); slope = gx.astype(F), (-gy).astype(F), deep.astype(F)
    def paint(p, n):
        p, n = p.astype(F), n.astype(F); cloud, veil, fine = grain(p, seed); ao = ambient(W, p, n) if W else np.ones(len(p), F); pit = np.zeros(len(p), F); N = n
        if slope:
            u, v, tu, tv = (p[:, 0], p[:, 1], np.array([1, 0, 0], F), np.array([0, 1, 0], F)) if uv is None else uv(p); sx, sy = np.clip(R.at(u, v, slope[0]), -1.6, 1.6), np.clip(R.at(u, v, slope[1]), -1.6, 1.6); pit = R.at(u, v, slope[2])
            face = np.array([0, 0, 1], F) if uv is None else np.cross(np.broadcast_to(tu, p.shape), np.broadcast_to(tv, p.shape)); N = face - sx[:, None] * tu - sy[:, None] * tv; N = (N / np.linalg.norm(N, axis=1, keepdims=True)).astype(F); N = np.where(((N * n).sum(1) > .15)[:, None], N, n)
        c = np.broadcast_to(MARBLE if marble else CREAM, p.shape).copy(); c = mix(c, PALE, .55 * step(.42, .70, cloud))
        if not marble: c = mix(c, OCHRE, np.clip(warm * (.35 + 1.1 * step(.35, .72, fbm(p[:, 0] * 1.4 + seed, p[:, 1] * 1.1, p[:, 2], 3, 404))) + .25 * step(.55, .8, veil), 0, 1))
        c = mix(c, DIRT, np.clip(dirt * (.75 * step(.30, .85, pit) + .55 * step(.55, .15, ao) + .18 * step(.52, .8, veil)), 0, .92)); c = mix(c, SOOT, np.clip(dirt * (.42 * step(-.35, -.85, n[:, 1]) * step(.3, .6, cloud + .15) + .30 * step(.55, .78, veil) * step(.5, .72, cloud)), 0, .8))
        if tone: c = tone(c, p, n, cloud, veil, pit)
        shape = np.clip((light(N) / light(n)) ** 1.15, .40, 1.55); c = c * shape[:, None] * 1.42; c = c / (1 + c ** 5) ** .2; k = 1 - (.38 + .62 * ao) * (1 - .55 * step(.15, .9, pit)); return out(c * (1 - k[:, None] * np.array([.90, 1.0, 1.1], F)) * (.95 + .10 * fine)[:, None])
    return paint


# ---------- piezas de obra ----------
def grid(G, close=False):
    """Triángulos de una rejilla de puntos: filas de abajo arriba y columnas de izquierda a derecha, vistas desde fuera."""
    m, n = G.shape[:2]; return G.reshape(-1, 3), np.array([t for i in range(m - 1) for j in range(n - 1) for a in [i * n + j] for t in ((a, a + 1, a + n + 1), (a, a + n + 1, a + n))])


def join(*parts):
    P, T, o = [], [], 0
    for p, t in parts: P.append(np.asarray(p, float)); T.append(np.asarray(t) + o); o += len(p)
    return np.concatenate(P), np.concatenate(T)


def run(path, cut):
    """Moldura que sigue un camino en planta (x, z), con lo de fuera a la derecha de la marcha. `cut`: el perfil, de abajo arriba (vuelo, altura)."""
    p = np.array(path, float); n = len(p); d = np.diff(p, axis=0); d /= np.linalg.norm(d, axis=1, keepdims=True); o = np.stack([-d[:, 1], d[:, 0]], 1); m = np.array([o[0]] + [(a + b) / (1 + a @ b) for a, b in zip(o, o[1:])] + [o[-1]]); parts = []
    for i in range(n - 1): parts.append(grid(np.array([[(p[i][0] + m[i][0] * a, y, p[i][1] + m[i][1] * a), (p[i + 1][0] + m[i + 1][0] * a, y, p[i + 1][1] + m[i + 1][1] * a)] for a, y in cut])))
    return join(*parts)


def arch(c, r, a0, a1, n, cut):
    """Moldura en arco: `cut`, el perfil de dentro a fuera (radio respecto a r, z)."""
    t = np.radians(np.linspace(a0, a1, n + 1)); return grid(np.array([[(c[0] + (r + q) * np.sin(a), c[1] + (r + q) * np.cos(a), z) for a in t] for q, z in cut]))


def depth_of(W, P, T):
    """Marca en la lámina de alturas lo que sobresale cada triángulo."""
    r = W.res; m, n = W.H.shape
    for a, b, c in P[T]:
        q = np.array([a, b, c]); u, v = (q[:, 0] - W.x0) * r - .5, (W.y1 - q[:, 1]) * r - .5; x0, x1, y0, y1 = max(0, int(np.floor(u.min()))), min(n - 1, int(np.ceil(u.max()))), max(0, int(np.floor(v.min()))), min(m - 1, int(np.ceil(v.max()))); det = (u[1] - u[0]) * (v[2] - v[0]) - (v[1] - v[0]) * (u[2] - u[0])
        if abs(det) < 1e-6 or x1 < x0 or y1 < y0: continue
        X, Y = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1)); s = ((X - u[0]) * (v[2] - v[0]) - (Y - v[0]) * (u[2] - u[0])) / det; t = ((u[1] - u[0]) * (Y - v[0]) - (v[1] - v[0]) * (X - u[0])) / det; k = (s > -.02) & (t > -.02) & (s + t < 1.02); W.H[Y[k], X[k]] = np.maximum(W.H[Y[k], X[k]], (q[0, 2] + s * (q[1, 2] - q[0, 2]) + t * (q[2, 2] - q[0, 2]))[k])


# ---------- cómo se apoya una talla ----------
class Flat:
    """En una pared: `lean(y)`, cuánto se adelanta a cada altura."""
    def __init__(self, dx=0., dy=0., z=0., lean=None): self.d, self.z, self.lean = (dx, dy), z, lean
    def out(self, u, v, h): y = v + self.d[1]; return np.stack([u + self.d[0], y, h + self.z + (self.lean(y) if self.lean else 0)], 1)
    def back(self, p): return p[:, 0] - self.d[0], p[:, 1] - self.d[1], np.array([1, 0, 0], F), np.array([0, 1, 0], F)


class Round:
    """Alrededor de un eje vertical: u, lo andado por la vuelta a `r` metros de él (0, de frente)."""
    def __init__(self, r, x=0., z=0.): self.r, self.x, self.z = r, x, z
    def out(self, u, v, h): t = u / self.r; q = self.r + h; return np.stack([self.x + q * np.sin(t), v, self.z + q * np.cos(t)], 1)
    def back(self, p): t = np.arctan2(p[:, 0] - self.x, p[:, 2] - self.z); o = 0 * t; return t * self.r, p[:, 1], np.stack([np.cos(t), o, -np.sin(t)], 1).astype(F), np.stack([o, o + 1, o], 1).astype(F)


class Bent:
    """En la rosca de un arco: u, lo andado desde la clave a `r` metros del centro; v, la distancia al centro."""
    def __init__(self, r, y, z): self.r, self.y, self.z = r, y, z
    def out(self, u, v, h): t = u / self.r; return np.stack([v * np.sin(t), self.y + v * np.cos(t), h + self.z], 1)
    def back(self, p): t = np.arctan2(p[:, 0], p[:, 1] - self.y); o = 0 * t; return t * self.r, np.hypot(p[:, 0], p[:, 1] - self.y), np.stack([np.cos(t), -np.sin(t), o], 1).astype(F), np.stack([np.sin(t), np.cos(t), o], 1).astype(F)


class Shop:
    """El taller: junta las piezas, cada una con su número, y reparte sus caras en láminas de la textura."""
    def __init__(self):
        from bake import Model
        self.M, self.names, self.todo, self.W, self.half = Model(), [], [], None, False

    def piece(self, name, x0, x1, y0, y1, half=False, res=110):
        """Empieza una pieza que cabe en esa ventana. `half`: es la mitad derecha de algo simétrico."""
        self.close(); self.names.append(name); self.W, self.half, self.first = Relief(x0, x1, y0, y1, res), half, len(self.M.charts)

    def solid(self, name, PT, density=110, deg=38, **paint): P, T = PT; self.todo.append(('solid', name, np.asarray(P, float), np.asarray(T), density, deg, paint))

    def carved(self, name, R, on, tris, density=170, cell=.009, back=0., mask=None, fine=None, error=.012, soft=None, **paint):
        """Una talla apoyada en `on`. `fine`: la misma con más detalle, para pintarla; `mask`: panel entero, con su fondo; `tris` y `error`: cuántos triángulos como mínimo y cuántos metros se puede apartar; `soft(u, v)`: en qué partes (0-1) siguen las normales el relieve, que en un plano con pocos vértices harían aguas."""
        from bake import simplify
        V, T = R.mesh(cell, 0., .003, back, mask); P = on.out(V[:, 0], V[:, 1], V[:, 2]); P, T = simplify(P, T, tris, error / np.ptp(P, 0).max()); s = max(1., cell * R.res * .8); import cv2
        H = cv2.GaussianBlur(R.H, (0, 0), s); gy, gx = np.gradient(H, 1 / R.res); u, v, tu, tv = on.back(P.astype(F)); sx, sy = (np.clip(R.at(u, v, g.astype(F)), -2.2, 2.2) * (1 if soft is None else soft(u, v)) for g in (gx, -gy)); N = np.cross(np.broadcast_to(tu, P.shape), np.broadcast_to(tv, P.shape)) - sx[:, None] * tu - sy[:, None] * tv
        if self.half: N[np.abs(P[:, 0]) < .004, 0] = 0
        self.todo.append(('carved', name, P.astype(float), T, density, N / np.linalg.norm(N, axis=1, keepdims=True), (on, fine or R), paint))

    def close(self):
        """Con la pieza entera a la vista, la sombra que se hacen unas partes a otras; y a láminas."""
        from luceros import crease
        if self.W is None: return
        for t in self.todo: depth_of(self.W, t[2], t[3])
        if self.half: self.W.x0, self.W.H = self.W.x0 - self.W.H.shape[1] / self.W.res, np.concatenate([self.W.H[:, ::-1], self.W.H], 1)      # la otra mitad también da sombra
        for t in self.todo:
            kind, name, P, T, density = t[:5]; paint = dict(t[-1]); make = paint.pop('make', masonry); seed = len(self.M.charts) * 7.3
            if kind == 'carved':
                on, R = t[6]; u, v, *_ = on.back(P); self.M.add(name, P, t[5], T, np.stack([u, -v], 1), density, make(self.W, R, on.back, seed=seed, **paint)); continue
            v, N, T = crease(P, T, t[5], False); Q = P[v]
            key = lambda C, G: np.abs(G).argmax(1) * 2 + (G[np.arange(len(G)), np.abs(G).argmax(1)] < 0); project = lambda c, V, C: np.stack([(-V[:, 2], V[:, 2], V[:, 0], V[:, 0], V[:, 0], -V[:, 0])[c], V[:, 2] * (1 if c == 2 else -1) if c in (2, 3) else -V[:, 1]], 1)
            self.M.split(name + ':', Q, N, T, key, project, density, make(self.W, seed=seed, **paint), depth=lambda c, V: V[:, c // 2] * (1 - 2 * (c % 2)))
        for c in self.M.charts[self.first:]: c['piece'] = len(self.names) - 1
        self.todo, self.W = [], None


# ---------- madera y hierro ----------
def door(w, h, arch=None):
    """Una hoja de portón: tablones verdes con sus clavos en fila, el postigo, las fajas de hierro, la aldaba y la bocallave. x desde el centro de la puerta. `arch`: radio del medio punto."""
    R = Relief(0, w, 0, h, 240); X, Y = R.X, R.Y; ink = np.zeros(R.H.shape, np.uint8); R.H[:] = .012; p, q = .163, .144; U, V = (X - .10) / p, (Y - .12) / q; u, v = (U - np.floor(U) - .5) * p, (V - np.floor(V) - .5) * q; ok = (U > 0) & (X < w - .06) & (np.abs(U - np.floor((w - .1) / p)) > -9); r = np.maximum(np.abs(u) * 1.15 + v * .55, -v * .95) / .020
    stud = ok & (r < 1) & (np.abs(Y - 2.20) > .06) & (Y < h - .16); R.H[stud] = (.012 + .020 * (1 - r))[stud]; ink[stud] = 1
    for x in np.arange(.26, w, .24): R.H[np.abs(X - x) < .003] = .008                               # juntas de los tablones
    gate = ((np.abs(X - .20) < .005) & (Y < 2.12)) | ((np.abs(Y - 2.12) < .005) & (X > .20)); R.H[gate] = .002; ink[gate] = 4; R.H[X < .006] = .0; ink[X < .006] = 4
    for y in (2.20, h - .13 if arch is None else 3.78): k = (np.abs(Y - y) < .030) & (X > .06); R.H[k] = .024; ink[k] = 2
    K = Relief(0, w, 0, h, 240); K.H[:] = .012; x, y = .68 if w > 1.3 else .60 if w > 1.1 else .5, 1.62 if arch is None else 1.72
    for L in (R, K):
        L.ball(x, y + .28, .065, .012, .05, .05); L.limb([(x, y + .26, .028), (x, y + .10, .022), (x, y - .02, .024)], 1.3, .03); L.ball(x, y - .06, .042, .03, .06); L.ball(x, y + .27, .038, .03, .05)
    k = (np.abs(X - x) < .045) & (np.abs(Y - y - .10) < .24) & (R.H > .034); ink[k] = 3; k = (np.abs(X - x) < .10) & (np.abs(Y - y - .28) < .06) & (R.H > .018) & (ink == 0); ink[k] = 2; k = ((X - .30) / .032) ** 2 + ((Y - 1.22) / .05) ** 2 < 1; R.H[k] = .022; ink[k] = 3; ink[((X - .30) / .009) ** 2 + ((Y - 1.21) / .02) ** 2 < 1] = 4
    R.ink = ink.astype(F); R.mask = np.ones(R.H.shape, bool) if arch is None else (Y < h - arch) | (np.hypot(X, Y - h + arch) < arch); return R, K


def joinery(W, R, uv, seed=0, color=GREEN, old=1.):
    """Madera pintada: gastada por abajo, con la veta de los tablones; y el hierro y el latón de sus herrajes."""
    gy, gx = np.gradient(R.H, 1 / R.res); slope = gx.astype(F), (-gy).astype(F), hollow(R.H, R.res, .05).astype(F); ink = getattr(R, 'ink', None)
    def paint(p, n):
        p, n = p.astype(F), n.astype(F); cloud, veil, fine = grain(p, seed); u, v, tu, tv = uv(p); face = np.cross(np.broadcast_to(tu, p.shape), np.broadcast_to(tv, p.shape)); s = [np.clip(R.at(u, v, g), -1.4, 1.4) for g in slope]; N = face - s[0][:, None] * tu - s[1][:, None] * tv; N = (N / np.linalg.norm(N, axis=1, keepdims=True)).astype(F); vein = noise(u * 55, v * 2.1, 0 * u, 411) * .6 + noise(u * 130, v * 5, 0 * u, 412) * .4
        c = np.broadcast_to(color, p.shape) * (.80 + .36 * vein + .30 * (cloud - .5))[:, None]; low = step(1.1, .0, v + .5 * (cloud - .5)); c = mix(c, c.mean(1, keepdims=True) * np.array([1.05, .95, .78], F) * .9, old * low * .55); c = mix(c, lin((150, 146, 120)), old * .16 * step(.60, .82, veil) * (.4 + low))
        if ink is not None:
            k = np.round(R.at(u, v, ink)); iron = lin((74, 78, 74)); c = np.where((k == 1)[:, None], c * .42, c); c = np.where((k == 2)[:, None], iron * (.8 + .4 * veil)[:, None], c); c = np.where((k == 3)[:, None], BRONZE * (.75 + .6 * veil)[:, None], c); c = np.where((k == 4)[:, None], lin((22, 26, 22)), c)
        c = c * np.clip((light(N) / light(face)) ** 1.1, .35, 1.7)[:, None] * 1.25; return out(c * (1 - .55 * s[2])[:, None] * (.95 + .1 * fine)[:, None] * np.array([1, 1, 1], F))
    return paint


# ---------- columnas ----------
TURN, SHAFT = .62, (1.20, 4.35)


def twisted(res=200):
    """El fuste salomónico, desenrollado: cinco vueltas de panza y, en la garganta, una guirnalda de hojas y flores."""
    from aguadora import buds
    r = .150; w = np.radians(140) * r; R = Relief(-w, w, *SHAFT, res); X, Y = R.X, R.Y; a = X / r + (Y - SHAFT[0]) * 2 * np.pi / TURN + 1.2; b = (.5 + .5 * np.cos(a)) ** .62; taper = 1 - .10 * (Y - SHAFT[0]) / (SHAFT[1] - SHAFT[0]); H = .088 * b * taper
    c = ((a / (2 * np.pi)) % 1 - .5) * TURN * .84; along = X * .84 - Y * .3; leafy = buds(along, c, 0 * c, .034, 71); g = np.sqrt(np.clip(1 - (c / .050) ** 2, 0, 1)); H = np.maximum(H, np.where(np.abs(c) < .050, .016 + .040 * g * (.45 + .75 * leafy), 0))
    end = step(0, .10, Y - SHAFT[0]) * step(0, .08, SHAFT[1] - Y); R.H = (H * end + .040 * (1 - end)).astype(F); return R, r


def helical(r=.200, y0=1.15, y1=3.95):
    """El fuste de las portadas pequeñas: estrías que suben en espiral."""
    w = np.radians(140) * r; R = Relief(-w, w, y0, y1, 200); X, Y = R.X, R.Y; f = ((X / r * 22 / (2 * np.pi) - (Y - y0) * 3.6) % 1 - .5) * 2; swell = .012 * np.sin(np.pi * np.clip((Y - y0) / (y1 - y0), 0, 1)) - .012 * (Y - y0) / (y1 - y0); ends = (Y < y0 + .04) | (Y > y1 - .04)
    R.H = (.012 + swell + np.where(ends, .012, .014 * np.sqrt(np.clip(1 - f * f, 0, 1)))).astype(F); smooth = Relief(-w, w, y0, y1, 200); smooth.H = (.022 + swell).astype(F); return R, smooth


def capital(r, y0, h):
    """Capitel compuesto desenrollado: dos filas de acanto sobre una campana que se abre."""
    w = np.radians(150) * r; R = Relief(-w, w, y0, y0 + h, 240); X, Y = R.X, R.Y; t = (Y - y0) / h; R.H = np.where(t < .07, .025, .012 + .055 * step(.35, 1., t)).astype(F); n = 8; p = 2 * np.pi * r / n
    for k in range(-4, 5):
        x = k * p; R.leaf([(x, y0 + .02), (x, y0 + .16 * h / .45), (x, y0 + .23 * h / .45), (x, y0 + .27 * h / .45)], p * .56, .055, 4, z=.018, curl=.9, gap=.34)
        x += p / 2; R.leaf([(x, y0 + .12), (x, y0 + .26 * h / .45), (x, y0 + .34 * h / .45), (x, y0 + .385 * h / .45)], p * .56, .050, 4, z=.038, curl=1.0, gap=.34)
    return R


def lathe(prof, c, n=16, a0=-140, a1=140):
    """Pieza de torno: `prof`, de abajo arriba (altura, radio)."""
    t = np.radians(np.linspace(a0, a1, n + 1)); return grid(np.array([[(c[0] + r * np.sin(a), y, c[1] + r * np.cos(a)) for a in t] for y, r in prof]))


def column(S, x, z, y0, y1, cap, top, r, fine, coarse, tris, half):
    """Basa, fuste y capitel. `half`: medio lado del plinto y del ábaco."""
    from luceros import brick
    warm = dict(warm=.30); S.solid('plinto', brick((x - half, y0 - .16, z - half), (x + half, y0 - .115, z + half), 'front left right top'), 100, **warm)
    S.solid('basa', lathe([(y0 - .115, half * .98), (y0 - .085, half * 1.02), (y0 - .055, half * .96), (y0 - .045, half * .86), (y0 - .028, half * .90), (y0 - .008, half * .92), (y0 + .004, half * .84)], (x, z)), 100, 50, **warm)
    S.carved('fuste', coarse, Round(r, x, z), tris, 125, .028, mask=np.ones(coarse.H.shape, bool), fine=fine, error=.010, warm=.22, dirt=.9); k = r + .012 if r > .16 else .172; C = capital(k, y1, cap); S.carved('capitel', C, Round(k, x, z), 520, 150, .012, mask=np.ones(C.H.shape, bool), **warm)
    q = k + .10; t = y1 + cap
    for a in (-45, 45):                                                                            # volutas de las esquinas
        from luceros import lathe as wheel
        G = wheel([(-.034, .001), (-.030, .052), (-.012, .066), (.012, .066), (.030, .052), (.034, .001)], 10, (0, 0, 0), 0, 2 * np.pi); P = G.reshape(-1, 3)[:, [1, 0, 2]] * np.array([1, 1, -1]); e = np.radians(a); P = np.stack([x + np.sin(e) * (q + P[:, 2]) + np.cos(e) * P[:, 0], t - .085 + P[:, 1], z + np.cos(e) * (q + P[:, 2]) - np.sin(e) * P[:, 0]], 1); T = grid(G)[1]; S.solid(f'voluta{a}', (P, T), 100, 60, **warm)
    b = half * 1.02; S.solid('abaco', run([(x - b, z - b), (x - b, z + b - .05), (x - b + .05, z + b), (x + b - .05, z + b), (x + b, z + b - .05), (x + b, z - b)], [(-.10, t - .012), (-.02, t), (0, t + .015), (0, t + .04), (.02, t + .05), (.02, top - .02), (-.12, top)]), 100, **warm)


# ---------- el fichero del juego ----------
def noble(S):
    """El marco de los balcones del piso noble: dintel, ménsulas de acanto, cornisa con resaltes y frontón curvo partido, con su palmeta."""
    from luceros import brick
    S.piece('noble', 0, 1.6, 7.2, 10.9, True); w = dict(warm=.22); S.solid('dintel', run([(0, 0), (.80, 0)], [(0, 9.10), (.07, 9.10), (.07, 9.18), (.09, 9.19), (.09, 9.28), (.12, 9.29), (.12, 9.36), (.15, 9.40), (.15, 9.44)]), 105, **w)
    top = [(0, .06), (.80, .06), (.80, .20), (.98, .20), (.98, 0)]; S.solid('friso', run(top, [(0, 9.42), (0, 9.62)]), 105, **w); S.solid('taco', brick((.77, 9.40, 0), (1.01, 9.46, .23), 'front left right bottom'), 105, **w)
    S.solid('cornisa', run(top, [(0, 9.60), (.03, 9.62), (.05, 9.66), (.13, 9.70), (.22, 9.73), (.24, 9.745), (.24, 9.80), (.28, 9.84), (.30, 9.88), (-.2, 9.90)]), 105, **w)
    S.carved('mensula', bracket(), Flat(.90, 9.02, .02), 420, 190, .008, back=-.02, **w); S.carved('costado', ear(), Flat(.82, 0, 0), 170, 130, .012, **w); r = 1.5; c = (0, 9.035); a0, a1 = np.degrees(np.arcsin(.49 / r)), np.degrees(np.arccos(.865 / r))
    S.solid('fronton', arch(c, r, a0, a1, 7, [(-.16, .04), (-.16, .34), (-.125, .36), (-.10, .40), (-.03, .46), (0, .50), (0, .04)]), 105, 30, **w); S.solid('corte', brick((.425, 9.89, .04), (.50, 10.40, .345), 'front left right'), 105, **w)
    x = np.linspace(.49, 1.02, 7); y = c[1] + np.sqrt((r - .15) ** 2 - x ** 2); S.solid('timpano', grid(np.array([np.stack([x, 0 * x + 9.89, 0 * x + .03], 1), np.stack([x, np.maximum(y, 9.90), 0 * x + .03], 1)])), 80, **w); S.carved('palmeta', palmette(), Flat(0, 0, .20, lambda y: .10 * step(10.0, 10.7, y)), 620, 185, .009, back=-.13, warm=.15)


def high(S):
    """El marco del piso alto: cornisa, y la talla que baja por los lados."""
    S.piece('alto', 0, 1.6, 15.3, 17.7, True); w = dict(warm=.20); S.solid('cornisa', run([(0, .04), (1.02, .04), (1.02, 0)], [(0, 17.05), (.04, 17.07), (.06, 17.13), (.16, 17.23), (.28, 17.35), (.30, 17.37), (.30, 17.46), (.32, 17.50), (-.1, 17.51)]), 95, **w)
    S.carved('dintel', lintel(), Flat(0, 0, .005), 640, 150, .011, **w)


def side(S):
    """Media portada pequeña, sin las columnas: las dos tienen las estrías hacia el mismo lado."""
    from luceros import brick
    S.piece('lateral', 0, 2.8, .7, 5.8, True, 100); w = dict(warm=.38, dirt=1.1); A = archivolt(); S.carved('rosca', A, Bent(1.40, 2.85, .09), 420, 170, .012, mask=np.ones(A.H.shape, bool), **w); E = spandrel(); a = np.hypot(E.X, E.Y - 2.85); S.carved('enjuta', E, Flat(0, 0, .05), 760, 180, .010, mask=(a > 1.55) & (E.X < 1.435) & (E.Y < 4.40), **w)
    G = side_frieze(); S.carved('friso', G, Flat(0, 0, .16), 760, 185, .009, mask=np.ones(G.H.shape, bool), **w); S.carved('palma', side_palm(), Flat(0, 0, .19, lambda y: .30 * step(4.92, 5.12, y)), 820, 200, .009, back=-.20, warm=.25)
    S.carved('flor', rosette(.17), Flat(1.63, 4.80, .485), 150, 150, .012, **w); S.carved('follaje', side_foliage(), Flat(1.86, 0, 0), 1500, 175, .010, warm=.32, dirt=1.15)


def middle(S):
    """Media portada grande, sin las columnas, que van aparte."""
    S.piece('central', 0, 3.6, .7, 6.3, True, 100); w = dict(warm=.40, dirt=1.15); G = great_frieze(); S.carved('friso', G, Flat(0, 0, .14), 1000, 175, .010, mask=np.ones(G.H.shape, bool), **w); S.carved('penacho', crest(), Flat(0, 0, .16, lambda y: .40 * step(5.10, 5.42, y)), 1700, 195, .009, back=-.22, warm=.28)
    J = jamb(); S.carved('jamba', J, Flat(1.45, 0, .05), 420, 120, .012, mask=np.ones(J.H.shape, bool), **w); S.carved('follaje', great_foliage(), Flat(2.60, 0, 0), 1800, 170, .010, warm=.34, dirt=1.15)
    for x in (1.83, 2.38): S.carved(f'flor{x}', rosette(.185), Flat(x, 5.16, .625), 170, 150, .012, **w)
    R, r = twisted(); S.piece('salomonica', -.5, .5, .7, 5.2, res=140); column(S, 0, 0, *SHAFT, .45, 4.95, r, R, R, 1000, .250)
    fine, coarse = helical(); S.piece('estriada', -.5, .5, .7, 4.8, res=140); column(S, 0, 0, 1.15, 3.95, .43, 4.46, .200, fine, coarse, 260, .265)


def leaves(S):
    """Los portones, por hojas, y las contraventanas."""
    from luceros import brick
    for name, w, h, a, tris in (('porton', 1.44, 4.42, None, 230), ('portoncillo', 1.21, 4.11, 1.26, 230), ('puerta', .95, 2.85, None, 200)):
        S.piece(name, 0, w, 0, h); R, K = door(w, h, a) if a is None else door(w, h, w); S.carved('hoja', K, Flat(), tris, 118 if name != 'puerta' else 95, .012, mask=R.mask, fine=R, error=.008, soft=lambda u, v: 0 * u, make=joinery)
    S.piece('contraventana', 0, .43, 0, 2.82); R = slats(); flat = Relief(0, .43, 0, 2.82, 100); flat.H[:] = .02
    S.carved('cara', flat, Flat(), 2, 175, .05, mask=np.ones(flat.H.shape, bool), fine=R, make=joinery, color=SHUTTER, old=.6)
    S.solid('canto', brick((0, 0, 0), (.43, 2.82, .02), 'left right top bottom'), 30, warm=0, dirt=0, tone=lambda c, *_: np.broadcast_to(SHUTTER * .7, c.shape).copy())


def rest(S):
    """El escudo, el recuerdo a Cervantes, la otra lápida, las pilastras y los remates de los campanarios."""
    S.piece('escudo', 0, 1.7, 10.2, 14.2, True, 100); E = arms(); white = lambda c, p, n, cloud, veil, pit: mix(c, MARBLE, .85 * step(1.04, .98, np.hypot(p[:, 0] / .56, (p[:, 1] - 12.70) / .70))); S.carved('talla', E, Flat(0, 0, 0), 3000, 165, .010, warm=.10, dirt=1.05, tone=white)
    S.piece('cervantes', -.9, .9, 2.5, 4.8); C = cervantes(); text = lambda c, p, n, cloud, veil, pit: mix(c, lin((120, 112, 100)), .55 * (((np.abs(p[:, 1] - 3.52) < .23) & (np.abs(p[:, 0]) < .46)) | ((np.abs(p[:, 1] - 2.97) < .13) & (np.abs(p[:, 0]) < .19))) * ((p[:, 1] / .082) % 1 > .52) * (noise(p[:, 0] * 46, np.floor(p[:, 1] / .082) * 7.7, 0 * p[:, 0], 421) > .40)); S.carved('lapida', C, Flat(), 620, 150, .012, soft=lambda u, v: 1. * ((v > 3.80) & (v < 4.56) & (np.abs(u) < .33)), marble=True, dirt=.5, tone=text)
    S.piece('lapida', -.7, .7, -.2, .9); T = tablet(); S.carved('marco', T, Flat(), 40, 130, .012, fine=T, soft=lambda u, v: 0 * u, marble=True, dirt=.45, tone=lambda c, p, n, cloud, veil, pit: mix(c, lin((128, 120, 108)), .5 * ((np.abs(p[:, 1] - .355) < .22) & (np.abs(p[:, 0]) < .36)) * ((p[:, 1] / .088) % 1 > .52) * (noise(p[:, 0] * 40, np.floor(p[:, 1] / .088) * 5.1, 0 * p[:, 0], 422) > .42)))
    S.piece('pilastra', -.4, .4, -.2, 3.2); P = flutes(); S.carved('fuste', P, Flat(0, 0, .05), 60, 95, .05, mask=np.ones(P.H.shape, bool), fine=P, soft=lambda u, v: 0 * u, warm=.35)
    S.piece('corbel', -.4, .4, -.2, .7); S.carved('hoja', bracket(), Flat(0, 0, .0), 300, 130, .010, warm=.30); S.piece('capitel', -.5, .5, -.2, .8); S.carved('hoja', tower_cap(), Flat(0, 0, .09), 170, 95, .022, warm=.18); S.piece('colgante', -.4, .4, -.2, .7); S.carved('hoja', pendant(), Flat(), 130, 95, .020, warm=.18)


def build(path, size=(2048, 1024), png=None):
    import time
    t0 = time.time(); S = Shop(); parts = [noble, high, side, middle, leaves, rest]
    for f in parts: f(S)
    S.close(); M = S.M; count, detail = {}, {}
    for c in M.charts: count[c['piece']] = count.get(c['piece'], 0) + len(c['T'])
    for c in M.charts: parts_ = c['name'].split(':')[0]; key = (S.names[c['piece']], parts_); detail[key] = detail.get(key, 0) + len(c['T'])
    print(' '.join(f'{a}.{b}={v}' for (a, b), v in detail.items() if v > 90)); print({S.names[k]: v for k, v in count.items()}, '|', len(M.charts), 'láminas |', round(time.time() - t0, 1), 's', flush=True); k = 1.
    for _ in range(60):                                                                            # todo a la misma escala, la mayor que quepa
        try: M.pack(*size, pad=3); break
        except SystemExit:
            k *= .975
            for c in M.charts: c['density'] *= .975
    print('escala', round(k, 3)); img = M.bake(); print('pintado', round(time.time() - t0, 1), 's', flush=True); M.write(path, img, quality=82, compress=True); print('piezas:', ', '.join(f'{n} {k}' for k, n in enumerate(S.names)))
    if png: img.save(png)
    return S


# ---------- comprobación rápida ----------
def pages(): return dict(lateral_follaje=side_foliage, gran_follaje=great_foliage, flor=lambda: rosette(.2), friso=side_frieze, palma=side_palm, enjuta=spandrel, rosca=archivolt, gran_friso=great_frieze, penacho=crest, jamba=jamb, palmeta=palmette, mensula=bracket, costado=ear, dintel=lintel, escudo=arms, cervantes=cervantes)


if __name__ == '__main__':
    import os, sys
    from bake import ROOT
    dest = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'public/world/monuments/ayuntamiento.glb'); build(dest, png=dest[:-4] + '.png' if len(sys.argv) > 1 else None)
