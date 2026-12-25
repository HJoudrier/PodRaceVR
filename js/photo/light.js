// Lumière des matériaux photoréalistes : base précalculée du circuit (ciel occulté, soleil rebondi, visibilité lointaine du soleil),
// reflets du ciel occultés par cette même base. Le calcul en direct autour du joueur est dans post.js.
import * as THREE from 'three';
import { EnvironmentNode } from 'three/webgpu';
import { Fn, texture, attribute, uniform, uniformArray, float, vec3, vec4, normalWorld, positionWorld, cameraPosition, max, clamp, smoothstep, mix, dot, PI, mrt, diffuseColor, normalView, roughness, metalness, output, velocity, varying, vec2, abs, select, normalize } from 'three/tsl';
import { G } from '../gfx/shared.js';
import { lum } from './scan.js';

const white = new THREE.DataTexture(new Uint8Array([120, 120, 120, 255]), 1, 1); white.needsUpdate = true;
export const lightMap = texture(white), lightScale = uniform(4), uNear = uniform(260);   // portée des ombres en direct (m)
export const uSkyE = uniform(new THREE.Vector3(1, 1, 1));       // éclairement du ciel dégagé : sert à occulter les reflets

// À appeler après bake.load() : la carte est recopiée sans ses niveaux (three/webgpu les recalculerait en mélangeant les morceaux).
export function useBake() {
  const src = G.uLightMap.value, im = src.image;
  if (lightMap.value !== white) lightMap.value.dispose();
  const t = new THREE.DataTexture(im.data, im.width, im.height);
  t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  lightMap.value = t; lightScale.value = G.uLightMapScale.value;
}

export const makeProbe = () => { const sh = G.uSkySH.value.slice(0, 4).map((v) => v.clone()); return { sh, sun: { value: 1 } }; };

// kind : 'map' (attribut lmuv), 'instance' (attribut aGI), 'probe' (objet mobile), sinon ciel dégagé.
function sources(kind, probe, back) {
  const N = normalWorld;
  if (kind === 'map') { const t = lightMap.sample(attribute('lmuv', 'vec2')).toVar(); return { E: t.rgb.mul(t.rgb).mul(lightScale), sun: t.a }; }
  if (kind === 'instance') { const g = varying(attribute('aGI', 'vec4')); return { E: g.rgb.mul(N.y.mul(0.28).add(0.86)), sun: g.a }; }
  if (kind === 'probe') {
    const c = uniformArray(probe.sh, 'vec3'), s = uniform(1).onRenderUpdate(() => probe.sun.value);
    return { E: max(c.element(0).mul(0.886227).add(c.element(1).mul(N.y).add(c.element(2).mul(N.z)).add(c.element(3).mul(N.x)).mul(1.023328)), vec3(0)), sun: s };
  }
  return null;
}

class SkyLight extends EnvironmentNode {
  static get type() { return 'SkyLight'; }
  constructor(env, E) { super(env); this.E = E; }
  setup(builder) {
    // seuls les reflets sont gardés : la lumière diffuse du ciel est déjà dans la base précalculée
    const c = builder.context, irr = c.irradiance, rad = c.radiance;
    c.irradiance = vec3(0).toVar(); c.radiance = vec3(0).toVar();
    super.setup(builder);
    const r = c.radiance;
    c.irradiance = irr; c.radiance = rad;
    rad.addAssign(r.mul(clamp(lum(this.E).div(max(lum(uSkyE), 1e-3)).mul(1.25), 0.02, 1)));
  }
}

// Ajoute la lumière du jeu à une classe de matériau de three.
const lit = (Base) => class extends Base {
  constructor(p) { super(p); this.gi = null; this.probe = null; }
  useGI(kind, probe = null) {
    this.probe = probe; const s = this.gi = sources(kind, probe);
    if (!s) return this;
    this.lightMapNode = s.E;
    const far = smoothstep(uNear.mul(0.8), uNear, positionWorld.distance(cameraPosition));
    // un objet mobile garde l'ombre calculée en direct ; la base ne prend le relais qu'au-delà de sa portée
    // décor fixe : ce que le précalcul sait toujours à l'ombre le reste (le soleil filtrait au pied des parois, plus fin que la tolérance des ombres)
    const never = kind === 'probe' ? float(1) : smoothstep(0, 0.12, s.sun);
    this.receivedShadowNode = Fn(([sh]) => mix(sh.mul(never), s.sun, far));
    // canal « part de lumière indirecte » : c'est elle seule que l'occlusion ambiante de post.js doit assombrir
    this.mrtNode = mrt({ diffuse: vec4(diffuseColor.rgb.mul(float(1).sub(metalness)), clamp(lum(s.E.mul(diffuseColor.rgb)).div(PI).div(max(lum(output.rgb), 1e-4)), 0, 1)) });
    return this;
  }
  setupEnvironment(b) { const e = super.setupEnvironment(b) || (b.environmentNode ?? null); return this.gi && e ? new SkyLight(e.envNode ?? e, this.gi.E) : e; }
};
export const Standard = lit(THREE.MeshStandardNodeMaterial), Physical = lit(THREE.MeshPhysicalNodeMaterial);

// Normale de vue sur deux composantes (projection octaédrique)
export const encodeNormal = (n) => { const p = n.xy.div(abs(n.x).add(abs(n.y)).add(abs(n.z))); return select(n.z.lessThan(0), vec2(float(1).sub(abs(p.y)).mul(select(p.x.lessThan(0), -1, 1)), float(1).sub(abs(p.x)).mul(select(p.y.lessThan(0), -1, 1))), p); };
export const decodeNormal = (e) => { const z = float(1).sub(abs(e.x)).sub(abs(e.y)), t = max(z.negate(), 0); return normalize(vec3(e.x.add(select(e.x.lessThan(0), t, t.negate())), e.y.add(select(e.y.lessThan(0), t, t.negate())), z)); };

// Sorties de la passe de scène (voir post.js) : quatre cibles, la limite de WebGPU pour ces formats
export const sceneMRT = () => mrt({ output, diffuse: vec4(diffuseColor.rgb, 0), normal: vec4(encodeNormal(normalView), roughness, metalness), velocity });
