// Chef d'orchestre du décor d'un circuit : relief, requêtes de hauteur, et appel des modules js/world/*.
import * as THREE from 'three';
import { buildSky, updateSky } from './world/sky.js';
import { buildTerrain } from './world/terrain.js';
import { buildWater, updateWater } from './world/water.js';
import { buildProps, updateProps } from './world/scatter.js';
import { buildStartArea } from './world/startArea.js';
import { Weather, Traffic } from './weather.js';
import { lerp, smoothstep, noise2 } from './util.js';

// Grille spatiale des échantillons de piste : distance rapide à la piste pour le terrain et le décor.
class TrackGrid {
  constructor(track, cell = 60, every = 4) {
    this.track = track;
    this.cell = cell;
    this.map = new Map();
    for (let i = 0; i < track.N; i += every) {
      const k = this.key(Math.floor(track.px[i] / cell), Math.floor(track.pz[i] / cell));
      let arr = this.map.get(k);
      if (!arr) { arr = []; this.map.set(k, arr); }
      arr.push(i);
    }
  }
  key(cx, cz) { return cx * 100003 + cz; }
  nearest(x, z, maxR = 300) {
    const c = this.cell, t = this.track;
    const cx = Math.floor(x / c), cz = Math.floor(z / c);
    const rr = Math.ceil(maxR / c);
    let bd = maxR * maxR, bi = -1;
    for (let dx = -rr; dx <= rr; dx++) {
      for (let dz = -rr; dz <= rr; dz++) {
        const arr = this.map.get(this.key(cx + dx, cz + dz));
        if (!arr) continue;
        for (const i of arr) {
          const ex = x - t.px[i], ez = z - t.pz[i];
          const d = ex * ex + ez * ez;
          if (d < bd) { bd = d; bi = i; }
        }
      }
    }
    return { d: Math.sqrt(bd), i: bi };
  }
}

function disposeTree(root) {
  root.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of mats) {
      if (m.userData && m.userData.shared) continue;
      if (m.map) m.map.dispose();
      m.dispose();
    }
  });
}

export class Environment {
  constructor(scene, track, opts = {}) {
    this.scene = scene;
    this.density = opts.density ?? 1; // densité du décor selon la qualité graphique
    this.track = track;
    this.theme = track.theme;
    this.grid = new TrackGrid(track);
    let cx = 0, cz = 0;
    for (let i = 0; i < track.N; i++) { cx += track.px[i]; cz += track.pz[i]; }
    this.center = new THREE.Vector3(cx / track.N, 0, cz / track.N);
    this.group = new THREE.Group();
    this.group.name = 'environment';
    scene.add(this.group);
    const th = this.theme;
    this.elevated = th.elevated || null;
    this.waterLevel = track.waterLevel !== null ? track.waterLevel : -Infinity;
    this.amp = (th.dunes && th.dunes.amp) ?? 1;
    this.freq = (th.dunes && th.dunes.freq) ?? 1;
    // niveau de base des dunes : autour de la piste, ou juste au-dessus de l'eau pour faire apparaître lacs et lagons
    this.baseline = th.water && !this.elevated ? this.waterLevel + 4.5 * this.amp : track.avgY;
  }

  dunes(x, z) {
    const f = this.freq;
    const r = 1 - Math.abs(noise2(x * 0.0017 * f + 3.3, z * 0.0024 * f - 1.2));
    return (10 * r * r - 4 + 3 * noise2(x * 0.006 * f, z * 0.005 * f) + 1.2 * noise2(x * 0.02, z * 0.017)) * this.amp;
  }

  heightAt(x, z) {
    if (this.elevated) return this.elevated.floorY;
    const n = this.grid.nearest(x, z, 300);
    const d = this.baseline + this.dunes(x, z);
    if (n.i < 0) return d - 1.6;
    const t = this.track;
    let ty = t.py[n.i] - 1.6;
    // sous un pont ou le trou d'un saut, le sol plonge : eau, lave ou ravin
    if (t.deck[n.i] || t.gap[n.i]) {
      ty = t.waterLevel !== null ? Math.min(t.waterLevel - 7, t.py[n.i] - 12) : t.py[n.i] - 38;
    }
    const b = smoothstep(95, 285, n.d);
    return lerp(ty, d - 1.6, b);
  }

  // Le décor ne doit ni traverser la colline d'un tunnel ni encombrer un pont.
  blockedBySection(nn) {
    if (nn.i < 0) return false;
    const t = this.track, ne = t.width[nn.i] / 2;
    if (t.tunnel[nn.i] && nn.d < ne + 85) return true;
    if ((t.deck[nn.i] || t.gap[nn.i] || t.embank[nn.i]) && nn.d < ne + 24) return true;
    return false;
  }

  build() {
    const th = this.theme;
    buildSky(this);
    buildTerrain(this);
    if (th.water) buildWater(this);
    buildProps(this);
    buildStartArea(this);
    this.weather = new Weather(this.group, th.weather);
    this.traffic = th.traffic ? new Traffic(this.group, this.track, th.traffic) : null;
    return this;
  }

  // n = nombre de feux rouges allumés (0..5), go = vert
  setStartLights(n, go = false) {
    if (!this.startLights) return;
    this.startLights.forEach((l, k) => {
      l.material.color.set(go ? 0x3cff6a : k < n ? 0xff2a1a : 0x331111);
    });
  }

  update(camera, dt = 0, pixelScale = 400, covered = false) {
    const camPos = camera.getWorldPosition(this._cam || (this._cam = new THREE.Vector3()));
    updateSky(this, camPos, dt);
    updateWater(this, camPos, dt);
    updateProps(this, camera, camPos, dt);
    if (this.weather) for (const l of this.weather.layers) l.points.visible = !covered; // pas de pluie dans un tunnel
    if (this.weather && this.weather.layers.length && !covered) {
      this.weather.update(dt, camPos, pixelScale);
    }
    if (this.traffic) this.traffic.update(dt);
  }

  dispose() {
    if (this.weather) this.weather.dispose();
    if (this.traffic) this.traffic.dispose();
    this.scene.remove(this.group);
    disposeTree(this.group);
  }
}

export { disposeTree };
