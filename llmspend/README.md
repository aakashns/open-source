# LLM Spend

See the current month’s OpenAI API spend for one organization in the macOS menu bar. Click the amount for charges by key ID, including a separate Unattributed row when OpenAI omits an ID. No project secrets or key selection needed.

[Website](https://llmspend.aak.sh/) · [OpenAI Costs API](https://developers.openai.com/api/reference/resources/admin/subresources/organization/subresources/usage/methods/costs)

<img src="site/public/panel.png" alt="LLM Spend panel with fictional charges" width="354">

## Install

Requires macOS 14 or newer and Xcode 16 or newer with Swift 6.

```sh
git clone https://github.com/aakashns/open-source.git
cd open-source/llmspend
./build.sh
open build
```

Drag **LLM Spend.app** to Applications and open it. This local build is ad hoc signed. macOS may ask for Keychain permission again after a rebuild.

1. In [OpenAI Admin keys](https://platform.openai.com/settings/organization/admin-keys), check the selected organization and create a dedicated Admin key.
2. Choose **Restricted** and set **Usage API Scope** to **Read**. Leave the other permissions at **None**. A regular project key cannot read organization costs.
3. Paste the key into the secure setup field and click **Connect**. If you closed setup, click **$—** in the menu bar.

LLM Spend verifies access before saving or replacing the credential in macOS Keychain. It sends requests directly to OpenAI. Reports stay in memory. **Disconnect** removes the local key. Revoke the credential separately in OpenAI settings when you stop using it.

## Reading the amount

- The app checks every five minutes and on manual refresh. The period starts on the first of each month at 00:00 UTC and ends at the request time.
- The total sums reported USD amounts across projects, including adjustments and unattributed charges. Each row rounds independently to cents. Only IDs with reported entries appear.
- The Costs API can lag and the invoice may differ. This excludes ChatGPT subscriptions and other organizations.
- If OpenAI rejects grouping by key, the app requests the organization total alone and marks the breakdown unavailable.
- A warning next to an amount means the last report is stale. A dash means there is no current report. Failed pages, missing amounts and unsupported currencies invalidate the whole refresh. Previous-month totals are discarded on rollover.

## Test

Run `swift test` from this directory. Tests use synthetic responses and temporary Keychain items with unique service names. To capture the sample panel, run `PANEL_PNG=/tmp/panel.png swift test --filter renderPanel`.
