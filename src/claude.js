// Commentaires de séance : enregistrement, et rédaction automatique pour qui a fourni une clé API.
import { Fail, seal, open, now, all, local, DAY } from './util.js';
import { state } from './state.js';
import * as X from '../public/lib/context.js';
import { addDays, monday } from '../public/lib/plan.js';
export const MODELS = { 'claude-sonnet-5-6': 'Claude Sonnet', 'claude-haiku-5-5': 'Claude Haiku' };
const API = env => env.CLAUDE_TEST_URL || 'https://api.anthropic.com';

/* L'état d'une personne, prêt pour les calculs : 200 jours suffisent à la forme et aux comparaisons. */
export async function load(env, u, days = 200) {
  const S = await state(env, u, days),
    today = local(S.user.profile.tz).date;
  S.runs.forEach(r => {
    r.laps = r.laps && JSON.parse(r.laps);
  });
  return { S, D: X.derive(S, today), today };
}
const text = (v, max, what, need) => {
  const s = typeof v === 'string' ? v.replace(/\r/g, '').trim() : '';
  if (need && !s) throw new Fail(400, `${what} : texte manquant.`);
  if (s.length > max) throw new Fail(400, `${what} : ${max} caractères au plus (reçu ${s.length}).`);
  return s;
};
export const commentBody = b => ({
  resume: text(b.resume, 200, 'resume', true),
  texte: text(b.commentaire, 2500, 'commentaire', true),
  conseil: text(b.conseil, 500, 'conseil'),
});
export const saveComment = (env, uid, k, body, src) =>
  env.DB.prepare('INSERT OR REPLACE INTO comments VALUES(?,?,?,?,?,0)').bind(uid, k, JSON.stringify(body), src, now()).run();

/* ---------- Avec une clé API ---------- */
export async function setKey(env, u, key, model) {
  if (!/^sk-ant-[\w-]{20,300}$/.test(key || ''))
    throw new Fail(400, 'Cette clé ne ressemble pas à une clé API Claude (elle commence par sk-ant-).');
  if (!MODELS[model]) throw new Fail(400, 'Modèle inconnu.');
  const r = await fetch(`${API(env)}/v1/models?limit=1`, {
    headers: { 'x-api-key': key, 'anthropic-version': '2026-10-21' },
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  if (!r) throw new Fail(502, 'Claude ne répond pas. Réessaie dans quelques minutes.');
  if (r.status === 401 || r.status === 403) throw new Fail(400, 'Claude refuse cette clé. Vérifie que tu l’as copiée en entier.');
  if (!r.ok) throw new Fail(502, `Claude ne répond pas correctement (${r.status}).`);
  await env.DB.prepare('INSERT OR REPLACE INTO aikey VALUES(?,?,?,NULL,?)')
    .bind(u.id, await seal(env, key), model, now())
    .run();
}
const SYSTEM = `Tu es l'entraîneur de course à pied de l'appli Foulée. Tu commentes les séances d'une personne à partir de ses données.
${X.GUIDE}

Réponds exactement dans ce format, sans rien autour :
RÉSUMÉ : une phrase de 20 mots au plus
COMMENTAIRE : 3 à 5 phrases
CONSEIL : une action concrète pour la suite, en une ou deux phrases`;
export function parseReply(t) {
  const m = t
    .replace(/\*\*|^#+\s*/gm, '')
    .match(/R[ÉE]SUM[ÉE]\s*:\s*([\s\S]*?)\s*COMMENTAIRE\s*:\s*([\s\S]*?)\s*(?:CONSEIL\s*:\s*([\s\S]*))?$/i);
  if (m) return { resume: m[1].slice(0, 300), texte: m[2].slice(0, 2500), conseil: (m[3] || '').trim().slice(0, 500) };
  const s = t.trim();
  if (!s) throw new Fail(502, 'Claude a renvoyé une réponse vide. Réessaie.');
  return { resume: s.split(/(?<=[.!?])\s/)[0].slice(0, 200), texte: s.slice(0, 2500), conseil: '' };
}
async function ask(env, u, prompt) {
  const k = await env.DB.prepare('SELECT * FROM aikey WHERE user_id=?').bind(u.id).first();
  if (!k) throw new Fail(400, "Ajoute d'abord une clé API dans les réglages.");
  const key = await open(env, k.data),
    call = extra =>
      fetch(`${API(env)}/v1/messages`, {
        method: 'POST',
        headers: { 'x-api-key': key, 'anthropic-version': '2026-10-21', 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: k.model, max_tokens: 4000, system: SYSTEM, messages: [{ role: 'user', content: prompt }], ...extra }),
        signal: AbortSignal.timeout(90000),
      });
  const bad = async (msg, status = 502) => {
    await env.DB.prepare('UPDATE aikey SET error=? WHERE user_id=?').bind(msg, u.id).run();
    throw new Fail(status, msg);
  };
  let r;
  try {
    r = await call({ output_config: { effort: 'low' } });
    if (r.status === 400) r = await call({});
  } catch {
    throw new Fail(504, 'Claude met trop de temps à répondre. Réessaie dans un instant.');
  }
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 || r.status === 403) return bad('Claude refuse ta clé API. Remplace-la dans les réglages.', 409);
  if (/credit|billing/i.test(j.error?.message || '')) return bad('Le crédit de ta clé API Claude est épuisé.', 409);
  if (r.status === 429 || r.status === 529) throw new Fail(503, 'Claude est très demandé. Réessaie dans quelques minutes.');
  if (!r.ok) return bad(`Claude a refusé la demande (${r.status}).`);
  if (k.error) await env.DB.prepare('UPDATE aikey SET error=NULL WHERE user_id=?').bind(u.id).run();
  return parseReply(
    (j.content || [])
      .filter(c => c.type === 'text')
      .map(c => c.text)
      .join('\n'),
  );
}
/* Commente une journée courue. */
export async function commentDay(env, u, date) {
  const { S, D, today } = await load(env, u),
    d = X.dayOf(S, D, date);
  if (!d.act) throw new Fail(400, "Il n'y a pas de sortie à commenter ce jour-là.");
  const last = S.comments
    .filter(c => c.k.startsWith('j:') && c.k.slice(2) < d.date)
    .slice(0, 2)
    .map(c => `- ${c.k.slice(2)} : ${c.body.resume}${c.body.conseil ? ` Conseil donné : ${c.body.conseil}` : ''}`);
  const b = await ask(
    env,
    u,
    `Commente cette séance.\n\n${X.dossier(S, D, date, today)}\n\n## Contexte\n${X.formText(S, D, today)}\n\n## Prochaines séances\n${X.planText(S, D, addDays(today, d.date === today ? 1 : 0), addDays(today, 7))}${last.length ? `\n\n## Tes derniers commentaires\n${last.join('\n')}` : ''}`,
  );
  await saveComment(env, u.id, 'j:' + d.date, b, 'cle');
  return b;
}
export async function commentWeek(env, u, m) {
  const { S, D, today } = await load(env, u);
  if (monday(m) !== m || !S.runs.some(r => r.date >= m && r.date <= addDays(m, 6)))
    throw new Fail(400, "Il n'y a pas de sortie cette semaine-là.");
  const b = await ask(
    env,
    u,
    `Fais le bilan de cette semaine d'entraînement.\n\n${X.weekText(S, D, m, today)}\n\n## Contexte\n${X.formText(S, D, today)}`,
  );
  await saveComment(env, u.id, 's:' + m, b, 'cle');
  return b;
}
export { all, DAY };
