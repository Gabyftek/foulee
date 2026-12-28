import { Fail, rand, sha, same, now, isDate } from './util.js';
import { schema, TABLES } from './schema.js';
import * as coros from './coros.js';
const DAY = 86400, COOKIE = 'foulee';
const json = (d, s = 200, h = {}) => new Response(JSON.stringify(d), { status: s, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...h } });
const cookie = (req, v, age) => `${COOKIE}=${v}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${new URL(req.url).protocol === 'https:' ? '; Secure' : ''}`;
const str = (v, max, what) => { if (typeof v !== 'string' || !v.trim() || v.length > max) throw new Fail(400, `${what} : valeur manquante ou trop longue.`); return v.trim(); };
const todayOf = b => { if (!isDate(b?.today) || Math.abs(Date.parse(b.today) - Date.now()) > 2 * DAY * 1000) throw new Fail(400, "La date de l'appareil semble incorrecte."); return b.today; };
const id = () => crypto.randomUUID();

async function limit(env, k, max, span) {
  const t = now(), r = await env.DB.prepare('INSERT INTO attempts VALUES(?1,1,?2) ON CONFLICT DO UPDATE SET n=CASE WHEN reset<?3 THEN 1 ELSE n+1 END, reset=CASE WHEN reset<?3 THEN ?2 ELSE reset END RETURNING n').bind(k, t + span, t).first();
  if (r.n > max) throw new Fail(429, 'Trop de tentatives. Réessaie dans un quart d\'heure.');
}
async function login(env, req, uid) {
  const t = rand(); await env.DB.batch([env.DB.prepare('DELETE FROM logins WHERE expires<?').bind(now()), env.DB.prepare('INSERT INTO logins VALUES(?,?,?)').bind(await sha(t), uid, now() + 60 * DAY)]);
  return json({ ok: true }, 200, { 'Set-Cookie': cookie(req, t, 60 * DAY) });
}
const tokenOf = req => (req.headers.get('Cookie') || '').match(new RegExp(`(?:^|; )${COOKIE}=([\\w-]+)`))?.[1];
const userOf = async (env, req) => { const t = tokenOf(req); return t ? env.DB.prepare('SELECT u.* FROM logins l JOIN users u ON u.id=l.user_id WHERE l.id=? AND l.expires>?').bind(await sha(t), now()).first() : null; };
/* Le navigateur envoie une clé dérivée du mot de passe (PBKDF2), jamais le mot de passe lui-même. */
const keyOf = b => { if (!/^[0-9a-f]{64}$/.test(b.key || '')) throw new Fail(400, 'Mot de passe illisible.'); return b.key; };
const mailOf = b => { const e = str(b.email, 200, 'Adresse e-mail').toLowerCase(); if (!/^\S+@\S+\.\S+$/.test(e)) throw new Fail(400, 'Cette adresse e-mail est incorrecte.'); return e; };

function workout(w) {
  if (!w || !isDate(w.date) || !['E', 'Q', 'L', 'C'].includes(w.kind) || !Array.isArray(w.steps) || !w.steps.length || w.steps.length > 20 || !(w.km > 0 && w.km < 400)) throw new Fail(400, 'Séance incorrecte.');
  const pair = (a, lo, hi) => a == null ? null : Array.isArray(a) && a.length === 2 && a.every(x => Number.isInteger(x) && x >= lo && x <= hi) ? a : (() => { throw new Fail(400, 'Allure ou fréquence hors limites.'); })();
  const step = s => { const q = s.m ?? s.s; if (!['warm', 'work', 'rec', 'cool', 'easy'].includes(s.t) || !Number.isInteger(q) || q <= 0 || q > 400000) throw new Fail(400, 'Étape de séance incorrecte.'); return { t: s.t, ...(s.m ? { m: s.m } : { s: s.s }), p: pair(s.p, 120, 1499), hr: pair(s.hr, 30, 240) }; };
  const data = { kind: w.kind, title: str(w.title, 120, 'Titre'), why: String(w.why || '').slice(0, 400), km: +w.km, sec: Math.round(+w.sec || 0), skipped: !!w.skipped, ...(w.rpe ? { rpe: Math.max(1, Math.min(10, w.rpe | 0)) } : {}), ...(w.note ? { note: String(w.note).slice(0, 1000) } : {}), steps: w.steps.map(s => s.rep ? { rep: Math.max(1, Math.min(20, s.rep | 0)), sets: (s.sets || []).slice(0, 6).map(step) } : step(s)) };
  return [w.date, JSON.stringify(data)];
}
const insertW = (env, u, plan, w) => { const [d, j] = workout(w), i = id(); return { i, q: env.DB.prepare('INSERT INTO workouts(id,user_id,plan_id,date,data) VALUES(?,?,?,?,?)').bind(i, u.id, plan, d, j) }; };
const all = async (env, q, ...b) => (await env.DB.prepare(q).bind(...b).all()).results;

async function state(env, u) {
  const since = new Date(Date.now() - 400 * DAY * 1000).toISOString().slice(0, 10);
  const [plans, acts, daily, c] = await Promise.all([all(env, 'SELECT * FROM plans WHERE user_id=? ORDER BY created DESC', u.id), all(env, 'SELECT * FROM activities WHERE user_id=? AND date>=? ORDER BY date, start', u.id, since), all(env, 'SELECT * FROM daily WHERE user_id=? AND date>=? ORDER BY date', u.id, since), env.DB.prepare('SELECT synced, full, error FROM coros WHERE user_id=?').bind(u.id).first()]);
  const active = plans.find(p => p.active), ws = active ? await all(env, 'SELECT * FROM workouts WHERE user_id=? AND plan_id=? ORDER BY date', u.id, active.id) : [];
  return { user: { name: u.name, email: u.email, admin: !!u.admin, profile: JSON.parse(u.profile) }, coros: c, plans: plans.map(p => ({ id: p.id, active: !!p.active, ...JSON.parse(p.data) })), workouts: ws.map(w => ({ ...JSON.parse(w.data), id: w.id, date: w.date, watch: w.watch ? JSON.parse(w.watch) : null })), runs: acts.map(({ user_id, ...a }) => a), daily: Object.fromEntries(daily.map(d => [d.date, { ...JSON.parse(d.health || '{}'), feel: d.feel ? JSON.parse(d.feel) : null }])) };
}
const wipe = (env, uid) => env.DB.batch([...TABLES.map(t => env.DB.prepare(`DELETE FROM ${t} WHERE user_id=?`).bind(uid)), env.DB.prepare('DELETE FROM users WHERE id=?').bind(uid)]);

const open_ = {
  'GET /api/session': async ({ env, req }) => { const u = await userOf(env, req), first = !(await env.DB.prepare('SELECT 1 FROM users LIMIT 1').first()); return { in: !!u, first, ready: !!(env.SETUP_CODE && env.TOKEN_KEY?.length >= 32) }; },
  'POST /api/signup': async ({ env, req, b, ip }) => {
    await limit(env, 'signup:' + ip, 10, 900); if (!b.consent) throw new Fail(400, "Ton accord est nécessaire pour enregistrer tes données d'entraînement.");
    const email = mailOf(b), name = str(b.name, 60, 'Prénom'), key = keyOf(b), code = str(b.code, 200, 'Code'), first = !(await env.DB.prepare('SELECT 1 FROM users LIMIT 1').first()), t = now();
    if (await env.DB.prepare('SELECT 1 FROM users WHERE email=?').bind(email).first()) throw new Fail(409, 'Un compte existe déjà avec cette adresse.');
    if (first) { if (!env.SETUP_CODE || !same(await sha(code), await sha(env.SETUP_CODE))) throw new Fail(403, "Ce code d'installation est incorrect."); }
    else if (!(await env.DB.prepare(`DELETE FROM codes WHERE id=? AND kind='invite' AND expires>? RETURNING id`).bind(await sha(code), t).first())) throw new Fail(403, "Cette invitation n'est plus valable. Demande un nouveau lien.");
    const salt = rand(16), uid = id(); await env.DB.prepare('INSERT INTO users(id,email,name,salt,pw,admin,consent_at,created) VALUES(?,?,?,?,?,?,?,?)').bind(uid, email, name, salt, await sha(salt + key), first ? 1 : 0, t, t).run(); return login(env, req, uid);
  },
  'POST /api/login': async ({ env, req, b, ip }) => {
    const email = mailOf(b); await limit(env, 'login:' + ip, 20, 900); await limit(env, 'login:' + email, 10, 900);
    const u = await env.DB.prepare('SELECT * FROM users WHERE email=?').bind(email).first(), h = await sha((u?.salt || 'x') + keyOf(b)); if (!u || !same(h, u.pw)) throw new Fail(401, 'Adresse ou mot de passe incorrect.');
    await env.DB.prepare('DELETE FROM attempts WHERE k=?').bind('login:' + email).run(); return login(env, req, u.id);
  },
  'POST /api/reset': async ({ env, req, b, ip }) => {
    await limit(env, 'reset:' + ip, 10, 900); const email = mailOf(b), key = keyOf(b), u = await env.DB.prepare('SELECT id FROM users WHERE email=?').bind(email).first();
    const c = u && await env.DB.prepare(`DELETE FROM codes WHERE id=? AND kind='reset' AND user_id=? AND expires>? RETURNING id`).bind(await sha(str(b.code, 200, 'Code')), u.id, now()).first(); if (!c) throw new Fail(403, "Ce lien n'est plus valable, ou l'adresse ne correspond pas.");
    const salt = rand(16); await env.DB.batch([env.DB.prepare('UPDATE users SET salt=?, pw=? WHERE id=?').bind(salt, await sha(salt + key), u.id), env.DB.prepare('DELETE FROM logins WHERE user_id=?').bind(u.id)]); return login(env, req, u.id);
  },
};
const priv = {
  'GET /api/state': ({ env, u }) => state(env, u),
  'POST /api/logout': async ({ env, req }) => { await env.DB.prepare('DELETE FROM logins WHERE id=?').bind(await sha(tokenOf(req))).run(); return json({ ok: true }, 200, { 'Set-Cookie': cookie(req, '', 0) }); },
  'POST /api/profile': async ({ env, u, b }) => { const lt = b.lthr == null || b.lthr === '' ? null : +b.lthr; if (lt !== null && !(lt >= 90 && lt <= 220)) throw new Fail(400, 'La FC au seuil doit être comprise entre 90 et 220 bpm.'); await env.DB.prepare(`UPDATE users SET name=?, profile=json_set(profile,'$.lthr',?) WHERE id=?`).bind(str(b.name, 60, 'Prénom'), lt, u.id).run(); return { ok: true }; },
  'POST /api/prefs': async ({ env, u, b }) => { const a = [0, 7, 14].includes(b.autopush) ? b.autopush : 0, c = ['tout', 'allure', 'fc', 'distance'].includes(b.crit) ? b.crit : 'tout'; await env.DB.prepare(`UPDATE users SET profile=json_set(profile,'$.autopush',?,'$.crit',?) WHERE id=?`).bind(a, c, u.id).run(); return { ok: true }; },
  'POST /api/feel': async ({ env, u, b }) => { const d = todayOf(b), r = x => x == null ? null : Math.max(1, Math.min(5, x | 0)); await env.DB.prepare('INSERT INTO daily(user_id,date,feel) VALUES(?,?,?) ON CONFLICT DO UPDATE SET feel=excluded.feel').bind(u.id, d, JSON.stringify({ legs: r(b.legs), energy: r(b.energy), pain: !!b.pain })).run(); return { ok: true }; },
  'POST /api/plans': async ({ env, u, b }) => {
    if (!Array.isArray(b.workouts) || !b.workouts.length || b.workouts.length > 260) throw new Fail(400, 'Plan incorrect.'); const m = JSON.stringify(b.meta || {}); if (m.length > 20000) throw new Fail(400, 'Plan trop volumineux.');
    if ((await env.DB.prepare('SELECT COUNT(*) n FROM plans WHERE user_id=?').bind(u.id).first()).n >= 20) throw new Fail(400, 'Tu as déjà 20 plans. Supprimes-en un.');
    const p = id(); await env.DB.batch([env.DB.prepare('UPDATE plans SET active=0 WHERE user_id=?').bind(u.id), env.DB.prepare('INSERT INTO plans VALUES(?,?,?,1,?)').bind(p, u.id, m, now()), env.DB.prepare(`INSERT INTO workouts(id,user_id,plan_id,date,data) SELECT json_extract(value,'$[0]'),?,?,json_extract(value,'$[1]'),json_extract(value,'$[2]') FROM json_each(?)`).bind(u.id, p, JSON.stringify(b.workouts.map(w => [id(), ...workout(w)])))]); return { id: p };
  },
  'POST /api/plans/activate': async ({ env, u, b }) => { if (!(await env.DB.prepare('SELECT 1 FROM plans WHERE id=? AND user_id=?').bind(String(b.id), u.id).first())) throw new Fail(404, 'Plan introuvable.'); await env.DB.prepare('UPDATE plans SET active=(id=?) WHERE user_id=?').bind(b.id, u.id).run(); return { ok: true }; },
  'POST /api/plans/delete': async ({ env, u, b }) => { const p = String(b.id); await env.DB.batch([env.DB.prepare('DELETE FROM workouts WHERE plan_id=? AND user_id=?').bind(p, u.id), env.DB.prepare('DELETE FROM plans WHERE id=? AND user_id=?').bind(p, u.id)]); return { ok: true }; },
  'POST /api/workouts': async ({ env, u, b }) => { const p = await env.DB.prepare('SELECT id FROM plans WHERE user_id=? AND active=1').bind(u.id).first(); if (!p) throw new Fail(400, "Crée d'abord un plan."); const w = insertW(env, u, p.id, b.workout); await w.q.run(); return { id: w.i }; },
  'POST /api/workouts/save': async ({ env, u, b }) => {
    const [d, j] = workout(b.workout), i = String(b.workout.id), o = await env.DB.prepare('SELECT date, data, watch FROM workouts WHERE id=? AND user_id=?').bind(i, u.id).first(); if (!o) throw new Fail(404, 'Séance introuvable.');
    const sig = x => { const y = JSON.parse(x); return JSON.stringify([y.title, y.steps]); }, w = o.watch && sig(o.data) !== sig(j) ? JSON.stringify({ ...JSON.parse(o.watch), stale: true }) : o.watch;
    await env.DB.prepare('UPDATE workouts SET date=?, data=?, watch=? WHERE id=? AND user_id=?').bind(d, j, w, i, u.id).run(); return { ok: true };
  },
  /* Déplace une séance ; si le jour visé est pris, les deux séances échangent leur date. */
  'POST /api/workouts/move': async ({ env, u, b }) => {
    if (!isDate(b.date)) throw new Fail(400, 'Date incorrecte.'); const w = await env.DB.prepare('SELECT id, plan_id, date FROM workouts WHERE id=? AND user_id=?').bind(String(b.id), u.id).first(); if (!w) throw new Fail(404, 'Séance introuvable.');
    await env.DB.batch([env.DB.prepare('UPDATE workouts SET date=? WHERE user_id=? AND plan_id=? AND date=? AND id<>?').bind(w.date, u.id, w.plan_id, b.date, w.id), env.DB.prepare('UPDATE workouts SET date=? WHERE id=? AND user_id=?').bind(b.date, w.id, u.id)]); return { ok: true };
  },
  'POST /api/workouts/delete': async ({ env, u, b }) => { await env.DB.prepare('DELETE FROM workouts WHERE id=? AND user_id=?').bind(String(b.id), u.id).run(); return { ok: true }; },
  'POST /api/coros/connect': async ({ env, u, b, url }) => { if (!b.consent) throw new Fail(400, 'Ton accord est nécessaire.'); return { url: await coros.connect(env, u, url.origin) }; },
  'POST /api/coros/sync': async ({ env, u, b }) => { await limit(env, 'sync:' + u.id, 12, 3600); return coros.sync(env, u, todayOf(b)); },
  'POST /api/coros/laps': async ({ env, u, b }) => { await limit(env, 'laps:' + u.id, 40, 3600); return coros.lapsStep(env, u, todayOf(b)); },
  'POST /api/coros/push': async ({ env, u, b }) => { await limit(env, 'push:' + u.id, 120, 3600); const w = await env.DB.prepare('SELECT * FROM workouts WHERE id=? AND user_id=?').bind(String(b.id), u.id).first(); if (!w) throw new Fail(404, 'Séance introuvable.'); return coros.push(env, u, w, todayOf(b)); },
  'POST /api/coros/forget': async ({ env, u, b }) => { await env.DB.prepare('UPDATE workouts SET watch=NULL WHERE id=? AND user_id=?').bind(String(b.id), u.id).run(); return { ok: true }; },
  'POST /api/coros/disconnect': async ({ env, u, b }) => { await coros.disconnect(env, u); if (b.erase) await env.DB.batch([env.DB.prepare(`DELETE FROM activities WHERE user_id=? AND source='coros'`).bind(u.id), env.DB.prepare('UPDATE daily SET health=NULL WHERE user_id=?').bind(u.id), env.DB.prepare(`UPDATE users SET profile=json_remove(profile,'$.coros') WHERE id=?`).bind(u.id)]); return { ok: true }; },
  'POST /api/import': async ({ env, u, b }) => {
    if (!Array.isArray(b.runs) || !b.runs.length || b.runs.length > 40) throw new Fail(400, 'Importe 40 activités au plus à la fois.');
    const rows = b.runs.map(r => {
      if (!isDate(r.date) || !Number.isInteger(r.start) || !(r.km > 0 && r.km < 500) || !(r.sec > 0 && r.sec < 4e5)) throw new Fail(400, 'Activité incorrecte.');
      const L = (Array.isArray(r.laps) ? r.laps : []).slice(0, 500).map(l => [0, 1, 2, 3, 4, 5, 6].map(i => Math.max(0, Math.round(+l[i]) || 0)));
      return ['fit-' + r.start, r.date, r.start, String(r.name || 'Course').slice(0, 120), +r.km, Math.round(r.sec), Math.max(0, r.hr | 0), Math.max(0, r.hrmax | 0), JSON.stringify(L)];
    }), v = i => `json_extract(value,'$[${i}]')`;
    const { meta } = await env.DB.prepare(`INSERT OR IGNORE INTO activities SELECT ?1,${v(0)},'fit',${v(1)},${v(2)},100,${[3, 4, 5, 6, 7, 8].map(v)} FROM json_each(?2) WHERE NOT EXISTS(SELECT 1 FROM activities a WHERE a.user_id=?1 AND ABS(a.start-${v(2)})<120)`).bind(u.id, JSON.stringify(rows)).run();
    return { added: Math.min(rows.length, meta.changes) };
  },
  'GET /api/people': async ({ env, u }) => { if (!u.admin) throw new Fail(403, 'Réservé à la personne qui gère le groupe.'); return { people: await all(env, 'SELECT id, name, email, admin FROM users ORDER BY created') }; },
  'POST /api/invite': async ({ env, u, b, url }) => { if (!u.admin) throw new Fail(403, 'Réservé à la personne qui gère le groupe.'); const c = rand(18), reset = b.user ? String(b.user) : null; await env.DB.prepare('INSERT INTO codes VALUES(?,?,?,?)').bind(await sha(c), reset ? 'reset' : 'invite', reset || u.id, now() + (reset ? 1 : 14) * DAY).run(); return { link: `${url.origin}/#${reset ? 'reset' : 'invitation'}=${c}` }; },
  'POST /api/people/remove': async ({ env, u, b }) => { if (!u.admin) throw new Fail(403, 'Réservé à la personne qui gère le groupe.'); if (b.id === u.id) throw new Fail(400, 'Supprime ton propre compte depuis les réglages.'); const x = await env.DB.prepare('SELECT * FROM users WHERE id=?').bind(String(b.id)).first(); if (x) { await coros.disconnect(env, x); await wipe(env, x.id); } return { ok: true }; },
  'GET /api/export': async ({ env, u }) => { const out = { exporte_le: new Date().toISOString(), compte: { nom: u.name, email: u.email, profil: JSON.parse(u.profile), accord_donne_le: new Date(u.consent_at * 1000).toISOString() } }; for (const t of ['activities', 'daily', 'plans', 'workouts']) out[t] = await all(env, `SELECT * FROM ${t} WHERE user_id=?`, u.id); return json(out, 200, { 'Content-Disposition': 'attachment; filename="foulee-mes-donnees.json"' }); },
  'POST /api/account/delete': async ({ env, req, u, b }) => { if (!same(await sha(u.salt + keyOf(b)), u.pw)) throw new Fail(401, 'Mot de passe incorrect.'); await coros.disconnect(env, u); await wipe(env, u.id); return json({ ok: true }, 200, { 'Set-Cookie': cookie(req, '', 0) }); },
};
export default {
  async fetch(req, env) {
    const url = new URL(req.url); if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    try {
      await schema(env.DB); const key = req.method + ' ' + url.pathname;
      if (key === 'GET /api/coros/callback') { let msg = 'ok'; try { const u = await userOf(env, req); if (!u) throw new Fail(401, 'Reconnecte-toi puis recommence.'); await coros.callback(env, u, url.searchParams); } catch (e) { console.error('callback', e.message); msg = e instanceof Fail ? e.message : 'La connexion a échoué.'; } return new Response(null, { status: 302, headers: { Location: '/#coros=' + encodeURIComponent(msg), 'Cache-Control': 'no-store' } }); }
      let b = {};
      if (req.method === 'POST') { if (req.headers.get('Origin') !== url.origin) throw new Fail(403, 'Origine refusée.'); const raw = await req.text(); if (raw.length > 3e6) throw new Fail(413, 'Envoi trop volumineux.'); try { b = raw ? JSON.parse(raw) : {}; } catch { throw new Fail(400, 'Demande illisible.'); } if (!b || typeof b !== 'object') b = {}; }
      const x = { env, req, url, b, ip: req.headers.get('CF-Connecting-IP') || 'local' }; let h = open_[key];
      if (!h) { h = priv[key]; if (!h) throw new Fail(404, 'Adresse inconnue.'); x.u = await userOf(env, req); if (!x.u) throw new Fail(401, 'Connecte-toi.'); }
      const r = await h(x); return r instanceof Response ? r : json(r);
    } catch (e) { if (!(e instanceof Fail)) console.error(e.stack || e); return json({ error: e instanceof Fail ? e.message : 'Erreur du serveur. Réessaie dans un instant.' }, e instanceof Fail ? e.status : 500); }
  },
};
