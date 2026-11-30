// POST { lang } → skip the first placement test and start at A1.
import { NextResponse } from "next/server";
import { isLangCode } from "@/lib/level-test/bank";
import { getLevelStatus, skipPlacement } from "@/lib/level-test/server";
import { currentUserId } from "../_auth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const userId = await currentUserId(req);
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  if (!isLangCode(body.lang)) return NextResponse.json({ error: "Unknown language" }, { status: 400 });
  // Skipping never overwrites a level the student already has.
  const status = await getLevelStatus(userId, body.lang);
  if (status.placed) return NextResponse.json({ level: status.level });
  await skipPlacement(userId, body.lang);
  return NextResponse.json({ level: "A1" });
}
