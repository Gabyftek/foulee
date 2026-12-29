// Adresses, tracés à pied et altitudes : services publics de l'IGN (Géoplateforme), interrogés par le navigateur, sans clé.
import { sample, dist } from './route.js';
const G = 'https://data.geopf.fr/',
  f5 = x => x.toFixed(5);
let last = 0;
/* Cinq demandes par seconde au plus : c'est la limite du service. */
async function get(url, what) {
  const wait = Math.max(0, last + 230 - Date.now());
  last = Date.now() + wait;
  if (wait) await new Promise(r => setTimeout(r, wait));
  let r;
  try {
    r = await fetch(G + url, { signal: AbortSignal.timeout(20000) });
  } catch {
    throw Object.assign(new Error(`${what} ne répond pas. Vérifie ton réseau, puis réessaie.`), { stop: true });
  }
  if (r.status === 429) throw Object.assign(new Error('Trop de demandes à la suite. Attends quelques secondes.'), { stop: true });
  if (r.status >= 500) throw Object.assign(new Error(`${what} est indisponible pour le moment.`), { stop: true });
  if (!r.ok) throw new Error('Aucun chemin trouvé ici. Le calcul couvre la France : vérifie tes points.');
  return r.json();
}
export async function search(text) {
  const j = await get(
    `geocodage/completion/?text=${encodeURIComponent(text)}&maximumResponses=6&type=StreetAddress,PositionOfInterest`,
    'La recherche d’adresses',
  );
  return (j.results || [])
    .filter(x => Number.isFinite(x.x) && Number.isFinite(x.y))
    .map(x => ({ label: String(x.fulltext || x.city || '').slice(0, 120), lat: +(+x.y).toFixed(5), lon: +(+x.x).toFixed(5) }));
}
/* Chemin à pied qui passe par tous les points, dans l'ordre. */
export async function walk(P) {
  const p = x => f5(x[1]) + ',' + f5(x[0]),
    mid = P.slice(1, -1),
    j = await get(
      `navigation/itineraire?resource=bdtopo-valhalla&profile=pedestrian&optimization=shortest&getSteps=false&distanceUnit=meter&timeUnit=second&start=${p(P[0])}&end=${p(P.at(-1))}${mid.length ? '&intermediates=' + mid.map(p).join('%7C') : ''}`,
      'Le calcul d’itinéraire',
    ),
    L = (j.geometry?.coordinates || []).map(c => [c[1], c[0]]);
  if (L.length < 2) throw new Error('Aucun chemin trouvé entre ces points.');
  return L;
}
export async function heights(L, m, fine) {
  const S = sample(L, fine ? Math.max(20, Math.min(170, Math.round(m / 30))) : Math.max(20, Math.min(120, Math.round(m / 60)))),
    j = await get(
      `altimetrie/1.0/calcul/alti/rest/elevation.json?resource=ign_rge_alti_wld&zonly=true&lon=${S.map(s => f5(s.p[1])).join('%7C')}&lat=${S.map(s => f5(s.p[0])).join('%7C')}`,
      'Le calcul d’altitude',
    ),
    A = j.elevations || [];
  if (A.length !== S.length || A.some(a => !(a > -500 && a < 9000))) return [];
  return A.map(a => Math.round(a * 10) / 10);
}
/* Pistes d'athlétisme dans un carré autour d'un point, de la plus proche à la plus lointaine. */
export async function tracks(p, km = 8) {
  const a = km / 111.2,
    o = a / Math.cos((p[0] * Math.PI) / 180),
    b = [p[0] - a, p[1] - o, p[0] + a, p[1] + o].map(x => x.toFixed(4)).join(','),
    j = await get(
      `wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=BDTOPO_V3:terrain_de_sport&OUTPUTFORMAT=application/json&COUNT=60&CQL_FILTER=${encodeURIComponent(`nature='Piste de sport' AND BBOX(geometrie,${b})`)}`,
      'La recherche de pistes',
    );
  return (j.features || [])
    .filter(f => /athl/i.test(f.properties?.nature_detaillee || ''))
    .map(f => {
      const g = f.geometry,
        ring = (g?.type === 'MultiPolygon' ? g.coordinates[0]?.[0] : g?.coordinates?.[0]) || [],
        L = ring.map(c => [c[1], c[0]]),
        q = i => (Math.min(...L.map(c => c[i])) + Math.max(...L.map(c => c[i]))) / 2;
      return L.length > 3 ? { ring: L, at: [q(0), q(1)] } : null;
    })
    .filter(Boolean)
    .map(t => ({ ...t, m: dist(p, t.at) }))
    .sort((x, y) => x.m - y.m)
    .slice(0, 3);
}
/* Horaires OpenStreetMap, en français. */
export function hours(t) {
  if (/^24\/7$/.test(t.trim())) return 'ouvert en permanence';
  const D = { Mo: 'lun', Tu: 'mar', We: 'mer', Th: 'jeu', Fr: 'ven', Sa: 'sam', Su: 'dim', PH: 'jours fériés', SH: 'vacances scolaires' },
    M = {
      Jan: 'janv.',
      Feb: 'févr.',
      Mar: 'mars',
      Apr: 'avr.',
      May: 'mai',
      Jun: 'juin',
      Jul: 'juil.',
      Aug: 'août',
      Sep: 'sept.',
      Oct: 'oct.',
      Nov: 'nov.',
      Dec: 'déc.',
    };
  return t
    .replace(/\b(Mo|Tu|We|Th|Fr|Sa|Su|PH|SH)\b/g, x => D[x])
    .replace(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/g, x => M[x])
    .replace(/\b0?(\d{1,2}):(\d\d)\b/g, (_, a, b) => `${a} h${b === '00' ? '' : ' ' + b}`)
    .replace(/\b(off|closed)\b/g, 'fermé')
    .replace(/\bsunrise\b/g, 'lever du soleil')
    .replace(/\bsunset\b/g, 'coucher du soleil')
    .replace(/\s*;\s*/g, ' ; ')
    .replace(/,(?=\S)/g, ', ')
    .slice(0, 300);
}
const BOX = 'foulee-pistes';
/* Ce qu'on sait d'une piste : nom, commune, accès, horaires. Gardé trente jours sur l'appareil. */
export async function trackInfo(t) {
  const k = t.at.map(x => x.toFixed(4)).join(',');
  let mem = {};
  try {
    mem = JSON.parse(localStorage.getItem(BOX)) || {};
  } catch {}
  if (mem[k] && Date.now() - mem[k].on < 30 * 864e5) return mem[k];
  const o = { on: Date.now() };
  let sure = true;
  const [city, osm] = await Promise.all([
    get(`geocodage/reverse?lon=${f5(t.at[1])}&lat=${f5(t.at[0])}&limit=1`, 'La recherche d’adresses').catch(() => null),
    fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      body: new URLSearchParams({
        data: `[out:json][timeout:12];nwr(around:260,${f5(t.at[0])},${f5(t.at[1])})[leisure~"^(track|sports_centre|stadium)$"];out tags 30;`,
      }),
      signal: AbortSignal.timeout(14000),
    })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error())))
      .catch(() => ((sure = false), null)),
  ]);
  o.city = city?.features?.[0]?.properties?.city || '';
  // La piste d'abord, puis le stade qui l'entoure.
  const rank = { track: 0, stadium: 1, sports_centre: 2 },
    L = (osm?.elements || [])
      .map(e => e.tags || {})
      .filter(x => x.leisure !== 'track' || !x.sport || /athl|running/.test(x.sport))
      .sort((a, b) => rank[a.leisure] - rank[b.leisure]),
    first = key => L.find(x => x[key])?.[key];
  if (first('opening_hours')) o.hours = hours(first('opening_hours'));
  o.name = L.filter(x => x.leisure !== 'track').find(x => x.name)?.name || first('name') || '';
  const a = L.find(x => x.leisure === 'track')?.access || '';
  o.access =
    { yes: 'Accès libre', permissive: 'Accès toléré', private: 'Accès privé', no: 'Fermée au public', customers: 'Réservée aux adhérents' }[
      a
    ] || '';
  if (sure)
    try {
      localStorage.setItem(BOX, JSON.stringify({ ...mem, [k]: o }));
    } catch {}
  return o;
}
export const locate = () =>
  new Promise((ok, no) => {
    if (!navigator.geolocation) return no(new Error('Ce navigateur ne donne pas ta position.'));
    navigator.geolocation.getCurrentPosition(
      p => ok({ label: 'Ma position', lat: +p.coords.latitude.toFixed(5), lon: +p.coords.longitude.toFixed(5) }),
      e =>
        no(
          new Error(
            e.code === 1
              ? 'Autorise la position dans les réglages du site, ou écris une adresse.'
              : 'Ta position est introuvable pour le moment.',
          ),
        ),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
    );
  });
