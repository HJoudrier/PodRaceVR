// Régulateur de budget d'image : mesure le temps d'image lissé et ajuste d'abord la résolution interne, puis le niveau
// d'allègement des passes (pipeline.level), sans jamais recompiler de shader.
//
// La cadence est bloquée sur l'écran (vsync) : on ne voit pas directement la marge disponible. Quand la carte graphique
// donne son temps réel (EXT_disjoint_timer_query), on s'en sert ; sinon on tente une remontée après une période calme et,
// si elle échoue, on attend deux fois plus longtemps avant la suivante.
const SCALES = [1, 0.92, 0.85, 0.77, 0.7, 0.62, 0.55];

export class Governor {
  constructor() { this.enabled = true; this.reset(); }

  // hz : cadence visée (72, 90 ou 120 en VR ; 60 à l'écran, même sur un écran 120 Hz : la netteté passe d'abord)
  reset(hz = 60) {
    this.period = 1 / hz;
    this.step = 0; this.level = 0;
    this.acc = 0; this.n = 0;
    this.calm = 0;           // secondes sans dépassement
    this.wait = 6;           // calme exigé avant de tenter une remontée
    this.hold = 1.5;         // délai après un changement (les cibles sont réallouées)
    this.raised = false;
    this.ref = 0;            // temps d'image à pleine résolution, au premier dépassement
  }
  get scale() { return SCALES[this.step]; }

  // dt : intervalle réel entre deux images (s) ; gpu : temps GPU mesuré (s) ou 0. Renvoie true si un réglage a changé.
  update(dt, gpu, maxLevel) {
    if (!this.enabled || dt > 0.4) { this.acc = this.n = 0; return false; } // onglet en veille, chargement
    this.acc += dt;
    if (++this.n < 45) return false;
    const span = this.acc, mean = span / this.n, T = this.period;
    this.acc = this.n = 0;
    if (this.hold > 0) { this.hold -= span; return false; }
    if (mean > T * 1.12) {
      if (!this.step && !this.level) this.ref = mean;
      else if (this.ref && this.step === 3 && !this.level && mean > this.ref * 0.93) {
        // 40 % de pixels en moins sans aucun gain : la cadence est bridée par l'appareil (économie d'énergie, écran 50 Hz)
        this.period = mean; this.ref = 0; this.step = 0; this.hold = 0.5; this.calm = 0; this.raised = false;
        return true;
      }
      this.calm = 0;
      if (this.raised) this.wait = Math.min(120, this.wait * 2);
      this.raised = false;
      return this.shift(+1, maxLevel);
    }
    this.calm += span;
    const room = gpu ? gpu < T * 0.6 && this.calm > 2 : this.calm > this.wait;
    if (room && (this.step || this.level)) { this.calm = 0; this.raised = true; return this.shift(-1, maxLevel); }
    if (this.calm > this.wait) this.raised = false;
    return false;
  }

  // Ordre des sacrifices : résolution jusqu'à 77 %, puis effets, puis résolution jusqu'à 55 %.
  shift(d, maxLevel) {
    const { step, level } = this;
    if (d > 0) {
      if (step < 3) this.step++; else if (level < maxLevel) this.level++; else if (step < SCALES.length - 1) this.step++;
    } else if (step > 3) this.step--; else if (level > 0) this.level--; else if (step > 0) this.step--;
    this.hold = 0.5;
    return step !== this.step || level !== this.level;
  }
}
