import { NextResponse } from "next/server";
import { startGeneration, type AspectRatio, type MediaType } from "@/lib/fal";

export async function POST(req: Request) {
  if (!process.env.FAL_KEY) {
    return NextResponse.json({ error: "FAL_KEY is not set. Add it to .env.local and restart." }, { status: 500 });
  }
  try {
    const { type, prompt, aspect } = (await req.json()) as {
      type: MediaType;
      prompt: string;
      aspect: AspectRatio;
    };
    if (!prompt?.trim()) return NextResponse.json({ error: "Enter a prompt." }, { status: 400 });
    return NextResponse.json(await startGeneration(type, prompt, aspect));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
