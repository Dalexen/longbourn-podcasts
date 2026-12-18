# Longbourn Podcasts

A podcast downloader for your own server. Subscribe to podcasts by searching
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
- A classic late-2000s look (the "Classic Live" theme shared with [Pemberley WebMail](https://github.com/Dalexen/pemberley-webmail), [Netherfield NetBoot](https://github.com/Dalexen/netherfield-netboot) and [Rosings Arcade](https://github.com/Dalexen/rosings-arcade)).
- Plain Node.js with no npm packages; every line is commented.

## Install with Docker Compose

```bash
git clone https://github.com/Dalexen/longbourn-podcasts.git
cd longbourn-podcasts
docker compose up -d
```

Open `http://<server>:8088` and add a podcast. Episodes appear in `./podcasts`.

## Install on ZimaOS or CasaOS

App Store › Custom install › **Import**, paste [zimaos/compose.yaml](zimaos/compose.yaml), Install.
Episodes are saved in `/DATA/Media/Podcasts`.

## Who can use it

There is no password: anyone who can reach the server can use it. So it
**only answers home-network and VPN addresses** (192.168.x.x, 10.x.x.x,
172.16–31.x.x, and Tailscale's 100.64–127.x.x). To listen away from home,
use a VPN such as [Tailscale](https://tailscale.com/). Don't forward port
8088 from your router.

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
| `ALLOW_PUBLIC` | `false` | `true` answers any address. Only behind your own sign-in. |
| `DIRECTORY_URL` | Apple's search | The podcast directory used by "Find a podcast". |

## Documentation

- [docs/how-it-works.md](docs/how-it-works.md): feeds, checking, downloading, files and the player.
- [docs/files.md](docs/files.md): a guide to every file.

## License

MIT, see [LICENSE](LICENSE). Podcasts belong to their creators; download
them for your own listening.
