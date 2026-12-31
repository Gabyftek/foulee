// Le plan : semaines, déplacement des séances, réglages du plan, envoi et export.
import * as P from '../lib/plan.js';
import * as I from '../lib/import.js';
import * as T from '../lib/plantools.js';
import * as K from '../lib/cross.js';
import { S, ctx, M, all, api, load, ev, toSend, setPref, bestRef, as, mayEdit } from '../lib/state.js';
import { h, J, today, short, fDate, fTime, pTime, cap, act, icon, toast, sheet, ask, F, opt, save, seg } from '../lib/ui.js';
import { open, quiet, render, week } from '../lib/nav.js';
import { RACES, linesOf } from '../lib/context.js';
import { still, swap } from '../lib/motion.js';
import { line as gymLine } from '../lib/gym.js';
import { panel, tile, when, dayItems, itemEnd, push } from './parts.js';
import { addSheet } from './day.js';
import { gymWeek } from './gym.js';
import { addPlan, planForm, bars, takeSemi, draftPanel } from './addplan.js';
import { coachHint, coachLog } from './coach.js';
const { fPace, fKm, addDays, monday, dow } = P;

/* ---------- Déplacer une séance ---------- */
let held = null; // vrai juste après un déplacement au doigt : le toucher ne doit pas ouvrir la séance
const card = id => document.querySelector(`.ses[data-id="${id}"]`);
const say = d => fDate(d, { weekday: 'long', day: 'numeric', month: 'long' });
async function moveGym(g, date) {
  const from = g.date;
  await api('gym/save', { session: g, dates: [date] });
  await quiet();
  toast(`« ${g.title} » déplacé au ${say(date)}.`, {
    label: 'Annuler',
    fn: () => api('gym/save', { session: g, dates: [from] }).then(quiet, e => toast(e.message)),
  });
}
/* Le jour est pris : échanger, ou faire les deux. */
const both = (w, L, date) =>
  new Promise(r => {
    const pick = (t, s, v) =>
        h(
          'button.pick',
          {
            type: 'button',
            onclick: () => {
              r(v);
              d.close();
            },
          },
          h('b', t),
          h('span.small.muted', s),
        ),
      d = sheet(
        cap(say(date)),
        h(
          'div.stack',
          h('p', `${L.length > 1 ? 'Des séances sont déjà prévues' : `« ${L[0].title} » est déjà prévue`} ce jour-là.`),
          pick('Faire les deux le même jour', `« ${w.title} » s’ajoute à la journée`, 'add'),
          L.length === 1 ? pick('Échanger les deux séances', `« ${L[0].title} » passe au ${say(w.date)}`, 'swap') : null,
        ),
      );
    d.addEventListener('close', () => r(null));
  });
async function moveTo(id, date, how) {
  const g = S.gym.find(x => x.id === id);
  if (g) return g.date === date ? null : moveGym(g, date);
  const w = all().find(x => x.id === id);
  if (!w || w.date === date) return;
  const there = all().filter(x => x.date === date);
  how ||= there.length ? await both(w, there, date) : 'move';
  if (!how) return;
  const from = w.date,
    o = how === 'swap' ? there[0] : null;
  await api('workouts/move', { id, date, add: how !== 'swap' });
  await load();
  // Les cartes glissent jusqu'à leur nouvelle place.
  const L = [id, o?.id].filter(Boolean);
  swap(() => render(), {
    kind: 'move',
    names: {
      old: L.map((x, i) => [card(x), 'seance' + i]),
      next: () => L.map((x, i) => [card(x), 'seance' + i]).filter(x => x[0]),
    },
  });
  toast(
    o
      ? 'Les deux séances ont échangé leur jour.'
      : there.length
        ? `Deux séances prévues le ${say(date)}.`
        : `Séance déplacée au ${say(date)}.`,
    {
      label: 'Annuler',
      fn: () => moveTo(id, from, o ? 'swap' : 'add').catch(e => toast(e.message)),
    },
  );
}
/* Au doigt : appui long, puis glisser. */
function grab(b, id) {
  let t = null,
    ghost = null,
    x0,
    y0,
    over = null,
    raf = 0,
    py = 0;
  const stop = () => {
    clearTimeout(t);
    cancelAnimationFrame(raf);
    t = null;
    over?.classList.remove('over');
    over = null;
    if (ghost) {
      ghost.remove();
      ghost = null;
      b.classList.remove('lift');
      held = true;
      setTimeout(() => (held = false), 80);
    }
  };
  const at = (x, y) => {
    const c = document.elementFromPoint(x, y)?.closest?.('.cell[data-date]');
    if (c === over) return;
    over?.classList.remove('over');
    over = c || null;
    if (over && over !== b.closest('.cell')) over.classList.add('over');
  };
  // Près du bord, la page défile toute seule.
  const roll = () => {
    const d = py < 110 ? -9 : py > innerHeight - 130 ? 9 : 0;
    if (d) scrollBy(0, d);
    raf = requestAnimationFrame(roll);
  };
  b.addEventListener(
    'touchstart',
    e => {
      if (e.touches.length > 1) return stop();
      ({ clientX: x0, clientY: y0 } = e.touches[0]);
      t = setTimeout(() => {
        const r = b.getBoundingClientRect();
        navigator.vibrate?.(18);
        ghost = b.cloneNode(true);
        ghost.className += ' ghost';
        ghost.style.cssText = `width:${r.width}px;left:${r.left}px;top:${r.top}px`;
        document.body.append(ghost);
        b.classList.add('lift');
        py = y0;
        roll();
      }, 380);
    },
    { passive: true },
  );
  b.addEventListener(
    'touchmove',
    e => {
      const { clientX: x, clientY: y } = e.touches[0];
      if (!ghost) {
        if (Math.hypot(x - x0, y - y0) > 9) stop();
        return;
      }
      e.preventDefault();
      py = y;
      ghost.style.transform = `translate(${x - x0}px, ${y - y0}px) scale(1.03)`;
      ghost.style.visibility = 'hidden';
      at(x, y);
      ghost.style.visibility = '';
    },
    { passive: false },
  );
  b.addEventListener('touchend', e => {
    const d = ghost && over?.dataset.date;
    if (ghost) e.preventDefault();
    stop();
    if (d) moveTo(id, d).catch(x => toast(x.message));
  });
  b.addEventListener('touchcancel', stop);
  b.addEventListener('contextmenu', e => {
    if (ghost || t) e.preventDefault();
  });
}
function cell(d) {
  const L = dayItems(d),
    t = today(),
    over = v => x => {
      x.preventDefault();
      x.currentTarget.classList.toggle('over', v);
    };
  const c = h(
    'div.cell',
    {
      cls: (d === t ? 'now ' : '') + (L.length ? '' : 'rest'),
      'data-date': d,
      ondragover: over(true),
      ondragleave: over(false),
      ondrop: x => {
        x.preventDefault();
        c.classList.remove('over');
        moveTo(x.dataTransfer.getData('text/plain'), d).catch(z => toast(z.message));
      },
    },
    h('span.cd', h('b', J[dow(d)]), h('span.n', +d.slice(8))),
    h(
      'div.cl-s',
      L.length
        ? L.map(x => {
            const own = (x.t === 'w' || x.t === 'g') && mayEdit(),
              b = h(
                'button.ses',
                {
                  type: 'button',
                  cls: 'k-' + x.c + (x.ok ? ' ok' : ''),
                  draggable: own ? 'true' : null,
                  'data-id': own ? x.key : null,
                  'data-day': d,
                  ondragstart: own ? e => e.dataTransfer.setData('text/plain', x.key) : null,
                  onclick: e => {
                    if (!held) open(d, e.currentTarget, x.key);
                  },
                },
                h('b', x.off ? h('s', x.title) : x.title),
                h('span.n.small', x.t === 'g' ? `${x.g.min} min` : x.sub),
                h('span.st', x.w && ['j:', 'J:'].some(k => S.cm[k + (M[x.w.id]?.date || d)]) ? icon('talk') : null, itemEnd(x)),
              );
            if (own) grab(b, x.key);
            return b;
          })
        : h(
            'button.rst',
            {
              type: 'button',
              disabled: !mayEdit(),
              onclick: () => addSheet(d),
              'aria-label': mayEdit() ? `Ajouter une activité le ${say(d)}` : 'Repos',
            },
            'Repos',
            mayEdit() ? icon('plus') : null,
          ),
    ),
  );
  return c;
}

/* ---------- Envoi vers la montre ---------- */
export function sendMany() {
  const N = { 7: '7 jours', 14: '14 jours', 28: '28 jours', 90: 'Tout, 90 jours au plus' },
    s = opt('n', N),
    info = h('p.muted'),
    bar = h('div.meter', h('i.b-cy', { w: '0%' })),
    upd = () => {
      const L = toSend(+s.value),
        x = L.filter(w => w.watch === 'other').length;
      info.textContent = L.length
        ? `${L.length} séance${L.length > 1 ? 's' : ''} à envoyer, du ${short(L[0].date)} au ${short(L.at(-1).date).replace(/\.$/, '')}.${x ? ` ${x > 1 ? `${x} remplaceront` : 'Une remplacera'} une séance déjà présente ce jour-là.` : ''}`
        : `Tout est déjà sur ton calendrier ${S.link.brand}.`;
      go_.disabled = !L.length;
    },
    go_ = h(
      'button.btn.main.wide',
      {
        onclick: act(async (e, b) => {
          const L = toSend(+s.value);
          let i = 0,
            lost = '';
          bar.hidden = false;
          try {
            for (const w of L) {
              info.textContent = `${i + 1} sur ${L.length} : ${w.title}`;
              const r = await push(w);
              if (r.routeError) lost = r.routeError;
              i++;
              bar.firstChild.style.width = (i / L.length) * 100 + '%';
            }
            d.close();
            toast(
              `${i} séance${i > 1 ? 's envoyées' : ' envoyée'} dans ${S.link.brand}. ${lost ? `Un itinéraire n’est pas parti : ${lost}` : S.icu ? 'Ta montre reçoit la prochaine.' : 'Synchronise ta montre.'}`,
            );
          } finally {
            await quiet();
            if (d.open) upd();
          }
        }, 'Envoi…'),
      },
      `Envoyer vers ${S.link.brand}`,
    ),
    auto = opt('auto', { 0: 'Non', 7: 'Oui, les 7 prochains jours', 14: 'Oui, les 14 prochains jours' });
  bar.hidden = true;
  auto.value = String(S.user.profile.autopush || 0);
  s.onchange = upd;
  auto.onchange = async () => {
    try {
      await setPref({ autopush: +auto.value });
      toast('Préférence enregistrée.');
    } catch (e) {
      toast(e.message);
    }
  };
  const d = sheet(
    'Envoyer vers la montre',
    h(
      'div.stack',
      F('Période', s),
      info,
      bar,
      go_,
      h('hr'),
      F(
        'Envoi automatique',
        auto,
        `À chaque ouverture, Foulée ajoute à ton calendrier ${S.link.brand} les séances qui n’y sont pas et met à jour celles qui ont changé.`,
      ),
      h(
        'p.small.muted',
        S.icu
          ? 'Intervals.icu transmet ensuite tes séances à la montre, si tu as coché l’envoi des séances prévues dans ses réglages. Une Huawei reçoit une seule séance de course à la fois, dans les sept jours. Une séance que tu supprimes ici est aussi retirée du calendrier.'
          : "Ensuite, synchronise ta montre avec l'app COROS : les séances apparaissent dans son calendrier d'entraînement. COROS permet de remplacer une séance, pas de la supprimer.",
      ),
    ),
  );
  upd();
}

/* ---------- Gérer le plan en cours ---------- */
const coming = () => S.workouts.filter(w => w.date >= today());
export async function applyAll(p, meta, ws, msg) {
  const old = all().filter(w => ws.some(x => x.id === w.id)),
    was = Object.fromEntries(Object.keys(meta).map(k => [k, p[k] ?? null]));
  await api('plans/update', { id: p.id, meta, workouts: ws });
  await quiet();
  toast(msg, {
    label: 'Annuler',
    fn: async () => {
      try {
        await api('plans/update', { id: p.id, meta: was, workouts: old });
        await quiet();
      } catch (e) {
        toast(e.message);
      }
    },
  });
}
export const weeksMeta = (p, ws) => {
  const runs = S.workouts.map(w => ws.find(x => x.id === w.id) || w);
  const cross = S.cross.map(w => ws.find(x => x.id === w.id) || w),
    by = Object.fromEntries(T.weekKm(runs).map(w => [w.monday, w.km])),
    sum = m => [...runs, ...cross].filter(w => !w.skipped && monday(w.date) === m).reduce((t, w) => t + w.sec, 0);
  return [...new Set([...Object.keys(by), ...cross.map(w => monday(w.date))])].sort().map(m => ({
    monday: m,
    km: by[m] || 0,
    ...(cross.length ? { h: Math.round(sum(m) / 360) / 10 } : {}),
    phase: p.weeks?.find(x => x.monday === m)?.phase || '',
  }));
};
/* Fenêtre avec aperçu avant et après, recalculé à chaque changement. */
function tool(title, intro, fields, compute, button) {
  const out = h('div', { 'aria-live': 'polite' }),
    old = T.weekKm(coming());
  let r;
  const show = () => {
    try {
      r = compute();
      out.replaceChildren(
        r ? h('div.box.stack', r.say ? h('p.small', r.say) : null, r.same ? null : bars(T.weekKm(r.ws), r.shift ? null : old)) : '',
      );
    } catch (e) {
      r = null;
      out.replaceChildren(h('p.small.t-or', e.message));
    }
  };
  const d = sheet(
    title,
    h(
      'form.stack',
      {
        oninput: show,
        onsubmit: act(async () => {
          show();
          if (!r) return false;
          d.close();
          await applyAll(S.plan, r.meta, r.ws, r.msg);
        }),
      },
      intro ? h('p.muted', intro) : null,
      fields,
      out,
      h('button.btn.main.wide', button),
    ),
  );
  show();
}
let lapPick = null;
function manage() {
  lapPick = null;
  const p = S.plan,
    e = ctx.ePace,
    pick = (ic, t, s, fn, red) =>
      h(
        'button.pick.big',
        {
          type: 'button',
          cls: red ? 'red' : '',
          onclick: () => {
            d.close();
            fn();
          },
        },
        icon(ic),
        h('div', h('b', t), h('span.small.muted', s)),
        icon('r'),
      );
  const d = sheet(
    p.name,
    h(
      'div.stack',
      pick('flag', 'Nom, course et objectif', 'Renommer, changer la date ou le temps visé', () => infoForm(p)),
      coming().length < 3
        ? null
        : pick(
            'runs',
            S.cross.length ? 'Plafonner la course à pied' : 'Plafonner le volume',
            'Raccourcir les grosses semaines sans toucher aux séances rapides',
            () => {
              const mx = Math.max(...T.weekKm(coming()).map(w => w.km), 30),
                c = h('input', { type: 'number', min: 20, max: 250, value: Math.round(mx * 0.9) });
              tool(
                'Plafonner le volume',
                'Les footings raccourcissent d’abord, puis la sortie longue. Les séances rapides restent telles quelles.',
                F('Kilomètres au plus par semaine', c, `Ton pic actuel : ${mx} km`),
                () => {
                  if (!(+c.value >= 20)) throw new Error('Indique un volume d’au moins 20 km.');
                  const ws = T.capWeeks(coming(), +c.value, e),
                    n = ws.filter((w, i) => w.km !== coming()[i].km).length;
                  return {
                    ws,
                    meta: { weeks: weeksMeta(p, ws) },
                    say: n ? `${n} séance${n > 1 ? 's' : ''} raccourcie${n > 1 ? 's' : ''}.` : 'Rien à changer à ce niveau.',
                    msg: 'Volume plafonné.',
                  };
                },
                'Appliquer',
              );
            },
          ),
      p.paces
        ? pick('prog', 'Recaler les allures', 'Après une course ou un test', () => {
            const b = bestRef(),
              ds = opt('m', { 5000: '5 km', 10000: '10 km', 21097.5: 'Semi-marathon', 42195: 'Marathon' }),
              tm = h('input', { placeholder: '35:02', value: b ? fTime(b.sec) : '', inputmode: 'text' });
            ds.value = String(b && [5000, 10000, 21097.5, 42195].includes(b.m) ? b.m : 10000);
            tool(
              'Recaler les allures',
              'Les séances à venir gardent leur structure. Leurs allures suivent ton nouveau chrono.',
              h('div.two', F('Distance courue', ds), F('Ton temps', tm)),
              () => {
                const s = pTime(tm.value);
                if (!s) throw new Error('Écris ton temps comme 35:02 ou 1:16:00.');
                const v = P.vdot(+ds.value, s);
                if (!(v > 15 && v < 90)) throw new Error('Ce temps semble incorrect pour cette distance.');
                const f = P.paces(v).T / p.paces.T,
                  ws = T.rescale(coming(), f, e),
                  n = Math.round((f - 1) * p.paces.T);
                if (Math.abs(f - 1) > 0.25)
                  throw new Error('L’écart est trop grand avec le plan actuel. Construis plutôt un nouveau plan.');
                return {
                  ws,
                  meta: {
                    paces: T.scalePaces(p.paces, f),
                    race: p.race ? Math.round(p.race * f) : null,
                    refText: `ton ${ds.selectedOptions[0].text} en ${fTime(s)}`,
                  },
                  say:
                    Math.abs(n) < 1
                      ? 'Tes allures sont déjà à jour.'
                      : `Seuil : de ${fPace(p.paces.T)} à ${fPace(p.paces.T * f)} /km. Toutes les allures ${n < 0 ? 'accélèrent' : 'ralentissent'} de ${Math.abs(n)} s/km environ.`,
                  msg: 'Allures recalées.',
                };
              },
              'Appliquer',
            );
          })
        : null,
      pick('plan', 'Décaler le plan', 'Après une coupure ou un changement de date', () => {
        const n = h('input', { type: 'number', min: -30, max: 90, value: 7 });
        tool(
          'Décaler le plan',
          'Toutes les séances à venir changent de date, course comprise.',
          F('Nombre de jours', n, 'Un nombre négatif avance le plan. 7 garde les mêmes jours de la semaine.'),
          () => {
            const k = parseInt(n.value);
            if (!k) throw new Error('Indique un nombre de jours.');
            const ws = T.shiftAll(
              all()
                .filter(w => w.date >= today())
                .sort((a, b) => (a.date < b.date ? -1 : 1)),
              k,
            );
            if (ws.some(w => w.date < today())) throw new Error('Des séances se retrouveraient dans le passé.');
            return {
              ws,
              shift: true,
              meta: {
                raceDate: p.raceDate && addDays(p.raceDate, k),
                weeks: p.weeks?.map(w => (w.monday > today() ? { ...w, monday: monday(addDays(w.monday, k)) } : w)) || null,
              },
              say: `Première séance le ${fDate(ws[0].date)}.${p.raceDate ? ` Course le ${fDate(addDays(p.raceDate, k))}.` : ''}`,
              msg: 'Plan décalé.',
            };
          },
          'Décaler',
        );
      }),
      coming().some(x => x.steps.some(s => s.t === 'warm' && !s.rep))
        ? pick('watch', 'Échauffement au bouton Lap', 'Passer aux efforts quand tu appuies sur Lap, pour toutes les séances', () => {
            const has = coming().every(w => w.steps.every(s => s.t !== 'warm' || s.lap));
            tool(
              'Échauffement au bouton Lap',
              'La montre attend que tu appuies sur Lap pour lancer les efforts. La distance prévue reste une estimation pour le total.',
              seg('Fin de l’échauffement', { lap: 'Bouton Lap', fixe: 'Distance prévue' }, has ? 'fixe' : 'lap', k => {
                lapPick = k;
                document.querySelector('dialog[open] form')?.dispatchEvent(new Event('input'));
              }),
              () => {
                const on = (lapPick || (has ? 'fixe' : 'lap')) === 'lap',
                  ws = coming()
                    .filter(w => w.steps.some(s => s.t === 'warm' && !!s.lap !== on))
                    .map(w => ({ ...w, steps: w.steps.map(({ lap, ...s }) => ((s.t === 'warm' ? on : lap) ? { ...s, lap: true } : s)) }));
                return {
                  ws,
                  same: true,
                  meta: {},
                  say: ws.length
                    ? `${ws.length} séance${ws.length > 1 ? 's' : ''} à modifier. Pense ensuite à renvoyer le plan vers la montre.`
                    : 'Rien à changer.',
                  msg: 'Échauffements modifiés.',
                };
              },
              'Appliquer',
            );
          })
        : null,
      as
        ? null
        : [
            pick('share', 'Exporter ou partager', 'Fichier, agenda, tableur, lien pour un proche', exportForm),
            pick('trash', 'Supprimer ce plan', 'Tu pourras le rétablir pendant 30 jours', () => removePlan(p), true),
          ],
    ),
  );
}
function infoForm(p) {
  const N = h('input', { value: p.name, maxlength: 60 }),
    g = opt('g', Object.fromEntries(Object.entries(P.GOALS).map(([k, v]) => [k, v.label]))),
    dt = h('input', { type: 'date', value: p.raceDate || '' }),
    tg = h('input', { value: p.target ? fTime(p.target) : '', placeholder: '1:16:00' });
  g.value = p.goal || 'forme';
  const d = sheet(
    'Nom, course et objectif',
    h(
      'form.stack',
      {
        onsubmit: act(async () => {
          const target = tg.value ? pTime(tg.value) : null,
            b = bestRef();
          if (tg.value && !target) throw new Error('Écris le temps visé comme 45:00 ou 1:16:00.');
          const bad = T.mismatch(g.value, target, b ? P.vdot(b.m, b.sec) : null);
          if (bad) throw new Error(bad.text);
          await api('plans/update', {
            id: p.id,
            meta: { name: N.value.trim() || p.name, goal: g.value, raceDate: dt.value || null, target },
          });
          d.close();
          await quiet();
          toast('Plan modifié.');
        }),
      },
      F('Nom', N),
      h('div.two', F('Objectif', g), F('Temps visé', tg, 'Facultatif')),
      F('Date de la course', dt, 'Facultatif'),
      h('p.small.muted', 'Ces informations ne réécrivent pas les séances. Pour changer les allures, choisis « Recaler les allures ».'),
      h('button.btn.main.wide', 'Enregistrer'),
    ),
  );
}
export function removePlan(p) {
  // Chez Intervals.icu, Foulée retire elle-même ce qu'elle avait envoyé.
  const sent = p.active && !S.icu ? all().filter(w => w.date >= today() && w.watch && w.watch !== 'other').length : 0;
  ask(
    'Supprimer ce plan',
    [
      `« ${p.name} » et ses séances disparaissent de Foulée. Tes sorties et leurs commentaires restent. Tu pourras rétablir le plan pendant 30 jours.`,
      sent
        ? h(
            'p.note',
            `${sent} séance${sent > 1 ? 's sont' : ' est'} déjà dans ton calendrier COROS : Foulée ne peut pas ${sent > 1 ? 'les' : 'la'} supprimer. Un nouveau plan ${sent > 1 ? 'les' : 'la'} remplacera aux mêmes dates, ou supprime-${sent > 1 ? 'les' : 'la'} dans l’app COROS.`,
          )
        : null,
    ].filter(Boolean),
    'Supprimer le plan',
    async () => {
      await api('plans/delete', { id: p.id });
      folded.clear();
      await quiet();
      toast('Plan supprimé.', { label: 'Annuler', fn: () => bring(p, p.active) });
    },
  );
}
async function bring(p, on = true) {
  try {
    const cur = S.plan;
    await api('plans/activate', { id: p.id });
    if (!on && cur) await api('plans/activate', { id: cur.id });
    folded.clear();
    await quiet();
    toast(`« ${p.name} » est rétabli.`);
  } catch (e) {
    toast(e.message);
  }
}
const allPlans = cls =>
  S.plans.length || S.trash.length
    ? panel(
        'Tes plans',
        null,
        cls,
        h(
          'div.list',
          [...S.plans]
            .sort((a, b) => b.active - a.active)
            .map(p =>
              h(
                'div.pl-r',
                h(
                  'div',
                  h('b', p.name),
                  h('span.small.muted', p.active ? 'En cours' : p.raceDate ? `Course le ${short(p.raceDate)}` : 'En pause'),
                ),
                h(
                  'span',
                  p.active ? null : h('button.link.ed', { onclick: act(() => bring(p)) }, 'Reprendre'),
                  h('button.link.danger.me', { onclick: () => removePlan(p) }, 'Supprimer'),
                ),
              ),
            ),
        ),
        S.trash.length
          ? h(
              'details.more',
              h('summary', `Supprimés récemment (${S.trash.length})`),
              h(
                'div.list',
                S.trash.map(p =>
                  h(
                    'div.pl-r',
                    h('div', h('b', p.name), h('span.small.muted', `Supprimé le ${when(p.deletedAt, { day: 'numeric', month: 'long' })}`)),
                    h(
                      'span',
                      h('button.link', { onclick: act(() => bring(p)) }, 'Rétablir'),
                      h(
                        'button.link.danger',
                        {
                          onclick: () =>
                            ask('Supprimer définitivement', `« ${p.name} » ne pourra plus être rétabli.`, 'Supprimer', async () => {
                              await api('plans/delete', { id: p.id, forever: true });
                              await quiet();
                            }),
                        },
                        'Effacer',
                      ),
                    ),
                  ),
                ),
              ),
            )
          : null,
      )
    : null;

/* ---------- Page ---------- */
export const folded = new Set(); // semaines dépliées
export function vPlan() {
  const p = S.plan,
    head = (...b) =>
      h(
        'div.head',
        h(
          'div',
          h('h1', p ? p.name : 'Ton plan'),
          p
            ? h(
                'p.muted',
                p.raceDate
                  ? `${cap(fDate(p.raceDate, { day: 'numeric', month: 'long', year: 'numeric' }))}${p.target ? `, objectif ${fTime(p.target)}` : ''}`
                  : 'Sans course prévue',
              )
            : h('p.muted', 'Aucun plan en cours.'),
        ),
        h('div.row.ed', b),
      ),
    strays = S.strays.length
      ? h(
          'div.alert',
          h(
            'div',
            h(
              'b',
              `Encore dans ton calendrier COROS : ${S.strays
                .map(s => `« ${s.title} » le ${short(s.date)}`)
                .slice(0, 4)
                .join(', ')}${S.strays.length > 4 ? ` et ${S.strays.length - 4} autres` : ''}`,
            ),
            h(
              'p.small',
              'Ces séances ne sont plus dans ton plan. COROS ne permet pas à Foulée de les supprimer : efface-les dans l’app COROS.',
            ),
          ),
          h(
            'button.btn',
            {
              onclick: act(async () => {
                for (const s of S.strays) await api('coros/forget', { date: s.date, slot: s.id });
                await quiet();
              }),
            },
            "C'est fait",
          ),
        )
      : null;
  if (!p)
    return [
      head(h('button.btn.main', { onclick: () => addPlan() }, icon('plus'), 'Ajouter un plan')),
      strays,
      draftPanel('gap'),
      h('p.empty', 'Choisis un plan prêt, importe le tien, ou construis-en un. Foulée le suivra jour après jour et notera tes séances.'),
      allPlans('top'),
    ];
  const t = today(),
    ms = [...new Set(all().map(w => monday(w.date)))].sort(),
    past = all().filter(w => w.date < t && !w.skipped),
    did = past.filter(w => M[w.id]),
    avg = did.length ? Math.round(did.reduce((x, w) => x + ev(w).v, 0) / did.length) : null,
    cw = ms.indexOf(monday(t)),
    b = bestRef(),
    bad = T.mismatch(p.goal, p.target, b ? P.vdot(b.m, b.sec) : null);
  if (!folded.size) folded.add(ms.includes(monday(t)) ? monday(t) : ms[0]).add(addDays(monday(t), 7));
  return [
    head(
      S.sends ? h('button.btn.main', { onclick: sendMany }, icon('watch'), 'Envoyer vers la montre') : null,
      h('button.btn', { onclick: manage }, icon('tune'), 'Gérer le plan'),
      h('button.btn', { onclick: () => addPlan() }, icon('plus'), 'Nouveau plan'),
    ),
    bad
      ? h(
          'div.alert',
          h(
            'div',
            h('b', 'L’objectif de ce plan semble faux'),
            h('p.small', `${bad.text} Les séances à allure course ne sont donc pas les bonnes.`),
          ),
          h(
            'div.row',
            bad.goal === 'semi' ? h('button.btn', { onclick: act(takeSemi) }, 'Prendre le plan semi') : null,
            h(
              'button.btn',
              { onclick: () => planForm({ goal: bad.goal || p.goal, target: p.target, date: p.raceDate, name: p.name, days: '6' }) },
              'En construire un',
            ),
          ),
        )
      : null,
    strays,
    draftPanel('gap'),
    coachHint(),
    h(
      'div.tiles',
      tile('Avancement', cw >= 0 ? `${cw + 1} / ${ms.length}` : ms.length + '', cw >= 0 ? 'semaines' : 'semaines au total'),
      tile('Séances faites', `${did.length} / ${past.length}`, 'à ce jour', 'none'),
      avg != null ? tile('Note moyenne', avg, 'sur 100', avg >= 85 ? 'good' : avg >= 60 ? 'warn' : 'bad') : null,
      S.cross.length
        ? tile(
            'Temps restant',
            K.hours(
              all()
                .filter(w => w.date >= t && !w.skipped)
                .reduce((x, w) => x + w.sec, 0),
            ),
            'tous sports',
          )
        : tile(
            'Volume restant',
            fKm(Math.round(S.workouts.filter(w => w.date >= t && !w.skipped).reduce((x, w) => x + w.km, 0))),
            'à courir',
          ),
    ),
    h(
      'p.small.muted.hint.ed',
      h('span.only-w', 'Fais glisser une séance sur un autre jour pour la déplacer.'),
      h('span.only-m', 'Appuie longuement sur une séance, puis fais-la glisser pour la déplacer.'),
      ' Si le jour est pris, tu choisis entre échanger et faire les deux.',
    ),
    h(
      'div.weeks',
      ms.map(m => {
        const ws = S.workouts.filter(w => monday(w.date) === m),
          km = ws.reduce((x, w) => x + (w.skipped ? 0 : w.km), 0),
          done = S.runs.filter(r => r.date >= m && r.date <= addDays(m, 6)).reduce((x, r) => x + r.km, 0),
          i = p.weeks?.find(w => w.monday === m),
          cw = S.cross.filter(w => monday(w.date) === m && !w.skipped),
          mixed = cw.length > 0,
          sec = L => L.reduce((x, r) => x + r.sec, 0),
          in7 = r => r.date >= m && r.date <= addDays(m, 6),
          goalS = sec(cw) + sec(ws.filter(w => !w.skipped)),
          doneS = mixed ? sec(S.runs.filter(in7)) + sec(K.rides(S.others).filter(in7)) : 0,
          gym = gymWeek(m),
          seen = m <= t && [...S.runs, ...K.rides(S.others)].some(in7);
        return h(
          'details.wk',
          {
            open: folded.has(m),
            cls: m === monday(t) ? 'cur' : '',
            ontoggle: e => {
              e.target.open ? folded.add(m) : folded.delete(m);
            },
          },
          h(
            'summary',
            h('span', h('b', `${short(m)} au ${short(addDays(m, 6))}`), i?.phase ? h('span.muted.small', ' ' + i.phase) : null),
            h(
              'span.n',
              mixed
                ? m <= t
                  ? h('span', h('b', K.hours(doneS)), h('span.muted', ` / ${K.hours(goalS)}`))
                  : K.hours(goalS)
                : m <= t
                  ? h('span', h('b', String(Math.round(done))), h('span.muted', ` / ${Math.round(km)} km`))
                  : `${Math.round(km)} km`,
              gym.n ? h('span.muted.small', m <= t ? `, renfo ${gym.did}/${gym.n}` : `, ${gym.n} renfo`) : null,
            ),
            h(
              'div.meter',
              h('i.b-cy', { w: m <= t ? Math.min(100, mixed ? (doneS / goalS) * 100 : km ? (done / km) * 100 : 0) + '%' : '0' }),
            ),
          ),
          h(
            'div.cells',
            Array.from({ length: 7 }, (_, k) => cell(addDays(m, k))),
          ),
          seen
            ? h(
                'div.wk-f',
                h(
                  'button.link',
                  { type: 'button', onclick: x => week(m, x.currentTarget.closest('.wk')) },
                  S.cm['s:' + m] || S.cm['S:' + m] ? 'Bilan et avis' : 'Bilan de la semaine',
                ),
              )
            : null,
        );
      }),
    ),
    h(
      'div.row.top',
      h('button.btn.ed', { onclick: () => addSheet(t) }, icon('plus'), 'Ajouter une activité'),
      h(
        'button.btn',
        {
          onclick: () => {
            const all = ms.every(m => folded.has(m)),
              D = [...document.querySelectorAll('.wk')];
            D.forEach((x, i) => {
              x.open = !all || ms[i] === monday(t);
            });
            setTimeout(() => render(), still() ? 0 : 340);
          },
        },
        ms.every(m => folded.has(m)) ? 'Replier les semaines' : 'Déplier les semaines',
      ),
    ),
    h(
      'div.grid.top',
      coachLog('c12'),
      p.paces
        ? panel(
            'Tes allures',
            p.refText ? `D'après ${p.refText}` : null,
            'c6',
            h(
              'table.n',
              h(
                'tbody',
                [
                  ['Facile', `${fPace(p.paces.E[0])} à ${fPace(p.paces.E[1])}`],
                  ['Marathon', fPace(p.paces.M)],
                  ['Seuil', fPace(p.paces.T)],
                  ['VMA longue', fPace(p.paces.I)],
                  ['VMA courte', fPace(p.paces.R)],
                  (p.race || (p.target && RACES[p.goal])) && ['Course', fPace(p.race || (p.target / RACES[p.goal][2]) * 1000)],
                ]
                  .filter(Boolean)
                  .map(r => h('tr', h('th', { scope: 'row' }, r[0]), h('td', r[1] + ' /km'))),
              ),
            ),
          )
        : null,
      allPlans('c6'),
    ),
  ];
}

/* ---------- Export ---------- */
function ics() {
  const esc = s => s.replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n'),
    fold = l => {
      const e = new TextEncoder(),
        o = [];
      let c = '';
      for (const ch of l) {
        if (e.encode(c + ch).length > 73) {
          o.push(c);
          c = ' ';
        }
        c += ch;
      }
      return [...o, c].join('\r\n');
    },
    dt = d => d.replaceAll('-', ''),
    stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
  save(
    'Foulee.ics',
    [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Foulee//FR',
      ...S.gym
        .filter(g => g.date >= today())
        .flatMap(g => [
          'BEGIN:VEVENT',
          `UID:${g.id}@foulee`,
          'DTSTAMP:' + stamp,
          'DTSTART;VALUE=DATE:' + dt(g.date),
          'DTEND;VALUE=DATE:' + dt(addDays(g.date, 1)),
          'SUMMARY:' + esc(`${g.title} (${g.min} min)`),
          'DESCRIPTION:' + esc(g.items.map(gymLine).join('\n')),
          'TRANSP:TRANSPARENT',
          'END:VEVENT',
        ]),
      ...all()
        .filter(w => w.date >= today() && !w.skipped)
        .flatMap(w => [
          'BEGIN:VEVENT',
          `UID:${w.id}@foulee`,
          'DTSTAMP:' + stamp,
          'DTSTART;VALUE=DATE:' + dt(w.date),
          'DTEND;VALUE=DATE:' + dt(addDays(w.date, 1)),
          'SUMMARY:' + esc(`${w.sport ? K.sportName(w) + ' : ' : ''}${w.title} (${K.size(w)})`),
          'DESCRIPTION:' + esc(linesOf(w, ctx).join('\n')),
          'TRANSP:TRANSPARENT',
          'END:VEVENT',
        ]),
      'END:VCALENDAR',
    ]
      .map(fold)
      .join('\r\n') + '\r\n',
    'text/calendar',
  );
}
export function exportForm() {
  const p = S.plan,
    nm =
      p.name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\w ]+/g, '')
        .trim()
        .replace(/ +/g, '-')
        .toLowerCase() || 'plan',
    csv = x => `"${String(x).replace(/"/g, '""')}"`;
  const d = sheet(
    'Exporter ou partager',
    h(
      'div.stack',
      h(
        'button.btn.wide',
        {
          onclick: act(async () => {
            // Les notes et le ressenti restent chez toi : seul le plan part.
            const { link } = await api('shares', { plan: JSON.parse(I.exportPlan(p, all())) });
            if (navigator.share) await navigator.share({ title: p.name, url: link }).catch(() => {});
            else {
              await navigator.clipboard.writeText(link);
              toast('Lien copié. Il marche pendant 14 jours.');
            }
          }, 'Préparation…'),
        },
        icon('share'),
        'Lien pour un proche de ton groupe',
      ),
      h(
        'button.btn.wide',
        { onclick: () => save(nm + '.json', I.exportPlan(p, all()), 'application/json') },
        'Fichier Foulée (.json), à réimporter',
      ),
      h(
        'button.btn.wide',
        {
          onclick: () =>
            save(
              nm + '.csv',
              '\ufeffdate;sport;titre;seance;km;minutes\r\n' +
                all()
                  .filter(w => !w.skipped)
                  .map(w =>
                    [
                      w.date,
                      K.sportName(w),
                      csv(w.title),
                      csv(linesOf(w, ctx).join(' + ')),
                      String(w.km).replace('.', ','),
                      Math.round(w.sec / 60),
                    ].join(';'),
                  )
                  .join('\r\n'),
              'text/csv',
            ),
        },
        'Tableur (.csv)',
      ),
      h('button.btn.wide', { onclick: ics }, 'Agenda (.ics)'),
      S.sends
        ? h(
            'button.btn.wide',
            {
              onclick: () => {
                d.close();
                sendMany();
              },
            },
            icon('watch'),
            `Vers ${S.link.brand}`,
          )
        : null,
      h(
        'p.small.muted',
        'Pour une Garmin, ouvre une séance et choisis « Fichier Garmin ». Branche la montre à un ordinateur et copie le fichier dans GARMIN/NewFiles.',
      ),
    ),
  );
}
