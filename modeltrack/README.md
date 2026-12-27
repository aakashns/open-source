# modeltrack

[modeltrack.aak.sh](https://modeltrack.aak.sh) lists AI model releases from OpenAI, Anthropic, Google and xAI.

Edit the ordered list in [index.html](site/public/index.html) directly, newest first.
Use the date on the linked lab announcement or release notes, including previews
and API launches. Give each named variant its own row. Skip routine snapshot
updates, price changes and retirements. The list is curated by hand.

## Preview

Run `caddy file-server --root site/public --listen 127.0.0.1:8788`.
Check the filters and announcement links at desktop and mobile widths.
The list also works with JavaScript off.

## Deployment

The shared [aak.sh deployment](../www/deploy/README.md) serves this site
directly from `site/public`. No build or service restart is needed for static edits.

## Prices

As soon as the HTML is parsed, the browser requests OpenRouter's public model catalog.
The three rates are base input, cache read and output in USD per million tokens.
Long-context tiers, cache writes, image fees and other charges can differ.
An em dash means the rate is missing. For a model whose name differs from the
catalog ID, add a verified match in [pricing.js](site/public/pricing.js).

The local model marks come from [Lobe Icons](https://github.com/lobehub/lobe-icons)
1.107.0 ([MIT license](site/public/logos/LICENSE.txt)). Use `data-family` on a
lab label to override its default mark for a distinct model family.
