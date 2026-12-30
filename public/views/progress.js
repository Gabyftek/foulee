// Progrès : volume, forme, allure à FC fixe, VFC, prévisions, régularité, records, chaussures.
import * as P from '../lib/plan.js';
import * as A from '../lib/analysis.js';
import * as X from '../lib/context.js';
import { S, D, ctx, as } from '../lib/state.js';
import { h, today, short, fDate, fTime, cap, nf, act, toast, icon, table, seg } from '../lib/ui.js';
import { lines, legend, loadChart } from '../lib/charts.js';
import { panel, tile } from './parts.js';
import { render } from '../lib/nav.js';
import { askCoach } from './chat.js';
import { volume, intensity, goalPanel } from './home.js';
import { sourceCard } from './source.js';
import * as K from '../lib/cross.js';
import { bikePanels, swimPanels } from './cross.js';
import { shoePanel } from './shoes.js';
const { fPace, fKm, addDays, monday } = P,
  { RACES } = X;
/* ---------- Progrès ---------- */
function heat(cls) {
  const t = today(),
    m = monday(t),
    n = matchMedia('(min-width:900px)').matches ? 40 : 22,
    by = {};
  S.runs.forEach(r => {
    by[r.date] = (by[r.date] || 0) + r.km;
  });
  const lv = k => (!k ? 0 : k < 8 ? 1 : k < 14 ? 2 : k < 22 ? 3 : 4),
    read = h('p.small.muted.n', 'Touche un jour pour le lire.');
  return panel(
    'Régularité',
    `Kilomètres par jour sur ${n} semaines`,
    cls,
    h(
      'div.heat',
      {
        onclick: e => {
          const d = e.target.dataset?.d;
          if (d) read.textContent = `${cap(fDate(d))} : ${by[d] ? fKm(by[d]) : 'repos'}`;
        },
        onpointerover: e => {
          const d = e.target.dataset?.d;
          if (d) read.textContent = `${cap(fDate(d))} : ${by[d] ? fKm(by[d]) : 'repos'}`;
        },
      },
      Array.from({ length: n }, (_, i) =>
        h(
          'div',
          Array.from({ length: 7 }, (_, k) => {
            const d = addDays(m, (i - n + 1) * 7 + k);
            return h('i', { cls: d > t ? 'off' : 'h' + lv(by[d]), 'data-d': d > t ? null : d });
          }),
        ),
      ),
    ),
    h(
      'div.row.between',
      read,
      h(
        'span.small.muted.hk',
        '0',
        [0, 1, 2, 3, 4].map(i => h('i', { cls: 'h' + i })),
        '22 km+',
      ),
    ),
  );
}
/* Réglages de la page, gardés sur l'appareil. */
const SPAN = { 30: '30 j', 90: '3 mois', 180: '6 mois', 365: '1 an' },
  BACK = { 30: 6, 90: 13, 180: 26, 365: 52 },
  TAB = { course: 'Course', velo: 'Vélo', natation: 'Natation' },
  COL = { course: 'cy', velo: 'or', natation: 'gr' };
const see = { n: 30, tab: 'course' };
try {
  Object.assign(see, JSON.parse(localStorage.getItem('progres') || '{}'));
} catch {}
const set = o => {
  Object.assign(see, o);
  try {
    localStorage.setItem('progres', JSON.stringify(see));
  } catch {}
  render();
};
/* Forme, fatigue et charge de chaque jour, tous sports confondus. */
function loadPanel(n) {
  const t = today(),
    all = K.loads(S, ctx),
    fi = A.fitness(all, t, ctx.lthr, n);
  if (fi.length < 14) return null;
  // En arrondissant, jamais de « −0 ».
  const sign = v => (Math.round(v) ? `${v > 0 ? '+' : '−'}${nf(Math.abs(v))}` : '0'),
    Z = fi.at(-1),
    a = fi[0],
    bal = Z.fit - Z.fat,
    by = {};
  all.forEach(r => ((by[r.date] ||= {})[r.kind || 'course'] = (by[r.date]?.[r.kind || 'course'] || 0) + A.loadOf(r, ctx.lthr)));
  // Au-delà de 30 jours, un point et une barre par semaine : jour par jour, la fatigue devient illisible.
  const size = n > 30 ? 7 : 1,
    used = Object.keys(TAB).filter(k => fi.some(p => by[p.date]?.[k])),
    bars = [],
    pts = [];
  for (let e = fi.length - 1; e >= 0; e -= size) {
    const f = Math.max(0, e - size + 1),
      D = fi.slice(f, e + 1);
    pts.push({
      from: D[0].date,
      date: D.at(-1).date,
      fit: D.at(-1).fit,
      fat: D.reduce((x, p) => x + p.fat, 0) / D.length,
      sum: Object.fromEntries(used.map(k => [k, D.reduce((x, p) => x + (by[p.date]?.[k] || 0), 0)])),
    });
    bars.push({ parts: used.map(k => ({ color: COL[k], v: D.reduce((x, p) => x + (by[p.date]?.[k] || 0), 0) })) });
  }
  pts.reverse();
  bars.reverse().forEach((q, i) => (q.from = q.to = i));
  const gain = Z.fit - a.fit,
    state =
      bal > Z.fit * 0.1
        ? ['Tu es frais', 'Ta fatigue est sous ta forme : bon moment pour une séance dure ou une course.']
        : bal > -Z.fit * 0.2
          ? ['Tu es en équilibre', 'Ta fatigue suit ta forme : tu t’entraînes sans t’épuiser.']
          : ['Tu accumules de la fatigue', 'Tu en fais plus que d’habitude. Garde quelques jours faciles.'];
  return panel(
    'Charge d’entraînement',
    'Tous sports confondus',
    'c12',
    h('p', h('b', state[0] + '. '), h('span.muted', state[1])),
    h(
      'div.tiles.ld',
      tile('Forme', nf(Z.fit), Math.round(gain) ? `${sign(gain)} sur ${SPAN[n]}` : `stable sur ${SPAN[n]}`, gain > 1 ? 'good' : 'none'),
      tile('Fatigue', nf(Z.fat), 'ces 7 derniers jours'),
      tile('Fraîcheur', sign(bal), 'forme − fatigue', bal > -Z.fit * 0.2 ? 'good' : 'warn'),
    ),
    legend([
      ['Forme', 'vi', 'ln'],
      ['Fatigue', 'rd', 'ln'],
      ...(used.length > 1 ? used.map(k => [TAB[k], COL[k]]) : [[size > 1 ? 'Charge par semaine' : 'Charge du jour', COL[used[0]]]]),
    ]),
    loadChart({
      label: `Forme, fatigue et charge sur ${SPAN[n]}`,
      xs: pts.map(p => short(p.date)),
      series: [
        { color: 'vi', v: pts.map(p => p.fit) },
        { color: 'rd', v: pts.map(p => p.fat) },
      ],
      bars,
      tip: i => {
        const p = pts[i],
          did = used.filter(k => p.sum[k] > 0);
        return [
          size > 1 ? `Du ${short(p.from)} au ${short(p.date)}` : short(p.date),
          `Forme ${nf(p.fit)}, fatigue ${nf(p.fat)}`,
          ...(did.length ? did.map(k => `${TAB[k]} : charge ${nf(p.sum[k])}`) : ['Repos']),
        ];
      },
    }),
    h(
      'details.more',
      h('summary', 'Comment lire ce graphique'),
      h(
        'ul.dots.top',
        h('li', 'Forme : ta charge moyenne sur 42 jours. Elle monte lentement quand tu t’entraînes régulièrement.'),
        h('li', 'Fatigue : la même moyenne sur 7 jours. Elle réagit vite aux grosses semaines, et au repos.'),
        h(
          'li',
          `En bas, la charge de chaque ${size > 1 ? 'semaine' : 'jour'} : durée multipliée par l’intensité. Le renforcement n’y entre pas.`,
        ),
      ),
    ),
  );
}
export function vProg() {
  const t = today(),
    c = S.user.profile.coros;
  if (!S.runs.length && !S.others.length)
    return [
      h('div.head', h('h1', as ? 'Ses progrès' : 'Tes progrès')),
      as ? h('p.empty', 'Aucune séance enregistrée pour le moment.') : panel('Relie tes sorties', null, '', sourceCard()),
    ];
  const R = K.rides(S.others),
    tabs = Object.fromEntries(
      Object.entries(TAB).filter(([k]) =>
        k === 'course' ? S.runs.length || S.workouts.length : R.some(r => r.kind === k) || S.cross.some(w => w.sport === k),
      ),
    ),
    n = SPAN[see.n] ? +see.n : 30,
    tab = tabs[see.tab] ? see.tab : Object.keys(tabs)[0] || 'course',
    from = addDays(t, 1 - n),
    load = loadPanel(n),
    sport = tab === 'velo' ? bikePanels(n, BACK[n]) : tab === 'natation' ? swimPanels(n, BACK[n]) : runPanels(n, from, c);
  return [
    h(
      'div.head',
      h('h1', as ? 'Ses progrès' : 'Tes progrès'),
      h(
        'div.row',
        seg('Période des progrès', SPAN, String(n), k => set({ n: +k })),
        S.claude.coach
          ? h(
              'button.btn',
              {
                onclick: () =>
                  askCoach(
                    as
                      ? `Fais le point sur la forme de ${S.as.name} et dis-moi si son plan est toujours adapté à son objectif.`
                      : 'Fais le point sur ma forme et dis-moi si mon plan est toujours adapté à mon objectif.',
                  ),
              },
              icon('talk'),
              'Faire le point avec le coach',
            )
          : h(
              'button.btn.me',
              {
                onclick: act(async () => {
                  await navigator.clipboard.writeText(brief());
                  toast('Résumé copié. Colle-le dans Claude ou une autre IA.');
                }),
              },
              icon('copy'),
              'Copier un résumé pour une IA',
            ),
      ),
    ),
    load ? h('div.grid', load) : null,
    Object.keys(tabs).length > 1
      ? h(
          'div.sptabs',
          seg('Sport', tabs, tab, k => set({ tab: k })),
        )
      : null,
    h('div.grid.dense', sport, vfcPanel(n)),
  ];
}
function runPanels(n, from, c) {
  const L = S.runs.filter(r => r.date >= from),
    a = A.dayTotal(L),
    out = [];
  if (a)
    out.push(
      h(
        'div.c12',
        h(
          'div.tiles',
          tile('Distance', fKm(Math.round(a.km)), `${L.length} sortie${L.length > 1 ? 's' : ''}`),
          tile('Temps', K.hours(a.sec), 'de course'),
          tile('Allure moyenne', fPace(a.pace), 'au km'),
          a.up ? tile('Dénivelé', `${nf(a.up)} m`, 'cumulés') : null,
        ),
      ),
    );
  if (S.runs.length || S.workouts.length) out.push(volume(BACK[n], 'c8'));
  out.push(intensity(L, `Temps passé sur ${n} jours`, 'c4'));
  if (ctx.lthr) {
    const lo = ctx.lthr * 0.7,
      hi = ctx.lthr * 0.88,
      tgt = Math.round(ctx.lthr * 0.81),
      rest = ctx.rest,
      by = {};
    A.paceAtHr(S.runs, tgt, rest, lo, hi).forEach(p => (by[monday(p.date)] ||= []).push(p.v));
    const pts = Object.entries(by)
      .sort()
      .map(([date, v]) => ({ date, v: v.sort((a, b) => a - b)[v.length >> 1] }))
      .slice(-Math.max(8, BACK[n]));
    if (pts.length >= 3)
      out.push(
        panel(
          `Ton allure à ${tgt} bpm`,
          'Plus la courbe monte, plus tu vas vite pour le même effort',
          'c6',
          lines({
            label: `Allure à ${tgt} bpm`,
            xs: pts.map(p => short(p.date)),
            invert: true,
            fmt: fPace,
            series: [{ color: 'gr', v: pts.map(p => p.v), fill: false, dots: true }],
            tip: i => [`${fPace(pts[i].v)} /km`, `Semaine du ${short(pts[i].date)}`],
          }),
          h('p.small.muted', 'Estimation tirée de tes sorties faciles. La chaleur et le terrain la font varier.'),
          table(['Semaine du', 'Allure'], pts.map(p => [short(p.date), fPace(p.v)]).reverse()),
        ),
      );
  }
  const g = (S.plan && RACES[S.plan.goal]) || RACES['10k'],
    pr = Object.keys(S.daily)
      .filter(d => S.daily[d][g[0]])
      .sort()
      .filter(d => d >= from)
      .map(d => ({ date: d, v: S.daily[d][g[0]] }));
  if (pr.length >= 3)
    out.push(
      panel(
        `Prévision ${g[1]}`,
        'Estimation COROS au fil des jours',
        'c6',
        lines({
          label: 'Prévision de course',
          xs: pr.map(p => short(p.date)),
          invert: true,
          fmt: fTime,
          goal: S.plan?.target,
          series: [{ color: 'cy', v: pr.map(p => p.v), dots: true }],
          tip: i => [fTime(pr[i].v), short(pr[i].date)],
        }),
      ),
    );
  out.push(heat('c12'), goalPanel('c6'));
  if (c?.prs?.length)
    out.push(
      panel(
        'Tes records',
        'Enregistrés par COROS',
        'c6',
        h(
          'table.n',
          h(
            'tbody',
            c.prs.map(p =>
              h(
                'tr',
                h('th', { scope: 'row' }, p.name.replace('Half marathon', 'Semi-marathon')),
                h('td', fDate(p.date, { month: 'short', year: 'numeric' })),
                h('td', h('b', fTime(p.sec))),
              ),
            ),
          ),
        ),
      ),
    );
  out.push(shoePanel('c6'));
  return out;
}
function vfcPanel(n) {
  const hv = Object.keys(S.daily)
    .filter(d => S.daily[d].hrv)
    .sort()
    .slice(-Math.max(14, Math.min(n, 120)))
    .map(d => ({ date: d, ...S.daily[d] }));
  return hv.length < 3
    ? null
    : panel(
        'VFC nocturne',
        'Variabilité cardiaque et ta plage normale',
        'c6',
        {
          head: legend([
            ['VFC', 'vi', 'ln'],
            ['Plage normale', 'band'],
          ]),
        },
        lines({
          label: 'VFC nocturne',
          xs: hv.map(p => short(p.date)),
          fmt: v => v,
          band: hv.every(p => p.hrvLow) ? { lo: hv.map(p => p.hrvLow), hi: hv.map(p => p.hrvHigh) } : null,
          series: [{ color: 'vi', v: hv.map(p => p.hrv), dots: true }],
          tip: i => [`${hv[i].hrv} ms`, short(hv[i].date), ...(hv[i].hrvLow ? [`normale ${hv[i].hrvLow} à ${hv[i].hrvHigh}`] : [])],
        }),
        table(['Nuit', 'VFC'], hv.map(p => [short(p.date), p.hrv + ' ms']).reverse()),
      );
}
/* Résumé en clair des quatre dernières semaines, à coller dans une IA. */
function brief() {
  const t = today(),
    days = [...new Set([...S.runs.map(r => r.date), ...[...S.workouts, ...S.cross, ...S.others].map(w => w.date)])]
      .filter(d => d >= addDays(t, -27) && d <= t)
      .sort();
  return [
    X.formText(S, D, t),
    '',
    'Séances des 28 derniers jours :',
    ...days.map(d => X.dossier(S, D, d, t, false)),
    '',
    'À venir sur 14 jours :',
    X.planText(S, D, addDays(t, 1), addDays(t, 14)),
    '',
    'Donne-moi ton avis sur ma forme et sur les prochaines séances.',
  ].join('\n');
}
