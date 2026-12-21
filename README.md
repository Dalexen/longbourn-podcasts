# Longbourn Podcasts

**Podcasts** (codename Longbourn) is a podcast downloader for your own server. Subscribe to podcasts by searching
for them or pasting their RSS feed, and new episodes download by themselves
into ordinary folders that any other app can use. Listen in the browser, and
it remembers where you stopped.

- **Find podcasts** by name (Apple's public podcast directory) or paste any RSS or Atom feed address.
- **New episodes** collect in one list, like an inbox, with a count beside each podcast.
- **Downloads by itself**: per podcast, choose nothing, new episodes, or the whole back catalogue, and how many to keep.
- **Plain files**, one folder per podcast: `Podcasts/<Podcast>/<2026-12-17> <Episode title>.mp3`, ready for a media server or a shared folder.
- **Listen in the browser** with your place remembered; episodes that aren't downloaded can be streamed.
- **OPML** import and export, to move subscriptions from or to any other podcast app.
- Polite to podcast hosts: feeds are only re-downloaded when they've changed (ETag / Last-Modified).
- **Sign in with WebMail**: everyone uses their [WebMail](https://github.com/Dalexen/pemberley-webmail) account; settings and imports are for `admin` (the WebMail admin password). Without WebMail, Podcasts has its own admin password.
- A classic late-2000s look (the "Classic Live" theme shared with [WebMail](https://github.com/Dalexen/pemberley-webmail), [NetBoot](https://github.com/Dalexen/netherfield-netboot), [Arcade](https://github.com/Dalexen/rosings-arcade), [Wiki](https://github.com/Dalexen/lambton-wiki) and [Network](https://github.com/Dalexen/meryton-network)).
- Plain Node.js with no npm packages; every line is commented.


## What's new in 1.3.0

- **Updates itself**: an Updates page for administrators checks GitHub for new releases, installs one with a click, and can install them by itself at night (3–5 a.m.).
- **Remember this computer**: a box on the sign-in page keeps you signed in on that device for 30 days.

## Install with Docker Compose

```bash
git clone https://github.com/Dalexen/longbourn-podcasts.git
cd longbourn-podcasts
docker compose up -d
```

Open `http://<server>:8088` and add a podcast. Episodes appear in `./podcasts`.

## Install on ZimaOS or CasaOS

App Store › Custom install › **Import**, paste [zimaos/compose.yaml](zimaos/compose.yaml), set
`WEBMAIL_URL` to your WebMail's address (or leave it empty), Install.
Episodes are saved in `/DATA/Media/Podcasts`.

## Who can use it

Everyone signs in. With `WEBMAIL_URL` set, that's their WebMail user name and
password (Podcasts asks WebMail, and remembers a hash for 30 days so it keeps
working while WebMail is down); the administrator signs in as **admin** with
the WebMail admin password and is the only one who can change settings or
import a subscription list. Everyone shares the same podcasts. Without
`WEBMAIL_URL`, Podcasts asks for its own admin password on first visit.

It also **only answers home-network and VPN addresses** (192.168.x.x, 10.x.x.x,
172.16–31.x.x, and Tailscale's 100.64–127.x.x). To listen away from home,
use a VPN such as [Tailscale](https://tailscale.com/). Don't forward port
8088 from your router.

## Home accounts

With the [Accounts](https://github.com/Dalexen/gracechurch-accounts) app, set `ACCOUNTS_URL` to its
address (for example `http://192.168.1.20:8094`) and press **Allow** next to Podcasts on
Accounts' Apps page. People then sign in with their home account, and Accounts decides who
may use Podcasts and who is an administrator here. Podcasts keeps a scrambled copy of the list, so
sign-ins keep working while Accounts is off. Without `ACCOUNTS_URL`, Podcasts works as
described above.

## Settings

In the app (**Settings**): how often to check for new episodes (default every
hour), how many downloads run at once, and what new subscriptions download by
themselves. Per podcast: what downloads by itself and how many to keep.

As environment variables, all optional:

| Variable | Default | What it does |
| --- | --- | --- |
| `WEB_PORT` | `8088` | Port for the pages. |
| `DATA_DIR` | `/data` | Subscriptions, settings, covers. |
| `PODCAST_DIR` | `/podcasts` | Where episodes are saved. |
| `PODCAST_DIR_HINT` | `PODCAST_DIR` | The same folder as people see it on the server (shown on the pages). |
| `ACCOUNTS_URL` | (none) | The Accounts app's address, to sign in with home accounts (checked before `WEBMAIL_URL`). |
| `WEBMAIL_URL` | *(empty)* | WebMail's address, to sign in with WebMail accounts. Empty: Podcasts has its own admin password. |
| `ALLOW_PUBLIC` | `false` | `true` answers any address (not recommended). |
| `DIRECTORY_URL` | Apple's search | The podcast directory used by "Find a podcast". |

## Documentation

- [docs/how-it-works.md](docs/how-it-works.md): feeds, checking, downloading, files and the player.
- [docs/files.md](docs/files.md): a guide to every file.

## The other home apps

**On its own.** Without `ACCOUNTS_URL` or `WEBMAIL_URL`, Podcasts needs
nothing else: the first visit shows a welcome screen that says what it
does, and offers two ways to start: choose a password for its
administrator (then a short list of where to start), or type the address of
your Accounts app to sign in with home accounts.

**With Accounts.** People added in Accounts with a one-time password choose
their own password right on Podcasts's sign-in page, at their first sign-in.

Podcasts shares the "Classic Live" look and the home accounts with [Pemberley WebMail](https://github.com/Dalexen/pemberley-webmail), [Gracechurch Accounts](https://github.com/Dalexen/gracechurch-accounts), [Netherfield NetBoot](https://github.com/Dalexen/netherfield-netboot), [Rosings Arcade](https://github.com/Dalexen/rosings-arcade), [Lambton Wiki](https://github.com/Dalexen/lambton-wiki), [Meryton Network](https://github.com/Dalexen/meryton-network), [Hunsford Backups](https://github.com/Dalexen/hunsford-backups) and [Kympton Virtual Machines](https://github.com/Dalexen/kympton-vms).
Your own apps can sign people in with the same accounts through the
[Accounts API](https://github.com/Dalexen/gracechurch-accounts-api).

## License

MIT, see [LICENSE](LICENSE). Podcasts belong to their creators; download
them for your own listening.
