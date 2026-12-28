import * as P from './lib/plan.js';
import * as A from './lib/analysis.js';
import * as I from './lib/import.js';
import { parseFit, readFiles } from './lib/fit.js';
import { workoutFit } from './lib/workoutfit.js';
import { h, $, J, today, fDate, short, cap, nf, fTime, pTime, toast, act, icon, sheet, F, opt, save, table } from './lib/ui.js';
import { fluid, lines, legend, donut, ring, lapsChart } from './lib/charts.js';
const { fPace, fDur, fKm, addDays, diffDays, monday, dow } = P;

async function api(path, body) {
  let r;
  try {
    r = await fetch(
      '/api/' + path,
      body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
    );
  } catch {
    throw new Error('Pas de connexion au serveur. Vérifie ton réseau.');
  }
  const j = await r.json().catch(() => ({ error: 'Réponse illisible du serveur.' }));
  if (r.status === 401 && S.user) {
    S.user = null;
    gate();
  }
  if (!r.ok) throw new Error(j.error);
  return j;
}

/* ---------- État ---------- */
const S = { user: null, day: today(), span: 90 };
let ctx = {},
  M = {};
async function load() {
  const d = await api('state');
  d.runs.forEach(r => {
    r.laps = r.laps && JSON.parse(r.laps);
  });
  Object.assign(S, d);
  derive();
}
const REFM = { '5 km': 5000, '10 km': 10000, '15 km': 15000, 'Half marathon': 21097.5, Marathon: 42195 };
const bestRef = () =>
  (S.user.profile.coros?.prs || [])
    .filter(p => diffDays(p.date, today()) < 420 && REFM[p.name])
    .map(p => ({ ...p, m: REFM[p.name] }))
    .sort((a, b) => P.vdot(b.m, b.sec) - P.vdot(a.m, a.sec))[0];
const basePaces = () => {
  const b = bestRef();
  return S.plan?.paces || (b ? P.paces(P.vdot(b.m, b.sec)) : null);
};
function derive() {
  const pf = S.user.profile;
  S.plan = S.plans.find(p => p.active);
  const bp = basePaces();
  ctx = {
    lthr: pf.lthr || pf.coros?.lthr || null,
    T: bp?.T || pf.coros?.threshold || null,
    ePace: bp ? (bp.E[0] + bp.E[1]) / 2 : 330,
    crit: pf.crit || 'tout',
  };
  M = A.match(S.workouts, S.runs, today());
}
const wOn = d => S.workouts.find(w => w.date === d),
  quiet = async () => {
    await load();
    render();
  },
  open = d => {
    location.hash = 'seance/' + d;
  },
  ev = w => M[w.id] && A.evaluate(w, M[w.id].act, ctx);
const toSend = n => {
  const t = today();
  return S.workouts.filter(
    w => w.date >= t && w.date <= addDays(t, n) && !w.skipped && !w.watch?.unsure && (!w.watch || w.watch.stale || w.watch.date !== w.date),
  );
};
const panel = (title, sub, cls, ...kids) =>
  h(
    'section.panel',
    { cls },
    title ? h('header.ph', h('div', h('h2', title), sub ? h('p', sub) : null), kids[0]?.head || null) : null,
    kids.map(k => (k?.head ? null : k)),
  );

/* ---------- Séance dessinée ---------- */
function profile(w) {
  const steps = P.flat(w.steps),
    dur = s => s.s ?? (s.m / 1000) * (s.p ? (s.p[0] + s.p[1]) / 2 : ctx.ePace),
    tot = steps.reduce((t, s) => t + dur(s), 0),
    T = S.plan?.paces,
    gap = steps.length > 30 ? 1 : 2,
    W = 640 - gap * (steps.length - 1);
  const ht = s =>
    s.t === 'rec'
      ? 16
      : s.t !== 'work'
        ? steps.some(x => x.t === 'work')
          ? 34
          : 104
        : !s.p || !T
          ? 92
          : Math.max(50, Math.min(104, 104 - (((s.p[0] + s.p[1]) / 2 - T.R) / (T.E[0] - T.R)) * 60));
  let x = 0;
  return h(
    'svg.prof',
    {
      cls: steps.some(s => s.t === 'work') ? '' : 'lo',
      viewBox: '0 0 640 104',
      preserveAspectRatio: 'none',
      role: 'img',
      'aria-label': 'Profil de la séance : ' + P.stepLines(w.steps).join(' ; '),
    },
    steps.map(s => {
      const wd = Math.max(1, (dur(s) / tot) * W),
        H = ht(s),
        e = h(s.t === 'work' ? 'rect.wk' : s.t === 'rec' ? 'rect.rc' : 'rect.ez', { x, y: 104 - H, width: wd, height: H });
      x += wd + gap;
      return e;
    }),
  );
}
function stepsList(steps) {
  const li = s => {
    const t = P.stepText(s);
    return h('li', h('span', t.name), h('span.t.q.n', t.qty), h('span.muted', ''), h('span.t.muted.n', t.target));
  };
  return h(
    'ol.lanes',
    steps.map(s => (s.rep ? h('li', h('div.rep', h('b', `Répète ${s.rep} fois`), h('ul', s.sets.map(li)))) : li(s))),
  );
}

/* ---------- Tableau de bord ---------- */
const DELTA = { good: 'gr', warn: 'or', bad: 'rd', none: 'mu' };
const tile = (label, value, sub, tone) =>
  h('div.tile', h('span.lb', label), h('b.n', value), sub ? h('span', { class: 'pill ' + (DELTA[tone] || 'mu') }, sub) : null);
function tiles() {
  const t = today(),
    c = S.user.profile.coros,
    out = [],
    p = S.plan,
    m = monday(t),
    ws = S.workouts.filter(w => monday(w.date) === m && !w.skipped),
    goal = ws.reduce((x, w) => x + w.km, 0),
    done = S.runs.filter(r => r.date >= m).reduce((x, r) => x + r.km, 0);
  if (p?.raceDate && p.raceDate >= t)
    out.push(tile(p.name, 'J-' + diffDays(t, p.raceDate), p.target ? 'objectif ' + fTime(p.target) : short(p.raceDate), 'none'));
  out.push(tile('Cette semaine', fKm(done), goal ? `sur ${Math.round(goal)} km` : 'courus', goal && done >= goal * 0.95 ? 'good' : 'none'));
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
    D = S.daily[l];
  if (D && diffDays(l, t) < 4)
    out.push(
      tile(
        'VFC nocturne',
        D.hrv + ' ms',
        D.hrvState === 'low' ? 'sous ta normale' : D.hrvState === 'high' ? 'au-dessus' : 'normale',
        D.hrvState === 'low' ? 'warn' : 'good',
      ),
    );
  if (c?.vo2max) out.push(tile('VO2max', c.vo2max, 'COROS', 'none'));
  return h('div.tiles', out);
}
function sendBtn(w, cls = '') {
  return S.coros && w.date >= today() && diffDays(today(), w.date) <= 90 && !w.watch?.unsure
    ? h(
        'button.btn',
        {
          cls,
          onclick: act(async () => {
            await api('coros/push', { id: w.id, today: today() });
            toast('Envoyée dans ton calendrier COROS. Synchronise la montre pour la voir.');
            await quiet();
          }, 'Envoi…'),
        },
        icon('watch'),
        w.watch && w.watch.date === w.date
          ? w.watch.stale
            ? 'Mettre à jour sur la montre'
            : 'Renvoyer sur la montre'
          : 'Envoyer sur la montre',
      )
    : null;
}
function hero(w, d) {
  if (w && !w.skipped) {
    const T = P.totals(w.steps, ctx.ePace),
      paced = P.flat(w.steps).some(s => s.t === 'work' && s.p),
      r = ev(w);
    return h(
      'section.panel.hero',
      { cls: 'c7' },
      h(
        'div.hero-t',
        h('div', h('p.lb', d === today() ? 'Séance du jour' : cap(fDate(d))), h('h1', w.title), w.why ? h('p.muted', w.why) : null),
        r ? ring(r.v, r.tone, 'md') : null,
      ),
      h(
        'dl.facts.n',
        h('div', h('dt', 'Distance'), h('dd', fKm(w.km))),
        h('div', h('dt', 'Durée'), h('dd', fDur(Math.round(w.sec / 60) * 60))),
        paced ? h('div', h('dt', 'Allure cible'), h('dd', fPace(T.workPace) + ' /km')) : null,
      ),
      profile(w),
      h(
        'div.row',
        h(
          'button.btn',
          { cls: r ? 'main' : S.coros ? '' : 'main', onclick: () => open(w.date) },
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
      h('p.muted', 'Importe un plan que tu as déjà, ou laisse Foulée en construire un à partir de ton objectif.'),
      h(
        'div.row',
        h('button.btn.main', { onclick: importForm }, icon('up'), 'Importer un plan'),
        h('button.btn', { onclick: planForm }, 'Créer un plan'),
      ),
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
    nx
      ? [
          h('p.lb', { cls: 'top' }, `Prochaine séance, ${fDate(nx.date, { weekday: 'long', day: 'numeric', month: 'long' })}`),
          h('p', h('b', nx.title), ` · ${fKm(nx.km)}`),
          profile(nx),
          h('div.row', h('button.btn', { onclick: () => open(nx.date) }, 'Voir le détail'), sendBtn(nx, 'main')),
        ]
      : null,
  );
}
function watchNote(w) {
  const x = w.watch;
  if (!x) return null;
  if (x.unsure)
    return h(
      'p.small',
      "Envoi non confirmé : vérifie dans l'app COROS si la séance y est. ",
      h(
        'button.link',
        {
          onclick: act(async () => {
            await api('coros/forget', { id: w.id });
            await quiet();
          }),
        },
        "Oublier l'envoi",
      ),
    );
  return h(
    'p.small.muted',
    x.date !== w.date
      ? `Envoyée pour le ${short(x.date)}, puis déplacée. Renvoie-la, puis supprime l'ancienne dans l'app COROS.`
      : x.stale
        ? "Modifiée depuis le dernier envoi : la montre a encore l'ancienne version."
        : x.old && x.old !== w.date
          ? `Dans ton calendrier COROS. Une ancienne copie reste au ${short(x.old)} : supprime-la dans l'app COROS.`
          : 'Dans ton calendrier COROS.',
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
  const store = async (k, v) => {
    f[k] = v;
    try {
      await api('feel', { ...f, today: t });
      await quiet();
    } catch (e) {
      toast(e.message);
    }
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
            { type: 'button', 'aria-pressed': String(f[k] === i), 'aria-label': `${q} ${i} sur 5`, onclick: () => store(k, i) },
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
                    toast('Séance allégée.');
                    await quiet();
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
      scale('energy', 'Ton énergie', 'épuisé', 'en pleine forme'),
      h(
        'label.check',
        h('input', { type: 'checkbox', checked: !!f.pain, onchange: e => store('pain', e.target.checked) }),
        "J'ai une douleur inhabituelle",
      ),
    ),
  );
}
function volume(back, cls) {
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
function intensity(days, cls) {
  if (!ctx.lthr) return null;
  const z = A.zones(
      S.runs.filter(r => r.date >= addDays(today(), -days + 1)),
      ctx.lthr,
    ),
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
    `Temps passé sur ${days} jours`,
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
const RACES = {
  '5k': ['p5', '5 km', 5000],
  '10k': ['p10', '10 km', 10000],
  semi: ['semi', 'Semi-marathon', 21097.5],
  marathon: ['marathon', 'Marathon', 42195],
};
function goalPanel(cls) {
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
          h('button.btn', { onclick: () => open(r.date) }, 'Ouvrir'),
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
    h('button.btn.wide', { onclick: () => open(w.date) }, "Voir l'évaluation"),
  );
}
function weekPanel(cls) {
  const m = monday(today()),
    D = S.workouts.filter(w => monday(w.date) === m);
  return D.length ? panel('Ta semaine', S.plan.weeks?.find(w => w.monday === m)?.phase, cls, h('div.list', D.map(dayRow))) : null;
}
function vToday() {
  const t = today(),
    w = wOn(t),
    err = S.coros?.error;
  return [
    h('div.hello', h('h1.sr', 'Tableau de bord'), h('p', `Bonjour ${S.user.name}`), h('p.muted', cap(fDate(t)))),
    tiles(),
    err
      ? h(
          'div.alert',
          h(
            'div',
            h('b', err === 'reconnect' ? 'COROS demande de te reconnecter' : 'La dernière synchronisation a échoué'),
            h('p.small', err === 'reconnect' ? 'Ton autorisation a expiré.' : err),
          ),
          h(
            'button.btn',
            { onclick: err === 'reconnect' ? connectForm : act(() => sync(true), 'Synchronisation…') },
            err === 'reconnect' ? 'Reconnecter' : 'Réessayer',
          ),
        )
      : null,
    h(
      'div.grid',
      hero(w, t),
      advicePanel(w),
      !S.coros && !S.runs.length ? panel('Relie tes sorties', null, 'c12', sourceCard()) : null,
      S.runs.length ? [volume(10, 'c8'), intensity(28, 'c4'), weekPanel('c4'), lastPanel('c4'), goalPanel('c4')] : null,
    ),
  ];
}

/* ---------- Évaluation d'une séance ---------- */
const runFacts = a =>
  h(
    'table.n',
    h(
      'tbody',
      [
        ['Distance', fKm(a.km)],
        ['Durée', fTime(a.sec)],
        ['Allure réelle', fPace(a.pace) + ' /km'],
        a.adjusted && ['Allure en équivalent plat', fPace(a.gap) + ' /km'],
        a.up || a.down ? ['Dénivelé', `+${a.up} m / −${a.down} m`] : null,
        a.hr && ['Fréquence cardiaque', a.hr + ' bpm' + (a.hrmax ? `, max ${a.hrmax}` : '')],
      ]
        .filter(Boolean)
        .map(r => h('tr', h('th', { scope: 'row' }, r[0]), h('td', r[1]))),
    ),
  );
const CRIT = { tout: 'Globale', allure: 'Allure', fc: 'FC', distance: 'Distance' };
function evalPanels(w, r) {
  const e = A.evaluate(w, r.act, ctx),
    rp = A.reps(w, r.act, ctx),
    obs = A.analyse(w, r.act, ctx),
    T = P.totals(w.steps, ctx.ePace),
    fcT = e.C.find(c => c.k === 'fc'),
    hb = fcT && /(\d+)–(\d+)/.exec(fcT.goal),
    work = P.flat(w.steps).filter(s => s.t === 'work' && s.p),
    one = work.length && w.kind !== 'E' ? [Math.min(...work.map(s => s.p[0])), Math.max(...work.map(s => s.p[1]))] : null;
  return [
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
          h(
            'div.seg',
            { role: 'group', 'aria-label': 'Noter selon' },
            Object.entries(CRIT)
              .filter(([k]) => k === 'tout' || e.C.some(c => c.k === k))
              .map(([k, l]) =>
                h(
                  'button',
                  {
                    type: 'button',
                    'aria-pressed': String(e.by === k),
                    onclick: act(async () => {
                      await api('prefs', { crit: k, autopush: S.user.profile.autopush || 0 });
                      await quiet();
                    }),
                  },
                  l,
                ),
              ),
          ),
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
    panel('Ta sortie', null, r.act.laps.length > 1 ? 'c4' : 'c12', runFacts(r.act)),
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
  ];
}
function notePanel(w, cls) {
  const n = h('textarea', { rows: 3, maxlength: 1000, placeholder: 'Sensations, météo, chaussures…' });
  n.value = w.note || '';
  const st = r =>
    act(async () => {
      await api('workouts/save', { workout: { ...w, note: n.value.trim(), rpe: r ?? w.rpe } });
      toast('Enregistré.');
      await quiet();
    });
  return panel(
    'Ton ressenti',
    'De 1, très facile, à 10, maximal',
    cls,
    h(
      'div.rpe',
      [...Array(10)].map((_, i) => h('button', { type: 'button', 'aria-pressed': String(w.rpe === i + 1), onclick: st(i + 1) }, i + 1)),
    ),
    h('label.f', 'Notes', n),
    h('button.btn', { onclick: st() }, 'Enregistrer'),
  );
}
function raceCard(w) {
  const s = w.steps[0];
  if (!s.p) return null;
  const p =
      S.plan?.target && Math.abs(S.plan.target / w.km - (s.p[0] + s.p[1]) / 2) < 6 ? S.plan.target / (s.m / 1000) : (s.p[0] + s.p[1]) / 2,
    km = s.m / 1000,
    n = Math.floor(km),
    pts = [...Array(n)].map((_, i) => i + 1).filter(k => n <= 10 || k % 5 === 0 || k === 1);
  return panel(
    'Temps de passage',
    `À ${fPace(p)} /km de bout en bout`,
    'c5',
    h(
      'table.n',
      h(
        'tbody',
        [...pts.map(k => [k + ' km', k * p]), ['Arrivée', km * p]].map(r => h('tr', h('th', { scope: 'row' }, r[0]), h('td', fTime(r[1])))),
      ),
    ),
    h('p.note', 'Pars sur cette allure, jamais plus vite sur les trois premiers kilomètres.'),
  );
}
function vDay(d) {
  const w = wOn(d),
    t = today(),
    r = w && M[w.id],
    n = diffDays(t, d),
    a = !w && A.dayTotal(S.runs.filter(x => x.date === d));
  const top = h(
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
  );
  if (!w)
    return [
      top,
      h(
        'div.grid',
        panel(
          a ? S.runs.find(x => x.date === d).name : 'Rien ce jour-là',
          a ? 'Sortie sans séance prévue' : S.plan ? 'Jour de repos' : null,
          a ? 'c4' : 'c12',
          a ? runFacts(a) : h('div.row', S.plan ? h('button.btn', { onclick: () => editForm(null, d) }, 'Ajouter une séance') : null),
        ),
        a?.laps.length > 1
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
      ),
    ];
  const T = P.totals(w.steps, ctx.ePace),
    paced = P.flat(w.steps).some(s => s.t === 'work' && s.p);
  return [
    top,
    h(
      'div.grid',
      h(
        'section.panel.hero',
        { cls: r ? 'c12' : 'c7' },
        h('p.lb', { E: 'Endurance', Q: 'Qualité', L: 'Sortie longue', C: 'Course' }[w.kind]),
        h('h1', w.skipped ? h('s', w.title) : w.title),
        h('p.muted', w.skipped ? 'Remplacée par un repos.' : w.why),
        h(
          'dl.facts.n',
          h('div', h('dt', 'Distance'), h('dd', fKm(w.km))),
          h('div', h('dt', 'Durée'), h('dd', fDur(Math.round(w.sec / 60) * 60))),
          paced ? h('div', h('dt', 'Allure cible'), h('dd', fPace(T.workPace) + ' /km')) : null,
        ),
        profile(w),
        h(
          'div.row',
          !w.skipped && !r ? sendBtn(w, 'main') : null,
          h('button.btn', { onclick: () => editForm(w) }, 'Modifier'),
          n >= 0
            ? h(
                'button.btn',
                {
                  onclick: () =>
                    save(
                      `${w.date} ${w.title}.fit`.replace(/[^\p{L}\d ._-]/gu, '').replace(/ +/g, ' '),
                      workoutFit(w),
                      'application/octet-stream',
                    ),
                },
                'Fichier Garmin (.fit)',
              )
            : null,
        ),
        n >= 0 && !r ? watchNote(w) : null,
        n < 0 && !r && !w.skipped ? h('p.note', 'Séance non courue. Inutile de la rattraper : reprends le plan où il en est.') : null,
      ),
      r ? evalPanels(w, r) : null,
      panel('Le détail', null, r ? 'c7' : 'c5', stepsList(w.steps)),
      w.kind === 'C' ? raceCard(w) : null,
    ),
  ];
}

/* ---------- Plan ---------- */
const KC = { E: 'cy', L: 'vi', Q: 'or', C: 'rd' };
function dayRow(w) {
  const e = ev(w),
    t = today();
  return h(
    'button.day',
    { type: 'button', cls: w.date === t ? 'now' : '', onclick: () => open(w.date) },
    h('span.d', J[dow(w.date)], h('small', short(w.date))),
    h('i', { cls: 'b-' + KC[w.kind] }),
    h('span.k', w.skipped ? h('s', w.title) : w.title, h('small.muted.n', fKm(w.km))),
    e
      ? h('span', { class: 'pill n ' + DELTA[e.tone] }, e.v)
      : w.date < t && !w.skipped
        ? h('span.pill.mu', 'non courue')
        : w.watch && !w.watch.unsure && w.watch.date === w.date && !w.watch.stale
          ? h('span.wt', { title: 'Dans COROS' }, icon('watch'))
          : null,
  );
}
function cell(d) {
  const w = wOn(d),
    t = today(),
    e = w && ev(w),
    free = !w && S.runs.filter(r => r.date === d),
    over = v => x => {
      x.preventDefault();
      x.currentTarget.classList.toggle('over', v);
    };
  const c = h(
    'div.cell',
    {
      cls: (d === t ? 'now ' : '') + (w ? '' : 'rest'),
      ondragover: over(true),
      ondragleave: over(false),
      ondrop: async x => {
        x.preventDefault();
        c.classList.remove('over');
        const id = x.dataTransfer.getData('text/plain');
        if (S.workouts.some(y => y.id === id) && w?.id !== id)
          try {
            await api('workouts/move', { id, date: d });
            await quiet();
            toast(w ? 'Les deux séances ont échangé leur jour.' : 'Séance déplacée.');
          } catch (z) {
            toast(z.message);
          }
      },
    },
    h('span.cd', J[dow(d)] + ' ' + +d.slice(8)),
  );
  if (w)
    c.append(
      h(
        'button.ses',
        {
          type: 'button',
          cls: 'k-' + KC[w.kind],
          draggable: 'true',
          ondragstart: x => x.dataTransfer.setData('text/plain', w.id),
          onclick: () => open(d),
        },
        h('b', w.skipped ? h('s', w.title) : w.title),
        h('span.n.small', fKm(w.km)),
        h(
          'span.st',
          e ? h('span', { class: 'pill n ' + DELTA[e.tone] }, e.v) : d < t && !w.skipped ? h('span.pill.mu', 'manquée') : null,
          w.watch && !w.watch.unsure && w.watch.date === d && !w.watch.stale ? icon('watch') : null,
        ),
      ),
    );
  else
    c.append(
      free.length
        ? h(
            'button.ses.free',
            { type: 'button', onclick: () => open(d) },
            h('span.small', `Libre, ${fKm(free.reduce((x, r) => x + r.km, 0))}`),
          )
        : h('span.small.muted', 'Repos'),
    );
  return c;
}
const openW = new Set();
function sendMany() {
  const N = { 7: '7 jours', 14: '14 jours', 28: '28 jours', 90: 'Tout, 90 jours au plus' },
    s = opt('n', N),
    info = h('p.muted'),
    upd = () => {
      const L = toSend(+s.value);
      info.textContent = L.length
        ? `${L.length} séance${L.length > 1 ? 's' : ''} à envoyer, du ${short(L[0].date)} au ${short(L.at(-1).date)}.`
        : 'Tout est déjà sur ton calendrier COROS.';
      go_.disabled = !L.length;
    },
    go_ = h(
      'button.btn.main.wide',
      {
        onclick: act(async (e, b) => {
          const L = toSend(+s.value);
          let i = 0;
          try {
            for (const w of L) {
              b.textContent = `Envoi ${i + 1} sur ${L.length}…`;
              await api('coros/push', { id: w.id, today: today() });
              i++;
            }
            d.close();
            toast(`${i} séance${i > 1 ? 's envoyées' : ' envoyée'} dans COROS.`);
          } finally {
            await quiet();
            if (d.open) upd();
          }
        }),
      },
      'Envoyer vers COROS',
    ),
    auto = opt('auto', { 0: 'Non', 7: 'Oui, les 7 prochains jours', 14: 'Oui, les 14 prochains jours' });
  auto.value = String(S.user.profile.autopush || 0);
  s.onchange = upd;
  auto.onchange = async () => {
    try {
      await api('prefs', { autopush: +auto.value, crit: ctx.crit });
      await load();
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
      go_,
      h('hr'),
      F(
        'Envoi automatique',
        auto,
        "À chaque ouverture, Foulée ajoute à ton calendrier COROS les séances qui n'y sont pas et met à jour celles que tu as modifiées.",
      ),
      h(
        'p.small.muted',
        "Ensuite, synchronise ta montre avec l'app COROS : les séances apparaissent dans son calendrier d'entraînement. COROS ne permet pas à Foulée de supprimer une séance déjà envoyée.",
      ),
    ),
  );
  upd();
}
function vPlan() {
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
            : h('p.muted', 'Aucun plan actif.'),
        ),
        h('div.row', b),
      );
  if (!p)
    return [
      head(
        h('button.btn.main', { onclick: importForm }, icon('up'), 'Importer un plan'),
        h('button.btn', { onclick: planForm }, 'Créer un plan'),
      ),
      otherPlans(),
    ];
  const t = today(),
    ms = [...new Set(S.workouts.map(w => monday(w.date)))],
    past = S.workouts.filter(w => w.date < t && !w.skipped),
    did = past.filter(w => M[w.id]),
    avg = did.length ? Math.round(did.reduce((x, w) => x + ev(w).v, 0) / did.length) : null,
    cw = ms.indexOf(monday(t)),
    wide = matchMedia('(min-width:900px)').matches;
  if (!openW.size) openW.add(ms.includes(monday(t)) ? monday(t) : ms[0]).add(addDays(monday(t), 7));
  return [
    head(
      S.coros ? h('button.btn.main', { onclick: sendMany }, icon('watch'), 'Envoyer vers la montre') : null,
      h('button.btn', { onclick: importForm }, icon('up'), 'Importer'),
      h('button.btn', { onclick: planForm }, 'Créer'),
      h('button.btn', { onclick: exportForm }, 'Exporter'),
    ),
    h(
      'div.tiles',
      tile('Avancement', cw >= 0 ? `${cw + 1} / ${ms.length}` : ms.length + '', cw >= 0 ? 'semaines' : 'semaines au total'),
      tile('Séances faites', `${did.length} / ${past.length}`, 'à ce jour', 'none'),
      avg != null ? tile('Note moyenne', avg, 'sur 100', avg >= 85 ? 'good' : avg >= 60 ? 'warn' : 'bad') : null,
      tile('Volume restant', fKm(Math.round(S.workouts.filter(w => w.date >= t && !w.skipped).reduce((x, w) => x + w.km, 0))), 'à courir'),
    ),
    h(
      'p.small.muted.only-w',
      'Fais glisser une séance sur un autre jour pour la déplacer. Si le jour est pris, elles échangent leur place.',
    ),
    h(
      'div.weeks',
      ms.map(m => {
        const ws = S.workouts.filter(w => monday(w.date) === m),
          km = ws.reduce((x, w) => x + (w.skipped ? 0 : w.km), 0),
          done = S.runs.filter(r => r.date >= m && r.date <= addDays(m, 6)).reduce((x, r) => x + r.km, 0),
          i = p.weeks?.find(w => w.monday === m);
        return h(
          'details.wk',
          {
            open: openW.has(m),
            cls: m === monday(t) ? 'cur' : '',
            ontoggle: e => {
              e.target.open ? openW.add(m) : openW.delete(m);
            },
          },
          h(
            'summary',
            h('span', h('b', `${short(m)} au ${short(addDays(m, 6))}`), i?.phase ? h('span.muted.small', ' ' + i.phase) : null),
            h(
              'span.n',
              m <= t ? h('span', h('b', String(Math.round(done))), h('span.muted', ` / ${Math.round(km)} km`)) : `${Math.round(km)} km`,
            ),
            h('div.meter', h('i.b-cy', { w: m <= t ? Math.min(100, km ? (done / km) * 100 : 0) + '%' : '0' })),
          ),
          h(
            'div.cells',
            Array.from({ length: 7 }, (_, k) => cell(addDays(m, k))),
          ),
        );
      }),
    ),
    h(
      'div.row.top',
      h('button.btn', { onclick: () => editForm(null, t) }, icon('plus'), 'Ajouter une séance'),
      h(
        'button.btn',
        {
          onclick: () => {
            const all = ms.every(m => openW.has(m));
            openW.clear();
            if (!all) ms.forEach(m => openW.add(m));
            else openW.add(monday(t));
            render();
          },
        },
        ms.every(m => openW.has(m)) ? 'Replier les semaines' : 'Déplier les semaines',
      ),
    ),
    h(
      'div.grid.top',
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
      otherPlans(),
    ),
  ];
}
const otherPlans = () => {
  const o = S.plans.filter(p => !p.active);
  return panel(
    'Tes autres plans',
    null,
    'c6',
    o.length
      ? o.map(p =>
          h(
            'div.row.between',
            h('span', p.name),
            h(
              'span',
              h(
                'button.link',
                {
                  onclick: act(async () => {
                    await api('plans/activate', { id: p.id });
                    openW.clear();
                    await quiet();
                  }),
                },
                'Reprendre',
              ),
              ' ',
              h(
                'button.link.danger',
                {
                  onclick: act(async () => {
                    if (confirm(`Supprimer le plan « ${p.name} » ?`)) {
                      await api('plans/delete', { id: p.id });
                      await quiet();
                    }
                  }),
                },
                'Supprimer',
              ),
            ),
          ),
        )
      : h('p.muted', 'Aucun autre plan enregistré.'),
  );
};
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
      ...S.workouts
        .filter(w => w.date >= today() && !w.skipped)
        .flatMap(w => [
          'BEGIN:VEVENT',
          `UID:${w.id}@foulee`,
          'DTSTAMP:' + stamp,
          'DTSTART;VALUE=DATE:' + dt(w.date),
          'DTEND;VALUE=DATE:' + dt(addDays(w.date, 1)),
          'SUMMARY:' + esc(`${w.title} (${fKm(w.km)})`),
          'DESCRIPTION:' + esc(P.stepLines(w.steps).join('\n')),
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

function exportForm() {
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
  sheet(
    'Exporter le plan',
    h(
      'div.stack',
      S.coros
        ? h(
            'button.btn.main.wide',
            {
              onclick: () => {
                document.querySelector('dialog').close();
                sendMany();
              },
            },
            icon('watch'),
            'Vers COROS',
          )
        : null,
      h(
        'button.btn.wide',
        { onclick: () => save(nm + '.json', I.exportPlan(p, S.workouts), 'application/json') },
        'Fichier Foulée (.json), à réimporter ou partager',
      ),
      h(
        'button.btn.wide',
        {
          onclick: () =>
            save(
              nm + '.csv',
              '\ufeffdate;titre;seance;km\r\n' +
                S.workouts
                  .filter(w => !w.skipped)
                  .map(w => [w.date, csv(w.title), csv(P.stepLines(w.steps).join(' + ')), String(w.km).replace('.', ',')].join(';'))
                  .join('\r\n'),
              'text/csv',
            ),
        },
        'Tableur (.csv)',
      ),
      h('button.btn.wide', { onclick: ics }, 'Agenda (.ics)'),
      h(
        'p.small.muted',
        'Pour une Garmin, ouvre une séance et choisis « Fichier Garmin ». Branche la montre à un ordinateur et copie le fichier dans GARMIN/NewFiles.',
      ),
    ),
  );
}

/* ---------- Import de plan ---------- */
function importForm() {
  const t = today(),
    bp = basePaces(),
    ta = h('textarea', {
      rows: 7,
      placeholder:
        '2027-01-05 | VMA | 3 km échauffement + 5 x 1200 m à 3:20 récup 90 s + 2 km retour au calme\nou\nSemaine 1\nMardi : 6 x 1000 m à 3:20, récup 90 s\nDimanche : 20 km facile',
    }),
    file = h('input', { type: 'file', accept: '.json,.txt,.csv,.md,.html,.tsv', hidden: true }),
    start = h('input', { type: 'date', value: monday(t) }),
    out = h('div.stack', { 'aria-live': 'polite' }),
    err = h('p.err', { role: 'alert' });
  const cx = () => ({
    today: t,
    start: monday(start.value || t),
    ePace: bp ? (bp.E[0] + bp.E[1]) / 2 : 330,
    paces: bp,
    semi: bp && bestRef() ? P.predict(P.vdot(bestRef().m, bestRef().sec), 21097.5) / 21.0975 : null,
    race: S.plan?.race,
  });
  const read = () => {
    err.textContent = '';
    out.replaceChildren();
    let r;
    try {
      r = I.parsePlan(ta.value, cx());
    } catch (e) {
      err.textContent = e.message;
      return;
    }
    show(r);
  };
  const show = r => {
    const race = r.workouts.find(w => w.kind === 'C'),
      rk = race?.km || r.raceKm,
      gk =
        r.goal ||
        (rk
          ? Math.abs(rk - 21.1) < 0.3
            ? 'semi'
            : Math.abs(rk - 42.2) < 0.5
              ? 'marathon'
              : Math.abs(rk - 10) < 0.2
                ? '10k'
                : Math.abs(rk - 5) < 0.2
                  ? '5k'
                  : 'trail'
          : 'forme');
    const name = h('input', { value: r.name || race?.title || 'Plan importé', maxlength: 60 }),
      goal = opt('goal', Object.fromEntries(Object.entries(P.GOALS).map(([k, v]) => [k, v.label]))),
      rd = h('input', { type: 'date', value: r.raceDate || '' }),
      tgt = h('input', {
        placeholder: '1:15:57',
        value: r.target ? fTime(r.target) : race?.steps[0].p ? fTime(((race.steps[0].p[0] + race.steps[0].p[1]) / 2) * race.km) : '',
      }),
      shift = h('input', { type: 'number', value: 0, min: -52, max: 52 });
    goal.value = P.GOALS[gk] ? gk : 'forme';
    const wk = I.weeksOf(r.workouts, r.phases),
      mx = Math.max(...wk.map(w => w.km)),
      big = Math.max(...wk.map(w => w.km)),
      recent =
        A.weekly(S.runs, t, 5)
          .slice(0, 4)
          .reduce((x, w) => x + w.km, 0) / 4;
    out.replaceChildren(
      h(
        'div.box.stack',
        h('h3', `${r.workouts.length} séances sur ${wk.length} semaines`),
        h(
          'p.small.muted',
          `Du ${fDate(r.workouts[0].date, { day: 'numeric', month: 'long' })} au ${fDate(r.workouts.at(-1).date, { day: 'numeric', month: 'long', year: 'numeric' })}. Distances calculées à partir des étapes, récupérations comprises.`,
        ),
        recent > 10 && big > recent * 1.5
          ? h(
              'p.small.t-or',
              `Le pic est à ${big} km par semaine, pour ${Math.round(recent)} km courus en moyenne ces quatre dernières semaines.`,
            )
          : null,
        h(
          'div',
          wk.map(w => h('div.hb.n.small', h('span', short(w.monday)), h('i', { w: (w.km / mx) * 100 + '%' }), h('span', w.km + ' km'))),
        ),
        r.bad.length
          ? h(
              'div',
              h('p.t-or', h('b', `${r.bad.length} passage${r.bad.length > 1 ? 's' : ''} non compris`)),
              h(
                'ul.small.muted',
                r.bad.slice(0, 12).map(b => h('li', `${b.date ? short(b.date) + ' : ' : ''}${b.text.slice(0, 120)}`)),
              ),
              h('p.small', 'Le reste sera importé. Corrige le texte puis relance la lecture, ou complète les séances ensuite.'),
            )
          : null,
        r.notes.length
          ? h('p.small.muted', `Récupération non précisée pour ${new Set(r.notes.map(x => x.date)).size} séance(s) : réglée sur 1 min 30.`)
          : null,
        h(
          'details.more',
          h('summary', 'Voir les séances'),
          h(
            'div.pv',
            r.workouts.map(w =>
              h('div', h('b.n', short(w.date)), ' ', h('b', w.title), h('p.small.muted', P.stepLines(w.steps).join(' ; '))),
            ),
          ),
        ),
        F('Nom du plan', name),
        h('div.two', F('Objectif', goal), F('Temps visé', tgt, 'Facultatif')),
        h('div.two', F('Date de la course', rd, 'Facultatif'), F('Décaler (semaines)', shift, '0 pour garder les dates')),
        h(
          'button.btn.main.wide',
          {
            type: 'button',
            onclick: act(async () => {
              const s = (parseInt(shift.value) || 0) * 7,
                mv = d => addDays(d, s),
                ws = r.workouts.map(w => ({ ...w, date: mv(w.date), kind: rd.value && w.date === rd.value ? 'C' : w.kind })),
                T = tgt.value ? pTime(tgt.value) : null;
              if (tgt.value && !T) throw new Error('Écris le temps visé comme 45:00 ou 1:15:57.');
              const b = bestRef();
              await api('plans', {
                workouts: ws,
                meta: {
                  name: name.value.trim() || 'Plan importé',
                  goal: goal.value,
                  raceDate: rd.value ? mv(rd.value) : null,
                  target: T,
                  paces: r.paces || I.planPaces(ws, bp),
                  weeks: wk.map(w => ({ ...w, monday: mv(w.monday) })),
                  refText:
                    r.refText ||
                    (b && !S.plan?.paces ? `ton ${b.name.replace('Half marathon', 'semi')} en ${fTime(b.sec)}` : S.plan?.refText || null),
                  imported: true,
                },
              });
              d.close();
              openW.clear();
              await load();
              go('plan');
              toast('Ton plan est importé.');
            }, 'Import…'),
          },
          'Importer ce plan',
        ),
      ),
    );
    out.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };
  file.onchange = async () => {
    const f = file.files[0];
    if (!f) return;
    if (f.size > 3e6) {
      err.textContent = 'Ce fichier est trop volumineux.';
      return;
    }
    ta.value = await f.text();
    file.value = '';
    read();
  };
  const who = () => {
    const wk = A.weekly(S.runs, t, 5).slice(0, 4),
      b = bestRef();
    return `\n\nMon profil : ${wk.length ? Math.round(wk.reduce((x, w) => x + w.km, 0) / 4) : '?'} km par semaine en moyenne${b ? `, record ${b.name.replace('Half marathon', 'semi')} en ${fTime(b.sec)}` : ''}${ctx.lthr ? `, FC au seuil ${ctx.lthr} bpm` : ''}. Nous sommes le ${t}.\nMon objectif : [complète ici]`;
  };
  const d = sheet(
    'Importer un plan',
    h(
      'div.stack',
      h('button.btn.main.wide', { onclick: () => file.click() }, icon('up'), 'Choisir un fichier'),
      file,
      h('p.small.muted', 'Fichier Foulée, texte, CSV ou ancienne appli HTML. Tu peux aussi coller ton plan :'),
      h('label.f', 'Texte du plan', ta),
      F('Début de la semaine 1', start, 'Utile seulement si ton plan dit « Semaine 1, mardi » sans date.'),
      err,
      h('button.btn.wide', { onclick: read }, 'Lire ce texte'),
      out,
      h(
        'details.more',
        h('summary', 'Ton plan est en PDF, en photo ou chez une IA ?'),
        h(
          'div.stack',
          h('p.small.muted', 'Copie cette consigne et donne-la à une IA avec ton plan. Elle te rendra un texte à coller ici.'),
          h(
            'button.btn',
            {
              onclick: act(async () => {
                await navigator.clipboard.writeText(I.PROMPT + who());
                toast('Consigne copiée.');
              }),
            },
            'Copier la consigne',
          ),
        ),
      ),
      S.plan ? h('p.small.muted', `« ${S.plan.name} » restera disponible dans tes autres plans.`) : null,
    ),
  );
}

/* ---------- Fenêtres ---------- */
const DIST = { 5000: '5 km', 10000: '10 km', 15000: '15 km', 21097.5: 'Semi-marathon', 42195: 'Marathon' };
function planForm() {
  const t = today(),
    wk = A.weekly(S.runs, t, 5).slice(0, 4),
    avg = Math.round(wk.reduce((x, w) => x + w.km, 0) / 4 / 5) * 5,
    best = bestRef();
  const goal = opt('goal', Object.fromEntries(Object.entries(P.GOALS).map(([k, v]) => [k, v.label]))),
    N = (name, a = {}) => h('input', { name, autocomplete: 'off', ...a });
  goal.value = '10k';
  const rd = opt('refm', DIST);
  rd.value = String(best?.m || 10000);
  const days = opt('days', { 3: '3 jours', 4: '4 jours', 5: '5 jours', 6: '6 jours', 7: '7 jours' });
  days.value = '4';
  const ld = opt('long', Object.fromEntries(J.map((_, i) => [i, cap(fDate(addDays('2026-12-28', i), { weekday: 'long' }))])));
  ld.value = '6';
  const rk = F('Distance du trail (km)', N('rkm', { type: 'number', min: 5, max: 200, value: 25 })),
    tg = F(
      'Temps visé',
      N('target', { inputmode: 'text', placeholder: '1:45:00' }),
      'Facultatif. Sinon, je prends ce que ton niveau permet.',
    ),
    race = h(
      'div.two',
      F('Date de la course', N('date', { type: 'date', min: addDays(t, 14) })),
      F('Nom', N('name', { maxlength: 60, placeholder: 'Facultatif' })),
    ),
    prev = h('div'),
    err = h('p.err', { role: 'alert' });
  let made;
  const km = N('km', { type: 'number', min: 10, max: 200, value: avg || 30 }),
    peak = N('peak', { type: 'number', min: 10, max: 220, placeholder: 'Auto' });
  const show = () => {
    race.hidden = goal.value === 'forme';
    rk.hidden = goal.value !== 'trail';
    tg.hidden = goal.value === 'forme' || goal.value === 'trail';
  };
  const f = h(
    'form.stack',
    {
      novalidate: true,
      oninput: () => {
        show();
        made = null;
        prev.replaceChildren();
        err.textContent = '';
      },
      onsubmit: e => {
        e.preventDefault();
        err.textContent = '';
        const v = Object.fromEntries(new FormData(f)),
          sec = pTime(v.ref),
          target = tg.hidden || !v.target ? null : pTime(v.target);
        try {
          if (!sec) throw new Error('Indique ton chrono de référence, par exemple 48:30 ou 1:45:00.');
          if (v.target && !tg.hidden && !target) throw new Error('Écris le temps visé comme 45:00 ou 1:45:00.');
          if (!(+v.km >= 10 && +v.km <= 200)) throw new Error('Indique ton volume actuel, entre 10 et 200 km par semaine.');
          const g = P.generate({
            goal: v.goal,
            name: v.name?.trim(),
            start: t,
            raceDate: race.hidden ? null : v.date,
            raceKm: +v.rkm,
            target,
            ref: { m: +v.refm, sec },
            days: +v.days,
            longDay: +v.long,
            km: +v.km,
            peak: +v.peak || null,
            lthr: ctx.lthr,
          });
          made = {
            workouts: g.workouts,
            meta: {
              name: v.name?.trim() || P.GOALS[v.goal].label,
              goal: v.goal,
              raceDate: race.hidden ? null : v.date,
              target: g.target,
              paces: g.paces,
              race: g.race,
              weeks: g.weeks,
              refText: `ton ${DIST[v.refm]} en ${fTime(sec)}`,
            },
          };
          const mx = Math.max(...g.weeks.map(w => w.km));
          prev.replaceChildren(
            h(
              'div.box.stack',
              h('h3', `${g.weeks.length} semaines, ${g.workouts.length} séances`),
              g.warnings.map(w => h('p.small.t-or', w)),
              h(
                'div',
                g.weeks.map(w =>
                  h(
                    'div.hb.n.small',
                    h('span', short(w.monday)),
                    h('i', { w: (w.km / mx) * 100 + '%', title: w.phase }),
                    h('span', w.km + ' km'),
                  ),
                ),
              ),
              h(
                'button.btn.main.wide',
                {
                  type: 'button',
                  onclick: act(async () => {
                    await api('plans', made);
                    d.close();
                    openW.clear();
                    await load();
                    go('plan');
                    toast('Ton plan est prêt.');
                  }, 'Enregistrement…'),
                },
                'Utiliser ce plan',
              ),
            ),
          );
          prev.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        } catch (x) {
          err.textContent = x.message;
        }
      },
    },
    F('Objectif', goal),
    race,
    rk,
    tg,
    h('div.two', F('Chrono de référence', rd), F('En combien ?', N('ref', { placeholder: '48:30', value: best ? fTime(best.sec) : '' }))),
    h(
      'p.small.muted',
      best
        ? `Repris de ton record COROS du ${fDate(best.date, { day: 'numeric', month: 'long', year: 'numeric' })}. Corrige-le si ta forme a changé.`
        : 'Une course ou un test récent. Toutes tes allures en dépendent.',
    ),
    h('div.two', F('Jours de course', days), F('Sortie longue', ld)),
    h(
      'div.two',
      F('Volume actuel (km/sem.)', km, avg ? `Ta moyenne récente : ${avg} km` : null),
      F('Volume maximal', peak, 'Auto : 25 % de plus'),
    ),
    err,
    h('button.btn.main.wide', 'Voir le plan'),
    prev,
  );
  show();
  const d = sheet('Créer un plan', S.plan ? h('p.muted.small', `« ${S.plan.name} » restera disponible dans tes autres plans.`) : null, f);
}
function editForm(w, day) {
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
      await api(nw ? 'workouts' : 'workouts/save', { workout: x });
      d.close();
      await quiet();
      toast(msg);
    };
  const txt = h('textarea', {
    rows: 3,
    placeholder: 'Facultatif : 3 km échauffement + 6 x 800 m à 3:15 récup 75 s + 2 km retour au calme',
  });
  const rs = w?.steps.filter(s => s.rep && s.rep > 1) || [],
    reps = rs.map(s => h('input', { type: 'number', min: 1, max: 20, value: s.rep })),
    isEasy = nw || (w.steps.length === 1 && w.steps[0].t === 'easy');
  const d = sheet(
    nw ? 'Ajouter une séance' : 'Modifier la séance',
    h(
      'form.stack',
      {
        onsubmit: act(async e => {
          e.preventDefault();
          let steps = nw ? ez() : structuredClone(w.steps),
            i = 0,
            kind = w?.kind || 'E';
          if (isEasy && !nw) steps[0].m = Math.round(+km.value * 1000);
          steps.forEach(s => {
            if (s.rep && s.rep > 1) s.rep = Math.max(1, Math.min(20, +reps[i++].value));
          });
          if (txt.value.trim()) {
            const b = I.build(date.value, title.value, txt.value, { today: today(), ePace: ctx.ePace, paces: basePaces() });
            if (!b.w || b.bad.length) throw new Error(`Étape non comprise : ${b.bad[0] || txt.value}`);
            steps = b.w.steps;
            if (w?.kind !== 'C') kind = b.w.kind;
          }
          const T = P.totals(steps, ctx.ePace);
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
      F(nw ? 'Étapes' : 'Réécrire les étapes', txt),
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
                onclick: act(async () => {
                  if (!confirm('Supprimer cette séance ?')) return;
                  await api('workouts/delete', { id: w.id });
                  d.close();
                  await quiet();
                }),
              },
              'Supprimer',
            ),
          ),
      w?.watch
        ? h('p.small.muted', "La copie déjà envoyée dans COROS ne change pas toute seule. Renvoie la séance après l'avoir modifiée.")
        : null,
    ),
  );
}
function connectForm() {
  const c = h('input', { type: 'checkbox' });
  sheet(
    'Relier ton compte COROS',
    h(
      'div.stack',
      h('p', 'Foulée va lire et enregistrer :'),
      h(
        'ul.dots',
        [
          'Tes sorties de course : date, distance, durée, fréquence cardiaque et tours',
          'Ta forme : VO2max, seuil, charge, récupération et records',
          'Tes nuits : VFC, durée de sommeil et fréquence cardiaque de repos',
        ].map(x => h('li', x)),
      ),
      h('p', "Foulée n'enregistre pas tes positions GPS. Elle écrit dans ton calendrier COROS seulement quand tu appuies sur « Envoyer »."),
      h(
        'p.small.muted',
        'Tu te connectes sur le site de COROS. Foulée ne voit jamais ton mot de passe COROS. Tu peux tout déconnecter et effacer dans les réglages.',
      ),
      h('label.check', c, "J'accepte que Foulée enregistre ces données, dont des données de santé, pour suivre mon entraînement."),
      h(
        'button.btn.main.wide',
        {
          onclick: act(async () => {
            if (!c.checked) throw new Error('Coche la case pour continuer.');
            location.href = (await api('coros/connect', { consent: true })).url;
          }, 'Ouverture de COROS…'),
        },
        'Continuer vers COROS',
      ),
    ),
  );
}
const picker = () => {
  const i = h('input', {
    type: 'file',
    accept: '.fit,.zip',
    multiple: true,
    hidden: true,
    onchange: async () => {
      toast('Lecture des fichiers…');
      const runs = [],
        bad = [];
      for (const f of i.files) {
        try {
          for (const b of await readFiles(f))
            try {
              runs.push(parseFit(b));
            } catch (e) {
              bad.push(e.message);
            }
        } catch (e) {
          bad.push(e.message);
        }
      }
      try {
        let n = 0;
        for (let k = 0; k < runs.length; k += 40) n += (await api('import', { runs: runs.slice(k, k + 40) })).added;
        if (runs.length) await quiet();
        toast(
          runs.length
            ? `${n} sortie${n > 1 ? 's' : ''} ajoutée${n > 1 ? 's' : ''}${runs.length - n ? `, ${runs.length - n} déjà présente(s)` : ''}${bad.length ? `, ${bad.length} fichier(s) ignoré(s)` : ''}.`
            : bad[0] || 'Aucune activité trouvée.',
        );
      } catch (e) {
        toast(e.message);
      }
      i.value = '';
    },
  });
  return i;
};
function sourceCard() {
  const i = picker();
  return h(
    'div.stack',
    S.coros
      ? null
      : h(
          'div.stack',
          h('h3', 'Tu as une COROS'),
          h('p.muted', 'Tes sorties arrivent toutes seules et tes séances partent sur la montre.'),
          h('button.btn.main', { onclick: connectForm }, 'Relier COROS'),
        ),
    h('h3', S.coros ? 'Importer un fichier' : 'Tu as une Garmin ou une autre montre'),
    h(
      'p.muted',
      "Sur le site Garmin Connect, ouvre une activité, puis choisis d'exporter le fichier d'origine. Importe ici le .zip ou le .fit obtenu.",
    ),
    h('button.btn', { onclick: () => i.click() }, 'Importer des activités'),
    i,
  );
}
let syncing = false;
async function sync(force) {
  if (syncing || !S.coros) return;
  if (!force && Date.now() / 1000 - S.coros.synced < 3600) return laps().then(autoPush);
  syncing = true;
  try {
    await api('coros/sync', { today: today() });
    await quiet();
  } catch (e) {
    await load().catch(() => {});
    render();
    if (force) throw e;
    return;
  } finally {
    syncing = false;
  }
  if (force) toast('Tes sorties sont à jour.');
  laps().then(autoPush);
}
async function laps() {
  if (syncing) return;
  const need = S.runs.some(r => r.source === 'coros' && !r.laps && r.date >= addDays(today(), -90));
  if (!need) return;
  syncing = true;
  try {
    for (let i = 0; i < 12; i++) {
      const r = await api('coros/laps', { today: today() });
      if (!r.more) break;
    }
    if (!$('dialog')) await quiet();
  } catch {
  } finally {
    syncing = false;
  }
}

/* Envoi automatique, seulement si la personne l'a activé. Une séance déplacée n'est pas renvoyée seule : l'ancienne copie resterait dans COROS. */
let pushing = false;
async function autoPush() {
  const n = S.user?.profile.autopush;
  if (!n || pushing || !S.coros || S.coros.error) return;
  pushing = true;
  let k = 0;
  try {
    for (const w of toSend(n)
      .filter(w => !w.watch || w.watch.date === w.date)
      .slice(0, 14)) {
      await api('coros/push', { id: w.id, today: today() });
      k++;
    }
  } catch (e) {
    toast(e.message);
  } finally {
    pushing = false;
  }
  if (k && !$('dialog')) {
    await quiet();
    toast(`${k} séance${k > 1 ? 's envoyées' : ' envoyée'} dans COROS.`);
  }
}

/* ---------- Séances ---------- */
function vRuns() {
  if (!S.runs.length) return [h('div.head', h('h1', 'Tes séances')), panel('Relie tes sorties', null, '', sourceCard())];
  const t = today(),
    from = addDays(t, -S.span),
    by = {};
  S.runs.filter(r => r.date >= from).forEach(r => (by[r.date] ||= []).push(r));
  const D = Object.keys(by).sort().reverse(),
    link = {};
  S.workouts.forEach(w => {
    if (M[w.id]) link[M[w.id].date] = w;
  });
  const pts = S.workouts.filter(w => M[w.id] && w.date >= from).map(w => ({ w, e: ev(w) })),
    avg = k => {
      const v = pts.map(p => p.e.C.find(c => c.k === k)?.v).filter(x => x != null);
      return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null;
    };
  return [
    h(
      'div.head',
      h(
        'div',
        h('h1', 'Tes séances'),
        h(
          'p.muted',
          `${D.length} jours courus, ${fKm(
            Math.round(
              Object.values(by)
                .flat()
                .reduce((x, r) => x + r.km, 0),
            ),
          )}`,
        ),
      ),
      h(
        'div.seg',
        { role: 'group', 'aria-label': 'Période' },
        [
          [30, '30 j'],
          [90, '90 j'],
          [365, '1 an'],
        ].map(([n, l]) =>
          h(
            'button',
            {
              type: 'button',
              'aria-pressed': String(S.span === n),
              onclick: () => {
                S.span = n;
                render();
              },
            },
            l,
          ),
        ),
      ),
    ),
    pts.length
      ? h(
          'div.grid',
          panel(
            'Note de tes séances',
            { tout: 'Note globale', allure: "Selon l'allure", fc: 'Selon la FC', distance: 'Selon la distance' }[ctx.crit],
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
        : h('p.note', 'Importe ou crée un plan pour noter tes séances.'),
    h(
      'section.panel.top',
      h(
        'div.list.runs',
        D.map(d => {
          const a = A.dayTotal(by[d]),
            w = link[d],
            e = w && ev(w);
          return h(
            'button.day',
            { type: 'button', onclick: () => open(w ? w.date : d) },
            h('span.d', J[dow(d)], h('small', short(d))),
            h('i', { cls: 'b-' + (w ? KC[w.kind] : 'dim') }),
            h(
              'span.k',
              w ? w.title : by[d][0].name,
              h(
                'small.muted.n',
                `${fKm(a.km)}, ${fPace(a.pace)} /km${a.adjusted && Math.abs(a.gap - a.pace) >= 3 ? ` (${fPace(a.gap)} à plat)` : ''}${a.hr ? `, ${a.hr} bpm` : ''}${a.up >= 30 ? `, D+ ${a.up} m` : ''}`,
              ),
            ),
            e ? h('span', { class: 'pill n ' + DELTA[e.tone] }, e.v) : null,
          );
        }),
      ),
    ),
  ];
}

/* ---------- Progrès ---------- */
function heat(cls) {
  const t = today(),
    m = monday(t),
    n = matchMedia('(min-width:900px)').matches ? 40 : 22,
    by = {};
  S.runs.forEach(r => {
    by[r.date] = (by[r.date] || 0) + r.km;
  });
  const lv = k => (!k ? 0 : k < 8 ? 1 : k < 14 ? 2 : k < 22 ? 3 : 4),
    read = h('p.small.muted.n', 'Touche un jour pour le lire.');
  return panel(
    'Régularité',
    `Kilomètres par jour sur ${n} semaines`,
    cls,
    h(
      'div.heat',
      {
        onclick: e => {
          const d = e.target.dataset?.d;
          if (d) read.textContent = `${cap(fDate(d))} : ${by[d] ? fKm(by[d]) : 'repos'}`;
        },
        onpointerover: e => {
          const d = e.target.dataset?.d;
          if (d) read.textContent = `${cap(fDate(d))} : ${by[d] ? fKm(by[d]) : 'repos'}`;
        },
      },
      Array.from({ length: n }, (_, i) =>
        h(
          'div',
          Array.from({ length: 7 }, (_, k) => {
            const d = addDays(m, (i - n + 1) * 7 + k);
            return h('i', { cls: d > t ? 'off' : 'h' + lv(by[d]), 'data-d': d > t ? null : d });
          }),
        ),
      ),
    ),
    h(
      'div.row.between',
      read,
      h(
        'span.small.muted.hk',
        '0',
        [0, 1, 2, 3, 4].map(i => h('i', { cls: 'h' + i })),
        '22 km+',
      ),
    ),
  );
}
function vProg() {
  const t = today(),
    c = S.user.profile.coros;
  if (!S.runs.length) return [h('div.head', h('h1', 'Tes progrès')), panel('Relie tes sorties', null, '', sourceCard())];
  const out = [volume(26, 'c12')];
  const fi = A.fitness(S.runs, t, ctx.lthr, 120);
  if (fi.length > 14) {
    const L = fi.at(-1),
      bal = L.fit - L.fat;
    out.push(
      panel(
        'Forme et fatigue',
        bal > L.fit * 0.1 ? 'Tu es frais' : bal > -L.fit * 0.2 ? 'Tu es en équilibre' : 'Tu accumules de la fatigue',
        'c8',
        {
          head: legend([
            ['Forme, 42 jours', 'cy'],
            ['Fatigue, 7 jours', 'or', 'ln'],
          ]),
        },
        lines({
          label: 'Forme et fatigue',
          xs: fi.map(p => short(p.date)),
          zero: true,
          fmt: v => v,
          series: [
            { color: 'cy', v: fi.map(p => p.fit), fill: true },
            { color: 'or', v: fi.map(p => p.fat) },
          ],
          tip: i => [short(fi[i].date), `Forme ${nf(fi[i].fit)}`, `Fatigue ${nf(fi[i].fat)}`],
        }),
        h('p.small.muted', 'Calcul de Foulée à partir de la durée et de la FC de tes courses. Il ignore tes autres sports.'),
      ),
    );
  }
  out.push(intensity(28, 'c4'));
  if (ctx.lthr) {
    const lo = ctx.lthr * 0.7,
      hi = ctx.lthr * 0.88,
      tgt = Math.round(ctx.lthr * 0.81),
      rh = Object.values(S.daily)
        .map(d => d.rhr)
        .filter(Boolean),
      rest = rh.length ? Math.min(...rh) : 50,
      by = {};
    A.paceAtHr(S.runs, tgt, rest, lo, hi).forEach(p => (by[monday(p.date)] ||= []).push(p.v));
    const pts = Object.entries(by)
      .sort()
      .map(([date, v]) => ({ date, v: v.sort((a, b) => a - b)[v.length >> 1] }))
      .slice(-26);
    if (pts.length >= 3)
      out.push(
        panel(
          `Ton allure à ${tgt} bpm`,
          'Plus la courbe monte, plus tu vas vite pour le même effort',
          'c6',
          lines({
            label: `Allure à ${tgt} bpm`,
            xs: pts.map(p => short(p.date)),
            invert: true,
            fmt: fPace,
            series: [{ color: 'gr', v: pts.map(p => p.v), fill: false, dots: true }],
            tip: i => [`${fPace(pts[i].v)} /km`, `Semaine du ${short(pts[i].date)}`],
          }),
          h('p.small.muted', 'Estimation tirée de tes sorties faciles. La chaleur et le terrain la font varier.'),
          table(['Semaine du', 'Allure'], pts.map(p => [short(p.date), fPace(p.v)]).reverse()),
        ),
      );
  }
  const hv = Object.keys(S.daily)
    .filter(d => S.daily[d].hrv)
    .sort()
    .slice(-42)
    .map(d => ({ date: d, ...S.daily[d] }));
  if (hv.length >= 3)
    out.push(
      panel(
        'VFC nocturne',
        'Variabilité cardiaque et ta plage normale',
        'c6',
        {
          head: legend([
            ['VFC', 'vi', 'ln'],
            ['Plage normale', 'band'],
          ]),
        },
        lines({
          label: 'VFC nocturne',
          xs: hv.map(p => short(p.date)),
          fmt: v => v,
          band: hv.every(p => p.hrvLow) ? { lo: hv.map(p => p.hrvLow), hi: hv.map(p => p.hrvHigh) } : null,
          series: [{ color: 'vi', v: hv.map(p => p.hrv), dots: true }],
          tip: i => [`${hv[i].hrv} ms`, short(hv[i].date), ...(hv[i].hrvLow ? [`normale ${hv[i].hrvLow} à ${hv[i].hrvHigh}`] : [])],
        }),
        table(['Nuit', 'VFC'], hv.map(p => [short(p.date), p.hrv + ' ms']).reverse()),
      ),
    );
  const g = (S.plan && RACES[S.plan.goal]) || RACES['10k'],
    pr = Object.keys(S.daily)
      .filter(d => S.daily[d][g[0]])
      .sort()
      .map(d => ({ date: d, v: S.daily[d][g[0]] }));
  if (pr.length >= 3)
    out.push(
      panel(
        `Prévision ${g[1]}`,
        'Estimation COROS au fil des jours',
        'c6',
        lines({
          label: 'Prévision de course',
          xs: pr.map(p => short(p.date)),
          invert: true,
          fmt: fTime,
          goal: S.plan?.target,
          series: [{ color: 'cy', v: pr.map(p => p.v), dots: true }],
          tip: i => [fTime(pr[i].v), short(pr[i].date)],
        }),
      ),
    );
  out.push(heat('c12'), goalPanel('c6'));
  if (c?.prs?.length)
    out.push(
      panel(
        'Tes records',
        'Enregistrés par COROS',
        'c6',
        h(
          'table.n',
          h(
            'tbody',
            c.prs.map(p =>
              h(
                'tr',
                h('th', { scope: 'row' }, p.name.replace('Half marathon', 'Semi-marathon')),
                h('td', fDate(p.date, { month: 'short', year: 'numeric' })),
                h('td', h('b', fTime(p.sec))),
              ),
            ),
          ),
        ),
      ),
    );
  return [
    h(
      'div.head',
      h('h1', 'Tes progrès'),
      h(
        'button.btn',
        {
          onclick: act(async () => {
            await navigator.clipboard.writeText(brief());
            toast('Résumé copié. Colle-le dans Claude ou une autre IA.');
          }),
        },
        'Copier un résumé pour une IA',
      ),
    ),
    h('div.grid', out),
  ];
}
function brief() {
  const t = today();
  return [
    `Je prépare : ${S.plan?.name || 'pas de plan'}${S.plan?.raceDate ? ` le ${S.plan.raceDate}, objectif ${S.plan.target ? fTime(S.plan.target) : 'libre'}` : ''}. Nous sommes le ${t}. FC au seuil : ${ctx.lthr || 'inconnue'}.`,
    '',
    'Séances des 28 derniers jours :',
    ...S.workouts
      .filter(w => w.date <= t && w.date >= addDays(t, -27))
      .map(w => {
        const r = M[w.id];
        return `- ${w.date} prévu ${w.title} (${fKm(w.km)}) ; ${
          r
            ? `réalisé ${fKm(r.act.km)} à ${fPace(r.act.pace)}/km (équivalent plat ${fPace(r.act.gap)}), FC ${r.act.hr || '?'}, ${A.evaluate(
                w,
                r.act,
                ctx,
              )
                .C.map(c => `${c.name} ${c.v}/100`)
                .join(', ')}${w.rpe ? `, ressenti ${w.rpe}/10` : ''}${w.note ? `, note : ${w.note}` : ''}`
            : 'non courue'
        }`;
      }),
    '',
    'Toutes les sorties des 28 derniers jours :',
    ...S.runs.filter(r => r.date >= addDays(t, -27)).map(r => `- ${r.date} ${fKm(r.km)} en ${fTime(r.sec)}, FC ${r.hr || '?'}`),
    '',
    'À venir sur 14 jours :',
    ...S.workouts
      .filter(w => w.date > t && w.date <= addDays(t, 14))
      .map(w => `- ${w.date} ${w.title} : ${P.stepLines(w.steps).join(' ; ')}`),
    '',
    'Donne-moi ton avis sur ma forme et sur les prochaines séances.',
  ].join('\n');
}

/* ---------- Réglages ---------- */
function vSet() {
  const u = S.user,
    c = S.coros,
    name = h('input', { value: u.name, maxlength: 60, autocomplete: 'given-name' }),
    lt = h('input', {
      type: 'number',
      min: 90,
      max: 220,
      value: u.profile.lthr ?? '',
      placeholder: u.profile.coros?.lthr ? `${u.profile.coros.lthr} (COROS)` : 'Inconnue',
    }),
    people = h('div'),
    cr = opt('crit', { tout: 'Note globale', allure: 'Allure en équivalent plat', fc: 'Fréquence cardiaque', distance: 'Distance' }),
    ap = opt('ap', { 0: 'Non', 7: 'Les 7 prochains jours', 14: 'Les 14 prochains jours' });
  cr.value = ctx.crit;
  ap.value = String(u.profile.autopush || 0);
  const link = async (body, what) => {
    const { link } = await api('invite', body);
    sheet(
      what,
      h(
        'div.stack',
        h(
          'p',
          body.user
            ? 'Envoie ce lien à la personne. Il marche une fois, pendant 24 heures.'
            : 'Envoie ce lien à une personne. Il marche une fois, pendant 14 jours.',
        ),
        h('label.f', 'Lien', h('input', { value: link, readonly: true, onfocus: e => e.target.select() })),
        h(
          'button.btn.main.wide',
          {
            onclick: act(async () => {
              if (navigator.share) await navigator.share({ url: link }).catch(() => {});
              else {
                await navigator.clipboard.writeText(link);
                toast('Lien copié.');
              }
            }),
          },
          navigator.share ? 'Partager le lien' : 'Copier le lien',
        ),
      ),
    );
  };
  const crowd = async () => {
    const r = await api('people');
    people.replaceChildren(
      ...r.people.map(p =>
        h(
          'div.row.between',
          h('span', p.name, h('span.small.muted', ' ' + p.email)),
          p.email === u.email
            ? h('span.muted.small', 'toi')
            : h(
                'span',
                h('button.link', { onclick: act(() => link({ user: p.id }, 'Nouveau mot de passe')) }, 'Mot de passe oublié'),
                h(
                  'button.link.danger',
                  {
                    onclick: act(async () => {
                      if (confirm(`Supprimer le compte de ${p.name} et toutes ses données ?`)) {
                        await api('people/remove', { id: p.id });
                        await crowd();
                      }
                    }),
                  },
                  'Supprimer',
                ),
              ),
        ),
      ),
    );
  };
  if (u.admin) crowd().catch(() => {});
  return [
    h('div.head', h('h1', 'Réglages')),
    h(
      'div.grid',
      panel(
        'Tes sorties',
        null,
        'c6',
        c
          ? h(
              'div.stack',
              h(
                'p',
                h('b', c.error ? 'COROS : à vérifier' : 'COROS est relié'),
                h(
                  'span.muted.small',
                  ' ' +
                    (c.synced
                      ? `Mis à jour ${new Date(c.synced * 1000).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}`
                      : 'Première synchronisation à venir'),
                ),
              ),
              h(
                'div.row',
                h('button.btn', { onclick: act(() => sync(true), 'Synchronisation…') }, 'Synchroniser'),
                h(
                  'button.link.danger',
                  {
                    onclick: () => {
                      const e = h('input', { type: 'checkbox' });
                      const d = sheet(
                        'Déconnecter COROS',
                        h(
                          'div.stack',
                          h('p', "Foulée n'aura plus accès à ton compte COROS."),
                          h('label.check', e, 'Effacer aussi les sorties et données COROS déjà enregistrées ici'),
                          h(
                            'button.btn.danger.wide',
                            {
                              onclick: act(async () => {
                                await api('coros/disconnect', { erase: e.checked });
                                d.close();
                                await quiet();
                              }),
                            },
                            'Déconnecter',
                          ),
                        ),
                      );
                    },
                  },
                  'Déconnecter',
                ),
              ),
            )
          : null,
        sourceCard(),
      ),
      panel(
        'Ton profil',
        null,
        'c6',
        h(
          'form.stack',
          {
            onsubmit: act(async e => {
              e.preventDefault();
              await api('profile', { name: name.value, lthr: lt.value });
              await api('prefs', { crit: cr.value, autopush: +ap.value });
              await load();
              toast('Profil enregistré.');
            }),
          },
          F('Prénom', name),
          F('FC au seuil (bpm)', lt, 'Celle que tu tiens environ une heure à fond. Laisse vide pour utiliser celle de COROS.'),
          F('Noter mes séances selon', cr),
          c ? F('Envoyer mes séances à COROS automatiquement', ap, "À l'ouverture de l'appli.") : null,
          h('button.btn.main', 'Enregistrer'),
        ),
      ),
      u.admin
        ? panel(
            'Ton groupe',
            null,
            'c6',
            h(
              'div.stack',
              people,
              h('button.btn', { onclick: act(() => link({}, "Inviter quelqu'un")) }, "Inviter quelqu'un"),
              h('p.small.muted', "Tu vois les noms et adresses du groupe dans l'appli, jamais les entraînements."),
            ),
          )
        : null,
      panel(
        'Tes données',
        null,
        'c6',
        h(
          'div.stack',
          h(
            'div.row',
            h('a.btn', { href: '/api/export', download: '' }, 'Télécharger mes données'),
            h('button.link', { onclick: privacy }, 'Confidentialité'),
          ),
          h(
            'div.row',
            h(
              'button.btn',
              {
                onclick: act(async () => {
                  await api('logout', {});
                  S.user = null;
                  location.hash = '';
                  gate();
                }),
              },
              'Se déconnecter',
            ),
            h('button.link.danger', { onclick: delAccount }, 'Supprimer mon compte'),
          ),
        ),
      ),
    ),
  ];
}
const privacy = () =>
  sheet(
    'Confidentialité',
    h(
      'div.stack',
      [
        'Foulée enregistre ton prénom, ton adresse e-mail, tes sorties, ton plan, ton ressenti et, si tu relies COROS, tes données de forme, de sommeil et de fréquence cardiaque.',
        "Ces données servent uniquement à afficher et adapter ton entraînement. Elles ne sont ni vendues, ni partagées, ni utilisées pour de la publicité. Il n'y a aucun outil de mesure d'audience.",
        "Les autres membres du groupe ne les voient pas. La personne qui héberge Foulée gère le serveur, chez Cloudflare, et peut techniquement accéder à la base de données. L'accès à ton compte COROS y est enregistré chiffré.",
        'Tes positions GPS ne sont pas enregistrées.',
        "Tes données restent tant que ton compte existe. Tu peux les télécharger, retirer ton accord en déconnectant COROS, ou tout supprimer dans les réglages. Pour toute question, écris à la personne qui t'a invité. Tu peux aussi saisir la CNIL.",
        "Les conseils de Foulée sont des repères d'entraînement, pas un avis médical.",
      ].map(x => h('p', x)),
    ),
  );
function delAccount() {
  const p = h('input', { type: 'password', autocomplete: 'current-password' });
  const d = sheet(
    'Supprimer ton compte',
    h(
      'form.stack',
      {
        onsubmit: act(async e => {
          e.preventDefault();
          await api('account/delete', { key: await derive_(S.user.email, p.value) });
          d.close();
          S.user = null;
          gate();
          toast('Ton compte et tes données sont supprimés.');
        }),
      },
      h('p', 'Ton compte, tes sorties et tes plans seront effacés définitivement.'),
      F('Mot de passe', p),
      h('button.btn.danger.wide', 'Supprimer définitivement'),
    ),
  );
}

/* ---------- Connexion ---------- */
async function derive_(email, pw) {
  const e = new TextEncoder(),
    k = await crypto.subtle.importKey('raw', e.encode(pw), 'PBKDF2', false, ['deriveBits']),
    b = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt: e.encode('foulee:' + email.trim().toLowerCase()), iterations: 600000 },
      k,
      256,
    );
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}
async function gate(mode, info) {
  info ||= await api('session');
  const m = location.hash.match(/^#(invitation|reset)=([\w-]+)/);
  mode ||= m ? (m[1] === 'reset' ? 'reset' : 'new') : info.first ? 'new' : 'in';
  const N = (n, a) => h('input', { name: n, required: true, ...a }),
    err = h('p.err', { role: 'alert' }),
    first = info.first,
    code = m?.[2];
  const f = h(
    'form.stack.panel',
    {
      onsubmit: async e => {
        e.preventDefault();
        err.textContent = '';
        const b = f.querySelector('button'),
          v = Object.fromEntries(new FormData(f));
        try {
          if (mode !== 'in' && v.pw.length < 10) throw new Error('Choisis un mot de passe de 10 caractères minimum.');
          if (mode === 'new' && !v.ok) throw new Error('Coche la case pour continuer.');
          b.disabled = true;
          await api(mode === 'new' ? 'signup' : mode === 'reset' ? 'reset' : 'login', {
            email: v.email,
            name: v.name,
            code: code || v.code,
            consent: !!v.ok,
            key: await derive_(v.email, v.pw),
          });
          history.replaceState(null, '', '/');
          await start();
        } catch (x) {
          err.textContent = x.message;
          b.disabled = false;
        }
      },
    },
    first && !info.ready
      ? h('p.err', "Réglages manquants : ajoute SETUP_CODE et TOKEN_KEY (32 caractères minimum) dans les secrets de l'hébergement.")
      : null,
    mode === 'new' ? F('Prénom', N('name', { autocomplete: 'given-name', maxlength: 60 })) : null,
    F('Adresse e-mail', N('email', { type: 'email', autocomplete: 'username' })),
    F(
      mode === 'reset' ? 'Nouveau mot de passe' : 'Mot de passe',
      N('pw', { type: 'password', autocomplete: mode === 'in' ? 'current-password' : 'new-password' }),
      mode === 'in' ? null : '10 caractères minimum',
    ),
    mode === 'new' && !code ? F(first ? "Code d'installation" : "Code d'invitation", N('code', { autocomplete: 'off' })) : null,
    mode === 'new'
      ? h(
          'label.check',
          h('input', { type: 'checkbox', name: 'ok' }),
          h(
            'span',
            "J'accepte que mes données d'entraînement soient enregistrées pour faire fonctionner Foulée. ",
            h('button.link', { type: 'button', onclick: privacy }, 'Lire le détail'),
          ),
        )
      : null,
    err,
    h('button.btn.main.wide', mode === 'new' ? 'Créer mon compte' : mode === 'reset' ? 'Changer le mot de passe' : 'Se connecter'),
    mode === 'in'
      ? h('p.small.muted', "Mot de passe oublié ? Demande un nouveau lien à la personne qui t'a invité.")
      : !first
        ? h(
            'button.link',
            {
              type: 'button',
              onclick: () => {
                history.replaceState(null, '', '/');
                gate('in', info);
              },
            },
            "J'ai déjà un compte",
          )
        : null,
  );
  $('#app').replaceChildren(
    h(
      'div.gate',
      h(
        'header',
        logo(),
        h('h1', 'Foulée'),
        h(
          'p',
          first ? 'Crée le premier compte. Tu pourras ensuite inviter tes proches.' : 'Ton entraînement de course, du plan à la montre.',
        ),
      ),
      f,
    ),
  );
}

/* ---------- Navigation ---------- */
const logo = () =>
  h('span.logo', h('svg', { viewBox: '0 0 40 40', 'aria-hidden': 'true' }, h('path', { d: 'M9 28V22M16 28V14M23 28V18M30 28V10' })));
const V = {
  jour: ['Tableau de bord', 'day', vToday, 'Accueil'],
  plan: ['Plan', 'plan', vPlan],
  seances: ['Séances', 'runs', vRuns],
  progres: ['Progrès', 'prog', vProg],
  reglages: ['Réglages', 'set', vSet],
};
const cur = () => {
  const [k, d] = location.hash.slice(1).split('/');
  return k === 'seance' && /^\d{4}-\d\d-\d\d$/.test(d || '') ? { k, d } : { k: V[k] ? k : 'jour' };
};
let last = 'plan';
function go(k) {
  if (cur().k === k) {
    render();
    scrollTo(0, 0);
  } else location.hash = k;
}
function render() {
  if (!S.user) return;
  const { k, d } = cur(),
    at = k === 'seance' ? last : k;
  if (k !== 'seance') last = k === 'reglages' ? 'plan' : k;
  const c = S.coros,
    links = cls =>
      h(
        'nav',
        { class: cls, 'aria-label': 'Navigation' },
        Object.entries(V).map(([n, v]) =>
          h(
            'a',
            {
              href: '#' + n,
              'aria-current': n === at ? 'page' : null,
              onclick: () => {
                if (n === k) {
                  render();
                  scrollTo(0, 0);
                }
              },
            },
            icon(v[1]),
            h('span', cls === 'tabs' ? v[3] || v[0] : v[0]),
          ),
        ),
      );
  const live = c
    ? h(
        'button.live',
        { cls: c.error ? 'bad' : '', title: 'Synchroniser avec COROS', onclick: act(() => sync(true)) },
        h('i'),
        h(
          'span',
          c.error
            ? 'COROS à vérifier'
            : c.synced
              ? 'COROS ' +
                new Date(c.synced * 1000).toLocaleString(
                  'fr-FR',
                  diffDays(new Date(c.synced * 1000).toISOString().slice(0, 10), today())
                    ? { day: 'numeric', month: 'short' }
                    : { hour: '2-digit', minute: '2-digit' },
                )
              : 'COROS',
        ),
      )
    : h('a.live', { cls: 'bad', href: '#reglages' }, 'Relier COROS');
  let body;
  try {
    body = k === 'seance' ? vDay(d) : V[k][2]();
  } catch (e) {
    console.error(e);
    body = [h('div.alert', h('div', h('b', "Cette page n'a pas pu s'afficher"), h('p.small', String(e.message))))];
  }
  $('#app').replaceChildren(
    h('header.bar', h('div', h('a.brand', { href: '#jour' }, logo(), h('b', 'Foulée')), links('nav'), live)),
    h('main', k === 'seance' ? h('a.back', { href: '#' + last }, icon('l'), V[last][0]) : null, body),
    links('tabs'),
  );
  document.title = (k === 'seance' ? 'Séance' : V[k][0]) + ' · Foulée';
}
addEventListener('hashchange', () => {
  if (!S.user) return;
  document.querySelectorAll('dialog').forEach(d => d.close());
  render();
  scrollTo(0, 0);
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && S.user && !$('dialog')) {
    if (S.seen !== today()) {
      S.seen = today();
      render();
    }
    sync().catch(() => {});
  }
});
async function start() {
  const i = await api('session');
  if (!i.in) return gate(null, i);
  S.seen = today();
  await load();
  const m = location.hash.match(/^#coros=(.+)/);
  if (m) {
    history.replaceState(null, '', '/');
    const t = decodeURIComponent(m[1]);
    toast(t === 'ok' ? 'COROS est relié. Je récupère tes sorties…' : t);
  }
  render();
  sync(!!m && S.coros && !S.coros.synced).catch(e => toast(e.message));
}
start().catch(e => {
  $('#app').replaceChildren(h('p.boot', e.message));
});
