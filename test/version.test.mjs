import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { stamp, list } from '../tools/version.mjs';
const src = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
test("l'empreinte de sw.js suit les fichiers (sinon : npm run version:stamp)", () => {
  assert.equal(src.match(/const V = '([^']*)'/)[1], stamp(src));
});
test('tous les modules sont dans la version installée', () => {
  const L = list(src);
  for (const d of ['lib', 'views'])
    for (const f of readdirSync(new URL(`../public/${d}`, import.meta.url))) assert.ok(L.includes(`/${d}/${f}`), f);
});
