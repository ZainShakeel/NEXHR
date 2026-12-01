import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { createSession } from "@/lib/session";

/**
 * Development-only helper for smoke tests: GET /api/dev/login?email=hr@nexhr.demo sets the session cookie
 * (add &next=/path to be redirected there). Always 404 in production.
 */
export async function GET(req: Request) {
  if (process.env.NODE_ENV === "production") return new Response("Not found", { status: 404 });
  const url = new URL(req.url);
  const user = await db.user.findUnique({ where: { email: url.searchParams.get("email") ?? "" } });
  if (!user) return new Response("No such user", { status: 404 });
  await createSession(user.id);
  const next = url.searchParams.get("next");
  if (next && next.startsWith("/") && !next.startsWith("//")) redirect(next);
  return Response.json({ ok: true, user: user.email, role: user.role });
}
