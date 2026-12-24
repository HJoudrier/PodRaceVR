// Minéral : rochers sculptés (plans de clivage + bruit crêté), mesas érodées, flèches, glace, orgues basaltiques, cristaux.
import * as THREE from 'three';
import { rockMaterial } from '../../../materials.js';
import { mulberry32, clamp } from '../../../util.js';
import { Geo } from '../builder.js';
import { icoSphere, simplify, shadeMesh, bakeVertexAO } from '../process.js';
import { ridged3, ridged2, vnoise3, vnoise2 } from '../noise.js';
import { geoMat, contract } from '../mat.js';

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

function paintRock(g, seed) {
  const p = g.attributes.position, n = g.attributes.normal, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const v = 0.92 + 0.16 * vnoise3(x * 2.2 + seed, y * 2.2, z * 2.2) + 0.1 * Math.max(0, n.getY(i));
    c[3 * i] = v; c[3 * i + 1] = v * (0.985 + 0.02 * n.getY(i)); c[3 * i + 2] = v * 0.97;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return bakeVertexAO(g, { strength: 0.8, res: 18, curv: true });
}

// Trois maillages QEM à partir de la même sculpture ; les bascules se font quand l'erreur projetée est < 1 pixel.
function rockLods(seed, opt, targets) {
  let m = sculpt(seed, opt), acc = 0;
  const geos = [], errs = [];
  for (const t of targets) {
    m = simplify(m, t); acc += m.err;
    geos.push(paintRock(shadeMesh(m, t > 200 ? 36 : 50), seed)); errs.push(acc);
  }
  return { geos, errs };
}

export const rockMat = (ctx, layer = 'rock') => ctx.mat('rock:' + layer, () => geoMat({ vertexColors: true, layer, mapping: 'triplanar', uvScale: 4, wear: 0.5, instanceGI: true }));

export function rock(ctx) {
  const mat = rockMat(ctx, ctx.biome.rockLayer);
  const shapes = [[3, {}], [8, { planes: 15, flat: 1.05, sx: 0.85, ledge: 0.07 }]];
  return {
    radius: 1, tilt: 0.25, tint: ctx.P.colors || ctx.theme.rockColors,
    variants: shapes.map(([seed, opt]) => {
      const r = rockLods(seed, opt, [460, 130, 36]);
      return { lods: r.geos.map((geo) => [{ geo, mat, tint: true }]), errs: r.errs };
    }),
  };
}

// Surface de révolution déformée par une fonction (a, v) -> [rayon, y] : mesas, flèches.
function column(segs, rows, fn, cap) {
  const P = [], I = [];
  for (let k = 0; k <= rows; k++) for (let j = 0; j < segs; j++) {
    const a = (j / segs) * Math.PI * 2, [r, y, ox = 0, oz = 0] = fn(a, k / rows);
    P.push(Math.cos(a) * r + ox, y, Math.sin(a) * r + oz);
  }
  for (let k = 0; k < rows; k++) for (let j = 0; j < segs; j++) {
    const a = k * segs + j, b = k * segs + ((j + 1) % segs), c = a + segs, d = b + segs;
    if ((j + k) & 1) I.push(a, c, b, b, c, d); else I.push(a, c, d, a, d, b);
  }
  const top = P.length / 3; P.push(cap[0], cap[1], cap[2]);
  for (let j = 0; j < segs; j++) I.push(rows * segs + j, top, rows * segs + ((j + 1) % segs));
  return { P, I };
}
const paintColumn = (m, deg, strength = 0.9) => bakeVertexAO(shadeMesh(m, deg), { strength, res: 30, curv: true });
const strataMat = (ctx, bandH) => ctx.mat('strata:' + bandH, () => rockMaterial(ctx.theme.strata, ctx.theme.plateau, bandH, contract({ vertexColors: true, instanceGI: true, layer: ctx.biome.cliffLayer, wear: 0.4 }), ctx.theme.glow));

export function mesa(ctx) {
  const mat = strataMat(ctx, 9);
  // talus d'éboulis, deux falaises séparées par une corniche, sommet plat ; plan irrégulier entaillé de couloirs
  const shape = (seed, tiers) => (a, v) => {
    const ca = Math.cos(a), sa = Math.sin(a);
    let plan = 1 + 0.24 * vnoise2(ca * 1.3 + seed, sa * 1.3) + 0.1 * vnoise2(ca * 3 + seed, sa * 3 + 7);
    const gully = ridged2(ca * 4.5 + seed * 3, sa * 4.5, 2);
    let r, y, cliff = 1;
    if (v < 0.3) { const u = v / 0.3; y = 0.34 * u * (0.75 + 0.35 * gully); r = 1.75 - 0.72 * Math.pow(u, 0.62); cliff = 0.35 + 0.4 * u; }
    else if (v < 0.58) { const u = (v - 0.3) / 0.28; y = 0.34 * (0.75 + 0.35 * gully) * (1 - u) + (tiers ? 0.6 : 0.68) * u; r = 1.03 - 0.05 * u; }
    else if (v < 0.66 && tiers) { const u = (v - 0.58) / 0.08; y = 0.6 + 0.03 * u; r = 0.98 - 0.17 * u; }
    else { const u = clamp((v - (tiers ? 0.66 : 0.58)) / (tiers ? 0.3 : 0.38), 0, 1); y = (tiers ? 0.63 : 0.68) * (1 - u) + (0.985 + 0.03 * vnoise2(ca * 4, sa * 4 + seed)) * u; r = (tiers ? 0.81 : 0.98) - 0.05 * u - (v > 0.97 ? 0.06 : 0); }
    r *= plan * (1 - cliff * 0.17 * (1 - gully)) + cliff * 0.025 * vnoise2(a * 14, y * 18 + seed);
    return [r, y];
  };
  const mk = (seed, tiers) => ({
    lods: [[60, 20], [34, 11]].map(([s, r]) => [{ geo: paintColumn(column(s, r, shape(seed, tiers), [0, 1.0, 0]), 34), mat }]), errs: [0.006, 0.02],
  });
  return { radius: 1.35, variants: [mk(3, true), mk(11, false)] };
}

export function spire(ctx) {
  const mat = strataMat(ctx, (ctx.theme.bandH || 7) * 0.6);
  const shape = (seed, capR) => (a, v) => {
    const ca = Math.cos(a), sa = Math.sin(a);
    // aiguille d'érosion : base évasée, étranglements selon la dureté des bancs, chapeau résistant
    let r = 0.52 * Math.pow(1 - v, 1.25) + 0.15 * (1 - v * 0.35);
    r *= 1 + 0.2 * vnoise2(v * 9 + seed, 1.7) + 0.09 * Math.sign(vnoise2(v * 17 + seed, 5.2));
    if (v > 0.9) r = 0.1 + capR * Math.sin(((v - 0.88) / 0.12) * Math.PI * 0.94);
    const g = ridged2(ca * 1.9 + seed, sa * 1.9 + v * 0.5, 2);
    r *= 1 - 0.3 * (1 - g) * (1 - v * 0.5) + 0.07 * vnoise2(a * 3 + seed, v * 14);
    return [r, v, 0.1 * v * v + 0.03 * vnoise2(v * 5 + seed, 2), 0.05 * vnoise2(v * 4, seed)];
  };
  const mk = (seed, capR) => ({
    lods: [[28, 34], [16, 19], [9, 10]].map(([s, r]) => [{ geo: paintColumn(column(s, r, shape(seed, capR), [0.1, 1.0, 0]), 44), mat }]), errs: [0, 0.006, 0.02],
  });
  return { radius: 0.5, tint: null, variants: [mk(2, 0.13), mk(9, 0.05)] };
}

// Prisme facetté à normales franches : tip = 'point' (cristal, glace) ou 'flat' (colonne de basalte).
export function shard(g, bx, by, bz, dx, dy, dz, len, r, sides, tip, { taper = 0.85, twist = 0, rnd = null, tipK = 0.28, shade0 = 0.6 } = {}) {
  const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
  let ux = 1, uy = 0, uz = 0; if (Math.abs(dx) > 0.9) { ux = 0; uz = 1; }
  let k = ux * dx + uy * dy + uz * dz; ux -= dx * k; uy -= dy * k; uz -= dz * k; k = Math.hypot(ux, uy, uz); ux /= k; uy /= k; uz /= k;
  const wx = dy * uz - dz * uy, wy = dz * ux - dx * uz, wz = dx * uy - dy * ux;
  const ring = [];
  for (let j = 0; j < sides; j++) { const a = (j / sides) * 6.2832 + twist + (rnd ? (rnd() - 0.5) * 0.5 : 0); ring.push([Math.cos(a), Math.sin(a), rnd ? 0.8 + rnd() * 0.4 : 1, rnd ? 1 - rnd() * 0.16 : 1]); }
  const at = (q, h, s) => { const c = q[0] * q[2] * r * s, e = q[1] * q[2] * r * s; return [bx + ux * c + wx * e + dx * h, by + uy * c + wy * e + dy * h, bz + uz * c + wz * e + dz * h]; };
  const L1 = tip === 'point' ? len * (1 - tipK) : len;
  const apex = [bx + dx * len + ux * r * 0.12, by + dy * len + uy * r * 0.12, bz + dz * len + uz * r * 0.12];
  const face = (pts, sh) => {
    const [a, b, c] = pts;
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let x = e1[1] * e2[2] - e1[2] * e2[1], y = e1[2] * e2[0] - e1[0] * e2[2], z = e1[0] * e2[1] - e1[1] * e2[0];
    const m = Math.hypot(x, y, z) || 1; x /= m; y /= m; z /= m;
    const id = pts.map((p, i) => g.v(p[0], p[1], p[2], x, y, z, 0, 0, sh[i]));
    for (let i = 1; i < id.length - 1; i++) g.tri(id[0], id[i], id[i + 1]);
  };
  const topPts = ring.map((q) => at(q, L1 * q[3], taper));
  for (let j = 0; j < sides; j++) {
    const q = ring[j], n = ring[(j + 1) % sides], a = at(q, 0, 1), b = at(n, 0, 1), c = topPts[(j + 1) % sides], d = topPts[j];
    face([a, b, c, d], [shade0, shade0, 1, 1]);
    if (tip === 'point') face([d, c, apex], [1, 1, 1.12]);
  }
  if (tip === 'flat') face(topPts, topPts.map(() => 1.08));
}

function cluster(n, seed, opt) {
  const g = new Geo(), rnd = mulberry32(seed);
  for (let k = 0; k < n; k++) {
    const f = k / Math.max(1, n - 1), a = k * 2.399 + rnd() * 0.6, d = opt.spread * Math.sqrt(f) * (0.8 + rnd() * 0.4);
    const lean = opt.lean * f + (rnd() - 0.5) * 0.12, len = opt.h * (1 - opt.fall * f) * (0.82 + rnd() * 0.3);
    shard(g, Math.cos(a) * d, -0.05, Math.sin(a) * d, Math.cos(a) * lean, 1, Math.sin(a) * lean, len, opt.r * (1 - 0.45 * f) * (0.8 + rnd() * 0.45), opt.sides, opt.tip, { taper: opt.taper, twist: rnd() * 6, rnd: opt.rough ? rnd : null, tipK: opt.tipK ?? 0.28 });
  }
  return bakeVertexAO(g.build({ uv: false }), { strength: 0.55, res: 20, curv: true });
}

const clusterDef = (seeds, near, far, opt, mat, tint, radius) => ({
  radius, tint, variants: seeds.map((s) => ({ lods: [[{ geo: cluster(near, s, opt), mat, tint: true }], [{ geo: cluster(far, s, opt), mat, tint: true }]], errs: [0.01, 0.045] })),
});

export function iceSpike(ctx) {
  const mat = ctx.mat('ice', () => geoMat({ vertexColors: true, layer: 'ice', mapping: 'triplanar', uvScale: 5, roughness: 0.18, instanceGI: true, wear: 0.3 }));
  return clusterDef([4, 13], 9, 4, { h: 1, r: 0.17, sides: 6, tip: 'point', taper: 0.42, spread: 0.36, lean: 0.55, fall: 0.62, rough: true, tipK: 0.5 }, mat, ctx.P.colors || [0xdcecf8, 0xc6def2, 0xb4d2ea], 0.42);
}
export function lavaSpike(ctx) {
  const mat = rockMat(ctx);
  // orgues basaltiques : prismes hexagonaux jointifs de hauteurs inégales
  return clusterDef([6, 21], 17, 7, { h: 0.95, r: 0.115, sides: 6, tip: 'flat', taper: 0.97, spread: 0.37, lean: 0.1, fall: 0.72, rough: false }, mat, ctx.P.colors || [0x3a322e, 0x2c2624, 0x463c38], 0.45);
}
export function crystal(ctx) {
  const em = new THREE.Color(ctx.P.emissive ?? 0x3a1010);
  const mat = ctx.mat('crystal', () => geoMat({ vertexColors: true, layer: 'crystal', mapping: 'triplanar', uvScale: 3, roughness: 0.12, emissive: em, instanceGI: true }));
  return clusterDef([5, 17], 10, 5, { h: 1.05, r: 0.12, sides: 6, tip: 'point', taper: 0.92, spread: 0.24, lean: 0.75, fall: 0.6, rough: false, tipK: 0.2 }, mat, ctx.P.colors || [0xe8483a, 0xffffff], 0.35);
}
