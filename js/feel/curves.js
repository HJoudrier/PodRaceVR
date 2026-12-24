// Courbes d'interpolation, ressorts et réponses de manche partagés par la caméra, la physique et les commandes.
import { clamp, noise1 } from '../util.js';

export const easeInOut = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * t * (t * (6 * t - 15) + 10));
export const easeOut = (t) => 1 - (1 - clamp(t, 0, 1)) ** 3;

// Ressort amorti intégré en Euler implicite : stable quel que soit dt, sans allocation.
// s = { x, v } ; w = pulsation (rad/s) ; z = amortissement (1 = critique, < 1 = dépasse puis revient).
export const spring = (x = 0) => ({ x, v: 0 });
export function springTo(s, target, w, z, dt) {
  const w2 = w * w;
  s.v = (s.v + dt * w2 * (target - s.x)) / (1 + 2 * z * w * dt + w2 * dt * dt);
  s.x += s.v * dt;
  return s.x;
}
export function springReset(s, x = 0) { s.x = x; s.v = 0; }

// Réponse d'un manche : zone morte, saturation un peu avant la butée (manches usés), courbe progressive.
// k = part cubique : 0 = linéaire ; plus k est grand, plus le centre est précis.
export function stick(v, dead = 0.12, k = 0.4, sat = 0.96) {
  const a = Math.abs(v);
  if (a <= dead) return 0;
  const x = Math.min(1, (a - dead) / (sat - dead));
  return Math.sign(v) * (x * (1 - k) + x * x * x * k);
}
// Gâchette analogique : petite zone morte et butée franche.
export const trigger = (v, dead = 0.05, sat = 0.95) => clamp((v - dead) / (sat - dead), 0, 1);

// Secousse cohérente dans [-1, 1] : deux octaves de bruit lissé, continue d'une image à l'autre.
export const shakeNoise = (t, ch) => noise1(t + ch * 37.7) * 0.7 + noise1(t * 2.3 + ch * 91.3) * 0.3;
