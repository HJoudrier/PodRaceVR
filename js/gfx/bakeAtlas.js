// Découpage de la carte d'éclairage d'un circuit. Le même code sert au jeu (coordonnées `lmuv` des sommets) et au
// précalcul (tools/bake) : la carte ne dépend que du tracé, jamais de la qualité graphique ni du hasard.
//
//  - bloc terrain : grille horizontale alignée sur le monde ;
//  - bandes : (distance le long de la piste) x (profil latéral), coupées en tronçons rangés sur des étagères ;
//  - rectangles : petits objets (façades, piliers...).
//
// Tout est aligné sur 4 texels, avec 4 texels de marge : les deux premiers niveaux de mipmap et le plan indirect
// (demi-résolution) ne mélangent donc jamais deux morceaux voisins.
export const LM_W = 2048, GUT = 4;
const up4 = (v) => Math.ceil(v / 4) * 4;

export class LightAtlas {
  // Bloc terrain couvrant [x0, x0 + nx * cell] x [z0, z0 + nz * cell] (nx, nz multiples de 4)
  constructor(minX, maxX, minZ, maxZ, maxTexels = 640 * 448) {
    const w = maxX - minX, h = maxZ - minZ;
    const cell = Math.max(3, Math.sqrt((w * h) / maxTexels));
    const nx = up4(w / cell), nz = up4(h / cell);
    this.terrain = { x0: minX, z0: minZ, cell, nx, nz, ax: GUT, ay: GUT };
    this.shelves = [];
    this.copies = [];        // recopies de texels d'un bout d'étagère à l'autre (raccords sans couture)
    this.bx = nx + 2 * GUT; this.by = nz + 2 * GUT;
    this.y = 0;
  }

  _shelf(h) {
    const x = this.y < this.by ? this.bx : 0; // à côté du bloc terrain, puis sur toute la largeur
    const s = { x, y: this.y, h };
    this.y += h;
    this.shelves.push(s);
    return s;
  }

  _find(w, h, waste) {
    let best = null;
    for (const s of this.shelves) if (s.h >= h && s.h <= h * waste && LM_W - s.x >= w && (!best || s.h < best.h)) best = s;
    return best || this._shelf(h);
  }

  // Bande coupée en tronçons de longueurs `lens` (mètres), `ds` mètres par texel, `across` texels en travers.
  // Renvoie un segment { x, y, n } par tronçon. `loop` : le dernier tronçon se raccorde au premier.
  strip(lens, ds, across, loop = false) {
    const A = up4(across), h = A + 2 * GUT, segs = [];
    let s = null;
    for (const L of lens) {
      const n = Math.max(4, Math.round(L / ds / 4) * 4);
      if (!s || LM_W - s.x < n + GUT) {
        if (s) s.x += GUT;
        s = this._find(n + 2 * GUT, h, 1.35);
        s.x += GUT;
      }
      segs.push({ x: s.x, y: s.y + GUT, n, across: A });
      s.x += n;
    }
    s.x += GUT;
    const join = (a, b) => {
      if (a.x + a.n === b.x && a.y === b.y) return;
      this.copies.push({ sx: b.x, sy: b.y - GUT, dx: a.x + a.n, dy: a.y - GUT, w: GUT, h });
      this.copies.push({ sx: a.x + a.n - GUT, sy: a.y - GUT, dx: b.x - GUT, dy: b.y - GUT, w: GUT, h });
    };
    for (let k = 1; k < segs.length; k++) join(segs[k - 1], segs[k]);
    if (loop && segs.length > 1) join(segs[segs.length - 1], segs[0]);
    return segs;
  }

  // Rectangle isolé de w x h texels utiles. `wrap` : bords bas et haut identiques (tube refermé).
  rect(w, h, wrap = false) {
    const W = up4(w), H = up4(h);
    const s = this._find(W + 2 * GUT, H + 2 * GUT, 3);
    const r = { x: s.x + GUT, y: s.y + GUT, n: W, across: H };
    s.x += W + 2 * GUT;
    if (wrap) this.wrap(r);
    return r;
  }

  // Raccord d'un tube refermé sur lui-même (la première et la dernière ligne de texels se suivent).
  wrap(r) {
    this.copies.push({ sx: r.x - GUT, sy: r.y, dx: r.x - GUT, dy: r.y + r.across, w: r.n + 2 * GUT, h: GUT });
    this.copies.push({ sx: r.x - GUT, sy: r.y + r.across - GUT, dx: r.x - GUT, dy: r.y - GUT, w: r.n + 2 * GUT, h: GUT });
  }

  finish() {
    this.w = LM_W;
    this.h = up4(Math.max(this.y, this.by));
    return this;
  }

  // Coordonnées de texture (0..1) d'un point du terrain, bornées au bloc.
  terrainUV(x, z, out) {
    const t = this.terrain;
    const u = Math.min(t.nx - 0.5, Math.max(0.5, (x - t.x0) / t.cell)), v = Math.min(t.nz - 0.5, Math.max(0.5, (z - t.z0) / t.cell));
    out.x = (t.ax + u) / this.w; out.y = (t.ay + v) / this.h;
    return out;
  }
}

// Empreinte FNV-1a d'une suite de tableaux numériques et de textes : sert à détecter un précalcul périmé.
export function fingerprint(...parts) {
  let h = 0x811c9dc5;
  const mix = (b) => { h = Math.imul(h ^ b, 0x01000193); };
  for (const p of parts) {
    if (typeof p === 'string') for (let i = 0; i < p.length; i++) mix(p.charCodeAt(i));
    else for (let i = 0; i < p.length; i++) { const q = Math.round(p[i] * 50); mix(q & 255); mix((q >> 8) & 255); mix((q >> 16) & 255); }
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
