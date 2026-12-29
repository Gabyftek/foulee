// Lecteur minimal de fichiers .FIT (Garmin, COROS, Suunto, Wahoo…). Sert dans le navigateur et, pour Garmin, sur le serveur.
const EPOCH = 631065600;
/* Type FIT : taille, lecture, valeur « absente ». */
const TY = {
  0: [1, (v, o) => v.getUint8(o), 255],
  1: [1, (v, o) => v.getInt8(o), 127],
  2: [1, (v, o) => v.getUint8(o), 255],
  0x83: [2, (v, o, le) => v.getInt16(o, le), 32767],
  0x84: [2, (v, o, le) => v.getUint16(o, le), 65535],
  0x85: [4, (v, o, le) => v.getInt32(o, le), 2147483647],
  0x86: [4, (v, o, le) => v.getUint32(o, le), 4294967295],
  0x88: [4, (v, o, le) => v.getFloat32(o, le), NaN],
  0x89: [8, (v, o, le) => v.getFloat64(o, le), NaN],
  10: [1, (v, o) => v.getUint8(o), 0],
  0x8b: [2, (v, o, le) => v.getUint16(o, le), 0],
  0x8c: [4, (v, o, le) => v.getUint32(o, le), 0],
};
const SEMI = 180 / 2 ** 31,
  POINT = [0, 1, 3, 4, 5];
/* full : rend aussi chaque point (heure, position, FC, cadence, distance, altitude). */
export function parseFit(buf, full = false) {
  const pts = full ? [] : null;
  const v = new DataView(buf);
  if (buf.byteLength < 14 || v.getUint32(8, false) !== 0x2e464954) throw new Error("Ce fichier n'est pas un .FIT valide.");
  let o = v.getUint8(0);
  const end = Math.min(buf.byteLength, o + v.getUint32(4, true)),
    defs = {},
    msgs = { 18: [], 19: [] },
    // Les points de la trace, des milliers par sortie, vont dans deux listes simples : heure et altitude.
    when = [],
    alts = [];
  let last = 0;
  while (o < end) {
    const h = v.getUint8(o++);
    let id,
      ts = null;
    if (h & 0x80) {
      id = (h >> 5) & 3;
      const off = h & 31;
      last += (off - (last & 31)) & 31;
      ts = last;
    } else id = h & 15;
    if (!(h & 0x80) && h & 0x40) {
      const le = v.getUint8(o + 1) === 0,
        g = v.getUint16(o + 2, le),
        n = v.getUint8(o + 4),
        keep = msgs[g],
        rec = g === 20,
        used = [];
      let size = 0;
      o += 5;
      for (let i = 0; i < n; i++, o += 3) {
        const num = v.getUint8(o),
          len = v.getUint8(o + 1),
          t = TY[v.getUint8(o + 2)];
        // Seuls l'heure et, pour les points de la trace, l'altitude sont utiles hors des tours et du résumé.
        if (t && len === t[0] && (num === 253 || keep || (rec && (num === 2 || num === 78 || (full && POINT.includes(num))))))
          used.push([num, size, t[1], t[2]]);
        size += len;
      }
      if (h & 0x20) {
        const k = v.getUint8(o++);
        for (let i = 0; i < k; i++, o += 3) size += v.getUint8(o + 1);
      }
      defs[id] = { le, keep, rec, used, size };
      continue;
    }
    const d = defs[id];
    if (!d) throw new Error('Fichier .FIT endommagé.');
    if (o + d.size > buf.byteLength) throw new Error('Fichier .FIT incomplet.');
    const m = d.keep || (full && d.rec) ? {} : null;
    let t = 0,
      low = null,
      high = null;
    for (const [num, at, read, none] of d.used) {
      const x = read(v, o + at, d.le);
      if (x === none || Number.isNaN(x)) continue;
      if (num === 253) t = x;
      if (m) m[num] = x;
      if (d.rec) {
        if (num === 2) low = x;
        else if (num === 78) high = x;
      }
    }
    o += d.size;
    if (t) last = t;
    else if (ts) {
      t = ts;
      if (m) m[253] = ts;
    }
    if (d.keep) d.keep.push(m);
    else if (pts && d.rec) {
      const a = high ?? low;
      pts.push({
        t: t + EPOCH,
        lat: m[0] == null ? null : m[0] * SEMI,
        lon: m[1] == null ? null : m[1] * SEMI,
        hr: m[3] ?? null,
        cad: m[4] ? m[4] * 2 : null,
        d: m[5] == null ? null : m[5] / 100,
        alt: a === null ? null : a / 5 - 500,
      });
    }
    if (d.rec && (high ?? low) !== null) {
      when.push(t);
      alts.push(high ?? low);
    }
  }
  const S = msgs[18],
    s = S.find(x => x[5] === 1) || S[0];
  if (!s) throw new Error('Aucune activité dans ce fichier.');
  if (s[5] !== 1) throw new Error("Cette activité n'est pas une course à pied.");
  const t0 = s[2],
    t1 = t0 + (s[7] || 0) / 1000;
  /* Premier point à partir d'une heure donnée (les points se suivent dans le temps). */
  const from = t => {
    let a = 0,
      z = when.length;
    while (a < z) {
      const i = (a + z) >> 1;
      if (when[i] < t) a = i + 1;
      else z = i;
    }
    return a;
  };
  const laps = msgs[19]
    .filter(l => l[2] >= t0 - 1 && l[2] <= t1 + 1 && l[9] > 0)
    .map(l => {
      const m = l[9] / 100,
        sec = (l[8] || l[7]) / 1000,
        up = l[21] || 0,
        dn = l[22] || 0;
      let net = up - dn;
      let a = -1,
        z = -1;
      for (let i = from(l[2]); i < when.length && when[i] <= l[253]; i++) {
        if (a < 0) a = i;
        z = i;
      }
      if (z > a) net = (alts[z] - alts[a]) / 5;
      return [
        Math.round(m),
        Math.round(sec),
        l[15] || 0,
        l[16] || 0,
        Math.round(((sec / m) * 1000) / grade(net / m)),
        up === 65535 ? 0 : up,
        dn === 65535 ? 0 : dn,
      ];
    });
  const start = t0 + EPOCH,
    km = (s[9] || 0) / 100000,
    sec = (s[8] || s[7]) / 1000;
  if (!(km > 0 && sec > 0)) throw new Error('Cette activité ne contient pas de distance.');
  const d = new Date(start * 1000),
    date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return {
    id: 'fit-' + start,
    date,
    start,
    name: s[6] === 3 ? 'Trail' : 'Course à pied',
    km: +km.toFixed(3),
    sec: Math.round(sec),
    hr: s[16] || 0,
    hrmax: s[17] || 0,
    laps,
    ...(pts ? { points: pts } : {}),
  };
}
/* Coût énergétique relatif selon la pente (Minetti), pour les montres qui ne donnent pas l'allure ajustée. */
export function grade(g) {
  g = Math.max(-0.15, Math.min(0.15, g || 0));
  return (155.4 * g ** 5 - 30.4 * g ** 4 - 43.3 * g ** 3 + 46.3 * g * g + 19.5 * g + 3.6) / 3.6;
}

/* Garmin Connect exporte l'original dans un .zip : on en extrait les .FIT. */
export async function readFiles(file) {
  const buf = await file.arrayBuffer(),
    v = new DataView(buf);
  if (buf.byteLength < 22 || v.getUint32(0, true) !== 0x04034b50) return [buf];
  let e = buf.byteLength - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Archive .zip illisible.');
  let p = v.getUint32(e + 16, true);
  const n = v.getUint16(e + 10, true),
    out = [];
  for (let i = 0; i < n; i++) {
    const m = v.getUint16(p + 10, true),
      size = v.getUint32(p + 20, true),
      nl = v.getUint16(p + 28, true),
      x = v.getUint16(p + 30, true),
      c = v.getUint16(p + 32, true),
      at = v.getUint32(p + 42, true),
      name = new TextDecoder().decode(new Uint8Array(buf, p + 46, nl));
    p += 46 + nl + x + c;
    if (!/\.fit$/i.test(name) || out.length >= 200) continue;
    const st = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true),
      raw = buf.slice(st, st + size);
    out.push(
      m === 0 ? raw : await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer(),
    );
  }
  if (!out.length) throw new Error("L'archive ne contient aucun fichier .FIT.");
  return out;
}
