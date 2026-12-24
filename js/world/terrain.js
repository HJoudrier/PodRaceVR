// Terrain (dunes, sol urbain) : géométrie et couleurs de sommets.
import * as THREE from 'three';
import { toon } from '../toon.js';
import { clamp, smoothstep, noise2 } from '../util.js';

export function buildTerrain(env) {
  const th = env.theme;
  const size = 9200, seg = env.elevated ? 40 : 184;
  const g = new THREE.PlaneGeometry(size, size, seg, seg);
  g.rotateX(-Math.PI / 2);
  g.translate(env.center.x, 0, env.center.z);
  const p = g.attributes.position;
  const cols = new Float32Array(p.count * 3);
  const cS = new THREE.Color(th.ground.base), cD = new THREE.Color(th.ground.dark), cL = new THREE.Color(th.ground.light);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    if (env.elevated) {
      p.setY(i, env.elevated.floorY);
      const t = (noise2(x * 0.01, z * 0.01) + 1) / 2;
      c.copy(cD).lerp(cS, t).lerp(cL, Math.max(0, noise2(x * 0.05, z * 0.05)) * 0.6);
    } else {
      const y = env.heightAt(x, z);
      p.setY(i, y);
      if (th.groundByHeight && th.water) {
        // plage près de l'eau, végétation plus haut
        const t = clamp((y - env.waterLevel) / 14, 0, 1);
        c.copy(cD).lerp(cS, smoothstep(0, 0.25, t)).lerp(cL, smoothstep(0.45, 0.8, t));
      } else {
        const t = clamp((env.dunes(x, z) / env.amp + 4) / 12, 0, 1);
        c.copy(cD).lerp(cS, smoothstep(0.1, 0.5, t)).lerp(cL, smoothstep(0.6, 0.95, t));
      }
    }
    cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, toon({ vertexColors: true }));
  m.name = 'terrain';
  env.group.add(m);
}
