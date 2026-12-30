// Le coach : la personne écrit dans Foulée, une tâche de son compte Claude se réveille, lit la demande par le connecteur et y répond.
// Rien n'est facturé à part : ces réveils comptent dans l'abonnement Claude de la personne.
import { Fail, seal, open, now, all, limit, DAY } from './util.js';
import { load, isDay, text } from './claude.js';
import { check, brief } from './avis.js';
import * as X from '../public/lib/context.js';
import { addDays, monday, diffDays, GOALS } from '../public/lib/plan.js';
import { PROMPT } from '../public/lib/import.js';
const BASE = 'https://api.anthropic.com/v1/claude_code/routines/',
  AGAIN = 300; // une demande prise sans réponse redevient disponible après ce délai
export const HELLO = 'Bonjour coach ! Où en est ma forme, et quelle est ma prochaine séance importante ?';

/* ---------- Réveiller la tâche ---------- */
async function wake(env, h) {
  const url = env.CLAUDE_TEST_URL ? h.url.replace('https://api.anthropic.com', env.CLAUDE_TEST_URL) : h.url,
    r = await fetch(url, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + h.token, 'anthropic-version': '2026-10-21', 'Content-Type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(25000),
    }).catch(() => null);
  if (!r) throw new Fail(504, 'Claude ne répond pas. Réessaie dans un instant.');
  await r.body?.cancel().catch(() => {});
  if (r.ok) return;
  const lost = {
    400: 'Ta tâche Claude est en pause ou mal réglée. Vérifie-la dans Claude.',
    401: 'Claude refuse le jeton de ta tâche. Crée-en un nouveau et colle-le dans les réglages.',
    403: 'Ton compte Claude ne permet pas ce déclenchement. Il faut un abonnement payant avec Claude Code sur le web.',
    404: 'Ta tâche Claude n’existe plus. Recrée-la, puis colle sa nouvelle adresse dans les réglages.',
  }[r.status];
  if (lost) throw Object.assign(new Fail(409, lost), { lost: true });
  if (r.status === 429) {
    const m = Math.ceil(+r.headers.get('Retry-After') / 60);
    throw new Fail(
      429,
      `Ton abonnement Claude a atteint sa limite pour le moment.${m > 0 ? ` Réessaie dans ${m > 90 ? Math.round(m / 60) + ' h' : m + ' min'}.` : ' Réessaie plus tard.'}`,
    );
  }
  throw new Fail(503, 'Claude est très demandé. Réessaie dans quelques minutes.');
}
export async function fire(env, uid) {
  const h = await env.DB.prepare(
    'SELECT data, error FROM hook WHERE user_id=?1 AND EXISTS(SELECT 1 FROM grants WHERE user_id=?1 AND expires>?2)',
  )
    .bind(uid, now())
    .first();
  if (!h) throw new Fail(400, "Active d'abord le coach.");
  await limit(env, 'coach:' + uid, 28, 3600);
  try {
    await wake(env, JSON.parse(await open(env, h.data)));
    if (h.error) await env.DB.prepare('UPDATE hook SET error=NULL WHERE user_id=?').bind(uid).run();
  } catch (e) {
    if (e.lost) await env.DB.prepare('UPDATE hook SET error=? WHERE user_id=?').bind(e.message, uid).run();
    throw e;
  }
}
/* L'adresse et le jeton sont retrouvés même au milieu d'un texte collé en entier. */
export async function setHook(env, u, b) {
  const all_ = `${b.url || ''} ${b.token || ''}`,
    id = all_.match(/\/routines\/(trig_[\w-]{6,80})/)?.[1],
    token = all_.match(/sk-ant-oat[\w-]{12,300}/)?.[0];
  if (!id) throw new Fail(400, 'L’adresse doit ressembler à https://api.anthropic.com/v1/claude_code/routines/trig_…/fire.');
  if (!token) throw new Fail(400, 'Le jeton commence par sk-ant-oat. Copie-le en entier depuis Claude.');
  if (!(await env.DB.prepare('SELECT 1 FROM grants WHERE user_id=? AND expires>?').bind(u.id, now()).first()))
    throw new Fail(400, 'Relie d’abord Foulée à Claude avec le connecteur (étape 1).');
  const h = { url: `${BASE}${id}/fire`, token },
    n = await note(env, u.id, 'chat', '', { text: HELLO });
  // Le premier réveil sert d'essai : on ne garde que des réglages qui marchent.
  try {
    await wake(env, h);
  } catch (e) {
    await drop(env, u.id, n);
    throw e;
  }
  await env.DB.prepare('INSERT OR REPLACE INTO hook VALUES(?,?,NULL,?,?)')
    .bind(u.id, await seal(env, JSON.stringify(h)), now(), now())
    .run();
}
export const unhook = (env, u) => env.DB.batch(['hook', 'asks'].map(t => env.DB.prepare(`DELETE FROM ${t} WHERE user_id=?`).bind(u.id)));

/* ---------- Les demandes ---------- */
async function note(env, uid, kind, k, data = {}) {
  if (kind === 'chat') {
    const m = await env.DB.prepare(`INSERT INTO chat(user_id,role,text,day,created) VALUES(?,'user',?,?,?) RETURNING id`)
      .bind(uid, data.text, k || null, now())
      .first();
    data = { msg: m.id };
  }
  return env.DB.prepare('INSERT INTO asks(user_id,kind,k,data,created) VALUES(?,?,?,?,?) RETURNING id, kind, k, created, taken, data')
    .bind(uid, kind, k, JSON.stringify(data), now())
    .first();
}
/* Une demande abandonnée emporte son message : la personne le retrouve dans la zone de saisie. */
async function drop(env, uid, a) {
  const msg = a.kind === 'chat' && JSON.parse(a.data || '{}').msg;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM asks WHERE id=? AND user_id=?').bind(a.id, uid),
    env.DB.prepare('DELETE FROM chat WHERE id=? AND user_id=?').bind(msg || 0, uid),
  ]);
}
async function request(env, uid, kind, k, data) {
  if (kind !== 'chat') {
    const old = await env.DB.prepare('SELECT id, created FROM asks WHERE user_id=? AND kind=? AND k=? ORDER BY id DESC')
      .bind(uid, kind, k)
      .first();
    if (old && now() - old.created < 240) return { ok: true };
    if (old) await env.DB.prepare('DELETE FROM asks WHERE id=?').bind(old.id).run();
  }
  const a = await note(env, uid, kind, k, data);
  try {
    await fire(env, uid);
  } catch (e) {
    await drop(env, uid, a);
    throw e;
  }
  return { ok: true };
}
export async function askChat(env, u, b) {
  const t = text(b.text, 2000, 'Message', true);
  return request(env, u.id, 'chat', isDay(b.day) ? b.day : '', { text: t });
}
export async function askComment(env, u, b) {
  const { S, D } = await load(env, u);
  if (b.week) {
    if (!isDay(b.week) || monday(b.week) !== b.week || !X.active(S, b.week))
      throw new Fail(400, "Il n'y a pas de sortie cette semaine-là.");
    return request(env, u.id, 'week', b.week);
  }
  if (!isDay(b.date)) throw new Fail(400, 'Date incorrecte.');
  const d = X.dayOf(S, D, b.date);
  if (!d.act && !X.did(S, d.date)) throw new Fail(400, "Il n'y a pas de sortie à commenter ce jour-là.");
  return request(env, u.id, 'comment', d.date);
}
export async function askPlan(env, u, b) {
  const today = (await load(env, u, 1)).today,
    o = {
      goal: GOALS[b.goal] ? b.goal : 'forme',
      name: text(b.name, 60, 'Nom'),
      date: isDay(b.date) ? b.date : null,
      target: b.target > 600 && b.target < 70000 ? Math.round(b.target) : null,
      days: Math.max(2, Math.min(GOALS[b.goal]?.cross ? 12 : 7, b.days | 0 || 4)),
      hours: Math.max(0, Math.min(30, Math.round(+b.hours || 0))),
      km: Math.max(0, Math.min(250, Math.round(+b.km || 0))),
      more: text(b.more, 1200, 'Précisions'),
    };
  if (o.date && (diffDays(today, o.date) < 10 || diffDays(today, o.date) > 250))
    throw new Fail(400, 'Choisis une course entre 10 jours et 8 mois.');
  return request(env, u.id, 'plan', '', o);
}
/* Pour un membre qui a donné son accord. */
export const askMember = async (env, u, b) => request(env, u.id, 'member', await check(env, b));
/* Après une synchronisation : un seul réveil pour tout ce qui vient d'arriver. */
export async function auto(env, uid, L) {
  const ids = [];
  for (const [kind, k] of L)
    if (!(await env.DB.prepare('SELECT 1 FROM asks WHERE user_id=? AND kind=? AND k=?').bind(uid, kind, k).first()))
      ids.push(await note(env, uid, kind, k));
  if (!ids.length) return;
  try {
    await fire(env, uid);
  } catch (e) {
    for (const a of ids) await drop(env, uid, a);
    throw e;
  }
}
export const waiting = async (env, u) => {
  await env.DB.prepare('UPDATE hook SET seen=? WHERE user_id=?').bind(now(), u.id).run();
  return {
    asks: await all(env, 'SELECT id, kind, k, created, taken FROM asks WHERE user_id=? AND created>? ORDER BY id', u.id, now() - DAY),
  };
};
export async function retry(env, u) {
  await fire(env, u.id);
  await env.DB.prepare('UPDATE asks SET created=?, taken=NULL WHERE user_id=?').bind(now(), u.id).run();
  return { ok: true };
}
export async function cancel(env, u, id) {
  const a = await env.DB.prepare('SELECT * FROM asks WHERE id=? AND user_id=?')
    .bind(+id || 0, u.id)
    .first();
  if (a) await drop(env, u.id, a);
  return { ok: true };
}

/* ---------- Côté Claude ---------- */
const said = (S, n) =>
  S.comments
    .slice(0, n)
    .map(
      c =>
        `- ${c.k.slice(2)}${c.k[0] === 's' ? ' (semaine)' : ''} : ${c.body.resume}${c.body.conseil ? ` Conseil : ${c.body.conseil}` : ''}`,
    );
/* Rend tout ce qui attend, avec les données utiles, et le réserve : deux réveils proches ne répondent pas deux fois. */
export async function pending(env, u) {
  const t = now(),
    L = await all(
      env,
      'UPDATE asks SET taken=?1 WHERE user_id=?2 AND created>?3 AND (taken IS NULL OR taken<?4) RETURNING id, kind, k, data',
      t,
      u.id,
      t - DAY,
      t - AGAIN,
    );
  if (!L.length) return 'Aucune demande en attente. Tu peux t’arrêter.';
  L.sort((a, b) => a.id - b.id);
  // Une seule personne par réponse : d'abord ses propres demandes, puis celles des membres, une par une. Le reste redevient libre.
  const others = L.filter(a => a.kind === 'member'),
    own = L.filter(a => a.kind !== 'member'),
    later = own.length ? others : others.slice(1);
  if (later.length) await env.DB.batch(later.map(a => env.DB.prepare('UPDATE asks SET taken=NULL WHERE id=?').bind(a.id)));
  if (!own.length)
    return (
      (await brief(env, u, others[0], later.length)) || (later.length ? pending(env, u) : 'Aucune demande en attente. Tu peux t’arrêter.')
    );
  L.splice(0, L.length, ...own);
  const { S, D, today } = await load(env, u),
    chat = L.filter(a => a.kind === 'chat'),
    out = [
      `Nous sommes le ${today}. ${L.length} demande${L.length > 1 ? 's' : ''} en attente.`,
      `# Contexte\n${X.formText(S, D, today)}\n\n## Cette semaine\n${X.weekText(S, D, monday(today), today)}\n\n## Prochaines séances\n${X.planText(S, D, today, addDays(today, 14))}${S.comments.length ? `\n\n## Tes derniers commentaires\n${said(S, 5).join('\n')}` : ''}`,
    ],
    shown = new Set(),
    file = d => {
      if (shown.has(d)) return '';
      shown.add(d);
      return '\n\n' + X.dossier(S, D, d, today);
    };
  if (chat.length) {
    const a = chat.at(-1),
      talk = S.chat.slice(-16).map(m => `${m.role === 'user' ? 'La personne' : 'Toi'}${m.day ? ` (séance du ${m.day})` : ''} : ${m.text}`),
      day = a.k || X.lastDay(S, today);
    out.push(
      `# Demande ${a.id} : répondre à son dernier message\nTermine par repondre avec demande=${a.id}. Une seule réponse, même si plusieurs messages attendent.\n\n## Votre discussion\n${talk.join('\n')}${day ? `\n\n## ${a.k ? 'La séance dont on parle' : 'Sa dernière journée de sport'}${file(day)}` : ''}`,
    );
  }
  for (const a of L) {
    if (a.kind === 'comment')
      out.push(`# Demande ${a.id} : commenter la séance du ${a.k}\nTermine par commenter_seance avec date=${a.k}.${file(a.k)}`);
    if (a.kind === 'week')
      out.push(
        `# Demande ${a.id} : bilan de la semaine du ${a.k}\nTermine par commenter_semaine avec lundi=${a.k}.\n\n${X.weekText(S, D, a.k, today)}`,
      );
    if (a.kind === 'plan')
      out.push(
        `# Demande ${a.id} : écrire un plan\nTermine par creer_plan. La première séance est demain au plus tôt.\n\n${X.planAsk(JSON.parse(a.data))}\n\n${X.PLAN_RULES}\n\nFormat du champ seances. ${PROMPT}`,
      );
  }
  if (later.length)
    out.push(`Quand tu as fini, rappelle demandes_du_coach : ${later.length} demande(s) attendent pour une autre personne.`);
  return out.join('\n\n');
}
export const done = (env, uid, kind, ...k) =>
  env.DB.prepare(`DELETE FROM asks WHERE user_id=? AND kind=?${k.length ? ` AND k IN (${k.map(() => '?').join()})` : ''}`)
    .bind(uid, kind, ...k)
    .run();
/* Enregistre la réponse. Rend vrai si la personne n'est pas devant l'appli : elle sera prévenue. */
export async function reply(env, u, id, t) {
  const say = text(t, 4000, 'texte', true),
    a = await env.DB.prepare(`SELECT * FROM asks WHERE id=? AND user_id=? AND kind='chat'`)
      .bind(+id || 0, u.id)
      .first();
  if (!a) throw new Fail(400, 'Cette demande a déjà sa réponse, ou elle a été annulée. Rien à faire de plus.');
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO chat(user_id,role,text,day,created) VALUES(?,'assistant',?,?,?)`).bind(u.id, say, a.k || null, now()),
    env.DB.prepare(`DELETE FROM asks WHERE user_id=? AND kind='chat' AND id<=?`).bind(u.id, a.id),
    env.DB.prepare(
      'DELETE FROM chat WHERE user_id=?1 AND id<(SELECT id FROM chat WHERE user_id=?1 ORDER BY id DESC LIMIT 1 OFFSET 400)',
    ).bind(u.id),
  ]);
  const h = await env.DB.prepare('SELECT seen FROM hook WHERE user_id=?').bind(u.id).first();
  return { day: a.k, away: now() - (h?.seen || 0) > 12, say };
}
