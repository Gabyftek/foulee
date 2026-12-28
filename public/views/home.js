// Accueil : séance du jour, conseil, mot de Claude, volume et tendances.
import * as P from '../lib/plan.js';
import * as A from '../lib/analysis.js';
import { S, ctx, M, api, ev, wOn } from '../lib/state.js';
import { h, J, today, short, fDate, fTime, cap, nf, act, icon, toast, table } from '../lib/ui.js';
import { lines, legend, donut, ring } from '../lib/charts.js';
import { open, quiet, week, render } from '../lib/nav.js';
import { RACES, fitOf } from '../lib/context.js';
import { pop } from '../lib/motion.js';
import {
  panel,
  tile,
  KC,
  profile,
  facts,
  sendBtn,
  watchNote,
  runFacts,
  dayRow,
  claudeText,
  linked,
  openClaude,
  askPrompt,
} from './parts.js';
import { addPlan } from './addplan.js';
import { sourceCard, connectForm, garminForm, sync } from './source.js';
import { skyLine } from './sky.js';
import { coachPanel, coachAsks, cueLine } from './coach.js';
const { fPace, fKm, addDays, diffDays, monday } = P;

function tiles() {
  const t = today(),
    c = fitOf(S.user.profile),
    out = [],
    p = S.plan;
  if (p?.raceDate && p.raceDate >= t)
    out.push(tile(p.name, 'J-' + diffDays(t, p.raceDate), p.target ? 'objectif ' + fTime(p.target) : short(p.raceDate), 'none'));
  const r = S.daily[t]?.load ?? A.loadRatio(S.runs, t, ctx.lthr);
  if (r)
    out.push(
      tile(
        'Charge récente',
        '× ' + nf(r, 2),
        r < 0.8 ? 'en dessous' : r <= 1.3 ? 'équilibrée' : r <= 1.5 ? 'en hausse' : 'trop haute',
        r < 0.8 ? 'none' : r <= 1.3 ? 'good' : r <= 1.5 ? 'warn' : 'bad',
      ),
    );
  const l = Object.keys(S.daily)
      .filter(d => S.daily[d].hrv)
      .sort()
      .at(-1),
    x = S.daily[l];
  if (x && diffDays(l, t) < 4)
    out.push(
      tile(
        'VFC nocturne',
        x.hrv + ' ms',
        x.hrvState === 'low' ? 'sous ta normale' : x.hrvState === 'high' ? 'au-dessus' : 'normale',
        x.hrvState === 'low' ? 'warn' : 'good',
      ),
    );
  if (c.vo2max) out.push(tile('VO2max', c.vo2max, S.link?.brand || 'montre', 'none'));
  return out.length ? h('div.tiles', out) : null;
}
/* La semaine d'un coup d'œil : un cercle par jour, puis la distance. */
function strip() {
  const t = today(),
    m = monday(t),
    goal = S.workouts.filter(w => monday(w.date) === m && !w.skipped).reduce((x, w) => x + w.km, 0),
    done = S.runs.filter(r => r.date >= m && r.date <= addDays(m, 6)).reduce((x, r) => x + r.km, 0),
    k = goal ? Math.min(1, done / goal) : done ? 1 : 0;
  return h(
    'section.strip',
    { 'aria-label': 'Ta semaine' },
    h(
      'div.sd',
      Array.from({ length: 7 }, (_, i) => {
        const d = addDays(m, i),
          w = wOn(d),
          e = w && !w.skipped && ev(w),
          ran = S.runs.some(r => r.date === d),
          st = e
            ? 'ok t-' + { good: 'gr', warn: 'or', bad: 'rd' }[e.tone]
            : ran
              ? 'ok t-cy'
              : w && !w.skipped
                ? d < t
                  ? 'miss'
                  : 'plan'
                : 'off',
          say = e ? `note ${e.v}` : ran ? 'courue' : w && !w.skipped ? w.title : 'repos';
        return h(
          'button',
          {
            type: 'button',
            cls: st + (d === t ? ' now' : ''),
            'data-day': d,
            'aria-label': `${fDate(d)} : ${say}`,
            onclick: x => open(d, x.currentTarget),
          },
          h('small', J[i][0]),
          h('span', e || ran ? icon('check') : w && !w.skipped ? h('i', { cls: 'b-' + KC[w.kind] }) : null),
        );
      }),
    ),
    h(
      'div.sk',
      h('p', h('b.n', nf(done, 1)), h('span.muted', goal ? ` / ${Math.round(goal)} km` : ' km cette semaine')),
      goal ? h('span.small.muted', k >= 1 ? 'Volume atteint' : `encore ${fKm(goal - done)}`) : null,
    ),
    goal ? h('div.meter', h('i.b-cy', { w: k * 100 + '%' })) : null,
  );
}
function hero(w, d) {
  if (w && !w.skipped) {
    const r = ev(w);
    return h(
      'section.panel.hero',
      { cls: 'c7', 'data-day': d },
      h(
        'div.hero-t',
        h('div', h('p.lb', 'Séance du jour'), h('h1', w.title), w.why ? h('p.muted', w.why) : null),
        r ? ring(r.v, r.tone, 'md') : null,
      ),
      facts(w),
      r ? null : skyLine(d),
      r ? null : cueLine(w),
      profile(w),
      h(
        'div.row',
        h(
          'button.btn',
          { cls: r ? 'main' : S.link?.src === 'coros' ? '' : 'main', onclick: x => open(w.date, x.currentTarget.closest('.panel')) },
          r ? "Voir l'évaluation" : 'Voir le détail',
        ),
        r ? null : sendBtn(w, 'main'),
      ),
      r ? null : watchNote(w),
    );
  }
  const runs = S.runs.filter(r => r.date === d),
    nx = S.workouts.find(x => x.date > d && !x.skipped);
  if (!S.plan)
    return h(
      'section.panel.hero',
      { cls: 'c7' },
      h('p.lb', 'Pour commencer'),
      h('h1', 'Ajoute ton plan'),
      h('p.muted', 'Choisis un plan prêt, importe celui que tu as déjà, ou laisse Foulée en construire un à partir de ton objectif.'),
      h('div.row', h('button.btn.main', { onclick: () => addPlan() }, icon('plus'), 'Ajouter un plan')),
    );
  return h(
    'section.panel.hero',
    { cls: 'c7' },
    h('p.lb', 'Séance du jour'),
    h('h1', runs.length ? 'Sortie libre' : 'Repos'),
    h(
      'p.muted',
      runs.length
        ? `${fKm(runs.reduce((x, r) => x + r.km, 0))} courus, sans séance prévue.`
        : "Rien au programme : c'est au repos que le corps progresse.",
    ),
    runs.length ? h('div.row', h('button.btn', { onclick: x => open(d, x.currentTarget.closest('.panel')) }, 'Voir la sortie')) : null,
    nx
      ? [
          h('p.lb', { cls: 'top' }, `Prochaine séance, ${fDate(nx.date, { weekday: 'long', day: 'numeric', month: 'long' })}`),
          h('p', h('b', nx.title), `, ${fKm(nx.km)}`),
          skyLine(nx.date),
          profile(nx),
          h(
            'div.row',
            h('button.btn', { onclick: x => open(nx.date, x.currentTarget.closest('.panel')) }, 'Voir le détail'),
            sendBtn(nx, 'main'),
          ),
        ]
      : null,
  );
}
function advicePanel(w) {
  const t = today(),
    dl = S.daily[t],
    y = wOn(addDays(t, -1)),
    ran = w && M[w.id],
    a = A.advice({
      feel: dl?.feel,
      daily: dl,
      ratio: dl?.load ?? A.loadRatio(S.runs, t, ctx.lthr),
      workout: w && !w.skipped ? w : null,
      yesterdayHard: !!(y && M[y.id] && y.kind !== 'E'),
    }),
    f = { ...(dl?.feel || {}) };
  let late;
  /* Le bouton réagit tout de suite ; l'enregistrement suit, groupé si on touche plusieurs réponses. */
  const store = (k, v) => {
    f[k] = v;
    clearTimeout(late);
    late = setTimeout(async () => {
      try {
        await api('feel', { ...f, today: t });
        await quiet();
      } catch (e) {
        toast(e.message);
      }
    }, 450);
  };
  const scale = (k, q, lo, hi) =>
    h(
      'fieldset.scale',
      h('legend', q),
      h(
        'div',
        [1, 2, 3, 4, 5].map(i =>
          h(
            'button',
            {
              type: 'button',
              'aria-pressed': String(f[k] === i),
              'aria-label': `${q} ${i} sur 5`,
              onclick: e => {
                e.currentTarget.parentNode
                  .querySelectorAll('button')
                  .forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget)));
                pop(e.currentTarget);
                store(k, i);
              },
            },
            i,
          ),
        ),
      ),
      h('p.small.muted', h('span', lo), h('span', hi)),
    );
  return panel(
    ran ? 'Ta forme' : S.plan ? a.title : 'Ton ressenti du jour',
    ran ? 'Ta séance du jour est faite.' : null,
    'c5 adv ' + a.level,
    h(
      'ul.dots',
      a.why.map(x => h('li', x)),
    ),
    !ran && (a.level === 'ease' || a.level === 'rest') && w && !w.skipped && w.kind !== 'C'
      ? h(
          'div.row',
          !/allégé/.test(w.title)
            ? h(
                'button.btn',
                {
                  onclick: act(async () => {
                    await api('workouts/save', { workout: P.lighten(w, ctx.ePace) });
                    await quiet();
                    toast('Séance allégée.', {
                      label: 'Annuler',
                      fn: act(async () => (await api('workouts/save', { workout: w }), quiet())),
                    });
                  }),
                },
                'Alléger la séance',
              )
            : null,
          a.level === 'rest'
            ? h(
                'button.btn',
                {
                  onclick: act(async () => {
                    await api('workouts/save', { workout: { ...w, skipped: true } });
                    await quiet();
                    toast('Séance remplacée par un repos.', {
                      label: 'Annuler',
                      fn: act(async () => (await api('workouts/save', { workout: w }), quiet())),
                    });
                  }),
                },
                'Prendre un repos',
              )
            : null,
        )
      : null,
    h(
      'div.stack',
      scale('legs', 'Tes jambes', 'très lourdes', 'très légères'),
      scale('energy', 'Ton énergie', 'au plus bas', 'en pleine forme'),
      h(
        'label.check',
        h('input', { type: 'checkbox', checked: !!f.pain, onchange: e => store('pain', e.target.checked) }),
        "J'ai une douleur inhabituelle",
      ),
    ),
  );
}
export function volume(back, cls) {
  const t = today(),
    m = monday(t),
    ahead = Math.min(back > 14 ? 16 : 4, S.workouts.length ? Math.max(0, diffDays(m, monday(S.workouts.at(-1).date)) / 7) : 0),
    W = Array.from({ length: back + ahead }, (_, i) => addDays(m, (i - back + 1) * 7));
  const done = W.map(w => (w > m ? null : S.runs.filter(r => r.date >= w && r.date <= addDays(w, 6)).reduce((x, r) => x + r.km, 0))),
    plan = W.map(w => {
      const a = S.workouts.filter(x => monday(x.date) === w && !x.skipped);
      return a.length ? a.reduce((x, y) => x + y.km, 0) : null;
    }),
    has = plan.some(x => x != null);
  return panel(
    'Volume hebdomadaire',
    'Kilomètres courus et prévus',
    cls,
    { head: legend([['Couru', 'cy'], ['Semaine en cours', 'gr'], ...(has ? [['Prévu', 'vi', 'dash']] : [])]) },
    lines({
      label: 'Kilomètres par semaine',
      xs: W.map(short),
      zero: true,
      now: ahead ? back - 1 : null,
      fmt: v => v,
      series: [
        { name: 'Couru', color: 'cy', v: done.map((x, i) => (i === back - 1 ? null : x)), fill: true, dots: back < 14 },
        { name: 'En cours', color: 'gr', v: done.map((x, i) => (i === back - 1 ? x : null)), dots: true },
        { name: 'Prévu', color: 'vi', v: plan, dash: true },
      ],
      tip: i => [
        `Semaine du ${short(W[i])}`,
        ...(done[i] != null ? [`${fKm(done[i])} courus`] : []),
        ...(plan[i] != null ? [`${fKm(plan[i])} prévus`] : []),
      ],
    }),
    table(
      ['Semaine du', 'Couru', 'Prévu'],
      W.map((w, i) => [short(w), done[i] == null ? '–' : fKm(done[i]), plan[i] == null ? '–' : fKm(plan[i])]).reverse(),
    ),
  );
}
export function intensity(runs, sub, cls) {
  if (!ctx.lthr) return null;
  const z = A.zones(runs, ctx.lthr),
    b = z.bounds,
    tot = z.t.reduce((a, x) => a + x, 0);
  if (!tot) return null;
  const G = [
      { name: 'Facile', sub: `moins de ${b[1]} bpm`, v: z.t[0] + z.t[1], color: 'cy' },
      { name: 'Modéré', sub: `${b[1]} à ${b[2] - 1} bpm`, v: z.t[2], color: 'vi' },
      { name: 'Intense', sub: `${b[2]} bpm et plus`, v: z.t[3] + z.t[4], color: 'or' },
    ],
    e = Math.round((G[0].v / tot) * 100);
  return panel(
    'Répartition des intensités',
    sub,
    cls,
    h(
      'div.dn',
      donut(G, e + ' %', 'facile'),
      h(
        'ul.lg',
        G.map(g =>
          h(
            'li',
            h('i', { cls: 'b-' + g.color }),
            h('div', h('b.n', `${g.name} ${Math.round((g.v / tot) * 100)} %`), h('span.small.muted', g.sub)),
          ),
        ),
      ),
    ),
    h(
      'p.note',
      e >= 75
        ? 'Bonne base facile : environ 80 % est un repère courant.'
        : `Le repère courant est d'environ 80 % en facile. Ralentis tes footings.`,
    ),
  );
}
export const last28 = () => S.runs.filter(r => r.date >= addDays(today(), -27));
export function goalPanel(cls) {
  const c = S.user.profile.coros,
    p = S.plan;
  if (!c?.p10) return null;
  const g = p && RACES[p.goal],
    rows = Object.entries(RACES)
      .filter(([, r]) => c[r[0]])
      .map(([k, r]) => ({ k, name: r[1], v: c[r[0]], me: p?.goal === k })),
    now = g && c[g[0]],
    gap = now && p.target ? now - p.target : null;
  return panel(
    'Prévisions de course',
    'Estimées par COROS selon ta forme',
    cls,
    h(
      'ul.rows',
      rows.map(r =>
        h(
          'li',
          { cls: r.me ? 'me' : '' },
          h('span', r.name),
          h('b.n', fTime(r.v)),
          h('span.n.small.muted', fPace((r.v / RACES[r.k][2]) * 1000) + ' /km'),
        ),
      ),
    ),
    gap != null
      ? h(
          'div.box',
          h('p.lb', 'Écart avec ton objectif'),
          h(
            'p',
            h(
              'b',
              { class: 'n ' + (gap <= 0 ? 't-gr' : gap / p.target < 0.02 ? 't-or' : 't-rd') },
              gap <= 0 ? `${fTime(-gap)} d'avance` : `${fTime(gap)} à gagner`,
            ),
            h('span.muted', ` pour ${fTime(p.target)}`),
          ),
        )
      : null,
  );
}
function lastPanel(cls) {
  const w = S.workouts.filter(x => M[x.id]).at(-1);
  if (!w) {
    const r = S.runs.at(-1);
    return r
      ? panel(
          'Dernière sortie',
          cap(fDate(r.date)),
          cls,
          runFacts(A.dayTotal(S.runs.filter(x => x.date === r.date))),
          h('button.btn', { onclick: x => open(r.date, x.currentTarget.closest('.panel')) }, 'Ouvrir'),
        )
      : null;
  }
  const e = ev(w);
  return panel(
    'Dernière séance évaluée',
    `${w.title}, ${fDate(w.date, { weekday: 'long', day: 'numeric', month: 'short' })}`,
    cls,
    h(
      'div.trio',
      e.C.map(c => h('div', ring(c.v, c.tone, 'sm', c.name), h('b', c.name), h('span.small.muted.n', c.real))),
    ),
    h('button.btn.wide', { onclick: x => open(w.date, x.currentTarget.closest('.panel')) }, "Voir l'évaluation"),
  );
}
function weekPanel(cls) {
  const m = monday(today()),
    L = S.workouts.filter(w => monday(w.date) === m);
  return L.length
    ? panel(
        'Ta semaine',
        S.plan.weeks?.find(w => w.monday === m)?.phase,
        cls,
        { head: h('button.link', { onclick: e => week(m, e.currentTarget.closest('.panel')) }, 'Bilan') },
        h('div.list', L.map(dayRow)),
      )
    : null;
}
/* Dernier commentaire de Claude, ou l'invitation à le relier. */
function claudePanel(cls) {
  const c = S.comments[0],
    t = today(),
    recent = c && diffDays(c.k.slice(2), t) <= 9;
  if (recent) {
    const wk = c.k[0] === 's',
      d = c.k.slice(2),
      w = S.workouts.find(x => M[x.id]?.date === d);
    return panel(
      wk ? 'Bilan de semaine par Claude' : 'Le retour de Claude',
      wk ? `Semaine du ${short(d)}` : `${w ? w.title + ', ' : ''}${fDate(d, { weekday: 'long', day: 'numeric', month: 'long' })}`,
      cls + ' claude',
      { head: c.seen ? null : h('span.pill.vi', 'Nouveau') },
      claudeText(c),
      h(
        'div.row',
        h(
          'button.btn',
          { onclick: x => (wk ? week(d, x.currentTarget.closest('.panel')) : open(w?.date || d, x.currentTarget.closest('.panel'))) },
          wk ? 'Voir la semaine' : 'Voir la séance',
        ),
      ),
    );
  }
  if (!S.runs.some(r => diffDays(r.date, t) <= 10) || localStorage.getItem('sans-claude')) return null;
  if (linked())
    return panel(
      'Le retour de Claude',
      'Tes dernières séances ne sont pas encore commentées',
      cls + ' claude',
      h('div.row', h('button.btn.main', { onclick: () => openClaude(askPrompt) }, icon('talk'), 'Demander à Claude')),
    );
  if (S.claude.key) return null;
  return panel(
    'Fais commenter tes séances par Claude',
    null,
    cls + ' claude',
    h('p.muted', 'Relie Foulée à ton compte Claude : il lit ce que tu as couru, le compare au plan et t’écrit son avis ici.'),
    h(
      'div.row',
      h('a.btn.main', { href: '#reglages/claude' }, icon('talk'), 'Relier Claude'),
      h(
        'button.link',
        {
          onclick: () => {
            localStorage.setItem('sans-claude', '1');
            render();
          },
        },
        'Plus tard',
      ),
    ),
  );
}
export function proposals(cls) {
  return S.proposals.map(p => {
    const w = p.avant && S.workouts.find(x => x.id === p.avant.id),
      say = { remplacer: 'Changer la séance', repos: 'Prendre un repos', deplacer: 'Déplacer la séance' }[p.action],
      reply = ok =>
        act(async () => {
          await api('proposals', { id: p.id, ok });
          await quiet();
          toast(ok ? 'Plan mis à jour.' : 'Proposition écartée.');
        });
    return panel(
      `Claude propose : ${say.toLowerCase()}`,
      cap(fDate(p.date)),
      cls + ' claude',
      h('p', p.raison),
      h(
        'div.chg',
        w
          ? h('div', h('span.lb', 'Actuellement'), h('b', w.title), h('span.small.muted.n', fKm(w.km)))
          : h('div', h('span.lb', 'Actuellement'), h('b', 'Repos')),
        h(
          'div.new',
          h('span.lb', 'Proposé'),
          p.action === 'remplacer'
            ? [h('b', p.apres.title), h('span.small.muted', `${fKm(p.apres.km)}. ${P.stepLines(p.apres.steps).join(' ; ')}`)]
            : p.action === 'repos'
              ? h('b', 'Repos')
              : [
                  h('b', cap(fDate(p.vers))),
                  h('span.small.muted', wOn(p.vers) ? `Échange avec « ${wOn(p.vers).title} »` : 'Ce jour est libre'),
                ],
        ),
      ),
      h('div.row', h('button.btn.main', { onclick: reply(true) }, 'Accepter'), h('button.btn', { onclick: reply(false) }, 'Refuser')),
    );
  });
}
export function vToday() {
  const t = today(),
    w = wOn(t),
    ask = coachAsks(),
    err = S.link?.error;
  return [
    h('div.hello', h('h1.sr', 'Tableau de bord'), h('p', `Bonjour ${S.user.name}`), h('p.muted', cap(fDate(t)))),
    strip(),
    err
      ? h(
          'div.alert',
          h(
            'div',
            h('b', err === 'reconnect' ? `${S.link.brand} demande de te reconnecter` : 'La dernière synchronisation a échoué'),
            h(
              'p.small',
              err !== 'reconnect' ? err : S.link.src === 'garmin' ? 'Ta clé a expiré ou a été supprimée.' : 'Ton autorisation a expiré.',
            ),
          ),
          h(
            'button.btn',
            {
              onclick: err !== 'reconnect' ? act(() => sync(true), 'Synchronisation…') : S.link.src === 'garmin' ? garminForm : connectForm,
            },
            err === 'reconnect' ? 'Reconnecter' : 'Réessayer',
          ),
        )
      : null,
    h(
      'div.grid',
      ask ? coachPanel('c12') : null,
      proposals('c12'),
      hero(w, t),
      advicePanel(w),
      h('div.c12', tiles()),
      ask ? null : coachPanel('c12'),
      claudePanel('c12'),
      !S.link && !S.runs.length ? panel('Relie tes sorties', null, 'c12', sourceCard()) : null,
      S.runs.length
        ? [volume(10, 'c8'), intensity(last28(), 'Temps passé sur 28 jours', 'c4'), weekPanel('c4'), lastPanel('c4'), goalPanel('c4')]
        : null,
    ),
  ];
}
