// Remplace js/gfx/fx/surface.js : carrosseries des glisseurs, des pilotes et des machines. Même planche de détails (attribut aSurf :
// rugosité, métal, émission, usure), lue par un matériau physique avec vernis, rayures fines, poussière et métal chauffé.
import * as THREE from 'three';
import { attribute, vertexColor, uv, float, vec2, vec3, texture, uniform, mix, smoothstep, clamp, max, normalMap, normalWorldGeometry, positionLocal, abs, select } from 'three/tsl';
import { loadFx, updateProbe, mobileMaterial } from '../../gfx/fx/surface.js?orig';
import { make } from '../material.js';
import { noise } from '../scan.js';
export { loadFx, updateProbe, mobileMaterial };

const flat = (r, g, b) => { const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1); t.needsUpdate = true; return t; };
const sheet = { alb: texture(flat(128, 128, 128)), nrm: texture(flat(128, 128, 128)), orm: texture(flat(255, 128, 0)) };
let asked = false;
function loadSheet() {
  if (asked) return; asked = true;
  for (const [k, f] of [['alb', 'pod_albedo'], ['nrm', 'pod_normal'], ['orm', 'pod_orm']]) loadFx(f, 4096, (src) => {
    const t = new THREE.Texture(src);
    t.wrapS = THREE.RepeatWrapping; t.flipY = false; t.anisotropy = 16; t.needsUpdate = true;
    sheet[k].value = t;
  });
}

export function surfaceMaterial(params = {}) {
  loadSheet();
  const m = make({ vertexColors: true, roughness: 0.5, metalness: 0, probe: !params.instanceGI, clearcoat: 1, clearcoatRoughness: 0.06, ...params, layer: undefined });
  const heat = { value: 0 }, uHeat = uniform(0).onObjectUpdate(() => heat.value);
  m.userData.heat = heat;
  const S = attribute('aSurf', 'vec4').toVarying(), T = uv(), vc = vertexColor().rgb, alb = sheet.alb.sample(T).rgb.mul(2), orm = sheet.orm.sample(T), nrm = sheet.nrm.sample(T);
  // rayures et salissures dans le repère de l'objet : elles suivent la pièce
  const L = positionLocal, g1 = noise(L.zy.mul(0.31)), g2 = noise(L.xz.mul(1.7)), fine = noise(T.mul(vec2(37, 5)));
  const chip = max(orm.b, smoothstep(0.6, 0.72, S.w.mul(nrm.b.mul(0.7).add(0.25).add(g2.b.sub(0.5).mul(0.35))))).mul(float(1).sub(S.y)).toVar();
  const painted = smoothstep(0.62, 0.5, S.x).mul(float(1).sub(S.y));
  const dust = smoothstep(0.35, 0.95, normalWorldGeometry.y.mul(0.55).add(g1.g.mul(0.75))).mul(0.5).add(smoothstep(0.45, 0.85, g1.b).mul(0.18)).mul(float(1).sub(S.z)).toVar();
  const base = mix(vc.mul(alb), vec3(0.42, 0.4, 0.37), chip).mul(mix(float(1), orm.r, 0.8)).mul(mix(0.86, 1.08, g2.r));
  m.colorNode = mix(base, vec3(0.42, 0.27, 0.16), dust.mul(0.62));
  m.roughnessNode = clamp(mix(mix(S.x.mul(orm.g).mul(2).add(fine.a.sub(0.5).mul(0.16)), float(0.38), chip), float(0.88), dust), 0.05, 1);
  m.metalnessNode = max(S.y, chip.mul(0.92)).mul(float(1).sub(dust.mul(0.8)));
  m.normalNode = normalMap(vec3(nrm.xy, 1), 1.1);
  const h = max(0, S.z.mul(2).sub(1)).mul(uHeat).mul(vc.r).mul(orm.r.mul(0.4).add(0.6));
  m.emissiveNode = select(S.z.lessThan(0.5), vc.mul(alb).mul(S.z).mul(24), vec3(2.6, h.mul(0.85), h.mul(h).mul(0.22)).mul(h).mul(h));
  if (m.clearcoatNode !== undefined && params.clearcoat !== 0) { m.clearcoatNode = painted.mul(float(1).sub(chip)).mul(float(1).sub(dust)).mul(orm.r).mul(0.9); m.clearcoatRoughnessNode = float(0.05).add(abs(fine.b.sub(0.5)).mul(0.16)); }
  return m;
}
