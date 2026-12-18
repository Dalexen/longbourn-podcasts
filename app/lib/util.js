'use strict';
// ============================================================================
// util.js — small helpers: escaping HTML, reading request bodies, cookies,
// sending responses, CSRF tokens, who may connect, sizes and durations.
// ============================================================================
const crypto = require('crypto');

// Make text safe to put inside HTML by replacing the five special characters.
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Read a small request body (forms) into a string, refusing anything over `limit` bytes.
function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('Request too large'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
// Read an HTML form post into an object (`limit`: largest body accepted, in bytes).
async function readForm(req, limit) {
  return Object.fromEntries(new URLSearchParams(await readBody(req, limit)));
}

// "a=1; b=2" → { a: '1', b: '2' }
function parseCookies(h) {
  const out = {};
  for (const part of String(h || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

// Headers for the app's own pages: no sniffing, no framing by other sites,
// no referrer, scripts and pictures only from here. Audio and video may also
// stream from podcast hosts (for episodes that aren't downloaded yet).
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; media-src 'self' http: https:; frame-src 'none'",
};
function send(res, status, body, headers = {}) {
  res.writeHead(status, { ...SECURITY_HEADERS, ...headers });
  res.end(body);
}
function html(res, body, status = 200) {
  // Pages leave <!--signin--> in their header for "name · Sign out" (set by the server).
  if (res.signinHeader !== undefined) body = String(body).replace('<!--signin-->', res.signinHeader);
  send(res, status, body, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
}
function json(res, obj, status = 200) {
  send(res, status, JSON.stringify(obj), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
}
function redirect(res, loc) {
  send(res, 303, '', { Location: loc });
}

// Constant-time comparison of two strings.
function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// CSRF protection: a random token in a cookie, which every form and button
// must send back. Another website can't read our cookie, so it can't forge it.
function csrfToken(req, res) {
  let t = parseCookies(req.headers.cookie).lp_csrf;
  if (!t || !/^[A-Za-z0-9_-]{20,}$/.test(t)) {
    t = crypto.randomBytes(18).toString('base64url');
    res.setHeader('Set-Cookie', `lp_csrf=${t}; Path=/; SameSite=Strict; HttpOnly`);
  }
  return t;
}
function csrfOk(req, value) {
  const t = parseCookies(req.headers.cookie).lp_csrf;
  return Boolean(t && value && safeEqual(t, value));
}

// Where a request came from.
function clientIp(req) {
  return (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
}
// True for home-network, loopback and VPN (Tailscale 100.64.0.0/10) addresses.
function isPrivate(ip) {
  return /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|169\.254\.)/.test(ip)
    || ip === '::1' || /^f[cd][0-9a-f]{2}:/i.test(ip) || /^fe80:/i.test(ip);
}

// "1.2 GB", "340 MB", "12 KB"
function fmtSize(n) {
  if (!n) return '0 KB';
  if (n < 1e6) return Math.max(1, Math.round(n / 1e3)) + ' KB';
  if (n < 1e9) return (n / 1e6).toFixed(n < 1e7 ? 1 : 0) + ' MB';
  return (n / 1e9).toFixed(2) + ' GB';
}

// "1:02:03" or "12:34" from a number of seconds ('' if unknown).
function fmtDuration(sec) {
  sec = Math.round(Number(sec) || 0);
  if (!sec) return '';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = String(sec % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

// A short random id, such as the ones given to podcasts (letters and digits only).
const newId = () => crypto.randomBytes(6).toString('hex');
// True for ids this app makes (checked before an id goes into a file path).
const isId = (s) => /^[0-9a-f]{12}$/.test(String(s));

module.exports = { esc, readBody, readForm, parseCookies, send, html, json, redirect, csrfToken, csrfOk, clientIp, isPrivate, fmtSize, fmtDuration, newId, isId, SECURITY_HEADERS };
