import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePlan, exportPlan } from '../public/lib/import.js';
import { generate, stepLines, paces, vdot } from '../public/lib/plan.js';
const c = { today: '2026-12-28', start: '2026-12-28', ePace: 290, paces: paces(vdot(10000, 2102)) };
const go = o => parsePlan(typeof o === 'string' ? o : JSON.stringify(o), c);
const L = (r, i) => stepLines(r.workouts[i].steps).join(' ; ');

test('plan Foulée exporté puis relu à l’identique', () => {
  const g = generate({
    goal: 'semi',
    name: 'X',
    start: '2026-12-28',
    raceDate: '2027-03-21',
    ref: { m: 10000, sec: 2102 },
    days: 6,
    longDay: 6,
    km: 75,
    target: 4557,
    lthr: 184,
  });
  const r = go(exportPlan({ name: 'X', goal: 'semi', raceDate: '2027-03-21', target: 4557, paces: g.paces, weeks: g.weeks }, g.workouts));
  assert.equal(r.workouts.length, g.workouts.length);
  assert.deepEqual(r.workouts[3].steps, g.workouts[3].steps);
  assert.equal(r.target, 4557);
});
test('liste de séances à la française, étapes en texte', () => {
  const r = go({
    nom: 'Prépa',
    seances: [
      { date: '2027-01-05', titre: 'VMA', details: '3 km échauffement + 6 x 1000 m à 3:20 récup 90 s + 2 km retour au calme' },
      { date: '05/01/2027', titre: 'Soir', distance: 6 },
      { date: '2027-01-10T08:00:00Z', titre: 'Sortie longue', distance_km: 20, allure: '4:50' },
    ],
  });
  assert.equal(r.name, 'Prépa');
  assert.equal(r.workouts.length, 3); // deux séances le 5 janvier, gardées séparées
  assert.deepEqual([r.workouts[0].date, r.workouts[1].date, r.workouts[1].at], ['2027-01-05', '2027-01-05', 's']);
  assert.equal(r.twice, 1);
  assert.match(L(r, 0), /6 × \(1 km 3:18–3:22 \/km, puis 1 min 30/);
  assert.equal(r.workouts[2].kind, 'L');
  assert.equal(r.workouts[2].km, 20);
});
test('semaines et jours nommés, repos ignorés', () => {
  const r = go({
    plan: {
      titre: 'Plan IA',
      semaines: [
        {
          semaine: 1,
          seances: [
            { jour: 'Mardi', type: 'Fractionné', description: '10 x 400 m à 3:10, récup 1 min' },
            { jour: 'Mercredi', type: 'Repos' },
            { jour: 'Dimanche', type: 'Sortie longue', distance: '18 km' },
          ],
        },
        { semaine: 2, seances: [{ jour: 'mardi', type: 'Footing', duree: '50 min' }] },
      ],
    },
  });
  assert.deepEqual(
    r.workouts.map(w => w.date),
    ['2026-12-29', '2027-01-03', '2027-01-05'],
  );
  assert.equal(r.rest, 1);
  assert.match(L(r, 0), /10 × \(400 m 3:08–3:12/);
});
test('jours en clés, avec date de début', () => {
  const r = go({
    start_date: '2027-01-04',
    weeks: [
      { monday: 'Rest', tuesday: 'warm up 2 km + 5 x 1 km @ 3:30 recovery 90 s + cool down 2 km', sunday: 'Long run 16 km easy' },
      { tuesday: { title: 'Easy run', distance_km: 9 } },
    ],
  });
  assert.deepEqual(
    r.workouts.map(w => w.date),
    ['2027-01-05', '2027-01-10', '2027-01-12'],
  );
  assert.match(L(r, 0), /Échauffement : 2 km.*5 × \(1 km 3:28–3:32 \/km, puis 1 min 30.*Retour au calme : 2 km/);
});
test('étapes décrites par des objets', () => {
  const r = go([
    {
      date: '2027-01-06',
      name: 'Seuil',
      steps: [
        { type: 'warmup', distance: '3 km' },
        { type: 'interval', repetitions: 3, distance: 2000, pace: '3:38', recovery: 120 },
        { type: 'cooldown', duration: 10 },
      ],
    },
  ]);
  assert.match(L(r, 0), /Échauffement : 3 km.*3 × \(2 km 3:36–3:40 \/km, puis 2 min.*Retour au calme : 10 min/);
});
test('JSON avec petits défauts ou texte autour', () => {
  assert.equal(go('Voici ton plan :\n[{"date":"2027-01-05","titre":"Footing","distance":10}]').workouts.length, 1);
  assert.equal(go('{\n // plan\n "seances":[{"date":"2027-01-05","titre":"Footing","distance":10,},]}').workouts[0].km, 10);
  assert.throws(() => go('{"seances":[{"date":"2027'), /incomplet ou abîmé/);
  assert.throws(() => go({ hello: 'monde' }), /aucune séance/);
  assert.throws(() => go('%PDF-1.7 …'), /PDF/);
});
test('page web sans données : son texte est lu', () => {
  const r = go(
    '<!doctype html><html><body><table><tr><td>05/01/2027</td><td>VMA</td><td>3 km échauffement + 5 x 1000 m à 3:20 récup 90 s</td></tr></table></body></html>',
  );
  assert.equal(r.workouts[0].title, 'VMA');
});

test('séance décrite par des clés libres', () => {
  const r = go({
    seances: [
      {
        date: '2027-01-07',
        type: 'Seuil',
        details: { echauffement: '3 km', corps: '3 x 3 km à 3:40 récup 2 min', retour_au_calme: '2 km' },
      },
    ],
  });
  assert.match(L(r, 0), /Échauffement : 3 km.*3 × \(3 km 3:38–3:42 \/km, puis 2 min.*Retour au calme : 2 km/);
});
test('page exportée dont un commentaire cite le repère des données', () => {
  const d = JSON.stringify({
    weeks: [{ m: '2027-01-04', name: 'Semaine 1', days: [{ k: 'E', t: 'Footing facile', km: 10, steps: ['10 km à 4:35–5:00'] }] }],
  });
  const r = go(
    `<!DOCTYPE html>\n<!-- données dans <script type="application/json" id="app-data">. --><html><body><script type="application/json" id="app-data">${d}</script><script>x()</script></body></html>`,
  );
  assert.equal(r.workouts.length, 1);
});
