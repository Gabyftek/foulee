// Itinéraires : adresses favorites, création sur la carte, bibliothèque, envoi vers la montre.
import * as R from '../lib/route.js';
import * as G from '../lib/geo.js';
import { map } from '../lib/map.js';
import { S, api, setPref, as } from '../lib/state.js';
import { h, today, nf, act, icon, toast, sheet, full, ask, F, save, seg, toggle } from '../lib/ui.js';
import { lines } from '../lib/charts.js';
import { quiet, render } from '../lib/nav.js';
import { fKm, diffDays, flat } from '../lib/plan.js';
import { panel } from './parts.js';

const places = () => S.user.profile.places || [],
  MODES = { boucle: 'Boucle', ar: 'Aller-retour', aller: 'Aller simple' },
  climbs = r => (r.up != null ? `D+ ${nf(r.up)} m` : null),
  infos = r => [fKm(r.km), climbs(r), { ...MODES, gpx: 'Importé' }[r.mode]].filter(Boolean).join(', ');
const NOTE =
  'Adresses, cartes et tracés viennent de l’IGN, pour la France. Horaires des pistes : contributeurs OpenStreetMap. Ton navigateur lui envoie directement les points choisis. Tes favoris et tes itinéraires sont enregistrés dans ton compte Foulée.';

/* Petit dessin du tracé. */
function mini(r) {
  let P;
  try {
    P = R.decode(r.thumb);
  } catch {
    P = [];
  }
  if (P.length < 2) return h('span.mini');
  const k = Math.cos((P[0][0] * Math.PI) / 180),
    X = P.map(p => p[1] * k),
    Y = P.map(p => -p[0]),
    x0 = Math.min(...X),
    y0 = Math.min(...Y),
    w = Math.max(...X) - x0,
    g = Math.max(...Y) - y0,
    s = 48 / Math.max(w, g, 1e-6),
    q = (x, y) => `${(4 + (48 - w * s) / 2 + (x - x0) * s).toFixed(1)} ${(4 + (48 - g * s) / 2 + (y - y0) * s).toFixed(1)}`;
  return h(
    'svg.mini',
    { viewBox: '0 0 56 56', 'aria-hidden': 'true' },
    h('path', { d: 'M' + X.map((x, i) => q(x, Y[i])).join('L') }),
    h('circle', { cx: q(X[0], Y[0]).split(' ')[0], cy: q(X[0], Y[0]).split(' ')[1], r: 3.4 }),
  );
}
/* Profil d'altitude. Le point de la carte suit la lecture. */
const relief = (alt, line, M) => {
  if (!(alt?.length > 2 && line?.length > 1)) return null;
  const P = R.sample(line, alt.length),
    km = P.at(-1).d / 1000,
    slope = i => {
      const a = Math.max(0, i - 1),
        b = Math.min(alt.length - 1, i + 1);
      return ((alt[b] - alt[a]) / Math.max(1, P[b].d - P[a].d)) * 100;
    };
  return lines({
    label: 'Altitude le long du parcours',
    H: 130,
    xs: alt.map((_, i) => nf((km * i) / (alt.length - 1), 1) + ' km'),
    series: [{ color: 'gr', v: alt, fill: true }],
    fmt: v => Math.round(v) + '',
    tip: i => [`${Math.round(alt[i])} m`, `km ${nf(P[i].d / 1000, 1)}`, `pente ${nf(slope(i))} %`],
    on: i => M()?.dot(i == null ? null : P[i].p),
  });
};

/* ---------- Adresses favorites ---------- */
const keep = L => setPref({ places: L });
function placeForm(p, done) {
  const n = h('input', { value: p.name || '', maxlength: 40, placeholder: 'Maison' });
  const d = sheet(
    p.id ? 'Modifier ce favori' : 'Nouveau favori',
    h(
      'form.stack',
      {
        onsubmit: act(async () => {
          if (!n.value.trim()) throw new Error('Donne un nom à ce lieu.');
          const x = { id: p.id || crypto.randomUUID().slice(0, 8), name: n.value.trim(), label: p.label, lat: p.lat, lon: p.lon };
          if (!p.id && places().length >= 20) throw new Error('Vingt favoris au plus. Supprimes-en un.');
          await keep(p.id ? places().map(y => (y.id === p.id ? x : y)) : [...places(), x]);
          d.close();
          done?.(x);
          render();
          toast('Favori enregistré.');
        }),
      },
      h('p.muted', p.label),
      F('Nom', n),
      h('button.btn.main.wide', 'Enregistrer'),
      p.id
        ? h(
            'button.link.danger',
            {
              type: 'button',
              onclick: act(async () => {
                await keep(places().filter(y => y.id !== p.id));
                d.close();
                render();
                toast('Favori supprimé.');
              }),
            },
            'Supprimer ce favori',
          )
        : null,
    ),
  );
}
/* Champ d'adresse : favoris, propositions pendant la saisie, position actuelle. */
function placeField(label, value, pick) {
  const out = h('div.sug', { role: 'listbox', 'aria-label': 'Propositions' }),
    i = h('input', {
      type: 'search',
      value: value ? value.name || value.label : '',
      placeholder: 'Adresse, lieu ou favori',
      autocomplete: 'off',
      'aria-label': label,
    }),
    star = h('button.ib', { type: 'button', 'aria-label': 'Ajouter aux favoris', title: 'Ajouter aux favoris' }, icon('star'));
  let t,
    n = 0,
    cur = value || null;
  const mark = () => {
    star.disabled = !cur;
    star.classList.toggle('on', !!cur && places().some(p => p.lat === cur.lat && p.lon === cur.lon));
  };
  const take = p => {
    cur = p;
    i.value = p.name || p.label;
    out.replaceChildren();
    mark();
    pick(p);
  };
  const show = (L, msg) =>
    out.replaceChildren(
      ...L.map(p =>
        h(
          'button.sg',
          { type: 'button', role: 'option', onclick: () => take(p) },
          icon(p.id ? 'star' : 'pin'),
          h(
            'span',
            h('b', p.name || p.label.split(',')[0]),
            h('small.muted', p.name ? p.label : p.label.split(',').slice(1).join(',').trim()),
          ),
        ),
      ),
      ...(msg ? [h('p.small.muted', msg)] : []),
    );
  const fav = q => places().filter(p => !q || (p.name + ' ' + p.label).toLowerCase().includes(q));
  const here = h(
    'button.sg',
    { type: 'button', onclick: act(async () => take(await G.locate())) },
    icon('aim'),
    h('span', h('b', 'Ma position')),
  );
  const home = () => {
    show(fav(''));
    out.prepend(here);
  };
  i.addEventListener('focus', () => {
    i.select();
    if (!i.value || cur) home();
  });
  i.addEventListener('input', () => {
    clearTimeout(t);
    const q = i.value.trim(),
      me = ++n;
    cur = null;
    mark();
    if (q.length < 3) return home();
    const f = fav(q.toLowerCase());
    show(f, 'Recherche…');
    t = setTimeout(async () => {
      try {
        const L = await G.search(q);
        if (me === n) show([...f, ...L], f.length + L.length ? '' : 'Aucune adresse trouvée en France.');
      } catch (e) {
        if (me === n) show(f, e.message);
      }
    }, 320);
  });
  star.addEventListener('click', () => {
    const has = cur && places().find(p => p.lat === cur.lat && p.lon === cur.lon);
    placeForm(has || { ...cur, id: null, name: '' }, mark);
  });
  mark();
  const el = h('div.fld.plc', h('span.lb', label), h('div.plc-r', i, star), out);
  el.set = p => {
    cur = p;
    i.value = p ? p.name || p.label : '';
    mark();
  };
  el.shut = () => out.replaceChildren();
  return el;
}

/* ---------- Créer ou modifier un itinéraire ---------- */
/* Séance rapide sans côte : le plat aide à tenir l'allure. Efforts courts : la piste, si elle est proche. */
export function wants(w) {
  const no = { flat: false, track: false, zone: 0 };
  if (!w || w.kind === 'E' || /c[ôo]te|trail|vallon|d\+|bosse/i.test(`${w.title} ${w.why || ''}`)) return no;
  const W = flat(w.steps).filter(s => s.t === 'work' && s.p);
  if (!W.length) return no;
  const len = s => s.m ?? (s.s / ((s.p[0] + s.p[1]) / 2)) * 1000,
    big = Math.max(...W.map(len));
  // Zone plate : un effort par passage ; au-delà de 1600 m, un effort fait l'aller et le retour.
  const half = big > 1600,
    zone = w.kind === 'Q' && W.length >= 2 && big <= 3200 ? Math.max(200, Math.ceil((half ? big / 2 : big) / 50) * 50) : 0,
    pre = flat(w.steps).filter(s => s.t === 'warm' || s.t === 'cool' || s.t === 'easy'),
    around_ = pre.length ? pre.reduce((t, s) => t + (s.m ?? (s.s / 330) * 1000), 0) / Math.min(2, pre.length) : 2000;
  return {
    flat: true,
    track: w.kind === 'Q' && W.length >= 3 && big >= 150 && big <= 1300,
    zone,
    half,
    reps: W.length,
    warm: Math.max(600, Math.min(4000, around_)),
  };
}
/* « 3 tours par effort », sur une piste de 400 m. */
const rounds = w => {
  const s = w && flat(w.steps).find(x => x.t === 'work' && x.p && x.m);
  if (!s) return '';
  const n = s.m / 400;
  return Math.abs(n - Math.round(n * 2) / 2) < 0.01 ? ` Tes efforts de ${s.m} m font ${nf(n, 1)} tour${n >= 2 ? 's' : ''} de 400 m.` : '';
};
export function routeForm({ route, km, workout } = {}) {
  const wish = wants(workout);
  const st = {
    mode: route && route.mode !== 'gpx' ? route.mode : 'boucle',
    start: route?.start || places()[0] || null,
    end: route?.end || null,
    via: route?.via?.map(p => [...p]) || [],
    km: Math.round(km || route?.km || 10),
    dir: Math.floor(Math.random() * 360),
    line: route ? R.decode(route.line) : null,
    alt: route?.alt || [],
    flat: route ? false : wish.flat,
    tracks: [],
    track: null, // piste choisie comme destination
    where: null, // où faire les efforts : 'piste', 'zone' ou 'boucle'
    zone: route?.zone || null,
    note: route?.note || '',
    free: !!route || !wish.flat, // la personne a choisi elle-même la forme du parcours
  };
  let dirty = false,
    job = 0,
    M = null,
    named = !!route;
  const box = h('div.map', h('p.muted', 'La carte se charge…')),
    say = h('div.rt-s', { 'aria-live': 'polite' }),
    chart = h('div'),
    name = h('input', { value: route?.name || '', maxlength: 80, placeholder: 'Boucle du matin' }),
    ends = h('div.stack'),
    tools = h('div.stack'),
    near = h('div');
  name.addEventListener('input', () => {
    named = true;
    dirty = true;
  });
  const at = p => [p.lat, p.lon];
  const pins = () => {
    if (!M) return;
    const P = [];
    if (st.start) P.push({ at: at(st.start), cls: 'go', title: 'Départ', i: 'start' });
    M.ring(st.track?.ring);
    if (st.mode !== 'boucle' && st.end) P.push({ at: at(st.end), cls: st.track ? 'trk-p' : 'end', title: 'Arrivée', i: 'end' });
    st.via.forEach((p, i) => P.push({ at: p, cls: 'via', txt: i + 1, title: 'Point de passage : touche pour le retirer', i }));
    M.points(P);
  };
  const stats = msg => {
    if (msg) return say.replaceChildren(h('p', h('i.spin'), msg));
    if (!st.line)
      return say.replaceChildren(
        h('p.muted', st.start ? 'Choisis la suite pour tracer le parcours.' : 'Choisis ton point de départ, ou touche la carte.'),
      );
    const d = R.length(st.line) / 1000,
      c = st.alt.length > 1 ? R.climb(st.alt) : null;
    say.replaceChildren(h('b.n', fKm(d)), c ? h('span.n', `D+ ${nf(c.up)} m`) : '', c ? h('span.n', `D− ${nf(c.down)} m`) : '');
  };
  const draw = fit => {
    pins();
    M?.line(st.line, fit);
    M?.zone(st.zone && st.line ? R.cut(st.line, ...st.zone) : null);
    M?.dot(null);
    stats();
    const g = relief(st.alt, st.line, () => M);
    chart.replaceChildren(g || '');
  };
  /* Recalcule le tracé. Un nouveau changement annule le calcul en cours. */
  const run = async (fit = true) => {
    const me = ++job,
      stale = () => {
        if (me !== job) throw Object.assign(new Error('remplacé'), { old: true, stop: true });
      };
    dirty = true;
    pins();
    st.zone = null;
    st.note = '';
    const ready = st.start && (st.where === 'zone' || st.mode === 'boucle' || st.end || st.via.length);
    if (!ready) {
      st.line = null;
      st.alt = [];
      return draw(false);
    }
    stats(st.mode === 'boucle' && !st.via.length ? 'Je cherche une boucle…' : 'Je trace le chemin…');
    try {
      const ask_ = async P => {
        stale();
        const L = await G.walk(P);
        stale();
        return L;
      };
      let L, got;
      if (st.where === 'zone') {
        const r = await R.flatZone(
          at(st.start),
          wish.zone,
          wish.warm,
          st.dir,
          ask_,
          x => G.heights(x, R.length(x), true),
          (i, n) => {
            stale();
            stats(`Je cherche une zone plate… ${i} sur ${n}`);
          },
        );
        stale();
        L = r.line;
        got = r.alt;
        st.zone = [r.from, r.to];
        const z = wish.zone >= 1000 ? fKm(wish.zone / 1000) : wish.zone + ' m';
        st.note = `${(r.range / wish.zone) * 1000 > 12 ? 'Rien de vraiment plat à cette distance. Portion la plus régulière :' : 'Zone plate de'} ${z}, entre A et B, à ${fKm(r.from / 1000)} du départ (${nf(r.range)} m d’écart d’altitude). ${wish.half ? 'Chaque effort fait un aller-retour de A à B.' : 'Un effort de A vers B, le suivant de B vers A.'} Récupère aux extrémités.`;
      } else if (st.mode === 'boucle' && !st.via.length) {
        const r = st.flat
          ? await R.flattest(
              at(st.start),
              st.km * 1000,
              st.dir,
              ask_,
              x => G.heights(x, R.length(x)),
              (i, n) => {
                stale();
                stats(`Je cherche le plus plat… ${i} sur ${n}`);
              },
            )
          : await R.loop(at(st.start), st.km * 1000, st.dir, ask_);
        L = r.line;
        got = r.alt;
        st.auto = r.via;
      } else if (st.mode === 'boucle') L = await ask_([at(st.start), ...st.via, at(st.start)]);
      else {
        L = await ask_([at(st.start), ...st.via, ...(st.end ? [at(st.end)] : [])]);
        if (st.mode === 'ar') L = [...L, ...L.slice(0, -1).reverse()];
      }
      stale();
      if (st.track) st.note = `Efforts sur la piste d’athlétisme.${rounds(workout)}`;
      st.line = L;
      st.alt = [];
      draw(fit);
      st.alt = got?.length ? got : await G.heights(L, R.length(L)).catch(() => []);
      stale();
      draw(false);
      card_();
      if (!named) name.value = suggest();
    } catch (e) {
      if (e.old) return;
      stats();
      toast(e.message);
    }
  };
  const suggest = () => {
    if (st.where === 'zone') return `Zone plate${st.start.name ? ' depuis ' + st.start.name : ''}, ${workout.title}`.slice(0, 80);
    if (st.track) return `Piste d’athlétisme${st.start.name ? ' depuis ' + st.start.name : ''}`.slice(0, 80);
    const w = p => (p?.name || p?.label?.split(',')[0] || '').replace(/^Ma position$|^Point sur la carte$/, ''),
      a = w(st.start),
      b = w(st.end),
      k = nf(R.length(st.line) / 1000);
    return (
      st.mode === 'boucle'
        ? `Boucle de ${k} km${a ? ' depuis ' + a : ''}`
        : `${b ? (a ? a + ' vers ' + b : 'Vers ' + b) : MODES[st.mode]}, ${k} km`
    ).slice(0, 80);
  };
  const spotKey = t => t.at.map(x => x.toFixed(4)).join(',');
  /* Horaires d'une piste : ceux que tu as notés, sinon ceux d'OpenStreetMap. */
  const trackLines = t => {
    const box = h('div.stack', h('p.small.muted', 'Je cherche ses horaires…'));
    const show = i => {
      const mine = (S.user.profile.pistes || []).find(p => p.k === spotKey(t))?.t,
        txt = mine || i.hours,
        q = ['horaires piste athlétisme', i.name, i.city].filter(Boolean).join(' ');
      box.replaceChildren(
        ...[
          i.name || i.city ? h('p.small', [i.name, i.city].filter(Boolean).join(', ')) : null,
          h(
            'p',
            h('b', 'Horaires : '),
            txt || 'je ne les ai pas trouvés.',
            mine ? h('span.small.muted', ' (notés par toi)') : txt ? h('span.small.muted', ' (OpenStreetMap, à vérifier)') : '',
          ),
          i.access ? h('p.small', i.access + '.') : null,
          h(
            'div.row',
            h(
              'button.btn',
              { type: 'button', onclick: () => noteHours(t, txt || '', () => show(i)) },
              txt ? 'Corriger' : 'Noter les horaires',
            ),
            txt
              ? null
              : h(
                  'a.btn',
                  { href: 'https://duckduckgo.com/?q=' + encodeURIComponent(q), target: '_blank', rel: 'noopener noreferrer' },
                  'Chercher en ligne',
                ),
          ),
        ].filter(Boolean),
      );
    };
    G.trackInfo(t).then(show, () => show({}));
    return box;
  };
  const noteHours = (t, v, done) => {
    const i = h('input', { value: v, maxlength: 200, placeholder: 'Lun-ven 12 h-14 h, dim 9 h-12 h' });
    const q = sheet(
      'Horaires de la piste',
      h(
        'form.stack',
        {
          onsubmit: act(async () => {
            const k = spotKey(t);
            await setPref({
              pistes: [
                ...(S.user.profile.pistes || []).filter(p => p.k !== k),
                ...(i.value.trim() ? [{ k, t: i.value.trim() }] : []),
              ].slice(-20),
            });
            q.close();
            done();
            toast('Horaires enregistrés.');
          }),
        },
        F('Horaires', i, 'Laisse vide pour revenir à ceux d’OpenStreetMap'),
        h('button.btn.main.wide', 'Enregistrer'),
      ),
    );
  };
  /* Choix du lieu des efforts, et ce qu'il implique. */
  let shownTrack = null,
    hoursBox = null;
  const card_ = () => {
    if (!wish.flat || route) return near.replaceChildren();
    const t = st.tracks[0],
      O = { ...(t ? { piste: 'Piste' } : {}), ...(wish.zone ? { zone: 'Zone plate' } : {}), boucle: 'Boucle plate' };
    if (st.where === 'piste' && t !== shownTrack) {
      shownTrack = t;
      hoursBox = trackLines(t);
    }
    near.replaceChildren(
      h(
        'div.trk',
        h('b', 'Où faire tes efforts ?'),
        seg('Où faire tes efforts', O, st.where || '', pick),
        st.where === 'piste'
          ? [
              h(
                'p',
                `Piste d’athlétisme à ${fKm(t.m / 1000)} à vol d’oiseau.${rounds(workout)} L’aller et le retour servent d’échauffement et de retour au calme.`,
              ),
              hoursBox,
            ]
          : st.where === 'zone'
            ? h('p', st.note || 'Je cherche une portion plate et sans virage serré, à la distance de ton échauffement.')
            : st.where === 'boucle'
              ? h('p.small.muted', 'La boucle la plus plate trouvée autour du départ.')
              : null,
        wish.track && st.scouted && !t ? h('p.small.muted', 'Aucune piste d’athlétisme trouvée à moins de 8 km.') : null,
      ),
    );
  };
  /* Cherche les pistes autour du départ, une fois par départ. */
  const scout = async () => {
    const key = st.start.lat + ',' + st.start.lon;
    if (st.scouted === key) return;
    st.tracks = [];
    const L = wish.track || wish.zone ? await G.tracks(at(st.start)).catch(() => []) : [];
    st.tracks = L;
    st.scouted = key;
  };
  const pick = k => {
    const t = st.tracks[0];
    st.where = k;
    st.track = k === 'piste' ? t : null;
    st.mode = k === 'boucle' ? 'boucle' : 'ar';
    st.flat = true;
    st.via = [];
    st.end = st.track ? { label: 'Piste d’athlétisme', lat: +t.at[0].toFixed(5), lon: +t.at[1].toFixed(5) } : null;
    st.note = '';
    fields();
    side();
    card_();
    run();
  };
  /* La personne reprend la main sur la forme du parcours. */
  const manual = () => {
    st.free = true;
    st.where = st.track = null;
  };
  /* Nouveau départ. Séance d'allure : piste proche, sinon zone plate, sinon boucle plate. */
  const go = async () => {
    if (st.free) return run();
    const me = ++job;
    stats('Je regarde les pistes autour…');
    await scout();
    if (me !== job) return;
    const t = st.tracks[0],
      had = st.where && st.where !== 'piste' ? st.where : null;
    pick(had || (t && wish.track && t.m <= 5000 ? 'piste' : wish.zone ? 'zone' : 'boucle'));
  };
  const shape = h('div');
  const forms = () =>
    shape.replaceChildren(
      seg('Forme du parcours', MODES, st.mode, k => {
        manual();
        if (st.mode === 'ar' && !st.end) st.via = [];
        st.mode = k;
        fields();
        side();
        card_();
        run();
      }),
    );
  const fields = () => {
    forms();
    const s = placeField('Départ', st.start, p => {
        st.start = p;
        M?.see(at(p));
        go();
      }),
      e =
        st.mode === 'boucle' || st.where === 'zone'
          ? null
          : placeField('Arrivée', st.end, p => {
              st.end = p;
              if (st.track) manual();
              card_();
              run();
            });
    ends.replaceChildren(...[s, e].filter(Boolean));
  };
  const side = () => {
    const k = h('input', { type: 'range', min: 3, max: 42, step: 1, value: st.km, 'aria-label': 'Distance de la boucle' }),
      o = h('b.n', st.km + ' km');
    k.addEventListener('input', () => (o.textContent = k.value + ' km'));
    k.addEventListener('change', () => {
      st.km = +k.value;
      st.via = [];
      side();
      run();
    });
    tools.replaceChildren(
      ...[
        st.mode === 'boucle' && !st.via.length ? h('div.fld', h('div.row.between', h('span.lb', 'Distance visée'), o), k) : null,
        st.mode === 'boucle' && !st.via.length
          ? toggle(
              'Le plus plat possible',
              st.flat,
              v => {
                st.flat = v;
                run();
              },
              wish.flat ? 'Activé pour cette séance d’allure' : 'Compare plusieurs boucles',
            )
          : null,
        h(
          'div.row',
          (st.mode === 'boucle' || st.where === 'zone') && !st.via.length
            ? h(
                'button.btn',
                {
                  type: 'button',
                  onclick: () => {
                    st.dir = (st.dir + (st.where === 'zone' ? 25 + Math.random() * 20 : 100 + Math.random() * 60)) % 360;
                    run();
                  },
                },
                icon('turn'),
                st.where === 'zone' ? 'Une autre zone' : 'Une autre boucle',
              )
            : null,
          st.via.length
            ? h(
                'button.btn',
                {
                  type: 'button',
                  onclick: () => {
                    st.via = [];
                    side();
                    run();
                  },
                },
                st.mode === 'boucle' ? 'Revenir à une boucle proposée' : 'Retirer les points',
              )
            : null,
        ),
        h(
          'p.small.muted',
          'Touche la carte pour passer par un endroit précis. Fais glisser un point pour le déplacer, touche-le pour le retirer.',
        ),
      ].filter(Boolean),
    );
  };
  const store = async send => {
    if (!st.line) throw new Error('Trace d’abord un parcours.');
    const pt = p => p && { label: p.name || p.label, lat: p.lat, lon: p.lon };
    const { id } = await api('routes', {
      id: route?.id,
      route: {
        name: name.value.trim() || suggest(),
        mode: st.mode,
        start: pt(st.start),
        end: st.mode === 'boucle' ? null : pt(st.end),
        via: st.via,
        line: R.encode(st.line),
        alt: st.alt,
        zone: st.zone,
        note: st.note,
      },
    });
    if (workout) await api('workouts/save', { workout: { ...workout, route: id } });
    dirty = false;
    let bad = '';
    if (send)
      try {
        await api('coros/route', { id });
      } catch (e) {
        bad = e.message;
      }
    d.close();
    await quiet();
    toast(
      bad
        ? `Itinéraire enregistré, mais COROS ne l’a pas pris. ${bad}`
        : send
          ? 'Itinéraire enregistré et envoyé. Il arrive dans l’app COROS d’ici quelques minutes.'
          : workout
            ? 'Itinéraire enregistré et lié à la séance.'
            : 'Itinéraire enregistré.',
    );
  };
  const d = full(route ? 'Modifier l’itinéraire' : 'Nouvel itinéraire', {
    dirty: () => dirty && !!st.line,
    wide: true,
    onclose: () => {
      job++;
      M?.stop();
    },
    action: h('button.btn.main', { type: 'button', onclick: act(() => store(false)) }, 'Enregistrer'),
    top: [box, say],
    body: [
      ends,
      near,
      chart,
      shape,
      tools,
      F('Nom', name),
      S.coros
        ? h(
            'button.btn.main.wide',
            { type: 'button', onclick: act(() => store(true), 'Envoi…') },
            icon('watch'),
            'Enregistrer et envoyer vers COROS',
          )
        : null,
      h('p.small.muted', NOTE),
    ],
  });
  fields();
  side();
  stats();
  map(box, {
    tap: p => {
      ends.querySelectorAll('.plc').forEach(e => e.shut());
      if (!st.start) {
        st.start = { label: 'Point sur la carte', lat: p[0], lon: p[1] };
        fields();
        return go();
      }
      if (st.where === 'zone') {
        manual();
        st.mode = 'ar';
      }
      if (st.mode !== 'boucle' && !st.end) {
        st.end = { label: 'Point sur la carte', lat: p[0], lon: p[1] };
        fields();
        side();
        card_();
        return run();
      }
      if (st.via.length >= 14) return toast('Quatorze points de passage au plus.');
      // Sur une boucle proposée, le point touché remplace le plus proche : la boucle garde sa forme et presque sa longueur.
      const auto = st.mode === 'boucle' && !st.via.length && st.auto,
        a = at(st.start),
        z = st.mode === 'boucle' ? a : st.end ? at(st.end) : p;
      st.via = R.weave(a, auto || st.via, z, p, !!auto);
      side();
      run(false);
    },
    drag: (i, p) => {
      if (Number.isInteger(i)) st.via[i] = p;
      else {
        st[i] = { label: 'Point sur la carte', lat: p[0], lon: p[1] };
        if (i === 'end') manual();
        fields();
        card_();
        if (i === 'start') return go();
      }
      run(false);
    },
    via: i => {
      st.via.splice(i, 1);
      side();
      run(false);
    },
  })
    .then(m => {
      if (!d.open) return m.stop();
      M = m;
      box.querySelector(':scope > p')?.remove();
      if (st.line) draw(true);
      else if (st.start) {
        m.see(at(st.start), 13.5);
        go();
      } else if (S.user.profile.city) m.see([S.user.profile.city.lat, S.user.profile.city.lon], 12.5);
    })
    .catch(e => box.replaceChildren(h('p', e.message)));
}

/* ---------- Consulter ---------- */
const share = async r => {
  const f = R.slug(r.name) + '.gpx',
    txt = R.gpx(r.name, R.decode(r.line), r.alt),
    file = new File([txt], f, { type: 'application/gpx+xml' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      return await navigator.share({ files: [file], title: r.name });
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  save(f, txt, 'application/gpx+xml');
};
export async function openRoute(id) {
  const { route: r } = await api('route?id=' + encodeURIComponent(id)),
    box = h('div.map', h('p.muted', 'La carte se charge…'));
  let M;
  const d = full(r.name, {
    wide: true,
    onclose: () => M?.stop(),
    top: [
      box,
      h(
        'div.rt-s',
        h('b.n', fKm(r.km)),
        r.up != null ? h('span.n', `D+ ${nf(r.up)} m`) : '',
        r.down != null ? h('span.n', `D− ${nf(r.down)} m`) : '',
      ),
    ],
    body: [
      h(
        'div.row',
        S.coros
          ? h(
              'button.btn.main',
              {
                type: 'button',
                onclick: act(async () => {
                  await api('coros/route', { id });
                  toast('Itinéraire envoyé. Il arrive dans l’app COROS d’ici quelques minutes.');
                  await quiet();
                }, 'Envoi…'),
              },
              icon('watch'),
              r.sent ? 'Renvoyer vers COROS' : 'Envoyer vers COROS',
            )
          : null,
        h('button.btn', { type: 'button', cls: S.coros ? '' : 'main', onclick: act(() => share(r)) }, icon('share'), 'Fichier GPX'),
      ),
      S.coros
        ? h('p.small.muted', 'Dans l’app COROS, ouvre ensuite cet itinéraire et synchronise-le avec ta montre pour la navigation.')
        : null,
      r.note ? h('p.note', r.note) : null,
      relief(r.alt, R.decode(r.line), () => M),
      h(
        'div.row',
        r.mode !== 'gpx'
          ? h(
              'button.btn',
              {
                type: 'button',
                onclick: () => {
                  d.close();
                  routeForm({ route: { ...r, id } });
                },
              },
              'Modifier',
            )
          : null,
        h(
          'button.btn.danger',
          {
            type: 'button',
            onclick: () =>
              ask(
                'Supprimer cet itinéraire',
                `« ${r.name} » disparaîtra de Foulée. S’il est dans COROS, il y reste.`,
                'Supprimer',
                async () => {
                  await api('routes/delete', { id });
                  d.close();
                  await quiet();
                  toast('Itinéraire supprimé.');
                },
              ),
          },
          'Supprimer',
        ),
      ),
    ],
  });
  map(box)
    .then(m => {
      if (!d.open) return m.stop();
      M = m;
      box.querySelector(':scope > p')?.remove();
      const L = R.decode(r.line);
      m.line(L);
      if (r.zone) m.zone(R.cut(L, ...r.zone));
      m.points([
        { at: L[0], cls: 'go', title: 'Départ' },
        ...(R.dist(L[0], L.at(-1)) > 60 ? [{ at: L.at(-1), cls: 'end', title: 'Arrivée' }] : []),
      ]);
    })
    .catch(e => box.replaceChildren(h('p', e.message)));
}
const card = (r, pick) =>
  h(
    'button.rt',
    { type: 'button', onclick: act(() => (pick ? pick(r) : openRoute(r.id))) },
    mini(r),
    h('span', h('b', r.name), h('small.muted.n', infos(r))),
    icon('r'),
  );
function importGpx() {
  const i = h('input', { type: 'file', accept: '.gpx,application/gpx+xml,application/xml,text/xml' });
  i.addEventListener('change', async () => {
    const f = i.files[0];
    if (!f) return;
    try {
      if (f.size > 15e6) throw new Error('Ce fichier est trop gros.');
      const g = R.readGpx(await f.text()),
        m = R.length(g.line);
      let L = g.line;
      if (L.length > 6000) L = R.sample(L, 6000).map(x => x.p);
      const alt = g.alt ? R.even(g.line, g.alt, 120).map(a => Math.round(a * 10) / 10) : await G.heights(L, m).catch(() => []);
      await api('routes', {
        route: { name: g.name || f.name.replace(/\.gpx$/i, '').slice(0, 80) || 'Itinéraire', mode: 'gpx', line: R.encode(L), alt },
      });
      await quiet();
      toast('Itinéraire importé.');
    } catch (e) {
      toast(e.message);
    }
  });
  i.click();
}
/* Bloc « Itinéraire » d'une séance à venir. */
export function routePanel(w, cls) {
  if (as || w.skipped || diffDays(today(), w.date) < 0) return null;
  const r = w.route && S.routes.find(x => x.id === w.route),
    link = id =>
      act(async () => {
        await api('workouts/save', { workout: { ...w, route: id } });
        await quiet();
      });
  const choose = () => {
    const calm = wants(w).flat,
      // Séance d'allure : un parcours vallonné recule dans la liste.
      cost = r => Math.abs(r.km - w.km) + (calm && r.up != null ? Math.max(0, r.up / r.km - 5) * 0.6 : 0),
      L = [...S.routes].sort((a, b) => cost(a) - cost(b));
    const d = sheet(
      'Itinéraire de la séance',
      h(
        'div.stack',
        h(
          'button.btn.main.wide',
          {
            type: 'button',
            onclick: () => {
              d.close();
              routeForm({ km: w.km, workout: w });
            },
          },
          icon('plus'),
          wants(w).track ? 'Chercher une piste ou du plat' : `Créer une boucle ${wants(w).flat ? 'plate ' : ''}de ${nf(w.km)} km`,
        ),
        L.length
          ? h(
              'div.rts',
              L.map(x =>
                card(x, async y => {
                  await api('workouts/save', { workout: { ...w, route: y.id } });
                  d.close();
                  await quiet();
                  toast('Itinéraire lié à la séance.');
                }),
              ),
            )
          : null,
      ),
    );
  };
  return panel(
    'Itinéraire',
    r
      ? null
      : wants(w).track
        ? 'Séance d’allure : une piste ou du plat t’aide à tenir le rythme'
        : wants(w).flat
          ? 'Séance d’allure : je privilégie le plat'
          : 'Trace ton parcours, puis envoie-le à ta montre',
    cls,
    r ? h('div.rts', card(r)) : null,
    r?.note ? h('p.small', r.note) : null,
    h(
      'div.row',
      r && S.coros
        ? h(
            'button.btn',
            {
              type: 'button',
              cls: r.sent ? '' : 'main',
              onclick: act(async () => {
                await api('coros/route', { id: r.id });
                await quiet();
                toast('Itinéraire envoyé. Il arrive dans l’app COROS d’ici quelques minutes.');
              }, 'Envoi…'),
            },
            icon('watch'),
            r.sent ? 'Renvoyer vers COROS' : 'Envoyer vers COROS',
          )
        : null,
      h('button.btn', { type: 'button', onclick: choose }, icon('route'), r ? 'Changer' : 'Choisir un itinéraire'),
      r ? h('button.link', { type: 'button', onclick: link(null) }, 'Retirer') : null,
    ),
  );
}
/* ---------- Page ---------- */
export function vRoutes() {
  const L = S.routes;
  return [
    h(
      'div.head',
      h(
        'div',
        h('h1', 'Itinéraires'),
        h('p.muted', L.length ? `${L.length} enregistré${L.length > 1 ? 's' : ''}` : 'Trace tes parcours et envoie-les à ta montre'),
      ),
      h(
        'div.row',
        h('button.btn.main', { onclick: () => routeForm() }, icon('plus'), 'Créer'),
        h('button.btn', { onclick: importGpx }, icon('up'), 'Importer un GPX'),
      ),
    ),
    h(
      'div.grid',
      panel(
        'Mes parcours',
        null,
        'c7',
        L.length
          ? h(
              'div.rts',
              L.map(r => card(r)),
            )
          : h(
              'p.muted',
              'Choisis un départ et une distance : Foulée te propose une boucle par les rues et les chemins, avec son dénivelé.',
            ),
      ),
      panel(
        'Adresses favorites',
        'Proposées au départ de tes parcours',
        'c5',
        places().length
          ? h(
              'div.rts',
              places().map(p =>
                h(
                  'button.rt',
                  { type: 'button', onclick: () => placeForm(p) },
                  h('span.mini.ic', icon('star')),
                  h('span', h('b', p.name), h('small.muted', p.label)),
                  icon('r'),
                ),
              ),
            )
          : null,
        h('div.row', h('button.btn', { onclick: addPlace }, icon('plus'), 'Ajouter une adresse')),
        h('p.small.muted', NOTE),
      ),
    ),
  ];
}
function addPlace() {
  let p = null;
  const n = h('input', { maxlength: 40, placeholder: 'Maison, bureau, stade…' }),
    f = placeField('Adresse', null, x => (p = x));
  f.querySelector('.ib').remove();
  const d = sheet(
    'Nouvelle adresse favorite',
    h(
      'form.stack',
      {
        onsubmit: act(async () => {
          if (!p) throw new Error('Choisis une adresse dans la liste.');
          if (places().length >= 20) throw new Error('Vingt favoris au plus. Supprimes-en un.');
          await keep([
            ...places(),
            {
              id: crypto.randomUUID().slice(0, 8),
              name: n.value.trim() || p.label.split(',')[0].slice(0, 40),
              label: p.label,
              lat: p.lat,
              lon: p.lon,
            },
          ]);
          d.close();
          render();
          toast('Favori enregistré.');
        }),
      },
      f,
      F('Nom', n, 'Facultatif'),
      h('button.btn.main.wide', 'Enregistrer'),
    ),
  );
}
