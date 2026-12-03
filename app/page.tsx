"use client";

import { useEffect, useState } from "react";
import { makeSlideshow, canMakeVideo, cropToAspect, type Aspect } from "@/lib/slideshow";
import { chatPrompt, parsePastedCaptions } from "@/lib/captions";

type MediaType = "image" | "video";
type Platform = "instagram" | "facebook" | "tiktok" | "youtube";
type Caption = { platform: Platform; title: string; caption: string; hashtags: string[] };
type Config = {
  directPosting: { facebook: boolean; instagram: boolean };
  imageProvider: "cloudflare" | null;
  captions: "gemini" | "claude" | null;
  videoEngine: "ready" | "loading" | "error" | null;
};
type Scene = {
  prompt: string; // how the image was generated ("" for your own photos)
  action: string; // what should happen when the scene is animated
  blob?: Blob;
  url?: string;
  clip?: Blob; // animated live-action clip, when made
  clipUrl?: string;
  status: string;
};
type Motion = "zoom" | "ai";

const LABEL: Record<Platform, string> = { instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok", youtube: "YouTube" };
const UPLOAD_PAGE: Record<Platform, string> = {
  instagram: "https://www.instagram.com/",
  facebook: "https://www.facebook.com/",
  tiktok: "https://www.tiktok.com/tiktokstudio/upload",
  youtube: "https://studio.youtube.com/",
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fullText = (c: Caption) =>
  [c.caption, c.hashtags.map((h) => `#${h.replace(/^#/, "")}`).join(" ")].filter(Boolean).join("\n\n");

/** Generate one image, waiting and retrying while the free service is rate-limited. */
async function fetchImage(prompt: string, aspect: Aspect, onWait: (s: number) => void): Promise<Blob> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await fetch("/api/image", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt, aspect, seed: Math.floor(Math.random() * 1e9) }),
    });
    if (res.ok) return res.blob();
    const json = await res.json().catch(() => ({}));
    if (res.status === 429 && json.retryAfter) {
      for (let s = json.retryAfter; s > 0; s--) {
        onWait(s);
        await sleep(1000);
      }
      continue;
    }
    throw new Error(json.error || `Image generation failed (${res.status})`);
  }
  throw new Error("The image service stayed busy. Please try again in a few minutes.");
}

export default function Home() {
  const [config, setConfig] = useState<Config | null>(null);
  const [error, setError] = useState("");

  // Step 1
  const [mediaType, setMediaType] = useState<MediaType>("video");
  const [aspect, setAspect] = useState<Aspect>("9:16");
  const [prompt, setPrompt] = useState("");
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [overlay, setOverlay] = useState("");
  const [secondsPerScene, setSecondsPerScene] = useState(3);
  const [motion, setMotion] = useState<Motion>("zoom");
  const [busy, setBusy] = useState("");
  const [media, setMedia] = useState<{ blob: Blob; url: string; type: MediaType } | null>(null);

  // Step 2
  const [topic, setTopic] = useState("");
  const [tone, setTone] = useState("friendly and upbeat");
  const [platforms, setPlatforms] = useState<Platform[]>(["instagram", "facebook", "tiktok", "youtube"]);
  const [captions, setCaptions] = useState<Caption[]>([]);
  const [captionBusy, setCaptionBusy] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasted, setPasted] = useState("");
  const [promptCopied, setPromptCopied] = useState(false);

  // Step 3
  const [postStatus, setPostStatus] = useState<Partial<Record<Platform, string>>>({});

  useEffect(() => {
    fetch("/api/config").then((r) => r.json()).then(setConfig).catch(() => {});
  }, []);

  // While the AI video engine is starting up in Colab, check again every 15 seconds.
  useEffect(() => {
    if (config?.videoEngine !== "loading") return;
    const timer = setTimeout(() => {
      fetch("/api/config").then((r) => r.json()).then(setConfig).catch(() => {});
    }, 15000);
    return () => clearTimeout(timer);
  }, [config]);

  function setFinalMedia(blob: Blob, type: MediaType) {
    if (media) URL.revokeObjectURL(media.url);
    setMedia({ blob, url: URL.createObjectURL(blob), type });
    setPostStatus({});
  }

  function updateScene(i: number, patch: Partial<Scene>) {
    setScenes((ss) => ss.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  }

  // ---- Image mode ----
  async function generateSingleImage() {
    setError("");
    setBusy("Generating image…");
    try {
      const raw = await fetchImage(prompt, aspect, (s) => setBusy(`Image service is busy, retrying in ${s}s…`));
      const blob = await cropToAspect(raw, aspect);
      setFinalMedia(blob, "image");
      if (!topic) setTopic(prompt);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  // ---- Video mode ----
  async function generateScenes() {
    setError("");
    const prompts = prompt.split("\n").map((p) => p.trim()).filter(Boolean).slice(0, 6);
    const fresh: Scene[] = prompts.map((p) => ({ prompt: p, action: p, status: "Waiting…" }));
    // Keep any uploaded photos already in the list
    const uploaded = scenes.filter((s) => s.blob && !s.prompt);
    const all = [...uploaded, ...fresh];
    setScenes(all);
    if (!topic) setTopic(prompts.join(". "));
    await renderSceneImages(all, uploaded.length);
  }

  async function renderSceneImages(list: Scene[], from: number, only?: number) {
    setBusy("Generating scenes…");
    try {
      for (let i = from; i < list.length; i++) {
        if (only !== undefined && i !== only) continue;
        updateScene(i, { status: "Generating…" });
        const blob = await fetchImage(list[i].prompt, aspect, (s) =>
          updateScene(i, { status: `Busy, retrying in ${s}s…` }),
        );
        updateScene(i, { blob, url: URL.createObjectURL(blob), clip: undefined, clipUrl: undefined, status: "" });
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  function addPhotos(files: FileList | null) {
    if (!files) return;
    const added = Array.from(files)
      .filter((f) => f.type.startsWith("image/"))
      .map((f): Scene => ({ prompt: "", action: "", blob: f, url: URL.createObjectURL(f), status: "" }));
    if (mediaType === "image" && added[0]) {
      setFinalMedia(added[0].blob!, "image");
      return;
    }
    setScenes((ss) => [...ss, ...added].slice(0, 10));
  }

  function moveScene(i: number, d: -1 | 1) {
    setScenes((ss) => {
      const j = i + d;
      if (j < 0 || j >= ss.length) return ss;
      const copy = [...ss];
      [copy[i], copy[j]] = [copy[j], copy[i]];
      return copy;
    });
  }

  /** Animate one scene into a live-action clip on the free Colab GPU, showing progress on its thumbnail. */
  async function animateScene(i: number, scene: Scene): Promise<Blob> {
    const form = new FormData();
    form.append("image", scene.blob!);
    form.append("prompt", scene.action.trim());
    form.append("aspect", aspect);
    form.append("seconds", String(secondsPerScene));
    updateScene(i, { status: "Starting…" });
    const start = await fetch("/api/animate", { method: "POST", body: form });
    const started = await start.json();
    if (!start.ok) throw new Error(started.error);
    const t0 = Date.now();
    for (;;) {
      await sleep(3000);
      const res = await fetch(`/api/animate/${started.id}`);
      const job = await res.json();
      if (!res.ok || job.status === "error") throw new Error(`Scene ${i + 1}: ${job.error || "animation failed"}`);
      const elapsed = Math.round((Date.now() - t0) / 1000);
      const clock = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}`;
      if (job.status === "queued") updateScene(i, { status: `Waiting for GPU${job.ahead ? ` (${job.ahead} ahead)` : ""}… ${clock}` });
      if (job.status === "running") updateScene(i, { status: `Animating ${Math.round((job.step / job.steps) * 100)}%… ${clock}` });
      if (job.status === "done") {
        const clip = await (await fetch(`/api/animate/${started.id}?video=1`)).blob();
        updateScene(i, { clip, clipUrl: URL.createObjectURL(clip), status: "" });
        return clip;
      }
    }
  }

  async function buildVideo() {
    setError("");
    const list = scenes.filter((s) => s.blob);
    if (motion === "ai") {
      const missing = list.findIndex((s) => !s.clip && !s.action.trim());
      if (missing >= 0) {
        setError(`Describe what happens in scene ${scenes.indexOf(list[missing]) + 1} so it can be animated.`);
        return;
      }
    }
    try {
      if (motion === "ai") {
        for (const s of list) {
          if (s.clip) continue;
          const i = scenes.indexOf(s);
          setBusy(`Animating scene ${i + 1} of ${scenes.length}…`);
          s.clip = await animateScene(i, s);
        }
      }
      setBusy("Making video… 0%");
      const blob = await makeSlideshow({
        scenes: list.map((s) => ({ image: s.blob!, clip: motion === "ai" ? s.clip : undefined })),
        aspect,
        secondsPerScene,
        text: overlay,
        onProgress: (p) => setBusy(`Making video… ${Math.round(p * 100)}%`),
      });
      setFinalMedia(blob, "video");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  // ---- Captions ----
  async function writeCaptions() {
    setError("");
    setCaptionBusy(true);
    try {
      const res = await fetch("/api/caption", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topic, tone, platforms, mediaType: media?.type ?? mediaType, mediaPrompt: prompt }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setCaptions(json.captions);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setCaptionBusy(false);
    }
  }

  async function copyClaudePrompt() {
    setError("");
    const text = chatPrompt({ topic, tone, platforms, mediaType: media?.type ?? mediaType, mediaPrompt: prompt });
    try {
      await navigator.clipboard.writeText(text);
      setPromptCopied(true);
    } catch {
      setError("Couldn't copy automatically. Your browser blocked the clipboard.");
    }
    setPasteOpen(true);
  }

  function usePastedCaptions() {
    setError("");
    try {
      setCaptions(parsePastedCaptions(pasted).filter((c) => platforms.includes(c.platform)));
      setPasted("");
      setPasteOpen(false);
      setPromptCopied(false);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function updateCaption(i: number, patch: Partial<Caption>) {
    setCaptions((cs) => cs.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  }

  // ---- Publishing ----
  const fileName = () => `social-studio-${Date.now()}.${media?.type === "video" ? "mp4" : "jpg"}`;
  const asFile = () => new File([media!.blob], fileName(), { type: media!.blob.type || (media!.type === "video" ? "video/mp4" : "image/jpeg") });

  function isDirect(p: Platform) {
    return (p === "facebook" || p === "instagram") && Boolean(config?.directPosting[p]);
  }

  async function postDirect(c: Caption) {
    if (!media) return;
    if (!confirm(`Post this ${media.type} to ${LABEL[c.platform]} now?`)) return;
    setPostStatus((s) => ({ ...s, [c.platform]: "Posting… (videos can take a minute)" }));
    const form = new FormData();
    form.append("file", asFile());
    form.append("isVideo", String(media.type === "video"));
    form.append("platform", c.platform);
    form.append("text", fullText(c));
    try {
      const res = await fetch("/api/post", { method: "POST", body: form });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setPostStatus((s) => ({ ...s, [c.platform]: "✅ Posted" }));
    } catch (e) {
      setPostStatus((s) => ({ ...s, [c.platform]: `❌ ${(e as Error).message}` }));
    }
  }

  async function copyCaption(c: Caption) {
    const text = c.platform === "youtube" && c.title ? `${c.title}\n\n${fullText(c)}` : fullText(c);
    await navigator.clipboard.writeText(text);
    setPostStatus((s) => ({ ...s, [c.platform]: "Caption copied. Paste it when you post." }));
  }

  async function shareTo(c: Caption) {
    await copyCaption(c).catch(() => {});
    const file = asFile();
    try {
      await navigator.share({ files: [file], text: fullText(c), title: c.title || undefined });
      setPostStatus((s) => ({ ...s, [c.platform]: `Pick ${LABEL[c.platform]} from the share menu, then paste the caption.` }));
    } catch {
      /* user closed the share sheet */
    }
  }

  function download() {
    const a = document.createElement("a");
    a.href = media!.url;
    a.download = fileName();
    a.click();
  }

  const canShareFiles =
    typeof navigator !== "undefined" && !!media && !!navigator.canShare && navigator.canShare({ files: [asFile()] });

  const readyScenes = scenes.filter((s) => s.blob).length;
  const working = busy !== "";

  return (
    <main>
      <header>
        <h1>Social Studio</h1>
        <p className="muted">Make free AI images and videos, get captions for each platform, and share them everywhere.</p>
      </header>

      {error && <div className="error" role="alert">{error}</div>}

      <section className="card">
        <h2><span className="step">1</span> Create your media</h2>
        <div className="seg">
          {(["video", "image"] as const).map((t) => (
            <button key={t} className={mediaType === t ? "on" : ""} onClick={() => setMediaType(t)} disabled={working}>
              {t === "image" ? "Image" : "Video"}
            </button>
          ))}
        </div>

        <label>
          Shape
          <select value={aspect} onChange={(e) => setAspect(e.target.value as Aspect)} disabled={working}>
            <option value="9:16">Vertical 9:16 (Reels, TikTok, Shorts)</option>
            <option value="1:1">Square 1:1 (feed posts)</option>
            <option value="16:9">Wide 16:9 (YouTube, Facebook)</option>
          </select>
        </label>

        {config && !config.imageProvider && (
          <p className="warn small">
            AI images need free Cloudflare keys (see the README). Until then, you can still use your own photos.
          </p>
        )}

        {mediaType === "image" ? (
          <>
            <label>
              Describe the image
              <textarea rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)}
                placeholder="A cozy coffee shop at sunrise, steam rising from a latte, warm cinematic light" />
            </label>
            <button className="primary" onClick={generateSingleImage} disabled={working || !prompt.trim() || !config?.imageProvider}>
              {busy || (media?.type === "image" ? "Generate another" : "Generate image")}
            </button>
            <label className="upload">or use your own photo
              <input type="file" accept="image/*" onChange={(e) => addPhotos(e.target.files)} />
            </label>
          </>
        ) : (
          <>
            <label>
              Scenes, one per line (up to 6)
              <textarea rows={4} value={prompt} onChange={(e) => setPrompt(e.target.value)}
                placeholder={"Barista pouring latte art, close up\nSunlight through a café window\nFriends laughing over coffee"} />
            </label>
            <button className="primary" onClick={generateScenes} disabled={working || !prompt.trim() || !config?.imageProvider}>
              {scenes.some((s) => s.prompt) ? "Generate new scenes" : "Generate scenes"}
            </button>
            <label className="upload">and/or add your own photos
              <input type="file" accept="image/*" multiple onChange={(e) => addPhotos(e.target.files)} />
            </label>

            {scenes.length > 0 && (
              <div className="scenes">
                {scenes.map((s, i) => (
                  <figure key={i} className={`scene r${aspect.replace(":", "x")}`}>
                    {s.status && s.url ? (
                      <div className="ph busy" style={{ backgroundImage: `url(${s.url})` }}><span>{s.status}</span></div>
                    ) : motion === "ai" && s.clipUrl ? (
                      <video src={s.clipUrl} autoPlay muted loop playsInline />
                    ) : s.url ? (
                      <img src={s.url} alt={s.prompt || "Your photo"} />
                    ) : (
                      <div className="ph">{s.status}</div>
                    )}
                    {motion === "ai" && s.url && (
                      <textarea
                        className="action"
                        rows={2}
                        value={s.action}
                        disabled={working}
                        placeholder="What happens? e.g. she smiles"
                        onChange={(e) => updateScene(i, { action: e.target.value, clip: undefined, clipUrl: undefined })}
                      />
                    )}
                    <figcaption>
                      <span>{i + 1}</span>
                      <button onClick={() => moveScene(i, -1)} disabled={working || i === 0} aria-label="Move earlier">←</button>
                      <button onClick={() => moveScene(i, 1)} disabled={working || i === scenes.length - 1} aria-label="Move later">→</button>
                      {s.prompt && (
                        <button onClick={() => renderSceneImages(scenes, i, i)} disabled={working} aria-label="Regenerate">↻</button>
                      )}
                      <button onClick={() => setScenes((ss) => ss.filter((_, j) => j !== i))} disabled={working} aria-label="Remove">✕</button>
                    </figcaption>
                  </figure>
                ))}
              </div>
            )}

            {readyScenes > 0 && (
              <>
                <label>
                  On-screen text (optional)
                  <input value={overlay} onChange={(e) => setOverlay(e.target.value)} placeholder="New fall menu, this Friday ☕" />
                </label>
                {config?.videoEngine && (
                  <fieldset>
                    <legend>Motion</legend>
                    <label className="check">
                      <input type="radio" name="motion" checked={motion === "zoom"} onChange={() => setMotion("zoom")} disabled={working} />
                      Zoom &amp; pan (instant)
                    </label>
                    <label className="check">
                      <input type="radio" name="motion" checked={motion === "ai"} onChange={() => setMotion("ai")} disabled={working} />
                      AI live action (free, a few minutes per scene)
                    </label>
                    {motion === "ai" && config.videoEngine === "loading" && (
                      <p className="muted small">The AI video engine is still starting up in Colab. You can start anyway; scenes wait in line.</p>
                    )}
                    {motion === "ai" && config.videoEngine === "error" && (
                      <p className="warn small">The AI video engine isn’t running. Check the video engine cell in the Colab notebook.</p>
                    )}
                    {motion === "ai" && (
                      <p className="muted small">Each scene becomes a short moving clip. Describe what happens under each scene, then make the video. Changing a description redoes only that scene.</p>
                    )}
                  </fieldset>
                )}
                <label>
                  Seconds per scene
                  <select value={secondsPerScene} onChange={(e) => {
                    setSecondsPerScene(Number(e.target.value));
                    setScenes((ss) => ss.map((sc) => ({ ...sc, clip: undefined, clipUrl: undefined })));
                  }}>
                    {[2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} seconds</option>)}
                  </select>
                </label>
                {canMakeVideo() ? (
                  <button className="primary" onClick={buildVideo} disabled={working}>
                    {busy || (motion === "ai" ? "Animate scenes & make video" : `Make ${readyScenes * secondsPerScene}-second video`)}
                  </button>
                ) : (
                  <p className="warn">This browser can’t create videos. Please use the latest Chrome, Edge or Safari.</p>
                )}
              </>
            )}
          </>
        )}

        {media && media.type === mediaType && (
          <div className="preview">
            {media.type === "video" ? <video src={media.url} controls playsInline loop /> : <img src={media.url} alt={prompt} />}
            <button className="link" onClick={download}>Download {media.type}</button>
          </div>
        )}
      </section>

      <section className={`card ${media ? "" : "dim"}`}>
        <h2><span className="step">2</span> Write captions</h2>
        <label>
          What is the post about?
          <textarea rows={2} value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Our new fall latte launches Friday" />
        </label>
        <label>
          Tone
          <input value={tone} onChange={(e) => setTone(e.target.value)} />
        </label>
        <fieldset>
          <legend>Platforms</legend>
          {(Object.keys(LABEL) as Platform[]).map((p) => (
            <label key={p} className="check">
              <input type="checkbox" checked={platforms.includes(p)}
                onChange={() => setPlatforms((ps) => (ps.includes(p) ? ps.filter((x) => x !== p) : [...ps, p]))} />
              {LABEL[p]}
            </label>
          ))}
        </fieldset>
        {config?.captions && (
          <button className="primary" onClick={writeCaptions} disabled={captionBusy || !topic.trim() || !platforms.length}>
            {captionBusy
              ? "Writing…"
              : `${captions.length ? "Rewrite" : "Write"} captions with ${config.captions === "gemini" ? "Gemini (free)" : "Claude"}`}
          </button>
        )}
        <div className="actions">
          <button onClick={copyClaudePrompt} disabled={!topic.trim() || !platforms.length}>
            {config?.captions ? "Or copy prompt for Claude chat" : "Copy prompt for Claude chat"}
          </button>
        </div>
        {config && !config.captions && (
          <p className="muted small">
            No caption service is set up, so you can use your Claude subscription: copy the prompt, paste it into a Claude
            chat, then paste Claude’s reply back here. Add a free GEMINI_API_KEY to write captions with one click.
          </p>
        )}
        {pasteOpen && (
          <div className="pastebox">
            <p className="small">
              {promptCopied ? "✅ Prompt copied. " : ""}
              <a href="https://claude.ai/new" target="_blank" rel="noreferrer">Open Claude ↗</a>, paste the prompt, send it, then
              copy Claude’s whole reply and paste it below.
            </p>
            <label>
              Claude’s reply
              <textarea rows={5} value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder="Paste Claude’s reply here" />
            </label>
            <div className="actions">
              <button className="primary" onClick={usePastedCaptions} disabled={!pasted.trim()}>Use these captions</button>
              <button onClick={() => setPasteOpen(false)}>Cancel</button>
            </div>
          </div>
        )}
      </section>

      <section className={`card ${media && captions.length ? "" : "dim"}`}>
        <h2><span className="step">3</span> Publish</h2>
        {captions.length === 0 && <p className="muted">Your captions will appear here, ready to post.</p>}
        {captions.map((c, i) => {
          const needsVideo = (c.platform === "tiktok" || c.platform === "youtube") && media?.type !== "video";
          return (
            <div key={c.platform} className="caption">
              <h3>{LABEL[c.platform]}</h3>
              {c.platform === "youtube" && (
                <label>Title<input value={c.title} onChange={(e) => updateCaption(i, { title: e.target.value })} /></label>
              )}
              <label>Caption
                <textarea rows={4} value={c.caption} onChange={(e) => updateCaption(i, { caption: e.target.value })} />
              </label>
              <label>Hashtags
                <input value={c.hashtags.map((h) => `#${h}`).join(" ")}
                  onChange={(e) => updateCaption(i, { hashtags: e.target.value.split(/\s+/).map((h) => h.replace(/^#/, "")).filter(Boolean) })} />
              </label>

              {needsVideo ? (
                <p className="warn">{LABEL[c.platform]} only accepts videos. Make a video in step 1 first.</p>
              ) : !media ? null : isDirect(c.platform) ? (
                <div className="actions">
                  <button className="primary" onClick={() => postDirect(c)}>Post to {LABEL[c.platform]}</button>
                </div>
              ) : (
                <div className="actions">
                  {canShareFiles && (
                    <button className="primary" onClick={() => shareTo(c)}>Share to {LABEL[c.platform]}…</button>
                  )}
                  <button onClick={() => copyCaption(c)}>Copy caption</button>
                  <button onClick={download}>Download {media.type}</button>
                  <a className="button" href={UPLOAD_PAGE[c.platform]} target="_blank" rel="noreferrer">Open {LABEL[c.platform]} ↗</a>
                </div>
              )}
              {postStatus[c.platform] && <p className="status">{postStatus[c.platform]}</p>}
            </div>
          );
        })}
      </section>
    </main>
  );
}
