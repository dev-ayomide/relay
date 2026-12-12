@AGENTS.md

# Project context

Relay is an AI agent that runs social media for one product: it researches, plans, makes content, posts with approval, and (next) learns from results. Built for a hackathon: submit by 31 Dec 2026, judged 1–8 Jan 2027.

**Start with [docs/PLAN.md](docs/PLAN.md).** It has the decisions, phases, tables and "done when" checks. The target design is [docs/agent-architecture.html](docs/agent-architecture.html); read its source for details, since most content is in the data arrays in its script. Memory details are in [docs/MEMORY_DESIGN.md](docs/MEMORY_DESIGN.md).

## Status

- [x] Backend split out: Express API on Fly.io, web on Vercel, shared contract
- [x] Error handling, middleware, structured logs
- [x] Phase 1: sign-in and foundation (owner still to run with real keys: TikTok link, approvals, deploy)
- [x] Phase 2: memory and context (Voyage vector search tested locally with the real key; owner still to add a Voyage payment method for more than 3 requests a minute. Keyword search uses Neon BM25 where available, which ranked better on Neon; plain full text locally)
- [x] **Phase 3: better tools** (done-when checks pass with `npm run check:phase3 -w @relay/api`; owner still to do the blind preference test with people in `docs/evals/phase3-preference.html`): `research` across TikTok, YouTube, Bluesky done; Instagram needs the Meta app's business discovery permission. `write_brief` and `draft_content` (three angles, checks in code, critic, up to two fix rounds) done, replacing `write_copy`. `make_media` (video, or carousels and images drawn on the server, posted as photos to Instagram and Facebook) and `plan_calendar` (week, or one-post edits with no model call) done. `review_content` (videos, slides, drafts or pasted posts; checks in code plus Spark, which looks at the slides) done, replacing `critique_video`. `find_assets` (pictures attached in chat, site screenshots, past slides; `make_media` uses them before AI images) done. `read_source` (site profile, or links, PDFs, text files and pasted text into facts quoted word for word) and `get_performance` (each post against the account's own normal and the niche on the same platform) done, replacing `read_site` and `get_insights`. `activeTools` (each run sees only the tool groups its request needs, and the matching instruction lines) and `reply` (comments worth answering, drafted and checked; `send_reply` posts them with approval; sending needs Meta's comment permissions) done. Publish-at moved to phase 4 (see PLAN.md)
- [ ] Phase 4: waking up and the inbox (in progress). Done: job runner, post at an approved time, measuring posts, daily scan and judge (3 suggestions a day), inbox (agent-started chats, live updates, "While you were away", demo signal), and runs carry on after a restart from their last finished step (never repeating a post). `suggest`, `follow_up` and `watch` tools (agent-set follow-ups come back in the chat that set them; watched TikTok accounts and topics are checked in the daily scan). Daily housekeeping (3:00 UTC: refreshes TikTok logins, reads when Meta logins expire, warns in the inbox when one stops working, clears expired sessions and old research, jobs and signals). Left: the owner's real checks (a post 15 minutes ahead with browsers closed; the flow on the deployed site)
- [ ] Phase 5: learning
- [ ] Phase 6: ready for judges

Keep this list current.

## Decisions not to reopen

- AI SDK 7, not LangChain. Express, Neon, Drizzle.
- Sign-in only, no sign-up. Judges use seeded logins with the owner's accounts already linked.
- Suggestions arrive in the app as a new chat from the agent. No email.
- A person approves every post. No auto-post.
- AI content labels are on hold until the owner asks.

## Working with the owner

- Commit messages are plain and short. Never add "Co-Authored-By" or any AI attribution to commits or pull requests.
- Branch names describe the work, like `phase-2-memory`. Never put "claude" in a branch name.
- **`main` is live.** Every push to it deploys the web app (Vercel), and API changes deploy to Fly through `.github/workflows/deploy-api.yml`. Never push or merge to `main` unless the owner asks. Other branches get a Vercel preview, which talks to the live API.
- Ask before deploying, changing the live database, or posting to a real account.
- Explain choices and trade-offs in plain language.
- This repo is public. Never commit passwords, tokens, account ids or private details, and never print `.env` values.

## Commands

| Command | Does |
|---|---|
| `npm run dev` | Web on :3000, API on :4000 |
| `npm test` · `npm run typecheck` · `npm run lint` · `npm run build` | Checks. All four must pass before a commit. |
| `npm run deploy:api` | Deploys the API to Fly by hand. Only when asked. |
| `npm run db:generate -w @relay/api` | Writes a migration from `apps/api/src/db/schema` into `apps/api/drizzle`. |
| `npm run db:migrate -w @relay/api` | Applies migrations (uses `DATABASE_URL_UNPOOLED`). Fly runs it on each deploy. |
| `npm run eval:memory -w @relay/api` | Memory eval with the real model, against a running API (about ten model calls). |
| `npm run compare:bm25 -w @relay/api` | Keyword search vs Neon BM25 on a fixed question set. Needs `BM25_DATABASE_URL` set to a Neon branch, never the live database. Add `-- --http` where port 5432 is blocked (cloud sessions). |
| `npm run check:phase3 -w @relay/api` | Phase 3's done-when checks with the real models, against a running API: research on three platforms, a carousel with no browser, and old vs new drafts on 20 saved briefs (about 150 model calls; pass `research`, `carousel` or `prefer` to run one). Never posts. |
| `npm run db:seed -w @relay/api` | Creates the logins in `SEED_LOGINS` (local: `owner`/`judge`, password `relay-local`). `-- --reset <username>` restores one login's example project. |

Environment variables are listed in `.env.example`; the API reads `.env` then `.env.local` from the root. What the owner must set up outside the code, phase by phase, is in [docs/SETUP_BY_PHASE.md](docs/SETUP_BY_PHASE.md): keep it current when a feature needs a new key, permission or setting.

## Cloud sessions

- `.claude/settings.json` runs `scripts/cloud-setup.sh` at the start: it installs packages and starts a local Postgres, at `postgres://relay:relay@localhost:5432/relay`.
- Use that database for migrations and tests. Don't expect to reach Neon from there. Run `npm run db:migrate -w @relay/api` and `npm run db:seed -w @relay/api` once, then sign in as `judge` / `relay-local`. The API tests that need a database skip themselves when `DATABASE_URL` isn't set.
- There is no Fly or Vercel access. Test against local servers: `npm run dev` starts the API on :4000 and the web app on :3000, which forwards `/api/*` to it. Check flows in the installed Chrome.
- Provider keys may be set as environment variables. Use them sparingly, never print them, and never post to a social account. Where a key is missing, test with a fake and say what still needs a real run.
- Work on a branch and push it. The owner tests with real keys and deploys.
