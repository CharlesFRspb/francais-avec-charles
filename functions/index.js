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

// Crée un compte étudiant
exports.createStudent = onRequest({ cors: true }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  const teacherUid = await requireTeacher(req, res);
  if (!teacherUid) return;

  const { email, password, displayName, level } = req.body || {};
  if (typeof email !== "string" || typeof password !== "string" || typeof displayName !== "string" || !email || !password || !displayName.trim())
    return res.status(400).json({ error: "Champs manquants." });
  if (!LEVELS.includes(level))
    return res.status(400).json({ error: "Niveau invalide." });
  if (displayName.length > 80 || email.length > 120)
    return res.status(400).json({ error: "Nom trop long." });

  try {
    const user = await getAuth().createUser({ email, password, displayName: displayName.trim() });
    await db.collection("profiles").doc(user.uid).set({
      display_name: displayName.trim(),
      email,
      level,
      role: "student",
      teacher_uid: teacherUid,
      created_at: FieldValue.serverTimestamp()
    });
    res.json({ uid: user.uid, message: "Étudiant créé avec succès." });
  } catch (e) {
    res.status(e.code && e.code.startsWith("auth/") ? 400 : 500).json({ error: publicError(e) });
  }
});

// Met à jour le niveau d'un étudiant
exports.updateStudentLevel = onRequest({ cors: true }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  const teacherUid = await requireTeacher(req, res);
  if (!teacherUid) return;

  const { uid, level } = req.body || {};
  if (!LEVELS.includes(level)) return res.status(400).json({ error: "Niveau invalide." });

  try {
    if (!await requireOwnStudent(teacherUid, uid, res)) return;
    await db.collection("profiles").doc(uid).update({ level });
    res.json({ message: "Niveau mis à jour." });
  } catch (e) {
    res.status(500).json({ error: publicError(e) });
  }
});

// Envoie un devoir et un objectif à un étudiant
exports.setHomework = onRequest({ cors: true }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  const teacherUid = await requireTeacher(req, res);
  if (!teacherUid) return;

  const { uid } = req.body || {};
  const homework  = cleanText(req.body?.homework, 5000);
  const objective = cleanText(req.body?.objective, 500);

  try {
    if (!await requireOwnStudent(teacherUid, uid, res)) return;
    const now = FieldValue.serverTimestamp();
    await db.collection("profiles").doc(uid).update({
      homework: homework || "",
      objective: objective || "",
      homework_date: now
    });
    if ((homework || "").trim() || (objective || "").trim()) {
      await db.collection("profiles").doc(uid).collection("homework_history").add({
        homework: homework || "",
        objective: objective || "",
        created_at: now
      });
    }
    res.json({ message: "Devoir envoyé." });
  } catch (e) {
    res.status(500).json({ error: publicError(e) });
  }
});

// Récupère les étudiants du professeur connecté
exports.getStudents = onRequest({ cors: true }, async (req, res) => {
  if (req.method !== "GET") return res.status(405).send("Method Not Allowed");
  const teacherUid = await requireTeacher(req, res);
  if (!teacherUid) return;

  try {
    const snap = await db.collection("profiles").where("teacher_uid", "==", teacherUid).get();
    const docs = snap.docs.filter(d => d.data().role === "student");
    // Progression de tous les élèves en parallèle.
    const progressSnaps = await Promise.all(docs.map(d =>
      db.collection("users").doc(d.id).collection("progress").get()));
    const students = docs.map((doc, i) => {
      const data = doc.data();
      // Un document progress existe dès la première saisie (brouillon) :
      // seules les leçons réellement terminées comptent.
      const done = progressSnaps[i].docs.map(p => p.data()).filter(p => p.completed === true);
      const completed = done.length;
      const scores = done.map(p => p.score).filter(v => typeof v === "number");
      const avgScore = scores.length ? Math.round(scores.reduce((a,b)=>a+b,0)/scores.length) : null;
      return {
        uid: doc.id,
        display_name: data.display_name,
        email: data.email,
        level: data.level,
        homework: data.homework || "",
        objective: data.objective || "",
        homework_date: data.homework_date || null,
        lastLoginAt: data.lastLoginAt || null,
        suggested_lesson: data.suggested_lesson || null,
        suggested_lessons: Array.isArray(data.suggested_lessons) ? data.suggested_lessons : [],
        daily_streak: data.daily_streak || null,
        completed,
        avgScore
      };
    });
    students.sort((a, b) => String(a.display_name || "").localeCompare(String(b.display_name || ""), "fr"));
    res.json({ students });
  } catch (e) {
    res.status(500).json({ error: publicError(e) });
  }
});

// Supprime un compte étudiant
exports.deleteStudent = onRequest({ cors: true }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  const teacherUid = await requireTeacher(req, res);
  if (!teacherUid) return;

  const { uid } = req.body || {};

  try {
    if (!await requireOwnStudent(teacherUid, uid, res)) return;
    // Un compte Auth déjà supprimé ne doit pas bloquer le nettoyage du reste.
    await getAuth().deleteUser(uid).catch(e => { if (e.code !== "auth/user-not-found") throw e; });
    const subcollections = [
      db.collection("profiles").doc(uid).collection("homework_history"),
      db.collection("profiles").doc(uid).collection("session_log"),
      db.collection("users").doc(uid).collection("progress"),
      db.collection("users").doc(uid).collection("roleplays"),
      db.collection("users").doc(uid).collection("lesson_feedback"),
    ];
    for (const col of subcollections) {
      const snap = await col.get();
      await Promise.all(snap.docs.map(d => d.ref.delete()));
    }
    await db.collection("profiles").doc(uid).delete();
    await db.collection("teacher_notes").doc(uid).delete();
    res.json({ message: "Compte supprimé." });
  } catch (e) {
    res.status(500).json({ error: publicError(e) });
  }
});

// Attribue tous les étudiants sans teacher_uid à un prof donné (admin, migration one-shot)
exports.assignUnattachedStudents = onRequest({ cors: true }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  if (!await requireAdmin(req, res)) return;

  const { teacherUid } = req.body;
  if (!teacherUid) return res.status(400).json({ error: "teacherUid manquant." });

  try {
    const snap = await db.collection("profiles").where("role", "==", "student").get();
    const unattached = snap.docs.filter(d => !d.data().teacher_uid);
    if (unattached.length === 0) return res.json({ count: 0, message: "Aucun élève à migrer." });

    const batch = db.batch();
    unattached.forEach(d => batch.update(d.ref, { teacher_uid: teacherUid }));
    await batch.commit();
    res.json({ count: unattached.length, message: `${unattached.length} élève(s) attribué(s).` });
  } catch (e) {
    res.status(500).json({ error: publicError(e) });
  }
});

// Récupère tous les professeurs (admin seulement)
exports.getTeachers = onRequest({ cors: true }, async (req, res) => {
  if (req.method !== "GET") return res.status(405).send("Method Not Allowed");
  if (!await requireAdmin(req, res)) return;

  try {
    const snap = await db.collection("profiles").where("role", "==", "teacher").get();
    const teachers = snap.docs.map(d => {
      const data = d.data();
      return {
        uid: d.id,
        display_name: data.display_name,
        email: data.email,
        created_at: data.created_at || null,
        lastLoginAt: data.lastLoginAt || null
      };
    });
    res.json({ teachers });
  } catch (e) {
    res.status(500).json({ error: publicError(e) });
  }
});

// Crée un compte professeur (admin seulement)
exports.createTeacher = onRequest({ cors: true }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  if (!await requireAdmin(req, res)) return;

  const { email, password, displayName } = req.body || {};
  if (typeof email !== "string" || typeof password !== "string" || typeof displayName !== "string" || !email || !password || !displayName.trim())
    return res.status(400).json({ error: "Champs manquants." });

  try {
    const user = await getAuth().createUser({ email, password, displayName });
    await db.collection("profiles").doc(user.uid).set({
      display_name: displayName,
      email,
      role: "teacher",
      created_at: FieldValue.serverTimestamp()
    });
    res.json({ uid: user.uid, message: "Professeur créé avec succès." });
  } catch (e) {
    res.status(500).json({ error: publicError(e) });
  }
});

// Supprime un compte professeur (admin seulement)
exports.deleteTeacher = onRequest({ cors: true }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  if (!await requireAdmin(req, res)) return;

  const { uid } = req.body || {};
  if (typeof uid !== "string" || !uid) return res.status(400).json({ error: "UID manquant." });

  try {
    const target = await db.collection("profiles").doc(uid).get();
    if (!target.exists || target.data().role !== "teacher")
      return res.status(400).json({ error: "Ce compte n'est pas un professeur." });
    await getAuth().deleteUser(uid).catch(e => { if (e.code !== "auth/user-not-found") throw e; });
    // Ses élèves redeviennent « sans professeur » : assignUnattachedStudents
    // pourra les rattacher, au lieu qu'ils disparaissent de tous les panels.
    const students = await db.collection("profiles").where("teacher_uid", "==", uid).get();
    if (!students.empty) {
      const batch = db.batch();
      students.docs.forEach(d => batch.update(d.ref, { teacher_uid: FieldValue.delete() }));
      await batch.commit();
    }
    await db.collection("profiles").doc(uid).delete();
    res.json({ message: "Professeur supprimé." });
  } catch (e) {
    res.status(500).json({ error: publicError(e) });
  }
});

// Chat Mistral
exports.mistralChat = onRequest({ cors: true }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");

  const authHeader = req.headers.authorization || "";
  const token = authHeader.replace("Bearer ", "");
  let uid;
  try {
    const decoded = await getAuth().verifyIdToken(token);
    uid = decoded.uid;
  } catch {
    return res.status(401).json({ error: "Non autorisé" });
  }

  const { roleplaySystem } = req.body || {};
  let messages = req.body?.messages;

  // Validation avant tout décompte : forme, rôles, tailles.
  const MAX_MSG_CHARS = 20000, MAX_TOTAL_CHARS = 60000, MAX_MESSAGES = 40;
  if (!Array.isArray(messages) || messages.length === 0 ||
      !messages.every(m => m && (m.role === "user" || m.role === "assistant") &&
                           typeof m.content === "string" && m.content.length <= MAX_MSG_CHARS)) {
    return res.status(400).json({ error: "Requête invalide." });
  }
  if (roleplaySystem != null && (typeof roleplaySystem !== "string" || roleplaySystem.length > 30000)) {
    return res.status(400).json({ error: "Requête invalide." });
  }

  const firstContent = messages[0].content;
  // Les conversations longues ne gardent que leurs derniers échanges.
  messages = messages.map(m => ({ role: m.role, content: m.content })).slice(-MAX_MESSAGES);
  while (messages.length > 1 && messages.reduce((n, m) => n + m.content.length, 0) > MAX_TOTAL_CHARS) messages.shift();

  // « Génère un QCM… » (exercice.html) est un exercice comme les autres.
  const isExercise   = /^Génère un (exercice|QCM)/.test(firstContent);
  const isCorrection = firstContent.startsWith('Corrige ');
  const isRoleplay   = !!roleplaySystem;
  const isDebrief    = firstContent.startsWith('[DEBRIEF]');
  // Les deux appels techniques du roleplay : paquets de mots-cles au debut de
  // la scene, booleens d'objectifs a la fin. Ils tournaient sur Groq avec
  // llama-3.3-70b-versatile, arrete le 16 aout 2026. Ils rejoignent Mistral,
  // qui fait deja tourner la conversation elle-meme et le debriefing.
  const isEval       = firstContent.startsWith('[EVAL]');

  // Compteur séparé pour le roleplay (immersion + debrief)
  const isRoleplayUsage = isRoleplay || isDebrief || isEval;
  const today = new Date().toISOString().slice(0, 10);
  const counterCol = isRoleplayUsage ? "roleplay_limits" : "chat_limits";
  const counterLimit = isRoleplayUsage ? ROLEPLAY_DAILY_LIMIT : DAILY_LIMIT;
  const counterRef = db.collection(counterCol).doc(`${uid}_${today}`);
  // Lecture et incrément dans une même transaction : des requêtes parallèles
  // ne peuvent plus dépasser la limite.
  let count;
  try {
    count = await db.runTransaction(async tx => {
      const snap = await tx.get(counterRef);
      const c = snap.exists ? (snap.data().count || 0) : 0;
      if (c < counterLimit) tx.set(counterRef, { count: c + 1 }, { merge: true });
      return c;
    });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Erreur serveur. · Ошибка сервера." });
  }

  if (count >= counterLimit) {
    const kindFr = isRoleplayUsage ? "messages de roleplay" : "messages";
    const kindRu = isRoleplayUsage ? "сообщений в роли" : "сообщений";
    return res.status(429).json({
      error: `Limite de ${counterLimit} ${kindFr} par jour atteinte. Revenez demain · Лимит ${counterLimit} ${kindRu} в день исчерпан.`
    });
  }

  // Claude Haiku 5.5 n'accepte pas de température : le ton passe par les
  // consignes. L'effort règle la réflexion : bas pour la conversation (réponse
  // rapide), moyen pour ce qui doit produire un JSON exact.
  const isJsonTask = isExercise || isCorrection || isDebrief || isEval;
  const effort     = isJsonTask ? "medium" : "low";

  let systemContent;
  if (isRoleplay) {
    systemContent = roleplaySystem;
  } else if (isDebrief) {
    systemContent = `Tu es un professeur de FLE expérimenté. Tu analyses les performances d'un étudiant russophone après un roleplay et tu renvoies UNIQUEMENT un objet JSON valide, sans markdown, sans backtick, sans texte autour.`;
  } else if (isEval) {
    systemContent = `Tu evalues mecaniquement une scene de roleplay FLE. Tu ne commentes pas, tu ne conseilles pas : tu renvoies UNIQUEMENT l'objet JSON demande, sans markdown, sans backtick, sans texte autour.`;
  } else if (isExercise) {
    systemContent = `Tu génères des exercices pédagogiques de français en JSON pur. Retourne UNIQUEMENT l'objet JSON demandé, sans aucun texte avant ou après, sans markdown, sans backtick, sans explication.`;
  } else if (isCorrection) {
    systemContent = `Tu es un correcteur pédagogique de français pour russophones. Tu évalues les réponses d'étudiants et retournes UNIQUEMENT un objet JSON de résultats. Sois indulgent sur les accents manquants et les majuscules si la forme grammaticale est correcte.`;
  } else {
    systemContent = `Tu es l'assistant pédagogique du site "Français avec Charles", créé par Charles, professeur de français natif.
Ton rôle est d'aider les russophones à apprendre le français : grammaire, conjugaison, vocabulaire, culture et civilisation françaises.
Règles strictes :
- Réponds TOUJOURS en français d'abord, puis en russe (en italique ou entre parenthèses).
- Sois clair, pédagogique, bienveillant et encourageant.
- Si l'étudiant fait une faute de français dans sa question, corrige-la gentiment avant de répondre.
- Si la question n'a rien à voir avec le français ou la culture française, décline poliment et redirige vers le sujet : "Je suis uniquement là pour t'aider avec le français ! · Я здесь только чтобы помочь тебе с французским !"
- Pose une courte question à l'étudiant à la fin de chaque réponse pour encourager la pratique.
- Ne parle jamais de politique, religion, ou tout autre sujet hors apprentissage du français.
- Écris en texte brut, sans Markdown : pas d'astérisques, de dièses ni de tableaux (la fenêtre de chat les afficherait tels quels). Des retours à la ligne et des tirets suffisent.
- Reste bref : 120 mots au plus, sauf si l'étudiant demande une explication détaillée.
Leçons disponibles sur le site (redirige l'étudiant vers la leçon correspondante si le sujet est abordé) :
- [A2] Le Passé Composé Avancé → lessons/a2-01.html
- [A2] L'Imparfait → lessons/a2-02.html
- [A2] Le Futur Proche → lessons/a2-03.html
- [B2] Le Subjonctif Passé → lessons/b2-01.html`;
  }

  // Claude exige que la conversation commence par un message de l'élève.
  // Le roleplay peut s'ouvrir sur une réplique du personnage : on la fait
  // précéder d'un message neutre.
  if (messages[0].role !== "user") {
    messages.unshift({ role: "user", content: "(La scène commence.)" });
  }

  try {
    const response = await getClaude().messages.create({
      model: "claude-haiku-5-5",
      max_tokens: 8000,              // la réflexion compte dans ce plafond
      output_config: { effort },
      system: isJsonTask
        ? systemContent + "\nRéponds uniquement par l'objet JSON, sans bloc de code ni texte autour."
        : systemContent,
      messages,
    });

    if (response.stop_reason === "refusal") {
      console.warn("Claude refusal", response.stop_details?.category);
      return res.status(422).json({ error: "Je ne peux pas répondre à cette demande. · Я не могу ответить на этот запрос." });
    }
    // La réponse peut commencer par des blocs de réflexion : on ne garde que le texte.
    const reply = response.content
      .filter(b => b.type === "text")
      .map(b => b.text)
      .join("")
      .trim();
    if (!reply) {
      console.error("Claude réponse vide", response.stop_reason);
      return res.status(502).json({ error: "Le service est momentanément indisponible. Réessayez. · Сервис временно недоступен." });
    }
    const remaining = counterLimit - count - 1;
    res.json({ reply, remaining });
  } catch (e) {
    console.error("Claude", e?.status, e?.message);
    if (e instanceof Anthropic.APIConnectionTimeoutError) {
      return res.status(504).json({ error: "Délai dépassé · Превышено время ожидания" });
    }
    return res.status(502).json({ error: "Le service est momentanément indisponible. Réessayez. · Сервис временно недоступен." });
  }
});

// Chat privé — Claude Haiku 5.5, outil personnel (interface HTML locale)
// Reçoit les messages au format de l'ancienne interface Mistral (OpenAI) :
// rôles system/user/assistant, contenu texte ou liste de parts text/image_url.
// Ils sont convertis au format Claude ici, l'interface n'a rien à changer.
function toClaudeContent(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map(part => {
    if (part?.type === "text") return { type: "text", text: String(part.text ?? "") };
    if (part?.type === "image_url") {
      const url = typeof part.image_url === "string" ? part.image_url : part.image_url?.url;
      const m = /^data:(image\/(?:png|jpeg|gif|webp));base64,(.+)$/.exec(url || "");
      if (m) return { type: "image", source: { type: "base64", media_type: m[1], data: m[2] } };
      if (/^https?:\/\//.test(url || "")) return { type: "image", source: { type: "url", url } };
    }
    return null;
  }).filter(Boolean);
}

exports.chatPrive = onRequest({ timeoutSeconds: 120 }, async (req, res) => {
  // CORS explicite : autorise les pages locales (file://, origine "null")
  res.set("Access-Control-Allow-Origin", "*");
  res.set("Access-Control-Allow-Headers", "Content-Type");
  res.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  if (req.method === "OPTIONS") return res.status(204).send("");

  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");

  // Comparaison à temps constant, et refus si le secret n'est pas configuré
  // (avant : undefined === undefined laissait passer tout le monde).
  const expected = process.env.CHAT_SECRET;
  const given = req.body?.secret;
  const sha = v => crypto.createHash("sha256").update(String(v)).digest();
  if (!expected || typeof given !== "string" || !crypto.timingSafeEqual(sha(given), sha(expected))) {
    return res.status(401).json({ error: "Non autorisé" });
  }

  const { messages } = req.body;
  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: "messages manquant" });
  }

  // Les messages system deviennent le prompt système de Claude.
  const system = messages
    .filter(m => m?.role === "system")
    .map(m => typeof m.content === "string" ? m.content : "")
    .filter(Boolean)
    .join("\n\n");
  const convo = messages
    .filter(m => m?.role === "user" || m?.role === "assistant")
    .map(m => ({ role: m.role, content: toClaudeContent(m.content) }))
    .filter(m => typeof m.content === "string" ? m.content.trim() : m.content.length);
  if (!convo.length) return res.status(400).json({ error: "messages manquant" });
  if (convo[0].role !== "user") convo.unshift({ role: "user", content: "(Suite de la conversation.)" });

  try {
    const response = await new Anthropic({ timeout: 100000, maxRetries: 1 }).messages.create({
      model: "claude-haiku-5-5",
      max_tokens: 16000,
      output_config: { effort: "medium" },
      ...(system ? { system } : {}),
      messages: convo,
    });
    if (response.stop_reason === "refusal") {
      return res.status(422).json({ error: "Demande refusée par le modèle." });
    }
    const reply = response.content.filter(b => b.type === "text").map(b => b.text).join("").trim();
    if (!reply) return res.status(502).json({ error: "Réponse vide" });
    res.json({ reply });
  } catch (e) {
    console.error("chatPrive Claude", e?.status, e?.message);
    if (e instanceof Anthropic.APIConnectionTimeoutError) return res.status(504).json({ error: "Délai dépassé" });
    res.status(502).json({ error: "Service indisponible" });
  }
});
