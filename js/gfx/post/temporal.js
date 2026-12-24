// Passes temporelles : anticrénelage temporel (TAA, palier ultra) et adaptation de l'œil.
import * as THREE from 'three';
import { fullscreenMaterial, makeTarget } from './graph.js';


export const MAX_MOVERS = 4;
const MOVER_BOX = new THREE.Vector3(5.5, 3, 13); // demi-boîte d'un glisseur (repère du modèle)

// Vecteurs de mouvement sans G-buffer : la position monde vient de la profondeur ; les pixels compris dans la boîte
// d'un glisseur suivent la transformation rigide de ce glisseur, les autres celle de la caméra.
const TAA = /* glsl */`
  uniform highp sampler2D tDepth; uniform sampler2D tColor; uniform sampler2D tHistory;
  uniform mat4 uReproj; uniform mat4 uInvVP; uniform mat4 uPrevVP; uniform vec2 uTexel; uniform float uReset;
  uniform mat4 uMovInv[ ${MAX_MOVERS} ]; uniform mat4 uMovPrev[ ${MAX_MOVERS} ]; uniform int uMovers; uniform vec3 uBox;
  varying vec2 vUv;
  vec3 toYCC( vec3 c ) { c /= 1.0 + max( c.r, max( c.g, c.b ) ); return vec3( dot( c, vec3( 0.25, 0.5, 0.25 ) ), dot( c, vec3( 0.5, 0.0, -0.5 ) ), dot( c, vec3( -0.25, 0.5, -0.25 ) ) ); }
  vec3 toRGB( vec3 c ) { vec3 o = clamp( vec3( c.x + c.y - c.z, c.x + c.z, c.x - c.y - c.z ), 0.0, 0.985 ); return o / ( 1.0 - max( o.r, max( o.g, o.b ) ) ); }
  void main() {
    ivec2 p = ivec2( gl_FragCoord.xy ), m = textureSize( tDepth, 0 ) - 1;
    // profondeur la plus proche en croix : le contour d'un objet suit l'objet
    float d = texelFetch( tDepth, p, 0 ).r; ivec2 bp = p;
    for ( int i = 0; i < 4; i ++ ) {
      ivec2 q = clamp( p + ivec2( i < 2 ? i * 2 - 1 : 0, i < 2 ? 0 : i * 2 - 5 ), ivec2( 0 ), m );
      float e = texelFetch( tDepth, q, 0 ).r;
      if ( e < d ) { d = e; bp = q; }
    }
    vec2 cuv = ( vec2( bp ) + 0.5 ) * uTexel;
    vec4 clip = vec4( cuv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0 );
    vec4 prev = uReproj * clip;
    vec4 wp = uInvVP * clip; wp /= wp.w;
    for ( int i = 0; i < ${MAX_MOVERS}; i ++ ) {
      if ( i >= uMovers ) break;
      vec4 l = uMovInv[ i ] * wp;
      if ( all( lessThan( abs( l.xyz ), uBox ) ) ) { prev = uPrevVP * ( uMovPrev[ i ] * l ); break; }
    }
    vec2 vel = cuv - ( prev.xy / prev.w * 0.5 + 0.5 );
    vec2 huv = vUv - vel;
    // statistiques du voisinage en YCoCg : l'historique est ramené dans la variance locale (pas de traînées)
    vec3 c = toYCC( texelFetch( tColor, p, 0 ).rgb ), m1 = c, m2 = c * c;
    for ( int y = -1; y <= 1; y ++ ) for ( int x = -1; x <= 1; x ++ ) {
      if ( x == 0 && y == 0 ) continue;
      vec3 s = toYCC( texelFetch( tColor, clamp( p + ivec2( x, y ), ivec2( 0 ), m ), 0 ).rgb );
      m1 += s; m2 += s * s;
    }
    m1 /= 9.0;
    vec3 sd = sqrt( max( m2 / 9.0 - m1 * m1, 0.0 ) ) * 1.15;
    vec3 h = clamp( toYCC( max( texture2D( tHistory, huv ).rgb, 0.0 ) ), m1 - sd, m1 + sd );
    // plus la reprojection tombe entre les pixels et plus l'image bouge vite, moins l'historique compte
    float speed = length( vel / uTexel );
    float a = mix( 0.08, 0.35, clamp( speed / 40.0, 0.0, 1.0 ) );
    if ( uReset > 0.5 || any( lessThan( huv, vec2( 0.0 ) ) ) || any( greaterThan( huv, vec2( 1.0 ) ) ) || !( h.x >= 0.0 ) ) a = 1.0;
    gl_FragColor = vec4( toRGB( mix( h, c, a ) ), 1.0 );
  }`;

const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
const JITTER = Array.from({ length: 8 }, (_, i) => [halton(i + 1, 2) - 0.5, halton(i + 1, 3) - 0.5]);

export class Taa {
  constructor() {
    const m4 = () => new THREE.Matrix4(), arr = () => Array.from({ length: MAX_MOVERS }, m4);
    this.mat = fullscreenMaterial(TAA, {
      tDepth: { value: null }, tColor: { value: null }, tHistory: { value: null }, uReproj: { value: m4() }, uInvVP: { value: m4() }, uPrevVP: { value: m4() },
      uTexel: { value: new THREE.Vector2() }, uReset: { value: 1 },
      uMovInv: { value: arr() }, uMovPrev: { value: arr() }, uMovers: { value: 0 }, uBox: { value: MOVER_BOX },
    });
    this.rt = [];
    this.i = 0;
    this.prevVP = m4(); this.vp = m4();
    this.seen = new WeakMap(); // glisseur -> matrice de l'image précédente
  }
  resize(w, h) {
    this.disposeTargets();
    this.rt = [makeTarget(w, h, 'rgba16f'), makeTarget(w, h, 'rgba16f')];
    this.mat.uniforms.uTexel.value.set(1 / w, 1 / h);
    this.w = w; this.h = h;
    this.reset();
  }
  reset() { this.mat.uniforms.uReset.value = 1; }
  disposeTargets() { for (const t of this.rt) t.dispose(); this.rt = []; }
  get output() { return this.rt[this.i].texture; }

  // Avant le rendu de la scène : décale la projection d'une fraction de pixel et prépare la reprojection.
  begin(camera, movers) {
    const u = this.mat.uniforms;
    camera.updateMatrixWorld();
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    this.vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    u.uInvVP.value.copy(this.vp).invert();
    u.uPrevVP.value.copy(this.prevVP);
    u.uReproj.value.multiplyMatrices(this.prevVP, u.uInvVP.value);
    this.prevVP.copy(this.vp);
    let n = 0;
    for (const o of movers) {
      if (n >= MAX_MOVERS) break;
      let p = this.seen.get(o);
      if (!p) { this.seen.set(o, p = o.matrixWorld.clone()); }
      u.uMovPrev.value[n].copy(p);
      u.uMovInv.value[n].copy(o.matrixWorld).invert();
      p.copy(o.matrixWorld);
      n++;
    }
    u.uMovers.value = n;
    this.i ^= 1;
    const j = JITTER[(this.k = ((this.k || 0) + 1) % 8)];
    this.jx = (2 * j[0]) / this.w; this.jy = (2 * j[1]) / this.h;
    camera.projectionMatrix.elements[8] += this.jx;
    camera.projectionMatrix.elements[9] += this.jy;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }
  end(camera) {
    camera.projectionMatrix.elements[8] -= this.jx;
    camera.projectionMatrix.elements[9] -= this.jy;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }
  pass() {
    return {
      name: 'taa', reads: ['scene', 'depth'], to: () => this.rt[this.i], mat: this.mat,
      bind: (u, tex) => { u.tColor.value = tex('scene'); u.tDepth.value = tex('depth'); u.tHistory.value = this.rt[this.i ^ 1].texture; },
    };
  }
  after() { this.mat.uniforms.uReset.value = 0; }
}

// Adaptation de l'œil : moyenne logarithmique du plus petit mip du bloom, lissée dans le temps (1x1 pixel).
// L'adaptation est partielle (exposant 0,5, bornée) pour respecter l'ambiance voulue par chaque circuit ; elle est plus
// rapide vers la lumière (sortie de tunnel : léger éblouissement) que vers l'ombre, comme l'œil.
const ADAPT = /* glsl */`
  uniform sampler2D tSmall; uniform sampler2D tPrev; uniform float uDt; uniform float uKey; uniform float uReset;
  void main() {
    float s = 0.0, w = 0.0;
    for ( int y = 0; y < 5; y ++ ) for ( int x = 0; x < 5; x ++ ) {
      vec2 uv = ( vec2( x, y ) + 0.5 ) / 5.0;
      vec2 q = uv - 0.5;
      float k = 1.0 - 1.1 * dot( q, q );
      s += log2( max( dot( texture2D( tSmall, uv ).rgb, vec3( 0.2126, 0.7152, 0.0722 ) ), 1e-4 ) ) * k; w += k;
    }
    float target = clamp( pow( uKey / exp2( s / w ), 0.5 ), 0.6, 2.4 );
    float prev = texture2D( tPrev, vec2( 0.5 ) ).r;
    float v = target < prev ? 2.6 : 1.1;
    float e = prev + ( target - prev ) * ( 1.0 - exp( -uDt * v ) );
    if ( uReset > 0.5 || !( e > 0.01 && e < 100.0 ) ) e = target > 0.0 ? target : 1.0;
    gl_FragColor = vec4( e );
  }`;

export class Adaptation {
  constructor() {
    this.mat = fullscreenMaterial(ADAPT, { tSmall: { value: null }, tPrev: { value: null }, uDt: { value: 0 }, uKey: { value: 0.22 }, uReset: { value: 1 } });
    this.rt = [makeTarget(1, 1, 'r16f', 'nearest'), makeTarget(1, 1, 'r16f', 'nearest')];
    this.i = 0;
  }
  get output() { return this.rt[this.i].texture; }
  reset() { this.mat.uniforms.uReset.value = 1; }
  begin(dt) { this.i ^= 1; this.mat.uniforms.uDt.value = dt; }
  after() { this.mat.uniforms.uReset.value = 0; }
  pass(input) {
    return { name: 'adaptation', reads: [input], to: () => this.rt[this.i], mat: this.mat, bind: (u, tex) => { u.tSmall.value = tex(input); u.tPrev.value = this.rt[this.i ^ 1].texture; } };
  }
}
