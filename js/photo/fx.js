// Outils communs des effets lumineux et de la fumée : matériau transparent prémultiplié, volumes traversés au lancer de rayon.
import * as THREE from 'three';
import { NodeMaterial } from 'three/webgpu';
import { Fn, float, vec2, vec4, mrt, varyingProperty, max, min, sqrt, abs, select, texture, uniform, exp } from 'three/tsl';
import { NOISE, loadNoise } from '../gfx/fx/plume.js?orig';
import { G } from '../gfx/shared.js';

export const time = uniform(0).onRenderUpdate(() => G.uTime.value);
export const OUT = vec4(2, 2, 2, 1);                      // sommet rejeté hors du champ
export const vary = varyingProperty;

// Ces matériaux ne touchent qu'à la couleur : normale, albédo et mouvement restent ceux du fond (mélange prémultiplié d'un zéro).
export const keep = (m) => { m.mrtNode = mrt({ diffuse: vec4(0), normal: vec4(0), velocity: vec4(0) }); return m; };
export function glow(vertex, fragment, { side = THREE.DoubleSide } = {}) {
  const m = keep(new NodeMaterial());
  Object.assign(m, { transparent: true, depthWrite: false, fog: false, lights: false, side, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, premultipliedAlpha: false });
  m.vertexNode = vertex; m.outputNode = fragment; m.colorNode = vec4(1);
  return m;
}

let tex = null;
export function plumeNoise() { loadNoise(); return tex || (tex = texture(NOISE.value).onRenderUpdate(() => { if (tex.value !== NOISE.value) tex.value = NOISE.value; })); }

// Portion [t0, t1] d'un rayon dans le cylindre |xy| < R, 0 < z < L
export const rayTube = Fn(([o, d, R, L]) => {
  const a = max(d.xy.dot(d.xy), 1e-6), b = o.xy.dot(d.xy), c = o.xy.dot(o.xy).sub(R.mul(R)), q2 = b.mul(b).sub(a.mul(c)), q = sqrt(max(q2, 0)).toVar();
  const iz = select(abs(d.z).lessThan(1e-5), float(1e5), float(1).div(d.z)), z0 = o.z.negate().mul(iz), z1 = L.sub(o.z).mul(iz);
  return select(q2.lessThanEqual(0), vec2(0), vec2(max(max(b.negate().sub(q).div(a), min(z0, z1)), 0), min(b.negate().add(q).div(a), max(z0, z1))));
});
export const veil = (z) => exp(z.mul(0.0011));            // atténuation par l'air ; z : profondeur de vue (négative)
