// Une journée : séance prévue, sortie réalisée, évaluation, commentaire de Claude, ressenti.
import * as P from '../lib/plan.js';
import * as A from '../lib/analysis.js';

import { S, ctx, M, api, setPref, as } from '../lib/state.js';
import { BRAND } from '../lib/context.js';
import { h, today, short, fDate, fTime, cap, nf, act, icon, toast, save, seg, opt, sheet } from '../lib/ui.js';
import { lines, legend, ring, lapsChart } from '../lib/charts.js';
import { open, quiet, render } from '../lib/nav.js';
import { pop, burst, still } from '../lib/motion.js';
import { workoutFit } from '../lib/workoutfit.js';
import {
  panel,
  DELTA,
  KIND,
  KC,
  profile,
  stepsList,
  facts,
  sendBtn,
  watchNote,
  runFacts,
  claudeText,
  when,
  dayItems,
  itemRow,
} from './parts.js';
import { gymPick, gymPanels } from './gym.js';
import { crossDay, otherDay } from './cross.js';
import { editForm } from './edit.js';
import { avisForm } from './people.js';
import { thread, asked, waitLine, activate, activatePanel } from './chat.js';
import { proposals } from './home.js';
import { skyLine } from './sky.js';
import { cueLine, coachHint } from './coach.js';
import { routePanel } from './routes.js';
import { tracePanel } from './trace.js';
import { shoeOf, setShoe } from './shoes.js';
import { coachNote } from './coaching.js';
const { fPace, fKm, addDays, diffDays } = P;

const CRIT = { tout: 'Globale', allure: 'Allure', fc: 'FC', distance: 'Distance' };
/* Une très bonne note est fêtée une seule fois. */
function cheer(e, w) {
  if (S.peek || e.all < 95 || still()) return;
  let L = [];
  try {
    L = JSON.parse(localStorage.getItem('bravo') || '[]');
    if (L.includes(w.id)) return;
    localStorage.setItem('bravo', JSON.stringify([...L, w.id].slice(-60)));
  } catch {
    return;
  }
  setTimeout(() => burst(document.querySelector('.ev-s .ring')), 350);
}
function evalPanels(w, r) {
  const e = A.evaluate(w, r.act, ctx),
    rp = A.reps(w, r.act, ctx),
    obs = A.analyse(w, r.act, ctx),
    fcT = e.C.find(c => c.k === 'fc'),
    hb = fcT && /(\d+)–(\d+)/.exec(fcT.goal),
    work = P.flat(w.steps).filter(s => s.t === 'work' && s.p),
    one = work.length && w.kind !== 'E' ? [Math.min(...work.map(s => s.p[0])), Math.max(...work.map(s => s.p[1]))] : null,
    opts = Object.fromEntries(Object.entries(CRIT).filter(([k]) => k === 'tout' || e.C.some(c => c.k === k)));
  cheer(e, w);
  return [
    diffDays(w.date, today()) <= 3 ? h('div.c12', coachHint()) : null,
    panel(
      'Évaluation',
      r.moved ? `Courue ${r.moved > 0 ? 'le lendemain' : 'la veille'}, rattachée à cette séance` : 'Prévu face au réalisé',
      'c12',
      h(
        'div.ev',
        h(
          'div.ev-s',
          ring(e.v, e.tone, 'lg'),
          h('span', { class: 'pill ' + DELTA[e.tone] }, e.label),
          seg('Noter selon', opts, e.by, k => {
            setPref({ crit: k }).catch(x => toast(x.message));
            render();
          }),
        ),
        h(
          'div.crit',
          e.C.map(c =>
            h(
              'div.cr',
              h('div.row.between', h('b', c.name), h('b', { class: 'n t-' + DELTA[c.tone] }, c.v)),
              h('div.meter', h('i', { cls: 'b-' + DELTA[c.tone], w: c.v + '%' })),
              h('p.n.small', h('span.muted', 'Prévu '), c.goal, h('span.muted', '  Réalisé '), c.real),
              h('p.small.muted', c.text),
            ),
          ),
        ),
      ),
    ),
    claudePanel(w, r.date, 'c12'),
    tracePanel(r.date, 'c12', r.ids),
    r.act.laps.length > 1
      ? panel(
          'Tour par tour',
          'Allure en équivalent plat, puis fréquence cardiaque',
          'c8',
          {
            head: legend([
              ...(one ? [['Effort', 'cy']] : []),
              ['Facile', 'dim'],
              ...(one ? [['Allure cible', 'tg']] : []),
              ['FC', 'or', 'ln'],
            ]),
          },
          lapsChart(r.act.laps, A.effortIdx(w, r.act, ctx), one, fPace, hb ? [+hb[1], +hb[2]] : null),
        )
      : null,
    runPanel(r.date, r.act, r.act.laps.length > 1 ? 'c4' : 'c12', null, null, r.ids),
    rp
      ? panel(
          'Répétition par répétition',
          'Écart mesuré en équivalent plat',
          'c7',
          h(
            'div.scroll',
            h(
              'table.n.rp',
              h(
                'thead',
                h(
                  'tr',
                  ['Prévu', 'Réalisé', 'Équiv. plat', 'FC', 'Écart'].map(x => h('th', x)),
                ),
              ),
              h(
                'tbody',
                rp.map(x =>
                  h(
                    'tr',
                    h('th', { scope: 'row' }, `${x.plan.qty} à ${x.plan.target.replace(' /km', '')}`),
                    x.miss
                      ? h('td', { colspan: 4 }, h('span.pill.rd', 'non trouvée'))
                      : [
                          h('td', `${x.m >= 1000 ? fKm(x.m / 1000) : x.m + ' m'} à ${fPace(x.pace)}`),
                          h('td', fPace(x.gap)),
                          h('td', x.hr || '–'),
                          h(
                            'td',
                            h(
                              'span',
                              { class: 'pill ' + (x.d === 0 ? 'gr' : Math.abs(x.d) <= 5 ? 'or' : 'rd') },
                              x.d === 0 ? 'dans la cible' : `${x.d > 0 ? '+' : '−'}${Math.abs(x.d)} s`,
                            ),
                          ),
                        ],
                  ),
                ),
              ),
            ),
          ),
        )
      : null,
    obs.length || rp
      ? panel(
          'À retenir',
          null,
          rp ? 'c5' : 'c7',
          h(
            'ul.find',
            obs.map(x => h('li', h('i', { cls: 'b-' + DELTA[x.tone] }), h('div', h('b', x.title), h('p.small.muted', x.text)))),
            h(
              'li',
              h('i.b-mu'),
              h(
                'div',
                h('b', 'Calcul de la note'),
                h(
                  'p.small.muted',
                  `${e.C.map(c => `${c.name} ${c.w}`).join(', ')} : ce sont les poids de chaque critère. L'allure compte la pente de chaque tour. C'est un repère, pas un jugement.`,
                ),
              ),
            ),
          ),
        )
      : null,
    notePanel(w, 'c5'),
    panel('Le détail', null, 'c7', stepsList(w)),
    likePanel(r.date, 'c12'),
  ];
}
/* La sortie, ses conditions et la paire portée. */
function runPanel(date, a, cls, title, sub, ids) {
  const runs = S.runs.filter(r => r.date === date && (!ids || ids.includes(r.id))),
    m = runs.map(r => r.meta).find(x => x?.at) || runs.map(r => r.meta).find(x => x?.load || x?.cad) || {},
    x = m.wx,
    pf = S.user.profile.shoes?.filter(s => !s.off) || [],
    cur = shoeOf(runs[0]),
    sel =
      pf.length || cur
        ? opt('shoe', {
            '': 'Aucune',
            ...Object.fromEntries((S.user.profile.shoes || []).filter(s => !s.off || s.id === cur).map(s => [s.id, s.name])),
          })
        : null;
  if (sel) {
    sel.value = cur || '';
    sel.onchange = act(async () => {
      await setShoe(runs, sel.value);
      toast('Paire enregistrée.');
      await quiet();
    });
  }
  return panel(
    title || 'Ta sortie',
    sub,
    cls,
    runFacts({
      ...a,
      rows: [
        m.cad && ['Cadence', `${nf(m.cad)} pas/min`],
        m.hrr && ['Récupération en 1 min', `−${m.hrr[0] - m.hrr[1]} bpm`],
        m.load && [`Charge ${BRAND[runs[0]?.source] || 'COROS'}`, nf(m.load)],
        x && ['Météo', `${nf(x[0])} °C${x[3] != null ? `, vent ${nf(x[3])} km/h` : ''}${x[2] != null ? `, humidité ${nf(x[2])} %` : ''}`],
      ],
    }),
    m.at && a.hr && !m.strap ? h('p.small.muted', 'FC prise au poignet : moins fiable sur les efforts courts.') : null,
    sel ? h('label.f', 'Chaussures', sel) : null,
  );
}
/* Commentaire de Claude sur une journée courue. */
const older = {};
function claudePanel(w, date, cls) {
  const k = 'j:' + date,
    c = S.cm[k] || older[k];
  if (!c && S.comments.length >= 80 && older[k] === undefined) {
    older[k] = null;
    api('comment?k=' + k)
      .then(r => {
        older[k] = r.comment;
        if (r.comment) render();
      })
      .catch(() => {});
  }
  if (c && !c.seen && !S.peek) {
    api('comments/seen', { k }).catch(() => {});
    c.seen = 1;
  }
  const key = S.claude.coach,
    pal = c?.src === 'proche' && c.body.de;
  const hand = coachNote(k, cls);
  // Sans accord de l'athlète pour Claude, son coach écrit lui-même.
  if (!c && !key) return [hand, as ? null : activatePanel(cls, 'Claude peut commenter cette séance et en discuter avec toi, ici même.')];
  if (as) return [hand, askedPanel(w, date, cls, c)];
  return [
    hand,
    panel(
      pal ? `L’avis de ${pal}` : 'Le coach',
      c ? `${pal ? 'Écrit avec l’aide de Claude' : 'Son avis'}, ${when(c.created)}` : 'Claude lit ta séance et te répond ici',
      cls + ' claude',
      key?.error ? h('p.t-or', key.error) : null,
      c ? claudeText(c) : null,
      asked('comment', date)
        ? waitLine('comment', date)
        : c
          ? null
          : h('div.row', h('button.btn.main', { onclick: comment(date) }, icon('talk'), 'Avoir son avis')),
      key
        ? thread(date, [
            ...(w ? ['Pourquoi cette note ?'] : []),
            'Que puis-je améliorer ?',
            'Comment bien récupérer ?',
            'Qu’est-ce que ça change pour la suite ?',
          ])
        : pal
          ? null
          : h('div.row', h('button.btn', { onclick: activate }, 'Lui répondre ici')),
      c
        ? h(
            'div.row',
            key && !asked('comment', date) ? h('button.link', { onclick: comment(date) }, 'Demander un nouvel avis') : null,
            h(
              'button.link.danger',
              {
                onclick: act(async () => {
                  await api('comments/delete', { k });
                  delete older[k];
                  await quiet();
                  toast('Commentaire supprimé.');
                }),
              },
              'Supprimer son avis',
            ),
          )
        : null,
    ),
  ];
}
/* Chez un athlète : Claude prépare un avis, que le coach relit avant de l'envoyer, et ils en discutent. */
function askedPanel(w, date, cls, c) {
  const dr = S.avis.find(a => a.k === 'j:' + date),
    n = S.as.name;
  return panel(
    c && !S.claude.coach ? 'L’avis déjà reçu' : 'Ton coach Claude',
    c ? `${n} a déjà reçu un avis, ${when(c.created)}` : `Il lit la séance de ${n} et te répond ici`,
    cls + ' claude',
    S.claude.coach?.error ? h('p.t-or', S.claude.coach.error) : null,
    c ? claudeText(c) : null,
    !S.claude.coach
      ? null
      : asked('comment', date)
        ? waitLine('comment', date)
        : h(
            'div.row',
            dr ? h('button.btn.main', { onclick: () => avisForm(dr) }, 'Relire l’avis préparé') : null,
            h(
              'button.btn',
              { cls: dr ? '' : 'main', onclick: comment(date) },
              icon('talk'),
              dr ? 'En préparer un autre' : 'Préparer un avis à lui envoyer',
            ),
          ),
    S.claude.coach
      ? thread(date, [...(w ? ['Pourquoi cette note ?'] : []), `Que doit améliorer ${n} ?`, 'Faut-il adapter la suite ?'])
      : null,
  );
}
const comment = date =>
  act(async () => {
    await api('claude/comment', { date });
    await quiet(true);
  }, 'Je le préviens…');
/* Face aux sorties comparables. */
function likePanel(date, cls) {
  const s = A.similar(S.runs, date, ctx.lthr, ctx.rest);
  if (!s) return null;
  const L = [...s.list].reverse(),
    xs = [...L.map(x => short(x.date)), 'ce jour'],
    v = [...L.map(x => x.eq), s.me.gap],
    d = s.d;
  return panel(
    'Face à tes sorties comparables',
    `${s.n} sorties de distance et d'effort proches, depuis 4 mois`,
    cls,
    h(
      'p',
      h(
        'b',
        { class: d <= -3 ? 't-gr' : d >= 6 ? 't-or' : '' },
        Math.abs(d) < 3 ? 'Au niveau de ton habitude' : `${Math.abs(d)} s/km ${d < 0 ? 'plus vite' : 'plus lentement'}`,
      ),
      h('span.muted', Math.abs(d) < 3 ? ', à fréquence cardiaque égale.' : ' que d’habitude, à fréquence cardiaque égale.'),
    ),
    lines({
      label: 'Allure ramenée à la même fréquence cardiaque',
      H: 180,
      xs,
      invert: true,
      fmt: fPace,
      series: [
        { color: 'dim', v: v.map((x, i) => (i < v.length - 1 ? x : null)), dots: true },
        { color: 'gr', v: v.map((x, i) => (i === v.length - 1 ? x : null)), dots: true },
      ],
      tip: i => [
        `${fPace(v[i])} /km à ${s.me.hr} bpm`,
        i < L.length
          ? `${fDate(L[i].date, { day: 'numeric', month: 'long' })} : ${fKm(L[i].a.km)}, ${fPace(L[i].a.gap)} à ${L[i].a.hr} bpm`
          : 'cette sortie',
      ],
    }),
    h('p.small.muted', 'La chaleur, le terrain et la fatigue font varier ce repère. Regarde la tendance plutôt qu’un seul point.'),
  );
}
function notePanel(w, cls) {
  if (as)
    return w.rpe || w.note
      ? panel(`Le ressenti de ${S.as.name}`, w.rpe ? `Effort perçu : ${w.rpe} sur 10` : null, cls, w.note ? h('p', w.note) : null)
      : null;
  const n = h('textarea', { rows: 3, maxlength: 1000, placeholder: 'Sensations, terrain, ce que tu veux retenir…' });
  n.value = w.note || '';
  let rpe = w.rpe;
  const put = async () => {
    await api('workouts/save', { workout: { ...w, note: n.value.trim(), rpe } });
    await quiet();
  };
  return panel(
    'Ton ressenti',
    'De 1, très facile, à 10, maximal',
    cls,
    h(
      'div.rpe',
      [...Array(10)].map((_, i) =>
        h(
          'button',
          {
            type: 'button',
            'aria-pressed': String(w.rpe === i + 1),
            onclick: async e => {
              const b = e.currentTarget;
              rpe = i + 1;
              b.parentNode.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
              pop(b);
              try {
                await put();
              } catch (x) {
                toast(x.message);
              }
            },
          },
          i + 1,
        ),
      ),
    ),
    h('label.f', 'Notes', n),
    h(
      'button.btn',
      {
        onclick: act(async () => {
          await put();
          toast('Enregistré.');
        }),
      },
      'Enregistrer',
    ),
  );
}
/* Temps de passage, avec deux façons de partir. */
let split = 'egal';
function raceCard(w) {
  const s = w.steps[0];
  if (!s.p) return null;
  const km = s.m / 1000,
    mid = (s.p[0] + s.p[1]) / 2,
    p = S.plan?.target && Math.abs(S.plan.target / km - mid) < 6 ? S.plan.target / km : mid,
    n = Math.floor(km),
    // Départ prudent : le premier cinquième 1,5 % plus lent, le dernier tiers plus rapide d'autant, pour le même temps.
    pace = k => {
      if (split === 'egal') return p;
      const x = k / km;
      return x <= 0.2 ? p * 1.015 : x <= 0.65 ? p : p * (1 - (0.015 * 0.2) / 0.35);
    },
    at = k => {
      let t = 0;
      for (let i = 1; i <= Math.floor(k); i++) t += pace(i - 0.5);
      return t + (k - Math.floor(k)) * pace(k);
    },
    end = at(km),
    pts = [...Array(n)].map((_, i) => i + 1).filter(k => n <= 10 || k % 5 === 0 || k === 1);
  return panel(
    'Temps de passage',
    `Pour finir en ${fTime(km * p)}, soit ${fPace(p)} /km`,
    'c5',
    seg('Façon de courir', { egal: 'Allure égale', prudent: 'Départ prudent' }, split, k => {
      split = k;
      render();
    }),
    h(
      'table.n',
      h(
        'tbody',
        [...pts.map(k => [k + ' km', (at(k) * km * p) / end, pace(k - 0.5)]), ['Arrivée', km * p, null]].map(r =>
          h('tr', h('th', { scope: 'row' }, r[0]), h('td', r[2] ? fPace(r[2]) + ' /km' : ''), h('td', fTime(r[1]))),
        ),
      ),
    ),
    h(
      'p.note',
      split === 'egal'
        ? 'Pars sur cette allure, jamais plus vite sur les trois premiers kilomètres.'
        : 'Garde de la réserve au début, puis accélère quand les autres ralentissent.',
    ),
  );
}
/* Garmin Connect n'importe pas les séances prévues : on le dit avant que la personne n'essaie. */
function fitHelp(w, file) {
  sheet(
    'Séance pour une Garmin',
    h(
      'div.stack',
      h(
        'p',
        'Ce fichier se copie sur la montre avec un câble. L’appli Garmin Connect du téléphone ne sait pas l’importer : elle charge sans jamais finir.',
      ),
      h(
        'ol.steps',
        h('li', h('p', 'Télécharge le fichier sur un ordinateur, en ouvrant Foulée dessus.')),
        h('li', h('p', 'Branche la montre en USB et copie le fichier dans son dossier GARMIN/NewFiles.')),
        h('li', h('p', 'Débranche la montre : la séance apparaît dans ses entraînements.')),
      ),
      h(
        'button.btn.main.wide',
        { type: 'button', onclick: () => save(file, workoutFit(w), 'application/octet-stream') },
        'Télécharger le fichier .fit',
      ),
    ),
  );
}
/* Ajouter une activité à un jour. */
export function addSheet(d) {
  const go = (ic, t, s, fn) =>
    h(
      'button.pick.big',
      {
        type: 'button',
        onclick: () => {
          box.close();
          fn();
        },
      },
      icon(ic),
      h('div', h('b', t), h('span.small.muted', s)),
      icon('r'),
    );
  const box = sheet(
    `Ajouter le ${fDate(d, { weekday: 'long', day: 'numeric', month: 'long' })}`,
    h(
      'div.stack',
      S.plan
        ? go('runs', 'Course à pied', 'Footing, intervalles, sortie longue', () => editForm(null, d))
        : h('p.muted', 'Pour prévoir une course, du vélo ou de la natation, ajoute d’abord un plan.'),
      S.plan
        ? [
            go('bike', 'Vélo', 'Endurance, seuil, sortie longue', () => editForm(null, d, { sport: 'velo' })),
            go('bike', 'Home trainer', 'Exportable vers Zwift et les autres', () => editForm(null, d, { sport: 'velo', ht: true })),
            go('swim', 'Natation', 'Séries, technique, endurance', () => editForm(null, d, { sport: 'natation' })),
          ]
        : null,
      go('gym', 'Renforcement', 'Gainage, force, mobilité', () => gymPick(d)),
    ),
  );
}
/* Course prévue. */
function runDay(w, d) {
  const n = diffDays(today(), d),
    r = M[w.id];
  return [
    h(
      'section.panel.hero',
      { cls: (r ? 'c12' : 'c7') + ' k-' + KC[w.kind], 'data-hero': d },
      h('p.lb', KIND[w.kind] + (w.at ? (w.at === 'm' ? ', le matin' : ', le soir') : '')),
      h('h1', w.skipped ? h('s', w.title) : w.title),
      h('p.muted', w.skipped ? 'Remplacée par un repos.' : w.why),
      facts(w),
      !r && !w.skipped ? skyLine(d, true) : null,
      cueLine(w),
      profile(w),
      h(
        'div.row',
        !w.skipped && !r ? sendBtn(w, 'main') : null,
        h('button.btn.ed', { onclick: () => editForm(w) }, 'Modifier'),
        n >= 0
          ? h(
              'button.btn',
              {
                cls: S.link?.src === 'garmin' && !r ? 'main' : null,
                onclick: () => fitHelp(w, `${w.date} ${w.title}.fit`.replace(/[^\p{L}\d ._-]/gu, '').replace(/ +/g, ' ')),
              },
              'Fichier Garmin (.fit)',
            )
          : null,
      ),
      n >= 0 && !r ? watchNote(w) : null,
      n < 0 && !r && !w.skipped ? h('p.note', 'Séance non courue. Inutile de la rattraper : reprends le plan où il en est.') : null,
    ),
    r ? evalPanels(w, r) : panel('Le détail', null, 'c5', stepsList(w)),
    r ? null : routePanel(w, 'c7'),
    w.kind === 'C' ? raceCard(w) : null,
  ];
}
/* Sortie courue sans séance prévue ce jour-là. */
function freeDay(d, runs, own) {
  const a = A.dayTotal(runs),
    ids = runs.map(r => r.id),
    laps = a.laps.length > 1;
  return [
    runPanel(d, a, laps ? 'c4' : 'c12', runs[0].name, own ? null : 'Sortie sans séance prévue', ids),
    own
      ? panel(
          null,
          null,
          'c12 slim',
          h(
            'div.row.between',
            h('p', `Cette sortie compte pour « ${own.title} », prévue le ${short(own.date)}.`),
            h('button.btn', { onclick: () => open(own.date, null, own.id) }, "Voir l'évaluation"),
          ),
        )
      : null,
    laps
      ? panel(
          'Tour par tour',
          'Allure en équivalent plat, puis fréquence cardiaque',
          'c8',
          {
            head: legend([
              ['Allure', 'dim'],
              ['FC', 'or', 'ln'],
            ]),
          },
          lapsChart(a.laps, new Set(), null, fPace, null),
        )
      : null,
    tracePanel(d, 'c12', ids),
    own ? null : [claudePanel(null, d, 'c12'), likePanel(d, 'c12')],
  ];
}
export function vDay(d) {
  const n = diffDays(today(), d),
    L = dayItems(d),
    rank = x =>
      (x.t === 'w' || x.t === 'c'
        ? x.off
          ? 5
          : x.ok
            ? 0
            : 1
        : x.t === 'x' || x.t === 'y' || x.o?.kind === 'tri'
          ? 1
          : x.t === 'r'
            ? 2
            : x.t === 'g'
              ? 3
              : 4) *
        10 +
      (x.w ? 'CQLE'.indexOf(x.w.kind) : 0),
    x = (S.pick?.d === d && L.find(y => y.key === S.pick.key)) || [...L].sort((a, b) => rank(a) - rank(b))[0];
  return [
    h(
      'div.dnav',
      h('button.ib', { 'aria-label': 'Jour précédent', onclick: () => open(addDays(d, -1)) }, icon('l')),
      h(
        'div',
        h('b', cap(fDate(d))),
        h(
          'span.muted.small',
          n === 0 ? "aujourd'hui" : n === 1 ? 'demain' : n === -1 ? 'hier' : n > 0 ? `dans ${n} jours` : `il y a ${-n} jours`,
        ),
      ),
      h('button.ib', { 'aria-label': 'Jour suivant', onclick: () => open(addDays(d, 1)) }, icon('r')),
    ),
    L.length > 1
      ? h(
          'div.its',
          { role: 'group', 'aria-label': 'Activités du jour' },
          L.map(y => {
            const b = itemRow(y, d, () => open(d, null, y.key));
            b.setAttribute('aria-pressed', String(y === x));
            return b;
          }),
        )
      : null,
    h(
      'div.grid',
      proposals('c12').filter((_, i) => S.proposals[i].date === d),
      !x
        ? panel(
            'Rien ce jour-là',
            S.plan ? 'Jour de repos' : null,
            'c12',
            h('div.row.ed', h('button.btn', { onclick: () => addSheet(d) }, icon('plus'), 'Ajouter une activité')),
          )
        : x.t === 'w'
          ? runDay(x.w, d)
          : x.t === 'x'
            ? freeDay(
                d,
                S.runs.filter(r => M[x.w.id].ids.includes(r.id)),
                x.w,
              )
            : x.t === 'r'
              ? freeDay(d, [x.r])
              : x.t === 'g'
                ? gymPanels(x.g)
                : x.t === 'c' || x.t === 'y'
                  ? crossDay(x.w, d, { claude: (at, c) => claudePanel(x.w, at, c), note: notePanel })
                  : otherDay(x.o, { claude: (at, c) => claudePanel(null, at, c) }),
    ),
    x ? h('div.row.top.ed', h('button.btn', { onclick: () => addSheet(d) }, icon('plus'), 'Ajouter une activité ce jour')) : null,
  ];
}
