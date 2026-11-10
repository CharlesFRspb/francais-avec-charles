/**
 * Fonctions du professeur : comptes élèves, niveau, devoirs, liste, suppression.
 */
const { CORS, MIN_PASSWORD, onRequest, db, FieldValue, getAuth, LEVELS, cleanText, publicError, requireTeacher, requireOwnStudent } = require("./common");

// Crée un compte étudiant
exports.createStudent = onRequest({ cors: CORS }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  const teacherUid = await requireTeacher(req, res);
  if (!teacherUid) return;

  const { email, password, displayName, level } = req.body || {};
  if (typeof email !== "string" || typeof password !== "string" || typeof displayName !== "string" || !email || !password || !displayName.trim())
    return res.status(400).json({ error: "Champs manquants." });
  if (!LEVELS.includes(level))
    return res.status(400).json({ error: "Niveau invalide." });
  if (password.length < MIN_PASSWORD)
    return res.status(400).json({ error: `Mot de passe trop court (${MIN_PASSWORD} caractères minimum). · Пароль слишком короткий.` });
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
exports.updateStudentLevel = onRequest({ cors: CORS }, async (req, res) => {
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
exports.setHomework = onRequest({ cors: CORS }, async (req, res) => {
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
exports.getStudents = onRequest({ cors: CORS }, async (req, res) => {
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
exports.deleteStudent = onRequest({ cors: CORS }, async (req, res) => {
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
