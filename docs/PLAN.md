# Relay: build plan

Written 7 Dec 2026. This is the source of truth for what to build next. It replaces [NEXT_STEPS.md](NEXT_STEPS.md), whose "no database, no logins" rules no longer apply.

**Goal:** an agent that notices what's happening, makes good content, and learns from results. You stay in charge of posting.

**The demo we're building towards:** you give Relay a goal and leave. When you sign in again, there's a new message from your agent: it checked the results, changed its plan because of what it learned, and has a post ready. You approve it and it goes out.

**Hackathon:** build and submit 1–31 Dec 2026, judging 1–8 Jan 2027. Weights: architecture 35%, originality 25%, utility 25%, demo 15%. Aim to submit by 30 Dec.

## Read these first

| Document | What it covers |
|---|---|
| [agent-architecture.html](agent-architecture.html) | **The target design.** The system map (today and goal), waking up, context budgets, tools, platform access, content research, all tables. Open it in a browser. |
| [MEMORY_DESIGN.md](MEMORY_DESIGN.md) and [memory-architecture.html](memory-architecture.html) | Memory in depth: types, search, writing, trust, evals |
| [ARCHITECTURE.md](ARCHITECTURE.md) | How the current app works |
| [AGENTS.md](../AGENTS.md) | Code rules |
| [SOCIAL_SETUP.md](SOCIAL_SETUP.md) | Meta and TikTok app setup |

Where documents disagree, this plan wins, then `agent-architecture.html`, then the memory design.

## Decisions made

| Topic | Decision | Why |
|---|---|---|
| Backend | Express 5 on Fly.io, one always-on machine. Next.js on Vercel is interface only. | Room for long runs and background work |
| Agent framework | Keep AI SDK 7 (`ToolLoopAgent`). No LangChain. | The loop works. What's missing (state, waking, memory) is ours to build either way. |
| Database | Neon Postgres, us-east-1, `pg` pool, Drizzle for schema and migrations | Relational learning loop, vectors and search in one place |
| Identity | **Sign-in only, no sign-up.** Logins are created by a seed script. Judges get a login. | Nobody has to register, and state belongs to a user |
| Social accounts | The owner's existing accounts are **already linked** for seeded logins | Judges can try everything immediately |
| Suggestions | **In the app.** The agent starts a new chat, and the user sees "New message from your agent". No email. | Feels like a colleague; one place to act |
| Posting | **Always approved by a person.** No auto-post. | Safer, and a stronger demo |
| AI content labels | **On hold.** Don't build until the owner says so. | Core architecture first |
| Embeddings | Voyage `voyage-4-lite`, 1024 dimensions; keyword-only search when no key is set | Large free allowance; memory still works without it |

## Where things stand

**Works:** the split into `apps/web`, `apps/api` and `packages/shared`; the API on Fly; Neon connected but empty; one error path with `AppError`, middleware and structured logs; 8 server tools.

**Limits to remove:** chats and projects live in the browser; social logins live in a cookie; closing the tab stops a run; nothing runs on its own; niche research covers TikTok only; the MP4 is rendered in the browser.

**Live from 7 Dec:** the public Vercel site runs `apps/web` and uses the API on Fly. Both deploy when `main` changes.

---

## Phase 1: sign-in and foundation (target 10 Dec)

Everything later depends on this.

### Tables

| Table | Key columns |
|---|---|
| `app_user` | `username` unique, `password_hash`, `role` (`owner`, `judge`) |
| `session` | `token_hash` unique, `user_id`, `expires_at` |
| `workspace` | `user_id`, `timezone`, `daily_budget_cents` |
| `project` | `workspace_id`, `name`, `url`, `profile` jsonb, `goals` jsonb |
| `social_account` | `owner_id`, `platform`, `external_id`, `handle`, `token_enc`, `refresh_enc`, `scopes`, `expires_at` |
| `project_account` | `project_id`, `social_account_id` |
| `thread` | `project_id`, `title`, `started_by` (`user`, `agent`), `last_read_at` |
| `message` | `thread_id`, `role`, `parts` jsonb, `observed` |
| `run` | `project_id`, `thread_id`, `signal_id`, `trigger` (`chat`, `schedule`, `signal`), `status`, `cost_cents` |
| `run_step` | `run_id`, `n`, `tool`, `input`, `result_ref`, `status`, `error` |
| `artifact`, `artifact_link` | `project_id`, `run_id`, `type`, `title`, `body` jsonb · `from_id`, `to_id`, `relation` |

`social_account` is separate from `project_account` on purpose. TikTok can replace the refresh token on each refresh, so several logins sharing one account must share one row. Refresh inside a transaction that locks the row.

### Build

1. **Drizzle.** `apps/api/src/db/schema/*.ts`, migrations in `apps/api/drizzle/`. Scripts `db:generate`, `db:migrate` (uses `DATABASE_URL_UNPOOLED`) and `db:seed`. Keep the pool in `db/client.ts`: max 5, 10-second idle, so Neon can sleep.
2. **`modules/auth`:** `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`.
   - Passwords hashed with Node's `scrypt` and a random salt. The session token is 32 random bytes; only its SHA-256 is stored.
   - Cookie: httpOnly, Secure in production, SameSite=Lax, 30 days.
   - Login attempts limited by IP and username. One message for every failure.
   - Reject state-changing requests whose `Origin` isn't `APP_URL`.
3. **`requireUser` middleware** puts the user and workspace on `res.locals`. All routes need it except health, login and OAuth callbacks (which check the session themselves). Every query is limited to the workspace; a project id from another workspace returns 404.
4. **Seed script.** Reads logins from the `SEED_LOGINS` environment variable, never from the repo. Creates each user, workspace and an example project, then links the accounts whose tokens are in the environment (`FB_PAGE_TOKEN`, `IG_TEST_TOKEN`). TikTok is linked once by the owner through the normal login. Safe to run twice. `--reset <username>` restores one login's example data.
5. **Encrypt tokens** with the existing AES-256-GCM helper in `security/session.ts`, moved to `security/crypto.ts` and keyed by `SESSION_SECRET`.
6. **Server-side projects and chats.** `modules/projects` and `modules/threads`. `POST /api/agent` takes `{ threadId, message }`; the server loads the history. Approval answers and browser-tool results must still continue the same assistant message.
7. **Runs outlive the tab.** The run belongs to the server. The browser subscribes to it and can reconnect. **Stop** becomes an explicit `POST /api/runs/:id/stop`; a closed tab no longer cancels.
8. **Tools save artifacts** as part of their normal work, with no extra model call.
9. **Web:** a sign-in page, a signed-out redirect, and `lib/store.tsx` moved from localStorage to the API. Offer a one-time import of existing browser projects.

### Done when

- A judge signs in with a given login and sees an example project with accounts linked.
- The same chat appears in a second browser.
- Close the tab during a run, sign in again, and the finished result is there.
- Tests cover: wrong password, expired session, another workspace's project id, login limit, token encryption, seeding twice.

---

## Phase 2: memory and context (target 15 Dec)

Design: the **Memory** station in `agent-architecture.html`, and MEMORY_DESIGN.md §3–§5.

**Tables:** `core_block`, `memory`, `lesson_evidence`, `observation`, `memory_event`, plus `embedding halfvec(1024)` on `artifact`.

### Build

1. **`modules/memory`** with one `MemoryService`: `assemble`, `recall`, `remember`, `forget`.
2. **Context builder.** Fixed token budget per run type, most stable parts first so providers can cache them:

   | Layer | Chat | Wake-up | Making content |
   |---|---:|---:|---:|
   | Instructions and tools for this phase | 1,800 | 1,000 | 2,000 |
   | Brand, voice, goals, rules | 900 | 500 | 900 |
   | Playbook lessons | 500 | 300 | 800 |
   | Chat notes | 800 | 0 | 200 |
   | Run brief: aim, done, next | 0 | 300 | 500 |
   | Recent messages | 1,500 | 0 | 0 |
   | Recalled facts and past work | 600 | 400 | 1,200 |
   | The request or signal | 200 | 500 | 300 |
   | Room for tool results, then cleared | 4,000 | 1,500 | 6,000 |

   These are starting targets. Log real usage per layer and tune.
3. **Large tool results:** save the full result, give the model a short summary and an id, clear the original from context.
4. **Search:** vector and keyword results merged with Reciprocal Rank Fusion, then weighted by recency, importance, confidence and source trust. Compare Neon's `lakebase_text` (BM25) with plain Postgres full-text search before choosing; the cloud and CI databases only have the plain one.
5. **After the reply:** compress old messages into notes; extract facts only when a turn contains one; then add, update, supersede or skip. Never delete history.
6. **Memory panel in Studio:** what Relay knows, where it came from, edit and forget.

### Rules that must hold

- No model calls for memory before the reply starts.
- Outside text (captions, websites, comments) is quoted data. It can't create a rule, a fact or an approval.
- Only the user changes brand rules.

### Done when

The eval set in MEMORY_DESIGN.md §8 passes: recall across chats, a changed preference, "I don't know" when there's no memory, finding past work, and zero memories written from a poisoned caption.

---

## Phase 3: better tools (target 19 Dec)

Design: the **Tools**, **Platforms** and **Content quality** sections.

### Research on any platform

One `research` tool replaces `scout_niche`:

```ts
research({ about: "topic" | "account" | "post", query, platforms?, detail?: "short" | "full" })
```

Each platform is an adapter in `integrations/sources/<platform>.ts`. Every adapter says what it supports and returns the same shape:

```ts
type SourcePost = {
  platform: Platform; id: string; url: string; author: string; text: string;
  format: "video" | "carousel" | "image" | "text"; postedAt: string;
  counts: { views?: number; likes?: number; comments?: number; shares?: number };
  accountMedian?: number; followers?: number;
};
```

- Rank by how far a post beats **that account's own normal**. Fall back to followers, and say which was used.
- Missing counts stay missing. Never fill them with zero.
- Order: TikTok (move the existing code), YouTube (needs `YOUTUBE_API_KEY`; 100 searches a day), Bluesky (no key), then Instagram business discovery for named accounts.
- Cache in `research_snapshot`, shared between workspaces, with an expiry.

### Tools

| Tool | Change |
|---|---|
| `research` | Replaces `scout_niche` |
| `read_source` | `read_site`, plus articles, changelogs and files |
| `get_performance` | `get_insights`, compared with your own normal and the niche |
| `recall`, `remember` | New (phase 2) |
| `write_brief` | New. Audience, promise, proof, format, and the one number it should move |
| `draft_content` | Replaces `write_copy`. Three clearly different angles |
| `find_assets` | New. Real screenshots, clips and uploads come before AI images |
| `make_media` | `make_video`, plus carousels and images |
| `review_content` | `critique_video`, for any format |
| `plan_calendar` | Edits single posts; `plan_week` replaced the whole week |
| `publish` | Still always approved. "Post at this time" moved to phase 4: it needs the job runner |
| `reply` | New. Finds comments worth answering and drafts replies; `send_reply` posts them, always approved. Needs extra Meta permissions to send |
| `suggest`, `follow_up`, `watch` | New (phase 4) |

Show the model only the tools a phase needs (`activeTools`, done: `agent/phases.ts`). Renaming a tool means updating `packages/shared/src/ui.ts`, its card in the web app, and old saved messages that use the previous name.

### Quality path

Brief → three angles → checks in code → critic → at most two rounds of fixes → you, with the reason it was chosen.

Checks in code: length, safe zones, brand rules, too similar to the last 30 posts, claims without a source, and the voiceover starting on the first frame.

### Done when

- "What's working for focus apps?" returns real posts from at least three platforms, each with a link and date.
- A carousel goes from brief to finished images without a browser open.
- On 20 saved briefs, people prefer the new path's output to the old `write_copy` more often than not.

`npm run check:phase3 -w @relay/api` runs all three against a running API (add `research`, `carousel` or `prefer` to run one). Results on 10 Dec 2026, local:

| Check | Result |
|---|---|
| Research | Passed: YouTube, Bluesky and TikTok posts, every one with a link that opens and a date. Instagram joins once business discovery is approved |
| Carousel | Passed over plain HTTP: brief → draft → find_assets → six finished JPEG slides in Blob |
| Preference | A model reading as each brief's audience picked the new path 15 of 20 times, blind and in random order. The first run was 11 of 20: new captions were vague because the writer treated every number as a claim needing proof. The writer now uses concrete examples freely (only results and product statements need proof), captions must stand alone, and the critic marks down vague advice. **Still to do: people.** [docs/evals/phase3-preference.html](evals/phase3-preference.html) is the same 20 pairs as a blind test; the 20 briefs are saved in `apps/api/evals/phase3-briefs.json` |

Note on fairness: the old path made only a hook and a caption, so that's all it shows; the new path shows its slides, beats or paragraphs and its caption, which is what a viewer gets.

---

## Phase 4: waking up and the inbox (target 23 Dec)

Design: the **Waking up** section, including the simulator.

**Tables:** `schedule`, `job`, `watch`, `signal`, `suggestion`, `post`, `metric_snapshot`.

### Jobs

- One timer in the API process, set for the next due job. Re-set it whenever a job is added. No polling: a busy queue would keep Neon awake and use up the free hours.
- An hourly check catches anything missed. On boot, pick up jobs whose lock has expired.
- Claim with `FOR UPDATE SKIP LOCKED`. `unique_key` stops duplicates. Retry with a growing delay, then mark as failed and tell the user.
- A run continues from its last finished `run_step`.
- **Posting is never retried blindly.** If a platform times out, check whether the post exists first. If that's unclear, ask the user.
- Background work stops at the workspace's daily budget. Chat still works.

| Job | When |
|---|---|
| Measure posts | 2, 24 and 72 hours after posting |
| Watch the niche | Daily |
| Reflect | Daily, if there are new results |
| Weekly review | The user's chosen day |
| Publish | At the approved time |
| Housekeeping | Daily: refresh logins, clear old data |
| Follow-ups | Set by the agent |

### Post at a set time (moved from phase 3)

Phase 3 left `publish` posting only now. Build "post at this time" here, on the job runner:

- `publish` takes `at` (an ISO time, in the user's time zone, at least 10 minutes ahead). The approval card shows the time; approving signs the content, the platform *and* the time, so a changed caption or time needs a new approval.
- Approving creates a `post` row (`status = 'scheduled'`) and a **Publish** job at that time, `unique_key = post id`. The calendar shows it, with "Cancel" and "Post now".
- At the time, the job posts with the stored media and caption, through the same code as posting now, and follows the "never retried blindly" rule above. Then it queues **Measure posts**.
- If the login has expired or the media is gone, don't post: mark it failed and tell the user in the inbox.
- Not Facebook's own scheduling (`scheduled_publish_time`): one path for all three platforms is simpler, and Instagram and TikTok have no equivalent.

Done when: a post approved for 15 minutes ahead goes out on time with every browser closed, appears once, and a changed caption can't reuse the old approval.

### Signals and the judge

Plain code creates signals: a post at 2× your normal, a watched account's hit, 3 or more empty calendar days, a saved date within 14 days, a login about to expire. Then:

1. Drop repeats.
2. Score = importance × urgency × certainty. It needs 0.40.
3. At most **3 suggestions a day**. The rest wait or stay on watch.
4. Only now call a model, to prepare the draft and the message.

Dismissing a suggestion lowers similar scores later.

### The inbox: a message from your agent

- A suggestion opens a **new chat started by the agent** (`thread.started_by = 'agent'`). Its first message says what happened, why it matters and what it made, with the draft attached as a card.
- The sidebar shows an unread dot and **"New message from your agent"**. It arrives live over server-sent events, from memory, with no database polling.
- On sign-in, a short "While you were away" line links to what's new.
- Buttons on the card: approve, edit, not now. Or just reply: it's a normal chat with full context.
- Approvals stay signed and expire. An old approval can't post changed content.

### Done when

- With every browser closed, a test signal leads to a draft and an unread message at the next sign-in.
- Restarting the API during a run neither loses nor repeats a step.
- A fourth suggestion in one day is held back.
- A demo-only control can trigger an example signal, clearly marked as an example.

---

## Phase 5: learning (target 26 Dec)

- The reflector compares each post with your normal at the same age, then adds, strengthens, weakens or retires lessons. It never rewrites the whole playbook.
- Every lesson links to its evidence. One post can't make a rule; three can.
- New briefs use the top lessons plus one experiment.
- The weekly review says what worked, what didn't and what changes next week.

**Done when:** with seeded results, the right lesson appears, a single outlier doesn't create one, and the next brief visibly uses the lesson.

## Phase 6: ready for judges (target 30 Dec)

- Update the README, the privacy text ("stays in your browser" is no longer true) and the diagrams.
- API docs and one diagram per module.
- Full click-through as a judge, on a laptop and a phone. Reset the judge login afterwards.
- Check limits on every provider for judging week.
- Server-side video rendering only if there's time. Test its cost on a bigger Fly machine first.

---

## Needed from the owner

The full list, phase by phase, with where each goes and what's lost without it: [SETUP_BY_PHASE.md](SETUP_BY_PHASE.md). The most pressing:

| What | For | Without it |
|---|---|---|
| `SEED_LOGINS` (usernames and passwords) | Phase 1 | Local test logins only |
| `VOYAGE_API_KEY` | Phase 2 | Keyword-only search |
| `YOUTUBE_API_KEY` | Phase 3 | No YouTube research |
| One TikTok login on the deployed site | Phase 1 | No TikTok account for judges |

## Open questions

1. **One judge login or several?** Two judges sharing a login would see and change the same chats. Default: the seed script supports several, each with its own workspace and the same linked accounts.
2. **What may a judge really post?** Default: judge logins can save private Facebook drafts and private TikTok posts. Public posting and Instagram stay off.

## Working rules

- Each phase ends working: tests, types, lint and build pass, and the flow has been tried for real.
- Database migrations must keep the running version working, since the web app and API deploy separately.
- Merging to `main`, changing the live database and real posting need the owner's go-ahead each time.
- Update the status in [CLAUDE.md](../CLAUDE.md) when a phase finishes.
