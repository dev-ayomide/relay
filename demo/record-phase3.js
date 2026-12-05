// Walkthrough 2 (Phase 3): linking accounts and posting with approval, against the real Meta API.
// Usage: CHROME_PATH=/path/to/chrome node record-phase3.js <outDir>
// In development the connect popup links the test accounts from .env; with PUBLISH_ALLOW=facebook
// the Facebook post is a real private draft on the Page and Instagram is refused by policy.
const path = require("path");
const { open } = require("./recorder");

const OUT = process.argv[2] || path.join(__dirname, "video-phase3");

(async () => {
  const { page, pause, click, clickPopup, ask, idle, step, close, W, H } = await open(OUT);
  await page.goto("http://localhost:3000");
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.context().clearCookies();
  await page.reload();
  await page.mouse.move(W / 2, H / 2);
  await pause(2000);

  step("1 nothing linked yet; TikTok isn't set up on this server");
  await page.getByRole("button", { name: /Connect TikTok/ }).hover().catch(() => {});
  await pause(1500);

  step("2 ask to make and post: no account, so the agent asks to connect");
  await ask("Make a video about our best feature and post it to our Facebook page.");
  await idle(240000);
  await pause(2000);

  step("3 connect Facebook from the card (popup)");
  await clickPopup(page.locator("main").getByRole("button", { name: /Facebook/ }).last(), 1800);

  step("4 post privately, with approval");
  await ask("Done, it's linked. Post it privately now.");
  const go = page.getByRole("button", { name: /Save draft|Post to Facebook/ });
  await go.waitFor({ timeout: 150000 });
  await pause(2500);
  await click(go, 500);
  await page.getByText(/Saved as a private draft on|Live on|still processing/).first().waitFor({ timeout: 180000 });
  await idle(150000);
  await pause(2500);

  step("5 connect Instagram, then try to post there: refused by policy");
  await click(page.getByRole("button", { name: "Connected accounts" }), 900);
  await clickPopup(page.getByRole("button", { name: "Connect", exact: true }).first(), 900);
  await pause(1200);
  await page.keyboard.press("Escape");
  await page.mouse.click(W / 2, 40);
  await pause(600);
  await ask("Post it to Instagram too.");
  await page.getByText(/Not posted/).last().waitFor({ timeout: 150000 });
  await idle(150000);
  await pause(2500);

  step("6 the accounts list, and the canvas");
  await click(page.getByRole("button", { name: "Connected accounts" }), 2500);
  await page.mouse.click(W / 2, 40);
  await click(page.getByRole("button", { name: "Hide chat" }).first(), 1200);
  await click(page.getByRole("button", { name: "Fit workflow" }), 3000);
  await click(page.getByRole("button", { name: "Chat", exact: true }), 1500);

  await close();
  console.log("saved to", OUT);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
