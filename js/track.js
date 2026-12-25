// Circuit : spline fermée échantillonnée tous les ~3 m, requêtes rapides (projection d'une position sur la piste)
// et assemblage de la géométrie statique (piste, bas-côtés, falaises, arches, ouvrages), toute éclairée par la
// carte précalculée (`lmuv`, voir gfx/bakeAtlas.js). La physique ne lit que px, py, pz, width, wallH, hard et obstacles :
// le relief ajouté ici est purement visuel et ne dépasse jamais le plan de roulage.
import * as THREE from 'three';
import { toon } from './toon.js';
import { clamp, lerp, smoothstep, noise1, noise2, mulberry32 } from './util.js';
import { rockMaterial, facadeMaterial } from './materials.js';
import { buildSections } from './sections.js';
import { LightAtlas, fingerprint } from './gfx/bakeAtlas.js';
import { Part, RangeLOD } from './trackMesh.js';
import { makeRoadTextures, makeCheckerTexture } from './trackTextures.js';
import { bake } from './gfx/bake.js';

export { rockMaterial } from './materials.js';

// Paramètres du contrat (docs/rendu/CONTRAT.md) que les matériaux three d'origine ne connaissent pas : ils ne sont
// transmis que si toon() fabrique un matériau physique (lot MAT présent).
const PBR_ONLY = ['layer', 'uvScale', 'mapping', 'lightmap', 'instanceGI', 'probe', 'wear', 'dirt', 'emissiveK', 'roughness', 'metalness',
  'roughnessMap', 'metalnessMap', 'envMapIntensity', 'clearcoat', 'wind', 'foliage'];
let hasPBR = null;
export function matParams(p) {
  if (hasPBR === null) { const m = toon({}); hasPBR = !!m.isMeshStandardMaterial; m.dispose(); }
  if (hasPBR) return p;
  const o = { ...p };
  for (const k of PBR_ONLY) delete o[k];
  return o;
}

// Réflectance plancher : même une roche volcanique renvoie 4 à 5 % de la lumière ; en dessous, la surface avale tout
// l'éclairage et disparaît. La teinte est conservée.
export function lift(hex, min) {
  const c = new THREE.Color(hex), l = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  return l >= min ? hex : c.multiplyScalar(min / Math.max(l, 0.004)).getHex();
}

// Couches de textures par planète : sol des bas-côtés, falaises, arches, revêtement de la piste.
// Un thème peut les remplacer par `theme.layers = { ground, cliff, arch, road }`.
const LAYERS = {
  oumzara: { ground: 'sand', cliff: 'rockStrata', arch: 'rock', road: 'sand' },
  kaldrun: { ground: 'snow', cliff: 'ice', arch: 'ice', road: 'snow' },
  tirnavel: { ground: 'moss', cliff: 'rock', arch: 'bark', road: 'mud' },
  orokhal: { ground: 'gravel', cliff: 'lava', arch: 'lava', road: 'gravel' },
  ayurelle: { ground: 'grass', cliff: 'rock', arch: 'rock', road: 'gravel' },
  nexahl: { ground: 'concrete', cliff: 'concrete', arch: 'metalPainted', road: 'asphalt' },
  marlowai: { ground: 'concrete', cliff: 'metalPainted', arch: 'metalPainted', road: 'asphalt' },
  moorvash: { ground: 'mud', cliff: 'rock', arch: 'bark', road: 'mud' },
  karrokhesh: { ground: 'sandRipple', cliff: 'rockStrata', arch: 'rockStrata', road: 'clay' },
  elorun: { ground: 'concrete', cliff: 'concrete', arch: 'concrete', road: 'asphalt' },
  hukkaroth: { ground: 'grass', cliff: 'rock', arch: 'bark', road: 'gravel' },
  ruxhal: { ground: 'sand', cliff: 'metalRusty', arch: 'metalRusty', road: 'sand' },
  halkarim: { ground: 'salt', cliff: 'salt', arch: 'salt', road: 'salt' },
  tahuriki: { ground: 'sand', cliff: 'cliff', arch: 'rock', road: 'sand' },
  ixmaru: { ground: 'moss', cliff: 'cliff', arch: 'rock', road: 'mud' },
  hyphael: { ground: 'moss', cliff: 'rock', arch: 'moss', road: 'mud' },
  nerevoss: { ground: 'mud', cliff: 'rock', arch: 'metalPainted', road: 'metalPainted' },
  orbea: { ground: 'metal', cliff: 'metal', arch: 'metalPainted', road: 'metalPainted' },
  cascavel: { ground: 'grass', cliff: 'cliff', arch: 'metalPainted', road: 'asphalt' },
  ossuaria: { ground: 'salt', cliff: 'salt', arch: 'rock', road: 'salt' },
  chronaxis: { ground: 'metalRusty', cliff: 'metalRusty', arch: 'metalPainted', road: 'metalPainted' },
  tempestria: { ground: 'concrete', cliff: 'metalPainted', arch: 'metalPainted', road: 'asphalt' },
};

// Tube balayé le long d'un chemin plan (XY) : arches, ponts naturels, nervures. Le relief additionne de grosses
// bosses, des strates horizontales et un grain fin ; `flat` élargit la section dans la profondeur (axe Z).
export function sweepTube(path, radii, sides, amp, seed, { flat = 1, ledge = 0 } = {}) {
  const R = path.length, C = sides + 1, pos = new Float32Array(R * C * 3);
  const t = new THREE.Vector3();
  let len = 0, o = 0;
  for (let k = 0; k < R; k++) {
    if (k) len += path[k].distanceTo(path[k - 1]);
    t.subVectors(path[Math.min(R - 1, k + 1)], path[Math.max(0, k - 1)]).normalize();
    for (let j = 0; j < C; j++) {
      const a = ((j % sides) / sides) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      // normale du chemin dans le plan = Z x tangente = (-ty, tx)
      let r = radii[k];
      if (amp) {
        r *= 1 + amp * noise2(seed + len * 0.16 + ca * 0.9, seed * 1.7 + sa * 1.4) + amp * 0.55 * noise2(seed * 3.1 + len * 0.45 + ca * 1.7, sa * 2.6)
          + amp * 0.25 * noise2(len * 1.3 + ca * 4, seed + sa * 5);
        if (ledge) r += ledge * noise1((path[k].y + t.x * ca * r) * 0.55 + seed);
      }
      pos[o++] = path[k].x - t.y * ca * r;
      pos[o++] = path[k].y + t.x * ca * r;
      pos[o++] = path[k].z + sa * r * flat;
    }
  }
  return { R, C, pos, length: len, girth: (Math.PI * 2 * radii.reduce((x, y) => x + y, 0)) / R };
}

export const TEX_LEN = 30;   // longueur de piste couverte par une répétition de la texture
const CHUNK = 40;            // échantillons par tronçon (~120 m)
const SH_TEX = 8, ROAD_TEX = 72, STRIP = ROAD_TEX + 2 * SH_TEX; // texels de la bande de piste, en travers

export class Track {
  constructor(def) {
    this.def = def;
    this.theme = def.theme;
    this.railed = this.theme.edge === 'rails';     // barrières continues : impossible de sortir de la piste
    this.elevated = this.theme.elevated || null;   // piste suspendue au-dessus du vide / de l'eau
    this.layout(def);

    const N = this.N;
    let minY = Infinity, maxY = -Infinity, sumY = 0;
    for (let i = 0; i < N; i++) { minY = Math.min(minY, this.py[i]); maxY = Math.max(maxY, this.py[i]); sumY += this.py[i]; }
    this.minY = minY; this.maxY = maxY; this.avgY = sumY / N;
    // niveau de l'eau : sous le point le plus bas de la piste à l'air libre (les souterrains peuvent passer dessous)
    let minOpen = Infinity;
    for (let i = 0; i < N; i++) if (!this.tunnel[i]) minOpen = Math.min(minOpen, this.py[i]);
    if (!isFinite(minOpen)) minOpen = minY;
    const wt = this.theme.water;
    this.waterLevel = wt ? (wt.level ?? minOpen + (wt.offset ?? -3)) : null;
    this.obstacles = [];
    this.archSpans = []; // positions (index) des arches, pour le son "whoosh"
    this.group = new THREE.Group();
    this.group.name = 'track';
  }

  // Échantillonne le tracé et calcule repères, courbure et sections (SpatialTrack en donne une version à repère 3D).
  layout(def) {
    const cps = def.points;
    this.nCP = cps.length;
    const pts = cps.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
    this.curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal');
    this.curve.arcLengthDivisions = 8000;
    this.length = this.curve.getLength();
    const N = Math.round(this.length / 3);
    this.N = N;
    this.step = this.length / N;

    this.px = new Float32Array(N); this.py = new Float32Array(N); this.pz = new Float32Array(N);
    this.tx = new Float32Array(N); this.tz = new Float32Array(N);
    this.rx = new Float32Array(N); this.rz = new Float32Array(N);
    this.width = new Float32Array(N); this.wallH = new Float32Array(N);
    this.curv = new Float32Array(N); this.tParam = new Float32Array(N);

    const P = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      const t = this.curve.getUtoTmapping(i / N);
      this.curve.getPoint(t, P);
      this.px[i] = P.x; this.py[i] = P.y; this.pz[i] = P.z;
      const tt = t * this.nCP;
      this.tParam[i] = tt;
      const i0 = Math.floor(tt) % this.nCP, i1 = (i0 + 1) % this.nCP;
      const f = tt - Math.floor(tt);
      const sm = f * f * (3 - 2 * f);
      this.width[i] = lerp(cps[i0][3], cps[i1][3], sm);
      this.wallH[i] = lerp(cps[i0][4], cps[i1][4], sm);
    }
    // tangentes horizontales par différences finies
    for (let i = 0; i < N; i++) {
      const a = (i - 1 + N) % N, b = (i + 1) % N;
      let dx = this.px[b] - this.px[a], dz = this.pz[b] - this.pz[a];
      const l = Math.hypot(dx, dz) || 1;
      dx /= l; dz /= l;
      this.tx[i] = dx; this.tz[i] = dz;
      // droite = T x haut = (-tz, 0, tx)
      this.rx[i] = -dz; this.rz[i] = dx;
    }
    // courbure signée (positive = virage à gauche), lissée
    const raw = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const a = (i - 3 + N) % N, b = (i + 3) % N;
      const cr = this.tz[a] * this.tx[b] - this.tx[a] * this.tz[b];
      raw[i] = Math.asin(clamp(cr, -1, 1)) / (6 * this.step);
    }
    const W = 6;
    for (let i = 0; i < N; i++) {
      let s = 0;
      for (let k = -W; k <= W; k++) s += raw[(i + k + N) % N];
      this.curv[i] = s / (2 * W + 1);
    }

    this.applySections(def.sections || []);
  }

  nearestIndex(x, z) {
    let best = 0, bd = Infinity;
    for (let i = 0; i < this.N; i++) {
      const d = (x - this.px[i]) ** 2 + (z - this.pz[i]) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  // Sections spéciales : tunnels (et souterrains), ponts, sauts, zones de flammes.
  // Position par indice de point de contrôle (from/to/at) ou par coordonnées (near + len).
  applySections(secs) {
    const N = this.N;
    this.tunnel = new Uint8Array(N);
    this.deck = new Uint8Array(N);
    this.gap = new Uint8Array(N);
    this.embank = new Uint8Array(N);
    this.jumpOf = new Int16Array(N).fill(-1);
    this.tunnels = []; this.bridges = []; this.jumps = []; this.flameZones = [];
    const range = (S) => {
      if (S.near) {
        const c = this.nearestIndex(S.near[0], S.near[1]);
        const h = Math.round((S.len || 300) / 2 / this.step);
        return [(c - h + N) % N, (c + h) % N];
      }
      return [this.indexAt(S.from), this.indexAt(S.to)];
    };
    const span = (i0, i1) => (i1 - i0 + N) % N;
    const each = (i0, i1, fn) => { const n = span(i0, i1); for (let k = 0; k <= n; k++) fn((i0 + k) % N, k, n); };
    for (const S of secs) {
      if (S.type === 'tunnel') {
        const [i0, i1] = range(S);
        const dip = S.dip || 0;
        const rampN = Math.max(2, Math.min(Math.round(230 / this.step), Math.floor(span(i0, i1) / 2.4)));
        each(i0, i1, (i, k, n) => {
          this.tunnel[i] = 1;
          if (dip) this.py[i] -= dip * smoothstep(0, rampN, k) * smoothstep(0, rampN, n - k);
        });
        this.tunnels.push({ i0, i1, h: S.height || 13, name: S.name || null });
      } else if (S.type === 'bridge') {
        const [i0, i1] = range(S);
        each(i0, i1, (i, k, n) => {
          this.deck[i] = 1;
          if (S.lift) this.py[i] += S.lift * Math.sin((Math.PI * k) / n);
        });
        this.bridges.push({ i0, i1 });
      } else if (S.type === 'jump') {
        const j = S.near ? this.nearestIndex(S.near[0], S.near[1]) : this.indexAt(S.at);
        const gapN = Math.max(4, Math.round((S.gap || 34) / this.step));
        const rampN = Math.round((S.ramp || 60) / this.step);
        const landN = Math.round(110 / this.step);
        const H = S.height ?? 7, drop = S.drop ?? 3;
        const id = this.jumps.length;
        for (let k = -rampN; k <= 0; k++) {
          const u = (k + rampN) / rampN;
          const i = (j + k + N) % N;
          this.py[i] += H * u * u;
          this.embank[i] = 1; this.jumpOf[i] = id;
        }
        for (let k = 1; k < gapN; k++) {
          const i = (j + k) % N;
          this.py[i] += H - (drop * k) / gapN;
          this.gap[i] = 1; this.jumpOf[i] = id;
        }
        for (let k = 0; k <= landN; k++) {
          const u = k / landN;
          const i = (j + gapN + k) % N;
          this.py[i] += (H - drop) * (1 - u * u * (3 - 2 * u));
          this.embank[i] = 1; this.jumpOf[i] = id;
        }
        this.jumps.push({ lip: j, land: (j + gapN) % N, gapN });
      } else if (S.type === 'flames') {
        const [i0, i1] = range(S);
        this.flameZones.push({ i0, i1, count: S.count || 6, kind: S.kind || 'side', color: S.color || null, n: span(i0, i1) });
      }
    }
    // bords infranchissables : falaises, tunnels, ponts, barrières
    this.hard = new Uint8Array(N);
    for (let i = 0; i < N; i++) this.hard[i] = this.wallH[i] > 5 || this.tunnel[i] || this.deck[i] || this.railed ? 1 : 0;
  }

  // Niveau sous un pont ou un saut : l'eau / la lave, ou le fond du ravin.
  underY(i) {
    return this.waterLevel !== null ? this.waterLevel : this.py[i] - 40;
  }

  // Indice d'échantillon le plus proche d'un paramètre "at" (indice de point de contrôle fractionnaire).
  indexAt(at) {
    let best = 0, bd = Infinity;
    for (let i = 0; i < this.N; i++) {
      let d = Math.abs(this.tParam[i] - at);
      d = Math.min(d, this.nCP - d);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  wrapS(s) {
    const L = this.length;
    return ((s % L) + L) % L;
  }

  // Point de la piste à une distance s et un décalage latéral lat.
  sample(s, lat = 0, out = {}) {
    s = this.wrapS(s);
    const fi = s / this.step;
    const i0 = Math.floor(fi) % this.N, i1 = (i0 + 1) % this.N;
    const f = fi - Math.floor(fi);
    const tx = lerp(this.tx[i0], this.tx[i1], f), tz = lerp(this.tz[i0], this.tz[i1], f);
    const l = Math.hypot(tx, tz) || 1;
    out.tx = tx / l; out.tz = tz / l;
    out.rx = -out.tz; out.rz = out.tx;
    out.x = lerp(this.px[i0], this.px[i1], f) + out.rx * lat;
    out.z = lerp(this.pz[i0], this.pz[i1], f) + out.rz * lat;
    out.y = lerp(this.py[i0], this.py[i1], f);
    out.width = lerp(this.width[i0], this.width[i1], f);
    out.wallH = lerp(this.wallH[i0], this.wallH[i1], f);
    out.curv = lerp(this.curv[i0], this.curv[i1], f);
    out.index = i0;
    return out;
  }

  curvAt(s) {
    const i = Math.floor(this.wrapS(s) / this.step) % this.N;
    return this.curv[i];
  }

  // Projette une position monde sur la piste. hint = indice précédent (-1 = recherche complète).
  query(x, z, hint, out = {}) {
    const N = this.N;
    let best = 0, bd = Infinity;
    if (hint < 0 || hint === undefined) {
      for (let i = 0; i < N; i++) {
        const dx = x - this.px[i], dz = z - this.pz[i];
        const d = dx * dx + dz * dz;
        if (d < bd) { bd = d; best = i; }
      }
    } else {
      for (let k = -45; k <= 45; k++) {
        const i = (hint + k + N) % N;
        const dx = x - this.px[i], dz = z - this.pz[i];
        const d = dx * dx + dz * dz;
        if (d < bd) { bd = d; best = i; }
      }
    }
    let i0 = best;
    let along = (x - this.px[i0]) * this.tx[i0] + (z - this.pz[i0]) * this.tz[i0];
    if (along < 0) {
      i0 = (i0 - 1 + N) % N;
      along = (x - this.px[i0]) * this.tx[i0] + (z - this.pz[i0]) * this.tz[i0];
    }
    const i1 = (i0 + 1) % N;
    const f = clamp(along / this.step, 0, 1);
    out.index = i0;
    out.s = (i0 + f) * this.step;
    out.lateral = (x - this.px[i0]) * this.rx[i0] + (z - this.pz[i0]) * this.rz[i0];
    out.y = lerp(this.py[i0], this.py[i1], f);
    out.width = lerp(this.width[i0], this.width[i1], f);
    out.wallH = lerp(this.wallH[i0], this.wallH[i1], f);
    out.tx = this.tx[i0]; out.tz = this.tz[i0];
    out.rx = this.rx[i0]; out.rz = this.rz[i0];
    out.hard = this.hard[i0] || this.hard[i1];
    out.gap = this.gap[i0] || this.gap[i1];
    out.tunnel = this.tunnel[i0];
    return out;
  }

  // ---------------------------------------------------------------- géométrie
  build() {
    const th = this.theme, N = this.N;
    this.layers = { ...(LAYERS[this.def.id] || LAYERS.oumzara), ...(th.layers || {}) };
    // tronçons (~120 m) : unité d'élimination, de niveau de détail et de rangement dans la carte d'éclairage
    const nC = Math.max(4, Math.round(N / CHUNK));
    this.cuts = Array.from({ length: nC + 1 }, (_, c) => Math.round((c * N) / nC));
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < N; i++) { x0 = Math.min(x0, this.px[i]); x1 = Math.max(x1, this.px[i]); z0 = Math.min(z0, this.pz[i]); z1 = Math.max(z1, this.pz[i]); }
    const M = 220;
    this.atlas = this.elevated
      ? new LightAtlas(x0 - M, x1 + M, z0 - M, z1 + M, 128 * 128)
      : new LightAtlas(x0 - M, x1 + M, z0 - M, z1 + M);
    this.lamps = []; // sources surfaciques fixes (tunnels, barrières lumineuses) : éclairage précalculé uniquement
    const lm = { lightmap: true };
    const shoulder = new THREE.Color(th.shoulder);
    this.roadTextures = makeRoadTextures(th, !!(this.railed || this.elevated));
    this.parts = {
      road: new Part('road', toon(matParams({ ...this.roadTextures, vertexColors: true, layer: this.layers.road, ...lm })),
        { color: true, uv: true, bake: { kind: 'color', color: new THREE.Color(th.road.base).lerp(shoulder, 0.1).getHex() } }),
      ground: new Part('shoulders', toon(matParams({ vertexColors: true, layer: this.layers.ground, mapping: 'world', roughness: 0.95, ...lm })),
        { color: true, bake: { kind: 'color', color: 0xffffff } }),
      struct: new Part('structures', toon(matParams({ vertexColors: true, layer: 'concrete', mapping: 'triplanar', roughness: 0.75, wear: 0.5, ...lm })),
        { color: true, bake: { kind: 'color', color: 0xffffff } }),
    };
    // l'environnement ne libère que `map` : les autres textures suivent leur matériau
    const { normalMap, roughnessMap } = this.roadTextures;
    if (normalMap) this.parts.road.material.addEventListener('dispose', () => { normalMap.dispose(); roughnessMap.dispose(); });
    const rock = (name, strata0, top0, bandH, glow, layer) => {
      const strata = strata0.map((c) => lift(c, 0.04)), top = lift(top0, 0.04);
      return new Part(name, rockMaterial(strata, top, bandH, matParams({ layer, mapping: 'triplanar', ...lm }), glow), { bake: { kind: 'rock', strata, top, bandH, glow } });
    };
    const city = th.wallStyle === 'city' && th.facade;
    this.parts.rock = city
      ? new Part('walls', facadeMaterial(th.facade, matParams(lm)), { bake: { kind: 'facade', facade: th.facade } })
      : rock('walls', th.strata, th.plateau, th.bandH || 7.5, th.glow, this.layers.cliff);
    this.rockMat = this.parts.rock.material;
    const as = th.archStone || { strata: th.strata.slice().reverse(), top: th.plateau, bandH: 4.5, glow: th.glow };
    this.parts.stone = rock('stoneArches', as.strata, as.top, as.bandH || 4.5, as.glow || null, this.layers.arch);
    const ac = th.archClay;
    this.parts.clay = rock('clayArches', ac.strata, ac.top, ac.bandH || 2.2, ac.glow || null, ac.smooth ? this.layers.arch : 'clay');
    this.makePart = rock;

    this.buildRoad();
    this.buildWalls();
    this.buildArches();
    this.buildBoulders();
    this.buildMarkers();
    this.buildDecks();
    if (this.railed || this.bridges.length) this.buildRails();
    if ((this.elevated && this.elevated.pylons) || this.bridges.length) this.buildPylons();
    buildSections(this);

    this.atlas.finish();
    const lod = new RangeLOD();
    this.lod = lod;
    for (const k of Object.keys(this.parts)) if (this.parts[k].chunks.length) lod.addPart(this.parts[k].build(this.atlas));
    this.parts = null;
    this.group.add(lod);
    this.buildStartLine();
    this.bakeHash = this.computeHash();
    bake.attach(this);
    return this.group;
  }

  // Empreinte de tout ce dont dépend l'éclairage précalculé côté circuit (tracé, carte, thème).
  computeHash() {
    const t = this.theme, C = [];
    for (const k of ['shoulder', 'road', 'strata', 'plateau', 'bandH', 'glow', 'facade', 'archStone', 'archClay', 'tunnel', 'ground', 'water',
      'sunDir', 'sunColor', 'sunIntensity', 'hemiSky', 'hemiGround', 'hemiIntensity', 'time', 'atmosphere', 'railColor', 'bridgeColor', 'elevated']) {
      // arrondi : la dernière décimale d'un sinus n'est pas la même dans Node et dans tous les navigateurs
      C.push(k, JSON.stringify(t[k] ?? null, (_, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v)));
    }
    return fingerprint(this.px, this.py, this.pz, this.width, this.wallH, [this.atlas.w, this.atlas.h, this.lamps.length], C.join('|'));
  }

  // Tronçon contenant l'échantillon i.
  chunkAt(i) {
    const c = this.cuts, k = Math.min(c.length - 2, Math.floor((i / this.N) * (c.length - 1)));
    return i < c[k] ? k - 1 : i >= c[k + 1] && k < c.length - 2 ? k + 1 : k;
  }

  // Repère interpolé à un indice fractionnaire (rangées plus serrées que les échantillons).
  frameAt(q, o = {}) {
    const N = this.N, i0 = ((Math.floor(q) % N) + N) % N, i1 = (i0 + 1) % N, f = q - Math.floor(q);
    o.x = lerp(this.px[i0], this.px[i1], f); o.y = lerp(this.py[i0], this.py[i1], f); o.z = lerp(this.pz[i0], this.pz[i1], f);
    const rx = lerp(this.rx[i0], this.rx[i1], f), rz = lerp(this.rz[i0], this.rz[i1], f), l = Math.hypot(rx, rz) || 1;
    o.rx = rx / l; o.rz = rz / l;
    o.e = lerp(this.width[i0], this.width[i1], f) / 2; o.H = lerp(this.wallH[i0], this.wallH[i1], f);
    o.i = f < 0.5 ? i0 : i1;
    return o;
  }

  // Bombé et dévers visuels (toujours <= 0 : le plan de roulage physique reste au-dessus). u = -1 (gauche) .. 1 (droite)
  visualY(i, u) {
    const c = this.curv[i], bank = Math.min(0.3, Math.abs(c) * 42);
    return -0.1 * u * u - bank * 0.5 * (1 - Math.sign(c) * u);
  }

  // Suites d'échantillons vérifiant pred (la boucle est refermée) : [{ start, n, loop }], n = nombre d'intervalles.
  runs(pred) {
    const N = this.N, out = [];
    let s0 = 0;
    while (s0 < N && pred(s0)) s0++;
    if (s0 === N) return [{ start: 0, n: N, loop: true }];
    for (let k = 0; k < N; k++) {
      const i = (s0 + k) % N;
      if (!pred(i)) continue;
      let n = 0;
      while (n < N && pred((i + n + 1) % N)) n++;
      out.push({ start: i, n, loop: false });
      k += n;
    }
    return out.filter((r) => r.n > 0);
  }

  // Coupe une suite de rows rangées en tronçons ; per = rangées par échantillon.
  splitRun(run, per = 1) {
    const rows = run.n * per, k = Math.max(1, Math.round(run.n / CHUNK));
    const bounds = Array.from({ length: k + 1 }, (_, c) => Math.round((c * rows) / k));
    const lens = [];
    for (let c = 0; c < k; c++) lens.push(((bounds[c + 1] - bounds[c]) * this.step) / per);
    return { rows, bounds, lens, key: (c) => this.chunkAt(Math.floor(run.start + (bounds[c] + bounds[c + 1]) / 2 / per) % this.N) };
  }

  buildRoad() {
    const N = this.N, th = this.theme, elev = !!this.elevated;
    const lens = [];
    for (let c = 0; c < this.cuts.length - 1; c++) lens.push((this.cuts[c + 1] - this.cuts[c]) * this.step);
    const segs = this.roadSegs = this.atlas.strip(lens, 0.6, STRIP, true);
    const hole = (r) => this.gap[r % N] || this.gap[(r + 1) % N]; // trou d'un saut : pas de piste
    const U = [-1, -0.92, -0.7, -0.4, 0, 0.4, 0.7, 0.92, 1], C = U.length;
    const pos = new Float32Array((N + 1) * C * 3);
    for (let k = 0, o = 0; k <= N; k++) {
      const i = k % N, e = this.width[i] / 2;
      for (let c = 0; c < C; c++) {
        pos[o++] = this.px[i] + this.rx[i] * e * U[c]; pos[o++] = this.py[i] + this.visualY(i, U[c]); pos[o++] = this.pz[i] + this.rz[i] * e * U[c];
      }
    }
    // teinte à grande échelle : casse la répétition de la texture (poussière, humidité, usure)
    const tint = (r, c, col) => {
      const i = r % N, s = i * this.step;
      const n = 0.5 * noise1(s / 47 + 3.1 + U[c] * 0.7) + 0.5 * noise1(s / 13 + U[c] * 2.3);
      col.setScalar(clamp(0.93 + 0.11 * n, 0, 1));
      if (hole(r) || (r && hole(r - 1))) col.multiplyScalar(0.7);
    };
    this.parts.road.grid({
      R: N + 1, C, pos, bounds: this.cuts, segs, lv: U.map((u) => (SH_TEX + ((u + 1) / 2) * ROAD_TEX) / STRIP), flip: true, loop: true, hole,
      color: tint, uv: (r, c, o) => { o.x = (U[c] + 1) / 2; o.y = (r * this.step) / TEX_LEN; },
      lods: [{ dr: 2, cols: [0, 2, 4, 6, 8] }, { dr: 5, cols: [0, 4, 8] }],
    });

    // Bas-côtés : bourrelet irrégulier de matière repoussée par le souffle des réacteurs, puis pente douce ;
    // talus raide le long des rampes de saut. Les ouvrages (ponts, piste suspendue) sont faits par buildDecks.
    if (elev) return;
    const cIn = new THREE.Color(th.shoulder), cOut = new THREE.Color(th.ground.base), cEmb = new THREE.Color(th.strata[1]);
    const OFF = [0, 0.5, 1.3, 3, 6, 10], DY = [0, 0.1, 0.03, -0.12, -0.5, -1.1], K = OFF.length;
    const flat = (r) => this.deck[r % N] || this.deck[(r + 1) % N] || hole(r);
    for (const side of [-1, 1]) {
      const p2 = new Float32Array((N + 1) * K * 3);
      const col = [];
      for (let k = 0; k <= N; k++) {
        const i = k % N, e = this.width[i] / 2, s = i * this.step, y0 = this.py[i] + this.visualY(i, side);
        const wall = this.wallH[i] > 0.8 || this.tunnel[i];
        for (let q = 0; q < K; q++) {
          const c = side < 0 ? K - 1 - q : q, o = (k * K + q) * 3; // colonnes toujours de gauche à droite
          let lat = OFF[c], dy = DY[c];
          if (this.embank[i]) {
            lat = 1.2 * (c / (K - 1)) ** 0.7 + (c > 1 ? 0.7 * noise2(s / 7 + side * 9, c * 1.3) + 0.5 : 0); dy = -16 * (c / (K - 1)) ** 1.6;
          } else {
            const n = noise2(s / 9 + side * 31, c * 0.9), g = noise1(s / 23 + side * 7);
            if (wall) { lat *= this.tunnel[i] ? 0.16 : 0.42; dy *= 0.35; }
            if (c > 0 && c < K - 1) { lat += (wall ? 0.15 : 0.35) * n * c * 0.5; dy += (c < 4 ? 0.13 : 0.25) * n + (c < 3 ? 0.1 * Math.max(0, g) : 0); }
            if (c === 1 || c === 2) dy = Math.max(dy, -0.05);
          }
          const l = side * (e + lat);
          p2[o] = this.px[i] + this.rx[i] * l; p2[o + 1] = y0 + dy - (c === 0 ? 0.015 : 0); p2[o + 2] = this.pz[i] + this.rz[i] * l;
        }
      }
      this.parts.ground.grid({
        R: N + 1, C: K, pos: p2, bounds: this.cuts, segs, flip: true, loop: true, hole: flat,
        lv: OFF.map((_, q) => { const c = side < 0 ? K - 1 - q : q; const t = OFF[c] / 10; return (side < 0 ? SH_TEX * (1 - t) : SH_TEX + ROAD_TEX + SH_TEX * t) / STRIP; }),
        color: (r, q, c) => {
          const i = r % N, j = side < 0 ? K - 1 - q : q;
          if (this.embank[i]) c.copy(cIn).lerp(cEmb, Math.min(1, j / 3));
          else c.copy(cIn).lerp(cOut, smoothstep(0, 1, j / (K - 1))).multiplyScalar(0.95 + 0.07 * noise2(i * 0.35, j * 1.7 + side * 5));
        },
        lods: [{ dr: 2, cols: [0, 1, 3, 5].map((c) => (side < 0 ? K - 1 - c : c)).sort((a, b) => a - b) }, { dr: 5, cols: [0, K - 1] }],
      });
    }

    // Faces verticales au bord des sauts (tremplin et réception) : roche stratifiée légèrement en surplomb.
    for (const J of this.jumps) {
      for (const [i, dir] of [[J.lip, 1], [J.land, -1]]) {
        if (this.deck[i]) continue;
        const R = 9, CC = 13, e = this.width[i] / 2 + 1.2, p3 = new Float32Array(R * CC * 3);
        for (let r = 0; r < R; r++) for (let c = 0; c < CC; c++) {
          const o = (r * CC + c) * 3, u = (c / (CC - 1)) * 2 - 1, v = r / (R - 1), h = -30 * v ** 1.4;
          const f = r === 0 ? 0 : -0.5 - 1.6 * v + 1.1 * noise2(u * e * 0.22 + i, h * 0.35) + 0.5 * noise1(h * 0.8 + i);
          const lat = u * (e + (r ? 0.6 : 0)), y = r === 0 ? this.visualY(i, clamp(u, -1, 1)) : h;
          p3[o] = this.px[i] + this.rx[i] * lat + this.tx[i] * f * dir; p3[o + 1] = this.py[i] + y; p3[o + 2] = this.pz[i] + this.rz[i] * lat + this.tz[i] * f * dir;
        }
        const rc = this.atlas.rect(16, 32);
        this.parts.rock.grid({ R, C: CC, pos: p3, bounds: [0, R - 1], segs: [rc], lv: Array.from({ length: CC }, (_, c) => c / (CC - 1)), flip: dir < 0, chunkOf: () => this.chunkAt(i) });
      }
    }
  }

  // Profil d'une falaise : écrit dans out des couples (décalage latéral depuis le bord, hauteur relative à la piste).
  // Le pied reste derrière le bord de piste ; au-dessus, les bancs durs de la roche dépassent des bancs tendres.
  rockProfile(f, side, s, out) {
    const F = Track.FACE, P = Track.PLATEAU, H = f.H, o = side * 57.3, th = this.theme, bandH = th.bandH || 7.5;
    const foot = this.elevated ? this.elevated.floorY - f.y - 5 : -2.5, outer = this.elevated ? foot : -9;
    const big = 2.6 * noise1(s / 70 + o), mid = noise1(s / 17 + 3.1 + o), rim = 1.6 * noise1(s / 7 + 5.5 + o);
    const crack = Math.max(0, 1 - Math.abs(noise1(s / 21 + o * 1.3)) * 7), crack2 = Math.max(0, 1 - Math.abs(noise1(s / 9 + o * 2.1)) * 6);
    const talus = 1.4 + 1.1 * noise1(s / 9 + 3.1 + o);
    const amp = Math.min(1, H / 16), sink = 2.4 * (1 - smoothstep(0, 5, H)); // aux extrémités, la gorge sort doucement du sol
    let k = 0;
    for (let j = 0; j < F; j++) {
      const t = j / (F - 1), h = foot + (H + rim * t - foot) * t;
      const wx = f.x + f.rx * side * (f.e + 3), wz = f.z + f.rz * side * (f.e + 3);
      // bancs alignés sur les strates colorées du matériau (même formule que rockMaterial)
      const b = (f.y + h + Math.sin(wx * 0.011 + wz * 0.007) * 4 + Math.sin(wz * 0.043) * 1.2) / bandH, bi = Math.floor(b), bf = b - bi;
      const hard = noise1(bi * 1.37 + 0.5), next = noise1(bi * 1.37 + 1.87);
      const ledge = lerp(hard, next, smoothstep(0.84, 0.98, bf)) * 2.3 - 1.0 * bf;
      const up = smoothstep(0, 0.14, t);
      let lo = 0.45 + talus * smoothstep(0, 0.1, t) + (2.2 * t + big + 1.7 * mid * (0.4 + t)) * up
        + (ledge + 1.25 * noise2(s / 6.5 + o, h / 4.6) + 0.55 * noise2(s / 2.6, h / 2.1 + o)) * up * amp
        + (3.4 * crack * crack + 1.7 * crack2 * crack2) * up * amp + 3.4 * smoothstep(0.93, 1, t) ** 2;
      if (lo < 0.45) lo = 0.45 + 0.1 * t;
      out[k++] = lo; out[k++] = h - sink;
    }
    const lip = out[k - 2];
    for (let j = 0; j < P.length; j++) {
      const l = Math.max(lip + 1.5 + j, P[j]), t = (l - 6) / 90;
      const n = noise2(s / 26 + o, l / 19), m = noise2(s / 9, l / 8 + o);
      let h = H + rim * (1 - Math.min(1, j / 2)) + ((1.8 + 2.6 * n) * smoothstep(0, 0.15, t) + 0.8 * m) * amp - sink;
      if (l > 60) h = lerp(h, outer, smoothstep(0, 1, (l - 60) / 36) ** 0.8);
      out[k++] = l + (j < P.length - 1 ? 2.5 * m : 0); out[k++] = j === P.length - 1 ? outer : h;
    }
    return out;
  }

  // Façades d'immeubles : corniches chanfreinées, retrait puis acrotère et toit. Les moulures sont calées entre deux
  // rangées de fenêtres (grille en hauteur monde de facadeMaterial), donc horizontales sur toute une rangée d'immeubles.
  cityProfile(f, side, s, out, ref) {
    const H = f.H, foot = this.elevated ? this.elevated.floorY - f.y - 5 : -2.5, outer = this.elevated ? foot : -9;
    const wh = (this.theme.facade && this.theme.facade.winH) || 3.6, r = ref || { y: this.avgY, H };
    const snap = (q) => Math.min(wh * (Math.round((r.y + q * r.H) / wh) - 0.12) - f.y, q * H);
    const st = 2.5 + 2 * Math.sign(noise1(s / 90 + side * 13)), y7 = snap(0.7);
    let k = 0;
    const p = (l, h) => { out[k++] = l; out[k++] = h; };
    p(0.45, foot); p(0.45, 0.8); p(0.8, 1.15);
    for (const q of [0.22, 0.46]) { const y = snap(q); p(0.8, y); p(0.45, y + 0.35); p(0.45, y + 0.85); p(0.8, y + 1.15); }
    p(0.8, y7 - 0.9); p(0.5, y7 - 0.6); p(0.5, y7 + 0.7); p(0.85, y7 + 0.7); p(0.95, y7);
    p(st + 0.9, y7); p(st + 0.9, H - 0.5); p(st + 0.6, H - 0.2); p(st + 0.6, H + 0.9); p(st + 1.1, H + 0.9); p(st + 1.2, H); p(40, H); p(70, H); p(70.5, outer);
    return out;
  }

  // Points de repère d'une falaise à l'échantillon i, [décalage latéral depuis le bord, hauteur] ; les pillards s'y
  // postent. Convention conservée : l'élément 6 est l'arête du sommet, l'élément 7 le point suivant du plateau.
  wallProfile(i, side) {
    const city = this.theme.wallStyle === 'city', f = this.frameAt(i), p = [];
    (city ? this.cityProfile : this.rockProfile).call(this, f, side, i * this.step, p);
    const rim = city ? 21 : Track.FACE - 1, out = [];
    for (let k = 0; k < 6; k++) { const j = Math.round((k * (rim - 1)) / 5); out.push([p[j * 2], p[j * 2 + 1]]); }
    for (let j = rim; j < p.length / 2; j++) out.push([p[j * 2], p[j * 2 + 1]]);
    return out;
  }

  buildWalls() {
    const city = this.theme.wallStyle === 'city', PER = city ? 1 : 2;
    const C = city ? 25 : Track.FACE + Track.PLATEAU.length;
    const f = {}, prof = new Float32Array(C * 2), crease = new Set();
    // rnd : éboulis au pied des falaises
    const rnd = mulberry32(4242);
    for (const run of this.runs((i) => this.wallH[i] > 0.8)) {
      // une rangée de plus de chaque côté : la falaise sort de terre au lieu de commencer par une marche
      const ext = { start: (run.start - 1 + this.N) % this.N, n: Math.min(this.N, run.n + 2), loop: run.loop };
      if (run.loop) { ext.start = 0; ext.n = this.N; }
      const S = this.splitRun(ext, PER), R = S.rows + 1;
      const ref = { y: 0, H: 0 };
      for (let k = 0; k <= ext.n; k++) { const i = (ext.start + k) % this.N; ref.y += this.py[i] / (ext.n + 1); ref.H = Math.max(ref.H, this.wallH[i]); }
      for (const side of [-1, 1]) {
        const pos = new Float32Array(R * C * 3), acc = new Float64Array(C);
        for (let r = 0; r < R; r++) {
          const q = ext.start + r / PER, s = (q * this.step) % this.length;
          this.frameAt(q, f);
          if (city) this.cityProfile(f, side, s, prof, ref); else this.rockProfile(f, side, s, prof);
          for (let c = 0; c < C; c++) {
            const l = side * (f.e + prof[c * 2]), o = (r * C + c) * 3;
            pos[o] = f.x + f.rx * l; pos[o + 1] = f.y + prof[c * 2 + 1]; pos[o + 2] = f.z + f.rz * l;
            if (c) acc[c] += Math.hypot(prof[c * 2] - prof[c * 2 - 2], prof[c * 2 + 1] - prof[c * 2 - 1]) * (prof[c * 2] > 14 ? 0.3 : 1);
          }
        }
        for (let c = 1; c < C; c++) acc[c] += acc[c - 1];
        const lv = Array.from(acc, (v) => v / acc[C - 1]);
        const segs = this.atlas.strip(S.lens, 0.8, 72, run.loop);
        const key = (c) => S.key(c);
        const keep = (m) => { const a = []; for (let c = 0; c < C; c++) if (c % m === 0 || c === C - 1 || (!city && c === Track.FACE - 1)) a.push(c); return a; };
        this.parts.rock.grid({
          R, C, pos, bounds: S.bounds, segs, lv, flip: side > 0, loop: run.loop, crease, chunkOf: key,
          lods: city ? [{ dr: 2, cols: Array.from({ length: C }, (_, c) => c) }, { dr: 4, cols: [0, 2, 10, 15, 16, 18, 20, 22, 24] }] : [{ dr: 2, cols: keep(2) }, { dr: 5, cols: keep(4) }],
        });
        if (city) continue;
        // éboulis : petits blocs au pied, éclairés par le texel de falaise le plus proche
        for (let k = 0; k < S.bounds.length - 1; k++) {
          const sg = segs[k], r0 = S.bounds[k], r1 = S.bounds[k + 1];
          for (let r = r0 + 1; r < r1 - 1; r += 3 + Math.floor(rnd() * 4)) {
            this.frameAt(ext.start + r / PER, f);
            if (f.H < 6) continue;
            const sz = 0.3 + 0.95 * rnd() ** 2, g = rubble(Math.floor(rnd() * 4));
            const lat = side * (f.e + 0.35 + sz + rnd() * 1.1), m = new THREE.Matrix4();
            m.makeRotationY(rnd() * 6.28).scale(new THREE.Vector3(sz, sz * (0.6 + 0.4 * rnd()), sz));
            m.setPosition(f.x + f.rx * lat, f.y - 0.25 + sz * 0.3, f.z + f.rz * lat);
            const lu = sg.x + ((r - r0) / (r1 - r0)) * sg.n, lw = sg.y + sg.across * lv[2];
            this.parts.rock.add(key(k), g.clone().applyMatrix4(m), () => [lu, lw], [null, null]);
          }
        }
      }
    }
  }

  // Repère local (droite, haut, arrière) d'un échantillon : pour poser des objets sur la piste.
  frameMatrix(i, lat = 0, yOff = 0) {
    const m = new THREE.Matrix4();
    const R = new THREE.Vector3(this.rx[i], 0, this.rz[i]);
    const U = new THREE.Vector3(0, 1, 0);
    const Bk = new THREE.Vector3(-this.tx[i], 0, -this.tz[i]);
    m.makeBasis(R, U, Bk);
    m.setPosition(this.px[i] + R.x * lat, this.py[i] + yOff, this.pz[i] + R.z * lat);
    return m;
  }

  addObstacle(i, lat, r, kind) {
    this.obstacles.push({
      x: this.px[i] + this.rx[i] * lat,
      z: this.pz[i] + this.rz[i] * lat,
      r, lat, index: i, s: i * this.step, kind,
    });
  }

  // Ajoute un tube (sweepTube) posé dans le repère de l'échantillon i, avec sa zone de carte d'éclairage.
  addTube(part, i, tube, { texel = 0.9, lods = true, share = null } = {}) {
    const m = this.frameMatrix(i), v = new THREE.Vector3(), { R, C, pos } = tube;
    for (let k = 0; k < R * C; k++) { v.fromArray(pos, k * 3).applyMatrix4(m); v.toArray(pos, k * 3); }
    const seg = share || this.atlas.rect(clamp(tube.length / texel, 8, 160), clamp(tube.girth / texel, 8, 40), true);
    const even = (n) => Array.from({ length: C }, (_, c) => c).filter((c) => c % n === 0 || c === C - 1);
    part.grid({
      R, C, pos, bounds: [0, R - 1], segs: [seg], lv: Array.from({ length: C }, (_, c) => (share ? 0.5 : c / (C - 1))), flip: true, tube: true,
      chunkOf: () => this.chunkAt(i), lods: lods ? [{ dr: 2, cols: even(2) }, { dr: 4, cols: even(3) }] : [{ dr: 3, cols: even(2) }, { dr: 8, cols: even(3) }],
    });
  }

  buildArches() {
    const { stone, clay } = this.parts;
    let seed = 1;
    const rnd = mulberry32(777);
    const V = (x, y, z = 0) => new THREE.Vector3(x, y, z);
    for (const a of this.def.arches) {
      const i0 = this.indexAt(a.at);
      const count = a.count || 1;
      for (let c = 0; c < count; c++) {
        const i = (i0 + Math.round((c * (a.spacing || 0)) / this.step)) % this.N;
        const e = this.width[i] / 2;
        const H = this.wallH[i];
        const path = [], radii = [];
        seed += 13.7;
        if (a.type === 'stone') {
          const thk = a.thick || 4;
          const half = e + thk * 1.8 + 2;
          const hh = a.height || 26;
          path.push(V(-half - 1, -6)); radii.push(thk * 2.3);
          path.push(V(-half - 0.6, -2.2)); radii.push(thk * 2.1);
          const segs = 40;
          for (let k = 0; k <= segs; k++) {
            const u = k / segs, ang = Math.PI - (0.5 - 0.5 * Math.cos(u * Math.PI) * 0.35 + (u - 0.5) * 0.65) * Math.PI;
            const sn = Math.max(0, Math.sin(ang));
            path.push(V(Math.cos(ang) * half, 0.4 + hh * Math.pow(sn, 0.85), Math.sin(u * 15) * 0.7));
            radii.push(thk * (1 + 0.85 * Math.pow(1 - sn, 1.5)));
          }
          path.push(V(half + 0.6, -2.2)); radii.push(thk * 2.1);
          path.push(V(half + 1, -6)); radii.push(thk * 2.3);
          this.addTube(stone, i, sweepTube(path, radii, 18, 0.24, seed, { flat: 1.15, ledge: 0.55 }));
          this.addObstacle(i, -half, thk * 1.75, 'pillar');
          this.addObstacle(i, half, thk * 1.75, 'pillar');
          this.archSpans.push(i);
        } else if (a.type === 'split') {
          const thk = a.thick || 3;
          const half = e + thk * 1.6 + 2;
          const hh = a.height || 20;
          for (const sgn of [-1, 1]) {
            const p2 = [], r2 = [], cx = sgn * half / 2;
            p2.push(V(cx - half / 2 - 0.6, -6)); r2.push(thk * 1.9);
            const segs = 30;
            for (let k = 0; k <= segs; k++) {
              const ang = Math.PI - (k / segs) * Math.PI, sn = Math.max(0, Math.sin(ang));
              p2.push(V(cx + Math.cos(ang) * (half / 2), 0.2 + hh * Math.pow(sn, 0.8)));
              r2.push(thk * (1 + 0.8 * Math.pow(1 - sn, 1.5)));
            }
            p2.push(V(cx + half / 2 + 0.6, -6)); r2.push(thk * 1.9);
            this.addTube(stone, i, sweepTube(p2, r2, 16, 0.2, seed + sgn * 5, { ledge: 0.4 }));
          }
          this.addObstacle(i, 0, thk * 1.7, 'pillar');
          this.addObstacle(i, -half, thk * 1.7, 'pillar');
          this.addObstacle(i, half, thk * 1.7, 'pillar');
          this.archSpans.push(i);
        } else if (a.type === 'clay') {
          const thk = 2.4;
          const half = e + 6;
          const hh = (a.height || 17) * (0.9 + rnd() * 0.25);
          const segs = 32;
          path.push(V(-half, -5)); radii.push(thk * 1.6);
          for (let k = 0; k <= segs; k++) {
            const u = -Math.cos((k / segs) * Math.PI) * 0.45 + ((k / segs) * 2 - 1) * 0.55; // plus de points aux pieds
            path.push(V(u * half, hh * (1 - Math.pow(Math.abs(u), 2.2))));
            radii.push(thk * (1 + 0.5 * Math.pow(Math.abs(u), 3)));
          }
          path.push(V(half, -5)); radii.push(thk * 1.6);
          const smooth = this.theme.archClay && this.theme.archClay.smooth;
          this.addTube(clay, i, sweepTube(path, radii, 14, smooth ? 0.03 : 0.12, seed, { ledge: smooth ? 0 : 0.18 }));
          this.addObstacle(i, -half, thk * 1.4, 'pillar');
          this.addObstacle(i, half, thk * 1.4, 'pillar');
          this.archSpans.push(i);
        } else if (a.type === 'bridge') {
          if (H < 10) continue;
          const half = e + 16;
          const yb = H * (0.45 + rnd() * 0.35);
          const sag = 4 + rnd() * 4;
          const segs = 26;
          for (let k = 0; k <= segs; k++) {
            const u = k / segs * 2 - 1;
            path.push(V(u * half, yb - sag * (1 - u * u) + (Math.abs(u) > 0.8 ? (Math.abs(u) - 0.8) * 25 : 0)));
            radii.push(4 + 2.5 * Math.pow(Math.abs(u), 2));
          }
          this.addTube(stone, i, sweepTube(path, radii, 16, 0.28, seed, { flat: 1.35, ledge: 0.6 }));
          this.archSpans.push(i);
        }
      }
    }
    this.archSpans.sort((a, b) => a - b);
  }

  buildBoulders() {
    const list = this.def.boulders || [];
    if (!list.length) return;
    const color = this.theme.rockColors[0];
    const part = this.parts.boulders = new Part('boulders', toon(matParams({ color, layer: 'rock', mapping: 'triplanar', lightmap: true })), { bake: { kind: 'color', color } });
    list.forEach((b, k) => {
      const i = this.indexAt(b.at), R = 12, C = 19, pos = new Float32Array(R * C * 3);
      const cx = this.px[i] + this.rx[i] * b.lat, cy = this.py[i] + b.r * 0.35, cz = this.pz[i] + this.rz[i] * b.lat;
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
        // sphère déformée : facettes de fracture (bruit quantifié) + érosion douce
        const la = (r / (R - 1) - 0.5) * Math.PI, lo = ((c % (C - 1)) / (C - 1)) * Math.PI * 2;
        const x = Math.cos(la) * Math.cos(lo), y = Math.sin(la), z = Math.cos(la) * Math.sin(lo);
        const n = noise2(x * 1.7 + k * 5.1 + y, z * 1.7 - y * 1.3) * 0.2 + noise2(x * 4 + k, z * 4 + y * 3) * 0.09;
        const s = b.r * (0.98 + n), o = (r * C + c) * 3;
        pos[o] = cx + x * s; pos[o + 1] = cy + y * s * 0.92; pos[o + 2] = cz + z * s;
      }
      part.grid({ R, C, pos, bounds: [0, R - 1], segs: [this.atlas.rect(16, 24, true)], lv: Array.from({ length: C }, (_, c) => c / (C - 1)), tube: true, chunkOf: () => this.chunkAt(i) });
      this.addObstacle(i, b.lat, b.r * 0.95, 'boulder');
    });
  }

  // Position, en texels de la carte d'éclairage, du point de la piste ou du bas-côté à l'indice fractionnaire q et au
  // décalage latéral lat. Sert aux petits objets posés au bord et aux requêtes de lumière des mobiles.
  roadUV(q, lat, out) {
    const N = this.N, c = this.chunkAt(Math.floor(q) % N), sg = this.roadSegs[c], i = Math.floor(q) % N, j = (i + 1) % N;
    const e = lerp(this.width[i], this.width[j], q - Math.floor(q)) / 2, a = Math.abs(lat);
    const v = a <= e ? SH_TEX + ((lat / e + 1) / 2) * ROAD_TEX : lat < 0 ? SH_TEX * (1 - Math.min(1, (a - e) / 10)) : SH_TEX + ROAD_TEX + SH_TEX * Math.min(1, (a - e) / 10);
    out.x = sg.x + ((q % N - this.cuts[c]) / (this.cuts[c + 1] - this.cuts[c])) * sg.n;
    out.y = sg.y + v;
    return out;
  }

  roadTexel(i, lat) { const o = this.roadUV(i, lat, {}); return [o.x, o.y]; }

  // Balises de bord de piste + mâts à bannières : des repères verticaux qui défilent = sensation de vitesse.
  buildMarkers() {
    const N = this.N, th = this.theme, struct = this.parts.struct;
    const spacing = Math.round(12 / this.step);
    // balise chanfreinée : [rayon, hauteur, 1 = bande colorée]
    const post = lathe([[0.5, -0.4], [0.46, 0.55], [0.46, 0.62], [0.42, 0.95], [0.3, 1.05], [0.001, 1.07]], 7);
    const low = lathe([[0.5, -0.4], [0.42, 1.0], [0.001, 1.06]], 4);
    const c = new THREE.Color();
    for (let i = 0, k = 0; i < N - spacing / 2; i += spacing, k++) {
      if (this.deck[i] || this.gap[i] || this.tunnel[i]) continue; // les ponts ont leurs barrières
      for (const side of [-1, 1]) {
        const lat = side * (this.width[i] / 2 + 0.9), uv = this.roadTexel(i, lat);
        const m = new THREE.Matrix4().makeTranslation(this.px[i] + this.rx[i] * lat, this.py[i] - 0.1, this.pz[i] + this.rz[i] * lat);
        tint(post, c.set(th.markerColors[k % 2])); tint(low, c);
        addPair(struct, this.chunkAt(i), post, low, m, () => uv);
      }
    }
    if (!th.poles || this.railed) return;
    // mâts à bannière dans les zones ouvertes : la toile est gonflée par le vent
    const pole = lathe([[0.32, -1], [0.26, 0.3], [0.17, 0.5], [0.13, 9.6], [0.2, 9.7], [0.2, 9.95], [0.001, 10.1]], 7);
    const poleLow = lathe([[0.26, -1], [0.14, 10]], 4);
    tint(pole, c.set(0x5a4636)); tint(poleLow, c);
    const flag = flagGeometry(), pSpacing = Math.round(70 / this.step), cols = th.flagColors;
    for (let i = 0, k = 0; i < N; i += pSpacing, k++) {
      if (this.wallH[i] > 2 || this.deck[i] || this.tunnel[i] || this.gap[i] || this.embank[i]) continue;
      for (const side of [-1, 1]) {
        const lat = side * (this.width[i] / 2 + 7), uv = this.roadTexel(i, lat);
        const m = new THREE.Matrix4().makeRotationY(Math.atan2(this.tx[i], this.tz[i]));
        m.setPosition(this.px[i] + this.rx[i] * lat, this.py[i] - 0.6, this.pz[i] + this.rz[i] * lat);
        tint(flag, c.set(cols[(k + (side > 0 ? 1 : 0)) % cols.length]));
        addPair(struct, this.chunkAt(i), pole, poleLow, m, () => uv);
        struct.add(this.chunkAt(i), flag.clone().applyMatrix4(m), () => uv, [Array.from(flag.index.array), null]);
      }
    }
  }

  // Tabliers (ponts, piste suspendue) : rive chanfreinée, consoles puis caisson central ; about fermé au bord des sauts.
  buildDecks() {
    const N = this.N, th = this.theme, elev = !!this.elevated;
    const base = new THREE.Color(th.bridgeColor ?? (elev ? th.elevated.deckColor || 0x555a66 : 0x6a5a48));
    const half = [[0, -0.03], [0.62, -0.03], [0.74, -0.16], [0.74, -0.16], [0.74, -1.15], [0.74, -1.15], [0.5, -1.35], [-2.2, -1.7], [-0.36, -3.3], [-0.36, -3.3], [-0.4, -3.65], [-0.4, -3.65]];
    // colonnes de gauche à droite en passant par-dessous ; les décalages < 0 au-delà de l'indice 7 sont des fractions de e
    const K = half.length, C = K * 2;
    const at = (c, e) => { const j = c < K ? c : C - 1 - c, sd = c < K ? -1 : 1; const [l, h] = half[j]; return [sd * (j > 7 ? e * (1 + l) : Math.max(e * 0.5, e + l)), h]; };
    const crease = new Set([2, 4, 8, 10, C - 4, C - 6, C - 10, C - 12]);
    const acc = [0];
    for (let c = 1; c < C; c++) { const a = at(c - 1, 18), b = at(c, 18); acc.push(acc[c - 1] + Math.hypot(a[0] - b[0], a[1] - b[1])); }
    const lv = acc.map((v) => v / acc[C - 1]);
    const isDeck = (i) => elev || this.deck[((i % N) + N) % N];
    for (const run of this.runs((i) => isDeck(i) || isDeck(i + 1) || isDeck(i - 1))) {
      const S = this.splitRun(run), R = S.rows + 1, pos = new Float32Array(R * C * 3);
      for (let r = 0, o = 0; r < R; r++) {
        const i = (run.start + r) % N, e = this.width[i] / 2;
        for (let c = 0; c < C; c++) {
          const [l, h] = at(c, e), u = clamp(l / e, -1, 1);
          pos[o++] = this.px[i] + this.rx[i] * l; pos[o++] = this.py[i] + this.visualY(i, u) + h; pos[o++] = this.pz[i] + this.rz[i] * l;
        }
      }
      const hole = (r) => this.gap[(run.start + r) % N] || this.gap[(run.start + r + 1) % N];
      const segs = this.atlas.strip(S.lens, 2, 40, run.loop);
      this.parts.struct.grid({
        R, C, pos, bounds: S.bounds, segs, lv, crease, loop: run.loop, hole, chunkOf: S.key,
        color: (r, c, col) => col.copy(base).multiplyScalar(c > 5 && c < C - 6 ? 0.72 : 1),
        lods: [{ dr: 3, cols: [0, 1, 3, 4, 7, 9, 11, 12, 14, 16, 19, 20, 22, 23] }, { dr: 6, cols: [0, 1, 4, 11, 12, 19, 22, 23] }],
      });
      // abouts du tablier de part et d'autre d'un saut
      for (const J of this.jumps) for (const [i, dir] of [[J.lip, 1], [J.land, -1]]) {
        const r = (i - run.start + N) % N;
        if (r > run.n || !isDeck(i)) continue;
        const shape = new THREE.BufferGeometry(), p = [], id = [], e = this.width[i] / 2;
        for (let c = 0; c < C; c++) { const o = (r * C + c) * 3; p.push(pos[o], pos[o + 1], pos[o + 2]); }
        for (let c = 0; c < K - 1; c++) { const a = c, b = c + 1, d = C - 1 - c, f = C - 2 - c; if (dir > 0) id.push(a, b, d, b, f, d); else id.push(a, d, b, b, d, f); }
        shape.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
        shape.setIndex(id);
        shape.computeVertexNormals();
        tint(shape, base);
        const rc = this.atlas.rect(32, 8);
        this.parts.struct.add(this.chunkAt(i), shape, (q) => { const [l, h] = at(q, e); return [rc.x + clamp((l / (e + 0.8) + 1) / 2, 0, 1) * rc.n, rc.y + clamp(-h / 3.7, 0, 1) * rc.across]; });
      }
    }
  }

  // Barrières continues le long des deux bords (pistes urbaines, suspendues, ponts) : profil béton chanfreiné et liseré lumineux.
  buildRails() {
    const N = this.N, th = this.theme;
    const railAt = (i) => (this.railed || this.deck[i]) && !this.gap[i];
    const dark = new THREE.Color(th.elevated ? th.elevated.deckColor || 0x3a3e4a : th.bridgeColor ?? 0x3a3e4a).multiplyScalar(0.8);
    const glowCol = new THREE.Color(th.railColor);
    const glow = this.parts.railGlow = new Part('railGlow', new THREE.MeshBasicMaterial({ color: glowCol.clone().multiplyScalar(1.6) }), { bake: { kind: 'skip' } });
    const BASE = [[0.1, -0.1], [0.14, 0.42], [0.26, 0.76], [0.32, 0.84], [0.5, 0.84], [0.56, 0.76], [0.6, -0.1]];
    const LINE = [[0.35, 0.84], [0.35, 0.98], [0.38, 1.03], [0.44, 1.03], [0.47, 0.98], [0.47, 0.84]];
    for (const run of this.runs(railAt)) {
      const S = this.splitRun(run), R = S.rows + 1;
      for (const side of [-1, 1]) {
        const sweep = (prof, part, extra) => {
          const C = prof.length, pos = new Float32Array(R * C * 3);
          for (let r = 0, o = 0; r < R; r++) {
            const i = (run.start + r) % N, e = this.width[i] / 2, y0 = this.py[i] + this.visualY(i, side);
            for (const [l, h] of prof) { pos[o++] = this.px[i] + this.rx[i] * side * (e + l); pos[o++] = y0 + h; pos[o++] = this.pz[i] + this.rz[i] * side * (e + l); }
          }
          part.grid({ R, C, pos, bounds: S.bounds, segs: S.lens.map(() => ({ x: 0, y: 0, n: 0, across: 0 })), lv: prof.map((_, c) => c / (C - 1)), flip: side > 0, loop: run.loop, chunkOf: S.key, ...extra });
        };
        // la barrière réutilise les texels du bord de piste : pas de place supplémentaire dans la carte
        const first = this.parts.struct.count;
        sweep(BASE, this.parts.struct, { color: (r, c, col) => col.copy(dark).multiplyScalar(c === 3 || c === 4 ? 1.35 : 1), lods: [{ dr: 3, cols: [0, 3, 4, 6] }, { dr: 6, cols: [0, 3, 6] }] });
        this.shareRoadTexels(this.parts.struct, first, run, S, BASE.length, side);
        sweep(LINE, glow, { lods: [{ dr: 3, cols: [0, 2, 5] }, { dr: 6, cols: [0, 2, 5] }] });
      }
      // le liseré éclaire réellement la chaussée dans le précalcul
      for (let k = 1; k < run.n; k += 2) {
        const i = (run.start + k) % N;
        for (const side of [-1, 1]) this.addLamp(i, side * (this.width[i] / 2 + 0.3), 0.95, -side, 0, this.step * 2, 0.22, glowCol, 3);
      }
    }
  }

  shareRoadTexels(part, first, run, S, C, side) {
    let v = first;
    for (let k = 0; k < S.bounds.length - 1; k++) {
      for (let r = S.bounds[k]; r <= S.bounds[k + 1]; r++) {
        const i = (run.start + r) % this.N, uv = this.roadTexel(i, side * (this.width[i] / 2 - 0.4));
        for (let c = 0; c < C; c++, v++) { part.lm[v * 2] = uv[0]; part.lm[v * 2 + 1] = uv[1]; }
      }
    }
  }

  // Source surfacique du précalcul : centre, normale (droite locale nr, haut nu), longueur le long de la piste,
  // largeur, radiance ; omni : rayonne aussi vers l'arrière.
  addLamp(i, lat, h, nr, nu, length, width, color, power, omni = false) {
    this.lamps.push({
      x: this.px[i] + this.rx[i] * lat, y: this.py[i] + h, z: this.pz[i] + this.rz[i] * lat,
      nx: this.rx[i] * nr, ny: nu, nz: this.rz[i] * nr, tx: this.tx[i], tz: this.tz[i], length, area: length * width, omni,
      r: color.r * power, g: color.g * power, b: color.b * power,
    });
  }

  // Piliers sous une piste suspendue ou un pont : fût, chapiteau évasé et semelle.
  buildPylons() {
    const N = this.N, el = this.elevated, struct = this.parts.struct;
    const spacing = Math.round(48 / this.step);
    const color = new THREE.Color(el ? el.pylonColor || 0x888888 : this.theme.pylonColor ?? this.theme.bridgeColor ?? 0x7a6a58);
    const count = Math.ceil(N / spacing) * 2 + 8;
    let n = 0;
    for (let i = 0; i < N && n < count - 1; i += spacing) {
      const onElev = el && el.pylons && this.wallH[i] <= 5;
      if (!(onElev || this.deck[i]) || this.tunnel[i] || this.gap[i]) continue;
      const e = this.width[i] / 2;
      const top = this.py[i] - 3.1;
      const bottom = el ? el.floorY : this.underY(i) - 8;
      const len = top - bottom;
      if (len < 2) continue;
      for (const side of [-1, 1]) {
        const lat = e * 0.55 * side, x = this.px[i] + this.rx[i] * lat, z = this.pz[i] + this.rz[i] * lat;
        const prof = [[2.6, 0], [2.5, 0.5], [1.75, 2.2], [1.7, Math.min(3, len * 0.4)], [2.15, len * 0.93], [2.4, len]];
        const R = prof.length, C = 11, pos = new Float32Array(R * C * 3);
        for (let r = 0, o = 0; r < R; r++) for (let c = 0; c < C; c++) {
          const a = ((c % 10) / 10) * Math.PI * 2;
          pos[o++] = x + Math.cos(a) * prof[r][0]; pos[o++] = top - prof[r][1]; pos[o++] = z + Math.sin(a) * prof[r][0];
        }
        // la carte est resserrée vers le haut du fût, seul visible depuis la piste
        struct.grid({
          R, C, pos, bounds: [0, R - 1], segs: [this.atlas.rect(16, 8, true)], lv: Array.from({ length: C }, (_, c) => c / 10), tube: true,
          color: (r, c, col) => col.copy(color), chunkOf: () => this.chunkAt(i), lods: [{ dr: 1, cols: [0, 2, 4, 6, 8, 10] }, { dr: 5, cols: [0, 2, 5, 7, 10] }],
        });
        n++;
      }
    }
  }

  // Ligne de départ : damier peint qui épouse le bombé de la chaussée.
  buildStartLine() {
    const e = this.width[0] / 2, g = new THREE.PlaneGeometry(e * 2, 5, 8, 1), p = g.attributes.position;
    g.rotateX(-Math.PI / 2);
    g.applyMatrix4(this.frameMatrix(0, 0, 0));
    const lm = new Float32Array(p.count * 2), q = {};
    for (let i = 0; i < p.count; i++) {
      this.query(p.getX(i), p.getZ(i), -1, q);
      p.setY(i, q.y + this.visualY(q.index, clamp(q.lateral / e, -1, 1)) + 0.02);
      const t = this.roadTexel(q.index, clamp(q.lateral, -e, e));
      lm[i * 2] = t[0] / this.atlas.w; lm[i * 2 + 1] = t[1] / this.atlas.h;
    }
    g.computeVertexNormals();
    g.setAttribute('lmuv', new THREE.BufferAttribute(lm, 2));
    const mat = toon(matParams({ map: makeCheckerTexture(), roughness: 0.7, lightmap: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    const m = new THREE.Mesh(g, mat);
    m.name = 'startLine';
    m.userData.bake = { kind: 'skip' };
    this.group.add(m);
  }
}
Track.FACE = 28;
Track.PLATEAU = [9, 13, 20, 30, 44, 58, 68, 78, 88, 96];

// ---------------------------------------------------------------- petites géométries
// Solide de révolution à facettes adoucies (le chanfrein vient du profil lui-même). prof = [[rayon, hauteur], ...] de bas en haut.
export function lathe(prof, sides) {
  const g = new THREE.LatheGeometry(prof.map(([r, h]) => new THREE.Vector2(r, h)), sides);
  g.deleteAttribute('uv');
  return g;
}

export function tint(g, c) {
  const n = g.attributes.position.count;
  if (!g.attributes.color) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  const a = g.attributes.color.array;
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
}

// Objet détaillé de près, version simplifiée à moyenne distance, rien au loin.
export function addPair(part, key, geo, low, m, lm) {
  part.add(key, geo.clone().applyMatrix4(m), lm, [null, null]);
  const g = low.clone().applyMatrix4(m), n = g.index.count;
  part.add(key, g, lm, [Array.from(g.index.array), null]);
  const idx = part.chunks.find((c) => c.key === key).idx[0];
  idx.length -= n; // la version simplifiée ne sert pas au niveau le plus fin
}

function flagGeometry() {
  const W = 8, H = 4, g = new THREE.BufferGeometry(), p = [], id = [];
  for (const back of [0, 1]) for (let y = 0; y <= H; y++) for (let x = 0; x <= W; x++) {
    const u = x / W;
    p.push(Math.sin(u * 5 + y * 0.35) * 0.28 * u + back * 0.02, 9.6 - 3.2 * (y / H) - 0.25 * u * u, 0.12 + u * 1.9);
  }
  const n = (W + 1) * (H + 1);
  for (const back of [0, 1]) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const a = back * n + y * (W + 1) + x, b = a + 1, c = a + W + 1, d = c + 1;
    if (back) id.push(a, b, c, b, d, c); else id.push(a, c, b, b, c, d);
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setIndex(id);
  g.computeVertexNormals();
  return g;
}

const RUBBLE = [];
function rubble(k) {
  if (RUBBLE[k]) return RUBBLE[k];
  const g = new THREE.IcosahedronGeometry(1, 0), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), s = 0.85 + 0.4 * noise2(Math.round(x * 50) * 0.13 + k * 7, Math.round(y * 50) * 0.17 + Math.round(z * 50) * 0.11);
    p.setXYZ(i, x * s, y * s, z * s);
  }
  g.computeVertexNormals();
  g.deleteAttribute('uv');
  return (RUBBLE[k] = g);
}
