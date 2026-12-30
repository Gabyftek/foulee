// Construire un plan de vélo ou de triathlon.
import * as P from '../lib/plan.js';
import * as K from '../lib/cross.js';
import { generate } from '../lib/multiplan.js';
import { S, ctx, bestRef } from '../lib/state.js';
import { h, J, today, fDate, fTime, pTime, cap, act, sheet, F, opt } from '../lib/ui.js';
import { bars, done } from './addplan.js';
import { levelsForm } from './cross.js';
const { addDays, diffDays } = P;
const DIST = { 5000: '5 km', 10000: '10 km', 21097.5: 'Semi-marathon', 42195: 'Marathon' };

export function multiForm(o = {}) {
  const t = today(),
    best = bestRef(),
    R = [...S.runs, ...K.rides(S.others)].filter(r => r.date > addDays(t, -28) && r.date <= t),
    avg = Math.round((R.reduce((x, r) => x + r.sec, 0) / 4 / 3600) * 2) / 2,
    num = (n, a) => h('input', { name: n, type: 'number', inputmode: 'decimal', ...a }),
    goal = opt(
      'goal',
      Object.fromEntries(
        Object.entries(P.GOALS)
          .filter(([, g]) => g.cross)
          .map(([k, g]) => [k, g.label]),
      ),
    ),
    date = h('input', { name: 'date', type: 'date', min: addDays(t, 14) }),
    name = h('input', { name: 'name', maxlength: 60, placeholder: 'Facultatif' }),
    dist = num('dist', { min: 20, max: 350, value: 120 }),
    hrs = num('h', { min: 2, max: 25, step: 0.5, value: avg >= 2 ? avg : 6 }),
    peak = num('peak', { min: 2, max: 30, step: 0.5, placeholder: 'Auto' }),
    n = h('select', { name: 'n' }),
    ld = opt('long', Object.fromEntries(J.map((_, i) => [i, cap(fDate(addDays('2026-12-28', i), { weekday: 'long' }))]))),
    rm = opt('refm', DIST),
    rt = h('input', { name: 'ref', placeholder: '42:30', value: best ? fTime(best.sec) : '' }),
    ht = h('input', { type: 'checkbox' }),
    race = h('div.two', F('Date de l’épreuve', date), F('Nom', name)),
    km = F('Distance (km)', dist),
    ref = h('div.two', F('Chrono en course à pied', rm), F('En combien ?', rt)),
    prev = h('div', { 'aria-live': 'polite' }),
    err = h('p.err', { role: 'alert' });
  goal.value = o.goal || 'triM';
  ld.value = '5';
  rm.value = String(best && DIST[best.m] ? best.m : 10000);
  const vis = () => {
    const g = P.GOALS[goal.value],
      tri = !!g.dist,
      was = n.value;
    race.hidden = goal.value === 'velo';
    km.hidden = goal.value !== 'cyclo';
    ref.hidden = !tri;
    const L = tri ? [4, 5, 6, 7, 8, 9] : [3, 4, 5, 6];
    n.replaceChildren(...L.map(x => h('option', { value: x }, `${x} séances`)));
    n.value = String(L.includes(+was) ? was : tri ? 6 : 4);
  };
  vis();
  const known = [
    ctx.ftp ? `FTP ${ctx.ftp} W` : 'FTP inconnue',
    ctx.css ? `natation ${P.fPace(ctx.css)} /100 m au seuil` : 'allure de natation inconnue',
  ].join(', ');
  const f = h(
    'form.stack',
    {
      novalidate: true,
      oninput: e => {
        if (e.target === goal) vis();
        prev.replaceChildren();
        err.textContent = '';
      },
      onsubmit: e => {
        e.preventDefault();
        err.textContent = '';
        try {
          const g = P.GOALS[goal.value],
            sec = ref.hidden ? null : pTime(rt.value);
          if (!race.hidden && !date.value) throw new Error('Indique la date de ton épreuve.');
          if (!race.hidden && diffDays(t, date.value) < 14) throw new Error('L’épreuve doit être dans au moins deux semaines.');
          if (!ref.hidden && !sec) throw new Error('Indique un chrono récent en course à pied, par exemple 42:30.');
          if (!(+hrs.value >= 2 && +hrs.value <= 25)) throw new Error('Indique ton volume actuel, entre 2 et 25 heures par semaine.');
          if (peak.value && !(+peak.value >= +hrs.value)) throw new Error('Le volume maximal doit dépasser le volume actuel.');
          const r = generate({
              goal: goal.value,
              name: name.value.trim(),
              start: t,
              raceDate: race.hidden ? null : date.value,
              raceKm: +dist.value || null,
              n: +n.value,
              h: +hrs.value,
              peak: +peak.value || null,
              longDay: +ld.value,
              ht: ht.checked,
              ref: sec ? { m: +rm.value, sec } : null,
              levels: ctx,
            }),
            made = {
              workouts: r.workouts,
              meta: {
                name: name.value.trim() || g.label,
                goal: goal.value,
                raceDate: race.hidden ? null : date.value,
                target: null,
                paces: r.paces || S.plan?.paces || null,
                weeks: r.weeks,
                refText: sec ? `ton ${DIST[rm.value]} en ${fTime(sec)}` : null,
              },
            };
          prev.replaceChildren(
            h(
              'div.box.stack',
              h('h3', `${r.weeks.length} semaines, ${r.workouts.length} séances`),
              h('p.small.muted', known + '. ', h('button.link', { type: 'button', onclick: levelsForm }, 'Modifier mes repères')),
              r.warnings.map(w => h('p.small.t-or', w)),
              bars(r.weeks),
              h(
                'button.btn.main.wide',
                { type: 'button', onclick: act(() => done(d, made, 'Ton plan est prêt.'), 'Enregistrement…') },
                'Utiliser ce plan',
              ),
            ),
          );
          prev.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        } catch (x) {
          err.textContent = x.message;
          err.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      },
    },
    F('Objectif', goal),
    race,
    km,
    ref,
    h('div.two', F('Séances par semaine', n), F('Longue sortie à vélo', ld)),
    h(
      'div.two',
      F('Volume actuel (h/sem.)', hrs, avg ? `Ta moyenne récente : ${K.hours(avg * 3600)}` : 'Tous sports confondus'),
      F('Volume maximal (h)', peak, 'Auto : 35 % de plus'),
    ),
    h('label.check', ht, 'Séances de semaine sur home trainer'),
    err,
    h('button.btn.main.wide', 'Voir le plan'),
    prev,
  );
  const d = sheet(
    'Plan vélo ou triathlon',
    h('div.stack', S.plan ? h('p.small.muted', `« ${S.plan.name} » restera disponible dans tes plans.`) : null, f),
  );
}
