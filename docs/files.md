# A guide to every file

Every source file starts with a header explaining its job, and the code is
commented line by line.

| File | What it does |
| --- | --- |
| `compose.yaml` | Docker Compose for any server: port 8088, `./data` and `./podcasts`. |
| `zimaos/compose.yaml` | The same for ZimaOS/CasaOS import; downloads the app code from the GitHub release; episodes go to `/DATA/Media/Podcasts`. |
| `Dockerfile` | `node:22-alpine` and the app code. Nothing else is needed. |
| `app/server.js` | The web server: every page and action, episode files with byte ranges, covers, progress and player position. Starts the checking timer. |
| `app/lib/config.js` | Settings from environment variables. |
| `app/lib/util.js` | HTML escaping, reading forms and cookies, responses, CSRF tokens, the home-network check, sizes, durations, ids. |
| `app/lib/store.js` | `longbourn.json` and the per-podcast episode files, written safely and in batches; the activity log. |
| `app/lib/xml.js` | A small, forgiving XML reader. |
| `app/lib/feed.js` | Downloads feeds (with ETag / Last-Modified) and reads RSS and Atom; searches Apple's podcast directory. |
| `app/lib/podcasts.js` | Subscribing, checking (and the timer), auto-download rules, unsubscribing, played/new marks, OPML. |
| `app/lib/downloads.js` | The download queue, file naming, "keep the newest N", deleting files, recovery after a restart. |
| `app/lib/art.js` | Fetches and caches covers. |
| `app/lib/signin.js` | Sign-in for people, shared with the other home apps: through the Accounts app when `ACCOUNTS_URL` is set (with a scrambled copy of the list, so sign-ins work while Accounts is off), else with WebMail accounts (with a 30-day offline fallback), else Podcasts's own admin password. Sign-ins are kept across restarts in `sessions.json` (hashed ids only). |
| `app/lib/views.js` | The HTML of every page. |
| `app/lib/icons.js` | The shared "Classic Live" icon set and app logos. |
| `app/public/classic.css` | The shared "Classic Live" theme. |
| `app/public/style.css` | This app's own styles. |
| `app/public/app.js` | Confirm questions, live progress bars, saving the player's position, reading OPML files. |
| `app/public/icons.js` | The icon set for the browser. |
| `app/public/dialog.js` | The shared "Are you sure?" and notice boxes, drawn inside the page in the classic look (the browser's own `confirm()` pop-ups don't show in some embedded browsers). Forms with `data-confirm` ask through it. |
| `app/public/icon.svg` | The app's icon (dashboard tile and browser tab). |
