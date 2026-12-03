import { NextResponse } from "next/server";
import { metaConfigured } from "@/lib/meta";
import { imageProvider } from "@/lib/images";
import { captionProvider } from "@/lib/captionProvider";
import { videoEngineStatus } from "@/lib/videoEngine";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    directPosting: metaConfigured(),
    imageProvider: imageProvider(),
    captions: captionProvider(),
    videoEngine: await videoEngineStatus(),
  });
}
