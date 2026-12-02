/**
 * Free AI image generation.
 *
 * 1. Cloudflare Workers AI (Flux Schnell) when CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are set.
 *    The free plan includes a daily allowance that covers many images per day.
 * 2. Otherwise Pollinations' free, no-signup API: smaller images, a small logo, and one image every ~45 seconds.
 */

export type Aspect = "1:1" | "9:16" | "16:9";

export class RateLimitError extends Error {
  constructor(public retryAfterSeconds: number) {
    super(`The free image service is busy. Trying again in ${retryAfterSeconds}s.`);
  }
}

export function imageProvider(): "cloudflare" | "pollinations" {
  return process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN ? "cloudflare" : "pollinations";
}

export async function generateImage(prompt: string, aspect: Aspect, seed: number) {
  return imageProvider() === "cloudflare" ? cloudflare(prompt, seed) : pollinations(prompt, aspect, seed);
}

async function cloudflare(prompt: string, seed: number) {
  const model = process.env.CLOUDFLARE_IMAGE_MODEL || "@cf/black-forest-labs/flux-1-schnell";
  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/ai/run/${model}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ prompt, steps: 8, seed }),
    },
  );
  if (res.status === 429) throw new RateLimitError(30);
  const json = await res.json().catch(() => null);
  const b64: string | undefined = json?.result?.image;
  if (!res.ok || !b64) {
    const msg = json?.errors?.[0]?.message || `Cloudflare returned ${res.status}`;
    throw new Error(`Image generation failed: ${msg}`);
  }
  return { bytes: Buffer.from(b64, "base64"), contentType: "image/jpeg" };
}

// Pollinations' free tier allows up to 768x768 pixels of area; the shape is kept.
const POLLINATIONS_SIZE: Record<Aspect, [number, number]> = {
  "1:1": [768, 768],
  "9:16": [576, 1024],
  "16:9": [1024, 576],
};

async function pollinations(prompt: string, aspect: Aspect, seed: number) {
  const [width, height] = POLLINATIONS_SIZE[aspect];
  const url =
    `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}` +
    `?width=${width}&height=${height}&seed=${seed}`;
  const res = await fetch(url);
  if (res.status === 402 || res.status === 429) {
    throw new RateLimitError(Number(res.headers.get("retry-after")) || 45);
  }
  const contentType = res.headers.get("content-type") || "";
  if (!res.ok || !contentType.startsWith("image/")) {
    throw new Error(`Image generation failed (Pollinations returned ${res.status}). Try a different prompt.`);
  }
  return { bytes: Buffer.from(await res.arrayBuffer()), contentType };
}
