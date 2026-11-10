/* ============================================================
   Synchronisation de la progression d'une leçon.

   Pourquoi ce module existe : jusqu'ici une leçon n'écrivait dans
   Firestore qu'à la complétion. Une leçon commencée ne vivait que dans
   le localStorage du navigateur utilisé — commencée dans le métro sur
   un téléphone, elle repartait de zéro le soir sur l'ordinateur.

   Le principe : chaque leçon sérialise déjà tout son état dans une
   seule clé localStorage (`lesson_progress_{id}`). Ce module ne cherche
   pas à comprendre cet état, il recopie ce blob tel quel dans Firestore
   et sait le rendre. Les 36 leçons n'ont donc pas à être uniformisées —
   leurs sélecteurs d'exercices diffèrent (.ex-input, .qcm-btn,
   input[type=text]…), cela n'a aucune importance ici.

   C'est `restoreProgress()`, définie dans chaque leçon et globale, qui
   applique le blob restauré. Ce module ne fait que le lui donner.
   ============================================================ */

import { onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js';
import { doc, getDoc, setDoc, deleteField } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js';
import { nextReviewAt } from './lessons-meta.js';

/* Assez court pour ne rien perdre d'utile, assez long pour qu'une leçon
   de vingt minutes tienne dans quelques dizaines d'écritures. */
const DEBOUNCE_MS = 5000;

/* Storage.prototype n'est patché qu'une fois, même si une page appelait
   initLessonSync deux fois. */
let patched = false;
const setRaw = Storage.prototype.setItem;

export function initLessonSync({ auth, db, progressId, total = null }) {
  const storageKey = 'lesson_progress_' + progressId;
  const stampKey   = storageKey + '_at';
  const ref = uid => doc(db, 'users', uid, 'progress', progressId);
  const now = () => new Date().toISOString();

  let timer = null;
  let lastSent = null;
  // Une fois la leçon terminée, plus aucun brouillon ne doit repartir : sinon
  // la vidange en quittant la page réécrivait state:'started' par-dessus.
  let completed = false;

  // ── 1. Miroir ────────────────────────────────────────────────────
  // On intercepte l'écriture plutôt que d'ajouter un appel dans les 36
  // saveToLocalStorage() : une leçon sur 36 n'a pas cette fonction, et
  // le débordement est filtré sur le nom de la clé.
  if (!patched) {
    patched = true;
    Storage.prototype.setItem = function (key, value) {
      setRaw.call(this, key, value);
      if (key !== storageKey) return;
      setRaw.call(localStorage, stampKey, now());
      clearTimeout(timer);
      timer = setTimeout(() => push(value), DEBOUNCE_MS);
    };
    // « Recommencer » efface le brouillon local puis recharge la page. On
    // date cet effacement : le brouillon distant, plus ancien, n'est alors
    // plus proposé en reprise (avant, la page proposait aussitôt de
    // restaurer ce qu'on venait d'effacer).
    const removeRaw = Storage.prototype.removeItem;
    Storage.prototype.removeItem = function (key) {
      removeRaw.call(this, key);
      if (key === storageKey) setRaw.call(localStorage, stampKey, now());
    };
  }

  async function push(blob) {
    const user = auth.currentUser;
    if (!user || completed || blob === lastSent) return;
    const payload = {
      state: 'started',
      draft: blob,                 // chaîne opaque : aucune structure imposée
      // L'heure de la saisie locale, pas celle de l'envoi (5 s plus tard au
      // moins) : sinon le même appareil se croyait en retard sur le distant
      // et proposait « Reprendre depuis votre ordinateur » à tort.
      updatedAt: localStorage.getItem(stampKey) || now(),
      device: matchMedia('(max-width: 820px)').matches ? 'mobile' : 'ordinateur'
    };
    if (total) payload.total = total;
    // Hors ligne, le SDK Firestore met l'écriture en file et la rejoue.
    try {
      await setDoc(ref(user.uid), payload, { merge: true });
      lastSent = blob;               // seulement après succès : un échec sera retenté
    } catch (e) { /* hors ligne ou refus : on retentera au prochain changement */ }
  }

  // ── 2. Vidange en quittant la page ───────────────────────────────
  // Sans ça, les cinq dernières secondes de travail seraient perdues.
  addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') return;
    clearTimeout(timer);
    const blob = localStorage.getItem(storageKey);
    if (blob) push(blob);
  });

  // ── 3. Complétion ────────────────────────────────────────────────
  // Une seule implémentation pour les 36 leçons, là où chacune portait
  // sa copie. Même nom et même signature qu'avant : les leçons appellent
  // saveProgressToFirebase(Math.round(pct * 100)) sans rien changer.
  window.saveProgressToFirebase = async function (scorePct) {
    const user = auth.currentUser;
    if (!user) return;
    completed = true;
    clearTimeout(timer);
    const snap = await getDoc(ref(user.uid)).catch(() => null);
    const reviews = snap && snap.exists() ? (snap.data().reviews ?? 0) : 0;
    try {
      await setDoc(ref(user.uid), {
        completed: true,
        state: 'completed',
        score: scorePct,
        completedAt: now(),
        updatedAt: now(),
        // reviews / reviewAt ne sont encore lus par personne : ils
        // préparent la révision espacée, pour qu'elle trouve des dates
        // déjà en place le jour où elle sera branchée.
        reviews: reviews + 1,
        reviewAt: nextReviewAt(scorePct, reviews),
        draft: deleteField()       // le brouillon n'a plus de sens
      }, { merge: true });
      const status = document.getElementById('nav-save-status');
      if (status) { status.style.opacity = '1'; setTimeout(() => status.style.opacity = '0', 3000); }
    } catch (e) { console.error('Erreur sauvegarde:', e); }
  };

  // ── 4. Reprise depuis un autre appareil ──────────────────────────
  // On propose, on n'impose pas : écraser le travail local sans le dire
  // serait pire que de ne rien synchroniser du tout.
  onAuthStateChanged(auth, async user => {
    if (!user) return;
    const snap = await getDoc(ref(user.uid)).catch(() => null);
    const remote = snap && snap.exists() ? snap.data() : null;
    if (!remote || !remote.draft || remote.state === 'completed') return;

    const localAt = localStorage.getItem(stampKey);
    if (localAt && localAt >= remote.updatedAt) return;   // le local fait foi

    const badge = document.getElementById('nav-resume-badge');
    if (!badge) return;
    badge.textContent = remote.device === 'mobile'
      ? '↩ Reprendre depuis votre téléphone · Продолжить с телефона'
      : '↩ Reprendre depuis votre ordinateur · Продолжить с компьютера';
    badge.style.display = 'inline-block';
    // Atteignable et activable au clavier (c'est un <span> dans les leçons).
    badge.setAttribute('role', 'button');
    badge.tabIndex = 0;
    badge.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); badge.click(); } };
    badge.onclick = () => {                        // remplace le onclick inline
      setRaw.call(localStorage, storageKey, remote.draft);
      setRaw.call(localStorage, stampKey, remote.updatedAt);
      if (typeof window.restoreProgress === 'function') window.restoreProgress();
      badge.style.display = 'none';
    };
  });
}
