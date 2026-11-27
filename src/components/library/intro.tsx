import { Bell, Bookmark, CircleCheck, ListPlus } from "@/components/icons";
import { SignInButtons } from "@/components/account/sign-in-buttons";
import { configuredProviders } from "@/lib/auth-config";

const POINTS = [
  { icon: Bookmark, title: "Keep what you want to watch", text: "Shelve movies and shows: want to watch, watching, watched." },
  { icon: CircleCheck, title: "Check off episodes", text: "Mark episodes and seasons as you go, and pick up where you left off." },
  { icon: ListPlus, title: "Make lists", text: "Movie night queues and rankings, on your own or with friends." },
  { icon: Bell, title: "Get told when things arrive", text: "A movie starts streaming, a new episode or season comes out." },
] as const;

/** `/library` when signed out: what the Library does and the sign-in button (instead of redirecting away). */
export function LibraryIntro() {
  const providers = configuredProviders();
  return (
    <div className="mx-auto mt-10 w-[min(560px,100%)] min-[701px]:mt-16">
      <h1 className="text-[28px] font-semibold leading-[1.15] tracking-[-0.02em] min-[701px]:text-[34px]">Your library</h1>
      <p className="mt-3 max-w-[48ch] text-[16px] leading-[1.55] text-fg-2">Everything you watch, in one place. Sign in to keep track of it, and Matinee will tell you when something you care about is ready.</p>
      <ul className="mt-8 divide-y divide-line border-y border-line">
        {POINTS.map((p) => (
          <li key={p.title} className="flex items-start gap-4 py-4">
            <p.icon className="mt-0.5 size-5 text-fg-3" />
            <div>
              <h2 className="text-[15px] font-semibold text-fg">{p.title}</h2>
              <p className="mt-0.5 text-[14px] leading-snug text-fg-2">{p.text}</p>
            </div>
          </li>
        ))}
      </ul>
      <div className="mt-8 max-w-[380px]">
        {providers.length ? <SignInButtons providers={providers} next="/library" /> : <p className="rounded-2xl border border-line bg-s1 px-4 py-3.5 text-sm text-fg-2">Sign-in isn’t set up yet. Everything else works without an account.</p>}
      </div>
      <p className="mt-5 text-[13px] leading-relaxed text-fg-3">We only use your name, email and photo to make your account. No password, and we never post anything.</p>
    </div>
  );
}
