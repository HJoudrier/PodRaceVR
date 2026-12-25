// Mode photo : jeu en pause, l'image s'affine en moyennant des centaines d'échantillons. Chaque échantillon décale le pixel, le point
// de l'objectif (vraie profondeur de champ), le point du disque solaire (pénombres exactes) et les rayons des rebonds.
import * as THREE from 'three';
import { QuadMesh, NodeMaterial } from 'three/webgpu';
import { texture, uniform, mix, vec4, uv } from 'three/tsl';

export const halton = (i, b) => { let f = 1, r = 0; for (; i > 0; i = Math.floor(i / b)) { f /= b; r += f * (i % b); } return r; };
const disc = (i, b1, b2, o) => { const r = Math.sqrt(halton(i, b1)), a = halton(i, b2) * Math.PI * 2; return o.set(r * Math.cos(a), r * Math.sin(a)); };

export class PhotoMode {
  constructor(renderer, post, camera, world) { Object.assign(this, { renderer, post, camera, world, max: 512, count: 0, active: false, focus: 20, aperture: 0.06 }); }

  start() {
    this.stop();
    const { width: w, height: h } = this.renderer.domElement, make = (type) => new THREE.RenderTarget(w, h, { type, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.cur = make(THREE.HalfFloatType); this.acc = [make(THREE.HalfFloatType), make(THREE.HalfFloatType)];
    this.prev = texture(this.acc[0].texture); this.weight = uniform(1);
    const m = new NodeMaterial(); m.depthTest = m.depthWrite = false;
    m.fragmentNode = vec4(mix(this.prev.sample(uv()).rgb, texture(this.cur.texture, uv()).rgb, this.weight), 1);
    this.quad = new QuadMesh(m);
    this.size = [w, h]; this.count = 0; this.active = true;
  }
  // Le cadrage a changé : l'accumulation repart de zéro.
  reset() { this.count = 0; }

  sample() {
    const { renderer: r, camera: c } = this, i = ++this.count, [w, h] = this.size, P = c.projectionMatrix.clone(), M = c.matrixWorld.clone(), d = new THREE.Vector2();
    if (r.domElement.width !== w || r.domElement.height !== h) { this.start(); return this.sample(); }      // fenêtre redimensionnée
    if (i > this.max) { this.count = this.max; return false; }
    // sous-pixel (répartition gaussienne tronquée : contours nets, sans escalier) puis objectif : la caméra se déplace, le plan de netteté reste fixe
    const jx = halton(i, 2) - 0.5, jy = halton(i, 3) - 0.5; disc(i, 5, 7, d).multiplyScalar(this.aperture * 0.5);
    c.matrixWorld.multiply(new THREE.Matrix4().makeTranslation(d.x, d.y, 0)); c.matrixWorldInverse.copy(c.matrixWorld).invert();
    const e = c.projectionMatrix.elements; e[8] += (2 * jx) / w - (d.x * e[0]) / this.focus; e[9] += (2 * jy) / h - (d.y * e[5]) / this.focus; c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    c.matrixWorldAutoUpdate = false;
    this.world.jitterSun(disc(i, 11, 13, d));
    const out = r.getRenderTarget(), auto = r.autoClear;
    try {
      r.setRenderTarget(this.cur); this.post.renderRaw(i);
      const [a, b] = this.acc; this.prev.value = a.texture; this.weight.value = 1 / i;
      r.setRenderTarget(b); this.quad.render(r); this.acc.reverse();
    } finally {
      r.setRenderTarget(out); r.autoClear = auto; c.matrixWorldAutoUpdate = true;
      c.projectionMatrix.copy(P); c.projectionMatrixInverse.copy(P).invert(); c.matrixWorld.copy(M); c.matrixWorldInverse.copy(M).invert(); this.world.jitterSun(null);
    }
    this.post.renderFinal(this.acc[0].texture);
    return true;
  }
  stop() {
    if (!this.active) return;
    this.active = false; for (const t of [this.cur, ...this.acc]) t.dispose(); this.quad.material.dispose();
  }
}
