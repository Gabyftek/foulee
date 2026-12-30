// Autres sports relevés par la montre : vélo, natation, triathlon, renforcement… Gardés à côté des courses, sans entrer dans leurs kilomètres.
import { all } from './util.js';
import { refs } from '../public/lib/cross.js';
import { addDays } from '../public/lib/plan.js';
import { fitOf } from '../public/lib/context.js';
/* FTP et seuils d'une personne, comme l'appli les calcule. */
export async function levels(env, u, today) {
  const pf = JSON.parse(u.profile),
    L = await all(
      env,
      `SELECT o.date, o.kind, o.km, o.sec, o.hr, json_remove(m.data,'$.laps','$.segs') meta FROM others o LEFT JOIN othermeta m ON m.user_id=o.user_id AND m.id=o.id WHERE o.user_id=? AND o.kind='velo' AND o.date>=? ORDER BY o.date, o.start`,
      u.id,
      addDays(today, -400),
    );
  return refs(
    pf,
    L.map(o => ({ ...o, meta: o.meta ? JSON.parse(o.meta) : null })),
    pf.lthr || fitOf(pf).lthr || null,
  );
}
export async function keepOthers(env, uid, source, a, b, list, complete) {
  const L = list.filter(x => x.id && x.start > 0 && x.sec > 60 && x.sec < 4e5 && /^\d{4}-\d\d-\d\d$/.test(x.date)).slice(0, 400),
    J = JSON.stringify(
      L.map(x => ({
        id: String(x.id),
        date: x.date,
        start: x.start,
        kind: x.kind,
        name: String(x.name || '').slice(0, 120),
        km: x.km > 0 && x.km < 2000 ? x.km : 0,
        sec: x.sec,
        hr: x.hr || 0,
        meta: x.meta || {},
      })),
    ),
    v = k => `json_extract(value,'$.${k}')`,
    db = [];
  if (complete)
    db.push(
      env.DB.prepare(
        'DELETE FROM others WHERE user_id=? AND source=? AND date BETWEEN ? AND ? AND id NOT IN (SELECT value FROM json_each(?))',
      ).bind(uid, source, a, b, JSON.stringify(L.map(x => String(x.id)))),
      env.DB.prepare('DELETE FROM othermeta WHERE user_id=?1 AND id NOT IN (SELECT id FROM others WHERE user_id=?1)').bind(uid),
    );
  if (L.length)
    db.push(
      env.DB.prepare(
        `INSERT INTO others SELECT ?1,${v('id')},?2,${['date', 'start', 'kind', 'name', 'km', 'sec', 'hr'].map(v)} FROM json_each(?3) WHERE true ON CONFLICT DO UPDATE SET date=excluded.date, kind=excluded.kind, name=excluded.name, km=excluded.km, sec=excluded.sec, hr=excluded.hr`,
      ).bind(uid, source, J),
      env.DB.prepare(
        `INSERT INTO othermeta SELECT ?1,${v('id')},${v('meta')} FROM json_each(?2) WHERE ${v('meta')}<>'{}' ON CONFLICT DO UPDATE SET data=json_patch(data,excluded.data)`,
      ).bind(uid, J),
    );
  if (db.length) await env.DB.batch(db);
}
