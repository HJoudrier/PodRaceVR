// Décor scanné du désert : falaises adossées aux parois et au relief, rochers, éboulis, plantes. Placement déterministe, niveaux de
// détail et élimination par cellule. Remplace js/world/scatter.js.
import * as THREE from 'three';
import { attribute, texture, uv, float, vec3, vec4, mix, smoothstep, positionWorld, normalWorldGeometry, normalMap, varying, clamp, positionLocal, sin, cos, max } from 'three/tsl';
import { mulberry32, lerp, clamp as cl } from '../util.js';
import { bake } from '../gfx/bake.js';
import { vnoise2 } from '../gfx/geo/noise.js';
import { Standard } from './light.js';
import { loadModel } from './assets.js';
import { noise, scan, lum, LAYER } from './scan.js';
import { uTime, uWind } from './material.js';

// Resserre les deux premiers niveaux de détail : chaque triangle est dessiné jusqu'à cinq fois (image et quatre cascades d'ombre)
const NEAR = [0.3, 0.45];
// foot, core : une falaise scannée est une coquille ouverte à l'arrière ; trois coquilles de rayon foot, reculées de core, forment une butte fermée
// n : nombre ; scale ; band : distance au bord de la piste (m) ; sink : part enfoncée ; slope : pente maximale ; wall : posé contre la paroi
const KINDS = [
  { model: 'rocher1', n: 620, scale: [0.5, 2.6], band: [9, 150], sink: 0.22, lod: [38, 130, 620] },
  { model: 'rocher2', n: 620, scale: [0.4, 2.4], band: [9, 150], sink: 0.22, lod: [38, 130, 620] },
  { model: 'rocher3', n: 560, scale: [0.5, 3.4], band: [12, 260], sink: 0.25, lod: [42, 140, 800] },
  { model: 'rocher4', n: 620, scale: [0.4, 2.2], band: [8, 120], sink: 0.2, lod: [36, 120, 560] },
  { model: 'cailloux', n: 16000, scale: [0.7, 2.4], band: [1.2, 46], sink: 0.05, lod: [14, 44, 130], small: true },
  { model: 'falaise1', n: 26, scale: [2.2, 6], band: [55, 420], sink: 0.12, foot: 5.2, core: 2.2, lod: [160, 480, 3200], big: true },
  { model: 'falaise2', n: 28, scale: [1.4, 4.2], band: [60, 480], sink: 0.12, foot: 11.5, core: 4.4, lod: [180, 520, 3400], big: true },
  { model: 'falaise1', n: 9, scale: [18, 42], far: [1300, 3200], sink: 0.1, foot: 5.2, core: 2.2,
    lod: [600, 1500, 9000], big: true },
  { model: 'falaise2', n: 9, scale: [12, 30], far: [1300, 3400], sink: 0.1, foot: 11.5, core: 4.4, lod: [600, 1500, 9000], big: true },
  { model: 'arbre', n: 130, scale: [0.9, 1.7], band: [14, 170], sink: 0.02, slope: 0.35, lod: [45, 150, 900], tree: true },
  { model: 'tronc', n: 60, scale: [0.9, 1.6], band: [10, 110], sink: 0.05, slope: 0.3, lod: [35, 110, 420] },
  { model: 'buisson', n: 3800, scale: [0.9, 2.3], band: [3, 95], sink: 0.03, slope: 0.5, lod: [22, 70, 260], tree: true, small: true },
  { model: 'succulente', n: 2200, scale: [1.2, 3.2], band: [2, 55], sink: 0.04, slope: 0.5, lod: [14, 45, 120], small: true },
  { model: 'branches', n: 1000, scale: [0.8, 1.8], band: [3, 70], sink: 0.0, slope: 0.4, lod: [20, 60, 200], small: true },
];

// Placement pur : renvoie [{ kind, x, y, z, s, yaw, tilt: [x, z], u }]
export function place(env, k, density = 1) {
  const K = KINDS[k], t = env.track, N = t.N, rnd = mulberry32(9173 + k * 7919), out = [], nn = { d: 0, i: -1 }, want = Math.round(K.n * density); let n = 0;
  for (let g = 0; n < want && g < K.n * 40; g++) {
    const r = [rnd(), rnd(), rnd(), rnd(), rnd(), rnd(), rnd(), rnd()], s = lerp(K.scale[0], K.scale[1], r[0] * r[0]);
    let x, z;
    if (K.far) { const a = r[1] * Math.PI * 2, d = lerp(K.far[0], K.far[1], r[2]); x = env.center.x + Math.cos(a) * d * 1.15; z = env.center.z + Math.sin(a) * d; }
    else {
      const i = Math.floor(r[1] * N), side = r[2] < 0.5 ? -1 : 1, lat = side * (t.width[i] / 2 + K.band[0] + (K.band[1] - K.band[0]) * r[3] ** 1.6 + (K.big ? s * K.foot : s * 0.8));
      if (t.wallH[i] > 2 && !K.big) continue;
      x = t.px[i] + t.rx[i] * lat; z = t.pz[i] + t.rz[i] * lat;
      if (vnoise2(x * 0.013 + k * 3.7, z * 0.013) + 0.35 < r[4] * (K.big ? 0.4 : 0.9)) continue;   // groupes et clairières
    }
    const R = K.big ? s * K.foot : s * (K.small ? 0.8 : 1.6);
    env.grid.nearest(x, z, R + 160, nn);
    if (nn.i >= 0) {
      const e = t.width[nn.i] / 2, wall = t.wallH[nn.i] > 2;
      if (nn.d < e + 1 + R || (wall && nn.d < e + (K.big ? 105 : 90) + R) || env.blockedBySection(nn)) continue;
      if (!K.small && Math.min(nn.i, N - nn.i) * t.step < 215 && nn.d < e + 95) continue;          // zone de départ
    }
    const y = env.heightAt(x, z), h = Math.max(1, R * 0.5), gx = (env.heightAt(x + h, z) - y) / h, gz = (env.heightAt(x, z + h) - y) / h;
    if (K.slope && Math.hypot(gx, gz) > K.slope) continue;
    n++;
    if (K.big) {
      for (let q = 0; q < 3; q++) {
        const a = r[5] * Math.PI * 2 + (q * Math.PI * 2) / 3 + (rnd() - 0.5) * 0.3, z1 = s * (0.88 + rnd() * 0.24), bx = x + Math.sin(a) * K.core * s, bz = z + Math.cos(a) * K.core * s;
        out.push({ x: bx, y: Math.min(y, env.heightAt(bx, bz)) - K.sink * z1 * 4, z: bz, s: z1, yaw: a, tilt: [0, 0], u: r[4] });
      }
      continue;
    }
    out.push({ x, y: y - K.sink * s, z, s, yaw: r[5] * Math.PI * 2, tilt: K.tree ? [gz * 0.15, -gx * 0.15] : [Math.atan(gz) + (r[6] - 0.5) * 0.4, -Math.atan(gx) + (r[7] - 0.5) * 0.4], u: r[4] });
  }
  return out;
}
// Dalles scannées plaquées contre les parois des canyons : elles cassent la grille régulière des falaises du tracé.
export function placeWalls(env, density = 1) {
  const t = env.track, rnd = mulberry32(40417), out = [[], []], step = Math.max(2, Math.round(13 / t.step / density));
  for (let i = 0; i < t.N; i += step) {
    if (t.wallH[i] < 16 || t.tunnel[i] || t.gap[i]) continue;
    for (const side of [-1, 1]) {
      const n = rnd() < 0.35 ? 2 : 1;
      for (let q = 0; q < n; q++) {
        const k = rnd() < 0.55 ? 1 : 0, s = 1.5 + rnd() * 1.6, H = t.wallH[i], up = q ? H * (0.45 + rnd() * 0.35) : -s * 1.4 + rnd() * H * 0.25;
        // en retrait de la zone de collision : le relief dépasse de la paroi, jamais dans le couloir de course
        const lat = side * (t.width[i] / 2 + 5.5 + up * 0.13 + s * 2.6), x = t.px[i] + t.rx[i] * lat, z = t.pz[i] + t.rz[i] * lat;
        out[k].push({ x, y: t.py[i] + up, z, s, yaw: Math.atan2(-side * t.rx[i], -side * t.rz[i]) + (rnd() - 0.5) * 0.5, tilt: [(rnd() - 0.5) * 0.2, (rnd() - 0.5) * 0.24], u: rnd(), wall: 1 });
      }
    }
  }
  return out;
}

function material(part, K) {
  const m = new Standard({ side: part.mat.alpha || K.tree || K.big ? THREE.DoubleSide : THREE.FrontSide }).useGI('instance'), t = part.mat.maps, rock = /falaise|rocher|cailloux/.test(K.model);
  const c = texture(t.c), s = t.s && texture(t.s), v = varying(attribute('aVar', 'vec2')), P = positionWorld;
  let col = c.rgb, rough = s ? s.g : float(0.85);
  if (rock) {
    // teinte de la région, sable déposé sur les replats, grain de près
    const g = scan({ id: float(LAYER.roche), relief: false, zoom: 0.45 }), near = smoothstep(70, 12, g.dist), N = normalWorldGeometry;
    const l = lum(col), warm = vec3(1.42, 0.86, 0.52);
    col = mix(col, vec3(l).mul(warm), 0.62).mul(mix(0.8, 1.3, v.x)).mul(mix(float(1), lum(g.color).mul(6.2).clamp(0.5, 1.6), near.mul(K.big ? 0.75 : 0.4)));
    const dust = smoothstep(0.45, 0.85, N.y.add(noise(P.xz.mul(0.09)).r.sub(0.5).mul(0.5)));
    col = mix(col, vec3(0.40, 0.225, 0.115), dust.mul(0.72));
    rough = mix(rough, float(0.95), dust);
  } else col = mix(col, vec3(lum(col)).mul(vec3(1.25, 1, 0.6)), K.model === 'buisson' ? 0.35 : 0.12).mul(mix(0.78, 1.2, v.x));
  m.colorNode = col; m.roughnessNode = clamp(rough, 0.05, 1);
  if (s) m.aoNode = s.r;
  if (t.n) m.normalNode = normalMap(texture(t.n));
  if (part.mat.alpha) { m.alphaTest = 0.45; m.opacityNode = c.a; m.colorNode = vec4(col, 1); }
  if (K.tree) {
    const h = max(positionLocal.y, 0), ph = v.y.mul(40), k = uWind.z;
    m.positionNode = positionLocal.add(vec3(uWind.x, 0, uWind.y).mul(sin(uTime.mul(1.3).add(ph)).mul(0.5).add(0.6).mul(h.mul(h)).mul(k).mul(0.006))).add(vec3(cos(uTime.mul(5.1).add(positionLocal.x.mul(9)).add(ph)), 0, sin(uTime.mul(4.3).add(positionLocal.z.mul(9)).add(ph))).mul(h.mul(k).mul(0.006)));
  }
  return m;
}

const UP = new THREE.Vector3(0, 1, 0), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _t = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _f = new THREE.Frustum(), _sp = new THREE.Sphere(), _gi = {};

// Un jeu d'instances : trois maillages (un par niveau), listes refaites quand la caméra se déplace.
class Field {
  constructor(group, part, K, list) {
    const n = this.n = list.length, b = part.box, R = this.R = b.getBoundingSphere(_sp).radius, c = _sp.center.clone();
    this.K = K; this.mat = new Float32Array(16 * n); this.gi = new Float32Array(4 * n); this.va = new Float32Array(2 * n); this.pos = new Float32Array(4 * n);
    list.forEach((o, i) => {
      _q.setFromEuler(_e.set(o.tilt[0], 0, o.tilt[1])).multiply(_t.setFromAxisAngle(UP, o.yaw));
      _m.compose(_p.set(o.x, o.y, o.z), _q, _s.setScalar(o.s)).toArray(this.mat, 16 * i);
      _p.copy(c).applyMatrix4(_m); this.pos.set([_p.x, _p.y, _p.z, R * o.s], 4 * i);
      bake.sample(o.x, o.y + R * o.s * 0.5, o.z, _gi); this.gi.set([_gi.r, _gi.g, _gi.b, _gi.sun], 4 * i); this.va.set([o.u, (o.u * 7.31) % 1], 2 * i);
    });
    const mat = material(part, K);
    this.lods = part.geometries.map((g, l) => {
      const geo = g.clone(), at = (sz) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(sz * n), sz); a.setUsage(THREE.DynamicDrawUsage); return a; };
      const gi = at(4), va = at(2); geo.setAttribute('aGI', gi); geo.setAttribute('aVar', va);
      const m = new THREE.InstancedMesh(geo, mat, n); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.count = 0; m.frustumCulled = false; m.castShadow = l < 2 || !!K.big; m.receiveShadow = true; m.name = `${K.model}:${l}`;
      m.matrixAutoUpdate = false; group.add(m);
      return { m, gi, va };
    });
  }
  // range : multiplicateur de distance du niveau graphique
  update(cam, range) {
    const n = [0, 0, 0], d = this.K.lod, P = this.pos;
    for (let i = 0; i < this.n; i++) {
      const o = 4 * i, r = P[o + 3], D = Math.hypot(P[o] - cam.x, P[o + 1] - cam.y, P[o + 2] - cam.z) - r, sc = range * cl(r / (this.R * this.K.scale[1]) + 0.45, 0.5, 1.3);
      if (D > d[2] * sc) continue;
      // hors champ : gardé s'il peut projeter une ombre visible
      _sp.center.set(P[o], P[o + 1], P[o + 2]); _sp.radius = r;
      if (D > r * 3 + 30 && !_f.intersectsSphere(_sp)) continue;
      const l = D < d[0] * sc * NEAR[0] ? 0 : D < d[1] * sc * NEAR[1] ? 1 : 2, L = this.lods[l], k = n[l]++;
      L.m.instanceMatrix.array.set(this.mat.subarray(16 * i, 16 * i + 16), 16 * k); L.gi.array.set(this.gi.subarray(o, o + 4), 4 * k); L.va.array.set(this.va.subarray(2 * i, 2 * i + 2), 2 * k);
    }
    this.lods.forEach((L, l) => { L.m.count = n[l]; L.m.visible = n[l] > 0; if (n[l]) L.m.instanceMatrix.needsUpdate = L.gi.needsUpdate = L.va.needsUpdate = true; });
  }
}

export const opts = { density: 1, range: 1, texSize: 1024 };
export function* propsSteps(env) {
  const g = env.scans = new THREE.Group(); g.name = 'scans'; env.group.add(g); env.fields = []; env.tris = 0;
  const walls = placeWalls(env, opts.density), add = (K, list) => loadModel(K.model, opts.texSize).then((parts) => {
    if (!parts || !list.length) return;
    // un lot (cailloux, buissons...) contient plusieurs variantes : chacune prend sa part des placements, recentrée au sol
    const kinds = K.model === 'arbre' ? [parts] : parts.length > 1 ? variants(parts) : [parts];
    kinds.forEach((ps, v) => { const l = list.filter((_, i) => i % kinds.length === v); if (l.length) for (const p of ps) env.fields.push(new Field(g, p, K, l)); });
  });
  const jobs = KINDS.map((K, k) => add(K, place(env, k, opts.density)));
  yield;
  for (const k of [0, 1]) jobs.push(add({ ...KINDS.find((K) => K.model === `falaise${k + 1}`), scale: [1.5, 3.1], lod: [70, 190, 1500] }, walls[k]));
  env.scansReady = Promise.all(jobs);
}
// Regroupe les morceaux d'un même objet (même nom) et ramène son pied à l'origine.
function variants(parts) {
  const by = new Map();
  for (const p of parts) { const k = p.name || by.size; if (!by.has(k)) by.set(k, []); by.get(k).push(p); }
  return [...by.values()].map((ps) => {
    const b = new THREE.Box3(); for (const p of ps) b.union(p.box); const x = -(b.min.x + b.max.x) / 2, y = -b.min.y, z = -(b.min.z + b.max.z) / 2;
    return ps.map((p) => ({ ...p, box: p.box.clone().translate(new THREE.Vector3(x, y, z)), geometries: p.geometries.map((g) => { const h = g.clone(); h.translate(x, y, z); return h; }) }));
  });
}
const _last = new THREE.Vector3(1e9, 0, 0), _dir = new THREE.Vector3(), _ld = new THREE.Vector3();
export function updateProps(env, camera, camPos) {
  if (!env.fields) return;
  camera.getWorldDirection(_dir);
  if (_last.distanceToSquared(camPos) < 9 && _dir.dot(_ld) > 0.9994 && env.shown === env.fields.length) return;
  _last.copy(camPos); _ld.copy(_dir); env.shown = env.fields.length;
  // champ élargi : les listes restent valables entre deux mises à jour
  const f = camera.fov; camera.fov = Math.min(150, f + 16); camera.updateProjectionMatrix();
  _f.setFromProjectionMatrix(_m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)); camera.fov = f; camera.updateProjectionMatrix();
  for (const q of env.fields) q.update(camPos, opts.range);
}
export const buildProps = (env) => { for (const _ of propsSteps(env)); };
export { KINDS };
