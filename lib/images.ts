/**
 * Free AI image generation with Cloudflare Workers AI (Flux Schnell).
 * Needs CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN; the free plan includes a daily allowance.
 * Images come back clean: no visible watermark or logo is added.
 */

export type Aspect = "1:1" | "9:16" | "16:9";

export class RateLimitError extends Error {
  constructor(public retryAfterSeconds: number) {
    super(`The image service is busy. Trying again in ${retryAfterSeconds}s.`);
  }
}

export function imageProvider(): "cloudflare" | null {
  return process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN ? "cloudflare" : null;
}

// Flux Schnell on Cloudflare makes square images; the video maker and Instagram crop them to shape.
export async function generateImage(prompt: string, _aspect: Aspect, seed: number) {
  if (!imageProvider()) {
    throw new Error("AI images aren't set up yet. Add your free Cloudflare keys (see the README), or use your own photos.");
  }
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
