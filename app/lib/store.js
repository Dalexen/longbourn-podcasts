'use strict';
// ============================================================================
// store.js — everything the app remembers, kept in /data:
//   longbourn.json       settings, the list of podcasts, the activity log
//   feeds/<id>.json      one podcast's episodes (kept apart so a big podcast
//                        doesn't make every save slow)
// Files are written safely (temp file, then rename) and in batches.
// ============================================================================
const fs = require('fs');
const path = require('path');
const config = require('./config');

const MAIN = path.join(config.DATA_DIR, 'longbourn.json');
const FEEDS_DIR = path.join(config.DATA_DIR, 'feeds');

let state = null;               // { settings, feeds: { id: {...} }, log: [] }
const episodes = new Map();     // feed id → { episode id: {...} }
const dirty = new Set();        // what needs writing: 'main' and/or feed ids

// Settings for a brand-new install.
function defaults() {
  return {
    settings: {
      checkMinutes: 60,         // how often to look for new episodes
      concurrent: 2,            // downloads at the same time
      defaultAuto: 'new',       // for new subscriptions: 'off' | 'new' | 'all'
    },
    feeds: {},
    log: [],
  };
}

// Write a file safely.
function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + '.tmp', JSON.stringify(data));
  fs.renameSync(file + '.tmp', file);
}

// Load everything once.
function load() {
  if (state) return state;
  const d = defaults();
  try {
    const saved = JSON.parse(fs.readFileSync(MAIN, 'utf8'));
    state = { ...d, ...saved, settings: { ...d.settings, ...(saved.settings || {}) } };
  } catch {
    state = d;
  }
  for (const id of Object.keys(state.feeds)) {
    try { episodes.set(id, JSON.parse(fs.readFileSync(path.join(FEEDS_DIR, `${id}.json`), 'utf8')).episodes || {}); } catch { episodes.set(id, {}); }
  }
  return state;
}

// Write whatever changed now.
function flush() {
  load();
  for (const key of dirty) {
    if (key === 'main') writeJson(MAIN, state);
    else if (state.feeds[key]) writeJson(path.join(FEEDS_DIR, `${key}.json`), { episodes: episodes.get(key) || {} });
  }
  dirty.clear();
}
// Write soon (many small changes, such as download progress, become one write).
let timer = null;
function saveSoon(key = 'main') {
  dirty.add(key);
  if (timer) return;
  timer = setTimeout(() => { timer = null; flush(); }, 2000);
}

// ---------- Podcasts ----------

const feeds = () => Object.entries(load().feeds).map(([id, f]) => ({ id, ...f }));
const feed = (id) => (load().feeds[id] ? { id, ...state.feeds[id] } : null);
function addFeed(id, data) {
  load().feeds[id] = data;
  episodes.set(id, episodes.get(id) || {});
  saveSoon('main');
  saveSoon(id);
}
function patchFeed(id, fields) {
  if (!load().feeds[id]) return;
  Object.assign(state.feeds[id], fields);
  saveSoon('main');
}
function removeFeed(id) {
  delete load().feeds[id];
  episodes.delete(id);
  fs.rmSync(path.join(FEEDS_DIR, `${id}.json`), { force: true });
  saveSoon('main');
}

// ---------- Episodes ----------

// A podcast's episodes as a list, newest first.
function episodeList(feedId) {
  load();
  return Object.values(episodes.get(feedId) || {}).sort((a, b) => String(b.date).localeCompare(String(a.date)));
}
const episode = (feedId, epId) => { load(); return (episodes.get(feedId) || {})[epId] || null; };
// The whole episode table of one podcast, to change many at once (call saveSoon(feedId) after).
const episodeMap = (feedId) => { load(); if (!episodes.has(feedId)) episodes.set(feedId, {}); return episodes.get(feedId); };
function patchEpisode(feedId, epId, fields) {
  const ep = episodeMap(feedId)[epId];
  if (!ep) return;
  Object.assign(ep, fields);
  saveSoon(feedId);
}

// ---------- Settings and the activity log ----------

function updateSettings(fn) { fn(load().settings); saveSoon('main'); }
// Add a line to the activity log (kind: info | ok | error); the newest 300 are kept.
function log(text, kind = 'info') {
  load().log.unshift({ at: new Date().toISOString(), text, kind });
  state.log.length = Math.min(state.log.length, 300);
  saveSoon('main');
}

module.exports = { load, flush, saveSoon, feeds, feed, addFeed, patchFeed, removeFeed, episodeList, episode, episodeMap, patchEpisode, updateSettings, log };
