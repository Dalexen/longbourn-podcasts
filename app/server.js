'use strict';
// ============================================================================
// server.js — Podcasts' web server (codename Longbourn), port 8088.
//
// Pages to subscribe to podcasts, see new episodes, download and play them,
// plus a little JSON for progress bars and for remembering where you are in
// an episode. It also starts the timer that checks for new episodes.
//
// It answers only home-network and VPN (Tailscale) addresses unless
// ALLOW_PUBLIC=true, and needs a sign-in with a WebMail account (see
// lib/signin.js). Everyone shares the same podcasts; settings are for the
// administrator (the WebMail admin password).
// ============================================================================
const http = require('http');
const fs = require('fs');
const path = require('path');
const config = require('./lib/config');
const store = require('./lib/store');
const util = require('./lib/util');
const feed = require('./lib/feed');
const podcasts = require('./lib/podcasts');
const downloads = require('./lib/downloads');
const art = require('./lib/art');
const views = require('./lib/views');
const signin = require('./lib/signin');

const { html, json, send, redirect, isId } = util;

// Sign-in with your WebMail account (any WebMail user may listen).
const auth = signin.create({
  updates: { repo: 'Dalexen/longbourn-podcasts' },
  appName: config.APP_NAME, cookie: 'lp_session', dataDir: config.DATA_DIR, webmailUrl: config.WEBMAIL_URL, accountsUrl: config.ACCOUNTS_URL, appId: 'podcasts',
  page: (title, inner) => views.signinPage(title, inner),
  // The first-use screens when Podcasts runs on its own (see lib/signin.js).
  welcome: {
    about: 'Follow podcasts and keep their episodes on this server, so everyone at home can listen, even without the internet.',
    next: [
      { href: '/add', label: 'Add a podcast', text: 'search for one or paste its feed address' },
      { href: '/settings', label: 'Settings', text: 'how many episodes to keep and when to check for new ones' },
    ],
  },
});

// ---------- Static files ----------
const PUBLIC = path.join(__dirname, 'public');
const STATIC = {
  '/classic.css': 'text/css; charset=utf-8',
  '/style.css': 'text/css; charset=utf-8',
  '/icons.js': 'text/javascript; charset=utf-8',
  '/dialog.js': 'text/javascript; charset=utf-8',
  '/app.js': 'text/javascript; charset=utf-8',
  '/icon.svg': 'image/svg+xml',
};

// Messages shown after an action, picked by ?done=<code>.
const DONE = {
  subscribed: ['Subscribed.', 'ok'],
  already: ['You were already subscribed to that podcast.', 'info'],
  unsubscribed: ['Unsubscribed.', 'ok'],
  checking: ['Checking for new episodes. This page shows them as they arrive; reload in a moment.', 'ok'],
  saved: ['Saved.', 'ok'],
  queued: ['Downloading in the background.', 'ok'],
  imported: ['Importing your subscriptions in the background. Watch Activity for progress.', 'ok'],
};

// File types for episode files, by extension.
const MEDIA_TYPES = {
  mp3: 'audio/mpeg', m4a: 'audio/mp4', m4b: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg',
  wav: 'audio/wav', flac: 'audio/flac', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', pdf: 'application/pdf',
};

// ---------- Helpers ----------

// The numbers shown beside the navigation links.
function counts() {
  const perFeed = {};
  let newTotal = 0;
  for (const f of store.feeds()) {
    const n = podcasts.newCount(f.id);
    if (n) perFeed[f.id] = n;
    newTotal += n;
  }
  const d = downloads.counts();
  return { perFeed, newTotal, downloading: d.active + d.waiting };
}
// Only follow "back" addresses that stay on this site.
const safeBack = (b, fallback) => (typeof b === 'string' && /^\/(?![/\\])[^\s]*$/.test(b) ? b : fallback);

// Send a file, supporting HEAD and a single byte range ("Range: bytes=100-199"),
// which audio and video players use to seek.
function serveFile(req, res, file, type, extra = {}) {
  let st;
  try { st = fs.statSync(file); } catch { return send(res, 404, 'Not found\n', { 'Content-Type': 'text/plain' }); }
  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Last-Modified': st.mtime.toUTCString(), 'Cache-Control': 'no-cache', ...extra };
  let start = 0;
  let end = st.size - 1;
  let status = 200;
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (m && (m[1] || m[2]) && st.size > 0) {
    if (m[1]) { start = Number(m[1]); if (m[2]) end = Math.min(Number(m[2]), end); } else start = Math.max(0, st.size - Number(m[2]));
    if (start > end) return send(res, 416, '', { 'Content-Range': `bytes */${st.size}` });
    status = 206;
    headers['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
  }
  headers['Content-Length'] = String(Math.max(0, end - start + 1));
  res.writeHead(status, { ...util.SECURITY_HEADERS, ...headers });
  if (req.method === 'HEAD' || st.size === 0) return res.end();
  fs.createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
  return undefined;
}

// ---------- Routes ----------

async function routes(req, res, url) {
  const p = url.pathname;
  const csrf = util.csrfToken(req, res);
  const done = DONE[url.searchParams.get('done')] || [];

  if ((req.method === 'GET' || req.method === 'HEAD') && STATIC[p]) {
    return send(res, 200, fs.readFileSync(path.join(PUBLIC, p.slice(1))), { 'Content-Type': STATIC[p], 'Cache-Control': 'no-cache' });
  }
  if (p === '/health') return send(res, 200, 'ok\n', { 'Content-Type': 'text/plain' });

  // Sign in / out, then everything else needs a signed-in person.
  if (await auth.handle(req, res, url)) return undefined;
  const who = auth.guard(req, res, url);
  if (!who) return undefined;
  res.signinHeader = auth.headerHtml(who, auth.csrf(req, res));
  // Changing settings and importing a podcast list are for the administrator.
  if (req.method === 'POST' && (p === '/settings' || p === '/opml/import') && !who.admin) {
    return html(res, views.errorPage({ csrf, title: 'Administrator only', message: 'Only the administrator can change settings. Sign out, then sign in as admin with the WebMail admin password.', counts: counts() }), 403);
  }

  // Form posts must carry the CSRF token; the JSON calls send it in a header.
  let form = {};
  if (req.method === 'POST') {
    if (p.startsWith('/api/')) {
      if (!util.csrfOk(req, req.headers['x-csrf'])) return json(res, { error: 'expired' }, 403);
    } else {
      form = await util.readForm(req, p === '/opml/import' ? 5 * 1024 * 1024 : undefined);
      if (!util.csrfOk(req, form.csrf)) return send(res, 403, 'This form has expired. Go back, reload the page and try again.\n', { 'Content-Type': 'text/plain; charset=utf-8' });
    }
  }

  // New episodes (the start page).
  if (req.method === 'GET' && p === '/') {
    const items = [];
    for (const f of store.feeds()) for (const ep of store.episodeList(f.id)) if (ep.isNew && !ep.played) items.push({ f, ep });
    items.sort((a, b) => String(b.ep.date).localeCompare(String(a.ep.date)));
    return html(res, views.newPage({ csrf, items: items.slice(0, 300), counts: counts(), checking: podcasts.isChecking(), flashMsg: done[0], flashKind: done[1] }));
  }
  if (req.method === 'POST' && p === '/check') { podcasts.checkAll({ force: true }); return redirect(res, '/?done=checking'); }
  if (req.method === 'POST' && p === '/clear-new') { podcasts.clearNew(); return redirect(res, '/'); }

  // All podcasts.
  if (req.method === 'GET' && p === '/podcasts') {
    const feeds = store.feeds().sort((a, b) => a.title.localeCompare(b.title)).map((f) => {
      const eps = store.episodeList(f.id);
      return { ...f, episodes: eps.length, downloaded: eps.filter((e) => e.status === 'done').length, fresh: podcasts.newCount(f.id) };
    });
    return html(res, views.podcastsPage({ csrf, feeds, counts: counts(), flashMsg: done[0], flashKind: done[1] }));
  }

  // Add a podcast: the page (with directory search), and subscribing.
  if (req.method === 'GET' && p === '/add') {
    const q = (url.searchParams.get('q') || '').trim().slice(0, 100);
    const auto = ['off', 'new', 'all'].includes(url.searchParams.get('auto')) ? url.searchParams.get('auto') : store.load().settings.defaultAuto;
    let results = null;
    let error = '';
    if (q) { try { results = await feed.searchDirectory(q); } catch (e) { error = `The podcast directory didn't answer: ${e.message}`; } }
    return html(res, views.addPage({ csrf, q, results, error, auto, counts: counts(), flashMsg: done[0], flashKind: done[1] }));
  }
  if (req.method === 'POST' && p === '/add') {
    try {
      const r = await podcasts.subscribe(form.url, { auto: form.auto });
      return redirect(res, `/podcast/${r.feed.id}?done=${r.already ? 'already' : 'subscribed'}`);
    } catch (e) {
      return html(res, views.addPage({ csrf, q: '', results: null, error: `Couldn't subscribe: ${e.message}`, auto: form.auto, counts: counts() }), 400);
    }
  }

  // One podcast: /podcast/<id> and its actions.
  let m = /^\/podcast\/([0-9a-f]{12})(?:\/(check|download-all|all-played|settings|unsubscribe))?$/.exec(p);
  if (m && store.feed(m[1])) {
    const [, id, action] = m;
    const f = store.feed(id);
    if (req.method === 'GET' && !action) {
      const filter = ['downloaded', 'unplayed'].includes(url.searchParams.get('show')) ? url.searchParams.get('show') : '';
      let eps = store.episodeList(id);
      const total = eps.length;
      if (filter === 'downloaded') eps = eps.filter((e) => e.status === 'done');
      if (filter === 'unplayed') eps = eps.filter((e) => !e.played);
      const per = 50;
      const pages = Math.max(1, Math.ceil(eps.length / per));
      const page = Math.min(pages, Math.max(1, Number(url.searchParams.get('page')) || 1));
      return html(res, views.podcastPage({ csrf, f: { ...f, total }, episodes: eps.slice((page - 1) * per, page * per), page, pages, filter, counts: counts(), flashMsg: done[0], flashKind: done[1] }));
    }
    if (req.method === 'POST') {
      if (action === 'check') { await podcasts.check(id, { force: true }); return redirect(res, `/podcast/${id}`); }
      if (action === 'download-all') { for (const ep of store.episodeList(id)) downloads.enqueue(id, ep.id); return redirect(res, `/podcast/${id}?done=queued`); }
      if (action === 'all-played') { podcasts.markPlayed(id, store.episodeList(id).map((e) => e.id), true); return redirect(res, `/podcast/${id}`); }
      if (action === 'settings') {
        const keep = Number(form.keep);
        store.patchFeed(id, { auto: ['off', 'new', 'all'].includes(form.auto) ? form.auto : f.auto, keep: [0, 1, 3, 5, 10, 25, 50].includes(keep) ? keep : f.keep });
        downloads.prune(id);
        if (form.auto === 'all') for (const ep of store.episodeList(id)) downloads.enqueue(id, ep.id);
        return redirect(res, `/podcast/${id}?done=saved`);
      }
      if (action === 'unsubscribe') { podcasts.unsubscribe(id, { deleteFiles: form.deleteFiles === '1' }); return redirect(res, '/podcasts?done=unsubscribed'); }
    }
  }

  // One episode: /podcast/<feed>/<episode> and its actions.
  m = /^\/podcast\/([0-9a-f]{12})\/([0-9a-f]{12})(?:\/(download|cancel|delete|played|unplayed))?$/.exec(p);
  if (m && store.episode(m[1], m[2])) {
    const [, fid, eid, action] = m;
    if (req.method === 'GET' && !action) {
      store.patchEpisode(fid, eid, { isNew: false });        // opening it counts as seeing it
      return html(res, views.episodePage({ csrf, f: store.feed(fid), ep: store.episode(fid, eid), counts: counts() }));
    }
    if (req.method === 'POST') {
      if (action === 'download') downloads.enqueue(fid, eid);
      if (action === 'cancel') downloads.cancel(fid, eid);
      if (action === 'delete') downloads.deleteFile(fid, eid);
      if (action === 'played' || action === 'unplayed') podcasts.markPlayed(fid, [eid], action === 'played');
      return redirect(res, safeBack(form.back, `/podcast/${fid}`));
    }
  }

  // Episode files, for the player (and "Save to this computer").
  m = /^\/media\/([0-9a-f]{12})\/([0-9a-f]{12})$/.exec(p);
  if (m && (req.method === 'GET' || req.method === 'HEAD')) {
    const ep = store.episode(m[1], m[2]);
    const file = ep && ep.status === 'done' ? downloads.fullPath(ep.file) : null;
    if (!file) return send(res, 404, 'Not downloaded\n', { 'Content-Type': 'text/plain' });
    const ext = path.extname(file).slice(1).toLowerCase();
    const extra = url.searchParams.get('download') ? { 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(file))}` } : {};
    return serveFile(req, res, file, MEDIA_TYPES[ext] || 'application/octet-stream', extra);
  }

  // Covers: /art/feed/<id> and /art/dir?u=<Apple picture address>
  m = /^\/art\/feed\/([0-9a-f]{12})$/.exec(p);
  if (req.method === 'GET' && (m || p === '/art/dir')) {
    const got = m ? await art.feedArt(m[1]) : await art.directoryArt(url.searchParams.get('u'));
    if (!got) return send(res, 302, '', { Location: '/icon.svg' });         // no cover: show our logo
    return send(res, 200, fs.readFileSync(got.file), { 'Content-Type': got.type, 'Cache-Control': 'max-age=86400' });
  }

  // Downloads page.
  if (req.method === 'GET' && p === '/downloads') {
    const busy = [];
    const recent = [];
    const failed = [];
    for (const f of store.feeds()) {
      for (const ep of store.episodeList(f.id)) {
        if (ep.status === 'downloading' || ep.status === 'queued') busy.push({ f, ep });
        else if (ep.status === 'error') failed.push({ f, ep });
        else if (ep.status === 'done') recent.push({ f, ep });
      }
    }
    busy.sort((a, b) => (a.ep.status === 'downloading' ? -1 : 1) - (b.ep.status === 'downloading' ? -1 : 1));
    recent.sort((a, b) => String(b.ep.downloadedAt).localeCompare(String(a.ep.downloadedAt)));
    return html(res, views.downloadsPage({ csrf, busy, recent: recent.slice(0, 50), failed, counts: counts(), free: downloads.freeSpace() }));
  }

  // Settings.
  if (p === '/settings' && req.method === 'GET') {
    return html(res, views.settingsPage({ csrf, settings: store.load().settings, counts: counts(), free: downloads.freeSpace(), flashMsg: done[0], flashKind: done[1] }));
  }
  if (p === '/settings' && req.method === 'POST') {
    store.updateSettings((s) => {
      if ([15, 30, 60, 120, 360, 720, 1440].includes(Number(form.checkMinutes))) s.checkMinutes = Number(form.checkMinutes);
      if ([1, 2, 3, 4].includes(Number(form.concurrent))) s.concurrent = Number(form.concurrent);
      if (['off', 'new', 'all'].includes(form.defaultAuto)) s.defaultAuto = form.defaultAuto;
    });
    return redirect(res, '/settings?done=saved');
  }

  // OPML export and import.
  if (req.method === 'GET' && p === '/opml') {
    return send(res, 200, podcasts.exportOpml(), { 'Content-Type': 'text/x-opml; charset=utf-8', 'Content-Disposition': 'attachment; filename="podcasts.opml"' });
  }
  if (req.method === 'POST' && p === '/opml/import') {
    await podcasts.importOpml(form.opml, { auto: form.auto === 'new' ? 'new' : 'off' });
    return redirect(res, '/activity?done=imported');
  }

  // Activity.
  if (req.method === 'GET' && p === '/activity') {
    const page = views.activityPage({ csrf, log: store.load().log, counts: counts() });
    return html(res, done[0] ? page.replace('<main class="cl-main">', `<main class="cl-main"><div class="cl-note ok" role="status">${util.esc(done[0])}</div>`) : page);
  }

  // Progress for the bars on the page: /api/progress?ids=<feed>/<episode>,...
  if (req.method === 'GET' && p === '/api/progress') {
    const out = {};
    for (const k of String(url.searchParams.get('ids') || '').split(',').slice(0, 300)) {
      const [fid, eid] = k.split('/');
      if (!isId(fid) || !isId(eid)) continue;
      const ep = store.episode(fid, eid);
      out[k] = ep ? { status: ep.status, progress: ep.progress || 0, received: ep.received || 0 } : { status: 'none' };
    }
    return json(res, out);
  }
  // Where you are in an episode (sent by the player every few seconds), and "finished".
  if (req.method === 'POST' && (p === '/api/position' || p === '/api/finished')) {
    let body = {};
    try { body = JSON.parse(await util.readBody(req, 4096)); } catch { return json(res, { error: 'bad request' }, 400); }
    if (!isId(body.feed) || !isId(body.ep) || !store.episode(body.feed, body.ep)) return json(res, { error: 'not found' }, 404);
    if (p === '/api/finished') podcasts.markPlayed(body.feed, [body.ep], true);
    else store.patchEpisode(body.feed, body.ep, { position: Math.max(0, Math.floor(Number(body.position) || 0)), isNew: false });
    return json(res, { ok: true });
  }

  return html(res, views.errorPage({ csrf, title: 'Not found', message: 'There\u2019s no page at this address.', counts: counts() }), 404);
}

// ---------- Start ----------

http.createServer(async (req, res) => {
  if (!config.ALLOW_PUBLIC && !util.isPrivate(util.clientIp(req))) {
    return send(res, 403, `${config.APP_NAME} only answers devices on your home network or VPN.\n`, { 'Content-Type': 'text/plain' });
  }
  try {
    await routes(req, res, new URL(req.url, 'http://localhost'));
  } catch (e) {
    console.error(new Date().toISOString(), req.method, req.url, e);
    if (!res.headersSent) send(res, e.status || 500, 'Something went wrong. Try again.\n', { 'Content-Type': 'text/plain' });
    else res.destroy();
  }
  return undefined;
}).listen(config.WEB_PORT, () => console.log(`${config.APP_NAME}: listening on port ${config.WEB_PORT}`));

store.load();
downloads.startup();
podcasts.startSchedule();
// Save everything before the container stops.
process.on('SIGTERM', () => { store.flush(); process.exit(0); });
