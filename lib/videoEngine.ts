/**
 * Talks to the free AI video engine (video_engine/engine.py), which runs on Colab's GPU next to the app.
 * Turned on by VIDEO_ENGINE_URL (the Colab notebook sets it automatically).
 */
export type Aspect = "1:1" | "9:16" | "16:9";

const url = () => process.env.VIDEO_ENGINE_URL?.replace(/\/$/, "");

// Sizes the model handles well on a 16 GB GPU (multiples of 32). The app crops/fits them into the final video.
const SIZE: Record<Aspect, [number, number]> = { "9:16": [480, 832], "1:1": [640, 640], "16:9": [832, 480] };

export async function videoEngineStatus(): Promise<"ready" | "loading" | "error" | null> {
  if (!url()) return null;
  try {
    const res = await fetch(`${url()}/health`, { signal: AbortSignal.timeout(2000), cache: "no-store" });
    const json = await res.json();
    return json.ready ? "ready" : json.error ? "error" : "loading";
  } catch {
    return "error";
  }
}

export async function startAnimation(opts: { image: Blob; prompt: string; aspect: Aspect; seconds: number }) {
  if (!url()) throw new Error("AI video isn't set up. Run the app from the Colab notebook with a GPU to turn it on.");
  const [width, height] = SIZE[opts.aspect];
  // The model makes 8k+1 frames at 24 fps; keep clips between ~1 and 5 seconds.
  const k = Math.min(15, Math.max(3, Math.round((opts.seconds * 24) / 8)));
  const res = await fetch(`${url()}/jobs`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      prompt: opts.prompt,
      image: Buffer.from(await opts.image.arrayBuffer()).toString("base64"),
      width,
      height,
      num_frames: k * 8 + 1,
      seed: Math.floor(Math.random() * 1e9),
    }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `Video engine returned ${res.status}`);
  return json.id as string;
}

export async function animationStatus(id: string) {
  const res = await fetch(`${url()}/jobs/${encodeURIComponent(id)}`, { cache: "no-store" });
  if (!res.ok) throw new Error("That animation job was not found. The video engine may have restarted.");
  return res.json() as Promise<{ status: string; step: number; steps: number; ahead: number; error: string | null }>;
}

export async function animationVideo(id: string) {
  const res = await fetch(`${url()}/jobs/${encodeURIComponent(id)}/video`, { cache: "no-store" });
  if (!res.ok) throw new Error("The clip isn't ready yet.");
  return res.arrayBuffer();
}
