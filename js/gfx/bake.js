// Éclairage précalculé d'un circuit (assets/bake/<id>.bin, produit par tools/bake).
//  - G.uLightMap : RVB = éclairement indirect encodé (E = v * v * uLightMapScale : ciel occulté, soleil rebondi, lave,
//    luminaires), A = visibilité du soleil ; lue avec l'attribut `lmuv` ;
//  - sondes SH d'ordre 1 le long de la piste, pour les objets mobiles et les instances.
// Fichier absent ou illisible : éclairage neutre et cohérent (ciel non occulté, soleil visible), le jeu fonctionne.
import * as THREE from 'three';
import { G } from './shared.js';
import { dynLights } from './lights.js';
import { getTrackDef } from '../tracks/index.js';
import { parseBake, composeAtlas } from './bakeCodec.js';

const FILE = (id) => new URL(`../../assets/bake/${id}.bin`, import.meta.url);
const CELL = 48;                       // maille de la recherche de l'échantillon de piste le plus proche (m)
const E0 = 0.886227;                   // éclairement moyen d'un rayonnement constant (SH d'ordre 0)
const VIEW = typeof location !== 'undefined' && new URLSearchParams(location.search).get('bakeview');
const loc = { q: 0, lat: 0, e: 1, y: 0, d: 0 }, uv = { x: 0, y: 0 }, smp = { r: 0, g: 0, b: 0, sun: 1 }, acc = new Float64Array(13);

let neutral = null;
function neutralMap() {
  if (!neutral) {
    neutral = new THREE.DataTexture(new Uint8Array(4), 1, 1, THREE.RGBAFormat);
    neutral.magFilter = neutral.minFilter = THREE.LinearFilter;
  }
  const c = G.uSkySH.value[0], d = neutral.image.data, enc = (v) => 255 * Math.sqrt(Math.min(1, (v > 0 ? v * E0 : 0.9) / 4));
  d[0] = enc(c.x); d[1] = enc(c.y); d[2] = enc(c.z); d[3] = 255;
  neutral.needsUpdate = true;
  return neutral;
}

export const bake = {
  ready: false, id: null, head: null, track: null, stale: false,
  _data: null, _probes: null, _grid: null, _tex: null,

  // Charge les données ; ne lève jamais d'erreur si elles sont absentes.
  async load(id) {
    if (this.ready && this.id === id) return true;
    this.dispose();
    this.id = id;
    const time = getTrackDef(id).theme.time;
    if (time && time.variant) return false; // autre heure du jour : le soleil précalculé n'est plus au bon endroit
    try {
      const r = await fetch(FILE(id));
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const bytes = new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
      if (this.id !== id) return false; // un autre circuit a été demandé entre-temps
      const file = parseBake(bytes), mips = composeAtlas(file), h = file.head;
      const t = new THREE.DataTexture(mips[0].data, h.w, h.h, THREE.RGBAFormat);
      t.mipmaps = mips;                    // trois niveaux seulement : au-delà, les morceaux voisins se mélangeraient
      t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
      t.generateMipmaps = false;
      t.anisotropy = 2;
      t.needsUpdate = true;
      this._tex = t; this._data = mips[0].data; this.head = h;
      this._probes = decodeProbes(file.planes.probes, h.probeScale);
      G.uLightMap.value = t; G.uLightMapScale.value = h.scale;
      this.ready = true;
    } catch (e) {
      console.info(`Éclairage précalculé absent pour « ${id} » (${e.message}) : éclairage neutre.`);
      this._neutral();
    }
    return this.ready;
  },

  _neutral() { G.uLightMap.value = neutralMap(); G.uLightMapScale.value = 4; },

  dispose() {
    if (this._tex) this._tex.dispose();
    this._tex = this._data = this._probes = this.head = null;
    this.ready = false;
    this._neutral();
  },

  // Appelé par Track.build() : relie les données à la géométrie (recherche rapide, contrôle de l'empreinte).
  attach(track) {
    this.track = track;
    this._grid = buildGrid(track);
    this.stale = this.ready && this.head.hash !== track.bakeHash;
    if (this.stale) {
      console.info(`Éclairage précalculé de « ${this.id} » périmé (${this.head.hash} au lieu de ${track.bakeHash}) : relancer tools/bake/bake.mjs.`);
      // une carte d'une autre taille ne correspond plus aux lmuv : mieux vaut un éclairage neutre
      if (this.head.w !== track.atlas.w || this.head.h !== track.atlas.h) { this.dispose(); }
    }
    if (VIEW !== null && VIEW !== false) track.lod.onFirst = () => showBake(track, VIEW);
  },

  // Relief modifié depuis le précalcul ? (env.heightAt comparé à quelques hauteurs enregistrées)
  checkTerrain(env) {
    if (!this.ready) { this._neutral(); return true; } // le ciel est connu à présent : la carte neutre prend sa couleur
    const t = env.track, ref = this.head.terrain;
    for (let k = 0; k < 24; k++) {
      const i = Math.floor((k * t.N) / 24), l = (k % 2 ? 1 : -1) * (t.width[i] / 2 + 30 + 9 * (k % 5));
      if (Math.abs(env.heightAt(t.px[i] + t.rx[i] * l, t.pz[i] + t.rz[i] * l) - ref[k]) > 1.5) {
        console.info(`Relief de « ${this.id} » modifié depuis le précalcul : relancer tools/bake/bake.mjs.`);
        return false;
      }
    }
    return true;
  },

  // Coordonnées `lmuv` (0..1) d'un point du terrain, bornées à la zone calculée. out = { x, y }
  terrainUV(x, z, out) {
    if (!this.track) { out.x = out.y = 0.5; return out; }
    return this.track.atlas.terrainUV(x, z, out);
  },

  // Éclairage indirect + visibilité du soleil en un point (pour les instances fixes, qui projettent elles-mêmes une ombre
  // précalculée : on évite de lire la leur). out = { r, g, b, sun }
  sample(x, y, z, out = {}) {
    if (!this.ready || !this.track) {
      const c = G.uSkySH.value[0];
      out.r = c.x * E0; out.g = c.y * E0; out.b = c.z * E0; out.sun = 1;
      return out;
    }
    const near = this._locate(x, z, y) && loc.d < loc.e + 14;
    if (near) {
      this._interp(y - loc.y);
      out.r = acc[0] * E0; out.g = acc[1] * E0; out.b = acc[2] * E0;
      out.sun = Math.max(acc[12], this._sun(x, y, z, acc[12]));
    } else {
      this._terrain(x, z, out);
      const d = this.head.sunDir, l = Math.hypot(d[0], d[2]) || 1;
      for (let k = 12; k <= 26; k += 14) { // le sol du côté du soleil n'est pas dans l'ombre de l'objet
        const s = this._terrain(x + (d[0] / l) * k, z + (d[2] / l) * k, smp);
        out.r = Math.max(out.r, s.r); out.g = Math.max(out.g, s.g); out.b = Math.max(out.b, s.b); out.sun = Math.max(out.sun, s.sun);
      }
    }
    return out;
  },

  // Sonde SH d'ordre 1 pour un objet mobile. sh = 4 Vector3 (convention THREE) ; renvoie la visibilité du soleil 0..1.
  // Le rebond au sol des lumières dynamiques proches est ajouté (GI dynamique légère, sans aucun rayon).
  probe(x, y, z, sh) {
    let sun = 1;
    if (!this.ready || !this.track) for (let i = 0; i < 4; i++) sh[i].copy(G.uSkySH.value[i]);
    else {
      const found = this._locate(x, z, y), k = found ? Math.min(1, Math.max(0, (loc.e + 22 - loc.d) / 12)) : 0;
      if (k > 0) {
        this._interp(y - loc.y);
        for (let i = 0; i < 4; i++) sh[i].set(acc[i * 3] * k, acc[i * 3 + 1] * k, acc[i * 3 + 2] * k);
        sun = this._sun(x, y, z, acc[12]);
      } else for (let i = 0; i < 4; i++) sh[i].set(0, 0, 0);
      if (k < 1) {
        // loin de la piste : la carte du terrain donne l'éclairement du sol ; le ciel vient d'en haut
        const s = this._terrain(x, z, smp), w = (1 - k) / E0;
        sh[0].x += s.r * w; sh[0].y += s.g * w; sh[0].z += s.b * w;
        sh[1].x += s.r * w * 0.5; sh[1].y += s.g * w * 0.5; sh[1].z += s.b * w * 0.5;
        sun = sun * k + s.sun * (1 - k);
      }
    }
    this._bounce(x, y, z, sh);
    return sun;
  },

  // --- interne (aucune allocation) ---
  // Échantillon de piste le plus proche -> loc { q, lat, e, y, d }
  _locate(x, z, y) {
    if (this.track.spatial) return this.track.locate(x, y, z, loc);
    const g = this._grid, t = this.track, cx = Math.floor((x - g.x0) / CELL), cz = Math.floor((z - g.z0) / CELL);
    if (cx < 0 || cz < 0 || cx >= g.nx || cz >= g.nz) return false;
    const c = cz * g.nx + cx;
    let bi = -1, bd = Infinity;
    for (let k = g.start[c]; k < g.start[c + 1]; k++) {
      const i = g.items[k], dx = x - t.px[i], dz = z - t.pz[i], d = dx * dx + dz * dz;
      if (d < bd) { bd = d; bi = i; }
    }
    if (bi < 0) return false;
    // la grille ne contient qu'un échantillon sur deux : la projection sur la tangente donne l'indice fractionnaire
    const along = ((x - t.px[bi]) * t.tx[bi] + (z - t.pz[bi]) * t.tz[bi]) / t.step, N = t.N;
    let q = bi + Math.max(-1.5, Math.min(1.5, along));
    if (q < 0) q += N; else if (q >= N) q -= N;
    const i = Math.floor(q) % N, j = (i + 1) % N, f = q - Math.floor(q);
    loc.q = q;
    loc.lat = (x - t.px[bi]) * t.rx[bi] + (z - t.pz[bi]) * t.rz[bi];
    loc.e = (t.width[i] * (1 - f) + t.width[j] * f) / 2;
    loc.y = t.py[i] * (1 - f) + t.py[j] * f;
    loc.d = Math.sqrt(bd);
    return true;
  },

  // Interpole les 8 sondes voisines dans acc (position : loc, hauteur h au-dessus de la piste).
  _interp(h) {
    const P = this.head.probe, L = P.lat, H = P.h, D = this._probes, nl = L.length, nh = H.length;
    const s = (loc.q / this.track.N) * P.n, s0 = Math.floor(s) % P.n, s1 = (s0 + 1) % P.n, fs = s - Math.floor(s);
    const u = loc.lat / loc.e;
    let l = 0, k = 0;
    while (l < nl - 2 && u > L[l + 1]) l++;
    while (k < nh - 2 && h > H[k + 1]) k++;
    const fl = Math.max(0, Math.min(1, (u - L[l]) / (L[l + 1] - L[l]))), fh = Math.max(0, Math.min(1, (h - H[k]) / (H[k + 1] - H[k])));
    for (let q = 0; q < 13; q++) acc[q] = 0;
    for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) for (let c = 0; c < 2; c++) {
      const w = (a ? fs : 1 - fs) * (b ? fl : 1 - fl) * (c ? fh : 1 - fh);
      if (w === 0) continue;
      const o = (((a ? s1 : s0) * nl + l + b) * nh + k + c) * 13;
      for (let q = 0; q < 13; q++) acc[q] += D[o + q] * w;
    }
  },

  // Soleil pour un point proche du sol : on suit la direction du soleil jusqu'à la chaussée et on lit l'ombre qui s'y
  // trouve (0,6 m par texel) ; en hauteur ou hors de la bande, la valeur des sondes suffit.
  _sun(x, y, z, fallback) {
    if (this.track.spatial) return fallback; // surface courbe : les sondes suffisent
    const h = y - loc.y, d = this.head.sunDir;
    if (h > 9 || d[1] < 0.05) return fallback;
    const k = Math.max(0, h) / d[1];
    if (!this._locate(x - d[0] * k, z - d[2] * k) || Math.abs(loc.lat) > loc.e + 7) return fallback;
    this.track.roadUV(loc.q, loc.lat, uv);
    const g = this._alpha(uv.x, uv.y), f = Math.max(0, (h - 5) / 4);
    return g * (1 - f) + fallback * f;
  },

  _alpha(x, y) {
    const w = this.head.w, X = x - 0.5, Y = y - 0.5, i = Math.floor(X), j = Math.floor(Y), fx = X - i, fy = Y - j, D = this._data, o = (j * w + i) * 4 + 3;
    return ((D[o] * (1 - fx) + D[o + 4] * fx) * (1 - fy) + (D[o + w * 4] * (1 - fx) + D[o + w * 4 + 4] * fx) * fy) / 255;
  },

  // Éclairement moyen d'un objet posé sur le terrain : moitié ciel occulté (carte), moitié lumière renvoyée par le sol.
  _terrain(x, z, out) {
    const h = this.head, D = this._data;
    this.track.atlas.terrainUV(x, z, uv);
    const o = (Math.floor(uv.y * h.h) * h.w + Math.floor(uv.x * h.w)) * 4, k = h.scale / 65025, sun = D[o + 3] / 255, b = 0.3 * sun * Math.max(0, h.sunDir[1]);
    const r = D[o] * D[o] * k, g = D[o + 1] * D[o + 1] * k, bl = D[o + 2] * D[o + 2] * k;
    out.r = r * 0.65 + h.sun[0] * b * 0.5; out.g = g * 0.65 + h.sun[1] * b * 0.5; out.b = bl * 0.65 + h.sun[2] * b * 0.5;
    out.sun = sun;
    return out;
  },

  // Premier rebond des lumières dynamiques sur la chaussée : chacune crée une source lambertienne virtuelle au sol, sous elle.
  _bounce(x, y, z, sh) {
    const list = dynLights.list;
    for (let i = 0; i < list.length; i++) {
      const l = list[i], dx = l.pos.x - x, dz = l.pos.z - z, d2 = dx * dx + dz * dz, R = l.range * 1.3;
      if (!l.k || d2 > R * R) continue;
      const hy = 2.2, r2 = d2 + hy * hy, r = Math.sqrt(r2), ny = -hy / r, w = 1 - d2 / (R * R);
      const e = ((0.5 * l.k * hy) / r / (r2 + 4)) * w * w; // 2 x albédo 0,25 x intensité x cosinus / distance²
      const a = e * 0.282095, b = e * 0.488603;
      sh[0].x += l.color.r * a; sh[0].y += l.color.g * a; sh[0].z += l.color.b * a;
      sh[1].x += l.color.r * b * ny; sh[1].y += l.color.g * b * ny; sh[1].z += l.color.b * b * ny;
      sh[2].x += (l.color.r * b * dz) / r; sh[2].y += (l.color.g * b * dz) / r; sh[2].z += (l.color.b * b * dz) / r;
      sh[3].x += (l.color.r * b * dx) / r; sh[3].y += (l.color.g * b * dx) / r; sh[3].z += (l.color.b * b * dx) / r;
    }
  },
};

export const makeSH4 = () => [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

function decodeProbes(p, scale) {
  const n = p.length / 13, o = new Float32Array(p.length);
  for (let i = 0; i < n; i++) {
    const b = i * 13;
    for (let q = 0; q < 3; q++) {
      const v = (p[b + q] / 255) ** 2 * scale;
      o[b + q] = v;
      for (let j = 0; j < 3; j++) o[b + 3 + j * 3 + q] = ((p[b + 3 + j * 3 + q] - 127) / 127) * 1.7320508 * v;
    }
    o[b + 12] = p[b + 12] / 255;
  }
  return o;
}

// Pour chaque case, les échantillons de piste (un sur deux) à moins d'une case : liste compacte, requête sans allocation.
function buildGrid(t) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < t.N; i++) { x0 = Math.min(x0, t.px[i]); x1 = Math.max(x1, t.px[i]); z0 = Math.min(z0, t.pz[i]); z1 = Math.max(z1, t.pz[i]); }
  x0 -= CELL * 2; z0 -= CELL * 2;
  const nx = Math.ceil((x1 - x0) / CELL) + 2, nz = Math.ceil((z1 - z0) / CELL) + 2, start = new Uint32Array(nx * nz + 1);
  const each = (fn) => {
    for (let i = 0; i < t.N; i += 2) {
      const cx = Math.floor((t.px[i] - x0) / CELL), cz = Math.floor((t.pz[i] - z0) / CELL);
      for (let b = Math.max(0, cz - 1); b <= Math.min(nz - 1, cz + 1); b++) for (let a = Math.max(0, cx - 1); a <= Math.min(nx - 1, cx + 1); a++) fn(b * nx + a, i);
    }
  };
  each((c) => { start[c + 1]++; });
  for (let c = 0; c < nx * nz; c++) start[c + 1] += start[c];
  const items = new Uint16Array(start[nx * nz]), at = start.slice();
  each((c, i) => { items[at[c]++] = i; });
  return { x0, z0, nx, nz, start, items };
}

// ?bakeview : affiche la lumière précalculée sur la couleur des matériaux, sans rien d'autre (?bakeview=blanc : sur du gris).
// Sert à contrôler un précalcul indépendamment du moteur de matériaux.
function showBake(track, mode) {
  let root = track.group;
  while (root.parent) root = root.parent;
  const H = bake.head, U = {
    uLightMap: G.uLightMap, uLightMapScale: G.uLightMapScale,
    bvSun: { value: H ? new THREE.Vector3(...H.sun) : new THREE.Vector3(3, 3, 3) }, bvDir: { value: H ? new THREE.Vector3(...H.sunDir) : G.uSunDir.value },
  };
  root.traverse((o) => {
    if (o.name === 'terrain' && !o.geometry.attributes.lmuv) {
      const p = o.geometry.attributes.position, a = new Float32Array(p.count * 2);
      for (let i = 0; i < p.count; i++) { bake.terrainUV(p.getX(i), p.getZ(i), uv); a[i * 2] = uv.x; a[i * 2 + 1] = uv.y; }
      o.geometry.setAttribute('lmuv', new THREE.BufferAttribute(a, 2));
    }
    if (!o.isMesh || !o.geometry.attributes.lmuv) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (m.isMeshBasicMaterial || m.userData.bakeview) continue;
      const old = m.onBeforeCompile, key = m.customProgramCacheKey();
      m.userData.bakeview = true;
      m.onBeforeCompile = (s, r) => {
        old.call(m, s, r);
        Object.assign(s.uniforms, U);
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 lmuv; varying vec2 bvUv;').replace('#include <begin_vertex>', '#include <begin_vertex>\n bvUv = lmuv;');
        s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uLightMap; uniform float uLightMapScale; uniform vec3 bvSun, bvDir; varying vec2 bvUv;')
          .replace('#include <opaque_fragment>', `vec4 bvT = texture2D(uLightMap, bvUv);
            vec3 bvE = bvT.rgb * bvT.rgb * uLightMapScale + bvSun * bvT.a * max(dot(inverseTransformDirection(normal, viewMatrix), bvDir), 0.0);
            outgoingLight = ${mode === 'blanc' ? 'vec3(0.5)' : 'diffuseColor.rgb'} * bvE * RECIPROCAL_PI + totalEmissiveRadiance;
            outgoingLight = (outgoingLight * (2.51 * outgoingLight + 0.03)) / (outgoingLight * (2.43 * outgoingLight + 0.59) + 0.14);
            #include <opaque_fragment>`);
      };
      m.customProgramCacheKey = () => key + ':bakeview';
      m.needsUpdate = true;
    }
  });
}
