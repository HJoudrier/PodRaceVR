// Pipeline d'image : scène en HDR (MSAA + profondeur), puis graphe de passes plein écran. En VR et en palier basse,
// rien de tout cela n'existe : la scène est rendue directement à l'écran, tone mapping dans les matériaux.
import * as THREE from 'three';
import { T } from '../tier.js';
import { G } from '../shared.js';
import { RenderGraph, makeTarget } from './graph.js';
import { bloomPasses } from './bloom.js';
import { DepthFx } from './depthfx.js';
import { Taa, Adaptation } from './temporal.js';
import { Upscaler } from './upscale.js';
import { Dof } from './dof.js';
import { FinalPass } from './final.js';

const _v = new THREE.Vector3(), _w = new THREE.Vector3();

export class Pipeline {
  constructor(renderer) {
    this.renderer = renderer;
    // R11F_G11F_B10F, R16F et R32F ne sont des cibles valides qu'avec cette extension (tous les téléphones récents)
    this.supported = renderer.extensions.has('EXT_color_buffer_float');
    renderer.extensions.has('OES_texture_float_linear');
    this.scale = 1;             // résolution interne (régulateur)
    this.level = 0;             // 0 : tous les effets ; 1 à 3 : allègements demandés par le régulateur, sans recompilation
    this.lensFx = true;         // effets d'objectif (option du menu)
    this.size = new THREE.Vector2();
    this.center = new THREE.Vector2(0.5, 0.5);
    this.compiled = new Map();
    this.stale = [];            // passes remplacées : libérées après l'image suivante, pour que leurs shaders resservent
    this.white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    this.white.needsUpdate = true;
    if (!this.supported) return;
    this.graph = new RenderGraph(renderer);
    this.fx = new DepthFx();
    this.taa = new Taa();
    this.adapt = new Adaptation();
    this.up = new Upscaler();
    this.dof = new Dof();
    this.final = new FinalPass();
  }

  // Le post-traitement est-il utilisé pour cette image ?
  get active() { return this.supported && T.post && !this.renderer.xr.isPresenting; }

  dispose() {
    if (!this.supported) return;
    if (this.rt) { this.rt.depthTexture.dispose(); this.rt.dispose(); this.rt = null; }
    if (this.bloom) { this.stale.push(...this.bloom); this.bloom = null; }
    this.taa.disposeTargets();
    this.graph.dispose();
    this.compiled.clear();
    this.key = '';
  }

  // Cible de la scène : R11F_G11F_B10F (32 bits) en moyenne, RGBA16F ailleurs.
  ensure() {
    this.renderer.getDrawingBufferSize(this.size);
    const W = Math.floor(this.size.x), H = Math.floor(this.size.y);
    const w = Math.max(16, Math.round(W * this.scale)), h = Math.max(16, Math.round(H * this.scale));
    const key = [W, H, w, h, T.name].join('|');
    if (key === this.key) return;
    this.dispose();
    this.key = key;
    this.W = W; this.H = H; this.w = w; this.h = h;
    const depth = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    this.rt = makeTarget(w, h, T.name === 'moyenne' ? 'hdr' : 'rgba16f', 'linear', { samples: T.msaa, depthBuffer: true, depthTexture: depth });
    if (T.taa) this.taa.resize(w, h);
    // niveaux de bloom : le plus petit fait une dizaine de pixels de haut, quelle que soit la résolution
    this.levels = Math.max(3, Math.min(T.name === 'moyenne' ? 4 : 6, Math.floor(Math.log2(h / 9))));
    this.graph.setExternal('scene', this.rt.texture);
    this.graph.setExternal('depth', this.rt.depthTexture);
  }

  // Assemble la liste des passes pour une combinaison d'effets actifs (mise en cache).
  plan(f) {
    const key = JSON.stringify(f);
    let c = this.compiled.get(key);
    if (c) return c;
    const { w, h } = this, passes = [];
    const wrap = (p) => { passes.push(...p); };
    if (f.taa) wrap([this.taa.pass()]);
    if (f.ao || f.rays || f.ssr || f.dof) wrap(this.fx.passes(w, h, f));
    if (f.dof) wrap([this.dof.pass(w, h)]);
    if (!this.bloom) this.bloom = bloomPasses(w, h, { levels: this.levels, fast: T.name === 'moyenne', input: 'color' });
    wrap(this.bloom);
    const small = 'mip' + (this.levels - 1), zone = this.levels >= 5 ? 'up3' : small, flare = 'mip2';
    if (f.adapt) wrap([this.adapt.pass(small)]);

    const feats = [], reads = ['color', 'depth', 'bloom'], links = [['tColor', 'color'], ['tDepth', 'depth'], ['tBloom', 'bloom']];
    const add = (on, name, ...l) => { if (!on) return; feats.push(name); for (const [u, r] of l) { links.push([u, r]); reads.push(r); } };
    add(f.adapt, 'ADAPT', ['tSmall', zone], ['tExpo', 'expo']);
    // les effets retirés en cours de partie gardent leur variante de shader : ils lisent une texture neutre
    add(T.ssao, 'AO', ['tAO', f.ao ? 'ao' : 'white']);
    add(T.godrays, 'RAYS', ['tRays', f.rays ? 'rays' : 'black']);
    add(T.ssr, 'SSR', ['tSSR', f.ssr ? 'ssr' : 'black']);
    add(f.dof, 'DOF', ['tDof', 'dof']);
    add(T.name !== 'moyenne', 'LENS', ['tFlare', flare]);
    const mat = this.final.material(feats);
    const pass = { name: 'finale', reads, mat, bind: (u, tex) => { for (const [un, r] of links) u[un].value = tex(r); } };
    if (f.upscale) { pass.out = 'ldr'; pass.target = { w, h, format: 'rgba8', filter: 'nearest' }; wrap([pass, ...this.up.passes('ldr', this.W, this.H)]); }
    else wrap([pass]);
    c = RenderGraph.compile(passes);
    this.compiled.set(key, c);
    return c;
  }

  // Point de fuite du flou de vitesse : projection d'un point lointain dans la direction du déplacement.
  updateCenter(camera, vel, dt) {
    camera.updateMatrixWorld();
    if (vel.lengthSq() < 1) camera.getWorldDirection(_v); else _v.copy(vel).normalize();
    _v.multiplyScalar(1500).add(camera.getWorldPosition(_w)).project(camera);
    let x = 0.5, y = 0.5;
    if (_v.z < 1 && Math.abs(_v.x) < 3 && Math.abs(_v.y) < 3) {
      x = Math.min(0.85, Math.max(0.15, _v.x * 0.5 + 0.5));
      y = Math.min(0.85, Math.max(0.15, _v.y * 0.5 + 0.5));
    }
    const a = 1 - Math.exp(-8 * dt);
    this.center.x += (x - this.center.x) * a;
    this.center.y += (y - this.center.y) * a;
  }

  // Changement de plan (menu, départ, réapparition) : l'historique temporel n'est plus valable.
  cut() { if (this.supported) { this.taa.reset(); this.adapt.reset(); } }

  // o = { dt, blur, mask: [près, loin], vignette: {strength, color}, movers: [Object3D], focus: distance ou 0 }
  render(scene, camera, o, timer) {
    const r = this.renderer;
    this.ensure();
    const lvl = this.level, sunK = this.updateFrame(camera);
    const f = {
      taa: T.taa, ao: T.ssao && lvl < 2, aoSlices: T.name === 'ultra' ? 3 : 2, contact: T.contactShadows,
      rays: T.godrays && lvl < 2 && sunK > 0.01, ssr: T.ssr && lvl < 1 && (G.uWet.value > 0.05 || G.uWaterLevel.value > -9000),
      dof: T.dof && this.lensFx && o.focus > 0, adapt: T.name !== 'moyenne', upscale: T.name !== 'moyenne' && this.scale < 0.99,
    };
    if (f.taa) this.taa.begin(camera, o.movers);
    r.setRenderTarget(this.rt);
    if (timer) timer.begin('scène');
    r.render(scene, camera);
    if (timer) timer.end();
    if (f.taa) this.taa.end(camera);

    if (f.adapt) this.adapt.begin(o.dt);
    if (f.dof) this.dof.focus(camera.fov, o.focus);
    const g = this.graph, u = this.final.uniforms;
    g.setExternal('color', f.taa ? this.taa.output : this.rt.texture);
    g.setExternal('white', this.white);
    g.setExternal('black', null);
    g.setExternal('expo', this.adapt.output);
    u.uProj.value.copy(this.fx.proj.value);
    u.uTexel.value.set(1 / this.w, 1 / this.h);
    u.uAspect.value = this.w / this.h;
    u.uCenter.value.copy(this.center);
    u.uBlur.value = o.blur;
    u.uMask.value.set(o.mask[0], o.mask[1]);
    u.uTaps.value = T.name === 'moyenne' ? 6 : lvl > 0 ? 6 : 10;
    // image réduite puis agrandie : la netteté est faite par RCAS (haute, ultra) ou renforcée ici (moyenne)
    u.uSharp.value = f.upscale ? 0 : T.taa ? 0.9 : T.name === 'moyenne' ? 0.4 + (1 - this.scale) : 0.35;
    const k = G.uSunColor.value;
    u.uRays.value.set(k.r, k.g, k.b).multiplyScalar(0.16 * sunK);
    u.uLens.value = this.lensFx ? 1 : 0;
    u.uFlare.value = this.lensFx && lvl < 3 ? 1 : 0;
    u.uGrain.value = this.lensFx ? 0.014 : 0;
    u.uVig.value.set(0.75, 2.3, o.vignette.strength);
    u.uVigCol.value.setFromColor(o.vignette.color);
    g.execute(this.plan(f), timer);
    if (f.taa) this.taa.after();
    if (f.adapt) this.adapt.after();
    if (this.stale.length) { for (const p of this.stale) p.mat.dispose(); this.stale.length = 0; }
  }

  // Grandeurs de caméra partagées par les passes ; renvoie la force des rayons (0 : soleil hors champ).
  updateFrame(camera) {
    const fx = this.fx, P = camera.projectionMatrix.elements;
    camera.updateMatrixWorld();
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    fx.proj.value.set(1 / P[0], 1 / P[5], camera.near, camera.far);
    fx.frame.value = T.taa ? (fx.frame.value + 1) % 8 : 0;
    fx.viewInv.value.copy(camera.matrixWorld);
    fx.upV.value.set(0, 1, 0).transformDirection(camera.matrixWorldInverse);
    const s = fx.sunV.value.copy(G.uSunDir.value).transformDirection(camera.matrixWorldInverse);
    if (s.z > -0.15) return 0;
    const x = (s.x * P[0]) / -s.z, y = (s.y * P[5]) / -s.z;
    fx.sunUv.value.set(x * 0.5 + 0.5, y * 0.5 + 0.5);
    const out = Math.max(Math.abs(x), Math.abs(y));
    return THREE.MathUtils.clamp(1 - (out - 1) / 0.6, 0, 1);
  }

  // Variantes de shaders à compiler pendant le chargement : celles qui peuvent apparaître en course.
  // Rend une image complète dans chaque configuration ; à appeler derrière l'écran de chargement.
  warm(scene, camera) {
    const base = { dt: 0.016, blur: 0.05, mask: [16, 40], vignette: { strength: 0, color: new THREE.Color(0) }, movers: [], focus: 0 };
    this.render(scene, camera, base);
    if (T.dof) this.render(scene, camera, { ...base, focus: 20 });
    this.cut();
  }

  // Mémoire des cibles de rendu, en Mo (panneau ?perf)
  get memoryMB() {
    if (!this.rt) return 0;
    const B = { [THREE.RGBFormat]: 4, [THREE.RedFormat]: 2, [THREE.RGBAFormat]: 4 };
    const one = (t) => t.width * t.height * (B[t.texture.format] || 4) * (t.texture.type === THREE.HalfFloatType && t.texture.format === THREE.RGBAFormat ? 2 : 1);
    let s = one(this.rt) + this.w * this.h * 4 + this.rt.samples * (one(this.rt) + this.w * this.h * 4);
    for (const l of this.graph.free.values()) for (const t of l) s += one(t);
    for (const t of this.taa.rt) s += one(t);
    return s / 1048576;
  }
}
