// src/lib/monthly-checkin/constants.ts — safe to import from client components.

/** Notification type of the monthly level-check to-do. Only finishing the
 *  level check marks it read, so it stays in the bell until it is done. */
export const CHECKIN_NOTIFICATION_TYPE = "monthly_level_check";

export const isTodoNotification = (type: string) => type === CHECKIN_NOTIFICATION_TYPE;
