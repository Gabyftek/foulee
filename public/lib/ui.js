// Outils d'interface partagés.
import { addDays } from './plan.js';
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
export const fDate = (d, o = { weekday: 'long', day: 'numeric', month: 'long' }) =>
    new Date(d + 'T12:00:00Z').toLocaleDateString('fr-FR', { ...o, timeZone: 'UTC' }),
  short = d => fDate(d, { day: 'numeric', month: 'short' });
export const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : s),
  nf = (x, d = 0) => x.toLocaleString('fr-FR', { maximumFractionDigits: d });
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
let tt;
export const toast = m => {
  const e = $('#toast');
  e.textContent = m;
  e.classList.add('on');
  clearTimeout(tt);
  tt = setTimeout(() => e.classList.remove('on'), 5000);
};
export const act = (fn, busy) => async ev => {
  const b = ev?.type === 'submit' ? ev.target.querySelector('button.main,button:not([type=button])') : ev?.currentTarget,
    o = b?.textContent;
  ev?.preventDefault?.();
  if (b) {
    b.disabled = true;
    if (busy) b.textContent = busy;
  }
  try {
    await fn(ev, b);
  } catch (e) {
    toast(e.message);
  } finally {
    if (b?.isConnected) {
      b.disabled = false;
      if (busy) b.textContent = o;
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
  up: 'M12 16V4M7 9l5-5 5 5M4 20h16',
  plus: 'M12 5v14M5 12h14',
  check: 'M5 12l5 5 9-10',
};
export const icon = n => h('svg.i', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, h('path', { d: ICON[n] }));
export function sheet(title, ...body) {
  const d = h(
    'dialog',
    { 'aria-label': title, onclose: () => d.remove() },
    h(
      'div.in',
      h('header', h('h2', title), h('button.x', { type: 'button', 'aria-label': 'Fermer', onclick: () => d.close() }, '×')),
      body,
    ),
  );
  document.body.append(d);
  d.showModal();
  return d;
}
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
