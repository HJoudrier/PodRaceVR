// Mise à l'échelle spatiale : réimplémentation WebGL2 de AMD FidelityFX Super Resolution 1.0 (EASU + RCAS).
//
// Copyright (c) 2021 Advanced Micro Devices, Inc. All rights reserved.
// Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
// documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
// rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
// persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice and
// this permission notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED
// "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
// MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT
// HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE,
// ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
import * as THREE from 'three';
import { fullscreenMaterial } from './graph.js';

// 12 lectures (WebGL2 n'a pas textureGather) ; entrée : image finale à basse résolution, déjà en espace perceptuel (sRGB)
const EASU = /* glsl */`
  uniform sampler2D tSrc; varying vec2 vUv;
  vec3 dirLen; // direction du gradient (xy) et longueur (z)
  void edge( float w, float lA, float lB, float lC, float lD, float lE ) {
    //    a
    //  b c d
    //    e
    float dc = lD - lC, cb = lC - lB;
    float dx = lD - lB, lx = clamp( abs( dx ) / max( max( abs( dc ), abs( cb ) ), 1e-5 ), 0.0, 1.0 );
    float ec = lE - lC, ca = lC - lA;
    float dy = lE - lA, ly = clamp( abs( dy ) / max( max( abs( ec ), abs( ca ) ), 1e-5 ), 0.0, 1.0 );
    dirLen += vec3( dx, dy, lx * lx + ly * ly ) * w;
  }
  vec3 aC; float aW;
  void tap( vec2 off, vec2 dir, vec2 len, float lob, float clp, vec3 c ) {
    vec2 v = vec2( dot( off, dir ), dot( off, vec2( -dir.y, dir.x ) ) ) * len;
    float d2 = min( dot( v, v ), clp );
    float wB = 0.4 * d2 - 1.0, wA = lob * d2 - 1.0;
    wB *= wB; wA *= wA;
    float w = ( 1.5625 * wB - 0.5625 ) * wA;
    aC += c * w; aW += w;
  }
  float L( vec3 c ) { return c.g + 0.5 * ( c.r + c.b ); }
  void main() {
    ivec2 s = textureSize( tSrc, 0 );
    vec2 pp = vUv * vec2( s ) - 0.5, fp = floor( pp ); pp -= fp;
    ivec2 b0 = ivec2( fp ), mx = s - 1;
    #define T( x, y ) texelFetch( tSrc, clamp( b0 + ivec2( x, y ), ivec2( 0 ), mx ), 0 ).rgb
    //    b c
    //  e f g h
    //  i j k l
    //    n o
    vec3 b = T( 0, -1 ), c = T( 1, -1 ), e = T( -1, 0 ), f = T( 0, 0 ), g = T( 1, 0 ), h = T( 2, 0 );
    vec3 i = T( -1, 1 ), j = T( 0, 1 ), k = T( 1, 1 ), l = T( 2, 1 ), n = T( 0, 2 ), o = T( 1, 2 );
    float lb = L( b ), lc = L( c ), le = L( e ), lf = L( f ), lg = L( g ), lh = L( h ), li = L( i ), lj = L( j ), lk = L( k ), ll = L( l ), ln = L( n ), lo = L( o );
    dirLen = vec3( 0.0 );
    edge( ( 1.0 - pp.x ) * ( 1.0 - pp.y ), lb, le, lf, lg, lj );
    edge( pp.x * ( 1.0 - pp.y ), lc, lf, lg, lh, lk );
    edge( ( 1.0 - pp.x ) * pp.y, lf, li, lj, lk, ln );
    edge( pp.x * pp.y, lg, lj, lk, ll, lo );
    vec2 dir = dirLen.xy; float dr = dot( dir, dir );
    dir = dr < 1.0 / 32768.0 ? vec2( 1.0, 0.0 ) : dir * inversesqrt( dr );
    float len = dirLen.z * 0.5; len *= len;
    float st = dot( dir, dir ) / max( abs( dir.x ), abs( dir.y ) );
    vec2 len2 = vec2( 1.0 + ( st - 1.0 ) * len, 1.0 - 0.5 * len );
    float lob = 0.5 + ( 0.25 - 0.04 - 0.5 ) * len, clp = 1.0 / lob;
    aC = vec3( 0.0 ); aW = 0.0;
    tap( vec2( 0.0, -1.0 ) - pp, dir, len2, lob, clp, b ); tap( vec2( 1.0, -1.0 ) - pp, dir, len2, lob, clp, c );
    tap( vec2( -1.0, 1.0 ) - pp, dir, len2, lob, clp, i ); tap( vec2( 0.0, 1.0 ) - pp, dir, len2, lob, clp, j );
    tap( vec2( 0.0, 0.0 ) - pp, dir, len2, lob, clp, f ); tap( vec2( -1.0, 0.0 ) - pp, dir, len2, lob, clp, e );
    tap( vec2( 1.0, 1.0 ) - pp, dir, len2, lob, clp, k ); tap( vec2( 2.0, 1.0 ) - pp, dir, len2, lob, clp, l );
    tap( vec2( 2.0, 0.0 ) - pp, dir, len2, lob, clp, h ); tap( vec2( 1.0, 0.0 ) - pp, dir, len2, lob, clp, g );
    tap( vec2( 1.0, 2.0 ) - pp, dir, len2, lob, clp, o ); tap( vec2( 0.0, 2.0 ) - pp, dir, len2, lob, clp, n );
    // supprime les rebonds : borné par les 4 voisins immédiats
    vec3 mn = min( min( f, g ), min( j, k ) ), mxc = max( max( f, g ), max( j, k ) );
    gl_FragColor = vec4( clamp( aC / aW, mn, mxc ), 1.0 );
  }`;

const RCAS = /* glsl */`
  uniform sampler2D tSrc; uniform float uSharp;
  void main() {
    ivec2 p = ivec2( gl_FragCoord.xy ), m = textureSize( tSrc, 0 ) - 1;
    vec3 e = texelFetch( tSrc, p, 0 ).rgb;
    vec3 b = texelFetch( tSrc, clamp( p + ivec2( 0, -1 ), ivec2( 0 ), m ), 0 ).rgb, d = texelFetch( tSrc, clamp( p + ivec2( -1, 0 ), ivec2( 0 ), m ), 0 ).rgb;
    vec3 f = texelFetch( tSrc, clamp( p + ivec2( 1, 0 ), ivec2( 0 ), m ), 0 ).rgb, h = texelFetch( tSrc, clamp( p + ivec2( 0, 1 ), ivec2( 0 ), m ), 0 ).rgb;
    vec3 mn = min( min( b, d ), min( f, h ) ), mx = max( max( b, d ), max( f, h ) );
    vec3 hitMin = mn / max( 4.0 * mx, 1e-4 ), hitMax = ( 1.0 - mx ) / min( 4.0 * mn - 4.0, -1e-4 );
    vec3 l = max( -hitMin, hitMax );
    float lobe = max( -0.1875, min( max( l.r, max( l.g, l.b ) ), 0.0 ) ) * uSharp;
    gl_FragColor = vec4( ( lobe * ( b + d + f + h ) + e ) / ( 4.0 * lobe + 1.0 ), 1.0 );
  }`;

export class Upscaler {
  constructor() {
    this.easu = fullscreenMaterial(EASU, { tSrc: { value: null } });
    this.rcas = fullscreenMaterial(RCAS, { tSrc: { value: null }, uSharp: { value: 0.8 } });
  }
  passes(input, W, H) {
    return [
      { name: 'fsr1 easu', reads: [input], out: 'easu', target: { w: W, h: H, format: 'rgba8', filter: 'nearest' }, mat: this.easu, bind: (u, tex) => { u.tSrc.value = tex(input); } },
      { name: 'fsr1 rcas', reads: ['easu'], mat: this.rcas, bind: (u, tex) => { u.tSrc.value = tex('easu'); } },
    ];
  }
}
