// Personal coaching : un athlète donne à quelqu'un de Foulée le droit de suivre son entraînement, et choisit jusqu'où.
// Tout passe par ici : un coach ne lit jamais l'état d'un athlète sans ce filtre.
import { Fail, now, all, rand, sha, DAY } from './util.js';
import { state } from './state.js';
export const RIGHTS = ['edit', 'forme', 'ressenti', 'claude'];
export const rightsOf = r => Object.fromEntries(RIGHTS.map(k => [k, r?.[k] === true]));
const MAX = { coaches: 5, athletes: 40 };
const GONE = 'Cet athlète ne partage plus son entraînement avec toi.';

/* Le lien entre un coach et un athlète. 410 : l'appli quitte la fiche de l'athlète. */
export async function link(env, coach, athlete, need) {
  const r = await env.DB.prepare('SELECT * FROM coaching WHERE coach=? AND athlete=?').bind(coach, String(athlete)).first(),
    x = r && (await env.DB.prepare('SELECT * FROM users WHERE id=?').bind(r.athlete).first());
  if (!x) throw new Fail(410, GONE);
  const rights = rightsOf(JSON.parse(r.rights));
  if (need && !rights[need])
    throw new Fail(
      403,
      need === 'edit'
        ? `${x.name} ne t’a pas donné le droit de modifier son plan.`
        : `${x.name} n’a pas accepté que tu utilises Claude avec ses données.`,
    );
  return { ...r, rights, x };
}

/* ---------- Ce qu'un coach voit ---------- */
const KEEP = ['lthr', 'ftp', 'css', 'lthrv', 'watts', 'crit', 'tz', 'coros', 'garmin', 'icu'],
  BODY = ['vo2max', 'rhr', 'hrv', 'sleep'];
/* Jamais : adresses, itinéraires, ville, discussion avec Claude, liaison de la montre, adresse e-mail. */
export function mask(S, r) {
  const pf = Object.fromEntries(KEEP.filter(k => k in S.user.profile).map(k => [k, S.user.profile[k]]));
  if (!r.forme)
    for (const b of ['coros', 'garmin', 'icu'])
      if (pf[b]) pf[b] = Object.fromEntries(Object.entries(pf[b]).filter(([k]) => !BODY.includes(k)));
  const w = ({ route, watch, note, rpe, ...x }) => ({ ...x, watch: null, ...(r.ressenti ? { note, rpe } : {}) }),
    daily = {};
  if (r.forme || r.ressenti)
    for (const [d, { feel, ...x }] of Object.entries(S.daily)) daily[d] = { ...(r.forme ? x : {}), feel: r.ressenti ? feel : null };
  const src = S.coros ? ['COROS', S.coros] : S.garmin ? ['Garmin', S.garmin] : S.icu ? ['Intervals.icu', S.icu] : null;
  return {
    user: { name: S.user.name, email: '', admin: false, host: null, profile: pf },
    relay: src && { brand: src[0], synced: src[1].synced },
    coros: null,
    garmin: null,
    icu: null,
    // Le journal du coach automatique cite les douleurs et la fatigue signalées.
    plans: S.plans.map(({ coach, ...p }) => ({
      ...p,
      ...(coach ? { coach: { log: (coach.log || []).filter(l => r.ressenti || (l.kind !== 'douleur' && l.kind !== 'fatigue')) } } : {}),
    })),
    trash: [],
    workouts: S.workouts.map(w),
    cross: S.cross.map(w),
    strays: [],
    gym: S.gym.map(({ note, ...g }) => ({
      ...g,
      ...(r.ressenti ? { note } : {}),
      ...(g.done && !r.ressenti ? { done: { ...g.done, rpe: null } } : {}),
    })),
    models: [],
    others: S.others,
    runs: S.runs.map(x => (x.meta?.shoe ? { ...x, meta: { ...x.meta, shoe: undefined } } : x)),
    daily,
    // Un avis de Claude à l'athlète peut citer son ressenti ou son sommeil.
    comments: S.comments.filter(c => c.src === 'proche' || (r.ressenti && r.forme)).map(c => ({ ...c, seen: 1 })),
    proposals: [],
    claude: { links: [], coach: null },
    push: 0,
    draft: null,
    chat: [],
    asks: [],
    avis: [],
    routes: [],
    coaching: { coaches: [], athletes: [] },
  };
}
/* L'état d'un athlète, vu par son coach : ses données filtrées, et ce que le coach prépare pour lui. */
export async function view(env, coach, r, days) {
  const S = mask(await state(env, r.x, days), r.rights),
    q = (s, ...b) => env.DB.prepare(s).bind(...b),
    [props, chat, asks, avis, hook] = (
      await env.DB.batch([
        q(
          `SELECT id, date, data, created FROM proposals WHERE user_id=? AND status='new' AND json_extract(data,'$.par')=? ORDER BY date`,
          r.athlete,
          coach.id,
        ),
        q('SELECT id, role, text, day, created FROM cchat WHERE coach=? AND athlete=? ORDER BY id DESC LIMIT 80', coach.id, r.athlete),
        q(
          `SELECT id, kind, k, created, taken FROM asks WHERE user_id=? AND created>? AND kind IN ('ath','member') AND k LIKE ? ORDER BY id`,
          coach.id,
          now() - DAY,
          r.athlete + '|%',
        ),
        q('SELECT id, user_id uid, k, body, created FROM avis WHERE author=? AND user_id=? ORDER BY id', coach.id, r.athlete),
        q('SELECT error FROM hook WHERE user_id=?1 AND EXISTS(SELECT 1 FROM grants WHERE user_id=?1 AND expires>?2)', coach.id, now()),
      ])
    ).map(x => x.results);
  return Object.assign(S, {
    as: { id: r.athlete, name: r.x.name, rights: r.rights, me: coach.name, mid: coach.id },
    proposals: props.map(p => ({ id: p.id, date: p.date, created: p.created, ...JSON.parse(p.data) })),
    claude: { links: [], coach: (r.rights.claude && hook[0]) || null },
    draft: r.draft ? (({ text, ...d }) => d)(JSON.parse(r.draft)) : null,
    chat: chat.reverse(),
    asks: asks.map(seen),
    avis: avis.map(a => ({ ...a, name: r.x.name, body: JSON.parse(a.body) })),
  });
}
/* Une demande sur un athlète, dite comme l'écran l'attend. */
export const seen = a => {
  const p = a.k.split('|');
  return a.kind === 'ath' ? { ...a, kind: p[1], k: p[2] || '' } : { ...a, kind: p[1][0] === 's' ? 'week' : 'comment', k: p[1].slice(2) };
};
/* Les athlètes dont ce coach peut confier les données à Claude, avec un nom unique. */
export async function mine(env, coach) {
  const L = await all(
    env,
    `SELECT c.athlete id, x.name, c.rights FROM coaching c JOIN users x ON x.id=c.athlete WHERE c.coach=? AND json_extract(c.rights,'$.claude') ORDER BY x.name, c.created`,
    coach,
  );
  return L.map(a => ({
    ...a,
    rights: rightsOf(JSON.parse(a.rights)),
    label: L.filter(b => b.name.toLowerCase() === a.name.toLowerCase()).length > 1 ? `${a.name} #${a.id.slice(0, 4)}` : a.name,
  }));
}

/* ---------- Donner, changer, retirer l'accès ---------- */
export async function invite(env, u, b) {
  const r = rightsOf(b.rights);
  if ((await env.DB.prepare('SELECT COUNT(*) n FROM coaching WHERE athlete=?').bind(u.id).first()).n >= MAX.coaches)
    throw new Fail(400, `Tu as déjà ${MAX.coaches} coachs. Retires-en un.`);
  const c = rand(18);
  await env.DB.batch([
    // Un seul lien valable à la fois : en créer un nouveau annule l'ancien.
    env.DB.prepare(`DELETE FROM codes WHERE user_id=? AND kind LIKE 'coaching:%'`).bind(u.id),
    env.DB.prepare('INSERT INTO codes VALUES(?,?,?,?)').bind(await sha(c), 'coaching:' + JSON.stringify(r), u.id, now() + 90 * DAY),
  ]);
  return c;
}
export const uninvite = (env, u) => env.DB.prepare(`DELETE FROM codes WHERE user_id=? AND kind LIKE 'coaching:%'`).bind(u.id).run();
const LOST = 'Ce lien n’est plus valable. Demande-en un nouveau à ton athlète.';
export async function peek(env, c) {
  const k = await env.DB.prepare(
    `SELECT c.kind, c.user_id, x.name, x.admin FROM codes c JOIN users x ON x.id=c.user_id WHERE c.id=? AND c.kind LIKE 'coaching:%' AND c.expires>?`,
  )
    .bind(await sha(String(c || '')), now())
    .first();
  if (!k) throw new Fail(404, LOST);
  return { id: k.user_id, name: k.name, admin: !!k.admin, rights: rightsOf(JSON.parse(k.kind.slice(9))) };
}
export async function accept(env, u, c) {
  const p = await peek(env, c);
  if (p.id === u.id) throw new Fail(400, 'C’est ton propre lien : envoie-le à la personne qui te coache.');
  if ((await env.DB.prepare('SELECT COUNT(*) n FROM coaching WHERE coach=?').bind(u.id).first()).n >= MAX.athletes)
    throw new Fail(400, `Tu suis déjà ${MAX.athletes} athlètes.`);
  if (
    !(await env.DB.prepare('DELETE FROM codes WHERE id=? AND expires>? RETURNING id')
      .bind(await sha(String(c)), now())
      .first())
  )
    throw new Fail(404, LOST);
  await env.DB.prepare(
    `INSERT INTO coaching(athlete,coach,rights,created) VALUES(?,?,?,?) ON CONFLICT DO UPDATE SET rights=excluded.rights`,
  )
    .bind(p.id, u.id, JSON.stringify(p.rights), now())
    .run();
  return p;
}
/* Ce que Claude préparait avec des données retirées disparaît aussitôt. */
const undo = (env, coach, athlete) => [
  env.DB.prepare(`DELETE FROM asks WHERE user_id=? AND kind IN ('ath','member') AND k LIKE ?`).bind(coach, athlete + '|%'),
  env.DB.prepare('DELETE FROM avis WHERE author=? AND user_id=?').bind(coach, athlete),
  env.DB.prepare('DELETE FROM cchat WHERE coach=? AND athlete=?').bind(coach, athlete),
  env.DB.prepare(`DELETE FROM proposals WHERE user_id=? AND json_extract(data,'$.par')=?`).bind(athlete, coach),
];
export async function change(env, u, b) {
  const r = rightsOf(b.rights),
    x = await env.DB.prepare('UPDATE coaching SET rights=? WHERE athlete=? AND coach=? RETURNING coach')
      .bind(JSON.stringify(r), u.id, String(b.coach))
      .first();
  if (!x) throw new Fail(404, 'Ce coach n’a plus accès à ton entraînement.');
  if (!r.claude)
    await env.DB.batch([
      ...undo(env, x.coach, u.id),
      env.DB.prepare('UPDATE coaching SET draft=NULL WHERE athlete=? AND coach=?').bind(u.id, x.coach),
    ]);
}
/* L'un ou l'autre peut arrêter, à tout moment. */
export async function end(env, u, b) {
  const [athlete, coach] = b.coach ? [u.id, String(b.coach)] : [String(b.athlete), u.id];
  await env.DB.batch([
    ...undo(env, coach, athlete),
    env.DB.prepare('DELETE FROM coaching WHERE athlete=? AND coach=?').bind(athlete, coach),
  ]);
}
export const wipe = (env, uid) => [
  env.DB.prepare('DELETE FROM coaching WHERE athlete=?1 OR coach=?1').bind(uid),
  env.DB.prepare('DELETE FROM cchat WHERE athlete=?1 OR coach=?1').bind(uid),
  env.DB.prepare(`DELETE FROM asks WHERE kind='ath' AND k LIKE ?`).bind(uid + '|%'),
  env.DB.prepare(`DELETE FROM proposals WHERE json_extract(data,'$.par')=?`).bind(uid),
];
/* Chaque changement fait par un coach est noté chez l'athlète. Rend vrai s'il faut le prévenir : une fois par demi-heure au plus. */
export async function record(env, r, text) {
  const t = now(),
    L = [...JSON.parse(r.log || '[]'), { at: t, t: text }].slice(-30),
    tell = t - (r.told || 0) > 1800;
  await env.DB.prepare(`UPDATE coaching SET log=?${tell ? ', told=' + t : ''} WHERE athlete=? AND coach=?`)
    .bind(JSON.stringify(L), r.athlete, r.coach)
    .run();
  return tell;
}
