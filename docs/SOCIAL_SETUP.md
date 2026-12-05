# Relay: connecting Instagram, Facebook and TikTok

A walkthrough for getting each platform's developer app working, so Relay can post to **your own test accounts** during the hackathon. None of this needs App Review or a TikTok audit, as long as only accounts with a role on the app connect.

Read this alongside [ARCHITECTURE.md](ARCHITECTURE.md) (§2.5 explains where the video file comes from) and [.env.example](../.env.example).

> Anything marked **(check)** couldn't be confirmed in the official docs. Verify it on the dashboard when you get there.

---

## 0. Before any platform

1. **Get a stable HTTPS URL first.** Every platform needs an exact, HTTPS redirect URI, and TikTok rejects anything else. Deploy the app to Vercel now, even as the mock, and use the **production** domain (`https://<app>.vercel.app`). Preview URLs change on every deploy, so don't use them.
   - For local testing, use a tunnel with a fixed name (for example a named Cloudflare Tunnel) and register that URL as a second redirect URI. Whether `localhost` works isn't stated in the docs **(check)**.
2. Set `APP_URL` to that domain in `.env.local` and in Vercel's environment variables.
3. The redirect URIs Relay will use (one per platform, no query strings, since TikTok rejects them):
   ```
   https://<app>.vercel.app/api/connect/instagram/callback
   https://<app>.vercel.app/api/connect/facebook/callback
   https://<app>.vercel.app/api/connect/tiktok/callback
   ```
4. Every OAuth start sends a random `state`, stored in a short-lived httpOnly cookie, and the callback checks it (this stops CSRF). Tokens go into the encrypted cookie (`SESSION_SECRET`), never into localStorage.
5. **Where the video comes from when posting.** All three platforms fetch or receive the MP4 from Relay's server. deAPI's `result_url` is a public, pre-signed, **expiring** URL, so the server re-reads the deAPI job right before posting to get a fresh one.

---

## 1. Instagram (Instagram API with Instagram Login)

This route needs no Facebook Page. Your Instagram account just has to be a professional (Business or Creator) account.

### 1.1 Accounts
- [ ] In the Instagram app: **Settings → Account type and tools → Switch to professional account**. Creator is fine. Free.
- [ ] A Meta developer account at [developers.facebook.com](https://developers.facebook.com), registered with your Facebook login.

### 1.2 Create the app
1. Go to [developers.facebook.com/apps/creation](https://developers.facebook.com/apps/creation/). Enter an app name (for example "Relay Hackathon") and a contact email.
2. **Use cases:** choose the Instagram one, something like *"Manage messaging & content on Instagram"* **(check the exact name)**. Use cases can't be removed later, and incompatible ones are greyed out.
3. **Business:** pick *"I don't want to connect a business portfolio yet."*
4. Continue through *Requirements* and *Overview*, then **Go to dashboard**. The app starts in **Development** mode. Leave it there.

### 1.3 Get the ID and secret
- Dashboard → **Instagram → API setup with Instagram login**.
- Under *Set up Instagram business login → Business login settings*, copy:
  - **Instagram App ID** → `INSTAGRAM_APP_ID`
  - **Instagram App Secret** → `INSTAGRAM_APP_SECRET`
- These are **not** the same as the Meta App ID at the top of the dashboard. That one goes in `META_APP_ID` and is used for Facebook (§2).

### 1.4 Redirect URI
- In the same *Business login settings*, add `https://<app>.vercel.app/api/connect/instagram/callback` under **OAuth redirect URIs**.
- It has to match exactly. The dashboard sometimes adds a trailing slash, so compare what it saved with what the code sends.

### 1.5 Add your Instagram account as a tester
1. Dashboard → **App roles → Roles → Add people → Instagram Tester**, then enter your Instagram username.
2. Accept the invite in Instagram: on the web at **instagram.com → Settings → Apps and websites → Tester invites** **(check: the menu path moves around)**.
3. A development-mode app can have up to 50 testers.

### 1.6 Scopes
```
instagram_business_basic, instagram_business_content_publish
```
The old names (`business_basic`, etc.) stopped working in January 2025.

### 1.7 OAuth (in `/api/connect/instagram`)
1. **Send the user to:**
   ```
   https://www.instagram.com/oauth/authorize?client_id=$INSTAGRAM_APP_ID&redirect_uri=<callback>&response_type=code&scope=instagram_business_basic,instagram_business_content_publish&state=<random>
   ```
2. **Callback.** Exchange the code for a short-lived token:
   - `POST https://api.instagram.com/oauth/access_token`
   - Form fields: `client_id`, `client_secret`, `grant_type=authorization_code`, `redirect_uri`, `code`
   - The code works once and expires after an hour.
3. **Swap it for a long-lived token (60 days):**
   ```
   GET https://graph.instagram.com/access_token?grant_type=ig_exchange_token&client_secret=…&access_token=…
   ```
4. **Store it.** Put the token and the IG user id in the encrypted cookie. Send the `@handle` to the browser for the top-right account stack.

### 1.8 Posting a Reel (`publish` tool, after approval)
1. **Create a container.** The response is a container id.
   ```
   POST https://graph.instagram.com/v27.0/<IG_ID>/media
   media_type=REELS&video_url=<fresh deAPI result_url>&caption=…
   ```
   Instagram downloads the video from that URL, so it has to be public at that moment.
2. **Poll the container.** `GET /<CONTAINER_ID>?fields=status_code` until it returns `FINISHED`. The other values are `IN_PROGRESS`, `ERROR`, `EXPIRED` and `PUBLISHED`. Meta suggests polling once a minute for up to 5 minutes, so this goes through `/api/jobs/:id` from the browser, like a render.
3. **Publish.** The response is the media id.
   ```
   POST /<IG_ID>/media_publish?creation_id=<CONTAINER_ID>
   ```
4. **Limit:** 100 API posts per 24 hours. Check with `GET /<IG_ID>/content_publishing_limit`.

**Video:** use 9:16 MP4 (H.264 + AAC). Our deAPI renders are 768×1344. Instagram's exact Reel limits weren't on the pages we read **(check the media reference)**.

---

## 2. Facebook Page (Reels to a Page)

Facebook posts go to a **Page**, not your personal profile.

### 2.1 Accounts
- [ ] A Facebook Page you're an admin of. Create one at [facebook.com/pages/create](https://www.facebook.com/pages/create). It's free and can stay unpublished-looking for the demo.

### 2.2 The app
- **Try the same Meta app first.** Dashboard → **Use cases → Add use case → *"Manage everything on your Page"***. This adds `pages_show_list` and `business_management`.
  - If that use case is greyed out next to the Instagram one, create a **second app** just for Facebook and keep its ID and secret separate. Meta doesn't say whether the two can coexist **(check)**.
- Copy **App settings → Basic → App ID / App Secret**:
  - App ID → `META_APP_ID`
  - App Secret → `META_APP_SECRET`
- Under **Facebook Login (for Business) → Settings → Valid OAuth Redirect URIs**, add `https://<app>.vercel.app/api/connect/facebook/callback`.
- Roles: you're already the app's Administrator, which is enough. Other people need **App roles → Add people → Tester**, and they accept under **Facebook Settings → Your activity → Apps and websites → Requests**.

### 2.3 Scopes
```
pages_show_list, pages_read_engagement, pages_manage_posts
```
In Development mode, anyone with a role on the app can grant all of these without App Review.

### 2.4 OAuth (in `/api/connect/facebook`)
1. **Send the user to:**
   ```
   https://www.facebook.com/v27.0/dialog/oauth?client_id=$META_APP_ID&redirect_uri=<callback>&scope=pages_show_list,pages_read_engagement,pages_manage_posts&state=<random>
   ```
2. **Callback.** Exchange the code for a user token:
   ```
   GET https://graph.facebook.com/v27.0/oauth/access_token?client_id=…&client_secret=…&redirect_uri=…&code=…
   ```
3. **Make it long-lived:** `GET /oauth/access_token?grant_type=fb_exchange_token&client_id=…&client_secret=…&fb_exchange_token=…`.
4. **Get the Page token.** `GET /me/accounts` returns each Page with its own `access_token`. Pick the Page and store its id and Page token in the encrypted cookie. A Page token taken from a long-lived user token doesn't expire.

The dialog and token URLs follow Meta's standard Login flow, not the Reels page we read **(check the version number on the dashboard)**.

### 2.5 Posting a Reel
1. **Start the upload.** The response has `video_id` and `upload_url`.
   ```
   POST https://graph.facebook.com/v27.0/<PAGE_ID>/video_reels
   upload_phase=start&access_token=<page token>
   ```
2. **Upload by URL**, so the file never passes through our function:
   ```
   POST https://rupload.facebook.com/video-upload/v27.0/<video_id>
   Authorization: OAuth <page token>
   file_url: <fresh deAPI result_url>
   ```
   If Facebook rejects the URL, the server downloads it and posts the bytes instead, with the `offset: 0` and `file_size` headers.
3. **Wait for processing.** Poll `GET /<video_id>?fields=status` until the video is ready.
4. **Publish:**
   ```
   POST /<PAGE_ID>/video_reels
   upload_phase=finish&video_id=…&video_state=PUBLISHED&description=…
   ```
   The docs' table says `complete` but their examples use `finish`. Try `finish` first.
   - `video_state=SCHEDULED` with `scheduled_publish_time` is the one place Relay can schedule a post without a store.

**Reel specs:** MP4, 9:16, 540×960 minimum (1080×1920 recommended), 24–60 fps, **3–90 seconds**, H.264 + AAC. Keep deAPI clips at 3 s or longer. Limit: 30 API Reels per Page per day.

---

## 3. TikTok (Login Kit + Content Posting API)

### 3.1 Accounts
- [ ] A TikTok account to post to. Set it to **private** for testing, because unaudited apps can only post privately anyway.
- [ ] A developer account at [developers.tiktok.com](https://developers.tiktok.com), signed in with any TikTok or email login.

### 3.2 Create the app
1. **Manage apps → Connect an app.**
2. Fill in the app details:
   - Name, icon and category.
   - Description: say plainly what it does ("posts videos the user approves to their own account").
   - **Terms of Service URL** and **Privacy Policy URL:** add two simple pages to the Next.js app (`/terms`, `/privacy`) and use the production domain.
   - Platform: **Web**. Website URL: the production domain.
3. **Add products:**
   - **Login Kit.**
   - **Content Posting API.** Turn on **Direct Post** in its settings.
4. **Scopes:** `user.info.basic`, `video.publish`, `video.upload`.
5. **Redirect URI** (under Login Kit): `https://<app>.vercel.app/api/connect/tiktok/callback`. TikTok's rules: HTTPS, absolute, static, no query string or `#`, up to 10 URIs.
6. Copy the credentials:
   - **Client key** → `TIKTOK_CLIENT_KEY`
   - **Client secret** → `TIKTOK_CLIENT_SECRET`

### 3.3 Sandbox vs submitting the app
- TikTok's dashboard has a **Sandbox** where you add target users (your own account) and test before review. Switch it on and add your account **(check: how many users and which scopes the sandbox allows)**.
- `video.publish` has to be approved on the app. If the sandbox doesn't cover it, submit the app for review with a short screen recording of the connect → approve → post flow. Do this on **day 1**, because review takes days, not hours **(check the current turnaround)**.
- Until TikTok audits the app, **every post is private** (*"restricted to private viewing mode"*). For the demo, show the post on the account's own profile and say on screen that public posting needs the audit.

### 3.4 OAuth (in `/api/connect/tiktok`)
1. **Send the user to:**
   ```
   https://www.tiktok.com/v2/auth/authorize/?client_key=$TIKTOK_CLIENT_KEY&scope=user.info.basic,video.publish,video.upload&response_type=code&redirect_uri=<callback>&state=<random>
   ```
2. **Callback.** `POST https://open.tiktokapis.com/v2/oauth/token/` (form-encoded):
   - `client_key`, `client_secret`, `code`, `grant_type=authorization_code`, `redirect_uri`
   - The response has `access_token`, `refresh_token`, their lifetimes and `open_id`.
   - Exact lifetimes **(check)**. Commonly: about 24 h for the access token, about a year for the refresh token.
3. **Store it.** Put the tokens in the encrypted cookie. Read the handle and avatar from `GET /v2/user/info/` for the account stack.

### 3.5 Posting
1. **Ask what this creator is allowed to post:** `POST https://open.tiktokapis.com/v2/post/publish/creator_info/query/`. It returns `privacy_level_options` and `max_video_post_duration_sec`. Unaudited apps only get `SELF_ONLY`.
2. **Start the post with `FILE_UPLOAD`, not `PULL_FROM_URL`.** Pulling needs a domain you've verified with TikTok, and you can't verify `vercel.app` or deAPI's storage domain.
   ```
   POST /v2/post/publish/video/init/
   { "post_info": { "title": "…", "privacy_level": "SELF_ONLY" },
     "source_info": { "source": "FILE_UPLOAD", "video_size": N, "chunk_size": N, "total_chunk_count": 1 } }
   ```
   The response has `publish_id` and `upload_url`.
3. **Upload the file.** The server fetches the deAPI result and `PUT`s the bytes to `upload_url` with `Content-Range: bytes 0-(N-1)/N` and `Content-Type: video/mp4`.
   - This is server to server, so Vercel's request-size limit doesn't apply.
   - A clip of up to 64 MB goes in one chunk.
4. **Poll** `POST /v2/post/publish/status/fetch/` with `{ publish_id }` via `/api/jobs/:id` until it's published.

**Video:** MP4 (H.264), 23–60 fps, 360–4096 px per side, up to 10 minutes. 9:16 renders are fine.

---

## 4. Testing order (about 1 hour of dashboard work, then code)

1. Deploy to Vercel and set `APP_URL`, `SESSION_SECRET` and `APPROVAL_SECRET` there.
2. **Instagram first.** It's the fastest to get working: professional account → app → tester invite → keys. Post one Reel using a hard-coded public MP4 URL before wiring up deAPI.
3. **TikTok second, but create the app and start any review on day 1**, then build while you wait.
4. **Facebook last.** It's the first thing to cut if time runs short (see [NEXT_STEPS.md](NEXT_STEPS.md)).
5. For each platform, run it end to end once: connect from the top-right stack → ask Relay for a video → approve → check the post on the phone.
6. After judging, remove the testers, rotate the secrets, and revoke Relay's access in each app's settings.

## Sources
- Instagram business login: https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/business-login
- Instagram content publishing: https://developers.facebook.com/docs/instagram-platform/content-publishing/
- Meta app creation and roles: https://developers.facebook.com/docs/development/create-an-app/ · https://developers.facebook.com/docs/development/build-and-test/app-roles/
- Pages API: https://developers.facebook.com/docs/pages-api/
- Reels publishing to Pages: https://developers.facebook.com/docs/video-api/guides/reels-publishing
- TikTok Content Posting API: https://developers.tiktok.com/doc/content-posting-api-get-started · https://developers.tiktok.com/doc/content-posting-api-media-transfer-guide
- TikTok Login Kit (web): https://developers.tiktok.com/doc/login-kit-web
