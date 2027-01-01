// Réglages : sorties, profil, Claude, notifications, météo, chaussures, groupe, données.
import { S, ctx, api, load, setPref, forget } from '../lib/state.js';
import { h, toast, act, icon, sheet, F, opt, ask, toggle } from '../lib/ui.js';
import { quiet } from '../lib/nav.js';
import * as N from '../lib/notif.js';
import { panel, when } from './parts.js';
import { activate, setup } from './chat.js';
import { sourceCard, garminForm, sync } from './source.js';
import { fitOf, TASK } from '../lib/context.js';
import { fPace } from '../lib/plan.js';
import { levelsCard } from './cross.js';
import { cityForm } from './sky.js';
import { personInfo, sharePanel } from './people.js';
import { coachingPanel } from './coaching.js';
import { shoePanel, shoeState } from './shoes.js';
import { gate, derive_ } from './gate.js';

const copy = (txt, msg) =>
  act(async () => {
    await navigator.clipboard.writeText(txt);
    toast(msg);
  });
const bye = async () => {
  await forget();
  try {
    localStorage.clear();
  } catch {}
  location.hash = '';
};

/* ---------- Volets ---------- */
const opened = new Set(); // volets dépliés, gardés quand la page se redessine
/* Un panneau rangé dans un volet : son titre et son état restent visibles une fois replié. */
function fold(id, ico, state, body, warn) {
  if (!body) return null;
  const t = body.querySelector('.ph h2'),
    title = t.textContent;
  t.remove();
  const ph = body.querySelector('.ph');
  if (!ph.textContent) ph.remove();
  return h(
    'details.fold',
    { id, open: opened.has(id), ontoggle: e => (e.target.open ? opened.add(id) : opened.delete(id)) },
    h('summary', icon(ico), h('div', h('h2', title), h('span.st', { cls: warn ? 't-or' : 'muted' }, state))),
    body,
  );
}
const claudeState = () => {
  const K = S.claude.coach;
  return K
    ? K.error
      ? 'Coach à vérifier'
      : 'Coach actif'
    : S.claude.links.length
      ? 'Connecteur relié, coach inactif'
      : 'Pas encore activé';
};
const levelsState = () =>
  [ctx.ftp && `FTP ${ctx.ftp} W`, ctx.css && `natation ${fPace(ctx.css)} /100 m`].filter(Boolean).join(', ') || 'À régler';
const coachingState = () => {
  const { coaches: C, athletes: A } = S.coaching;
  return (
    [C.length && `Suivi par ${C.map(c => c.name).join(', ')}`, A.length && `${A.length} athlète${A.length > 1 ? 's' : ''}`]
      .filter(Boolean)
      .join(', ') || 'Aucun coach'
  );
};
const shareState = () => {
  const p = S.user.profile.partage || {};
  return p.plan && p.forme ? 'Plan et forme partagés' : p.plan ? 'Plan partagé' : p.forme ? 'Forme partagée' : 'Rien n’est partagé';
};

/* ---------- Claude ---------- */
function claudeCard(cls) {
  const L = S.claude.links,
    K = S.claude.coach;
  return panel(
    'Claude, ton coach',
    K ? 'Il commente tes séances et te répond dans Foulée' : 'Avec ton abonnement Claude, sans supplément',
    cls + ' claude',
    K
      ? coachOn(K)
      : [
          h('p', 'Il commente tes séances et répond à tes questions, sans quitter Foulée.'),
          h('div.row', h('button.btn.main', { onclick: activate }, icon('talk'), 'Activer le coach')),
        ],
    L.length
      ? h(
          'details.more',
          h('summary', `Connecteur Claude, relié le ${when(L[0].created, { day: 'numeric', month: 'long' })}`),
          h(
            'div.stack',
            h(
              'p.small.muted',
              `Dernier passage de Claude le ${when(Math.max(...L.map(x => x.used)))}. Tu peux aussi lui parler de tes séances depuis l’appli Claude.`,
            ),
            h(
              'button.link.danger',
              {
                onclick: () =>
                  ask(
                    'Déconnecter Claude',
                    'Claude ne pourra plus lire tes séances ni écrire dans Foulée, et le coach s’arrête. Ses commentaires déjà écrits restent.',
                    'Déconnecter',
                    async () => {
                      await api('claude/disconnect', {});
                      await quiet(true);
                    },
                  ),
              },
              'Déconnecter Claude',
            ),
          ),
        )
      : null,
  );
}
const coachOn = K =>
  h(
    'div.stack',
    K.error ? h('p.t-or', K.error) : h('p', 'Le coach est actif. Chaque demande compte dans les limites de ton abonnement Claude.'),
    toggle(
      'Commenter chaque nouvelle sortie',
      S.user.profile.auto !== false,
      async v => {
        try {
          await setPref({ auto: v });
        } catch (e) {
          toast(e.message);
        }
      },
      'Et le bilan de semaine, le dimanche soir',
    ),
    h(
      'div.row',
      h('button.btn', { onclick: copy(TASK, 'Consigne copiée. Colle-la dans ta tâche Claude.') }, icon('copy'), 'Copier la consigne'),
      h('a.btn', { href: 'https://claude.ai/code/routines', target: '_blank', rel: 'noopener' }, 'Voir la tâche'),
    ),
    h('details.more', { open: !!K.error }, h('summary', 'Changer d’adresse ou de jeton'), setup()),
    h(
      'button.link.danger',
      {
        onclick: () =>
          ask(
            'Arrêter le coach',
            'Foulée oublie l’adresse et le jeton de ta tâche. La tâche reste dans ton compte Claude, où tu peux la supprimer.',
            'Arrêter',
            async () => {
              await api('claude/hook', { url: null });
              await quiet(true);
            },
          ),
      },
      'Arrêter le coach',
    ),
  );

/* ---------- Notifications ---------- */
function notifCard(state) {
  const p = S.user.profile.notif || { heure: 7, matin: true, bilan: true, semaine: true, claude: true },
    box = h('div.stack', h('p.muted', 'Vérification…')),
    set = async o => {
      Object.assign(p, o);
      try {
        await setPref({ notif: { ...p } });
      } catch (e) {
        toast(e.message);
      }
    };
  const draw = async () => {
    if (!N.can())
      return box.replaceChildren(
        h(
          'p.muted',
          /iPhone|iPad/.test(navigator.userAgent)
            ? 'Sur iPhone, ajoute d’abord Foulée à l’écran d’accueil (Partager, puis « Sur l’écran d’accueil »), et ouvre-la depuis cette icône.'
            : 'Ce navigateur ne permet pas les notifications.',
        ),
      );
    const s = await N.mine().catch(() => null);
    state.textContent = s && S.push ? 'Activées sur cet appareil' : 'Désactivées sur cet appareil';
    if (!s || !S.push)
      return box.replaceChildren(
        h(
          'p.muted',
          'La séance du jour le matin, ta note après chaque sortie, le bilan du dimanche. Foulée relève alors les sorties de ta montre toutes les heures, même fermée.',
        ),
        h(
          'button.btn.main',
          {
            onclick: act(async () => {
              await N.on();
              await load();
              await draw();
              toast('Notifications activées sur cet appareil.');
            }, 'Activation…'),
          },
          icon('bell'),
          'Activer les notifications',
        ),
      );
    const hr = opt('heure', Object.fromEntries([5, 6, 7, 8, 9, 10, 11, 12].map(x => [x, `${x} h`])));
    hr.value = String(p.heure);
    hr.onchange = () => set({ heure: +hr.value });
    box.replaceChildren(
      toggle('La séance du jour', p.matin, v => set({ matin: v }), 'Avec le conseil selon ta nuit'),
      F('Heure d’envoi', hr),
      toggle('Ma note après une sortie', p.bilan, v => set({ bilan: v })),
      toggle('Les propositions du coach', p.coach !== false, v => set({ coach: v }), 'Quand ton plan mérite un ajustement'),
      toggle('Le bilan de la semaine', p.semaine, v => set({ semaine: v }), 'Le dimanche soir'),
      toggle('Un commentaire ou une proposition de Claude', p.claude, v => set({ claude: v })),
      h(
        'div.row',
        h(
          'button.btn',
          {
            onclick: act(async () => {
              const r = await api('push/test', {});
              toast(
                r.sent
                  ? 'Notification envoyée. Elle arrive dans quelques secondes.'
                  : 'Aucun appareil n’a pu être joint. Désactive puis réactive les notifications.',
              );
            }),
          },
          'Envoyer un essai',
        ),
        h(
          'button.link.danger',
          {
            onclick: act(async () => {
              await N.off();
              await load();
              await draw();
            }),
          },
          'Désactiver ici',
        ),
      ),
    );
  };
  draw();
  return panel('Notifications', null, '', box);
}

/* ---------- Page ---------- */
export function vSet() {
  const u = S.user,
    c = S.link,
    name = h('input', { value: u.name, maxlength: 60, autocomplete: 'given-name' }),
    lt = h('input', {
      type: 'number',
      min: 90,
      max: 220,
      value: u.profile.lthr ?? '',
      placeholder: fitOf(u.profile).lthr ? `${fitOf(u.profile).lthr} (${c?.brand || 'montre'})` : 'Inconnue',
    }),
    people = h('div.list'),
    notif = h('span', N.can() ? 'Vérification…' : 'Indisponibles ici'),
    group = h('span', 'Membres et invitations'),
    shoes = shoeState(),
    lthr = u.profile.lthr || fitOf(u.profile).lthr,
    cr = opt('crit', { tout: 'Note globale', allure: 'Allure en équivalent plat', fc: 'Fréquence cardiaque', distance: 'Distance' }),
    ap = opt('ap', { 0: 'Non', 7: 'Les 7 prochains jours', 14: 'Les 14 prochains jours' }),
    city = u.profile.city;
  cr.value = ctx.crit;
  ap.value = String(u.profile.autopush || 0);
  const link = async (body, what) => {
    const { link } = await api('invite', body);
    sheet(
      what,
      h(
        'div.stack',
        h(
          'p',
          body.user
            ? 'Envoie ce lien à la personne. Il marche une fois, pendant 24 heures.'
            : 'Envoie ce lien à une personne. Il marche une fois, pendant 14 jours.',
        ),
        h('label.f', 'Lien', h('input', { value: link, readonly: true, onfocus: e => e.target.select() })),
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
      ),
    );
  };
  const crowd = async () => {
    const r = await api('people');
    group.textContent = `${r.people.length} membre${r.people.length > 1 ? 's' : ''}`;
    people.replaceChildren(
      ...r.people.map(p =>
        h(
          'div.pl-r',
          h('div', h('b', p.name), h('span.small.muted', p.email), p.email === u.email ? null : h('div.stack.pl-i', personInfo(p))),
          p.email === u.email
            ? h('span.muted.small', 'toi')
            : h(
                'span',
                h('button.link', { onclick: act(() => link({ user: p.id }, 'Nouveau mot de passe')) }, 'Mot de passe oublié'),
                h(
                  'button.link.danger',
                  {
                    onclick: () =>
                      ask(
                        `Supprimer le compte de ${p.name}`,
                        'Ses sorties, ses plans et ses commentaires seront effacés définitivement.',
                        'Supprimer le compte',
                        async () => {
                          await api('people/remove', { id: p.id });
                          await crowd();
                        },
                      ),
                  },
                  'Supprimer',
                ),
              ),
        ),
      ),
    );
  };
  if (u.admin) crowd().catch(() => {});
  return [
    h('div.head', h('h1', 'Réglages')),
    h(
      'div.folds',
      fold(
        'sorties',
        'watch',
        c
          ? `${c.brand} ${c.error ? 'à vérifier' : 'relié'}${c.synced ? `, mis à jour ${when(c.synced, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}`
          : 'Aucune montre reliée',
        panel(
          'Tes sorties',
          null,
          '',
          c
            ? h(
                'div.stack',
                h(
                  'p',
                  h('b', c.error ? `${c.brand} : à vérifier` : `${c.brand} est relié`),
                  h('span.muted.small', ' ' + (c.synced ? `Mis à jour ${when(c.synced)}` : 'Première synchronisation à venir')),
                ),
                h(
                  'div.row',
                  h('button.btn', { onclick: act(() => sync(true), 'Synchronisation…') }, 'Synchroniser'),
                  c.src === 'garmin' && c.error === 'reconnect' ? h('button.btn.main', { onclick: garminForm }, 'Changer de clé') : null,
                  h(
                    'button.link.danger',
                    {
                      onclick: () => {
                        const e = h('input', { type: 'checkbox' });
                        ask(
                          'Déconnecter ' + c.brand,
                          [
                            c.src === 'garmin'
                              ? 'Foulée efface ta clé. Supprime-la aussi dans Garmin Connect pour qu’elle ne serve plus à personne.'
                              : 'Foulée n’aura plus accès à ton compte COROS.',
                            h('label.check', e, `Effacer aussi les sorties et données ${c.brand} déjà enregistrées ici`),
                          ],
                          'Déconnecter',
                          async () => {
                            await api(c.src + '/disconnect', { erase: e.checked });
                            await quiet();
                          },
                        );
                      },
                    },
                    'Déconnecter',
                  ),
                ),
              )
            : null,
          sourceCard(),
        ),
        !c || !!c.error,
      ),
      fold('claude', 'talk', claudeState(), claudeCard(''), !!S.claude.coach?.error),
      fold('notifications', 'bell', notif, notifCard(notif)),
      h('i.cut'),
      fold(
        'profil',
        'user',
        `${u.name}${lthr ? `, FC au seuil ${lthr} bpm` : ''}`,
        panel(
          'Ton profil',
          null,
          '',
          h(
            'form.stack',
            {
              onsubmit: act(async () => {
                await api('profile', { name: name.value, lthr: lt.value });
                await api('prefs', { crit: cr.value, autopush: +ap.value });
                await quiet();
                toast('Profil enregistré.');
              }),
            },
            F('Prénom', name),
            F('FC au seuil (bpm)', lt, 'Celle que tu tiens environ une heure à fond. Laisse vide pour utiliser celle de ta montre.'),
            F('Noter mes séances selon', cr),
            c?.src === 'coros' ? F('Envoyer mes séances à COROS automatiquement', ap, 'À l’ouverture de l’appli.') : null,
            h('button.btn.main', 'Enregistrer'),
          ),
        ),
      ),
      fold('reperes', 'bike', levelsState(), levelsCard('')),
      fold('chaussures', 'shoe', shoes[0], shoePanel(''), shoes[1]),
      fold(
        'meteo',
        'sun',
        city ? city.n : 'Ville à choisir',
        panel(
          'Météo',
          null,
          '',
          h(
            'div.row.between',
            h('p', city ? city.n : 'Choisis ta ville pour voir la météo et le meilleur créneau de tes prochaines séances.'),
            h('button.btn', { onclick: cityForm }, city ? 'Changer' : 'Choisir ma ville'),
          ),
        ),
      ),
      h('i.cut'),
      fold('personal-coaching', 'aim', coachingState(), coachingPanel('')),
      fold('partage', 'share', shareState(), sharePanel('')),
      u.admin
        ? fold(
            'groupe',
            'users',
            group,
            panel(
              'Ton groupe',
              null,
              '',
              h(
                'div.stack',
                people,
                h('button.btn', { onclick: act(() => link({}, 'Inviter quelqu’un')) }, 'Inviter quelqu’un'),
                h('p.small.muted', 'Tu vois l’entraînement d’un membre seulement s’il l’accepte, et il peut arrêter quand il veut.'),
              ),
            ),
          )
        : null,
      fold(
        'donnees',
        'lock',
        'Export, confidentialité, déconnexion',
        panel(
          'Compte et données',
          null,
          '',
          h(
            'div.stack',
            h(
              'div.row',
              h('a.btn', { href: '/api/export', download: '' }, 'Télécharger mes données'),
              h('button.link', { onclick: privacy }, 'Confidentialité'),
            ),
            h(
              'div.row',
              h(
                'button.btn',
                {
                  onclick: act(async () => {
                    if (S.push) await N.off().catch(() => {});
                    await api('logout', {});
                    await bye();
                    gate();
                  }),
                },
                'Se déconnecter',
              ),
              h('button.link.danger', { onclick: delAccount }, 'Supprimer mon compte'),
            ),
          ),
        ),
      ),
    ),
  ];
}
export const privacy = () =>
  sheet(
    'Confidentialité',
    h(
      'div.stack',
      [
        'Foulée enregistre ton prénom, ton adresse e-mail, tes sorties, ton plan, ton ressenti et, si tu relies COROS ou Garmin, tes données de forme, de sommeil et de fréquence cardiaque.',
        'Ces données servent uniquement à afficher et adapter ton entraînement. Elles ne sont ni vendues, ni utilisées pour de la publicité. Il n’y a aucun outil de mesure d’audience.',
        'Elles ne sortent de Foulée que si tu le demandes. Si tu relies Claude ou actives le coach, tes séances, ta fréquence cardiaque, ton sommeil, ton plan et tes messages au coach sont envoyés à Anthropic pour te répondre. Si tu choisis une ville, ton navigateur demande la météo à Open-Meteo. Si tu actives les notifications, leur texte chiffré passe par le service de ton navigateur.',
        'Les autres membres du groupe ne voient pas tes données. La personne qui gère Foulée voit ton prénom, ton adresse e-mail, ta date d’inscription et si une montre est reliée. Elle voit ton plan ou ta forme dans l’appli seulement si tu l’acceptes, et tu peux arrêter à tout moment. Si tu invites un coach, il voit et fait seulement ce que tu as choisi dans Personal coaching ; si tu l’autorises à utiliser Claude, ces données sont envoyées à Anthropic avec son compte. Elle gère aussi le serveur, chez Cloudflare, et peut techniquement accéder à la base. Les accès à COROS et à Claude, et la clé Garmin, y sont enregistrés chiffrés.',
        'Les positions GPS de tes sorties ne sont pas enregistrées sur le serveur : le tracé est chargé depuis ta montre quand tu ouvres une sortie, et reste sur ton appareil jusqu’à ta déconnexion. Tes adresses favorites et tes itinéraires le sont, dans ton compte. Le journal technique du serveur garde quelques jours les adresses des pages demandées et les messages d’erreur.',
        'Ton téléphone garde une copie du dernier affichage pour ouvrir Foulée sans réseau. Elle est effacée quand tu te déconnectes.',
        'Tes données restent tant que ton compte existe. Tu peux les télécharger, retirer ton accord en déconnectant ta montre ou Claude, ou tout supprimer dans les réglages. Pour toute question, écris à la personne qui t’a invité. Tu peux aussi saisir la CNIL.',
        'Les conseils de Foulée et les commentaires de Claude sont des repères d’entraînement, pas un avis médical. Claude peut se tromper.',
      ].map(x => h('p', x)),
    ),
  );
function delAccount() {
  const p = h('input', { type: 'password', autocomplete: 'current-password' });
  const d = sheet(
    'Supprimer ton compte',
    h(
      'form.stack',
      {
        onsubmit: act(async () => {
          await api('account/delete', { key: await derive_(S.user.email, p.value) });
          d.close();
          await bye();
          gate();
          toast('Ton compte et tes données sont supprimés.');
        }),
      },
      h('p', 'Ton compte, tes sorties, tes plans et les commentaires seront effacés définitivement.'),
      F('Mot de passe', p),
      h('button.btn.danger.wide', 'Supprimer définitivement'),
    ),
  );
}
