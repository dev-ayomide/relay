# Relay — architecture

Relay is an AI agent that handles distribution for a product. You give it your site. It learns the product and links your Instagram, TikTok and Facebook accounts. From then on you ask it for anything in a chat: research the niche, plan a week, make a video, post it, review a cut. Each chat has its own **workflow canvas**, which shows the agent's actions as they happen.

Visual version: [`docs/architecture.html`](architecture.html).

## Ground rules for the hackathon build
- **Next.js only.** One Next.js app on Vercel: the UI plus route handlers. No database, Redis, queue or separate worker.
- **No accounts.** Nobody logs in. The browser holds each visitor's data.
- **The agent is built on the Vercel AI SDK.** `ToolLoopAgent` runs the loop, `tool()` defines tools, provider packages make it model-agnostic, `toolApproval` gates publishing, and the UI message stream feeds the chat and the canvas.
- **The server keeps no state.** Every request carries what it needs; secrets stay in environment variables.

---

## 1. Where each piece lives

```mermaid
flowchart LR
  subgraph Browser["Browser (source of truth)"]
    UI["Workspace UI<br/>chat · canvas · player"]
    Chat["agent turn (one per chat)"]
    LS[("localStorage<br/>projects · chats · messages")]
    IDB[("IndexedDB<br/>videos · frames · research cache")]
    UI <--> Chat
    Chat <--> LS
    UI <--> IDB
  end

  subgraph Next["Next.js route handlers (stateless)"]
    Agent["POST /api/agent<br/>ToolLoopAgent → UI message stream"]
    Jobs["GET /api/jobs/:id<br/>checks a provider job"]
    Connect["/api/connect/:platform<br/>OAuth start + callback"]
    Upload["POST /api/media<br/>video → Meta /v1/files"]
  end

  subgraph Ext["Providers (keys in env)"]
    Models["Meta Model API<br/>Muse Spark · Ember · Image · SAM 3.1<br/>(fallback: Claude · Gemini)"]
    Media["ElevenLabs voice · Vercel Blob"]
    Research["Jina · Firecrawl · Apify"]
    Social["Meta Graph · TikTok"]
  end

  Chat -- "messages + project context" --> Agent
  Agent -- "UI message stream:<br/>text · tool parts · data-* parts" --> Chat
  UI -- "job id saved on the node" --> Jobs
  UI --> Connect
  Connect -- "encrypted httpOnly cookie" --> UI
  Agent --> Models & Research & Media & Social
  Jobs --> Media & Social
```

| Data | Lives in | Why |
|---|---|---|
| Projects, chats, messages (`UIMessage[]`), canvas nodes | `localStorage` | Small JSON. Survives reloads. |
| Uploaded and rendered videos, frames, niche research cache | IndexedDB | Blobs, too big for localStorage. |
| API keys | Server env only | Never sent to the browser. |
| OAuth tokens per platform | Encrypted httpOnly cookie (`SESSION_SECRET`) | No store needed, and page scripts can't read it. |
| Pending approvals | Inside the chat's message history, signed with `experimental_toolApprovalSecret` | The browser can't forge "approved". |
| Videos (stories and MP4s) | Vercel Blob under `stories/<id>/`. The story id sits on the canvas node in localStorage. | A reload asks `GET /api/jobs/:id`; if the MP4 is missing, the browser renders it again. |

---

## 2. The agent

```mermaid
flowchart TB
  Req["POST /api/agent<br/>{ messages, project }"] --> Ctx["instructions + project context<br/>(brand · accounts · goals)"]
  Ctx --> Loop
  subgraph Loop["ToolLoopAgent"]
    direction LR
    Step["model step"] --> Calls{"tool calls?"}
    Calls -- "toolApproval says user-approval" --> Pause["approval-requested<br/>(run ends, browser answers)"]
    Calls -- "approved / not needed" --> Exec["execute(input, { abortSignal })"]
    Exec --> Step
    Calls -- "no / stopWhen hit" --> Done["final text"]
  end
  Loop --> Model["model from the registry<br/>+ fallback wrapper"]
  Exec --> Writer["writer.write({ type: 'data-node', id, data })<br/>canvas updates"]
  Loop --> Stream["createUIMessageStream → createUIMessageStreamResponse"]
  Writer --> Stream
```

### 2.1 Pieces
| Concern | AI SDK piece | Relay's own code |
|---|---|---|
| Loop | `new ToolLoopAgent({ model, instructions, tools, stopWhen, toolApproval })` | `instructions` built from the project the browser sends |
| Stop rules | `stopWhen: [isStepCount(12), hasToolCall("request_connection")]` | step budget sized to stay under Vercel Hobby's 300 s |
| Tools | `tool({ description, inputSchema: z.object(...), execute })` | one file per tool in `lib/agent/tools/` |
| Approval before posting | `toolApproval: { publish: "user-approval", schedule: "user-approval" }` + `experimental_toolApprovalSecret` | the existing approval card renders `approval-requested` parts and calls `addToolApprovalResponse` |
| Structured results | `output: Output.object({ schema })` on the plan, hooks and critique tools' inner calls | the Zod schemas for plan, hooks, critique and brand profile |
| Canvas updates | `createUIMessageStream({ execute: ({ writer }) => … })`, `writer.write({ type: "data-node", id, data })` with a stable `id` so updates replace the earlier part; `writer.merge(...)` for the agent's stream | the `data-node` shape = today's `CanvasNode` |
| Client | `DefaultChatTransport` + `readUIMessageStream` (see §2.6) | `lib/client/view.ts` turns `message.parts` into chat cards and canvas nodes |

### 2.2 Tools
| Group | Tools | Notes |
|---|---|---|
| Research | `read_site`, `scout_niche`, `web_search` | Jina/Firecrawl and Apify. `scout_niche` has Spark watch the top videos and SAM measure them (§2.4). Results cached in IndexedDB on the client (sent back as context). |
| Create | `write_copy`, `plan_week`, `make_image`, `make_video`, `critique_video` | `make_image` is Muse Image. `make_video` makes a story (scenes, voiceover, site screenshot) and the browser renders it with Remotion (§2.8). `critique_video` is Spark + SAM 3.1 on an uploaded file (§2.4). |
| Distribute | `publish`, `schedule`, `get_insights` | `publish` and `schedule` always need approval. `schedule` only on Facebook, which schedules natively (see §4). |
| Human | `request_connection` | No `execute` on the server. The browser shows the connect card and returns the result. |

Each tool writes `data-node` parts as it starts, progresses and finishes, and returns a small result (ids and short summaries). Raw scrape data and media never go back into the model's context.

### 2.3 Models: Meta Model API first, still model-agnostic

Meta's Model API (`https://api.meta.ai/v1`) is OpenAI-compatible (Responses and Chat Completions), so it plugs into the AI SDK through `@ai-sdk/openai` with a custom `baseURL`. No Meta-specific SDK is needed.

```ts
// lib/agent/models.ts
import { createProviderRegistry } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import { anthropic } from "@ai-sdk/anthropic";
import { google } from "@ai-sdk/google";

const meta = createOpenAI({ name: "meta", baseURL: "https://api.meta.ai/v1", apiKey: process.env.META_MUSE_API_KEY });
export const registry = createProviderRegistry({ meta, anthropic, google });

const spark = process.env.MUSE_CONTRIBUTOR === "false" ? "muse-spark-1.3" : "muse-spark-1.3-contributor";

// Per task, an ordered chain. Only providers with a key in env are kept.
export const routes = {
  orchestrate: [`meta:${spark}`, "meta:muse-ember-1.0", "anthropic:claude-opus-5-5", "google:<gemini>"],
  subtask:     ["meta:muse-ember-1.0", `meta:${spark}`],          // captions, hooks, extraction, routing
  watch:       [`meta:${spark}`, "meta:muse-ember-1.0"],          // reads video + audio directly (input_video)
} as const;
```

| Job | Model | Why | Price (per 1M tokens, in / out) |
|---|---|---|---|
| Orchestration while building and testing | `muse-spark-1.3-contributor` | Same model as Spark 1.3, about 12× cheaper. Meta may train on what you send, so use test data. 150 RPM. | $0.10 / $0.20 |
| Orchestration for the judged demo | `muse-spark-1.3` | Standard terms: inputs are not used for training. Switch with `MUSE_CONTRIBUTOR=false`. | $1.25 / $4.25 |
| Sub-tasks: captions, hooks, brand extraction, classifying scraped posts | `muse-ember-1.0` | Fast, cheap, tool calls and JSON schema. 3,000 RPM. No contributor variant. | $0.10 / $0.50 (≤200K input) |
| Watching a video: critique, "what does this competitor video do" | Spark (or Ember for bulk) with `input_video` | Reads frames and the audio track together, so no separate transcript step. MP4, ≤50 MB inline, ≤1 GiB via `/v1/files`. | as above |
| Object tracking in a video | `sam-3.1` | Measures, not opinions: where the product appears, from which frame, how big. See §2.4. | $0.20 per 1,000 frames (min 50) |
| Images: thumbnails, slides, first frame for image-to-video | `muse-image-1.0` | `/v1/images/generations` and `/edits`. Edits keep the product looking the same across shots. | $0.01 per image |
| Fallbacks | Claude, Gemini, then the scripted demo | The registry keeps any provider whose key is set. | — |

- **Router.** `pickModel(task)` returns the first model in the chain whose provider has a key.
- **Failover.** Our own middleware (`wrapLanguageModel`) moves to the next model on 429, 5xx or a refusal. The contributor model's 150 RPM is the likeliest 429, and Ember is next in the chain.
- **Provider-only settings** go in `providerOptions` via `defaultSettingsMiddleware`, e.g. Muse `reasoning.effort` (`"minimal"`…`"max"`, default `"high"`; `"max"` isn't available on the contributor model). The loop and tools never mention a provider.
- **Calls the AI SDK doesn't cover** (SAM's streamed mask format, video file uploads) go straight to `fetch` against the same base URL, inside the tool's `execute`. Check whether `@ai-sdk/openai` passes video file parts through to the Responses API; if it doesn't, `critique_video` uses `fetch` too.

### 2.4 Video understanding: Muse Spark + SAM 3.1

The two jobs are different. Spark gives judgement, SAM gives measurements. `critique_video` and `scout_niche` use both:

1. Upload the MP4 once: `POST /v1/files` (`purpose: "user_data"`) → `file-…` id, reused by both calls.
2. **SAM 3.1** (`/v1/responses`, `model: "sam-3.1"`, `input_video` + one short noun phrase such as `"red water bottle"` or `"person"`, `stream: true`) returns a box and mask per object per frame. We parse it with `@meta-sam/parser` and keep only numbers:
   - first frame the product appears (→ seconds, using the video's fps);
   - share of frames that show it, and its average size on screen;
   - whether a person or face is on screen in the first 2 seconds.
3. **Spark** watches the same file and returns the critique rubric (`Output.object`): hook, pacing, captions, call to action. The SAM numbers go into its prompt so it can't claim "the product shows up early" when it doesn't.
4. The canvas shows both: the rubric, and a strip of SAM boxes on a few keyframes.

**Upload size.** Vercel caps a function's request body at about 4.5 MB. Generated videos never pass through it: the browser uploads the MP4 it rendered straight to Blob, and the server hands platforms that URL (or fetches it for TikTok's upload). A video the user uploads goes from the browser straight to Vercel Blob (client upload: `/api/media/upload` issues a 10-minute token for one MP4/MOV ≤100 MB, kept for one day), and Spark and SAM read it by URL. Without a Blob store, uploads fall back to `/api/media` → Meta's Files API, which Vercel caps at 4.5 MB.

SAM limits: MP4/MOV (H.264/H.265), up to 15,000 frames (~10 min), 16 objects, one concept per request. No timestamps come back, only frame indexes.

### 2.5 Video generation: deAPI (original plan, replaced in §2.8)

`make_video` uses deAPI (`https://api.deapi.ai/api/v2`, `Authorization: Bearer $DEAPI`):

1. The agent writes a shot list (Ember, `Output.object`).
2. Muse Image draws the first frame of each shot (product + scene), so the product looks right.
3. `POST /videos/animations` (image-to-video, multipart, `first_frame_image`) with `Ltx2_5_22B_Dist_INT8`, 768×1344 (9:16), 24 fps, 72–241 frames (3–10 s). Returns `request_id`.
4. The browser polls `GET /api/jobs/:id`, which reads `GET /api/v2/jobs/{request_id}` (`pending` → `processing` → `done`/`error`, `retryable`). Webhooks would need a store, so we poll.
5. `result_url` is pre-signed and **expires**. The browser downloads it into IndexedDB straight away, and the server re-reads the job to get a fresh URL when it's time to publish.

Voiceover: ElevenLabs, then the backup key, then deAPI TTS (`Kokoro`). Free deAPI accounts are limited to **1 video per minute and 15 per day** per model, so the demo video is pre-rendered and live runs are a bonus. The $5 bonus unlocks after a card check (accounts made on or after 3 Dec 2026).

---

### 2.6 What was built differently from this plan (Phases 0-2)
- **No `useChat` in the browser.** Chats can keep running while you switch to another chat, and the existing store already owns what the screen shows. So `lib/runtime/agent-turn.ts` drives each run itself: the AI SDK's `DefaultChatTransport` sends it and `readUIMessageStream` reads it. A pure function (`lib/client/view.ts`) turns each chunk into chat cards and canvas nodes. The protocol is still the AI SDK's own UI message stream.
- **Browser tools instead of approval parts, for now.** Video, posting, critique and insights are tools with no `execute`. The run stops there, the browser runs the scripted card (including the approval card), adds the tool result and sends the history back. `toolApproval` becomes relevant when `publish` becomes a real server tool (Phase 3).
- **Only Meta is configured.** The registry and failover chain are the same, but the chains hold Muse models only, because no other provider has a key. Adding Claude or Gemini is one entry in `PROVIDERS` and the chains.

### 2.7 Video, as built (Phase 4)
- One continuous shot per video (Muse Image first frame → LTX-2.5), not the multi-shot + voiceover pipeline in §2.5. That needs a render step we don't have without a worker.
- No IndexedDB: renders are referenced by deAPI's request id and uploads by Meta's file id; links are fetched fresh via `GET /api/jobs/:id`.
- `make_video` waits for the render inside the agent run (≈90 s, well under 300 s) and only hands back a "still rendering" id past 150 s; the card then keeps checking.
- `critique_video` runs SAM before Spark so the review is grounded in measurements.

### 2.8 Video, as built now: stories rendered in the browser
deAPI's free limits (1 render a minute, 15 a day) and the lack of a render server led to a different design: a video is **data** (`lib/video/story.ts`), and the browser turns it into pixels.

1. `make_video` → `makeStory` (`lib/video/make-story.ts`): Ember writes the board (title, caption, 25-40 word voiceover ending on the product, CTA, accent, 3-4 scenes with an image prompt, on-screen text and a camera move). In parallel: Muse Image draws each scene (768×1344 → sharp → 720×1280 JPEG), ElevenLabs reads the voiceover with character timings (turned into word timings), and Jina screenshots the product's site. Everything goes to Blob under `stories/<id>/`, ending with `story.json`. About 40 s.
2. The chat card plays the story at once in the **Remotion Player** (`components/reel/Reel.tsx`: Ken Burns scenes, crossfades, a hook title, three-word captions timed to the voice with the current word highlighted, an end card with the site in a browser window).
3. `lib/client/render-reel.ts` queues a **Remotion web render** in the same tab (WebCodecs, H.264 + AAC, about 15 s) and uploads the MP4 to `stories/<id>/reel.mp4` through a Blob client-upload token that only allows that path for a story that exists.
4. `GET /api/jobs/:id` reports `rendering` until the MP4 exists, then its URL. `critique_video` and `publish` wait for it (up to 90 s) and use it like any other MP4.

No server renderer, no queue, no extra service. If the tab closes before the MP4 exists, the next visit renders it again. A Fly.io (or similar) worker running `@remotion/renderer` can take step 3 over later without changing the story format.

## 3. One request, end to end
1. The agent turn sends the chat's `UIMessage[]` plus `project` (brand profile, linked platforms, cached research summary) to `POST /api/agent`.
2. The route checks the visitor's signed usage cookie (daily cap), builds `instructions` and runs the agent.
3. Text, tool parts and `data-node` parts stream back. The client reducer updates the chat and canvas, then saves the messages to localStorage.
4. `make_video` makes the story and returns its id; the browser plays it and renders the MP4 (§2.8).
5. The agent proposes `publish`. Approval is required, so the stream ends with an `approval-requested` part. The user approves; `useChat` re-sends the messages (`sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses`) and the server verifies the signed approval before posting.
6. Posting reads the platform token from the encrypted cookie, uploads, and writes `data-node` parts for each platform.

---

## 4. What being storeless costs, and how we handle it
| Concern | Without a store | Handled by |
|---|---|---|
| Scheduled posts at a future time | Nothing is awake to post later | "Post now" on Instagram and TikTok. "Schedule" uses Facebook's native `scheduled_publish_time`. Real scheduling is listed as future work. |
| Someone draining the API keys on the public URL | No shared counter | Signed usage cookie (HMAC) with a daily cap on runs and renders, an in-memory per-instance limit as a backstop, and provider-side spend caps. Rotate keys after judging. |
| Closing the tab during a render | Can't notify the visitor | The provider keeps the job. The id is saved on the node, and the job is checked again when the app reopens. |
| Different device or browser | Data doesn't follow the visitor | Export/import a workspace as JSON. Documented in the README. |
| Agent run longer than 300 s (Vercel Hobby) | The function is killed | Step budget via `stopWhen`. Renders return job ids instead of waiting. A run that needs more ends with a "continue" part, and the client starts the next run. |

The storage layer sits behind one small interface (`loadChat`, `saveMessages`, `putBlob`, `getBlob`). Moving to Postgres + object storage later is a new adapter, not a UI change.

---

## 5. Repo layout (target)
```
app/api/agent/route.ts          POST → createUIMessageStream + ToolLoopAgent
app/api/jobs/[id]/route.ts      GET  → a story's status and MP4 link (or an uploaded file's)
app/api/connect/[platform]/     OAuth start + callback → encrypted cookie
app/api/media/route.ts          POST → upload a video to Meta /v1/files for critique
lib/agent/agent.ts              ToolLoopAgent config, instructions, toolApproval
lib/agent/models.ts             registry, routes, failover middleware
lib/agent/tools/*.ts            one tool per file (tool({ inputSchema, execute }))
lib/agent/ui-types.ts           RelayUIMessage = UIMessage<meta, { node: CanvasNode; ... }>
lib/storage/{local,idb}.ts      browser storage adapter
lib/security/{usage,session}.ts signed usage cookie, encrypted token cookie
components/…                    unchanged UI; Message.tsx renders tool and data parts
```
