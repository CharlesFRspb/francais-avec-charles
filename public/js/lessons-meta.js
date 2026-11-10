/* ============================================================
   Métadonnées des leçons — source unique partagée par
   dashboard.html et lecons.html.

   Avant, PROGRESS_ID_MAP vivait en dur dans dashboard.html ; toute
   nouvelle leçon devait être déclarée deux fois dès qu'une seconde
   page lisait la progression. Une seule déclaration désormais.
   ============================================================ */

export const LEVEL_ORDER = ['A1', 'A2', 'B1', 'B2', 'C1'];

export const LEVELS_META = {
  A1: { name: 'Débutant',    ru: 'Начальный' },
  A2: { name: 'Élémentaire', ru: 'Элементарный' },
  B1: { name: 'Intermédiaire', ru: 'Средний' },
  B2: { name: 'Avancé',      ru: 'Продвинутый' },
  C1: { name: 'Autonome',    ru: 'Свободное владение' },
};

/* Les quatre familles du champ `category` (Firestore, collection `lessons`).
   `vocabulaire` existe aussi mais ne concerne que les leçons `tools-*`, qui
   sont filtrées hors du parcours principal — elle n'apparaît donc pas ici. */
export const CATEGORIES = {
  'conjugaison':   { fr: 'Conjugaison',    ru: 'Спряжение' },
  'pronoms':       { fr: 'Pronoms',        ru: 'Местоимения' },
  'groupe-nominal':{ fr: 'Groupe nominal', ru: 'Именная группа' },
  'syntaxe':       { fr: 'Syntaxe',        ru: 'Синтаксис' },
};

export const CATEGORY_ORDER = ['conjugaison', 'pronoms', 'groupe-nominal', 'syntaxe'];

/* Libellés bilingues de l'interface. Le site affiche systématiquement
   « français · русский » ; les regrouper ici evite qu'une page en oublie un. */
export const UI = {
  tous:       { fr: 'Tous',       ru: 'Все' },
  toutes:     { fr: 'Toutes',     ru: 'Все' },
  niveau:     { fr: 'Niveau',     ru: 'Уровень' },
  notion:     { fr: 'Notion',     ru: 'Тема' },
  recherche:  { fr: 'Recherche',  ru: 'Поиск' },
  nouveau:    { fr: 'Nouveau',    ru: 'Новый' },
  verrouille: { fr: 'Verrouillé', ru: 'Закрыто' },
};

/* La progression est classée par identifiant pédagogique, pas par ID de
   document : `users/{uid}/progress/{progress_id}`. Le lien se fait sur
   file_path, seul champ stable quand un doc Firestore est renommé. */
export const PROGRESS_ID_MAP = {
  'lessons/a1-articles-definis-indefinis.html': 'a1-articles-definis-indefinis',
  'lessons/a1-01.html': 'a1-present',
  'lessons/a1-cod-coi-bases.html': 'a1-cod-coi-bases',
  'lessons/a1-groupe-nominal.html': 'a1-groupe-nominal',
  'lessons/a1-imperatif-present.html': 'a1-imperatif-present',
  'lessons/a1-verbes-pronominaux.html': 'a1-verbes-pronominaux',
  'lessons/a2-01.html': 'a2-pc-avance',
  'lessons/a2-02.html': 'a2-imparfait',
  'lessons/a2-03.html': 'a2-futur-proche',
  'lessons/a2-futur-simple.html': 'a2-futur-simple',
  'lessons/a2-pronom-y.html': 'a2-pronom-y',
  'lessons/a2-pronoms-toniques.html': 'a2-pronoms-toniques',
  'lessons/a2-superlatif.html': 'a2-superlatif',
  'lessons/b1-01.html': 'b1-passe-simple',
  'lessons/b1-02.html': 'b1-accord-adjectifs',
  'lessons/b1-03.html': 'b1-transitifs-intransitifs',
  'lessons/b1-concordance-des-temps.html': 'b1-concordance-des-temps',
  'lessons/b1-conditionnel-present.html': 'b1-conditionnel-present',
  'lessons/b1-discours-indirect-present.html': 'b1-discours-indirect-present',
  'lessons/b1-plus-que-parfait.html': 'b1-plus-que-parfait',
  'lessons/b1-pronoms-relatifs-simples.html': 'b1-pronoms-relatifs-simples',
  'lessons/b1-subjonctif.html': 'b1-subjonctif',
  'lessons/b2-01.html': 'b2-subjonctif-passe',
  'lessons/b2-02.html': 'b2-futur-anterieur',
  'lessons/b2-articles.html': 'b2-articles',
  'lessons/b2-conditionnel-passe.html': 'b2-conditionnel-passe',
  'lessons/b2-pronoms-relatifs-composes.html': 'b2-pronoms-relatifs-composes',
  'lessons/b2-voix-passive.html': 'b2-voix-passive',
  'lessons/b2-accord-participe-passe-complexe.html': 'b2-accord-participe-passe-complexe',
  'lessons/c1-discours-rapporte-modalisation.html': 'c1-discours-rapporte-modalisation',
  'lessons/c1-inversion-stylistique.html': 'c1-inversion-stylistique',
  'lessons/c1-phrase-complexe.html': 'c1-phrase-complexe',
  'lessons/c1-subjonctif-imparfait-pqp.html': 'c1-subjonctif-imparfait-pqp',
  'lessons/c1-passe-simple-imparfait-narratif.html': 'c1-passe-simple-imparfait-narratif',
  'lessons/c1-typologie-propositions.html': 'c1-typologie-propositions',
  'lessons/tools-vocabulaire-parisien.html': 'tools-vocab-parisien',
  'lessons/tools-vocabulaire-travail.html': 'b1-vocab-travail',
};

export function getProgressId(lesson) {
  return PROGRESS_ID_MAP[lesson.file_path] || lesson.id;
}

/* Les leçons `tools-*` vivent dans la Boîte à outils, pas dans le parcours. */
export function isParcoursLesson(lesson) {
  return !lesson.file_path?.includes('/tools-');
}

/* Charge la collection `lessons`, filtrée et triée comme le parcours l'attend. */
export async function loadLessons(getDocs, collection, db) {
  const snap = await getDocs(collection(db, 'lessons'));
  const out = [];
  snap.forEach(d => {
    const data = { id: d.id, ...d.data() };
    if (isParcoursLesson(data)) out.push(data);
  });
  out.sort((a, b) => (a.order_num ?? 99) - (b.order_num ?? 99));
  return out;
}

/* ============================================================
   Choix des cartes de reprise du dashboard.

   Fonction pure : `isStarted` est injecté (le dashboard le branche sur
   localStorage) pour que la sélection soit testable hors navigateur.
   Renvoie de 0 à 3 cartes, dans l'ordre d'affichage.
   ============================================================ */
export function pickReprise(lessons, progressMap, level, isStarted = () => false) {
  const levelIdx = LEVEL_ORDER.indexOf(level);
  const isDone = l => !!progressMap[getProgressId(l)]?.completed;
  const scoreOf = l => progressMap[getProgressId(l)]?.score;

  const ouvertes = lessons.filter(l => LEVEL_ORDER.indexOf(l.level) <= levelIdx);
  const duNiveau = ouvertes.filter(l => l.level === level);

  const cartes = [], pris = new Set();
  const prendre = (lesson, role, roleRu, note, noteRu) => {
    if (!lesson || pris.has(lesson.file_path)) return;
    pris.add(lesson.file_path);
    cartes.push({ lesson, role, roleRu, note, noteRu });
  };

  // 1. Une leçon ouverte et laissée en plan passe avant tout le reste.
  prendre(ouvertes.find(l => isStarted(l) && !isDone(l)),
          'Reprendre', 'Продолжить', 'Vous l’aviez commencée', 'Вы её начали');

  // 2. La suite du programme, au niveau courant.
  prendre(duNiveau.find(l => !isDone(l)),
          'La suite', 'Дальше', 'Prochaine leçon de votre niveau', 'Следующий урок вашего уровня');

  // 3. Ce qui mérite un second passage : le score le plus bas sous 80 %,
  //    sinon une leçon d'un niveau déjà franchi jamais ouverte.
  const faibles = ouvertes
    .filter(l => isDone(l) && (scoreOf(l) ?? 100) < 80)
    .sort((a, b) => scoreOf(a) - scoreOf(b));
  if (faibles.length) {
    prendre(faibles[0], 'À consolider', 'Повторить',
            `Score de ${scoreOf(faibles[0])} % la première fois`, `${scoreOf(faibles[0])} % с первого раза`);
  } else {
    prendre(ouvertes.find(l => LEVEL_ORDER.indexOf(l.level) < levelIdx && !isDone(l)),
            'À rattraper', 'Наверстать', 'Jamais ouverte, d’un niveau déjà acquis', 'Не открывался, уровень уже пройден');
  }
  return cartes;
}

/* ============================================================
   Modèle d'oubli.

   Écrit par js/lesson-sync.js à chaque complétion, encore lu par
   personne : ces dates se remplissent dès maintenant pour que la
   révision espacée trouve un historique le jour où elle sera branchée
   sur la troisième carte de reprise.

   Palier initial selon le score, puis doublement à chaque révision
   réussie, plafonné à 120 jours. Ce n'est pas SM-2 : quelques lignes
   captent l'essentiel de l'effet, sans table de facteurs à régler.
   Fonctions pures, testables en node comme pickReprise.
   ============================================================ */

const PALIERS = [
  { min: 90, jours: 21 },
  { min: 80, jours: 14 },
  { min: 70, jours:  7 },
  { min:  0, jours:  3 },
];

export function nextReviewAt(score, reviews = 0, from = new Date()) {
  const base = PALIERS.find(p => score >= p.min).jours;
  const d = new Date(from);
  d.setDate(d.getDate() + Math.min(base * Math.pow(2, reviews), 120));
  return d.toISOString().slice(0, 10);
}

/* Date du jour de l'élève (YYYY-MM-DD), dans SON fuseau horaire.
   toISOString() donne la date UTC : à Moscou (UTC+3), la journée
   basculait à 3 h du matin, ce qui faussait les séries et le mot du jour. */
export function localDay(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function isDue(entry, today = localDay()) {
  return !!(entry && entry.completed && entry.reviewAt && entry.reviewAt <= today);
}
