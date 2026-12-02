import { fal } from "@fal-ai/client";

fal.config({ credentials: process.env.FAL_KEY });

export type MediaType = "image" | "video";
export type AspectRatio = "1:1" | "9:16" | "16:9";

export function modelFor(type: MediaType): string {
  return type === "image"
    ? process.env.FAL_IMAGE_MODEL || "fal-ai/flux/dev"
    : process.env.FAL_VIDEO_MODEL || "fal-ai/kling-video/v2.1/standard/text-to-video";
}

// Image models (Flux) take a named size; video models (Kling, Veo...) take an aspect ratio.
const IMAGE_SIZE: Record<AspectRatio, string> = {
  "1:1": "square_hd",
  "9:16": "portrait_16_9",
  "16:9": "landscape_16_9",
};

/** Queue a generation job. Returns an ID to poll, because video can take a few minutes. */
export async function startGeneration(type: MediaType, prompt: string, aspect: AspectRatio) {
  const model = modelFor(type);
  const input =
    type === "image"
      ? { prompt, image_size: IMAGE_SIZE[aspect], num_images: 1 }
      : { prompt, aspect_ratio: aspect, duration: "5" };
  const { request_id } = await fal.queue.submit(model, { input });
  return { requestId: request_id, model };
}

/** Check a queued job. Returns the media URL once it's done. */
export async function checkGeneration(model: string, requestId: string) {
  const status = await fal.queue.status(model, { requestId });
  if (status.status !== "COMPLETED") {
    return { done: false as const, status: status.status };
  }
  const result = await fal.queue.result(model, { requestId });
  const data = result.data as { images?: { url: string }[]; video?: { url: string } };
  const url = data.video?.url ?? data.images?.[0]?.url;
  if (!url) throw new Error("Generation finished but returned no media.");
  return { done: true as const, url };
}
