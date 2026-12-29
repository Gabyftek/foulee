// Commentaires de séance : enregistrement, et rédaction automatique pour qui a fourni une clé API.
import { Fail, seal, open, now, all, local, DAY } from './util.js';
import { state } from './state.js';
import * as X from '../public/lib/context.js';
import { addDays, monday, diffDays, paces, vdot, predict, GOALS } from '../public/lib/plan.js';
import { parsePlan, weeksOf, PROMPT } from '../public/lib/import.js';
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
export async function keyFor(env, u) {
  const k = await env.DB.prepare('SELECT * FROM aikey WHERE user_id=?').bind(u.id).first();
  if (!k) throw new Fail(400, "Ajoute d'abord une clé API Claude dans les réglages.");
  return { ...k, key: await open(env, k.data) };
}
export const reason = e =>
  /credit|billing/i.test(e?.message || '')
    ? 'Le crédit de ta clé API Claude est épuisé.'
    : /overloaded|rate_limit/.test(e?.type || '')
      ? 'Claude est très demandé. Réessaie dans quelques minutes.'
      : null;
/* Une demande à l'API Claude, avec des erreurs lisibles. Rend la réponse brute, à lire d'un coup ou au fil de l'eau. */
export async function call(env, u, k, body, o = {}) {
  const post = extra =>
    fetch(`${API(env)}/v1/messages`, {
      method: 'POST',
      headers: { 'x-api-key': k.key, 'anthropic-version': '2026-10-21', 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: k.model, ...body, ...extra }),
      signal: AbortSignal.timeout(o.ms || 240000),
    });
  const bad = async (msg, status = 502) => {
    await env.DB.prepare('UPDATE aikey SET error=? WHERE user_id=?').bind(msg, u.id).run();
    throw new Fail(status, msg);
  };
  let r;
  try {
    r = await post({ output_config: { effort: o.effort || 'low' } });
    if (r.status === 400) r = await post({});
  } catch {
    throw new Fail(504, 'Claude met trop de temps à répondre. Réessaie dans un instant.');
  }
  if (!r.ok) {
    const { error } = await r.json().catch(() => ({}));
    if (r.status === 401 || r.status === 403) return bad('Claude refuse ta clé API. Remplace-la dans les réglages.', 409);
    if (/credit|billing/i.test(error?.message || '')) return bad(reason(error), 409);
    if (r.status === 429 || r.status === 529) throw new Fail(503, 'Claude est très demandé. Réessaie dans quelques minutes.');
    return bad(`Claude a refusé la demande (${r.status}).`);
  }
  if (k.error) await env.DB.prepare('UPDATE aikey SET error=NULL WHERE user_id=?').bind(u.id).run();
  return r;
}
async function ask(env, u, prompt, o = {}) {
  const r = await call(
      env,
      u,
      await keyFor(env, u),
      { max_tokens: o.max || 4000, system: o.system || SYSTEM, messages: [{ role: 'user', content: prompt }] },
      { ms: o.ms || 90000, effort: o.effort },
    ),
    j = await r.json().catch(() => {
      throw new Fail(504, 'Claude met trop de temps à répondre. Réessaie dans un instant.');
    });
  const out = (j.content || [])
    .filter(c => c.type === 'text')
    .map(c => c.text)
    .join('\n');
  if (!o.raw) return parseReply(out);
  if (j.stop_reason === 'max_tokens')
    throw new Fail(502, 'Le plan est trop long pour être écrit d’un coup. Choisis une course plus proche, ou moins de jours.');
  return out;
}

/* ---------- Plans écrits par Claude ---------- */
const PLAN_SYSTEM = `Tu es l'entraîneur de course à pied de l'appli Foulée. Tu écris un plan d'entraînement complet, séance par séance.
${X.PLAN_RULES}

Commence par une seule ligne : EXPLICATION : deux à quatre phrases, en tutoyant, sur la logique du plan et ses limites.
Ensuite, seulement le plan. ${PROMPT}`;
/* Vérifie un plan écrit en texte. Les passages non compris et les écarts de volume reviennent à son auteur. */
export function checkPlan(S, D, today, text, o) {
  const p = D.best ? paces(vdot(D.best.m, D.best.sec)) : D.paces,
    r = parsePlan(text, {
      today,
      start: monday(today),
      ePace: p ? (p.E[0] + p.E[1]) / 2 : 330,
      paces: p,
      semi: p && D.best ? predict(vdot(D.best.m, D.best.sec), 21097.5) / 21.0975 : null,
      raceDate: o.raceDate || null,
    }),
    W = r.workouts,
    weeks = weeksOf(W).map(w => ({ monday: w.monday, km: Math.round(w.km) })),
    warn = [];
  if (W.length < 3) throw new Fail(400, 'Ce plan contient moins de trois séances.');
  if (W.length > 260) throw new Fail(400, 'Ce plan dépasse 260 séances.');
  if (W[0].date < today)
    throw new Fail(400, `Le plan commence le ${W[0].date}, avant aujourd'hui (${today}). Fais-le commencer aujourd'hui ou plus tard.`);
  if (diffDays(today, W.at(-1).date) > 400) throw new Fail(400, 'Ce plan va au-delà d’un an.');
  if (o.raceDate && !W.some(w => w.date === o.raceDate)) warn.push(`Aucune séance le jour de la course (${o.raceDate}).`);
  const from = addDays(today, -28),
    now4 = S.runs.filter(x => x.date >= from).reduce((t, x) => t + x.km, 0) / 4,
    top = Math.max(...weeks.map(w => w.km));
  if (now4 > 8 && weeks[1]?.km > now4 * 1.35)
    warn.push(`La deuxième semaine fait ${weeks[1].km} km, pour ${Math.round(now4)} km courus en moyenne ces quatre dernières semaines.`);
  weeks.slice(1).forEach((w, i) => {
    const b = Math.max(weeks[i].km, weeks[i - 1]?.km || 0);
    if (i && w.km > b * 1.25 && w.km - b > 6)
      warn.push(`Semaine du ${w.monday} : ${w.km} km, soit ${Math.round((w.km / b - 1) * 100)} % de plus que les précédentes.`);
  });
  const hard = W.filter(w => w.kind !== 'E');
  hard.slice(1).forEach((w, i) => {
    if (diffDays(hard[i].date, w.date) === 1) warn.push(`Deux séances exigeantes de suite : ${hard[i].date} et ${w.date}.`);
  });
  return {
    n: W.length,
    from: W[0].date,
    to: W.at(-1).date,
    weeks,
    top,
    warn: warn.slice(0, 8),
    bad: r.bad.map(b => `${b.date ? b.date + ' : ' : ''}${String(b.text).slice(0, 140)}`),
  };
}
export const saveDraft = (env, uid, d) =>
  env.DB.prepare('INSERT OR REPLACE INTO drafts VALUES(?,?,?)').bind(uid, JSON.stringify(d), now()).run();
export const planMeta = b => ({
  name: text(b.name, 60, 'Nom') || GOALS[b.goal]?.label || 'Plan de Claude',
  goal: GOALS[b.goal] ? b.goal : 'forme',
  raceDate: /^\d{4}-\d\d-\d\d$/.test(b.raceDate || '') ? b.raceDate : null,
  target: b.target > 600 && b.target < 40000 ? Math.round(b.target) : null,
  note: text(b.note, 900, 'Explication'),
});
export async function writePlan(env, u, b) {
  const { S, D, today } = await load(env, u),
    o = {
      goal: GOALS[b.goal] ? b.goal : 'forme',
      name: text(b.name, 60, 'Nom'),
      date: /^\d{4}-\d\d-\d\d$/.test(b.date || '') ? b.date : null,
      target: b.target > 600 ? b.target : null,
      days: Math.max(2, Math.min(7, b.days | 0 || 4)),
      km: Math.max(0, Math.min(250, Math.round(+b.km || 0))),
      more: text(b.more, 1200, 'Précisions'),
    };
  if (o.date && (diffDays(today, o.date) < 10 || diffDays(today, o.date) > 250))
    throw new Fail(400, 'Choisis une course entre 10 jours et 8 mois.');
  const out = await ask(
      env,
      u,
      `${X.planAsk(o)}\n\n## Contexte\n${X.formText(S, D, today)}\n\nÉcris le plan, à partir de demain au plus tôt.`,
      {
        system: PLAN_SYSTEM,
        max: 20000,
        ms: 240000,
        effort: 'medium',
        raw: true,
      },
    ),
    m = out.match(/EXPLICATION\s*:\s*([^\n]+)/i),
    plan = out
      .split('\n')
      .filter(l => /^\W*\d{4}-\d\d-\d\d\s*\|/.test(l))
      .join('\n');
  let c;
  try {
    c = checkPlan(S, D, today, plan || ' ', { raceDate: o.date });
  } catch (e) {
    throw new Fail(
      502,
      `Claude a écrit un plan inutilisable. Réessaie, ou précise ta demande. ${e instanceof Fail ? e.message : ''}`.trim(),
    );
  }
  const meta = planMeta({ ...o, raceDate: o.date, note: (m?.[1] || '').slice(0, 900) });
  await saveDraft(env, u.id, { ...meta, text: plan, n: c.n, from: c.from, to: c.to, warn: c.warn });
  return { ok: true };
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
