// Sculpte et simplifie hors ligne les rochers du décor : produit js/gfx/geo/props/rockData.js (positions sur 16 bits,
// indices, erreur géométrique de chaque niveau). Usage : node tools/geo/rocks.mjs
import fs from 'node:fs';
import { registerHooks } from 'node:module';
const ROOT = new URL('../../', import.meta.url).href;
registerHooks({ resolve: (s, c, n) => (s === 'three' ? { url: ROOT + 'lib/three.module.min.js', format: 'module', shortCircuit: true } : n(s, c)), load: (u, c, n) => n(u, u.endsWith('.js') ? { ...c, format: 'module' } : c) });
const { mulberry32 } = await import(ROOT + 'js/util.js');
const { icoSphere } = await import(ROOT + 'js/gfx/geo/process.js');
const { ridged3, vnoise3, vnoise2 } = await import(ROOT + 'js/gfx/geo/noise.js');

// ---------------------------------------------------------------- simplification (Garland-Heckbert)
// mesh = { P: Float32Array | number[], I: number[] } soudé. Renvoie { P, I, err } : err = écart géométrique maximal
// (unités du maillage), qui sert à choisir la distance de bascule du LOD (erreur projetée < 1 pixel).
function simplify(mesh, target) {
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

// Rocher unité (rayon ~1, base aplatie) : on rabote une icosphère par des plans de fracture, puis on creuse.
function sculpt(seed, { planes = 11, ridge = 0.2, flat = 0.8, ledge = 0.05, sx = 1, sz = 0.85 } = {}) {
  const m = icoSphere(3), P = m.P, rnd = mulberry32(seed * 977 + 5);
  const cuts = [];
  for (let k = 0; k < planes; k++) {
    const y = rnd() * 1.5 - 0.6, a = rnd() * 6.283, r = Math.sqrt(Math.max(0, 1 - Math.min(1, y * y)));
    const l = Math.hypot(r, y);
    cuts.push([(Math.cos(a) * r) / l, y / l, (Math.sin(a) * r) / l, 0.56 + rnd() * 0.32]);
  }
  for (let i = 0; i < P.length; i += 3) {
    let x = P[i], y = P[i + 1], z = P[i + 2];
    for (const c of cuts) {
      const d = x * c[0] + y * c[1] + z * c[2] - c[3];
      if (d > 0) { x -= c[0] * d * 0.94; y -= c[1] * d * 0.94; z -= c[2] * d * 0.94; }
    }
    const k = 1 + ridge * (ridged3(x * 1.5 + seed, y * 1.5, z * 1.5, 3) - 0.55) + 0.06 * vnoise3(x * 5 + seed, y * 5, z * 5);
    const s = ledge * Math.round(vnoise2(y * 7 + seed, 0.5) * 2); // bancs horizontaux en saillie
    x *= (k + s) * sx; z *= (k + s) * sz; y *= k * flat;
    if (y < -0.34) y = -0.34 + (y + 0.34) * 0.12;
    P[i] = x; P[i + 1] = y; P[i + 2] = z;
  }
  return m;
}

const b64 = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
const out = [];
for (const [seed, opt] of [[3, {}], [8, { planes: 15, flat: 1.05, sx: 0.85, ledge: 0.07 }]]) {
  let m = sculpt(seed, opt), acc = 0;
  const lods = [];
  for (const target of [460, 130, 36]) {
    m = simplify(m, target); acc += m.err;
    lods.push(`{ err: ${acc.toFixed(5)}, p: '${b64(Int16Array.from(m.P, (v) => Math.round(v * 16384)))}', i: '${b64(Uint16Array.from(m.I))}' }`);
  }
  out.push(`  ${seed}: [\n    ${lods.join(',\n    ')},\n  ],`);
}
fs.writeFileSync(new URL('../../js/gfx/geo/props/rockData.js', import.meta.url), `// Fichier généré par tools/geo/rocks.mjs : ne pas modifier à la main.\nexport const ROCKS = {\n${out.join('\n')}\n};\n`);
