// Profondeur de champ à bokeh circulaire, en demi-résolution (hangar et écran d'arrivée seulement).
// Le cercle de confusion vient des équations d'une vraie caméra : focale déduite du champ de vision et de la hauteur du
// capteur, ouverture, distance de mise au point. À 25 m, un vrai capteur 24x36 ne montrerait presque aucun flou :
// `format` agrandit la caméra (équivalent d'une chambre grand format) pour obtenir le rendu « photo de studio ».
import * as THREE from 'three';
import { fullscreenMaterial } from './graph.js';
import { IGN } from './depthfx.js';

export const CAMERA = { sensor: 0.024, aperture: 2.0, format: 9 };

const FRAG = /* glsl */`
  uniform sampler2D tColor; uniform highp sampler2D tZ; uniform vec2 uSize; uniform vec2 uLensK; uniform float uMax; ${IGN}
  varying vec2 vUv;
  // rayon du cercle de confusion signé (fraction de la hauteur d'image) : uLensK = ( ouverture x focale / capteur, mise au point )
  float coc( float z ) { return clamp( uLensK.x * ( z - uLensK.y ) / max( z, 0.1 ) * 0.5, -uMax, uMax ); }
  void main() {
    float c0 = coc( texture2D( tZ, vUv ).r );
    vec3 sum = min( texture2D( tColor, vUv ).rgb, vec3( 40.0 ) ); float ws = 1.0, maxNear = max( 0.0, -c0 );
    float rot = ign( gl_FragCoord.xy ) * 6.2831853;
    vec2 asp = vec2( uSize.y / uSize.x, 1.0 );
    // spirale d'or : 36 échantillons régulièrement répartis sur le disque
    for ( int i = 1; i <= 36; i ++ ) {
      float r = sqrt( float( i ) / 36.0 ) * uMax, a = float( i ) * 2.3999632 + rot;
      vec2 uv = vUv + vec2( cos( a ), sin( a ) ) * asp * r;
      float cs = coc( texture2D( tZ, uv ).r );
      // un échantillon ne bave sur ce pixel que si son propre cercle l'atteint ; un fond flou ne déborde pas sur un sujet net
      float reach = cs > 0.0 ? min( cs, max( abs( c0 ), 0.0 ) ) : -cs;
      float w = smoothstep( r - 0.0025, r + 0.0025, reach );
      sum += min( texture2D( tColor, uv ).rgb, vec3( 40.0 ) ) * w; ws += w;
      maxNear = max( maxNear, -cs * w );
    }
    gl_FragColor = vec4( sum / ws, max( abs( c0 ), maxNear ) / uMax );
  }`;

export class Dof {
  constructor() {
    this.mat = fullscreenMaterial(FRAG, { tColor: { value: null }, tZ: { value: null }, uSize: { value: new THREE.Vector2() }, uLensK: { value: new THREE.Vector2() }, uMax: { value: 0.014 } });
  }
  // fov vertical en degrés, distance de mise au point en mètres
  focus(fov, dist) {
    const f = CAMERA.sensor / 2 / Math.tan((fov * Math.PI) / 360) * CAMERA.format;   // focale (m)
    const A = f / CAMERA.aperture;                                                    // diamètre de la pupille
    const S = Math.max(dist, f * 1.5);
    this.mat.uniforms.uLensK.value.set((A * f) / (S - f) / (CAMERA.sensor * CAMERA.format), S);
  }
  pass(w, h) {
    this.mat.uniforms.uSize.value.set(w >> 1, h >> 1);
    return { name: 'profondeur de champ', reads: ['color', 'z2'], out: 'dof', target: { w: Math.max(1, w >> 1), h: Math.max(1, h >> 1), format: 'rgba16f' }, mat: this.mat, bind: (u, tex) => { u.tColor.value = tex('color'); u.tZ.value = tex('z2'); } };
  }
}
