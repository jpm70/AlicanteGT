"""De la figura al fichero del juego: aligera la malla, la reparte en láminas sobre una sola textura, pinta cada punto (color, sombra propia, suciedad) y escribe un .glb.
Una sola malla con una sola textura y normales suaves: es una clase de material que el juego ya tiene compilada, así que un monumento no alarga la carga."""
import io, json, os, struct, subprocess, tempfile
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))


def simplify(P, T, target, error=0.02):
    """Deja la malla en unos `target` triángulos conservando la forma (meshoptimizer, con bun)."""
    with tempfile.TemporaryDirectory() as d:
        a, b = os.path.join(d, 'a.bin'), os.path.join(d, 'b.bin')
        with open(a, 'wb') as f: f.write(struct.pack('<IIIf', len(P), len(T) * 3, target * 3, error)); f.write(P.astype('<f4').tobytes()); f.write(T.astype('<u4').tobytes())
        subprocess.run(['bun', os.path.join(HERE, 'simplify.mjs'), a, b], check=True, cwd=ROOT, shell=os.name == 'nt')
        T2 = np.fromfile(b, '<u4').reshape(-1, 3)
    used = np.unique(T2); m = np.full(len(P), -1, np.int64); m[used] = np.arange(len(used))
    return P[used], m[T2]


def layers(uv, depth, density, gap=0.012):
    """En qué capa va cada triángulo para que en ninguna se pisen: en la 0, los que se ven enteros desde fuera; en la 1, los que asoman al quitar esos… `uv` y `depth`, por esquina."""
    px = (uv - uv.reshape(-1, 2).min(0)) * density + 1; W, H = np.ceil(px.reshape(-1, 2).max(0)).astype(int) + 2; spots = []
    for (a, b, d), z in zip(px, depth):
        x0, y0 = np.floor(np.minimum(np.minimum(a, b), d)).astype(int); x1, y1 = np.ceil(np.maximum(np.maximum(a, b), d)).astype(int); det = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0])
        X, Y = np.meshgrid(np.arange(x0, x1) + .5, np.arange(y0, y1) + .5); det = det if abs(det) > 1e-9 else 1e9
        u = ((X - a[0]) * (d[1] - a[1]) - (Y - a[1]) * (d[0] - a[0])) / det; v = ((b[0] - a[0]) * (Y - a[1]) - (b[1] - a[1]) * (X - a[0])) / det; m = (u > 0) & (v > 0) & (u + v < 1)
        spots.append(((Y[m] - .5).astype(int) * W + (X[m] - .5).astype(int), z[0] + (z[1] - z[0]) * u[m] + (z[2] - z[0]) * v[m]))
    out, left, k = np.zeros(len(uv), int), np.arange(len(uv)), 0
    while len(left):
        top = np.full(W * H, -1e9)
        for i in left: np.maximum.at(top, *spots[i])
        under = np.array([len(spots[i][0]) > 0 and (top[spots[i][0]] - spots[i][1]).max() > gap for i in left])
        if under.all(): under[:] = False
        out[left[~under]] = k; left = left[under]; k += 1
    return out


def islands(T):
    """A qué trozo suelto pertenece cada triángulo."""
    label = np.arange(T.max() + 1)
    while True:
        low = label[T].min(1); new = label.copy(); np.minimum.at(new, T.ravel(), np.repeat(low, 3)); new = new[new]
        if (new == label).all(): return np.unique(label[T[:, 0]], return_inverse=True)[1]
        label = new


class Model:
    """Láminas (charts): cada una lleva sus triángulos, dónde cae cada vértice en metros de lámina y a cuántos píxeles por metro se pinta."""
    def __init__(self): self.charts = []

    def add(self, name, P, N, T, uv, density, paint, share=None, far=None):
        self.charts.append(dict(name=name, P=np.asarray(P, np.float64), N=np.asarray(N, np.float64), T=np.asarray(T, np.int64), uv=np.asarray(uv, np.float64), density=density, paint=paint, share=share, far=far))

    def split(self, name, P, N, T, key, project, density, paint, center=None, depth=None):
        """Reparte los triángulos de una malla en láminas: `key(centros, normales)` da el número de lámina de cada uno y `project(número, P, centros)` su sitio en ella.
        Si dos capas caen en el mismo punto de la lámina (la oreja y la sien), se pinta la más alejada de `center`, que es la que se ve.
        Con `depth(número, puntos)`, lo que sobresale cada punto en su lámina, cada capa va aparte y las dos salen bien pintadas."""
        C = P[T].mean(1); G = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); G /= np.linalg.norm(G, axis=1, keepdims=True) + 1e-12
        k = key(C, G)
        for c in np.unique(k):
            t = T[k == c]; corner = project(c, P[t].reshape(-1, 3), np.repeat(C[k == c], 3, 0))            # por esquina: un vértice puede caer en dos sitios (costura)
            q = np.concatenate([t.reshape(-1, 1).astype(np.float64), np.round(corner, 6)], 1)
            if depth:
                level = layers(corner.reshape(-1, 3, 2), depth(c, P[t].reshape(-1, 3)).reshape(-1, 3), density); part = np.zeros(len(t), int)
                for i in np.unique(level): part[level == i] = islands(t[level == i]) + part.max() + 1
                for i in np.unique(part):                                                               # lo que queda detrás se ve menos: con la mitad larga de detalle basta
                    w = np.repeat(part == i, 3); u, inv = np.unique(q[w], axis=0, return_inverse=True); v = u[:, 0].astype(np.int64); self.add(f'{name}{c}.{i}', P[v], N[v], inv.reshape(-1, 3), u[:, 1:], density * (.6 if level[part == i][0] else 1), paint)
                continue
            u, inv = np.unique(q, axis=0, return_inverse=True); v = u[:, 0].astype(np.int64)
            self.add(f'{name}{c}', P[v], N[v], inv.reshape(-1, 3), u[:, 1:], density[c] if isinstance(density, dict) else density, paint, far=None if center is None else np.linalg.norm(P[v] - center, axis=1))

    def pack(self, W, H, pad=4):
        """Coloca las láminas en la textura, de la más alta a la más baja."""
        own = [c for c in self.charts if not c['share']]
        for c in own:
            c['lo'] = c['uv'].min(0); s = (c['uv'].max(0) - c['lo']) * c['density']; c['w'], c['h'] = int(np.ceil(s[0])) + 2 * pad, int(np.ceil(s[1])) + 2 * pad
        sky = np.zeros(W, np.int64)                                                                     # hasta dónde está ocupada cada columna; cada lámina va donde quede más arriba
        for c in sorted(own, key=lambda c: (-c['h'], -c['w'])):
            top = np.lib.stride_tricks.sliding_window_view(sky, c['w']).max(1); x = int(top.argmin()); c['x'], c['y'] = x, int(top[x]); sky[x:x + c['w']] = c['y'] + c['h']
            if sky.max() > H: raise SystemExit(f"no cabe {c['name']} ({c['w']}x{c['h']}): llega a la fila {sky.max()} de {H}")
        self.W, self.H, self.pad = W, H, pad; print('textura: filas usadas', sky.max(), 'de', H, '| ocupado', round(sum(c['w'] * c['h'] for c in own) / W / H * 100), '%')
        byname = {c['name']: c for c in own}
        for c in self.charts:
            o = byname[c['share']] if c['share'] else c
            c['px'] = (c['uv'] - o['lo']) * o['density'] + pad + np.array([o['x'], o['y']])

    def raster(self):
        """Para cada píxel, qué punto de la figura le toca: posición, normal y lámina."""
        W, H = self.W, self.H; P = np.zeros((H, W, 3)); N = np.zeros((H, W, 3)); I = np.full((H, W), -1, np.int32); D = np.full((H, W), -1.0)
        for ci, c in enumerate(self.charts):
            if c['share']: continue
            for t in c['T']:
                a, b, d = c['px'][t]; det = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0])
                if abs(det) < 1e-9: continue
                x0, y0 = np.floor(np.minimum(np.minimum(a, b), d) - 1).astype(int); x1, y1 = np.ceil(np.maximum(np.maximum(a, b), d) + 1).astype(int)
                X, Y = np.meshgrid(np.arange(max(x0, 0), min(x1, W)) + 0.5, np.arange(max(y0, 0), min(y1, H)) + 0.5)
                u = ((X - a[0]) * (d[1] - a[1]) - (Y - a[1]) * (d[0] - a[0])) / det; v = ((b[0] - a[0]) * (Y - a[1]) - (b[1] - a[1]) * (X - a[0])) / det
                e = 0.75 / np.sqrt(abs(det)); m = (u > -e) & (v > -e) & (u + v < 1 + e)                       # algo por fuera, para no dejar rayas entre triángulos
                yy, xx = (Y[m] - 0.5).astype(int), (X[m] - 0.5).astype(int); u, v = np.clip(u[m], 0, 1)[:, None], np.clip(v[m], 0, 1)[:, None]
                strict = (u + v <= 1.0)[:, 0] | (I[yy, xx] < 0)
                if c['far'] is not None:
                    f = c['far'][t]; f = f[0] * (1 - u - v)[:, 0] + f[1] * u[:, 0] + f[2] * v[:, 0]; strict &= f > D[yy, xx] - 1e-3; D[yy[strict], xx[strict]] = f[strict]
                yy, xx, u, v = yy[strict], xx[strict], u[strict], v[strict]
                P[yy, xx] = c['P'][t[0]] * (1 - u - v) + c['P'][t[1]] * u + c['P'][t[2]] * v
                N[yy, xx] = c['N'][t[0]] * (1 - u - v) + c['N'][t[1]] * u + c['N'][t[2]] * v; I[yy, xx] = ci
        N /= np.linalg.norm(N, axis=2, keepdims=True) + 1e-9
        return P, N, I

    def bake(self, run=None):
        """Pinta cada píxel. `run(pintura, puntos, normales)`: para repartir el trabajo; si no se da, aquí mismo."""
        P, N, I = self.raster(); img = np.zeros((self.H, self.W, 3), np.float32)
        paints = {}
        for ci, c in enumerate(self.charts):
            if not c['share']: paints.setdefault(id(c['paint']), (c['paint'], []))[1].append(ci)
        for paint, ids in paints.values():
            m = np.isin(I, ids); p, n = P[m].astype(np.float32), N[m].astype(np.float32)
            out = run(paint, p, n) if run else np.concatenate([paint(p[i:i + 60000], n[i:i + 60000]) for i in range(0, len(p), 60000)])
            img[m] = out
        known = I >= 0                                                                                 # el borde de cada lámina se estira para que de lejos no entre el fondo
        for _ in range(self.pad * 3):
            acc = np.zeros_like(img); cnt = np.zeros(known.shape, np.float32)
            for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
                k = np.roll(known, (dy, dx), (0, 1)); acc += np.roll(img, (dy, dx), (0, 1)) * k[..., None]; cnt += k
            new = ~known & (cnt > 0); img[new] = acc[new] / cnt[new][:, None]; known |= new
        img[~known] = img[I >= 0].mean(0)
        return Image.fromarray(np.clip(img + 0.5, 0, 255).astype(np.uint8))

    def write(self, path, img, quality=86, roughness=0.8, extras=None, compress=False, turns=False):
        """Un .glb con posiciones en milésimas, normales de un byte y la textura dentro (webp). `compress`: además, con meshopt (para los modelos grandes).
        `turns`: el modelo es un cuarto que el juego repite girado (monuments.ts, `spread`); lo que no se repite son las láminas marcadas `once`.
        Una lámina con `piece` lleva ese número en la cuarta componente de la posición: el juego coloca cada pieza donde toca (carved.ts)."""
        P = np.concatenate([c['P'] for c in self.charts]); N = np.concatenate([c['N'] for c in self.charts]); uv = np.concatenate([c['px'] / [self.W, self.H] for c in self.charts])
        o = np.cumsum([0] + [len(c['P']) for c in self.charts]); T = np.concatenate([c['T'] + o[i] for i, c in enumerate(self.charts)])
        lo, hi = P.min(0), P.max(0); span = 0
        if turns: h = np.abs(P[:, [0, 2]]).max(); lo[[0, 2]], hi[[0, 2]] = -h, h
        s = float((hi - lo).max()) / (16383 if compress else 65535)
        if turns: span = int(np.ceil(2 * h / s)); lo[[0, 2]] = -span * s / 2                                 # el eje, justo en medio de la cuadrícula: al girar no hay redondeos
        q = np.zeros((len(P), 4), '<u2'); q[:, :3] = np.round((P - lo) / s); q[:, 3] = np.concatenate([np.full(len(c['P']), c.get('piece', int(turns and not c.get('once')))) for c in self.charts]); n = np.zeros((len(P), 4), 'i1'); n[:, :3] = np.round(N / np.linalg.norm(N, axis=1, keepdims=True) * 127)
        t = (np.round(np.clip(uv, 0, 1) * 4095) * 16 if compress else np.round(np.clip(uv, 0, 1) * 65535)).astype('<u2'); ix = T.astype('<u2' if len(P) < 65536 else '<u4').ravel()
        buf = io.BytesIO(); img.save(buf, 'WEBP', quality=quality, method=6)
        if compress: return self.write_packed(path, buf.getvalue(), q, n, t, ix, lo, s, roughness, span)
        views, blob = [], b''
        for data, stride, target in ((q.tobytes(), 8, 34962), (n.tobytes(), 4, 34962), (t.tobytes(), 4, 34962), (ix.tobytes(), 0, 34963), (buf.getvalue(), 0, 0)):
            v = {'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(data)}
            if stride: v['byteStride'] = stride
            if target: v['target'] = target
            views.append(v); blob += data + b'\0' * (-len(data) % 4)
        g = {'asset': {'version': '2.0', 'generator': 'tools/monuments'}, 'extensionsUsed': ['KHR_mesh_quantization', 'EXT_texture_webp'], 'extensionsRequired': ['KHR_mesh_quantization', 'EXT_texture_webp'],
             'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'mesh': 0, 'translation': lo.tolist(), 'scale': [s, s, s]}],
             'meshes': [{'primitives': [{'attributes': {'POSITION': 0, 'NORMAL': 1, 'TEXCOORD_0': 2}, 'indices': 3, 'material': 0}]}],
             'materials': [{'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}, 'metallicFactor': 0, 'roughnessFactor': roughness}}],
             'textures': [{'sampler': 0, 'extensions': {'EXT_texture_webp': {'source': 0}}}], 'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 33071, 'wrapT': 33071}],
             'images': [{'bufferView': 4, 'mimeType': 'image/webp'}],
             'accessors': [{'bufferView': 0, 'componentType': 5123, 'count': len(P), 'type': 'VEC3', 'min': q[:, :3].min(0).tolist(), 'max': q[:, :3].max(0).tolist()},
                           {'bufferView': 1, 'componentType': 5120, 'normalized': True, 'count': len(P), 'type': 'VEC3'}, {'bufferView': 2, 'componentType': 5123, 'normalized': True, 'count': len(P), 'type': 'VEC2'},
                           {'bufferView': 3, 'componentType': 5123 if ix.dtype == np.dtype('<u2') else 5125, 'count': len(ix), 'type': 'SCALAR'}],
             'bufferViews': views, 'buffers': [{'byteLength': len(blob)}]}
        if extras: g['scenes'][0]['extras'] = extras
        js = json.dumps(g, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, 'wb') as f: f.write(struct.pack('<III', 0x46546C67, 2, 28 + len(js) + len(blob)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(blob), 0x004E4942) + blob)
        print(os.path.relpath(path, ROOT), os.path.getsize(path) // 1024, 'KB |', len(T), 'triángulos', len(P), 'vértices | textura', len(buf.getvalue()) // 1024, 'KB')


    def write_packed(self, path, image, q, n, t, ix, lo, s, roughness, span=0):
        """Lo mismo, con vértices y triángulos comprimidos (EXT_meshopt_compression): el juego ya trae el descompresor, que es el de las zonas."""
        with tempfile.TemporaryDirectory() as d:
            a, b = os.path.join(d, 'a.bin'), os.path.join(d, 'b.bin')
            with open(a, 'wb') as f: f.write(struct.pack('<II', len(q), len(ix)) + q.tobytes() + n.tobytes() + t.tobytes() + ix.astype('<u4').tobytes())
            subprocess.run(['bun', os.path.join(HERE, 'compress.mjs'), a, b], check=True, cwd=ROOT, shell=os.name == 'nt')
            with open(b, 'rb') as f: r = f.read()
        count, wide, *sizes = struct.unpack('<6I', r[:24]); at = 24; views, blob, plain = [], b'', 0
        for size, stride, num, mode, target in zip(sizes, (8, 4, 4, wide), (count, count, count, len(ix)), ('ATTRIBUTES',) * 3 + ('TRIANGLES',), (34962,) * 3 + (34963,)):
            v = {'buffer': 1, 'byteOffset': plain, 'byteLength': num * stride, 'target': target, 'extensions': {'EXT_meshopt_compression': {'buffer': 0, 'byteOffset': len(blob), 'byteLength': size, 'byteStride': stride, 'mode': mode, 'count': num}}}
            if mode == 'ATTRIBUTES': v['byteStride'] = stride
            views.append(v); blob += r[at:at + size] + b'\0' * (-size % 4); at += size; plain += num * stride + (-(num * stride) % 4)
        views.append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(image)}); blob += image + b'\0' * (-len(image) % 4); ext = ['KHR_mesh_quantization', 'EXT_texture_webp', 'EXT_meshopt_compression']
        g = {'asset': {'version': '2.0', 'generator': 'tools/monuments'}, 'extensionsUsed': ext, 'extensionsRequired': ext, 'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'mesh': 0, 'translation': lo.tolist(), 'scale': [s, s, s]}],
             'meshes': [{'primitives': [{'attributes': {'POSITION': 0, 'NORMAL': 1, 'TEXCOORD_0': 2}, 'indices': 3, 'material': 0}]}],
             'materials': [{'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}, 'metallicFactor': 0, 'roughnessFactor': roughness}}],
             'textures': [{'sampler': 0, 'extensions': {'EXT_texture_webp': {'source': 0}}}], 'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 33071, 'wrapT': 33071}], 'images': [{'bufferView': 4, 'mimeType': 'image/webp'}],
             'accessors': [{'bufferView': 0, 'componentType': 5123, 'count': count, 'type': 'VEC3', 'min': q[:, :3].min(0).tolist(), 'max': q[:, :3].max(0).tolist()}, {'bufferView': 1, 'componentType': 5120, 'normalized': True, 'count': count, 'type': 'VEC3'},
                           {'bufferView': 2, 'componentType': 5123, 'normalized': True, 'count': count, 'type': 'VEC2'}, {'bufferView': 3, 'componentType': 5123 if wide == 2 else 5125, 'count': len(ix), 'type': 'SCALAR'}],
             'bufferViews': views, 'buffers': [{'byteLength': len(blob)}, {'byteLength': plain, 'extensions': {'EXT_meshopt_compression': {'fallback': True}}}]}
        if span: g['meshes'][0]['extras'] = {'span': span}
        js = json.dumps(g, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4); os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, 'wb') as f: f.write(struct.pack('<III', 0x46546C67, 2, 28 + len(js) + len(blob)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(blob), 0x004E4942) + blob)
        print(os.path.relpath(path, ROOT) if os.path.splitdrive(path)[0] == os.path.splitdrive(ROOT)[0] else path, os.path.getsize(path) // 1024, 'KB |', len(ix) // 3, 'triángulos', count, 'vértices | malla', sum(sizes) // 1024, 'KB, textura', len(image) // 1024, 'KB')


def bevel_box(lo, hi, b, top=None):
    """Caja con los cantos matados `b` (y el de arriba `top`), por caras: (nombre, vértices, normales, triángulos, (u, v) en metros). Sin cara de abajo."""
    t = b if top is None else top; x0, y0, z0 = lo; x1, y1, z1 = hi; out = []
    def face(name, q, uv): q = np.array(q, float); n = np.cross(q[1] - q[0], q[2] - q[0]); n /= np.linalg.norm(n); out.append((name, q, np.repeat(n[None], len(q), 0), np.array([[0, 1, 2], [0, 2, 3]] if len(q) == 4 else [[0, 1, 2]]), uv))
    X, Z = (x0 + b, x1 - b), (z0 + b, z1 - b); Y = y1 - t
    side = lambda q: [((p[0] if abs(ax) else p[2]), -p[1]) for p in q]
    for name, ax, q in (('front', 1, [(X[0], y0, z1), (X[1], y0, z1), (X[1], Y, z1), (X[0], Y, z1)]), ('back', 1, [(X[1], y0, z0), (X[0], y0, z0), (X[0], Y, z0), (X[1], Y, z0)]),
                        ('right', 0, [(x1, y0, Z[1]), (x1, y0, Z[0]), (x1, Y, Z[0]), (x1, Y, Z[1])]), ('left', 0, [(x0, y0, Z[0]), (x0, y0, Z[1]), (x0, Y, Z[1]), (x0, Y, Z[0])])):
        face(name, q, side(q))
    face('top', [(X[0] + t - b, y1, Z[1] - t + b), (X[1] - t + b, y1, Z[1] - t + b), (X[1] - t + b, y1, Z[0] + t - b), (X[0] + t - b, y1, Z[0] + t - b)], None)
    T = (X[0] + t - b, X[1] - t + b, Z[0] + t - b, Z[1] - t + b)
    face('edge', [(X[0], Y, z1), (X[1], Y, z1), (T[1], y1, T[3]), (T[0], y1, T[3])], None); face('edge', [(X[1], Y, z0), (X[0], Y, z0), (T[0], y1, T[2]), (T[1], y1, T[2])], None)
    face('edge', [(x1, Y, Z[1]), (x1, Y, Z[0]), (T[1], y1, T[2]), (T[1], y1, T[3])], None); face('edge', [(x0, Y, Z[0]), (x0, Y, Z[1]), (T[0], y1, T[3]), (T[0], y1, T[2])], None)
    for a, c in ((((X[1], z1), (x1, Z[1])), (T[1], T[3])), (((x1, Z[0]), (X[1], z0)), (T[1], T[2])), (((X[0], z0), (x0, Z[0])), (T[0], T[2])), (((x0, Z[1]), (X[0], z1)), (T[0], T[3]))):
        (ax_, az_), (bx_, bz_) = a
        face('edge', [(ax_, y0, az_), (bx_, y0, bz_), (bx_, Y, bz_), (ax_, Y, az_)], None); face('edge', [(ax_, Y, az_), (bx_, Y, bz_), (c[0], y1, c[1])], None)
    return out
