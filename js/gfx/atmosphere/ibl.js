// Éclairage par l'image : au premier rendu, le ciel complet (nuages, astres, montagnes, sol moyen) est capturé dans un cube HDR,
// puis préfiltré par rugosité (PMREM) pour scene.environment. Le même cube, avec mips, sert aux reflets de l'eau.
//
// Sondes de réflexion : reflections.at(pos) renvoie la texture PMREM la plus adaptée à une position (l'intérieur d'un tunnel, une rue),
// scene.environment sinon. Elles sont capturées une fois, en 64 px par face, aux paliers à rendu HDR (T.post) : ailleurs, capturer la
// scène obligerait à compiler chaque matériau une seconde fois au chargement. scene.environment suit la caméra (fondu bref).
import * as THREE from 'three';
import { T } from '../tier.js';
import { G } from '../shared.js';
import { offscreen } from './pass.js';

let cubeRT = null, probeRT = null;
export function forgetCubes() { cubeRT = probeRT = null; }
export const uSkyCube = { value: null };

const captureCube = (renderer, scene, rt, pos, near, far) => {
  const cam = new THREE.CubeCamera(near, far, rt);
  cam.position.copy(pos); cam.updateMatrixWorld();
  if (cam.coordinateSystem !== renderer.coordinateSystem) { cam.coordinateSystem = renderer.coordinateSystem; cam.updateCoordinateSystem(); }
  offscreen(renderer, () => cam.update(renderer, scene));
};

export const reflections = {
  sky: null, probes: [], active: null, k: 1,

  // group : ciel (dôme, astres, montagnes) ; groundColor : radiance moyenne du sol (Vector3)
  captureSky(renderer, scene, dome, group, center, groundColor) {
    if (!cubeRT) cubeRT = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    const tmp = new THREE.Scene(), parent = group.parent;
    const ground = new THREE.Mesh(new THREE.CircleGeometry(3500, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ fog: true }));
    ground.material.color.setRGB(groundColor.x, groundColor.y, groundColor.z);
    ground.position.set(center.x, center.y - 30, center.z);
    tmp.fog = scene.fog;
    tmp.add(group, ground);
    const old = dome.group.position.clone(), w = dome.mat.uniforms.uDisk.value.w;
    dome.group.position.copy(center); dome.mat.uniforms.uDisk.value.w = 0;   // le soleil est une lumière analytique : pas deux fois
    captureCube(renderer, tmp, cubeRT, center, 1, 9000);
    dome.group.position.copy(old); dome.mat.uniforms.uDisk.value.w = w;
    if (parent) parent.add(group);
    ground.geometry.dispose(); ground.material.dispose();
    uSkyCube.value = cubeRT.texture;
    if (this.sky) this.sky.dispose();
    this.sky = null; this.active = null; this.k = 1; scene.environment = null;
    if (!T.envSpecular) return;                                    // palier basse : seules les SH éclairent
    const pm = new THREE.PMREMGenerator(renderer);
    this.sky = pm.fromCubemap(cubeRT.texture);
    pm.dispose();
    scene.environment = this.sky.texture;
  },

  // points : [{ pos, radius }] ; keep(objet) : objets visibles pendant la capture
  captureProbes(renderer, scene, points, keep) {
    this.clearProbes();
    if (!T.post || !points.length) return;
    if (!probeRT) probeRT = new THREE.WebGLCubeRenderTarget(64, { type: THREE.HalfFloatType });
    const hidden = scene.children.filter((o) => o.visible && !keep(o));
    hidden.forEach((o) => { o.visible = false; });
    const pm = new THREE.PMREMGenerator(renderer);
    for (const p of points) {
      captureCube(renderer, scene, probeRT, p.pos, 0.5, 7000);
      this.probes.push({ ...p, rt: pm.fromCubemap(probeRT.texture) });
    }
    pm.dispose();
    hidden.forEach((o) => { o.visible = true; });
  },
  clearProbes() { for (const p of this.probes) p.rt.dispose(); this.probes.length = 0; },

  find(pos) {
    let best = null, bd = 1;
    for (const p of this.probes) { const d = p.pos.distanceTo(pos) / p.radius; if (d < bd) { bd = d; best = p; } }
    return best;
  },
  // Texture PMREM à donner à material.envMap pour un objet situé en pos.
  at(pos) { const p = this.find(pos); return p ? p.rt.texture : this.sky && this.sky.texture; },

  // La réflexion ambiante de toute la scène suit la caméra : baisse, échange, remontée (0,3 s).
  update(scene, camPos, dt) {
    if (!this.sky) return;
    const want = this.find(camPos);
    if (want !== this.active) {
      this.k -= dt * 7;
      if (this.k <= 0.15) { this.k = 0.15; this.active = want; scene.environment = want ? want.rt.texture : this.sky.texture; }
    } else this.k = Math.min(1, this.k + dt * 7);
    G.uEnvIntensity.value = scene.environmentIntensity = this.k;
  },
};
