// Le coach : relit les séances courues, décide si le plan tient, et prépare l'ajustement à proposer. Module pur.
// Il ne change jamais rien seul : la personne accepte ou refuse.
import * as P from './plan.js';
import * as A from './analysis.js';
import * as K from './cross.js';
import { scaled, words, redo, capWeeks } from './plantools.js';
const { addDays, diffDays, monday, fPace, fDay } = P;
const HARD = w => w.kind !== 'E',
  mean = a => a.reduce((x, y) => x + y, 0) / a.length,
  sum = (a, f) => a.reduce((t, x) => t + f(x), 0),
  dayName = d => fDay(d, { weekday: 1, day: 1, month: 'long' }),
  half = m => Math.max(1000, Math.round(m / 500) * 500),
  iso = s => new Date(s * 1000).toISOString().slice(0, 10);

/* ---------- Façons de modifier une séance ---------- */
const toEasy = (w, km, X) => {
  const E = X.plan.paces?.E,
    hr = P.hrEasy(X.ctx.lthr);
  return redo(
    { ...w, kind: 'E' },
    [{ t: 'easy', m: half(km * 1000), p: hr || !E ? null : E, hr }],
    X.ctx.ePace,
    'Footing facile',
    'Séance adoucie par le coach : reste en aisance du début à la fin.',
  );
};
const shorter = (w, f, X) =>
  redo(
    w,
    w.steps.map(s => (s.t === 'easy' && s.m ? { ...s, m: Math.max(3000, Math.round((s.m * f) / 500) * 500) } : s)),
    X.ctx.ePace,
  );
const lighter = (w, X) => (/allégé/.test(w.title) ? w : P.lighten(w, X.ctx.ePace));
const same = (a, b) => a.date === b.date && !!a.skipped === !!b.skipped && a.title === b.title && Math.abs(a.km - b.km) < 0.05;
const changed = (S, ws) =>
  ws.filter(
    w =>
      !same(
        w,
        K.every(S).find(x => x.id === w.id),
      ),
  );

/* Séances à venir entre deux dates, sans celles déjà courues, mises au repos, ni la course. */
const ahead = (S, X, from, to) => S.workouts.filter(w => w.date >= from && w.date <= to && !w.skipped && w.kind !== 'C' && !X.M[w.id]);
/* L'allure visée est-elle celle de la course ? Quand elle est voisine du seuil, la plus proche des deux l'emporte. */
const nearRace = (s, p) => {
  if (!p.race || !s.p) return false;
  const v = (s.p[0] + s.p[1]) / 2,
    d = Math.abs(v - p.race);
  return d / p.race < 0.012 && (!p.paces || d <= Math.abs(v - p.paces.T));
};
const works = w => P.flat(w.steps).filter(s => s.t === 'work' && s.p);
const raceLike = (w, plan) => {
  const L = works(w);
  return L.length > 0 && L.filter(s => nearRace(s, plan)).length > L.length / 2;
};

/* Ce que le coach regarde : séances évaluées, manquées, et jusqu'où les données sont à jour. */
function facts(S, X, today) {
  const p = X.plan,
    born = p.created ? iso(p.created) : '0000',
    link = S.coros || S.garmin || S.icu,
    lastRun = S.runs.at(-1)?.date || '',
    // Une séance n'est « manquée » que si la montre a été relue depuis, ou si une sortie plus récente existe.
    fresh = link && !link.error && link.synced ? addDays(iso(link.synced), -1) : '',
    known = fresh > lastRun ? fresh : addDays(lastRun || '2000-01-02', -1),
    mine = S.workouts.filter(w => w.date >= born && !w.skipped),
    evals = mine
      .filter(w => X.M[w.id] && w.date <= today)
      .map(w => {
        const act = X.M[w.id].act,
          wx = S.runs.filter(r => X.M[w.id].ids.includes(r.id)).find(r => r.meta?.wx)?.meta.wx;
        return { w, act, date: X.M[w.id].date, e: A.evaluate(w, act, X.ctx), harsh: !!wx && (wx[0] >= 26 || wx[3] >= 30) };
      }),
    missed = mine.filter(w => w.date < today && w.date <= known && !X.M[w.id] && w.kind !== 'C');
  return { born, evals, missed, lastRun, known, toRace: p.raceDate ? diffDays(today, p.raceDate) : null };
}
const crit = (e, k) => e.e.C.find(c => c.k === k);

/* ---------- Les règles, de la plus urgente à la plus fine ---------- */
/* Une douleur signalée passe avant tout le reste. */
function pain(S, X, today) {
  const f = S.daily[today]?.feel,
    y = S.daily[addDays(today, -1)]?.feel;
  if (!(f ? f.pain : y?.pain)) return null;
  const L = ahead(S, X, today, addDays(today, 4)),
    ws = L.map(w => (diffDays(today, w.date) < 2 ? { ...w, skipped: true } : toEasy(w, w.km * (HARD(w) ? 0.6 : 0.7), X)));
  return {
    k: 'douleur:' + monday(today),
    kind: 'douleur',
    tone: 'bad',
    title: 'On lève le pied quelques jours',
    text: 'Tu signales une douleur. Deux jours de repos, puis des footings courts : tu perds très peu de forme, et tu évites une vraie blessure.',
    why: ['Douleur signalée dans ton ressenti.', 'Si elle dure ou revient en courant, consulte un professionnel de santé.'],
    ws,
  };
}
/* Une coupure d'une semaine ou plus : reprise en douceur. */
function comeback(S, X, today, F) {
  // Du vélo ou de la natation entre-temps : ce n'est pas une coupure.
  const D = [...new Set([...S.runs, ...K.rides(S.others)].map(r => r.date))].sort();
  if (!D.length) return null;
  let from = D.at(-1),
    gap = diffDays(from, F.known < today ? addDays(F.known, 1) : today);
  if (gap < 7) {
    const i = D.findIndex((d, j) => j && d >= addDays(today, -3) && diffDays(D[j - 1], d) >= 8);
    if (i < 0) return null;
    from = D[i - 1];
    gap = diffDays(from, D[i]);
  }
  if (F.missed.filter(w => w.date > from).length < 3) return null;
  const big = gap >= 14,
    [a, b] = big ? [0.6, 0.75] : [0.7, 0.85],
    mid = addDays(today, 7),
    ws = ahead(S, X, today, addDays(today, 13)).map(w =>
      w.date < mid ? (HARD(w) ? toEasy(w, w.km * a, X) : shorter(w, a, X)) : w.kind === 'Q' ? lighter(w, X) : shorter(w, b, X),
    );
  return {
    k: 'reprise:' + from,
    kind: 'reprise',
    tone: 'warn',
    title: 'Une reprise en douceur',
    text: `Après ${gap} jours sans courir, reprendre le plan là où il en est serait trop brutal. Une semaine facile, puis une semaine allégée, et tu retrouves ton rythme.`,
    why: [`Dernière sortie avant la coupure : ${dayName(from)}.`, 'On ne rattrape pas les séances manquées.'],
    ws,
  };
}
/* Plusieurs signes de fatigue en même temps. */
function tired(S, X, today, F) {
  const why = [];
  let pts = 0;
  const hit = (n, t) => ((pts += n), why.push(t)),
    ratio = S.daily[today]?.load ?? A.loadRatio(K.loads(S, X.ctx), today, X.ctx.lthr),
    last = Array.from({ length: 5 }, (_, i) => S.daily[addDays(today, -i)]).filter(Boolean),
    low = last.filter(d => d.hrvState === 'low').length,
    heavy = last.filter(d => d.feel && ((d.feel.legs && d.feel.legs <= 2) || (d.feel.energy && d.feel.energy <= 2))).length,
    short = last.filter(d => d.sleepMin && d.sleepMin < 360).length,
    hard = F.evals.filter(x => x.w.kind !== 'E' && diffDays(x.date, today) <= 10).slice(-2),
    drained = hard.length === 2 && hard.every(x => crit(x, 'fc')?.side > 0 || (x.w.rpe || 0) >= 9);
  if (ratio > 1.5) hit(2, `Ta charge des 7 derniers jours vaut ${P.fNum(ratio, 1)} fois ton habitude.`);
  if (low >= 3) hit(2, `Ta VFC est sous ta normale ${low} nuits sur ${last.length}.`);
  if (heavy >= 2) hit(1.5, `Tu as noté des jambes lourdes ou peu d’énergie ${heavy} jours sur 5.`);
  if (drained) hit(1.5, 'Tes deux dernières séances dures t’ont coûté plus que prévu.');
  if (hard.length === 2 && hard.every(x => x.e.all < 60)) hit(1, 'Tes deux dernières séances dures sont loin du plan.');
  if (short >= 3) hit(1, `Moins de 6 h de sommeil ${short} nuits sur ${last.length}.`);
  if (pts < 3) return null;
  const to = addDays(today, 6),
    L = ahead(S, X, today, to),
    side = (S.cross || []).filter(
      w => w.date >= today && w.date <= to && !w.skipped && w.kind !== 'C' && !X.M[w.id] && !/allégé/.test(w.title),
    ),
    ws = [...L.map(w => (HARD(w) ? lighter(w, X) : shorter(w, 0.8, X))), ...side.map(w => K.lighten(w, X.ctx))];
  return {
    k: 'fatigue:' + monday(today),
    kind: 'fatigue',
    tone: 'warn',
    title: 'Une semaine plus légère',
    text: 'Plusieurs signes de fatigue s’additionnent. On garde les séances, avec moins de répétitions et des footings plus courts : tu assimileras mieux le travail déjà fait.',
    why,
    ws,
  };
}
/* Trop de séances sautées pour que le volume prévu soit réaliste. */
function volume(S, X, today, F) {
  const from = addDays(today, -14),
    L = F.missed.filter(w => w.date >= from),
    due = S.workouts.filter(w => w.date >= from && w.date >= F.born && w.date < today && !w.skipped).length;
  if (L.length < 3 || L.length / due < 0.3 || F.born > addDays(today, -10)) return null;
  const real =
      sum(
        S.runs.filter(r => r.date >= from && r.date < today),
        r => r.km,
      ) / 2,
    cap = Math.max(20, Math.round(real * 1.15)),
    m = addDays(monday(today), 7),
    next = ahead(S, X, m, addDays(m, 13)),
    ws = capWeeks(next, cap, X.ctx.ePace);
  return {
    k: 'volume:' + monday(today),
    kind: 'volume',
    tone: 'warn',
    title: 'Un volume plus réaliste',
    text: `Tu cours environ ${Math.round(real)} km par semaine en ce moment. Mieux vaut un plan un peu plus court que tu tiens. Je raccourcis surtout les footings des deux prochaines semaines, et je garde les séances clés.`,
    why: [`${L.length} séances manquées sur ${due} en deux semaines.`, `Plafond proposé : environ ${cap} km par semaine.`],
    ws,
  };
}
/* Une séance clé manquée se décale, si un jour convient sans coller deux efforts. */
function replay(S, X, today, F) {
  const w = F.missed.filter(x => HARD(x) && x.date >= addDays(today, -3)).at(-1);
  if (!w || (F.toRace != null && F.toRace <= 10)) return null;
  const ran = d => S.runs.some(r => r.date === d),
    plan = d => S.workouts.filter(x => x.date === d && !x.skipped),
    tough = d => {
      if (plan(d).some(x => x.id !== w.id && HARD(x) && (d >= today || X.M[x.id]))) return true;
      return S.workouts.some(y => HARD(y) && X.M[y.id]?.date === d);
    };
  for (let i = 0; i < 4; i++) {
    const d = addDays(today, i),
      x = S.workouts.find(y => y.date === d);
    if (
      ran(d) ||
      S.workouts.filter(y => y.date === d).length > 1 ||
      (x && !x.skipped && x.kind !== 'E') ||
      tough(addDays(d, -1)) ||
      tough(addDays(d, 1))
    )
      continue;
    const when = i === 0 ? 'aujourd’hui' : i === 1 ? 'demain' : dayName(d);
    return {
      k: 'decale:' + w.id,
      kind: 'decale',
      tone: 'warn',
      title: `Refais « ${w.title} » ${when}`,
      text: `Cette séance compte pour ton objectif. ${x && !x.skipped ? 'Elle prend la place d’un footing' : 'Ce jour est libre'}, avec un jour facile avant et après.`,
      why: [`Prévue ${dayName(w.date)}, non courue.`],
      // Les deux séances échangent leur jour : jamais deux séances à la même date.
      ws: [{ ...w, date: d }, ...(x ? [{ ...x, date: w.date, skipped: true }] : [])],
    };
  }
  return null;
}
/* Allures recalées quand plusieurs séances disent la même chose. L'allure de course suit sa propre règle. */
function pace(S, X, today, F) {
  const p = X.plan;
  if (F.toRace != null && F.toRace <= 10) return null;
  const log = (p.coach?.log || []).filter(l => l.kind === 'allures').at(-1),
    since = [addDays(today, -28), log ? addDays(log.d, 1) : ''].sort().at(-1),
    L = F.evals.filter(x => x.date >= since && HARD(x.w) && x.w.kind !== 'C' && crit(x, 'allure')?.dev != null),
    race = p.race,
    train = L.filter(x => x.w.kind === 'Q' && !raceLike(x.w, p)),
    onRace = L.filter(x => raceLike(x.w, p)),
    later = ahead(S, X, today, '9999'),
    line = x => `« ${x.w.title} » : ${crit(x, 'allure').real} pour ${crit(x, 'allure').goal} visés.`,
    slow = x => crit(x, 'allure').dev > 0.02 && !x.harsh && !(crit(x, 'fc')?.side < 0),
    fast = x => crit(x, 'allure').dev <= -0.01 && !(crit(x, 'fc')?.side > 0) && crit(x, 'distance').v >= 85,
    dev = a => mean(a.map(x => crit(x, 'allure').dev));
  const turn = (f, pick) =>
    later.map(w => {
      if (!HARD(w) || !works(w).some(pick)) return w;
      const all = works(w).every(pick),
        one = s => (s.rep ? { ...s, sets: s.sets.map(one) } : s.t === 'work' && s.p && pick(s) ? scaled(s, f) : s);
      return redo(w, w.steps.map(one), X.ctx.ePace, all ? words(w.title, f) : w.title, all ? words(w.why, f) : w.why);
    });
  const make = (f, title, text, why, list) => {
    const q = p.paces;
    return {
      k: 'allures:' + list.at(-1).w.id,
      kind: 'allures',
      tone: f < 1 ? 'good' : 'warn',
      title,
      text,
      why,
      ws: turn(f, s => !nearRace(s, p)),
      paces: true,
      meta: q ? { paces: { ...q, T: Math.round(q.T * f), I: Math.round(q.I * f), R: Math.round(q.R * f) } } : {},
    };
  };
  const s2 = train.slice(-2),
    f3 = train.slice(-3);
  if (s2.length === 2 && s2.every(slow)) {
    const f = 1 + Math.min(0.03, dev(s2) * 0.7);
    return make(
      f,
      'Des allures à ton niveau du moment',
      `Tes deux dernières séances rapides sont plus lentes que prévu. Je ralentis les prochaines de ${P.fNum((f - 1) * 100, 1)} % : le travail reste le même pour ton corps, et tu finiras tes séances.${race ? ' Ton allure de course ne bouge pas.' : ''}`,
      s2.map(line),
      s2,
    );
  }
  if (f3.length === 3 && f3.every(fast)) {
    const f = 1 - Math.max(0.008, Math.min(0.02, -dev(f3) * 0.6));
    return make(
      f,
      'Tu progresses : on accélère un peu',
      `Trois séances rapides de suite mieux que prévu, sans dépasser ta FC cible. Je monte les allures de ${P.fNum((1 - f) * 100, 1)} %.${race ? ' Ton allure de course ne bouge pas.' : ''}`,
      f3.map(line),
      f3,
    );
  }
  const r2 = onRace.slice(-3);
  if (race && r2.length === 3 && r2.every(slow)) {
    const f = 1 + Math.min(0.03, dev(r2)),
      G = P.GOALS[p.goal],
      r = Math.round(race * f),
      target = G?.m && p.target ? Math.round((p.target * r) / race / 5) * 5 : null;
    return {
      k: 'objectif:' + r2.at(-1).w.id,
      kind: 'allures',
      tone: 'warn',
      title: 'Un objectif à réajuster',
      text: `Tu n’as pas tenu l’allure de course sur trois séances de suite. Je te propose ${fPace(r)} /km au lieu de ${fPace(race)}${target ? `, soit ${clock(target)} au lieu de ${clock(p.target)}` : ''}. On pourra remonter si les séances le permettent.`,
      why: r2.map(line),
      ws: turn(f, s => nearRace(s, p)),
      paces: true,
      meta: { race: r, ...(target ? { target } : {}) },
    };
  }
  return null;
}
const clock = s => {
  const H = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60),
    r = String(Math.round(s % 60)).padStart(2, '0');
  return H ? `${H}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
};

/* Durée pendant laquelle une proposition du même genre ne revient pas, après un oui ou un non. */
const QUIET = { douleur: 5, reprise: 14, fatigue: 8, volume: 14, decale: 0, allures: 10 };
const EASED = ['douleur', 'reprise', 'fatigue'];

/* Le regard du coach sur le moment présent. prop : l'ajustement à proposer, un seul à la fois. */
export function review(S, X, today) {
  const p = X.plan;
  if (!p) return null;
  const F = facts(S, X, today),
    log = p.coach?.log || [],
    no = p.coach?.no || {},
    hush = r => {
      if (log.some(l => l.k === r.k) || no[r.k]) return true;
      const n = QUIET[r.kind],
        near = d => diffDays(d, today) < n;
      if (
        log.some(l => l.kind === r.kind && near(l.d)) ||
        Object.entries(no).some(([k, d]) => k.split(':')[0] === r.k.split(':')[0] && near(d))
      )
        return true;
      // On n'allège pas deux fois de suite pour deux raisons voisines.
      return ['fatigue', 'volume'].includes(r.kind) && log.some(l => EASED.includes(l.kind) && diffDays(l.d, today) < 8);
    };
  let prop = null;
  for (const rule of [pain, comeback, tired, volume, replay, pace]) {
    const r = rule(S, X, today, F);
    if (!r || hush(r)) continue;
    r.ws = r.paces
      ? r.ws.filter(w => JSON.stringify(w.steps) !== JSON.stringify(S.workouts.find(x => x.id === w.id).steps))
      : changed(S, r.ws);
    if (!r.ws.length) continue;
    prop = r;
    break;
  }
  const recent = F.evals.filter(x => diffDays(x.date, today) <= 21).slice(-8),
    say = word(X, today, F, recent, log);
  return { prop, recent, ...say, log };
}
/* Le mot du coach quand il n'y a rien à changer. */
function word(X, today, F, recent, log) {
  const last = log.at(-1),
    soft = last && EASED.includes(last.kind) && diffDays(last.d, today) < 7;
  if (soft)
    return {
      tone: 'none',
      title: 'On récupère cette semaine',
      text: 'Ton plan est allégé. Tiens-toi aux séances prévues, sans en ajouter.',
    };
  if (last?.kind === 'allures' && diffDays(last.d, today) < 7)
    return {
      tone: 'none',
      title: 'Nouvelles allures en place',
      text: 'Teste-les sur tes deux prochaines séances rapides. Je regarde comment tu les tiens, et on affine si besoin.',
    };
  if (F.toRace != null && F.toRace >= 0 && F.toRace <= 10)
    return {
      tone: 'good',
      title: F.toRace ? 'Le travail est fait' : 'C’est le jour',
      text: F.toRace
        ? 'Plus rien à gagner en forçant : dors, reste frais, ne rattrape aucune séance.'
        : 'Pars à ton allure, pas à celle des autres. Bonne course.',
    };
  if (!recent.length)
    return {
      tone: 'none',
      title: 'Je te suis',
      text: 'Dès ta première séance courue, je la compare au plan et je te dis s’il faut l’ajuster.',
    };
  const easy = recent.filter(x => x.w.kind === 'E').slice(-5),
    rush = easy.filter(x => crit(x, 'allure')?.v < 85 || crit(x, 'fc')?.v < 85).length,
    avg = Math.round(mean(recent.slice(-4).map(x => x.e.all)));
  if (easy.length >= 3 && rush >= 3)
    return {
      tone: 'warn',
      title: 'Ralentis tes footings',
      text: `${rush} de tes ${easy.length} derniers footings sont trop rapides. C’est leur lenteur qui te permet de réussir les séances dures.`,
    };
  if (Object.values(X.plan.coach?.no || {}).some(d => diffDays(d, today) < 5))
    return {
      tone: 'none',
      title: 'On garde le plan',
      text: 'C’est ton choix, et il se tient. Je continue de regarder tes séances et je te redis si ça se confirme.',
    };
  if (avg >= 85 && recent.length < 3)
    return {
      tone: 'good',
      title: 'Bon début',
      text: 'Ta séance colle au plan. Encore quelques-unes, et je saurai si le niveau est le bon pour toi.',
    };
  if (avg >= 85)
    return {
      tone: 'good',
      title: 'Tu tiens le plan',
      text: 'Tes dernières séances collent à ce qui était prévu. On continue comme ça, sans rien changer.',
    };
  const low = {};
  recent.slice(-4).forEach(x => x.e.C.forEach(c => (low[c.k] ||= []).push(c.v)));
  const k = Object.keys(low).sort((a, b) => mean(low[a]) - mean(low[b]))[0],
    tip = {
      distance: 'Va au bout de la distance prévue, quitte à ralentir.',
      allure: 'Cale-toi sur l’allure cible dès le départ, ni plus vite ni plus lentement.',
      fc: 'Surveille ta fréquence cardiaque et ralentis dès qu’elle dépasse la zone.',
    }[k];
  return avg >= 60
    ? { tone: 'warn', title: 'Ça avance, un réglage à faire', text: tip }
    : { tone: 'bad', title: 'Tes séances s’écartent du plan', text: `${tip} Si ça se répète, je te proposerai de l’adapter.` };
}

/* Consigne pour une séance à venir, tirée de la dernière du même genre. */
export function cue(S, X, w, today) {
  if (!X.plan || !w || w.skipped || w.date < today || X.M[w.id]) return null;
  if (w.kind === 'C') return 'Les premiers kilomètres doivent te sembler faciles. Accélère seulement après la moitié.';
  const x = S.workouts.filter(y => y.kind === w.kind && X.M[y.id] && diffDays(X.M[y.id].date, today) <= 28).at(-1);
  if (!x) return null;
  const act = X.M[x.id].act,
    e = A.evaluate(x, act, X.ctx),
    a = e.C.find(c => c.k === 'allure'),
    f = e.C.find(c => c.k === 'fc'),
    obs = A.analyse(x, act, X.ctx),
    bad = t => obs.find(o => o.title === t && o.tone !== 'good');
  if (w.kind === 'E' || (w.kind === 'L' && !works(w).length)) {
    if (f && f.v < 85)
      return `La dernière fois, ton cœur est monté trop haut (${f.real}). Reste ${f.goal.replace('≤', 'sous')}, même si l’allure te semble lente.`;
    if (a && a.v < 85) return `La dernière fois, tu es allé trop vite (${a.real}). Garde de l’air pour parler.`;
    if (bad('Dérive cardiaque')) return 'La dernière fois, ton cœur a dérivé sur la fin. Pars plus lentement et bois avant d’avoir soif.';
    return null;
  }
  if (bad('Régularité')) return 'La dernière fois, tu as ralenti au fil des répétitions. Retiens-toi sur les deux premières.';
  if (a?.dev > 0.02) return 'La dernière fois, l’allure était dure à tenir. Vise le bas de la fourchette et finis régulier.';
  if (a?.dev < -0.04) return 'La dernière fois, tu es allé plus vite que prévu. Reste dans la cible : c’est la régularité qui compte.';
  return null;
}
/* Volume des séances touchées, avant et après. */
export const effect = (S, r) => {
  const ids = new Set(r.ws.map(w => w.id)),
    k = L =>
      sum(
        L.filter(w => ids.has(w.id) && !w.skipped),
        w => w.km,
      );
  return { before: k(S.workouts), after: k(r.ws) };
};
/* Version écrite, pour Claude. */
export function coachText(S, X, today) {
  const r = review(S, X, today);
  if (!r) return '';
  if (!r.prop) return `Avis du coach automatique de Foulée : ${r.title}. ${r.text}`;
  const L = r.prop.ws.slice(0, 8).map(w => {
    const o = K.every(S).find(x => x.id === w.id);
    return `- ${o.date} « ${o.title} » ${K.size(o)} → ${w.skipped ? 'repos' : `${w.date} « ${w.title} » ${K.size(w)}`}`;
  });
  return `Le coach automatique de Foulée propose, sans réponse pour l'instant : ${r.prop.title}. ${r.prop.why.join(' ')}\n${L.join('\n')}`;
}
/* Mémoire du coach, gardée avec le plan. */
export const remember = (plan, r, ok, today) => {
  const c = plan.coach || {};
  return ok
    ? { log: [...(c.log || []), { k: r.k, kind: r.kind, d: today, t: r.title, n: r.ws.length }].slice(-20), no: c.no || {} }
    : {
        log: c.log || [],
        no: Object.fromEntries([...Object.entries(c.no || {}).filter(([, d]) => diffDays(d, today) < 60), [r.k, today]]),
      };
};
