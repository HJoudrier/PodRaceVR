// Paramètre audio lissé : n'envoie une automation que si la valeur a vraiment changé. À 30 mises à jour par
// seconde, la plupart des paramètres ne coûtent alors rien (important sur téléphone et casque).
export class Param {
  constructor(param, eps = 0.01) {
    this.p = param;
    this.eps = eps;              // écart relatif minimal
    this.v = param.value;
  }
  to(v, t, tau = 0.05) {
    if (Math.abs(v - this.v) <= this.eps * Math.max(Math.abs(v), Math.abs(this.v), 0.02)) return;
    this.v = v;
    this.p.setTargetAtTime(v, t, tau);
  }
}

// Position d'un AudioPanner ou d'un AudioListener, lissée (les vieux navigateurs n'ont que setPosition).
export function place(node, x, y, z, t, tau = 0.02) {
  if (node.positionX) {
    node.positionX.setTargetAtTime(x, t, tau); node.positionY.setTargetAtTime(y, t, tau); node.positionZ.setTargetAtTime(z, t, tau);
  } else node.setPosition(x, y, z);
}
export function placeNow(node, x, y, z, t) {
  if (node.positionX) {
    for (const [p, v] of [[node.positionX, x], [node.positionY, y], [node.positionZ, z]]) { p.cancelScheduledValues(t); p.setValueAtTime(v, t); }
  } else node.setPosition(x, y, z);
}
