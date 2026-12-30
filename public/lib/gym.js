// Renforcement : exercices, séances prêtes, durée, lecture d'un programme écrit en texte. Module pur, partagé avec le serveur.
import { fNum } from './plan.js';
/* Groupes : une seule zone principale par exercice, pour équilibrer la semaine. */
export const ZONES = {
  jambes: 'Jambes',
  mollets: 'Mollets et pieds',
  hanches: 'Hanches et fessiers',
  tronc: 'Gainage',
  haut: 'Haut du corps',
  mobilite: 'Mobilité',
};
/* [nom, zone, unité par défaut (r : répétitions, s : secondes), par côté, conseil] */
export const EXOS = [
  ['Squat', 'jambes', 'r', 0, 'Descends comme pour t’asseoir, talons au sol, dos droit.'],
  ['Squat sauté', 'jambes', 'r', 0, 'Réception souple et silencieuse. Arrête quand les sauts baissent.'],
  ['Fente avant', 'jambes', 'r', 1, 'Genou avant au-dessus du pied, buste droit.'],
  ['Fente arrière', 'jambes', 'r', 1, 'Recule loin, pousse dans le talon avant pour remonter.'],
  ['Fente bulgare', 'jambes', 'r', 1, 'Pied arrière sur un banc, l’essentiel du poids sur la jambe avant.'],
  ['Montée sur banc', 'jambes', 'r', 1, 'Monte avec la jambe du dessus, sans impulsion de l’autre.'],
  ['Chaise contre un mur', 'jambes', 's', 0, 'Cuisses parallèles au sol, dos plaqué.'],
  ['Soulevé de terre jambes tendues', 'jambes', 'r', 0, 'Hanches en arrière, dos plat, charge près des jambes.'],
  ['Mollets debout', 'mollets', 'r', 0, 'Monte haut, redescends en trois secondes.'],
  ['Mollets sur une jambe', 'mollets', 'r', 1, 'Sur une marche, talon qui descend sous le niveau du pied.'],
  ['Mollets genou fléchi', 'mollets', 'r', 1, 'Genou plié : c’est le soléaire qui travaille, très utile en course.'],
  ['Corde à sauter', 'mollets', 's', 0, 'Petits sauts, chevilles toniques.'],
  ['Équilibre sur un pied', 'mollets', 's', 1, 'Pieds nus, yeux fermés si c’est trop facile.'],
  ['Pont fessier', 'hanches', 'r', 0, 'Serre les fessiers en haut, sans creuser le dos.'],
  ['Pont sur une jambe', 'hanches', 'r', 1, 'Bassin horizontal du début à la fin.'],
  ['Marche latérale avec élastique', 'hanches', 'r', 1, 'Genoux légèrement fléchis, pieds parallèles.'],
  ['Abduction allongée', 'hanches', 'r', 1, 'Jambe légèrement en arrière, pointe du pied vers le bas.'],
  ['Soulevé de terre sur une jambe', 'hanches', 'r', 1, 'Bassin droit, le buste et la jambe arrière bougent ensemble.'],
  ['Planche', 'tronc', 's', 0, 'Corps aligné, fessiers serrés, respire.'],
  ['Planche latérale', 'tronc', 's', 1, 'Hanche haute, épaule au-dessus du coude.'],
  ['Dead bug', 'tronc', 'r', 1, 'Bas du dos collé au sol, bras et jambe opposés.'],
  ['Bird dog', 'tronc', 'r', 1, 'Allonge bras et jambe opposés sans tourner le bassin.'],
  ['Mountain climber', 'tronc', 's', 0, 'Épaules au-dessus des mains, bassin bas.'],
  ['Superman', 'tronc', 's', 0, 'Regard au sol, décolle peu, tiens.'],
  ['Pompes', 'haut', 'r', 0, 'Corps gainé. Sur les genoux si besoin.'],
  ['Tirage élastique ou haltère', 'haut', 'r', 1, 'Coude près du corps, omoplate qui recule.'],
  ['Dips sur banc', 'haut', 'r', 0, 'Coudes vers l’arrière, épaules basses.'],
  ['Développé épaules', 'haut', 'r', 0, 'Abdos serrés, sans cambrer.'],
  ['Étirement des fléchisseurs de hanche', 'mobilite', 's', 1, 'Fessier serré, bassin rentré.'],
  ['Mobilité de cheville', 'mobilite', 'r', 1, 'Genou vers le mur, talon au sol.'],
  ['Rotation du haut du dos', 'mobilite', 'r', 1, 'Bassin fixe, suis la main du regard.'],
].map(([n, zone, u, side, tip]) => ({ n, zone, u, side: !!side, tip }));
const norm = s =>
  String(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const BY = Object.fromEntries(EXOS.map(e => [norm(e.n), e]));
/* Un exercice du catalogue, même écrit au pluriel ou avec un mot en plus. */
export function exo(name) {
  const k = norm(name),
    one = k.replace(/\b(\w{4,}?)s\b/g, '$1');
  return BY[k] || Object.entries(BY).find(([x]) => x.replace(/\b(\w{4,}?)s\b/g, '$1') === one)?.[1] || null;
}
const x = (n, sets, q, rest = 45) => {
  const e = BY[norm(n)];
  return { n: e.n, sets, [e.u === 's' ? 's' : 'r']: q, rest, ...(e.side ? { side: true } : {}) };
};
export const READY = [
  {
    id: 'gainage',
    title: 'Gainage du coureur',
    why: 'Un tronc solide garde ta foulée en place quand la fatigue arrive.',
    need: 'Sans matériel',
    items: [
      x('Planche', 3, 40, 30),
      x('Planche latérale', 2, 30, 20),
      x('Dead bug', 3, 8, 30),
      x('Bird dog', 2, 10, 20),
      x('Pont fessier', 3, 15, 30),
    ],
  },
  {
    id: 'jambes',
    title: 'Jambes sans matériel',
    why: 'Des appuis plus forts, à faire loin d’une séance rapide.',
    need: 'Sans matériel',
    items: [
      x('Squat', 3, 15, 60),
      x('Fente arrière', 3, 10, 60),
      x('Pont sur une jambe', 3, 10, 45),
      x('Chaise contre un mur', 3, 40, 45),
      x('Mollets sur une jambe', 3, 12, 45),
    ],
  },
  {
    id: 'force',
    title: 'Force avec charges',
    why: 'Lourd et peu de répétitions : meilleure économie de course, sans prendre de volume.',
    need: 'Haltères ou barre',
    items: [
      x('Squat', 4, 6, 120),
      x('Soulevé de terre jambes tendues', 3, 6, 120),
      x('Montée sur banc', 3, 8, 90),
      x('Mollets debout', 4, 8, 60),
      x('Planche', 3, 45, 45),
    ],
  },
  {
    id: 'pieds',
    title: 'Pieds et mollets',
    why: 'Prépare tendons et voûte plantaire aux kilomètres.',
    need: 'Une marche',
    items: [
      x('Mollets genou fléchi', 3, 15, 45),
      x('Mollets sur une jambe', 3, 12, 45),
      x('Équilibre sur un pied', 3, 40, 15),
      x('Mobilité de cheville', 2, 12, 15),
      x('Corde à sauter', 4, 30, 30),
    ],
  },
  {
    id: 'hanches',
    title: 'Hanches stables',
    why: 'Des hanches qui tiennent évitent au genou de rentrer à chaque appui.',
    need: 'Élastique conseillé',
    items: [
      x('Marche latérale avec élastique', 3, 12, 30),
      x('Abduction allongée', 3, 15, 20),
      x('Soulevé de terre sur une jambe', 3, 8, 45),
      x('Pont sur une jambe', 3, 12, 30),
      x('Planche latérale', 2, 30, 20),
    ],
  },
  {
    id: 'souple',
    title: 'Mobilité légère',
    why: 'Pour un jour de repos ou un lendemain de sortie longue.',
    need: 'Sans matériel',
    items: [
      x('Étirement des fléchisseurs de hanche', 2, 40, 10),
      x('Mobilité de cheville', 2, 12, 10),
      x('Rotation du haut du dos', 2, 10, 10),
      x('Bird dog', 2, 8, 15),
    ],
  },
];
/* Une répétition prend environ 3 secondes, et chaque changement d'exercice une demi-minute. */
export function minutes(items) {
  let s = 0;
  items.forEach(i => {
    const w = (i.s || (i.r || 10) * 3) * (i.side ? 2 : 1);
    s += i.sets * w + (i.sets - 1) * (i.rest || 0) + 30;
  });
  return Math.max(1, Math.round(s / 60));
}
export const qty = i => `${i.sets} × ${i.s ? span(i.s) : i.r}${i.side ? ' par côté' : ''}`;
export const span = s => (s >= 60 ? `${Math.floor(s / 60)} min${s % 60 ? ' ' + String(s % 60).padStart(2, '0') : ''}` : `${s} s`);
export const line = i => `${i.n} : ${qty(i)}${i.kg ? `, ${fNum(i.kg, 1)} kg` : ''}${i.rest ? `, repos ${span(i.rest)}` : ''}`;
export const zonesOf = items => {
  const c = {};
  items.forEach(i => {
    const z = exo(i.n)?.zone;
    if (z) c[z] = (c[z] || 0) + i.sets;
  });
  return Object.entries(c)
    .sort((a, b) => b[1] - a[1])
    .map(([z]) => ZONES[z]);
};
/* Vérifie et nettoie une séance. Lève une erreur lisible. */
export function clean(g) {
  const int = (v, lo, hi) => (Number.isFinite(+v) && +v >= lo && +v <= hi ? Math.round(+v) : null),
    title = String(g?.title || '')
      .trim()
      .slice(0, 80);
  if (!title) throw new Error('Donne un titre à la séance.');
  if (!Array.isArray(g.items) || !g.items.length) throw new Error('Ajoute au moins un exercice.');
  if (g.items.length > 30) throw new Error('Trente exercices au plus.');
  const items = g.items.map(i => {
    const n = String(i?.n || '')
        .trim()
        .slice(0, 80),
      sets = int(i?.sets, 1, 20),
      s = i?.s ? int(i.s, 1, 3600) : null,
      r = i?.r ? int(i.r, 1, 500) : null,
      kg = +i?.kg > 0 && +i.kg <= 500 ? Math.round(+i.kg * 10) / 10 : null;
    if (!n) throw new Error('Un exercice n’a pas de nom.');
    if (!sets || (!s && !r)) throw new Error(`« ${n} » : indique des séries, et des répétitions ou une durée.`);
    return { n, sets, ...(s ? { s } : { r }), rest: int(i.rest, 0, 900) || 0, ...(kg ? { kg } : {}), ...(i.side ? { side: true } : {}) };
  });
  const d = g.done;
  return {
    title,
    items,
    min: minutes(items),
    ...(g.why ? { why: String(g.why).slice(0, 300) } : {}),
    ...(g.note ? { note: String(g.note).slice(0, 1000) } : {}),
    ...(d
      ? {
          done: {
            at: int(d.at, 1, 9e9) || 0,
            sec: int(d.sec, 0, 6 * 3600) || 0,
            ...(int(d.rpe, 1, 10) ? { rpe: int(d.rpe, 1, 10) } : {}),
            ...(Array.isArray(d.sets) ? { sets: d.sets.slice(0, 30).map(v => int(v, 0, 20) || 0) } : {}),
          },
        }
      : {}),
  };
}
/* « Squat 3x12 20 kg repos 1 min », « 3 x 45 s planche », une ligne par exercice. Ce qui n'est pas compris est rendu tel quel. */
export function parse(txt) {
  const items = [],
    bad = [],
    sec = (n, u) => Math.round(+String(n).replace(',', '.') * (/^m/i.test(u) ? 60 : 1));
  for (const raw of String(txt).split(/\n+/)) {
    let t = raw
      .replace(/^[\s•*\-–]+|^\s*\d+[.)]\s+/g, '')
      .replace(/[×✕]/g, 'x')
      .trim();
    if (!t) continue;
    let rest = 45,
      kg = null,
      side = false;
    t = t.replace(
      /[,;(]?\s*(?:repos|recup(?:eration)?|récup(?:ération)?|r\s*[:=])\s*:?\s*(?:de\s*)?(?:(\d+)\s*(?:'|min)\s*(\d{2})?|(\d+)\s*(?:s|sec|secondes?|"|''))\s*\)?/i,
      (_, m, s, only) => {
        rest = only ? +only : +m * 60 + +(s || 0);
        return ' ';
      },
    );
    t = t.replace(/(?:à|a|avec|@)?\s*(\d+(?:[.,]\d+)?)\s*kg\b/i, (_, n) => ((kg = +n.replace(',', '.')), ' '));
    t = t.replace(/\b(?:par|de chaque|\/)\s*(?:c[oô]t[eé]|jambe|bras|pied)s?(?=[\s,;.)]|$)/i, () => ((side = true), ' '));
    const u = '(s|sec|secondes?|min|minutes?|")?',
      m =
        t.match(
          new RegExp(
            `(\\d+)\\s*(?:s[eé]ries?\\s*(?:de)?|x)\\s*(\\d+(?:[.,]\\d+)?)(?:\\s*(?:à|a|-)\\s*\\d+)?\\s*${u}(?:\\s*(?:r[eé]p[eé]?titions?|reps?))?(?=\\W|$)`,
            'i',
          ),
        ) || t.match(new RegExp(`()(\\d+(?:[.,]\\d+)?)\\s*(s|sec|secondes?|min|minutes?|r[eé]p[eé]?titions?|reps?)(?=\\W|$)`, 'i'));
    const name =
      m &&
      (t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length))
        .replace(/^\s*(?:de|d’|d')\s+/i, '')
        .replace(/[\s:,;.()\-–|]+$|^[\s:,;.()\-–|]+/g, '')
        .replace(/\s+/g, ' ');
    if (!m || name.length < 2) {
      // Un titre de partie, sans chiffre, n'est pas une erreur.
      if (/\d/.test(t) && !/^(bloc|partie|circuit|jour|semaine|tour|s[eé]ance|phase)\b.{0,20}$/i.test(t)) bad.push(raw.trim());
      continue;
    }
    const time = m[3] && !/^r/i.test(m[3]),
      q = time ? sec(m[2], m[3]) : Math.round(+m[2].replace(',', '.')),
      e = exo(name);
    if (!q) {
      bad.push(raw.trim());
      continue;
    }
    items.push({
      n: e?.n || name[0].toUpperCase() + name.slice(1, 80),
      sets: Math.max(1, Math.min(20, +m[1] || 1)),
      [time ? 's' : 'r']: q,
      rest,
      ...(kg ? { kg } : {}),
      ...(side || (e?.side && !kg) ? { side: true } : {}),
    });
  }
  return { items, bad };
}
/* Étapes du mode guidé : série, repos, côté par côté. */
export function script(items) {
  const L = [];
  items.forEach((it, i) => {
    for (let s = 1; s <= it.sets; s++) {
      const sides = it.side ? ['Côté droit', 'Côté gauche'] : [null];
      sides.forEach(side => L.push({ k: 'go', i, it, set: s, side }));
      const end = s === it.sets && i === items.length - 1;
      if (!end)
        L.push({
          k: 'rest',
          i,
          it,
          set: s,
          s: s === it.sets ? Math.max(it.rest || 0, 30) : it.rest || 0,
          next: s === it.sets ? items[i + 1] : it,
        });
    }
  });
  return L.filter(x => x.k === 'go' || x.s > 0);
}
/* Autres sports de la montre. */
export const SPORTS = {
  renfo: 'Renforcement',
  velo: 'Vélo',
  natation: 'Natation',
  tri: 'Triathlon',
  marche: 'Marche',
  rando: 'Randonnée',
  ski: 'Ski',
  yoga: 'Yoga',
  autre: 'Autre sport',
};
export const corosKind = c =>
  c >= 200 && c < 300
    ? 'velo'
    : c === 300 || c === 301
      ? 'natation'
      : c === 10000 || c === 10001
        ? 'tri'
        : c === 400 || c === 402 || c === 800 || c === 801
          ? 'renfo'
          : c === 900
            ? 'marche'
            : c === 104 || c === 105
              ? 'rando'
              : c >= 500 && c < 600
                ? 'ski'
                : c === 904 || c === 905
                  ? 'yoga'
                  : 'autre';
export const garminKind = k =>
  /cycling|biking|bmx|bike/.test(k)
    ? 'velo'
    : /swim/.test(k)
      ? 'natation'
      : /multi_sport|triathlon/.test(k)
        ? 'tri'
        : /strength|hiit|bouldering|climbing|indoor_cardio/.test(k)
          ? 'renfo'
          : /hiking|mountaineering/.test(k)
            ? 'rando'
            : /walking/.test(k)
              ? 'marche'
              : /ski|snow/.test(k)
                ? 'ski'
                : /yoga|pilates/.test(k)
                  ? 'yoga'
                  : 'autre';
/* Une séance de renfo est faite si elle est validée, ou si la montre en a enregistré une ce jour-là (une par séance). */
export function gymDone(gym, others) {
  const out = {},
    pool = others.filter(o => o.kind === 'renfo').map(o => ({ ...o }));
  gym.forEach(g => {
    const i = pool.findIndex(o => o.date === g.date),
      o = i >= 0 ? pool.splice(i, 1)[0] : null;
    if (g.done || o) out[g.id] = { ...(g.done || {}), watch: o };
  });
  return out;
}
