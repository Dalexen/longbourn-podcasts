'use strict';
// ============================================================================
// feed.js — downloads a podcast feed and reads it.
//
// Understands RSS 2.0 (what nearly every podcast uses, with Apple's "itunes:"
// additions), Atom, and RSS 1.0. Each episode's audio or video file is its
// "enclosure". Feeds are fetched politely: we send back the ETag and
// Last-Modified the server gave us last time, so an unchanged feed costs
// almost nothing ("304 Not Modified").
// ============================================================================
const crypto = require('crypto');
const config = require('./config');
const xml = require('./xml');

const MAX_FEED = 30 * 1024 * 1024;   // refuse feeds bigger than 30 MB

// Download a feed. Returns { notModified: true } or { text, etag, lastModified, url }.
async function fetchFeed(url, { etag, lastModified } = {}) {
  if (!/^https?:\/\//i.test(url)) throw new Error('A feed address must start with http:// or https://');
  const headers = { 'User-Agent': config.USER_AGENT, Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8' };
  if (etag) headers['If-None-Match'] = etag;
  if (lastModified) headers['If-Modified-Since'] = lastModified;
  const res = await fetch(url, { headers, redirect: 'follow', signal: AbortSignal.timeout(30000) });
  if (res.status === 304) return { notModified: true };
  if (!res.ok) throw new Error(`The podcast's server answered ${res.status} ${res.statusText}`.trim());
  if (Number(res.headers.get('content-length')) > MAX_FEED) throw new Error('The feed is too large.');
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_FEED) throw new Error('The feed is too large.');
  // Feeds are almost always UTF-8; honour an XML declaration that says otherwise (Latin-1 is the usual one).
  const head = buf.subarray(0, 200).toString('latin1');
  const enc = /encoding=["']([\w-]+)["']/i.exec(head);
  const text = enc && /^(iso-8859-1|latin1|windows-1252)$/i.test(enc[1]) ? buf.toString('latin1') : buf.toString('utf8');
  return { text, etag: res.headers.get('etag') || '', lastModified: res.headers.get('last-modified') || '', url: res.url || url };
}

// ---------- Small readers ----------

// "1:02:03", "62:03" or "3723" → seconds.
function parseDuration(s) {
  s = String(s || '').trim();
  if (!s) return 0;
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s));
  const parts = s.split(':').map(Number);
  if (parts.some(Number.isNaN)) return 0;
  return parts.reduce((total, p) => total * 60 + p, 0);
}
// A date as ISO text, or '' if it can't be read.
function parseDate(s) {
  const t = Date.parse(String(s || '').trim());
  return Number.isNaN(t) ? '' : new Date(t).toISOString();
}
// HTML (as found in descriptions) → plain text with line breaks kept.
function htmlToText(s) {
  return xml.decode(String(s || '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h\d)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\u2022 ')
    .replace(/<[^>]+>/g, ''))
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
// A stable id for an episode: from its guid, else its file address, else its title and date.
function episodeId(guid, url, title, date) {
  return crypto.createHash('sha1').update(guid || url || `${title}|${date}`).digest('hex').slice(0, 12);
}
// Resolve a possibly relative address against the feed's address; '' if it isn't http(s).
function absolute(u, base) {
  try { const x = new URL(String(u || '').trim(), base); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch { return ''; }
}

// ---------- Reading a feed ----------

// Parse feed text. Returns { title, author, description, link, image, episodes: [...] }, newest first.
function parseFeed(text, feedUrl) {
  const root = xml.parse(text);
  const { child, children, find, textOf } = xml;
  const atom = find(root, 'feed');
  const channel = find(root, 'channel');
  if (!channel && !atom) throw new Error('This address isn\'t a podcast feed (no RSS or Atom found).');

  if (channel) {
    // RSS 2.0 keeps items inside <channel>; RSS 1.0 puts them beside it.
    const parent = channel.children.some((c) => c.name === 'item') ? channel : (find(root, 'rdf:rdf') || root);
    const items = children(parent, 'item');
    const itunesImage = child(channel, 'itunes:image');
    const show = {
      title: textOf(child(channel, 'title')) || feedUrl,
      author: textOf(child(channel, 'itunes:author', 'author', 'dc:creator', 'managingeditor')),
      description: htmlToText(textOf(child(channel, 'itunes:summary', 'description'))),
      link: absolute(textOf(child(channel, 'link')), feedUrl),
      image: absolute((itunesImage && itunesImage.attrs.href) || textOf(child(child(channel, 'image'), 'url')), feedUrl),
    };
    show.episodes = items.map((it) => {
      const enc = child(it, 'enclosure') || child(it, 'media:content');
      const url = absolute(enc && enc.attrs.url, feedUrl);
      const title = textOf(child(it, 'title')) || '(untitled episode)';
      const date = parseDate(textOf(child(it, 'pubdate', 'dc:date')));
      const guid = textOf(child(it, 'guid'));
      const img = child(it, 'itunes:image');
      return {
        id: episodeId(guid, url, title, date),
        title,
        date,
        description: htmlToText(textOf(child(it, 'content:encoded')) || textOf(child(it, 'description', 'itunes:summary'))).slice(0, 8000),
        link: absolute(textOf(child(it, 'link')), feedUrl),
        url,
        type: (enc && enc.attrs.type) || '',
        length: Number(enc && (enc.attrs.length || enc.attrs.filesize)) || 0,
        duration: parseDuration(textOf(child(it, 'itunes:duration'))),
        image: absolute(img && img.attrs.href, feedUrl),
        season: Number(textOf(child(it, 'itunes:season'))) || 0,
        episode: Number(textOf(child(it, 'itunes:episode'))) || 0,
      };
    }).filter((e) => e.url);              // an episode without a file isn't much use
    show.episodes.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    return show;
  }

  // Atom.
  const linkOf = (el, rel) => children(el, 'link').find((l) => (l.attrs.rel || 'alternate') === rel);
  const logo = child(atom, 'logo', 'icon', 'itunes:image');
  const show = {
    title: textOf(child(atom, 'title')) || feedUrl,
    author: textOf(child(child(atom, 'author'), 'name')),
    description: htmlToText(textOf(child(atom, 'subtitle'))),
    link: absolute((linkOf(atom, 'alternate') || { attrs: {} }).attrs.href, feedUrl),
    image: absolute(logo && (logo.attrs.href || textOf(logo)), feedUrl),
  };
  show.episodes = children(atom, 'entry').map((en) => {
    const enc = linkOf(en, 'enclosure');
    const url = absolute(enc && enc.attrs.href, feedUrl);
    const title = textOf(child(en, 'title')) || '(untitled episode)';
    const date = parseDate(textOf(child(en, 'published', 'updated')));
    return {
      id: episodeId(textOf(child(en, 'id')), url, title, date),
      title,
      date,
      description: htmlToText(textOf(child(en, 'content', 'summary'))).slice(0, 8000),
      link: absolute((linkOf(en, 'alternate') || { attrs: {} }).attrs.href, feedUrl),
      url,
      type: (enc && enc.attrs.type) || '',
      length: Number(enc && enc.attrs.length) || 0,
      duration: parseDuration(textOf(child(en, 'itunes:duration'))),
      image: '', season: 0, episode: 0,
    };
  }).filter((e) => e.url);
  show.episodes.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return show;
}

// ---------- Apple's podcast directory ----------

// Search Apple's public podcast directory by name. Returns [{ title, author, feedUrl, artwork, genre, count }].
async function searchDirectory(term) {
  const u = `${config.DIRECTORY_URL}?${new URLSearchParams({ media: 'podcast', entity: 'podcast', limit: '30', term: String(term).slice(0, 100) })}`;
  const res = await fetch(u, { headers: { 'User-Agent': config.USER_AGENT }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`The podcast directory answered ${res.status}.`);
  const data = await res.json();
  return (data.results || []).filter((r) => r.feedUrl).map((r) => ({
    title: r.collectionName || r.trackName || '',
    author: r.artistName || '',
    feedUrl: r.feedUrl,
    artwork: r.artworkUrl100 || r.artworkUrl60 || '',
    genre: r.primaryGenreName || '',
    count: r.trackCount || 0,
  }));
}

module.exports = { fetchFeed, parseFeed, searchDirectory, htmlToText, parseDuration };
