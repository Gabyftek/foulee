// Raccourcis de navigation, branchés par app.js. Ils évitent que chaque page dépende de toutes les autres.
const f = {};
export const bind = o => Object.assign(f, o);
export const render = (...a) => f.render(...a), // redessine la page en cours
  go = (...a) => f.go(...a), // change d'onglet
  open = (...a) => f.open(...a), // ouvre une séance : open(date, élément touché)
  week = (...a) => f.week(...a), // ouvre un bilan de semaine
  quiet = (...a) => f.quiet(...a); // relit les données puis redessine, sans bousculer la personne
