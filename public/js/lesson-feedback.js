/**
 * lesson-feedback.js — Widget retour post-leçon
 * S'auto-injecte dans n'importe quelle leçon. Intercepte window.saveProgressToFirebase.
 * Quand score=100 : affiche un panneau discret en bas de page.
 */

import { getApps } from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-app.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js';
import { getFirestore, doc, setDoc, serverTimestamp } from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js';

const lessonId  = location.pathname.split('/').pop().replace('.html', '');
const LS_KEY    = 'fb_seen_' + lessonId;

// ——— Intercept window.saveProgressToFirebase ———
let _original = null;
Object.defineProperty(window, 'saveProgressToFirebase', {
  configurable: true,
  enumerable:   true,
  get() { return _original; },
  set(fn) {
    _original = async function(score) {
      const result = await fn.call(this, score);
      // À toute fin de leçon, quel que soit le score : les élèves en difficulté
      // sont justement ceux dont le retour est le plus utile au professeur.
      _maybeShow(Number(score));
      return result;
    };
  }
});

// ——— Styles ———
function _injectStyles() {
  if (document.getElementById('lf-styles')) return;
  const s = document.createElement('style');
  s.id = 'lf-styles';
  s.textContent = `
    #lf-widget {
      position: fixed; bottom: 0; left: 0; right: 0; z-index: 9000;
      background: var(--toile);
      border-top: 2px solid var(--cobalt);
      box-shadow: 0 -6px 28px rgba(26,29,41,0.13);
      padding: 18px 24px 22px;
      transform: translateY(100%);
      transition: transform .38s cubic-bezier(.22,.68,0,1.05);
    }
    #lf-widget.lf-open { transform: translateY(0); }
    #lf-inner { max-width: 680px; margin: 0 auto; }
    #lf-label {
      font-family: 'Golos Text', sans-serif;
      font-size: 10px; font-weight: 600;
      text-transform: uppercase; letter-spacing: .26em;
      color: var(--cobalt); margin-bottom: 6px;
    }
    #lf-prompt {
      font-family: 'Cormorant Garamond', Georgia, serif;
      font-style: italic; font-size: 17px;
      color: var(--ink); margin-bottom: 10px; line-height: 1.5;
    }
    #lf-input {
      width: 100%; border: 1px solid rgba(26,29,41,0.2);
      background: rgba(26,29,41,0.03); padding: 9px 13px;
      font-family: 'Cormorant Garamond', Georgia, serif; font-size: 16px;
      color: var(--ink); outline: none; resize: none; height: 52px;
      transition: border-color .2s; box-sizing: border-box;
    }
    #lf-input:focus { border-color: var(--cobalt); }
    #lf-actions { display: flex; gap: 10px; margin-top: 9px; align-items: center; }
    #lf-send {
      font-family: 'Golos Text', sans-serif;
      font-size: 10px; font-weight: 600;
      text-transform: uppercase; letter-spacing: .18em;
      padding: 9px 20px; background: var(--cobalt);
      color: var(--toile); border: none; cursor: pointer;
      transition: background .2s;
    }
    #lf-send:hover { background: var(--cobalt-deep); }
    #lf-send:disabled { opacity: .4; cursor: not-allowed; }
    #lf-skip {
      font-family: 'Golos Text', sans-serif;
      font-size: 10px; font-weight: 500;
      text-transform: uppercase; letter-spacing: .18em;
      color: var(--ink-faint); background: none;
      border: none; cursor: pointer; padding: 9px 6px;
      transition: color .2s;
    }
    #lf-skip:hover { color: var(--ink); }
    #lf-sent {
      font-family: 'Golos Text', sans-serif;
      font-size: 11px; font-weight: 500;
      text-transform: uppercase; letter-spacing: .2em;
      color: var(--vert-deep); display: none;
    }
  `;
  document.head.appendChild(s);
}

// ——— Show ———
function _maybeShow(score) {
  try { if (localStorage.getItem(LS_KEY)) return; } catch(e) {}
  _injectStyles();

  const w = document.createElement('div');
  w.id = 'lf-widget';
  w.innerHTML = `
    <div id="lf-inner">
      <div id="lf-label">Retour pour votre professeur · Отзыв для преподавателя</div>
      <div id="lf-prompt">${score < 80
        ? 'Qu’est-ce qui vous a posé problème ? · Что вызвало трудности?'
        : 'Qu’avez-vous pensé de cette leçon ? · Как вам этот урок?'} <em style="opacity:.7">(optionnel — une ligne suffit)</em></div>
      <textarea id="lf-input" aria-label="Votre message au professeur · Ваше сообщение" placeholder="Laissez un message à votre professeur… · Оставьте сообщение преподавателю…"></textarea>
      <div id="lf-actions">
        <button id="lf-send">Envoyer →</button>
        <button id="lf-skip">Non merci ×</button>
        <span id="lf-sent">✓ Message envoyé</span>
      </div>
    </div>
  `;
  document.body.appendChild(w);
  requestAnimationFrame(() => requestAnimationFrame(() => w.classList.add('lf-open')));

  document.getElementById('lf-skip').addEventListener('click', _close);
  document.getElementById('lf-send').addEventListener('click', _send);
}

// ——— Close ———
function _close() {
  const w = document.getElementById('lf-widget');
  if (!w) return;
  w.classList.remove('lf-open');
  setTimeout(() => w.remove(), 400);
  try { localStorage.setItem(LS_KEY, '1'); } catch(e) {}
}

// ——— Send ———
async function _send() {
  const text    = (document.getElementById('lf-input')?.value || '').trim();
  const sendBtn = document.getElementById('lf-send');
  const skipBtn = document.getElementById('lf-skip');
  const sentEl  = document.getElementById('lf-sent');

  try { localStorage.setItem(LS_KEY, '1'); } catch(e) {}
  if (!text) { _close(); return; }

  sendBtn.disabled = true;
  skipBtn.style.display = 'none';

  try {
    await _waitForFirebase();
    const app  = getApps()[0];
    const auth = getAuth(app);
    const db   = getFirestore(app);
    const user = auth.currentUser;
    if (!user) { _close(); return; }

    await setDoc(doc(db, 'users', user.uid, 'lesson_feedback', lessonId), {
      feedback:      text,
      lesson_title:  document.title.split('·')[0].trim(),
      submitted_at:  serverTimestamp()
    }, { merge: true });

    sentEl.style.display = 'inline';
    sendBtn.style.display = 'none';
    setTimeout(_close, 1800);
  } catch(e) {
    _close();
  }
}

// ——— Wait for lesson to init Firebase ———
function _waitForFirebase() {
  return new Promise(resolve => {
    const check = () => getApps().length ? resolve() : setTimeout(check, 30);
    check();
  });
}
