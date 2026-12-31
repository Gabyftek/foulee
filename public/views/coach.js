// Le coach dans l'interface : son avis, sa proposition à accepter ou refuser, et ce qu'il a déjà changé.
import * as P from '../lib/plan.js';
import * as C from '../lib/coach.js';
import { size } from '../lib/cross.js';
import { S, D, ctx, all, as } from '../lib/state.js';
import { h, J, today, short, fDate, act, icon } from '../lib/ui.js';
import { open } from '../lib/nav.js';
import { burst } from '../lib/motion.js';
import { DELTA } from './parts.js';
import { applyAll, weeksMeta, sendMany } from './plan.js';
const { fPace, dow, diffDays } = P;

let memo = {};
/* L'analyse ne se refait que si les données ont changé. */
export const review = () => {
  const t = today();
  if (memo.w !== S.workouts || memo.r !== S.runs || memo.p !== S.plan || memo.c !== ctx || memo.t !== t)
    memo = { w: S.workouts, r: S.runs, p: S.plan, c: ctx, t, v: C.review(S, D, t) };
  return memo.v;
};
const orb = tone => h('span.orb', { cls: 'o-' + (DELTA[tone] || 'cy'), 'aria-hidden': 'true' }, h('i'), icon('runs'));
const paceOf = w => {
  const T = P.totals(w.steps, ctx.ePace);
  return T.workPace && P.flat(w.steps).some(s => s.t === 'work' && s.p) ? fPace(T.workPace) + ' /km' : '';
};
function row(r, w) {
  const o = all().find(x => x.id === w.id),
    moved = w.date !== o.date,
    sub = x => (r.paces ? paceOf(x) : x.skipped ? '' : size(x));
  if (r.kind === 'decale' && w.skipped) return null;
  return h(
    'li',
    h('span.d', J[dow(o.date)], h('small', short(o.date))),
    h('span.was', h('b', o.title), h('small.n', sub(o))),
    h('i.arr', { 'aria-hidden': 'true' }),
    h(
      'span.to',
      h('b', w.skipped ? 'Repos' : moved ? `${J[dow(w.date)]} ${short(w.date)}` : w.title),
      h('small.n', w.skipped ? '' : moved ? w.title : sub(w)),
    ),
  );
}
/* Notes des dernières séances : hauteur et couleur selon la réussite. */
const trail = L =>
  h(
    'div.trail',
    { role: 'group', 'aria-label': 'Tes dernières séances notées' },
    L.map(x => {
      const b = h('i', { cls: 'b-' + DELTA[x.e.tone] });
      b.style.height = Math.max(8, x.e.v) + '%';
      return h(
        'button',
        {
          type: 'button',
          'data-day': x.w.date,
          'aria-label': `${x.w.title}, ${fDate(x.date)} : ${x.e.v} sur 100`,
          onclick: () => open(x.w.date),
        },
        h('span.n', x.e.v),
        h('span.tb', b),
        h('small', J[dow(x.date)][0] + ' ' + +x.date.slice(8)),
      );
    }),
  );
function proposal(r) {
  const p = S.plan,
    t = today(),
    rows = r.ws.map(w => row(r, w)).filter(Boolean),
    ef = C.effect(S, r),
    d = Math.round(ef.after - ef.before),
    answer = ok =>
      act(async (_, b) => {
        const coach = C.remember(p, r, ok, t);
        if (!ok) return applyAll(p, { coach }, [], 'Entendu, le plan reste tel quel.');
        burst(b.closest('.coach').querySelector('.orb'));
        await applyAll(p, { ...(r.meta || {}), ...(r.paces ? {} : { weeks: weeksMeta(p, r.ws) }), coach }, r.ws, 'Ton plan est adapté.');
      });
  return [
    h(
      'ul.dots',
      r.why.map(x => h('li', x)),
    ),
    h('ol.diff', rows.slice(0, 3)),
    rows.length > 3 ? h('details.more', h('summary', `Voir les ${rows.length - 3} autres séances`), h('ol.diff', rows.slice(3))) : null,
    !r.paces && r.kind !== 'decale' && Math.abs(d) >= 1
      ? h('p.small.muted', `Sur ces séances : ${Math.round(ef.before)} km prévus, ${Math.round(ef.after)} km après l’ajustement.`)
      : null,
    h(
      'div.row',
      h('button.btn.main', { onclick: answer(true) }, 'Adapter mon plan'),
      h('button.btn', { onclick: answer(false) }, 'Garder tel quel'),
    ),
  ];
}
export function coachPanel(cls) {
  const v = review();
  if (!v) return null;
  const r = v.prop,
    a = r || v,
    old = S.coros ? all().filter(w => w.watch === 'stale' && w.date >= today() && diffDays(today(), w.date) <= 14).length : 0;
  return h(
    'section.panel.coach',
    { cls: cls + ' ' + (DELTA[a.tone] || 'mu') + (r ? ' ask' : ''), id: 'coach' },
    h('div.co-h', orb(a.tone), h('div', h('p.lb', r ? 'Ton coach propose' : 'Ton coach'), h('h2', a.title))),
    h('p', a.text),
    r ? proposal(r) : null,
    v.recent.length > 1 ? trail(v.recent) : null,
    !r && old
      ? h(
          'div.row',
          h(
            'button.btn',
            { onclick: sendMany },
            icon('watch'),
            old > 1 ? `Mettre à jour ${old} séances sur la montre` : 'Mettre à jour la montre',
          ),
        )
      : null,
  );
}
export const coachAsks = () => !!review()?.prop;
/* Rappel court, sur les autres pages. */
export const coachHint = () => {
  const r = !as && review()?.prop;
  return r
    ? h(
        'div.cue.gap',
        icon('flag'),
        h('p', h('b', 'Ton coach propose. '), r.title + '.'),
        h('a.btn', { href: '#jour/coach' }, 'Voir la proposition'),
      )
    : null;
};
/* Consigne personnelle pour la séance, tirée de la dernière du même genre. */
export function cueLine(w) {
  const x = !as && C.cue(S, D, w, today());
  return x ? h('div.cue', icon('flag'), h('p', h('b', 'Consigne du coach. '), x)) : null;
}
export function coachLog(cls) {
  const L = S.plan?.coach?.log || [];
  return L.length
    ? h(
        'section.panel',
        { cls },
        h('header.ph', h('div', h('h2', 'Journal du coach'), h('p', 'Les ajustements que tu as acceptés'))),
        h(
          'ol.log',
          [...L]
            .reverse()
            .map(l =>
              h(
                'li',
                h('span.small.muted', fDate(l.d)),
                h('b', l.t),
                h('span.small.muted', `${l.n} séance${l.n > 1 ? 's' : ''} modifiée${l.n > 1 ? 's' : ''}`),
              ),
            ),
        ),
      )
    : null;
}
