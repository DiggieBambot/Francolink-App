import { getRequestAuth } from "@/lib/supabase/request-auth";

/**
 * Signed-in user id, or null. Accepts the website's cookie session and the
 * mobile app's `Authorization: Bearer` token (see lib/supabase/request-auth.ts),
 * so the app can run the monthly level check too.
 */
export async function currentUserId(req: Request): Promise<string | null> {
  const { user } = await getRequestAuth(req);
  return user?.id ?? null;
}
