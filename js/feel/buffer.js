// Tampon d'entrées : un appui trop bref ou fait un peu trop tôt n'est jamais perdu, et l'arbitrage
// réparation / boost / frein se fait au dernier appui (la réparation s'annule instantanément).
const HOLD = { boost: 0.28, repair: 0.3 }; // durée (s) pendant laquelle un appui reste valable

export class InputBuffer {
  constructor() {
    this.t = { boost: 0, repair: 0 };       // temps restant de l'appui mémorisé
    this.was = { boost: false, repair: false, brake: false };
    this.cancel = false;                    // réparation annulée tant que boost / frein sont tenus
    this.throttleAge = -1;                  // depuis combien de temps le gaz est enfoncé (départ canon), -1 = relâché
    this.sawIdle = false;                   // le gaz a été relâché au moins une fois sur la grille
    this.out = {};
  }

  // Renvoie une copie (réutilisée) de l'entrée, avec boost et repair arbitrés. canBoost : le boost peut partir maintenant.
  apply(inp, dt, canBoost = true) {
    const o = Object.assign(this.out, inp);
    const brake = inp.brake > 0.5;
    const pb = inp.boost && !this.was.boost, pr = inp.repair && !this.was.repair, pk = brake && !this.was.brake;
    for (const k in HOLD) {
      if (inp[k] && !this.was[k]) this.t[k] = HOLD[k];
      else if (this.t[k] > 0) this.t[k] = Math.max(0, this.t[k] - dt);
    }
    this.was.boost = !!inp.boost; this.was.repair = !!inp.repair; this.was.brake = brake;

    o.boost = !!inp.boost || (this.t.boost > 0 && canBoost);
    o.repair = !!inp.repair || this.t.repair > 0;
    // dernier appui gagnant
    if (pb || pk) { this.cancel = true; this.t.repair = 0; }
    if (pr) { this.cancel = false; this.t.boost = 0; }
    if (!o.boost && !brake) this.cancel = false;
    if (o.repair && this.cancel) o.repair = false;
    else if (o.repair) o.boost = false;

    if (inp.throttle > 0.5) this.throttleAge = this.throttleAge < 0 ? 0 : this.throttleAge + dt;
    else { this.throttleAge = -1; this.sawIdle = true; }
    return o;
  }
}
