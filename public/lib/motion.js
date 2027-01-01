// Mouvement : passage d'une page à l'autre, retour tactile, petites réussites. Tout s'efface si l'appareil demande moins d'animations.
const calm = matchMedia('(prefers-reduced-motion: reduce)'),
  root = document.documentElement;
export const still = () => calm.matches;
let turn = 0,
  until = 0;
/* Le temps que les graphiques finissent de se dessiner, après un changement de page. */
export const settled = () => new Promise(r => setTimeout(r, Math.max(0, until - performance.now())));
/* Temps restant avant que le logo d'ouverture laisse voir la page. */
const veil = () => {
  const a = document.getElementById('intro')?.getAnimations?.()[0];
  return a ? Math.max(0, a.effect.getTiming().delay - (a.currentTime || 0)) : 0;
};
export function reveal(el, ms = 1300) {
  if (calm.matches) return;
  const w = veil();
  if (w) return void setTimeout(reveal, w, el, ms);
  until = performance.now() + ms;
  el.classList.add('fresh');
  setTimeout(() => {
    if (performance.now() >= until - 20) el.classList.remove('fresh');
  }, ms);
}
const seen = e => {
  if (!e?.isConnected) return false;
  const r = e.getBoundingClientRect();
  return r.width > 0 && r.bottom > 0 && r.top < innerHeight;
};
/* kind : tab, day, open, back, move ou soft. dir : 1 vers l'avant, -1 vers l'arrière.
   from : élément touché, to() : élément qui lui répond sur la nouvelle page. */
export function swap(update, { kind = 'soft', dir = 1, from, to, names } = {}) {
  if (calm.matches || document.hidden) return update();
  const main = () => document.querySelector('main');
  if (!document.startViewTransition) {
    update();
    const x = kind === 'tab' || kind === 'day' ? dir * 60 : 0;
    main()?.animate(
      [
        { opacity: 0, transform: `translate(${x}px, ${x ? 0 : 14}px)` },
        { opacity: 1, transform: 'none' },
      ],
      {
        duration: 260,
        easing: 'cubic-bezier(.2,.8,.2,1)',
      },
    );
    return;
  }
  const me = ++turn,
    mark = (e, n) => {
      if (e) e.style.viewTransitionName = n;
    },
    tag = (list, on) => list?.forEach(([e, n]) => mark(e, on ? n : ''));
  if (!seen(from)) from = null;
  mark(from, 'carte');
  tag(names?.old, true);
  root.dataset.go = kind;
  root.dataset.dir = dir < 0 ? 'prev' : 'next';
  let card, fresh;
  const t = document.startViewTransition(() => {
    mark(from, '');
    tag(names?.old, false);
    update();
    card = from || kind === 'back' ? to?.() : null;
    if (!seen(card)) card = null;
    mark(card, 'carte');
    fresh = names?.next?.();
    tag(fresh, true);
  });
  t.ready.catch(() => {});
  t.updateCallbackDone.catch(() => {});
  t.finished
    .catch(() => {})
    .finally(() => {
      mark(card, '');
      tag(fresh, false);
      if (me === turn) {
        delete root.dataset.go;
        delete root.dataset.dir;
      }
    });
}
/* Onde sous le doigt. */
export function touch() {
  document.addEventListener(
    'pointerdown',
    e => {
      if (calm.matches || e.button) return;
      const b = e.target.closest?.('.btn,.day,.ses,.pick,.nav a,.scale button,.rpe button,.ib,.wk > summary');
      if (!b || b.disabled) return;
      const r = b.getBoundingClientRect(),
        d = Math.min(420, Math.max(r.width, r.height) * 1.6),
        s = document.createElement('i');
      s.className = 'rip';
      s.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px`;
      b.append(s);
      s.animate(
        [
          { transform: 'scale(.1)', opacity: 0.22 },
          { transform: 'scale(1)', opacity: 0 },
        ],
        { duration: 520, easing: 'cubic-bezier(.2,.7,.2,1)' },
      ).onfinish = () => s.remove();
    },
    { passive: true },
  );
}
/* Petit rebond sur l'élément qui vient de changer. */
export const pop = e =>
  calm.matches
    ? null
    : e?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }], {
        duration: 320,
        easing: 'cubic-bezier(.3,1.6,.5,1)',
      });
/* Éclat de points autour d'une très bonne note ou d'un record. */
export function burst(e) {
  if (calm.matches || !e) return;
  const box = document.createElement('div');
  box.className = 'burst';
  const r = e.getBoundingClientRect();
  box.style.cssText = `left:${r.left + r.width / 2 + scrollX}px;top:${r.top + r.height / 2 + scrollY}px`;
  document.body.append(box);
  const C = ['cy', 'vi', 'or', 'gr'],
    n = 26;
  for (let i = 0; i < n; i++) {
    const p = document.createElement('i'),
      a = (i / n) * Math.PI * 2 + Math.random() * 0.2,
      d = r.width * (0.62 + Math.random() * 0.5);
    p.className = 'b-' + C[i % 4];
    box.append(p);
    p.animate(
      [
        { transform: `rotate(${a}rad) translateX(${r.width * 0.42}px) scale(.4)`, opacity: 0 },
        { transform: `rotate(${a}rad) translateX(${d * 0.8}px) scale(1)`, opacity: 1, offset: 0.35 },
        { transform: `rotate(${a}rad) translateX(${d}px) scale(.2)`, opacity: 0 },
      ],
      { duration: 900 + Math.random() * 500, delay: 650, easing: 'cubic-bezier(.1,.8,.3,1)', fill: 'both' },
    );
  }
  setTimeout(() => box.remove(), 2300);
}
/* Compte jusqu'à la valeur affichée. */
export function count(e, v, ms = 750) {
  if (calm.matches) return;
  const t0 = performance.now(),
    f = t => {
      const k = Math.min(1, (t - t0) / ms);
      e.textContent = Math.round(v * (1 - Math.pow(1 - k, 3)));
      if (k < 1 && e.isConnected) requestAnimationFrame(f);
      else e.textContent = v;
    };
  requestAnimationFrame(f);
}
