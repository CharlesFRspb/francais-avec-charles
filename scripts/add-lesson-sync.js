#!/usr/bin/env node
/* ============================================================
   Migration des leçons vers js/lesson-sync.js.

   Chaque leçon portait sa propre copie de window.saveProgressToFirebase,
   qui n'écrivait qu'à la complétion. Ce script remplace ces 36 copies par
   un appel à initLessonSync(), qui centralise la complétion ET synchronise
   la progression en cours.

   Écrit en node et non en PowerShell : les leçons sont pleines
   d'apostrophes typographiques et de cyrillique, et PS 5.1 relit un
   fichier UTF-8 sans BOM en ANSI. Node lit et écrit en UTF-8 sans
   discuter, et sans jamais poser de BOM.

   Simulation par défaut, --apply pour écrire. Idempotent : une leçon déjà
   migrée est signalée et laissée telle quelle.
   ============================================================ */

const fs = require('fs');
const path = require('path');

const APPLY = process.argv.includes('--apply');
const ROOT = path.resolve(__dirname, '..', 'public');   // racine du site publié
const LESSONS = path.join(ROOT, 'lessons');
const MARQUEUR = 'window.saveProgressToFirebase = async function(scorePct)';

/* Fin d'un bloc d'accolades, en ignorant chaînes, gabarits et commentaires.
   Une recherche de "};" en début de ligne ne suffit pas : douze leçons sur
   trente-six ferment la fonction avec une indentation. */
function finDeBloc(src, iOuvrante) {
  let profondeur = 0;
  let quote = null;
  for (let i = iOuvrante; i < src.length; i++) {
    const c = src[i];
    const precedent = src[i - 1];
    if (quote) {
      if (c === quote && precedent !== '\\') quote = null;
      continue;
    }
    if (c === '/' && src[i + 1] === '/') { i = src.indexOf('\n', i); if (i < 0) return -1; continue; }
    if (c === '/' && src[i + 1] === '*') { const f = src.indexOf('*/', i); if (f < 0) return -1; i = f + 1; continue; }
    if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
    if (c === '{') profondeur++;
    else if (c === '}') { profondeur--; if (profondeur === 0) return i; }
  }
  return -1;
}

/* La table file_path -> progress_id, relue depuis la source unique. */
function chargerMap() {
  const src = fs.readFileSync(path.join(ROOT, 'js', 'lessons-meta.js'), 'utf8');
  const bloc = /export const PROGRESS_ID_MAP = \{([\s\S]*?)\n\};/.exec(src);
  const map = {};
  if (!bloc) return map;
  for (const m of bloc[1].matchAll(/'([^']+)':\s*'([^']+)'/g)) map[m[1]] = m[2];
  return map;
}

const progressIdMap = chargerMap();
const fichiers = fs.readdirSync(LESSONS).filter(f => f.endsWith('.html')).sort();

let migres = 0, deja = 0;
const atypiques = [];

console.log(`\nMigration de ${fichiers.length} lecons vers lesson-sync${APPLY ? '' : '  (SIMULATION — relancer avec --apply pour ecrire)'}\n`);

for (const fichier of fichiers) {
  const chemin = path.join(LESSONS, fichier);
  let src = fs.readFileSync(chemin, 'utf8');
  const etiquette = fichier.replace('.html', '');

  // Les lecons sont en CRLF : inserer du LF laisserait un fichier a fins de
  // ligne melangees, que git signalerait a chaque passage.
  const EOL = src.includes('\r\n') ? '\r\n' : '\n';
  const nl = texte => texte.split('\n').join(EOL);

  if (src.includes('initLessonSync')) { console.log(`  DEJA FAIT  ${etiquette}`); deja++; continue; }

  const iDebut = src.indexOf(MARQUEUR);
  if (iDebut < 0) { atypiques.push([etiquette, 'saveProgressToFirebase introuvable']); continue; }

  const iOuvrante = src.indexOf('{', iDebut);
  const iFin = finDeBloc(src, iOuvrante);
  if (iFin < 0) { atypiques.push([etiquette, 'accolades non appariees']); continue; }

  // Le point-virgule qui suit la fonction fait partie de l'instruction.
  let iApres = iFin + 1;
  if (src[iApres] === ';') iApres++;

  const bloc = src.slice(iDebut, iApres);
  // Cinq lecons sur trente-six ecrivent ce chemin en guillemets doubles.
  const idTrouve = /["']progress["'],\s*["']([^"']+)["']/.exec(bloc);
  if (!idTrouve) { atypiques.push([etiquette, 'progress_id absent du bloc']); continue; }
  const progressId = idTrouve[1];

  // Recoupement avec la source unique : un ecart ici veut dire qu'une
  // progression serait ecrite sous un identifiant que le dashboard ne lit pas.
  const attendu = progressIdMap['lessons/' + fichier];
  if (attendu && attendu !== progressId) {
    atypiques.push([etiquette, `progress_id "${progressId}" != PROGRESS_ID_MAP "${attendu}"`]);
    continue;
  }
  if (!attendu) { atypiques.push([etiquette, 'absent de PROGRESS_ID_MAP']); continue; }

  // total : la valeur litterale, relue maintenant plutot que resolue au
  // navigateur — RECAP_TOTAL est un const de script classique, sa visibilite
  // depuis un module ne merite pas qu'on parie dessus.
  const recap = /const RECAP_TOTAL\s*=\s*(\d+)/.exec(src);
  const total = recap ? `, total: ${recap[1]}` : '';

  // Indentation et style de guillemets varient d'une lecon a l'autre : on
  // les releve pour que l'insertion se fonde dans le fichier d'accueil.
  const point = /^([ \t]*)const\s+db\s*=\s*getFirestore\(app\);/m.exec(src);
  if (!point) { atypiques.push([etiquette, 'const db = getFirestore(app) introuvable']); continue; }

  const importFirestore = /^([ \t]*)import \{[^}]*\} from (["'])https:\/\/www\.gstatic\.com\/firebasejs\/10\.12\.0\/firebase-firestore\.js\2;/m.exec(src);
  if (!importFirestore) { atypiques.push([etiquette, 'import firebase-firestore introuvable']); continue; }

  const margeImport = importFirestore[1];
  const q = importFirestore[2];
  const marge = point[1];

  // 1. l'ancienne copie s'en va — y compris l'indentation qui la precedait
  //    sur sa ligne, sinon il reste une ligne d'espaces derriere elle.
  const avant = src.slice(0, iDebut).replace(/[ \t]*$/, '').replace(/(\r?\n)+$/, EOL);
  const apres = src.slice(iApres).replace(/^(\r?\n)+/, EOL);
  src = avant + apres;

  // 2. l'import du module partage
  src = src.replace(importFirestore[0],
    importFirestore[0] + nl(`\n${margeImport}import { initLessonSync } from ${q}../js/lesson-sync.js${q};`));

  // 3. l'appel, juste apres l'initialisation de Firestore
  src = src.replace(point[0],
    point[0] + nl(
      `\n\n` +
      `${marge}// Progression : brouillon synchronise entre appareils + ecriture de\n` +
      `${marge}// completion. Tout est dans js/lesson-sync.js, y compris la fonction\n` +
      `${marge}// globale saveProgressToFirebase que cette lecon appelle a la fin.\n` +
      `${marge}initLessonSync({ auth, db, progressId: ${q}${progressId}${q}${total} });`));

  if (APPLY) fs.writeFileSync(chemin, src, 'utf8');
  console.log(`  OK         ${etiquette}${total ? '' : '   (sans RECAP_TOTAL)'}`);
  migres++;
}

console.log(`\n${migres} migree(s), ${deja} deja faite(s), ${atypiques.length} atypique(s)`);
if (atypiques.length) {
  console.log('\nLaissees telles quelles — a reprendre a la main :');
  for (const [f, raison] of atypiques) console.log(`  ! ${f} : ${raison}`);
}
if (!APPLY && migres) console.log('\nRien n\'a ete ecrit. Relancer avec --apply.');
console.log('');
