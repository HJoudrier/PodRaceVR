// Fusionne des KTX2 UASTC (un par niveau de mipmap, sans supercompression) en un KTX2 unique supercompressé en zstd.
// Usage : node assembler.mjs SORTIE.ktx2 niveau0.ktx2 niveau1.ktx2 ...
import fs from 'node:fs';
import zlib from 'node:zlib';
const [, , sortie, ...entrees] = process.argv;
const f = entrees.map((p) => fs.readFileSync(p));
const niv = f.map((b) => {
  if (b.readUInt32LE(44) !== 0) throw new Error('supercompression inattendue');
  const o = Number(b.readBigUInt64LE(80)), l = Number(b.readBigUInt64LE(88));
  return b.subarray(o, o + l);
});
const tete = Buffer.from(f[0].subarray(0, 80));
const dfd = Buffer.from(f[0].subarray(f[0].readUInt32LE(48), f[0].readUInt32LE(48) + f[0].readUInt32LE(52)));
dfd.writeUInt32LE(0, 20); // bytesPlane0..3 = 0 : obligatoire pour des données supercompressées
tete.writeUInt32LE(niv.length, 40);
tete.writeUInt32LE(2, 44); // zstd
const index = Buffer.alloc(24 * niv.length);
const debut = 80 + index.length;
tete.writeUInt32LE(debut, 48); tete.writeUInt32LE(dfd.length, 52);
tete.fill(0, 56, 80); // ni paires clé/valeur, ni données globales
let pos = debut + dfd.length;
const morceaux = [];
// les plus petits niveaux d'abord, comme le demande la spécification
for (let i = niv.length - 1; i >= 0; i--) {
  const z = zlib.zstdCompressSync(niv[i], { params: { [zlib.constants.ZSTD_c_compressionLevel]: 19 } });
  index.writeBigUInt64LE(BigInt(pos), 24 * i);
  index.writeBigUInt64LE(BigInt(z.length), 24 * i + 8);
  index.writeBigUInt64LE(BigInt(niv[i].length), 24 * i + 16);
  morceaux.push(z); pos += z.length;
}
fs.writeFileSync(sortie, Buffer.concat([tete, index, dfd, ...morceaux]));
