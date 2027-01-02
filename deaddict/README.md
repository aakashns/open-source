# Deaddict

Block YouTube, Hacker News or Lobsters in Chrome or Safari, or hide individual distractions.

[Add to Chrome](https://chromewebstore.google.com/detail/deaddict/pebkiaddpejebocpdmbajdadpmegoohp) · [Website](https://deaddict.aak.sh/)

For iPhone and Mac, follow the [Safari setup, testing and App Store guide](safari/README.md).

## Local development in Chrome

1. Clone this repository or download and extract `deaddict.zip` from a [Deaddict release](https://github.com/aakashns/aak.sh/releases?q=deaddict).
2. Open `chrome://extensions` and enable **Developer mode** in the top right.
3. Click **Load unpacked** and select the folder containing `manifest.json`. For the ZIP, choose the extracted folder. For the repository, choose `deaddict/extension`.
4. Pin Deaddict from Chrome’s Extensions menu. Deaddict attaches to open tabs on all three sites automatically.
5. Click the Deaddict icon. Select a site to change its controls. Red switches are on. Changes apply immediately.

To update, replace the files in the same folder, click **Reload** on Deaddict’s card in `chrome://extensions`. When upgrading from 0.1.0, refresh existing YouTube tabs once to clear old styles.

With Playwright and its Chromium browser installed, run `node --test deaddict/test-extension.cjs` from the repository root. The tests use temporary browser profiles and local fixtures for all three sites. They also run on pull requests.

The background worker tracks one active timer across all windows. A visible page connects while its timer is enabled and renders the total locally each second. The worker saves elapsed time every 15 seconds and when the active timer changes. It finishes saving the previous interval before starting the next one.

## Defaults and daily timers

Every switch starts on, including **Block**. Each site opens on a black screen and YouTube playback stops. Turn off **Block** for a site to return to your original tabs and adjust its other switches. **Restore Defaults** turns every switch back on for that site, blocks it again and resets the timer location to the bottom left.

**Show Timer** displays today’s focused time for each site in translucent red text. It grows steadily to half the window width at three hours and stays that wide as it keeps counting. Use **Timer Location** to choose any corner.

With **Show Timer** on, only the visible, unblocked tab in the foreground window counts. The timer keeps running while you use Deaddict’s popup. The total carries across tabs and page loads for that site and starts over at local midnight.

## Hacker News and Lobsters

- **Hide Comments** hides discussion links, comment feeds, threads and reply forms. Story links and post text remain available.
- **Hide Points** or **Hide Upvote Counts** hides scores while keeping the vote arrows.

## YouTube

Once you unblock YouTube, Deaddict hides the home and subscriptions feeds, Shorts, recommendations beside the player, end screen suggestions, the notification bell, search suggestions, comments and live chat. Opening a hidden Shorts link sends you to YouTube Home. Search and regular video links still work.

The YouTube controls target www.youtube.com and, in Safari, m.youtube.com. It hides page elements and leaves YouTube’s autoplay setting alone. YouTube layout experiments can affect individual controls.

Settings and the latest daily total for each enabled timer stay in your browser’s local extension storage. No account, analytics or external services.

## Website and releases

Serve only `site/public` at [deaddict.aak.sh](https://deaddict.aak.sh/) using [the Caddy block](site/Caddyfile). The privacy policy is at [/privacy/](https://deaddict.aak.sh/privacy/).

Bump the version in `extension/manifest.json`. Run `deaddict/package.sh /tmp/deaddict.zip` from the repository root with Bash, Node, jq, zip and unzip installed. The [release workflow](../.github/workflows/deaddict-release.yml) checks the package on PRs. Merging to main publishes the ZIP and SHA-256 checksum under `deaddict-v<version>` on GitHub.

### Chrome Web Store

Use the [listing copy and artwork](store/) for dashboard edits. The workflow targets the existing Deaddict item.

#### One-time setup

1. Enable the Chrome Web Store API and IAM Service Account Credentials API in Google Cloud. In the [Developer Dashboard](https://chrome.google.com/webstore/devconsole), open **Account**, copy the publisher ID and [link a dedicated service account](https://developer.chrome.com/docs/webstore/service-accounts). It can manage all items under this publisher.
2. Configure [Workload Identity Federation through a service account](https://github.com/google-github-actions/auth#workload-identity-federation-through-a-service-account) with GitHub’s OIDC issuer. Grant the federated identity `roles/iam.workloadIdentityUser` on that service account. No JSON key is needed. Restrict the provider to this repository, branch and workflow with the following attribute condition.

   ```cel
   assertion.repository_id == '1465130591' &&
   assertion.ref == 'refs/heads/main' &&
   assertion.workflow_ref == 'aakashns/aak.sh/.github/workflows/deaddict-release.yml@refs/heads/main'
   ```

3. Set [Actions repository variables](https://github.com/aakashns/aak.sh/settings/variables/actions) for `DEADDICT_WIF_PROVIDER` (full provider resource name starting with `projects/`), `DEADDICT_SERVICE_ACCOUNT` (email) and `DEADDICT_PUBLISHER_ID` (from Account).
4. Run [Deaddict release](https://github.com/aakashns/aak.sh/actions/workflows/deaddict-release.yml) on main with **status**. Check the published and submitted versions in the run summary. This does not create a release or upload a ZIP.
5. Run it with **submit** to verify the GitHub ZIP checksum and manifest, upload the package and request publication after Google review. After a successful submission, set `DEADDICT_AUTO_SUBMIT=true` to submit each new release on push to main. Leave it unset for manual submission.

#### Recovery

Run **status** to check progress. If another version is under review, wait until it clears and run **submit** on main for the latest version. A version already public or under review is skipped. Resolve warnings or staged releases in the dashboard. A failed submission leaves the GitHub release intact. **skip** only runs the GitHub release steps.
