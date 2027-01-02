import { keepOthers, levels } from './others.js';
import { toCoros as toBike } from '../public/lib/cross.js';
import { corosKind } from '../public/lib/gym.js';
import { Fail, seal, open, rand, sha, now, all } from './util.js';
import * as R from './parse.js';
import { sigOf } from './state.js';
import { toCoros, addDays, diffDays } from '../public/lib/plan.js';
const HOME = 'https://mcp.coros.com/mcp',
  SCOPE = 'openid offline_access mcp.tools';
const base = env => env.COROS_TEST_URL || HOME;
/* Les jetons ne partent que vers COROS (ou vers le faux serveur des tests). */
function safe(env, u) {
  const x = new URL(u);
  if (
    env.COROS_TEST_URL
      ? x.origin === new URL(env.COROS_TEST_URL).origin
      : x.protocol === 'https:' && (x.hostname === 'coros.com' || x.hostname.endsWith('.coros.com'))
  )
    return x.href;
  throw new Fail(502, 'COROS a renvoyé une adresse inattendue.');
}
const timeout = ms => AbortSignal.timeout(ms);

async function discover(env) {
  const mcp = base(env),
    o = new URL(mcp).origin;
  let issuer = o;
  const get = async u => {
    const r = await fetch(safe(env, u), { headers: { Accept: 'application/json' }, signal: timeout(10000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  };
  try {
    issuer = (await get(o + '/.well-known/oauth-protected-resource/mcp')).authorization_servers?.[0] || o;
  } catch {}
  issuer = safe(env, issuer).replace(/\/$/, '');
  let m;
  try {
    m = await get(issuer + '/.well-known/oauth-authorization-server');
  } catch {
    throw new Fail(502, 'COROS ne répond pas. Réessaie dans quelques minutes.');
  }
  return {
    authorize: safe(env, m.authorization_endpoint),
    token: safe(env, m.token_endpoint),
    register: safe(env, m.registration_endpoint),
    revoke: m.revocation_endpoint ? safe(env, m.revocation_endpoint) : null,
  };
}
export async function connect(env, user, origin) {
  const meta = await discover(env),
    redirect = origin + '/api/coros/callback',
    key = 'client:' + redirect;
  let id = (await env.DB.prepare('SELECT v FROM kv WHERE k=?').bind(key).first())?.v;
  if (!id) {
    const r = await fetch(meta.register, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: timeout(15000),
      body: JSON.stringify({
        client_name: 'Foulée',
        redirect_uris: [redirect],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        scope: SCOPE,
        token_endpoint_auth_method: 'none',
      }),
    });
    id = (await r.json().catch(() => ({}))).client_id;
    if (!r.ok || !id) throw new Fail(502, `COROS a refusé l'inscription de l'appli (${r.status}).`);
    await env.DB.prepare('INSERT OR REPLACE INTO kv VALUES(?,?)').bind(key, id).run();
  }
  const state = rand(),
    verifier = rand(48);
  await env.DB.prepare('INSERT INTO oauth VALUES(?,?,?,?)')
    .bind(await sha(state), user.id, await seal(env, JSON.stringify({ verifier, id, redirect, meta })), now() + 900)
    .run();
  return (
    meta.authorize +
    '?' +
    new URLSearchParams({
      response_type: 'code',
      client_id: id,
      redirect_uri: redirect,
      scope: SCOPE,
      code_challenge: await sha(verifier),
      code_challenge_method: 'S256',
      resource: base(env),
      state,
    })
  );
}
async function tokenCall(url, form) {
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams(form),
    signal: timeout(15000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) {
    const e = new Fail(502, 'COROS a refusé la connexion.');
    e.dead = r.status === 400 || r.status === 401;
    console.error('coros jeton', r.status, String(j.error || '').slice(0, 60));
    throw e;
  }
  return j;
}
export async function callback(env, user, q) {
  const row = await env.DB.prepare('DELETE FROM oauth WHERE id=? AND user_id=? AND expires>? RETURNING data')
    .bind(await sha(q.get('state') || ''), user.id, now())
    .first();
  if (!row) throw new Fail(400, 'Cette demande de connexion a expiré.');
  if (!q.get('code')) throw new Fail(400, 'Connexion à COROS annulée.');
  const o = JSON.parse(await open(env, row.data));
  if (!o.meta) throw new Fail(400, 'Cette demande de connexion a expiré.');
  const t = await tokenCall(o.meta.token, {
    grant_type: 'authorization_code',
    client_id: o.id,
    code: q.get('code'),
    redirect_uri: o.redirect,
    code_verifier: o.verifier,
    resource: base(env),
  });
  await env.DB.prepare('INSERT OR REPLACE INTO coros(user_id,tokens,expires,client,endpoint) VALUES(?,?,?,?,?)')
    .bind(
      user.id,
      await seal(env, JSON.stringify({ a: t.access_token, r: t.refresh_token })),
      now() + (t.expires_in || 86400),
      JSON.stringify({ id: o.id, meta: o.meta }),
      base(env),
    )
    .run();
}
export async function disconnect(env, user) {
  const c = await env.DB.prepare('DELETE FROM coros WHERE user_id=? RETURNING *').bind(user.id).first();
  if (!c) return;
  try {
    const { id, meta } = JSON.parse(c.client),
      t = JSON.parse(await open(env, c.tokens));
    if (meta.revoke && t.r)
      await fetch(meta.revoke, { method: 'POST', body: new URLSearchParams({ token: t.r, client_id: id }), signal: timeout(8000) });
  } catch {}
}

/* COROS répond parfois 401 alors que l'autorisation est bonne.
   dead : accès refusé, inutile d'insister pendant ce passage. lost : autorisation vraiment perdue, il faut se reconnecter. */
function refused(lost) {
  const e = new Fail(
    409,
    lost ? 'COROS demande de te reconnecter.' : 'COROS refuse l’accès pour le moment. Réessaie dans quelques minutes.',
  );
  e.dead = true;
  e.lost = lost;
  return e;
}
class Client {
  /* renew : demande un nouveau jeton. Absent en arrière-plan, où un refus passager ne doit rien changer. */
  constructor(env, c, access, renew) {
    Object.assign(this, { env, c, access, renew, n: 0 });
  }
  /* Un 401 veut dire que rien n'a été fait : la demande peut repartir sans risque de doublon. */
  async call(name, args = {}, ms = 25000) {
    try {
      return await this.ask(name, args, ms);
    } catch (e) {
      if (!e.dead) throw e;
    }
    /* L'adresse mondiale de COROS aiguille selon l'endroit d'où part la demande, et un serveur d'une autre région ne
       reconnaît pas le jeton. On s'adresse alors à celui qui l'a délivré ; s'il répond, son adresse est gardée. */
    let home = new URL(new URL(base(this.env)).pathname, JSON.parse(this.c.client).meta.token).href;
    if (home === this.c.endpoint) await new Promise(r => setTimeout(r, 1500));
    try {
      return await this.ask(name, args, ms, home);
    } catch (e) {
      if (!e.dead || !this.renew) throw e;
      if (e.away) home = this.c.endpoint;
    }
    const renew = this.renew;
    this.renew = null;
    this.access = await renew();
    return this.ask(name, args, ms, home);
  }
  async ask(name, args, ms, to = this.c.endpoint) {
    const body = JSON.stringify({ jsonrpc: '2.0', id: ++this.n, method: 'tools/call', params: { name, arguments: args } });
    let url = to,
      r;
    for (let i = 0; i < 4; i++) {
      r = await fetch(safe(this.env, url), {
        method: 'POST',
        redirect: 'manual',
        body,
        signal: timeout(ms),
        headers: {
          Authorization: 'Bearer ' + this.access,
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          'MCP-Protocol-Version': '2025-06-18',
        },
      });
      if (![301, 302, 307, 308].includes(r.status)) break;
      url = new URL(r.headers.get('Location'), url).href;
    }
    if (r.status === 401) {
      console.error('coros 401', name, (r.headers.get('WWW-Authenticate') || '').slice(0, 200));
      throw refused(false);
    }
    // Cette adresse n'existe pas ou n'est pas ouverte : même conclusion qu'un refus.
    if (to !== this.c.endpoint && [403, 404, 405, 421].includes(r.status)) {
      console.error('coros région', r.status);
      throw Object.assign(refused(false), { away: true });
    }
    if (r.status === 429) throw new Fail(429, 'COROS limite les demandes pour le moment. Réessaie plus tard.');
    if (!r.ok) throw new Fail(502, `COROS ne répond pas correctement (${r.status}).`);
    if (url !== this.c.endpoint) {
      this.c.endpoint = url;
      await this.env.DB.prepare('UPDATE coros SET endpoint=? WHERE user_id=?').bind(url, this.c.user_id).run();
    }
    const raw = await r.text();
    let j;
    if ((r.headers.get('Content-Type') || '').includes('event-stream')) {
      for (const ev of raw.split(/\r?\n\r?\n/)) {
        const d = ev
          .split(/\r?\n/)
          .filter(l => l.startsWith('data:'))
          .map(l => l.slice(5).trim())
          .join('\n');
        if (d)
          try {
            const x = JSON.parse(d);
            if (x.id === this.n) j = x;
          } catch {}
      }
    } else j = JSON.parse(raw);
    if (!j || j.error)
      throw new Fail(502, 'COROS a renvoyé une erreur' + (j?.error?.message ? ' : ' + String(j.error.message).slice(0, 200) : '.'));
    const text = R.unwrap(j.result || {});
    if (j.result?.isError || /^\W*COROS API error/i.test(text)) {
      const e = new Fail(502, 'COROS a refusé : ' + text.replace(/^\W*COROS API error\W*/i, '').slice(0, 300));
      e.gone = /no (standalone )?scheduled workout|not found/i.test(text);
      throw e;
    }
    return text;
  }
}
/* Verrou par utilisateur : une seule synchronisation ou un seul renouvellement de jeton à la fois.
   bg : passage en arrière-plan. Un refus de COROS n'y est pas affiché : seul un essai depuis l'appli peut conclure. */
async function session(env, user, fn, mark = true, bg = false) {
  let c, t;
  for (let i = 0; i < 8 && !c; i++) {
    if (i) await new Promise(r => setTimeout(r, 1200));
    t = now();
    c = await env.DB.prepare('UPDATE coros SET busy=? WHERE user_id=? AND busy<? RETURNING *')
      .bind(t + 120, user.id, t)
      .first();
    if (!c && !i && !(await env.DB.prepare('SELECT 1 FROM coros WHERE user_id=?').bind(user.id).first())) break;
  }
  if (!c) {
    if (await env.DB.prepare('SELECT 1 FROM coros WHERE user_id=?').bind(user.id).first())
      throw new Fail(409, 'Une synchronisation est déjà en cours. Réessaie dans un instant.');
    throw new Fail(409, "Connecte d'abord ton compte COROS.");
  }
  try {
    let k = JSON.parse(await open(env, c.tokens));
    const renew = async () => {
      if (!k.r) throw refused(true);
      const { id, meta } = JSON.parse(c.client);
      let n;
      try {
        n = await tokenCall(meta.token, { grant_type: 'refresh_token', client_id: id, refresh_token: k.r });
      } catch (e) {
        throw e.dead ? refused(!bg) : e;
      }
      k = { a: n.access_token, r: n.refresh_token || k.r };
      await env.DB.prepare('UPDATE coros SET tokens=?, expires=? WHERE user_id=?')
        .bind(await seal(env, JSON.stringify(k)), now() + (n.expires_in || 86400), user.id)
        .run();
      return k.a;
    };
    if (c.expires - t < 3 * 86400 && k.r)
      try {
        await renew();
      } catch (e) {
        if (c.expires <= t) throw e;
      }
    const r = await fn(new Client(env, c, k.a, bg ? null : renew), c);
    if (mark) await env.DB.prepare('UPDATE coros SET error=NULL WHERE user_id=?').bind(user.id).run();
    return r;
  } catch (e) {
    const msg = e.lost
      ? 'reconnect'
      : e instanceof Fail
        ? e.message
        : e.name === 'TimeoutError'
          ? 'COROS met trop de temps à répondre. Réessaie dans quelques minutes.'
          : 'La réponse de COROS a changé ou est illisible.';
    console.error('coros', e.name, e instanceof Fail ? e.message : String(e.message).slice(0, 200));
    if (e.lost || (mark && !(bg && e.dead))) await env.DB.prepare('UPDATE coros SET error=? WHERE user_id=?').bind(msg, user.id).run();
    throw e instanceof Fail ? e : new Fail(502, msg);
  } finally {
    await env.DB.prepare('UPDATE coros SET busy=0 WHERE user_id=?').bind(user.id).run();
  }
}
/* Vélo, natation, renfo, marche, ski, yoga… */
const OTHERS = [
  104, 105, 200, 201, 202, 203, 204, 205, 299, 300, 301, 400, 401, 402, 500, 501, 502, 503, 700, 701, 800, 801, 802, 900, 901, 902, 903,
  904, 905, 906, 1000, 1002, 1003, 1005, 1006, 1200, 9901, 10000, 10001,
];
/* Ces sports ont des détails utiles : tours, puissance, dénivelé. */
const DETAIL = ['velo', 'natation', 'tri'];
const ymd = d => d.replaceAll('-', '');
/* Lit les sorties entre deux dates, les enregistre, et renvoie les jours où une sortie vient d'apparaître. */
async function pull(env, user, cl, a, b, deep) {
  const { list, total } = R.records(
      await cl.call('querySportRecords', { startDate: ymd(a), endDate: ymd(b), sportTypeCodes: R.RUNS, limit: 200 }),
    ),
    runs = list.filter(x => R.RUNS.includes(x.sport) && x.km > 0 && x.sec > 0),
    had = new Set((await all(env, 'SELECT id FROM activities WHERE user_id=? AND date BETWEEN ? AND ?', user.id, a, b)).map(x => x.id)),
    db = [];
  // Une sortie supprimée chez COROS disparaît ici aussi, si et seulement si la liste reçue est complète.
  if (total < 200 && list.length === total)
    db.push(
      env.DB.prepare(
        `DELETE FROM activities WHERE user_id=? AND source='coros' AND date BETWEEN ? AND ? AND id NOT IN (SELECT value FROM json_each(?))`,
      ).bind(user.id, a, b, JSON.stringify(runs.map(x => x.id))),
    );
  if (runs.length) {
    const J = JSON.stringify(runs),
      v = k => `json_extract(value,'$.${k}')`;
    db.push(
      env.DB.prepare(
        `DELETE FROM activities WHERE user_id=? AND source='fit' AND EXISTS(SELECT 1 FROM json_each(?) WHERE ABS(activities.start-${v('start')})<120)`,
      ).bind(user.id, J),
    );
    db.push(
      env.DB.prepare(
        `INSERT INTO activities SELECT ?,${v('id')},'coros',${['date', 'start', 'sport', 'name', 'km', 'sec', 'hr'].map(v)},0,NULL FROM json_each(?) WHERE true ON CONFLICT DO UPDATE SET laps=CASE WHEN ABS(km-excluded.km)>0.02 THEN NULL ELSE laps END, date=excluded.date, name=excluded.name, km=excluded.km, sec=excluded.sec, hr=excluded.hr`,
      ).bind(user.id, J),
    );
  }
  if (db.length) await env.DB.batch(db);
  // Les autres sports ne doivent jamais empêcher les courses d'arriver. La première fois, on remonte un an.
  try {
    if (deep) a = [a, addDays(b, -365)].sort()[0];
    const o = R.records(await cl.call('querySportRecords', { startDate: ymd(a), endDate: ymd(b), sportTypeCodes: OTHERS, limit: 200 }));
    await keepOthers(
      env,
      user.id,
      'coros',
      a,
      b,
      o.list
        .filter(x => !R.RUNS.includes(x.sport))
        .map(x => ({
          ...x,
          kind: corosKind(x.sport),
          ...(DETAIL.includes(corosKind(x.sport)) ? { meta: { sport: x.sport, ...(x.sport === 201 ? { ht: true } : {}) } } : {}),
        })),
      o.total < 200 && o.list.length === o.total,
    );
  } catch (e) {
    if (e.dead || e.status === 429) throw e;
    console.error('coros autres', String(e.message).slice(0, 120));
  }
  return [...new Set(runs.filter(x => !had.has(x.id)).map(x => x.date))].sort();
}
/* Une séance effacée dans l'appli COROS n'est plus considérée comme envoyée. */
async function verify(env, user, cl, today) {
  const S = await all(env, 'SELECT date, id FROM sent WHERE user_id=? AND date>=? ORDER BY date', user.id, today);
  if (!S.length) return;
  const ids = R.scheduled(await cl.call('queryTrainingSchedule', { startDate: ymd(today), endDate: ymd(S.at(-1).date) }));
  // Au moins un numéro reconnu, ou un calendrier vide : sinon la réponse n'est pas comprise et rien ne change.
  if (!ids || (ids.size && !S.some(s => ids.has(s.id)))) return;
  const gone = S.filter(s => !ids.has(s.id)).map(s => s.id);
  if (gone.length)
    await env.DB.prepare('DELETE FROM sent WHERE user_id=? AND id IN (SELECT value FROM json_each(?))')
      .bind(user.id, JSON.stringify(gone))
      .run();
}
async function health(env, user, cl, today) {
  // Données de forme : facultatives, une absence ne bloque pas le reste.
  const opt = async (n, a) => {
    try {
      return await cl.call(n, a);
    } catch (e) {
      if (e.dead || e.status === 429) throw e;
      return '';
    }
  };
  // La première fois : un an d'historique de forme, et 90 jours de sommeil et de repos. Ensuite, les derniers jours suffisent.
  const old = await env.DB.prepare(`SELECT 1 FROM daily WHERE user_id=? AND date<? AND json_extract(health,'$.thr') IS NOT NULL LIMIT 1`)
      .bind(user.id, addDays(today, -20))
      .first(),
    past = R.evolab(await opt('queryEvoLab', { days: old ? 14 : 365 }));
  const [fit, load, rec, hrv, daily, pr] = [
    await opt('queryEvoLab', {}),
    await opt('queryEvoLab', { section: 'trainingLoad' }),
    await opt('queryEvoLab', { section: 'recovery' }),
    await opt('querySleepHrv', { days: 7 }),
    await opt('queryDailyHealthData', old ? { days: 7 } : { startDate: ymd(addDays(today, -89)), endDate: ymd(today) }),
    await opt('queryPersonalRecords', { sport: 'run' }),
  ];
  const days = R.daily(past, { load, hrv, health: daily, recovery: rec }, today),
    f = fit ? { ...R.fitness(fit), prs: R.prs(pr) } : null;
  // Le résumé de COROS omet parfois la FC ou l'allure au seuil : l'historique, lui, les donne.
  if (f)
    for (const [k, h] of [
      ['lthr', 'lthr'],
      ['threshold', 'thr'],
    ])
      f[k] ||=
        Object.keys(past)
          .sort()
          .map(d => past[d][h])
          .filter(Boolean)
          .at(-1) ||
        (
          await env.DB.prepare(
            `SELECT json_extract(health,'$.${h}') v FROM daily WHERE user_id=? AND date>=? AND json_extract(health,'$.${h}')>0 ORDER BY date DESC LIMIT 1`,
          )
            .bind(user.id, addDays(today, -120))
            .first()
        )?.v ||
        null;
  if (f?.vo2max)
    Object.assign((days[today] ||= {}), {
      vo2: f.vo2max,
      ...(f.threshold && { thr: f.threshold }),
      ...(f.lthr && { lthr: f.lthr }),
      p5: f.p5,
      p10: f.p10,
      semi: f.semi,
      marathon: f.marathon,
    });
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO daily(user_id,date,health) SELECT ?,key,value FROM json_each(?) WHERE true ON CONFLICT DO UPDATE SET health=json_patch(COALESCE(health,'{}'),excluded.health)`,
    ).bind(user.id, JSON.stringify(days)),
    ...(f
      ? [env.DB.prepare(`UPDATE users SET profile=json_set(profile,'$.coros',json(?)) WHERE id=?`).bind(JSON.stringify(f), user.id)]
      : []),
  ]);
}
export const sync = (env, user, today) =>
  session(env, user, async (cl, c) => {
    if (now() - c.synced < 60) return { skipped: true };
    const windows = c.full
      ? [[addDays(today, -Math.min(90, Math.ceil((now() - c.synced) / 86400) + 4)), today]]
      : [0, 1, 2, 3].map(i => [addDays(today, -91 * (i + 1) + 1), addDays(today, -91 * i)]);
    const added = [];
    // full : 1 si les courses ont été relues en entier, 2 si les autres sports l'ont été aussi.
    for (const [a, b] of windows) added.push(...(await pull(env, user, cl, a, b, c.full < 2 && b === today)));
    await health(env, user, cl, today);
    try {
      await verify(env, user, cl, today);
    } catch (e) {
      if (e.dead || e.status === 429) throw e;
    }
    await env.DB.prepare('UPDATE coros SET synced=?, full=2 WHERE user_id=?').bind(now(), user.id).run();
    return { ok: true, added: c.full ? added : [] };
  });
/* Passage léger, pour l'arrière-plan : une seule demande quand il n'y a rien de neuf. */
export const poll = (env, user, today, wantHealth) =>
  session(
    env,
    user,
    async (cl, c) => {
      if (!c.full) return { added: [] };
      const added = await pull(env, user, cl, addDays(today, -Math.min(30, Math.ceil((now() - c.synced) / 86400) + 3)), today);
      if (added.length || wantHealth) {
        await health(env, user, cl, today);
        await env.DB.prepare('UPDATE coros SET synced=? WHERE user_id=?').bind(now(), user.id).run();
      }
      return { added };
    },
    true,
    true,
  );
/* Détails des sorties récentes, par petits paquets : d'abord les tours, puis la météo et la récupération. */
export const lapsStep = (env, user, today, bg) =>
  session(
    env,
    user,
    async cl => {
      const L = await all(
        env,
        `SELECT id, sport FROM activities WHERE user_id=? AND source='coros' AND laps IS NULL AND date>=? ORDER BY date DESC LIMIT 9`,
        user.id,
        addDays(today, -90),
      );
      for (const a of L.slice(0, 8)) {
        let x;
        try {
          x = R.laps(await cl.call('queryActivityLapData', { labelId: a.id, sportType: a.sport }));
        } catch (e) {
          if (e.dead || e.status === 429) throw e;
          x = { laps: [], hrmax: 0 };
        }
        await env.DB.prepare('UPDATE activities SET laps=?, hrmax=? WHERE user_id=? AND id=?')
          .bind(JSON.stringify(x.laps), x.hrmax, user.id, a.id)
          .run();
      }
      const room = L.length > 4 ? 0 : 4 - Math.ceil(L.length / 2),
        D = await all(
          env,
          `SELECT a.id, a.sport FROM activities a LEFT JOIN runmeta m ON m.user_id=a.user_id AND m.id=a.id WHERE a.user_id=? AND a.source='coros' AND a.date>=? AND json_extract(m.data,'$.at') IS NULL ORDER BY a.date DESC LIMIT 6`,
          user.id,
          addDays(today, -21),
        );
      for (const a of D.slice(0, room)) {
        const get = async n => {
          try {
            return await cl.call(n, { labelId: a.id, sportType: a.sport });
          } catch (e) {
            if (e.dead || e.status === 429) throw e;
            return '';
          }
        };
        const m = R.details(await get('queryActivityDetail'), await get('queryActivitySummary'));
        await env.DB.prepare('INSERT INTO runmeta VALUES(?,?,?) ON CONFLICT DO UPDATE SET data=json_patch(data,excluded.data)')
          .bind(user.id, a.id, JSON.stringify({ ...m, at: now() }))
          .run();
      }
      if (L.length > 8 || D.length > room) return { more: true };
      // Les courses d'abord, puis le vélo et la natation.
      return { more: await crossStep(env, user, cl, today) };
    },
    false,
    bg,
  );
/* Détails du vélo, de la natation et des triathlons, les plus récents d'abord. Vrai s'il en reste. */
async function crossStep(env, user, cl, today) {
  const L = await all(
    env,
    `SELECT o.id, json_extract(m.data,'$.sport') sport FROM others o JOIN othermeta m ON m.user_id=o.user_id AND m.id=o.id WHERE o.user_id=? AND o.source='coros' AND o.kind IN ('velo','natation','tri') AND o.date>=? AND json_extract(m.data,'$.at') IS NULL AND json_extract(m.data,'$.sport') IS NOT NULL ORDER BY o.date DESC LIMIT 4`,
    user.id,
    addDays(today, -365),
  );
  for (const a of L.slice(0, 3)) {
    let m = {};
    try {
      const [t, s] = [
        await cl.call('queryActivityLapData', { labelId: a.id, sportType: a.sport }),
        await cl.call('queryActivitySummary', { labelId: a.id, sportType: a.sport }),
      ];
      m = R.cross(t, s);
    } catch (e) {
      if (e.dead || e.status === 429) throw e;
    }
    await env.DB.prepare('UPDATE othermeta SET data=json_patch(data,?) WHERE user_id=? AND id=?')
      .bind(JSON.stringify({ ...m, at: now() }), user.id, a.id)
      .run();
  }
  return L.length > 3;
}
/* Dépose une séance dans COROS. Déjà envoyée, elle est mise à jour. Un envoi dont la séance a changé de jour est réutilisé : jamais de doublon. */
/* Fichier .FIT d'une sortie : COROS donne une adresse temporaire, lue seulement si elle est chez COROS. */
export async function original(env, user, a) {
  const txt = await session(env, user, cl => cl.call('queryActivityFitFileDownloadUrls', { labelId: a.id, sportType: a.sport }), false),
    url = txt.match(/https?:\/\/[^\s"'<>]+\.fit[^\s"'<>]*/i)?.[0];
  if (!url) return null;
  const u = new URL(url);
  if (
    !(u.protocol === 'https:' && /(^|\.)coros\.com$/.test(u.hostname)) &&
    !(env.COROS_TEST_URL && u.origin === new URL(env.COROS_TEST_URL).origin)
  )
    throw new Fail(502, 'COROS a donné une adresse de fichier inattendue.');
  const r = await fetch(url, { redirect: 'manual', signal: timeout(30000) }).catch(() => null);
  if (!r?.ok) throw new Fail(502, 'Le fichier de cette sortie n’a pas pu être lu chez COROS. Réessaie plus tard.');
  return r.body;
}
export const push = (env, user, w, today) =>
  session(
    env,
    user,
    async cl => {
      const n = diffDays(today, w.date);
      if (n < 0 || n > 90) throw new Fail(400, "COROS n'accepte que les séances d'aujourd'hui à 90 jours.");
      if (w.watch)
        throw new Fail(
          409,
          "Le dernier envoi est resté sans réponse. Vérifie dans l'app COROS si la séance y est, puis choisis « Oublier l'envoi » pour recommencer.",
        );
      const data = JSON.parse(w.data);
      if (data.sport === 'natation') throw new Fail(400, 'COROS n’accepte pas les séances de natation venues d’une autre appli.');
      const lv = data.sport === 'velo' ? await levels(env, user, today) : null,
        course = lv ? toBike(data, lv) : toCoros(data),
        date = ymd(w.date),
        put = async (tool, args) => {
          try {
            return await cl.call(tool, args, 40000);
          } catch (e) {
            if (e instanceof Fail) throw e;
            await env.DB.prepare('UPDATE workouts SET watch=? WHERE id=? AND user_id=?')
              .bind(JSON.stringify({ unsure: true, date: w.date }), w.id, user.id)
              .run();
            throw new Fail(504, "COROS n'a pas confirmé l'envoi. Vérifie dans l'app COROS avant de recommencer.");
          }
        };
      let slot = await env.DB.prepare(
          `SELECT * FROM sent s WHERE user_id=?1 AND date=?2 AND (wid=?3 OR NOT EXISTS(SELECT 1 FROM workouts x JOIN plans p ON p.id=x.plan_id WHERE x.id=s.wid AND x.date=s.date AND x.user_id=?1 AND p.active=1)) ORDER BY wid<>?3 LIMIT 1`,
        )
          .bind(user.id, w.date, w.id)
          .first(),
        text;
      if (slot)
        try {
          text = await put('updateScheduledWorkout', { date, idInPlan: slot.id, course });
        } catch (e) {
          if (!e.gone) throw e;
          await env.DB.prepare('DELETE FROM sent WHERE user_id=? AND date=? AND id=?').bind(user.id, w.date, slot.id).run();
          slot = null; // effacée côté COROS : on la recrée
        }
      if (!slot) text = await put('createScheduledWorkout', { date, course });
      // La réponse peut aussi citer les autres séances du jour : on écarte celles déjà connues.
      const known = new Set(
          (await all(env, 'SELECT id FROM sent WHERE user_id=? AND date=? AND wid<>?', user.id, w.date, w.id)).map(x => x.id),
        ),
        id = [...text.matchAll(/idInPlan\W{0,6}(\d+)/gi)].map(m => m[1]).find(x => x === slot?.id || !known.has(x)) || slot?.id;
      if (!id) throw new Fail(502, "COROS a répondu sans confirmer l'envoi. Vérifie dans l'app COROS avant de recommencer.");
      if (slot && slot.id !== id)
        await env.DB.prepare('DELETE FROM sent WHERE user_id=? AND date=? AND id=?').bind(user.id, w.date, slot.id).run();
      await env.DB.prepare('INSERT OR REPLACE INTO sent VALUES(?,?,?,?,?,?,?)')
        .bind(user.id, w.date, id, w.id, data.title, sigOf(data, lv), now())
        .run();
      return { ok: true, replaced: !!slot };
    },
    false,
  );
/* Ajoute un tracé GPX aux itinéraires COROS. L'appli COROS l'affiche quelques minutes plus tard. */
export const pushRoute = (env, user, name, file, xml) =>
  session(
    env,
    user,
    cl => cl.call('uploadRouteFile', { fileName: file, fileContent: xml, routeName: name.slice(0, 95), routeType: 2 }, 40000),
    false,
  );
