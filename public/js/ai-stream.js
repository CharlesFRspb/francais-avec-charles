/**
 * ai-stream.js — lit une réponse de l'IA envoyée au fil de l'eau (SSE).
 *
 * La fonction mistralChat, appelée avec { stream: true }, renvoie des lignes
 * « data: {...} » : { t } pour chaque morceau de texte, { done, remaining }
 * à la fin, { error } en cas de problème. Les erreurs survenues avant le flux
 * (quota atteint, jeton expiré) arrivent en JSON ordinaire.
 *
 * onText(texteComplet) est appelé à chaque morceau, pour l'afficher.
 * Résout { text, remaining } ; rejette avec un message lisible.
 */
// Le texte s'affiche brut : on retire le gras Markdown (**mot**) qui échappe parfois à la consigne.
const clean = s => s.replace(/\*\*(.+?)\*\*/g, '$1');

const FALLBACK = 'Pas de réponse du serveur. Réessayez dans un instant. · Сервер не ответил. Попробуйте ещё раз.';

export async function streamReply(url, token, payload, onText) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
    body: JSON.stringify({ ...payload, stream: true }),
  });
  const type = res.headers.get('content-type') || '';
  if (!res.ok || !type.includes('text/event-stream') || !res.body) {
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || FALLBACK);
    // Serveur sans flux : réponse complète en une fois.
    if (typeof data.reply === 'string') { onText(data.reply); return { text: data.reply, remaining: data.remaining }; }
    throw new Error(FALLBACK);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '', text = '', remaining;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let cut;
    while ((cut = buffer.indexOf('\n\n')) !== -1) {
      const line = buffer.slice(0, cut).trim();
      buffer = buffer.slice(cut + 2);
      if (!line.startsWith('data:')) continue;
      let evt;
      try { evt = JSON.parse(line.slice(5)); } catch { continue; }
      if (evt.error) throw new Error(evt.error);
      if (typeof evt.t === 'string') { text += evt.t; onText(clean(text)); }
      if (evt.done) remaining = evt.remaining;
    }
  }
  if (!text.trim()) throw new Error(FALLBACK);
  return { text: clean(text).trim(), remaining };
}
