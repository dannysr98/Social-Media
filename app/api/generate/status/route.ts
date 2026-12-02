import { NextResponse } from "next/server";
import { checkGeneration } from "@/lib/fal";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const model = url.searchParams.get("model");
  const requestId = url.searchParams.get("requestId");
  if (!model || !requestId) return NextResponse.json({ error: "Missing model or requestId." }, { status: 400 });
  try {
    return NextResponse.json(await checkGeneration(model, requestId));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
