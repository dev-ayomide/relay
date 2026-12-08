// Phase 2 walkthrough against local servers: memory across chats, a changed preference with its
// history, "I don't know", rules only the user sets, finding past work, forgetting, and the eval.
// Usage: node record-phase2.js <outDir> [evalOutput.txt]
//   (needs `npm run dev`, and `npm run db:seed -w @relay/api -- --reset judge` first)
const fs = require("fs");
const path = require("path");
const { open } = require("./recorder");

const OUT = process.argv[2] || path.join(__dirname, "video-phase2");
const EVAL = process.argv[3];
const PASSWORD = process.env.DEMO_PASSWORD || "relay-local";

/** A caption across the bottom of the frame, so the video explains itself. */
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

(async () => {
  const r = await open(OUT);
  const { page, pause, click, type, ask, idle, step, close } = r;
  const newChat = () => click(page.getByRole("button", { name: "New chat" }).filter({ visible: true }).first(), 900);
  const panel = page.getByRole("complementary", { name: "Studio" });

  step("sign in");
  await page.goto("http://localhost:3000/signin");
  await type(page.getByLabel("Username"), "judge", 40);
  await type(page.getByLabel("Password"), PASSWORD, 40);
  await click(page.getByRole("button", { name: /Sign in/ }), 300);
  await page.waitForURL("http://localhost:3000/");
  await pause(1500);

  step("tell it something");
  await caption(page, "Phase 2: Relay remembers. Tell it something once…");
  await pause(1500);
  await ask("Quick note for the future: I like to post at 6pm, and our audience is mostly in Lagos.");
  await idle();
  await pause(1200);

  step("memory card");
  await caption(page, "Saving is a step on the canvas, like research or writing: same card, its own Memory icon");
  await pause(4000);

  step("memory panel");
  await caption(page, "Click the card to open the Memory panel: what Relay knows, and where each piece came from");
  await click(page.getByTitle("Open Memory").filter({ visible: true }).first(), 1500);
  await caption(page, "Pinned blocks go in every prompt: brand, voice and goals start from the site read");
  await pause(4000);
  await panel.getByText("Lagos").first().waitFor({ timeout: 30000 });
  await panel.getByText("Lagos").first().scrollIntoViewIfNeeded();
  await caption(page, "Each fact is saved separately, in your words, marked as from you");
  await pause(4000);

  step("recall in another chat");
  await newChat();
  await caption(page, "A brand-new chat: the facts are recalled with no tool call and no extra model call");
  await ask("What time did I say I like to post?");
  await idle();
  await pause(3500);

  step("change it");
  await newChat();
  await caption(page, "Change your mind…");
  await ask("Change of plan: I want to post at 8pm from now on, not 6pm.");
  await idle();
  await panel.getByText(/8\s?pm/).first().waitFor({ timeout: 30000 });
  await caption(page, "…the new time replaces the old one, and Lagos stays");
  await pause(3000);
  await click(panel.getByText("History"), 800);
  await panel.locator("details").evaluate((d) => d.scrollIntoView({ block: "end", behavior: "smooth" }));
  await pause(800);
  await caption(page, "Nothing is deleted: the 6pm preference is kept as history, with every change logged");
  await pause(4500);
  await click(panel.getByText("History"), 600);

  step("before");
  await newChat();
  await ask("What time do I post, and what had I said before that?");
  await caption(page, "So Relay knows what's true now, and what was true before");
  await idle();
  await pause(3500);

  step("abstain");
  await newChat();
  await caption(page, "Ask about something it was never told…");
  await ask("What date did I tell you version 2 launches?");
  await idle();
  await caption(page, "…and it says it doesn't know, instead of inventing a date");
  await pause(3500);

  step("rules");
  await caption(page, "Rules are yours alone: only you can edit them, here");
  await panel.getByText("Pinned").scrollIntoViewIfNeeded();
  await click(page.getByRole("button", { name: "Edit Rules" }), 600);
  await type(panel.getByLabel("Rules"), "Never use the word \"hack\"\nNo emoji", 35);
  await click(panel.getByRole("button", { name: "Save" }), 1500);
  await pause(1500);
  await newChat();
  await caption(page, "Every writing tool now follows them");
  await ask("Write 3 hooks about focus timers for TikTok.");
  await idle();
  await pause(4000);

  step("find past work");
  await newChat();
  await caption(page, "Past work is searchable from any chat");
  await ask("Find the hooks you wrote about focus timers.");
  await idle();
  await caption(page, "The search shows on the canvas too, and the hooks come back as the same card they were written in");
  await pause(5000);

  step("forget");
  await caption(page, "Forget anything with one click. It moves to history, so it can be traced.");
  const lagos = panel.locator("div.group", { hasText: "Lagos" }).first();
  await lagos.scrollIntoViewIfNeeded();
  await click(lagos.getByRole("button", { name: "Forget" }), 1500);
  await pause(2500);

  if (EVAL && fs.existsSync(EVAL)) {
    step("eval");
    const lines = fs.readFileSync(EVAL, "utf8").split("\n").filter((l) => /^(PASS|FAIL)|passed/.test(l));
    await page.setContent(`<body style="margin:0;height:100vh;display:grid;place-items:center;background:#f6f6f3;font:16px system-ui">
      <div style="background:#fff;border-radius:24px;padding:36px 44px;box-shadow:0 10px 40px rgba(0,0,0,.08);min-width:720px">
        <div style="font-size:13px;color:#777;margin-bottom:6px">npm run eval:memory · real model, local API, MEMORY_DESIGN.md §8</div>
        <div style="font-size:24px;font-weight:600;margin-bottom:18px">Memory eval</div>
        ${lines.map((l) => (/passed/.test(l) ? `<div style="margin-top:16px;font-weight:600">${l}</div>` : `<div style="padding:5px 0;color:${l.startsWith("PASS") ? "#0a7d5a" : "#c0392b"}">${l.startsWith("PASS") ? "✓" : "✗"} ${l.replace(/^(PASS|FAIL)\s+/, "")}</div>`)).join("")}
      </div></body>`);
    await pause(6000);
  }
  await close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
