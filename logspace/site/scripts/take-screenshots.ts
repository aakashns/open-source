import { expect } from "@playwright/test";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import {
  baseURL,
  compose,
  imagesReady,
  root,
  startDemoSite,
} from "./demo-site.ts";

const site = await startDemoSite();
try {
  const output = join(root, "public/screenshots");
  await rm(output, { recursive: true, force: true });
  await mkdir(output);
  for (const theme of ["dark", "light"] as const) {
    const context = await site.browser.newContext({
      viewport: { width: 720, height: 720 },
      deviceScaleFactor: 2,
      colorScheme: theme,
      timezoneId: "America/Los_Angeles",
    });
    const page = await context.newPage();
    // Capture the current viewport at twice its size as <name>-<theme>.webp.
    async function shoot(name: string) {
      await imagesReady(page);
      const png = await page.screenshot();
      await new Bun.Image(png)
        .webp({ quality: 82 })
        .write(join(output, `${name}-${theme}.webp`));
    }

    // The public pages as readers see them, logged out.
    for (const name of ["home", "articles", "media", "about"]) {
      const path = name === "home" ? "/" : `/${name}`;
      await page.goto(baseURL + path);
      await expect(page.locator(".feed-tabs [aria-current]")).toHaveAttribute(
        "href",
        path,
      );
      await expect(page.getByRole("link", { name: "Subscribe" })).toBeVisible();
      if (name !== "home") {
        // Scroll back up a little to reveal the navbar above the tabs.
        const navbar = page.getByRole("banner");
        await page.locator(".feed-tabs").evaluate(async (tabs) => {
          tabs.scrollIntoView();
          await new Promise(requestAnimationFrame);
          window.scrollBy(0, -document.querySelector("header")!.offsetHeight);
        });
        await expect(navbar).toBeInViewport({ ratio: 1 });
      }
      await shoot(name);
    }

    await page.goto(`${baseURL}/posts/mirastory1`);
    await expect(
      page.getByText("No route, no list, no podcast."),
    ).toBeVisible();
    await shoot("post");

    await context.addCookies(site.adminCookies);
    await page.goto(`${baseURL}/admin/posts/new`);
    await compose(page, site.art, 0);
    await page.mouse.move(0, 0);
    await shoot("composer");
    await context.close();
  }
  console.log("Saved public/screenshots/ using fictional content.");
} finally {
  await site.close();
}
