// Provenance des sorties : liaison COROS ou Garmin, fichiers, synchronisation et envoi vers la montre.
import { addDays } from '../lib/plan.js';
import { S, api, load, toSend, as } from '../lib/state.js';
import { parseFit, readFiles } from '../lib/fit.js';
import { build, keep } from '../lib/trace.js';
import { h, $, today, toast, act, sheet, F } from '../lib/ui.js';
import { quiet, render } from '../lib/nav.js';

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
        'Foulée n’enregistre pas les positions GPS de tes sorties sur son serveur. Quand tu ouvres une sortie, son tracé est chargé depuis COROS et gardé sur ton appareil. Elle écrit dans ton calendrier COROS quand tu envoies une séance, ou toute seule si tu actives l’envoi automatique.',
      ),
      h(
        'p.small.muted',
        'Tu te connectes sur le site de COROS. Foulée ne voit jamais ton mot de passe COROS. Tu peux tout déconnecter et effacer dans les réglages.',
      ),
      h('label.check', c, 'J’accepte que Foulée enregistre ces données, dont des données de santé, pour suivre mon entraînement.'),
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
      h('label.check', ok, 'J’accepte que Foulée enregistre ces données, dont des données de santé, pour suivre mon entraînement.'),
      h('label.check', risk, 'J’ai lu l’avertissement et je relie quand même mon compte Garmin.'),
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
        ),
    h('h3', S.link ? 'Importer un fichier' : 'Une autre montre, ou sans liaison'),
    h(
      'p.muted',
      'Exporte le fichier d’origine d’une activité (depuis le site Garmin Connect, par exemple), puis importe ici le .zip ou le .fit obtenu.',
    ),
    h('button.btn', { onclick: () => i.click() }, 'Importer des activités'),
    i,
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
  // Une erreur affichée est revérifiée à chaque ouverture : elle a pu se régler seule.
  const due = link.src === 'coros' && (link.error || link.full < 2) && Date.now() / 1000 - link.synced > 60;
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
    for (let i = 0; i < (src === 'garmin' ? 70 : 20); i++) if (!(await api(src + '/laps', { today: today() })).more) break;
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
  if (!n || pushing || !S.coros || S.coros.error) return;
  pushing = true;
  let k = 0;
  try {
    for (const w of toSend(n).slice(0, 14)) {
      await api('coros/push', { id: w.id, today: today() });
      k++;
    }
  } catch (e) {
    toast(e.message);
  } finally {
    pushing = false;
  }
  if (k) {
    if (!$('dialog[open]')) await quiet();
    toast(`${k} séance${k > 1 ? 's envoyées' : ' envoyée'} dans COROS.`);
  }
}
