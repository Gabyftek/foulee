// Discussion avec le coach : l'onglet Coach, et la même conversation sous chaque séance courue.
import { S, api, load } from '../lib/state.js';
import { h, today, short, act, icon, toast, sheet, F } from '../lib/ui.js';
import { go, quiet, open } from '../lib/nav.js';
import { addDays } from '../lib/plan.js';
import { TASK } from '../lib/context.js';
import { still } from '../lib/motion.js';
import { panel, linked } from './parts.js';
import { proposals } from './home.js';
import { draftPanel } from './addplan.js';
import { coachHint } from './coach.js';

const kept = {}; // texte commencé, gardé si la page se redessine
let sending = null, // message en route, pas encore noté par le serveur
  timer = null;
const paras = t =>
  t
    .replace(/\*\*|^#+\s*/gm, '')
    .replace(/ ([?!:;»])/g, '\u00a0$1')
    .split(/\n+/)
    .filter(x => x.trim())
    .map(x => (/^\s*[-•]\s+/.test(x) ? h('p.li', x.replace(/^\s*[-•]\s+/, '')) : h('p', x)));
const fillAll = () => document.querySelectorAll('.thread').forEach(e => e.fill());
const last = () => {
  const e = [...document.querySelectorAll('.thread .msg')].at(-1);
  e?.scrollIntoView({ block: e.offsetHeight < innerHeight * 0.5 ? 'nearest' : 'start', behavior: still() ? 'auto' : 'smooth' });
};
/* ---------- Attendre une réponse ---------- */
async function look() {
  if (document.hidden) return;
  if (!S.asks?.length) {
    clearInterval(timer);
    timer = null;
    return;
  }
  const r = await api('asks').catch(() => null);
  if (!r) return;
  const gone = S.asks.filter(a => !r.asks.some(x => x.id === a.id));
  S.asks = r.asks;
  if (gone.some(a => a.kind === 'member')) {
    // La fiche du membre est peut-être ouverte : elle se met à jour sur place.
    await quiet(true);
    dispatchEvent(new Event('coach'));
    return;
  }
  if (!gone.length) return tick();
  if (gone.some(a => a.kind !== 'chat')) return quiet(true);
  await load().catch(() => {});
  fillAll();
  last();
}
/* Les lignes d'attente avancent sans redessiner la page. */
const tick = () => document.querySelectorAll('.wait-l').forEach(e => e.fill());
const watch = () => {
  timer ||= setInterval(look, 4000);
};
export const asked = (kind, k) => (S.asks || []).find(a => a.kind === kind && (k === undefined || a.k === k));
/* Où en est une demande, et de quoi relancer si rien ne vient. */
export function waitLine(kind, k) {
  if (!S.peek) watch();
  const e = h('div.wait-l', { 'aria-live': 'polite' });
  let was = '';
  e.fill = () => {
    const a = asked(kind, k),
      age = a ? Date.now() / 1000 - a.created : 0,
      st = !a ? 'envoi' : age > 300 ? 'long' : a.taken ? 'lu' : age > 25 ? 'reveil' : 'envoi';
    if (st === was) return;
    was = st;
    if (st !== 'long')
      return e.replaceChildren(
        h(
          'p.wait',
          h('i'),
          h('i'),
          h('i'),
          h(
            'span',
            st === 'lu'
              ? kind === 'plan'
                ? 'Il écrit ton plan…'
                : 'Il a lu, il te répond…'
              : st === 'reveil'
                ? 'Il se prépare. Tu peux quitter Foulée, sa réponse arrivera ici.'
                : 'Je préviens ton coach…',
          ),
        ),
      );
    e.replaceChildren(
      h('p', a.taken ? 'Il a lu ta demande, mais n’a pas répondu.' : 'Ton coach ne s’est pas réveillé.'),
      h(
        'p.small.muted',
        'Ouvre ta tâche dans Claude pour voir ce qui bloque, le plus souvent une autorisation à donner au connecteur Foulée.',
      ),
      h(
        'div.row',
        h(
          'button.btn',
          {
            type: 'button',
            onclick: act(async () => {
              await api('asks/retry', {});
              S.asks = (await api('asks')).asks;
              tick();
            }, 'Relance…'),
          },
          'Relancer',
        ),
        h('a.btn', { href: 'https://claude.ai/code/routines', target: '_blank', rel: 'noopener' }, 'Voir la tâche'),
        h(
          'button.link',
          {
            type: 'button',
            onclick: act(async () => {
              const m = kind === 'chat' && S.chat.filter(m => m.role === 'user').at(-1);
              await api('asks/cancel', { id: a.id });
              if (m) kept[a.k] = m.text;
              await quiet(true);
            }),
          },
          'Annuler',
        ),
      ),
    );
  };
  e.fill();
  return e;
}
async function send(text, day) {
  sending = { role: 'user', text, day };
  fillAll();
  last();
  try {
    await api('chat', { text, day });
  } catch (e) {
    kept[day || ''] = text;
    toast(e.message);
  }
  sending = null;
  await load().catch(() => {});
  fillAll();
  last();
}
export function askCoach(text, day = null) {
  go('coach');
  setTimeout(() => send(text, day), 350);
}
const busy = () => !!sending || !!asked('chat');
const bubble = (m, all) =>
  h(
    'div.msg',
    { cls: m.role === 'user' ? 'me' : 'co' },
    all && m.day && m.role === 'user'
      ? h('button.link.small', { type: 'button', onclick: () => open(m.day) }, `Séance du ${short(m.day)}`)
      : null,
    paras(m.text),
  );
/* day : seulement ce qui concerne cette séance. Sans lui, toute la conversation. */
export function thread(day, ideas) {
  const list = h('div.msgs', { role: 'log', 'aria-label': 'Discussion avec le coach' }),
    more = h('div.stack'),
    chips = h('div.chips'),
    ta = h('textarea', {
      rows: 1,
      maxlength: 2000,
      placeholder: day ? 'Parle-lui de cette séance…' : 'Écris à ton coach…',
      'aria-label': 'Ton message au coach',
      enterkeyhint: 'send',
      oninput: () => {
        kept[day || ''] = ta.value;
        size();
      },
      onkeydown: e => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(hover: hover)').matches) {
          e.preventDefault();
          form.requestSubmit();
        }
      },
    }),
    btn = h('button.btn.main.round', { 'aria-label': 'Envoyer' }, icon('send')),
    size = () => {
      ta.style.height = 'auto';
      ta.style.height = Math.min(ta.scrollHeight + 2, 150) + 'px';
    },
    put = t => {
      kept[day || ''] = '';
      ta.value = '';
      size();
      send(t, day);
    },
    form = h(
      'form.say',
      {
        onsubmit: e => {
          e.preventDefault();
          const t = ta.value.trim();
          if (!t) return ta.focus();
          if (busy()) return toast('Attends sa réponse, ou annule ta demande.');
          put(t);
        },
      },
      ta,
      btn,
    ),
    root = h('div.thread', list, more, chips, form);
  root.fill = () => {
    const L = [...S.chat, ...(sending ? [sending] : [])].filter(m => !day || m.day === day).slice(day ? -20 : -80),
      a = asked('chat'),
      mine = busy() && (!day || (sending ? sending.day : a.k) === day);
    list.replaceChildren(...L.map(m => bubble(m, !day)), ...(mine ? [h('div.msg.co', waitLine('chat'))] : []));
    list.hidden = !list.childElementCount;
    // Ce qu'il propose se règle ici même, sous sa réponse.
    more.replaceChildren(...(busy() || (day && !L.length) ? [] : [...proposals(''), draftPanel('')].filter(Boolean)));
    more.hidden = !more.childElementCount;
    chips.replaceChildren(...(busy() ? [] : ideas.map(t => h('button.chip', { type: 'button', onclick: () => put(t) }, t))));
    btn.disabled = busy();
    if (kept[day || ''] && !ta.value) {
      ta.value = kept[day || ''];
      requestAnimationFrame(size);
    }
  };
  root.fill();
  return root;
}

/* ---------- Activation : une tâche du compte Claude, que Foulée réveille ---------- */
const copy = (txt, msg) =>
  act(async () => {
    await navigator.clipboard.writeText(txt);
    toast(msg);
  });
export function setup(after) {
  const url = h('input', { autocomplete: 'off', placeholder: 'https://api.anthropic.com/v1/…/fire', inputmode: 'url' }),
    token = h('input', { type: 'password', autocomplete: 'off', placeholder: 'sk-ant-oat…' }),
    mcp = location.origin + '/mcp',
    ok = linked(),
    step = (t, ...k) => h('li', h('b', t), k);
  return h(
    'form.stack',
    {
      onsubmit: act(async () => {
        await api('claude/hook', { url: url.value.trim(), token: token.value.trim() });
        after?.();
        await quiet(true);
        go('coach');
        toast('Ton coach est réveillé. Il t’écrit son premier message.');
      }, 'Essai avec Claude…'),
    },
    h(
      'ol.steps',
      step(
        ok ? 'Foulée est reliée à Claude' : 'Relie Foulée à Claude',
        ok
          ? h('p.muted', 'C’est déjà fait.')
          : [
              h('p.muted', 'Dans Claude, ajoute un connecteur personnalisé nommé Foulée avec cette adresse, puis touche « Connecter ».'),
              h(
                'div.row',
                h('button.btn', { type: 'button', onclick: copy(mcp, 'Adresse copiée.') }, icon('copy'), 'Copier l’adresse'),
                h('a.btn', { href: 'https://claude.ai/customize/connectors', target: '_blank', rel: 'noopener' }, 'Ouvrir les connecteurs'),
              ),
            ],
      ),
      step(
        'Autorise ses outils',
        h(
          'p.muted',
          'Dans les connecteurs de Claude, ouvre Foulée et règle ses outils sur « Toujours autoriser ». Sinon Claude attend ton accord et ne répond pas.',
        ),
        ok
          ? h('a.btn', { href: 'https://claude.ai/customize/connectors', target: '_blank', rel: 'noopener' }, 'Ouvrir les connecteurs')
          : null,
      ),
      step(
        'Crée la tâche dans Claude',
        h('p.muted', 'Plus simple sur ordinateur, ou dans le navigateur du téléphone. Nouvelle tâche, puis :'),
        h(
          'ul.dots',
          h('li', 'colle la consigne copiée ici'),
          h('li', 'déclencheur : API'),
          h('li', 'modèle : Sonnet, pour ménager ton abonnement'),
          h('li', 'dépôt : n’importe lequel des tiens, il ne sera pas modifié'),
          h('li', 'connecteurs : garde seulement Foulée'),
        ),
        h(
          'div.row',
          h('button.btn', { type: 'button', onclick: copy(TASK, 'Consigne copiée.') }, icon('copy'), 'Copier la consigne'),
          h('a.btn', { href: 'https://claude.ai/code/routines', target: '_blank', rel: 'noopener' }, 'Ouvrir les tâches'),
        ),
      ),
      step(
        'Colle son adresse et son jeton',
        h('p.muted', 'Claude affiche le jeton une seule fois, à la création. L’adresse est dans le déclencheur API de la tâche.'),
        F('Adresse', url),
        F('Jeton', token, 'Enregistré chiffré. Il ne sert qu’à réveiller cette tâche.'),
      ),
    ),
    h('button.btn.main.wide', 'Activer le coach'),
    h(
      'p.small.muted',
      'Il faut un abonnement Claude payant, Pro ou plus. Chaque demande compte dans ses limites. Pour ne jamais payer plus, laisse les crédits d’usage désactivés dans Claude. Tes séances, ta fréquence cardiaque, ton sommeil, ton plan et tes messages sont lus par Claude, chez Anthropic.',
    ),
  );
}
export const activate = () => {
  const d = sheet(
    'Activer le coach',
    setup(() => d.close()),
  );
};
export const activatePanel = (cls, text) =>
  panel(null, null, cls + ' claude slim', h('div.row.between', h('p', text), h('button.btn', { onclick: activate }, 'Activer le coach')));

/* ---------- L'onglet ---------- */
export function vChat() {
  if (!S.claude.coach)
    return [
      h('div.head', h('h1', 'Ton coach')),
      panel(
        'Discute avec Claude, ici même',
        'Avec ton abonnement Claude, sans supplément',
        'claude gap',
        h(
          'p',
          'Écris-lui dans Foulée : il se réveille, lit tes séances et te répond ici, en une ou deux minutes environ. Tu valides chaque changement de plan.',
        ),
        setup(),
      ),
    ];
  const t = today(),
    ran = S.runs.some(r => r.date === t || r.date === addDays(t, -1));
  return [
    h(
      'div.head',
      h('h1', 'Ton coach'),
      S.chat.length
        ? h(
            'button.link.danger',
            {
              onclick: () => {
                const d = sheet(
                  'Effacer la discussion',
                  h(
                    'div.stack',
                    h('p', 'Tous vos messages seront effacés. Les commentaires de séance et ton plan restent.'),
                    h(
                      'button.btn.danger',
                      {
                        onclick: act(async () => {
                          await api('chat/clear', {});
                          d.close();
                          await quiet(true);
                          toast('Discussion effacée.');
                        }),
                      },
                      'Effacer',
                    ),
                  ),
                );
              },
            },
            'Effacer',
          )
        : null,
    ),
    coachHint(),
    S.claude.coach.error ? h('p.t-or', S.claude.coach.error, ' ', h('a', { href: '#reglages/claude' }, 'Voir les réglages')) : null,
    S.chat.length
      ? null
      : panel(
          null,
          null,
          'claude',
          h('p.cl-r', `Bonjour ${S.user.name}. De quoi veux-tu parler ?`),
          h('p.muted', 'Je connais ton plan, tes sorties et ta forme. Je peux aussi te proposer un changement, que tu acceptes ou non.'),
        ),
    h(
      'div.talk',
      thread(null, [
        ran ? 'Comment était ma dernière séance ?' : 'Comment va ma forme ?',
        'Que penses-tu de ma semaine ?',
        'Je suis fatigué, on allège ?',
        ...(S.plan?.raceDate >= t ? ['Mon objectif est-il réaliste ?'] : []),
      ]),
    ),
    h('p.small.muted.fine', 'Claude peut se tromper et ne remplace pas un médecin.'),
  ];
}
