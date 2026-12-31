// Une séance de Foulée écrite dans la langue d'Intervals.icu : une ligne par étape, que le site traduit ensuite pour chaque montre.
import { wattsOf } from '../public/lib/cross.js';
const two = n => String(n).padStart(2, '0');
const mmss = s => `${Math.floor(Math.round(s) / 60)}:${two(Math.round(s) % 60)}`;
const time = s => {
  const h = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60),
    r = Math.round(s % 60);
  return `${h ? h + 'h' : ''}${m ? m + 'm' : ''}${r || !(h || m) ? r + 's' : ''}`;
};
const size = s => (s.m ? `${+(s.m / 1000).toFixed(3)}km` : time(s.s || 600));
/* Une étape sans cible est ignorée par certaines montres : chaque étape en reçoit une. */
const pace = (s, e) => {
  const p = s.p || (s.t === 'rec' ? [e + 45, e + 105] : [e - 10, e + 20]);
  return `${mmss(p[0])}-${mmss(p[1])}/km Pace`;
};
const power = (s, lv) => {
  const w = lv && wattsOf(s, lv);
  if (w) return `${Math.round(w[0])}-${Math.round(w[1])}w`;
  const f = s.f || { warm: [50, 65], easy: [60, 70], work: [88, 95], rec: [45, 55], cool: [45, 55] }[s.t];
  return `${f[0]}-${f[1]}%`;
};
export function toIcu(w, { ePace = 330, lv = null } = {}) {
  const bike = w.sport === 'velo',
    line = s => `- ${s.lap ? 'Press lap ' : ''}${size(s)} ${bike ? power(s, lv) : pace(s, ePace)}${s.t === 'rec' ? ' intensity=rest' : ''}`,
    out = [];
  for (const s of w.steps) {
    const prev = out.at(-1);
    if (!s.rep) prev && !prev.rep ? prev.L.push(line(s)) : out.push({ L: [line(s)] });
    // Une répétition d'une seule étape perd son nombre de tours en route : on l'écrit en entier.
    else if (s.sets.length < 2) {
      const L = Array.from({ length: Math.min(30, s.rep) }, () => s.sets.map(line)).flat();
      prev && !prev.rep ? prev.L.push(...L) : out.push({ L });
    } else out.push({ rep: s.rep, L: s.sets.map(line) });
  }
  return out.map(b => (b.rep ? `${b.rep}x\n` : '') + b.L.join('\n')).join('\n\n');
}
export const typeOf = w => (w.sport === 'velo' ? (w.ht ? 'VirtualRide' : 'Ride') : 'Run');
