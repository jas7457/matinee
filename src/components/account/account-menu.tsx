"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { Bell, Close, LogOut, Settings, User, Users } from "../icons";
import { Sheet, usePhone } from "../sheet";
import { SessionKeepAlive } from "./session-keepalive";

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

const item = "flex h-10 w-full items-center gap-3 rounded-[10px] px-3 text-left text-[15px] text-fg-2 transition-colors hover:bg-white/[0.08] hover:text-fg active:bg-white/[0.1] max-[700px]:h-12 max-[700px]:text-[16px]";

/** Header, signed in: notification bell (with unread count) and the avatar menu (Notifications, Friends, My profile, Settings, Sign out). */
export function AccountMenu({ name, email, image, unread: unreadInitial, handle = null, requests = 0 }: { name: string; email: string; image: string | null; unread: number; handle?: string | null; requests?: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(unreadInitial);
  const [prev, setPrev] = useState(unreadInitial);
  const box = useRef<HTMLDivElement>(null);
  const phone = usePhone();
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
    // On a phone the menu is a bottom sheet with its own backdrop and Escape handling.
    if (!open || phone) return;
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
  }, [open, phone]);

  const rows = (
    <>
      <Link role="menuitem" href="/notifications" onClick={() => setOpen(false)} className={item}>
        <Bell className="size-4 text-fg-3" />
        Notifications
        {unread > 0 && <span className="num ml-auto rounded-full bg-accent px-1.5 py-0.5 text-[11px] font-bold leading-none text-on-accent">{unread}</span>}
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
    </>
  );

  return (
    <div ref={box} className="relative ml-auto flex items-center gap-1.5">
      <SessionKeepAlive />
      <Link href="/notifications" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} className="hit relative grid size-9 place-items-center rounded-full text-fg-2 transition-colors hover:bg-white/10 hover:text-fg active:bg-white/10">
        <Bell className="size-[19px]" />
        {unread > 0 && (
          <span className="num absolute -right-0.5 -top-0.5 grid h-[17px] min-w-[17px] place-items-center rounded-full bg-accent px-1 text-[10px] font-bold leading-none text-on-accent">{unread > 9 ? "9+" : unread}</span>
        )}
      </Link>
      <button type="button" aria-label="Account menu" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="hit press rounded-full outline-offset-2 transition-opacity hover:opacity-85">
        <span className="relative block">
          <Avatar name={name} image={image} />
        </span>
      </button>
      {open && phone && (
        <Sheet
          label="Account"
          onClose={() => setOpen(false)}
          header={
            <div className="flex items-center gap-3 px-[18px] pb-2 pt-1">
              <Avatar name={name} image={image} className="size-11 text-base" />
              <div className="min-w-0 flex-1">
                <b className="block truncate text-[17px] font-semibold">{name}</b>
                <span className="block truncate text-[13px] text-fg-3">{email}</span>
              </div>
              <button type="button" aria-label="Close" onClick={() => setOpen(false)} className="btn btn-circle -mr-2 size-11 text-fg-2">
                <Close className="size-5" />
              </button>
            </div>
          }
        >
          <div role="menu" aria-label="Account">
            {rows}
          </div>
        </Sheet>
      )}
      {open && !phone && (
        <div role="menu" className="absolute right-0 top-full z-50 mt-2 w-[236px] rounded-2xl border border-line-2 bg-pop p-1.5 shadow-[0_30px_70px_-16px_rgb(0_0_0/0.8),0_0_0_1px_rgb(0_0_0/0.5)]">
          <div className="px-3 pb-2.5 pt-2">
            <b className="block truncate text-[15px] font-semibold">{name}</b>
            <span className="block truncate text-[13px] text-fg-3">{email}</span>
          </div>
          <div className="my-1 border-t border-line" />
          {rows}
        </div>
      )}
    </div>
  );
}
