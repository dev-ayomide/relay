# How Relay works

> **7 Dec 2026:** the server code now runs as a separate Express service (`apps/api`, on Fly.io). The web app forwards `/api/*` to it. File links below point to the new locations; diagrams that say "Next.js API route" now mean this service, and Vercel function limits no longer apply to it.

This is the deep dive behind the [README](../README.md). It covers the agent first, then the models, the whole app, and each feature's pipeline. Every claim points at the file that implements it. There's also a visual version: [`architecture.html`](architecture.html).

**In one line:** the browser keeps the data, the server keeps the secrets, and each request carries everything the agent needs.

---

## 1. The agent

Relay's agent is a Vercel AI SDK [`ToolLoopAgent`](../apps/api/src/modules/agent/agent.ts), built fresh for every request. The SDK runs the loop: model step, validate the tool input with Zod, check approval, run the tool, repeat. Our code is the tools, the approval policy, and what the tools draw on the canvas.

```mermaid
flowchart LR
  subgraph Browser
    Msg["Your message"]
    Ctx["Project context<br/>brand profile · linked accounts<br/>calendar · goals"]
  end

  subgraph Server["POST /api/agent"]
    Inst["Instructions<br/>rebuilt per request"]
    Loop{{"ToolLoopAgent<br/>max 8 steps<br/>one tool per step"}}
    Policy["toolApproval<br/>(publish only)"]
    Tools["Tools<br/>Zod input → execute"]
  end

  Msg & Ctx --> Inst --> Loop
  Loop -- "tool call" --> Policy
  Policy -- "allowed / approved" --> Tools
  Policy -- "needs your yes" --> Stop(["run pauses:<br/>approval-requested"])
  Tools -- "result" --> Loop
  Tools -. "data-node parts<br/>(canvas, live)" .-> Browser
  Loop -- "text + tool parts" --> Browser
```

**Settings** ([`apps/api/src/modules/agent/agent.ts`](../apps/api/src/modules/agent/agent.ts)):

| Setting | Value | Why |
|---|---|---|
| `model` | `modelFor("orchestrate")`: Muse Spark, then Ember | See §2 |
| `instructions` | [`agentInstructions(project, tools)`](../apps/api/src/modules/agent/instructions.ts) | The brand profile, goals, linked accounts and the calendar *as the user edited it*, so "write hooks for Tuesday" means their Tuesday |
| `stopWhen` | `isStepCount(8)` | A step is a model call plus maybe a tool (research takes about 40 s), so 8 steps fit inside Vercel's 300 s limit |
| `parallelToolCalls` | `false` | One tool per step keeps the canvas in the order the user asked for things |
| `activeTools` | [`pickTools`](../apps/api/src/modules/agent/phases.ts) | Only the tools this run needs (below) |
| `toolApproval` | `{ publish, send_reply }` | Posting and replying are refused or wait for the user (§6) |
| `experimental_toolApprovalSecret` | `APPROVAL_SECRET` | Approvals are signed, so a browser can't forge a "yes" |

### The tools

Each tool is a `tool({ description, inputSchema, execute })` in [`apps/api/src/modules/agent/tools/`](../apps/api/src/modules/agent/tools). Structured results come from `Output.object` with Zod schemas, so nothing parses free text.

| Tool | What it does | Built on |
|---|---|---|
| `read_source` | The product's site → brand profile (audience, voice, pillars, hashtags). Any other link, an attached PDF or text file, or pasted text → summary, facts with their exact quote (a fact whose quote isn't found in the text is dropped, so briefs only get real proof), dated updates for a changelog, and post ideas. A link read in the last day isn't read again | Jina Reader + Muse Ember |
| `research` | A topic, account or post across TikTok, YouTube, Bluesky and Instagram (business accounts), ranked against each account's normal and grouped into hook patterns. Results are cached per platform in `research_snapshot` | Apify, YouTube Data API, Bluesky AppView, Meta Graph + Ember |
| `plan_calendar` | A week's calendar (count defaults to the user's posts-per-week goal), or add, change or remove one post. Single-post edits match by day, platform or title words and make no model call | Ember (week only) |
| `write_brief` | Audience, promise, proof, format and the one number a post should move | Ember |
| `draft_content` | Three different angles on a brief, checked in code (length, safe zones, brand rules, repeats, unsupported claims, voice on frame 1), read by a critic, fixed at most twice; the best is picked with the reason | Ember writes, Spark critiques |
| `find_assets` | Real pictures before AI ones: images the user attached in chat (a model looks at each and labels it), screenshots of the site's main pages (taken at most weekly; blank captures retried, never kept) and slides made before. Kept as artifacts of type `asset`; `make_media` takes one by id | Jina, Muse Spark |
| `make_media` | A video *story* (scenes, voiceover, captions, end card, §4), or a carousel or single image drawn on the server from a draft: satori → resvg → JPEG slides in Blob, last slide a real screenshot of the site | Ember, Muse Image, ElevenLabs, Jina, satori, resvg |
| `review_content` | An editor's review grounded in measurements (§5): a video, a carousel or image (Spark looks at the slides), a draft or a pasted post. Written content goes through the same checks in code as drafts | SAM 3.1 + Muse Spark |
| `publish` | Posts to Facebook, Instagram or TikTok, only with approval (§6) | Graph API, TikTok API |
| `get_performance` | Real numbers from linked accounts or a public TikTok profile, each post against the account's own normal and each account against its niche on the same platform (§7) | Graph, TikTok, Apify + Ember |
| `reply` | Reads comments on the linked Instagram and Facebook accounts' recent posts. Code leaves out the account's own, ones it already answered, ones over 30 days old, spam and lone emoji, and ranks questions first (at most 6). Ember drafts an answer to each from the brand facts only, skipping anything not to answer in public; replies are checked in code (length, hashtags, links other than the product's site, stock openers, emoji, near-copies) with one fix round. Sends nothing | Meta Graph + Ember |
| `send_reply` | Posts the agreed answers under their comments, one at a time, only with approval (§6) | Meta Graph |
| `request_connection` | Shows the account-linking card | Runs in the browser |

**Only the tools a run needs.** The tools fall into three groups: understand (`research`, `read_source`, `get_performance`), create (`write_brief`, `draft_content`, `find_assets`, `make_media`, `review_content`) and distribute (`plan_calendar`, `publish`, `reply`, `send_reply`, plus `research` for planning). Memory tools and `request_connection` are always there. A chat run gets the groups its latest message points at, matched by words in code with no model call; a message that names none ("yes, do it"), or a run resuming after an approval, gets every group. The instruction lines about hidden tools are left out too, so a "how are my posts doing?" run has a shorter prompt and can't wander into making a video. Wake-ups (phase 4) get understand plus `plan_calendar`; content runs get create plus `read_source`. A compile-time check fails if a new tool isn't in a group.

### How a turn runs across browser and server

The browser drives each turn ([`apps/web/lib/runtime/agent-turn.ts`](../apps/web/lib/runtime/agent-turn.ts)) instead of `useChat`, so several chats can run at once while you switch between them. Each streamed chunk goes through a pure function, [`project()`](../apps/web/lib/client/view.ts), that turns AI SDK message parts into chat cards and canvas nodes.

```mermaid
sequenceDiagram
  participant U as You
  participant B as Browser (agent turn)
  participant A as POST /api/agent
  participant M as Muse Spark
  participant T as Tools

  U->>B: "Make a video, then post it to Facebook"
  B->>A: messages + project context
  A->>M: instructions + tools
  M->>T: make_media
  T-->>B: data-node parts (canvas updates live)
  T-->>M: story id + caption
  M->>T: publish (needs approval)
  A-->>B: stream ends with approval-requested
  B->>U: approval card with the real video
  U->>B: "Save draft"
  B->>A: same history + signed approval answer
  A->>T: publish runs (signature verified)
  T-->>B: "Saved as a private draft" + link
```

A turn makes at most 4 rounds like this. One round ends when the run stops for an approval or a browser tool, and the next round resends the history with the answer added.

### The canvas is drawn by the tools

[`canvasNode()`](../apps/api/src/modules/agent/canvas.ts) writes `data-node` parts with a stable id (`<action>-<toolCallId>`), so start, progress and done update one node in place. [`runOnNode()`](../apps/api/src/modules/agent/canvas.ts) wraps every tool body: a failure turns the node red with a readable reason and reaches the model as the same safe message.

---

## 2. Models: model-agnostic by task

Tools never name a provider. They ask for a **task**, and [`apps/api/src/ai/models.ts`](../apps/api/src/ai/models.ts) maps it to an ordered chain:

```ts
export const ROUTES = {
  orchestrate: [`meta:${spark}`, "meta:muse-ember-1.0"],  // the agent loop
  subtask:     ["meta:muse-ember-1.0", `meta:${spark}`],  // structured jobs inside tools
};
```

```mermaid
flowchart LR
  Tool["tool / agent<br/>modelFor(task)"] --> Chain["chain for the task<br/>(models without a key are skipped)"]
  Chain --> First["first model"]
  First -- "429, 5xx or network<br/>before any output" --> Next["same call replayed<br/>on the next model"]
  First -- "ok" --> Out["result"]
  Next --> Out
```

- **Meta's Model API is OpenAI-compatible**, so it runs through `@ai-sdk/openai` with Meta's base URL. Adding Claude or Gemini is one entry in `PROVIDERS` plus the chains.
- **Failover** is a `wrapLanguageModel` middleware. It replays the call on the next model only if the failure happened *before* any output. Errors after streaming has started aren't retried, because the user has already seen partial output.
- **Reasoning effort** (`low` for Spark, `minimal` for Ember) is injected into the request body, because the SDK only sends it for OpenAI's own model ids. Muse defaults to `high`, which adds several seconds per step.
- **Video understanding and SAM 3.1** use direct `fetch` calls, because the SDK has no shape for them ([`apps/api/src/integrations/media/meta-media.ts`](../apps/api/src/integrations/media/meta-media.ts)).

---

## 3. The whole app: one Next.js app, no database

```mermaid
flowchart LR
  subgraph Browser["Browser: source of truth"]
    UI["Workspace<br/>chat · canvas · Studio"]
    Turn["Agent turn loop"]
    LS[("localStorage<br/>projects · chats · messages")]
    Render["Remotion web renderer<br/>(MP4 in the tab)"]
    UI <--> Turn <--> LS
  end

  subgraph Next["Next.js route handlers: stateless"]
    Agent["/api/agent"]
    Site["/api/site"]
    Jobs["/api/jobs/:id"]
    Upload["/api/media/upload<br/>Blob upload tokens"]
    Connect["/api/connect/:platform"]
  end

  subgraph Providers["Providers (keys in env only)"]
    Meta["Meta Model API<br/>Spark · Ember · Image · SAM 3.1"]
    Research["Jina · Apify"]
    Voice["ElevenLabs"]
    Blob[("Vercel Blob")]
    Social["Graph API · TikTok API"]
  end

  Turn --> Agent
  UI --> Site & Jobs & Connect
  Render -- "token" --> Upload
  Render -- "reel.mp4" --> Blob
  Agent --> Meta & Research & Voice & Blob & Social
  Site --> Research & Meta
  Connect --> Social
```

| Data | Lives in | Why |
|---|---|---|
| Projects, chats, AI SDK messages, canvas, calendar, hooks, research | `localStorage` (export/import as JSON) | No accounts and no database. It survives reloads. |
| Videos | Vercel Blob `stories/<id>/`: story.json, scenes, voice, site screenshot, reel.mp4 | The browser renders the MP4, and the server only stores files |
| Uploaded videos for review | Vercel Blob `uploads/`, deleted after a day | Sent straight from the browser, up to 100 MB |
| Last good research per hashtag set | Blob `research/` | Fallback when the scraper fails |
| Social tokens | AES-256-GCM encrypted httpOnly cookie ([`session.ts`](../apps/api/src/security/session.ts)) | No store needed, and page scripts can't read it |
| Approvals | In the message history, HMAC-signed | The browser can't forge one |
| Usage cap | Signed cookie (80 runs/day) + in-memory burst limit (12/min) ([`usage.ts`](../apps/api/src/security/usage.ts)) | Protects the keys on a public URL |

**First visit.** The workspace sends new visitors to [onboarding](../apps/web/app/onboarding/page.tsx): site read → accounts → goals. Onboarding hands the project over once, through `sessionStorage`, with a stable id so it can't be added twice ([`handoff.ts`](../apps/web/lib/client/handoff.ts)). Goals and posts per week reach the agent's instructions and the planner.

---

## 4. Video: a story rendered in the browser

A video is **data**, not pixels ([`packages/shared/src/story.ts`](../packages/shared/src/story.ts)). The server writes the story. The browser plays it and turns it into an MP4.

```mermaid
flowchart LR
  Idea["make_media(video)"] --> Board["Ember: storyboard<br/>hook · 3-4 scenes · voiceover · CTA"]
  Board --> Scenes["Muse Image<br/>each scene, 9:16 → sharp → JPEG"]
  Board --> Voice["ElevenLabs<br/>voice + character timings"]
  Board --> Shot["Jina<br/>screenshot of the product's site"]
  Scenes & Voice & Shot --> Story[("story.json<br/>Blob stories/&lt;id&gt;/")]
  Story --> Player["Remotion Player<br/>plays immediately"]
  Story --> Web["Remotion web renderer<br/>H.264 + AAC in the tab, ~15 s"]
  Web --> MP4[("reel.mp4<br/>Blob")]
  MP4 --> Use["review_content · publish"]
```

- **Making the story** ([`make-story.ts`](../apps/api/src/video/make-story.ts)) takes about 40 s. Scenes, voice and the site screenshot run in parallel. If the voiceover or the screenshot fails, the video is made without it.
- **The composition** ([`apps/web/components/reel/Reel.tsx`](../apps/web/components/reel/Reel.tsx)) has slow camera moves, crossfades, a hook title, three-word captions timed to the voice with the current word highlighted, and an end card showing the real site in a browser window. [`timeline()`](../packages/shared/src/story.ts) stretches the scenes to cover the voiceover. Caption colours fall back to a readable yellow when the brand colour is too dark.
- **The MP4** is rendered by a queue in the tab ([`render-reel.ts`](../apps/web/lib/client/render-reel.ts)). It's uploaded with a Blob client token that only allows `stories/<id>/reel.mp4` for a story that exists ([`upload/route.ts`](../apps/api/src/modules/media/routes.ts)).
- **Review and posting** wait up to 90 s for the MP4 ([`waitForReel`](../apps/api/src/video/make-story.ts)). If the tab closed early, the next visit renders it again.

There's no render server, no queue and no extra service. A server renderer (`@remotion/renderer` on a container host) could take over the MP4 step later without changing the story format.

---

## 5. Review: measured, then judged

[`review_content`](../apps/api/src/modules/agent/tools/review.ts) reviews a Relay video or an uploaded one as below. Carousels, images, drafts and pasted posts take a shorter path ([`content/review.ts`](../apps/api/src/modules/content/review.ts)): the checks in code run first, then Spark reads the words (and looks at the slides) with the failed checks as facts.

```mermaid
flowchart LR
  V["the video"] --> SAM["SAM 3.1<br/>track the product frame by frame"]
  SAM --> Facts["facts: first seen at Ns,<br/>on screen N% of frames, size"]
  V --> Spark["Muse Spark watches<br/>picture + sound"]
  Facts -- "in the prompt" --> Spark
  Spark --> Card["score · rubric · timestamped fixes"]
```

SAM's output is parsed into numbers ([`parseTracking`](../apps/api/src/integrations/media/meta-media.ts)), and those numbers go into Spark's prompt as facts. So the review can't claim "the product shows up early" when it doesn't. Rubric scores are normalised to 0-100 even when the model answers out of 10.

---

## 6. Posting: approval that can't be skipped or faked

[`publishApproval`](../apps/api/src/modules/agent/tools/publish.ts) runs before you're asked:

```mermaid
flowchart TD
  Call["publish(platform, video, caption)"] --> Allowed{"platform in<br/>PUBLISH_ALLOW?"}
  Allowed -- no --> Deny["refused with a reason<br/>(you're never asked)"]
  Allowed -- yes --> Linked{"account linked?"}
  Linked -- no --> Deny
  Linked -- yes --> TT{"visibility the platform<br/>can't do? (public TikTok,<br/>private Instagram)"}
  TT -- yes --> Deny
  TT -- no --> Ask["approval card<br/>signed request"]
  Ask -- "Don't post" --> No["declined"]
  Ask -- "Approve" --> Verify["server verifies the signature"] --> Post["post"]
```

| Platform | How it posts | Default |
|---|---|---|
| Facebook Page | `video_reels`: start → upload → finish, then wait for processing | **Private draft** (`video_state=DRAFT`) |
| Instagram | Reel container from the MP4's URL → publish | Public (the API has no private option) |
| TikTok | Direct Post with `FILE_UPLOAD`, single chunk | **Only me**, with comments, Duet and Stitch off, until TikTok audits the app |

**Replies** go through the same gate: [`sendReplyApproval`](../apps/api/src/modules/agent/tools/reply.ts) refuses a platform not in `PUBLISH_ALLOW` or not linked, and otherwise shows the replies, each under the comment it answers, with "Send" and "Don't send". The agent is told to send only replies `reply` drafted, as the user agreed them. TikTok has no public API for comments.

**Linking accounts** opens a login popup with a state cookie. Facebook stores the Page token, which doesn't expire. TikTok tokens last a day and are refreshed automatically ([`tiktok.ts`](../apps/api/src/integrations/social/tiktok.ts)). The browser only ever sees account names.

---

## 7. Performance: real numbers, maths in code

[`get_performance`](../apps/api/src/modules/agent/tools/performance.ts) reads every linked account and any public TikTok handle, in parallel:

```mermaid
flowchart LR
  FB["Facebook Page posts<br/>reactions · comments · shares"] --> A
  IG["Instagram media<br/>likes · comments"] --> A
  TTL["Linked TikTok<br/>views (video.list)"] --> A
  TTP["Public TikTok profile<br/>via Apify"] --> A
  A["analyze()<br/>pure functions<br/>each post vs your normal"] --> N["vs niche median, same platform<br/>(research from the last week)"]
  N --> E["Ember writes advice<br/>from the numbers only"]
  E --> Card["insights card + canvas node"]
```

- **The maths is plain code** ([`packages/shared/src/insights.ts`](../packages/shared/src/insights.ts)): posts per week over 28 days, median views and interactions, engagement per 100 views, the last 7 days against the weeks before, best and worst posts, and ratios against the niche. Each post gets `vsNormal`, its views (or interactions where there are no views) over the account's median, once there are at least 4 posts; the latest post and any at 2× or half the normal are named. Those standouts are what phase 4's "a post at 2× your normal" signal will use. The model only writes the advice, and it's told to use only those numbers.
- **One failure doesn't sink the report.** An account that can't be read (expired login, missing scope, private profile) is listed in `skipped`, and the others are still analysed.
- **Profile reads keep branded posts and drop pinned ones.** The scraper flags most of a brand's own posts as ads, and pinned posts are old hits that would skew the "recent" numbers.

---

## 8. Research

- **Site → profile** ([`brand.ts`](../apps/api/src/modules/site/service.ts)): [Jina Reader](../apps/api/src/integrations/research/jina.ts) returns the page as markdown, and Ember extracts the profile. URLs pass through an SSRF guard ([`url.ts`](../apps/api/src/integrations/research/url.ts)) that refuses internal and private addresses.
- **Niche** ([`research.ts`](../apps/api/src/modules/agent/tools/research.ts)): Apify returns the top recent TikToks for up to 3 hashtags. Each post is ranked by `views / √(followers + 5000)`, so a small account's breakout beats a big account's average post. Ember groups the hooks into patterns. If the scraper fails, the last good scrape for those hashtags is used, and the card says so ([`cache.ts`](../apps/api/src/integrations/research/cache.ts)).

---

## 9. Failures, limits and edge cases

| Situation | What happens |
|---|---|
| A model is rate-limited or down | The same call is replayed on the next model in the chain (§2) |
| A tool fails | Its node turns red with a readable reason, and the model gets the same message and can explain or retry |
| Any error reaches the user | [`RelayError`](../apps/api/src/http/errors.ts) codes map to safe messages and HTTP statuses. Stack traces and provider internals stay in server logs |
| Oversized or malformed request | A capped JSON reader ([`http.ts`](../apps/api/src/http/validate.ts)) and Zod schemas on every route. Chat history is validated with `safeValidateUIMessages` |
| Public URL abuse | Signed daily cap plus a per-IP burst limit |
| TikTok permission missing | The error names the missing scope ("didn't grant permission to list your videos"), instead of "login expired" |
| Voiceover or site screenshot fails | The video is made without it |
| Scraper down | Cached research, labelled as such |
| Tab closed before the MP4 finished | Rendered again on the next visit |
| Agent run would pass 300 s | The step cap (8) and one tool per step keep it inside the limit |

**What being storeless costs:** data is per browser (export/import moves it), scheduled posting would need something awake later, and the MP4 needs an open tab. Each of these is a new adapter (a database, a scheduler, a render worker), not a UI rewrite.

---

## 10. Tests

`npm test` runs 96 unit tests with Vitest. Nothing touches the network: providers are mocked at `fetch` or module level.

| Area | File |
|---|---|
| Stream → chat cards and canvas nodes | [`view.test.ts`](../apps/web/lib/client/view.test.ts) |
| Approval policy | [`publish.test.ts`](../apps/api/src/modules/agent/tools/publish.test.ts) |
| Insights maths; the insights tool's failure handling | [`analyze.test.ts`](../packages/shared/src/insights.test.ts), [`insights.test.ts`](../apps/api/src/modules/agent/tools/insights.test.ts) |
| Video timeline, captions, ids and paths | [`story.test.ts`](../packages/shared/src/story.test.ts) |
| SAM parsing, score normalisation | [`media.test.ts`](../apps/api/src/modules/agent/tools/media.test.ts) |
| Scraper parsing (ads, pinned, malformed output) | [`tiktok.test.ts`](../apps/api/src/integrations/research/tiktok.test.ts) |
| TikTok handles and permission errors | [`social/tiktok.test.ts`](../apps/api/src/integrations/social/tiktok.test.ts) |
| Onboarding handoff (including blocked storage) | [`handoff.test.ts`](../apps/web/lib/client/handoff.test.ts) |
| Encrypted cookies, SSRF guard, errors, JSON limits, uploads, workspace files | `session`, `url`, `errors`, `http`, `uploads`, `workspace-file` tests |

---

## Folder map

```
app/            pages (workspace, onboarding) and API routes (agent, site, jobs, media, connect)
lib/agent/      the agent: config, models, instructions, schemas, canvas writer, tools/
apps/api/src/video/      the story format and timeline (shared), the story maker (server)
lib/insights/   insights maths (pure)
apps/api/src/integrations/media/      Muse Image, ElevenLabs, SAM 3.1, Spark video review, Blob uploads
apps/api/src/integrations/research/   Jina Reader, Apify scraper, research cache, SSRF guard
apps/api/src/integrations/social/     Graph API and TikTok clients, connect flow
lib/security/   encrypted accounts cookie, signed usage cap
lib/client/     browser: transport, stream → view, MP4 render queue, onboarding handoff
lib/runtime/    browser: agent turn loop, chat runner, filing results
components/     workspace, chat, canvas, Studio, cards, the Remotion composition (reel/)
```
