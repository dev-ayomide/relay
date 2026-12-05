# Relay

**An AI agent that runs social distribution for a product.** Give it your site; it learns the product, researches what's working in your niche, plans your week, writes in your voice, makes the video and posts it to Instagram, TikTok and Facebook, but only after you approve.

You talk to it in a chat. Every request becomes a row of real actions on a **workflow canvas** beside the chat, and everything it produces (the calendar, hooks, research) lands in a **Studio** panel you can edit directly.

![Relay workspace: chat, canvas and Studio](demo/screens/workspace.png)

> Built for the Zyrelyx Global AI Hackathon. One Next.js app, no database, no logins. Walkthroughs: [`demo/relay-walkthrough.mp4`](demo/relay-walkthrough.mp4) (Phases 0-2) and [`demo/relay-phase3.mp4`](demo/relay-phase3.mp4) (linking accounts and posting).

---

## What works today

| Area | Status | How |
|---|---|---|
| Agent | **Real** | Vercel AI SDK `ToolLoopAgent` on Meta's **Muse Spark 1.3**, failing over to **Muse Ember** on 429/5xx |
| Reading your site | **Real** | Jina Reader → Muse Ember → a structured brand profile (audience, voice, pillars, hashtags) |
| Niche research | **Real** | Apify pulls top TikToks for your hashtags, ranked by views relative to followers; Ember groups the hooks into patterns |
| Weekly plan, hooks, captions | **Real** | Structured output (`Output.object`), filed into the editable Calendar and Hooks |
| Linking accounts | **Real** (Facebook, Instagram) | Facebook Login for Business in a popup; tokens in an encrypted cookie |
| Posting | **Real** (Facebook) | Reels to a Page, behind a signed approval; private draft by default. Instagram is built but switched off with `PUBLISH_ALLOW` |
| Video, critique, insights | Demo | Scripted cards, labelled "demo"; real rendering (deAPI) and critique (Muse Spark + SAM 3.1) are Phase 4 |
| TikTok | Not set up | Needs a TikTok developer app ([guide](docs/SOCIAL_SETUP.md#3-tiktok-login-kit--content-posting-api)) |

The plan and progress live in [`docs/NEXT_STEPS.md`](docs/NEXT_STEPS.md).

---

## Architecture

The principle: **the browser keeps the data, the server keeps the secrets, the providers keep the long jobs.** Route handlers are stateless; each request carries what it needs. The full write-up is [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md), with a visual version in [`docs/architecture.html`](docs/architecture.html).

### The whole app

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
    Connect["/api/connect/:platform<br/>login popup · callback · disconnect"]
  end

  subgraph Providers["Providers · keys in env"]
    Meta["Meta Model API<br/>Muse Spark · Ember"]
    Research["Jina Reader · Apify"]
    Graph["Meta Graph API<br/>Pages · Instagram"]
  end

  Turn -- "messages + project" --> Agent
  Agent -- "text · tool parts · data-node parts" --> Turn
  UI --> Site
  UI -- "popup" --> Connect
  Connect -- "encrypted httpOnly cookie" --> UI
  Agent --> Meta & Research & Graph
  Site --> Research & Meta
  Connect --> Graph
```

| Data | Lives in | Why |
|---|---|---|
| Projects, chats, messages, canvas, calendar, hooks, research | `localStorage` | No accounts, no database; survives reloads |
| API keys | Server env only | Never sent to the browser |
| Social tokens | AES-256-GCM encrypted httpOnly cookie | No store needed; page scripts can't read it |
| Post approvals | Inside the chat history, HMAC-signed by the server | The browser can't forge a "yes" |
| Daily usage cap | Signed cookie + in-memory burst limit | Protects the keys on a public URL |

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
  M-->>B: short reply; tool outputs → cards + Studio
  Note over B: browser tools (make_video…) run here,<br/>their result is sent back and the run continues
```

### Posting, with approval

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as /api/agent
  participant P as toolApproval policy
  participant G as Meta Graph API

  B->>A: "Post it to our Facebook page, privately"
  A->>P: publish({ platform, caption, visibility })
  alt not in PUBLISH_ALLOW, or no account linked
    P-->>B: refused with a reason (you're never asked)
  else allowed
    P-->>B: approval request, HMAC-signed
    B->>B: approval card · you choose "Save draft" or "Don't post"
    B->>A: same message, answer recorded
    A->>A: verify signature
    A->>G: upload Reel → finish as DRAFT → wait for processing
    G-->>B: "Saved as a private draft" + link
  end
```

**Model-agnostic by design.** Tools and the loop ask for a *task* (`orchestrate`, `subtask`), never a provider. `lib/agent/models.ts` maps each task to an ordered chain of models and replays a failed call on the next one. Adding Claude or Gemini is one entry in that file.

---

## Folder structure

```
app/
  page.tsx                      the workspace
  onboarding/page.tsx           site → accounts → goals, hands the project to the workspace
  api/
    agent/route.ts              POST: one agent run, streamed (UI message stream)
    site/route.ts               POST: read a site into a brand profile
    connect/route.ts            GET: which platforms can be linked, which are linked (names only)
    connect/[platform]/         GET: start the login popup · DELETE: disconnect
    connect/[platform]/callback Facebook Login callback: state check, token exchange, cookie

lib/
  agent/                        server: the agent itself
    agent.ts                    ToolLoopAgent config: model, tools, approval policy, step budget
    models.ts                   task → model chains, failover middleware, reasoning effort
    instructions.ts             system prompt, rebuilt per request from the project
    schemas.ts                  Zod schemas shared by server and browser
    canvas.ts                   data-node writer: how tools draw on the canvas
    brand.ts                    site → brand profile
    tools/                      one file per group: research, create, publish, browser (demo)
  research/                     Jina Reader, Apify TikTok scraper, SSRF-safe URL guard
  social/                       Meta Graph client (login, Pages, Instagram, Reels) and connect flow
  security/                     encrypted accounts cookie, signed usage cap
  client/                       browser: stream transport, stream → view projection, onboarding handoff
  runtime/                      browser: agent turn loop, chat runner, filing tool results
  demo/                         scripted demo actions (offline mode and not-yet-real tools)
  store.tsx                     workspace state, persistence, public actions
  errors.ts · http.ts · env.ts  visitor-safe errors, capped JSON reader, environment in one place

components/
  Workspace.tsx                 shell: sidebar, layouts, top bar, toast
  chat/                         messages, composer, suggestion chips, first-run screen
  canvas/                       React Flow canvas, nodes, animated edges
  studio/                       Calendar · Hooks · Research side panel
  content/                      cards: niche board, plan, publish approval, lightbox player
  accounts/ · onboarding/       linking accounts, site read
  lab/                          Design Lab: swap component variants live (⌘.)
  icons/ · ui/                  platform and action icons, shared small components

docs/                           architecture, next steps, setup checklist, social setup guide
demo/                           walkthrough recorders (Playwright), videos, screenshots
public/media/sample-reel.mp4    what gets posted until real video rendering ships
```

---

## Getting started

```bash
npm install
```

```bash
cp .env.example .env.local
```

Fill in at least `META_MUSE_API_KEY` (the agent) and `SESSION_SECRET` / `APPROVAL_SECRET` (`openssl rand -base64 32` each). Research needs `JINA_API_KEY` and `APIFY_TOKEN`; posting needs the Meta app keys and `PUBLISH_ALLOW`. Every key is optional: a feature without its key says so, and with no model key at all the app runs a scripted offline demo.

```bash
npm run dev
```

Open http://localhost:3000, or http://localhost:3000/onboarding to start from your own site.

| Script | What it does |
|---|---|
| `npm run dev` | Dev server (Turbopack) |
| `npm test` | Unit tests (Vitest): URL guard, stream projection, approval policy, cookie crypto, body cap… |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm run build` | Production build |

Guides: [what accounts and keys you need](docs/SETUP_CHECKLIST.md) · [connecting Instagram, Facebook and TikTok](docs/SOCIAL_SETUP.md).

### Safety switches

- **`PUBLISH_ALLOW`** lists the platforms that may really post (e.g. `facebook`). Empty means nothing posts. Anything not listed is refused before you're even asked.
- **Every post needs your approval** in the chat, and Facebook defaults to a private draft.
- **`META_USE_TEST_ACCOUNTS`** (development only) links test tokens from `.env.local` instead of the login dialog. Ignored in production.
- **`MUSE_CONTRIBUTOR=false`** switches from the cheap Contributor models (Meta may train on inputs) to the standard ones.

---

## Tech

Next.js 16 (App Router) · React 19 · Vercel AI SDK 7 · Meta Model API (Muse Spark, Muse Ember) · Zod · Tailwind CSS 4 · React Flow · Motion · Vitest · Playwright (walkthrough recording).
