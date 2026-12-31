// L'état complet d'une personne, lu en un seul aller-retour vers la base.
import { DAY, now } from './util.js';
import { refs } from '../public/lib/cross.js';
import { fitOf } from '../public/lib/context.js';
const ready = env => !!(env.INTERVALS_ID && env.INTERVALS_SECRET);
/* À vélo, la montre reçoit des watts ou des bpm : l'envoi vieillit aussi quand la FTP change. */
export const sigOf = (d, c) =>
  JSON.stringify([d.title, d.steps, ...(d.sport === 'velo' && c ? [c.watts !== false && c.ftp ? c.ftp : 'fc' + c.lthrV] : [])]);
const day = n => new Date(Date.now() + n * DAY * 1000).toISOString().slice(0, 10);

export async function state(env, u, days = 400) {
  const since = day(-days),
    q = (s, ...b) => env.DB.prepare(s).bind(...b),
    [
      plans,
      ws,
      runs,
      daily,
      coros,
      comments,
      props,
      grants,
      hook,
      meta,
      slots,
      subs,
      garmin,
      routes,
      host,
      draft,
      chat,
      asks,
      avis,
      gym,
      others,
      coaches,
      athletes,
      icu,
    ] = (
      await env.DB.batch([
        q('SELECT id, data, active, created FROM plans WHERE user_id=? ORDER BY created DESC', u.id),
        q(
          'SELECT w.id, w.date, w.data, w.watch FROM workouts w JOIN plans p ON p.id=w.plan_id WHERE w.user_id=?1 AND p.user_id=?1 AND p.active=1 ORDER BY w.date',
          u.id,
        ),
        q(
          'SELECT id, source, date, start, sport, name, km, sec, hr, hrmax, laps FROM activities WHERE user_id=? AND date>=? ORDER BY date, start',
          u.id,
          since,
        ),
        q('SELECT date, health, feel FROM daily WHERE user_id=? AND date>=? ORDER BY date', u.id, since),
        q('SELECT synced, full, error FROM coros WHERE user_id=?', u.id),
        q('SELECT k, body, src, created, seen FROM comments WHERE user_id=? ORDER BY created DESC LIMIT 80', u.id),
        q(
          `SELECT id, date, data, created FROM proposals WHERE user_id=? AND status='new' AND json_extract(data,'$.par') IS NULL ORDER BY date`,
          u.id,
        ),
        q('SELECT id, created, used FROM grants WHERE user_id=? AND expires>? ORDER BY created DESC', u.id, now()),
        q('SELECT error FROM hook WHERE user_id=?', u.id),
        q(
          'SELECT m.id, m.data FROM runmeta m JOIN activities a ON a.user_id=m.user_id AND a.id=m.id WHERE m.user_id=? AND a.date>=?',
          u.id,
          since,
        ),
        q('SELECT date, id, wid, title, sig FROM sent WHERE user_id=? AND date>=? ORDER BY date', u.id, day(-1)),
        q('SELECT COUNT(*) n FROM pushsubs WHERE user_id=?', u.id),
        q('SELECT synced, full, error FROM garmin WHERE user_id=?', u.id),
        q(`SELECT id, created, json_remove(data,'$.line','$.alt','$.via') data FROM routes WHERE user_id=? ORDER BY created DESC`, u.id),
        q('SELECT name FROM users WHERE admin=1 AND id<>? ORDER BY created LIMIT 1', u.id),
        q(`SELECT created, json_remove(data,'$.text') data FROM drafts WHERE user_id=?`, u.id),
        q('SELECT id, role, text, day, created FROM chat WHERE user_id=? ORDER BY id DESC LIMIT 80', u.id),
        q('SELECT id, kind, k, created, taken FROM asks WHERE user_id=? AND created>? ORDER BY id', u.id, now() - DAY),
        q(
          'SELECT a.id, a.user_id uid, a.k, a.body, a.created, x.name FROM avis a JOIN users x ON x.id=a.user_id WHERE a.author=? ORDER BY a.id',
          u.id,
        ),
        q('SELECT id, date, data FROM gym WHERE user_id=? AND (date=? OR date>=?) ORDER BY date, created', u.id, '', since),
        q(
          `SELECT o.id, o.source, o.date, o.start, o.kind, o.name, o.km, o.sec, o.hr, CASE WHEN o.date>=?3 THEN m.data ELSE json_remove(m.data,'$.laps') END meta FROM others o LEFT JOIN othermeta m ON m.user_id=o.user_id AND m.id=o.id WHERE o.user_id=?1 AND o.date>=?2 ORDER BY o.date, o.start`,
          u.id,
          since,
          day(-150),
        ),
        q(
          'SELECT c.coach id, x.name, c.rights, c.created, c.seen, c.log, c.read FROM coaching c JOIN users x ON x.id=c.coach WHERE c.athlete=? ORDER BY c.created',
          u.id,
        ),
        q(
          `SELECT c.athlete id, x.name, c.rights, (SELECT MAX(date) FROM activities WHERE user_id=c.athlete) run, (SELECT MAX(date) FROM others WHERE user_id=c.athlete) other FROM coaching c JOIN users x ON x.id=c.athlete WHERE c.coach=? ORDER BY x.name`,
          u.id,
        ),
        q('SELECT synced, full, error FROM icu WHERE user_id=?', u.id),
      ])
    ).map(r => r.results);
  const M = Object.fromEntries(meta.map(m => [m.id, JSON.parse(m.data)])),
    P = plans.map(p => ({ id: p.id, active: p.active, created: p.created, ...JSON.parse(p.data) }));
  const O = others.map(({ meta, ...o }) => (meta ? { ...o, meta: JSON.parse(meta) } : o)),
    pf = JSON.parse(u.profile),
    lv = refs(pf, O, pf.lthr || fitOf(pf).lthr || null),
    // La course d'un triathlon enregistré d'une traite compte comme les autres. « of » : l'activité dont elle vient.
    legs = O.filter(o => o.kind === 'tri').flatMap(o =>
      (o.meta?.segs || [])
        .filter(x => x.kind === 'course')
        .map((x, i) => ({
          id: `${o.id}.c${i}`,
          of: o.id,
          source: o.source,
          date: o.date,
          start: o.start + i + 1,
          sport: x.sport,
          name: o.name,
          km: x.km,
          sec: x.sec,
          hr: x.hr,
          hrmax: x.meta?.hrmax || 0,
          laps: JSON.stringify(x.meta?.laps || []),
        })),
    );
  // Chaque séance retrouve son envoi COROS. Un envoi resté sans séance ce jour-là sera réutilisé par la prochaine, jamais doublé.
  const here = new Set(ws.map(w => w.id + w.date)),
    lost = slots.filter(s => !here.has(s.wid + s.date));
  const workouts = ws.map(w => {
    const d = JSON.parse(w.data),
      // Chez Intervals.icu, une séance garde son numéro quand elle change de jour.
      s = slots.find(x => x.wid === w.id && (x.date === w.date || icu[0])),
      i = s || d.skipped || icu[0] ? -1 : lost.findIndex(x => x.date === w.date);
    if (i >= 0) lost.splice(i, 1);
    // ok : la montre a la bonne version. stale : elle a l'ancienne. other : une autre séance occupe ce jour dans COROS.
    const watch = w.watch
      ? 'unsure'
      : s
        ? s.date === w.date && (s.sig === '' || s.sig === sigOf(d, lv))
          ? 'ok'
          : 'stale'
        : i >= 0
          ? 'other'
          : null;
    return { ...d, id: w.id, date: w.date, watch };
  });
  const off = new Set(workouts.filter(w => w.skipped).map(w => w.id + w.date)),
    G = gym.map(g => ({ ...JSON.parse(g.data), id: g.id, date: g.date }));
  return {
    user: { name: u.name, email: u.email, admin: !!u.admin, host: host[0]?.name || null, profile: pf },
    coros: coros[0] || null,
    garmin: garmin[0] || null,
    // extra : des séances supprimées ou annulées ici sont encore dans son calendrier.
    icu: icu[0] ? { ...icu[0], extra: slots.some(s => !workouts.some(w => w.id === s.wid && !w.skipped)) } : null,
    icuOn: ready(env),
    plans: P.filter(p => p.active >= 0).map(p => ({ ...p, active: p.active === 1 })),
    trash: P.filter(p => p.active < 0).map(({ id, name, deletedAt, raceDate }) => ({ id, name, deletedAt, raceDate })),
    workouts: workouts.filter(w => !w.sport),
    cross: workouts.filter(w => w.sport),
    strays: icu[0] ? [] : [...lost, ...slots.filter(s => off.has(s.wid + s.date))].map(s => ({ date: s.date, id: s.id, title: s.title })),
    gym: G.filter(g => g.date),
    models: G.filter(g => !g.date),
    others: O,
    runs: legs.length
      ? [...runs.map(r => (M[r.id] ? { ...r, meta: M[r.id] } : r)), ...legs].sort((a, b) =>
          a.date === b.date ? a.start - b.start : a.date < b.date ? -1 : 1,
        )
      : runs.map(r => (M[r.id] ? { ...r, meta: M[r.id] } : r)),
    daily: Object.fromEntries(daily.map(d => [d.date, { ...JSON.parse(d.health || '{}'), feel: d.feel ? JSON.parse(d.feel) : null }])),
    comments: comments.map(c => ({ ...c, body: JSON.parse(c.body) })),
    proposals: props.map(p => ({ id: p.id, date: p.date, created: p.created, ...JSON.parse(p.data) })),
    claude: { links: grants.map(g => ({ id: g.id, created: g.created, used: g.used })), coach: (grants.length && hook[0]) || null },
    push: subs[0].n,
    draft: draft[0] ? { ...JSON.parse(draft[0].data), created: draft[0].created } : null,
    chat: chat.reverse(),
    asks,
    avis: avis.map(a => ({ ...a, body: JSON.parse(a.body) })),
    coaching: {
      coaches: coaches.map(c => ({ ...c, rights: JSON.parse(c.rights), log: JSON.parse(c.log || '[]') })),
      athletes: athletes.map(({ run, other, ...a }) => ({
        ...a,
        rights: JSON.parse(a.rights),
        last: [run, other].filter(Boolean).sort().at(-1) || null,
      })),
    },
    routes: routes.map(r => ({ ...JSON.parse(r.data), id: r.id, created: r.created })),
  };
}
