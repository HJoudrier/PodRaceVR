// Passe plein cadre vers une cible de rendu, utilisée au chargement (cartes du ciel) ; ne perturbe pas le rendu en cours.
import * as THREE from 'three';

const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const tri = new THREE.BufferGeometry();
tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));

// Exécute fn avec un état de rendu neutre (cible, XR, effacement), puis restaure tout.
export function offscreen(renderer, fn) {
  const rt = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel();
  const xr = renderer.xr.enabled, clear = renderer.autoClear, shadows = renderer.shadowMap.autoUpdate;
  renderer.xr.enabled = false; renderer.shadowMap.autoUpdate = false;
  try { fn(); } finally {
    renderer.xr.enabled = xr; renderer.autoClear = clear; renderer.shadowMap.autoUpdate = shadows;
    renderer.setRenderTarget(rt, face, mip);
  }
}

export class FullPass {
  constructor(fragmentShader, uniforms, defines = {}) {
    this.uniforms = uniforms;
    this.mat = new THREE.ShaderMaterial({
      uniforms, defines, fragmentShader, depthTest: false, depthWrite: false,
      vertexShader: 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    });
    const mesh = new THREE.Mesh(tri, this.mat);
    mesh.frustumCulled = false;
    this.scene = new THREE.Scene();
    this.scene.add(mesh);
  }
  render(renderer, target, layer = 0) {
    offscreen(renderer, () => { renderer.autoClear = false; renderer.setRenderTarget(target, layer); renderer.render(this.scene, cam); });
  }
  dispose() { this.mat.dispose(); }
}
