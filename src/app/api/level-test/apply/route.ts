// POST { attemptId } → after a "held" result, the student chooses to switch to
// the level the test measured.
import { NextResponse } from "next/server";
import { applyMeasuredLevel, HttpError } from "@/lib/level-test/server";
import { currentUserId } from "../_auth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const userId = await currentUserId(req);
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  if (typeof body.attemptId !== "string") return NextResponse.json({ error: "attemptId required" }, { status: 400 });
  try {
    return NextResponse.json({ level: await applyMeasuredLevel(userId, body.attemptId) });
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error("[level-test/apply]", (e as Error).message);
    return NextResponse.json({ error: "Could not update level" }, { status: 500 });
  }
}
