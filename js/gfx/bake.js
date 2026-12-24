// Éclairage précalculé d'un circuit (assets/bake/<id>.*, produit par tools/bake). Tant qu'aucun fichier n'est
// présent, toutes les requêtes renvoient un éclairage neutre et cohérent : ciel en SH et soleil visible.
import * as THREE from 'three';
import { G } from './shared.js';

export const bake = {
  ready: false, id: null,
  // Charge les données ; ne lève jamais d'erreur si elles sont absentes.
  async load(id) { this.id = id; this.ready = false; return false; },
  dispose() {},
  // Éclairage indirect + visibilité du soleil en un point (pour les instances). out = { r, g, b, sun }
  sample(x, y, z, out = {}) {
    const c = G.uSkySH.value[0];
    out.r = c.x * 0.886; out.g = c.y * 0.886; out.b = c.z * 0.886; out.sun = 1;
    return out;
  },
  // Sonde SH d'ordre 1 pour un objet mobile. sh = 4 Vector3 (convention THREE) ; renvoie la visibilité du soleil 0..1.
  probe(x, y, z, sh) {
    for (let i = 0; i < 4; i++) sh[i].copy(G.uSkySH.value[i]);
    return 1;
  },
};
export const makeSH4 = () => [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
