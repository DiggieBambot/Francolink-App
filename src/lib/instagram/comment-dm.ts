// src/lib/instagram/comment-dm.ts
//
// "Comment LINK (or SAMPLE) and I'll DM you the free workbook pages."
//
// Why polling and not webhooks: Meta only delivers `comments` webhooks to apps
// with Advanced Access (App Review + Business Verification). Reading comments
// on our own posts and private-replying to them works with the Standard Access
// our own app has for our own account, so a cron polls instead.
//
// Uses the Instagram API with Instagram Login (graph.instagram.com) and a
// long-lived Instagram User token with instagram_business_basic,
// instagram_business_manage_comments and instagram_business_manage_messages.

import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

const GRAPH = "https://graph.instagram.com";
const API_VERSION = process.env.INSTAGRAM_API_VERSION || "v23.0";

// Whole words only, so "Francolink" or "linked" never trigger it.
const KEYWORD_RE = /\b(link|sample)\b/i;

// Meta: the private reply must go out within 7 days of the comment.
const WINDOW_MS = 7 * 24 * 3600_000;
const MAX_ATTEMPTS = 3;
const RECENT_MEDIA = 12;
const COMMENT_PAGES = 3;

const SAMPLE_URL =
  "https://www.francolink.net/francais-pas-a-pas/sample" +
  "?utm_source=instagram&utm_medium=dm&utm_campaign=comment_sample";

export const DM_TEXT =
  "Bonjour! 👋 Here are your free pages from Français pas à pas: " +
  "30 pages of the workbook with rules, exercises and answers, ready to print.\n\n" +
  `👉 ${SAMPLE_URL}\n\n` +
  "Start with Partie 0. It takes about 15 minutes. " +
  "Reply here if you get stuck, I read every message. Bonne chance! 🇫🇷";

const PUBLIC_REPLY_TEXT = "Sent! Check your DMs 📩";

export function matchKeyword(text: string | undefined | null): string | null {
  const m = (text || "").match(KEYWORD_RE);
  return m ? m[1].toLowerCase() : null;
}

type IgComment = {
  id: string;
  text?: string;
  timestamp?: string;
  username?: string;
  from?: { id: string; username?: string };
};

type IgMedia = { id: string; timestamp?: string };

async function ig<T>(
  path: string,
  token: string,
  init?: { method?: "GET" | "POST"; body?: unknown; query?: Record<string, string> }
): Promise<T> {
  const url = new URL(`${GRAPH}/${API_VERSION}/${path.replace(/^\//, "")}`);
  for (const [k, v] of Object.entries(init?.query || {})) url.searchParams.set(k, v);
  url.searchParams.set("access_token", token);
  const res = await fetch(url, {
    method: init?.method || "GET",
    headers: init?.body ? { "Content-Type": "application/json" } : {},
    body: init?.body ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as T & {
    error?: { message?: string; code?: number };
  };
  if (!res.ok || json.error) {
    throw new Error(
      `Instagram ${path}: ${json.error?.message || res.statusText} (${json.error?.code ?? res.status})`
    );
  }
  return json;
}

// ── Token ────────────────────────────────────────────────────────────────

const PROVIDER = "instagram";

function sha256(s: string) {
  return createHash("sha256").update(s).digest("hex");
}

/**
 * Current token: the stored (refreshed) one, unless INSTAGRAM_ACCESS_TOKEN was
 * replaced since, in which case the new env token reseeds the row. Refreshes
 * when it is older than a day and expires within 30 days (Meta only refreshes
 * tokens at least 24 h old; a refresh returns another 60 days).
 */
export async function getInstagramToken(svc: SupabaseClient): Promise<string> {
  // Tolerate a pasted token with stray whitespace, newlines or wrapping quotes.
  const envToken = (process.env.INSTAGRAM_ACCESS_TOKEN || "")
    .replace(/\s+/g, "")
    .replace(/^["']+|["']+$/g, "");
  if (!envToken) throw new Error("INSTAGRAM_ACCESS_TOKEN is not set");
  const seedHash = sha256(envToken);

  const { data: row } = await svc
    .from("integration_tokens")
    .select("access_token, seed_hash, expires_at, refreshed_at, updated_at")
    .eq("provider", PROVIDER)
    .maybeSingle();

  let token = envToken;
  let expiresAt: string | null = null;
  let lastSet: string | null = null;

  if (row && row.seed_hash === seedHash) {
    token = row.access_token;
    expiresAt = row.expires_at;
    lastSet = row.refreshed_at || row.updated_at;
  } else {
    await svc.from("integration_tokens").upsert({
      provider: PROVIDER,
      access_token: envToken,
      seed_hash: seedHash,
      expires_at: null,
      refreshed_at: null,
      updated_at: new Date().toISOString(),
    });
    lastSet = new Date().toISOString();
  }

  const dayOld = !lastSet || Date.now() - new Date(lastSet).getTime() > 24 * 3600_000;
  const expiresSoon =
    !expiresAt || new Date(expiresAt).getTime() - Date.now() < 30 * 24 * 3600_000;
  // A freshly seeded token has no known expiry; wait a day before refreshing.
  if (row && row.seed_hash === seedHash && dayOld && expiresSoon) {
    try {
      const url = new URL(`${GRAPH}/refresh_access_token`);
      url.searchParams.set("grant_type", "ig_refresh_token");
      url.searchParams.set("access_token", token);
      const res = await fetch(url, { cache: "no-store" });
      const j = (await res.json()) as { access_token?: string; expires_in?: number };
      if (res.ok && j.access_token) {
        token = j.access_token;
        const now = new Date();
        await svc
          .from("integration_tokens")
          .update({
            access_token: token,
            expires_at: new Date(now.getTime() + (j.expires_in || 0) * 1000).toISOString(),
            refreshed_at: now.toISOString(),
            updated_at: now.toISOString(),
          })
          .eq("provider", PROVIDER);
      }
    } catch {
      // Keep using the current token; the next run tries again.
    }
  }
  return token;
}

// ── Poll + reply ─────────────────────────────────────────────────────────

export type CommentDmResult = {
  account: string;
  mediaChecked: number;
  matched: number;
  sent: number;
  failed: number;
  skippedAlreadyHandled: number;
  details: { comment_id: string; username?: string; keyword: string; outcome: string }[];
};

export async function runCommentDm(
  svc: SupabaseClient,
  opts: { dry?: boolean; publicReply?: boolean } = {}
): Promise<CommentDmResult> {
  const token = await getInstagramToken(svc);
  const me = await ig<{ user_id?: string; id: string; username: string }>("me", token, {
    query: { fields: "user_id,username" },
  });
  const ownUsername = me.username.toLowerCase();
  const since = Date.now() - WINDOW_MS;

  const media = await ig<{ data: IgMedia[] }>("me/media", token, {
    query: { fields: "id,timestamp", limit: String(RECENT_MEDIA) },
  });

  const candidates: { c: IgComment; mediaId: string; keyword: string }[] = [];
  for (const m of media.data || []) {
    let after: string | undefined;
    for (let page = 0; page < COMMENT_PAGES; page++) {
      const res = await ig<{
        data: IgComment[];
        paging?: { cursors?: { after?: string }; next?: string };
      }>(`${m.id}/comments`, token, {
        query: {
          fields: "id,text,timestamp,username,from",
          limit: "50",
          ...(after ? { after } : {}),
        },
      });
      for (const c of res.data || []) {
        const ts = c.timestamp ? new Date(c.timestamp).getTime() : 0;
        if (ts < since) continue;
        const who = (c.from?.username || c.username || "").toLowerCase();
        if (who === ownUsername) continue; // our own comments, e.g. "comment LINK 👇"
        const keyword = matchKeyword(c.text);
        if (keyword) candidates.push({ c, mediaId: m.id, keyword });
      }
      after = res.paging?.next ? res.paging.cursors?.after : undefined;
      if (!after) break;
    }
  }

  const result: CommentDmResult = {
    account: me.username,
    mediaChecked: media.data?.length || 0,
    matched: candidates.length,
    sent: 0,
    failed: 0,
    skippedAlreadyHandled: 0,
    details: [],
  };
  if (!candidates.length) return result;

  const { data: existing } = await svc
    .from("instagram_comment_dms")
    .select("comment_id, status, attempts")
    .in(
      "comment_id",
      candidates.map((x) => x.c.id)
    );
  const known = new Map((existing || []).map((r) => [r.comment_id, r]));

  for (const { c, mediaId, keyword } of candidates) {
    const prev = known.get(c.id);
    const username = c.from?.username || c.username;
    if (
      prev &&
      (prev.status === "sent" ||
        prev.status === "skipped" ||
        prev.status === "pending" ||
        prev.attempts >= MAX_ATTEMPTS)
    ) {
      result.skippedAlreadyHandled++;
      continue;
    }
    if (opts.dry) {
      result.details.push({ comment_id: c.id, username, keyword, outcome: "would_send" });
      continue;
    }

    // Claim the comment before sending, so overlapping runs can't double-DM.
    if (prev) {
      const { data: claimed } = await svc
        .from("instagram_comment_dms")
        .update({ status: "pending", attempts: prev.attempts + 1 })
        .eq("comment_id", c.id)
        .eq("status", "failed")
        .select("comment_id");
      if (!claimed?.length) continue;
    } else {
      const { error: claimErr } = await svc.from("instagram_comment_dms").insert({
        comment_id: c.id,
        media_id: mediaId,
        commenter_id: c.from?.id ?? null,
        username: username ?? null,
        comment_text: (c.text || "").slice(0, 500),
        keyword,
        status: "pending",
        attempts: 1,
        commented_at: c.timestamp ?? null,
      });
      if (claimErr) continue; // another run claimed it first (primary key)
    }

    try {
      await ig("me/messages", token, {
        method: "POST",
        body: { recipient: { comment_id: c.id }, message: { text: DM_TEXT } },
      });
      let replied = false;
      if (opts.publicReply) {
        try {
          await ig(`${c.id}/replies`, token, {
            method: "POST",
            query: { message: PUBLIC_REPLY_TEXT },
          });
          replied = true;
        } catch {
          // The DM is what matters; a failed public reply is not retried.
        }
      }
      await svc
        .from("instagram_comment_dms")
        .update({ status: "sent", sent_at: new Date().toISOString(), error: null, public_reply: replied })
        .eq("comment_id", c.id);
      result.sent++;
      result.details.push({ comment_id: c.id, username, keyword, outcome: "sent" });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      await svc
        .from("instagram_comment_dms")
        .update({ status: "failed", error: message.slice(0, 500) })
        .eq("comment_id", c.id);
      result.failed++;
      result.details.push({ comment_id: c.id, username, keyword, outcome: `failed: ${message}` });
    }
  }

  return result;
}
