// Vélo, home trainer, natation et triathlon : séance prévue, évaluation, sortie libre, repères et tendances.
import * as P from '../lib/plan.js';
import * as K from '../lib/cross.js';
import { SPORTS } from '../lib/gym.js';
import { S, ctx, M, all, ev, setPref } from '../lib/state.js';
import { h, today, short, fTime, pTime, nf, act, icon, toast, save, seg, opt, sheet, F, table } from '../lib/ui.js';
import { lines, legend, ring } from '../lib/charts.js';
import { quiet, render, open } from '../lib/nav.js';
import { KIND } from '../lib/context.js';
import { workoutFit } from '../lib/workoutfit.js';
import { panel, tile, DELTA, KC, profile, stepsList, facts, sendBtn, watchNote } from './parts.js';
import { editForm } from './edit.js';
import { intensity } from './home.js';
import { skyLine } from './sky.js';
import { tracePanel } from './trace.js';
const { fKm, addDays, monday, diffDays } = P;

/* ---------- Séance prévue ---------- */
const file = (w, x) => `${w.date} ${w.title}.${x}`.replace(/[^\p{L}\d ._-]/gu, '').replace(/ +/g, ' ');
/* Fichiers pour les logiciels de home trainer et les compteurs. */
function fileSheet(w) {
  let own = null;
  try {
    own = +localStorage.getItem('ftp-ht') || null;
  } catch {}
  const f = h('input', { type: 'number', inputmode: 'numeric', min: 60, max: 600, value: own || ctx.ftp || '' }),
    soft = () => (+f.value >= 60 && +f.value <= 600 ? +f.value : undefined),
    go = (t, s, fn) => h('button.pick.big', { type: 'button', onclick: fn }, icon('up'), h('div', h('b', t), h('span.small.muted', s)));
  f.onchange = () => {
    try {
      localStorage.setItem('ftp-ht', f.value);
    } catch {}
  };
  sheet(
    'Envoyer vers un home trainer',
    h(
      'div.stack',
      F(
        'FTP réglée dans MyWhoosh, Zwift…',
        f,
        'Ces logiciels calculent en % de FTP. Avec la bonne valeur ici, ils te demanderont exactement les watts de Foulée.',
      ),
      h('h3', 'MyWhoosh'),
      h(
        'ol.steps',
        h(
          'li',
          h('p', 'Télécharge la séance.'),
          h(
            'button.btn.main',
            { type: 'button', onclick: () => save(file(w, 'zwo'), K.toZwo(w, ctx, soft()), 'application/xml') },
            icon('up'),
            'Fichier .zwo',
          ),
        ),
        h(
          'li',
          h('p', 'Ouvre le Workout Builder avec ton compte MyWhoosh et importe le fichier.'),
          h('a.btn', { href: 'https://workout.mywhoosh.com', target: '_blank', rel: 'noopener' }, 'Ouvrir le Workout Builder'),
        ),
        h(
          'li',
          h('p', 'Appuie sur « Export to MyWhoosh ». La séance arrive dans le dossier MyWorkout. Relance MyWhoosh s’il était ouvert.'),
        ),
      ),
      h(
        'details.more',
        h('summary', 'Zwift et autres'),
        h(
          'div.stack.top',
          h(
            'p.small.muted',
            'Zwift lit le même fichier .zwo : importe-le depuis un ordinateur, dans son dossier de séances, puis relance l’appli.',
          ),
          go('Fichier .mrc', 'La plupart des autres logiciels', () => save(file(w, 'mrc'), K.toMrc(w, ctx, soft()), 'text/plain')),
          go('Fichier .fit', 'Compteur ou montre Garmin, à copier par câble dans GARMIN/NewFiles', () =>
            save(file(w, 'fit'), workoutFit(w, Date.now(), ctx), 'application/octet-stream'),
          ),
        ),
      ),
    ),
  );
}
const buttons = (w, done) => [
  !w.skipped && !done ? sendBtn(w, 'main') : null,
  w.sport === 'velo' && !done && !w.skipped ? h('button.btn', { onclick: () => fileSheet(w) }, icon('up'), 'MyWhoosh, Zwift…') : null,
];
const swimNote = w =>
  w.sport === 'natation' && S.coros
    ? h('p.small.muted', 'COROS n’accepte pas les séances de natation d’une autre appli. Note les séries avant d’aller au bassin.')
    : null;
/* Carte d'accueil. */
export const crossHero = (w, d, extra) => {
  const r = ev(w);
  return h(
    'section.panel.hero',
    { cls: 'c7 k-' + KC[w.kind], 'data-day': d },
    h(
      'div.hero-t',
      h('div', h('p.lb', `Aujourd’hui, ${K.sportName(w).toLowerCase()}`), h('h1', w.title), w.why ? h('p.muted', w.why) : null),
      r ? ring(r.v, r.tone, 'md') : null,
    ),
    facts(w),
    r || w.ht || w.sport === 'natation' ? null : skyLine(d),
    profile(w),
    h(
      'div.row',
      h(
        'button.btn',
        { cls: r ? 'main' : '', onclick: x => open(w.date, x.currentTarget.closest('.panel'), w.id) },
        r ? "Voir l'évaluation" : 'Voir le détail',
      ),
      r ? null : buttons(w, r),
    ),
    r ? null : watchNote(w),
    extra,
  );
};
const CRIT = { tout: 'Globale', allure: 'Intensité', fc: 'FC', distance: 'Volume' };
function evalPanel(w, r) {
  const e = ev(w),
    opts = Object.fromEntries(Object.entries(CRIT).filter(([k]) => k === 'tout' || e.C.some(c => c.k === k)));
  return panel(
    'Évaluation',
    r.moved ? `Faite ${r.moved > 0 ? 'le lendemain' : 'la veille'}, rattachée à cette séance` : 'Prévu face au réalisé',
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
    w.sport === 'velo' && !ctx.ftp
      ? h(
          'div.row.me',
          h('p.small.muted', 'Règle ta FTP pour noter aussi la puissance.'),
          h('button.btn', { onclick: levelsForm }, 'Régler'),
        )
      : null,
  );
}
/* Chiffres d'une sortie. */
const numbers = a =>
  h(
    'table.n',
    h(
      'tbody',
      [
        ['Durée', fTime(a.sec)],
        a.km ? ['Distance', a.sport === 'natation' ? K.actSize(a) : fKm(a.km)] : null,
        a.km && a.sport === 'velo' && !a.ht ? ['Vitesse', nf((a.km / a.sec) * 3600, 1) + ' km/h'] : null,
        a.km && a.sport === 'natation' ? ['Allure, repos compris', K.f100(a.sec / a.km) + ' /100 m'] : null,
        a.up ? ['Dénivelé', `+${nf(a.up)} m`] : null,
        a.np ? ['Puissance normalisée', `${a.np} W${ctx.ftp ? `, ${Math.round((a.np / ctx.ftp) * 100)} % de ta FTP` : ''}`] : null,
        a.pw ? ['Puissance moyenne', a.pw + ' W'] : null,
        a.np && ctx.ftp ? ['Charge', `${Math.round((a.sec / 3600) * (a.np / ctx.ftp) ** 2 * 100)} TSS`] : null,
        a.hr ? ['Fréquence cardiaque', `${a.hr} bpm${a.hrmax ? `, max ${a.hrmax}` : ''}`] : null,
        a.cad ? ['Cadence', a.cad + ' tr/min'] : null,
        a.swolf ? ['SWOLF', a.swolf] : null,
      ]
        .filter(Boolean)
        .map(r => h('tr', h('th', { scope: 'row' }, r[0]), h('td', r[1]))),
    ),
  );
function lapsPanel(a, cls, w) {
  const L = a.laps.filter(l => l[1] > 5).slice(0, 60);
  if (L.length < 2) return null;
  const swim = a.sport === 'natation',
    hot = new Set((w && K.efforts(w, a, ctx)?.L) || []);
  return panel(
    swim ? 'Série par série' : 'Tour par tour',
    w && hot.size ? 'Les efforts prévus sont en couleur' : null,
    cls,
    h(
      'div.scroll',
      h(
        'table.n.rp',
        h(
          'thead',
          h(
            'tr',
            (swim ? ['Série', 'Temps', 'Allure', 'FC'] : ['Durée', 'Distance', 'Watts', 'FC']).map(x => h('th', x)),
          ),
        ),
        h(
          'tbody',
          L.map(l =>
            h(
              'tr',
              { cls: hot.has(l) ? 't-cy' : '' },
              (swim
                ? [l[0] + ' m', fTime(l[1]), K.f100((l[1] / l[0]) * 1000), l[2] || '–']
                : [fTime(l[1]), fKm(l[0] / 1000), l[7] || '–', l[2] || '–']
              ).map((x, i) => (i ? h('td', x) : h('th', { scope: 'row' }, x))),
            ),
          ),
        ),
      ),
    ),
  );
}
/* more : { claude(date, cls), note(w, cls) }, fournis par la page du jour. */
export function crossDay(w, d, more) {
  const r = M[w.id],
    n = diffDays(today(), w.date);
  return [
    h(
      'section.panel.hero',
      { cls: (r ? 'c12' : 'c7') + ' k-' + KC[w.kind], 'data-hero': d },
      h(
        'p.lb',
        `${K.sportName(w)}, ${KIND[w.kind].toLowerCase()}${w.suite ? ', enchaînée' : w.at ? (w.at === 'm' ? ', le matin' : ', le soir') : ''}`,
      ),
      h('h1', w.skipped ? h('s', w.title) : w.title),
      h('p.muted', w.skipped ? 'Remplacée par un repos.' : w.why),
      facts(w),
      !r && !w.skipped && !w.ht && w.sport === 'velo' ? skyLine(d, true) : null,
      profile(w),
      h('div.row', buttons(w, r), h('button.btn.ed', { onclick: () => editForm(w) }, 'Modifier')),
      n >= 0 && !r ? [watchNote(w), swimNote(w)] : null,
      n < 0 && !r && !w.skipped ? h('p.note', 'Séance non faite. Inutile de la rattraper : reprends le plan où il en est.') : null,
    ),
    r
      ? [
          evalPanel(w, r),
          more.claude(r.date, 'c12'),
          panel('Ta sortie', null, 'c6', numbers(r.act)),
          lapsPanel(r.act, 'c6', w),
          tracePanel(r.date, 'c12', r.ids),
          more.note(w, 'c5'),
          panel('Le détail', null, 'c7', stepsList(w)),
        ]
      : panel('Le détail', null, 'c5', stepsList(w)),
  ];
}
/* ---------- Sortie sans séance prévue ---------- */
export function otherDay(o, more) {
  if (o.kind === 'tri')
    return [
      panel(
        SPORTS.tri,
        `${o.name || ''}, ${fTime(o.sec)} au total`,
        'c12',
        o.meta?.segs?.length ? null : h('p.muted', 'Le détail de chaque partie arrive à la prochaine synchronisation.'),
      ),
      ...(o.meta?.segs || []).map(s =>
        panel(
          s.kind === 'course' ? 'Course à pied' : SPORTS[s.kind],
          null,
          'c4',
          s.kind === 'course'
            ? h(
                'table.n',
                h(
                  'tbody',
                  [
                    ['Durée', fTime(s.sec)],
                    ['Distance', fKm(s.km)],
                    ['Allure', P.fPace(s.sec / s.km) + ' /km'],
                    s.hr ? ['Fréquence cardiaque', s.hr + ' bpm'] : null,
                  ]
                    .filter(Boolean)
                    .map(r => h('tr', h('th', { scope: 'row' }, r[0]), h('td', r[1]))),
                ),
              )
            : numbers(K.rideTotal([s])),
        ),
      ),
      more.claude(o.date, 'c12'),
    ];
  if (o.kind !== 'velo' && o.kind !== 'natation')
    return panel(
      SPORTS[o.kind],
      o.name || null,
      'c12',
      h(
        'dl.facts.n',
        h('div', h('dt', 'Durée'), h('dd', fTime(o.sec))),
        o.km ? h('div', h('dt', 'Distance'), h('dd', fKm(o.km))) : null,
        o.hr ? h('div', h('dt', 'FC moyenne'), h('dd', `${o.hr} bpm`)) : null,
      ),
      h('p.small.muted', 'Relevée par ta montre.'),
    );
  const a = K.rideTotal([o]),
    laps = lapsPanel(a, 'c6');
  return [
    panel(
      o.meta?.ht ? 'Home trainer' : SPORTS[o.kind],
      `${o.name ? o.name + ', ' : ''}sans séance prévue`,
      laps ? 'c6' : 'c12',
      numbers(a),
    ),
    laps,
    tracePanel(o.date, 'c12', [o.id]),
    more.claude(o.date, 'c12'),
  ];
}

/* ---------- Repères : FTP, allure seuil, FC ---------- */
export function levelsForm() {
  const p = S.user.profile,
    n = (v, a) => h('input', { type: 'number', inputmode: 'numeric', value: v || '', ...a }),
    ftp = n(p.ftp, { min: 60, max: 600, placeholder: ctx.ftpAuto || '250' }),
    hr = n(p.lthrv, { min: 80, max: 220, placeholder: ctx.lthr ? ctx.lthr - 5 : '165' }),
    css = h('input', { inputmode: 'text', value: p.css ? P.fPace(p.css) : '', placeholder: ctx.cssAuto ? P.fPace(ctx.cssAuto) : '1:50' }),
    t4 = h('input', { inputmode: 'text', placeholder: '6:40' }),
    t2 = h('input', { inputmode: 'text', placeholder: '3:10' }),
    pw = opt('w', { auto: 'Selon mes sorties', oui: 'Oui, viser des watts', non: 'Non, viser la fréquence cardiaque' });
  pw.value = p.watts == null ? 'auto' : p.watts ? 'oui' : 'non';
  // Allure critique : l'écart entre un 400 m et un 200 m nagés à fond.
  const test = () => {
    const a = pTime(t4.value),
      b = pTime(t2.value);
    if (a && b && a > b * 1.9 && a < b * 3) css.value = P.fPace((a - b) / 2);
  };
  t4.oninput = t2.oninput = test;
  const d = sheet(
    'Tes repères vélo et natation',
    h(
      'form.stack',
      {
        onsubmit: act(async () => {
          const c = css.value.trim() ? pTime(css.value) : null;
          if (css.value.trim() && !(c >= 55 && c <= 240)) throw new Error('Écris l’allure aux 100 m comme 1:45.');
          if (ftp.value && !(+ftp.value >= 60 && +ftp.value <= 600)) throw new Error('La FTP doit être entre 60 et 600 W.');
          if (hr.value && !(+hr.value >= 80 && +hr.value <= 220)) throw new Error('La FC au seuil doit être entre 80 et 220 bpm.');
          await setPref({
            ftp: ftp.value ? Math.round(+ftp.value) : null,
            lthrv: hr.value ? Math.round(+hr.value) : null,
            css: c && Math.round(c),
            watts: { auto: null, oui: true, non: false }[pw.value],
          });
          d.close();
          await quiet();
          toast('Repères enregistrés.');
        }),
      },
      F(
        'FTP à vélo (W)',
        ftp,
        ctx.ftpAuto
          ? `Laisse vide pour suivre celle de ta montre : ${ctx.ftpAuto} W.`
          : 'La puissance que tu tiens environ une heure. Souvent 95 % de ton meilleur effort de 20 minutes.',
      ),
      F('FC au seuil à vélo (bpm)', hr, 'Vide : 5 battements sous celle de la course.'),
      F('J’ai un capteur de puissance', pw, 'Choisit la cible envoyée à la montre.'),
      F(
        'Allure seuil en natation (min:s aux 100 m)',
        css,
        ctx.cssAuto ? `Vide : ${P.fPace(ctx.cssAuto)}, estimée d’après tes nages.` : 'L’allure que tu tiens sur 1 500 m environ.',
      ),
      h(
        'details.more',
        h('summary', 'La calculer avec un test'),
        h(
          'div.stack.top',
          h('p.small.muted', 'Nage 400 m puis 200 m à fond, avec une bonne récupération entre les deux.'),
          h('div.two', F('Temps sur 400 m', t4), F('Temps sur 200 m', t2)),
        ),
      ),
      h('button.btn.main.wide', 'Enregistrer'),
    ),
  );
}
export const levelsCard = cls =>
  panel(
    'Vélo et natation',
    'Les repères qui règlent tes séances',
    cls,
    h(
      'table.n',
      h(
        'tbody',
        [
          ['FTP', ctx.ftp ? `${ctx.ftp} W` : 'à régler', S.user.profile.ftp ? '' : ctx.ftp ? 'montre' : ''],
          ['FC au seuil à vélo', ctx.lthrV ? `${ctx.lthrV} bpm` : 'à régler', S.user.profile.lthrv ? '' : ctx.lthrV ? 'estimée' : ''],
          [
            'Allure seuil, natation',
            ctx.css ? `${P.fPace(ctx.css)} /100 m` : 'à régler',
            S.user.profile.css ? '' : ctx.css ? 'estimée' : '',
          ],
        ].map(r => h('tr', h('th', { scope: 'row' }, r[0]), h('td', h('b', r[1]), r[2] ? h('span.small.muted', ' ' + r[2]) : null))),
      ),
    ),
    h('div.row.me', h('button.btn', { onclick: levelsForm }, 'Modifier')),
  );

/* ---------- Tendances ---------- */
const within = (L, m) => L.filter(x => x.date >= m && x.date <= addDays(m, 6)),
  sec = L => L.reduce((t, x) => t + x.sec, 0);
export const hrs = s => (s / 3600 >= 9.95 ? nf(s / 3600) : nf(s / 3600, 1)) + ' h';
/* Heures par semaine et par sport, avec le total prévu. */
export function hoursPanel(back, cls) {
  const t = today(),
    m = monday(t),
    W = all(),
    last = W.map(w => w.date)
      .sort()
      .at(-1),
    ahead = Math.min(back > 14 ? 16 : 4, last ? Math.max(0, diffDays(m, monday(last)) / 7) : 0),
    X = Array.from({ length: back + ahead }, (_, i) => addDays(m, (i - back + 1) * 7)),
    R = K.rides(S.others),
    by = L => X.map(w => (w > m ? null : sec(within(L, w)) / 3600)),
    run = by(S.runs),
    bike = by(R.filter(r => r.kind === 'velo')),
    swim = by(R.filter(r => r.kind === 'natation')),
    goal = X.map(w => (l => (l.length ? sec(l) / 3600 : null))(within(W, w).filter(w => !w.skipped))),
    has = goal.some(x => x != null),
    tot = X.map((_, i) => (run[i] == null ? null : run[i] + bike[i] + swim[i])),
    L = [
      ['Course', 'cy', run],
      ['Vélo', 'or', bike],
      ['Natation', 'gr', swim],
    ].filter(x => x[2].some(v => v > 0));
  return panel(
    'Heures par semaine',
    'Course, vélo et natation',
    cls,
    { head: legend([...L.map(([n, c]) => [n, c, 'ln']), ...(has ? [['Total prévu', 'vi', 'dash']] : [])]) },
    lines({
      label: 'Heures par semaine et par sport',
      xs: X.map(short),
      zero: true,
      now: ahead ? back - 1 : null,
      fmt: v => v + ' h',
      series: [
        ...L.map(([name, color, v]) => ({ name, color, v, dots: back < 14 })),
        ...(has ? [{ name: 'Prévu', color: 'vi', v: goal, dash: true }] : []),
      ],
      tip: i => [
        `Semaine du ${short(X[i])}`,
        ...L.filter(x => x[2][i] > 0).map(x => `${x[0]} ${K.hours(x[2][i] * 3600)}`),
        ...(tot[i] != null ? [`Total ${K.hours(tot[i] * 3600)}`] : []),
        ...(goal[i] != null ? [`Prévu ${K.hours(goal[i] * 3600)}`] : []),
      ],
    }),
    table(
      ['Semaine du', ...L.map(x => x[0]), 'Prévu'],
      X.map((w, i) => [
        short(w),
        ...L.map(x => (x[2][i] == null ? '–' : hrs(x[2][i] * 3600))),
        goal[i] == null ? '–' : hrs(goal[i] * 3600),
      ]).reverse(),
    ),
  );
}
const day = o => o.date,
  since = n => addDays(today(), 1 - n),
  best = (L, f) => L.filter(x => f(x) > 0).sort((a, b) => f(b) - f(a))[0] || null;
/* Volume d'un sport, semaine par semaine. f : valeur d'une sortie ou d'une séance. */
function weekly(kind, back, cls, title, sub, f, say, color) {
  const m = monday(today()),
    W = S.cross.filter(w => w.sport === kind && !w.skipped),
    last = W.map(day).sort().at(-1),
    ahead = Math.min(back > 14 ? 12 : 4, last ? Math.max(0, diffDays(m, monday(last)) / 7) : 0),
    X = Array.from({ length: back + ahead }, (_, i) => addDays(m, (i - back + 1) * 7)),
    R = K.rides(S.others).filter(r => r.kind === kind),
    add = L => L.reduce((t, x) => t + f(x), 0),
    did = X.map(w => (w > m ? null : add(within(R, w)))),
    goal = X.map(w => (l => (l.length ? add(l) : null))(within(W, w))),
    has = goal.some(x => x != null);
  if (![...did, ...goal].some(x => x > 0)) return null;
  return panel(
    title,
    sub,
    cls,
    { head: legend([['Fait', color], ['Semaine en cours', 'cy'], ...(has ? [['Prévu', 'vi', 'dash']] : [])]) },
    lines({
      label: title,
      xs: X.map(short),
      zero: true,
      now: ahead ? back - 1 : null,
      fmt: v => nf(v, 1),
      series: [
        { color, v: did.map((x, i) => (i === back - 1 ? null : x)), fill: true, dots: back < 28 },
        { color: 'cy', v: did.map((x, i) => (i === back - 1 ? x : null)), dots: true },
        ...(has ? [{ color: 'vi', v: goal, dash: true }] : []),
      ],
      tip: i => [
        `Semaine du ${short(X[i])}`,
        ...(did[i] != null ? [say(did[i])] : []),
        ...(goal[i] != null ? [`${say(goal[i])} prévus`] : []),
      ],
    }),
    table(
      ['Semaine du', 'Fait', 'Prévu'],
      X.map((w, i) => [short(w), did[i] == null ? '–' : say(did[i]), goal[i] == null ? '–' : say(goal[i])]).reverse(),
    ),
  );
}
const none = (what, n) =>
  panel(
    `Pas de ${what} sur cette période`,
    null,
    'c12',
    h('p.muted', `Choisis une période plus longue que ${n} jours pour voir tes tendances.`),
  );
/* Progrès à vélo sur n jours. back : semaines affichées. */
export function bikePanels(n, back) {
  const R = K.rides(S.others).filter(r => r.kind === 'velo'),
    L = R.filter(r => r.date >= since(n)),
    a = K.rideTotal(L),
    pw = L.filter(r => r.meta?.np && r.sec >= 1500),
    // À effort cardiaque égal, plus de puissance : la forme monte.
    at = ctx.lthrV ? Math.round((ctx.lthrV * 0.82) / 5) * 5 : 140,
    eq = r => (r.meta.np / r.hr) * at,
    ef = L.filter(r => r.meta?.np && r.hr > 90 && r.sec >= 2400),
    long = best(L, r => r.sec),
    hard = best(
      L.filter(r => r.sec >= 3600),
      r => r.meta?.np,
    ),
    row = (t, r, v) => (r ? h('tr', h('th', { scope: 'row' }, t), h('td', short(r.date)), h('td', h('b', v))) : null);
  if (!a)
    return [
      none('vélo', n),
      weekly(
        'velo',
        back,
        'c12',
        'Heures de vélo par semaine',
        null,
        x => x.sec / 3600,
        v => K.hours(v * 3600),
        'or',
      ),
      levelsCard('c6'),
    ];
  return [
    h(
      'div.c12',
      h(
        'div.tiles',
        tile('Temps', K.hours(a.sec), `${L.length} sortie${L.length > 1 ? 's' : ''}`),
        tile('Distance', fKm(Math.round(a.km)), L.some(r => r.meta?.ht) ? 'home trainer compris' : 'sur la route'),
        a.up ? tile('Dénivelé', `${nf(a.up)} m`, 'cumulés') : null,
        ctx.ftp ? tile('FTP', `${ctx.ftp} W`, S.user.profile.ftp ? 'réglée par toi' : 'de ta montre') : null,
      ),
    ),
    weekly(
      'velo',
      back,
      'c8',
      'Heures de vélo par semaine',
      'Route et home trainer',
      x => x.sec / 3600,
      v => K.hours(v * 3600),
      'or',
    ),
    intensity(L, `D’après ta FC, sur ${n} jours`, 'c4', ctx.lthrV, 'tes sorties faciles'),
    pw.length >= 2
      ? panel(
          'Puissance de tes sorties',
          'Puissance normalisée, sorties de plus de 25 minutes',
          'c6',
          lines({
            label: 'Puissance normalisée',
            xs: pw.map(r => short(r.date)),
            fmt: v => v,
            goal: ctx.ftp,
            series: [{ color: 'or', v: pw.map(r => r.meta.np), dots: true }],
            tip: i => [`${pw[i].meta.np} W pendant ${K.hours(pw[i].sec)}`, short(pw[i].date), ...(pw[i].hr ? [`${pw[i].hr} bpm`] : [])],
          }),
          ctx.ftp ? h('p.small.muted', `Ta FTP : ${ctx.ftp} W.`) : null,
        )
      : null,
    ef.length >= 3
      ? panel(
          `Ta puissance à ${at} bpm`,
          'Plus la courbe monte, plus tu es puissant pour le même effort cardiaque',
          'c6',
          lines({
            label: `Puissance ramenée à ${at} bpm`,
            xs: ef.map(r => short(r.date)),
            fmt: v => v,
            series: [{ color: 'gr', v: ef.map(eq), dots: true }],
            tip: i => [`${Math.round(eq(ef[i]))} W à ${at} bpm`, `Réel : ${ef[i].meta.np} W à ${ef[i].hr} bpm`, short(ef[i].date)],
          }),
          h(
            'p.small.muted',
            'Estimation sur les sorties de plus de 40 minutes. La chaleur, la fatigue et le home trainer font varier ce repère.',
          ),
        )
      : null,
    panel(
      'Tes meilleures sorties',
      `Sur ${n} jours`,
      'c6',
      h(
        'table.n',
        h(
          'tbody',
          row('La plus longue', long, K.hours(long?.sec || 0)),
          row(
            'La plus lointaine',
            best(L, r => r.km),
            fKm(Math.round(best(L, r => r.km)?.km || 0)),
          ),
          row(
            'Le plus de dénivelé',
            best(L, r => r.meta?.up),
            `${nf(best(L, r => r.meta?.up)?.meta.up || 0)} m`,
          ),
          row('La plus puissante, 1 h et plus', hard, `${hard?.meta.np} W`),
        ),
      ),
    ),
    levelsCard('c6'),
  ];
}
/* Progrès en natation sur n jours. */
export function swimPanels(n, back) {
  const L = K.rides(S.others).filter(r => r.kind === 'natation' && r.date >= since(n) && r.km > 0),
    a = K.rideTotal(L),
    m = v => `${nf(Math.round(v))} m`,
    pace = r => r.sec / r.km / 10,
    N = L.filter(r => r.km >= 0.4),
    W = L.filter(r => r.meta?.swolf),
    fast = L.flatMap(r => (r.meta?.laps || []).filter(l => l[0] >= 100).map(l => ({ date: r.date, m: l[0], p: (l[1] / l[0]) * 100 }))).sort(
      (x, y) => x.p - y.p,
    )[0],
    vol = c => weekly('natation', back, c, 'Mètres nagés par semaine', null, x => x.km * 1000, m, 'gr');
  if (!a) return [none('natation', n), vol('c12'), levelsCard('c6')];
  return [
    h(
      'div.c12',
      h(
        'div.tiles',
        tile('Distance', m(a.km * 1000), `${L.length} séance${L.length > 1 ? 's' : ''}`),
        tile('Temps', K.hours(a.sec), 'repos compris'),
        tile('Allure moyenne', P.fPace(a.sec / a.km / 10), 'aux 100 m'),
        fast ? tile('Meilleure série', P.fPace(fast.p), `sur ${fast.m} m, ${short(fast.date)}`) : null,
      ),
    ),
    vol('c12'),
    N.length >= 2
      ? panel(
          'Allure de tes nages',
          'Plus la courbe monte, plus tu nages vite. Repos compris',
          'c6',
          lines({
            label: 'Allure aux 100 m',
            xs: N.map(r => short(r.date)),
            invert: true,
            fmt: v => P.fPace(v),
            series: [{ color: 'gr', v: N.map(pace), dots: true }],
            tip: i => [`${P.fPace(pace(N[i]))} /100 m`, `${m(N[i].km * 1000)}, ${short(N[i].date)}`],
          }),
        )
      : null,
    W.length >= 2
      ? panel(
          'SWOLF',
          'Temps et coups de bras par longueur : plus il baisse, plus tu es efficace',
          'c6',
          lines({
            label: 'SWOLF moyen',
            xs: W.map(r => short(r.date)),
            fmt: v => nf(v),
            series: [{ color: 'cy', v: W.map(r => r.meta.swolf), dots: true }],
            tip: i => [`SWOLF ${W[i].meta.swolf}`, short(W[i].date)],
          }),
          h('p.small.muted', 'Compare seulement des bassins de même longueur.'),
        )
      : null,
    levelsCard('c6'),
  ];
}
