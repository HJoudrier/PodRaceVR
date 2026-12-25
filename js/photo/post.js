// Chaîne d'image : scène (couleur, albédo, normale + surface, mouvement) -> rebonds et occlusion en direct (SSGI) -> reflets (SSR) ->
// lissage temporel -> profondeur de champ -> flou de vitesse -> halo -> exposition, courbe AgX, étalonnage, grain, vignette.
import * as THREE from 'three';
import { RenderPipeline, BlendMode, MaterialBlending } from 'three/webgpu';
import { Fn, pass, sample, texture, float, vec2, vec3, vec4, uniform, uv, screenCoordinate, screenSize, mix, min, pow, dot, normalize, smoothstep, length, clamp, renderOutput, interleavedGradientNoise, Loop, convertToTexture, saturate, getViewPosition, saturation } from 'three/tsl';
import { ssgi } from 'three/addons/tsl/display/SSGINode.js';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { dof } from 'three/addons/tsl/display/DepthOfFieldNode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { sharpen } from 'three/addons/tsl/display/SharpenNode.js';
import { sceneMRT, decodeNormal } from './light.js';
import { uFrame, lum } from './scan.js';

const blankTex = new THREE.DataTexture(new Uint8Array(4), 1, 1); blankTex.needsUpdate = true;
// tier : { gi, slices, steps, ssr, dof, scale }
export function buildPost(renderer, scene, camera, tier) {
  const u = { exposure: uniform(1), blur: uniform(0), center: uniform(new THREE.Vector2(0.5, 0.5)), mask: uniform(new THREE.Vector2(0.1, 0.45)), focus: uniform(20), aperture: uniform(0), vignette: uniform(0.35), flash: uniform(new THREE.Vector4(0, 0, 0, 0)), warm: uniform(new THREE.Vector3(1, 1, 1)) };
  const sp = pass(scene, camera, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  const targets = sceneMRT(), over = new BlendMode(MaterialBlending);
  for (const n of ['diffuse', 'normal', 'velocity']) targets.setBlendMode(n, over);   // un objet transparent y écrit zéro : le fond reste
  sp.setMRT(targets);
  sp.getTexture('diffuse').type = THREE.UnsignedByteType;
  const col = sp.getTextureNode('output'), alb = sp.getTextureNode('diffuse'), nrm = sp.getTextureNode('normal'), vel = sp.getTextureNode('velocity'), depth = sp.getTextureNode('depth');
  const normal = sample((q) => vec4(decodeNormal(nrm.sample(q).xy), 1));
  let c = col.rgb;
  const debug = { col, alb: vec4(alb.rgb, 1), ind: vec4(vec3(alb.a), 1), nrm: vec4(normal.rgb.mul(0.5).add(0.5), 1), surf: vec4(nrm.z, nrm.w, 0, 1), vel: vec4(vel.xy.mul(20).add(0.5), 0, 1) };
  if (tier.gi) {
    const g = ssgi(col, depth, normal, camera);
    g.sliceCount.value = tier.slices; g.stepCount.value = tier.steps; g.giIntensity.value = 1.6; g.aoIntensity.value = 1.25; g.radius.value = 7; g.thickness.value = 1.4; g.expFactor.value = 1.8;
const aoT = g.getAONode ? g.getAONode() : null, giT = g.getGINode ? g.getGINode() : g;
    // le bruit du tirage se compense sur 3 x 3 pixels voisins : on les moyenne quand ils sont sur la même surface (profondeur et normale)
    const soft = convertToTexture(Fn(() => {
      const q = uv(), px = vec2(1).div(screenSize), far = float(1).sub(depth.sample(q).r).max(1e-7), n0 = normal.sample(q).rgb, sum = vec4(0).toVar(), W = float(0).toVar();
      for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) {
        const p = q.add(px.mul(vec2(x, y))), t = giT.sample(p), same = smoothstep(0.08, 0.02, float(1).sub(depth.sample(p).r).div(far).sub(1).abs()), w = same.mul(smoothstep(0.6, 0.95, dot(normal.sample(p).rgb, n0))).add(1e-4);
        sum.addAssign(vec4(t.rgb, aoT ? aoT.sample(p).r : t.a).mul(w)); W.addAssign(w);
      }
      return sum.div(W);
    })());
    const ao = soft.a, gi = soft;
    // l'occlusion n'assombrit que la part indirecte ; le rebond apporte ce que la base précalculée, plus large, ne voit pas
    c = c.mul(float(1).sub(alb.a.mul(float(1).sub(ao)))).add(alb.rgb.mul(gi.rgb));
    debug.ao = vec4(vec3(ao), 1); debug.gi = vec4(gi.rgb, 1);
  }
  if (tier.ssr) {
    const hit = convertToTexture(vec4(c, 1)), rough = nrm.z, metal = nrm.w;
    const s = ssr(hit, depth, normal, { camera, roughnessNode: rough, metalnessNode: metal, reflectNonMetals: true });
    s.maxDistance.value = 60; s.thickness.value = 0.6; s.quality.value = 0.4; s.resolutionScale = 0.5;
    const V = normalize(getViewPosition(uv(), depth.r, uniform(camera.projectionMatrixInverse))).negate(), NV = saturate(dot(normal.rgb, V)), F = mix(vec3(0.04), alb.rgb, metal).add(pow(float(1).sub(NV), 5).mul(float(1).sub(rough)).mul(0.9));
    c = mix(c, s.rgb.mul(min(F, vec3(1))).add(c.mul(float(1).sub(metal))), s.a.mul(smoothstep(0.55, 0.12, rough)));
    debug.ssr = vec4(s.rgb, 1);
  }
  const raw = vec4(min(c, vec3(300)), 1);
  let img = traa(convertToTexture(vec4(c, 1)), depth, vel, camera);
  const dist = sp.getViewZNode();
  if (tier.dof) img = dof(img, dist, u.focus, u.aperture, 1.6);
  const tex = convertToTexture(img);
  // flou de vitesse vers le point de fuite ; le glisseur, au centre, reste net
  const blurred = Fn(() => {
    const q = uv(), d = u.center.sub(q), k = u.blur.mul(smoothstep(u.mask.x, u.mask.y, length(d.mul(vec2(1.6, 1))))), o = vec3(0).toVar(), j = interleavedGradientNoise(screenCoordinate.xy.add(uFrame.mul(7.13)));
    Loop(9, ({ i }) => { o.addAssign(tex.sample(q.add(d.mul(k).mul(float(i).add(j).div(9)))).rgb); });
    return vec4(o.div(9), 1);
  })();
  // finition commune au jeu et au mode photo
  const finish = (sharp) => {
    const halo = bloom(sharp, 0.16, 0.72, 1.6);
    const lens = Fn(() => {
      const r = length(uv().sub(0.5).mul(vec2(1.25, 1))), x = sharp.rgb.add(halo.rgb).mul(u.exposure).mul(u.warm).toVar();
      x.mulAssign(float(1).sub(smoothstep(0.35, 0.95, r).mul(u.vignette)));                     // vignettage optique, avant la courbe
      x.assign(mix(x, u.flash.rgb, u.flash.w.mul(smoothstep(0.3, 0.85, r))));
      return vec4(x, 1);
    })();
    return Fn(() => {
      const x = clamp(renderOutput(lens, THREE.AgXToneMapping, THREE.SRGBColorSpace).rgb, 0, 1).toVar();
      // AgX livre une image douce : contraste en S autour du gris moyen, puis saturation
      x.assign(mix(x, x.mul(x).mul(float(3).sub(x.mul(2))), 0.42)); x.assign(saturation(x, 1.16));
      const n = interleavedGradientNoise(screenCoordinate.xy.add(uFrame.mul(3.7))).sub(0.5);
      return vec4(x.add(n.mul(0.018).mul(float(1).sub(lum(x).mul(0.6)))), 1);
    })();
  };
  const pipeline = (node) => { const p = new RenderPipeline(renderer); p.outputColorTransform = false; p.outputNode = node; return p; };
  const graded = finish(tier.sharpen ? sharpen(convertToTexture(blurred), 0.55) : convertToTexture(blurred)), pipe = pipeline(graded);
  let photo = null;
  let frame = 0;
  return {
    u, debug, pass: sp,
    show(k) { pipe.outputNode = k ? (k === 'col' || k === 'gi' || k === 'ssr' ? renderOutput(debug[k], THREE.AgXToneMapping, THREE.SRGBColorSpace) : debug[k]) : graded; pipe.needsUpdate = true; },
    render() { uFrame.value = (frame = (frame + 1) % 64); pipe.render(); },
    // mode photo : lumière brute d'un échantillon, puis finition de la moyenne
    renderRaw(i) {
      if (!photo) { const t = texture(blankTex); photo = { raw: pipeline(raw), t, end: pipeline(finish(t)) }; }
      uFrame.value = i % 1024; photo.raw.render();
    },
    renderFinal(t) { photo.t.value = t; photo.end.render(); },
    dispose() { if (photo) { photo.raw.dispose(); photo.end.dispose(); } pipe.dispose(); sp.dispose(); },
  };
}
