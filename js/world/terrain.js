// Terrain : relief procédural par biome (fonction de hauteur pure) et maillage à densité adaptée (bissection
// d'arêtes sans raccord visible : fin près de la piste et là où le relief l'exige, grossier au loin).
import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../util.js';
import { bake } from '../gfx/bake.js';
import { T } from '../gfx/tier.js';
import { geoMat } from '../gfx/geo/mat.js';
import { buildCliffTerrain } from '../spatial/cliff.js';
import { vnoise2, vfbm2, ridged2 } from '../gfx/geo/noise.js';

export const WORLD = 9216; // côté du monde (m) : 2048 x 4,5 m
const GRID = 2048;

// Hauteur des collines lointaines (m) par relief, avant multiplication par theme.mountains.height.
const FAR_H = { dunes: 34, rock: 70, snow: 90, lava: 95, hills: 62, salt: 10, swamp: 10, flat: 0 };

export class Relief {
  constructor(env) {
    this.env = env;
    const th = env.theme, t = this.t = env.track, N = t.N;
    this.kind = env.biome.relief;
    this.amp = (th.dunes && th.dunes.amp) ?? 1;
    this.freq = (th.dunes && th.dunes.freq) ?? 1;
    // niveau moyen du relief : autour de la piste, ou juste au-dessus de l'eau pour faire apparaître lacs et lagons
    env.baseline = this.base = th.water && !env.elevated ? env.waterLevel + 4.5 * this.amp : t.avgY;
    this.n = { d: 0, i: -1 };
    if (env.elevated) return;
    this.farH = (FAR_H[this.kind] ?? 40) * ((th.mountains && th.mountains.height) || 1);
    // Sol visé sous chaque échantillon de piste. Sous un pont ou un saut il plonge (eau, lave ou ravin) après une
    // culée en pente, pour que le tablier parte bien de la terre ferme.
    this.fl = new Float32Array(N); this.dig = new Float32Array(N);
    const low = (i) => t.deck[i] || t.gap[i];
    const run = new Float32Array(N).fill(1e3);
    for (let pass = 0; pass < 2; pass++) for (const dir of [1, -1]) {
      let c = 1e3;
      for (let k = 0; k < 2 * N; k++) { const i = (((dir > 0 ? k : -k) % N) + N) % N; c = low(i) ? c + 1 : 0; run[i] = Math.min(run[i], c); }
    }
    for (let i = 0; i < N; i++) {
      const y = t.py[i];
      if (!low(i)) { this.fl[i] = y - 1.6; continue; }
      const deep = t.waterLevel !== null ? Math.min(t.waterLevel - 7, y - 12) : y - 38;
      const k = this.dig[i] = smoothstep(0, t.gap[i] ? 3 : 9, run[i]);
      this.fl[i] = lerp(y - (t.gap[i] ? 1.6 : 3.7), deep, k);
    }
    this.buildField();
  }

  // Champ grossier : distance à la piste et hauteur moyenne du couloir (pondérée par la distance) : pas de marche
  // entre deux portions de piste voisines d'altitudes différentes.
  buildField() {
    const t = this.t, N = t.N, c = this.fc = 32;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < N; i++) { x0 = Math.min(x0, t.px[i]); x1 = Math.max(x1, t.px[i]); z0 = Math.min(z0, t.pz[i]); z1 = Math.max(z1, t.pz[i]); }
    this.fx = x0 - 330; this.fz = z0 - 330;
    const w = this.fw = Math.ceil((x1 - x0 + 660) / c) + 2, h = this.fh = Math.ceil((z1 - z0 + 660) / c) + 2;
    const H = this.H = new Float32Array(w * h), W = new Float32Array(w * h);
    const R = 10; // rayon en cellules
    for (let i = 0; i < N; i += 6) {
      const gx = (t.px[i] - this.fx) / c, gz = (t.pz[i] - this.fz) / c;
      for (let j = Math.max(0, Math.ceil(gz - R)); j <= Math.min(h - 1, gz + R); j++) for (let k = Math.max(0, Math.ceil(gx - R)); k <= Math.min(w - 1, gx + R); k++) {
        const d2 = (k - gx) ** 2 + (j - gz) ** 2; if (d2 > R * R) continue;
        const q = 1 / (d2 + 0.6), v = q * q * (1 - d2 / (R * R));
        H[j * w + k] += this.fl[i] * v; W[j * w + k] += v;
      }
    }
    for (let k = 0; k < w * h; k++) H[k] = W[k] > 0 ? H[k] / W[k] : this.base - 1.6;
    // distance à la piste sur tout le monde (pas de 144 m)
    const cen = this.env.center, m = this.dn = 65, s = (this.ds = WORLD / (m - 1)), D = this.D = new Float32Array(m * m);
    this.dx = cen.x - WORLD / 2; this.dz = cen.z - WORLD / 2;
    for (let j = 0; j < m; j++) for (let k = 0; k < m; k++) {
      const x = this.dx + k * s, z = this.dz + j * s; let b = 1e18;
      for (let i = 0; i < N; i += 10) { const d = (t.px[i] - x) ** 2 + (t.pz[i] - z) ** 2; if (d < b) b = d; }
      D[j * m + k] = Math.sqrt(b);
    }
  }
  static bilinear(A, w, h, u, v) {
    u = clamp(u, 0, w - 1.001); v = clamp(v, 0, h - 1.001);
    const i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, k = j * w + i;
    return lerp(lerp(A[k], A[k + 1], f), lerp(A[k + w], A[k + w + 1], f), g);
  }
  farDistance(x, z) { return Relief.bilinear(this.D, this.dn, this.dn, (x - this.dx) / this.ds, (z - this.dz) / this.ds); }

  // Formes du relief selon le biome, centrées autour de 0, d'amplitude ~10 m x amp.
  shape(x, z) {
    const f = this.freq;
    switch (this.kind) {
      case 'dunes': {
        // dunes transverses à crête vive : face au vent douce, face sous le vent raide, déformées par un bruit large
        const w = vnoise2(x * 0.0021 * f, z * 0.0021 * f) * 1.6;
        const p = (x * 0.82 + z * 0.57) * 0.0062 * f + w, u = p - Math.floor(p);
        const crest = u < 0.76 ? Math.pow(u / 0.76, 1.6) : 1 - smoothstep(0.76, 1, u);
        const big = 0.35 + 0.65 * (0.5 + 0.5 * vnoise2(x * 0.0035 * f + 7, z * 0.0035 * f));
        const q = (x * 0.55 + z * 0.84) * 0.021 * f + w * 2, v = q - Math.floor(q);
        return 12.5 * crest * big - 4 + 1.1 * (v < 0.72 ? v / 0.72 : (1 - v) / 0.28) + 2 * vnoise2(x * 0.006 * f, z * 0.005 * f);
      }
      case 'rock': {
        const r = ridged2(x * 0.0042 * f, z * 0.0042 * f, 4), s = 11 * r + 3.5 * vnoise2(x * 0.0021, z * 0.0021);
        const st = 2.6, q = s / st, k = Math.floor(q), g = q - k; // bancs rocheux en gradins adoucis
        return (k + smoothstep(0.35, 0.8, g)) * st - 4.5 + 0.9 * vfbm2(x * 0.03, z * 0.03, 2);
      }
      case 'lava': return 14 * ridged2(x * 0.0055 * f + 3, z * 0.0055 * f, 4) - 6 + 1.5 * ridged2(x * 0.045, z * 0.045, 2);
      case 'snow': {
        const s = (x * 0.9 - z * 0.44) * 0.05 + vnoise2(x * 0.012, z * 0.012) * 2.2; // sastrugi
        return 10 * vfbm2(x * 0.0038 * f, z * 0.0038 * f, 3) + 0.5 * Math.abs(s - Math.floor(s) - 0.5) + 1;
      }
      case 'salt': {
        const a = vnoise2(x * 0.03, z * 0.03) - vnoise2(x * 0.03 + 40, z * 0.03 - 20); // rides de pression
        return 6 * vfbm2(x * 0.0022 * f, z * 0.0022 * f, 2) + 1.1 * Math.max(0, 1 - Math.abs(a) * 9);
      }
      case 'swamp': return 9 * vfbm2(x * 0.0052 * f, z * 0.0052 * f, 3) + 2.2 * Math.max(0, vnoise2(x * 0.045, z * 0.045)) - 0.5;
      default: {
        // collines ravinées : l'érosion creuse des vallons ramifiés qui s'effacent sur les sommets
        const h = 9.5 * vfbm2(x * 0.0034 * f + 2, z * 0.0034 * f, 3) * 1.6;
        const g = ridged2(x * 0.0085 * f, z * 0.0085 * f, 3);
        return h + 2 - 3.6 * g * g + 0.8 * vnoise2(x * 0.028, z * 0.028);
      }
    }
  }

  height(x, z) {
    const env = this.env;
    if (env.ground) return env.ground(x, z);
    if (env.elevated) return env.elevated.floorY;
    const n = env.grid.nearest(x, z, 300, this.n);
    let nat = this.base + this.shape(x, z) * this.amp - 1.6;
    if (n.i < 0) {
      const D = this.farDistance(x, z), k = smoothstep(330, 1700, D);
      if (k > 0) nat += k * this.farH * (ridged2(x * 0.00125 + 5, z * 0.00125, 4) * 1.25 - 0.12);
      return nat;
    }
    const t = this.t, N = t.N;
    // projection précise sur la piste (la grille ne garde qu'un échantillon sur quatre)
    let i = n.i, b = 1e18;
    for (let k = -3; k <= 3; k++) { const j = (n.i + k + N) % N, d = (x - t.px[j]) ** 2 + (z - t.pz[j]) ** 2; if (d < b) { b = d; i = j; } }
    let al = (x - t.px[i]) * t.tx[i] + (z - t.pz[i]) * t.tz[i];
    if (al < 0) { i = (i - 1 + N) % N; al = (x - t.px[i]) * t.tx[i] + (z - t.pz[i]) * t.tz[i]; }
    const j = (i + 1) % N, f = clamp(al / t.step, 0, 1);
    const cx = lerp(t.px[i], t.px[j], f), cz = lerp(t.pz[i], t.pz[j], f), d = Math.hypot(x - cx, z - cz);
    const edge = d - t.width[i] / 2, near = lerp(this.fl[i], this.fl[j], f);
    // au contact de la piste : exactement 1,6 m dessous ; puis couloir lissé, talus et relief naturel
    let h = near;
    if (edge > 12) {
      const F = Relief.bilinear(this.H, this.fw, this.fh, (x - this.fx) / this.fc, (z - this.fz) / this.fc);
      h = lerp(near, F, smoothstep(12, 75, edge));
      const k = smoothstep(95, 285, d), dig = lerp(this.dig[i], this.dig[j], f), m = smoothstep(13, 62, edge) * (1 - dig);
      const micro = clamp(this.shape(x, z) * 0.34 * this.amp, -1.6, 5) + 0.35 * vnoise2(x * 0.09, z * 0.09);
      h = lerp(h + micro * m, nat, k);
    }
    return h;
  }
}

// ---------------------------------------------------------------- maillage
// Bissection de l'arête la plus longue sur une grille 2048² : chaque sommet actif entraîne ses quatre parents, ce qui
// garantit un maillage conforme (aucune fissure, aucune jupe).
function tessellate(env, relief) {
  const S = GRID + 1, cell = WORLD / GRID, ox = env.center.x - WORLD / 2, oz = env.center.z - WORLD / 2;
  const active = new Uint8Array(S * S), hgt = new Float32Array(S * S).fill(NaN);
  const H = (x, y) => { const k = y * S + x; let h = hgt[k]; if (h !== h) h = hgt[k] = relief.height(ox + x * cell, oz + y * cell); return h; };
  const activate = (x, y) => {
    if (x < 0 || y < 0 || x > GRID || y > GRID) return;
    const k = y * S + x; if (active[k]) return;
    active[k] = 1;
    const l = x | y, s = l & -l; if (!s || s >= GRID) return;
    if ((x & s) && (y & s)) { activate(x - s, y - s); activate(x + s, y - s); activate(x - s, y + s); activate(x + s, y + s); }
    else { activate(x - s, y); activate(x + s, y); activate(x, y - s); activate(x, y + s); }
  };
  const nn = { d: 0, i: -1 }, slack = T.lodBias < 0.6 ? 0.0045 : 0.0019; // écart toléré par mètre de distance à la piste
  const refine = (ax, ay, bx, by, cx, cy) => {
    if (Math.abs(ax - cx) + Math.abs(ay - cy) <= 1) return;
    const mx = (ax + bx) >> 1, my = (ay + by) >> 1, L = Math.hypot(ax - bx, ay - by) * cell;
    const wx = ox + mx * cell, wz = oz + my * cell;
    let D = relief.farDistance(wx, wz) - L * 0.6;
    if (D < 420) { env.grid.nearest(wx, wz, 300, nn); D = (nn.i < 0 ? Math.max(300, D) : nn.d) - L * 0.45; }
    const want = 8 + Math.max(0, D - 45) * 0.13;
    if (L <= want) return;
    if (L > want * 3.2 || Math.abs(H(mx, my) - (H(ax, ay) + H(bx, by)) / 2) > 0.1 + Math.max(0, D) * slack) {
      activate(mx, my);
      refine(cx, cy, ax, ay, mx, my); refine(bx, by, cx, cy, mx, my);
    }
  };
  const root = (fn) => { fn(0, 0, GRID, GRID, GRID, 0); fn(GRID, GRID, 0, 0, 0, GRID); };
  root(refine);
  const idx = [], id = new Int32Array(S * S).fill(-1), vx = [], vy = [];
  const V = (x, y) => { const k = y * S + x; if (id[k] < 0) { id[k] = vx.length; vx.push(x); vy.push(y); } return id[k]; };
  const emit = (ax, ay, bx, by, cx, cy) => {
    const mx = (ax + bx) >> 1, my = (ay + by) >> 1;
    if (Math.abs(ax - cx) + Math.abs(ay - cy) > 1 && active[my * S + mx]) { emit(cx, cy, ax, ay, mx, my); emit(bx, by, cx, cy, mx, my); } else idx.push(V(ax, ay), V(bx, by), V(cx, cy));
  };
  root(emit);
  const n = vx.length, P = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) { P[3 * i] = ox + vx[i] * cell; P[3 * i + 1] = H(vx[i], vy[i]); P[3 * i + 2] = oz + vy[i] * cell; }
  return { P, idx };
}

// Construction d'un bloc (tools/bake) ou étape par étape (Environment.steps).
export function buildTerrain(env) { const it = terrainSteps(env); while (!it.next().done); }
export function* terrainSteps(env) {
  const th = env.theme, B = env.biome;
  env.terrainTiles = [];
  const mat = geoMat({ vertexColors: true, layer: B.layers[0], layer2: B.layers[1], blend: 'attribute', mapping: 'world', roughness: 0.96, emissiveK: 0.35, lightmap: !!bake.terrainUV });
  if (env.elevated && env.elevated.void) return; // l'espace : rien dessous
  if (env.ground) { buildCliffTerrain(env); return; }
  if (env.elevated) { // ville ou mer lointaine sous une piste suspendue
    const g = new THREE.PlaneGeometry(WORLD, WORLD, 32, 32);
    g.rotateX(-Math.PI / 2); g.setAttribute('aBlend', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count), 1)); g.translate(env.center.x, env.elevated.floorY, env.center.z);
    const p = g.attributes.position, C = new Float32Array(p.count * 3), a = new THREE.Color(th.ground.dark), b = new THREE.Color(th.ground.light), c = new THREE.Color();
    for (let i = 0; i < p.count; i++) c.copy(a).lerp(b, 0.5 + 0.5 * vnoise2(p.getX(i) * 0.004, p.getZ(i) * 0.004)).toArray(C, 3 * i);
    g.setAttribute('color', new THREE.BufferAttribute(C, 3));
    const m = new THREE.Mesh(g, mat); m.name = 'terrain'; env.group.add(m);
    return;
  }
  const R = env.relief, { P, idx } = tessellate(env, R);
  yield;
  const n = P.length / 3, nt = idx.length / 3;
  // normales lissées pondérées par la surface, puis concavité (creux = occlusion + dépôts)
  const nrm = new Float32Array(3 * n);
  for (let t = 0; t < idx.length; t += 3) {
    const a = 3 * idx[t], b = 3 * idx[t + 1], c = 3 * idx[t + 2];
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const k of [a, b, c]) { nrm[k] += x; nrm[k + 1] += y; nrm[k + 2] += z; }
  }
  for (let i = 0; i < 3 * n; i += 3) { const l = Math.hypot(nrm[i], nrm[i + 1], nrm[i + 2]) || 1; nrm[i] /= l; nrm[i + 1] /= l; nrm[i + 2] /= l; }
  const cav = new Float32Array(n), cnt = new Float32Array(n);
  for (let t = 0; t < idx.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = idx[t + k], b = idx[t + (k + 1) % 3];
    const dx = P[3 * b] - P[3 * a], dy = P[3 * b + 1] - P[3 * a + 1], dz = P[3 * b + 2] - P[3 * a + 2], l = Math.hypot(dx, dy, dz) || 1;
    cav[a] += (dx * nrm[3 * a] + dy * nrm[3 * a + 1] + dz * nrm[3 * a + 2]) / l; cnt[a]++;
  }
  const col = new Uint16Array(4 * n), lay = new Uint8Array(n), lm = bake.terrainUV ? new Float32Array(2 * n) : null, uv = { x: 0, y: 0 };
  const base = new THREE.Color(th.ground.base), dark = new THREE.Color(th.ground.dark), light = new THREE.Color(th.ground.light), sh = new THREE.Color(th.shoulder);
  if (B.ground) { // sol accordé à la couverture végétale qui le recouvre près de la piste
    const m = new THREE.Color(0, 0, 0); for (const t of B.ground.tint) m.add(new THREE.Color(t)); m.multiplyScalar(0.85 / B.ground.tint.length);
    const k = Math.min(0.6, B.ground.density * 0.6); for (const q of [base, dark, light]) q.lerp(m, k);
  }
  const rock = new THREE.Color(th.strata[0]).lerp(new THREE.Color(th.strata[1]), 0.5), c = new THREE.Color();
  const soft = /mud|clay|grass/.test(B.layers[1]) ? B.layers[1] : null; // couche meuble ou végétale ; sinon rocheuse
  const wl = env.waterLevel, veg = !!B.ground && !/sand|salt|snow|lava/i.test(B.layers[0] + B.relief);
  for (let i = 0; i < n; i++) {
    const x = P[3 * i], y = P[3 * i + 1], z = P[3 * i + 2], up = nrm[3 * i + 1];
    const hol = clamp((cav[i] / (cnt[i] || 1)) * 5, -1, 1); // > 0 : creux
    const patch = vnoise2(x * 0.011, z * 0.011) * 0.6 + vnoise2(x * 0.047, z * 0.047) * 0.4;
    let wr = smoothstep(0.93, 0.8, up + patch * 0.03), wv = 0, wd = clamp(hol * 0.9, 0, 0.8);
    if (th.groundByHeight && th.water) { // plage près de l'eau, végétation plus haut
      const k = clamp((y - wl + patch * 2) / 14, 0, 1);
      c.copy(dark).lerp(base, smoothstep(0, 0.2, k)); wv = smoothstep(0.24, 0.5, k); c.lerp(light, wv);
    } else {
      const k = clamp(0.5 + patch * 0.55 - hol * 0.35, 0, 1);
      c.copy(dark).lerp(base, smoothstep(0.05, 0.45, k)).lerp(light, smoothstep(0.62, 1, k) * 0.7);
      wv = veg ? smoothstep(-0.15, 0.35, patch) : smoothstep(0.25, 0.55, patch) * 0.8;
      if (th.water && !th.water.lava) { const s = smoothstep(3, 0.2, y - wl); wd = Math.max(wd, s); c.lerp(sh, s * 0.6); } // berge
    }
    c.lerp(rock, wr * 0.75).multiplyScalar(1 - 0.32 * Math.max(0, hol) + 0.12 * Math.max(0, -hol));
    wv *= 1 - wr; wd *= (1 - wr) * (1 - wv * 0.5);
    lay[i] = 255 * clamp(soft === 'grass' ? wv : soft ? Math.max(wr * 0.7, wd, 0.75 * smoothstep(0.3, 0.6, patch)) : Math.max(wr, 0.8 * smoothstep(0.2, 0.6, patch)), 0, 1);
    col[4 * i] = Math.min(65535, c.r * 65535); col[4 * i + 1] = Math.min(65535, c.g * 65535); col[4 * i + 2] = Math.min(65535, c.b * 65535); col[4 * i + 3] = 65535;
    if (lm) { bake.terrainUV(x, z, uv); lm[2 * i] = uv.x; lm[2 * i + 1] = uv.y; }
  }
  // dalles éliminables : 1152 m près de la piste (2304 m quand les appels sont comptés), 4608 m au loin
  const side = T.lodBias < 1 ? 2304 : 1152;
  const tiles = new Map(), x0 = env.center.x - WORLD / 2, z0 = env.center.z - WORLD / 2;
  for (let t = 0; t < nt; t++) {
    const a = idx[3 * t], b = idx[3 * t + 1], q = idx[3 * t + 2], x = (P[3 * a] + P[3 * b] + P[3 * q]) / 3 - x0, z = (P[3 * a + 2] + P[3 * b + 2] + P[3 * q + 2]) / 3 - z0;
    const far = R.farDistance(x + x0, z + z0) > 620, s = far ? 4608 : side, k = (far ? 1e6 : 0) + Math.floor(z / s) * 1000 + Math.floor(x / s);
    let l = tiles.get(k); if (!l) tiles.set(k, l = []); l.push(t);
  }
  const map = new Int32Array(n).fill(-1);
  for (const list of tiles.values()) {
    const vs = [], I = new (list.length * 3 > 65535 ? Uint32Array : Uint16Array)(list.length * 3);
    let k = 0;
    for (const t of list) for (let e = 0; e < 3; e++) { const v = idx[3 * t + e]; if (map[v] < 0) { map[v] = vs.length; vs.push(v); } I[k++] = map[v]; }
    const m = vs.length, p = new Float32Array(3 * m), nn = new Int8Array(4 * m), cc = new Uint16Array(4 * m), ll = new Uint8Array(4 * m), lu = lm ? new Float32Array(2 * m) : null;
    vs.forEach((v, i) => {
      for (let e = 0; e < 3; e++) { p[3 * i + e] = P[3 * v + e]; nn[4 * i + e] = Math.round(nrm[3 * v + e] * 127); }
      for (let e = 0; e < 4; e++) { cc[4 * i + e] = col[4 * v + e]; }
      ll[4 * i] = lay[v];
      if (lu) { lu[2 * i] = lm[2 * v]; lu[2 * i + 1] = lm[2 * v + 1]; }
      map[v] = -1;
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nn, 4, true));
    g.setAttribute('color', new THREE.BufferAttribute(cc, 4, true));
    g.setAttribute('aBlend', new THREE.BufferAttribute(ll, 4, true)); // x : part de la seconde couche de sol (4 octets : alignement GPU)
    if (lu) g.setAttribute('lmuv', new THREE.BufferAttribute(lu, 2));
    g.setIndex(new THREE.BufferAttribute(I, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = 'terrain'; mesh.matrixAutoUpdate = false;
    env.group.add(mesh); env.terrainTiles.push(mesh);
  }
}
