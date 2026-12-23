const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const { chromium } = require("playwright");

const url = "http://127.0.0.1:4184/";
const code = require("node:crypto").randomInt(10000000, 99999999).toString();

async function unlock(page, setup = false) {
  await page.fill("#code", code);
  if (setup) await page.fill("#repeat", code);
  await page.click("#enter");
  await page.locator("main").waitFor();
}

async function start(page) {
  await page.getByRole("button", { name: "Get started" }).click();
  await unlock(page, true);
}

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => browser?.close());

async function open(t, options = {}) {
  const page = await browser.newPage({
    timezoneId: "America/New_York", viewport: { width: 375, height: 812 },
    isMobile: true, hasTouch: true, ...options,
  });
  t.after(() => page.close());
  page.setDefaultTimeout(5000);
  return page;
}

test("first launch explains Do Not before setup and skips the intro once protected", async t => {
  const page = await open(t);
  await page.goto(url);
  await page.locator("#intro").waitFor();
  assert.match(await page.textContent("#intro-title"), /habits/);
  const preview = page.locator("#intro img");
  await preview.evaluate(image => image.decode());
  assert.match(await preview.getAttribute("src"), /^\/today\.png/);
  const features = page.locator("#intro li");
  assert.equal(await features.count(), 4);
  assert.match(await features.nth(0).innerText(), /avoid/);
  assert.match(await features.nth(1).innerText(), /daily/);
  assert.match(await features.nth(2).innerText(), /encrypted on this device/);
  assert.match(await features.nth(3).innerText(), /10\sPM reminder/);
  assert.ok(await page.isHidden("#gate"));
  assert.ok(await page.isHidden("main"));
  assert.equal(await page.evaluate(() => localStorage.getItem("donot.items.v1")), null);

  for (const [width, height] of [[320, 568], [375, 667], [390, 700], [375, 812]]) {
    await page.setViewportSize({ width, height });
    const startButton = await page.locator("#start").boundingBox();
    const banner = await page.locator("#install").boundingBox();
    assert.ok(startButton.y + startButton.height < banner.y);
  }
  await page.click("#start");
  assert.ok(await page.isHidden("#intro"));
  assert.equal(await page.textContent("#gate-title"), "Create a passcode");
  assert.equal(await page.evaluate(() => document.activeElement.id), "code");
  assert.ok(await page.isVisible("#repeat"));
  assert.doesNotMatch(await page.textContent("#gate"), /keep it safe|recover/i);
  await unlock(page, true);
  await page.reload();
  await page.locator("#gate").waitFor();
  assert.equal(await page.textContent("#gate-title"), "Unlock Do Not");
  assert.ok(await page.isHidden("#intro"));
  assert.ok(await page.isHidden("#repeat"));
  await page.keyboard.type(code);
  await page.keyboard.press("Enter");
  await page.locator("main").waitFor();
  await page.click("#lock");
  assert.equal(await page.evaluate(() => document.activeElement.id), "code");
});

test("the unlock form fits above the install banner on short screens", async t => {
  const page = await open(t);
  await page.goto(url);
  await start(page);
  await page.reload();
  await page.locator("#gate").waitFor();
  // Simulate a keyboard that leaves the layout viewport at its original height.
  await page.evaluate(() => {
    Object.defineProperty(visualViewport, "height", { value: 365, configurable: true });
    visualViewport.dispatchEvent(new Event("resize"));
  });
  const button = await page.locator("#enter").boundingBox();
  assert.ok(button.y + button.height < 365);
  await page.evaluate(() => {
    delete visualViewport.height;
    visualViewport.dispatchEvent(new Event("resize"));
  });
  for (const [width, height] of [[320, 568], [390, 420], [640, 360]]) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(() => document.body.clientHeight === innerHeight);
    assert.equal(await page.evaluate(() => document.documentElement.scrollHeight), height);
    const unlock = await page.locator("#enter").boundingBox();
    const banner = await page.locator("#install").boundingBox();
    assert.ok(unlock.y + unlock.height < banner.y);
  }
});

test("unlock stays at the visible bottom as the keyboard pans, resizes and closes", async t => {
  const page = await open(t);
  await page.goto(url);
  await start(page);
  await page.evaluate(() => {
    window.dispatchEvent(new Event("appinstalled"));
    window.dispatchEvent(new PageTransitionEvent("pagehide"));
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  });
  await page.locator("#gate").waitFor();
  for (const [height, top, event] of [[812, 0, "resize"], [440, 0, "resize"],
    [440, 150, "scroll"], [812, 0, "resize"]]) {
    await page.evaluate(({ height, top, event }) => {
      Object.defineProperties(visualViewport, {
        height: { value: height, configurable: true },
        offsetTop: { value: top, configurable: true },
      });
      visualViewport.dispatchEvent(new Event(event));
    }, { height, top, event });
    const header = await page.locator("header").boundingBox();
    const title = await page.locator("#gate-title").boundingBox();
    const button = await page.locator("#enter").boundingBox();
    assert.ok(header.y >= top && title.y > header.y + header.height);
    const gap = top + height - button.y - button.height;
    assert.ok(gap >= 0 && gap <= 32);
  }
  await unlock(page);
});

test("daily responses, missed days, reflections, and removal across spring DST", async t => {
  const page = await open(t);
  await page.clock.install({ time: new Date("2026-03-08T04:59:00Z") });
  await page.goto(url);
  await start(page);
  assert.equal(await page.textContent("time"), "Saturday, March 7");
  await page.click("#add");
  await page.fill("#action", " Do not ");
  assert.ok(await page.isDisabled("#save"));
  await page.fill("#action", "  DO NOT   hit snooze ");
  await page.fill("#reason", "Get outside before work.");
  await page.click("#save");
  await page.waitForSelector("#editor", { state: "hidden" });
  assert.equal(await page.textContent("#rows .action"), "Do not hit snooze");
  const up = page.locator("#rows [data-outcome=avoided].vote");
  await up.click();
  await page.waitForSelector("#rows .vote[aria-pressed=true]");
  assert.equal(await page.textContent(".progress strong"), "1/1");
  await up.click();
  await page.waitForSelector("#rows .vote[aria-pressed=true]", { state: "hidden" });
  assert.equal(await page.textContent(".progress strong"), "0/1");
  await page.click("#rows .vote.down");
  await page.waitForSelector("#rows .vote.down[aria-pressed=true]");
  await page.reload();
  await unlock(page);
  assert.equal(await page.getAttribute("#rows .row", "data-outcome"), "didIt");

  await page.clock.fastForward(61000);
  assert.equal(await page.textContent("time"), "Sunday, March 8");
  assert.equal(await page.textContent(".progress strong"), "0/1");
  await page.click("#days .vote:not(.down)");
  await page.click("#days .action");
  assert.ok(await page.isHidden("#remove"));
  assert.equal(await page.inputValue("#reason"), "Get outside before work.");
  await page.fill("#feeling", "Groggy");
  await page.click("#save");
  await page.waitForSelector("#editor", { state: "hidden" });

  await page.clock.fastForward(23 * 3600000);
  assert.equal(await page.textContent("time"), "Monday, March 9");
  assert.deepEqual(await page.locator("#days h3 span").allTextContents(), ["0/1", "1/1"]);
  await page.click("#rows .action");
  assert.equal(await page.inputValue("#feeling"), "Groggy");
  await page.click("#remove");
  await page.click("#delete");
  await page.waitForSelector("#editor", { state: "hidden" });
  await page.reload();
  await unlock(page);
  assert.equal(await page.locator("#rows .row").count(), 0);
  assert.deepEqual(await page.locator("#days .row").evaluateAll(rows =>
    rows.map(row => row.dataset.outcome)), ["", "avoided"]);
  assert.deepEqual(await page.locator("#days .streak").allTextContents(), ["", "1-day streak"]);
  await page.clock.fastForward(16 * 86400000);
  assert.equal(await page.locator("#days h3").count(), 14);
  await page.click("#more");
  assert.equal(await page.locator("#days h3").count(), 18);
});

test("success rates and streaks follow corrections across History pages and handle missed days", async t => {
  const page = await open(t, { viewport: { width: 320, height: 700 } });
  await page.clock.install({ time: new Date("2026-03-08T05:01:00Z") });
  await page.goto(url);
  const today = Date.UTC(2026, 2, 8) / 86400000;
  const outcomes = {};
  for (let i = 1; i <= 16; i++) outcomes[today - i] = "avoided";
  await page.evaluate(items => localStorage.setItem("donot.items.v1", JSON.stringify(items)), [
    { id: "a", action: "hit snooze", start: today - 16, outcomes },
    { id: "b", action: "order takeout", start: today, outcomes: {} },
  ]);
  await page.reload();
  await unlock(page, true);

  const current = page.locator("#rows .row").first();
  const up = current.locator(".vote:not(.down)");
  const down = current.locator(".vote.down");
  const past = page.locator("#days .row");
  const streak = (row, days) => row
    .getByText(days + "-day streak", { exact: true }).waitFor();
  const rate = (row, percent) => row
    .getByText(percent + "%", { exact: true }).waitFor();
  await streak(current, 16);
  await rate(current, 100);
  assert.equal((await current.locator(".rate").boundingBox()).y,
    (await current.locator(".streak").boundingBox()).y);
  assert.ok(await page.locator("#rows .rate").last().isHidden());
  const thumb = current.getByRole("img", { name: "success" });
  assert.ok(await thumb.isVisible());
  assert.equal(await thumb.evaluate(icon => getComputedStyle(icon).fill), "none");
  assert.ok(await past.last().getByRole("img", { name: "success" }).isVisible());
  assert.ok(await page.locator("#rows .stats svg").last().isHidden());
  await streak(past.last(), 3);
  await up.click();
  await streak(current, 17);
  await down.click();
  await current.locator(".streak").waitFor({ state: "hidden" });
  await rate(current, 94);
  assert.ok(await current.getByRole("img", { name: "success" }).isVisible());
  await down.click();
  await streak(current, 16);
  await rate(current, 100);
  await up.click();
  await streak(current, 17);
  await up.click();
  await streak(current, 16);

  await page.click("#more");
  await streak(past.last(), 1);
  await past.nth(14).locator(".down.vote").click();
  await streak(current, 14);
  await streak(past.first(), 14);
  await rate(current, 94);
  await rate(past.nth(14), 50);
  await rate(past.last(), 100);
  await page.reload();
  await unlock(page);
  await rate(current, 94);
  await streak(current, 14);
  await page.click("#more");
  await past.nth(14).locator(".streak").waitFor({ state: "hidden" });
  await streak(past.last(), 1);
  await past.nth(14).locator(".vote:not(.down)").click();
  await streak(current, 16);
  assert.ok(await page.locator("#rows .streak").last().isHidden());

  await page.clock.fastForward(23 * 3600000);
  await current.locator(".streak").waitFor({ state: "hidden" });
  assert.ok(await past.first().locator(".streak").isHidden());
  await streak(past.nth(2), 16);
  await rate(current, 100);
  await up.click();
  await streak(current, 1);
  await page.reload();
  await unlock(page);
  await streak(current, 1);
  await past.first().locator(".vote:not(.down)").click();
  await streak(current, 18);
  await streak(past.first(), 17);
});

test("Home Screen installation and local edits during a connection loss", async t => {
  const page = await open(t, { userAgent: "Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Mobile Safari/604.1" });
  await page.goto(url);
  assert.ok(await page.isVisible("#install"));
  assert.equal(await page.locator("#install").evaluate(el => getComputedStyle(el).position), "fixed");
  await start(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await page.click("#install");
  await page.locator("#apple").waitFor();
  await page.click("#guide .close");
  assert.ok(await page.isVisible("#install"));
  await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
  assert.ok(await page.isHidden("#install"));
  await page.context().setOffline(true);
  await page.click("#add");
  await page.fill("#action", "scroll in bed");
  await page.click("#save");
  await page.waitForSelector("#editor", { state: "hidden" });
  assert.equal(await page.evaluate(() => fetch("/", { cache: "no-store" }).then(() => true, () => false)), false);
  await page.context().setOffline(false);
  await page.reload();
  await unlock(page);
  assert.equal(await page.textContent("#rows .action"), "Do not scroll in bed");
  assert.ok(await page.evaluate(async () => {
    const manifest = await (await fetch(document.querySelector("link[rel=manifest]").href)).json();
    return manifest.display === "standalone" && manifest.start_url === "/" &&
      (await Promise.all([...manifest.icons, ...manifest.screenshots].map(async image => (await fetch(image.src)).ok))).every(Boolean);
  }));
});

test("failed local storage writes leave the draft available for retry", async t => {
  const page = await open(t);
  await page.goto(url);
  await start(page);
  await page.evaluate(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      Storage.prototype.setItem = set;
      throw new DOMException("Full", "QuotaExceededError");
    };
  });
  await page.click("#add");
  await page.fill("#action", "order takeout");
  await page.click("#save");
  await page.locator("#editor .error").waitFor();
  assert.equal(await page.inputValue("#action"), "order takeout");
  assert.equal(await page.locator("#rows .row").count(), 0);
  await page.click("#save");
  await page.waitForSelector("#editor", { state: "hidden" });
  assert.equal(await page.textContent("#rows .action"), "Do not order takeout");
});

test("migrate in place, keep the original after failed setup, and clear the UI on lock", async t => {
  const page = await open(t);
  await page.goto(url);
  const legacy = JSON.stringify([{ id: "example", action: "private action", reason: "private reason",
    start: Math.floor(Date.now() / 86400000) - 2, outcomes: {} }]);
  await page.evaluate(data => localStorage.setItem("donot.items.v1", data), legacy);
  await page.reload();
  assert.equal(await page.locator(".row").count(), 0);
  assert.ok(await page.isHidden("#intro"));
  assert.ok(await page.isVisible("#gate"));
  assert.match(await page.textContent("#gate-note"), /existing list/);
  await page.evaluate(() => {
    Storage.prototype.setItem = () => { throw new DOMException("Full", "QuotaExceededError"); };
  });
  await page.fill("#code", code);
  await page.fill("#repeat", code);
  await page.click("#enter");
  await page.locator("#gate .error").waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem("donot.items.v1")), legacy);
  await page.reload();
  await unlock(page, true);
  const raw = await page.evaluate(() => localStorage.getItem("donot.items.v1"));
  assert.equal(JSON.parse(raw).version, 2);
  assert.ok(!raw.includes("private") && !raw.includes(code));
  await page.click("#rows .action");
  assert.equal(await page.inputValue("#reason"), "private reason");
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide")));
  assert.equal(await page.locator(".row").count(), 0);
  assert.equal(await page.inputValue("#reason"), "");
  assert.ok(!(await page.textContent("body")).includes("private action"));
  await page.fill("#code", code + "0");
  await page.click("#enter");
  await page.locator("#gate .error").waitFor();
  assert.ok(await page.isHidden("main"));
  assert.equal(await page.evaluate(() => localStorage.getItem("donot.items.v1")), raw);
  await unlock(page);
  assert.equal(await page.textContent("#rows .action"), "Do not private action");
  await page.click("#lock");
  assert.ok(await page.isHidden("main"));
});

test("offer push once after installation, subscribe on tap and allow opt-out", async t => {
  const page = await open(t);
  const requests = [];
  const endpoint = "https://web.push.apple.com/example";
  await page.addInitScript(endpoint => {
    Object.defineProperty(navigator, "standalone", { value: true });
    Object.defineProperty(Notification, "permission", { value: "default" });
    let subscription;
    PushManager.prototype.getSubscription = async () => subscription;
    PushManager.prototype.subscribe = async options => {
      if (!options.userVisibleOnly || !options.applicationServerKey) throw Error();
      return subscription = { endpoint, unsubscribe: async () => { subscription = null; } };
    };
  }, endpoint);
  await page.context().route("**/api/reminders", route => {
    const req = route.request();
    if (req.method() === "GET") return route.fulfill({ json: { publicKey: "test" } });
    requests.push([req.method(), req.postDataJSON()]);
    return route.fulfill({ status: 204 });
  });
  await page.goto(url);
  await start(page);
  assert.ok(await page.isHidden("#install"));
  await page.locator("#toggle-reminder").waitFor();
  assert.deepEqual(requests, []);
  await page.click("#toggle-reminder");
  await page.getByText("Turn off reminder", { exact: true }).waitFor();
  const details = { endpoint, zone: "America/New_York" };
  assert.deepEqual(requests, [["POST", details]]);
  await page.click("#toggle-reminder");
  await page.getByText("Your 10 PM reminder is off.").waitFor();
  assert.deepEqual(requests[1], ["DELETE", details]);
  await page.click("#later");
  await page.click("#lock");
  await unlock(page);
  assert.ok(await page.isHidden("#reminders"));
});

test("updates retire offline caches and wait for drafts, queued check-ins and passcode entry", async t => {
  const fs = require("node:fs");
  const path = require("node:path");
  const { createServer } = require("node:http");
  const { once } = require("node:events");
  const publicDir = path.join(__dirname, "site/public");
  const current = require("./reminders/package.json").version;
  let release = current;
  const server = createServer((request, response) => {
    const file = request.url.split("?")[0].slice(1) || "index.html";
    if (!/^[\w-]+\.[a-z]+$/.test(file) || !fs.existsSync(path.join(publicDir, file))) {
      return response.writeHead(404).end();
    }
    const types = { js: "text/javascript", html: "text/html", css: "text/css",
      txt: "text/plain", svg: "image/svg+xml", webmanifest: "application/manifest+json", png: "image/png" };
    response.writeHead(200, { "Content-Type": types[file.split(".").pop()], "Cache-Control": "no-store" });
    const contents = fs.readFileSync(path.join(publicDir, file));
    response.end(file.endsWith(".png") ? contents : contents.toString().replaceAll(current, release));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const page = await open(t);
  await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
  const origin = "http://127.0.0.1:" + server.address().port;
  await page.goto(origin + "/robots.txt");
  await page.evaluate(async () => {
    const old = await caches.open("donot-0.4.1");
    await old.put("/", new Response("stale"));
  });
  await page.goto(origin);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  assert.deepEqual(await page.evaluate(() => caches.keys()), []);
  assert.equal(await page.textContent("#version"), "Do Not " + current);
  assert.equal(await page.evaluate(async () => (await (await fetch("/version.txt")).text()).trim()), current);
  await start(page);
  await page.click("#later");
  await page.click("#add");
  await page.fill("#action", "lose a draft");

  release = "99.0.1";
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await page.waitForFunction(() => !document.querySelector("#update").hidden);
  assert.equal(await page.inputValue("#action"), "lose a draft");
  await page.click("#save");
  await page.locator(".row").waitFor();
  // Hold the first write while a second check-in and the lock are queued.
  const check = page.waitForResponse(origin + "/version.txt");
  await page.evaluate(() => {
    const encrypt = crypto.subtle.encrypt.bind(crypto.subtle);
    crypto.subtle.encrypt = async (...args) => {
      crypto.subtle.encrypt = encrypt;
      await new Promise(resolve => { window.finishWrite = resolve; });
      return encrypt(...args);
    };
    document.querySelector("#rows .vote.down").click();
    document.querySelector("#rows .vote:not(.down)").click();
    document.querySelector("#lock").click();
  });
  await check;
  assert.ok(await page.isVisible("#gate"));
  assert.ok(await page.isHidden("main"));
  await page.evaluate(() => window.finishWrite());
  await page.locator('meta[name=donot-version][content="99.0.1"]').waitFor({ state: "attached" });
  await unlock(page);
  assert.equal(await page.getAttribute("#rows .row", "data-outcome"), "avoided");
  assert.equal(await page.textContent("#rows .action span"), "Do not lose a draft");
  assert.ok(await page.isHidden("#update"));

  await page.click("#lock");
  await page.fill("#code", "1");
  release = "99.0.2";
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await page.locator("#update").waitFor();
  assert.equal(await page.inputValue("#code"), "1");
  await page.fill("#code", "");
  await page.context().setOffline(true);
  await page.context().setOffline(false);
  await page.locator('meta[name=donot-version][content="99.0.2"]').waitFor({ state: "attached" });
  assert.ok(await page.isHidden("main"));
  assert.deepEqual(await page.evaluate(() => caches.keys()), []);
});

test("the Today ring reflects avoided, did it and unmarked shares", async t => {
  const page = await open(t);
  await page.goto(url);
  await start(page);
  for (const action of ["hit snooze", "order takeout", "scroll in bed", "stay up late"]) {
    await page.click("#add");
    await page.fill("#action", action);
    await page.click("#save");
    await page.locator("#editor").waitFor({ state: "hidden" });
  }
  const up = page.locator("#rows .vote:not(.down)");
  await up.nth(0).click();
  await up.nth(1).click();
  await page.locator("#rows .vote.down").nth(2).click();
  await page.locator('#did-arc[stroke-dasharray="25 100"]').waitFor({ state: "attached" });
  assert.equal(await page.getAttribute("#avoided-arc", "stroke-dasharray"), "50 100");
  assert.equal(await page.getAttribute("#did-arc", "stroke-dashoffset"), "-50");
  assert.equal(await page.textContent(".progress strong"), "3/4");
  assert.deepEqual(await page.locator("#rows .rate").allTextContents(),
    ["100%", "100%", "0%", ""]);
  await page.click(".progress");
  assert.deepEqual(await page.locator("#breakdown b").allTextContents(), ["2 · 50%", "1 · 25%", "1 · 25%"]);
  await page.click("#breakdown .close");
  await up.nth(2).click();
  await page.locator('#did-arc[stroke-dasharray="0 100"]').waitFor({ state: "attached" });
  assert.equal(await page.getAttribute("#avoided-arc", "stroke-dasharray"), "75 100");
});
