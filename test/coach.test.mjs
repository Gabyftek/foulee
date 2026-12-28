import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../public/lib/plan.js';
import * as C from '../public/lib/coach.js';
import { derive } from '../public/lib/context.js';
const { addDays } = P,
  T = process.env.COACH_T || '2027-02-10', // un mercredi
  ref = { m: 10000, sec: 2400 };
/* Un plan de semi commencé six semaines plus tôt, avec les sorties que « run » décrit. */
function scene(run = () => 1, o = {}) {
  const start = addDays(P.monday(T), -42),
    race = addDays(P.monday(T), 55),
    g = P.generate({ goal: 'semi', start, raceDate: race, ref, days: 5, longDay: 6, km: 50, lthr: 170, target: 5200 });
  const workouts = g.workouts.map((w, i) => ({ ...w, id: 'w' + i })),
    e = (g.paces.E[0] + g.paces.E[1]) / 2,
    runs = [];
  for (const w of workouts.filter(w => w.date < T)) {
    const f = run(w);
    if (!f) continue;
    const laps = P.flat(w.steps).map(s => {
      const p = (s.p ? (s.p[0] + s.p[1]) / 2 : s.t === 'rec' ? e * 1.25 : e * 1.02) * (s.t === 'work' ? f : 1),
        m = s.m ?? Math.round((s.s / p) * 1000),
        hr = s.t === 'work' ? o.hr || 164 : 138;
      return [m, Math.round((m / 1000) * p), hr, hr + 4, Math.round(p), 0, 0];
    });
    const m = laps.reduce((x, l) => x + l[0], 0),
      sec = laps.reduce((x, l) => x + l[1], 0);
    runs.push({ id: 'r' + w.date, source: 'coros', date: w.date, km: m / 1000, sec, hr: 142, hrmax: 170, laps, meta: {} });
  }
  const S = {
    user: { profile: { lthr: 170 } },
    plans: [
      {
        id: 'p',
        active: true,
        created: Date.parse(start) / 1000,
        name: 'Semi',
        goal: 'semi',
        raceDate: race,
        target: 5200,
        race: g.race,
        paces: g.paces,
        weeks: g.weeks,
        ...o.plan,
      },
    ],
    workouts,
    runs,
    daily: o.daily || {},
    comments: [],
    coros: { synced: Date.parse(T + 'T09:00:00Z') / 1000, error: null },
  };
  return S;
}
const look = (S, t = T) => C.review(S, derive(S, t), t);
const valid = (S, r) => {
  const W = S.workouts.map(w => r.ws.find(x => x.id === w.id) || w),
    D = W.filter(w => !w.skipped).map(w => w.date);
  assert.equal(new Set(W.map(w => w.date)).size, W.length, 'deux séances le même jour');
  assert.ok(D.length);
  for (const w of r.ws) {
    assert.ok(w.km > 0 && w.sec > 0 && w.steps.length, w.title);
    P.flat(w.steps).forEach(s => {
      assert.ok(Number.isInteger(s.m ?? s.s) && (s.m ?? s.s) > 0);
      if (s.p) assert.ok(s.p.every(Number.isInteger) && s.p[0] <= s.p[1]);
    });
    assert.notEqual(w.kind, 'C');
  }
};
export { scene, look };
test('plan tenu : rien à changer', () => {
  const r = look(scene());
  assert.equal(r.prop, null);
  assert.equal(r.tone, 'good', r.title);
});
test('sans plan : pas de coach', () => {
  const S = scene();
  S.plans = [];
  assert.equal(look(S), null);
});
test('séances trop lentes : allures ralenties, allure de course intacte', () => {
  const S = scene(w => (w.kind === 'Q' ? 1.05 : 1), { hr: 168 }),
    r = look(S).prop;
  assert.equal(r.kind, 'allures');
  valid(S, r);
  const X = derive(S, T);
  for (const w of r.ws) {
    const o = S.workouts.find(x => x.id === w.id);
    P.flat(w.steps).forEach((s, i) => {
      const b = P.flat(o.steps)[i];
      if (s.t !== 'work' || !s.p) return assert.deepEqual(s, b);
      if (/allure course/.test(o.title)) assert.deepEqual(s.p, b.p);
      else if (o.kind === 'Q') assert.ok(s.p[0] > b.p[0] && s.p[0] < b.p[0] * 1.035);
    });
  }
  assert.ok(r.meta.paces.T > X.plan.paces.T);
  assert.deepEqual(r.meta.paces.E, X.plan.paces.E);
});
test('séances plus rapides, FC maîtrisée : allures accélérées de 2 % au plus', () => {
  const S = scene(w => (w.kind === 'Q' ? 0.97 : 1), { hr: 158 }),
    r = look(S).prop;
  assert.equal(r?.kind, 'allures');
  assert.equal(r.tone, 'good');
  assert.ok(r.meta.paces.T < S.plans[0].paces.T && r.meta.paces.T >= S.plans[0].paces.T * 0.975);
});
test('plus rapide mais FC trop haute : on n’accélère pas', () => {
  const r = look(scene(w => (w.kind === 'Q' ? 0.97 : 1), { hr: 182 })).prop;
  assert.ok(r?.kind !== 'allures');
});
test('chaleur ou grand vent : les séances lentes ne comptent pas', () => {
  const S = scene(w => (w.kind === 'Q' ? 1.05 : 1), { hr: 168 });
  S.runs.forEach(r => (r.meta = { at: 1, wx: [30, 32, 50, 5] }));
  assert.equal(look(S).prop, null);
});
test('séance clé manquée : décalée loin des autres efforts', () => {
  const S = scene();
  const hard = S.workouts.filter(w => w.date < addDays(T, -3) && w.kind !== 'E').at(-1);
  S.runs = S.runs.filter(r => r.date !== hard.date);
  for (let i = 1; i < 4; i++) {
    const t = addDays(hard.date, i);
    S.runs = S.runs.filter(r => r.date < t);
    S.coros.synced = Date.parse(t + 'T09:00:00Z') / 1000;
    const r = look(S, t).prop;
    if (!r) continue;
    assert.equal(r.kind, 'decale');
    valid(S, r);
    const W = S.workouts.map(w => r.ws.find(x => x.id === w.id) || w),
      n = W.find(w => w.id === hard.id);
    assert.ok(n.date >= t);
    for (const o of [-1, 1]) assert.ok(!W.some(w => w.date === addDays(n.date, o) && w.kind !== 'E' && !w.skipped && w.date >= t));
  }
});
test('montre pas encore relue : rien n’est déclaré manqué', () => {
  const S = scene(w => w.date < addDays(T, -8));
  S.coros.synced = Date.parse(addDays(T, -8) + 'T09:00:00Z') / 1000;
  assert.equal(look(S).prop, null);
});
test('coupure : reprise en douceur, sans séance dure la première semaine', () => {
  const S = scene(w => w.date < addDays(T, -9)),
    r = look(S).prop;
  assert.equal(r.kind, 'reprise');
  valid(S, r);
  assert.ok(r.ws.filter(w => w.date < addDays(T, 7)).every(w => w.kind === 'E'));
  const f = C.effect(S, r);
  assert.ok(f.after < f.before * 0.9, JSON.stringify(f));
});
test('douleur : repos puis footings, avant toute autre règle', () => {
  const S = scene(w => w.date < addDays(T, -9), { daily: { [T]: { feel: { pain: true } } } }),
    r = look(S).prop;
  assert.equal(r.kind, 'douleur');
  assert.ok(r.ws.filter(w => w.date <= addDays(T, 1)).every(w => w.skipped));
});
test('fatigue : semaine allégée, sans supprimer de séance', () => {
  const daily = {};
  for (let i = 0; i < 5; i++) daily[addDays(T, -i)] = { hrvState: 'low', hrv: 40, feel: { legs: 2, energy: 2 } };
  const S = scene(() => 1, { daily }),
    r = look(S).prop;
  assert.equal(r.kind, 'fatigue');
  valid(S, r);
  assert.ok(r.ws.every(w => !w.skipped && w.date <= addDays(T, 6)));
});
test('beaucoup de séances sautées : volume plafonné', () => {
  let n = 0;
  const S = scene(w => (w.date < addDays(T, -14) ? 1 : n++ % 2 ? 1 : 0)),
    r = look(S).prop;
  assert.equal(r?.kind, 'volume', r?.kind);
  valid(S, r);
});
test('une réponse, oui ou non, fait taire la proposition', () => {
  for (const ok of [true, false]) {
    const S = scene(w => w.date < addDays(T, -9)),
      r = look(S).prop;
    S.plans[0].coach = C.remember(S.plans[0], r, ok, T);
    if (ok) S.workouts = S.workouts.map(w => r.ws.find(x => x.id === w.id) || w);
    assert.notEqual(look(S).prop?.kind, 'reprise');
  }
});
test('dix derniers jours : ni rattrapage ni changement d’allure', () => {
  const S = scene(w => (w.kind === 'Q' ? 1.05 : 1), { hr: 168 });
  S.plans[0].raceDate = addDays(T, 9);
  assert.equal(look(S).prop, null);
});
test('consigne tirée de la dernière séance du même genre', () => {
  const S = scene(w => (w.kind === 'Q' ? 1.05 : 1), { hr: 168 }),
    X = derive(S, T),
    w = S.workouts.find(x => x.date >= T && x.kind === 'Q');
  assert.match(C.cue(S, X, w, T), /dernière fois/);
});
