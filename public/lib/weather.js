// Météo des prochaines séances. Le navigateur interroge Open-Meteo avec la ville choisie : rien ne passe par le serveur de Foulée.
const BOX = 'foulee-meteo';
let mem = null,
  wait = null;
const read = () => {
  try {
    return JSON.parse(localStorage.getItem(BOX));
  } catch {
    return null;
  }
};
export async function cities(name) {
  const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=6&language=fr&format=json&name=${encodeURIComponent(name)}`);
  if (!r.ok) throw new Error('La recherche de ville ne répond pas. Réessaie dans un instant.');
  return ((await r.json()).results || []).map(c => ({
    n: [c.name, c.admin2 && c.admin2 !== c.name ? c.admin2 : c.admin1].filter(Boolean).join(', '),
    sub: c.country || '',
    lat: +c.latitude.toFixed(3),
    lon: +c.longitude.toFixed(3),
  }));
}
export function forecast(city) {
  const key = `${city.lat},${city.lon}`;
  mem ||= read();
  if (mem?.key === key && Date.now() - mem.at < 36e5) return Promise.resolve(mem.d);
  return (wait ||= fetch(
    `https://api.open-meteo.com/v1/forecast?latitude=${city.lat}&longitude=${city.lon}&hourly=temperature_2m,apparent_temperature,precipitation_probability,precipitation,wind_speed_10m,weather_code&timezone=auto&forecast_days=14`,
  )
    .then(r => (r.ok ? r.json() : Promise.reject(new Error('météo indisponible'))))
    .then(j => {
      mem = { key, at: Date.now(), d: j.hourly };
      try {
        localStorage.setItem(BOX, JSON.stringify(mem));
      } catch {}
      return j.hourly;
    })
    .catch(e => {
      if (mem?.key === key) return mem.d;
      throw e;
    })
    .finally(() => (wait = null)));
}
const SKY = [
  [0, 'Ciel clair', 'sun'],
  [2, 'Quelques nuages', 'sun'],
  [3, 'Couvert', 'cloud'],
  [48, 'Brouillard', 'cloud'],
  [57, 'Bruine', 'rain'],
  [67, 'Pluie', 'rain'],
  [77, 'Neige', 'rain'],
  [82, 'Averses', 'rain'],
  [86, 'Averses de neige', 'rain'],
  [99, 'Orage', 'rain'],
];
/* Meilleur créneau de deux heures entre 6 h et 21 h : température proche de 10 °C, peu de vent, pas de pluie. */
export function pick(d, date, from = 6) {
  const H = [];
  d.time.forEach((t, i) => {
    const hr = +t.slice(11, 13);
    if (t.startsWith(date) && hr >= from && hr <= 21 && d.temperature_2m[i] != null)
      H.push({
        h: hr,
        t: d.temperature_2m[i],
        f: d.apparent_temperature[i],
        p: d.precipitation_probability[i] ?? 0,
        mm: d.precipitation[i] ?? 0,
        w: d.wind_speed_10m[i],
        c: d.weather_code[i],
      });
  });
  if (!H.length) return null;
  const pain = x =>
      Math.max(0, x.f - 14) * 1.6 +
      Math.max(0, 4 - x.f) * 0.9 +
      x.w * 0.25 +
      x.p * 0.12 +
      x.mm * 6 +
      (x.c >= 95 ? 60 : 0) +
      (x.h < 7 || x.h > 20 ? 4 : 0),
    two = H.map((x, i) => ({ x, s: pain(x) + pain(H[i + 1] || x) })),
    best = two.reduce((a, b) => (b.s < a.s ? b : a)).x,
    sky = SKY.find(s => best.c <= s[0]) || SKY[3],
    tips = [];
  if (best.f >= 22) tips.push('Il fera chaud : ralentis de 5 à 15 s/km et bois avant de partir.');
  else if (best.f <= 2) tips.push('Il fera froid : allonge ton échauffement et couvre tes mains.');
  if (best.w >= 25) tips.push('Vent fort : cours à la sensation, l’allure ne voudra rien dire face au vent.');
  if (best.c === 66 || best.c === 67 || (best.c >= 71 && best.c <= 77)) tips.push('Le sol peut glisser.');
  return { ...best, sky: sky[1], icon: sky[2], hours: H, tips };
}
