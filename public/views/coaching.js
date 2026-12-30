// Personal coaching. Côté athlète : donner l'accès, choisir les droits, voir ce qui a changé. Côté coach : ses athlètes.
import { S, api, as, enter, leave, load } from '../lib/state.js';
import { h, today, short, fDate, act, toast, sheet, ask, toggle, icon, F } from '../lib/ui.js';
import { quiet, render } from '../lib/nav.js';
import { diffDays } from '../lib/plan.js';
import { panel, when, claudeText } from './parts.js';

const R = {
  edit: ['Modifier mon plan', 'Changer, déplacer, ajouter ou retirer des séances. Chaque changement est noté ici.'],
  forme: ['Voir ma récupération', 'VO2max, VFC, FC au repos et sommeil'],
  ressenti: ['Voir mon ressenti', 'Jambes, énergie, douleurs, effort perçu et notes'],
  claude: [
    'Utiliser Claude avec mes données',
    'Ce que ton coach voit de toi est alors envoyé à Claude, chez Anthropic, avec son propre compte',
  ],
};
const SAY = {
  edit: 'modifier ton plan',
  forme: 'voir ta récupération',
  ressenti: 'voir ton ressenti',
  claude: 'utiliser Claude avec tes données',
};
const list = L => (L.length > 1 ? L.slice(0, -1).join(', ') + ' et ' + L.at(-1) : L[0]);
const rightsText = r => {
  const L = Object.keys(R)
    .filter(k => r[k])
    .map(k => SAY[k]);
  return `Peut voir ton plan, tes séances et tes progrès${L.length ? `, ${list(L)}` : ', en lecture seule'}.`;
};
const choices = (r, change) =>
  h(
    'div.stack',
    h('p.box.small', 'Toujours visible : ton plan, tes séances avec leur fréquence cardiaque, et tes progrès.'),
    Object.entries(R).map(([k, [t, s]]) => toggle(t, r[k], v => change(k, v), s)),
    h('p.small.muted', 'Jamais visibles : tes adresses, tes itinéraires, tes tracés GPS et tes discussions avec Claude.'),
  );
function invite() {
  const r = { edit: true, forme: false, ressenti: false, claude: false },
    d = sheet(
      'Inviter un coach',
      h(
        'div.stack',
        h('p', 'Choisis ce que cette personne pourra faire. Tu peux changer d’avis à tout moment.'),
        choices(r, (k, v) => (r[k] = v)),
        h(
          'button.btn.main.wide',
          {
            onclick: act(async () => {
              const { link } = await api('coaching/invite', { rights: r });
              d.close();
              give(link);
            }),
          },
          'Créer le lien',
        ),
      ),
    );
}
function give(link) {
  const d = sheet(
    'Lien pour ton coach',
    h(
      'div.stack',
      h('p', 'Envoie ce lien seulement à ton coach : il marche une fois, pendant 7 jours. Tu seras prévenu quand il l’aura ouvert.'),
      h('label.f', 'Lien', h('input', { value: link, readonly: true, onfocus: e => e.target.select() })),
      S.user.admin
        ? h('p.small.muted', 'S’il n’a pas de compte Foulée, il pourra en créer un avec ce lien.')
        : h('p.small.muted', `Il lui faut un compte Foulée.${S.user.host ? ` S’il n’en a pas, ${S.user.host} peut l’inviter.` : ''}`),
      h(
        'button.btn.main.wide',
        {
          onclick: act(async () => {
            if (navigator.share) await navigator.share({ url: link }).catch(() => {});
            else {
              await navigator.clipboard.writeText(link);
              toast('Lien copié.');
            }
          }),
        },
        navigator.share ? 'Partager le lien' : 'Copier le lien',
      ),
      h(
        'button.link.danger',
        {
          onclick: act(async () => {
            await api('coaching/uninvite', {});
            d.close();
            toast('Lien annulé.');
          }),
        },
        'Annuler ce lien',
      ),
    ),
  );
}
function rightsSheet(c) {
  const r = { ...c.rights };
  sheet(
    `Ce que ${c.name} peut faire`,
    h(
      'div.stack',
      choices(r, async (k, v) => {
        r[k] = v;
        try {
          await api('coaching/rights', { coach: c.id, rights: r });
          await load();
          render();
        } catch (e) {
          toast(e.message);
        }
      }),
    ),
  );
}
const logList = c =>
  h(
    'ul.dots.small',
    [...c.log]
      .reverse()
      .slice(0, 12)
      .map(l => h('li', l.t, h('span.muted', ` (${when(l.at)})`))),
  );
/* La carte des réglages. */
export function coachingPanel(cls) {
  const { coaches, athletes } = S.coaching;
  return panel(
    'Personal coaching',
    'Fais suivre ton entraînement par quelqu’un de confiance',
    cls,
    h(
      'div.stack',
      { id: 'coaching' },
      coaches.map(c =>
        h(
          'div.pl-r',
          h(
            'div',
            h('b', c.name),
            h('span.small.muted', rightsText(c.rights)),
            h('span.small.muted', c.seen ? `Dernière visite : ${when(c.seen)}` : 'N’a pas encore ouvert ton entraînement'),
            c.log.length ? h('details.more', h('summary', `Ses changements (${c.log.length})`), logList(c)) : null,
          ),
          h(
            'span',
            h('button.link', { onclick: () => rightsSheet(c) }, 'Ses droits'),
            h(
              'button.link.danger',
              {
                onclick: () =>
                  ask(
                    `Retirer l’accès de ${c.name}`,
                    'Cette personne ne verra plus rien de ton entraînement. Ton plan reste tel qu’il est, et ses avis restent sous tes séances.',
                    'Retirer l’accès',
                    async () => {
                      await api('coaching/end', { coach: c.id });
                      await quiet(true);
                    },
                  ),
              },
              'Retirer',
            ),
          ),
        ),
      ),
      coaches.length
        ? null
        : h('p.muted', 'Ton coach voit tes statistiques et adapte ton plan depuis son propre compte Foulée. Tu choisis ses droits.'),
      h('div.row', h('button.btn', { cls: coaches.length ? '' : 'main', onclick: invite }, icon('plus'), 'Inviter un coach')),
      athletes.length ? [h('h3', 'Tes athlètes'), rows()] : null,
    ),
  );
}
const lastText = a => {
  const n = a.last && diffDays(a.last, today());
  return !a.last ? 'Aucune séance pour le moment' : `Dernière séance ${n === 0 ? 'aujourd’hui' : n === 1 ? 'hier' : 'le ' + short(a.last)}`;
};
const rows = () =>
  h(
    'div.list',
    S.coaching.athletes.map(a =>
      h(
        'div.pl-r',
        h('div', h('b', a.name), h('span.small.muted', lastText(a) + (a.rights.edit ? '' : ', lecture seule'))),
        h(
          'span',
          h('button.btn', { onclick: () => enter(a.id) }, 'Ouvrir'),
          h(
            'button.link.danger',
            {
              onclick: () =>
                ask(
                  `Ne plus suivre ${a.name}`,
                  'Tu n’auras plus accès à son entraînement. Il faudra un nouveau lien pour revenir.',
                  'Arrêter',
                  async () => {
                    await api('coaching/end', { athlete: a.id });
                    await quiet(true);
                  },
                ),
            },
            'Arrêter',
          ),
        ),
      ),
    ),
  );
/* Accueil du coach. */
export const athletesPanel = cls =>
  !as && S.coaching.athletes.length
    ? panel(S.coaching.athletes.length > 1 ? 'Tes athlètes' : 'Ton athlète', 'Personal coaching', cls, rows())
    : null;
/* Accueil de l'athlète : ce que son coach vient de changer. */
export const newsPanels = cls =>
  as
    ? []
    : S.coaching.coaches
        .map(c => ({ ...c, log: c.log.filter(l => l.at > (c.read || 0)) }))
        .filter(c => c.log.length)
        .map(c =>
          panel(
            `${c.name} a modifié ton plan`,
            null,
            cls,
            logList(c),
            h(
              'div.row',
              h('a.btn', { href: '#plan' }, 'Voir le plan'),
              h(
                'button.btn',
                {
                  onclick: act(async () => {
                    await api('coaching/read', {});
                    await quiet(true);
                  }),
                },
                'C’est vu',
              ),
            ),
          ),
        );

/* ---------- Le coach accepte ---------- */
export const inviteOf = c => api('coaching/invite?c=' + encodeURIComponent(c));
export async function acceptForm(c) {
  const p = await inviteOf(c),
    can = Object.keys(R).filter(k => p.rights[k]),
    T = {
      edit: 'Modifier son plan : tes changements s’appliquent tout de suite',
      forme: 'Voir sa VO2max, sa VFC, sa FC au repos et son sommeil',
      ressenti: 'Voir son ressenti, ses douleurs et ses notes',
      claude: 'Utiliser ton propre Claude pour analyser son entraînement',
    };
  const d = sheet(
    `${p.name} t’invite comme coach`,
    h(
      'div.stack',
      h('p', 'Tu pourras :'),
      h(
        'ul.dots',
        h('li', 'Voir son plan, ses séances et ses progrès'),
        can.map(k => h('li', T[k])),
      ),
      h(
        'p.small.muted',
        `${p.name} verra ton prénom, tes visites et les changements que tu fais. Ses données sont personnelles : garde-les pour toi.`,
      ),
      h(
        'button.btn.main.wide',
        {
          onclick: act(async () => {
            const { id } = await api('coaching/accept', { c });
            enter(id);
          }),
        },
        'Accepter',
      ),
      h('button.btn.wide', { onclick: () => d.close() }, 'Plus tard'),
    ),
  );
}

/* ---------- Chez un athlète ---------- */
export const bar = () => {
  const a = S.as;
  return h(
    'section.asb',
    { 'aria-label': 'Athlète affiché' },
    h(
      'div',
      h('p', h('b', a.name), h('span', a.rights.edit ? 'Tu peux modifier son plan' : 'Lecture seule')),
      h('button.btn', { onclick: () => leave() }, 'Revenir chez moi'),
    ),
  );
};
/* À la place du conseil du jour : ce que l'athlète dit de lui, s'il le partage. */
export function sidePanel(cls) {
  const a = S.as,
    f = S.daily[today()]?.feel,
    n = x => (x ? `${x} / 5` : 'non noté');
  return panel(
    `${a.name}, aujourd’hui`,
    S.relay?.synced ? `${S.relay.brand}, relevé ${when(S.relay.synced)}` : S.relay ? S.relay.brand : 'Aucune montre reliée',
    cls,
    !a.rights.ressenti
      ? h('p.muted', `${a.name} ne partage pas son ressenti.`)
      : f
        ? h(
            'div.stack',
            h('ul.dots', h('li', `Jambes : ${n(f.legs)}`), h('li', `Énergie : ${n(f.energy)}`)),
            f.pain ? h('p.t-or', h('b', 'Douleur inhabituelle signalée.')) : null,
          )
        : h('p.muted', 'Pas encore de ressenti noté ce matin.'),
    a.rights.forme ? null : h('p.small.muted', 'Son sommeil et sa récupération ne sont pas partagés.'),
  );
}
/* L'avis d'un coach humain, à part de celui de Claude. k : « j:date » ou « s:lundi ». */
export function coachNote(k, cls) {
  const at = k[0].toUpperCase() + k.slice(1),
    c = S.cm[at],
    mine = as && c?.body.par === S.as.mid;
  if (c && !c.seen && !S.peek) {
    api('comments/seen', { k: at }).catch(() => {});
    c.seen = 1;
  }
  if (!c && !as) return null;
  const erase = h(
    'button.link.danger',
    {
      onclick: act(async () => {
        await api('comments/delete', { k: at });
        await quiet();
        toast('Avis supprimé.');
      }),
    },
    'Supprimer cet avis',
  );
  return panel(
    mine ? `Ton avis pour ${S.as.name}` : c ? `L’avis de ${c.body.de}` : `Écrire à ${S.as.name}`,
    c
      ? `${c.body.main ? 'Écrit' : 'Préparé avec Claude'} ${when(c.created)}`
      : `Ton avis s’affiche dans son appli, avec ${k[0] === 's' ? 'son bilan de semaine' : 'cette séance'}`,
    cls,
    c ? claudeText(c) : null,
    as && (!c || mine)
      ? h(
          'div.row',
          h('button.btn', { cls: c ? '' : 'main', onclick: () => write(k, c) }, c ? 'Réécrire' : 'Écrire mon avis'),
          mine ? erase : null,
        )
      : null,
    !as && c ? h('div.row', erase) : null,
  );
}
function write(k, c) {
  const t = h('textarea', {
    rows: 8,
    maxlength: 2500,
    placeholder: 'Belle régularité sur les répétitions. La prochaine fois, pars un peu moins vite…',
  });
  t.value = c ? [c.body.resume, c.body.texte, c.body.conseil].filter(Boolean).join('\n') : '';
  const d = sheet(
    `Ton avis pour ${S.as.name}`,
    h(
      'form.stack',
      {
        onsubmit: act(async () => {
          await api('coaching/comment', { [k[0] === 's' ? 'week' : 'date']: k.slice(2), texte: t.value });
          d.close();
          await quiet(true);
          toast(`Avis envoyé à ${S.as.name}.`);
        }, 'Envoi…'),
      },
      F(`${k[0] === 's' ? 'Semaine' : 'Séance'} du ${fDate(k.slice(2), { day: 1, month: 'long' })}`, t),
      h('button.btn.main.wide', 'Envoyer'),
    ),
  );
}
/* Rappel affiché chez soi quand l'athlète vient de retirer l'accès. */
export function ended() {
  const m = sessionStorage.getItem('athlete-fin');
  sessionStorage.removeItem('athlete-fin');
  if (m) setTimeout(() => toast(m), 400);
}
