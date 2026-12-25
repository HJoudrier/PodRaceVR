// Scène du précalcul d'un circuit : géométrie du jeu (niveau de détail le plus fin), surfaces (albédo, émission),
// ciel, soleil, luminaires, et position 3D de chaque texel de la carte d'éclairage.
import './hooks.mjs';
import { shBasis } from './integrate.mjs';

const THREE = await import('three'); // après hooks.mjs : un import statique serait résolu trop tôt

const { getTrackDef, TRACKS } = await import('../../js/tracks/index.js');
const { createTrack } = await import('../../js/spatial/index.js');
const { Environment } = await import('../../js/environment.js');
const { buildTerrain } = await import('../../js/world/terrain.js');
const { buildProps } = await import('../../js/world/scatter.js');
const { buildStartArea } = await import('../../js/world/startArea.js');
// Ciel physique du jeu (lot SKY) : soleil, radiance directionnelle et harmoniques. Absent : lumière dérivée du thème.
const sky = await import('../../js/gfx/atmosphere/model.js').catch((e) => { if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e; return null; });

export const trackIds = () => TRACKS.map((t) => t.id);
const EMISSION = 6;       // radiance d'une strate de `glow` 1 (lave, veines lumineuses, fenêtres)
const LAVA = 5;           // radiance d'une nappe de lave (x couleur)
const MAX_ALBEDO = 0.85;  // aucune surface ne renvoie plus que la neige fraîche : garantit la convergence des rebonds
const DENSITY = 0.75;     // décors projetant une ombre précalculée : ceux qui existent dès les paliers moyenne et vr
const LEAF = 0.72;        // les cartes de feuillage sont ajourées : réduites à LEAF² de leur surface, elles laissent passer la lumière
const DESAT = 0.32;       // les couleurs des thèmes sont plus saturées que des roches réelles : après plusieurs rebonds l'écart explose
const sab = (T, n) => new T(new SharedArrayBuffer(Math.max(8, n * T.BYTES_PER_ELEMENT)));
const lin = (c) => new THREE.Color(c);
const soft = (c) => { const l = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; return c.lerp(new THREE.Color(l, l, l), DESAT); };

// ---------------------------------------------------------------- surfaces
// Couleur et émission d'une surface en un point : mêmes formules que js/materials.js.
export function surface(b) {
  if (b.kind === 'rock') {
    const cols = b.strata.map(lin), n0 = cols.length;
    while (cols.length < 8) cols.push(cols[cols.length % n0]);
    const top = lin(b.top), glow = b.glow || [], em = lin(b.emissive || 0);
    return (x, y, z, ny, vc, o) => {
      const bc = (y + Math.sin(x * 0.011 + z * 0.007) * 4 + Math.sin(z * 0.043) * 1.2) / b.bandH;
      const i = ((Math.floor(bc) % 7) + 7) % 7, c = cols[i], f = Math.min(1, Math.max(0, (ny - 0.72) / 0.16)), k = f * f * (3 - 2 * f);
      o[0] = c.r + (top.r - c.r) * k; o[1] = c.g + (top.g - c.g) * k; o[2] = c.b + (top.b - c.b) * k;
      const e = (glow[i] || 0) * (1 - k) * EMISSION;
      o[3] = c.r * e + em.r; o[4] = c.g * e + em.g; o[5] = c.b * e + em.b;
    };
  }
  if (b.kind === 'facade') {
    const f = b.facade, wall = lin(f.wall).lerp(lin(f.window), 0.3), roof = lin(f.roof), lit = lin(f.lit).multiplyScalar(0.3 * 0.42 * (f.glow ?? 0.8) * EMISSION);
    return (x, y, z, ny, vc, o) => {
      const c = ny > 0.6 ? roof : wall, e = Math.abs(ny) > 0.6 ? 0 : 1;
      o[0] = c.r; o[1] = c.g; o[2] = c.b; o[3] = lit.r * e; o[4] = lit.g * e; o[5] = lit.b * e;
    };
  }
  const c = lin(b.color ?? 0xffffff);
  return (x, y, z, ny, vc, o) => {
    o[0] = c.r * vc[0]; o[1] = c.g * vc[1]; o[2] = c.b * vc[2]; o[3] = o[4] = o[5] = 0;
  };
}

// ---------------------------------------------------------------- ciel et soleil
// Avec le modèle d'atmosphère du jeu, le précalcul et le rendu utilisent exactement la même lumière.
// `radiance(dir, out)` : ciel sans disque solaire ; `sh` : les mêmes données projetées à l'ordre 2.
function lighting(theme) {
  const sunDir = new THREE.Vector3(...theme.sunDir).normalize();
  if (sky) {
    const s = sky.sunLight(theme), fill = sky.fillLight(theme);
    return { source: 'atmosphère', sunDir: new THREE.Vector3(...s.dir), sun: Array.from(s.color), sh: Float64Array.from(sky.skySH(theme).flat()), radiance: (dir, o) => { sky.skyRadiance(theme, dir, o); for (let q = 0; q < 3; q++) o[q] += fill[q] / Math.PI; return o; } };
  }
  const s = lin(theme.sunColor), k = theme.sunIntensity * 1.6;
  const top = lin(theme.skyTop).lerp(lin(theme.hemiSky), 0.35), hor = lin(theme.skyHorizon).lerp(lin(theme.hemiSky), 0.35);
  // projection en SH d'ordre 2 d'un dégradé horizon -> zénith normalisé sur l'éclairement voulu
  const N = 4096, c = new Float64Array(27), Y = new Float64Array(9);
  for (let i = 0; i < N; i++) {
    const y = 1 - (2 * (i + 0.5)) / N, r = Math.sqrt(1 - y * y), a = i * 2.399963, x = r * Math.cos(a), z = r * Math.sin(a);
    const t = Math.pow(Math.min(1, Math.max(0, y + 0.03) / 0.58), 0.75);
    shBasis(x, y, z, Y);
    const L = y < 0 ? [hor.r, hor.g, hor.b] : [hor.r + (top.r - hor.r) * t, hor.g + (top.g - hor.g) * t, hor.b + (top.b - hor.b) * t];
    for (let j = 0; j < 9; j++) for (let q = 0; q < 3; q++) c[j * 3 + q] += (L[q] * Y[j] * 4 * Math.PI) / N;
  }
  const e = shIrradiance(c, 0, 1, 0), lum = 0.3 * e[0] + 0.6 * e[1] + 0.1 * e[2];
  for (let j = 0; j < 27; j++) c[j] *= (0.85 * theme.hemiIntensity) / lum;
  return { source: 'thème', sunDir, sun: [s.r * k, s.g * k, s.b * k], sh: c };
}

// Éclairement d'une surface de normale (x, y, z) sous un rayonnement SH d'ordre 2 (même formule que three.js).
export function shIrradiance(c, x, y, z) {
  const out = [0, 0, 0];
  for (let q = 0; q < 3; q++) {
    const k = (j) => c[j * 3 + q];
    out[q] = k(0) * 0.886227 + 2 * 0.511664 * (k(1) * y + k(2) * z + k(3) * x) + 2 * 0.429043 * (k(4) * x * y + k(5) * y * z + k(7) * x * z)
      + k(6) * (0.743125 * z * z - 0.247708) + k(8) * 0.429043 * (x * x - y * y);
  }
  return out;
}

// ---------------------------------------------------------------- géométrie
export function buildScene(id, log = () => {}) {
  const track = createTrack(getTrackDef(id));
  track.build();
  const env = new Environment(new THREE.Scene(), track, { density: DENSITY });
  const attempt = (name, fn) => { try { fn(); return true; } catch (e) { log(`  ${name} ignoré : ${e.message}`); return false; } };
  const light = lighting(track.theme);
  const own = env.group.children.length;
  attempt('zone de départ', () => buildStartArea(env));
  const start = env.group.children.slice(own);
  attempt('décors', () => { buildTerrain(env); buildProps(env); });

  // surfaces : [pos, idx, nrm, lm (texels), albédo par sommet ou fonction]
  const atlas = track.atlas, pos = [], tri = { idx: [], lm: [], surf: [] };
  const surfs = [], P = [];
  let base = 0;
  const push = (geo, idx, surfIdx, lmOf, matrix) => {
    const p = geo.attributes.position, v = new THREE.Vector3(), start = base;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i); if (matrix) v.applyMatrix4(matrix);
      P.push(v.x, v.y, v.z);
    }
    base += p.count;
    for (let i = 0; i < idx.length; i++) { tri.idx.push(start + idx[i]); const q = lmOf(idx[i]); tri.lm.push(q[0], q[1]); }
    for (let i = 0; i < idx.length; i += 3) tri.surf.push(surfIdx);
  };
  const meshes = []; // pour la rastérisation des texels
  for (const m of track.lod.children) {
    if (!m.userData.bake || m.userData.bake.kind === 'skip') continue;
    const g = m.geometry, idx = g.index.array.subarray(0, m.userData.lod0), uv = g.attributes.lmuv;
    surfs.push({ double: !!m.userData.bake.double });
    const start = tri.surf.length;
    push(g, idx, surfs.length - 1, (i) => [uv.getX(i) * atlas.w, uv.getY(i) * atlas.h]);
    meshes.push({ g, idx, fn: surface(m.userData.bake), start });
  }
  // terrain : grille alignée sur les texels indirects (2 cellules de la carte)
  const space = env.elevated && env.elevated.void, T = atlas.terrain, nx = T.nx / 2, nz = T.nz / 2, tp = new Float32Array((nx + 1) * (nz + 1) * 3), ti = new Uint32Array(nx * nz * 6);
  for (let j = 0, o = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const x = T.x0 + i * 2 * T.cell, z = T.z0 + j * 2 * T.cell;
    tp[o++] = x; tp[o++] = space ? -1e5 : env.heightAt(x, z); tp[o++] = z; // dans l'espace, rien ne cache le ciel du dessous
  }
  for (let j = 0, o = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
    ti[o++] = a; ti[o++] = c; ti[o++] = b; ti[o++] = b; ti[o++] = c; ti[o++] = d;
  }
  const tg = new THREE.BufferGeometry();
  tg.setAttribute('position', new THREE.BufferAttribute(tp, 3));
  tg.setIndex(new THREE.BufferAttribute(ti, 1));
  tg.computeVertexNormals();
  const gr = track.theme.ground, gc = lin(gr.base).multiplyScalar(0.5).add(lin(gr.dark).multiplyScalar(0.25)).add(lin(gr.light).multiplyScalar(0.25));
  const tuv = {};
  const terrainLm = (x, z) => { atlas.terrainUV(x, z, tuv); return [tuv.x * atlas.w, tuv.y * atlas.h]; };
  surfs.push({ double: false });
  const tStart = tri.surf.length;
  push(tg, ti, surfs.length - 1, (i) => [T.ax + (i % (nx + 1)) * 2, T.ay + Math.floor(i / (nx + 1)) * 2]);
  meshes.push({ g: tg, idx: ti, start: tStart, fn: surface({ kind: 'color', color: gc.getHex() }) });

  // Occulteurs sans carte propre : zone de départ, et tout maillage marqué userData.bakeStatic par le décor.
  // Un rayon qui les touche lit la lumière du sol à leur pied.
  let extra = 0;
  const addOccluder = (o) => {
    const g = o.geometry, idx = g.index ? g.index.array : Uint32Array.from({ length: g.attributes.position.count }, (_, i) => i);
    const double = o.material && o.material.side === THREE.DoubleSide;
    surfs.push({ double: true, thin: double });
    const n = o.isInstancedMesh ? Math.min(o.count, o.userData.bakeCount ?? o.count) : 1, m = new THREE.Matrix4();
    for (let k = 0; k < n; k++) {
      if (o.isInstancedMesh) { o.getMatrixAt(k, m); m.premultiply(o.matrixWorld); } else m.copy(o.matrixWorld);
      const q = terrainLm(m.elements[12] || env.center.x, m.elements[14] || env.center.z);
      const at = new THREE.Vector3().fromBufferAttribute(g.attributes.position, 0).applyMatrix4(m), r = terrainLm(at.x, at.z);
      push(g, idx, surfs.length - 1, () => (o.isInstancedMesh ? q : r), m);
      extra += idx.length / 3;
    }
  };
  env.group.updateMatrixWorld(true);
  const startSet = new Set();
  for (const o of start) o.traverse((c) => startSet.add(c));
  env.group.traverse((o) => {
    if (!o.isMesh || !o.geometry.attributes.position) return;
    const mat = Array.isArray(o.material) ? o.material[0] : o.material;
    const flagged = o.userData.bakeStatic === true || (startSet.has(o) && o.userData.bakeStatic !== false && o.name !== 'crowd');
    if (flagged && mat && !mat.transparent && mat.side !== THREE.BackSide) addOccluder(o);
  });

  // Champ d'instances de GEO (rochers, arbres, bâtiments) : dernier maillage avant l'imposteur, feuillage éclairci.
  let props = 0;
  attempt('ombres des décors', () => {
    const m = new THREE.Matrix4();
    for (const s of (env.props && env.props.sets) || []) {
      surfs.push({ double: true });
      const parts = s.lists[s.lists.length - 1].meshes.filter((q) => !q.material.transparent).map((q) => [q.geometry, q.renderOrder ? thinCards(q.geometry) : null]);
      for (let k = 0; k < s.n; k++) {
        if (s.r[k] < 1.2) continue; // cailloux : plus petits que les texels
        m.fromArray(s.m, k * 16);
        const q = terrainLm(m.elements[12], m.elements[14]);
        for (const [g, thin] of parts) { const h = thin || g; push(h, h.index.array, surfs.length - 1, () => q, m); props += h.index.count / 3; }
      }
    }
  });

  const nT = tri.surf.length;
  const position = Float32Array.from(P), index = Uint32Array.from(tri.idx);
  const triLm = sab(Float32Array, nT * 6); triLm.set(tri.lm);
  const triFlag = sab(Uint8Array, nT);
  for (let t = 0; t < nT; t++) triFlag[t] = surfs[tri.surf[t]].double ? 1 : 0;
  const triN = sab(Float32Array, nT * 3);
  for (let t = 0; t < nT; t++) {
    const a = index[t * 3] * 3, b = index[t * 3 + 1] * 3, c = index[t * 3 + 2] * 3;
    const ux = position[b] - position[a], uy = position[b + 1] - position[a + 1], uz = position[b + 2] - position[a + 2];
    const vx = position[c] - position[a], vy = position[c + 1] - position[a + 1], vz = position[c + 2] - position[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z) || 1;
    triN[t * 3] = x / l; triN[t * 3 + 1] = y / l; triN[t * 3 + 2] = z / l;
  }

  // luminaires
  const lamps = sab(Float32Array, track.lamps.length * 14);
  track.lamps.forEach((l, i) => lamps.set([l.x, l.y, l.z, l.nx, l.ny, l.nz, l.tx, l.tz, l.length, l.area, l.r, l.g, l.b, l.omni ? 1 : 0], i * 14));

  // nappes horizontales infinies : eau, lave, nuages, sol lointain
  const th = track.theme, open = shIrradiance(light.sh, 0, 1, 0).map((e, q) => e + light.sun[q] * Math.max(0, light.sunDir.y));
  const plane = (y, c, k, e = 0, far = 0) => [y, far, ...[c.r, c.g, c.b].map((v, q) => (Math.min(MAX_ALBEDO, v * k) * open[q]) / Math.PI + v * e)];
  const planes = [];
  if (th.water) planes.push(th.water.lava ? plane(env.waterLevel, soft(lin(th.water.color)), 0, LAVA) : plane(env.waterLevel, lin(th.water.color), 0.6));
  if (th.clouds) planes.push(plane(th.clouds.y, lin(th.clouds.color), 0.8));
  if (!space) planes.push(plane(env.elevated ? env.elevated.floorY : env.baseline - 12, gc, 1, 0, 1)); // seulement si le rayon n'a rien touché

  log(`  ${nT} triangles (${extra + props} d'occulteurs), ${track.lamps.length} luminaires, lumière : ${light.source}`);
  return { track, env, atlas, position, index, triLm, triFlag, triN, meshes, lamps, light, planes: Float64Array.from(planes.flat()), nT };
}

// Copie d'un feuillage en cartes où chaque carte (deux triangles) est réduite autour de son centre.
function thinCards(g) {
  const p = g.attributes.position, idx = g.index.array, out = new Float32Array(idx.length * 3), v = new THREE.Vector3(), c = new THREE.Vector3();
  for (let q = 0; q < idx.length; q += 6) {
    c.set(0, 0, 0);
    for (let i = 0; i < 6; i++) c.add(v.fromBufferAttribute(p, idx[q + i]));
    c.divideScalar(6);
    for (let i = 0; i < 6; i++) v.fromBufferAttribute(p, idx[q + i]).lerp(c, 1 - LEAF).toArray(out, (q + i) * 3);
  }
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.BufferAttribute(out, 3));
  o.setIndex(Array.from({ length: idx.length }, (_, i) => i));
  return o;
}

// ---------------------------------------------------------------- texels
// Rastérise la géométrie dans l'espace de la carte d'éclairage, à 1/div de sa résolution. Pour chaque texel couvert :
// position, normale lissée, normale de face, vecteurs d'un texel (pour répartir les rayons sur son étendue).
export function rasterize(scene, div, withSurface) {
  const w = scene.atlas.w / div, h = scene.atlas.h / div, n = w * h;
  const R = { w, h, cover: sab(Uint8Array, n), pos: sab(Float32Array, n * 3), nrm: sab(Float32Array, n * 3), face: sab(Float32Array, n * 3), du: sab(Float32Array, n * 3), dv: sab(Float32Array, n * 3) };
  if (withSurface) { R.alb = sab(Float32Array, n * 3); R.emi = sab(Float32Array, n * 3); }
  const s = new Float64Array(6), vc = [1, 1, 1], { triLm, triN } = scene;
  for (const m of scene.meshes) {
    const p = m.g.attributes.position.array, na = m.g.attributes.normal, N = na.array, nk = na.itemSize, ns = na.normalized ? 1 / 32767 : 1, col = m.g.attributes.color;
    for (let t = 0; t < m.idx.length / 3; t++) {
      const q = (m.start + t) * 6;
      const ax = triLm[q] / div, ay = triLm[q + 1] / div, bx = triLm[q + 2] / div, by = triLm[q + 3] / div, cx = triLm[q + 4] / div, cy = triLm[q + 5] / div;
      const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
      if (Math.abs(area) < 1e-3) continue; // objet qui réutilise le texel d'une autre surface
      const inv = 1 / area, ia = m.idx[t * 3], ib = m.idx[t * 3 + 1], ic = m.idx[t * 3 + 2];
      const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx) - 0.5)), x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx, cx) - 0.5));
      const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy) - 0.5)), y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by, cy) - 0.5));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const px = x + 0.5 - ax, py = y + 0.5 - ay;
        const v = (px * (cy - ay) - py * (cx - ax)) * inv, z = ((bx - ax) * py - (by - ay) * px) * inv, u = 1 - v - z;
        if (u < -0.002 || v < -0.002 || z < -0.002) continue;
        const o = y * w + x, k = o * 3;
        R.cover[o] = 1;
        let l = 0;
        for (let c = 0; c < 3; c++) {
          const A = p[ia * 3 + c], B = p[ib * 3 + c], C = p[ic * 3 + c];
          R.pos[k + c] = u * A + v * B + z * C;
          R.nrm[k + c] = (u * N[ia * nk + c] + v * N[ib * nk + c] + z * N[ic * nk + c]) * ns;
          R.face[k + c] = triN[(m.start + t) * 3 + c];
          R.du[k + c] = ((B - A) * (cy - ay) - (C - A) * (by - ay)) * inv;
          R.dv[k + c] = ((C - A) * (bx - ax) - (B - A) * (cx - ax)) * inv;
          l += R.nrm[k + c] ** 2;
        }
        l = Math.sqrt(l) || 1;
        for (let c = 0; c < 3; c++) R.nrm[k + c] /= l;
        if (withSurface) {
          if (col) { const c = col.array; for (let j = 0; j < 3; j++) vc[j] = u * c[ia * 3 + j] + v * c[ib * 3 + j] + z * c[ic * 3 + j]; } else vc[0] = vc[1] = vc[2] = 1;
          m.fn(R.pos[k], R.pos[k + 1], R.pos[k + 2], R.nrm[k + 1], vc, s);
          const lum = 0.2126 * s[0] + 0.7152 * s[1] + 0.0722 * s[2], le = 0.2126 * s[3] + 0.7152 * s[4] + 0.0722 * s[5];
          for (let c = 0; c < 3; c++) { R.alb[k + c] = Math.min(MAX_ALBEDO, s[c] + (lum - s[c]) * DESAT); R.emi[k + c] = s[3 + c] + (le - s[3 + c]) * DESAT; }
        }
      }
    }
  }
  return R;
}
