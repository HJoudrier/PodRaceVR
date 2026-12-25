// Décalcomanies : brûlures, impacts, fissures, huile, éraflures, marquages. Quads posés sur les surfaces, instanciés, un seul
// appel de rendu, éclairés comme le reste (soleil, ciel, éclairage précalculé échantillonné à la pose).
//   scene.add(decals.build())  une fois par circuit ; decals.add('brulure', pos, normale, taille, rotation, durée) ; decals.clear()
import * as THREE from 'three';
import { T } from '../tier.js';
import { bake } from '../bake.js';
import { G } from '../shared.js';
import { pbr } from './index.js';
import { requestDecals } from './textures.js';

const KINDS = ['brulure', 'impact', 'fissure', 'huile', 'eraflure', 'fleche', 'bande', 'poussiere']; // ordre de l'atlas 4 x 2
const FADE = 2.5; // secondes de disparition

const VERT_PARS = /* glsl */`
attribute vec4 aDec;                                   // case, naissance, durée, opacité
uniform float uTime; varying vec2 vDuv; varying float vDop; varying vec3 vDt; varying vec3 vDb;`;
const VERT = /* glsl */`
  vDuv = ( vec2( mod( aDec.x, 4.0 ), floor( aDec.x / 4.0 ) ) + 0.02 + 0.96 * ( position.xz + 0.5 ) ) / vec2( 4.0, 2.0 );
  vDop = aDec.w * clamp( ( aDec.y + aDec.z - uTime ) / ${FADE.toFixed(1)}, 0.0, 1.0 );
  vDt = normalize( instanceMatrix[ 0 ].xyz ); vDb = normalize( instanceMatrix[ 2 ].xyz );
  if ( vDop <= 0.0 ) transformed = vec3( 0.0 );        // expirée : quad dégénéré, aucun pixel`;
const FRAG_PARS = /* glsl */`
uniform sampler2D tDecA; uniform sampler2D tDecN; varying vec2 vDuv; varying float vDop; varying vec3 vDt; varying vec3 vDb;`;
const BASE = /* glsl */`
  vec4 dA = texture2D( tDecA, vDuv );
  hrBase = dA.rgb; diffuseColor.a = dA.a * vDop;`;
const POST = (nrm) => (nrm ? /* glsl */`
  vec4 dN = texture2D( tDecN, vDuv );
  hrNw = normalize( hrN + ( vDt * ( dN.x * 2.0 - 1.0 ) + vDb * ( dN.y * 2.0 - 1.0 ) ) * 1.3 );
  roughnessFactor = dN.z; hrAO = dN.w;` : 'roughnessFactor = 0.85;');

class Decals {
  constructor() { this.mesh = null; this.max = 0; this.next = 0; }

  build() {
    this.dispose();
    const g = this.group = new THREE.Group();
    g.name = 'decals';
    if (!T.decals) return g;
    requestDecals();
    this.max = T.name === 'moyenne' || T.name === 'vr' ? 96 : 256;
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.dec = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 4), 4);
    this.gi = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 4), 4);
    geo.setAttribute('aDec', this.dec);
    geo.setAttribute('aGI', this.gi);
    const mat = pbr({
      color: 0xffffff, roughness: 1, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
      instanceGI: true, weather: false,
      hooks: { key: 'decal' + (T.normalMaps ? 'N' : ''), vertPars: VERT_PARS, vert: VERT, fragPars: FRAG_PARS, base: BASE, post: POST(T.normalMaps) },
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, this.max);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.next = 0;
    g.add(this.mesh);
    return g;
  }

  // size : côté en mètres, ou [largeur, longueur] ; rot : angle autour de la normale ; life : secondes (Infinity = permanente)
  add(kind, pos, normal, size = 4, rot = 0, life = 20, opacity = 1) {
    const m = this.mesh, k = KINDS.indexOf(kind);
    if (!m || k < 0) return;
    const i = this.next;
    this.next = (this.next + 1) % this.max; // la plus ancienne cède sa place
    if (m.count < this.max) m.count = Math.max(m.count, i + 1);
    const w = size.length ? size[0] : size, l = size.length ? size[1] : size;
    _y.copy(normal).normalize();
    _x.set(Math.cos(rot), 0, -Math.sin(rot)).addScaledVector(_y, -_x.dot(_y));
    if (_x.lengthSq() < 1e-3) _x.set(0, 1, 0);
    _x.normalize();
    _z.crossVectors(_x, _y);
    _m.makeBasis(_x.multiplyScalar(w), _y, _z.multiplyScalar(l)).setPosition(pos.x + _y.x * 0.02, pos.y + _y.y * 0.02, pos.z + _y.z * 0.02);
    m.setMatrixAt(i, _m);
    this.dec.setXYZW(i, k, G.uTime.value, life === Infinity ? 1e9 : life, opacity);
    const s = bake.sample(pos.x, pos.y, pos.z, _s);
    this.gi.setXYZW(i, s.r, s.g, s.b, s.sun);
    for (const [a, n] of [[m.instanceMatrix, 16], [this.dec, 4], [this.gi, 4]]) { a.addUpdateRange(i * n, n); a.needsUpdate = true; }
  }

  clear() { this.next = 0; if (this.mesh) this.mesh.count = 0; }
  dispose() {
    if (this.group) { this.group.removeFromParent(); this.group = null; }
    if (!this.mesh) return;
    this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.mesh.dispose();
    this.mesh = null;
  }
}
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _m = new THREE.Matrix4(), _s = {};
export const decals = new Decals();
