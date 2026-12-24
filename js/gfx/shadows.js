// Ombres dynamiques du soleil : seuls les objets mobiles projettent (les ombres du décor sont précalculées par BAKE).
//  - T.cascades > 0 : cartes d'ombres en cascade dans un atlas, filtrage matériel (PCF), pénombre variable (PCSS) en ultra ;
//  - sinon : capsules analytiques (2 réacteurs + cockpit par glisseur), sans aucune passe de rendu (VR, basse).
// Les capsules servent aussi, à tous les paliers, d'occlusion ambiante douce sous les glisseurs.
//
// Utilisation dans un matériau : Object.assign(shader.uniforms, shadowUniforms) ; defines = shadowDefines() ;
// insérer `shadowChunk` avant main() ; soleil *= dynShadow(P, N) ; indirect *= dynOcclusion(P, N) (P, N en repère monde).
import * as THREE from 'three';
import { G, MAX_CAPS } from './shared.js';
import { T } from './tier.js';

const MAX_CASCADES = 3;
const LAYER = 5;                 // calque three des maillages projeteurs
const SPLITS = { 1: [1], 2: [0.24, 1], 3: [0.12, 0.36, 1] };

// Noms préfixés : aucun conflit avec les uniforms de G déclarés par les matériaux.
export const shadowUniforms = {
  hrShadowMap: { value: null },                                   // atlas de profondeur (comparaison matérielle)
  hrShadowZ: { value: null },                                     // même profondeur lisible (PCSS)
  hrShadowMat: { value: Array.from({ length: MAX_CASCADES }, () => new THREE.Matrix4()) },
  hrShadowBias: { value: Array.from({ length: MAX_CASCADES }, () => new THREE.Vector4()) }, // texel monde, 1/étendue z, rayon monde
  hrShadowOn: { value: 0 },
  hrShadowSun: G.uSunDir,
  hrCaps: G.uCaps,
  hrCapCount: G.uCapCount,
};

export function shadowDefines() {
  return {
    HR_CASCADES: T.cascades,
    HR_SHADOW_TEXEL: (1 / Math.max(1, T.shadowMap)).toFixed(8),
    HR_PCSS: T.name === 'ultra' ? 1 : 0,
    HR_PCF9: T.name === 'moyenne' ? 0 : 1,
    HR_CAPSULES: T.capsuleShadows ? 1 : 0,
  };
}

export const shadowChunk = /* glsl */`
uniform vec3 hrShadowSun;
#if HR_CAPSULES == 1
  uniform vec4 hrCaps[ ${MAX_CAPS * 2} ];
  uniform int hrCapCount;
#endif
#if HR_CASCADES > 0
  uniform highp sampler2DShadow hrShadowMap;
  uniform highp mat4 hrShadowMat[ ${MAX_CASCADES} ];
  uniform highp vec4 hrShadowBias[ ${MAX_CASCADES} ];
  uniform float hrShadowOn;
  #if HR_PCSS == 1
    uniform highp sampler2D hrShadowZ;
  #endif
  // u, v dans la cascade ; l'atlas est une rangée de HR_CASCADES carrés
  float hrTap( vec2 uv, float z, float c ) {
    uv = clamp( uv, vec2( 1.5 * HR_SHADOW_TEXEL ), vec2( 1.0 - 1.5 * HR_SHADOW_TEXEL ) );
    return texture( hrShadowMap, vec3( ( uv.x + c ) / float( HR_CASCADES ), uv.y, z ) );
  }
  float hrFilter( vec3 s, float c, vec4 info ) {
    #if HR_PCSS == 1
      float rot = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) * 6.2831853;
      // recherche des bloqueurs, puis pénombre proportionnelle à la distance au bloqueur (demi-angle du soleil : ~0,5 degré, élargi)
      float zb = 0.0, nb = 0.0, search = 0.35 / info.z;
      for ( int i = 0; i < 8; i ++ ) {
        float a = float( i ) * 2.3999632 + rot; vec2 o = vec2( cos( a ), sin( a ) ) * sqrt( ( float( i ) + 0.5 ) / 8.0 ) * search;
        vec2 uv = clamp( s.xy + o, vec2( 0.0 ), vec2( 1.0 ) );
        float d = textureLod( hrShadowZ, vec2( ( uv.x + c ) / float( HR_CASCADES ), uv.y ), 0.0 ).r;
        if ( d < s.z ) { zb += d; nb += 1.0; }
      }
      if ( nb < 0.5 ) return 1.0;
      float pen = clamp( ( s.z - zb / nb ) / info.y * 0.035, 0.02, 0.5 ) / info.z;
      pen = max( pen, 1.2 * HR_SHADOW_TEXEL );
      float l = 0.0;
      for ( int i = 0; i < 16; i ++ ) {
        float a = float( i ) * 2.3999632 + rot;
        l += hrTap( s.xy + vec2( cos( a ), sin( a ) ) * sqrt( ( float( i ) + 0.5 ) / 16.0 ) * pen, s.z, c );
      }
      return l / 16.0;
    #elif HR_PCF9 == 1
      // noyau 5x5 en 9 lectures bilinéaires comparées
      vec2 t = vec2( HR_SHADOW_TEXEL ) * 1.4;
      float l = hrTap( s.xy, s.z, c ) * 4.0;
      l += ( hrTap( s.xy + vec2( t.x, 0.0 ), s.z, c ) + hrTap( s.xy - vec2( t.x, 0.0 ), s.z, c ) + hrTap( s.xy + vec2( 0.0, t.y ), s.z, c ) + hrTap( s.xy - vec2( 0.0, t.y ), s.z, c ) ) * 2.0;
      l += hrTap( s.xy + t, s.z, c ) + hrTap( s.xy - t, s.z, c ) + hrTap( s.xy + vec2( t.x, -t.y ), s.z, c ) + hrTap( s.xy + vec2( -t.x, t.y ), s.z, c );
      return l / 16.0;
    #else
      vec2 t = vec2( HR_SHADOW_TEXEL ) * 1.1;
      return 0.25 * ( hrTap( s.xy + t, s.z, c ) + hrTap( s.xy - t, s.z, c ) + hrTap( s.xy + vec2( t.x, -t.y ), s.z, c ) + hrTap( s.xy + vec2( -t.x, t.y ), s.z, c ) );
    #endif
  }
  float hrCascade( int i, vec3 P, vec3 N, out float edge ) {
    // décalage le long de la normale, plus fort quand la lumière rase la surface
    float nl = clamp( dot( N, hrShadowSun ), 0.0, 1.0 );
    vec3 s = ( hrShadowMat[ i ] * vec4( P + N * hrShadowBias[ i ].x * ( 0.6 + 2.4 * ( 1.0 - nl ) ), 1.0 ) ).xyz;
    vec2 d = abs( s.xy - 0.5 ) * 2.0;
    edge = max( d.x, d.y );
    if ( edge >= 1.0 || s.z <= 0.0 || s.z >= 1.0 ) { edge = 1.0; return 1.0; }
    return hrFilter( s, float( i ), hrShadowBias[ i ] );
  }
#endif

#if HR_CAPSULES == 1
  // ombre douce d'une capsule pour une lumière directionnelle : distance minimale entre le rayon et le segment
  float hrCapsules( vec3 P, vec3 N ) {
    float l = 1.0;
    for ( int i = 0; i < ${MAX_CAPS}; i ++ ) {
      if ( i >= hrCapCount ) break;
      vec4 A = hrCaps[ i * 2 ], B = hrCaps[ i * 2 + 1 ];
      vec3 ba = B.xyz - A.xyz, oa = P - A.xyz;
      float bd = dot( ba, hrShadowSun ), bb = dot( ba, ba ), od = dot( oa, hrShadowSun ), ob = dot( oa, ba );
      float y = clamp( ( ob - od * bd ) / max( bb - bd * bd, 1e-4 ), 0.0, 1.0 );
      vec3 q = A.xyz + ba * y - P;
      float t = dot( q, hrShadowSun );
      if ( t <= 0.0 ) continue;
      float d = length( q - hrShadowSun * t );
      float w = 0.12 + 0.06 * t;                         // pénombre plus large loin de l'objet
      l *= 1.0 - B.w * ( 1.0 - smoothstep( -w, w, d - A.w ) ) * smoothstep( 0.0, 0.4, t );
    }
    return l;
  }
#endif

// Visibilité du soleil derrière les objets mobiles (1 = éclairé).
float dynShadow( vec3 P, vec3 N ) {
  #if HR_CASCADES > 0
    if ( hrShadowOn < 0.5 ) return 1.0;
    float e, l = hrCascade( 0, P, N, e );
    #if HR_CASCADES > 1
      if ( e > 0.85 ) {
        // fondu entre cascades sur les derniers 15 %
        float e1, l1 = hrCascade( 1, P, N, e1 );
        #if HR_CASCADES > 2
          if ( e1 > 0.85 ) { float e2, l2 = hrCascade( 2, P, N, e2 ); l2 = mix( l2, 1.0, smoothstep( 0.85, 1.0, e2 ) ); l1 = mix( l1, l2, smoothstep( 0.85, 1.0, e1 ) ); }
        #else
          l1 = mix( l1, 1.0, smoothstep( 0.85, 1.0, e1 ) );
        #endif
        l = mix( l, l1, smoothstep( 0.85, 1.0, e ) );
      }
    #else
      l = mix( l, 1.0, smoothstep( 0.85, 1.0, e ) );
    #endif
    return l;
  #elif HR_CAPSULES == 1
    return hrCapsules( P, N );
  #else
    return 1.0;
  #endif
}

// Occlusion ambiante des glisseurs proches (1 = rien au-dessus) : angle solide approché de chaque capsule.
float dynOcclusion( vec3 P, vec3 N ) {
  float o = 1.0;
  #if HR_CAPSULES == 1
    for ( int i = 0; i < ${MAX_CAPS}; i ++ ) {
      if ( i >= hrCapCount ) break;
      vec4 A = hrCaps[ i * 2 ], B = hrCaps[ i * 2 + 1 ];
      vec3 ba = B.xyz - A.xyz;
      vec3 d = A.xyz + ba * clamp( dot( P - A.xyz, ba ) / dot( ba, ba ), 0.0, 1.0 ) - P;
      float l2 = max( dot( d, d ), A.w * A.w );
      o *= 1.0 - B.w * 0.8 * clamp( dot( d, N ) * inversesqrt( l2 ), 0.0, 1.0 ) * A.w * A.w / l2;
    }
  #endif
  return o;
}
`;

const _v = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _c = new THREE.Vector3();
const _bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

class DynamicShadows {
  constructor() {
    this.scene = new THREE.Scene();
    this.scene.matrixWorldAutoUpdate = false;  // les matrices sont celles de la scène du jeu
    this.cams = Array.from({ length: MAX_CASCADES }, () => { const c = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); c.layers.set(LAYER); return c; });
    this.roots = [];
    this.rt = null;
    this.key = '';
    this.near = [];
  }

  // Déclare un objet mobile : ses maillages opaques projettent une ombre (flammes, halos et contours exclus).
  addCaster(root) {
    root.traverse((o) => {
      const m = o.material;
      if (!o.isMesh || Array.isArray(m) || m.transparent || m.side === THREE.BackSide || o.userData.noShadow) return;
      o.layers.enable(LAYER);
    });
    if (!this.roots.includes(root)) this.roots.push(root);
  }
  removeCaster(root) { const i = this.roots.indexOf(root); if (i >= 0) this.roots.splice(i, 1); }
  clear() { this.roots.length = 0; G.uCapCount.value = 0; shadowUniforms.hrShadowOn.value = 0; }

  dispose() {
    if (this.rt) { this.rt.depthTexture.dispose(); this.rt.dispose(); this.rt = null; }
    this.key = '';
    shadowUniforms.hrShadowMap.value = null; shadowUniforms.hrShadowZ.value = null;
  }

  ensure(renderer) {
    const pcss = T.name === 'ultra', key = T.cascades + '|' + T.shadowMap + '|' + pcss;
    if (key === this.key) return;
    this.dispose();
    this.key = key;
    if (!T.cascades) return;
    const S = T.shadowMap, w = S * T.cascades;
    const depth = new THREE.DepthTexture(w, S, THREE.UnsignedIntType);
    depth.compareFunction = THREE.LessEqualCompare;
    depth.minFilter = depth.magFilter = THREE.LinearFilter;
    this.rt = new THREE.WebGLRenderTarget(w, S, {
      depthTexture: depth, format: THREE.RedFormat, type: pcss ? THREE.FloatType : THREE.UnsignedByteType,
      minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false,
    });
    this.rt.scissorTest = true;
    // biais de pente matériel + décalage le long de la normale à la lecture (hrCascade)
    const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: pcss, fog: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 2 });
    if (pcss) {
      mat.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <dithering_fragment>', 'gl_FragColor = vec4( gl_FragCoord.z );'); };
      mat.customProgramCacheKey = () => 'hr-shadow-z';
    }
    this.scene.overrideMaterial = mat;
    shadowUniforms.hrShadowMap.value = depth;
    shadowUniforms.hrShadowZ.value = pcss ? this.rt.texture : null;
    renderer.initRenderTarget(this.rt); // une carte d'ombre jamais rendue ferait échouer tous les dessins
  }

  // Contexte graphique perdu : la carte sera recréée à l'image suivante
  forget() { this.dispose(); this.key = ''; }

  // Écrit les capsules des glisseurs les plus proches de la caméra : [réacteur gauche, réacteur droit, cockpit].
  writeCapsules(racers, camPos) {
    const max = Math.min(T.capsules, MAX_CAPS);
    let n = 0;
    if (max) {
      const near = this.near;
      near.length = 0;
      for (const r of racers) if (r.model && r.model.root.visible && !r.destroyed) { r._capD = r.model.root.position.distanceToSquared(camPos); near.push(r); }
      near.sort((a, b) => a._capD - b._capD);
      for (const r of near) {
        if (n + 3 > max || r._capD > 160 * 160) break;
        const m = r.model, look = m.look, R = look.rad * (look.engine === 'twin' ? 1.35 : 1.05), h = look.len * 0.5 - R * 0.6;
        const fade = 1 - THREE.MathUtils.smoothstep(Math.sqrt(r._capD), 110, 160);
        for (const e of m.engines) this.capsule(n++, e.group, 0, 0, -h, h, R, fade);
        this.capsule(n++, m.cockpit, 0, 0, -2.4, 1.2, 0.72, fade);
      }
    }
    G.uCapCount.value = n;
  }
  capsule(i, obj, x, y, z0, z1, r, k) {
    const c = G.uCaps.value;
    _v.set(x, y, z0).applyMatrix4(obj.matrixWorld); c[i * 2].set(_v.x, _v.y, _v.z, r);
    _v.set(x, y, z1).applyMatrix4(obj.matrixWorld); c[i * 2 + 1].set(_v.x, _v.y, _v.z, k);
  }

  // À appeler avant le rendu de la scène.
  update(renderer, camera, racers) {
    this.ensure(renderer);
    camera.getWorldPosition(_c);
    for (const r of this.roots) r.updateMatrixWorld();
    this.writeCapsules(racers, _c);
    if (!T.cascades) return;
    const near2 = (T.shadowDistance + 40) ** 2;
    // les objets instanciés (pillards, trafic) ont leur position dans les instances, pas dans la racine
    const list = this.scene.children;
    list.length = 0;
    for (const r of this.roots) if (r.visible && r.parent && (r.isInstancedMesh || r.position.distanceToSquared(_c) < near2)) list.push(r);
    const on = list.length > 0 && G.uSunDir.value.y > 0.02;
    shadowUniforms.hrShadowOn.value = on ? 1 : 0;
    if (!on) return;

    const S = T.shadowMap, L = G.uSunDir.value, splits = SPLITS[T.cascades], D = T.shadowDistance;
    // base du soleil, stable d'une image à l'autre
    _z.copy(L).normalize();
    _x.set(0, 1, 0).cross(_z); if (_x.lengthSq() < 1e-4) _x.set(1, 0, 0); _x.normalize();
    _y.crossVectors(_z, _x);
    const tan = Math.tan((camera.fov * Math.PI) / 360), diag2 = tan * tan * (1 + camera.aspect * camera.aspect);
    camera.getWorldDirection(_v);
    const prevRT = renderer.getRenderTarget(), xr = renderer.xr.enabled;
    renderer.xr.enabled = false;
    let n0 = 0;
    for (let i = 0; i < T.cascades; i++) {
      const n1 = splits[i] * D;
      // sphère englobante de la tranche de pyramide : son rayon ne dépend pas de l'orientation (pas de scintillement)
      const mid = Math.min(n1, 0.5 * (n0 + n1) * (1 + diag2));
      const rad = Math.ceil(Math.sqrt(Math.max((n1 - mid) ** 2 + n1 * n1 * diag2, (n0 - mid) ** 2 + n0 * n0 * diag2)) * 4) / 4;
      const cam = this.cams[i], texel = (2 * rad) / S;
      const px = _c.x + _v.x * mid, py = _c.y + _v.y * mid, pz = _c.z + _v.z * mid;
      // centre aligné sur la grille de texels dans le repère du soleil
      const a = Math.round((px * _x.x + py * _x.y + pz * _x.z) / texel) * texel;
      const b = Math.round((px * _y.x + py * _y.y + pz * _y.z) / texel) * texel;
      const c = px * _z.x + py * _z.y + pz * _z.z;
      const back = rad + 90;             // projeteurs situés entre le soleil et la tranche (pillards sur les crêtes)
      cam.left = cam.bottom = -rad; cam.right = cam.top = rad; cam.near = 0; cam.far = back + rad + 20;
      cam.position.set(_x.x * a + _y.x * b + _z.x * (c + back), _x.y * a + _y.y * b + _z.y * (c + back), _x.z * a + _y.z * b + _z.z * (c + back));
      cam.matrix.makeBasis(_x, _y, _z).setPosition(cam.position);
      cam.quaternion.setFromRotationMatrix(cam.matrix);
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
      shadowUniforms.hrShadowMat.value[i].multiplyMatrices(_bias, cam.projectionMatrix).multiply(cam.matrixWorldInverse);
      shadowUniforms.hrShadowBias.value[i].set(texel, 1 / cam.far, 2 * rad, 0);
      this.rt.viewport.set(i * S, 0, S, S);
      this.rt.scissor.set(i * S, 0, S, S);
      renderer.setRenderTarget(this.rt);
      renderer.render(this.scene, cam);
      n0 = n1;
    }
    renderer.xr.enabled = xr;
    renderer.setRenderTarget(prevRT);
  }
}
export const dynShadows = new DynamicShadows();

// ?debug=shadows : receveur de démonstration (sol gris sous le joueur) montrant ombres et occlusion dynamiques.
export function shadowReceiver() {
  const m = new THREE.ShaderMaterial({
    uniforms: { ...shadowUniforms }, defines: shadowDefines(),
    vertexShader: 'varying vec3 vP; varying vec3 vN; void main() { vec4 w = modelMatrix * vec4( position, 1.0 ); vP = w.xyz; vN = normalize( mat3( modelMatrix ) * normal ); gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `varying vec3 vP; varying vec3 vN;\n${shadowChunk}
      void main() {
        vec3 N = normalize( vN );
        float sun = max( 0.0, dot( N, hrShadowSun ) ) * dynShadow( vP, N ), sky = 0.35 * dynOcclusion( vP, N );
        gl_FragColor = vec4( vec3( 0.42 ) * ( sun * vec3( 1.6, 1.5, 1.35 ) + sky * vec3( 0.75, 0.9, 1.2 ) ), 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(90, 160).rotateX(-Math.PI / 2), m);
  mesh.name = 'debug-ombres';
  return mesh;
}
