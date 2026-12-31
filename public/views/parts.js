// Éléments communs à plusieurs pages.
import * as P from '../lib/plan.js';
import { S, D, ctx, M, api, ev, setPref } from '../lib/state.js';
import { h, J, today, short, fTime, act, icon, toast } from '../lib/ui.js';
import { open, quiet } from '../lib/nav.js';
import { KIND, onDay, crossOn, freeRuns, linesOf } from '../lib/context.js';
import { SPORTS } from '../lib/gym.js';
import * as K from '../lib/cross.js';
const { fPace, fKm, diffDays, dow } = P;
export const DELTA = { good: 'gr', warn: 'or', bad: 'rd', none: 'mu' };
export const KC = { E: 'cy', L: 'vi', Q: 'or', C: 'rd' };
export { KIND };
export const when = (t, o = { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) =>
  new Date(t * 1000).toLocaleString('fr-FR', o);
/* Tout ce qui se passe un jour donné : courses prévues, sorties hors plan, renforcement, autres sports.
   key : pour l'ouvrir directement. c : couleur. note : évaluation. ok : fait. */
export function dayItems(d) {
  const t = today(),
    used = new Set([...Object.values(D.G).map(g => g.watch?.id), ...Object.values(M).flatMap(m => (m.act?.sport ? m.ids : []))]),
    run = L => `${fKm(L.reduce((x, r) => x + r.km, 0))}, ${P.fDur(Math.round(L.reduce((x, r) => x + r.sec, 0) / 60) * 60)}`,
    away = S.workouts.filter(w => M[w.id]?.date === d && w.date !== d),
    at = w => (w.at ? (w.at === 'm' ? ', le matin' : ', le soir') : '');
  return [
    ...onDay(S, d).map(w => {
      const e = ev(w);
      return {
        key: w.id,
        t: 'w',
        w,
        c: KC[w.kind],
        title: w.title,
        sub: `${fKm(w.km)}${w.at ? (w.at === 'm' ? ', le matin' : ', le soir') : ''}`,
        off: w.skipped,
        ok: !!e,
        note: e,
        miss: !e && d < t && !w.skipped,
      };
    }),
    ...crossOn(S, d).map(w => {
      const e = ev(w);
      return {
        key: w.id,
        t: 'c',
        w,
        c: KC[w.kind],
        ic: K.SPORT[w.sport].icon,
        title: w.title,
        sub: `${K.sportName(w)}, ${K.size(w)}${w.suite ? ', enchaînée' : at(w)}`,
        off: w.skipped,
        ok: !!e,
        note: e,
        miss: !e && d < t && !w.skipped,
      };
    }),
    ...away.map(w => ({
      key: 'x' + w.id,
      t: 'x',
      w,
      c: KC[w.kind],
      title: w.title,
      sub: `${run(S.runs.filter(r => M[w.id].ids.includes(r.id)))}, prévue le ${short(w.date)}`,
      ok: true,
      note: ev(w),
    })),
    ...S.cross
      .filter(w => M[w.id]?.date === d && w.date !== d)
      .map(w => ({
        key: 'x' + w.id,
        t: 'y',
        w,
        c: KC[w.kind],
        ic: K.SPORT[w.sport].icon,
        title: w.title,
        sub: `${K.sportName(w)}, ${K.actSize(M[w.id].act)}, prévue le ${short(w.date)}`,
        ok: true,
        note: ev(w),
      })),
    // La course d'un triathlon enregistré d'une traite se lit avec lui.
    ...freeRuns(S, D, d)
      .filter(r => !r.of)
      .map(r => ({
        key: r.id,
        t: 'r',
        r,
        c: 'cy',
        title: r.name || 'Sortie libre',
        sub: `${run([r])}, hors plan`,
        ok: true,
      })),
    ...S.gym
      .filter(g => g.date === d)
      .map(g => ({
        key: g.id,
        t: 'g',
        g,
        c: 'ye',
        title: g.title,
        sub: `Renforcement, ${g.min} min`,
        ok: !!D.G[g.id],
        rpe: D.G[g.id]?.rpe,
        miss: !D.G[g.id] && d < t,
      })),
    ...S.others
      .filter(o => o.date === d && !used.has(o.id))
      .map(o => ({
        key: o.id,
        t: 'o',
        o,
        c: o.kind === 'renfo' ? 'ye' : 'sl',
        ic: { velo: 'bike', natation: 'swim', tri: 'flag', renfo: 'gym' }[o.kind],
        title: o.meta?.ht ? 'Home trainer' : SPORTS[o.kind],
        sub: `${P.fDur(Math.round(o.sec / 60) * 60)}${o.km ? `, ${o.kind === 'natation' ? K.actSize({ sport: 'natation', km: o.km }) : fKm(o.km)}` : ''}`,
        ok: true,
      })),
  ];
}
/* État d'un élément, en bout de ligne. */
export const itemEnd = x =>
  x.note
    ? h('b', { class: 'sc n t-' + DELTA[x.note.tone] }, x.note.v)
    : x.ok
      ? h('span.t-gr', { title: 'Fait' }, icon('check'))
      : x.miss
        ? h('span.small.muted', x.t === 'g' || x.t === 'c' ? 'non faite' : 'non courue')
        : x.w?.watch === 'ok'
          ? h('span.wt', { title: `Dans ${S.link?.brand || 'ton calendrier'}` }, icon('watch'))
          : null;
export const itemRow = (x, d, pick) =>
  h(
    'button.it',
    { type: 'button', cls: 'k-' + x.c, onclick: e => (pick ? pick(x) : open(d, e.currentTarget, x.key)) },
    h('i'),
    h('span', h('b', x.off ? h('s', x.title) : x.title), h('small.n', x.ic ? icon(x.ic) : null, x.sub)),
    itemEnd(x),
  );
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

/* Étapes dépliées, chacune avec sa place dans la séance : id commun aux répétitions d'une même étape, n sur of. */
const unroll = L =>
  L.flatMap((s, i) =>
    s.rep
      ? Array.from({ length: s.rep }, (_, n) => s.sets.map((x, j) => ({ s: x, id: `${i}.${j}`, n: n + 1, of: s.rep }))).flat()
      : [{ s, id: String(i) }],
  );
export function profile(w) {
  const U = unroll(w.steps),
    steps = U.map(u => u.s),
    slow = w.sport === 'natation' ? (ctx.css || 125) * 11 : w.sport === 'velo' ? 3600 / (ctx.kmh || 27) : ctx.ePace,
    dur = s => s.s ?? (s.m / 1000) * (s.p ? (s.p[0] + s.p[1]) / 2 : slow),
    tot = steps.reduce((t, s) => t + dur(s), 0),
    T = S.plan?.paces,
    gap = steps.length > 30 ? 1 : 2,
    W = 640 - gap * (steps.length - 1);
  // À vélo la hauteur suit la puissance, dans l'eau l'allure.
  const level = s =>
    w.sport === 'velo'
      ? Math.max(14, Math.min(104, ((s.f ? (s.f[0] + s.f[1]) / 2 : { rec: 50, work: 90 }[s.t] || 60) - 25) * 1.05))
      : s.t === 'rec' && !s.p
        ? 10
        : Math.max(20, Math.min(104, 104 - (((s.p ? (s.p[0] + s.p[1]) / 2 : slow) / ((ctx.css || 125) * 10) - 0.95) / 0.25) * 64));
  const ht = s =>
    w.sport
      ? level(s)
      : s.t === 'rec'
        ? 16
        : s.t !== 'work'
          ? steps.some(x => x.t === 'work')
            ? 34
            : 104
          : !s.p || !T
            ? 92
            : Math.max(50, Math.min(104, 104 - (((s.p[0] + s.p[1]) / 2 - T.R) / (T.E[0] - T.R)) * 60));
  // Un footing d'une traite : chaque kilomètre est marqué.
  const flat = !w.sport && !steps.some(s => s.t === 'work'),
    marks = flat && w.km >= 3 && w.km <= 50 ? Array.from({ length: Math.ceil(w.km) - 1 }, (_, i) => ((i + 1) / w.km) * 640) : [];
  let x = 0;
  const spans = [],
    svg = h(
      'svg.prof',
      {
        cls: 'k-' + KC[w.kind] + ' ' + (steps.some(s => s.t === 'work') ? '' : 'lo'),
        viewBox: '0 0 640 104',
        preserveAspectRatio: 'none',
        role: 'img',
        'aria-label': 'Profil de la séance : ' + linesOf(w, ctx).join(' ; '),
      },
      steps.map(s => {
        const wd = Math.max(1, (dur(s) / tot) * W),
          H = ht(s),
          e = h(s.t === 'work' ? 'rect.wk' : s.t === 'rec' ? 'rect.rc' : 'rect.ez', { x, y: 104 - H, width: wd, height: H });
        spans.push([x, x + wd, H]);
        x += wd + gap;
        return e;
      }),
      marks.map(x => h('rect.km', { x: x - 1, y: 0, width: 2, height: 104 })),
    );
  /* Survol à la souris, ou toucher : l'étape s'éclaire et son allure s'affiche au-dessus. */
  const tip = h('div.pf-t', { role: 'status' }),
    box = h('div.pf', svg, tip),
    bars = [...svg.querySelectorAll('rect:not(.km)')];
  let at = null;
  const row = id => document.querySelectorAll('main .lanes [data-s]').forEach(e => e.classList.toggle('hot', e.dataset.s === id));
  const show = (i, id = U[i]?.id, all) => {
    const key = i == null ? null : i + (all ? '*' : '');
    if (key === at) return;
    at = key;
    box.classList.toggle('on', i != null);
    bars.forEach((b, k) => b.classList.toggle('hot', i != null && (all ? U[k].id === id : k === i)));
    if (box.closest('.hero')) row(i == null ? null : id);
    if (i == null) return;
    const { s, n, of } = U[i],
      t = w.sport ? K.stepText(s, w.sport, ctx) : P.stepText(s),
      soft = !w.sport && !s.p && s.t !== 'rec' && s.t !== 'work' && T,
      [a, b, H] = spans[i],
      R = svg.getBoundingClientRect(),
      side = R.left - box.getBoundingClientRect().left;
    tip.replaceChildren(
      h('b.n', !w.sport && s.p ? `${fPace(s.p[0])}–${fPace(s.p[1])} /km` : soft ? `${fPace(T.E[0])}–${fPace(T.E[1])} /km` : t.target),
      h('span', of ? (all ? `${t.name}, ${of} fois` : `${t.name} ${n} sur ${of}`) : t.name),
      h(
        'span.n',
        [t.qty, s.m && !s.lap ? `environ ${P.fDur(Math.round(dur(s) / 5) * 5)}` : null, s.hr ? `${s.hr[0]}–${s.hr[1]} bpm` : null]
          .filter(Boolean)
          .join(', '),
      ),
    );
    // Centrée sur la barre, sans sortir de la page.
    const W2 = tip.offsetWidth / 2,
      mid = side + ((a + b) / 1280) * R.width,
      half = W2 + 6;
    tip.style.left = Math.max(side + half, Math.min(side + R.width - half, mid)) + 'px';
    tip.style.bottom = `calc(${(H / 104) * 100}% + 8px)`;
  };
  const over = e => {
    const r = svg.getBoundingClientRect(),
      x = ((e.clientX - r.left) / r.width) * 640,
      i = spans.findIndex(p => x <= p[1] + gap / 2);
    show(i < 0 ? spans.length - 1 : i);
  };
  svg.addEventListener('pointermove', e => e.pointerType === 'mouse' && over(e));
  svg.addEventListener('pointerleave', e => e.pointerType === 'mouse' && show(null));
  svg.addEventListener('click', e => {
    over(e);
    if (e.pointerType === 'mouse') return;
    const off = x => {
      if (svg.contains(x.target)) return;
      show(null);
      document.removeEventListener('pointerdown', off);
    };
    document.addEventListener('pointerdown', off);
  });
  box.step = id => show(id == null ? null : U.findIndex(u => u.id === id), id, true);
  return box;
}
export function stepsList(w) {
  const steps = w.steps;
  // Survoler une ligne éclaire les barres qui lui correspondent.
  const lit = id => () => document.querySelector('main .hero .pf')?.step(id);
  const li = (s, id) => {
    const t = w.sport ? K.stepText(s, w.sport, ctx) : P.stepText(s);
    return h(
      'li',
      { 'data-s': id, onmouseenter: lit(id), onmouseleave: lit(null) },
      h('span', t.name),
      h('span.t.q.n', t.qty),
      h('span.muted', ''),
      h('span.t.muted.n', t.target),
    );
  };
  return h(
    'ol.lanes',
    steps.map((s, i) =>
      s.rep
        ? h(
            'li',
            h(
              'div.rep',
              h('b', `Répète ${s.rep} fois`),
              h(
                'ul',
                s.sets.map((x, j) => li(x, `${i}.${j}`)),
              ),
            ),
          )
        : li(s, String(i)),
    ),
  );
}
export const facts = (w, extra) => {
  if (w.sport) {
    const T = K.totals(w, ctx),
      aim = P.flat(w.steps).filter(s => s.t === 'work' && (s.f || s.p)),
      swim = w.sport === 'natation';
    return h(
      'dl.facts.n',
      h('div', h('dt', swim ? 'Distance' : 'Durée'), h('dd', K.size(w))),
      swim
        ? h('div', h('dt', 'Durée'), h('dd', P.fDur(Math.round(w.sec / 60) * 60)))
        : w.ht
          ? null
          : h('div', h('dt', 'Distance'), h('dd', `≈ ${Math.round(w.km)} km`)),
      aim.length ? h('div', h('dt', 'Effort'), h('dd', K.stepText(aim[0], w.sport, ctx).target.split(',')[0])) : null,
      swim ? null : h('div', h('dt', 'Charge'), h('dd', `${T.tss} TSS`)),
      extra,
    );
  }
  const T = P.totals(w.steps, ctx.ePace);
  return h(
    'dl.facts.n',
    h('div', h('dt', 'Distance'), h('dd', fKm(w.km))),
    h('div', h('dt', 'Durée'), h('dd', P.fDur(Math.round(w.sec / 60) * 60))),
    P.flat(w.steps).some(s => s.t === 'work' && s.p) ? h('div', h('dt', 'Allure cible'), h('dd', fPace(T.workPace) + ' /km')) : null,
    extra,
  );
};
/* Envoi vers la liaison en place. ePace donne une allure aux étapes qui n'en ont pas. */
export const push = w => api(S.link.src + '/push', { id: w.id, today: today(), ePace: Math.round(ctx.ePace) });
export function sendBtn(w, cls = '') {
  return S.sends && w.sport !== 'natation' && w.date >= today() && diffDays(today(), w.date) <= 90 && w.watch !== 'unsure'
    ? h(
        'button.btn',
        {
          cls,
          onclick: act(async () => {
            const r = await push(w);
            toast(
              r.routeError
                ? `Séance envoyée, mais pas l’itinéraire. ${r.routeError}`
                : r.route
                  ? 'Séance et itinéraire envoyés dans COROS. L’itinéraire apparaît d’ici quelques minutes.'
                  : S.icu
                    ? 'Envoyée dans ton calendrier Intervals.icu. Il la transmet à ta montre.'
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
      ok: S.icu
        ? 'Dans ton calendrier Intervals.icu. Une montre Huawei reçoit une séance à la fois : la prochaine.'
        : 'Dans ton calendrier COROS.',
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
    { type: 'button', cls: w.date === t ? 'now' : '', 'data-day': w.date, onclick: x => open(w.date, x.currentTarget, w.id) },
    h('span.d', J[dow(w.date)], h('small', short(w.date))),
    h('i', { cls: 'b-' + KC[w.kind] }),
    h(
      'span.k',
      w.skipped ? h('s', w.title) : w.title,
      h('small.muted.n', w.sport ? icon(K.SPORT[w.sport].icon) : null, w.sport ? K.size(w) : fKm(w.km)),
    ),
    e
      ? h('b', { class: 'sc n t-' + DELTA[e.tone] }, e.v)
      : w.date < t && !w.skipped
        ? h('span.small.muted', w.sport ? 'non faite' : 'non courue')
        : w.watch === 'ok'
          ? h('span.wt', { title: `Dans ${S.link?.brand || 'ton calendrier'}` }, icon('watch'))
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
export const saveCrit = async k => {
  await setPref({ crit: k });
};
