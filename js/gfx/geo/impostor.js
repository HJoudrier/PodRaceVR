// Imposteurs : chaque type d'arbre est photographié UNE fois (8 azimuts, albédo + normale + masque de teinte) dans un
// atlas commun, au premier rendu. Tous les imposteurs d'un circuit partent ensuite en un seul appel de dessin.
import * as THREE from 'three';
import { T } from '../tier.js';
import { geoMat, chain, leafSurface } from './mat.js';

export const FRAMES = 8;
const PAD = 1.06;

export class ImpostorAtlas {
  constructor(max) {
    this.rows = []; // { parts, hw, y0, y1 }
    this.max = max;
    this.count = 0;
    this.ready = false;
  }
  // parts : pièces du LOD 0 ; renvoie l'indice de ligne dans l'atlas
  add(parts) {
    let hw = 0, y0 = Infinity, y1 = -Infinity;
    for (const { geo } of parts) {
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) { hw = Math.max(hw, Math.hypot(p.getX(i), p.getZ(i))); y0 = Math.min(y0, p.getY(i)); y1 = Math.max(y1, p.getY(i)); }
    }
    const m = (y0 + y1) / 2, h = ((y1 - y0) / 2) * PAD;
    this.rows.push({ parts, hw: hw * PAD, y0: m - h, y1: m + h });
    return this.rows.length - 1;
  }

  // Le mélange de deux couleurs et d'un anticrénelage implicite (casques) n'est pas garanti : pas de MSAA dans l'atlas là-bas.
  build() {
    const R = this.rows.length, tile = T.texSize >= 1024 ? 256 : 128;
    this.tile = tile;
    this.rt = new THREE.WebGLRenderTarget(tile * FRAMES, tile * R, { count: 2, samples: T.xr ? 0 : 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    for (const t of this.rt.textures) { t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = Math.min(2, T.aniso); }
    const n = this.max;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const dyn = (k) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * k), k); a.setUsage(THREE.DynamicDrawUsage); return a; };
    this.aImp = dyn(4); this.aTint = dyn(3); this.aGI = dyn(4); // aImp : ligne, lacet, début d'apparition, fin de portée
    g.setAttribute('aImp', this.aImp); g.setAttribute('aTint', this.aTint); g.setAttribute('aGI', this.aGI);
    const mat = geoMat({ alphaTest: 0.38, side: THREE.DoubleSide, instanceGI: true, foliage: true, roughness: 0.85 });
    mat.alphaToCoverage = T.msaa > 0;
    const rowU = { value: Array.from({ length: 8 }, (_, i) => { const r = this.rows[i]; return r ? new THREE.Vector4(r.hw, r.y0, r.y1, 0) : new THREE.Vector4(); }) };
    const blend = T.lodBias >= 1;
    leafSurface(mat);
    chain(mat, 'impostor' + (blend ? 'B' : 'D'), (sh) => {
      sh.uniforms.uRows = rowU; sh.uniforms.uRowN = { value: R };
      sh.uniforms.tImpA = { value: this.rt.textures[0] }; sh.uniforms.tImpN = { value: this.rt.textures[1] };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          uniform vec4 uRows[8]; uniform float uRowN;
          attribute vec4 aImp; attribute vec3 aTint;
          varying vec4 vImpUv; varying vec3 vImpT; varying vec3 vImpF;`)
        .replace('#include <begin_vertex>', `
          vec3 impO = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
          vec2 toC = cameraPosition.xz - impO.xz; float impD = distance(cameraPosition, impO);
          toC /= max(length(toC), 1e-3);
          vec4 row = uRows[int(aImp.x + 0.5)];
          vec3 transformed = vec3(toC.y * position.x * row.x, mix(row.y, row.z, position.y), -toC.x * position.x * row.x);
          float fr = mod((atan(toC.x, toC.y) - aImp.y) / 6.2831853 * ${FRAMES}.0, ${FRAMES}.0);
          float f0 = floor(fr), f1 = mod(f0 + 1.0, ${FRAMES}.0);
          float iv = (aImp.x + uv.y) / uRowN;
          vImpUv = vec4((f0 + uv.x) / ${FRAMES}.0, iv, (f1 + uv.x) / ${FRAMES}.0, iv);
          vImpT = aTint;
          vImpF = vec3(smoothstep(0.2, 0.8, fr - f0), min(smoothstep(aImp.z * 0.84, aImp.z * 0.97, impD), 1.0 - smoothstep(aImp.w * 0.95, aImp.w, impD)), aImp.y);`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform sampler2D tImpA; uniform sampler2D tImpN;
          varying vec4 vImpUv; varying vec3 vImpT; varying vec3 vImpF;
          vec4 impN;`)
        .replace('#include <map_fragment>', `
          float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          ${blend ? `vec4 impA = mix(texture2D(tImpA, vImpUv.xy), texture2D(tImpA, vImpUv.zw), vImpF.x);
          impN = mix(texture2D(tImpN, vImpUv.xy), texture2D(tImpN, vImpUv.zw), vImpF.x);`
    : `vec2 impUv = fract(ign * 7.31) < vImpF.x ? vImpUv.zw : vImpUv.xy;
          // dérivées de la coordonnée continue : le saut d'un azimut à l'autre ferait lire les derniers mipmaps (pixels noirs)
          vec2 impX = dFdx(vImpUv.xy), impY = dFdy(vImpUv.xy);
          vec4 impA = textureGrad(tImpA, impUv, impX, impY); impN = textureGrad(tImpN, impUv, impX, impY);`}
          if (vImpF.y <= ign) discard;
          diffuseColor.rgb *= impA.rgb * impA.rgb * mix(vec3(1.0), vImpT, impN.a);
          diffuseColor.a = impA.a;`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          { vec3 n = impN.xyz * 2.0 - 1.0; float c = cos(vImpF.z), s = sin(vImpF.z);
            normal = normalize((viewMatrix * vec4(n.x * c + n.z * s, n.y, n.z * c - n.x * s, 0.0)).xyz); }`);
    });
    this.mesh = new THREE.InstancedMesh(g, mat, n);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.name = 'impostors';
    this.mesh.count = 0; this.mesh.visible = false;
    // déclencheur : un triangle dégénéré toujours soumis, qui lance la capture au premier rendu puis disparaît
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(9), 3));
    this.trigger = new THREE.Mesh(tg, new THREE.MeshBasicMaterial());
    this.trigger.frustumCulled = false; this.trigger.name = 'impostorCapture'; this.trigger.renderOrder = -1000;
    this.trigger.onBeforeRender = (renderer, scene, camera) => { if (!this.ready) this.capture(renderer, camera); };
    return this;
  }

  capture(renderer, camera) {
    this.ready = true;
    const cap = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, side: THREE.DoubleSide,
      uniforms: { map: { value: null }, uMap: { value: 0 }, uMask: { value: 0 }, uBase: { value: new THREE.Color(1, 1, 1) } },
      vertexShader: `out vec2 vUv; out vec3 vN; out vec3 vC; in vec3 color;
        void main() { vUv = uv; vN = normal; vC = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `precision highp float; uniform sampler2D map; uniform float uMap; uniform float uMask; uniform vec3 uBase;
        in vec2 vUv; in vec3 vN; in vec3 vC;
        layout(location = 0) out vec4 gA; layout(location = 1) out vec4 gN;
        void main() {
          vec4 c = vec4(1.0);
          if (uMap > 0.5) { c = texture(map, vUv); if (c.a < 0.4) discard; }
          vec3 n = normalize(vN); if (uMap < 0.5 && !gl_FrontFacing) n = -n;
          gA = vec4(sqrt(clamp(c.rgb * vC * uBase, 0.0, 1.0)), 1.0); gN = vec4(n * 0.5 + 0.5, uMask);
        }`,
    });
    // planche contact : toutes les vues (lignes x azimuts) sont disposées dans un même plan et rendues en une passe
    const scene = new THREE.Scene(), R = this.rows.length, cam = new THREE.OrthographicCamera(0, FRAMES, R, 0, -10, 10);
    const mats = [], m4 = new THREE.Matrix4();
    this.rows.forEach((r, k) => {
      const h = r.y1 - r.y0;
      for (const { geo, mat, tint } of r.parts) {
        const m = cap.clone(); mats.push(m);
        m.uniforms.uMask.value = tint ? 1 : 0;
        if (mat.map && mat.alphaTest > 0) { m.uniforms.map.value = mat.map; m.uniforms.uMap.value = 1; }
        for (let f = 0; f < FRAMES; f++) {
          const o = new THREE.Mesh(geo, m);
          o.matrixAutoUpdate = false; o.frustumCulled = false;
          o.matrix.makeTranslation(f + 0.5, k, 0).multiply(m4.makeScale(0.5 / r.hw, 1 / h, 1)).multiply(m4.makeRotationY((-f / FRAMES) * Math.PI * 2)).multiply(m4.makeTranslation(0, -r.y0, 0));
          scene.add(o);
        }
      }
    });
    const old = { rt: renderer.getRenderTarget(), xr: renderer.xr.enabled, tone: renderer.toneMapping, sh: renderer.shadowMap.autoUpdate };
    const cc = renderer.getClearColor(new THREE.Color()), ca = renderer.getClearAlpha();
    renderer.xr.enabled = false; renderer.toneMapping = THREE.NoToneMapping; renderer.shadowMap.autoUpdate = false;
    renderer.setClearColor(0x808080, 0);
    renderer.setRenderTarget(this.rt); renderer.clear(); renderer.render(scene, cam);
    renderer.setRenderTarget(old.rt);
    renderer.xr.enabled = old.xr; renderer.toneMapping = old.tone; renderer.shadowMap.autoUpdate = old.sh;
    renderer.setClearColor(cc, ca);
    if (camera.viewport) renderer.state.viewport(camera.viewport);
    for (const m of mats) m.dispose();
    cap.dispose();
    this.rows.forEach((r) => { r.parts = null; });
    this.trigger.visible = false;
  }
  dispose() { this.rt.dispose(); }
}
