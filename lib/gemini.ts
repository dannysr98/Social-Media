import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { CaptionSchema, SYSTEM, userMessage, type CaptionRequest, type CaptionResult } from "./captions";

// JSON Schema for the caption format, without the "$schema" tag that Gemini doesn't need.
const { $schema: _unused, ...captionJsonSchema } = z.toJSONSchema(CaptionSchema) as Record<string, unknown>;

/** Captions from Google Gemini's free tier (needs GEMINI_API_KEY from aistudio.google.com). */
export async function geminiCaptions(req: CaptionRequest): Promise<CaptionResult[]> {
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  let response;
  try {
    response = await ai.models.generateContent({
      model: process.env.GEMINI_MODEL || "gemini-flash-latest",
      contents: userMessage(req),
      config: {
        systemInstruction: SYSTEM,
        responseMimeType: "application/json",
        responseJsonSchema: captionJsonSchema,
      },
    });
  } catch (e) {
    const msg = (e as Error).message || "";
    if (/429|RESOURCE_EXHAUSTED|quota/i.test(msg)) {
      throw new Error("Gemini's free daily limit is used up. Try again later, or use “Copy prompt for Claude”.");
    }
    if (/API_KEY_INVALID|API key not valid|PERMISSION_DENIED/i.test(msg)) {
      throw new Error("Your GEMINI_API_KEY isn't valid. Copy it again from aistudio.google.com/apikey.");
    }
    const detail = msg.match(/"message":\s*"([^"]+)"/)?.[1] ?? msg.slice(0, 200);
    throw new Error(`Gemini couldn't write captions: ${detail}`);
  }

  let data: unknown;
  try {
    data = JSON.parse(response.text ?? "");
  } catch {
    throw new Error("Gemini returned captions in an unexpected format. Please try again.");
  }
  const parsed = CaptionSchema.safeParse(data);
  if (!parsed.success) throw new Error("Gemini returned captions in an unexpected format. Please try again.");
  return parsed.data.captions;
}
