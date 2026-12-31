# Foulée

Application web d'entraînement de course à pied pour un petit groupe : plan selon l'objectif, séance du jour, évaluation, commentaires de Claude, progrès, envoi des séances vers une montre COROS.

## Mise en ligne

Il te faut un compte GitHub et un compte Cloudflare (l'offre gratuite suffit pour commencer).

### 1. Mettre le code sur GitHub

1. Sur GitHub, crée un dépôt **privé** nommé `foulee`, vide.
2. Décompresse l'archive, puis dépose **le contenu** du dossier `foulee` dans le dépôt (lien « uploading an existing file »).
3. Vérifie que `wrangler.jsonc` est visible à la racine du dépôt, puis valide.

### 2. Déployer sur Cloudflare

1. Dans Cloudflare, ouvre **Workers & Pages**, crée une application et choisis d'importer un dépôt GitHub.
2. Autorise l'accès au dépôt `foulee` et sélectionne-le.
3. Garde les réglages proposés. La commande de déploiement est `npx wrangler deploy`.
4. Lance le déploiement. La base de données est créée automatiquement, avec stockage dans l'Union européenne.

### 3. Ajouter les deux secrets

Dans l'application Cloudflare, ouvre **Settings**, puis **Variables and Secrets**. Ajoute deux variables de type **Secret** :

| Nom | Valeur |
| --- | --- |
| `SETUP_CODE` | Un code de ton choix. Il sert une seule fois, à créer ton compte. |
| `TOKEN_KEY` | Au moins 32 caractères aléatoires, par exemple générés par un gestionnaire de mots de passe. |

Conserve `TOKEN_KEY` en lieu sûr et ne la change pas : elle protège les accès à COROS, à Claude et aux notifications. Si elle change, chacun devra tout relier à nouveau.

### 4. Premier compte

1. Ouvre l'adresse en `.workers.dev` donnée par Cloudflare.
2. Crée ton compte avec ton `SETUP_CODE`. Fais-le tout de suite : le premier compte gère le groupe.
3. Relie COROS, puis crée ton plan.
4. Dans **Réglages**, touche « Inviter quelqu'un » pour obtenir un lien par personne.
5. Sur le téléphone, ajoute la page à l'écran d'accueil pour l'ouvrir comme une appli.

Choisis l'adresse définitive avant d'inviter du monde : si elle change, il faudra relier COROS à nouveau.

## Montres

- **COROS** : connexion officielle, sans clé à demander. Les sorties se mettent à jour à l'ouverture de l'appli, une fois par heure au plus, ou sur demande. Avec les notifications activées, elles arrivent aussi quand l'appli est fermée. L'envoi vers la montre passe par le calendrier COROS, jusqu'à 90 jours à l'avance.
- **Garmin** : connexion par la clé personnelle de chacun (API personnelle Garmin Connect, lecture seule), à créer sur Garmin Connect et à coller dans les réglages. Elle apporte les sorties, leurs tours et les mesures de repos. Elle n'envoie rien vers la montre : chaque séance se télécharge en `.fit`, à copier dans le dossier `GARMIN/NewFiles`.
  Attention : Garmin prévoit cette clé pour l'usage de son seul titulaire, dans ses propres outils. La coller dans une appli hébergée par quelqu'un d'autre sort probablement de ce cadre ; Garmin peut la désactiver. La clé est gardée chiffrée, n'est jamais réaffichée et s'efface avec la déconnexion ou le compte.
- **Autres montres** : import des fichiers `.fit` ou `.zip`.

Un compte suit une seule montre à la fois.

## Plusieurs activités par jour et renforcement

- Un même jour peut contenir plusieurs courses (matin, soir), des séances de renforcement et les autres sports relevés par la montre. Dans le plan, déposer une séance sur un jour pris propose d'échanger ou de faire les deux.
- **Renforcement** : séances prêtes, exercices au choix ou texte collé, répétition chaque semaine, modèles, puis un suivi pas à pas avec minuteur. Une séance de force enregistrée par la montre valide celle du jour.
- COROS et Garmin ne permettent pas à une autre appli d'envoyer une séance de renforcement sur la montre.

## Vélo, home trainer, natation et triathlon

- **Séances** : endurance, intervalles, sortie longue. À vélo les cibles sont en % de la FTP, affichées en watts, ou en fréquence cardiaque sans capteur de puissance. En natation, en min:s aux 100 m. Une séance peut être « enchaînée » avec la précédente.
- **Repères** : la FTP vient de la montre (puissance normalisée divisée par l'intensité), l'allure seuil en natation est estimée d'après les séries nagées. Chacun peut les corriger dans les réglages.
- **Relevé** : puissance, dénivelé, cadence, tours, séries en bassin, et chaque partie d'un triathlon enregistré d'une traite. Une séance prévue est rattachée à ce qui a été fait, puis notée sur la durée, la puissance ou l'allure.
- **Montre et home trainer** : COROS accepte les séances de vélo, pas celles de natation. Toute séance de vélo se télécharge en `.zwo` (MyWhoosh par son [Workout Builder](https://workout.mywhoosh.com), Zwift), `.mrc` ou `.fit`. Une étape peut viser des watts exacts : le fichier tient compte de la FTP réglée dans le logiciel.
- **Intervals.icu** : liaison pour Huawei et d'autres montres. Déclare l'appli sur intervals.icu/oauth/apply avec l'adresse de retour `https://TON-ADRESSE/api/icu/callback`, puis ajoute les secrets `INTERVALS_ID` et `INTERVALS_SECRET` dans Cloudflare. Sans eux, la liaison n'est pas proposée.
- **Personal coaching** : dans les réglages, un athlète invite un coach par un lien et choisit ses droits (modifier le plan, récupération, ressenti, Claude). Le coach ouvre la fiche de l'athlète dans son propre compte. Le serveur filtre tout dans `src/coaching.js` ; les actions permises sont listées dans `src/cote.js`.
- **Progrès** : la charge (forme, fatigue, charge par sport) est commune ; le reste se lit sport par sport, sur 30 jours, 3 mois, 6 mois ou 1 an.
- **Plans** : progression à vélo, cyclosportive, triathlon S, M, L et XL, réglés en heures par semaine (`public/lib/multiplan.js`). Le coach Claude peut aussi écrire et modifier ces séances.
- Dans la base, une séance de vélo ou de natation porte `sport` ; la course n'en a pas. `state.js` les range à part (`cross`), pour que les kilomètres de course restent justes. Le calcul est dans `public/lib/cross.js`.

## Ajouter un plan

Dans **Plan**, choisis « Ajouter un plan » :

- **Un plan prêt** : semi-marathon en 12 semaines, adapté à ton temps visé et à ton volume, ou un point de départ pour 5 km, 10 km, semi, marathon ;
- **Importer** : fichier `.json` (de Foulée ou écrit par une IA), `.csv`, texte, page `.html`, ou texte collé. Une séance par ligne : `2027-01-05 | VMA | 3 km échauffement + 5 x 1200 m à 3:20 récup 90 s + 2 km retour au calme`, ou « Semaine 1 » puis « Mardi : … ». Un aperçu montre tout avant l'import ;
- **En construire un** à partir de ton objectif, de ton chrono et de ton volume.

La même séance peut s'écrire en texte, dans un volet du même écran. « Gérer le plan » permet de le renommer, plafonner le volume, recaler les allures, décaler les dates, le partager ou le supprimer. Un plan supprimé peut être rétabli pendant 30 jours.

## Claude

**Créer un plan avec Claude** : « Ajouter un plan » › « Créer avec Claude ». Avec le connecteur, Claude lit la forme et dépose le plan (outil `creer_plan`). Avec le coach actif, la demande part directement de Foulée. Sans l'un ni l'autre, la demande est copiée et la réponse se colle dans l'import. Dans tous les cas le plan reste un brouillon, vérifié (lignes incomprises, hausses de volume, séances dures qui se suivent), que la personne relit avant de l'utiliser.

**Le coach dans Foulée** : l'onglet Coach et chaque séance courue permettent de discuter avec Claude, qui connaît le plan, les sorties et la forme. Il s'appuie sur l'abonnement Claude payant de chacun, sans facturation à part : Foulée note la demande, réveille une [tâche programmée](https://code.claude.com/docs/en/routines) du compte Claude par son déclencheur API, et la tâche lit la demande puis y répond par le connecteur (`demandes_du_coach`, `repondre`). Compte une à deux minutes par réponse, et 30 réveils par heure au plus. Cette fonction de Claude est encore expérimentale. La discussion est enregistrée dans la base, exportable, et effaçable depuis l'onglet.

Claude peut lire les séances et écrire son avis dans Foulée. Deux façons :

- **Connecteur**, depuis l'appli Claude : dans Claude, ouvre les connecteurs, ajoute un connecteur personnalisé avec l'adresse `https://<ton-adresse>/mcp`, puis donne ton accord dans Foulée. Chacun relie son propre compte. Demande ensuite « commente mes séances », ou crée une tâche planifiée pour que ce soit fait chaque soir.
- **Coach** : l'onglet Coach guide la création de la tâche. Foulée demande alors un avis dès qu'une sortie arrive.

**Avis pour un membre** : la personne qui gère le groupe peut demander à son propre Claude un avis sur la séance ou la semaine d'un membre, depuis sa fiche. Le membre donne d'abord son accord. L'avis arrive en brouillon, se relit et se corrige, puis s'envoie. Chaque demande ne porte que les données d'une seule personne (jamais ressenti, notes ni adresses), et l'avis est rattaché au membre par le serveur. Le membre ne discute pas avec le Claude d'un autre : un compte Claude est personnel.

Claude propose des changements de plan mais ne les applique pas : la personne accepte ou refuse dans l'appli.

## Évaluation d'une séance

Trois critères : distance, allure en équivalent plat (la pente de chaque tour est prise en compte) et fréquence cardiaque. La note globale les combine, ou tu choisis un seul critère.

## Construire une séance

« Modifier » ouvre un éditeur par blocs : échauffement, efforts, récupérations, répétitions. Chaque étape finit à une distance, à une durée ou au **bouton Lap** de la montre, avec une cible d'allure ou de FC. L'étape au bouton Lap part vers COROS et dans le fichier Garmin. « Gérer le plan » permet de l'appliquer à tous les échauffements à venir.

## Itinéraires

Page « Itinéraires », ouverte depuis Séances ou depuis une séance à venir. On y trace une boucle d'une distance choisie, un aller-retour ou un aller simple, à partir d'une adresse, d'un favori ou d'un point de la carte. Le parcours s'envoie dans la bibliothèque COROS ou se télécharge en GPX, et on peut importer un GPX.

Pour une séance d'allure sans côte, trois choix : une piste d'athlétisme proche (BD TOPO de l'IGN), une zone plate où les efforts se font en allers-retours, ou la plus plate de plusieurs boucles. Les horaires des pistes viennent d'OpenStreetMap (service Overpass, interrogé par le navigateur avec la position de la piste, puis gardé 30 jours) quand ils y sont ; chacun peut noter les siens.

Un itinéraire lié à une séance part vers COROS en même temps qu'elle.

Adresses, fond de carte, tracés à pied et altitudes viennent des services publics de la Géoplateforme de l'IGN, sans clé, pour la France, avec une limite de cinq demandes par seconde et par adresse IP. Le navigateur les interroge directement : l'IGN reçoit les points choisis. La carte utilise [Leaflet](https://leafletjs.com) (licence BSD-2, dans `public/vendor`).

## Coach

Après chaque synchronisation, Foulée relit les séances et peut proposer un ajustement, un seul à la fois. Rien ne change sans l'accord de la personne, et chaque ajustement s'annule.

- **Douleur signalée** : deux jours de repos, puis des footings courts.
- **Coupure d'une semaine ou plus** : une semaine facile, puis une semaine allégée.
- **Fatigue** (charge, VFC, ressenti, sommeil, séances trop coûteuses) : semaine allégée.
- **Trois séances sautées ou plus en deux semaines** : volume ramené à ce qui est vraiment couru.
- **Séance clé manquée** : décalée, si un jour évite deux efforts de suite.
- **Allures** : ralenties après deux séances rapides trop lentes, accélérées après trois séances mieux que prévu avec une FC maîtrisée. L'allure de course ne baisse qu'après trois séances non tenues. Les séances par forte chaleur ou grand vent ne comptent pas pour ralentir.

Dans les dix derniers jours avant la course, le coach ne décale rien et ne touche pas aux allures. Les règles sont dans `public/lib/coach.js`, avec leurs tests dans `test/coach.test.mjs`. Ce sont des repères d'entraînement courants, pas un avis médical.

## Mettre à jour l'appli

Dépose les nouveaux fichiers dans le dépôt GitHub (« Add file », « Upload files ») : Cloudflare redéploie tout seul et tes données restent en place.

## Ce que fait l'hébergeur

Dans Réglages › « Ton groupe », tu vois qui est inscrit et si une montre est reliée. Pour suivre le plan d'un membre, demande-le lui avec le bouton prévu : il choisit de partager son plan, sa forme, ou rien, voit quand tu as consulté sa fiche, et peut arrêter à tout moment. Le ressenti, les notes personnelles, les ajustements liés à une douleur ou à la fatigue et les adresses ne sont jamais montrés.

Tu stockes des données de santé d'autres personnes. L'appli recueille leur accord, permet l'export et la suppression, et n'enregistre pas les positions GPS des sorties : le fichier d'origine traverse le serveur quand une personne ouvre sa sortie, et le tracé reste sur son appareil. Elle enregistre les adresses favorites et les itinéraires créés, qui peuvent révéler un domicile. Les données partent vers Anthropic seulement pour qui a relié Claude, et la météo est demandée à Open-Meteo par le navigateur de qui a choisi une ville. Tu restes responsable de ces données : n'invite que des personnes que tu connais, protège tes comptes GitHub et Cloudflare par une double authentification, et réponds aux demandes de suppression.

## Limites connues

- COROS présente ce service comme destiné aux assistants IA et peut en changer le format. L'appli affiche alors une erreur de synchronisation au lieu d'enregistrer des données fausses.
- COROS permet de remplacer une séance envoyée, pas de la supprimer : Foulée signale celles qui restent, à effacer dans l'app COROS.
- Garmin : un triathlon enregistré d'une traite s'affiche sans le détail de ses parties, et les sorties à vélo sans leurs tours. La note du vélo s'appuie alors sur la puissance normalisée.
- L'import de fichiers `.fit` ne prend que la course à pied.
- Les fichiers pour home trainer suivent les formats publics ; ils n'ont pas été essayés dans chaque logiciel.
- La connexion Garmin s'appuie sur des formats de réponse non documentés par Garmin : un changement de leur côté peut l'interrompre.
- Un kilomètre automatique mélange parfois effort et récupération : lance la séance depuis la montre pour une analyse précise.
- L'offre gratuite de Cloudflare limite le temps de calcul par demande. Si l'erreur 1102 apparaît, il faut l'offre payante.

## Développement

```
npm install
npm test            # calculs, lecture de plans, lecture de COROS
npx wrangler dev    # local ; secrets de test dans .dev.vars, d'après .dev.vars.example
```

Aucune étape de construction : `public/` est servi tel quel, `src/` est le serveur. `test/serveur/` vérifie le serveur complet (comptes, COROS et Garmin simulés, itinéraires, connexion de Claude avec les clients officiels, notifications) : voir son en-tête. Ne définis jamais en ligne les variables dont le nom contient `TEST` : elles détournent les connexions vers les faux services.

## Mises à jour de l'appli

`public/sw.js` contient l'empreinte de tous les fichiers de l'appli. Après une modification dans `public/`, lance `npm run version:stamp` : sans cela, les téléphones gardent l'ancienne version (les tests le signalent).
