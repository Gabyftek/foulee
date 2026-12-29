// Empreinte de l'appli, écrite dans sw.js : à lancer après toute modification de public/ (les tests le vérifient).
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const at = f => new URL('../public' + f, import.meta.url);
export const list = src =>
  new Function(src.slice(src.indexOf('const FILES ='), src.indexOf('];', src.indexOf('const FILES =')) + 2) + 'return FILES')();
export function stamp(src = readFileSync(at('/sw.js'), 'utf8')) {
  const x = createHash('sha256');
  for (const f of list(src)) x.update(readFileSync(at(f === '/' ? '/index.html' : f)));
  return x.digest('hex').slice(0, 16);
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const src = readFileSync(at('/sw.js'), 'utf8');
  writeFileSync(at('/sw.js'), src.replace(/const V = '[^']*'/, `const V = '${stamp(src)}'`));
}
