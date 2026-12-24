// Choix d'une couche plausible quand l'appelant n'en donne pas : d'après la couleur (thème, sommets, instances) et la nature de l'objet.
import * as THREE from 'three';

const _c = new THREE.Color(), _h = { h: 0, s: 0, l: 0 };
const hsl = (c) => { c.getHSL(_h, THREE.SRGBColorSpace); return _h; };

// Sol, piste, dessus de falaise.
export function groundLayer(color) {
  const { h, s, l } = hsl(_c.set(color));
  if (l > 0.80 && (s < 0.25 || (h > 0.48 && h < 0.72))) return 'snow';
  if (l > 0.70 && s < 0.3) return 'salt';
  if (h > 0.17 && h < 0.45 && s > 0.14) return l < 0.3 ? 'moss' : 'grass';
  if (h > 0.48 && h < 0.75 && s > 0.2 && l > 0.5) return 'ice';
  if (s < 0.14) return l < 0.3 ? 'gravel' : 'concrete';
  if (l < 0.22) return h > 0.5 && h < 0.8 ? 'asphalt' : 'lava';
  if (h < 0.17 && l > 0.5) return 'sand';
  return l < 0.4 ? 'mud' : 'gravel';
}

// Paroi rocheuse, d'après la teinte moyenne de ses strates.
export function wallLayer(color, glow) {
  const { h, s, l } = hsl(_c.set(color));
  if (glow) return 'cliff';
  if (h > 0.48 && h < 0.75 && s > 0.2 && l > 0.6) return 'ice';
  if ((h < 0.14 || h > 0.94) && s > 0.2 && l > 0.32) return 'rockStrata';
  return 'cliff';
}

function mean(attr, out) {
  const n = attr.count, step = Math.max(1, Math.floor(n / 200));
  let r = 0, g = 0, b = 0, k = 0;
  for (let i = 0; i < n; i += step, k++) { r += attr.getX(i); g += attr.getY(i); b += attr.getZ(i); }
  return out.setRGB(r / k, g / k, b / k, THREE.LinearSRGBColorSpace);
}
function mapMean(map, out) {
  const im = map.image;
  if (!im || !im.getContext) return out;
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(im, 0, 0, im.width, im.height, 0, 0, 1, 1);
  const p = g.getImageData(0, 0, 1, 1).data;
  return out.multiply(new THREE.Color(p[0] / 255, p[1] / 255, p[2] / 255).convertSRGBToLinear());
}

export function classify(mat, geometry, object) {
  const c = mat.color.clone(), t = new THREE.Color();
  if (mat.map) mapMean(mat.map, c);
  if (mat.vertexColors && geometry.attributes.color) c.multiply(mean(geometry.attributes.color, t));
  if (object.instanceColor) c.multiply(mean(object.instanceColor, t));
  const { h, s, l } = hsl(c), hex = c.getHex();
  if (object.name === 'water') return { layer: 'ice', uvScale: 60, normalK: 0.12, roughness: 0.12 };
  for (let p = object; p; p = p.parent) if (p.name === 'pod') return { layer: 'metalPainted', uvScale: 1.6, roughness: 0.38 };
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  const big = geometry.boundingSphere.radius > 300;
  if (object.isInstancedMesh) {
    if (h > 0.17 && h < 0.47 && s > 0.12) return { layer: 'leaf' };
    if (h < 0.13 && s > 0.15 && l < 0.42) return { layer: 'bark' };
    if (h > 0.48 && h < 0.72 && l > 0.6) return { layer: 'ice' };
    if (s < 0.14 && l > 0.45) return { layer: 'concrete' };
    if (s < 0.2) return { layer: 'rock' };
    return { layer: l > 0.45 ? 'rock' : 'clay' };
  }
  if (object.name === 'road') {
    // piste roulée : relief discret, motif large
    if (l < 0.22 || (l < 0.4 && (s < 0.2 || (h > 0.55 && h < 0.95)))) return { layer: 'asphalt', uvScale: 9, normalK: 0.5 };
    const g = groundLayer(hex);
    return g === 'mud' || g === 'gravel' || g === 'grass' || g === 'moss' ? { layer: 'clay', uvScale: 8 } : { layer: g };
  }
  if (big) return { layer: groundLayer(hex) };
  if (s < 0.2) return { layer: 'concrete' };
  return { layer: h < 0.13 && l < 0.45 ? 'wood' : 'clay' };
}
