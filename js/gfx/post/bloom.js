// Bloom par chaîne de mips (méthode de Jorge Jimenez, « Next Generation Post Processing in Call of Duty ») :
// réduction à 13 échantillons (moyenne de Karis au premier niveau contre les points scintillants), remontée en tente.
// Version économe (palier moyenne) : réduction à 5 et remontée à 4 échantillons bilinéaires (Kawase double).
import { fullscreenMaterial } from './graph.js';
import * as THREE from 'three';

const DOWN = /* glsl */`
  uniform sampler2D tSrc; uniform vec2 uTexel; varying vec2 vUv;
  vec3 S( float x, float y ) { return texture2D( tSrc, vUv + uTexel * vec2( x, y ) ).rgb; }
  #ifdef FIRST
    // borne aussi les valeurs non finies : une seule contaminerait toute la chaîne
    vec3 C( vec3 c ) { return min( max( c, 0.0 ), vec3( 60.0 ) ); }
    float W( vec3 c ) { return 1.0 / ( 1.0 + max( c.r, max( c.g, c.b ) ) ); }
  #endif
  void main() {
  #ifdef FAST
    vec3 a = S( -1.0, -1.0 ), b = S( 1.0, -1.0 ), c = S( -1.0, 1.0 ), d = S( 1.0, 1.0 );
    #ifdef FIRST
      a = C( a ); b = C( b ); c = C( c ); d = C( d );
      float wa = W( a ), wb = W( b ), wc = W( c ), wd = W( d );
      gl_FragColor = vec4( ( a * wa + b * wb + c * wc + d * wd ) / ( wa + wb + wc + wd ), 1.0 );
    #else
      gl_FragColor = vec4( S( 0.0, 0.0 ) * 0.5 + ( a + b + c + d ) * 0.125, 1.0 );
    #endif
  #else
    vec3 a = S( -2.0, 2.0 ), b = S( 0.0, 2.0 ), c = S( 2.0, 2.0 );
    vec3 d = S( -2.0, 0.0 ), e = S( 0.0, 0.0 ), f = S( 2.0, 0.0 );
    vec3 g = S( -2.0, -2.0 ), h = S( 0.0, -2.0 ), i = S( 2.0, -2.0 );
    vec3 j = S( -1.0, 1.0 ), k = S( 1.0, 1.0 ), l = S( -1.0, -1.0 ), m = S( 1.0, -1.0 );
    #ifdef FIRST
      vec3 g0 = C( ( j + k + l + m ) * 0.25 ), g1 = C( ( a + b + d + e ) * 0.25 ), g2 = C( ( b + c + e + f ) * 0.25 );
      vec3 g3 = C( ( d + e + g + h ) * 0.25 ), g4 = C( ( e + f + h + i ) * 0.25 );
      float w0 = 0.5 * W( g0 ), w1 = 0.125 * W( g1 ), w2 = 0.125 * W( g2 ), w3 = 0.125 * W( g3 ), w4 = 0.125 * W( g4 );
      gl_FragColor = vec4( ( g0 * w0 + g1 * w1 + g2 * w2 + g3 * w3 + g4 * w4 ) / ( w0 + w1 + w2 + w3 + w4 ), 1.0 );
    #else
      gl_FragColor = vec4( e * 0.125 + ( a + c + g + i ) * 0.03125 + ( b + d + f + h ) * 0.0625 + ( j + k + l + m ) * 0.125, 1.0 );
    #endif
  #endif
  }`;

const UP = /* glsl */`
  uniform sampler2D tSrc; uniform sampler2D tBase; uniform vec2 uTexel; uniform float uMix; varying vec2 vUv;
  vec3 S( float x, float y ) { return texture2D( tSrc, vUv + uTexel * vec2( x, y ) ).rgb; }
  void main() {
  #ifdef FAST
    vec3 u = ( S( -0.75, -0.75 ) + S( 0.75, -0.75 ) + S( -0.75, 0.75 ) + S( 0.75, 0.75 ) ) * 0.25;
  #else
    vec3 u = S( 0.0, 0.0 ) * 0.25 + ( S( -1.0, 0.0 ) + S( 1.0, 0.0 ) + S( 0.0, -1.0 ) + S( 0.0, 1.0 ) ) * 0.125
      + ( S( -1.0, -1.0 ) + S( 1.0, -1.0 ) + S( -1.0, 1.0 ) + S( 1.0, 1.0 ) ) * 0.0625;
  #endif
    // mélange (et non addition) : l'énergie totale du bloom ne dépend pas du nombre de niveaux
    gl_FragColor = vec4( mix( texture2D( tBase, vUv ).rgb, u, uMix ), 1.0 );
  }`;

// Déclare les passes : sorties `mip0` (demi-résolution) .. `mipN`, puis `bloom` (demi-résolution).
export function bloomPasses(w, h, { levels, fast, input }) {
  const def = fast ? { FAST: 1 } : {};
  const mk = (src, uniforms, d) => fullscreenMaterial(src, uniforms, d);
  const first = mk(DOWN, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } }, { ...def, FIRST: 1 });
  const passes = [], size = [];
  let pw = w, ph = h, src = input;
  for (let i = 0; i < levels; i++) {
    const cw = Math.max(2, pw >> 1), ch = Math.max(2, ph >> 1);
    size.push([cw, ch]);
    const mat = i === 0 ? first : mk(DOWN, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2(1 / pw, 1 / ph) } }, def);
    mat.uniforms.uTexel.value.set(1 / pw, 1 / ph);
    const from = src;
    passes.push({ name: 'bloom -' + i, reads: [from], out: 'mip' + i, target: { w: cw, h: ch, format: 'hdr' }, mat, bind: (u, tex) => { u.tSrc.value = tex(from); } });
    src = 'mip' + i; pw = cw; ph = ch;
  }
  for (let i = levels - 2; i >= 0; i--) {
    const from = i === levels - 2 ? 'mip' + (levels - 1) : 'up' + (i + 1), base = 'mip' + i;
    const mat = mk(UP, { tSrc: { value: null }, tBase: { value: null }, uTexel: { value: new THREE.Vector2(1 / size[i + 1][0], 1 / size[i + 1][1]) }, uMix: { value: 0.62 } }, def);
    passes.push({ name: 'bloom +' + i, reads: [from, base], out: i === 0 ? 'bloom' : 'up' + i, target: { w: size[i][0], h: size[i][1], format: 'hdr' }, mat, bind: (u, tex) => { u.tSrc.value = tex(from); u.tBase.value = tex(base); } });
  }
  return passes;
}
