// Import de plans : texte libre, tableau, CSV, JSON Foulée, ancien format { weeks: [...] } ou page HTML qui le contient.
import { addDays, monday, dow, diffDays, totals, predict, paces, vdot, fKm, fPace, fDur } from './plan.js';
import * as K from './cross.js';
const DAYS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'],
  MON = ['janv', 'f[ée]vr?', 'mars', 'avr', 'mai', 'juin', 'juil', 'ao[uû]t', 'sept?', 'oct', 'nov', 'd[ée]c'];
const D_WORD = /^(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|lun|mar|mer|jeu|ven|sam|dim)\b\.?/i;
const EASY = /facile|footing|endurance|\bef\b|[ée]chauff|retour|calme|trot|d[ée]crass|rel[aâ]ch|\bcool\b|r[ée]cup|tranquille/i,
  PC = '([2-9]):([0-5]\\d)';

const clean = t =>
  t
    .replace(/[’′‘]/g, "'")
    .replace(/''|[″“”]/g, '"')
    .replace(/[×✕✖]/g, 'x')
    .replace(/[–—−]/g, '-')
    .replace(/[\u00a0\u202f\u2009]/g, ' ')
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/\*\*|__/g, '')
    .replace(/(\d{1,2})'(\d\d)"?\s*(?:\/|au|par)\s*km/gi, '$1:$2 /km')
    .replace(/(à|entre|allure|et|-)\s*(\d)'(\d\d)\b"?/gi, '$1 $2:$3')
    .replace(/\/\s*km\b|\bau km\b|\bmin\s*\/\s*km\b/gi, ' ');
function qty(s) {
  let r;
  if ((r = s.match(/(\d+(?:\.\d+)?)\s*(?:derniers?\s+|premiers?\s+)?(kms?|k|m|m[èe]tres?)\b/i))) {
    const m = Math.round(+r[1] * (/^k/i.test(r[2]) ? 1000 : 1));
    if (m > 0) return { q: { m }, t: r[0], i: r.index };
  }
  if ((r = s.match(/(\d+)\s*h(?:eures?)?\s*(\d{1,2})?(?![a-z\d])/i)))
    return { q: { s: +r[1] * 3600 + (+r[2] || 0) * 60 }, t: r[0], i: r.index };
  if ((r = s.match(/(\d+)\s*(?:min(?:utes?)?|mn|')\s*(?:(\d{1,2})\b\s*(?:s(?:ec)?\b|")?)?/i)))
    return { q: { s: +r[1] * 60 + (+r[2] || 0) }, t: r[0], i: r.index };
  if ((r = s.match(/(\d+)\s*(?:s(?:ec(?:ondes?)?)?\b|")/i))) return { q: { s: +r[1] }, t: r[0], i: r.index };
  return null;
}
/* Cible d'une étape de natation (min:s aux 100 m) ou de vélo (% de FTP, watts, nom de zone). */
function crossAim(s, c) {
  let r;
  if (c.sport === 'natation') {
    if ((r = s.match(/(?<![\d:])([0-4]):([0-5]\d)\s*(?:-|à|et)\s*([0-4]):([0-5]\d)(?![\d:])/)))
      return { p: [(+r[1] * 60 + +r[2]) * 10, (+r[3] * 60 + +r[4]) * 10].sort((a, b) => a - b) };
    if ((r = s.match(/(?<![\d:])([0-4]):([0-5]\d)(?![\d:])/)))
      return { p: [(+r[1] * 60 + +r[2]) * 10 - 20, (+r[1] * 60 + +r[2]) * 10 + 20] };
    const k = /seuil|css/i.test(s) ? 'seuil' : /vite|sprint|vma/i.test(s) ? 'vite' : null;
    return { p: k && c.css ? K.swimPace(c.css, K.ZN[k][1]) : null };
  }
  const two = x => (x[0] < x[1] ? x : [Math.max(20, x[0] - 3), x[0] + 3]);
  if ((r = s.match(/(\d{2,3})\s*(?:-|à|et)\s*(\d{2,3})\s*%/))) return { f: two([+r[1], +r[2]]) };
  if ((r = s.match(/(\d{2,3})\s*%/))) return { f: two([+r[1], +r[1]]) };
  // Des watts écrits en toutes lettres restent exacts, quelle que soit la FTP.
  if ((r = s.match(/(\d{2,4})\s*(?:-|à|et)\s*(\d{2,4})\s*w(?:atts?)?\b/i)))
    return K.exact(
      [+r[1], +r[2]].sort((a, b) => a - b),
      c.ftp,
    );
  if ((r = s.match(/(\d{2,4})\s*w(?:atts?)?\b/i))) return K.exact([+r[1], +r[1]], c.ftp);
  const z = /sweet/i.test(s)
    ? 'sweet'
    : /sprint|\bz6\b/i.test(s)
      ? 'sprint'
      : /pma|\bvo2|\bz5\b/i.test(s)
        ? 'pma'
        : /seuil|\bz4\b/i.test(s)
          ? 'seuil'
          : /tempo|\bz3\b/i.test(s)
            ? 'tempo'
            : /endurance|facile|\bz2\b|a[ée]robie/i.test(s)
              ? 'endurance'
              : /souple|\bz1\b|moulin/i.test(s)
                ? 'recup'
                : null;
  return { f: z ? [...K.ZV[z][1]] : null };
}
/* Le sport d'une séance, lu dans son titre ou au début de ses étapes. */
export function sportOf(title, text = '') {
  const t = title || '',
    b = (text || '').trim(),
    bike = /v[ée]lo|home[\s-]?trainer|\bht\b|cyclisme|\bbike\b/i,
    swim = /natation|piscine|\bnage|eau libre|\bswim/i,
    first = /^(?:v[ée]lo|home[\s-]?trainer|ht\b|cyclisme|natation|piscine|nage)/i;
  // « Footing après le vélo » reste une course.
  if (/^(footing|course|\bcap\b|run)/i.test(t)) return null;
  const x = swim.test(t) || (first.test(b) && swim.test(b.slice(0, 12))) ? 'natation' : bike.test(t) || first.test(b) ? 'velo' : null;
  return x && { sport: x, ...(x === 'velo' && /home[\s-]?trainer|\bht\b/i.test(t + ' ' + b.slice(0, 20)) ? { ht: true } : {}) };
}
function paceOf(s, c) {
  let r = s.match(new RegExp(`(?<![\\d:])${PC}\\s*(?:-|à|et)\\s*${PC}(?![\\d:])`));
  if (r) {
    const a = +r[1] * 60 + +r[2],
      b = +r[3] * 60 + +r[4];
    return [Math.min(a, b), Math.max(a, b)];
  }
  if ((r = s.match(new RegExp(`(?<![\\d:])${PC}(?![\\d:])`)))) {
    const a = +r[1] * 60 + +r[2];
    return [a - 2, a + 2];
  }
  const P = c.paces,
    R = x => (x ? [Math.round(x) - 3, Math.round(x) + 3] : null);
  if (!P) return null;
  if ((r = s.match(/(\d{2,3})\s*%\s*(?:de\s*)?(?:la\s*)?vma/i))) return R((P.I * 0.98) / (+r[1] / 100));
  if (/(allure|\bas)\s*-?\s*(semi|21)/i.test(s)) return R(c.semi || P.T * 1.02);
  if (/(allure|\bas)\s*-?\s*(marathon|42)/i.test(s)) return R(P.M);
  if (/(allure|\bas)\s*-?\s*10/i.test(s)) return R(P.T * 0.97);
  if (/(allure|\bas)\s*-?\s*5\b/i.test(s)) return R(P.I * 1.01);
  if (/allure\s*(de\s*)?(course|objectif|sp[ée]cifique|cible)/i.test(s)) return R(c.race || c.semi || P.T);
  if (/seuil|tempo/i.test(s)) return R(P.T);
  if (/\bvma\b|\bvo2/i.test(s)) return R(P.I);
  return null;
}
const hrOf = s => {
  const r =
    s.match(/(\d{2,3})\s*(?:-|à|et)\s*(\d{2,3})\s*(?:bpm|puls)/i) ||
    (/\bfc\b/i.test(s) && s.match(/(1\d\d|2[0-3]\d)\s*(?:-|à|et)\s*(1\d\d|2[0-3]\d)/));
  return r ? [Math.min(+r[1], +r[2]), Math.max(+r[1], +r[2])] : null;
};
/* Découpe hors parenthèses. */
function split(t) {
  const out = [];
  let d = 0,
    c = '';
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (ch === '(') d++;
    if (ch === ')') d = Math.max(0, d - 1);
    const puis = d === 0 && /^\s+(puis|suivis? de)\s+/i.exec(t.slice(i));
    if (puis) {
      out.push(c);
      c = '';
      i += puis[0].length - 1;
      continue;
    }
    if (d === 0 && /[+;\n,]/.test(ch)) {
      out.push(c);
      c = '';
    } else c += ch;
  }
  out.push(c);
  return out
    .map(x =>
      x
        .trim()
        .replace(/^[-•·*]\s*/, '')
        .replace(/^(et|ensuite)\s+/i, '')
        .replace(/\.$/, ''),
    )
    .filter(Boolean);
}
const REC = /(?:\br[ée]cup[a-zéè]*\.?|\brepos|\brec\b\.?|\br(?=\s*[=:]?\s*\d))\s*[=:]?\s*(?:de\s+)?/i;
const LAP = /\blap\b|jusqu'?\s*au\s*(?:bouton|lap)|\blibre\b/i;
function recOf(s) {
  const r = s.match(REC) || s.match(/\br[ée]cup\w*(?=\s*lap)/i);
  if (!r) return null;
  if (LAP.test(s.slice(r.index)))
    return { step: { t: 'rec', ...(qty(s.slice(r.index))?.q || { s: 90 }), p: null, hr: null, lap: true }, i: r.index };
  const q = qty(s.slice(r.index));
  return q ? { step: { t: 'rec', ...q.q, p: null, hr: null }, i: r.index } : null;
}

export function parseSession(text, c = {}) {
  const steps = [],
    bad = [],
    notes = [],
    slow = (c.ePace || 330) * 0.93;
  let lastRep = null;
  const single = (s, inRep) => {
    // « Échauffement lap » : sans longueur, l'étape dure jusqu'au bouton Lap.
    const lap = LAP.test(s),
      warmish = /[ée]chauff|warm/i.test(s),
      q = qty(s) || (lap ? { q: warmish ? { m: 3000 } : inRep ? { s: 90 } : { m: 2000 }, i: 0, t: '' } : null);
    if (!q) return null;
    const rest = s.slice(0, q.i) + ' ' + s.slice(q.i + q.t.length),
      p = c.sport ? null : paceOf(rest, c),
      hr = hrOf(rest);
    const t = /[ée]chauff|warm/i.test(s)
      ? 'warm'
      : /retour|\brc\b|\brac\b|calme|cool/i.test(s)
        ? 'cool'
        : inRep
          ? /r[ée]cup|trot|marche|repos/i.test(s)
            ? 'rec'
            : 'work'
          : /^r[ée]cup\.?$/i.test(rest.trim())
            ? 'rec'
            : (p && p[1] < slow) || /\befforts?\b/i.test(s)
              ? 'work'
              : 'easy';
    if (c.sport) {
      const a = crossAim(rest, c),
        hot = a.f ? a.f[0] >= 76 : a.w ? true : a.p && c.css ? a.p[0] < c.css * 10 * 1.06 : !!a.p,
        k = t === 'easy' && (hot || /\befforts?\b/i.test(s)) ? 'work' : t === 'work' && !inRep && !hot && !/effort/i.test(s) ? 'easy' : t;
      return { t: k, ...q.q, p: a.p || null, ...(a.f ? { f: a.f } : {}), ...(a.w ? { w: a.w } : {}), hr, ...(lap ? { lap: true } : {}) };
    }
    return { t, ...q.q, p: t === 'rec' ? null : p, hr, ...(lap ? { lap: true } : {}) };
  };
  const rep = (n, inner) => {
    n = Math.max(1, Math.min(60, n));
    inner = inner.trim();
    let r;
    if ((r = inner.match(/^\(([\s\S]*)\)\s*(.*)$/))) {
      const sub = parseSession(r[1].replace(/\s\/\s/g, ' + '), c),
        tail = recOf(r[2]) || null;
      bad.push(...sub.bad);
      if (!sub.steps.length) return false;
      if (sub.steps.some(s => s.rep)) {
        for (let i = 0; i < n; i++) {
          steps.push(...structuredClone(sub.steps));
          if (i < n - 1) steps.push(tail?.step || { t: 'rec', s: 180, p: null, hr: null });
        }
        return true;
      }
      const sets = sub.steps.map(s => ({ ...s, t: s.t === 'rec' ? 'rec' : 'work' }));
      if (tail) sets.push(tail.step);
      if (!sets.some(s => s.t === 'rec')) {
        sets.push({ t: 'rec', s: 90, p: null, hr: null });
        notes.push('récupération non précisée, réglée sur 1 min 30');
      }
      steps.push((lastRep = { rep: Math.min(20, n), sets }));
      return true;
    }
    if ((r = inner.match(/^(\d+)\s*\/\s*(\d+)(?!\s*(?:km|m)\b)/))) {
      const u = x => (x < 10 ? x * 60 : x),
        a = c.sport ? crossAim(inner.slice(r[0].length), c) : { p: paceOf(inner.slice(r[0].length), c) };
      steps.push(
        (lastRep = {
          rep: Math.min(20, n),
          sets: [
            { t: 'work', s: u(+r[1]), p: a.p || null, ...(a.f ? { f: a.f } : {}), ...(a.w ? { w: a.w } : {}), hr: hrOf(inner) },
            { t: 'rec', s: u(+r[2]), p: null, hr: null },
          ],
        }),
      );
      return true;
    }
    const rc = recOf(inner),
      body = rc ? inner.slice(0, rc.i) : inner,
      sl = body.match(/^(.+?)\s*\/\s*(\d.*)$/),
      w = single(sl ? sl[1] + ' ' + (sl[2].match(/(?:à|@|allure|\d+\s*%).*/i)?.[0] || '') : body, true);
    if (!w) return false;
    w.t = 'work';
    if (EASY.test(body) && !w.p) w.p = null;
    const rs = rc?.step || (sl && qty(sl[2]) ? { t: 'rec', ...qty(sl[2]).q, p: null, hr: null } : null),
      g = { rep: Math.min(20, n), sets: [w, rs || { t: 'rec', s: 90, p: null, hr: null }] };
    if (!rs) g.auto = true;
    steps.push((lastRep = g));
    if (n > 20) steps.push((lastRep = { ...structuredClone(g), rep: Math.min(20, n - 20) }));
    return true;
  };
  for (let s of split(clean(text))) {
    s = s.replace(/^\((.*)\)$/, '$1');
    let r;
    if (/^\(?\s*(fc|fr[ée]quence)/i.test(s)) {
      const hr = hrOf(s);
      if (hr) {
        const F = steps.flatMap(x => (x.rep ? x.sets : [x])),
          W = F.filter(x => x.t === 'work' && x.p);
        if (/fin|r[ée]p[ée]tition|effort/i.test(s))
          (W.length ? W : F).forEach(x => {
            if (x.t !== 'rec') x.hr ||= hr;
          });
        else {
          const l = F.filter(x => x.t !== 'rec').at(-1);
          if (l) l.hr ||= hr;
        }
      }
      continue;
    }
    if (REC.test(s) && s.match(REC).index === 0) {
      const x = recOf(s);
      if (x && lastRep) {
        const i = lastRep.sets.findIndex(y => y.t === 'rec');
        if (i >= 0) lastRep.sets[i] = x.step;
        else lastRep.sets.push(x.step);
        delete lastRep.auto;
      } else if (x) steps.push(x.step);
      continue;
    }
    if ((r = s.match(/(\d+)\s*(?:x\s*)?(?:lignes? droites?|\blds?\b|acc[ée]l[ée]rations?)(?:\s*de\s*(\d+)\s*(m|s)\b)?/i))) {
      const k = r[3] === 's' ? { s: +r[2] } : { m: +(r[2] || 100) };
      const head = s.slice(0, r.index);
      if (/\d/.test(head)) {
        const x = single(head);
        if (x) steps.push(x);
      }
      steps.push(
        (lastRep = {
          rep: Math.min(20, +r[1]),
          sets: [
            { t: 'work', ...k, p: null, hr: null },
            { t: 'rec', s: 60, p: null, hr: null },
          ],
        }),
      );
      continue;
    }
    if ((r = s.match(/(?:^|[\s:])(\d{1,2})\s*(?:x|fois)\s*(?=[\d(])/i)) && r.index < 40) {
      if (rep(+r[1], s.slice(r.index + r[0].length))) continue;
      bad.push(s);
      continue;
    }
    const x = single(s);
    if (x) {
      steps.push(x);
      lastRep = null;
      continue;
    }
    const l = steps.at(-1),
      p = c.sport ? null : paceOf(s, c);
    if (p && l && !l.rep && !l.p) {
      l.p = p;
      if (p[1] < slow && l.t === 'easy') l.t = 'work';
      continue;
    }
    if (/\d/.test(s) && !/jamais|sous|max|objectif|cible/i.test(s)) bad.push(s);
  }
  for (const s of steps)
    if (s.auto) {
      delete s.auto;
      notes.push('récupération non précisée, réglée sur 1 min 30');
    }
  const warm = steps.filter(s => s.t === 'warm');
  if (warm.length && steps[0].t !== 'warm') steps.sort((a, b) => (b.t === 'warm') - (a.t === 'warm'));
  // Un effort isolé et facile en tête ou en queue d'une séance rapide sert d'échauffement ou de retour au calme.
  if (steps.some(s => s.rep || s.t === 'work')) {
    if (steps[0].t === 'easy' && steps.length > 2) steps[0].t = 'warm';
    if (steps.at(-1).t === 'easy' && steps.length > 2) steps.at(-1).t = 'cool';
  }
  return { steps, bad, notes: [...new Set(notes)] };
}
/* La séance écrite dans la langue que parseSession sait relire. */
export function toText(steps, sport) {
  const q = s => (s.lap ? '' : s.m ? (s.m % 1000 ? s.m + ' m' : s.m / 1000 + ' km') : s.s % 60 ? s.s + ' s' : s.s / 60 + ' min'),
    aim = s =>
      s.w
        ? ` à ${s.w[0] === s.w[1] ? s.w[0] : s.w.join('-')} W`
        : s.f
          ? ` à ${s.f[0]}-${s.f[1]} %`
          : sport === 'natation'
            ? s.p
              ? ` à ${K.f100(s.p[0])}-${K.f100(s.p[1])}`
              : ''
            : (s.p ? ` à ${fPace(s.p[0])}-${fPace(s.p[1])}` : '') + (s.hr && (!s.p || s.t !== 'work') ? ` ${s.hr[0]}-${s.hr[1]} bpm` : ''),
    one = (s, inRep) => {
      const w = { warm: 'échauffement', cool: 'retour au calme', easy: 'facile', rec: 'récup', work: inRep ? '' : 'effort' }[s.t];
      return `${q(s)} ${w}${s.lap ? ' lap' : ''}${aim(s)}`.trim().replace(/ +/g, ' ');
    };
  return steps
    .map(s => {
      if (!s.rep) return one(s);
      const [a, b] = s.sets;
      return s.sets.length === 2 && a.t === 'work' && b.t === 'rec' && !a.lap
        ? `${s.rep} x ${one(a, true)} récup ${b.lap ? 'lap' : q(b)}`
        : `${s.rep} x (${s.sets.map(x => one(x, true)).join(' + ')})`;
    })
    .join('\n');
}
export const autoTitle = (st, km) => {
  const g = st.find(s => s.rep && s.sets.some(x => x.p)) || st.find(s => s.rep && s.sets[0].m !== 100),
    w = st.find(s => s.t === 'work'),
    q = s => (s.lap ? 'libre' : s.m ? (s.m % 1000 ? s.m + ' m' : s.m / 1000 + ' km') : fDur(s.s)),
    mid = p => fPace((p[0] + p[1]) / 2);
  return g
    ? `${g.rep} × ${q(g.sets[0])}${g.sets[0].p ? ' à ' + mid(g.sets[0].p) : ''}`
    : w
      ? `${fKm(km)} dont ${q(w)}${w.p ? ' à ' + mid(w.p) : ''}`
      : km >= 18
        ? 'Sortie longue'
        : 'Footing facile';
};
/* Séance de vélo ou de natation écrite en texte. */
function buildCross(date, title, text, c, kind, sp) {
  const k = { ...c, sport: sp.sport },
    r = parseSession(text.replace(/^\s*(v[ée]lo|home[\s-]?trainer|ht|natation|piscine)\s*:?\s*/i, ''), k);
  if (!r.steps.length) return { bad: [text || title], notes: [] };
  const suite = /encha[iî]n/i.test(title + ' ' + text),
    T = K.totals({ ...sp, steps: r.steps }, c),
    hard = r.steps.some(s => s.t === 'work' || s.sets?.some(x => x.t === 'work'));
  kind ||= date === c.raceDate ? 'C' : /sortie longue|\bsl\b/i.test(title + ' ' + text) || T.sec >= 9000 ? 'L' : hard ? 'Q' : 'E';
  const name = (title || '').replace(/^\s*(v[ée]lo|home[\s-]?trainer|ht|natation|piscine)\s*[:,-]\s*/i, '').trim(),
    w = K.make(sp.sport, kind, (name || K.autoTitle(r.steps, sp, c)).slice(0, 120), '', r.steps, c, {
      ...(sp.ht ? { ht: true } : {}),
      ...(suite ? { suite: true } : {}),
    });
  w.title = w.title[0].toUpperCase() + w.title.slice(1);
  return { w: { date, ...w }, bad: r.bad, notes: r.notes };
}
export function build(date, title, text, c, kind) {
  const sp = sportOf(title, text);
  if (sp) return buildCross(date, title, text, c, kind, sp);
  const r = parseSession(text, c);
  if (!r.steps.length) return { bad: [text || title], notes: [] };
  const T = totals(r.steps, c.ePace || 330),
    q = r.steps.some(s => (s.t === 'work' && s.p) || s.sets?.some(x => x.t === 'work' && (x.p || !(x.m <= 150))));
  kind ||=
    date === c.raceDate || (/\b(course|comp[ée]tition|dossard)\b/i.test(title || '') && /jour|objectif|officiel/i.test(title || ''))
      ? 'C'
      : /sortie longue|\bsl\b|long run/i.test(title + ' ' + text) || T.km >= 18
        ? 'L'
        : q
          ? 'Q'
          : 'E';
  return {
    w: {
      date,
      kind,
      title: (title || autoTitle(r.steps, T.km)).slice(0, 120),
      why: '',
      steps: r.steps,
      km: +T.km.toFixed(1),
      sec: Math.round(T.sec),
      ...(/encha[iî]n/i.test(title || '') ? { suite: true } : {}),
    },
    bad: r.bad,
    notes: r.notes,
  };
}
function dateAt(s, today) {
  let r;
  const ok = (y, m, d) => {
      const x = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      return m >= 1 && m <= 12 && d >= 1 && addDays(x, 0) === x ? x : null;
    },
    guess = (m, d) => {
      const y = +today.slice(0, 4),
        a = [y - 1, y, y + 1].map(k => ok(k, m, d)).filter(Boolean);
      return a.find(x => diffDays(today, x) > -90) || null;
    };
  if ((r = s.match(/^(\d{4})-(\d\d)-(\d\d)/))) return { d: ok(+r[1], +r[2], +r[3]), n: r[0].length };
  if ((r = s.match(/^(\d{1,2})[/.](\d{1,2})(?:[/.](\d{4}|\d\d))?(?!\d)/)))
    return { d: r[3] ? ok(r[3].length === 2 ? 2000 + +r[3] : +r[3], +r[2], +r[1]) : guess(+r[2], +r[1]), n: r[0].length };
  if ((r = s.match(/^(\d{1,2})(?:er)?\s+([a-zéûû]+)\.?(?:\s+(\d{4}))?/i))) {
    const m = MON.findIndex(x => new RegExp('^' + x, 'i').test(r[2])) + 1;
    if (m) return { d: r[3] ? ok(+r[3], m, +r[1]) : guess(m, +r[1]), n: r[0].length };
  }
  return null;
}
const csv = (l, d) => {
  const o = [];
  let c = '',
    q = false;
  for (const ch of l) {
    if (ch === '"') q = !q;
    else if (ch === d && !q) {
      o.push(c);
      c = '';
    } else c += ch;
  }
  return [...o, c].map(x => x.trim());
};

function fromText(text, c) {
  const res = [],
    bad = [],
    notes = [];
  let rest = 0,
    week = null,
    cur = null;
  const flush = () => {
    if (!cur) return;
    const { d, title, body } = cur;
    cur = null;
    if (/^\W*(repos|rest|off|cong[ée])\b/i.test(title || body) && !/\d\s*(km|min)/i.test(body)) {
      rest++;
      return;
    }
    const r = build(d, title, body, c);
    if (r.w) res.push(r.w);
    r.bad.forEach(x => bad.push({ date: d, text: x }));
    r.notes.forEach(x => notes.push({ date: d, text: x }));
  };
  for (let raw of text.split(/\r?\n/)) {
    let l = raw.trim().replace(/^```.*$/, '');
    if (!l || /^\|?[\s:|-]+\|?$/.test(l)) continue;
    l = l
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .trim()
      .replace(/^[-•·*]\s+/, '')
      .replace(/^#+\s*/, '')
      .replace(/\*\*/g, '');
    const wk = l.match(/^(?:semaine|sem\.?|week|s)\s*(\d{1,2})\b/i);
    if (wk) {
      flush();
      week = +wk[1];
      const inl = l.slice(wk[0].length).match(/^\s*[-:|,]?\s*((?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\b.*)/i);
      if (!inl) continue;
      l = inl[1];
    }
    let dn = l.match(D_WORD),
      pos = dn ? dn[0].length : 0,
      at = dateAt(l.slice(pos).replace(/^[\s,]+/, ''), c.today),
      d = at?.d;
    if (at) pos += l.slice(pos).match(/^[\s,]*/)[0].length + at.n;
    else if (dn) {
      const i = DAYS.findIndex(x => x.startsWith(dn[1].toLowerCase().slice(0, 3)));
      if (week != null) d = addDays(c.start, (week - 1) * 7 + i);
      else {
        d = addDays(c.start, i);
      }
    }
    if (!d) {
      if (cur && /\d/.test(l) && !/^date\b/i.test(l)) cur.body += '\n' + l;
      else if (/\d\s*(km|min|x|×)/i.test(l) && !cur) bad.push({ date: null, text: l });
      continue;
    }
    flush();
    let b = l
        .slice(pos)
        .replace(/^\s*[:|;,\t)\]–—-]+\s*/, '')
        .trim(),
      f = null;
    for (const k of ['|', '\t', ';'])
      if (b.includes(k)) {
        f = csv(b, k);
        break;
      }
    if (!f && c.comma) f = csv(b, ',');
    if (f && f.length > 1) {
      if (D_WORD.test(f[0]) && f[0].length < 10) f.shift();
      cur = f.length > 1 ? { d, title: f[0], body: f.slice(1).filter(Boolean).join('\n') || f[0] } : { d, title: '', body: f[0] };
    } else {
      const m = b.match(/^([^\d:]{3,60}?)\s*:\s+(.+)$/);
      cur = m ? { d, title: m[1], body: m[2] } : { d, title: '', body: b };
    }
  }
  flush();
  return { workouts: res, bad, notes, rest };
}
function fromWeeks(j, c) {
  const res = [],
    bad = [],
    notes = [];
  let rest = 0,
    race = null;
  for (const wk of j.weeks)
    (wk.days || []).forEach((p, i) => {
      const date = p.d || addDays(wk.m, i);
      if (p.k === 'R' || !(p.km > 0)) {
        rest++;
        return;
      }
      if (p.k === 'C') {
        race = { date, name: p.t, km: p.km };
        const a = p.w ? [Math.round(p.w.lo), Math.round(p.w.hi)] : p.ep ? [Math.round(p.ep) - 2, Math.round(p.ep) + 2] : null;
        const km = Math.abs(p.km - 21.1) < 0.06 ? 21.0975 : p.km;
        res.push({
          date,
          kind: 'C',
          title: p.t,
          why: (p.steps || []).join('. ').slice(0, 400),
          steps: [{ t: 'work', m: Math.round(km * 1000), p: a, hr: null }],
          km: +km.toFixed(1),
          sec: Math.round(km * (p.ep || 300)),
        });
        return;
      }
      const r = build(
        date,
        p.t,
        (p.steps || []).join('\n') || `${p.km} km`,
        c,
        p.k === 'T' ? 'Q' : ['E', 'Q', 'L'].includes(p.k) ? p.k : null,
      );
      if (r.w) {
        if (p.k !== 'E' && p.sub) r.w.why = p.sub;
        res.push(r.w);
      }
      r.bad.forEach(x => bad.push({ date, text: x }));
      r.notes.forEach(x => notes.push({ date, text: x }));
    });
  const phases = j.weeks.map(w => ({ monday: w.m, phase: String(w.name || '').slice(0, 60) }));
  return {
    workouts: res,
    bad,
    notes,
    rest,
    phases,
    name: j.name || (race ? race.name : null),
    raceDate: race?.date || null,
    raceKm: race?.km,
  };
}
/* ---------- JSON quelconque : on y cherche des objets qui ont un jour et un contenu ---------- */
const norm = k =>
    k
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, ''),
  KEYS = {
    date: 'date datedelaseance startdate when quand jour day d',
    week: 'semaine week weeknumber numerosemaine numsemaine semainenumero sem numero number num n',
    start: 'startdate datedebut debut start lundi monday weekstart',
    title: 'titre title nom name intitule label seance session workout type typeseance sessiontype activite activity',
    text: 'details detail description desc contenu content structure etapes steps seance session workout exercices exercises blocs blocks intervalles intervals programme consignes instructions text texte notes note',
    dist: 'distancekm distance km kms kilometres kilometers dist totalkm distancetotale volume',
    dur: 'dureemin dureeminutes duree durationmin durationminutes duration minutes temps time',
    pace: 'allure allurecible pace targetpace allures vitesse zone intensite intensity',
    reps: 'repetitions reps repeat repeats nombre series count fois',
    rec: 'recuperation recup recovery rest repos recoverytime',
  };
for (const k in KEYS) KEYS[k] = KEYS[k].split(' ');
const pickKey = (o, kind, ok = () => true) => {
  const E = Object.entries(o).map(([k, v]) => [norm(k), v, k]);
  for (const n of KEYS[kind]) {
    const e = E.find(x => x[0] === n && x[1] != null && x[1] !== '' && ok(x[1]));
    if (e) return { v: e[1], k: e[0] };
  }
  return null;
};
const scalar = v => typeof v === 'string' || typeof v === 'number',
  french = t =>
    t
      .replace(/warm[\s-]*up/gi, 'échauffement')
      .replace(/cool[\s-]*down/gi, 'retour au calme')
      .replace(/\b(easy|jog(ging)?|recovery run)\b/gi, 'facile')
      .replace(/\b(recovery|rest)\b(?=\s*[:=]?\s*\d)/gi, 'récup')
      .replace(/\bstrides?\b/gi, 'lignes droites')
      .replace(/\blong run\b/gi, 'sortie longue')
      .replace(/\b(threshold|tempo)\b/gi, 'seuil')
      .replace(/half[\s-]marathon pace/gi, 'allure semi')
      .replace(/marathon pace/gi, 'allure marathon')
      .replace(/\s@\s*/g, ' à ')
      .replace(/(\d)\s*(min|km|m|s)\s+at\s+/gi, '$1 $2 à '),
  distText = x =>
    typeof x.v === 'number' ? (x.v >= 100 && !/km/.test(x.k) ? `${x.v} m` : `${x.v} km`) : /[a-z]/i.test(x.v) ? x.v : `${x.v} km`,
  durText = x => {
    if (typeof x.v === 'number') return `${x.v} min`;
    const c = x.v.match(/^(\d{1,2}):(\d\d)(?::(\d\d))?$/);
    if (c) return c[3] ? `${+c[1] * 60 + +c[2]} min` : +c[1] < 4 ? `${+c[1] * 60 + +c[2]} min` : `${+c[1]} min ${c[2]}`;
    return /[a-z']/i.test(x.v) ? x.v : `${x.v} min`;
  };
/* Une étape décrite par un objet devient une ligne de texte, lue ensuite comme les autres. */
function stepLine(v, depth = 0) {
  if (v == null || depth > 5) return '';
  if (scalar(v)) return french(String(v));
  if (Array.isArray(v))
    return v
      .map(x => stepLine(x, depth + 1))
      .filter(Boolean)
      .join('\n');
  const n = pickKey(v, 'reps', x => +x > 0),
    di = pickKey(v, 'dist', scalar),
    du = pickKey(v, 'dur', scalar),
    pa = pickKey(v, 'pace', scalar),
    re = pickKey(v, 'rec', x => scalar(x) || typeof x === 'object'),
    ti = pickKey(v, 'title', scalar),
    tx = pickKey(v, 'text', x => typeof x === 'object' || typeof x === 'string'),
    q = di ? distText(di) : du ? durText(du) : '',
    p = pa ? ` à ${pa.v}` : '',
    rt = re
      ? ` récup ${typeof re.v === 'object' ? stepLine(re.v, depth + 1) : typeof re.v === 'number' ? re.v + (re.v <= 10 ? ' min' : ' s') : re.v}`
      : '';
  if (tx && typeof tx.v === 'object') {
    const inner = stepLine(tx.v, depth + 1);
    return n && +n.v > 1 ? `${n.v} x (${inner.replace(/\n/g, ' + ')})${rt}` : inner;
  }
  if (!q) {
    if (tx || (ti && /\d/.test(ti.v))) return french(String((tx || ti).v));
    // Clés libres : { echauffement: '3 km', corps: '3 x 3 km', retour_au_calme: '2 km' }
    return Object.entries(v)
      .map(([k, x]) => {
        const l = stepLine(x, depth + 1);
        return !l || !/\d/.test(l)
          ? ''
          : /[ée]chauff|warm/i.test(k)
            ? `échauffement ${l}`
            : /retour|calme|cool/i.test(k)
              ? `retour au calme ${l}`
              : /r[ée]cup|rest|recover/i.test(k)
                ? `récup ${typeof x === 'number' ? x + (x <= 10 ? ' min' : ' s') : l}`
                : l;
      })
      .filter(Boolean)
      .join('\n');
  }
  return french(`${n && +n.v > 1 ? `${n.v} x ` : ''}${q}${ti && !/\d/.test(ti.v) ? ' ' + ti.v : ''}${p}${rt}`);
}
function fromAny(root, c) {
  const res = [],
    bad = [],
    notes = [];
  let rest = 0;
  const dayOf = (v, cx) => {
    if (typeof v === 'number') return cx.week && v >= 1 && v <= 7 ? addDays(cx.start, (cx.week - 1) * 7 + v - 1) : null;
    if (typeof v !== 'string') return null;
    const t = v.trim(),
      w = t.match(D_WORD),
      at = dateAt(t.slice(w ? w[0].length : 0).replace(/^[\s,]+/, ''), c.today);
    if (at?.d) return at.d;
    const i = w ? DAYS.findIndex(x => x.startsWith(w[1].toLowerCase().slice(0, 3))) : EN.findIndex(x => t.toLowerCase().startsWith(x));
    if (i >= 0) return addDays(cx.start, ((cx.week || 1) - 1) * 7 + i);
    const j = t.match(/^(?:jour|day|j)\s*(\d)$/i);
    return j && cx.week ? addDays(cx.start, (cx.week - 1) * 7 + +j[1] - 1) : null;
  };
  const add = (date, title, body, o) => {
    title = french(String(title || '').trim());
    body = body.trim();
    if (/^\W*(repos|rest|off|cong[ée])\b/i.test(title || body) && !/\d\s*(km|min)/i.test(body)) {
      rest++;
      return;
    }
    const di = o && pickKey(o, 'dist', scalar),
      du = o && pickKey(o, 'dur', scalar),
      pa = o && pickKey(o, 'pace', scalar),
      whole = di ? distText(di) : du ? durText(du) : '',
      easy = whole && `${whole} facile${pa ? ` à ${pa.v}` : ''}`;
    let r = body && /\d/.test(body) ? build(date, title, body, c) : {};
    if (!r.w && easy) r = build(date, title || body, easy, c);
    if (!r.w && /\d/.test(title)) r = build(date, title, title, c);
    if (r.w) {
      if (body && !/\d/.test(body)) r.w.why = body.slice(0, 400);
      res.push(r.w);
    }
    if (r.w ? r.bad.length : true) bad.push({ date, text: (r.bad || []).join(' ; ') || body || title || 'séance vide' });
    (r.notes || []).forEach(x => notes.push({ date, text: x }));
  };
  const walk = (v, cx, depth, key) => {
    if (v == null || typeof v !== 'object' || depth > 9) return;
    if (Array.isArray(v)) {
      const weeks = /^(semaines|weeks)$/.test(key || '');
      v.forEach((x, i) => {
        if (weeks || Array.isArray(x)) walk(x, { ...cx, week: weeks ? i + 1 : cx.week }, depth + 1, weeks ? 'semaine' : key);
        else if (typeof x === 'string' && cx.date) add(cx.date, '', x);
        else walk(x, cx, depth + 1, key);
      });
      return;
    }
    const n = { ...cx },
      wk = pickKey(v, 'week', x => scalar(x) && /^\D*\d{1,2}\b/.test(String(x)) && !/\d{4}/.test(String(x))),
      st = pickKey(v, 'start', x => typeof x === 'string' && !!dateAt(x.trim(), c.today)?.d);
    if (wk && (/^(sem|week|num)/.test(wk.k) || /semaine|week/.test(key || ''))) n.week = +String(wk.v).match(/\d+/)[0];
    if (st && !(pickKey(v, 'text') || pickKey(v, 'dist', scalar))) {
      n.start = monday(dateAt(String(st.v).trim(), c.today).d);
      if (n.week) n.start = addDays(n.start, -(n.week - 1) * 7);
    }
    const dk = pickKey(v, 'date', x => !!dayOf(x, n));
    if (dk) n.date = dayOf(dk.v, n);
    const ti = pickKey(v, 'title', scalar),
      tx =
        pickKey(v, 'text', x => typeof x === 'string' || Array.isArray(x)) ||
        pickKey(v, 'text', x => /\d/.test(stepLine(x)) && !pickKey(x, 'title', scalar) && !pickKey(x, 'date')),
      own =
        n.date &&
        (tx ||
          pickKey(v, 'dist', scalar) ||
          pickKey(v, 'dur', scalar) ||
          (dk && ti && !Object.values(v).some(x => x && typeof x === 'object')));
    // Une liste de séances dans une journée se lit séance par séance ; une liste d'étapes se lit d'un bloc.
    const many =
      tx && Array.isArray(tx.v) && tx.v.some(x => x && typeof x === 'object' && pickKey(x, 'title', scalar) && pickKey(x, 'text'));
    if (own && !many) {
      const same = ti && tx && ti.v === tx.v;
      return add(n.date, same && String(ti.v).length > 60 ? '' : ti?.v, tx ? stepLine(tx.v) : '', v);
    }
    for (const [k, x] of Object.entries(v)) {
      const i = DAYS.indexOf(norm(k)),
        e = EN.indexOf(norm(k)),
        d = i >= 0 || e >= 0 ? addDays(n.start, ((n.week || 1) - 1) * 7 + Math.max(i, e)) : /^\d{4}-\d\d-\d\d$/.test(k) ? k : null;
      if (d && scalar(x)) add(d, '', String(x));
      else if (d) walk(x, { ...n, date: d }, depth + 1, k);
      else {
        const w = norm(k).match(/^(?:semaine|week|s|w)(\d{1,2})$/);
        walk(x, w ? { ...n, week: +w[1] } : n, depth + 1, norm(k));
      }
    }
  };
  walk(root, { start: c.start }, 0, '');
  const top = Array.isArray(root) ? {} : { ...root, ...(root.plan && !Array.isArray(root.plan) ? root.plan : {}) },
    nm = top.name || top.nom || top.titre || top.title || top.nom_du_plan || top.plan_name,
    rd = top.raceDate || top.race_date || top.date_course || top.dateCourse || top.date_objectif;
  return {
    workouts: res,
    bad,
    notes,
    rest,
    name: typeof nm === 'string' ? nm.slice(0, 60) : null,
    raceDate: typeof rd === 'string' ? dateAt(rd, c.today)?.d || null : null,
  };
}
const EN = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
/* Plusieurs séances le même jour restent séparées. La même écrite deux fois ne compte qu'une fois. */
function sameDay(r) {
  const by = {};
  r.workouts = r.workouts.filter(w => {
    const L = (by[w.date] ||= []);
    if (L.some(o => o.title === w.title && JSON.stringify(o.steps) === JSON.stringify(w.steps))) return false;
    L.push(w);
    return true;
  });
  const D = Object.values(by).filter(L => L.length > 1);
  D.flat().forEach(w => {
    if (/\bmatin\b/i.test(w.title)) w.at = 'm';
    else if (/\b(soir|apr[eè]s-midi)\b/i.test(w.title)) w.at = 's';
  });
  r.twice = D.length;
  return r;
}
function readJson(t) {
  try {
    return JSON.parse(t);
  } catch (e) {
    // Défauts courants des fichiers écrits par une IA : virgule en trop, commentaires, guillemets courbes.
    const fix = t
      .replace(/^\s*\/\/.*$/gm, '')
      .replace(/[“”]/g, '"')
      .replace(/,(\s*[}\]])/g, '$1');
    try {
      return JSON.parse(fix);
    } catch {
      const at = +/position (\d+)/.exec(e.message)?.[1];
      throw new Error(
        `Ce fichier JSON est incomplet ou abîmé${
          at
            ? `, vers : « ${t
                .slice(Math.max(0, at - 25), at + 15)
                .replace(/\s+/g, ' ')
                .trim()} »`
            : ''
        }. Demande à l’IA qui l’a écrit de le refaire en entier.`,
      );
    }
  }
}
const strip = t =>
  t
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(tr|p|li|h\d|div)>|<br\s*\/?>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' | ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/[ \t]+/g, ' ')
    .replace(/(\s*\|\s*)+\n/g, '\n');
const STEP = s => s && (Array.isArray(s.sets) || (['warm', 'work', 'rec', 'cool', 'easy'].includes(s.t) && (s.m > 0 || s.s > 0)));
/* c : { today, start (lundi de la semaine 1), ePace, paces, semi, race, raceDate } */
export function parsePlan(raw, c) {
  let t = raw
      .replace(/^\ufeff/, '')
      .replace(/\u0000/g, '')
      .trim(),
    j = null,
    r;
  if (!t) throw new Error('Ce fichier est vide. Colle un plan ou choisis un autre fichier.');
  if (t.startsWith('%PDF'))
    throw new Error("C'est un PDF : Foulée ne sait pas le lire. Copie la consigne plus bas et donne-la à une IA avec ton PDF.");
  if (t.startsWith('PK'))
    throw new Error("C'est un fichier Word, Excel ou une archive. Copie son contenu et colle-le ici, ou exporte-le en CSV.");
  if (/<!doctype|<html/i.test(t.slice(0, 500))) {
    // Le repère peut aussi être cité dans un commentaire de la page : on garde l'endroit où il y a vraiment des données.
    const m = [...t.matchAll(/<script[^>]*id="app-data"[^>]*>/g)]
      .map(x =>
        t
          .slice(x.index + x[0].length)
          .split('</script>')[0]
          .trim(),
      )
      .find(x => /^[{[]/.test(x));
    t = m || strip(t).trim();
  }
  const f = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (f && /^\s*[{[]/.test(f[1])) t = f[1].trim();
  else if (!/^[{[]/.test(t) && /[{[]\s*["{[]/.test(t) && /[}\]]\s*[^\w]*$/.test(t)) {
    // Un JSON précédé d'une phrase d'introduction.
    const x = t.slice(t.search(/[{[]\s*["{[]/), Math.max(t.lastIndexOf('}'), t.lastIndexOf(']')) + 1);
    try {
      JSON.parse(x);
      t = x;
    } catch {}
  }
  if (/^[{[]/.test(t)) j = readJson(t);
  // Les deux formats de Foulée sont reconnus où qu'ils soient dans le fichier.
  const own = W =>
      Array.isArray(W) &&
      W.length &&
      W.every(w => /^\d{4}-\d\d-\d\d$/.test(w?.date || '') && Array.isArray(w.steps) && w.steps.length && w.steps.every(STEP)),
    old = W => Array.isArray(W) && W.some(w => w?.m && Array.isArray(w.days) && w.days.some(d => d?.k)),
    dig = (x, d = 0) => {
      if (!x || typeof x !== 'object' || d > 4) return null;
      if (own(x)) return { W: x, o: {} };
      if (old(x)) return { wk: x, o: {} };
      if (own(x.workouts)) return { W: x.workouts, o: x };
      if (old(x.weeks)) return { wk: x.weeks, o: x };
      for (const v of Object.values(x)) {
        const f = v && typeof v === 'object' && dig(v, d + 1);
        if (f) return f;
      }
      return null;
    },
    hit = j && dig(j);
  if (hit?.W) {
    const W = hit.W,
      j = hit.o;
    r = {
      workouts: W.map(w => {
        const T = w.sport ? K.totals(w, c) : totals(w.steps, c.ePace || 330);
        return {
          ...(K.SPORT[w.sport] ? { sport: w.sport, ...(w.ht ? { ht: true } : {}) } : {}),
          ...(w.suite ? { suite: true } : {}),
          ...(w.at ? { at: w.at } : {}),
          date: w.date,
          kind: ['E', 'Q', 'L', 'C'].includes(w.kind) ? w.kind : 'E',
          title: w.title || 'Séance',
          why: w.why || '',
          steps: w.steps,
          km: w.km || +T.km.toFixed(1),
          sec: w.sec || Math.round(T.sec),
        };
      }),
      bad: [],
      notes: [],
      rest: 0,
      name: j.name || j.nom,
      raceDate: j.raceDate || null,
      target: j.target || null,
      goal: j.goal,
      phases: j.weeks_info || null,
      paces: j.paces,
      refText: j.refText,
    };
  } else if (hit?.wk) r = fromWeeks({ ...hit.o, weeks: hit.wk }, c);
  else if (j) {
    r = fromAny(j, c);
    if (!r.workouts.length)
      throw new Error(
        `Ce fichier JSON se lit bien, mais je n'y trouve aucune séance avec un jour et un contenu.${r.bad[0] ? ` Premier passage non compris : « ${r.bad[0].text.slice(0, 90)} ».` : ''} Copie la consigne plus bas et donne-la à l’IA qui a écrit ce plan.`,
      );
  } else r = fromText(t, { ...c, comma: /^date\s*,/i.test(t) });
  if (!r.workouts.length) throw new Error("Je n'ai trouvé aucune séance datée. Vérifie que chaque ligne commence par une date ou un jour.");
  r = sameDay(r);
  r.workouts.sort((a, b) => (a.date < b.date ? -1 : 1));
  r.raceDate ||= r.workouts.find(w => w.kind === 'C')?.date || null;
  return r;
}
/* Allures du plan importé : celles du niveau actuel, avec les footings réellement prescrits. */
export function planPaces(ws, base) {
  const E = ws
    .filter(w => !w.sport)
    .flatMap(w => w.steps)
    .filter(s => s.t === 'easy' && s.p)
    .map(s => s.p);
  if (!E.length || !base) return base || null;
  const mid = k => E.map(p => p[k]).sort((a, b) => a - b)[E.length >> 1];
  return { ...base, E: [mid(0), mid(1)] };
}
export const weeksOf = (ws, phases) => {
  const m = {},
    h = {};
  ws.forEach(w => {
    const k = monday(w.date);
    m[k] = (m[k] || 0) + (w.sport ? 0 : w.km);
    h[k] = (h[k] || 0) + w.sec / 3600;
  });
  const cross = ws.some(w => w.sport);
  return Object.keys(m)
    .sort()
    .map(k => ({
      monday: k,
      km: Math.round(m[k]),
      ...(cross ? { h: Math.round(h[k] * 10) / 10 } : {}),
      phase: phases?.find(p => p.monday === k)?.phase || '',
    }));
};
export const exportPlan = (p, ws) =>
  JSON.stringify(
    {
      foulee: 1,
      name: p.name,
      goal: p.goal,
      raceDate: p.raceDate,
      target: p.target,
      paces: p.paces,
      refText: p.refText,
      weeks_info: p.weeks,
      workouts: ws.map(({ date, sport, ht, suite, at, kind, title, why, steps, km, sec }) => ({
        date,
        sport,
        ht,
        suite,
        at,
        kind,
        title,
        why,
        steps,
        km,
        sec,
      })),
    },
    null,
    1,
  );
export const PROMPT = `Écris le plan d'entraînement en texte brut, une séance par ligne, sans rien ajouter autour. Format de chaque ligne :
AAAA-MM-JJ | Titre court | étapes séparées par " + "

Règles pour les étapes :
- Footing : 10 km facile à 4:35-5:00
- Échauffement et retour au calme : 3 km échauffement ; 2 km retour au calme
- Répétitions : 6 x 1000 m à 3:20 récup 90 s (ou 10 x 1 min à 3:15 récup 1 min)
- Bloc continu : 8 km à 3:55
- Lignes droites : 6 lignes droites de 100 m
- Allures en min:s par km, distances en m ou km, durées en min ou s.
- Vélo, home trainer, natation : commence le titre par le sport. « Vélo : … », « Home trainer : … », « Natation : … ». Sans sport, c'est de la course.
- À vélo, écris des durées et des % de FTP : 15 min échauffement + 4 x 8 min à 95-100 % récup 4 min + 10 min retour au calme ; ou 3 h à 60-75 %
- En natation, écris des mètres et des allures en min:s aux 100 m : 400 m échauffement + 8 x 100 m à 1:45 récup 15 s + 200 m retour au calme
- Séance à faire juste après la précédente le même jour : ajoute « enchaîné » dans son titre, par exemple « Course enchaînée ».
N'écris pas les jours de repos. Deux séances le même jour : deux lignes avec la même date, et « matin » ou « soir » dans le titre.

Exemple :
2027-01-05 | 5 x 1200 m | 3 km échauffement + 5 x 1200 m à 3:20 récup 90 s + 2 km retour au calme`;
