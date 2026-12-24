// Retour haptique : un même motif joué sur le téléphone (vibreur), la manette (double moteur) et les manettes
// du casque (impulsion gauche / droite). input.js fournit les périphériques, la course joue les motifs.
import { clamp } from '../util.js';

// force : 0..1 ; ms : durée ; fort / faible : moteur grave / aigu de la manette ; tel : motif du téléphone (ms)
const PATTERNS = {
  hit: { ms: 140, low: 1, high: 0.5, tel: (k) => Math.round(15 + 75 * k) },
  heavy: { ms: 260, low: 1, high: 0.8, tel: (k) => [Math.round(40 + 60 * k), 25, Math.round(30 + 40 * k)] },
  laser: { ms: 170, low: 0.6, high: 1, tel: () => [45, 30, 45] },
  flame: { ms: 220, low: 0.4, high: 1, tel: () => [40, 20, 40] },
  land: { ms: 160, low: 1, high: 0.2, tel: (k) => Math.round(20 + 70 * k) },
  boost: { ms: 180, low: 0.5, high: 0.7, tel: () => 25 },
  graze: { ms: 60, low: 0, high: 0.6, tel: () => 12 },
  lap: { ms: 120, low: 0.2, high: 0.5, tel: () => [20, 40, 20] },
  tick: { ms: 40, low: 0, high: 0.5, tel: () => 10 },
  go: { ms: 260, low: 0.8, high: 0.8, tel: () => 60 },
  destroyed: { ms: 700, low: 1, high: 1, tel: () => [200, 80, 300] },
  fall: { ms: 500, low: 0.8, high: 0.4, tel: () => [120, 60, 200] },
};

class Haptics {
  constructor() {
    this.enabled = true;   // réglage du joueur (settings.haptics)
    this.phone = false;    // commandes tactiles affichées
    this.pad = null;       // manette classique active
    this.left = null; this.right = null; // actionneurs des manettes du casque
    this.busy = 0;         // un motif ponctuel est en cours : la vibration continue se tait
    this.next = 0;
    this.count = 0;        // nombre de motifs joués (tests)
  }

  // side : -1 gauche, 1 droite, 0 les deux
  play(name, force = 1, side = 0) {
    const p = PATTERNS[name];
    if (!this.enabled || !p) return;
    const k = clamp(force, 0.15, 1);
    this.busy = p.ms / 1000;
    this.count++;
    if (this.phone && navigator.vibrate) { try { navigator.vibrate(p.tel(k)); } catch (e) { /* refusé par le navigateur */ } }
    this.rumble(p.low * k, p.high * k, p.ms);
    this.pulse(k * (side > 0 ? 0.35 : 1), k * (side < 0 ? 0.35 : 1), p.ms);
  }

  rumble(low, high, ms) {
    const a = this.pad && this.pad.vibrationActuator;
    if (a && a.playEffect) a.playEffect('dual-rumble', { duration: ms, strongMagnitude: clamp(low, 0, 1), weakMagnitude: clamp(high, 0, 1) }).catch(() => {});
  }

  pulse(l, r, ms) {
    if (this.left && l > 0.01) this.left.pulse(clamp(l, 0, 1), ms)?.catch?.(() => {});
    if (this.right && r > 0.01) this.right.pulse(clamp(r, 0, 1), ms)?.catch?.(() => {});
  }

  // Vibration continue (8 fois par seconde) : raclage, boost, surchauffe et réacteur malade du bon côté.
  // Pas sur téléphone : un vibreur à masse tournante y serait pénible et viderait la batterie.
  update(dt, p) {
    this.busy -= dt;
    this.next -= dt;
    if (!this.enabled || this.busy > 0 || this.next > 0 || p.destroyed || !(this.pad || this.left || this.right)) return;
    this.next = 0.12;
    const d = p.damage;
    const base = (p.scraping > 0.5 ? 0.45 : 0) + (p.boost ? 0.14 : 0) + (d.heat > 75 ? 0.1 : 0);
    const l = base + (d.fire.engineL ? 0.3 : d.health.engineL < 35 ? 0.12 : 0);
    const r = base + (d.fire.engineR ? 0.3 : d.health.engineR < 35 ? 0.12 : 0);
    if (l + r < 0.02) return;
    this.rumble(Math.max(l, r) * 0.5, Math.max(l, r), 140);
    this.pulse(l, r, 130);
  }
}

export const haptics = new Haptics();
