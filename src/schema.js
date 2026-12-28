const SQL = [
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
];
/* Version 2 : les tours COROS gardent aussi le dénivelé ; ceux déjà lus sont redemandés une seule fois. */
async function upgrade(db) {
  if (await db.prepare(`SELECT 1 FROM kv WHERE k='v2'`).first()) return;
  await db.batch([db.prepare(`UPDATE activities SET laps=NULL WHERE source='coros' AND laps IS NOT NULL AND json_array_length(laps,'$[0]')<7`), db.prepare(`INSERT OR IGNORE INTO kv VALUES('v2','1')`)]);
}
let ready;
export const schema = db => ready ||= db.prepare(`SELECT 1 FROM sqlite_master WHERE name='wo_plan'`).first().then(x => x || db.batch(SQL.map(s => db.prepare(s)))).then(() => upgrade(db)).catch(e => { ready = null; throw e; });
export const TABLES = ['logins', 'codes', 'oauth', 'coros', 'activities', 'daily', 'plans', 'workouts'];
