// Tone mapping, exposition et étalonnage : une seule équation, utilisée telle quelle dans les matériaux (VR et basse,
// sans passe plein écran) et dans la passe finale (rendu HDR). Remplace le chunk `tonemapping_pars_fragment` de three.
//
// Partage des réglages : three n'offre à tous les programmes qu'un seul uniform de tone mapping (toneMappingExposure).
// Les autres réglages vivent dans un bloc d'uniforms (UBO) `HrGrade`. Un bloc non lié explicitement lit le point de
// liaison 0 : il suffit d'y attacher un tampon pour que TOUS les programmes du jeu le voient. Changer d'étalonnage est
// un seul bufferSubData, sans recompilation ni parcours des matériaux.
//
// Coût : balance des blancs, exposition et matrice d'entrée de l'opérateur sont multipliées sur le processeur (une
// mat3), la saturation est fondue dans la matrice de sortie, le contraste dans la normalisation logarithmique :
// l'étalonnage complet coûte une addition-multiplication de plus que l'AgX nu. Une LUT 3D coûterait une unité de
// texture par matériau et un accès dépendant par pixel : elle n'apporterait rien ici.
import * as THREE from 'three';

export const DEFAULT_GRADE = {
  exposure: 1,        // multiplicateur linéaire (1 = neutre)
  ev: 0,              // correction en diaphragmes, cumulée avec exposure (+1 = deux fois plus clair)
  temp: 0,            // -1 (froid) .. 1 (chaud), ou température apparente de l'image en kelvins si > 100 (6500 = neutre)
  tint: 0,            // -1 (vert) .. 1 (magenta)
  contrast: 1,        // autour du gris moyen
  saturation: 1,
  lift: [0, 0, 0],    // teinte ajoutée aux ombres
  gain: [1, 1, 1],    // teinte multipliée sur les hautes lumières
  shadows: null,      // autre écriture du lift : couleur sRVB (0xrrggbb) vers laquelle virent les ombres, gris = neutre
  highlights: null,   // autre écriture du gain : couleur sRVB vers laquelle virent les hautes lumières
};

// ------------------------------------------------------------------ matrices 3x3 (tableaux par lignes)
const mul = (a, b) => {
  const o = new Array(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[c + 3] + a[r * 3 + 2] * b[c + 6];
  return o;
};
const scale = (m, k) => m.map((v) => v * k);
const LUMA = [0.2126, 0.7152, 0.0722];
const satMatrix = (s) => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => LUMA[c] * (1 - s) + (r === c ? s : 0)));

// AgX (Troy Sobotka, approximation polynomiale de Benjamin Wrensch), primaires sRGB
const AGX_IN = [0.842479062253094, 0.0784335999999992, 0.0792237451477643, 0.0423282422610123, 0.878468636469772, 0.0791661274605434, 0.0423756549057051, 0.0784336, 0.879142973793104];
const AGX_OUT = [1.19687900512017, -0.0980208811401368, -0.0990297440797205, -0.0528968517574562, 1.15190312990417, -0.0989611768448433, -0.0529716355144438, -0.0980434501171241, 1.15107367264116];
const AGX_MIN = -12.47393, AGX_MAX = 4.026069;
// ACES (ajustement RRT+ODT de Stephen Hill)
const ACES_IN = [0.59719, 0.35458, 0.04823, 0.076, 0.90834, 0.01566, 0.0284, 0.13383, 0.83777];
const ACES_OUT = [1.60475, -0.53108, -0.07367, -0.10208, 1.10813, -0.00605, -0.00327, -0.07276, 1.07602];

const RGB2XYZ = [0.4124564, 0.3575761, 0.1804375, 0.2126729, 0.7151522, 0.072175, 0.0193339, 0.119192, 0.9503041];
const XYZ2RGB = [3.2404542, -1.5371385, -0.4985314, -0.969266, 1.8760108, 0.041556, 0.0556434, -0.2040259, 1.0572252];
const BRAD = [0.8951, 0.2664, -0.1614, -0.7502, 1.7135, 0.0367, 0.0389, -0.0685, 1.0296];
const BRAD_INV = [0.9869929, -0.1470543, 0.1599627, 0.4323053, 0.5183603, 0.0492912, -0.0085287, 0.0400428, 0.9684867];
const lms = (x, y) => {
  const X = x / y, Z = (1 - x - y) / y;
  return [0, 3, 6].map((i) => BRAD[i] * X + BRAD[i + 1] + BRAD[i + 2] * Z);
};
// Chromaticité de la lumière du jour (illuminants D) pour une température en kelvins
function daylightXY(K) {
  const t = Math.min(25000, Math.max(2000, K));
  // sous 4000 K la formule des illuminants D n'est plus définie : lieu des corps noirs (Kim et al.)
  const x = t >= 4000
    ? (t <= 7000 ? -4.607e9 / t ** 3 + 2.9678e6 / t ** 2 + 0.09911e3 / t + 0.244063 : -2.0064e9 / t ** 3 + 1.9018e6 / t ** 2 + 0.24748e3 / t + 0.23704)
    : -0.2661239e9 / t ** 3 - 0.2343589e6 / t ** 2 + 0.8776956e3 / t + 0.17991;
  const y = t >= 4000 ? -3 * x * x + 2.87 * x - 0.275 : -0.9549476 * x ** 3 - 1.37418593 * x * x + 2.09137015 * x - 0.16748867;
  return [x, y];
}
// Balance des blancs : adaptation chromatique de Bradford du blanc D65 vers le blanc demandé, à luminance constante.
function whiteBalance(temp, tint) {
  const K = temp > 100 ? temp : 1e6 / (1e6 / 6504 + temp * 60);
  const [x, y] = daylightXY(K);
  const src = lms(0.31271, 0.32902), dst = lms(x, y - tint * 0.02);
  const cat = mul(BRAD_INV, mul([dst[0] / src[0], 0, 0, 0, dst[1] / src[1], 0, 0, 0, dst[2] / src[2]], BRAD));
  const m = mul(XYZ2RGB, mul(cat, RGB2XYZ));
  const y1 = [0, 1, 2].reduce((s, r) => s + LUMA[r] * (m[r * 3] + m[r * 3 + 1] + m[r * 3 + 2]), 0);
  return scale(m, 1 / y1);
}

// ------------------------------------------------------------------ caméra physique
// Référence du jeu : EV100 = 15 (règle du « f/16 au soleil ») correspond à une exposition de 1.
export const exposureToEV = (e) => 15 - Math.log2(Math.max(1e-6, e));

// Teinte d'une couleur sRVB à luminance constante : 1 partout pour un gris
const hueOf = (hex) => {
  const c = [hex >> 16 & 255, hex >> 8 & 255, hex & 255], y = c[0] * LUMA[0] + c[1] * LUMA[1] + c[2] * LUMA[2];
  return c.map((v) => v / Math.max(1, y));
};
const SPLIT_LIFT = 0.03, SPLIT_GAIN = 0.2; // force du virage des ombres et des hautes lumières

// ------------------------------------------------------------------ GLSL
export const toneChunk = /* glsl */`
#ifndef saturate
#define saturate( a ) clamp( a, 0.0, 1.0 )
#endif
uniform float toneMappingExposure;
layout( std140 ) uniform HrGrade {
  highp vec4 hrIn[ 3 ];   // colonnes de la matrice d'entrée ; w : pente log, décalage log, exposant de contraste
  highp vec4 hrOut[ 3 ];  // colonnes de la matrice de sortie
  highp vec4 hrGain;
  highp vec4 hrLift;
};
vec3 AgXToneMapping( vec3 color ) {
  color *= toneMappingExposure;
  color = hrIn[ 0 ].xyz * color.r + hrIn[ 1 ].xyz * color.g + hrIn[ 2 ].xyz * color.b;
  color = saturate( log2( max( color, 1e-10 ) ) * hrIn[ 0 ].w + hrIn[ 1 ].w );
  vec3 x2 = color * color, x4 = x2 * x2;
  color = 15.5 * x4 * x2 - 40.14 * x4 * color + 31.96 * x4 - 6.868 * x2 * color + 0.4298 * x2 + 0.1191 * color - 0.00232;
  color = color * hrGain.rgb + hrLift.rgb;
  color = hrOut[ 0 ].xyz * color.r + hrOut[ 1 ].xyz * color.g + hrOut[ 2 ].xyz * color.b;
  return saturate( pow( max( color, 0.0 ), vec3( 2.2 ) ) );
}
vec3 ACESFilmicToneMapping( vec3 color ) {
  color *= toneMappingExposure;
  color = hrIn[ 0 ].xyz * color.r + hrIn[ 1 ].xyz * color.g + hrIn[ 2 ].xyz * color.b;
  color = 0.18 * pow( max( color, 0.0 ) * 5.5555556, vec3( hrIn[ 2 ].w ) );
  color = ( color * ( color + 0.0245786 ) - 0.000090537 ) / ( color * ( 0.983729 * color + 0.4329510 ) + 0.238081 );
  color = color * hrGain.rgb + hrLift.rgb;
  color = hrOut[ 0 ].xyz * color.r + hrOut[ 1 ].xyz * color.g + hrOut[ 2 ].xyz * color.b;
  return saturate( color );
}
`;

const OPERATORS = { agx: THREE.AgXToneMapping, aces: THREE.ACESFilmicToneMapping };

class ToneMap {
  constructor() { this.data = new Float32Array(32); this.grade = DEFAULT_GRADE; this.op = 'agx'; }

  // À appeler avant toute compilation. op : 'agx' (défaut : hautes lumières qui se désaturent sans virer) ou 'aces'.
  install(renderer, op = 'agx') {
    this.op = OPERATORS[op] ? op : 'agx';
    this.renderer = renderer;
    THREE.ShaderChunk.tonemapping_pars_fragment = toneChunk;
    renderer.toneMapping = OPERATORS[this.op];
    this.createBuffer();
    // three recrée ses propres ressources après une perte de contexte, pas ce tampon
    renderer.domElement.addEventListener('webglcontextrestored', () => this.createBuffer());
    this.setGrade(DEFAULT_GRADE);
  }

  createBuffer() {
    const gl = this.renderer.getContext();
    this.buffer = gl.createBuffer();
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.buffer);
    gl.bufferData(gl.UNIFORM_BUFFER, this.data, gl.DYNAMIC_DRAW);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.buffer);
  }

  // Écrit l'étalonnage d'un circuit (theme.grade, champs tous facultatifs).
  setGrade(grade) {
    const g = { ...DEFAULT_GRADE, ...(grade || {}) };
    this.grade = g;
    const wb = scale(whiteBalance(g.temp, g.tint), g.exposure * 2 ** g.ev);
    const lift = g.shadows === null ? g.lift : hueOf(g.shadows).map((v, k) => g.lift[k] + (v - 1) * SPLIT_LIFT);
    const gain = g.highlights === null ? g.gain : hueOf(g.highlights).map((v, k) => g.gain[k] * (1 + (v - 1) * SPLIT_GAIN));
    const d = this.data;
    const put = (at, m) => { for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) d[at + c * 4 + r] = m[r * 3 + c]; };
    if (this.op === 'agx') {
      // l'AgX nu est volontairement doux : rendu de base légèrement plus contrasté et saturé
      const contrast = 1.12 * g.contrast, range = 1 / (AGX_MAX - AGX_MIN);
      const pivot = (Math.log2(0.18) - AGX_MIN) * range;
      put(0, mul(AGX_IN, wb));
      d[3] = range * contrast;
      d[7] = -AGX_MIN * range * contrast + pivot * (1 - contrast);
      put(12, mul(AGX_OUT, satMatrix(1.18 * g.saturation)));
      for (let k = 0; k < 3; k++) { d[24 + k] = gain[k] - lift[k]; d[28 + k] = lift[k]; }
    } else {
      put(0, mul(ACES_IN, scale(wb, 1 / 0.6)));
      d[11] = g.contrast;
      put(12, mul(satMatrix(g.saturation), ACES_OUT));
      // ici la teinte s'applique en linéaire : les ombres demandées en valeur perçue sont linéarisées
      for (let k = 0; k < 3; k++) { const l = Math.sign(lift[k]) * Math.abs(lift[k]) ** 2.2; d[24 + k] = gain[k] ** 2.2 - l; d[28 + k] = l; }
    }
    const gl = this.renderer.getContext();
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.buffer);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, d);
  }
}
export const toneMap = new ToneMap();
