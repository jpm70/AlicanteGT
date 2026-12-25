// Comprime vértices y triángulos con meshopt, como las zonas de la ciudad: bun compress.mjs entrada salida (formato en bake.py, Model.write)
import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptEncoder } from 'meshoptimizer';
const [src, dst] = process.argv.slice(2), b = readFileSync(src), nv = b.readUInt32LE(0), ni = b.readUInt32LE(4), strides = [8, 4, 4];
const buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.length); let o = 8;
const attrs = strides.map((s) => { const a = new Uint8Array(buf, o, nv * s); o += nv * s; return a; }), I = new Uint32Array(buf.slice(o, o + ni * 4));
await MeshoptEncoder.ready;
const [remap, count] = MeshoptEncoder.reorderMesh(I, true, true), out = [];                      // en el orden en que se usan: se comprimen y se dibujan mejor
attrs.forEach((a, k) => { const s = strides[k], q = new Uint8Array(count * s); for (let i = 0; i < nv; i++) if (remap[i] !== 0xffffffff) q.set(a.subarray(i * s, i * s + s), remap[i] * s); out.push(MeshoptEncoder.encodeGltfBuffer(q, count, s, 'ATTRIBUTES')); });
const wide = count > 65535 ? 4 : 2, ix = wide === 2 ? new Uint16Array(I) : I;
out.push(MeshoptEncoder.encodeGltfBuffer(new Uint8Array(ix.buffer, ix.byteOffset, ix.byteLength), ni, wide, 'TRIANGLES'));
writeFileSync(dst, Buffer.concat([Buffer.from(new Uint32Array([count, wide, ...out.map((x) => x.length)]).buffer), ...out]));
