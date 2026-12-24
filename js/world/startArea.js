// Zone de départ : portique en treillis et feux, tribunes couvertes et leur foule, stands d'atelier, dômes habités,
// projecteurs, réservoirs, carcasses de glisseurs. Tout le décor fixe tient en quatre maillages (métal, maçonnerie,
// toile, vitrages) ; la foule est instanciée et animée dans le vertex shader.
import * as THREE from 'three';
import { mulberry32 } from '../util.js';
import { bake } from '../gfx/bake.js';
import { G } from '../gfx/shared.js';
import { T } from '../gfx/tier.js';
import { Geo, xf } from '../gfx/geo/builder.js';
import { bakeVertexAO } from '../gfx/geo/process.js';
import { geoMat, chain, clothMaterial } from '../gfx/geo/mat.js';

const TAU = Math.PI * 2;
const bar = (g, a, b, r, s = 5) => g.tube([[...a, r], [...b, r]], T.lodBias < 1 ? Math.max(3, s - 2) : s, {});

// Poutre en treillis carré le long de X : membrures et diagonales.
function truss(g, len, w, h, n, r = 0.09) {
  for (const y of [0, h]) for (const z of [-w / 2, w / 2]) bar(g, [-len / 2, y, z], [len / 2, y, z], r, 6);
  const d = len / n;
  for (let k = 0; k < n; k++) {
    const x = -len / 2 + k * d, f = k % 2;
    for (const z of [-w / 2, w / 2]) bar(g, [x, f ? h : 0, z], [x + d, f ? 0 : h, z], r * 0.6, 4);
    for (const y of [0, h]) bar(g, [x, y, f ? -w / 2 : w / 2], [x + d, y, f ? w / 2 : -w / 2], r * 0.5, 3);
  }
}
const mastTruss = (g, h, w, n, r) => g.at(xf(0, h / 2, 0, 0, 0, Math.PI / 2), (q) => truss(q, h, w, w, n, r));

// Toile rectangulaire subdivisée ; le bord v = 1 est libre (ondule), v = 0 est attaché.
function cloth(g, p0, eu, ev, nu, nv, hex, phase, amp = 1, stripe = null) {
  const nx = eu[1] * ev[2] - eu[2] * ev[1], ny = eu[2] * ev[0] - eu[0] * ev[2], nz = eu[0] * ev[1] - eu[1] * ev[0], l = Math.hypot(nx, ny, nz), b = g.count;
  const a = new THREE.Color(hex).toArray(), c = stripe === null ? a : new THREE.Color(stripe).toArray();
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = i / nu, v = j / nv;
    g.color(Math.floor(v * 4) === 2 ? c : a); g.wind = [phase, v * amp, 0];
    g.v(p0[0] + eu[0] * u + ev[0] * v, p0[1] + eu[1] * u + ev[1] * v, p0[2] + eu[2] * u + ev[2] * v, nx / l, ny / l, nz / l, u * 2, v * 2);
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const k = b + j * (nu + 1) + i; g.quad(k, k + 1, k + nu + 2, k + nu + 1); }
  g.wind = [0, 0, 0]; g.hasWind = true;
}

const crate = (g, s, hex, rnd) => { g.color(hex, 0.8 + rnd() * 0.35).box(s, s * 0.8, s * 1.1, s * 0.04); g.at(xf(0, s * 0.3, 0), (q) => q.color(hex, 0.6).box(s * 1.03, s * 0.08, s * 1.13, 0)); };
const barrel = (g, hex, rnd) => g.color(hex, 0.75 + rnd() * 0.4).lathe([[0, 0], [0.38, 0], [0.4, 0.03], [0.4, 0.36], [0.43, 0.39], [0.4, 0.42], [0.4, 0.8], [0.43, 0.83], [0.4, 0.86], [0.4, 1.16], [0.38, 1.2], [0.36, 1.17], [0, 1.17]], 11);
function tank(g, r, len, hex) { // citerne sur berceaux
  g.at(xf(-len / 2, r + 0.5, 0, 0, 0, -Math.PI / 2), (q) => q.color(hex).lathe([[0, -0.35 * r], [r * 0.6, -0.25 * r], [r * 0.93, -0.05 * r], [r, 0.1], [r, len * 0.33], [r * 1.03, len * 0.335], [r, len * 0.35], [r, len * 0.66], [r * 1.03, len * 0.665], [r, len * 0.68], [r, len - 0.1], [r * 0.93, len + 0.05 * r], [r * 0.6, len + 0.25 * r], [0, len + 0.35 * r]], 18, { crease: 0.6 }));
  for (const x of [-len * 0.3, len * 0.3]) g.at(xf(x, -0.6, 0), (q) => q.color(0x5a5048).box(0.35, r + 0.8, r * 1.7, 0.05));
  g.at(xf(0, 2 * r + 0.45, 0), (q) => q.color(0x6a6058).cyl(0.35, 0.35, 0.25, 9, 0.04));
}
function wreckedPod(g, hex, rnd) { // carcasse de glisseur : réacteur éventré, nacelle, câble mort
  for (const s of [-1, 1]) g.at(xf(s * 1.5, 0.65, -1.5 + s * 0.5, 0.1 * s, 0.25 * s, 0.2 * s), (q) => {
    q.at(xf(0, 0, 0, Math.PI / 2, 0, 0), (z) => { z.color(s > 0 ? hex : 0x6a6058).lathe([[0.45, -1.7], [0.62, -1.75], [0.7, -1.6], [0.72, 0], [0.62, 1.1], [0.66, 1.2], [0.5, 1.9], [0.42, 1.9], [0.45, 1.2]], 14, { a1: s > 0 ? TAU : TAU * 0.72, crease: 0.85 }); z.color(0x3a3634).lathe([[0, -1.3], [0.3, -1.2], [0.36, -0.4], [0.3, 1], [0, 1.2]], 8); });
    for (let k = 0; k < 3; k++) q.color(hex, 0.7).at(xf(0, 0, -1.2, 0, 0, k * 2.1 + rnd()), (z) => z.at(xf(0, 0.68, 0), (u) => u.box(0.08, 0.5, 0.9, 0.02)));
  });
  g.at(xf(0.4, 0.25, 2.4, 0.08, 0.5, 0.16), (q) => { q.color(hex, 0.8).box(1.5, 0.6, 2.4, 0.2); q.at(xf(0, 0.6, 0.6), (z) => z.color(0x3a3634).box(1.0, 0.6, 0.3, 0.1)); });
  g.color(0x2a2624).tube([[1.2, 0.7, 0, 0.06], [0.9, 0.05, 0.9, 0.06], [0.5, 0.3, 1.4, 0.06]], 4).tube([[-1.4, 0.7, 0.2, 0.06], [-0.9, 0.04, 1.2, 0.06], [0.1, 0.3, 1.6, 0.06]], 4);
}

export function buildStartArea(env) {
  const t = env.track, th = env.theme, B = env.biome, C = th.gantry, S = th.stands, rnd = mulberry32(5);
  const e = t.width[0] / 2, el = !!env.elevated;
  const metal = new Geo(), stone = new Geo(), toile = new Geo(), glow = new Geo();
  const lit = th.facade ? th.facade.lit : 0xffd8a0;
  env.startMeshes = [];
  const crowd = []; // matrices des silhouettes : [x, y, z, lacet, excitation]
  // repère local d'une abscisse s ; dy(lat, z) = hauteur du sol relative à la piste
  const at = (s, fn) => {
    const i = Math.floor(t.wrapS(s) / t.step) % t.N, m = t.frameMatrix(i, 0, 0), v = new THREE.Vector3();
    const ground = (lat, z = 0) => { if (el) return -0.6; v.set(lat, 0, z).applyMatrix4(m); return env.heightAt(v.x, v.z) - t.py[i]; };
    const put = (g, lat, y, z, ry, f) => g.at(m, (q) => q.at(xf(lat, y, z, 0, ry, 0), f));
    const man = (lat, y, z, ry, exc) => { v.set(lat, y, z).applyMatrix4(m); crowd.push([v.x, v.y, v.z, ry + Math.atan2(t.tx[i], t.tz[i]), exc]); };
    fn({ i, m, put, ground, man, wall: t.wallH[i] > 2 || t.tunnel[i] || t.gap[i] || t.deck[i] });
  };

  // ------------------------------------------------ portique
  at(0, ({ put }) => {
    const hT = 23, L = 2 * e + 13;
    for (const s of [-1, 1]) put(metal, s * (e + 4), -2, 0, 0, (g) => {
      g.color(C.frame); mastTruss(g, hT, 2.6, 9, 0.17);
      g.color(C.cap).at(xf(0, hT, 0), (q) => { q.box(3.6, 0.5, 3.6, 0.1); q.at(xf(0, 0.5, 0), (z) => z.cyl(0.12, 0.05, 5, 6)); });
      for (let k = 0; k < 14; k++) g.at(xf(s * 1.5, 1.2 + k * 1.45, 0), (q) => q.box(0.06, 0.06, 0.7)); // échelle : repère d'échelle humaine
    });
    for (const s of [-1, 1]) put(stone, s * (e + 4), -4, 0, 0, (g) => g.color(S.b).box(4.6, 3.6, 4.6, 0.25));
    put(metal, 0, 17.4, 0, 0, (g) => {
      g.color(C.beam); truss(g, L, 2.4, 2.8, Math.round(L / 3), 0.16);
      g.color(C.cap).at(xf(0, 0.2, -1.5), (q) => q.box(23, 2.5, 0.5, 0.12)); // rampe des feux
      for (let k = 0; k < 5; k++) g.at(xf((k - 2) * 4, 1.45, -1.75, -Math.PI / 2, 0, 0), (q) => q.lathe([[1.25, 0], [1.3, 0.5], [1.12, 0.5], [1.05, 0.1]], 16));
      for (let k = 0; k < 8; k++) g.color(C.cap).at(xf((k - 3.5) * (L / 9), 2.95, 1, 0.5, 0, 0), (q) => q.box(0.9, 0.7, 0.4, 0.06));
      for (const x of [-L * 0.37, L * 0.37]) g.color(0x22242a).at(xf(x, -0.1, 1.45), (q) => q.box(7, 3, 0.3, 0.06));
    });
    put(glow, 0, 17.4, 0, 0, (g) => { for (let k = 0; k < 8; k++) g.color(lit).at(xf((k - 3.5) * (L / 9), 3.02, 1.24, 0.5, 0, 0), (q) => q.box(0.7, 0.5, 0.06)); g.color(th.railColor); for (const x of [-L * 0.37, L * 0.37]) for (let k = 0; k < 5; k++) g.at(xf(x - 2 + (k % 2) * 0.4, 0.25 + k * 0.5, 1.62), (q) => q.box(2 + ((k * 7) % 3), 0.16, 0.03)); });
    put(toile, 0, 0, 0, 0, (g) => { for (let k = 0; k < 4; k++) { const w = (2 * e - 4) / 4; cloth(g, [-e + 2 + k * w + 0.15, 17.3, -0.3], [w - 0.3, 0, 0], [0, -2.5, 0], 6, 4, k % 2 ? C.banner : S.awnings[1], k * 0.3, 0.35, 0xf4efe4); } });
  });
  env.startLights = new THREE.InstancedMesh(new THREE.SphereGeometry(0.95, 14, 10), new THREE.MeshBasicMaterial(), 5);
  { const m = t.frameMatrix(0, 0, 0); for (let k = 0; k < 5; k++) env.startLights.setMatrixAt(k, m.clone().multiply(xf((k - 2) * 4, 18.85, -2.0, 0, 0, 0, [1, 1, 0.45]))); }
  env.startLights.name = 'startLights'; env.startLights.frustumCulled = false;
  env.group.add(env.startLights);
  env.setStartLights(0);

  // ------------------------------------------------ tribunes (à droite)
  const LS = 52, rows = 9;
  const stand = (s, k) => at(s, ({ put, ground, man, wall }) => {
    if (wall) return;
    const lat = e + 19, y0 = el ? -0.6 : Math.min(ground(lat), ground(lat + 16), ground(lat + 8, 26), ground(lat + 8, -26));
    if (el) deck(put, e + 1.4, 46, LS + 10);
    put(stone, lat, y0 - 3, 0, 0, (g) => {
      g.color(S.b).at(xf(7.6, 0, 0), (q) => q.box(16.4, 5.0, LS + 2, 0.12)); // soubassement
      for (let r = 0; r < rows; r++) g.color(r % 2 ? S.a : S.b, 0.95).at(xf(0.9 + r * 1.75, 4.9, 0), (q) => { q.at(xf(0.4, 0, 0), (z) => z.box(1.9, 0.35 + r * 0.95, LS, 0.05)); q.color(r % 3 === k % 3 ? S.awnings[0] : S.a).at(xf(-0.1, 0.35 + r * 0.95, 0), (z) => z.box(0.75, 0.42, LS - 1, 0.05)); });
      for (const z of [-13, 0, 13]) for (let r = 0; r < rows; r++) g.color(S.b, 0.7).at(xf(1 + r * 1.75, 5.2 + r * 0.95, z), (q) => q.box(1.2, 0.62, 1.3)); // escaliers
      g.color(S.a).at(xf(16.6, 0, 0), (q) => q.box(0.7, 21, LS + 2, 0.1));
      for (let q = 0; q < 5; q++) g.color(S.b).at(xf(17.4, 0, (q - 2) * 12.5), (z) => z.box(1.4, 20, 1.2, 0.12)); // contreforts arrière
      for (let q = 0; q < 4; q++) g.color(0x2a2420).at(xf(-0.65, 2.4, (q - 1.5) * 12), (z) => z.box(0.2, 2.6, 2)); // vomitoires
    });
    put(metal, lat, y0 - 3, 0, 0, (g) => {
      g.color(C.cap); for (let q = 0; q < 14; q++) g.at(xf(-0.3, 5, (q - 6.5) * 4), (z) => z.box(0.08, 1.15, 0.08)); bar(g, [-0.3, 6.1, -LS / 2], [-0.3, 6.1, LS / 2], 0.05); bar(g, [-0.3, 5.6, -LS / 2], [-0.3, 5.6, LS / 2], 0.035);
      for (let q = 0; q < 5; q++) { const z = (q - 2) * 12.5; g.color(C.frame); bar(g, [16.2, 14, z], [16.2, 23, z], 0.22, 6); bar(g, [16.2, 22.6, z], [1.5, 20.2, z], 0.17, 6); bar(g, [16.2, 19, z], [7, 20.8, z], 0.12, 5); bar(g, [16.2, 23, z], [4, 20.7, z], 0.08, 4); }
      for (const x of [2, 7, 12]) bar(g, [x, 20.2 + (x - 1.5) * 0.163, -LS / 2], [x, 20.2 + (x - 1.5) * 0.163, LS / 2], 0.1, 5);
    });
    put(toile, lat, y0 - 3, 0, 0, (g) => {
      for (let q = 0; q < 4; q++) cloth(g, [16, 22.9, -LS / 2 + q * 13 + 12.9], [0, 0, -12.8], [-16, -2.6, 0], 4, 6, S.awnings[(k + q) % 2], q * 0.21 + k, 0.22, 0xf4efe4);
      for (let q = 0; q < 9; q++) cloth(g, [-0.55, 4.9, -LS / 2 + 1 + q * 5.6], [0, 0, 5.1], [0, -2, 0], 4, 3, S.awnings[q % 2], q * 0.37, 0.25, S.a);
    });
    put(glow, lat, y0 - 3, 0, 0, (g) => { for (let q = 0; q < 8; q++) g.color(lit).at(xf(4 + (q % 2) * 6, 20.15 + (q % 2) * 0.98, (q - 3.5) * 6.4), (z) => z.box(0.3, 0.14, 2.2)); }); // rampes sous le toit
    for (let r = 0; r < rows; r++) for (let q = 0; q < 42; q++) {
      const z = (q - 20.5) * 1.22 + (rnd() - 0.5) * 0.5; if (Math.abs(((z + 6.5 + 65) % 13) - 6.5) < 0.9 || rnd() > 0.74) { rnd(); continue; }
      man(lat + 1.05 + r * 1.75 + rnd() * 0.3, y0 + 2.35 + r * 0.95, z, -Math.PI / 2, 0.35 + rnd() * 0.9);
    }
  });
  // plateforme en encorbellement au-dessus du vide (pistes suspendues)
  const deck = (put, x0, w, len) => {
    put(stone, x0 + w / 2, -2.8, 0, 0, (g) => g.color(th.elevated.deckColor || 0x5a5f6a).box(w, 2.2, len, 0.15));
    put(metal, x0, 0, 0, 0, (g) => { g.color(C.frame); for (let q = 0; q < 5; q++) { const z = (q - 2) * len * 0.22; bar(g, [-1, -15, z], [w * 0.8, -2.8, z], 0.5, 6); bar(g, [-1, -4, z], [-1, -16, z], 0.6, 6); bar(g, [w * 0.4, -2.8, z], [w * 0.4, -9, z], 0.25, 5); } });
    put(glow, x0 + w, -1.4, 0, 0, (g) => g.color(th.railColor).box(0.12, 0.25, len));
  };
  for (let k = 0; k < 3; k++) stand(-84 + k * 62, k);

  // ------------------------------------------------ paddock (à gauche) : tentes d'atelier, outillage, citernes, épaves
  for (let k = 0; k < 5; k++) at(-96 + k * 34, ({ put, ground, man, wall }) => {
    if (wall) return;
    if (el) { if (k % 2) return; deck(put, -(e + 38), 36.5, 40); }
    const lat = -(e + 20), y = ground(lat), W = 11, D = 13, H = 4.6;
    put(metal, lat, y, 0, 0, (g) => {
      g.color(C.frame); for (const x of [-W / 2, W / 2]) { for (const z of [-D / 2, 0, D / 2]) bar(g, [x, -1.5, z], [x, H, z], 0.11, 6); bar(g, [x, H, -D / 2], [x, H, D / 2], 0.09); } for (const z of [-D / 2, 0, D / 2]) { bar(g, [-W / 2, H, z], [0, H + 2.4, z], 0.08); bar(g, [0, H + 2.4, z], [W / 2, H, z], 0.08); }
      bar(g, [0, H + 2.4, -D / 2], [0, H + 2.4, D / 2], 0.09);
      // établi, servante, palan et réacteur suspendu
      g.color(0x6a5a48).at(xf(-3.8, 0.9, 0), (q) => q.box(1.4, 0.14, 7, 0.03)); for (const z of [-3, 3]) g.at(xf(-3.8, 0, z), (q) => q.box(1.2, 0.95, 0.12));
      g.color(S.awnings[k % 2]).at(xf(-3.2, 0, 4.9, 0, 0.3, 0), (q) => { q.box(1, 1.3, 0.7, 0.06); for (let r = 0; r < 3; r++) q.color(0x2a2a2e).at(xf(0.51, 0.25 + r * 0.35, 0), (z) => z.box(0.03, 0.05, 0.5)); });
      g.color(0x8a8a90).at(xf(1.4, 1.5, 0.5, Math.PI / 2, 0, 0.2), (q) => q.lathe([[0.5, -1.7], [0.68, -1.7], [0.74, -1.5], [0.74, 0.3], [0.6, 1.2], [0.64, 1.3], [0.46, 1.9], [0.38, 1.9]], 16, { crease: 0.85 })); bar(g.color(0x2a2624), [1.4, 2.2, 0.5], [0.3, H + 2.2, 0], 0.03, 3);
      for (let q = 0; q < 6; q++) g.at(xf(-3.9 + rnd() * 0.4, 1.04, -2.8 + q * 1.1, 0, rnd(), 0), (z) => z.color([0xa03020, 0x3a5a7a, 0x8a8a80][q % 3]).box(0.3 + rnd() * 0.3, 0.2 + rnd() * 0.25, 0.3, 0.02));
    });
    put(toile, lat, y, 0, 0, (g) => {
      const c1 = S.awnings[k % 2], c2 = S.a;
      cloth(g, [0, H + 2.45, -D / 2 - 0.4], [0, 0, D + 0.8], [W / 2 + 0.5, -2.6, 0], 6, 4, c1, k * 0.3, 0.16, c2); cloth(g, [0, H + 2.45, D / 2 + 0.4], [0, 0, -D - 0.8], [-W / 2 - 0.5, -2.6, 0], 6, 4, c1, k * 0.3 + 0.5, 0.16, c2);
      cloth(g, [-W / 2 - 0.05, H, D / 2], [0, 0, -D], [0, -3.7, 0], 6, 4, c2, k * 0.7, 0.35);
    });
    put(glow, lat, y, 0, 0, (g) => { for (const z of [-3.5, 3.5]) g.color(lit).at(xf(0.6, H + 1.5, z), (q) => q.box(0.25, 0.12, 1.6)); });
    for (let q = 0; q < 3; q++) man(lat - 2 + rnd() * 6, y, -5 + rnd() * 10, rnd() * TAU, 0.05);
    put(metal, lat, y, 17, 0, (g) => {
      const z0 = ground(lat, 17) - y;
      for (let q = 0; q < 5; q++) g.at(xf(-5 + rnd() * 8, z0 + (q === 4 ? 1.05 : -0.05), rnd() * 3 - 1.5, 0, rnd(), 0), (z) => crate(z, 1.3 + rnd() * 0.5, q % 2 ? 0x8a7452 : 0x6a7466, rnd));
      for (let q = 0; q < 6; q++) g.at(xf(3 + (q % 3) * 0.95 + rnd() * 0.1, z0 - 0.05, -1 + Math.floor(q / 3) * 1.0), (z) => barrel(z, [0xa8402a, 0x4a6a80, 0xc09a3a][q % 3], rnd));
    });
  });
  if (!el) {
    for (const [s, l, hex] of [[-118, 44, 0x9a4a34], [36, 40, 0x7a7060], [84, 26, 0x4a6a7a]]) at(s, ({ put, ground, wall }) => { if (!wall) put(metal, -(e + l), ground(-(e + l)) - 0.1, 0, s, (g) => wreckedPod(g, hex, rnd)); });
    at(66, ({ put, ground, wall }) => { if (wall) return; for (const [x, z, r, L] of [[30, 0, 2.1, 11], [30, 6, 2.1, 11], [40, 2, 3, 9]]) put(metal, -(e + x), ground(-(e + x), z), z, 1.57, (g) => tank(g, r, L, S.a)); });
  }
  // mâts de projecteurs, oriflammes et câbles tendus de part et d'autre de la ligne droite
  let prev = null;
  for (let k = 0; k < 8; k++) at(-120 + k * 34, ({ m, put, ground, wall }) => {
    if (wall) { prev = null; return; }
    const lat = -(e + 9.5), y = el ? -3 : ground(lat) - 0.6;
    if (k % 2 === 0) {
      put(metal, lat, y, 0, 0, (g) => { g.color(C.frame); mastTruss(g, 17, 1.0, 9, 0.08); g.color(C.cap).at(xf(0.4, 16.6, 0, 0, 0, -0.45), (q) => { q.box(0.3, 2.2, 4.4, 0.06); }); });
      put(glow, lat, y, 0, 0, (g) => { for (let r = 0; r < 2; r++) for (let q = 0; q < 4; q++) g.color(lit).at(xf(0.62 + r * 0.42, 16.95 + r * 0.95, (q - 1.5) * 1.05, 0, 0, -0.45), (z) => z.box(0.08, 0.7, 0.8)); });
      const top = new THREE.Vector3(lat, y + 16, 0).applyMatrix4(m);
      if (prev) { const p = []; for (let q = 0; q <= 8; q++) { const u = q / 8, a = prev.clone().lerp(top, u); p.push([a.x, a.y - 9 * u * (1 - u), a.z, 0.05]); } metal.color(0x2a2624).tube(p, 3); } // câble en chaînette
      prev = top;
    }
    for (const sd of [-1, 1]) {
      const x = sd * (e + 8), b = el ? -0.8 : -1.4, h = 9;
      if (sd < 0 && k % 2 === 0) continue;
      if (el && k % 2 === 0) continue;
      put(metal, x, b, 6, 0, (g) => { g.color(C.cap); bar(g, [0, 0, 0], [0, h, 0], 0.08, 6); bar(g, [0, h - 0.1, 0], [0, h - 0.1, 1.5], 0.04, 4); });
      put(toile, x, b, 6, 0, (g) => cloth(g, [0, h - 0.15, 0.05], [0, -5.4, 0], [0, -0.25, 1.75], 5, 5, th.flagColors[(k + (sd > 0 ? 1 : 0)) % th.flagColors.length], k * 0.29 + sd, 0.9, 0xf4efe4));
    }
  });

  // ------------------------------------------------ dômes habités (torchis blanchi, coupoles, réserves d'eau)
  if (th.domes && !el) for (let k = 0; k < 11; k++) at(-262 + k * 52 + rnd() * 20, ({ put, ground, man, wall }) => {
    const r = 5.5 + rnd() * 6.5, lat = -(e + 58 + rnd() * 60), z = rnd() * 16 - 8, y = ground(lat, z) - 0.5, ry = Math.PI / 2 + (rnd() - 0.5), n = 2 + Math.floor(rnd() * 5);
    if (wall) return;
    put(stone, lat, y, z, ry, (g) => {
      g.color(S.a).lathe([[r * 1.09, -2], [r * 1.05, 0.5], [r, r * 0.52], [r * 1.05, r * 0.55], [r * 1.05, r * 0.62], [r * 0.97, r * 0.64], [r * 0.93, r * 0.86], [r * 0.79, r * 1.12], [r * 0.55, r * 1.32], [r * 0.25, r * 1.42], [r * 0.13, r * 1.44], [r * 0.12, r * 1.6], [0, r * 1.62]], 22, { crease: 0.72 });
      g.color(S.a, 0.95).at(xf(0, -1, r * 0.95), (q) => { q.box(r * 0.55, r * 0.55 + 1, r * 0.4, 0.3); q.color(0x2a1c12).at(xf(0, 1, r * 0.17), (u) => u.box(1.5, 2.3, 0.3, 0.1)); });
      g.color(S.b).at(xf(r * 0.9, -1.5, -r * 0.3, 0, 0.4, 0), (q) => { q.box(r * 0.8, r * 0.5 + 1.5, r * 0.8, 0.3); q.at(xf(0, r * 0.5 + 1.5, 0), (u) => u.box(r * 0.86, 0.35, r * 0.86, 0.12)); });
      for (let q = 0; q < 5; q++) { const a = 2.2 + q * 0.75; g.color(S.a, 0.92).at(xf(Math.cos(a) * r * 1.03, -1.5, Math.sin(a) * r * 1.03, 0, -a, 0), (u) => u.box(0.9, r * 0.45 + 1.5, 0.8, 0.2)); }
      for (let q = 0; q < 3; q++) g.color(0xa8683e, 0.8 + rnd() * 0.3).at(xf(-r * 0.5 - q * 0.75, 0.1, r * 1.12 + (q % 2) * 0.5), (u) => u.lathe([[0, 0], [0.3, 0.02], [0.45, 0.45], [0.25, 0.9], [0.32, 1.0], [0.24, 1.0]], 9));
    });
    put(glow, lat, y, z, ry, (g) => { for (let q = 0; q < n; q++) { const a = -0.6 - q * 0.8; g.color(0xffb060).at(xf(Math.cos(a) * r * 1.02, r * 0.28, Math.sin(a) * r * 1.02, 0, -a, 0), (u) => u.box(0.12, 0.8, 0.55)); } });
    put(metal, lat, y, z, ry, (g) => { g.color(0x7a726a); bar(g, [-r * 0.4, r, -r * 0.5], [-r * 0.4, r + 5, -r * 0.5], 0.07, 5); g.at(xf(-r * 0.4, r + 4.2, -r * 0.5, 1.1, 0.6, 0), (q) => q.lathe([[0, 0], [0.6, 0.12], [0.95, 0.4]], 10)); });
    if (k % 2) man(lat + r * 1.5, y + 0.5, z, rnd() * 6, 0.05);
  });

  // ------------------------------------------------ maillages
  const add = (g, mat, name, ao) => {
    if (!g.count) return;
    const geo = g.build({ uv: name === 'cloth' });
    if (ao) bakeVertexAO(geo, { strength: 0.6, res: 150, curv: true });
    const m = new THREE.Mesh(geo, mat); m.name = 'start:' + name; m.matrixAutoUpdate = false; env.group.add(m); env.startMeshes.push(m);
  };
  add(metal, geoMat({ vertexColors: true, layer: 'metalPainted', mapping: 'triplanar', uvScale: 2.5, roughness: 0.6, metalness: 0.3, wear: 0.6, dirt: 0.5 }), 'metal', false);
  add(stone, geoMat({ vertexColors: true, layer: el ? 'concrete' : B.houseLayer || 'clay', mapping: 'triplanar', uvScale: 4, roughness: 0.92, wear: 0.4, dirt: 0.6 }), 'stone', true);
  add(toile, clothMaterial({ vertexColors: true, roughness: 0.85 }), 'cloth', false);
  { const m = new THREE.MeshBasicMaterial({ vertexColors: true }); m.color.setScalar(3); add(glow, m, 'glow', false); }
  env.crowd = buildCrowd(env, crowd, [S.awnings[0], S.awnings[1], 0xe8dcc8, 0x5a4a3a, 0x8a3a2a, 0x3a4a5a, 0xc8a050]);
  env.group.add(env.crowd);
}

// Au loin, la zone de départ se fond dans la brume : on cesse de la soumettre (foule d'abord).
export function updateStartArea(env, camPos) {
  const t = env.track, d = Math.hypot(camPos.x - t.px[0], camPos.z - t.pz[0]);
  const near = d < Math.min(1500, env.theme.fogFar * 0.8);
  for (const m of env.startMeshes) m.visible = near;
  env.crowd.visible = d < 520;
}

// Spectateurs : silhouettes de 34 triangles, sautillement et bras levés dans le vertex shader.
function buildCrowd(env, list, colors) {
  const g = new Geo();
  g.color(0x8a8078).lathe([[0.2, 0], [0.19, 0.72]], 4).color(0xffffff).at(xf(0, 0, 0, 0, 0, 0, [1.25, 1, 0.8]), (q) => q.lathe([[0.2, 0.68], [0.25, 1.3], [0.07, 1.46]], 4, { crease: 0.2 }));
  const body = g.count;
  g.at(xf(0, 1.42, 0), (q) => q.lathe([[0.07, 0], [0.15, 0.15], [0, 0.33]], 5, { crease: -1 }));
  const head = g.count;
  for (const s of [-1, 1]) { const a = g.v(s * 0.2, 1.32, 0.06, 0, 0, 1), b = g.v(s * 0.2, 1.18, -0.06, 0, 0, 1), c = g.v(s * 0.46, 1.62, 0.1, 0, 0, 1); g.tri(a, b, c).tri(a, c, b); }
  const geo = g.build({ uv: false }), part = new Float32Array(geo.attributes.position.count);
  for (let i = 0; i < part.length; i++) part[i] = i < body ? 0 : i < head ? 1 : 2;
  geo.setAttribute('aPart', new THREE.BufferAttribute(part, 1));
  const keep = Math.min(list.length, Math.round(760 * env.density * Math.min(1, env.density * 1.15)));
  // tirage réparti : la foule s'éclaircit uniformément quand la densité baisse
  const pick = []; for (let k = 0; k < keep; k++) pick.push(list[Math.floor((k * list.length) / keep)]);
  const mat = chain(geoMat({ roughness: 0.9, instanceGI: true }), 'geoCrowd', (sh) => {
    sh.uniforms.uTime = G.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aPart; attribute vec2 aFan; uniform float uTime;')
      .replace('#include <color_vertex>', '#include <color_vertex>\nif (aPart > 0.5) vColor.rgb = mix(vec3(0.56, 0.34, 0.22), vec3(0.16, 0.08, 0.05), fract(aFan.x * 7.0));')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        { float w = uTime * (5.0 + 3.0 * fract(aFan.x * 3.7)) + aFan.x * 40.0, j = max(0.0, sin(w)) * aFan.y;
          float up = smoothstep(0.2, 0.9, sin(uTime * 0.8 + aFan.x * 19.0) * 0.5 + 0.5) * aFan.y;
          transformed.y += 0.16 * j; transformed.x += 0.05 * sin(w * 0.5) * transformed.y;
          if (aPart > 1.5) transformed.y += transformed.y > 1.45 ? up * 0.38 : 0.0; }`);
  });
  const m = new THREE.InstancedMesh(geo, mat, Math.max(1, keep)), M = new THREE.Matrix4(), c = new THREE.Color(), rnd = mulberry32(77);
  const fan = new Float32Array(2 * Math.max(1, keep)), gi = new Float32Array(4 * Math.max(1, keep)), o = { r: 0, g: 0, b: 0, sun: 1 };
  pick.forEach(([x, y, z, ry, exc], k) => {
    const s = 0.92 + rnd() * 0.2;
    m.setMatrixAt(k, M.copy(xf(x, y, z, 0, ry + (rnd() - 0.5) * 0.6, 0, s)));
    m.setColorAt(k, c.set(colors[Math.floor(rnd() * colors.length)]).multiplyScalar(0.7 + rnd() * 0.5));
    fan[2 * k] = rnd(); fan[2 * k + 1] = exc;
    bake.sample(x, y + 1, z, o); gi[4 * k] = o.r; gi[4 * k + 1] = o.g; gi[4 * k + 2] = o.b; gi[4 * k + 3] = o.sun;
  });
  geo.setAttribute('aFan', new THREE.InstancedBufferAttribute(fan, 2)); geo.setAttribute('aGI', new THREE.InstancedBufferAttribute(gi, 4));
  m.count = keep; m.name = 'crowd'; m.matrixAutoUpdate = false;
  if (keep) m.computeBoundingSphere();
  return m;
}
