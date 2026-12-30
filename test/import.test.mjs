import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import * as I from '../public/lib/import.js';
import * as P from '../public/lib/plan.js';
import * as A from '../public/lib/analysis.js';
import { workoutFit } from '../public/lib/workoutfit.js';
const c = { today: '2026-12-28', start: '2026-12-28', ePace: 288, paces: P.paces(P.vdot(10000, 2102)), semi: 216 };
const S = t => I.parseSession(t, c),
  g = r => r.steps.find(s => s.rep);
test('écritures de séances', () => {
  let r = S('3 km échauffement + 5 × 1200 m à 3:20 récup 90 s + 2 km retour au calme');
  assert.deepEqual(
    r.steps.map(s => s.t || 'rep'),
    ['warm', 'rep', 'cool'],
  );
  assert.deepEqual(g(r), {
    rep: 5,
    sets: [
      { t: 'work', m: 1200, p: [198, 202], hr: null },
      { t: 'rec', s: 90, p: null, hr: null },
    ],
  });
  assert.deepEqual(r.bad, []);
  assert.equal(g(S("10x1'/1' à 110% VMA")).sets[1].s, 60);
  assert.ok(g(S("10x1'/1' à 110% VMA")).sets[0].p[0] < 200);
  assert.equal(g(S('12 x 30/30')).sets[0].s, 30);
  assert.equal(g(S('10x1/1 à 110%vma')).sets[0].s, 60);
  assert.equal(S('2 x (6 x 30/30) récup 3 min').steps.length, 3);
  r = S("6 x 1000 m à 3'20, r=1'30");
  assert.equal(g(r).sets[1].s, 90);
  assert.deepEqual(g(r).sets[0].p, [198, 202]);
  r = S('10 km footing facile + 6 lignes droites de 100 m');
  assert.equal(r.steps[0].m, 10000);
  assert.equal(g(r).sets[0].m, 100);
  assert.equal(S('1h30 footing').steps[0].s, 5400);
  assert.equal(S('45 min EF').steps[0].s, 2700);
  r = S('22 km, 5 derniers km à 3:55');
  assert.equal(r.steps.at(-1).m, 5000);
  assert.equal(g(S('3 x (1000 m à 3:20 + 400 m à 3:05) récup 2 min')).sets.length, 3);
  assert.equal(g(S('8 x 45 s en côte récup 90 s')).sets[0].p, null);
  assert.equal(S('3 x 3 km au seuil récup 2 min').steps[0].sets[0].p.length, 2);
});
test('texte par dates et par semaines', () => {
  let r = I.parsePlan(
    'Mon plan\n2027-01-05 | VMA | 3 km échauffement + 6 x 1000 m à 3:20 récup 90 s + 2 km retour au calme\n06/01/2027 : 10 km facile\njeudi 7 janvier : Repos\nDimanche 10 janvier : Sortie longue : 22 km facile',
    c,
  );
  assert.deepEqual(
    r.workouts.map(w => [w.date, w.kind]),
    [
      ['2027-01-05', 'Q'],
      ['2027-01-06', 'E'],
      ['2027-01-10', 'L'],
    ],
  );
  assert.equal(r.rest, 1);
  r = I.parsePlan(
    '## Semaine 1\n- Mardi : 6 × 1000 m à 3:20, récup 90 s\n- **Jeudi** : 10 km footing\nSemaine 2\n| Mardi | 12 km facile |',
    c,
  );
  assert.deepEqual(
    r.workouts.map(w => w.date),
    ['2026-12-29', '2026-12-31', '2027-01-05'],
  );
  r = I.parsePlan('date,titre,seance\n2027-02-01,Footing,"10 km facile, 4 lignes droites"', c);
  assert.equal(r.workouts[0].steps.length, 2);
  assert.throws(() => I.parsePlan('bonjour', c));
  assert.throws(() => I.parsePlan('{"a":1}', c));
});
test('aller-retour JSON', () => {
  const g = P.generate({
    goal: '10k',
    days: 4,
    km: 40,
    longDay: 6,
    start: '2026-12-28',
    raceDate: '2027-02-28',
    ref: { m: 10000, sec: 2700 },
  });
  const r = I.parsePlan(I.exportPlan({ name: 'X', raceDate: '2027-02-28', weeks: g.weeks }, g.workouts), c);
  assert.deepEqual(r.workouts, g.workouts);
});
test('évaluation', () => {
  const w = I.build('2027-01-05', '', '3 km échauffement + 3 x 2 km à 3:40 récup 2 min + 2 km retour au calme', c).w,
    lap = (m, p, hr, ad = p, up = 0) => [m, Math.round((m * p) / 1000), hr, hr + 5, ad, up, 0],
    run = L => [{ date: w.date, km: L.reduce((t, l) => t + l[0], 0) / 1000, sec: L.reduce((t, l) => t + l[1], 0), hr: 165, laps: L }],
    ctx = { lthr: 185, ePace: 288, T: 218 };
  const ok = A.dayTotal(
    run([
      lap(3000, 290, 140),
      lap(1000, 220, 178),
      lap(1000, 221, 181),
      lap(400, 330, 160),
      lap(1000, 235, 180, 220, 25),
      lap(1000, 219, 182),
      lap(400, 330, 160),
      lap(2000, 220, 183),
      lap(2000, 300, 150),
    ]),
  );
  const e = A.evaluate(w, ok, ctx);
  assert.equal(e.C.length, 3);
  assert.ok(e.v >= 95, JSON.stringify(e));
  assert.equal(ok.up, 25);
  const rp = A.reps(w, ok, ctx);
  assert.deepEqual(
    rp.map(r => r.m),
    [2000, 2000, 2000],
  );
  assert.ok(rp.every(r => r.d === 0));
  const slow = A.dayTotal(run([lap(3000, 290, 140), lap(2000, 232, 178), lap(400, 330, 160), lap(2000, 233, 180)]));
  const f = A.evaluate(w, slow, { ...ctx, crit: 'allure' });
  assert.ok(f.v < 60 && f.by === 'allure', JSON.stringify(f));
  assert.equal(A.reps(w, slow, ctx)[2].miss, true);
});
test('fichier Garmin', async () => {
  const { Decoder, Stream } = await import('@garmin/fitsdk');
  const w = I.build('2027-01-05', 'Été 5 × 1200 m', '3 km échauffement + 5 x 1200 m à 3:20 récup 90 s + 2 km retour au calme', c).w,
    d = new Decoder(Stream.fromByteArray([...workoutFit(w)]));
  assert.ok(d.isFIT() && d.checkIntegrity());
  const { messages: m, errors } = d.read();
  assert.equal(errors.length, 0);
  assert.equal(m.workoutMesgs[0].wktName, 'Été 5 × 1200 m');
  const s = m.workoutStepMesgs;
  assert.equal(s.length, 5);
  assert.equal(s[1].durationDistance ?? s[1].durationValue, s[1].durationDistance ? 1200 : 120000);
  assert.equal(s[3].durationType, 'repeatUntilStepsCmplt');
  assert.equal(s[3].repeatSteps ?? s[3].targetValue, 5);
});
test('texte et blocs : aller-retour sans perte', () => {
  for (const t of [
    'échauffement lap\n6 x 800 m à 3:15 récup 75 s\n2 km retour au calme',
    '3 km échauffement lap\n5 x 1200 m à 3:18-3:22 récup lap\n10 min retour au calme',
    '16 km facile à 4:35-4:55 138-160 bpm\n4 km à 3:58-4:02',
    '4 x (2 km à 3:36-3:40 + 90 s récup + 200 m à 3:00-3:04 + 2 min récup)',
    '20 min facile\n8 x 30 s récup 60 s',
  ]) {
    const a = S(t);
    assert.deepEqual(a.bad, [], t);
    const u = I.toText(a.steps),
      b = S(u);
    assert.deepEqual(b.bad, [], u);
    assert.deepEqual(b.steps, a.steps, `${t} => ${u}`);
  }
  const l = S('échauffement lap\n6 x 800 m à 3:15 récup 75 s').steps;
  assert.equal(l[0].lap, true);
  assert.equal(l[0].t, 'warm');
  assert.ok(!l[1].sets.some(x => x.lap));
});
test('le texte des séances générées se relit à l’identique', () => {
  let bad = [];
  const seen = new Set();
  for (const goal of Object.keys(P.GOALS).filter(g => !P.GOALS[g].cross)) {
    const r = P.generate({
      goal,
      days: 6,
      km: 60,
      longDay: 6,
      start: '2026-12-28',
      raceDate: goal === 'forme' ? null : '2027-04-18',
      raceKm: 30,
      ref: { m: 10000, sec: 2400 },
      lthr: 170,
    });
    for (const w of r.workouts) {
      const u = I.toText(w.steps);
      if (seen.has(u)) continue;
      seen.add(u);
      const b = S(u);
      const n = x => JSON.stringify(P.flat(x).map(s => [s.m, s.s, s.p, /warm|cool/.test(s.t) ? 'easy' : s.t]));
      if (b.bad.length || n(b.steps) !== n(w.steps)) bad.push(u.replace(/\n/g, ' | ') + ' => ' + I.toText(b.steps).replace(/\n/g, ' | '));
    }
  }
  assert.deepEqual(bad.slice(0, 6), [], String(bad.length));
});
