// Sous-bois et flore : buissons, fougères, troncs couchés, champignons translucides, plantes à bulbes, nuages.
import * as THREE from 'three';
import { mulberry32 } from '../../../util.js';
import { Geo, xf } from '../builder.js';
import { cell } from '../foliage.js';
import { bakeVertexAO } from '../process.js';
import { vnoise2 } from '../noise.js';
import { geoMat, foliageVertex, LOD_GROW } from '../mat.js';
import { leafMat, barkMat, frond } from './trees.js';

const TAU = Math.PI * 2;

export function bush(ctx) {
  const lod = { value: 1e9 }, name = ctx.biome.bushCell || 'bush';
  const m0 = leafMat(ctx, lod, true), m1 = ctx.mat('leaf1:1', () => leafMat(ctx, null, false));
  const mk = (seed) => ({ lods: [0, 1].map((l) => {
    const g = new Geo(), rnd = mulberry32(seed);
    for (let k = 0; k < 17; k++) {
      const a = k * 2.399963, f = k / 17, r = 0.62 * Math.sqrt(1 - f) * (0.75 + rnd() * 0.4), y = 0.16 + 0.52 * f + rnd() * 0.08, s0 = 0.33 + rnd() * 0.12, ph = rnd(), b = rnd() * 3;
      const keep = k % 3 === 0; if (l && !keep) continue;
      const s = s0 * (l ? 1 + LOD_GROW : 1);
      for (const q of [0, 1]) { const an = b + q * 1.57; g.card([Math.cos(a) * r, y, Math.sin(a) * r], [Math.cos(an) * s, 0, Math.sin(an) * s], [Math.cos(a) * s * 0.35, s * 0.85, Math.sin(a) * s * 0.35], cell(name), [0, 0, 0, 0.6], { keep: keep ? 1 : 0, phase: ph, flex: 1.2, shade: 0.55 + 0.45 * f + 0.25 * r }); }
    }
    return [{ geo: g.build({ card: l === 0 }), mat: l ? m1 : m0, tint: true, leaf: true }];
  }) });
  return { radius: 0.9, tint: ctx.P.colors || ctx.biome.leaves, lodUniform: lod, variants: [mk(3), mk(19)] };
}

export function fern(ctx) {
  const m = ctx.mat('leaf1:1', () => leafMat(ctx, null, false));
  const name = ctx.biome.fernCell || 'fern';
  const mk = (l) => {
    const g = new Geo(), rnd = mulberry32(8), n = l ? 5 : 10;
    for (let k = 0; k < n; k++) frond(g, 0, 0.02, 0, k * 2.399963 + rnd() * 0.3, 0.95 * (0.75 + rnd() * 0.35), name === 'banana' ? 0.24 : 0.2 * (l ? 1.5 : 1), 1.15 - (k / n) * 0.55, 0.85, name, l ? 2 : 4, { phase: rnd(), shade: 0.75 + rnd() * 0.3, fold: 0.25 });
    return [{ geo: g.build(), mat: m, tint: true, leaf: true }];
  };
  return { radius: 0.7, tint: ctx.P.colors || ctx.biome.leaves, variants: [{ lods: [mk(0), mk(1)] }] };
}

// Tronc couché : écorce, cassure en échardes, racines arrachées, mousse sur le dessus.
export function log(ctx) {
  const mk = (l) => {
    const g = new Geo(), s = l ? 6 : 12, rnd = mulberry32(4);
    g.color(ctx.biome.logColor || 0x6a5440);
    g.at(xf(-0.5, 0.075, 0, 0, 0, -Math.PI / 2 - 0.03), (q) => q.tube([[0, 0, 0, 0.11], [0, 0.07, 0, 0.085], [0, 0.5, 0.01, 0.075], [0, 0.96, -0.01, 0.062]], s, { uRep: 3, vK: 6, cap: true, wob: (a, v) => 1 + 0.08 * Math.sin(a * 5) + 0.1 * vnoise2(a * 3, v * 7) }));
    if (!l) {
      for (let k = 0; k < 7; k++) { const a = k * 0.9 + rnd(), r = 0.12 + rnd() * 0.1; g.tube([[-0.48, 0.075, 0, 0.03], [-0.52, 0.075 + Math.sin(a) * r * 0.6, Math.cos(a) * r * 0.6, 0.016], [-0.55 - rnd() * 0.06, 0.075 + Math.sin(a) * r, Math.cos(a) * r, 0.003]], 4, { vK: 5 }); }
      for (let k = 0; k < 3; k++) { const a = 0.4 + k * 0.9, x = -0.15 + k * 0.22; g.tube([[x, 0.08, 0, 0.022], [x + 0.03, 0.08 + Math.sin(a) * 0.15, Math.cos(a) * 0.15, 0.012]], 5, { vK: 5, cap: true }); }
    }
    const geo = bakeVertexAO(g.build(), { strength: 0.9, res: 26 });
    const c = geo.attributes.color, n = geo.attributes.normal, p = geo.attributes.position, m = new THREE.Color(ctx.biome.moss || 0x5a7a34);
    for (let i = 0; i < c.count; i++) { const k = Math.max(0, n.getY(i) - 0.35) * (0.7 + 0.6 * vnoise2(p.getX(i) * 9, p.getZ(i) * 9)); c.setXYZ(i, c.getX(i) * (1 - k) + m.r * k, c.getY(i) * (1 - k) + m.g * k, c.getZ(i) * (1 - k) + m.b * k); }
    return [{ geo, mat: ctx.mat('barkS', () => geoMat({ vertexColors: true, layer: 'bark', uvScale: 1, instanceGI: true })), tint: false }];
  };
  return { radius: 0.55, tilt: 0.12, variants: [{ lods: [mk(0), mk(1)] }] };
}

// Champignon géant : pied fibreux à anneau, chapeau ondulé à verrues, lamelles rayonnantes qui laissent passer la lumière.
export function fungus(ctx) {
  const capM = ctx.mat('cap', () => foliageVertex(geoMat({ vertexColors: true, layer: 'leather', uvScale: 1, roughness: 0.42, instanceGI: true, emissive: new THREE.Color(0x0c0509), side: THREE.DoubleSide, foliage: true }), { sway: 0.5 }));
  const stM = ctx.mat('stalk', () => foliageVertex(geoMat({ vertexColors: true, layer: 'leather', uvScale: 1, roughness: 0.7, instanceGI: true }), { sway: 0.5 }));
  const mk = (seed, flat) => ({ lods: [0, 1].map((l) => {
    const s = new Geo(), c = new Geo(), rnd = mulberry32(seed), segs = l ? 11 : 26, lean = 0.05 + rnd() * 0.05;
    s.hasWind = c.hasWind = true;
    const H = flat ? 0.8 : 0.66, R = flat ? 0.44 : 0.36, wavy = (a, y) => 1 + 0.045 * Math.sin(a * 3 + seed) + 0.03 * Math.sin(a * 7 + 2);
    s.color(0xe8dcc4);
    s.tube([[0, -0.03, 0, 0.115], [0, 0.03, 0, 0.088], [lean * 0.2, 0.2, 0, 0.062], [lean * 0.6, H * 0.62, 0, 0.052], [lean, H, 0, 0.06]], l ? 6 : 12, { uRep: 2, vK: 4, wob: (a, v) => 1 + 0.05 * Math.sin(a * 9 + v * 3) });
    if (!l) { s.color(0xf0e6d2); s.at(xf(lean * 0.75, H * 0.66, 0), (q) => q.lathe([[0.15, -0.05], [0.12, 0.0], [0.05, 0.035]], 18, { wob: (a) => 1 + 0.12 * Math.sin(a * 6) })); }
    // lamelles : alternance claire / sombre par secteur, vers le bord
    const gills = l ? 11 : 44;
    s.at(xf(lean, H, 0), (q) => {
      for (let j = 0; j < gills; j++) {
        const a = (j / gills) * TAU, b = ((j + 1) / gills) * TAU, w0 = wavy(a) * R * 0.97, w1 = wavy(b) * R * 0.97, dip = -0.035;
        const k = l ? 0.72 : j % 2 ? 0.42 : 1.0;
        const i0 = q.v(Math.cos(a) * 0.045, 0.005, Math.sin(a) * 0.045, Math.cos(a) * 0.3, -1, Math.sin(a) * 0.3, 0, 0, k * 0.55), i1 = q.v(Math.cos(b) * 0.045, 0.005, Math.sin(b) * 0.045, Math.cos(b) * 0.3, -1, Math.sin(b) * 0.3, 0, 0, k * 0.55);
        const o1 = q.v(Math.cos(b) * w1, dip, Math.sin(b) * w1, Math.cos(b) * 0.3, -1, Math.sin(b) * 0.3, 0, 1, k), o0 = q.v(Math.cos(a) * w0, dip, Math.sin(a) * w0, Math.cos(a) * 0.3, -1, Math.sin(a) * 0.3, 0, 1, k);
        q.quad(i0, i1, o1, o0);
      }
    });
    c.color(0xffffff);
    const dome = flat ? 0.13 : 0.3, prof = [[R, -0.045], [R * 1.02, -0.015]];
    const rows = l ? 4 : 8;
    for (let k = 1; k <= rows; k++) { const u = k / rows; prof.push([R * Math.cos(u * 1.5708) * (1 + 0.04 * Math.sin(u * 9)), dome * Math.pow(Math.sin(u * 1.5708), flat ? 0.8 : 0.95) - (flat ? 0.05 * u * u : 0)]); }
    prof[prof.length - 1][0] = 0;
    c.at(xf(lean, H, 0), (q) => {
      q.lathe(prof, segs, { wob: wavy, uRep: 6, vK: 4, crease: 0.4 });
      if (!l) { q.color(0xfff4e0); for (let k = 0; k < 16; k++) { const a = k * 2.4, u = 0.2 + 0.72 * Math.sqrt((k + 0.5) / 16), r = R * u * 0.97, y = dome * Math.pow(Math.sqrt(Math.max(0, 1 - u * u)), flat ? 0.8 : 0.95) - (flat ? 0.04 * (1 - u) : 0); q.at(xf(Math.cos(a) * r, y - 0.004, Math.sin(a) * r, 0, 0, 0, 0.016 + rnd() * 0.018), (z) => z.lathe([[1, 0], [0.7, 0.45], [0, 0.6]], 6)); } }
    });
    const cg = c.build(), col = cg.attributes.color, p = cg.attributes.position;
    for (let i = 0; i < col.count; i++) { const d = Math.hypot(p.getX(i) - lean, p.getZ(i)) / R, k = 0.62 + 0.5 * d * d + 0.1 * vnoise2(p.getX(i) * 14, p.getZ(i) * 14); col.setXYZ(i, col.getX(i) * k, col.getY(i) * k, col.getZ(i) * k); }
    return [{ geo: bakeVertexAO(s.build(), { strength: 0.75, res: 22 }), mat: stM }, { geo: cg, mat: capM, tint: true }];
  }) });
  return { radius: 0.2, tint: ctx.P.colors || [0xe8408a, 0xff8a2a], impostor: true, variants: [mk(2, false), mk(7, true)] };
}

export function stalkPlant(ctx) {
  const st = barkMat(ctx, 1.4);
  const bm = ctx.mat('bulb', () => foliageVertex(geoMat({ vertexColors: true, layer: 'leaf', uvScale: 1, roughness: 0.35, instanceGI: true, emissive: new THREE.Color(0x2a2412), foliage: true }), { sway: 1.4 }));
  const mk = (l) => {
    const s = new Geo(), b = new Geo(), rnd = mulberry32(6);
    s.hasWind = b.hasWind = true;
    for (let k = 0; k < (l ? 3 : 6); k++) {
      const a = k * 2.4, r = 0.16 + rnd() * 0.16, h = 0.95 - k * 0.1 - rnd() * 0.08, c = Math.cos(a) * r * (k ? 1 : 0.2), z = Math.sin(a) * r * (k ? 1 : 0.2), n = l ? 3 : 6, p = [];
      for (let i = 0; i <= n; i++) { const u = i / n; p.push([c * u * u + 0.02 * Math.sin(u * 6 + k), h * u - 0.02, z * u * u, 0.026 * (1 - 0.55 * u)]); }
      s.color(0x7ab070).tube(p, l ? 4 : 6, { uRep: 1, vK: 6 });
      const R = 0.085 * (1 - k * 0.08);
      b.color(0xffffff).at(xf(c, h, z, 0, a, 0.25, R), (q) => q.lathe([[0, -0.95], [0.75, -0.55], [1, 0.05], [0.7, 0.75], [0.32, 1.1], [0.42, 1.35]], l ? 6 : 11, { wob: (an) => 1 + 0.08 * Math.cos(an * 6), crease: 0.3 }));
    }
    return [{ geo: bakeVertexAO(s.build(), { strength: 0.6, res: 22 }), mat: st }, { geo: b.build(), mat: bm, tint: true }];
  };
  return { radius: 0.2, tint: ctx.P.colors || [0xffe04a], impostor: true, variants: [{ lods: [mk(0), mk(1)] }] };
}
