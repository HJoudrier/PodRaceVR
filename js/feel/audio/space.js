// Place d'un son autour de l'auditeur : panoramique, distance, derrière. Remplace les PannerNode du navigateur : en
// mouvement, chacun coûte 1 à 2 % d'un coeur de serveur (dix fois un filtre), de quoi étouffer le fil audio d'un
// téléphone ou d'un casque, et un fil audio en retard, c'est le son qui se coupe.
import { clamp } from '../../util.js';

export function locate(L, p, out) {
  const dx = p.x - L.pos.x, dy = (p.y || 0) - (L.pos.y || 0), dz = p.z - L.pos.z, f = L.fwd;
  const dist = Math.hypot(dx, dy, dz) || 1, flat = Math.hypot(f.x, f.z) || 1;
  out.dist = dist;
  out.pan = clamp(((dz * f.x - dx * f.z) / flat / dist) * 0.92 * Math.min(1, dist / 7), -1, 1);
  out.back = clamp(-(dx * f.x + dy * f.y + dz * f.z) / dist, 0, 1); // 1 = juste derrière : plus sourd
  return out;
}

// Atténuation : pleine puissance jusqu'à ref mètres, puis inverse de la distance.
export const falloff = (dist, ref, roll = 1) => ref / (ref + roll * Math.max(0, dist - ref));
