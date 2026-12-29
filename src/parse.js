// Lecture des réponses du service COROS. Certaines sont du texte destiné à une IA : COROS peut en changer la forme,
// donc chaque lecteur vérifie ce qu'il a compris et signale l'écart au lieu de deviner.
export const RUNS = [100, 101, 102, 103];
const secs = t => t.split(':').reduce((a, x) => a * 60 + +x, 0);
const num = s => (s == null ? null : +s.replace(/,/g, ''));
export function unwrap(result) {
  let t = (result.content || [])
    .filter(c => c.type === 'text')
    .map(c => c.text)
    .join('\n');
  if (/^\s*"/.test(t))
    try {
      const x = JSON.parse(t);
      if (typeof x === 'string') t = x;
    } catch {}
  return t;
}
export function records(t) {
  const head = t.match(/\((\d+) records?\)/i),
    out = [];
  for (const b of t.split(/\n(?=\d+\. )/).slice(1)) {
    const h = b.match(/^\d+\. (.+?) — (\d{4}-\d\d-\d\d)/),
      id = b.match(/LabelId:\s*(\d+)/),
      sp = b.match(/SportType:\s*(\d+)/);
    if (!h || !id || !sp) continue;
    const d = b.match(/Duration:\s*([\d:]+)/),
      km = b.match(/Distance:\s*([\d.,]+)\s*(km|m)\b/),
      hr = b.match(/Avg HR:\s*(\d+)/),
      st = b.match(/startTimestamp=(\d+)/),
      loc = b.match(/Location:\s*(.+)/);
    out.push({
      id: id[1],
      sport: +sp[1],
      date: h[2],
      name: (loc?.[1] || h[1]).trim().slice(0, 120),
      start: st ? +st[1] : 0,
      sec: d ? secs(d[1]) : 0,
      km: km ? num(km[1]) / (km[2] === 'm' ? 1000 : 1) : 0,
      hr: hr ? +hr[1] : 0,
    });
  }
  if (!head && !out.length) {
    if (/no .*records?|not found/i.test(t)) return { list: [], total: 0 };
    throw new Error('format des activités inconnu');
  }
  if (head && +head[1] > 0 && !out.length) throw new Error('format des activités inconnu');
  return { list: out, total: head ? +head[1] : out.length };
}
export function laps(t) {
  const j = JSON.parse(t),
    g =
      (j.lapGroups || []).filter(x => x.type !== -1 && x.laps?.length).sort((a, b) => b.laps.length - a.laps.length)[0] ||
      (j.lapGroups || [])[0];
  const total = (j.lapGroups || []).find(x => x.type === -1)?.laps?.[0];
  const L = (g?.laps || [])
    .filter(l => l.distance > 0 && l.time > 0)
    .map(l => [
      Math.round(l.distance / 100),
      Math.round(l.time),
      l.avgHr || 0,
      l.maxHr || 0,
      l.adjustedPace > 0 ? l.adjustedPace : Math.round((l.time / l.distance) * 1e5),
      Math.round(l.elevGain) || 0,
      Math.round(l.totalDescent) || 0,
    ]);
  return { laps: L, hrmax: total?.maxHr || Math.max(0, ...L.map(l => l[3])) };
}
export function fitness(t) {
  const g = r => t.match(r)?.[1],
    p = s => (s ? secs(s) : null);
  return {
    vo2max: num(g(/VO2max:\s*([\d.]+)/)),
    level: num(g(/Running Level:\s*([\d.]+)/)),
    threshold: p(g(/Threshold Pace:\s*([\d:]+)/)),
    lthr: num(g(/Threshold HR:\s*(\d+)/)),
    p5: p(g(/\n5 km Prediction:\s*([\d:]+)/)),
    p10: p(g(/10 km Prediction:\s*([\d:]+)/)),
    semi: p(g(/Half Marathon Prediction:\s*([\d:]+)/)),
    marathon: p(g(/\nMarathon Prediction:\s*([\d:]+)/)),
  };
}
/* Historique quotidien d'EvoLab : une ligne par jour, valeurs absentes les jours sans course. */
export function evolab(t) {
  const out = {};
  for (const m of t.matchAll(/(\d{4}-\d\d-\d\d): ([^\n"\\]+)/g)) {
    const g = r => m[2].match(r)?.[1],
      o = {},
      put = (k, v, lo, hi) => {
        if (v >= lo && v <= hi) o[k] = v;
      };
    put('vo2', num(g(/VO2max ([\d.]+)/)), 15, 95);
    put('thr', g(/threshold pace ([\d:]+)/) ? secs(g(/threshold pace ([\d:]+)/)) : null, 120, 900);
    put('lthr', num(g(/threshold HR (\d+)/)), 80, 230);
    put('l6', num(g(/load 6-week (\d+)/)), 0, 5000);
    put('l7', num(g(/load 7-day (\d+)/)), 0, 5000);
    if (Object.keys(o).length) out[m[1]] = o;
  }
  return out;
}
export const prs = t =>
  [...t.matchAll(/^(.+?): ([\d:]+) \((\d{4}-\d\d-\d\d)/gm)]
    .map(m => ({ name: m[1], sec: secs(m[2]), date: m[3] }))
    .filter(p => ['5 km', '10 km', '15 km', 'Half marathon', 'Marathon'].includes(p.name));
export function daily(out, { load, hrv, health, recovery }, today) {
  const at = d => (out[d] ||= {});
  for (const m of (load || '').matchAll(
    /(\d{4}-\d\d-\d\d)\n(?:Comment:.*\n)?Short-Term Load:\s*(\d+)\nLong-Term Load:\s*(\d+)\nLoad Ratio:\s*([\d.]+)/g,
  ))
    at(m[1]).load = +m[4];
  for (const m of (hrv || '').matchAll(/(\d{4}-\d\d-\d\d):\n\s+HRV Avg:\s*(\d+) ms(?: — (.+))?\n(?:\s+Normal Range:\s*(\d+) - (\d+) ms)?/g))
    Object.assign(at(m[1]), {
      hrv: +m[2],
      hrvLow: m[4] ? +m[4] : null,
      hrvHigh: m[5] ? +m[5] : null,
      hrvState: m[4] ? (+m[2] < +m[4] ? 'low' : +m[2] > +m[5] ? 'high' : 'ok') : null,
    });
  for (const b of (health || '').split(/\n(?=--- \d{8} ---)/)) {
    const d = b.match(/--- (\d{4})(\d\d)(\d\d) ---/);
    if (!d) continue;
    const o = at(`${d[1]}-${d[2]}-${d[3]}`),
      r = b.match(/Test RHR:\s*(\d+)/),
      s = b.match(/Sleep Summary:\s*\n\s*Total:\s*(?:(\d+)h)?\s*(?:(\d+)\s*min)?/);
    if (r) o.rhr = +r[1];
    if (s && (s[1] || s[2])) o.sleepMin = (+s[1] || 0) * 60 + (+s[2] || 0);
  }
  const rc = (recovery || '').match(/Recovery:\s*(\d+)%/);
  if (rc) at(today).recovery = +rc[1];
  return out;
}
/* Conditions et détails d'une sortie : météo, récupération cardiaque, cadence, charge. Tout est facultatif. */
export function details(detail, summary) {
  const n = (t, r) => {
      const m = t.match(r);
      return m ? num(m[1]) : null;
    },
    o = {},
    w = detail.match(/Weather:\s*(-?[\d.]+) °C(?:, feels (-?[\d.]+) °C)?(?:, humidity ([\d.]+) %)?(?:, wind ([\d.]+) km\/h)?/),
    r = detail.match(/Recovery heart rate:[^\n]*?(\d+) → \d+ bpm(?:; 1 min (\d+) bpm)?(?:, 2 min (\d+) bpm)?/);
  if (w) o.wx = w.slice(1, 5).map(x => (x == null ? null : +x));
  if (r?.[2]) o.hrr = [+r[1], +r[2], r[3] ? +r[3] : null];
  if (/Accessories:.*heart rate/i.test(detail)) o.strap = true;
  const add = (k, v) => {
    if (v) o[k] = v;
  };
  add('cad', n(summary, /Average Cadence:\s*([\d.]+)/));
  add('stride', n(summary, /Average Stride Length:\s*([\d.]+) m\b/));
  add('pw', n(summary, /Average Power:\s*(\d+)/));
  add('load', n(summary, /Training Load:\s*(\d+)/));
  add('te', n(summary, /\nAerobic TE:\s*([\d.]+)/));
  add('an', n(summary, /Anaerobic TE:\s*([\d.]+)/));
  const b = summary.match(/Best Kilometer:\s*([\d:]+) \/km/);
  if (b) o.best = secs(b[1]);
  return o;
}
/* Numéros des séances présentes dans le calendrier COROS. null : réponse illisible, on ne conclut rien. */
export function scheduled(t) {
  if (/no training schedule found/i.test(t)) return new Set();
  const s = new Set([...t.matchAll(/idInPlan\W{0,6}(\d+)/gi)].map(m => m[1]));
  return s.size ? s : null;
}
