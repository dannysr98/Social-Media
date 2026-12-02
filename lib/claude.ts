import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";

export const PLATFORMS = ["instagram", "facebook", "tiktok", "youtube"] as const;
export type Platform = (typeof PLATFORMS)[number];

const CaptionSchema = z.object({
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

const client = new Anthropic(); // reads ANTHROPIC_API_KEY

const SYSTEM = `You are a social media copywriter. Write a post for each requested platform, matched to how that platform works:
- Instagram: an engaging hook in the first line, short paragraphs, a call to action, 8-15 relevant hashtags.
- Facebook: conversational, a little longer, 0-3 hashtags.
- TikTok: short and punchy, trend-aware, 3-6 hashtags.
- YouTube: a searchable title under 100 characters, a description of 2-4 sentences, 3-5 hashtags.
Match the requested tone. Never invent facts, prices, dates or claims the user did not give you.`;

export async function writeCaptions(opts: {
  topic: string;
  tone: string;
  mediaType: "image" | "video";
  platforms: Platform[];
  mediaPrompt?: string;
}): Promise<CaptionResult[]> {
  const response = await client.beta.messages.parse({
    model: "claude-opus-5-5",
    max_tokens: 16000,
    output_config: { effort: "low", format: betaZodOutputFormat(CaptionSchema) },
    // If the main model declines, the API retries on a fallback model in the same call.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: SYSTEM,
    messages: [
      {
        role: "user",
        content:
          `Platforms: ${opts.platforms.join(", ")}\n` +
          `Media: ${opts.mediaType}${opts.mediaPrompt ? ` (generated from the prompt: "${opts.mediaPrompt}")` : ""}\n` +
          `Tone: ${opts.tone}\n` +
          `What the post is about: ${opts.topic}`,
      },
    ],
  });

  if (response.stop_reason === "refusal") {
    throw new Error("Claude declined to write captions for this request.");
  }
  if (!response.parsed_output) {
    throw new Error("Claude returned captions in an unexpected format. Please try again.");
  }
  return response.parsed_output.captions;
}
