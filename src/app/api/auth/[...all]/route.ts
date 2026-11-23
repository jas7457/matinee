import { toNextJsHandler } from "better-auth/next-js";
import { getAuth } from "@/lib/auth";

const off = () => Response.json({ error: "Sign-in is not configured" }, { status: 404 });

export async function GET(request: Request) {
  const auth = getAuth();
  return auth ? toNextJsHandler(auth).GET(request) : off();
}

export async function POST(request: Request) {
  const auth = getAuth();
  return auth ? toNextJsHandler(auth).POST(request) : off();
}
