// Rapprochement prévu / réalisé, notes, conseil du jour et tendances. Module pur.
import { addDays, diffDays, monday, totals, fPace, fKm } from './plan.js';
const sum = (a, f) => a.reduce((t, x) => t + (f(x) || 0), 0);
const paced = w => w.steps.some(s => (s.t === 'work' && s.p) || s.sets?.some(x => x.t === 'work' && x.p));
const wavg = (a, f, w) => { const b = a.filter(x => f(x) > 0), t = sum(b, w); return t ? sum(b, x => f(x) * w(x)) / t : 0; };
const nf = (x, d = 0) => x.toLocaleString('fr-FR', { maximumFractionDigits: d, minimumFractionDigits: d });
const clamp = x => Math.max(0, Math.min(100, x));

/* Regroupe les sorties d'une journée. lap = [m, s, fc, fcMax, allureAjustée] */
export function dayTotal(runs) {
  if (!runs.length) return null;
  const km = sum(runs, r => r.km), sec = sum(runs, r => r.sec), hr = Math.round(wavg(runs, r => r.hr, r => r.sec));
  const laps = runs.flatMap(r => r.laps || []), covered = sum(laps, l => l[0]) / 1000 > km * 0.9;
  return { km, sec, pace: sec / km, hr, hrmax: Math.max(0, ...runs.map(r => r.hrmax || 0), ...laps.map(l => l[3] || 0)), laps: covered ? laps : [], gap: covered ? gapOf(laps) : sec / km, adjusted: covered, n: runs.length, load: sum(runs, r => r.load) };
}
const lp = l => l[4] || l[1] / l[0] * 1000;
function gapOf(laps) { const L = laps.filter(l => l[0] > 0), eq = sum(L, l => l[1] / lp(l)); return eq ? sum(L, l => l[1]) / eq : 0; }

/* Associe chaque séance à une journée courue : même date, sinon la veille ou le lendemain si ce jour est libre. */
export function match(workouts, runs, today) {
  const byDay = {}; runs.forEach(r => (byDay[r.date] ||= []).push(r));
  const planned = new Set(workouts.map(w => w.date)), used = new Set(), res = {};
  const past = workouts.filter(w => w.date <= today && !w.skipped).sort((a, b) => a.date < b.date ? -1 : 1);
  for (const w of past) if (byDay[w.date] && !used.has(w.date)) { used.add(w.date); res[w.id] = { date: w.date, moved: 0, act: dayTotal(byDay[w.date]) }; }
  for (const w of past) { if (res[w.id]) continue; for (const o of [1, -1]) { const d = addDays(w.date, o); if (d <= today && byDay[d] && !used.has(d) && !planned.has(d)) { used.add(d); res[w.id] = { date: d, moved: o, act: dayTotal(byDay[d]) }; break; } } }
  return res;
}

export function score(w, a, ctx) {
  const T = totals(w.steps, ctx.ePace), r = a.km / w.km, dist = r >= .9 && r <= 1.15 ? 100 : r < .9 ? clamp(100 * (r - .4) / .5) : clamp(100 * (2.2 - r) / 1.05);
  const cap = ctx.lthr ? ctx.lthr * .87 : null, parts = { Distance: [dist, 50] };
  const ef = paced(w) ? efforts(a, T) : null;
  if (w.kind === 'E' || (w.kind === 'L' && !T.workKm)) {
    const q = a.gap / T.pace; parts.Allure = [q >= .93 ? 100 : clamp(100 * (q - .8) / .13), cap && a.hr ? 20 : 50];
    if (cap && a.hr) parts['Fréquence cardiaque'] = [a.hr <= cap ? 100 : clamp(100 - (a.hr - cap) / cap * 1100), 30];
  } else if (ef) {
    const d = (ef.pace - T.workPace) / T.workPace; parts["Volume d'effort"] = [clamp(100 * ef.km / T.workKm / .9), 25];
    parts["Allure d'effort"] = [!ef.km ? 0 : d >= -.03 && d <= .015 ? 100 : d > 0 ? clamp(100 - (d - .015) * 1100) : clamp(100 - (-d - .03) * 700), 25];
  }
  const tw = sum(Object.values(parts), p => p[1]), v = Math.round(sum(Object.values(parts), p => p[0] * p[1]) / tw);
  return { v, parts: Object.fromEntries(Object.entries(parts).map(([k, p]) => [k, Math.round(p[0])])), tone: v >= 85 ? 'good' : v >= 60 ? 'warn' : 'bad', label: v >= 85 ? 'Réussie' : v >= 60 ? 'Partielle' : 'Loin du plan' };
}
function efforts(a, T) {
  if (!a.laps.length) return null;
  const lim = T.workPace * 1.08, L = a.laps.filter(l => l[0] >= 80 && l[1] >= 15 && lp(l) <= lim), s = sum(L, l => l[1]);
  return { laps: L, km: sum(L, l => l[0]) / 1000, pace: L.length ? gapOf(L) : 0, hr: Math.round(wavg(L, l => l[2], l => l[1])), s };
}
/* Baisse de rendement (allure ajustée / FC) entre les deux moitiés, sur les parties faciles. */
export function drift(a, limit) {
  const L = a.laps.filter(l => l[0] >= 700 && l[2] > 0 && lp(l) > limit); if (L.length < 6) return null;
  const h = Math.floor(L.length / 2), g = x => ({ hr: wavg(x, l => l[2], l => l[1]), p: gapOf(x) }), A = g(L.slice(0, h)), B = g(L.slice(-h));
  return { pct: (1 - (1 / B.p / B.hr) / (1 / A.p / A.hr)) * 100, A, B };
}
export function analyse(w, a, ctx) {
  const T = totals(w.steps, ctx.ePace), out = [], r = a.km / w.km, easy = w.kind === 'E' || w.kind === 'L', add = (tone, title, text) => out.push({ tone, title, text });
  add(r >= .9 && r <= 1.15 ? 'good' : 'warn', 'Distance', `${fKm(a.km)} courus pour ${fKm(w.km)} prévus.`);
  if (T.workPace && w.kind !== 'E' && !paced(w)) add('none', 'Efforts', "Séance à l'effort : seule la distance est notée, car l'allure en côte ne se compare pas.");
  else if (T.workPace && w.kind !== 'E') {
    const ef = efforts(a, T);
    if (!ef) add('none', 'Efforts', "Les tours de cette sortie ne sont pas disponibles, donc l'analyse se limite aux totaux.");
    else if (!ef.km) add('bad', 'Efforts', `Aucun tour proche de l'allure prévue (${fPace(T.workPace)} /km).`);
    else {
      const d = Math.round(ef.pace - T.workPace);
      add(ef.km >= T.workKm * .85 ? 'good' : 'warn', "Volume d'effort", `${fKm(ef.km)} d'effort pour ${fKm(T.workKm)} prévus${ef.hr ? `, à ${ef.hr} bpm de moyenne` : ''}.`);
      { const pr = Math.abs(d) / T.workPace; add(d <= 0 ? (pr <= .03 ? 'good' : 'warn') : pr <= .015 ? 'good' : pr <= .05 ? 'warn' : 'bad', "Allure d'effort", `${fPace(ef.pace)} /km en équivalent plat pour ${fPace(T.workPace)} visés${Math.abs(d) < 3 ? ' : dans la cible.' : d > 0 ? ` : ${d} s/km trop lent.` : ` : ${-d} s/km trop rapide.`}`); }
      const big = ef.laps.filter(l => l[0] >= 350); if (big.length >= 3) { const g = Math.round(lp(big.at(-1)) - lp(big[0])); add(g <= 6 ? 'good' : 'warn', 'Régularité', `Premier effort à ${fPace(lp(big[0]))}, dernier à ${fPace(lp(big.at(-1)))} /km.${g > 6 ? ' Pars un peu moins vite la prochaine fois.' : ''}`); }
    }
  } else {
    const q = a.gap / T.pace; add(q >= .93 ? 'good' : 'warn', 'Allure', `${fPace(a.pace)} /km${a.adjusted && Math.abs(a.gap - a.pace) >= 3 ? `, soit ${fPace(a.gap)} en équivalent plat` : ''}.${q < .93 ? ' Trop rapide pour un footing facile.' : ''}`);
  }
  if (easy && a.hr && ctx.lthr) { const cap = Math.round(ctx.lthr * .87); if (!T.workKm || w.kind === 'E') add(a.hr <= cap ? 'good' : a.hr <= cap * 1.04 ? 'warn' : 'bad', 'Fréquence cardiaque', `${a.hr} bpm de moyenne, pour un plafond de ${cap} en aisance.`); }
  if (easy) { const d = drift(a, T.workPace ? T.workPace * 1.08 : 0); if (d) add(d.pct <= 5 ? 'good' : d.pct <= 8 ? 'warn' : 'bad', 'Dérive cardiaque', `${Math.round(d.A.hr)} puis ${Math.round(d.B.hr)} bpm, dénivelé pris en compte. ${d.pct <= 1 ? 'Ton rendement est stable.' : `Ton rendement baisse de ${nf(d.pct)} %${d.pct <= 5 ? ', ce qui reste normal.' : ' : fatigue, chaleur ou départ trop rapide.'}`}`); }
  return out;
}

/* Charge maison si COROS ne la donne pas : minutes pondérées par l'intensité cardiaque. */
const loadOf = (r, lthr) => r.load || r.sec / 60 * (r.hr && lthr ? Math.pow(r.hr / lthr, 3) : .6);
export function loadRatio(runs, today, lthr) {
  const s = n => sum(runs.filter(r => r.date <= today && diffDays(r.date, today) < n), r => loadOf(r, lthr)), c = s(28) / 4;
  return c > 0 && runs.some(r => diffDays(r.date, today) >= 21) ? s(7) / c : null;
}
/* Conseil du jour : règles simples et lisibles, chaque raison est affichée. */
export function advice({ feel, daily, ratio, workout, yesterdayHard }) {
  let pts = 0; const why = [], hit = (n, t) => { pts += n; why.push(t); };
  if (feel?.pain) return { level: 'rest', title: 'Repos conseillé', why: ['Tu signales une douleur. Ne cours pas dessus, et consulte si elle persiste.'] };
  if (feel?.legs) { if (feel.legs <= 1) hit(3, 'Tes jambes sont très lourdes.'); else if (feel.legs === 2) hit(1.5, 'Tes jambes sont un peu lourdes.'); }
  if (feel?.energy) { if (feel.energy <= 1) hit(3, 'Tu te sens épuisé.'); else if (feel.energy === 2) hit(1.5, "Ton niveau d'énergie est bas."); }
  if (daily?.hrvState === 'low') hit(1.5, `Ta VFC de la nuit est sous ta normale (${daily.hrv} ms).`);
  if (daily?.recovery != null && daily.recovery < 40) hit(1.5, `Ta récupération COROS est à ${daily.recovery} %.`);
  if (daily?.sleepMin && daily.sleepMin < 360) hit(1, `Tu as dormi ${Math.floor(daily.sleepMin / 60)} h ${String(daily.sleepMin % 60).padStart(2, '0')}.`);
  if (ratio > 1.5) hit(1.5, `Ta charge sur 7 jours est ${nf(ratio, 1)} fois ton habitude.`);
  if (yesterdayHard && workout && workout.kind !== 'E') hit(1, 'Tu as déjà fait une séance dure hier.');
  if (!workout) return { level: 'free', title: 'Repos prévu', why };
  const hard = workout.kind !== 'E';
  if (pts >= 5) return { level: 'rest', title: 'Repos conseillé', why };
  if (pts >= (hard ? 2 : 3)) return { level: 'ease', title: 'Allège la séance', why };
  return { level: 'go', title: 'Feu vert', why: why.length ? why : [feel || daily ? "Rien n'indique une fatigue particulière." : 'Indique ton ressenti pour affiner ce conseil.'] };
}

/* ---------- Tendances ---------- */
export function weekly(runs, today, n) { const m = monday(today); return Array.from({ length: n }, (_, i) => { const d = addDays(m, (i - n + 1) * 7), e = addDays(d, 6), R = runs.filter(r => r.date >= d && r.date <= e); return { monday: d, km: sum(R, r => r.km), sec: sum(R, r => r.sec) }; }); }
/* Allure estimée à FC fixe, d'après les sorties faciles (vitesse proportionnelle à la FC au-dessus du repos). */
export function paceAtHr(runs, target, rest, lo, hi) {
  return runs.filter(r => r.hr >= lo && r.hr <= hi && r.km >= 5).map(r => { const d = dayTotal([r]); return { date: r.date, v: d.gap * (r.hr - rest) / (target - rest) }; }).sort((a, b) => a.date < b.date ? -1 : 1);
}
export function zones(runs, lthr) {
  const b = [.8, .89, .95, 1.02].map(f => f * lthr), t = [0, 0, 0, 0, 0], put = (hr, s) => { if (hr) t[b.filter(x => hr >= x).length] += s; };
  runs.forEach(r => r.laps?.length ? r.laps.forEach(l => put(l[2], l[1])) : put(r.hr, r.sec)); return { t, bounds: b.map(Math.round) };
}
