'use strict';
// ============================================================================
// podcasts.js — subscribing, checking for new episodes, unsubscribing, and
// moving subscriptions in and out as OPML (the standard list format every
// podcast app can read and write).
//
// Each podcast has an "auto-download" choice:
//   off  — nothing downloads by itself
//   new  — new episodes download as they come out (and the newest one when you subscribe)
//   all  — every episode, including the back catalogue
// and a "keep" number: 0 keeps every download, N keeps only the newest N.
// ============================================================================
const fs = require('fs');
const path = require('path');
const store = require('./store');
const feed = require('./feed');
const downloads = require('./downloads');
const art = require('./art');
const xml = require('./xml');
const { newId, esc } = require('./util');

// Fold freshly read episodes into a podcast's list. Returns the ones not seen before.
function merge(feedId, episodes, { markNew }) {
  const map = store.episodeMap(feedId);
  const now = new Date().toISOString();
  const fresh = [];
  for (const e of episodes) {
    const old = map[e.id];
    if (old) {
      // Update the details, but never the address of a file we already downloaded.
      Object.assign(old, { title: e.title, description: e.description, link: e.link, duration: e.duration || old.duration, image: e.image, season: e.season, episode: e.episode, date: e.date || old.date });
      if (old.status !== 'done') Object.assign(old, { url: e.url, type: e.type, length: e.length });
    } else {
      map[e.id] = { ...e, firstSeen: now, isNew: markNew, status: 'none', progress: 0, played: false, position: 0, file: '', size: 0 };
      fresh.push(map[e.id]);
    }
  }
  store.saveSoon(feedId);
  return fresh;
}

// Download what a podcast's auto-download choice asks for, given the episodes just found.
function autoDownload(feedId, fresh, { firstTime = false } = {}) {
  const f = store.feed(feedId);
  if (!f || f.auto === 'off') return;
  const all = store.episodeList(feedId);
  let pick;
  if (f.auto === 'all') pick = all.filter((e) => e.status === 'none');
  else if (firstTime) pick = all.slice(0, 1);                       // "new": start with the newest episode
  else pick = fresh.slice().sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 5); // at most 5 at once, in case a feed re-numbers everything
  if (f.keep > 0) pick = pick.slice(0, f.keep);
  for (const e of pick) downloads.enqueue(feedId, e.id);
}

// Subscribe to a feed address. Returns { feed, already }.
async function subscribe(url, { auto } = {}) {
  url = String(url || '').trim();
  if (url && !/^[a-z]+:\/\//i.test(url)) url = 'https://' + url;     // "feeds.example.com/show" → https://…
  if (url.startsWith('feed://')) url = 'https://' + url.slice(7);
  const existing = store.feeds().find((f) => f.url === url);
  if (existing) return { feed: existing, already: true };
  const got = await feed.fetchFeed(url);
  const show = feed.parseFeed(got.text, got.url);
  const id = newId();
  const settings = store.load().settings;
  store.addFeed(id, {
    url,
    title: show.title,
    author: show.author,
    description: show.description.slice(0, 4000),
    link: show.link,
    image: show.image,
    folder: downloads.uniqueFolder(show.title),
    auto: ['off', 'new', 'all'].includes(auto) ? auto : settings.defaultAuto,
    keep: 0,
    addedAt: new Date().toISOString(),
    lastChecked: new Date().toISOString(),
    lastError: '',
    etag: got.etag,
    lastModified: got.lastModified,
  });
  merge(id, show.episodes, { markNew: false });
  store.log(`Subscribed to ${show.title} (${show.episodes.length} episodes)`, 'ok');
  autoDownload(id, [], { firstTime: true });
  art.feedArt(id).catch(() => {});                                    // fetch the cover in the background
  return { feed: store.feed(id), already: false };
}

// Look for new episodes of one podcast. Returns how many were found.
async function check(feedId, { force = false } = {}) {
  const f = store.feed(feedId);
  if (!f) return 0;
  const now = new Date().toISOString();
  try {
    const got = await feed.fetchFeed(f.url, force ? {} : { etag: f.etag, lastModified: f.lastModified });
    if (got.notModified) { store.patchFeed(feedId, { lastChecked: now, lastError: '' }); return 0; }
    const show = feed.parseFeed(got.text, got.url);
    const fresh = merge(feedId, show.episodes, { markNew: true });
    if (show.image && show.image !== f.image) art.forget(feedId);    // new cover: fetch it again
    store.patchFeed(feedId, {
      title: show.title, author: show.author, description: show.description.slice(0, 4000), link: show.link, image: show.image,
      etag: got.etag, lastModified: got.lastModified, lastChecked: now, lastError: '',
    });
    if (fresh.length) store.log(`${fresh.length} new episode${fresh.length === 1 ? '' : 's'} of ${show.title}`, 'ok');
    autoDownload(feedId, fresh);
    return fresh.length;
  } catch (e) {
    store.patchFeed(feedId, { lastChecked: now, lastError: e.message });
    store.log(`Couldn't check ${f.title}: ${e.message}`, 'error');
    return 0;
  }
}

// Check every podcast, one after another.
let checking = false;
async function checkAll({ force = false } = {}) {
  if (checking) return;
  checking = true;
  try {
    for (const f of store.feeds()) await check(f.id, { force });
  } finally {
    checking = false;
  }
}
const isChecking = () => checking;

// Check on a timer (Settings › Check for new episodes every …).
function startSchedule() {
  const tick = async () => {
    const minutes = Math.max(15, Number(store.load().settings.checkMinutes) || 60);
    const due = store.feeds().some((f) => Date.now() - Date.parse(f.lastChecked || 0) >= minutes * 60e3 - 30e3);
    if (due) await checkAll();
    setTimeout(tick, 5 * 60e3).unref();                               // look again in five minutes
  };
  setTimeout(tick, 20e3).unref();                                     // first look shortly after starting
}

// Unsubscribe. With deleteFiles, the podcast's downloaded files go too.
function unsubscribe(feedId, { deleteFiles = false } = {}) {
  const f = store.feed(feedId);
  if (!f) return;
  for (const ep of store.episodeList(feedId)) {
    downloads.cancel(feedId, ep.id);
    if (deleteFiles && ep.file) downloads.deleteFile(feedId, ep.id);
  }
  if (deleteFiles) {
    try { fs.rmdirSync(path.join(downloads.ROOT, f.folder)); } catch { /* not empty (files we didn't make) or not there */ }
  }
  art.forget(feedId);
  store.removeFeed(feedId);
  store.log(`Unsubscribed from ${f.title}${deleteFiles ? ' and deleted its downloads' : ''}`);
}

// Mark episodes played or not. Played episodes are no longer "new".
function markPlayed(feedId, epIds, played) {
  for (const id of epIds) store.patchEpisode(feedId, id, { played, isNew: false, position: played ? 0 : (store.episode(feedId, id) || {}).position || 0 });
}
// Clear the "new" mark on every episode of a podcast (or every podcast).
function clearNew(feedId) {
  for (const f of feedId ? [store.feed(feedId)].filter(Boolean) : store.feeds()) {
    const map = store.episodeMap(f.id);
    for (const ep of Object.values(map)) ep.isNew = false;
    store.saveSoon(f.id);
  }
}
// How many unplayed new episodes a podcast has.
const newCount = (feedId) => store.episodeList(feedId).filter((e) => e.isNew && !e.played).length;

// ---------- OPML ----------

// The subscriptions as an OPML document.
function exportOpml() {
  const lines = store.feeds().map((f) => `    <outline type="rss" text="${esc(f.title)}" title="${esc(f.title)}" xmlUrl="${esc(f.url)}"${f.link ? ` htmlUrl="${esc(f.link)}"` : ''}/>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0">
  <head><title>Podcast subscriptions</title><dateCreated>${new Date().toUTCString()}</dateCreated></head>
  <body>
${lines.join('\n')}
  </body>
</opml>
`;
}
// Feed addresses found in an OPML document.
function opmlUrls(text) {
  const urls = [];
  const walk = (el) => {
    for (const c of el.children) {
      if (c.name === 'outline' && c.attrs.xmlurl) urls.push(c.attrs.xmlurl.trim());
      walk(c);
    }
  };
  walk(xml.parse(String(text || '')));
  return [...new Set(urls)].filter((u) => /^https?:\/\//i.test(u));
}
// Subscribe to every feed in an OPML document, one at a time, in the background.
async function importOpml(text, { auto }) {
  const urls = opmlUrls(text);
  store.log(`Importing ${urls.length} podcast${urls.length === 1 ? '' : 's'} from an OPML file`);
  (async () => {
    for (const u of urls) {
      try { await subscribe(u, { auto }); } catch (e) { store.log(`Couldn't subscribe to ${u}: ${e.message}`, 'error'); }
    }
    store.log('OPML import finished', 'ok');
  })();
  return urls.length;
}

module.exports = { subscribe, check, checkAll, isChecking, startSchedule, unsubscribe, markPlayed, clearNew, newCount, exportOpml, importOpml };
