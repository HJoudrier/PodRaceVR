// Petit graphe de rendu déclaratif pour les passes plein écran.
// Une passe = { name, out, target: { w, h, format, filter }, mat, bind(uniforms, tex) }, dans l'ordre d'exécution ;
// `tex(nom)` renvoie la sortie d'une passe précédente ou une texture externe. `reads` liste les noms lus : le graphe en
// déduit la durée de vie de chaque cible et réemploie aussitôt celles qui ne servent plus (aliasing mémoire).
import * as THREE from 'three';

export const VERT = /* glsl */`
  varying vec2 vUv;
  void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4( position.xy, 0.0, 1.0 ); }`;

// Formats de cibles. hdr : 32 bits par pixel (R11F_G11F_B10F), moitié de la bande passante du RGBA16F.
const FORMATS = {
  hdr: { format: THREE.RGBFormat, type: THREE.HalfFloatType, internalFormat: 'R11F_G11F_B10F' },
  rgba16f: { format: THREE.RGBAFormat, type: THREE.HalfFloatType },
  r32f: { format: THREE.RedFormat, type: THREE.FloatType },
  r16f: { format: THREE.RedFormat, type: THREE.HalfFloatType },
  rgba8: { format: THREE.RGBAFormat, type: THREE.UnsignedByteType },
  r8: { format: THREE.RedFormat, type: THREE.UnsignedByteType },
};
export function makeTarget(w, h, format, filter = 'linear', extra = {}) {
  const f = filter === 'nearest' ? THREE.NearestFilter : THREE.LinearFilter;
  const { internalFormat, ...o } = FORMATS[format];
  const rt = new THREE.WebGLRenderTarget(w, h, { ...o, minFilter: f, magFilter: f, depthBuffer: false, generateMipmaps: false, ...extra });
  if (internalFormat) rt.texture.internalFormat = internalFormat;
  rt.texture.colorSpace = THREE.NoColorSpace;
  return rt;
}

export function fullscreenMaterial(fragmentShader, uniforms, defines = {}, extra = {}) {
  return new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, defines, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending, ...extra });
}

export class RenderGraph {
  constructor(renderer) {
    this.renderer = renderer;
    this.free = new Map();   // clé de format -> cibles libres
    this.live = new Map();   // nom de sortie -> cible
    this.external = new Map();
    this.lastPasses = [];    // noms de la dernière image (panneau ?perf)
    // un seul triangle qui déborde de l'écran : pas de diagonale recalculée deux fois
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.tri = new THREE.Mesh(g);
    this.tri.frustumCulled = false;
    this.scene = new THREE.Scene();
    this.scene.matrixWorldAutoUpdate = false;
    this.scene.add(this.tri);
    this.cam = new THREE.Camera();
    this.tex = (name) => {
      const t = this.live.get(name);
      if (t) return t.texture;
      const e = this.external.get(name);
      if (e === undefined) throw new Error('Graphe de rendu : entrée inconnue « ' + name + ' »');
      return e;
    };
  }

  setExternal(name, texture) { this.external.set(name, texture); }

  // Calcule une fois pour toutes la dernière lecture de chaque sortie.
  static compile(passes) {
    const release = passes.map(() => []);
    passes.forEach((p, i) => {
      if (!p.out) return;
      let last = i;
      for (let k = i + 1; k < passes.length; k++) if (passes[k].reads && passes[k].reads.includes(p.out)) last = k;
      release[last].push(p.out);
    });
    return { passes, release };
  }

  acquire(d) {
    const key = d.format + '|' + d.w + '|' + d.h + '|' + (d.filter || 'linear');
    const list = this.free.get(key);
    if (list && list.length) return list.pop();
    const rt = makeTarget(d.w, d.h, d.format, d.filter);
    rt._key = key;
    return rt;
  }

  draw(mat, target) {
    this.tri.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.cam);
  }

  execute(compiled, timer) {
    const { passes, release } = compiled;
    this.lastPasses = compiled.names || (compiled.names = passes.map((p) => p.name));
    for (let i = 0; i < passes.length; i++) {
      const p = passes[i];
      let rt = null;                       // null : écran
      if (p.to) rt = p.to();               // cible persistante (historique)
      else if (p.out) { rt = this.acquire(p.target); this.live.set(p.out, rt); }
      p.bind(p.mat.uniforms, this.tex);
      if (timer) timer.begin(p.name);
      this.draw(p.mat, rt);
      if (timer) timer.end();
      for (const name of release[i]) {
        const t = this.live.get(name);
        if (!t) continue;
        this.live.delete(name);
        let list = this.free.get(t._key);
        if (!list) this.free.set(t._key, (list = []));
        list.push(t);
      }
    }
    this.renderer.setRenderTarget(null);
  }

  // Libère toutes les cibles (changement de résolution ou de palier).
  dispose() {
    for (const l of this.free.values()) for (const t of l) t.dispose();
    this.free.clear();
    for (const t of this.live.values()) t.dispose();
    this.live.clear();
  }
}
