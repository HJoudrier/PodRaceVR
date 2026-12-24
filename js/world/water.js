// Eau, lave et liquides.
import * as THREE from 'three';
import { toon } from '../toon.js';

export function buildWater(env) {
  const w = env.theme.water;
  const g = new THREE.PlaneGeometry(14000, 14000, 1, 1);
  g.rotateX(-Math.PI / 2);
  const mat = w.lava
    ? new THREE.MeshBasicMaterial({ color: w.color })
    : toon({ color: w.color, emissive: new THREE.Color(w.color).multiplyScalar(0.15) });
  const m = new THREE.Mesh(g, mat);
  m.position.set(env.center.x, env.waterLevel, env.center.z);
  m.name = 'water';
  env.group.add(m);
}

// Appelé à chaque image.
export function updateWater(env, camPos, dt) {}
