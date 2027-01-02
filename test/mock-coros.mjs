// Faux service COROS pour les tests : mêmes étapes de connexion et mêmes formats de réponse, données inventées.
import { fitActivity } from './fit-activite.mjs';
import http from 'node:http';
import { createHash } from 'node:crypto';
const PORT = 9911,
  O = `http://127.0.0.1:${PORT}`,
  codes = {},
  log = [];
const cal = {};
let last = 900,
  valid = 'tok1',
  refresh = 'ref1',
  n = 1,
  fail = '',
  deny = 0,
  refused = 0;
const day = i => {
    const d = new Date(Date.now() - i * 864e5);
    return d.toISOString().slice(0, 10);
  },
  sunday = i => new Date(day(i)).getUTCDay();
const all = [];
for (let i = 1; i < 300; i++) {
  const w = sunday(i);
  if (w === 5 || (w === 1 && i % 3 === 0)) continue;
  const q = w === 2 || w === 4,
    km = +(w === 0 ? 16 + (i % 4) : q ? 11 : 8 + (i % 3)).toFixed(2),
    p = Math.round((q ? 285 : 312) + i * 0.06 + ((i * 7) % 9)),
    hr = q ? 162 : 145 + ((i * 5) % 7);
  all.push({
    id: String(480000000000000000n + BigInt(300 - i)),
    d: day(i),
    km,
    p,
    hr,
    q,
    ts: Math.floor(Date.parse(day(i) + 'T08:00:00Z') / 1000),
  });
}
const f = s => {
  s = Math.round(s);
  const h = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60),
    r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
};
const iso = s => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}`;
const T = {
  querySportRecords: a => {
    if (a.sportTypeCodes?.includes(402)) {
      const X = [
        [day(2), 'Strength', 'Salle', 402, 'Sets: 14', 2400],
        [day(3), 'Cycling', 'Lyon Vélo de route', 200, 'Distance: 32.18 km', 4887],
        [day(40), 'Pool Swim', 'Piscine', 300, 'Distance: 750 m', 1455],
        [day(60), 'Triathlon', 'Lac', 10000, 'Distance: 51.5 km', 8600],
      ].filter(x => x[0] >= iso(a.startDate) && x[0] <= iso(a.endDate));
      return (
        `Sport Records (${X.length} records)\n====\n\n` +
        X.map(
          (x, i) =>
            `${i + 1}. ${x[1]} — ${x[0]}\n   Location: ${x[2]}\n   Time Window: startTimestamp=${Date.parse(x[0] + 'T17:00:00Z') / 1000} | endTimestamp=1\n   Duration: ${f(x[5])} | ${x[4]}\n   Avg HR: 120 bpm\n   LabelId: 47000000000000000${i} | SportType: ${x[3]}`,
        ).join('\n\n')
      );
    }
    const L = all.filter(r => r.d >= iso(a.startDate) && r.d <= iso(a.endDate)).slice(0, a.limit || 20);
    return (
      `Sport Records — ${iso(a.startDate)} to ${iso(a.endDate)} (${L.length} records)\n========================\n\n` +
      L.map(
        (r, i) =>
          `${i + 1}. Outdoor Run — ${r.d}\n   Location: Parc Course\n   Start Coordinates: 45.0, 4.0\n   Time Window: startTimestamp=${r.ts} | endTimestamp=${(r.ts + r.km * r.p) | 0}\n   Duration: ${f(r.km * r.p)} | Distance: ${r.km.toFixed(2)} km\n   Average Pace: ${f(r.p)} /km | Avg HR: ${r.hr} bpm | Calories: 778 kcal\n   LabelId: ${r.id} | SportType: 100`,
      ).join('\n\n')
    );
  },
  queryActivityLapData: a => {
    const end = (d, t, x = {}) => ({ type: -1, laps: [{ lapIndex: 1, distance: d, time: t, totalLength: t, ...x }] }),
      child = (sportType, d, t, x) => ({
        sportType,
        lapGroups: [{ type: 2, laps: [{ lapIndex: 1, distance: d, time: t, totalLength: t, ...x }] }, end(d, t, x)],
      });
    if (a.sportType === 200) {
      const L = [900, 480, 240, 480, 240, 480, 240, 600].map((t, i) => ({
        lapIndex: i + 1,
        distance: t * 800,
        time: t,
        totalLength: t,
        avgPower: i % 2 ? 285 : 150,
        avgHr: i % 2 ? 160 : 130,
        maxHr: 170,
        elevGain: 40,
      }));
      return JSON.stringify({
        sportType: 200,
        lapGroups: [{ type: 2, laps: L }, end(3218000, 4887, { avgCadence: 84, maxHr: 170, elevGain: 320 })],
      });
    }
    if (a.sportType === 300)
      return JSON.stringify({
        sportType: 300,
        lapGroups: [
          {
            type: 1,
            laps: Array.from({ length: 33 }, (_, i) =>
              (i + 1) % 11
                ? { distance: 2500, time: 27, totalLength: (i + 1) * 27, avgHr: 130, maxHr: 140 }
                : { distance: 0, time: 27, totalLength: (i + 1) * 27 },
            ),
          },
          end(75000, 1455),
        ],
      });
    if (a.sportType === 10000)
      return JSON.stringify({
        sportType: 10000,
        lapGroups: [],
        sportDataDetails: [
          child(301, 150000, 1650, { avgHr: 150 }),
          child(200, 4000000, 4100, { avgHr: 155, avgPower: 230, np: 240 }),
          child(100, 1000000, 2500, { avgHr: 168, maxHr: 178 }),
        ],
      });
    const r = all.find(x => x.id === a.labelId),
      laps = [];
    const N = Math.floor(r.km);
    for (let i = 1; i <= N; i++) {
      const work = r.q && i > 2 && i < 9,
        p = work ? 238 : r.p + (i % 3) * 4;
      laps.push({
        lapIndex: i,
        distance: 100000,
        time: p + 0.4,
        avgPace: p,
        avgHr: work ? 176 : r.hr + (i > N / 2 ? 4 : 0),
        maxHr: work ? 184 : r.hr + 9,
        elevGain: 5,
        totalDescent: 4,
        adjustedPace: p - 2,
        mode: 0,
      });
    }
    return JSON.stringify({
      source: 'activityDetail',
      labelId: r.id,
      lapGroups: [
        { type: 2, laps },
        { type: -1, laps: [{ lapIndex: 1, distance: r.km * 1e5, time: r.km * r.p, avgHr: r.hr, maxHr: r.hr + 22 }] },
      ],
    });
  },
  queryEvoLab: a =>
    a.days && !a.section
      ? `EvoLab — ${day(a.days)} to ${day(0)}\n` +
        [...Array(a.days)]
          .map((_, i) =>
            i % 4 === 3
              ? `${day(i)}: load 6-week 109, load 7-day 46, ratio 0.42`
              : `${day(i)}: VO2max ${55 - Math.floor(i / 60)}, running level 80.5, threshold pace 4:${String(10 + Math.floor(i / 20)).padStart(2, '0')} /km, threshold HR 175 bpm, load 6-week 114, load 7-day 105, ratio 0.92`,
          )
          .join('\n')
      : a.section === 'trainingLoad'
        ? 'Training Load Assessment\n========================\n\n' +
          [0, 1, 2].map(i => `${day(i)}\nComment: Maintaining\nShort-Term Load: 105\nLong-Term Load: 114\nLoad Ratio: 0.92`).join('\n\n')
        : a.section === 'recovery'
          ? 'Recovery Status\n========================\n\nRecovery: 88%\nLevel: Fresh\nEstimated Full Recovery: 9h'
          : 'Fitness Assessment Overview\n========================\n\nVO2max: 55\nRunning Level: 80\nThreshold Pace: 4:10 /km\n5 km Prediction: 19:50\n10 km Prediction: 41:10\nHalf Marathon Prediction: 1:31:34\nMarathon Prediction: 3:11:35',
  querySleepHrv: () =>
    'Sleep HRV — x\n========================\nNote: dates are wake-up days.\n\nHRV Assessment — Last 7 days\n========================\n\n' +
    [...Array(7)]
      .map((_, i) => `${day(i)}:\n  HRV Avg: ${70 + ((i * 3) % 14)} ms — Normal\n  Normal Range: 64 - 84 ms\n  Baseline: 74 ms`)
      .join('\n') +
    `\n\nSleep HRV Time Series — Last 7 days\n========================\n\n${day(0)}:\n  timestamp=1798240190, timezone=4, hrv=76 ms, status=4, confidence=91666`,
  queryDailyHealthData: () =>
    'Daily Health Data — Last 7 days | Resting HR (current): 49 bpm\n\n' +
    [0, 1, 2]
      .map(
        i =>
          `--- ${day(i).replaceAll('-', '')} ---\nSteps: 14,040 | Calories: 1,058 kcal\nTest RHR: 51 bpm\nSleep Summary:\n  Total: 7h 48min | Deep: 1h 39min\n  Sleep HR: Avg 49 bpm`,
      )
      .join('\n\n'),
  queryPersonalRecords: () =>
    `Running personal records\n1 km: 3:20 (2026-03-19, activity 1)\n5 km: 19:40 (${day(120)}, activity 2)\n10 km: 40:55 (${day(90)}, activity 3)\nHalf marathon: 1:31:10 (${day(200)}, activity 4)\nLongest run: 42 km (2025-11-30, activity 5)`,
  queryActivityDetail: a =>
    `Activity detail ${a.labelId} (Outdoor Run)\nDevices: COROS PACE 3 ABC123, type 33\nAccessories: ${+a.labelId.slice(-1) % 2 ? 'COROS HEART RATE DEF456, type 120' : 'not recorded'}\nGear: not available\nWeather: 8.2 °C, feels 8.5 °C, humidity 95.0 %, wind 6.6 km/h, from NW\nRecovery heart rate: stopped 2026-12-28 10:23:29 +01:00, 164 → 121 bpm; 1 min 134 bpm, 2 min 121 bpm (120 samples)\n  Seconds 1–120 (bpm): 164 164`,
  queryActivitySummary: a =>
    a.sportType === 200
      ? 'Average Speed: 23.7 km/h\nElevation Gain / Loss: 320 m / 318 m\nTraining Load: 110\nAverage Power: 205 W\nNormalized Power: 240 W\nCycling IF: 0.80\nAerobic TE: 2.6'
      : a.sportType === 300
        ? 'Average SWOLF: 39\nTraining Load: 30'
        : a.sportType === 10000
          ? 'Training Load: 200'
          : T.__old(),
  __old: () =>
    '🏃 Outdoor Run Activity Details\n====\n\nWorkout Time: 55:04\nDistance: 11.63 km\nAdjusted Pace: 4:39 /km\nBest Kilometer: 4:16 /km\nAverage Heart Rate: 155 bpm\nAverage Cadence: 169 spm\nAverage Stride Length: 1.25 m\nAverage Power: 264 W\nElevation Gain / Loss: 117 m / 116 m\nTraining Load: 103\nAerobic TE: 2.7\nAnaerobic TE: 0.3',
  queryActivityFitFileDownloadUrls: a =>
    `Activity FIT file download URL(s):\n1. ${a.labelId}_abc.fit\n   ${a.labelId.endsWith('9') ? 'https://pirate.example/x' : O}/fit/${a.labelId}_abc.fit`,
  queryTrainingSchedule: a => {
    const L = Object.entries(cal).filter(([, w]) => w.date >= a.startDate && w.date <= a.endDate);
    return L.length
      ? 'Training Schedule\n====\n' + L.map(([i, w]) => `${w.date}: ${w.course.courseName}\n  idInPlan: ${i}`).join('\n')
      : 'No training schedule found.';
  },
  createScheduledWorkout: a => {
    if (fail === 'hang') return null;
    const i = String(++last);
    cal[i] = a;
    log.push(['create', a]);
    return `Workout scheduled.\nidInPlan: ${i}`;
  },
  uploadRouteFile: a => {
    if (!/\.gpx$/.test(a.fileName) || a.routeType !== 2 || (a.fileContent.match(/<trkpt/g) || []).length < 2)
      return 'COROS API error: invalid route file';
    log.push(['route', { ...a, fileContent: a.fileContent.slice(0, 400) }]);
    return 'Route file accepted.';
  },
  updateScheduledWorkout: a => {
    if (cal[a.idInPlan]?.date !== a.date)
      return `COROS API error: No standalone scheduled workout with idInPlan ${a.idInPlan} was found on ${a.date}.`;
    cal[a.idInPlan] = a;
    log.push(['update', a]);
    return `Updated. idInPlan: ${a.idInPlan}`;
  },
};
http
  .createServer((q, s) => {
    let b = '';
    q.on('data', c => (b += c)).on('end', () => {
      const u = new URL(q.url, O),
        J = (o, c = 200, h = {}) => {
          s.writeHead(c, { 'Content-Type': 'application/json', ...h });
          s.end(JSON.stringify(o));
        };
      if (u.pathname === '/_log') return J(log);
      if (u.pathname === '/_set') {
        if (u.searchParams.has('fail')) fail = u.searchParams.get('fail');
        // deny : nombre de demandes refusées à tort. stale : jeton périmé. revoke : autorisation retirée.
        if (u.searchParams.has('deny')) deny = +u.searchParams.get('deny');
        if (u.searchParams.has('stale')) valid = 'autre';
        if (u.searchParams.has('revoke')) valid = refresh = 'retire';
        if (u.searchParams.has('clear')) Object.keys(cal).forEach(k => delete cal[k]);
        if (u.searchParams.has('run'))
          all.unshift({
            id: '4900000000000000' + String(all.length),
            d: day(0),
            km: +u.searchParams.get('run'),
            p: 288,
            hr: 148,
            q: false,
            ts: Math.floor(Date.now() / 1000) - 5000,
          });
        return J({ n, cal, refused });
      }
      if (u.pathname.includes('oauth-protected')) return J({ resource: O + '/mcp', authorization_servers: [O] });
      if (u.pathname.includes('oauth-authorization'))
        return J({
          issuer: O,
          authorization_endpoint: O + '/authorize',
          token_endpoint: O + '/token',
          registration_endpoint: O + '/register',
          revocation_endpoint: O + '/revoke',
        });
      if (u.pathname === '/register') {
        const j = JSON.parse(b);
        return j.token_endpoint_auth_method === 'none' && j.redirect_uris.length ? J({ client_id: 'cli' }, 201) : J({}, 400);
      }
      if (u.pathname === '/authorize') {
        const p = u.searchParams;
        codes.abc = p;
        s.writeHead(302, { Location: `${p.get('redirect_uri')}?code=abc&state=${p.get('state')}` });
        return s.end();
      }
      if (u.pathname === '/token') {
        const p = new URLSearchParams(b);
        if (p.get('grant_type') === 'refresh_token') {
          if (p.get('refresh_token') !== refresh) return J({ error: 'invalid_grant' }, 400);
          n++;
          valid = 'tok' + n;
          refresh = 'ref' + n;
          return J({ access_token: valid, refresh_token: refresh, expires_in: 2592000 });
        }
        const c = codes.abc;
        if (
          !c ||
          createHash('sha256').update(p.get('code_verifier')).digest('base64url') !== c.get('code_challenge') ||
          p.get('redirect_uri') !== c.get('redirect_uri')
        )
          return J({ error: 'invalid_grant' }, 400);
        delete codes.abc;
        return J({ access_token: valid, refresh_token: refresh, expires_in: 86400 });
      }
      if (u.pathname === '/revoke') {
        log.push(['revoke']);
        return J({});
      }
      if (u.pathname.startsWith('/fit/')) {
        const f = fitActivity({ start: 1798446505, km: 11.63, sec: 3304, hr: 150, gps: true, reps: true });
        s.writeHead(200, { 'Content-Type': 'application/octet-stream' });
        return s.end(f);
      }
      if (u.pathname === '/mcp') {
        s.writeHead(307, { Location: O + '/eu/mcp' });
        return s.end();
      }
      // Serveur d'une autre région : il ne connaît pas les jetons délivrés ici.
      if (u.pathname === '/monde/mcp') return (refused++, J({ error: 'x' }, 401));
      if (u.pathname === '/eu/mcp') {
        if (deny > 0) return (deny--, refused++, J({ error: 'x' }, 401));
        if (q.headers.authorization !== 'Bearer ' + valid) return (refused++, J({ error: 'x' }, 401));
        const j = JSON.parse(b),
          t = T[j.params.name]?.(j.params.arguments);
        if (t === null) return q.socket.destroy();
        if (t === undefined) return J({ jsonrpc: '2.0', id: j.id, error: { code: -1, message: 'unknown tool' } });
        s.writeHead(200, { 'Content-Type': 'text/event-stream' });
        return s.end(
          `event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: j.id, result: { content: [{ type: 'text', text: j.params.name === 'queryActivityLapData' ? t : JSON.stringify(t) }] } })}\n\n`,
        );
      }
      J({}, 404);
    });
  })
  .listen(PORT, () => console.log('mock prêt'));
