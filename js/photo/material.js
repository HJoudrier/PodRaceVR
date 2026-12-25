// Fabrique de matériaux photoréalistes : traduit les appels du jeu (toon, pbr, geoMat, rockMaterial...) en matériaux physiques TSL
// nourris de surfaces scannées. Les couleurs du circuit ne font que teinter les scans, elles ne les remplacent pas.
import * as THREE from 'three';
import { Fn, attribute, vertexColor, uniform, texture, uv, float, vec2, vec3, positionWorld, cameraPosition, normalWorldGeometry, positionLocal, normalLocal, smoothstep, mix, abs, max, min, clamp, step, sin, cos, normalize, instanceColor, materialColor, faceDirection, saturate } from 'three/tsl';
import { G } from '../gfx/shared.js';
import { T } from '../gfx/tier.js';
import { Standard, Physical, makeProbe } from './light.js';
import { scan, pickLayer, noise, toView, lum, noiseAt } from './scan.js';
import { params } from './assets.js';

export const uTime = uniform(0).onRenderUpdate(() => G.uTime.value);
export const uWind = uniform(G.uWind.value);
// couche du jeu -> matière scannée
const SCAN = {
  sand: 'sol', sandRipple: 'sol', gravel: 'sol', mud: 'sol', rockStrata: 'falaise', cliff: 'falaise', rock: 'roche', clay: 'adobe', concrete: 'beton',
  metal: 'tole', metalPainted: 'tole', metalRusty: 'rouille',
};
const OWN = new Set(['layer', 'layer2', 'blend', 'uvScale', 'mapping', 'normalK', 'tint', 'topBias', 'lightmap', 'instanceGI', 'probe', 'wind', 'foliage', 'translucency', 'sss', 'sssColor', 'wear', 'dirt', 'moss',
  'curvature', 'emissiveK', 'weather', 'hooks', 'auto', 'map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']);

export function make(p = {}, { strata = null } = {}) {
  const std = {};
  for (const k of Object.keys(p)) if (!OWN.has(k) && p[k] !== undefined) std[k] = p[k];
  if (!std.clearcoat) { delete std.clearcoat; delete std.clearcoatRoughness; }
  const m = new (std.clearcoat ? Physical : Standard)({ metalness: 0, roughness: 0.85, ...std });
  if (p.probe) m.userData.probe = makeProbe();
  m.useGI(p.lightmap ? 'map' : p.instanceGI ? 'instance' : p.probe ? 'probe' : null, m.userData.probe);
  const kind = SCAN[p.layer];
  if (p.map && p.lightmap && p.layer) road(m, p.map);
  else if (p.map) m.colorNode = texture(p.map);
  else if (kind === 'sol') ground(m, p);
  else if (kind === 'falaise' || kind === 'roche' || strata) cliff(m, kind);
  else if (kind) hard(m, kind, p);
  return m;
}

const P = positionWorld, N = normalWorldGeometry;
const big = noise(P.xz.mul(1 / 310)).toVar(), mid = noise(P.xz.mul(1 / 47)).toVar();     // variations à 300 m et 50 m
const apply = (m, s, color, rough = null) => {
  m.colorNode = color; m.normalNode = toView(s.normal); m.roughnessNode = clamp(rough ?? s.rough, 0.04, 1); m.aoNode = s.ao;
  return m;
};
// le sable sec est mat : sans ce plancher, il blanchit à contre-jour comme du sable mouillé
const dry = (r, k = 0.93) => max(r, float(k));
const tinted = (s, id, c, k) => { const mean = params.mean.element(id.toInt()); return s.color.mul(mix(vec3(1), c.div(max(lum(c), 0.02)).mul(lum(mean)).div(mean), k)); };

// Rides de vent dans le sable meuble : pente et creux analytiques, effacés au loin.
const ripples = (amount, dist) => {
  const w = noise(P.xz.mul(1 / 420)).xy.sub(0.5).mul(4.5), ph = P.x.mul(0.86).add(P.z.mul(0.5)).add(w.x.mul(1.6)).mul(13).add(mid.b.mul(5)).add(w.y);
  const k = amount.mul(smoothstep(70, 15, dist)), s = sin(ph), g = cos(ph).add(cos(ph.mul(2).add(0.8)).mul(0.35));
  return { slope: vec3(0.86, 0, 0.5).mul(g.mul(k).mul(-0.26)), hollow: s.mul(k).mul(0.09) };
};

// Sol du désert : sable, plaques de gravier, croûtes craquelées dans les creux, roche affleurante sur les pentes.
function ground(m, p) {
  const vc = p.vertexColors ? vertexColor().rgb : materialColor.rgb;
  const steep = smoothstep(0.86, 0.68, N.y.add(mid.g.sub(0.5).mul(0.16)));
  const grav = smoothstep(0.52, 0.72, mid.r.mul(0.6).add(big.g.mul(0.5))), crust = smoothstep(0.62, 0.78, big.b.mul(0.75).add(mid.b.mul(0.35))).mul(float(1).sub(grav));
  const id = pickLayer([['roche', steep.mul(0.95)], ['gravier', max(steep, grav.mul(0.8))], ['craquele', max(max(steep, grav.mul(0.8)), crust.mul(0.85))], ['sable', 1]]);
  const s = scan({ id }), loose = float(1).sub(max(max(steep, grav), crust)), r = ripples(loose.mul(smoothstep(0.35, 0.6, big.r)), s.dist);
  s.normal = normalize(s.normal.add(r.slope));
  const c = mix(tinted(s, id, mix(vc, vec3(0.30, 0.19, 0.115), 0.5), 0.6), s.color, 0.2).mul(mix(0.8, 1.22, big.a.mul(0.6).add(mid.a.mul(0.4)))).mul(r.hollow.add(1));
  return apply(m, s, c.mul(1.25), dry(s.rough));
}

// Parois et arches : roche stratifiée ; le sable du sol coiffe les replats et se dépose dans les creux du relief.
function cliff(m, kind) {
  const top = smoothstep(0.55, 0.82, N.y.add(mid.g.sub(0.5).mul(0.3)));
  const id = pickLayer([['sable', top], ['roche', max(top, smoothstep(0.55, 0.75, big.g.mul(0.7).add(mid.r.mul(0.3))).mul(kind === 'roche' ? 0.9 : 0.35))], ['falaise', 1]]);
  const s = scan({ id, bump: 1.15 });
  // bancs clairs et sombres à grande échelle, coulures verticales de patine
  const y = P.y.add(noise(P.xz.mul(1 / 140)).r.mul(9)), band = noise(vec2(y.mul(0.021), 0.37)).g.mul(0.62).add(noise(vec2(y.mul(0.09), 0.71)).b.mul(0.38));
  const run = noise(vec2(P.x.add(P.z).mul(0.06), P.y.mul(0.006))).a, wall = float(1).sub(top);
  const dust = smoothstep(0.25, 0.7, s.normal.y).mul(0.55).mul(wall);
  const ochre = mix(s.color, vec3(lum(s.color)).mul(vec3(1.5, 0.93, 0.6)), 0.55);
  let c = ochre.mul(mix(float(1), mix(0.62, 1.5, band), wall)).mul(mix(float(1), mix(1.12, 0.66, smoothstep(0.52, 0.86, run)), wall));
  c = mix(c, vec3(0.42, 0.235, 0.12), dust.add(smoothstep(6, -1, P.y.sub(big.r.mul(4))).mul(wall).mul(0.18)));
  // le sable des replats est déjà clair : seule la roche est relevée
  return apply(m, s, mix(c.mul(1.75), tinted(s, id, vec3(0.30, 0.18, 0.1), 0.7).mul(1.05), top), mix(s.rough.mul(mix(0.92, 1.05, dust)), dry(s.rough), top));
}

// Maçonnerie et métal : la teinte du jeu est conservée, l'usure, les coulures et la poussière viennent des scans.
function hard(m, kind, p) {
  const metal = kind === 'tole' || kind === 'rouille', vc = p.vertexColors ? vertexColor().rgb : p.instanced ? instanceColor.rgb : materialColor.rgb;
  const wear = smoothstep(0.62, 0.8, noise(P.xz.add(P.y).mul(0.13)).r.mul(0.7).add(noise(P.zy.mul(0.9)).g.mul(0.3))).mul(kind === 'rouille' ? 1 : 0.7);
  const id = pickLayer(metal ? [['rouille', kind === 'rouille' ? float(0.85) : wear], ['tole', 1]] : kind === 'adobe' ? [['terre', 0.75], ['beton', 1]] : [['terre', wear.mul(0.4)], ['beton', 1]]);
  const s = scan({ id, relief: false, bump: 0.9 }), mean = params.mean.element(id.toInt()), detail = lum(s.color).div(max(lum(mean), 0.01));
  const rust = metal ? step(6.5, id) : float(0), dust = smoothstep(0.35, 0.95, s.normal.y).mul(0.5).add(smoothstep(3.5, 0, P.y).mul(0.12));
  let c = mix(vc.mul(mix(0.55, 1.25, saturate(detail.mul(0.6)))), s.color, metal ? rust.mul(0.85) : float(0.25));
  c = mix(c, vec3(0.36, 0.21, 0.115), dust);
  apply(m, s, c, metal ? mix(mix(float(0.38), s.rough, 0.6), float(0.9), max(dust, rust.mul(0.7))) : s.rough);
  if (metal) m.metalnessNode = float(p.metalness ?? 0.3).mul(float(1).sub(max(dust, rust)));
  return m;
}

// Piste : sable tassé, ornières lisses, gravier rejeté sur les bords, bordures peintes gardées de la texture du jeu.
function road(m, map) {
  const u = uv(), mark = texture(map, u), e = min(u.x, float(1).sub(u.x)), wob = mid.r.sub(0.5).mul(0.05);
  const x = u.x.add(wob), rut = clamp(smoothstep(0.1, 0.02, abs(x.sub(0.32))).add(smoothstep(0.1, 0.02, abs(x.sub(0.68)))), 0, 1);
  const kerb = smoothstep(0.046, 0.041, e), side = smoothstep(0.2, 0.06, e.add(wob));
  const id = pickLayer([['gravier', max(side.mul(0.6), smoothstep(0.6, 0.8, mid.g).mul(0.5)).mul(float(1).sub(rut.mul(0.6)))], ['sable', 1]]);
  const s = scan({ id, bump: mix(float(1), float(0.55), rut) }), r = ripples(float(1).sub(rut).mul(0.32).mul(smoothstep(0.4, 0.65, big.g)), s.dist);
  s.normal = normalize(s.normal.add(r.slope));
  // stries longues laissées par le souffle des glisseurs
  const streak = noise(vec2(u.x.mul(5), u.y.mul(0.07))).b.mul(0.6).add(noise(vec2(u.x.mul(19), u.y.mul(0.05))).r.mul(0.4));
  let c = tinted(s, id, vec3(0.30, 0.19, 0.115), 0.7).mul(mix(0.84, 1.18, big.a.mul(0.5).add(streak.mul(0.5)))).mul(mix(float(1), float(0.72), rut.mul(0.8))).mul(r.hollow.add(1)).mul(1.2);
  // bordures : peinture écaillée sur béton
  const worn = smoothstep(0.35, 0.75, s.height.mul(0.55).add(mid.b.mul(0.55))), paint = mark.rgb.mul(0.62).mul(mix(0.75, 1.1, s.height));
  const kk = kerb.mul(mix(float(1), float(0.22), worn));
  c = mix(c, paint, kk);
  return apply(m, s, c, mix(dry(s.rough.mul(mix(float(1), float(0.86), rut)), 0.84), float(0.62), kk));
}

// --- végétation et toiles
export function windSway(m, sway = 1) {
  const a = attribute('aWind', 'vec3'), h = max(positionLocal.y, 0), t = uTime, k = uWind.z.mul(sway);
  const br = a.y.mul(k).mul(0.02).mul(sin(t.mul(2.6).add(a.x.mul(6.283))));
  m.positionNode = positionLocal.add(vec3(uWind.x, 0, uWind.y).mul(h.mul(h).mul(k).mul(0.035).add(br)));
  return m;
}
export function cloth(m) {
  const a = attribute('aWind', 'vec3'), cw = uTime.mul(5.5).sub(a.y.mul(7)).add(a.x.mul(6.283)), ca = a.y.mul(uWind.z.add(0.35));
  m.positionNode = positionLocal.add(normalLocal.mul(sin(cw).mul(ca).mul(0.45))).add(vec3(0, sin(cw.mul(0.6)).mul(ca).mul(0.12), 0));
  const weave = sin(P.x.add(P.z).mul(260)).mul(sin(P.y.mul(260))).mul(smoothstep(9, 3, P.distance(cameraPosition))).mul(0.06);
  m.colorNode = vertexColor().rgb.mul(mix(0.72, 1.06, noise(P.xz.add(P.y).mul(0.11)).r)).mul(weave.add(1));
  m.roughnessNode = float(0.92);
  m.normalNode = toView(normalize(N.add(vec3(0, 0.35, 0).add(N.zyx.mul(vec3(0.6, 0, -0.6))).mul(cos(cw).mul(ca))))).mul(faceDirection);
  return m;
}
export { T, noiseAt, Fn };
