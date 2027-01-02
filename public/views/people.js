// Suivi du groupe : la fiche d'un membre qui partage, et le choix de partager côté membre.
import { S, api, load } from '../lib/state.js';
import { h, J, today, short, fDate, fTime, nf, act, toast, full, toggle, cap, sheet, F, icon } from '../lib/ui.js';
import { lines } from '../lib/charts.js';
import { quiet, render } from '../lib/nav.js';
import { fKm, fPace, fDur, addDays, diffDays, monday, dow, GOALS } from '../lib/plan.js';
import { panel, tile, DELTA, KC, when } from './parts.js';
import { asked, waitLine } from './chat.js';

const toneOf = v => (v >= 85 ? 'good' : v >= 60 ? 'warn' : 'bad');
function planPart(r) {
  const p = r.plan,
    t = r.today;
  if (!p) return [h('p.muted', `${r.name} n’a pas de plan en cours.`), vol(r)];
  const m = monday(t),
    W = r.workouts,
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
            h(
              'small.muted.n',
              w.sport ? (w.did ? `${w.did.size} pour ${w.size}` : w.size) : w.did ? `${fKm(w.did.km)} courus pour ${fKm(w.km)}` : fKm(w.km),
            ),
          ),
          w.did
            ? h('span', { class: 'pill n ' + DELTA[toneOf(w.did.score)] }, w.did.score)
            : w.date < t && !w.skipped
              ? h('span.pill.mu', w.sport ? 'non faite' : 'non courue')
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
      tile(
        'Séances faites',
        `${p.tally.did} / ${p.tally.of}`,
        p.tally.since <= t ? `depuis le ${short(p.tally.since)}` : 'à ce jour',
        'none',
      ),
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
/* Demander un avis à Claude sur ses séances, depuis sa fiche. */
function avisPart(r) {
  const box = h('div.stack');
  const redo = async () => {
    await load().catch(() => {});
    fill();
  };
  const line = (k, date, title, sub, x) => {
    const key = `${r.id}|${k}`,
      dr = (S.avis || []).find(a => a.uid === r.id && a.k === k),
      wait = asked('member', key);
    return h(
      'div.av-r',
      h('div', h('b', title), h('span.small.muted', sub)),
      wait
        ? waitLine('member', key)
        : dr
          ? h('button.btn.main', { type: 'button', onclick: () => avisForm(dr, () => ((x.src = 'proche'), redo()), redo) }, 'Relire')
          : x.src && x.src !== 'proche'
            ? h('span.small.muted', 'Déjà un avis de son coach')
            : h(
                'button.btn',
                {
                  type: 'button',
                  onclick: act(async () => {
                    await api('avis/ask', { id: r.id, ...date });
                    await redo();
                  }, 'Demande…'),
                },
                x.src ? 'Refaire l’avis' : 'Demander un avis',
              ),
    );
  };
  const fill = () =>
    box.replaceChildren(
      ...(!r.shares.coach
        ? [
            h(
              'p',
              `Tu peux demander à Claude un avis sur ses séances, le relire, puis le lui envoyer. ${r.name} doit d’abord donner son accord.`,
            ),
            r.asked
              ? h('p.small.muted', `Demande envoyée le ${when(r.asked, { day: 'numeric', month: 'long' })}, sans réponse pour le moment.`)
              : h(
                  'div.row',
                  h(
                    'button.btn.main',
                    {
                      type: 'button',
                      onclick: act(async () => {
                        await api('people/ask', { id: r.id, coach: true });
                        r.asked = Date.now() / 1000;
                        fill();
                        toast(`Demande envoyée. ${r.name} répond dans son appli.`);
                      }),
                    },
                    'Demander son accord',
                  ),
                ),
          ]
        : !S.claude.coach
          ? [h('p', 'Active d’abord ton coach dans l’onglet Coach : c’est ton Claude qui prépare l’avis.')]
          : r.recent.days.length
            ? [
                h('p.small.muted', `Claude ne lit alors que les données de ${r.name}. Rien ne part avant que tu l’aies relu.`),
                r.recent.weeks.map(w => line('s:' + w.d, { week: w.d }, `Semaine du ${short(w.d)}`, 'Bilan', w)),
                r.recent.days.map(x => line('j:' + x.d, { date: x.d }, x.title, `${short(x.d)}, ${fKm(x.km)}`, x)),
              ].flat()
            : [h('p.muted', `Aucune sortie de ${r.name} ces dix derniers jours.`)]),
    );
  fill();
  const on = () => (box.isConnected ? fill() : removeEventListener('coach', on));
  addEventListener('coach', on);
  return panel('Tes avis de coach', `Pour ${r.name}`, 'claude', box);
}
/* Relire et corriger avant d'envoyer. */
export function avisForm(a, sent, dropped) {
  const res = h('textarea', { rows: 2, maxlength: 200, value: a.body.resume }),
    txt = h('textarea', { rows: 8, maxlength: 2500, value: a.body.texte }),
    tip = h('textarea', { rows: 3, maxlength: 500, value: a.body.conseil }),
    d = sheet(
      `Avis pour ${a.name}`,
      h(
        'form.stack',
        {
          onsubmit: act(async () => {
            await api('avis/send', { id: a.id, resume: res.value, commentaire: txt.value, conseil: tip.value });
            d.close();
            await (sent || (() => quiet(true)))();
            toast(`Avis envoyé à ${a.name}.`);
          }, 'Envoi…'),
        },
        h(
          'p.small.muted',
          `${a.k[0] === 's' ? 'Semaine' : 'Séance'} du ${fDate(a.k.slice(2), { day: 'numeric', month: 'long' })}. ${a.name} verra que c’est toi qui l’envoies, avec l’aide de Claude.`,
        ),
        F('En bref', res),
        F('Ton avis', txt),
        F('Pour la suite', tip, 'Facultatif'),
        h('button.btn.main.wide', `Envoyer à ${a.name}`),
        h(
          'button.link.danger',
          {
            type: 'button',
            onclick: act(async () => {
              await api('avis/delete', { id: a.id });
              d.close();
              await (dropped || (() => quiet(true)))();
              toast('Avis écarté.');
            }),
          },
          'Écarter cet avis',
        ),
      ),
    );
}
export const avisPanels = cls =>
  (S.avis || []).map(a =>
    panel(
      `Ton avis pour ${a.name} est prêt`,
      `${a.k[0] === 's' ? 'Semaine' : 'Séance'} du ${short(a.k.slice(2))}`,
      cls + ' claude',
      h('p', a.body.resume),
      h('div.row', h('button.btn.main', { onclick: () => avisForm(a) }, 'Relire et envoyer')),
    ),
  );
export async function openPerson(p) {
  const r = await api('people/view?id=' + encodeURIComponent(p.id));
  full(r.name, {
    top: h('p.small.muted', `${r.plan?.name ? r.plan.name + '. ' : ''}Lecture seule. ${r.name} voit que tu as consulté sa fiche.`),
    body: [
      r.shares.plan ? avisPart(r) : null,
      r.shares.plan ? planPart(r) : null,
      r.shares.forme ? [h('h2', 'Sa forme'), formPart(r)] : null,
    ]
      .flat(3)
      .filter(Boolean),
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
const answer = (plan, forme, coach) => api('partage', { plan, forme, ...(typeof coach === 'boolean' ? { coach } : {}) });
/* L'accord pour des avis préparés avec Claude. */
export function coachAsk(cls) {
  const u = S.user,
    sh = u.profile.partage || {};
  if (u.admin || !u.host || !u.profile.demandeCoach) return null;
  const reply = (ok, msg) =>
    act(async () => {
      await answer(ok || !!sh.plan, !!sh.forme, ok);
      await quiet(true);
      toast(msg);
    });
  return panel(
    `${u.host} veut te donner un avis sur tes séances`,
    null,
    cls,
    h('p', `${u.host} prépare son avis avec Claude, le relit, puis te l’envoie ici.`),
    h(
      'p.small.muted',
      `Si tu acceptes, tes séances, ta fréquence cardiaque pendant l’effort et ton plan sont envoyés à Claude, chez Anthropic, avec le compte de ${u.host}, qui peut les y voir. ${sh.forme ? 'Ton sommeil et ta VFC aussi, puisque tu partages ta forme.' : 'Ton sommeil et ta VFC restent privés.'} Jamais ton ressenti, tes notes ni tes adresses.${sh.plan ? '' : ` ${u.host} verra aussi ton plan et tes séances dans Foulée.`} Tu peux arrêter à tout moment dans les réglages.`,
    ),
    h(
      'div.row',
      h('button.btn.main', { onclick: reply(true, 'C’est noté.') }, 'Accepter'),
      h('button.btn', { onclick: reply(false, 'C’est noté.') }, 'Non merci'),
    ),
  );
}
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
  const p = { plan: !!u.profile.partage?.plan, forme: !!u.profile.partage?.forme, coach: !!u.profile.partage?.coach },
    set = o =>
      answer(Object.assign(p, o, o.plan === false ? { coach: false } : {}, o.coach ? { plan: true } : {}).plan, p.forme, p.coach)
        .then(() => quiet(true))
        .catch(e => toast(e.message)),
    seen = u.profile.partage?.vu;
  return panel(
    `Partager avec ${u.host}`,
    'La personne qui gère Foulée',
    cls,
    toggle('Mon plan et mes séances', p.plan, v => set({ plan: v }), 'Séances prévues et courues, notes, volume'),
    toggle('Ma forme', p.forme, v => set({ forme: v }), 'VO2max, seuil, VFC, FC au repos, sommeil'),
    toggle(
      'Recevoir ses avis',
      p.coach,
      v => set({ coach: v }),
      `${u.host} les prépare avec Claude : tes séances, ta FC et ton plan sont alors envoyés à Anthropic`,
    ),
    h(
      'p.small.muted',
      seen && (p.plan || p.forme)
        ? `Dernière consultation : ${when(seen)}.`
        : 'Ton ressenti, tes notes et tes adresses ne sont jamais montrés.',
    ),
  );
}
