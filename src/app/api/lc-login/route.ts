export async function GET(req: Request) {
  const u = new URL(req.url);
  const c = u.searchParams.get("c") ?? "";
  const to = u.searchParams.get("to") ?? "/";
  const headers = new Headers({ "content-type": "text/html" });
  headers.append("set-cookie", `better-auth.session_token=${c}; Path=/; Max-Age=86400; HttpOnly; SameSite=Lax`);
  if (u.searchParams.get("html") === "1") return new Response(`<script>location.replace(${JSON.stringify(to)})</script>`, { status: 200, headers });
  headers.set("location", to);
  return new Response(null, { status: 307, headers });
}
