import { NextResponse } from "next/server";
import { publish, type PostItem } from "@/lib/ayrshare";

export async function POST(req: Request) {
  try {
    const { items, mediaUrl, isVideo, scheduleDate } = (await req.json()) as {
      items: PostItem[];
      mediaUrl: string;
      isVideo: boolean;
      scheduleDate?: string;
    };
    if (!mediaUrl) return NextResponse.json({ error: "Generate an image or video first." }, { status: 400 });
    if (!items?.length) return NextResponse.json({ error: "Nothing to post." }, { status: 400 });
    const results = await publish({ items, mediaUrl, isVideo, scheduleDate: scheduleDate || undefined });
    return NextResponse.json({ results });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
