# Social Studio

Create AI images and videos, have Claude write captions and hashtags for each platform, and post to
Instagram, Facebook, TikTok and YouTube from one page.

| Part | Service | What it does |
|---|---|---|
| Captions & hashtags | [Claude API](https://console.anthropic.com) | Writes a post for each platform in your chosen tone |
| Images & videos | [fal.ai](https://fal.ai) | Generates media from a text prompt (Flux for images, Kling for video by default) |
| Posting | [Ayrshare](https://www.ayrshare.com) | Publishes or schedules posts to all your connected accounts |

## Setup

1. Install [Node.js](https://nodejs.org) 20 or newer.
2. Get API keys:
   - **Anthropic**: console.anthropic.com → API Keys
   - **fal.ai**: fal.ai/dashboard/keys (add credits to your account)
   - **Ayrshare**: app.ayrshare.com. Link your Instagram, Facebook, TikTok and YouTube accounts on its
     Social Accounts page, then copy your API key. Instagram must be a Business or Creator account linked to a Facebook Page.
3. Copy `.env.example` to `.env.local` and fill in the keys.
4. Run it:

   ```bash
   npm install
   npm run dev
   ```

   Then open http://localhost:3000.

## How it works

1. **Create:** pick Image or Video, describe it, and choose a shape. Use vertical 9:16 for Reels, TikTok and Shorts.
2. **Captions:** describe the post and its tone, and Claude writes a caption for each platform. You can edit any of them.
3. **Publish:** post now or pick a date and time to schedule. The app asks you to confirm before anything goes out.

TikTok and YouTube accept only video. Instagram and Facebook take images or video.

## Changing the AI models

Set `FAL_IMAGE_MODEL` / `FAL_VIDEO_MODEL` in `.env.local` to any model ID from fal.ai/models
(for example a Veo or newer Kling model). If a model expects different inputs, adjust `startGeneration` in `lib/fal.ts`.

## Code map

- `app/page.tsx`: the whole interface
- `lib/claude.ts`: caption writing (Claude Opus 5.5, structured JSON output)
- `lib/fal.ts`: image and video generation (queued, polled until done)
- `lib/ayrshare.ts`: publishing and scheduling
- `app/api/*`: server routes that keep your API keys off the browser

## Deploying

Deploy to Vercel or any Node host. Set the same environment variables in its dashboard.
There's no login yet, so **don't put it on a public URL without adding authentication**,
because anyone who finds it could post to your accounts.
