// Textures des couches PBR : deux texture arrays partagés par tous les matériaux (équivalent WebGL2 du rendu sans liaison).
//   tLayA : RVB albédo sRVB, A hauteur        tLayN : R, V normale, B rugosité, A occlusion
// Les couches sont chargées à la demande (seulement celles que le circuit utilise), transcodées dans un worker en ASTC,
// BC7 ou ETC2, puis copiées dans leur tranche. En attendant, ou si un fichier manque, la couche vaut sa moyenne : le jeu
// s'affiche tout de suite et n'attend jamais les textures.
import * as THREE from 'three';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { T } from '../tier.js';
import { LAYERS } from './layers.js';

const NAMES = Object.keys(LAYERS), COUNT = NAMES.length;
const url = (f) => new URL('../../../assets/textures/' + f, import.meta.url).href;

// Une couche côté shader : id = (tranche, chargée 0/1, répétitions par mètre, relief / taille de tuile),
// moy = albédo moyen linéaire + rugosité moyenne, phys = (métal de base, seuil peinture, seuil métal, hauteur moyenne).
// Ces vecteurs sont partagés : passer `chargée` à 1 met à jour tous les matériaux d'un coup.
export const LAYER = {};
for (const n of NAMES) {
  const L = LAYERS[n];
  LAYER[n] = {
    name: n, state: '', // '' | 'pending' | 'ready' | 'failed'
    id: new THREE.Vector4(L.i, 0, 1 / L.taille, L.amp / L.taille),
    moy: new THREE.Vector4(L.moy[0], L.moy[1], L.moy[2], L.rug),
    phys: new THREE.Vector4(L.metal[0], L.metal[1], L.metal[2], L.h),
  };
}

const neutral = (r, g, b, a) => { const t = new THREE.DataArrayTexture(new Uint8Array([r, g, b, a]), 1, 1, 1); t.needsUpdate = true; return t; };
const flat2D = (r, g, b, a) => { const t = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1); t.needsUpdate = true; return t; };
export const texUniforms = {
  tLayA: { value: neutral(128, 128, 128, 128) },
  tLayN: { value: neutral(128, 128, 210, 255) },
  tDecA: { value: flat2D(0, 0, 0, 0) },
  tDecN: { value: flat2D(128, 128, 220, 255) },
  tCloudShadow: { value: flat2D(255, 255, 255, 255) }, // remplacée par SKY : setCloudShadow(cloudShadowTexture)
};

let renderer = null, loader = null, size = '';
const sizeKey = () => T.texSize + (T.normalMaps ? 'n' : '');
const wanted = new Set();
const arrays = { a: null, n: null };
const pending = new Set();
const waiters = [];

function settle() {
  if (pending.size) return;
  for (const w of waiters.splice(0)) w();
}
function track(p) {
  pending.add(p);
  const done = () => { pending.delete(p); settle(); };
  p.then(done, done);
}

// À appeler une fois au démarrage. Résolue quand le transcodeur est prêt (ou a échoué : le jeu garde ses valeurs neutres).
export function preloadTextures(r) {
  if (renderer) return Promise.resolve(true);
  renderer = r;
  loader = new KTX2Loader().setTranscoderPath(new URL('../../../lib/libs/basis/', import.meta.url).href).setWorkerLimit(2).detectSupport(r);
  // perte de contexte (téléphones) : les tranches n'ont pas de copie en mémoire centrale, on les recharge
  r.domElement.addEventListener('webglcontextrestored', reload);
  const p = loader.init().then(() => true, (e) => { console.warn('Transcodeur de textures indisponible : ' + (e && e.message)); return false; });
  for (const n of wanted) load(n);
  return p;
}

// Promesse résolue quand toutes les couches demandées sont prêtes, au plus tard après `ms` millisecondes.
export function texturesReady(ms = 6000) {
  if (!pending.size) return Promise.resolve(true);
  return new Promise((res) => {
    const t = setTimeout(() => res(false), ms);
    waiters.push(() => { clearTimeout(t); res(true); });
  });
}

// Demande une couche ; renvoie sa description. Sans effet si elle est déjà là.
export function requestLayer(name) {
  const L = LAYER[name];
  if (!L) return null;
  if (size && size !== sizeKey()) reload(); // le palier a changé
  if (!wanted.has(name)) { wanted.add(name); if (renderer) load(name); }
  return L;
}

function reload() {
  for (const k of ['a', 'n']) { if (arrays[k]) arrays[k].tex.dispose(); arrays[k] = null; }
  for (const n of NAMES) { LAYER[n].id.y = 0; LAYER[n].state = ''; }
  size = '';
  for (const n of wanted) load(n);
}

function load(name) {
  const L = LAYER[name];
  if (L.state) return;
  size = sizeKey();
  const stamp = {};
  L.state = 'pending'; L.stamp = stamp;
  const files = [loader.loadAsync(url(`${name}.a.${T.texSize}.ktx2`))];
  if (T.normalMaps) files.push(loader.loadAsync(url(`${name}.n.512.ktx2`)));
  track(Promise.all(files).then(([a, n]) => {
    if (L.stamp !== stamp) return; // rechargé entre-temps à une autre taille
    store('a', a, L.id.x, THREE.SRGBColorSpace);
    if (n) store('n', n, L.id.x, THREE.NoColorSpace);
    L.id.y = 1; L.state = 'ready';
  }).catch((e) => {
    if (L.stamp !== stamp) return;
    L.state = 'failed';
    console.info(`Couche « ${name} » indisponible, valeurs moyennes conservées : ${(e && e.message) || e}`);
  }));
}

// Copie une texture transcodée dans sa tranche. La mémoire est réservée une fois pour toutes les couches (texStorage3D,
// données non fournies), puis chaque tranche est écrite directement : aucune copie ne reste en mémoire centrale.
function store(kind, src, index, colorSpace) {
  let A = arrays[kind];
  const w = src.image.width;
  if (!A || A.w !== w) {
    if (A) A.tex.dispose();
    const mips = src.mipmaps.map((m) => ({ data: null, width: m.width, height: m.height }));
    const tex = new THREE.CompressedArrayTexture(mips, w, w, COUNT, src.format, src.type);
    tex.colorSpace = colorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = Math.min(T.aniso, renderer.capabilities.getMaxAnisotropy());
    tex.source.dataReady = false;
    tex.needsUpdate = true;
    renderer.initTexture(tex);
    A = arrays[kind] = { tex, w, bytes: src.mipmaps.reduce((t, m) => t + m.data.byteLength, 0) * COUNT };
    texUniforms[kind === 'a' ? 'tLayA' : 'tLayN'].value = tex;
  }
  const gl = renderer.getContext();
  renderer.state.activeTexture(gl.TEXTURE0);
  renderer.state.bindTexture(gl.TEXTURE_2D_ARRAY, renderer.properties.get(A.tex).__webglTexture);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  const raw = src.format === THREE.RGBAFormat; // aucun format compressé disponible : RGBA8
  const fmt = raw ? gl.RGBA : compressedFormat(src.format, colorSpace);
  src.mipmaps.forEach((m, i) => {
    if (raw) gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, i, 0, 0, index, m.width, m.height, 1, fmt, gl.UNSIGNED_BYTE, m.data);
    else gl.compressedTexSubImage3D(gl.TEXTURE_2D_ARRAY, i, 0, 0, index, m.width, m.height, 1, fmt, m.data);
  });
  src.dispose();
}

// Même correspondance que WebGLUtils (non exporté par three) pour les formats produits par le transcodeur.
function compressedFormat(f, colorSpace) {
  const srgb = colorSpace === THREE.SRGBColorSpace, ext = (n) => renderer.extensions.get(n);
  if (f === THREE.RGBA_ASTC_4x4_Format) { const e = ext('WEBGL_compressed_texture_astc'); return srgb ? e.COMPRESSED_SRGB8_ALPHA8_ASTC_4x4_KHR : e.COMPRESSED_RGBA_ASTC_4x4_KHR; }
  if (f === THREE.RGBA_BPTC_Format) { const e = ext('EXT_texture_compression_bptc'); return srgb ? e.COMPRESSED_SRGB_ALPHA_BPTC_UNORM_EXT : e.COMPRESSED_RGBA_BPTC_UNORM_EXT; }
  if (f === THREE.RGBA_ETC2_EAC_Format) { const e = ext('WEBGL_compressed_texture_etc'); return srgb ? e.COMPRESSED_SRGB8_ALPHA8_ETC2_EAC : e.COMPRESSED_RGBA8_ETC2_EAC; }
  if (f === THREE.RGBA_S3TC_DXT5_Format) return srgb ? ext('WEBGL_compressed_texture_s3tc_srgb').COMPRESSED_SRGB_ALPHA_S3TC_DXT5_EXT : ext('WEBGL_compressed_texture_s3tc').COMPRESSED_RGBA_S3TC_DXT5_EXT;
  throw new Error('format de texture inattendu ' + f);
}

let decals = false;
// Atlas des décalcomanies (deux textures 1024 x 512), chargé au premier usage.
export function requestDecals() {
  if (decals || !loader) return;
  decals = true;
  const files = [loader.loadAsync(url('decals.a.ktx2'))];
  if (T.normalMaps) files.push(loader.loadAsync(url('decals.n.ktx2')));
  track(Promise.all(files).then(([a, n]) => {
    a.colorSpace = THREE.SRGBColorSpace; a.anisotropy = T.aniso; a.needsUpdate = true; texUniforms.tDecA.value = a;
    if (n) { n.colorSpace = THREE.NoColorSpace; n.anisotropy = T.aniso; n.needsUpdate = true; texUniforms.tDecN.value = n; }
  }).catch((e) => console.info('Décalcomanies indisponibles : ' + ((e && e.message) || e))));
}

// Mesures : mémoire GPU réservée (octets), format, couches prêtes.
export function textureStats() {
  const o = { size, bytes: 0, format: [], ready: [], failed: [] };
  for (const k of ['a', 'n']) if (arrays[k]) { o.bytes += arrays[k].bytes; o.format.push(arrays[k].tex.format); }
  for (const n of NAMES) { if (LAYER[n].state === 'ready') o.ready.push(n); if (LAYER[n].state === 'failed') o.failed.push(n); }
  return o;
}
