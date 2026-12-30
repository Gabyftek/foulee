// Ce que Claude écrit dans Foulée : commentaires et plans, vérifiés avant d'être enregistrés.
import { Fail, now, local } from './util.js';
import { state } from './state.js';
import { view } from './coaching.js';
import * as X from '../public/lib/context.js';
import { addDays, monday, diffDays, paces, vdot, predict, GOALS } from '../public/lib/plan.js';
import { parsePlan, weeksOf } from '../public/lib/import.js';
import { every, rides, hours } from '../public/lib/cross.js';

/* L'état d'une personne, prêt pour les calculs : 200 jours suffisent à la forme et aux comparaisons. */
export async function load(env, u, days = 200) {
  return ready(await state(env, u, days));
}
/* L'état d'un athlète, limité à ce que son coach a le droit de voir. */
export const loadAs = async (env, coach, r, days = 200) => ready(await view(env, coach, r, days));
function ready(S) {
  const today = local(S.user.profile.tz).date;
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

export { every };
export const levelsOf = ({ ftp, css, lthrV, kmh, watts }) => ({ ftp, css, lthrV, kmh, watts });
/* ---------- Plans écrits par Claude ---------- */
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
      ...levelsOf(D.ctx),
    }),
    W = r.workouts,
    weeks = weeksOf(W).map(({ monday, km, h }) => ({ monday, km, h })),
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
  if (weeks.some(w => w.h)) {
    const h4 = [...S.runs, ...rides(S.others)].filter(x => x.date >= from).reduce((t, x) => t + x.sec, 0) / 4 / 3600;
    if (h4 > 2 && weeks[1]?.h > h4 * 1.5)
      warn.push(
        `La deuxième semaine demande ${hours(weeks[1].h * 3600)}, pour ${hours(h4 * 3600)} en moyenne ces quatre dernières semaines.`,
      );
    weeks.slice(1).forEach((w, i) => {
      const b = Math.max(weeks[i].h, weeks[i - 1]?.h || 0);
      if (i && w.h > b * 1.3 && w.h - b > 1.5)
        warn.push(`Semaine du ${w.monday} : ${hours(w.h * 3600)}, soit ${Math.round((w.h / b - 1) * 100)} % de plus que les précédentes.`);
    });
  } else
    weeks.slice(1).forEach((w, i) => {
      const b = Math.max(weeks[i].km, weeks[i - 1]?.km || 0);
      if (i && w.km > b * 1.25 && w.km - b > 6)
        warn.push(`Semaine du ${w.monday} : ${w.km} km, soit ${Math.round((w.km / b - 1) * 100)} % de plus que les précédentes.`);
    });
  const hard = W.filter(w => w.kind !== 'E' && !(w.sport && w.kind === 'L') && w.sport !== 'natation');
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
export const isDay = v => /^\d{4}-\d\d-\d\d$/.test(v || '') && !Number.isNaN(Date.parse(v));
export { text };
export const planMeta = b => ({
  name: text(b.name, 60, 'Nom') || GOALS[b.goal]?.label || 'Plan de Claude',
  goal: GOALS[b.goal] ? b.goal : 'forme',
  raceDate: /^\d{4}-\d\d-\d\d$/.test(b.raceDate || '') ? b.raceDate : null,
  target: b.target > 600 && b.target < 70000 ? Math.round(b.target) : null,
  note: text(b.note, 900, 'Explication'),
});
