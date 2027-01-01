// Ajouter un plan : modèle prêt, import, ou construction sur mesure.
import * as P from '../lib/plan.js';
import * as A from '../lib/analysis.js';
import * as I from '../lib/import.js';
import * as T from '../lib/plantools.js';
import { S, ctx, api, load, bestRef, basePaces, readCtx, as } from '../lib/state.js';
import { h, J, today, short, fDate, fTime, pTime, cap, toast, act, icon, sheet, F, opt } from '../lib/ui.js';
import { go, quiet } from '../lib/nav.js';
import * as X from '../lib/context.js';
import { hours, rides } from '../lib/cross.js';
import { multiForm } from './crossplan.js';
import { asked, waitLine } from './chat.js';
import { linked, openClaude, panel } from './parts.js';
const { fPace, addDays, monday, diffDays } = P;
const DIST = { 5000: '5 km', 10000: '10 km', 15000: '15 km', 21097.5: 'Semi-marathon', 42195: 'Marathon' };
const pl = (n, s) => `${n} ${s}${n > 1 ? 's' : ''}`;
const recent = () =>
  A.weekly(S.runs, today(), 5)
    .slice(0, 4)
    .reduce((x, w) => x + w.km, 0) / 4;
const level = () => {
  const b = bestRef();
  return b ? P.vdot(b.m, b.sec) : null;
};
const others = () => (S.plan ? h('p.small.muted', `« ${S.plan.name} » restera disponible dans tes plans.`) : null);
export const bars = (wk, old) => {
  // Un plan multisport se lit en heures.
  const by = wk.some(w => w.h) ? 'h' : 'km',
    mx = Math.max(...wk.map(w => w[by]), ...(old || []).map(w => w[by] || 0), 1);
  return h(
    'div.hbs',
    wk.map((w, i) => {
      const o = old?.[i]?.[by];
      return h(
        'div.hb.n.small',
        h('span', short(w.monday)),
        h(
          'span.tr',
          o > w[by] ? h('i.was', { w: (o / mx) * 100 + '%' }) : null,
          h('i', { w: (w[by] / mx) * 100 + '%', title: w.phase || null }),
        ),
        h('span', by === 'h' ? hours(w.h * 3600) : w.km + ' km'),
      );
    }),
  );
};
const loadNote = km => {
  const r = recent();
  return r > 10 && km > r * 1.4
    ? h(
        'p.small.t-or',
        `Le pic est à ${km} km par semaine, pour ${Math.round(r)} km courus en moyenne ces quatre dernières semaines. Plafonne le volume si tu n’y es pas habitué.`,
      )
    : null;
};
export async function done(d, body, msg) {
  await api('plans', body);
  d.close();
  await load();
  go('plan', { fold: true });
  toast(msg);
}

export function addPlan() {
  const way = (ic, t, s, fn) =>
    h(
      'button.pick.big',
      {
        type: 'button',
        onclick: () => {
          d.close();
          fn();
        },
      },
      icon(ic),
      h('div', h('b', t), h('span.small.muted', s)),
      icon('r'),
    );
  const d = sheet(
    'Ajouter un plan',
    h(
      'div.stack',
      as && !S.claude.coach
        ? null
        : way('talk', 'Créer avec Claude', 'Explique ton objectif et tes contraintes, il écrit le plan séance par séance', () =>
            claudeForm(),
          ),
      way('flag', 'Choisir un plan prêt', 'Semi en 12 semaines, 5 km, 10 km, marathon', models),
      way('up', 'Importer un plan', 'Fichier, texte collé, tableur ou plan écrit par une IA', () => importForm()),
      way('tune', 'En construire un', 'À partir de ton objectif, de ton chrono et de ton volume', () => planForm()),
      way('bike', 'Vélo ou triathlon', 'Cyclosportive, triathlon S à XL, home trainer, en heures par semaine', () => multiForm()),
      others(),
    ),
  );
}

/* ---------- Avec Claude ---------- */
export function claudeForm() {
  const t = today(),
    b = bestRef(),
    goal = opt('goal', Object.fromEntries(Object.entries(P.GOALS).map(([k, v]) => [k, v.label]))),
    date = h('input', { type: 'date', min: addDays(t, 10) }),
    name = h('input', { maxlength: 60, placeholder: 'Semi de Lyon' }),
    tgt = h('input', { inputmode: 'text', placeholder: '1:45:00' }),
    days = opt('days', { 2: '2 jours', 3: '3 jours', 4: '4 jours', 5: '5 jours', 6: '6 jours', 7: '7 jours' }),
    km = h('input', { type: 'number', min: 0, max: 250, value: Math.round(recent()) || '' }),
    more = h('textarea', {
      rows: 4,
      maxlength: 1200,
      placeholder: 'Jamais le mercredi, sortie longue le dimanche, je reprends après une pause, j’aime les séances en côte…',
    }),
    race = h('div.two', F('Date de la course', date), F('Nom', name, 'Facultatif')),
    aim = F('Temps visé', tgt, 'Facultatif'),
    hrs = h('input', {
      type: 'number',
      min: 2,
      max: 25,
      step: 0.5,
      value:
        Math.round(([...S.runs, ...rides(S.others)].filter(r => r.date > addDays(t, -28)).reduce((x, r) => x + r.sec, 0) / 14400) * 2) /
          2 || '',
    }),
    time = F('Heures par semaine', hrs, 'Tous sports confondus'),
    key = !!S.claude.coach;
  let wide = false;
  goal.value = '10k';
  days.value = '4';
  const vis = () => {
    race.hidden = goal.value === 'forme' || goal.value === 'velo';
    aim.hidden = race.hidden || goal.value === 'trail';
    const c = !!P.GOALS[goal.value].cross;
    if (c !== wide) {
      wide = c;
      days.replaceChildren(
        ...(c ? [3, 4, 5, 6, 7, 8, 9, 10] : [2, 3, 4, 5, 6, 7]).map(n => h('option', { value: n }, c ? `${n} séances` : `${n} jours`)),
      );
      days.value = c ? '6' : '4';
    }
    time.hidden = !c;
  };
  const read = () => {
    const o = {
      goal: goal.value,
      date: race.hidden ? null : date.value,
      name: race.hidden ? '' : name.value.trim(),
      target: !aim.hidden && tgt.value ? pTime(tgt.value) : null,
      days: +days.value,
      km: +km.value || 0,
      hours: time.hidden ? 0 : +hrs.value || 0,
      more: more.value.trim(),
    };
    if (!race.hidden && !o.date) throw new Error('Indique la date de ta course, ou choisis « Forme générale ».');
    if (!aim.hidden && tgt.value && !o.target) throw new Error('Écris le temps visé comme 45:00 ou 1:45:00.');
    const bad = T.mismatch(o.goal, o.target, level());
    if (bad) throw new Error(bad.text);
    return o;
  };
  const write = act(async () => {
    await api('claude/plan', read());
    d.close();
    await quiet(true);
    go('plan');
    toast('Ton coach écrit ton plan. Il arrivera ici, compte quelques minutes.');
  }, 'Je le préviens…');
  const viaApp = act(async () => {
    const o = read();
    await openClaude(
      `Avec le connecteur Foulée, crée-moi un plan d’entraînement et dépose-le avec l’outil creer_plan. Regarde d’abord ma forme avec voir_forme.\n\n${X.planAsk(o)}`,
    );
    d.close();
    toast('Quand Claude a fini, reviens ici : le plan t’attend dans la page Plan.');
  });
  const byHand = act(async () => {
    const o = read();
    await openClaude(
      `Tu es entraîneur de course à pied. Écris-moi un plan d’entraînement.\n\n${X.planAsk(o)}\n${b ? `Record : ${b.name.replace('Half marathon', 'semi')} en ${fTime(b.sec)}.\n` : ''}Nous sommes le ${t}. Commence demain au plus tôt.\n\n${X.PLAN_RULES}\n\n${I.PROMPT}`,
    );
    d.close();
    importForm();
    toast('Copie la réponse de Claude, puis colle-la ici.');
  });
  const d = sheet(
    'Créer un plan avec Claude',
    h(
      'form.stack',
      { oninput: vis, onsubmit: key ? write : linked() ? viaApp : byHand },
      F('Objectif', goal),
      race,
      aim,
      h('div.two', F('Jours de course par semaine', days), F('Volume actuel (km/sem.)', km, 'Ta moyenne récente')),
      F('Ce que Claude doit savoir', more, 'Jours impossibles, blessure, goûts, matériel… Facultatif'),
      key
        ? h('button.btn.main.wide', icon('talk'), 'Écrire mon plan')
        : linked()
          ? h('button.btn.main.wide', icon('talk'), 'Demander à Claude')
          : h('button.btn.main.wide', icon('talk'), 'Ouvrir Claude avec ma demande'),
      h(
        'p.small.muted',
        key
          ? 'Ton coach lit ton niveau et ta forme, puis écrit le plan. Tu peux fermer Foulée en attendant. Tu le relis avant de l’utiliser.'
          : linked()
            ? 'Claude s’ouvre avec ta demande. Il lit ta forme dans Foulée et dépose le plan, que tu relis ici avant de l’utiliser.'
            : 'Ta demande est copiée et Claude s’ouvre. Tu colles ensuite sa réponse dans Foulée. Pour éviter le copier-coller, active le coach dans l’onglet Coach.',
      ),
    ),
  );
  vis();
}
/* Brouillon déposé par Claude : relu ici, utilisé seulement si la personne le décide. */
export async function openDraft() {
  importForm(null, await api('draft'));
}
export function draftPanel(cls) {
  const x = S.draft;
  if (asked('plan')) return panel('Ton coach écrit un plan', null, cls + ' claude', waitLine('plan'));
  if (!x) return null;
  return panel(
    as ? `Claude a écrit un plan pour ${S.as.name}` : 'Claude t’a écrit un plan',
    `${x.name}, ${pl(x.n, 'séance')} du ${short(x.from)} au ${short(x.to)}`,
    cls + ' claude',
    x.note ? h('p', x.note) : null,
    h(
      'div.row',
      h('button.btn.main', { type: 'button', onclick: act(openDraft) }, 'Relire le plan'),
      h(
        'button.btn',
        {
          type: 'button',
          onclick: act(async () => {
            await api('draft/delete', {});
            await quiet();
            toast('Plan écarté.');
          }),
        },
        'Écarter',
      ),
    ),
  );
}

/* ---------- Plans prêts ---------- */
function models() {
  const preset = (t, s, o) =>
    h(
      'button.pick',
      {
        type: 'button',
        onclick: () => {
          d.close();
          planForm(o);
        },
      },
      h('b', t),
      h('span.small.muted', s),
    );
  const d = sheet(
    'Plans prêts',
    h(
      'div.stack',
      h(
        'button.pick',
        {
          type: 'button',
          onclick: act(async () => {
            await takeSemi();
            d.close();
          }),
        },
        h('div.row.between', h('b', 'Semi-marathon exigeant, 12 semaines'), h('span.pill.gr', 'séances détaillées')),
        h(
          'span.small.muted',
          '6 séances par semaine : VMA, seuil, allure semi, sortie longue. Écrit pour 1:16, il s’adapte à ton temps visé et à ton volume.',
        ),
      ),
      preset('10 km, 8 à 12 semaines', '4 jours par semaine, VMA et seuil', { goal: '10k', days: '4' }),
      preset('Premier semi-marathon', '3 jours par semaine, montée en douceur', { goal: 'semi', days: '3' }),
      preset('Marathon, 12 à 16 semaines', '5 jours par semaine, allure marathon et sorties longues', { goal: 'marathon', days: '5' }),
      preset('5 km rapide', '4 jours par semaine, vitesse et VMA', { goal: '5k', days: '4' }),
      preset('Garder la forme', '8 semaines sans course, 3 jours par semaine', { goal: 'forme', days: '3' }),
    ),
  );
}
export async function takeSemi() {
  const r = await fetch('/plans/semi.json');
  if (!r.ok) throw new Error('Ce plan ne se charge pas. Vérifie ton réseau.');
  semiForm(await r.json());
}
function semiForm(t) {
  const td = today(),
    old = S.plan?.goal === 'semi' || /semi/i.test(S.plan?.name || '') ? S.plan : null,
    race = h('input', {
      type: 'date',
      min: addDays(td, 14),
      value: old?.raceDate > td ? old.raceDate : S.plan?.raceDate > td ? S.plan.raceDate : '',
    }),
    tgt = h('input', {
      value: S.plan?.target > 3600 && S.plan.target < 9000 ? fTime(S.plan.target) : '',
      placeholder: '1:16:00',
      inputmode: 'text',
    }),
    name = h('input', { value: old?.name || 'Semi-marathon', maxlength: 60 }),
    cp = h('input', { type: 'number', min: 30, max: 160, placeholder: 'Sans limite' }),
    out = h('div', { 'aria-live': 'polite' }),
    err = h('p.err', { role: 'alert' });
  let made = null;
  const show = () => {
    err.textContent = '';
    made = null;
    const target = pTime(tgt.value);
    if (!race.value || !tgt.value) return out.replaceChildren(h('p.small.muted', 'Indique la date et le temps visé pour voir le plan.'));
    if (!target || target < 3500 || target > 10800) return out.replaceChildren(h('p.small.t-or', 'Écris le temps visé comme 1:16:00.'));
    if (diffDays(td, race.value) < 14) return out.replaceChildren(h('p.small.t-or', 'La course doit être dans au moins deux semaines.'));
    const g = T.fromTemplate(t, { race: race.value, target, today: td, lthr: ctx.lthr }),
      e = (g.paces.E[0] + g.paces.E[1]) / 2,
      a = T.weekKm(g.workouts),
      ws = +cp.value >= 30 ? T.capWeeks(g.workouts, +cp.value, e) : g.workouts,
      wk = T.weekKm(ws).map(w => ({ ...w, phase: g.weeks.find(x => x.monday === w.monday)?.phase })),
      mx = Math.max(...wk.map(w => w.km)),
      lv = level(),
      need = P.vdot(21097.5, target);
    made = {
      workouts: ws,
      meta: {
        name: name.value.trim() || 'Semi-marathon',
        goal: 'semi',
        raceDate: race.value,
        target,
        paces: g.paces,
        race: g.race,
        weeks: wk,
        refText: `ton objectif de ${fTime(target)}`,
      },
    };
    out.replaceChildren(
      h(
        'div.box.stack',
        h('h3', `${pl(ws.length, 'séance')} sur ${pl(wk.length, 'semaine')}`),
        g.lost ? h('p.small.muted', `La course est dans moins de 12 semaines : le plan démarre à la semaine ${13 - wk.length}.`) : null,
        lv && need > lv * 1.06
          ? h(
              'p.small.t-or',
              `Cet objectif demande environ ${Math.round((need / lv - 1) * 100)} % de niveau en plus que ton meilleur chrono récent. Il est très ambitieux.`,
            )
          : null,
        loadNote(mx),
        bars(wk, a),
        h(
          'p.small.muted',
          `Allure de course ${fPace(g.race)} /km. Footings entre ${fPace(g.paces.E[0])} et ${fPace(g.paces.E[1])} /km${ctx.lthr ? `, ${P.hrEasy(ctx.lthr).join(' à ')} bpm` : ''}.`,
        ),
      ),
    );
  };
  let late;
  const soon = () => {
    clearTimeout(late);
    late = setTimeout(show, 200);
  };
  const d = sheet(
    'Semi-marathon, 12 semaines',
    h(
      'form.stack',
      {
        oninput: soon,
        onsubmit: act(async () => {
          show();
          if (!made) throw new Error('Indique la date de la course et ton temps visé.');
          await done(d, made, 'Ton plan est prêt.');
        }, 'Enregistrement…'),
      },
      h('div.two', F('Date de la course', race), F('Temps visé', tgt)),
      F('Volume maximal par semaine (km)', cp, 'Facultatif. Les footings raccourcissent d’abord, les séances rapides restent.'),
      F('Nom du plan', name),
      out,
      err,
      h('button.btn.main.wide', 'Utiliser ce plan'),
      others(),
    ),
  );
  show();
}

/* ---------- Import ---------- */
/* draft : plan écrit par Claude, avec son nom, son objectif et son explication. */
export function importForm(given, draft) {
  const t = today(),
    ta = h('textarea', {
      rows: 6,
      placeholder:
        '2027-01-05 | VMA | 3 km échauffement + 5 x 1200 m à 3:20 récup 90 s + 2 km retour au calme\nou\nSemaine 1\nMardi : 6 x 1000 m à 3:20, récup 90 s\nDimanche : 20 km facile',
    }),
    // Pas de filtre sur le type : sur Android, il rend impossible le choix de fichiers .json pourtant valides.
    file = h('input', { type: 'file', hidden: true }),
    start = h('input', { type: 'date', value: monday(t) }),
    out = h('div.stack', { 'aria-live': 'polite' }),
    err = h('p.err', { role: 'alert' });
  const oops = (e, where) => {
    err.textContent = e.message || 'Lecture impossible.';
    err.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (where) api('oops', { where, msg: `${e.name} ${e.message}` }).catch(() => {});
  };
  const read = txt => {
    err.textContent = '';
    out.replaceChildren();
    try {
      const c = readCtx(start.value),
        r = I.parsePlan(txt ?? ta.value, draft?.raceDate ? { ...c, raceDate: draft.raceDate } : c);
      if (draft) Object.assign(r, { name: draft.name, goal: draft.goal, raceDate: draft.raceDate, target: draft.target });
      show(r);
    } catch (e) {
      oops(e, e.constructor === Error ? null : 'import');
    }
  };
  const show = r => {
    const race = r.workouts.find(w => w.kind === 'C'),
      rk = race?.km || r.raceKm,
      near = (a, b) => Math.abs(rk - a) < b,
      // Sans course dans le plan, son nom dit souvent l'objectif : « Prépa semi 1h16 ».
      nm = r.name || '',
      said = /semi|half|21 ?k/i.test(nm)
        ? 'semi'
        : /marathon|42 ?k/i.test(nm)
          ? 'marathon'
          : /\b10 ?k/i.test(nm)
            ? '10k'
            : /\b5 ?k/i.test(nm)
              ? '5k'
              : null,
      hm = nm.match(/\b([1-4])\s?h\s?([0-5]\d)\b/i),
      gk =
        r.goal ||
        (rk
          ? near(21.1, 0.3)
            ? 'semi'
            : near(42.2, 0.5)
              ? 'marathon'
              : near(10, 0.2)
                ? '10k'
                : near(5, 0.2)
                  ? '5k'
                  : 'trail'
          : said || 'forme');
    const name = h('input', { value: r.name || race?.title || 'Plan importé', maxlength: 60 }),
      goal = opt('goal', Object.fromEntries(Object.entries(P.GOALS).map(([k, v]) => [k, v.label]))),
      rd = h('input', { type: 'date', value: r.raceDate || '' }),
      tgt = h('input', {
        placeholder: '1:15:57',
        value: r.target
          ? fTime(r.target)
          : race?.steps[0].p
            ? fTime(((race.steps[0].p[0] + race.steps[0].p[1]) / 2) * race.km)
            : hm && ['semi', 'marathon'].includes(gk)
              ? `${hm[1]}:${hm[2]}:00`
              : '',
      }),
      shift = h('input', { type: 'number', value: 0, min: -52, max: 52 }),
      cp = h('input', { type: 'number', min: 20, max: 220, placeholder: 'Sans limite' });
    goal.value = P.GOALS[gk] ? gk : 'forme';
    const wk = I.weeksOf(r.workouts, r.phases),
      over = r.workouts.at(-1).date < t;
    out.replaceChildren(
      h(
        'div.box.stack',
        h('h3', `${pl(r.workouts.length, 'séance')} sur ${pl(wk.length, 'semaine')}`),
        h(
          'p.small.muted',
          `Du ${fDate(r.workouts[0].date, { day: 'numeric', month: 'long' })} au ${fDate(r.workouts.at(-1).date, { day: 'numeric', month: 'long', year: 'numeric' })}. Distances calculées à partir des étapes, récupérations comprises.`,
        ),
        over ? h('p.small.t-or', 'Toutes ces séances sont passées. Décale le plan de quelques semaines ci-dessous.') : null,
        loadNote(Math.max(...wk.map(w => w.km))),
        bars(wk),
        r.bad.length
          ? h(
              'div',
              h('p.t-or', h('b', `${r.bad.length} passage${r.bad.length > 1 ? 's' : ''} non compris`)),
              h(
                'ul.small.muted',
                r.bad.slice(0, 12).map(b => h('li', `${b.date ? short(b.date) + ' : ' : ''}${String(b.text).slice(0, 120)}`)),
              ),
              h('p.small', 'Le reste sera importé. Corrige le texte puis relance la lecture, ou complète les séances ensuite.'),
            )
          : null,
        r.twice ? h('p.small.muted', `${r.twice} jour${r.twice > 1 ? 's ont' : ' a'} plusieurs séances.`) : null,
        r.notes.length
          ? h('p.small.muted', `Récupération non précisée pour ${new Set(r.notes.map(x => x.date)).size} séance(s) : réglée sur 1 min 30.`)
          : null,
        h(
          'details.more',
          h('summary', 'Voir les séances'),
          h(
            'div.pv',
            r.workouts.map(w => h('div', h('b.n', short(w.date)), ' ', h('b', w.title), h('p.small.muted', X.linesOf(w, ctx).join(' ; ')))),
          ),
        ),
        F('Nom du plan', name),
        h('div.two', F('Objectif', goal), F('Temps visé', tgt, 'Facultatif')),
        h('div.two', F('Date de la course', rd, 'Facultatif'), F('Décaler (semaines)', shift, '0 pour garder les dates')),
        F('Volume maximal par semaine (km)', cp, 'Facultatif. Les footings raccourcissent d’abord.'),
        h(
          'button.btn.main.wide',
          {
            type: 'button',
            onclick: act(async () => {
              const s = (parseInt(shift.value) || 0) * 7,
                mv = x => addDays(x, s),
                bp = basePaces(),
                e = r.paces ? (r.paces.E[0] + r.paces.E[1]) / 2 : ctx.ePace,
                T0 = tgt.value ? pTime(tgt.value) : null;
              if (tgt.value && !T0) throw new Error('Écris le temps visé comme 45:00 ou 1:15:57.');
              const bad = T.mismatch(goal.value, T0, level());
              if (bad) throw new Error(bad.text);
              let ws = r.workouts.map(w => ({ ...w, date: mv(w.date), kind: rd.value && w.date === rd.value ? 'C' : w.kind }));
              if (+cp.value >= 20) ws = T.capWeeks(ws, +cp.value, e);
              const b = bestRef(),
                wks = T.weekKm(ws).map(w => ({ ...w, phase: r.phases?.find(p => mv(p.monday) === w.monday)?.phase || '' }));
              await done(
                d,
                {
                  workouts: ws,
                  meta: {
                    name: name.value.trim() || 'Plan importé',
                    goal: goal.value,
                    raceDate: rd.value ? mv(rd.value) : null,
                    target: T0,
                    paces: r.paces || I.planPaces(ws, bp),
                    weeks: wks,
                    refText:
                      r.refText ||
                      (b && !S.plan?.paces ? `ton ${b.name.replace('Half marathon', 'semi')} en ${fTime(b.sec)}` : S.plan?.refText || null),
                    imported: true,
                  },
                },
                draft ? 'Ton plan est prêt.' : 'Ton plan est importé.',
              );
              if (draft) {
                await api('draft/delete', {}).catch(() => {});
                await quiet(true);
              }
            }, 'Import…'),
          },
          draft ? 'Utiliser ce plan' : 'Importer ce plan',
        ),
      ),
    );
    if (!draft) out.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); // un plan de Claude s'ouvre sur son explication
  };
  const take = async f => {
    if (!f) return;
    err.textContent = '';
    out.replaceChildren(h('p.muted', `Lecture de « ${f.name || 'fichier'} »…`));
    try {
      if (f.size > 4e6) throw new Error('Ce fichier est trop volumineux pour être un plan (4 Mo au plus).');
      const txt = await f.text();
      ta.value = txt.length < 60000 && !/^(%PDF|PK)/.test(txt) ? txt : '';
      read(txt);
    } catch (e) {
      out.replaceChildren();
      oops(
        e.name === 'NotReadableError'
          ? new Error('Ton téléphone n’a pas pu ouvrir ce fichier. Télécharge-le d’abord sur l’appareil, ou colle son contenu ci-dessous.')
          : e,
        'fichier',
      );
    }
  };
  file.onchange = () => {
    const f = file.files[0];
    take(f).finally(() => (file.value = ''));
  };
  const who = () => {
    const b = bestRef();
    return `\n\nMon profil : ${Math.round(recent()) || '?'} km par semaine en moyenne${b ? `, record ${b.name.replace('Half marathon', 'semi')} en ${fTime(b.sec)}` : ''}${ctx.lthr ? `, FC au seuil ${ctx.lthr} bpm` : ''}. Nous sommes le ${t}.\nMon objectif : [complète ici]`;
  };
  const drop = h(
    'div.drop',
    {
      ondragover: e => {
        e.preventDefault();
        drop.classList.add('over');
      },
      ondragleave: () => drop.classList.remove('over'),
      ondrop: e => {
        e.preventDefault();
        drop.classList.remove('over');
        take(e.dataTransfer.files[0]);
      },
    },
    h('button.btn.main.wide', { type: 'button', onclick: () => file.click() }, icon('up'), 'Choisir un fichier'),
    file,
    h('p.small.muted', 'Fichier .json, .csv, .txt ou page .html. Tous les fichiers sont proposés : choisis celui de ton plan.'),
  );
  const d = draft
    ? sheet(
        'Le plan de Claude',
        h(
          'div.stack',
          draft.note ? h('p', draft.note) : null,
          draft.warn?.length
            ? h(
                'div.box',
                h('p', h('b', 'À regarder de près')),
                h(
                  'ul.dots',
                  draft.warn.map(x => h('li.small', x.replace(/\d{4}-\d\d-\d\d/g, short).replace('..', '.'))),
                ),
              )
            : null,
          err,
          out,
          h(
            'details.more',
            h('summary', 'Corriger le texte du plan'),
            h('div.stack.top', ta, h('button.btn', { type: 'button', onclick: () => read() }, 'Relire')),
          ),
          h('p.small.muted', 'Claude peut se tromper. Adapte le plan à tes sensations, et demande un avis médical en cas de douleur.'),
          others(),
        ),
      )
    : sheet(
        'Importer un plan',
        h(
          'div.stack',
          drop,
          h('label.f', 'Ou colle ton plan ici', ta),
          h(
            'div.row',
            h('button.btn', { type: 'button', onclick: () => read() }, 'Lire ce texte'),
            navigator.clipboard?.readText
              ? h(
                  'button.btn',
                  {
                    type: 'button',
                    onclick: act(async () => {
                      const x = await navigator.clipboard.readText().catch(() => '');
                      if (!x)
                        throw new Error('Le presse-papiers est vide, ou ton navigateur en bloque la lecture. Colle le texte à la main.');
                      ta.value = x;
                      read(x);
                    }),
                  },
                  icon('copy'),
                  'Coller',
                )
              : null,
          ),
          err,
          out,
          h(
            'details.more',
            h('summary', 'Mon plan dit « Semaine 1, mardi » sans date'),
            F('Début de la semaine 1', start, 'Règle cette date, puis relis le texte ou le fichier.'),
          ),
          h(
            'details.more',
            h('summary', 'Mon plan est en PDF, en photo ou chez une IA'),
            h(
              'div.stack',
              h('p.small.muted', 'Copie cette consigne et donne-la à une IA avec ton plan. Elle te rendra un texte à coller ici.'),
              h(
                'button.btn',
                {
                  type: 'button',
                  onclick: act(async () => {
                    await navigator.clipboard.writeText(I.PROMPT + who());
                    toast('Consigne copiée.');
                  }),
                },
                'Copier la consigne',
              ),
            ),
          ),
          others(),
        ),
      );
  if (draft) {
    ta.value = draft.text;
    read(draft.text);
  } else if (given) {
    if (given.length < 60000) ta.value = given;
    read(given);
  }
}

/* ---------- Construction sur mesure ---------- */
export function planForm(o = {}) {
  const t = today(),
    avg = Math.round(recent() / 5) * 5,
    best = bestRef();
  const goal = h(
      'select',
      { name: 'goal' },
      o.goal ? null : h('option', { value: '', disabled: true }, 'Choisis ton objectif'),
      Object.entries(P.GOALS)
        .filter(([, v]) => !v.cross)
        .map(([k, v]) => h('option', { value: k }, v.label)),
    ),
    N = (name, a = {}) => h('input', { name, autocomplete: 'off', ...a });
  goal.value = o.goal || '';
  const rd = opt('refm', DIST);
  rd.value = String(best?.m || 10000);
  const days = opt('days', { 3: '3 jours', 4: '4 jours', 5: '5 jours', 6: '6 jours', 7: '7 jours' });
  days.value = o.days || '4';
  const ld = opt('long', Object.fromEntries(J.map((_, i) => [i, cap(fDate(addDays('2026-12-28', i), { weekday: 'long' }))])));
  ld.value = '6';
  const rk = F('Distance du trail (km)', N('rkm', { type: 'number', min: 5, max: 200, value: 25 })),
    tg = F(
      'Temps visé',
      N('target', { inputmode: 'text', placeholder: '1:45:00', value: o.target ? fTime(o.target) : '' }),
      'Facultatif. Sinon, je prends ce que ton niveau permet.',
    ),
    race = h(
      'div.two',
      F('Date de la course', N('date', { type: 'date', min: addDays(t, 14), value: o.date || '' })),
      F('Nom', N('name', { maxlength: 60, placeholder: 'Facultatif', value: o.name || '' })),
    ),
    prev = h('div'),
    err = h('p.err', { role: 'alert' });
  let made;
  const km = N('km', { type: 'number', min: 10, max: 200, value: avg || 30 }),
    peak = N('peak', { type: 'number', min: 10, max: 220, placeholder: 'Auto' });
  const vis = () => {
    race.hidden = goal.value === 'forme';
    rk.hidden = goal.value !== 'trail';
    tg.hidden = goal.value === 'forme' || goal.value === 'trail';
  };
  const f = h(
    'form.stack',
    {
      novalidate: true,
      oninput: e => {
        if (prev.contains(e.target)) return;
        vis();
        made = null;
        prev.replaceChildren();
        err.textContent = '';
      },
      onsubmit: e => {
        e.preventDefault();
        err.textContent = '';
        const v = Object.fromEntries(new FormData(f)),
          sec = pTime(v.ref),
          target = tg.hidden || !v.target ? null : pTime(v.target);
        try {
          if (!v.goal) throw new Error('Choisis ton objectif.');
          if (!sec) throw new Error('Indique ton chrono de référence, par exemple 48:30 ou 1:45:00.');
          if (v.target && !tg.hidden && !target) throw new Error('Écris le temps visé comme 45:00 ou 1:45:00.');
          if (!race.hidden && !v.date) throw new Error('Indique la date de ta course.');
          if (!(+v.km >= 10 && +v.km <= 200)) throw new Error('Indique ton volume actuel, entre 10 et 200 km par semaine.');
          const bad = T.mismatch(v.goal, target, P.vdot(+v.refm, sec));
          if (bad) {
            if (bad.goal) goal.focus();
            throw new Error(bad.text);
          }
          const g = P.generate({
            goal: v.goal,
            name: v.name?.trim(),
            start: t,
            raceDate: race.hidden ? null : v.date,
            raceKm: +v.rkm,
            target,
            ref: { m: +v.refm, sec },
            days: +v.days,
            longDay: +v.long,
            km: +v.km,
            peak: +v.peak || null,
            lthr: ctx.lthr,
          });
          made = {
            workouts: g.workouts,
            meta: {
              name: v.name?.trim() || P.GOALS[v.goal].label,
              goal: v.goal,
              raceDate: race.hidden ? null : v.date,
              target: g.target,
              paces: g.paces,
              race: g.race,
              weeks: g.weeks,
              refText: `ton ${DIST[v.refm]} en ${fTime(sec)}`,
            },
          };
          prev.replaceChildren(
            h(
              'div.box.stack',
              h('h3', `${g.weeks.length} semaines, ${g.workouts.length} séances`),
              g.race ? h('p.small.muted', `Allure de course ${fPace(g.race)} /km pour ${fTime(g.target)}.`) : null,
              g.warnings.map(w => h('p.small.t-or', w)),
              bars(g.weeks),
              h(
                'button.btn.main.wide',
                { type: 'button', onclick: act(() => done(d, made, 'Ton plan est prêt.'), 'Enregistrement…') },
                'Utiliser ce plan',
              ),
            ),
          );
          prev.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        } catch (x) {
          err.textContent = x.message;
          err.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      },
    },
    F('Objectif', goal),
    race,
    rk,
    tg,
    h('div.two', F('Chrono de référence', rd), F('En combien ?', N('ref', { placeholder: '48:30', value: best ? fTime(best.sec) : '' }))),
    h(
      'p.small.muted',
      best
        ? `Repris de ton record COROS du ${fDate(best.date, { day: 'numeric', month: 'long', year: 'numeric' })}. Corrige-le si ta forme a changé.`
        : 'Une course ou un test récent. Toutes tes allures en dépendent.',
    ),
    h('div.two', F('Jours de course', days), F('Sortie longue', ld)),
    h(
      'div.two',
      F('Volume actuel (km/sem.)', km, avg ? `Ta moyenne récente : ${avg} km` : null),
      F('Volume maximal', peak, 'Auto : 25 % de plus'),
    ),
    err,
    h('button.btn.main.wide', 'Voir le plan'),
    prev,
  );
  vis();
  const d = sheet('Construire un plan', h('div.stack', others(), f));
}
/* Plan envoyé par un proche avec un lien. */
export async function openShared(code) {
  const { plan } = await api('share?c=' + encodeURIComponent(code));
  importForm(JSON.stringify(plan));
}
