'use strict';
// ============================================================================
// art.js — podcast cover pictures, fetched once and kept in /data/art, so
// your browser only ever talks to your own server.
//   • A subscribed podcast's cover:   art/<feed id>
//   • Covers in directory search results (Apple's picture server only):
//     art/dir-<hash>, trimmed once there are more than 500.
// ============================================================================
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('./config');
const store = require('./store');

const DIR = path.join(config.DATA_DIR, 'art');
const MAX = 20 * 1024 * 1024;          // covers bigger than 20 MB are refused (some feeds use huge ones)
const misses = new Map();              // address → when it last failed (retry after an hour)
const inflight = new Map();            // file → the fetch in progress

// Fetch a picture into `file`. Returns { file, type } or null.
// `label` (a podcast's name) is given for subscribed podcasts' covers, so a
// failure is written to the Activity page with its reason.
async function fetchPicture(url, file, label) {
  if (!/^https?:\/\//i.test(url || '')) return null;
  if (Date.now() - (misses.get(url) || 0) < 3600e3) return null;
  if (inflight.has(file)) return inflight.get(file);
  const job = (async () => {
    try {
      let res;
      try {
        res = await fetch(url, {
          // Say which picture types we can use; some picture servers choose the format from this.
          headers: { 'User-Agent': config.USER_AGENT, Accept: 'image/webp,image/png,image/jpeg,image/gif;q=0.9,*/*;q=0.5' },
          redirect: 'follow',
          signal: AbortSignal.timeout(30000),
        });
      } catch (e) {
        throw new Error(`couldn't reach ${new URL(url).host} (${e.cause ? e.cause.code || e.cause.message : e.message})`);
      }
      const type = (res.headers.get('content-type') || '').split(';')[0].trim();
      if (!res.ok) throw new Error(`the picture server answered ${res.status}`);
      if (!/^image\/(jpeg|png|gif|webp)$/.test(type)) throw new Error(`it isn't a picture type browsers show everywhere (${type || 'no type given'})`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > MAX) throw new Error(`it is too large (${Math.round(buf.length / 1048576)} MB)`);
      fs.mkdirSync(DIR, { recursive: true });
      fs.writeFileSync(file, buf);
      fs.writeFileSync(file + '.type', type);   // remember its type for serving
      return { file, type };
    } catch (e) {
      misses.set(url, Date.now());
      if (label) store.log(`Couldn't get the cover picture of ${label}: ${e.message}. Trying again in an hour.`, 'error');
      return null;
    } finally {
      inflight.delete(file);
    }
  })();
  inflight.set(file, job);
  return job;
}
// A cached picture, if there is one.
function cached(file) {
  try { return { file, type: fs.readFileSync(file + '.type', 'utf8') }; } catch { return null; }
}

// A subscribed podcast's cover. Returns { file, type } or null.
async function feedArt(feedId) {
  const f = store.feed(feedId);
  if (!f) return null;
  const file = path.join(DIR, feedId);
  return cached(file) || fetchPicture(f.image, file, f.title);
}
// Forget a podcast's cover (it changed, or the podcast was removed).
function forget(feedId) {
  const file = path.join(DIR, feedId);
  fs.rmSync(file, { force: true });
  fs.rmSync(file + '.type', { force: true });
}

// A cover from a directory search result. Only Apple's picture servers are
// fetched, so this can't be used to make the server visit other addresses.
async function directoryArt(url) {
  if (!/^https:\/\/is\d+-ssl\.mzstatic\.com\//.test(url || '')) return null;
  const file = path.join(DIR, 'dir-' + crypto.createHash('sha1').update(url).digest('hex').slice(0, 20));
  const hit = cached(file);
  if (hit) return hit;
  const got = await fetchPicture(url, file);
  if (got) prune();
  return got;
}
// Keep at most 500 search-result covers, deleting the oldest.
function prune() {
  let names;
  try { names = fs.readdirSync(DIR).filter((n) => n.startsWith('dir-') && !n.endsWith('.type')); } catch { return; }
  if (names.length <= 500) return;
  const old = names.map((n) => ({ n, t: fs.statSync(path.join(DIR, n)).mtimeMs })).sort((a, b) => a.t - b.t).slice(0, names.length - 500);
  for (const { n } of old) { fs.rmSync(path.join(DIR, n), { force: true }); fs.rmSync(path.join(DIR, n + '.type'), { force: true }); }
}

module.exports = { feedArt, forget, directoryArt };
