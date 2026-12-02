# Maison EKOME

Appli familiale pour le stock de la maison, la liste de courses, le budget du mois, les modèles de repas et les tâches ménagères.

- Connexion avec un compte Google ; seuls les comptes autorisés dans les règles Firestore ont accès aux données.
- Données partagées en direct grâce à Firebase (Firestore).
- Installable sur l'écran d'accueil d'un téléphone (Android et iPhone).

## Fichiers

| Fichier | Rôle |
|---|---|
| `index.html` | La page de l'appli |
| `style.css` | L'apparence |
| `app.js` | Le fonctionnement (connexion, base de données, écrans) |
| `firebase-config.js` | Les informations du projet Firebase, à remplir |
| `manifest.webmanifest`, `sw.js`, `icons/` | Ce qui rend l'appli installable sur téléphone |

Les produits, repas et tâches de départ sont créés automatiquement à la première connexion.
