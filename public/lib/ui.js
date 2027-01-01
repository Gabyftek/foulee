// Outils d'interface partagés.
import { addDays, fDay, fNum } from './plan.js';
const NS = 'http://www.w3.org/2000/svg',
  SVG = new Set(['svg', 'rect', 'line', 'path', 'circle', 'text', 'g', 'defs', 'linearGradient', 'stop', 'title']);
export function h(tag, props, ...kids) {
  const [t, ...c] = tag.split('.'),
    e = SVG.has(t) ? document.createElementNS(NS, t) : document.createElement(t || 'div');
  if (c.length) e.setAttribute('class', c.join(' '));
  if (props && (typeof props !== 'object' || props instanceof Node || Array.isArray(props))) {
    kids.unshift(props);
    props = null;
  }
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked' || k === 'open') e[k] = v;
    else if (k === 'w') e.style.width = v;
    else if (k === 'cls') e.classList.add(...v.split(' ').filter(Boolean));
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const x of kids.flat(4)) if (x != null && x !== false) e.append(x);
  return e;
}
export const $ = s => document.querySelector(s),
  J = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
export const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
  today = () => iso(new Date());
export const fDate = (d, o) => fDay(d, o),
  short = d => fDay(d, { day: 1, month: 'short' });
export const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : s),
  nf = (x, d = 0) => fNum(x, d);
export const fTime = s => {
  s = Math.round(s);
  const H = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60),
    r = String(s % 60).padStart(2, '0');
  return H ? `${H}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
};
export const pTime = t => {
  const a = String(t).trim().split(/[:h]/).map(Number);
  return a.length < 2 || a.length > 3 || a.some(x => !(x >= 0))
    ? null
    : a.length === 3
      ? a[0] * 3600 + a[1] * 60 + a[2]
      : /h/.test(t)
        ? a[0] * 3600 + a[1] * 60
        : a[0] * 60 + a[1];
};
/* Message bref. S'il y a une fenêtre ouverte, il s'affiche au-dessus d'elle. extra : { label, fn } pour « Annuler ». */
let tt;
export const toast = (m, extra) => {
  const e = $('#toast'),
    host = [...document.querySelectorAll('dialog[open]')].at(-1) || document.body;
  if (e.parentNode !== host) host.append(e);
  e.replaceChildren(
    h('span', m),
    extra
      ? h(
          'button',
          {
            type: 'button',
            onclick: () => {
              hush();
              extra.fn();
            },
          },
          extra.label,
        )
      : '',
  );
  e.classList.remove('on');
  void e.offsetWidth;
  e.classList.add('on');
  clearTimeout(tt);
  tt = setTimeout(hush, extra ? 9000 : 5000);
};
const hush = () => $('#toast')?.classList.remove('on');
/* Enveloppe d'une action : bouton occupé pendant l'attente, coche si tout va bien, message sinon. */
export const act = (fn, busy) => async ev => {
  const b = ev?.type === 'submit' ? ev.target.querySelector('button.main,button:not([type=button])') : ev?.currentTarget,
    o = b && busy ? [...b.childNodes] : null;
  ev?.preventDefault?.();
  if (b?.classList.contains('busy')) return;
  if (b) {
    b.classList.add('busy');
    b.setAttribute('aria-busy', 'true');
    if (busy) b.replaceChildren(h('i.spin'), busy);
  }
  let ok = false;
  try {
    ok = (await fn(ev, b)) !== false;
  } catch (e) {
    toast(e.message);
  } finally {
    if (b) {
      b.classList.remove('busy');
      b.removeAttribute('aria-busy');
      if (o) b.replaceChildren(...o);
      if (ok && b.isConnected && b.classList.contains('btn')) {
        b.classList.add('done');
        setTimeout(() => b.classList.remove('done'), 900);
      }
    }
  }
};
const ICON = {
  day: 'M4 4h7v9H4zM13 4h7v5h-7zM13 11h7v9h-7zM4 15h7v5H4z',
  plan: 'M4 5h16v16H4zM4 10h16M8 3v4M16 3v4',
  runs: 'M3 12h4l3-8 4 16 3-8h4',
  prog: 'M3 17l6-7 4 4 8-9M15 5h6v6',
  set: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4',
  l: 'M15 5l-7 7 7 7',
  r: 'M9 5l7 7-7 7',
  watch: 'M7 7h10v10H7zM9 7l1-4h4l1 4M9 17l1 4h4l1-4',
  send: 'M12 20V5M5.5 11.5L12 5l6.5 6.5',
  up: 'M12 16V4M7 9l5-5 5 5M4 20h16',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  check: 'M5 12l5 5 9-10',
  talk: 'M4 5h16v11H10l-5 4v-4H4zM8 9h8M8 12h5',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4',
  trash: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13M10.500 11v5M13.500 11v5',
  tune: 'M4 6h9M17 6h3M4 12h3M11 12h9M4 18h9M17 18h3M15 4v4M9 10v4M15 16v4',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.400 1.400M17.600 17.600L19 19M19 5l-1.400 1.400M6.400 17.600L5 19',
  cloud: 'M7 18a4 4 0 0 1 0-8 5 5 0 0 1 9.600-1A4.500 4.500 0 0 1 17 18z',
  rain: 'M7 14a4 4 0 0 1 0-8 5 5 0 0 1 9.600-1A4.500 4.500 0 0 1 17 14M8 17l-1 3M12.500 17l-1 3M17 17l-1 3',
  shoe: 'M3 7v9h18v-2c0-2-2-2.500-4-3l-6-4-2 2c-1.500 1-3.500 0-4-2zM3 19h18M11 11l1.500-1.500M13.500 12.500L15 11',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  user: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21c0-4.500 3.500-7 8-7s8 2.500 8 7',
  users:
    'M9 5a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7zM2.500 20c0-4 2.800-6 6.500-6s6.500 2 6.500 6M16 5.500a3.500 3.500 0 0 1 0 6.500M18 14.500c2.200.800 3.500 2.700 3.500 5.500',
  lock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3',
  share: 'M12 15V4M8 7l4-4 4 4M5 12v8h14v-8',
  star: 'M12 4l2.500 5.200 5.700.700-4.200 3.900 1.100 5.700-5.100-2.900-5.100 2.900 1.100-5.700L3.800 9.900l5.700-.700z',
  pin: 'M12 21s7-6.300 7-11.500a7 7 0 0 0-14 0C5 14.700 12 21 12 21zM12 7.500a2 2 0 1 0 0 4 2 2 0 0 0 0-4',
  aim: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12 2v4M12 18v4M2 12h4M18 12h4',
  route: 'M6 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM18 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM8 18h6a3.500 3.500 0 0 0 0-7h-4a3 3 0 0 1 0-5h6',
  turn: 'M20 11a8 8 0 1 0-2 6M20 5v6h-6',
  drag: 'M9 6h.010M15 6h.010M9 12h.010M15 12h.010M9 18h.010M15 18h.010',
  play: 'M8 5l11 7-11 7z',
  gym: 'M3 10v4M6 7v10M18 7v10M21 10v4M6 12h12',
  bike: 'M6 12a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM18 12a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM6 16l4-8h5l3 8M10 8l4 8M14 5h3',
  swim: 'M2 17c1.700 0 1.700 1.500 3.300 1.500S7 17 8.700 17s1.700 1.500 3.300 1.500S13.700 17 15.300 17s1.700 1.500 3.300 1.500S20.300 17 22 17M4 13.500L9.500 9 14 13.500M9.500 9L13 6l3.500 1M18.500 9a2 2 0 1 0 0 4 2 2 0 0 0 0-4',
  up1: 'M12 19V5M6 11l6-6 6 6',
  down1: 'M12 5v14M6 13l6 6 6-6',
  flag: 'M6 21V4h12l-3 4 3 4H6',
};
export const icon = n => h('svg.i', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, h('path', { d: ICON[n] }));
/* Fenêtre : glisse depuis le bas sur téléphone. Se ferme par la croix, le fond, Échap, le retour Android ou en tirant vers le bas. */
export function sheet(title, ...body) {
  const d = h(
    'dialog',
    {
      'aria-label': title,
      onclose: () => {
        const t = $('#toast');
        if (d.contains(t)) document.body.append(t);
        setTimeout(() => d.remove(), 320);
      },
      onclick: e => {
        if (e.target === d) d.close();
      },
    },
    h(
      'div.in',
      h('i.grab', { 'aria-hidden': 'true' }),
      h('header', h('h2', title), h('button.x', { type: 'button', 'aria-label': 'Fermer', onclick: () => d.close() }, '×')),
      body,
    ),
  );
  pull(d);
  document.body.append(d);
  d.showModal();
  return d;
}
/* Grand écran de travail : en-tête fixe avec l'action, aperçu qui reste visible, contenu qui défile.
   o : { action, top, body, dirty(), wide, onclose } */
export function full(title, o) {
  const leave = () => {
    if (!o.dirty?.()) return d.close();
    ask('Quitter sans enregistrer', 'Tes changements seront perdus.', 'Quitter', () => d.close());
  };
  const d = h(
    'dialog.full',
    {
      cls: o.wide ? 'wide-d' : '',
      'aria-label': title,
      oncancel: e => {
        if (e.target !== d) return;
        e.preventDefault();
        leave();
      },
      onclose: e => {
        if (e.target !== d) return;
        const t = $('#toast');
        if (d.contains(t)) document.body.append(t);
        o.onclose?.();
        setTimeout(() => d.remove(), 320);
      },
    },
    h(
      'div.fu',
      h('header', h('button.x', { type: 'button', 'aria-label': 'Fermer', onclick: leave }, '×'), h('h2', title), o.action),
      o.top ? h('div.fu-t', o.top) : null,
      h('div.fu-b.stack', o.body),
    ),
  );
  document.body.append(d);
  d.showModal();
  return d;
}
function pull(d) {
  let y0 = null,
    dy = 0,
    t0 = 0;
  const top = d.firstChild;
  top.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' || !e.target.closest('.grab,header') || e.target.closest('button')) return;
    y0 = e.clientY;
    dy = 0;
    t0 = e.timeStamp;
    top.setPointerCapture(e.pointerId);
    d.style.transition = 'none';
  });
  top.addEventListener('pointermove', e => {
    if (y0 == null) return;
    dy = Math.max(0, e.clientY - y0);
    d.style.translate = `0 ${dy}px`;
  });
  const end = e => {
    if (y0 == null) return;
    y0 = null;
    d.style.transition = '';
    if (dy > 110 || (dy > 30 && dy / (e.timeStamp - t0) > 0.6)) {
      d.close();
      d.style.translate = '0 100%';
    } else d.style.translate = '';
  };
  top.addEventListener('pointerup', end);
  top.addEventListener('pointercancel', end);
}
/* Demande de confirmation dans une fenêtre. fn est lancé si la personne confirme. */
export const ask = (title, text, label, fn, danger = true) => {
  const d = sheet(
    title,
    h(
      'div.stack',
      [text].flat().map(t => (typeof t === 'string' ? h('p', t) : t)),
      h(
        'div.row.end',
        h('button.btn', { type: 'button', onclick: () => d.close() }, 'Annuler'),
        h(
          'button.btn',
          {
            type: 'button',
            cls: danger ? 'danger' : 'main',
            onclick: act(async () => {
              await fn();
              d.close();
            }),
          },
          label,
        ),
      ),
    ),
  );
  return d;
};
/* Choix côte à côte, avec un curseur qui glisse d'une option à l'autre, même quand la page est redessinée entre-temps. */
const at = new Map();
export function seg(label, options, value, pick) {
  const O = Object.entries(options),
    th = h('i.th', { 'aria-hidden': 'true' }),
    box = h(
      'div.seg',
      { role: 'group', 'aria-label': label },
      th,
      O.map(([k, l]) =>
        h('button', { type: 'button', 'data-k': k, 'aria-pressed': String(k === String(value)), onclick: () => set(k) }, l),
      ),
    ),
    btn = k => box.querySelector(`[data-k="${k}"]`),
    put = k => {
      const b = btn(k);
      if (!b) return;
      th.style.width = b.offsetWidth + 'px';
      th.style.transform = `translateX(${b.offsetLeft}px)`;
    },
    set = k => {
      if (k === String(value)) return;
      value = k;
      box.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.k === k)));
      put(k);
      at.set(label, k);
      pick(k);
    };
  new ResizeObserver((_, o) => {
    if (!box.offsetWidth) return;
    th.style.transition = 'none';
    put(at.get(label) ?? value);
    void th.offsetWidth;
    th.style.transition = '';
    put(value);
    at.set(label, String(value));
    if (!box.isConnected) o.disconnect();
  }).observe(box);
  return box;
}
/* Interrupteur. */
export const toggle = (label, on, change, hint) =>
  h(
    'label.sw',
    h('span', label, hint ? h('small', hint) : null),
    h('input', { type: 'checkbox', role: 'switch', checked: !!on, onchange: e => change(e.target.checked, e.target) }),
  );
export const F = (label, input, hint) => h('label.f', label, hint ? h('small', hint) : null, input),
  opt = (v, o) =>
    h(
      'select',
      { name: v },
      Object.entries(o).map(([k, l]) => h('option', { value: k }, l)),
    );
export function save(name, data, type) {
  const a = h('a', { href: URL.createObjectURL(new Blob([data], { type })), download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
export const table = (hd, rows) =>
  h(
    'details.more',
    h('summary', 'Voir les chiffres'),
    h(
      'div.scroll',
      h(
        'table.n',
        h(
          'tbody',
          h(
            'tr',
            hd.map(x => h('th', x)),
          ),
          rows.map(r =>
            h(
              'tr',
              r.map(x => h('td', x)),
            ),
          ),
        ),
      ),
    ),
  );
export { addDays };
