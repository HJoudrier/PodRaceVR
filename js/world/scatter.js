// Répartition des décors procéduraux décrits par theme.props (instanciation).
import * as THREE from 'three';
import { outlineMaterial, smoothNormalsClone } from '../toon.js';
import { PROP_TYPES } from '../props.js';
import { clamp, lerp, mulberry32 } from '../util.js';

export function buildProps(env) {
  const th = env.theme, t = env.track;
  const rnd = mulberry32(1234);
  const N = t.N;
  const floorY = env.elevated ? env.elevated.floorY : null;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), v = new THREE.Vector3();
  const eul = new THREE.Euler();
  const col = new THREE.Color();
  env.rockOutline = null;
  for (const P of th.props || []) {
    if (!P.count || !PROP_TYPES[P.type]) continue;
    const def = PROP_TYPES[P.type](th, P);
    const count = Math.max(1, Math.round(P.count * env.density));
    const meshes = def.parts.map((part) => new THREE.InstancedMesh(part.geo, part.mat, count));
    meshes.forEach((m, k) => { if (k > 0) m.instanceMatrix = meshes[0].instanceMatrix; });
    const isRock = P.type === 'rock' && !P.scale;
    const avgScale = P.scale ? (P.scale[0] + P.scale[1]) / 2 : isRock ? 2 : def.radius > 1 ? 120 : 10;
    const outlines = [];
    def.parts.forEach((part, k) => {
      if (part.noOutline || P.noOutline) return;
      const om = new THREE.InstancedMesh(smoothNormalsClone(part.geo), outlineMaterial(clamp(0.22 / avgScale, 0.003, 0.08)), count);
      om.instanceMatrix = meshes[0].instanceMatrix;
      outlines.push(om);
    });
    const place = P.place || 'near';
    const band = P.band || [12, 90];
    let n = 0, guard = 0;
    while (n < count && guard++ < count * 30) {
      let x, z, y = null, s;
      let sx, sy, sz;
      if (isRock) {
        // rochers : éboulis près de la piste, gros blocs plus loin, cailloux sur les plateaux
        const i = Math.floor(rnd() * N);
        const H = t.wallH[i], e = t.width[i] / 2, side = rnd() < 0.5 ? -1 : 1;
        if (H > 2) {
          if (rnd() < 0.5) continue;
          const lat = side * (e + 30 + rnd() * 50);
          s = 1 + rnd() * 3;
          x = t.px[i] + t.rx[i] * lat; z = t.pz[i] + t.rz[i] * lat; y = t.py[i] + H + 0.5;
        } else {
          const far = rnd() < 0.3;
          const lat = side * (e + (far ? 60 + rnd() * 220 : 11 + rnd() * 60));
          s = far ? 3 + rnd() * 9 : 0.6 + rnd() * 2.8;
          x = t.px[i] + t.rx[i] * lat; z = t.pz[i] + t.rz[i] * lat;
          const nn = env.grid.nearest(x, z, s + 120);
          if (nn.i >= 0 && nn.d < t.width[nn.i] / 2 + s + 2) continue;
          if (nn.i >= 0 && t.wallH[nn.i] > 2 && nn.d < t.width[nn.i] / 2 + 100) continue;
          if (env.blockedBySection(nn)) continue;
          y = (env.elevated ? floorY : env.heightAt(x, z)) + s * 0.25;
        }
        sx = s * (0.8 + rnd() * 0.5); sy = s * (0.6 + rnd() * 0.7); sz = s * (0.8 + rnd() * 0.5);
      } else {
        s = P.scale ? lerp(P.scale[0], P.scale[1], rnd()) : (def.radius > 1 ? 50 + rnd() * 150 : 10);
        const clearR = s * def.radius;
        if (place === 'far') {
          const a = rnd() * Math.PI * 2;
          const fr = P.far || [600, 2900];
          const r = lerp(fr[0], fr[1], rnd());
          x = env.center.x + Math.cos(a) * r * 1.15; z = env.center.z + Math.sin(a) * r;
          if (env.grid.nearest(x, z, clearR + 180).i >= 0) continue;
        } else {
          const i = Math.floor(rnd() * N);
          const H = t.wallH[i], e = t.width[i] / 2, side = rnd() < 0.5 ? -1 : 1;
          if (place === 'plateau') {
            if (H < 20) continue;
            const lat = side * (e + 24 + rnd() * 40);
            x = t.px[i] + t.rx[i] * lat; z = t.pz[i] + t.rz[i] * lat;
            y = t.py[i] + H + 0.3;
          } else {
            if (H > 2) continue;
            const lat = side * (e + lerp(band[0], band[1], rnd()) + clearR * 0.5);
            x = t.px[i] + t.rx[i] * lat; z = t.pz[i] + t.rz[i] * lat;
          }
          const nn = env.grid.nearest(x, z, clearR + 150);
          if (nn.i >= 0) {
            const ne = t.width[nn.i] / 2;
            const need = place === 'plateau' ? ne + 18 : t.wallH[nn.i] > 2 ? ne + 100 + clearR : ne + clearR + 4;
            if (nn.d < need) continue;
            if (env.blockedBySection(nn)) continue;
          }
        }
        if (P.yRange) y = lerp(P.yRange[0], P.yRange[1], rnd());
        else if (y === null) y = env.elevated ? floorY : env.heightAt(x, z);
        if (!env.elevated && th.water && !P.inWater && !P.yRange && place !== 'plateau' && y < env.waterLevel + 0.4) continue;
        sx = s; sy = s; sz = s;
        if (def.building) { sy = lerp(P.height[0], P.height[1], rnd()); sz = s * (0.7 + rnd() * 0.6); }
        else if (P.type === 'stiltPod') { sy = lerp(P.height[0], P.height[1], rnd()); }
        else if (P.height) sy = s * lerp(P.height[0], P.height[1], rnd());
        y -= sy * (P.sink ?? (def.tilt ? 0.18 : 0.02));
      }
      const tilt = def.tilt || 0;
      eul.set((rnd() - 0.5) * tilt, rnd() * Math.PI * 2, (rnd() - 0.5) * tilt);
      q.setFromEuler(eul);
      v.set(x, y, z);
      sc.set(sx, sy, sz);
      m4.compose(v, q, sc);
      meshes[0].setMatrixAt(n, m4);
      def.parts.forEach((part, k) => {
        if (!part.palette) return;
        col.set(part.palette[Math.floor(rnd() * part.palette.length)]);
        meshes[k].setColorAt(n, col);
      });
      n++;
    }
    for (const m of meshes) { m.count = n; env.group.add(m); }
    for (const o of outlines) { o.count = n; env.group.add(o); }
    if (P.type === 'rock' && outlines.length) env.rockOutline = outlines[0];
  }
}

// Appelé à chaque image : niveaux de détail, élimination, herbe autour de la caméra...
export function updateProps(env, camera, camPos, dt) {}
