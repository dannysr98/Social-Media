import { NextResponse } from "next/server";
import { animationStatus, animationVideo } from "@/lib/videoEngine";

/** Check an animation job; with ?video=1, download the finished clip. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    if (new URL(req.url).searchParams.get("video")) {
      return new Response(await animationVideo(id), { headers: { "Content-Type": "video/mp4" } });
    }
    return NextResponse.json(await animationStatus(id));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
