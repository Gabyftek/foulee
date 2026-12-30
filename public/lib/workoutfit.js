// Écrit une séance au format .FIT « workout », lisible par les montres Garmin (dossier GARMIN/NewFiles).
import { watts, hrAt } from './cross.js';
const enc = new TextEncoder();
const crc = b => {
  const T = [0, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401, 0xa001, 0x6c00, 0x7800, 0xb401, 0x5000, 0x9c01, 0x8801, 0x4400];
  let c = 0;
  for (const x of b) {
    let t = T[c & 15];
    c = (c >> 4) & 0xfff;
    c = c ^ t ^ T[x & 15];
    t = T[c & 15];
    c = (c >> 4) & 0xfff;
    c = c ^ t ^ T[(x >> 4) & 15];
  }
  return c;
};
const num = (v, n) => Array.from({ length: n }, (_, i) => Math.floor(v / 2 ** (8 * i)) & 255);
const str = (s, n) => {
  const b = [];
  for (const ch of s) {
    const e = enc.encode(ch);
    if (b.length + e.length > n - 1) break;
    b.push(...e);
  }
  return [...b, ...Array(n - b.length).fill(0)];
};
/* c : repères de la personne, pour les cibles de puissance à vélo. */
export function workoutFit(w, created = Date.now(), c = {}) {
  const out = [],
    def = (l, g, f) => out.push(0x40 | l, 0, 0, ...num(g, 2), f.length, ...f.flat()),
    row = (l, ...v) => out.push(l, ...v.flat()),
    S = [];
  const add = s0 => {
    const pw = s0.f && c.ftp && c.watts !== false ? watts(s0.f, c.ftp) : null,
      s = s0.f && !pw ? { ...s0, hr: hrAt(s0.f, c.lthrV) } : s0;
    const dist = !!s.m,
      hr = s.hr && (!s.p || s.t !== 'work'),
      sp = p => Math.round(1e6 / p);
    S.push({
      n: { warm: 'Echauffement', cool: 'Retour au calme', easy: 'Facile', rec: 'Recuperation', work: 'Effort' }[s.t],
      dt: s.lap ? 5 : dist ? 1 : 0, // 5 : libre, jusqu'au bouton Lap
      dv: s.lap ? 0 : dist ? s.m * 100 : s.s * 1000,
      tt: pw ? 4 : hr ? 1 : s.p ? 0 : 2,
      tv: 0,
      lo: pw ? pw[0] + 1000 : hr ? s.hr[0] + 100 : s.p ? sp(s.p[1]) : 0,
      hi: pw ? pw[1] + 1000 : hr ? s.hr[1] + 100 : s.p ? sp(s.p[0]) : 0,
      it: { warm: 2, cool: 3, rec: 1 }[s.t] ?? 0,
    });
  };
  for (const s of w.steps)
    if (s.rep) {
      const first = S.length;
      s.sets.forEach(add);
      S.push({ n: '', dt: 6, dv: first, tt: 2, tv: s.rep, lo: 0, hi: 0, it: 0 });
    } else add(s);
  def(0, 0, [
    [0, 1, 0],
    [1, 2, 0x84],
    [2, 2, 0x84],
    [3, 4, 0x8c],
    [4, 4, 0x86],
  ]);
  row(0, 5, num(255, 2), num(1, 2), num((Math.floor(created / 1000) % 1e9) + 1, 4), num(Math.floor(created / 1000) - 631065600, 4));
  def(1, 26, [
    [4, 1, 0],
    [5, 4, 0x8c],
    [6, 2, 0x84],
    [8, 40, 7],
  ]);
  row(1, w.sport === 'velo' ? 2 : 1, num(32, 4), num(S.length, 2), str(w.title, 40));
  def(2, 27, [
    [254, 2, 0x84],
    [0, 20, 7],
    [1, 1, 0],
    [2, 4, 0x86],
    [3, 1, 0],
    [4, 4, 0x86],
    [5, 4, 0x86],
    [6, 4, 0x86],
    [7, 1, 0],
  ]);
  S.forEach((s, i) => row(2, num(i, 2), str(s.n, 20), s.dt, num(s.dv, 4), s.tt, num(s.tv, 4), num(s.lo, 4), num(s.hi, 4), s.it));
  const head = [14, 0x20, ...num(21158, 2), ...num(out.length, 4), 0x2e, 0x46, 0x49, 0x54],
    all = [...head, ...num(crc(head), 2), ...out];
  return new Uint8Array([...all, ...num(crc(all), 2)]);
}
