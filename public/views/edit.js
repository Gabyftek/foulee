// Construire une séance bloc par bloc : étapes, répétitions, durée ou distance ou bouton Lap, allure ou fréquence cardiaque.
import * as P from '../lib/plan.js';
import * as I from '../lib/import.js';
import * as K from '../lib/cross.js';
import { S, D, ctx, all, api, readCtx } from '../lib/state.js';
import { h, today, toast, act, full, F, ask, icon, seg, cap, toggle } from '../lib/ui.js';
import { quiet, open } from '../lib/nav.js';
import { KIND } from '../lib/context.js';
import { still } from '../lib/motion.js';
import { profile } from './parts.js';
const { fPace, fDur, fKm, fNum } = P;

const TYPES = { warm: 'Échauffement', easy: 'Facile', work: 'Effort', rec: 'Récupération', cool: 'Retour au calme' },
  INNER = { work: 'Effort', rec: 'Récupération', easy: 'Facile' },
  TONE = { warm: 'dim', easy: 'dim', work: 'cy', rec: 'mu', cool: 'dim' };
const mid = p => (p[0] + p[1]) / 2;
const metric = s => (s.w ? 'w' : s.f ? 'watts' : s.hr && (!s.p || s.t !== 'work') ? 'fc' : s.p ? 'allure' : 'libre');

/* ---------- Lecture et écriture des valeurs ---------- */
const dText = m => (m >= 1000 ? fNum(m / 1000, 2) + ' km' : m + ' m');
const dRead = t => {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(km|m)?\s*$/i.exec(t);
  if (!m) return null;
  const v = +m[1].replace(',', '.');
  return Math.round(m[2] ? (m[2].toLowerCase() === 'km' ? v * 1000 : v) : v <= 50 ? v * 1000 : v);
};
const tText = s => {
  const H = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60),
    r = String(s % 60).padStart(2, '0');
  return H ? `${H}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
};
const tRead = t => {
  t = t.trim().toLowerCase().replace(',', '.');
  let m;
  if ((m = /^(\d+):(\d{1,2})(?::(\d{1,2}))?$/.exec(t))) return m[3] ? +m[1] * 3600 + +m[2] * 60 + +m[3] : +m[1] * 60 + +m[2];
  if ((m = /^(\d+)\s*(s|sec|secondes?|")$/.exec(t))) return +m[1];
  if ((m = /^(\d+(?:\.\d+)?)\s*(min|m|')?$/.exec(t))) return Math.round(+m[1] * 60);
  return null;
};
const UNIT = {
  m: {
    text: dText,
    read: dRead,
    min: 20,
    max: 100000,
    step: (v, d) => ((d > 0 ? v < 1000 : v <= 1000) ? 50 : (d > 0 ? v < 5000 : v <= 5000) ? 100 : 500),
  },
  s: {
    text: tText,
    read: tRead,
    min: 5,
    max: 21600,
    step: (v, d) => ((d > 0 ? v < 60 : v <= 60) ? 5 : (d > 0 ? v < 300 : v <= 300) ? 15 : 60),
  },
  pace: { text: fPace, read: tRead, min: 120, max: 899, step: () => 1, mode: 'text' },
  // Natation : s/km dans les données, min:s aux 100 m à l'écran.
  pace100: { text: K.f100, read: t => (v => v && v * 10)(tRead(t)), min: 450, max: 3000, step: () => 10, mode: 'text' },
  pct: {
    text: String,
    read: t => (/^\s*\d+\s*%?\s*$/.test(t) ? parseInt(t) : null),
    min: 30,
    max: 250,
    step: () => 1,
    mode: 'numeric',
  },
  w: { text: String, read: t => (/^\s*\d+\s*w?\s*$/i.test(t) ? parseInt(t) : null), min: 20, max: 2000, step: () => 1, mode: 'numeric' },
  bpm: { text: String, read: t => (/^\s*\d+\s*$/.test(t) ? +t : null), min: 60, max: 230, step: () => 1, mode: 'numeric' },
  reps: { text: String, read: t => (/^\s*\d+\s*$/.test(t) ? +t : null), min: 1, max: 500, step: () => 1, mode: 'numeric' },
  rest: { text: tText, read: tRead, min: 0, max: 900, step: () => 15 },
  kg: {
    text: v => fNum(v, 1),
    read: t => (/^\s*\d+([.,]\d+)?\s*(kg)?\s*$/i.test(t) ? parseFloat(t.replace(',', '.')) : null),
    min: 0,
    max: 500,
    step: v => (v < 20 ? 1 : 2.5),
    mode: 'decimal',
  },
  rep: { text: String, read: t => (/^\s*\d+\s*$/.test(t) ? +t : null), min: 1, max: 20, step: () => 1, mode: 'numeric' },
};
/* Champ avec moins et plus. Un appui long fait défiler la valeur. */
export function stepper(label, unit, value, change, after) {
  const U = UNIT[unit],
    i = h('input.n', { type: 'text', inputmode: U.mode || 'text', value: U.text(value), 'aria-label': label, autocomplete: 'off' });
  let v = value,
    t;
  const set = (x, quiet) => {
    v = Math.max(U.min, Math.min(U.max, x));
    if (!quiet) i.value = U.text(v);
    change(v);
  };
  i.addEventListener('focus', () => i.select());
  i.addEventListener('change', () => {
    const x = U.read(i.value);
    if (x == null) {
      i.value = U.text(v);
      return toast('Valeur non comprise. Exemples : 1:30, 90 s, 800 m, 1,5 km.');
    }
    set(x);
  });
  const nudge = d => {
    const st = U.step(v, d);
    set(d > 0 ? (Math.floor(v / st) + 1) * st : (Math.ceil(v / st) - 1) * st);
  };
  const btn = (d, txt, name) => {
    const stop = () => clearTimeout(t),
      b = h('button', {
        type: 'button',
        'aria-label': `${name} ${label.toLowerCase()}`,
        onpointerdown: e => {
          if (e.button) return;
          nudge(d);
          let ms = 420;
          const go = () => {
            nudge(d);
            ms = Math.max(45, ms * 0.72);
            t = setTimeout(go, ms);
          };
          t = setTimeout(go, ms);
        },
        onpointerup: stop,
        onpointerleave: stop,
        onpointercancel: stop,
        oncontextmenu: e => e.preventDefault(),
        // Au clavier : le clic arrive sans pointeur.
        onclick: e => e.detail === 0 && nudge(d),
      });
    b.append(txt);
    return b;
  };
  const el = h('div.stp', { role: 'group', 'aria-label': label }, btn(-1, '−', 'Diminuer'), i, btn(1, '+', 'Augmenter'));
  el.put = x => {
    v = x;
    i.value = U.text(x);
  };
  return h('div.fld', h('span.lb', label), el, after || null);
}
const chips = (list, pick) =>
  h(
    'div.chips',
    list.map(([l, v]) => h('button.chip', { type: 'button', onclick: () => pick(v) }, l)),
  );

/* Allures du plan, sinon celles du niveau actuel. */
function paceChips() {
  const p = D.paces,
    a = (x, d) => [Math.round(x) - d, Math.round(x) + d];
  return p
    ? [
        ['Facile', p.E.map(Math.round)],
        ['Marathon', a(p.M, 3)],
        S.plan?.race ? ['Course', a(S.plan.race, 2)] : null,
        ['Seuil', a(p.T, 3)],
        ['VMA longue', a(p.I, 2)],
        ['VMA courte', a(p.R, 2)],
      ].filter(Boolean)
    : [];
}
/* Repères de vélo et de natation. */
const powerChips = () => Object.values(K.ZV).map(([l, f]) => [l, f]);
const swimChips = () => (ctx.css ? Object.values(K.ZN).map(([l, k]) => [l, K.swimPace(ctx.css, k)]) : []);
const hrChips = sport => {
  const l = sport === 'velo' ? ctx.lthrV : ctx.lthr,
    r = (a, b) => [Math.round(l * a), Math.round(l * b)];
  return l
    ? [
        ['Facile', P.hrEasy(l)],
        ['Modéré', r(0.88, 0.94)],
        ['Seuil', r(0.95, 1.01)],
        ['VMA', r(0.98, 1.06)],
      ]
    : [];
};
const fresh = (t, sport) => {
  if (sport === 'velo')
    return {
      warm: { t: 'warm', s: 900, p: null, f: [50, 65], hr: null },
      easy: { t: 'easy', s: 3600, p: null, f: [...K.ZV.endurance[1]], hr: null },
      cool: { t: 'cool', s: 600, p: null, f: [...K.ZV.recup[1]], hr: null },
      work: { t: 'work', s: 480, p: null, f: [...K.ZV.seuil[1]], hr: null },
      rec: { t: 'rec', s: 240, p: null, f: [...K.ZV.recup[1]], hr: null },
    }[t];
  if (sport === 'natation') {
    const p = k => (ctx.css ? K.swimPace(ctx.css, K.ZN[k][1]) : null);
    return {
      warm: { t: 'warm', m: 300, p: p('souple'), hr: null },
      easy: { t: 'easy', m: 1000, p: p('endurance'), hr: null },
      cool: { t: 'cool', m: 200, p: p('souple'), hr: null },
      work: { t: 'work', m: 100, p: p('seuil'), hr: null },
      rec: { t: 'rec', s: 20, p: null, hr: null },
    }[t];
  }
  const e = P.hrEasy(ctx.lthr),
    soft = { p: e ? null : [Math.round(ctx.ePace) - 12, Math.round(ctx.ePace) + 12], hr: e },
    I_ = D.paces ? [D.paces.I - 2, D.paces.I + 2] : null;
  return {
    warm: { t: 'warm', m: 3000, ...soft },
    easy: { t: 'easy', m: 5000, ...soft },
    cool: { t: 'cool', m: 2000, ...soft },
    work: { t: 'work', m: 1000, p: I_, hr: null },
    rec: { t: 'rec', s: 90, p: null, hr: null },
  }[t];
};

/* ---------- L'éditeur ---------- */
/* sp : { sport, ht } pour une nouvelle séance de vélo ou de natation. */
export function editForm(w, day, sp = {}) {
  const sport = w ? w.sport : sp.sport,
    say = s => (sport ? K.stepText(s, sport, ctx) : P.stepText(s)),
    tot = L => (sport ? K.totals({ sport, ht, steps: L }, ctx) : P.totals(L, ctx.ePace)),
    named = (L, km) => (sport ? K.autoTitle(L, { sport, ht }, ctx) : I.autoTitle(L, km)),
    fresh_ = t => fresh(t, sport);
  let ht = !!(w ? w.ht : sp.ht),
    suite = !!w?.suite;
  const nw = !w,
    past = !nw && w.date < today(),
    steps = nw ? [fresh_('easy')] : structuredClone(w.steps),
    date = h('input', { type: 'date', value: w?.date || day || today() }),
    title = h('input', { value: w?.title || '', maxlength: 100, 'aria-label': 'Titre de la séance', placeholder: 'Titre de la séance' });
  let kind = w?.kind || 'E',
    at = w?.at || '',
    // Le titre et le type suivent les blocs tant que la personne ne les a pas choisis elle-même.
    autoT = nw || /^\d+ × /.test(w.title) || w.title === 'Footing facile' || (sport && w.title === K.autoTitle(w.steps, w, ctx)),
    autoK = nw,
    openStep = nw ? steps[0] : null,
    dirty = false,
    was = nw ? '' : named(w.steps, w.km);
  const sums = new Map(),
    prev = h('div.ed-p'),
    nums = h('p.n', { 'aria-live': 'polite' }),
    list = h('div.blks'),
    kinds = h('div');
  const guess = () => {
    if (sport) return P.flat(steps).some(s => s.t === 'work') ? 'Q' : tot(steps).sec >= 9000 ? 'L' : 'E';
    const q = P.flat(steps).some(s => s.t === 'work' && (s.p || s.hr || (s.m ?? 999) > 150) && !(s.s && s.s <= 25)),
      T = P.totals(steps, ctx.ePace);
    return T.km >= 18 ? 'L' : q ? 'Q' : 'E';
  };
  const drawKind = () =>
    kinds.replaceChildren(
      seg('Type de séance', { E: KIND.E, Q: KIND.Q, L: 'Longue', C: KIND.C }, kind, k => {
        kind = k;
        autoK = false;
        dirty = true;
      }),
    );
  /* Après chaque changement : aperçu, totaux, titre et résumés. */
  const touch = (first = false) => {
    if (!first) dirty = true;
    const T = tot(steps),
      lap = P.flat(steps).some(s => s.lap);
    if (autoK && guess() !== kind) {
      kind = guess();
      drawKind();
    }
    if (autoT) {
      const t = named(steps, T.km);
      if (t !== was || nw) title.value = t;
      was = t;
    }
    prev.replaceChildren(steps.length ? profile({ steps, kind, sport, ht }) : h('div.prof'));
    if (sport)
      nums.replaceChildren(
        h('b', `${lap ? '≈ ' : ''}${K.size({ sport, km: T.km, sec: T.sec })}`),
        h('span', sport === 'velo' ? (ht ? '' : `≈ ${Math.round(T.km)} km`) : fDur(Math.round(T.sec / 60) * 60)),
        T.workSec
          ? h('span', sport === 'velo' ? `${fDur(Math.round(T.workSec / 60) * 60)} d’effort, ${T.tss} TSS` : `${fNum(T.workM)} m d’effort`)
          : '',
      );
    else
      nums.replaceChildren(
        h('b', `${lap ? '≈ ' : ''}${fKm(T.km)}`),
        h('span', fDur(Math.round(T.sec / 60) * 60)),
        T.workKm && P.flat(steps).some(s => s.t === 'work' && s.p) ? h('span', `${fKm(T.workKm)} d’effort à ${fPace(T.workPace)}`) : '',
      );
    sums.forEach((e, s) => e.replaceChildren(...line(s)));
    if (!first) fill();
  };
  const line = s => {
    if (s.rep) return [h('b', `${s.rep} ×`), h('small', s.sets.map(x => say(x).qty).join(' + '))];
    const t = say(s);
    return [h('b', TYPES[s.t]), h('small.n', `${s.lap ? 'Jusqu’au bouton Lap' : s.m ? dText(s.m) : fDur(s.s)}, ${t.target}`)];
  };
  const body = (s, group) => {
    const box = h('div.blk-b');
    const draw = () => {
      const m = metric(s),
        end = s.lap ? 'lap' : s.m ? 'm' : 's';
      box.replaceChildren(
        h(
          'div.chips',
          { role: 'group', 'aria-label': 'Type d’étape' },
          Object.entries(group ? INNER : TYPES).map(([k, l]) =>
            h(
              'button.chip',
              {
                type: 'button',
                'aria-pressed': String(s.t === k),
                onclick: () => {
                  s.t = k;
                  if (k === 'rec') s.p = s.hr = null;
                  if (sport === 'velo') (delete s.w, (s.f = [...(fresh_(k)?.f || K.ZV.endurance[1])]));
                  draw();
                  touch();
                },
              },
              l,
            ),
          ),
        ),
        h(
          'div.fld',
          h('span.lb', 'Fin de l’étape'),
          seg('Fin de l’étape', { m: 'Distance', s: 'Durée', lap: 'Bouton Lap' }, end, k => {
            const pace = s.p ? mid(s.p) : sport === 'velo' ? 3600 / ctx.kmh : sport ? (ctx.css || 125) * 11 : ctx.ePace;
            if (k === 'lap') s.lap = true;
            else {
              delete s.lap;
              if (k === 'm' && !s.m) {
                s.m = Math.max(100, Math.round(((s.s / pace) * 1000) / 100) * 100);
                delete s.s;
              }
              if (k === 's' && !s.s) {
                s.s = Math.max(10, Math.round(((s.m / 1000) * pace) / 10) * 10);
                delete s.m;
              }
            }
            draw();
            touch();
          }),
        ),
        s.lap
          ? h(
              'p.small.muted',
              'La montre attend que tu appuies sur Lap pour passer à la suite. L’estimation sert seulement au total de la séance.',
            )
          : '',
        stepper(s.lap ? 'Estimation' : s.m ? 'Distance' : 'Durée', s.m ? 'm' : 's', s.m ?? s.s, v => {
          s.m ? (s.m = v) : (s.s = v);
          touch();
        }),
        s.lap
          ? ''
          : chips(
              s.m
                ? (sport === 'natation'
                    ? [50, 100, 200, 300, 400, 800]
                    : s.t === 'work'
                      ? [200, 400, 600, 800, 1000, 1200, 2000, 3000]
                      : [1000, 2000, 3000, 5000, 8000, 10000]
                  ).map(v => [dText(v), v])
                : (sport === 'velo' && s.t !== 'rec'
                    ? s.t === 'work'
                      ? [30, 180, 300, 480, 600, 900, 1200]
                      : [600, 900, 1800, 3600, 5400, 7200, 10800]
                    : sport === 'natation'
                      ? [10, 15, 20, 30, 45, 60]
                      : s.t === 'work'
                        ? [30, 60, 120, 180, 300, 600]
                        : [30, 60, 75, 90, 120, 180, 600, 900]
                  ).map(v => [v < 60 ? v + ' s' : v % 60 ? tText(v) : v / 60 + ' min', v]),
              v => {
                s.m ? (s.m = v) : (s.s = v);
                draw();
                touch();
              },
            ),
        h(
          'div.fld',
          h('span.lb', 'Cible'),
          seg(
            'Cible',
            sport === 'velo'
              ? { libre: 'Aucune', w: 'Watts', watts: '% FTP', fc: 'FC' }
              : sport
                ? { libre: 'Aucune', allure: 'Allure' }
                : { libre: 'Aucune', allure: 'Allure', fc: 'FC' },
            m,
            k => {
              const had = K.wattsOf(s, { ftp: ctx.ftp });
              if (sport) {
                delete s.f;
                delete s.w;
              }
              if (k === 'w') {
                s.hr = null;
                Object.assign(s, K.exact(had || K.watts(fresh_(s.t).f, ctx.ftp || 200), ctx.ftp));
              }
              if (k === 'watts') {
                s.hr = null;
                s.f = [...fresh_(s.t).f];
              }
              if (k === 'libre') s.p = s.hr = null;
              if (k === 'allure') {
                s.hr = null;
                const c = sport ? swimChips() : paceChips();
                s.p ||= sport
                  ? [...(c.length ? c[s.t === 'work' ? 2 : 1][1] : [1235, 1265])]
                  : c.length
                    ? [...c[s.t === 'work' ? c.length - 2 : 0][1]]
                    : [Math.round(ctx.ePace) - 12, Math.round(ctx.ePace) + 12];
              }
              if (k === 'fc') {
                s.p = null;
                s.hr ||= hrChips(sport)[s.t === 'work' ? 2 : 0]?.[1] || [130, 150];
              }
              draw();
              touch();
            },
          ),
        ),
        m === 'w'
          ? range('w', s.w, ['Au moins (W)', 'Au plus (W)'], ctx.ftp ? powerChips().map(([l, f]) => [l, K.watts(f, ctx.ftp)]) : [], 'watts')
          : '',
        m === 'w'
          ? h('p.small.muted.n', 'Watts exacts : mets la même valeur deux fois pour une cible fixe. Ils ne changent pas avec ta FTP.')
          : '',
        m === 'watts' ? range('pct', s.f, ['Au moins (% FTP)', 'Au plus (% FTP)'], powerChips(), '% de la FTP') : '',
        m === 'watts'
          ? h(
              'p.small.muted.n',
              ctx.ftp
                ? `Soit ${K.watts(s.f, ctx.ftp).join(' à ')} W pour une FTP de ${ctx.ftp} W.`
                : 'Règle ta FTP dans les réglages pour voir les watts.',
            )
          : '',
        m === 'allure'
          ? range(
              sport ? 'pace100' : 'pace',
              s.p,
              ['Au plus vite', 'Au plus lent'],
              sport ? swimChips() : paceChips(),
              sport ? 'min:s aux 100 m' : '/km',
            )
          : '',
        m === 'fc' ? range('bpm', s.hr, ['Au plus bas', 'Au plus haut'], hrChips(sport), 'bpm') : '',
        !sport && s.t === 'work' && s.p
          ? h(
              'p.small.muted.n',
              s.m
                ? `Soit ${fDur(Math.round((s.m / 1000) * mid(s.p)))} par effort.`
                : `Soit environ ${dText(Math.round(((s.s / mid(s.p)) * 1000) / 10) * 10)}.`,
            )
          : '',
      );
    };
    /* Deux bornes : l'une pousse l'autre si elles se croisent. */
    const range = (unit, v, names, list_, u) => {
      const e = names.map((n, i) =>
        stepper(n, unit, v[i], x => {
          v[i] = x;
          if (v[0] > v[1]) {
            v[1 - i] = x;
            e[1 - i].querySelector('.stp').put(x);
          }
          if (s.w) s.f = K.exact(s.w, ctx.ftp).f;
          touch();
        }),
      );
      return h(
        'div.stack',
        h('div.two', e),
        list_.length
          ? chips(
              list_.map(([l, x]) => [`${l} ${unit === 'pace' ? fPace(mid(x)) : unit === 'pace100' ? K.f100(mid(x)) : x.join('–')}`, x]),
              x => {
                [v[0], v[1]] = x;
                if (s.w) s.f = K.exact(s.w, ctx.ftp).f;
                draw();
                touch();
              },
            )
          : h('p.small.muted', `En ${u}.`),
      );
    };
    draw();
    return box;
  };
  const swapTo = fn => {
    // Les blocs glissent jusqu'à leur nouvelle place.
    const at = new Map([...list.querySelectorAll('.blk')].map(e => [e.dataset.k, e.getBoundingClientRect().top]));
    fn();
    draw();
    if (still()) return;
    list.querySelectorAll('.blk').forEach(e => {
      const y = at.get(e.dataset.k);
      if (y == null)
        return e.animate(
          [
            { opacity: 0, transform: 'scale(.94)' },
            { opacity: 1, transform: 'none' },
          ],
          { duration: 240, easing: 'cubic-bezier(.2,.8,.2,1)' },
        );
      const d = y - e.getBoundingClientRect().top;
      if (Math.abs(d) > 2)
        e.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' });
    });
  };
  const keys = new WeakMap();
  let seq = 0;
  const key = s => keys.get(s) || (keys.set(s, 'b' + ++seq), 'b' + seq);
  const block = (L, s, group) => {
    const i = L.indexOf(s),
      on = openStep === s,
      sum = h('span.blk-s'),
      tool = (ic, name, fn, off) =>
        h('button.ib.sm', { type: 'button', 'aria-label': name, title: name, disabled: off, onclick: fn }, icon(ic));
    sums.set(s, sum);
    const shift = d => swapTo(() => (L.splice(i, 1), L.splice(i + d, 0, s), touch()));
    const card = h(
      'div.blk',
      { cls: (s.rep ? 'grp ' : 'k-' + TONE[s.t]) + (on ? ' on' : ''), 'data-k': key(s) },
      h(
        'div.blk-h',
        h('button.hdl', { type: 'button', 'aria-label': 'Glisser pour déplacer', tabindex: -1 }, icon('drag')),
        h(
          'button.blk-t',
          {
            type: 'button',
            'aria-expanded': String(on),
            onclick: () => {
              openStep = on ? null : s;
              draw();
              if (!on) list.querySelector('.blk.on')?.scrollIntoView({ block: 'nearest', behavior: still() ? 'auto' : 'smooth' });
            },
          },
          sum,
          icon(on ? 'check' : 'tune'),
        ),
      ),
      s.rep
        ? h(
            'div.blk-g',
            stepper('Répétitions', 'rep', s.rep, v => {
              s.rep = v;
              touch();
            }),
            h(
              'div.blks',
              s.sets.map(x => block(s.sets, x, true)),
            ),
            h(
              'button.link',
              {
                type: 'button',
                disabled: s.sets.length >= 6,
                onclick: () =>
                  swapTo(() => {
                    const x = fresh_(s.sets.at(-1)?.t === 'work' ? 'rec' : 'work');
                    s.sets.push(x);
                    openStep = x;
                    touch();
                  }),
              },
              '+ Ajouter une étape à répéter',
            ),
          )
        : null,
      on && !s.rep ? body(s, group) : null,
      on
        ? h(
            'div.blk-f',
            tool('up1', 'Monter', () => shift(-1), i === 0),
            tool('down1', 'Descendre', () => shift(1), i === L.length - 1),
            tool(
              'copy',
              'Dupliquer',
              () =>
                swapTo(() => {
                  const c = structuredClone(s);
                  L.splice(i + 1, 0, c);
                  openStep = c;
                  touch();
                }),
              L.length >= (group ? 6 : 20),
            ),
            tool(
              'trash',
              'Supprimer',
              () =>
                swapTo(() => {
                  L.splice(i, 1);
                  if (group && !L.length)
                    steps.splice(
                      steps.findIndex(x => x.sets === L),
                      1,
                    );
                  openStep = null;
                  touch();
                }),
              false,
            ),
          )
        : null,
    );
    drag(card, L, s);
    return card;
  };
  /* Déplacer un bloc par sa poignée. */
  const drag = (card, L, s) => {
    const hd = card.querySelector('.hdl');
    let y0 = null,
      moved = 0;
    hd.addEventListener('pointerdown', e => {
      if (e.button) return;
      e.preventDefault();
      y0 = e.clientY;
      moved = 0;
      hd.setPointerCapture(e.pointerId);
      card.classList.add('lift');
      navigator.vibrate?.(12);
    });
    hd.addEventListener('pointermove', e => {
      if (y0 == null) return;
      const dy = e.clientY - y0,
        prevE = card.previousElementSibling,
        nextE = card.nextElementSibling;
      card.style.transform = `translateY(${dy}px)`;
      const hop = (o, up) => {
        const a = card.offsetTop;
        up ? o.before(card) : o.after(card);
        y0 += card.offsetTop - a;
        const i = L.indexOf(s);
        L.splice(i, 1);
        L.splice(i + (up ? -1 : 1), 0, s);
        moved++;
        card.style.transform = `translateY(${e.clientY - y0}px)`;
        hd.setPointerCapture(e.pointerId);
      };
      if (prevE && dy < -prevE.offsetHeight / 2) hop(prevE, true);
      else if (nextE && dy > nextE.offsetHeight / 2) hop(nextE, false);
    });
    const end = () => {
      if (y0 == null) return;
      y0 = null;
      card.classList.remove('lift');
      card.style.transform = '';
      if (moved) {
        touch();
        draw();
      }
    };
    hd.addEventListener('pointerup', end);
    hd.addEventListener('pointercancel', end);
  };
  const draw = () => {
    sums.clear();
    list.replaceChildren(...(steps.length ? steps.map(s => block(steps, s)) : [h('p.empty', 'Aucun bloc. Ajoute le premier ci-dessous.')]));
    sums.forEach((e, s) => e.replaceChildren(...line(s)));
  };
  const add = t => {
    if (steps.length >= 20) return toast('Vingt blocs au plus. Regroupe les efforts dans une répétition.');
    swapTo(() => {
      const s = t === 'rep' ? { rep: sport === 'velo' ? 4 : 6, sets: [fresh_('work'), fresh_('rec')] } : fresh_(t),
        cool = steps.length && steps.at(-1).t === 'cool' ? steps.length - 1 : steps.length;
      steps.splice(t === 'warm' ? 0 : t === 'cool' ? steps.length : cool, 0, s);
      openStep = s.rep ? s.sets[0] : s;
      touch();
    });
    list.querySelector('.blk.on')?.scrollIntoView({ block: 'center', behavior: still() ? 'auto' : 'smooth' });
  };
  const store = async (x, msg) => {
    const same = (nw || x.date !== w.date) && all().find(y => y.date === x.date && y.id !== w?.id && !y.skipped);
    await api(nw ? 'workouts' : 'workouts/save', { workout: x });
    dirty = false;
    d.close();
    if (location.hash.startsWith('#seance/') && !location.hash.endsWith(x.date)) open(x.date);
    await quiet();
    toast(same ? `${msg.split('.')[0]}, en plus de « ${same.title} ».` : msg);
  };
  const saveAll = act(async () => {
    document.activeElement?.blur?.();
    // Un texte tout juste tapé est pris en compte avant d'enregistrer.
    if (understood.isConnected && txt.closest('details').open && txt.value.trim() && txt.value !== I.toText(steps, sport)) {
      clearTimeout(tw);
      read();
      if (understood.classList.contains('t-or')) throw new Error(understood.textContent);
    }
    if (!steps.length) throw new Error('Ajoute au moins un bloc.');
    if (!date.value) throw new Error('Choisis une date.');
    const T = tot(steps);
    await store(
      {
        ...(w || { why: 'Séance ajoutée par toi.' }),
        kind,
        title: title.value.trim() || named(steps, T.km),
        date: date.value,
        at: at || undefined,
        steps,
        km: Math.max(0.1, +T.km.toFixed(sport === 'natation' ? 2 : 1)),
        sec: Math.round(T.sec),
        skipped: false,
        sport,
        ht,
        suite,
      },
      nw ? 'Séance ajoutée.' : w.watch === 'ok' ? 'Séance modifiée. Renvoie-la vers la montre.' : 'Séance modifiée.',
    );
  });
  /* Le texte et les blocs montrent la même séance : ce qu'on écrit remplace les blocs dès que tout est compris. */
  const understood = h('p.small', { 'aria-live': 'polite' }),
    txt = h('textarea', {
      rows: 5,
      'aria-label': 'Séance en texte',
      placeholder:
        sport === 'velo'
          ? '15 min échauffement\n4 x 8 min à 95-100 % récup 4 min\n10 min retour au calme'
          : sport
            ? '400 m échauffement\n8 x 100 m à 1:45 récup 15 s\n200 m retour au calme'
            : 'échauffement lap\n6 x 800 m à 3:15 récup 75 s\n2 km retour au calme',
    });
  let tw;
  const read = () => {
    const t = txt.value.trim();
    if (!t) return understood.replaceChildren('');
    const r = I.parseSession(t, { ...readCtx(null, true), sport }),
      n = r.steps.length;
    understood.className = 'small ' + (r.bad.length || !n ? 't-or' : 't-gr');
    if (r.bad.length || !n)
      return understood.replaceChildren(
        r.bad.length ? `Pas compris : « ${r.bad[0]} »` : 'Écris au moins une étape, par exemple « 8 km facile ».',
      );
    if (n > 20) return understood.replaceChildren('Vingt étapes au plus. Regroupe-les dans une répétition.');
    understood.replaceChildren(`Compris : ${n} étape${n > 1 ? 's' : ''}.${r.notes.length ? ' ' + cap(r.notes[0]) + '.' : ''}`);
    swapTo(() => {
      steps.splice(0, steps.length, ...r.steps);
      openStep = null;
      touch();
    });
  };
  const fill = () => {
    if (document.activeElement === txt) return;
    txt.value = I.toText(steps, sport);
    understood.replaceChildren('');
  };
  txt.addEventListener('input', () => {
    clearTimeout(tw);
    tw = setTimeout(read, 450);
  });
  title.addEventListener('input', () => {
    autoT = false;
    dirty = true;
  });
  date.addEventListener('change', () => (dirty = true));
  const d = full(nw ? (sport ? (ht ? 'Home trainer' : sport === 'velo' ? 'Vélo' : 'Natation') : 'Nouvelle séance') : 'Modifier la séance', {
    dirty: () => dirty,
    action: h('button.btn.main', { type: 'button', onclick: saveAll }, nw ? 'Ajouter' : 'Enregistrer'),
    top: [prev, nums],
    body: [
      F('Titre', title),
      h(
        'div.stack',
        F('Date', date),
        kinds,
        h(
          'div.fld',
          h('span.lb', 'Moment'),
          seg('Moment de la journée', { '': 'Peu importe', m: 'Matin', s: 'Soir' }, at, k => {
            at = k;
            dirty = true;
          }),
        ),
        sport === 'velo'
          ? toggle('Sur home trainer', ht, v => {
              ht = v;
              touch();
            })
          : null,
        toggle(
          'Enchaînée',
          suite,
          v => {
            suite = v;
            dirty = true;
          },
          'Juste après la séance précédente du jour, comme en triathlon',
        ),
      ),
      h(
        'details.more.txt',
        { ontoggle: e => e.target.open && document.activeElement !== txt && fill() },
        h('summary', 'Écrire la séance en texte'),
        h(
          'div.stack.top',
          txt,
          understood,
          h(
            'p.small.muted',
            'Une étape par ligne. « lap » termine l’étape au bouton Lap. ' +
              (sport === 'velo'
                ? 'Cibles en % de la FTP ou en watts.'
                : sport
                  ? 'Allures en min:s aux 100 m.'
                  : 'Allures en min:s par km.'),
          ),
        ),
      ),
      h('h3', 'Déroulé'),
      list,
      h(
        'div.adds',
        [
          ['rep', 'Intervalles'],
          ['work', 'Effort'],
          ['warm', 'Échauffement'],
          ['easy', 'Facile'],
          ['rec', 'Récupération'],
          ['cool', 'Retour au calme'],
        ].map(([k, l]) => h('button.btn', { type: 'button', onclick: () => add(k) }, icon('plus'), l)),
      ),
      nw
        ? null
        : h(
            'div.row.top',
            w.kind !== 'C' && !/allégé/.test(w.title) && !past
              ? h(
                  'button.btn',
                  { type: 'button', onclick: act(() => store(sport ? K.lighten(w, ctx) : P.lighten(w, ctx.ePace), 'Séance allégée.')) },
                  'Alléger',
                )
              : null,
            h(
              'button.btn',
              {
                type: 'button',
                onclick: act(() => store({ ...w, skipped: !w.skipped }, w.skipped ? 'Séance rétablie.' : 'Séance remplacée par un repos.')),
              },
              w.skipped ? 'Rétablir' : 'Mettre au repos',
            ),
            h(
              'button.btn.danger',
              {
                type: 'button',
                onclick: () =>
                  ask('Supprimer cette séance', `« ${w.title} » disparaîtra de ton plan.`, 'Supprimer', async () => {
                    await api('workouts/delete', { id: w.id });
                    dirty = false;
                    d.close();
                    await quiet();
                    toast('Séance supprimée.', {
                      label: 'Annuler',
                      fn: async () => {
                        try {
                          await api('workouts', { workout: w });
                          await quiet();
                        } catch (e) {
                          toast(e.message);
                        }
                      },
                    });
                  }),
              },
              'Supprimer',
            ),
          ),
    ],
  });
  drawKind();
  draw();
  touch(true);
}
