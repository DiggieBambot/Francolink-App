// POST { lang, kind? } → draws a randomised level test (or resumes an open one).
// Answers never leave the server; options are pre-shuffled per attempt.
import { NextResponse } from "next/server";
import { isLangCode } from "@/lib/level-test/bank";
import { startAttempt } from "@/lib/level-test/server";
import { currentUserId } from "../_auth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const userId = await currentUserId(req);
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  if (!isLangCode(body.lang)) return NextResponse.json({ error: "Unknown language" }, { status: 400 });
  try {
    const res = await startAttempt(userId, body.lang, body.kind === "placement" ? "placement" : "monthly");
    return NextResponse.json(res, { status: res.ok ? 200 : 429 });
  } catch (e) {
    console.error("[level-test/start]", (e as Error).message);
    return NextResponse.json({ error: "Could not start the test" }, { status: 500 });
  }
}
