// Répartition des décors : placement déterministe (sans géométrie ni DOM : réutilisable hors ligne), puis construction
// des modèles et de leur champ d'instances. Une graine par type et un tirage indépendant par candidat : réduire la
// densité garde exactement un préfixe des mêmes positions, donc le même éclairage précalculé.
import * as THREE from 'three';
import { PROP_TYPES } from '../props.js';
import { clamp, lerp, mulberry32 } from '../util.js';
import { bake } from '../gfx/bake.js';
import { T } from '../gfx/tier.js';
import { InstanceField } from '../gfx/geo/lod.js';
import { buildVisibility } from '../gfx/geo/visibility.js';
import { foliageAtlas } from '../gfx/geo/foliage.js';
import { vnoise2 } from '../gfx/geo/noise.js';
import { biomeOf } from '../gfx/geo/biomes.js';
import { GroundCover } from '../gfx/geo/grass.js';

const strHash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

// Grille d'occupation : deux décors ne se traversent pas.
class Spacing {
  constructor(c = 24) { this.c = c; this.map = new Map(); }
  key(x, z) { return x * 100003 + z; }
  free(x, z, r) {
    const c = this.c, n = Math.ceil((r + 12) / c), cx = Math.floor(x / c), cz = Math.floor(z / c);
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      const a = this.map.get(this.key(cx + i, cz + j));
      if (a) for (let k = 0; k < a.length; k += 3) if ((a[k] - x) ** 2 + (a[k + 1] - z) ** 2 < (a[k + 2] + r) ** 2) return false;
    }
    return true;
  }
  add(x, z, r) { const k = this.key(Math.floor(x / this.c), Math.floor(z / this.c)); let a = this.map.get(k); if (!a) this.map.set(k, a = []); a.push(x, z, r); }
}

// Renvoie [{ P, def, type, n, x, y, z, yaw, rx, rz, sx, sy, sz, u }] à densité pleine (u : tirage de teinte par instance).
export function placeProps(env) {
  const th = env.theme, t = env.track, N = t.N;
  const floorY = env.elevated ? env.elevated.floorY : null;
  const space = new Spacing();
  const out = [];
  const specs = [...(th.props || []), ...biomeOf(t.def.id).extra];
  const nn = { d: 0, i: -1 }, seen = {};
  for (const P of specs) {
    const def = PROP_TYPES[P.type];
    if (!def || !P.count) continue;
    const S = { P, def, type: P.type, n: 0, x: [], y: [], z: [], yaw: [], rx: [], rz: [], sx: [], sy: [], sz: [], u: [] };
    // n-ième entrée de ce type : la graine ne dépend pas des autres types
    const group = P.type + ':' + (P.place || P.near || 'near'), nth = seen[group] = (seen[group] || 0) + 1;
    const seed = strHash(group + ':' + nth);
    const place = P.place || 'near', band = P.band || [12, 90], isRock = P.type === 'rock' && !P.scale;
    const hosts = P.near ? out.filter((o) => o.def.kind === P.near && !o.P.small && o.P.place !== 'far') : null;
    const hostN = hosts ? hosts.reduce((s, h) => s + h.n, 0) : 0;
    if (hosts && !hostN) continue;
    const grove = def.kind === 'tree' || def.kind === 'plant', gs = (seed % 97) * 3.1;
    for (let k = 0, guard = P.count * 30; S.n < P.count && k < guard; k++) {
      const rnd = mulberry32((seed + Math.imul(k, 0x9e3779b1)) >>> 0);
      let x, z, y = null, s, sx, sy, sz, hostR = 0;
      const r0 = rnd(), r1 = rnd(), r2 = rnd(), r3 = rnd(), r4 = rnd();
      const i = Math.floor(r0 * N), H = t.wallH[i], e = t.width[i] / 2, side = r1 < 0.5 ? -1 : 1;
      if (hosts) {
        // couronne autour d'un hôte : éboulis au pied des rochers, fougères sous les arbres
        let q = Math.floor(r0 * hostN), h = hosts[0];
        for (const o of hosts) { if (q < o.n) { h = o; break; } q -= o.n; }
        hostR = Math.max(1, h.def.radius * h.sx[q]);
        s = lerp(P.scale[0], P.scale[1], r2 * r2);
        const a = r3 * 6.2832, d = hostR * (0.95 + r4 * (h.def.kind === 'rock' ? 1.1 : 0.4)) + r4 * (h.def.kind === 'rock' ? 2 : 9);
        x = h.x[q] + Math.cos(a) * d; z = h.z[q] + Math.sin(a) * d;
        if (h.P.place === 'plateau') { y = h.y[q]; if (r4 > 0.5) continue; }
      } else if (isRock) {
        // éboulis près de la piste, gros blocs plus loin, cailloux sur les plateaux
        if (H > 2) {
          if (r2 < 0.5) continue;
          s = 1 + r3 * 3; const lat = side * (e + 30 + r4 * 50);
          x = t.px[i] + t.rx[i] * lat; z = t.pz[i] + t.rz[i] * lat; y = t.py[i] + H + 0.3;
        } else {
          const far = r2 < 0.3, lat = side * (e + (far ? 60 + r3 * 220 : 11 + r3 * 60));
          s = far ? 3 + r4 * r4 * 10 : 0.6 + r4 * r4 * 3.4;
          x = t.px[i] + t.rx[i] * lat; z = t.pz[i] + t.rz[i] * lat;
          if (rnd() > 0.35 + 0.65 * clamp(vnoise2(x * 0.012 + gs, z * 0.012) * 2 + 0.6, 0, 1)) continue; // champs de blocs
        }
      } else {
        s = P.scale ? lerp(P.scale[0], P.scale[1], r2) : def.radius > 1 ? 50 + r2 * 150 : 10;
        const clearR = s * def.radius;
        if (place === 'far') {
          const a = r3 * 6.2832, fr = P.far || [600, 2900], r = lerp(fr[0], fr[1], r4);
          x = env.center.x + Math.cos(a) * r * 1.15; z = env.center.z + Math.sin(a) * r;
          if (env.grid.nearest(x, z, clearR + 180, nn).i >= 0) continue;
        } else if (place === 'plateau') {
          if (H < 20) continue;
          const lat = side * (e + 24 + r3 * 40);
          x = t.px[i] + t.rx[i] * lat; z = t.pz[i] + t.rz[i] * lat; y = t.py[i] + H + 0.3;
        } else {
          if (H > 2) continue;
          const lat = side * (e + lerp(band[0], band[1], r3) + clearR * 0.5);
          x = t.px[i] + t.rx[i] * lat; z = t.pz[i] + t.rz[i] * lat;
        }
        // bosquets et clairières
        if (grove && place !== 'plateau' && rnd() > 0.22 + 1.5 * clamp(vnoise2(x * 0.0085 + gs, z * 0.0085 - gs) + 0.45, 0, 1)) continue;
      }
      const clearR = s * def.radius;
      if (place !== 'far') {
        env.grid.nearest(x, z, clearR + 150, nn);
        if (nn.i >= 0) {
          const ne = t.width[nn.i] / 2, wall = t.wallH[nn.i] > 2;
          const need = y !== null ? ne + 18 + clearR * 0.5 : wall ? ne + 100 + clearR : ne + clearR * 1.1 + 3;
          if (nn.d < need || env.blockedBySection(nn)) continue;
          // zone de départ : tribunes, dômes et stands d'atelier ont la priorité
          if (nn.d < ne + 85 && s > 3 && def.kind !== 'cloud' && Math.min(nn.i, N - nn.i) * t.step < 215 && !env.elevated) continue;
        }
      }
      const footR = grove ? clearR * 1.6 : clearR * 0.9;
      if (!P.small && def.kind !== 'cloud' && !space.free(x, z, footR)) continue;
      if (P.yRange) y = lerp(P.yRange[0], P.yRange[1], rnd());
      else if (y === null) {
        y = env.elevated && !env.ground ? floorY : env.heightAt(x, z);
        const land = !env.elevated || env.ground;
        if (land && th.water && !P.inWater && y < env.waterLevel + 0.4) continue;
        if (land && place !== 'far') {
          // pente : les arbres évitent les versants raides, tout s'enfonce assez pour ne pas flotter
          const h = Math.max(1, clearR), gx = (env.heightAt(x + h, z) - y) / h, gz = (env.heightAt(x, z + h) - y) / h, sl = Math.hypot(gx, gz);
          if (def.kind === 'tree' && sl > 0.7) continue;
          if (def.kind === 'built' && sl > 0.45) continue;
          y -= Math.min(1.2, sl) * clearR * 0.7;
        }
      }
      sx = sy = sz = s;
      if (P.type === 'rock') { sx = s * (0.8 + rnd() * 0.5); sy = s * (0.6 + rnd() * 0.7); sz = s * (0.8 + rnd() * 0.5); y += sy * 0.18; }
      else {
        if (def.building) { sy = lerp(P.height[0], P.height[1], rnd()); sz = s * (0.7 + rnd() * 0.6); }
        else if (P.type === 'stiltPod') sy = lerp(P.height[0], P.height[1], rnd());
        else if (P.height) sy = s * lerp(P.height[0], P.height[1], rnd());
        else if (grove) { sy = s * (0.88 + rnd() * 0.24); }
        y -= sy * (P.sink ?? 0.015);
      }
      const tilt = def.tilt || 0;
      S.x.push(x); S.y.push(y); S.z.push(z); S.sx.push(sx); S.sy.push(sy); S.sz.push(sz);
      S.rx.push((rnd() - 0.5) * tilt); S.rz.push((rnd() - 0.5) * tilt); S.yaw.push(rnd() * Math.PI * 2); S.u.push(rnd());
      S.n++;
      if (!P.small && def.kind !== 'cloud') space.add(x, z, footR);
    }
    if (S.n) out.push(S);
  }
  return out;
}

const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _m = new THREE.Matrix4(), _c = new THREE.Color();
const _gi = { r: 0, g: 0, b: 0, sun: 1 };

const AXES = ['x', 'y', 'z', 'yaw', 'rx', 'rz', 'sx', 'sy', 'sz', 'u'];

function makeContext(env) {
  const cache = new Map();
  return {
    theme: env.theme, biome: env.biome, P: {},
    mat: (key, make) => { let m = cache.get(key); if (!m) cache.set(key, m = make()); return m; },
    get atlas() { return foliageAtlas(); },
  };
}

// Transforme les `count` premiers placements en tableaux d'instances, répartis entre les variantes du modèle.
function addPlaced(env, ctx, field, S, count) {
  ctx.P = S.P;
  const model = S.def.make(ctx), nv = T.lodBias > 0.5 ? model.variants.length : 1; // basse : une seule variante, moitié moins d'appels
  const def = { ...S.def, ...model };
  const tint = model.tint ? model.tint.map((c) => new THREE.Color(c)) : null;
  for (let v = 0; v < nv; v++) {
    const n = Math.floor((count - v + nv - 1) / nv);
    if (n <= 0) continue;
    const d = { n, m: new Float32Array(16 * n), col: tint ? new Float32Array(3 * n) : null, gi: new Float32Array(4 * n), yaw: new Float32Array(n) };
    let size = 0;
    for (let j = 0; j < n; j++) {
      const i = j * nv + v;
      _q.setFromEuler(_e.set(S.rx[i], S.yaw[i], S.rz[i]));
      _m.compose(_p.set(S.x[i], S.y[i], S.z[i]), _q, _s.set(S.sx[i], S.sy[i], S.sz[i])).toArray(d.m, 16 * j);
      d.yaw[j] = S.yaw[i];
      size += def.building ? S.sx[i] : S.sy[i];
      if (tint) {
        const f = S.u[i] * tint.length, k = Math.floor(f), b = 0.86 + 0.28 * ((f * 7.13) % 1); // légère variation dans la même teinte
        _c.copy(tint[k]).lerp(tint[(k + 1) % tint.length], (f - k) * 0.5).multiplyScalar(b).toArray(d.col, 3 * j);
      }
      bake.sample(S.x[i], S.y[i] + S.sy[i] * 0.35, S.z[i], _gi);
      d.gi[4 * j] = _gi.r; d.gi[4 * j + 1] = _gi.g; d.gi[4 * j + 2] = _gi.b; d.gi[4 * j + 3] = _gi.sun;
    }
    field.addSet(def, model.variants[v], d, size / n);
  }
}

// Construction d'un bloc (tools/bake) ou étape par étape (Environment.steps).
export function buildProps(env) { const it = propsSteps(env); while (!it.next().done); }
export function* propsSteps(env) {
  const ctx = makeContext(env);
  env.props = new InstanceField(env.group, env.theme.fogFar);
  // les entrées d'un même type partagent modèles, listes d'instances et lignes d'imposteur
  const groups = new Map();
  for (const S of placeProps(env)) {
    const n = Math.max(1, Math.round(S.n * env.density)), key = S.type + (S.P.small ? ':petit:' : ':') + (S.P.colors || '');
    let g = groups.get(key);
    if (!g) groups.set(key, g = { P: S.P, def: S.def, n: 0 });
    for (const k of AXES) g[k] = (g[k] || []).concat(S[k].slice(0, n));
    g.n += n;
  }
  for (const g of groups.values()) { addPlaced(env, ctx, env.props, g, g.n); yield; }
  env.props.finalize();
  env.visibility = buildVisibility(env, env.props.list);
  env.cover = T.grass > 0 && !env.elevated && (env.biome.ground || env.biome.pebbles) ? new GroundCover(env, ctx) : null;
}

// Vitrine d'outils (tools/geo/view.mjs --prop type) : le type seul, aligné devant le départ.
export function showcase(env, type) {
  const ctx = makeContext(env), t = env.track, f = new InstanceField(env.group, 5000);
  const P = biomeOf(t.def.id).extra.concat(env.track.def.showProps || []).find((q) => q.type === type) || { type };
  const def = PROP_TYPES[type], S = { P, def, type, n: 6, x: [], y: [], z: [], yaw: [], rx: [], rz: [], sx: [], sy: [], sz: [], u: [] };
  const s = 14 / Math.max(1, def.radius * 2), i0 = Math.round(60 / t.step);
  for (let k = 0; k < 6; k++) {
    const i = i0 + (k >= 3 ? 14 : 0), lat = ((k % 3) - 1) * 17;
    S.x.push(t.px[i] + t.rx[i] * lat); S.y.push(t.py[i] + (type === 'rock' ? s * 0.2 : 0)); S.z.push(t.pz[i] + t.rz[i] * lat); S.yaw.push(k * 1.3); S.rx.push(0); S.rz.push(0);
    const h = type === 'spire' ? 2 : def.building ? 2.4 : 1;
    S.sx.push(s); S.sy.push(s * h); S.sz.push(s); S.u.push(k / 6);
  }
  addPlaced(env, ctx, f, S, 6); f.finalize();
  env.props = f; env.visibility = null;
}

// Appelé à chaque image : élimination, niveaux de détail, couverture au sol autour de la caméra.
export function updateProps(env, camera, camPos, dt) {
  if (!env.props) return;
  const vis = env.visibility;
  if (vis) vis.step(camPos.x, camPos.z, 1.5);
  const off = vis ? vis.at(camPos.x, camPos.z) : -1;
  env.props.update(camera, camPos, T.xr, off >= 0 ? vis.bits : null, off);
  if (vis && off >= 0) vis.applyTiles(off); else if (vis) vis.showTiles();
  if (env.cover) env.cover.update(camera, camPos);
}
