// Orage (theme.atmosphere.storm) : éclairs lointains. Un ruban lumineux et un embrasement local des nuages,
// plus une brève hausse de la lumière du ciel hors VR. Au plus deux impulsions par éclair, espacés de 5 s ou davantage.
import * as THREE from 'three';
import { mulberry32 } from '../../util.js';
import { T } from '../tier.js';
import { G } from '../shared.js';
import { uFlash } from './dome.js';

// Tracé ramifié dans le plan (angle, hauteur), déposé sur la sphère céleste.
function boltGeometry(seed) {
  const rnd = mulberry32(seed), pos = [], idx = [], k = [];
  const trunk = []; { let x = 0; for (let i = 0; i <= 30; i++) { x += (rnd() - 0.5) * 0.022; trunk.push([x, 0.36 - (0.36 * i) / 30]); } }
  const strip = (pts, w, b) => {
    const o = pos.length / 3;
    pts.forEach(([x, y], i) => {
      for (const s of [-1, 1]) { const q = x + s * w, c = Math.cos(y); pos.push(Math.sin(q) * c * 100, Math.sin(y) * 100, Math.cos(q) * c * 100); k.push(s, b); }
      if (i) { const a = o + (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    });
  };
  strip(trunk, 0.0042, 1);
  for (let b = 0; b < 5; b++) {
    const i = 4 + Math.floor(rnd() * 18), dir = rnd() < 0.5 ? -1 : 1, p = [trunk[i].slice()];
    for (let j = 0; j < 9; j++) { const q = p[p.length - 1]; p.push([q[0] + dir * (0.006 + rnd() * 0.013), Math.max(0.01, q[1] - 0.004 - rnd() * 0.02)]); }
    strip(p, 0.0024, 0.4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aK', new THREE.Float32BufferAttribute(k, 2)); g.setIndex(idx);
  return g;
}

export class Storm {
  constructor(group) {
    this.next = 3; this.age = 9; this.sh0 = G.uSkySH.value[0].clone();
    this.uK = { value: 0 };
    this.mesh = new THREE.Mesh(boltGeometry(3), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uK: this.uK },
      vertexShader: 'attribute vec2 aK; varying vec2 vK; void main() { vK = aK; vec4 p = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0); gl_Position = p.xyww; }',
      fragmentShader: `uniform float uK; varying vec2 vK; void main() { float c = 1.0 - abs(vK.x); gl_FragColor = vec4((vec3(1.0) * pow(c, 3.0) * 3.0 + vec3(0.45, 0.6, 1.0) * c * 0.8) * vK.y * uK, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = -7; this.mesh.visible = false; this.mesh.name = 'eclair';
    group.add(this.mesh);
  }
  update(dt) {
    this.age += dt; this.next -= dt;
    if (this.next <= 0) {
      this.next = 5 + Math.random() * 9; this.age = 0;
      const az = Math.random() * 6.2832;
      this.mesh.rotation.y = az; this.mesh.scale.x = Math.random() < 0.5 ? 1 : -1;
      uFlash.value.set(Math.sin(az) * 0.96, 0.28, Math.cos(az) * 0.96, 0);
    }
    const a = this.age, k = a > 1.2 ? 0 : Math.exp(-a * 9) + 0.7 * Math.exp(-((a - 0.34) ** 2) * 160) * (a > 0.2 ? 1 : 0);
    this.uK.value = k * 9; this.mesh.visible = k > 0.02; uFlash.value.w = k * 1.6;
    if (!T.xr) G.uSkySH.value[0].copy(this.sh0).multiplyScalar(1 + k * 0.35);
  }
}
