/**
 * lesson-chat.js — assistant pédagogique des leçons (une seule copie).
 *
 * Remplace le widget recopié dans 33 leçons : il crée le bouton et le
 * panneau (mêmes classes CSS qu'avant, donc même apparence), et affiche la
 * réponse de l'IA au fil de l'écriture, comme sur le tableau de bord.
 */
import { auth } from './firebase.js';
import { streamReply } from './ai-stream.js';

const FUNCTION_URL = 'https://europe-west1-francais-avec-charles.cloudfunctions.net/mistralChat';
const history = [];

document.body.insertAdjacentHTML('beforeend', `
<button type="button" class="chat-btn" id="chat-toggle" title="Assistant pédagogique"
        aria-label="Assistant pédagogique · Помощник" aria-expanded="false" aria-controls="chat-panel">
  <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M12 2C6.477 2 2 6.177 2 11c0 2.5 1.06 4.76 2.75 6.37L4 21l3.75-1.5A10.05 10.05 0 0 0 12 20c5.523 0 10-4.177 10-9S17.523 2 12 2Z"/></svg>
</button>
<div class="chat-panel" id="chat-panel" role="dialog" aria-label="Assistant pédagogique">
  <div class="chat-header">
    <span class="chat-header-title">Assistant <em>pédagogique</em></span>
    <span class="chat-limit" id="chat-limit-label">50 questions aujourd’hui · 50 вопросов</span>
  </div>
  <div class="chat-messages" id="chat-messages" aria-live="polite">
    <div class="chat-msg bot">Bonjour ! Je suis l'assistant de Charles. Comment puis-je vous aider ?<br><br><em>Здравствуйте! Я ассистент Шарля. Чем могу вам помочь?</em></div>
  </div>
  <div class="chat-input-row">
    <textarea class="chat-input" id="chat-input" rows="1" aria-label="Votre question · Ваш вопрос" placeholder="Votre question… · Ваш вопрос…"></textarea>
    <button type="button" class="chat-send" id="chat-send">Envoyer</button>
  </div>
</div>`);

const toggle = document.getElementById('chat-toggle');
const panel  = document.getElementById('chat-panel');
const input  = document.getElementById('chat-input');
const send   = document.getElementById('chat-send');
const msgs   = document.getElementById('chat-messages');

function setOpen(open) {
  panel.classList.toggle('open', open);
  toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (open) input.focus();
}
toggle.addEventListener('click', () => setOpen(!panel.classList.contains('open')));
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && panel.classList.contains('open')) { setOpen(false); toggle.focus(); }
});

function addMessage(text, type) {
  const div = document.createElement('div');
  div.className = 'chat-msg ' + type;
  div.textContent = text;
  msgs.appendChild(div);
  msgs.scrollTop = msgs.scrollHeight;
  return div;
}

async function sendMessage() {
  const text = input.value.trim();
  if (!text || send.disabled) return;
  addMessage(text, 'user');
  history.push({ role: 'user', content: text });
  input.value = '';
  send.disabled = true; send.textContent = '…';
  const bubble = addMessage('…', 'bot');
  try {
    if (!auth.currentUser) throw new Error('Session expirée : reconnectez-vous. · Сессия истекла.');
    const token = await auth.currentUser.getIdToken();
    const r = await streamReply(FUNCTION_URL, token, { mode: 'chat', messages: history }, t => {
      bubble.textContent = t;
      msgs.scrollTop = msgs.scrollHeight;
    });
    history.push({ role: 'assistant', content: r.text });
    if (typeof r.remaining === 'number') {
      const n = r.remaining;
      document.getElementById('chat-limit-label').textContent =
        `${n} question${n > 1 ? 's' : ''} restante${n > 1 ? 's' : ''} · осталось ${n}`;
    }
  } catch (err) {
    bubble.remove();
    history.pop();   // la question sans réponse ne reste pas dans l'historique
    addMessage(err.message || 'Erreur de connexion · Ошибка подключения', 'error');
  }
  send.disabled = false; send.textContent = 'Envoyer';
}

send.addEventListener('click', sendMessage);
input.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
});
