import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../public/lib/route.js';
import * as P from '../public/lib/plan.js';
import * as A from '../public/lib/analysis.js';
import { workoutFit } from '../public/lib/workoutfit.js';
const A0 = [45.7448, 4.2275];
test('distance et tracé compressé', () => {
  const L = Array.from({ length: 400 }, (_, i) => R.toward(A0, i * 3, 50 + i));
  assert.ok(Math.abs(R.dist(A0, R.toward(A0, 90, 1000)) - 1000) < 1);
  const M = R.decode(R.encode(L));
  assert.equal(M.length, L.length);
  M.forEach((p, i) => assert.ok(R.dist(p, L[i]) < 1.2));
  assert.throws(() => R.decode('\u0001'));
});
test('impasses retirées', () => {
  const p = i => R.toward(A0, 0, i * 100),
    q = i => R.toward(p(3), 90, i * 100),
    L = [p(0), p(1), p(2), p(3), q(1), q(2), q(1), p(3), p(4)];
  assert.equal(R.despur(L).length, 5);
});
test('boucle à la bonne distance, même avec des rues sinueuses', async () => {
  // Faux réseau : chaque liaison est plus longue que la ligne droite.
  for (const detour of [1.05, 1.3, 1.7])
    for (const km of [5, 12, 30]) {
      let n = 0;
      const r = await R.loop(A0, km * 1000, 40, async P => {
        n++;
        const out = [P[0]];
        for (let i = 1; i < P.length; i++) {
          const d = R.dist(P[i - 1], P[i]),
            m = [(P[i - 1][0] + P[i][0]) / 2, (P[i - 1][1] + P[i][1]) / 2];
          out.push(R.toward(m, i * 77, (d / 2) * Math.sqrt(detour * detour - 1)), P[i]);
        }
        return out;
      });
      assert.ok(r.off < 0.08, `${km} km, détour ${detour} : ${r.m}`);
      assert.ok(n <= 4);
    }
});
test('point de passage inséré au bon endroit', () => {
  const a = A0,
    v = [1, 2, 3].map(i => R.toward(a, 90, i * 1000)),
    b = R.toward(a, 90, 4000),
    p = R.toward(a, 88, 2500);
  assert.deepEqual(R.weave(a, v, b, p), [v[0], v[1], p, v[2]]);
  assert.deepEqual(R.weave(a, v, a, R.toward(a, 90, 2900), true).length, 3);
  assert.deepEqual(R.weave(a, [], b, p), [p]);
});
test('dénivelé sans le bruit', () => {
  assert.deepEqual(R.climb([100, 101, 100, 101, 100]), { up: 0, down: 0 });
  assert.deepEqual(R.climb([100, 110, 120, 105, 130]), { up: 45, down: 15 });
});
test('GPX écrit puis relu', () => {
  const L = Array.from({ length: 60 }, (_, i) => R.toward(A0, 60, i * 80)),
    x = R.gpx('Tour & « détour »', L, [300, 320, 310]),
    g = R.readGpx(x);
  assert.equal(g.name, 'Tour & « détour »');
  assert.equal(g.line.length, 60);
  assert.ok(Math.abs(R.length(g.line) - R.length(L)) < 5);
  assert.equal(R.even(g.line, g.alt, 3).map(Math.round).join(), '300,320,310');
  assert.throws(() => R.readGpx('<gpx></gpx>'));
});
test('bornes et vignette', () => {
  const L = Array.from({ length: 101 }, (_, i) => R.toward(A0, 0, i * 100));
  assert.deepEqual(
    R.marks(L).map(m => m.km),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
  );
  assert.equal(R.thumb(L).length, 48);
});
const w = {
  kind: 'Q',
  title: '6 × 1 km',
  why: '',
  date: '2027-01-05',
  steps: [
    { t: 'warm', m: 3000, p: null, hr: null, lap: true },
    {
      rep: 6,
      sets: [
        { t: 'work', m: 1000, p: [198, 202], hr: null },
        { t: 'rec', s: 90, p: null, hr: null, lap: true },
      ],
    },
    { t: 'cool', m: 2000, p: null, hr: null },
  ],
};
test('étape jusqu’au bouton Lap : COROS, fichier et texte', () => {
  const c = P.toCoros(w);
  assert.equal(c.sections[0].targetType, 4);
  assert.ok(!('targetValue' in c.sections[0]));
  assert.equal(c.sections[1].sets[1].targetType, 4);
  assert.equal(c.sections[2].targetValue, 2000);
  assert.match(P.stepLines(w.steps)[0], /bouton Lap/);
  assert.ok(workoutFit(w).length > 100);
  assert.ok(P.totals(w.steps, 300).km > 11);
});
test('un échauffement plus long que l’estimation n’abaisse pas la note', () => {
  const T = P.totals(w.steps, 300),
    run = km => ({ km, sec: km * 290, pace: 290, gap: 290, hr: 150, laps: [], up: 0, down: 0, adjusted: false }),
    x = { ...w, km: T.km, sec: T.sec },
    fixed = { ...x, steps: x.steps.map(({ lap, ...s }) => s) },
    d = (a, b) => A.evaluate(a, run(b), { ePace: 300 }).C[0].v;
  assert.equal(d(x, T.km + 2.8), 100);
  assert.ok(d(fixed, T.km + 5) < 100);
});
test('boucle la plus plate retenue', async () => {
  // Une colline au nord : les boucles vers le sud sont plates.
  const ask = async Q =>
      Q.flatMap((p, i) =>
        i
          ? Array.from({ length: 10 }, (_, k) => [
              Q[i - 1][0] + ((p[0] - Q[i - 1][0]) * (k + 1)) / 10,
              Q[i - 1][1] + ((p[1] - Q[i - 1][1]) * (k + 1)) / 10,
            ])
          : [p],
      ),
    h = async L => R.sample(L, 60).map(s => 340 + Math.max(0, s.p[0] - A0[0]) * 9000);
  const seen = [],
    r = await R.flattest(A0, 10000, 0, ask, h, i => seen.push(i));
  assert.ok(R.climb(r.alt).up < 40, String(R.climb(r.alt).up));
  assert.ok(Math.abs(r.m - 10000) < 900);
  assert.ok(seen.length >= 2 && seen.length <= 4);
});
test('morceau de tracé', () => {
  const L = Array.from({ length: 51 }, (_, i) => R.toward(A0, 0, i * 100)),
    c = R.cut(L, 1050, 2250);
  assert.ok(Math.abs(R.length(c) - 1200) < 2);
  assert.ok(Math.abs(R.dist(A0, c[0]) - 1050) < 2);
});
test('zone plate trouvée au bon endroit', async () => {
  // Relief : des vagues partout, sauf une plaine de 1,5 km vers le sud, à 2 km du départ.
  const line = async ([a, b]) =>
      Array.from({ length: 200 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / 199, a[1] + ((b[1] - a[1]) * i) / 199]),
    alt = async L => {
      const m = R.length(L);
      return R.sample(L, Math.max(20, Math.round(m / 30))).map(s => {
        const south = (A0[0] - s.p[0]) * 111195;
        return south > 2000 && south < 3500 ? 340 : 340 + 25 * Math.sin(s.d / 150);
      });
    };
  const r = await R.flatZone(A0, 1200, 2200, 0, line, alt);
  assert.ok(r.range < 2, JSON.stringify([r.from, r.to, r.range]));
  assert.ok(r.from >= 1950 && r.to <= 3550);
  assert.ok(Math.abs(R.length(r.go) - r.to) < 3);
  assert.ok(Math.abs(R.length(r.line) - 2 * r.to) < 6);
  assert.ok(R.dist(r.line[0], r.line.at(-1)) < 1);
  assert.equal(r.alt[0], r.alt.at(-1));
});
test('un virage serré pénalise une zone', () => {
  const p = i => R.toward(A0, 0, i * 50),
    q = i => R.toward(p(30), 100, i * 50),
    L = [...Array.from({ length: 31 }, (_, i) => p(i)), ...Array.from({ length: 40 }, (_, i) => q(i + 1))],
    w = R.flatWindow(L, Array(60).fill(300), 1000, 1100);
  assert.ok(w.to <= 1560 || w.from >= 1440, JSON.stringify(w));
});
test('horaires en français', async () => {
  const { hours } = await import('../public/lib/geo.js');
  assert.equal(hours('24/7'), 'ouvert en permanence');
  assert.equal(hours('Mo-Fr 08:00-22:00; Sa,Su 09:00-18:30; PH off'), 'lun-ven 8 h-22 h ; sam, dim 9 h-18 h 30 ; jours fériés fermé');
});
