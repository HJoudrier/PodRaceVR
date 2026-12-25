// Chef d'orchestre du décor d'un circuit : relief, requêtes de hauteur, et appel des modules js/world/*.
import * as THREE from 'three';
import { buildSky, updateSky } from './world/sky.js';
import { Relief, terrainSteps } from './world/terrain.js';
import { buildWater, updateWater } from './world/water.js';
import { propsSteps, updateProps } from './world/scatter.js';
import { buildStartArea, updateStartArea } from './world/startArea.js';
import { Weather, Traffic } from './weather.js';
import { biomeOf } from './gfx/geo/biomes.js';
import { cliffGround } from './spatial/cliff.js';

// Grille spatiale des échantillons de piste : distance rapide à la piste pour le terrain et le décor.
// Recherche par anneaux de cellules, arrêtée dès que l'anneau suivant ne peut plus contenir de point plus proche.
class TrackGrid {
  constructor(track, cell = 60, every = 4) {
    this.track = track; this.cell = cell;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < track.N; i += every) { x0 = Math.min(x0, track.px[i]); x1 = Math.max(x1, track.px[i]); z0 = Math.min(z0, track.pz[i]); z1 = Math.max(z1, track.pz[i]); }
    this.x0 = Math.floor(x0 / cell); this.z0 = Math.floor(z0 / cell);
    this.w = Math.floor(x1 / cell) - this.x0 + 1; this.h = Math.floor(z1 / cell) - this.z0 + 1;
    const lists = Array.from({ length: this.w * this.h }, () => []);
    for (let i = 0; i < track.N; i += every) lists[(Math.floor(track.pz[i] / cell) - this.z0) * this.w + Math.floor(track.px[i] / cell) - this.x0].push(i);
    this.start = new Int32Array(lists.length + 1);
    const flat = [];
    lists.forEach((l, k) => { this.start[k] = flat.length; flat.push(...l); });
    this.start[lists.length] = flat.length;
    this.items = Int32Array.from(flat);
  }
  nearest(x, z, maxR = 300, out = { d: 0, i: -1 }) {
    const c = this.cell, t = this.track, w = this.w, h = this.h;
    const cx = Math.floor(x / c) - this.x0, cz = Math.floor(z / c) - this.z0, rr = Math.ceil(maxR / c);
    const inX = Math.min(x / c - Math.floor(x / c), 1 - (x / c - Math.floor(x / c))), inZ = Math.min(z / c - Math.floor(z / c), 1 - (z / c - Math.floor(z / c)));
    const edge = Math.min(inX, inZ) * c; // distance au bord de la cellule courante
    let bd = maxR * maxR, bi = -1;
    for (let r = 0; r <= rr; r++) {
      if (r > 0) { const m = edge + (r - 1) * c; if (m * m > bd) break; }
      for (let j = Math.max(0, cz - r); j <= Math.min(h - 1, cz + r); j++) {
        const full = j === cz - r || j === cz + r;
        for (let i = cx - r; i <= cx + r; i += full || r === 0 ? 1 : 2 * r) {
          if (i < 0 || i >= w) continue;
          const k = j * w + i;
          for (let q = this.start[k]; q < this.start[k + 1]; q++) {
            const s = this.items[q], ex = x - t.px[s], ez = z - t.pz[s], d = ex * ex + ez * ez;
            if (d < bd) { bd = d; bi = s; }
          }
        }
      }
    }
    out.d = Math.sqrt(bd); out.i = bi;
    return out;
  }
}

function disposeTree(root) {
  root.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.isInstancedMesh) o.dispose();
    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of mats) {
      if (m.userData && m.userData.shared) continue;
      if (m.map) m.map.dispose();
      m.dispose();
    }
  });
}

// feux de départ (émission HDR)
const LIGHT = { off: new THREE.Color(0x2a0d0d), red: new THREE.Color(0xff2a1a).multiplyScalar(6), go: new THREE.Color(0x3cff6a).multiplyScalar(5) };

export class Environment {
  // Constructible sans DOM ni WebGL : tools/bake relit heightAt et placeProps en Node.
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
    this.biome = biomeOf(track.def.id);
    this.ground = th.panorama === 'falls' ? cliffGround(track) : null; // falaises sous une piste suspendue
    this.relief = new Relief(this);
  }

  // Hauteur du sol (m) : fonction pure, identique à tous les paliers, sans DOM (relue hors ligne par tools/bake).
  heightAt(x, z) { return this.relief.height(x, z); }

  // Le décor ne doit ni traverser la colline d'un tunnel ni encombrer un pont.
  blockedBySection(nn) {
    if (nn.i < 0) return false;
    const t = this.track, ne = t.width[nn.i] / 2;
    if (t.tunnel[nn.i] && nn.d < ne + 85) return true;
    if ((t.deck[nn.i] || t.gap[nn.i] || t.embank[nn.i]) && nn.d < ne + 24) return true;
    return false;
  }

  build() {
    const it = this.steps();
    while (!it.next().done);
    return this;
  }

  // Même construction, en rendant la main au navigateur entre les étapes (écran de chargement fluide sur téléphone).
  async buildAsync() {
    const it = this.steps();
    while (!it.next().done) await new Promise((r) => setTimeout(r));
    return this;
  }

  * steps() {
    const th = this.theme;
    buildSky(this); yield;
    yield* terrainSteps(this); yield;
    if (th.water) buildWater(this);
    yield* propsSteps(this);
    buildStartArea(this); yield;
    this.weather = new Weather(this.group, th.weather);
    this.traffic = th.traffic ? new Traffic(this.group, this.track, th.traffic) : null;
  }

  // n = nombre de feux rouges allumés (0..5), go = vert
  setStartLights(n, go = false) {
    if (!this.startLights) return;
    const m = this.startLights;
    for (let k = 0; k < m.count; k++) m.setColorAt(k, go ? LIGHT.go : k < n ? LIGHT.red : LIGHT.off);
    m.instanceColor.needsUpdate = true;
  }

  update(camera, dt = 0, pixelScale = 400, covered = false) {
    const camPos = camera.getWorldPosition(this._cam || (this._cam = new THREE.Vector3()));
    updateSky(this, camPos, dt);
    updateWater(this, camPos, dt);
    updateProps(this, camera, camPos, dt);
    updateStartArea(this, camPos);
    if (this.weather) for (const l of this.weather.layers) l.points.visible = !covered; // pas de pluie dans un tunnel
    if (this.weather && this.weather.layers.length && !covered) {
      this.weather.update(dt, camPos, pixelScale);
    }
    if (this.traffic) this.traffic.update(dt);
  }

  dispose() {
    if (this.weather) this.weather.dispose();
    if (this.traffic) this.traffic.dispose();
    if (this.props) this.props.dispose();
    this.scene.remove(this.group);
    disposeTree(this.group);
  }
}

export { disposeTree };
