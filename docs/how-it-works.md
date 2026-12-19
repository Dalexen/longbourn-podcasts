# How Podcasts works (codename Longbourn)

## Feeds

A podcast is an RSS feed: an XML file listing its episodes, newest first,
each with an **enclosure**, the address of its audio or video file. Apple's
`itunes:` additions add the cover, author, duration, and season and episode
numbers. A few podcasts use Atom instead, where the file is a
`<link rel="enclosure">`. Podcasts reads both (and RSS 1.0).

The XML reader (`lib/xml.js`) is deliberately forgiving, because real feeds
often break the rules: HTML entities such as `&nbsp;` in XML, tags left open,
the wrong character set declared. Descriptions are turned into plain text
(paragraphs and bullet points kept, web addresses made into links when
shown), so nothing from a feed can run code on your pages.

Each episode gets a stable id from its `guid`, or its file address if it has
none, so episodes are recognised again on every check even if the podcast
edits their titles.

## Finding podcasts

**Find a podcast** searches Apple's public directory
(`itunes.apple.com/search?media=podcast`), which needs no account or key and
lists nearly every podcast, including its feed address. Subscribing only
uses the feed; nothing else is sent to Apple. Covers in the results are
fetched through the app from Apple's picture servers only.

## Checking for new episodes

Every few minutes the app looks for podcasts not checked within the interval
you chose (default one hour) and checks them one at a time. It sends the
`ETag` and `Last-Modified` the podcast's server gave last time, so an
unchanged feed answers "304 Not Modified" with no body.

Episodes not seen before are marked **new** and appear under **New
episodes**. Opening, playing or marking an episode as played clears the
mark.

## Downloading

Per podcast, **Download by itself** is one of:

| Choice | What happens |
| --- | --- |
| Nothing | Only what you download yourself. |
| New episodes | Each new episode as it's found (at most five at once, in case a podcast re-numbers its whole feed). When you subscribe, the newest episode. |
| Every episode | The whole back catalogue, then each new one. |

and **Keep** limits how many downloads to keep: when a new one finishes, the
oldest beyond that number are deleted.

Downloads run a few at a time (Settings › Downloads at the same time). Each
is written as `<name>.part` and renamed when complete. Files are named:

```
<podcasts folder>/<Podcast title>/<YYYY-MM-DD> <Episode title>.<ext>
```

with characters that Windows, macOS or Linux don't allow in names replaced,
and ` (2)` added if a name is taken. The extension comes from the file's
address, or its type if the address doesn't have one.

After a restart, unfinished downloads start again, and an episode whose file
was deleted by hand shows as not downloaded.

## Listening

The episode page plays the downloaded file from your server, with seeking
(the server supports byte ranges). An episode that isn't downloaded streams
from the podcast's own server. Every ten seconds of listening, and when you
pause or leave, the position is saved; next time it carries on from there.
Reaching the end marks the episode as played.

## OPML

OPML is the list format every podcast app uses to move subscriptions.
**Export** gives a file of your subscriptions; **Import** reads one and
subscribes to each feed in the background (watch **Activity**). Imported
podcasts can download nothing, or just their newest episode.

## Your data

| Path | What's there |
| --- | --- |
| `/data/longbourn.json` | Settings, the podcast list, the activity log. |
| `/data/feeds/<id>.json` | Each podcast's episodes, with download, played and position state. |
| `/data/art/` | Covers (fetched once; up to 20 MB each, since some feeds use very large pictures). A cover that can't be fetched is noted on the Activity page with the reason. |
| `/data/signin.json`, `/data/sessions.json` | Remembered sign-ins (hashes), and who is signed in, so restarting or updating doesn't sign anyone out (only a SHA-256 of each session id is kept). |
| `/podcasts/` | The episode files. |

Unsubscribing can keep or delete a podcast's downloads.

## Signing in with Accounts

When `ACCOUNTS_URL` is set, `lib/signin.js` checks sign-ins with the Accounts app first:

1. **Joining.** Podcasts makes an id and a random key, keeps them in `signin.json`
   (readable by this app only) and asks to join (`POST /api/apps/join`), sending only a
   SHA-256 of the key. The administrator presses **Allow** on Accounts' Apps page. Until
   then, the sign-in page says so and Podcasts uses WebMail (or its own password) as before.
2. **Checking a sign-in.** `POST /api/auth/check` with the user name and password, and the
   key as `Authorization: Bearer <id>.<key>`. Accounts answers whether the password is
   right and what the person may do in Podcasts: use it, administer it, or nothing.
3. **The copy.** Every five minutes (every minute while waiting to be allowed), Podcasts
   copies the people who may use it (`GET /api/directory`): user names, other names
   (email address, aliases), names, roles and scrypt verifiers, never passwords. People
   who were removed, turned off or lost access are signed out.
4. **Accounts off.** If Accounts can't be reached, sign-ins are checked against the copy,
   so the same user names and passwords keep working. People who aren't on the copy aren't
   let in through WebMail either.

