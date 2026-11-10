/**
 * Fonctions de l'administrateur : professeurs et rattachement des élèves.
 */
const { CORS, MIN_PASSWORD, onRequest, db, FieldValue, getAuth, publicError, requireAdmin } = require("./common");

// Attribue tous les étudiants sans teacher_uid à un prof donné (admin, migration one-shot)
exports.assignUnattachedStudents = onRequest({ cors: CORS }, async (req, res) => {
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
exports.getTeachers = onRequest({ cors: CORS }, async (req, res) => {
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
exports.createTeacher = onRequest({ cors: CORS }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");
  if (!await requireAdmin(req, res)) return;

  const { email, password, displayName } = req.body || {};
  if (typeof email !== "string" || typeof password !== "string" || typeof displayName !== "string" || !email || !password || !displayName.trim())
    return res.status(400).json({ error: "Champs manquants." });
  if (password.length < MIN_PASSWORD)
    return res.status(400).json({ error: `Mot de passe trop court (${MIN_PASSWORD} caractères minimum). · Пароль слишком короткий.` });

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
exports.deleteTeacher = onRequest({ cors: CORS }, async (req, res) => {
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
