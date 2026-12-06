# Relay

**An AI agent that runs social distribution for a product.** Give it your site and it learns the product. Then just ask: it researches what's working in your niche, plans your week, writes in your voice, makes the video, reviews it like an editor, and posts it, only after you approve.

Every request becomes a row of real actions on a **workflow canvas** beside the chat, and what the agent produces (the calendar, hooks, research) lands in a **Studio** panel you edit directly.

![Relay workspace: chat, canvas and Studio](demo/screens/workspace.png)

> Built for the Zyrelyx Global AI Hackathon. One Next.js app, no database, no logins. End-to-end walkthrough: [`demo/relay-end-to-end.mp4`](demo/relay-end-to-end.mp4).

---

## Core features

### 1. An agent that picks its own tools

You write in plain language ("research my niche, then plan the week and write Monday's hooks"); the agent decides which tools to call, in what order, and explains the result in a sentence or two. It's a Vercel AI SDK `ToolLoopAgent` running on Meta's **Muse Spark 1.3**:

- **Tools, not scripts.** `read_site`, `scout_niche`, `plan_week`, `write_copy`, `make_video`, `critique_video`, `publish`, `get_insights`, plus `request_connection`, which runs in the browser. Each is a Zod-typed `tool()` in [`lib/agent/tools/`](lib/agent/tools).
- **Model-agnostic.** Tools ask for a *task* (`orchestrate`, `subtask`), never a provider. [`lib/agent/models.ts`](lib/agent/models.ts) maps each task to an ordered chain (Spark → Ember) and replays a failed call on the next model on 429/5xx. Adding Claude or Gemini is one line.
- **Grounded in your product.** Every request carries the brand profile, the linked accounts and your edited calendar, so "write hooks for Tuesday" means *your* Tuesday.
- **Draws as it works.** Tools stream `data-node` parts; the canvas shows each action start, progress and finish, and a failed tool turns its node red with a readable reason.

### 2. Reads your site, researches your niche

- **Site → brand profile.** [Jina Reader](https://jina.ai/reader) fetches the page; Muse Ember turns it into audience, voice, content pillars and niche hashtags. Internal and IP addresses are refused (SSRF guard).
- **What's working right now.** Apify pulls the top recent TikToks for those hashtags; they're ranked by views *relative to the creator's follower count* (so a small account's breakout beats a big account's average post), and Ember groups the hooks into patterns. The board shows real covers; posts open on our own poster with "Play here" / "Open on TikTok".

### 3. Plans and copy you can edit

**Insights from real numbers.** `get_insights` reads the linked accounts (Facebook Page posts, Instagram media, TikTok videos) and any public TikTok handle through Apify, so it works for a competitor or before anything is linked. Pure functions ([`lib/insights/analyze.ts`](lib/insights/analyze.ts)) measure cadence, median views and engagement, the last week against the weeks before, and best and worst posts, then compare them with the niche research. Ember only writes the advice from those measured facts, and an account that can't be read is reported, not fatal.

`plan_week` drafts a calendar built on the research; `write_copy` writes hooks, captions, hashtag sets or script beats in your voice. Both are structured outputs (`Output.object`) and both land in **Studio**: a Calendar you edit in place (drag between days, change time, platform, status) and a Hooks library (edit, pin, copy). Chat cards stay read-only snapshots, so there's one source of truth.

### 4. Makes a video, then reviews it like an editor

```mermaid
flowchart LR
  Idea["Idea"] --> Board["Muse Ember<br/>storyboard · voiceover · caption"]
  Board --> Scenes["Muse Image<br/>3-4 scenes, 9:16"]
  Board --> Voice["ElevenLabs<br/>voice + word timings"]
  Board --> Site["Jina<br/>screenshot of your site"]
  Scenes & Voice & Site --> Story[("story.json<br/>Vercel Blob")]
  Story --> Player["Remotion Player<br/>plays at once"]
  Story --> MP4["Remotion web renderer<br/>MP4 in your browser → Blob"]
  MP4 --> Review["critique_video"]
  Review --> SAM["SAM 3.1<br/>where is the product?"]
  Review --> Spark["Muse Spark watches<br/>hook · pacing · CTA"]
  SAM -- "measurements as facts" --> Spark
```

- **`make_video`** makes a 12-20 s vertical video in about 40 seconds. Ember writes a storyboard (hook, 3-4 scenes, a voiceover that ends on the product, CTA); Muse Image draws each scene; ElevenLabs reads the voiceover with word timings; Jina screenshots the product's site for the end card. The result is a *story*: data, not pixels. [Remotion](https://remotion.dev) turns it into a video with slow camera moves, crossfades, word-by-word captions, a hook title and an end card showing the real site in a browser window ([`components/reel/Reel.tsx`](components/reel/Reel.tsx)).
- **No render server.** The Remotion Player shows the video the moment the story exists, and the Remotion web renderer encodes the MP4 (720×1280, H.264 + AAC) in the user's browser in about 15 seconds, then uploads it to Vercel Blob. Review and posting use that MP4; if it isn't there yet they wait for it.
- **`critique_video`** reviews a Relay video or one you attach (uploaded to Meta's Files API). **SAM 3.1** tracks the product frame by frame: when it first appears, how often it's on screen, how much of the frame it fills. **Muse Spark** then watches the video (picture and sound) and scores hook, pacing, product visibility, captions and audio, and call to action, with timestamped fixes. SAM's numbers go into Spark's prompt as facts, so the review can't claim the product shows up early when it doesn't.

### 5. Posts only after you approve

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as /api/agent
  participant P as toolApproval policy
  participant G as Meta Graph API

  B->>A: "Post it to our Facebook page, privately"
  A->>P: publish({ platform, jobId, caption, visibility })
  alt not in PUBLISH_ALLOW, or no account linked
    P-->>B: refused with a reason (you're never asked)
  else allowed
    P-->>B: approval request, HMAC-signed
    B->>B: approval card shows the real video · "Save draft" or "Don't post"
    B->>A: same message, answer recorded
    A->>A: verify signature
    A->>G: upload Reel → finish as DRAFT → wait for processing
    G-->>B: "Saved as a private draft" + link
  end
```

- **Linking accounts:** Facebook Login for Business in a popup; Relay keeps the Page's own token (it doesn't expire) in an AES-256-GCM encrypted httpOnly cookie. The browser only ever sees names.
- **Approval is enforced, not polite.** AI SDK `toolApproval` refuses disallowed or unlinked platforms before you're asked; everything else waits for your answer, and the approval is signed with `experimental_toolApprovalSecret` so a browser can't forge a "yes".
- **Facebook posts default to a private draft** (`video_state=DRAFT`, only Page admins see it). Instagram API posts are always public.
- **TikTok** uses Login Kit and the Content Posting API (Direct Post). Until TikTok audits the app, posts are private ("only me") and the account has to be private; Relay says so on the card, keeps comments, Duet and Stitch off, and links TikTok's Music Usage Confirmation as its guidelines require. Tokens last a day and are refreshed automatically.

---

## Architecture

**The browser keeps the data, the server keeps the secrets, the providers keep the long jobs.** Route handlers are stateless; each request carries what it needs. Full write-up: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) (visual version: [`docs/architecture.html`](docs/architecture.html)).

```mermaid
flowchart LR
  subgraph Browser["Browser · source of truth"]
    UI["Workspace<br/>chat · canvas · Studio"]
    Turn["Agent turn<br/>(lib/runtime/agent-turn.ts)"]
    LS[("localStorage<br/>projects · chats · AI SDK messages")]
    UI <--> Turn
    Turn <--> LS
  end

  subgraph Next["Next.js route handlers · stateless"]
    Agent["POST /api/agent<br/>ToolLoopAgent → UI message stream"]
    Site["POST /api/site<br/>site → brand profile"]
    Media["POST /api/media · GET /api/jobs/:id<br/>uploads · render links"]
    Connect["/api/connect/:platform<br/>login popup · callback · disconnect"]
  end

  subgraph Providers["Providers · keys in env"]
    Meta["Meta Model API<br/>Spark · Ember · Image · SAM 3.1"]
    Research["Jina Reader · Apify"]
    Voice["ElevenLabs<br/>voiceover"]
    Blob[("Vercel Blob<br/>stories · MP4s · uploads")]
    Graph["Meta Graph API · TikTok API"]
  end

  Turn -- "messages + project" --> Agent
  Agent -- "text · tool parts · data-node parts" --> Turn
  UI --> Site
  UI --> Media
  UI -- "popup" --> Connect
  Connect -- "encrypted httpOnly cookie" --> UI
  Agent --> Meta & Research & Voice & Blob & Graph
  Site --> Research & Meta
  Media --> Meta & Blob
  UI -- "renders MP4 (Remotion)" --> Blob
  Connect --> Graph
```

### One request through the agent

```mermaid
sequenceDiagram
  participant U as You
  participant B as Browser (agent turn)
  participant A as POST /api/agent
  participant M as Muse Spark
  participant T as Tools

  U->>B: "Research my niche, then plan the week"
  B->>A: messages + project (brand, calendar, linked accounts)
  A->>M: instructions + tools
  M->>T: scout_niche → plan_week (one at a time)
  T-->>B: data-node parts (canvas updates as they happen)
  T-->>M: results (posts, patterns, plan)
  M-->>B: short reply, tool outputs → cards + Studio
  Note over B: browser tools and approvals are answered here,<br/>then the same message continues on the server
```

| Data | Lives in | Why |
|---|---|---|
| Projects, chats, messages, canvas, calendar, hooks, research | `localStorage` (export/import as JSON) | No accounts, no database; survives reloads |
| Videos | Vercel Blob: `stories/<id>/` (story.json, scenes, voice, site, reel.mp4) | The browser renders the MP4; the server only stores files |
| API keys | Server env only | Never sent to the browser |
| Social tokens | AES-256-GCM encrypted httpOnly cookie | No store needed; page scripts can't read it |
| Post approvals | In the chat history, HMAC-signed by the server | The browser can't forge a "yes" |
| Daily usage cap | Signed cookie + in-memory burst limit | Protects the keys on a public URL |

---

## Limitations, honestly

- **Facebook is the live posting channel.** Instagram posting is built and works through the same approval flow, but it's switched off (`PUBLISH_ALLOW`) until a dedicated test account is linked. TikTok posting works for private posts only until TikTok audits the app ([guide](docs/SOCIAL_SETUP.md)).
- **Insights read public counts.** Facebook gives reactions, comments and shares (views need `read_insights`); Instagram gives likes and comments; TikTok views come from the public profile, or from the linked account when the login grants `video.list`.
- **Videos are still images in motion**, not generated footage: camera moves, crossfades, captions and a voiceover over Muse Image scenes. It's fast and free to render; a text-to-video model can replace the scenes later without changing the rest.
- **The MP4 is made in the browser** that asked for the video (Chrome, Edge or Safari with WebCodecs). Close the tab before it finishes and the next visit renders it again.
- **Data is per browser.** Use Export/Import workspace (sidebar) to move it. Linked accounts must be connected again.
- **Uploads for review** go straight from the browser to Vercel Blob (up to 100 MB, deleted after a day) when `BLOB_READ_WRITE_TOKEN` is set; without it they pass through the server and Vercel caps them at 4.5 MB.

---

## Folder structure

```
app/
  page.tsx                      the workspace (first visit goes to onboarding)
  onboarding/page.tsx           site → accounts → goals, hands the project to the workspace
  icon.svg · favicon.ico        the Relay mark
  api/
    agent/route.ts              POST: one agent run, streamed (UI message stream)
    site/route.ts               POST: read a site into a brand profile
    media/route.ts              GET: upload limits · POST: small-upload fallback (→ Meta Files API)
    media/upload/route.ts       Blob client-upload tokens: review uploads and finished MP4s
    jobs/[id]/route.ts          GET: a video's status, story and MP4 link
    connect/route.ts            GET: which platforms can be linked, which are linked (names only)
    connect/[platform]/         GET: start the login popup · DELETE: disconnect
    connect/[platform]/callback Facebook / TikTok login callback: state check, token exchange, cookie

lib/
  agent/                        server: the agent itself
    agent.ts                    ToolLoopAgent config: model, tools, approval policy, step budget
    models.ts                   task → model chains, failover, reasoning effort
    instructions.ts             system prompt, rebuilt per request from the project
    schemas.ts                  Zod schemas shared by server and browser
    canvas.ts                   data-node writer: how tools draw on the canvas
    tools/                      research · create (plan, copy) · media (video, review) · publish · browser
  video/                        stories: data model + timeline (shared), the story maker (server)
  media/                        Muse Image, ElevenLabs voice, Files API, Spark video review, SAM 3.1, Blob uploads
  research/                     Jina Reader, Apify TikTok scraper, SSRF-safe URL guard
  social/                       Meta Graph client (Pages, Instagram, Reels), TikTok client, connect flow
  security/                     encrypted accounts cookie, signed usage cap
  client/                       browser: stream transport, stream → view projection, MP4 render queue
  runtime/                      browser: agent turn loop, chat runner, filing results, workspace file
  demo/                         scripted actions (offline mode, insights demo)
  store.tsx                     workspace state, persistence, public actions
  errors.ts · http.ts · env.ts  visitor-safe errors, capped JSON reader, environment in one place

components/
  Workspace.tsx                 shell: sidebar, layouts, top bar, toast
  chat/                         messages, composer (uploads), suggestion chips, first-run screen
  canvas/                       React Flow canvas, nodes, animated edges
  studio/                       Calendar · Hooks · Research side panel
  content/                      cards: video, review, publish approval, niche board, plan, lightbox
  accounts/ · onboarding/       linking accounts, site read
  reel/                         the Remotion composition: scenes, captions, end card
  icons/ · ui/                  platform and action icons, shared small components

docs/                           architecture, next steps, setup checklist, social setup guide
demo/                           walkthrough recorders (Playwright), videos, screenshots
```

---

## Getting started

```bash
npm install
```

```bash
cp .env.example .env.local
```

Fill in at least `META_MUSE_API_KEY` (the agent) and `SESSION_SECRET` / `APPROVAL_SECRET` (`openssl rand -base64 32` each). Research needs `JINA_API_KEY` and `APIFY_TOKEN`; video needs `BLOB_READ_WRITE_TOKEN` (and `ELEVENLABS_API_KEY` for the voiceover); posting needs the Meta and/or TikTok app keys and `PUBLISH_ALLOW`. Every key is optional: a feature without its key says so, and with no model key at all the app runs a scripted offline demo.

```bash
npm run dev
```

Open http://localhost:3000, or http://localhost:3000/onboarding to start from your own site.

| Script | What it does |
|---|---|
| `npm run dev` | Dev server (Turbopack) |
| `npm test` | 96 unit tests (Vitest), no network: URL guard, stream projection, approval policy, cookie crypto, SAM parsing, story timeline and captions, onboarding handoff, scraper parsing, TikTok scope errors, insights maths and the insights tool's failure handling (mocked providers)… |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm run build` | Production build |

Guides: [accounts and keys](docs/SETUP_CHECKLIST.md) · [connecting Instagram, Facebook and TikTok](docs/SOCIAL_SETUP.md).

### Safety switches

- **`PUBLISH_ALLOW`** lists the platforms that may really post (e.g. `facebook` or `facebook,instagram`). Empty means nothing posts; anything not listed is refused before you're asked.
- **Every post needs your approval** in the chat, and Facebook defaults to a private draft.
- **`META_USE_TEST_ACCOUNTS`** (development only) links test tokens from `.env.local` instead of the login dialog. Ignored in production.
- **`MUSE_CONTRIBUTOR=false`** switches from the cheap Contributor models (Meta may train on inputs) to the standard ones.

---

## Tech

Next.js 16 (App Router) · React 19 · Vercel AI SDK 7 · Meta Model API (Muse Spark, Ember, Image, SAM 3.1) · Remotion (Player + web renderer) · ElevenLabs · Vercel Blob · Zod · Tailwind CSS 4 · React Flow · Motion · Vitest · Playwright (walkthrough recording).
