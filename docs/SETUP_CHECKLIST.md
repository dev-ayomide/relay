# Relay: accounts, keys and free-tier plan

Everything needed to test Relay for real while spending as close to $0 as possible. Free-tier numbers change often and many come from third-party summaries. Each row says how sure we are; confirm in the provider's dashboard before relying on a limit.

What each phase needs set up, and what's done: [SETUP_BY_PHASE.md](SETUP_BY_PHASE.md). §3 below describes the old browser-only storage; the app now keeps everything in Postgres.

Keys go in `.env.local` (copy [`.env.example`](../.env.example)). **Never** in the browser, in localStorage, or in chat.

---

## 1. Checklist

### Must have: the agent works end to end
- [x] **Meta Model API** ([dev.meta.ai](https://dev.meta.ai)) → `META_MUSE_API_KEY`
  - The main provider now: Muse Spark 1.3 for the loop, Muse Ember for sub-tasks, Muse Image for images, SAM 3.1 for video tracking. See [ARCHITECTURE.md §2.3](ARCHITECTURE.md).
  - Pay as you go, no free tier found. `muse-spark-1.3-contributor` costs $0.10 / $0.20 per 1M tokens, but Meta may train on what you send: use test data, and switch to `muse-spark-1.3` (`MUSE_CONTRIBUTOR=false`) for the judged demo.
- [x] **deAPI** ([deapi.ai](https://deapi.ai)) → `DEAPI`
  - AI video (LTX-2.5 image-to-video), plus TTS and transcription as fallbacks.
  - $5 bonus once you verify a card (no charge). Free accounts: 1 video/min, 15/day per model; any top-up raises this a lot.
- [ ] Social developer apps: see [SOCIAL_SETUP.md](SOCIAL_SETUP.md).
- [ ] **Google AI Studio** account (optional fallback now) → `GEMINI_API_KEY`
  - Free, no card.
  - Gives us a free model for the loop, plus vision for video critique.
- [ ] **Groq** account → `GROQ_API_KEY` (optional fallback now)
  - Free.
  - Second free model (`gpt-oss-120b` supports tool calling) and Whisper transcription for video critique.
- [ ] **Anthropic Console** account → `ANTHROPIC_API_KEY` (optional fallback now)
  - Best-quality orchestration for the recorded demo.
  - New accounts reportedly get a small one-time credit (often quoted as ~$5, unverified).
  - Budget about $10 if there's no credit.
- [ ] **Jina Reader** → `JINA_API_KEY`
  - Free key; it also works without one at ~20 requests/min.
  - Reads the user's site for onboarding.
- [ ] `SESSION_SECRET` and `APPROVAL_SECRET`: generate each with `openssl rand -base64 32`.

### Should have: makes the demo convincing
- [ ] **Apify** account → `APIFY_TOKEN`
  - $5 of free usage every month, no card.
  - Scrapes public TikTok/IG posts for niche research. Cache the results (see §3).
- [ ] **ElevenLabs** account → `ELEVENLABS_API_KEY`
  - 10,000 credits/month free, for the voiceover.
  - The free plan needs attribution and isn't for commercial use.
- [ ] **Cloudflare** account → `CLOUDFLARE_ACCOUNT_ID` + `CLOUDFLARE_API_TOKEN`
  - Workers AI has 10,000 free "neurons"/day: images for templated videos, plus backup models.
  - Some heavier models now need the paid plan.
- [ ] **Firecrawl** account → `FIRECRAWL_API_KEY`
  - 1,000 credits/month free, no card.
  - Better site crawls and web search than Jina alone.

### Social posting: free, but each needs setup on the platform's side
- [ ] **Instagram professional account** (Creator or Business). Free; switch it in the app's settings.
- [ ] **Meta developer account + app** → `META_APP_ID` / `META_APP_SECRET`. Add the "Instagram API with Instagram Login" product → `INSTAGRAM_APP_ID` / `INSTAGRAM_APP_SECRET`.
  - Add your IG account as an **Instagram tester** and accept the invite in Instagram.
  - People with a role on the app can grant permissions without App Review. Everyone else needs review.
  - Limit: 50 API posts per account per 24 h.
- [ ] **Facebook Page** you admin (free) and the Pages use case on the same Meta app.
  - ⚠️ Meta's docs say the posting permissions need App Review, so whether development mode can post video for an app admin is **not confirmed**.
  - Test in Graph API Explorer first. Treat Facebook as optional for the demo.
- [ ] **TikTok developer account + app** → `TIKTOK_CLIENT_KEY` / `TIKTOK_CLIENT_SECRET`. Enable Login Kit + Content Posting API.
  - Unaudited apps can **only post private videos**, the posting account must be **set to private**, and at most 5 users can post per 24 h.
  - Fine for a demo: show the post landing privately.
- [ ] **HTTPS callback URL** for OAuth. Meta and TikTok won't redirect to `http://localhost`. Use the Vercel **production** URL (preview URLs change per deploy), or a named tunnel (`cloudflared tunnel`, free) while developing.

### Optional
- [ ] **fal.ai** → `FAL_KEY`. Real AI video clips. No ongoing free tier, and the signup credit is unclear ($1–$20 depending on the source).
  - Cheapest models are around $0.05/s (Wan) and $0.07/s (Kling Turbo); Veo costs far more.
  - **$5–10 buys several 5-second test clips.**
- [ ] **OpenRouter** → `OPENROUTER_API_KEY`. `:free` models, 50 requests/day (1,000/day after a one-time $10 credit purchase). A third model family for the fallback chain.
- [ ] **Ollama** (local, free) → `OLLAMA_BASE_URL`. Runs a small tool-calling model on your Mac. Good for offline development; too slow for the recorded demo.
- [ ] **Vercel** Hobby (free) for the live URL. Functions run for at most **300 s**, so each agent run must finish within that (see §3).

---

## 2. Free-tier map: what each job uses

| Job in Relay | Free path | Paid upgrade | Confidence |
|---|---|---|---|
| Orchestration (agent loop) | `muse-spark-1.3-contributor` ($0.10/$0.20 per 1M; not free, but close) → `muse-ember-1.0` on 429 | `muse-spark-1.3` for the judged demo; Claude/Gemini as fallbacks | High (official Meta pricing page) |
| Video critique (vision) | Muse Spark watches the MP4 (frames + audio) + SAM 3.1 measures it ($0.20 per 1,000 frames) | — | High on capability; check `@ai-sdk/openai` passes video parts through |
| Site read | Jina Reader (keyless or free key) | Firecrawl | High |
| Niche research | Apify $5/mo, then cache. At $0.30–$3 per 1,000 results that's roughly 1,600–16,000 items/month. | Larger Apify plan | High for the $5 |
| Hooks, captions, plans | `muse-ember-1.0` (structured output) | Spark | High |
| Voiceover | ElevenLabs 10k credits/mo, then the backup key, then deAPI `Kokoro` ($0.77 per 1M chars) | ElevenLabs Starter | High on credits, medium on which endpoints the free plan can call |
| **Video** | **deAPI LTX-2.5 image-to-video** (first frames from Muse Image at $0.01 each), from the $5 bonus. Free tier: 1/min, 15/day. | deAPI top-up (Premium limits); Remotion to join clips | High on API shape; per-model size limits need `GET /api/v2/models` |
| Transcription | Usually not needed (Spark hears the audio). Otherwise `muse-voice-transcribe-1.0` ($0.18/h) or deAPI Whisper | Groq Whisper | High |
| Instagram posting | Tester account in development mode | App Review | Medium, so test early |
| TikTok posting | Unaudited app → private posts | Audit | High |
| Facebook posting | Admin Page in development mode (unconfirmed) | App Review | Low |
| Hosting | Vercel Hobby, 300 s per function | Vercel Pro | High |

**No reliable free hosted AI-video API exists right now.** The Gemini API's Veo is paid-only, and the free Veo access is in consumer apps, which have no API. Free open-weights models (Wan 2.2) need a GPU we don't have on a Mac. So the honest free plan is **templated videos rendered with Remotion**, plus a few paid clips if you want true AI footage. That's a defensible product choice anyway: most high-performing niche content is text-on-screen over simple visuals.

---

## 3. Using local storage for the demo

Goal: no database for the hackathon build, but the same code shape as the real system, so Postgres can slot in later.

### Where each thing lives

| Data | Where | Why |
|---|---|---|
| Projects, chats, messages, canvas nodes, event log | `localStorage` (`relay.workspace.v2`, already implemented) | Small JSON. Survives reloads. |
| Uploaded videos, rendered videos, extracted frames | **IndexedDB** (via `idb-keyval`, ~1 KB) | localStorage caps at ~5 MB per site and stores strings only. IndexedDB holds hundreds of MB of Blobs. |
| Niche research results | IndexedDB, keyed by `niche:<project>:<day>` | Scrape once per day, then reuse. Protects the $5 Apify credit. |
| Linked-account display info (handle, avatar, connected) | localStorage | Needed to draw the top-right stack offline. |
| **OAuth access tokens** | **Encrypted httpOnly cookie** (`SESSION_SECRET`) | Never localStorage: any script on the page can read it. |
| **API keys** | **Server `.env.local` only** | The browser never sees them. |
| Pending approvals | Inside the chat's messages (localStorage), signed by the AI SDK's `experimental_toolApprovalSecret` (= `APPROVAL_SECRET`) | The browser can't fake "approved", and no server store is needed. |
| Daily usage per user | Counted in memory per signed-in user (80 runs a day for a judge, 400 for the owner, 12 a minute) | Caps runs and uploads so a login can't drain the keys. |

### How one request flows with no database

1. `useChat` sends `POST /api/agent` with:
   - the chat's messages (`UIMessage[]`, including any approval answers),
   - the project's brand profile,
   - which accounts are linked,
   - a summary of cached research.
2. A stateless route runs a `ToolLoopAgent` and **streams back** text, tool parts and `data-node` canvas parts.
3. The browser turns those parts into the chat and canvas, and saves the messages to localStorage.
4. Work that takes longer than one function call returns a **job id** (a fal request id, a TikTok publish id). The browser stores it on the canvas node and polls `GET /api/jobs/:id`. A reload resumes polling, because the id is saved.
5. Each run is capped with `stopWhen` (a step budget), well under Vercel Hobby's 300 s. If the agent needs more, it ends the turn with a "continue" part and the browser starts the next run automatically.

### Make it swappable

Put storage behind one small interface:

```ts
interface StoragePort {
  loadChat(id: string): Promise<RelayUIMessage[]>;
  saveMessages(chatId: string, messages: RelayUIMessage[]): Promise<void>;
  putBlob(key: string, blob: Blob): Promise<string>;   // returns a local URL
  getBlob(key: string): Promise<Blob | undefined>;
}
// demo:   LocalStorage + IndexedDB adapter (browser)
// later:  Postgres + R2 adapter (server); the UI doesn't change
```

### Demo-day extras
- **Export / import workspace (JSON):** prepare a polished project beforehand, export it, and import it on the demo machine.
- **Seeded fixtures:** ship `fixtures/niche-tempo.json` and one rendered video. If an API is rate-limited live, the action falls back to the fixture and labels itself "cached".
- **Per-action fallback:** when a provider key is missing or returns 429, the action uses the scripted version and says so on its node. The demo never dead-ends.
- **Limits to state in the README:** data is per browser, there's no sync between devices, and clearing site data wipes it.

---

## 4. Order to do it in
1. Gemini + Groq + Jina keys. Get the real agent loop running against the existing UI (Phase 1–2 of `NEXT_STEPS.md`).
2. Apify + a fixture cache for niche research.
3. ElevenLabs + Cloudflare + Remotion for templated videos. Add fal.ai only if budget allows.
4. Start the Meta and TikTok app setup **early**: tester invites and callback URLs take time.
5. Anthropic credit for the final recording run.

---

### Sources
- Gemini free tier, conflicting figures: [AI Free API (rate limits per tier)](https://www.aifreeapi.com/en/posts/gemini-api-rate-limits-per-tier), [TokenMix](https://tokenmix.ai/blog/gemini-api-free-tier-limits), [Gemini rate limits (mirror of Google's docs)](https://gemini-api.apidog.io/doc-965865)
- Veo isn't on the Gemini API free tier: [Atlas Cloud](https://www.atlascloud.ai/blog/guides/veo-3.1-ai-video-generator-free-or-paid), [Google Developers Blog](https://developers.googleblog.com/veo-3-now-available-gemini-api/)
- Groq: [rate limits docs](https://console.groq.com/docs/rate-limits), [Groq community](https://community.groq.com/t/is-there-a-free-tier-and-what-are-its-limits/790), [Whisper comparison](https://dev.to/build996/free-whisper-api-groq-deepgram-assemblyai-compared-562m)
- OpenRouter: [limits](https://openrouter.ai/docs/api/reference/limits), [pricing](https://openrouter.ai/pricing)
- Anthropic credits (unverified): [Gamsgo](https://www.gamsgo.com/blog/free-anthropic-api), [AI Credit Mart](https://aicreditmart.com/ai-credits-providers/how-to-get-5-in-free-anthropic-claude-api-credits-2026/)
- fal.ai: [CostBench free plan](https://costbench.com/software/ai-ml-platforms/fal/free-plan/), [Fal.ai review](https://aireiter.com/blog/fal-ai-review-2026)
- Open-source video: [Apiframe](https://apiframe.ai/blog/free-ai-video-generation-api-2026), [Thunder Compute](https://www.thundercompute.com/blog/best-open-source-ai-video-generation-models)
- ElevenLabs: [API pricing](https://elevenlabs.io/pricing/api), [billing docs](https://elevenlabs.io/docs/overview/administration/billing)
- Cloudflare Workers AI: [pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/), [models requiring paid plan](https://developers.cloudflare.com/changelog/post/2026-07-28-models-require-workers-paid/)
- Apify: [pricing](https://apify.com/pricing), [CostBench free plan](https://costbench.com/software/web-scraping/apify/free-plan/)
- Firecrawl: [pricing](https://www.firecrawl.dev/pricing), [billing docs](https://docs.firecrawl.dev/billing)
- Jina Reader: [Reader](https://jina.ai/reader), [pricing](https://jina.ai/api-dashboard/pricing/)
- Instagram: [App Review](https://developers.facebook.com/docs/instagram-platform/app-review), [Content Publishing](https://developers.facebook.com/docs/instagram-platform/content-publishing/), [Create an Instagram app](https://developers.facebook.com/docs/instagram-platform/create-an-instagram-app)
- Facebook Pages video: [Video API overview](https://developers.facebook.com/docs/video-api/overview), [Pages API posts](https://developers.facebook.com/docs/pages-api/posts)
- TikTok: [Direct Post reference](https://developers.tiktok.com/doc/content-posting-api-reference-direct-post), [Content Sharing Guidelines](https://developers.tiktok.com/doc/content-sharing-guidelines)
- Vercel Hobby: [function limits](https://vercel.com/docs/functions/limitations), [duration](https://vercel.com/docs/functions/configuring-functions/duration)
- Remotion license: [License FAQ](https://www.remotion.dev/docs/license/faq), [LICENSE](https://github.com/remotion-dev/remotion/blob/main/LICENSE.md)
