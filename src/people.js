// Ce que la personne qui gère le groupe peut voir d'un membre : seulement ce que ce membre a accepté de partager.
import { load } from './claude.js';
import { Fail, all, now } from './util.js';
import { agreed, recent } from './avis.js';
import { evaluate } from '../public/lib/analysis.js';
import { every, size, actSize } from '../public/lib/cross.js';
import { addDays, diffDays, monday } from '../public/lib/plan.js';
import { fitOf, linesOf, tally } from '../public/lib/context.js';

const round = x => Math.round(x * 10) / 10;
export async function view(env, u, me) {
  const sh = JSON.parse(u.profile).partage || {};
  if (!sh.plan && !sh.forme) throw new Fail(403, `${u.name} ne partage pas son suivi avec toi.`);
  // Les sorties sont lues depuis la première semaine du plan, même si elle remonte à plus de 120 jours.
  const a = sh.plan
      ? (await all(env, 'SELECT MIN(w.date) d FROM workouts w JOIN plans p ON p.id=w.plan_id WHERE p.user_id=? AND p.active=1', u.id))[0].d
      : null,
    back = a ? diffDays(a, new Date(now() * 1000).toISOString().slice(0, 10)) + 9 : 0,
    { S, D, today } = await load(env, u, Math.min(400, Math.max(120, back))),
    out = {
      name: u.name,
      today,
      since: sh.on || null,
      shares: { plan: !!sh.plan, forme: !!sh.forme, coach: agreed(u) },
      id: u.id,
      asked: JSON.parse(u.profile).demandeCoach || null,
    };
  if (out.shares.coach) out.recent = await recent(env, me, u, S, D, today);
  if (sh.plan) {
    const p = D.plan;
    // Ni ressenti, ni notes personnelles, ni fréquence cardiaque : le plan, ce qui a été couru, et la note.
    out.plan = p && {
      name: p.name,
      tally: tally(S, D, today),
      goal: p.goal || null,
      raceDate: p.raceDate || null,
      target: p.target || null,
      weeks: (p.weeks || []).map(w => ({ monday: w.monday, phase: w.phase || '' })),
      coach: (p.coach?.log || [])
        .filter(l => l.kind !== 'douleur' && l.kind !== 'fatigue')
        .slice(-5)
        .map(l => ({ d: l.d, t: l.t })),
    };
    out.workouts = every(S).map(w => {
      const m = D.M[w.id];
      return {
        date: w.date,
        title: w.title,
        kind: w.kind,
        km: w.sport ? 0 : w.km,
        ...(w.sport ? { sport: w.sport, size: size(w) } : {}),
        skipped: !!w.skipped,
        ...(w.date >= addDays(today, -7) && w.date <= addDays(today, 14) ? { steps: linesOf(w, D.ctx) } : {}),
        ...(m
          ? {
              did: {
                date: m.date,
                km: w.sport ? 0 : round(m.act.km),
                ...(w.sport ? { size: actSize(m.act) } : {}),
                score: evaluate(w, m.act, D.ctx).all,
              },
            }
          : {}),
      };
    });
    const W = {};
    S.runs.forEach(r => (W[monday(r.date)] = (W[monday(r.date)] || 0) + r.km));
    out.volume = Array.from({ length: 8 }, (_, i) => {
      const m = addDays(monday(today), (i - 7) * 7);
      return { monday: m, km: round(W[m] || 0) };
    });
    out.lastRun = S.runs.length ? { date: S.runs.at(-1).date, km: round(S.runs.at(-1).km) } : null;
  }
  if (sh.forme) {
    const f = fitOf(S.user.profile),
      from = addDays(today, -90);
    out.forme = {
      vo2: f.vo2max || null,
      thr: f.threshold || null,
      lthr: f.lthr || null,
      days: Object.entries(S.daily)
        .filter(([d]) => d >= from)
        .sort()
        .map(([d, x]) => ({ d, vo2: x.vo2, thr: x.thr, hrv: x.hrv, rhr: x.rhr, sleep: x.sleepMin }))
        .filter(x => x.vo2 || x.thr || x.hrv || x.rhr || x.sleep),
    };
  }
  return out;
}
