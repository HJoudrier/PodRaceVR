// Effets tirés de la profondeur, en demi-résolution : profondeur linéaire, occlusion ambiante GTAO + ombres de contact,
// flou bilatéral, rayons de lumière, reflets en espace écran.
import * as THREE from 'three';
import { fullscreenMaterial } from './graph.js';
import { G } from '../shared.js';

// uProj : (1/P00, 1/P11, near, far) ; position dans le repère de la vue à partir de la profondeur linéaire (mètres)
export const VIEWPOS = /* glsl */`
  uniform vec4 uProj;
  vec3 viewPos( vec2 uv, float z ) { return vec3( ( uv * 2.0 - 1.0 ) * uProj.xy * z, -z ); }`;
export const LINEARIZE = /* glsl */`
  float linDepth( float d ) { return uProj.z * uProj.w / ( uProj.w - d * ( uProj.w - uProj.z ) ); }`;
// Bruit à gradient entrelacé (Jimenez) : réparti pour qu'un flou de 4x4 l'efface
export const IGN = /* glsl */`
  float ign( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) ); }`;

const HALFZ = /* glsl */`
  uniform highp sampler2D tDepth; ${VIEWPOS} ${LINEARIZE} varying vec2 vUv;
  void main() {
    ivec2 s = textureSize( tDepth, 0 );
    gl_FragColor = vec4( linDepth( texelFetch( tDepth, min( ivec2( gl_FragCoord.xy ) * 2, s - 1 ), 0 ).r ) );
  }`;

// GTAO (Jimenez et al. 2016) : horizons intégrés analytiquement dans SLICES tranches de STEPS pas de chaque côté.
const GTAO = /* glsl */`
  uniform highp sampler2D tZ; uniform vec2 uSize; uniform float uRadius; uniform float uFrame; uniform vec3 uSunV;
  ${VIEWPOS} ${IGN}
  varying vec2 vUv;
  float Z( vec2 uv ) { return texture2D( tZ, uv ).r; }
  vec2 pack16( float v ) { v = clamp( v, 0.0, 1.0 ) * 255.0; return vec2( floor( v ) / 255.0, fract( v ) ); }
  void main() {
    float z = Z( vUv );
    vec2 zp = pack16( sqrt( z / 1024.0 ) );
    if ( z > AO_FAR ) { gl_FragColor = vec4( 1.0, 1.0, zp ); return; }
    vec2 px = 1.0 / uSize;
    vec3 P = viewPos( vUv, z );
    // normale géométrique : pour chaque axe, le voisin dont la profondeur est la plus proche
    float zl = Z( vUv - vec2( px.x, 0.0 ) ), zr = Z( vUv + vec2( px.x, 0.0 ) ), zb = Z( vUv - vec2( 0.0, px.y ) ), zt = Z( vUv + vec2( 0.0, px.y ) );
    vec3 dx = abs( zl - z ) < abs( zr - z ) ? P - viewPos( vUv - vec2( px.x, 0.0 ), zl ) : viewPos( vUv + vec2( px.x, 0.0 ), zr ) - P;
    vec3 dy = abs( zb - z ) < abs( zt - z ) ? P - viewPos( vUv - vec2( 0.0, px.y ), zb ) : viewPos( vUv + vec2( 0.0, px.y ), zt ) - P;
    vec3 N = normalize( cross( dx, dy ) );
    vec3 V = normalize( -P );
    // rayon projeté en pixels, borné : au plus près la recherche resterait hors du cache de textures
    float rpx = min( uRadius / ( uProj.y * z ) * 0.5 * uSize.y, 0.18 * uSize.y );
    float ao = 1.0;
    float n0 = ign( gl_FragCoord.xy + uFrame * 5.588 ), n1 = ign( gl_FragCoord.yx + 17.3 + uFrame * 5.588 );
    if ( rpx > 1.5 ) {
      ao = 0.0;
      for ( int s = 0; s < SLICES; s ++ ) {
        float phi = 3.14159265 * ( float( s ) + n0 ) / float( SLICES );
        vec2 om = vec2( cos( phi ), sin( phi ) );
        vec3 D = vec3( om, 0.0 );
        vec3 oD = D - dot( D, V ) * V;
        vec3 axis = normalize( cross( D, V ) );
        vec3 pN = N - axis * dot( N, axis );
        float lN = length( pN );
        float gamma = sign( dot( oD, pN ) ) * acos( clamp( dot( pN, V ) / max( lN, 1e-4 ), -1.0, 1.0 ) );
        vec2 hc = vec2( cos( gamma + 1.5707963 ), cos( gamma - 1.5707963 ) );
        vec2 low = hc;
        for ( int i = 0; i < STEPS; i ++ ) {
          float t = ( float( i ) + n1 ) / float( STEPS );
          t = t * t + 1.2 / rpx;
          vec2 o = om * t * rpx * px;
          for ( int k = 0; k < 2; k ++ ) {
            vec2 uv = k == 0 ? vUv + o : vUv - o;
            vec3 d = viewPos( uv, Z( uv ) ) - P;
            float l2 = dot( d, d ), il = inversesqrt( max( l2, 1e-6 ) );
            float w = clamp( 1.0 - l2 / ( uRadius * uRadius ), 0.0, 1.0 );
            float c = mix( k == 0 ? low.x : low.y, dot( d, V ) * il, w );
            if ( k == 0 ) hc.x = max( hc.x, c ); else hc.y = max( hc.y, c );
          }
        }
        float h0 = acos( clamp( hc.x, -1.0, 1.0 ) ), h1 = -acos( clamp( hc.y, -1.0, 1.0 ) );
        h0 = gamma + min( h0 - gamma, 1.5707963 ); h1 = gamma + max( h1 - gamma, -1.5707963 );
        float cg = cos( gamma ), sg = sin( gamma );
        ao += lN * 0.25 * ( ( cg + 2.0 * h0 * sg - cos( 2.0 * h0 - gamma ) ) + ( cg + 2.0 * h1 * sg - cos( 2.0 * h1 - gamma ) ) );
      }
      ao = clamp( ao / float( SLICES ), 0.0, 1.0 );
      ao = mix( ao, 1.0, smoothstep( AO_FAR * 0.55, AO_FAR, z ) );
    }
    float contact = 1.0;
    #ifdef CONTACT
      // ombres de contact : court lancer de rayon vers le soleil dans la profondeur
      float nl = dot( N, uSunV );
      if ( nl > 0.02 && z < 60.0 ) {
        float len = 0.35 + 0.02 * z, stp = len / 10.0;
        for ( int i = 0; i < 10; i ++ ) {
          vec3 q = P + N * 0.01 * z * 0.2 + uSunV * stp * ( float( i ) + n1 + 0.2 );
          vec2 uv = q.xy / ( uProj.xy * -q.z ) * 0.5 + 0.5;
          float dz = -q.z - Z( uv );
          if ( dz > 0.004 * z && dz < 0.25 + 0.02 * z ) { contact = float( i ) / 10.0 * 0.6; break; }
        }
        contact = mix( contact, 1.0, smoothstep( 35.0, 60.0, z ) );
      }
    #endif
    gl_FragColor = vec4( ao, contact, zp );
  }`;

const BLUR = /* glsl */`
  uniform sampler2D tSrc; uniform vec2 uDir; varying vec2 vUv;
  float D( vec4 s ) { float v = s.b + s.a / 255.0; return v * v * 1024.0; }
  void main() {
    vec4 c = texture2D( tSrc, vUv );
    float z = D( c ), w = 1.0; vec2 a = c.rg;
    for ( int i = -2; i <= 2; i ++ ) {
      if ( i == 0 ) continue;
      vec4 s = texture2D( tSrc, vUv + uDir * float( i ) );
      float k = max( 0.0, 1.0 - abs( D( s ) - z ) / ( 0.02 * z + 0.05 ) );
      a += s.rg * k; w += k;
    }
    gl_FragColor = vec4( a / w, c.ba );
  }`;

// Rayons de lumière : part de ciel visible entre le pixel et le soleil (flou radial de la profondeur, quart de résolution)
const RAYS = /* glsl */`
  uniform highp sampler2D tZ; uniform vec2 uSun; uniform float uAspect; ${IGN}
  varying vec2 vUv;
  void main() {
    vec2 d = ( uSun - vUv ) / 20.0;
    vec2 uv = vUv + d * ign( gl_FragCoord.xy );
    float a = 0.0, w = 1.0, ws = 0.0;
    for ( int i = 0; i < 20; i ++ ) {
      a += smoothstep( 1500.0, 4000.0, texture2D( tZ, uv ).r ) * w; ws += w;
      w *= 0.94; uv += d;
    }
    vec2 q = ( uSun - vUv ) * vec2( uAspect, 1.0 );
    float halo = exp( -dot( q, q ) * 3.2 );
    gl_FragColor = vec4( a / ws * halo );
  }`;

// Reflets en espace écran pour les surfaces lisses tournées vers le haut : eau (sous uWater) et piste mouillée (uWet).
// Marche en espace vue à pas croissant, affinée par dichotomie ; a = confiance x Fresnel.
const SSR = /* glsl */`
  uniform highp sampler2D tZ; uniform sampler2D tColor; uniform vec2 uSize; uniform mat4 uViewInv; uniform float uWater; uniform float uWet;
  uniform vec3 uUpV; uniform float uFrame; ${VIEWPOS} ${IGN}
  varying vec2 vUv;
  float Z( vec2 uv ) { return texture2D( tZ, uv ).r; }
  void main() {
    gl_FragColor = vec4( 0.0 );
    float z = Z( vUv );
    if ( z > 400.0 ) return;
    vec2 px = 1.0 / uSize;
    vec3 P = viewPos( vUv, z );
    float zr = Z( vUv + vec2( px.x, 0.0 ) ), zt = Z( vUv + vec2( 0.0, px.y ) ), zl = Z( vUv - vec2( px.x, 0.0 ) ), zb = Z( vUv - vec2( 0.0, px.y ) );
    vec3 dx = abs( zl - z ) < abs( zr - z ) ? P - viewPos( vUv - vec2( px.x, 0.0 ), zl ) : viewPos( vUv + vec2( px.x, 0.0 ), zr ) - P;
    vec3 dy = abs( zb - z ) < abs( zt - z ) ? P - viewPos( vUv - vec2( 0.0, px.y ), zb ) : viewPos( vUv + vec2( 0.0, px.y ), zt ) - P;
    vec3 N = normalize( cross( dx, dy ) );
    float up = dot( N, uUpV );
    float wy = ( uViewInv * vec4( P, 1.0 ) ).y;
    float water = 1.0 - smoothstep( 0.4, 0.9, abs( wy - uWater ) );
    float k = max( water, uWet * smoothstep( 0.94, 0.99, up ) );
    if ( k < 0.02 || up < 0.85 ) return;
    N = normalize( mix( N, uUpV, 0.8 ) );
    vec3 V = normalize( P ), R = reflect( V, N );
    if ( R.z > 0.2 ) return;
    float fres = 0.02 + 0.98 * pow( 1.0 - max( 0.0, dot( -V, N ) ), 5.0 );
    float stp = 0.02 * z + 0.25, t = stp * ( 0.3 + ign( gl_FragCoord.xy + uFrame * 5.588 ) ), pt = 0.0;
    vec2 hit = vec2( -1.0 );
    for ( int i = 0; i < 28; i ++ ) {
      vec3 q = P + R * t;
      if ( q.z > -0.2 ) break;
      vec2 uv = q.xy / ( uProj.xy * -q.z ) * 0.5 + 0.5;
      if ( uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 ) break;
      float dz = -q.z - Z( uv );
      if ( dz > 0.0 && dz < ( t - pt ) * 1.6 + 0.3 ) {
        float a = pt, b = t;
        for ( int j = 0; j < 4; j ++ ) {
          float m = 0.5 * ( a + b ); q = P + R * m; uv = q.xy / ( uProj.xy * -q.z ) * 0.5 + 0.5;
          if ( -q.z > Z( uv ) ) b = m; else a = m;
        }
        hit = uv; break;
      }
      pt = t; t += stp; stp *= 1.17;
    }
    if ( hit.x < 0.0 ) return;
    vec2 e = smoothstep( 0.0, 0.12, hit ) * smoothstep( 0.0, 0.12, 1.0 - hit );
    gl_FragColor = vec4( min( texture2D( tColor, hit ).rgb, vec3( 30.0 ) ), e.x * e.y * k * fres );
  }`;

export class DepthFx {
  constructor() {
    const u = (v = null) => ({ value: v });
    this.proj = { value: new THREE.Vector4() };
    this.frame = { value: 0 };
    this.sunV = { value: new THREE.Vector3() };
    this.sunUv = { value: new THREE.Vector2() };
    this.upV = { value: new THREE.Vector3() };
    this.viewInv = { value: new THREE.Matrix4() };
    this.halfZ = fullscreenMaterial(HALFZ, { tDepth: u(), uProj: this.proj });
    this.gtao = null;
    const blur = () => fullscreenMaterial(BLUR, { tSrc: u(), uDir: u(new THREE.Vector2()) });
    this.blurX = blur(); this.blurY = blur();
    this.rays = fullscreenMaterial(RAYS, { tZ: u(), uSun: this.sunUv, uAspect: u(1) });
    this.ssr = fullscreenMaterial(SSR, { tZ: u(), tColor: u(), uSize: u(new THREE.Vector2()), uProj: this.proj, uViewInv: this.viewInv, uWater: G.uWaterLevel, uWet: G.uWet, uUpV: this.upV, uFrame: this.frame });
  }

  passes(w, h, f) {
    const hw = Math.max(1, w >> 1), hh = Math.max(1, h >> 1), out = [];
    out.push({ name: 'profondeur /2', reads: ['depth'], out: 'z2', target: { w: hw, h: hh, format: 'r32f', filter: 'nearest' }, mat: this.halfZ, bind: (u, tex) => { u.tDepth.value = tex('depth'); } });
    if (f.ao) {
      if (!this.gtao || this.gtao.defines.SLICES !== f.aoSlices || !!this.gtao.defines.CONTACT !== f.contact) {
        if (this.gtao) this.gtao.dispose();
        const def = { SLICES: f.aoSlices, STEPS: 4, AO_FAR: '220.0' };
        if (f.contact) def.CONTACT = 1;
        this.gtao = fullscreenMaterial(GTAO, { tZ: { value: null }, uSize: { value: new THREE.Vector2() }, uRadius: { value: 2.6 }, uFrame: this.frame, uSunV: this.sunV, uProj: this.proj }, def);
      }
      this.gtao.uniforms.uSize.value.set(hw, hh);
      this.blurX.uniforms.uDir.value.set(1 / hw, 0);
      this.blurY.uniforms.uDir.value.set(0, 1 / hh);
      const target = { w: hw, h: hh, format: 'rgba8' };
      out.push({ name: f.contact ? 'gtao + contact' : 'gtao', reads: ['z2'], out: 'ao0', target, mat: this.gtao, bind: (u, tex) => { u.tZ.value = tex('z2'); } });
      out.push({ name: 'flou ao x', reads: ['ao0'], out: 'ao1', target, mat: this.blurX, bind: (u, tex) => { u.tSrc.value = tex('ao0'); } });
      out.push({ name: 'flou ao y', reads: ['ao1'], out: 'ao', target, mat: this.blurY, bind: (u, tex) => { u.tSrc.value = tex('ao1'); } });
    }
    if (f.rays) {
      this.rays.uniforms.uAspect.value = w / h;
      out.push({ name: 'rayons', reads: ['z2'], out: 'rays', target: { w: Math.max(1, w >> 2), h: Math.max(1, h >> 2), format: 'r8' }, mat: this.rays, bind: (u, tex) => { u.tZ.value = tex('z2'); } });
    }
    if (f.ssr) {
      this.ssr.uniforms.uSize.value.set(hw, hh);
      out.push({ name: 'ssr', reads: ['z2', 'color'], out: 'ssr', target: { w: hw, h: hh, format: 'rgba16f' }, mat: this.ssr, bind: (u, tex) => { u.tZ.value = tex('z2'); u.tColor.value = tex('color'); } });
    }
    return out;
  }
}
