# Relay — what to build next

Constraints for the hackathon build: **one Next.js app, no database, no logins, agent on the Vercel AI SDK, models from Meta's Model API, video from deAPI.** See [ARCHITECTURE.md](ARCHITECTURE.md), [SETUP_CHECKLIST.md](SETUP_CHECKLIST.md) and [SOCIAL_SETUP.md](SOCIAL_SETUP.md).

Phases are ordered so each one leaves something that works end to end. Judges weigh a live deployment with real AI calls far above mockups (architecture 35%, originality 25%, utility 25%, demo 15%), so Phases 0–3 are the minimum to submit.

> Rule of thumb: keep the UI as it is. Swap the scripted runner in `lib/store.tsx` for real AI SDK streams one tool at a time. Any tool that isn't real yet (or whose provider has no key) keeps its scripted version and labels itself "demo".

---

## Phase 0: Ground work (½ day)
- [ ] Commit the current mock and push to GitHub. Deploy to Vercel Hobby so the live URL exists from day one.
- [ ] Move the keys from `.env` to `.env.local` (both are git-ignored; `.env.local` is the Next.js convention for secrets). `META_MUSE_API_KEY` and `DEAPI` are set; keep `MUSE_CONTRIBUTOR=true` while building.
- [ ] Create the Instagram and TikTok developer apps now ([SOCIAL_SETUP.md](SOCIAL_SETUP.md)). TikTok review is the slowest step in the whole plan.
- [ ] Unlock deAPI's $5 bonus (card check in the dashboard), then run `GET /api/v2/models?filter[inference_types]=img2video` once and note the real limits for `Ltx2_5_22B_Dist_INT8`.
- [ ] Install: `ai`, `@ai-sdk/react`, `@ai-sdk/openai` (pointed at `https://api.meta.ai/v1`), `@ai-sdk/anthropic`, `@ai-sdk/google`, `zod`, `@meta-sam/parser`. Read the installed version's docs under `node_modules/ai` before writing code: the API names in our docs come from ai-sdk.dev and need checking against what's installed.

## Phase 1: Real agent, real stream (1 day) ← the most important step
- [ ] `lib/agent/models.ts`: `createOpenAI({ name: "meta", baseURL, apiKey })`, `createProviderRegistry`, per-task `routes` (Spark contributor → Ember → Claude/Gemini), keep only providers with a key, and a `withFailover` wrapper (`wrapLanguageModel`) that moves to the next model on 429, 5xx or a refusal.
- [ ] `lib/agent/ui-types.ts`: `RelayUIMessage` with a `node` data part shaped like today's `CanvasNode`.
- [ ] `app/api/agent/route.ts`: build `instructions` from the project in the request body. Run a `ToolLoopAgent` inside `createUIMessageStream`, merge its stream in, and return `createUIMessageStreamResponse`.
- [ ] Start with three tools that only need a model: `write_copy`, `plan_week` and `answer`. Each one writes `data-node` parts (start → done) and uses `Output.object` for its result.
- [ ] Client: one `useChat<RelayUIMessage>` per chat. Turn `message.parts` into the existing message components and canvas nodes, and save the messages to localStorage per chat.
- [ ] Delete `routeIntent()`: the model now picks the tools.
- **Done when:** "plan my week, then write captions" streams real output from `muse-spark-1.3-contributor` (captions from `muse-ember-1.0`) into the existing plan board and hooks list, and survives a reload. Pulling the Meta key falls back to Claude or Gemini if set, else the scripted demo.

## Phase 2: Research + site read (1 day)
- [ ] `read_site` (Jina Reader → `Output.object` brand profile). Wire it into the New-project modal and `/onboarding`. Block private IPs and localhost (SSRF guard).
- [ ] `scout_niche` (Apify for the top posts, Ember to group hooks into patterns, Spark watching the top 3 videos, SAM 3.1 measuring when the product or a face appears). Cache results in IndexedDB per project per day, and send back only a summary as context.
- [ ] Real thumbnails and video URLs in the niche board and lightbox (`<video>` instead of `FakeFrame`).

## Phase 3: Approval + posting (1–2 days, start the platform setup on day 1)
- [ ] `/api/connect/[platform]`: OAuth for Instagram (Instagram Login) and TikTok, following [SOCIAL_SETUP.md](SOCIAL_SETUP.md). Tokens go in an encrypted httpOnly cookie, and the account handle goes to localStorage for the top-right stack.
- [ ] `request_connection` tool (no server `execute`): the existing connect card answers it.
- [ ] `publish` with `toolApproval: { publish: "user-approval" }` and `experimental_toolApprovalSecret`. The approval card renders `approval-requested` parts and calls `addToolApprovalResponse`, and `sendAutomaticallyWhen` resumes the run.
- [ ] Before posting, re-read the deAPI job for a fresh `result_url`. Instagram gets it as `video_url`; TikTok gets the bytes via `FILE_UPLOAD` (server fetches and PUTs). TikTok's publish id and Instagram's container are both polled through `/api/jobs/:id`.
- [ ] Usage cookie: an HMAC-signed daily counter of runs and renders, checked in `/api/agent`.

## Phase 4: Video (1–2 days)
- [ ] `make_image`: Muse Image (`/v1/images/generations`, size `768x1344`). Thumbnails and the first frame of each shot; `/v1/images/edits` keeps the product consistent across shots.
- [ ] `make_video`: Ember writes a shot list → Muse Image draws each first frame → deAPI `POST /api/v2/videos/animations` with `Ltx2_5_22B_Dist_INT8` (9:16, 24 fps, 3–10 s) → returns `{ jobId }`. The browser polls `/api/jobs/:id` → `GET /api/v2/jobs/{id}` and saves the MP4 into IndexedDB as soon as it's `done`.
- [ ] Voiceover: ElevenLabs → backup key → deAPI `Kokoro`. If time allows, join clips and voiceover with Remotion; otherwise post a single clip.
- [ ] Free deAPI accounts get 1 video/min and 15/day per model: pre-render the demo video and keep it as a fixture.
- [ ] Fallback when deAPI fails or is rate-limited: a Muse Image slideshow (still images + voiceover) labelled as such.
- [ ] `critique_video`: the browser re-encodes the upload to a small MP4 → `/api/media` uploads it to Meta `/v1/files` → SAM 3.1 measures (product first frame, screen share, face in first 2 s) → Spark watches the same file and returns the rubric with `Output.object`, using SAM's numbers.

## Phase 5: Hardening + submission (½–1 day)
- [ ] Error parts: tool `output-error` → red node state with a retry button.
- [ ] Export/import workspace JSON; seeded fixtures for the demo project.
- [ ] Tests: the parts→canvas reducer, each tool's schema, and one Playwright run of the full flow (reuse `demo/record.js`).
- [ ] README: what it is, the architecture page, setup, env vars, which integrations are live vs. sandboxed, and the storeless limits (no scheduled posts on IG/TikTok, data per browser).
- [ ] Re-record the walkthrough on the deployed URL with real calls.

---

## If time runs short, cut in this order
1. Facebook (its posting permissions are unconfirmed in development mode).
2. Live deAPI renders (use the pre-rendered fixture video).
3. Live scraping (use a seeded niche fixture, labelled "cached").
4. SAM 3.1 overlays (keep Spark's critique on its own).
5. **Never cut:** the real AI SDK agent and stream, the approval gate, model failover, and the live deployment.
