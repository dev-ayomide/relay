# Relay — what to build next

> **Superseded on 7 Dec 2026 by [PLAN.md](PLAN.md).** Kept as a record of phases 0–3.

Constraints for the hackathon build: **one Next.js app, no database, no logins, agent on the Vercel AI SDK, models from Meta's Model API, video from deAPI.** See [ARCHITECTURE.md](ARCHITECTURE.md), [SETUP_CHECKLIST.md](SETUP_CHECKLIST.md) and [SOCIAL_SETUP.md](SOCIAL_SETUP.md).

Phases are ordered so each one leaves something that works end to end. Judges weigh a live deployment with real AI calls far above mockups (architecture 35%, originality 25%, utility 25%, demo 15%), so Phases 0–3 are the minimum to submit.

> Rule of thumb: keep the UI as it is. Swap the scripted runner in `lib/store.tsx` for real AI SDK streams one tool at a time. Any tool that isn't real yet (or whose provider has no key) keeps its scripted version and labels itself "demo".

---

## Phases 0-2: done (5 Dec 2026)

Built, tested against the live APIs, recorded in [`demo/relay-walkthrough.mp4`](../demo/relay-walkthrough.mp4).

- **Agent:** `ToolLoopAgent` on Muse Spark 1.3 Contributor, failing over to Muse Ember on 429/5xx/network errors (`lib/agent/models.ts`). Reasoning effort is set per model (Muse defaults to "high", which is slow).
- **Route:** `POST /api/agent` validates the body and history, counts the run against the user's daily cap, streams a UI message stream. `POST /api/site` reads a site into a brand profile.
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

## Phase 4: done (6 Dec 2026)

- **`make_video`** (`lib/agent/tools/media.ts`): Ember writes the shot and caption → Muse Image draws the 9:16 first frame → deAPI LTX-2.5 animates it (768×1344, 3-10 s, ~$0.07 per 5 s). The tool waits with live progress (≈90 s); only the render's id is kept.
- **`GET /api/jobs/:id`** hands out a fresh pre-signed link whenever a video plays, is reviewed or is posted (`lib/client/use-render.ts` caches it for 30 minutes and refetches on expiry).
- **`critique_video`**: SAM 3.1 tracks the subject (first frame seen, share of frames, size), then Muse Spark watches the video and returns a structured review with timestamped fixes, with SAM's numbers given as facts. Works on Relay's videos (by URL) and uploads (`POST /api/media` → Meta Files API).
- **`publish`** posts the real render: Facebook gets the bytes, Instagram gets the public render URL (so Instagram works even from localhost).
- **Verified end to end in a browser:** make → review → approve → a private draft on the Page; attach a video → reviewed from the upload.

Not done:
- Voiceover, burned-in captions and multi-shot edits (needs a render step; Remotion or ffmpeg on a worker).
- Real insights (`read_insights` permission).

## Phase 5: done (6 Dec 2026)

- Workspace export/import (JSON, versioned, validated) and a confirmed reset.
- Code review passes on client and server: capped request bodies, origin-correct popups and media URLs, abort-safe waits, no hard-coded colours, shared helpers.
- README rewritten around the core features; Mermaid diagrams validated with Mermaid's own parser.
- 56 unit tests; end-to-end walkthrough in [`demo/relay-end-to-end.mp4`](../demo/relay-end-to-end.mp4).

Still open before submitting:
- Deploy with keys (see the README's env list) and record on the live URL.
- Link a dedicated Instagram test account, then add `instagram` to `PUBLISH_ALLOW`.
- TikTok developer app and review.

## If time runs short, cut in this order
1. Facebook (its posting permissions are unconfirmed in development mode).
2. Live deAPI renders (use the pre-rendered fixture video).
3. Live scraping (use a seeded niche fixture, labelled "cached").
4. SAM 3.1 overlays (keep Spark's critique on its own).
5. **Never cut:** the real AI SDK agent and stream, the approval gate, model failover, and the live deployment.
