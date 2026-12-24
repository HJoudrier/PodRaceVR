// Bruits rapides (table de 256 valeurs, aucune fonction trigonométrique) pour le relief et la sculpture des décors.
import { mulberry32 } from '../../util.js';

const PERM = new Uint8Array(512);
const VAL = new Float32Array(256);
{
  const rnd = mulberry32(90210);
  for (let i = 0; i < 256; i++) { PERM[i] = i; VAL[i] = rnd() * 2 - 1; }
  for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = PERM[i]; PERM[i] = PERM[j]; PERM[j] = t; }
  for (let i = 0; i < 256; i++) PERM[i + 256] = PERM[i];
}

// Bruit de valeur 2D dans [-1, 1] (interpolation quintique : dérivées continues, pas de facettes sur le relief).
export function vnoise2(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10), uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const X = xi & 255, Y = yi & 255;
  const A = PERM[X] + Y, B = PERM[X + 1] + Y;
  const a = VAL[PERM[A & 255]], b = VAL[PERM[B & 255]], c = VAL[PERM[(A + 1) & 255]], d = VAL[PERM[(B + 1) & 255]];
  const p = a + (b - a) * ux, q = c + (d - c) * ux;
  return p + (q - p) * uy;
}
export function vnoise3(x, y, z) {
  const zi = Math.floor(z), fz = z - zi;
  const uz = fz * fz * (3 - 2 * fz);
  // deux tranches 2D décalées : moins cher qu'un vrai bruit 3D et suffisant pour sculpter
  const a = vnoise2(x + zi * 37.17, y + zi * 17.31), b = vnoise2(x + (zi + 1) * 37.17, y + (zi + 1) * 17.31);
  return a + (b - a) * uz;
}
export function vfbm2(x, y, oct) {
  let s = 0, a = 0.5;
  for (let o = 0; o < oct; o++) { s += a * vnoise2(x, y); x = x * 2.03 + 11.3; y = y * 2.03 - 7.7; a *= 0.5; }
  return s;
}
// Bruit crêté multifractal dans [0, 1] : arêtes vives, ravines entre les crêtes.
export function ridged2(x, y, oct) {
  let s = 0, a = 0.55, w = 1, n = 0;
  for (let o = 0; o < oct; o++) {
    let v = 1 - Math.abs(vnoise2(x, y)) * 1.35;
    if (v < 0) v = 0;
    v *= v * w;
    w = v > 1 ? 1 : v * 1.6;
    s += a * v; n += a;
    x = x * 2.07 + 5.2; y = y * 2.07 + 1.3; a *= 0.5;
  }
  return s / n;
}
export function ridged3(x, y, z, oct) {
  let s = 0, a = 0.55, n = 0;
  for (let o = 0; o < oct; o++) {
    const v = 1 - Math.abs(vnoise3(x, y, z)) * 1.35;
    if (v > 0) s += a * v * v;
    n += a;
    x = x * 2.07 + 5.2; y = y * 2.07 + 1.3; z = z * 2.07 - 3.1; a *= 0.5;
  }
  return s / n;
}
