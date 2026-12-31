// Avis sur la séance d'un membre. Qui gère le groupe le demande à son propre Claude, le relit, puis l'envoie.
// Rien ne part sans l'accord du membre, ni sans relecture. Les données d'un membre ne sont jamais mêlées à celles d'un autre.
import { Fail, now, all } from './util.js';
import { load, loadAs, commentBody, isDay } from './claude.js';
import { link } from './coaching.js';
import * as X from '../public/lib/context.js';
import { addDays, monday } from '../public/lib/plan.js';
export const agreed = x => {
  const p = JSON.parse(x.profile).partage;
  return !!(p?.plan && p.coach);
};
/* Deux accords possibles : le personal coaching (r), ou le partage avec qui gère le groupe. */
const member = async (env, id, u) => {
  const x = await env.DB.prepare('SELECT * FROM users WHERE id=?').bind(String(id)).first();
  if (!x) throw new Fail(404, 'Compte introuvable.');
  const r = await link(env, u.id, x.id, 'claude').catch(() => null);
  if (r) return Object.assign(x, { r });
  if (!u.admin || !agreed(x)) throw new Fail(403, `${x.name} n’a pas donné son accord pour que tu demandes des avis à Claude.`);
  return x;
};
/* Ce que Claude peut lire d'un membre : ni ressenti, ni notes, ni discussion, ni motif d'une adaptation. Sommeil et VFC seulement si la forme est partagée. */
async function file(env, x, u) {
  if (x.r) return loadAs(env, u, x.r);
  const L = await load(env, x),
    { S } = L;
  [...S.workouts, ...S.cross].forEach(w => {
    w.rpe = w.note = null;
    w.why = '';
  });
  S.gym.forEach(g => {
    g.note = null;
    if (g.done) g.done.rpe = null;
  });
  S.others = [];
  S.comments = [];
  S.chat = [];
  if (JSON.parse(x.profile).partage.forme) Object.values(S.daily).forEach(d => (d.feel = null));
  else {
    S.daily = {};
    ['coros', 'garmin', 'icu'].forEach(b => S.user.profile[b] && delete S.user.profile[b].vo2max);
  }
  return L;
}
/* k : « j:date » ou « s:lundi ». Rend la clé de la demande. */
export async function check(env, u, b) {
  const x = await member(env, b.id, u),
    { S, D } = await file(env, x, u),
    wk = b.week,
    d = isDay(b.date) ? X.dayOf(S, D, b.date) : null;
  if (wk ? !isDay(wk) || monday(wk) !== wk || !X.active(S, wk) : !d?.act && !(d && X.did(S, d.date)))
    throw new Fail(400, `Aucune sortie de ${x.name} à commenter à cette date.`);
  const k = wk ? 's:' + wk : 'j:' + d.date;
  await free(env, x, k);
  return `${x.id}|${k}`;
}
/* Un commentaire que le membre tient de son propre coach n'est jamais remplacé. */
async function free(env, x, k) {
  if (x.r) return; // un coach choisi par l'athlète écrit à part, sans rien remplacer
  const c = await env.DB.prepare('SELECT src FROM comments WHERE user_id=? AND k=?').bind(x.id, k).first();
  if (c && c.src !== 'proche') throw new Fail(409, `${x.name} a déjà un avis de son propre coach pour cette date.`);
}
export async function brief(env, u, a, left) {
  const [id, k] = a.k.split('|');
  let x;
  try {
    x = await member(env, id, u);
  } catch {
    // Accord retiré ou compte supprimé entre-temps.
    await env.DB.prepare('DELETE FROM asks WHERE id=?').bind(a.id).run();
    return null;
  }
  const { S, D, today } = await file(env, x, u),
    d = k.slice(2),
    wk = k[0] === 's';
  return `ATTENTION : cette demande concerne ${x.name}, pas ${u.name}. Toutes les données ci-dessous sont celles de ${x.name}, et de personne d'autre.
${u.name} te demande un avis pour ${x.name}, le relira, puis le lui enverra.

# Demande ${a.id} : ${wk ? `bilan de la semaine du ${d}` : `avis sur la séance du ${d}`} de ${x.name}
- Écris à ${x.name}, en tutoyant, à partir de ses seules données. Ne parle jamais des séances, du niveau ou des objectifs de ${u.name}, et ne compare pas les deux.
- N'utilise ni voir_seance, ni voir_forme, ni voir_plan, ni commenter_seance, ni commenter_semaine, ni proposer_modification, ni proposer_renfo : ces outils concernent ${u.name}.
- Termine par avis_membre avec demande=${a.id} et prenom="${x.name}".
${left ? `- Rappelle ensuite demandes_du_coach : ${left} autre(s) demande(s) attendent.` : '- Puis arrête-toi.'}

# Données de ${x.name}
${X.formText(S, D, today)}

${wk ? X.weekText(S, D, d, today) : X.dossier(S, D, d, today)}

## Prochaines séances de ${x.name}
${X.planText(S, D, today, addDays(today, 14))}`;
}
const same = (a, b) =>
  String(a || '')
    .trim()
    .toLowerCase() === b.trim().toLowerCase();
/* La réponse de Claude : rattachée au membre par la demande, jamais par ce que Claude écrit. Le prénom sert de contrôle. */
export async function keep(env, u, a) {
  const q = await env.DB.prepare(`SELECT * FROM asks WHERE id=? AND user_id=? AND kind='member'`)
    .bind(+a.demande || 0, u.id)
    .first();
  if (!q) throw new Fail(400, 'Cette demande n’attend plus d’avis. Rien à faire de plus.');
  const [id, k] = q.k.split('|'),
    x = await member(env, id, u);
  if (!same(a.prenom, x.name))
    throw new Fail(
      400,
      `La demande ${q.id} concerne ${x.name}. Vérifie que ton avis parle bien de ses séances, puis renvoie-le avec prenom="${x.name}".`,
    );
  const b = commentBody(a);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM avis WHERE user_id=? AND author=? AND k=?').bind(x.id, u.id, k),
    env.DB.prepare('INSERT INTO avis(user_id,author,k,body,created) VALUES(?,?,?,?,?)').bind(x.id, u.id, k, JSON.stringify(b), now()),
    env.DB.prepare('DELETE FROM asks WHERE id=?').bind(q.id),
  ]);
  return { name: x.name, b };
}
export async function send(env, u, b) {
  const a = await env.DB.prepare('SELECT * FROM avis WHERE id=? AND author=?')
    .bind(+b.id || 0, u.id)
    .first();
  if (!a) throw new Fail(404, 'Cet avis n’existe plus.');
  const x = await member(env, a.user_id, u),
    body = { ...commentBody(b), de: u.name };
  await free(env, x, a.k);
  if (x.r) {
    const k = await write(env, u, x, a.k, body);
    await env.DB.prepare('DELETE FROM avis WHERE id=?').bind(a.id).run();
    return { x, k, body };
  }
  await env.DB.batch([
    env.DB.prepare(`INSERT OR REPLACE INTO comments VALUES(?,?,?,'proche',?,0)`).bind(x.id, a.k, JSON.stringify(body), now()),
    env.DB.prepare('DELETE FROM avis WHERE id=?').bind(a.id),
  ]);
  return { x, k: a.k, body };
}
/* L'avis d'un personal coach a sa propre place (J: ou S:), à côté de celui de Claude. */
export async function write(env, u, x, k, body) {
  const at = k[0].toUpperCase() + k.slice(1),
    old = await env.DB.prepare('SELECT body FROM comments WHERE user_id=? AND k=?').bind(x.id, at).first(),
    o = old && JSON.parse(old.body);
  if (o && o.par !== u.id) throw new Fail(409, `${o.de} a déjà laissé un avis à cette date.`);
  await env.DB.prepare(`INSERT OR REPLACE INTO comments VALUES(?,?,?,'proche',?,0)`)
    .bind(x.id, at, JSON.stringify({ ...body, de: u.name, par: u.id }), now())
    .run();
  return at;
}
export const drop = (env, u, id) =>
  env.DB.prepare('DELETE FROM avis WHERE id=? AND author=?')
    .bind(+id || 0, u.id)
    .run();
/* Accord retiré : les brouillons et les demandes en cours disparaissent. */
export const forget = (env, uid) =>
  env.DB.batch([
    env.DB.prepare('DELETE FROM avis WHERE user_id=?1 AND author NOT IN (SELECT coach FROM coaching WHERE athlete=?1)').bind(uid),
    env.DB.prepare(
      `DELETE FROM asks WHERE kind='member' AND k LIKE ?1||'|%' AND user_id NOT IN (SELECT coach FROM coaching WHERE athlete=?1)`,
    ).bind(uid),
  ]);
/* Les sorties récentes du membre, et où en est leur avis. */
export async function recent(env, u, x, S, D, today) {
  const C = await all(env, 'SELECT k, src FROM comments WHERE user_id=?', x.id),
    src = k => C.find(c => c.k === k)?.src || null,
    days = [...new Set(S.runs.filter(r => r.date >= addDays(today, -10)).map(r => r.date))].sort().reverse(),
    m = addDays(monday(today), -7),
    weeks = [monday(today), m].filter(w => S.runs.some(r => r.date >= w && r.date <= addDays(w, 6)));
  return {
    days: days.map(d => {
      const { w, act } = X.dayOf(S, D, d);
      return { d, title: w?.title || 'Sortie libre', km: Math.round(act.km * 10) / 10, src: src('j:' + d) };
    }),
    weeks: weeks.map(w => ({ d: w, src: src('s:' + w) })),
  };
}
