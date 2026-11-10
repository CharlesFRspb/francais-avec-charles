/**
 * lesson-next.js — Bas de leçon : « Leçon suivante » et « Toutes les leçons »
 *
 * S'auto-injecte à la fin du <main> de la leçon. L'ordre est celui du
 * tableau de bord : niveau (A1 → C1), puis order_num dans le niveau.
 * Si le catalogue ne se charge pas, seul le lien « Toutes les leçons »
 * s'affiche : la leçon ne finit jamais en impasse.
 */
import { getApps } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js';
import { getAuth, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js';
import { getFirestore, collection, getDocs } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js';
import { loadLessons, LEVEL_ORDER } from './lessons-meta.js';

const here = 'lessons/' + location.pathname.split('/').pop().replace(/\.html$/, '') + '.html';

function render(next) {
  const main = document.querySelector('main') || document.body;
  const box = document.createElement('nav');
  box.className = 'lesson-next';
  box.setAttribute('aria-label', 'Suite du parcours');
  box.innerHTML =
    (next
      ? `<a class="lesson-next-main" href="../${next.file_path.replace(/\.html$/, '')}">
           <span class="lesson-next-label">Leçon suivante · Следующий урок</span>
           <span class="lesson-next-title"></span>
         </a>`
      : '') +
    `<a class="lesson-next-all" href="../lecons">Toutes les leçons · Все уроки</a>`;
  if (next) box.querySelector('.lesson-next-title').textContent =
    `${next.level} — ${next.title_fr || next.title || ''}`;
  main.appendChild(box);
}

function waitForApp() {
  return new Promise(resolve => {
    const check = () => getApps().length ? resolve(getApps()[0]) : setTimeout(check, 30);
    check();
  });
}

const app = await waitForApp();
const auth = getAuth(app);
onAuthStateChanged(auth, async user => {
  if (!user || document.querySelector('.lesson-next')) return;
  let next = null;
  try {
    const lessons = await loadLessons(getDocs, collection, getFirestore(app));
    lessons.sort((a, b) =>
      (LEVEL_ORDER.indexOf(a.level) - LEVEL_ORDER.indexOf(b.level)) ||
      ((a.order_num ?? 99) - (b.order_num ?? 99)));
    const i = lessons.findIndex(l => l.file_path === here);
    if (i >= 0 && i < lessons.length - 1) next = lessons[i + 1];
  } catch (e) { /* catalogue indisponible : lien « Toutes les leçons » seul */ }
  render(next);
});
