// Adresses, tracés à pied et altitudes : services publics de l'IGN (Géoplateforme), interrogés par le navigateur, sans clé.
import { sample } from './route.js';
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
export async function heights(L, m) {
  const S = sample(L, Math.max(20, Math.min(120, Math.round(m / 60)))),
    j = await get(
      `altimetrie/1.0/calcul/alti/rest/elevation.json?resource=ign_rge_alti_wld&zonly=true&lon=${S.map(s => f5(s.p[1])).join('%7C')}&lat=${S.map(s => f5(s.p[0])).join('%7C')}`,
      'Le calcul d’altitude',
    ),
    A = j.elevations || [];
  if (A.length !== S.length || A.some(a => !(a > -500 && a < 9000))) return [];
  return A.map(a => Math.round(a * 10) / 10);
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
