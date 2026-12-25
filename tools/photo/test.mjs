// Essais du mode photoréaliste. Usage : node tools/photo/test.mjs [assets] [place] [page]
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const ROOT = path.resolve(import.meta.dirname, '../..'), DIR = path.join(ROOT, 'assets/photo');
const want = process.argv.slice(2), tests = {};

tests.assets = async () => {
  const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/photo/manifest.json'))), src = fs.readFileSync(path.join(DIR, 'SOURCES.md'), 'utf8');
  for (const n of [...Object.keys(man.surfaces), ...Object.keys(man.models)]) assert.match(src, new RegExp(`^\\| ${n} \\| \\[.*polyhaven\\.com/a/.*\\| CC0 \\|$`, 'm'), `${n} : source CC0 absente`);
  for (const n of Object.keys(man.surfaces)) for (const k of ['c', 'n', 's']) assert.ok(fs.statSync(path.join(DIR, `surfaces/${n}-${k}.webp`)).size > 1000, `${n}-${k}`);
  for (const [n, m] of Object.entries(man.models)) {
    const b = fs.readFileSync(path.join(DIR, `models/${n}.bin`)), head = JSON.parse(b.subarray(4, 4 + b.readUInt32LE(0)));
    for (const t of head.materials) for (const k of ['c', 'n', 's']) if (k === 'c' || t[k]) assert.ok(fs.existsSync(path.join(DIR, `models/${t.base}-${k}.webp`)), `${t.base}-${k}`);
    m.tris.forEach((max, l) => { const tri = head.groups.reduce((s, g) => s + g.lods[l].n / 3, 0); assert.ok(tri > 0 && tri <= max * 1.6, `${n} niveau ${l} : ${tri} triangles pour ${max}`); });
  }
  let total = 0; for (const f of fs.readdirSync(DIR, { recursive: true, withFileTypes: true })) if (f.isFile()) total += fs.statSync(path.join(f.parentPath, f.name)).size;
  assert.ok(total < 150e6, `${(total / 1e6).toFixed(0)} Mo`);
  return `${(total / 1e6).toFixed(0)} Mo`;
};

let failed = 0;
for (const [n, f] of Object.entries(tests)) {
  if (want.length && !want.includes(n)) continue;
  try { console.log(`ok    ${n}${' : ' + ((await f()) || '')}`); } catch (e) { failed++; console.log(`ÉCHEC ${n} : ${e.message}`); }
}
process.exit(failed ? 1 : 0);
