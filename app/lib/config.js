'use strict';
// ============================================================================
// config.js — every setting Podcasts (codename Longbourn) reads from its environment.
// All are optional.
// ============================================================================

// An environment variable, trimmed, or a default.
function env(name, fallback = '') {
  const v = process.env[name];
  return v === undefined || v.trim() === '' ? fallback : v.trim();
}

module.exports = {
  APP_NAME: env('APP_NAME', 'Podcasts'),                  // name in the header
  // WebMail's address, for signing in with WebMail accounts (e.g.
  // http://192.168.12.147:8085). Empty = Podcasts has its own admin password.
  WEBMAIL_URL: env('WEBMAIL_URL', ''),
  ACCOUNTS_URL: env('ACCOUNTS_URL', ''),                    // the Accounts app's address, for signing in with home accounts (checked before WEBMAIL_URL)
  DATA_DIR: env('DATA_DIR', '/data'),                      // subscriptions, settings, artwork
  PODCAST_DIR: env('PODCAST_DIR', '/podcasts'),            // downloaded episodes: <podcast>/<date> <title>.mp3
  // Where people find the episode files on the server itself (shown on the pages).
  PODCAST_DIR_HINT: env('PODCAST_DIR_HINT', env('PODCAST_DIR', '/podcasts')),
  WEB_PORT: Number(env('WEB_PORT', '8088')),               // the pages
  ALLOW_PUBLIC: env('ALLOW_PUBLIC', 'false') === 'true',   // false: only home network and VPN addresses may connect
  // Apple's public podcast directory, used by "Find a podcast".
  DIRECTORY_URL: env('DIRECTORY_URL', 'https://itunes.apple.com/search'),
  USER_AGENT: 'LongbournPodcasts/1.0 (+https://github.com/Dalexen/longbourn-podcasts)', // identifies us to podcast hosts
};
