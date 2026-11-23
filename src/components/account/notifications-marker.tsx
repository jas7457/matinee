"use client";

import { useEffect } from "react";
import { markNotificationsRead } from "@/app/account-actions";
import { NOTIFICATIONS_READ_EVENT } from "./account-menu";

/** Marks everything read once the list has been shown, and clears the header's unread count. */
export function NotificationsMarker({ unread }: { unread: number }) {
  useEffect(() => {
    if (!unread) return;
    markNotificationsRead()
      .then(() => window.dispatchEvent(new Event(NOTIFICATIONS_READ_EVENT)))
      .catch(() => {});
  }, [unread]);
  return null;
}
