/** The notification types a user can switch on / off (global settings), grouped for the settings page. No server imports: used by the browser too. */
export const NOTIFICATION_GROUPS = [
  {
    id: "tv",
    label: "TV",
    items: [
      { type: "tv_season_announced", label: "New season announced", hint: "A show you follow gets a premiere date for a new season." },
      { type: "tv_season_premiere", label: "Season premiere", hint: "A new season starts." },
      { type: "tv_new_episodes", label: "New episodes", hint: "Every release day of a show you're watching (one alert per day, not per episode)." },
      { type: "tv_on_your_services", label: "Arrives on my services", hint: "A show on your Want to watch shelf becomes available on one of your services." },
    ],
  },
  {
    id: "movies",
    label: "Movies",
    items: [
      { type: "now_streaming", label: "Now streaming", hint: "A saved movie starts streaming." },
      { type: "now_in_theaters", label: "Now in theaters", hint: "A saved movie opens in theaters." },
      { type: "departure_soon", label: "Streaming departure alerts", hint: "A movie or show on your Want to watch or Watching shelf leaves one of your services in 7 days." },
    ],
  },
  {
    id: "social",
    label: "Friends and lists",
    items: [
      { type: "friend_request", label: "Friend requests", hint: "Someone sends you a friend request." },
      { type: "friend_accepted", label: "Friend request accepted", hint: "Someone accepts the request you sent." },
      { type: "friend_review", label: "Friends’ reviews", hint: "A friend posts a review you can read (at most one alert a day, bundling the day’s reviews)." },
      { type: "list_invited", label: "A friend shares a list with you", hint: "A friend invites you to view one of their lists." },
      { type: "view_invited", label: "A friend shares a smart list with you", hint: "A friend invites you to view one of their smart lists." },
      { type: "list_joined", label: "Someone joins your list", hint: "Someone joins a list you own." },
      { type: "list_items_added", label: "Titles added to your list", hint: "A collaborator adds movies or shows to a list you share." },
    ],
  },
] as const;

export type SettingsNotificationType = (typeof NOTIFICATION_GROUPS)[number]["items"][number]["type"];
export const NOTIFICATION_TYPES: readonly SettingsNotificationType[] = NOTIFICATION_GROUPS.flatMap((g) => g.items.map((i) => i.type));
export const isNotificationType = (s: string): s is SettingsNotificationType => (NOTIFICATION_TYPES as readonly string[]).includes(s);
