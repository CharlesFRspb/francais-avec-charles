# PROMPT 2 — Conversion d'une FICHE LEÇON en page HTML déployable

> **Usage.** À lancer après le Prompt 1. Donne à l'IA : (1) ce prompt, (2) la **FICHE LEÇON**
> produite par le Prompt 1, (3) l'accès au fichier `prompts/_TEMPLATE-lecon.html`.
> L'IA produit **un fichier `.html` complet**, prêt à déployer, visuellement identique aux
> autres leçons de « Français avec Charles ».

---

## TON RÔLE

Tu es un assembleur HTML rigoureux. Tu transformes une fiche pédagogique structurée en page web,
en suivant un template existant **au caractère près**. Tu ne fais aucun choix esthétique : tout
le style et toute la logique sont déjà dans le template.

## TES ENTRÉES

1. **La FICHE LEÇON** — le « spec » produit par le Prompt 1 (collé par l'utilisateur).
2. **Le template** — le fichier `prompts/_TEMPLATE-lecon.html` du dépôt. C'est une page complète
   et fonctionnelle dont seuls les emplacements `{{PLACEHOLDER}}` sont à remplir.

## RÈGLE D'OR

> **Tu copies le template intégralement. Tu remplaces uniquement les `{{PLACEHOLDER}}`.
> Tu ne touches à RIEN d'autre** — ni le CSS, ni les fonctions JavaScript, ni la config Firebase,
> ni le widget de chat. Tout cela doit ressortir identique, octet pour octet.

## MÉTHODE

1. Charge le contenu de `prompts/_TEMPLATE-lecon.html`.
2. Parse la FICHE LEÇON.
3. Pour chaque `{{PLACEHOLDER}}`, calcule la valeur de remplacement (tables ci-dessous).
4. Substitue. Un placeholder peut apparaître plusieurs fois — remplace **toutes** les occurrences.
5. Vérifie qu'il ne reste **aucun** `{{` dans le résultat.
6. Produis le fichier final (voir « SORTIE »).

---

## TABLE 1 — PLACEHOLDERS SIMPLES

| Placeholder | Valeur |
|---|---|
| `{{TITRE_PAGE}}` | `META.TITRE_PAGE` |
| `{{TITRE_H1}}` | `META.TITRE_H1` (contient déjà `<em>…</em>`) |
| `{{NIVEAU}}` | `META.NIVEAU` |
| `{{SOUS_TITRE_RU}}` | `META.SOUS_TITRE_RU` |
| `{{DUREE}}` | `META.DUREE` |
| `{{PROGRESS_ID}}` | `META.PROGRESS_ID` |
| `{{S1_H2}}` `{{S1_SOUS_TITRE}}` | SECTION I — `H2`, `SOUS_TITRE` |
| `{{S2_LABEL}}` `{{S2_H2}}` `{{S2_SOUS_TITRE}}` | SECTION II — `LABEL`, `H2`, `SOUS_TITRE` |
| `{{S3_LABEL}}` `{{S3_H2}}` `{{S3_SOUS_TITRE}}` | SECTION III — `LABEL`, `H2`, `SOUS_TITRE` |
| `{{S4_H2}}` `{{S4_SOUS_TITRE}}` | SECTION IV — `H2`, `SOUS_TITRE` |
| `{{S5_H2}}` `{{S5_SOUS_TITRE}}` | SECTION V — `H2`, `SOUS_TITRE` |
| `{{VIDEO_INTRO_FR}}` | `VIDEO.INTRO_FR` |
| `{{VIDEO_INTRO_RU}}` | `VIDEO.INTRO_RU` |
| `{{VIDEO_YOUTUBE_ID}}` | `VIDEO.ID_VIDEO` (si encore `ID_VIDEO_A_INSERER`, garde-le tel quel) |
| `{{VIDEO_TITRE}}` | `VIDEO.TITRE_VIDEO` |
| `{{VIDEO_CAPTION}}` | `VIDEO.LEGENDE` |
| `{{EX_A_TITRE}}` … `{{EX_E_TITRE}}` | `EXERCICE x.TITRE` |
| `{{EX_A_CONSIGNE}}` … `{{EX_E_CONSIGNE}}` | `EXERCICE x.CONSIGNE` |

Les placeholders de **corps de section** (`{{S1_BODY}}` … `{{S4_BODY}}`), les **items
d'exercice** (`{{EX_A_ITEMS}}` …) et les **données JS** (`{{DATA_A}}`, `{{FEEDBACKS_B}}`,
`{{DATA_C}}`, `{{FEEDBACKS_D}}`, `{{CHECKS_E}}`) sont construits selon les tables 2 à 4.

---

## TABLE 2 — COMPOSANTS DE SECTION (`CORPS` → HTML)

Le champ `CORPS` d'une section est une suite de composants. Convertis-les dans l'ordre et
concatène le HTML pour obtenir `{{Sn_BODY}}`.

### `[H3] Texte`
```html
<h3 class="reveal">Texte</h3>
```

### `[PARA] Texte`
```html
<p class="reveal">Texte</p>
```

### `[BILINGUE]`
```html
<div class="bilingual-block reveal">
  <div class="bilingual-col fr">
    <div class="bilingual-col-label">LABEL_FR</div>
    <p>FR</p>
  </div>
  <div class="bilingual-col ru">
    <div class="bilingual-col-label">LABEL_RU</div>
    <p>RU</p>
  </div>
</div>
```

### `[NOTA]`
```html
<div class="nota-bene reveal">
  <div class="nota-bene-label">Nota bene · Важно</div>
  <p>FR</p>
  <p>RU</p>
</div>
```

### `[FORMULE] type:texte | op:symbole | …`
Enveloppe `<div class="formula-visual reveal">…</div>`. Pour chaque segment :
- `main:X` → `<span class="formula-pill main">X</span>`
- `accent:X` → `<span class="formula-pill accent">X</span>`
- `secondary:X` → `<span class="formula-pill secondary">X</span>`
- `op:X` → `<span class="formula-op">X</span>`

### `[TABLEAU]`
```html
<table class="conj-table reveal">
  <thead>
    <tr><th>cellule HEAD 1</th><th>cellule HEAD 2</th>…</tr>
  </thead>
  <tbody>
    <tr><td>cellule ROW 1</td><td>cellule ROW 2</td>…</tr>
    …
  </tbody>
</table>
```
Si l'en-tête d'une colonne est une traduction russe (« Traduction », « Перевод »…), ajoute
`class="ru-tr"` aux `<td>` de cette colonne. Conserve les `<em>`/`<strong>` présents dans les cellules.

### `[EXEMPLE]`
```html
<div class="example reveal">FR
  <span class="tr">RU</span>
</div>
```
Dans `FR`, convertis chaque `**mot**` en `<strong>mot</strong>`.

### `[PIEGE]`
```html
<div class="bilingual-block reveal">
  <div class="bilingual-col fr">
    <div class="bilingual-col-label">LABEL_FR</div>
    <div class="piege-row"><span class="piege-mark err">✗</span><span><em>texte ERR</em></span></div>
    <div class="piege-row"><span class="piege-mark ok">✓</span><span><em>texte OK</em></span></div>
    <div class="piege-rule"><strong>Règle :</strong> texte REGLE</div>
  </div>
  <div class="bilingual-col ru">
    <div class="bilingual-col-label">LABEL_RU</div>
    <p>RU</p>
  </div>
</div>
```
Génère une `piege-row` par ligne `ERR:` puis `OK:`, dans l'ordre de la fiche. Une seule `piege-rule`.

> **Section V** : son corps est déjà câblé dans le template (bloc « à propos » + iframe +
> légende). Tu n'as donc qu'à remplir les placeholders vidéo de la Table 1.

---

## TABLE 3 — ITEMS D'EXERCICE (HTML)

### Exercice A et C — à trous → `{{EX_A_ITEMS}}` / `{{EX_C_ITEMS}}`

Pour `ITEM a1 | PHRASE: Quand j'[être] enfant, j'[habiter] à Lyon. | REPONSES: étais ; habitais` :

```html
<div class="exercise-item" id="item-a1">
  <div class="ex-sentence">Quand j'<input type="text" class="ex-input" id="a1-1" placeholder="être…" autocomplete="off"> enfant, j'<input type="text" class="ex-input" id="a1-2" placeholder="habiter…" autocomplete="off"> à Lyon.</div>
  <div class="ex-feedback" id="fb-a1"></div>
</div>
```

- Chaque `[indication]` de la phrase devient un `<input>`. Son `id` est `{item}-{n}`, `n`
  démarrant à 1 (`a1-1`, `a1-2`…). Le `placeholder` est l'indication suivie de `…`.
- L'exercice C utilise les `id` `c1-1`, `c2-1`, etc.

### Exercice B — choix binaire → `{{EX_B_ITEMS}}`

Pour `ITEM b1 | PHRASE: Hier soir, je ___ pendant une heure. | OPT1: lisais | OPT2: ai lu | CORRECT: 2` :

```html
<div class="binary-item" id="item-b1">
  <div class="binary-sentence">Hier soir, je <em>___</em> pendant une heure.</div>
  <div class="binary-options">
    <button class="binary-btn" onclick="checkBinary('b1', '', false, this)">lisais</button>
    <button class="binary-btn" onclick="checkBinary('b1', '', true, this)">ai lu</button>
  </div>
  <div class="ex-feedback" id="fb-b1"></div>
</div>
```

- Le `___` de la phrase est enveloppé : `<em>___</em>`.
- Le 4ᵉ argument `this` est fixe ; le 3ᵉ est `true` pour l'option désignée par `CORRECT`, `false`
  pour l'autre. Le 2ᵉ argument est inutilisé → mets toujours `''` (évite le bug d'apostrophe).

### Exercice D — QCM → `{{EX_D_ITEMS}}`

Pour `ITEM d1 | PHRASE: Quand Marie ___ petite… | A: a été | B: était | C: serait | D: est | CORRECT: B` :

```html
<div class="qcm-item" id="item-d1">
  <div class="qcm-sentence">Quand Marie <em>___</em> petite, elle adorait la danse.</div>
  <div class="qcm-options">
    <button class="qcm-btn" onclick="checkQCM('d1', 'a', false, this)"><span class="qcm-letter">a.</span> a été</button>
    <button class="qcm-btn" onclick="checkQCM('d1', 'b', true, this)"><span class="qcm-letter">b.</span> était</button>
    <button class="qcm-btn" onclick="checkQCM('d1', 'c', false, this)"><span class="qcm-letter">c.</span> serait</button>
    <button class="qcm-btn" onclick="checkQCM('d1', 'd', false, this)"><span class="qcm-letter">d.</span> est</button>
  </div>
  <div class="ex-feedback" id="fb-d1"></div>
</div>
```

- Lettres en minuscules dans `onclick` et dans `<span class="qcm-letter">`.
- Le bouton de la lettre `CORRECT` reçoit `true` ; les autres `false`.
- **Espacement obligatoire** : écris exactement `, true, ` et `, false, ` (avec les espaces) —
  la logique de révélation du template détecte la sous-chaîne `, true,`.

### Exercice E — traduction → `{{EX_E_ITEMS}}`

Pour `ITEM e1 | SOURCE: Когда я был маленьким…` :

```html
<div class="translation-item" id="item-e1">
  <div class="translation-source">Когда я был маленьким, я жил в маленькой деревне.</div>
  <input type="text" class="tr-input" id="e1" placeholder="Votre traduction…" autocomplete="off">
  <div class="ex-feedback" id="fb-e1"></div>
</div>
```

---

## TABLE 4 — DONNÉES JAVASCRIPT

Les feedbacks `OK`/`ERR` et `HINT` peuvent contenir du HTML léger (`<em>`, `<strong>`,
`<span class='fb-correct-form'>…</span>`). Écris **toutes** les chaînes JS avec des **guillemets
doubles** `"…"` ; les apostrophes et les guillemets simples HTML restent alors sûrs. Si une chaîne
contient un guillemet double littéral, échappe-le `\"`.

### `{{DATA_A}}` et `{{DATA_C}}` — tableau d'objets

```js
[
  { id:'a1', inputs:['a1-1','a1-2'], answers:['etais','habitais'],
    ok:"✓ feedback OK de la fiche",
    err:"✗ feedback ERR de la fiche" },
  { id:'a2', inputs:['a2-1'], answers:['regardaient'],
    ok:"…", err:"…" }
]
```
- `inputs` = la liste des `id` d'`<input>` de l'item, dans l'ordre.
- `answers` = les `REPONSES`, **normalisées** (voir « NORMALISATION »), dans le même ordre.

### `{{FEEDBACKS_B}}` et `{{FEEDBACKS_D}}` — objet indexé par id d'item

```js
{
  b1: { ok:"✓ feedback OK", err:"✗ feedback ERR" },
  b2: { ok:"…", err:"…" }
}
```

### `{{CHECKS_E}}` — tableau d'objets

```js
[
  { id:'e1',
    keys:[['etais'],['habitais','vivais']],
    correct:"Quand j'étais petit, j'habitais dans un petit village.",
    hint:"indice HINT de la fiche" }
]
```
- `keys` : un sous-tableau par groupe `(…)` de la ligne `CLES` ; à l'intérieur, les variantes
  séparées par `|`. Toutes les clés sont **normalisées**. Logique : ET entre groupes, OU dans un groupe.
- `correct` : le champ `MODELE` tel quel (accents conservés — il est affiché, pas comparé).
- `hint` : le champ `HINT` tel quel.

---

## NORMALISATION (réponses des exercices A, C et clés de E)

Le moteur compare des chaînes normalisées. Normalise **answers** (A/C) et **keys** (E) ainsi :

1. tout en minuscules ;
2. retire les accents/diacritiques : é è ê ë → e · à â → a · ç → c · ô → o · û ù → u · î ï → i ;
3. supprime les espaces de début/fin ;
4. les apostrophes courbes deviennent droites `'`.

Exemples : `étais` → `etais` · `commençais` → `commencais` · `j'étudiais` → `j'etudiais`.

Pour A et C, chaque trou a **une seule** réponse normalisée (la comparaison est stricte ;
les accents et la casse sont déjà tolérés par la normalisation). Pour E, donne des clés courtes
et distinctives (radical reconnaissable).

---

## VÉRIFICATIONS AVANT DE RENDRE

- [ ] Plus aucun `{{` ni `}}` dans le fichier.
- [ ] CSS, fonctions JS, config Firebase, widget chat : **identiques** au template.
- [ ] Compteurs respectés : A=6, B=5, C=6, D=5, E=5 items.
- [ ] Tous les `id` cohérents : `item-a1`/`a1-1`/`fb-a1`, `item-b1`/`fb-b1`, etc.
- [ ] QCM : `onclick` du bon bouton contient bien `, true, ` (espaces compris).
- [ ] `answers` (A/C) et `keys` (E) normalisés ; nombre d'`answers` = nombre d'`inputs`.
- [ ] Prénoms/lieux conformes (rien d'interdit).
- [ ] HTML bien formé (balises fermées, guillemets équilibrés).

## SORTIE

Produis **le fichier `.html` complet**. Si tu as accès au système de fichiers, écris-le dans
`public/lessons/{{PROGRESS_ID}}.html` (où `{{PROGRESS_ID}}` = `META.PROGRESS_ID`, ex.
`lessons/a2-imparfait.html`). Sinon, affiche-le intégralement dans un seul bloc de code.

## APRÈS LA CONVERSION — CHECKLIST DE DÉPLOIEMENT (manuel)

Ces étapes sont à faire par Charles ; la conversion seule ne suffit pas à mettre la leçon en ligne :

1. **Vidéo** — si `VIDEO_YOUTUBE_ID` vaut encore `ID_VIDEO_A_INSERER`, trouver une vidéo
   (requête `RECHERCHE_SUGGEREE` de la fiche) et coller son identifiant dans l'`<iframe>`.
2. **`public/js/lessons-meta.js`** — ajouter une entrée dans `PROGRESS_ID_MAP` :
   `'lessons/{progress_id}.html': '{progress_id}',`
   ⚠️ Depuis le 2026-08-18 cette table a quitté `dashboard.html` pour ce module partagé
   (dashboard + catalogue). Ne plus toucher à dashboard.html pour ça.
3. **Firestore** — injecter le document `lessons/{id}` — **l'ID du doc doit être le slug du
   fichier** — avec `title_fr`, `title_ru`, `level`, `file_path`, `order_num`, `active: true`
   et **`category`**, via le pattern REST PowerShell du projet.
   `category` vaut obligatoirement l'une de ces valeurs : `conjugaison`, `pronoms`,
   `groupe-nominal`, `syntaxe` (ou `vocabulaire` pour une leçon `tools-*`). Elle décide de la
   famille sous laquelle la leçon apparaît dans `lecons.html` ; **si elle manque, la leçon est
   rangée dans « Syntaxe » sans le moindre avertissement**.
4. **Audit** — `.\scripts\check-lessons.ps1` : contrôle en lecture seule que l'ID vaut le slug,
   que le fichier existe, que `category` est valide et que l'entrée `PROGRESS_ID_MAP` est là.
5. **Relecture** — ouvrir la page, faire les 5 exercices, vérifier le score `/27` et la
   sauvegarde Firebase.
6. **Déploiement** — `git add` + `commit` + `push` sur `main` ; GitHub Actions déploie sur
   Firebase Hosting en ~1-2 min.
