// Géométrie des itinéraires : distances, boucles, dénivelé, fichiers GPX. Module pur. Un point : [lat, lon] ; altitude à part.
const RAD = Math.PI / 180,
  R = 6371008.8;
export const dist = (a, b) => {
  const s = Math.sin(((b[0] - a[0]) * RAD) / 2),
    t = Math.sin(((b[1] - a[1]) * RAD) / 2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s * s + Math.cos(a[0] * RAD) * Math.cos(b[0] * RAD) * t * t)));
};
export const length = L => L.reduce((t, p, i) => (i ? t + dist(L[i - 1], p) : 0), 0);
/* Point situé à m mètres de a, dans la direction b (degrés, 0 = nord). */
export const toward = (a, b, m) => [
  a[0] + (m * Math.cos(b * RAD)) / R / RAD,
  a[1] + (m * Math.sin(b * RAD)) / (R * Math.cos(a[0] * RAD)) / RAD,
];
/* Tracé compressé (polyline à 5 décimales). */
export function encode(L) {
  let out = '',
    a = 0,
    b = 0;
  const put = v => {
    v = v < 0 ? ~(v << 1) : v << 1;
    while (v >= 32) {
      out += String.fromCharCode((32 | (v & 31)) + 63);
      v >>= 5;
    }
    out += String.fromCharCode(v + 63);
  };
  for (const p of L) {
    const x = Math.round(p[0] * 1e5),
      y = Math.round(p[1] * 1e5);
    put(x - a);
    put(y - b);
    a = x;
    b = y;
  }
  return out;
}
export function decode(s) {
  const out = [];
  let i = 0,
    a = 0,
    b = 0;
  const get = () => {
    let r = 0,
      n = 0,
      c;
    do {
      c = s.charCodeAt(i++) - 63;
      if (!(c >= 0 && c < 64) || n > 30) throw new Error('Tracé illisible.');
      r |= (c & 31) << n;
      n += 5;
    } while (c >= 32);
    return r & 1 ? ~(r >> 1) : r >> 1;
  };
  while (i < s.length) {
    a += get();
    b += get();
    out.push([a / 1e5, b / 1e5]);
  }
  return out;
}
/* Retire les allers-retours dans une impasse, laissés par les points de passage d'une boucle. */
export function despur(L) {
  const out = [],
    same = (p, q) => Math.abs(p[0] - q[0]) < 2e-5 && Math.abs(p[1] - q[1]) < 2e-5;
  for (const p of L) {
    if (out.length && same(out.at(-1), p)) continue;
    if (out.length > 1 && same(out.at(-2), p)) out.pop();
    else out.push(p);
  }
  return out;
}
/* Points de passage d'une boucle ronde qui part de a dans la direction donnée. */
export function circle(a, m, bearing, n = 4) {
  const r = m / (2 * Math.PI),
    c = toward(a, bearing, r);
  return Array.from({ length: n }, (_, i) => toward(c, bearing + 180 + ((i + 1) * 360) / (n + 1), r));
}
/* Cherche une boucle de la longueur voulue. ask(points) renvoie un tracé ; quelques essais suffisent. */
export async function loop(a, m, bearing, ask, tries = 4, k = 0.78) {
  let best = null,
    err;
  for (let i = 0; i < tries; i++) {
    const via = circle(a, m * k, bearing);
    let L;
    try {
      L = despur(await ask([a, ...via, a]));
    } catch (e) {
      err = e;
      if (e.stop) break;
      bearing += 70;
      continue;
    }
    const d = length(L),
      off = Math.abs(d - m) / m;
    if (d > 300 && (!best || off < best.off)) best = { line: L, m: d, off, via, k };
    if (off < 0.04) break;
    k *= Math.max(0.55, Math.min(1.7, m / Math.max(d, m * 0.3)));
  }
  if (!best) throw err || new Error('Aucune boucle trouvée ici. Essaie un autre départ ou une autre distance.');
  return best;
}
/* La boucle la plus plate parmi quelques directions. heights(line) renvoie les altitudes ; step(i, n) suit l'avancement.
   S'arrête dès qu'une boucle monte de moins de 4 m par kilomètre. */
export async function flattest(a, m, bearing, ask, heights, step = () => {}, n = 4) {
  let best = null,
    k,
    err;
  for (let i = 0; i < n; i++) {
    step(i + 1, n);
    let r;
    try {
      r = await loop(a, m, bearing + (i * 360) / n, ask, k ? 2 : 3, k);
    } catch (e) {
      err = e;
      if (e.stop) break;
      continue;
    }
    k = r.k;
    r.alt = await heights(r.line).catch(e => {
      if (e.old) throw e;
      return [];
    });
    const up = r.alt.length > 1 ? climb(r.alt).up / (r.m / 1000) : 15;
    r.score = up + r.off * 60; // une distance très fausse pèse autant qu'un peu de dénivelé
    if (!best || r.score < best.score) best = r;
    if (up < 4 && r.off < 0.08) break;
  }
  if (!best) throw err;
  return best;
}
/* Morceau du tracé entre deux distances. */
export function cut(L, from, to) {
  const out = [];
  let d = 0;
  const mix = (p, q, f) => [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
  for (let i = 1; i < L.length; i++) {
    const s = dist(L[i - 1], L[i]);
    if (s && d + s >= from && d <= to) {
      if (!out.length) out.push(mix(L[i - 1], L[i], Math.max(0, (from - d) / s)));
      out.push(d + s >= to ? mix(L[i - 1], L[i], (to - d) / s) : L[i]);
    }
    d += s;
    if (d >= to) break;
  }
  return out;
}
/* Altitude à la distance m, dans une liste régulière qui couvre tot mètres. */
const altAt = (alt, tot, m) => {
  const x = Math.max(0, Math.min(alt.length - 1, (m / tot) * (alt.length - 1))),
    i = Math.min(alt.length - 2, Math.floor(x));
  return alt[i] + (alt[i + 1] - alt[i]) * (x - i);
};
/* Virages serrés : ils cassent l'allure autant qu'une bosse. */
const bends = L => {
  const S = sample(L, Math.max(3, Math.round(length(L) / 40))).map(x => x.p),
    k = Math.cos(S[0][0] * RAD),
    H = S.slice(1).map((p, i) => Math.atan2((p[1] - S[i][1]) * k, p[0] - S[i][0]) / RAD);
  return H.slice(1).filter((x, i) => Math.abs(((x - H[i] + 540) % 360) - 180) > 55).length;
};
/* La portion la plus plate d'une longueur donnée, si possible vers la distance souhaitée depuis le départ. */
export function flatWindow(L, alt, len, target) {
  const tot = length(L);
  let best = null;
  for (let a = Math.min(300, Math.max(0, tot - len)); a + len <= tot + 1; a += 50) {
    const n = Math.max(4, Math.round(len / 40)),
      A = Array.from({ length: n + 1 }, (_, i) => altAt(alt, tot, a + (len * i) / n)),
      range = Math.max(...A) - Math.min(...A),
      soft = (range / len) * 1000 + Math.abs(a - target) / 700;
    if (best && soft >= best.score) continue;
    const score = soft + bends(cut(L, a, a + len)) * 1.5;
    if (!best || score < best.score) best = { from: a, to: a + len, range, score };
  }
  return best;
}
/* Un aller vers une zone plate, où les efforts se font en allers-retours. Essaie plusieurs directions. */
export async function flatZone(a, len, target, bearing, ask, heights, step = () => {}, n = 6) {
  let best = null,
    err;
  for (let i = 0; i < n; i++) {
    step(i + 1, n);
    let L, alt;
    try {
      L = despur(await ask([a, toward(a, bearing + (i * 360) / n, (target + len) * 1.08)]));
      if (length(L) < len + 200) continue;
      alt = await heights(L);
    } catch (e) {
      if (e.old) throw e;
      err = e;
      if (e.stop) break;
      continue;
    }
    if (alt.length < 2) continue;
    const w = flatWindow(L, alt, len, target);
    if (!w || (best && w.score >= best.score)) continue;
    const tot = length(L),
      k = Math.max(12, Math.min(75, Math.round(w.to / 60))),
      out = Array.from({ length: k }, (_, j) => Math.round(altAt(alt, tot, (w.to * j) / (k - 1)) * 10) / 10),
      go = cut(L, 0, w.to);
    best = { ...w, go, line: [...go, ...go.slice(0, -1).reverse()], alt: [...out, ...out.slice(0, -1).reverse()] };
    if ((w.range / len) * 1000 < 4 && w.score < 5) break;
  }
  if (!best) throw err || new Error('Aucune zone plate trouvée ici. Essaie un autre départ ou une boucle.');
  return best;
}
/* Ajoute un point de passage là où il rallonge le moins. swap : remplace plutôt le point le plus proche. */
export function weave(a, via, b, p, swap) {
  if (swap && via.length) {
    const i = via.reduce((k, v, j) => (dist(v, p) < dist(via[k], p) ? j : k), 0);
    return via.map((v, j) => (j === i ? p : v));
  }
  const L = [a, ...via, b];
  let at = 1,
    low = Infinity;
  for (let i = 1; i < L.length; i++) {
    const x = dist(L[i - 1], p) + dist(p, L[i]) - dist(L[i - 1], L[i]);
    if (x < low) ((low = x), (at = i));
  }
  return [...via.slice(0, at - 1), p, ...via.slice(at - 1)];
}
/* n points régulièrement espacés le long du tracé, avec leur distance depuis le départ. */
export function sample(L, n) {
  const tot = length(L),
    out = [];
  let i = 1,
    d0 = 0,
    seg = L.length > 1 ? dist(L[0], L[1]) : 0;
  for (let k = 0; k < n; k++) {
    const at = (tot * k) / (n - 1);
    while (i < L.length - 1 && d0 + seg < at) {
      d0 += seg;
      i++;
      seg = dist(L[i - 1], L[i]);
    }
    const f = seg ? Math.max(0, Math.min(1, (at - d0) / seg)) : 0,
      p = L[i - 1],
      q = L[i] || p;
    out.push({ d: at, p: [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f] });
  }
  return out;
}
/* D+ et D-, sans compter les petites irrégularités de moins de h mètres. */
export function climb(alt, h = 3) {
  let up = 0,
    down = 0,
    ref = alt[0];
  for (const a of alt) {
    if (a - ref >= h) {
      up += a - ref;
      ref = a;
    } else if (ref - a >= h) {
      down += ref - a;
      ref = a;
    }
  }
  return { up: Math.round(up), down: Math.round(down) };
}
/* Version légère, pour une vignette. */
export const thumb = (L, n = 48) => sample(L, Math.min(n, Math.max(2, L.length))).map(x => x.p);
/* Bornes kilométriques. */
export function marks(L) {
  const n = Math.floor((length(L) + 0.5) / 1000),
    step = n > 24 ? 5 : n > 12 ? 2 : 1,
    out = [];
  let k = step,
    d = 0;
  for (let i = 1; i < L.length; i++) {
    const s = dist(L[i - 1], L[i]);
    while (k <= n && d + s >= k * 1000 - 0.5) {
      const f = (k * 1000 - d) / s;
      out.push({ km: k, p: [L[i - 1][0] + (L[i][0] - L[i - 1][0]) * f, L[i - 1][1] + (L[i][1] - L[i - 1][1]) * f] });
      k += step;
    }
    d += s;
  }
  return out;
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
/* alt : altitudes régulièrement espacées le long du tracé, ou vide. */
export function gpx(name, L, alt = []) {
  const tot = length(L);
  let d = 0;
  const ele = m => {
    if (alt.length < 2 || !tot) return '';
    const x = (m / tot) * (alt.length - 1),
      i = Math.min(alt.length - 2, Math.floor(x));
    return `<ele>${(alt[i] + (alt[i + 1] - alt[i]) * (x - i)).toFixed(1)}</ele>`;
  };
  const pts = L.map((p, i) => {
    if (i) d += dist(L[i - 1], p);
    return `<trkpt lat="${p[0].toFixed(5)}" lon="${p[1].toFixed(5)}">${ele(d)}</trkpt>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Foulee" xmlns="http://www.topografix.com/GPX/1/1">
<metadata><name>${esc(name)}</name></metadata>
<trk><name>${esc(name)}</name><type>running</type><trkseg>
${pts.join('\n')}
</trkseg></trk>
</gpx>
`;
}
/* Lit un fichier GPX : trace, sinon itinéraire. */
export function readGpx(txt) {
  const tag = /<trkpt\b/i.test(txt) ? 'trkpt' : 'rtept',
    L = [],
    alt = [];
  for (const m of txt.matchAll(new RegExp(`<${tag}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${tag}>)`, 'gi'))) {
    const a = +/\blat\s*=\s*["']([-\d.]+)/i.exec(m[1])?.[1],
      o = +/\blon\s*=\s*["']([-\d.]+)/i.exec(m[1])?.[1],
      e = /<ele>\s*([-\d.]+)/i.exec(m[2] || '');
    if (!(Math.abs(a) <= 90 && Math.abs(o) <= 180)) continue;
    if (L.length && dist(L.at(-1), [a, o]) < 2) continue;
    L.push([a, o]);
    alt.push(e ? +e[1] : null);
  }
  if (L.length < 2) throw new Error('Ce fichier ne contient pas de tracé GPX.');
  const un = s =>
    s
      .replace(/<!\[CDATA\[|\]\]>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;|&#39;/g, "'");
  const nm = /<(?:trk|rte|metadata)>[\s\S]*?<name>([\s\S]*?)<\/name>/i.exec(txt);
  return { name: nm ? un(nm[1]).trim().slice(0, 80) : '', line: L, alt: alt.every(x => x != null) ? alt : null };
}
/* Altitudes d'un fichier, ramenées à n points réguliers. */
export function even(L, alt, n) {
  const D = [0];
  for (let i = 1; i < L.length; i++) D.push(D[i - 1] + dist(L[i - 1], L[i]));
  let i = 0;
  return Array.from({ length: n }, (_, k) => {
    const at = (D.at(-1) * k) / (n - 1);
    while (i < D.length - 2 && D[i + 1] < at) i++;
    const s = D[i + 1] - D[i],
      f = s ? Math.max(0, Math.min(1, (at - D[i]) / s)) : 0;
    return alt[i] + (alt[i + 1] - alt[i]) * f;
  });
}
export const slug = s =>
  String(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w ]+/g, ' ')
    .trim()
    .replace(/\s+/g, '-')
    .toLowerCase()
    .slice(0, 50) || 'itineraire';
