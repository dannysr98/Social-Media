"use client";

import { useState } from "react";

type MediaType = "image" | "video";
type Platform = "instagram" | "facebook" | "tiktok" | "youtube";
type Caption = { platform: Platform; title: string; caption: string; hashtags: string[] };
type PostResult = { platform: Platform; ok: boolean; response: unknown };

const PLATFORM_LABELS: Record<Platform, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
  youtube: "YouTube",
};

async function api<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, body === undefined ? undefined : {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!res.ok || json.error) throw new Error(json.error || `Request failed (${res.status})`);
  return json as T;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function Home() {
  // Step 1: media
  const [mediaType, setMediaType] = useState<MediaType>("image");
  const [prompt, setPrompt] = useState("");
  const [aspect, setAspect] = useState<"1:1" | "9:16" | "16:9">("9:16");
  const [mediaUrl, setMediaUrl] = useState("");
  const [genStatus, setGenStatus] = useState("");

  // Step 2: captions
  const [topic, setTopic] = useState("");
  const [tone, setTone] = useState("friendly and upbeat");
  const [platforms, setPlatforms] = useState<Platform[]>(["instagram", "facebook", "tiktok", "youtube"]);
  const [captions, setCaptions] = useState<Caption[]>([]);
  const [captionBusy, setCaptionBusy] = useState(false);

  // Step 3: publish
  const [scheduleDate, setScheduleDate] = useState("");
  const [postBusy, setPostBusy] = useState(false);
  const [results, setResults] = useState<PostResult[]>([]);

  const [error, setError] = useState("");

  async function generate() {
    setError("");
    setMediaUrl("");
    setGenStatus("Starting…");
    try {
      const { requestId, model } = await api<{ requestId: string; model: string }>("/api/generate", {
        type: mediaType,
        prompt,
        aspect,
      });
      const qs = new URLSearchParams({ requestId, model });
      for (;;) {
        await sleep(mediaType === "video" ? 5000 : 2000);
        const s = await api<{ done: boolean; status?: string; url?: string }>(`/api/generate/status?${qs}`);
        if (s.done && s.url) {
          setMediaUrl(s.url);
          setGenStatus("");
          if (!topic) setTopic(prompt);
          return;
        }
        setGenStatus(s.status === "IN_QUEUE" ? "Waiting in queue…" : `Generating ${mediaType}…`);
      }
    } catch (e) {
      setGenStatus("");
      setError((e as Error).message);
    }
  }

  async function writeCaptions() {
    setError("");
    setCaptionBusy(true);
    try {
      const { captions } = await api<{ captions: Caption[] }>("/api/caption", {
        topic,
        tone,
        platforms,
        mediaType,
        mediaPrompt: prompt,
      });
      setCaptions(captions);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setCaptionBusy(false);
    }
  }

  async function publish() {
    setError("");
    setResults([]);
    const what = scheduleDate ? `schedule this for ${new Date(scheduleDate).toLocaleString()}` : "post this now";
    if (!confirm(`Are you sure you want to ${what} to ${captions.map((c) => PLATFORM_LABELS[c.platform]).join(", ")}?`)) return;
    setPostBusy(true);
    try {
      const { results } = await api<{ results: PostResult[] }>("/api/post", {
        items: captions,
        mediaUrl,
        isVideo: mediaType === "video",
        scheduleDate: scheduleDate ? new Date(scheduleDate).toISOString() : undefined,
      });
      setResults(results);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPostBusy(false);
    }
  }

  function updateCaption(i: number, patch: Partial<Caption>) {
    setCaptions((cs) => cs.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  }

  function togglePlatform(p: Platform) {
    setPlatforms((ps) => (ps.includes(p) ? ps.filter((x) => x !== p) : [...ps, p]));
  }

  const generating = genStatus !== "";
  const needsVideo = captions.some((c) => c.platform === "tiktok" || c.platform === "youtube") && mediaType === "image";

  return (
    <main>
      <header>
        <h1>Social Studio</h1>
        <p className="muted">Create an AI image or video, get captions for each platform, and post everywhere at once.</p>
      </header>

      {error && <div className="error" role="alert">{error}</div>}

      <section className="card">
        <h2><span className="step">1</span> Create your media</h2>
        <div className="seg">
          {(["image", "video"] as const).map((t) => (
            <button key={t} className={mediaType === t ? "on" : ""} onClick={() => setMediaType(t)} disabled={generating}>
              {t === "image" ? "Image" : "Video"}
            </button>
          ))}
        </div>
        <label>
          Describe what you want
          <textarea
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="A cozy coffee shop at sunrise, steam rising from a latte, warm cinematic light"
          />
        </label>
        <label>
          Shape
          <select value={aspect} onChange={(e) => setAspect(e.target.value as typeof aspect)}>
            <option value="9:16">Vertical 9:16 (Reels, TikTok, Shorts)</option>
            <option value="1:1">Square 1:1 (feed posts)</option>
            <option value="16:9">Wide 16:9 (YouTube, Facebook)</option>
          </select>
        </label>
        <button className="primary" onClick={generate} disabled={generating || !prompt.trim()}>
          {generating ? genStatus : `Generate ${mediaType}`}
        </button>
        {mediaType === "video" && <p className="muted small">Videos usually take 1–3 minutes.</p>}

        {mediaUrl && (
          <div className="preview">
            {mediaType === "video" ? (
              <video src={mediaUrl} controls playsInline />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={mediaUrl} alt={prompt} />
            )}
            <a href={mediaUrl} target="_blank" rel="noreferrer" className="small">Open full size ↗</a>
          </div>
        )}
      </section>

      <section className={`card ${mediaUrl ? "" : "dim"}`}>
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
          {(Object.keys(PLATFORM_LABELS) as Platform[]).map((p) => (
            <label key={p} className="check">
              <input type="checkbox" checked={platforms.includes(p)} onChange={() => togglePlatform(p)} />
              {PLATFORM_LABELS[p]}
            </label>
          ))}
        </fieldset>
        <button className="primary" onClick={writeCaptions} disabled={captionBusy || !topic.trim() || !platforms.length}>
          {captionBusy ? "Writing…" : captions.length ? "Rewrite captions" : "Write captions with Claude"}
        </button>

        {captions.map((c, i) => (
          <div key={c.platform} className="caption">
            <h3>{PLATFORM_LABELS[c.platform]}</h3>
            {c.platform === "youtube" && (
              <label>
                Title
                <input value={c.title} onChange={(e) => updateCaption(i, { title: e.target.value })} />
              </label>
            )}
            <label>
              Caption
              <textarea rows={4} value={c.caption} onChange={(e) => updateCaption(i, { caption: e.target.value })} />
            </label>
            <label>
              Hashtags
              <input
                value={c.hashtags.map((h) => `#${h}`).join(" ")}
                onChange={(e) =>
                  updateCaption(i, { hashtags: e.target.value.split(/\s+/).map((h) => h.replace(/^#/, "")).filter(Boolean) })
                }
              />
            </label>
            <button className="link" onClick={() => setCaptions((cs) => cs.filter((_, j) => j !== i))}>
              Don’t post to {PLATFORM_LABELS[c.platform]}
            </button>
          </div>
        ))}
      </section>

      <section className={`card ${mediaUrl && captions.length ? "" : "dim"}`}>
        <h2><span className="step">3</span> Publish</h2>
        {needsVideo && (
          <p className="warn">TikTok and YouTube only accept videos. Switch to Video in step 1, or remove those platforms.</p>
        )}
        <label>
          Schedule for later (optional)
          <input type="datetime-local" value={scheduleDate} onChange={(e) => setScheduleDate(e.target.value)} />
        </label>
        <button className="primary" onClick={publish} disabled={postBusy || !mediaUrl || !captions.length}>
          {postBusy ? "Posting…" : scheduleDate ? "Schedule posts" : "Post now"}
        </button>
        {results.length > 0 && (
          <ul className="results">
            {results.map((r) => (
              <li key={r.platform} className={r.ok ? "ok" : "fail"}>
                <strong>{PLATFORM_LABELS[r.platform]}:</strong> {r.ok ? (scheduleDate ? "scheduled" : "posted") : "failed"}
                {!r.ok && <pre>{JSON.stringify(r.response, null, 2)}</pre>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
