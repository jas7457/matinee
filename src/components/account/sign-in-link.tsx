"use client";

import { useRouter } from "next/navigation";
import { withoutLabParams } from "@/lib/backdrop-lab";

/** "Sign in" text button: remembers the page you are on and returns you to it afterwards. */
export function SignInLink({ className = "" }: { className?: string }) {
  const router = useRouter();
  return (
    <a
      href="/sign-in"
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        router.push(`/sign-in?next=${encodeURIComponent(withoutLabParams(window.location.pathname + window.location.search))}`);
      }}
      className={className}
    >
      Sign in
    </a>
  );
}

/** Same, as a function for buttons (the save bookmark when signed out). */
export function signInHref() {
  return `/sign-in?next=${encodeURIComponent(withoutLabParams(window.location.pathname + window.location.search))}`;
}
