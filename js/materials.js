// Matériaux de décor calculés à partir de la position monde, au-dessus de pbr() :
// - roche à strates aux couleurs du thème (veines de lave possibles), dessus recouvert de sable, d'herbe ou de neige ;
// - façades d'immeubles : béton ou métal, vitrages réfléchissants et pièces en trompe-l'oeil (interior mapping).
import * as THREE from 'three';
import { pbr } from './gfx/materials/index.js';
import { groundLayer, wallLayer } from './gfx/materials/classify.js';

const _h = { h: 0, s: 0, l: 0 };
// Couleur de thème -> albédo plausible : bornée, un peu moins saturée, contraste réduit autour de la moyenne.
function albedo(c, mean = null, contrast = 1, sat = 0.76) {
  const o = new THREE.Color(c);
  if (mean) o.lerp(mean, 1 - contrast);
  o.getHSL(_h);
  o.setHSL(_h.h, _h.s * sat, _h.l);
  return o.setRGB(Math.min(0.8, Math.max(0.035, o.r)), Math.min(0.8, Math.max(0.035, o.g)), Math.min(0.8, Math.max(0.035, o.b)));
}
function average(cols) {
  const m = new THREE.Color(0, 0, 0);
  for (const c of cols) m.add(new THREE.Color(c));
  return m.multiplyScalar(1 / cols.length);
}

const ROCK_PARS = /* glsl */`
uniform vec3 uStrata[ 8 ]; uniform vec3 uTop; uniform float uBandH; uniform float uGlow[ 8 ];
float hrGlow = 0.0; vec3 hrGlowC = vec3( 0.0 );`;
// Bancs d'épaisseurs inégales, ondulés à grande échelle, au bord découpé par le relief de la texture.
const ROCK_BASE = /* glsl */`
{
  float y = vHrW.y + sin( vHrW.x * 0.011 + vHrW.z * 0.007 ) * 4.0 + sin( vHrW.z * 0.043 + vHrW.x * 0.021 ) * 1.1;
  y += ( ( S.h - 0.5 ) * 0.30 + ( S.mac - 0.5 ) * 0.75 ) * uBandH * ( 1.0 - S.top );
  float bc = y / uBandH, aa = fwidth( bc );
  bc += 0.22 * sin( bc * 2.1 ) + 0.13 * sin( bc * 5.3 + 1.7 );
  float bi = floor( bc ), f = bc - bi;
  int i0 = int( mod( bi, 7.0 ) ), i1 = int( mod( bi + 1.0, 7.0 ) );
  float t = smoothstep( 0.84 - aa, 1.0 + aa * 0.5, f );
  vec3 rc = mix( uStrata[ i0 ], uStrata[ i1 ], t );
  // lits secondaires : deux nuances fines à l'intérieur de chaque banc, effacées quand elles passent sous le pixel
  float s1 = bc * 4.0 + bi * 0.37, sk = 1.0 - smoothstep( 0.25, 0.9, aa * 4.0 );
  float h0 = hrHash( vec2( floor( s1 ), 3.1 ) ), h1 = hrHash( vec2( floor( s1 ) + 1.0, 3.1 ) );
  rc *= 1.0 + ( mix( h0, h1, smoothstep( 0.6, 1.0, fract( s1 ) ) ) - 0.5 ) * 0.26 * sk;
  hrBase *= mix( rc, uTop, S.top );
  hrGlow = mix( uGlow[ i0 ], uGlow[ i1 ], t ) * ( 1.0 - S.top ); hrGlowC = rc;
}`;
// Veines lumineuses, 6 x glow en moyenne (EMISSION dans tools/bake/scene.mjs) : plus vives dans les creux de la roche, comme une braise sous la croûte.
const ROCK_POST = /* glsl */`
{
  float e = smoothstep( 0.62, 0.25, S.h );
  totalEmissiveRadiance += hrGlowC * hrGlow * 6.0 * ( 0.75 + 0.9 * e * e );
}`;

export function rockMaterial(strata, top, bandH = 7, extra = {}, glow = null) {
  const mean = average(strata), cols = strata.map((c) => glow ? albedo(c, null, 1, 0.98) : albedo(c, mean, 0.72));
  while (cols.length < 8) cols.push(cols[cols.length % strata.length].clone());
  const g = new Array(8).fill(0);
  if (glow) glow.forEach((v, i) => { if (i < 8) g[i] = v; });
  return pbr({
    color: 0xffffff,
    layer: wallLayer(mean, glow), layer2: groundLayer(top), mapping: 'triplanar', uvScale: 9, topBias: 0.8, normalK: 0.95,
    ...extra,
    hooks: {
      key: glow ? 'rock-glow' : 'rock',
      uniforms: { uStrata: { value: cols.slice(0, 8) }, uTop: { value: albedo(top) }, uBandH: { value: bandH }, uGlow: { value: g } },
      fragPars: ROCK_PARS, base: ROCK_BASE, post: glow ? ROCK_POST : '',
    },
  });
}

const FACADE_PARS = /* glsl */`
uniform vec3 uWall; uniform vec3 uWin; uniform vec3 uLit; uniform vec3 uRoof; uniform vec2 uWinSize; uniform float uWinGlow;
float hrWin = 0.0, hrPane = 0.0; vec3 hrRoom = vec3( 0.0 ), hrRoomE = vec3( 0.0 ); vec2 hrTilt = vec2( 0.0 ); vec3 hrFt = vec3( 0.0 );
float hrBox( vec2 q, vec2 a, vec2 b, vec2 w ) { vec2 s = smoothstep( a - w, a + w, q ) * ( 1.0 - smoothstep( b - w, b + w, q ) ); return s.x * s.y; }`;
const FACADE_BASE = /* glsl */`
{
  float roof = step( 0.6, hrN.y );
  bool xf = abs( hrN.x ) > abs( hrN.z );
  vec2 fp = xf ? vHrW.zy : vHrW.xy;
  hrFt = xf ? vec3( 0.0, 0.0, 1.0 ) : vec3( 1.0, 0.0, 0.0 );
  vec2 c = fp / uWinSize, id = floor( c ), q = c - id, aa = min( fwidth( c ), vec2( 0.5 ) );
  float far = smoothstep( 0.2, 0.45, max( aa.x, aa.y ) );        // cellule plus petite que le pixel : valeur moyenne
  float h = hrHash( id + ( xf ? 17.0 : 0.0 ) ), h2 = hrHash( id * 1.7 + 5.3 );
  float win = mix( hrBox( q, vec2( 0.16, 0.24 ), vec2( 0.84, 0.82 ), aa ), 0.39, far ) * ( 1.0 - roof );
  float pane = win * mix( hrBox( q, vec2( 0.185, 0.265 ), vec2( 0.815, 0.795 ), aa ) * smoothstep( 0.008, 0.008 + aa.x, abs( q.x - 0.5 ) - 0.006 ), 0.92, far );
  // panneaux : joints creux entre les étages et entre les travées, coulures sous les appuis
  vec2 jd = min( q, 1.0 - q ) * uWinSize;
  float joint = ( 1.0 - smoothstep( 0.02, 0.05 + max( aa.x * uWinSize.x, aa.y * uWinSize.y ), min( jd.x, jd.y ) ) ) * ( 1.0 - far ) * ( 1.0 - roof );
  float drip = smoothstep( 0.24, 0.02, q.y ) * smoothstep( 0.08, 0.22, q.x ) * smoothstep( 0.92, 0.78, q.x ) * ( 0.4 + 0.6 * h2 ) * ( 1.0 - far ) * ( 1.0 - roof );
  vec3 wall = uWall * ( 0.90 + 0.20 * mix( hrHash( floor( c * vec2( 0.5, 0.25 ) ) ), 0.5, far ) ) * ( 1.0 - 0.55 * joint ) * ( 1.0 - 0.28 * drip );
  hrBase *= mix( wall, uRoof, roof );
  // au loin : groupes de fenêtres plus ou moins occupés ; moins fort que la moyenne exacte, qui ferait des tours uniformément claires
  float lit = mix( step( 0.58, h ), 0.24 * hrHash( floor( c * vec2( 0.25, 0.34 ) ) + 9.0 ), far ); h2 = mix( h2, 0.5, far );
  #ifdef HR_CHEAP
    hrRoom = mix( uWin * 0.5, uLit * 0.55, lit ); hrRoomE = uLit * lit * uWinGlow * 6.0 * ( 0.6 + 0.8 * h2 );
  #else
    // pièce en trompe-l'oeil : le rayon du regard traverse la vitre et touche le mur du fond, un côté, le sol ou le plafond
    vec3 rd = vec3( dot( - hrV, hrFt ), - hrV.y, - abs( dot( hrV, hrN ) ) - 0.02 );
    vec3 ro = vec3( q * 2.0 - 1.0, 1.0 ), dv = vec3( rd.xy * 2.0 / uWinSize, rd.z * 2.0 / 4.5 );
    vec3 tt = ( sign( dv ) - ro ) / ( dv + sign( dv ) * 1e-4 );
    float tm = min( tt.x, min( tt.y, tt.z ) );
    vec3 hit = ro + dv * tm;
    float side = tm == tt.x ? 0.72 : tm == tt.y ? ( dv.y < 0.0 ? 0.42 : 1.15 ) : 0.9;
    // mobilier et cloisons sommaires sur le mur du fond et les côtés
    float deco = 0.72 + 0.28 * step( 0.35, hrHash( floor( vec2( ( tm == tt.x ? hit.z : hit.x ) * 3.0, hit.y * 2.0 + h2 * 9.0 ) ) + id ) );
    float shade = side * deco * ( 0.35 + 0.65 * smoothstep( -1.2, 1.1, hit.y ) ) * ( 0.75 + 0.25 * hit.z );
    shade = mix( shade, 0.34, far );
    vec3 tone = mix( vec3( 1.0, 0.86, 0.68 ), vec3( 0.82, 0.92, 1.0 ), h2 );     // ampoules chaudes ou froides
    hrRoomE = uLit * tone * lit * uWinGlow * 6.0 * shade / 0.36 * ( 0.6 + 0.8 * h2 );
    hrRoom = mix( uWin * 0.35, vec3( 0.10 ), 0.3 ) * shade;
  #endif
  hrWin = win; hrPane = pane; hrTilt = ( vec2( h, h2 ) - 0.5 ) * 0.022 * ( 1.0 - far );
}`;
const FACADE_POST = /* glsl */`
{
  float fr = hrWin - hrPane;
  // huisseries en aluminium sombre, puis verre : lisse, légèrement voilé d'un panneau à l'autre
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.13, 0.135, 0.14 ), fr ); metalnessFactor = mix( metalnessFactor, 0.6, fr ); roughnessFactor = mix( roughnessFactor, 0.42, fr );
  diffuseColor.rgb = mix( diffuseColor.rgb, hrRoom, hrPane ); metalnessFactor *= 1.0 - hrPane; roughnessFactor = mix( roughnessFactor, 0.07, hrPane );
  hrNw = normalize( mix( hrNw, hrN + hrFt * hrTilt.x + vec3( 0.0, hrTilt.y, 0.0 ), hrWin ) ); hrAO = mix( hrAO, 1.0, hrPane );
  totalEmissiveRadiance += hrRoomE * hrPane;
}`;

// f = { wall, window, lit, roof, winW, winH, glow, layer }
export function facadeMaterial(f, extra = {}) {
  return pbr({
    color: 0xffffff, layer: f.layer || 'concrete', mapping: 'triplanar', normalK: 0.8,
    ...extra,
    hooks: {
      key: 'facade',
      uniforms: {
        uWall: { value: albedo(f.wall) }, uWin: { value: albedo(f.window) }, uLit: { value: new THREE.Color(f.lit) }, uRoof: { value: albedo(f.roof) },
        uWinSize: { value: new THREE.Vector2(f.winW || 4, f.winH || 3.6) }, uWinGlow: { value: f.glow ?? 0.8 },
      },
      fragPars: FACADE_PARS, base: FACADE_BASE, post: FACADE_POST,
    },
  });
}
