import { NextResponse } from "next/server";
import { metaConfigured, postToFacebook, postToInstagram } from "@/lib/meta";

/** Posts directly to Facebook and/or Instagram. TikTok and YouTube are shared from the browser instead. */
export async function POST(req: Request) {
  const data = await req.formData();
  const file = data.get("file");
  const isVideo = data.get("isVideo") === "true";
  const platform = data.get("platform");
  const text = String(data.get("text") || "");
  if (!(file instanceof Blob)) return NextResponse.json({ error: "No media attached." }, { status: 400 });

  const configured = metaConfigured();
  try {
    if (platform === "facebook" && configured.facebook) {
      return NextResponse.json({ result: await postToFacebook(file, isVideo, text) });
    }
    if (platform === "instagram" && configured.instagram) {
      return NextResponse.json({ result: await postToInstagram(file, isVideo, text) });
    }
    return NextResponse.json({ error: `Direct posting to ${platform} is not set up.` }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
