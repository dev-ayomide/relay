// Phase 1 walkthrough against local servers: sign-in, a seeded judge workspace with an account
// linked, a run that keeps going after its tab is closed, another browser picking it up, Stop,
// separate workspaces, and signing out. Each browser window is recorded to its own file.
// Usage: node record-phase1.js <outDir>   (needs `npm run dev` and `npm run db:seed` first)
const path = require("path");
const { open } = require("./recorder");

const OUT = process.argv[2] || path.join(__dirname, "video-phase1");
const PASSWORD = process.env.DEMO_PASSWORD || "relay-local";

/** A caption across the top of the frame, so the video explains itself. */
async function caption(page, text) {
  await page.evaluate((t) => {
    let el = document.getElementById("__caption");
    if (!el) {
      el = document.createElement("div");
      el.id = "__caption";
      Object.assign(el.style, { position: "fixed", left: "50%", bottom: "28px", transform: "translateX(-50%)", zIndex: 2147483645, background: "rgba(11,11,12,.88)", color: "#fff", font: "500 15px system-ui,sans-serif", padding: "10px 18px", borderRadius: "999px", pointerEvents: "none", maxWidth: "80vw", textAlign: "center", transition: "opacity .3s" });
      document.body.appendChild(el);
    }
    el.textContent = t;
    el.style.opacity = t ? "1" : "0";
  }, text);
}

async function signIn(r, username, password = PASSWORD) {
  const { page, click, type, pause } = r;
  await type(page.getByLabel("Username"), username, 45);
  await type(page.getByLabel("Password"), password, 45);
  await click(page.getByRole("button", { name: /Sign in/ }), 300);
  await pause(600);
}

(async () => {
  // ---------- Browser 1 ----------
  const one = await open(path.join(OUT, "1"));
  {
    const { page, pause, click, ask, step, close } = one;
    await page.goto("http://localhost:3000/");
    await page.waitForURL(/signin/);
    await pause(800);
    await caption(page, "Signed out: Relay sends you to sign in. There's no sign-up.");
    await pause(2200);

    step("wrong password");
    await caption(page, "A wrong password gets the same message as an unknown user");
    await signIn(one, "judge", "not-my-password");
    await page.getByText("don't match").waitFor();
    await pause(2200);

    step("sign in as judge");
    await caption(page, "Sign in with the judge login made by the seed script");
    await page.getByLabel("Username").fill("");
    await page.getByLabel("Password").fill("");
    await signIn(one, "judge");
    await page.waitForURL("http://localhost:3000/");
    await pause(2500);
    await caption(page, "The example project is ready, with the owner's Instagram already linked");
    await pause(3500);

    step("start a run");
    await caption(page, "Start a run…");
    await click(page.getByRole("button", { name: "New chat" }).filter({ visible: true }).first(), 900);
    await ask("Plan 3 posts for next week");
    await page.getByText(/Planning \d+ posts/).first().waitFor({ timeout: 90000 });
    await caption(page, "…and close the tab while Relay is still working");
    await pause(2500);
    step("close tab");
    await close();
  }

  // ---------- Browser 2 ----------
  const two = await open(path.join(OUT, "2"));
  {
    const { page, pause, click, ask, idle, step, close } = two;
    await page.goto("http://localhost:3000/signin");
    await pause(600);
    await caption(page, "A different browser: sign in again");
    await signIn(two, "judge");
    await page.waitForURL("http://localhost:3000/");
    await pause(1500);
    step("picked up");
    await caption(page, "The run kept going on the server. This browser picks it up and sees it finish.");
    await page.locator('button[aria-label="Stop"]').waitFor({ state: "detached", timeout: 120000 }).catch(() => {});
    await pause(3000);
    await caption(page, "The plan was saved to the project's calendar, with no browser open");
    await click(page.getByRole("button", { name: /Calendar/ }).filter({ visible: true }).first(), 2500);
    await pause(2500);
    await click(page.getByRole("button", { name: /Calendar/ }).filter({ visible: true }).first(), 800);

    step("earlier chats");
    await caption(page, "Every chat lives on the server, so earlier chats are here too");
    await click(page.getByRole("button", { name: /Expand sidebar/ }), 1200).catch(() => {});
    await pause(2500);

    step("stop");
    await caption(page, "Stop is explicit: it ends the run on the server, not just in this tab");
    await click(page.getByRole("button", { name: "New chat" }).filter({ visible: true }).first(), 900);
    await ask("What's working in my niche right now?");
    await page.locator('button[aria-label="Stop"]').waitFor();
    await pause(900);
    await click(page.locator('button[aria-label="Stop"]'), 1500);
    await caption(page, "Stopped: the server ends the run and keeps what it had");
    await pause(3000);

    step("sign out");
    await caption(page, "Sign out…");
    await click(page.getByRole("button", { name: /Expand sidebar/ }), 1000).catch(() => {});
    await click(page.getByRole("button", { name: /Sign out/ }), 1500);
    await page.waitForURL(/signin/);

    step("owner");
    await caption(page, "…and sign in as the owner: a separate workspace, with none of the judge's chats");
    await signIn(two, "owner");
    await page.waitForURL("http://localhost:3000/");
    await pause(4000);
    await caption(page, "");
    await pause(800);
    await close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
