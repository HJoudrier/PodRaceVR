// Paramètre audio lissé : n'envoie une automation que si la valeur a vraiment changé. À 30 mises à jour par
// seconde, la plupart des paramètres ne coûtent alors rien (important sur téléphone et casque).
export class Param {
  constructor(param, eps = 0.01) {
    this.p = param;
    this.eps = eps;              // écart relatif minimal
    this.v = param.value;
  }
  to(v, t, tau = 0.05) {
    if (!Number.isFinite(v)) return; // une valeur invalide lèverait une exception et figerait la boucle de jeu
    if (Math.abs(v - this.v) <= this.eps * Math.max(Math.abs(v), Math.abs(this.v), 0.02)) return;
    this.v = v;
    this.p.setTargetAtTime(v, t, tau);
  }
}

// Paramètre recalculé tous les 128 échantillons (3 ms) au lieu de chacun : inaudible, et un filtre balayé coûte alors
// trois fois moins cher.
export function coarse(param) { try { param.automationRate = 'k-rate'; } catch (e) { /* vieux navigateur */ } }
