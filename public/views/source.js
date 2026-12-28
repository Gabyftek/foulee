// Provenance des sorties : liaison COROS, fichiers, synchronisation et envoi vers la montre.
import { addDays } from '../lib/plan.js';
import { S, api, load, toSend } from '../lib/state.js';
import { parseFit, readFiles } from '../lib/fit.js';
import { h, $, today, toast, act, sheet } from '../lib/ui.js';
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
          'Ta forme : VO2max, seuil, charge, récupération et records',
          'Tes nuits : VFC, durée de sommeil et fréquence cardiaque de repos',
        ].map(x => h('li', x)),
      ),
      h(
        'p',
        "Foulée n'enregistre pas tes positions GPS. Elle écrit dans ton calendrier COROS quand tu envoies une séance, ou toute seule si tu actives l'envoi automatique.",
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
              runs.push(parseFit(b));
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
    S.coros
      ? null
      : h(
          'div.stack',
          h('h3', 'Tu as une COROS'),
          h('p.muted', 'Tes sorties arrivent toutes seules et tes séances partent sur la montre.'),
          h('button.btn.main', { onclick: connectForm }, 'Relier COROS'),
        ),
    h('h3', S.coros ? 'Importer un fichier' : 'Tu as une Garmin ou une autre montre'),
    h(
      'p.muted',
      "Sur le site Garmin Connect, ouvre une activité, puis choisis d'exporter le fichier d'origine. Importe ici le .zip ou le .fit obtenu.",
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
  if (busy || !S.coros) return;
  if (!force && Date.now() / 1000 - S.coros.synced < 3600) return laps().then(autoPush);
  busy = true;
  pill(true);
  try {
    await api('coros/sync', { today: today() });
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
  if (busy) return;
  const need = S.runs.some(
    r => r.source === 'coros' && ((!r.laps && r.date >= addDays(today(), -90)) || (!r.meta?.at && r.date >= addDays(today(), -21))),
  );
  if (!need) return;
  busy = true;
  pill(true);
  try {
    for (let i = 0; i < 20; i++) if (!(await api('coros/laps', { today: today() })).more) break;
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
