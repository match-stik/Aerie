// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Guide pages: the "On this page" list sits open beside the guide on a wide
// screen and folds shut above it on a phone, so it never pushes the guide
// down a narrow screen. Choosing a part on a phone folds the list again.
(function () {
  var toc = document.getElementById('toc');
  if (!toc || !window.matchMedia) return;
  var wide = window.matchMedia('(min-width: 1080px)');
  function fit() { toc.open = wide.matches; }
  fit();
  if (wide.addEventListener) wide.addEventListener('change', fit);
  toc.addEventListener('click', function (e) {
    if (!wide.matches && e.target.closest && e.target.closest('nav a')) toc.open = false;
  });
})();
