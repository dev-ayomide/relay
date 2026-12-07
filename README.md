# Relay

**Relay handles social media for your product.** Give it your website. It learns what you sell and who it's for, then finds what's working in your niche, plans your week, writes your posts, makes the videos, reviews them, and posts them once you say yes.

**Live:** [relay-distro.vercel.app](https://relay-distro.vercel.app) · **Demo video:** [`demo/relay-end-to-end.mp4`](demo/relay-end-to-end.mp4)

![Relay: chat on the left, the agent's work on the canvas, the calendar in the side panel](demo/screens/workspace.png)

Built for the Zyrelyx Global AI Hackathon.

## What it does

You ask in plain words, like *"research my niche, then plan next week"*. The agent picks the tools it needs and shows each step on a canvas next to the chat.

- **Reads your site.** It works out your audience, tone of voice, content themes and hashtags.
- **Researches your niche.** It pulls the top recent TikToks for your hashtags and shows which hooks are working. It ranks them against each creator's follower count, so a small account's breakout counts.
- **Plans and writes.** You get a weekly calendar and hooks in your voice. You can edit both in the side panel.
- **Makes videos.** In about 40 seconds you get a 15-second vertical video: AI-drawn scenes, a voiceover, word-by-word captions, and an end card showing your real website.
- **Reviews videos like an editor.** It scores the hook, pacing, captions and call to action, with fixes tied to timestamps. A vision model first measures when your product appears on screen, so the review is based on what's actually in the video.
- **Posts, only with your approval.** Facebook, Instagram and TikTok. Facebook posts default to a private draft.
- **Reports real numbers.** It reads your linked accounts, or any public TikTok profile, such as a competitor's, and compares them with your niche.

## How it works

```mermaid
flowchart LR
  You["You (browser)"] -- "message + your project" --> Web["Web app<br/>(Next.js on Vercel)"]
  Web -- "/api/*" --> Agent["Agent API<br/>(Express on Fly.io)"]
  Agent -- "tools" --> AI["Meta Muse models<br/>text · images · video review"]
  Agent --> Research["Jina · Apify<br/>site + TikTok data"]
  Agent --> Voice["ElevenLabs<br/>voiceover"]
  Agent -- "with your approval" --> Social["Facebook · Instagram · TikTok"]
  Agent -- "steps, cards, results" --> You
  You -- "renders the MP4" --> Blob[("Vercel Blob")]
```

- **The agent** is a Vercel AI SDK tool loop running on Meta's Muse Spark. Each tool is a typed function in [`apps/api/src/modules/agent/tools/`](apps/api/src/modules/agent/tools). If one model fails, the next one in line takes over.
- **No database.** Your projects and chats stay in your browser. You can export and import them as a file. Social logins are kept in an encrypted cookie, and API keys never leave the server.
- **Videos are made in your browser.** The server writes the video plan: scenes, voiceover and captions. [Remotion](https://remotion.dev) plays it immediately, then turns it into an MP4 in your browser in about 15 seconds. There's no render server to run.
- **Approval can't be faked.** The server refuses posts to platforms that aren't allowed. Every other post waits for your "yes", which the server signs and checks.

### Code layout

One repo, two services:

| Folder | What it is | Runs on |
|---|---|---|
| `apps/web` | The Next.js interface. Forwards `/api/*` to the API, so cookies and logins stay on one address. | Vercel |
| `apps/api` | The Express backend: the agent, its tools, social logins and posting. | Fly.io (`npm run deploy:api`) |
| `packages/shared` | Schemas and types both sides compile against. | (built into both) |

### What's next

Sign-in, memory, tools for every platform, and an agent that wakes up on its own: see [the build plan](docs/PLAN.md) and [the target architecture](docs/agent-architecture.html).

### Architecture

For the full picture: the agent loop, model failover, the approval flow, and how videos, reviews and insights are made.

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md): the written deep dive, with diagrams and links into the code.
- [`docs/architecture.html`](docs/architecture.html): the same, as a visual page. Download it and open it in a browser.

## Limits

- Videos are still images with camera moves, voice and captions, not AI-generated footage.
- TikTok posts stay private ("only me") until TikTok reviews the app. Instagram posting is built but switched off until a test account is linked.
- Facebook doesn't share view counts without an extra permission, so insights there use reactions, comments and shares.
- Your data lives in one browser. Use Export and Import in the sidebar to move it.

## Run it locally

```bash
npm install
cp .env.example .env.local   # add your keys
npm run dev                  # web on http://localhost:3000, API on :4000
```

You need at least `META_MUSE_API_KEY`, `SESSION_SECRET` and `APPROVAL_SECRET`. For the last two, run `openssl rand -base64 32` for each. Every other key turns on a feature, and [`.env.example`](.env.example) says which. Setup guides: [keys](docs/SETUP_CHECKLIST.md) · [social accounts](docs/SOCIAL_SETUP.md).

`npm test` runs 98 unit tests, with no calls to outside services. `npm run typecheck`, `npm run lint` and `npm run build` do what they say.

**Built with** Next.js 16 · Express 5 · React 19 · Vercel AI SDK 7 · Meta Muse (Spark, Ember, Image, SAM 3.1) · Remotion · ElevenLabs · Vercel Blob · Tailwind CSS · React Flow
