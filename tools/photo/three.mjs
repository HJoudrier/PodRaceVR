// Recopie dans lib/photo/jsm les modules annexes de three.js utilisés par le mode photoréaliste, avec tout ce qu'ils importent.
//   node tools/photo/three.mjs <dossier du paquet three>
import fs from 'node:fs';
import path from 'node:path';

const SRC = path.join(process.argv[2], 'examples/jsm'), OUT = path.join(import.meta.dirname, '../../lib/photo/jsm');
const WANT = ['utils/BufferGeometryUtils.js', 'csm/CSMShadowNode.js', ...['SSGINode', 'SSRNode', 'TRAANode', 'BloomNode', 'DepthOfFieldNode', 'MotionBlur', 'SharpenNode'].map((n) => `tsl/display/${n}.js`)];
const seen = new Set();
const take = (f) => {
  if (seen.has(f)) return; seen.add(f);
  const src = fs.readFileSync(path.join(SRC, f), 'utf8');
  fs.mkdirSync(path.dirname(path.join(OUT, f)), { recursive: true });
  fs.writeFileSync(path.join(OUT, f), src.replace(/\/\*\*[\s\S]*?\*\//g, (c) => (/__PURE__/.test(c) ? c : '')).replace(/^\s*\n/gm, ''));
  for (const m of src.matchAll(/from\s+'(\.[^']+)'/g)) take(path.join(path.dirname(f), m[1]));
};
for (const f of WANT) if (fs.existsSync(path.join(SRC, f))) take(f); else console.warn('absent : ' + f);
console.log([...seen].sort().join('\n'));
