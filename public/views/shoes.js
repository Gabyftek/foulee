// Chaussures : kilométrage par paire. Une sortie va à la paire choisie à la main, sinon à la plus récente prévue pour ce type de séance.
import { S, M, api, setPref, as } from '../lib/state.js';
import { h, today, act, sheet, F, toast, ask } from '../lib/ui.js';
import { render } from '../lib/nav.js';
import { fKm } from '../lib/plan.js';
import { panel } from './parts.js';
const USE = { E: 'Footings', L: 'Sorties longues', Q: 'Séances rapides', C: 'Courses' };
const pairs = () => S.user.profile.shoes || [];
export function shoeOf(r) {
  if (!r) return null;
  if (r.meta?.shoe !== undefined) return r.meta.shoe || null;
  const L = pairs().filter(s => s.since <= r.date && (!s.off || (s.until && r.date <= s.until)));
  if (!L.length) return null;
  const w = S.workouts.find(x => M[x.id]?.ids.includes(r.id)),
    k = w?.kind || (r.km >= 18 ? 'L' : 'E');
  return (
    L.filter(s => s.use.includes(k))
      .sort((a, b) => (a.since < b.since ? -1 : 1))
      .at(-1)?.id || null
  );
}
export const setShoe = (runs, shoe) => api('runs/shoe', { ids: runs.map(r => r.id), shoe });
const kmOf = s => s.km0 + S.runs.filter(r => shoeOf(r) === s.id).reduce((t, r) => t + r.km, 0);
/* Une ligne pour le menu Réglages : [texte, à surveiller]. */
export function shoeState() {
  const L = pairs().filter(s => !s.off),
    w = L.map(s => [kmOf(s) / s.max, s]).sort((a, b) => b[0] - a[0])[0];
  if (!w) return ['Aucune paire'];
  if (w[0] >= 0.8) return [`${w[1].name} : ${w[0] >= 1 ? 'usée' : 'bientôt usée'}`, true];
  return [L.length > 1 ? `${L.length} paires` : w[1].name];
}
const put = L => setPref({ shoes: L }).then(() => render());

export function shoePanel(cls) {
  if (as) return null;
  const L = pairs(),
    on = L.filter(s => !s.off),
    off = L.filter(s => s.off);
  return panel(
    'Tes chaussures',
    'Le kilométrage se compte tout seul',
    cls,
    on.length
      ? h(
          'ul.shoes',
          on.map(s => {
            const k = kmOf(s),
              r = k / s.max;
            return h(
              'li',
              h(
                'button.pick',
                { type: 'button', onclick: () => shoeForm(s) },
                h('div.row.between', h('b', s.name), h('span.n', h('b', fKm(Math.round(k))), h('span.muted', ` sur ${s.max}`))),
                h('div.meter', h('i', { cls: 'b-' + (r >= 1 ? 'rd' : r >= 0.8 ? 'or' : 'gr'), w: Math.min(100, r * 100) + '%' })),
                h(
                  'span.small',
                  { cls: r >= 0.8 ? 't-or' : 'muted' },
                  r >= 1
                    ? 'Usée : pense à la remplacer.'
                    : r >= 0.8
                      ? `Encore ${Math.round(s.max - k)} km environ : prévois la suite.`
                      : s.use.length
                        ? s.use.map(u => USE[u]).join(', ')
                        : 'À choisir à la main sur chaque sortie',
                ),
              ),
            );
          }),
        )
      : h('p.muted', 'Ajoute ta paire et son kilométrage : Foulée te prévient quand elle s’use.'),
    h('div.row', h('button.btn', { onclick: () => shoeForm() }, 'Ajouter une paire')),
    off.length ? h('p.small.muted', `Rangées : ${off.map(s => `${s.name} (${fKm(Math.round(kmOf(s)))})`).join(', ')}.`) : null,
  );
}
function shoeForm(s) {
  const I = (name, a) => h('input', { name, autocomplete: 'off', ...a }),
    box = Object.entries(USE).map(([k, l]) =>
      h('label.check', h('input', { type: 'checkbox', name: 'use', value: k, checked: s ? s.use.includes(k) : k !== 'C' }), l),
    ),
    save = (x, msg) => async () => {
      await put(s ? pairs().map(y => (y.id === s.id ? x : y)) : [...pairs(), x]);
      d.close();
      toast(msg);
    };
  const d = sheet(
    s ? s.name : 'Ajouter une paire',
    h(
      'form.stack',
      {
        onsubmit: act(async e => {
          const f = new FormData(e.target),
            km0 = +f.get('km0') || 0,
            max = +f.get('max') || 800,
            name = f.get('name').trim();
          if (!name) throw new Error('Donne un nom à cette paire.');
          await save(
            {
              id: s?.id || 's' + Date.now().toString(36),
              name,
              km0,
              max,
              since: f.get('since') || today(),
              use: f.getAll('use'),
              off: false,
            },
            s ? 'Paire modifiée.' : 'Paire ajoutée.',
          )();
        }),
      },
      F('Modèle', I('name', { maxlength: 60, value: s?.name || '', placeholder: 'Pegasus 42' })),
      h(
        'div.two',
        F('Déjà parcourus (km)', I('km0', { type: 'number', min: 0, max: 4000, value: s?.km0 ?? 0 }), 'Avant la date ci-dessous'),
        F('À remplacer vers (km)', I('max', { type: 'number', min: 100, max: 4000, value: s?.max ?? 800 }), 'Souvent 600 à 900'),
      ),
      F('Compter les sorties depuis le', I('since', { type: 'date', value: s?.since || today() })),
      h('fieldset.plain', h('legend', 'Utilisée pour'), box),
      h('button.btn.main.wide', s ? 'Enregistrer' : 'Ajouter'),
      s
        ? h(
            'div.row',
            h(
              'button.btn',
              { type: 'button', onclick: act(save({ ...s, off: true, until: today() }, `${s.name} : rangée.`)) },
              'Ranger cette paire',
            ),
            h(
              'button.btn.danger',
              {
                type: 'button',
                onclick: () =>
                  ask(
                    'Supprimer cette paire',
                    `« ${s.name} » et son kilométrage disparaîtront. Tes sorties ne changent pas.`,
                    'Supprimer',
                    async () => {
                      await put(pairs().filter(x => x.id !== s.id));
                      d.close();
                    },
                  ),
              },
              'Supprimer',
            ),
          )
        : null,
    ),
  );
}
