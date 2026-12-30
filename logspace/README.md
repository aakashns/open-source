# LogSpace

Publish a personal blog on your own domain. Write a quick update, share a photo set, or post a video from your browser. Readers can visit individual posts or subscribe via RSS.

Website: [logspace.aak.sh](https://logspace.aak.sh/)

![The public homepage of a sample LogSpace blog in dark mode](site/public/screenshots/home-dark.webp)

[Changelog](https://github.com/aakashns/aak.sh/releases?q=logspace-v&expanded=true) · [Earlier releases](https://github.com/aakashns/logspace/releases) · [Contributing](CONTRIBUTING.md)

## Deploy

You need a Linux server (Ubuntu or Debian, x64 or arm64), [Caddy](https://caddyserver.com/docs/install) installed, FFmpeg for automatic video posters (`sudo apt install ffmpeg`), and a domain pointing to the server. Open ports 80 and 443; keep port 44100 private.

```sh
curl -fsSL https://logspace.aak.sh/install.sh | sh
sudo logspace deploy example.com www.example.com
```

Replace the domains with yours. Deploy asks for an admin password, starts LogSpace, enables HTTPS, and redirects the second domain to the first. Releases currently include Linux x64 and ARM64 binaries. On macOS, follow the [local development instructions](#local-development).

## Publish

1. Open `https://example.com/admin` and log in.
2. Save your site title, URL, and description. Add a welcome message, logo, and icon if you like. Your site becomes public once these settings are saved.
3. Choose **New Post**, write something, add photos or a video if you like, and publish. Return to `/admin` to edit posts or change settings.

Write like a tweet, with **bold**, *italic*, and links that turn clickable on their own, and upload media directly. Every post has its own link; readers can follow along with RSS. Light and dark themes are built in.

In **Markdown** mode, choose **Add photos** or drop an image to append a line like `![mountain.jpg](mountain.jpg)`. Each upload adds a line at the end of the post, even if the image is already mentioned. Pasting an image from the clipboard gives it a random filename.

Keep images beside your local Markdown file. LogSpace serves them at `/posts/<id>/mountain.jpg` and includes them in email and RSS. External images like `![A mountain at sunset](https://example.com/mountain.jpg)` work too.

### Cross-post with Buffer

1. Create a [free Buffer account](https://buffer.com/pricing). In **Channels**, connect up to three accounts. LogSpace supports X, Instagram Business or Creator, and Substack Notes.
2. In [Buffer → Settings → API](https://publish.buffer.com/settings/api), create a personal key with `account:read`, `posts:read`, `posts:write`, `assets:read` and `assets:write` permissions. Copy it into **LogSpace → Admin → Integrations → Buffer** and select **Connect**. Use **Refresh** after changing channels in Buffer.
3. In **New Post**, review the checked destinations before selecting **Post**. Instagram needs a photo or video. Buffer fetches attachments from your public site, so make sure the site URL in **Branding** is reachable from the internet.
4. When Buffer confirms delivery and provides a link, everyone can open the social post from the icon beside the timestamp on the LogSpace post page. Check per-channel results under **Admin → Posts → Edit Post**. If delivery is uncertain, check Buffer before posting again. Edits and deletions in LogSpace leave social posts alone.

Opening **New Post** checks the Buffer key and saved channels. **Manage** opens the integration in a new tab. After reconnecting, reopen the composer to check again. Markdown articles share a title and link on X. Substack Notes is for short posts and media only.

LogSpace encrypts the saved key with your session secret. **Disconnect** removes it from LogSpace. You can also revoke it in Buffer.

### Publish Markdown articles to Substack

In **Admin → Integrations → Substack**, enter just the value of your `substack.sid` or `connect.sid` browser cookie. LogSpace selects your only publication automatically. If you administer several, choose one under **Publication** and click **Save**. Your primary publication is the default when available. You can change this later without re-entering the cookie. Each LogSpace site publishes to one Substack publication.

This unofficial integration uses your signed-in session and can break if Substack changes its editor. Treat the cookie like a password. LogSpace encrypts it with your session secret. **Disconnect** removes the saved copy.

In **New Post**, switch to **Markdown**. With **Substack** checked, **Post** publishes the full article and requests email and app inbox delivery to **all Substack subscribers**. Anyone also subscribed to LogSpace can receive both emails. The first heading becomes the title. LogSpace uploads inline images to Substack (up to 10 MB each) and converts tables to text rows.

The composer checks the session when it opens. If it has expired, use **Manage** to replace the cookie. Check delivery under **Edit Post**. Edits do not resend, and deleting a LogSpace post leaves Substack unchanged. If delivery is uncertain, check Substack before publishing again.

### Cross-post an older post

While signed in, open the post from its timestamp. Select **…** and choose **Post to Instagram**, **Post to Twitter**, or **Post to Substack**. Check the account or publication and select **Post**. The dialog shows the result and links to the published post when the platform returns its URL.

**Post to Substack** sends a Markdown article to the selected publication and emails its subscribers. Other posts become Notes. Cross-posting leaves the original date unchanged and sends no new LogSpace email. To publish another copy, choose the same platform again. The confirmation shows the last known link when available. **Post again** creates a new post even if the earlier one still exists. The icon beside the timestamp keeps its previous link until a new URL arrives.

## Updates and backups

```sh
sudo logspace upgrade              # Install the latest release
sudo logspace deploy               # Then restart with it (saved domains)
sudo logspace set-admin-password   # Change your password
sudo logspace turnstile off        # If Cloudflare Turnstile locks you out of /admin
journalctl -u logspace             # View server logs
logspace help                      # All commands and settings
```

Back up before upgrading. On the server, with `sqlite3` installed:

```sh
sudo sqlite3 /var/lib/logspace/app.sqlite ".backup '/root/logspace-backup.sqlite'"
sudo cp -a /var/lib/logspace/media /root/logspace-media-backup
```

Use a fresh destination for each backup, avoid publishing or deleting posts while backing up, and keep a copy off the server. Protect a copy of `/etc/logspace.env` too; it contains your admin secrets.

## Configuration

`logspace deploy` configures everything; change these only to run LogSpace another way. The server reads environment variables, which deploy puts in the service and, for the secrets and port, in `/etc/logspace.env` (readable only by root).

| Variable              | Default           | With `deploy`                  |
| --------------------- | ----------------- | ------------------------------ |
| `PORT`                | `44100`           | `44100`                        |
| `HOST`                | `::` (everywhere) | `127.0.0.1`, behind Caddy      |
| `DATABASE_PATH`       | `data/app.sqlite` | `/var/lib/logspace/app.sqlite` |
| `MEDIA_DIR`           | `data/media`      | `/var/lib/logspace/media`      |
| `CACHE_DIR`           | `data/cache`      | `/var/cache/logspace`          |
| `ADMIN_PASSWORD`      |                   | asked for by `deploy`          |
| `AUTH_SESSION_SECRET` |                   | generated                      |
| `TRUST_PROXY`         | off               | `1`                            |

Relative paths are from the working directory. `/admin` stays off until `ADMIN_PASSWORD` and `AUTH_SESSION_SECRET` are each at least 16 characters, and changing either logs everyone out. Set `TRUST_PROXY=1` only behind a proxy that overwrites `X-Forwarded-*` headers, like Caddy. Run only one server for each database and media folder. The cache holds link previews, which are fetched again if it's deleted.

## Security

Pages run no scripts but LogSpace's own, under a strict Content Security Policy, and what you write is escaped. The admin is one password, with sessions that last 30 days and end when you log out or change the password. Forms sent from other sites are refused. Uploads are typed by their extension and stored only under `MEDIA_DIR`, and unpublished posts' files aren't served. Link previews fetch only public addresses, and their images are re-encoded before they're served. [CONTRIBUTING.md](CONTRIBUTING.md#security) has the details.

## Local development

With Bun 1.5.0 or later, run the following from `logspace/` to start a temporary blog populated with sample posts.

```sh
cd platform
bun install
bun run dev:demo
```

The server prints the local address and admin password. Stop it with Ctrl-C to discard the demo data. See the [contributor guide](CONTRIBUTING.md) for tests, release builds, and website development.

## Contribute

[Report a bug](https://github.com/aakashns/aak.sh/issues) or read [CONTRIBUTING.md](CONTRIBUTING.md) to work on the app or website. Licensed under [MIT](LICENSE). Includes [Datastar](https://data-star.dev), © Star Federation, and icons from [Phosphor Icons](https://phosphoricons.com), © 2023 Phosphor Icons, both MIT licensed.
