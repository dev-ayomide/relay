// Records a walkthrough of the Relay mock at http://localhost:3000.
// Usage: node record.js <outDir>
const { chromium } = require("playwright");
const path = require("path");

const CHROME = process.env.CHROME_PATH; // optional: a local Chrome/Chromium binary
const OUT = process.argv[2] || path.join(__dirname, "video");
const W = 1440, H = 900;

// A visible cursor, since headless video has none.
const CURSOR = `
  window.addEventListener('DOMContentLoaded', () => {
    const c = document.createElement('div');
    c.id = '__cursor';
    Object.assign(c.style, { position:'fixed', left:'0', top:'0', width:'22px', height:'22px', marginLeft:'-4px', marginTop:'-3px', zIndex: 2147483647, pointerEvents:'none', transition:'transform .12s' });
    c.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24"><path d="M4 2l15 9-6.5 1.5L9.5 19z" fill="#0B0B0C" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    document.body.appendChild(c);
    const ring = document.createElement('div');
    Object.assign(ring.style, { position:'fixed', width:'34px', height:'34px', marginLeft:'-17px', marginTop:'-17px', borderRadius:'50%', border:'2px solid #5B5BF6', opacity:'0', zIndex: 2147483646, pointerEvents:'none', transition:'opacity .35s, transform .35s', transform:'scale(.4)' });
    document.body.appendChild(ring);
    window.addEventListener('mousemove', e => { c.style.left = e.clientX+'px'; c.style.top = e.clientY+'px'; ring.style.left = e.clientX+'px'; ring.style.top = e.clientY+'px'; }, true);
    window.addEventListener('mousedown', () => { c.style.transform='scale(.85)'; ring.style.transition='none'; ring.style.opacity='.9'; ring.style.transform='scale(.4)'; requestAnimationFrame(()=>{ ring.style.transition='opacity .45s, transform .45s'; ring.style.opacity='0'; ring.style.transform='scale(1.2)'; }); }, true);
    window.addEventListener('mouseup', () => { c.style.transform='scale(1)'; }, true);
  });
`;

(async () => {
  const browser = await chromium.launch({ ...(CHROME ? { executablePath: CHROME } : {}), headless: true });
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, recordVideo: { dir: OUT, size: { width: W, height: H } } });
  await ctx.addInitScript(CURSOR);
  const page = await ctx.newPage();
  const pause = (ms) => page.waitForTimeout(ms);
  let mx = W / 2, my = H / 2;

  async function moveTo(loc) {
    await loc.scrollIntoViewIfNeeded().catch(() => {});
    const b = await loc.boundingBox();
    if (!b) throw new Error("no box");
    const x = b.x + b.width / 2, y = b.y + b.height / 2;
    await page.mouse.move(x, y, { steps: Math.max(12, Math.round(Math.hypot(x - mx, y - my) / 18)) });
    mx = x; my = y;
  }
  async function click(loc, wait = 500) {
    await moveTo(loc);
    await pause(180);
    await page.mouse.down(); await page.mouse.up();
    await pause(wait);
  }
  async function ask(text) {
    const box = page.getByPlaceholder(/Ask anything/);
    await click(box, 200);
    await box.pressSequentially(text, { delay: 28 });
    await pause(350);
    await page.keyboard.press("Enter");
  }
  const idle = async (timeout = 40000) => {
    await pause(800);
    await page.locator('button[aria-label="Stop"]').waitFor({ state: "detached", timeout });
  };

  await page.goto("http://localhost:3000");
  await page.evaluate(() => { localStorage.removeItem("relay.workspace.v2"); localStorage.removeItem("relay.lab.picks"); });
  await page.reload();
  await page.mouse.move(mx, my);
  await pause(2200);

  // 1 — first run: link accounts right above the chat box
  for (const name of ["Connect TikTok", "Connect Instagram"]) {
    await click(page.getByRole("button", { name }), 1300);
  }
  await pause(600);

  // 2 — freeform ask → niche research
  await ask("What's working for accounts like mine right now?");
  await idle();
  await pause(1500);

  // 3 — play a niche post full screen, browse, close
  const thumb = page.locator("main .columns-2 .cursor-pointer").first();
  await click(thumb, 2500);
  await page.keyboard.press("ArrowRight"); await pause(2200);
  await page.keyboard.press("Escape"); await pause(800);

  // 4 — make + post: the agent asks for an account it doesn't have yet? No — approve in place.
  await ask("Make a video from the top idea and post it");
  await page.getByRole("button", { name: "Go", exact: true }).waitFor({ timeout: 40000 });
  await pause(1500);
  await click(page.getByRole("radio", { name: "Now, everywhere" }), 400);
  await click(page.getByRole("radio", { name: "Dry & witty" }), 400);
  await click(page.getByRole("button", { name: "Go", exact: true }), 300);
  await idle();
  await pause(2500);

  // 5 — watch the generated video from the canvas, switch platform cut
  await click(page.locator('.react-flow__node[data-id^="create"] button').first(), 2200);
  await click(page.getByRole("button", { name: "4:5" }), 1800);
  await click(page.getByRole("button", { name: "1:1" }), 1800);
  await page.keyboard.press("Escape"); await pause(700);

  // 6 — expand the chat, then shrink it
  await click(page.getByRole("button", { name: "Expand chat" }), 1800);
  await click(page.getByRole("button", { name: "Shrink chat" }), 1500);

  // 7 — accounts stack: connect / disconnect
  await click(page.getByRole("button", { name: "Connected accounts" }), 1000);
  await click(page.getByRole("button", { name: "Connect", exact: true }).first(), 1500);
  await click(page.getByRole("button", { name: "Connected accounts" }), 800);

  // 8 — a second chat with its own workflow
  await click(page.getByRole("button", { name: "New chat" }), 1500);
  await ask("Plan my week, then write captions for it");
  await idle();
  await pause(1800);

  // 9 — hop between chats: each keeps its own canvas
  await click(page.locator("aside").getByText("What's working for accounts", { exact: false }).first(), 2200);
  await click(page.locator("aside").getByText("Plan my week", { exact: false }).first(), 2000);

  // 10 — new project, starting from its site
  await click(page.locator("aside button").filter({ hasText: "tempo.so" }).first(), 700);
  await click(page.getByRole("button", { name: "New project" }), 800);
  const url = page.getByPlaceholder("yourproduct.com");
  await url.pressSequentially("lumen.studio", { delay: 45 });
  await click(page.getByRole("button", { name: "Read site" }), 2600);
  await pause(1500);

  // 11 — design lab
  await page.keyboard.press("Meta+.");
  await pause(2200);

  await ctx.close();
  await browser.close();
  console.log("saved to", OUT);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
