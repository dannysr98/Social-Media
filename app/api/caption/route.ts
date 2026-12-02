import { NextResponse } from "next/server";
import { PLATFORMS, type Platform } from "@/lib/captions";
import { claudeCaptions } from "@/lib/claude";
import { geminiCaptions } from "@/lib/gemini";
import { captionProvider } from "@/lib/captionProvider";

export async function POST(req: Request) {
  const provider = captionProvider();
  if (!provider) {
    return NextResponse.json(
      { error: "No caption service is set up. Add GEMINI_API_KEY (free), or use “Copy prompt for Claude”." },
      { status: 500 },
    );
  }
  try {
    const body = await req.json();
    const platforms = (body.platforms as string[]).filter((p): p is Platform =>
      (PLATFORMS as readonly string[]).includes(p),
    );
    if (!body.topic?.trim()) return NextResponse.json({ error: "Describe what the post is about." }, { status: 400 });
    if (!platforms.length) return NextResponse.json({ error: "Pick at least one platform." }, { status: 400 });
    const request = {
      topic: body.topic,
      tone: body.tone || "friendly",
      mediaType: body.mediaType === "video" ? ("video" as const) : ("image" as const),
      mediaPrompt: body.mediaPrompt,
      platforms,
    };
    const captions = provider === "gemini" ? await geminiCaptions(request) : await claudeCaptions(request);
    return NextResponse.json({ captions: captions.filter((c) => platforms.includes(c.platform)) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
