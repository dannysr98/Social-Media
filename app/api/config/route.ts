import { NextResponse } from "next/server";
import { metaConfigured } from "@/lib/meta";
import { imageProvider } from "@/lib/images";
import { captionProvider } from "@/lib/captionProvider";

export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({
    directPosting: metaConfigured(),
    imageProvider: imageProvider(),
    captions: captionProvider(),
  });
}
