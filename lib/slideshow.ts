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

/** Draw an image or video frame so it covers the frame, zoomed and panned for a slow "Ken Burns" movement. */
function drawCover(
  ctx: CanvasRenderingContext2D,
  src: CanvasImageSource,
  srcW: number,
  srcH: number,
  w: number,
  h: number,
  zoom = 1,
  panX = 0,
  panY = 0,
) {
  const scale = Math.max(w / srcW, h / srcH) * zoom;
  const dw = srcW * scale;
  const dh = srcH * scale;
  const x = (w - dw) / 2 + (panX * (dw - w)) / 2;
  const y = (h - dh) / 2 + (panY * (dh - h)) / 2;
  ctx.drawImage(src, x, y, dw, dh);
}

type Source =
  | { kind: "image"; bmp: ImageBitmap; duration: number }
  | { kind: "clip"; video: HTMLVideoElement; duration: number };

async function loadClip(blob: Blob): Promise<HTMLVideoElement> {
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = URL.createObjectURL(blob);
  await new Promise<void>((resolve, reject) => {
    video.onloadeddata = () => resolve();
    video.onerror = () => reject(new Error("One of the animated clips couldn't be read."));
  });
  return video;
}

async function seek(video: HTMLVideoElement, t: number) {
  const target = Math.max(0, Math.min(t, video.duration - 0.05));
  if (Math.abs(video.currentTime - target) < 0.001) return;
  await new Promise<void>((resolve) => {
    video.addEventListener("seeked", () => resolve(), { once: true });
    video.currentTime = target;
  });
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

export type Scene = { image: Blob; clip?: Blob };

/**
 * Turn scenes into an MP4: still images get a slow zoom/pan, animated clips play as they are.
 * Scenes crossfade into each other, with optional on-screen text over the whole video.
 */
export async function makeSlideshow(opts: {
  scenes: Scene[];
  aspect: Aspect;
  secondsPerScene: number;
  text?: string;
  onProgress?: (fraction: number) => void;
}): Promise<Blob> {
  if (!opts.scenes.length) throw new Error("Add at least one scene first.");
  const config = await pickEncoderConfig(opts.aspect);
  const { width: w, height: h } = config;

  const sources: Source[] = await Promise.all(
    opts.scenes.map(async (s): Promise<Source> => {
      if (s.clip) {
        const video = await loadClip(s.clip);
        return { kind: "clip", video, duration: Math.max(video.duration, FADE * 2) };
      }
      return { kind: "image", bmp: await createImageBitmap(s.image), duration: opts.secondsPerScene };
    }),
  );

  // Scenes overlap by FADE seconds so each one dissolves into the next.
  const starts: number[] = [];
  let t0 = 0;
  for (const src of sources) {
    starts.push(t0);
    t0 += src.duration - FADE;
  }
  const total = t0 + FADE;
  const frames = Math.round(total * FPS);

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

  const drawScene = async (i: number, local: number) => {
    const src = sources[i];
    if (src.kind === "clip") {
      await seek(src.video, local);
      drawCover(ctx, src.video, src.video.videoWidth, src.video.videoHeight, w, h);
      return;
    }
    const t = local / src.duration;
    const zoomIn = i % 2 === 0;
    const zoom = zoomIn ? 1 + 0.12 * t : 1.12 - 0.12 * t;
    const dir = i % 4 < 2 ? 1 : -1;
    drawCover(ctx, src.bmp, src.bmp.width, src.bmp.height, w, h, zoom, dir * (t - 0.5) * 0.6, (t - 0.5) * 0.3);
  };

  for (let f = 0; f < frames; f++) {
    if (encodeError) throw encodeError;
    const sec = f / FPS;

    ctx.globalAlpha = 1;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < sources.length; i++) {
      const local = sec - starts[i];
      if (local < 0 || local >= sources[i].duration) continue;
      ctx.globalAlpha = i === 0 ? 1 : Math.min(1, local / FADE);
      await drawScene(i, local);
    }
    ctx.globalAlpha = 1;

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
  for (const src of sources) {
    if (src.kind === "image") src.bmp.close();
    else URL.revokeObjectURL(src.video.src);
  }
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
