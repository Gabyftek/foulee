// Glisser d'une page à l'autre : la page suit le doigt, sa voisine arrive par le côté, le repère des onglets avance avec elles.
import { h, $ } from './ui.js';
import { still } from './motion.js';
const phone = matchMedia('(max-width: 899px)');
/* Un élément qui défile déjà sur le côté garde le geste pour lui. */
const busy = t => {
  if (t.closest('input,textarea,select,.seg,dialog,.map,.trc-c')) return true;
  for (let e = t; e && e.tagName !== 'MAIN'; e = e.parentElement)
    if (e.scrollWidth > e.clientWidth + 2 && /auto|scroll/.test(getComputedStyle(e).overflowX)) return true;
  return false;
};
/* next(dir) : la page voisine { nodes(), commit(), tab } ou null au bout. */
export function pager(main, next) {
  let s = null,
    ending = false;
  const move = x => {
    const w = innerWidth;
    main.style.transform = `translate3d(${x}px,0,0)`;
    if (s.peer) s.peer.style.transform = `translate3d(${x + s.dir * w}px,0,0)`;
    const i = s.ind;
    if (i) i.style.transform = `translateX(calc(var(--i) * 100% + ${(-x / w) * i.offsetWidth}px))`;
  };
  const drop = () => {
    s?.peer?.remove();
    if (s?.ind) s.ind.style.transform = '';
    main.style.transform = '';
    document.documentElement.classList.remove('drag');
    s = null;
    ending = false;
  };
  const build = dir => {
    s.peer?.remove();
    s.dir = dir;
    s.to = next(dir);
    s.peer = null;
    s.ind = s.to?.tab ? $('nav.tabs .ind') : null;
    if (!s.to) return;
    const top = $('header.bar').getBoundingClientRect().bottom;
    s.peer = h('main.peer', { inert: true, 'aria-hidden': 'true' }, s.to.nodes());
    s.peer.style.top = top + 'px';
    main.after(s.peer);
  };
  main.addEventListener(
    'touchstart',
    e => {
      if (ending) return;
      const { clientX: x, clientY: y } = e.touches[0];
      if (s?.on) return;
      s = null;
      // Les bords restent au geste « retour » du téléphone.
      if (e.touches.length > 1 || !phone.matches || x < 18 || x > innerWidth - 18 || busy(e.target)) return;
      s = { x, y, t: e.timeStamp, plot: !!e.target.closest('.plot'), L: [] };
    },
    { passive: true },
  );
  main.addEventListener(
    'touchmove',
    e => {
      if (!s || ending) return;
      if (e.touches.length > 1 || (!s.on && e.defaultPrevented)) return s.on ? finish(0) : (s = null);
      const { clientX, clientY } = e.touches[0],
        dx = clientX - s.x;
      if (!s.on) {
        const dy = Math.abs(clientY - s.y),
          ax = Math.abs(dx);
        if (ax < 9 && dy < 9) return;
        // Sur un graphique, un doigt posé lit les valeurs ; un geste vif change de page.
        if (dy > ax * 0.8 || (s.plot && e.timeStamp - s.t > 170)) return (s = null);
        s.on = true;
        s.x = clientX - Math.sign(dx) * 2;
        document.documentElement.classList.add('drag');
        document.querySelectorAll('.pl.on').forEach(p => p.classList.remove('on'));
        build(dx < 0 ? 1 : -1);
      }
      if (e.cancelable) e.preventDefault();
      let x = clientX - s.x;
      if (x && Math.sign(-x) !== s.dir) build(-Math.sign(x));
      if (!s.to) x = Math.sign(x) * 70 * (1 - Math.exp(-Math.abs(x) / 160)); // plus rien de ce côté : la page résiste
      s.dx = x;
      s.L.push([e.timeStamp, clientX]);
      if (s.L.length > 6) s.L.shift();
      move(x);
    },
    { passive: false },
  );
  const finish = ok => {
    ending = true;
    const w = innerWidth,
      from = s.dx || 0,
      to = ok ? -s.dir * w : 0,
      ms = still() ? 0 : Math.max(130, Math.min(300, Math.abs(to - from) * 0.75)),
      t0 = performance.now(),
      me = s,
      f = t => {
        const k = ms ? Math.min(1, (t - t0) / ms) : 1;
        if (s !== me) return;
        move(from + (to - from) * (1 - Math.pow(1 - Math.max(0, k), 3)));
        if (k < 1) return requestAnimationFrame(f);
        try {
          if (ok) me.to.commit();
        } finally {
          drop();
        }
      };
    requestAnimationFrame(f);
  };
  main.addEventListener(
    'touchend',
    e => {
      if (!s) return;
      if (!s.on) return (s = null);
      if (ending) return;
      const a = s.L[0],
        b = s.L.at(-1),
        v = a && b[0] > a[0] && e.timeStamp - b[0] < 80 ? (b[1] - a[1]) / (b[0] - a[0]) : 0,
        go = -(s.dx || 0) * s.dir;
      finish(!!s.to && go > 0 && (go > innerWidth * 0.32 ? -v * s.dir > -0.25 : go > 24 && -v * s.dir > 0.35));
    },
    { passive: true },
  );
  main.addEventListener('touchcancel', () => (s?.on && !ending ? finish(0) : ending || (s = null)), { passive: true });
  // Un geste qui a déplacé la page ne doit pas aussi ouvrir ce qu'il y avait dessous.
  return { busy: () => !!(s?.on || ending), stop: drop };
}
