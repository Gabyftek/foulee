// Rapprochement prévu / réalisé, notes, conseil du jour et tendances. Module pur.
import { addDays, diffDays, monday, totals, flat, stepText, hrEasy, fPace, fKm, fNum } from './plan.js';
import { evaluate as evalCross } from './cross.js';
const sum = (a, f) => a.reduce((t, x) => t + (f(x) || 0), 0);
const paced = w => w.steps.some(s => (s.t === 'work' && s.p) || s.sets?.some(x => x.t === 'work' && x.p));
const wavg = (a, f, w) => {
  const b = a.filter(x => f(x) > 0),
    t = sum(b, w);
  return t ? sum(b, x => f(x) * w(x)) / t : 0;
};
const nf = (x, d = 0) => fNum(x, d, true);
const clamp = x => Math.max(0, Math.min(100, x));

/* Regroupe les sorties d'une journée. lap = [m, s, fc, fcMax, allureAjustée] */
export function dayTotal(runs) {
  if (!runs.length) return null;
  const km = sum(runs, r => r.km),
    sec = sum(runs, r => r.sec),
    hr = Math.round(
      wavg(
        runs,
        r => r.hr,
        r => r.sec,
      ),
    );
  const laps = runs.flatMap(r => r.laps || []),
    covered = sum(laps, l => l[0]) / 1000 > km * 0.9;
  return {
    km,
    sec,
    pace: sec / km,
    hr,
    hrmax: Math.max(0, ...runs.map(r => r.hrmax || 0), ...laps.map(l => l[3] || 0)),
    laps: covered ? laps : [],
    gap: covered ? gapOf(laps) : sec / km,
    adjusted: covered,
    n: runs.length,
    up: Math.round(sum(laps, l => l[5])),
    down: Math.round(sum(laps, l => l[6])),
    load: sum(runs, r => r.load),
  };
}
const lp = l => l[4] || (l[1] / l[0]) * 1000;
function gapOf(laps) {
  const L = laps.filter(l => l[0] > 0),
    eq = sum(L, l => l[1] / lp(l));
  return eq ? sum(L, l => l[1]) / eq : 0;
}

/* Associe chaque séance à une journée courue : même date, sinon le lendemain ou la veille si ce jour est libre.
   La veille ne compte qu'une fois la journée prévue passée, et jamais avant le début du plan. */
export function match(workouts, runs, today) {
  const byDay = {},
    plan = {},
    res = {};
  runs.forEach(r => (byDay[r.date] ||= []).push(r));
  workouts.forEach(w => (plan[w.date] ||= []).push(w));
  const first = workouts.reduce((a, w) => (a && a < w.date ? a : w.date), ''),
    used = new Set(),
    put = (w, d, moved, L) => (res[w.id] = { date: d, moved, act: dayTotal(L), ids: L.map(r => r.id) });
  const past = workouts.filter(w => w.date <= today && !w.skipped).sort((a, b) => (a.date < b.date ? -1 : 1));
  for (const d of new Set(past.map(w => w.date))) {
    const W = past.filter(w => w.date === d),
      R = byDay[d];
    if (!R) continue;
    used.add(d);
    const L = W.length === 1 ? [pick(W[0], R)] : share(W, R);
    W.forEach((w, i) => L[i].length && put(w, d, 0, L[i]));
  }
  for (const w of past) {
    if (res[w.id]) continue;
    for (const o of [1, -1]) {
      const d = addDays(w.date, o);
      if (o < 0 && (w.date >= today || d < first)) continue;
      if (d <= today && byDay[d] && !used.has(d) && !plan[d]) {
        used.add(d);
        put(w, d, o, pick(w, byDay[d]));
        break;
      }
    }
  }
  return res;
}
/* Une séance, plusieurs sorties : un échauffement enregistré à part compte avec elle, un footing en plus reste à part. */
function pick(w, R) {
  if (R.length < 2 || !w.km) return R;
  const tot = sum(R, r => r.km),
    best = R.reduce((a, r) => (Math.abs(r.km - w.km) < Math.abs(a.km - w.km) ? r : a));
  return tot > w.km * 1.25 && Math.abs(best.km - w.km) < w.km * 0.2 ? [best] : R;
}
/* Plusieurs séances le même jour : chaque sortie va à la séance dont elle est la plus proche, sans en oublier. */
function share(W, R) {
  const when = w => (w.at === 'm' ? 0 : w.at === 's' ? 1 : null),
    S = [...R].sort((a, b) => a.start - b.start),
    n = W.length,
    k = Math.min(S.length, 6);
  let best = null,
    low = Infinity;
  // Toutes les répartitions possibles : au plus 6 sorties pour quelques séances.
  // free : sorties en plus, laissées à part plutôt que forcées dans une séance.
  const go = (i, A, free) => {
    if (i === k) {
      let c = free * 0.2;
      A.forEach((L, j) => {
        const km = sum(L, x => S[x].km);
        c += L.length ? Math.abs(km - W[j].km) / Math.max(W[j].km, 1) + (L.length - 1) * 0.03 : 1;
        const t = when(W[j]);
        if (t != null && L.length && S.length > 1) c += Math.abs(L[0] / (S.length - 1) - t) * 0.1;
      });
      if (c < low - 1e-9) {
        low = c;
        best = A.map(L => [...L]);
      }
      return;
    }
    for (let j = 0; j < n; j++) {
      A[j].push(i);
      go(i + 1, A, free);
      A[j].pop();
    }
    go(i + 1, A, free + 1);
  };
  if (n > 4) return W.map((_, j) => (S[j] ? [S[j]] : []));
  go(
    0,
    W.map(() => []),
    0,
  );
  return best.map(L => L.map(i => S[i]));
}

/* ---------- Évaluation prévu / réalisé : distance, allure en équivalent plat, fréquence cardiaque ---------- */
const tone = v => (v >= 85 ? 'good' : v >= 60 ? 'warn' : 'bad');
const WEIGHT = {
  E: { distance: 40, allure: 25, fc: 35 },
  L: { distance: 45, allure: 30, fc: 25 },
  Q: { distance: 25, allure: 50, fc: 25 },
  C: { distance: 20, allure: 70, fc: 10 },
};
/* FC attendue pendant l'effort, selon l'allure visée par rapport au seuil. */
function hrWork(w, T, ctx) {
  const given = flat(w.steps).find(s => s.t === 'work' && s.p && s.hr)?.hr;
  if (given) return given;
  if (!ctx.lthr || !ctx.T) return null;
  const q = T.workPace / ctx.T,
    r = q >= 1.06 ? [0.87, 0.96] : q >= 1.02 ? [0.92, 0.99] : q >= 0.97 ? [0.95, 1.02] : q >= 0.9 ? [0.96, 1.06] : null;
  return r && r.map(x => Math.round(x * ctx.lthr));
}
export function evaluate(w, a, ctx) {
  if (w.sport) return evalCross(w, a, ctx);
  const T = totals(w.steps, ctx.ePace),
    C = [],
    P = paced(w) && w.kind !== 'E',
    ef = P ? efforts(w, a, T) : null,
    free = flat(w.steps)
      .filter(s => s.lap)
      .reduce((t, s) => t + (s.m ?? (s.s / ctx.ePace) * 1000) / 1000, 0),
    // Une étape finie au bouton Lap n'a pas de longueur prévue : l'écart qu'elle explique ne compte pas.
    r = free && a.km > w.km - free * 0.8 && a.km < w.km + Math.max(2, free) ? 1 : a.km / w.km;
  let d = r >= 0.9 && r <= 1.15 ? 100 : r < 0.9 ? clamp((100 * (r - 0.4)) / 0.5) : clamp((100 * (2.2 - r)) / 1.05),
    dt = `${fKm(a.km)} courus pour ${fKm(w.km)} prévus.`;
  if (ef && w.kind !== 'C') {
    d = (d + clamp((100 * ef.km) / T.workKm / 0.9)) / 2;
    dt += ` Dont ${fKm(ef.km)} d’effort pour ${fKm(T.workKm)} prévus.`;
  }
  C.push({ k: 'distance', name: 'Distance', v: d, goal: fKm(w.km), real: fKm(a.km), text: dt });
  const flatTxt = a.adjusted ? ' en équivalent plat' : '',
    up = a.up >= 30 ? ` D+ de ${a.up} m pris en compte.` : '';
  if (P && ef) {
    const x = ef.km ? (ef.pace - T.workPace) / T.workPace : null,
      v = x == null ? 0 : x >= -0.03 && x <= 0.015 ? 100 : x > 0 ? clamp(100 - (x - 0.015) * 1100) : clamp(100 - (-x - 0.03) * 700),
      s = Math.round(ef.pace - T.workPace);
    C.push({
      k: 'allure',
      name: 'Allure d’effort',
      v,
      dev: x, // écart relatif à la cible : positif si trop lent
      goal: fPace(T.workPace) + ' /km',
      real: ef.km ? fPace(ef.pace) + ' /km' : '–',
      text:
        x == null
          ? `Aucun tour proche de l’allure prévue (${fPace(T.workPace)} /km).`
          : `${fPace(ef.pace)} /km${flatTxt}${Math.abs(s) < 3 ? ' : dans la cible.' : s > 0 ? ` : ${s} s/km trop lent.` : v === 100 ? ` : ${-s} s/km plus vite que visé, dans la tolérance.` : ` : ${-s} s/km trop rapide.`}${up}`,
    });
    const t = hrWork(w, T, ctx);
    if (t && ef.km) {
      const y = ef.end,
        v2 = y > t[1] ? clamp(100 - ((y - t[1]) / t[1]) * 1400) : y >= t[0] || v >= 85 ? 100 : clamp(100 - ((t[0] - y) / t[0]) * 900);
      if (y)
        C.push({
          k: 'fc',
          name: 'FC d’effort',
          v: v2,
          side: y > t[1] ? 1 : y < t[0] ? -1 : 0, // au-dessus, sous ou dans la zone
          goal: `${t[0]}–${t[1]} bpm`,
          real: y + ' bpm',
          text:
            y > t[1]
              ? `${y} bpm, au-dessus de la zone attendue : l’effort t’a coûté plus cher que prévu.`
              : y >= t[0]
                ? `${y} bpm, dans la zone attendue.`
                : v >= 85
                  ? `${y} bpm, sous la zone attendue alors que l’allure est tenue : bon signe.`
                  : `${y} bpm : tu n’as pas atteint l’intensité prévue.`,
        });
    }
  } else if (!P && (w.kind === 'E' || w.kind === 'L')) {
    const q = a.gap / T.pace,
      v = q >= 0.94 ? 100 : clamp((100 * (q - 0.8)) / 0.14);
    C.push({
      k: 'allure',
      name: 'Allure',
      v,
      goal: fPace(T.pace) + ' /km',
      real: fPace(a.gap) + ' /km',
      text: `${fPace(a.pace)} /km${a.adjusted && Math.abs(a.gap - a.pace) >= 2 ? `, soit ${fPace(a.gap)} en équivalent plat` : ''}.${v < 85 ? ' Trop rapide pour une séance facile.' : ' Bien géré.'}${up}`,
    });
    const t = flat(w.steps).find(s => s.t === 'easy' && s.hr)?.hr || hrEasy(ctx.lthr);
    if (t && a.hr)
      C.push({
        k: 'fc',
        name: 'FC moyenne',
        v: a.hr <= t[1] ? 100 : clamp(100 - ((a.hr - t[1]) / t[1]) * 1100),
        goal: `≤ ${t[1]} bpm`,
        real: a.hr + ' bpm',
        text:
          a.hr <= t[1]
            ? `${a.hr} bpm : tu es resté en aisance.`
            : `${a.hr} bpm, soit ${a.hr - t[1]} de trop. Ralentis, surtout dans les côtes.`,
      });
  }
  C.forEach(c => {
    c.v = Math.round(c.v);
    c.tone = tone(c.v);
    c.w = WEIGHT[w.kind][c.k];
  });
  const all = Math.round(sum(C, c => c.v * c.w) / sum(C, c => c.w)),
    pick = C.find(c => c.k === ctx.crit),
    v = pick ? pick.v : all;
  return { v, all, C, by: pick ? pick.k : 'tout', tone: tone(v), label: v >= 85 ? 'Réussie' : v >= 60 ? 'Partielle' : 'Loin du plan' };
}
export const score = evaluate;
const metres = (s, T) => s.m ?? (s.s / (s.p ? (s.p[0] + s.p[1]) / 2 : T.workPace)) * 1000;
function efforts(w, a, T) {
  if (!a.laps.length) return null;
  const plan = flat(w.steps).filter(s => s.t === 'work' && s.p),
    min = Math.min(400, ...plan.map(s => metres(s, T))) * 0.5;
  const slow = Math.max(...plan.map(s => s.p[1])),
    lim = Math.max(T.workPace, slow) * 1.07,
    idx = a.laps.map((l, i) => i).filter(i => a.laps[i][0] >= Math.max(60, min) && a.laps[i][1] >= 12 && lp(a.laps[i]) <= lim),
    L = idx.map(i => a.laps[i]),
    s = sum(L, l => l[1]);
  const long = L.length && (T.workKm * T.workPace) / plan.length > 360;
  return {
    laps: L,
    idx,
    km: sum(L, l => l[0]) / 1000,
    pace: L.length ? gapOf(L) : 0,
    hr: Math.round(
      wavg(
        L,
        l => l[2],
        l => l[1],
      ),
    ),
    end: Math.round(
      long
        ? wavg(
            L,
            l => l[2],
            l => l[1],
          )
        : wavg(
            L,
            l => l[3] || l[2],
            l => l[1],
          ),
    ),
    s,
  };
}
/* Chaque répétition prévue face aux tours courus. Les tours automatiques qui se suivent sont regroupés. */
export function reps(w, a, ctx) {
  if (w.sport) return null;
  const T = totals(w.steps, ctx.ePace);
  if (!paced(w) || w.kind === 'E') return null;
  const ef = efforts(w, a, T);
  if (!ef?.laps.length) return null;
  const q = [...ef.idx];
  return flat(w.steps)
    .filter(s => s.t === 'work' && s.p)
    .slice(0, 40)
    .map(s => {
      const need = metres(s, T),
        g = [];
      while (q.length && sum(g, i => a.laps[i][0]) < need * 0.93 && (!g.length || q[0] === g.at(-1) + 1)) g.push(q.shift());
      const L = g.map(i => a.laps[i]),
        t = stepText({ ...s, hr: null });
      if (!L.length) return { plan: t, miss: true };
      const p = gapOf(L),
        m = sum(L, l => l[0]);
      return {
        plan: t,
        m,
        sec: sum(L, l => l[1]),
        pace: (sum(L, l => l[1]) / m) * 1000,
        gap: p,
        hr: Math.round(
          wavg(
            L,
            l => l[2],
            l => l[1],
          ),
        ),
        max: Math.max(...L.map(l => l[3])),
        up: Math.round(sum(L, l => l[5])),
        d: p < s.p[0] - 1 ? Math.round(p - s.p[0]) : p > s.p[1] + 1 ? Math.round(p - s.p[1]) : 0,
      };
    });
}
export const effortIdx = (w, a, ctx) => (paced(w) && w.kind !== 'E' ? new Set(efforts(w, a, totals(w.steps, ctx.ePace))?.idx) : new Set());
/* Baisse de rendement (allure ajustée / FC) entre les deux moitiés, sur les parties faciles. */
export function drift(a, limit) {
  const L = a.laps.filter(l => l[0] >= 700 && l[2] > 0 && lp(l) > limit);
  if (L.length < 6) return null;
  const h = Math.floor(L.length / 2),
    g = x => ({
      hr: wavg(
        x,
        l => l[2],
        l => l[1],
      ),
      p: gapOf(x),
    }),
    A = g(L.slice(0, h)),
    B = g(L.slice(-h));
  return { pct: (1 - 1 / B.p / B.hr / (1 / A.p / A.hr)) * 100, A, B };
}
/* Observations au-delà des trois critères. */
export function analyse(w, a, ctx) {
  const T = totals(w.steps, ctx.ePace),
    out = [],
    easy = w.kind === 'E' || w.kind === 'L',
    add = (tone, title, text) => out.push({ tone, title, text });
  if (w.kind === 'Q' && !paced(w))
    add('none', 'Séance à l’effort', 'Seule la distance est notée : l’allure en côte ne se compare pas à un objectif.');
  if (paced(w) && w.kind !== 'E') {
    const ef = efforts(w, a, T);
    if (!ef) add('none', 'Tours manquants', 'Les tours de cette sortie ne sont pas disponibles : seule la distance est notée.');
    else {
      const big = ef.laps.filter(l => l[0] >= 350);
      if (big.length >= 3 && w.kind === 'Q') {
        const g = Math.round(lp(big.at(-1)) - lp(big[0]));
        add(
          g <= 6 ? 'good' : 'warn',
          'Régularité',
          `Premier effort à ${fPace(lp(big[0]))}, dernier à ${fPace(lp(big.at(-1)))} /km.${g > 6 ? ' Pars un peu moins vite la prochaine fois.' : ''}`,
        );
      }
    }
  }
  if (easy) {
    const d = drift(a, T.workPace ? T.workPace * 1.08 : 0);
    if (d)
      add(
        d.pct <= 5 ? 'good' : d.pct <= 8 ? 'warn' : 'bad',
        'Dérive cardiaque',
        `${Math.round(d.A.hr)} puis ${Math.round(d.B.hr)} bpm entre les deux moitiés. ${d.pct <= 1 ? 'Ton rendement est stable.' : `Ton rendement baisse de ${nf(d.pct)} %${d.pct <= 5 ? ', ce qui reste normal.' : ' : fatigue, chaleur ou départ trop rapide.'}`}`,
      );
  }
  return out;
}

/* Sorties du même genre dans les quatre derniers mois : distance proche et effort comparable, ramenées à la même FC. */
const DAYS = new WeakMap(); // totaux par jour, gardés tant que la liste des sorties ne change pas
function dayTotals(runs) {
  let m = DAYS.get(runs);
  if (!m) {
    const by = {},
      seen = {};
    runs.forEach(r => (by[r.date] ||= []).push(r));
    m = {
      days: Object.keys(by),
      get: d =>
        (seen[d] ||= (() => {
          const a = dayTotal(by[d]),
            L = a.laps.filter(l => l[2] > 0).map(l => l[2]);
          return { date: d, a, L };
        })()),
      has: d => !!by[d],
    };
    DAYS.set(runs, m);
  }
  return m;
}
export function similar(runs, date, lthr, rest = 50) {
  const T = dayTotals(runs);
  if (!T.has(date)) return null;
  const { a: me, L: mine } = T.get(date),
    q = L => (L.length > 3 && lthr ? L.filter(x => x >= lthr * 0.95).length / L.length : 0);
  if (!me.hr || me.km < 4) return null;
  const mq = q(mine),
    L = T.days
      .filter(d => d < date && diffDays(d, date) <= 120)
      .map(T.get)
      .filter(x => x.a.hr && Math.abs(x.a.km / me.km - 1) <= 0.3 && Math.abs(x.a.hr - me.hr) <= 12 && Math.abs(q(x.L) - mq) < 0.2)
      .map(x => ({ date: x.date, a: x.a, eq: (x.a.gap * (x.a.hr - rest)) / (me.hr - rest) }))
      .sort((a, b) => (a.date < b.date ? 1 : -1));
  if (L.length < 3) return null;
  const s = L.map(x => x.eq).sort((a, b) => a - b),
    med = s[s.length >> 1];
  return { me, list: L.slice(0, 8), n: L.length, med, d: Math.round(me.gap - med), rank: s.filter(x => x < me.gap).length + 1 };
}
/* Charge maison si COROS ne la donne pas : minutes pondérées par l'intensité cardiaque. */
export const loadOf = (r, lthr) => r.load || (r.sec / 60) * (r.hr && lthr ? Math.pow(r.hr / lthr, 3) : 0.6);
export function loadRatio(runs, today, lthr) {
  const s = n =>
      sum(
        runs.filter(r => r.date <= today && diffDays(r.date, today) < n),
        r => loadOf(r, lthr),
      ),
    c = s(28) / 4;
  return c > 0 && runs.some(r => diffDays(r.date, today) >= 21) ? s(7) / c : null;
}
/* Conseil du jour : règles simples et lisibles, chaque raison est affichée. */
export function advice({ feel, daily, ratio, workout, yesterdayHard }) {
  let pts = 0;
  const why = [],
    hit = (n, t) => {
      pts += n;
      why.push(t);
    };
  if (feel?.pain)
    return {
      level: 'rest',
      title: 'Repos conseillé',
      why: ['Tu signales une douleur. Ne cours pas dessus, et consulte si elle persiste.'],
    };
  if (feel?.legs) {
    if (feel.legs <= 1) hit(3, 'Tes jambes sont très lourdes.');
    else if (feel.legs === 2) hit(1.5, 'Tes jambes sont un peu lourdes.');
  }
  if (feel?.energy) {
    if (feel.energy <= 1) hit(3, 'Tu te sens épuisé.');
    else if (feel.energy === 2) hit(1.5, 'Ton niveau d’énergie est bas.');
  }
  if (daily?.hrvState === 'low') hit(1.5, `Ta VFC de la nuit est sous ta normale (${daily.hrv} ms).`);
  if (daily?.recovery != null && daily.recovery < 40) hit(1.5, `Ta récupération COROS est à ${daily.recovery} %.`);
  if (daily?.sleepMin && daily.sleepMin < 360)
    hit(1, `Tu as dormi ${Math.floor(daily.sleepMin / 60)} h ${String(daily.sleepMin % 60).padStart(2, '0')}.`);
  if (ratio > 1.5) hit(1.5, `Ta charge sur 7 jours est ${nf(ratio, 1)} fois ton habitude.`);
  if (yesterdayHard && workout && workout.kind !== 'E') hit(1, 'Tu as déjà fait une séance dure hier.');
  if (!workout) return { level: 'free', title: 'Repos prévu', why };
  const hard = workout.kind !== 'E';
  if (pts >= 5) return { level: 'rest', title: 'Repos conseillé', why };
  if (pts >= (hard ? 2 : 3)) return { level: 'ease', title: 'Allège la séance', why };
  return {
    level: 'go',
    title: 'Feu vert',
    why: why.length ? why : [feel || daily ? 'Rien n’indique une fatigue particulière.' : 'Indique ton ressenti pour affiner ce conseil.'],
  };
}

/* ---------- Tendances ---------- */
export function weekly(runs, today, n) {
  const m = monday(today);
  return Array.from({ length: n }, (_, i) => {
    const d = addDays(m, (i - n + 1) * 7),
      e = addDays(d, 6),
      R = runs.filter(r => r.date >= d && r.date <= e);
    return { monday: d, km: sum(R, r => r.km), sec: sum(R, r => r.sec) };
  });
}
/* Allure estimée à FC fixe, d'après les sorties faciles (vitesse proportionnelle à la FC au-dessus du repos). */
export function paceAtHr(runs, target, rest, lo, hi) {
  return runs
    .filter(r => r.hr >= lo && r.hr <= hi && r.km >= 5)
    .map(r => {
      const d = dayTotal([r]);
      return { date: r.date, v: (d.gap * (r.hr - rest)) / (target - rest) };
    })
    .sort((a, b) => (a.date < b.date ? -1 : 1));
}
export function zones(runs, lthr) {
  const b = [0.8, 0.89, 0.95, 1.02].map(f => f * lthr),
    t = [0, 0, 0, 0, 0],
    put = (hr, s) => {
      if (hr) t[b.filter(x => hr >= x).length] += s;
    };
  runs.forEach(r => (r.laps?.length ? r.laps.forEach(l => put(l[2], l[1])) : put(r.hr, r.sec)));
  return { t, bounds: b.map(Math.round) };
}

/* Forme (42 jours) et fatigue (7 jours) : moyennes mobiles de la charge quotidienne. */
export function fitness(runs, today, lthr, n = 90) {
  const first = runs[0]?.date;
  if (!first || diffDays(first, today) < 30) return [];
  const by = {};
  runs.forEach(r => {
    by[r.date] = (by[r.date] || 0) + loadOf(r, lthr);
  });
  let c = 0,
    f = 0;
  const seed = Math.min(42, diffDays(first, today));
  for (let i = 0; i < seed; i++) c += (by[addDays(first, i)] || 0) / seed;
  f = c;
  const out = [];
  for (let d = first; d <= today; d = addDays(d, 1)) {
    const x = by[d] || 0;
    c += (x - c) / 42;
    f += (x - f) / 7;
    out.push({ date: d, fit: c, fat: f });
  }
  return out.slice(-n);
}
