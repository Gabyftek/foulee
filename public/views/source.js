// Provenance des sorties : liaison COROS, Garmin ou Intervals.icu, fichiers, synchronisation et envoi vers la montre.
import { addDays } from '../lib/plan.js';
import { S, api, load, toSend, as } from '../lib/state.js';
import { parseFit, readFiles } from '../lib/fit.js';
import { build, keep } from '../lib/trace.js';
import { h, $, today, toast, act, sheet, F } from '../lib/ui.js';
import { quiet, render } from '../lib/nav.js';
import { push } from './parts.js';

export function connectForm() {
  const c = h('input', { type: 'checkbox' });
  sheet(
    'Relier ton compte COROS',
    h(
      'div.stack',
      h('p', 'Foulée va lire et enregistrer :'),
      h(
        'ul.dots',
        [
          'Tes sorties de course : date, distance, durée, fréquence cardiaque, tours et météo',
          'Tes autres sports (vélo, natation, renforcement…) : date, durée, distance, fréquence cardiaque, puissance, dénivelé et tours',
          'Ta forme : VO2max, seuil, charge, récupération et records',
          'Tes nuits : VFC, durée de sommeil et fréquence cardiaque de repos',
        ].map(x => h('li', x)),
      ),
      h(
        'p',
        "Foulée n'enregistre pas les positions GPS de tes sorties sur son serveur. Quand tu ouvres une sortie, son tracé est chargé depuis COROS et gardé sur ton appareil. Elle écrit dans ton calendrier COROS quand tu envoies une séance, ou toute seule si tu actives l'envoi automatique.",
      ),
      h(
        'p.small.muted',
        'Tu te connectes sur le site de COROS. Foulée ne voit jamais ton mot de passe COROS. Tu peux tout déconnecter et effacer dans les réglages.',
      ),
      h('label.check', c, "J'accepte que Foulée enregistre ces données, dont des données de santé, pour suivre mon entraînement."),
      h(
        'button.btn.main.wide',
        {
          onclick: act(async () => {
            if (!c.checked) throw new Error('Coche la case pour continuer.');
            location.href = (await api('coros/connect', { consent: true })).url;
          }, 'Ouverture de COROS…'),
        },
        'Continuer vers COROS',
      ),
    ),
  );
}
export function garminForm() {
  const key = h('input', { type: 'password', autocomplete: 'off', placeholder: 'Colle ta clé ici' }),
    ok = h('input', { type: 'checkbox' }),
    risk = h('input', { type: 'checkbox' });
  const d = sheet(
    'Relier ton compte Garmin',
    h(
      'form.stack',
      {
        onsubmit: act(async () => {
          if (!ok.checked || !risk.checked) throw new Error('Coche les deux cases pour continuer.');
          await api('garmin/connect', { key: key.value.trim(), consent: true, risk: true });
          d.close();
          await quiet();
          toast('Garmin est relié. Je récupère tes sorties…');
          sync(true).catch(e => toast(e.message));
        }, 'Vérification…'),
      },
      h(
        'p',
        'Foulée va lire et enregistrer tes sorties de course (date, distance, durée, fréquence cardiaque, tours), ton sommeil, ta VFC, ta fréquence de repos, ta VO2max et ton seuil. Elle ne peut rien écrire dans ton compte Garmin.',
      ),
      h(
        'p',
        'Pour obtenir ta clé : ouvre la page ci-dessous, connecte-toi à Garmin, crée une clé personnelle (choisis un an), puis copie-la. Garmin ne la montre qu’une fois.',
      ),
      h(
        'a.btn',
        { href: 'https://connect.garmin.com/app/settings/personalApiToken', target: '_blank', rel: 'noopener' },
        'Créer ma clé chez Garmin',
      ),
      F('Ta clé personnelle', key, 'Elle est enregistrée chiffrée et ne s’affiche plus ensuite.'),
      h(
        'div.alert',
        h(
          'div',
          h('b', 'À lire avant de continuer'),
          h(
            'p.small',
            'Garmin réserve cette clé à ton usage personnel, avec tes propres outils. La confier à Foulée, hébergée par la personne qui t’a invité, sort probablement de ses conditions : Garmin peut désactiver la clé. C’est ton compte, à toi de décider.',
          ),
        ),
      ),
      h('label.check', ok, "J'accepte que Foulée enregistre ces données, dont des données de santé, pour suivre mon entraînement."),
      h('label.check', risk, "J'ai lu l'avertissement et je relie quand même mon compte Garmin."),
      h('button.btn.main.wide', 'Relier Garmin'),
    ),
  );
}
/* Pas de filtre sur le type de fichier : Android grise à tort des fichiers valides. Le contenu est vérifié à la lecture. */
const picker = () => {
  const i = h('input', {
    type: 'file',
    multiple: true,
    hidden: true,
    onchange: async () => {
      const files = [...i.files];
      i.value = '';
      if (!files.length) return;
      toast('Lecture des fichiers…');
      const runs = [],
        bad = [];
      for (const f of files) {
        try {
          for (const b of await readFiles(f))
            try {
              const { points, ...x } = parseFit(b, true);
              runs.push(x);
              // Le tracé reste sur cet appareil.
              try {
                await keep(x.id, build(points));
              } catch {}
            } catch (e) {
              bad.push(e.message);
            }
        } catch (e) {
          bad.push(e.message);
        }
      }
      try {
        let n = 0;
        for (let k = 0; k < runs.length; k += 40) n += (await api('import', { runs: runs.slice(k, k + 40) })).added;
        if (runs.length) await quiet();
        toast(
          runs.length
            ? `${n} sortie${n > 1 ? 's' : ''} ajoutée${n > 1 ? 's' : ''}${runs.length - n ? `, ${runs.length - n} déjà présente(s)` : ''}${bad.length ? `, ${bad.length} fichier(s) ignoré(s)` : ''}.`
            : bad[0] || 'Aucune activité trouvée dans ces fichiers.',
        );
      } catch (e) {
        toast(e.message);
      }
    },
  });
  return i;
};
/* Intervals.icu fait le pont avec les montres que Foulée ne sait pas lire directement. */
const out = (url, t) => h('a', { href: url, target: '_blank', rel: 'noopener' }, t);
export function icuForm() {
  const c = h('input', { type: 'checkbox' });
  sheet(
    'Relier Intervals.icu',
    h(
      'div.stack',
      h('p', 'Intervals.icu reçoit les données de ta montre, puis les transmet à Foulée. Sa version gratuite suffit.'),
      h('h3', 'Avec une montre Huawei'),
      h(
        'ol.steps',
        h('li', h('p', 'Crée ton compte sur ', out('https://intervals.icu', 'intervals.icu'), '.')),
        h('li', h('p', 'Dans Settings, puis Connections, relie Huawei Health et choisis de récupérer l’année passée.')),
        h('li', h('p', 'Au même endroit, coche « Upload planned workouts » pour recevoir tes séances sur la montre.')),
        h('li', h('p', 'Dans l’appli Huawei Health, ouvre Moi, puis les services tiers, et active « Health Service Kit ».')),
        h('li', h('p', 'Reviens ici et continue ci-dessous.')),
      ),
      h(
        'p.small.muted',
        'Avec une autre marque, relie-la de la même façon. Les activités venues de Strava ne passent pas : Strava ne le permet pas.',
      ),
      h('h3', 'Ce que Foulée fera'),
      h(
        'ul.dots',
        h('li', 'Lire tes activités : date, distance, durée, fréquence cardiaque, allure, puissance et tours'),
        h('li', 'Lire ta récupération : sommeil, FC au repos, VFC et VO2max'),
        h('li', 'Écrire dans ton calendrier les séances que tu envoies, et retirer seulement celles-là'),
      ),
      h(
        'p.small.muted',
        'Une Huawei reçoit une seule séance de course à la fois : la prochaine, dans les sept jours. Tes positions GPS ne sont pas enregistrées sur le serveur de Foulée.',
      ),
      h('label.check', c, "J'accepte que Foulée enregistre ces données, dont des données de santé, pour suivre mon entraînement."),
      h(
        'button.btn.main.wide',
        {
          onclick: act(async () => {
            if (!c.checked) throw new Error('Coche la case pour continuer.');
            location.href = (await api('icu/connect', { consent: true })).url;
          }, 'Ouverture…'),
        },
        'Continuer sur Intervals.icu',
      ),
    ),
  );
}
/* Une seule fois, par la personne qui gère Foulée. */
function icuSetup() {
  const back = location.origin + '/api/icu/callback';
  sheet(
    'Ouvrir la liaison Intervals.icu',
    h(
      'div.stack',
      h('p', 'À faire une seule fois, par toi qui gères Foulée. Ensuite, chaque membre pourra relier son compte.'),
      h(
        'ol.steps',
        h(
          'li',
          h(
            'p',
            'Connecte-toi à Intervals.icu, puis remplis ',
            out('https://intervals.icu/oauth/apply', 'la demande d’application'),
            '. Nom : Foulée.',
          ),
        ),
        h(
          'li',
          h('p', 'Comme adresse de retour (redirect URI), donne celle-ci :'),
          F('Adresse de retour', h('input', { value: back, readonly: true, onfocus: e => e.target.select() })),
          h(
            'button.btn',
            {
              onclick: act(async () => {
                await navigator.clipboard.writeText(back);
                toast('Adresse copiée.');
              }),
            },
            'Copier l’adresse',
          ),
        ),
        h(
          'li',
          h(
            'p',
            'Après leur accord, ouvre la page de ton application : elle donne un identifiant (client_id) et un secret (client_secret).',
          ),
        ),
        h(
          'li',
          h(
            'p',
            'Dans Cloudflare, ouvre foulee, Settings, puis Variables and Secrets. Ajoute deux secrets, INTERVALS_ID et INTERVALS_SECRET, et déploie.',
          ),
        ),
        h('li', h('p', 'C’est prêt : les membres sans montre reliée voient « Relier Intervals.icu » dans leurs réglages.')),
      ),
      h('p.small.muted', 'Ne montre ce secret à personne, et ne le mets jamais dans GitHub.'),
    ),
  );
}
export function sourceCard() {
  const i = picker();
  return h(
    'div.stack',
    S.link
      ? null
      : h(
          'div.stack',
          h('h3', 'Tu as une COROS'),
          h('p.muted', 'Tes sorties arrivent toutes seules et tes séances partent sur la montre.'),
          h('button.btn.main', { onclick: connectForm }, 'Relier COROS'),
          h('h3', 'Tu as une Garmin'),
          h('p.muted', 'Tes sorties arrivent toutes seules. Les séances passent sur la montre par un fichier.'),
          h('button.btn', { onclick: garminForm }, 'Relier Garmin'),
          S.icuOn || S.user.admin
            ? [
                h('h3', 'Tu as une Huawei, ou une autre montre'),
                h(
                  'p.muted',
                  'Par Intervals.icu, un service gratuit : tes sorties arrivent toutes seules et tes séances de course partent vers la montre.',
                ),
                h('button.btn', { onclick: S.icuOn ? icuForm : icuSetup }, S.icuOn ? 'Relier Intervals.icu' : 'Préparer cette liaison'),
              ]
            : null,
        ),
    h('h3', S.link ? 'Importer un fichier' : 'Une autre montre, ou sans liaison'),
    h(
      'p.muted',
      "Exporte le fichier d'origine d'une activité (depuis le site Garmin Connect, par exemple), puis importe ici le .zip ou le .fit obtenu.",
    ),
    h('button.btn', { onclick: () => i.click() }, 'Importer des activités'),
    i,
    // Qui gère Foulée a souvent déjà sa propre montre : le guide reste accessible.
    S.link && S.user.admin && !S.icuOn
      ? [
          h('h3', 'Montres Huawei et autres marques'),
          h('p.muted', 'Tes membres pourront les relier par Intervals.icu, une fois la liaison préparée par toi.'),
          h('button.btn', { onclick: icuSetup }, 'Préparer cette liaison'),
        ]
      : null,
  );
}

/* ---------- Synchronisation ---------- */
let busy = false;
const pill = on => {
  S.syncing = on;
  $('.live')?.classList.toggle('sync', on);
};
export async function sync(force) {
  if (as) return; // la montre de l'athlète se relève depuis son compte
  const link = S.link;
  if (busy || !link) return;
  // full < 2 : le vélo et la natation n'ont pas encore été relus, inutile d'attendre une heure.
  const due = link.src === 'coros' && link.full < 2 && Date.now() / 1000 - link.synced > 60;
  if (!force && !due && Date.now() / 1000 - link.synced < 3600) return laps().then(autoPush);
  busy = true;
  pill(true);
  try {
    await api(link.src + '/sync', { today: today() });
    await quiet();
  } catch (e) {
    await load().catch(() => {});
    render();
    if (force) throw e;
    return;
  } finally {
    busy = false;
    pill(false);
  }
  if (force) toast('Tes sorties sont à jour.');
  laps().then(autoPush);
}
async function laps() {
  if (busy || !S.link) return;
  const src = S.link.src,
    need =
      (src === 'coros' && S.others.some(o => ['velo', 'natation', 'tri'].includes(o.kind) && o.meta?.sport && !o.meta.at)) ||
      S.runs.some(
        r =>
          !r.of &&
          r.source === src &&
          ((!r.laps && r.date >= addDays(today(), -90)) || (src === 'coros' && !r.meta?.at && r.date >= addDays(today(), -21))),
      );
  if (!need) return;
  busy = true;
  pill(true);
  try {
    // Garmin se lit un fichier à la fois : plus de passages que pour COROS.
    for (let i = 0; i < (src === 'coros' ? 20 : 70); i++) if (!(await api(src + '/laps', { today: today() })).more) break;
    if (!$('dialog[open]')) await quiet();
  } catch {
  } finally {
    busy = false;
    pill(false);
  }
}
/* Envoi automatique, seulement si la personne l'a activé. */
let pushing = false;
async function autoPush() {
  const n = S.user?.profile.autopush;
  if (pushing || !S.sends || S.link.error) return;
  pushing = true;
  let k = 0;
  try {
    // Une séance retirée du plan quitte aussi le calendrier : sinon la montre la proposerait encore.
    if (S.icu?.extra) await api('icu/tidy', { today: today() });
    if (!n) return;
    for (const w of toSend(n).slice(0, 14)) {
      await push(w);
      k++;
    }
  } catch (e) {
    toast(e.message);
  } finally {
    pushing = false;
  }
  if (k) {
    if (!$('dialog[open]')) await quiet();
    toast(`${k} séance${k > 1 ? 's envoyées' : ' envoyée'} dans ${S.link.brand}.`);
  }
}
