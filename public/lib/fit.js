// Lecteur minimal de fichiers .FIT (Garmin, COROS, Suunto, Wahoo…). Tout se passe dans le navigateur.
const EPOCH = 631065600;
const TY = {
  0: [1, 'Uint8', 255],
  1: [1, 'Int8', 127],
  2: [1, 'Uint8', 255],
  0x83: [2, 'Int16', 32767],
  0x84: [2, 'Uint16', 65535],
  0x85: [4, 'Int32', 2147483647],
  0x86: [4, 'Uint32', 4294967295],
  0x88: [4, 'Float32', NaN],
  0x89: [8, 'Float64', NaN],
  10: [1, 'Uint8', 0],
  0x8b: [2, 'Uint16', 0],
  0x8c: [4, 'Uint32', 0],
};
export function parseFit(buf) {
  const v = new DataView(buf);
  if (buf.byteLength < 14 || v.getUint32(8, false) !== 0x2e464954) throw new Error("Ce fichier n'est pas un .FIT valide.");
  let o = v.getUint8(0);
  const end = Math.min(buf.byteLength, o + v.getUint32(4, true)),
    defs = {},
    msgs = { 18: [], 19: [], 20: [] };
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
        n = v.getUint8(o + 4);
      o += 5;
      const f = [];
      let dev = 0;
      for (let i = 0; i < n; i++, o += 3) f.push([v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2)]);
      if (h & 0x20) {
        const k = v.getUint8(o++);
        for (let i = 0; i < k; i++, o += 3) dev += v.getUint8(o + 1);
      }
      defs[id] = { le, g, f, dev };
      continue;
    }
    const d = defs[id];
    if (!d) throw new Error('Fichier .FIT endommagé.');
    const m = {},
      keep = msgs[d.g];
    for (const [num, size, bt] of d.f) {
      if (o + size > buf.byteLength) throw new Error('Fichier .FIT incomplet.');
      const t = TY[bt];
      if (t && size === t[0]) {
        const x = v['get' + t[1]](o, d.le);
        if (x !== t[2] && !Number.isNaN(x)) m[num] = x;
      }
      o += size;
    }
    o += d.dev;
    if (m[253]) last = m[253];
    else if (ts) m[253] = ts;
    if (keep) keep.push(m);
  }
  const S = msgs[18],
    s = S.find(x => x[5] === 1) || S[0];
  if (!s) throw new Error('Aucune activité dans ce fichier.');
  if (s[5] !== 1) throw new Error("Cette activité n'est pas une course à pied.");
  const recs = msgs[20],
    t0 = s[2],
    t1 = t0 + (s[7] || 0) / 1000;
  const laps = msgs[19]
    .filter(l => l[2] >= t0 - 1 && l[2] <= t1 + 1 && l[9] > 0)
    .map(l => {
      const m = l[9] / 100,
        sec = (l[8] || l[7]) / 1000,
        up = l[21] || 0,
        dn = l[22] || 0;
      let net = up - dn;
      const r = recs.filter(x => x[253] >= l[2] && x[253] <= l[253]),
        alt = r.map(x => x[78] ?? x[2]).filter(x => x != null);
      if (alt.length > 1) net = (alt.at(-1) - alt[0]) / 5;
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
