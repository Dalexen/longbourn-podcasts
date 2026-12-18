/* ===========================================================================
   app.js — the little bit of scripting Longbourn Podcasts' pages need:
     • "Are you sure?" questions on Delete and Unsubscribe
     • live progress bars while episodes download
     • remembering where you are in an episode, and marking it played at the end
     • reading an OPML file for import
   =========================================================================== */
(function () {
  'use strict';
  var app = document.querySelector('.cl-app');
  var csrf = app ? app.getAttribute('data-csrf') : '';

  // Forms with data-confirm="question" ask before they submit.
  document.addEventListener('submit', function (e) {
    var q = e.target.getAttribute && e.target.getAttribute('data-confirm');
    if (q && !window.confirm(q)) e.preventDefault();
  });

  // ---- Progress bars ----
  // Elements with data-progress-for="<feed>/<episode>" and data-state of
  // "queued" or "downloading" are updated every 1.5 seconds; when one
  // finishes or fails, the page reloads to show its new buttons.
  function busy() {
    var ids = [];
    document.querySelectorAll('[data-progress-for]').forEach(function (el) {
      if (/^(queued|downloading)$/.test(el.getAttribute('data-state') || '')) ids.push(el.getAttribute('data-progress-for'));
    });
    return ids.filter(function (v, i, a) { return a.indexOf(v) === i; });
  }
  function fmt(n) { return n > 1e9 ? (n / 1e9).toFixed(2) + ' GB' : n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.round(n / 1e3) + ' KB'; }
  function poll() {
    var ids = busy();
    if (!ids.length) return;
    fetch('/api/progress?ids=' + encodeURIComponent(ids.join(',')), { credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        var reload = false;
        ids.forEach(function (id) {
          var d = data[id];
          if (!d) return;
          if (d.status !== 'queued' && d.status !== 'downloading') { reload = true; return; }
          if (d.status !== 'downloading') return;
          document.querySelectorAll('[data-progress-for="' + id + '"]').forEach(function (el) {
            if (el.getAttribute('data-state') !== 'downloading') {
              // Swap a "Waiting" pill for a bar once the download starts.
              el.outerHTML = '<div class="lp-busy" data-state="downloading" data-progress-for="' + id + '"><div class="cl-progress blue"><i></i></div><span class="cl-small cl-muted" data-progress-text></span></div>';
              return;
            }
            var bar = el.querySelector('.cl-progress > i');
            var text = el.querySelector('[data-progress-text]');
            if (bar) bar.style.width = d.progress + '%';
            if (text) text.textContent = d.progress ? d.progress + '%' : fmt(d.received || 0);
          });
        });
        if (reload) window.location.reload();
        else setTimeout(poll, 1500);
      })
      .catch(function () { setTimeout(poll, 5000); });
  }
  if (busy().length) setTimeout(poll, 1000);

  // ---- The player ----
  var player = document.querySelector('.lp-player');
  if (player) {
    var feed = player.getAttribute('data-feed');
    var ep = player.getAttribute('data-ep');
    var start = Number(player.getAttribute('data-position')) || 0;
    var lastSent = -1;
    // Tell the server something about this episode (where we are, or that it finished).
    var post = function (what, extra) {
      var body = JSON.stringify(Object.assign({ feed: feed, ep: ep }, extra || {}));
      return fetch('/api/' + what, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-CSRF': csrf }, body: body, keepalive: true }).catch(function () {});
    };
    // Pick up where you left off (unless that was the very end).
    player.addEventListener('loadedmetadata', function () {
      if (start > 5 && (!player.duration || start < player.duration - 10)) player.currentTime = start;
    });
    // Every 10 seconds of listening, and when pausing or leaving, save the position.
    var save = function () {
      var t = Math.floor(player.currentTime || 0);
      if (t !== lastSent) { lastSent = t; post('position', { position: t }); }
    };
    player.addEventListener('timeupdate', function () { if (Math.abs((player.currentTime || 0) - lastSent) >= 10) save(); });
    player.addEventListener('pause', save);
    window.addEventListener('pagehide', save);
    player.addEventListener('ended', function () { post('finished'); });
  }

  // ---- OPML import ----
  // Read the chosen file in the browser and send its text with the form.
  var opmlForm = document.querySelector('[data-opml-form]');
  if (opmlForm) {
    var fileInput = opmlForm.querySelector('[data-opml-file]');
    var text = opmlForm.querySelector('[data-opml-text]');
    opmlForm.addEventListener('submit', function (e) {
      if (text.value) return;               // already read: let it submit
      e.preventDefault();
      var file = fileInput.files && fileInput.files[0];
      if (!file) return;
      if (file.size > 4 * 1024 * 1024) { window.alert('That file is too large to be an OPML list.'); return; }
      file.text().then(function (t) { text.value = t; opmlForm.submit(); });
    });
  }
})();
