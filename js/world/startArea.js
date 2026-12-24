// Zone de départ : portique, feux, tribunes, dômes.
import * as THREE from 'three';
import { toon, outlineMaterial, smoothNormalsClone, mergeColored, paint } from '../toon.js';
import { mulberry32 } from '../util.js';

export function buildStartArea(env) {
  const t = env.track, th = env.theme;
  const i0 = 0;
  const e = t.width[i0] / 2;
  const G = th.gantry;

  // Portique de départ avec feux
  const parts = [];
  const towerH = env.elevated ? 22 : 22;
  const tower = (lat) => {
    const g = new THREE.BoxGeometry(3, towerH, 3);
    g.translate(lat, towerH / 2, 0);
    parts.push(paint(g, G.frame));
    const cap = new THREE.BoxGeometry(4, 1.2, 4);
    cap.translate(lat, towerH + 0.6, 0);
    parts.push(paint(cap, G.cap));
  };
  tower(-e - 3);
  tower(e + 3);
  const beam = new THREE.BoxGeometry(2 * e + 10, 3, 2.4);
  beam.translate(0, 19, 0);
  parts.push(paint(beam, G.beam));
  const banner = new THREE.BoxGeometry(2 * e - 4, 2.2, 0.3);
  banner.translate(0, 16.4, -0.2);
  parts.push(paint(banner, G.banner));
  const gantryGeo = mergeColored(parts);
  const gantry = new THREE.Group();
  gantry.add(new THREE.Mesh(gantryGeo, toon({ vertexColors: true })));
  gantry.add(new THREE.Mesh(smoothNormalsClone(gantryGeo), outlineMaterial(0.12)));
  gantry.matrixAutoUpdate = false;
  gantry.matrix.copy(t.frameMatrix(i0, 0, 0));
  env.group.add(gantry);

  env.startLights = [];
  const lightGeo = new THREE.SphereGeometry(0.9, 12, 8);
  for (let k = 0; k < 5; k++) {
    const l = new THREE.Mesh(lightGeo, new THREE.MeshBasicMaterial({ color: 0x331111 }));
    l.position.set((k - 2) * 4, 19, -1.4);
    gantry.add(l);
    env.startLights.push(l);
  }

  if (env.elevated) return; // pas de tribunes au-dessus du vide

  const S = th.stands;
  const stands = [];
  for (let k = 0; k < 4; k++) {
    const s = -120 + k * 70;
    const i = Math.floor(t.wrapS(s) / t.step);
    if (t.wallH[i] > 2) continue;
    const m = t.frameMatrix(i, 0, 0);
    for (let tier = 0; tier < 4; tier++) {
      const g = new THREE.BoxGeometry(14, 3 + tier * 3, 55);
      g.translate(e + 26 + tier * 6, (3 + tier * 3) / 2 - 1, 0);
      paint(g, tier % 2 ? S.a : S.b);
      g.applyMatrix4(m);
      stands.push(g);
    }
    const awn = new THREE.BoxGeometry(10, 0.5, 52);
    awn.translate(e + 44, 16, 0);
    paint(awn, S.awnings[k % S.awnings.length]);
    awn.applyMatrix4(m);
    stands.push(awn);
    const pole = new THREE.CylinderGeometry(0.4, 0.4, 16, 6);
    pole.translate(e + 40, 8, 24);
    paint(pole, G.cap);
    pole.applyMatrix4(m);
    stands.push(pole);
  }
  if (th.domes) {
    const rnd = mulberry32(5);
    for (let k = 0; k < 12; k++) {
      const s = -260 + k * 55 + rnd() * 20;
      const i = Math.floor(t.wrapS(s) / t.step);
      const m = t.frameMatrix(i, 0, 0);
      const rr = 6 + rnd() * 9;
      const lat = -(e + 34 + rnd() * 70);
      const base = new THREE.CylinderGeometry(rr, rr * 1.05, rr * 0.7, 14);
      base.translate(lat, rr * 0.35 - 1.5, 0);
      paint(base, S.a);
      const dome = new THREE.SphereGeometry(rr, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2);
      dome.translate(lat, rr * 0.7 - 1.5, 0);
      paint(dome, k % 3 === 0 ? 0xf0dcb8 : S.a);
      const door = new THREE.BoxGeometry(rr * 0.5, rr * 0.6, 1);
      door.translate(lat + rr * 0.95, rr * 0.3 - 1.5, 0);
      paint(door, 0x4a3524);
      for (const g of [base, dome, door]) { g.applyMatrix4(m); stands.push(g); }
    }
  }
  if (stands.length) {
    const bg = mergeColored(stands);
    env.group.add(new THREE.Mesh(bg, toon({ vertexColors: true })));
    env.group.add(new THREE.Mesh(smoothNormalsClone(bg), outlineMaterial(0.15)));
  }
}
