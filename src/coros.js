import { Fail, seal, open, rand, sha, now } from './util.js';
import * as R from './parse.js';
import { toCoros, addDays, diffDays } from '../public/lib/plan.js';
const HOME = 'https://mcp.coros.com/mcp', SCOPE = 'openid offline_access mcp.tools';
const base = env => env.COROS_TEST_URL || HOME;
/* Les jetons ne partent que vers COROS (ou vers le faux serveur des tests). */
function safe(env, u) { const x = new URL(u); if (env.COROS_TEST_URL ? x.origin === new URL(env.COROS_TEST_URL).origin : x.protocol === 'https:' && (x.hostname === 'coros.com' || x.hostname.endsWith('.coros.com'))) return x.href; throw new Fail(502, 'COROS a renvoyé une adresse inattendue.'); }
const timeout = ms => AbortSignal.timeout(ms);

async function discover(env) {
  const mcp = base(env), o = new URL(mcp).origin; let issuer = o;
  const get = async u => { const r = await fetch(safe(env, u), { headers: { Accept: 'application/json' }, signal: timeout(10000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); };
  try { issuer = (await get(o + '/.well-known/oauth-protected-resource/mcp')).authorization_servers?.[0] || o; } catch {}
  issuer = safe(env, issuer).replace(/\/$/, '');
  let m; try { m = await get(issuer + '/.well-known/oauth-authorization-server'); } catch { throw new Fail(502, 'COROS ne répond pas. Réessaie dans quelques minutes.'); }
  return { authorize: safe(env, m.authorization_endpoint), token: safe(env, m.token_endpoint), register: safe(env, m.registration_endpoint), revoke: m.revocation_endpoint ? safe(env, m.revocation_endpoint) : null };
}
export async function connect(env, user, origin) {
  const meta = await discover(env), redirect = origin + '/api/coros/callback', key = 'client:' + redirect;
  let id = (await env.DB.prepare('SELECT v FROM kv WHERE k=?').bind(key).first())?.v;
  if (!id) {
    const r = await fetch(meta.register, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: timeout(15000), body: JSON.stringify({ client_name: 'Foulée', redirect_uris: [redirect], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], scope: SCOPE, token_endpoint_auth_method: 'none' }) });
    id = (await r.json().catch(() => ({}))).client_id; if (!r.ok || !id) throw new Fail(502, `COROS a refusé l'inscription de l'appli (${r.status}).`);
    await env.DB.prepare('INSERT OR REPLACE INTO kv VALUES(?,?)').bind(key, id).run();
  }
  const state = rand(), verifier = rand(48);
  await env.DB.prepare('INSERT INTO oauth VALUES(?,?,?,?)').bind(await sha(state), user.id, await seal(env, JSON.stringify({ verifier, id, redirect, meta })), now() + 900).run();
  return meta.authorize + '?' + new URLSearchParams({ response_type: 'code', client_id: id, redirect_uri: redirect, scope: SCOPE, code_challenge: await sha(verifier), code_challenge_method: 'S256', resource: base(env), state });
}
async function tokenCall(url, form) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: new URLSearchParams(form), signal: timeout(15000) });
  const j = await r.json().catch(() => ({})); if (!r.ok || !j.access_token) { const e = new Fail(502, 'COROS a refusé la connexion.'); e.dead = r.status === 400 || r.status === 401; throw e; } return j;
}
export async function callback(env, user, q) {
  const row = await env.DB.prepare('DELETE FROM oauth WHERE id=? AND user_id=? AND expires>? RETURNING data').bind(await sha(q.get('state') || ''), user.id, now()).first();
  if (!row) throw new Fail(400, 'Cette demande de connexion a expiré.'); if (!q.get('code')) throw new Fail(400, 'Connexion à COROS annulée.');
  const o = JSON.parse(await open(env, row.data));
  const t = await tokenCall(o.meta.token, { grant_type: 'authorization_code', client_id: o.id, code: q.get('code'), redirect_uri: o.redirect, code_verifier: o.verifier, resource: base(env) });
  await env.DB.prepare('INSERT OR REPLACE INTO coros(user_id,tokens,expires,client,endpoint) VALUES(?,?,?,?,?)').bind(user.id, await seal(env, JSON.stringify({ a: t.access_token, r: t.refresh_token })), now() + (t.expires_in || 86400), JSON.stringify({ id: o.id, meta: o.meta }), base(env)).run();
}
export async function disconnect(env, user) {
  const c = await env.DB.prepare('DELETE FROM coros WHERE user_id=? RETURNING *').bind(user.id).first(); if (!c) return;
  try { const { id, meta } = JSON.parse(c.client), t = JSON.parse(await open(env, c.tokens)); if (meta.revoke && t.r) await fetch(meta.revoke, { method: 'POST', body: new URLSearchParams({ token: t.r, client_id: id }), signal: timeout(8000) }); } catch {}
}

class Client {
  constructor(env, c, access) { Object.assign(this, { env, c, access, n: 0 }); }
  async call(name, args = {}, ms = 25000) {
    const body = JSON.stringify({ jsonrpc: '2.0', id: ++this.n, method: 'tools/call', params: { name, arguments: args } }); let url = this.c.endpoint, r;
    for (let i = 0; i < 4; i++) {
      r = await fetch(safe(this.env, url), { method: 'POST', redirect: 'manual', body, signal: timeout(ms), headers: { Authorization: 'Bearer ' + this.access, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2025-06-18' } });
      if (![301, 302, 307, 308].includes(r.status)) break; url = new URL(r.headers.get('Location'), url).href;
    }
    if (r.status === 401) { const e = new Fail(409, 'COROS demande de te reconnecter.'); e.dead = true; throw e; }
    if (r.status === 429) throw new Fail(429, 'COROS limite les demandes pour le moment. Réessaie plus tard.');
    if (!r.ok) throw new Fail(502, `COROS ne répond pas correctement (${r.status}).`);
    if (url !== this.c.endpoint) { this.c.endpoint = url; await this.env.DB.prepare('UPDATE coros SET endpoint=? WHERE user_id=?').bind(url, this.c.user_id).run(); }
    const raw = await r.text(); let j;
    if ((r.headers.get('Content-Type') || '').includes('event-stream')) { for (const ev of raw.split(/\r?\n\r?\n/)) { const d = ev.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).join('\n'); if (d) try { const x = JSON.parse(d); if (x.id === this.n) j = x; } catch {} } } else j = JSON.parse(raw);
    if (!j || j.error) throw new Fail(502, 'COROS a renvoyé une erreur' + (j?.error?.message ? ' : ' + String(j.error.message).slice(0, 200) : '.'));
    const text = R.unwrap(j.result || {}); if (j.result?.isError) throw new Fail(502, 'COROS a refusé : ' + text.slice(0, 300)); return text;
  }
}
/* Verrou par utilisateur : une seule synchronisation ou un seul renouvellement de jeton à la fois. */
async function session(env, user, fn) {
  const t = now(), c = await env.DB.prepare('UPDATE coros SET busy=? WHERE user_id=? AND busy<? RETURNING *').bind(t + 120, user.id, t).first();
  if (!c) { if (await env.DB.prepare('SELECT 1 FROM coros WHERE user_id=?').bind(user.id).first()) throw new Fail(409, 'Une synchronisation est déjà en cours. Réessaie dans un instant.'); throw new Fail(409, "Connecte d'abord ton compte COROS."); }
  try {
    let k = JSON.parse(await open(env, c.tokens));
    if (c.expires - t < 3 * 86400 && k.r) {
      const { id, meta } = JSON.parse(c.client);
      try { const n = await tokenCall(meta.token, { grant_type: 'refresh_token', client_id: id, refresh_token: k.r }); k = { a: n.access_token, r: n.refresh_token || k.r }; await env.DB.prepare('UPDATE coros SET tokens=?, expires=? WHERE user_id=?').bind(await seal(env, JSON.stringify(k)), t + (n.expires_in || 86400), user.id).run(); }
      catch (e) { if (c.expires <= t) { e.dead = true; throw e; } }
    }
    const r = await fn(new Client(env, c, k.a), c); await env.DB.prepare('UPDATE coros SET error=NULL WHERE user_id=?').bind(user.id).run(); return r;
  } catch (e) {
    const msg = e.dead ? 'reconnect' : e instanceof Fail ? e.message : 'La réponse de COROS a changé ou est illisible.'; console.error('coros', e.name, e instanceof Fail ? e.message : String(e.message).slice(0, 200));
    await env.DB.prepare('UPDATE coros SET error=? WHERE user_id=?').bind(msg, user.id).run(); throw e instanceof Fail ? e : new Fail(502, msg);
  } finally { await env.DB.prepare('UPDATE coros SET busy=0 WHERE user_id=?').bind(user.id).run(); }
}
const ymd = d => d.replaceAll('-', '');
export const sync = (env, user, today) => session(env, user, async (cl, c) => {
  if (now() - c.synced < 60) return { skipped: true };
  const windows = c.full ? [[addDays(today, -Math.min(90, Math.ceil((now() - c.synced) / 86400) + 4)), today]] : [0, 1, 2, 3].map(i => [addDays(today, -91 * (i + 1) + 1), addDays(today, -91 * i)]);
  for (const [a, b] of windows) {
    const { list, total } = R.records(await cl.call('querySportRecords', { startDate: ymd(a), endDate: ymd(b), sportTypeCodes: R.RUNS, limit: 200 })), runs = list.filter(x => R.RUNS.includes(x.sport) && x.km > 0 && x.sec > 0), db = [];
    // Une sortie supprimée chez COROS disparaît ici aussi, si et seulement si la liste reçue est complète.
    if (total < 200 && list.length === total) db.push(env.DB.prepare(`DELETE FROM activities WHERE user_id=? AND source='coros' AND date BETWEEN ? AND ? AND id NOT IN (SELECT value FROM json_each(?))`).bind(user.id, a, b, JSON.stringify(runs.map(x => x.id))));
    if (runs.length) {
      const J = JSON.stringify(runs), v = k => `json_extract(value,'$.${k}')`;
      db.push(env.DB.prepare(`DELETE FROM activities WHERE user_id=? AND source='fit' AND EXISTS(SELECT 1 FROM json_each(?) WHERE ABS(activities.start-${v('start')})<120)`).bind(user.id, J));
      db.push(env.DB.prepare(`INSERT INTO activities SELECT ?,${v('id')},'coros',${['date', 'start', 'sport', 'name', 'km', 'sec', 'hr'].map(v)},0,NULL FROM json_each(?) WHERE true ON CONFLICT DO UPDATE SET laps=CASE WHEN ABS(km-excluded.km)>0.02 THEN NULL ELSE laps END, date=excluded.date, name=excluded.name, km=excluded.km, sec=excluded.sec, hr=excluded.hr`).bind(user.id, J));
    }
    if (db.length) await env.DB.batch(db);
  }
  // Données de forme : facultatives, une absence ne bloque pas le reste.
  const opt = async (n, a) => { try { return await cl.call(n, a); } catch (e) { if (e.dead || e.status === 429) throw e; return ''; } };
  const [fit, load, rec, hrv, health, pr] = [await opt('queryEvoLab', {}), await opt('queryEvoLab', { section: 'trainingLoad' }), await opt('queryEvoLab', { section: 'recovery' }), await opt('querySleepHrv', { days: 7 }), await opt('queryDailyHealthData', { days: 7 }), await opt('queryPersonalRecords', { sport: 'run' })];
  const days = R.daily({}, { load, hrv, health, recovery: rec }, today), prof = JSON.parse(user.profile); if (fit) prof.coros = { ...R.fitness(fit), prs: R.prs(pr) }; if (fit && prof.coros.vo2max) { const f = prof.coros; Object.assign(days[today] ||= {}, { vo2: f.vo2max, p5: f.p5, p10: f.p10, semi: f.semi, marathon: f.marathon }); }
  await env.DB.batch([env.DB.prepare(`INSERT INTO daily(user_id,date,health) SELECT ?,key,value FROM json_each(?) WHERE true ON CONFLICT DO UPDATE SET health=json_patch(COALESCE(health,'{}'),excluded.health)`).bind(user.id, JSON.stringify(days)),
    env.DB.prepare(`UPDATE users SET profile=json_set(profile,'$.coros',json(?)) WHERE id=?`).bind(JSON.stringify(prof.coros || null), user.id), env.DB.prepare('UPDATE coros SET synced=?, full=1 WHERE user_id=?').bind(now(), user.id)]);
  return { ok: true };
});
export const lapsStep = (env, user, today) => session(env, user, async cl => {
  const { results } = await env.DB.prepare(`SELECT id, sport FROM activities WHERE user_id=? AND source='coros' AND laps IS NULL AND date>=? ORDER BY date DESC LIMIT 9`).bind(user.id, addDays(today, -90)).all();
  for (const a of results.slice(0, 8)) {
    let L; try { L = R.laps(await cl.call('queryActivityLapData', { labelId: a.id, sportType: a.sport })); } catch (e) { if (e.dead || e.status === 429) throw e; L = { laps: [], hrmax: 0 }; }
    await env.DB.prepare('UPDATE activities SET laps=?, hrmax=? WHERE user_id=? AND id=?').bind(JSON.stringify(L.laps), L.hrmax, user.id, a.id).run();
  }
  return { more: results.length > 8 };
});
export const push = (env, user, w, today) => session(env, user, async cl => {
  const n = diffDays(today, w.date); if (n < 0 || n > 90) throw new Fail(400, "COROS n'accepte que les séances d'aujourd'hui à 90 jours.");
  const prev = w.watch ? JSON.parse(w.watch) : null, course = toCoros(JSON.parse(w.data)), date = ymd(w.date);
  const save = o => env.DB.prepare('UPDATE workouts SET watch=? WHERE id=? AND user_id=?').bind(JSON.stringify(o), w.id, user.id).run();
  if (prev?.unsure) throw new Fail(409, "Le dernier envoi est resté sans réponse. Vérifie dans l'app COROS si la séance y est, puis choisis « Oublier l'envoi » pour recommencer.");
  const upd = prev?.id && prev.date === w.date; let text;
  try { text = await cl.call(upd ? 'updateScheduledWorkout' : 'createScheduledWorkout', upd ? { date, idInPlan: prev.id, course } : { date, course }, 40000); }
  catch (e) { if (!(e instanceof Fail)) { await save({ unsure: true, date: w.date }); throw new Fail(504, "COROS n'a pas confirmé l'envoi. Vérifie dans l'app COROS avant de recommencer."); } throw e; }
  const id = text.match(/idInPlan\W{0,6}(\d+)/i)?.[1] || (upd ? prev.id : null), o = { date: w.date, id, at: now(), ...(prev && !upd && prev.id ? { old: prev.date } : prev?.old ? { old: prev.old } : {}) }; await save(o); return o;
});
