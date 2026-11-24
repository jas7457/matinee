"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { Bell, Bookmark, ListIcon, LogOut, Settings, User, Users } from "../icons";

export const NOTIFICATIONS_READ_EVENT = "matinee:notifications-read";

function hue(s: string) {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

export function Avatar({ name, image, className = "size-9 text-sm" }: { name: string; image: string | null; className?: string }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
  if (image) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={image} alt="" referrerPolicy="no-referrer" className={`shrink-0 rounded-full object-cover ring-1 ring-white/15 ${className}`} />;
  }
  return (
    <span aria-hidden style={{ background: `hsl(${hue(name)} 40% 62%)` }} className={`grid shrink-0 place-items-center rounded-full font-semibold text-black/80 ring-1 ring-white/15 ${className}`}>
      {initials || "?"}
    </span>
  );
}

const item = "flex h-10 w-full items-center gap-3 rounded-[10px] px-3 text-left text-[15px] text-fg-2 transition-colors hover:bg-white/[0.08] hover:text-fg";

/** Header, signed in: notification bell (with unread count) and the avatar menu (Watchlist, Settings, Sign out). */
export function AccountMenu({ name, email, image, unread: unreadInitial, handle = null, requests = 0 }: { name: string; email: string; image: string | null; unread: number; handle?: string | null; requests?: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(unreadInitial);
  const [prev, setPrev] = useState(unreadInitial);
  const box = useRef<HTMLDivElement>(null);
  // A fresh server render brings a fresh count.
  if (prev !== unreadInitial) {
    setPrev(unreadInitial);
    setUnread(unreadInitial);
  }

  useEffect(() => {
    const read = () => setUnread(0);
    window.addEventListener(NOTIFICATIONS_READ_EVENT, read);
    return () => window.removeEventListener(NOTIFICATIONS_READ_EVENT, read);
  }, []);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", outside);
    window.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("keydown", key);
    };
  }, [open]);

  return (
    <div ref={box} className="relative ml-auto flex items-center gap-1.5">
      <Link href="/notifications" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} className="relative grid size-9 place-items-center max-[700px]:hidden rounded-full text-fg-2 transition-colors hover:bg-white/10 hover:text-fg">
        <Bell className="size-[19px]" />
        {unread > 0 && (
          <span className="num absolute -right-0.5 -top-0.5 grid h-[17px] min-w-[17px] place-items-center rounded-full bg-accent px-1 text-[10px] font-bold leading-none text-on-accent">{unread > 9 ? "9+" : unread}</span>
        )}
      </Link>
      <button type="button" aria-label="Account menu" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="rounded-full outline-offset-2 transition-opacity hover:opacity-85">
        <span className="relative block">
          <Avatar name={name} image={image} />
          {/* Phone: no room for the bell in the header, so the unread count is a dot on the avatar. */}
          {unread > 0 && <i aria-hidden className="absolute -right-0.5 -top-0.5 size-3 rounded-full border-2 border-bg bg-accent min-[701px]:hidden" />}
        </span>
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-50 mt-2 w-[236px] rounded-2xl border border-line-2 bg-pop p-1.5 shadow-[0_30px_70px_-16px_rgb(0_0_0/0.8),0_0_0_1px_rgb(0_0_0/0.5)]">
          <div className="px-3 pb-2.5 pt-2">
            <b className="block truncate text-[15px] font-semibold">{name}</b>
            <span className="block truncate text-[13px] text-fg-3">{email}</span>
          </div>
          <div className="my-1 border-t border-line" />
          <Link role="menuitem" href="/notifications" onClick={() => setOpen(false)} className={item}>
            <Bell className="size-4 text-fg-3" />
            Notifications
            {unread > 0 && <span className="num ml-auto rounded-full bg-accent px-1.5 py-0.5 text-[11px] font-bold leading-none text-on-accent">{unread}</span>}
          </Link>
          <Link role="menuitem" href="/library" onClick={() => setOpen(false)} className={item}>
            <Bookmark className="size-4 text-fg-3" />
            My movies
          </Link>
          <Link role="menuitem" href="/lists" onClick={() => setOpen(false)} className={item}>
            <ListIcon className="size-4" />
            Lists
          </Link>
          <Link role="menuitem" href="/friends" onClick={() => setOpen(false)} className={item}>
            <Users className="size-4" />
            Friends
            {requests > 0 && <span className="num ml-auto rounded-full bg-accent px-1.5 py-0.5 text-[11px] font-bold leading-none text-on-accent">{requests}</span>}
          </Link>
          {handle && (
            <Link role="menuitem" href={`/u/${handle}`} onClick={() => setOpen(false)} className={item}>
              <User className="size-4" />
              My profile
            </Link>
          )}
          <Link role="menuitem" href="/settings" onClick={() => setOpen(false)} className={item}>
            <Settings className="size-4" />
            Settings
          </Link>
          <button
            type="button"
            role="menuitem"
            onClick={async () => {
              setOpen(false);
              await authClient.signOut();
              router.refresh();
            }}
            className={item}
          >
            <LogOut className="size-4" />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
