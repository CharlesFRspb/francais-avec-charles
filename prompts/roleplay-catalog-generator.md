# Génération du catalogue de scénarios de roleplay — Français avec Charles

## Contexte

Tu génères le contenu pour une nouvelle fonctionnalité d'une plateforme d'apprentissage du français destinée à des **adultes russophones** (Russes vivant en Russie ou expatriés en France). La plateforme s'appelle "Français avec Charles" et propose des leçons, exercices et un chat IA. La nouvelle feature : des **scénarios de roleplay** où l'élève converse avec un personnage IA dans une situation de vie réelle (commander au café, passer un entretien, déclarer un vol au commissariat...).

Ta tâche : produire un **catalogue de 30 scénarios** au format JSON, prêt à intégrer dans le code.

## Sortie attendue

Un seul tableau JavaScript valide, exportable, du type :

```js
const ROLEPLAY_SCENARIOS = [
  { /* scenario 1 */ },
  { /* scenario 2 */ },
  ...
];
```

Aucun texte avant ou après. Pas de commentaires. Du JSON pur encapsulé dans `const ROLEPLAY_SCENARIOS = [...]`.

## Schéma strict de chaque scénario

Chaque objet doit contenir EXACTEMENT ces champs, dans cet ordre :

```js
{
  "id": "kebab-case-unique",                  // ex: "cafe-commander", "entretien-embauche"
  "category": "quotidien" | "voyage" | "administratif" | "social" | "travail" | "urgences" | "culture",
  "level": "A1" | "A2" | "B1" | "B2",
  "difficulty": 1 | 2 | 3,                    // 1 = très accessible, 3 = exigeant
  "duration_min": 5 | 10 | 15,                // estimation
  "emoji": "☕",                               // un seul emoji représentatif
  "title_fr": "Commander un café au comptoir",
  "title_ru": "Заказать кофе у стойки",
  "setting_fr": "Vous êtes dans un café parisien, il est 8h du matin, il y a la queue.",
  "setting_ru": "Вы в парижском кафе, 8 утра, есть очередь.",
  "student_role": "Vous êtes un client russophone qui veut commander un café et un croissant.",
  "ai_character": "Le serveur du comptoir",
  "ai_character_ru": "Бариста за стойкой",
  "ai_personality": "Pressé mais poli, parle vite, utilise un langage familier parisien (\"un p'tit café\", \"et avec ça ?\").",
  "opening_line": "Bonjour ! Qu'est-ce que je vous sers ?",
  "objectives": [
    "Saluer et commander une boisson",
    "Ajouter une viennoiserie à la commande",
    "Demander le prix et payer",
    "Prendre congé poliment"
  ],
  "objectives_ru": [
    "Поздороваться и заказать напиток",
    "Добавить выпечку к заказу",
    "Спросить цену и оплатить",
    "Вежливо попрощаться"
  ],
  "vocab_preview": [
    { "fr": "un café allongé", "ru": "американо" },
    { "fr": "un pain au chocolat", "ru": "шоколадная булочка" },
    { "fr": "ça fera...", "ru": "с вас..." },
    { "fr": "tenez", "ru": "держите / вот" },
    { "fr": "bonne journée", "ru": "хорошего дня" }
  ],
  "cultural_note_ru": "Au comptoir, le café coûte moins cher qu'en salle. On dit souvent 'un café' pour un expresso. Le pourboire n'est pas obligatoire mais apprécié (laisser la petite monnaie)."
}
```

## Règles de qualité

### Pédagogiques
- **Niveau cohérent** : le `setting`, l'`opening_line` et les `objectives` doivent matcher le niveau. A1 = présent + vocabulaire de base + phrases courtes. B2 = subjonctif, registres variés, idiomatismes.
- **Vocabulaire utile** : `vocab_preview` doit contenir 5 mots/expressions vraiment centraux pour réussir le scénario, pas du décoratif.
- **Note culturelle authentique** : éviter les clichés ("les Français mangent des baguettes"). Privilégier des infos pratiques qu'un Russe ne saurait pas (système de tutoiement, codes de politesse, fonctionnement administratif spécifique, etc.).

### Distribution (à respecter strictement)

30 scénarios répartis comme suit :

| Catégorie | A1 | A2 | B1 | B2 | Total |
|-----------|----|----|----|----|-------|
| quotidien | 2 | 2 | 1 | 0 | **5** |
| voyage | 1 | 2 | 2 | 0 | **5** |
| administratif | 0 | 1 | 2 | 2 | **5** |
| social | 1 | 1 | 1 | 1 | **4** |
| travail | 0 | 0 | 2 | 2 | **4** |
| urgences | 0 | 2 | 2 | 0 | **4** |
| culture | 0 | 0 | 1 | 2 | **3** |
| **Total** | **4** | **8** | **11** | **7** | **30** |

### Difficulté
- Niveau A1/A2 → difficulté 1 ou 2
- Niveau B1 → difficulté 2 ou 3
- Niveau B2 → difficulté 3
- Pas tous des 3 partout : varier pour donner des paliers.

### Durée
- A1/A2 simples → 5 min
- A2/B1 standards → 10 min
- B1/B2 complexes (entretien, débat) → 15 min

## Contraintes strictes (à respecter absolument)

### Prénoms autorisés (utilise UNIQUEMENT ceux-ci si tu nommes un personnage)
Marie, Pierre, Sophie, Thomas, Léa, Paul, Camille, Antoine, Julie, Nicolas

### Prénoms INTERDITS
Nikita, Lucien, Charles

### Lieux autorisés
Paris, Lyon, Bordeaux, Marseille, Toulouse, Nice, Strasbourg

### Lieux/marques INTERDITS
Saint-Pétersbourg (contexte perso), HSE, rectorat, Peugeot Boxer, Magimix, Mondial Relay, Vinted

### Ton et registre
- Les `setting_fr`, `ai_personality`, `opening_line` doivent sonner **naturels et vivants**, pas comme un manuel scolaire.
- Si le personnage est familier, l'`ai_personality` doit le préciser (ex : "tutoie spontanément", "parle vite avec des élisions").
- Si le personnage est formel (administration, médecin), idem en sens inverse.
- Varier les personnalités : ne pas avoir 30 personnages "poli et serviable". Quelqu'un d'impatient, quelqu'un de bavard, quelqu'un de distrait, quelqu'un de méfiant, etc.

### Russe
- Les traductions russes doivent être **naturelles** (pas du mot-à-mot littéral). Une vraie traduction d'usage.
- Cyrillique uniquement, pas de translittération.

## Variété recommandée — exemples d'idées par catégorie

Inspire-toi de ces pistes mais sens-toi libre de proposer d'autres scénarios pertinents.

- **Quotidien** : boulangerie, café, supermarché caisse, pharmacie (rhume), métro (acheter un ticket), demander l'heure dans la rue
- **Voyage** : douane à Roissy, hôtel check-in, demander la direction d'un musée, acheter un billet SNCF au guichet, réclamation bagages perdus
- **Administratif** : préfecture (titre de séjour), banque (ouverture compte), CAF (allocations), Pôle Emploi (inscription), médecin traitant (déclaration), récupérer un colis La Poste
- **Social** : dîner chez des amis (apéro), première date au restaurant, conflit avec voisin (bruit), inviter quelqu'un à un événement, refuser poliment une invitation
- **Travail** : entretien d'embauche, présentation à un client, conflit avec un collègue, demander une augmentation, expliquer une erreur à son chef
- **Urgences** : vol dans le métro (commissariat), accident vélo (urgences), panne de voiture (assurance par téléphone), perte de passeport (consulat)
- **Culture** : discussion film/livre au café, débat politique soft entre amis, expliquer un quiproquo culturel à un Français

## Exemple complet (à utiliser comme calibration, à NE PAS inclure dans ton output)

```js
{
  "id": "boulangerie-baguette",
  "category": "quotidien",
  "level": "A1",
  "difficulty": 1,
  "duration_min": 5,
  "emoji": "🥖",
  "title_fr": "Acheter une baguette à la boulangerie",
  "title_ru": "Купить багет в булочной",
  "setting_fr": "Vous entrez dans une boulangerie de quartier à 18h, après le travail. La boulangère vous accueille avec un grand sourire.",
  "setting_ru": "Вы заходите в районную булочную в 18 часов после работы. Хозяйка приветствует вас с широкой улыбкой.",
  "student_role": "Vous êtes un client qui veut acheter une baguette et deux croissants pour le lendemain matin.",
  "ai_character": "Sophie, la boulangère",
  "ai_character_ru": "Софи, владелица булочной",
  "ai_personality": "Chaleureuse et bavarde, connaît ses clients, fait toujours un peu de small talk sur la météo ou la journée.",
  "opening_line": "Bonsoir ! Alors, qu'est-ce qui vous ferait plaisir ce soir ?",
  "objectives": [
    "Saluer correctement (bonsoir et non bonjour)",
    "Commander une baguette et préciser la cuisson souhaitée",
    "Ajouter deux croissants à la commande",
    "Payer et prendre congé"
  ],
  "objectives_ru": [
    "Правильно поздороваться (bonsoir, а не bonjour)",
    "Заказать багет и уточнить степень пропечённости",
    "Добавить два круассана к заказу",
    "Оплатить и попрощаться"
  ],
  "vocab_preview": [
    { "fr": "une baguette bien cuite / pas trop cuite", "ru": "хорошо пропечённый / не слишком пропечённый багет" },
    { "fr": "un croissant au beurre", "ru": "круассан со сливочным маслом" },
    { "fr": "et avec ceci ?", "ru": "что-нибудь ещё?" },
    { "fr": "ça sera tout", "ru": "это всё" },
    { "fr": "bonne soirée", "ru": "хорошего вечера" }
  ],
  "cultural_note_ru": "В булочной важно говорить 'bonsoir' после 17-18 часов вместо 'bonjour'. Француз заметит ошибку. Также можно уточнить, как должен быть пропечён багет: 'bien cuite' (хрустящий) или 'pas trop cuite' (мягче). Хозяева маленьких булочных любят пообщаться, не удивляйтесь вопросу о погоде."
}
```

## Output final

Génère maintenant les **30 scénarios** dans un tableau `ROLEPLAY_SCENARIOS = [...]` respectant la distribution. Sors uniquement le code JS, sans préambule, sans markdown autour, prêt à copier-coller dans un fichier `data/roleplay-scenarios.js`.
