# LLM Spend

Your Mac menu bar shows the current month’s OpenAI organization spend rounded up to whole dollars. Click to open OpenAI Spend and compare the month, the previous seven full days and today by key name. Charges without a key ID appear under Unattributed. No project secrets or key selection needed.

[Website](https://llmspend.aak.sh/) · [OpenAI Costs API](https://developers.openai.com/api/reference/resources/admin/subresources/organization/subresources/usage/methods/costs)

<img src="site/public/panel.png" alt="LLM Spend panel with fictional charges" width="610">

## Install

Requires macOS 14 or newer and Xcode 16 or newer with Swift 6.

```sh
git clone https://github.com/aakashns/open-source.git
cd open-source/llmspend
./build.sh
open build
```

Drag **LLM Spend.app** to Applications and open it. This local build is ad hoc signed.

1. In [OpenAI Admin keys](https://platform.openai.com/settings/organization/admin-keys), check the selected organization and create a dedicated Admin key.
2. Choose **Restricted** and set **Usage API Scope** to **Read**. For human-readable key names, also set **Organization Administration** to **Read**. This grants broader read access to organization metadata. Leave all other permissions at **None**. A regular project key cannot read organization costs.
3. Paste the key into the secure setup field and click **Connect**. If you closed setup, click **$—** in the menu bar.

LLM Spend verifies access before saving or replacing the credential in `~/Library/Application Support/sh.aak.llmspend/credential`. The directory is owner-only (0700), excluded from backups and contains a plain-text file (0600). Other processes running as your user can read it. Use a dedicated restricted key. It sends requests directly to OpenAI. Reports stay in memory. **Disconnect** removes the local key. Revoke the credential separately in OpenAI settings when you stop using it.

## Reading the amounts

- The app checks every 60 seconds and on manual refresh. One [daily Costs query](https://developers.openai.com/api/reference/resources/admin/subresources/organization/subresources/usage/methods/costs) covers all three periods. Dates follow the [OpenAI dashboard’s UTC clock](https://help.openai.com/en/articles/10478918-reviewing-api-usage-and-costs).
- The three-letter month starts on the first at midnight UTC. **7D** covers the seven complete UTC dates before today, even across months. **Today** starts at midnight UTC.
- Names come from OpenAI’s project key directory and refresh hourly or when IDs change. Hover to see the ID. If a key is deleted, inaccessible or unnamed, its ID remains visible.
- The total sums reported USD amounts across projects, including adjustments and unattributed charges. Use **.00** beside Refresh to show or hide cents. The panel remembers your choice. The menu bar always shows whole dollars. The app sums the original charges before rounding each displayed amount up to a whole dollar or, with cents enabled, to the next cent. Displayed rows can differ from the total. Only IDs with reported entries appear.
- The Costs API can lag and the invoice may differ. This excludes ChatGPT subscriptions and other organizations.
- If OpenAI rejects grouping by key, the app requests the organization total alone and marks the breakdown unavailable.
- A warning next to an amount means the last report is stale. A dash means there is no current report. Failed pages, missing amounts and unsupported currencies invalidate the whole refresh. Reports expire at UTC midnight.

To check connectivity without printing spend, IDs or names, quit the app and run `"build/LLM Spend.app/Contents/MacOS/LLMSpend" --check-connection` from this directory.

## Credit grants

Click **Import credits** beside Disconnect. In [OpenAI Billing](https://platform.openai.com/settings/organization/billing/credit-grants), verify the organization and copy the entire English USD table including its headings. Paste it into the app and click **Import**.

The footer shows total available credits, the expiry of the largest remaining grant and a daily spending target. The target divides the imported balance by the UTC days remaining, including today and excluding the expiry date. Hover to see when you imported the balance. Ties use the earliest expiry. The app saves only the balance, import time and relevant dates in an owner-only file. It clears the snapshot when you disconnect or replace the key.

The 60-second refresh covers spend only. Click the balance to reimport after usage or changes to grants. From the first expiry date, the app prompts for a new import instead of showing the old balance.

## Test

Run `swift test` from this directory. Tests use synthetic responses and isolated temporary directories. To capture the sample panel, run `MENU_PNG=/tmp/menu.png PANEL_PNG=/tmp/panel.png CENTS_PNG=/tmp/cents.png swift test`.

## Mac App Store build

The Xcode project builds a sandboxed universal app. Set the marketing version in `LLMSpend.xcconfig` to match `VERSION` and increment the build number for repeat uploads. Run `DEVELOPMENT_TEAM=YOUR_TEAM_ID ./archive.sh` with a configured Xcode account. Use Xcode Organizer to distribute the resulting archive. The sandboxed build has its own Application Support directory and requires a separate connection.

[Privacy and support](https://llmspend.aak.sh/privacy/)
