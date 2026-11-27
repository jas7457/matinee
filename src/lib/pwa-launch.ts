/**
 * Where an installed (standalone) app should land when it is opened onto a sign-in leftover. iOS can bring the app back on the last URL it showed, and
 * after a failed sign-in that is `/sign-in?error=1…`: a stale error nobody asked for. A fresh app process (nothing sets the attempt flag in it) goes
 * home instead; while the person is actually signing in (the flag is set in this process by the sign-in screen) the error stays. Pure, so it's tested.
 */
export const SIGN_IN_ATTEMPT_KEY = "matinee:signin-attempt";

export function launchRedirect(input: { standalone: boolean; pathname: string; search: string; attempted: boolean }): string | null {
  if (!input.standalone || input.attempted) return null;
  if (input.pathname === "/sign-in" && new URLSearchParams(input.search).has("error")) return "/";
  return null;
}
