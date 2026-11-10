/* En-tête commun : ouvre et ferme le menu sur mobile.
   Script classique (defer), aucune dépendance. */
(function () {
  var nav = document.querySelector('.site-nav');
  var btn = nav && nav.querySelector('.site-menu-btn');
  if (!btn) return;
  function setOpen(open) {
    nav.classList.toggle('open', open);
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  btn.addEventListener('click', function () { setOpen(!nav.classList.contains('open')); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && nav.classList.contains('open')) { setOpen(false); btn.focus(); }
  });
  document.addEventListener('click', function (e) {
    if (nav.classList.contains('open') && !nav.contains(e.target)) setOpen(false);
  });
})();
