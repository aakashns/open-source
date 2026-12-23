# Do Not

[Do Not](https://donot.aak.sh/) is a daily checklist for things you want to avoid. Opening or reloading it requires a connection. An open checklist can still save changes on this device while disconnected.

<img src="site/public/screenshot.png" width="320" alt="Do Not showing success rates and streaks in Today and History">

## Install

Open [donot.aak.sh](https://donot.aak.sh/) and tap the **Add to Home Screen** banner. It stays visible in the browser until installation is detected. Safari can still show the banner in a separate tab.

- On iPhone or iPad, use Safari’s **Share → Add to Home Screen**. Enable **Open as Web App** if shown, then tap **Add**.
- In Chrome or Edge, use the installation prompt or the install option in the browser menu. In Safari on Mac, use **File → Add to Dock**.

Open the installed app before creating your list. Your browser and the installed app may use separate storage.

## Passcode

Tap **Get started** and choose a passcode of at least six digits. If you already have a list, you’ll go straight to setup or unlock. Use a longer, unpredictable code for better protection against offline guesses. This encrypts existing items, reflections and history in place. The app locks when backgrounded or when you tap the lock. Unsaved drafts are discarded on lock.

The app uses PBKDF2-SHA-256 with 600,000 iterations and a random salt to derive a non-exportable AES-256-GCM key. Each save uses a fresh random IV. The passcode and key are never saved by the app. **There is no recovery or sync. Forgetting the code or clearing site storage can permanently lose the list.**

## Daily reminder

On first unlock from the installed app, tap **Enable reminder** and allow notifications. You can also tap the bell to turn the reminder on or off. On iPhone or iPad, use the Home Screen app on iOS or iPadOS 16.4 or newer.

The service schedules a generic check-in at 10 PM in your device’s time zone, including daylight saving changes. Unlock after travel to refresh the time zone. Delivery depends on connectivity and notification settings. The server stores a push endpoint, time zone and the last date sent. Your list, reflections, history and passcode stay on your device.

## Check in

Choose **Add item** under Today. Enter an action like “hit snooze” and optionally record how it makes you feel and why you want to stop.

Tap the red thumb if you did it or the green thumb if you avoided it. The ring breaks down avoided, did it and unmarked items in green, red and gray. Tap the ring for counts and percentages. Tap a selected thumb again to clear it. Each local midnight starts a fresh day. Scroll down to correct earlier dates, including days you missed.

Each item shows its success rate and current streak. The rate is the percentage of recorded check-ins marked **avoided**, rounded to the nearest whole percent. Unmarked days are excluded. History shows the rate through each date.

The streak counts consecutive days avoided. Today keeps yesterday’s streak until you check in. Green adds a day, red ends the streak, and clearing today’s choice restores yesterday’s count. An unmarked day breaks the streak at midnight. History shows the streak as of each date, and corrections update later counts.

Tap an item on any date to edit the reflections shared across its history. Choose **Remove item** from Today to stop tracking it from today onward. Earlier dates stay in History.

## Development

From the repository root, run the static server and open <http://127.0.0.1:4184/>.

```sh
python3 -m http.server 4184 --bind 127.0.0.1 --directory donot/site/public
```

With the server running and Playwright and Chromium installed, run `node --test donot/test-site.cjs`.

The static preview supports the checklist without a backend. For scheduler and subscription API tests, use Node 24.2 or newer and run `cd donot/reminders && npm ci --ignore-scripts && npm test`. Tests use in-memory SQLite and simulated delivery.

## Updates

Do Not checks for a new release on launch, when you lock it, return to the foreground or reconnect, and every 15 minutes while visible. It waits for pending saves and reloads on an idle lock or welcome screen. Finish any edits and tap **Update** to apply it sooner. The help dialog shows the running version.

The service worker handles reminders and removes old offline copies. The site sends `Cache-Control: no-store` and bypasses Cloudflare caching. Your encrypted list and reminder preference stay in local storage.

## Release

Bump the version in [version.txt](site/public/version.txt), [sw.js](site/public/sw.js), the HTML metadata, asset URLs (including module imports and manifest images), and the reminders package together. Keep the worker URL stable so older installations can upgrade. The shared [deployment instructions](../www/deploy/README.md) serve [site/public](site/public) at `donot.aak.sh` without a build step.
