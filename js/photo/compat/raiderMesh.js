// Remplace js/gfx/fx/raiderMesh.js : même géométrie, matériau physique et animation en TSL.
import { Fn, attribute, float, vec3, vec4, uniform, positionGeometry, cameraViewMatrix, cameraProjectionMatrix, max, exp, normalize, cross, mix, smoothstep, abs } from 'three/tsl';
import { makeBolts as base } from '../../gfx/fx/raiderMesh.js?orig';
import { surfaceMaterial } from './surface.js';
import { raiderPose } from '../crowd.js';
import { glow, vary } from '../fx.js';
export { raiderGeometry } from '../../gfx/fx/raiderMesh.js?orig';

export function raiderMaterial() {
  const m = surfaceMaterial({ probe: false, instanceGI: true, clearcoat: 0 });
  m.positionNode = raiderPose({ FIX: 0, GUN: 1, HEAD: 3, ROBE: 4, FLAG: 5, DECK: 1.5 });
  return m;
}
export function makeBolts(max_) {
  const B = base(max_), col = uniform(B.mesh.material.uniforms.uCol.value), vQ = vary('vec2', 'vBQ'), vA = vary('float', 'vBA');
  B.mesh.material.dispose();
  const vertex = Fn(() => {
    const P = attribute('iP', 'vec3'), V = attribute('iV', 'vec3'), q = positionGeometry, a = cameraViewMatrix.mul(vec4(P.sub(V.mul(6.5)), 1)).xyz.toVar(), b = cameraViewMatrix.mul(vec4(P.add(V.mul(1.2)), 1)).xyz.toVar();
    const c = mix(a, b, q.y), n = normalize(cross(b.sub(a), c)), w = max(0.42, c.z.mul(-0.0035));
    vQ.assign(q.xy); vA.assign(exp(c.z.mul(0.0016)).mul(0.42).div(w));
    return cameraProjectionMatrix.mul(vec4(c.add(n.mul(q.x).mul(w)).add(normalize(vec3(b.xy.sub(a.xy), 0).add(1e-5)).mul(q.y.sub(0.5)).mul(w)), 1));
  })();
  const fragment = Fn(() => {
    const v = abs(vQ.x), v2 = v.mul(v), head = smoothstep(0, 0.75, vQ.y).mul(smoothstep(1, 0.9, vQ.y));
    return vec4(vec3(1, 0.86, 0.72).mul(exp(v2.mul(-70))).mul(26).add(col.mul(exp(v2.mul(-9))).mul(3.4).mul(float(1).sub(v))).mul(head).mul(vA), 0);
  })();
  B.mesh.material = glow(vertex, fragment);
  return B;
}
