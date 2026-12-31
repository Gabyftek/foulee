// Point d'entrée : navigation, transitions, démarrage.
import { S, api, load, recall, forget, setPref, as, enter, mayEdit } from './lib/state.js';
import { h, $, today, toast, act, icon } from './lib/ui.js';
import { bind } from './lib/nav.js';
import { swap, reveal, settled, touch } from './lib/motion.js';
import { pager } from './lib/pager.js';
import { addDays, diffDays, monday } from './lib/plan.js';
import { sync } from './views/source.js';
import { gate, logo, onEnter, consent } from './views/gate.js';
import { vToday } from './views/home.js';
import { vDay } from './views/day.js';
import { vPlan, folded } from './views/plan.js';
import { vRuns } from './views/runs.js';
import { vProg } from './views/progress.js';
import { vRoutes } from './views/routes.js';
import { vWeek } from './views/week.js';
import { vChat } from './views/chat.js';
import { vSet } from './views/settings.js';
import { importForm, openShared } from './views/addplan.js';
import { bar, acceptForm, ended } from './views/coaching.js';

const TABS = {
  jour: ['Tableau de bord', 'day', vToday, 'Accueil'],
  plan: ['Plan', 'plan', vPlan],
  coach: ['Coach', 'talk', vChat],
  seances: ['Séances', 'runs', vRuns],
  progres: ['Progrès', 'prog', vProg],
  reglages: ['Réglages', 'set', vSet],
};
// Chez un athlète, les réglages et les itinéraires restent les siens.
if (as) delete TABS.reglages;
const ORDER = Object.keys(TABS),
  isDate = d => /^\d{4}-\d\d-\d\d$/.test(d || '') && !Number.isNaN(Date.parse(d));
/* Où l'adresse nous mène : { k: page, d: date éventuelle, at: endroit de la page }. */
const cur = () => {
  const [k, d] = location.hash.slice(1).split('/');
  if (k === 'seance' && isDate(d)) return { k, d };
  if (k === 'semaine' && isDate(d)) return { k, d: monday(d) };
  if (k === 'parcours' && !as) return { k };
  return { k: TABS[k] ? k : 'jour', at: TABS[k] ? d : null };
};
const page = c => ['seance', 'semaine', 'parcours'].includes(c.k);
/* La discussion s'ouvre sur les derniers messages. */
const top = k => scrollTo(0, k === 'coach' && document.querySelector('.talk .msg') ? document.documentElement.scrollHeight : 0);
let shown = null, // page affichée
  home = 'plan', // onglet d'où l'on a ouvert la page de détail
  hand = null; // carte touchée, pour la transition
const spot = {}; // position de défilement de chaque onglet

/* ---------- Cadre : barre, contenu et onglets, construits une seule fois ---------- */
function shell() {
  document.documentElement.classList.toggle('as', !!as);
  document.documentElement.classList.toggle('ro', !mayEdit());
  const links = cls =>
    h(
      'nav',
      { class: cls, 'aria-label': 'Navigation' },
      ORDER.map(n =>
        h(
          'a',
          {
            href: '#' + n,
            'data-n': n,
            onclick: e => {
              if (cur().k !== n) return;
              e.preventDefault();
              scrollTo({ top: 0, behavior: 'smooth' });
            },
          },
          icon(TABS[n][1]),
          h('span', cls === 'tabs' ? TABS[n][3] || TABS[n][0] : TABS[n][0]),
        ),
      ),
      cls === 'tabs' ? h('i.ind', { 'aria-hidden': 'true' }) : null,
    );
  const main = h('main');
  $('#app').replaceChildren(
    h('header.bar', h('div', h('a.brand', { href: '#jour' }, logo(), h('b', 'Foulée')), links('nav'), h('span.slot')), as ? bar() : null),
    main,
    links('tabs'),
  );
  pager(main, near);
  main.addEventListener('focusout', () => setTimeout(() => S.late && !typing() && quiet(true), 150));
}
const live = () => {
  const c = S.link;
  if (as)
    return h(
      'span.live',
      S.relay?.synced
        ? `${S.relay.brand} ${new Date(S.relay.synced * 1000).toLocaleString('fr-FR', { day: 'numeric', month: 'short' })}`
        : '',
    );
  if (!c) return h('a.live', { cls: 'bad', href: '#reglages' }, 'Relier ma montre');
  const d = c.synced ? new Date(c.synced * 1000) : null;
  return h(
    'button.live',
    { cls: (c.error ? 'bad ' : '') + (S.syncing ? 'sync' : ''), title: 'Synchroniser avec ' + c.brand, onclick: act(() => sync(true)) },
    h('i'),
    h(
      'span',
      c.error
        ? c.brand + ' à vérifier'
        : d
          ? c.brand +
            ' ' +
            d.toLocaleString(
              'fr-FR',
              diffDays(d.toISOString().slice(0, 10), today()) ? { day: 'numeric', month: 'short' } : { hour: '2-digit', minute: '2-digit' },
            )
          : c.brand,
    ),
  );
};
/* Contenu d'une page, avec le lien de retour des pages de détail. */
const body = c =>
  [
    page(c) ? h('a.back', { href: '#' + home }, icon('l'), TABS[home][0]) : null,
    c.k === 'seance' ? vDay(c.d) : c.k === 'semaine' ? vWeek(c.d) : c.k === 'parcours' ? vRoutes() : TABS[c.k][2](),
  ]
    .flat(3)
    .filter(Boolean);
/* La page qu'on atteint en glissant : l'onglet voisin, le jour ou la semaine d'à côté. */
function near(dir) {
  if (!shown || shown.k === 'parcours' || $('dialog[open]')) return null;
  let c;
  if (shown.k === 'seance') c = { k: 'seance', d: addDays(shown.d, dir) };
  else if (shown.k === 'semaine') c = { k: 'semaine', d: addDays(shown.d, 7 * dir) };
  else c = { k: ORDER[ORDER.indexOf(shown.k) + dir] };
  if (!c.k || (c.k === 'semaine' && c.d > monday(today()))) return null;
  return {
    tab: !page(c),
    nodes: () => {
      // Aperçu : rien n'est marqué comme lu ni fêté tant que la page n'est pas atteinte.
      S.peek = true;
      try {
        return body(c);
      } catch {
        return [];
      } finally {
        S.peek = false;
      }
    },
    commit: () => {
      if (!page(shown)) spot[shown.k] = scrollY;
      history.pushState(null, '', '#' + c.k + (c.d ? '/' + c.d : ''));
      paint();
      top(c.k);
      navigator.vibrate?.(8);
    },
  };
}
function paint() {
  const c = cur(),
    main = $('main');
  let now;
  try {
    now = body(c);
  } catch (e) {
    console.error(e);
    api('oops', { where: 'page ' + c.k, msg: `${e.name} ${e.message} ${(e.stack || '').split('\n')[1] || ''}` }).catch(() => {});
    now = [h('div.alert', h('div', h('b', "Cette page n'a pas pu s'afficher"), h('p.small', String(e.message))))];
  }
  // Les volets ouverts le restent quand la page se redessine.
  const was =
    shown && shown.k === c.k && shown.d === c.d ? [...main.querySelectorAll('details.more[open]')].map(d => d.firstChild.textContent) : [];
  main.replaceChildren(...now);
  main.querySelectorAll('details.more').forEach(d => {
    if (was.includes(d.firstChild.textContent)) d.open = true;
  });
  const on = page(c) ? home : c.k;
  document.querySelectorAll('nav a').forEach(a => {
    const me = a.dataset.n === on;
    me ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
    if (a.parentNode.classList.contains('tabs')) return;
    const bar = a.querySelector('.ind');
    if (me && !bar) a.append(h('i.ind'));
    else if (!me) bar?.remove();
  });
  $('nav.tabs').style.setProperty('--i', ORDER.indexOf(on));
  $('.slot').replaceChildren(live());
  document.title =
    (c.k === 'seance' ? 'Séance' : c.k === 'semaine' ? 'Bilan de semaine' : c.k === 'parcours' ? 'Itinéraires' : TABS[c.k][0]) +
    ' · Foulée';
  shown = c;
}
/* Redessine sans bouger la page. fresh : rejoue l'apparition des graphiques. */
function render(o = {}) {
  if (!S.user) return;
  document.documentElement.classList.toggle('ro', !mayEdit());
  if (!$('main')) shell();
  const y = scrollY;
  $('main').classList.remove('fresh');
  paint();
  scrollTo(0, y);
  if (o.fresh) reveal($('main'));
}
const typing = () => {
  const a = document.activeElement;
  return a && $('main')?.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && !/^(checkbox|radio|button)$/.test(a.type);
};
/* Relit les données et redessine, sans interrompre une saisie ni une animation. force : redessine même sans changement. */
async function quiet(force) {
  if (!force || !S.late) {
    const changed = await load();
    if (!changed && !force) return;
  }
  if (typing()) {
    S.late = true;
    return;
  }
  S.late = false;
  await settled();
  render();
}
/* ---------- Changement de page ---------- */
const find = d => [...document.querySelectorAll(`[data-day="${d}"]`)].find(e => e.offsetWidth);
function move() {
  if (!S.user) return;
  const from = shown,
    to = cur();
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  if (!from) return render();
  if (from.k === to.k && from.d === to.d && !to.at) return;
  const inPage = page(from),
    goPage = page(to),
    back = inPage && to.k === home,
    kind = inPage && goPage && from.k === to.k ? 'day' : goPage ? 'open' : back ? 'back' : 'tab';
  if (!inPage) spot[from.k] = scrollY;
  if (goPage && !inPage) home = from.k === 'reglages' ? 'plan' : from.k;
  const dir =
    kind === 'day'
      ? to.d > from.d
        ? 1
        : -1
      : kind === 'tab'
        ? Math.sign(ORDER.indexOf(to.k) - ORDER.indexOf(inPage ? home : from.k)) || 1
        : 1;
  const card = kind === 'open' ? hand || (to.d && find(to.d)) : kind === 'back' ? $('.hero[data-hero]') : null;
  hand = null;
  swap(
    () => {
      paint();
      back && to.k !== 'coach' ? scrollTo(0, spot[to.k] || 0) : top(to.k);
      if (to.at) document.getElementById(to.at)?.scrollIntoView({ block: 'start' });
      reveal($('main'));
    },
    { kind, dir, from: card, to: () => (kind === 'back' ? from.d && find(from.d) : $('.hero[data-hero]')) },
  );
}
const open = (d, el, key) => {
    S.pick = key ? { d, key } : null;
    if (location.hash === '#seance/' + d) return render();
    hand = el || null;
    location.hash = 'seance/' + d;
  },
  week = (d, el) => {
    hand = el || null;
    location.hash = 'semaine/' + d;
  },
  go = (k, o = {}) => {
    if (o.fold) folded.clear();
    if (cur().k === k) {
      swap(
        () => {
          paint();
          scrollTo(0, 0);
          reveal($('main'));
        },
        { kind: 'soft' },
      );
    } else location.hash = k;
  };
bind({ render, go, open, week, quiet });

/* ---------- Adresses spéciales : retour de COROS, demande de Claude, plan partagé ---------- */
async function arrive(hash) {
  const m = hash.match(/^#(coros|claude|plan|partage|coaching|athlete|icu)=(.*)/);
  if (!m) return false;
  const v = decodeURIComponent(m[2]);
  if (m[1] === 'claude') {
    consent(v, S.user.name);
    return true;
  }
  history.replaceState(null, '', '/');
  if (m[1] === 'athlete') {
    enter(v);
    return true;
  }
  if (m[1] === 'coaching') setTimeout(() => acceptForm(v).catch(e => toast(e.message)), 350);
  if (m[1] === 'coros') {
    toast(v === 'ok' ? 'COROS est relié. Je récupère tes sorties…' : v);
    S.fresh = v === 'ok';
  }
  if (m[1] === 'icu') {
    toast(v === 'ok' ? 'Intervals.icu est relié. Je récupère tes sorties…' : v);
    S.fresh = v === 'ok';
  }
  if (m[1] === 'plan') setTimeout(() => openShared(v).catch(e => toast(e.message)), 350);
  if (m[1] === 'partage')
    setTimeout(async () => {
      const c = await caches.open('foulee-partage'),
        r = await c.match('/recu');
      await c.delete('/recu');
      r ? importForm(await r.text()) : toast('Je n’ai pas reçu ce fichier. Choisis-le depuis Foulée.');
    }, 350);
  return false;
}
addEventListener('hashchange', async e => {
  if (!S.user) return;
  const h2 = new URL(e.newURL).hash;
  if (/^#(claude|plan|partage|coaching|athlete)=/.test(h2)) {
    if (!(await arrive(h2))) render();
    return;
  }
  move();
});
addEventListener('deconnexion', async () => {
  await forget();
  shown = null;
  gate();
});
addEventListener('error', e => {
  if (S.user && e.message && !/ResizeObserver/.test(e.message))
    api('oops', { where: 'erreur', msg: `${e.message} ${(e.filename || '').split('/').pop()}:${e.lineno}` }).catch(() => {});
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !S.user || $('dialog[open]') || !shown) return;
  if (S.seen !== today()) quiet(true).catch(() => {});
  sync()?.catch?.(() => {});
});
async function begin() {
  shown = null;
  // Le dernier état connu s'affiche aussitôt ; le vrai arrive juste après.
  const h0 = location.hash,
    quick = !/^#(claude|invitation|reset|athlete)=/.test(h0) && (await recall());
  if (quick) {
    if (/^#(coros|icu|plan|partage|coaching)=/.test(h0)) await arrive(h0);
    shell();
    paint();
    reveal($('main'));
  }
  let i;
  try {
    i = await api('session');
  } catch (e) {
    if (!quick) throw e;
    toast('Hors ligne : voici ta dernière visite.');
    return;
  }
  if (!i.in) {
    await forget();
    shown = null;
    return gate(null, i);
  }
  if (quick) await quiet();
  else {
    await load();
    if (await arrive(h0)) return;
    shell();
    paint();
    reveal($('main'));
  }
  ended();
  if (cur().k === 'coach') top('coach');
  const at = cur().at;
  if (at) document.getElementById(at)?.scrollIntoView({ block: 'start' });
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (tz && !as && tz !== S.user.profile.tz) setPref({ tz }).catch(() => {});
  const first = S.fresh && S.link && !S.link.synced;
  S.fresh = false;
  sync(first)?.catch?.(e => toast(e.message));
}
onEnter(begin);
touch();
if ('serviceWorker' in navigator) {
  const sw = navigator.serviceWorker,
    busy = () => !!document.querySelector('dialog[open]') || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName),
    offer = fn => toast('Une nouvelle version est prête.', { label: 'Mettre à jour', fn });
  let had = !!sw.controller,
    seen = Date.now();
  // Une nouvelle version est installée en entier : on y passe, sauf si une saisie est en cours.
  const ready = w => {
    if (!sw.controller) return;
    const go = () => w.postMessage('passer');
    if (busy()) offer(go);
    else go();
  };
  sw.addEventListener('controllerchange', () => {
    if (!had) return void (had = true);
    if (busy()) offer(() => location.reload());
    else location.reload();
  });
  sw.register('/sw.js', { updateViaCache: 'none' })
    .then(r => {
      if (r.waiting) ready(r.waiting);
      r.addEventListener('updatefound', () => {
        const w = r.installing;
        w?.addEventListener('statechange', () => w.state === 'installed' && ready(w));
      });
      if (r.installing) r.installing.addEventListener('statechange', e => e.target.state === 'installed' && ready(e.target));
      // L'appli reste souvent ouverte en arrière-plan : on revérifie au retour.
      document.addEventListener('visibilitychange', () => {
        if (document.hidden || Date.now() - seen < 600000) return;
        seen = Date.now();
        r.update().catch(() => {});
      });
    })
    .catch(() => {});
  navigator.serviceWorker.addEventListener('message', e => {
    if (e.data?.go) location.hash = e.data.go;
  });
}
begin().catch(e => {
  $('#app').replaceChildren(h('div.boot', h('p', e.message), h('button.btn', { onclick: () => location.reload() }, 'Réessayer')));
});
