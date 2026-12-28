// Import de plans : texte libre, tableau, CSV, JSON Foulée, ancien format { weeks: [...] } ou page HTML qui le contient.
import { addDays, monday, dow, diffDays, totals, predict, paces, vdot, fKm, fPace, fDur } from './plan.js';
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
function recOf(s) {
  const r = s.match(REC);
  if (!r) return null;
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
    const q = qty(s);
    if (!q) return null;
    const rest = s.slice(0, q.i) + ' ' + s.slice(q.i + q.t.length),
      p = paceOf(rest, c),
      hr = hrOf(rest);
    const t = /[ée]chauff|warm/i.test(s)
      ? 'warm'
      : /retour|\brc\b|\brac\b|calme|cool/i.test(s)
        ? 'cool'
        : inRep
          ? /r[ée]cup|trot|marche|repos/i.test(s)
            ? 'rec'
            : 'work'
          : p && p[1] < slow
            ? 'work'
            : 'easy';
    return { t, ...q.q, p: t === 'rec' ? null : p, hr };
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
        p = paceOf(inner.slice(r[0].length), c);
      steps.push(
        (lastRep = {
          rep: Math.min(20, n),
          sets: [
            { t: 'work', s: u(+r[1]), p, hr: hrOf(inner) },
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
      p = paceOf(s, c);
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
const autoTitle = (st, km) => {
  const g = st.find(s => s.rep && s.sets.some(x => x.p)) || st.find(s => s.rep && s.sets[0].m !== 100),
    w = st.find(s => s.t === 'work'),
    q = s => (s.m ? (s.m % 1000 ? s.m + ' m' : s.m / 1000 + ' km') : fDur(s.s)),
    mid = p => fPace((p[0] + p[1]) / 2);
  return g
    ? `${g.rep} × ${q(g.sets[0])}${g.sets[0].p ? ' à ' + mid(g.sets[0].p) : ''}`
    : w
      ? `${fKm(km)} dont ${q(w)}${w.p ? ' à ' + mid(w.p) : ''}`
      : km >= 18
        ? 'Sortie longue'
        : 'Footing facile';
};
export function build(date, title, text, c, kind) {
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
/* c : { today, start (lundi de la semaine 1), ePace, paces, semi, race, raceDate } */
export function parsePlan(raw, c) {
  let t = raw.replace(/^\ufeff/, '').trim(),
    j = null;
  if (!t) throw new Error('Colle un plan ou choisis un fichier.');
  if (/<!doctype|<html/i.test(t.slice(0, 500))) {
    const m = t.match(/<script[^>]*id="app-data"[^>]*>([\s\S]*?)<\/script>/);
    if (!m) throw new Error('Cette page web ne contient pas de plan lisible. Copie plutôt le texte du plan.');
    t = m[1];
  }
  const f = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (f && /^\s*[{[]/.test(f[1])) t = f[1].trim();
  if (/^[{[]/.test(t)) {
    try {
      j = JSON.parse(t);
    } catch {
      throw new Error('Ce fichier JSON est incomplet ou abîmé.');
    }
  }
  let r;
  const W = j && (Array.isArray(j) ? j : j.workouts || j.seances),
    wk = j && (j.weeks || j.plan?.weeks);
  if (wk) r = fromWeeks({ ...j, weeks: wk }, c);
  else if (W) {
    r = {
      workouts: [],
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
    for (const w of W) {
      const d = w.date;
      if (!/^\d{4}-\d\d-\d\d$/.test(d || '')) {
        r.bad.push({ date: null, text: w.title || w.titre || 'séance sans date' });
        continue;
      }
      if (Array.isArray(w.steps) && w.steps.length) {
        const T = totals(w.steps, c.ePace || 330);
        r.workouts.push({
          date: d,
          kind: w.kind || 'E',
          title: w.title || 'Séance',
          why: w.why || '',
          steps: w.steps,
          km: w.km || +T.km.toFixed(1),
          sec: w.sec || Math.round(T.sec),
        });
      } else {
        const x = build(d, w.title || w.titre, w.seance || w.detail || w.details || '', c);
        if (x.w) r.workouts.push(x.w);
        x.bad.forEach(y => r.bad.push({ date: d, text: y }));
      }
    }
  } else if (j) throw new Error('Ce fichier JSON ne ressemble pas à un plan.');
  else r = fromText(t, { ...c, comma: /^date\s*,/i.test(t) });
  if (!r.workouts.length) throw new Error("Je n'ai trouvé aucune séance datée. Vérifie que chaque ligne commence par une date ou un jour.");
  r.workouts.sort((a, b) => (a.date < b.date ? -1 : 1));
  r.raceDate ||= r.workouts.find(w => w.kind === 'C')?.date || null;
  return r;
}
/* Allures du plan importé : celles du niveau actuel, avec les footings réellement prescrits. */
export function planPaces(ws, base) {
  const E = ws
    .flatMap(w => w.steps)
    .filter(s => s.t === 'easy' && s.p)
    .map(s => s.p);
  if (!E.length || !base) return base || null;
  const mid = k => E.map(p => p[k]).sort((a, b) => a - b)[E.length >> 1];
  return { ...base, E: [mid(0), mid(1)] };
}
export const weeksOf = (ws, phases) => {
  const m = {};
  ws.forEach(w => {
    const k = monday(w.date);
    m[k] = (m[k] || 0) + w.km;
  });
  return Object.keys(m)
    .sort()
    .map(k => ({ monday: k, km: Math.round(m[k]), phase: phases?.find(p => p.monday === k)?.phase || '' }));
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
      workouts: ws.map(({ date, kind, title, why, steps, km, sec }) => ({ date, kind, title, why, steps, km, sec })),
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
N'écris pas les jours de repos.

Exemple :
2027-01-05 | 5 x 1200 m | 3 km échauffement + 5 x 1200 m à 3:20 récup 90 s + 2 km retour au calme`;
