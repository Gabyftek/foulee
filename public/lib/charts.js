// Graphiques SVG dessinés à la largeur réelle, avec lecture au survol, au doigt ou au clavier.
import { h } from './ui.js';
import { fNum } from './plan.js';
let uid = 0;
export function fluid(H, draw) {
  const box = h('div.plot');
  box.style.height = H + 'px'; // place réservée : la page ne saute pas quand le graphique arrive
  let w = 0;
  new ResizeObserver(() => {
    const W = Math.round(box.clientWidth);
    if (!W || W === w) return;
    w = W;
    box.replaceChildren(...[draw(W, H)].flat());
  }).observe(box);
  return box;
}
export const ticks = (lo, hi, n = 4) => {
  const r = hi - lo || 1,
    st = [1, 2, 5, 10, 15, 20, 30, 50, 100, 200, 500].find(s => r / s <= n) || 1000,
    o = [];
  for (let v = Math.ceil(lo / st) * st; v <= hi; v += st) o.push(v);
  return o;
};
/* o : { label, xs:[texte], series:[{name, color, v:[nombre|null], fill, dash, dots}], fmt, zero, invert, band:{lo,hi}, tip(i)->[lignes], now, flag, H } */
export function lines(o) {
  return fluid(o.H || 230, (W, H) => {
    const all = o.series
        .flatMap(s => s.v)
        .concat(o.band ? [...o.band.lo, ...o.band.hi] : [])
        .filter(v => v != null),
      mn = Math.min(...all),
      mx = Math.max(...all),
      pad = (mx - mn) * 0.14 || 3,
      a = o.zero ? 0 : mn - pad,
      b = mx + pad,
      L = 40,
      R = 10,
      T = 12,
      B = 26,
      n = o.xs.length,
      X = i => (n < 2 ? (L + W - R) / 2 : L + (i / (n - 1)) * (W - L - R)),
      Y = v => {
        const k = (v - a) / (b - a);
        return T + (o.invert ? k : 1 - k) * (H - T - B);
      };
    const id = 'g' + ++uid,
      runs = v => {
        const g = [];
        let c = [];
        v.forEach((x, i) => {
          if (x == null) {
            if (c.length) g.push(c);
            c = [];
          } else c.push(i);
        });
        if (c.length) g.push(c);
        return g;
      },
      fit = Math.max(2, Math.floor((W - L) / 74)),
      step = Math.max(1, Math.ceil(n / fit));
    const cross = h('line.cross', { y1: T, y2: H - B }),
      pts = o.series.map(s => h('circle.pt', { r: 5, cls: 'f-' + s.color })),
      tip = h('div.tip', { role: 'status' });
    let cur = n - 1;
    const show = i => {
      cur = Math.max(0, Math.min(n - 1, i));
      const x = X(cur);
      cross.setAttribute('x1', x);
      cross.setAttribute('x2', x);
      o.series.forEach((s, k) => {
        const v = s.v[cur];
        pts[k].style.display = v == null ? 'none' : '';
        if (v != null) {
          pts[k].setAttribute('cx', x);
          pts[k].setAttribute('cy', Y(v));
        }
      });
      tip.replaceChildren(...o.tip(cur).map((t, k) => h(k ? 'span' : 'b', t)));
      box.classList.add('on');
      o.on?.(cur);
      const tw = tip.offsetWidth || 140;
      tip.style.left = Math.max(0, Math.min(W - tw, x - tw / 2)) + 'px';
    };
    const hide = () => {
      box.classList.remove('on');
      o.on?.(null);
    };
    const move = e => {
      const r = svg.getBoundingClientRect();
      show(Math.round(((e.clientX - r.left - L) / (W - L - R)) * (n - 1)));
    };
    const svg = h(
      'svg.chart',
      {
        viewBox: `0 0 ${W} ${H}`,
        width: W,
        height: H,
        role: 'img',
        'aria-label': o.label,
        tabindex: 0,
        onpointermove: move,
        onpointerdown: move,
        onpointerleave: e => {
          if (e.pointerType === 'mouse') hide();
        },
        onblur: () => hide(),
        onkeydown: e => {
          const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
          if (d) {
            e.preventDefault();
            show(box.classList.contains('on') ? cur + d : cur);
          }
        },
      },
      h(
        'defs',
        o.series
          .filter(s => s.fill)
          .map(s =>
            h(
              'linearGradient',
              { id: id + s.color, x1: 0, x2: 0, y1: 0, y2: 1 },
              h('stop', { offset: '0', cls: 's-' + s.color, 'stop-opacity': 0.38 }),
              h('stop', { offset: '1', cls: 's-' + s.color, 'stop-opacity': 0.02 }),
            ),
          ),
      ),
      ticks(a, b).map(t =>
        h(
          'g',
          h('line.gl', { x1: L, x2: W - R, y1: Y(t), y2: Y(t) }),
          h('text', { x: L - 8, y: Y(t) + 4, 'text-anchor': 'end' }, o.fmt(t)),
        ),
      ),
      o.band
        ? h('path.band', {
            d:
              'M' +
              o.xs.map((_, i) => `${X(i)} ${Y(o.band.hi[i])}`).join('L') +
              'L' +
              o.xs
                .map((_, i) => `${X(i)} ${Y(o.band.lo[i])}`)
                .reverse()
                .join('L') +
              'Z',
          })
        : null,
      o.goal != null && o.goal > a && o.goal < b ? h('line.goal', { x1: L, x2: W - R, y1: Y(o.goal), y2: Y(o.goal) }) : null,
      o.now != null ? [h('line.now', { x1: X(o.now), x2: X(o.now), y1: T, y2: H - B })] : null,
      o.xs.map((t, i) =>
        i % step === 0 && (n - 1 - i >= step * 0.6 || i === n - 1)
          ? h('text', { x: X(i), y: H - 7, 'text-anchor': i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle' }, t)
          : null,
      ),
      h(
        'g.draw',
        o.series.map(s =>
          runs(s.v).map(g => {
            const d = 'M' + g.map(i => `${X(i)} ${Y(s.v[i])}`).join('L');
            return [
              s.fill && g.length > 1
                ? h('path', { d: d + `L${X(g.at(-1))} ${H - B}L${X(g[0])} ${H - B}Z`, fill: `url(#${id + s.color})` })
                : null,
              h('path.ln', { d, cls: 'l-' + s.color + (s.dash ? ' dash' : '') }),
              s.dots || g.length === 1 ? g.map(i => h('circle.dot', { cx: X(i), cy: Y(s.v[i]), r: 3.5, cls: 'f-' + s.color })) : null,
            ];
          }),
        ),
      ),
      cross,
      pts,
    );
    const box = h('div.pl', tip, svg);
    return box;
  });
}
/* Charge : deux courbes en haut, et en dessous la charge de chaque jour (ou semaine) empilée par sport.
   o : { label, xs:[texte], series:[{color, v}], bars:[{ from, to, parts:[{color, v}] }], tip(i)->[lignes], H } */
export function loadChart(o) {
  return fluid(o.H || 320, (W, H) => {
    const n = o.xs.length,
      L = 34,
      R = 12,
      T = 12,
      B = 26,
      low = 84, // hauteur des barres
      Hc = H - B - low - 22, // bas des courbes
      all = o.series.flatMap(s => s.v),
      mn = Math.min(...all),
      mx = Math.max(...all),
      pad = Math.max(3, (mx - mn) * 0.12),
      a = Math.max(0, mn - pad),
      b = mx + pad,
      X = i => (n < 2 ? (L + W - R) / 2 : L + (i / (n - 1)) * (W - L - R)),
      Y = v => T + (1 - (v - a) / (b - a)) * (Hc - T),
      one = n < 2 ? W - L - R : (W - L - R) / (n - 1),
      top = Math.max(1, ...o.bars.map(x => x.parts.reduce((t, p) => t + p.v, 0))),
      step = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((W - L) / 74)))),
      cross = h('line.cross', { y1: T, y2: H - B }),
      pts = o.series.map(s => h('circle.pt', { r: 5, cls: 'f-' + s.color })),
      tip = h('div.tip', { role: 'status' });
    let cur = n - 1;
    const show = i => {
      cur = Math.max(0, Math.min(n - 1, i));
      const x = X(cur);
      cross.setAttribute('x1', x);
      cross.setAttribute('x2', x);
      o.series.forEach((s, k) => {
        pts[k].setAttribute('cx', x);
        pts[k].setAttribute('cy', Y(s.v[cur]));
      });
      tip.replaceChildren(...o.tip(cur).map((t, k) => h(k ? 'span' : 'b', t)));
      box.classList.add('on');
      const tw = tip.offsetWidth || 140;
      tip.style.left = Math.max(0, Math.min(W - tw, x - tw / 2)) + 'px';
    };
    const hide = () => box.classList.remove('on'),
      move = e => {
        const r = svg.getBoundingClientRect();
        show(Math.round(((e.clientX - r.left - L) / (W - L - R)) * (n - 1)));
      };
    const svg = h(
      'svg.chart.load',
      {
        viewBox: `0 0 ${W} ${H}`,
        width: W,
        height: H,
        role: 'img',
        'aria-label': o.label,
        tabindex: 0,
        onpointermove: move,
        onpointerdown: move,
        onpointerleave: e => e.pointerType === 'mouse' && hide(),
        onblur: hide,
        onkeydown: e => {
          const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
          if (!d) return;
          e.preventDefault();
          show(box.classList.contains('on') ? cur + d : cur);
        },
      },
      ticks(a, b, 3).map(t =>
        h('g', h('line.gl', { x1: L, x2: W - R, y1: Y(t), y2: Y(t) }), h('text', { x: L - 8, y: Y(t) + 4, 'text-anchor': 'end' }, t)),
      ),
      h('line.gl', { x1: L, x2: W - R, y1: H - B, y2: H - B }),
      o.bars.map(q => {
        const gap = Math.min(3, one * (q.to - q.from + 1) * 0.2),
          x0 = Math.max(L - 4, X(q.from) - one / 2 + gap / 2),
          x1 = Math.min(W - R + 4, X(q.to) + one / 2 - gap / 2);
        let y = H - B;
        return q.parts
          .filter(p => p.v > 0)
          .map(p => {
            const k = (p.v / top) * low;
            y -= k;
            return h('rect', {
              x: x0,
              y,
              width: Math.max(1.5, x1 - x0),
              height: Math.max(1, k - (q.parts.length > 1 ? 0.8 : 0)),
              cls: 'f-' + p.color,
            });
          });
      }),
      o.xs.map((t, i) =>
        i % step === 0 && (n - 1 - i >= step * 0.6 || i === n - 1)
          ? h('text', { x: X(i), y: H - 7, 'text-anchor': i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle' }, t)
          : null,
      ),
      h(
        'g.draw',
        o.series.map(s => h('path.ln', { d: 'M' + s.v.map((v, i) => `${X(i)} ${Y(v)}`).join('L'), cls: 'l-' + s.color })),
      ),
      cross,
      pts,
    );
    const box = h('div.pl', tip, svg);
    return box;
  });
}
export const legend = L =>
  h(
    'p.key',
    L.map(([n, c, k]) => h('span', h('i', { cls: (k || '') + ' b-' + c }), n)),
  );
export function donut(parts, big, small) {
  // parts : [{ v, color, name }]
  const tot = parts.reduce((t, p) => t + p.v, 0) || 1,
    R = 62,
    C = 2 * Math.PI * R;
  let at = 0;
  const gap = parts.filter(p => p.v > 0).length > 1 ? 3 : 0;
  return h(
    'svg.donut',
    { viewBox: '0 0 160 160', role: 'img', 'aria-label': parts.map(p => `${p.name} ${Math.round((p.v / tot) * 100)} %`).join(', ') },
    parts.map(p => {
      const l = (p.v / tot) * C,
        e =
          l > gap
            ? h('circle', {
                cx: 80,
                cy: 80,
                r: R,
                cls: 'l-' + p.color,
                'stroke-dasharray': `${l - gap} ${C - l + gap}`,
                'stroke-dashoffset': -at,
                transform: 'rotate(-90 80 80)',
              })
            : null;
      at += l;
      return e;
    }),
    h('text.big', { x: 80, y: 84, 'text-anchor': 'middle' }, big),
    h('text', { x: 80, y: 102, 'text-anchor': 'middle' }, small),
  );
}
export function ring(v, tone, size = 'sm', label) {
  const R = 40,
    C = 2 * Math.PI * R;
  return h(
    'svg.ring',
    { cls: size, viewBox: '0 0 100 100', role: 'img', 'aria-label': `${label || 'Note'} ${v} sur 100` },
    h('circle.bg', { cx: 50, cy: 50, r: R }),
    h('circle', {
      cx: 50,
      cy: 50,
      r: R,
      cls: 'l-' + tone,
      'stroke-linecap': 'round',
      'stroke-dasharray': `${Math.max(0.01, (v / 100) * C)} ${C}`,
      transform: 'rotate(-90 50 50)',
    }),
    h('text', { x: 50, y: 60, 'text-anchor': 'middle' }, v),
  );
}
/* Tours : barres d'allure en équivalent plat, puis FC. laps = [m, s, fc, max, allure ajustée, D+, D-] */
export function lapsChart(laps, effort, target, fPace, hrBand) {
  return fluid(270, (W, H) => {
    const L = 40,
      R = 8,
      top = 12,
      h1 = 140,
      y2 = 186,
      h2 = 56,
      tot = laps.reduce((t, l) => t + l[0], 0),
      p = l => l[4] || (l[1] / l[0]) * 1000,
      big = laps.filter(l => l[0] >= 60).map(p),
      lo = Math.min(...big, target?.[0] ?? 1e9) - 8,
      hi = Math.min(Math.max(...big), lo + 260) + 14,
      Y = v => top + Math.max(0, Math.min(1, (v - lo) / (hi - lo))) * h1,
      hs = laps.map(l => l[2]).filter(Boolean),
      a = Math.min(...hs, hrBand?.[0] ?? 999) - 6,
      b = Math.max(...hs, hrBand?.[1] ?? 0) + 4,
      Z = v => y2 + (1 - (v - a) / (b - a)) * h2;
    let x = L;
    const pos = laps.map(l => {
        const w = (l[0] / tot) * (W - L - R),
          o = { x, w };
        x += w;
        return o;
      }),
      tip = h('div.tip', { role: 'status' }),
      sel = h('rect.sel', { y: top, height: y2 + h2 - top });
    let cur = 0;
    const show = i => {
      cur = Math.max(0, Math.min(laps.length - 1, i));
      const l = laps[cur],
        o = pos[cur];
      sel.setAttribute('x', o.x);
      sel.setAttribute('width', Math.max(2, o.w));
      tip.replaceChildren(
        h('b', `Tour ${cur + 1}, ${l[0] >= 1000 ? fNum(l[0] / 1000, 2) + ' km' : l[0] + ' m'}`),
        h('span', `${fPace((l[1] / l[0]) * 1000)} /km réels`),
        h('span', `${fPace(p(l))} en équivalent plat`),
        ...(l[2] ? [h('span', `${l[2]} bpm${l[5] ? `, D+ ${l[5]} m` : ''}`)] : []),
      );
      box.classList.add('on');
      const tw = tip.offsetWidth || 150;
      tip.style.left = Math.max(0, Math.min(W - tw, o.x + o.w / 2 - tw / 2)) + 'px';
    };
    const move = e => {
      const X = e.clientX - svg.getBoundingClientRect().left;
      const i = pos.findIndex(o => X >= o.x && X < o.x + o.w);
      if (i >= 0) show(i);
    };
    const svg = h(
      'svg.chart',
      {
        viewBox: `0 0 ${W} ${H}`,
        width: W,
        height: H,
        role: 'img',
        'aria-label': `Allure et fréquence cardiaque sur ${laps.length} tours`,
        tabindex: 0,
        onpointermove: move,
        onpointerdown: move,
        onpointerleave: e => {
          if (e.pointerType === 'mouse') box.classList.remove('on');
        },
        onblur: () => box.classList.remove('on'),
        onkeydown: e => {
          const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
          if (d) {
            e.preventDefault();
            show(cur + d);
          }
        },
      },
      sel,
      ticks(lo, hi, 4)
        .filter(t => Y(t) < top + h1)
        .map(t =>
          h(
            'g',
            h('line.gl', { x1: L, x2: W - R, y1: Y(t), y2: Y(t) }),
            h('text', { x: L - 8, y: Y(t) + 4, 'text-anchor': 'end' }, fPace(t)),
          ),
        ),
      h(
        'g.bars',
        laps.map((l, i) => {
          const y = Math.min(Y(p(l)), top + h1 - 3);
          return h('rect', {
            x: pos[i].x + 1,
            y,
            width: Math.max(1, pos[i].w - 2),
            height: top + h1 - y,
            rx: Math.min(3, pos[i].w / 4),
            cls: effort.has(i) ? 'f-cy' : 'f-dim',
          });
        }),
      ),
      target ? h('rect.tg', { x: L, width: W - L - R, y: Y(target[0]), height: Math.max(3, Y(target[1]) - Y(target[0])) }) : null,
      hs.length
        ? [
            hrBand ? h('rect.hb2', { x: L, width: W - L - R, y: Z(hrBand[1]), height: Math.max(2, Z(hrBand[0]) - Z(hrBand[1])) }) : null,
            [Math.min(...hs), Math.max(...hs)].map(v => h('text', { x: L - 8, y: Z(v) + 4, 'text-anchor': 'end' }, v)),
            h(
              'g.draw',
              h('path.ln', {
                cls: 'l-or',
                d:
                  'M' +
                  laps
                    .map((l, i) => (l[2] ? `${pos[i].x + pos[i].w / 2} ${Z(l[2])}` : null))
                    .filter(Boolean)
                    .join('L'),
              }),
            ),
          ]
        : null,
      h('text', { x: L, y: H - 6 }, '0 km'),
      h('text', { x: W - R, y: H - 6, 'text-anchor': 'end' }, fNum(tot / 1000, 1) + ' km'),
    );
    const box = h('div.pl', tip, svg);
    return box;
  });
}
