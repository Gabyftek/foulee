// Ajouter ou modifier une séance.
import * as P from '../lib/plan.js';
import * as I from '../lib/import.js';
import { S, ctx, api, readCtx } from '../lib/state.js';
import { h, today, toast, act, sheet, F, ask } from '../lib/ui.js';
import { quiet, open } from '../lib/nav.js';

export function editForm(w, day) {
  const nw = !w,
    date = h('input', { type: 'date', value: w?.date || day || today() }),
    km = h('input', { type: 'number', min: 1, max: 200, step: 0.5, value: w ? w.km : 8 }),
    title = h('input', { value: w?.title || 'Footing facile', maxlength: 100 });
  const ez = () => [
      {
        t: 'easy',
        m: Math.round(+km.value * 1000),
        p: P.hrEasy(ctx.lthr) ? null : [Math.round(ctx.ePace) - 12, Math.round(ctx.ePace) + 12],
        hr: P.hrEasy(ctx.lthr),
      },
    ],
    store = async (x, msg) => {
      const taken = (nw || x.date !== w.date) && S.workouts.find(y => y.date === x.date && y.id !== w?.id);
      if (taken) throw new Error(`Une séance est déjà prévue ce jour-là : « ${taken.title} ». Choisis une autre date.`);
      await api(nw ? 'workouts' : 'workouts/save', { workout: x });
      d.close();
      if (location.hash.startsWith('#seance/') && !location.hash.endsWith(x.date)) open(x.date);
      await quiet();
      toast(msg);
    };
  const txt = h('textarea', {
    rows: 3,
    placeholder: '3 km échauffement + 6 x 800 m à 3:15 récup 75 s + 2 km retour au calme',
  });
  const rs = w?.steps.filter(s => s.rep && s.rep > 1) || [],
    reps = rs.map(s => h('input', { type: 'number', min: 1, max: 20, value: s.rep })),
    isEasy = nw || (w.steps.length === 1 && w.steps[0].t === 'easy');
  const d = sheet(
    nw ? 'Ajouter une séance' : 'Modifier la séance',
    h(
      'form.stack',
      {
        onsubmit: act(async () => {
          let steps = nw ? ez() : structuredClone(w.steps),
            i = 0,
            kind = w?.kind || 'E';
          if (isEasy && !nw) steps[0].m = Math.round(+km.value * 1000);
          steps.forEach(s => {
            if (s.rep && s.rep > 1) s.rep = Math.max(1, Math.min(20, +reps[i++].value));
          });
          if (txt.value.trim()) {
            const b = I.build(date.value, title.value, txt.value, readCtx(null, true));
            if (!b.w || b.bad.length) throw new Error(`Étape non comprise : ${b.bad[0] || txt.value}`);
            steps = b.w.steps;
            if (w?.kind !== 'C') kind = b.w.kind;
          }
          const T = P.totals(steps, ctx.ePace);
          if (!date.value) throw new Error('Choisis une date.');
          await store(
            {
              ...(w || { why: 'Séance ajoutée par toi.' }),
              kind,
              title: title.value,
              date: date.value,
              steps,
              km: +T.km.toFixed(1),
              sec: Math.round(T.sec),
              skipped: false,
            },
            nw ? 'Séance ajoutée.' : 'Séance modifiée.',
          );
        }),
      },
      F('Date', date),
      F('Titre', title),
      isEasy ? F('Distance (km)', km) : null,
      rs.map((s, i) => F(`Répétitions de ${P.stepText(s.sets[0]).qty}`, reps[i])),
      F(nw ? 'Étapes' : 'Réécrire les étapes', txt, 'Facultatif'),
      h('button.btn.main.wide', nw ? 'Ajouter' : 'Enregistrer'),
      nw
        ? null
        : h(
            'div.row',
            w.kind !== 'C' && !/allégé/.test(w.title)
              ? h('button.btn', { type: 'button', onclick: act(() => store(P.lighten(w, ctx.ePace), 'Séance allégée.')) }, 'Alléger')
              : null,
            h(
              'button.btn',
              {
                type: 'button',
                onclick: act(() => store({ ...w, skipped: !w.skipped }, w.skipped ? 'Séance rétablie.' : 'Séance remplacée par un repos.')),
              },
              w.skipped ? 'Rétablir' : 'Mettre au repos',
            ),
            h(
              'button.btn.danger',
              {
                type: 'button',
                onclick: () =>
                  ask('Supprimer cette séance', `« ${w.title} » disparaîtra de ton plan.`, 'Supprimer', async () => {
                    await api('workouts/delete', { id: w.id });
                    d.close();
                    await quiet();
                    toast('Séance supprimée.', {
                      label: 'Annuler',
                      fn: async () => {
                        try {
                          await api('workouts', { workout: w });
                          await quiet();
                        } catch (e) {
                          toast(e.message);
                        }
                      },
                    });
                  }),
              },
              'Supprimer',
            ),
          ),
      w?.watch === 'ok' ? h('p.small.muted', "La montre garde l'ancienne version tant que tu ne renvoies pas la séance.") : null,
    ),
  );
}
