# Social Studio

[![Open in Colab](https://colab.research.google.com/assets/colab-badge.svg)](https://colab.research.google.com/github/dannysr98/Social-Media/blob/main/colab.ipynb)

Make AI images and short videos for free, have Claude write captions for each platform, and share them to
Instagram, Facebook, TikTok and YouTube.

## What it costs

| Part | How | Cost |
|---|---|---|
| AI images | Cloudflare Workers AI (Flux Schnell). No watermark | **Free** (daily limits) |
| Videos | Built in your browser from AI images and/or your own photos: zoom/pan, crossfades, on-screen text. 1080p MP4 | **Free** |
| AI live-action video | Each scene animated into a moving clip by the open LTX-Video model on Colab's free GPU | **Free** (Colab only, a few minutes per scene) |
| Captions & hashtags | Google Gemini free tier, or **Copy prompt for Claude** (uses your Claude.ai subscription), or the Claude API | **Free** (Claude API optional: ≈ $0.0005 per post) |
| Facebook & Instagram | Posted directly through Meta's Graph API | **Free** |
| TikTok & YouTube | One tap: share sheet on your phone, or copy caption + download + open the site on a computer | **Free** |

TikTok and YouTube are not posted automatically. Their APIs keep posts from unapproved apps **private**
until the platform reviews the app, so sharing by hand is the free way to post publicly.

## Setup

1. Install [Node.js](https://nodejs.org) 20 or newer.
2. Copy `.env.example` to `.env.local` and fill in what you want. Everything is optional; with nothing set, the app still works using the free fallbacks.
3. Run:

   ```bash
   npm install
   npm run dev
   ```

   Open http://localhost:3000. Use Chrome, Edge or Safari for making videos.

### Captions
Pick whichever suits you. You can use more than one:

- **Gemini (free, one click):** go to aistudio.google.com/apikey, create a key, and paste it into `GEMINI_API_KEY`.
- **Your Claude subscription (free, a few extra clicks):** no setup needed. Click **Copy prompt for Claude chat**,
  paste it into a chat at claude.ai, then paste Claude's reply back into the app.
- **Claude API (about $0.0005 per post):** go to console.anthropic.com, add a little credit, create a key, and paste it
  into `ANTHROPIC_API_KEY`. This is billed separately from a Claude.ai subscription. If both API keys are set, Gemini is used
  unless you set `CAPTION_PROVIDER=claude`.

### Cloudflare (free AI images)
1. Sign up free at dash.cloudflare.com.
2. Open **AI → Workers AI → Use REST API**. Copy your **Account ID** and create an API token with Workers AI access.
3. Paste into `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`.

Without it, AI image generation is turned off, but you can still build videos and posts from your own photos.

### Facebook & Instagram direct posting: optional
Your Instagram account must be a **Professional (Business or Creator)** account connected to a **Facebook Page**.

1. Go to developers.facebook.com → **My Apps → Create App**. It can stay in Development mode, which is
   enough to post to accounts you manage.
2. Open **Tools → Graph API Explorer**, choose your app, and click **Get User Access Token** with these permissions:
   `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `instagram_basic`,
   `instagram_content_publish`, `business_management`.
3. Make the token long-lived: open **Tools → Access Token Debugger**, paste it, and click **Extend Access Token**.
4. Back in the Explorer, with the long-lived token, run `me/accounts`. Find your Page and copy its
   `id` → `META_PAGE_ID` and its `access_token` → `META_PAGE_TOKEN`.
5. Run `<your page id>?fields=instagram_business_account` and copy that id → `META_IG_USER_ID`.
6. Restart `npm run dev`. The Instagram and Facebook cards now show **Post to …** buttons.

Videos post to Instagram as Reels.

## Try it on Google Colab (no install)

Click the **Open in Colab** badge at the top, then **Runtime → Run all**. After 2–3 minutes the last cell prints
a private link to the app. Add keys under Colab's 🔑 **Secrets** (left sidebar) using the same names as `.env.example`.
Colab shuts down after about 90 minutes of inactivity, so use Google Cloud Run (below) for a permanent link.

**Free AI live-action video:** before running, choose **Runtime → Change runtime type → T4 GPU**. The notebook then
starts a video engine (open LTX-Video model) next to the app. In the app, pick **Motion → AI live action**, describe
what happens in each scene, and click **Animate scenes & make video**. Each scene takes a few minutes on the free GPU,
and quality is below paid services. This option exists only when the app runs in Colab with a GPU.

## Put it online with Google Cloud Run (free for personal use)

Cloud Run's free tier (2 million requests a month) is far more than one person needs. Google asks for a card to
turn on billing, but you won't be charged unless you go past the free limits.
Running it online also makes the phone **Share to TikTok/YouTube** button work everywhere, because it needs HTTPS.

1. Go to **console.cloud.google.com** and create a project. When asked, set up billing.
   To be safe, add a **budget alert** of $1 (Billing → Budgets & alerts) so you hear about any charge.
2. Open **Cloud Run** → **Deploy container** (or **Create service**) → choose
   **Continuously deploy from a repository** → **Set up with Cloud Build**.
3. Connect GitHub, pick **dannysr98/Social-Media**, branch `^main$`, and Build type **Dockerfile** (`/Dockerfile`).
4. Settings:
   - **Region:** `us-central1`, `us-east1` or `us-west1` (free-tier regions)
   - **Authentication:** *Allow unauthenticated access*. The app's own password protects it (next step).
   - **Billing:** *Request-based*. **Minimum instances:** `0`.
   - Under **Container(s)**: port `8080`, memory `1 GiB`, request timeout `900` seconds
     (Instagram can take a few minutes to process a video).
5. Under **Variables & Secrets**, add your settings from `.env.local`, **including `APP_PASSWORD`**
   (pick a strong one). Without it, anyone with the link could post to your accounts.
6. Click **Create**. After a few minutes you get a link like `https://social-media-xxxx.run.app`.
   Open it, enter any username plus your password, and bookmark it on your phone.

Every push to `main` on GitHub redeploys the app automatically.

## Using it

1. **Create:** choose **Video** or **Image**. For video, write one scene per line (and/or add your own photos),
   reorder or redo scenes, add on-screen text, then **Make video**.
2. **Captions:** describe the post and tone. Claude writes a version for each platform, and you can edit them.
3. **Publish:** Facebook and Instagram post directly if set up. For the rest:
   - **On your phone:** tap **Share to TikTok…**, pick the app, and paste the caption (already copied).
   - **On a computer:** click **Copy caption**, **Download video**, then **Open TikTok/YouTube** and upload.

## Code map
- `app/page.tsx`: the interface
- `lib/slideshow.ts`: free in-browser video maker (WebCodecs + mp4-muxer)
- `lib/images.ts`: free image generation (Cloudflare)
- `lib/captions.ts`: caption prompt, format and paste-back reader
- `lib/gemini.ts`, `lib/claude.ts`: caption writing
- `lib/meta.ts`: Facebook & Instagram posting
- `app/api/*`: server routes that keep your keys out of the browser
- `middleware.ts`: password protection (`APP_PASSWORD`)
- `Dockerfile`: container used by Google Cloud Run
- `colab.ipynb`: run the app on Google Colab
- `video_engine/engine.py`: free AI video engine (LTX-Video) for Colab's GPU
- `lib/videoEngine.ts`: connects the app to the video engine

## No watermarks
Nothing the app makes carries a watermark or logo. Cloudflare's images come back clean, and videos are rendered
fresh in your browser. Captions never mention how the content was made.

Instagram, Facebook, TikTok and YouTube ask you to label **realistic** AI-generated images and video (for example,
lifelike people or events that didn't happen). Stylized, illustrative or obviously artistic content generally
doesn't need a label. Check each platform's current rules. Skipping a required label can get a post removed.

## Safety
Set `APP_PASSWORD` whenever the app is reachable from the internet. Your browser then asks for it before showing
anything (any username works). Leave it blank only when running on your own computer.
