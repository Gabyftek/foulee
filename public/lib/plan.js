// Allures et génération de plan. Module pur, partagé entre le navigateur, le serveur et les tests.
export const GOALS = {
  forme: { label: 'Forme générale', m: 0, longCap: 18, taper: [] },
  '5k': { label: '5 km', m: 5000, longCap: 16, taper: [0.55] },
  '10k': { label: '10 km', m: 10000, longCap: 20, taper: [0.8, 0.5] },
  semi: { label: 'Semi-marathon', m: 21097.5, longCap: 25, taper: [0.8, 0.5] },
  marathon: { label: 'Marathon', m: 42195, longCap: 34, taper: [0.85, 0.65, 0.4] },
  trail: { label: 'Trail', m: 0, longCap: 34, taper: [0.75, 0.45] },
  // Vélo et triathlon : plans construits par multiplan.js, en heures. dist : natation, vélo, course.
  velo: { label: 'Vélo, progresser', m: 0, cross: true, taper: [] },
  cyclo: { label: 'Cyclosportive', m: 0, cross: true, taper: [0.7, 0.5] },
  triS: { label: 'Triathlon S', m: 0, cross: true, dist: [750, 20, 5], taper: [0.6] },
  triM: { label: 'Triathlon M', m: 0, cross: true, dist: [1500, 40, 10], taper: [0.7, 0.5] },
  triL: { label: 'Triathlon L (70.3)', m: 0, cross: true, dist: [1900, 90, 21.1], taper: [0.75, 0.5] },
  triXL: { label: 'Triathlon XL', m: 0, cross: true, dist: [3800, 180, 42.2], taper: [0.8, 0.6, 0.4] },
};

/* ---------- Dates (chaînes AAAA-MM-JJ) ---------- */
export const addDays = (s, n) => {
  const d = new Date(s + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const diffDays = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);
export const dow = s => (new Date(s + 'T12:00:00Z').getUTCDay() + 6) % 7; // 0 = lundi
export const monday = s => addDays(s, -dow(s));

/* ---------- Niveau et allures (formules de Daniels et Gilbert) ---------- */
const vo2 = v => -4.6 + 0.182258 * v + 0.000104 * v * v; // v en m/min
const pct = t => 0.8 + 0.1894393 * Math.exp(-0.012778 * t) + 0.2989558 * Math.exp(-0.1932605 * t); // t en min
export const vdot = (m, sec) => vo2(m / (sec / 60)) / pct(sec / 60);
const paceAt = o2 => {
  const a = 0.000104,
    b = 0.182258,
    c = -4.6 - o2;
  return 60000 / ((-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a));
};
export function predict(vd, m) {
  let lo = m / 8,
    hi = m;
  for (let i = 0; i < 50; i++) {
    const t = (lo + hi) / 2;
    vdot(m, t) > vd ? (lo = t) : (hi = t);
  }
  return Math.round((lo + hi) / 2);
}
export function paces(vd) {
  const r = f => Math.round(paceAt(vd * f));
  return { E: [r(0.68), r(0.59)], M: Math.round(predict(vd, 42195) / 42.195), T: r(0.88), I: r(0.975), R: r(1.05) };
}
export const hrEasy = lthr => (lthr ? [Math.round(lthr * 0.75), Math.round(lthr * 0.87)] : null);

/* ---------- Structure d'une séance ----------
   étape  : {t:'warm'|'work'|'rec'|'cool'|'easy', m|s, p:[rapide,lent]|null, hr:[bas,haut]|null, lap?}
            lap : l'étape dure jusqu'au bouton Lap de la montre ; m ou s n'est alors qu'une estimation
   groupe : {rep:n, sets:[étape, …]} */
const around = (p, d = 2) => [Math.round(p) - d, Math.round(p) + d];
const mean = a => (a[0] + a[1]) / 2;
export function flat(steps) {
  return steps.flatMap(s => (s.rep ? Array.from({ length: s.rep }, () => s.sets).flat() : [s]));
}
export function totals(steps, ePace) {
  let m = 0,
    s = 0,
    wm = 0,
    ws = 0;
  const F = flat(steps),
    paced = F.some(x => x.t === 'work' && x.p);
  for (const x of F) {
    const p = x.p ? mean(x.p) : x.t === 'rec' ? ePace * 1.25 : ePace;
    const dm = x.m ?? (x.s / p) * 1000,
      ds = x.s ?? (x.m / 1000) * p;
    m += dm;
    s += ds;
    if (x.t === 'work' && (x.p || !paced)) {
      wm += dm;
      ws += ds;
    }
  }
  return { km: m / 1000, sec: s, workKm: wm / 1000, workPace: wm ? (ws / wm) * 1000 : 0, pace: m ? (s / m) * 1000 : 0 };
}

export function builder(ctx) {
  const { P, race, hr } = ctx,
    e = mean(P.E);
  const easy = (t, km) => ({ t, m: Math.max(500, Math.round(km * 2) * 500), p: hr ? null : P.E, hr });
  const mk = (kind, title, why, steps) => {
    const T = totals(steps, e);
    return { kind, title, why, steps, km: +T.km.toFixed(1), sec: Math.round(T.sec) };
  };
  const wrap = (steps, w = 2.5, c = 1.5) => [easy('warm', w), ...steps, easy('cool', c)];
  const reps = (n, step, rec) => ({ rep: Math.min(20, n), sets: [step, rec] });
  const cl = (x, a, b) => Math.max(a, Math.min(b, x));
  const nm = m => (m % 1000 ? m + ' m' : m / 1000 + ' km');
  return {
    e,
    E: (km, strides) =>
      strides
        ? mk('E', 'Footing et lignes droites', 'Du volume facile, puis quelques accélérations relâchées pour garder de la vitesse.', [
            easy('easy', Math.max(3, km - 1)),
            reps(6, { t: 'work', s: 20, p: around(P.R, 8), hr: null }, { t: 'rec', s: 60, p: null, hr: null }),
          ])
        : mk('E', 'Footing facile', 'Tu dois pouvoir parler sans t’essouffler. C’est ce qui construit l’endurance.', [
            easy('easy', Math.max(3, km)),
          ]),
    L: (km, mode) => {
      if (mode === 'race' && km >= 12) {
        const w = Math.round(cl(km * 0.35, 4, 16));
        return mk(
          'L',
          `Sortie longue avec ${w} km à allure course`,
          'Tu apprends à tenir l’allure de course sur des jambes déjà fatiguées.',
          [easy('easy', km - w - 1), { t: 'work', m: w * 1000, p: around(race, 3), hr: null }, easy('cool', 1)],
        );
      }
      if (mode === 'prog' && km >= 10) {
        const w = Math.round(cl(km * 0.2, 2, 6));
        return mk('L', `Sortie longue, ${w} derniers km actifs`, 'Une fin plus rapide, sans jamais forcer.', [
          easy('easy', km - w),
          { t: 'work', m: w * 1000, p: around(P.M, 5), hr: null },
        ]);
      }
      return mk('L', 'Sortie longue', 'La séance clé de l’endurance. Reste facile du début à la fin.', [easy('easy', km)]);
    },
    V: (work, i) => {
      const d = [1000, 800, 1200, 400][i % 4],
        n = cl(Math.round((work * 1000) / d), d === 400 ? 6 : 3, d === 400 ? 14 : 10),
        p = d === 400 ? P.R : P.I;
      return mk(
        'Q',
        `${n} × ${nm(d)}`,
        'Développe ta VMA. Pars prudemment : la dernière répétition doit être aussi rapide que la première.',
        wrap([reps(n, { t: 'work', m: d, p: around(p), hr: null }, { t: 'rec', s: d === 400 ? 60 : 90, p: null, hr: null })]),
      );
    },
    H: i => {
      const [n, s] = [
        [8, 45],
        [10, 45],
        [8, 60],
        [10, 60],
      ][i % 4];
      return mk(
        'Q',
        `${n} × ${s} s en côte`,
        'Force et foulée, sans l’impact de la vitesse sur le plat. Monte à l’effort, redescends en trottinant.',
        wrap([reps(n, { t: 'work', s, p: null, hr: null }, { t: 'rec', s: s * 2, p: null, hr: null })]),
      );
    },
    T: (work, i) => {
      const f = i % 3;
      if (f === 2 || work < 4) {
        const k = Math.round(cl(work, 3, 8));
        return mk(
          'Q',
          `${k} km au seuil`,
          'Une allure soutenue mais contrôlée, que tu pourrais tenir environ une heure.',
          wrap([{ t: 'work', m: k * 1000, p: around(P.T, 3), hr: null }]),
        );
      }
      const d = f ? 3000 : 2000,
        n = cl(Math.round((work * 1000) / d), 2, 6);
      return mk(
        'Q',
        `${n} × ${nm(d)} au seuil`,
        'Repousse le moment où l’effort devient dur. Contrôlé, jamais à fond.',
        wrap([reps(n, { t: 'work', m: d, p: around(P.T, 3), hr: null }, { t: 'rec', s: 120, p: null, hr: null })]),
      );
    },
    S: (work, i, goal) => {
      const d = { '5k': [1000, 800], '10k': [2000, 1500, 1000], semi: [4000, 3000, 5000], marathon: [5000, 4000, 6000] }[goal],
        m = d[i % d.length],
        n = cl(Math.round((work * 1000) / m), 2, 8);
      return mk(
        'Q',
        `${n} × ${nm(m)} à allure course`,
        'Installe l’allure de ton objectif. Vise la régularité.',
        wrap([reps(n, { t: 'work', m, p: around(race), hr: null }, { t: 'rec', s: goal === '5k' ? 90 : 120, p: null, hr: null })]),
      );
    },
    RACE: (goal, km, target, name) => ({
      kind: 'C',
      title: name || GOALS[goal].label,
      why: 'Jour de course.',
      steps: [{ t: 'work', m: Math.round(km * 1000), p: goal === 'trail' ? null : around(race), hr: null }],
      km: +km.toFixed(1),
      sec: target || Math.round(km * e),
    }),
  };
}

const OFFSETS = {
  // position par rapport au jour de la sortie longue
  3: [
    [-5, 'Q1'],
    [-2, 'E'],
    [0, 'L'],
  ],
  4: [
    [-5, 'Q1'],
    [-3, 'Q2'],
    [-1, 'E'],
    [0, 'L'],
  ],
  5: [
    [-5, 'Q1'],
    [-4, 'E'],
    [-3, 'Q2'],
    [-1, 'E'],
    [0, 'L'],
  ],
  6: [
    [-6, 'E'],
    [-5, 'Q1'],
    [-4, 'E'],
    [-3, 'Q2'],
    [-1, 'E'],
    [0, 'L'],
  ],
  7: [
    [-6, 'E'],
    [-5, 'Q1'],
    [-4, 'E'],
    [-3, 'Q2'],
    [-2, 'E'],
    [-1, 'E'],
    [0, 'L'],
  ],
};

/* cfg : {goal, name, start, raceDate, raceKm, target (s), ref:{m,sec}, days, longDay (0-6), km, peak, lthr} */
export function generate(cfg) {
  const G = GOALS[cfg.goal];
  if (!G || G.cross) throw new Error('Objectif inconnu');
  const vd = vdot(cfg.ref.m, cfg.ref.sec);
  if (!(vd > 15 && vd < 90)) throw new Error('Le chrono de référence semble incorrect.');
  const P = paces(vd),
    hr = hrEasy(cfg.lthr),
    hasRace = cfg.goal !== 'forme';
  const raceKm = cfg.goal === 'trail' ? cfg.raceKm || 20 : G.m / 1000;
  if (hasRace && !(cfg.raceDate && diffDays(cfg.start, cfg.raceDate) >= 14))
    throw new Error('Choisis une course dans au moins deux semaines.');
  const target = cfg.target || (G.m ? predict(vd, G.m) : null),
    race = G.m ? target / raceKm : P.M;
  const m0 = monday(cfg.start),
    n = hasRace ? Math.min(30, diffDays(m0, monday(cfg.raceDate)) / 7 + 1) : 8;
  const B = builder({ P, race, hr }),
    peak = cfg.peak || cfg.km * 1.25,
    taper = G.taper.slice(-Math.max(1, Math.min(G.taper.length, Math.floor(n / 3))));
  const warnings = [],
    out = [],
    weeks = [];
  if (cfg.target && G.m) {
    const need = vdot(G.m, cfg.target);
    if (need > vd * 1.03)
      warnings.push(
        `Ton objectif demande environ ${Math.round((need / vd - 1) * 100)} % de niveau en plus. Il est ambitieux sur cette durée.`,
      );
  }
  if (peak > cfg.km * 1.4) warnings.push('Le volume maximal dépasse de plus de 40 % ton volume actuel. Le risque de blessure augmente.');
  if (cfg.km / cfg.days < 6)
    warnings.push(
      `Avec ${cfg.km} km par semaine, ${cfg.days} jours donnent des sorties très courtes. Un jour de moins serait plus efficace.`,
    );
  if (cfg.goal === 'marathon' && n < 10) warnings.push('Moins de 10 semaines, c’est court pour préparer un marathon.');
  if (hasRace && n >= 30) warnings.push('Le plan est limité à 30 semaines : recrée-le à l’approche de la course.');
  let up = 0,
    vi = 0,
    ti = 0,
    si = 0,
    hi = 0;
  const main = hasRace ? n - taper.length : n;
  for (let w = 0; w < n; w++) {
    const mon = addDays(m0, w * 7),
      isRace = hasRace && w === n - 1,
      tap = hasRace && w >= main ? taper[w - main] : 0;
    const rest = !tap && w % 4 === 3 && w < main - 1;
    const base = Math.min(peak, cfg.km * Math.pow(1.05, up));
    if (!rest && !tap) up++;
    const km = tap ? peak && Math.min(peak, base) * tap : rest ? base * 0.75 : base;
    const f = w / main,
      phase = tap
        ? 'Affûtage'
        : rest
          ? 'Récupération'
          : !hasRace
            ? 'Entretien'
            : f < 0.35
              ? 'Base'
              : f < 0.65
                ? 'Développement'
                : 'Spécifique';
    const easyWeek = tap || rest,
      tw = Math.min(12, km * 0.12) * (easyWeek ? 0.8 : 1),
      vw = Math.min(8, km * 0.085) * (easyWeek ? 0.8 : 1);
    let sess = [];
    if (isRace) {
      const rd = dow(cfg.raceDate),
        put = (off, s) => {
          if (rd - off >= 0) sess.push([addDays(cfg.raceDate, -off), s]);
        };
      put(0, B.RACE(cfg.goal, raceKm, cfg.target, cfg.name));
      if (cfg.days >= 5) put(1, B.E(4));
      put(3, B.E(Math.max(4, km * 0.15)));
      put(
        5,
        cfg.goal === 'trail'
          ? B.E(6, true)
          : B.S(
              Math.min(5, Math.max(3, vw)),
              cfg.goal === 'marathon' ? 1 : 2,
              cfg.goal === 'marathon' ? 'semi' : cfg.goal === '5k' ? '5k' : '10k',
            ),
      );
      if (cfg.days >= 6) put(4, B.E(Math.max(4, km * 0.15)));
    } else {
      const slots = OFFSETS[cfg.days],
        q = {},
        two = cfg.days >= 4 && km >= 30;
      const spec = () => (cfg.goal === 'trail' ? B.T(tw, ti++) : hasRace ? B.S(tw, si++, cfg.goal) : B.T(tw, ti++));
      const speed = () => (cfg.goal === 'trail' || phase === 'Base' ? B.H(hi++) : B.V(vw, vi++));
      const tempo = () => (phase === 'Spécifique' || tap ? spec() : B.T(tw, ti++));
      if (two) {
        q.Q1 = speed();
        q.Q2 = tempo();
      } else q.Q1 = w % 2 ? tempo() : speed();
      const cap = Math.min(G.longCap, (cfg.goal === 'marathon' || cfg.goal === 'trail' ? 10800 : 8400) / B.e);
      const lk = Math.round(Math.min(cap, km * (cfg.days <= 3 ? 0.42 : cfg.days === 4 ? 0.36 : 0.3)) * 2) / 2;
      const long = B.L(
        Math.max(5, lk),
        easyWeek
          ? ''
          : phase === 'Spécifique' && cfg.goal !== 'trail'
            ? w % 2
              ? 'race'
              : 'prog'
            : phase === 'Développement' || phase === 'Entretien'
              ? w % 2
                ? 'prog'
                : ''
              : '',
      );
      const nE = slots.filter(s => s[1] === 'E' || (s[1] === 'Q2' && !two)).length;
      const left = km - long.km - q.Q1.km - (q.Q2 ? q.Q2.km : 0),
        ek = Math.min(Math.max(3, left / nE), Math.max(5, long.km * 0.8), 16);
      let e = 0;
      sess = slots.map(([off, k]) => [
        addDays(mon, (cfg.longDay + off + 7) % 7),
        k === 'L' ? long : q[k] || B.E(ek, ++e === nE && nE > 1 && !rest),
      ]);
    }
    const keep = sess
      .filter(([d]) => d >= cfg.start && (!hasRace || d <= cfg.raceDate))
      .sort((a, b) => (a[0] < b[0] ? -1 : 1))
      .map(([date, s]) => ({ date, ...s }));
    out.push(...keep);
    weeks.push({ monday: mon, phase: isRace ? 'Course' : phase, km: Math.round(keep.reduce((t, s) => t + s.km, 0)) });
  }
  return { workouts: out, weeks, warnings, paces: P, race: hasRace && G.m ? Math.round(race) : null, target, vdot: +vd.toFixed(1) };
}

/* Version allégée : un tiers de travail en moins, ou un footing raccourci. */
export function lighten(w, ePace) {
  const steps = structuredClone(w.steps),
    g = steps.find(s => s.rep);
  if (g && w.kind === 'Q') g.rep = Math.max(2, Math.round(g.rep * 0.65));
  else
    steps.forEach(s => {
      if (s.m && s.t !== 'warm' && s.t !== 'cool') s.m = Math.max(1000, Math.round((s.m * 0.7) / 500) * 500);
    });
  const T = totals(steps, ePace);
  const title = g && w.kind === 'Q' ? w.title.replace(/^\d+/, g.rep) : w.title.replace(/ allégé(e)?$/, '');
  return { ...w, title: /allégé/.test(title) ? title : title + ' (allégé)', steps, km: +T.km.toFixed(1), sec: Math.round(T.sec) };
}

/* ---------- Libellés ---------- */
export const fPace = s => {
  s = Math.round(s);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
};
export const fDur = s => {
  s = Math.round(s);
  const h = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60),
    r = s % 60;
  return h ? `${h} h ${String(m).padStart(2, '0')}` : r ? (m ? `${m} min ${String(r).padStart(2, '0')}` : `${r} s`) : `${m} min`;
};
/* Nombres et dates en français, écrits à la main : les outils du navigateur sont lents, et ce code tourne aussi sur le serveur. */
export const fNum = (x, d = 0, fixed = false) => {
  const s = Math.abs(x).toFixed(d),
    [i, f] = (fixed ? s : String(+s)).split('.');
  return (x < 0 && +s ? '-' : '') + i.replace(/\B(?=(\d{3})+$)/g, '\u202f') + (f ? ',' + f : '');
};
export const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'],
  MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'],
  MOIS3 = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
/* o : { weekday, day, month: 'long' ou 'short', year } comme pour toLocaleDateString. */
export const fDay = (s, o = { weekday: 1, day: 1, month: 'long' }) =>
  [
    o.weekday && JOURS[dow(s)],
    o.day && (s.slice(8) === '01' && o.month ? '1er' : +s.slice(8)),
    o.month && (o.month === 'short' ? MOIS3 : MOIS)[+s.slice(5, 7) - 1],
    o.year && s.slice(0, 4),
  ]
    .filter(Boolean)
    .join(' ');
export const fKm = k => fNum(k, 1) + ' km';
const NAMES = { warm: 'Échauffement', cool: 'Retour au calme', easy: 'Course facile', rec: 'Récupération', work: 'Effort' };
export function stepText(s) {
  const q = s.lap ? 'jusqu’au bouton Lap' : s.m ? (s.m >= 1000 ? fKm(s.m / 1000) : s.m + ' m') : fDur(s.s);
  const i = s.p
    ? `${fPace(s.p[0])}–${fPace(s.p[1])} /km${s.hr ? `, ${s.hr[0]}–${s.hr[1]} bpm` : ''}`
    : s.hr
      ? `${s.hr[0]}–${s.hr[1]} bpm`
      : s.t === 'rec'
        ? 'en trottinant'
        : s.t === 'work'
          ? 'à l’effort'
          : 'facile';
  return { name: NAMES[s.t], qty: q, target: i };
}
export const stepLines = steps =>
  steps.map(s =>
    s.rep
      ? `${s.rep} × (${s.sets
          .map(x => {
            const t = stepText(x);
            return `${t.qty} ${t.target}`;
          })
          .join(', puis ')})`
      : (t => `${t.name} : ${t.qty}, ${t.target}`)(stepText(s)),
  );

/* ---------- Format COROS ---------- */
export function toCoros(w) {
  const T = { warm: 1, work: 2, easy: 2, rec: 3, cool: 4 };
  const sec = s => ({
    sectionType: T[s.t],
    // 4 : étape libre, terminée par le bouton Lap de la montre.
    ...(s.lap ? { targetType: 4 } : { targetType: s.m ? 1 : 2, targetValue: s.m || s.s }),
    ...(s.p && (s.t === 'work' || !s.hr)
      ? { intensityType: 2, intensityValueStart: s.p[0], intensityValueEnd: s.p[1] }
      : s.hr
        ? { intensityType: 1, intensityValueStart: s.hr[0], intensityValueEnd: s.hr[1] }
        : {}),
  });
  return {
    sportType: 1,
    courseName: w.title.slice(0, 100),
    courseDescription: (w.why || w.title) + '\n' + stepLines(w.steps).join('\n'),
    sections: w.steps.map(s => (s.rep ? { intervalGroup: true, repeats: Math.min(20, s.rep), sets: s.sets.map(sec) } : sec(s))),
  };
}
