/**
 * Fonctions d'IA (Claude Haiku 5.5) : assistant du site et chat privé.
 */
const { CORS, onRequest, db, getAuth, crypto, Anthropic, getClaude, DAILY_LIMIT, ROLEPLAY_DAILY_LIMIT } = require("./common");

// Chat Mistral
exports.mistralChat = onRequest({ cors: CORS }, async (req, res) => {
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
- Vouvoie toujours l'étudiant (en russe : вы), comme le reste du site.
- Sois clair, pédagogique, bienveillant et encourageant.
- Si l'étudiant fait une faute de français dans sa question, corrige-la gentiment avant de répondre.
- Si la question n'a rien à voir avec le français ou la culture française, décline poliment et redirige vers le sujet : "Je suis uniquement là pour vous aider avec le français ! · Я здесь только для того, чтобы помогать вам с французским!"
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
