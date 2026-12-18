'use strict';
// ============================================================================
// views.js — the HTML for every page, built as template strings.
// Everything that came from a feed or a person goes through esc() so it
// can't inject HTML. Styling: public/classic.css (the shared "Classic Live"
// theme) and public/style.css (this app's own parts).
// ============================================================================
const { esc, fmtSize, fmtDuration } = require('./util');
const icons = require('./icons');
const config = require('./config');
const store = require('./store');

const BRAND = config.APP_NAME;            // "Podcasts" (Longbourn is only the codename)
const LOGO = icons.logo('podcasts');      // the glossy purple microphone orb

// Logo + name; a two-word name shows its second word smaller.
function brandHtml() {
  const [first, ...rest] = BRAND.split(' ');
  return `${LOGO}<span>${esc(first)}${rest.length ? ` <small>${esc(rest.join(' '))}</small>` : ''}</span>`;
}

// A whole HTML document.
function page(title, body) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} - ${esc(BRAND)}</title>
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/classic.css">
<link rel="stylesheet" href="/style.css">
</head>
<body>
${body}
<script src="/dialog.js"></script>
<script src="/app.js"></script>
</body>
</html>`;
}

// A coloured notice (kind: info, ok, warn, error); nothing without a message.
function flash(msg, kind = 'info') {
  if (!msg) return '';
  return `<div class="cl-note ${kind === 'info' ? '' : esc(kind)}" role="status">${esc(msg)}</div>`;
}
// "Dec 17, 2026"
function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}
// "Dec 17, 3:04 PM"
function fmtTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}
// Plain text → HTML paragraphs, with web addresses made into links.
function textHtml(s) {
  return esc(s).replace(/https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/g, (u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`).replace(/\n/g, '<br>');
}
// A form with one button that posts to `action`, coming back to `back` afterwards.
function postButton(action, csrf, label, { cls = 'cl-btn cl-btn-small', confirm = '', back = '', icon = '', title = '' } = {}) {
  return `<form method="post" action="${esc(action)}" class="lp-inline"${confirm ? ` data-confirm="${esc(confirm)}"` : ''}>
    <input type="hidden" name="csrf" value="${esc(csrf)}">${back ? `<input type="hidden" name="back" value="${esc(back)}">` : ''}<button class="${cls}" type="submit"${title ? ` title="${esc(title)}"` : ''}>${icon ? icons.svg(icon) + ' ' : ''}${esc(label)}</button></form>`;
}
// A toolbar button that is a link, and one that posts a small form.
const tool = (href, icon, label) => `<a class="cl-tool" href="${href}">${icons.svg(icon)}<span class="cl-label">${label}</span></a>`;
const toolPost = (action, csrf, icon, label) => `<form method="post" action="${action}" class="lp-inline"><input type="hidden" name="csrf" value="${esc(csrf)}"><button class="cl-tool" type="submit">${icons.svg(icon)}<span class="cl-label">${label}</span></button></form>`;
// A podcast's cover, through our cache.
const cover = (feedId, cls = 'lp-cover') => `<span class="${cls}"><img src="/art/feed/${esc(feedId)}" alt="" loading="lazy"></span>`;

// ---------- The main layout ----------

// Header, toolbar, navigation pane (with every podcast, like mail folders) and content.
function shell(title, active, inner, csrf, { toolbar = '', counts = {} } = {}) {
  const item = (href, id, label, icon, count) => `<a class="cl-item${active === id ? ' active' : ''}" href="${href}">${icons.svg(icon)}<span class="cl-name">${label}</span>${count ? `<span class="cl-count">${count}</span>` : ''}</a>`;
  const feeds = store.feeds().sort((a, b) => a.title.localeCompare(b.title));
  return page(title, `
<div class="cl-app" data-csrf="${esc(csrf)}">
  <header class="cl-header">
    <a class="cl-brand" href="/">${brandHtml()}</a>
    <div class="cl-header-links"><!--signin--><a href="/settings">Settings</a></div>
  </header>
  ${toolbar ? `<div class="cl-toolbar">${toolbar}</div>` : ''}
  <div class="cl-body">
    <nav class="cl-nav">
      <div class="cl-nav-head">Listen</div>
      <div class="cl-navlist">
        ${item('/', 'new', 'New episodes', 'new', counts.newTotal)}
        ${item('/podcasts', 'podcasts', 'All podcasts', 'mic')}
        ${item('/downloads', 'downloads', 'Downloads', 'download', counts.downloading)}
        ${item('/add', 'add', 'Add a podcast', 'rss')}
      </div>
      <div class="cl-nav-head">Podcasts</div>
      <div class="cl-navlist">
        ${feeds.length ? feeds.map((f) => item(`/podcast/${f.id}`, `feed-${f.id}`, esc(f.title), 'mic', (counts.perFeed || {})[f.id])).join('') : '<p class="cl-small cl-muted lp-navnote">None yet</p>'}
      </div>
      <div class="cl-nav-head">Options</div>
      <div class="cl-navlist">
        ${item('/settings', 'settings', 'Settings', 'settings')}
        ${item('/activity', 'activity', 'Activity', 'server')}
      </div>
    </nav>
    <main class="cl-main">${inner}</main>
  </div>
  <footer class="cl-footer"><span>${esc(BRAND)}</span> &middot; <span>Episodes are saved in <span class="cl-code">${esc(config.PODCAST_DIR_HINT)}</span></span></footer>
</div>`);
}

// ---------- Episode lists ----------

// An episode's download state: a progress bar while downloading, a pill otherwise.
function stateCell(feedId, ep) {
  const key = `${feedId}/${ep.id}`;
  if (ep.status === 'downloading') {
    return `<div class="lp-busy" data-state="downloading" data-progress-for="${esc(key)}"><div class="cl-progress blue"><i style="width:${Number(ep.progress) || 0}%"></i></div>
      <span class="cl-small cl-muted" data-progress-text>${ep.progress ? `${ep.progress}%` : fmtSize(ep.received || 0)}</span></div>`;
  }
  if (ep.status === 'queued') return `<span class="cl-pill wait" data-state="queued" data-progress-for="${esc(key)}">Waiting</span>`;
  if (ep.status === 'done') return `<span class="cl-pill ok" title="${esc(ep.file)}">Downloaded</span>`;
  if (ep.status === 'error') return `<span class="cl-pill bad" title="${esc(ep.error)}">Problem</span>`;
  return '';
}
// The buttons for an episode.
function episodeActions(feedId, ep, csrf, back) {
  const base = `/podcast/${feedId}/${ep.id}`;
  const out = [`<a class="cl-btn cl-btn-small${ep.status === 'done' ? ' cl-btn-primary' : ''}" href="${esc(base)}" title="${ep.status === 'done' ? 'Play' : 'Play from the internet'}">${icons.svg('play')} Play</a>`];
  if (ep.status === 'none' || ep.status === 'error') out.push(postButton(`${base}/download`, csrf, ep.status === 'error' ? 'Try again' : 'Download', { back, icon: 'download' }));
  if (ep.status === 'queued' || ep.status === 'downloading') out.push(postButton(`${base}/cancel`, csrf, 'Cancel', { back }));
  if (ep.status === 'done') out.push(postButton(`${base}/delete`, csrf, 'Delete file', { back, cls: 'cl-btn cl-btn-small cl-btn-danger', confirm: `Delete the downloaded file of \u201c${ep.title}\u201d?` }));
  out.push(postButton(`${base}/${ep.played ? 'unplayed' : 'played'}`, csrf, ep.played ? 'Unplayed' : 'Played', { back, title: ep.played ? 'Mark as not played' : 'Mark as played' }));
  return out.join(' ');
}
// One episode row. `showFeed` adds the podcast's cover and name (for lists that mix podcasts).
function episodeRow(f, ep, csrf, back, showFeed) {
  const sub = [showFeed ? esc(f.title) : '', fmtDate(ep.date), fmtDuration(ep.duration), ep.size ? fmtSize(ep.size) : ep.length ? fmtSize(ep.length) : ''].filter(Boolean).join(' &middot; ');
  const pos = ep.position && !ep.played && ep.duration ? Math.min(100, Math.round((ep.position / ep.duration) * 100)) : 0;
  return `<tr class="${ep.played ? 'lp-played' : ''}${ep.isNew && !ep.played ? ' lp-new' : ''}">
    ${showFeed ? `<td class="lp-cover-cell"><a href="/podcast/${esc(f.id)}" tabindex="-1">${cover(f.id, 'lp-cover-sm')}</a></td>` : ''}
    <td class="lp-grow"><a href="/podcast/${esc(f.id)}/${esc(ep.id)}" class="lp-title">${esc(ep.title)}</a>${ep.isNew && !ep.played ? ' <span class="cl-pill ok">New</span>' : ''}
      <div class="cl-small cl-muted">${sub}${pos ? ` &middot; ${pos}% heard` : ''}${ep.status === 'error' ? ` &middot; <span class="lp-error">${esc(ep.error)}</span>` : ''}</div></td>
    <td class="nowrap">${stateCell(f.id, ep)}</td>
    <td class="actions">${episodeActions(f.id, ep, csrf, back)}</td>
  </tr>`;
}
function episodeTable(rows, showFeed) {
  return `<table class="cl-table lp-episodes"><thead><tr>${showFeed ? '<th></th>' : ''}<th>Episode</th><th>Status</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
}

// ---------- Pages ----------

// New episodes across every podcast (the "inbox").
function newPage({ csrf, items, counts, checking, flashMsg, flashKind }) {
  const rows = items.map(({ f, ep }) => episodeRow(f, ep, csrf, '/', true)).join('');
  return shell('New episodes', 'new', `
${flash(flashMsg, flashKind)}
${checking ? flash('Checking your podcasts for new episodes\u2026') : ''}
<div class="cl-box">
  <div class="cl-box-title">New episodes${items.length ? ` <span class="cl-muted">&middot; ${items.length}</span>` : ''}</div>
  ${items.length ? episodeTable(rows, true) : `<div class="cl-box-body"><p>${store.feeds().length ? 'You\u2019re all caught up. New episodes appear here as your podcasts publish them.' : 'No podcasts yet. <a href="/add">Add a podcast</a> by searching for it or pasting its RSS feed address.'}</p></div>`}
</div>`, csrf, {
    counts,
    toolbar: `${tool('/add', 'rss', 'Add a podcast')}${toolPost('/check', csrf, 'refresh', 'Check for new episodes')}${items.length ? toolPost('/clear-new', csrf, 'ok', 'Mark all as seen') : ''}`,
  });
}

// Every podcast, as cover tiles.
function podcastsPage({ csrf, feeds, counts, flashMsg, flashKind }) {
  const tiles = feeds.map((f) => `
    <a class="lp-tile" href="/podcast/${esc(f.id)}">${cover(f.id, 'lp-tile-img')}
      <span class="lp-tile-name">${esc(f.title)}</span>
      <span class="cl-small cl-muted">${esc(f.author || '')}</span>
      <span class="cl-small">${f.episodes} episodes &middot; ${f.downloaded} downloaded${f.fresh ? ` &middot; <b>${f.fresh} new</b>` : ''}</span>
      ${f.lastError ? '<span class="cl-small lp-error">Last check failed</span>' : ''}</a>`).join('');
  return shell('All podcasts', 'podcasts', `
${flash(flashMsg, flashKind)}
<div class="cl-box">
  <div class="cl-box-title">All podcasts <span class="cl-muted">&middot; ${feeds.length}</span></div>
  <div class="cl-box-body">${feeds.length ? `<div class="lp-tiles">${tiles}</div>` : '<p>No podcasts yet. <a href="/add">Add one</a>.</p>'}</div>
</div>`, csrf, {
    counts,
    toolbar: `${tool('/add', 'rss', 'Add a podcast')}${toolPost('/check', csrf, 'refresh', 'Check for new episodes')}<span class="cl-spacer"></span>${tool('/opml', 'download', 'Export (OPML)')}${tool('/settings#import', 'upload', 'Import (OPML)')}`,
  });
}

// One podcast: details, its settings, and its episodes.
function podcastPage({ csrf, f, episodes, page, pages, counts, filter, flashMsg, flashKind }) {
  const back = `/podcast/${f.id}${page > 1 ? `?page=${page}` : ''}`;
  const opt = (v, label, cur) => `<option value="${v}"${String(cur) === String(v) ? ' selected' : ''}>${label}</option>`;
  const rows = episodes.map((ep) => episodeRow(f, ep, csrf, back, false)).join('');
  const pageLink = (n, label) => `<a class="cl-btn cl-btn-small" href="/podcast/${esc(f.id)}?page=${n}${filter ? `&amp;show=${esc(filter)}` : ''}">${label}</a>`;
  const filterLink = (v, label) => `<a class="${filter === v ? 'lp-on' : ''}" href="/podcast/${esc(f.id)}${v ? `?show=${v}` : ''}">${label}</a>`;
  return shell(f.title, `feed-${f.id}`, `
${flash(flashMsg, flashKind)}
${f.lastError ? flash(`The last check didn\u2019t work: ${f.lastError}`, 'warn') : ''}
<div class="lp-show">
  <div class="cl-box lp-show-main">
    <div class="cl-box-title">${esc(f.title)}</div>
    <div class="cl-box-body lp-show-head">
      ${cover(f.id, 'lp-cover-lg')}
      <div>
        ${f.author ? `<p class="cl-muted">by ${esc(f.author)}</p>` : ''}
        <details class="lp-about"><summary>About this podcast</summary><p>${textHtml(f.description)}</p></details>
        <p class="cl-small cl-muted">${f.link ? `<a href="${esc(f.link)}" target="_blank" rel="noopener noreferrer">Website</a> &middot; ` : ''}<a href="${esc(f.url)}" target="_blank" rel="noopener noreferrer">RSS feed</a> &middot; Checked ${fmtTime(f.lastChecked) || 'never'} &middot; Folder <span class="cl-code">${esc(f.folder)}</span></p>
      </div>
    </div>
  </div>
  <div class="cl-box lp-show-side">
    <div class="cl-box-title">Downloading</div>
    <div class="cl-box-body">
      <form method="post" action="/podcast/${esc(f.id)}/settings">
        <input type="hidden" name="csrf" value="${esc(csrf)}">
        <label class="cl-field"><span>Download by itself:</span><select name="auto">${opt('off', 'Nothing', f.auto)}${opt('new', 'New episodes', f.auto)}${opt('all', 'Every episode', f.auto)}</select></label>
        <label class="cl-field"><span>Keep:</span><select name="keep">${opt(0, 'Every download', f.keep)}${[1, 3, 5, 10, 25, 50].map((n) => opt(n, `The newest ${n}`, f.keep)).join('')}</select></label>
        <p><button class="cl-btn" type="submit">Save</button></p>
      </form>
    </div>
  </div>
</div>
<div class="cl-box">
  <div class="cl-box-title lp-split"><span>Episodes <span class="cl-muted">&middot; ${f.total}</span></span>
    <span class="lp-filters">${filterLink('', 'All')} ${filterLink('downloaded', 'Downloaded')} ${filterLink('unplayed', 'Unplayed')}</span></div>
  ${episodes.length ? episodeTable(rows, false) : '<div class="cl-box-body"><p>No episodes here.</p></div>'}
</div>
${pages > 1 ? `<div class="lp-pager">${page > 1 ? pageLink(page - 1, '&lsaquo; Newer') : ''}<span class="cl-muted">Page ${page} of ${pages}</span>${page < pages ? pageLink(page + 1, 'Older &rsaquo;') : ''}</div>` : ''}`, csrf, {
    counts,
    toolbar: `${toolPost(`/podcast/${f.id}/check`, csrf, 'refresh', 'Check now')}${toolPost(`/podcast/${f.id}/download-all`, csrf, 'download', 'Download all')}${toolPost(`/podcast/${f.id}/all-played`, csrf, 'ok', 'Mark all played')}<span class="cl-spacer"></span>
      <form method="post" action="/podcast/${esc(f.id)}/unsubscribe" class="lp-inline lp-unsub" data-confirm="Unsubscribe from ${esc(f.title)}?">
        <input type="hidden" name="csrf" value="${esc(csrf)}"><label class="cl-small"><input type="checkbox" name="deleteFiles" value="1"> and delete its downloads</label>
        <button class="cl-tool" type="submit">${icons.svg('delete')}<span class="cl-label">Unsubscribe</span></button></form>`,
  });
}

// One episode, with the player.
function episodePage({ csrf, f, ep, counts }) {
  const local = ep.status === 'done';
  const src = local ? `/media/${f.id}/${ep.id}` : ep.url;
  const isVideo = /^video\//.test(ep.type) || /\.(mp4|m4v|mov|webm)$/i.test(ep.file || '');
  const tag = isVideo ? 'video' : 'audio';
  const back = `/podcast/${f.id}/${ep.id}`;
  return shell(ep.title, `feed-${f.id}`, `
<div class="cl-box">
  <div class="cl-box-title">${esc(ep.title)}</div>
  <div class="cl-box-body">
    <div class="lp-episode-head">
      ${cover(f.id, 'lp-cover-lg')}
      <div>
        <p><a href="/podcast/${esc(f.id)}"><b>${esc(f.title)}</b></a></p>
        <p class="cl-muted">${[fmtDate(ep.date), fmtDuration(ep.duration), ep.season ? `Season ${ep.season}` : '', ep.episode ? `Episode ${ep.episode}` : ''].filter(Boolean).join(' &middot; ')}</p>
        <${tag} class="lp-player" controls preload="metadata" src="${esc(src)}" data-feed="${esc(f.id)}" data-ep="${esc(ep.id)}" data-position="${Number(ep.position) || 0}"></${tag}>
        <p class="cl-small cl-muted">${local ? `Playing the downloaded file (${fmtSize(ep.size)}).` : 'Playing from the internet; this episode isn\u2019t downloaded.'} Your place is remembered.</p>
        <div class="lp-actions">${stateCell(f.id, ep)} ${episodeActions(f.id, ep, csrf, back).replace(/<a [^>]*>.*?Play<\/a>/, '')}
          ${local ? `<a class="cl-btn cl-btn-small" href="/media/${esc(f.id)}/${esc(ep.id)}?download=1">${icons.svg('download')} Save to this computer</a>` : ''}</div>
      </div>
    </div>
  </div>
</div>
<div class="cl-box">
  <div class="cl-box-title">Show notes</div>
  <div class="cl-box-body lp-notes">${ep.description ? textHtml(ep.description) : '<span class="cl-muted">None.</span>'}
    ${ep.link ? `<p><a href="${esc(ep.link)}" target="_blank" rel="noopener noreferrer">Episode web page</a></p>` : ''}</div>
</div>`, csrf, { counts });
}

// Downloads: what's running, waiting, recently finished, and failed.
function downloadsPage({ csrf, busy, recent, failed, counts, free }) {
  const rows = (list) => list.map(({ f, ep }) => episodeRow(f, ep, csrf, '/downloads', true)).join('');
  const box = (title, list, empty) => `<div class="cl-box"><div class="cl-box-title">${title}${list.length ? ` <span class="cl-muted">&middot; ${list.length}</span>` : ''}</div>
    ${list.length ? episodeTable(rows(list), true) : `<div class="cl-box-body"><p class="cl-muted">${empty}</p></div>`}</div>`;
  return shell('Downloads', 'downloads', `
${box('Downloading and waiting', busy, 'Nothing is downloading.')}
${failed.length ? box('Problems', failed, '') : ''}
${box('Recently downloaded', recent, 'Nothing downloaded yet.')}
<p class="cl-small cl-muted">${Number.isFinite(free) ? `${fmtSize(free)} free in the podcasts folder.` : ''}</p>`, csrf, { counts });
}

// Add a podcast: paste a feed address, or search the directory.
function addPage({ csrf, q, results, error, counts, flashMsg, flashKind, auto }) {
  const opt = (v, label) => `<option value="${v}"${auto === v ? ' selected' : ''}>${label}</option>`;
  const autoSelect = `<select name="auto" class="cl-input lp-auto" aria-label="Download by itself">${opt('new', 'Download new episodes')}${opt('off', 'Don\u2019t download by itself')}${opt('all', 'Download every episode')}</select>`;
  const list = (results || []).map((r) => {
    const already = store.feeds().find((f) => f.url === r.feedUrl);
    return `<tr>
      <td class="lp-cover-cell"><span class="lp-cover-sm"><img src="/art/dir?u=${encodeURIComponent(r.artwork)}" alt="" loading="lazy"></span></td>
      <td class="lp-grow"><b>${esc(r.title)}</b><div class="cl-small cl-muted">${[esc(r.author), esc(r.genre), r.count ? `${r.count} episodes` : ''].filter(Boolean).join(' &middot; ')}</div></td>
      <td class="actions">${already ? `<a class="cl-btn cl-btn-small" href="/podcast/${esc(already.id)}">Subscribed</a>`
        : `<form method="post" action="/add" class="lp-inline"><input type="hidden" name="csrf" value="${esc(csrf)}"><input type="hidden" name="url" value="${esc(r.feedUrl)}"><input type="hidden" name="auto" value="${esc(auto)}"><button class="cl-btn cl-btn-small cl-btn-primary" type="submit">Subscribe</button></form>`}</td>
    </tr>`;
  }).join('');
  return shell('Add a podcast', 'add', `
${flash(flashMsg, flashKind)}
${flash(error, 'error')}
<div class="cl-grid">
<div class="cl-box">
  <div class="cl-box-title">Find a podcast</div>
  <div class="cl-box-body">
    <form method="get" action="/add" class="lp-row">
      <input class="cl-input" type="search" name="q" value="${esc(q)}" placeholder="Name of a podcast or its host" required>
      <button class="cl-btn cl-btn-primary" type="submit">${icons.svg('search')} Search</button>
    </form>
    <p class="cl-small cl-muted">Searches Apple&rsquo;s public podcast directory, which lists nearly every podcast.</p>
  </div>
</div>
<div class="cl-box">
  <div class="cl-box-title">Subscribe by feed address</div>
  <div class="cl-box-body">
    <form method="post" action="/add">
      <input type="hidden" name="csrf" value="${esc(csrf)}">
      <label class="cl-field"><span>RSS feed address:</span><input name="url" type="url" placeholder="https://example.com/podcast.rss" required></label>
      <div class="lp-row">${autoSelect}<button class="cl-btn cl-btn-primary" type="submit">Subscribe</button></div>
    </form>
  </div>
</div>
</div>
${results ? `<div class="cl-box">
  <div class="cl-box-title">Results for \u201c${esc(q)}\u201d</div>
  ${results.length ? `<form method="get" action="/add" class="cl-box-body lp-row lp-auto-row"><input type="hidden" name="q" value="${esc(q)}"><span class="cl-small">When I subscribe:</span>${autoSelect}<button class="cl-btn cl-btn-small" type="submit">Apply</button></form>
  <table class="cl-table lp-episodes"><tbody>${list}</tbody></table>` : '<div class="cl-box-body"><p>Nothing found. Try another name, or paste the feed address instead.</p></div>'}
</div>` : ''}`, csrf, { counts });
}

// Settings, including OPML import and export.
function settingsPage({ csrf, settings, counts, free, flashMsg, flashKind }) {
  const opt = (v, label, cur) => `<option value="${v}"${String(cur) === String(v) ? ' selected' : ''}>${label}</option>`;
  return shell('Settings', 'settings', `
${flash(flashMsg, flashKind)}
<div class="cl-grid">
<div class="cl-box">
  <div class="cl-box-title">Checking and downloading</div>
  <div class="cl-box-body">
  <form method="post" action="/settings">
    <input type="hidden" name="csrf" value="${esc(csrf)}">
    <label class="cl-field"><span>Check for new episodes every:</span><select name="checkMinutes">${[15, 30, 60, 120, 360, 720, 1440].map((m) => opt(m, m < 60 ? `${m} minutes` : m === 60 ? 'hour' : m === 1440 ? 'day' : `${m / 60} hours`, settings.checkMinutes)).join('')}</select></label>
    <label class="cl-field"><span>Downloads at the same time:</span><select name="concurrent">${[1, 2, 3, 4].map((n) => opt(n, n, settings.concurrent)).join('')}</select></label>
    <label class="cl-field"><span>For podcasts I add, download by itself:</span><select name="defaultAuto">${opt('new', 'New episodes', settings.defaultAuto)}${opt('off', 'Nothing', settings.defaultAuto)}${opt('all', 'Every episode', settings.defaultAuto)}</select></label>
    <p><button class="cl-btn cl-btn-primary" type="submit">Save</button></p>
  </form>
  </div>
</div>
<div class="cl-box">
  <div class="cl-box-title">Where episodes go</div>
  <div class="cl-box-body">
    <p>Downloads are saved as ordinary files, one folder per podcast:</p>
    <p class="cl-code">${esc(config.PODCAST_DIR_HINT)}/&lt;Podcast&gt;/&lt;date&gt; &lt;Episode title&gt;.mp3</p>
    <p class="cl-small cl-muted">So other apps on your server (a media server, a shared folder) can use them too.${Number.isFinite(free) ? ` ${fmtSize(free)} free.` : ''}</p>
  </div>
</div>
<div class="cl-box cl-wide" id="import">
  <div class="cl-box-title">Move subscriptions in or out (OPML)</div>
  <div class="cl-box-body">
    <p>Every podcast app can save its subscriptions as an OPML file. <a href="/opml">Export mine</a>, or import a file from another app:</p>
    <form method="post" action="/opml/import" class="lp-row" data-opml-form>
      <input type="hidden" name="csrf" value="${esc(csrf)}">
      <input type="file" accept=".opml,.xml,text/xml,application/xml" data-opml-file required>
      <textarea name="opml" hidden data-opml-text></textarea>
      <select name="auto" class="cl-input lp-auto">${opt('off', 'Don\u2019t download anything yet', 'off')}${opt('new', 'Download the newest episode of each', 'off')}</select>
      <button class="cl-btn" type="submit">${icons.svg('upload')} Import</button>
    </form>
  </div>
</div>
</div>`, csrf, { counts });
}

// Activity log.
function activityPage({ csrf, log, counts }) {
  const rows = log.map((l) => `<tr class="lp-log-${esc(l.kind)}"><td class="nowrap cl-muted">${fmtTime(l.at)}</td><td class="lp-grow">${esc(l.text)}</td></tr>`).join('');
  return shell('Activity', 'activity', `
<div class="cl-box">
  <div class="cl-box-title">Activity</div>
  ${log.length ? `<table class="cl-table"><tbody>${rows}</tbody></table>` : '<div class="cl-box-body"><p class="cl-muted">Nothing yet.</p></div>'}
</div>`, csrf, { counts });
}

// A simple error page.
function errorPage({ csrf, title, message, counts }) {
  return shell(title, '', `${flash(message, 'error')}<p><a href="/">Back to new episodes</a></p>`, csrf, { counts });
}

// The sign-in page design, used by lib/signin.js for its forms.
function signinPage(title, inner) {
  return page(title, `
<div class="cl-signin-page">
  <div class="cl-signin-brand">${brandHtml()}</div>
  <div class="cl-signin-card">
    <h1>${esc(title)}</h1>
    <div class="cl-box-body">${inner}</div>
  </div>
  <div class="cl-signin-foot">Podcasts saved on your home server &middot; ${esc(BRAND)}</div>
</div>`);
}

module.exports = { signinPage, newPage, podcastsPage, podcastPage, episodePage, downloadsPage, addPage, settingsPage, activityPage, errorPage };
