// Échantillonnage : suite R2 (faible discrépance) décalée par texel avec un motif R2 en espace texture. Deux texels
// voisins reçoivent des décalages très différents (spectre proche d'un bruit bleu) : le bruit résiduel est de haute
// fréquence, exactement ce que le débruiteur efface le mieux. Tout est déterministe.
export const A1 = 0.7548776662466927, A2 = 0.5698402909980532;
const fr = (x) => x - Math.floor(x);
export const offset1 = (x, y) => fr(0.5 + x * A1 + y * A2);
export const offset2 = (x, y) => fr(0.5 + x * 0.8191725133961645 + y * 0.6710436067037893);

// Repère orthonormé sans branche (Duff et al. 2017) : écrit t puis b dans o.
export function basis(nx, ny, nz, o) {
  const s = nz >= 0 ? 1 : -1, a = -1 / (s + nz), b = nx * ny * a;
  o[0] = 1 + s * nx * nx * a; o[1] = s * b; o[2] = -s * nx;
  o[3] = b; o[4] = s + ny * ny * a; o[5] = -ny;
}

// Direction de l'hémisphère de densité cos/pi autour de n (repère b), écrite dans o[0..2].
export function cosineDir(u, v, nx, ny, nz, b, o) {
  const r = Math.sqrt(u), a = v * 6.283185307179586, x = r * Math.cos(a), y = r * Math.sin(a), z = Math.sqrt(Math.max(0, 1 - u));
  o[0] = b[0] * x + b[3] * y + nx * z; o[1] = b[1] * x + b[4] * y + ny * z; o[2] = b[2] * x + b[5] * y + nz * z;
}

export function sphereDir(u, v, o) {
  const z = 1 - 2 * u, r = Math.sqrt(Math.max(0, 1 - z * z)), a = v * 6.283185307179586;
  o[0] = r * Math.cos(a); o[1] = z; o[2] = r * Math.sin(a);
}
