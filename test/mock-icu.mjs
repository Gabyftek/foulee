// Faux Intervals.icu pour les tests : mêmes adresses, données inventées.
import http from 'node:http';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { fitActivity } from './fit-activite.mjs';
const PORT = 9913,
  ID = '42',
  SECRET = 'secret-de-test';
let codes = {},
  tokens = new Set(),
  n = 0,
  deny = '',
  calls = [];
const events = {},
  acts = [];
const day = i => new Date(Date.now() - i * 864e5).toISOString().slice(0, 10);
const add = (i, type, km, sec, o = {}, id = 'i' + (100 + acts.length)) => {
  const d = day(i);
  acts.push({
    id,
    type,
    name: 'Sortie ' + type,
    start_date: d + 'T07:00:00Z',
    start_date_local: d + 'T08:00:00',
    distance: km * 1000,
    moving_time: sec,
    elapsed_time: sec + 30,
    average_heartrate: 146,
    max_heartrate: 170,
    average_cadence: 86,
    icu_training_load: 55,
    ...o,
  });
};
for (let i = 1; i < 300; i += 3) add(i, i % 9 === 1 ? 'TrailRun' : 'Run', 9, 9 * 300);
add(2, 'Ride', 40, 5400, { average_watts: 180, weighted_average_watts: 200, icu_ftp: 250, average_cadence: 88 });
add(5, 'VirtualRide', 30, 3600, { trainer: true });
add(6, 'Swim', 1.5, 1900);
add(6, 'WeightTraining', 0, 1800);
acts.push({ id: '999', source: 'STRAVA', start_date_local: day(1) + 'T10:00:00' });
http
  .createServer((q, s) => {
    let raw = '';
    q.on('data', x => (raw += x)).on('end', () => {
      const u = new URL(q.url, 'http://x'),
        p = u.pathname,
        g = k => u.searchParams.get(k),
        J = (o, c = 200) => {
          s.writeHead(c, { 'Content-Type': 'application/json' });
          s.end(JSON.stringify(o));
        };
      if (p === '/_set') {
        if (g('revoke')) tokens = new Set();
        if (g('deny') != null) deny = g('deny');
        if (g('run')) add(0, 'Run', +g('run'), g('run') * 300);
        if (g('drop'))
          acts.splice(
            acts.findIndex(a => a.id === g('drop')),
            1,
          );
        return J({ events: Object.values(events), calls: calls.splice(0), tokens: tokens.size });
      }
      calls.push(`${q.method} ${p}${u.search}`);
      if (p === '/oauth/authorize') {
        const c = 'code' + ++n;
        codes[c] = { ch: g('code_challenge'), r: g('redirect_uri'), scope: g('scope') };
        const back = g('client_id') === ID ? `code=${c}` : 'error=access_denied';
        s.writeHead(302, { Location: `${g('redirect_uri')}?${back}&state=${g('state')}` });
        return s.end();
      }
      if (p === '/api/oauth/token') {
        const b = new URLSearchParams(raw),
          c = codes[b.get('code')];
        delete codes[b.get('code')];
        if (
          !c ||
          b.get('client_id') !== ID ||
          b.get('client_secret') !== SECRET ||
          createHash('sha256').update(b.get('code_verifier')).digest('base64url') !== c.ch
        )
          return J({ error: 'invalid' }, 400);
        const t = 'jeton-icu-' + ++n;
        tokens.add(t);
        return J({ token_type: 'Bearer', access_token: t, scope: c.scope, athlete: { id: 'i1', name: 'Test' } });
      }
      const tok = (q.headers.authorization || '').slice(7);
      if (!tokens.has(tok)) return J({ error: 'Unauthorized' }, 401);
      if (deny && p.includes(deny)) return J({ error: 'Forbidden' }, 403);
      if (p === '/api/v1/disconnect-app' && q.method === 'DELETE') {
        tokens.delete(tok);
        return J({});
      }
      if (p === '/api/v1/athlete/0/activities')
        return J(acts.filter(a => a.start_date_local >= g('oldest') && a.start_date_local.slice(0, 10) <= g('newest').slice(0, 10)));
      if (p === '/api/v1/athlete/0/wellness') {
        const L = [];
        for (let d = g('oldest'); d <= g('newest'); d = new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10))
          L.push({ id: d, restingHR: 51, hrv: null, sleepSecs: 27000, vo2max: 54.2 });
        return J(L);
      }
      const f = p.match(/^\/api\/v1\/activity\/(\w+)\/fit-file$/);
      if (f) {
        const a = acts.find(x => x.id === f[1]);
        if (!a) return J({}, 404);
        s.writeHead(200, { 'Content-Type': 'application/octet-stream' });
        return s.end(
          gzipSync(
            Buffer.from(fitActivity({ start: Date.parse(a.start_date) / 1000, km: a.distance / 1000, sec: a.moving_time, hr: 146 })),
          ),
        );
      }
      if (p === '/api/v1/athlete/0/events/bulk' && q.method === 'POST' && g('upsert') === 'true')
        return J(JSON.parse(raw).map(e => (events[e.external_id] = { id: ++n, ...e })));
      if (p === '/api/v1/athlete/0/events/bulk-delete' && q.method === 'PUT') {
        const L = JSON.parse(raw).filter(e => events[e.external_id]);
        L.forEach(e => delete events[e.external_id]);
        return J({ eventsDeleted: L.length });
      }
      J({ error: 'Not found' }, 404);
    });
  })
  .listen(PORT, '127.0.0.1');
