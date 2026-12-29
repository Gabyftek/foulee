// Discussion avec le coach : l'onglet Coach, et la même conversation sous chaque séance courue.
import { S, load } from '../lib/state.js';
import { h, today, short, act, icon, toast, sheet } from '../lib/ui.js';
import { go, quiet, open } from '../lib/nav.js';
import { addDays } from '../lib/plan.js';
import { still } from '../lib/motion.js';
import { panel, linked } from './parts.js';
import { keyForm } from './settings.js';
import { proposals } from './home.js';
import { draftPanel } from './addplan.js';
import { coachHint } from './coach.js';

let live = null; // réponse en cours : { day, said, text, status }
const kept = {}; // texte commencé, gardé si la page se redessine
const paras = t =>
  t
    .replace(/\*\*|^#+\s*/gm, '')
    .split(/\n+/)
    .filter(x => x.trim())
    .map(x => (/^\s*[-•]\s+/.test(x) ? h('p.li', x.replace(/^\s*[-•]\s+/, '')) : h('p', x)));
const fillAll = () => document.querySelectorAll('.thread').forEach(e => e.fill());
const follow = () => {
  const e = [...document.querySelectorAll('.thread .msg.going')].at(-1);
  if (e && e.offsetHeight < innerHeight * 0.5) e.scrollIntoView({ block: 'nearest', behavior: still() ? 'auto' : 'smooth' });
};
/* Envoie un message et affiche la réponse au fur et à mesure. */
async function send(text, day) {
  if (live) return toast('Laisse-le finir sa réponse.');
  live = { day, said: text, text: '', status: 'Il réfléchit…' };
  fillAll();
  follow();
  const now = Math.floor(Date.now() / 1000);
  let ok = false;
  try {
    const r = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, day }),
    }).catch(() => {
      throw new Error('Pas de connexion au serveur. Vérifie ton réseau.');
    });
    if (r.status === 401) dispatchEvent(new Event('deconnexion'));
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Le coach ne répond pas. Réessaie dans un instant.');
    const rd = r.body.getReader(),
      dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { value, done } = await rd.read().catch(() => {
        throw Object.assign(new Error('La connexion s’est coupée. Sa réponse apparaîtra ici dès qu’elle est prête.'), { cut: true });
      });
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const L = buf.split('\n\n');
      buf = L.pop();
      for (const l of L) {
        const e = JSON.parse(l.slice(5));
        if (e.e) throw new Error(e.e);
        if (e.ok) ok = true;
        if (e.t) {
          live.text += e.t;
          live.status = '';
        }
        if (e.s) live.status = e.s;
      }
      fillAll();
      follow();
    }
    if (!ok) throw Object.assign(new Error('La connexion s’est coupée. Sa réponse apparaîtra ici dès qu’elle est prête.'), { cut: true });
    S.chat.push({ role: 'user', text, day, created: now }, { role: 'assistant', text: live.text, day, created: now + 1 });
  } catch (e) {
    if (!e.cut) kept[day || ''] = text;
    toast(e.message);
  }
  live = null;
  // Une proposition ou un plan a pu arriver avec la réponse.
  const had = S.proposals.length + !!S.draft;
  await load().catch(() => {});
  fillAll();
  if (S.proposals.length + !!S.draft > had)
    [...document.querySelectorAll('.thread > .stack')].at(-1)?.scrollIntoView({ block: 'center', behavior: still() ? 'auto' : 'smooth' });
}
export function askCoach(text, day = null) {
  go('coach');
  setTimeout(() => send(text, day), 350);
}
const bubble = (m, all) =>
  h(
    'div.msg',
    { cls: (m.role === 'user' ? 'me' : 'co') + (m.live ? ' going' : '') },
    all && m.day && m.role === 'user'
      ? h('button.link.small', { type: 'button', onclick: () => open(m.day) }, `Séance du ${short(m.day)}`)
      : null,
    paras(m.text),
    m.status ? h('p.wait', h('i'), h('i'), h('i'), h('span', m.status)) : null,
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
          if (live) return toast('Laisse-le finir sa réponse.');
          put(t);
        },
      },
      ta,
      btn,
    ),
    root = h('div.thread', list, more, chips, form);
  root.fill = () => {
    const L = S.chat.filter(m => !day || m.day === day).slice(day ? -20 : -80),
      mine = live && (!day || live.day === day);
    list.replaceChildren(
      ...L.map(m => bubble(m, !day)),
      ...(mine
        ? [
            bubble({ role: 'user', text: live.said, day: live.day }, !day),
            bubble({ role: 'assistant', text: live.text, status: live.status, live: true }),
          ]
        : []),
    );
    list.hidden = !list.childElementCount;
    // Ce qu'il propose se règle ici même, sous sa réponse.
    more.replaceChildren(...(live || (day && !L.length) ? [] : [...proposals(''), draftPanel('')].filter(Boolean)));
    more.hidden = !more.childElementCount;
    chips.replaceChildren(...(live ? [] : ideas.map(t => h('button.chip', { type: 'button', onclick: () => put(t) }, t))));
    btn.disabled = !!live;
    if (kept[day || ''] && !ta.value) {
      ta.value = kept[day || ''];
      requestAnimationFrame(size);
    }
  };
  root.fill();
  return root;
}

/* ---------- Sans clé : de quoi l'activer, sans quitter la page ---------- */
export const activate = () => {
  const d = sheet(
    'Activer le coach dans Foulée',
    keyForm(() => d.close()),
  );
};
export const activatePanel = (cls, text) =>
  panel(null, null, cls + ' claude slim', h('div.row.between', h('p', text), h('button.btn', { onclick: activate }, 'Activer le coach')));

/* ---------- L'onglet ---------- */
export function vChat() {
  if (!S.claude.key)
    return [
      h('div.head', h('h1', 'Ton coach')),
      panel(
        'Discute avec Claude, ici même',
        'Il connaît ton plan, tes sorties et ta forme',
        'claude gap',
        h(
          'p',
          'Pose-lui tes questions, raconte-lui une séance, demande-lui d’alléger ta semaine. Il répond dans Foulée, et tu valides chaque changement de plan.',
        ),
        keyForm(),
      ),
      linked()
        ? h(
            'p.small.muted.gap',
            'Ton connecteur Claude marche toujours, mais il ne fonctionne que depuis l’appli Claude. Pour qu’il réponde ici, il faut une clé.',
          )
        : null,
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
                          const r = await fetch('/api/chat/clear', { method: 'POST' });
                          if (!r.ok) throw new Error('La discussion n’a pas pu être effacée. Réessaie.');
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
    S.claude.key.error ? h('p.t-or', S.claude.key.error, ' ', h('a', { href: '#reglages/claude' }, 'Voir les réglages')) : null,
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
