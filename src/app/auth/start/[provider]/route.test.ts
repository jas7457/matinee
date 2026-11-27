import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ signInSocial: vi.fn(), providers: ["google"] as string[] }));
vi.mock("@/lib/auth", () => ({ getAuth: () => ({ api: { signInSocial: h.signInSocial } }) }));
vi.mock("@/lib/auth-config", async (orig) => ({ ...(await orig<typeof import("@/lib/auth-config")>()), configuredProviders: () => h.providers }));

const { GET } = await import("./route");
const call = (provider: string, next = "/tv", ip = "1.2.3.4") =>
  GET(new NextRequest(`https://m.test/auth/start/${provider}?next=${encodeURIComponent(next)}`, { headers: { "x-vercel-forwarded-for": ip } }), { params: Promise.resolve({ provider }) } as never);

describe("GET /auth/start/[provider]", () => {
  beforeEach(() => {
    h.signInSocial.mockReset();
    h.signInSocial.mockResolvedValue(
      new Response(JSON.stringify({ url: "https://accounts.google.com/o/oauth2/v2/auth?state=s" }), { headers: { "set-cookie": "better-auth.state=s; Path=/; HttpOnly" } }),
    );
  });

  it("302s to the provider with Better Auth's state cookie, never cached; callback goes through /welcome with a safe next", async () => {
    const res = await call("google", "/tv?x=1");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("https://accounts.google.com/o/oauth2/v2/auth?state=s");
    expect(res.headers.getSetCookie()).toEqual(["better-auth.state=s; Path=/; HttpOnly"]);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(h.signInSocial.mock.calls[0][0].body).toMatchObject({ provider: "google", callbackURL: "/welcome?next=%2Ftv%3Fx%3D1" });
  });

  it("unknown / unconfigured providers and unsafe next go back to sign-in", async () => {
    let res = await call("evil");
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("https://m.test/sign-in?error=1&next=%2Ftv");
    res = await call("apple");
    expect(res.status).toBe(303);
    res = await call("google", "//evil.example");
    expect(h.signInSocial.mock.calls.at(-1)![0].body.callbackURL).toBe("/welcome?next=%2F");
  });

  it("a provider error goes back to sign-in; it's rate limited per IP", async () => {
    h.signInSocial.mockResolvedValueOnce(new Response("{}", { status: 400 }));
    expect((await call("google", "/", "9.9.9.9")).headers.get("location")).toContain("/sign-in?error=1");
    for (let i = 0; i < 25; i++) await call("google", "/", "5.5.5.5");
    expect((await call("google", "/", "5.5.5.5")).headers.get("location")).toContain("error=busy");
  });
});
