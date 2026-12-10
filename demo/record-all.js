// Every feature through Phase 3, start to finish, against local servers and the real models:
// sign-in, memory, research, reading a PDF, briefs and drafts, pictures and carousels, review,
// a video (and a run that survives a reload), the week's plan and a one-post edit, performance,
// comment replies, posting with approval, recall in a new chat, sign-out.
// Usage: node record-all.js <outDir> <filesDir>
//   (needs `npm run dev`, and `npm run db:seed -w @relay/api -- --reset judge` first)
// Nothing is ever posted: the walkthrough only answers "Don't post", and it aborts any request
// from the page that carries an approval, as a second guard.
const fs = require("fs");
const path = require("path");
const { open } = require("./recorder");

const OUT = process.argv[2] || path.join(__dirname, "video-all");
const FILES = process.argv[3] || __dirname;
const PASSWORD = process.env.DEMO_PASSWORD || "relay-local";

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
  const { page, pause, click, type, ask, idle, step, close, waits } = r;
  const results = [];
  const check = async (name, fn) => {
    try {
      await fn();
      results.push(["PASS", name]);
    } catch (e) {
      results.push(["FAIL", `${name}: ${String(e.message).split("\n")[0]}`]);
      step(`  FAIL ${name}: ${e.message.split("\n")[0]}`);
    }
  };

  // Second guard: no approval ever leaves the page.
  await page.route("**/api/**", (route) => {
    const body = route.request().postData() ?? "";
    if (/"approved"\s*:\s*true/.test(body)) {
      step("  BLOCKED a request carrying an approval");
      return route.abort();
    }
    return route.continue();
  });

  const newChat = async () => {
    await click(page.getByRole("button", { name: "New chat" }).filter({ visible: true }).first(), 900);
  };
  const studio = page.getByRole("complementary", { name: "Studio" });
  const lastText = () => page.locator("main").last().innerText();
  /** Attach a file and send it; resolves once the message (with the upload done) is in the chat. */
  const attach = async (file) => {
    await page.setInputFiles("input[type=file][accept*=pdf]", path.join(FILES, file));
    await page.locator('button[aria-label="Stop"]').waitFor({ timeout: 120000 });
  };
  const scene = async (title, text, fn) => {
    step(title);
    await newChat();
    await caption(page, text);
    await pause(1200);
    await check(title, fn);
  };

  step("sign in");
  await page.goto("http://localhost:3000/");
  await page.waitForURL(/signin/);
  await caption(page, "Relay runs social media for one product. Judges sign in; there's no sign-up.");
  await type(page.getByLabel("Username"), "judge", 40);
  await type(page.getByLabel("Password"), "wrong-password", 25);
  await click(page.getByRole("button", { name: /Sign in/ }), 1500);
  await check("wrong password is refused", () => page.getByText(/password|try again/i).first().waitFor({ timeout: 8000 }));
  await page.getByLabel("Password").fill("");
  await type(page.getByLabel("Password"), PASSWORD, 40);
  await click(page.getByRole("button", { name: /Sign in/ }), 300);
  await page.waitForURL("http://localhost:3000/");
  await caption(page, "The workspace: chats on the left, the agent's work on the canvas, Studio on the right");
  await pause(3500);

  await scene("1 memory: tell it once", "Phase 2: tell Relay something once…", async () => {
    await ask("Quick note for the future: I post at 8pm, our audience is mostly in Lagos, and never call Tempo cheap.");
    await idle();
    await click(page.getByTitle("Open Memory").filter({ visible: true }).first(), 1500);
    await caption(page, "…each fact is saved separately, in your words, and marked as from you");
    await studio.getByText("Lagos").first().waitFor({ timeout: 30000 });
    await pause(4000);
  });

  await scene("2 research", "Phase 3: research what's working, across TikTok, YouTube and Bluesky", async () => {
    await ask("What's working for focus and productivity apps on TikTok, YouTube and Bluesky right now?");
    await idle(300000);
    await caption(page, "Real posts with links and dates, ranked against each account's own normal");
    await pause(3000);
    await page.mouse.wheel(0, 500);
    await pause(3500);
  });

  await scene("3 read a PDF", "read_source: attach a PDF, get facts quoted word for word", async () => {
    await page.getByPlaceholder(/Ask anything/).fill("What's worth posting about in these release notes?");
    await attach("tempo-release-notes.pdf");
    await idle(240000);
    await caption(page, "Every fact keeps its exact quote, so posts can't claim what the source doesn't say");
    await pause(5000);
  });

  await scene("4 brief and drafts", "write_brief and draft_content: three angles, checked in code, then by a critic", async () => {
    await ask("Write a TikTok script about the Google Calendar sync from the release notes.");
    await idle(300000);
    await caption(page, "Three angles; each passes the rules (no 'cheap'), length and proof checks before it's shown");
    await pause(3000);
    await page.mouse.wheel(0, 600);
    await pause(4000);
  });

  await scene("5 pictures and a carousel", "find_assets: your own pictures come before AI images", async () => {
    await page.getByPlaceholder(/Ask anything/).fill("Use this photo of my desk in posts");
    await attach("desk-timer.png");
    await idle(180000);
    await pause(1500);
    await newChat();
    await caption(page, "make_media: a carousel drawn on the server, with your photo and site screenshots");
    await ask("Make an Instagram carousel about planning deep work blocks.");
    await page.getByText("planning deep work blocks").first().waitFor({ timeout: 15000 });
    await idle(420000);
    await pause(2000);
    const slide = page.locator("img[src*='/media/']").first();
    await slide.waitFor({ timeout: 30000 });
    await click(slide, 2000);
    await click(page.getByRole("button", { name: "Next slide" }).first(), 1500).catch(() => {});
    await click(page.getByRole("button", { name: "Next slide" }).first(), 1500).catch(() => {});
    await page.keyboard.press("Escape");
    await pause(800);
  });

  await scene("6 review", "review_content: an editor's read before you post", async () => {
    await ask(
      'Review this caption before I post it on Instagram: "Tempo is the cheapest focus app ever!!! Download now and 10x your productivity, guaranteed. #focus #productivity #app #study #work #deepwork #timer #pomodoro #students #remote #tips #hustle"',
    );
    await idle(240000);
    await caption(page, "It catches the banned word, the unproven claim and the hashtag pile, and says how to fix each");
    await pause(5000);
  });

  await scene("7 video, and a run that outlives the tab", "make_media: a short video with a voiceover", async () => {
    await ask("Make a 15 second TikTok video about the Google Calendar sync.");
    await pause(25000);
    await caption(page, "Reload mid-run: the run lives on the server, so it carries on");
    await page.reload();
    await pause(4000);
    await idle(600000);
    await caption(page, "The finished video");
    await pause(5000);
  });

  await scene("8 plan the week, then edit one post", "plan_calendar: a week of posts from the research and what Relay knows", async () => {
    await ask("Plan next week's posts for TikTok and Instagram.");
    await idle(300000);
    await pause(2500);
    await caption(page, "One-post edits need no model call: only that post changes");
    await ask("Move Tuesday's TikTok post to 6pm.");
    await idle(180000);
    await click(page.getByRole("button", { name: /Calendar/ }).filter({ visible: true }).first(), 1500);
    await caption(page, "The calendar in Studio, where you can edit it by hand too");
    await pause(4500);
  });

  await scene("9 performance", "get_performance: each post against your own normal and the niche", async () => {
    await ask("How are my Instagram posts doing?");
    await idle(240000);
    await pause(5000);
  });

  await scene("10 replies", "reply: comments worth answering, with drafted answers", async () => {
    await ask("Any comments on my posts I should answer?");
    await idle(240000);
    await pause(4000);
    const any = await page.getByRole("button", { name: /Don.t send|Don.t post/ }).count();
    if (!any) {
      await ask("Send the first reply.");
      await idle(120000);
    }
    const no = page.getByRole("button", { name: /Don.t send/ }).first();
    if (await no.isVisible().catch(() => false)) {
      await caption(page, "Sending is always your call. Here: don't send.");
      await pause(2500);
      await click(no, 2500);
    }
  });

  await scene("11 posting needs approval", "publish: nothing posts without your approval", async () => {
    await ask("Make a single Instagram image saying 'Plan your deep work before 9am', then post it to Instagram.");
    const no = page.getByRole("button", { name: /Don.t post/ }).first();
    await no.waitFor({ timeout: 480000 });
    await caption(page, "The approval card shows exactly what will go out, and where. Here: don't post.");
    await pause(4500);
    await click(no, 2500);
    await idle(120000);
    await pause(3000);
  });

  await scene("12 recall in a new chat", "A brand-new chat still knows what you said", async () => {
    await ask("What time do I post, and where's my audience?");
    await idle();
    await check("recalls 8pm and Lagos", async () => {
      const t = await lastText();
      if (!/8\s?pm|20:00/i.test(t) || !/Lagos/i.test(t)) throw new Error("answer misses 8pm or Lagos");
    });
    await pause(4000);
  });

  step("sign out");
  await caption(page, "");
  await click(page.getByText("Sign out").first(), 2000).catch(() => {});
  await pause(1500);

  fs.writeFileSync(path.join(OUT, "waits.json"), JSON.stringify(waits));
  fs.writeFileSync(path.join(OUT, "results.txt"), results.map((x) => x.join(" ")).join("\n") + "\n");
  console.log(results.map((x) => x.join(" ")).join("\n"));
  await close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
