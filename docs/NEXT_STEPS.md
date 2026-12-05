# Relay — what to build next

Constraints for the hackathon build: **one Next.js app, no database, no logins, agent on the Vercel AI SDK, models from Meta's Model API, video from deAPI.** See [ARCHITECTURE.md](ARCHITECTURE.md), [SETUP_CHECKLIST.md](SETUP_CHECKLIST.md) and [SOCIAL_SETUP.md](SOCIAL_SETUP.md).

Phases are ordered so each one leaves something that works end to end. Judges weigh a live deployment with real AI calls far above mockups (architecture 35%, originality 25%, utility 25%, demo 15%), so Phases 0–3 are the minimum to submit.

> Rule of thumb: keep the UI as it is. Swap the scripted runner in `lib/store.tsx` for real AI SDK streams one tool at a time. Any tool that isn't real yet (or whose provider has no key) keeps its scripted version and labels itself "demo".

---

## Phases 0-2: done (5 Dec 2026)

Built, tested against the live APIs, recorded in [`demo/relay-walkthrough.mp4`](../demo/relay-walkthrough.mp4).

- **Agent:** `ToolLoopAgent` on Muse Spark 1.3 Contributor, failing over to Muse Ember on 429/5xx/network errors (`lib/agent/models.ts`). Reasoning effort is set per model (Muse defaults to "high", which is slow).
- **Route:** `POST /api/agent` validates the body and history, applies the usage cookie, streams a UI message stream. `POST /api/site` reads a site into a brand profile.
- **Real tools:** `read_site` (Jina → Ember, SSRF-guarded), `scout_niche` (Apify TikTok hashtags → ranked by views/followers → Ember groups patterns), `plan_week`, `write_copy`. Each draws its canvas node through `data-node` parts.
- **Browser tools (still demo):** `make_video`, `publish_video` (approval + account linking), `critique_video`, `get_insights`, `request_connection`. The model calls them, the browser runs the scripted card, the result goes back, and the agent continues.
- **Client:** `lib/runtime/agent-turn.ts` streams a run with `DefaultChatTransport` + `readUIMessageStream`, draws every chunk through a pure projection (`lib/client/view.ts`), carries out browser tools and continues (up to 4 rounds). History is saved per chat in localStorage.
- **Onboarding and New project** read the real site; onboarding hands the new project to the workspace.
- **Errors:** visitor-safe messages everywhere (`lib/errors.ts`), red nodes and tool rows for failed tools, an error card with Retry for failed requests, Stop aborts the request, an offline scripted mode when the server has no model key, and stored data that no longer validates is dropped instead of failing the request.
- **Tests:** `npm test` (Vitest): URL guard, stream projection, error mapping, offline router.

- **Studio panel** (`components/studio/Studio.tsx`): Calendar, Hooks and Research tabs beside the canvas. Tool results are filed on the project (`fileOutput` in `lib/store.tsx`): a new plan replaces the calendar, copy joins the library, research replaces the last research. The user edits there; chat cards are read-only snapshots with a button into Studio. The edited calendar goes back to the agent with every request.

Not done from the original Phase 1-2 list:
- Spark watching the top videos and SAM 3.1 measuring them: moved to Phase 4 with `critique_video`, which needs the same video upload path.
- The IndexedDB research cache: research results live in the chat history (localStorage) instead, which is enough for now.

## Phase 3: done (5 Dec 2026)

Tested against the live Meta API; walkthrough in [`demo/relay-phase3.mp4`](../demo/relay-phase3.mp4).

- **Connecting** (`app/api/connect/*`, `lib/social/*`): Facebook Login for Business in a popup (your `META_FB_CONFIG_ID` / `META_IG_CONFIG_ID`), CSRF state cookie, code → long-lived token → the Page's own token (doesn't expire) or the linked Instagram account. Tokens live in an AES-256-GCM encrypted httpOnly cookie (`lib/security/session.ts`); the browser only ever sees names. Disconnect deletes the token. In development, `META_USE_TEST_ACCOUNTS` links the tokens from `.env.local` instead of the dialog.
- **Posting** (`lib/agent/tools/publish.ts`): a real `publish` tool. AI SDK `toolApproval` decides first: platforms not in `PUBLISH_ALLOW`, or not linked, are refused before anyone is asked; everything else waits for the person, and the approval is HMAC-signed (`experimental_toolApprovalSecret`). Facebook defaults to a private draft (`video_state=DRAFT`); Instagram is always public.
- **Approval card** in the chat: account, caption, private/public, the video; nothing is sent before "Save draft" / "Post".
- **Verified:** a 6-second private draft Reel on the Page "Phantom GAMER" (`published: false`, `publish_status: draft`); Instagram refused by policy; forged and cancelled logins refused; disconnect.

Not done / not verified:
- **TikTok:** no app keys yet. Its connect button says "not set up". Login Kit + Content Posting API are next once the app exists (see [SOCIAL_SETUP.md](SOCIAL_SETUP.md) §3).
- **Instagram posting** is built but deliberately never run (your instruction). It also needs a public video URL, so it only works on the deployed site.
- **The real Facebook Login dialog** wasn't clicked through (it needs your login); the redirect, state check and error paths were tested. Add `APP_URL/api/connect/facebook/callback` to the Meta app's valid OAuth redirect URIs.
- **What's posted is a sample reel** (`public/media/sample-reel.mp4`) until Phase 4 renders real videos.
- **Scheduling** isn't built (Facebook's `video_state=SCHEDULED` is the storeless way to add it).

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
