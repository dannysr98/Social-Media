import type { Platform } from "./claude";

export type PostItem = {
  platform: Platform;
  title: string;
  caption: string;
  hashtags: string[];
};

function fullText(item: PostItem) {
  const tags = item.hashtags.map((h) => `#${h.replace(/^#/, "")}`).join(" ");
  return tags ? `${item.caption}\n\n${tags}` : item.caption;
}

/**
 * Publish through Ayrshare (https://www.ayrshare.com/docs/apis/post/post).
 * Each platform gets its own caption, so each is sent as its own post.
 */
export async function publish(opts: {
  items: PostItem[];
  mediaUrl: string;
  isVideo: boolean;
  scheduleDate?: string; // ISO 8601, e.g. 2026-12-24T09:00:00Z
}) {
  const key = process.env.AYRSHARE_API_KEY;
  if (!key) throw new Error("AYRSHARE_API_KEY is not set.");

  return Promise.all(
    opts.items.map(async (item) => {
      const body: Record<string, unknown> = {
        post: fullText(item),
        platforms: [item.platform],
        mediaUrls: [opts.mediaUrl],
        isVideo: opts.isVideo,
      };
      if (opts.scheduleDate) body.scheduleDate = opts.scheduleDate;
      if (item.platform === "youtube") {
        body.youTubeOptions = {
          title: item.title || item.caption.slice(0, 95),
          visibility: "public",
          shorts: true,
        };
      }

      const res = await fetch("https://api.ayrshare.com/api/post", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      return { platform: item.platform, ok: res.ok && json.status !== "error", response: json };
    }),
  );
}
