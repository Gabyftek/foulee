/* Chaque étape s'ajoute aux précédentes, sans jamais les modifier. Elles peuvent être rejouées sans danger. */
const STEPS = [
  [
    `CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, salt TEXT NOT NULL, pw TEXT NOT NULL, admin INTEGER NOT NULL DEFAULT 0, profile TEXT NOT NULL DEFAULT '{}', consent_at INTEGER NOT NULL, created INTEGER NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS logins(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires INTEGER NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS codes(id TEXT PRIMARY KEY, kind TEXT NOT NULL, user_id TEXT, expires INTEGER NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS attempts(k TEXT PRIMARY KEY, n INTEGER NOT NULL, reset INTEGER NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS oauth(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, data TEXT NOT NULL, expires INTEGER NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS coros(user_id TEXT PRIMARY KEY, tokens TEXT NOT NULL, expires INTEGER NOT NULL, client TEXT NOT NULL, endpoint TEXT NOT NULL, synced INTEGER NOT NULL DEFAULT 0, full INTEGER NOT NULL DEFAULT 0, busy INTEGER NOT NULL DEFAULT 0, error TEXT)`,
    `CREATE TABLE IF NOT EXISTS activities(user_id TEXT NOT NULL, id TEXT NOT NULL, source TEXT NOT NULL, date TEXT NOT NULL, start INTEGER NOT NULL, sport INTEGER NOT NULL, name TEXT NOT NULL, km REAL NOT NULL, sec INTEGER NOT NULL, hr INTEGER NOT NULL, hrmax INTEGER NOT NULL, laps TEXT, PRIMARY KEY(user_id, id))`,
    `CREATE INDEX IF NOT EXISTS act_date ON activities(user_id, date)`,
    `CREATE TABLE IF NOT EXISTS daily(user_id TEXT NOT NULL, date TEXT NOT NULL, health TEXT, feel TEXT, PRIMARY KEY(user_id, date))`,
    `CREATE TABLE IF NOT EXISTS plans(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, data TEXT NOT NULL, active INTEGER NOT NULL, created INTEGER NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS workouts(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, plan_id TEXT NOT NULL, date TEXT NOT NULL, data TEXT NOT NULL, watch TEXT)`,
    `CREATE INDEX IF NOT EXISTS wo_plan ON workouts(user_id, plan_id, date)`,
  ],
  // 2 : les tours COROS gardent aussi le dénivelé ; ceux déjà lus sont redemandés une seule fois.
  [`UPDATE activities SET laps=NULL WHERE source='coros' AND laps IS NOT NULL AND json_array_length(laps,'$[0]')<7`],
  // 3 : commentaires et connexion à Claude, notifications, détails des sorties, partage de plans.
  [
    `CREATE TABLE IF NOT EXISTS comments(user_id TEXT NOT NULL, k TEXT NOT NULL, body TEXT NOT NULL, src TEXT NOT NULL, created INTEGER NOT NULL, seen INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(user_id, k))`,
    `CREATE TABLE IF NOT EXISTS proposals(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, date TEXT NOT NULL, data TEXT NOT NULL, status TEXT NOT NULL, created INTEGER NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS oreq(id TEXT PRIMARY KEY, kind TEXT NOT NULL, user_id TEXT, data TEXT NOT NULL, expires INTEGER NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS grants(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, client TEXT NOT NULL, n INTEGER NOT NULL, access TEXT NOT NULL, access_exp INTEGER NOT NULL, refresh TEXT NOT NULL, prev TEXT, prev_exp INTEGER NOT NULL DEFAULT 0, expires INTEGER NOT NULL, created INTEGER NOT NULL, used INTEGER NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS gr_access ON grants(access)`,
    `CREATE INDEX IF NOT EXISTS gr_refresh ON grants(refresh)`,
    `CREATE TABLE IF NOT EXISTS aikey(user_id TEXT PRIMARY KEY, data TEXT NOT NULL, model TEXT NOT NULL, error TEXT, created INTEGER NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS runmeta(user_id TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(user_id, id))`,
    `CREATE TABLE IF NOT EXISTS pushsubs(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, data TEXT NOT NULL, created INTEGER NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS jobs(user_id TEXT PRIMARY KEY, next INTEGER NOT NULL, data TEXT NOT NULL DEFAULT '{}')`,
    `CREATE TABLE IF NOT EXISTS shares(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, data TEXT NOT NULL, expires INTEGER NOT NULL)`,
    // Ce que Foulée a déposé dans le calendrier COROS, jour par jour : COROS sait remplacer une séance, pas la déplacer ni la supprimer.
    `CREATE TABLE IF NOT EXISTS slots(user_id TEXT NOT NULL, date TEXT NOT NULL, id TEXT NOT NULL, wid TEXT NOT NULL, title TEXT NOT NULL, sig TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(user_id, date))`,
    `INSERT OR IGNORE INTO slots SELECT user_id, json_extract(watch,'$.date'), CAST(json_extract(watch,'$.id') AS TEXT), id, COALESCE(json_extract(data,'$.title'),''), CASE WHEN json_extract(watch,'$.stale') THEN 'ancien' ELSE '' END, COALESCE(json_extract(watch,'$.at'),0) FROM workouts WHERE watch IS NOT NULL AND json_extract(watch,'$.id') IS NOT NULL AND json_extract(watch,'$.date') IS NOT NULL`,
    `UPDATE workouts SET watch=NULL WHERE watch IS NOT NULL AND json_extract(watch,'$.unsure') IS NULL`,
  ],
  // 4 : liaison Garmin. La clé personnelle est chiffrée ; « accepted » date l'accord donné sur le risque.
  [
    `CREATE TABLE IF NOT EXISTS garmin(user_id TEXT PRIMARY KEY, data TEXT NOT NULL, synced INTEGER NOT NULL DEFAULT 0, full INTEGER NOT NULL DEFAULT 0, busy INTEGER NOT NULL DEFAULT 0, error TEXT, accepted INTEGER NOT NULL)`,
  ],
  // 5 : itinéraires enregistrés.
  [
    `CREATE TABLE IF NOT EXISTS routes(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, data TEXT NOT NULL, created INTEGER NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS rt_user ON routes(user_id, created)`,
  ],
  // 6 : plan écrit par Claude, en attente d'accord.
  [`CREATE TABLE IF NOT EXISTS drafts(user_id TEXT PRIMARY KEY, data TEXT NOT NULL, created INTEGER NOT NULL)`],
  // 7 : discussion avec le coach. « day » : la séance dont on parle.
  [
    `CREATE TABLE IF NOT EXISTS chat(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, role TEXT NOT NULL, text TEXT NOT NULL, day TEXT, created INTEGER NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS ch_user ON chat(user_id, id)`,
  ],
  // 8 : le coach passe par une tâche du compte Claude. « hook » : son adresse et son jeton, chiffrés. « asks » : ce qui attend une réponse.
  [
    `CREATE TABLE IF NOT EXISTS hook(user_id TEXT PRIMARY KEY, data TEXT NOT NULL, error TEXT, created INTEGER NOT NULL, seen INTEGER NOT NULL DEFAULT 0)`,
    `CREATE TABLE IF NOT EXISTS asks(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, kind TEXT NOT NULL, k TEXT NOT NULL, data TEXT, created INTEGER NOT NULL, taken INTEGER)`,
    `CREATE INDEX IF NOT EXISTS as_user ON asks(user_id, id)`,
  ],
  // 9 : avis sur la séance d'un membre (user_id), à relire par qui l'a demandé (author) avant l'envoi.
  [
    `CREATE TABLE IF NOT EXISTS avis(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, author TEXT NOT NULL, k TEXT NOT NULL, body TEXT NOT NULL, created INTEGER NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS av_author ON avis(author)`,
  ],
  // 10 : plusieurs séances par jour (un envoi COROS par séance), renforcement (date vide : modèle de la personne), autres sports de la montre.
  [
    `CREATE TABLE IF NOT EXISTS sent(user_id TEXT NOT NULL, date TEXT NOT NULL, id TEXT NOT NULL, wid TEXT NOT NULL, title TEXT NOT NULL, sig TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(user_id, date, id))`,
    `INSERT OR IGNORE INTO sent SELECT user_id, date, id, wid, title, sig, at FROM slots`,
    `CREATE TABLE IF NOT EXISTS gym(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, date TEXT NOT NULL, data TEXT NOT NULL, created INTEGER NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS gy_user ON gym(user_id, date)`,
    `CREATE TABLE IF NOT EXISTS others(user_id TEXT NOT NULL, id TEXT NOT NULL, source TEXT NOT NULL, date TEXT NOT NULL, start INTEGER NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, km REAL NOT NULL, sec INTEGER NOT NULL, hr INTEGER NOT NULL, PRIMARY KEY(user_id, id))`,
    `CREATE INDEX IF NOT EXISTS ot_date ON others(user_id, date)`,
  ],
  // 11 : détails du vélo, de la natation et des triathlons (puissance, dénivelé, tours, parties d'un triathlon).
  [`CREATE TABLE IF NOT EXISTS othermeta(user_id TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(user_id, id))`],
  // 12 : personal coaching. « log » : ce que le coach a changé. « draft » : plan écrit par son Claude. « cchat » : sa discussion avec Claude sur un athlète.
  [
    `CREATE TABLE IF NOT EXISTS coaching(athlete TEXT NOT NULL, coach TEXT NOT NULL, rights TEXT NOT NULL, created INTEGER NOT NULL, seen INTEGER, told INTEGER, log TEXT, read INTEGER, draft TEXT, PRIMARY KEY(athlete, coach))`,
    `CREATE INDEX IF NOT EXISTS co_coach ON coaching(coach)`,
    `CREATE TABLE IF NOT EXISTS cchat(id INTEGER PRIMARY KEY AUTOINCREMENT, coach TEXT NOT NULL, athlete TEXT NOT NULL, role TEXT NOT NULL, text TEXT NOT NULL, day TEXT, created INTEGER NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS cc_pair ON cchat(coach, athlete, id)`,
  ],
  // 13 : table d'une liaison retirée, jamais servie. L'étape reste : le numéro de version compte les étapes.
  [
    `CREATE TABLE IF NOT EXISTS icu(user_id TEXT PRIMARY KEY, data TEXT NOT NULL, synced INTEGER NOT NULL DEFAULT 0, full INTEGER NOT NULL DEFAULT 0, busy INTEGER NOT NULL DEFAULT 0, error TEXT, accepted INTEGER)`,
  ],
];
async function migrate(db) {
  let v = 0;
  if (await db.prepare(`SELECT 1 FROM sqlite_master WHERE name='wo_plan'`).first()) {
    const r = await db.prepare(`SELECT (SELECT v FROM kv WHERE k='schema') s, (SELECT v FROM kv WHERE k='v2') two`).first();
    v = +r.s || (r.two ? 2 : 1);
  }
  if (v >= STEPS.length) return;
  await db.batch([
    ...STEPS.slice(v)
      .flat()
      .map(s => db.prepare(s)),
    db.prepare(`INSERT OR REPLACE INTO kv VALUES('schema',?)`).bind(String(STEPS.length)),
  ]);
}
let ready;
export const schema = db =>
  (ready ||= migrate(db).catch(e => {
    ready = null;
    throw e;
  }));
/* Tables effacées avec un compte, et celles remises dans l'export de ses données. */
export const TABLES = [
  'logins',
  'codes',
  'oauth',
  'coros',
  'garmin',
  'activities',
  'daily',
  'plans',
  'workouts',
  'comments',
  'proposals',
  'oreq',
  'grants',
  'aikey',
  'runmeta',
  'pushsubs',
  'jobs',
  'shares',
  'slots',
  'routes',
  'drafts',
  'chat',
  'hook',
  'asks',
  'avis',
  'sent',
  'gym',
  'others',
  'othermeta',
];
export const EXPORT = [
  'activities',
  'daily',
  'plans',
  'workouts',
  'comments',
  'proposals',
  'runmeta',
  'routes',
  'chat',
  'avis',
  'gym',
  'others',
  'othermeta',
];
