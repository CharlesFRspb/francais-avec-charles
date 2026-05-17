const { onRequest } = require("firebase-functions/v2/https");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { getAuth } = require("firebase-admin/auth");
const https = require("https");

initializeApp();
const db = getFirestore();

const DAILY_LIMIT = 20;

exports.mistralChat = onRequest({ cors: true }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");

  // Vérifie le token Firebase de l'étudiant
  const authHeader = req.headers.authorization || "";
  const token = authHeader.replace("Bearer ", "");
  let uid;
  try {
    const decoded = await getAuth().verifyIdToken(token);
    uid = decoded.uid;
  } catch {
    return res.status(401).json({ error: "Non autorisé" });
  }

  // Vérifie et incrémente le compteur journalier
  const today = new Date().toISOString().slice(0, 10);
  const counterRef = db.collection("chat_limits").doc(`${uid}_${today}`);
  const counterSnap = await counterRef.get();
  const count = counterSnap.exists ? counterSnap.data().count : 0;

  if (count >= DAILY_LIMIT) {
    return res.status(429).json({
      error: `Limite de ${DAILY_LIMIT} messages par jour atteinte. Revenez demain · Лимит ${DAILY_LIMIT} сообщений в день исчерпан.`
    });
  }

  await counterRef.set({ count: FieldValue.increment(1) }, { merge: true });

  // Appel Mistral
  const { messages } = req.body;
  const payload = JSON.stringify({
    model: "mistral-small-latest",
    messages: [
      {
        role: "system",
        content: `Tu es l'assistant pédagogique du site "Français avec Charles", créé par Charles, professeur de français natif.
Ton rôle est d'aider les russophones à apprendre le français : grammaire, conjugaison, vocabulaire, culture et civilisation françaises.
Règles strictes :
- Réponds TOUJOURS en français d'abord, puis en russe (en italique ou entre parenthèses).
- Sois clair, pédagogique, bienveillant et encourageant.
- Si l'étudiant fait une faute de français dans sa question, corrige-la gentiment avant de répondre.
- Si la question n'a rien à voir avec le français ou la culture française, décline poliment et redirige vers le sujet : "Je suis uniquement là pour t'aider avec le français ! · Я здесь только чтобы помочь тебе с французским !"
- Pose une courte question à l'étudiant à la fin de chaque réponse pour encourager la pratique.
- Ne parle jamais de politique, religion, ou tout autre sujet hors apprentissage du français.`
      },
      ...messages
    ]
  });

  const options = {
    hostname: "api.mistral.ai",
    path: "/v1/chat/completions",
    method: "POST",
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
        res.status(500).json({ error: "Erreur Mistral" });
      }
    });
  });

  mistralReq.on("error", () => res.status(500).json({ error: "Erreur réseau" }));
  mistralReq.write(payload);
  mistralReq.end();
});
