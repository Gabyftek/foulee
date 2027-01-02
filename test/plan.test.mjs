import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../public/lib/plan.js';
import * as A from '../public/lib/analysis.js';
import * as X from '../public/lib/context.js';
import { parseFit } from '../public/lib/fit.js';
test('niveau et allures', () => {
  const v = P.vdot(10000, 2084);
  assert.ok(v > 60 && v < 63, v);
  const p = P.paces(v);
  assert.ok(p.R < p.I && p.I < p.T && p.T < p.M && p.M < p.E[0] && p.E[0] < p.E[1], JSON.stringify(p));
  assert.ok(Math.abs(P.predict(v, 10000) - 2084) <= 1);
});
test('plans valides pour tous les profils', () => {
  let n = 0;
  for (const goal of Object.keys(P.GOALS).filter(g => !P.GOALS[g].cross))
    for (const days of [3, 4, 5, 6, 7])
      for (const km of [15, 30, 55, 90])
        for (const longDay of [5, 6, 2])
          for (const wks of [3, 8, 14, 24]) {
            const start = '2026-12-30',
              raceDate = goal === 'forme' ? null : P.addDays('2027-01-03', (wks - 1) * 7);
            const r = P.generate({ goal, days, km, longDay, start, raceDate, raceKm: 30, ref: { m: 10000, sec: 3000 }, lthr: 170 });
            n++;
            const D = r.workouts.map(w => w.date);
            assert.equal(new Set(D).size, D.length, 'un jour en double ' + JSON.stringify({ goal, days, km, longDay, wks }));
            assert.ok(D.every(d => d >= start));
            if (raceDate) assert.equal(r.workouts.at(-1).date, raceDate);
            for (const w of r.workouts) {
              assert.ok(w.km > 0 && w.sec > 0 && isFinite(w.km));
              const c = P.toCoros(w);
              assert.ok(c.sections.length);
              for (const s of c.sections)
                for (const x of s.sets || [s]) {
                  assert.ok(Number.isInteger(x.targetValue) && x.targetValue > 0, JSON.stringify(x));
                  if (x.intensityType === 2)
                    assert.ok(
                      x.intensityValueStart >= 120 && x.intensityValueEnd <= 1499 && Number.isInteger(x.intensityValueStart),
                      JSON.stringify(x),
                    );
                  if (s.sets) assert.ok([2, 3].includes(x.sectionType));
                }
            }
            if (days >= 5 && km / days >= 6)
              r.weeks.slice(1, -3).forEach(w => assert.ok(w.km <= km * 1.25 * 1.2, `${goal} ${days}j ${km} km : semaine à ${w.km}`));
          }
  console.log(n + ' plans');
});
test('séance déplacée, doublée, manquée', () => {
  const W = [
      { id: 1, date: '2026-12-01' },
      { id: 2, date: '2026-12-03' },
      { id: 3, date: '2026-12-08' },
    ],
    R = [
      ['2026-12-02', 5],
      ['2026-12-03', 4],
      ['2026-12-03', 6],
    ].map(([date, km]) => ({ date, km, sec: km * 300 }));
  const m = A.match(W, R, '2026-12-10');
  assert.equal(m[1].moved, 1);
  assert.equal(m[2].act.km, 10);
  assert.equal(m[3], undefined);
});
test('conseil', () => {
  const w = { kind: 'Q' };
  assert.equal(A.advice({ workout: w, feel: { legs: 4, energy: 4 } }).level, 'go');
  assert.equal(A.advice({ workout: w, feel: { legs: 2, energy: 2 } }).level, 'ease');
  assert.equal(A.advice({ workout: w, feel: { legs: 1, energy: 1 } }).level, 'rest');
  assert.equal(A.advice({ workout: w, feel: { legs: 5, pain: true } }).level, 'rest');
});
test('allègement', () => {
  const w = P.generate({
    goal: '10k',
    days: 5,
    km: 50,
    longDay: 6,
    start: '2026-12-28',
    raceDate: '2027-03-21',
    ref: { m: 10000, sec: 2400 },
  }).workouts.find(w => w.kind === 'Q' && w.steps.some(s => s.rep));
  const l = P.lighten(w, 330);
  assert.ok(l.km < w.km);
  assert.match(l.title, /allégé/);
});
test('fichier FIT', async () => {
  const { Encoder, Profile } = await import('@garmin/fitsdk');
  const e = new Encoder(),
    t0 = new Date('2026-12-20T09:00:00Z'),
    at = s => new Date(+t0 + s * 1000),
    N = Profile.MesgNum;
  e.onMesg(N.FILE_ID, { type: 'activity', manufacturer: 'garmin', product: 1, timeCreated: t0, serialNumber: 1 });
  for (let i = 0; i <= 1200; i += 10)
    e.onMesg(N.RECORD, { timestamp: at(i), heartRate: 150, distance: i * 3.33, enhancedAltitude: i < 600 ? 100 + i / 20 : 130 });
  [0, 600].forEach(s =>
    e.onMesg(N.LAP, {
      timestamp: at(s + 600),
      startTime: at(s),
      totalElapsedTime: 600,
      totalTimerTime: 600,
      totalDistance: 2000,
      avgHeartRate: 150,
      maxHeartRate: 160,
    }),
  );
  e.onMesg(N.SESSION, {
    timestamp: at(1200),
    startTime: t0,
    totalElapsedTime: 1200,
    totalTimerTime: 1200,
    totalDistance: 4000,
    sport: 'running',
    avgHeartRate: 150,
    maxHeartRate: 160,
  });
  const u = e.close(),
    a = parseFit(u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength));
  assert.equal(a.km, 4);
  assert.equal(a.sec, 1200);
  assert.equal(a.hr, 150);
  assert.equal(a.laps.length, 2);
  assert.ok(a.laps[0][4] < 290 && a.laps[1][4] === 300, JSON.stringify(a.laps));
  assert.throws(() => parseFit(new ArrayBuffer(20)));
});
test('séances faites depuis le début du plan, même ajouté après coup', () => {
  const at = d => Date.parse(d + 'T12:00:00Z') / 1000,
    E = (id, date, o) => ({ id, date, kind: 'E', title: 'Footing', steps: [], km: 8, sec: 2400, ...o }),
    run = (date, id = date) => ({ id, date, start: at(date), km: 8, sec: 2400, hr: 140, laps: [] }),
    go = (created, workouts, runs, today, more) => {
      const S = {
        user: { profile: {} },
        plans: [{ id: 'p', active: true, created: at(created) }],
        daily: {},
        workouts,
        runs,
        cross: [],
        others: [],
        gym: [],
        ...more,
      };
      return X.tally(S, X.derive(S, today), today);
    },
    R = ['2026-12-27', '2026-12-29', '2026-12-30'].map(d => run(d));
  // Plan écrit le vendredi, première séance le samedi : les deux sorties de la semaine comptent, pas celle du dimanche d'avant.
  const W = [E(1, '2027-01-02'), E(2, '2027-01-03'), E(3, '2027-01-05')];
  assert.deepEqual(go('2027-01-01', W, R, '2027-01-02'), { did: 2, of: 2, since: '2026-12-28' });
  assert.deepEqual(go('2027-01-01', W, [...R, run('2027-01-02')], '2027-01-02'), { did: 3, of: 3, since: '2026-12-28' });
  assert.deepEqual(go('2027-01-01', W, [...R, run('2027-01-03')], '2027-01-04'), { did: 3, of: 4, since: '2026-12-28' });
  // Deux sorties le même jour comptent pour une ; un sport absent du plan ne compte pas.
  const ride = { id: 'v', date: '2026-12-28', start: at('2026-12-28'), kind: 'velo', name: 'Vélo', km: 30, sec: 3600, hr: 130 };
  assert.equal(go('2027-01-01', W, [...R, run('2026-12-30', 'b')], '2027-01-02', { others: [ride] }).did, 2);
  // Plan préparé à l'avance : les sorties d'avant ne comptent pas.
  assert.deepEqual(go('2026-12-20', W, R, '2027-01-02'), { did: 0, of: 0, since: '2027-01-02' });
  // Plan importé avec ses semaines déjà passées : chaque séance passée est suivie.
  assert.deepEqual(go('2027-01-01', [E(1, '2026-12-22'), E(2, '2026-12-27'), E(3, '2026-12-29'), E(4, '2027-01-02')], R, '2027-01-01'), {
    did: 2,
    of: 3,
    since: '2026-12-22',
  });
});
