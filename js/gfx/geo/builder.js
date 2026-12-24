// Petit modeleur procédural : accumule des primitives soignées (chanfreins, normales pondérées par la surface,
// tubes, révolutions, cartes de feuillage) dans une seule géométrie. Attributs produits :
//   position, normal, uv, color (teinte), aWind (phase, souplesse, bord), aCard (centre de carte -> sommet, gardée au LOD 1)
import * as THREE from 'three';

const _c = new THREE.Color();
const _v = new THREE.Vector3(), _n = new THREE.Vector3();
const lin = (hex, k = 1) => { _c.set(hex); return [_c.r * k, _c.g * k, _c.b * k]; };

export class Geo {
  constructor() {
    this.P = []; this.N = []; this.U = []; this.C = []; this.W = []; this.K = []; this.I = [];
    this.col = [1, 1, 1];
    this.wind = [0, 0, 0];
    this.hasWind = false; this.hasCard = false;
    this.m = null; // matrice appliquée aux sommets ajoutés
    this.nm = new THREE.Matrix3();
  }
  get count() { return this.P.length / 3; }
  get tris() { return this.I.length / 3; }
  color(hex, k = 1) { this.col = Array.isArray(hex) ? hex : lin(hex, k); return this; }
  // Exécute fn avec une transformation locale (kits modulaires : le même module posé plusieurs fois).
  at(m, fn) {
    const old = this.m, on = this.nm.clone();
    this.m = old ? old.clone().multiply(m) : m.clone();
    this.nm.getNormalMatrix(this.m);
    fn(this);
    this.m = old; this.nm.copy(on);
    return this;
  }
  v(x, y, z, nx, ny, nz, u = 0, w = 0, k = 1) {
    if (this.m) {
      _v.set(x, y, z).applyMatrix4(this.m); x = _v.x; y = _v.y; z = _v.z;
      _n.set(nx, ny, nz).applyMatrix3(this.nm).normalize(); nx = _n.x; ny = _n.y; nz = _n.z;
    }
    this.P.push(x, y, z); this.N.push(nx, ny, nz); this.U.push(u, w);
    this.C.push(this.col[0] * k, this.col[1] * k, this.col[2] * k);
    this.W.push(this.wind[0], this.wind[1], this.wind[2]);
    this.K.push(0, 0, 0, 1);
    return this.P.length / 3 - 1;
  }
  tri(a, b, c) { this.I.push(a, b, c); return this; }
  quad(a, b, c, d) { this.I.push(a, b, c, a, c, d); return this; }

  // Boîte chanfreinée : 24 sommets, normales de face partagées avec le chanfrein (= normales pondérées, arêtes qui
  // accrochent la lumière). Centre en x, z ; base en y = 0.
  box(w, h, d, bevel = 0, uvK = 1) {
    const X = w / 2, Z = d / 2, b = Math.min(bevel, w / 2.01, h / 2.01, d / 2.01);
    const faces = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    const id = {};
    const key = (f, sx, sy, sz) => f + ':' + sx + sy + sz;
    faces.forEach((n, f) => {
      const ax = n[0] ? 0 : n[1] ? 1 : 2;
      const cs = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => (ax === 0 ? [n[0], p, q] : ax === 1 ? [p, n[1], q] : [p, q, n[2]]));
      const ids = cs.map((s) => {
        const x = s[0] * (X - (ax === 0 ? 0 : b)), y = h / 2 + s[1] * (h / 2 - (ax === 1 ? 0 : b)), z = s[2] * (Z - (ax === 2 ? 0 : b));
        const uv = ax === 0 ? [z, y] : ax === 1 ? [x, z] : [x, y];
        const i = this.v(x, y, z, n[0], n[1], n[2], uv[0] * uvK, uv[1] * uvK);
        id[key(f, s[0], s[1], s[2])] = i;
        return i;
      });
      const flip = (ax === 0 ? 1 : ax === 1 ? -1 : 1) * (n[0] + n[1] + n[2]) < 0;
      if (flip) this.quad(ids[0], ids[3], ids[2], ids[1]); else this.quad(ids[0], ids[1], ids[2], ids[3]);
    });
    if (b > 0) {
      const S = [-1, 1];
      const emit = (list, nx, ny, nz) => { // polygone orienté vers l'extérieur
        const a = list[0], p = this.P;
        const e1 = [p[3 * list[1]] - p[3 * a], p[3 * list[1] + 1] - p[3 * a + 1], p[3 * list[1] + 2] - p[3 * a + 2]];
        const e2 = [p[3 * list[2]] - p[3 * a], p[3 * list[2] + 1] - p[3 * a + 1], p[3 * list[2] + 2] - p[3 * a + 2]];
        _n.set(nx, ny, nz); if (this.m) _n.applyMatrix3(this.nm);
        const s = (e1[1] * e2[2] - e1[2] * e2[1]) * _n.x + (e1[2] * e2[0] - e1[0] * e2[2]) * _n.y + (e1[0] * e2[1] - e1[1] * e2[0]) * _n.z;
        const l = s < 0 ? list.slice().reverse() : list;
        for (let k = 1; k < l.length - 1; k++) this.tri(l[0], l[k], l[k + 1]);
      };
      const fx = (s) => (s > 0 ? 0 : 1), fy = (s) => (s > 0 ? 2 : 3), fz = (s) => (s > 0 ? 4 : 5);
      for (const p of S) for (const q of S) {
        emit([id[key(fx(p), p, q, -1)], id[key(fx(p), p, q, 1)], id[key(fy(q), p, q, 1)], id[key(fy(q), p, q, -1)]], p, q, 0);
        emit([id[key(fx(p), p, -1, q)], id[key(fx(p), p, 1, q)], id[key(fz(q), p, 1, q)], id[key(fz(q), p, -1, q)]], p, 0, q);
        emit([id[key(fy(p), -1, p, q)], id[key(fy(p), 1, p, q)], id[key(fz(q), 1, p, q)], id[key(fz(q), -1, p, q)]], 0, p, q);
        for (const r of S) emit([id[key(fx(p), p, q, r)], id[key(fy(q), p, q, r)], id[key(fz(r), p, q, r)]], p, q, r);
      }
    }
    return this;
  }

  // Révolution d'un profil [rayon, y] (de bas en haut) autour de Y. Arêtes de plus de ~40 degrés : normales séparées
  // (groupes de lissage) ; sinon normales lissées. wob(a, y) : facteur de rayon facultatif.
  lathe(profile, segs, { wob = null, uRep = 1, vK = 1, a0 = 0, a1 = Math.PI * 2, crease = 0.76 } = {}) {
    const n = profile.length;
    const seg = [];
    for (let k = 0; k < n - 1; k++) {
      const dr = profile[k + 1][0] - profile[k][0], dy = profile[k + 1][1] - profile[k][1];
      const l = Math.hypot(dr, dy) || 1;
      seg.push([dy / l, -dr / l, l]);
    }
    let vlen = 0;
    for (let k = 0; k < n - 1; k++) {
      const s = seg[k], p = seg[k - 1], q = seg[k + 1];
      const blend = (o) => {
        if (!o || o[0] * s[0] + o[1] * s[1] < crease) return [s[0], s[1]];
        const x = o[0] * o[2] + s[0] * s[2], y = o[1] * o[2] + s[1] * s[2], l = Math.hypot(x, y) || 1;
        return [x / l, y / l];
      };
      const nb = blend(p), nt = blend(q);
      const base = this.count;
      for (let j = 0; j <= segs; j++) {
        const a = a0 + ((a1 - a0) * j) / segs, c = Math.cos(a), sn = Math.sin(a);
        const w0 = wob ? wob(a, profile[k][1]) : 1, w1 = wob ? wob(a, profile[k + 1][1]) : 1;
        const u = (j / segs) * uRep;
        this.v(c * profile[k][0] * w0, profile[k][1], sn * profile[k][0] * w0, c * nb[0], nb[1], sn * nb[0], u, vlen * vK);
        this.v(c * profile[k + 1][0] * w1, profile[k + 1][1], sn * profile[k + 1][0] * w1, c * nt[0], nt[1], sn * nt[0], u, (vlen + s[2]) * vK);
      }
      vlen += s[2];
      for (let j = 0; j < segs; j++) {
        const a = base + 2 * j;
        if (profile[k][0] > 1e-5) this.tri(a, a + 1, a + 2);
        if (profile[k + 1][0] > 1e-5) this.tri(a + 2, a + 1, a + 3);
      }
    }
    return this;
  }
  cyl(r0, r1, h, segs, bevel = 0, uRep = 1, vK = 1) {
    const p = bevel > 0
      ? [[0, 0], [r0 - bevel, 0], [r0, bevel], [r1, h - bevel], [r1 - bevel, h], [0, h]]
      : [[r0, 0], [r1, h]];
    return this.lathe(p, segs, { uRep, vK, crease: bevel > 0 ? 0.8 : 0.76 });
  }

  // Tube le long d'un chemin [[x, y, z, rayon], ...] : troncs, branches, câbles, tuyaux.
  tube(path, segs, { wob = null, uRep = 1, vK = 1, cap = false, windK = 0, phase = 0 } = {}) {
    const n = path.length;
    const base = this.count;
    let len = 0;
    let ux = 0, uy = 0, uz = 1;
    for (let k = 0; k < n; k++) {
      const a = path[Math.max(0, k - 1)], b = path[Math.min(n - 1, k + 1)], p = path[k];
      let tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2];
      const l = Math.hypot(tx, ty, tz) || 1; tx /= l; ty /= l; tz /= l;
      // transport parallèle du repère
      let d = ux * tx + uy * ty + uz * tz;
      if (Math.abs(d) > 0.98) { ux = 1; uy = 0; uz = 0; d = tx; }
      ux -= tx * d; uy -= ty * d; uz -= tz * d;
      const ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
      const wx = ty * uz - tz * uy, wy = tz * ux - tx * uz, wz = tx * uy - ty * ux;
      if (k) len += Math.hypot(p[0] - path[k - 1][0], p[1] - path[k - 1][1], p[2] - path[k - 1][2]);
      if (windK) this.wind = [phase, windK * (k / (n - 1)) ** 2, 0];
      for (let j = 0; j <= segs; j++) {
        const an = (j / segs) * Math.PI * 2, c = Math.cos(an), s = Math.sin(an);
        const r = p[3] * (wob ? wob(an, k / (n - 1)) : 1);
        const nx = ux * c + wx * s, ny = uy * c + wy * s, nz = uz * c + wz * s;
        this.v(p[0] + nx * r, p[1] + ny * r, p[2] + nz * r, nx, ny, nz, (j / segs) * uRep, len * vK);
      }
    }
    const rs = segs + 1;
    for (let k = 0; k < n - 1; k++) for (let j = 0; j < segs; j++) {
      const a = base + k * rs + j, b = a + rs;
      this.tri(a, a + 1, b).tri(a + 1, b + 1, b);
    }
    if (cap) {
      const p = path[n - 1], q = path[n - 2];
      const l = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) || 1;
      const nx = (p[0] - q[0]) / l, ny = (p[1] - q[1]) / l, nz = (p[2] - q[2]) / l;
      const c = this.v(p[0], p[1], p[2], nx, ny, nz, 0.5, len * vK);
      const e = this.count;
      for (let j = 0; j <= segs; j++) { const i = 3 * (base + (n - 1) * rs + j); this.v(this.P[i], this.P[i + 1], this.P[i + 2], nx, ny, nz, 0, len * vK); if (this.m) { this.P.splice(-3, 3, this.P[i], this.P[i + 1], this.P[i + 2]); } }
      for (let j = 0; j < segs; j++) this.tri(c, e + j, e + j + 1);
    }
    if (windK) { this.hasWind = true; this.wind = [0, 0, 0]; }
    return this;
  }

  // Carte de feuillage : quadrilatère texturé par une case de l'atlas. c = centre, r = demi-axe largeur, u = demi-axe
  // hauteur (vers la pointe) ; no = centre de la houppier (normales « sphériques » : volume doux au lieu de plans).
  // keep : conservée (et agrandie) au LOD 1 ; sinon rétrécie jusqu'à disparaître (voir lodMorph dans shaders.js).
  card(c, r, u, cell, no, { keep = 1, phase = 0, flex = 1, shade = 1, tip = 1 } = {}) {
    const b = this.count;
    const flatN = _n.set(r[1] * u[2] - r[2] * u[1], r[2] * u[0] - r[0] * u[2], r[0] * u[1] - r[1] * u[0]).normalize().toArray();
    for (const [a, h, us, vs] of [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, 1, 0, 1]]) {
      const x = c[0] + r[0] * a + u[0] * h, y = c[1] + r[1] * a + u[1] * h, z = c[2] + r[2] * a + u[2] * h;
      let nx = flatN[0], ny = flatN[1], nz = flatN[2];
      if (no) {
        nx = x - no[0]; ny = (y - no[1]) * 1.1 + 0.25 * (no[3] || 0.2); nz = z - no[2];
        const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      }
      this.wind = [phase, flex, h > 0 ? 1 : 0.25];
      this.v(x, y, z, nx, ny, nz, cell[0] + (cell[2] - cell[0]) * us, cell[1] + (cell[3] - cell[1]) * vs, shade * (h > 0 ? tip : 1));
      const k = this.K.length - 4;
      this.K[k] = x - c[0]; this.K[k + 1] = y - c[1]; this.K[k + 2] = z - c[2]; this.K[k + 3] = keep;
    }
    this.quad(b, b + 1, b + 2, b + 3);
    this.wind = [0, 0, 0];
    this.hasWind = this.hasCard = true;
    return this;
  }

  // Ajoute une BufferGeometry existante (position + normale), par exemple un rocher simplifié.
  add(g) {
    const p = g.attributes.position, n = g.attributes.normal, c = g.attributes.color, base = this.count;
    for (let i = 0; i < p.count; i++) {
      const old = this.col;
      if (c) this.col = [old[0] * c.getX(i), old[1] * c.getY(i), old[2] * c.getZ(i)];
      this.v(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i));
      this.col = old;
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) this.I.push(base + g.index.getX(i));
    else for (let i = 0; i < p.count; i++) this.I.push(base + i);
    return this;
  }

  build({ uv = true, card = this.hasCard } = {}) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.U, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3));
    if (this.hasWind) g.setAttribute('aWind', new THREE.Float32BufferAttribute(this.W, 3));
    if (card) g.setAttribute('aCard', new THREE.Float32BufferAttribute(this.K, 4));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.I, 1) : new THREE.Uint16BufferAttribute(this.I, 1));
    return g;
  }
}

const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
// Matrice locale : translation, rotation d'Euler (radians), échelle.
export function xf(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) {
  _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ'));
  if (Array.isArray(s)) _s.set(s[0], s[1], s[2]); else _s.set(s, s, s);
  return new THREE.Matrix4().compose(_p.set(x, y, z), _q, _s);
}
export { lin };

// Modèles indépendants du thème et du palier : construits une seule fois par session, quel que soit le circuit.
const models = new Map();
export function memo(key, make) { let m = models.get(key); if (!m) models.set(key, m = make()); return m; }
// Copie légère qui partage les tampons : chaque liste d'instances y ajoute ses propres attributs.
export function shareGeometry(geo) {
  const g = new THREE.BufferGeometry();
  for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]);
  g.setIndex(geo.index); g.boundingSphere = geo.boundingSphere;
  return g;
}
