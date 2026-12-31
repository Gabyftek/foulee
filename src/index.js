import { clean as cleanGym } from '../public/lib/gym.js';
import { decode, encode, length, climb, thumb, gpx, slug } from '../public/lib/route.js';
import { Fail, rand, sha, same, now, isDate, json, all, limit, DAY } from './util.js';
import { schema, TABLES, EXPORT } from './schema.js';
import { state } from './state.js';
import * as coros from './coros.js';
import * as garmin from './garmin.js';
import * as icu from './icu.js';
import { link } from './watch.js';
import * as claude from './claude.js';
import * as coach from './coach.js';
import * as avis from './avis.js';
import { trace } from './trace.js';
import * as people from './people.js';
import * as coaching from './coaching.js';
import { serve } from './cote.js';
import * as oauth from './oauth.js';
import * as push from './push.js';
import { mcp } from './mcp.js';
import { tick, nextAt } from './cron.js';
const COOKIE = 'foulee';
const cookie = (req, v, age) =>
  `${COOKIE}=${v}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${new URL(req.url).protocol === 'https:' ? '; Secure' : ''}`;
const str = (v, max, what) => {
  if (typeof v !== 'string' || !v.trim() || v.length > max) throw new Fail(400, `${what} : valeur manquante ou trop longue.`);
  return v.trim();
};
const todayOf = b => {
  if (!isDate(b?.today) || Math.abs(Date.parse(b.today) - Date.now()) > 2 * DAY * 1000)
    throw new Fail(400, "La date de l'appareil semble incorrecte.");
  return b.today;
};
const id = () => crypto.randomUUID();
async function login(env, req, uid) {
  const t = rand();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM logins WHERE expires<?').bind(now()),
    env.DB.prepare('INSERT INTO logins VALUES(?,?,?)').bind(await sha(t), uid, now() + 60 * DAY),
  ]);
  return json({ ok: true }, 200, { 'Set-Cookie': cookie(req, t, 60 * DAY) });
}
const tokenOf = req => (req.headers.get('Cookie') || '').match(new RegExp(`(?:^|; )${COOKIE}=([\\w-]+)`))?.[1];
const userOf = async (env, req) => {
  const t = tokenOf(req);
  return t
    ? env.DB.prepare('SELECT u.* FROM logins l JOIN users u ON u.id=l.user_id WHERE l.id=? AND l.expires>?')
        .bind(await sha(t), now())
        .first()
    : null;
};
/* Le navigateur envoie une clé dérivée du mot de passe (PBKDF2), jamais le mot de passe lui-même. */
const keyOf = b => {
  if (!/^[0-9a-f]{64}$/.test(b.key || '')) throw new Fail(400, 'Mot de passe illisible.');
  return b.key;
};
const mailOf = b => {
  const e = str(b.email, 200, 'Adresse e-mail').toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(e)) throw new Fail(400, 'Cette adresse e-mail est incorrecte.');
  return e;
};

function workout(w) {
  if (
    !w ||
    !isDate(w.date) ||
    !['E', 'Q', 'L', 'C'].includes(w.kind) ||
    !Array.isArray(w.steps) ||
    !w.steps.length ||
    w.steps.length > 20 ||
    !(w.km > 0 && w.km < 400)
  )
    throw new Fail(400, 'Séance incorrecte.');
  const pair = (a, lo, hi) =>
    a == null
      ? null
      : Array.isArray(a) && a.length === 2 && a.every(x => Number.isInteger(x) && x >= lo && x <= hi)
        ? a
        : (() => {
            throw new Fail(400, 'Allure ou fréquence hors limites.');
          })();
  const step = s => {
    const q = s.m ?? s.s;
    if (!['warm', 'work', 'rec', 'cool', 'easy'].includes(s.t) || !Number.isInteger(q) || q <= 0 || q > 400000)
      throw new Fail(400, 'Étape de séance incorrecte.');
    return {
      t: s.t,
      ...(s.m ? { m: s.m } : { s: s.s }),
      p: pair(s.p, 120, 4000),
      ...(s.f ? { f: pair(s.f, 5, 400) } : {}),
      ...(s.w ? { w: pair(s.w, 20, 2000) } : {}),
      ...(s.n ? { n: String(s.n).slice(0, 60) } : {}),
      hr: pair(s.hr, 30, 240),
      ...(s.lap ? { lap: true } : {}),
    };
  };
  const data = {
    kind: w.kind,
    title: str(w.title, 120, 'Titre'),
    why: String(w.why || '').slice(0, 400),
    km: +w.km,
    sec: Math.round(+w.sec || 0),
    skipped: !!w.skipped,
    ...(w.sport === 'velo' || w.sport === 'natation' ? { sport: w.sport } : {}),
    ...(w.ht && w.sport === 'velo' ? { ht: true } : {}),
    ...(w.suite ? { suite: true } : {}),
    ...(w.rpe ? { rpe: Math.max(1, Math.min(10, w.rpe | 0)) } : {}),
    ...(typeof w.route === 'string' && /^[\w-]{8,40}$/.test(w.route) ? { route: w.route } : {}),
    ...(w.note ? { note: String(w.note).slice(0, 1000) } : {}),
    ...(w.at === 'm' || w.at === 's' ? { at: w.at } : {}),
    steps: w.steps.map(s => (s.rep ? { rep: Math.max(1, Math.min(20, s.rep | 0)), sets: (s.sets || []).slice(0, 6).map(step) } : step(s))),
  };
  return [w.date, JSON.stringify(data)];
}
/* Séance de renfo vérifiée, avec une erreur lisible. */
const gymOf = g => {
  try {
    return cleanGym(g);
  } catch (e) {
    throw new Fail(400, e.message);
  }
};
/* Un itinéraire : tracé compressé, points choisis, altitudes régulières. Distance et dénivelé sont recalculés ici. */
const spot = p => {
  if (!p) return null;
  if (!(Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180)) throw new Fail(400, 'Point incorrect.');
  return { label: String(p.label || '').slice(0, 120), lat: +p.lat, lon: +p.lon };
};
function route(r) {
  if (!r || typeof r.line !== 'string' || r.line.length > 90000) throw new Fail(400, 'Itinéraire trop long ou incorrect.');
  let L;
  try {
    L = decode(r.line);
  } catch {
    throw new Fail(400, 'Tracé illisible.');
  }
  const km = length(L) / 1000;
  if (L.length < 2 || !(km > 0.1 && km < 400) || L.some(p => Math.abs(p[0]) > 90 || Math.abs(p[1]) > 180))
    throw new Fail(400, 'Itinéraire incorrect.');
  const alt = (Array.isArray(r.alt) ? r.alt : [])
      .slice(0, 200)
      .map(Number)
      .filter(x => x > -500 && x < 9000),
    c = alt.length > 1 ? climb(alt) : null;
  return {
    name: str(r.name, 80, 'Nom'),
    mode: ['boucle', 'aller', 'ar', 'gpx'].includes(r.mode) ? r.mode : 'aller',
    km: +km.toFixed(2),
    ...(c || {}),
    start: spot(r.start),
    end: spot(r.end),
    via: (Array.isArray(r.via) ? r.via : []).slice(0, 14).map(p => [+p[0], +p[1]]),
    line: r.line,
    alt,
    ...(Array.isArray(r.zone) && r.zone.length === 2 && r.zone[0] >= 0 && r.zone[1] > r.zone[0] && r.zone[1] <= km * 1000 + 5
      ? { zone: r.zone.map(Math.round) }
      : {}),
    ...(r.note ? { note: String(r.note).slice(0, 400) } : {}),
    thumb: encode(thumb(L)),
  };
}
async function sendRoute(env, u, r) {
  const d = JSON.parse(r.data);
  try {
    await coros.pushRoute(env, u, d.name, slug(d.name) + '.gpx', gpx(d.name, decode(d.line), d.alt));
  } catch (e) {
    // Déjà dans la bibliothèque COROS : c'est ce qu'on voulait.
    if (!/already|exist|duplicate/i.test(e.message)) throw e;
  }
  await exec(env, `UPDATE routes SET data=json_set(data,'$.sent',?) WHERE id=? AND user_id=?`, now(), r.id, u.id);
}
const insertW = (env, u, plan, w) => {
  const [d, j] = workout(w),
    i = id();
  return { i, q: env.DB.prepare('INSERT INTO workouts(id,user_id,plan_id,date,data) VALUES(?,?,?,?,?)').bind(i, u.id, plan, d, j) };
};
const one = (env, q, ...b) =>
  env.DB.prepare(q)
    .bind(...b)
    .first();
const exec = (env, q, ...b) =>
  env.DB.prepare(q)
    .bind(...b)
    .run();
/* Déplace une séance ; si le jour visé est pris, les deux séances échangent leur date. */
/* add : la séance s'ajoute à celles du jour. Sinon, si une seule occupe ce jour, les deux échangent leur place. */
async function move(env, u, wid, date, add) {
  if (!isDate(date)) throw new Fail(400, 'Date incorrecte.');
  const w = await one(env, 'SELECT id, plan_id, date FROM workouts WHERE id=? AND user_id=?', wid, u.id);
  if (!w) throw new Fail(404, 'Séance introuvable.');
  const there = await all(env, 'SELECT id FROM workouts WHERE user_id=? AND plan_id=? AND date=? AND id<>?', u.id, w.plan_id, date, w.id);
  await env.DB.batch([
    ...(there.length === 1 && !add
      ? [env.DB.prepare('UPDATE workouts SET date=? WHERE id=? AND user_id=?').bind(w.date, there[0].id, u.id)]
      : []),
    env.DB.prepare('UPDATE workouts SET date=? WHERE id=? AND user_id=?').bind(date, w.id, u.id),
  ]);
}
/* Un passage en arrière-plan n'existe que pour qui l'a demandé : notifications ou commentaires automatiques. */
async function schedule(env, uid) {
  const r = await one(
      env,
      'SELECT profile, (SELECT COUNT(*) FROM hook WHERE user_id=users.id) ai, (SELECT COUNT(*) FROM pushsubs WHERE user_id=users.id) subs FROM users WHERE id=?',
      uid,
    ),
    p = JSON.parse(r.profile);
  if ((p.notif && r.subs) || (r.ai && p.auto !== false))
    await exec(env, `INSERT INTO jobs(user_id,next) VALUES(?1,?2) ON CONFLICT DO UPDATE SET next=MIN(next,?2)`, uid, nextAt(p));
  else await exec(env, 'DELETE FROM jobs WHERE user_id=?', uid);
}
/* Efface ce qui est venu d'une montre : sorties, données de forme et repères. */
const erase = (env, uid, source) =>
  env.DB.batch([
    env.DB.prepare(`DELETE FROM runmeta WHERE user_id=?1 AND id IN (SELECT id FROM activities WHERE user_id=?1 AND source=?2)`).bind(
      uid,
      source,
    ),
    env.DB.prepare('DELETE FROM activities WHERE user_id=? AND source=?').bind(uid, source),
    env.DB.prepare('DELETE FROM othermeta WHERE user_id=?').bind(uid),
    env.DB.prepare('DELETE FROM others WHERE user_id=? AND source=?').bind(uid, source),
    env.DB.prepare('UPDATE daily SET health=NULL WHERE user_id=?').bind(uid),
    env.DB.prepare(`UPDATE users SET profile=json_remove(profile,?) WHERE id=?`).bind('$.' + source, uid),
  ]);
/* Un compte n'a qu'une montre à la fois : sinon chaque sortie pourrait arriver en double. */
async function only(env, u, brand) {
  const l = await link(env, u.id);
  if (l && l.brand !== brand) throw new Fail(409, `Déconnecte d'abord ${l.brand} : un compte ne suit qu'une montre.`);
}
const wipe = (env, uid) =>
  env.DB.batch([
    ...TABLES.map(t => env.DB.prepare(`DELETE FROM ${t} WHERE user_id=?`).bind(uid)),
    env.DB.prepare('DELETE FROM avis WHERE author=?').bind(uid),
    env.DB.prepare(`DELETE FROM asks WHERE kind='member' AND k LIKE ?`).bind(uid + '|%'),
    ...coaching.wipe(env, uid),
    env.DB.prepare('DELETE FROM users WHERE id=?').bind(uid),
  ]);

/* L'athlète sait aussitôt qui a ouvert son lien. */
const hello = (env, uid, name) =>
  push
    .send(env, uid, {
      title: `${name} est maintenant ton coach`,
      body: 'Tu peux changer ses droits ou l’arrêter dans les réglages.',
      url: '/#reglages/coaching',
      tag: 'coaching',
    })
    .catch(() => 0);
const open_ = {
  'GET /api/session': async ({ env, req }) => {
    const u = await userOf(env, req),
      first = !(await env.DB.prepare('SELECT 1 FROM users LIMIT 1').first());
    return { in: !!u, first, ready: !!(env.SETUP_CODE && env.TOKEN_KEY?.length >= 32) };
  },
  /* Qui invite, et à quoi : visible avec le lien seulement. */
  'GET /api/coaching/invite': async ({ env, url, ip }) => {
    await limit(env, 'lien:' + ip, 60, 900);
    const { name, admin, rights } = await coaching.peek(env, url.searchParams.get('c'));
    return { name, admin, rights };
  },
  'POST /api/signup': async ({ env, req, b, ip, wait }) => {
    await limit(env, 'signup:' + ip, 10, 900);
    if (!b.consent) throw new Fail(400, "Ton accord est nécessaire pour enregistrer tes données d'entraînement.");
    const email = mailOf(b),
      name = str(b.name, 60, 'Prénom'),
      key = keyOf(b),
      code = str(b.code, 200, 'Code'),
      first = !(await env.DB.prepare('SELECT 1 FROM users LIMIT 1').first()),
      t = now();
    if (await env.DB.prepare('SELECT 1 FROM users WHERE email=?').bind(email).first())
      throw new Fail(409, 'Un compte existe déjà avec cette adresse.');
    if (first) {
      if (!env.SETUP_CODE || !same(await sha(code), await sha(env.SETUP_CODE)))
        throw new Fail(403, "Ce code d'installation est incorrect.");
    } else if (b.coaching) {
      // Le lien de qui gère Foulée ouvre aussi un compte à son coach. Les autres membres passent par une invitation.
      if (!(await coaching.peek(env, code)).admin)
        throw new Fail(403, 'Il te faut d’abord un compte : demande une invitation à la personne qui gère Foulée, puis rouvre ce lien.');
    } else if (
      !(await env.DB.prepare(`DELETE FROM codes WHERE id=? AND kind='invite' AND expires>? RETURNING id`)
        .bind(await sha(code), t)
        .first())
    )
      throw new Fail(403, "Cette invitation n'est plus valable. Demande un nouveau lien.");
    const salt = rand(16),
      uid = id();
    await env.DB.prepare('INSERT INTO users(id,email,name,salt,pw,admin,consent_at,created) VALUES(?,?,?,?,?,?,?,?)')
      .bind(uid, email, name, salt, await sha(salt + key), first ? 1 : 0, t, t)
      .run();
    // Le lien sert une seule fois : s'il vient d'être pris, le compte créé avec lui disparaît aussi.
    if (b.coaching && !first)
      try {
        const p = await coaching.accept(env, { id: uid }, code);
        wait(hello(env, p.id, name));
      } catch (e) {
        await wipe(env, uid);
        throw e;
      }
    return login(env, req, uid);
  },
  'POST /api/login': async ({ env, req, b, ip }) => {
    const email = mailOf(b);
    await limit(env, 'login:' + ip, 20, 900);
    await limit(env, 'login:' + email, 10, 900);
    const u = await env.DB.prepare('SELECT * FROM users WHERE email=?').bind(email).first(),
      h = await sha((u?.salt || 'x') + keyOf(b));
    if (!u || !same(h, u.pw)) throw new Fail(401, 'Adresse ou mot de passe incorrect.');
    await env.DB.prepare('DELETE FROM attempts WHERE k=?')
      .bind('login:' + email)
      .run();
    return login(env, req, u.id);
  },
  'POST /api/reset': async ({ env, req, b, ip }) => {
    await limit(env, 'reset:' + ip, 10, 900);
    const email = mailOf(b),
      key = keyOf(b),
      u = await env.DB.prepare('SELECT id FROM users WHERE email=?').bind(email).first();
    const c =
      u &&
      (await env.DB.prepare(`DELETE FROM codes WHERE id=? AND kind='reset' AND user_id=? AND expires>? RETURNING id`)
        .bind(await sha(str(b.code, 200, 'Code')), u.id, now())
        .first());
    if (!c) throw new Fail(403, "Ce lien n'est plus valable, ou l'adresse ne correspond pas.");
    const salt = rand(16);
    await env.DB.batch([
      env.DB.prepare('UPDATE users SET salt=?, pw=? WHERE id=?').bind(salt, await sha(salt + key), u.id),
      env.DB.prepare('DELETE FROM logins WHERE user_id=?').bind(u.id),
    ]);
    return login(env, req, u.id);
  },
};
const priv = {
  'GET /api/state': ({ env, u }) => state(env, u),
  'POST /api/logout': async ({ env, req }) => {
    await env.DB.prepare('DELETE FROM logins WHERE id=?')
      .bind(await sha(tokenOf(req)))
      .run();
    return json({ ok: true }, 200, { 'Set-Cookie': cookie(req, '', 0) });
  },
  'POST /api/profile': async ({ env, u, b }) => {
    const lt = b.lthr == null || b.lthr === '' ? null : +b.lthr;
    if (lt !== null && !(lt >= 90 && lt <= 220)) throw new Fail(400, 'La FC au seuil doit être comprise entre 90 et 220 bpm.');
    await env.DB.prepare(`UPDATE users SET name=?, profile=json_set(profile,'$.lthr',?) WHERE id=?`)
      .bind(str(b.name, 60, 'Prénom'), lt, u.id)
      .run();
    return { ok: true };
  },
  /* Seules les préférences envoyées changent. */
  'POST /api/prefs': async ({ env, u, b }) => {
    const set = {},
      put = (k, ok, v) => {
        if (!(k in b)) return;
        if (!ok(b[k])) throw new Fail(400, 'Réglage incorrect.');
        set[k] = v ? v(b[k]) : b[k];
      },
      bool = v => v === true || v === false;
    put('autopush', v => [0, 7, 14].includes(v));
    put('crit', v => ['tout', 'allure', 'fc', 'distance'].includes(v));
    put('auto', bool);
    const range = (lo, hi) => v => v === null || (Number.isInteger(v) && v >= lo && v <= hi);
    put('ftp', range(60, 600));
    put('css', range(55, 240));
    put('lthrv', range(80, 220));
    put('watts', v => v === null || bool(v));
    put(
      'pistes',
      v => Array.isArray(v) && v.length <= 20 && v.every(p => /^-?[\d.]+,-?[\d.]+$/.test(p.k) && typeof p.t === 'string'),
      v => v.map(p => ({ k: p.k.slice(0, 30), t: p.t.trim().slice(0, 200) })).filter(p => p.t),
    );
    put(
      'places',
      v =>
        Array.isArray(v) &&
        v.length <= 20 &&
        v.every(
          p =>
            /^[\w-]{1,20}$/.test(p.id) &&
            typeof p.name === 'string' &&
            p.name.trim() &&
            typeof p.label === 'string' &&
            Math.abs(p.lat) <= 90 &&
            Math.abs(p.lon) <= 180,
        ),
      v => v.map(p => ({ id: p.id, name: p.name.trim().slice(0, 40), label: p.label.slice(0, 120), lat: +p.lat, lon: +p.lon })),
    );
    put('tz', v => {
      try {
        return typeof v === 'string' && v.length < 65 && !!new Intl.DateTimeFormat('fr', { timeZone: v });
      } catch {
        return false;
      }
    });
    put(
      'city',
      v => v === null || (typeof v?.n === 'string' && Math.abs(v.lat) <= 90 && Math.abs(v.lon) <= 180),
      v => v && { n: v.n.slice(0, 80), lat: +v.lat, lon: +v.lon },
    );
    put(
      'notif',
      v =>
        v === null ||
        (Number.isInteger(v.heure) &&
          v.heure >= 5 &&
          v.heure <= 12 &&
          ['matin', 'bilan', 'semaine', 'claude'].every(k => bool(v[k])) &&
          (v.coach === undefined || bool(v.coach))),
      v => v && { heure: v.heure, matin: v.matin, bilan: v.bilan, semaine: v.semaine, claude: v.claude, coach: v.coach !== false },
    );
    put(
      'shoes',
      v =>
        Array.isArray(v) &&
        v.length <= 20 &&
        v.every(
          x =>
            /^[\w-]{1,20}$/.test(x.id) &&
            typeof x.name === 'string' &&
            x.name.trim() &&
            x.km0 >= 0 &&
            x.km0 < 5000 &&
            x.max > 0 &&
            x.max < 5000 &&
            isDate(x.since),
        ),
      v =>
        v.map(x => ({
          id: x.id,
          name: x.name.trim().slice(0, 60),
          km0: +x.km0,
          max: +x.max,
          since: x.since,
          use: (x.use || []).filter(k => ['E', 'Q', 'L', 'C'].includes(k)),
          off: !!x.off,
          until: x.off && isDate(x.until) ? x.until : null,
        })),
    );
    const k = Object.keys(set);
    if (k.length)
      await exec(
        env,
        `UPDATE users SET profile=json_set(profile,${k.map(x => `'$.${x}',json(?)`).join(',')}) WHERE id=?`,
        ...k.map(x => JSON.stringify(set[x])),
        u.id,
      );
    if ('notif' in set || 'auto' in set || 'tz' in set) await schedule(env, u.id);
    return { ok: true };
  },
  'POST /api/feel': async ({ env, u, b }) => {
    const d = todayOf(b),
      r = x => (x == null ? null : Math.max(1, Math.min(5, x | 0)));
    await env.DB.prepare('INSERT INTO daily(user_id,date,feel) VALUES(?,?,?) ON CONFLICT DO UPDATE SET feel=excluded.feel')
      .bind(u.id, d, JSON.stringify({ legs: r(b.legs), energy: r(b.energy), pain: !!b.pain }))
      .run();
    return { ok: true };
  },
  'POST /api/plans': async ({ env, u, b }) => {
    if (!Array.isArray(b.workouts) || !b.workouts.length || b.workouts.length > 260) throw new Fail(400, 'Plan incorrect.');
    const m = JSON.stringify(b.meta || {});
    if (m.length > 20000) throw new Fail(400, 'Plan trop volumineux.');
    if ((await one(env, 'SELECT COUNT(*) n FROM plans WHERE user_id=? AND active>=0', u.id)).n >= 20)
      throw new Fail(400, 'Tu as déjà 20 plans. Supprimes-en un.');
    const p = id();
    await env.DB.batch([
      env.DB.prepare('UPDATE plans SET active=0 WHERE user_id=? AND active=1').bind(u.id),
      env.DB.prepare('INSERT INTO plans VALUES(?,?,?,1,?)').bind(p, u.id, m, now()),
      env.DB.prepare(
        `INSERT INTO workouts(id,user_id,plan_id,date,data) SELECT json_extract(value,'$[0]'),?,?,json_extract(value,'$[1]'),json_extract(value,'$[2]') FROM json_each(?)`,
      ).bind(u.id, p, JSON.stringify(b.workouts.map(w => [id(), ...workout(w)]))),
    ]);
    return { id: p };
  },
  /* Rend un plan actif, y compris un plan supprimé récemment. */
  'POST /api/plans/activate': async ({ env, u, b }) => {
    if (!(await one(env, 'SELECT 1 FROM plans WHERE id=? AND user_id=?', String(b.id), u.id))) throw new Fail(404, 'Plan introuvable.');
    await exec(
      env,
      `UPDATE plans SET active=CASE WHEN id=?1 THEN 1 WHEN active=1 THEN 0 ELSE active END, data=CASE WHEN id=?1 THEN json_remove(data,'$.deletedAt') ELSE data END WHERE user_id=?2`,
      b.id,
      u.id,
    );
    return { ok: true };
  },
  /* Le plan part dans « Supprimés récemment » pendant 30 jours. */
  'POST /api/plans/delete': async ({ env, u, b }) => {
    const p = await one(env, 'SELECT active FROM plans WHERE id=? AND user_id=?', String(b.id), u.id);
    if (!p) throw new Fail(404, 'Plan introuvable.');
    if (b.forever) {
      if (p.active !== -1) throw new Fail(400, "Supprime d'abord ce plan.");
      await env.DB.batch([
        env.DB.prepare('DELETE FROM workouts WHERE plan_id=? AND user_id=?').bind(b.id, u.id),
        env.DB.prepare('DELETE FROM plans WHERE id=? AND user_id=?').bind(b.id, u.id),
      ]);
    } else await exec(env, `UPDATE plans SET active=-1, data=json_set(data,'$.deletedAt',?) WHERE id=? AND user_id=?`, now(), b.id, u.id);
    return { ok: true };
  },
  /* Change les informations du plan et, si besoin, plusieurs séances d'un coup. */
  'POST /api/plans/update': async ({ env, u, b }) => {
    const p = await one(env, 'SELECT data FROM plans WHERE id=? AND user_id=? AND active>=0', String(b.id), u.id);
    if (!p) throw new Fail(404, 'Plan introuvable.');
    const m = JSON.stringify({ ...JSON.parse(p.data), ...(b.meta || {}) });
    if (m.length > 20000) throw new Fail(400, 'Plan trop volumineux.');
    const W = Array.isArray(b.workouts) ? b.workouts : [];
    if (W.length > 260) throw new Fail(400, 'Trop de séances à la fois.');
    await env.DB.batch([
      env.DB.prepare('UPDATE plans SET data=? WHERE id=? AND user_id=?').bind(m, b.id, u.id),
      ...(W.length
        ? [
            env.DB.prepare(
              `UPDATE workouts SET date=json_extract(j.value,'$[1]'), data=json_extract(j.value,'$[2]') FROM json_each(?1) j WHERE workouts.id=json_extract(j.value,'$[0]') AND workouts.user_id=?2 AND workouts.plan_id=?3`,
            ).bind(JSON.stringify(W.map(w => [String(w.id), ...workout(w)])), u.id, b.id),
          ]
        : []),
    ]);
    return { ok: true };
  },
  'POST /api/workouts': async ({ env, u, b }) => {
    const p = await env.DB.prepare('SELECT id FROM plans WHERE user_id=? AND active=1').bind(u.id).first();
    if (!p) throw new Fail(400, "Crée d'abord un plan.");
    const w = insertW(env, u, p.id, b.workout);
    await w.q.run();
    return { id: w.i };
  },
  'POST /api/workouts/save': async ({ env, u, b }) => {
    const [d, j] = workout(b.workout),
      r = await one(env, 'UPDATE workouts SET date=?, data=? WHERE id=? AND user_id=? RETURNING id', d, j, String(b.workout.id), u.id);
    if (!r) throw new Fail(404, 'Séance introuvable.');
    return { ok: true };
  },
  'POST /api/workouts/move': async ({ env, u, b }) => {
    await move(env, u, String(b.id), b.date, b.add === true);
    return { ok: true };
  },
  'POST /api/workouts/delete': async ({ env, u, b }) => {
    await env.DB.prepare('DELETE FROM workouts WHERE id=? AND user_id=?').bind(String(b.id), u.id).run();
    return { ok: true };
  },
  /* ---------- Renforcement ---------- */
  'POST /api/gym/save': async ({ env, u, b }) => {
    const g = b.session || {},
      j = JSON.stringify(gymOf(g)),
      dates = b.model ? [''] : [...new Set(Array.isArray(b.dates) && b.dates.length ? b.dates : [g.date])];
    if (!b.model && (!dates.every(isDate) || dates.length > 30)) throw new Fail(400, 'Choisis une date.');
    if (g.id) {
      const r = await one(env, 'UPDATE gym SET date=?, data=? WHERE id=? AND user_id=? RETURNING id', dates[0], j, String(g.id), u.id);
      if (!r) throw new Fail(404, 'Séance introuvable.');
      return { id: r.id };
    }
    if ((await one(env, 'SELECT COUNT(*) n FROM gym WHERE user_id=?', u.id)).n + dates.length > 2000)
      throw new Fail(400, 'Trop de séances enregistrées.');
    const L = dates.map(d => [id(), d]);
    await env.DB.batch(L.map(([i, d]) => env.DB.prepare('INSERT INTO gym VALUES(?,?,?,?,?)').bind(i, u.id, d, j, now())));
    return { id: L[0][0], ids: L.map(x => x[0]) };
  },
  'POST /api/gym/delete': async ({ env, u, b }) => {
    const L = (Array.isArray(b.ids) ? b.ids : [b.id]).slice(0, 30).map(String);
    await exec(env, 'DELETE FROM gym WHERE user_id=? AND id IN (SELECT value FROM json_each(?))', u.id, JSON.stringify(L));
    return { ok: true };
  },
  'POST /api/coros/connect': async ({ env, u, b, url }) => {
    if (!b.consent) throw new Fail(400, 'Ton accord est nécessaire.');
    await only(env, u, 'COROS');
    return { url: await coros.connect(env, u, url.origin) };
  },
  'POST /api/coros/sync': async ({ env, u, b }) => {
    await limit(env, 'sync:' + u.id, 12, 3600);
    return coros.sync(env, u, todayOf(b));
  },
  'POST /api/coros/laps': async ({ env, u, b }) => {
    await limit(env, 'laps:' + u.id, 40, 3600);
    return coros.lapsStep(env, u, todayOf(b));
  },
  'POST /api/coros/push': async ({ env, u, b }) => {
    await limit(env, 'push:' + u.id, 120, 3600);
    const w = await one(env, 'SELECT * FROM workouts WHERE id=? AND user_id=?', String(b.id), u.id);
    if (!w) throw new Fail(404, 'Séance introuvable.');
    const r = await coros.push(env, u, w, todayOf(b)),
      rid = JSON.parse(w.data).route,
      rt =
        rid && (await one(env, `SELECT id, data FROM routes WHERE id=? AND user_id=? AND json_extract(data,'$.sent') IS NULL`, rid, u.id));
    // L'itinéraire lié part avec sa séance. S'il est refusé, la séance reste envoyée et la raison est affichée.
    if (rt)
      try {
        await sendRoute(env, u, rt);
        r.route = true;
      } catch (e) {
        r.routeError = e instanceof Fail ? e.message : 'COROS n’a pas répondu.';
      }
    return r;
  },
  /* Oublie un envoi sans réponse (id), ou une séance que la personne a supprimée elle-même dans COROS (date et slot). */
  'POST /api/coros/forget': async ({ env, u, b }) => {
    if (b.id) await exec(env, 'UPDATE workouts SET watch=NULL WHERE id=? AND user_id=?', String(b.id), u.id);
    if (isDate(b.date) && b.slot) await exec(env, 'DELETE FROM sent WHERE user_id=? AND date=? AND id=?', u.id, b.date, String(b.slot));
    return { ok: true };
  },
  /* Dépose un itinéraire dans la bibliothèque COROS. */
  'POST /api/coros/route': async ({ env, u, b }) => {
    await limit(env, 'push:' + u.id, 120, 3600);
    const r = await one(env, 'SELECT id, data FROM routes WHERE id=? AND user_id=?', String(b.id), u.id);
    if (!r) throw new Fail(404, 'Itinéraire introuvable.');
    await sendRoute(env, u, r);
    return { ok: true };
  },
  /* ---------- Itinéraires ---------- */
  'GET /api/route': async ({ env, u, url }) => {
    const r = await one(env, 'SELECT id, data FROM routes WHERE id=? AND user_id=?', url.searchParams.get('id') || '', u.id);
    if (!r) throw new Fail(404, 'Itinéraire introuvable.');
    return { route: { id: r.id, ...JSON.parse(r.data) } };
  },
  'POST /api/routes': async ({ env, u, b }) => {
    const j = JSON.stringify(route(b.route));
    if (b.id) {
      if (!(await one(env, 'UPDATE routes SET data=? WHERE id=? AND user_id=? RETURNING id', j, String(b.id), u.id)))
        throw new Fail(404, 'Itinéraire introuvable.');
      return { id: String(b.id) };
    }
    if ((await one(env, 'SELECT COUNT(*) n FROM routes WHERE user_id=?', u.id)).n >= 60)
      throw new Fail(400, 'Tu as déjà 60 itinéraires. Supprimes-en un.');
    const i = id();
    await exec(env, 'INSERT INTO routes VALUES(?,?,?,?)', i, u.id, j, now());
    return { id: i };
  },
  'POST /api/routes/delete': async ({ env, u, b }) => {
    await exec(env, 'DELETE FROM routes WHERE id=? AND user_id=?', String(b.id), u.id);
    return { ok: true };
  },
  'POST /api/coros/disconnect': async ({ env, u, b }) => {
    await coros.disconnect(env, u);
    if (b.erase) await erase(env, u.id, 'coros');
    return { ok: true };
  },
  /* ---------- Intervals.icu : Huawei et autres montres ---------- */
  'POST /api/icu/connect': async ({ env, u, b, url }) => {
    if (!b.consent) throw new Fail(400, 'Ton accord est nécessaire.');
    await limit(env, 'icu:' + u.id, 10, 900);
    await only(env, u, 'Intervals.icu');
    return { url: await icu.connect(env, u, url.origin) };
  },
  'POST /api/icu/sync': async ({ env, u, b }) => {
    await limit(env, 'sync:' + u.id, 12, 3600);
    return icu.sync(env, u, todayOf(b));
  },
  'POST /api/icu/laps': async ({ env, u, b }) => {
    await limit(env, 'laps:' + u.id, 160, 3600);
    return icu.lapsStep(env, u, todayOf(b));
  },
  'POST /api/icu/push': async ({ env, u, b }) => {
    await limit(env, 'push:' + u.id, 120, 3600);
    const w = await one(env, 'SELECT * FROM workouts WHERE id=? AND user_id=?', String(b.id), u.id);
    if (!w) throw new Fail(404, 'Séance introuvable.');
    return icu.push(env, u, w, todayOf(b), b.ePace);
  },
  'POST /api/icu/tidy': async ({ env, u, b }) => {
    await limit(env, 'push:' + u.id, 120, 3600);
    return icu.tidy(env, u, todayOf(b));
  },
  'POST /api/icu/disconnect': async ({ env, u, b }) => {
    await icu.disconnect(env, u);
    if (b.erase) await erase(env, u.id, 'icu');
    return { ok: true };
  },
  'POST /api/garmin/connect': async ({ env, u, b }) => {
    if (!b.consent || !b.risk) throw new Fail(400, 'Tes deux accords sont nécessaires.');
    await limit(env, 'garmin:' + u.id, 10, 900);
    await only(env, u, 'Garmin');
    await garmin.connect(env, u, b.key);
    return { ok: true };
  },
  'POST /api/garmin/sync': async ({ env, u, b }) => {
    await limit(env, 'sync:' + u.id, 12, 3600);
    return garmin.sync(env, u, todayOf(b));
  },
  'POST /api/garmin/laps': async ({ env, u, b }) => {
    await limit(env, 'laps:' + u.id, 150, 3600);
    return garmin.lapsStep(env, u, todayOf(b));
  },
  'POST /api/garmin/disconnect': async ({ env, u, b }) => {
    await garmin.disconnect(env, u);
    if (b.erase) await erase(env, u.id, 'garmin');
    return { ok: true };
  },
  'POST /api/import': async ({ env, u, b }) => {
    if (!Array.isArray(b.runs) || !b.runs.length || b.runs.length > 40) throw new Fail(400, 'Importe 40 activités au plus à la fois.');
    const rows = b.runs.map(r => {
        if (!isDate(r.date) || !Number.isInteger(r.start) || !(r.km > 0 && r.km < 500) || !(r.sec > 0 && r.sec < 4e5))
          throw new Fail(400, 'Activité incorrecte.');
        const L = (Array.isArray(r.laps) ? r.laps : [])
          .slice(0, 500)
          .map(l => [0, 1, 2, 3, 4, 5, 6].map(i => Math.max(0, Math.round(+l[i]) || 0)));
        return [
          'fit-' + r.start,
          r.date,
          r.start,
          String(r.name || 'Course').slice(0, 120),
          +r.km,
          Math.round(r.sec),
          Math.max(0, r.hr | 0),
          Math.max(0, r.hrmax | 0),
          JSON.stringify(L),
        ];
      }),
      v = i => `json_extract(value,'$[${i}]')`;
    const { meta } = await env.DB.prepare(
      `INSERT OR IGNORE INTO activities SELECT ?1,${v(0)},'fit',${v(1)},${v(2)},100,${[3, 4, 5, 6, 7, 8].map(v)} FROM json_each(?2) WHERE NOT EXISTS(SELECT 1 FROM activities a WHERE a.user_id=?1 AND ABS(a.start-${v(2)})<120)`,
    )
      .bind(u.id, JSON.stringify(rows))
      .run();
    return { added: Math.min(rows.length, meta.changes) };
  },
  /* ---------- Commentaires et connexion à Claude ---------- */
  'GET /api/comment': async ({ env, u, url }) => {
    const c = await one(
      env,
      'SELECT k, body, src, created, seen FROM comments WHERE user_id=? AND k=?',
      u.id,
      url.searchParams.get('k') || '',
    );
    return { comment: c ? { ...c, body: JSON.parse(c.body) } : null };
  },
  'POST /api/comments/seen': async ({ env, u, b }) => {
    await exec(env, 'UPDATE comments SET seen=1 WHERE user_id=? AND k=?', u.id, String(b.k));
    return { ok: true };
  },
  'POST /api/comments/delete': async ({ env, u, b }) => {
    await exec(env, 'DELETE FROM comments WHERE user_id=? AND k=?', u.id, String(b.k));
    return { ok: true };
  },
  'POST /api/claude/approve': async ({ env, u, b, url }) => {
    await limit(env, 'approve:' + u.id, 20, 900);
    return oauth.approve(env, u, b, url.origin);
  },
  'POST /api/claude/disconnect': async ({ env, u }) => {
    await exec(env, 'DELETE FROM grants WHERE user_id=?', u.id);
    return { ok: true };
  },
  /* ---------- Coach : Foulée note la demande, puis réveille la tâche Claude de la personne ---------- */
  'POST /api/claude/hook': async ({ env, u, b }) => {
    await limit(env, 'hook:' + u.id, 10, 900);
    if (b.url === null) await coach.unhook(env, u);
    else await coach.setHook(env, u, b);
    await schedule(env, u.id);
    return { ok: true };
  },
  'POST /api/claude/comment': async ({ env, u, b }) => coach.askComment(env, u, b),
  'POST /api/claude/plan': async ({ env, u, b }) => coach.askPlan(env, u, b),
  'POST /api/chat': async ({ env, u, b }) => coach.askChat(env, u, b),
  'POST /api/chat/clear': async ({ env, u }) => {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM chat WHERE user_id=?').bind(u.id),
      env.DB.prepare(`DELETE FROM asks WHERE user_id=? AND kind='chat'`).bind(u.id),
    ]);
    return { ok: true };
  },
  'GET /api/asks': async ({ env, u }) => coach.waiting(env, u),
  'POST /api/asks/retry': async ({ env, u }) => coach.retry(env, u),
  'POST /api/asks/cancel': async ({ env, u, b }) => coach.cancel(env, u, b.id),
  'GET /api/draft': async ({ env, u }) => {
    const r = await one(env, 'SELECT data, created FROM drafts WHERE user_id=?', u.id);
    if (!r) throw new Fail(404, 'Ce plan n’est plus là. Demande-en un nouveau à Claude.');
    return { ...JSON.parse(r.data), created: r.created };
  },
  'POST /api/draft/delete': async ({ env, u }) => {
    await exec(env, 'DELETE FROM drafts WHERE user_id=?', u.id);
    return { ok: true };
  },
  'POST /api/proposals': async ({ env, u, b, par }) => {
    const r = await one(
      env,
      `UPDATE proposals SET status=? WHERE id=? AND user_id=? AND status='new' AND COALESCE(json_extract(data,'$.par'),'')=? RETURNING date, data`,
      b.ok ? 'oui' : 'non',
      String(b.id),
      u.id,
      par || '',
    );
    if (!r) throw new Fail(404, "Cette proposition n'est plus d'actualité.");
    if (!b.ok) return { ok: true };
    const p = JSON.parse(r.data),
      plan = await one(env, 'SELECT id FROM plans WHERE user_id=? AND active=1', u.id),
      W = plan ? await all(env, 'SELECT id, data FROM workouts WHERE user_id=? AND plan_id=? AND date=?', u.id, plan.id, r.date) : [],
      w = p.avant ? W.find(x => x.id === p.avant.id) : null;
    if (p.action === 'renfo') {
      await exec(env, 'INSERT INTO gym VALUES(?,?,?,?,?)', id(), u.id, r.date, JSON.stringify(gymOf(p.apres)), now());
      return { ok: true };
    }
    if (!plan || (p.avant && !w) || (p.action === 'remplacer' && !p.avant && W.length))
      throw new Fail(409, 'Le plan a changé depuis : cette proposition ne peut plus s’appliquer.');
    if (p.action === 'deplacer') await move(env, u, w.id, p.vers);
    else if (p.action === 'repos')
      await exec(env, `UPDATE workouts SET data=json_set(data,'$.skipped',json('true')) WHERE id=? AND user_id=?`, w.id, u.id);
    else {
      const [d, j] = workout({ ...p.apres, date: r.date });
      if (w) await exec(env, 'UPDATE workouts SET data=? WHERE id=? AND user_id=?', j, w.id, u.id);
      else await exec(env, 'INSERT INTO workouts(id,user_id,plan_id,date,data) VALUES(?,?,?,?,?)', id(), u.id, plan.id, d, j);
    }
    return { ok: true };
  },
  /* ---------- Notifications ---------- */
  'GET /api/push/key': async ({ env }) => ({ key: (await push.keys(env)).pub }),
  'POST /api/push/on': async ({ env, u, b, url }) => {
    const s = push.checkSub(env, b.sub),
      i = await sha(s.endpoint);
    if ((await one(env, 'SELECT COUNT(*) n FROM pushsubs WHERE user_id=? AND id<>?', u.id, i)).n >= 6)
      await exec(env, 'DELETE FROM pushsubs WHERE id=(SELECT id FROM pushsubs WHERE user_id=? ORDER BY created LIMIT 1)', u.id);
    await exec(env, `INSERT OR REPLACE INTO kv VALUES('origine',?)`, url.origin);
    await exec(env, 'INSERT OR REPLACE INTO pushsubs VALUES(?,?,?,?)', i, u.id, JSON.stringify(s), now());
    await exec(
      env,
      `UPDATE users SET profile=json_set(profile,'$.notif',json(?)) WHERE id=? AND json_extract(profile,'$.notif') IS NULL`,
      JSON.stringify({ heure: 7, matin: true, bilan: true, semaine: true, claude: true }),
      u.id,
    );
    await schedule(env, u.id);
    return { ok: true };
  },
  'POST /api/push/off': async ({ env, u, b }) => {
    if (b.endpoint) await exec(env, 'DELETE FROM pushsubs WHERE user_id=? AND id=?', u.id, await sha(String(b.endpoint)));
    else await exec(env, 'DELETE FROM pushsubs WHERE user_id=?', u.id);
    await schedule(env, u.id);
    return { ok: true };
  },
  'POST /api/push/test': async ({ env, u }) => {
    await limit(env, 'pushtest:' + u.id, 6, 900);
    return {
      sent: await push.send(env, u.id, { title: 'Foulée', body: 'Les notifications fonctionnent.', url: '/#reglages', tag: 'test' }),
    };
  },
  /* ---------- Partage d'un plan, chaussures, erreurs ---------- */
  'POST /api/shares': async ({ env, u, b, url }) => {
    await limit(env, 'share:' + u.id, 20, 3600);
    const d = JSON.stringify(b.plan || null);
    if (!b.plan || d.length > 300000) throw new Fail(400, 'Plan incorrect.');
    const c = rand(9);
    await exec(env, 'INSERT INTO shares VALUES(?,?,?,?)', await sha(c), u.id, d, now() + 14 * DAY);
    return { link: `${url.origin}/#plan=${c}` };
  },
  'GET /api/share': async ({ env, u, url }) => {
    await limit(env, 'openshare:' + u.id, 60, 3600);
    const r = await one(env, 'SELECT data FROM shares WHERE id=? AND expires>?', await sha(url.searchParams.get('c') || ''), now());
    if (!r) throw new Fail(404, "Ce partage n'existe plus. Demande un nouveau lien.");
    return { plan: JSON.parse(r.data) };
  },
  'POST /api/runs/shoe': async ({ env, u, b }) => {
    const ids = (Array.isArray(b.ids) ? b.ids : []).slice(0, 5).map(String);
    if (!/^[\w-]{0,20}$/.test(b.shoe ?? 'x!')) throw new Fail(400, 'Chaussure inconnue.');
    for (const i of ids)
      await exec(
        env,
        `INSERT INTO runmeta SELECT user_id, id, ?3 FROM activities WHERE user_id=?1 AND id=?2 ON CONFLICT DO UPDATE SET data=json_patch(data,excluded.data)`,
        u.id,
        i,
        JSON.stringify({ shoe: b.shoe }),
      );
    return { ok: true };
  },
  /* Une erreur d'affichage est notée dans le journal technique, sans donnée d'entraînement. */
  'POST /api/oops': async ({ env, u, b }) => {
    await limit(env, 'oops:' + u.id, 20, 3600);
    console.error('navigateur', String(b.where || '').slice(0, 60), String(b.msg || '').slice(0, 400));
    return { ok: true };
  },
  'GET /api/people': async ({ env, u }) => {
    if (!u.admin) throw new Fail(403, 'Réservé à la personne qui gère le groupe.');
    const L = await all(
      env,
      `SELECT u.id, u.name, u.email, u.admin, u.created, u.profile, c.synced cs, g.synced gs, i.synced ist FROM users u LEFT JOIN coros c ON c.user_id=u.id LEFT JOIN garmin g ON g.user_id=u.id LEFT JOIN icu i ON i.user_id=u.id ORDER BY u.created`,
    );
    return {
      people: L.map(({ profile, cs, gs, ist, ...p }) => {
        const { partage, demande } = JSON.parse(profile);
        return {
          ...p,
          watch: cs != null ? 'COROS' : gs != null ? 'Garmin' : ist != null ? 'Intervals.icu' : null,
          synced: cs || gs || ist || null,
          partage: partage || null,
          asked: demande || null,
        };
      }),
    };
  },
  /* Fiche d'un membre : refusée tant qu'il n'a rien partagé. Il voit quand elle a été consultée. */
  'GET /api/people/view': async ({ env, u, url }) => {
    if (!u.admin) throw new Fail(403, 'Réservé à la personne qui gère le groupe.');
    const x = await one(env, 'SELECT * FROM users WHERE id=?', url.searchParams.get('id') || '');
    if (!x) throw new Fail(404, 'Compte introuvable.');
    const r = await people.view(env, x, u);
    await exec(
      env,
      `UPDATE users SET profile=json_set(profile,'$.partage.vu',?) WHERE id=? AND json_extract(profile,'$.partage') IS NOT NULL`,
      now(),
      x.id,
    );
    return r;
  },
  'POST /api/people/ask': async ({ env, u, b, wait }) => {
    if (!u.admin) throw new Fail(403, 'Réservé à la personne qui gère le groupe.');
    const x = await one(env, 'SELECT id, admin FROM users WHERE id=?', String(b.id));
    if (!x || x.admin) throw new Fail(404, 'Compte introuvable.');
    const c = b.coach === true;
    await limit(env, (c ? 'suivi-coach:' : 'suivi:') + x.id, 2, 7 * DAY);
    await exec(env, `UPDATE users SET profile=json_set(profile,?,?) WHERE id=?`, c ? '$.demandeCoach' : '$.demande', now(), x.id);
    const msg = push
      .send(env, x.id, {
        title: c ? `${u.name} veut te donner un avis sur tes séances` : `${u.name} aimerait suivre ton plan`,
        body: 'Tu choisis ce que tu partages dans Foulée.',
        url: '/#jour',
        tag: 'partage',
      })
      .catch(() => 0);
    if (wait) wait(msg);
    else await msg;
    return { ok: true };
  },
  /* Le choix du membre, et lui seul. */
  'POST /api/partage': async ({ env, u, b }) => {
    const old = JSON.parse(u.profile).partage || {},
      answered = typeof b.coach === 'boolean',
      plan = b.plan === true,
      // Un avis porte sur le plan et les séances : sans eux, il s'arrête aussi.
      v = {
        plan,
        forme: b.forme === true,
        coach: plan && (answered ? b.coach : !!old.coach),
        ...(old.vu ? { vu: old.vu } : {}),
        on: now(),
      };
    await exec(
      env,
      `UPDATE users SET profile=json_remove(json_set(profile,'$.partage',json(?)),'$.demande'${answered ? ",'$.demandeCoach'" : ''}) WHERE id=?`,
      JSON.stringify(v.plan || v.forme ? v : { plan: false, forme: false }),
      u.id,
    );
    if (!v.coach) await avis.forget(env, u.id);
    return { ok: true };
  },
  /* Le fichier traverse le serveur sans y être gardé : l'appareil le lit et le met en réserve. */
  'GET /api/trace': ({ env, u, url }) => trace(env, u, url.searchParams.get('id')),
  /* ---------- Avis pour un membre ---------- */
  'POST /api/avis/ask': async ({ env, u, b }) => {
    if (!u.admin) throw new Fail(403, 'Réservé à la personne qui gère le groupe.');
    return coach.askMember(env, u, b);
  },
  'POST /api/avis/send': async ({ env, u, b }) => {
    const { x, k, body } = await avis.send(env, u, b);
    await push
      .notify(env, x.id, 'claude', {
        title: `${u.name} t’a écrit un avis`,
        body: body.resume,
        url: (/^s/i.test(k) ? '/#semaine/' : '/#seance/') + k.slice(2),
        tag: 'avis',
      })
      .catch(() => 0);
    return { ok: true };
  },
  'POST /api/avis/delete': async ({ env, u, b }) => {
    await avis.drop(env, u, b.id);
    return { ok: true };
  },
  /* ---------- Personal coaching : l'athlète donne l'accès, le coach l'accepte ---------- */
  'POST /api/coaching/invite': async ({ env, u, b, url }) => {
    await limit(env, 'coaching:' + u.id, 20, 3600);
    return { link: `${url.origin}/#coaching=${await coaching.invite(env, u, b)}` };
  },
  'POST /api/coaching/uninvite': async ({ env, u }) => {
    await coaching.uninvite(env, u);
    return { ok: true };
  },
  'POST /api/coaching/accept': async ({ env, u, b, wait }) => {
    const p = await coaching.accept(env, u, b.c);
    wait(hello(env, p.id, u.name));
    return { id: p.id, name: p.name };
  },
  'POST /api/coaching/rights': async ({ env, u, b }) => {
    await coaching.change(env, u, b);
    return { ok: true };
  },
  'POST /api/coaching/end': async ({ env, u, b }) => {
    await coaching.end(env, u, b);
    return { ok: true };
  },
  'POST /api/coaching/read': async ({ env, u }) => {
    await exec(env, 'UPDATE coaching SET read=? WHERE athlete=?', now(), u.id);
    return { ok: true };
  },
  'POST /api/invite': async ({ env, u, b, url }) => {
    if (!u.admin) throw new Fail(403, 'Réservé à la personne qui gère le groupe.');
    const c = rand(18),
      reset = b.user ? String(b.user) : null;
    await env.DB.prepare('INSERT INTO codes VALUES(?,?,?,?)')
      .bind(await sha(c), reset ? 'reset' : 'invite', reset || u.id, now() + (reset ? 1 : 14) * DAY)
      .run();
    return { link: `${url.origin}/#${reset ? 'reset' : 'invitation'}=${c}` };
  },
  'POST /api/people/remove': async ({ env, u, b }) => {
    if (!u.admin) throw new Fail(403, 'Réservé à la personne qui gère le groupe.');
    if (b.id === u.id) throw new Fail(400, 'Supprime ton propre compte depuis les réglages.');
    const x = await env.DB.prepare('SELECT * FROM users WHERE id=?').bind(String(b.id)).first();
    if (x) {
      await coros.disconnect(env, x);
      await icu.disconnect(env, x);
      await wipe(env, x.id);
    }
    return { ok: true };
  },
  'GET /api/export': async ({ env, u }) => {
    const out = {
      exporte_le: new Date().toISOString(),
      compte: { nom: u.name, email: u.email, profil: JSON.parse(u.profile), accord_donne_le: new Date(u.consent_at * 1000).toISOString() },
    };
    for (const t of EXPORT) out[t] = await all(env, `SELECT * FROM ${t} WHERE user_id=?`, u.id);
    out.coachs = await all(
      env,
      'SELECT x.name, c.rights, c.created, c.seen, c.log FROM coaching c JOIN users x ON x.id=c.coach WHERE c.athlete=?',
      u.id,
    );
    out.messages_comme_coach = await all(env, 'SELECT role, text, day, created FROM cchat WHERE coach=?', u.id);
    return json(out, 200, { 'Content-Disposition': 'attachment; filename="foulee-mes-donnees.json"' });
  },
  'POST /api/account/delete': async ({ env, req, u, b }) => {
    if (!same(await sha(u.salt + keyOf(b)), u.pw)) throw new Fail(401, 'Mot de passe incorrect.');
    await coros.disconnect(env, u);
    await icu.disconnect(env, u);
    await wipe(env, u.id);
    return json({ ok: true }, 200, { 'Set-Cookie': cookie(req, '', 0) });
  },
};
export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url),
      p = url.pathname,
      special = p === '/mcp' || p.startsWith('/oauth/') || p.startsWith('/.well-known/oauth-') || p === '/.well-known/openid-configuration';
    // Fichier partagé vers Foulée alors que l'appli n'est pas encore installée en arrière-plan.
    if (p === '/partager') return Response.redirect(url.origin + '/#partage=0', 303);
    if (!special && !p.startsWith('/api/')) return env.ASSETS.fetch(req);
    try {
      await schema(env.DB);
      if (p === '/mcp') return await mcp(env, req, url, x => ctx.waitUntil(x));
      if (special) return await oauth.route(env, req, url);
      const key = req.method + ' ' + p;
      const back = key === 'GET /api/coros/callback' ? ['coros', coros] : key === 'GET /api/icu/callback' ? ['icu', icu] : null;
      if (back) {
        let msg = 'ok';
        try {
          const u = await userOf(env, req);
          if (!u) throw new Fail(401, 'Reconnecte-toi puis recommence.');
          await back[1].callback(env, u, url.searchParams);
        } catch (e) {
          console.error('callback', e.message);
          msg = e instanceof Fail ? e.message : 'La connexion a échoué.';
        }
        return new Response(null, {
          status: 302,
          headers: { Location: `/#${back[0]}=` + encodeURIComponent(msg), 'Cache-Control': 'no-store' },
        });
      }
      let b = {};
      if (req.method === 'POST') {
        if (req.headers.get('Origin') !== url.origin) throw new Fail(403, 'Origine refusée.');
        const raw = await req.text();
        if (raw.length > 3e6) throw new Fail(413, 'Envoi trop volumineux.');
        try {
          b = raw ? JSON.parse(raw) : {};
        } catch {
          throw new Fail(400, 'Demande illisible.');
        }
        if (!b || typeof b !== 'object') b = {};
      }
      const x = { env, req, url, b, ip: req.headers.get('CF-Connecting-IP') || 'local', wait: f => ctx.waitUntil(f) };
      let h = Object.hasOwn(open_, key) && open_[key];
      if (!h) {
        h = Object.hasOwn(priv, key) ? priv[key] : key === 'POST /api/coaching/comment' && req.headers.get('X-Athlete') ? serve : null;
        if (!h) throw new Fail(404, 'Adresse inconnue.');
        x.u = await userOf(env, req);
        if (!x.u) throw new Fail(401, 'Connecte-toi.');
        // Le coach agit chez un athlète : seules les actions prévues passent, sur les données que l'athlète partage.
        const as = req.headers.get('X-Athlete');
        if (as && key !== 'POST /api/oops' && key !== 'POST /api/logout') h = y => serve(y, key, as, priv);
      }
      // Le travail va à son terme même si la page est fermée entre-temps : une synchronisation coupée resterait verrouillée.
      const work = Promise.resolve(h(x));
      ctx.waitUntil(
        work.then(
          () => {},
          () => {},
        ),
      );
      const r = await work;
      return r instanceof Response ? r : json(r);
    } catch (e) {
      if (!(e instanceof Fail)) console.error(e.stack || e);
      return json(
        { error: e instanceof Fail ? e.message : 'Erreur du serveur. Réessaie dans un instant.' },
        e instanceof Fail ? e.status : 500,
      );
    }
  },
  async scheduled(ev, env) {
    await schema(env.DB);
    await tick(env);
  },
};
