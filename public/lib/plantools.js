// Transformer un plan entier : modèle, volume plafonné, allures recalées, dates décalées. Module pur.
import * as P from './plan.js';
const { addDays, monday, fPace, totals } = P;
export const redo = (w, steps, ePace, title = w.title, why = w.why) => {
  const T = totals(steps, ePace);
  return { ...w, title, why, steps, km: +T.km.toFixed(1), sec: Math.round(T.sec) };
};
/* Les allures écrites en toutes lettres (« 6 × 1000 m à 3:20 ») suivent. */
export const words = (s, f) => (s || '').replace(/(?<![\d:])([2-7]):([0-5]\d)(?![\d:])/g, (_, a, b) => fPace((+a * 60 + +b) * f));
export const scaled = (s, f) =>
  s.rep
    ? { ...s, sets: s.sets.map(x => scaled(x, f)) }
    : s.p
      ? { ...s, p: s.p.map(x => Math.max(120, Math.min(1499, Math.round(x * f)))) }
      : s;
export const scalePaces = (p, f) =>
  p && {
    E: p.E.map(x => Math.round(x * f)),
    M: Math.round(p.M * f),
    T: Math.round(p.T * f),
    I: Math.round(p.I * f),
    R: Math.round(p.R * f),
  };
export const rescale = (ws, f, ePace) =>
  Math.abs(f - 1) < 0.002
    ? ws
    : ws.map(w =>
        redo(
          w,
          w.steps.map(s => scaled(s, f)),
          ePace * f,
          words(w.title, f),
          words(w.why, f),
        ),
      );

/* Raccourcit la partie facile d'une séance de km kilomètres au plus, sans descendre sous un minimum. */
function trim(w, km, min, ePace) {
  const i = w.steps.reduce((b, s, k) => (['easy'].includes(s.t) && s.m && (b < 0 || s.m > w.steps[b].m) ? k : b), -1);
  if (i < 0 || km < 0.25) return w;
  const s = w.steps[i],
    room = Math.max(0, Math.min(s.m - 2000, (w.km - min) * 1000)),
    cut = Math.min(room, Math.round((km * 1000) / 500) * 500);
  if (cut < 500) return w;
  const steps = w.steps.map((x, k) => (k === i ? { ...x, m: Math.round((x.m - cut) / 500) * 500 } : x));
  return redo(w, steps, ePace);
}
/* Ramène chaque semaine sous un plafond : d'abord les footings, puis la sortie longue. Les séances rapides ne changent pas. */
export function capWeeks(ws, cap, ePace, from = '0000') {
  const by = {};
  ws.forEach(w => (by[monday(w.date)] ||= []).push(w));
  const out = {};
  for (const L of Object.values(by)) {
    let W = L.map(w => ({ ...w }));
    const sum = () => W.reduce((t, w) => t + (w.skipped ? 0 : w.km), 0);
    for (const [kind, keep, floor] of [
      ['E', 0.65, 6],
      ['L', 0.8, 12],
      ['E', 0.45, 5],
    ]) {
      const over = sum() - cap;
      if (over < 0.5) break;
      const T = W.filter(w => w.kind === kind && !w.skipped && w.date >= from),
        orig = w => L.find(x => x.id === w.id && x.date === w.date).km,
        room = T.map(w => Math.max(0, w.km - Math.max(floor, orig(w) * keep))),
        tot = room.reduce((a, b) => a + b, 0);
      if (!tot) continue;
      T.forEach((w, i) => {
        const left = sum() - cap;
        if (left < 0.25) return;
        const n = trim(w, Math.min(left, Math.max(0.5, (over * room[i]) / tot)), w.km - room[i], ePace);
        W = W.map(x => (x === w ? n : x));
      });
    }
    W.forEach(w => (out[w.id ?? w.date] = w));
  }
  return ws.map(w => out[w.id ?? w.date]);
}
export const shiftAll = (ws, days, from = '0000') => ws.map(w => (w.date >= from ? { ...w, date: addDays(w.date, days) } : w));
export const weekKm = ws => {
  const m = {};
  ws.forEach(w => {
    if (!w.skipped) m[monday(w.date)] = (m[monday(w.date)] || 0) + w.km;
  });
  return Object.keys(m)
    .sort()
    .map(k => ({ monday: k, km: Math.round(m[k]) }));
};
/* Pose un modèle sur une date de course. o : { race, target, today, lthr } */
export function fromTemplate(t, o) {
  const f = o.target / t.target,
    hr = P.hrEasy(o.lthr),
    fill = s =>
      s.rep
        ? { rep: s.rep, sets: s.sets.map(fill) }
        : { t: s.t, ...(s.m ? { m: s.m } : { s: s.s }), p: s.p || null, hr: s.t === 'easy' && hr ? hr : null },
    e = (t.paces.E[0] + t.paces.E[1]) / 2,
    ten = Math.round(P.predict(P.vdot(t.km * 1000, o.target), 10000) / 5) * 5,
    raw = t.workouts.map(w => {
      const T = totals(w.s, e);
      return {
        date: addDays(o.race, w.d),
        kind: w.k,
        title: w.t,
        why: w.w,
        steps: w.s.map(fill),
        km: +T.km.toFixed(1),
        sec: Math.round(T.sec),
      };
    }),
    all = rescale(raw, f, e).map(w => ({
      ...w,
      why: w.why.replace('{10k}', `${Math.floor(ten / 60)} min ${String(ten % 60).padStart(2, '0')}`),
    })),
    ws = all.filter(w => w.date >= o.today),
    m0 = monday(addDays(o.race, 1 - t.days));
  return {
    workouts: ws,
    lost: all.length - ws.length,
    paces: scalePaces(t.paces, f),
    race: Math.round(o.target / t.km),
    weeks: t.phases.map((phase, i) => ({ monday: addDays(m0, i * 7), phase })).filter(w => addDays(w.monday, 6) >= o.today),
  };
}
/* Un objectif et un temps qui ne vont pas ensemble : plus lent qu'un footing, ou celui d'une autre distance. Sinon null. */
export function mismatch(goal, target, level) {
  const G = P.GOALS[goal];
  if (!G?.m || !target || !level) return null;
  const pace = target / (G.m / 1000),
    fit = Object.entries(P.GOALS)
      .filter(([k, g]) => g.m && k !== goal)
      .map(([k, g]) => ({ k, label: g.label, r: target / P.predict(level, g.m) }))
      .filter(x => x.r > 0.9 && x.r < 1.15)
      .sort((a, b) => Math.abs(1 - a.r) - Math.abs(1 - b.r))[0],
    slow = pace > P.paces(level).E[1] * 0.98,
    wild = P.vdot(G.m, target) > level * 1.15;
  if (!slow && !(wild && fit)) return null;
  return {
    text: `${G.label} dans ce temps, c’est ${fPace(pace)} /km : ${slow ? 'plus lent que tes footings' : 'hors de portée avec ton niveau actuel'}.${fit ? ` Tu visais peut-être : ${fit.label}.` : ''}`,
    goal: fit?.k,
  };
}
