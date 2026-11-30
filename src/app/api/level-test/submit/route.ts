// POST { attemptId, answers: { [questionId]: optionIndex } } → scores the test,
// saves the level and returns the result with a per-question review.
import { NextResponse } from "next/server";
import { submitAttempt, HttpError } from "@/lib/level-test/server";
import { currentUserId } from "../_auth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const userId = await currentUserId(req);
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  if (typeof body.attemptId !== "string") return NextResponse.json({ error: "attemptId required" }, { status: 400 });
  const answers: Record<string, number> = {};
  if (body.answers && typeof body.answers === "object") {
    for (const [k, v] of Object.entries(body.answers)) if (typeof v === "number") answers[k] = v;
  }
  try {
    return NextResponse.json(await submitAttempt(userId, body.attemptId, answers));
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error("[level-test/submit]", (e as Error).message);
    return NextResponse.json({ error: "Could not save the test" }, { status: 500 });
  }
}
