// src/lib/monthly-checkin/todo.ts
//
// The monthly level-check to-do in the notification bell. Kept apart from
// ./server so the level-test code can tick it off without importing the
// check-in (which itself imports the level-test code).

import { createServiceClient } from "@/lib/supabase/service";

import { CHECKIN_NOTIFICATION_TYPE } from "./constants";

export { CHECKIN_NOTIFICATION_TYPE };

/** Ticks the to-do off once the student has taken the level check. */
export async function completeLevelCheckTodo(userId: string): Promise<void> {
  try {
    await createServiceClient()
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("user_id", userId)
      .eq("type", CHECKIN_NOTIFICATION_TYPE)
      .is("read_at", null);
  } catch (e) {
    console.error("[monthly-checkin] complete todo:", (e as Error).message);
  }
}
