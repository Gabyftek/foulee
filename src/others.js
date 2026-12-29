// Autres sports relevés par la montre : vélo, natation, renforcement… Affichés à côté des courses, sans entrer dans leur volume.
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
      })),
    ),
    v = k => `json_extract(value,'$.${k}')`,
    db = [];
  if (complete)
    db.push(
      env.DB.prepare(
        'DELETE FROM others WHERE user_id=? AND source=? AND date BETWEEN ? AND ? AND id NOT IN (SELECT value FROM json_each(?))',
      ).bind(uid, source, a, b, JSON.stringify(L.map(x => String(x.id)))),
    );
  if (L.length)
    db.push(
      env.DB.prepare(
        `INSERT INTO others SELECT ?1,${v('id')},?2,${['date', 'start', 'kind', 'name', 'km', 'sec', 'hr'].map(v)} FROM json_each(?3) WHERE true ON CONFLICT DO UPDATE SET date=excluded.date, kind=excluded.kind, name=excluded.name, km=excluded.km, sec=excluded.sec, hr=excluded.hr`,
      ).bind(uid, source, J),
    );
  if (db.length) await env.DB.batch(db);
}
