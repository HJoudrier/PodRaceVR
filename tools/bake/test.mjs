// Tests du précalcul : node tools/bake/test.mjs [circuit]
import './hooks.mjs';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { buildBVH, Tracer } from './bvh.mjs';
import { solve, encode, nearestValid } from './bake.mjs';
import { shIrradiance, rasterize } from './scene.mjs';
import { filterPlane, unfilterPlane, parseBake, composeAtlas } from '../../js/gfx/bakeCodec.js';
import { LightAtlas } from '../../js/gfx/bakeAtlas.js';
import { mulberry32 } from '../../js/util.js';

let done = 0;
const test = async (name, fn) => { await fn(); done++; console.log('ok  ' + name); };
const near = (a, b, tol, m) => assert.ok(Math.abs(a - b) <= tol, `${m} : ${a} au lieu de ${b} (tolérance ${tol})`);

// Scène de synthèse : faces rectangulaires [origine, u, v] (normale u x v), chacune avec son rectangle de texels.
function quads(list, { sh0 = 0, sun = [0, 0, 0], sunDir = [0, 1, 0], albedo = 0.5, emission = 0, planes = [] } = {}) {
  const pos = [], nrm = [], idx = [], lm = [], S = 32;
  list.forEach(([o, u, v], k) => {
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n), x = (k % 4) * 48 + 8, y = Math.floor(k / 4) * 48 + 8;
    for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { for (let c = 0; c < 3; c++) { pos.push(o[c] + u[c] * a + v[c] * b); nrm.push(n[c] / l); } lm.push([x + a * S, y + b * S]); }
    const b = k * 4; idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  });
  const nT = idx.length / 3, sab = (A) => { const r = new A.constructor(new SharedArrayBuffer(A.byteLength)); r.set(A); return r; };
  const triN = [];
  for (let t = 0; t < nT; t++) triN.push(...nrm.slice(idx[t * 3] * 3, idx[t * 3] * 3 + 3));
  const position = Float32Array.from(pos), sh = new Float64Array(27);
  sh[0] = sh[1] = sh[2] = sh0 / 0.282095;
  const attr = (array, itemSize) => ({ array, itemSize });
  return {
    atlas: { w: 200, h: 104, copies: [], terrain: null }, position, index: Uint32Array.from(idx), nT, triN: sab(Float32Array.from(triN)),
    triLm: sab(Float32Array.from(idx.flatMap((i) => lm[i]))), triFlag: sab(new Uint8Array(nT)), lamps: new Float32Array(0), planes: Float64Array.from(planes), light: { sh, sun, sunDir },
    meshes: [{ g: { attributes: { position: attr(position, 3), normal: attr(Float32Array.from(nrm), 3) } }, idx: Uint32Array.from(idx), start: 0, fn: (x, y, z, ny, vc, o) => { o[0] = o[1] = o[2] = albedo; o[3] = o[4] = o[5] = emission; } }],
    track: { N: 4, tunnel: [0, 0, 0, 0], tunnels: [], frameAt: (q, f) => Object.assign(f, { x: 0.5, y: 0, z: 0.5, rx: 1, rz: 0, e: 0.1, i: 0 }) },
  };
}
const box = [[[0, 0, 0], [0, 0, 1], [1, 0, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 0], [1, 0, 0], [0, 1, 0]], [[0, 0, 1], [0, 1, 0], [1, 0, 0]], [[0, 0, 0], [0, 1, 0], [0, 0, 1]], [[1, 0, 0], [0, 0, 1], [0, 1, 0]]];
const values = (R) => { const o = []; for (let i = 0; i < R.H.cover.length; i++) if (R.H.cover[i]) o.push(R.ind[i * 3]); return o; };
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;

await test('intersections : BVH identique à la force brute', () => {
  const rnd = mulberry32(3), n = 900, pos = new Float32Array(n * 9), idx = Uint32Array.from({ length: n * 3 }, (_, i) => i);
  for (let t = 0; t < n; t++) { const c = [rnd() * 10, rnd() * 10, rnd() * 10]; for (let k = 0; k < 9; k++) pos[t * 9 + k] = c[k % 3] + rnd() * 1.4 - 0.7; }
  const T = new Tracer(buildBVH(pos, idx));
  let hits = 0;
  for (let r = 0; r < 4000; r++) {
    const o = [rnd() * 12 - 1, rnd() * 12 - 1, rnd() * 12 - 1], d = [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5], l = Math.hypot(...d);
    for (let k = 0; k < 3; k++) d[k] /= l;
    let best = 1e9;
    for (let t = 0; t < n; t++) {
      const p = (k, c) => pos[t * 9 + k * 3 + c], e1 = [0, 1, 2].map((c) => p(1, c) - p(0, c)), e2 = [0, 1, 2].map((c) => p(2, c) - p(0, c));
      const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      const P = cr(d, e2), det = dot(e1, P); if (Math.abs(det) < 1e-12) continue;
      const s = [0, 1, 2].map((c) => o[c] - p(0, c)), u = dot(s, P) / det, Q = cr(s, e1), v = dot(d, Q) / det, z = dot(e2, Q) / det;
      if (u >= 0 && v >= 0 && u + v <= 1 && z > 1e-4 && z < best) best = z;
    }
    const h = T.closest(...o, ...d, 1e9);
    assert.equal(h, best < 1e9);
    if (h) { hits++; near(T.t, best, 1e-3, 'distance'); }
    assert.equal(T.any(...o, ...d, 1e9), best < 1e9);
  }
  assert.ok(hits > 500);
});

await test('ciel uniforme : une surface dégagée reçoit pi', async () => {
  const R = await solve(quads([box[0]], { sh0: 1 }), { spp: 48, workers: 1 });
  for (const v of values(R)) near(v, Math.PI, 0.02, 'éclairement');
});

await test('four : boîte fermée émissive, radiosité e / (1 - albédo)', async () => {
  const R = await solve(quads(box, { emission: 0.5, albedo: 0.5 }), { spp: 64, workers: 1 }), v = values(R);
  near(mean(v), Math.PI, 0.03 * Math.PI, 'éclairement moyen'); // (7 rebonds sur une série de raison 1/2)
  assert.ok(R.stats.buried === 0, 'aucun texel intérieur ne doit être jugé enfoui');
});

await test('conservation : une boîte fermée sans source reste noire', async () => {
  const R = await solve(quads(box, { sh0: 5, sun: [9, 9, 9], albedo: 0.85 }), { spp: 48, workers: 1 });
  assert.ok(Math.max(...values(R)) < 1e-6, 'fuite de lumière');
  assert.equal(R.sun.reduce((a, b) => a + b, 0), 0);
});

await test('transfert : un sol nu renvoie au plus son albédo', async () => {
  // plafond au-dessus d'un sol au soleil : éclairement du plafond < albédo x soleil
  const R = await solve(quads([[[-20, 0, -20], [0, 0, 40], [40, 0, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, 1]]], { sun: [3, 3, 3], sunDir: [0.6, 0.8, 0], albedo: 0.5 }), { spp: 64, workers: 1 });
  const c = []; for (let i = 0; i < R.H.cover.length; i++) if (R.H.cover[i] && R.H.nrm[i * 3 + 1] < 0) c.push(R.ind[i * 3]);
  assert.ok(mean(c) > 0.3 && mean(c) < 0.5 * 3 * 0.8, `plafond ${mean(c)}`);
});

await test('SH : éclairement d\'un ciel constant', () => { const c = new Float64Array(27); c[0] = 1 / 0.282095; near(shIrradiance(c, 0.3, 0.5, 0.81)[0], Math.PI, 1e-3, 'E'); });

await test('codec : filtre réversible et fidélité', () => {
  const rnd = mulberry32(9), a = Uint8Array.from({ length: 64 * 48 }, () => rnd() * 256);
  assert.deepEqual(unfilterPlane(filterPlane(a, 64, 48), 64, 48), a);
  const w = 64, h = 32, n = (w * h) / 4, ind = new Float32Array(n * 3), known = new Uint8Array(n).fill(1), sun = new Uint8Array(w * h);
  for (let i = 0; i < n; i++) { const x = (i % 32) / 32; ind[i * 3] = 0.2 + x; ind[i * 3 + 1] = 0.3 + 0.5 * x; ind[i * 3 + 2] = 0.1 + 0.2 * x; }
  sun.fill(255, 0, (w * h) / 2);
  const track = { N: 4, px: [0, 0, 0, 0], pz: [0, 0, 0, 0], rx: [1, 1, 1, 1], rz: [0, 0, 0, 0], width: [4, 4, 4, 4], def: { id: 'x' }, bakeHash: 'h' };
  const probes = new Float32Array(12 * 13).fill(0.1);
  const f = parseBake(new Uint8Array(zlib.gunzipSync(encode({ atlas: { w, h }, track, env: { track, heightAt: () => 0 }, light: { source: 't', sun: [1, 1, 1] } }, { ind, known, sun, probes, nS: 1, S: { sunDir: [0, 1, 0] } }))));
  const [m] = composeAtlas(f);
  for (let y = 4; y < h - 4; y++) for (let x = 6; x < w - 6; x++) {
    const o = (y * w + x) * 4, X = ((x + 0.5) / 2 - 0.5) / 32;
    [[0.2 + X, 0], [0.3 + 0.5 * X, 1], [0.1 + 0.2 * X, 2]].forEach(([e, q]) => near((m.data[o + q] / 255) ** 2 * f.head.scale, e, 0.03 + 0.03 * e, 'éclairement décodé'));
    assert.equal(m.data[o + 3], y < h / 2 ? 255 : 0);
  }
});

await test('atlas : aucun recouvrement, raccords alignés', () => {
  const A = new LightAtlas(0, 1000, 0, 900), used = new Map(), take = (r, w, h) => { for (let y = r.y; y < r.y + h; y += 4) for (let x = r.x; x < r.x + w; x += 4) { const k = x + y * 4096; assert.ok(!used.has(k), 'recouvrement'); used.set(k, 1); } };
  const lens = Array.from({ length: 70 }, (_, i) => 100 + (i % 7) * 5);
  for (const s of A.strip(lens, 0.6, 88, true)) take(s, s.n, s.across);
  for (const s of A.strip(lens.slice(0, 20), 0.8, 72)) take(s, s.n, s.across);
  for (let i = 0; i < 40; i++) { const r = A.rect(20 + i, 24, true); take(r, r.n, r.across); }
  take({ x: A.terrain.ax, y: A.terrain.ay }, A.terrain.nx, A.terrain.nz);
  A.finish();
  for (const k of used.keys()) { assert.ok((k % 4096) < A.w); assert.ok(Math.floor(k / 4096) < A.h); }
  for (const c of A.copies) for (const v of Object.values(c)) assert.equal(v % 4, 0);
});

await test('remplissage : le voisin valide le plus proche', () => {
  const v = new Uint8Array(100), o = new Uint32Array(100); v[55] = 1;
  nearestValid(v, 10, 10, 20, o);
  assert.ok(o.every((x) => x === 55));
});

await test('circuit réel : aucun NaN, déterminisme de la géométrie', async () => {
  const { buildScene } = await import('./scene.mjs');
  const id = process.argv[2] || 'orokhal', a = buildScene(id), b = buildScene(id);
  assert.equal(a.track.bakeHash, b.track.bakeHash);
  for (const k of ['position', 'triLm', 'lamps']) assert.deepEqual(a[k], b[k]);
  const X = rasterize(a, 2, true);
  for (const k of ['pos', 'nrm', 'alb', 'emi', 'du', 'dv']) assert.ok(X[k].every(Number.isFinite), k);
  const R = await solve(a, { spp: 32, workers: 2 });
  assert.ok(R.ind.every((v) => Number.isFinite(v) && v >= 0), 'éclairement');
  assert.ok(R.probes.every(Number.isFinite), 'sondes');
  assert.ok(R.stats.buried < 0.2);
});
console.log(`${done} tests réussis`);
process.exit(0);
