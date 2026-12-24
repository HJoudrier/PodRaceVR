// Passe finale : tout ce qui peut l'être est fondu ici en une seule passe plein écran.
// Ordre : distorsion, aberration, netteté ou flou de vitesse, occlusion, reflets, profondeur de champ, rayons, bloom,
// reflets d'objectif, exposition (œil + locale), vignettage, tone mapping et étalonnage, grain et tramage.
import * as THREE from 'three';
import { fullscreenMaterial } from './graph.js';
import { LINEARIZE } from './depthfx.js';
import { toneChunk, toneMap } from './tonemap.js';
import { G } from '../shared.js';

const VERT = /* glsl */`
  varying vec2 vUv;
  #ifdef ADAPT
    uniform sampler2D tExpo; flat out float vExpo;
  #endif
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    #ifdef ADAPT
      vExpo = texelFetch( tExpo, ivec2( 0 ), 0 ).r;   // une lecture par sommet au lieu d'une par pixel
    #endif
    gl_Position = vec4( position.xy, 0.0, 1.0 );
  }`;

const FRAG = /* glsl */`
  ${toneChunk}
  uniform sampler2D tColor; uniform highp sampler2D tDepth; uniform sampler2D tBloom;
  uniform vec2 uTexel; uniform float uAspect; uniform float uTime; uniform vec4 uProj;
  uniform vec2 uCenter; uniform float uBlur; uniform vec2 uMask; uniform float uTaps;
  uniform float uBloom; uniform float uSharp; uniform vec3 uVig; uniform vec3 uVigCol; uniform float uGrain;
  varying vec2 vUv;
  #ifdef ADAPT
    flat in float vExpo; uniform sampler2D tSmall; uniform float uLocal;
  #endif
  #ifdef AO
    uniform sampler2D tAO; uniform float uAO;
  #endif
  #ifdef RAYS
    uniform sampler2D tRays; uniform vec3 uRays;
  #endif
  #ifdef SSR
    uniform sampler2D tSSR;
  #endif
  #ifdef DOF
    uniform sampler2D tDof;
  #endif
  #ifdef LENS
    uniform float uLens; uniform float uFlare; uniform sampler2D tFlare;
  #endif
  ${LINEARIZE}
  float hash( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
  float lum( vec3 c ) { return dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ); }
  float vz( vec2 uv ) { return linDepth( texture2D( tDepth, uv ).r ); }

  void main() {
    vec2 uv = vUv, q = vUv - 0.5;
    float r2 = dot( q, q );
    #ifdef LENS
      uv = 0.5 + q * ( 1.0 - uLens * 0.05 * ( 0.5 - r2 ) );   // barillet léger, coins fixes
    #endif
    vec3 base = texture2D( tColor, uv ).rgb, c = base;
    #ifdef LENS
      vec2 ca = q * r2 * uLens * 0.012;
      c.r = texture2D( tColor, uv + ca ).r; c.b = texture2D( tColor, uv - ca ).b;
    #endif
    float z = vz( uv ), k = 0.0;

    // flou de vitesse radial, centré sur le point de fuite ; la profondeur garde nets le glisseur et le cockpit
    vec2 dir = uv - uCenter;
    if ( uBlur > 0.0 ) k = uBlur * smoothstep( 0.06, 0.75, length( dir * vec2( uAspect, 1.0 ) ) ) * smoothstep( uMask.x, uMask.y, z );
    if ( k > 0.0004 ) {
      float jit = hash( gl_FragCoord.xy + fract( uTime ) * 61.0 ), ws = 1.0;
      for ( float i = 1.0; i <= uTaps; i += 1.0 ) {
        vec2 u = uv - dir * k * ( i - jit ) / uTaps;
        float w = smoothstep( uMask.x - 6.0, uMask.x + 4.0, vz( u ) );
        c += texture2D( tColor, u ).rgb * w; ws += w;
      }
      c /= ws;
    } else if ( uSharp > 0.0 ) {
      // netteté adaptative au contraste (principe de RCAS) sur la couleur ramenée dans 0..1
      vec3 a0 = texture2D( tColor, uv + vec2( 0.0, uTexel.y ) ).rgb, a1 = texture2D( tColor, uv - vec2( 0.0, uTexel.y ) ).rgb;
      vec3 a2 = texture2D( tColor, uv + vec2( uTexel.x, 0.0 ) ).rgb, a3 = texture2D( tColor, uv - vec2( uTexel.x, 0.0 ) ).rgb;
      float l0 = lum( a0 ), l1 = lum( a1 ), l2 = lum( a2 ), l3 = lum( a3 ), le = lum( base );
      float mn = min( min( l0, l1 ), min( l2, l3 ) ), mx = max( max( l0, l1 ), max( l2, l3 ) );
      float amt = uSharp * sqrt( clamp( min( mn, le ) / max( max( mx, le ), 1e-4 ), 0.0, 1.0 ) );
      float hi = le + ( le - 0.25 * ( l0 + l1 + l2 + l3 ) ) * amt;
      c *= clamp( hi, min( mn, le ), max( mx, le ) ) / max( le, 1e-4 );
    }

    #ifdef AO
      // l'occlusion ne doit pas noircir la lumière directe ni les émissions : elle s'efface quand le pixel est clair
      vec2 ao = texture2D( tAO, uv ).rg;
      float dk = 1.0 - smoothstep( 0.35, 2.2, lum( c ) );
      c *= mix( 1.0, ao.r, uAO * ( 0.45 + 0.55 * dk ) ) * ao.g;
    #endif
    #ifdef SSR
      vec4 refl = texture2D( tSSR, uv );
      c = mix( c, refl.rgb, refl.a );
    #endif
    #ifdef DOF
      vec4 dof = texture2D( tDof, uv );
      c = mix( c, dof.rgb, smoothstep( 0.08, 0.3, dof.a ) );
    #endif
    #ifdef RAYS
      c += uRays * texture2D( tRays, uv ).r;
    #endif
    c = mix( c, texture2D( tBloom, uv ).rgb, uBloom );
    #ifdef LENS
      // reflets d'objectif : images inversées des sources vives, et traînée anamorphique bleutée
      if ( uFlare > 0.0 ) {
        vec2 g = -q;
        vec3 fl = max( texture2D( tFlare, 0.5 + g * 0.55 ).rgb - 3.0, 0.0 ) * vec3( 0.9, 0.5, 0.25 ) + max( texture2D( tFlare, 0.5 + g * 1.25 ).rgb - 3.0, 0.0 ) * vec3( 0.25, 0.5, 0.9 );
        vec3 an = vec3( 0.0 );
        for ( float i = -3.0; i <= 3.0; i += 1.0 ) an += max( texture2D( tFlare, uv + vec2( i * 0.045, 0.0 ) ).rgb - 3.5, 0.0 ) * ( 1.0 - abs( i ) * 0.24 );
        c += ( fl * 0.012 * smoothstep( 0.5, 0.1, r2 ) + an * vec3( 0.25, 0.5, 1.0 ) * 0.008 ) * uFlare;
      }
    #endif
    #ifdef ADAPT
      // exposition locale : chaque zone est ramenée vers la luminance moyenne (base = mip très flou, donc sans halo net)
      float zone = lum( texture2D( tSmall, uv ).rgb ) * vExpo;
      c *= vExpo * pow( clamp( 0.3 / max( zone, 1e-3 ), 0.25, 4.0 ), uLocal );
    #endif
    float v = smoothstep( uVig.x, uVig.y, length( q * vec2( uAspect, 1.0 ) ) * 2.0 ) * uVig.z;
    c = mix( c, uVigCol, v );
    c = TONEMAP( c );
    c = mix( c * 12.92, 1.055 * pow( c, vec3( 0.41666 ) ) - 0.055, step( 0.0031308, c ) );
    // grain argentique (plus présent dans les ombres) ; le tramage de +-0,5/255 supprime les bandes des dégradés
    float n = hash( gl_FragCoord.xy + fract( uTime * 0.731 ) * 173.0 ) - 0.5;
    c += n * ( 1.0 / 255.0 + uGrain * ( 1.0 - 0.7 * lum( c ) ) );
    gl_FragColor = vec4( c, 1.0 );
  }`;

const v2 = (x, y) => ({ value: new THREE.Vector2(x, y) }), v3 = (x, y, z) => ({ value: new THREE.Vector3(x, y, z) }), f = (x = 0) => ({ value: x }), t = () => ({ value: null });

// Une variante par combinaison d'effets réellement branchés ; les intensités sont des uniforms.
export class FinalPass {
  constructor() {
    this.uniforms = {
      tColor: t(), tDepth: t(), tBloom: t(), tExpo: t(), tSmall: t(), tAO: t(), tRays: t(), tSSR: t(), tDof: t(), tFlare: t(),
      uTexel: v2(0, 0), uAspect: f(1), uTime: G.uTime, uProj: { value: new THREE.Vector4() },
      uCenter: v2(0.5, 0.5), uBlur: f(), uMask: v2(16, 40), uTaps: f(10),
      uBloom: f(0.06), uSharp: f(0.5), uVig: v3(0.9, 2.2, 0.35), uVigCol: v3(0, 0, 0), uGrain: f(0.012),
      uLocal: f(0.18), uAO: f(1), uRays: v3(0, 0, 0), uLens: f(1), uFlare: f(1),
    };
    this.cache = new Map();
  }
  material(features) {
    const key = features.join('|');
    let m = this.cache.get(key);
    if (!m) {
      const defines = Object.fromEntries(features.map((k) => [k, 1]));
      defines.TONEMAP = toneMap.op === 'aces' ? 'ACESFilmicToneMapping' : 'AgXToneMapping';
      m = fullscreenMaterial(FRAG, this.uniforms, defines, { vertexShader: VERT });
      this.cache.set(key, m);
    }
    return m;
  }
}
