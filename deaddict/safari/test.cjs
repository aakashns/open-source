const assert = require("node:assert/strict");
const { test } = require("node:test");
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const { webkit } = require("playwright");

test("Safari mobile YouTube shares controls with desktop YouTube", async t => {
  execFileSync(process.execPath, [path.join(__dirname, "project.cjs"), "--web-only"]);
  const root = path.join(__dirname, "build/extension");
  const manifest = require(path.join(root, "manifest.json"));
  const mobile = "https://m.youtube.com/";
  for (const matches of [manifest.host_permissions, manifest.content_scripts[0].matches,
    manifest.web_accessible_resources[0].matches]) assert.ok(matches.includes(mobile + "*"));
  assert.deepEqual(manifest.background.scripts, ["sites.js", "background.js"]);

  const browser = await webkit.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ isMobile: true, viewport: { width: 320, height: 568 } });
  page.setDefaultTimeout(5000);
  // Playwright's WebKit has no extension host. Supply only the APIs used by
  // the popup and unblocked content script, leaving layout and CSS to WebKit.
  await page.addInitScript(() => {
    window.chrome = {
      runtime: { getURL: file => "safari-web-extension://test/" + file, connect: () => ({}) },
      tabs: { query: async () => [{ url: "https://m.youtube.com/watch?v=1" }] },
      storage: {
        local: { get: async defaults => ({ ...defaults, blocked: false, youtubeTimer: false }) },
        onChanged: { addListener: listener => { window.change = listener; } }
      }
    };
  });
  await page.goto("file://" + path.join(root, "popup.html"));
  await page.getByText("9 of 10 switches on").waitFor();
  assert.equal(await page.locator("[aria-current]").innerText(), "YouTube");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  const fixtures = {
    related: "<ytm-watch-next-secondary-results-renderer>",
    comments: "<ytm-comment-section-renderer>",
    chat: "<ytm-live-chat-frame>",
    end: "<ytm-endscreen>",
    home: '<div tab-identifier="FEwhat_to_watch">',
    shorts: "<ytm-reel-shelf-renderer>",
    subscriptions: '<div tab-identifier="FEsubscriptions">',
    notifications: "<ytm-notification-topbar-button-renderer>",
    suggestions: "<ytm-search-suggestion-renderer>"
  };
  await page.route(mobile + "**", route => route.fulfill({
    contentType: "text/html",
    body: Object.entries(fixtures).map(([id, tag]) =>
      tag + id + "</" + tag.slice(1).split(/[ >]/)[0] + ">").join("")
  }));
  await page.goto(mobile);
  for (const file of manifest.content_scripts[0].js) await page.addScriptTag({ path: path.join(root, file) });
  assert.ok(await page.evaluate(() => deaddictSites["m.youtube.com"] === deaddictSites["www.youtube.com"]));
  for (const id of Object.keys(fixtures)) {
    const item = page.getByText(id, { exact: true });
    assert.equal(await item.count(), 1);
    assert.ok(await item.isHidden(), id);
    await page.evaluate(id => change({ [id]: { newValue: false } }, "local"), id);
    assert.ok(await item.isVisible(), id);
  }
});
