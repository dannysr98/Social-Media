import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { CaptionSchema, SYSTEM, userMessage, type CaptionRequest, type CaptionResult } from "./captions";

/** Captions from the Claude API (needs ANTHROPIC_API_KEY with credit; about $0.0005 per post). */
export async function claudeCaptions(req: CaptionRequest): Promise<CaptionResult[]> {
  const client = new Anthropic(); // reads ANTHROPIC_API_KEY
  const response = await client.messages.parse({
    // Claude's small, low-cost model: a set of captions costs a fraction of a cent.
    model: "claude-haiku-5-5",
    max_tokens: 16000,
    output_config: { effort: "low", format: zodOutputFormat(CaptionSchema) },
    system: SYSTEM,
    messages: [{ role: "user", content: userMessage(req) }],
  });

  if (response.stop_reason === "refusal") {
    throw new Error("Claude declined to write captions for this request.");
  }
  if (!response.parsed_output) {
    throw new Error("Claude returned captions in an unexpected format. Please try again.");
  }
  return response.parsed_output.captions;
}
