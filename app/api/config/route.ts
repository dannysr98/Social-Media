import { NextResponse } from "next/server";
import { metaConfigured } from "@/lib/meta";
import { imageProvider } from "@/lib/images";

export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({
    directPosting: metaConfigured(),
    imageProvider: imageProvider(),
    captions: Boolean(process.env.ANTHROPIC_API_KEY),
  });
}
