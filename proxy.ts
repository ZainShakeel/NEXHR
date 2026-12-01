import { NextResponse, type NextRequest } from "next/server";

/** Optimistic guard: signed-out visitors hitting app pages go straight to /login. Real checks happen server-side (lib/session). */
const PUBLIC = [/^\/$/, /^\/(login|register|forgot|suspended|pricing|features|contact|about)(\/|$)/, /^\/reset\//, /^\/careers(\/|$)/, /^\/api\//];

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((r) => r.test(pathname))) return NextResponse.next();
  if (!req.cookies.get("nexhr_session")?.value) return NextResponse.redirect(new URL("/login", req.url));
  return NextResponse.next();
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|webp|ico)$).*)"] };
