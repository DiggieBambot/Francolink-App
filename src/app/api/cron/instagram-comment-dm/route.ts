// Instagram comment → DM poller. Every few minutes (GitHub Actions), reads
// recent comments on our reels and DMs the free workbook sample to anyone who
// commented LINK or SAMPLE. See src/lib/instagram/comment-dm.ts.
//
// Query params:
//   ?dry=1   — list who would get a DM, send nothing

import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { runCommentDm } from "@/lib/instagram/comment-dm";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

function authorized(req: Request): boolean {
  const header = req.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  return (
    (!!process.env.CRON_SECRET && token === process.env.CRON_SECRET) ||
    (!!process.env.SUPABASE_SERVICE_ROLE_KEY && token === process.env.SUPABASE_SERVICE_ROLE_KEY)
  );
}

export async function GET(req: Request) {
  if (!authorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  // Not configured yet: succeed quietly so the scheduled job stays green.
  if (!process.env.INSTAGRAM_ACCESS_TOKEN) {
    return NextResponse.json({ skipped: "INSTAGRAM_ACCESS_TOKEN not set" });
  }

  const url = new URL(req.url);
  const dry = url.searchParams.get("dry") === "1";
  const publicReply = process.env.INSTAGRAM_COMMENT_PUBLIC_REPLY !== "off";

  try {
    const result = await runCommentDm(createServiceClient(), { dry, publicReply });
    return NextResponse.json({ dry, ...result });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("[instagram-comment-dm]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
