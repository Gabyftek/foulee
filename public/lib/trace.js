// Sortie seconde par seconde : distance, allure, FC, altitude et positions. Module pur, sauf la mise en réserve sur l'appareil.
import { grade } from './fit.js';
import { dist } from './route.js';
/* Points bruts d'un .FIT -> colonnes. s : temps couru (pauses retirées), m : mètres, hr, alt, at : [lat, lon] ou null. */
export function build(P) {
  const T = { t: [], s: [], m: [], hr: [], alt: [], at: [], cad: [] };
  let s = 0,
    m = 0,
    pp = null,
    pt = null,
    off = 0;
  for (const p of P) {
    if (!p.t || (pt && p.t <= pt.t)) continue;
    const at = p.lat != null && p.lon != null && (p.lat || p.lon) ? [p.lat, p.lon] : null,
      dt = pt ? p.t - pt.t : 0;
    let d;
    if (p.d != null) {
      if (!pt) off = p.d;
      d = Math.max(m, p.d - off);
    } else d = m + (at && pp ? dist(pp, at) : 0);
    // Un trou sans distance est une pause.
    s += dt > 10 && (d - m) / dt < 0.6 ? 1 : dt;
    m = d;
    if (at) pp = at;
    T.t.push(p.t);
    T.s.push(s);
    T.m.push(Math.round(m * 10) / 10);
    T.hr.push(p.hr > 30 ? p.hr : null);
    T.alt.push(p.alt ?? null);
    T.at.push(at);
    T.cad.push(p.cad || null);
    pt = p;
  }
  if (T.t.length < 10 || !(m > 0)) throw new Error('Cette sortie ne contient pas de points détaillés.');
  // Altitude lissée sur 30 m environ : le capteur tremble, et la pente en dépend.
  const has = T.alt.some(x => x != null);
  T.alt = has ? smooth(T.alt, T.m, 30) : null;
  if (!T.at.some(Boolean)) T.at = null;
  if (!T.hr.some(Boolean)) T.hr = null;
  return T;
}
function smooth(v, m, r) {
  const out = [];
  let a = 0,
    b = 0,
    sum = 0,
    n = 0;
  for (let i = 0; i < v.length; i++) {
    while (b < v.length && m[b] <= m[i] + r) {
      if (v[b] != null) ((sum += v[b]), n++);
      b++;
    }
    while (m[a] < m[i] - r) {
      if (v[a] != null) ((sum -= v[a]), n--);
      a++;
    }
    out.push(n ? Math.round((sum / n) * 100) / 100 : null);
  }
  return out;
}
/* Premier point à partir d'une valeur, dans une colonne croissante. */
export function at(L, x) {
  let a = 0,
    z = L.length - 1;
  while (a < z) {
    const i = (a + z) >> 1;
    if (L[i] < x) a = i + 1;
    else z = i;
  }
  return a;
}
/* Allure en s/km autour de chaque point, sur w secondes. flat : en équivalent plat. À l'arrêt : null. */
export function paces(T, w, flat) {
  const n = T.s.length,
    out = new Array(n);
  let a = 0,
    b = 0;
  for (let i = 0; i < n; i++) {
    while (T.s[a] < T.s[i] - w / 2) a++;
    while (b < n - 1 && T.s[b] < T.s[i] + w / 2) b++;
    const d = T.m[b] - T.m[a],
      s = T.s[b] - T.s[a];
    let p = d > 0.5 ? (s / d) * 1000 : null;
    if (p && flat && T.alt) p /= grade((T.alt[b] - T.alt[a]) / Math.max(d, 8));
    out[i] = p && p < 900 ? p : null;
  }
  return out;
}
export function hearts(T, w) {
  return T.hr && smooth(T.hr, T.s, w / 2);
}
/* Bilan entre deux points. */
export function stats(T, i, j) {
  const m = T.m[j] - T.m[i],
    s = T.s[j] - T.s[i];
  let hs = 0,
    hn = 0,
    mx = 0,
    up = 0,
    down = 0,
    ref = null,
    eq = 0;
  for (let k = i; k <= j; k++) {
    const x = T.hr?.[k],
      dt = k > i ? T.s[k] - T.s[k - 1] : 0;
    if (x) {
      hs += x * dt;
      hn += dt;
      mx = Math.max(mx, x);
    }
    if (T.alt?.[k] != null) {
      // Seuil de 1 m : les petites vagues du capteur ne comptent pas.
      if (ref === null) ref = T.alt[k];
      const e = T.alt[k] - ref;
      if (Math.abs(e) >= 1) {
        if (e > 0) up += e;
        else down -= e;
        ref = T.alt[k];
      }
    }
  }
  if (T.alt)
    for (let k = i; k < j;) {
      const q = Math.min(j, Math.max(k + 1, at(T.m, T.m[k] + 50))),
        d = T.m[q] - T.m[k];
      if (d > 0) eq += d * grade((T.alt[q] - T.alt[k]) / Math.max(d, 8));
      k = q;
    }
  return {
    m,
    s,
    pace: m > 0 ? (s / m) * 1000 : null,
    gap: eq > 0 ? (s / eq) * 1000 : null,
    hr: hn ? Math.round(hs / hn) : null,
    max: mx || null,
    up: Math.round(up),
    down: Math.round(down),
  };
}
/* Nuage FC face à l'allure : moyennes par tranches de sec secondes. */
export function cloud(T, i, j, sec, flat) {
  if (!T.hr) return [];
  const out = [];
  for (let k = i; k < j;) {
    const q = Math.min(j, Math.max(k + 1, at(T.s, T.s[k] + sec))),
      x = stats(T, k, q),
      p = flat ? x.gap : x.pace;
    if (x.s >= sec * 0.7 && p && p < 600 && x.hr) out.push({ p, hr: x.hr, i: (k + q) >> 1 });
    k = q;
  }
  return out;
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
export function gpx(name, T) {
  const L = [];
  T.at?.forEach((p, i) => {
    if (!p) return;
    const x = [T.hr?.[i] && `<gpxtpx:hr>${T.hr[i]}</gpxtpx:hr>`, T.cad[i] && `<gpxtpx:cad>${T.cad[i]}</gpxtpx:cad>`]
      .filter(Boolean)
      .join('');
    L.push(
      `<trkpt lat="${p[0].toFixed(6)}" lon="${p[1].toFixed(6)}">${T.alt?.[i] != null ? `<ele>${T.alt[i].toFixed(1)}</ele>` : ''}<time>${new Date(T.t[i] * 1000).toISOString()}</time>${x ? `<extensions><gpxtpx:TrackPointExtension>${x}</gpxtpx:TrackPointExtension></extensions>` : ''}</trkpt>`,
    );
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Foulee" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">
<trk><name>${esc(name)}</name><type>running</type><trkseg>
${L.join('\n')}
</trkseg></trk>
</gpx>
`;
}

/* ---------- Réserve sur l'appareil, jamais sur le serveur ---------- */
export const TRACES = 'foulee-traces';
const key = id => '/trace/' + encodeURIComponent(id);
export async function kept(id) {
  try {
    const r = await (await caches.open(TRACES)).match(key(id));
    return r ? await r.json() : null;
  } catch {
    return null;
  }
}
export async function keep(id, T) {
  try {
    const c = await caches.open(TRACES);
    await c.put(key(id), new Response(JSON.stringify(T)));
    const L = await c.keys();
    for (const k of L.slice(0, Math.max(0, L.length - 150))) await c.delete(k);
  } catch {}
}
