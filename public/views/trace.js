// Tracé GPS d'une sortie et ses courbes : allure, FC et altitude alignées, à explorer au doigt ou à la souris.
import { S, as } from '../lib/state.js';
import * as P from '../lib/plan.js';
import * as T from '../lib/trace.js';
import { h, nf, act, icon, toast, save, seg, full, fTime } from '../lib/ui.js';
import { ticks, legend, fluid } from '../lib/charts.js';
import { parseFit, readFiles } from '../lib/fit.js';
import { slug } from '../lib/route.js';
import { map } from '../lib/map.js';
import { panel } from './parts.js';
const { fKm } = P;
const ready = {}, // sorties déjà lues pendant cette visite
  look = { view: 'temps', win: '15', flat: 'reel' }; // réglages gardés d'une sortie à l'autre
let pick = null; // sortie choisie quand il y en a plusieurs le même jour

async function read(r) {
  if (ready[r.id]) return ready[r.id];
  let t = await T.kept(r.id);
  if (!t) {
    const x = await fetch('/api/trace?id=' + encodeURIComponent(r.id)).catch(() => {
      throw new Error('Le tracé n’est pas encore sur cet appareil. Il faut du réseau pour le charger.');
    });
    if (!x.ok) throw new Error((await x.json().catch(() => ({}))).error || 'Le tracé n’a pas pu être chargé.');
    t = T.build(parseFit((await readFiles(await x.blob()))[0], true).points);
    T.keep(r.id, t);
  }
  return (ready[r.id] = t);
}
export function tracePanel(date, cls, ids) {
  if (as) return null; // le tracé GPS reste à l'athlète
  const L = [...S.runs.filter(r => !r.of), ...S.others.filter(o => o.kind === 'velo' || (o.kind === 'natation' && o.meta?.sport === 301))]
    .filter(r => r.date === date && (!ids || ids.includes(r.id)))
    .sort((a, b) => b.km - a.km);
  if (!L.length) return null;
  const r = L.find(x => x.id === pick) || L[0],
    body = h('div.trc'),
    gx = h('button.btn', { type: 'button', hidden: true }, icon('up'), 'Exporter en GPX');
  const show = async () => {
    if (!ready[r.id]) body.replaceChildren(h('p.trc-w.muted', h('span.spin', { 'aria-hidden': 'true' }), 'Lecture de la sortie…'));
    try {
      const t = await read(r);
      body.replaceChildren(...explorer(t, r));
      gx.hidden = !t.at;
      gx.onclick = () => {
        save(slug(`${r.date} ${r.name}`) + '.gpx', T.gpx(r.name, t), 'application/gpx+xml');
        toast('Fichier GPX enregistré.');
      };
    } catch (e) {
      body.replaceChildren(h('p.muted', e.message), h('div.row', h('button.btn', { type: 'button', onclick: show }, 'Réessayer')));
    }
  };
  // Les pages voisines, préparées pendant un glissement, ne chargent rien.
  if (ready[r.id] || !S.peek) show();
  return panel(
    'Tracé et courbes',
    'Fais glisser pour lire un point, zoome pour regarder un passage',
    cls,
    { head: gx },
    L.length > 1
      ? seg('Sortie', Object.fromEntries(L.map(x => [x.id, `${x.name}, ${fKm(x.km)}`])), r.id, k => {
          pick = k;
          body.closest('.panel').replaceWith(tracePanel(date, cls, ids));
        })
      : null,
    body,
  );
}
function explorer(t, r) {
  // À vélo on lit une vitesse, en course une allure.
  const bike = r.kind === 'velo',
    swim = r.kind === 'natation',
    fPace = bike ? x => nf(3600 / x, 1) : swim ? x => P.fPace(x / 10) : P.fPace,
    word = bike ? 'Vitesse' : 'Allure',
    unit = bike ? 'km/h' : swim ? '/100 m' : '/km';
  if (bike || swim) look.flat = 'reel';
  const n = t.m.length - 1,
    end = t.m[n],
    box = t.at ? h('div.map.trc-m') : null,
    out = h('div.trc-o', { 'aria-live': 'off' }),
    host = h('div.trc-c');
  let a = 0, // fenêtre visible, en mètres
    b = end,
    cur = null,
    M = null,
    pace,
    hr;
  const calc = () => {
    pace = T.paces(t, +look.win, look.flat === 'plat');
    hr = T.hearts(t, +look.win);
  };
  calc();
  const every = Math.max(1, Math.ceil(n / 1500)),
    pts = (i, j) => (t.at || []).filter((p, k) => p && k >= i && k <= j && (k % every === 0 || k === j)),
    span = () => [T.at(t.m, a), T.at(t.m, b)],
    zoomed = () => b - a < end * 0.985;
  if (box)
    requestAnimationFrame(async () => {
      try {
        M = await map(box, { still: matchMedia('(pointer: coarse)').matches });
        M.line(pts(0, n));
        paint();
      } catch (e) {
        box.replaceChildren(h('p.small.muted', e.message));
      }
    });
  const big = () => {
    let X;
    const el = h('div.map.trc-b');
    full(r.name, { wide: true, body: el, onclose: () => X?.stop() });
    requestAnimationFrame(async () => {
      X = await map(el).catch(e => toast(e.message));
      X?.line(pts(0, n));
      if (zoomed()) X?.zone(pts(...span()));
    });
  };
  /* ---------- Lecture : le point sous le doigt, sinon le bilan de la partie visible ---------- */
  const cell = (l, v, c = '') => h('div', { cls: c }, h('dt', l), h('dd', v));
  const say = () => {
    const [i, j] = span();
    if (cur != null) {
      const g = t.alt ? grade(cur) : null;
      out.replaceChildren(
        h('b', `À ${nf(t.m[cur] / 1000, 2)} km, après ${fTime(t.s[cur])}`),
        h(
          'dl',
          cell(look.flat === 'plat' ? 'Allure à plat' : word, pace[cur] ? fPace(pace[cur]) : 'arrêt', 'cy'),
          hr ? cell('FC', hr[cur] ? Math.round(hr[cur]) + ' bpm' : '–', 'or') : null,
          t.alt ? cell('Altitude', t.alt[cur] == null ? '–' : Math.round(t.alt[cur]) + ' m') : null,
          g != null ? cell('Pente', `${g > 0 ? '+' : ''}${nf(g, 1)} %`) : null,
        ),
      );
    } else {
      const x = T.stats(t, i, j);
      out.replaceChildren(
        h('b', zoomed() ? `De ${nf(a / 1000, 2)} à ${nf(b / 1000, 2)} km` : 'Toute la sortie'),
        h(
          'dl',
          cell('Distance', x.m >= 1000 ? nf(x.m / 1000, 2) + ' km' : Math.round(x.m) + ' m'),
          cell('Durée', fTime(x.s)),
          cell(word, x.pace ? fPace(x.pace) : '–', 'cy'),
          t.alt && x.gap && !bike && !swim ? cell('À plat', fPace(x.gap)) : null,
          x.hr ? cell('FC', `${x.hr} bpm, max ${x.max}`, 'or') : null,
          t.alt ? cell('Dénivelé', `+${x.up} m, −${x.down} m`) : null,
        ),
      );
    }
    M?.dot(cur != null ? t.at[cur] : null);
  };
  const grade = i => {
    const p = T.at(t.m, t.m[i] - 25),
      q = T.at(t.m, t.m[i] + 25),
      d = t.m[q] - t.m[p];
    return d > 5 && t.alt[q] != null ? ((t.alt[q] - t.alt[p]) / d) * 100 : null;
  };
  /* ---------- Fenêtre ---------- */
  let raf = 0;
  const paint = () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      host.querySelectorAll('.plot').forEach(e => e.redo?.());
      M?.zone(zoomed() ? pts(...span()) : null);
      all.hidden = !zoomed();
      say();
    });
  };
  const MIN = Math.min(200, end / 3);
  const set = (x, y) => {
    let w = Math.max(MIN, Math.min(end, y - x));
    a = Math.max(0, Math.min(end - w, x));
    b = a + w;
    cur = null;
    paint();
  };
  const zoom = (k, c = cur != null ? t.m[cur] : (a + b) / 2) => {
    const w = Math.max(MIN, Math.min(end, (b - a) * k)),
      f = (c - a) / (b - a);
    set(c - w * f, c - w * f + w);
  };
  const range = (v, i, j, pad) => {
    const L = [];
    for (let k = i; k <= j; k++) if (v[k] != null) L.push(v[k]);
    if (!L.length) return null;
    L.sort((x, y) => x - y);
    // Les arrêts et les à-coups des capteurs n'écrasent pas l'échelle.
    const lo = L[Math.floor((L.length - 1) * 0.01)],
      hi = L[Math.floor((L.length - 1) * 0.985)],
      p = Math.max((hi - lo) * 0.1, pad);
    return [lo - p, hi + p];
  };
  /* ---------- Courbes alignées ---------- */
  const time = () => {
    const G = [
        {
          v: () => pace,
          c: 'cy',
          H: 150,
          l: look.flat === 'plat' ? 'Allure à plat (/km)' : `${word} (${unit})`,
          f: fPace,
          inv: true,
          pad: 6,
          step: [5, 10, 15, 20, 30, 60, 120],
        },
        hr && { v: () => hr, c: 'or', H: 150, l: 'FC (bpm)', f: x => x, pad: 3, step: [2, 5, 10, 20, 30, 50] },
        t.alt && { v: () => t.alt, c: 'mu', H: 78, l: 'Altitude (m)', f: x => x, pad: 3, step: [5, 10, 20, 50, 100, 200, 500], fill: true },
      ].filter(Boolean),
      GAP = 26,
      H = G.reduce((s, g) => s + g.H + GAP, 0) + 22,
      L = 46,
      R = 8;
    let W = 0,
      svg,
      line;
    const X = m => L + ((m - a) / (b - a)) * (W - L - R),
      inv = x => a + (Math.max(0, Math.min(W - L - R, x - L)) / (W - L - R)) * (b - a);
    const draw = () => {
      const [i, j] = span(),
        E = [];
      let y0 = GAP - 4;
      // Limites des tours, quand il y en a peu à l'écran.
      let d = 0;
      const laps = (r.laps || []).map(l => (d += l[0])).filter(m => m > a && m < b && m < end - 30);
      const bot = H - 22;
      if (laps.length <= 24) laps.forEach(m => E.push(h('line.lap', { x1: X(m), x2: X(m), y1: 10, y2: bot })));
      for (const g of G) {
        const v = g.v(),
          D = range(v, i, j, g.pad);
        E.push(h('text.ttl', { x: L, y: y0 - 8 }, g.l));
        if (D) {
          const y1 = y0,
            Y = x => {
              const k = Math.max(-0.04, Math.min(1.04, (x - D[0]) / (D[1] - D[0])));
              return y1 + (g.inv ? k : 1 - k) * g.H;
            },
            st = g.step.find(s => (D[1] - D[0]) / s <= g.H / 34) || g.step.at(-1);
          for (let q = Math.ceil(D[0] / st) * st; q <= D[1]; q += st)
            E.push(
              h('line.gl', { x1: L, x2: W - R, y1: Y(q), y2: Y(q) }),
              h('text', { x: L - 6, y: Y(q) + 4, 'text-anchor': 'end' }, g.f(q)),
            );
          let p = '',
            on = false,
            lx = L,
            fx = null;
          const N = Math.max(60, Math.round((W - L - R) / 1.5));
          for (let k = 0; k <= N; k++) {
            const m = a + ((b - a) * k) / N,
              x = v[T.at(t.m, m)];
            if (x == null) {
              on = false;
              continue;
            }
            lx = X(m);
            fx ??= lx;
            p += `${on ? 'L' : 'M'}${lx.toFixed(1)} ${Y(x).toFixed(1)}`;
            on = true;
          }
          if (g.fill && p)
            E.push(
              h('path', { class: 'ar ' + g.c, d: `${p.replaceAll('M', 'L').replace('L', 'M')}L${lx} ${y0 + g.H}L${fx} ${y0 + g.H}Z` }),
            );
          E.push(h('path', { class: 'cu ' + g.c, d: p }));
          g.Y = Y;
        } else g.Y = null;
        g.y = y0;
        y0 += g.H + GAP;
      }
      const w = b - a,
        st = [100, 200, 500, 1000, 2000, 5000, 10000].find(s => w / s <= Math.max(3, W / 90)) || 20000;
      for (let m = Math.ceil(a / st) * st; m <= b; m += st)
        E.push(
          h(
            'text',
            { x: X(m), y: H - 4, 'text-anchor': m - a < w * 0.04 ? 'start' : b - m < w * 0.06 ? 'end' : 'middle' },
            `${nf(m / 1000, st < 1000 ? 1 : 0)} km`,
          ),
        );
      line = h('g.cur');
      E.push(line);
      mark();
      return E;
    };
    const mark = () => {
      if (cur == null) return line.replaceChildren();
      const x = X(t.m[cur]);
      line.replaceChildren(
        h('line', { x1: x, x2: x, y1: 8, y2: H - 22 }),
        ...G.filter(g => g.Y && g.v()[cur] != null).map(g => h('circle', { class: g.c, cx: x, cy: g.Y(g.v()[cur]), r: 5 })),
      );
    };
    const box = fluid(H, w => {
      W = w;
      svg = h('svg.chart.trc-s', {
        width: W,
        height: H,
        viewBox: `0 0 ${W} ${H}`,
        role: 'img',
        tabindex: 0,
        'aria-label': 'Allure, fréquence cardiaque et altitude selon la distance. Flèches pour lire, plus et moins pour zoomer.',
      });
      const point = e => e.clientX - svg.getBoundingClientRect().left,
        read = x => {
          cur = T.at(t.m, inv(x));
          mark();
          say();
        },
        D = new Map();
      let from = null,
        sel = null,
        pin = null;
      svg.append(...draw());
      svg.addEventListener('pointerdown', e => {
        D.set(e.pointerId, point(e));
        if (e.pointerType === 'mouse') {
          if (e.button) return;
          from = point(e);
          svg.setPointerCapture(e.pointerId);
        } else if (D.size === 2) {
          const [x, y] = [...D.values()];
          pin = { p: inv(Math.min(x, y)), q: inv(Math.max(x, y)) };
        } else read(point(e));
      });
      svg.addEventListener('pointermove', e => {
        const x = point(e);
        if (D.has(e.pointerId)) D.set(e.pointerId, x);
        if (pin && D.size === 2) {
          // Deux doigts : ce qu'ils touchaient reste dessous.
          const [u, v] = [...D.values()].sort((p, q) => p - q),
            k = (pin.q - pin.p) / Math.max(24, v - u),
            s = pin.p - (u - L) * k;
          return set(s, s + (W - L - R) * k);
        }
        if (from != null && Math.abs(x - from) > 6) {
          sel ||= svg.insertBefore(h('rect.sel', { y: 8, height: H - 30 }), svg.firstChild);
          sel.setAttribute('x', Math.max(L, Math.min(x, from)));
          sel.setAttribute('width', Math.abs(Math.max(L, Math.min(W - R, x)) - Math.max(L, from)));
          return;
        }
        if (e.pointerType === 'mouse' || D.size === 1) read(x);
      });
      const up = e => {
        D.delete(e.pointerId);
        if (D.size < 2) pin = null;
        if (sel) {
          const [x, y] = [inv(from), inv(point(e))].sort((p, q) => p - q);
          sel.remove();
          sel = null;
          set(x, y);
        }
        from = null;
      };
      svg.addEventListener('pointerup', up);
      svg.addEventListener('pointercancel', e => {
        sel?.remove();
        sel = null;
        up(e);
      });
      svg.addEventListener('pointerleave', e => {
        if (e.pointerType !== 'mouse' || from != null) return;
        cur = null;
        mark();
        say();
      });
      svg.addEventListener('blur', () => svg.classList.remove('kb'));
      svg.addEventListener('dblclick', () => set(0, end));
      svg.addEventListener(
        'wheel',
        e => {
          // Pincement du pavé tactile, ou Ctrl et molette : la page garde son défilement.
          if (!e.ctrlKey) return;
          e.preventDefault();
          zoom(Math.exp(Math.max(-50, Math.min(50, e.deltaY)) / 100), inv(point(e)));
        },
        { passive: false },
      );
      svg.addEventListener('keydown', e => {
        svg.classList.add('kb');
        const st = (b - a) / 60,
          k = { ArrowLeft: -st, ArrowRight: st }[e.key];
        if (k) {
          cur = T.at(t.m, Math.max(a, Math.min(b, (cur == null ? a : t.m[cur]) + k)));
          mark();
          say();
        } else if (e.key === '+' || e.key === '=') zoom(0.6);
        else if (e.key === '-') zoom(1.7);
        else return;
        e.preventDefault();
      });
      return svg;
    });
    box.redo = () => svg?.replaceChildren(...draw());
    return box;
  };
  /* ---------- FC selon l'allure ---------- */
  const cross = () => {
    const H = 330,
      L = 46,
      R = 14,
      TT = 26,
      B = 40;
    let svg,
      W = 0;
    const draw = () => {
      const [i, j] = span(),
        D = T.cloud(t, i, j, Math.max(10, +look.win), look.flat === 'plat');
      if (D.length < 3) return [h('text', { x: W / 2, y: H / 2, 'text-anchor': 'middle' }, 'Pas assez de points sur ce passage.')];
      const px = range(
          D.map(d => d.p),
          0,
          D.length - 1,
          6,
        ),
        py = range(
          D.map(d => d.hr),
          0,
          D.length - 1,
          3,
        ),
        // Vite à droite : une FC qui monte avec l'effort monte aussi à l'œil.
        X = p => L + (1 - Math.max(-0.02, Math.min(1.02, (p - px[0]) / (px[1] - px[0])))) * (W - L - R),
        Y = v => TT + (1 - Math.max(-0.02, Math.min(1.02, (v - py[0]) / (py[1] - py[0])))) * (H - TT - B),
        E = [
          h('text.ttl', { x: L, y: 14 }, 'FC (bpm)'),
          h(
            'text.ttl',
            { x: W - R, y: H - 4, 'text-anchor': 'end' },
            look.flat === 'plat' ? 'Allure à plat, plus vite à droite' : `${word}, plus vite à droite`,
          ),
        ],
        sx = [5, 10, 15, 20, 30, 60, 120].find(s => (px[1] - px[0]) / s <= W / 70) || 120;
      ticks(py[0], py[1], 6).forEach(v =>
        E.push(h('line.gl', { x1: L, x2: W - R, y1: Y(v), y2: Y(v) }), h('text', { x: L - 6, y: Y(v) + 4, 'text-anchor': 'end' }, v)),
      );
      for (let q = Math.ceil(px[0] / sx) * sx; q <= px[1]; q += sx)
        E.push(h('text', { x: X(q), y: H - 22, 'text-anchor': 'middle' }, fPace(q)));
      const dots = D.map((d, k) =>
        h('circle', { class: 'c' + Math.min(3, Math.floor((k / D.length) * 4)), cx: X(d.p), cy: Y(d.hr), r: D.length > 150 ? 4 : 5.5 }),
      );
      E.push(...dots);
      const near = e => {
        const q = svg.getBoundingClientRect(),
          x = e.clientX - q.left,
          y = e.clientY - q.top;
        let best = 0,
          bd = 1e9;
        D.forEach((d, k) => {
          const z = (X(d.p) - x) ** 2 + (Y(d.hr) - y) ** 2;
          if (z < bd) ((bd = z), (best = k));
        });
        dots.forEach((c, k) => c.classList.toggle('on', k === best && bd < 1600));
        cur = bd < 1600 ? D[best].i : null;
        say();
      };
      svg.onpointermove = near;
      svg.onpointerdown = near;
      svg.onpointerleave = e => {
        if (e.pointerType !== 'mouse') return;
        dots.forEach(c => c.classList.remove('on'));
        cur = null;
        say();
      };
      return E;
    };
    const box = fluid(H, w => {
      W = w;
      svg = h('svg.chart.trc-s', {
        width: W,
        height: H,
        viewBox: `0 0 ${W} ${H}`,
        role: 'img',
        'aria-label': 'Fréquence cardiaque selon l’allure, du début à la fin de la sortie',
      });
      svg.append(...draw());
      return svg;
    });
    box.redo = () => svg?.replaceChildren(...draw());
    return box;
  };
  /* ---------- Vue d'ensemble : la partie visible se déplace et s'étire ---------- */
  const strip = () => {
    const H = 46;
    let W = 0,
      win,
      svg;
    const X = m => (m / end) * W;
    const place = () => {
      if (!win) return;
      const x = X(a),
        w = Math.max(14, X(b) - x);
      win.replaceChildren(
        h('rect.out', { x: 0, y: 0, width: x, height: H }),
        h('rect.out', { x: x + w, y: 0, width: Math.max(0, W - x - w), height: H }),
        h('rect.win', { x: x + 1, y: 1, width: Math.max(0, w - 2), height: H - 2, rx: 7 }),
        h('rect.gr', { x: x + 4, y: H / 2 - 9, width: 4, height: 18, rx: 2 }),
        h('rect.gr', { x: x + w - 8, y: H / 2 - 9, width: 4, height: 18, rx: 2 }),
      );
    };
    const box = fluid(H, w => {
      W = w;
      const v = hr || pace,
        D = range(v, 0, n, 1) || [0, 1];
      let p = '';
      for (let x = 0; x <= W; x += 2) {
        const y = v[T.at(t.m, (x / W) * end)];
        if (y != null)
          p += `${p ? 'L' : 'M'}${x} ${(H - 6 - Math.max(0, Math.min(1, (hr ? y - D[0] : D[1] - y) / (D[1] - D[0]))) * (H - 12)).toFixed(1)}`;
      }
      win = h('g');
      svg = h(
        'svg.chart.trc-v',
        { width: W, height: H, viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true' },
        h('path', { class: 'cu ' + (hr ? 'or' : 'cy'), d: p }),
        win,
      );
      place();
      let g = null;
      const m = e => ((e.clientX - svg.getBoundingClientRect().left) / W) * end;
      svg.addEventListener('pointerdown', e => {
        const x = m(e),
          near = (22 / W) * end;
        svg.setPointerCapture(e.pointerId);
        const wide = b - a;
        g = Math.abs(x - a) < near && x < (a + b) / 2 ? 'a' : Math.abs(x - b) < near ? 'b' : 'mv';
        if (g === 'mv' && (x < a || x > b)) set(x - wide / 2, x + wide / 2);
        svg.from = [x, a, b];
      });
      svg.addEventListener('pointermove', e => {
        if (!g) return;
        const x = m(e),
          [x0, a0, b0] = svg.from;
        if (g === 'a') set(Math.min(x, b0 - MIN), b0);
        else if (g === 'b') {
          const y = Math.max(a0 + MIN, Math.min(end, x));
          set(a0, y);
        } else set(a0 + x - x0, b0 + x - x0);
      });
      ['pointerup', 'pointercancel'].forEach(k => svg.addEventListener(k, () => (g = null)));
      return svg;
    });
    box.redo = place;
    return box;
  };
  const mount = () => {
    cur = null;
    const xy = look.view === 'xy' && hr;
    host.replaceChildren(
      xy ? cross() : time(),
      h(
        'div.trc-z',
        btn('Dézoomer', () => zoom(1.7), icon('minus')),
        strip(),
        btn('Zoomer', () => zoom(0.6), icon('plus')),
      ),
    );
    if (xy)
      host.append(
        h(
          'p.small.muted.trc-l',
          h('i.c0'),
          h('i.c1'),
          h('i.c2'),
          h('i.c3'),
          'Du début à la fin. Si les points de fin sont plus hauts à la même allure, le cœur a dérivé.',
        ),
      );
    paint();
  };
  const btn = (l, fn, x) => h('button.ib', { type: 'button', 'aria-label': l, title: l, onclick: fn }, x);
  const all = h('button.link', { type: 'button', hidden: true, onclick: () => set(0, end) }, 'Tout voir');
  const tools = h(
    'div.trc-t',
    hr
      ? seg('Vue', { temps: 'Courbes', xy: 'FC selon l’allure' }, look.view, k => {
          look.view = k;
          mount();
        })
      : null,
    t.alt
      ? seg('Allure', { reel: 'Réelle', plat: 'À plat' }, look.flat, k => {
          look.flat = k;
          calc();
          mount();
        })
      : null,
    seg('Lissage', { 5: 'Fin', 15: 'Moyen', 45: 'Lisse' }, look.win, k => {
      look.win = k;
      calc();
      mount();
    }),
  );
  mount();
  return [
    h(
      'div.trc-g',
      { cls: box ? '' : 'solo' },
      box ? h('div.trc-mw', box, h('button.btn.trc-x', { type: 'button', onclick: big }, 'Agrandir la carte')) : null,
      h('div.trc-r', tools, h('div.trc-h', out, all), host),
    ),
    box ? null : h('p.small.muted', 'Pas de positions GPS dans cette sortie.'),
  ].filter(Boolean);
}
