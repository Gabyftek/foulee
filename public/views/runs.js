// Toutes les sorties, avec leurs notes.
import * as P from '../lib/plan.js';
import * as A from '../lib/analysis.js';
import { S, ctx, M, ev } from '../lib/state.js';
import { h, J, today, short, seg, icon } from '../lib/ui.js';
import { lines, ring } from '../lib/charts.js';
import { render } from '../lib/nav.js';
import { panel, dayItems, itemRow } from './parts.js';
import { sourceCard } from './source.js';
const { fPace, fKm, addDays, dow } = P;

const routesBtn = () => h('a.btn', { href: '#parcours' }, icon('route'), 'Itinéraires');
const TYPE = { w: 'course', x: 'course', r: 'course', g: 'renfo', o: 'autre' },
  NAMES = { course: 'Course', renfo: 'Renfo', autre: 'Autres sports' };
export function vRuns() {
  if (!S.runs.length) return [h('div.head', h('h1', 'Tes séances'), routesBtn()), panel('Relie tes sorties', null, '', sourceCard())];
  const t = today(),
    from = addDays(t, -S.span),
    by = {};
  S.runs.filter(r => r.date >= from).forEach(r => (by[r.date] ||= []).push(r));
  // Chaque jour avec tout ce qui y a été fait, à la date où cela a été fait.
  const all = {};
  for (let d = t; d >= from; d = addDays(d, -1)) {
    const x = dayItems(d).filter(y => y.ok && !(y.t === 'w' && M[y.w.id].date !== d));
    if (x.length) all[d] = x;
  }
  const seen = new Set(Object.values(all).flatMap(x => x.map(y => TYPE[y.t]))),
    types = ['course', 'renfo', 'autre'].filter(k => seen.has(k)),
    sort = types.includes(S.sort) ? S.sort : 'tout',
    list = Object.keys(all).filter(d => sort === 'tout' || all[d].some(x => TYPE[x.t] === sort));
  const pts = S.workouts.filter(w => M[w.id] && w.date >= from).map(w => ({ w, e: ev(w) })),
    avg = k => {
      const v = pts.map(p => p.e.C.find(c => c.k === k)?.v).filter(x => x != null);
      return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null;
    };
  return [
    h(
      'div.head',
      h(
        'div',
        h('h1', 'Tes séances'),
        h(
          'p.muted',
          `${Object.keys(by).length} jours courus, ${fKm(
            Math.round(
              Object.values(by)
                .flat()
                .reduce((x, r) => x + r.km, 0),
            ),
          )}`,
        ),
      ),
      h(
        'div.row',
        routesBtn(),
        seg('Période', { 30: '30 j', 90: '90 j', 365: '1 an' }, S.span, k => {
          S.span = k;
          render({ fresh: true });
        }),
      ),
    ),
    pts.length
      ? h(
          'div.grid',
          panel(
            'Note de tes séances',
            { tout: 'Note globale', allure: "Selon l'allure", fc: 'Selon la FC', distance: 'Selon la distance' }[ctx.crit],
            'c8',
            pts.length > 1
              ? lines({
                  label: 'Note des séances',
                  H: 190,
                  xs: pts.map(p => short(p.w.date)),
                  series: [{ color: 'cy', v: pts.map(p => p.e.v), fill: true, dots: true }],
                  zero: true,
                  fmt: v => v,
                  tip: i => [`${pts[i].e.v} sur 100`, pts[i].w.title, short(pts[i].w.date)],
                })
              : h('p.muted', 'La courbe apparaît à partir de deux séances évaluées.'),
          ),
          panel(
            'Moyennes',
            'Sur la période',
            'c4',
            h(
              'div.trio',
              [
                ['distance', 'Distance'],
                ['allure', 'Allure'],
                ['fc', 'FC'],
              ].map(([k, l]) => {
                const v = avg(k);
                return v == null ? null : h('div', ring(v, v >= 85 ? 'good' : v >= 60 ? 'warn' : 'bad', 'sm', l), h('b', l));
              }),
            ),
          ),
        )
      : S.plan
        ? null
        : h('p.note', 'Ajoute un plan pour noter tes séances.'),
    h(
      'section.panel.top',
      h(
        'div.row.between',
        h('h2', 'Historique'),
        types.length > 1
          ? seg('Activités', Object.fromEntries([['tout', 'Tout'], ...types.map(k => [k, NAMES[k]])]), sort, k => {
              S.sort = k;
              render();
            })
          : null,
      ),
      list.length
        ? h(
            'div.list.runs',
            list.map(d => {
              const day = all[d].filter(x => sort === 'tout' || TYPE[x.t] === sort);
              return h(
                'div.hd',
                h('span.d', J[dow(d)], h('small', short(d))),
                h(
                  'div.its',
                  day.map(x => itemRow(x.t === 'g' || x.t === 'o' ? x : { ...x, sub: detail(x) }, d)),
                ),
              );
            }),
          )
        : h('p.muted', 'Rien sur cette période.'),
    ),
  ];
}
/* Chiffres de course d'une ligne : distance, allure, équivalent plat, FC, dénivelé. */
function detail(x) {
  const a = x.r ? A.dayTotal([x.r]) : M[x.w.id].act;
  return `${fKm(a.km)}, ${fPace(a.pace)} /km${a.adjusted && Math.abs(a.gap - a.pace) >= 3 ? ` (${fPace(a.gap)} à plat)` : ''}${a.hr ? `, ${a.hr} bpm` : ''}${a.up >= 30 ? `, D+ ${a.up} m` : ''}`;
}
