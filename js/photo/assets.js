// Ressources scannées du mode photoréaliste (assets/photo, produites par tools/photo/assets.mjs).
//  - surfaces : couleur, normales et état de surface de toutes les matières, rangées en couches de textures ; une seule liaison par
//    carte et par shader, quel que soit le nombre de matières mélangées ;
//  - modèles : géométries quantifiées avec niveaux de détail.
// Une ressource absente ne bloque rien : la matière garde sa couleur moyenne, le modèle est ignoré.
import * as THREE from 'three';
import { uniformArray } from 'three/tsl';

const BASE = new URL('../../assets/photo/', import.meta.url);
// nom, côté d'une tuile (m), couleur moyenne linéaire (mesurée), creux du relief (m)
const SURF = [
  ['sable', 3.6, [0.323, 0.173, 0.085], 0.05], ['gravier', 3.2, [0.224, 0.172, 0.107], 0.08], ['terre', 3.0, [0.204, 0.113, 0.039], 0.06],
  ['craquele', 4.2, [0.234, 0.197, 0.145], 0.09], ['falaise', 11, [0.211, 0.091, 0.033], 0.55], ['roche', 7.5, [0.231, 0.145, 0.083], 0.35],
  ['tole', 2.6, [0.023, 0.05, 0.074], 0.01], ['rouille', 2.4, [0.105, 0.072, 0.054], 0.01], ['beton', 3.4, [0.078, 0.058, 0.037], 0.02],
];
export const LAYER = Object.fromEntries(SURF.map(([n], i) => [n, i]));
export const params = {
  scale: uniformArray(SURF.map((s) => s[1]), 'float'), mean: uniformArray(SURF.map((s) => new THREE.Vector3(...s[2])), 'vec3'),
  depth: uniformArray(SURF.map((s) => s[3]), 'float'), ready: uniformArray(SURF.map(() => 0), 'float'),
};

const array = (srgb) => {
  const t = new THREE.DataArrayTexture(new Uint8Array(4 * SURF.length).fill(128), 1, 1, SURF.length);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return setup(t);
};
function setup(t) {
  t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 16; t.needsUpdate = true;
  return t;
}
export const maps = { c: array(true), n: array(false), s: array(false) };

async function bitmap(path, size = 0) {
  const r = await fetch(new URL(path, BASE));
  if (!r.ok) throw new Error(`${r.status} ${path}`);
  const o = { colorSpaceConversion: 'none', premultiplyAlpha: 'none' };
  if (size) Object.assign(o, { resizeWidth: size, resizeHeight: size, resizeQuality: 'high' });
  return createImageBitmap(await r.blob(), o);
}

const jobs = [];
export const failures = [];
const track = (p, name) => { const q = p.catch((e) => { failures.push(name); console.warn(`Ressource absente : ${name} (${e.message})`); return null; }); jobs.push(q); return q; };
export async function assetsReady() { for (let n = -1; n !== jobs.length;) { n = jobs.length; await Promise.all(jobs); } }

// Charge toutes les surfaces. size : côté des couches (2048, 1024 ou 512 selon le niveau).
export function loadSurfaces(size) {
  const total = size * size * 4 * SURF.length, data = { c: new Uint8Array(total), n: new Uint8Array(total), s: new Uint8Array(total) };
  const cv = new OffscreenCanvas(size, size), cx = cv.getContext('2d', { willReadFrequently: true });
  const all = SURF.map(([name], i) => track((async () => {
    const im = await Promise.all(['c', 'n', 's'].map((k) => bitmap(`surfaces/${name}-${k}.webp`, size)));
    ['c', 'n', 's'].forEach((k, q) => { cx.drawImage(im[q], 0, 0); data[k].set(cx.getImageData(0, 0, size, size).data, i * size * size * 4); im[q].close(); });
    return i;
  })(), name));
  return Promise.all(all).then((ok) => {
    for (const k of ['c', 'n', 's']) {
      const t = maps[k];
      t.dispose();
      t.image = { data: data[k], width: size, height: size, depth: SURF.length };
      t.onUpdate = () => { t.image.data = null; t.onUpdate = null; };   // la carte graphique a sa copie : la mémoire vive est rendue
      t.needsUpdate = true;
    }
    for (const i of ok) if (i !== null) params.ready.array[i] = 1;
  });
}

// --- modèles
const texCache = new Map();
function modelTexture(base, kind, size) {
  const key = `${base}-${kind}`;
  if (texCache.has(key)) return texCache.get(key);
  const neutral = { c: [150, 120, 95, 255], n: [128, 128, 255, 255], s: [255, 210, 0, 255] }[kind];
  const t = new THREE.DataTexture(new Uint8Array(neutral), 1, 1);
  t.colorSpace = kind === 'c' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.needsUpdate = true;
  const swap = { value: t };
  texCache.set(key, swap);
  swap.done = track(bitmap(`models/${key}.webp`, size).then((im) => {
    const u = new THREE.Texture(im);
    Object.assign(u, { colorSpace: t.colorSpace, wrapS: t.wrapS, wrapT: t.wrapT, anisotropy: 8, flipY: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, needsUpdate: true });
    swap.value = u;
  }), key);
  return swap;
}

const modelCache = new Map();
// Renvoie [{ geometries: [niveau 0, 1, 2], mat: { alpha, maps: { c, n, s } }, box }] (une entrée par morceau du modèle), ou null.
export function loadModel(name, size = 1024) {
  if (!modelCache.has(name)) modelCache.set(name, track(readModel(name, size), name));
  return modelCache.get(name);
}
async function readModel(name, size) {
  const r = await fetch(new URL(`models/${name}.bin`, BASE));
  if (!r.ok) throw new Error(`${r.status} models/${name}.bin`);
  const buf = await r.arrayBuffer(), len = new DataView(buf).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len))), o = 4 + len;
  const mats = await Promise.all(head.materials.map(async (m) => {
    const t = { c: modelTexture(m.base, 'c', size), n: m.n ? modelTexture(m.base, 'n', size) : null, s: m.s ? modelTexture(m.base, 's', size) : null };
    await Promise.all(Object.values(t).map((q) => q && q.done));
    return { alpha: m.alpha, name: m.base, maps: { c: t.c.value, n: t.n && t.n.value, s: t.s && t.s.value } };
  }));
  return head.groups.map((g) => {
    const q = new Int16Array(buf, o + g.pos, g.count * 4), pos = new Float32Array(g.count * 3);
    for (let i = 0; i < g.count; i++) for (let k = 0; k < 3; k++) pos[i * 3 + k] = (q[i * 4 + k] / 32767) * g.half + g.center[k];
    const P = new THREE.BufferAttribute(pos, 3), N = new THREE.BufferAttribute(new Int8Array(buf, o + g.nor, g.count * 4), 4, true), U = new THREE.BufferAttribute(new Float32Array(buf, o + g.uv, g.count * 2), 2);
    const box = new THREE.Box3(new THREE.Vector3(...g.lo), new THREE.Vector3(...g.hi));
    const geometries = g.lods.map((l) => {
      const b = new THREE.BufferGeometry();
      b.setAttribute('position', P); b.setAttribute('normal', N); b.setAttribute('uv', U);
      b.setIndex(new THREE.BufferAttribute(new Uint32Array(buf, o + l.at, l.n), 1));
      b.boundingBox = box.clone(); b.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      return b;
    });
    return { name: g.name, geometries, mat: mats[g.mat], box };
  });
}
