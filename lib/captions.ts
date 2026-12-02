/**
 * Caption prompt and format, shared by every caption source:
 * Gemini (free tier), Claude API, and the "Copy prompt for Claude" button (paste into your Claude chat).
 * Safe to import from the browser.
 */
import { z } from "zod";

export const PLATFORMS = ["instagram", "facebook", "tiktok", "youtube"] as const;
export type Platform = (typeof PLATFORMS)[number];

export const CaptionSchema = z.object({
  captions: z.array(
    z.object({
      platform: z.enum(PLATFORMS),
      title: z.string().describe("Video title. Required for YouTube; empty string for other platforms."),
      caption: z.string(),
      hashtags: z.array(z.string()).describe("Hashtags without the # symbol"),
    }),
  ),
});
export type CaptionResult = z.infer<typeof CaptionSchema>["captions"][number];

export type CaptionRequest = {
  topic: string;
  tone: string;
  mediaType: "image" | "video";
  platforms: Platform[];
  mediaPrompt?: string;
};

export const SYSTEM = `You are a social media copywriter. Write a post for each requested platform, matched to how that platform works:
- Instagram: an engaging hook in the first line, short paragraphs, a call to action, 8-15 relevant hashtags.
- Facebook: conversational, a little longer, 0-3 hashtags.
- TikTok: short and punchy, trend-aware, 3-6 hashtags.
- YouTube: a searchable title under 100 characters, a description of 2-4 sentences, 3-5 hashtags.
Match the requested tone. Never invent facts, prices, dates or claims the user did not give you.`;

export function userMessage(r: CaptionRequest) {
  return (
    `Platforms: ${r.platforms.join(", ")}\n` +
    `Media: ${r.mediaType}${r.mediaPrompt ? ` (generated from the prompt: "${r.mediaPrompt}")` : ""}\n` +
    `Tone: ${r.tone}\n` +
    `What the post is about: ${r.topic}`
  );
}

/** A complete prompt to paste into a Claude chat. */
export function chatPrompt(r: CaptionRequest) {
  const example = {
    captions: [{ platform: "instagram", title: "", caption: "…", hashtags: ["tag1", "tag2"] }],
  };
  return (
    `${SYSTEM}\n\n${userMessage(r)}\n\n` +
    `Reply with only a JSON code block in exactly this format, one entry per platform ` +
    `(platform must be one of: ${r.platforms.join(", ")}; hashtags without #; title only for YouTube, otherwise ""):\n\n` +
    "```json\n" + JSON.stringify(example, null, 2) + "\n```"
  );
}

/** Read captions out of a pasted chat reply (with or without a ```json block). */
export function parsePastedCaptions(text: string): CaptionResult[] {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1];
  const candidate = fenced ?? text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  let data: unknown;
  try {
    data = JSON.parse(candidate);
  } catch {
    throw new Error("Couldn't find the captions in that reply. Paste Claude's whole answer, including the JSON block.");
  }
  const parsed = CaptionSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error("The reply wasn't in the expected format. Ask Claude to “reply with only the JSON block” and paste again.");
  }
  return parsed.data.captions.map((c) => ({ ...c, hashtags: c.hashtags.map((h) => h.replace(/^#/, "")) }));
}
