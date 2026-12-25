// Télécharge les surfaces et modèles scannés du mode photoréaliste (Poly Haven, CC0), les allège et les range dans assets/photo/.
//   npm i --no-save sharp meshoptimizer   (une fois, dans un dossier de travail : PHOTO_MODULES=/chemin/node_modules/)
//   node tools/photo/assets.mjs [noms...]
//
// surfaces/<nom>-{c,n,s}.webp   c : couleur ; n : normales (OpenGL) ; s : R occlusion, G rugosité, B hauteur (métal : manifeste)
// models/<nom>.bin              en-tête JSON (taille sur 4 octets), puis tampons : position i16x3+1, normale i8x4, uv f32x2, index u32 par niveau
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
const req = createRequire(process.env.PHOTO_MODULES || import.meta.url);
const sharp = req('sharp'), { MeshoptSimplifier, MeshoptEncoder } = req('meshoptimizer');
const HERE = import.meta.dirname, OUT = path.resolve(HERE, '../../assets/photo');
const M = JSON.parse(fs.readFileSync(path.join(HERE, 'manifest.json'))), only = process.argv.slice(2);
const cache = process.env.PHOTO_CACHE || '/tmp/photo-cache';
for (const d of [cache, path.join(OUT, 'surfaces'), path.join(OUT, 'models')]) fs.mkdirSync(d, { recursive: true });
await MeshoptSimplifier.ready; await MeshoptEncoder.ready;

async function get(url) {
  const f = path.join(cache, url.replace(/[^\w.]+/g, '_'));
  if (fs.existsSync(f)) return fs.readFileSync(f);
  for (let k = 0; ; k++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': 'asset-fetch/1.0' } });
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      const b = Buffer.from(await r.arrayBuffer()); fs.writeFileSync(f, b); return b;
    } catch (e) { if (k === 3) throw e; await new Promise((s) => setTimeout(s, 1500 * 2 ** k)); }
  }
}
const files = async (id) => JSON.parse(await get(`https://api.polyhaven.com/files/${id}`));
const info = async (id) => JSON.parse(await get(`https://api.polyhaven.com/info/${id}`));
const gray = async (b, size) => sharp(b).resize(size, size).greyscale().raw().toBuffer();

async function pack(ao, rough, third, size, out) {
  const [a, r, h] = [await gray(ao, size), await gray(rough, size), third ? await gray(third, size) : Buffer.alloc(size * size, 0)];
  const px = Buffer.alloc(size * size * 3);
  for (let i = 0; i < size * size; i++) { px[i * 3] = a[i]; px[i * 3 + 1] = r[i]; px[i * 3 + 2] = h[i]; }
  await sharp(px, { raw: { width: size, height: size, channels: 3 } }).webp({ quality: 88 }).toFile(out);
}

async function surface(name, { id, size }) {
  const f = await files(id), res = size > 1024 ? '2k' : '1k', o = (s) => path.join(OUT, 'surfaces', `${name}-${s}.webp`);
  const pick = (k) => f[k]?.[res]?.jpg?.url ?? f[k]?.[res]?.png?.url;
  const [c, n, ao, r, h] = await Promise.all(['Diffuse', 'nor_gl', 'AO', 'Rough', 'Displacement'].map((k) => get(pick(k))));
  await sharp(c).resize(size, size).webp({ quality: 86 }).toFile(o('c'));
  await sharp(n).resize(size, size).webp({ quality: 92, smartSubsample: true }).toFile(o('n'));
  await pack(ao, r, h, size, o('s'));
}

const CT = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }, NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
async function model(name, { id, tris }) {
  const f = await files(id), k = f.gltf['1k'] ? '1k' : '2k', e = f.gltf[k].gltf, g = JSON.parse(await get(e.url)), inc = e.include;
  const url = (uri) => inc[decodeURIComponent(uri)].url, bins = await Promise.all(g.buffers.map((b) => get(url(b.uri))));
  const acc = (i) => {
    const a = g.accessors[i], v = g.bufferViews[a.bufferView], T = CT[a.componentType], n = NC[a.type], st = v.byteStride || n * T.BYTES_PER_ELEMENT, src = bins[v.buffer], o = (v.byteOffset || 0) + (a.byteOffset || 0);
    const out = new T(a.count * n), dv = new T(1), u8 = new Uint8Array(dv.buffer);
    for (let q = 0; q < a.count; q++) for (let c = 0; c < n; c++) { const p = o + q * st + c * T.BYTES_PER_ELEMENT; for (let b = 0; b < u8.length; b++) u8[b] = src[p + b]; out[q * n + c] = dv[0]; }
    return out;
  };
  // niveau 0 seulement : les autres sont recalculés ici ; les variantes d'un lot sont gardées comme sous-modèles
  const root = g.scenes[g.scene || 0].nodes, parts = [], mats = [];
  const visit = (ni, off) => {
    const nd = g.nodes[ni], t = nd.translation || [0, 0, 0], s = nd.scale || [1, 1, 1], q = nd.rotation || [0, 0, 0, 1];
    if (/lod[1-9]/i.test(nd.name || '')) return;
    if (nd.mesh !== undefined) for (const p of g.meshes[nd.mesh].primitives) parts.push({ name: nd.name, p, t: [off[0] + t[0], off[1] + t[1], off[2] + t[2]], s, q });
    for (const c of nd.children || []) visit(c, [off[0] + t[0], off[1] + t[1], off[2] + t[2]]);
  };
  root.forEach((n) => visit(n, [0, 0, 0]));
  const rot = (q, x, y, z) => { const [a, b, c, w] = q, tx = 2 * (b * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - b * x); return [x + w * tx + b * tz - c * ty, y + w * ty + c * tx - a * tz, z + w * tz + a * ty - b * tx]; };
  const total = parts.reduce((s, { p }) => s + g.accessors[p.indices].count / 3, 0), chunks = [], head = { id, groups: [], materials: [] };
  let at = 0; const put = (arr) => { const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength), o = at; chunks.push(b); at += b.length; if (at % 4) { chunks.push(Buffer.alloc(4 - (at % 4))); at += 4 - (at % 4); } return o; };
  for (const { name: nn, p, t, s, q } of parts) {
    const P0 = acc(p.attributes.POSITION), N0 = acc(p.attributes.NORMAL), U = acc(p.attributes.TEXCOORD_0), I = Uint32Array.from(acc(p.indices)), n = P0.length / 3;
    const P = new Float32Array(n * 3), N = new Float32Array(n * 3), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let i = 0; i < n; i++) {
      const a = rot(q, P0[i * 3] * s[0], P0[i * 3 + 1] * s[1], P0[i * 3 + 2] * s[2]), b = rot(q, N0[i * 3], N0[i * 3 + 1], N0[i * 3 + 2]);
      for (let c = 0; c < 3; c++) { P[i * 3 + c] = a[c] + t[c]; N[i * 3 + c] = b[c]; lo[c] = Math.min(lo[c], P[i * 3 + c]); hi[c] = Math.max(hi[c], P[i * 3 + c]); }
    }
    const share = I.length / 3 / total;
    const lods = tris.map((T) => {
      const want = Math.min(I.length, Math.max(36, Math.round(T * share) * 3));
      let [idx] = MeshoptSimplifier.simplify(I, P, 3, want, 1, ['LockBorder'].slice(1));
      if (idx.length > want * 1.6) [idx] = MeshoptSimplifier.simplifySloppy(I, P, 3, null, want, 1); // feuillages : beaucoup de petits morceaux
      return Uint32Array.from(idx);
    });
    // sommets utiles au niveau le plus fin et suivants, réordonnés
    const used = new Set(); for (const l of lods) for (const i of l) used.add(i);
    const map = new Map([...used].map((v, i) => [v, i])), c = lo.map((v, k2) => (v + hi[k2]) / 2), h = Math.max(...hi.map((v, k2) => v - lo[k2])) / 2 || 1;
    const ps = new Int16Array(map.size * 4), ns = new Int8Array(map.size * 4), uv = new Float32Array(map.size * 2);
    for (const [o, i] of map) {
      for (let k2 = 0; k2 < 3; k2++) { ps[i * 4 + k2] = Math.round(((P[o * 3 + k2] - c[k2]) / h) * 32767); ns[i * 4 + k2] = Math.round(Math.max(-1, Math.min(1, N[o * 3 + k2])) * 127); }
      uv[i * 2] = U[o * 2]; uv[i * 2 + 1] = U[o * 2 + 1];
    }
    const mi = p.material ?? 0; if (!mats.includes(mi)) mats.push(mi);
    head.groups.push({ name: nn, mat: mats.indexOf(mi), center: c, half: h, lo, hi, count: map.size, pos: put(ps), nor: put(ns), uv: put(uv), lods: lods.map((l) => { const r = Uint32Array.from(l, (v) => map.get(v)); return { at: put(r), n: r.length }; }) });
  }
  for (const mi of mats) {
    const m = g.materials[mi], pb = m.pbrMetallicRoughness || {}, img = (tx) => (tx ? get(url(g.images[g.textures[tx.index].source].uri)) : null), base = `${name}-${mats.indexOf(mi)}`;
    const file = (s2) => path.join(OUT, 'models', `${base}-${s2}.webp`), cut = m.alphaMode && m.alphaMode !== 'OPAQUE';
    const col = await img(pb.baseColorTexture), nor = await img(m.normalTexture), arm = await img(pb.metallicRoughnessTexture || m.occlusionTexture);
    await sharp(col).resize(1024, 1024).webp({ quality: 86, alphaQuality: 80 }).toFile(file('c'));
    if (nor) await sharp(nor).resize(1024, 1024).webp({ quality: 90 }).toFile(file('n'));
    if (arm) await sharp(arm).resize(1024, 1024).removeAlpha().webp({ quality: 84 }).toFile(file('s'));
    head.materials.push({ base, alpha: !!cut, double: !!m.doubleSided, n: !!nor, s: !!arm });
  }
  let js = Buffer.from(JSON.stringify(head)); js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 32)]);
  const len = Buffer.alloc(4); len.writeUInt32LE(js.length);
  fs.writeFileSync(path.join(OUT, 'models', `${name}.bin`), Buffer.concat([len, js, ...chunks]));
  console.log(name, id, 'groupes', head.groups.length, 'matières', mats.length, 'tris', tris.map((_, l) => Math.round(head.groups.reduce((s2, x) => s2 + x.lods[l].n / 3, 0))).join('/'), `${(at / 1e6).toFixed(1)} Mo`);
}

const rows = [];
for (const [kind, fn] of [['surfaces', surface], ['models', model]]) for (const [n, d] of Object.entries(M[kind])) {
  const i = await info(d.id); rows.push(`| ${n} | [${i.name}](https://polyhaven.com/a/${d.id}) | ${Object.keys(i.authors).join(', ')} | CC0 |`);
  if (!only.length || only.includes(n)) { await fn(n, d); if (kind === 'surfaces') console.log(n, d.id); }
}
fs.writeFileSync(path.join(OUT, 'SOURCES.md'), `# Ressources scannées\n\nToutes viennent de Poly Haven, sous licence [CC0](https://polyhaven.com/license) (domaine public). Modifiées par \`tools/photo/assets.mjs\` :\nréduction, recompression, niveaux de détail.\n\n| Nom | Source | Auteurs | Licence |\n|---|---|---|---|\n${rows.join('\n')}\n`);
