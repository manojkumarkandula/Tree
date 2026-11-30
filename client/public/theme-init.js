// Applies the saved theme before first paint (external file to satisfy the strict CSP).
(function () {
  try {
    var t = localStorage.getItem('fh.theme') || 'system';
    var dark = t === 'dark' || (t === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', dark);
  } catch (e) {}
})();
