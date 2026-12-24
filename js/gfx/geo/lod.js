// Champ d'instances : élimination hiérarchique (tronçon de piste -> cellule -> instance) et choix du niveau de détail
// sur le processeur, sans allocation par image. Les instances retenues sont compactées dans un seul InstancedMesh par
// (type, variante, niveau, pièce) : le nombre d'appels ne dépend pas du nombre de cellules.
import * as THREE from 'three';
import { T } from '../tier.js';
import { ImpostorAtlas } from './impostor.js';
import { shareGeometry } from './builder.js';

const CELL = 160;
const _m = new THREE.Matrix4(), _v = new THREE.Vector3();

// Distance de bascule (m) d'un décor de taille `size` (m) vers l'imposteur ou le dernier maillage.
const reach = (size) => T.impostorDist * Math.min(7, Math.max(0.4, Math.pow(size / 14, 0.72)));

export class InstanceField {
  constructor(group, fogFar) {
    this.group = group; this.fogFar = fogFar;
    this.sets = []; this.lists = new Map(); this.cells = new Map(); this.list = [];
    this.imp = new ImpostorAtlas(0);
    this.planes = new Float64Array(24);
    this.last = { x: 1e9, y: 0, z: 0, fx: 0, fy: 0, fz: 0 };
    this.stats = { cells: 0, inst: 0 };
  }

  // data = { n, m: Float32Array(16n) matrices, col: Float32Array(3n) | null, gi: Float32Array(4n), yaw: Float32Array(n) }
  addSet(def, variant, data, size) {
    const n = data.n;
    if (!n) return;
    const lods = variant.lods, L = lods.length, D = reach(size);
    const rel = []; // distances relatives à l'échelle de l'instance : bascules 0->1, 1->2..., puis portée
    if (def.impostor) rel.push((0.32 * D) / size, D / size);
    else if (variant.errs) for (let k = 1; k < L; k++) rel.push(Math.max(1.2, variant.errs[k] * 430 * T.lodBias) * (def.sizeK || 1));
    else for (let k = 1; k < L; k++) rel.push((D * 0.45) / size);
    const R = def.radius > 0.6 ? 1 : 0.75;
    // un imposteur coûte deux triangles : il va jusqu'à la brume, où sa disparition ne se voit pas
    const far = def.alwaysFar ? 1e9 : Math.min(this.fogFar * 1.02, Math.max(90, size * R * (def.impostor ? 900 : 330 * Math.sqrt(T.lodBias))));
    if (def.lodUniform) def.lodUniform.value = rel[0];
    const s = { n, L, rel, far, data, imp: -1, lists: [], stamp: 0 };
    // rangée par cellule : les instances d'une cellule sont contiguës
    const cellOf = new Array(n), order = [];
    for (let i = 0; i < n; i++) { const cx = Math.floor(data.m[16 * i + 12] / CELL), cz = Math.floor(data.m[16 * i + 14] / CELL); cellOf[i] = cx * 100003 + cz; order.push(i); }
    order.sort((a, b) => cellOf[a] - cellOf[b] || a - b);
    s.m = new Float32Array(16 * n); s.col = data.col ? new Float32Array(3 * n) : null; s.gi = new Float32Array(4 * n); s.yaw = new Float32Array(n);
    s.p = new Float32Array(3 * n); s.r = new Float32Array(n); s.sc = new Float32Array(n);
    order.forEach((i, k) => {
      for (let j = 0; j < 16; j++) s.m[16 * k + j] = data.m[16 * i + j];
      if (s.col) for (let j = 0; j < 3; j++) s.col[3 * k + j] = data.col[3 * i + j];
      for (let j = 0; j < 4; j++) s.gi[4 * k + j] = data.gi[4 * i + j];
      s.yaw[k] = data.yaw[i];
      const M = data.m, o = 16 * i, sx = Math.hypot(M[o], M[o + 1], M[o + 2]), sy = Math.hypot(M[o + 4], M[o + 5], M[o + 6]);
      s.p[3 * k] = M[o + 12]; s.p[3 * k + 1] = M[o + 13] + sy * 0.5; s.p[3 * k + 2] = M[o + 14];
      s.r[k] = Math.hypot(sy * 0.62, sx * Math.max(0.5, def.radius * 1.25)); s.sc[k] = def.building ? sx : sy;
      const c = cellOf[i];
      let cell = this.cells.get(c);
      if (!cell) { cell = { sets: [], x0: 1e9, y0: 1e9, z0: 1e9, x1: -1e9, y1: -1e9, z1: -1e9, far: 0 }; this.cells.set(c, cell); }
      const last = cell.sets[cell.sets.length - 1];
      if (last && last.s === s) last.b = k + 1; else cell.sets.push({ s, a: k, b: k + 1 });
      const r = s.r[k];
      cell.x0 = Math.min(cell.x0, s.p[3 * k] - r); cell.x1 = Math.max(cell.x1, s.p[3 * k] + r);
      cell.y0 = Math.min(cell.y0, s.p[3 * k + 1] - r); cell.y1 = Math.max(cell.y1, s.p[3 * k + 1] + r);
      cell.z0 = Math.min(cell.z0, s.p[3 * k + 2] - r); cell.z1 = Math.max(cell.z1, s.p[3 * k + 2] + r);
      cell.far = Math.max(cell.far, far + r);
    });
    s.data = null;
    // éboulis et blocs partagent les mêmes maillages : même liste, donc même appel de dessin
    for (const parts of lods) {
      const key = parts.map((p) => p.geo.uuid + p.mat.uuid).join();
      let list = this.lists.get(key);
      if (!list) this.lists.set(key, list = { parts, order: def.order, max: 0, col: !!s.col, meshes: [], n: 0 });
      list.max += n;
      s.lists.push(list);
    }
    if (def.impostor) { s.imp = this.imp.add(lods[0]); this.imp.max += n; }
    this.sets.push(s);
    return s;
  }

  finalize() {
    this.draws = [...this.lists.values()];
    for (const list of this.draws) {
      const dyn = (k) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(list.max * k), k); a.setUsage(THREE.DynamicDrawUsage); a.range = { start: 0, count: 0 }; return a; };
      list.mat = dyn(16); list.gi = dyn(4); list.col = list.col ? dyn(3) : null;
      for (const p of list.parts) {
        const geo = shareGeometry(p.geo), mesh = new THREE.InstancedMesh(geo, p.mat, 0);
        mesh.instanceMatrix = list.mat;
        geo.setAttribute('aGI', list.gi);
        if (p.tint && list.col) mesh.instanceColor = list.col;
        mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.visible = false;
        mesh.name = 'props'; mesh.renderOrder = list.order || (p.leaf ? 1 : 0);
        this.group.add(mesh); list.meshes.push(mesh);
      }
    }
    this.list = [...this.cells.values()];
    this.list.forEach((c, i) => {
      c.id = i; c.x = (c.x0 + c.x1) / 2; c.y = (c.y0 + c.y1) / 2; c.z = (c.z0 + c.z1) / 2;
      c.r = Math.hypot(c.x1 - c.x0, c.y1 - c.y0, c.z1 - c.z0) / 2;
    });
    if (this.imp.rows.length) {
      this.imp.build();
      for (const k of ['aImp', 'aTint', 'aGI']) this.imp[k].range = { start: 0, count: 0 };
      this.imp.mesh.instanceMatrix.range = { start: 0, count: 0 };
      this.group.add(this.imp.mesh, this.imp.trigger);
    }
  }

  // Tronc de vue légèrement élargi (rotation de la tête entre deux images, deux yeux en VR).
  frustum(camera, widen) {
    const e = _m.copy(camera.projectionMatrix).elements;
    e[0] *= widen; e[5] *= widen;
    _m.multiply(camera.matrixWorldInverse);
    const m = _m.elements, P = this.planes;
    for (let i = 0; i < 6; i++) {
      const a = i >> 1, s = i & 1 ? 1 : -1;
      let x = m[3] + s * m[a], y = m[7] + s * m[4 + a], z = m[11] + s * m[8 + a], w = m[15] + s * m[12 + a];
      const l = Math.hypot(x, y, z); P[4 * i] = x / l; P[4 * i + 1] = y / l; P[4 * i + 2] = z / l; P[4 * i + 3] = w / l;
    }
  }
  // 0 = dehors, 1 = à cheval, 2 = entièrement dedans
  inside(x, y, z, r) {
    const P = this.planes; let all = 2;
    for (let i = 0; i < 24; i += 4) { const d = P[i] * x + P[i + 1] * y + P[i + 2] * z + P[i + 3]; if (d < -r) return 0; if (d < r) all = 1; }
    return all;
  }

  // visible : bits de l'ensemble potentiellement visible du tronçon courant (Uint32Array) et décalage, ou null.
  update(camera, camPos, xr, pvs, pvsOff) {
    const l = this.last;
    camera.getWorldDirection(_v);
    const moved = (camPos.x - l.x) ** 2 + (camPos.y - l.y) ** 2 + (camPos.z - l.z) ** 2;
    if (moved < 0.8 && _v.x * l.fx + _v.y * l.fy + _v.z * l.fz > 0.99995 && l.off === pvsOff) return;
    l.x = camPos.x; l.y = camPos.y; l.z = camPos.z; l.fx = _v.x; l.fy = _v.y; l.fz = _v.z; l.off = pvsOff;
    this.frustum(camera, xr ? 0.86 : 0.96);
    for (const t of this.draws) t.n = 0;
    const imp = this.imp, has = imp.rows.length > 0;
    let ni = 0, cells = 0, inst = 0;
    const cx = camPos.x, cy = camPos.y, cz = camPos.z;
    for (let c = 0; c < this.list.length; c++) {
      if (pvs && !(pvs[pvsOff + (c >> 5)] & (1 << (c & 31)))) continue;
      const q = this.list[c];
      const d2 = (q.x - cx) ** 2 + (q.y - cy) ** 2 + (q.z - cz) ** 2;
      if (d2 > (q.far + q.r) ** 2) continue;
      const io = this.inside(q.x, q.y, q.z, q.r);
      if (!io) continue;
      cells++;
      for (let g = 0; g < q.sets.length; g++) {
        const S = q.sets[g], s = S.s, L = s.L;
        for (let i = S.a; i < S.b; i++) {
          const px = s.p[3 * i], py = s.p[3 * i + 1], pz = s.p[3 * i + 2], r = s.r[i];
          const o = 16 * i, dx = s.m[o + 12] - cx, dy = s.m[o + 13] - cy, dz = s.m[o + 14] - cz;
          const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (d > s.far + r) continue;
          if (io === 1 && !this.inside(px, py, pz, r)) continue;
          inst++;
          const u = d / s.sc[i];
          let k = 0; while (k < s.rel.length && u > s.rel[k]) k++;
          if (k < L) {
            const t = s.lists[k], n = t.n++, A = t.mat.array, B = 16 * n;
            for (let j = 0; j < 16; j++) A[B + j] = s.m[o + j];
            const G = t.gi.array; G[4 * n] = s.gi[4 * i]; G[4 * n + 1] = s.gi[4 * i + 1]; G[4 * n + 2] = s.gi[4 * i + 2]; G[4 * n + 3] = s.gi[4 * i + 3];
            if (t.col) { const C = t.col.array; C[3 * n] = s.col[3 * i]; C[3 * n + 1] = s.col[3 * i + 1]; C[3 * n + 2] = s.col[3 * i + 2]; }
          }
          // l'imposteur apparaît (tramé) par-dessus le maillage avant que celui-ci ne disparaisse
          if (s.imp >= 0 && u > s.rel[L - 1] * 0.84) {
            const A = imp.mesh.instanceMatrix.array, B = 16 * ni, sx = Math.hypot(s.m[o], s.m[o + 1], s.m[o + 2]);
            A[B] = sx; A[B + 5] = s.sc[i]; A[B + 10] = sx; A[B + 15] = 1; A[B + 12] = s.m[o + 12]; A[B + 13] = s.m[o + 13]; A[B + 14] = s.m[o + 14];
            const Q = imp.aImp.array; Q[4 * ni] = s.imp; Q[4 * ni + 1] = s.yaw[i]; Q[4 * ni + 2] = s.rel[L - 1] * s.sc[i]; Q[4 * ni + 3] = s.far;
            const C = imp.aTint.array; if (s.col) { C[3 * ni] = s.col[3 * i]; C[3 * ni + 1] = s.col[3 * i + 1]; C[3 * ni + 2] = s.col[3 * i + 2]; } else { C[3 * ni] = C[3 * ni + 1] = C[3 * ni + 2] = 1; }
            const G = imp.aGI.array; for (let j = 0; j < 4; j++) G[4 * ni + j] = s.gi[4 * i + j];
            ni++;
          }
        }
      }
    }
    for (const t of this.draws) {
      const vis = t.n > 0;
      for (const m of t.meshes) { m.count = t.n; m.visible = vis; }
      if (vis) { flush(t.mat, t.n); flush(t.gi, t.n); if (t.col) flush(t.col, t.n); }
    }
    if (has) {
      const m = imp.mesh; m.count = ni; m.visible = ni > 0;
      if (ni) { flush(m.instanceMatrix, ni); flush(imp.aImp, ni); flush(imp.aTint, ni); flush(imp.aGI, ni); }
    }
    this.stats.cells = cells; this.stats.inst = inst;
  }
  dispose() { if (this.imp.rows.length) this.imp.dispose(); }
}

// N'envoie que les n premières instances (plage réutilisée : aucune allocation).
function flush(a, n) { a.range.count = n * a.itemSize; a.updateRanges[0] = a.range; a.needsUpdate = true; }
