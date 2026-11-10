/**
 * Outils communs aux Cloud Functions : initialisation, accès Firestore,
 * vérification des rôles, validation, messages d'erreur, client Claude.
 */
const { onRequest } = require("firebase-functions/v2/https");
const { setGlobalOptions } = require("firebase-functions/v2");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { getAuth } = require("firebase-admin/auth");
const crypto = require("crypto");
const Anthropic = require("@anthropic-ai/sdk").default;

// Client Claude créé à la première utilisation : la clé (ANTHROPIC_API_KEY,
// dans functions/.env) n'est lue qu'à l'exécution, pas au déploiement.
let _claude = null;
function getClaude() {
  if (!_claude) _claude = new Anthropic({ timeout: 25000, maxRetries: 1 });
  return _claude;
}

// Région européenne (Belgique) pour latence minimale depuis la Russie
setGlobalOptions({ region: "europe-west1" });

initializeApp();
const db = getFirestore();

const DAILY_LIMIT = 50;
const ROLEPLAY_DAILY_LIMIT = 80; // ~5 scénarios complets/jour (≈15 msg + 1 debrief)

// Vérifie que l'appelant est un professeur
async function requireTeacher(req, res) {
  const token = (req.headers.authorization || "").replace("Bearer ", "");
  try {
    const decoded = await getAuth().verifyIdToken(token);
    const snap = await db.collection("profiles").doc(decoded.uid).get();
    if (!snap.exists || snap.data().role !== "teacher") {
      res.status(403).json({ error: "Accès réservé aux professeurs." });
      return null;
    }
    return decoded.uid;
  } catch {
    res.status(401).json({ error: "Non autorisé." });
    return null;
  }
}

// Niveaux acceptés : ceux que connaissent le tableau de bord et les leçons.
const LEVELS = ["A1", "A2", "B1", "B2", "C1"];

// Texte borné, ou chaîne vide.
function cleanText(v, max) {
  return typeof v === "string" ? v.slice(0, max) : "";
}

// Message renvoyé au client : jamais le détail interne de Firebase, sauf les
// cas utiles à l'utilisateur.
function publicError(e) {
  console.error(e);
  const known = {
    "auth/email-already-exists": "Ce nom est déjà utilisé par un autre compte. · Это имя уже занято.",
    "auth/invalid-email": "Nom invalide pour un identifiant (lettres latines sans accents). · Недопустимое имя.",
    "auth/invalid-password": "Mot de passe trop court (6 caractères minimum). · Пароль слишком короткий.",
  };
  return known[e && e.code] || "Une erreur est survenue. Réessayez. · Произошла ошибка. Попробуйте ещё раз.";
}

// Vérifie que uid désigne bien un élève de ce professeur. Répond 403 sinon.
async function requireOwnStudent(teacherUid, uid, res) {
  if (typeof uid !== "string" || !uid) {
    res.status(400).json({ error: "UID manquant." });
    return null;
  }
  const snap = await db.collection("profiles").doc(uid).get();
  if (!snap.exists || snap.data().role !== "student" || snap.data().teacher_uid !== teacherUid) {
    res.status(403).json({ error: "Cet élève n'est pas rattaché à votre compte." });
    return null;
  }
  return snap;
}

// Vérifie que l'appelant est un admin
async function requireAdmin(req, res) {
  const token = (req.headers.authorization || "").replace("Bearer ", "");
  try {
    const decoded = await getAuth().verifyIdToken(token);
    const snap = await db.collection("profiles").doc(decoded.uid).get();
    if (!snap.exists || snap.data().role !== "admin") {
      res.status(403).json({ error: "Accès réservé aux administrateurs." });
      return null;
    }
    return decoded.uid;
  } catch {
    res.status(401).json({ error: "Non autorisé." });
    return null;
  }
}

// Origines autorisées à appeler les fonctions depuis un navigateur : le site,
// ses domaines Firebase et les aperçus de PR (francais-avec-charles--xxx.web.app).
const CORS = [
  "https://francaisaveccharles.pro",
  "https://www.francaisaveccharles.pro",
  /^https:\/\/francais-avec-charles(--[a-z0-9-]+)?\.(web\.app|firebaseapp\.com)$/,
];

// Longueur minimale des mots de passe créés par le prof ou l'admin.
const MIN_PASSWORD = 8;

module.exports = {
  CORS,
  MIN_PASSWORD,
  onRequest,
  db,
  FieldValue,
  getAuth,
  crypto,
  Anthropic,
  getClaude,
  DAILY_LIMIT,
  ROLEPLAY_DAILY_LIMIT,
  LEVELS,
  cleanText,
  publicError,
  requireTeacher,
  requireAdmin,
  requireOwnStudent,
};
