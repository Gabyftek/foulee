// Liaison Garmin par l'API personnelle : chaque personne colle sa propre clé, en lecture seule.
// Points d'accès : ceux de l'API « Garmin Connect Personal ». Elle ne permet pas d'écrire dans la montre.
import { keepOthers } from './others.js';
import { garminKind } from '../public/lib/gym.js';
import { Fail, seal, open, now, isDate, all } from './util.js';
import { parseFit, readFiles } from '../public/lib/fit.js';
import { addDays } from '../public/lib/plan.js';

const HOME = 'https://personal.connectapi.garmin.com',
  TOKEN = '/personalapitoken-service/personal-api/personal-api-key/token';
const base = env => env.GARMIN_TEST_URL || HOME;
const timeout = ms => AbortSignal.timeout(ms);

/* La clé et le jeton ne partent que vers Garmin (ou vers le faux serveur des tests). */
function trusted(env, u) {
  const x = new URL(u);
  return env.GARMIN_TEST_URL
    ? x.origin === new URL(env.GARMIN_TEST_URL).origin
    : x.protocol === 'https:' && x.hostname.endsWith('.garmin.com');
}
async function request(env, url, init) {
  for (let i = 0; i < 4; i++) {
    let r;
    try {
      r = await fetch(url, { ...init, redirect: 'manual', signal: timeout(25000) });
    } catch {
      throw new Fail(502, 'Garmin ne répond pas. Réessaie dans quelques minutes.');
    }
    if (![301, 302, 303, 307, 308].includes(r.status)) return r;
    url = new URL(r.headers.get('Location'), url).href;
    if (!trusted(env, url)) break;
  }
  throw new Fail(502, 'Garmin a renvoyé une adresse inattendue.');
}
const dead = () => {
  const e = new Fail(409, 'Garmin refuse cette clé : elle a peut-être expiré ou été supprimée.');
  e.dead = true;
  return e;
};
const refused = status =>
  status === 429
    ? new Fail(429, 'Garmin limite les demandes pour le moment. Réessaie plus tard.')
    : new Fail(502, `Garmin ne répond pas correctement (${status}).`);

/* La clé s'échange contre un jeton valable au plus 24 heures. */
async function exchange(env, key) {
  const r = await request(env, base(env) + TOKEN, { method: 'POST', headers: { Authorization: 'ApiKey ' + key, Accept: '*/*' } });
  if (r.status === 401 || r.status === 403) throw dead();
  if (!r.ok) throw refused(r.status);
  const raw = (await r.text()).trim();
  let a = raw.replace(/^"|"$/g, ''),
    e;
  if (raw.startsWith('{'))
    try {
      const j = JSON.parse(raw);
      a = j.access_token || j.accessToken || j.token;
    } catch {
      a = '';
    }
  if (!a) throw new Fail(502, 'Garmin a renvoyé une réponse illisible.');
  try {
    e = JSON.parse(atob(a.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp;
  } catch {}
  return { a, e: e || now() + 3600 };
}

export async function connect(env, user, key) {
  key = String(key || '').trim();
  if (!/^[\x21-\x7e]{8,4000}$/.test(key))
    throw new Fail(400, 'Cette clé est illisible. Colle-la en entier, sans espace ni retour à la ligne.');
  let t;
  try {
    t = await exchange(env, key);
  } catch (e) {
    throw e.dead ? new Fail(400, 'Garmin refuse cette clé. Vérifie que tu l’as copiée en entier et qu’elle n’a pas expiré.') : e;
  }
  await env.DB.prepare(
    `INSERT INTO garmin(user_id,data,accepted) VALUES(?1,?2,?3) ON CONFLICT DO UPDATE SET data=?2, accepted=?3, error=NULL, busy=0`,
  )
    .bind(user.id, await seal(env, JSON.stringify({ k: key, ...t })), now())
    .run();
}
export const disconnect = (env, user) => env.DB.prepare('DELETE FROM garmin WHERE user_id=?').bind(user.id).run();

class Client {
  constructor(env, uid, secret) {
    Object.assign(this, { env, uid, secret });
  }
  async renew() {
    this.secret = { k: this.secret.k, ...(await exchange(this.env, this.secret.k)) };
    await this.env.DB.prepare('UPDATE garmin SET data=? WHERE user_id=?')
      .bind(await seal(this.env, JSON.stringify(this.secret)), this.uid)
      .run();
  }
  /* null : Garmin n'a rien pour cette demande. */
  async get(path, query, binary) {
    const url = new URL(path, base(this.env));
    for (const [k, v] of Object.entries(query || {})) url.searchParams.set(k, String(v));
    const send = () =>
      request(this.env, url.href, { headers: { Authorization: 'Bearer ' + this.secret.a, Accept: binary ? '*/*' : 'application/json' } });
    if (!(this.secret.e - now() > 600)) await this.renew();
    let r = await send();
    if (r.status === 401) {
      await this.renew();
      r = await send();
      if (r.status === 401) throw dead();
    }
    if (r.status === 204 || r.status === 404) return null;
    if (!r.ok) throw refused(r.status);
    if (binary) return r.arrayBuffer();
    const text = await r.text();
    try {
      return text ? JSON.parse(text) : null;
    } catch {
      throw new Fail(502, 'La réponse de Garmin a changé ou est illisible.');
    }
  }
}
/* Verrou par personne : une seule synchronisation à la fois. */
async function session(env, user, fn, mark = true) {
  let c, t;
  for (let i = 0; i < 8 && !c; i++) {
    if (i) await new Promise(r => setTimeout(r, 1200));
    t = now();
    c = await env.DB.prepare('UPDATE garmin SET busy=? WHERE user_id=? AND busy<? RETURNING *')
      .bind(t + 120, user.id, t)
      .first();
    if (!c && !i && !(await env.DB.prepare('SELECT 1 FROM garmin WHERE user_id=?').bind(user.id).first())) break;
  }
  if (!c) {
    if (await env.DB.prepare('SELECT 1 FROM garmin WHERE user_id=?').bind(user.id).first())
      throw new Fail(409, 'Une synchronisation est déjà en cours. Réessaie dans un instant.');
    throw new Fail(409, "Connecte d'abord ton compte Garmin.");
  }
  try {
    const r = await fn(new Client(env, user.id, JSON.parse(await open(env, c.data))), c);
    if (mark) await env.DB.prepare('UPDATE garmin SET error=NULL WHERE user_id=?').bind(user.id).run();
    return r;
  } catch (e) {
    const msg = e.dead ? 'reconnect' : e instanceof Fail ? e.message : 'La réponse de Garmin a changé ou est illisible.';
    console.error('garmin', e.name, e instanceof Fail ? e.message : String(e.message).slice(0, 200));
    if (mark || e.dead) await env.DB.prepare('UPDATE garmin SET error=? WHERE user_id=?').bind(msg, user.id).run();
    throw e instanceof Fail ? e : new Fail(502, msg);
  } finally {
    await env.DB.prepare('UPDATE garmin SET busy=0 WHERE user_id=?').bind(user.id).run();
  }
}

/* Mêmes codes de sport que pour COROS : route, tapis, trail, piste. */
const sportOf = k => (/treadmill|indoor|virtual/.test(k) ? 101 : /trail/.test(k) ? 102 : /track/.test(k) ? 103 : 100);
const round = (v, k = 1) => (v > 0 ? Math.round(v * k) / k : 0);
export function activity(x) {
  const meta = Object.fromEntries(
    Object.entries({
      cad: round(x.averageRunningCadenceInStepsPerMinute),
      stride: round(x.avgStrideLength / 100, 100),
      pw: round(x.avgPower),
      load: round(x.activityTrainingLoad),
      te: round(x.aerobicTrainingEffect, 10),
      an: round(x.anaerobicTrainingEffect, 10),
    }).filter(e => e[1]),
  );
  return {
    id: 'gar-' + x.activityId,
    date: String(x.startTimeLocal).slice(0, 10),
    start: Math.floor(Date.parse(String(x.startTimeGMT).replace(' ', 'T') + 'Z') / 1000),
    sport: sportOf(x.activityType?.typeKey || ''),
    name: String(x.activityName || 'Course à pied').slice(0, 120),
    km: +((x.distance || 0) / 1000).toFixed(3),
    sec: Math.round(x.duration || 0),
    hr: Math.round(x.averageHR || 0),
    hrmax: Math.round(x.maxHR || 0),
    meta,
  };
}
/* Détails d'une sortie à vélo ou d'une nage, déjà présents dans la liste de Garmin. */
function crossMeta(x) {
  const k = garminKind(x.activityType?.typeKey || '');
  if (k !== 'velo' && k !== 'natation') return {};
  const m = {
    hrmax: round(x.maxHR),
    up: round(x.elevationGain),
    pw: round(x.avgPower),
    np: round(x.normPower),
    ftp: x.normPower > 0 && x.intensityFactor > 0.4 ? Math.round(x.normPower / x.intensityFactor) : 0,
    cad: round(x.averageBikingCadenceInRevPerMinute),
    swolf: round(x.averageSwolf),
    load: round(x.activityTrainingLoad),
    ...(/indoor|virtual/.test(x.activityType?.typeKey || '') && k === 'velo' ? { ht: true } : {}),
  };
  return { ...Object.fromEntries(Object.entries(m).filter(e => e[1])), at: 1 };
}
const valid = r => /^gar-\d+$/.test(r.id) && isDate(r.date) && r.start > 0 && r.km > 0 && r.km < 500 && r.sec > 0 && r.sec < 4e5;

/* Lit les sorties entre deux dates, les enregistre, et renvoie les jours où une sortie vient d'apparaître. */
async function pull(env, user, cl, a, b) {
  const list = [];
  let complete = false;
  for (let start = 0; start < 1000 && !complete; start += 100) {
    const page = await cl.get('/activitylist-service/activities/search/activities', {
      startDate: a,
      endDate: b,
      activityType: 'running',
      start,
      limit: 100,
    });
    if (page === null) break;
    if (!Array.isArray(page)) throw new Fail(502, 'La réponse de Garmin a changé ou est illisible.');
    list.push(...page);
    complete = page.length < 100;
  }
  const runs = list.map(activity).filter(valid);
  if (list.length && !runs.length) throw new Fail(502, 'La réponse de Garmin a changé ou est illisible.');
  const had = new Set((await all(env, 'SELECT id FROM activities WHERE user_id=? AND date BETWEEN ? AND ?', user.id, a, b)).map(x => x.id)),
    db = [];
  // Une sortie supprimée chez Garmin disparaît ici aussi, si et seulement si la liste reçue est complète.
  if (complete)
    db.push(
      env.DB.prepare(
        `DELETE FROM activities WHERE user_id=? AND source='garmin' AND date BETWEEN ? AND ? AND id NOT IN (SELECT value FROM json_each(?))`,
      ).bind(user.id, a, b, JSON.stringify(runs.map(x => x.id))),
    );
  if (runs.length) {
    const J = JSON.stringify(runs),
      v = k => `json_extract(value,'$.${k}')`;
    db.push(
      // La même sortie déjà importée par fichier laisse la place à celle de Garmin.
      env.DB.prepare(
        `DELETE FROM activities WHERE user_id=? AND source='fit' AND EXISTS(SELECT 1 FROM json_each(?) WHERE ABS(activities.start-${v('start')})<120)`,
      ).bind(user.id, J),
      env.DB.prepare(
        `INSERT INTO activities SELECT ?,${v('id')},'garmin',${['date', 'start', 'sport', 'name', 'km', 'sec', 'hr', 'hrmax'].map(v)},NULL FROM json_each(?) WHERE true ON CONFLICT DO UPDATE SET laps=CASE WHEN ABS(km-excluded.km)>0.02 THEN NULL ELSE laps END, date=excluded.date, name=excluded.name, km=excluded.km, sec=excluded.sec, hr=excluded.hr, hrmax=excluded.hrmax`,
      ).bind(user.id, J),
      env.DB.prepare(
        `INSERT INTO runmeta SELECT ?,${v('id')},${v('meta')} FROM json_each(?) WHERE ${v('meta')}<>'{}' ON CONFLICT DO UPDATE SET data=json_patch(data,excluded.data)`,
      ).bind(user.id, J),
    );
  }
  if (db.length) await env.DB.batch(db);
  // Les autres sports ne doivent jamais empêcher les courses d'arriver. La première fois, on remonte un an.
  try {
    if (
      !(await env.DB.prepare(
        `SELECT 1 FROM others o LEFT JOIN othermeta m ON m.user_id=o.user_id AND m.id=o.id WHERE o.user_id=? AND o.source='garmin' GROUP BY o.user_id HAVING SUM(o.kind IN ('velo','natation'))=0 OR COUNT(m.id)>0`,
      )
        .bind(user.id)
        .first())
    )
      a = [a, addDays(b, -365)].sort()[0];
    const L = [];
    let end = false;
    for (let start = 0; start < 400 && !end; start += 100) {
      const page = await cl.get('/activitylist-service/activities/search/activities', { startDate: a, endDate: b, start, limit: 100 });
      if (!Array.isArray(page)) break;
      L.push(...page);
      end = page.length < 100;
    }
    const mine = new Set(runs.map(r => r.id));
    await keepOthers(
      env,
      user.id,
      'garmin',
      a,
      b,
      L.map(x => ({
        ...activity(x),
        kind: garminKind(x.activityType?.typeKey || ''),
        meta: crossMeta(x),
        run: /run/.test(x.activityType?.typeKey || ''),
      })).filter(x => !x.run && !mine.has(x.id)),
      end,
    );
  } catch (e) {
    if (e.dead || e.status === 429) throw e;
    console.error('garmin autres', String(e.message).slice(0, 120));
  }
  return [...new Set(runs.filter(x => !had.has(x.id)).map(x => x.date))].sort();
}

/* Sommeil, VFC, fréquence de repos, VO2max et seuil. Chaque donnée est facultative. */
export function healthDays({ daily, sleep, hrv, vo2 }) {
  const out = {},
    list = (x, k) => (Array.isArray(x) ? x : Array.isArray(x?.[k]) ? x[k] : []),
    put = (date, o) => isDate(date) && Object.keys(o).length && Object.assign((out[date] ||= {}), o);
  for (const d of list(daily, 'data'))
    if (d?.heartRate?.restingValue > 0) put(d.calendarDate, { rhr: Math.round(d.heartRate.restingValue) });
  for (const raw of list(sleep, 'data')) {
    const n = raw?.dailySleepDTO || raw;
    if (n?.sleepTimeSeconds > 0) put(n.calendarDate, { sleepMin: Math.round(n.sleepTimeSeconds / 60) });
  }
  for (const h of list(hrv, 'hrvSummaries')) {
    const v = h?.lastNightAvg,
      lo = h?.baseline?.balancedLow || null,
      hi = h?.baseline?.balancedUpper || null;
    if (v > 0)
      put(h.calendarDate, {
        hrv: Math.round(v),
        hrvLow: lo,
        hrvHigh: hi,
        hrvState: lo && hi ? (v < lo ? 'low' : v > hi ? 'high' : 'ok') : null,
      });
  }
  for (const r of list(vo2, 'data')) {
    const g = r?.generic,
      v = g?.vo2MaxPreciseValue ?? g?.vo2MaxValue;
    if (v > 0) put(g.calendarDate, { vo2: Math.round(v * 10) / 10 });
  }
  return out;
}
export const thresholdHr = zones => {
  const L = Array.isArray(zones) ? zones : [],
    z = L.find(x => x?.sport === 'RUNNING') || L.find(x => x?.sport === 'DEFAULT') || L[0],
    v = Math.round(z?.lactateThresholdHeartRateUsed || 0);
  return v >= 90 && v <= 220 ? v : null;
};
async function health(env, user, cl, today, span) {
  const from = addDays(today, 1 - span),
    opt = async (path, query) => {
      try {
        return await cl.get(path, query);
      } catch (e) {
        if (e.dead || e.status === 429) throw e;
        return null;
      }
    };
  const range = { startDate: from, endDate: today };
  const days = healthDays({
      daily: await opt('/usersummary-service/v2/dailysummaries', range),
      sleep: await opt('/sleep-service/sleep/dailySleepSummariesByDate', range),
      hrv: await opt(`/hrv-service/hrv/daily/${from}/${today}`),
      vo2: await opt(`/metrics-service/metrics/maxmet/daily/${from}/${today}`),
    }),
    lthr = thresholdHr(await opt('/biometric-service/heartRateZones/v2')),
    vo2max = Object.keys(days)
      .sort()
      .map(d => days[d].vo2)
      .filter(Boolean)
      .at(-1),
    fit = { ...(lthr && { lthr }), ...(vo2max && { vo2max }) };
  const db = [
    env.DB.prepare(
      `INSERT INTO daily(user_id,date,health) SELECT ?,key,value FROM json_each(?) WHERE true ON CONFLICT DO UPDATE SET health=json_patch(COALESCE(health,'{}'),excluded.health)`,
    ).bind(user.id, JSON.stringify(days)),
  ];
  if (Object.keys(fit).length)
    db.push(
      env.DB.prepare(
        `UPDATE users SET profile=json_set(profile,'$.garmin',json_patch(COALESCE(json_extract(profile,'$.garmin'),'{}'),?)) WHERE id=?`,
      ).bind(JSON.stringify(fit), user.id),
    );
  await env.DB.batch(db);
}
export const sync = (env, user, today) =>
  session(env, user, async (cl, c) => {
    if (now() - c.synced < 60) return { skipped: true };
    const back = c.full ? Math.min(90, Math.ceil((now() - c.synced) / 86400) + 4) : 364,
      added = await pull(env, user, cl, addDays(today, -back), today);
    await health(env, user, cl, today, c.full ? 7 : 30);
    await env.DB.prepare('UPDATE garmin SET synced=?, full=1 WHERE user_id=?').bind(now(), user.id).run();
    return { ok: true, added: c.full ? added : [] };
  });
/* Passage léger, pour l'arrière-plan. */
export const poll = (env, user, today, wantHealth) =>
  session(env, user, async (cl, c) => {
    if (!c.full) return { added: [] };
    const added = await pull(env, user, cl, addDays(today, -Math.min(30, Math.ceil((now() - c.synced) / 86400) + 3)), today);
    if (added.length || wantHealth) {
      await health(env, user, cl, today, 7);
      await env.DB.prepare('UPDATE garmin SET synced=? WHERE user_id=?').bind(now(), user.id).run();
    }
    return { added };
  });
/* Fichier .FIT d'origine, dans son archive. */
export const original = (env, user, id) =>
  session(env, user, cl => cl.get(`/download-service/files/activity/${String(id).slice(4)}`, null, true), false);
/* Les tours viennent du fichier .FIT d'origine, un par appel pour rester dans le temps de calcul permis. */
export const lapsStep = (env, user, today) =>
  session(
    env,
    user,
    async cl => {
      const L = await all(
        env,
        `SELECT id FROM activities WHERE user_id=? AND source='garmin' AND laps IS NULL AND date>=? ORDER BY date DESC LIMIT 2`,
        user.id,
        addDays(today, -90),
      );
      if (L.length) {
        const file = await cl.get(`/download-service/files/activity/${L[0].id.slice(4)}`, null, true);
        let laps = [];
        if (file)
          try {
            laps = parseFit((await readFiles(new Blob([file])))[0]).laps.slice(0, 500);
          } catch (e) {
            console.error('garmin fit', String(e.message).slice(0, 100));
          }
        await env.DB.prepare('UPDATE activities SET laps=? WHERE user_id=? AND id=?').bind(JSON.stringify(laps), user.id, L[0].id).run();
      }
      return { more: L.length > 1 };
    },
    false,
  );
