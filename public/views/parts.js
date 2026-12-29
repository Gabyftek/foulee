// Éléments communs à plusieurs pages.
import * as P from '../lib/plan.js';
import { S, ctx, M, api, ev, setPref } from '../lib/state.js';
import { h, J, today, short, fTime, act, icon, toast } from '../lib/ui.js';
import { open, quiet } from '../lib/nav.js';
import { KIND } from '../lib/context.js';
const { fPace, fKm, diffDays, dow } = P;
export const DELTA = { good: 'gr', warn: 'or', bad: 'rd', none: 'mu' };
export const KC = { E: 'cy', L: 'vi', Q: 'or', C: 'rd' };
export { KIND };
export const when = (t, o = { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) =>
  new Date(t * 1000).toLocaleString('fr-FR', o);
/* Un premier enfant { head } se place à droite du titre. */
export const panel = (title, sub, cls, ...kids) =>
  h(
    'section.panel',
    { cls: cls || '' },
    title ? h('header.ph', h('div', h('h2', title), sub ? h('p', sub) : null), kids[0]?.head || null) : null,
    kids.map(k => (k?.head ? null : k)),
  );
export const tile = (label, value, sub, tone) =>
  h('div.tile', h('span.lb', label), h('b.n', value), sub ? h('span', { class: 'pill ' + (DELTA[tone] || 'mu') }, sub) : null);

export function profile(w) {
  const steps = P.flat(w.steps),
    dur = s => s.s ?? (s.m / 1000) * (s.p ? (s.p[0] + s.p[1]) / 2 : ctx.ePace),
    tot = steps.reduce((t, s) => t + dur(s), 0),
    T = S.plan?.paces,
    gap = steps.length > 30 ? 1 : 2,
    W = 640 - gap * (steps.length - 1);
  const ht = s =>
    s.t === 'rec'
      ? 16
      : s.t !== 'work'
        ? steps.some(x => x.t === 'work')
          ? 34
          : 104
        : !s.p || !T
          ? 92
          : Math.max(50, Math.min(104, 104 - (((s.p[0] + s.p[1]) / 2 - T.R) / (T.E[0] - T.R)) * 60));
  let x = 0;
  return h(
    'svg.prof',
    {
      cls: steps.some(s => s.t === 'work') ? '' : 'lo',
      viewBox: '0 0 640 104',
      preserveAspectRatio: 'none',
      role: 'img',
      'aria-label': 'Profil de la séance : ' + P.stepLines(w.steps).join(' ; '),
    },
    steps.map(s => {
      const wd = Math.max(1, (dur(s) / tot) * W),
        H = ht(s),
        e = h(s.t === 'work' ? 'rect.wk' : s.t === 'rec' ? 'rect.rc' : 'rect.ez', { x, y: 104 - H, width: wd, height: H });
      x += wd + gap;
      return e;
    }),
  );
}
export function stepsList(steps) {
  const li = s => {
    const t = P.stepText(s);
    return h('li', h('span', t.name), h('span.t.q.n', t.qty), h('span.muted', ''), h('span.t.muted.n', t.target));
  };
  return h(
    'ol.lanes',
    steps.map(s => (s.rep ? h('li', h('div.rep', h('b', `Répète ${s.rep} fois`), h('ul', s.sets.map(li)))) : li(s))),
  );
}
export const facts = (w, extra) => {
  const T = P.totals(w.steps, ctx.ePace);
  return h(
    'dl.facts.n',
    h('div', h('dt', 'Distance'), h('dd', fKm(w.km))),
    h('div', h('dt', 'Durée'), h('dd', P.fDur(Math.round(w.sec / 60) * 60))),
    P.flat(w.steps).some(s => s.t === 'work' && s.p) ? h('div', h('dt', 'Allure cible'), h('dd', fPace(T.workPace) + ' /km')) : null,
    extra,
  );
};
export function sendBtn(w, cls = '') {
  return S.coros && w.date >= today() && diffDays(today(), w.date) <= 90 && w.watch !== 'unsure'
    ? h(
        'button.btn',
        {
          cls,
          onclick: act(async () => {
            const r = await api('coros/push', { id: w.id, today: today() });
            toast(
              r.routeError
                ? `Séance envoyée, mais pas l’itinéraire. ${r.routeError}`
                : r.route
                  ? 'Séance et itinéraire envoyés dans COROS. L’itinéraire apparaît d’ici quelques minutes.'
                  : 'Envoyée dans ton calendrier COROS. Synchronise la montre pour la voir.',
            );
            await quiet();
          }, 'Envoi…'),
        },
        icon('watch'),
        { ok: 'Renvoyer sur la montre', stale: 'Mettre à jour sur la montre', other: 'Remplacer sur la montre' }[w.watch] ||
          'Envoyer sur la montre',
      )
    : null;
}
export function watchNote(w) {
  if (!w.watch) return null;
  if (w.watch === 'unsure')
    return h(
      'p.small',
      "Envoi non confirmé : vérifie dans l'app COROS si la séance y est. ",
      h(
        'button.link',
        {
          onclick: act(async () => {
            await api('coros/forget', { id: w.id });
            await quiet();
          }),
        },
        "Oublier l'envoi",
      ),
    );
  return h(
    'p.small.muted',
    {
      ok: 'Dans ton calendrier COROS.',
      stale: "Modifiée depuis le dernier envoi : la montre a encore l'ancienne version.",
      other: 'Une autre séance occupe ce jour dans COROS. Elle sera remplacée, sans doublon.',
    }[w.watch],
  );
}
export const runFacts = a =>
  h(
    'table.n',
    h(
      'tbody',
      [
        ['Distance', fKm(a.km)],
        ['Durée', fTime(a.sec)],
        ['Allure réelle', fPace(a.pace) + ' /km'],
        a.adjusted && ['Allure en équivalent plat', fPace(a.gap) + ' /km'],
        a.up || a.down ? ['Dénivelé', `+${a.up} m / −${a.down} m`] : null,
        a.hr && ['Fréquence cardiaque', a.hr + ' bpm' + (a.hrmax ? `, max ${a.hrmax}` : '')],
        ...(a.rows || []),
      ]
        .filter(Boolean)
        .map(r => h('tr', h('th', { scope: 'row' }, r[0]), h('td', r[1]))),
    ),
  );
export function dayRow(w) {
  const e = ev(w),
    t = today();
  return h(
    'button.day',
    { type: 'button', cls: w.date === t ? 'now' : '', 'data-day': w.date, onclick: x => open(w.date, x.currentTarget) },
    h('span.d', J[dow(w.date)], h('small', short(w.date))),
    h('i', { cls: 'b-' + KC[w.kind] }),
    h('span.k', w.skipped ? h('s', w.title) : w.title, h('small.muted.n', fKm(w.km))),
    e
      ? h('span', { class: 'pill n ' + DELTA[e.tone] }, e.v)
      : w.date < t && !w.skipped
        ? h('span.pill.mu', 'non courue')
        : w.watch === 'ok'
          ? h('span.wt', { title: 'Dans COROS' }, icon('watch'))
          : null,
  );
}
/* Commentaire de Claude, ou de quoi l'obtenir. */
export const claudeText = c =>
  h(
    'div.stack.cl',
    h('p.cl-r', c.body.resume),
    c.body.texte
      .split(/\n+/)
      .filter(Boolean)
      .map(t => h('p', t)),
    c.body.conseil ? h('p.cl-c', h('b', 'Pour la suite'), ' ', c.body.conseil) : null,
  );
export const linked = () => S.claude.links.length > 0;
/* Ouvre Claude avec la demande déjà écrite. Elle est aussi copiée, au cas où Claude s'ouvrirait sans elle. */
export async function openClaude(prompt) {
  await navigator.clipboard?.writeText(prompt).catch(() => {});
  window.open('https://claude.ai/new?q=' + encodeURIComponent(prompt), '_blank', 'noopener');
  toast('Demande copiée. Si Claude s’ouvre sans texte, colle-la.');
}
export const askPrompt =
  'Avec le connecteur Foulée, commente mes séances qui ne le sont pas encore, puis écris le bilan de la semaine s’il manque.';
export const saveCrit = async k => {
  await setPref({ crit: k });
};
