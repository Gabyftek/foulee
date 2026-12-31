// Liaison Intervals.icu : un seul compte pour les montres Huawei, Suunto, Polar, Amazfit, Wahoo…
// Foulée y lit les sorties et la récupération, et n'écrit dans le calendrier que ses propres séances.
import { Fail, seal, open, rand, sha, now, all, isDate } from './util.js';
import { keepOthers, levels } from './others.js';
import { sigOf } from './state.js';
import { toIcu, typeOf } from './icutext.js';
import { parseFit } from '../public/lib/fit.js';
import { addDays, diffDays } from '../public/lib/plan.js';

const HOME = 'https://intervals.icu',
  SCOPE = 'ACTIVITY:READ,WELLNESS:READ,CALENDAR:WRITE',
  ME = '/api/v1/athlete/0';
const base = env => env.INTERVALS_TEST_URL || HOME;
/* Tant que l'appli n'est pas déclarée chez Intervals.icu, la liaison n'est proposée à personne. */
export const ready = env => !!(env.INTERVALS_ID && env.INTERVALS_SECRET);
const down = () => new Fail(502, 'Intervals.icu ne répond pas. Réessaie dans quelques minutes.');
const go = (url, init = {}, ms = 25000) =>
  fetch(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(ms) }).catch(() => {
    throw down();
  });
const dead = () => {
  const e = new Fail(409, 'Intervals.icu a retiré l’accès de Foulée. Relie de nouveau ton compte.');
  e.dead = true;
  return e;
};

/* ---------- Connexion ---------- */
export async function connect(env, user, origin) {
  if (!ready(env)) throw new Fail(400, 'Cette liaison n’est pas encore ouverte. Demande à la personne qui gère Foulée.');
  const state = rand(),
    verifier = rand(48),
    redirect = origin + '/api/icu/callback';
  await env.DB.prepare('INSERT INTO oauth VALUES(?,?,?,?)')
    .bind(await sha(state), user.id, await seal(env, JSON.stringify({ icu: verifier, redirect })), now() + 900)
    .run();
  return `${base(env)}/oauth/authorize?${new URLSearchParams({
    client_id: env.INTERVALS_ID,
    redirect_uri: redirect,
    scope: SCOPE,
    state,
    code_challenge: await sha(verifier),
    code_challenge_method: 'S256',
  })}`;
}
export async function callback(env, user, q) {
  const row = await env.DB.prepare('DELETE FROM oauth WHERE id=? AND user_id=? AND expires>? RETURNING data')
      .bind(await sha(q.get('state') || ''), user.id, now())
      .first(),
    o = row && JSON.parse(await open(env, row.data));
  if (!o?.icu) throw new Fail(400, 'Cette demande de connexion a expiré.');
  if (!q.get('code')) throw new Fail(400, 'Connexion à Intervals.icu annulée.');
  const r = await go(base(env) + '/api/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({
        client_id: env.INTERVALS_ID,
        client_secret: env.INTERVALS_SECRET,
        code: q.get('code'),
        redirect_uri: o.redirect,
        code_verifier: o.icu,
      }),
    }),
    j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Fail(502, 'Intervals.icu a refusé la connexion.');
  if (j.scope && !/ACTIVITY/.test(j.scope)) throw new Fail(400, 'Foulée a besoin de lire tes activités. Recommence en laissant ce droit.');
  await env.DB.prepare(
    `INSERT INTO icu(user_id,data,accepted) VALUES(?1,?2,?3) ON CONFLICT DO UPDATE SET data=?2, accepted=?3, error=NULL, busy=0`,
  )
    .bind(user.id, await seal(env, JSON.stringify({ a: j.access_token, scope: j.scope || SCOPE })), now())
    .run();
  // Les envois notés avant concernaient une autre liaison.
  await env.DB.prepare('DELETE FROM sent WHERE user_id=?').bind(user.id).run();
}
/* Retire du calendrier les séances que Foulée y avait mises, puis rend l'accès. */
export async function disconnect(env, user) {
  const c = await env.DB.prepare('DELETE FROM icu WHERE user_id=? RETURNING data').bind(user.id).first();
  if (!c) return;
  const L = await all(env, `SELECT DISTINCT wid FROM sent WHERE user_id=? AND date>=date('now')`, user.id);
  await env.DB.prepare('DELETE FROM sent WHERE user_id=?').bind(user.id).run();
  try {
    const cl = new Client(env, JSON.parse(await open(env, c.data)));
    if (L.length)
      await cl.call(
        ME + '/events/bulk-delete',
        null,
        'PUT',
        L.map(x => ({ external_id: x.wid })),
      );
    await cl.call('/api/v1/disconnect-app', null, 'DELETE');
  } catch (e) {
    console.error('icu fin', e.message);
  }
}

/* ---------- Demandes ---------- */
class Client {
  constructor(env, secret) {
    Object.assign(this, { env, secret });
  }
  /* null : rien à cette adresse. */
  async call(path, query, method = 'GET', body, binary) {
    const url = new URL(path, base(this.env));
    for (const [k, v] of Object.entries(query || {})) url.searchParams.set(k, String(v));
    const r = await go(url.href, {
      method,
      headers: {
        Authorization: 'Bearer ' + this.secret.a,
        Accept: binary ? '*/*' : 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (r.status === 401) throw dead();
    if (r.status === 403)
      throw Object.assign(new Fail(403, 'Intervals.icu refuse cette demande : il manque un droit à Foulée.'), { right: true });
    if (r.status === 404 || r.status === 204) return null;
    if (r.status === 429) throw new Fail(429, 'Intervals.icu limite les demandes pour le moment. Réessaie plus tard.');
    if (!r.ok) throw new Fail(502, `Intervals.icu ne répond pas correctement (${r.status}).`);
    if (binary) return r.arrayBuffer();
    const t = await r.text();
    try {
      return t ? JSON.parse(t) : null;
    } catch {
      throw new Fail(502, 'La réponse d’Intervals.icu a changé ou est illisible.');
    }
  }
}
/* Verrou par personne : une seule synchronisation à la fois. */
async function session(env, user, fn, mark = true) {
  let c, t;
  for (let i = 0; i < 8 && !c; i++) {
    if (i) await new Promise(r => setTimeout(r, 1200));
    t = now();
    c = await env.DB.prepare('UPDATE icu SET busy=? WHERE user_id=? AND busy<? RETURNING *')
      .bind(t + 120, user.id, t)
      .first();
    if (!c && !(await env.DB.prepare('SELECT 1 FROM icu WHERE user_id=?').bind(user.id).first()))
      throw new Fail(409, "Relie d'abord ton compte Intervals.icu.");
  }
  if (!c) throw new Fail(409, 'Une synchronisation est déjà en cours. Réessaie dans un instant.');
  try {
    const r = await fn(new Client(env, JSON.parse(await open(env, c.data))), c);
    if (mark) await env.DB.prepare('UPDATE icu SET error=NULL WHERE user_id=?').bind(user.id).run();
    return r;
  } catch (e) {
    const msg = e.dead ? 'reconnect' : e instanceof Fail ? e.message : 'La réponse d’Intervals.icu a changé ou est illisible.';
    console.error('icu', e.name, e instanceof Fail ? e.message : String(e.message).slice(0, 200));
    if (mark || e.dead) await env.DB.prepare('UPDATE icu SET error=? WHERE user_id=?').bind(msg, user.id).run();
    throw e instanceof Fail ? e : new Fail(502, msg);
  } finally {
    await env.DB.prepare('UPDATE icu SET busy=0 WHERE user_id=?').bind(user.id).run();
  }
}

/* ---------- Sorties ---------- */
const round = (v, k = 1) => (v > 0 ? Math.round(v * k) / k : 0);
const some = o => Object.fromEntries(Object.entries(o).filter(e => e[1]));
export const kindOf = t =>
  /Run$|^Treadmill/.test(t)
    ? 'course'
    : /Ride$|Handcycle|Velomobile|Cyclocross/.test(t)
      ? 'velo'
      : /Swim$/.test(t)
        ? 'natation'
        : /WeightTraining|Crossfit|HighIntensity|RockClimbing/.test(t)
          ? 'renfo'
          : t === 'Walk'
            ? 'marche'
            : /Hike|Snowshoe/.test(t)
              ? 'rando'
              : /Ski|Snowboard/.test(t)
                ? 'ski'
                : /Yoga|Pilates/.test(t)
                  ? 'yoga'
                  : 'autre';
export function activity(x) {
  const t = String(x.type || ''),
    kind = kindOf(t),
    inside = !!x.trainer || /Virtual|Treadmill/.test(t),
    cad = x.average_cadence > 0 ? x.average_cadence : 0,
    np = round(x.weighted_average_watts || x.icu_weighted_avg_watts);
  return {
    id: 'icu-' + x.id,
    kind,
    date: String(x.start_date_local).slice(0, 10),
    start: Math.floor(Date.parse(x.start_date) / 1000) || 0,
    sport: inside ? 101 : /Trail/.test(t) ? 102 : /Track/.test(t) ? 103 : 100,
    name: String(x.name || 'Séance').slice(0, 120),
    km: +((x.distance || 0) / 1000).toFixed(3),
    sec: Math.round(x.moving_time || x.elapsed_time || 0),
    hr: Math.round(x.average_heartrate || 0),
    hrmax: Math.round(x.max_heartrate || 0),
    meta:
      kind === 'course'
        ? // La cadence peut arriver pour un seul pied.
          some({ cad: round(cad && cad < 120 ? cad * 2 : cad), pw: round(x.average_watts), load: round(x.icu_training_load) })
        : kind === 'velo' || kind === 'natation'
          ? {
              ...some({
                hrmax: round(x.max_heartrate),
                up: round(x.total_elevation_gain),
                load: round(x.icu_training_load),
                ...(kind === 'velo' ? { pw: round(x.average_watts), np, ftp: np ? round(x.icu_ftp) : 0, cad: round(cad), ht: inside } : {}),
              }),
              at: 1,
            }
          : {},
  };
}
const FIELDS =
  'id,type,name,start_date,start_date_local,distance,moving_time,elapsed_time,average_heartrate,max_heartrate,average_cadence,average_watts,weighted_average_watts,icu_weighted_avg_watts,icu_ftp,icu_training_load,total_elevation_gain,trainer,source';
const fair = r => /^icu-\w{1,40}$/.test(r.id) && isDate(r.date) && r.start > 0 && r.sec > 0 && r.sec < 4e5;
/* Lit les sorties entre deux dates, les enregistre, et rend les jours où une sortie vient d'apparaître. */
async function pull(env, user, cl, a, b) {
  const raw = [];
  for (let to = b; to >= a; to = addDays(to, -92)) {
    const from = [a, addDays(to, -91)].sort()[1],
      page = await cl.call(ME + '/activities', { oldest: from, newest: to + 'T23:59:59', fields: FIELDS });
    if (page && !Array.isArray(page)) throw new Fail(502, 'La réponse d’Intervals.icu a changé ou est illisible.');
    raw.push(...(page || []));
  }
  // Les activités venues de Strava arrivent vides : Strava interdit de les transmettre.
  const list = raw
      .filter(x => x && x.start_date_local && x.type)
      .map(activity)
      .filter(fair),
    runs = list.filter(r => r.kind === 'course' && r.km > 0 && r.km < 500),
    J = JSON.stringify(runs),
    v = k => `json_extract(value,'$.${k}')`,
    had = new Set(
      (
        await all(
          env,
          'SELECT id FROM activities WHERE user_id=?1 AND date BETWEEN ?2 AND ?3 UNION SELECT id FROM others WHERE user_id=?1 AND date BETWEEN ?2 AND ?3',
          user.id,
          a,
          b,
        )
      ).map(x => x.id),
    );
  await env.DB.batch([
    env.DB.prepare(
      `DELETE FROM activities WHERE user_id=? AND source='icu' AND date BETWEEN ? AND ? AND id NOT IN (SELECT ${v('id')} FROM json_each(?))`,
    ).bind(user.id, a, b, J),
    // La même sortie déjà importée par fichier laisse la place.
    env.DB.prepare(
      `DELETE FROM activities WHERE user_id=? AND source='fit' AND EXISTS(SELECT 1 FROM json_each(?) WHERE ABS(activities.start-${v('start')})<120)`,
    ).bind(user.id, J),
    env.DB.prepare(
      `INSERT INTO activities SELECT ?,${v('id')},'icu',${['date', 'start', 'sport', 'name', 'km', 'sec', 'hr', 'hrmax'].map(v)},NULL FROM json_each(?) WHERE true ON CONFLICT DO UPDATE SET laps=CASE WHEN ABS(km-excluded.km)>0.02 THEN NULL ELSE laps END, date=excluded.date, name=excluded.name, km=excluded.km, sec=excluded.sec, hr=excluded.hr, hrmax=excluded.hrmax`,
    ).bind(user.id, J),
    env.DB.prepare(
      `INSERT INTO runmeta SELECT ?,${v('id')},${v('meta')} FROM json_each(?) WHERE ${v('meta')}<>'{}' ON CONFLICT DO UPDATE SET data=json_patch(data,excluded.data)`,
    ).bind(user.id, J),
  ]);
  const others = list.filter(x => x.kind !== 'course');
  await keepOthers(env, user.id, 'icu', a, b, others, others.length <= 400);
  return [
    ...new Set([...runs, ...others.filter(x => x.kind === 'velo' || x.kind === 'natation')].filter(x => !had.has(x.id)).map(x => x.date)),
  ].sort();
}
/* Sommeil, VFC, fréquence de repos et VO2max. Chaque donnée est facultative. */
export function healthDays(L) {
  const out = {};
  for (const w of Array.isArray(L) ? L : []) {
    const o = some({
      rhr: round(w?.restingHR),
      hrv: round(w?.hrv),
      sleepMin: w?.sleepSecs > 0 ? Math.round(w.sleepSecs / 60) : 0,
      vo2: round(w?.vo2max, 10),
    });
    if (isDate(w?.id) && Object.keys(o).length) out[w.id] = o;
  }
  return out;
}
async function health(env, user, cl, today, span) {
  let L;
  try {
    L = await cl.call(ME + '/wellness', { oldest: addDays(today, 1 - span), newest: today });
  } catch (e) {
    if (e.dead || e.status === 429) throw e;
    return; // droit retiré ou panne : les sorties passent quand même
  }
  const days = healthDays(L),
    vo2max = Object.keys(days)
      .sort()
      .map(d => days[d].vo2)
      .filter(Boolean)
      .at(-1);
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO daily(user_id,date,health) SELECT ?,key,value FROM json_each(?) WHERE true ON CONFLICT DO UPDATE SET health=json_patch(COALESCE(health,'{}'),excluded.health)`,
    ).bind(user.id, JSON.stringify(days)),
    ...(vo2max
      ? [
          env.DB.prepare(
            `UPDATE users SET profile=json_set(profile,'$.icu',json_patch(COALESCE(json_extract(profile,'$.icu'),'{}'),?)) WHERE id=?`,
          ).bind(JSON.stringify({ vo2max }), user.id),
        ]
      : []),
  ]);
}
const done = (env, user) => env.DB.prepare('UPDATE icu SET synced=?, full=1 WHERE user_id=?').bind(now(), user.id).run();
export const sync = (env, user, today) =>
  session(env, user, async (cl, c) => {
    if (now() - c.synced < 60) return { skipped: true };
    const back = c.full ? Math.min(90, Math.ceil((now() - c.synced) / 86400) + 4) : 364,
      added = await pull(env, user, cl, addDays(today, -back), today);
    await health(env, user, cl, today, c.full ? 7 : 60);
    await done(env, user);
    return { ok: true, added: c.full ? added : [] };
  });
/* Passage léger, pour l'arrière-plan. */
export const poll = (env, user, today, wantHealth) =>
  session(env, user, async (cl, c) => {
    if (!c.full) return { added: [] };
    const added = await pull(env, user, cl, addDays(today, -Math.min(30, Math.ceil((now() - c.synced) / 86400) + 3)), today);
    if (added.length || wantHealth) {
      await health(env, user, cl, today, 7);
      await done(env, user);
    }
    return { added };
  });
/* Fichier .FIT fabriqué par Intervals.icu : tours, fréquence cardiaque et positions. Il peut arriver compressé. */
async function fit(cl, id) {
  const buf = await cl.call(`/api/v1/activity/${encodeURIComponent(String(id).slice(4))}/fit-file`, null, 'GET', null, true),
    b = buf && new Uint8Array(buf);
  return b?.[0] === 0x1f && b[1] === 0x8b
    ? new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    : buf;
}
export const original = (env, user, id) => session(env, user, cl => fit(cl, id), false);
/* Les tours viennent de ce fichier, un par appel pour rester dans le temps de calcul permis. */
export const lapsStep = (env, user, today) =>
  session(
    env,
    user,
    async cl => {
      const L = await all(
        env,
        `SELECT id FROM activities WHERE user_id=? AND source='icu' AND laps IS NULL AND date>=? ORDER BY date DESC LIMIT 2`,
        user.id,
        addDays(today, -90),
      );
      if (L.length) {
        let laps = [];
        try {
          const f = await fit(cl, L[0].id);
          if (f) laps = parseFit(f).laps.slice(0, 500);
        } catch (e) {
          if (e.dead || e.status === 429 || e.status === 502) throw e;
          console.error('icu fit', String(e.message).slice(0, 100));
        }
        await env.DB.prepare('UPDATE activities SET laps=? WHERE user_id=? AND id=?').bind(JSON.stringify(laps), user.id, L[0].id).run();
      }
      return { more: L.length > 1 };
    },
    false,
  );

/* ---------- Séances prévues ---------- */
const calendar = cl => {
  if (!/CALENDAR:WRITE/.test(cl.secret.scope))
    throw new Fail(
      403,
      'Foulée n’a pas le droit d’écrire dans ton calendrier Intervals.icu. Relie de nouveau ton compte en laissant ce droit.',
    );
};
/* Dépose une séance. external_id est le numéro de la séance ici : renvoyée ou déplacée, elle est remplacée, jamais doublée. */
export const push = (env, user, w, today, ePace) =>
  session(
    env,
    user,
    async cl => {
      calendar(cl);
      const n = diffDays(today, w.date),
        d = JSON.parse(w.data);
      if (n < 0 || n > 90) throw new Fail(400, 'Seules les séances d’aujourd’hui à 90 jours peuvent être envoyées.');
      if (d.sport === 'natation') throw new Fail(400, 'Les séances de natation ne sont pas envoyées vers la montre.');
      if (d.skipped) throw new Fail(400, 'Cette séance est annulée.');
      const lv = d.sport === 'velo' ? await levels(env, user, today) : null,
        e = +ePace >= 150 && +ePace <= 900 ? Math.round(+ePace) : 330,
        r = await cl.call(ME + '/events/bulk', { upsert: true }, 'POST', [
          {
            category: 'WORKOUT',
            start_date_local: w.date + 'T00:00:00',
            type: typeOf(d),
            name: d.title.slice(0, 100),
            description: toIcu(d, { ePace: e, lv }),
            external_id: w.id,
          },
        ]);
      if (!Array.isArray(r) || !r.length) throw new Fail(502, 'Intervals.icu n’a pas confirmé l’envoi. Réessaie dans un instant.');
      await env.DB.batch([
        env.DB.prepare('DELETE FROM sent WHERE user_id=? AND wid=?').bind(user.id, w.id),
        env.DB.prepare('INSERT OR REPLACE INTO sent VALUES(?,?,?,?,?,?,?)').bind(user.id, w.date, w.id, w.id, d.title, sigOf(d, lv), now()),
      ]);
      return { ok: true };
    },
    false,
  );
/* Une séance supprimée ou annulée ici quitte aussi le calendrier, pour que la montre ne la propose plus. */
export const tidy = (env, user, today) =>
  session(
    env,
    user,
    async cl => {
      const L = await all(
        env,
        `SELECT s.wid FROM sent s WHERE s.user_id=?1 AND s.date>=?2 AND NOT EXISTS(SELECT 1 FROM workouts x JOIN plans p ON p.id=x.plan_id WHERE x.id=s.wid AND x.user_id=?1 AND p.active=1 AND COALESCE(json_extract(x.data,'$.skipped'),0)=0) LIMIT 200`,
        user.id,
        today,
      );
      if (!L.length) return { removed: 0 };
      calendar(cl);
      await cl.call(
        ME + '/events/bulk-delete',
        null,
        'PUT',
        L.map(x => ({ external_id: x.wid })),
      );
      await env.DB.prepare('DELETE FROM sent WHERE user_id=? AND wid IN (SELECT value FROM json_each(?))')
        .bind(user.id, JSON.stringify(L.map(x => x.wid)))
        .run();
      return { removed: L.length };
    },
    false,
  );
