// End-to-end walkthrough against the real services: onboarding (site read), linking Facebook,
// research → plan, editing the calendar, making a video, reviewing it, posting a private draft.
// Usage: CHROME_PATH=/path/to/chrome node record-e2e.js <outDir>
// Writes waits.json next to the video: the stretches spent waiting on real services, so they can
// be sped up when editing (see demo/speed-up-waits.sh).
const fs = require("fs");
const path = require("path");
const { open } = require("./recorder");

const OUT = process.argv[2] || path.join(__dirname, "video-e2e");
const SITE = process.env.SITE || "cal.com";

(async () => {
  const { page, pause, click, clickPopup, type, ask, idle, waitFor, waits, step, close, W, H } = await open(OUT);
  await page.goto("http://localhost:3000/onboarding");
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.context().clearCookies();
  await page.reload();
  await page.mouse.move(W / 2, H / 2);
  await pause(1500);

  step("1 onboarding: read the real site");
  await type(page.getByLabel("Website"), SITE, 60);
  await click(page.getByRole("button", { name: /Read my site/ }), 300);
  await waitFor(page.getByRole("button", { name: /Looks right/ }), 90000);
  await pause(2500);
  await click(page.getByRole("button", { name: /Looks right/ }), 1000);

  step("2 link Facebook, open the workspace");
  await clickPopup(page.getByRole("button", { name: /^Facebook/ }).first(), 1500);
  await click(page.getByRole("button", { name: /Continue with/ }), 1000);
  await click(page.getByRole("button", { name: /Open my workspace/ }), 2500);

  step("3 research the niche, then plan the week");
  await ask("What's working in my niche right now? Then plan next week around it.");
  await idle(240000);
  await pause(1500);
  const thread = page.locator("main .overflow-x-hidden").first();
  await thread.evaluate((el) => el.scrollTo({ top: el.scrollHeight * 0.25, behavior: "smooth" }));
  await pause(2500);
  await thread.evaluate((el) => el.scrollTo({ top: el.scrollHeight, behavior: "smooth" }));
  await pause(1500);

  step("4 the calendar is editable in Studio");
  await click(page.getByRole("button", { name: /Edit in calendar/ }), 2500);
  const title = page.locator('aside[aria-label="Studio"] textarea').first();
  await click(title, 300);
  await title.evaluate((el) => el.setSelectionRange(el.value.length, el.value.length));
  await title.pressSequentially(" (v2)", { delay: 60 });
  await pause(1200);
  await click(page.getByRole("button", { name: "Close panel" }), 800);

  step("5 make the video for Monday's post");
  await ask("Make the video for Monday's post.");
  await idle(300000);
  await pause(2500);

  step("6 review it like an editor");
  await click(page.getByRole("button", { name: "Review it" }).first(), 500);
  await idle(240000);
  await pause(2000);
  const fix = page.locator("main button").filter({ hasText: /^\d:\d\d/ }).nth(1);
  await fix.scrollIntoViewIfNeeded().catch(() => {});
  await click(fix, 2500).catch(() => step("  (no timestamped fix to click)"));

  step("7 post it as a private draft, with approval");
  await click(page.getByRole("button", { name: "Post it" }).first(), 500);
  const go = page.getByRole("button", { name: /Save draft|Post to Facebook/ });
  await waitFor(go, 180000);
  await pause(2500);
  await click(go, 500);
  await waitFor(page.getByText(/Saved as a private draft on|Live on|still processing/).last(), 240000);
  await idle(150000);
  await pause(2500);

  step("8 the workflow on the canvas");
  await click(page.getByRole("button", { name: "Hide chat" }).first(), 1200);
  await click(page.getByRole("button", { name: "Fit workflow" }), 4000);
  await click(page.getByRole("button", { name: "Chat", exact: true }), 1500);

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "waits.json"), JSON.stringify(waits));
  await close();
  console.log("saved to", OUT, "waits:", JSON.stringify(waits.map(([a, b]) => [Math.round(a), Math.round(b)])));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
