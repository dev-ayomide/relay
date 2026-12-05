// Shared recorder: a headless Chrome page with a visible cursor and video recording, plus the
// small set of moves every walkthrough uses. Needs `playwright` resolvable where it runs.
const { chromium } = require("playwright");

const W = 1440, H = 900;
// A normal desktop Chrome UA, so embeds (TikTok's player) treat the recorder like a visitor.
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";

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

async function open(outDir) {
  // Headless Chrome captures frames at the window/screen size, not the viewport: without both set
  // to the viewport, the bottom ~90 px of every frame comes out as a grey band.
  const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}), headless: true, args: [`--window-size=${W},${H}`] });
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, screen: { width: W, height: H }, deviceScaleFactor: 1, userAgent: UA, recordVideo: { dir: outDir, size: { width: W, height: H } } });
  await ctx.addInitScript(CURSOR);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.error("[page error]", e.message));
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
    await loc.waitFor({ state: "visible", timeout: 30000 });
    await moveTo(loc);
    await pause(180);
    await page.mouse.down(); await page.mouse.up();
    await pause(wait);
  }
  /** Click something that opens the connect popup, and wait for the popup to finish. */
  async function clickPopup(loc, wait = 800) {
    await loc.waitFor({ state: "visible", timeout: 30000 });
    await moveTo(loc);
    await pause(180);
    const [popup] = await Promise.all([page.waitForEvent("popup", { timeout: 15000 }), (async () => { await page.mouse.down(); await page.mouse.up(); })()]);
    await popup.waitForEvent("close", { timeout: 30000 }).catch(() => {});
    await pause(wait);
  }
  async function type(loc, text, delay = 32) {
    await click(loc, 200);
    await loc.pressSequentially(text, { delay });
    await pause(350);
  }
  async function ask(text) {
    await type(page.getByPlaceholder(/Ask anything/), text, 26);
    await page.keyboard.press("Enter");
  }
  /** Seconds since recording started, and the stretches spent waiting on real services. */
  const started = Date.now();
  const at = () => (Date.now() - started) / 1000;
  const waits = [];
  /** Wait for the agent to finish (the Stop button goes away). Real calls: be generous. */
  async function idle(timeout = 150000) {
    await pause(1200);
    const from = at();
    await page.locator('button[aria-label="Stop"]').waitFor({ state: "detached", timeout });
    waits.push([from, at()]);
  }
  /** Wait for something that depends on a real service, and log it as a wait. */
  async function waitFor(loc, timeout = 150000) {
    const from = at();
    await loc.waitFor({ timeout });
    waits.push([from, at()]);
  }
  const step = (s) => console.log(new Date().toISOString().slice(11, 19), s);
  const setCursor = (x, y) => { mx = x; my = y; };
  const close = async () => { await ctx.close(); await browser.close(); };
  return { page, pause, moveTo, click, clickPopup, type, ask, idle, waitFor, waits, step, setCursor, close, W, H };
}

module.exports = { open };
