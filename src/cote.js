// Ce qu'un coach peut faire chez un athlète : la liste est fermée, et chaque adresse absente d'ici est refusée.
// own : les actions de l'appli, rejouées sur le compte de l'athlète une fois nettoyées.
import { Fail, now, all, isDate, limit } from './util.js';
import { link, view, record, seen } from './coaching.js';
import { loadAs, commentBody } from './claude.js';
import * as coach from './coach.js';
import * as avis from './avis.js';
import * as push from './push.js';
import * as X from '../public/lib/context.js';
import { fDay, monday } from '../public/lib/plan.js';
const day = d => fDay(d, { day: 1, month: 'long' });
const get = (env, r, id) => env.DB.prepare('SELECT date, data FROM workouts WHERE id=? AND user_id=?').bind(String(id), r.athlete).first();
/* Le ressenti, les notes et l'itinéraire restent ceux de l'athlète, quoi que le coach envoie. */
const theirs = (w, old) => {
  const { note, rpe, route, ...x } = w || {},
    o = old ? JSON.parse(old.data) : {};
  return { ...x, ...Object.fromEntries(['note', 'rpe', 'route'].filter(k => o[k]).map(k => [k, o[k]])) };
};
const W = w => `« ${String(w?.title || 'Séance').slice(0, 80)} », ${isDate(w?.date) ? day(w.date) : ''}`;
const EDIT = {
  'POST /api/plans': async ({ b }) => [
    { ...b, workouts: Array.isArray(b.workouts) ? b.workouts.map(w => theirs(w)) : b.workouts, meta: { ...b.meta, coach: undefined } },
    `Nouveau plan : « ${String(b.meta?.name || 'sans nom').slice(0, 60)} »`,
  ],
  'POST /api/plans/activate': async ({ b }) => [{ id: b.id }, 'Changement de plan en cours'],
  'POST /api/plans/update': async ({ env, r, b }) => {
    const L = Array.isArray(b.workouts) ? b.workouts.slice(0, 261) : [],
      old = L.length
        ? await all(
            env,
            'SELECT id, data FROM workouts WHERE user_id=? AND id IN (SELECT value FROM json_each(?))',
            r.athlete,
            JSON.stringify(L.map(w => String(w.id))),
          )
        : [],
      by = Object.fromEntries(old.map(o => [o.id, o])),
      { coach: _, ...meta } = b.meta || {};
    return [
      { id: b.id, meta, workouts: L.map(w => theirs(w, by[w.id])) },
      L.length ? `Plan ajusté : ${L.length} séance${L.length > 1 ? 's' : ''}` : 'Informations du plan modifiées',
    ];
  },
  'POST /api/workouts': async ({ b }) => [{ workout: theirs(b.workout) }, `Ajoutée : ${W(b.workout)}`],
  'POST /api/workouts/save': async ({ env, r, b }) => {
    const o = await get(env, r, b.workout?.id),
      was = o && JSON.parse(o.data).title,
      w = b.workout;
    return [
      { workout: theirs(w, o) },
      w?.skipped ? `Annulée : ${W(w)}` : was && was !== w?.title ? `« ${was.slice(0, 80)} » devient ${W(w)}` : `Modifiée : ${W(w)}`,
    ];
  },
  'POST /api/workouts/move': async ({ env, r, b }) => {
    const o = await get(env, r, b.id);
    return [
      { id: b.id, date: b.date, add: b.add },
      `Déplacée au ${isDate(b.date) ? day(b.date) : ''} : ${o ? W({ ...JSON.parse(o.data), date: o.date }) : ''}`,
    ];
  },
  'POST /api/workouts/delete': async ({ env, r, b }) => {
    const o = await get(env, r, b.id);
    return [{ id: b.id }, o && `Supprimée : ${W({ ...JSON.parse(o.data), date: o.date })}`];
  },
  'POST /api/gym/save': async ({ env, r, b }) => {
    if (b.model) throw new Fail(403, 'Les modèles de renforcement restent ceux de l’athlète.');
    const g = b.session || {},
      o = g.id && (await env.DB.prepare('SELECT data FROM gym WHERE id=? AND user_id=?').bind(String(g.id), r.athlete).first()),
      k = o ? JSON.parse(o.data) : {};
    return [
      { dates: b.dates, session: { ...g, done: k.done || null, note: k.note || '' } },
      `Renforcement : ${W({ title: g.title, date: b.dates?.[0] || g.date })}`,
    ];
  },
  'POST /api/gym/delete': async ({ env, r, b }) => {
    const ids = (Array.isArray(b.ids) ? b.ids : [b.id]).slice(0, 30).map(String),
      L = await all(
        env,
        `SELECT id FROM gym WHERE user_id=? AND json_extract(data,'$.done') IS NULL AND id IN (SELECT value FROM json_each(?))`,
        r.athlete,
        JSON.stringify(ids),
      );
    if (!L.length) throw new Fail(400, 'Une séance déjà faite ne peut pas être supprimée.');
    return [{ ids: L.map(x => x.id) }, 'Renforcement supprimé'];
  },
  'POST /api/proposals': async ({ b }) => [{ id: b.id, ok: b.ok }, b.ok ? 'Proposition de Claude appliquée' : null],
};
const text = s =>
  String(s || '')
    .replace(/\r/g, '')
    .trim();
/* Un mot écrit à la main : la première phrase sert de titre. */
export function split(s) {
  const t = text(s),
    m = t.match(/^[^\n]{1,180}?[.!?…](?=\s|$)/)?.[0] || t.split('\n')[0].slice(0, 180);
  return { resume: m, texte: t.slice(m.length).trim() };
}
async function comment({ env, u, r, b }) {
  const { S, D } = await loadAs(env, u, r),
    wk = b.week,
    d = !wk && isDate(b.date) ? X.dayOf(S, D, b.date) : null;
  if (wk ? !isDate(wk) || monday(wk) !== wk || !X.active(S, wk) : !d || (!d.act && !X.did(S, d.date)))
    throw new Fail(400, 'Aucune sortie à commenter à cette date.');
  if (!text(b.texte) || text(b.texte).length > 2500) throw new Fail(400, 'Écris ton avis, en 2500 caractères au plus.');
  return avis.write(env, u, r.x, wk ? 's:' + wk : 'j:' + d.date, { ...split(b.texte), conseil: '', main: true });
}
const tellAvis = (env, u, r, k, resume) =>
  push.notify(env, r.athlete, 'coach', {
    title: `${u.name} t’a écrit un avis`,
    body: resume,
    url: (/^s/i.test(k) ? '/#semaine/' : '/#seance/') + k.slice(2),
    tag: 'avis',
  });
const waiting = async (env, u, r) => {
  const { asks } = await coach.waiting(env, u);
  return { asks: asks.filter(a => ['ath', 'member'].includes(a.kind) && a.k.startsWith(r.athlete + '|')).map(seen) };
};
/* [droit nécessaire, action] */
const OWN = {
  'GET /api/state': [
    null,
    async ({ env, u, r }) => {
      if (now() - (r.seen || 0) > 600)
        await env.DB.prepare('UPDATE coaching SET seen=? WHERE coach=? AND athlete=?').bind(now(), u.id, r.athlete).run();
      return view(env, u, r);
    },
  ],
  'GET /api/comment': [
    null,
    async ({ env, r, url }) => {
      const c = await env.DB.prepare('SELECT k, body, src, created, 1 seen FROM comments WHERE user_id=? AND k=?')
        .bind(r.athlete, url.searchParams.get('k') || '')
        .first();
      return { comment: c && (c.src === 'proche' || (r.rights.ressenti && r.rights.forme)) ? { ...c, body: JSON.parse(c.body) } : null };
    },
  ],
  'POST /api/comments/seen': [null, async () => ({ ok: true })],
  /* Un coach n'efface que ses propres avis. */
  'POST /api/comments/delete': [
    null,
    async ({ env, u, r, b }) => {
      const x = await env.DB.prepare(`DELETE FROM comments WHERE user_id=? AND k=? AND json_extract(body,'$.par')=? RETURNING k`)
        .bind(r.athlete, String(b.k), u.id)
        .first();
      if (!x) throw new Fail(403, 'Tu peux supprimer seulement tes propres avis.');
      return { ok: true };
    },
  ],
  'POST /api/coaching/comment': [
    null,
    async x => {
      const k = await comment(x),
        body = split(x.b.texte);
      await tellAvis(x.env, x.u, x.r, k, body.resume).catch(() => 0);
      return { ok: true };
    },
  ],
  'GET /api/draft': [
    'claude',
    async ({ r }) => {
      if (!r.draft) throw new Fail(404, 'Ce plan n’est plus là. Demande-en un nouveau à Claude.');
      return JSON.parse(r.draft);
    },
  ],
  'POST /api/draft/delete': [
    'claude',
    async ({ env, u, r }) => {
      await env.DB.prepare('UPDATE coaching SET draft=NULL WHERE coach=? AND athlete=?').bind(u.id, r.athlete).run();
      return { ok: true };
    },
  ],
  'POST /api/chat': ['claude', ({ env, u, r, b }) => coach.askChat(env, u, b, r)],
  'POST /api/chat/clear': [
    'claude',
    async ({ env, u, r }) => {
      await env.DB.batch([
        env.DB.prepare('DELETE FROM cchat WHERE coach=? AND athlete=?').bind(u.id, r.athlete),
        env.DB.prepare(`DELETE FROM asks WHERE user_id=? AND kind='ath' AND k LIKE ?`).bind(u.id, r.athlete + '|chat|%'),
      ]);
      return { ok: true };
    },
  ],
  'POST /api/claude/plan': [
    'claude',
    ({ env, u, r, b }) => {
      if (!r.rights.edit) throw new Fail(403, `${r.x.name} ne t’a pas donné le droit de modifier son plan.`);
      return coach.askPlan(env, u, b, r);
    },
  ],
  'POST /api/claude/comment': ['claude', ({ env, u, r, b }) => coach.askMember(env, u, { id: r.athlete, date: b.date, week: b.week })],
  'GET /api/asks': ['claude', ({ env, u, r }) => waiting(env, u, r)],
  'POST /api/asks/retry': ['claude', ({ env, u }) => coach.retry(env, u)],
  'POST /api/asks/cancel': ['claude', ({ env, u, b }) => coach.cancel(env, u, b.id)],
  'POST /api/avis/send': [
    'claude',
    async ({ env, u, r, b }) => {
      commentBody(b);
      const a = await env.DB.prepare('SELECT 1 FROM avis WHERE id=? AND author=? AND user_id=?')
        .bind(+b.id || 0, u.id, r.athlete)
        .first();
      if (!a) throw new Fail(404, 'Cet avis n’existe plus.');
      const { k, body } = await avis.send(env, u, b);
      await tellAvis(env, u, r, k, body.resume).catch(() => 0);
      return { ok: true };
    },
  ],
  'POST /api/avis/delete': ['claude', async ({ env, u, b }) => (await avis.drop(env, u, b.id), { ok: true })],
};
export async function serve(x, key, athlete, priv) {
  const own = Object.hasOwn(OWN, key) && OWN[key],
    edit = !own && Object.hasOwn(EDIT, key) && EDIT[key];
  const r = await link(x.env, x.u.id, athlete, own ? own[0] : edit ? 'edit' : null);
  if (own) return own[1]({ ...x, r });
  if (!edit) throw new Fail(403, `Seul ${r.x.name} peut faire ça, depuis son propre compte.`);
  await limit(x.env, `cote:${x.u.id}`, 300, 3600);
  const [b, say] = await edit({ ...x, r }),
    out = await priv[key]({ ...x, u: r.x, b, par: x.u.id });
  if (say && (await record(x.env, r, say)))
    x.wait(
      push
        .notify(x.env, r.athlete, 'coach', { title: `${x.u.name} a modifié ton plan`, body: say, url: '/#jour', tag: 'coaching' })
        .catch(() => 0),
    );
  return out;
}
