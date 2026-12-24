// Effets visuels du jeu : façade des événements (chocs, tirs, incendies, poussière, explosions) vers le système de particules GPU
// (js/gfx/fx/particles.js), les corps rigides (debris.js) et les lumières dynamiques. L'aspect est décrit dans emitters.js.
import * as THREE from 'three';
import { Particles } from './gfx/fx/particles.js';
import { TYPE_NAMES } from './gfx/fx/emitters.js';
import { debris } from './gfx/fx/debris.js';
import { dynLights } from './gfx/lights.js';
import { T } from './gfx/tier.js';

const _p = new THREE.Vector3(), _d = new THREE.Vector3(), _c = new THREE.Color(), UP = new THREE.Vector3(0, 1, 0);

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.parts = new Particles(scene);
    this.quality = 1;
    this.lineStretch = 1;     // allongement des traînées (réglage « flou de vitesse »)
    this.decals = null;       // décalcomanies du lot MAT (voir docs/rendu/VFX.md) ; sinon brûlures en particules couchées
    this.track = null;
    this._o = { vel: null, dir: null, k: 1, reach: 1, size: 1, floor: 0, tint: null, alpha: 1, only: null };
    debris.attach(scene, this);
  }

  // Sol analytique (rebonds) et couleur de la poussière du circuit.
  setTrack(track) {
    if (this.track === track) return;
    this.track = track;
    debris.setTrack(track);
    const th = track.theme;
    this.parts.dust.set(th.ground.base).lerp(_c.set(th.shoulder), 0.5);
    const hsl = {}; this.parts.dust.getHSL(hsl);           // une poussière est plus claire et moins saturée que son sol
    this.parts.dust.setHSL(hsl.h, hsl.s * 0.62, Math.min(0.78, hsl.l * 0.85 + 0.16));
    this.parts.lineU.uTint.value.copy(this.parts.dust);
  }

  // 0.4 (basse) .. 1 (haute) : capacité, densité des salves, taille à l'écran
  setQuality(f) { this.quality = f; this.parts.configure(f); }
  setPixelScale() { /* les tailles sont en mètres dans le vertex shader */ }
  clear() { this.parts.clear(); debris.clear(); }

  // Options réutilisées (aucune allocation par image)
  opt(floor, vel = null, k = 1, size = 1, reach = 1) {
    const o = this._o; o.floor = floor; o.vel = vel; o.k = k; o.size = size; o.reach = reach; o.dir = null; o.tint = null; o.alpha = 1; o.only = null;
    return o;
  }

  sparks(pos, dir, n = 20, speed = 30) {
    const o = this.opt(pos.y - 1.5, null, n * (0.4 + 0.6 * this.quality), 1, speed * 0.62);
    o.dir = dir;
    this.parts.play('sparks', pos, o);
    if (n >= 20 && T.dynLights) dynLights.flash(pos, 0xffb060, 5 + n * 0.25, 13, 0.16);
  }

  flash(pos, color = 0xffffff, size = 6) {
    const o = this.opt(pos.y - 2, null, 1, size * 0.55);
    o.tint = _c.set(color);
    this.parts.play('flash', pos, o);
    if (T.dynLights) dynLights.flash(pos, color, size * 3.5, size * 3.5, 0.18);
  }

  // Jet de flammes ponctuel (style = { core, edge }) : braises et volutes le long de dir ; le corps du jet est un volume (hazards.js)
  flameJet(pos, dir, len, style, n = 6, strength = 1) {
    const o = this.opt(pos.y - 1.8, null, n * 0.34, strength, len * 1.5);
    o.dir = dir;
    this.parts.play('jetember', pos, o);
  }

  // Veilleuse d'un jet pendant l'alerte
  pilot(pos, dir, style) {
    const o = this.opt(pos.y - 1.8, null, 1, 1, 18);
    o.dir = dir;
    this.parts.play(style.edge === 0xc8300a ? 'pilotlight' : 'steam', pos, o);
  }

  fire(pos, vel) { this.parts.play('burning', pos, this.opt(pos.y - 1.6, vel)); }

  smoke(pos, vel, dark = 0.5) { this.parts.play(dark > 0.5 ? 'smoke' : 'haze', pos, this.opt(pos.y - 1.6, vel, 1, 0.75 + dark * 0.4)); }

  // Panache derrière les réacteurs : bouffées, tourbillons de sillage, gravillons soulevés hors piste
  dust(pos, vel, amount = 1) {
    const r = Math.random(), o = this.opt(pos.y - 0.25, vel, 1, 0.75 + amount * 0.25);
    o.alpha = Math.min(1, 0.55 + amount * 0.4);
    this.parts.play(r < 0.24 ? 'vortex' : 'dust', pos, o);
    if (amount > 1 && r > 0.4) this.parts.play('grit', pos, this.opt(pos.y - 0.25, vel, 2));
  }

  // Souffle des répulseurs sur le sol : couronne rasante, visible à basse vitesse
  downwash(pos, vel, k = 1) { const o = this.opt(pos.y, vel); o.alpha = k; this.parts.play('downwash', pos, o); }
  steam(pos, vel) { this.parts.play('steam', pos, this.opt(pos.y - 1.6, vel)); }

  // Impact au sol ; à la surface de l'eau, c'est une gerbe
  impactDust(pos) {
    const t = this.track;
    if (t && t.theme.water && !t.theme.water.lava && t.waterLevel !== null && pos.y < t.waterLevel + 0.8) this.splash(pos);
    else this.parts.play('impact', pos, this.opt(pos.y - 0.2));
  }
  landing(pos, vel, k = 1) { this.parts.play('landing', pos, this.opt(pos.y - 0.2, vel, k)); }
  splash(pos) { this.parts.play('splash', pos, this.opt(pos.y - 0.4, null, 0.6)); }

  // Choc contre un rocher : éclats, gravillons, poussière. n = nombre d'éclats
  rockHit(pos, vel, n = 8) { this.parts.play('impact', pos, this.opt(pos.y - 1.2, vel)); debris.rocks(pos, vel, n); }

  // Tir : éclair, étincelles et fumée dans l'axe du canon
  muzzle(pos, dir, color) {
    const o = this.opt(pos.y - 3);
    o.dir = dir; o.tint = _c.set(color).lerp(WHITE, 0.25);
    this.parts.play('muzzle', pos, o);
    if (T.dynLights) dynLights.flash(pos, color, 26, 26, 0.12);
  }

  // Fragment d'épave qui glisse ou rebondit ; traînée de fumée ou de feu derrière lui
  skid(pos, vel) { this.parts.play('impact', pos, this.opt(pos.y, vel, 0.45, 0.7)); this.parts.play('sparks', pos, this.opt(pos.y, vel, 5, 0.9, 9)); }
  trail(pos, vel, burning, floor) { this.parts.play(burning ? 'trailfire' : 'trail', pos, this.opt(floor, vel)); }

  explosion(pos) {
    const t = this.track, q = t ? t.query(pos.x, pos.z, -1, this._q || (this._q = {})) : null;
    const floor = q && !q.gap ? q.y : pos.y - 1.7;
    const hit = q && !q.gap && Math.abs(pos.y - q.y) <= 8;
    if (hit) this.scorch(_p.set(pos.x, q.y + 0.3, pos.z), 4.6);     // d'abord la brûlure : elle reste sous le feu
    this.parts.play('explosion', pos, this.opt(floor));
    if (T.dynLights) {
      dynLights.flash(_p.copy(pos).addScaledVector(UP, 2), 0xffc080, 160, 70, 0.35);
      dynLights.flash(_p, 0xff6a20, 60, 55, 1.6);
    }
    if (!hit) return;
    _p.set(pos.x, q.y + 0.3, pos.z);
    this.parts.play('wreckfire', _p, this.opt(q.y));
    debris.rocks(_p, null, 12, 0.3, 14);
  }

  // Brûlure au sol : décalcomanie si le lot MAT la fournit, sinon particule couchée de longue durée
  scorch(pos, size) {
    if (this.decals && T.decals) { this.decals.add('brulure', _d.copy(pos), UP, size * 1.6, Math.random() * 6.28, 40); return; }
    this.parts.spawn(SCORCH, pos.x, pos.y, pos.z, 0, 0, 0, 24, size / 2.8, pos.y - 0.3, 1, 1, 1, 1);
  }

  // dt, position caméra, vecteur vitesse du joueur, vitesse scalaire, boost, hauteur du sol
  update(dt, camPos, vel, speed, boost, groundY) {
    debris.update(dt);
    this.parts.update(dt, camPos, vel, speed, boost, groundY, this.lineStretch);
  }
}
const WHITE = new THREE.Color(1, 1, 1), SCORCH = TYPE_NAMES.indexOf('scorch');
