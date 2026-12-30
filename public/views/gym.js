// Renforcement : choisir, composer, planifier, suivre pas à pas et noter une séance.
import * as G from '../lib/gym.js';
import { S, D, api, as } from '../lib/state.js';
import { h, today, short, fDate, fTime, act, icon, toast, sheet, full, ask, F, opt, toggle, addDays } from '../lib/ui.js';
import { open, quiet, render } from '../lib/nav.js';
import { pop, still } from '../lib/motion.js';
import { monday } from '../lib/plan.js';
import { panel } from './parts.js';
import { stepper } from './edit.js';

const plural = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;
const bare = ({ title, items, why }) => ({ title, items: structuredClone(items), ...(why ? { why } : {}) });
const brief = g => `${g.min || G.minutes(g.items)} min, ${plural(g.items.length, 'exercice')}`;

/* ---------- Choisir ---------- */
export function gymPick(d) {
  const done = [...S.gym].filter(g => D.G[g.id]).sort((a, b) => (a.date < b.date ? 1 : -1)),
    known = new Set([...S.models, ...G.READY].map(g => g.title)),
    old = done.filter(g => !known.has(g.title) && known.add(g.title)).slice(0, 4),
    go = g => () => {
      box.close();
      gymForm(g, d);
    },
    row = (g, sub) =>
      h('button.pick', { type: 'button', onclick: go(bare(g)) }, h('b', g.title), h('span.small.muted', `${brief(g)}. ${sub}`)),
    part = (t, L) => (L.length ? [h('h3', t), L] : null);
  const box = sheet(
    'Séance de renforcement',
    h(
      'div.stack',
      h('button.btn.main.wide', { type: 'button', onclick: go(null) }, icon('plus'), 'Composer la mienne'),
      part(
        'Tes modèles',
        S.models.map(g => row(g, G.zonesOf(g.items).slice(0, 2).join(', '))),
      ),
      part(
        'Déjà faites',
        old.map(g => row(g, `Le ${short(g.date)}`)),
      ),
      part(
        'Prêtes à faire',
        G.READY.map(g => row(g, `${g.need}. ${g.why}`)),
      ),
    ),
  );
}

/* ---------- Composer ---------- */
/* Ajouter un exercice : liste par zone, ou nom libre. */
function exoPick(add) {
  const name = h('input', { type: 'text', maxlength: 80, placeholder: 'Son nom', 'aria-label': 'Nom de l’exercice' }),
    d = sheet(
      'Ajouter un exercice',
      h(
        'div.stack',
        Object.entries(G.ZONES).map(([z, l]) => [
          h('h3', l),
          h(
            'div.chips',
            G.EXOS.filter(e => e.zone === z).map(e =>
              h(
                'button.chip',
                {
                  type: 'button',
                  onclick: () => {
                    d.close();
                    add({ n: e.n, sets: 3, ...(e.u === 's' ? { s: 40 } : { r: 12 }), rest: 45, ...(e.side ? { side: true } : {}) });
                  },
                },
                e.n,
              ),
            ),
          ),
        ]),
        h(
          'form.stack',
          {
            onsubmit: e => {
              e.preventDefault();
              if (!name.value.trim()) return;
              d.close();
              add({ n: name.value.trim(), sets: 3, r: 12, rest: 45 });
            },
          },
          F('Un autre exercice', name),
          h('button.btn.wide', 'Ajouter'),
        ),
      ),
    );
}
/* g : séance à modifier, ou point de départ sans identifiant. d : jour proposé. */
export function gymForm(g, d) {
  const nw = !g?.id,
    items = structuredClone(g?.items || []),
    title = h('input', { value: g?.title || '', maxlength: 80, placeholder: 'Titre de la séance', 'aria-label': 'Titre' }),
    date = h('input', { type: 'date', value: g?.date || d || today() }),
    rep = opt('rep', {
      1: 'Une seule fois',
      4: 'Chaque semaine, 4 semaines',
      8: 'Chaque semaine, 8 semaines',
      12: 'Chaque semaine, 12 semaines',
    }),
    sum = h('p.g-sum', { 'aria-live': 'polite' }),
    list = h('div.blks'),
    txt = h('textarea', {
      rows: 6,
      'aria-label': 'Séance en texte',
      placeholder: 'Squat 3 x 12 à 20 kg, repos 1 min\nPlanche 3 x 45 s, repos 30 s',
    }),
    said = h('p.small', { 'aria-live': 'polite' });
  let on = null,
    dirty = false,
    model = false;
  const touch = () => {
    dirty = true;
    tell();
  };
  const tell = () =>
    sum.replaceChildren(
      items.length
        ? h('span', h('b.n', `${G.minutes(items)} min`), ` environ. ${G.zonesOf(items).slice(0, 3).join(', ')}`)
        : h('span.muted', 'Ajoute un premier exercice.'),
    );
  const block = (it, i) => {
    const e = G.exo(it.n),
      label = h('span.blk-s'),
      put = () => {
        label.replaceChildren(h('b', it.n), h('small.n', G.line(it).slice(it.n.length + 3)));
        touch();
      },
      tool = (ic, n, fn, off) => h('button.ib.sm', { type: 'button', 'aria-label': n, title: n, disabled: off, onclick: fn }, icon(ic)),
      shift = k => {
        items.splice(i, 1);
        items.splice(i + k, 0, it);
        touch();
        draw();
      };
    label.replaceChildren(h('b', it.n), h('small.n', G.line(it).slice(it.n.length + 3)));
    const time = !!it.s;
    return h(
      'div.blk.k-ye',
      { cls: on === it ? 'on' : '' },
      h(
        'button.blk-t',
        {
          type: 'button',
          'aria-expanded': String(on === it),
          onclick: () => {
            on = on === it ? null : it;
            draw();
          },
        },
        label,
        icon(on === it ? 'check' : 'tune'),
      ),
      on === it
        ? [
            h(
              'div.blk-b',
              e ? h('p.small.muted', e.tip) : null,
              h(
                'div.g-two',
                stepper('Séries', 'rep', it.sets, v => ((it.sets = v), put())),
                time
                  ? stepper('Durée', 's', it.s, v => ((it.s = v), put()))
                  : stepper('Répétitions', 'reps', it.r, v => ((it.r = v), put())),
                stepper('Repos', 'rest', it.rest || 0, v => ((it.rest = v), put())),
                stepper('Charge en kg', 'kg', it.kg || 0, v => {
                  if (v) it.kg = v;
                  else delete it.kg;
                  put();
                }),
              ),
              toggle('Compter en temps', time, v => {
                if (v) {
                  delete it.r;
                  it.s = 40;
                } else {
                  delete it.s;
                  it.r = 12;
                }
                touch();
                draw();
              }),
              toggle('Un côté après l’autre', it.side, v => {
                if (v) it.side = true;
                else delete it.side;
                put();
              }),
            ),
            h(
              'div.blk-f',
              tool('up1', 'Monter', () => shift(-1), i === 0),
              tool('down1', 'Descendre', () => shift(1), i === items.length - 1),
              tool('trash', 'Supprimer', () => {
                items.splice(i, 1);
                on = null;
                touch();
                draw();
              }),
            ),
          ]
        : null,
    );
  };
  const draw = () => list.replaceChildren(...items.map(block));
  const add = it => {
    if (items.length >= 30) return toast('Trente exercices au plus.');
    items.push(it);
    on = it;
    touch();
    draw();
    list.lastChild.scrollIntoView({ block: 'center', behavior: still() ? 'auto' : 'smooth' });
  };
  let tw;
  txt.addEventListener('input', () => {
    clearTimeout(tw);
    tw = setTimeout(readText, 400);
  });
  const readText = () => {
    if (!txt.value.trim()) return said.replaceChildren();
    const r = G.parse(txt.value);
    said.className = 'small ' + (r.bad.length || !r.items.length ? 't-or' : 't-gr');
    said.replaceChildren(
      r.bad.length
        ? `Pas compris : « ${r.bad[0]} »`
        : r.items.length
          ? `Compris : ${plural(r.items.length, 'exercice')}.`
          : 'Écris un exercice par ligne, avec ses séries.',
    );
    if (!r.bad.length && r.items.length) {
      items.splice(0, items.length, ...r.items);
      on = null;
      touch();
      draw();
    }
  };
  const store = act(async () => {
    document.activeElement?.blur?.();
    if (tw && txt.closest('details').open) {
      clearTimeout(tw);
      readText();
      if (said.classList.contains('t-or')) throw new Error(said.textContent);
    }
    if (!date.value) throw new Error('Choisis une date.');
    const s = { ...(g || {}), title: title.value.trim() || G.zonesOf(items)[0] || 'Renforcement', items },
      n = nw ? +rep.value : 1;
    await api('gym/save', { session: s, dates: Array.from({ length: n }, (_, i) => addDays(date.value, 7 * i)) });
    if (model && !as) await api('gym/save', { session: bare(s), model: true });
    dirty = false;
    box.close();
    S.pick = null;
    await quiet();
    toast(n > 1 ? `${n} séances ajoutées, une par semaine.` : nw ? 'Séance ajoutée.' : 'Séance modifiée.');
    if (location.hash.startsWith('#seance/') && !location.hash.endsWith(date.value)) open(date.value);
  });
  const mine = S.models.find(m => m.title === g?.title);
  const box = full(nw ? 'Nouveau renforcement' : 'Modifier le renforcement', {
    dirty: () => dirty,
    action: h('button.btn.main', { type: 'button', onclick: store }, nw ? 'Ajouter' : 'Enregistrer'),
    top: sum,
    body: [
      F('Titre', title),
      h('div', { cls: nw ? 'two' : '' }, F('Date', date), nw ? F('Répéter', rep) : null),
      h('h3', 'Exercices'),
      list,
      h('button.btn.wide', { type: 'button', onclick: () => exoPick(add) }, icon('plus'), 'Ajouter un exercice'),
      h(
        'details.more',
        {
          ontoggle: e => {
            if (e.target.open && document.activeElement !== txt) txt.value = items.map(G.line).join('\n');
          },
        },
        h('summary', 'Écrire ou coller la séance en texte'),
        h('div.stack.top', txt, said, h('p.small.muted', 'Un exercice par ligne : séries, répétitions ou durée, charge, repos.')),
      ),
      mine
        ? h(
            'button.link.danger',
            {
              type: 'button',
              onclick: act(async () => {
                await api('gym/delete', { id: mine.id });
                await quiet();
                toast('Modèle supprimé. Tes séances déjà prévues restent en place.');
              }),
            },
            'Retirer de mes modèles',
          )
        : toggle('Garder dans mes modèles', false, v => (model = v), 'Pour la retrouver la prochaine fois'),
      nw
        ? null
        : h(
            'div.row',
            h('button.btn.danger', { type: 'button', onclick: () => drop(g, () => ((dirty = false), box.close())) }, 'Supprimer'),
          ),
    ],
  });
  tell();
  draw();
}
function drop(g, then) {
  const next = S.gym.filter(x => x.title === g.title && x.date > g.date && !D.G[x.id]),
    kill = ids => async () => {
      await api('gym/delete', { ids });
      then?.();
      S.pick = null;
      await quiet();
      toast(ids.length > 1 ? `${ids.length} séances supprimées.` : 'Séance supprimée.');
    };
  const d = ask(
    'Supprimer cette séance',
    `« ${g.title} » du ${fDate(g.date, { day: 'numeric', month: 'long' })}.`,
    'Supprimer',
    kill([g.id]),
  );
  if (next.length)
    d.querySelector('.stack').append(
      h(
        'button.link.danger',
        {
          type: 'button',
          onclick: act(async () => {
            await kill([g.id, ...next.map(x => x.id)].slice(0, 30))();
            d.close();
          }),
        },
        `Supprimer aussi les ${next.length} suivantes`,
      ),
    );
}

/* ---------- Page d'une séance ---------- */
const scale = (v, pick) =>
  h(
    'div.rpe',
    [...Array(10)].map((_, i) =>
      h(
        'button',
        {
          type: 'button',
          'aria-label': `Effort ${i + 1} sur 10`,
          'aria-pressed': String(v === i + 1),
          onclick: e => {
            const b = e.currentTarget;
            b.parentNode.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
            pop(b);
            pick(i + 1);
          },
        },
        i + 1,
      ),
    ),
  );
const saveDone = (g, done, note) => api('gym/save', { session: { ...g, done, note } });
export const gymList = items =>
  h(
    'ol.g-l',
    items.map(i => {
      const e = G.exo(i.n);
      return h(
        'li',
        h('div', h('b', i.n), e ? h('p.small.muted', e.tip) : null),
        h(
          'div.g-q',
          h('b.n', G.qty(i)),
          h(
            'span.small.muted.n',
            [i.kg && `${String(i.kg).replace('.', ',')} kg`, i.rest && `repos ${G.span(i.rest)}`].filter(Boolean).join(', '),
          ),
        ),
      );
    }),
  );
export function gymPanels(g) {
  const d = D.G[g.id],
    w = d?.watch,
    sec = d?.sec || w?.sec,
    half = resume(g),
    n = h('textarea', { rows: 2, maxlength: 1000, placeholder: 'Charges, sensations, ce qui était trop facile…' });
  n.value = g.note || '';
  let rpe = g.done?.rpe;
  const mark = () => ({ ...(g.done || { at: Math.floor(Date.now() / 1000), sec: 0 }), rpe });
  return [
    h(
      'section.panel.hero.k-ye',
      { cls: 'c7', 'data-hero': g.date },
      h('p.lb', d ? 'Renforcement fait' : 'Renforcement'),
      h('h1', g.title),
      g.why ? h('p.muted', g.why) : null,
      h(
        'dl.facts.n',
        h('div', h('dt', d && sec ? 'Durée' : 'Durée prévue'), h('dd', sec ? fTime(sec) : `${g.min} min`)),
        h(
          'div',
          h('dt', 'Séries'),
          h(
            'dd',
            g.items.reduce((x, i) => x + i.sets, 0),
          ),
        ),
        d?.rpe ? h('div', h('dt', 'Effort'), h('dd', `${d.rpe} / 10`)) : null,
        w?.hr ? h('div', h('dt', 'FC moyenne'), h('dd', `${w.hr} bpm`)) : null,
      ),
      sets(g),
      w && !g.done ? h('p.small.muted', 'Reconnue grâce à ta montre.') : null,
      h(
        'div.row',
        !d && g.date <= addDays(today(), 7)
          ? h('button.btn.main.me', { onclick: () => guide(g) }, icon('play'), half ? 'Reprendre' : 'Commencer')
          : null,
        !d && g.date <= today()
          ? h(
              'button.btn.me',
              {
                onclick: act(async () => {
                  await saveDone(g, { at: Math.floor(Date.now() / 1000), sec: 0 }, g.note);
                  await quiet();
                  toast('Séance validée.');
                }),
              },
              icon('check'),
              'Déjà faite',
            )
          : null,
        h('button.btn.ed', { onclick: () => (d ? gymForm(bare(g), today()) : gymForm(g)) }, d ? 'La refaire' : 'Modifier'),
        d ? h('button.link.danger.me', { onclick: () => drop(g) }, 'Supprimer') : null,
      ),
    ),
    panel('Les exercices', G.zonesOf(g.items).slice(0, 3).join(', '), 'c5', gymList(g.items)),
    d && as
      ? g.note
        ? panel(`Le ressenti de ${S.as.name}`, null, 'c7', h('p', g.note))
        : null
      : d
        ? panel(
            'Ton ressenti',
            'De 1, très facile, à 10, maximal',
            'c7',
            scale(rpe, async v => {
              rpe = v;
              try {
                await saveDone(g, mark(), n.value.trim());
                await quiet();
              } catch (e) {
                toast(e.message);
              }
            }),
            h('label.f', 'Notes', n),
            h(
              'div.row',
              h(
                'button.btn',
                {
                  onclick: act(async () => {
                    await saveDone(g, mark(), n.value.trim());
                    await quiet();
                    toast('Enregistré.');
                  }),
                },
                'Enregistrer',
              ),
              g.done && !w
                ? h(
                    'button.link',
                    {
                      onclick: act(async () => {
                        await api('gym/save', { session: { ...g, done: null } });
                        await quiet();
                      }),
                    },
                    'Pas faite, finalement',
                  )
                : null,
            ),
          )
        : null,
  ];
}
/* La séance dessinée : une barre par série, groupées par exercice. */
export const sets = g => {
  const mx = Math.max(...g.items.map(i => i.s || i.r * 3));
  return h(
    'div.g-s',
    { role: 'img', 'aria-label': g.items.map(G.line).join(' ; ') },
    g.items.map(i => {
      const x = h(
        'span',
        Array.from({ length: i.sets }, () => h('i')),
      );
      x.style.flexGrow = i.sets;
      x.style.height = 40 + 60 * ((i.s || i.r * 3) / mx) + '%';
      return x;
    }),
  );
};
/* Une ligne de liste pour l'accueil et les semaines. */
export const gymState = g => {
  const d = D.G[g.id];
  return d ? (d.rpe ? `effort ${d.rpe}/10` : 'faite') : g.date < today() ? 'non faite' : null;
};

/* ---------- Suivi pas à pas ---------- */
const KEY = 'renfo-en-cours';
function resume(g) {
  try {
    const x = JSON.parse(localStorage.getItem(KEY) || 'null');
    return x?.id === g.id && Date.now() - x.t < 3 * 3600e3 && x.n === g.items.length ? x : null;
  } catch {
    return null;
  }
}
let audio;
/* Bip court : le téléphone est souvent posé au sol, hors de vue. */
const beep = (f = 660, ms = 120) => {
  try {
    audio ||= new AudioContext();
    audio.resume?.();
    const o = audio.createOscillator(),
      v = audio.createGain(),
      t = audio.currentTime;
    o.frequency.value = f;
    v.gain.setValueAtTime(0.18, t);
    v.gain.exponentialRampToValueAtTime(0.001, t + ms / 1000);
    o.connect(v).connect(audio.destination);
    o.start(t);
    o.stop(t + ms / 1000);
  } catch {}
};
export function guide(g) {
  const L = G.script(g.items),
    was = resume(g),
    t0 = was?.start || Date.now(),
    sound = { on: localStorage.getItem('renfo-son') !== '0' };
  let i = Math.min(was?.i || 0, L.length - 1),
    end = 0, // fin du compte à rebours
    left = null, // temps restant quand il est en pause
    lead = false, // cinq secondes pour se placer
    raf = 0,
    lastS = null,
    lock = null,
    over = false;
  const face = h('div.gd'),
    bar = h('div.gd-p', { 'aria-hidden': 'true' }),
    d = h(
      'dialog.gd-d',
      {
        'aria-label': g.title,
        oncancel: e => {
          e.preventDefault();
          quit();
        },
        onclose: () => {
          cancelAnimationFrame(raf);
          clearInterval(tick);
          lock?.release?.().catch(() => {});
          document.removeEventListener('visibilitychange', wake);
          d.remove();
          if (!over) render();
        },
      },
      h(
        'header',
        h('button.x', { type: 'button', 'aria-label': 'Quitter', onclick: () => quit() }, '×'),
        h('b', g.title),
        h(
          'button.link',
          {
            type: 'button',
            'aria-pressed': String(sound.on),
            onclick: e => {
              sound.on = !sound.on;
              localStorage.setItem('renfo-son', sound.on ? '1' : '0');
              e.currentTarget.textContent = sound.on ? 'Son activé' : 'Son coupé';
              e.currentTarget.setAttribute('aria-pressed', String(sound.on));
            },
          },
          sound.on ? 'Son activé' : 'Son coupé',
        ),
      ),
      bar,
      face,
    );
  const wake = async () => {
    if (document.hidden || over) return;
    try {
      lock = await navigator.wakeLock?.request('screen');
    } catch {}
  };
  const keep = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ id: g.id, i, start: t0, t: Date.now(), n: g.items.length }));
    } catch {}
  };
  const quit = () => {
    if (over || i === 0) return d.close();
    ask('Arrêter la séance', 'Tu pourras la reprendre là où tu en es pendant trois heures.', 'Arrêter', () => d.close(), false);
  };
  const note = (f, ms, buzz) => {
    if (sound.on) beep(f, ms);
    navigator.vibrate?.(buzz);
  };
  const setsBar = () =>
    bar.replaceChildren(
      ...g.items.map((it, k) => {
        const x = h(
          'span',
          Array.from({ length: it.sets }, (_, s) => {
            const at = L[i],
              past = k < at.i || (k === at.i && (s + 1 < at.set || (s + 1 === at.set && at.k === 'rest')));
            return h('i', { cls: past ? 'ok' : k === at.i && s + 1 === at.set ? 'on' : '' });
          }),
        );
        x.style.flexGrow = it.sets;
        return x;
      }),
    );
  const clock = h('b.gd-n.n', { role: 'timer' }),
    line = h('i'),
    pause = h('button.btn', { type: 'button', onclick: () => hold() }, 'Pause');
  let total = 1;
  const run = s => {
    total = s;
    end = Date.now() + s * 1000;
    left = null;
    lastS = null;
    pause.textContent = 'Pause';
    frame();
  };
  const hold = () => {
    if (left == null) {
      left = Math.max(0, end - Date.now());
      pause.textContent = 'Reprendre';
    } else {
      end = Date.now() + left;
      left = null;
      pause.textContent = 'Pause';
      frame();
    }
  };
  /* L'heure fait foi : le compte reste juste même si l'écran s'est éteint. */
  const frame = () => {
    cancelAnimationFrame(raf);
    if (over || left != null || !end) return;
    const ms = end - Date.now(),
      s = Math.ceil(ms / 1000);
    if (ms <= 0) {
      end = 0;
      return ring();
    }
    if (s !== lastS) {
      clock.textContent = s >= 60 ? fTime(s) : s;
      if (s <= 3 && lastS != null) note(520, 90, 20);
      lastS = s;
    }
    line.style.transform = `scaleX(${ms / 1000 / total})`;
    raf = requestAnimationFrame(frame);
  };
  const tick = setInterval(() => document.hidden && frame(), 500);
  const ring = () => {
    note(880, 260, [60, 40, 60]);
    if (lead) {
      lead = false;
      return show();
    }
    step(1);
  };
  const step = k => {
    const from = L[i];
    i += k;
    if (i >= L.length) return finish();
    i = Math.max(0, i);
    keep();
    // Se remettre en place avant un effort chronométré qui n'est pas précédé d'un repos.
    lead = L[i].k === 'go' && !!L[i].it.s && k > 0 && from.k === 'go';
    show();
  };
  const show = (idle = false) => {
    const x = L[i],
      it = x.it,
      e = G.exo(it.n);
    end = 0;
    cancelAnimationFrame(raf);
    setsBar();
    face.className = 'gd ' + (x.k === 'rest' ? 'rest' : 'go');
    const nx = L.slice(i + 1).find(y => y.k === 'go'),
      back = i ? h('button.link', { type: 'button', onclick: () => step(-1) }, 'Revenir') : h('span'),
      foot = (...b) => h('div.gd-f', b, h('div.row.between', back, h('button.link', { type: 'button', onclick: () => step(1) }, 'Passer')));
    if (x.k === 'rest') {
      face.replaceChildren(
        h(
          'div.gd-c',
          h('p.gd-k', 'Repos'),
          clock,
          h('div.gd-b', line),
          h('p', 'Ensuite : ', h('b', x.next.n), `, ${G.line(x.next).slice(x.next.n.length + 3)}`),
        ),
        foot(
          h(
            'div.duo',
            pause,
            h(
              'button.btn',
              {
                type: 'button',
                onclick: () => {
                  total += 15;
                  if (left == null) end += 15000;
                  else left += 15000;
                },
              },
              '+ 15 s',
            ),
          ),
        ),
      );
      return run(x.s);
    }
    const head = [h('p.gd-k', `Série ${x.set} sur ${it.sets}${x.side ? `, ${x.side.toLowerCase()}` : ''}`), h('h1', it.n)];
    const tip = h('p.gd-t', e?.tip || '', it.kg ? h('b.n', ` ${String(it.kg).replace('.', ',')} kg`) : null);
    if (it.s && !idle) {
      face.replaceChildren(
        h('div.gd-c', head, lead ? h('p', 'Mets-toi en place') : null, clock, h('div.gd-b', line), tip),
        foot(pause, h('button.btn.main', { type: 'button', onclick: () => step(1) }, 'Série faite')),
      );
      return run(lead ? 5 : it.s);
    }
    face.replaceChildren(
      h(
        'div.gd-c',
        head,
        h('b.gd-n.n', it.s ? G.span(it.s) : it.r, it.s ? null : h('small', 'répétitions')),
        tip,
        nx ? h('p.small', `Ensuite : ${nx.it === it ? (nx.side ? nx.side.toLowerCase() : 'la même') : nx.it.n}`) : null,
      ),
      foot(
        it.s
          ? h(
              'button.btn.main',
              {
                type: 'button',
                onclick: () => {
                  lead = true;
                  show();
                },
              },
              'Démarrer',
            )
          : h('button.btn.main', { type: 'button', onclick: () => (note(700, 60, 15), step(1)) }, 'Série faite'),
      ),
    );
  };
  const finish = () => {
    over = true;
    cancelAnimationFrame(raf);
    const sec = Math.round((Date.now() - t0) / 1000),
      n = h('textarea', { rows: 2, maxlength: 1000, placeholder: 'Charges, sensations…' });
    n.value = g.note || '';
    let rpe;
    bar.replaceChildren();
    note(990, 400, [80, 50, 80, 50, 160]);
    face.className = 'gd end';
    face.replaceChildren(
      h(
        'div.gd-c.stack',
        h('h1', 'Séance terminée'),
        h('b.gd-n.n', fTime(sec)),
        h('p', 'Quel effort, de 1, très facile, à 10, maximal ?'),
        scale(null, v => (rpe = v)),
        h('label.f', 'Notes', n),
      ),
      h(
        'div.gd-f',
        h(
          'button.btn.main',
          {
            type: 'button',
            onclick: act(async () => {
              await saveDone(
                g,
                { at: Math.floor(Date.now() / 1000), sec: Math.min(sec, 21600), rpe, sets: g.items.map(x => x.sets) },
                n.value.trim(),
              );
              localStorage.removeItem(KEY);
              d.close();
              await quiet();
              toast('Séance enregistrée.');
            }, 'Enregistrement…'),
          },
          'Enregistrer',
        ),
      ),
    );
  };
  document.body.append(d);
  d.showModal();
  document.addEventListener('visibilitychange', wake);
  wake();
  show(true);
}
/* Renfo d'une semaine : fait et prévu. */
export const gymWeek = m => {
  const L = S.gym.filter(g => monday(g.date) === m);
  return { n: L.length, did: L.filter(g => D.G[g.id]).length };
};
