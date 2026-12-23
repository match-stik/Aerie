// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Reads site/whats-new.txt (one "YYYY-MM-DD | words" per line) and lists it
// newest first. The words go in as text, never as markup.
(function () {
  var list = document.getElementById('whats-new-list');
  if (!list) return;
  var SHOW = 6;
  var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function parse(text) {
    var entries = [];
    text.split(/\r?\n/).forEach(function (raw, at) {
      var line = raw.trim();
      if (!line || line.charAt(0) === '#') return;
      var m = /^(\d{4})-(\d{2})-(\d{2})\s*\|\s*(.+)$/.exec(line);
      if (!m) return;
      entries.push({ key: m[1] + m[2] + m[3], at: at, y: m[1], mo: +m[2], d: +m[3], words: m[4] });
    });
    // Newest date first; on the same date, the line added last comes first.
    entries.sort(function (a, b) { return a.key < b.key ? 1 : a.key > b.key ? -1 : b.at - a.at; });
    return entries;
  }

  function item(e) {
    var li = document.createElement('li');
    var time = document.createElement('time');
    time.dateTime = e.y + '-' + String(e.mo).padStart(2, '0') + '-' + String(e.d).padStart(2, '0');
    time.textContent = months[e.mo - 1] + ' ' + e.d + ', ' + e.y;
    var p = document.createElement('p');
    p.textContent = e.words;
    li.appendChild(time);
    li.appendChild(p);
    return li;
  }

  fetch('site/whats-new.txt', { cache: 'no-cache' })
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); })
    .then(function (text) {
      var entries = parse(text);
      list.textContent = '';
      if (!entries.length) {
        list.appendChild(Object.assign(document.createElement('li'), { textContent: 'Nothing here yet.' }));
        return;
      }
      entries.slice(0, SHOW).forEach(function (e) { list.appendChild(item(e)); });
      var more = document.getElementById('whats-new-more');
      if (more && entries.length > SHOW) {
        more.hidden = false;
        more.addEventListener('click', function () {
          entries.slice(SHOW).forEach(function (e) { list.appendChild(item(e)); });
          more.hidden = true;
        });
      }
    })
    .catch(function () {
      list.textContent = '';
      var li = document.createElement('li');
      li.innerHTML = '<p>The list didn’t load. <a href="https://github.com/match-stik/Aerie/commits/main">See every change on GitHub</a>.</p>';
      list.appendChild(li);
    });
})();
