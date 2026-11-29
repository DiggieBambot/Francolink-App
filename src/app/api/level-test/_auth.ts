import { createClient } from "@/lib/supabase/server";

/** Signed-in user id (cookie session), or null. */
export async function currentUserId(): Promise<string | null> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return user?.id ?? null;
}
