// Connexion, création de compte, et accord donné à Claude.
import { api } from '../lib/state.js';
import { h, $, F, act, icon } from '../lib/ui.js';
import { privacy } from './settings.js';
import { inviteOf } from './coaching.js';
let begin = () => {};
export const onEnter = f => (begin = f);
export const logo = () =>
  h('span.logo', h('svg', { viewBox: '0 0 40 40', 'aria-hidden': 'true' }, h('path', { d: 'M9 28V22M16 28V14M23 28V18M30 28V10' })));
export async function derive_(email, pw) {
  const e = new TextEncoder(),
    k = await crypto.subtle.importKey('raw', e.encode(pw), 'PBKDF2', false, ['deriveBits']),
    b = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt: e.encode('foulee:' + email.trim().toLowerCase()), iterations: 600000 },
      k,
      256,
    );
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}
export async function gate(mode, info) {
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  info ||= await api('session');
  const m = location.hash.match(/^#(invitation|reset|coaching)=([\w-]+)/),
    side = m?.[1] === 'coaching' ? await inviteOf(m[2]).catch(e => ({ lost: e.message })) : null,
    keep = /^#(claude|plan|seance|semaine|coaching)[=/]/.test(location.hash) ? location.hash : '';
  mode ||= m && !side ? (m[1] === 'reset' ? 'reset' : 'new') : info.first ? 'new' : 'in';
  const N = (n, a) => h('input', { name: n, required: true, ...a }),
    err = h('p.err', { role: 'alert' }),
    first = info.first,
    code = m?.[2];
  const f = h(
    'form.stack.panel',
    {
      onsubmit: async e => {
        e.preventDefault();
        err.textContent = '';
        const b = f.querySelector('button.main'),
          v = Object.fromEntries(new FormData(f));
        try {
          if (mode !== 'in' && v.pw.length < 10) throw new Error('Choisis un mot de passe de 10 caractères minimum.');
          if (mode === 'new' && !v.ok) throw new Error('Coche la case pour continuer.');
          b.disabled = true;
          await api(mode === 'new' ? 'signup' : mode === 'reset' ? 'reset' : 'login', {
            email: v.email,
            name: v.name,
            code: code || v.code,
            coaching: !!side,
            consent: !!v.ok,
            key: await derive_(v.email, v.pw),
          });
          history.replaceState(null, '', '/' + (side && mode === 'new' ? '' : keep));
          await begin();
        } catch (x) {
          err.textContent = x.message;
          b.disabled = false;
        }
      },
    },
    first && !info.ready
      ? h('p.err', "Réglages manquants : ajoute SETUP_CODE et TOKEN_KEY (32 caractères minimum) dans les secrets de l'hébergement.")
      : null,
    mode === 'new' ? F('Prénom', N('name', { autocomplete: 'given-name', maxlength: 60 })) : null,
    F('Adresse e-mail', N('email', { type: 'email', autocomplete: 'username' })),
    F(
      mode === 'reset' ? 'Nouveau mot de passe' : 'Mot de passe',
      N('pw', { type: 'password', autocomplete: mode === 'in' ? 'current-password' : 'new-password' }),
      mode === 'in' ? null : '10 caractères minimum',
    ),
    mode === 'new' && !code ? F(first ? "Code d'installation" : "Code d'invitation", N('code', { autocomplete: 'off' })) : null,
    mode === 'new'
      ? h(
          'label.check',
          h('input', { type: 'checkbox', name: 'ok' }),
          h(
            'span',
            "J'accepte que mes données d'entraînement soient enregistrées pour faire fonctionner Foulée. ",
            h('button.link', { type: 'button', onclick: privacy }, 'Lire le détail'),
          ),
        )
      : null,
    err,
    h('button.btn.main.wide', mode === 'new' ? 'Créer mon compte' : mode === 'reset' ? 'Changer le mot de passe' : 'Se connecter'),
    side?.admin && mode === 'in'
      ? h('button.btn.wide', { type: 'button', onclick: () => gate('new', info) }, 'Je n’ai pas de compte : en créer un')
      : null,
    mode === 'in'
      ? h('p.small.muted', "Mot de passe oublié ? Demande un nouveau lien à la personne qui t'a invité.")
      : !first
        ? h(
            'button.link',
            {
              type: 'button',
              onclick: () => {
                if (!side) history.replaceState(null, '', '/');
                gate('in', info);
              },
            },
            "J'ai déjà un compte",
          )
        : null,
  );
  $('#app').replaceChildren(
    h(
      'div.gate.fresh',
      h(
        'header',
        logo(),
        h('h1', 'Foulée'),
        h(
          'p',
          first
            ? 'Crée le premier compte. Tu pourras ensuite inviter tes proches.'
            : side
              ? side.lost ||
                `${side.name} t’invite comme coach. ${side.admin || mode === 'new' ? 'Connecte-toi, ou crée ton compte.' : 'Connecte-toi pour accepter. Sans compte, demande d’abord une invitation à la personne qui gère Foulée.'}`
              : keep.startsWith('#claude')
                ? 'Connecte-toi pour relier Claude à ton compte.'
                : 'Ton entraînement de course, du plan à la montre.',
        ),
      ),
      f,
    ),
  );
}

/* Claude demande l'accès : la personne voit ce qu'il pourra faire, puis accepte ou refuse. */
export function consent(id, name) {
  const reply = ok =>
    act(
      async () => {
        const { url } = await api('claude/approve', { id, ok });
        location.href = url;
        await new Promise(r => setTimeout(r, 4000));
      },
      ok ? 'Connexion…' : null,
    );
  $('#app').replaceChildren(
    h(
      'div.gate.fresh',
      h(
        'header',
        h('div.pair', logo(), icon('r'), h('span.logo.vi', icon('talk'))),
        h('h1', 'Relier Claude'),
        h('p', `Au compte Foulée de ${name}`),
      ),
      h(
        'div.panel.stack',
        h('h2', 'Claude pourra'),
        h(
          'ul.dots',
          [
            'Lire tes sorties, ton plan, ton ressenti, ta forme, ta fréquence cardiaque et ton sommeil',
            'Écrire des commentaires sur tes séances et tes semaines',
            'Te proposer des changements de plan, que tu acceptes ou refuses',
          ].map(x => h('li', x)),
        ),
        h('h2', 'Il ne pourra pas'),
        h(
          'ul.dots',
          [
            'Changer ton plan sans ton accord',
            'Envoyer une séance vers ta montre',
            'Voir ton mot de passe, ou le compte de quelqu’un qui ne t’a pas donné son accord',
          ].map(x => h('li', x)),
        ),
        h(
          'p.small.muted',
          'Ces données, dont des données de santé, sont envoyées à Anthropic quand Claude les lit. Tu peux couper l’accès à tout moment dans les réglages de Foulée. Après ton accord, tu retournes sur claude.ai.',
        ),
        h('p.note', 'Accepte seulement si tu viens de demander cette connexion depuis Claude. Si quelqu’un t’a envoyé ce lien, refuse.'),
        h('button.btn.main.wide', { onclick: reply(true) }, 'Autoriser Claude'),
        h('button.btn.wide', { onclick: reply(false) }, 'Refuser'),
      ),
    ),
  );
}
