// Losslessly compress accessors; keep the full-precision positions and authored attributes.
import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const [input, output] = process.argv.slice(2);
if (!output) throw new Error('Usage: node tools/pack-glb.mjs input.glb output.glb');
await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
const file = readFileSync(input);
const jsonEnd = 20 + file.readUInt32LE(12);
const document = JSON.parse(file.toString('utf8', 20, jsonEnd));
const binary = file.subarray(jsonEnd + 8);

const components = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const bytes = { 5123: 2, 5125: 4, 5126: 4 };
const accessors = new Map(document.accessors.map((accessor) => [accessor.bufferView, accessor]));
const chunks = [];
let offset = 0;

for (const [index, view] of document.bufferViews.entries()) {
  const contents = binary.subarray(view.byteOffset, view.byteOffset + view.byteLength);
  const accessor = accessors.get(index);
  const padding = (4 - offset % 4) % 4;
  chunks.push(Buffer.alloc(padding));
  offset += padding;
  let encoded = contents;
  if (accessor) {
    const stride = components[accessor.type] * bytes[accessor.componentType];
    // INDICES preserves the original stream byte for byte, including triangle corner order.
    const mode = view.target === 34963 ? 'INDICES' : 'ATTRIBUTES';
    encoded = MeshoptEncoder.encodeGltfBuffer(contents, accessor.count, stride, mode);
    const decoded = new Uint8Array(contents.length);
    MeshoptDecoder.decodeGltfBuffer(decoded, accessor.count, stride, encoded, mode);
    if (!contents.equals(decoded)) throw new Error(`Compression changed accessor ${index}`);
    view.extensions = {
      EXT_meshopt_compression: {
        buffer: 0, byteOffset: offset, byteLength: encoded.length,
        byteStride: stride, count: accessor.count, mode,
      },
    };
    view.buffer = 1;
    if (view.target === 34962) view.byteStride = stride;
  } else {
    view.byteOffset = offset;
  }
  offset += encoded.length;
  chunks.push(encoded);
}

const fallbackSize = document.buffers[0].byteLength;
const binPadding = (4 - offset % 4) % 4;
chunks.push(Buffer.alloc(binPadding));
const binLength = offset + binPadding;
document.buffers = [
  { byteLength: binLength },
  { byteLength: fallbackSize, extensions: { EXT_meshopt_compression: { fallback: true } } },
];
document.extensionsUsed.push('EXT_meshopt_compression');
document.extensionsRequired.push('EXT_meshopt_compression');
const json = JSON.stringify(document);
const jsonBytes = Buffer.byteLength(json);
const jsonChunk = Buffer.from(json + ' '.repeat((4 - jsonBytes % 4) % 4));
const header = Buffer.alloc(20);
header.write('glTF');
header.writeUInt32LE(2, 4);
header.writeUInt32LE(28 + jsonChunk.length + binLength, 8);
header.writeUInt32LE(jsonChunk.length, 12);
header.write('JSON', 16);
const binHeader = Buffer.alloc(8);
binHeader.writeUInt32LE(binLength);
binHeader.write('BIN\0', 4);
writeFileSync(output, Buffer.concat([header, jsonChunk, binHeader, ...chunks]));
console.log(`GLB: ${(file.length / 2 ** 20).toFixed(1)} → ${((28 + jsonChunk.length + binLength) / 2 ** 20).toFixed(1)} MiB, accessors verified byte-for-byte`);
