// Traitements de maillage faits une fois au chargement : simplification par quadriques d'erreur (QEM), normales
// pondérées par la surface avec arêtes vives, occlusion ambiante et courbure cuites au sommet.
import * as THREE from 'three';

// ---------------------------------------------------------------- simplification (Garland-Heckbert)
// mesh = { P: Float32Array | number[], I: number[] } soudé. Renvoie { P, I, err } : err = écart géométrique maximal
// (unités du maillage), qui sert à choisir la distance de bascule du LOD (erreur projetée < 1 pixel).
export function simplify(mesh, target) {
  const P = Float64Array.from(mesh.P), I = Int32Array.from(mesh.I);
  const nv = P.length / 3, nt = I.length / 3;
  const Q = new Float64Array(nv * 10);
  const alive = new Uint8Array(nt).fill(1);
  const vt = Array.from({ length: nv }, () => []);
  for (let t = 0; t < nt; t++) {
    const a = I[3 * t] * 3, b = I[3 * t + 1] * 3, c = I[3 * t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l;
    const d = -(x * P[a] + y * P[a + 1] + z * P[a + 2]);
    const q = [x * x, x * y, x * z, x * d, y * y, y * z, y * d, z * z, z * d, d * d];
    for (let k = 0; k < 3; k++) { const v = I[3 * t + k]; vt[v].push(t); for (let j = 0; j < 10; j++) Q[v * 10 + j] += q[j]; }
  }
  const cost = (a, b, x, y, z) => {
    let e = 0;
    for (const v of [a * 10, b * 10]) {
      e += Q[v] * x * x + 2 * Q[v + 1] * x * y + 2 * Q[v + 2] * x * z + 2 * Q[v + 3] * x + Q[v + 4] * y * y + 2 * Q[v + 5] * y * z + 2 * Q[v + 6] * y
        + Q[v + 7] * z * z + 2 * Q[v + 8] * z + Q[v + 9];
    }
    return e;
  };
  // file de priorité : tas binaire avec invalidation par version de sommet
  const ver = new Int32Array(nv);
  const heap = [];
  const less = (i, j) => heap[i][0] < heap[j][0];
  const push = (e) => {
    heap.push(e); let i = heap.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (!less(i, p)) break; const t = heap[i]; heap[i] = heap[p]; heap[p] = t; i = p; }
  };
  const pop = () => {
    const r = heap[0], l = heap.pop();
    if (heap.length) {
      heap[0] = l; let i = 0;
      for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && less(c + 1, c)) c++; if (!less(c, i)) break; const t = heap[i]; heap[i] = heap[c]; heap[c] = t; i = c; }
    }
    return r;
  };
  const edge = (a, b) => {
    const A = a * 3, B = b * 3;
    let best = null;
    for (const f of [0.5, 0, 1]) {
      const x = P[A] + (P[B] - P[A]) * f, y = P[A + 1] + (P[B + 1] - P[A + 1]) * f, z = P[A + 2] + (P[B + 2] - P[A + 2]) * f;
      const e = Math.max(0, cost(a, b, x, y, z));
      if (!best || e < best[0]) best = [e, a, b, ver[a] + ver[b], x, y, z];
    }
    push(best);
  };
  const seen = new Set();
  for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) {
    const a = I[3 * t + k], b = I[3 * t + (k + 1) % 3], key = a < b ? a * nv + b : b * nv + a;
    if (!seen.has(key)) { seen.add(key); edge(a, b); }
  }
  let left = nt, err = 0;
  while (left > target && heap.length) {
    const [e, a, b, vv, x, y, z] = pop();
    if (ver[a] < 0 || ver[b] < 0 || ver[a] + ver[b] !== vv) continue;
    // refuse un effondrement qui retourne un triangle
    let bad = false;
    for (const v of [a, b]) {
      for (const t of vt[v]) {
        if (!alive[t]) continue;
        const i0 = I[3 * t], i1 = I[3 * t + 1], i2 = I[3 * t + 2];
        if ((i0 === a || i1 === a || i2 === a) && (i0 === b || i1 === b || i2 === b)) continue;
        const g = (i, k) => (i === v ? (k === 0 ? x : k === 1 ? y : z) : P[3 * i + k]);
        const nrm = (f) => {
          const ux = f(i1, 0) - f(i0, 0), uy = f(i1, 1) - f(i0, 1), uz = f(i1, 2) - f(i0, 2);
          const wx = f(i2, 0) - f(i0, 0), wy = f(i2, 1) - f(i0, 1), wz = f(i2, 2) - f(i0, 2);
          return [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx];
        };
        const n0 = nrm((i, k) => P[3 * i + k]), n1 = nrm(g);
        if (n0[0] * n1[0] + n0[1] * n1[1] + n0[2] * n1[2] < 0.15 * Math.hypot(...n0) * Math.hypot(...n1)) { bad = true; break; }
      }
      if (bad) break;
    }
    if (bad) continue;
    P[3 * a] = x; P[3 * a + 1] = y; P[3 * a + 2] = z;
    for (let j = 0; j < 10; j++) Q[a * 10 + j] += Q[b * 10 + j];
    for (const t of vt[b]) {
      if (!alive[t]) continue;
      let has = false;
      for (let k = 0; k < 3; k++) if (I[3 * t + k] === a) has = true;
      if (has) { alive[t] = 0; left--; } else { for (let k = 0; k < 3; k++) if (I[3 * t + k] === b) I[3 * t + k] = a; vt[a].push(t); }
    }
    vt[a] = vt[a].filter((t) => alive[t]);
    ver[b] = -1; ver[a]++;
    if (e > err) err = e;
    const ring = new Set();
    for (const t of vt[a]) for (let k = 0; k < 3; k++) if (I[3 * t + k] !== a) ring.add(I[3 * t + k]);
    for (const o of ring) edge(a, o);
  }
  const map = new Int32Array(nv).fill(-1), op = [], oi = [];
  for (let t = 0; t < nt; t++) {
    if (!alive[t]) continue;
    for (let k = 0; k < 3; k++) {
      const v = I[3 * t + k];
      if (map[v] < 0) { map[v] = op.length / 3; op.push(P[3 * v], P[3 * v + 1], P[3 * v + 2]); }
      oi.push(map[v]);
    }
  }
  return { P: op, I: oi, err: Math.sqrt(err) };
}

// ---------------------------------------------------------------- normales
// Normales pondérées par la surface ; les arêtes de plus de `deg` degrés sont dédoublées (cassures de roche nettes).
export function shadeMesh(mesh, deg = 38) {
  const { P, I } = mesh, nt = I.length / 3, nv = P.length / 3;
  const fn = new Float32Array(nt * 3), fa = new Float32Array(nt * 3);
  const vt = Array.from({ length: nv }, () => []);
  for (let t = 0; t < nt; t++) {
    const a = I[3 * t] * 3, b = I[3 * t + 1] * 3, c = I[3 * t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z) || 1;
    fa[3 * t] = x; fa[3 * t + 1] = y; fa[3 * t + 2] = z;
    fn[3 * t] = x / l; fn[3 * t + 1] = y / l; fn[3 * t + 2] = z / l;
    for (let k = 0; k < 3; k++) vt[I[3 * t + k]].push(t);
  }
  const cos = Math.cos((deg * Math.PI) / 180);
  const pos = [], nrm = [], idx = [];
  const made = new Map();
  for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) {
    const v = I[3 * t + k];
    let x = 0, y = 0, z = 0;
    for (const o of vt[v]) {
      if (fn[3 * o] * fn[3 * t] + fn[3 * o + 1] * fn[3 * t + 1] + fn[3 * o + 2] * fn[3 * t + 2] < cos) continue;
      x += fa[3 * o]; y += fa[3 * o + 1]; z += fa[3 * o + 2];
    }
    const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l;
    const key = v + ':' + Math.round(x * 50) + ',' + Math.round(y * 50) + ',' + Math.round(z * 50);
    let i = made.get(key);
    if (i === undefined) { i = pos.length / 3; pos.push(P[3 * v], P[3 * v + 1], P[3 * v + 2]); nrm.push(x, y, z); made.set(key, i); }
    idx.push(i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  return g;
}

// ---------------------------------------------------------------- occlusion ambiante et courbure
const DIRS = [];
for (let k = 0; k < 14; k++) { // hémisphère de Fibonacci (axe +Z)
  const z = 1 - (k + 0.5) / 16, r = Math.sqrt(1 - z * z), a = k * 2.399963;
  DIRS.push([r * Math.cos(a), r * Math.sin(a), z]);
}
// Rayons lancés depuis chaque sommet dans une grille d'occupation 3D de la géométrie elle-même : quelques
// centaines de microsecondes par type. L'AO multiplie la couleur de sommet ; aCurv reçoit l'arête (+) / le creux (-).
export function bakeVertexAO(g, { strength = 1, floor = true, res = 26, curv = false } = {}) {
  const p = g.attributes.position.array, n = g.attributes.normal.array, idx = g.index.array;
  const nv = p.length / 3;
  g.computeBoundingBox();
  const bb = g.boundingBox, sx = bb.max.x - bb.min.x, sy = bb.max.y - bb.min.y, sz = bb.max.z - bb.min.z;
  const h = Math.max(sx, sy, sz) / res || 1;
  const nx = Math.ceil(sx / h) + 1, ny = Math.ceil(sy / h) + 1, nz = Math.ceil(sz / h) + 1;
  const occ = new Uint8Array(nx * ny * nz);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const e = Math.max(Math.hypot(p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]), Math.hypot(p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]));
    const m = Math.min(24, Math.ceil(e / h));
    for (let i = 0; i <= m; i++) for (let j = 0; j <= m - i; j++) {
      const u = m ? i / m : 0, v = m ? j / m : 0, w = 1 - u - v;
      const X = ((p[a] * w + p[b] * u + p[c] * v - bb.min.x) / h) | 0, Y = ((p[a + 1] * w + p[b + 1] * u + p[c + 1] * v - bb.min.y) / h) | 0, Z = ((p[a + 2] * w + p[b + 2] * u + p[c + 2] * v - bb.min.z) / h) | 0;
      occ[X + nx * (Y + ny * Z)] = 1;
    }
  }
  const ao = new Float32Array(nv);
  const steps = 8;
  for (let i = 0; i < nv; i++) {
    const N0 = n[3 * i], N1 = n[3 * i + 1], N2 = n[3 * i + 2];
    // base orthonormée (Duff)
    const s = N2 >= 0 ? 1 : -1, a = -1 / (s + N2), b = N0 * N1 * a;
    const tx = 1 + s * N0 * N0 * a, ty = s * b, tz = -s * N0, ux = b, uy = s + N1 * N1 * a, uz = -N1;
    let open = 0;
    for (let k = 0; k < DIRS.length; k++) {
      const d = DIRS[k];
      const dx = tx * d[0] + ux * d[1] + N0 * d[2], dy = ty * d[0] + uy * d[1] + N1 * d[2], dz = tz * d[0] + uz * d[1] + N2 * d[2];
      let hit = 0;
      for (let q = 0; q < steps; q++) {
        const r = h * (1.8 + q * 1.15);
        const Y = (p[3 * i + 1] + dy * r - bb.min.y) / h;
        if (Y < 0) { hit = floor ? 1 - q / (steps * 1.2) : 0; break; }
        const X = (p[3 * i] + dx * r - bb.min.x) / h, Z = (p[3 * i + 2] + dz * r - bb.min.z) / h;
        if (X < 0 || Z < 0 || X >= nx || Y >= ny || Z >= nz) break;
        if (occ[(X | 0) + nx * ((Y | 0) + ny * (Z | 0))]) { hit = 1 - q / (steps * 1.4); break; }
      }
      open += 1 - hit;
    }
    ao[i] = 1 - strength * (1 - open / DIRS.length);
  }
  const col = g.attributes.color ? g.attributes.color.array : new Float32Array(nv * 3).fill(1);
  for (let i = 0; i < nv; i++) { const k = ao[i]; col[3 * i] *= k; col[3 * i + 1] *= k; col[3 * i + 2] *= k; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (curv) g.setAttribute('aCurv', new THREE.BufferAttribute(curvature(g), 1));
  return g;
}

// Courbure signée approchée : angle moyen entre la normale et les arêtes incidentes (arête saillante > 0).
export function curvature(g) {
  const p = g.attributes.position.array, n = g.attributes.normal.array, idx = g.index.array, nv = p.length / 3;
  const sum = new Float32Array(nv), cnt = new Float32Array(nv);
  const key = new Map(), rep = new Int32Array(nv);
  for (let i = 0; i < nv; i++) {
    const k = Math.round(p[3 * i] * 4096) + ',' + Math.round(p[3 * i + 1] * 4096) + ',' + Math.round(p[3 * i + 2] * 4096);
    const o = key.get(k); if (o === undefined) { key.set(k, i); rep[i] = i; } else rep[i] = o;
  }
  for (let t = 0; t < idx.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = idx[t + k], b = idx[t + (k + 1) % 3];
    let x = p[3 * b] - p[3 * a], y = p[3 * b + 1] - p[3 * a + 1], z = p[3 * b + 2] - p[3 * a + 2];
    const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l;
    const da = -(x * n[3 * a] + y * n[3 * a + 1] + z * n[3 * a + 2]), db = x * n[3 * b] + y * n[3 * b + 1] + z * n[3 * b + 2];
    sum[rep[a]] += da; cnt[rep[a]]++; sum[rep[b]] += db; cnt[rep[b]]++;
  }
  const out = new Float32Array(nv);
  for (let i = 0; i < nv; i++) { const r = rep[i]; out[i] = Math.max(-1, Math.min(1, (sum[r] / (cnt[r] || 1)) * 2.2)); }
  return out;
}

// Icosphère soudée { P, I } (base des rochers).
export function icoSphere(detail) {
  const t = (1 + Math.sqrt(5)) / 2;
  const P = [-1, t, 0, 1, t, 0, -1, -t, 0, 1, -t, 0, 0, -1, t, 0, 1, t, 0, -1, -t, 0, 1, -t, t, 0, -1, t, 0, 1, -t, 0, -1, -t, 0, 1];
  let I = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];
  for (let k = 0; k < P.length; k += 3) { const l = Math.hypot(P[k], P[k + 1], P[k + 2]); P[k] /= l; P[k + 1] /= l; P[k + 2] /= l; }
  for (let d = 0; d < detail; d++) {
    const mid = new Map(), J = [];
    const m = (a, b) => {
      const k = a < b ? a * 65536 + b : b * 65536 + a;
      let i = mid.get(k);
      if (i === undefined) {
        const x = P[3 * a] + P[3 * b], y = P[3 * a + 1] + P[3 * b + 1], z = P[3 * a + 2] + P[3 * b + 2], l = Math.hypot(x, y, z);
        i = P.length / 3; P.push(x / l, y / l, z / l); mid.set(k, i);
      }
      return i;
    };
    for (let t2 = 0; t2 < I.length; t2 += 3) {
      const a = I[t2], b = I[t2 + 1], c = I[t2 + 2], ab = m(a, b), bc = m(b, c), ca = m(c, a);
      J.push(a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca);
    }
    I = J;
  }
  return { P, I };
}
