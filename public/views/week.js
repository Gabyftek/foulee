// Bilan d'une semaine : volume, séances, intensités, forme, commentaire de Claude, et la suite.
import * as P from '../lib/plan.js';
import * as A from '../lib/analysis.js';
import * as K from '../lib/cross.js';
import { S, ctx, M, all, api, ev, as } from '../lib/state.js';
import { h, J, today, short, fDate, nf, act, icon, toast } from '../lib/ui.js';
import { ring } from '../lib/charts.js';
import { week, quiet } from '../lib/nav.js';
import { panel, tile, dayRow, claudeText, when, dayItems, itemRow } from './parts.js';
import { gymWeek } from './gym.js';
import { activatePanel, asked, waitLine } from './chat.js';
import { intensity, multi } from './home.js';
import { coachNote } from './coaching.js';
import { avisForm } from './people.js';
import * as X from '../lib/context.js';
const { fKm, fPace, addDays, monday, diffDays, dow } = P;

export function vWeek(m) {
  const t = today(),
    end = addDays(m, 6),
    now = m === monday(t),
    R = S.runs.filter(r => r.date >= m && r.date <= end),
    W = all()
      .filter(w => w.date >= m && w.date <= end)
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)),
    V = K.rides(S.others).filter(r => r.date >= m && r.date <= end),
    mixed = multi() || V.length > 0,
    sec = L => L.reduce((x, r) => x + r.sec, 0),
    on = W.filter(w => !w.skipped),
    did = on.filter(w => M[w.id]),
    km = R.reduce((x, r) => x + r.km, 0),
    goal = on.reduce((x, w) => x + (w.sport ? 0 : w.km), 0),
    avg = did.length ? Math.round(did.reduce((x, w) => x + ev(w).v, 0) / did.length) : null,
    days = new Set(R.map(r => r.date)).size,
    up = Math.round(R.reduce((x, r) => x + (r.laps || []).reduce((a, l) => a + (l[5] || 0), 0), 0)),
    before = [1, 2, 3, 4].map(i => {
      const a = addDays(m, -7 * i);
      return S.runs.filter(r => r.date >= a && r.date <= addDays(a, 6)).reduce((x, r) => x + r.km, 0);
    }),
    usual = before.filter(x => x > 0).length >= 2 ? before.reduce((a, b) => a + b, 0) / before.filter(x => x > 0).length : null,
    phase = S.plan?.weeks?.find(w => w.monday === m)?.phase,
    k = 's:' + m,
    c = S.cm[k],
    N = all()
      .filter(w => monday(w.date) === addDays(m, 7) && !w.skipped)
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)),
    H = Array.from({ length: 7 }, (_, i) => S.daily[addDays(m, i)]).filter(Boolean),
    mean = f => {
      const v = H.map(f).filter(x => x > 0);
      return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
    },
    hrv = mean(x => x.hrv),
    slp = mean(x => x.sleepMin),
    low = H.filter(x => x.hrvState === 'low').length;
  if (c && !c.seen && !S.peek) {
    api('comments/seen', { k }).catch(() => {});
    c.seen = 1;
  }
  const extra = Array.from({ length: 7 }, (_, i) => addDays(m, i)).flatMap(d =>
      dayItems(d)
        .filter(x => x.t === 'g' || x.t === 'o')
        .map(x => [d, x]),
    ),
    gym = gymWeek(m);
  const free = [...new Set(R.map(r => r.date))].filter(d => !did.some(w => !w.sport && M[w.id].date === d));
  const facts = [
    goal && km < goal * 0.8 && !now
      ? ['warn', `Il manque ${fKm(goal - km)} par rapport au prévu. Reprends le plan normalement, sans rattraper.`]
      : null,
    goal && km > goal * 1.15 ? ['warn', `${fKm(km - goal)} de plus que prévu : garde tes footings courts la semaine prochaine.`] : null,
    usual && km > usual * 1.35
      ? ['bad', `Volume en hausse de ${Math.round((km / usual - 1) * 100)} % sur ton habitude du mois : le risque de blessure augmente.`]
      : null,
    low >= 3 ? ['warn', `VFC sous ta normale ${low} nuits : la fatigue s’installe.`] : null,
    slp && slp < 400
      ? ['warn', `Tu as dormi ${Math.floor(slp / 60)} h ${String(Math.round(slp % 60)).padStart(2, '0')} par nuit en moyenne.`]
      : null,
    avg >= 85 && did.length >= 3 ? ['good', 'Tes séances collent au plan.'] : null,
    on.length && did.length === on.length && !now ? ['good', 'Toutes les séances prévues ont été faites.'] : null,
  ].filter(Boolean);
  return [
    h(
      'div.dnav',
      h('button.ib', { 'aria-label': 'Semaine précédente', onclick: () => week(addDays(m, -7)) }, icon('l')),
      h(
        'div',
        h('b', `${short(m)} au ${short(end)}`),
        h(
          'span.muted.small',
          now
            ? 'cette semaine'
            : phase || `il y a ${Math.round(diffDays(m, monday(t)) / 7)} semaine${diffDays(m, monday(t)) > 7 ? 's' : ''}`,
        ),
      ),
      h('button.ib', { 'aria-label': 'Semaine suivante', disabled: m >= monday(t), onclick: () => week(addDays(m, 7)) }, icon('r')),
    ),
    h('h1.sr', `Bilan de la semaine du ${fDate(m)}`),
    h(
      'div.tiles',
      mixed
        ? tile(
            'Temps total',
            K.hours(sec(R) + sec(V)),
            on.length ? `sur ${K.hours(sec(on))}` : 'tous sports',
            on.length && sec(R) + sec(V) >= sec(on) * 0.9 ? 'good' : 'none',
          )
        : null,
      ...Object.entries(K.SPORT).map(([k, s]) => {
        const L = V.filter(r => r.kind === k),
          P_ = on.filter(w => w.sport === k);
        return L.length || P_.length ? tile(s.label, K.hours(sec(L)), P_.length ? `sur ${K.hours(sec(P_))}` : s.did, 'none') : null;
      }),
      tile(
        mixed ? 'Course' : 'Volume',
        fKm(km),
        goal ? `sur ${Math.round(goal)} km` : 'courus',
        goal ? (km >= goal * 0.9 && km <= goal * 1.15 ? 'good' : 'none') : 'none',
      ),
      on.length
        ? tile('Séances', `${did.length} / ${on.length}`, 'faites', did.length === on.length ? 'good' : 'none')
        : tile('Sorties', days, 'jours courus'),
      avg != null ? tile('Note moyenne', avg, 'sur 100', avg >= 85 ? 'good' : avg >= 60 ? 'warn' : 'bad') : null,
      gym.n ? tile('Renforcement', `${gym.did} / ${gym.n}`, 'faites', gym.did === gym.n ? 'good' : 'none') : null,
      up ? tile('Dénivelé', `${nf(up)} m`, 'cumulés', 'none') : null,
      usual
        ? tile(
            'Face au mois',
            `${km >= usual ? '+' : '−'}${Math.abs(Math.round((km / usual - 1) * 100))} %`,
            'de volume',
            km > usual * 1.35 ? 'warn' : 'none',
          )
        : null,
    ),
    h(
      'div.grid',
      R.length || V.length ? coachNote(k, 'c12') : null,
      as
        ? weekAsk(m, c)
        : c
          ? panel(
              c.src === 'proche' ? `Le bilan de ${c.body.de}` : 'Le bilan du coach',
              when(c.created),
              'c12 claude',
              claudeText(c),
              h(
                'div.row',
                asked('week', m)
                  ? waitLine('week', m)
                  : S.claude.coach
                    ? h('button.link', { onclick: ask(m) }, 'Demander un nouveau bilan')
                    : null,
                h(
                  'button.link.danger',
                  {
                    onclick: act(async () => {
                      await api('comments/delete', { k });
                      await quiet();
                    }),
                  },
                  'Supprimer',
                ),
              ),
            )
          : !R.length && !V.length
            ? null
            : S.claude.coach
              ? panel(
                  'Le bilan du coach',
                  null,
                  'c12 claude',
                  h('p.muted', 'Pas encore de bilan pour cette semaine.'),
                  asked('week', m)
                    ? waitLine('week', m)
                    : h('div.row', h('button.btn.main', { onclick: ask(m) }, icon('talk'), 'Écrire le bilan')),
                )
              : activatePanel('c12', 'Claude peut écrire le bilan de ta semaine, ici même.'),
      panel(
        'Jour après jour',
        mixed ? 'En minutes, tous sports' : null,
        'c8',
        h(
          'div.wkb',
          { role: 'img', 'aria-label': mixed ? 'Minutes par jour' : 'Kilomètres par jour' },
          dayBars(m, mixed ? [...R, ...V] : R, W, mixed),
        ),
        h('div.list', W.map(dayRow)),
        extra.length
          ? h(
              'div.its',
              extra.map(([d, x]) => itemRow({ ...x, sub: `${J[dow(d)]} ${short(d)}, ${x.sub[0].toLowerCase() + x.sub.slice(1)}` }, d)),
            )
          : null,
        free.length
          ? h(
              'p.small.muted',
              `Hors plan : ${free
                .map(d => {
                  const a = A.dayTotal(R.filter(r => r.date === d));
                  return `${J[dow(d)].toLowerCase()} ${fKm(a.km)} à ${fPace(a.pace)}`;
                })
                .join(', ')}.`,
            )
          : null,
      ),
      facts.length || hrv
        ? panel(
            'À retenir',
            null,
            'c4',
            h(
              'ul.find',
              facts.map(([tone, x]) => h('li', h('i', { cls: 'b-' + { good: 'gr', warn: 'or', bad: 'rd' }[tone] }), h('p', x))),
              hrv || slp
                ? h(
                    'li',
                    h('i.b-vi'),
                    h(
                      'p',
                      [
                        hrv && `VFC moyenne ${Math.round(hrv)} ms`,
                        slp && `sommeil ${Math.floor(slp / 60)} h ${String(Math.round(slp % 60)).padStart(2, '0')}`,
                      ]
                        .filter(Boolean)
                        .join(', ') + '.',
                    ),
                  )
                : null,
            ),
          )
        : null,
      R.length ? intensity(R, 'Temps passé dans la semaine', 'c4') : null,
      did.length
        ? panel(
            'Notes par critère',
            'Moyenne de la semaine',
            'c4',
            h(
              'div.trio',
              ['distance', 'allure', 'fc'].map(x => {
                const v = did.map(w => ev(w).C.find(z => z.k === x)?.v).filter(z => z != null);
                if (!v.length) return null;
                const a = Math.round(v.reduce((p, q) => p + q, 0) / v.length),
                  l = { distance: 'Distance', allure: 'Allure', fc: 'FC' }[x];
                return h('div', ring(a, a >= 85 ? 'good' : a >= 60 ? 'warn' : 'bad', 'sm', l), h('b', l));
              }),
            ),
          )
        : null,
      N.length
        ? panel(
            'La semaine suivante',
            `${mixed ? K.hours(sec(N)) + ' prévues' : fKm(N.reduce((x, w) => x + w.km, 0)) + ' prévus'}${S.plan?.weeks?.find(w => w.monday === addDays(m, 7))?.phase ? ', ' + S.plan.weeks.find(w => w.monday === addDays(m, 7)).phase.toLowerCase() : ''}`,
            'c4',
            h('div.list', N.map(dayRow)),
          )
        : null,
    ),
  ];
}
/* Chez un athlète : le bilan est préparé par Claude, puis relu avant l'envoi. */
function weekAsk(m, c) {
  if (c && !S.claude.coach) return panel('Le bilan déjà reçu', when(c.created), 'c12 claude', claudeText(c));
  if (!S.claude.coach || !X.active(S, m)) return null;
  const dr = S.avis.find(a => a.k === 's:' + m);
  return panel(
    'Ton coach Claude',
    c ? `${S.as.name} a déjà reçu un bilan, ${when(c.created)}` : `Il lit la semaine de ${S.as.name}`,
    'c12 claude',
    c ? claudeText(c) : null,
    asked('week', m)
      ? waitLine('week', m)
      : h(
          'div.row',
          dr ? h('button.btn.main', { onclick: () => avisForm(dr) }, 'Relire le bilan préparé') : null,
          h(
            'button.btn',
            { cls: dr ? '' : 'main', onclick: ask(m) },
            icon('talk'),
            dr ? 'En préparer un autre' : 'Préparer un bilan à lui envoyer',
          ),
        ),
  );
}
const ask = m =>
  act(async () => {
    await api('claude/comment', { week: m });
    await quiet();
    toast('Demande envoyée.');
  }, 'Claude relit ta semaine…');
function dayBars(m, R, W, mixed) {
  const of = x => (mixed ? x.sec / 60 : x.km);
  const D = Array.from({ length: 7 }, (_, i) => {
      const d = addDays(m, i);
      return {
        d,
        km: R.filter(r => r.date === d).reduce((x, r) => x + of(r), 0),
        goal: W.filter(w => w.date === d && !w.skipped).reduce((x, w) => x + of(w), 0),
      };
    }),
    mx = Math.max(...D.map(x => Math.max(x.km, x.goal)), 1);
  return D.map((x, i) => {
    const col = h(
      'div.dc',
      h('span.n.small', x.km ? nf(x.km) : ''),
      h('div.dt', x.goal ? h('i.pl-g') : null, x.km ? h('i.pl-d') : null),
      h('span.small.muted', J[i][0]),
    );
    for (const [c, v] of [
      ['.pl-g', x.goal],
      ['.pl-d', x.km],
    ])
      if (v) col.querySelector(c).style.height = (v / mx) * 100 + '%';
    return col;
  });
}
