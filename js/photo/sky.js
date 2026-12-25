// Ciel du mode photoréaliste : même modèle physique que le jeu (js/gfx/atmosphere/model.js), nuages calculés par pixel, disque
// solaire, perspective aérienne, et environnement filtré pour les reflets. Remplace js/world/sky.js.
import * as THREE from 'three';
import { Fn, texture, uniform, float, vec2, vec3, vec4, positionWorld, cameraPosition, normalize, max, min, mix, smoothstep, dot, exp, pow, clamp, abs, sign, sqrt, asin, atan, fract, length, saturate, output } from 'three/tsl';
import { clearTable, skyTable, sunLight, skySH, fogModel, FOG_G } from '../gfx/atmosphere/model.js';
import { G } from '../gfx/shared.js';
import { noise } from './scan.js';
import { bakeClouds } from './clouds.js';
import { uSkyE } from './light.js';
import { uTime } from './material.js';

export const uSunDir = uniform(new THREE.Vector3(0, 1, 0)), uSunCol = uniform(new THREE.Color(1, 1, 1));
const coef = [0, 1, 2, 3].map(() => uniform(new THREE.Vector3())), uSunH = uniform(new THREE.Vector2(1, 0)), uBetaR = uniform(new THREE.Vector3()), uFog = uniform(new THREE.Vector4(1e-4, 220, 0, 1)), uBase = uniform(0);
const uClouds = uniform(new THREE.Vector4(0.2, 0.55, 0, 0));
export let skyTex = null;

const half = (d) => { const o = new Uint16Array((d.length / 3) * 4), h = THREE.DataUtils.toHalfFloat; for (let i = 0, j = 0; i < d.length; i += 3, j += 4) { o[j] = h(d[i]); o[j + 1] = h(d[i + 1]); o[j + 2] = h(d[i + 2]); o[j + 3] = 15360; } return o; };
function table(t) {
  const x = new THREE.DataTexture(half(t.data), t.w, t.h, THREE.RGBAFormat, THREE.HalfFloatType);
  x.wrapS = THREE.RepeatWrapping; x.minFilter = x.magFilter = THREE.LinearFilter; x.needsUpdate = true;
  return x;
}
const TAU = Math.PI * 2;
const tableUV = (d) => { const e = asin(clamp(d.y, -1, 1)).div(Math.PI / 2); return vec2(fract(atan(d.x, d.z).div(TAU).add(1)), sign(e).mul(sqrt(abs(e))).mul(0.5).add(0.5)); };

// Couleur de l'air dans une direction horizontale, et part de lumière diffusée sur une distance
const airColor = (d) => { const l = max(length(d.xz), 1e-4), c = dot(d.xz.div(l), uSunH), hg = float(0.12).div(pow(float(1 + FOG_G * FOG_G).sub(c.mul(2 * FOG_G)), 1.5)); return max(coef[0].add(coef[1].mul(c)).add(coef[2].mul(c.mul(c))).add(coef[3].mul(hg)), vec3(0)); };
const airAmount = (P) => {
  const v = P.sub(cameraPosition), L = length(v), y0 = cameraPosition.y.sub(uBase), y1 = P.y.sub(uBase), H = uFog.y;
  const a = exp(max(y0, -60).negate().div(H)), b = exp(max(y1, -60).negate().div(H)), dens = a.add(b).mul(0.5);
  return vec3(1).sub(exp(uBetaR.add(uFog.x.mul(dens)).mul(L).negate()));
};

const blank = (r, g, b, a) => { const t = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1); t.needsUpdate = true; return t; };
const tClear = texture(blank(90, 140, 220, 255)), tClouds = texture(blank(0, 0, 0, 255));

export function buildSky(env) {
  const th = env.theme, sun = sunLight(th), sh = skySH(th), f = fogModel(th), c = (th.atmosphere && th.atmosphere.clouds) || {};
  G.uSunDir.value.set(...sun.dir); G.uSunColor.value.setRGB(...sun.color); sh.forEach((v, i) => G.uSkySH.value[i].set(...v));
  const a = th.atmosphere || {}; G.uDust.value = a.dust || 0; G.uWind.value.set(0.8, 0.6, a.wind ?? 0.4, 0);
  uSunDir.value.copy(G.uSunDir.value); uSunCol.value.copy(G.uSunColor.value);
  f.coef.forEach((v, i) => coef[i].value.set(...v)); uSunH.value.set(...f.sunH); uBetaR.value.set(...f.betaR); uFog.value.set(f.betaM, f.height, f.near, f.fall);
  uBase.value = env.track.avgY; uClouds.value.set(c.cover ?? 0.2, c.cirrus ?? 0.4, 0, 0);
  uSkyE.value.set(...sh[0].map((v, q) => Math.max(0.01, v * 0.886227 + sh[1][q] * 1.023328)));
  tClear.value = table(clearTable(th));

  // environnement pour les reflets : projection équirectangulaire standard de la table du ciel
  const W = 256, H = 128, t = skyTable(th), d = new Float32Array(W * H * 3), look = (x, y, z, o) => {
    let u = Math.atan2(x, z) / TAU; if (u < 0) u += 1; const e = Math.asin(y) / (Math.PI / 2), v = 0.5 + 0.5 * Math.sign(e) * Math.sqrt(Math.abs(e));
    const i = Math.min(t.w - 1, Math.floor(u * t.w)), j = Math.min(t.h - 1, Math.floor(v * t.h)); for (let q = 0; q < 3; q++) d[o + q] = t.data[(j * t.w + i) * 3 + q];
  };
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {       // convention de three : u = atan(z, x) / 2PI + 0,5 ; v = asin(y) / PI + 0,5
    const el = ((j + 0.5) / H - 0.5) * Math.PI, az = ((i + 0.5) / W - 0.5) * TAU, ce = Math.cos(el); look(Math.cos(az) * ce, Math.sin(el), Math.sin(az) * ce, (j * W + i) * 3);
  }
  skyTex = table({ data: d, w: W, h: H }); skyTex.mapping = THREE.EquirectangularReflectionMapping;
  env.scene.environment = skyTex;

  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
  m.colorNode = Fn(() => {
    const dir = normalize(positionWorld.sub(cameraPosition)).toVar(), col = tClear.sample(tableUV(vec3(dir.x, max(dir.y, 0.0002), dir.z).normalize())).level(0).rgb.toVar();
    // cirrus étirés par le vent d'altitude
    const q = dir.xz.div(max(dir.y, 0.05)), w = noise(q.mul(0.021)).xy.sub(0.5).mul(0.5), ci = noise(q.mul(vec2(0.07, 0.26)).add(w)).b.mul(0.6).add(noise(q.mul(vec2(0.21, 1.3)).add(w.mul(3))).a.mul(0.4));
    const cs = dot(dir, uSunDir), ca = smoothstep(0.5, 0.95, ci).mul(uClouds.y).mul(smoothstep(0.04, 0.35, dir.y)).mul(0.55);
    col.assign(mix(col, uSunCol.mul(pow(max(cs, 0), 6).mul(0.35).add(0.2)).add(col.mul(0.6)), ca));
    // disque solaire et couronne
    col.addAssign(uSunCol.mul(smoothstep(0.99994, 0.999962, cs).mul(900).add(pow(max(cs, 0), 1600).mul(5)).add(pow(max(cs, 0), 220).mul(0.35))));
    const cl = mix(vec4(0, 0, 0, 1), tClouds.sample(vec2(fract(atan(dir.x, dir.z).div(TAU).add(1).add(uTime.mul(2e-6))), sqrt(max(asin(clamp(dir.y, 0, 1)).div(Math.PI / 2), 0)))).level(0), smoothstep(0.004, 0.03, dir.y)), haze = exp(max(dir.y, 0).mul(-9)).mul(0.8);
    col.assign(col.mul(cl.a).add(mix(cl.rgb, airColor(dir).mul(float(1).sub(cl.a)), haze)));
    return min(col, vec3(400));
  })();
  const dome = env.skyMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), m);
  dome.scale.setScalar(6200); dome.frustumCulled = false; dome.renderOrder = -10; dome.name = 'ciel';
  env.group.add(dome);
  env.scene.fogNode = vec4(aerialAt(output.rgb, positionWorld), output.a); env.sun = sun;
}
// Perspective aérienne : extinction propre à chaque couleur.
export const aerialAt = (col, P) => mix(col, airColor(normalize(P.sub(cameraPosition))), saturate(airAmount(P)));
// À appeler une fois le circuit construit : calcule le panorama de nuages.
export async function finishSky(env, renderer, w) {
  const at = (x, y, z) => { const o = new THREE.Vector3(), sh = G.uSkySH.value, f = [1, 1.6, 1.6, 1.6].map((q) => q * 0.282); return o.copy(sh[0]).multiplyScalar(f[0]).addScaledVector(sh[1], f[1] * y).addScaledVector(sh[2], f[2] * z).addScaledVector(sh[3], f[3] * x).max(new THREE.Vector3(0.02, 0.02, 0.02)); };
  if (tClouds.value.isRenderTargetTexture) tClouds.value.renderTarget?.dispose();
  tClouds.value = await bakeClouds(renderer, { cover: uClouds.value.x, sunDir: uSunDir.value, sunColor: uSunCol.value, zenith: at(0, 1, 0), horizon: at(0, -0.3, 0), w, h: w / 4 });
}
export function updateSky(env, camPos) { env.skyMesh.position.copy(camPos); env.skyMesh.updateMatrixWorld(); }
