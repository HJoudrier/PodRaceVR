// Fichier assets/bake/<circuit>.bin : gzip( 'HRB1' | u32 taille de l'en-tête | en-tête JSON | plans d'octets ).
// Chaque plan est prédit par le filtre de Paeth (comme PNG) avant la compression. Aucune image, aucun canvas : pas de
// profil de couleur ni d'alpha prémultiplié qui viendrait altérer des données de lumière.
//
//   Y         luminance encodée, 1/2 résolution        \  éclairement indirect E = v * v * scale, où v est la valeur
//   Co, Cg    chrominance encodée, 1/4 résolution      /  RVB lue dans la texture (racine carrée : précision dans l'ombre)
//   sun       visibilité du soleil, pleine résolution, 6 bits
//   probes    sondes : L0 RVB (racine), L1 / L0 signé (9 valeurs), soleil
export const MAGIC = 0x31425248; // 'HRB1'

const paeth = (a, b, c) => { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; };

export function filterPlane(src, w, h) {
  const out = new Uint8Array(w * h);
  for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o++) {
    out[o] = src[o] - paeth(x ? src[o - 1] : 0, y ? src[o - w] : 0, x && y ? src[o - w - 1] : 0);
  }
  return out;
}

// Inverse, sur place.
export function unfilterPlane(p, w, h) {
  for (let x = 1; x < w; x++) p[x] += p[x - 1];
  for (let y = 1, o = w; y < h; y++) {
    p[o] += p[o - w]; o++;
    for (let x = 1; x < w; x++, o++) {
      const a = p[o - 1], b = p[o - w], c = p[o - w - 1], q = b - c, r = a - c;
      const pa = q < 0 ? -q : q, pb = r < 0 ? -r : r, s = q + r, pc = s < 0 ? -s : s;
      p[o] += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
    }
  }
  return p;
}

// Lit l'en-tête et les plans d'un fichier déjà décompressé (Uint8Array).
export function parseBake(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, true) !== MAGIC) throw new Error('fichier d\'éclairage illisible');
  const n = dv.getUint32(4, true), head = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + n)));
  let o = 8 + n;
  const planes = {};
  for (const p of head.planes) { planes[p.name] = unfilterPlane(bytes.slice(o, o + p.w * p.h), p.w, p.h); o += p.w * p.h; }
  return { head, planes };
}

// Recompose la texture RVBA 8 bits : indirect agrandi en bilinéaire, soleil en alpha, puis `levels` niveaux de mipmap.
export function composeAtlas({ head, planes }, levels = 3) {
  const { w, h } = head, w2 = w >> 1, h2 = h >> 1, w4 = w >> 2, h4 = h >> 2;
  const out = new Uint8Array(w * h * 4), { Y, Co, Cg, sun } = planes;
  // agrandissements x2 : les centres de texels sont décalés d'un quart, d'où les poids 3/4 et 1/4
  const row = new Float32Array(w2 * 3);
  const chroma = (P, y) => { // ligne de chrominance à la résolution 1/2
    const f = (y + 0.5) / 2 - 0.5, a = Math.max(0, Math.floor(f)), b = Math.min(h4 - 1, a + 1), t = Math.max(0, f - a);
    return { a: a * w4, b: b * w4, t, P };
  };
  const rgbHalf = new Float32Array(w2 * h2 * 3);
  for (let y = 0; y < h2; y++) {
    const c = chroma(Co, y), g = chroma(Cg, y);
    for (let x = 0; x < w2; x++) {
      const f = (x + 0.5) / 2 - 0.5, i = Math.max(0, Math.floor(f)), j = Math.min(w4 - 1, i + 1), t = Math.max(0, f - i);
      const co = ((c.P[c.a + i] * (1 - t) + c.P[c.a + j] * t) * (1 - c.t) + (c.P[c.b + i] * (1 - t) + c.P[c.b + j] * t) * c.t - 128);
      const cg = ((g.P[g.a + i] * (1 - t) + g.P[g.a + j] * t) * (1 - g.t) + (g.P[g.b + i] * (1 - t) + g.P[g.b + j] * t) * g.t - 128);
      const l = Y[y * w2 + x], o = (y * w2 + x) * 3, m = l - cg;
      rgbHalf[o] = m + co; rgbHalf[o + 1] = l + cg; rgbHalf[o + 2] = m - co;
    }
  }
  for (let y = 0; y < h; y++) {
    const y0 = y >> 1, y1 = Math.min(h2 - 1, Math.max(0, y0 + (y & 1 ? 1 : -1))), a = y0 * w2, b = y1 * w2;
    for (let x = 0; x < w2; x++) for (let q = 0; q < 3; q++) row[x * 3 + q] = 0.75 * rgbHalf[(a + x) * 3 + q] + 0.25 * rgbHalf[(b + x) * 3 + q];
    for (let x = 0; x < w; x++) {
      const x0 = x >> 1, x1 = Math.min(w2 - 1, Math.max(0, x0 + (x & 1 ? 1 : -1))), o = (y * w + x) * 4;
      // tramage fin : évite les paliers dans les dégradés sombres
      const n = 0.5 + (((x * 0.7548777 + y * 0.5698403) % 1) - 0.5) * 0.9;
      for (let q = 0; q < 3; q++) { const v = 0.75 * row[x0 * 3 + q] + 0.25 * row[x1 * 3 + q] + n; out[o + q] = v < 0 ? 0 : v > 255 ? 255 : v; }
      out[o + 3] = (sun[y * w + x] * 255) / 63 + 0.5;
    }
  }
  const mips = [{ data: out, width: w, height: h }];
  for (let l = 1; l < levels; l++) {
    const s = mips[l - 1], W = s.width >> 1, H = s.height >> 1, d = new Uint8Array(W * H * 4), a = s.data, sw = s.width * 4;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * 2 * sw + x * 8, o = (y * W + x) * 4;
      for (let q = 0; q < 4; q++) d[o + q] = (a[i + q] + a[i + 4 + q] + a[i + sw + q] + a[i + sw + 4 + q] + 2) >> 2;
    }
    mips.push({ data: d, width: W, height: H });
  }
  return mips;
}
