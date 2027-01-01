// Toutes les sorties, avec leurs notes.
import * as P from '../lib/plan.js';
import * as A from '../lib/analysis.js';
import * as K from '../lib/cross.js';
import { S, ctx, M, all as every, ev, as } from '../lib/state.js';
import { h, J, today, short, seg, icon } from '../lib/ui.js';
import { lines, ring } from '../lib/charts.js';
import { render } from '../lib/nav.js';
import { panel, dayItems, itemRow } from './parts.js';
import { sourceCard } from './source.js';
const { fPace, fKm, addDays, dow } = P;

const routesBtn = () => h('a.btn.me', { href: '#parcours' }, icon('route'), 'Itinéraires');
const TYPE = { w: 'course', x: 'course', r: 'course', g: 'renfo' },
  typeOf = x => TYPE[x.t] || (x.w ? x.w.sport : ['velo', 'natation', 'tri'].includes(x.o.kind) ? x.o.kind : 'autre'),
  NAMES = { course: 'Course', velo: 'Vélo', natation: 'Natation', tri: 'Triathlon', renfo: 'Renfo', autre: 'Autres' };
export function vRuns() {
  if (!S.runs.length && !S.others.length)
    return [
      h('div.head', h('h1', as ? 'Ses séances' : 'Tes séances'), routesBtn()),
      as ? h('p.empty', 'Aucune séance enregistrée pour le moment.') : panel('Relie tes sorties', null, '', sourceCard()),
    ];
  const t = today(),
    from = addDays(t, -S.span),
    by = {};
  S.runs.filter(r => r.date >= from).forEach(r => (by[r.date] ||= []).push(r));
  // Chaque jour avec tout ce qui y a été fait, à la date où cela a été fait.
  const all = {};
  for (let d = t; d >= from; d = addDays(d, -1)) {
    const x = dayItems(d).filter(y => y.ok && !((y.t === 'w' || y.t === 'c') && M[y.w.id].date !== d));
    if (x.length) all[d] = x;
  }
  const seen = new Set(Object.values(all).flatMap(x => x.map(typeOf))),
    types = Object.keys(NAMES).filter(k => seen.has(k)),
    sort = types.includes(S.sort) ? S.sort : 'tout',
    list = Object.keys(all).filter(d => sort === 'tout' || all[d].some(x => typeOf(x) === sort));
  const side = K.rides(S.others).filter(r => r.date >= from),
    time = k => side.filter(r => r.kind === k).reduce((t, r) => t + r.sec, 0),
    pts = every()
      .filter(w => M[w.id] && w.date >= from)
      .sort((a, b) => (a.date < b.date ? -1 : 1))
      .map(w => ({ w, e: ev(w) })),
    avg = k => {
      const v = pts.map(p => p.e.C.find(c => c.k === k)?.v).filter(x => x != null);
      return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null;
    };
  return [
    h(
      'div.head',
      h(
        'div',
        h('h1', as ? 'Ses séances' : 'Tes séances'),
        h(
          'p.muted',
          `${Object.keys(by).length} jours courus, ${fKm(
            Math.round(
              Object.values(by)
                .flat()
                .reduce((x, r) => x + r.km, 0),
            ),
          )}${time('velo') ? `, vélo ${K.hours(time('velo'))}` : ''}${time('natation') ? `, natation ${K.hours(time('natation'))}` : ''}`,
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
            { tout: 'Note globale', allure: 'Selon l’allure', fc: 'Selon la FC', distance: 'Selon la distance' }[ctx.crit],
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
          ? h(
              'div.segx',
              seg('Activités', Object.fromEntries([['tout', 'Tout'], ...types.map(k => [k, NAMES[k]])]), sort, k => {
                S.sort = k;
                render();
              }),
            )
          : null,
      ),
      list.length
        ? h(
            'div.list.runs',
            list.map(d => {
              const day = all[d].filter(x => sort === 'tout' || typeOf(x) === sort);
              return h(
                'div.hd',
                h('span.d', J[dow(d)], h('small', short(d))),
                h(
                  'div.its',
                  day.map(x => itemRow(x.t === 'g' ? x : { ...x, sub: detail(x) }, d)),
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
  const ride = x.w?.sport ? M[x.w.id].act : ['velo', 'natation'].includes(x.o?.kind) ? K.rideTotal([x.o]) : null;
  if (ride)
    return [
      K.actSize(ride),
      ride.km ? (ride.sport === 'natation' ? `${K.f100(ride.sec / ride.km)} /100 m` : fKm(ride.km)) : '',
      ride.np ? `${ride.np} W` : '',
      ride.hr ? `${ride.hr} bpm` : '',
      ride.up >= 30 ? `D+ ${ride.up} m` : '',
    ]
      .filter(Boolean)
      .join(', ');
  if (x.o) return x.sub;
  const a = x.r ? A.dayTotal([x.r]) : M[x.w.id].act;
  return `${fKm(a.km)}, ${fPace(a.pace)} /km${a.adjusted && Math.abs(a.gap - a.pace) >= 3 ? ` (${fPace(a.gap)} à plat)` : ''}${a.hr ? `, ${a.hr} bpm` : ''}${a.up >= 30 ? `, D+ ${a.up} m` : ''}`;
}
