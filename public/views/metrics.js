// Tes indicateurs : valeur du moment, tendance, et l'historique de chacun quand on le touche.
import { S } from '../lib/state.js';
import { h, today, short, fDate, fTime, nf, sheet, seg, table, icon, cap } from '../lib/ui.js';
import { lines, legend } from '../lib/charts.js';
import { fPace, fDur, addDays, diffDays, monday } from '../lib/plan.js';
import { RACES, fitOf } from '../lib/context.js';

const pc = v => fPace(v) + ' /km',
  bpm = v => Math.round(v) + ' bpm';
/* up : une valeur plus haute est-elle un progrès ? null : ni bien ni mal. daily : une mesure par jour, à ne pas confondre avec celle de la veille. */
function all() {
  const race = (S.plan && RACES[S.plan.goal]) || RACES['10k'],
    c = fitOf(S.user.profile);
  return {
    vo2: {
      name: 'VO2max',
      get: d => d.vo2,
      now: c.vo2max,
      fmt: v => nf(v, 1),
      up: true,
      color: 'cy',
      say: 'La quantité d’oxygène que tu peux utiliser à l’effort. Elle bouge lentement : regarde la tendance sur plusieurs mois, pas d’un jour à l’autre.',
    },
    thr: {
      name: 'Allure seuil',
      get: d => d.thr,
      now: c.threshold,
      fmt: pc,
      axis: fPace,
      up: false,
      color: 'or',
      say: 'L’allure que tu pourrais tenir environ une heure. Quand la courbe monte, tu vas plus vite.',
    },
    pred: {
      name: 'Prévision ' + race[1].replace('Semi-marathon', 'semi').replace('Marathon', 'marathon'),
      get: d => d[race[0]],
      now: c[race[0]],
      fmt: fTime,
      up: false,
      color: 'gr',
      goal: S.plan?.target && RACES[S.plan.goal] ? S.plan.target : null,
      say: 'Le chrono estimé par ta montre sur cette distance. L’historique commence le jour où Foulée l’a relevé pour la première fois.',
    },
    lthr: {
      name: 'FC au seuil',
      get: d => d.lthr,
      now: c.lthr,
      fmt: bpm,
      axis: v => Math.round(v),
      up: null,
      color: 'rd',
      say: 'Ta fréquence cardiaque à l’allure seuil. Elle sert à calculer tes zones ; elle change peu avec l’entraînement.',
    },
    hrv: {
      name: 'VFC la nuit',
      get: d => d.hrv,
      fmt: v => Math.round(v) + ' ms',
      axis: v => Math.round(v),
      up: null,
      color: 'vi',
      daily: true,
      state: d => ({ low: ['sous ta normale', 'or'], high: ['au-dessus', 'gr'], ok: ['normale', 'gr'] })[d.hrvState],
      band: true,
      say: 'La variabilité de ton cœur pendant la nuit. Plusieurs nuits sous ta plage normale annoncent souvent de la fatigue.',
    },
    rhr: {
      name: 'FC au repos',
      get: d => d.rhr,
      fmt: bpm,
      axis: v => Math.round(v),
      up: false,
      soft: true,
      color: 'cy',
      daily: true,
      say: 'Une baisse sur plusieurs semaines accompagne souvent les progrès. Une hausse soudaine peut signaler fatigue, chaleur ou maladie.',
    },
    slp: {
      name: 'Sommeil',
      get: d => d.sleepMin,
      fmt: v => fDur(Math.round(v) * 60),
      axis: v => nf(v / 60) + ' h',
      up: true,
      soft: true,
      color: 'vi',
      daily: true,
      say: 'La durée de tes nuits. C’est là que ton corps assimile l’entraînement.',
    },
    ratio: {
      name: 'Charge récente',
      get: d => (d.l6 ? d.l7 / d.l6 : d.load),
      fmt: v => '× ' + nf(v, 2),
      axis: v => nf(v, 1),
      up: null,
      color: 'or',
      daily: true,
      state: d => {
        const r = d.l6 ? d.l7 / d.l6 : d.load;
        return r < 0.8 ? ['légère', 'mu'] : r <= 1.3 ? ['équilibrée', 'gr'] : r <= 1.5 ? ['en hausse', 'or'] : ['trop haute', 'rd'];
      },
      safe: [0.8, 1.3],
      say: 'Ta charge des 7 derniers jours face à ton habitude des 6 dernières semaines. Entre 0,8 et 1,3, tu progresses sans trop de risque.',
    },
  };
}
const points = m =>
  Object.keys(S.daily)
    .sort()
    .map(d => ({ d, v: m.get(S.daily[d]), x: S.daily[d] }))
    .filter(p => p.v > 0);
/* Écart avec la valeur d'il y a environ n jours. */
function trend(P, n) {
  const last = P.at(-1);
  if (!last) return null;
  const old = P.filter(p => diffDays(p.d, last.d) >= n * 0.7).at(-1);
  return old && diffDays(old.d, last.d) <= n * 1.6 ? { from: old, by: last.v - old.v } : null;
}
const spark = (P, m) => {
  const L = P.slice(-60);
  if (L.length < 4) return h('span.spk');
  const lo = Math.min(...L.map(p => p.v)),
    hi = Math.max(...L.map(p => p.v)),
    g = hi - lo || 1,
    y = v => {
      const k = hi === lo ? 0.5 : (v - lo) / g;
      return (3 + (m.up === false ? k : 1 - k) * 22).toFixed(1);
    },
    x = i => ((i / (L.length - 1)) * 99 + 0.5).toFixed(1);
  return h(
    'svg.spk',
    { viewBox: '0 0 100 28', preserveAspectRatio: 'none', 'aria-hidden': 'true' },
    h('path', { cls: 'l-' + m.color, d: 'M' + L.map((p, i) => `${x(i)} ${y(p.v)}`).join('L') }),
  );
};
const moved = (m, by) => {
  const flat = m.fmt(Math.abs(by)) === m.fmt(0) || Math.abs(by) < 1e-9,
    good = m.up == null || flat ? null : by > 0 === m.up;
  const n =
    m.fmt === pc || m.fmt === fTime
      ? `${Math.round(Math.abs(by)) >= 60 ? fTime(Math.abs(by)) : Math.round(Math.abs(by)) + ' s'}`
      : m.fmt(Math.abs(by)).replace('× ', '');
  return { flat, tone: good == null ? 'mu' : good ? 'gr' : m.soft ? 'mu' : 'or', text: flat ? 'stable' : `${by > 0 ? '+' : '−'}${n}` };
};

/* Mesure du jour absente, alors que la montre la donnait ces 30 derniers jours : sa dernière valeur connue. */
const missing = (m, P) => {
  const last = P.at(-1),
    n = m.daily && last ? diffDays(last.d, today()) : 0;
  return n > 0 && n <= 30 ? { v: m.fmt(last.v), day: n === 1 ? 'hier' : short(last.d) } : null;
};

/* Grille de l'accueil : une carte par indicateur connu. */
export function metricCards() {
  const A = all();
  return Object.entries(A)
    .map(([k, m]) => {
      const P = points(m),
        last = P.at(-1),
        gone = missing(m, P),
        v = m.now ?? (m.daily && last?.d !== today() ? null : last?.v);
      if (gone)
        return h(
          'button.mt',
          {
            type: 'button',
            'aria-label': `${m.name}, données manquantes aujourd’hui. Dernière mesure : ${gone.v}, ${gone.day}. Voir l’historique`,
            onclick: () => history_(k),
          },
          h('span.mt-n', m.name, icon('r')),
          h('b.none', 'Données manquantes'),
          spark(P, m),
          h('span.small.muted', `${cap(gone.day)} : ${gone.v}`),
        );
      if (!v) return null;
      const s = m.state && last ? m.state(last.x) : null,
        tr = s ? null : trend(P, 30),
        mv = tr && moved(m, tr.by);
      return h(
        'button.mt',
        { type: 'button', 'aria-label': `${m.name}, ${m.fmt(v)}. Voir l’historique`, onclick: () => history_(k) },
        h('span.mt-n', m.name, icon('r')),
        h('b.n', m.fmt(v)),
        spark(P, m),
        s
          ? h('span.small', { cls: 't-' + s[1] }, cap(s[0]))
          : mv
            ? h('span.small', { cls: 't-' + mv.tone }, mv.flat ? 'Stable sur 30 j' : `${mv.text} en 30 j`)
            : h('span.small.muted', P.length < 4 ? 'Peu de mesures' : 'Voir l’historique'),
      );
    })
    .filter(Boolean);
}
let span = '90';
/* Fenêtre d'historique. On passe d'un indicateur à l'autre sans la fermer. */
export function history_(k) {
  const A = all(),
    has = Object.entries(A).filter(([, m]) => m.now || points(m).length);
  if (!A[k]) k = has[0]?.[0];
  if (!k) return;
  const tabs = h('div.chips.scroller', { role: 'group', 'aria-label': 'Indicateur' }),
    out = h('div.stack');
  const draw = () => {
    const m = A[k],
      from = addDays(today(), -span),
      every = points(m);
    let P = every.filter(p => p.d >= from);
    tabs.replaceChildren(
      ...has.map(([x, y]) =>
        h(
          'button.chip',
          {
            type: 'button',
            'aria-pressed': String(x === k),
            onclick: () => {
              k = x;
              draw();
            },
          },
          y.name,
        ),
      ),
    );
    tabs.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
    // Sur un an, une valeur par semaine : la médiane, plus lisible que chaque jour.
    if (span === '365' && P.length > 60) {
      const W = {};
      P.forEach(p => (W[monday(p.d)] ||= []).push(p));
      P = Object.entries(W).map(([d, L]) => {
        const s = [...L].sort((a, b) => a.v - b.v);
        return { d, v: s[s.length >> 1].v, x: s[s.length >> 1].x, wk: true };
      });
    }
    const gone = missing(m, every),
      now = m.now ?? (m.daily && every.at(-1)?.d !== today() ? null : every.at(-1)?.v),
      vals = P.map(p => p.v),
      lo = P.length ? P.reduce((a, b) => (b.v < a.v ? b : a)) : null,
      hi = P.length ? P.reduce((a, b) => (b.v > a.v ? b : a)) : null,
      days = P.length > 1 ? diffDays(P[0].d, P.at(-1).d) : 0,
      by = P.length > 1 ? P.at(-1).v - P[0].v : null,
      mv = by == null ? null : moved(m, by),
      band =
        m.band && P.length && P.every(p => p.x.hrvLow)
          ? { lo: P.map(p => p.x.hrvLow), hi: P.map(p => p.x.hrvHigh) }
          : m.safe && P.length
            ? { lo: P.map(() => m.safe[0]), hi: P.map(() => m.safe[1]) }
            : null,
      best = m.up === false ? [lo, hi] : [hi, lo];
    out.replaceChildren(
      ...[
        h(
          'div.hi-t',
          h(
            'div',
            h('span.lb', 'Aujourd’hui'),
            gone || !now ? h('b.none', 'Données manquantes') : h('b.n', m.fmt(now)),
            gone ? h('span.small.muted', `Dernière mesure : ${gone.v}, ${gone.day}`) : null,
          ),
          mv
            ? h(
                'span',
                { class: 'pill ' + mv.tone },
                mv.flat ? 'stable' : mv.text + ` en ${days >= 60 ? Math.round(days / 30.4) + ' mois' : days + ' j'}`,
              )
            : null,
        ),
        seg('Période', { 30: '30 jours', 90: '3 mois', 365: '1 an' }, span, x => {
          span = x;
          draw();
        }),
        vals.length > 1
          ? lines({
              label: m.name,
              H: 240,
              xs: P.map(p => short(p.d)),
              invert: m.up === false && !m.soft,
              fmt: m.axis || m.fmt,
              goal: m.goal,
              band,
              series: [{ name: m.name, color: m.color, v: vals, fill: !band && !(m.up === false && !m.soft), dots: P.length <= 14 }],
              tip: i => [m.fmt(P[i].v), (P[i].wk ? 'Semaine du ' : '') + short(P[i].d)],
            })
          : h('p.box', 'Pas encore assez de relevés sur cette période. La courbe se remplit à chaque synchronisation.'),
        band
          ? legend([
              [m.name, m.color, 'ln'],
              [m.safe ? 'Zone équilibrée' : 'Ta plage normale', 'band'],
            ])
          : m.goal
            ? h('p.small.muted', `Trait pointillé : ton objectif, ${m.fmt(m.goal)}.`)
            : null,
        vals.length > 2 && lo.v !== hi.v
          ? h(
              'dl.facts.n',
              m.up == null
                ? [
                    h('div', h('dt', 'Plus bas'), h('dd', m.fmt(lo.v)), h('small.muted', fDate(lo.d))),
                    h('div', h('dt', 'Plus haut'), h('dd', m.fmt(hi.v)), h('small.muted', fDate(hi.d))),
                  ]
                : [
                    h('div', h('dt', 'Meilleur'), h('dd', m.fmt(best[0].v)), h('small.muted', fDate(best[0].d))),
                    h('div', h('dt', 'Moins bon'), h('dd', m.fmt(best[1].v)), h('small.muted', fDate(best[1].d))),
                  ],
            )
          : null,
        h('p.note', m.say),
        P.length > 1 ? table([P[0].wk ? 'Semaine du' : 'Jour', m.name], P.map(p => [short(p.d), m.fmt(p.v)]).reverse()) : null,
      ].filter(Boolean),
    );
  };
  sheet('Ton historique', h('div.stack', tabs, out));
  draw();
}
