// Monde du mode photoréaliste : circuit, décor, soleil et ombres, lumières mobiles. Le jeu lui-même (piste, relief, pièges) est inchangé.
import * as THREE from 'three';
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';
import { getTrackDef } from '../tracks/index.js';
import { Track } from '../track.js';
import { Environment, disposeTree } from '../environment.js';
import { Raiders } from '../raiders.js';
import { Hazards } from '../hazards.js';
import { bake } from '../gfx/bake.js';
import { decals } from '../gfx/materials/decals.js';
import { dynLights } from '../gfx/lights.js';
import { G } from '../gfx/shared.js';
import { useBake, uNear } from './light.js';
import { opts } from './scatter.js';

// WebGPU n'accepte que huit tampons de sommets : les attributs fixes d'un maillage qui en a trop sont regroupés en un seul.
function pack(mesh) {
  const g = mesh.geometry, fixed = Object.entries(g.attributes).filter(([, a]) => a.isBufferAttribute && !a.isInstancedBufferAttribute);
  if (Object.keys(g.attributes).length + (mesh.isInstancedMesh ? 1 : 0) + (mesh.instanceColor ? 1 : 0) <= 8) return;
  const stride = fixed.reduce((n, [, a]) => n + a.itemSize, 0), count = g.attributes.position.count, d = new Float32Array(stride * count), buf = new THREE.InterleavedBuffer(d, stride);
  let o = 0;
  for (const [name, a] of fixed) {
    for (let i = 0; i < count; i++) for (let k = 0; k < a.itemSize; k++) d[i * stride + o + k] = a.getComponent(i, k);
    g.setAttribute(name, new THREE.InterleavedBufferAttribute(buf, a.itemSize, o)); o += a.itemSize;
  }
}

export class World {
  constructor(scene, camera, tier) {
    this.scene = scene; this.camera = camera; this.tier = tier;
    Object.assign(opts, { density: tier.density, range: tier.range, texSize: tier.modelTex });
    const sun = this.sun = new THREE.DirectionalLight(0xffffff, 1);
    sun.castShadow = true; sun.shadow.mapSize.setScalar(tier.shadow); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.06; sun.shadow.camera.near = 1; sun.shadow.camera.far = 1400; sun.shadow.radius = 2;
    const csm = this.csm = new CSMShadowNode(sun, { cascades: tier.cascades, maxFar: tier.shadowFar, mode: 'custom', lightMargin: 500, customSplitsCallback: (n, near, far, out) => { for (let i = 1; i <= n; i++) out.push(i === n ? 1 : (0.11 * (i / n) + 0.89 * (i / n) ** 3.2)); } });
    csm.fade = true; csm.camera = null; sun.shadow.shadowNode = csm; uNear.value = tier.shadowFar;
    scene.add(sun, sun.target);
    this.points = Array.from({ length: tier.lights }, () => { const l = new THREE.PointLight(0xffffff, 0, 1, 2); scene.add(l); return l; });
  }
  async build(id, effects, audio, progress) {
    const { scene } = this, def = getTrackDef(id);
    await progress(0.05, 'Éclairage précalculé');
    if (!(await bake.load(id))) bake.dispose();
    if (this.track) { scene.remove(this.track.group); disposeTree(this.track.group); this.env.dispose(); this.raiders.dispose(); this.hazards.dispose(); }
    dynLights.clear();
    await progress(0.12, 'Tracé de la piste');
    const track = this.track = new Track(def);
    scene.add(track.build(), decals.build()); effects.decals = decals;
    useBake();
    await progress(0.35, 'Relief et décor');
    this.env = await new Environment(scene, track, { density: 1 }).buildAsync();
    bake.checkTerrain(this.env);
    this.sun.color.copy(G.uSunColor.value);
    await progress(0.5, 'Pièges et pillards');
    this.raiders = new Raiders(scene, track, effects, audio).build();
    this.hazards = new Hazards(scene, track, effects, audio).build();
    scene.traverse((o) => { if (o.isMesh) pack(o); if (o.isMesh && !o.material.transparent && o.name !== 'ciel' && !o.userData.noShadow) { o.receiveShadow = true; if (!/:2$/.test(o.name)) o.castShadow = true; } });
    await progress(0.6, 'Rochers et végétation');
    await this.env.scansReady;
    return this;
  }
  update(camPos, dt, covered) {
    G.uTime.value += dt;
    dynLights.update(camPos, dt);
    this.points.forEach((l, i) => { const on = i < G.uDynCount.value; l.intensity = on ? 1 : 0; if (!on) return; const p = G.uDynPos.value[i], c = G.uDynCol.value[i]; l.position.set(p.x, p.y, p.z); l.distance = p.w; l.color.setRGB(c.x, c.y, c.z); });
    this.sun.target.position.copy(camPos); this.jitterSun(null);
    this.env.update(this.camera, dt, 400, covered);
  }
  // Point du disque solaire (rayon 0,27°, élargi à 0,5° par la poussière) d'où vient la lumière ; null : son centre.
  jitterSun(p) {
    const d = _d.copy(G.uSunDir.value);
    if (p) { _x.set(0, 1, 0).cross(d).normalize(); _y.crossVectors(d, _x); d.addScaledVector(_x, p.x * 0.0087).addScaledVector(_y, p.y * 0.0087).normalize(); }
    this.sun.position.copy(this.sun.target.position).addScaledVector(d, 200); this.sun.updateMatrixWorld(); this.sun.target.updateMatrixWorld();
  }
}
const _d = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3();
