// Géométrie statique du circuit : grilles balayées (piste, falaises, tunnels), normales pondérées avec arêtes
// franches, niveaux de détail sans fissure, et élimination par tronçons.
//
// Toute la géométrie d'un même matériau tient dans UN maillage. L'index est rangé par niveau de détail puis par
// tronçon : à chaque rendu, seuls les tronçons visibles sont dessinés, et les tronçons consécutifs sont regroupés
// en une seule plage. Résultat : quelques appels de rendu par matériau, quelle que soit la longueur du circuit.
import * as THREE from 'three';
import { T } from './gfx/tier.js';
import { LM_W } from './gfx/bakeAtlas.js';

const LODS = 3;
const LOD_DIST = [170, 520]; // mètres (multipliés par T.lodBias)

export class Part {
  // attrs : { color, uv } ; bake : description de la surface pour le précalcul (voir tools/bake/scene.mjs)
  constructor(name, material, { color = false, uv = false, bake = null } = {}) {
    this.name = name; this.material = material; this.bake = bake;
    this.pos = []; this.nrm = []; this.lm = []; this.col = color ? [] : null; this.uv = uv ? [] : null;
    this.chunks = []; // { idx: [lod0, lod1, lod2], box }
  }

  get count() { return this.pos.length / 3; }

  vertex(x, y, z, nx, ny, nz, lu, lv, c, u, v) {
    this.pos.push(x, y, z); this.nrm.push(nx, ny, nz); this.lm.push(lu, lv);
    if (this.col) { if (c) this.col.push(c.r, c.g, c.b); else this.col.push(1, 1, 1); }
    if (this.uv) this.uv.push(u || 0, v || 0);
  }

  // Grille de R lignes (le long de la piste) x C colonnes (profil).
  //  pos      Float32Array(R * C * 3)
  //  bounds   lignes de coupe des tronçons [0, ..., R - 1] ; segs : segment d'atlas de chaque tronçon
  //  lv       position de chaque colonne en travers du segment (0..1)
  //  lods     [{ dr, cols }] : pas en lignes et colonnes gardées pour les niveaux 1 et 2
  //  crease   ensemble de colonnes j sans surface entre j et j + 1 (arête franche : deux colonnes confondues)
  //  hole(r)  vrai s'il n'y a pas de surface entre les lignes r et r + 1
  //  flip     inverse l'orientation ; loop : la dernière ligne est la première ; tube : la dernière colonne est la première
  //  color(r, c, out), uv(r, c, out) facultatifs
  grid({ R, C, pos, bounds, segs, lv, lods = [], crease = null, hole = null, flip = false, loop = false, tube = false, color = null, uv = null, chunkOf = null }) {
    const N = gridNormals(pos, R, C, { crease, flip, loop, tube, hole });
    const all = Array.from({ length: C }, (_, c) => c);
    const levels = [{ dr: 1, cols: all }, ...lods];
    const col = new THREE.Color(), t2 = { x: 0, y: 0 };
    for (let k = 0; k < bounds.length - 1; k++) {
      const r0 = bounds[k], r1 = bounds[k + 1], base = this.count, sg = segs[k];
      for (let r = r0; r <= r1; r++) {
        for (let c = 0; c < C; c++) {
          const o = (r * C + c) * 3;
          if (color) color(r, c, col);
          if (uv) uv(r, c, t2);
          this.vertex(pos[o], pos[o + 1], pos[o + 2], N[o], N[o + 1], N[o + 2],
            sg.x + ((r - r0) / (r1 - r0)) * sg.n, sg.y + lv[c] * sg.across, color ? col : null, t2.x, t2.y);
        }
      }
      const idx = [];
      for (let l = 0; l < LODS; l++) {
        const L = levels[Math.min(l, levels.length - 1)];
        const out = [];
        // les lignes au bord d'un trou et aux extrémités du tronçon gardent toutes leurs colonnes (raccord entre niveaux)
        let ra = r0;
        while (ra < r1) {
          let rb = Math.min(r1, ra + (hole && hole(ra) ? 1 : L.dr));
          if (hole) for (let q = ra; q < rb; q++) if (hole(q) && q > ra) { rb = q; break; }
          if (!(hole && hole(ra))) {
            zipper(out, base + (ra - r0) * C, ra === r0 ? all : L.cols, base + (rb - r0) * C, rb === r1 ? all : L.cols, lv, crease, flip);
          }
          ra = rb;
        }
        idx.push(out);
        if (l >= levels.length - 1 && l < LODS - 1) { while (idx.length < LODS) idx.push(out); break; }
      }
      this.chunk(chunkOf ? chunkOf(k) : k, idx, base);
    }
    return this;
  }

  // Géométrie three quelconque ajoutée au tronçon `key` ; lm(x, y, z, i) -> [u, v] en texels
  add(key, geo, lm, lods = null) {
    const base = this.count, p = geo.attributes.position, n = geo.attributes.normal, c = geo.attributes.color;
    const col = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const q = lm(i);
      if (c) col.setRGB(c.getX(i), c.getY(i), c.getZ(i));
      this.vertex(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i), q[0], q[1], c ? col : null, 0, 0);
    }
    const src = geo.index ? Array.from(geo.index.array) : Array.from({ length: p.count }, (_, i) => i);
    const full = src.map((i) => i + base);
    this.chunk(key, lods ? [full, ...lods.map((l) => (l ? l.map((i) => i + base) : []))] : [full, full, full], base);
    return this;
  }

  // Les morceaux de même clé sont fusionnés en un tronçon : c'est l'unité d'élimination.
  chunk(key, idx, base) {
    let ch = this.chunks.find((c) => c.key === key);
    if (!ch) { ch = { key, idx: [[], [], []], box: new THREE.Box3() }; this.chunks.push(ch); }
    for (let l = 0; l < LODS; l++) for (let i = 0; i < idx[l].length; i++) ch.idx[l].push(idx[l][i]);
    const v = new THREE.Vector3();
    for (let i = base; i < this.count; i++) ch.box.expandByPoint(v.fromArray(this.pos, i * 3));
  }

  build(atlas) {
    this.chunks.sort((a, b) => a.key - b.key);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    const nq = new Int16Array(this.count * 4);
    for (let i = 0; i < this.count; i++) for (let k = 0; k < 3; k++) nq[i * 4 + k] = Math.round(this.nrm[i * 3 + k] * 32767);
    g.setAttribute('normal', new THREE.BufferAttribute(nq, 4, true));
    if (this.col) g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (this.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    // lmuv : coordonnées de la carte d'éclairage, sur 16 bits (1/32 de texel)
    const lq = new Uint16Array(this.count * 2);
    for (let i = 0; i < this.count; i++) {
      lq[i * 2] = Math.round((this.lm[i * 2] / LM_W) * 65535);
      lq[i * 2 + 1] = Math.round((this.lm[i * 2 + 1] / atlas.h) * 65535);
    }
    g.setAttribute('lmuv', new THREE.BufferAttribute(lq, 2, true));
    let total = 0;
    for (const c of this.chunks) for (const l of c.idx) total += l.length;
    const index = this.count > 65535 ? new Uint32Array(total) : new Uint16Array(total);
    let o = 0;
    const nC = this.chunks.length;
    const start = new Uint32Array(nC * LODS), num = new Uint32Array(nC * LODS);
    for (let l = 0; l < LODS; l++) {
      this.chunks.forEach((c, k) => {
        start[l * nC + k] = o; num[l * nC + k] = c.idx[l].length;
        index.set(c.idx[l], o);
        o += c.idx[l].length;
      });
    }
    g.setIndex(new THREE.BufferAttribute(index, 1));
    const m = new THREE.Mesh(g, [this.material]);
    m.name = this.name;
    m.frustumCulled = false; // l'élimination se fait par tronçon (RangeLOD)
    m.userData.bake = this.bake;
    m.userData.static = true;
    m.userData.lod0 = nC ? start[nC] || o : 0; // nombre d'indices du niveau le plus fin
    m.userData.ranges = { boxes: this.chunks.map((c) => c.box), start, num, nC };
    this.pos = this.nrm = this.lm = this.col = this.uv = this.chunks = null;
    return m;
  }
}

// Groupe dont les maillages (issus de Part) sont découpés à chaque rendu en plages visibles.
// THREE appelle update(camera) sur tout objet LOD juste avant de parcourir ses enfants, y compris en VR
// (caméra englobant les deux yeux) : aucune intervention de la boucle de jeu n'est nécessaire.
const _m = new THREE.Matrix4(), _f = new THREE.Frustum(), _p = new THREE.Vector3();
export class RangeLOD extends THREE.LOD {
  constructor() {
    super();
    this.name = 'trackParts';
    this.onFirst = null;
  }

  addPart(mesh) {
    const pool = [];
    for (let i = 0; i < mesh.userData.ranges.nC; i++) pool.push({ start: 0, count: 0, materialIndex: 0 });
    mesh.userData.pool = pool;
    this.add(mesh);
    return mesh;
  }

  update(camera) {
    if (this.onFirst) { this.onFirst(); this.onFirst = null; }
    _m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    _f.setFromProjectionMatrix(_m);
    _p.setFromMatrixPosition(camera.matrixWorld);
    const d0 = LOD_DIST[0] * T.lodBias, d1 = LOD_DIST[1] * T.lodBias;
    for (const mesh of this.children) {
      const R = mesh.userData.ranges, pool = mesh.userData.pool, groups = mesh.geometry.groups;
      let n = 0, end = -1;
      for (let l = 0; l < LODS; l++) {
        for (let k = 0; k < R.nC; k++) {
          const box = R.boxes[k], d = box.distanceToPoint(_p);
          if ((d < d0 ? 0 : d < d1 ? 1 : 2) !== l || !_f.intersectsBox(box)) continue;
          const i = l * R.nC + k, c = R.num[i];
          if (!c) continue;
          if (R.start[i] === end) pool[n - 1].count += c;
          else { pool[n].start = R.start[i]; pool[n].count = c; groups[n] = pool[n]; n++; }
          end = R.start[i] + c;
        }
      }
      groups.length = n;
      mesh.visible = n > 0;
    }
  }
}

// Normales d'une grille par différences centrées (donc pondérées par l'étendue des faces voisines) ;
// une arête franche ou un bord utilise la différence d'un seul côté.
export function gridNormals(pos, R, C, { crease = null, flip = false, loop = false, tube = false, hole = null } = {}) {
  const N = new Float32Array(R * C * 3), s = flip ? -1 : 1;
  for (let r = 0; r < R; r++) {
    let ra = r > 0 ? r - 1 : loop ? R - 2 : r, rb = r < R - 1 ? r + 1 : loop ? 1 : r;
    if (hole) { if (hole(ra) && ra !== r) ra = r; if (hole(r)) rb = r; if (ra === rb) { ra = r > 0 ? r - 1 : r; rb = r < R - 1 ? r + 1 : r; } }
    for (let c = 0; c < C; c++) {
      let ca = c > 0 ? c - 1 : tube ? C - 2 : c, cb = c < C - 1 ? c + 1 : tube ? 1 : c;
      if (crease) { if (crease.has(c - 1)) ca = c; if (crease.has(c)) cb = c; }
      const a = (ra * C + c) * 3, b = (rb * C + c) * 3, e = (r * C + ca) * 3, f = (r * C + cb) * 3;
      const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
      const vx = pos[f] - pos[e], vy = pos[f + 1] - pos[e + 1], vz = pos[f + 2] - pos[e + 2];
      let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
      const l = (Math.hypot(x, y, z) || 1) * s, o = (r * C + c) * 3;
      N[o] = x / l; N[o + 1] = y / l; N[o + 2] = z / l;
    }
  }
  return N;
}

// Triangule la bande entre deux lignes de sommets qui n'ont pas forcément les mêmes colonnes.
function zipper(out, baseA, colsA, baseB, colsB, lv, crease, flip) {
  let i = 0, j = 0;
  const tri = (a, b, c) => { if (flip) out.push(a, c, b); else out.push(a, b, c); };
  while (i < colsA.length - 1 || j < colsB.length - 1) {
    const ai = colsA[i], bj = colsB[j];
    const na = i < colsA.length - 1 ? lv[colsA[i + 1]] : Infinity, nb = j < colsB.length - 1 ? lv[colsB[j + 1]] : Infinity;
    if (na <= nb) {
      // avance sur A, puis sur B si les deux colonnes sont au même endroit (quadrilatère)
      const a2 = colsA[i + 1];
      if (!(crease && crease.has(ai) && a2 === ai + 1)) tri(baseA + ai, baseB + bj, baseA + a2);
      i++;
      if (na === nb) {
        const b2 = colsB[j + 1];
        if (!(crease && crease.has(bj) && b2 === bj + 1)) tri(baseA + a2, baseB + bj, baseB + b2);
        j++;
      }
    } else {
      const b2 = colsB[j + 1];
      if (!(crease && crease.has(bj) && b2 === bj + 1)) tri(baseA + ai, baseB + bj, baseB + b2);
      j++;
    }
  }
}
