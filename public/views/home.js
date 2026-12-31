// Accueil : séance du jour, conseil, mot de Claude, volume et tendances.
import * as P from '../lib/plan.js';
import * as A from '../lib/analysis.js';
import * as K from '../lib/cross.js';
import { S, D, ctx, M, all, api, ev, lead, as } from '../lib/state.js';
import { h, J, today, short, fDate, fTime, cap, nf, act, icon, toast, table } from '../lib/ui.js';
import { lines, legend, donut, ring } from '../lib/charts.js';
import { open, quiet, week, render } from '../lib/nav.js';
import { RACES, KIND, linesOf } from '../lib/context.js';
import { guide, sets, gymWeek } from './gym.js';
import { line as gymLine } from '../lib/gym.js';
import { pop } from '../lib/motion.js';
import { panel, KC, profile, facts, sendBtn, watchNote, runFacts, claudeText, dayItems, itemRow } from './parts.js';
import { activate, asked, waitLine } from './chat.js';
import { crossHero, hoursPanel } from './cross.js';
import { addPlan, draftPanel } from './addplan.js';
import { sourceCard, connectForm, garminForm, icuForm, sync } from './source.js';
import { skyLine } from './sky.js';
import { shareAsk, coachAsk, avisPanels } from './people.js';
import { metricCards } from './metrics.js';
import { coachPanel, coachAsks, cueLine } from './coach.js';
import { athletesPanel, newsPanels, sidePanel } from './coaching.js';
const { fPace, fKm, addDays, diffDays, monday } = P;

/* La personne mélange-t-elle les sports en ce moment ? */
const multi = () => S.cross.length > 0 || K.rides(S.others).filter(r => r.date > addDays(today(), -28)).length >= 2;
/* La semaine en sept couloirs : hauteur selon les kilomètres, couleur selon le type, plein quand c'est couru. */
function strip() {
  const t = today(),
    m = monday(t),
    // Avec du vélo ou de la natation, la semaine se compte en minutes plutôt qu'en kilomètres.
    mixed = multi(),
    of = x => (mixed ? x.sec / 60 : x.km),
    D7 = Array.from({ length: 7 }, (_, i) => {
      const d = addDays(m, i),
        W = all().filter(w => w.date === d && !w.skipped),
        R = [...S.runs, ...(mixed ? K.rides(S.others) : [])].filter(r => r.date === d);
      return {
        d,
        w: lead(d),
        goal: W.reduce((x, w) => x + of(w), 0),
        km: R.reduce((x, r) => x + of(r), 0),
        L: dayItems(d).filter(x => !x.off),
      };
    }),
    goal = D7.reduce((x, y) => x + y.goal, 0),
    done = D7.reduce((x, y) => x + y.km, 0),
    mx = Math.max(mixed ? 60 : 12, ...D7.map(x => Math.max(x.goal, x.km))),
    gym = gymWeek(m);
  return h(
    'section.strip',
    { 'aria-label': 'Ta semaine' },
    h(
      'div.sk',
      mixed
        ? h('p', h('b.n', K.hours(done * 60)), h('span.muted', goal ? ` sur ${K.hours(goal * 60)} cette semaine` : ' cette semaine'))
        : h('p', h('b.n', nf(done, 1)), h('span.muted', goal ? ` sur ${Math.round(goal)} km cette semaine` : ' km cette semaine')),
      gym.n ? h('p.sk-g', h('i.b-ye'), `Renfo ${gym.did} sur ${gym.n}`) : null,
      h('button.link.flush', { type: 'button', onclick: () => week(m) }, 'Bilan'),
    ),
    h(
      'div.sd',
      D7.map((x, i) => {
        const run = x.L.filter(y => y.t !== 'g' && y.t !== 'o'),
          side = x.L.filter(y => y.t === 'g' || y.t === 'o'),
          kind = x.w && !x.w.skipped ? KC[x.w.kind] : run[0]?.c || 'cy',
          lane = h('span.ln-b', x.goal ? h('i.pl') : null, x.km ? h('i.do') : null);
        if (x.goal) lane.querySelector('.pl').style.height = (x.goal / mx) * 100 + '%';
        if (x.km) lane.querySelector('.do').style.height = (x.km / mx) * 100 + '%';
        return h(
          'button',
          {
            type: 'button',
            cls: `k-${kind}` + (x.d === t ? ' now' : '') + (x.d < t && x.goal && !x.km ? ' miss' : ''),
            'data-day': x.d,
            'aria-label': `${fDate(x.d)} : ${x.L.length ? x.L.map(y => `${y.title}${y.ok ? ', fait' : ''}`).join(' ; ') : 'repos'}`,
            onclick: e => open(x.d, e.currentTarget),
          },
          h(
            'span.n.ln-k',
            (v =>
              !v
                ? ''
                : !mixed
                  ? nf(v)
                  : v < 60
                    ? Math.round(v) + '′'
                    : `${Math.floor(Math.round(v) / 60)}h${String(Math.round(v) % 60).padStart(2, '0')}`)(x.km || x.goal),
          ),
          lane,
          h(
            'span.ln-s',
            side.slice(0, 2).map(y => h('i', { cls: 'b-' + y.c + (y.ok ? '' : ' todo') })),
          ),
          h('small', J[i]),
        );
      }),
    ),
  );
}
/* Ce qui complète la journée, sous la séance principale. */
const also = (d, key) => {
  const L = dayItems(d).filter(x => x.key !== key && !x.off);
  return L.length
    ? h(
        'div.also',
        h('p.lb', 'Aussi aujourd’hui'),
        h(
          'div.its',
          L.map(x => itemRow(x, d)),
        ),
      )
    : null;
};
function hero(w, d) {
  if (w?.sport && !w.skipped) return crossHero(w, d, also(d, w.id));
  if (w && !w.skipped) {
    const r = ev(w);
    return h(
      'section.panel.hero',
      { cls: 'c7 k-' + KC[w.kind], 'data-day': d },
      h(
        'div.hero-t',
        h('div', h('p.lb', `Aujourd’hui, ${KIND[w.kind].toLowerCase()}`), h('h1', w.title), w.why ? h('p.muted', w.why) : null),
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
      also(d, w.id),
    );
  }
  const g = S.gym.find(x => x.date === d);
  if (g) {
    const did = D.G[g.id];
    return h(
      'section.panel.hero.k-ye',
      { cls: 'c7', 'data-day': d },
      h('p.lb', 'Aujourd’hui, renforcement'),
      h('h1', g.title),
      g.why ? h('p.muted', g.why) : null,
      h(
        'dl.facts.n',
        h('div', h('dt', 'Durée'), h('dd', `${g.min} min`)),
        h('div', h('dt', 'Exercices'), h('dd', g.items.length)),
        did?.rpe ? h('div', h('dt', 'Effort'), h('dd', `${did.rpe} / 10`)) : null,
      ),
      sets(g),
      h(
        'div.row',
        did ? null : h('button.btn.main.me', { onclick: () => guide(g) }, icon('play'), 'Commencer'),
        h('button.btn', { onclick: x => open(d, x.currentTarget.closest('.panel'), g.id) }, 'Voir le détail'),
      ),
      also(d, g.id),
    );
  }
  const runs = S.runs.filter(r => r.date === d),
    nx = all()
      .filter(x => x.date > d && !x.skipped)
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))[0];
  if (!S.plan)
    return h(
      'section.panel.hero',
      { cls: 'c7' },
      h('p.lb', 'Pour commencer'),
      h('h1', 'Ajoute ton plan'),
      h('p.muted', 'Choisis un plan prêt, importe celui que tu as déjà, ou laisse Foulée en construire un à partir de ton objectif.'),
      h('div.row.ed', h('button.btn.main', { onclick: () => addPlan() }, icon('plus'), 'Ajouter un plan')),
    );
  return h(
    'section.panel.hero',
    { cls: 'c7 k-' + (nx ? KC[nx.kind] : 'cy') },
    h('p.lb', 'Aujourd’hui'),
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
          h('p', h('b', nx.title), `, ${nx.sport ? `${K.sportName(nx).toLowerCase()}, ${K.size(nx)}` : fKm(nx.km)}`),
          nx.ht || nx.sport === 'natation' ? null : skyLine(nx.date),
          profile(nx),
          h(
            'div.row',
            h('button.btn', { onclick: x => open(nx.date, x.currentTarget.closest('.panel')) }, 'Voir le détail'),
            sendBtn(nx, 'main'),
          ),
        ]
      : null,
    also(d),
  );
}
function advicePanel(w) {
  const t = today(),
    dl = S.daily[t],
    y = lead(addDays(t, -1)),
    ran = w && M[w.id],
    a = A.advice({
      feel: dl?.feel,
      daily: dl,
      ratio: dl?.load ?? A.loadRatio(K.loads(S, ctx), t, ctx.lthr),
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
                    await api('workouts/save', { workout: w.sport ? K.lighten(w, ctx) : P.lighten(w, ctx.ePace) });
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
      'details.more',
      { open: !(f.legs && f.energy) },
      h('summary', f.legs && f.energy ? `Ressenti noté : jambes ${f.legs}/5, énergie ${f.energy}/5` : 'Comment tu te sens ce matin ?'),
      h(
        'div.stack.top',
        scale('legs', 'Tes jambes', 'très lourdes', 'très légères'),
        scale('energy', 'Ton énergie', 'au plus bas', 'en pleine forme'),
        h(
          'label.check',
          h('input', { type: 'checkbox', checked: !!f.pain, onchange: e => store('pain', e.target.checked) }),
          "J'ai une douleur inhabituelle",
        ),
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
/* l : FC au seuil du sport. what : ce qu'il faudrait ralentir. */
export function intensity(runs, sub, cls, l = ctx.lthr, what = 'tes footings') {
  if (!l) return null;
  const z = A.zones(runs, l),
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
        : `Le repère courant est d'environ 80 % en facile. Ralentis ${what}.`,
    ),
  );
}
export { multi };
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
  const w = all()
    .filter(x => M[x.id])
    .sort((a, b) => (M[a.id].date < M[b.id].date ? -1 : 1))
    .at(-1);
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
    h('button.btn.wide', { onclick: x => open(w.date, x.currentTarget.closest('.panel'), w.id) }, "Voir l'évaluation"),
  );
}
/* Dernier commentaire de Claude, ou l'invitation à le relier. */
function claudePanel(cls) {
  const c = S.comments[0],
    t = today(),
    recent = c && diffDays(c.k.slice(2), t) <= 9;
  if (recent) {
    const wk = /^s/i.test(c.k),
      d = c.k.slice(2),
      w = all().find(x => M[x.id]?.date === d);
    return panel(
      as && c.body.par === S.as.mid
        ? 'Ton dernier avis'
        : c.src === 'proche'
          ? `L’avis de ${c.body.de}`
          : wk
            ? 'Le bilan du coach'
            : 'L’avis du coach',
      wk ? `Semaine du ${short(d)}` : `${w ? w.title + ', ' : ''}${fDate(d, { weekday: 'long', day: 'numeric', month: 'long' })}`,
      cls + ' claude',
      c.seen ? null : { head: h('span.pill.vi', 'Nouveau') },
      claudeText(c),
      h(
        'div.row',
        h(
          'button.btn',
          { onclick: x => (wk ? week(d, x.currentTarget.closest('.panel')) : open(w?.date || d, x.currentTarget.closest('.panel'))) },
          wk ? 'Voir la semaine' : S.claude.coach && c.src !== 'proche' && !as ? 'Lui répondre' : 'Voir la séance',
        ),
      ),
    );
  }
  if (as || !S.runs.some(r => diffDays(r.date, t) <= 10) || localStorage.getItem('sans-claude')) return null;
  if (S.claude.coach) {
    const d = S.runs.filter(r => r.date <= t).at(-1).date;
    return diffDays(d, t) > 2
      ? null
      : panel(
          'Le coach',
          `Ta sortie de ${d === t ? 'ce jour' : fDate(d, { weekday: 'long' })} n’a pas encore son avis`,
          cls + ' claude',
          asked('comment', d)
            ? waitLine('comment', d)
            : h(
                'div.row',
                h(
                  'button.btn.main',
                  {
                    onclick: act(async () => {
                      await api('claude/comment', { date: d });
                      await quiet(true);
                    }, 'Je le préviens…'),
                  },
                  icon('talk'),
                  'Avoir son avis',
                ),
              ),
        );
  }
  return panel(
    'Un coach qui te répond, dans Foulée',
    null,
    cls + ' claude',
    h('p.muted', 'Claude lit ce que tu as couru, le compare au plan, t’écrit son avis et répond à tes questions, sans quitter Foulée.'),
    h(
      'div.row',
      h('button.btn.main', { onclick: activate }, icon('talk'), 'Activer le coach'),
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
    const w = p.avant && all().find(x => x.id === p.avant.id),
      say = {
        remplacer: 'Changer la séance',
        ajouter: 'Ajouter une séance',
        repos: 'Prendre un repos',
        deplacer: 'Déplacer la séance',
        renfo: 'Ajouter du renforcement',
      }[p.action],
      add = p.action === 'ajouter' || p.action === 'renfo',
      had = dayItems(p.date).filter(x => !x.off),
      there = p.vers && all().filter(x => x.date === p.vers),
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
          ? h('div', h('span.lb', 'Actuellement'), h('b', w.title), h('span.small.muted.n', K.size(w)))
          : h('div', h('span.lb', add && had.length ? 'Déjà prévu' : 'Actuellement'), h('b', had.map(x => x.title).join(', ') || 'Repos')),
        h(
          'div.new',
          h('span.lb', add && had.length ? 'En plus' : 'Proposé'),
          p.action === 'renfo'
            ? [h('b', p.apres.title), h('span.small.muted', `${p.apres.min} min. ${p.apres.items.map(gymLine).join(' ; ')}`)]
            : p.action === 'remplacer' || p.action === 'ajouter'
              ? [h('b', p.apres.title), h('span.small.muted', `${K.size(p.apres)}. ${linesOf(p.apres, ctx).join(' ; ')}`)]
              : p.action === 'repos'
                ? h('b', 'Repos')
                : [
                    h('b', cap(fDate(p.vers))),
                    h(
                      'span.small.muted',
                      !there.length
                        ? 'Ce jour est libre'
                        : there.length === 1
                          ? `Échange avec « ${there[0].title} »`
                          : 'En plus des séances de ce jour',
                    ),
                  ],
        ),
      ),
      h('div.row', h('button.btn.main', { onclick: reply(true) }, 'Accepter'), h('button.btn', { onclick: reply(false) }, 'Refuser')),
    );
  });
}
export function vToday() {
  const t = today(),
    w = lead(t),
    ask = !as && coachAsks(),
    M_ = metricCards(),
    err = S.link?.error;
  return [
    h(
      'div.hello',
      h('h1.sr', 'Tableau de bord'),
      h('p', as ? S.user.name : `Bonjour ${S.user.name}`),
      h('p.muted', S.plan?.raceDate >= t ? `Course dans ${diffDays(t, S.plan.raceDate)} j` : cap(fDate(t))),
    ),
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
              onclick:
                err !== 'reconnect'
                  ? act(() => sync(true), 'Synchronisation…')
                  : S.link.src === 'garmin'
                    ? garminForm
                    : S.link.src === 'icu'
                      ? icuForm
                      : connectForm,
            },
            err === 'reconnect' ? 'Reconnecter' : 'Réessayer',
          ),
        )
      : null,
    h(
      'div.grid.home',
      newsPanels('c12'),
      athletesPanel('c12'),
      shareAsk('c12'),
      coachAsk('c12'),
      avisPanels('c12'),
      draftPanel('c12'),
      ask ? coachPanel('c12') : null,
      proposals('c12'),
      hero(w, t),
      M_.length ? panel('Ta forme', 'Touche une carte pour voir son historique', 'c12', h('div.mts', M_)) : null,
      as ? sidePanel('c5') : advicePanel(w),
      ask || as ? null : coachPanel('c12'),
      claudePanel('c12'),
      !as && !S.link && !S.runs.length ? panel('Relie tes sorties', null, 'c12', sourceCard()) : null,
      S.runs.length || S.others.length ? [multi() ? hoursPanel(10, 'c8') : volume(10, 'c8'), lastPanel('c4')] : null,
    ),
  ];
}
