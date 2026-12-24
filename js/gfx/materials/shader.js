// Shader PBR maison, greffé sur celui de MeshStandard/MeshPhysicalMaterial (mêmes BRDF : GGX, vernis, sheen, iridescence, anisotropie).
// On garde le squelette et les points d'ancrage de three (<common>, <begin_vertex>, <lights_physical_fragment>, <opaque_fragment>...) :
// les autres lots peuvent enchaîner leurs propres modifications. On remplace la partie textures et toute la partie lumières.
//
// Repères : `normal` est en repère caméra (convention three) ; tout ce qui commence par hr est en repère monde, sauf mention.
import { MAX_DYN } from '../shared.js';
import { shadowChunk } from '../shadows.js';

// ------------------------------------------------------------------ sommets
export const VERT_PARS = /* glsl */`
varying vec3 vHrW;
#if HR_MAP >= 3
  varying vec3 vHrO;                     // position objet mise à l'échelle (mètres) : la texture suit l'objet
  #if defined( USE_INSTANCING ) || defined( USE_BATCHING )
    varying mat3 vHrR;
  #endif
#endif
#if HR_MAP == 1
  varying vec2 vHrUv;
#endif
#ifdef HR_LM
  attribute vec2 lmuv; varying highp vec2 vHrLm;
#endif
#ifdef HR_AGI
  attribute vec4 aGI; varying mediump vec4 vHrGI;
#endif
#ifdef HR_CURV
  attribute float aCurv; varying mediump float vHrCurv;
#endif
#ifdef HR_BLEND
  attribute float aBlend; varying mediump float vHrBlend;
#endif
#ifdef HR_WIND
  attribute vec3 aWind; uniform float uTime; uniform vec4 uWind;
#endif
#ifdef HR_CLOUD
  uniform sampler2D tCloudShadow; uniform vec4 uCloudShadow; varying mediump float vHrCloud;
#endif
`;

// Vent : aWind = (phase, souplesse, bord). HR_WIND : 1 herbe, 2 feuille, 3 arbre, 4 tissu.
export const VERT_WIND = /* glsl */`
#ifdef HR_WIND
{
  mat4 wM = modelMatrix;
  #ifdef USE_INSTANCING
    wM = wM * instanceMatrix;
  #endif
  vec3 wP = ( wM * vec4( transformed, 1.0 ) ).xyz, wO = wM[ 3 ].xyz;
  float ph = aWind.x * 6.2831853 + dot( wO.xz, vec2( 0.13, 0.17 ) );
  float gust = uWind.z * ( 0.6 + 0.4 * sin( uTime * 0.9 - dot( wP.xz, uWind.xy ) * 0.05 ) ) + uWind.w * 0.6;
  vec3 dir = vec3( uWind.x, 0.0, uWind.y ), wD;
  #if HR_WIND == 1
    wD = dir * ( 0.32 + 0.16 * sin( uTime * 3.1 + ph ) ) * gust * aWind.y * aWind.y;
    wD.y -= dot( wD, wD ) * 0.5;
  #elif HR_WIND == 2
    wD = ( dir * 0.10 + vec3( 0.0, 0.06, 0.0 ) * aWind.z ) * sin( uTime * 5.2 + ph ) * gust * aWind.y + dir * 0.12 * gust * aWind.y;
  #elif HR_WIND == 3
    wD = dir * ( 0.55 + 0.45 * sin( uTime * 1.1 + ph ) ) * gust * aWind.y * 0.5 + vec3( 0.0, 1.0, 0.0 ) * sin( uTime * 4.3 + ph * 3.0 ) * gust * aWind.z * 0.05;
  #else
    wD = normalize( ( wM * vec4( normal, 0.0 ) ).xyz ) * sin( uTime * 5.5 - aWind.y * 7.0 + ph ) * aWind.y * ( 0.12 + 0.35 * gust );
  #endif
  // déplacement monde ramené en repère objet (rotation x échelle : on divise par l'échelle au carré)
  mat3 wR = mat3( wM );
  transformed += ( wD * wR ) / vec3( dot( wR[ 0 ], wR[ 0 ] ), dot( wR[ 1 ], wR[ 1 ] ), dot( wR[ 2 ], wR[ 2 ] ) );
}
#endif
`;

export const VERT_MAIN = /* glsl */`
{
  mat4 hrM = modelMatrix;
  #ifdef USE_BATCHING
    hrM = hrM * batchingMatrix;
  #endif
  #ifdef USE_INSTANCING
    hrM = hrM * instanceMatrix;
  #endif
  vHrW = ( hrM * vec4( transformed, 1.0 ) ).xyz;
  #if HR_MAP >= 3
    vec3 hrS = vec3( length( hrM[ 0 ].xyz ), length( hrM[ 1 ].xyz ), length( hrM[ 2 ].xyz ) );
    vHrO = position * hrS;
    #if defined( USE_INSTANCING ) || defined( USE_BATCHING )
      vHrR = mat3( hrM[ 0 ].xyz / hrS.x, hrM[ 1 ].xyz / hrS.y, hrM[ 2 ].xyz / hrS.z );
      vHrO += hrS.yzx * 3.7;             // décalage propre à chaque taille d'instance
    #endif
  #endif
  #if HR_MAP == 1
    vHrUv = uv;
  #endif
  #ifdef HR_LM
    vHrLm = lmuv;
  #endif
  #ifdef HR_AGI
    vHrGI = aGI;
  #endif
  #ifdef HR_CURV
    vHrCurv = aCurv;
  #endif
  #ifdef HR_BLEND
    vHrBlend = aBlend;
  #endif
  #ifdef HR_CLOUD
    // lue au sommet : l'ombre d'un nuage varie sur des centaines de mètres, inutile de payer une lecture par pixel
    vHrCloud = mix( 1.0, textureLod( tCloudShadow, vHrW.xz * uCloudShadow.z + uCloudShadow.xy, 1.0 ).r, uCloudShadow.w );
  #endif
}
`;

// ------------------------------------------------------------------ pixels : déclarations
export const FRAG_PARS = /* glsl */`
varying vec3 vHrW;
uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uSkySH[ 9 ]; uniform float uEnvIntensity;
uniform float uWet; uniform float uSnow; uniform float uDust; uniform float uWaterLevel;
#if HR_DYN > 0
  uniform vec4 uDynPos[ ${MAX_DYN} ]; uniform vec3 uDynCol[ ${MAX_DYN} ]; uniform int uDynCount;
#endif
#ifdef HR_LM
  uniform sampler2D uLightMap; uniform float uLightMapScale; varying highp vec2 vHrLm;
  vec3 hrLightmap( vec4 t ) { return t.rgb * t.rgb * uLightMapScale; }  // codage de js/gfx/bake.js : racine carrée
#endif
#ifdef HR_AGI
  varying mediump vec4 vHrGI;
#endif
#ifdef HR_PROBE
  uniform vec3 uProbeSH[ 4 ]; uniform float uProbeSun;
#endif
#ifdef HR_CURV
  varying mediump float vHrCurv;
#endif
#ifdef HR_BLEND
  varying mediump float vHrBlend;
#endif
#ifdef HR_CLOUD
  varying mediump float vHrCloud;
#endif
#ifdef HR_FOLIAGE
  uniform vec4 uFol;                     // couleur transmise, force
#endif
#ifdef HR_SSS
  uniform vec4 uSss;                     // couleur diffusée, force
#endif
uniform vec4 uAge;                       // usure, crasse, mousse, émission des creux (lave)

struct HrSurf { vec3 a; float h; float r; float o; float m; float top; vec3 g; float mac; float mac2; };

vec3 hrSky( vec3 n ) {                   // éclairement du ciel (SH d'ordre 2)
  vec3 e = uSkySH[ 0 ] * 0.886227 + 1.023328 * ( uSkySH[ 1 ] * n.y + uSkySH[ 2 ] * n.z + uSkySH[ 3 ] * n.x );
  #ifndef HR_CHEAP
    e += 0.858086 * ( uSkySH[ 4 ] * n.x * n.y + uSkySH[ 5 ] * n.y * n.z + uSkySH[ 7 ] * n.x * n.z )
      + uSkySH[ 6 ] * ( 0.743125 * n.z * n.z - 0.247708 ) + uSkySH[ 8 ] * 0.429043 * ( n.x * n.x - n.y * n.y );
  #endif
  return max( e, vec3( 0.0 ) );
}
float hrLum( vec3 c ) { return dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ); }
float hrHash( vec2 p ) { vec3 q = fract( p.xyx * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }

#if HR_MAP > 0
  uniform mediump sampler2DArray tLayA;
  #ifdef HR_NORMAL
    uniform mediump sampler2DArray tLayN;
  #endif
  uniform vec4 uId0; uniform vec4 uMoy0; uniform vec4 uPhys0;
  #ifdef HR_LAYER2
    uniform vec4 uId1; uniform vec4 uMoy1; uniform vec4 uPhys1;
  #endif
  uniform vec4 uMap;                     // répétitions par mètre (0 : celles de la couche), force des normales, teinte normalisée 0/1, biais du dessus
  #if HR_MAP >= 3
    varying vec3 vHrO;
    #if defined( USE_INSTANCING ) || defined( USE_BATCHING )
      varying mat3 vHrR;
    #else
      uniform highp mat4 modelMatrix;
    #endif
  #endif
  #if HR_MAP == 1
    varying vec2 vHrUv;
  #endif

  // Lecture d'une tranche ; tant qu'elle n'est pas chargée (id.y = 0), on lit la moyenne de la couche.
  vec4 hrTapA( vec2 uv, vec2 dx, vec2 dy, vec4 id, vec4 moy, float hm ) { return mix( vec4( moy.rgb, hm ), textureGrad( tLayA, vec3( uv, id.x ), dx, dy ), id.y ); }
  #ifdef HR_NORMAL
    vec4 hrTapN( vec2 uv, vec2 dx, vec2 dy, vec4 id, vec4 moy ) { return mix( vec4( 0.5, 0.5, moy.a, 1.0 ), textureGrad( tLayN, vec3( uv, id.x ), dx, dy ), id.y ); }
  #endif
  // Lecture d'un plan : a = albédo + hauteur, n = pente xy, rugosité, occlusion.
  void hrPlane( vec2 uv, vec2 dx, vec2 dy, vec4 id, vec4 moy, float hm, vec2 lock, float mac, out vec4 a, out vec4 n ) {
    n = vec4( 0.0, 0.0, moy.a, 1.0 );
    #ifdef HR_ANTITILE
      // anti-répétition : deux lectures décalées au hasard, fondues selon un indice à basse fréquence (d'après I. Quilez)
      float l = mac * 9.0, i = floor( l ), f = l - i;
      vec2 oa = sin( vec2( 3.0, 7.0 ) * i ) * lock, ob = sin( vec2( 3.0, 7.0 ) * ( i + 1.0 ) ) * lock;
      vec4 a0 = hrTapA( uv + oa, dx, dy, id, moy, hm ), a1 = hrTapA( uv + ob, dx, dy, id, moy, hm );
      float k = smoothstep( 0.2, 0.8, f - 0.35 * ( a0.a - a1.a ) );
      a = mix( a0, a1, k );
      #ifdef HR_NORMAL
        n = mix( hrTapN( uv + oa, dx, dy, id, moy ), hrTapN( uv + ob, dx, dy, id, moy ), k );
        n.xy = n.xy * 2.0 - 1.0;
      #endif
    #else
      a = hrTapA( uv, dx, dy, id, moy, hm );
      #ifdef HR_NORMAL
        n = hrTapN( uv, dx, dy, id, moy );
        n.xy = n.xy * 2.0 - 1.0;
      #endif
    #endif
  }
  #ifdef HR_POM
    // Occlusion de parallaxe : marche linéaire puis sécante dans la hauteur (A de l'albédo). v = regard dans le plan / profondeur.
    vec2 hrPom( vec2 uv, vec2 dx, vec2 dy, vec4 id, vec2 v, float k ) {
      const float N = 14.0;
      vec2 st = v * id.w * k / N;
      float z = 1.0, h = textureGrad( tLayA, vec3( uv, id.x ), dx, dy ).a, ph = h, pz = z;
      for ( float i = 0.0; i < N; i ++ ) {
        if ( h >= z ) break;
        ph = h; pz = z; z -= 1.0 / N; uv -= st;
        h = textureGrad( tLayA, vec3( uv, id.x ), dx, dy ).a;
      }
      float a = h - z, b = pz - ph;
      return uv + st * clamp( a / max( a + b, 1e-4 ), 0.0, 1.0 );
    }
  #endif

  // Rassemble les textures. N = normale géométrique monde, V = vers l'oeil (monde), dist = distance.
  HrSurf hrSurface( vec3 N, vec3 V, float dist, out mat3 R ) {
    HrSurf S; S.g = vec3( 0.0 ); S.top = 0.0; S.mac = 0.5; S.mac2 = 1.0;
    vec4 a, n; vec2 lock = vec2( 1.0 );
    float rep = uMap.x > 0.0 ? uMap.x : uId0.z;
    #if HR_MAP >= 3
      #if defined( USE_INSTANCING ) || defined( USE_BATCHING )
        R = vHrR;
      #else
        R = mat3( normalize( modelMatrix[ 0 ].xyz ), normalize( modelMatrix[ 1 ].xyz ), normalize( modelMatrix[ 2 ].xyz ) );
      #endif
      vec3 p = vHrO * rep, dx = dFdx( p ), dy = dFdy( p ), nO = N * R;
      #ifdef HR_LAYER2
        vec3 w3 = abs( normalize( nO * vec3( 1.0, uMap.w, 1.0 ) ) );
      #else
        vec3 w3 = abs( nO );
      #endif
      // projection biplanaire : les deux axes dominants seulement (masques à une composante, sans branche)
      vec3 ma = w3.x >= w3.y && w3.x >= w3.z ? vec3( 1, 0, 0 ) : w3.y >= w3.z ? vec3( 0, 1, 0 ) : vec3( 0, 0, 1 );
      vec4 id = uId0, moy = uMoy0; float hm = uPhys0.w, ta = 0.0;
      #ifdef HR_LAYER2
        ta = ma.y * step( 0.0, nO.y ); id = mix( uId0, uId1, ta ); moy = mix( uMoy0, uMoy1, ta ); hm = mix( hm, uPhys1.w, ta );
      #endif
      vec2 uv = ma.x * p.zy + ma.y * p.xz + ma.z * p.xy, ux = ma.x * dx.zy + ma.y * dx.xz + ma.z * dx.xy, uy = ma.x * dy.zy + ma.y * dy.xz + ma.z * dy.xy;
      vec3 tu = vec3( ma.y + ma.z, 0.0, ma.x ), tv = vec3( 0.0, ma.x + ma.z, ma.y );
      lock.y = ma.y;                     // sur les parois, on ne décale qu'à l'horizontale : les strates restent continues
      #ifdef HR_MACRO
        vec4 mt = textureGrad( tLayA, vec3( uv * 0.043, id.x ), ux * 0.043 + vec2( 0.025, 0.0 ), uy * 0.043 + vec2( 0.0, 0.025 ) );  // floutée : pas de grain agrandi
        S.mac = clamp( 0.5 + ( mt.a - hm ) * 1.8 * id.y, 0.0, 1.0 ); S.mac2 = 1.0 + 1.4 * ( dot( mt.rgb, vec3( 1.0 ) ) / dot( moy.rgb, vec3( 1.0 ) ) - 1.0 ) * id.y;
      #endif
      vec2 w = clamp( ( vec2( dot( w3, ma ), 0.0 ) - 0.5773 ) / 0.4227, 0.0, 1.0 );
      #ifdef HR_POM
        float pk = ( 1.0 - smoothstep( 14.0, 45.0, dist ) ) * id.y * smoothstep( 0.2, 0.6, w.x );
        if ( pk > 0.01 ) {
          vec3 vO = V * R;
          uv = hrPom( uv, ux, uy, id, vec2( dot( vO, tu ), dot( vO, tv ) ) / max( abs( dot( vO, ma ) ), 0.25 ), pk );
        }
      #endif
      hrPlane( uv, ux, uy, id, moy, hm, lock, S.mac, a, n );
      S.a = a.rgb / mix( vec3( 1.0 ), moy.rgb, uMap.z ); S.h = a.a; S.r = n.z / moy.a; S.o = n.w; S.top = ta;
      S.g = n.x * tu + n.y * tv;
      #ifdef HR_DETAIL
        // normale de détail : même couche, 6 fois plus fine, près de l'oeil
        float dk = ( 1.0 - smoothstep( 8.0, 30.0, dist ) ) * 0.55;
        vec2 dn = hrTapN( uv * 6.3, ux * 6.3, uy * 6.3, id, moy ).xy * 2.0 - 1.0;
        S.g += ( dn.x * tu + dn.y * tv ) * dk;
      #endif
      #if HR_MAP == 3
        vec3 r3 = w3 * ( 1.0 - ma );
        vec3 mb = r3.x > r3.y && r3.x > r3.z ? vec3( 1, 0, 0 ) : r3.y >= r3.z && ma.y < 0.5 ? vec3( 0, 1, 0 ) : vec3( 0, 0, 1 );
        w.y = clamp( ( dot( w3, mb ) - 0.5773 ) / 0.4227, 0.0, 1.0 );
        vec4 a2, n2; float tb = 0.0;
        id = uId0; moy = uMoy0; hm = uPhys0.w;
        #ifdef HR_LAYER2
          tb = mb.y * step( 0.0, nO.y ); id = mix( uId0, uId1, tb ); moy = mix( uMoy0, uMoy1, tb ); hm = mix( hm, uPhys1.w, tb );
        #endif
        tu = vec3( mb.y + mb.z, 0.0, mb.x ); tv = vec3( 0.0, mb.x + mb.z, mb.y );
        hrPlane( mb.x * p.zy + mb.y * p.xz + mb.z * p.xy, mb.x * dx.zy + mb.y * dx.xz + mb.z * dx.xy, mb.x * dy.zy + mb.y * dy.xz + mb.z * dy.xy,
          id, moy, hm, vec2( 1.0, mb.y ), S.mac, a2, n2 );
        // fondu par la hauteur : le relief le plus saillant l'emporte à la jonction
        w = w * w * ( 0.12 + vec2( a.a, a2.a ) * vec2( a.a, a2.a ) ) + vec2( 1e-4, 0.0 );
        float k = w.y / ( w.x + w.y );
        S.a = mix( S.a, a2.rgb / mix( vec3( 1.0 ), moy.rgb, uMap.z ), k ); S.h = mix( S.h, a2.a, k ); S.r = mix( S.r, n2.z / moy.a, k ); S.o = mix( S.o, n2.w, k );
        S.top = mix( S.top, tb, k );
        S.g = mix( S.g, n2.x * tu + n2.y * tv, k );
      #endif
    #else
      #if HR_MAP == 2
        vec2 uv = vHrW.xz * rep; vec3 tu = vec3( 1, 0, 0 ), tv = vec3( 0, 0, 1 );
      #else
        vec2 uv = vHrUv * rep;
        // repère tangent déduit des dérivées (aucun attribut de tangente)
        vec3 q0 = dFdx( vHrW ), q1 = dFdy( vHrW ), c0 = cross( q1, N ), c1 = cross( N, q0 );
        vec2 s0 = dFdx( uv ), s1 = dFdy( uv );
        vec3 tu = c0 * s0.x + c1 * s1.x, tv = c0 * s0.y + c1 * s1.y;
        float il = inversesqrt( max( max( dot( tu, tu ), dot( tv, tv ) ), 1e-20 ) ); tu *= il; tv *= il;
      #endif
      R = mat3( 1.0 );
      vec2 ux = dFdx( uv ), uy = dFdy( uv );
      #ifdef HR_MACRO
        vec4 mt = textureGrad( tLayA, vec3( uv * 0.043, uId0.x ), ux * 0.043 + vec2( 0.025, 0.0 ), uy * 0.043 + vec2( 0.0, 0.025 ) );  // floutée : pas de grain agrandi
        S.mac = clamp( 0.5 + ( mt.a - uPhys0.w ) * 1.8 * uId0.y, 0.0, 1.0 ); S.mac2 = 1.0 + 1.4 * ( dot( mt.rgb, vec3( 1.0 ) ) / dot( uMoy0.rgb, vec3( 1.0 ) ) - 1.0 ) * uId0.y;
      #endif
      #ifdef HR_POM
        float pk = ( 1.0 - smoothstep( 14.0, 45.0, dist ) ) * uId0.y;
        if ( pk > 0.01 ) uv = hrPom( uv, ux, uy, uId0, vec2( dot( V, tu ), dot( V, tv ) ) / max( abs( dot( V, N ) ), 0.25 ), pk );
      #endif
      hrPlane( uv, ux, uy, uId0, uMoy0, uPhys0.w, lock, S.mac, a, n );
      S.a = a.rgb / mix( vec3( 1.0 ), uMoy0.rgb, uMap.z ); S.h = a.a; S.r = n.z / uMoy0.a; S.o = n.w;
      vec2 gn = n.xy;
      #ifdef HR_LAYER2
        // seconde couche : masque par sommet (aBlend) ou par la pente, bord découpé par la hauteur
        vec4 a2, n2;
        hrPlane( uv, ux, uy, uId1, uMoy1, uPhys1.w, lock, S.mac, a2, n2 );
        #ifdef HR_BLEND
          float mk = vHrBlend;
        #else
          float mk = 1.0 - smoothstep( 0.72, 0.9, N.y );
        #endif
        float k = smoothstep( 0.35, 0.65, mk + ( a2.a - a.a ) * 0.6 * ( 1.0 - abs( mk * 2.0 - 1.0 ) ) );
        S.a = mix( S.a, a2.rgb / mix( vec3( 1.0 ), uMoy1.rgb, uMap.z ), k ); S.h = mix( S.h, a2.a, k ); S.r = mix( S.r, n2.z / uMoy1.a, k ); S.o = mix( S.o, n2.w, k );
        gn = mix( gn, n2.xy, k ); S.top = k;
      #endif
      #ifdef HR_DETAIL
        float dk = ( 1.0 - smoothstep( 8.0, 30.0, dist ) ) * 0.55;
        gn += ( hrTapN( uv * 6.3, ux * 6.3, uy * 6.3, uId0, uMoy0 ).xy * 2.0 - 1.0 ) * dk;
      #endif
      S.g = gn.x * tu + gn.y * tv;
    #endif
    S.a = min( S.a, vec3( 2.4 ) );
    // métal : de base, ou mis à nu là où la peinture (la rouille) manque dans la hauteur
    S.m = uPhys0.y > 0.0 ? 1.0 - smoothstep( uPhys0.z, uPhys0.y, S.h ) : uPhys0.x;
    return S;
  }
#endif
`;

// Après <lights_physical_pars_fragment> et les fonctions d'environnement de three : tout ce qui en dépend.
export const FRAG_PARS2 = /* glsl */`
${shadowChunk}
// Radiance d'environnement dans la direction r (monde), pour une rugosité donnée.
vec3 hrEnv( vec3 r, float rough ) {
  #if HR_ENV > 0 && defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_CUBE_UV )
    #if HR_ENV == 1
      // une seule lecture : niveau de rugosité le plus proche
      vec3 c = bilinearCubeUV( envMap, envMapRotation * r, floor( clamp( roughnessToMip( rough ), cubeUV_m0, CUBEUV_MAX_MIP ) + 0.5 ) );
    #else
      vec3 c = textureCubeUV( envMap, envMapRotation * r, rough ).rgb;
    #endif
    return c * envMapIntensity * uEnvIntensity;
  #else
    return hrSky( r ) * ( RECIPROCAL_PI * uEnvIntensity );
  #endif
}
`;

// ------------------------------------------------------------------ pixels : surface (juste avant <lights_physical_fragment>)
// HOOK_BASE et HOOK_POST sont remplacés par les extensions (roche, façades, décalcomanies...).
export const FRAG_SURFACE = /* glsl */`
#ifdef HR_FOLIAGE
  #ifdef DOUBLE_SIDED
    normal *= faceDirection;             // normales « sphériques » du feuillage : jamais retournées au verso
  #endif
#endif
vec3 hrN = inverseTransformDirection( normal, viewMatrix ), hrV = normalize( cameraPosition - vHrW ), hrNw = hrN;
float hrDist = length( vViewPosition ), hrAO = 1.0;
HrSurf S;
#if HR_MAP > 0
  mat3 hrR;
  S = hrSurface( hrN, hrV, hrDist, hrR );
#else
  S.a = vec3( 1.0 ); S.h = 0.5; S.r = 1.0; S.o = 1.0; S.m = 0.0; S.top = 0.0; S.g = vec3( 0.0 ); S.mac = 0.5; S.mac2 = 1.0;
#endif
vec3 hrBase = diffuseColor.rgb;
#ifdef HR_THEME
  // couleurs de thème ramenées vers des matières réelles : moins saturées, et des verts de chlorophylle (plus jaunes, plus clairs)
  hrBase = mix( vec3( hrLum( hrBase ) ), hrBase, 0.86 );
  float hrGr = saturate( ( hrBase.g - max( hrBase.r, hrBase.b ) ) * 3.0 / max( hrBase.g, 1e-3 ) );
  hrBase = mix( hrBase, hrBase.g * vec3( 0.66, 1.0, 0.24 ) * 1.25 + vec3( 0.020, 0.026, 0.006 ), hrGr * 0.75 );
#endif
//HOOK_BASE
#if HR_MAP > 0
  // teinte donnée par l'appelant : la texture module surtout la valeur, peu la couleur
  vec3 hrTex = mix( S.a, vec3( dot( S.a, vec3( 0.3333 ) ) ), 0.55 * uMap.z );
  #ifdef HR_MACRO
    hrTex *= ( 0.82 + 0.36 * S.mac ) * mix( 1.0, S.mac2, 0.6 );  // variation à grande échelle
  #endif
  // métal mis à nu : couleur propre du métal, pas celle de la peinture
  diffuseColor.rgb = mix( hrBase * hrTex, vec3( 0.56, 0.55, 0.54 ), S.m * ( 1.0 - uPhys0.x ) );
  roughnessFactor *= S.r;
  metalnessFactor = max( metalnessFactor, S.m );
  #ifdef HR_NORMAL
    hrAO = S.o;
  #else
    hrAO = 0.8;                          // sans carte d'occlusion : la valeur moyenne des couches
  #endif
  hrNw = normalize( hrN + hrR * ( S.g - ( hrN * hrR ) * dot( S.g, hrN * hrR ) ) * uMap.y );
#else
  diffuseColor.rgb = hrBase;
#endif
#if defined( HR_WEAR ) || defined( HR_DIRT ) || defined( HR_MOSS )
{
  #ifdef HR_CURV
    float cv = vHrCurv;
  #else
    float cv = ( S.h - 0.5 ) * 1.4;      // sans attribut de courbure : le relief de la texture en tient lieu
  #endif
  #ifdef HR_WEAR
    float we = smoothstep( 0.35, 0.75, cv * 0.9 + ( S.h - 0.5 ) * 0.6 + ( S.mac - 0.5 ) * 0.5 ) * uAge.x;
    diffuseColor.rgb = mix( diffuseColor.rgb, mix( min( diffuseColor.rgb * 1.55 + 0.03, vec3( 0.8 ) ), vec3( 0.56, 0.55, 0.53 ), HR_WEAR_METAL ), we );
    metalnessFactor = mix( metalnessFactor, max( metalnessFactor, HR_WEAR_METAL ), we );
    roughnessFactor = mix( roughnessFactor, min( roughnessFactor, 0.45 + 0.4 * ( 1.0 - HR_WEAR_METAL ) ), we );
  #endif
  #ifdef HR_DIRT
    float di = clamp( ( smoothstep( 0.35, -0.45, cv ) * 0.8 + ( 1.0 - S.o ) * 0.8 + smoothstep( 0.45, 0.75, S.mac ) * 0.5 ) * uAge.y, 0.0, 1.0 );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.105, 0.080, 0.058 ), di * 0.75 );
    roughnessFactor = mix( roughnessFactor, 0.93, di ); metalnessFactor *= 1.0 - di * 0.85;
  #endif
  #ifdef HR_MOSS
    float mo = smoothstep( 0.55, 0.8, uAge.z * ( 0.45 + 0.4 * hrN.y + 0.35 * ( S.mac - 0.5 ) - 0.35 * ( S.h - 0.5 ) ) + 0.28 );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.085, 0.120, 0.028 ) * ( 0.55 + 0.9 * S.h ), mo );
    roughnessFactor = mix( roughnessFactor, 0.95, mo ); metalnessFactor *= 1.0 - mo;
  #endif
}
#endif
#ifdef HR_HOTCRACK
{
  float ho = smoothstep( 0.34, 0.06, S.h ) * uAge.w;  // creux incandescents : du rouge sombre à l'orange clair
  totalEmissiveRadiance += vec3( 6.0, 1.35 * ho, 0.16 * ho * ho ) * ho * ho;
}
#endif
#ifdef HR_WEATHER
{
  // sol mouillé : l'eau assombrit les matériaux poreux et lisse la surface ; frange humide au bord de l'eau
  float up = clamp( hrN.y, 0.0, 1.0 );
  float wet = max( uWet * ( 0.6 + 0.4 * up ), 0.75 * ( 1.0 - smoothstep( 0.05, 0.8, vHrW.y - uWaterLevel ) ) );
  float por = ( 1.0 - metalnessFactor ) * smoothstep( 0.25, 0.7, roughnessFactor );
  diffuseColor.rgb *= mix( 1.0, 0.48, wet * por );
  #ifdef HR_CHEAP
    wet *= 0.4;                          // sans normal map, une surface lissée ferait un miroir uniforme
  #endif
  roughnessFactor = mix( roughnessFactor, roughnessFactor * 0.42 + 0.02, wet );
  #if HR_WEATHER == 2
    // flaques : dans les creux de la texture et du terrain, seulement sur le plat
    float fl = smoothstep( 0.0, 0.14, uWet * 0.95 - S.h * 0.45 - S.mac * 0.55 ) * smoothstep( 0.965, 0.992, hrN.y );
    diffuseColor.rgb *= 1.0 - 0.45 * fl; roughnessFactor = mix( roughnessFactor, 0.045, fl ); metalnessFactor *= 1.0 - fl;
    hrNw = normalize( mix( hrNw, hrN, fl ) ); hrAO = mix( hrAO, 1.0, fl );
    // poussière déposée sur les faces horizontales et dans les creux
    float du = uDust * smoothstep( 0.25, 0.95, up ) * clamp( 1.15 - S.h, 0.2, 1.0 ) * ( 1.0 - uWet );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.46, 0.35, 0.23 ), du * 0.6 ); roughnessFactor = mix( roughnessFactor, 0.95, du * 0.8 ); metalnessFactor *= 1.0 - du * 0.7;
    // neige : s'accroche au plat et comble le relief
    float sn = uSnow * smoothstep( 0.40, 0.62, hrNw.y + ( S.mac - 0.5 ) * 0.45 - ( S.h - 0.5 ) * 0.22 );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.80, 0.83, 0.87 ), sn ); roughnessFactor = mix( roughnessFactor, 0.72, sn ); metalnessFactor *= 1.0 - sn;
    hrNw = normalize( mix( hrNw, hrN, sn * 0.7 ) ); hrAO = mix( hrAO, 1.0, sn * 0.7 );
  #endif
}
#endif
//HOOK_POST
// albédos physiquement plausibles : on borne sans changer la teinte
diffuseColor.rgb *= min( 1.0, 0.82 / max( max( diffuseColor.r, diffuseColor.g ), max( diffuseColor.b, 1e-3 ) ) );
diffuseColor.rgb = max( diffuseColor.rgb, vec3( 0.02 ) );
normal = normalize( ( viewMatrix * vec4( hrNw, 0.0 ) ).xyz );
#ifndef HR_CHEAP
{
  // anticrénelage spéculaire géométrique (Kaplanyan / Tokuyoshi) : la variance des normales dans le pixel élargit le lobe
  vec3 du = dFdx( hrNw ), dv = dFdy( hrNw );
  float va = min( 0.35 * ( dot( du, du ) + dot( dv, dv ) ), 0.18 ), r2 = roughnessFactor * roughnessFactor;
  roughnessFactor = sqrt( sqrt( clamp( r2 * r2 + va, 0.0, 1.0 ) ) );
}
#endif
`;

// ------------------------------------------------------------------ pixels : lumière (remplace les trois chunks de lumières)
export const FRAG_LIGHT = /* glsl */`
vec3 geometryPosition = - vViewPosition, geometryNormal = normal, geometryClearcoatNormal = vec3( 0.0 );
vec3 geometryViewDir = ( isOrthographic ) ? vec3( 0, 0, 1 ) : normalize( vViewPosition );
#ifdef USE_CLEARCOAT
  geometryClearcoatNormal = clearcoatNormal;
#endif
#if defined( USE_ANISOTROPY ) && HR_MAP >= 3
  // direction de brossage : l'horizontale de l'objet, sans dépendre des coordonnées de texture
  material.anisotropyT = normalize( cross( normal, ( viewMatrix * vec4( hrR[ 1 ], 0.0 ) ).xyz ) + vec3( 1e-4, 0.0, 0.0 ) );
  material.anisotropyB = cross( normal, material.anisotropyT );
#endif
#ifdef USE_IRIDESCENCE
  material.iridescence = saturate( material.iridescence );
  material.iridescenceFresnel = evalIridescence( 1.0, material.iridescenceIOR, saturate( dot( normal, geometryViewDir ) ), material.iridescenceThickness, material.specularColor );
  material.iridescenceF0 = Schlick_to_F0( material.iridescenceFresnel, 1.0, saturate( dot( normal, geometryViewDir ) ) );
#endif
IncidentLight directLight;
directLight.visible = true;
hrNw = inverseTransformDirection( normal, viewMatrix );         // un autre module a pu modifier normal entre-temps
float hrNV = saturate( dot( hrNw, hrV ) );

// --- éclairement indirect et visibilité du soleil : carte, instance, sonde ou ciel nu
float hrSun = 1.0;
vec3 hrE, hrSkyN = hrSky( hrNw );
#if defined( HR_LM )
  vec4 hrL = texture2D( uLightMap, vHrLm );
  hrSun = hrL.a;
  hrE = hrLightmap( hrL ) * clamp( hrLum( hrSkyN ) / max( hrLum( hrSky( hrN ) ), 1e-4 ), 0.5, 1.6 );  // le relief module la carte
#elif defined( HR_AGI )
  hrSun = vHrGI.a;
  hrE = vHrGI.rgb * clamp( hrLum( hrSkyN ) / max( hrLum( uSkySH[ 0 ] ) * 0.886227, 1e-4 ), 0.35, 1.6 );
#elif defined( HR_PROBE )
  hrSun = uProbeSun;
  hrE = max( uProbeSH[ 0 ] * 0.886227 + 1.023328 * ( uProbeSH[ 1 ] * hrNw.y + uProbeSH[ 2 ] * hrNw.z + uProbeSH[ 3 ] * hrNw.x ), vec3( 0.0 ) );
#else
  hrE = hrSkyN;
#endif
#ifdef USE_AOMAP
  hrAO *= ( texture2D( aoMap, vAoMapUv ).r - 1.0 ) * aoMapIntensity + 1.0;
#endif
float hrOcc = hrAO * dynOcclusion( vHrW, hrN );
// un point peu éclairé par le ciel (tunnel, surplomb) ne doit pas refléter le ciel non plus
float hrEnvVis = clamp( hrLum( hrE ) / max( hrLum( hrSkyN ), 1e-4 ), 0.0, 1.0 );

// --- soleil
float hrNL = dot( hrNw, uSunDir );
#ifdef HR_CLOUD
  hrSun *= vHrCloud;
#endif
#if defined( HR_FOLIAGE ) || defined( HR_SSS )
  if ( hrSun > 0.004 ) hrSun *= dynShadow( vHrW, hrN );
#else
  if ( hrSun > 0.004 && hrNL > 0.0 ) hrSun *= dynShadow( vHrW, hrN );
#endif
hrSun *= saturate( abs( hrNL ) + 2.0 * hrAO * hrAO - 1.0 );     // micro-ombres : l'AO de la texture masque le soleil rasant
directLight.color = uSunColor * hrSun;
directLight.direction = normalize( ( viewMatrix * vec4( uSunDir, 0.0 ) ).xyz );
RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
#ifdef HR_FOLIAGE
{
  // feuille mince : éclairée par derrière, plus un halo quand on regarde vers le soleil
  vec3 tr = directLight.color * ( 0.65 * saturate( - hrNL ) + 0.35 * saturate( hrNL * 0.5 + 0.5 ) * pow4( saturate( dot( hrV, - uSunDir ) ) ) * 2.0 ) + hrSky( - hrNw ) * 0.35 * hrEnvVis * hrOcc;
  reflectedLight.directDiffuse += tr * BRDF_Lambert( material.diffuseColor ) * uFol.rgb * uFol.a;
}
#endif
#ifdef HR_SSS
{
  // diffusion sous la surface préintégrée : enveloppement par canal (le rouge porte plus loin), moins le lambertien déjà compté
  vec3 wr = uSss.rgb * uSss.a * 0.5, wl = saturate( ( hrNL + wr ) / ( ( 1.0 + wr ) * ( 1.0 + wr ) ) );
  reflectedLight.directDiffuse += directLight.color * ( wl - saturate( hrNL ) ) * BRDF_Lambert( material.diffuseColor );
  reflectedLight.directDiffuse += directLight.color * uSss.rgb * uSss.a * 0.35 * pow4( saturate( dot( hrV, - normalize( uSunDir + hrNw * 0.35 ) ) ) ) * BRDF_Lambert( material.diffuseColor );
}
#endif

// --- lumières dynamiques : décroissance physique, fenêtre à la portée
#if HR_DYN > 0
  for ( int i = 0; i < HR_DYN; i ++ ) {
    if ( i >= uDynCount ) break;
    vec3 l = uDynPos[ i ].xyz - vHrW;
    float d2 = dot( l, l ), q = d2 / ( uDynPos[ i ].w * uDynPos[ i ].w );
    if ( q >= 1.0 ) continue;
    q = 1.0 - q * q;
    directLight.color = uDynCol[ i ] * ( q * q / ( d2 + 0.25 ) );
    directLight.direction = normalize( ( viewMatrix * vec4( l, 0.0 ) ).xyz );
    RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  }
#endif

// --- indirect
vec2 hrAB = DFGApprox( normal, geometryViewDir, material.roughness );
reflectedLight.directSpecular *= 1.0 + material.specularColor * ( 1.0 / max( hrAB.x + hrAB.y, 0.15 ) - 1.0 );  // diffusion multiple du lobe direct
vec3 hrDc = material.diffuseColor;
vec3 hrAOc = max( vec3( hrOcc ), ( ( hrOcc * ( 2.0404 * hrDc - 0.3324 ) + ( -4.7951 * hrDc + 0.6417 ) ) * hrOcc + ( 2.7552 * hrDc + 0.6903 ) ) * hrOcc );  // AO colorée multi-rebonds (Jimenez)
vec3 hrEo = hrE * hrAOc;
#ifdef HR_CHEAP
  // sans relief ni micro-ombres, le reflet rasant du soleil blanchirait les sols mats
  reflectedLight.directSpecular *= 1.0 - 0.8 * material.roughness;
  // palier « basse » : diffus + teinte de Fresnel du ciel, sans lecture d'environnement
  reflectedLight.indirectDiffuse += hrEo * BRDF_Lambert( material.diffuseColor );
  reflectedLight.indirectSpecular += hrE * RECIPROCAL_PI * hrOcc * ( material.specularColor * hrAB.x + hrAB.y );
#else
  vec3 hrRf = reflect( - hrV, hrNw );
  #ifdef USE_ANISOTROPY
    vec3 hrBt = inverseTransformDirection( material.anisotropyB, viewMatrix );
    vec3 hrBn = normalize( mix( normalize( cross( cross( hrBt, hrV ), hrBt ) ), hrNw, pow2( pow2( 1.0 - material.anisotropy * ( 1.0 - material.roughness ) ) ) ) );
    hrRf = reflect( - hrV, hrBn );
  #endif
  float hrHz = saturate( 1.0 + 1.6 * dot( hrRf, hrN ) );        // horizon : pas de reflet venu de sous la surface
  hrRf = normalize( mix( hrRf, hrNw, material.roughness * material.roughness ) );
  float hrSO = computeSpecularOcclusion( hrNV, hrOcc, material.roughness ) * hrHz * hrHz;
  vec3 hrCc = vec3( 0.0 );
  #ifdef USE_CLEARCOAT
    hrCc = hrEnv( reflect( - hrV, hrN ), material.clearcoatRoughness ) * hrEnvVis;
  #endif
  RE_IndirectSpecular( hrEnv( hrRf, material.roughness ) * hrSO * hrEnvVis, hrEo, hrCc, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
#endif
//HOOK_LIGHT
`;

// Greffe sur le shader de three. hooks : { fragPars, base, post, light, vertPars, vert }.
export function assemble(shader, hooks) {
  const h = hooks || {};
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\n' + VERT_PARS + (h.vertPars || ''))
    .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_WIND)
    .replace('#include <project_vertex>', (h.vert || '') + '\n' + VERT_MAIN + '#include <project_vertex>')
    .replace('#include <shadowmap_pars_vertex>', '').replace('#include <shadowmap_vertex>', '');
  const surface = FRAG_SURFACE.replace('//HOOK_BASE', h.base || '').replace('//HOOK_POST', h.post || '');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\n' + FRAG_PARS + (h.fragPars || ''))
    .replace('#include <shadowmap_pars_fragment>', FRAG_PARS2)
    .replace('#include <aomap_pars_fragment>', '#ifdef USE_AOMAP\n uniform sampler2D aoMap; uniform float aoMapIntensity;\n#endif')
    .replace('#include <lights_physical_fragment>', surface + '\n#include <lights_physical_fragment>')
    .replace('#include <lights_fragment_begin>', FRAG_LIGHT.replace('//HOOK_LIGHT', h.light || ''))
    .replace('#include <lights_fragment_maps>', '').replace('#include <lights_fragment_end>', '').replace('#include <aomap_fragment>', '');
}
