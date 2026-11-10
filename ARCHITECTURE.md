# Français avec Charles — architecture

Carte du site pour reprendre un chantier sans tout relire. État au 11 novembre 2026,
après l'audit complet (PR 1 à 30).

## Vue d'ensemble

```
Navigateur ── public/ (Firebase Hosting, francaisaveccharles.pro)
   │   pages HTML statiques + modules ES natifs, aucune étape de build
   │
   ├── Firebase Auth (e-mail / mot de passe, comptes créés par le prof ou l'admin)
   ├── Firestore (règles : firestore.rules)
   └── Cloud Functions v2, europe-west1 (functions/)
          └── API Claude (Haiku 5.5) pour toute l'IA du site
```

## Dossiers

| Dossier | Rôle | Publié ? |
|---|---|---|
| `public/` | Le site, seul dossier envoyé sur Hosting | Oui |
| `functions/` | Cloud Functions (`index.js` réexporte `lib/`) | Déployé à part |
| `firestore.rules` | Règles de sécurité Firestore | Déployé à part |
| `tools/check-site.mjs` | Contrôle hors ligne lancé par la CI avant chaque mise en ligne | Non |
| `scripts/` | Outils ponctuels (contrôle Firestore des leçons, conversion d'images, migrations) | Non |
| `prompts/` | Gabarit de leçon et consignes de création | Non |
| `.github/workflows/` | Déploiement Hosting (aperçu par PR, production sur `main`) | Non |

## public/ : les modules partagés

| Fichier | Rôle | Utilisé par |
|---|---|---|
| `js/firebase.js` | **Seule** configuration Firebase ; exporte `app`, `auth`, `db` | Toutes les pages et leçons |
| `js/lessons-meta.js` | Niveaux, catégories, `PROGRESS_ID_MAP`, `loadLessons`, `pickReprise`, `localDay()` | Tableau de bord, catalogue, leçons |
| `js/lesson-sync.js` | Brouillon local ↔ Firestore, complétion, badge « Reprendre », enregistrement et rejeu des clics de validation | Les 37 leçons |
| `js/lesson-chat.js` | Assistant pédagogique des leçons (crée le widget, réponse en flux) | 33 leçons + gabarit |
| `js/lesson-next.js` | « Leçon suivante », libellés des champs d'exercice | Les 37 leçons |
| `js/lesson-feedback.js` | Retour de fin de leçon | Leçons |
| `js/ai-stream.js` | Lecture des réponses IA en flux (SSE) | Tableau de bord, roleplay, chat des leçons |
| `js/site-nav.js` | Menu mobile de l'en-tête commun | Pages élève |
| `styles/tokens.css` | Couleurs, mouvement (durées, courbes), focus, en-tête commun, utilitaires | Toutes les pages |
| `styles/lesson.css` | CSS commun des leçons sur gabarit | 22 leçons + gabarit |

Les 15 autres leçons (`a1-01`, `a2-01`, `b1-01`… et les deux `tools-vocabulaire-*`) ont une mise
en page d'une génération antérieure, avec leur propre `<style>` : ce ne sont pas des variantes du
gabarit. Elles utilisent quand même les modules ci-dessus.

## Cloud Functions (functions/lib/)

| Module | Fonctions | Accès |
|---|---|---|
| `common.js` | Initialisation, `CORS`, `LEVELS`, quotas, `requireTeacher/Admin/OwnStudent`, `publicError`, client Claude | — |
| `teacher.js` | `createStudent`, `updateStudentLevel`, `setHomework`, `getStudents`, `deleteStudent` | Prof, sur **ses** élèves |
| `admin.js` | `getTeachers`, `createTeacher`, `deleteTeacher`, `assignUnattachedStudents` | Admin |
| `llm.js` | `mistralChat` (nom historique, c'est l'URL appelée), `chatPrive` | Élève connecté / secret |

`mistralChat` reçoit un champ `mode` : `chat`, `tool`, `json`, `exercise`, `roleplay`, `debrief`,
`eval`, `wotd`, `daily_exo`. Sans `mode`, il retombe sur une détection par préfixe du message.
- `chat` / `roleplay` : réflexion désactivée, `stream: true` possible (SSE).
- Tâches JSON : effort `medium`, consigne « JSON seul ».
- `wotd` / `daily_exo` : contenu commun du jour, stocké dans `daily/`, consignes côté serveur, hors quota.
- Quotas : 50 messages/jour (chat), 80 (roleplay), compteurs `chat_limits` / `roleplay_limits` en transaction.

## Firestore

| Collection | Écrit par | Lu par |
|---|---|---|
| `profiles/{uid}` | Fonctions ; élève : quelques champs listés ; prof : `suggested_lessons` de ses élèves | Soi, son prof, l'admin |
| `profiles/{uid}/homework_history`, `session_log` | Prof de l'élève | Élève, son prof, admin |
| `users/{uid}/progress/{id}` | `lesson-sync.js` (champs et bornes validés) | Élève, son prof, admin |
| `users/{uid}/roleplays`, `lesson_feedback` | Élève (création, champs validés) | Élève, son prof, admin |
| `teacher_notes/{uid}` | Prof de l'élève | Prof de l'élève, admin |
| `lessons/{id}` | Admin (scripts) | Tout connecté |
| `daily/*`, `*_limits` | Fonctions uniquement | Fonctions uniquement |

## Déployer

| Quoi | Comment |
|---|---|
| Pages (`public/`) | PR → aperçu automatique → fusion sur `main` → production. `tools/check-site.mjs` bloque si un lien ou une leçon est incohérent. |
| Fonctions | `firebase deploy --only functions` (ou `functions:mistralChat`) — **pas** fait par la CI |
| Règles | `firebase deploy --only firestore:rules` — **pas** fait par la CI ; compiler d'abord avec `--dry-run` |

## Ajouter une leçon

1. Partir de `prompts/_TEMPLATE-lecon.html` (déjà branché sur tous les modules).
2. L'enregistrer dans `public/lessons/<id>.html`.
3. Ajouter l'entrée dans `PROGRESS_ID_MAP` (`public/js/lessons-meta.js`).
4. Créer le document Firestore `lessons/<id>` ; `scripts/check-lessons.ps1` contrôle la cohérence.
5. `node tools/check-site.mjs` doit passer.

## Pièges connus

- **Cache des modules** : JS et CSS sont en `no-cache` (revalidation à chaque chargement). Ne pas
  remettre de cache long sans versionner les URL : une page récente avec un module ancien a déjà
  bloqué le tableau de bord (PR 16).
- **CSP active** : tout nouveau domaine externe (script, API, iframe) doit être ajouté dans
  `firebase.json`, sinon il est bloqué. Les scripts en ligne restent autorisés (`'unsafe-inline'`).
- **X-Frame-Options: DENY** : le site ne peut pas s'afficher dans une iframe, même la sienne.
- **CORS** : les fonctions n'acceptent que le domaine du site et les domaines Firebase du projet.
- **Haiku 5.5** : pas de `temperature` (erreur 400) ; la réponse peut commencer par des blocs de
  réflexion, ne lire que les blocs `text`.
- **Identifiants élèves** : dérivés du nom (`prenomnom@francaisaveccharles.pro`), lettres latines
  sans accents uniquement.
- **Dates** : utiliser `localDay()` (heure de l'élève), jamais `toISOString().slice(0, 10)`.
- **Échappement** : toute donnée venue de Firestore ou de l'IA passe par `esc()` avant `innerHTML`.

## Décisions et chantiers laissés de côté

- App Check : non activé, le site est peu exposé et les quotas par élève bornent le coût.
- `firestore-lite`, polices hébergées sur le site, tests automatisés des fonctions : gain faible à cette échelle.
- Les 15 leçons d'ancienne génération : les aligner sur le gabarit demanderait de les redessiner.
- SDK Firebase web en 12.19.0 (série 12) : la 13 était trop récente au moment du choix.
