# aak.sh on rembox

The user services here run Caddy on 127.0.0.1:44180, the dui release on
127.0.0.1:44200, Do Not reminders on 127.0.0.1:44201, and an outbound Cloudflare Tunnel. The shared [Caddyfile](Caddyfile)
routes by hostname and serves only individual public directories or the two local
backends. It's independent of the system Caddy service and replaces the per-site
Caddyfiles for this host. The personal site at aakashns.com is hosted separately.

## Update

Run as the deployment user after the PR merges. Keep the production checkout
on `main` and preview unmerged changes from a development checkout.

```sh
cd ~/prod/open-source
test "$(git branch --show-current)" = main &&
  test -z "$(git status --porcelain)" &&
  git pull --ff-only origin main
```

Static files go live on pull. For LogSpace or writui changes, rebuild the
corresponding output from the repo root. The builds replace their output
directories, so expect a brief gap while rebuilding.

```sh
(cd logspace/site && bun install --frozen-lockfile && bun run build)
bash writui/site/build.sh
```

For Do Not reminder changes, use Node 24.2+ and the user service below. Its private systemd state directory holds SQLite subscriptions and the generated Web Push signing key. Keep the directory across updates. Losing the signing key requires subscribing again.

```sh
(cd donot/reminders && npm ci --omit=dev --ignore-scripts)
install -Dm644 -t ~/.config/systemd/user www/deploy/aak-donot.service
systemctl --user daemon-reload
systemctl --user enable aak-donot
systemctl --user restart aak-donot
```

For a new dui release, install the published binary and restart the user service.

```sh
DUI_VERSION=$(jq -r .version dui/site/package.json) DUI_INSTALL_DIR="$HOME/bin" sh dui/site/public/install.sh
systemctl --user restart aak-dui
```

After Caddyfile edits, run `caddy validate --config www/deploy/Caddyfile`
before `systemctl --user restart aak-sites`. After service edits, reinstall
the units as below, reload systemd and restart the affected services.

Run `bash www/deploy/check.sh` from the repo root on the host. To roll back,
merge a revert PR and repeat the affected steps. If Cloudflare still
serves an old asset, purge that URL from the zone cache.

For `donot.aak.sh`, keep a Cloudflare Cache Rule matching only that hostname
with cache eligibility set to **Bypass cache** and browser TTL set to **Respect
origin**. Purge that hostname when switching from a cached deployment.
The checks above verify the public and origin `no-store` headers.

## First installation

1. Set up a rembox user with lingering enabled. Install cloudflared in
   `~/bin` and [Caddy's stable Debian/Ubuntu package](https://caddyserver.com/docs/install#debian-ubuntu-raspbian)
   for `/usr/bin/caddy`. The package starts a system service. On a fresh host,
   disable it with `sudo systemctl disable --now caddy` because `aak-sites`
   runs its own instance.

   Clone only main, then run the two builds, Do Not setup and the dui install
   command above from the repo root.

   ```sh
   git clone --branch main --single-branch --no-tags https://github.com/aakashns/open-source.git ~/prod/open-source
   git -C ~/prod/open-source config pull.ff only
   ```
2. Create a remotely managed Cloudflare Tunnel. Save the token in
   `~/.config/aak-sites/tunnel-token` with mode 600. Route each exact hostname
   in the Caddyfile to `http://127.0.0.1:44180`, keeping the original Host.
   End the ingress list with `http_status:404`.
3. From the repo root, run the following commands.

```sh
caddy validate --config www/deploy/Caddyfile
install -Dm644 -t ~/.config/systemd/user www/deploy/*.service
systemctl --user daemon-reload
systemctl --user enable --now aak-dui aak-sites aak-tunnel
bash www/deploy/check.sh --local
```

4. Record current DNS targets for rollback. Point the exact hostnames at the
   tunnel with proxied CNAME records. Check HTTPS with `bash www/deploy/check.sh`
   once DNS propagates. Keep the previous origin available during the change.
