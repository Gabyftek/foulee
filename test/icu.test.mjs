import test from 'node:test';
import assert from 'node:assert/strict';
import { toIcu } from '../src/icutext.js';
import { activity, healthDays, kindOf } from '../src/icu.js';

test('une séance de course devient un texte lisible par Intervals.icu', () => {
  const txt = toIcu(
    {
      steps: [
        { t: 'warm', m: 2500, p: null, hr: [128, 148] },
        {
          rep: 4,
          sets: [
            { t: 'work', m: 1200, p: [226, 230] },
            { t: 'rec', s: 90, p: null },
          ],
        },
        { t: 'cool', s: 600, p: [320, 350] },
      ],
    },
    { ePace: 320 },
  );
  assert.equal(
    txt,
    '- 2.5km 5:10-5:40/km Pace\n\n4x\n- 1.2km 3:46-3:50/km Pace\n- 1m30s 6:05-7:05/km Pace intensity=rest\n\n- 10m 5:20-5:50/km Pace',
  );
});
test('chaque étape a une cible, une répétition simple est écrite en entier', () => {
  const txt = toIcu({
    steps: [
      { t: 'warm', lap: true, s: 900, p: null },
      { rep: 3, sets: [{ t: 'work', s: 30, p: [200, 205] }] },
    ],
  });
  assert.equal(txt.split('\n').length, 4);
  assert.match(txt, /^- Press lap 15m 5:20-5:50\/km Pace/);
  assert.ok(!/3x/.test(txt));
});
test('le vélo part en watts, ou en part de FTP si elle est inconnue', () => {
  const w = {
    sport: 'velo',
    steps: [
      { t: 'work', s: 1200, f: [88, 94] },
      { t: 'work', s: 300, w: [250, 260] },
    ],
  };
  assert.match(toIcu(w, { lv: { ftp: 200 } }), /- 20m 176-188w\n- 5m 250-260w/);
  assert.match(toIcu(w), /- 20m 88-94%/);
});
test('activités et récupération', () => {
  const a = activity({
    id: 'i5',
    type: 'Run',
    start_date: '2026-12-01T06:00:00Z',
    start_date_local: '2026-12-01T07:00:00',
    distance: 10020,
    moving_time: 3000,
    average_heartrate: 150.4,
    average_cadence: 86,
  });
  assert.deepEqual([a.id, a.km, a.sec, a.hr, a.meta.cad, a.sport, a.date], ['icu-i5', 10.02, 3000, 150, 172, 100, '2026-12-01']);
  assert.deepEqual(['TrailRun', 'VirtualRide', 'OpenWaterSwim', 'WeightTraining', 'Walk', 'Rowing'].map(kindOf), [
    'course',
    'velo',
    'natation',
    'renfo',
    'marche',
    'autre',
  ]);
  assert.deepEqual(healthDays([{ id: '2026-12-01', restingHR: 50, hrv: null, sleepSecs: 27000 }, { id: 'x' }, null]), {
    '2026-12-01': { rhr: 50, sleepMin: 450 },
  });
});
