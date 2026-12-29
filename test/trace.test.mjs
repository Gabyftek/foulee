import test from 'node:test';
import assert from 'node:assert/strict';
import { fitActivity, zip } from './fit-activite.mjs';
import { parseFit, readFiles } from '../public/lib/fit.js';
import * as T from '../public/lib/trace.js';
const ab = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength),
  file = o => ab(fitActivity({ start: 1798446505, km: 10, sec: 3000, hr: 150, ...o }));
test('points : positions, FC, distance, heure', () => {
  const r = parseFit(file({ gps: true, reps: true }), true),
    p = r.points;
  assert.equal(p.length, 3001);
  assert.equal(p[0].t, 1798446505);
  assert.ok(Math.abs(p[0].lat - 45.76) < 0.001 && Math.abs(p[0].lon - 4.8362) < 0.001);
  assert.ok(Math.abs(p[0].alt - 210) < 1);
  // Sans la demande, rien de plus, et les tours sont inchangés.
  const s = parseFit(file({ gps: true, reps: true }));
  assert.equal(s.points, undefined);
  assert.deepEqual(s.laps, r.laps);
});
test('allure, FC et bilan d’un passage', () => {
  const t = T.build(parseFit(file({ gps: true, reps: true }), true).points),
    p = T.paces(t, 15);
  const quick = T.at(t.s, 1000),
    slow = T.at(t.s, 1140);
  assert.ok(p[quick] < 260 && p[slow] > 320, `${p[quick]} ${p[slow]}`);
  const x = T.stats(t, 0, t.m.length - 1);
  assert.equal(x.s, 3000);
  assert.ok(Math.abs(x.pace - (3000 / t.m.at(-1)) * 1000) < 0.01);
  assert.ok(x.up > 70 && x.up < 100, String(x.up));
  assert.ok(x.hr > 145 && x.hr < 175 && x.max >= x.hr);
  assert.ok(T.cloud(t, 0, t.m.length - 1, 20).length > 100);
});
test('pause retirée du temps couru, arrêt sans allure', () => {
  const P = Array.from({ length: 200 }, (_, i) => ({ t: 1000 + i + (i > 99 ? 600 : 0), d: i * 3, hr: 140 })),
    t = T.build(P);
  assert.equal(t.s.at(-1), 199);
  assert.equal(t.at, null);
  assert.equal(t.alt, null);
  const Q = Array.from({ length: 200 }, (_, i) => ({ t: 1000 + i, d: i < 100 ? i * 3 : 300, hr: 140 }));
  assert.equal(T.paces(T.build(Q), 15)[180], null);
});
test('distance déduite du GPS si la montre ne la donne pas', () => {
  const P = Array.from({ length: 100 }, (_, i) => ({ t: 1000 + i, lat: 45 + i * 0.00003, lon: 5, hr: 140 }));
  assert.ok(Math.abs(T.build(P).m.at(-1) - 330) < 5);
});
test('archive Garmin et export GPX', async () => {
  const [b] = await readFiles(new Blob([zip('1_ACTIVITY.fit', fitActivity({ start: 1798446505, km: 5, sec: 1500, gps: true }))])),
    g = T.gpx('Tour & retour', T.build(parseFit(b, true).points));
  assert.equal(g.match(/<trkpt/g).length, 1501);
  assert.match(g, /Tour &amp; retour/);
  assert.match(g, /<gpxtpx:hr>150</);
});
test('fichier sans points', () => assert.throws(() => T.build([]), /points détaillés/));
