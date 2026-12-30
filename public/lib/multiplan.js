// Plans de vélo et de triathlon, réglés en heures par semaine. Module pur.
import { GOALS, addDays, diffDays, monday, paces, vdot, predict, hrEasy, builder } from './plan.js';
import { ZV, ZN, make, swimPace } from './cross.js';
const cl = (x, a, b) => Math.max(a, Math.min(b, x)),
  r5 = m => Math.round(m / 5) * 5; // minutes arrondies à 5
/* Parts de la semaine : natation, vélo, course. */
const SHARE = { triS: [0.2, 0.42, 0.38], triM: [0.18, 0.46, 0.36], triL: [0.15, 0.52, 0.33], triXL: [0.13, 0.57, 0.3] },
  /* Séances les plus longues, en minutes : vélo, course. */
  LONG = { triS: [120, 70], triM: [180, 90], triL: [270, 110], triXL: [360, 150] },
  /* Effort visé le jour J : % de FTP à vélo, allure de course rapportée à celle de la distance seule. */
  RACE = { triS: [[92, 98], 1.04], triM: [[86, 92], 1.05], triL: [[76, 82], 1.07], triXL: [[68, 74], 1.12] },
  FLAT = { triS: 5000, triM: 10000, triL: 21097.5, triXL: 42195 };
/* Séances d'une semaine de triathlon, de la plus utile à la moins utile. Décalage par rapport au jour de la sortie longue à vélo. */
const TRI = [
    [0, 'VL'],
    [-4, 'CQ'],
    [-2, 'N1'],
    [-3, 'VQ'],
    [1, 'CL'],
    [-4, 'N2'],
    [-2, 'CE'],
    [-1, 'VE'],
    [-1, 'N3'],
  ],
  BIKE = [
    [0, 'VL'],
    [-4, 'VQ'],
    [-2, 'V2'],
    [1, 'VE'],
    [-3, 'VE'],
    [-1, 'VR'],
  ];

function sessions(c, G) {
  const { ftp, css, lthrV, kmh, watts } = c.levels,
    k = { ftp, css: css || 125, lthrV, kmh, watts },
    ht = c.ht ? { ht: true } : {},
    warm = m => ({ t: 'warm', s: m * 60, p: null, f: [50, 65], hr: null }),
    cool = m => ({ t: 'cool', s: m * 60, p: null, f: [45, 55], hr: null }),
    ride = (m, f = ZV.endurance[1]) => ({ t: 'easy', s: m * 60, p: null, f, hr: null }),
    on = (s, f) => ({ t: 'work', s, p: null, f, hr: null }),
    off = s => ({ t: 'rec', s, p: null, f: [45, 55], hr: null }),
    set = (n, s, f, r) => ({ rep: cl(Math.round(n), 2, 20), sets: [on(s, f), off(r)] }),
    bike = (kind, title, why, steps, more) => make('velo', kind, title, why, steps, k, more);
  /* Séance de qualité : le bloc d'effort remplit la moitié du temps, le reste est facile. */
  const quality = (min, n, s, f, r, title, why) => {
    const block = (n * (s + r)) / 60,
      rest = Math.max(0, min - block - 25);
    return bike(
      'Q',
      `${n} × ${s >= 60 ? s / 60 + ' min' : s + ' s'} ${title}`,
      why,
      [warm(15), set(n, s, f, r), ...(rest >= 10 ? [ride(r5(rest))] : []), cool(10)],
      ht,
    );
  };
  const fit = (min, s, r, a, b) => cl(Math.floor((min - 25) / ((s + r) / 60)), a, b);
  const Q = [
      (m, i) => {
        const s = [600, 720, 900, 1200][i % 4];
        return quality(
          m,
          fit(m, s, 240, 2, 5),
          s,
          ZV.sweet[1],
          240,
          'en sweet spot',
          'Beaucoup de travail utile, sans la fatigue du seuil. Respire profondément, garde une cadence souple.',
        );
      },
      (m, i) => {
        const s = [360, 480, 600][i % 3];
        return quality(
          m,
          fit(m, s, 240, 3, 6),
          s,
          ZV.seuil[1],
          240,
          'au seuil',
          'La puissance que tu pourrais tenir une heure. Commence dans le bas de la fourchette.',
        );
      },
      (m, i) => {
        const s = [180, 240, 150][i % 3];
        return quality(
          m,
          fit(m, s, s, 4, 7),
          s,
          ZV.pma[1],
          s,
          'en PMA',
          'Développe ta puissance maximale aérobie. Pars prudemment : la dernière doit être aussi forte que la première.',
        );
      },
    ],
    raceF = RACE[c.goal]?.[0] || [80, 88];
  const spec = (m, i) => {
    const long = c.goal === 'triL' || c.goal === 'triXL' || c.goal === 'cyclo',
      s = long ? [1200, 900][i % 2] : [480, 720][i % 2];
    return quality(
      m,
      fit(m, s, 240, 2, 5),
      s,
      raceF,
      240,
      'à intensité de course',
      'Installe la puissance de ton jour J, dans ta position de course.',
    );
  };
  const swim = (kind, title, why, steps) => make('natation', kind, title, why, steps, k),
    W = (m, z = 'souple') => ({ m, p: swimPace(k.css, ZN[z][1]), hr: null }),
    sw = {
      E: m =>
        swim('E', 'Technique et endurance', 'Glisse avant de tirer : le moins de coups de bras possible, sans forcer.', [
          { t: 'warm', ...W(300) },
          {
            rep: 6,
            sets: [
              { t: 'work', ...W(50), n: 'éducatifs' },
              { t: 'rec', s: 15, p: null, hr: null },
            ],
          },
          { t: 'easy', ...W(cl(Math.round((m - 800) / 100) * 100, 300, 3000), 'endurance') },
          { t: 'cool', ...W(200) },
        ]),
      Q: (m, i, sp) => {
        const d = sp ? [200, 300, 400][i % 3] : [100, 50, 200][i % 3],
          aim = sp ? swimPace(k.css, 1.03) : swimPace(k.css, ZN[d === 50 ? 'vite' : 'seuil'][1]),
          n = cl(Math.round((m - 700) / d), 4, 20);
        return swim(
          'Q',
          `${n} × ${d} m ${sp ? 'à allure course' : d === 50 ? 'rapides' : 'au seuil'}`,
          'Allure régulière du premier au dernier. Repars avant d’avoir tout récupéré.',
          [
            { t: 'warm', ...W(400) },
            {
              rep: n,
              sets: [
                { t: 'work', m: d, p: aim, hr: null },
                { t: 'rec', s: d === 50 ? 20 : d === 100 ? 15 : 25, p: null, hr: null },
              ],
            },
            { t: 'cool', ...W(200) },
          ],
        );
      },
    };
  return { k, bike, ride, warm, cool, on, set, Q, spec, sw, swim, W, ht, raceF, G };
}

/* cfg : { goal, name, start, raceDate, raceKm, n (séances par semaine), h (heures actuelles), peak, longDay, ht, ref: {m, sec} | null, levels: {ftp, css, lthr, lthrV, kmh, watts} } */
export function generate(cfg) {
  const G = GOALS[cfg.goal];
  if (!G?.cross) throw new Error('Objectif inconnu');
  const tri = !!G.dist,
    hasRace = cfg.goal !== 'velo';
  if (hasRace && !(cfg.raceDate && diffDays(cfg.start, cfg.raceDate) >= 14))
    throw new Error('Choisis une course dans au moins deux semaines.');
  const vd = cfg.ref ? vdot(cfg.ref.m, cfg.ref.sec) : null;
  if (tri && !(vd > 15 && vd < 90)) throw new Error('Indique un chrono de course à pied récent : tes allures en dépendent.');
  const B = sessions(cfg, G),
    P = vd ? paces(vd) : null,
    R = P && builder({ P, race: P.M, hr: hrEasy(cfg.levels.lthr) }),
    m0 = monday(cfg.start),
    n = hasRace ? Math.min(30, diffDays(m0, monday(cfg.raceDate)) / 7 + 1) : 8,
    taper = G.taper.slice(-Math.max(1, Math.min(G.taper.length, Math.floor(n / 3)))),
    main = hasRace ? n - taper.length : n,
    peak = cfg.peak || cfg.h * 1.35,
    warnings = [],
    out = [],
    weeks = [];
  if (peak > cfg.h * 1.6) warnings.push('Le volume maximal dépasse de plus de 60 % ton volume actuel. Le risque de blessure augmente.');
  const least = { triS: 4, triM: 5, triL: 7, triXL: 9, cyclo: 4 }[cfg.goal];
  if (least && peak < least) warnings.push(`Pour cet objectif, un pic d’environ ${least} heures par semaine est un minimum confortable.`);
  if (cfg.goal === 'triL' && n < 12) warnings.push('Moins de 12 semaines, c’est court pour un format L.');
  if (cfg.goal === 'triXL' && n < 18) warnings.push('Moins de 18 semaines, c’est court pour un format XL.');
  if (hasRace && n >= 30) warnings.push('Le plan est limité à 30 semaines : recrée-le à l’approche de la course.');
  if (!cfg.levels.ftp) warnings.push('Ta FTP n’est pas connue : les séances de vélo s’affichent en fréquence cardiaque ou en % de FTP.');
  // Une sortie de moins de trois semaines utiles ne laisse pas la place à une progression.
  const need = hasRace && !tri && cfg.raceKm ? (cfg.raceKm / cfg.levels.kmh) * 60 : 0,
    capV = tri ? LONG[cfg.goal][0] : need ? cl(r5(need * 0.8), 120, 330) : 240,
    slots = (tri ? TRI : BIKE).slice(0, cfg.n).sort((a, b) => a[0] - b[0]);
  let up = 0,
    qi = 0,
    ri = 0,
    si = 0;
  for (let w = 0; w < n; w++) {
    const mon = addDays(m0, w * 7),
      isRace = hasRace && w === n - 1,
      tap = hasRace && w >= main ? taper[w - main] : 0,
      rest = !tap && w % 4 === 3 && w < main - 1,
      base = Math.min(peak, cfg.h * 1.06 ** up);
    if (!rest && !tap) up++;
    const h = base * (tap || (rest ? 0.7 : 1)),
      f = w / main,
      phase = tap
        ? 'Affûtage'
        : rest
          ? 'Récupération'
          : !hasRace
            ? 'Progression'
            : f < 0.4
              ? 'Base'
              : f < 0.7
                ? 'Développement'
                : 'Spécifique',
      soft = !!(tap || rest);
    const list = isRace ? raceWeek() : week();
    function week() {
      const has = k => slots.some(s => s[1] === k),
        sh = tri ? SHARE[cfg.goal] : [0, 1, 0],
        // Un sport sans séance cette semaine laisse son temps aux autres.
        on = [has('N1'), has('VL'), has('CQ')],
        tot = sh.reduce((t, x, i) => t + (on[i] ? x : 0), 0),
        [hn, hv, hc] = sh.map((x, i) => (on[i] ? (x / tot) * h * 60 : 0)),
        // Vélo
        easyV = slots.filter(s => s[1] === 'VE' || s[1] === 'VR').length,
        hardV = slots.filter(s => s[1] === 'VQ' || s[1] === 'V2').length,
        vq = hardV ? cl(r5(hv * (hardV > 1 ? 0.22 : 0.32)), 50, soft ? 60 : 90) : 0,
        vl = cl(r5((hv - vq * hardV) * (easyV ? 0.62 : 1)), 60, capV),
        ve = easyV ? cl(r5((hv - vq * hardV - vl) / easyV), 40, 120) : 0,
        // Course, en kilomètres
        pk = P ? (P.E[0] + P.E[1]) / 120 : 0,
        easyC = slots.filter(s => s[1] === 'CE').length,
        cq = has('CQ') ? cl(hc * (has('CL') ? 0.36 : 1), 35, 70) : 0,
        clg = has('CL') ? cl((hc - cq) * (easyC ? 0.62 : 1), 40, LONG[cfg.goal]?.[1] || 60) : 0,
        ce = easyC ? cl(hc - cq - clg, 30, 60) : 0,
        // Natation, en mètres
        nN = slots.filter(s => s[1][0] === 'N').length,
        ms = nN ? cl(Math.round(((hn / nN) * 60) / (B.k.css * 1.2)) * 100, 1000, 4000) : 0,
        brick = tri && !soft && phase !== 'Base' && (phase === 'Spécifique' || w % 2 === 1);
      const L = [];
      for (const [o, k] of slots) {
        const d = addDays(mon, (((cfg.longDay + o) % 7) + 7) % 7);
        let s;
        if (k === 'VL') {
          const main_ = phase === 'Spécifique' && vl >= 110 ? r5(cl(vl * 0.3, 30, 90)) : 0;
          s = main_
            ? B.bike(
                'L',
                `Sortie longue avec ${main_} min à intensité de course`,
                'Tu apprends à tenir ta puissance de course, à boire et à manger sur le vélo.',
                [B.ride(r5((vl - main_) * 0.6)), B.on(main_ * 60, B.raceF), B.ride(Math.max(10, vl - main_ - r5((vl - main_) * 0.6)))],
              )
            : B.bike(
                vl >= 90 ? 'L' : 'E',
                vl >= 90 ? 'Sortie longue' : 'Sortie en endurance',
                'La base de tout le reste. Reste en aisance, mange et bois dès la première heure.',
                [B.ride(vl)],
              );
        }
        if (k === 'VQ' || k === 'V2') {
          const m = vq;
          s = soft
            ? B.Q[0](Math.min(m, 55), 0)
            : phase === 'Spécifique'
              ? k === 'V2' || (tri && qi % 3 === 2)
                ? B.Q[1](m, qi)
                : B.spec(m, qi)
              : phase === 'Base'
                ? B.Q[k === 'V2' ? 1 : 0](m, qi)
                : k === 'V2'
                  ? B.Q[1](m, qi)
                  : B.Q[qi % 2 ? 1 : 2](m, qi);
          qi++;
        }
        if (k === 'VE')
          s = B.bike(
            'E',
            cfg.ht ? 'Endurance sur home trainer' : 'Sortie en endurance',
            'Du volume facile. Tu dois pouvoir parler sans t’essouffler.',
            [B.ride(ve)],
            B.ht,
          );
        if (k === 'VR') s = B.bike('E', 'Décrassage', 'Fais tourner les jambes sans appuyer.', [B.ride(Math.min(45, ve), [50, 60])], B.ht);
        if (k === 'CQ') {
          const km = cq / pk;
          s = soft
            ? R.E(cl(km * 0.8, 5, 9), true)
            : phase === 'Base' && ri % 2
              ? R.H(ri >> 1)
              : ri % 2 || phase === 'Spécifique'
                ? R.T(cl(km * 0.42, 3, 9), ri)
                : R.V(cl(km * 0.35, 2.4, 5), ri >> 1);
          ri++;
        }
        if (k === 'CL') s = R.L(cl(Math.round((clg / pk) * 2) / 2, 6, 30), '');
        if (k === 'CE') s = R.E(cl(Math.round((ce / pk) * 2) / 2, 4, 11), false);
        if (k[0] === 'N') {
          s = k === 'N2' || soft ? B.sw.E(ms) : B.sw.Q(ms, si++, phase === 'Spécifique');
          s.at = k === 'N2' || k === 'N3' ? 'm' : undefined;
        }
        L.push([d, s]);
        if (k === 'VL' && brick) {
          const km = cl(
            Math.round({ triS: 3, triM: 4, triL: 6, triXL: 7 }[cfg.goal] * (phase === 'Spécifique' ? 1.2 : 0.8) * 2) / 2,
            2.5,
            9,
          );
          L.push([
            d,
            {
              ...R.E(km),
              title: 'Course enchaînée',
              why: 'Pars dès que le vélo est posé. Petites foulées : les jambes reviennent après quelques minutes.',
              suite: true,
            },
          ]);
        }
      }
      return L;
    }
    function raceWeek() {
      const D = cfg.raceDate,
        L = [
          [
            5,
            B.bike(
              'Q',
              'Rappel de puissance',
              'Un peu d’intensité, très peu de fatigue.',
              [B.warm(15), B.set(3, 180, ZV.seuil[1], 180), B.cool(12)],
              B.ht,
            ),
          ],
          [1, B.bike('E', 'Déblocage', 'Fais tourner les jambes et vérifie ton matériel.', [B.ride(25, [55, 70])])],
        ];
      if (!tri) {
        L.push([3, B.bike('E', 'Sortie courte', 'Souple, pour garder le rythme.', [B.ride(50)])]);
        const min = need || 180;
        return [
          ...L,
          [
            0,
            B.bike('C', cfg.name || G.label, 'Jour J. Mange et bois tôt, garde de la réserve pour le dernier tiers.', [
              {
                t: 'work',
                m: Math.round((cfg.raceKm || (min / 60) * cfg.levels.kmh) * 1000),
                p: null,
                f: min > 240 ? [68, 78] : min > 150 ? [72, 84] : [80, 90],
                hr: null,
              },
            ]),
          ],
        ].map(([o, s]) => [addDays(D, -o), s]);
      }
      const [a, b, c] = G.dist,
        z = { triS: 1.02, triM: 1.05, triL: 1.07, triXL: 1.1 }[cfg.goal],
        pr = Math.round((predict(vd, FLAT[cfg.goal]) / (FLAT[cfg.goal] / 1000)) * RACE[cfg.goal][1]);
      L.push([3, B.sw.E(1200)], [2, R.E(5, true)]);
      const nm = cfg.name || G.label;
      return [
        ...L,
        [
          0,
          {
            ...B.swim('C', `${nm} : natation`, 'Pars sur le côté si tu veux éviter la bousculade, et trouve vite ton souffle.', [
              { t: 'work', m: a, p: swimPace(B.k.css, z), hr: null },
            ]),
            at: 'm',
          },
        ],
        [
          0,
          {
            ...B.bike(
              'C',
              `${nm} : vélo`,
              'Les dix premières minutes doivent sembler faciles. Mange et bois sans attendre d’avoir faim.',
              [{ t: 'work', m: b * 1000, p: null, f: B.raceF, hr: null }],
              { suite: true },
            ),
            at: 'm',
          },
        ],
        [
          0,
          {
            kind: 'C',
            title: `${nm} : course`,
            why: 'Petites foulées au début, ton allure ensuite.',
            steps: [{ t: 'work', m: Math.round(c * 1000), p: [pr - 4, pr + 4], hr: null }],
            km: c,
            sec: Math.round(c * pr),
            suite: true,
            at: 'm',
          },
        ],
      ].map(([o, s]) => [addDays(D, -o), s]);
    }
    const keep = list
      .filter(([d]) => d >= cfg.start && (!hasRace || d <= cfg.raceDate) && (!isRace || d >= mon))
      .map(([date, s]) => ({ date, ...s }))
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    out.push(...keep);
    weeks.push({
      monday: mon,
      phase: isRace ? 'Course' : phase,
      km: Math.round(keep.reduce((t, s) => t + (s.sport ? 0 : s.km), 0)),
      h: Math.round((keep.reduce((t, s) => t + s.sec, 0) / 3600) * 10) / 10,
    });
  }
  return { workouts: out, weeks, warnings, paces: P };
}
