// Fichier d'origine d'une sortie, pris chez COROS, Garmin ou Intervals.icu et transmis tel quel au navigateur.
// Il contient les positions GPS : Foulée ne les enregistre pas, et ne les écrit dans aucun journal.
import { Fail, limit } from './util.js';
import * as coros from './coros.js';
import * as garmin from './garmin.js';
import * as icu from './icu.js';
const HEAD = { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
export async function trace(env, u, id) {
  let a = await env.DB.prepare('SELECT id, sport, source FROM activities WHERE user_id=? AND id=?')
    .bind(u.id, String(id || ''))
    .first();
  a ||= await env.DB.prepare(
    `SELECT o.id, json_extract(m.data,'$.sport') sport, o.source FROM others o LEFT JOIN othermeta m ON m.user_id=o.user_id AND m.id=o.id WHERE o.user_id=? AND o.id=? AND o.kind IN ('velo','natation')`,
  )
    .bind(u.id, String(id || ''))
    .first();
  if (!a) throw new Fail(404, 'Sortie introuvable.');
  if (a.source === 'fit')
    throw new Fail(410, 'Cette sortie vient d’un fichier importé. Importe-le de nouveau sur cet appareil pour voir son tracé.');
  await limit(env, 'trace:' + u.id, 40, 3600);
  const body =
    a.source === 'garmin'
      ? await garmin.original(env, u, a.id)
      : a.source === 'icu'
        ? await icu.original(env, u, a.id)
        : await coros.original(env, u, a);
  if (!body) throw new Fail(404, 'Le fichier d’origine de cette sortie n’existe plus chez ta montre.');
  return new Response(body, { headers: HEAD });
}
