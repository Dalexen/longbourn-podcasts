'use strict';
// ============================================================================
// downloads.js — fetches episode files into the podcasts folder.
//
// Files are named so they make sense outside the app too, for example in a
// shared folder or a media server:
//     <podcasts folder>/<Podcast name>/<2026-12-17> <Episode title>.mp3
// A few downloads run at once (Settings › Downloads at the same time); the
// rest wait in a queue. Each file is written as ".part" and renamed when it's
// complete, so a half-downloaded file never looks finished.
// ============================================================================
const fs = require('fs');
const path = require('path');
const { pipeline } = require('stream/promises');
const { Readable, Transform } = require('stream');
const config = require('./config');
const store = require('./store');

const ROOT = path.resolve(config.PODCAST_DIR);

// File extensions we recognise in episode addresses, and the ones to use for common types.
const KNOWN_EXT = new Set(['mp3', 'm4a', 'm4b', 'mp4', 'm4v', 'mov', 'aac', 'ogg', 'oga', 'opus', 'wav', 'flac', 'webm', 'mkv', 'pdf']);
const EXT_FOR_TYPE = {
  'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/ogg': 'ogg',
  'audio/opus': 'opus', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/flac': 'flac', 'video/mp4': 'mp4', 'video/x-m4v': 'm4v',
  'video/quicktime': 'mov', 'video/webm': 'webm', 'application/pdf': 'pdf',
};

// Make text safe as a file or folder name on Windows, macOS and Linux.
function safeName(s, fallback = 'Untitled') {
  const clean = String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 100).trim();
  return clean || fallback;
}
// The extension for a downloaded file: from its address if it has a known one, else from its type.
function extFor(contentType, url, declaredType) {
  try {
    const m = /\.([a-z0-9]{2,4})$/i.exec(new URL(url).pathname);
    if (m && KNOWN_EXT.has(m[1].toLowerCase())) return m[1].toLowerCase();
  } catch { /* not a URL */ }
  const t = String(contentType || declaredType || '').split(';')[0].trim().toLowerCase();
  return EXT_FOR_TYPE[t] || EXT_FOR_TYPE[String(declaredType || '').toLowerCase()] || 'mp3';
}
// A folder name for a podcast that no other podcast is using.
function uniqueFolder(title) {
  const taken = new Set(store.feeds().map((f) => f.folder.toLowerCase()));
  const base = safeName(title, 'Podcast');
  let name = base;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} (${n})`;
  return name;
}
// The full path of a file inside the podcasts folder, or null if `rel` would escape it.
function fullPath(rel) {
  const p = path.resolve(ROOT, String(rel || ''));
  return rel && p.startsWith(ROOT + path.sep) ? p : null;
}
// Free space on the disk holding the podcasts folder (Infinity if unknown).
function freeSpace() {
  try { fs.mkdirSync(ROOT, { recursive: true }); const s = fs.statfsSync(ROOT); return s.bavail * s.bsize; } catch { return Infinity; }
}

// ---------- The queue ----------

const queue = [];                 // "feedId/episodeId" waiting their turn
const active = new Map();         // "feedId/episodeId" → AbortController

// Ask for an episode to be downloaded.
function enqueue(feedId, epId) {
  const ep = store.episode(feedId, epId);
  if (!ep || ['done', 'queued', 'downloading'].includes(ep.status)) return;
  store.patchEpisode(feedId, epId, { status: 'queued', progress: 0, error: '' });
  queue.push(`${feedId}/${epId}`);
  pump();
}
// Start queued downloads while there's room.
function pump() {
  const max = Math.max(1, Math.min(6, Number(store.load().settings.concurrent) || 2));
  while (active.size < max && queue.length) {
    const [feedId, epId] = queue.shift().split('/');
    const ep = store.episode(feedId, epId);
    if (ep && ep.status === 'queued' && store.feed(feedId)) run(feedId, epId);
  }
}
// How many are downloading and waiting.
const counts = () => ({ active: active.size, waiting: queue.length });

// Download one episode.
async function run(feedId, epId) {
  const k = `${feedId}/${epId}`;
  const ac = new AbortController();
  active.set(k, ac);
  const f = store.feed(feedId);
  const ep = store.episode(feedId, epId);
  store.patchEpisode(feedId, epId, { status: 'downloading', progress: 0, received: 0, error: '' });
  let part = '';
  try {
    const res = await fetch(ep.url, { headers: { 'User-Agent': config.USER_AGENT }, redirect: 'follow', signal: ac.signal });
    if (!res.ok || !res.body) throw new Error(`The podcast's server answered ${res.status}.`);
    const total = Number(res.headers.get('content-length')) || ep.length || 0;
    if (freeSpace() < (total || 500e6) + 200e6) throw new Error('Not enough free disk space.');
    // Choose a file name: "<date> <title>.<ext>", with " (2)" if it's taken.
    const day = ep.date ? ep.date.slice(0, 10) + ' ' : '';
    const ext = extFor(res.headers.get('content-type'), res.url || ep.url, ep.type);
    const dir = path.join(ROOT, f.folder);
    fs.mkdirSync(dir, { recursive: true });
    const base = day + safeName(ep.title, 'Episode');
    let name = `${base}.${ext}`;
    for (let n = 2; fs.existsSync(path.join(dir, name)) || fs.existsSync(path.join(dir, name + '.part')); n++) name = `${base} (${n}).${ext}`;
    const dest = path.join(dir, name);
    part = dest + '.part';
    // Copy the download to the file, counting bytes for the progress bar.
    let received = 0;
    let lastReport = 0;
    const meter = new Transform({
      transform(chunk, _enc, done) {
        received += chunk.length;
        if (Date.now() - lastReport > 700) {
          lastReport = Date.now();
          store.patchEpisode(feedId, epId, { received, progress: total ? Math.min(99, Math.floor((received / total) * 100)) : 0 });
        }
        done(null, chunk);
      },
    });
    await pipeline(Readable.fromWeb(res.body), meter, fs.createWriteStream(part));
    fs.renameSync(part, dest);
    part = '';
    store.patchEpisode(feedId, epId, { status: 'done', file: path.join(f.folder, name), size: received, progress: 100, downloadedAt: new Date().toISOString() });
    store.log(`Downloaded \u201c${ep.title}\u201d (${f.title})`, 'ok');
    prune(feedId);
  } catch (e) {
    if (part) fs.rmSync(part, { force: true });
    if (ac.signal.aborted) store.patchEpisode(feedId, epId, { status: 'none', progress: 0, received: 0 });
    else {
      store.patchEpisode(feedId, epId, { status: 'error', error: e.message || String(e) });
      store.log(`Couldn't download \u201c${ep.title}\u201d (${f.title}): ${e.message}`, 'error');
    }
  } finally {
    active.delete(k);
    pump();
  }
}

// Stop a download, or take it out of the queue.
function cancel(feedId, epId) {
  const k = `${feedId}/${epId}`;
  const ac = active.get(k);
  if (ac) { ac.abort(); return; }
  const i = queue.indexOf(k);
  if (i >= 0) queue.splice(i, 1);
  const ep = store.episode(feedId, epId);
  if (ep && (ep.status === 'queued' || ep.status === 'error')) store.patchEpisode(feedId, epId, { status: 'none', progress: 0, error: '' });
}

// Delete an episode's downloaded file (the episode stays in the list).
function deleteFile(feedId, epId) {
  const ep = store.episode(feedId, epId);
  if (!ep) return;
  const p = fullPath(ep.file);
  if (p) fs.rmSync(p, { force: true });
  store.patchEpisode(feedId, epId, { status: 'none', file: '', size: 0, progress: 0 });
}

// "Keep the newest N downloads" for a podcast: delete older files beyond N.
function prune(feedId) {
  const f = store.feed(feedId);
  if (!f || !(f.keep > 0)) return;
  const done = store.episodeList(feedId).filter((e) => e.status === 'done');
  for (const ep of done.slice(f.keep)) {
    deleteFile(feedId, ep.id);
    store.log(`Removed the older download \u201c${ep.title}\u201d (${f.title} keeps ${f.keep})`);
  }
}

// After a restart: queued and interrupted downloads start again, and
// half-written ".part" files are cleared away.
function startup() {
  for (const f of store.feeds()) {
    const dir = path.join(ROOT, f.folder);
    try { for (const n of fs.readdirSync(dir)) if (n.endsWith('.part')) fs.rmSync(path.join(dir, n), { force: true }); } catch { /* no folder yet */ }
    for (const ep of store.episodeList(f.id)) {
      if (ep.status === 'queued' || ep.status === 'downloading') {
        store.patchEpisode(f.id, ep.id, { status: 'none' });
        enqueue(f.id, ep.id);
      }
      // A file someone deleted by hand: show the episode as not downloaded.
      if (ep.status === 'done' && !(fullPath(ep.file) && fs.existsSync(fullPath(ep.file)))) store.patchEpisode(f.id, ep.id, { status: 'none', file: '', size: 0 });
    }
  }
}

module.exports = { enqueue, cancel, deleteFile, prune, counts, startup, fullPath, uniqueFolder, safeName, freeSpace, ROOT };
