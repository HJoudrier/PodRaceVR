// Réserve de lumières dynamiques : tout le jeu peut en demander (réacteurs, explosions, flammes, tirs) ;
// chaque image, seules les T.dynLights plus importantes pour la caméra sont envoyées aux shaders.
import * as THREE from 'three';
import { G, MAX_DYN } from './shared.js';
import { T } from './tier.js';

class LightPool {
  constructor() { this.list = []; this._c = new THREE.Color(); }
  // Lumière persistante : objet à déplacer librement ({ pos, color, intensity, range }), à retirer par remove().
  add(color = 0xffffff, intensity = 10, range = 20) {
    const l = { pos: new THREE.Vector3(), color: new THREE.Color(color), intensity, range, life: Infinity, age: 0, score: 0 };
    this.list.push(l);
    return l;
  }
  // Lumière brève (éclair d'explosion, tir) qui s'éteint en `life` secondes.
  flash(pos, color, intensity, range, life = 0.25) {
    const l = this.add(color, intensity, range);
    l.pos.copy(pos); l.life = life;
    return l;
  }
  remove(l) { const i = this.list.indexOf(l); if (i >= 0) this.list.splice(i, 1); }
  clear() { this.list.length = 0; }
  update(camPos, dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const l = this.list[i];
      l.age += dt;
      if (l.age >= l.life) { this.list.splice(i, 1); continue; }
      const fade = l.life === Infinity ? 1 : 1 - l.age / l.life;
      l.k = l.intensity * fade * fade;
      l.score = (l.k * l.range) / (l.pos.distanceToSquared(camPos) + 100);
    }
    this.list.sort((a, b) => b.score - a.score);
    const n = Math.min(this.list.length, T.dynLights, MAX_DYN);
    for (let i = 0; i < n; i++) {
      const l = this.list[i];
      G.uDynPos.value[i].set(l.pos.x, l.pos.y, l.pos.z, l.range);
      G.uDynCol.value[i].set(l.color.r * l.k, l.color.g * l.k, l.color.b * l.k);
    }
    G.uDynCount.value = n;
  }
}
export const dynLights = new LightPool();
