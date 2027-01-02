// Travail en arrière-plan, toutes les dix minutes : relève les nouvelles sorties, commente, prévient.
import { all, now, local, DAY } from './util.js';
import { link } from './watch.js';
import { send } from './push.js';
import { load } from './claude.js';
import { auto } from './coach.js';
import * as X from '../public/lib/context.js';
import { review } from '../public/lib/coach.js';
import * as K from '../public/lib/cross.js';
import * as A from '../public/lib/analysis.js';
import { addDays, monday, diffDays, dow, fKm, fPace, totals } from '../public/lib/plan.js';

/* Prochain passage : toutes les heures en journée, et à l'heure choisie pour la séance du jour. */
export function nextAt(pf, t = now()) {
  const l = local(pf.tz, t * 1000),
    m = l.h * 60 + l.m,
    at = x => t + ((x - m + 1440) % 1440 || 1440) * 60,
    morning = at((pf.notif?.heure ?? 7) * 60 + 1);
  return Math.min(morning, m >= 360 && m < 1350 ? t + 3600 : at(390));
}
const evalLine = (S, D, x) => {
  const a = x.act,
    base = `${fKm(a.km)} à ${fPace(a.pace)} /km${a.adjusted && Math.abs(a.gap - a.pace) >= 3 ? `, ${fPace(a.gap)} à plat` : ''}${a.hr ? `, ${a.hr} bpm` : ''}.`;
  if (!x.w) return { title: 'Sortie enregistrée', body: base };
  const e = A.evaluate(x.w, a, D.ctx),
    low = [...e.C].sort((p, q) => p.v - q.v)[0];
  return { title: `${x.w.title} : ${e.all}/100`, body: base + (low && low.v < 85 ? ` ${low.name} : ${low.text}` : ' Séance réussie.') };
};
async function work(env, u, d, save) {
  const pf = JSON.parse(u.profile),
    nt = pf.notif,
    { date: today, h } = local(pf.tz),
    c = await link(env, u.id),
    ai = await env.DB.prepare('SELECT 1 FROM hook WHERE user_id=? AND error IS NULL').bind(u.id).first(),
    H = nt?.heure ?? 7;
  let added = [];
  if (c?.full && c.error !== 'reconnect') {
    const dawn = h >= 5 && d.h !== today; // une fois par matin : sommeil, VFC et récupération
    // Une montre injoignable ne doit pas empêcher la séance du jour ni le bilan de partir.
    try {
      added = (await c.mod.poll(env, u, today, dawn)).added.filter(x => diffDays(x, today) <= 2);
      if (dawn) d.h = today;
      if (added.length || dawn) for (let i = 0; i < 3 && (await c.mod.lapsStep(env, u, today, true)).more; i++);
    } catch (e) {
      console.error('passage', e.message);
    }
  }
  const sun = dow(today) === 6,
    wk = sun ? monday(today) : addDays(monday(today), -7),
    weekDue = d.w !== wk && ((sun && h >= 19) || (dow(today) === 0 && h >= 7)),
    mornDue = nt && nt.matin !== false && d.m !== today && h >= H && h < H + 5;
  if (!added.length && !weekDue && !mornDue) return;
  if (mornDue) d.m = today;
  if (weekDue) d.w = wk;
  await save();
  const { S, D } = await load(env, u);
  if (mornDue) {
    const W = X.onDay(S, today).filter(x => !x.skipped && !D.M[x.id]),
      w = W.find(x => x.id === X.mainOn(S, today)?.id) || W[0],
      gym = S.gym.filter(g => g.date === today && !D.G[g.id]),
      side = X.crossOn(S, today).filter(x => !x.skipped && !D.M[x.id]),
      too = [
        ...W.filter(x => x !== w).map(x => x.title),
        ...side.filter(x => w || x !== side[0]).map(x => `${K.sportName(x).toLowerCase()} (${x.title})`),
        ...gym.map(g => g.title),
      ];
    if (!w && side.length)
      await send(env, u.id, {
        title: `Aujourd'hui : ${side[0].title}`,
        body: `${K.sportName(side[0])}, ${K.size(side[0])}. ${K.stepLines(side[0], D.ctx).slice(0, 3).join(' ; ')}.${too.length ? ` Aussi au programme : ${too.join(', ')}.` : ''}`,
        url: '/#seance/' + today,
        tag: 'matin',
      });
    if (!w && !side.length && gym.length)
      await send(env, u.id, {
        title: `Aujourd'hui : ${gym[0].title}`,
        body: `Renforcement, ${gym[0].min} min. ${gym[0].items.length} exercices.`,
        url: '/#seance/' + today,
        tag: 'matin',
      });
    if (w) {
      const y = S.workouts.find(x => x.date === addDays(today, -1) && D.M[x.id] && x.kind !== 'E'),
        dl = S.daily[today],
        a = A.advice({
          feel: dl?.feel,
          daily: dl,
          ratio: dl?.load ?? A.loadRatio(K.loads(S, D.ctx), today, D.ctx.lthr),
          workout: w,
          yesterdayHard: !!y,
        }),
        T = totals(w.steps, D.ctx.ePace);
      await send(env, u.id, {
        title: `Aujourd'hui : ${w.title}`,
        body: `${fKm(w.km)}${w.kind !== 'E' && T.workPace && w.steps.some(s => s.p || s.sets?.[0].p) ? `, allure cible ${fPace(T.workPace)} /km` : ''}. ${a.level === 'go' ? 'Feu vert.' : `${a.title} : ${a.why[0]}`}${too.length ? ` Aussi au programme : ${too.join(', ')}.` : ''}`,
        url: '/#seance/' + today,
        tag: 'matin',
      });
    }
  }
  const todo = []; // ce que le coach devra commenter
  for (const date of added) {
    const x = X.dayOf(S, D, date);
    if (!x.act) {
      if (!X.did(S, date)) continue;
      const c = S.cross.find(w => D.M[w.id]?.date === date),
        a = c ? D.M[c.id].act : K.rideTotal([K.rides(S.others).find(r => r.date === date)]),
        e = c && K.evaluate(c, a, D.ctx);
      if (!S.comments.some(c => c.k === 'j:' + date)) todo.push(['comment', date]);
      if (nt && nt.bilan !== false)
        await send(env, u.id, {
          title: c ? `${c.title} : ${e.all}/100` : 'Sortie enregistrée',
          body: X.rideText(a, D.ctx) + '.',
          url: '/#seance/' + (c?.date || date),
          tag: 'seance',
        });
      continue;
    }
    const msg = evalLine(S, D, x);
    if (!S.comments.some(c => c.k === 'j:' + date)) todo.push(['comment', date]);
    if (nt && nt.bilan !== false) await send(env, u.id, { ...msg, url: '/#seance/' + (x.w?.date || date), tag: 'seance' });
  }
  // Le coach prévient une seule fois par proposition.
  if (nt && nt.coach !== false && (added.length || mornDue)) {
    const r = review(S, D, today)?.prop;
    if (r && d.c !== r.k) {
      d.c = r.k;
      await send(env, u.id, { title: 'Ton coach propose : ' + r.title, body: r.text, url: '/#jour/coach', tag: 'coach' });
    }
  }
  if (weekDue && X.active(S, wk)) {
    const R = S.runs.filter(r => r.date >= wk && r.date <= addDays(wk, 6)),
      km = R.reduce((t, r) => t + r.km, 0),
      goal = S.workouts.filter(w => monday(w.date) === wk && !w.skipped).reduce((t, w) => t + w.km, 0);
    const V = K.rides(S.others).filter(r => r.date >= wk && r.date <= addDays(wk, 6)),
      sp = k => K.hours(V.filter(r => r.kind === k).reduce((t, r) => t + r.sec, 0));
    const body = `${fKm(km)} en ${new Set(R.map(r => r.date)).size} jours${goal ? `, pour ${fKm(goal)} prévus` : ''}.${V.some(r => r.kind === 'velo') ? ` Vélo : ${sp('velo')}.` : ''}${V.some(r => r.kind === 'natation') ? ` Natation : ${sp('natation')}.` : ''}`;
    if (!S.comments.some(c => c.k === 's:' + wk)) todo.push(['week', wk]);
    if (nt && nt.semaine !== false) await send(env, u.id, { title: 'Ta semaine en bref', body, url: '/#semaine/' + wk, tag: 'semaine' });
  }
  if (ai && pf.auto !== false && todo.length) await auto(env, u.id, todo).catch(e => console.error('coach', e.message));
}
async function clean(env) {
  const t = now(),
    day = new Date().toISOString().slice(0, 10);
  if ((await env.DB.prepare(`SELECT v FROM kv WHERE k='clean'`).first())?.v === day) return;
  const q = (s, ...b) => env.DB.prepare(s).bind(...b);
  await env.DB.batch([
    q(`INSERT OR REPLACE INTO kv VALUES('clean',?)`, day),
    ...['logins', 'codes', 'oauth', 'oreq', 'grants', 'shares'].map(x => q(`DELETE FROM ${x} WHERE expires<?`, t)),
    q('DELETE FROM attempts WHERE reset<?', t),
    q('DELETE FROM asks WHERE created<?', t - DAY),
    q('DELETE FROM avis WHERE created<?', t - 30 * DAY),
    q(`DELETE FROM proposals WHERE date<? OR status<>'new'`, new Date((t - 2 * DAY) * 1000).toISOString().slice(0, 10)),
    q('DELETE FROM sent WHERE date<?', new Date((t - 3 * DAY) * 1000).toISOString().slice(0, 10)),
    q(`DELETE FROM workouts WHERE plan_id IN (SELECT id FROM plans WHERE active=-1 AND json_extract(data,'$.deletedAt')<?)`, t - 30 * DAY),
    q(`DELETE FROM plans WHERE active=-1 AND json_extract(data,'$.deletedAt')<?`, t - 30 * DAY),
  ]);
}
export async function tick(env) {
  const t = now();
  for (const j of await all(env, 'SELECT * FROM jobs WHERE next<=? ORDER BY next LIMIT 2', t)) {
    // Réservé d'abord : deux passages simultanés ne font pas deux fois le même travail.
    if (
      !(await env.DB.prepare('UPDATE jobs SET next=? WHERE user_id=? AND next=? RETURNING user_id')
        .bind(t + 900, j.user_id, j.next)
        .first())
    )
      continue;
    const u = await env.DB.prepare('SELECT * FROM users WHERE id=?').bind(j.user_id).first(),
      d = JSON.parse(j.data);
    if (!u) {
      await env.DB.prepare('DELETE FROM jobs WHERE user_id=?').bind(j.user_id).run();
      continue;
    }
    const save = n =>
      env.DB.prepare('UPDATE jobs SET data=?, next=COALESCE(?,next) WHERE user_id=?')
        .bind(JSON.stringify(d), n ?? null, u.id)
        .run();
    try {
      await work(env, u, d, save);
    } catch (e) {
      console.error('passage', e.message);
    }
    await save(nextAt(JSON.parse(u.profile)));
  }
  await clean(env);
}
