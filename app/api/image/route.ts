import { NextResponse } from "next/server";
import { generateImage, RateLimitError, type Aspect } from "@/lib/images";

export async function POST(req: Request) {
  const { prompt, aspect, seed } = (await req.json()) as { prompt: string; aspect: Aspect; seed?: number };
  if (!prompt?.trim()) return NextResponse.json({ error: "Enter a prompt." }, { status: 400 });
  try {
    const { bytes, contentType } = await generateImage(prompt, aspect, seed ?? Math.floor(Math.random() * 1e9));
    return new Response(new Uint8Array(bytes), { headers: { "Content-Type": contentType } });
  } catch (e) {
    if (e instanceof RateLimitError) {
      return NextResponse.json({ error: e.message, retryAfter: e.retryAfterSeconds }, { status: 429 });
    }
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
