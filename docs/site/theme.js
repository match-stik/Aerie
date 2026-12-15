// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The light and dark switch in the top bar. The page opens dark; a visitor's
// choice is kept in their own browser (localStorage) and read back before the
// page paints, by the short script in index.html's head.
(function () {
  var KEY = 'aerie-page-theme';
  var root = document.documentElement;
  var button = document.getElementById('theme-toggle');
  if (!button) return;

  function current() { return root.getAttribute('data-theme') === 'light' ? 'light' : 'dark'; }

  function label() {
    var next = current() === 'dark' ? 'light' : 'dark';
    button.setAttribute('aria-label', 'Switch to the ' + next + ' look');
    button.title = 'Switch to the ' + next + ' look';
  }

  button.hidden = false;
  label();
  button.addEventListener('click', function () {
    var next = current() === 'dark' ? 'light' : 'dark';
    root.setAttribute('data-theme', next);
    try { localStorage.setItem(KEY, next); } catch (e) { /* private mode: the choice lasts this visit */ }
    label();
  });
})();
