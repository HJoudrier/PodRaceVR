// Constructions et épaves : modules réutilisés (caissons, corniches, mâts, tuyères, hublots) assemblés par Geo.at.
import * as THREE from 'three';
import { facadeMaterial } from '../../../materials.js';
import { mulberry32 } from '../../../util.js';
import { Geo, xf } from '../builder.js';
import { cell } from '../foliage.js';
import { bakeVertexAO } from '../process.js';
import { vnoise2 } from '../noise.js';
import { geoMat, contract } from '../mat.js';
import { leafMat } from './trees.js';

const TAU = Math.PI * 2;
export const metalMat = (ctx) => ctx.mat('metal', () => geoMat({ vertexColors: true, layer: 'metalPainted', mapping: 'triplanar', uvScale: 3, roughness: 0.55, metalness: 0.35, instanceGI: true, wear: 0.6, dirt: 0.5 }));
export const rustMat = (ctx) => ctx.mat('rust', () => geoMat({ vertexColors: true, layer: 'metalRusty', mapping: 'triplanar', uvScale: 6, roughness: 0.72, metalness: 0.45, instanceGI: true, wear: 0.8, dirt: 0.7, side: THREE.DoubleSide }));
export const stoneMat = (ctx, layer = 'concrete') => ctx.mat('stone:' + layer, () => geoMat({ vertexColors: true, layer, mapping: 'triplanar', uvScale: 5, roughness: 0.9, instanceGI: true, wear: 0.5, dirt: 0.6 }));
// Vitrages éclairés et enseignes : un seul matériau émissif, la couleur est au sommet.
export const glowMat = (ctx) => ctx.mat('glow', () => { const m = new THREE.MeshBasicMaterial({ vertexColors: true }); m.color.setScalar(2.2); return m; });
const done = (g, res = 26, strength = 0.85, curv = true) => bakeVertexAO(g.build({ uv: false }), { strength, res, curv });

// ---------------------------------------------------------------- modules
// Mât d'antennes : fût, haubans, paraboles.
function mast(g, h, l) {
  g.cyl(0.02 * h + 0.004, 0.006, h, l ? 4 : 6);
  if (l) return;
  for (const [y, r] of [[0.45, 0.05], [0.7, 0.036]]) g.at(xf(0, h * y, 0), (q) => q.box(r * 2, 0.006, 0.006).box(0.006, 0.006, r * 2));
}
const railing = (g, r, y, n, h = 0.04) => {
  for (let k = 0; k < n; k++) { const a = (k / n) * TAU; g.at(xf(Math.cos(a) * r, y, Math.sin(a) * r), (q) => q.box(0.006, h, 0.006)); }
  g.at(xf(0, y + h, 0), (q) => q.lathe([[r - 0.005, 0], [r + 0.005, 0.004], [r - 0.005, 0.008]], Math.min(24, n * 2)));
};

// ---------------------------------------------------------------- immeubles (unité : 1 x 1 x 1, étiré par l'instance)
export function building(ctx) {
  const f = ctx.theme.facade || { wall: 0x8a8fa0, window: 0x2a3448, lit: 0xffd890, roof: 0x5a5f70 };
  const mat = ctx.mat('facade', () => facadeMaterial(f, contract({ vertexColors: true, instanceGI: true, layer: 'concrete' })));
  const neon = glowMat(ctx), neonC = ctx.theme.railColor;
  // h = hauteur ; b = chanfrein ; chaque volume reçoit corniche et socle
  const vol = (g, x, z, w, d, y0, y1, l, cornice = true) => {
    g.at(xf(x, y0, z), (q) => q.box(w, y1 - y0, d, l ? 0 : 0.018));
    if (cornice && !l) {
      g.at(xf(x, y1 - 0.012, z), (q) => q.box(w + 0.035, 0.012, d + 0.035, 0.004));
      g.at(xf(x, y1, z), (q) => { for (const s of [-1, 1]) { q.at(xf(s * (w / 2 - 0.008), 0, 0), (z2) => z2.box(0.014, 0.009, d)); q.at(xf(0, 0, s * (d / 2 - 0.008)), (z2) => z2.box(w, 0.009, 0.014)); } });
    }
  };
  const roofKit = (g, x, z, w, y, rnd) => { // édicules, ventilation, réservoir
    for (let k = 0; k < 4; k++) g.at(xf(x + (rnd() - 0.5) * w * 0.6, y, z + (rnd() - 0.5) * w * 0.6, 0, rnd() * 0.4, 0), (q) => q.box(0.06 + rnd() * 0.1, 0.012 + rnd() * 0.018, 0.06 + rnd() * 0.08, 0.004));
    g.at(xf(x + w * 0.25, y, z - w * 0.2), (q) => q.cyl(0.045, 0.045, 0.028, 9, 0.004));
  };
  const strip = (g, x, y0, y1, z, w = 0.012) => g.color(neonC).at(xf(x, y0, z), (q) => q.box(w, y1 - y0, w));
  const shapes = [
    (g, n, l, rnd) => { // tour à retraits successifs
      vol(g, 0, 0, 1, 1, -0.02, 0.09, l); vol(g, 0, 0, 0.88, 0.88, 0.09, 0.56, l); vol(g, 0.03, 0, 0.68, 0.72, 0.56, 0.8, l); vol(g, 0.05, 0.02, 0.44, 0.46, 0.8, 0.94, l);
      if (!l) { for (const s of [-1, 1]) for (const p of [-0.28, 0, 0.28]) { g.at(xf(s * 0.448, 0.09, p), (q) => q.box(0.03, 0.47, 0.045, 0.008)); g.at(xf(p, 0.09, s * 0.448), (q) => q.box(0.045, 0.47, 0.03, 0.008)); } roofKit(g, 0.05, 0.02, 0.4, 0.94, rnd); }
      g.at(xf(0.05, 0.94, 0.02), (q) => mast(q, 0.13, l));
      strip(n, 0.375, 0.57, 0.8, 0.362); strip(n, -0.315, 0.57, 0.8, -0.362);
    },
    (g, n, l, rnd) => { // lame double reliée par des passerelles
      vol(g, 0, 0, 1, 0.96, -0.02, 0.06, l); vol(g, -0.24, 0, 0.42, 0.9, 0.06, 0.97, l); vol(g, 0.26, 0.06, 0.38, 0.72, 0.06, 0.74, l);
      for (const y of [0.3, 0.52]) g.at(xf(0.02, y, 0), (q) => q.box(0.14, 0.03, 0.3, l ? 0 : 0.006));
      if (!l) { for (let k = 0; k < 7; k++) g.at(xf(-0.462, 0.06, -0.4 + k * 0.133), (q) => q.box(0.025, 0.91, 0.02)); roofKit(g, 0.26, 0.06, 0.34, 0.74, rnd); roofKit(g, -0.24, 0, 0.36, 0.97, rnd); }
      n.color(ctx.theme.stands.awnings[1]).at(xf(0.455, 0.42, 0.06), (q) => q.box(0.016, 0.2, 0.16)); strip(n, -0.03, 0.62, 0.97, 0.452);
    },
    (g, n, l, rnd) => { // tour octogonale à couronne
      const oct = (r, y0, y1) => g.at(xf(0, y0, 0, 0, Math.PI / 8, 0), (q) => q.lathe([[r, 0], [r, y1 - y0], [r - 0.03, y1 - y0], [0, y1 - y0]], 8, { crease: 0.99 }));
      vol(g, 0, 0, 0.98, 0.98, -0.02, 0.07, l); oct(0.49, 0.07, 0.4); oct(0.44, 0.4, 0.7); oct(0.37, 0.7, 0.88); oct(0.25, 0.88, 0.93);
      if (!l) { for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU + Math.PI / 8; g.at(xf(Math.cos(a) * 0.45, 0.07, Math.sin(a) * 0.45, 0, -a, 0), (q) => q.box(0.035, 0.84, 0.03, 0.006)); } roofKit(g, 0, 0, 0.36, 0.93, rnd); }
      g.at(xf(0, 0.93, 0), (q) => mast(q, 0.16, l));
      n.color(neonC).at(xf(0, 0.885, 0, 0, Math.PI / 8, 0), (q) => q.lathe([[0.262, 0], [0.268, 0.004], [0.262, 0.008]], 8));
    },
  ];
  return {
    radius: 0.72, building: true,
    variants: shapes.map((fn, i) => ({ lods: [0, 1].map((l) => { const g = new Geo(), n = new Geo(); fn(g, n, l, mulberry32(i + 3)); return [{ geo: done(g, 30, 0.7, false), mat }, { geo: n.build({ uv: false }), mat: neon }]; }) })),
  };
}

// ---------------------------------------------------------------- habitats
export function domeHouse(ctx) {
  const S = ctx.theme.stands, wall = stoneMat(ctx, ctx.biome.houseLayer || 'clay');
  const mk = (l) => {
    const g = new Geo(), d = new Geo(), n = new Geo(), s = l ? 12 : 26;
    g.color(S.a).lathe([[1.08, -0.05], [1.06, 0.06], [1.0, 0.1], [0.98, 0.62], [1.05, 0.66], [1.05, 0.73], [0.96, 0.75]], s, { crease: 0.7 });
    d.color(0xffffff).at(xf(0, 0.74, 0), (q) => q.lathe([[0.96, 0], [0.93, 0.2], [0.82, 0.42], [0.62, 0.62], [0.34, 0.75], [0.12, 0.79], [0.1, 0.92], [0, 0.95]], s, { crease: 0.6 }));
    if (!l) for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU; d.at(xf(Math.cos(a) * 0.93, 0.76, Math.sin(a) * 0.93, 0, -a, 0.75), (q) => q.box(0.05, 0.36, 0.05, 0.01)); }
    // porche voûté, contreforts, fenêtres éclairées, annexe, cheminée
    g.at(xf(0, 0, 1.0), (q) => { q.box(0.52, 0.52, 0.3, 0.03); q.color(0x2a1c12).at(xf(0, 0, 0.12), (z) => z.box(0.28, 0.4, 0.08)); });
    g.color(S.b).at(xf(-1.05, 0, -0.3, 0, 0.5, 0), (q) => { q.box(0.6, 0.5, 0.62, 0.05); q.at(xf(0, 0.5, 0), (z) => z.box(0.66, 0.05, 0.68, 0.015)); });
    if (!l) {
      for (let k = 0; k < 6; k++) { const a = 0.5 + k * 0.87; g.at(xf(Math.cos(a) * 1.03, 0, Math.sin(a) * 1.03, 0, -a, 0), (q) => q.box(0.14, 0.55, 0.12, 0.03)); }
      g.at(xf(-0.5, 1.05, -0.45), (q) => q.cyl(0.07, 0.05, 0.36, 8, 0.012));
      for (const [x, z] of [[1.35, 0.7], [1.5, 0.45], [1.32, 0.35]]) g.color(S.b).at(xf(x, -0.02, z), (q) => q.lathe([[0, 0], [0.08, 0], [0.12, 0.09], [0.07, 0.2], [0.09, 0.23], [0.06, 0.23]], 8));
    }
    n.color(ctx.theme.facade ? ctx.theme.facade.lit : 0xffc470);
    for (const a of [0.35, 2.4, 3.6, 5.2]) n.at(xf(Math.cos(a) * 0.985, 0.3, Math.sin(a) * 0.985, 0, -a, 0), (q) => q.box(0.03, 0.15, 0.1));
    return [{ geo: done(g), mat: wall }, { geo: done(d, 22, 0.4), mat: stoneMat(ctx, 'metalPainted'), tint: true }, { geo: n.build({ uv: false }), mat: glowMat(ctx) }];
  };
  return { radius: 1.3, tint: ctx.P.colors || [0x3a9a6a, 0xc9a040, 0x6a8ab0], variants: [{ lods: [mk(0), mk(1)] }] };
}

export function tower(ctx) {
  const S = ctx.theme.stands;
  const mk = (l) => {
    const g = new Geo(), n = new Geo(), s = l ? 10 : 24;
    // fût effilé à nervures, plateau d'accostage, coupole, éperon inférieur
    g.color(S.a).lathe([[0.1, -0.03], [0.095, 0.03], [0.07, 0.12], [0.056, 0.4], [0.06, 0.66], [0.1, 0.76], [0.2, 0.81], [0.29, 0.835], [0.31, 0.85], [0.31, 0.87], [0.25, 0.876]], s, { crease: 0.8 });
    g.color(S.b).lathe([[0.25, 0.874], [0.235, 0.9], [0.2, 0.905], [0.17, 0.92], [0.15, 0.955], [0.1, 0.985], [0.03, 1.0], [0.012, 1.03], [0.004, 1.17]], s, { crease: 0.8 });
    if (!l) {
      for (let k = 0; k < 6; k++) { const a = (k / 6) * TAU; g.color(S.b).tube([[Math.cos(a) * 0.088, 0.0, Math.sin(a) * 0.088, 0.012], [Math.cos(a) * 0.06, 0.4, Math.sin(a) * 0.06, 0.007], [Math.cos(a) * 0.1, 0.75, Math.sin(a) * 0.1, 0.01], [Math.cos(a) * 0.26, 0.826, Math.sin(a) * 0.26, 0.008]], 5, {}); }
      for (let k = 0; k < 3; k++) { const a = k * 2.094 + 0.5; g.color(S.a).at(xf(Math.cos(a) * 0.38, 0.852, Math.sin(a) * 0.38, 0, -a, 0), (q) => { q.box(0.17, 0.012, 0.07, 0.003); q.at(xf(0.07, 0.012, 0.028), (z) => z.box(0.012, 0.03, 0.006)); }); }
      railing(g.color(S.b), 0.3, 0.87, 20, 0.016);
      for (const y of [0.2, 0.32, 0.5, 0.6]) g.at(xf(0, y, 0), (q) => q.lathe([[0.058, 0], [0.07, 0.006], [0.058, 0.012]], 14, { crease: 0.9 }));
    }
    n.color(ctx.theme.facade ? ctx.theme.facade.lit : 0xffd090);
    n.lathe([[0.2365, 0.884], [0.2295, 0.896]], s); n.lathe([[0.302, 0.8415], [0.3125, 0.852]], s);
    if (!l) for (const y of [0.14, 0.25, 0.44, 0.55]) for (const a of [0.5, 2.6, 4.7]) n.at(xf(Math.cos(a) * 0.064, y, Math.sin(a) * 0.064, 0, -a, 0), (q) => q.box(0.012, 0.03, 0.01));
    return [{ geo: done(g, 30, 0.7), mat: stoneMat(ctx, 'metalPainted'), tint: false }, { geo: n.build({ uv: false }), mat: glowMat(ctx) }];
  };
  return { radius: 0.35, variants: [{ lods: [mk(0), mk(1)] }] };
}

export function stiltPod(ctx) {
  const mk = (l) => {
    const g = new Geo(), n = new Geo(), s = l ? 12 : 28;
    const leg = (k) => { const a = (k * Math.PI) / 2 + 0.6; return [Math.cos(a), Math.sin(a)]; };
    g.color(0xa9b3ba);
    for (let k = 0; k < 4; k++) {
      const [c, z] = leg(k), [c2, z2] = leg(k + 1);
      g.tube([[c * 0.4, -0.05, z * 0.4, 0.042], [c * 0.37, 0.12, z * 0.37, 0.03], [c * 0.27, 0.72, z * 0.27, 0.024]], l ? 5 : 9);
      if (!l) { // contreventement en croix, passerelle et collier de marée
        g.color(0x8a949c).tube([[c * 0.365, 0.16, z * 0.365, 0.009], [c2 * 0.31, 0.46, z2 * 0.31, 0.009]], 4).tube([[c2 * 0.365, 0.16, z2 * 0.365, 0.009], [c * 0.31, 0.46, z * 0.31, 0.009]], 4).tube([[c * 0.31, 0.47, z * 0.31, 0.011], [c2 * 0.31, 0.47, z2 * 0.31, 0.011]], 4);
        g.color(0x5a6a5e).at(xf(c * 0.385, 0.03, z * 0.385), (q) => q.cyl(0.05, 0.044, 0.05, 8)).color(0xa9b3ba);
      }
    }
    g.color(0xe4eaee).lathe([[0.06, 0.6], [0.09, 0.66], [0.24, 0.705], [0.42, 0.745], [0.49, 0.79], [0.5, 0.82], [0.485, 0.826], [0.48, 0.856], [0.45, 0.862], [0.4, 0.9], [0.28, 0.95], [0.12, 0.975], [0.1, 1.0], [0, 1.005]], s, { crease: 0.82 });
    if (!l) {
      g.color(0xc2ccd2);
      for (let k = 0; k < 12; k++) { const a = (k / 12) * TAU; g.at(xf(Math.cos(a) * 0.487, 0.8, Math.sin(a) * 0.487, 0, -a, 0), (q) => q.box(0.026, 0.06, 0.02, 0.004)); }
      for (const [a, r] of [[0.9, 0.6], [3.9, 0.62]]) { g.at(xf(Math.cos(a) * r, 0.79, Math.sin(a) * r, 0, -a, 0), (q) => { q.cyl(0.13, 0.13, 0.014, 16, 0.003); q.at(xf(-0.1, 0.002, 0), (z) => z.box(0.14, 0.01, 0.05)); }); }
      railing(g, 0.3, 0.945, 16, 0.02);
      g.at(xf(0.16, 0.94, 0.1), (q) => mast(q, 0.16, 0)); g.at(xf(-0.2, 0.93, -0.12), (q) => q.cyl(0.05, 0.05, 0.04, 10, 0.006));
      g.color(0x8a949c).cyl(0.035, 0.035, 0.62, 8); // ascenseur central plongeant
    }
    n.color(ctx.theme.facade ? ctx.theme.facade.lit : 0x9fe0ff).lathe([[0.4835, 0.832], [0.4825, 0.85]], s);
    if (!l) for (let k = 0; k < 9; k++) { const a = k * 0.698; n.at(xf(Math.cos(a) * 0.335, 0.722, Math.sin(a) * 0.335, 0, -a, 0.4), (q) => q.box(0.02, 0.016, 0.03)); }
    return [{ geo: done(g, 30, 0.7), mat: metalMat(ctx) }, { geo: n.build({ uv: false }), mat: glowMat(ctx) }];
  };
  return { radius: 0.62, variants: [{ lods: [mk(0), mk(1)] }] };
}

// ---------------------------------------------------------------- ruines
const blocks = (g, w, h, d, l, rnd, shade = 0.1) => { // assise de blocs taillés, légèrement désalignés
  const n = l ? 1 : Math.max(1, Math.round(w / 0.17));
  for (let k = 0; k < n; k++) { const bw = w / n, s = 1 - shade * rnd(); const c = g.col; g.col = [c[0] * s, c[1] * s, c[2] * s * 0.98]; g.at(xf(-w / 2 + bw * (k + 0.5), 0, (rnd() - 0.5) * 0.01), (q) => q.box(bw * 0.985, h, d, l ? 0 : 0.009)); g.col = c; }
};
export function temple(ctx) {
  const st = stoneMat(ctx, 'rock');
  const mk = (l) => {
    const g = new Geo(), v = new Geo(), rnd = mulberry32(12), stone = 0x9c9a88;
    let y = -0.04;
    const T = [[1.1, 0.17], [0.9, 0.17], [0.71, 0.16], [0.53, 0.15], [0.37, 0.13]];
    T.forEach(([w, h], k) => {
      g.color(stone, 0.92 + k * 0.03);
      g.at(xf(0, y, 0), (q) => q.lathe([[w * 0.707, 0], [w * 0.66, h * 0.62], [w * 0.685, h * 0.66], [w * 0.685, h], [0, h]], 4, { a0: Math.PI / 4, a1: Math.PI / 4 + TAU, crease: 0.995 })); // talus et tablero
      if (!l) for (let q = 0; q < 4; q++) g.at(xf(0, y + h * 0.66, 0, 0, q * Math.PI / 2, 0), (z) => { const n = Math.round(w / 0.11); for (let b = 0; b < n; b++) if (rnd() > 0.16) z.at(xf((b + 0.5 - n / 2) * (w * 0.96 / n), 0.01, w * 0.487), (u) => u.box((w / n) * 0.7, h * 0.24, 0.014)); });
      y += h;
    });
    // escaliers à balustrades sur deux faces
    for (const r of [0, Math.PI]) g.at(xf(0, 0, 0, 0, r, 0), (q) => {
      const n = l ? 1 : 26;
      if (l) q.at(xf(0, 0, 0.36, -0.72, 0, 0), (z) => z.box(0.2, 0.5, 0.2)); else for (let k = 0; k < n; k++) q.color(stone, 0.8 + 0.2 * rnd()).at(xf((rnd() - 0.5) * 0.004, -0.04 + (k * 0.76) / n, 0.6 - (k * 0.38) / n), (z) => z.box(0.17, 0.76 / n + 0.004, 0.07));
      for (const s of [-1, 1]) q.color(stone, 1.05).at(xf(s * 0.105, -0.06, 0.615, -0.463, 0, 0), (z) => z.box(0.035, 0.88, 0.045, 0.006));
    });
    // sanctuaire : piliers, linteau, crête ajourée effondrée d'un côté
    g.color(stone, 0.95);
    for (const s of [-1, 1]) for (const z0 of [-0.09, 0.09]) g.at(xf(s * 0.1, y, z0), (q) => q.box(0.06, 0.13, 0.05, 0.005));
    g.at(xf(0, y, -0.02), (q) => q.color(0x3a3a30).box(0.14, 0.12, 0.1)); g.color(stone).at(xf(0, y + 0.13, 0), (q) => q.box(0.32, 0.04, 0.26, 0.008)); g.at(xf(-0.02, y + 0.17, 0), (q) => q.box(0.22, 0.05, 0.1, 0.006));
    if (!l) { for (let k = 0; k < 5; k++) g.at(xf(-0.1 + k * 0.045, y + 0.22, 0), (q) => q.box(0.026, 0.1 - k * 0.014, 0.05, 0.004)); for (let k = 0; k < 14; k++) { const a = rnd() * TAU, r = 0.62 + rnd() * 0.22; g.color(stone, 0.75 + rnd() * 0.3).at(xf(Math.cos(a) * r, -0.03, Math.sin(a) * r, rnd() * 0.5, rnd() * 3, rnd() * 0.4), (q) => q.box(0.05 + rnd() * 0.05, 0.04, 0.05, 0.006)); } }
    // végétation qui reprend ses droits sur les gradins
    const c = new THREE.Color(0xffffff); v.color(c.getHex());
    for (let k = 0; k < (l ? 8 : 30); k++) {
      const t = T[k % 4], side = Math.floor(rnd() * 4) * (Math.PI / 2), yy = T.slice(0, (k % 4) + 1).reduce((s, q) => s + q[1], -0.04), u = (rnd() - 0.5) * t[0] * 0.85, s = 0.045 + rnd() * 0.04;
      v.at(xf(0, 0, 0, 0, side, 0), (q) => { q.card([u, yy - s * 0.7, t[0] * 0.497], [s, 0, 0], [0, s * 1.1, 0], cell('moss'), null, { phase: rnd(), shade: 0.8 }); q.card([u, yy + s * 0.45, t[0] * 0.46], [s, 0, 0], [0, s * 0.8, s * 0.3], cell('bush'), null, { phase: rnd() }); });
    }
    return [{ geo: done(g, 34, 0.95), mat: st }, { geo: v.build({ card: false }), mat: ctx.mat('leaf1:1', () => leafMat(ctx, null, false)), tint: true, leaf: true }];
  };
  return { radius: 0.85, tint: ctx.biome.leaves, variants: [{ lods: [mk(0), mk(1)] }] };
}

// Colonnade brisée : fûts cannelés, chapiteaux, linteau tombé, tambours épars.
export function ruin(ctx) {
  const mk = (l) => {
    const g = new Geo(), rnd = mulberry32(5), stone = 0xa09c8a;
    g.color(stone).at(xf(0, -0.06, 0), (q) => { blocks(q, 1.5, 0.1, 0.62, l, rnd); q.at(xf(0, 0.1, 0), (z) => blocks(z, 1.36, 0.06, 0.5, l, rnd)); });
    const col = (x, z, h, cap) => g.at(xf(x, 0.1, z), (q) => {
      q.color(stone, 0.98).box(0.17, 0.035, 0.17, 0.008);
      q.at(xf(0, 0.035, 0), (u) => u.lathe([[0.075, 0], [0.066, 0.02], [0.058, h * 0.5], [0.052, h], [0, h + (cap ? 0 : 0.02)]], l ? 6 : 16, { wob: l ? null : (a) => 1 + 0.045 * Math.cos(a * 8), crease: 0.8 }));
      if (cap) q.at(xf(0, 0.035 + h, 0), (u) => { u.lathe([[0.052, 0], [0.062, 0.01], [0.06, 0.02], [0.092, 0.06], [0, 0.06]], l ? 6 : 14); u.at(xf(0, 0.06, 0), (w) => w.box(0.19, 0.03, 0.19, 0.006)); });
    });
    col(-0.56, 0.12, 0.72, true); col(-0.2, 0.12, 0.72, true); col(0.2, 0.12, 0.45, false); col(0.56, 0.12, 0.2, false);
    g.color(stone, 1.03).at(xf(-0.38, 0.945, 0.12, 0, 0, 0), (q) => blocks(q, 0.62, 0.1, 0.16, l, rnd));
    g.at(xf(0.4, 0.12, 0.42, 0.1, 0.5, 0.06), (q) => q.box(0.5, 0.1, 0.15, 0.012));
    if (!l) for (const [x, z, a] of [[0.05, 0.5, 0.4], [0.82, 0.3, 1.4], [-0.75, 0.52, 2.4], [0.9, -0.2, 0.2]]) g.color(stone, 0.8 + rnd() * 0.25).at(xf(x, 0.03, z, Math.PI / 2, a, 0), (q) => q.lathe([[0, 0], [0.06, 0], [0.062, 0.13], [0, 0.13]], 12, { wob: (an) => 1 + 0.045 * Math.cos(an * 8) }));
    return [{ geo: done(g, 30, 0.95), mat: stoneMat(ctx, 'rock') }];
  };
  return { radius: 0.95, tilt: 0.05, variants: [{ lods: [mk(0), mk(1)] }] };
}

// ---------------------------------------------------------------- épaves
// Coque lofte : sections superelliptiques, bordé troué qui laisse voir les couples et les lisses.
function hull(g, l, { len, w, h, sec = 26, seg = 20, holes = 0.32, breakAt = 0.82, seed = 1 }) {
  if (l) { sec = 11; seg = 10; }
  const prof = (u) => { const a = Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0.0, u * 0.93 + 0.055))), 0.42); return a * (1 - 0.18 * u); };
  const pt = (u, a, k = 1) => { const p = prof(u) * k, c = Math.cos(a), s = Math.sin(a), e = 0.72; return [Math.sign(c) * Math.pow(Math.abs(c), e) * w * p, Math.sign(s) * Math.pow(Math.abs(s), e) * h * p * (s < 0 ? 0.7 : 1), (u - 0.5) * len]; };
  const id = [];
  for (let i = 0; i <= sec; i++) for (let j = 0; j <= seg; j++) {
    const u = i / sec, a = (j / seg) * TAU, p = pt(u, a), plate = 0.86 + 0.24 * vnoise2(i * 1.7, j * 2.3 + seed);
    const n = [Math.cos(a) * h, Math.sin(a) * w, (u - 0.5) * 0.5 * Math.min(w, h)], m = Math.hypot(...n);
    id.push(g.v(p[0], p[1], p[2], n[0] / m, n[1] / m, n[2] / m, 0, 0, plate));
  }
  for (let i = 0; i < sec; i++) for (let j = 0; j < seg; j++) {
    const u = i / sec, hole = vnoise2(i * 0.5 + seed * 3, j * 0.45) + (u > breakAt ? (u - breakAt) * 7 : 0);
    if (hole > 1 - holes * 1.7) continue;
    const a = id[i * (seg + 1) + j], b = a + 1, c = a + seg + 1, d = c + 1;
    g.tri(a, b, c).tri(b, d, c);
  }
  if (!l) { // couples et lisses
    const c = g.col; g.col = [c[0] * 0.5, c[1] * 0.42, c[2] * 0.36];
    for (let i = 1; i < sec; i += 2) { const p = []; for (let j = 0; j <= 18; j++) p.push([...pt(i / sec, (j / 18) * TAU, 0.965), h * 0.035]); g.tube(p, 4); }
    for (let j = 0; j < 6; j++) { const p = []; for (let i = 0; i <= 9; i++) p.push([...pt(0.04 + (i / 9) * 0.94, j * 1.05 + 0.3, 0.955), h * 0.028]); g.tube(p, 4); }
    g.col = c;
  }
}
export function wreckHull(ctx) {
  const mk = (l) => {
    const g = new Geo();
    // vaisseau couché, étrave plantée dans le sable, arrière éventré
    g.color(0x9a9ca0).at(xf(0, 0.1, 0, 0.03, 0, 0), (q) => hull(q, l, { len: 1.9, w: 0.3, h: 0.24, seed: 4 }));
    g.color(0x8a8a8c).at(xf(0, 0.32, -0.25), (q) => { q.box(0.3, 0.1, 0.5, 0.02); q.at(xf(0, 0.1, -0.05), (z) => { z.box(0.2, 0.09, 0.26, 0.02); z.at(xf(0, 0.09, -0.05), (u) => { u.box(0.12, 0.06, 0.1, 0.012); u.at(xf(0, 0.06, 0), (w) => mast(w, 0.2, l)); }); }); });
    for (const s of [-1, 1]) g.color(0x6e6a66).at(xf(s * 0.38, 0.06, 0.52, Math.PI / 2, 0, 0), (q) => { q.lathe([[0.05, -0.36], [0.1, -0.3], [0.12, 0], [0.11, 0.2], [0.13, 0.24], [0.13, 0.36], [0.1, 0.36], [0.08, 0.24]], l ? 8 : 18, { crease: 0.85 }); });
    for (const s of [-1, 1]) g.color(0x7e7a74).at(xf(s * 0.26, 0.08, 0.5, 0, 0, s * 0.15), (q) => q.box(0.16, 0.035, 0.3, 0.008));
    g.color(0x8c8c90).at(xf(0.02, 0.3, 0.62, 0.42, 0, 0.12), (q) => q.box(0.03, 0.42, 0.26, 0.008)); // dérive brisée
    if (!l) { const rnd = mulberry32(3); for (let k = 0; k < 16; k++) g.color(0x807a72, 0.7 + rnd() * 0.5).at(xf((rnd() - 0.5) * 0.44, 0.33 + rnd() * 0.02, -0.75 + rnd() * 1.1, 0, rnd(), 0), (q) => q.box(0.03 + rnd() * 0.05, 0.02 + rnd() * 0.03, 0.04 + rnd() * 0.08, 0.004)); for (let k = 0; k < 9; k++) { const a = rnd() * TAU, r = 0.5 + rnd() * 0.35; g.at(xf(Math.cos(a) * r, 0, Math.sin(a) * r * 1.4, rnd(), rnd() * 3, rnd()), (q) => q.box(0.1 * rnd() + 0.03, 0.012, 0.12 * rnd() + 0.04)); } }
    return [{ geo: done(g, 40, 0.85), mat: rustMat(ctx), tint: true }];
  };
  return { radius: 1.0, tilt: 0.3, tint: [0xd8dade, 0xc8bcae, 0xe0dcd4], variants: [{ lods: [mk(0), mk(1)] }] };
}

export function wreckRing(ctx) {
  const mk = (l) => {
    const g = new Geo(), n = l ? 14 : 30, rnd = mulberry32(9);
    // anneau de station rompu : caissons, nervures, rayons, moyeu
    for (let k = 0; k < n; k++) {
      const a = (k / n) * TAU * 0.86 - 0.35, L = (TAU * 0.86 * 0.46) / n;
      g.color(0x9a9ca0, 0.8 + rnd() * 0.35).at(xf(Math.cos(a) * 0.46, 0.33 + Math.sin(a) * 0.46, 0, 0, 0, a), (q) => { q.at(xf(0, -L / 2, 0), (z) => z.box(0.075, L * 0.97, 0.13, l ? 0 : 0.012)); if (!l && k % 2) q.color(0x6a645c).at(xf(0, -L * 0.12, 0), (z) => z.box(0.092, L * 0.24, 0.15, 0.006)); });
    }
    g.color(0x6e6a66).at(xf(0, 0.33, -0.09, Math.PI / 2, 0, 0), (q) => q.cyl(0.1, 0.1, 0.18, l ? 8 : 18, 0.015));
    for (const a of [0.4, 2.0, 3.5]) g.tube([[Math.cos(a) * 0.09, 0.33 + Math.sin(a) * 0.09, 0, 0.018], [Math.cos(a) * 0.43, 0.33 + Math.sin(a) * 0.43, 0, 0.018]], l ? 4 : 7);
    g.tube([[Math.cos(4.9) * 0.09, 0.33 + Math.sin(4.9) * 0.09, 0, 0.018], [Math.cos(5.0) * 0.25, 0.33 + Math.sin(5.0) * 0.25, 0.05, 0.014]], l ? 4 : 7);
    return [{ geo: done(g, 32, 0.8), mat: rustMat(ctx), tint: true }];
  };
  return { radius: 0.6, tilt: 0.25, tint: [0xd8dade, 0xc0a890, 0xe0dcd4], variants: [{ lods: [mk(0), mk(1)] }] };
}

export function wreckPart(ctx) {
  const shapes = [
    (g, l, rnd) => { // nacelle de réacteur couchée : aubes, tuyère, câbles arrachés
      g.color(0x9aa0a6).at(xf(-0.5, 0.24, 0, 0, 0, -Math.PI / 2 + 0.1), (q) => {
        q.lathe([[0.18, 0.02], [0.27, 0], [0.3, 0.05], [0.31, 0.35], [0.28, 0.62], [0.3, 0.64], [0.3, 0.7], [0.22, 0.95], [0.18, 0.95], [0.2, 0.72]], l ? 9 : 20, { crease: 0.85 });
        if (!l) { q.color(0x3a3634).at(xf(0, 0.12, 0), (z) => { z.lathe([[0.27, 0], [0, 0.0]], 14); for (let k = 0; k < 9; k++) z.at(xf(0, -0.03, 0, 0, k * 0.698, 0), (u) => u.at(xf(0.14, 0, 0, 0.6, 0, 0), (w) => w.box(0.24, 0.006, 0.06))); z.at(xf(0, -0.08, 0), (u) => u.lathe([[0, -0.02], [0.05, 0.02], [0.07, 0.09]], 10)); }); }
      });
      if (!l) for (let k = 0; k < 4; k++) g.color(0x2a2624).tube([[0.42, 0.3, (k - 1.5) * 0.06, 0.013], [0.6, 0.3 + rnd() * 0.1, (k - 1.5) * 0.1, 0.012], [0.68 + rnd() * 0.1, 0.05, (k - 1.5) * 0.14, 0.01]], 4);
      g.color(0x7a6a5a).at(xf(0.1, 0.42, 0.2, 0.5, 0.2, 0.1), (q) => q.box(0.4, 0.02, 0.3, 0.005));
    },
    (g, l, rnd) => { // pan de fuselage tordu à nervures, réservoir et caisses
      g.color(0xa09890);
      const R = 0.55, n = l ? 5 : 11;
      g.at(xf(-0.1, -0.18, 0, 0, 0.3, 0), (q) => {
        q.lathe([[R, -0.42], [R + 0.01, 0.0], [R - 0.02, 0.42]], n, { a0: 0.35, a1: 2.5 });
        if (!l) for (const y of [-0.38, -0.13, 0.13, 0.38]) { const p = []; for (let k = 0; k <= 10; k++) { const a = 0.35 + (k / 10) * 2.3; p.push([Math.cos(a) * (R - 0.03), y, Math.sin(a) * (R - 0.03), 0.018]); } q.color(0x6a5a4c).tube(p, 4); }
      });
      g.color(0x8a7058).at(xf(0.42, 0.13, 0.25, Math.PI / 2, 0.8, 0), (q) => q.lathe([[0, -0.2], [0.1, -0.19], [0.14, -0.14], [0.14, 0.14], [0.1, 0.19], [0, 0.2]], l ? 7 : 14, { crease: 0.6 }));
      if (!l) for (let k = 0; k < 6; k++) g.color(0x8a8278, 0.7 + rnd() * 0.4).at(xf((rnd() - 0.5) * 1.1, 0, (rnd() - 0.5) * 0.9, rnd() * 0.3, rnd() * 3, rnd() * 0.3), (q) => q.box(0.08 + rnd() * 0.12, 0.06 + rnd() * 0.08, 0.1 + rnd() * 0.1, 0.012));
    },
  ];
  return {
    radius: 0.65, tilt: 0.3, tint: [0xd8dade, 0xd0b8a0, 0xb8c0c4],
    variants: shapes.map((f, i) => ({ lods: [0, 1].map((l) => { const g = new Geo(); f(g, l, mulberry32(i + 7)); return [{ geo: done(g, 24, 0.85), mat: rustMat(ctx), tint: true }]; }) })),
  };
}
