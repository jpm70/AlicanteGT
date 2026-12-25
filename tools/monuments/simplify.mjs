// Aligera una malla con meshoptimizer: bun simplify.mjs entrada salida (formato en bake.py, simplify)
import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';
const [src, dst] = process.argv.slice(2), b = readFileSync(src), nv = b.readUInt32LE(0), ni = b.readUInt32LE(4), target = b.readUInt32LE(8), error = b.readFloatLE(12);
const buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.length), P = new Float32Array(buf, 16, nv * 3), I = new Uint32Array(buf, 16 + nv * 12, ni);
await MeshoptSimplifier.ready;
const [out, err] = MeshoptSimplifier.simplify(I, P, 3, target, error, []);
writeFileSync(dst, new Uint8Array(out.buffer, out.byteOffset, out.byteLength));
console.log(`malla: ${ni / 3} -> ${out.length / 3} triángulos (desvío ${(err * 100).toFixed(2)} %)`);
