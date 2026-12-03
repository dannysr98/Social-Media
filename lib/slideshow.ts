"use client";

import { Muxer, ArrayBufferTarget } from "mp4-muxer";

export type Aspect = "1:1" | "9:16" | "16:9";

const SIZES: Record<Aspect, { full: [number, number]; small: [number, number] }> = {
  "9:16": { full: [1080, 1920], small: [720, 1280] },
  "1:1": { full: [1080, 1080], small: [720, 720] },
  "16:9": { full: [1920, 1080], small: [1280, 720] },
};
const FPS = 30;
const FADE = 0.6; // seconds of crossfade between scenes

export function canMakeVideo() {
  return typeof window !== "undefined" && "VideoEncoder" in window;
}

async function pickEncoderConfig(aspect: Aspect): Promise<VideoEncoderConfig> {
  const candidates: VideoEncoderConfig[] = [
    { codec: "avc1.640028", width: SIZES[aspect].full[0], height: SIZES[aspect].full[1], bitrate: 8_000_000, framerate: FPS },
    { codec: "avc1.42001f", width: SIZES[aspect].small[0], height: SIZES[aspect].small[1], bitrate: 5_000_000, framerate: FPS },
  ];
  for (const config of candidates) {
    const { supported } = await VideoEncoder.isConfigSupported(config);
    if (supported) return config;
  }
  throw new Error("This browser can't create MP4 videos. Try the latest Chrome, Edge or Safari.");
}

/** Draw an image so it covers the frame, zoomed and panned for a slow "Ken Burns" movement. */
function drawCover(ctx: CanvasRenderingContext2D, img: ImageBitmap, w: number, h: number, zoom: number, panX: number, panY: number) {
  const scale = Math.max(w / img.width, h / img.height) * zoom;
  const dw = img.width * scale;
  const dh = img.height * scale;
  const x = (w - dw) / 2 + panX * (dw - w) / 2;
  const y = (h - dh) / 2 + panY * (dh - h) / 2;
  ctx.drawImage(img, x, y, dw, dh);
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number) {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && line) {
        lines.push(line);
        line = word;
      } else line = test;
    }
    if (line) lines.push(line);
  }
  return lines;
}

function drawCaption(ctx: CanvasRenderingContext2D, text: string, w: number, h: number, alpha: number) {
  const size = Math.round(Math.min(w, h) * 0.065);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `800 ${size}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const lines = wrapLines(ctx, text, w * 0.84);
  const lineH = size * 1.25;
  const top = h * 0.72 - ((lines.length - 1) * lineH) / 2;
  ctx.lineJoin = "round";
  ctx.lineWidth = size * 0.18;
  ctx.strokeStyle = "rgba(0,0,0,0.85)";
  ctx.fillStyle = "#ffffff";
  lines.forEach((l, i) => {
    ctx.strokeText(l, w / 2, top + i * lineH);
    ctx.fillText(l, w / 2, top + i * lineH);
  });
  ctx.restore();
}

/** Turn images into an MP4 slideshow with zoom/pan, crossfades and optional on-screen text. */
export async function makeSlideshow(opts: {
  images: Blob[];
  aspect: Aspect;
  secondsPerScene: number;
  text?: string;
  onProgress?: (fraction: number) => void;
}): Promise<Blob> {
  if (!opts.images.length) throw new Error("Add at least one scene first.");
  const config = await pickEncoderConfig(opts.aspect);
  const { width: w, height: h } = config;
  const bitmaps = await Promise.all(opts.images.map((b) => createImageBitmap(b)));

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: "avc", width: w, height: h, frameRate: FPS },
    fastStart: "in-memory",
  });
  let encodeError: Error | null = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => (encodeError = e),
  });
  encoder.configure(config);

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;

  const per = opts.secondsPerScene;
  const total = per * bitmaps.length;
  const frames = Math.round(total * FPS);

  const drawScene = (i: number, t: number) => {
    // t: 0..1 progress through scene i (extended slightly so motion continues during the fade)
    const zoomIn = i % 2 === 0;
    const zoom = zoomIn ? 1 + 0.12 * t : 1.12 - 0.12 * t;
    const dir = i % 4 < 2 ? 1 : -1;
    drawCover(ctx, bitmaps[i], w, h, zoom, dir * (t - 0.5) * 0.6, (t - 0.5) * 0.3);
  };

  for (let f = 0; f < frames; f++) {
    if (encodeError) throw encodeError;
    const sec = f / FPS;
    const i = Math.min(Math.floor(sec / per), bitmaps.length - 1);
    const local = sec - i * per;

    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1;
    drawScene(i, local / (per + FADE));

    // Crossfade into the next scene
    const fadeStart = per - FADE;
    if (i < bitmaps.length - 1 && local > fadeStart) {
      ctx.globalAlpha = (local - fadeStart) / FADE;
      drawScene(i + 1, (local - fadeStart) / (per + FADE));
      ctx.globalAlpha = 1;
    }

    if (opts.text?.trim()) drawCaption(ctx, opts.text.trim(), w, h, Math.min(1, sec / 0.5));

    const frame = new VideoFrame(canvas, { timestamp: Math.round((f * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
    encoder.encode(frame, { keyFrame: f % (FPS * 2) === 0 });
    frame.close();

    // Don't let the encoder queue grow without bound
    while (encoder.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 5));
    if (f % 10 === 0) opts.onProgress?.(f / frames);
  }

  await encoder.flush();
  encoder.close();
  muxer.finalize();
  bitmaps.forEach((b) => b.close());
  opts.onProgress?.(1);
  return new Blob([muxer.target.buffer], { type: "video/mp4" });
}

/** Crop an image to the chosen shape (center crop), returning a high-quality JPEG. */
export async function cropToAspect(image: Blob, aspect: Aspect): Promise<Blob> {
  const bmp = await createImageBitmap(image);
  const [rw, rh] = aspect.split(":").map(Number);
  const target = rw / rh;
  let w = bmp.width;
  let h = Math.round(w / target);
  if (h > bmp.height) {
    h = bmp.height;
    w = Math.round(h * target);
  }
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d")!.drawImage(bmp, (bmp.width - w) / 2, (bmp.height - h) / 2, w, h, 0, 0, w, h);
  bmp.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't prepare the image."))), "image/jpeg", 0.95),
  );
}
