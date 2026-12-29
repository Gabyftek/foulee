// Suivi du groupe : la fiche d'un membre qui partage, et le choix de partager côté membre.
import { S, api } from '../lib/state.js';
import { h, J, today, short, fDate, fTime, nf, act, toast, full, toggle, cap } from '../lib/ui.js';
import { lines } from '../lib/charts.js';
import { quiet, render } from '../lib/nav.js';
import { fKm, fPace, fDur, addDays, diffDays, monday, dow, GOALS } from '../lib/plan.js';
import { panel, tile, DELTA, KC, when } from './parts.js';

const toneOf = v => (v >= 85 ? 'good' : v >= 60 ? 'warn' : 'bad');
function planPart(r) {
  const p = r.plan,
    t = r.today;
  if (!p) return [h('p.muted', `${r.name} n’a pas de plan en cours.`), vol(r)];
  const m = monday(t),
    W = r.workouts,
    past = W.filter(w => w.date < t && !w.skipped),
    did = W.filter(w => w.did && !w.skipped),
    marks = did.map(w => w.did.score),
    avg = marks.length ? Math.round(marks.reduce((a, b) => a + b, 0) / marks.length) : null,
    week = W.filter(w => monday(w.date) === m),
    next = W.filter(w => w.date > addDays(m, 6) && w.date <= addDays(m, 13)),
    phase = p.weeks.find(w => w.monday === m)?.phase,
    row = w =>
      h(
        'details.more.pw',
        h(
          'summary',
          h('span.d', J[dow(w.date)], h('small', short(w.date))),
          h('i', { cls: 'b-' + KC[w.kind] }),
          h(
            'span.k',
            w.skipped ? h('s', w.title) : w.title,
            h('small.muted.n', w.did ? `${fKm(w.did.km)} courus pour ${fKm(w.km)}` : fKm(w.km)),
          ),
          w.did
            ? h('span', { class: 'pill n ' + DELTA[toneOf(w.did.score)] }, w.did.score)
            : w.date < t && !w.skipped
              ? h('span.pill.mu', 'non courue')
              : null,
        ),
        h(
          'ul.dots',
          (w.steps || []).map(x => h('li', x)),
        ),
      );
  return [
    h(
      'p.muted',
      [
        GOALS[p.goal]?.label,
        p.raceDate && `course le ${fDate(p.raceDate, { day: 1, month: 'long', year: 1 })}`,
        p.target && `objectif ${fTime(p.target)}`,
      ]
        .filter(Boolean)
        .join(', '),
    ),
    h(
      'div.tiles',
      p.raceDate && p.raceDate >= t ? tile('Course', 'J-' + diffDays(t, p.raceDate)) : null,
      tile('Séances faites', `${did.filter(w => w.date < t).length} / ${past.length}`, 'à ce jour', 'none'),
      avg != null ? tile('Note moyenne', avg, 'sur 100', toneOf(avg)) : null,
      r.lastRun ? tile('Dernière sortie', fKm(r.lastRun.km), short(r.lastRun.date), 'none') : null,
    ),
    week.length ? panel('Cette semaine', phase, '', h('div.list', week.map(row))) : null,
    next.length
      ? panel('La semaine suivante', p.weeks.find(w => w.monday === addDays(m, 7))?.phase, '', h('div.list', next.map(row)))
      : null,
    vol(r),
    p.coach.length
      ? panel(
          'Ajustements du coach',
          null,
          '',
          h(
            'ul.dots',
            [...p.coach].reverse().map(l => h('li', `${cap(short(l.d))} : ${l.t}`)),
          ),
        )
      : null,
  ];
}
const vol = r =>
  panel(
    'Volume',
    'Kilomètres courus par semaine',
    '',
    lines({
      label: 'Volume par semaine',
      H: 170,
      zero: true,
      xs: r.volume.map(v => short(v.monday)),
      fmt: v => v,
      series: [{ color: 'cy', v: r.volume.map(v => v.km), fill: true, dots: true }],
      tip: i => [fKm(r.volume[i].km), 'Semaine du ' + short(r.volume[i].monday)],
    }),
  );
function formPart(r) {
  const f = r.forme,
    graph = (k, name, fmt, color, inv, axis) => {
      const P = f.days.filter(x => x[k]);
      return P.length > 2
        ? panel(
            name,
            fmt(P.at(-1)[k]),
            '',
            lines({
              label: name,
              H: 150,
              xs: P.map(x => short(x.d)),
              invert: inv,
              fmt: axis || fmt,
              series: [{ color, v: P.map(x => x[k]) }],
              tip: i => [fmt(P[i][k]), short(P[i].d)],
            }),
          )
        : null;
    };
  return [
    h(
      'div.tiles',
      f.vo2 ? tile('VO2max', nf(f.vo2, 1)) : null,
      f.thr ? tile('Allure seuil', fPace(f.thr) + ' /km') : null,
      f.lthr ? tile('FC au seuil', f.lthr + ' bpm') : null,
    ),
    graph('vo2', 'VO2max', v => nf(v, 1), 'cy'),
    graph('thr', 'Allure seuil', v => fPace(v) + ' /km', 'or', true, fPace),
    graph(
      'hrv',
      'VFC la nuit',
      v => v + ' ms',
      'vi',
      false,
      v => Math.round(v),
    ),
    graph(
      'rhr',
      'FC au repos',
      v => v + ' bpm',
      'gr',
      false,
      v => Math.round(v),
    ),
    graph(
      'sleep',
      'Sommeil',
      v => fDur(v * 60),
      'vi',
      false,
      v => nf(v / 60, 1) + ' h',
    ),
    f.days.length ? null : h('p.muted', 'Aucune mesure de forme pour le moment.'),
  ];
}
export async function openPerson(p) {
  const r = await api('people/view?id=' + encodeURIComponent(p.id));
  full(r.name, {
    top: h('p.small.muted', `${r.plan?.name ? r.plan.name + '. ' : ''}Lecture seule. ${r.name} voit que tu as consulté sa fiche.`),
    body: [r.shares.plan ? planPart(r) : null, r.shares.forme ? [h('h2', 'Sa forme'), formPart(r)] : null].flat(3).filter(Boolean),
  });
}
/* Ligne d'un membre dans « Ton groupe ». */
export const personInfo = p => {
  const s = p.partage,
    on = s?.plan || s?.forme;
  return [
    h(
      'span.small.muted',
      [
        p.watch ? `${p.watch}${p.synced ? `, relevé ${when(p.synced, { day: 'numeric', month: 'short' })}` : ''}` : 'Aucune montre reliée',
        p.created ? `inscription ${when(p.created, { day: 'numeric', month: 'short' })}` : '',
      ]
        .filter(Boolean)
        .join(', '),
    ),
    on
      ? h('button.btn', { type: 'button', onclick: act(() => openPerson(p)) }, s.plan ? 'Voir son plan' : 'Voir sa forme')
      : p.asked
        ? h('span.small.muted', `Accès demandé le ${when(p.asked, { day: 'numeric', month: 'long' })}, sans réponse pour le moment.`)
        : h(
            'button.btn',
            {
              type: 'button',
              onclick: act(async () => {
                await api('people/ask', { id: p.id });
                p.asked = Date.now() / 1000;
                toast(`Demande envoyée. ${p.name} choisit dans son appli.`);
                render();
              }),
            },
            'Demander à suivre son plan',
          ),
  ];
};

/* ---------- Côté membre ---------- */
const answer = (plan, forme) => api('partage', { plan, forme });
export function shareAsk(cls) {
  const u = S.user;
  if (u.admin || !u.host || !u.profile.demande) return null;
  const reply = (plan, forme, msg) =>
    act(async () => {
      await answer(plan, forme);
      await quiet();
      toast(msg);
    });
  return panel(
    `${u.host} aimerait suivre ton plan`,
    null,
    cls,
    h(
      'p',
      `Si tu acceptes, ${u.host} verra ton plan, les séances que tu as courues avec leur distance et leur note, et ton volume. Jamais ton ressenti, tes notes personnelles ni tes adresses.`,
    ),
    h(
      'p.small.muted',
      'Ta forme (VO2max, fréquence cardiaque, sommeil) reste privée, sauf si tu choisis de la partager aussi. Tu peux arrêter à tout moment dans les réglages.',
    ),
    h(
      'div.row',
      h('button.btn.main', { onclick: reply(true, false, 'Ton plan est partagé.') }, 'Partager mon plan'),
      h('button.btn', { onclick: reply(true, true, 'Ton plan et ta forme sont partagés.') }, 'Mon plan et ma forme'),
      h('button.btn', { onclick: reply(false, false, 'Tes données restent privées.') }, 'Non merci'),
    ),
  );
}
export function sharePanel(cls) {
  const u = S.user;
  if (u.admin || !u.host) return null;
  const p = { plan: !!u.profile.partage?.plan, forme: !!u.profile.partage?.forme },
    set = o =>
      answer(Object.assign(p, o).plan, p.forme)
        .then(quiet)
        .catch(e => toast(e.message)),
    seen = u.profile.partage?.vu;
  return panel(
    `Partager avec ${u.host}`,
    'La personne qui gère Foulée',
    cls,
    toggle('Mon plan et mes séances', p.plan, v => set({ plan: v }), 'Séances prévues et courues, notes, volume'),
    toggle('Ma forme', p.forme, v => set({ forme: v }), 'VO2max, seuil, VFC, FC au repos, sommeil'),
    h(
      'p.small.muted',
      seen && (p.plan || p.forme)
        ? `Dernière consultation : ${when(seen)}.`
        : 'Ton ressenti, tes notes et tes adresses ne sont jamais montrés.',
    ),
  );
}
