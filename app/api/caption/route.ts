import { NextResponse } from "next/server";
import { writeCaptions, PLATFORMS, type Platform } from "@/lib/claude";

export async function POST(req: Request) {
  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json({ error: "ANTHROPIC_API_KEY is not set. Add it to .env.local and restart." }, { status: 500 });
  }
  try {
    const body = await req.json();
    const platforms = (body.platforms as string[]).filter((p): p is Platform =>
      (PLATFORMS as readonly string[]).includes(p),
    );
    if (!body.topic?.trim()) return NextResponse.json({ error: "Describe what the post is about." }, { status: 400 });
    if (!platforms.length) return NextResponse.json({ error: "Pick at least one platform." }, { status: 400 });
    const captions = await writeCaptions({
      topic: body.topic,
      tone: body.tone || "friendly",
      mediaType: body.mediaType === "video" ? "video" : "image",
      mediaPrompt: body.mediaPrompt,
      platforms,
    });
    return NextResponse.json({ captions });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
