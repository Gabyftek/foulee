import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../src/parse.js';
test('un changement de format est signalé, pas deviné', () => {
  assert.throws(() => R.records('Sport Records — x (3 records)\nautre forme'));
  assert.throws(() => R.records('tout autre chose'));
  assert.deepEqual(R.records('Sport Records — a to b (0 records)').list, []);
});
test('activité', () => {
  const { list, total } = R.records(
    'Sport Records — a to b (1 records)\n=====\n\n1. Outdoor Run — 2026-12-28\n   Location: Lieu Course\n   Time Window: startTimestamp=1798446505 | endTimestamp=1798449809\n   Duration: 1:05:04 | Distance: 11.63 km\n   Average Pace: 4:44 /km | Avg HR: 155 bpm | Calories: 778 kcal\n   LabelId: 480000000000000123 | SportType: 100',
  );
  assert.equal(total, 1);
  assert.deepEqual(list[0], {
    id: '480000000000000123',
    sport: 100,
    date: '2026-12-28',
    name: 'Lieu Course',
    start: 1798446505,
    sec: 3904,
    km: 11.63,
    hr: 155,
  });
});
test('historique EvoLab', () => {
  const r = R.evolab(
    '"EvoLab — 2026-12-20 to 2026-12-29\\n2026-12-29: load 6-week 111, load 7-day 90, ratio 0.81\\n2026-12-28: VO2max 61, running level 93.5, threshold pace 3:49 /km, threshold HR 184 bpm, load 6-week 114, load 7-day 105, ratio 0.92"',
  );
  assert.deepEqual(r['2026-12-29'], { l6: 111, l7: 90 });
  assert.deepEqual(r['2026-12-28'], { vo2: 61, thr: 229, lthr: 184, l6: 114, l7: 105 });
  assert.equal(Object.keys(r).length, 2);
  assert.deepEqual(R.evolab('COROS API error'), {});
});
