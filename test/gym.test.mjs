import test from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../public/lib/gym.js';
import { match } from '../public/lib/analysis.js';
test('séances prêtes valides', () => {
  for (const r of G.READY) {
    const c = G.clean(r);
    assert.ok(c.min >= 5 && c.min <= 60, `${r.title} ${c.min}`);
    assert.ok(G.zonesOf(r.items).length);
  }
  assert.equal(new Set(G.EXOS.map(e => e.n)).size, G.EXOS.length);
});
test('programme écrit en texte', () => {
  const r = G.parse(`Bloc 1
1. Squats 3x12 à 20 kg, repos 1 min 30
- Planche : 3 x 45 s
Fentes avant 3 séries de 10 par jambe (repos 60 s)
4 x 8 Développé couché 27,5kg
Gainage dynamique 2 min
Truc 12 bidule`);
  assert.deepEqual(r.items[0], { n: 'Squat', sets: 3, r: 12, rest: 90, kg: 20 });
  assert.deepEqual(r.items[1], { n: 'Planche', sets: 3, s: 45, rest: 45 });
  assert.deepEqual(r.items[2], { n: 'Fente avant', sets: 3, r: 10, rest: 60, side: true });
  assert.deepEqual(r.items[3], { n: 'Développé couché', sets: 4, r: 8, rest: 45, kg: 27.5 });
  assert.deepEqual(r.items[4], { n: 'Gainage dynamique', sets: 1, s: 120, rest: 45 });
  assert.deepEqual(r.bad, ['Truc 12 bidule']);
});
test('ce qui est écrit se relit', () => {
  for (const r of G.READY) assert.deepEqual(G.parse(r.items.map(G.line).join('\n')).items.map(G.line), r.items.map(G.line));
});
test('séance refusée si incomplète', () => {
  assert.throws(() => G.clean({ title: 'x', items: [] }), /exercice/);
  assert.throws(() => G.clean({ title: 'x', items: [{ n: 'Squat', sets: 3 }] }), /répétitions/);
  assert.equal(G.clean({ title: 'x', items: [{ n: 'S', sets: 3, r: 5, evil: 1 }], evil: 1 }).evil, undefined);
});
test('mode guidé : côtés, repos, pas de repos à la fin', () => {
  const L = G.script([
    { n: 'A', sets: 2, r: 5, rest: 20, side: true },
    { n: 'B', sets: 1, s: 30, rest: 60 },
  ]);
  assert.deepEqual(
    L.map(x => x.k),
    ['go', 'go', 'rest', 'go', 'go', 'rest', 'go'],
  );
  assert.equal(L[5].next.n, 'B');
});
test('faite d’après la montre, une seule fois', () => {
  const d = G.gymDone(
    [
      { id: 'a', date: '2026-01-01' },
      { id: 'b', date: '2026-01-01' },
    ],
    [{ kind: 'renfo', date: '2026-01-01', sec: 1800 }],
  );
  assert.ok(d.a && !d.b);
});
/* ---------- Plusieurs courses le même jour ---------- */
const w = (id, date, km, o = {}) => ({ id, date, km, kind: 'E', steps: [], ...o }),
  r = (id, date, km, start = 0) => ({ id, date, km, sec: km * 300, hr: 140, hrmax: 150, start, laps: [] });
test('une séance, plusieurs fichiers : tout compte si c’est le prévu', () => {
  const m = match(
    [w('a', '2026-01-05', 12)],
    [r('1', '2026-01-05', 3, 1), r('2', '2026-01-05', 7, 2), r('3', '2026-01-05', 2, 3)],
    '2026-01-10',
  );
  assert.equal(m.a.ids.length, 3);
});
test('une séance et un footing en plus : le footing reste à part', () => {
  const m = match([w('a', '2026-01-05', 12)], [r('1', '2026-01-05', 12.2, 1), r('2', '2026-01-05', 6, 2)], '2026-01-10');
  assert.deepEqual(m.a.ids, ['1']);
});
test('deux séances, deux sorties : chacune la sienne, dans n’importe quel ordre', () => {
  const m = match(
    [w('a', '2026-01-05', 14), w('b', '2026-01-05', 6)],
    [r('1', '2026-01-05', 6.1, 1), r('2', '2026-01-05', 14.3, 2)],
    '2026-01-10',
  );
  assert.deepEqual([m.a.ids, m.b.ids], [['2'], ['1']]);
});
test('deux séances, une seule sortie : la plus proche', () => {
  const m = match([w('a', '2026-01-05', 14), w('b', '2026-01-05', 6)], [r('1', '2026-01-05', 6.1, 1)], '2026-01-10');
  assert.ok(!m.a && m.b);
});
test('même distance : le moment de la journée départage', () => {
  const m = match(
    [w('a', '2026-01-05', 8, { at: 's' }), w('b', '2026-01-05', 8, { at: 'm' })],
    [r('1', '2026-01-05', 8, 1), r('2', '2026-01-05', 8, 2)],
    '2026-01-10',
  );
  assert.deepEqual([m.a.ids, m.b.ids], [['2'], ['1']]);
});
test('échauffement à part, deux séances', () => {
  const m = match(
    [w('a', '2026-01-05', 12), w('b', '2026-01-05', 6)],
    [r('1', '2026-01-05', 9.5, 1), r('2', '2026-01-05', 2.4, 2), r('3', '2026-01-05', 6, 3)],
    '2026-01-10',
  );
  assert.deepEqual([m.a.ids, m.b.ids], [['1', '2'], ['3']]);
});
test('deux séances et un footing en plus : il reste à part', () => {
  const m = match(
    [w('a', '2026-01-05', 12), w('b', '2026-01-05', 6)],
    [r('1', '2026-01-05', 12, 1), r('2', '2026-01-05', 6, 2), r('3', '2026-01-05', 5, 3)],
    '2026-01-10',
  );
  assert.deepEqual([m.a.ids, m.b.ids], [['1'], ['2']]);
});
