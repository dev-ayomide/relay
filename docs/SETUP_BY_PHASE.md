# Setup by phase

What has to exist outside the code for each phase to work for real: keys, platform permissions, hosting settings and data. Code can't do these; the owner does them in each provider's dashboard.

- **Where keys go:** API keys are Fly secrets (`fly secrets set NAME=value -a relay-distro`) for the live API, and `.env.local` at the repo root for local work. The web app on Vercel needs only `API_ORIGIN`. Never put a key in the browser, a commit or a chat.
- **Every key is optional in code:** without one, that feature says it isn't set up or falls back, and the rest keeps working. The "Without it" column says what's lost.
- **Status:** ✅ done · 🟡 partly done or untested live · ⬜ not started.
- Provider costs and free tiers: [SETUP_CHECKLIST.md](SETUP_CHECKLIST.md). Meta and TikTok app steps in detail: [SOCIAL_SETUP.md](SOCIAL_SETUP.md).

---

## Fly secrets at a glance

Everything the live API reads, in one place. `PORT=8080` and `APP_URL` are already in `apps/api/fly.toml`, and the Dockerfile sets `NODE_ENV=production`; the rest are secrets. See what's set with `fly secrets list -a relay-distro` (it shows names, never values).

**Required.** The API refuses to start without these five (`assertProductionEnv`), so a deploy without them fails its health check and the old version keeps running.

| Secret | What it's for | How to get it |
|---|---|---|
| `DATABASE_URL` | Neon, pooled connection | Neon dashboard → Connect → pooled string |
| `SESSION_SECRET` | Sign-in sessions, and encrypting linked account tokens in the database. Changing it means every account must be re-linked | `openssl rand -base64 32` |
| `APPROVAL_SECRET` | Signs post and reply approvals so a browser can't forge one | `openssl rand -base64 32` |
| `META_MUSE_API_KEY` | The agent's models (Spark, Ember) | Meta Muse dashboard |
| `APP_URL` | Already set in `fly.toml` to the Vercel URL. Change it there, not as a secret | — |

**Strongly recommended.** The API runs without them, but the feature named is missing.

| Secret | Without it |
|---|---|
| `DATABASE_URL_UNPOOLED` | Migrations on deploy fall back to the pooled `DATABASE_URL`. Neon advises the direct (non-pooled) string for schema changes |
| `VOYAGE_API_KEY` (+ `VOYAGE_BASE_URL=https://ai.mongodb.com` if the key came from MongoDB Atlas) | Memory search is keyword-only |
| `JINA_API_KEY` | Site reading, `read_source` and screenshots get rate limited |
| `BLOB_READ_WRITE_TOKEN` | No videos, carousels, images, uploads, or attached PDFs |
| `YOUTUBE_API_KEY` | Research skips YouTube |
| `APIFY_TOKEN` | Research skips TikTok; public TikTok profiles can't be read |
| `DEAPI` (or `DEAPI_API_KEY`) | No video rendering |
| `ELEVENLABS_API_KEY` (optional `ELEVENLABS_VOICE_ID`). `ELEVENLABS_API_KEY_BACKUP` is used only when the main key isn't set; it doesn't take over when the main one runs out | Videos are silent |
| `META_APP_ID`, `META_APP_SECRET`, `META_FB_CONFIG_ID`, `META_IG_CONFIG_ID` | Facebook and Instagram can't be linked |
| `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET` (+ `TIKTOK_SCOPES`, default `user.info.basic,video.publish`; add `user.info.stats,video.list` for numbers) | TikTok can't be linked |
| `PUBLISH_ALLOW`, e.g. `facebook,instagram,tiktok` | Every post and reply is refused before the user is asked. This is the switch that lets anything go out |

**Optional.**

| Secret | Default |
|---|---|
| `ALLOWED_ORIGINS` | Only `APP_URL` may send changes. Add a Vercel preview URL here (comma-separated) to use it with the live API |
| `MUSE_CONTRIBUTOR` | On (cheaper models; Meta may train on inputs). Set `false` to turn it off |
| `LOG_LEVEL` | `info` |

**Never on Fly.** `META_USE_TEST_ACCOUNTS`, `FB_PAGE_TOKEN`, `FB_PAGE_ID`, `IG_TEST_TOKEN`, `IG_TEST_USER_ID` are for local work and are ignored in production. `SEED_LOGINS` and `BM25_DATABASE_URL` are read by scripts you run by hand, not by the API.

Set several at once (one deploy, not one per secret):

```bash
fly secrets set -a relay-distro DATABASE_URL_UNPOOLED="..." VOYAGE_API_KEY="..." PUBLISH_ALLOW="instagram,facebook"
```

---

## Phase 1: sign-in and foundation

| What | Where | Status | Without it |
|---|---|---|---|
| Neon database: `DATABASE_URL` (pooled) and `DATABASE_URL_UNPOOLED` (direct, for migrations) | Fly secrets | ✅ | The API can't start |
| `SESSION_SECRET` and `APPROVAL_SECRET`, each from `openssl rand -base64 32` | Fly secrets | ✅ | No sign-in; approvals can't be signed |
| `APP_URL` = the Vercel production URL (set in `fly.toml`); `ALLOWED_ORIGINS` for any other origin that may send changes, such as a preview URL | `fly.toml` / Fly secrets | ✅ | Login and OAuth redirects fail; the browser's changes are refused |
| `API_ORIGIN` = the Fly API's URL | Vercel env | ✅ | `/api/*` isn't forwarded |
| `SEED_LOGINS` (`username:password:owner\|judge`, comma-separated), then `npm run db:seed -w @relay/api` against Neon | Fly secrets, run once | 🟡 | Only local test logins |
| Meta app: `META_APP_ID`, `META_APP_SECRET`, `META_FB_CONFIG_ID` (Pages: `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`), `META_IG_CONFIG_ID` (`instagram_basic`, `instagram_content_publish`, `pages_show_list`) | Fly secrets | 🟡 | No Facebook or Instagram linking |
| Your Instagram account added as an **Instagram tester** on the app, invite accepted | Meta dashboard + Instagram | 🟡 | Instagram linking refused in development mode |
| TikTok app with Login Kit + Content Posting API: `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`; redirect URL = `APP_URL`'s callback | Fly secrets | 🟡 | No TikTok linking or posting |
| `PUBLISH_ALLOW`, e.g. `facebook,instagram,tiktok` | Fly secrets | 🟡 | Nothing really posts (approvals still show) |
| One TikTok login made on the **deployed** site, so judges' logins have TikTok linked | Live site | ⬜ | Judges see no TikTok account |

## Phase 2: memory and context

| What | Where | Status | Without it |
|---|---|---|---|
| `VOYAGE_API_KEY` (and `VOYAGE_BASE_URL=https://ai.mongodb.com` for a key made in MongoDB Atlas) | Fly secrets | ✅ | Memory search is keyword-only |
| A payment method on the Voyage account | Voyage / Atlas billing | ⬜ | Capped at 3 requests a minute: embedding pauses and catches up slowly |
| Neon's `lakebase_text` extension (BM25). Migration `0003_bm25` turns it on by itself where Neon offers it | Runs on deploy | 🟡 | Keyword search uses plain full text, which ranked worse (15/20 vs 18/20 right first) |
| Rotate the Neon password that was pasted in chat on 9 Dec | Neon dashboard, then update both `DATABASE_URL` secrets | ⬜ | That password stays exposed |

## Phase 3: better tools

| What | Where | Status | Without it |
|---|---|---|---|
| `YOUTUBE_API_KEY` (YouTube Data API v3; 100 searches a day) | Fly secrets | ✅ | Research skips YouTube |
| `APIFY_TOKEN` ($5 free usage a month; results cached in `research_snapshot`) | Fly secrets | ✅ | Research skips TikTok; public TikTok profiles can't be read |
| `JINA_API_KEY` (works keyless at a low rate) | Fly secrets | ✅ | Site reading, `read_source` (links and PDFs) and screenshots slow down or get refused under load |
| `BLOB_READ_WRITE_TOKEN` (Vercel Blob, public store) | Fly secrets | ✅ | No videos, carousels, images, asset library, picture uploads, attached PDF or text files for `read_source` (paste the text instead), or review uploads over 4.5 MB |
| `ELEVENLABS_API_KEY` (`_BACKUP` only when the main key is unset) | Fly secrets | ✅ | Videos are silent |
| **Instagram business discovery** (research on named Instagram accounts): Facebook Login for Business with `instagram_basic`, `pages_read_engagement`, `pages_show_list`, then **Advanced Access** through App Review to read accounts other than your own | Meta dashboard, App Review | ⬜ | Research covers TikTok, YouTube and Bluesky only |
| Facebook view counts: `read_insights` on the Pages configuration | Meta dashboard (`META_FB_CONFIG_ID`) | ⬜ | Facebook numbers have reactions, comments and shares, but no views |
| TikTok numbers: add `user.info.stats,video.list` to `TIKTOK_SCOPES`, enable them on the TikTok app, then **re-link** TikTok | Fly secrets + TikTok dashboard | ⬜ | `get_performance` can't read your TikTok videos or follower count, so there's no "your normal" for TikTok |
| Carousel and image posting to **TikTok**: TikTok must verify the domain the photos are served from. Blob's domain can't be verified, so this needs a custom domain proxying the images | DNS + TikTok dashboard | ⬜ (decided against for now) | Photos post to Instagram and Facebook only |
| `reply` / `send_reply`: reading Instagram comments already works with the current login; **answering** them needs `instagram_manage_comments` on the Instagram configuration. Facebook needs `pages_read_user_content` (to read comments with their authors) and `pages_manage_engagement` (to answer) on the Pages configuration. Re-link both after adding. Replies use `PUBLISH_ALLOW` like posting. TikTok has no public API for comments | Meta dashboard (`META_IG_CONFIG_ID`, `META_FB_CONFIG_ID`), then App Review for other people's accounts | ⬜ | `reply` still drafts from Instagram; sending is refused by Meta, and Facebook comments can't be read |

## Phase 4: waking up and the inbox

| What | Where | Status | Without it |
|---|---|---|---|
| The API machine stays up: `auto_stop_machines = "off"`, `min_machines_running = 1` (already in `fly.toml`). The job timer lives in that process | `fly.toml` | ✅ | Scheduled posts and checks only run while someone is using the app |
| A daily background budget per workspace (env var to be named when built) | Fly secrets | ⬜ | Uses the default in code |
| Meta logins that last. The Facebook Page token doesn't expire, but Instagram is stored with the 60-day user token. Daily housekeeping now asks Meta when each login expires (`debug_token`, with `META_APP_ID` and `META_APP_SECRET`), and the inbox warns a week before, and again if a login stops working. Still to decide: store the linked Page's token for Instagram instead, which doesn't expire (needs a real check that posting works with it) | Code change, then re-link Instagram once | 🟡 | Every 60 days Instagram has to be re-linked; the inbox says when |
| TikTok refresh tokens: the app must keep `refresh_token` (already stored) and TikTok must allow refresh for the app. Daily housekeeping refreshes logins nobody used that day, which keeps the year-long refresh token alive, and tells the user in the inbox if TikTok refuses | TikTok dashboard | 🟡 | TikTok needs re-linking every day |
| Scheduled posting: `PUBLISH_ALLOW` must include the platform, as for posting now | Fly secrets | 🟡 | Scheduled posts are refused when due |
| Server-sent events through the Vercel rewrite: check that the inbox's event stream isn't buffered or cut at Vercel's time limit; if it is, the browser connects to the Fly URL directly (which needs cross-origin requests allowed for the Vercel URL) | Vercel + API config | ⬜ | "New message from your agent" shows only on the next page load |

## Phase 5: learning

| What | Where | Status | Without it |
|---|---|---|---|
| Instagram post insights (reach, saves, views, shares): `instagram_manage_insights` on the Instagram configuration, then re-link | Meta dashboard (`META_IG_CONFIG_ID`) | ⬜ | Learning uses likes and comments only for Instagram |
| Facebook Page insights: `read_insights` (same as phase 3) | Meta dashboard | ⬜ | No views or reach for Facebook posts |
| TikTok `video.list` (same as phase 3) | `TIKTOK_SCOPES` + re-link | ⬜ | No measurements of your TikTok posts |
| Real posts to learn from: at least 5 posts per platform, measured over 72 hours, before the demo is recorded | Posting from the app | ⬜ | "Your normal" can't be worked out, so the learning shows little |

## Phase 6: ready for judges

| What | Where | Status | Without it |
|---|---|---|---|
| `MUSE_CONTRIBUTOR=false` (Meta may train on inputs to the `-contributor` models) | Fly secrets | ⬜ | Judges' inputs go to the cheaper training-allowed models |
| Judge logins in `SEED_LOGINS`, seeded on Neon, each with the owner's accounts linked and the example project reset (`npm run db:seed -w @relay/api -- --reset <username>`) | Fly secrets + Neon | ⬜ | Judges start from an empty account |
| Decide `PUBLISH_ALLOW` for the judging week (judges' approvals would really post) | Fly secrets | ⬜ | — |
| App Review submissions (Instagram business discovery, insights) at least 2 weeks before 31 Dec, since review takes days | Meta dashboard | ⬜ | Those features stay limited to accounts with a role on the app |
| Enough credit for the judging week: Meta Model API, Apify, ElevenLabs, Voyage | Each provider | ⬜ | Features fail part-way through judging |
| A deploy from `main` with every migration applied (Fly's release command runs them) | GitHub → Fly, Vercel | ⬜ | — |
