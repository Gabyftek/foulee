import test from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../public/lib/cross.js';
import { generate } from '../public/lib/multiplan.js';
import { GOALS, addDays, flat } from '../public/lib/plan.js';
import * as I from '../public/lib/import.js';
import { cross } from '../src/parse.js';
import { derive, dossier, planText, weekText, formText } from '../public/lib/context.js';
import { review } from '../public/lib/coach.js';
const c = { ftp: 250, css: 100, lthr: 170, lthrV: 165, kmh: 28, watts: true },
  read = (line, k = {}) => I.parsePlan(line, { today: '2027-01-01', start: '2026-12-28', ePace: 300, ...c, ...k }).workouts[0];

test('écriture en texte : vélo, home trainer, natation', () => {
  let w = read('2027-01-05 | Vélo : 4 x 8 min au seuil | 15 min échauffement + 4 x 8 min à 95-100 % récup 4 min + 10 min retour au calme');
  assert.equal(w.sport, 'velo');
  assert.equal(w.kind, 'Q');
  assert.equal(w.title, '4 x 8 min au seuil');
  assert.deepEqual(w.steps[1].sets[0].f, [95, 100]);
  assert.equal(w.sec, 15 * 60 + 4 * 12 * 60 + 600);
  w = read('2027-01-05 | Home trainer : PMA | 15 min échauffement + 10 x 30/30 à 120 % + 10 min retour au calme');
  assert.ok(w.ht && w.steps[1].sets[0].f[0] === 117 && w.steps[1].sets[1].s === 30);
  w = read('2027-01-05 | Vélo | 3 h à 60-75 %');
  assert.equal(w.kind, 'L');
  assert.deepEqual([w.steps[0].t, w.steps[0].s, w.steps[0].f], ['easy', 10800, [60, 75]]);
  w = read('2027-01-05 | Vélo : sweet spot | 20 min échauffement + 3 x 12 min à 225 W récup 3 min');
  assert.deepEqual(w.steps[1].sets[0].f, [90, 90]);
  w = read('2027-01-05 | Natation : seuil | 400 m échauffement + 8 x 100 m à 1:45 récup 15 s + 200 m retour au calme');
  assert.equal(w.sport, 'natation');
  assert.equal(w.km, 1.4);
  assert.deepEqual(w.steps[1].sets[0].p, [1030, 1070]);
  w = read('2027-01-05 | Course enchaînée | 5 km facile à 4:40-5:00');
  assert.ok(!w.sport && w.suite);
  assert.ok(!read('2027-01-05 | Footing après le vélo | 8 km facile').sport);
});
test('texte et étapes : aller-retour', () => {
  for (const w of generate(cfg('triL')).workouts.filter(w => w.sport)) {
    const t = I.toText(w.steps, w.sport),
      r = I.parseSession(t, { ...c, sport: w.sport });
    assert.deepEqual(r.bad, [], t);
    const clean = s =>
      JSON.stringify(
        flat(s).map(x => [
          ['warm', 'cool', 'easy'].includes(x.t) ? 'e' : x.t,
          x.m,
          x.s,
          x.t === 'rec' ? null : x.f,
          x.t === 'rec' ? null : x.p,
        ]),
      );
    if (!w.steps.some(s => s.sets?.some(x => x.n))) assert.equal(clean(r.steps), clean(w.steps), t);
  }
});
const cfg = (goal, o = {}) => ({
  goal,
  start: '2027-01-06',
  raceDate: goal === 'velo' ? null : '2027-06-06',
  raceKm: 120,
  n: 6,
  h: 7,
  longDay: 5,
  ref: { m: 10000, sec: 2100 },
  levels: c,
  ...o,
});
test('plans vélo et triathlon valides pour tous les profils', () => {
  for (const goal of Object.keys(GOALS).filter(g => GOALS[g].cross))
    for (const n of GOALS[goal].dist ? [4, 5, 6, 7, 8, 9] : [3, 4, 5, 6])
      for (const h of [3, 6, 10, 16])
        for (const longDay of [2, 5, 6]) {
          const g = generate(cfg(goal, { n, h, longDay })),
            id = `${goal} ${n} ${h} ${longDay}`;
          assert.ok(g.workouts.length > 20, id);
          for (const w of g.workouts) {
            assert.ok(w.km > 0 && w.km < 400 && w.sec > 0, id + w.title);
            assert.ok(w.steps.length <= 20 && w.title.length <= 120 && !/NaN|undefined/.test(JSON.stringify(w)), id + JSON.stringify(w));
            for (const s of flat(w.steps)) {
              assert.ok(Number.isInteger(s.m ?? s.s) && (s.m ?? s.s) > 0, id + JSON.stringify(s));
              for (const p of [s.p, s.f, s.hr]) if (p) assert.ok(p[0] <= p[1] && p.every(Number.isInteger), id + JSON.stringify(s));
            }
          }
          // Le volume suit celui demandé, sans s'envoler.
          const full = g.weeks.slice(1, -3).filter(x => x.phase !== 'Récupération');
          if (h >= 6 && n >= 6) assert.ok(Math.max(...full.map(x => x.h)) < h * 1.35 * 1.3, id + ' ' + full.map(x => x.h));
          if (GOALS[goal].dist) assert.equal(g.workouts.filter(w => w.date === '2027-06-06' && w.kind === 'C').length, 3, id);
        }
});
test('repères déduits des sorties', () => {
  const O = [
    { kind: 'velo', date: '2026-12-01', km: 60, sec: 7200, meta: { ftp: 260, pw: 190, np: 200 } },
    {
      kind: 'natation',
      date: '2026-12-02',
      km: 1.6,
      sec: 2000,
      meta: {
        laps: [
          [400, 440],
          [100, 95],
        ],
      },
    },
  ];
  const r = K.refs({}, O, 170);
  assert.equal(r.ftp, 260);
  assert.equal(r.css, 113);
  assert.ok(r.watts);
  assert.equal(K.refs({ ftp: 280, watts: false }, O, 170).ftp, 280);
});
const ride = (date, sec, m = {}, o = {}) => ({
  id: 'v' + date,
  kind: 'velo',
  source: 'coros',
  date,
  start: 1,
  name: 'Sortie',
  km: (sec / 3600) * 28,
  sec,
  hr: 135,
  meta: m,
  ...o,
});
test('note : durée, puissance des efforts, repli sur la puissance normalisée', () => {
  const w = read('2027-01-05 | Vélo : seuil | 15 min échauffement + 4 x 8 min à 95-100 % récup 4 min + 10 min retour au calme'),
    L = [
      [0, 900, 120, 130, 0, 0, 0, 150],
      ...[0, 0, 0, 0].flatMap(() => [
        [0, 480, 160, 168, 0, 0, 0, 245],
        [0, 240, 130, 150, 0, 0, 0, 120],
      ]),
      [0, 600, 120, 130, 0, 0, 0, 120],
    ];
  let e = K.evaluate(w, K.rideTotal([ride('2027-01-05', w.sec, { np: 215, pw: 190, laps: L })]), c);
  assert.ok(e.all >= 95, JSON.stringify(e));
  e = K.evaluate(w, K.rideTotal([ride('2027-01-05', w.sec, { np: 150, pw: 140, laps: [] })]), c);
  assert.ok(e.all < 70, JSON.stringify(e));
  e = K.evaluate(w, K.rideTotal([ride('2027-01-05', w.sec, {})]), { ...c, ftp: null });
  assert.equal(e.all, 100);
});
test('rapprochement : jour même, lendemain, sports séparés, triathlon enregistré d’une traite', () => {
  const mk = (id, date, sport, sec, km = 1) => ({ id, date, sport, kind: 'E', title: id, steps: [{ t: 'easy', s: sec }], sec, km }),
    W = [mk('a', '2027-01-04', 'velo', 3600), mk('b', '2027-01-06', 'velo', 3600), mk('n', '2027-01-06', 'natation', 1800, 1.5)],
    tri = {
      id: 't',
      kind: 'tri',
      date: '2027-01-06',
      start: 1,
      name: 'x',
      km: 30,
      sec: 6000,
      hr: 140,
      meta: {
        segs: [
          { kind: 'natation', km: 1.5, sec: 1700, hr: 1, meta: {} },
          { kind: 'velo', km: 25, sec: 3500, hr: 1, meta: {} },
          { kind: 'course', km: 5, sec: 1500 },
        ],
      },
    },
    M = K.match(W, K.rides([ride('2027-01-05', 3700), tri]), '2027-01-07');
  assert.equal(M.a.moved, 1);
  assert.equal(M.b.act.sec, 3500);
  assert.equal(M.n.act.sport, 'natation');
});
test('COROS et home trainer', () => {
  const w = read('2027-01-05 | Vélo : seuil | échauffement lap + 4 x 8 min à 95-100 % récup 4 min + 10 min retour au calme'),
    x = K.toCoros(w, c);
  assert.equal(x.sportType, 2);
  assert.deepEqual(x.sections[1].sets[0], {
    sectionType: 2,
    targetType: 2,
    targetValue: 480,
    intensityType: 4,
    intensityValueStart: 238,
    intensityValueEnd: 250,
  });
  assert.equal(x.sections[0].targetType, 4);
  assert.equal(K.toCoros(w, { ...c, watts: false }).sections[1].sets[0].intensityType, 1);
  assert.match(K.toZwo(w, c), /<SteadyState Duration="480" Power="0.975"/);
  assert.match(K.toMrc(w, c), /\[COURSE DATA\]/);
});
test('lecture COROS : vélo, séries en bassin, multisport', () => {
  const v = cross(
    JSON.stringify({
      sportType: 200,
      lapGroups: [
        {
          type: 2,
          laps: [{ distance: 4000000, time: 5400, totalLength: 5400, avgPower: 180, avgHr: 146, maxHr: 170, elevGain: 410, np: 200 }],
        },
        { type: -1, laps: [{ distance: 4000000, time: 5400, avgCadence: 78, maxHr: 170, elevGain: 410 }] },
      ],
    }),
    'Elevation Gain / Loss: 410 m / 400 m\nTraining Load: 100\nAverage Power: 180 W\nNormalized Power: 200 W\nCycling IF: 0.80\nAerobic TE: 2.6',
  );
  assert.deepEqual([v.up, v.pw, v.np, v.ftp, v.cad, v.laps[0][7]], [410, 180, 200, 250, 78, 200]);
  const len = (i, t, rest = 0) => ({ distance: 2500, time: t, totalLength: i, avgHr: 120, maxHr: 125 + rest }),
    n = cross(
      JSON.stringify({
        sportType: 300,
        lapGroups: [
          { type: 1, laps: [len(30, 30), len(60, 30), { distance: 0, time: 20, totalLength: 80 }, len(110, 30), len(170, 30)] },
          { type: 2, laps: [{ distance: 10000, time: 150 }] },
        ],
      }),
      'Average SWOLF: 39',
    );
  assert.deepEqual(
    n.laps.map(l => l.slice(0, 2)),
    [
      [50, 60],
      [25, 30],
      [25, 30],
    ],
  );
  const t = cross(
    JSON.stringify({
      sportType: 10000,
      lapGroups: [],
      sportDataDetails: [
        { sportType: 301, lapGroups: [{ type: -1, laps: [{ distance: 150000, time: 1700, avgHr: 150 }] }] },
        { sportType: 200, lapGroups: [{ type: -1, laps: [{ distance: 4000000, time: 4000, np: 220, avgPower: 210 }] }] },
        {
          sportType: 100,
          lapGroups: [
            { type: 2, laps: [{ distance: 100000, time: 260 }] },
            { type: -1, laps: [{ distance: 1000000, time: 2600, maxHr: 180 }] },
          ],
        },
      ],
    }),
    '',
  );
  assert.deepEqual(
    t.segs.map(s => [s.kind, s.km]),
    [
      ['natation', 1.5],
      ['velo', 40],
      ['course', 10],
    ],
  );
});
test('dossiers pour le coach et avis automatique, avec ou sans course', () => {
  const g = generate(cfg('triM', { start: '2027-01-04' })),
    W = g.workouts.map((w, i) => ({ ...w, id: 'w' + i })),
    x = W.find(w => w.sport === 'velo' && w.date >= '2027-01-06'),
    S = {
      user: { profile: { lthr: 170, ftp: 250, css: 100 } },
      plans: [{ active: true, name: 'Tri', created: 1, paces: g.paces, weeks: g.weeks, goal: 'triM', raceDate: '2027-06-06' }],
      workouts: W.filter(w => !w.sport),
      cross: W.filter(w => w.sport),
      runs: [],
      gym: [],
      comments: [],
      daily: {},
      others: [ride(x.date, x.sec, { np: 170, pw: 160, laps: [] })],
    },
    X = derive(S, '2027-01-12');
  assert.ok(X.M[x.id]);
  const d = dossier(S, X, x.date, '2027-01-12');
  assert.match(d, /Note calculée/);
  for (const t of [d, planText(S, X, '2027-01-04', '2027-06-06'), weekText(S, X, '2027-01-04', '2027-01-12'), formText(S, X, '2027-01-12')])
    assert.doesNotMatch(t, /NaN|undefined|null/);
  assert.ok(review(S, X, '2027-01-12').title);
  S.workouts = [];
  assert.ok(review(S, derive(S, '2027-01-12'), '2027-01-12').title);
});
test('watts exacts : écrits, relus, envoyés tels quels, même si la FTP change', () => {
  const w = read('2027-01-05 | Home trainer : watts | 15 min échauffement + 5 x 4 min à 315 W récup 3 min + 10 min à 180-200 W');
  assert.deepEqual(w.steps[1].sets[0].w, [315, 315]);
  assert.deepEqual(w.steps[1].sets[0].f, [126, 126]);
  assert.match(K.stepText(w.steps[1].sets[0], 'velo', c).target, /^315 W/);
  assert.match(I.toText(w.steps, 'velo'), /à 315 W[\s\S]*à 180-200 W/);
  const x = K.toCoros(w, { ...c, ftp: 280 }).sections[1].sets[0];
  assert.deepEqual([x.intensityValueStart, x.intensityValueEnd], [315, 315]);
  // Le logiciel applique sa propre FTP : la part écrite dans le fichier en tient compte.
  assert.ok(Math.abs(+/Duration="240" Power="([\d.]+)"/.exec(K.toZwo(w, c, 290))[1] * 290 - 315) < 0.5);
  const y = read('2027-01-05 | Vélo : seuil | 3 x 10 min à 100 % récup 5 min');
  assert.ok(Math.abs(+/Duration="600" Power="([\d.]+)"/.exec(K.toZwo(y, c, 300))[1] * 300 - 250) < 1);
  assert.equal(read('2027-01-05 | Vélo : essai | 3 x 10 min à 250 W récup 5 min', { ftp: null }).steps[0].sets[0].w[0], 250);
  assert.match(
    K.toZwo(read('2027-01-05 | Vélo : essai | 3 x 10 min à 250 W récup 5 min', { ftp: null }), { ...c, ftp: null }, 250),
    /Power="1.000"/,
  );
});
