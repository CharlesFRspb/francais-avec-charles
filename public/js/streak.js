/* ============================================================
   Flamme commune : une série de jours, nourrie par toutes les
   activités (exercice du jour, exercice express, conjugaison,
   traduction, roleplay, leçons et ateliers de vocabulaire).

   Objectif : une activité par jour suffit à garder la série.
   Stockage : profiles/{uid}.daily_streak
     { count, last_date, best, log: { 'AAAA-MM-JJ': { outil: n } } }
   Le journal ne garde que les 14 derniers jours.
   ============================================================ */
import { auth, db } from './firebase.js';
import { doc, runTransaction, getDoc } from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js';

/* Le bourgeon : la série pousse comme l'arbre du site. Dessin naïf, contour décalé du remplissage. */
export const BUD_SVG = '<svg class="bud" viewBox="0 0 32 36" aria-hidden="true"><g transform="rotate(-7 16 18)"><path d="M15.5 3C9 10.5 6.8 17 8.2 23.4c1.4 6.1 13.6 6.8 15.4.7 2-6.5-1.2-13.9-8.1-21.1z" fill="var(--orange,#eb8509)" opacity=".88"/></g><path d="M16.8 2.4c-6.1 7.4-8.4 14-7.1 20.2 1.2 5.3 12.8 6.1 14.6.4 1.9-6.1-.9-13.4-7.5-20.6z" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="round" opacity=".75"/><path d="M15.3 26.6c.3-5.8.8-11.4 1.6-16.8M16 18.8l-3.4-3.1M16.5 14.2l2.9-2.7M16.2 22.4l3-2.4" stroke="var(--paper,#faf0e0)" stroke-width="1.3" stroke-linecap="round" fill="none"/><path d="M15.6 28.4c-.3 1.6-.9 3-1.8 4.3" stroke="currentColor" stroke-width="1" stroke-linecap="round" fill="none" opacity=".75"/></svg>';

export const TOOL_LABELS = {
  daily:  { fr: 'Exercice du jour', ru: 'Упражнение дня' },
  express:{ fr: 'Exercice express', ru: 'Экспресс-упражнение' },
  conjug: { fr: 'Conjugaison',      ru: 'Спряжение' },
  trad:   { fr: 'Traduction',       ru: 'Перевод' },
  roleplay:{ fr: 'Roleplay',        ru: 'Ролевая игра' },
  lecon:  { fr: 'Leçon',            ru: 'Урок' },
};

export function localDay(offset = 0) {
  const d = new Date(); d.setDate(d.getDate() + offset);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

/** Série affichable : retombe à 0 si le dernier jour actif date d'avant-hier. */
export function liveCount(streak) {
  if (!streak || !streak.last_date) return 0;
  return (streak.last_date === localDay() || streak.last_date === localDay(-1)) ? (streak.count || 0) : 0;
}

function pruneLog(log) {
  const keep = new Set(Array.from({ length: 14 }, (_, i) => localDay(-i)));
  const out = {};
  for (const k of Object.keys(log || {})) if (keep.has(k)) out[k] = log[k];
  return out;
}

/** Enregistre une activité terminée. Renvoie la série à jour (ou null hors connexion). */
export async function recordActivity(tool) {
  const user = auth.currentUser;
  if (!user) return null;
  const ref = doc(db, 'profiles', user.uid);
  const today = localDay(), yesterday = localDay(-1);
  try {
    const result = await runTransaction(db, async tx => {
      const snap = await tx.get(ref);
      if (!snap.exists()) return null;
      const cur = snap.data().daily_streak || {};
      let count = cur.count || 0;
      const first = cur.last_date !== today;
      if (first) count = cur.last_date === yesterday ? count + 1 : 1;
      const log = pruneLog(cur.log);
      log[today] = { ...(log[today] || {}), [tool]: ((log[today] || {})[tool] || 0) + 1 };
      const next = { count, last_date: today, best: Math.max(cur.best || 0, count), log };
      tx.update(ref, { daily_streak: next });
      return { ...next, firstToday: first };
    });
    if (result) { updateBadge(result); toast(result); }
    return result;
  } catch (e) {
    console.warn('Série non enregistrée :', e);
    return null;
  }
}

/* ——— Badge (bourgeon) dans la barre de navigation ——— */
let badge = null;
function updateBadge(streak) {
  if (!badge) return;
  const n = liveCount(streak);
  const done = streak && streak.last_date === localDay();
  badge.querySelector('b').textContent = n;
  badge.classList.toggle('streak-badge--done', !!done);
  badge.classList.toggle('streak-badge--off', n === 0);
  badge.title = done
    ? `Série : ${n} jour${n > 1 ? 's' : ''}. C'est fait pour aujourd'hui. · Серия: ${n}`
    : `Série : ${n} jour${n > 1 ? 's' : ''}. Une activité aujourd'hui pour la garder. · Серия: ${n}`;
}

function injectStyles() {
  if (document.getElementById('streak-css')) return;
  const s = document.createElement('style');
  s.id = 'streak-css';
  s.textContent = `
  .streak-badge{display:inline-flex;align-items:center;gap:4px;font-family:'Golos Text',sans-serif;font-size:12px;font-weight:600;color:var(--ink,#14100e);text-decoration:none;padding:3px 9px;border:1px solid currentColor;border-radius:999px;line-height:1.4;white-space:nowrap}
  .streak-badge--off{color:var(--ink-faint,#8a817a);filter:grayscale(1)}
  .streak-badge .bud{width:12px;height:14px}
  .streak-toast .bud{width:14px;height:16px;vertical-align:-2px;color:#faf0e0}
  .streak-badge--done{background:rgba(235,133,9,.1)}
  .streak-toast{position:fixed;left:50%;bottom:24px;transform:translate(-50%,20px);opacity:0;z-index:9999;background:var(--ink,#14100e);color:#fff;font-family:'Golos Text',sans-serif;font-size:14px;padding:12px 20px;box-shadow:0 8px 28px rgba(0,0,0,.25);transition:opacity .3s,transform .3s;max-width:calc(100vw - 32px);text-align:center}
  .streak-toast.show{opacity:1;transform:translate(-50%,0)}
  .streak-toast small{display:block;opacity:.75;font-size:12px;margin-top:2px}
  @media (prefers-reduced-motion:reduce){.streak-toast{transition:none}}`;
  document.head.appendChild(s);
}

function toast(streak) {
  injectStyles();
  const n = streak.count;
  const el = document.createElement('div');
  el.className = 'streak-toast';
  el.setAttribute('role', 'status');
  el.innerHTML = streak.firstToday
    ? `${BUD_SVG} ${n > 1 ? `Série maintenue : ${n} jours` : 'Série lancée : 1 jour'}<small>${n > 1 ? `Серия продолжается: ${n} дн.` : 'Серия начата: 1 день'}</small>`
    : `${BUD_SVG} ${n} jour${n > 1 ? 's' : ''} · déjà fait aujourd'hui<small>Сегодня уже засчитано</small>`;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 400); }, 3200);
}

/** Ajoute le badge dans la navigation et le remplit dès que l'utilisateur est connu. */
export function mountStreakBadge() {
  injectStyles();
  const nav = document.querySelector('.site-nav ul, nav ul');
  if (!nav || document.querySelector('.streak-badge')) return;
  const li = document.createElement('li');
  badge = document.createElement('a');
  badge.href = '/dashboard';
  badge.className = 'streak-badge streak-badge--off';
  badge.innerHTML = BUD_SVG + ' <b>0</b>';
  li.appendChild(badge);
  nav.appendChild(li);
  auth.authStateReady().then(async () => {
    const u = auth.currentUser;
    if (!u) { li.remove(); return; }
    try {
      const snap = await getDoc(doc(db, 'profiles', u.uid));
      updateBadge(snap.exists() ? snap.data().daily_streak : null);
    } catch (e) {}
  });
}
