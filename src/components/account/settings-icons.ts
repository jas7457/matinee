import { Bell, House, Shield, SlidersHorizontal, User, type LucideIcon } from "lucide-react";
import type { SettingsSlug } from "@/lib/settings-sections";

/** One icon per Settings page (lucide, stroke 1.5 is set where they are drawn). Not a client module: the server-rendered phone list uses it too. */
export const SETTINGS_ICONS: Record<SettingsSlug, LucideIcon> = {
  account: User,
  browsing: SlidersHorizontal,
  home: House,
  notifications: Bell,
  privacy: Shield,
};
