const { onRequest } = require("firebase-functions/v2/https");
const { setGlobalOptions } = require("firebase-functions/v2");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { getAuth } = require("firebase-admin/auth");
const https = require("https");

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

  const { email, password, displayName, level } = req.body;
  if (!email || !password || !displayName || !level)
    return res.status(400).json({ error: "Champs manquants." });

  try {
    const user = await getAuth().createUser({ email, password, displayName });
    await db.collection("profiles").doc(user.uid).set({
      display_name: displayName,
      email,
      level,
      role: "student",
      teacher_uid: teacherUid,
      created_at: FieldValue.serverTimestamp()
    });
    res.json({ uid: user.uid, message: "Étudiant créé avec succès." });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Met à jour le niveau d'un étudiant
exports.updateStudentLevel = onRequest({ cors: true }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  if (!await requireTeacher(req, res)) return;

  const { uid, level } = req.body;
  if (!uid || !level) return res.status(400).json({ error: "Champs manquants." });

  try {
    await db.collection("profiles").doc(uid).update({ level });
    res.json({ message: "Niveau mis à jour." });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Envoie un devoir et un objectif à un étudiant
exports.setHomework = onRequest({ cors: true }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  if (!await requireTeacher(req, res)) return;

  const { uid, homework, objective } = req.body;
  if (!uid) return res.status(400).json({ error: "UID manquant." });

  try {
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
    res.status(500).json({ error: e.message });
  }
});

// Récupère les étudiants du professeur connecté
exports.getStudents = onRequest({ cors: true }, async (req, res) => {
  if (req.method !== "GET") return res.status(405).send("Method Not Allowed");
  const teacherUid = await requireTeacher(req, res);
  if (!teacherUid) return;

  try {
    const snap = await db.collection("profiles").where("role", "==", "student").get();
    const docs = snap.docs.filter(d => d.data().teacher_uid === teacherUid);
    const students = [];
    for (const doc of docs) {
      const data = doc.data();
      const progressSnap = await db.collection("users").doc(doc.id).collection("progress").get();
      const completed = progressSnap.size;
      const scores = [];
      progressSnap.forEach(p => { if (p.data().score != null) scores.push(p.data().score); });
      const avgScore = scores.length ? Math.round(scores.reduce((a,b)=>a+b,0)/scores.length) : null;
      students.push({
        uid: doc.id,
        display_name: data.display_name,
        email: data.email,
        level: data.level,
        homework: data.homework || "",
        objective: data.objective || "",
        homework_date: data.homework_date || null,
        lastLoginAt: data.lastLoginAt || null,
        suggested_lesson: data.suggested_lesson || null,
        daily_streak: data.daily_streak || null,
        completed,
        avgScore
      });
    }
    res.json({ students });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Supprime un compte étudiant
exports.deleteStudent = onRequest({ cors: true }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  if (!await requireTeacher(req, res)) return;

  const { uid } = req.body;
  if (!uid) return res.status(400).json({ error: "UID manquant." });

  try {
    await getAuth().deleteUser(uid);
    const historySnap = await db.collection("profiles").doc(uid).collection("homework_history").get();
    await Promise.all(historySnap.docs.map(d => d.ref.delete()));
    const sessionSnap = await db.collection("profiles").doc(uid).collection("session_log").get();
    await Promise.all(sessionSnap.docs.map(d => d.ref.delete()));
    await db.collection("profiles").doc(uid).delete();
    await db.collection("teacher_notes").doc(uid).delete();
    res.json({ message: "Compte supprimé." });
  } catch (e) {
    res.status(500).json({ error: e.message });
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
    res.status(500).json({ error: e.message });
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
    res.status(500).json({ error: e.message });
  }
});

// Crée un compte professeur (admin seulement)
exports.createTeacher = onRequest({ cors: true }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  if (!await requireAdmin(req, res)) return;

  const { email, password, displayName } = req.body;
  if (!email || !password || !displayName)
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
    res.status(500).json({ error: e.message });
  }
});

// Supprime un compte professeur (admin seulement)
exports.deleteTeacher = onRequest({ cors: true }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  if (!await requireAdmin(req, res)) return;

  const { uid } = req.body;
  if (!uid) return res.status(400).json({ error: "UID manquant." });

  try {
    await getAuth().deleteUser(uid);
    await db.collection("profiles").doc(uid).delete();
    res.json({ message: "Professeur supprimé." });
  } catch (e) {
    res.status(500).json({ error: e.message });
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

  const { messages, roleplaySystem } = req.body;
  const firstContent = (messages?.[0]?.content || '');
  const isExercise   = firstContent.startsWith('Génère un exercice');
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
  const counterSnap = await counterRef.get();
  const count = counterSnap.exists ? counterSnap.data().count : 0;

  if (count >= counterLimit) {
    const kindFr = isRoleplayUsage ? "messages de roleplay" : "messages";
    const kindRu = isRoleplayUsage ? "сообщений в роли" : "сообщений";
    return res.status(429).json({
      error: `Limite de ${counterLimit} ${kindFr} par jour atteinte. Revenez demain · Лимит ${counterLimit} ${kindRu} в день исчерпан.`
    });
  }

  await counterRef.set({ count: FieldValue.increment(1) }, { merge: true });
  const temperature  = (isCorrection || isEval) ? 0.1 : (isDebrief ? 0.2 : (isRoleplay ? 0.8 : 0.6));
  const model        = isExercise ? 'mistral-large-latest' : 'mistral-small-latest';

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
Leçons disponibles sur le site (redirige l'étudiant vers la leçon correspondante si le sujet est abordé) :
- [A2] Le Passé Composé Avancé → lessons/a2-01.html
- [A2] L'Imparfait → lessons/a2-02.html
- [A2] Le Futur Proche → lessons/a2-03.html
- [B2] Le Subjonctif Passé → lessons/b2-01.html`;
  }

  // Le mode JSON de Mistral, la ou la reponse est parsee par le client. Le
  // reste du fichier s'en remet a la consigne textuelle seule, ce qui oblige
  // les pages a rattraper les backticks au parsing.
  const payload = JSON.stringify({
    model,
    temperature,
    ...(isEval ? { response_format: { type: "json_object" } } : {}),
    messages: [
      { role: "system", content: systemContent },
      ...messages
    ]
  });

  const options = {
    hostname: "api.mistral.ai",
    path: "/v1/chat/completions",
    method: "POST",
    timeout: 25000,
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${process.env.MISTRAL_KEY}`
    }
  };

  const mistralReq = https.request(options, (mistralRes) => {
    let data = "";
    mistralRes.on("data", chunk => data += chunk);
    mistralRes.on("end", () => {
      try {
        const json = JSON.parse(data);
        const reply = json.choices?.[0]?.message?.content || "Erreur de réponse";
        const remaining = DAILY_LIMIT - count - 1;
        res.json({ reply, remaining });
      } catch {
        if (!res.headersSent) res.status(500).json({ error: "Erreur Mistral" });
      }
    });
  });

  mistralReq.on("timeout", () => {
    mistralReq.destroy();
    if (!res.headersSent) res.status(504).json({ error: "Délai dépassé · Превышено время ожидания" });
  });
  mistralReq.on("error", () => { if (!res.headersSent) res.status(500).json({ error: "Erreur réseau" }); });
  mistralReq.write(payload);
  mistralReq.end();
});

// Groq / Llama 3.3 70B — pour les tâches utilitaires structurées (génération de packs, vérification d'objectifs)
// Soulage Mistral des appels non-conversationnels
const GROQ_DAILY_LIMIT = 200;
exports.groqChat = onRequest({ cors: true }, async (req, res) => {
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

  const today = new Date().toISOString().slice(0, 10);
  const counterRef = db.collection("groq_limits").doc(`${uid}_${today}`);
  const counterSnap = await counterRef.get();
  const count = counterSnap.exists ? counterSnap.data().count : 0;
  if (count >= GROQ_DAILY_LIMIT) {
    return res.status(429).json({ error: `Limite quotidienne Groq atteinte (${GROQ_DAILY_LIMIT}).` });
  }
  await counterRef.set({ count: FieldValue.increment(1) }, { merge: true });

  const { messages, systemPrompt } = req.body;
  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: "messages manquant" });
  }

  const finalMessages = systemPrompt
    ? [{ role: "system", content: systemPrompt }, ...messages]
    : messages;

  const payload = JSON.stringify({
    model: "llama-3.3-70b-versatile",
    temperature: 0.2,
    messages: finalMessages,
    response_format: { type: "json_object" }
  });

  const options = {
    hostname: "api.groq.com",
    path: "/openai/v1/chat/completions",
    method: "POST",
    timeout: 25000,
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${process.env.GROQ_KEY}`
    }
  };

  const groqReq = https.request(options, (groqRes) => {
    let data = "";
    groqRes.on("data", chunk => data += chunk);
    groqRes.on("end", () => {
      try {
        const json = JSON.parse(data);
        const reply = json.choices?.[0]?.message?.content || "";
        res.json({ reply });
      } catch {
        if (!res.headersSent) res.status(500).json({ error: "Erreur Groq" });
      }
    });
  });
  groqReq.on("timeout", () => { groqReq.destroy(); if (!res.headersSent) res.status(504).json({ error: "Timeout Groq" }); });
  groqReq.on("error", () => { if (!res.headersSent) res.status(500).json({ error: "Erreur réseau Groq" }); });
  groqReq.write(payload);
  groqReq.end();
});

// Chat privé — Mistral Large, outil personnel (interface HTML locale)
exports.chatPrive = onRequest(async (req, res) => {
  // CORS explicite : autorise les pages locales (file://, origine "null")
  res.set("Access-Control-Allow-Origin", "*");
  res.set("Access-Control-Allow-Headers", "Content-Type");
  res.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  if (req.method === "OPTIONS") return res.status(204).send("");

  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");

  if (req.body?.secret !== process.env.CHAT_SECRET) {
    return res.status(401).json({ error: "Non autorisé" });
  }

  const { messages } = req.body;
  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: "messages manquant" });
  }

  // mistral-large-latest gère nativement le texte et les images
  // (capabilities.vision = true). Pixtral a été retiré du catalogue Mistral :
  // plus aucun identifiant "pixtral-*" n'existe, d'où l'absence de branche.
  const payload = JSON.stringify({
    model: "mistral-large-latest",
    temperature: 0.7,
    messages
  });

  const options = {
    hostname: "api.mistral.ai",
    path: "/v1/chat/completions",
    method: "POST",
    timeout: 50000,
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${process.env.MISTRAL_KEY}`
    }
  };

  const mistralReq = https.request(options, (mistralRes) => {
    let data = "";
    mistralRes.on("data", chunk => data += chunk);
    mistralRes.on("end", () => {
      try {
        const json = JSON.parse(data);
        const reply = json.choices?.[0]?.message?.content || "Erreur de réponse";
        res.json({ reply });
      } catch {
        if (!res.headersSent) res.status(500).json({ error: "Erreur Mistral" });
      }
    });
  });

  mistralReq.on("timeout", () => {
    mistralReq.destroy();
    if (!res.headersSent) res.status(504).json({ error: "Délai dépassé" });
  });
  mistralReq.on("error", () => { if (!res.headersSent) res.status(500).json({ error: "Erreur réseau" }); });
  mistralReq.write(payload);
  mistralReq.end();
});
