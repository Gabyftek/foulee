// Faux service Garmin (API personnelle) pour les tests : mêmes adresses, données inventées.
import http from 'node:http';
import { fitActivity, zip } from './fit-activite.mjs';
const PORT = 9912,
  KEY = 'cle-garmin-de-test-123';
let tokens = new Set(),
  n = 0,
  revoked = false,
  denyHealth = false,
  calls = [];
const day = i => new Date(Date.now() - i * 864e5).toISOString().slice(0, 10);
const runs = [];
const add = (i, km, id = 7000000 + runs.length, type = 'running') => {
  const d = day(i),
    start = i ? Math.floor(Date.parse(d + 'T07:00:00Z') / 1000) : Math.floor(Date.now() / 1000) - 5000,
    sec = Math.round(km * 295);
  runs.push({ id, d, start, km, sec, type });
};
for (let i = 1; i < 200; i += 2)
  add(i, 8 + (i % 6), 7000000 + i, i % 14 === 1 ? 'trail_running' : i % 10 === 3 ? 'treadmill_running' : 'running');
const stamp = s => new Date(s * 1000).toISOString().slice(0, 19).replace('T', ' ');
const row = r => ({
  activityId: r.id,
  activityName: 'Lyon Course à pied',
  activityType: { typeKey: r.type },
  startTimeLocal: stamp(r.start + 3600),
  startTimeGMT: stamp(r.start),
  distance: r.km * 1000,
  duration: r.sec + 0.4,
  averageHR: 148,
  maxHR: 171,
  averageRunningCadenceInStepsPerMinute: 172.4,
  avgStrideLength: 118.5,
  avgPower: 255,
  activityTrainingLoad: 96.3,
  aerobicTrainingEffect: 3.14,
  anaerobicTrainingEffect: 0.2,
});
const span = (a, b) => {
  const out = [];
  for (let d = a; d <= b && out.length < 400; d = new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10)) out.push(d);
  return out;
};
const jwt = () =>
  ['{"alg":"none"}', JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400, jti: ++n }), 'x']
    .map(x => Buffer.from(x).toString('base64url'))
    .join('.');
http
  .createServer((q, s) => {
    const u = new URL(q.url, 'http://x'),
      J = (o, c = 200) => {
        s.writeHead(c, { 'Content-Type': 'application/json' });
        s.end(o === null ? '' : JSON.stringify(o));
      };
    if (u.pathname === '/_set') {
      const p = u.searchParams;
      if (p.has('revoke')) revoked = p.get('revoke') === '1';
      if (p.has('expire')) tokens = new Set();
      if (p.has('deny')) denyHealth = p.get('deny') === '1';
      if (p.has('run')) add(0, +p.get('run'), 7900000 + runs.length);
      if (p.has('drop'))
        runs.splice(
          runs.findIndex(r => r.id === +p.get('drop')),
          1,
        );
      return J({ calls: calls.slice(-60), exchanges: n });
    }
    calls.push(u.pathname + u.search);
    if (u.pathname === '/personalapitoken-service/personal-api/personal-api-key/token') {
      if (q.method !== 'POST' || revoked || q.headers.authorization !== 'ApiKey ' + KEY) return J({ message: 'Invalid API key' }, 401);
      const t = jwt();
      tokens.add(t);
      s.writeHead(200);
      return s.end(t + '\n');
    }
    if (q.method !== 'GET') return J({ message: 'read-only' }, 405);
    if (revoked || !tokens.has((q.headers.authorization || '').slice(7))) return J({ message: 'Unauthorized' }, 401);
    const a = u.searchParams.get('startDate'),
      b = u.searchParams.get('endDate'),
      path = u.pathname;
    if (path === '/activitylist-service/activities/search/activities') {
      const L = runs.filter(r => r.d >= a && r.d <= b).sort((x, y) => y.start - x.start),
        from = +u.searchParams.get('start'),
        size = +u.searchParams.get('limit');
      if (!u.searchParams.get('activityType'))
        return J([
          ...L.slice(from, from + size - 1).map(row),
          ...(from
            ? []
            : [
                {
                  activityId: 77,
                  activityName: 'Renfo',
                  activityType: { typeKey: 'strength_training' },
                  startTimeLocal: `${b} 18:00:00`,
                  startTimeGMT: `${b} 17:00:00`,
                  duration: 1800,
                  averageHR: 110,
                },
              ]),
        ]);
      return J(L.slice(from, from + size).map(row));
    }
    const f = path.match(/^\/download-service\/files\/activity\/(\d+)$/);
    if (f) {
      const r = runs.find(x => x.id === +f[1]);
      if (!r) return J({}, 404);
      s.writeHead(200, { 'Content-Type': 'application/zip' });
      return s.end(zip(r.id + '_ACTIVITY.fit', fitActivity({ start: r.start, km: r.km, sec: r.sec, hr: 148 })));
    }
    if (denyHealth) return J({ message: 'Forbidden' }, 403);
    if (path === '/usersummary-service/v2/dailysummaries')
      return J({ data: span(a, b).map(d => ({ calendarDate: d, heartRate: { restingValue: 47 } })) });
    if (path === '/sleep-service/sleep/dailySleepSummariesByDate')
      return J(span(a, b).map(d => ({ calendarDate: d, sleepTimeSeconds: 27000 })));
    const h = path.match(/^\/hrv-service\/hrv\/daily\/([\d-]+)\/([\d-]+)$/);
    if (h)
      return J({
        hrvSummaries: span(h[1], h[2]).map(d => ({ calendarDate: d, lastNightAvg: 62, baseline: { balancedLow: 55, balancedUpper: 70 } })),
      });
    const v = path.match(/^\/metrics-service\/metrics\/maxmet\/daily\/([\d-]+)\/([\d-]+)$/);
    if (v) return J(span(v[1], v[2]).map(d => ({ generic: { calendarDate: d, vo2MaxPreciseValue: 51.27 } })));
    if (path === '/biometric-service/heartRateZones/v2') return J([{ sport: 'DEFAULT', lactateThresholdHeartRateUsed: 172 }]);
    J({}, 404);
  })
  .listen(PORT, '127.0.0.1', () => console.log('faux Garmin sur ' + PORT));
