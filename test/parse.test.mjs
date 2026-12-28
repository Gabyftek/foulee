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
    'Sport Records — a to b (1 records)\n=====\n\n1. Outdoor Run — 2026-12-28\n   Location: Lieu Course\n   Time Window: startTimestamp=1798446505 | endTimestamp=1798449809\n   Duration: 1:05:04 | Distance: 11.63 km\n   Average Pace: 4:44 /km | Avg HR: 155 bpm | Calories: 778 kcal\n   LabelId: 482767335487209573 | SportType: 100',
  );
  assert.equal(total, 1);
  assert.deepEqual(list[0], {
    id: '482767335487209573',
    sport: 100,
    date: '2026-12-28',
    name: 'Lieu Course',
    start: 1798446505,
    sec: 3904,
    km: 11.63,
    hr: 155,
  });
});
