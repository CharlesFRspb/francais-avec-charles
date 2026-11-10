/**
 * Fonctions d'IA (Claude Haiku 5.5) : assistant du site et chat privé.
 */
const { CORS, onRequest, db, FieldValue, getAuth, crypto, Anthropic, getClaude, DAILY_LIMIT, ROLEPLAY_DAILY_LIMIT, LEVELS } = require("./common");

// ---- Consignes et messages partagés ----
const JSON_SYSTEM = "Réponds uniquement par l'objet JSON, sans bloc de code ni texte autour.";
const UNAVAILABLE = "Le service est momentanément indisponible. Réessayez. · Сервис временно недоступен.";
const REFUSED = "Je ne peux pas répondre à cette demande. · Я не могу ответить на этот запрос.";

const CHAT_SYSTEM = `Tu es l'assistant pédagogique du site "Français avec Charles", créé par Charles, professeur de français natif.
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

const WOTD_PROMPT = `Génère un mot ou une expression française utile à apprendre aujourd'hui, pour des russophones. Réponds avec exactement ces champs : {"word":"...","type":"mot" ou "expression" ou "locution","level":"A1" ou "A2" ou "B1" ou "B2" ou "C1","definition_fr":"définition courte en français (1 phrase)","example_fr":"une phrase exemple naturelle en français","translation_ru":"traduction en russe du mot/expression","example_ru":"la phrase exemple traduite en russe"}. Préfère le vocabulaire quotidien et les expressions typiquement françaises.`;

function dailyExoPrompt(level) {
  return `Génère un mini-exercice quotidien de 3 questions QCM de français pour le niveau ${level}, destiné à des russophones. Format exact : {"theme":"sujet en 2-3 mots","questions":[{"q":"question en français","choices":["option A","option B","option C","option D"],"answer":0},{"q":"...","choices":[...],"answer":1},{"q":"...","choices":[...],"answer":2}]} où answer est l'index 0-3 de la bonne réponse. Varie les thèmes (conjugaison, vocabulaire, grammaire, culture française). Adapte la difficulté au niveau ${level}.`;
}

// La réponse peut commencer par des blocs de réflexion : on ne garde que le texte.
function textOf(response) {
  return response.content.filter(b => b.type === "text").map(b => b.text).join("").trim();
}

// Assistant IA du site (le nom « mistralChat » est conservé : c'est l'URL appelée par les pages)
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

  const body = req.body || {};
  const { roleplaySystem } = body;
  let messages = body.messages;
  const level = LEVELS.includes(body.level) ? body.level : "A2";

  // ---- Mode de la demande ----
  // Les pages envoient désormais un champ `mode`. Sans lui (copies du chat
  // dans les leçons), on retombe sur l'ancienne détection par préfixe.
  const MODES = ["chat", "tool", "json", "exercise", "roleplay", "debrief", "eval", "wotd", "daily_exo"];
  let mode = MODES.includes(body.mode) ? body.mode : null;

  // ---- Mot du jour et exercice du jour : partagés, hors quota ----
  // Un seul contenu par jour (et par niveau pour l'exercice), généré par le
  // premier élève qui le demande puis servi à tous. Les consignes vivent
  // ici : un élève ne peut pas imposer le contenu affiché aux autres.
  if (mode === "wotd" || mode === "daily_exo") {
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Moscow" }).format(new Date());
    const ref = db.collection("daily").doc(mode === "wotd" ? `wotd_${day}` : `exo_${day}_${level}`);
    try {
      const snap = await ref.get();
      if (snap.exists && typeof snap.data().reply === "string") {
        return res.json({ reply: snap.data().reply, shared: true });
      }
      let prompt = mode === "wotd" ? WOTD_PROMPT : dailyExoPrompt(level);
      // Sans contrainte, le modèle retombe sur le même mot d'un jour à l'autre :
      // on lui donne la date et les mots déjà proposés, à ne pas répéter.
      if (mode === "wotd") {
        // Tri seul (index automatique), filtrage en mémoire : pas d'index composite à créer.
        const recent = await db.collection("daily").orderBy("created_at", "desc").limit(120).get()
          .then(q => q.docs.filter(d => d.id.startsWith("wotd_")).slice(0, 30)
            .map(d => { try { return JSON.parse(d.data().reply).word; } catch { return null; } }).filter(Boolean))
          .catch(e => { console.error("mots récents", e.message); return []; });
        prompt += ` Nous sommes le ${day}.` + (recent.length
          ? ` N'utilise aucun de ces mots déjà proposés : ${recent.map(w => `« ${w} »`).join(", ")}.`
          : "");
      }
      const response = await getClaude().messages.create({
        model: "claude-haiku-5-5",
        max_tokens: 4000,
        output_config: { effort: "low" },
        system: JSON_SYSTEM,
        messages: [{ role: "user", content: prompt }],
      });
      const reply = textOf(response);
      try { JSON.parse(reply); } catch {
        console.error("daily JSON invalide", mode);
        return res.status(502).json({ error: UNAVAILABLE });
      }
      await ref.set({ reply, kind: mode, created_at: FieldValue.serverTimestamp() });
      return res.json({ reply, shared: true });
    } catch (e) {
      console.error("daily", mode, e?.status, e?.message);
      return res.status(502).json({ error: UNAVAILABLE });
    }
  }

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
  if (!mode) {
    if (roleplaySystem) mode = "roleplay";
    else if (firstContent.startsWith("[DEBRIEF]")) mode = "debrief";
    else if (firstContent.startsWith("[EVAL]")) mode = "eval";
    else if (/^Génère un (exercice|QCM)/.test(firstContent)) mode = "exercise";
    else if (firstContent.startsWith("Corrige ")) mode = "json";
    else mode = "chat";
  }
  if (mode === "roleplay" && !roleplaySystem) mode = "chat";

  // Les conversations longues ne gardent que leurs derniers échanges.
  messages = messages.map(m => ({ role: m.role, content: m.content })).slice(-MAX_MESSAGES);
  while (messages.length > 1 && messages.reduce((n, m) => n + m.content.length, 0) > MAX_TOTAL_CHARS) messages.shift();

  // Compteur séparé pour le roleplay (immersion + débriefing + évaluation)
  const isRoleplayUsage = mode === "roleplay" || mode === "debrief" || mode === "eval";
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
  const remaining = counterLimit - count - 1;

  // Claude Haiku 5.5 n'accepte pas de température : le ton passe par les
  // consignes. L'effort règle la réflexion : bas pour la conversation (réponse
  // rapide), moyen pour ce qui doit produire un JSON exact.
  const isJsonTask = !["chat", "roleplay", "tool"].includes(mode);
  const effort     = isJsonTask ? "medium" : "low";
  const SYSTEMS = {
    roleplay: roleplaySystem,
    debrief: `Tu es un professeur de FLE expérimenté. Tu analyses les performances d'un étudiant russophone après un roleplay et tu renvoies UNIQUEMENT un objet JSON valide, sans markdown, sans backtick, sans texte autour.`,
    eval: `Tu evalues mecaniquement une scene de roleplay FLE. Tu ne commentes pas, tu ne conseilles pas : tu renvoies UNIQUEMENT l'objet JSON demande, sans markdown, sans backtick, sans texte autour.`,
    exercise: `Tu génères des exercices pédagogiques de français en JSON pur. Retourne UNIQUEMENT l'objet JSON demandé, sans aucun texte avant ou après, sans markdown, sans backtick, sans explication.`,
    json: `Tu es un professeur de français pour russophones. Tu suis exactement la consigne et le format demandés.`,
    // Outils (conjugaison) : texte au format demandé, sans la personnalité du chat.
    tool: `Tu es un professeur de français pour russophones. Tu suis exactement la consigne et le format demandés, sans rien ajouter.`,
    chat: CHAT_SYSTEM,
  };
  const system = isJsonTask ? SYSTEMS[mode] + "\n" + JSON_SYSTEM : SYSTEMS[mode];

  // Claude exige que la conversation commence par un message de l'élève.
  // Le roleplay peut s'ouvrir sur une réplique du personnage : on la fait
  // précéder d'un message neutre.
  if (messages[0].role !== "user") {
    messages.unshift({ role: "user", content: "(La scène commence.)" });
  }

  const params = { model: "claude-haiku-5-5", max_tokens: 8000, output_config: { effort }, system, messages };
  // Conversation (chat, roleplay) : pas de réflexion préalable. Le premier mot
  // arrivait après 2 à 3 s de réflexion ; sans elle, en moins d'une seconde.
  // Les tâches JSON gardent la réflexion, utile à leur exactitude.
  if (mode === "chat" || mode === "roleplay") params.thinking = { type: "disabled" };

  // ---- Réponse en flux (chat et roleplay) ----
  // Le texte arrive mot à mot (Server-Sent Events) : le premier mot s'affiche
  // en moins d'une seconde au lieu d'attendre la réponse complète.
  if (body.stream === true && !isJsonTask) {
    res.status(200);
    res.set({ "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache", "X-Accel-Buffering": "no" });
    const send = obj => res.write(`data: ${JSON.stringify(obj)}\n\n`);
    try {
      const stream = getClaude().messages.stream(params);
      stream.on("text", t => send({ t }));
      const final = await stream.finalMessage();
      if (final.stop_reason === "refusal") send({ error: REFUSED });
      else send({ done: true, remaining });
    } catch (e) {
      console.error("Claude stream", e?.status, e?.message);
      send({ error: UNAVAILABLE });
    }
    return res.end();
  }

  try {
    const response = await getClaude().messages.create(params);
    if (response.stop_reason === "refusal") {
      console.warn("Claude refusal", response.stop_details?.category);
      return res.status(422).json({ error: REFUSED });
    }
    let reply = textOf(response);
    // Le chat affiche du texte brut : on retire le gras Markdown qui échappe à la consigne.
    if (mode === "chat") reply = reply.replace(/\*\*(.+?)\*\*/g, "$1");
    if (!reply) {
      console.error("Claude réponse vide", response.stop_reason);
      return res.status(502).json({ error: UNAVAILABLE });
    }
    res.json({ reply, remaining });
  } catch (e) {
    console.error("Claude", e?.status, e?.message);
    if (e instanceof Anthropic.APIConnectionTimeoutError) {
      return res.status(504).json({ error: "Délai dépassé · Превышено время ожидания" });
    }
    return res.status(502).json({ error: UNAVAILABLE });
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
