// Walkthrough 1 (Phases 0-2): onboarding, research, plan, hooks, the Studio panel, the canvas.
// Usage: CHROME_PATH=/path/to/chrome node record.js <outDir>
// Real model and scraping calls happen, so the waits are real too (niche research takes ~30 s).
const path = require("path");
const { open } = require("./recorder");

const OUT = process.argv[2] || path.join(__dirname, "video");
const SITE = process.env.SITE || "cal.com";

(async () => {
  const { page, pause, moveTo, click, clickPopup, type, ask, idle, step, setCursor, close, W, H } = await open(OUT);
  await page.mouse.move(W / 2, H / 2);
  await page.goto("http://localhost:3000/onboarding");
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.reload();
  await pause(1800);

  step("1 onboarding: read a real site");
  await type(page.getByLabel("Website"), SITE, 60);
  await click(page.getByRole("button", { name: /Read my site/ }), 400);
  await page.getByRole("button", { name: /Looks right/ }).waitFor({ timeout: 60000 });
  await pause(2200);
  await click(page.getByRole("button", { name: /Looks right/ }), 1200);

  step("2 link accounts, goals, open the workspace");
  await clickPopup(page.getByRole("button", { name: /^Facebook/ }).first(), 1300);
  await click(page.getByRole("button", { name: /Continue with/ }), 1200);
  await pause(900);
  await click(page.getByRole("button", { name: /Open my workspace/ }), 2500);

  step("3 one request: research, plan, hooks (the sidebar steps aside while you work)");
  await ask("What's working in my niche right now? Then plan next week around it, and write 5 hooks for Monday.");
  await idle();
  await pause(1500);
  const thread = page.locator("main .overflow-x-hidden").first();
  await thread.evaluate((el) => el.scrollTo({ top: 0, behavior: "smooth" }));
  await pause(1800);
  await thread.evaluate((el) => el.scrollTo({ top: el.scrollHeight, behavior: "smooth" }));
  await pause(1800);

  step("4 the calendar: edit it directly");
  await click(page.getByRole("button", { name: /Edit in calendar/ }), 1500);
  const grip = page.locator('aside[aria-label="Studio"] section[data-day="Mon"] span.cursor-grab').first();
  const target = page.locator('aside[aria-label="Studio"] section[data-day="Sat"]');
  await moveTo(grip);
  await page.mouse.down();
  await target.scrollIntoViewIfNeeded();
  const tb = await target.boundingBox();
  await page.mouse.move(tb.x + tb.width / 2, tb.y + 24, { steps: 30 });
  await pause(500);
  await page.mouse.up();
  setCursor(tb.x + tb.width / 2, tb.y + 24);
  await pause(1500);
  const title = page.locator('aside[aria-label="Studio"] section[data-day="Sat"] textarea').first();
  await click(title, 300);
  await title.evaluate((el) => el.setSelectionRange(el.value.length, el.value.length));
  await title.pressSequentially(" (Saturday edit)", { delay: 40 });
  await pause(800);
  await click(page.locator('aside[aria-label="Studio"] section[data-day="Sat"] button[title="Click to change status"]').first(), 900);

  step("5 hooks, kept and editable");
  await click(page.locator('aside[aria-label="Studio"]').getByRole("button", { name: "Hooks", exact: true }), 1500);
  await click(page.locator('aside[aria-label="Studio"]').getByRole("button", { name: "Pin", exact: true }).first(), 900);
  await click(page.locator('aside[aria-label="Studio"]').getByRole("button", { name: /^pinned/ }), 1500);
  await click(page.locator('aside[aria-label="Studio"]').getByRole("button", { name: /^all \d/ }), 900);

  step("6 research: real posts, opened on our own poster");
  await click(page.locator('aside[aria-label="Studio"]').getByRole("button", { name: "Research", exact: true }), 1800);
  await click(page.locator('aside[aria-label="Studio"] .grid button').first(), 3000);
  await page.keyboard.press("ArrowRight"); await pause(2200);
  await page.keyboard.press("Escape"); await pause(900);
  await click(page.getByRole("button", { name: "Close panel" }), 900);

  step("7 the canvas: see every researched video on the node");
  await click(page.getByRole("button", { name: "Hide chat" }).first(), 1500);
  await click(page.getByRole("button", { name: "Fit workflow" }), 2500);
  await click(page.locator(".react-flow__node button").filter({ hasText: /See all/ }).first(), 2200);
  await page.locator(".react-flow__node .overflow-y-auto").first().evaluate((el) => el.scrollTo({ top: el.scrollHeight, behavior: "smooth" })).catch(() => {});
  await pause(2200);
  await click(page.getByRole("button", { name: "Show fewer" }), 1500);
  await click(page.getByRole("button", { name: "Chat", exact: true }), 1500);

  step("8 make a video and post it, with approval (demo)");
  await ask("Make Saturday's video and post it");
  await page.getByRole("button", { name: "Go", exact: true }).waitFor({ timeout: 120000 });
  await pause(1500);
  await click(page.getByRole("radio", { name: "Now, everywhere" }), 400);
  await click(page.getByRole("radio", { name: "Dry & witty" }), 400);
  await click(page.getByRole("button", { name: "Go", exact: true }), 300);
  await idle();
  await pause(2500);

  step("9 the sidebar is one click away");
  await click(page.getByRole("button", { name: "Expand sidebar" }), 2000);
  await click(page.getByRole("button", { name: "Collapse sidebar" }), 1500);

  await close();
  console.log("saved to", OUT);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
