// Ensembles potentiellement visibles (PVS) par tronçon de piste : les falaises et les collines des tunnels masquent
// une grande partie du décor et du terrain. Calcul étalé sur les premières images (budget par image), en partant du
// tronçon de la caméra ; tant qu'un tronçon n'est pas prêt, rien n'y est éliminé. Rayons lancés dans une carte 2,5D
// d'occulteurs ; volontairement prudent (occulteurs rétrécis, point de vue surélevé, plusieurs cibles par boîte).
const CELL = 12, SEG = 10;

export function buildVisibility(env, cells) {
  const t = env.track, N = t.N;
  let any = false;
  for (let i = 0; i < N && !any; i++) any = t.wallH[i] > 15 || !!t.tunnel[i];
  if (!any) return null;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < N; i++) { x0 = Math.min(x0, t.px[i]); x1 = Math.max(x1, t.px[i]); z0 = Math.min(z0, t.pz[i]); z1 = Math.max(z1, t.pz[i]); }
  x0 -= 100; z0 -= 100;
  const w = Math.ceil((x1 + 100 - x0) / CELL), h = Math.ceil((z1 + 100 - z0) / CELL);
  const occ = new Float32Array(w * h).fill(-1e5);
  const mark = (i, lat, top) => {
    const k = Math.floor((t.pz[i] + t.rz[i] * lat - z0) / CELL) * w + Math.floor((t.px[i] + t.rx[i] * lat - x0) / CELL);
    if (occ[k] < top) occ[k] = top;
  };
  const city = env.elevated || env.theme.wallStyle === 'city';
  for (const T of t.tunnels) { const n = (T.i1 - T.i0 + N) % N; for (let k = 3; k < n - 3; k++) { const i = (T.i0 + k) % N, e = t.width[i] / 2; for (let l = -(e + 14); l <= e + 14; l += 6) mark(i, l, t.py[i] + T.h + (city ? 20 : 0)); } }
  for (let i = 0; i < N; i++) {
    const H = t.wallH[i], e = t.width[i] / 2;
    if (H > 15) for (let l = e + 15; l <= e + 50; l += 6) { mark(i, l, t.py[i] + H - 3); mark(i, -l, t.py[i] + H - 3); }
  }
  // un rayon passe-t-il au-dessus de tous les occulteurs ?
  const clear = (ax, ay, az, bx, by, bz) => {
    const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz), n = Math.ceil(L / (CELL * 0.8));
    const sx = dx / n, sy = (by - ay) / n, sz = dz / n;
    let u = (ax - x0) / CELL, v = (az - z0) / CELL, y = ay; const su = sx / CELL, sv = sz / CELL;
    for (let k = 0; k < n; k++) { u += su; v += sv; y += sy; if (u < 0 || v < 0 || u >= w || v >= h) { if ((u < 0 && su <= 0) || (v < 0 && sv <= 0) || (u >= w && su >= 0) || (v >= h && sv >= 0)) return true; continue; } if (occ[(v | 0) * w + (u | 0)] > y) return false; }
    return true;
  };
  // cibles : cellules d'instances puis dalles de terrain
  const targets = cells.map((c) => [c.x0, c.y1, c.z0, c.x1, c.z1]);
  const tiles = env.terrainTiles;
  for (const m of tiles) { const b = m.geometry.boundingBox; targets.push([b.min.x, b.max.y + 1, b.min.z, b.max.x, b.max.z]); }
  const words = Math.ceil(targets.length / 32), segs = Math.ceil(N / SEG);
  const bits = new Uint32Array(words * segs);
  const portal = (i, dir) => { // extrémité du tunnel atteinte en ligne droite depuis i ?
    let j = i, k = 0;
    while (t.tunnel[j] && k < N) { j = (j + dir + N) % N; k++; }
    const dx = t.px[j] - t.px[i], dz = t.pz[j] - t.pz[i], L2 = dx * dx + dz * dz || 1;
    for (let q = i; q !== j; q = (q + dir + N) % N) { const u = ((t.px[q] - t.px[i]) * dx + (t.pz[q] - t.pz[i]) * dz) / L2; if (Math.hypot(t.px[i] + dx * u - t.px[q], t.pz[i] + dz * u - t.pz[q]) > t.width[q] * 0.95) return -1; }
    return j;
  };
  const ready = new Uint8Array(segs);
  const eyes = [];
  const compute = (s) => {
    eyes.length = 0;
    for (const o of [0, SEG >> 1, SEG]) {
      const i = (s * SEG + o) % N;
      if (t.tunnel[i]) { for (const d of [-1, 1]) { const j = portal(i, d); if (j >= 0) eyes.push([t.px[j], t.py[j] + 14, t.pz[j]]); } continue; }
      const l = t.width[i] * 0.45;
      for (const q of [0, -l, l]) eyes.push([t.px[i] + t.rx[i] * q, t.py[i] + 14, t.pz[i] + t.rz[i] * q]);
    }
    for (let k = 0; k < targets.length; k++) {
      const b = targets[k], cx = (b[0] + b[3]) / 2, cz = (b[2] + b[4]) / 2;
      let vis = false;
      for (const e of eyes) {
        vis = (e[0] > b[0] - 30 && e[0] < b[3] + 30 && e[2] > b[2] - 30 && e[2] < b[4] + 30) || clear(e[0], e[1], e[2], cx, b[1], cz);
        for (let q = 0; q < 8 && !vis; q++) vis = clear(e[0], e[1], e[2], q < 3 ? b[0] : q < 6 ? b[3] : cx, b[1], q % 3 === 0 ? b[2] : q % 3 === 1 ? b[4] : cz);
        if (vis) break;
      }
      if (vis) bits[s * words + (k >> 5)] |= 1 << (k & 31);
    }
    ready[s] = 1;
  };
  const nn = { d: 0, i: -1 };
  let cur = -2, todo = segs, next = 0;
  return {
    bits,
    // avance le calcul pendant au plus `ms` millisecondes, tronçons suivants d'abord
    step(x, z, ms) {
      if (!todo) return;
      env.grid.nearest(x, z, 60, nn);
      if (nn.i >= 0) next = Math.floor(nn.i / SEG);
      const end = performance.now() + ms;
      do { while (ready[next % segs]) next++; compute(next % segs); todo--; } while (todo && performance.now() < end);
    },
    // décalage dans `bits` du tronçon de la caméra ; -1 hors de la piste (menu, vue libre) : tout est visible
    at(x, z) {
      env.grid.nearest(x, z, 60, nn);
      if (nn.i < 0 || nn.d > t.width[nn.i] / 2 + 8) return -1;
      const s = Math.floor(nn.i / SEG);
      return ready[s] ? s * words : -1;
    },
    applyTiles(off) {
      if (off === cur) return; cur = off;
      for (let k = 0; k < tiles.length; k++) { const j = cells.length + k; tiles[k].visible = !!(bits[off + (j >> 5)] & (1 << (j & 31))); }
    },
    showTiles() { if (cur === -1) return; cur = -1; for (const m of tiles) m.visible = true; },
  };
}
