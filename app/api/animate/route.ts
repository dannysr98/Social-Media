import { NextResponse } from "next/server";
import { startAnimation, type Aspect } from "@/lib/videoEngine";

/** Start animating one scene image into a live-action clip. */
export async function POST(req: Request) {
  try {
    const form = await req.formData();
    const image = form.get("image");
    const prompt = String(form.get("prompt") || "").trim();
    if (!(image instanceof Blob)) return NextResponse.json({ error: "No image attached." }, { status: 400 });
    if (!prompt) return NextResponse.json({ error: "Describe what should happen in this scene." }, { status: 400 });
    const id = await startAnimation({
      image,
      prompt,
      aspect: (form.get("aspect") as Aspect) || "9:16",
      seconds: Number(form.get("seconds")) || 3,
    });
    return NextResponse.json({ id });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
