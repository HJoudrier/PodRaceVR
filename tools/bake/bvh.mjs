// Hiérarchie de volumes englobants (SAH par paquets) sur des triangles, stockée dans des tableaux partagés :
// construite par le fil principal, lue par tous les fils de calcul. Chaque nœud contient les boîtes de ses deux
// enfants (une seule lecture mémoire par étape) ; les triangles sont rangés dans l'ordre des feuilles.
//
// nodes (Float32) : 12 valeurs par nœud = boîte gauche (min xyz, max xyz) puis boîte droite.
// links (Int32)   : 2 valeurs par nœud. >= 0 : indice du nœud enfant ; < 0 : feuille, ~v = (début << 3) | nombre.
// tris (Float32)  : 9 valeurs = sommet, arête 1, arête 2.   ids (Uint32) : numéro d'origine du triangle.
const LEAF = 4, BINS = 16;

const shared = (Type, n) => new Type(new SharedArrayBuffer(Math.max(8, n * Type.BYTES_PER_ELEMENT)));

export function buildBVH(pos, idx) {
  const n = idx.length / 3;
  const bmin = new Float32Array(n * 3), bmax = new Float32Array(n * 3), cen = new Float32Array(n * 3);
  for (let t = 0; t < n; t++) {
    const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3;
    for (let k = 0; k < 3; k++) {
      const lo = Math.min(pos[a + k], pos[b + k], pos[c + k]), hi = Math.max(pos[a + k], pos[b + k], pos[c + k]);
      bmin[t * 3 + k] = lo; bmax[t * 3 + k] = hi; cen[t * 3 + k] = (lo + hi) / 2;
    }
  }
  const order = new Uint32Array(n);
  for (let i = 0; i < n; i++) order[i] = i;
  const nodes = shared(Float32Array, Math.max(1, n) * 12), links = shared(Int32Array, Math.max(1, n) * 2);
  let count = 0;
  const cnt = new Int32Array(BINS), bb = new Float64Array(BINS * 6), rArea = new Float64Array(BINS), rCnt = new Int32Array(BINS);
  const box = new Float64Array(6), acc = new Float64Array(6);
  const reset = (o) => { o[0] = o[1] = o[2] = Infinity; o[3] = o[4] = o[5] = -Infinity; };
  const area = (o) => { const x = o[3] - o[0], y = o[4] - o[1], z = o[5] - o[2]; return x < 0 ? 0 : x * y + y * z + z * x; };
  const bounds = (s, e, o) => {
    reset(o);
    for (let i = s; i < e; i++) {
      const t = order[i] * 3;
      for (let k = 0; k < 3; k++) { if (bmin[t + k] < o[k]) o[k] = bmin[t + k]; if (bmax[t + k] > o[k + 3]) o[k + 3] = bmax[t + k]; }
    }
  };
  // renvoie l'indice de coupe de [s, e[ ou -1 pour une feuille
  const split = (s, e) => {
    const m = e - s;
    if (m <= LEAF) return -1;
    let best = Infinity, bAxis = -1, bBin = 0, bMin = 0, bScale = 0;
    for (let ax = 0; ax < 3; ax++) {
      let lo = Infinity, hi = -Infinity;
      for (let i = s; i < e; i++) { const c = cen[order[i] * 3 + ax]; if (c < lo) lo = c; if (c > hi) hi = c; }
      if (hi - lo < 1e-5) continue;
      const sc = (BINS * 0.9999) / (hi - lo);
      cnt.fill(0);
      for (let b = 0; b < BINS; b++) { bb[b * 6] = bb[b * 6 + 1] = bb[b * 6 + 2] = Infinity; bb[b * 6 + 3] = bb[b * 6 + 4] = bb[b * 6 + 5] = -Infinity; }
      for (let i = s; i < e; i++) {
        const t = order[i] * 3, b = ((cen[t + ax] - lo) * sc) | 0, o = b * 6;
        cnt[b]++;
        for (let k = 0; k < 3; k++) { if (bmin[t + k] < bb[o + k]) bb[o + k] = bmin[t + k]; if (bmax[t + k] > bb[o + k + 3]) bb[o + k + 3] = bmax[t + k]; }
      }
      reset(acc);
      let c = 0;
      for (let b = BINS - 1; b > 0; b--) {
        c += cnt[b];
        for (let k = 0; k < 3; k++) { if (bb[b * 6 + k] < acc[k]) acc[k] = bb[b * 6 + k]; if (bb[b * 6 + k + 3] > acc[k + 3]) acc[k + 3] = bb[b * 6 + k + 3]; }
        rArea[b] = area(acc); rCnt[b] = c;
      }
      reset(acc);
      c = 0;
      for (let b = 0; b < BINS - 1; b++) {
        c += cnt[b];
        for (let k = 0; k < 3; k++) { if (bb[b * 6 + k] < acc[k]) acc[k] = bb[b * 6 + k]; if (bb[b * 6 + k + 3] > acc[k + 3]) acc[k + 3] = bb[b * 6 + k + 3]; }
        if (!c || !rCnt[b + 1]) continue;
        const cost = area(acc) * c + rArea[b + 1] * rCnt[b + 1];
        if (cost < best) { best = cost; bAxis = ax; bBin = b; bMin = lo; bScale = sc; }
      }
    }
    if (bAxis < 0) return (s + e) >> 1; // centres confondus : coupe par moitié
    let i = s, j = e - 1;
    while (i <= j) {
      if ((((cen[order[i] * 3 + bAxis] - bMin) * bScale) | 0) <= bBin) i++;
      else { const t = order[i]; order[i] = order[j]; order[j] = t; j--; }
    }
    return i;
  };
  const leaf = (s, e) => ~((s << 3) | (e - s));
  // construction itérative : pile de (début, fin, nœud)
  const stack = [];
  const child = (s, e, node, side) => {
    bounds(s, e, box);
    for (let k = 0; k < 6; k++) nodes[node * 12 + side * 6 + k] = box[k] + (k < 3 ? -1e-4 : 1e-4);
    const m = split(s, e);
    if (m < 0) links[node * 2 + side] = leaf(s, e);
    else { const id = count++; links[node * 2 + side] = id; stack.push(s, m, e, id); }
  };
  const root = count++;
  const m0 = n > 1 ? split(0, n) : -1;
  if (m0 < 0) {
    child(0, n, root, 0);
    links[1] = leaf(0, 0);
    for (let k = 0; k < 6; k++) nodes[6 + k] = k < 3 ? 1e30 : -1e30;
  } else stack.push(0, m0, n, root);
  while (stack.length) {
    const id = stack.pop(), e = stack.pop(), m = stack.pop(), s = stack.pop();
    child(s, m, id, 0);
    child(m, e, id, 1);
  }
  const tris = shared(Float32Array, n * 9), ids = shared(Uint32Array, n);
  for (let i = 0; i < n; i++) {
    const t = order[i], a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3;
    ids[i] = t;
    for (let k = 0; k < 3; k++) {
      tris[i * 9 + k] = pos[a + k];
      tris[i * 9 + 3 + k] = pos[b + k] - pos[a + k];
      tris[i * 9 + 6 + k] = pos[c + k] - pos[a + k];
    }
  }
  return { nodes, links, tris, ids };
}

// Lanceur de rayons (un par fil : la pile est privée). hit = { t, u, v, id } ; id = -1 si rien n'est touché.
export class Tracer {
  constructor(bvh) {
    this.b = bvh;
    this.stack = new Int32Array(128);
    this.t = 0; this.u = 0; this.v = 0; this.id = -1; this.slot = -1;
  }

  // Premier impact dans ]tmin, tmax[.
  closest(ox, oy, oz, dx, dy, dz, tmax) {
    const { nodes, links, tris, ids } = this.b, st = this.stack;
    const ix = 1 / (dx || 1e-12), iy = 1 / (dy || 1e-12), iz = 1 / (dz || 1e-12);
    let best = tmax, bu = 0, bv = 0, slot = -1, sp = 0, cur = 0;
    for (;;) {
      if (cur >= 0) {
        const o = cur * 12;
        let a = (nodes[o] - ox) * ix, b = (nodes[o + 3] - ox) * ix;
        let n0 = a < b ? a : b, f0 = a < b ? b : a;
        a = (nodes[o + 1] - oy) * iy; b = (nodes[o + 4] - oy) * iy;
        if (a > b) { const q = a; a = b; b = q; }
        if (a > n0) n0 = a; if (b < f0) f0 = b;
        a = (nodes[o + 2] - oz) * iz; b = (nodes[o + 5] - oz) * iz;
        if (a > b) { const q = a; a = b; b = q; }
        if (a > n0) n0 = a; if (b < f0) f0 = b;
        a = (nodes[o + 6] - ox) * ix; b = (nodes[o + 9] - ox) * ix;
        let n1 = a < b ? a : b, f1 = a < b ? b : a;
        a = (nodes[o + 7] - oy) * iy; b = (nodes[o + 10] - oy) * iy;
        if (a > b) { const q = a; a = b; b = q; }
        if (a > n1) n1 = a; if (b < f1) f1 = b;
        a = (nodes[o + 8] - oz) * iz; b = (nodes[o + 11] - oz) * iz;
        if (a > b) { const q = a; a = b; b = q; }
        if (a > n1) n1 = a; if (b < f1) f1 = b;
        const h0 = f0 >= n0 && f0 > 0 && n0 < best, h1 = f1 >= n1 && f1 > 0 && n1 < best;
        const l = links[cur * 2], r = links[cur * 2 + 1];
        if (h0 && h1) {
          if (n0 <= n1) { st[sp++] = r; cur = l; } else { st[sp++] = l; cur = r; }
          continue;
        }
        if (h0) { cur = l; continue; }
        if (h1) { cur = r; continue; }
      } else {
        const w = ~cur, s = w >> 3, e = s + (w & 7);
        for (let i = s; i < e; i++) {
          const o = i * 9;
          const e1x = tris[o + 3], e1y = tris[o + 4], e1z = tris[o + 5], e2x = tris[o + 6], e2y = tris[o + 7], e2z = tris[o + 8];
          const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
          const det = e1x * px + e1y * py + e1z * pz;
          if (det > -1e-12 && det < 1e-12) continue;
          const inv = 1 / det;
          const tx = ox - tris[o], ty = oy - tris[o + 1], tz = oz - tris[o + 2];
          const u = (tx * px + ty * py + tz * pz) * inv;
          if (u < -1e-6 || u > 1.000001) continue;
          const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
          const v = (dx * qx + dy * qy + dz * qz) * inv;
          if (v < -1e-6 || u + v > 1.000001) continue;
          const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
          if (t > 1e-4 && t < best) { best = t; bu = u; bv = v; slot = i; }
        }
      }
      if (sp === 0) break;
      cur = st[--sp];
    }
    this.t = best; this.u = bu; this.v = bv; this.slot = slot;
    this.id = slot < 0 ? -1 : ids[slot];
    return slot >= 0;
  }

  // Rayon d'ombre : vrai si quelque chose bloque avant tmax.
  any(ox, oy, oz, dx, dy, dz, tmax) {
    const { nodes, links, tris } = this.b, st = this.stack;
    const ix = 1 / (dx || 1e-12), iy = 1 / (dy || 1e-12), iz = 1 / (dz || 1e-12);
    let sp = 0, cur = 0;
    for (;;) {
      if (cur >= 0) {
        const o = cur * 12;
        let a = (nodes[o] - ox) * ix, b = (nodes[o + 3] - ox) * ix;
        let n0 = a < b ? a : b, f0 = a < b ? b : a;
        a = (nodes[o + 1] - oy) * iy; b = (nodes[o + 4] - oy) * iy;
        if (a > b) { const q = a; a = b; b = q; }
        if (a > n0) n0 = a; if (b < f0) f0 = b;
        a = (nodes[o + 2] - oz) * iz; b = (nodes[o + 5] - oz) * iz;
        if (a > b) { const q = a; a = b; b = q; }
        if (a > n0) n0 = a; if (b < f0) f0 = b;
        a = (nodes[o + 6] - ox) * ix; b = (nodes[o + 9] - ox) * ix;
        let n1 = a < b ? a : b, f1 = a < b ? b : a;
        a = (nodes[o + 7] - oy) * iy; b = (nodes[o + 10] - oy) * iy;
        if (a > b) { const q = a; a = b; b = q; }
        if (a > n1) n1 = a; if (b < f1) f1 = b;
        a = (nodes[o + 8] - oz) * iz; b = (nodes[o + 11] - oz) * iz;
        if (a > b) { const q = a; a = b; b = q; }
        if (a > n1) n1 = a; if (b < f1) f1 = b;
        const h0 = f0 >= n0 && f0 > 0 && n0 < tmax, h1 = f1 >= n1 && f1 > 0 && n1 < tmax;
        const l = links[cur * 2], r = links[cur * 2 + 1];
        if (h0 && h1) { st[sp++] = r; cur = l; continue; }
        if (h0) { cur = l; continue; }
        if (h1) { cur = r; continue; }
      } else {
        const w = ~cur, s = w >> 3, e = s + (w & 7);
        for (let i = s; i < e; i++) {
          const o = i * 9;
          const e1x = tris[o + 3], e1y = tris[o + 4], e1z = tris[o + 5], e2x = tris[o + 6], e2y = tris[o + 7], e2z = tris[o + 8];
          const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
          const det = e1x * px + e1y * py + e1z * pz;
          if (det > -1e-12 && det < 1e-12) continue;
          const inv = 1 / det;
          const tx = ox - tris[o], ty = oy - tris[o + 1], tz = oz - tris[o + 2];
          const u = (tx * px + ty * py + tz * pz) * inv;
          if (u < -1e-6 || u > 1.000001) continue;
          const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
          const v = (dx * qx + dy * qy + dz * qz) * inv;
          if (v < -1e-6 || u + v > 1.000001) continue;
          const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
          if (t > 1e-4 && t < tmax) return true;
        }
      }
      if (sp === 0) return false;
      cur = st[--sp];
    }
  }
}
