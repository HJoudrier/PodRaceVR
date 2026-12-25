// Décalcomanies calculées : brûlures, impacts, fissures, huile, éraflures, marquages. Mêmes attributs que js/gfx/materials/decals.js.
import { attribute, float, vec2, vec3, vec4, positionGeometry, varying, select, smoothstep, abs, max, min, clamp, length, atan, mix, step, fract, mrt, diffuseColor } from 'three/tsl';
import { Standard } from './light.js';
import { uTime } from './material.js';
import { noise } from './scan.js';

// ordre des genres : brulure, impact, fissure, huile, eraflure, fleche, bande, poussiere
export function decal(p) {
  const m = new Standard({ roughness: 1, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }).useGI('instance');
  const D = attribute('aDec', 'vec4'), kind = varying(D.x), op = varying(D.w.mul(clamp(D.y.add(D.z).sub(uTime).div(2.5), 0, 1))), sd = varying(fract(D.y.mul(7.13))), q = varying(positionGeometry.xz.mul(2)), r = length(q), a = atan(q.y, q.x);
  const n = noise(q.mul(0.11).add(sd)), f = noise(q.mul(0.45).add(sd.mul(3))), is = (k) => abs(kind.sub(k)).lessThan(0.5), edge = smoothstep(1, 0.75, max(abs(q.x), abs(q.y)));
  const ray = noise(vec2(a.mul(0.55), sd)).b, soot = smoothstep(1, 0.15, r.add(n.r.sub(0.5).mul(0.7)).add(ray.sub(0.5).mul(0.5))), crack = smoothstep(0.045, 0.012, abs(n.g.sub(0.5))).mul(smoothstep(0.95, 0.3, r));
  const dirt = f.b.mul(0.7).add(0.4), arrow = step(abs(q.x), min(select(q.y.lessThan(0), q.y.add(1).mul(0.8), float(0.22)), 0.8)).mul(smoothstep(0.75, 0.45, f.r));
  const alpha = select(is(0), soot.mul(0.85), select(is(1), smoothstep(0.75, 0.35, r.add(f.g.sub(0.5).mul(0.5))).mul(0.8), select(is(2), crack.mul(0.85), select(is(3), smoothstep(0.85, 0.6, r.add(n.b.sub(0.5).mul(0.9))).mul(0.75),
    select(is(4), smoothstep(0.62, 0.8, noise(vec2(q.x.mul(0.6), q.y.mul(0.03)).add(sd)).a).mul(edge).mul(0.7), select(is(5), arrow, select(is(6), smoothstep(0.75, 0.5, f.r).mul(edge), smoothstep(1, 0.2, r.add(n.r.sub(0.5))).mul(0.5))))))));
  const col = select(is(3), vec3(0.012, 0.01, 0.009), select(is(5).or(is(6)), vec3(0.62, 0.58, 0.5), select(is(7), vec3(0.42, 0.26, 0.15), mix(vec3(0.02, 0.016, 0.013), vec3(0.09, 0.06, 0.04), smoothstep(0.2, 0.9, r)))));
  m.colorNode = vec4(col.mul(dirt), alpha.mul(op)); m.roughnessNode = select(is(3), float(0.12), float(0.92));
  m.mrtNode = mrt({ diffuse: vec4(diffuseColor.rgb, 0), normal: vec4(0), velocity: vec4(0) });
  return m;
}
