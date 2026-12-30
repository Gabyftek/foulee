// Ligne météo d'une séance à venir, et choix de la ville.
import { S, setPref, as } from '../lib/state.js';
import { h, today, nf, act, icon, sheet, toast } from '../lib/ui.js';
import { forecast, pick, cities } from '../lib/weather.js';
import { render } from '../lib/nav.js';
import { diffDays } from '../lib/plan.js';
/* full : avec les conseils et la courbe des heures. */
export function skyLine(date, full) {
  const n = diffDays(today(), date),
    c = S.user.profile.city;
  if (as || n < 0 || n > 13) return null;
  if (!c) return full ? h('p.small', h('button.link.flush', { onclick: cityForm }, 'Afficher la météo de tes séances')) : null;
  const box = h('div.sky', h('span.muted.small', 'Météo…'));
  forecast(c)
    .then(d => {
      const w = pick(d, date, n === 0 ? Math.min(21, new Date().getHours()) : 6);
      if (!w) return box.remove();
      box.replaceChildren(
        icon(w.icon),
        h(
          'div',
          h('b', `${nf(w.t)} °C, ${w.sky.toLowerCase()}`),
          h(
            'span.small.muted',
            `Meilleur créneau : ${w.h} h à ${w.h + 2} h. Vent ${nf(w.w)} km/h${w.p >= 10 ? `, pluie ${nf(w.p)} %` : ''}. ${c.n.split(',')[0]}.`,
          ),
          full ? w.tips.map(t => h('span.small.t-or', t)) : null,
        ),
      );
    })
    .catch(() => box.remove());
  return box;
}
export function cityForm() {
  const q = h('input', { placeholder: 'Lyon', autocomplete: 'address-level2', maxlength: 60 }),
    out = h('div.stack', { 'aria-live': 'polite' });
  const d = sheet(
    'Météo de tes séances',
    h(
      'form.stack',
      {
        onsubmit: act(async () => {
          if (q.value.trim().length < 2) throw new Error('Écris le nom de ta ville.');
          const L = await cities(q.value.trim());
          out.replaceChildren(
            ...(L.length
              ? L.map(c =>
                  h(
                    'button.pick',
                    {
                      type: 'button',
                      onclick: act(async () => {
                        await setPref({ city: { n: c.n, lat: c.lat, lon: c.lon } });
                        d.close();
                        render();
                        toast(`Météo réglée sur ${c.n.split(',')[0]}.`);
                      }),
                    },
                    h('b', c.n),
                    h('span.small.muted', c.sub),
                  ),
                )
              : [h('p.muted', 'Aucune ville trouvée. Vérifie l’orthographe.')]),
          );
          return false;
        }),
      },
      h('label.f', 'Ville où tu cours', q),
      h('button.btn.main.wide', 'Chercher'),
      out,
      h(
        'p.small.muted',
        'Prévisions Open-Meteo. Ton téléphone les demande directement : Open-Meteo reçoit la ville et ton adresse IP, rien d’autre.',
      ),
      S.user.profile.city
        ? h(
            'button.link.danger',
            {
              type: 'button',
              onclick: act(async () => {
                await setPref({ city: null });
                d.close();
                render();
              }),
            },
            'Ne plus afficher la météo',
          )
        : null,
    ),
  );
}
