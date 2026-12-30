// Progrès : volume, forme, allure à FC fixe, VFC, prévisions, régularité, records, chaussures.
import * as P from '../lib/plan.js';
import * as A from '../lib/analysis.js';
import * as X from '../lib/context.js';
import { S, D, ctx } from '../lib/state.js';
import { h, today, short, fDate, fTime, cap, nf, act, toast, icon, table } from '../lib/ui.js';
import { lines, legend } from '../lib/charts.js';
import { panel } from './parts.js';
import { askCoach } from './chat.js';
import { volume, intensity, goalPanel, last28 } from './home.js';
import { sourceCard } from './source.js';
import * as K from '../lib/cross.js';
import { hoursPanel, crossPanels } from './cross.js';
import { multi } from './home.js';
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
export function vProg() {
  const t = today(),
    c = S.user.profile.coros;
  if (!S.runs.length && !S.others.length)
    return [h('div.head', h('h1', 'Tes progrès')), panel('Relie tes sorties', null, '', sourceCard())];
  const both = multi() || K.rides(S.others).length > 4,
    out = [...(both ? [hoursPanel(26, 'c12')] : []), ...(S.runs.length ? [volume(26, 'c12')] : [])];
  const fi = A.fitness(K.loads(S, ctx), t, ctx.lthr, 120);
  if (fi.length > 14) {
    const L = fi.at(-1),
      bal = L.fit - L.fat;
    out.push(
      panel(
        'Forme et fatigue',
        bal > L.fit * 0.1 ? 'Tu es frais' : bal > -L.fit * 0.2 ? 'Tu es en équilibre' : 'Tu accumules de la fatigue',
        'c8',
        {
          head: legend([
            ['Forme, 42 jours', 'cy'],
            ['Fatigue, 7 jours', 'or', 'ln'],
          ]),
        },
        lines({
          label: 'Forme et fatigue',
          xs: fi.map(p => short(p.date)),
          zero: true,
          fmt: v => v,
          series: [
            { color: 'cy', v: fi.map(p => p.fit), fill: true },
            { color: 'or', v: fi.map(p => p.fat) },
          ],
          tip: i => [short(fi[i].date), `Forme ${nf(fi[i].fit)}`, `Fatigue ${nf(fi[i].fat)}`],
        }),
        h(
          'p.small.muted',
          'Calcul de Foulée à partir de la durée et de l’intensité de tes courses, de ton vélo et de ta natation. Le renforcement n’y entre pas.',
        ),
      ),
    );
  }
  out.push(intensity(last28(), 'Temps passé sur 28 jours', 'c4'));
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
      .slice(-26);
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
  const hv = Object.keys(S.daily)
    .filter(d => S.daily[d].hrv)
    .sort()
    .slice(-42)
    .map(d => ({ date: d, ...S.daily[d] }));
  if (hv.length >= 3)
    out.push(
      panel(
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
      ),
    );
  const g = (S.plan && RACES[S.plan.goal]) || RACES['10k'],
    pr = Object.keys(S.daily)
      .filter(d => S.daily[d][g[0]])
      .sort()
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
  if (both) out.push(...crossPanels());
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
  return [
    h(
      'div.head',
      h('h1', 'Tes progrès'),
      S.claude.coach
        ? h(
            'button.btn',
            { onclick: () => askCoach('Fais le point sur ma forme et dis-moi si mon plan est toujours adapté à mon objectif.') },
            icon('talk'),
            'Faire le point avec le coach',
          )
        : h(
            'button.btn',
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
    h('div.grid', out),
  ];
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
