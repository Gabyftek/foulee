// État de l'appli dans le navigateur : ce que le serveur renvoie, et ce qui s'en déduit.
import * as P from './plan.js';
import * as A from './analysis.js';
import * as X from './context.js';
import { today } from './ui.js';
export const S = { user: null, day: today(), span: '90' };
/* D : plan actif, meilleure référence, allures, seuils (ctx) et séances rattachées (M). */
export let D = { ctx: {}, M: {}, G: {} },
  ctx = {},
  M = {};
const BOX = 'foulee-etat';
let last = '';
export async function api(path, body) {
  let r;
  try {
    r = await fetch(
      '/api/' + path,
      body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
    );
  } catch {
    throw new Error('Pas de connexion au serveur. Vérifie ton réseau.');
  }
  const j = await r.json().catch(() => ({ error: 'Réponse illisible du serveur. Réessaie dans un instant.' }));
  if (r.status === 401 && S.user) dispatchEvent(new Event('deconnexion'));
  if (!r.ok) throw Object.assign(new Error(j.error), { status: r.status });
  return j;
}
export function derive() {
  D = X.derive(S, today());
  ({ ctx, M } = D);
  S.plan = D.plan;
  S.cm = Object.fromEntries(S.comments.map(c => [c.k, c]));
}
function put(txt) {
  const d = JSON.parse(txt);
  d.runs.forEach(r => {
    r.laps = r.laps && JSON.parse(r.laps);
  });
  Object.assign(S, d);
  S.routes ||= [];
  S.chat ||= [];
  S.gym ||= [];
  S.models ||= [];
  S.others ||= [];
  // La montre reliée, COROS ou Garmin, sous une seule forme pour l'affichage.
  const src = d.coros ? 'coros' : d.garmin ? 'garmin' : null;
  S.link = src && { ...d[src], src, brand: src === 'coros' ? 'COROS' : 'Garmin' };
  derive();
}
/* Renvoie vrai si quelque chose a changé depuis la dernière lecture. */
export async function load() {
  const txt = JSON.stringify(await api('state')),
    changed = txt !== last || S.seen !== today();
  S.seen = today();
  S.stale = false;
  if (!changed) return false;
  last = txt;
  put(txt);
  if (self.caches)
    caches
      .open(BOX)
      .then(c => c.put('/etat', new Response(txt)))
      .catch(() => {});
  return true;
}
/* Dernier état connu sur cet appareil : l'appli s'ouvre tout de suite, même sans réseau. */
export async function recall() {
  try {
    const r = await (await caches.open(BOX)).match('/etat');
    if (!r) return false;
    const txt = await r.text();
    put(txt);
    last = txt;
    S.seen = today();
    S.stale = true;
    return true;
  } catch {
    return false;
  }
}
export const forget = () => {
  last = '';
  S.user = null;
  // Les tracés GPS gardés sur l'appareil partent avec la déconnexion.
  return self.caches ? Promise.all([BOX, 'foulee-traces'].map(k => caches.delete(k))).catch(() => {}) : null;
};
/* ---------- Raccourcis ---------- */
/* La séance principale du jour. */
export const wOn = d => X.mainOn(S, d),
  ev = w => M[w.id] && A.evaluate(w, M[w.id].act, ctx),
  bestRef = () => D.best,
  /* Allures du niveau actuel, plutôt que celles du plan en cours : un nouveau plan ne doit pas hériter de l'ancien. */
  basePaces = () => (D.best ? P.paces(P.vdot(D.best.m, D.best.sec)) : D.paces),
  /* Séances à venir absentes de la montre, ou dont elle a une ancienne version. */
  toSend = n => {
    const t = today();
    return S.workouts.filter(w => w.date >= t && w.date <= P.addDays(t, n) && !w.skipped && w.watch !== 'ok' && w.watch !== 'unsure');
  },
  /* Contexte de lecture des plans écrits en texte. */
  readCtx = (start, own) => {
    const b = D.best,
      p = own ? D.paces : basePaces(); // own : séance du plan en cours, donc à ses allures
    return {
      today: today(),
      start: P.monday(start || today()),
      ePace: p ? (p.E[0] + p.E[1]) / 2 : 330,
      paces: p,
      semi: p && b ? P.predict(P.vdot(b.m, b.sec), 21097.5) / 21.0975 : null,
      race: S.plan?.race,
    };
  };
/* Le réglage s'applique tout de suite à l'écran ; le serveur suit. */
export const setPref = async o => {
  Object.assign(S.user.profile, o);
  derive();
  await api('prefs', o);
};
