# Foulée

Application web d'entraînement de course à pied pour un petit groupe : plan selon l'objectif, séance du jour, analyse, progrès, envoi des séances vers une montre COROS.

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

Conserve `TOKEN_KEY` en lieu sûr et ne la change pas : elle chiffre les accès COROS. Si elle change, chacun devra relier COROS à nouveau.

### 4. Premier compte

1. Ouvre l'adresse en `.workers.dev` donnée par Cloudflare.
2. Crée ton compte avec ton `SETUP_CODE`. Fais-le tout de suite : le premier compte gère le groupe.
3. Relie COROS, puis crée ton plan.
4. Dans **Réglages**, touche « Inviter quelqu'un » pour obtenir un lien par personne.
5. Sur le téléphone, ajoute la page à l'écran d'accueil pour l'ouvrir comme une appli.

Choisis l'adresse définitive avant d'inviter du monde : si elle change, il faudra relier COROS à nouveau.

## Montres

- **COROS** : connexion officielle, sans clé à demander. Les sorties se mettent à jour à l'ouverture de l'appli, une fois par heure au plus, ou sur demande. L'envoi vers la montre passe par le calendrier COROS, jusqu'à 90 jours à l'avance.
- **Garmin et autres** : import des fichiers `.fit` ou `.zip`. La connexion automatique demande un accès au Garmin Connect Developer Program (offre Starter), que l'hébergeur doit demander lui-même.

## Ce que fait l'hébergeur

Tu stockes des données de santé d'autres personnes. L'appli recueille leur accord, permet l'export et la suppression, et n'enregistre pas les positions GPS. Tu restes responsable de ces données : n'invite que des personnes que tu connais, protège tes comptes GitHub et Cloudflare par une double authentification, et réponds aux demandes de suppression.

## Limites connues

- COROS présente ce service comme destiné aux assistants IA et peut en changer le format. L'appli affiche alors une erreur de synchronisation au lieu d'enregistrer des données fausses.
- COROS ne permet ni de déplacer ni de supprimer une séance déjà envoyée : il faut le faire dans l'app COROS.
- Les séances multisport ne sont pas lues.
- Un kilomètre automatique mélange parfois effort et récupération : lance la séance depuis la montre pour une analyse précise.
- L'offre gratuite de Cloudflare limite le temps de calcul par demande. Si l'erreur 1102 apparaît, il faut l'offre payante.

## Développement

```
npm install
cp .dev.vars.example .dev.vars   # remplir les deux valeurs
npm run dev
npm test
```

`test/mock-coros.mjs` simule COROS avec des données inventées. Pour l'utiliser, lance-le et ajoute `COROS_TEST_URL=http://127.0.0.1:9911/mcp` dans `.dev.vars`. Ne définis jamais cette variable en ligne.
