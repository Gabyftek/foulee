// Vélo (route, home trainer) et natation : séances, zones, rapprochement, note. Module pur.
// Une séance a w.sport : 'velo' ou 'natation' ; la course n'en a pas. w.ht : home trainer. w.suite : enchaînée avec la précédente.
// Étape de vélo : f = [bas, haut] en % de la FTP. Étape de natation : p en s/km, comme en course, affichée en min/100 m.
import { addDays, flat, fPace, fDur, fNum, fKm } from './plan.js';
export const SPORT = {
  velo: { label: 'Vélo', icon: 'bike', did: 'roulés', none: 'non faite' },
  natation: { label: 'Natation', icon: 'swim', did: 'nagés', none: 'non faite' },
};
export const sportName = w => (w.sport ? (w.ht ? 'Home trainer' : SPORT[w.sport].label) : 'Course à pied');
/* Toutes les séances prévues, course comprise. */
export const every = S => [...(S.workouts || []), ...(S.cross || [])];
const mid = a => (a[0] + a[1]) / 2,
  sum = (a, f) => a.reduce((t, x) => t + (f(x) || 0), 0),
  clamp = x => Math.max(0, Math.min(100, x)),
  median = a => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : null);

/* ---------- Zones ---------- */
export const ZV = {
  recup: ['Récupération', [45, 55]],
  endurance: ['Endurance', [60, 75]],
  tempo: ['Tempo', [76, 87]],
  sweet: ['Sweet spot', [88, 94]],
  seuil: ['Seuil', [95, 102]],
  pma: ['PMA', [106, 118]],
  sprint: ['Sprint', [130, 160]],
};
/* Allures de natation, par rapport à l'allure seuil. */
export const ZN = { souple: ['Souple', 1.14], endurance: ['Endurance', 1.08], seuil: ['Seuil', 1], vite: ['Vite', 0.95] };
export const swimPace = (css, k) => [Math.round(css * k) * 10 - 20, Math.round(css * k) * 10 + 20];
/* FC attendue à vélo pour une puissance donnée. Au-delà du seuil, les efforts sont trop courts pour la suivre. */
export function hrAt(f, l) {
  if (!l || !f) return null;
  const m = mid(f),
    r = m <= 57 ? [0.62, 0.76] : m <= 76 ? [0.74, 0.86] : m <= 87 ? [0.85, 0.92] : m <= 94 ? [0.9, 0.96] : m <= 104 ? [0.95, 1.02] : null;
  return r && r.map(x => Math.round(x * l));
}
export const watts = (f, ftp) => f.map(x => Math.round((x * ftp) / 100));
/* Une étape peut viser des watts exacts (w), qui ne bougent pas avec la FTP. f en garde alors l'équivalent arrondi, s'il est connu. */
export const wattsOf = (s, c) => s.w || (s.f && c.ftp && c.watts !== false ? watts(s.f, c.ftp) : null);
export const pctOf = (s, ftp) => (s.w && ftp ? s.w.map(x => (x / ftp) * 100) : s.f || null);
export const exact = (w, ftp) => ({ w, f: ftp ? w.map(x => Math.max(5, Math.min(400, Math.round((x / ftp) * 100)))) : null });
export const f100 = p => fPace(p / 10); // s/km -> min:s aux 100 m

/* Repères de la personne : ceux qu'elle a réglés, sinon ceux que ses sorties permettent de déduire. */
export function refs(pf, others, lthr) {
  const V = others.filter(o => o.kind === 'velo'),
    N = others.filter(o => o.kind === 'natation' && o.km > 0),
    ftpAuto = median(
      V.map(o => o.meta?.ftp)
        .filter(x => x >= 80 && x <= 500)
        .slice(-5),
    ),
    sets = N.flatMap(o => (o.meta?.laps || []).filter(l => l[0] >= 200).map(l => (l[1] / l[0]) * 100)),
    long = N.filter(o => o.km >= 0.8).map(o => o.sec / o.km / 10),
    cssAuto = sets.length ? Math.round(Math.min(...sets) * 1.03) : long.length ? Math.round(Math.min(...long) * 0.97) : null,
    out = V.filter(o => !o.meta?.ht && o.km > 15 && o.sec > 2400).slice(-12),
    kmh = median(out.map(o => (o.km / o.sec) * 3600));
  return {
    ftp: pf.ftp || ftpAuto,
    ftpAuto,
    css: pf.css || cssAuto,
    cssAuto,
    lthrV: pf.lthrv || (lthr ? lthr - 5 : null),
    kmh: kmh ? Math.round(kmh * 2) / 2 : 27,
    watts: pf.watts ?? V.some(o => o.meta?.pw > 0),
  };
}

/* ---------- Totaux ---------- */
const FB = { warm: 58, cool: 50, easy: 65, rec: 50, work: 90 };
export function totals(w, c = {}) {
  const F = flat(w.steps),
    swim = w.sport === 'natation',
    v = swim ? (c.css || 125) * 10 * 1.12 : 3600 / (w.ht ? 30 : c.kmh || 27); // s/km par défaut
  let m = 0,
    s = 0,
    ws = 0,
    wm = 0,
    p4 = 0,
    wf = 0;
  for (const x of F) {
    const p = x.p ? mid(x.p) : v,
      // Une récupération en natation est un repos au bord, pas une distance nagée.
      dm = x.m ?? (swim && x.t === 'rec' ? 0 : (x.s / p) * 1000),
      ds = x.s ?? (x.m / 1000) * p,
      pc = pctOf(x, c.ftp),
      f = pc ? mid(pc) : FB[x.t];
    m += dm;
    s += ds;
    p4 += f ** 4 * ds;
    if (x.t === 'work') {
      ws += ds;
      wm += dm;
      wf += f * ds;
    }
  }
  const np = s ? (p4 / s) ** 0.25 : 0;
  return { km: m / 1000, sec: s, workSec: ws, workM: wm, workF: ws ? wf / ws : 0, np, tss: Math.round((s / 3600) * (np / 100) ** 2 * 100) };
}
export const make = (sport, kind, title, why, steps, c, more = {}) => {
  const w = { sport, kind, title, why, steps, ...more },
    T = totals(w, c);
  return { ...w, km: Math.max(0.1, +T.km.toFixed(sport === 'natation' ? 2 : 1)), sec: Math.round(T.sec) };
};
export const redo = (w, steps, c) => make(w.sport, w.kind, w.title, w.why, steps, c, keepOf(w));
const keepOf = ({ sport, kind, title, why, steps, km, sec, ...rest }) => rest;
export function lighten(w, c) {
  const steps = structuredClone(w.steps),
    g = steps.find(s => s.rep);
  if (g && w.kind === 'Q') g.rep = Math.max(2, Math.round(g.rep * 0.65));
  else
    steps.forEach(s => {
      if (s.t === 'warm' || s.t === 'cool' || s.rep) return;
      if (s.s) s.s = Math.max(600, Math.round((s.s * 0.7) / 300) * 300);
      else s.m = Math.max(200, Math.round((s.m * 0.7) / 100) * 100);
    });
  const t = g && w.kind === 'Q' ? w.title.replace(/^\d+/, g.rep) : w.title;
  return redo({ ...w, title: /allégé/.test(t) ? t : t + ' (allégé)' }, steps, c);
}

/* ---------- Libellés ---------- */
const NAMES = { warm: 'Échauffement', cool: 'Retour au calme', easy: 'Endurance', rec: 'Récupération', work: 'Effort' };
const metres = m => (m >= 1000 && m % 1000 === 0 ? m / 1000 + ' km' : fNum(m) + ' m');
export const zoneOf = f => {
  const m = mid(f);
  return m <= 57
    ? 'récupération'
    : m <= 75.5
      ? 'endurance'
      : m <= 87
        ? 'tempo'
        : m <= 94.5
          ? 'sweet spot'
          : m <= 104
            ? 'seuil'
            : m <= 122
              ? 'PMA'
              : 'sprint';
};
const wText = w => (w[0] === w[1] ? `${w[0]} W` : `${w.join('–')} W`);
export function stepText(s, sport, c = {}) {
  const swim = sport === 'natation',
    q = s.lap ? 'jusqu’au bouton Lap' : s.m ? (swim ? fNum(s.m) + ' m' : s.m >= 1000 ? fKm(s.m / 1000) : s.m + ' m') : fDur(s.s),
    note = s.n ? `, ${s.n}` : '';
  let t;
  if (swim) t = s.t === 'rec' && !s.p ? 'au repos' : s.p ? `${f100(mid(s.p))} /100 m` : s.t === 'work' ? 'soutenu' : 'souple';
  else if (s.w && s.f) t = `${wText(s.w)}, ${zoneOf(s.f)}`;
  else if (s.f) {
    const pct = `${s.f[0]}–${s.f[1]} %`,
      hr = hrAt(s.f, c.lthrV);
    t = c.watts !== false && c.ftp ? `${watts(s.f, c.ftp).join('–')} W` : hr ? `${hr.join('–')} bpm` : `${pct} FTP`;
    t += `, ${zoneOf(s.f)}`;
  } else t = s.w ? wText(s.w) : s.hr ? `${s.hr[0]}–${s.hr[1]} bpm` : s.t === 'rec' ? 'souple' : s.t === 'work' ? 'à l’effort' : 'facile';
  return { name: NAMES[s.t], qty: q, target: t + note };
}
export const stepLines = (w, c) =>
  w.steps.map(s =>
    s.rep
      ? `${s.rep} × (${s.sets
          .map(x => {
            const t = stepText(x, w.sport, c);
            return `${t.qty} ${t.target}`;
          })
          .join(', puis ')})`
      : (t => `${t.name} : ${t.qty}, ${t.target}`)(stepText(s, w.sport, c)),
  );
/* Ce qui résume une séance : la durée à vélo, la distance dans l'eau. */
export const size = w =>
  w.sport === 'velo' ? fDur(Math.round(w.sec / 60) * 60) : w.sport === 'natation' ? metres(Math.round((w.km * 1000) / 25) * 25) : fKm(w.km);
export const actSize = a => (a.sport === 'natation' ? metres(Math.round(a.km * 1000)) : fDur(Math.round(a.sec / 60) * 60));
export const hours = s =>
  s >= 3570
    ? `${Math.floor((s + 30) / 3600)} h ${String(Math.floor(((s + 30) % 3600) / 60)).padStart(2, '0')}`
    : `${Math.round(s / 60)} min`;

/* ---------- Activités ---------- */
/* Sorties de vélo et de natation, y compris celles contenues dans un triathlon enregistré d'une traite. */
export const rides = others =>
  (others || []).flatMap(o =>
    o.kind === 'velo' || o.kind === 'natation'
      ? [o]
      : o.kind === 'tri'
        ? (o.meta?.segs || [])
            .filter(s => s.kind !== 'course')
            .map((s, i) => ({ ...s, id: `${o.id}.${i}`, of: o.id, source: o.source, date: o.date, start: o.start, name: o.name }))
        : [],
  );
export function rideTotal(L) {
  if (!L.length) return null;
  const sec = sum(L, r => r.sec),
    km = sum(L, r => r.km),
    avg = f => {
      const X = L.filter(r => f(r) > 0),
        t = sum(X, r => r.sec);
      return t ? sum(X, r => f(r) * r.sec) / t : 0;
    },
    np = avg(r => r.meta?.np);
  return {
    sport: L[0].kind,
    ht: !!L[0].meta?.ht,
    n: L.length,
    km,
    sec,
    hr: Math.round(avg(r => r.hr)),
    hrmax: Math.max(0, ...L.map(r => r.meta?.hrmax || 0)),
    pw: Math.round(avg(r => r.meta?.pw)),
    np: Math.round(np),
    cad: Math.round(avg(r => r.meta?.cad)),
    swolf: Math.round(avg(r => r.meta?.swolf)),
    up: Math.round(sum(L, r => r.meta?.up)),
    load: Math.round(sum(L, r => r.meta?.load)),
    laps: L.flatMap(r => r.meta?.laps || []),
  };
}
/* Rattache chaque séance à ce qui a été fait : le même jour, sinon le lendemain ou la veille si ce jour est libre. */
export function match(cross, R, today) {
  const res = {};
  for (const sport of Object.keys(SPORT)) {
    const W = cross.filter(w => w.sport === sport && !w.skipped && w.date <= today).sort((a, b) => (a.date < b.date ? -1 : 1)),
      free = new Set(R.filter(r => r.kind === sport)),
      plan = new Set(cross.filter(w => w.sport === sport).map(w => w.date)),
      by = d => [...free].filter(r => r.date === d),
      sz = x => (sport === 'natation' ? x.km : x.sec) || 1,
      put = (w, d, moved, L) => {
        L.forEach(r => free.delete(r));
        res[w.id] = { date: d, moved, act: rideTotal(L), ids: L.map(r => r.id) };
      };
    if (!W.length) continue;
    for (const d of new Set(W.map(w => w.date))) {
      const P = W.filter(w => w.date === d),
        L = by(d);
      if (P.length === 1 && L.length) {
        const best = L.reduce((a, r) => (Math.abs(sz(r) - sz(P[0])) < Math.abs(sz(a) - sz(P[0])) ? r : a));
        // Une sortie proche du prévu suffit ; sinon les morceaux s'additionnent.
        put(P[0], d, 0, sum(L, sz) > sz(P[0]) * 1.25 && Math.abs(sz(best) / sz(P[0]) - 1) < 0.25 ? [best] : L);
      } else
        for (const w of [...P].sort((a, b) => sz(b) - sz(a))) {
          const X = by(d).sort((a, b) => Math.abs(sz(a) - sz(w)) - Math.abs(sz(b) - sz(w)));
          if (X.length) put(w, d, 0, [X[0]]);
        }
    }
    for (const w of W) {
      if (res[w.id]) continue;
      for (const o of [1, -1]) {
        const d = addDays(w.date, o);
        if ((o < 0 && (w.date >= today || d < W[0].date)) || d > today || plan.has(d)) continue;
        const L = by(d);
        if (L.length) {
          put(w, d, o, L);
          break;
        }
      }
    }
  }
  return res;
}

/* ---------- Note ---------- */
const tone = v => (v >= 85 ? 'good' : v >= 60 ? 'warn' : 'bad');
const WEIGHT = {
  velo: { E: [50, 30, 20], L: [60, 25, 15], Q: [30, 60, 10], C: [30, 60, 10] },
  natation: { E: [60, 40, 0], L: [60, 40, 0], Q: [45, 55, 0], C: [40, 60, 0] },
};
/* Tours qui correspondent aux efforts prévus. */
export function efforts(w, a, c) {
  const F = flat(w.steps).filter(s => s.t === 'work');
  if (!F.length || !a.laps.length) return null;
  if (w.sport === 'natation') {
    const P = F.filter(s => s.p);
    if (!P.length) return null;
    const lim = Math.max(...P.map(s => s.p[1])) * 1.05,
      min = Math.min(...P.map(s => s.m || 50)) * 0.75,
      L = a.laps.filter(l => l[0] >= min && (l[1] / l[0]) * 1000 <= lim);
    return L.length ? { L, m: sum(L, l => l[0]), sec: sum(L, l => l[1]), pace: (sum(L, l => l[1]) / sum(L, l => l[0])) * 1000 } : null;
  }
  const P = F.filter(s => pctOf(s, c.ftp) && s.s);
  if (!P.length || !c.ftp || a.laps.length < 3) return null;
  const lo = (Math.min(...P.map(s => pctOf(s, c.ftp)[0])) * c.ftp) / 100,
    min = Math.min(...P.map(s => s.s)) * 0.6,
    L = a.laps.filter(l => l[7] >= lo * 0.88 && l[1] >= min);
  return L.length ? { L, sec: sum(L, l => l[1]), pw: Math.round(sum(L, l => l[7] * l[1]) / sum(L, l => l[1])) } : null;
}
export function evaluate(w, a, c) {
  const T = totals(w, c),
    C = [],
    W = WEIGHT[w.sport][w.kind],
    add = (k, name, i, v, goal, real, text, more = {}) =>
      C.push({ k, name, v: Math.round(v), w: W[i], goal, real, text, tone: tone(v), ...more });
  const part = r => (r >= 0.9 && r <= 1.2 ? 100 : r < 0.9 ? clamp((100 * (r - 0.35)) / 0.55) : clamp((100 * (2.4 - r)) / 1.2));
  if (w.sport === 'natation') {
    const e = efforts(w, a, c),
      dist = x => fNum(Math.round(x * 1000)) + ' m';
    add('distance', 'Distance', 0, part(a.km / w.km), dist(w.km), dist(a.km), `${dist(a.km)} nagés pour ${dist(w.km)} prévus.`);
    const P = flat(w.steps).filter(s => s.t === 'work' && s.p);
    if (P.length && a.km) {
      const want = sum(P, s => mid(s.p) * (s.m ?? 100)) / sum(P, s => s.m ?? 100),
        real = e ? e.pace : a.sec / a.km,
        x = real / want - 1;
      if (e || !a.laps.length)
        add(
          'allure',
          'Allure',
          1,
          e
            ? x <= 0.02 && x >= -0.05
              ? 100
              : x > 0
                ? clamp(100 - (x - 0.02) * 900)
                : clamp(100 - (-x - 0.05) * 500)
            : clamp(100 - Math.max(0, x - 0.12) * 400),
          `${f100(want)} /100 m`,
          `${f100(real)} /100 m`,
          e ? `${f100(real)} aux 100 m sur ${fNum(e.m)} m d’effort.` : `${f100(real)} aux 100 m de moyenne, repos compris.`,
          { dev: x },
        );
      else add('allure', 'Allure', 1, 40, `${f100(want)} /100 m`, '–', `Aucune série proche de l’allure prévue (${f100(want)} aux 100 m).`);
    }
  } else {
    add('distance', 'Durée', 0, part(a.sec / w.sec), hours(w.sec), hours(a.sec), `${hours(a.sec)} de vélo pour ${hours(w.sec)} prévues.`);
    const hard = flat(w.steps).filter(s => s.t === 'work' && pctOf(s, c.ftp));
    if (c.ftp && (a.np || a.pw)) {
      const e = hard.length ? efforts(w, a, c) : null;
      if (e && e.sec >= T.workSec * 0.45) {
        const want = (T.workF * c.ftp) / 100,
          x = e.pw / want - 1;
        add(
          'allure',
          'Puissance d’effort',
          1,
          x >= -0.03 && x <= 0.06 ? 100 : x < 0 ? clamp(100 + (x + 0.03) * 700) : clamp(100 - (x - 0.06) * 350),
          `${Math.round(want)} W`,
          `${e.pw} W`,
          `${e.pw} W de moyenne sur ${hours(e.sec)} d’effort${Math.abs(x) < 0.03 ? ' : dans la cible.' : x < 0 ? `, ${Math.round(want - e.pw)} W sous la cible.` : `, ${Math.round(e.pw - want)} W au-dessus.`}`,
          { dev: -x },
        );
      } else if (hard.length) {
        const want = (T.np * c.ftp) / 100,
          x = (a.np || a.pw) / want - 1;
        add(
          'allure',
          'Intensité',
          1,
          x >= -0.06 && x <= 0.1 ? 100 : x < 0 ? clamp(100 + (x + 0.06) * 450) : clamp(100 - (x - 0.1) * 250),
          `${Math.round(want)} W`,
          `${a.np || a.pw} W`,
          `Puissance normalisée de ${a.np || a.pw} W sur toute la sortie, pour environ ${Math.round(want)} W attendus. Les efforts ne sont pas séparés dans les tours de la montre.`,
          { dev: -x },
        );
      } else {
        const top = (Math.max(...flat(w.steps).map(s => (s.f ? s.f[1] : 75))) * c.ftp) / 100,
          x = (a.np || a.pw) / top - 1;
        add(
          'allure',
          'Puissance',
          1,
          x <= 0.05 ? 100 : clamp(100 - (x - 0.05) * 350),
          `≤ ${Math.round(top)} W`,
          `${a.np || a.pw} W`,
          x <= 0.05
            ? `${a.np || a.pw} W normalisés : tu es resté en aisance.`
            : `${a.np || a.pw} W normalisés : trop fort pour une sortie d’endurance.`,
        );
      }
    }
    if (a.hr && c.lthrV && !hard.length) {
      const t = Math.round(c.lthrV * 0.87);
      add(
        'fc',
        'FC moyenne',
        2,
        a.hr <= t ? 100 : clamp(100 - ((a.hr - t) / t) * 900),
        `≤ ${t} bpm`,
        `${a.hr} bpm`,
        a.hr <= t ? `${a.hr} bpm : en aisance.` : `${a.hr} bpm, soit ${a.hr - t} de trop pour de l’endurance.`,
        { side: a.hr > t ? 1 : 0 },
      );
    }
  }
  const all = Math.round(sum(C, x => x.v * x.w) / sum(C, x => x.w)),
    pick = C.find(x => x.k === c.crit),
    v = pick ? pick.v : all;
  return { v, all, C, by: pick ? pick.k : 'tout', tone: tone(v), label: v >= 85 ? 'Réussie' : v >= 60 ? 'Partielle' : 'Loin du plan' };
}

/* ---------- Charge ---------- */
/* Vélo et natation ramenés à la même échelle que la course, pour la forme et la fatigue. */
export const loads = (S, c) =>
  [
    ...S.runs,
    ...rides(S.others).map(r => ({
      id: r.id,
      kind: r.kind,
      date: r.date,
      sec: r.sec,
      hr: r.hr && c.lthrV && r.kind === 'velo' ? Math.round((r.hr * c.lthr) / c.lthrV) : r.hr,
      load: r.meta?.np && c.ftp ? (r.sec / 60) * Math.min(1.2, r.meta.np / c.ftp) ** 3 : 0,
      km: 0,
    })),
  ].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

/* ---------- Vers la montre et le home trainer ---------- */
/* COROS accepte le vélo, avec une puissance ou une FC par étape. Il n'accepte pas la natation. */
export function toCoros(w, c) {
  const T = { warm: 1, work: 2, easy: 2, rec: 3, cool: 4 },
    sec = s => {
      const hr = s.hr || (s.f && hrAt(s.f, c.lthrV)),
        pw = wattsOf(s, c),
        aim = pw
          ? { intensityType: 4, intensityValueStart: Math.max(10, pw[0]), intensityValueEnd: Math.min(2000, pw[1]) }
          : hr
            ? { intensityType: 1, intensityValueStart: hr[0], intensityValueEnd: hr[1] }
            : {};
      return { sectionType: T[s.t], ...(s.lap ? { targetType: 4 } : { targetType: s.m ? 1 : 2, targetValue: s.m || s.s }), ...aim };
    };
  return {
    sportType: 2,
    courseName: w.title.slice(0, 100),
    courseDescription: (w.why || w.title) + '\n' + stepLines(w, c).join('\n'),
    sections: w.steps.map(s =>
      s.rep
        ? // Dans un groupe, COROS n'accepte que des efforts et des récupérations.
          { intervalGroup: true, repeats: Math.min(20, s.rep), sets: s.sets.map(x => sec(x.t === 'rec' ? x : { ...x, t: 'work' })) }
        : sec(s),
    ),
  };
}
const xml = s => String(s).replace(/[<>&"']/g, x => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[x]);
const dur = (s, c) => Math.round(s.s ?? (s.m / 1000) * (3600 / (c.kmh || 30)));
/* Séance pour Zwift et les applis qui lisent le .zwo. Les puissances y sont des parts de FTP. */
/* ftp : celle réglée dans le logiciel, pour que les watts demandés soient ceux de Foulée. */
const share = (s, c, ftp) => {
  const w = c.ftp ? s.w || (s.f && s.f.map(x => (x * c.ftp) / 100)) : s.w;
  return w && ftp ? w.map(x => (x / ftp) * 100) : pctOf(s, c.ftp) || [FB[s.t] - 5, FB[s.t] + 5];
};
export function toZwo(w, c, ftp = c.ftp) {
  const p = x => (x / 100).toFixed(3),
    one = s => {
      const f = share(s, c, ftp),
        d = dur(s, c);
      return s.t === 'warm'
        ? `    <Warmup Duration="${d}" PowerLow="${p(Math.min(45, f[0]))}" PowerHigh="${p(f[1])}"/>`
        : s.t === 'cool'
          ? `    <Cooldown Duration="${d}" PowerLow="${p(f[1])}" PowerHigh="${p(Math.min(45, f[0]))}"/>`
          : `    <SteadyState Duration="${d}" Power="${p(mid(f))}"/>`;
    };
  return `<?xml version="1.0" encoding="UTF-8"?>
<workout_file>
  <author>Foulée</author>
  <name>${xml(w.title)}</name>
  <description>${xml(w.why || '')}</description>
  <sportType>bike</sportType>
  <workout>
${flat(w.steps).map(one).join('\n')}
  </workout>
</workout_file>
`;
}
/* Format .mrc, lu par la plupart des autres logiciels de home trainer. */
export function toMrc(w, c, ftp = c.ftp) {
  let t = 0;
  const L = flat(w.steps).flatMap(s => {
    const f = +mid(share(s, c, ftp)).toFixed(1),
      a = t;
    t += dur(s, c) / 60;
    return [`${a.toFixed(2)}\t${f}`, `${t.toFixed(2)}\t${f}`];
  });
  return `[COURSE HEADER]\r\nVERSION = 2\r\nUNITS = METRIC\r\nDESCRIPTION = ${w.title.replace(/[\r\n]/g, ' ')}\r\nFILE NAME = Foulee\r\nMINUTES PERCENT\r\n[END COURSE HEADER]\r\n[COURSE DATA]\r\n${L.join('\r\n')}\r\n[END COURSE DATA]\r\n`;
}
/* Titre tiré des étapes. */
export function autoTitle(steps, w, c) {
  const g = steps.find(s => s.rep && s.sets.some(x => x.t === 'work')),
    e = g ? g.sets.find(x => x.t === 'work') : steps.find(s => s.t === 'work'),
    q = s => (s.lap ? 'libre' : s.m ? fNum(s.m) + ' m' : fDur(s.s)),
    swim = w.sport === 'natation',
    aim =
      e &&
      (swim
        ? e.p
          ? ` à ${f100(mid(e.p))}`
          : ''
        : e.w
          ? ` à ${wText(e.w)}`
          : e.f
            ? ` ${{ 'sweet spot': 'en sweet spot', seuil: 'au seuil', PMA: 'en PMA', tempo: 'en tempo', sprint: 'en sprint' }[zoneOf(e.f)] || ''}`
            : '');
  if (e) return `${g ? g.rep + ' × ' : ''}${q(e)}${aim}`.trimEnd();
  const T = totals({ ...w, steps }, c);
  return swim ? 'Nage en endurance' : T.sec >= 7200 ? 'Sortie longue' : w.ht ? 'Endurance sur home trainer' : 'Sortie en endurance';
}
