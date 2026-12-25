// Géométries des glisseurs : assemblage par modèle et par niveau de détail, squelette, fragments d'explosion. Tout est mis en cache :
// une géométrie n'est construite qu'une fois (dispose() reste sûr : three renvoie simplement les tampons au rendu suivant).
import * as THREE from 'three';
import { PODS } from '../../config.js';
import { Kit } from './meshkit.js';
import { ENGINES, buildEngine, turbineY, hingeZ } from './podEngine.js';
import { buildNacelle, buildCables, buildPilot, RIG, POLE, solveElbow, wristRest, DASH } from './podBody.js';

export const E = { engineZ: -7.2, cockpitZ: 3.6, engineY: 0.15 };

// Os : tout est rigide sauf les câbles, les manches, le buste et l'écharpe. Moins de 64 os = texture 16 x 16.
const NAMES = ['cab', 'engL', 'engR', 'fanL0', 'fanL1', 'fanR0', 'fanR1', 'flapHL', 'flapHR', 'flapVL', 'flapVR', 'panAL', 'panAR', 'panBL', 'panBR',
  'finL', 'finR', 'cableL', 'cableR', 'leverL', 'leverR', 'needle0', 'needle1', 'rudder', 'chest', 'head', 'upperL', 'upperR', 'foreL', 'foreR', 'handL', 'handR',
  ...Array.from({ length: RIG.scarfN }, (_, i) => 'scarf' + i)];
export const BONE = Object.fromEntries(NAMES.map((n, i) => [n, i]));
export const BONE_COUNT = NAMES.length;
const B = {
  ...BONE, eng: [BONE.engL, BONE.engR], cable: [BONE.cableL, BONE.cableR], upper: [BONE.upperL, BONE.upperR], fore: [BONE.foreL, BONE.foreR],
  hand: [BONE.handL, BONE.handR], scarf: Array.from({ length: RIG.scarfN }, (_, i) => BONE['scarf' + i]),
};

function palette(look, number) {
  const c = new THREE.Color(look.c1), tint = (hex, k) => new THREE.Color(hex).lerp(new THREE.Color(0x000000), k).getHex();
  const suit = new THREE.Color(0x8a6f4e).lerp(c, 0.18).getHex();
  return {
    number,
    paint1: [look.c1, 0.36, 0], paint2: [look.c2, 0.4, 0], dark: [look.c3, 0.55, 0.55], lip: [0xb9bcc2, 0.22, 1], spinner: [0xa8abb2, 0.25, 1],
    blade: [0x8c9098, 0.3, 1], steel: [0x8f9299, 0.36, 1], core: [0x4c4d52, 0.44, 1], copper: [0xb4683c, 0.34, 1], brass: [0xb48c48, 0.33, 1], gold: [0xe0b050, 0.24, 1],
    hose: [0x1a1a1b, 0.62, 0], burnt: [0x6a5a54, 0.42, 1], heat: [0xdcd4cc, 0.75, 1, 1], ceramic: [0xe9e2d2, 0.3, 0], inner: [tint(look.c3, 0.2), 0.7, 0.1],
    panel: [0x26272a, 0.5, 0.3], leather: [0x4b2a19, 0.55, 0], red: [0xb01a10, 0.35, 0], grip: [0x1b1310, 0.6, 0], webbing: [tint(look.c2, 0.25), 0.8, 0],
    suit: [suit, 0.8, 0], suit2: [tint(look.c3, 0.1), 0.6, 0], glove: [0x35221a, 0.55, 0], skin: [0xb98563, 0.55, 0], mask: [0x2c2320, 0.65, 0],
    helmet: [look.c1, 0.3, 0], lens: [0x2a1c10, 0.06, 0.9], scarf: [look.c2, 0.85, 0],
  };
}

// Glisseur d'origine : reconnu par son objet `look`. Glisseur composé (carrière) : engineId et finId désignent les modèles dont viennent
// les pièces, mods = { engine, cockpit, hull } vaut -1 (allégé), 0 ou 1 (renforcé), les couleurs sont libres.
const index = (look) => Math.max(0, PODS.findIndex((p) => (look.engineId ? p.id === look.engineId : p.look === look)));
const keyOf = (look) => (look.engineId ? [look.engineId, look.finId, look.cockpit, look.c1, look.c2, look.c3, ...Object.values(look.mods || {})].join('_') : index(look));
export function designOf(look) {
  const D = ENGINES[PODS[index(look)].id];
  if (!look.engineId) return D;
  const k = look.mods?.engine || 0, out = { ...D, fins: (ENGINES[look.finId] || D).fins };
  if (k > 0) out.extras = [...new Set([...D.extras, 'armor', 'bullbar'])];
  if (k < 0) {
    // capots retirés, mécanique à nu, un seul grand aileron
    Object.assign(out, { petals: [], stripe: false, open: [D.open[0] - 0.07, D.open[1] + 0.05], extras: D.extras.filter((x) => !['armor', 'bullbar', 'radiator', 'stakes'].includes(x)) });
    out.fins = out.fins.filter((f, i) => i === 0 || f.flap);
  }
  return out;
}

const cache = new Map();
const memo = (k, fn) => { if (!cache.has(k)) cache.set(k, fn()); return cache.get(k); };
export const cacheSize = () => cache.size;
// Les glisseurs composés changent de couleur à volonté : on ne garde que les derniers utilisés.
const KEEP = 14, recent = [];
function keep(look) {
  const k = keyOf(look);
  if (!look.engineId || recent[0] === k) return k;
  const i = recent.indexOf(k);
  if (i >= 0) recent.splice(i, 1);
  recent.unshift(k);
  if (recent.length > KEEP) { const old = recent.pop(); for (const c of cache.keys()) if (c.startsWith(old + '|')) cache.delete(c); }
  return k;
}

// Niveaux : 0 lointain, 1 adversaire proche, 2 joueur (VR, mobile), 3 joueur (ordinateur). player : habitacle complet, pilote à part.
export function podGeometry(look, d, player) {
  const i = index(look);
  return memo(`${keep(look)}|${d}|${player ? 1 : 0}`, () => {
    const K = new Kit(d), P = palette(look, i), D = designOf(look);
    for (const s of [-1, 1]) {
      const n = s < 0 ? 'L' : 'R';
      K.push().move((s * look.spacing) / 2, E.engineY, E.engineZ).scale(s, 1, 1);
      buildEngine(K, look, D, { eng: BONE['eng' + n], fan: [BONE['fan' + n + '0'], BONE['fan' + n + '1']], flapH: BONE['flapH' + n], flapV: BONE['flapV' + n], panA: BONE['panA' + n], panB: BONE['panB' + n], finT: BONE['fin' + n] }, d, P);
      K.pop();
    }
    buildCables(K, look, B, d, P, E);
    K.push().move(0, 0, E.cockpitZ);
    buildNacelle(K, look, B, d, P, player);
    if (!player) buildPilot(K, look, B, d, P, 'body');
    K.pop();
    return K.build();
  });
}
export function pilotGeometry(look, d, what) {
  const i = index(look);
  return memo(`${keep(look)}|${d}|${what}`, () => {
    const K = new Kit(d);
    K.push().move(0, 0, E.cockpitZ);
    buildPilot(K, look, B, d, palette(look, i), what);
    return K.build();
  });
}

// Pose de repos de chaque os, dans le repère du glisseur : { p, q }.
const basis = (a, b, up, m = new THREE.Matrix4()) => {
  const z = new THREE.Vector3().subVectors(b, a).normalize(), x = new THREE.Vector3().crossVectors(up, z).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(m.makeBasis(x, new THREE.Vector3().crossVectors(z, x), z));
};
export function restPose(look) {
  return memo(keep(look) + '|rest', () => {
    const D = designOf(look), R = {}, V = (x, y, z) => new THREE.Vector3(x, y, z), Z = E.cockpitZ;
    const set = (n, p, q = new THREE.Quaternion()) => { R[n] = { p, q }; };
    set('cab', V(0, 0, Z));
    const ys = turbineY(look);
    for (const s of [-1, 1]) {
      const n = s < 0 ? 'L' : 'R', x = (s * look.spacing) / 2, y = E.engineY, z = E.engineZ;
      set('eng' + n, V(x, y, z));
      for (let k = 0; k < 2; k++) set('fan' + n + k, V(x, y + (ys[k] || 0), z));
      set('flapH' + n, V(x, y, z + hingeZ(look, D, 'H'))); set('flapV' + n, V(x, y, z + hingeZ(look, D, 'V')));
      for (const p of ['panA', 'panB', 'fin']) set(p + n, V(x, y, z));
      set('cable' + n, V(x * 0.6, 0, -1.9));
      set('lever' + n, V(s * RIG.lever.x, RIG.lever.y, Z + RIG.lever.z));
      const sh = V(s * RIG.shoulder.x, RIG.shoulder.y, RIG.shoulder.z), wr = wristRest(s), pole = POLE(s), el = solveElbow(sh, wr, pole, RIG.upper, RIG.fore, V(0, 0, 0));
      set('upper' + n, sh.clone().setZ(sh.z + Z), basis(sh, el, pole)); set('fore' + n, el.clone().setZ(el.z + Z), basis(el, wr, pole));
      set('hand' + n, V(s * RIG.lever.x, RIG.grip, Z + RIG.lever.z));
    }
    const tilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(DASH.tilt, 0, 0));
    for (const [n, x] of [['needle0', -0.565], ['needle1', 0.565]]) set(n, V(x, 0.10, -0.004).applyQuaternion(tilt).add(V(0, DASH.y, DASH.z + Z)), tilt.clone());
    set('rudder', V(0, 0.42, Z + 1.28 + 0.66 * 0.75));
    set('chest', RIG.chest.clone().setZ(RIG.chest.z + Z)); set('head', RIG.head.clone().setZ(RIG.head.z + Z));
    for (let i = 0; i < RIG.scarfN; i++) set('scarf' + i, V(RIG.scarf.x, RIG.scarf.y, Z + RIG.scarf.z + i * RIG.scarfStep));
    const inv = NAMES.map((n) => new THREE.Matrix4().compose(R[n].p, R[n].q, new THREE.Vector3(1, 1, 1)).invert());
    return { bones: R, inv, names: NAMES };
  });
}

// Épave pré-fracturée : chaque triangle du modèle proche rejoint la cellule de Voronoï de la graine la plus voisine ;
// une cellule = un os = un corps rigide. Un seul appel de rendu pour toute l'explosion, avec les vraies pièces peintes.
export const SHARDS = 30;
export function wreckGeometry(look) {
  return memo(keep(look) + '|wreck', () => {
    const src = podGeometry(look, 1, false), P = src.attributes.position.array, I = src.index.array, nT = I.length / 3;
    const cx = new Float32Array(nT * 3);
    for (let t = 0; t < nT; t++) for (let k = 0; k < 3; k++) cx[t * 3 + k] = (P[I[t * 3] * 3 + k] + P[I[t * 3 + 1] * 3 + k] + P[I[t * 3 + 2] * 3 + k]) / 3;
    // graines étalées (la plus éloignée des précédentes, avec un peu de hasard fixe), puis deux relaxations de Lloyd
    const seeds = [[cx[0], cx[1], cx[2]]], near = new Float32Array(nT).fill(1e9), own = new Uint8Array(nT);
    const d2 = (t, s) => (cx[t * 3] - s[0]) ** 2 + (cx[t * 3 + 1] - s[1]) ** 2 + ((cx[t * 3 + 2] - s[2]) * 0.8) ** 2;
    while (seeds.length < SHARDS) {
      const s = seeds[seeds.length - 1]; let best = 0, bd = -1;
      for (let t = 0; t < nT; t++) { near[t] = Math.min(near[t], d2(t, s)); const v = near[t] * (0.55 + 0.45 * ((t * 7919) % 97) / 97); if (v > bd) { bd = v; best = t; } }
      seeds.push([cx[best * 3], cx[best * 3 + 1], cx[best * 3 + 2]]);
    }
    for (let it = 0; it < 3; it++) {
      const acc = seeds.map(() => [0, 0, 0, 0]);
      for (let t = 0; t < nT; t++) {
        let b = 0, bd = 1e9; for (let k = 0; k < SHARDS; k++) { const v = d2(t, seeds[k]); if (v < bd) { bd = v; b = k; } }
        own[t] = b; for (let k = 0; k < 3; k++) acc[b][k] += cx[t * 3 + k]; acc[b][3]++;
      }
      if (it < 2) acc.forEach((a, k) => { if (a[3]) seeds[k] = [a[0] / a[3], a[1] / a[3], a[2] / a[3]]; });
    }
    // sommets dédoublés entre cellules, décalés dans le repère de leur fragment
    const map = new Map(), idx = new Uint32Array(I.length), from = [], cell = [];
    for (let t = 0; t < nT; t++) for (let k = 0; k < 3; k++) {
      const v = I[t * 3 + k], key = v * 64 + own[t];
      let n = map.get(key); if (n === undefined) { n = from.length; map.set(key, n); from.push(v); cell.push(own[t]); }
      idx[t * 3 + k] = n;
    }
    const g = new THREE.BufferGeometry(), n = from.length, box = seeds.map(() => new THREE.Box3());
    for (const name of ['normal', 'uv', 'color', 'aSurf']) {
      const a = src.attributes[name], arr = new a.array.constructor(n * a.itemSize);
      for (let i = 0; i < n; i++) for (let k = 0; k < a.itemSize; k++) arr[i * a.itemSize + k] = a.array[from[i] * a.itemSize + k];
      g.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize, a.normalized));
    }
    const pos = new Float32Array(n * 3), si = new Uint8Array(n * 4), sw = new Uint8Array(n * 4), p = new THREE.Vector3();
    for (let i = 0; i < n; i++) { p.fromArray(P, from[i] * 3).toArray(pos, i * 3); box[cell[i]].expandByPoint(p); si[i * 4] = cell[i]; sw[i * 4] = 255; }
    const shards = box.map((b) => ({ c: b.getCenter(new THREE.Vector3()), r: Math.max(0.12, b.getSize(p).length() * 0.28) }));
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4, true));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    return { geo: g, shards, inv: shards.map((s) => new THREE.Matrix4().makeTranslation(-s.c.x, -s.c.y, -s.c.z)) };
  });
}
