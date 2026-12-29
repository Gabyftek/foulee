// Réglages : sorties, profil, Claude, notifications, météo, chaussures, groupe, données.
import { S, ctx, api, load, setPref, forget } from '../lib/state.js';
import { h, toast, act, icon, sheet, F, opt, ask, toggle } from '../lib/ui.js';
import { quiet } from '../lib/nav.js';
import * as N from '../lib/notif.js';
import { panel, linked, openClaude, askPrompt, when } from './parts.js';
import { sourceCard, garminForm, sync } from './source.js';
import { fitOf } from '../lib/context.js';
import { cityForm } from './sky.js';
import { personInfo, sharePanel } from './people.js';
import { shoePanel } from './shoes.js';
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

/* ---------- Claude ---------- */
function claudeCard(cls) {
  const L = S.claude.links,
    K = S.claude.key,
    url = location.origin + '/mcp',
    daily =
      'Crée une tâche planifiée : chaque soir à 21 h, avec le connecteur Foulée, commente mes séances qui ne le sont pas encore. Le dimanche soir, écris aussi le bilan de la semaine.';
  const step = (t, ...k) => h('li', h('b', t), k);
  return panel(
    'Claude, ton coach',
    K ? 'Il commente tes séances et te répond dans Foulée' : 'Pour qu’il commente tes séances et te réponde dans Foulée',
    cls + ' claude',
    K ? keyOn(K) : keyForm(),
    h(
      'details.more',
      h(
        'summary',
        L.length
          ? `Connecteur Claude, relié le ${when(L[0].created, { day: 'numeric', month: 'long' })}`
          : 'Autre façon : depuis l’appli Claude, sans clé',
      ),
      L.length
        ? h(
            'div.stack',
            h('div.row', h('button.btn.main', { onclick: () => openClaude(askPrompt) }, icon('talk'), 'Commenter mes séances')),
            h(
              'p.muted',
              'Tu peux aussi lui parler normalement : « Comment était ma séance d’hier ? », « Allège ma semaine, je suis fatigué ». Ses propositions de changement attendent ton accord sur l’accueil.',
            ),
            h(
              'details.more',
              h('summary', 'Un commentaire chaque soir, sans y penser'),
              h(
                'div.stack',
                h(
                  'p.small.muted',
                  'Avec un abonnement Claude, une tâche planifiée peut le faire toute seule. Colle cette demande dans Claude :',
                ),
                h('p.box.small', daily),
                h('button.btn', { onclick: copy(daily, 'Demande copiée. Colle-la dans Claude.') }, icon('copy'), 'Copier la demande'),
              ),
            ),
            h(
              'button.link.danger',
              {
                onclick: () =>
                  ask(
                    'Déconnecter Claude',
                    'Claude ne pourra plus lire tes séances ni écrire dans Foulée. Ses commentaires déjà écrits restent.',
                    'Déconnecter',
                    async () => {
                      await api('claude/disconnect', {});
                      await quiet();
                    },
                  ),
              },
              'Déconnecter Claude',
            ),
          )
        : h(
            'div.stack',
            h(
              'ol.steps',
              step(
                'Copie l’adresse de Foulée',
                h('div.row', h('code.box', url), h('button.btn', { onclick: copy(url, 'Adresse copiée.') }, icon('copy'), 'Copier')),
              ),
              step(
                'Ajoute-la dans Claude',
                h(
                  'p.muted',
                  'Sur claude.ai ou dans l’appli : Réglages, Connecteurs, le bouton +, puis « Ajouter un connecteur personnalisé ». Donne-lui le nom Foulée et colle l’adresse.',
                ),
                h(
                  'a.btn',
                  { href: 'https://claude.ai/customize/connectors', target: '_blank', rel: 'noopener' },
                  'Ouvrir les connecteurs de Claude',
                ),
              ),
              step('Touche « Connecter »', h('p.muted', 'Tu reviens ici pour donner ton accord, et c’est fini.')),
            ),
            h(
              'p.small.muted',
              'Un compte Claude gratuit suffit. Claude reçoit alors tes séances, ta FC, ton sommeil et ton plan quand tu lui en parles. Rien ne part tant que tu n’as pas donné ton accord.',
            ),
          ),
    ),
  );
}
const MODELS = { 'claude-sonnet-5-6': 'Claude Sonnet, le plus fin', 'claude-haiku-5-5': 'Claude Haiku, le moins cher' };
export function keyForm(after) {
  const k = h('input', { type: 'password', autocomplete: 'off', placeholder: 'sk-ant-…' }),
    m = opt('model', MODELS);
  return h(
    'form.stack',
    {
      onsubmit: act(async () => {
        await api('claude/key', { key: k.value.trim(), model: m.value });
        after?.();
        await quiet(true);
        toast('Ton coach est prêt.');
      }, 'Vérification…'),
    },
    h(
      'ol.steps',
      h(
        'li',
        h('b', 'Crée une clé chez Anthropic'),
        h('a.btn', { href: 'https://platform.claude.com/settings/keys', target: '_blank', rel: 'noopener' }, 'Ouvrir la page des clés'),
      ),
      h('li', h('b', 'Colle-la ici'), h('p.muted', 'Elle est enregistrée chiffrée et ne s’affiche plus ensuite.')),
    ),
    h(
      'details.more',
      h('summary', 'Combien ça coûte ?'),
      h(
        'div.stack',
        h(
          'p.small.muted',
          'L’usage est payé à Anthropic, à part de l’abonnement Claude : un à trois centimes par message ou par avis avec Sonnet, dix fois moins environ avec Haiku. Tu achètes un crédit d’avance, donc pas de mauvaise surprise si tu laisses la recharge automatique coupée.',
        ),
        h('p.small.muted', 'Les abonnements Max et Ultra comprennent un crédit API chaque mois, à réclamer une fois.'),
        h(
          'a.small',
          {
            href: 'https://support.claude.com/en/articles/17154008-monthly-api-credits-for-max-ultra-and-team-plans',
            target: '_blank',
            rel: 'noopener',
          },
          'Réclamer ce crédit',
        ),
      ),
    ),
    F('Clé API', k),
    F('Modèle', m),
    h(
      'p.small.muted',
      'Tes séances, ta fréquence cardiaque, ton sommeil, ton plan et tes messages sont alors envoyés à Anthropic pour qu’il te réponde.',
    ),
    h('button.btn.main.wide', 'Activer le coach'),
  );
}
const keyOn = K =>
  h(
    'div.stack',
    K.error ? h('p.t-or', K.error) : h('p', `Clé enregistrée, avec ${MODELS[K.model]?.split(',')[0] || K.model}.`),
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
      'button.link.danger',
      {
        onclick: () =>
          ask(
            'Retirer la clé API',
            'Foulée effacera ta clé et n’écrira plus de commentaire, et la discussion s’arrête.',
            'Retirer',
            async () => {
              await api('claude/key', { key: null });
              await quiet();
            },
          ),
      },
      'Retirer la clé',
    ),
  );

/* ---------- Notifications ---------- */
function notifCard(cls) {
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
  return panel('Notifications', null, cls, box);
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
      'div.grid',
      h('div.c6', { id: 'claude' }, claudeCard('')),
      notifCard('c6'),
      panel(
        'Tes sorties',
        null,
        'c6',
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
                            : "Foulée n'aura plus accès à ton compte COROS.",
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
      panel(
        'Ton profil',
        null,
        'c6',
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
          c?.src === 'coros' ? F('Envoyer mes séances à COROS automatiquement', ap, "À l'ouverture de l'appli.") : null,
          h('button.btn.main', 'Enregistrer'),
        ),
      ),
      shoePanel('c6'),
      panel(
        'Météo',
        null,
        'c6',
        h(
          'div.row.between',
          h('p', city ? city.n : 'Choisis ta ville pour voir la météo et le meilleur créneau de tes prochaines séances.'),
          h('button.btn', { onclick: cityForm }, city ? 'Changer' : 'Choisir ma ville'),
        ),
      ),
      sharePanel('c6'),
      u.admin
        ? panel(
            'Ton groupe',
            null,
            'c6',
            h(
              'div.stack',
              people,
              h('button.btn', { onclick: act(() => link({}, "Inviter quelqu'un")) }, "Inviter quelqu'un"),
              h('p.small.muted', 'Tu vois l’entraînement d’un membre seulement s’il l’accepte, et il peut arrêter quand il veut.'),
            ),
          )
        : null,
      panel(
        'Tes données',
        null,
        'c6',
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
  ];
}
export const privacy = () =>
  sheet(
    'Confidentialité',
    h(
      'div.stack',
      [
        'Foulée enregistre ton prénom, ton adresse e-mail, tes sorties, ton plan, ton ressenti et, si tu relies COROS ou Garmin, tes données de forme, de sommeil et de fréquence cardiaque.',
        "Ces données servent uniquement à afficher et adapter ton entraînement. Elles ne sont ni vendues, ni utilisées pour de la publicité. Il n'y a aucun outil de mesure d'audience.",
        'Elles ne sortent de Foulée que si tu le demandes. Si tu relies Claude, ou si tu ajoutes une clé API, tes séances, ta fréquence cardiaque, ton sommeil, ton plan et tes messages au coach sont envoyés à Anthropic pour te répondre. Si tu choisis une ville, ton navigateur demande la météo à Open-Meteo. Si tu actives les notifications, leur texte chiffré passe par le service de ton navigateur.',
        'Les autres membres du groupe ne voient pas tes données. La personne qui gère Foulée voit ton prénom, ton adresse e-mail, ta date d’inscription et si une montre est reliée. Elle voit ton plan ou ta forme dans l’appli seulement si tu l’acceptes, et tu peux arrêter à tout moment. Elle gère aussi le serveur, chez Cloudflare, et peut techniquement accéder à la base. Les accès à COROS et à Claude, et la clé Garmin, y sont enregistrés chiffrés.',
        "Les positions GPS de tes sorties ne sont pas enregistrées. Tes adresses favorites et tes itinéraires le sont, dans ton compte. Le journal technique du serveur garde quelques jours les adresses des pages demandées et les messages d'erreur.",
        'Ton téléphone garde une copie du dernier affichage pour ouvrir Foulée sans réseau. Elle est effacée quand tu te déconnectes.',
        "Tes données restent tant que ton compte existe. Tu peux les télécharger, retirer ton accord en déconnectant ta montre ou Claude, ou tout supprimer dans les réglages. Pour toute question, écris à la personne qui t'a invité. Tu peux aussi saisir la CNIL.",
        "Les conseils de Foulée et les commentaires de Claude sont des repères d'entraînement, pas un avis médical. Claude peut se tromper.",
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
