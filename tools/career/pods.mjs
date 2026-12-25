// Géométrie des glisseurs : empreinte des huit modèles d'origine, toutes les combinaisons de pièces, taille du cache.
// Usage : node tools/career/pods.mjs [--root DIR] [--print]   (--print : empreintes seules, pour comparer deux versions)
import '../bake/hooks.mjs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const i = process.argv.indexOf('--root'), root = pathToFileURL(path.resolve(i < 0 ? '.' : process.argv[i + 1]) + '/').href;
const { PODS } = await import(root + 'js/config.js');
const G = await import(root + 'js/gfx/fx/podGeometry.js');
const hash = (g) => { const h = createHash('sha1'); for (const k of Object.keys(g.attributes).sort()) h.update(Buffer.from(g.attributes[k].array.buffer)); h.update(Buffer.from(g.index.array.buffer)); return h.digest('hex').slice(0, 12); };
const prints = PODS.map((p) => [p.id, ...[0, 1, 2, 3].map((d) => hash(G.podGeometry(p.look, d, d > 1))), hash(G.pilotGeometry(p.look, 2, 'body')), hash(G.wreckGeometry(p.look).geo)].join(' '));
console.log(prints.join('\n'));
if (process.argv.includes('--print')) process.exit(0);

const { newCar, computeBuild } = await import(root + 'js/career/garage.js');
const { SHAPES } = await import(root + 'js/career/data.js');
let bad = 0, n = 0, tris = 0, slow = 0;
const ok = (name, c, info = '') => { if (!c) bad++; console.log(`${c ? 'ok  ' : 'RATÉ'} ${name} ${info}`); };
const check = (car, d, player) => {
  const { look } = computeBuild(car), t = performance.now(), g = G.podGeometry(look, d, player); slow = Math.max(slow, performance.now() - t);
  if (!g.attributes.position.array.every(Number.isFinite) || !g.attributes.normal.array.every(Number.isFinite)) ok('sommets finis', false, JSON.stringify(car.shape) + JSON.stringify(car.kits));
  G.restPose(look); n++; tris = Math.max(tris, g.index.count / 3); return g;
};
for (const e of SHAPES.engine) for (const f of SHAPES.fin) for (const c of SHAPES.cockpit) for (const k of [-1, 1]) {
  const car = newCar(); car.shape = { engine: e.id, fin: f.id, cockpit: c.id }; car.kits = { engine: k, cockpit: k, hull: k };
  check(car, 1, false);
}
for (const e of SHAPES.engine) for (const k of [-1, 0, 1]) { const car = newCar(); car.shape.engine = e.id; car.kits = { engine: k, cockpit: k, hull: k }; check(car, 3, true); check(car, 0, false); }
ok(n + ' combinaisons construites', true, `au plus ${tris} triangles, ${slow.toFixed(0)} ms`);
const base = newCar(), h0 = hash(check(base, 1, false));
for (const z of ['engine', 'cockpit', 'hull']) for (const k of [-1, 1]) { const car = newCar(); car.kits[z] = k; ok(`${z} ${k} : se voit`, hash(check(car, 1, false)) !== h0); }
for (let k = 0; k < 100; k++) { const car = newCar(); car.paint.c1 = k * 1234; check(car, 1, false); }
ok('cache borné après 100 couleurs', G.cacheSize() < 160, G.cacheSize());
ok('mêmes pièces, même géométrie', check(newCar(), 1, false) === check(newCar(), 1, false));
process.exit(bad ? 1 : 0);
