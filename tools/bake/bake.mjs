// Précalcul de l'éclairage des circuits : node tools/bake/bake.mjs --tracks a,b | --all [--spp 96] [--workers 3] [--out DIR]
//
// 1. géométrie du jeu -> texels (position, normale, albédo, émission) et hiérarchie de volumes englobants ;
// 2. visibilité du soleil par texel (disque solaire échantillonné) et luminaires visés explicitement ;
// 3. chemins diffus : premiers impacts mémorisés, rebonds itérés jusqu'à convergence dans l'espace de la carte
//    (cache de radiance), débruitage, puis collecte finale avec davantage de rayons, débruitage ;
// 4. sondes SH le long de la piste ; 5. remplissage des marges et raccords ; 6. encodage.
import { Worker } from 'node:worker_threads';
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildScene, rasterize, trackIds } from './scene.mjs';
import { buildBVH } from './bvh.mjs';
import { skyTable } from './integrate.mjs';
import { MAGIC, filterPlane } from '../../js/gfx/bakeCodec.js';

const sab = (T, n) => new T(new SharedArrayBuffer(Math.max(8, n * T.BYTES_PER_ELEMENT)));
const HERE = path.dirname(fileURLToPath(import.meta.url));
const BOUNCES = 7;           // l'énergie restante est < 0,85^8 dans le pire cas (neige), négligeable ailleurs
const SPP0 = 24;             // rayons mémorisés pour les rebonds
const SUN_RADIUS = 0.009;    // rayon angulaire du soleil (rad) : pénombre de 0,45 m par 25 m de hauteur
export const PROBES = { every: 4, lat: [-0.85, -0.3, 0.3, 0.85], h: [1.5, 7, 20], spp: 160 };

// Texel valide le plus proche (parcours en largeur, `rings` pas au plus) : marges, texels enfouis.
export function nearestValid(valid, w, h, rings, out) {
  const n = w * h, dist = new Uint8Array(n).fill(255);
  let q = [];
  for (let i = 0; i < n; i++) { out[i] = i; if (valid[i]) { dist[i] = 0; } }
  for (let i = 0; i < n; i++) if (valid[i]) { const x = i % w; if ((x && !valid[i - 1]) || (x < w - 1 && !valid[i + 1]) || (i >= w && !valid[i - w]) || (i < n - w && !valid[i + w])) q.push(i); }
  for (let r = 1; r <= rings && q.length; r++) {
    const next = [];
    for (const i of q) {
      const x = i % w;
      for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= n || dist[j] !== 255) continue;
        dist[j] = r; out[j] = out[i]; next.push(j);
      }
    }
    q = next;
  }
  return dist;
}

class Pool {
  constructor(n, S) {
    this.next = sab(Int32Array, 1);
    this.w = Array.from({ length: n }, () => new Worker(path.join(HERE, 'worker.mjs'), { workerData: { S, next: this.next } }));
  }
  run(kernel, count, block, arg) {
    Atomics.store(this.next, 0, 0);
    return Promise.all(this.w.map((w) => new Promise((ok, ko) => {
      w.once('message', () => { w.off('error', ko); ok(); });
      w.once('error', ko);
      w.postMessage({ kernel, count, block, arg });
    })));
  }
  close() { return Promise.all(this.w.map((w) => w.terminate())); }
}

// Grille spatiale des luminaires (rayon d'influence R) : liste compacte par cellule.
export function lampGrid(lamps, R = 42, cell = 24) {
  const n = lamps.length / 14;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < n; i++) { x0 = Math.min(x0, lamps[i * 14]); x1 = Math.max(x1, lamps[i * 14]); z0 = Math.min(z0, lamps[i * 14 + 2]); z1 = Math.max(z1, lamps[i * 14 + 2]); }
  if (!n) return { lampCell: Float64Array.of(0, 0, cell, 0, 0), lampStart: sab(Uint32Array, 1), lampItems: sab(Uint32Array, 1) };
  x0 -= R; z0 -= R;
  const cx = Math.ceil((x1 + R - x0) / cell), cz = Math.ceil((z1 + R - z0) / cell), L = Array.from({ length: cx * cz }, () => []);
  for (let i = 0; i < n; i++) {
    const x = lamps[i * 14], z = lamps[i * 14 + 2];
    for (let j = Math.max(0, Math.floor((z - R - z0) / cell)); j <= Math.min(cz - 1, Math.floor((z + R - z0) / cell)); j++) for (let k = Math.max(0, Math.floor((x - R - x0) / cell)); k <= Math.min(cx - 1, Math.floor((x + R - x0) / cell)); k++) {
      const dx = Math.max(x0 + k * cell - x, 0, x - (x0 + (k + 1) * cell)), dz = Math.max(z0 + j * cell - z, 0, z - (z0 + (j + 1) * cell));
      if (dx * dx + dz * dz < R * R) L[j * cx + k].push(i);
    }
  }
  const lampStart = sab(Uint32Array, cx * cz + 1), items = [];
  L.forEach((l, i) => { lampStart[i] = items.length; for (const v of l) items.push(v); });
  lampStart[cx * cz] = items.length;
  const lampItems = sab(Uint32Array, items.length); lampItems.set(items);
  return { lampCell: Float64Array.of(x0, z0, cell, cx, cz), lampStart, lampItems };
}

// Calcule l'éclairage d'une scène ; renvoie les tableaux flottants (indirect, soleil, sondes) avant encodage.
export async function solve(scene, { spp = 96, workers = 3, log = () => {} } = {}) {
  const t0 = performance.now(), lap = (n) => log(`  ${n} ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  const { atlas, track } = scene;
  const F = rasterize(scene, 1, false), H = rasterize(scene, 2, true);
  lap('texels');
  const bvh = buildBVH(scene.position, scene.index);
  lap('hiérarchie');
  const n2 = H.w * H.h, nF = F.w * F.h;
  const collect = (R) => { let c = 0; for (let i = 0; i < R.cover.length; i++) c += R.cover[i]; const l = sab(Uint32Array, c); for (let i = 0, k = 0; i < R.cover.length; i++) if (R.cover[i]) l[k++] = i; return l; };
  const list = collect(H), sunList = collect(F);
  const texel = sab(Float32Array, n2); // étendue moyenne d'un texel (m)
  for (const o of list) { const k = o * 3; texel[o] = Math.max(0.2, (Math.hypot(H.du[k], H.du[k + 1], H.du[k + 2]) + Math.hypot(H.dv[k], H.dv[k + 1], H.dv[k + 2])) / 2); }

  // sondes : quelques positions latérales et hauteurs, tous les `every` échantillons
  const nS = Math.floor(track.N / PROBES.every), nP = nS * PROBES.lat.length * PROBES.h.length, probeP = sab(Float32Array, nP * 3), f = {};
  for (let s = 0, o = 0; s < nS; s++) {
    if (track.spatial) {
      for (const l of PROBES.lat) for (const h of PROBES.h) { track.probePoint((s * track.N) / nS, l, h, f.o || (f.o = [])); probeP[o++] = f.o[0]; probeP[o++] = f.o[1]; probeP[o++] = f.o[2]; }
      continue;
    }
    track.frameAt((s * track.N) / nS, f);
    const tn = track.tunnel[f.i] ? track.tunnels.find((t) => (f.i - t.i0 + track.N) % track.N <= (t.i1 - t.i0 + track.N) % track.N) : null;
    for (const l of PROBES.lat) for (const h of PROBES.h) {
      const lat = l * f.e;
      // sous une voûte, les sondes hautes restent sous la paroi
      const top = tn ? Math.min(7, tn.h * 0.5) + Math.sqrt(1 - l * l) * (tn.h - Math.min(7, tn.h * 0.5)) - 0.9 : Infinity;
      probeP[o++] = f.x + f.rx * lat; probeP[o++] = f.y + Math.min(h, top); probeP[o++] = f.z + f.rz * lat;
    }
  }

  const S = {
    bvh, triLm: scene.triLm, triFlag: scene.triFlag, triN: scene.triN, planes: scene.planes, skyT: skyTable(scene.light),
    w2: H.w, h2: H.h, wF: F.w, list, pos: H.pos, nrm: H.nrm, face: H.face, du: H.du, dv: H.dv, texel,
    sunList, posF: F.pos, nrmF: F.nrm, faceF: F.face, duF: F.du, dvF: F.dv, vis: sab(Uint8Array, nF),
    sunDir: Float64Array.from(scene.light.sunDir.toArray ? scene.light.sunDir.toArray() : scene.light.sunDir), sunRadius: SUN_RADIUS,
    lamps: scene.lamps, ...lampGrid(scene.lamps), lampE: sab(Float32Array, n2 * 3),
    sky: sab(Float32Array, n2 * 3), acc: sab(Float32Array, n2 * 3), cnt: sab(Uint16Array, n2), back: sab(Uint8Array, n2), hits: sab(Uint32Array, list.length * SPP0),
    rad: sab(Float32Array, n2 * 3), ind: sab(Float32Array, n2 * 3), tmp: sab(Float32Array, n2 * 3), remap: sab(Uint32Array, n2),
    spp0: SPP0, spp1: Math.max(8, spp - SPP0), probeP, probeOut: sab(Float32Array, nP * 13), probeBack: sab(Uint8Array, nP), sppP: PROBES.spp,
  };
  const pool = new Pool(workers, S);
  try {
    await pool.run('sun', sunList.length, 4096);
    await pool.run('lamps', list.length, 2048);
    lap('soleil et luminaires');
    await pool.run('gather', list.length, 1024, 0);
    lap('chemins');

    // texels enfouis (plus de 30 % des rayons touchent un dos de surface) : invalides, remplacés par leur voisin
    const valid = new Uint8Array(n2);
    for (const o of list) valid[o] = S.back[o] < 76 ? 1 : 0;
    nearestValid(valid, H.w, H.h, 12, S.remap);
    const sunE = sab(Float32Array, n2 * 3), sd = S.sunDir, sc = scene.light.sun;
    const cs = new Float32Array(n2);
    for (const o of list) {
      const x = (o % H.w) * 2, y = ((o / H.w) | 0) * 2, k = o * 3;
      let v = 0, c = 0;
      for (const q of [y * F.w + x, y * F.w + x + 1, (y + 1) * F.w + x, (y + 1) * F.w + x + 1]) if (F.cover[q]) { v += S.vis[q]; c++; }
      cs[o] = Math.max(0, H.nrm[k] * sd[0] + H.nrm[k + 1] * sd[1] + H.nrm[k + 2] * sd[2]);
      const e = c ? (v / (255 * c)) * cs[o] : 0;
      for (let q = 0; q < 3; q++) sunE[k + q] = sc[q] * e;
    }
    const radiosity = () => { for (const o of list) for (let k = o * 3, e = k + 3; k < e; k++) S.rad[k] = (H.alb[k] * (sunE[k] + S.lampE[k] + S.ind[k])) / Math.PI + H.emi[k]; };
    radiosity();
    for (let b = 0; b < BOUNCES; b++) { await pool.run('bounce', list.length, 8192); radiosity(); }
    for (let s = 1; s <= 3; s++) await pool.run('denoise', list.length, 4096, s);
    S.ind.set(S.tmp);
    radiosity();
    lap('rebonds');
    const sky0 = S.sky.slice(), cnt0 = S.cnt.slice();
    await pool.run('gather', list.length, 1024, 1);
    // moyenne pondérée des deux lots de rayons, tous éclairés par la radiosité convergée
    S.sky.set(sky0); const cnt1 = S.cnt.slice(); S.cnt.set(cnt0);
    await pool.run('bounce', list.length, 8192);
    for (const o of list) {
      const a = cnt0[o], b = cnt1[o];
      if (S.remap[o] === o && a + b) for (let k = o * 3, e = k + 3; k < e; k++) S.ind[k] = (S.ind[k] * a + S.acc[k] * Math.PI) / (a + b);
    }
    lap('collecte finale');
    for (let s = 1; s <= 3; s++) await pool.run('denoise', list.length, 4096, s);
    S.ind.set(S.tmp);
    for (const o of list) for (let k = o * 3, e = k + 3; k < e; k++) S.ind[k] += S.lampE[k]; // luminaires : sans bruit, hors débruitage
    await pool.run('probes', nP, 64);
    lap('sondes');

    // plans complets : marges remplies, texels enfouis remplacés, raccords d'étagères recopiés
    const ind = new Float32Array(n2 * 3), known = nearestCopy(S.ind, S.remap, valid, ind, 3);
    const vF = new Uint8Array(nF), rF = new Uint32Array(nF);
    for (const o of sunList) { const p = ((o / F.w) >> 1) * H.w + ((o % F.w) >> 1); vF[o] = !H.cover[p] || valid[p] ? 1 : 0; }
    nearestValid(vF, F.w, F.h, 24, rF);
    const sun = new Uint8Array(nF);
    nearestCopy(S.vis, rF, vF, sun, 1);
    if (atlas.terrain) fadeTerrain(atlas.terrain, ind, H.w, sun, F.w);
    for (const c of atlas.copies) {
      copyRect(sun, F.w, 1, c, 1); copyRect(ind, H.w, 3, c, 2);
    }
    // sondes enfouies : la plus proche valide, d'abord en hauteur puis latéralement
    const P = S.probeOut, nl = PROBES.lat.length, nh = PROBES.h.length;
    for (let s = 0; s < nS; s++) for (let l = 0; l < nl; l++) for (let h = 0; h < nh; h++) {
      const i = (s * nl + l) * nh + h;
      if (S.probeBack[i] < 64) continue;
      let best = -1, bd = 99;
      for (let a = 0; a < nl; a++) for (let c = 0; c < nh; c++) { const j = (s * nl + a) * nh + c, d = Math.abs(a - l) * 2 + Math.abs(c - h); if (S.probeBack[j] < 64 && d < bd) { bd = d; best = j; } }
      if (best >= 0) P.copyWithin(i * 13, best * 13, best * 13 + 13);
    }
    const rays = sunList.length * 5 + list.length * spp + nP * PROBES.spp;
    let nv = 0; for (const o of list) nv += valid[o];
    return { ind, known, sun, probes: P.slice(), nS, stats: { texels: list.length, sunTexels: sunList.length, buried: 1 - nv / list.length, rays, seconds: (performance.now() - t0) / 1000 }, H, S: { ...S, valid } };
  } finally { await pool.close(); }
}

function nearestCopy(src, remap, valid, out, k) {
  const known = new Uint8Array(remap.length);
  for (let i = 0; i < remap.length; i++) { const r = remap[i]; if (!valid[r]) continue; known[i] = 1; for (let q = 0; q < k; q++) out[i * k + q] = src[r * k + q]; }
  return known;
}
function copyRect(a, w, k, c, div) {
  for (let y = 0; y < c.h / div; y++) for (let x = 0; x < c.w / div; x++) {
    const s = ((c.sy / div + y) * w + c.sx / div + x) * k, d = ((c.dy / div + y) * w + c.dx / div + x) * k;
    for (let q = 0; q < k; q++) a[d + q] = a[s + q];
  }
}
// Le bord du bloc terrain rejoint l'éclairage moyen du terrain dégagé : au-delà, terrainUV() répète le dernier texel.
function fadeTerrain(T, ind, w2, sun, w) {
  const nx = T.nx / 2, nz = T.nz / 2, ax = T.ax / 2, az = T.ay / 2, m = [0, 0, 0], B = 7;
  let c = 0;
  for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
    if (Math.min(x, z, nx - 1 - x, nz - 1 - z) > B) continue;
    const o = ((az + z) * w2 + ax + x) * 3; m[0] += ind[o]; m[1] += ind[o + 1]; m[2] += ind[o + 2]; c++;
  }
  for (let z = -2; z < nz + 2; z++) for (let x = -2; x < nx + 2; x++) {
    const d = Math.max(0, Math.min(x, z, nx - 1 - x, nz - 1 - z));
    if (d >= B) continue;
    const k = d / B, o = ((az + z) * w2 + ax + x) * 3;
    for (let q = 0; q < 3; q++) ind[o + q] = ind[o + q] * k + (m[q] / c) * (1 - k);
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) { const s = (T.ay + z * 2 + j) * w + T.ax + x * 2 + i; sun[s] = sun[s] * k + 255 * (1 - k); }
  }
}

// ---------------------------------------------------------------- encodage
export function encode(scene, R) {
  const { atlas, track } = scene, w = atlas.w, h = atlas.h, w2 = w / 2, h2 = h / 2, w4 = w / 4, h4 = h / 4, n2 = w2 * h2;
  // échelle : 99,8e centile de la composante maximale
  const hist = new Uint32Array(4096), top = (i) => Math.max(R.ind[i * 3], R.ind[i * 3 + 1], R.ind[i * 3 + 2]);
  let c = 0;
  for (let i = 0; i < n2; i++) if (R.known[i]) { hist[Math.min(4095, (top(i) * 100) | 0)]++; c++; }
  let acc = 0, b = 0;
  while (b < 4095 && acc < c * 0.998) acc += hist[b++];
  const scale = Math.min(10, Math.max(1, Math.round(b) / 100)); // au-delà de 10, le contact des laves sature plutôt que de perdre l'ombre
  const Y = new Uint8Array(n2), co = new Float32Array(n2), cg = new Float32Array(n2);
  let hold = 0, hc = 0, hg = 0;
  for (let i = 0; i < n2; i++) {
    if (R.known[i]) {
      const m = top(i), k = m > scale ? scale / m : 1; // au-dessus de l'échelle : on garde la teinte
      const r = 255 * Math.sqrt((R.ind[i * 3] * k) / scale), g = 255 * Math.sqrt((R.ind[i * 3 + 1] * k) / scale), bl = 255 * Math.sqrt((R.ind[i * 3 + 2] * k) / scale);
      hold = (r + 2 * g + bl) / 4; hc = (r - bl) / 2; hg = (2 * g - r - bl) / 4;
    }
    Y[i] = Math.round(hold); co[i] = hc; cg[i] = hg;
  }
  const down = (a) => { const o = new Uint8Array(w4 * h4); for (let y = 0; y < h4; y++) for (let x = 0; x < w4; x++) { const i = y * 2 * w2 + x * 2; o[y * w4 + x] = Math.max(0, Math.min(255, Math.round((a[i] + a[i + 1] + a[i + w2] + a[i + w2 + 1]) / 4) + 128)); } return o; };
  const sun = new Uint8Array(w * h);
  for (let i = 0; i < sun.length; i++) sun[i] = Math.round((R.sun[i] * 63) / 255);
  // sondes : L0 en racine, L1 rapporté à L0 (|L1| <= raison de 3 x L0 pour une radiance positive)
  const nP = R.probes.length / 13, pw = 13, P = new Uint8Array(nP * pw);
  let pm = 1e-3;
  const l0 = [];
  for (let i = 0; i < nP; i++) l0.push(Math.max(R.probes[i * 13], R.probes[i * 13 + 1], R.probes[i * 13 + 2]));
  pm = Math.max(1e-3, l0.slice().sort((a, b) => a - b)[Math.floor(nP * 0.998)]);
  for (let i = 0; i < nP; i++) {
    for (let q = 0; q < 3; q++) {
      const v = R.probes[i * 13 + q];
      P[i * pw + q] = Math.round(255 * Math.sqrt(Math.min(1, v / pm)));
      for (let j = 0; j < 3; j++) P[i * pw + 3 + j * 3 + q] = Math.round(127 + 127 * Math.max(-1, Math.min(1, R.probes[i * 13 + 3 + j * 3 + q] / (1.7320508 * Math.max(1e-6, v)))));
    }
    P[i * pw + 12] = Math.round(255 * R.probes[i * 13 + 12]);
  }
  const planes = [{ name: 'Y', w: w2, h: h2, d: Y }, { name: 'Co', w: w4, h: h4, d: down(co) }, { name: 'Cg', w: w4, h: h4, d: down(cg) }, { name: 'sun', w, h, d: sun }, { name: 'probes', w: pw * PROBES.lat.length * PROBES.h.length, h: R.nS, d: P }];
  const head = Buffer.from(JSON.stringify({
    v: 1, id: track.def.id, hash: track.bakeHash, terrain: terrainPrint(scene.env), w, h, scale, probeScale: pm,
    probe: { n: R.nS, lat: PROBES.lat, h: PROBES.h }, light: scene.light.source, sun: scene.light.sun, sunDir: Array.from(R.S.sunDir), planes: planes.map(({ name, w: a, h: b2 }) => ({ name, w: a, h: b2 })),
  }));
  const pre = Buffer.alloc(8);
  pre.writeUInt32LE(MAGIC, 0); pre.writeUInt32LE(head.length, 4);
  return zlib.gzipSync(Buffer.concat([pre, head, ...planes.map((p) => Buffer.from(filterPlane(p.d, p.w, p.h)))]), { level: 9 });
}

// Quelques hauteurs de terrain : le jeu les compare pour détecter un relief modifié depuis le précalcul.
function terrainPrint(env) {
  const t = env.track, o = [];
  for (let k = 0; k < 24; k++) { const i = Math.floor((k * t.N) / 24), l = (k % 2 ? 1 : -1) * (t.width[i] / 2 + 30 + 9 * (k % 5)); o.push(Math.round(env.heightAt(t.px[i] + t.rx[i] * l, t.pz[i] + t.rz[i] * l) * 10) / 10); }
  return o;
}

// ---------------------------------------------------------------- ligne de commande
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1]; };
  const all = trackIds(), ids = process.argv.includes('--all') ? all : (arg('tracks', '') || '').split(',').filter(Boolean);
  if (!ids.length || ids.some((i) => !all.includes(i))) { console.error('usage : --tracks a,b | --all [--spp N] [--workers N] [--out DIR]\ncircuits : ' + all.join(' ')); process.exit(2); }
  const out = path.resolve(arg('out', path.join(HERE, '../../assets/bake')));
  fs.mkdirSync(out, { recursive: true });
  for (const id of ids) {
    const t = performance.now(), log = process.argv.includes('--quiet') ? () => {} : console.log;
    console.log(id);
    const scene = buildScene(id, log);
    const R = await solve(scene, { spp: +arg('spp', 96), workers: +arg('workers', 3), log });
    const bin = encode(scene, R);
    fs.writeFileSync(path.join(out, id + '.bin'), bin);
    console.log(`  ${((performance.now() - t) / 1000).toFixed(1)} s, ${(R.stats.rays / 1e6).toFixed(0)} M rayons, ${R.stats.texels} texels indirects (${(R.stats.buried * 100).toFixed(1)} % enfouis), ${R.stats.sunTexels} de soleil, carte ${scene.atlas.w}x${scene.atlas.h}, ${(bin.length / 1024).toFixed(0)} Ko`);
  }
}
